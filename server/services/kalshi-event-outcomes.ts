// ─────────────────────────────────────────────────────────────────────────────
// Kalshi EVENT outcome grading (Dec 14, 2026 audit: kalshi_brain_outcomes
// held 0 rows while three event shadow lanes — weather, sports,
// late-favorite — were closing trades nobody graded, and paper closes in
// the event engine were stamped source='live').
//
// What this module does, shadow/paper only:
//  • Every closed event shadow trade (weather / sports / late-favorite)
//    writes ONE kalshi_brain_outcomes row, idempotent on
//    (user_id, source, source_ref) — re-running the sync is a no-op.
//    Source is 'event_shadow:weather' | ':sports' | ':late_favorite' so
//    shadow evidence is never mistaken for live evidence.
//  • Expired shadow rows (market closed, no result inside 72h, excluded
//    from stats) get re-checked against Kalshi's posted result on a
//    throttled sweep: if a result has since posted, the trade closes at
//    settlement exactly like its lane resolver would have closed it and
//    then grades; if still no result, it stays expired and NO outcome
//    row is invented. Honest empty beats fabricated grading.
//  • The event engine's paper closes write source='paper' +
//    source_ref='engine:<trade id>' through the same idempotent insert
//    (kalshi-engine.ts _finalizeKalshiClose).
//
// Live isolation: kalshi-brain.ts learnFromKalshiTrades EXCLUDES
// 'event_shadow:%' and 'paper' sources — these rows are a grading
// record, not live sizing input. Promoting shadow evidence into the
// live brain is Chris's tap, later, with proof. No orders, no live
// gates touched. Kill switch: KALSHI_EVENT_OUTCOMES=off.
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';
import { ensureKalshiBrainTables } from './ensure-kalshi-brain-tables';
import { getKalshiMarketStatus } from './kalshi';

export const kalshiEventOutcomesEnabled = () => process.env.KALSHI_EVENT_OUTCOMES !== 'off';

export interface KalshiOutcomeRow {
  userId: number;
  coin: string;
  timeframe: string;
  strategy: string;
  direction: string; // 'BUY' | 'SELL'
  strikeType: string | null;
  entryPriceCents: number | null;
  confidence: number | null;
  edgePct: number | null;
  valueScore: number | null;
  modelProbPct: number | null;
  agreement: number | null;
  hourUtc: number | null;
  holdingMinutes: number | null;
  exitReason: string | null;
  result: 'WIN' | 'LOSS' | 'BREAKEVEN';
  profitLoss: number;
  source: string;
  sourceRef: string;
  closedAt: Date;
}

