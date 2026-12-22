// ── FX prop-mode shadow grading (Dec 14) ────────────────────────────────────
// Chris: "Prop is trading so paper not on." Shadow/brain grading must NOT
// depend on paper mode, the AI pool, Twelve Data, or the scanMarkets chain.
//
// Verified stall (Dec 14): fx_decision_shadow stuck 5,597 (Dec 13 06:27 UTC),
// brain_shadow_trades 0, outcomes 41. Causes, in order:
//  1. Decision/brain shadow only logged inside scanMarkets(); that chain
//     hung after its first post-restart scan (activity log: one scan, then
//     silence for hours, repeatedly) — scheduleScan only re-arms after the
//     scan completes, so one hung scan froze grading indefinitely.
//  2. When scans did run (Dec 14 09:33 UTC) Twelve Data key was invalid/
//     expired → no bars → no analysis → no shadow rows. Resolver also
//     priced shadows from Twelve Data bars, so even logged rows expired
//     unpriced.
//  3. The live prop path (POST /api/mt5/chart-data, EA confirms ~755/hr,
//     all REJECTED on drained AI pool) never logged a shadow at all.
//
// Fix: grade every directional MT5 confirm decision (approved OR rejected,
// budget-degraded included) into fx_decision_shadow + brain_shadow_trades,
// deduped 15m per user/symbol/direction (EA posts every few seconds), and
// resolve open shadows from the EA's own posted candles. No paper check, no
// AI spend, no orders. Kill switch FX_PROP_SHADOW=off.
import { pool } from '../db';
import { logDecisionShadow, fxShadowCostPrice, stampInvalidFxShadowLevels, fxShadowLevelsVerdict, fxShadowLevelGuardOn } from './fx-decision-shadow';
import { recordShadow, resolveShadows } from './brain-shadow';

export const fxPropShadowOn = () => process.env.FX_PROP_SHADOW !== 'off';

export interface PropConfirmInput {
  userId: number;
  symbol: string;
  signal: string;               // BUY | SELL | NEUTRAL (pre-confirm EA signal)
  confidence?: number | null;
  entry?: number | null;
  stopLoss?: number | null;
  takeProfit?: number | null;
  decision?: string | null;     // CONFIRMED | REJECTED | NULL
  stage?: string | null;        // ai_budget_blocked | gate_failed | ...
  gateBlock?: string | null;
  patterns?: string[] | null;
  timeframe?: string | null;
  // Dec 17 advisory-rescue audit stamps: the model's own confidence and
  // SMC verdict ride the prop_confirm row directly (previously only the
  // proposed score was stored, so the counterfactual audit needed a
  // time-join against confirmation logs).
  aiConfidence?: number | null;
  smcVerdict?: string | null;
  advisoryRescue?: boolean;
  bosType?: string | null;
  bosDirection?: string | null;
  confluenceConflict?: boolean;
  bosCandlesAgo?: number | null;
  candles?: Array<{ t?: any; h?: number; l?: number; c?: number }>;
}

/** Actual-strategy attribution from the confirm path's own pattern
 *  votes (Dec 14: the 80-trade record was all "prop_confirm" with no
 *  strategy stored — ORB/VP/breakout could not be broken out after
 *  the fact). Priority: session-open ORB window > volume-profile
 *  (VPALM) alignment > breakout > trend/momentum > mean-reversion >
 *  plain MT5 composite. Stored as brain_shadow source
 *  `prop_confirm:<label>` so mastery cards name the strategy. */
export function propConfirmStrategy(patterns?: string[] | null): string {
  const ps = (patterns ?? []).map((x) => String(x));
  const has = (re: RegExp) => ps.some((x) => re.test(x));
  if (has(/Breakout Window:/)) return 'orb_breakout';
  if (has(/VPALM Aligned/)) return 'volume_profile';
  if (has(/Breakout Volume Confirmed|\bBreakout\b/) && !has(/^Approaching/)) return 'breakout';
  if (has(/ADX Very Strong|Price (above|below) all MAs|MTF Aligned/)) return 'trend_momentum';
  if (has(/RSI (Overbought|Oversold)|Bollinger Band|Stochastic (OVERBOUGHT|OVERSOLD)/)) return 'mean_reversion';
  return 'mt5_composite';
}

