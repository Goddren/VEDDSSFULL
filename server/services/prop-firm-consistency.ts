// Shared FTMO-style consistency rule engine for prop-firm accounts.
//
// Rule: no single trading day's realized profit may exceed a set % of the
// account's NET total realized profit (e.g. 20%) — denominator is net
// challenge profit (red days included), computed by the shared
// consistency-math.ts so this audit/monitor and the FX engine halt can
// never disagree again (Dec 15: 77% halt vs 37.7% journal). Real prop firms fail an
// evaluation (or reduce a payout) over this — it exists to prove profits
// come from a repeatable process, not one lucky day.
//
// This replaces four separate, hand-copied, in-memory-only implementations
// (server/services/live-trading-engine.ts, futures-scanner.ts, options-scanner.ts,
// cryptocom-scanner.ts) that each reset to zero on every deploy/restart — a real
// compliance risk for a live funded account mid-challenge. This module is
// backed by the durable `prop_firm_daily_pnl` table (one row per connection per
// prop trading day — 5 PM America/New_York boundary from Dec 17, 2026,
// see prop-trading-day.ts) so the ratio survives restarts and is the single source of
// truth for Gate 0, the size-tapering logic, and the client-facing monitor.

import { pool } from '../db';
import { computeConsistency } from './consistency-math';
import { propTradingDayKey, todayPropTradingDayKey } from './prop-trading-day';

export const DEFAULT_CONSISTENCY_THRESHOLD_PCT = 20;

// Below this fraction of the threshold, trade at full size (safe zone).
const TAPER_START_FRACTION = 0.7;
// Floor multiplier once inside the taper zone but not yet breached.
const TAPER_FLOOR_MULTIPLIER = 0.25;

export type ConsistencyStatus = 'safe' | 'warning' | 'breached' | 'disabled';

export interface ConsistencyResult {
  connectionId: number;
  connectionType: string;
  enabled: boolean;
  thresholdPct: number;
  todayPnl: number;
  totalPositivePnl: number;
  /** Net challenge profit (red days included) — the ratio denominator. */
  netTotalPnl?: number;
  /** False when net ≤ 0: ratio not measurable, never blocks. */
  ratioMeasurable?: boolean;
  ratioPct: number; // today's (positive) profit as % of NET challenge profit
  maxDayPnl?: number;       // biggest single positive day
  maxDayRatioPct?: number;  // maxDay / total — the REAL prop-firm consistency ratio
  dilutionActive?: boolean; // account is stuck (past big day breaches) → daily-cap dilution engaged
  status: ConsistencyStatus;
  sizeMultiplier: number; // 0 (hard block) .. 1 (full size)
  hardBlocked: boolean;
  guidance: string;
}

function todayUtcDateStr(): string {
  // Name kept for call-site stability; value is the prop trading-day key
  // (5 PM ET boundary, prop-trading-day.ts).
  return todayPropTradingDayKey();
}

// When an account is "stuck" (a past big day already exceeds the cap), each new
// dilution day is held to this fraction of the biggest day so it never becomes a
// new max — leaving margin below the historical max while total grows.
const DILUTION_DAY_FRACTION = 0.8;

export interface ConsistencyPlan {
  passing: boolean;              // max-day ratio already ≤ threshold
  thresholdPct: number;
  totalPositivePnl: number;
  netTotalPnl?: number;          // net challenge profit — the denominator
  maxDayPnl: number;             // the single biggest positive day (the binding day)
  maxDayDate: string | null;
  maxDayRatioPct: number;        // maxDay / total — the REAL prop-firm consistency ratio
  // To pass, total must reach this (maxDay becomes exactly threshold% of it):
  targetTotalPnl: number;
  additionalProfitNeeded: number;
  // A safe per-day profit cap for the dilution days (stays under the historical
  // max so it can't become a new breach):
  safeDailyProfitCap: number;
  estDaysNeeded: number;
  // How many times the current total profit must grow to pass (targetTotal/total).
  growthMultiple: number;
  // 'passing' | 'achievable' (≤1.5×) | 'hard' (≤2.5×) | 'unrealistic' (>2.5× — the
  // one big day dwarfs everything; grinding it down is impractical, consider reset).
  feasibility: 'passing' | 'achievable' | 'hard' | 'unrealistic';
  recommendation: string;
  summary: string;
}

