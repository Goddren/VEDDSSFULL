// ─────────────────────────────────────────────────────────────────────────────
// PROP DAILY P&L → FX BRAIN GRADING (Dec 14, 2026)
//
// The prop-firm daily ledger (prop_firm_daily_pnl — one row per FX
// connection per UTC day, 17 TradeLocker days live) was feeding the
// consistency guard and the profit split, but the FX brain never graded
// it: the brain knew per-trade outcomes (fx_brain_outcomes, 41 live)
// and nothing about how whole DAYS on the funded/challenge account
// actually went — green day vs red day, drawdown-from-peak, how close
// a day came to the daily-drawdown / consistency guards.
//
// This module grades each ledger day into fx_brain_day_outcomes, a
// SEPARATE bucket labeled source='prop_daily'. Deliberately NOT rows in
// fx_brain_outcomes: a day is not a trade, and dropping day rows into
// the trade store would inflate trade counts, win rates, pattern
// buckets (learnFxBrain), gate calibration, and mastery with money
// that is already counted trade-by-trade. Day lessons live apart and
// say so everywhere they surface (Brain Monitor, AI prompt line).
//
// Learning only. Nothing here places, enables, sizes, blocks, or
// loosens any trade or gate; fxBrainGateVerdict never reads this
// table. Kill switch PROP_PNL_BRAIN=off stops grading/writes/sweeps
// (already-graded history stays readable, labeled paused).
//
// Freshness, three ways, all idempotent (unique key + upsert, safe
// re-run; a day whose ledger P&L moves — today still accumulating, or
// a broker-history rebuild — is re-graded in place, never duplicated,
// and days a rebuild removes are pruned):
//   1. hook: recordRealizedPnl / rebuildDailyLedgerFromClosedTrades
//      (prop-firm-consistency.ts) grade right after the ledger write;
//   2. boot + periodic sweep (startPropPnlBrainLoop, default 6h) —
//      this is also the backfill: first sweep grades all 17 days;
//   3. Brain Monitor read syncs first (cheap, ~dozens of rows).
// Only FX broker connection types are graded into the FX brain
// (tradelocker/dxtrade/mt5); alpaca/hyperliquid/cryptocom ledger days
// belong to their own lanes and are left out.
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';
import { consistencyNetDenominatorOn } from './consistency-math';
import { todayPropTradingDayKey } from './prop-trading-day';

export const propPnlBrainOn = () => process.env.PROP_PNL_BRAIN !== 'off';
export const PROP_DAILY_SOURCE = 'prop_daily';
const FX_CONNECTION_TYPES = ['tradelocker', 'dxtrade', 'mt5'];
const DEFAULT_CONSISTENCY_THRESHOLD_PCT = 20; // mirrors prop-firm-consistency.ts

const round2 = (n: number) => Math.round(n * 100) / 100;
const DOW_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export interface PropLedgerDay {
  userId: number;
  connectionId: number;
  connectionType: string;
  tradeDate: string; // 'YYYY-MM-DD' UTC
  realizedPnl: number;
}

export interface PropAccountGuard {
  phase: string; // 'challenge' | 'funded'
  phaseStartBalance: number | null;
  dailyDrawdownLimitPct: number | null;
  consistencyEnabled: boolean;
  consistencyThresholdPct: number | null;
}

export type PropDayResult = 'WIN' | 'LOSS' | 'FLAT';
export type PropGuardStatus = 'safe' | 'warning' | 'breached';

export interface PropDayGrade extends PropLedgerDay {
  source: typeof PROP_DAILY_SOURCE;
  result: PropDayResult;
  dayOfWeek: number;
  provisional: boolean; // current prop trading day — still accumulating
  cumulativePnl: number;
  peakCumulativePnl: number;
  drawdownFromPeak: number; // $ below the running peak after this day (>= 0)
  dayShareOfProfitPct: number; // green day's share of NET profit through this day (0 when net ≤ 0 — not measurable)
  consistencyThresholdPct: number;
  dailyDrawdownUsedPct: number | null; // red day vs the account's daily-drawdown allowance
  guardStatus: PropGuardStatus;
  lesson: string;
}