const DEDUPE_MS = 15 * 60_000;
const _seen = new Map<string, number>();

/** Pure verdict: grade only directional setups with valid levels. */
export function propConfirmVerdict(i: PropConfirmInput): {
  grade: boolean; direction: 'BUY' | 'SELL' | null; acted: boolean; gateResult: string;
} {
  const dir = String(i.signal || '').toUpperCase();
  const direction = dir === 'BUY' || dir === 'SELL' ? dir : null;
  const entry = Number(i.entry), sl = Number(i.stopLoss), tp = Number(i.takeProfit);
  const levelsOk = !!direction && entry > 0 && sl > 0 && tp > 0 && entry !== sl &&
    (direction === 'BUY' ? sl < entry && tp > entry : sl > entry && tp < entry);
  const acted = String(i.decision || '').toUpperCase() === 'CONFIRMED';
  // Advisory rescue rows are decision=REJECTED by construction (the
  // model said PASS/no; the rescue exempted the veto), so acted can
  // never read true at grade time even when the rescue fills on
  // TradeLocker. Label pending-execution honestly here;
  // stampPropConfirmExecution writes the real outcome (acted/gate)
  // once the fan-out finishes.
  const gateResult = acted ? 'filled'
    : i.advisoryRescue ? 'advisory_rescue_pending_execution'
    : `blocked:${i.stage || 'rejected'}`;
  return { grade: levelsOk, direction, acted, gateResult };
}

export function shouldGradeNow(key: string, now = Date.now()): boolean {
  const last = _seen.get(key) || 0;
  if (now - last < DEDUPE_MS) return false;
  _seen.set(key, now);
  if (_seen.size > 5000) _seen.clear();
  return true;
}

/** Fire-and-forget. Never throws, never orders, never reads paper mode. */
export function gradePropConfirm(i: PropConfirmInput): void {
  try {
    if (!fxPropShadowOn()) return;
    // Resolve first, from EA candles — independent of Twelve Data.
    if (i.candles?.length) {
      const bars = i.candles
        .map(c => ({
          timestamp: (Number(c.t) < 1e12 ? Number(c.t) * 1000 : Number(c.t)),
          high: Number(c.h), low: Number(c.l),
        }))
        .filter(b => b.timestamp > 0 && b.high > 0 && b.low > 0);
      if (bars.length) {
        resolveShadows(i.userId, i.symbol, bars);
        void resolveDecisionShadowWithBars(i.userId, i.symbol, bars).catch(() => {});
      }
    }
    const v = propConfirmVerdict(i);
    if (!v.grade || !v.direction) return;
    if (!shouldGradeNow(`${i.userId}|${i.symbol}|${v.direction}`)) return;
    logDecisionShadow({
      userId: i.userId,
      scanId: `prop-${i.userId}-${Date.now()}`,
      lane: 'rules', mode: 'prop_confirm',
      symbol: i.symbol, acted: v.acted, picked: true,
      aiStatus: i.stage || null, direction: v.direction,
      score: i.confidence ?? null,
      terms: { source: 'mt5_confirm', decision: i.decision ?? null, gateBlock: i.gateBlock ?? null, tl_gate_block: null, strategy: propConfirmStrategy(i.patterns), patterns: (i.patterns ?? []).slice(0, 12), timeframe: i.timeframe ?? null, ai_confidence: i.aiConfidence ?? null, smc_verdict: i.smcVerdict ?? null, advisoryRescue: !!i.advisoryRescue, bos_type: i.bosType ?? null, bos_direction: i.bosDirection ?? null, confluence_conflict: !!i.confluenceConflict, bos_candles_ago: i.bosCandlesAgo ?? null, execution_outcome: null, tl_opened_total: null, ea_execute: null, tl_skip: null, stale_guard: null, size_stamp: null, rr_stamp: null, margin_stamp: null, basket_release_reason: null, basket_pending: null, basket_released: null },
      entry: i.entry, sl: i.stopLoss, tp: i.takeProfit,
      gateResult: v.gateResult,
    });
    if (!v.acted) {
      recordShadow(i.userId, {
        symbol: i.symbol, direction: v.direction, entry: Number(i.entry),
        stopLoss: i.stopLoss, takeProfit: i.takeProfit,
        source: `prop_confirm:${propConfirmStrategy(i.patterns)}`,
        reason: `prop confirm ${i.decision || 'rejected'} (${i.stage || 'unknown'})${i.gateBlock ? `: ${i.gateBlock}` : ''}`,
        rule: 'fx_brain_gate',
      });
    }
  } catch { /* grading must never break the trade path */ }
}