/**
 * Compute what it takes to bring a STUCK account's consistency ratio under the
 * cap. The real rule is maxSingleDay / totalProfit ≤ threshold. Since the big
 * day is already banked and can't be reduced, the only lever is to add profit on
 * OTHER days — each small enough not to become a new max — until total grows
 * enough that the big day is ≤ threshold% of it. At a 20% cap that means total
 * must reach 5× the biggest day.
 */
export async function getConsistencyPlan(
  connectionId: number,
  connectionType: string,
  thresholdPct: number | null | undefined,
): Promise<ConsistencyPlan> {
  const threshold = (typeof thresholdPct === 'number' && thresholdPct > 0)
    ? thresholdPct
    : DEFAULT_CONSISTENCY_THRESHOLD_PCT;
  const frac = threshold / 100;

  let rows: Array<{ trade_date: string; realized_pnl: string | number }> = [];
  try {
    const { rows: r } = await pool.query(
      `SELECT trade_date, realized_pnl FROM prop_firm_daily_pnl WHERE connection_id = $1 AND connection_type = $2`,
      [connectionId, connectionType]
    );
    rows = r;
  } catch (err: any) {
    console.error('[Consistency] Plan read failed (defaulting to empty):', err?.message ?? err);
  }

  // Shared net-denominator math (consistency-math.ts) — the same
  // computation the engine halt uses, over this ledger's day series.
  const math = computeConsistency(
    rows.map((r) => ({
      date: String(r.trade_date).slice(0, 10),
      pnl: typeof r.realized_pnl === 'number' ? r.realized_pnl : parseFloat(r.realized_pnl || '0'),
    })),
    todayUtcDateStr(),
  );
  const totalPositive = math.totalPositivePnl;
  const netTotal = math.netTotalPnl;
  const denominator = math.denominatorPnl;
  const maxDayPnl = math.maxDayPnl;
  const maxDayDate = math.maxDayDate;

  const maxDayRatioPct = math.maxDayRatioPct;
  // Net ≤ 0 with a green day on record is NOT passing — there is no net
  // profit yet for the biggest day to be a share of. It is also not a
  // halt (ratio not measurable); the plan is to grow net to the target.
  const passing = maxDayPnl <= 0 || (math.ratioMeasurable && maxDayRatioPct <= threshold);

  // Net total needed so the biggest day is exactly threshold% of it.
  const targetTotalPnl = maxDayPnl > 0 ? maxDayPnl / frac : 0;
  const additionalProfitNeeded = Math.max(0, targetTotalPnl - denominator);
  // Each dilution day capped below the historical max so it can't become a new
  // breach (and stays under threshold% of the eventual target total).
  const safeDailyProfitCap = maxDayPnl > 0 ? Math.max(1, round2(maxDayPnl * DILUTION_DAY_FRACTION)) : 0;
  const estDaysNeeded = additionalProfitNeeded > 0 && safeDailyProfitCap > 0
    ? Math.ceil(additionalProfitNeeded / safeDailyProfitCap)
    : 0;

  // Feasibility: how many times total profit must grow to dilute the big day out.
  const growthMultiple = denominator > 0 && targetTotalPnl > 0 ? targetTotalPnl / denominator : 0;
  let feasibility: ConsistencyPlan['feasibility'];
  if (passing) feasibility = 'passing';
  else if (!math.ratioMeasurable) feasibility = estDaysNeeded <= 10 ? 'achievable' : 'hard';
  else if (growthMultiple <= 1.5) feasibility = 'achievable';
  else if (growthMultiple <= 2.5) feasibility = 'hard';
  else feasibility = 'unrealistic';

  let recommendation: string;
  if (passing) {
    recommendation = 'Consistency requirement met — request the payout / evaluation pass.';
  } else if (feasibility === 'achievable') {
    recommendation = `Keep VEDD's auto-dilution on — small green days at ≤ $${safeDailyProfitCap}/day will clear the cap in ~${estDaysNeeded} day(s).`;
  } else if (feasibility === 'hard') {
    recommendation = `Doable but slow: total profit must ${growthMultiple.toFixed(1)}× (grind ~${estDaysNeeded} days at ≤ $${safeDailyProfitCap}/day). Auto-dilution will handle it, but weigh the days against a fresh reset.`;
  } else if (!math.ratioMeasurable) {
    recommendation = `Net challenge profit is $${round2(netTotal)} (not positive yet), so the consistency ratio is not measurable and does not block trading. Grow net profit to ~$${round2(targetTotalPnl)} (about $${round2(additionalProfitNeeded)} more, in even green days at ≤ $${safeDailyProfitCap}/day) for the biggest day ($${round2(maxDayPnl)}) to sit at the ${threshold}% cap.`;
  } else {
    recommendation = `⚠️ Impractical to dilute: your biggest day ($${round2(maxDayPnl)}) is so large that net profit would have to ${growthMultiple.toFixed(1)}× (to ~$${round2(targetTotalPnl)}) to get it under ${threshold}%. That's ~${estDaysNeeded} more grind days. Consider RESETTING this account and trading smaller, even days from the start so no single day dominates.`;
  }

  let summary: string;
  if (passing) {
    summary = math.ratioMeasurable
      ? `Consistency PASSING: biggest day $${round2(maxDayPnl)} is ${maxDayRatioPct.toFixed(1)}% of $${round2(denominator)} net profit (cap ${threshold}%).`
      : `No positive net profit recorded yet — nothing to evaluate.`;
  } else {
    summary = math.ratioMeasurable
      ? `Consistency STUCK at ${maxDayRatioPct.toFixed(1)}% (cap ${threshold}%). Biggest day $${round2(maxDayPnl)} of $${round2(denominator)} net profit. `
        + `To pass, grow net to $${round2(targetTotalPnl)} — about $${round2(additionalProfitNeeded)} more profit, spread across ~${estDaysNeeded} day(s) at ≤ $${safeDailyProfitCap}/day so no new day breaches the cap.`
      : `Consistency not measurable yet: net challenge profit is $${round2(netTotal)} (biggest day $${round2(maxDayPnl)}). No consistency block while net is not positive; grow net to ~$${round2(targetTotalPnl)} in even green days.`;
  }

  return {
    passing, thresholdPct: threshold, totalPositivePnl: round2(totalPositive), netTotalPnl: round2(netTotal),
    maxDayPnl: round2(maxDayPnl), maxDayDate, maxDayRatioPct: round2(maxDayRatioPct),
    targetTotalPnl: round2(targetTotalPnl), additionalProfitNeeded: round2(additionalProfitNeeded),
    safeDailyProfitCap, estDaysNeeded, growthMultiple: round2(growthMultiple),
    feasibility, recommendation, summary,
  };
}