function dowOf(tradeDate: string): number {
  const d = new Date(`${tradeDate}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? 0 : d.getUTCDay();
}

const money = (n: number) => `${n < 0 ? '-' : ''}$${Math.abs(round2(n)).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Grade one connection's ledger days in chronological order. Pure —
 * same input, same grades, which is what makes the upsert backfill
 * idempotent. Guard context mirrors the live consistency rules
 * (young-account rule included: with fewer than ceil(100/threshold)
 * green days a day's profit share is mathematically forced over the
 * cap, so it is graded context, never a breach).
 */
export function gradePropDays(
  days: PropLedgerDay[],
  guard: PropAccountGuard | null,
  todayUtc: string = todayPropTradingDayKey(),
): PropDayGrade[] {
  const sorted = [...days]
    .filter((d) => Number.isFinite(d.realizedPnl) && /^\d{4}-\d{2}-\d{2}$/.test(d.tradeDate))
    .sort((a, b) => a.tradeDate.localeCompare(b.tradeDate));
  const threshold = guard?.consistencyThresholdPct && guard.consistencyThresholdPct > 0
    ? guard.consistencyThresholdPct
    : DEFAULT_CONSISTENCY_THRESHOLD_PCT;
  const consistencyOn = guard ? guard.consistencyEnabled : true;
  const minGreenDaysForRule = Math.ceil(100 / threshold);
  const allowance = guard?.phaseStartBalance && guard.phaseStartBalance > 0
    && guard.dailyDrawdownLimitPct && guard.dailyDrawdownLimitPct > 0
    ? (guard.phaseStartBalance * guard.dailyDrawdownLimitPct) / 100
    : null;

  let cumulative = 0;
  let peak = 0;
  let totalPositive = 0;
  let greenDays = 0;
  return sorted.map((d) => {
    const pnl = round2(d.realizedPnl);
    cumulative = round2(cumulative + pnl);
    if (cumulative > peak) peak = cumulative;
    if (pnl > 0) { totalPositive = round2(totalPositive + pnl); greenDays++; }
    const result: PropDayResult = pnl > 0 ? 'WIN' : pnl < 0 ? 'LOSS' : 'FLAT';
    // Net denominator (Dec 15, consistency-math.ts): share of NET profit
    // through this day, red days included — same formula as the halt and
    // the audit. Net ≤ 0 → share not measurable (0), never a breach.
    const denominator = consistencyNetDenominatorOn() ? cumulative : totalPositive;
    const dayShare = pnl > 0 && denominator > 0 ? round2((pnl / denominator) * 100) : 0;
    const ddUsed = allowance && pnl < 0 ? round2((Math.abs(pnl) / allowance) * 100) : allowance ? 0 : null;

    let guardStatus: PropGuardStatus = 'safe';
    if (ddUsed != null && ddUsed >= 100) guardStatus = 'breached';
    else if (consistencyOn && pnl > 0 && greenDays >= minGreenDaysForRule && dayShare >= threshold) guardStatus = 'breached';
    else if ((ddUsed != null && ddUsed >= 70)
      || (consistencyOn && pnl > 0 && greenDays >= minGreenDaysForRule && dayShare >= threshold * 0.7)) guardStatus = 'warning';

    const provisional = d.tradeDate >= todayUtc;
    const drawdownFromPeak = round2(Math.max(0, peak - cumulative));
    const bits: string[] = [
      result === 'WIN' ? `Green day, ${money(pnl)} banked`
        : result === 'LOSS' ? `Red day, ${money(pnl)} given back`
        : 'Flat day, nothing banked, nothing lost',
    ];
    if (provisional) bits.push('still in progress — grade updates as the day closes out');
    if (drawdownFromPeak > 0) bits.push(`${money(drawdownFromPeak)} under the running peak (${money(peak)})`);
    else if (cumulative > 0) bits.push(`new running peak at ${money(cumulative)}`);
    if (pnl > 0 && consistencyOn) {
      bits.push(greenDays >= minGreenDaysForRule
        ? (denominator > 0 ? `that day is ${dayShare}% of net profit (consistency cap ${threshold}%)` : `net profit is not positive yet — consistency share not measurable (cap ${threshold}%)`)
        : `consistency cap not measurable yet (${greenDays}/${minGreenDaysForRule} green days)`);
    }
    if (ddUsed != null && pnl < 0) {
      bits.push(`used ${ddUsed}% of the daily-drawdown allowance${guardStatus === 'breached' ? ' — guard breached, that is the line that ends challenges' : guardStatus === 'warning' ? ' — close to the guard line' : ''}`);
    }
    return {
      ...d, realizedPnl: pnl, source: PROP_DAILY_SOURCE, result,
      dayOfWeek: dowOf(d.tradeDate), provisional,
      cumulativePnl: cumulative, peakCumulativePnl: peak, drawdownFromPeak,
      dayShareOfProfitPct: dayShare, consistencyThresholdPct: threshold,
      dailyDrawdownUsedPct: ddUsed, guardStatus,
      lesson: bits.join('; ') + '.',
    };
  });
}

export interface PropDailySummary {
  days: number; winDays: number; lossDays: number; flatDays: number;
  dayWinRatePct: number | null; // green share of decided days
  totalPnl: number; avgWinDay: number | null; avgLossDay: number | null;
  expectancyPerDay: number | null;
  bestDay: { tradeDate: string; pnl: number } | null;
  worstDay: { tradeDate: string; pnl: number } | null;
  currentStreak: { result: PropDayResult; days: number } | null;
  maxDrawdownFromPeak: number; currentDrawdownFromPeak: number;
  maxDayShareOfProfitPct: number | null;
  guardWarnings: number; guardBreaches: number;
  provisionalDays: number;
}

/** Aggregate day lessons — a bucket of DAYS, never merged into trade stats. Pure. */
export function summarizePropDays(grades: PropDayGrade[]): { summary: PropDailySummary; lessons: string[] } {
  const sorted = [...grades].sort((a, b) => a.tradeDate.localeCompare(b.tradeDate)
    || a.connectionId - b.connectionId);
  const wins = sorted.filter((g) => g.result === 'WIN');
  const losses = sorted.filter((g) => g.result === 'LOSS');
  const flats = sorted.filter((g) => g.result === 'FLAT');
  const totalPnl = round2(sorted.reduce((s, g) => s + g.realizedPnl, 0));
  const totalPositive = wins.reduce((s, g) => s + g.realizedPnl, 0);
  const best = wins.length ? wins.reduce((a, b) => (b.realizedPnl > a.realizedPnl ? b : a)) : null;
  const worst = losses.length ? losses.reduce((a, b) => (b.realizedPnl < a.realizedPnl ? b : a)) : null;
  let streak: PropDailySummary['currentStreak'] = null;
  for (let i = sorted.length - 1; i >= 0; i--) {
    if (!streak) streak = { result: sorted[i].result, days: 1 };
    else if (sorted[i].result === streak.result) streak.days++;
    else break;
  }
  const summary: PropDailySummary = {
    days: sorted.length, winDays: wins.length, lossDays: losses.length, flatDays: flats.length,
    dayWinRatePct: wins.length + losses.length
      ? round2((wins.length / (wins.length + losses.length)) * 100) : null,
    totalPnl,
    avgWinDay: wins.length ? round2(totalPositive / wins.length) : null,
    avgLossDay: losses.length ? round2(losses.reduce((s, g) => s + g.realizedPnl, 0) / losses.length) : null,
    expectancyPerDay: sorted.length ? round2(totalPnl / sorted.length) : null,
    bestDay: best ? { tradeDate: best.tradeDate, pnl: best.realizedPnl } : null,
    worstDay: worst ? { tradeDate: worst.tradeDate, pnl: worst.realizedPnl } : null,
    currentStreak: streak,
    maxDrawdownFromPeak: sorted.length ? Math.max(...sorted.map((g) => g.drawdownFromPeak)) : 0,
    currentDrawdownFromPeak: sorted.length ? sorted[sorted.length - 1].drawdownFromPeak : 0,
    // Net denominator, same as halt/audit: null when net ≤ 0 (not measurable).
    maxDayShareOfProfitPct: best && (consistencyNetDenominatorOn() ? totalPnl : totalPositive) > 0
      ? round2((best.realizedPnl / (consistencyNetDenominatorOn() ? totalPnl : totalPositive)) * 100) : null,
    guardWarnings: sorted.filter((g) => g.guardStatus === 'warning').length,
    guardBreaches: sorted.filter((g) => g.guardStatus === 'breached').length,
    provisionalDays: sorted.filter((g) => g.provisional).length,
  };

  const lessons: string[] = [];
  if (!sorted.length) return { summary, lessons };
  lessons.push(
    `Day record: ${summary.winDays} green / ${summary.lossDays} red${summary.flatDays ? ` / ${summary.flatDays} flat` : ''} `
    + `over ${summary.days} graded prop day${summary.days === 1 ? '' : 's'} (${summary.dayWinRatePct ?? '—'}% green days), net ${money(totalPnl)}. `
    + 'These are whole days on the prop account — a separate bucket from per-trade stats, never counted as trades.');
  if (summary.avgWinDay != null && summary.avgLossDay != null) {
    const ratio = Math.abs(summary.avgLossDay) > 0 ? summary.avgWinDay / Math.abs(summary.avgLossDay) : null;
    lessons.push(
      `Average green day ${money(summary.avgWinDay)} vs average red day ${money(summary.avgLossDay)}`
      + (ratio != null ? ` (${round2(ratio)}:1) — ${ratio >= 1 ? 'green days outrun red days, protect that shape' : 'red days are eating more than green days make; smaller red days matter more than bigger green ones'}.` : '.'));
  }
  if (summary.maxDrawdownFromPeak > 0) {
    lessons.push(
      `Deepest give-back from the running peak: ${money(summary.maxDrawdownFromPeak)}`
      + (summary.currentDrawdownFromPeak > 0
        ? `; still ${money(summary.currentDrawdownFromPeak)} under the peak now — the job is steady green days back to the high-water mark, not one hero day.`
        : '; back at the peak now.'));
  }
  if (summary.maxDayShareOfProfitPct != null && best) {
    const cap = best.consistencyThresholdPct;
    lessons.push(summary.maxDayShareOfProfitPct > cap && wins.length >= Math.ceil(100 / cap)
      ? `Consistency watch: the biggest day (${best.tradeDate}, ${money(best.realizedPnl)}) is ${summary.maxDayShareOfProfitPct}% of net profit, over the ${cap}% cap — small even green days dilute it; another monster day makes it worse.`
      : `Biggest day (${best.tradeDate}, ${money(best.realizedPnl)}) is ${summary.maxDayShareOfProfitPct}% of net profit (cap ${cap}%) — profit is spread across days, the way prop firms want to see it.`);
  }
  if (summary.guardBreaches > 0 || summary.guardWarnings > 0) {
    lessons.push(
      `Guard pressure: ${summary.guardBreaches} day${summary.guardBreaches === 1 ? '' : 's'} breached a daily guard line, `
      + `${summary.guardWarnings} came close — those red days are the ones that end challenges, size down before the line, not after.`);
  }
  // Weekday shape, only with a real sample per weekday.
  const byDow = new Map<number, PropDayGrade[]>();
  for (const g of sorted) (byDow.get(g.dayOfWeek) ?? byDow.set(g.dayOfWeek, []).get(g.dayOfWeek)!).push(g);
  const dowStats = Array.from(byDow.entries())
    .filter(([, gs]) => gs.length >= 3)
    .map(([dow, gs]) => ({ dow, days: gs.length, net: round2(gs.reduce((s, g) => s + g.realizedPnl, 0)) }))
    .sort((a, b) => a.net - b.net);
  if (dowStats.length >= 2 && dowStats[0].net < 0 && dowStats[dowStats.length - 1].net > 0) {
    const worstDow = dowStats[0];
    const bestDow = dowStats[dowStats.length - 1];
    lessons.push(
      `Weekday shape: ${DOW_NAMES[bestDow.dow]}s net ${money(bestDow.net)} over ${bestDow.days} days; `
      + `${DOW_NAMES[worstDow.dow]}s net ${money(worstDow.net)} over ${worstDow.days} — respect the weak weekday until fresh days prove it wrong.`);
  }
  if (streak && streak.days >= 3 && streak.result !== 'FLAT') {
    lessons.push(streak.result === 'WIN'
      ? `On a ${streak.days}-day green streak — bank it, don't press size into the streak.`
      : `${streak.days} red days in a row — that is tilt territory; the next day's job is small and clean, not getting it all back.`);
  }
  return { summary, lessons };
}

// ── storage ──────────────────────────────────────────────────────────────────
let _tableReady = false;
export async function ensurePropDayOutcomesTable(): Promise<void> {
  if (_tableReady) return;
  await pool.query(`
CREATE TABLE IF NOT EXISTS "fx_brain_day_outcomes" (
  "id" serial PRIMARY KEY NOT NULL,
  "user_id" integer NOT NULL,
  "connection_id" integer NOT NULL,
  "connection_type" text NOT NULL,
  "trade_date" text NOT NULL,
  "source" text NOT NULL DEFAULT 'prop_daily',
  "result" text NOT NULL,
  "realized_pnl" double precision NOT NULL DEFAULT 0,
  "day_of_week" integer,
  "provisional" boolean NOT NULL DEFAULT false,
  "cumulative_pnl" double precision NOT NULL DEFAULT 0,
  "peak_cumulative_pnl" double precision NOT NULL DEFAULT 0,
  "drawdown_from_peak" double precision NOT NULL DEFAULT 0,
  "day_share_of_profit_pct" double precision NOT NULL DEFAULT 0,
  "consistency_threshold_pct" double precision NOT NULL DEFAULT 20,
  "daily_drawdown_used_pct" double precision,
  "guard_status" text NOT NULL DEFAULT 'safe',
  "lesson" text NOT NULL DEFAULT '',
  "graded_at" timestamp NOT NULL DEFAULT now(),
  "created_at" timestamp NOT NULL DEFAULT now(),
  "updated_at" timestamp NOT NULL DEFAULT now(),
  UNIQUE("user_id", "connection_id", "connection_type", "trade_date", "source")
);
CREATE INDEX IF NOT EXISTS "idx_fx_brain_day_user_date" ON "fx_brain_day_outcomes" ("user_id", "trade_date");`);
  _tableReady = true;
}

export interface PropPnlSyncResult { graded: number; connections: number; pruned: number; skipped: boolean }

/**
 * Grade ledger days into fx_brain_day_outcomes. Idempotent: re-running
 * upserts the same unique keys with freshly computed grades (today's
 * provisional day and rebuilt history stay correct), and graded days
 * whose ledger row no longer exists are pruned. Fail-soft for callers
 * on trading paths — this throws only to direct callers that ask.
 */
export async function syncPropDailyBrain(opts?: {
  userId?: number; connectionId?: number; connectionType?: string;
}): Promise<PropPnlSyncResult> {
  if (!propPnlBrainOn()) return { graded: 0, connections: 0, pruned: 0, skipped: true };
  await ensurePropDayOutcomesTable();
  const params: any[] = [FX_CONNECTION_TYPES];
  let scope = `connection_type = ANY($1)`;
  if (opts?.userId != null) { params.push(opts.userId); scope += ` AND user_id = $${params.length}`; }
  if (opts?.connectionId != null) { params.push(opts.connectionId); scope += ` AND connection_id = $${params.length}`; }
  if (opts?.connectionType) { params.push(opts.connectionType); scope += ` AND connection_type = $${params.length}`; }

  const { rows: ledger } = await pool.query(
    `SELECT user_id, connection_id, connection_type, trade_date, realized_pnl
       FROM prop_firm_daily_pnl WHERE ${scope}
      ORDER BY user_id, connection_id, connection_type, trade_date`, params);
  const { rows: states } = await pool.query(
    `SELECT user_id, connection_id, connection_type, phase, phase_start_balance,
            challenge_daily_drawdown_pct, challenge_consistency_enabled, challenge_consistency_threshold_pct,
            funded_daily_drawdown_pct, funded_consistency_enabled, funded_consistency_threshold_pct
       FROM prop_firm_account_state WHERE ${scope}`, params).catch(() => ({ rows: [] as any[] }));
  const guardByKey = new Map<string, PropAccountGuard>();
  for (const s of states) {
    const funded = String(s.phase) === 'funded';
    guardByKey.set(`${s.user_id}|${s.connection_id}|${s.connection_type}`, {
      phase: funded ? 'funded' : 'challenge',
      phaseStartBalance: s.phase_start_balance == null ? null : Number(s.phase_start_balance),
      dailyDrawdownLimitPct: Number(funded ? s.funded_daily_drawdown_pct : s.challenge_daily_drawdown_pct) || null,
      consistencyEnabled: (funded ? s.funded_consistency_enabled : s.challenge_consistency_enabled) !== false,
      consistencyThresholdPct: Number(funded ? s.funded_consistency_threshold_pct : s.challenge_consistency_threshold_pct) || null,
    });
  }

  const groups = new Map<string, PropLedgerDay[]>();
  for (const r of ledger) {
    const day: PropLedgerDay = {
      userId: Number(r.user_id), connectionId: Number(r.connection_id),
      connectionType: String(r.connection_type), tradeDate: String(r.trade_date),
      realizedPnl: Number(r.realized_pnl) || 0,
    };
    const k = `${day.userId}|${day.connectionId}|${day.connectionType}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(day);
  }

  const client = await pool.connect();
  let graded = 0;
  let pruned = 0;
  try {
    await client.query('BEGIN');
    for (const [k, days] of Array.from(groups.entries())) {
      for (const g of gradePropDays(days, guardByKey.get(k) ?? null)) {
        await client.query(
          `INSERT INTO fx_brain_day_outcomes
             (user_id, connection_id, connection_type, trade_date, source, result, realized_pnl,
              day_of_week, provisional, cumulative_pnl, peak_cumulative_pnl, drawdown_from_peak,
              day_share_of_profit_pct, consistency_threshold_pct, daily_drawdown_used_pct,
              guard_status, lesson, graded_at, updated_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,now(),now())
           ON CONFLICT (user_id, connection_id, connection_type, trade_date, source)
           DO UPDATE SET result=EXCLUDED.result, realized_pnl=EXCLUDED.realized_pnl,
             day_of_week=EXCLUDED.day_of_week, provisional=EXCLUDED.provisional,
             cumulative_pnl=EXCLUDED.cumulative_pnl, peak_cumulative_pnl=EXCLUDED.peak_cumulative_pnl,
             drawdown_from_peak=EXCLUDED.drawdown_from_peak,
             day_share_of_profit_pct=EXCLUDED.day_share_of_profit_pct,
             consistency_threshold_pct=EXCLUDED.consistency_threshold_pct,
             daily_drawdown_used_pct=EXCLUDED.daily_drawdown_used_pct,
             guard_status=EXCLUDED.guard_status, lesson=EXCLUDED.lesson,
             graded_at=now(), updated_at=now()`,
          [g.userId, g.connectionId, g.connectionType, g.tradeDate, g.source, g.result, g.realizedPnl,
           g.dayOfWeek, g.provisional, g.cumulativePnl, g.peakCumulativePnl, g.drawdownFromPeak,
           g.dayShareOfProfitPct, g.consistencyThresholdPct, g.dailyDrawdownUsedPct,
           g.guardStatus, g.lesson]);
        graded++;
      }
    }
    // Prune graded days the ledger no longer has (broker-history rebuild
    // removed them) — scoped exactly like the read above.
    const del = await client.query(
      `DELETE FROM fx_brain_day_outcomes d
        WHERE d.source = '${PROP_DAILY_SOURCE}'
          AND d.connection_type = ANY($1)
          ${opts?.userId != null ? `AND d.user_id = $2` : ''}
          AND NOT EXISTS (
            SELECT 1 FROM prop_firm_daily_pnl p
             WHERE p.user_id = d.user_id AND p.connection_id = d.connection_id
               AND p.connection_type = d.connection_type AND p.trade_date = d.trade_date)`,
      opts?.userId != null ? [FX_CONNECTION_TYPES, opts.userId] : [FX_CONNECTION_TYPES]);
    pruned = del.rowCount ?? 0;
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
  return { graded, connections: groups.size, pruned, skipped: false };
}

/** Fire-and-forget grade after a ledger write; never breaks the caller. */
export function gradePropDailySoon(userId: number, connectionId: number, connectionType: string): void {
  if (!propPnlBrainOn() || !FX_CONNECTION_TYPES.includes(connectionType)) return;
  syncPropDailyBrain({ userId, connectionId, connectionType })
    .catch((e: any) => console.error('[prop-pnl-brain] grade after ledger write failed (non-fatal):', e?.message ?? e));
}

export interface PropDailyReport {
  on: boolean;
  source: typeof PROP_DAILY_SOURCE;
  summary: PropDailySummary;
  lessons: string[];
  days: Array<Omit<PropDayGrade, 'source'> & { source: string }>;
}

/** Brain Monitor / journal read model. Syncs first when on (backfill +
 *  freshness); when off, serves already-graded history labeled paused. */
const _lastReadSyncAt = new Map<number, number>();
export async function getPropDailyBrainReport(userId: number, limit = 60): Promise<PropDailyReport> {
  const empty = summarizePropDays([]);
  const base: PropDailyReport = {
    on: propPnlBrainOn(), source: PROP_DAILY_SOURCE,
    summary: empty.summary, lessons: [], days: [],
  };
  try {
    // Read-sync is the backfill/freshness safety net, throttled so a
    // polled monitor does not rewrite grades every render — the
    // ledger hook and the sweep are the primary freshness paths.
    if (base.on && Date.now() - (_lastReadSyncAt.get(userId) ?? 0) > 5 * 60_000) {
      _lastReadSyncAt.set(userId, Date.now());
      await syncPropDailyBrain({ userId });
    } else if (base.on) {
      await ensurePropDayOutcomesTable();
    }
    else await ensurePropDayOutcomesTable();
    const { rows } = await pool.query(
      `SELECT * FROM fx_brain_day_outcomes
        WHERE user_id = $1 AND source = $2
        ORDER BY trade_date ASC, connection_id ASC`, [userId, PROP_DAILY_SOURCE]);
    const grades: PropDayGrade[] = rows.map((r: any) => ({
      userId: Number(r.user_id), connectionId: Number(r.connection_id),
      connectionType: String(r.connection_type), tradeDate: String(r.trade_date),
      realizedPnl: Number(r.realized_pnl) || 0, source: PROP_DAILY_SOURCE,
      result: r.result, dayOfWeek: Number(r.day_of_week) || 0,
      provisional: r.provisional === true,
      cumulativePnl: Number(r.cumulative_pnl) || 0,
      peakCumulativePnl: Number(r.peak_cumulative_pnl) || 0,
      drawdownFromPeak: Number(r.drawdown_from_peak) || 0,
      dayShareOfProfitPct: Number(r.day_share_of_profit_pct) || 0,
      consistencyThresholdPct: Number(r.consistency_threshold_pct) || DEFAULT_CONSISTENCY_THRESHOLD_PCT,
      dailyDrawdownUsedPct: r.daily_drawdown_used_pct == null ? null : Number(r.daily_drawdown_used_pct),
      guardStatus: r.guard_status, lesson: String(r.lesson || ''),
    }));
    const { summary, lessons } = summarizePropDays(grades);
    return { ...base, summary, lessons, days: [...grades].reverse().slice(0, limit) };
  } catch (e: any) {
    console.error('[prop-pnl-brain] report failed (non-fatal):', e?.message ?? e);
    return base;
  }
}

/** Two prompt lines for fxBrainInsights — day context, explicitly not trades. */
export async function propDailyInsightLines(userId: number): Promise<string[]> {
  if (!propPnlBrainOn()) return [];
  try {
    await ensurePropDayOutcomesTable();
    const { rows } = await pool.query(
      `SELECT * FROM fx_brain_day_outcomes WHERE user_id = $1 AND source = $2 ORDER BY trade_date ASC`,
      [userId, PROP_DAILY_SOURCE]);
    if (!rows.length) return [];
    const grades = rows.map((r: any): PropDayGrade => ({
      userId, connectionId: Number(r.connection_id), connectionType: String(r.connection_type),
      tradeDate: String(r.trade_date), realizedPnl: Number(r.realized_pnl) || 0,
      source: PROP_DAILY_SOURCE, result: r.result, dayOfWeek: Number(r.day_of_week) || 0,
      provisional: r.provisional === true, cumulativePnl: Number(r.cumulative_pnl) || 0,
      peakCumulativePnl: Number(r.peak_cumulative_pnl) || 0,
      drawdownFromPeak: Number(r.drawdown_from_peak) || 0,
      dayShareOfProfitPct: Number(r.day_share_of_profit_pct) || 0,
      consistencyThresholdPct: Number(r.consistency_threshold_pct) || DEFAULT_CONSISTENCY_THRESHOLD_PCT,
      dailyDrawdownUsedPct: r.daily_drawdown_used_pct == null ? null : Number(r.daily_drawdown_used_pct),
      guardStatus: r.guard_status, lesson: String(r.lesson || ''),
    }));
    const { summary, lessons } = summarizePropDays(grades);
    return [
      `PROP DAYS (source prop_daily — whole-day grades on the prop account, separate from trade stats; never count a day as a trade): `
      + `${summary.winDays} green / ${summary.lossDays} red over ${summary.days} days, net ${money(summary.totalPnl)}`
      + (summary.currentDrawdownFromPeak > 0 ? `, ${money(summary.currentDrawdownFromPeak)} under the running peak` : '')
      + (summary.guardBreaches ? `, ${summary.guardBreaches} guard-breach day(s) on record` : '') + '.',
      ...(lessons[1] ? [`   ${lessons[1]}`] : []),
    ];
  } catch (e: any) {
    console.error('[prop-pnl-brain] insight lines failed (non-fatal):', e?.message ?? e);
    return [];
  }
}

// ── boot + periodic sweep (backfill on first run) ────────────────────────────
let _loopStarted = false;
export function startPropPnlBrainLoop(): void {
  if (_loopStarted) return;
  _loopStarted = true;
  const tick = async () => {
    if (!propPnlBrainOn()) return;
    try {
      const r = await syncPropDailyBrain();
      if (r.graded || r.pruned) {
        console.log(`[prop-pnl-brain] graded ${r.graded} prop day(s) across ${r.connections} connection(s)${r.pruned ? `, pruned ${r.pruned} stale` : ''} (source prop_daily, separate from trade stats).`);
      }
    } catch (e: any) {
      console.error('[prop-pnl-brain] sweep failed (non-fatal):', e?.message ?? e);
    }
  };
  const hours = Math.max(1, Math.min(24, Number(process.env.PROP_PNL_BRAIN_SWEEP_HOURS) || 6));
  setTimeout(() => { void tick(); }, 20_000).unref?.();
  setInterval(() => { void tick(); }, hours * 3_600_000).unref?.();
}