/** Stamp the DOWNSTREAM (TL/full-gate) block reason onto this setup's
 *  prop_confirm row (Dec 17 TL Gate audit). gradePropConfirm runs at
 *  confirm time, before the TL gates exist, so rows read
 *  `blocked:ai_returned` / acted=false with the real blocker only in
 *  journal logs. Called once the fan-out outcome is known and nothing
 *  filled: merges tl_gate_block into terms and sets gate_result to
 *  blocked:tl_gate. The insert is async, so retry briefly; matches the
 *  newest row for user/symbol/direction inside the dedupe window.
 *  Fire-and-forget, never throws. */
export function stampPropConfirmTlBlock(i: {
  userId: number; symbol: string; direction: string; reason: string;
}): void {
  const dir = String(i.direction || '').toUpperCase();
  if (dir !== 'BUY' && dir !== 'SELL') return;
  const reason = String(i.reason || '').slice(0, 300);
  if (!reason) return;
  const attempt = async (): Promise<boolean> => {
    try {
      const r = await pool.query(
        `UPDATE fx_decision_shadow
            SET terms = COALESCE(terms, '{}'::jsonb)
                        || jsonb_build_object('tl_gate_block', $4::text, 'gateBlock', $4::text),
                gate_result = 'blocked:tl_gate'
          WHERE id = (SELECT id FROM fx_decision_shadow
                       WHERE user_id=$1 AND symbol=$2 AND direction=$3
                         AND mode='prop_confirm'
                         AND created_at > now() - interval '20 minutes'
                       ORDER BY created_at DESC LIMIT 1)`,
        [i.userId, i.symbol, dir, reason]);
      return (r.rowCount ?? 0) > 0;
    } catch { return false; }
  };
  void (async () => {
    if (await attempt()) return;
    await new Promise((res) => setTimeout(res, 3000));
    if (await attempt()) return;
    await new Promise((res) => setTimeout(res, 7000));
    await attempt();
  })().catch(() => {});
}

/** Stamp the EXECUTION outcome onto a rescue prop_confirm row once
 *  the TradeLocker fan-out finishes (Dec 17 trace): acted/gate_result
 *  were set at grade time from decision=CONFIRMED, which a rescue
 *  (decision=REJECTED by construction) can never satisfy — acted read
 *  false even on a fill, and the real stop (chart-autotrade env off)
 *  lived only in mt5_confirm_diag.tl_skip. Matches only the newest
 *  advisoryRescue row for user/symbol/direction in the dedupe window
 *  so a deduped non-rescue row is never relabeled. Fire-and-forget,
 *  never throws; retries cover the async grade insert. */
