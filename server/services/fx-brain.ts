// ─────────────────────────────────────────────────────────────────────────────
// FX self-learning brain — per-pair CONDITION patterns.
//
// The existing per-pair knowledge answers "does GBPJPY win?". This answers the
// question that actually improves the engine: "under WHICH conditions does this
// pair win, and does that hold up repeatedly?"
//
// CONSISTENCY IS THE POINT. A 100% win rate over 3 trades in one afternoon is
// noise, and acting on it is how an engine overfits itself into a hole. A
// pattern is only reported when it clears all three of:
//
//   1. MIN_TRADES        — enough samples to mean anything
//   2. MIN_DISTINCT_DAYS — it repeated on separate days, not in one session
//   3. MIN_EDGE_PP       — it beats the pair's OWN baseline, not 50%. A 55%
//                          window on a pair that wins 53% overall is not an edge.
//
// That third rule matters: without it every condition on a good pair looks like
// a winning pattern, and every condition on a bad pair looks broken.
// ─────────────────────────────────────────────────────────────────────────────

export interface PatternStat {
  dimension: string;      // session | hour | adx_bucket | grade | direction
  value: string;
  trades: number;
  wins: number;
  winRate: number;
  distinctDays: number;
  pnl: number;
  edgeVsPair: number;     // percentage points above (or below) the pair's baseline
}

export interface PairBrain {
  symbol: string;
  trades: number;
  winRate: number;
  pnl: number;
  avgWin: number;
  avgLoss: number;
  expectancy: number;     // per-trade $ expectation — decides if a pair is worth trading
  works: PatternStat[];   // conditions that consistently BEAT the pair's baseline
  fails: PatternStat[];   // conditions that consistently UNDERPERFORM it
}

const MIN_TRADES = Number(process.env.FX_BRAIN_MIN_TRADES ?? 8);
const MIN_DISTINCT_DAYS = Number(process.env.FX_BRAIN_MIN_DAYS ?? 3);
const MIN_EDGE_PP = Number(process.env.FX_BRAIN_MIN_EDGE_PP ?? 12);
const LOOKBACK_DAYS = Number(process.env.FX_BRAIN_LOOKBACK_DAYS ?? 180);
const TTL_MS = Number(process.env.FX_BRAIN_TTL_MS ?? 30 * 60 * 1000);
const SEP = '~~';

// Session labels come from the shared canonicaliser: the confirmation writer
// emits 'NY' while the sync computes 'New York' for the same hours, which split
// EURUSD's New York trades into a "works, 80%" and a "fails, 31.6%" bucket —
// the same session giving opposite advice.
import { canonSession, sessionForHour } from '../utils/session';

const cache = new Map<number, { at: number; brains: Record<string, PairBrain> }>();

function adxBucket(v: number | null): string | null {
  if (v == null || !isFinite(v) || v <= 0) return null;
  if (v < 20) return 'ADX <20 (ranging)';
  if (v < 30) return 'ADX 20-29';
  if (v < 40) return 'ADX 30-39';
  return 'ADX 40+ (strong)';
}

// Same spelling convention as every other day-of-week label in this codebase
// (routes.ts, live-trading-engine.ts, indicators.ts all index this exact
// array by Date#getUTCDay()) — matching it here means a pattern's `value`
// reads the same in this table as everywhere else the AI prompt or dashboard
// already prints a day name, instead of introducing a second spelling.
const DOW_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
function dowLabel(v: number | null): string | null {
  if (v == null || !Number.isInteger(Number(v)) || Number(v) < 0 || Number(v) > 6) return null;
  return DOW_NAMES[Number(v)];
}

function holdRegimeLabel(v: string | null): string | null {
  if (!v) return null;
  const s = String(v).toLowerCase();
  if (s === 'trending') return 'Trending hold';
  if (s === 'ranging') return 'Ranging hold';
  if (s === 'volatile') return 'Volatile/choppy hold';
  return null;
}

/**
 * Learn every pair's condition patterns from the durable feature store.
 * Returns {} when there is not yet enough closed history — an empty brain is
 * honest; a brain built on four trades is worse than none.
 */