function round2(n: number): number { return Math.round(n * 100) / 100; }

/**
 * Rebuild the durable daily P&L ledger for one connection from the broker's OWN
 * closed-trade history (not just VEDD-routed trades). This is what makes the
 * consistency ratio match the prop firm's dashboard: VEDD's live ledger only
 * captures days VEDD itself closed a trade, so accounts with manual trades (or
 * history predating the connection) read far lower than the firm shows. Pulling
 * the broker's full closed-trade P&L and grouping by UTC day fixes that.
 *
 * REPLACES the connection's existing rows (the broker history is the source of
 * truth and already includes any VEDD-executed trades, so merging would double
 * count). `closedTrades` = [{ profit, closeTime }] from getClosedTradesWithPnl.
 */
export async function rebuildDailyLedgerFromClosedTrades(
  userId: number,
  connectionId: number,
  connectionType: string,
  closedTrades: Array<{ profit: number; closeTime: string | number | Date }>,
  opts?: { force?: boolean },
): Promise<{ days: number; totalPositive: number; netTotal: number; maxDay: number; maxDayDate: string | null; tradesUsed: number }> {
  // Bucket realized P&L by prop trading day (5 PM ET boundary;
  // pre-Dec-17-2026 closes keep their legacy UTC bucket — no history rewrite).
  const byDay = new Map<string, number>();
  let used = 0;
  for (const t of closedTrades) {
    const pnl = Number(t.profit);
    if (!isFinite(pnl) || pnl === 0) continue;
    const d = new Date(t.closeTime);
    if (isNaN(d.getTime())) continue;
    const day = propTradingDayKey(d);
    byDay.set(day, (byDay.get(day) ?? 0) + pnl);
    used++;
  }

  // ── Destructive-rebuild guard ──────────────────────────────────────────────
  // This function REPLACES the connection's ledger, so a caller that hands it an
  // empty or truncated closed-trade list silently destroys real history. That is
  // not hypothetical: on 2026-09-18 a rate-limited ordersHistory read returned []
  // and erased 13 days of connection 31's P&L, resetting its consistency ratio
  // and the profit-split amount owed. getFilledOrders now throws instead of
  // returning [] on a failed read, but this is the backstop: never let a rebuild
  // delete substantially more than it restores.
  const { rows: existingRows } = await pool.query(
    `SELECT count(*)::int AS days FROM prop_firm_daily_pnl WHERE connection_id = $1 AND connection_type = $2`,
    [connectionId, connectionType]
  );
  const existingDays = Number(existingRows?.[0]?.days ?? 0);
  // `force` is the deliberate operator override — a guard with no escape hatch
  // blocks legitimate corrections (e.g. genuinely removing bad days). It must
  // never be wired to a default or a background job; only an explicit human
  // action should set it.
  if (opts?.force && existingDays > 0) {
    console.warn(`[Consistency] FORCED rebuild for connection ${connectionId}: replacing ${existingDays} day(s) with ${byDay.size}.`);
  }
  if (!opts?.force && existingDays > 0 && byDay.size === 0) {
    throw new Error(
      `Refusing to rebuild ledger for connection ${connectionId}: would delete ${existingDays} day(s) and write 0. ` +
      `The broker returned no closed trades — treat this as a failed read, not an empty account.`
    );
  }
  if (!opts?.force && existingDays >= 5 && byDay.size < existingDays / 2) {
    throw new Error(
      `Refusing to rebuild ledger for connection ${connectionId}: would shrink ${existingDays} day(s) to ${byDay.size}. ` +
      `This looks like a truncated broker read. Re-run when the broker history is complete, or pass force to override.`
    );
  }

  // Replace the connection's ledger atomically. (Prop daily -> FX brain
  // grading hooks in after the commit below.)
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `DELETE FROM prop_firm_daily_pnl WHERE connection_id = $1 AND connection_type = $2`,
      [connectionId, connectionType]
    );
    for (const [day, pnl] of Array.from(byDay)) {
      await client.query(
        `INSERT INTO prop_firm_daily_pnl (user_id, connection_id, connection_type, trade_date, realized_pnl)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (connection_id, connection_type, trade_date)
         DO UPDATE SET realized_pnl = $5, updated_at = now()`,
        [userId, connectionId, connectionType, day, round2(pnl)]
      );
    }
    await client.query('COMMIT');
  } catch (err: any) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  // Grade the rebuilt days into the FX brain's separate prop_daily
  // bucket (prop-pnl-brain.ts) — re-grades in place, prunes removed
  // days, never touches trade stats. Fire-and-forget, fail-soft.
  try {
    const { gradePropDailySoon } = await import('./prop-pnl-brain');
    gradePropDailySoon(userId, connectionId, connectionType);
  } catch { /* learning hook must never break the ledger */ }

  const math = computeConsistency(
    Array.from(byDay.entries()).map(([date, pnl]) => ({ date, pnl })), todayUtcDateStr());
  return { days: byDay.size, totalPositive: math.totalPositivePnl, netTotal: math.netTotalPnl, maxDay: math.maxDayPnl, maxDayDate: math.maxDayDate, tradesUsed: used };
}