export function stampPropConfirmExecution(i: {
  userId: number; symbol: string; direction: string;
  tlOpenedTotal: number; eaExecute: boolean;
  /** Proven fills only (Dec 18): a placed limit is opened-but-unfilled —
   *  acted/gate must not read 'filled' until a fill is proven. */
  tlFilledTotal?: number;
  tlSkipReason?: string | null; gateResult?: string | null;
  staleGuard?: { reason: string; detail: string; freshPrice: number | null } | null;
  sizeStamp?: { mismatch: boolean; intended: number | null; sent: number | null; broker: number | null; ratio: number | null } | null;
  // Dec 18 queue-1 stamps: planned rr vs the floor it was judged against
  // (rescue lane 1.5 vs standard 2.0), the margin calc actually applied
  // (quote conversion basis — the JPY bug), why the basket slot was handed
  // back downstream, and any rescue limit left working (pending expiry
  // release stamps basket_released later via stampPropConfirmBasketRelease).
  rrStamp?: { rr: number | null; minRR: number; lane: string } | null;
  marginStamp?: Record<string, unknown> | null;
  basketReleaseReason?: string | null;
  basketPending?: Array<{ orderId: string; connectionId: string; orderType: string }> | null;
}): void {
  const dir = String(i.direction || '').toUpperCase();
  if (dir !== 'BUY' && dir !== 'SELL') return;
  const opened = Math.max(0, Math.floor(Number(i.tlOpenedTotal) || 0));
  const filled = i.tlFilledTotal != null
    ? Math.max(0, Math.floor(Number(i.tlFilledTotal) || 0)) : opened;
  const outcome = filled > 0 ? 'tl_filled'
    : opened > 0 ? 'tl_pending_unfilled'
    : i.eaExecute ? 'ea_execute_no_tl_fill' : 'no_tl_fill';
  const gate = filled > 0 ? 'filled'
    : (String(i.gateResult || '').trim() || (opened > 0 ? 'pending_unfilled' : 'blocked:no_tl_fill'));
  const skip = String(i.tlSkipReason || '').slice(0, 500) || null;
  const attempt = async (): Promise<boolean> => {
    try {
      const r = await pool.query(
        `UPDATE fx_decision_shadow
            SET acted = $4::boolean,
                gate_result = $5::text,
                terms = COALESCE(terms, '{}'::jsonb)
                        || jsonb_build_object(
                             'execution_outcome', $6::text,
                             'tl_opened_total', $7::int,
                             'ea_execute', $8::boolean,
                             'tl_skip', $9::text,
                             'stale_guard', $10::jsonb,
                             'size_stamp', $11::jsonb,
                             'rr_stamp', $12::jsonb,
                             'margin_stamp', $13::jsonb,
                             'basket_release_reason', $14::text,
                             'basket_pending', $15::jsonb,
                             'tl_gate_block', CASE WHEN $4::boolean THEN NULL ELSE $9::text END)
          WHERE id = (SELECT id FROM fx_decision_shadow
                       WHERE user_id=$1 AND symbol=$2 AND direction=$3
                         AND mode='prop_confirm'
                         AND terms->>'advisoryRescue' = 'true'
                         AND created_at > now() - interval '20 minutes'
                       ORDER BY created_at DESC LIMIT 1)`,
        [i.userId, i.symbol, dir, filled > 0, gate, outcome, opened, !!i.eaExecute, skip, i.staleGuard ? JSON.stringify(i.staleGuard) : null, i.sizeStamp ? JSON.stringify(i.sizeStamp) : null, i.rrStamp ? JSON.stringify(i.rrStamp) : null, i.marginStamp ? JSON.stringify(i.marginStamp) : null, i.basketReleaseReason ? String(i.basketReleaseReason).slice(0, 200) : null, i.basketPending?.length ? JSON.stringify(i.basketPending) : null]);
      return (r.rowCount ?? 0) > 0;
    } catch { return false; }
  };
  void (async () => {
    if (await attempt()) return;
    await new Promise((res) => setTimeout(res, 3000));
    if (await attempt()) return;
    await new Promise((res) => setTimeout(res, 7000));
    await attempt();
  })().catch(() => {});
}

/** Stamp a LATER basket-slot hand-back onto the rescue prop_confirm row
 *  (Dec 18): a rescue limit that expires/cancels unfilled hours after
 *  placement releases the slot in the pending sweep, long past the 20-min
 *  execution-stamp window — match the newest advisoryRescue row for
 *  user/symbol/direction inside 24h and record why/when the slot freed,
 *  so the next audit sees the release instead of 17 unexplained cap
 *  blocks. Fire-and-forget, never throws. */
export function stampPropConfirmBasketRelease(i: {
  userId: number; symbol: string; direction: string;
  reason: string; orderId?: string | null;
}): void {
  const dir = String(i.direction || '').toUpperCase();
  if (dir !== 'BUY' && dir !== 'SELL') return;
  const reason = String(i.reason || '').slice(0, 200);
  if (!reason) return;
  void pool.query(
    `UPDATE fx_decision_shadow
        SET terms = COALESCE(terms, '{}'::jsonb)
                    || jsonb_build_object(
                         'basket_released', true,
                         'basket_release_reason', $4::text,
                         'basket_release_order_id', $5::text,
                         'basket_released_at', now()::text)
      WHERE id = (SELECT id FROM fx_decision_shadow
                   WHERE user_id=$1 AND symbol=$2 AND direction=$3
                     AND mode='prop_confirm'
                     AND terms->>'advisoryRescue' = 'true'
                     AND created_at > now() - interval '24 hours'
                   ORDER BY created_at DESC LIMIT 1)`,
    [i.userId, i.symbol, dir, reason, i.orderId ? String(i.orderId) : null],
  ).catch(() => {});
}