export async function learnFxBrain(userId: number): Promise<Record<string, PairBrain>> {
  const { pool } = await import('../db');
  const { rows: rawRows } = await pool.query(
    `SELECT symbol, direction, session, hour_utc, day_of_week, hold_regime, adx_value, confluence_grade,
            realised_rr, result, profit_loss, closed_at::date AS d, closed_at, holding_minutes
       FROM fx_brain_outcomes
      WHERE user_id = $1
        AND result IN ('WIN','LOSS')
        AND closed_at > now() - ($2 || ' days')::interval
      ORDER BY closed_at`,
    [userId, String(LOOKBACK_DAYS)]
  );
  if (!rawRows.length) return {};

  // ONE SIGNAL = ONE TRADE. A signal fans out to every active account, so one
  // setup closed as 3–5 rows and counted 3–5 times toward every win rate and
  // block threshold below. Collapse the fills back into the signal first.
  const { collapseToSignals } = await import('../utils/signal-groups');
  const rows = collapseToSignals(rawRows.map((r: any) => ({
    ...r,
    pnl: Number(r.profit_loss || 0),
    entryMs: new Date(r.closed_at).getTime() - (Number(r.holding_minutes) || 0) * 60_000,
  }))).map((g: any) => ({ ...g, profit_loss: g.pnl }));

  // Normalise the instrument before grouping. Brokers append suffixes, so
  // 'XAUUSD.PRO' and 'XAUUSD' were learned as two different instruments — each
  // with too few trades to clear the consistency bars, which is the quietest
  // possible failure: the pair simply never produces a pattern.
  //
  // Purely numeric "symbols" (314, 19965) are prediction-market ticket ids that
  // leaked in from another engine. They are not tradeable pairs and must never
  // reach a gate.
  const normSymbol = (v: any): string | null => {
    const base = String(v ?? '').split('.')[0].toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!base || /^[0-9]+$/.test(base)) return null;
    return base;
  };
  const bySymbol = new Map<string, any[]>();
  for (const r of rows) {
    const k = normSymbol(r.symbol);
    if (!k) continue;
    if (!bySymbol.has(k)) bySymbol.set(k, []);
    bySymbol.get(k)!.push(r);
  }

  const out: Record<string, PairBrain> = {};
  for (const [symbol, trades] of Array.from(bySymbol.entries())) {
    const wins = trades.filter((t) => t.result === 'WIN');
    const losses = trades.filter((t) => t.result === 'LOSS');
    const baseline = (wins.length / trades.length) * 100;
    const avgWin = wins.length ? wins.reduce((s, t) => s + Number(t.profit_loss || 0), 0) / wins.length : 0;
    const avgLoss = losses.length ? losses.reduce((s, t) => s + Number(t.profit_loss || 0), 0) / losses.length : 0;

    const dims = new Map<string, any[]>();
    const add = (dimension: string, value: string | null, t: any) => {
      if (!value) return;
      const k = dimension + SEP + value;
      if (!dims.has(k)) dims.set(k, []);
      dims.get(k)!.push(t);
    };
    for (const t of trades) {
      add('session', canonSession(t.session, t.hour_utc == null ? null : Number(t.hour_utc)), t);
      add('hour', t.hour_utc != null ? String(t.hour_utc) + ':00 UTC' : null, t);
      add('direction', t.direction, t);
      add('adx_bucket', adxBucket(t.adx_value == null ? null : Number(t.adx_value)), t);
      add('grade', t.confluence_grade ? 'Grade ' + t.confluence_grade : null, t);
      // day_of_week: was captured at write time (tradelocker-sync.ts) since
      // this column was added but never actually grouped by — held to the
      // EXACT same three bars as every other dimension below (trades/days/edge),
      // not a looser one, so "Fridays lose" only surfaces once it has repeated
      // the same way every other pattern here has to.
      add('day_of_week', dowLabel(t.day_of_week == null ? null : Number(t.day_of_week)), t);
      // hold_regime: what the market actually DID for the whole time the
      // trade was open (trending/ranging/volatile), classified post-close from
      // real candles — see _classifyHoldRegime in tradelocker-sync.ts. Unlike
      // every other dimension here this is not knowable at entry, so it can
      // never gate a live trade the way fxBrainGateVerdict's session/hour/
      // direction checks do — it is retrospective, "avoid this pair when the
      // hold chops" advice for the prompt, not a pre-trade condition.
      add('hold_regime', holdRegimeLabel(t.hold_regime), t);
    }

    const works: PatternStat[] = [];
    const fails: PatternStat[] = [];
    for (const [k, group] of Array.from(dims.entries())) {
      const [dimension, value] = k.split(SEP);
      const w = group.filter((t) => t.result === 'WIN').length;
      const winRate = (w / group.length) * 100;
      const distinctDays = new Set(group.map((t) => String(t.d))).size;
      // All three bars, or it is not a pattern — it is a coincidence.
      if (group.length < MIN_TRADES) continue;
      if (distinctDays < MIN_DISTINCT_DAYS) continue;
      const edge = winRate - baseline;
      if (Math.abs(edge) < MIN_EDGE_PP) continue;
      const groupPnl = group.reduce((s2, t) => s2 + Number(t.profit_loss || 0), 0);
      // Win rate and money must AGREE, or the pattern is not advice — it is a
      // contradiction. GBPJPY Asian wins 64% and still loses $728, because that
      // pair's wins average $109 against losses of $268; calling that a working
      // pattern would push the engine toward a losing edge. Equally, a low win
      // rate that still makes money (EURUSD NY) is not a failure to avoid.
      if (edge > 0 && groupPnl <= 0) continue;
      if (edge < 0 && groupPnl >= 0) continue;
      const stat: PatternStat = {
        dimension, value,
        trades: group.length,
        wins: w,
        winRate: Math.round(winRate * 10) / 10,
        distinctDays,
        pnl: Math.round(groupPnl),
        edgeVsPair: Math.round(edge * 10) / 10,
      };
      (edge > 0 ? works : fails).push(stat);
    }
    works.sort((a, b) => b.edgeVsPair - a.edgeVsPair);
    fails.sort((a, b) => a.edgeVsPair - b.edgeVsPair);

    out[symbol] = {
      symbol,
      trades: trades.length,
      winRate: Math.round(baseline * 10) / 10,
      pnl: Math.round(trades.reduce((s, t) => s + Number(t.profit_loss || 0), 0)),
      avgWin: Math.round(avgWin),
      avgLoss: Math.round(avgLoss),
      // Expectancy is the honest verdict on a pair: win% x avgWin - loss% x |avgLoss|.
      expectancy: Math.round(((wins.length / trades.length) * avgWin) + ((losses.length / trades.length) * avgLoss)),
      works,
      fails,
    };
  }
  return out;
}

