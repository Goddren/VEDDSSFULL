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
import { logDecisionShadow } from './fx-decision-shadow';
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
  candles?: Array<{ t?: any; h?: number; l?: number; c?: number }>;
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
  return {
    grade: levelsOk,
    direction,
    acted,
    gateResult: acted ? 'filled' : `blocked:${i.stage || 'rejected'}`,
  };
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
      terms: { source: 'mt5_confirm', decision: i.decision ?? null, gateBlock: i.gateBlock ?? null },
      entry: i.entry, sl: i.stopLoss, tp: i.takeProfit,
      gateResult: v.gateResult,
    });
    if (!v.acted) {
      recordShadow(i.userId, {
        symbol: i.symbol, direction: v.direction, entry: Number(i.entry),
        stopLoss: i.stopLoss, takeProfit: i.takeProfit,
        source: 'prop_confirm',
        reason: `prop confirm ${i.decision || 'rejected'} (${i.stage || 'unknown'})${i.gateBlock ? `: ${i.gateBlock}` : ''}`,
        rule: 'fx_brain_gate',
      });
    }
  } catch { /* grading must never break the trade path */ }
}

let _resolving = false;
/** Resolve open decision-shadow rows for one symbol from EA-posted bars. */
export async function resolveDecisionShadowWithBars(
  userId: number, symbol: string,
  bars: Array<{ timestamp: number; high: number; low: number }>,
): Promise<number> {
  if (_resolving || !bars.length) return 0;
  _resolving = true;
  let resolved = 0;
  try {
    const { rows } = await pool.query(
      `SELECT id, direction, entry, sl, tp, created_at FROM fx_decision_shadow
        WHERE user_id=$1 AND symbol=$2 AND resolved_at IS NULL AND picked
          AND entry IS NOT NULL AND sl IS NOT NULL AND tp IS NOT NULL
        ORDER BY created_at LIMIT 60`, [userId, symbol]);
    const sorted = [...bars].sort((a, b) => a.timestamp - b.timestamp);
    for (const r of rows) {
      const t0 = new Date(r.created_at).getTime();
      const entry = Number(r.entry), sl = Number(r.sl), tp = Number(r.tp);
      const risk = Math.abs(entry - sl);
      if (!(risk > 0)) continue;
      const buy = String(r.direction).toUpperCase() === 'BUY';
      let outcome: string | null = null, exit = 0;
      for (const b of sorted) {
        if (b.timestamp < t0) continue;
        const hitSl = buy ? b.low <= sl : b.high >= sl;
        const hitTp = buy ? b.high >= tp : b.low <= tp;
        if (hitSl) { outcome = 'sl'; exit = sl; break; }
        if (hitTp) { outcome = 'tp'; exit = tp; break; }
      }
      if (!outcome && Date.now() - t0 > 24 * 3_600_000) { outcome = 'timeout'; exit = entry; }
      if (!outcome) continue;
      const move = buy ? exit - entry : entry - exit;
      const upd = await pool.query(
        `UPDATE fx_decision_shadow SET resolved_at=now(), outcome=$2, r_multiple=$3
          WHERE id=$1 AND resolved_at IS NULL`, [r.id, outcome, move / risk]);
      if (upd.rowCount) resolved++;
    }
  } finally { _resolving = false; }
  return resolved;
}