let _resolving = false;
/** Resolve open decision-shadow rows for one symbol from EA-posted bars. */
export async function resolveDecisionShadowWithBars(
  userId: number, symbol: string,
  bars: Array<{ timestamp: number; high: number; low: number; close?: number }>,
): Promise<number> {
  if (_resolving || !bars.length) return 0;
  _resolving = true;
  let resolved = 0;
  try {
    // Level-guard pre-pass (same stamp as the Twelve Data resolver):
    // pip-distance levels stored as prices never price against EA bars.
    await stampInvalidFxShadowLevels({ userId, symbol });
    const { rows } = await pool.query(
      `SELECT id, direction, entry, sl, tp, created_at FROM fx_decision_shadow
        WHERE user_id=$1 AND symbol=$2 AND resolved_at IS NULL AND picked
          AND entry IS NOT NULL AND sl IS NOT NULL AND tp IS NOT NULL
        ORDER BY created_at LIMIT 60`, [userId, symbol]);
    // Broker-time parity with brain-shadow resolveShadows: EA bars can
    // be stamped UTC+2/+3, making already-known bars look future —
    // walking them is lookahead (decision book hit 226 TP / 22 SL).
    // Shift future bars back by whole hours; score closed bars only.
    const _now = Date.now();
    const _last = bars.length ? Math.max(...bars.map((b) => b.timestamp)) : 0;
    const _shift = _last > _now + 60_000 ? Math.round((_last - _now) / 3_600_000) * 3_600_000 : 0;
    const sorted = bars.map((b) => ({ ...b, timestamp: b.timestamp - _shift }))
      .filter((b) => b.timestamp + 15 * 60_000 <= _now)
      .sort((a, b) => a.timestamp - b.timestamp);
    for (const r of rows) {
      const t0 = new Date(r.created_at).getTime();
      const entry = Number(r.entry), sl = Number(r.sl), tp = Number(r.tp);
      if (fxShadowLevelGuardOn() && !fxShadowLevelsVerdict(r.direction, entry, sl, tp).valid) {
        await pool.query(`UPDATE fx_decision_shadow SET resolved_at=now(), outcome='invalid_levels', r_multiple=NULL WHERE id=$1 AND resolved_at IS NULL`, [r.id]).catch(() => {});
        continue;
      }
      const risk = Math.abs(entry - sl);
      if (!(risk > 0)) continue;
      const buy = String(r.direction).toUpperCase() === 'BUY';
      let outcome: string | null = null, exit = 0, lastClose = entry;
      for (const b of sorted) {
        if (b.timestamp < t0) continue;
        if (Number(b.close) > 0) lastClose = Number(b.close);
        const hitSl = buy ? b.low <= sl : b.high >= sl;
        const hitTp = buy ? b.high >= tp : b.low <= tp;
        if (hitSl) { outcome = 'sl'; exit = sl; break; } // same-bar ambiguity -> stop
        if (hitTp) { outcome = 'tp'; exit = tp; break; }
      }
      // Timeout exits at the last known close, not entry (Dec 17: the
      // old exit=entry scored every timeout exactly 0R, flattering the
      // prop_confirm book the counterfactual audit read).
      if (!outcome && Date.now() - t0 > 24 * 3_600_000) { outcome = 'timeout'; exit = lastClose; }
      if (!outcome) continue;
      // Spread cost charged in R, same model as the decision-shadow
      // resolver (Dec 17: prop resolver charged none).
      const move = (buy ? exit - entry : entry - exit) - fxShadowCostPrice(symbol);
      const upd = await pool.query(
        `UPDATE fx_decision_shadow SET resolved_at=now(), outcome=$2, r_multiple=$3
          WHERE id=$1 AND resolved_at IS NULL`, [r.id, outcome, move / risk]);
      if (upd.rowCount) resolved++;
    }
  } finally { _resolving = false; }
  return resolved;
}