export async function getFxBrain(userId: number, force = false): Promise<Record<string, PairBrain>> {
  const hit = cache.get(userId);
  if (!force && hit && Date.now() - hit.at < TTL_MS) return hit.brains;
  const brains = await learnFxBrain(userId);
  cache.set(userId, { at: Date.now(), brains });
  const pairs = Object.keys(brains);
  if (pairs.length) {
    const patterns = pairs.reduce((n, p) => n + brains[p].works.length + brains[p].fails.length, 0);
    console.log('[FxBrain] user ' + userId + ': learned ' + pairs.length + ' pair(s), ' + patterns +
      ' consistent pattern(s) (min ' + MIN_TRADES + ' trades across ' + MIN_DISTINCT_DAYS + '+ days, ' + MIN_EDGE_PP + 'pp edge)');
  }
  return brains;
}

/** Human-readable summary for the AI prompt and the dashboard. */
export async function fxBrainInsights(userId: number, symbol?: string): Promise<string> {
  const brains = await getFxBrain(userId);
  const keys = symbol ? [symbol].filter((k) => brains[k]) : Object.keys(brains);
  const lines: string[] = [];
  for (const k of keys) {
    const b = brains[k];
    lines.push(b.symbol + ': ' + b.winRate + '% WR over ' + b.trades + ' trades, expectancy $' + b.expectancy + '/trade');
    for (const p of b.works.slice(0, 3)) {
      lines.push('   WORKS - ' + p.value + ': ' + p.winRate + '% (' + p.wins + '/' + p.trades +
        ' over ' + p.distinctDays + ' days, +' + p.edgeVsPair + 'pp vs this pair)');
    }
    for (const p of b.fails.slice(0, 3)) {
      lines.push('   FAILS - ' + p.value + ': ' + p.winRate + '% (' + p.wins + '/' + p.trades +
        ' over ' + p.distinctDays + ' days, ' + p.edgeVsPair + 'pp vs this pair)');
    }
    const dayStopLine = await dayStopInsightLine(userId, k);
    if (dayStopLine) lines.push('   ' + dayStopLine);
  }
  // Prop-account DAY grades (prop-pnl-brain.ts, source prop_daily):
  // whole-day context for the prompt, in its own bucket — a day is
  // not a trade and these lines never feed pair stats or the gate.
  try {
    const { propDailyInsightLines } = await import('./prop-pnl-brain');
    lines.push(...await propDailyInsightLines(userId));
  } catch { /* day context is optional; pair insights stand alone */ }
  return lines.join('\n');
}

