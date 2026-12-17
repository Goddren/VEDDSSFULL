// ── Brain trade bucketing time (Dec 17, 2026) ──────────────────────────────
// TL Gate audit: runBrainLearning bucketed ai_trade_results by created_at
// (import/insert time), not closed_at. All 40 TradeLocker history rows were
// reconciled in one import (created_at = Dec 10 16:27 UTC, NY session) while
// actual closes spanned Nov 9–30 across sessions — so every pair's whole
// history landed in "NY", fabricating GBPJPY NY 33% WR (n=9) and shutting
// Gate 2e for exactly the pairs with enough (mislabeled) data. Correct
// bucketing by closed_at: GBPJPY NY 60% (n=5, below min sample), USDJPY
// NY n=0 — neither advisory rescue would have been blocked.
//
// Session/hour/day stats must bucket by when the trade CLOSED (matching the
// paper rows, which already use closed_at). created_at is only a fallback
// when closed_at is missing/invalid. Thresholds unchanged.

/** The instant a closed trade belongs to for session/hour/day stats:
 *  closed_at first, created_at only as fallback. Null when neither parses. */
export function brainBucketDate(closedAt: unknown, createdAt: unknown): Date | null {
  for (const v of [closedAt, createdAt]) {
    if (v == null || v === '') continue;
    const d = v instanceof Date ? v : new Date(v as any);
    if (Number.isFinite(d.getTime())) return d;
  }
  return null;
}

export function brainBucketHour(closedAt: unknown, createdAt: unknown): number {
  return brainBucketDate(closedAt, createdAt)?.getUTCHours() ?? 0;
}

export function brainBucketDay(closedAt: unknown, createdAt: unknown): number {
  return brainBucketDate(closedAt, createdAt)?.getUTCDay() ?? 0;
}