const numOrNull = (v: unknown): number | null => {
  if (v == null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const resultOf = (pnl: number): KalshiOutcomeRow['result'] =>
  pnl > 0 ? 'WIN' : pnl < 0 ? 'LOSS' : 'BREAKEVEN';
const holdMinutes = (openedAt: unknown, closedAt: unknown): number | null => {
  const o = openedAt ? new Date(openedAt as any).getTime() : NaN;
  const c = closedAt ? new Date(closedAt as any).getTime() : NaN;
  return Number.isFinite(o) && Number.isFinite(c) ? Math.max(0, Math.round((c - o) / 60_000)) : null;
};
const hourUtcOf = (openedAt: unknown): number | null => {
  const o = openedAt ? new Date(openedAt as any).getTime() : NaN;
  return Number.isFinite(o) ? new Date(o).getUTCHours() : null;
};

/**
 * Map one closed event-shadow trade row (any of the three lanes' shape)
 * to a brain-outcome row. Returns null when the row is not gradeable
 * evidence: not closed, excluded from stats, or no booked return — the
 * sync writes nothing for those, ever. Profit is the lane's own booked
 * net: notional × return_pct/100 (return_pct is already net of the
 * lane's fee estimate). Pure — fixture-pinned in the check script.
 */
export function eventShadowOutcomeRow(
  lane: 'weather' | 'sports' | 'late_favorite',
  t: Record<string, any>,
): KalshiOutcomeRow | null {
  if (String(t.status) !== 'closed') return null;
  if (t.exclude_from_stats === true) return null;
  const returnPct = numOrNull(t.return_pct);
  const notional = numOrNull(t.notional_usd);
  if (returnPct == null || notional == null || !(notional > 0)) return null;
  const pnl = Math.round(((notional * returnPct) / 100) * 100) / 100;
  const coin = lane === 'weather'
    ? `WX-${String(t.city_code || 'UNK')}`
    : lane === 'sports'
      ? `SPORTS-${String(t.league || 'UNK')}`
      : `LATEFAV-${String(t.category || 'UNK')}`;
  const edge = lane === 'sports' ? numOrNull(t.divergence_cents) : numOrNull(t.edge_cents);
  const modelProb = lane === 'sports' ? numOrNull(t.book_prob_pct) : numOrNull(t.model_prob_pct);
  const closedAt = t.closed_at ? new Date(t.closed_at) : new Date();
  return {
    userId: Number(t.user_id),
    coin,
    timeframe: 'event_shadow',
    strategy: String(t.strategy || `kalshi_${lane}_shadow`),
    direction: 'BUY', // every event shadow lane buys YES outright
    strikeType: t.strike_type == null ? null : String(t.strike_type),
    entryPriceCents: numOrNull(t.entry_price_cents) == null ? null : Math.round(Number(t.entry_price_cents)),
    confidence: numOrNull(t.confidence),
    edgePct: edge,
    valueScore: null,
    modelProbPct: modelProb,
    agreement: null,
    hourUtc: hourUtcOf(t.opened_at),
    holdingMinutes: holdMinutes(t.opened_at, t.closed_at),
    exitReason: t.exit_reason == null ? 'settlement' : String(t.exit_reason),
    result: resultOf(pnl),
    profitLoss: pnl,
    source: `event_shadow:${lane}`,
    sourceRef: `${lane}:${t.id}`,
    closedAt: Number.isFinite(closedAt.getTime()) ? closedAt : new Date(),
  };
}

/**
 * Idempotent outcome insert. Returns true only when a row was actually
 * written; a replay of the same (user, source, source_ref) writes
 * nothing and returns false. Never throws into a lane cycle.
 */
export async function recordKalshiOutcome(row: KalshiOutcomeRow): Promise<boolean> {
  if (!kalshiEventOutcomesEnabled()) return false;
  try {
    await ensureKalshiBrainTables();
    const res = await pool.query(
      `INSERT INTO kalshi_brain_outcomes
         (user_id, coin, timeframe, strategy, direction, strike_type, entry_price_cents,
          confidence, edge_pct, value_score, model_prob_pct, agreement, hour_utc,
          holding_minutes, exit_reason, result, profit_loss, source, source_ref, closed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)
       ON CONFLICT (user_id, source, source_ref) WHERE source_ref IS NOT NULL DO NOTHING
       RETURNING id`,
      [row.userId, row.coin, row.timeframe, row.strategy, row.direction, row.strikeType,
       row.entryPriceCents, row.confidence, row.edgePct, row.valueScore, row.modelProbPct,
       row.agreement, row.hourUtc, row.holdingMinutes, row.exitReason, row.result,
       row.profitLoss, row.source, row.sourceRef, row.closedAt]);
    return (res.rowCount ?? 0) > 0;
  } catch (e: any) {
    console.error('[kalshi-event-outcomes] outcome write failed (non-fatal):', e?.message ?? e);
    return false;
  }
}

const LANES = [
  { lane: 'weather' as const, table: 'kalshi_weather_shadow_trades', context: 'kalshi_weather_shadow_context' },
  { lane: 'sports' as const, table: 'kalshi_sports_shadow_trades', context: 'kalshi_sports_shadow_context' },
  { lane: 'late_favorite' as const, table: 'kalshi_late_favorite_shadow_trades', context: 'kalshi_late_favorite_shadow_context' },
];

export const kalshiBinaryClampOn = () => process.env.KALSHI_BINARY_CLAMP !== 'off';

/** Net binary return % with the loss floored at −100% (−1R).
 *  Dec 21, 2026 shadow-grading audit: every event lane booked a NO
 *  settlement as gross −100% MINUS the entry-fee estimate, i.e.
 *  −103.99%…−105.81% (R −1.05) — impossible for a binary YES bought
 *  outright, where the whole stake (fee included in the stake the lane
 *  notional represents) is the max loss. The fee estimate is a cost
 *  model stamped on the row, not extra stake at risk. So the booked
 *  return floors at −100%; wins are untouched (gross − fee, exactly as
 *  before). The raw fee-inclusive figure stays reconstructable from the
 *  stored columns: gross_return_pct − fee_pct. Already-resolved prod
 *  rows are NOT restamped by this change (separate call).
 *  Kill switch: KALSHI_BINARY_CLAMP=off restores gross − fee. Pure. */
export function clampBinaryReturnPct(grossReturnPct: number, feePct: number): number {
  const raw = grossReturnPct - (Number(feePct) || 0);
  if (!kalshiBinaryClampOn()) return raw;
  return Math.max(-100, raw);
}

/** Settlement return % — the identical formula each lane resolver books
 *  (gross binary payoff minus the stamped fee estimate, loss floored at
 *  −100% via clampBinaryReturnPct). Pure. */
export function eventSettlementReturnPct(entryCents: number, resultYes: boolean, feePct: number): number {
  const gross = resultYes ? ((100 - entryCents) / entryCents) * 100 : -100;
  return clampBinaryReturnPct(gross, feePct);
}

/**
 * Re-check expired shadow rows against Kalshi's posted result. A result
 * that has since posted closes the trade at settlement (same booking as
 * the lane resolvers) and un-excludes it — it is real evidence now. No
 * result → the row stays expired, excluded, ungraded. Throttled per
 * user (default hourly) so lane cycles don't hammer the market API for
 * rows that may never settle. Returns how many expired rows resolved.
 */
const _expiredSweepAt = new Map<number, number>();
export async function resolveExpiredKalshiEventShadow(userId: number, force = false): Promise<number> {
  if (!kalshiEventOutcomesEnabled()) return 0;
  const throttleMs = (() => {
    const n = Number(process.env.KALSHI_EVENT_EXPIRED_SWEEP_MIN ?? 60);
    return (Number.isFinite(n) && n > 0 ? n : 60) * 60_000;
  })();
  if (!force && Date.now() - (_expiredSweepAt.get(userId) || 0) < throttleMs) return 0;
  _expiredSweepAt.set(userId, Date.now());
  let resolved = 0;
  for (const { table, context } of LANES) {
    const { rows } = await pool.query(
      `SELECT id, ticker, entry_price_cents, fee_pct, opened_at
         FROM ${table} WHERE user_id=$1 AND status='expired' ORDER BY id ASC LIMIT 50`,
      [userId]).catch(() => ({ rows: [] as any[] }));
    for (const t of rows) {
      try {
        const st = await getKalshiMarketStatus(String(t.ticker));
        if (!st || (st.result !== 'yes' && st.result !== 'no')) continue; // still no result — honest expired
        const yes = st.result === 'yes';
        const entry = Number(t.entry_price_cents);
        if (!(entry > 0)) continue;
        const ret = eventSettlementReturnPct(entry, yes, Number(t.fee_pct) || 0);
        const gross = yes ? ((100 - entry) / entry) * 100 : -100;
        const upd = await pool.query(
          `UPDATE ${table}
              SET status='closed', result=$2, exit_price_cents=$3, exit_reason='settlement_late',
                  gross_return_pct=$4, return_pct=$5, r_multiple=$6,
                  exclude_from_stats=false, closed_at=now()
            WHERE id=$1 AND status='expired'`,
          [t.id, st.result, yes ? 100 : 0, gross, ret, ret / 100]);
        if (!upd.rowCount) continue;
        await pool.query(
          `UPDATE ${context}
              SET closed_at=now(), exit_reason='settlement_late',
                  hold_minutes=extract(epoch from (now() - $2::timestamptz)) / 60, net_pct=$3
            WHERE trade_id=$1`,
          [t.id, t.opened_at, ret]).catch(() => {});
        resolved++;
      } catch { /* fail-soft per row */ }
    }
  }
  if (resolved) console.log(`[kalshi-event-outcomes] expired sweep resolved ${resolved} late-settled shadow trade(s) for user ${userId}`);
  return resolved;
}

/**
 * Grade every closed event-shadow trade that has no outcome row yet
 * (backfill + steady state in one idempotent sweep), after giving
 * expired rows their late-settlement chance. Returns rows written;
 * zero is an honest answer when nothing closed. Bounded per lane.
 */
export async function syncClosedKalshiEventOutcomes(userId: number): Promise<number> {
  if (!kalshiEventOutcomesEnabled()) return 0;
  await ensureKalshiBrainTables().catch(() => {});
  await resolveExpiredKalshiEventShadow(userId).catch(() => 0);
  let written = 0;
  for (const { lane, table } of LANES) {
    const { rows } = await pool.query(
      `SELECT t.* FROM ${table} t
        WHERE t.user_id=$1 AND t.status='closed' AND t.exclude_from_stats IS NOT TRUE
          AND t.return_pct IS NOT NULL
          AND NOT EXISTS (
            SELECT 1 FROM kalshi_brain_outcomes o
             WHERE o.user_id=t.user_id AND o.source=$2 AND o.source_ref=$3 || t.id::text)
        ORDER BY t.id ASC LIMIT 200`,
      [userId, `event_shadow:${lane}`, `${lane}:`]).catch(() => ({ rows: [] as any[] }));
    for (const t of rows) {
      const row = eventShadowOutcomeRow(lane, t);
      if (row && await recordKalshiOutcome(row)) written++;
    }
  }
  return written;
}