// A day-stop is a DIFFERENT kind of signal than works/fails above (it counts
// STOPPED DAYS, not trades), so it gets its own evidence bar rather than
// reusing MIN_TRADES/MIN_DISTINCT_DAYS/MIN_EDGE_PP, which are trade-shaped.
// Same spirit though: require the pair to have actually traded this weekday
// more than a couple of times, and to have been stopped on a clear majority
// of them, before calling it a pattern instead of two bad Fridays in a row.
const DAY_STOP_MIN_DAYS_ACTIVE = Number(process.env.FX_BRAIN_DAY_STOP_MIN_DAYS ?? 3);
const DAY_STOP_MIN_RATIO = Number(process.env.FX_BRAIN_DAY_STOP_MIN_RATIO ?? 0.5);

/**
 * "Does this pair have a history of getting day-stopped (pair-daily-stop.ts's
 * 3-losing-signal cutoff) repeatedly on one weekday?" — a signal fxBrainInsights
 * did not carry at all before, because pair-daily-stop is a completely separate
 * system with no connection to the brain (it recomputes fresh from
 * ai_trade_results every call and keeps no memory). This is the correlation:
 * for the weekday with the most evidence, report how often that day ended in
 * a stop, gated by DAY_STOP_MIN_DAYS_ACTIVE/DAY_STOP_MIN_RATIO above.
 *
 * Never allowed to break the rest of the insights text — pair-daily-stop is
 * read-only history here, but a query failure must not blank out every other
 * pair's works/fails lines just because this one extra line couldn't compute.
 */
