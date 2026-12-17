// ── FX prop-confirm attempt discipline (Dec 16, 2026) ──────────────────────
// Traced live: 98 OpenRouter vision confirms today, ZERO with confidence
// > 0 (93× 429 rate-limit). Cost discipline blocked the paid cross-provider
// failover, so every confirm failed closed — then routes.ts recorded the
// same-candle saver key UNCONDITIONALLY, so one failed call at candle open
// locked that symbol/direction for the whole H1 candle (44,716
// ai_skipped_same_candle posts neutralised, FX session buckets $1.59 /
// $1.09 unspent). The saver's own comment said a failed call must not use
// up the candle's one check — it did anyway.
//
// Fix, selective not shut:
//  1. Only a REAL verdict (confidence > 0, no aiError, fresh or cached)
//     consumes the candle's one check. Budget-degraded, gray-zone and
//     error verdicts do not.
//  2. A failed attempt retries after a bounded cooldown (default 5 min,
//     ~12 tries/hour/symbol-direction worst case, every try still
//     budget-gated on the 'fx' session bucket by the caller) instead of
//     either locking the hour or hammering on every EA post.
//  3. One in-flight attempt per symbol/direction — concurrent EA posts
//     during a call skip honestly instead of buying duplicates.
// Kill switch FX_CONFIRM_RETRY=off restores the old record-always saver.
export const fxConfirmRetryOn = () => process.env.FX_CONFIRM_RETRY !== 'off';

export function fxConfirmRetryCooldownMs(): number {
  const n = Number(process.env.FX_CONFIRM_RETRY_COOLDOWN_MS);
  if (!Number.isFinite(n) || n <= 0) return 5 * 60_000;
  return Math.min(15 * 60_000, Math.max(60_000, Math.floor(n)));
}

/** Pure: does this verdict consume the candle's one AI check? */
export function shouldRecordCandleCheck(
  verdict: { aiConfidence?: unknown; aiError?: unknown } | null | undefined,
  stage: string | null | undefined,
): boolean {
  if (!fxConfirmRetryOn()) return true; // legacy record-always
  if (stage !== 'ai_returned' && stage !== 'ai_cached') return false;
  if (!verdict || verdict.aiError) return false;
  return Number(verdict.aiConfidence) > 0;
}

const _inFlight = new Map<string, number>();
const _lastFailedAt = new Map<string, number>();

/** Saver-side gate: may this post buy a confirm attempt right now? */
export function confirmAttemptGate(
  key: string, now = Date.now(),
): { allow: boolean; reason: string | null } {
  if (!fxConfirmRetryOn()) return { allow: true, reason: null };
  const started = _inFlight.get(key) || 0;
  if (started && now - started < 3 * 60_000) {
    return { allow: false, reason: 'ai_skipped_confirm_inflight (a confirmation for this setup is already running)' };
  }
  const last = _lastFailedAt.get(key) || 0;
  const wait = fxConfirmRetryCooldownMs() - (now - last);
  if (last && wait > 0) {
    return { allow: false, reason: `ai_skipped_confirm_retry_cooldown (last confirmation failed; retry in ${Math.ceil(wait / 1000)}s)` };
  }
  return { allow: true, reason: null };
}

export function beginConfirmAttempt(key: string, now = Date.now()): void {
  if (fxConfirmRetryOn()) _inFlight.set(key, now);
}

/** realVerdict=true clears the failure clock; false starts the cooldown. */
export function endConfirmAttempt(key: string, realVerdict: boolean, now = Date.now()): void {
  _inFlight.delete(key);
  if (!fxConfirmRetryOn()) return;
  if (realVerdict) _lastFailedAt.delete(key);
  else {
    _lastFailedAt.set(key, now);
    if (_lastFailedAt.size > 5000) _lastFailedAt.clear();
  }
}

/** Test hook. */
export function _resetConfirmAttempts(): void {
  _inFlight.clear();
  _lastFailedAt.clear();
}