/**
 * Record a closed trade's realized P&L against the account's daily ledger.
 * Additive — call once per newly-resolved closed trade. Safe to call
 * concurrently; upserts with a running total for the day.
 */
export async function recordRealizedPnl(
  userId: number,
  connectionId: number,
  connectionType: string,
  realizedPnlDelta: number,
  tradeDate?: string
): Promise<void> {
  if (!isFinite(realizedPnlDelta) || realizedPnlDelta === 0) return;
  const dateStr = tradeDate || todayUtcDateStr();
  try {
    await pool.query(
      `INSERT INTO prop_firm_daily_pnl (user_id, connection_id, connection_type, trade_date, realized_pnl)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (connection_id, connection_type, trade_date)
       DO UPDATE SET realized_pnl = prop_firm_daily_pnl.realized_pnl + $5, updated_at = now()`,
      [userId, connectionId, connectionType, dateStr, realizedPnlDelta]
    );
    // New/updated day -> grade it into the FX brain's prop_daily day
    // bucket right away (idempotent upsert; today stays provisional
    // until it closes out). Learning only, fail-soft.
    try {
      const { gradePropDailySoon } = await import('./prop-pnl-brain');
      gradePropDailySoon(userId, connectionId, connectionType);
    } catch { /* learning hook must never break the ledger */ }
  } catch (err: any) {
    console.error('[Consistency] Failed to record daily P&L (non-fatal):', err?.message ?? err);
  }
}

/**
 * Compute the live consistency ratio + resulting size multiplier for an
 * account, from the durable daily ledger (survives restarts/deploys).
 */