async function dayStopInsightLine(userId: number, symbol: string): Promise<string | null> {
  try {
    const { pairDayStopHistory } = await import('./pair-daily-stop');
    const history = await pairDayStopHistory(userId, symbol);
    if (!history.length) return null;
    const withRatio = history
      .filter((h) => h.daysActive >= DAY_STOP_MIN_DAYS_ACTIVE)
      .map((h) => ({ ...h, ratio: h.daysStopped / h.daysActive }))
      .filter((h) => h.ratio >= DAY_STOP_MIN_RATIO)
      .sort((a, b) => b.ratio - a.ratio);
    if (!withRatio.length) return null;
    const top = withRatio[0];
    return `DAY-STOPPED - ${DOW_NAMES[top.dayOfWeek]}: hit the pair-daily-stop limit on ${top.daysStopped}/${top.daysActive} ` +
      `${DOW_NAMES[top.dayOfWeek]}s (${Math.round(top.ratio * 100)}%) — this pair has a history of losing its daily budget on this weekday`;
  } catch (e: any) {
    console.error(`[FxBrain] day-stop history unavailable for ${symbol} (${e?.message}) — omitting that line only.`);
    return null;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Data-integrity watchdog. 2026-09-23 through 2026-09-27: the recorder that
// feeds this table (tradelocker-sync.ts _recordFxBrainOutcome) started
// silently failing on every close the day after it shipped — swallowed by a
// bare `catch { console.error(e.message) }` — and NOTHING surfaced it for 4
// days while the gate and the AI prompt kept running on a frozen, one-day
// snapshot. The fix for THAT bug fixes one exception; it does not fix the
// class of bug (a learning pipeline can go silently stale and nothing
// notices). This is the fix for the class: a cheap, standing comparison
// between "real trades closed" and "the brain actually recorded them" that
// fails LOUD (console.error, /api/health) instead of failing silent.
// ─────────────────────────────────────────────────────────────────────────────
export interface FxBrainHealth {
  stalled: boolean;
  windowHours: number;
  realClosesInWindow: number;
  brainRowsInWindow: number;
  lastBrainRowAt: string | null;
  hoursSinceLastBrainRow: number | null;
  /** Real last close from ai_trade_results (observed close), not the
   *  brain row's stamp — Dec 15 the watchdog read the brain stamp
   *  (a placement time, Dec 11) and reported the engine stale while a
   *  real close had landed Dec 14/15. */
  lastRealCloseAt: string | null;
  hoursSinceLastRealClose: number | null;
  message: string;
}

export async function checkFxBrainHealth(windowHours = 24): Promise<FxBrainHealth> {
  const { pool } = await import('../db');
  const [{ rows: closes }, { rows: brainRows }, { rows: lastRow }, { rows: lastReal }] = await Promise.all([
    pool.query(
      // All engine close sources, not just TradeLocker: DXtrade/MT5 closes
      // never write fx_brain_outcomes at all, and a TradeLocker-only
      // denominator baked that invisibility into the watchdog — it could
      // report "3/3 recorded" while every DX close went unrecorded.
      `SELECT count(*)::int AS n FROM ai_trade_results
        WHERE source IN ('tradelocker','tradelocker_auto','dxtrade','mt5_ea','mt5_copier','manual','brain_autoexec')
          AND result IN ('WIN','LOSS','BREAKEVEN')
          AND closed_at > now() - ($1 || ' hours')::interval`,
      [windowHours],
    ),
    pool.query(
      `SELECT count(*)::int AS n FROM fx_brain_outcomes WHERE closed_at > now() - ($1 || ' hours')::interval`,
      [windowHours],
    ),
    pool.query(`SELECT max(closed_at) AS last_at FROM fx_brain_outcomes`),
    pool.query(
      `SELECT max(closed_at) AS last_at FROM ai_trade_results
        WHERE source IN ('tradelocker','tradelocker_auto','dxtrade','mt5_ea','mt5_copier','manual','brain_autoexec')
          AND result IN ('WIN','LOSS','BREAKEVEN')`),
  ]);

  const realClosesInWindow = closes[0]?.n ?? 0;
  const brainRowsInWindow = brainRows[0]?.n ?? 0;
  const lastAt: Date | null = lastRow[0]?.last_at ? new Date(lastRow[0].last_at) : null;
  const hoursSinceLastBrainRow = lastAt ? Math.round((Date.now() - lastAt.getTime()) / 36e5 * 10) / 10 : null;
  const lastRealAt: Date | null = lastReal[0]?.last_at ? new Date(lastReal[0].last_at) : null;
  const hoursSinceLastRealClose = lastRealAt ? Math.round((Date.now() - lastRealAt.getTime()) / 36e5 * 10) / 10 : null;

  // Real trades closed, the brain recorded NONE of them. Unambiguous: this is
  // exactly the shape of the 4-day-silent failure, not a slow trading day.
  // The old test required ZERO brain rows, so the documented 2026-10-04
  // failure mode (1 of 5 closes recorded) never tripped it — partial silent
  // skipping is now flagged too: with 3+ closes, recording under half of
  // them is a stall, not a slow day.
  const stalled = realClosesInWindow > 0 && brainRowsInWindow === 0
    || (realClosesInWindow >= 3 && brainRowsInWindow / realClosesInWindow < 0.5);
  const message = stalled
    ? `FX BRAIN STALLED: ${realClosesInWindow} real close(s) in the last ${windowHours}h, only ${brainRowsInWindow} recorded to fx_brain_outcomes. Last successful brain row was ${hoursSinceLastBrainRow ?? '?'}h ago. The gate and AI prompt are running on stale data — check the FX brain writer sweep (fx-brain-writer.ts backfill/reconcile, FX_BRAIN_WRITER / PROP_DAILY_RECONCILE kill switches).`
    : `FX brain OK — ${brainRowsInWindow}/${realClosesInWindow} closes recorded in the last ${windowHours}h.`;

  return { stalled, windowHours, realClosesInWindow, brainRowsInWindow, lastBrainRowAt: lastAt?.toISOString() ?? null, hoursSinceLastBrainRow, lastRealCloseAt: lastRealAt?.toISOString() ?? null, hoursSinceLastRealClose, message };
}

// ─────────────────────────────────────────────────────────────────────────────
// The gate. Everything above only LEARNS; without this the brain was a report
// nobody read — fx-brain.ts was imported nowhere except its table creation, so
// not one of its findings had ever reached a trading decision.
//
// Blocks only on a `fails` pattern, which has already cleared all four bars in
// learnFxBrain: 8+ trades, across 3+ separate days, 12+ points WORSE than the
// pair's own baseline, AND losing money (a low win rate that still makes money
// is not a failure). Anything short of that is not evidence.
//
// FAILS OPEN. A statistics query must never halt trading.
// ─────────────────────────────────────────────────────────────────────────────

const GATE_ENABLED = () => process.env.FX_BRAIN_GATE_ENABLED !== 'false';
// Direction patterns need a bigger sample than session/hour ones: 'SELL' covers
// half of every trade on the pair, so it drifts with the pair, not with a setup.
const GATE_MIN_DIR_TRADES = Number(process.env.FX_BRAIN_GATE_MIN_DIR_TRADES ?? 20);

// ─────────────────────────────────────────────────────────────────────────────
// Durable block log. Before this, a block only ever printed to whichever of
// the 4 call sites (routes.ts relay/chart-analysis/autoexec, live-trading-
// engine.ts) happened to fire — console-only or, at best, the live engine's
// in-memory activityLog (100-entry ring buffer, wiped on every restart/deploy).
// There was no way to answer "how often has this actually blocked something"
// after the fact, only "is it blocking something right now, if I'm watching."
// Same fix as dxtrade_skips (live-trading-engine.ts) for the same shape of gap.
// ─────────────────────────────────────────────────────────────────────────────
let _gateBlockTableReady = false;
async function _logGateBlock(
  userId: number, symbol: string, direction: string, dimension: string, patternValue: string, reason: string, source: string,
): Promise<void> {
  try {
    const { pool } = await import('../db');
    if (!_gateBlockTableReady) {
      await pool.query(
        `CREATE TABLE IF NOT EXISTS fx_brain_gate_blocks (
           id serial primary key, user_id int, symbol text, direction text,
           dimension text, pattern_value text, reason text, source text,
           blocked_at timestamptz default now())`
      );
      _gateBlockTableReady = true;
    }
    await pool.query(
      `INSERT INTO fx_brain_gate_blocks (user_id, symbol, direction, dimension, pattern_value, reason, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [userId, symbol, direction, dimension, patternValue, reason.slice(0, 500), source],
    );
  } catch (e: any) {
    // Never let a logging failure affect the gate's own fail-open guarantee.
    console.error(`[FxBrain] gate-block log failed (non-fatal): ${e?.message}`);
  }
}

export async function fxBrainGateVerdict(
  userId: number,
  symbol: string,
  direction: string,
  hourUtc = new Date().getUTCHours(),
  source = 'unknown',
): Promise<{ blocked: true; reason: string } | null> {
  if (!GATE_ENABLED()) return null;
  try {
    const brains = await getFxBrain(userId);
    const b = brains[String(symbol || '').split('.')[0].toUpperCase().replace(/[^A-Z0-9]/g, '')];
    if (!b || !b.fails.length) return null;

    const dir = String(direction || '').toUpperCase();
    const session = sessionForHour(hourUtc);
    const hourLabel = String(hourUtc) + ':00 UTC';

    for (const p of b.fails) {
      const hits =
        (p.dimension === 'session'   && canonSession(p.value, hourUtc) === session) ||
        (p.dimension === 'hour'      && p.value === hourLabel) ||
        (p.dimension === 'direction' && p.value.toUpperCase() === dir &&
           p.trades >= GATE_MIN_DIR_TRADES);
      if (!hits) continue;
      const reason = `FX brain: ${b.symbol} ${p.value} is ${p.winRate}% WR over ${p.trades} trades ` +
                `across ${p.distinctDays} days (${p.edgeVsPair}pp vs this pair's ${b.winRate}%, ` +
                `net ${p.pnl}) — a consistently losing condition`;
      // Fire-and-forget: the caller must not wait on a log write to get its
      // trade-blocking verdict, and a slow/failed insert must never turn a
      // real block into a missed one.
      _logGateBlock(userId, b.symbol, dir, p.dimension, p.value, reason, source).catch(() => {});
      return { blocked: true, reason };
    }
    return null;
  } catch (e: any) {
    console.error(`[FxBrain] gate could not evaluate (${e?.message}) — allowing the trade.`);
    return null;
  }
}