export async function getConsistencyStatus(
  connectionId: number,
  connectionType: string,
  thresholdPct: number | null | undefined,
  enabled: boolean = true
): Promise<ConsistencyResult> {
  const threshold = (typeof thresholdPct === 'number' && thresholdPct > 0)
    ? thresholdPct
    : DEFAULT_CONSISTENCY_THRESHOLD_PCT;

  if (!enabled) {
    // Opted out — some prop firms don't enforce this rule at all. No sizing
    // impact, no block; still report the underlying numbers so the user can
    // see what the ratio WOULD be if they turned it back on.
    return {
      connectionId, connectionType, enabled: false, thresholdPct: threshold,
      todayPnl: 0, totalPositivePnl: 0, ratioPct: 0,
      status: 'disabled', sizeMultiplier: 1, hardBlocked: false,
      guidance: 'Consistency rule is turned off for this account — trades are not tapered or blocked based on daily profit share. Turn it on if your prop firm enforces a max-single-day-profit rule.',
    };
  }

  const dateStr = todayUtcDateStr();

  let rows: Array<{ trade_date: string; realized_pnl: string | number }> = [];
  try {
    const { rows: r } = await pool.query(
      `SELECT trade_date, realized_pnl FROM prop_firm_daily_pnl WHERE connection_id = $1 AND connection_type = $2`,
      [connectionId, connectionType]
    );
    rows = r;
  } catch (err: any) {
    // FAIL CLOSED. This used to carry on with no rows, which reads as ratio 0 →
    // 'safe' → full size: a DB hiccup on a day that had already hit the cap let
    // a funded account keep trading. Every trading caller already skips the
    // account on hardBlocked, so a read failure now blocks new trades on it.
    console.error('[Consistency] Failed to read daily P&L — BLOCKING new trades on this account until it can be read:', err?.message ?? err);
    return {
      connectionId, connectionType, enabled: true, thresholdPct: threshold,
      todayPnl: 0, totalPositivePnl: 0, ratioPct: 0,
      status: 'breached', sizeMultiplier: 0, hardBlocked: true,
      guidance: `Couldn't read this account's daily P&L ledger (${err?.message ?? 'database error'}) — new trades are blocked on this account until it can be read, rather than trading blind on the consistency rule.`,
    };
  }

  // Shared net-denominator math (consistency-math.ts): denominator is
  // NET challenge profit (red days included), today included — the
  // exact computation the FX engine halt runs, so Gate 0f, the audit
  // loop, the monitor widget and the halt always agree.
  const math = computeConsistency(
    rows.map((r) => ({
      date: String(r.trade_date).slice(0, 10),
      pnl: typeof r.realized_pnl === 'number' ? r.realized_pnl : parseFloat(r.realized_pnl || '0'),
    })),
    dateStr,
  );
  const todayPnl = math.todayPnl;
  const totalPositivePnl = math.totalPositivePnl;
  const todayPositive = math.todayPositivePnl;
  const ratioPct = math.ratioPct;
  const maxDayPnl = math.maxDayPnl;
  const maxDayDate = math.maxDayDate;
  const positiveDays = math.positiveDays;
  const maxDayRatioPct = math.maxDayRatioPct;
  // A PAST day already breaches → can only pass by diluting. Two guards keep
  // this from misfiring on young accounts (2026-09-17 audit):
  //  • With fewer than ceil(100/threshold) green days the ratio is mathematically
  //    forced above the cap (2 days → ≥50%), so "stuck" is meaningless there — a
  //    brand-new account was hard-blocked after its first $2.70 of profit.
  //  • When TODAY is the max day, dailyCap = 0.8×maxDay is below today by
  //    construction → instant hard block whenever today becomes the new high.
  //    Today-is-max is handled by the normal today/total taper+breach below.
  // Net ≤ 0: ratio not measurable → never stuck, never blocked (Dec 15).
  const minDaysForRule = Math.ceil(100 / threshold);
  const todayIsMax = maxDayDate === dateStr;
  const stuck = math.ratioMeasurable && maxDayRatioPct > threshold && positiveDays >= minDaysForRule && !todayIsMax;

  const taperStartPct = threshold * TAPER_START_FRACTION;
  let status: ConsistencyStatus = 'safe';
  let sizeMultiplier = 1;
  let hardBlocked = false;
  let guidance = math.ratioMeasurable
    ? `Today's profit is ${ratioPct.toFixed(1)}% of net challenge profit ($${math.denominatorPnl.toFixed(2)}) — well within the ${threshold}% consistency cap.`
    : `Net challenge profit is $${math.netTotalPnl.toFixed(2)} (not positive yet), so today's share of profit is not measurable — the consistency rule does not block trading. Other daily guards still apply.`;

  if (stuck) {
    // DILUTION MODE. The account can't pass by concentrating — it needs many
    // small green days so the historical big day shrinks as a share of total.
    // Enforce a per-day profit cap (a fraction of the big day) so no new day
    // becomes a fresh breach; once today hits the cap, stop trading for the day
    // and let tomorrow keep growing the total.
    const dailyCap = Math.max(1, maxDayPnl * DILUTION_DAY_FRACTION);
    const targetTotal = maxDayPnl / (threshold / 100);
    const addNeeded = Math.max(0, targetTotal - math.denominatorPnl);
    const daysLeft = dailyCap > 0 ? Math.ceil(addNeeded / dailyCap) : 0;
    if (todayPositive >= dailyCap) {
      status = 'breached';
      sizeMultiplier = 0;
      hardBlocked = true;
      guidance = `Consistency dilution: today's profit ($${todayPositive.toFixed(2)}) hit the per-day cap ($${dailyCap.toFixed(2)}). Trading paused for today so this day doesn't become a new breach. Biggest day is ${maxDayRatioPct.toFixed(1)}% of net profit (cap ${threshold}%) — grow net to $${targetTotal.toFixed(0)} (~$${addNeeded.toFixed(0)} more, ~${daysLeft} day(s)) to pass.`;
    } else {
      status = 'warning';
      const room = dailyCap - todayPositive;
      // Taper as today approaches the daily cap so it lands under it, not over.
      const progress = dailyCap > 0 ? todayPositive / dailyCap : 1;
      sizeMultiplier = Math.max(TAPER_FLOOR_MULTIPLIER, 1 - progress * (1 - TAPER_FLOOR_MULTIPLIER));
      guidance = `Consistency dilution active: biggest day is ${maxDayRatioPct.toFixed(1)}% of net profit (cap ${threshold}%). Taking small green days — up to $${room.toFixed(2)} more today (cap $${dailyCap.toFixed(2)}). Need ~$${addNeeded.toFixed(0)} more total over ~${daysLeft} day(s) to pass.`;
    }
  } else if (ratioPct >= threshold && positiveDays < minDaysForRule) {
    // Young account: with fewer than ceil(100/threshold) green days, today's
    // share is forced above the cap (1 green day = 100%), so the first win
    // of every day blocked the rest of it. On 2026-10-21 account 35's first
    // EURUSD win (+$49.95) blocked it from AUDUSD, USDJPY and GBPUSD. Full
    // size until the account has enough green days for the ratio to mean
    // anything; the firm checks the rule at payout, not per day.
    guidance = `Consistency rule not enforced yet: this account has ${positiveDays} green day${positiveDays === 1 ? '' : 's'} — the ${threshold}% cap starts after ${minDaysForRule}, when one day's share can actually be measured.`;
  } else if (ratioPct >= threshold) {
    status = 'breached';
    sizeMultiplier = 0;
    hardBlocked = true;
    guidance = `Consistency cap breached: today's profit is ${ratioPct.toFixed(1)}% of net challenge profit (cap ${threshold}%). New trades are blocked on this account until the next trading day. The ratio will come down as more profit accumulates on other days without adding to today's total.`;
  } else if (ratioPct >= taperStartPct) {
    status = 'warning';
    // Linear taper from 1.0 at taperStartPct down to TAPER_FLOOR_MULTIPLIER at threshold.
    const span = threshold - taperStartPct;
    const progress = span > 0 ? (ratioPct - taperStartPct) / span : 1;
    sizeMultiplier = Math.max(TAPER_FLOOR_MULTIPLIER, 1 - progress * (1 - TAPER_FLOOR_MULTIPLIER));
    guidance = `Approaching the consistency cap: today's profit is ${ratioPct.toFixed(1)}% of net challenge profit (cap ${threshold}%). Position sizing is being reduced (${Math.round(sizeMultiplier * 100)}% of normal) to avoid crossing the line today.`;
  }

  return {
    connectionId,
    connectionType,
    enabled: true,
    thresholdPct: threshold,
    todayPnl,
    totalPositivePnl,
    netTotalPnl: math.netTotalPnl,
    ratioMeasurable: math.ratioMeasurable,
    ratioPct,
    maxDayPnl: round2(maxDayPnl),
    maxDayRatioPct: round2(maxDayRatioPct),
    dilutionActive: stuck,
    status,
    sizeMultiplier,
    hardBlocked,
    guidance,
  };
}
