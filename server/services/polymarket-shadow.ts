// ─────────────────────────────────────────────────────────────────────────────
// Polymarket SHADOW lane (Dec 19, 2026, Chris's go-ahead).
//
// Why this exists: the audit found Polymarket had NO shadow book that
// actually grades. ENABLE_POLYMARKET is read nowhere; boot restore only
// revives paper rows that were already running; the global autonomous
// engine keeps positions in memory (gone on redeploy) with no TP/SL/time
// exits; the only shadow hook was the US engine's AES path into
// prediction_grades, which has 0 rows. So the brain/Win-Mind/mastery
// readers for this lane were reading an empty book forever.
//
// This lane is the Kalshi shadow pattern copied to Polymarket:
//   • boot-started, independent of ENABLE_POLYMARKET, the US engine, and
//     any per-user engine run-state row — shadow learning never waits on
//     a live/paper engine being switched on;
//   • VIRTUAL positions only, persisted in polymarket_shadow_trades
//     (one open per user+market+outcome+strategy, DB-enforced);
//   • entries reuse getPolymarketBTCSentiment() (Gamma + CLOB overlay)
//     and the polymarket-brain gate (avoid/warn/explore) exactly like
//     the paper engine — same strategy name, so shadow closes build
//     the same brain buckets/mastery record the paper book would;
//   • exits the paper engine never had: take-profit / stop-loss in
//     probability points, max-hold time exit, and market resolution,
//     priced per open market straight from Gamma by market id (the
//     sentiment feed only carries the top-8 BTC markets, so an open
//     position can fall out of it — the resolver must not depend on it);
//   • every close stamps ONE deduped polymarket_brain_outcomes row
//     (unique shadow_trade_id) — that single row is what Brain Monitor,
//     mastery, and brain buckets read, so nothing double-counts — plus
//     a Win-Mind grade keyed polyshadow:<id> whose R joins the closed
//     shadow row in win-mind.ts, and a shadow_ledger arm
//     (source 'polymarket_shadow') for the shared lessons reads.
//
// SHADOW ONLY, by construction: this module imports NO order path, NO
// private-key store, NO live gate — there is nothing here that could
// place an order or flip ENABLE_POLYMARKET / auto / live switches.
// Honest cost model: Gamma mid prices, no bid/ask spread, no slippage,
// no fees modeled (cost_model='gamma_mid_no_spread' on every row) —
// shadow R is optimistic until graded against real fills.
// STOPPED by default Dec 24, 2026 (Chris) — POLYMARKET_LOOPS=on re-enables;
// lane kill switch POLYMARKET_SHADOW_LANE=off still applies. Owner account only
// (POLYMARKET_SHADOW_USER_ID, else first admin), mirroring the Kalshi
// shadow lanes.
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';
import { loopTick } from '../crash-heartbeat';
import { getPolymarketBTCSentiment, type PolymarketMarket, type PolymarketFetchDiagnostics } from './polymarket';
import {
  checkPolymarketEntry, ensurePolymarketBrainTables, polymarketDims,
  polyStarvationRelax, POLYMARKET_STRATEGY,
} from './polymarket-brain';
import { stampWinMind, confluenceScore } from './win-mind';
import { polymarketLoopsEnabled, polymarketLoopsState } from './polymarket-loops';

export const POLYMARKET_SHADOW_STRATEGY = POLYMARKET_STRATEGY;
// Dec 24, 2026: loops STOPPED by default (Chris) — shadow runs only when
// POLYMARKET_LOOPS=on re-enables Polymarket AND the lane kill switch is not off.
export const polymarketShadowEnabled = () =>
  polymarketLoopsEnabled() && process.env.POLYMARKET_SHADOW_LANE !== 'off';

const num = (n: string, d: number) => { const v = Number(process.env[n]); return Number.isFinite(v) && v > 0 ? v : d; };
const MIN_SCORE = () => Math.min(95, Math.max(55, num('POLYMARKET_SHADOW_MIN_SCORE', 70)));
const MAX_OPEN = () => Math.floor(num('POLYMARKET_SHADOW_MAX_OPEN', 3));
const STAKE_USD = () => num('POLYMARKET_SHADOW_STAKE_USD', 10);
const TP_POINTS = () => num('POLYMARKET_SHADOW_TP_POINTS', 15);
const SL_POINTS = () => num('POLYMARKET_SHADOW_SL_POINTS', 12);
const MAX_HOLD_HOURS = () => num('POLYMARKET_SHADOW_MAX_HOLD_HOURS', 48);
const EVERY_MS = () => num('POLYMARKET_SHADOW_EVERY_MIN', 5) * 60_000;
const GAMMA_BASE = 'https://gamma-api.polymarket.com';

// ── pure decision helpers (check-pinned) ────────────────────────────────────
/** TP/SL probability points around entry, clamped inside (0,100) so a
 *  resolution print (0/100) always crosses them. */
export function shadowTpSl(entryProb: number, tpPoints = TP_POINTS(), slPoints = SL_POINTS()): { tpProb: number; slProb: number } {
  return {
    tpProb: Math.min(97, entryProb + tpPoints),
    slProb: Math.max(3, entryProb - slPoints),
  };
}

/** Net return % of stake for a YES bought at entryProb, exited at
 *  exitProb: shares = stake/(entry/100), value = shares*(exit/100).
 *  r_multiple = this/100 (the whole stake is the unit of risk, the
 *  same binary shape the Kalshi weather/sports shadow lanes stamp). */
export function shadowReturnPct(entryProb: number, exitProb: number): number {
  if (!(entryProb > 0)) return 0;
  return ((exitProb - entryProb) / entryProb) * 100;
}

export interface ShadowCandidate {
  market: PolymarketMarket; side: 'BUY' | 'SELL'; outcome: 'YES'; entryProb: number;
}

/**
 * Entry pick, mirroring the autonomous paper engine's rules: extreme
 * sentiment only (score ≥ bar bullish → BUY a bullish market's YES;
 * score ≤ 100−bar bearish → SELL-side YES on a bearish market), market
 * not already open in this lane, not closing within 2h, entry prob
 * inside the tradeable band (5–95, same extreme skip as paper), highest
 * volume wins. Pure — openKeys are `marketId|outcome|strategy` strings.
 */
export function selectShadowCandidate(args: {
  markets: PolymarketMarket[]; score: number; openKeys: Set<string>;
  nowMs: number; minScore?: number; relax?: number;
}): { candidate: ShadowCandidate | null; reason: string } {
  const bar = (args.minScore ?? MIN_SCORE()) - (args.relax ?? 0);
  const isBullish = args.score >= bar;
  const isBearish = (100 - args.score) >= bar;
  if (!isBullish && !isBearish) {
    return { candidate: null, reason: `Sentiment neutral — score ${args.score}% (need ≥${bar}% bullish or ≤${100 - bar}% bearish)` };
  }
  const side: 'BUY' | 'SELL' = isBullish ? 'BUY' : 'SELL';
  const wantDirection = side === 'BUY' ? 'bullish' : 'bearish';
  const candidates = args.markets.filter((m) => {
    if (m.closed || m.direction !== wantDirection) return false;
    if (args.openKeys.has(`${m.id}|YES|${POLYMARKET_SHADOW_STRATEGY}`)) return false;
    if (m.endDate && new Date(m.endDate).getTime() - args.nowMs < 2 * 3_600_000) return false;
    return m.yesProbability > 5 && m.yesProbability < 95;
  }).sort((a, b) => b.volume - a.volume);
  if (!candidates.length) {
    return { candidate: null, reason: `No suitable open ${side} market available on Polymarket` };
  }
  const market = candidates[0];
  return {
    candidate: { market, side, outcome: 'YES', entryProb: market.yesProbability },
    reason: `${side} YES on "${market.question.slice(0, 60)}" at ${market.yesProbability}% (score ${args.score}%)`,
  };
}

export interface ShadowOpenRow {
  id: number; user_id: number; strategy: string; market_id: string;
  market_question: string | null; outcome: string; side: string;
  entry_prob: number; tp_prob: number; sl_prob: number; stake_usd: number;
  score: number | null; end_date: string | null; opened_at: string;
}

export type ShadowExitReason = 'take_profit' | 'stop_loss' | 'time_limit' | 'resolution' | 'expired_unresolved';

/**
 * Exit verdict for one open shadow row. Resolution beats TP/SL (a
 * resolved market has no book left to exit into — settle at the
 * resolution print). A market that vanished from Gamma and is a full
 * day past its end date closes as expired_unresolved with NO result
 * (exclude_from_stats) — never invent a price. Pure.
 */
export function shadowExitVerdict(args: {
  row: Pick<ShadowOpenRow, 'tp_prob' | 'sl_prob' | 'opened_at' | 'end_date'>;
  currentProb: number | null; marketClosed: boolean; nowMs: number;
  maxHoldHours?: number;
}): { exit: boolean; reason?: ShadowExitReason; exitProb?: number | null; excludeFromStats?: boolean } {
  const { row, currentProb, marketClosed, nowMs } = args;
  if (marketClosed && currentProb != null && Number.isFinite(currentProb)) {
    const snapped = currentProb >= 99 ? 100 : currentProb <= 1 ? 0 : currentProb;
    return { exit: true, reason: 'resolution', exitProb: snapped };
  }
  if (currentProb != null && Number.isFinite(currentProb)) {
    if (currentProb >= row.tp_prob) return { exit: true, reason: 'take_profit', exitProb: currentProb };
    if (currentProb <= row.sl_prob) return { exit: true, reason: 'stop_loss', exitProb: currentProb };
  }
  const holdMs = nowMs - new Date(row.opened_at).getTime();
  if (holdMs >= (args.maxHoldHours ?? MAX_HOLD_HOURS()) * 3_600_000) {
    if (currentProb != null && Number.isFinite(currentProb)) {
      return { exit: true, reason: 'time_limit', exitProb: currentProb };
    }
    // No price at the time limit: only give up once the market itself
    // is well past its end date; otherwise keep trying next cycle.
    if (row.end_date && nowMs - new Date(row.end_date).getTime() > 24 * 3_600_000) {
      return { exit: true, reason: 'expired_unresolved', exitProb: null, excludeFromStats: true };
    }
    return { exit: false };
  }
  if (currentProb == null && row.end_date && nowMs - new Date(row.end_date).getTime() > 24 * 3_600_000) {
    return { exit: true, reason: 'expired_unresolved', exitProb: null, excludeFromStats: true };
  }
  return { exit: false };
}

// ── tables ──────────────────────────────────────────────────────────────────
let _ensured: Promise<void> | null = null;
export function ensurePolymarketShadowTables(): Promise<void> {
  if (!_ensured) {
    _ensured = (async () => {
      await ensurePolymarketBrainTables();
      await pool.query(`CREATE TABLE IF NOT EXISTS polymarket_shadow_trades (
        id serial PRIMARY KEY, user_id int NOT NULL,
        strategy text NOT NULL DEFAULT '${POLYMARKET_SHADOW_STRATEGY}',
        market_id text NOT NULL, market_question text,
        outcome text NOT NULL DEFAULT 'YES', side text NOT NULL,
        entry_prob double precision NOT NULL,
        tp_prob double precision NOT NULL, sl_prob double precision NOT NULL,
        stake_usd double precision NOT NULL DEFAULT 10,
        score int, sentiment_label text, volume double precision,
        end_date timestamptz, token_id text,
        cost_model text NOT NULL DEFAULT 'gamma_mid_no_spread',
        status text NOT NULL DEFAULT 'open',
        exit_prob double precision, exit_reason text,
        return_pct double precision, r_multiple double precision,
        realized_pnl_usd double precision,
        exclude_from_stats boolean NOT NULL DEFAULT false,
        last_prob double precision, last_checked_at timestamptz,
        opened_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz)`);
      await pool.query(`CREATE INDEX IF NOT EXISTS polymarket_shadow_trades_user_status
        ON polymarket_shadow_trades (user_id, status)`);
      // One open shadow per market/outcome/strategy — DB-enforced, so a
      // double-fired cycle or a redeploy overlap can never stack clones.
      await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS polymarket_shadow_trades_open_uniq
        ON polymarket_shadow_trades (user_id, market_id, outcome, strategy) WHERE status='open'`);
      // Per-cycle funnel diagnostics (Dec 21, 2026): the lane sat at 0 rows
      // with no persisted evidence of WHY (raw/directional/pool/score/
      // reject reason lived only in memory and reset on redeploy). One row
      // per cycle, pruned to 30 days, surfaced in status with a stale flag.
      await pool.query(`CREATE TABLE IF NOT EXISTS polymarket_shadow_cycles (
        id serial PRIMARY KEY, user_id int NOT NULL,
        raw_count int, directional_count int, pool_count int, scored_count int,
        score int, action text, reason text, reject_reason text,
        created_at timestamptz NOT NULL DEFAULT now())`);
      await pool.query(`CREATE INDEX IF NOT EXISTS polymarket_shadow_cycles_user_at
        ON polymarket_shadow_cycles (user_id, created_at DESC)`);
    })().then(() => undefined).catch((e) => { _ensured = null; throw e; });
  }
  return _ensured;
}

// ── Gamma per-market price (resolver source) ────────────────────────────────
export interface GammaMarketState { yesProb: number | null; closed: boolean; endDate: string | null }
export function parseGammaMarketState(item: any): GammaMarketState {
  const prices: number[] = (() => {
    try {
      const p = Array.isArray(item?.outcomePrices) ? item.outcomePrices : JSON.parse(item?.outcomePrices || '[]');
      return p.map((x: any) => parseFloat(String(x)));
    } catch { return []; }
  })();
  const yes = prices[0];
  return {
    yesProb: Number.isFinite(yes) ? Math.round(yes * 1000) / 10 : null,
    closed: item?.closed === true,
    endDate: item?.endDate || item?.endDateIso || null,
  };
}

async function fetchGammaMarketState(marketId: string): Promise<GammaMarketState | null> {
  try {
    const res = await fetch(`${GAMMA_BASE}/markets/${encodeURIComponent(marketId)}`, {
      headers: { 'Accept': 'application/json', 'User-Agent': 'VEDD-Trading-AI/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    return parseGammaMarketState(await res.json());
  } catch { return null; }
}

// ── close + grading stamps (deduped) ────────────────────────────────────────
async function closeShadowTrade(
  row: ShadowOpenRow, verdict: { reason: ShadowExitReason; exitProb: number | null; excludeFromStats?: boolean },
): Promise<boolean> {
  const exitProb = verdict.exitProb;
  const returnPct = exitProb == null ? null : shadowReturnPct(Number(row.entry_prob), exitProb);
  const rMultiple = returnPct == null ? null : returnPct / 100;
  const pnl = returnPct == null ? null : (Number(row.stake_usd) * returnPct) / 100;
  // Claim the close first: only the cycle that flips open→closed stamps
  // the brain outcome, so overlapping cycles/redeploys can't double-grade.
  const { rows: claimed } = await pool.query(
    `UPDATE polymarket_shadow_trades
        SET status='closed', exit_prob=$2, exit_reason=$3, return_pct=$4,
            r_multiple=$5, realized_pnl_usd=$6, exclude_from_stats=$7,
            last_prob=COALESCE($2, last_prob), last_checked_at=now(), closed_at=now()
      WHERE id=$1 AND status='open' RETURNING id`,
    [row.id, exitProb, verdict.reason, returnPct, rMultiple, pnl, verdict.excludeFromStats === true]);
  if (!claimed.length) return false;

  if (returnPct != null && rMultiple != null) {
    const dims = polymarketDims({
      side: row.side, entryProb: Number(row.entry_prob),
      score: row.score ?? 50, nowMs: new Date(row.opened_at).getTime(),
    });
    // THE mastery/brain record for this close — unique shadow_trade_id
    // makes the stamp idempotent; Brain Monitor reads this table only.
    await pool.query(
      `INSERT INTO polymarket_brain_outcomes
         (user_id,strategy,market_ref,side,dims,net_pct,r_multiple,paper,opened_at,shadow_trade_id)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,true,$8,$9)
       ON CONFLICT (shadow_trade_id) WHERE shadow_trade_id IS NOT NULL DO NOTHING`,
      [row.user_id, row.strategy, row.market_id, row.side, JSON.stringify(dims),
       returnPct, rMultiple, row.opened_at, row.id]).catch(() => {});
  }
  // Win-Mind grade (also stamped at entry; ON CONFLICT dedupes) — its R
  // joins this closed row via the polyshadow:<id> ref in win-mind.ts.
  const conf = confluenceScore({
    viaPlan: null, htfAligned: (row.score ?? 50) >= 70 || (row.score ?? 50) <= 30,
    direction: row.side, fundingRate: null,
  });
  const dims = polymarketDims({
    side: row.side, entryProb: Number(row.entry_prob),
    score: row.score ?? 50, nowMs: new Date(row.opened_at).getTime(),
  });
  stampWinMind({
    lane: 'polymarket', userId: row.user_id, tradeRef: `polyshadow:${row.id}`,
    strategy: row.strategy, family: 'other', confluence: conf.score,
    confluenceLegs: conf.legs, expectancyBucket: `${dims.score_band}|${dims.prob_band}`,
  });
  return true;
}

// ── cycle ───────────────────────────────────────────────────────────────────
export interface ShadowCycleDiagnostics {
  at: string; score: number | null; action: string; reason: string;
  rejectReason: string | null;
  rawCount: number | null; directionalCount: number | null;
  poolCount: number | null; scoredCount: number | null;
}
type LastCycle = ShadowCycleDiagnostics;
let _lastCycle: LastCycle | null = null;
export const getPolymarketShadowLastCycle = () => _lastCycle;

/** A cycle record older than this is stale (3 missed 5-min cycles). */
export const POLYMARKET_SHADOW_STALE_AFTER_MIN = 15;
export function shadowDiagnosticsStale(atIso: string | null | undefined, nowMs: number): boolean {
  if (!atIso) return true;
  const t = new Date(atIso).getTime();
  return !Number.isFinite(t) || nowMs - t > POLYMARKET_SHADOW_STALE_AFTER_MIN * 60_000;
}

async function persistShadowCycle(userId: number, d: ShadowCycleDiagnostics): Promise<void> {
  await pool.query(
    `INSERT INTO polymarket_shadow_cycles
       (user_id, raw_count, directional_count, pool_count, scored_count, score, action, reason, reject_reason)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [userId, d.rawCount, d.directionalCount, d.poolCount, d.scoredCount,
     d.score, d.action, d.reason?.slice(0, 500) ?? null, d.rejectReason]).catch(() => {});
  await pool.query(
    `DELETE FROM polymarket_shadow_cycles WHERE user_id=$1 AND created_at < now() - interval '30 days'`,
    [userId]).catch(() => {});
}

export async function runPolymarketShadowCycle(userId: number): Promise<LastCycle> {
  const nowMs = Date.now();
  let score: number | null = null;
  let fetchDiag: PolymarketFetchDiagnostics | null = null;
  let rejectReason: string | null = null;
  const actions: string[] = [];
  await ensurePolymarketShadowTables();

  // 1) Exits first — an open shadow always gets its TP/SL/time/resolution
  //    check even when sentiment is neutral or entries are capped.
  const { rows: openRows } = await pool.query(
    `SELECT id,user_id,strategy,market_id,market_question,outcome,side,entry_prob,
            tp_prob,sl_prob,stake_usd,score,end_date,opened_at
       FROM polymarket_shadow_trades WHERE user_id=$1 AND status='open' ORDER BY opened_at`,
    [userId]);
  for (const raw of openRows as any[]) {
    const row: ShadowOpenRow = {
      ...raw,
      entry_prob: Number(raw.entry_prob), tp_prob: Number(raw.tp_prob),
      sl_prob: Number(raw.sl_prob), stake_usd: Number(raw.stake_usd),
      opened_at: new Date(raw.opened_at).toISOString(),
      end_date: raw.end_date ? new Date(raw.end_date).toISOString() : null,
    };
    const state = await fetchGammaMarketState(row.market_id);
    const verdict = shadowExitVerdict({
      row, currentProb: state?.yesProb ?? null,
      marketClosed: state?.closed === true, nowMs,
    });
    if (verdict.exit && verdict.reason) {
      const closed = await closeShadowTrade(row, {
        reason: verdict.reason, exitProb: verdict.exitProb ?? null,
        excludeFromStats: verdict.excludeFromStats,
      }).catch(() => false);
      if (closed) actions.push(`closed #${row.id} ${verdict.reason}${verdict.exitProb != null ? ` @${verdict.exitProb}%` : ''}`);
    } else if (state?.yesProb != null) {
      await pool.query(
        `UPDATE polymarket_shadow_trades SET last_prob=$2, last_checked_at=now() WHERE id=$1 AND status='open'`,
        [row.id, state.yesProb]).catch(() => {});
    }
  }

  // 2) Entry — one per cycle, capped, brain-gated, deduped by the
  //    one-open unique index (insert conflicts are a no-op, not a clone).
  const { rows: stillOpen } = await pool.query(
    `SELECT market_id,outcome,strategy FROM polymarket_shadow_trades WHERE user_id=$1 AND status='open'`,
    [userId]);
  let reason = '';
  if (stillOpen.length >= MAX_OPEN()) {
    reason = `Max open shadow positions (${MAX_OPEN()}) reached`;
    rejectReason = 'max_open';
  } else {
    let sentiment: Awaited<ReturnType<typeof getPolymarketBTCSentiment>>;
    try {
      sentiment = await getPolymarketBTCSentiment();
    } catch (e: any) {
      // A Gamma outage is a recorded reject, not a dead cycle: exits above
      // already ran, and diagnostics must show the fetch failed.
      reason = `Sentiment fetch failed: ${e?.message ?? e}`;
      rejectReason = 'fetch_error';
      _lastCycle = {
        at: new Date(nowMs).toISOString(), score: null,
        action: actions.length ? actions.join('; ') : 'no trade',
        reason: actions.length ? actions.join('; ') : reason,
        rejectReason, rawCount: null, directionalCount: null, poolCount: null, scoredCount: null,
      };
      await persistShadowCycle(userId, _lastCycle);
      return _lastCycle;
    }
    score = sentiment.overallBullishScore;
    fetchDiag = sentiment.diagnostics ?? null;
    rejectReason = fetchDiag?.rejectReason ?? null;
    const { rows: lastOpen } = await pool.query(
      `SELECT max(opened_at) AS last_open FROM polymarket_shadow_trades WHERE user_id=$1`, [userId]);
    const relax = polyStarvationRelax(
      lastOpen[0]?.last_open ? new Date(lastOpen[0].last_open).getTime() : null, nowMs);
    const openKeys = new Set<string>(stillOpen.map((r: any) => `${r.market_id}|${r.outcome}|${r.strategy}`));
    const pick = selectShadowCandidate({
      markets: sentiment.markets, score, openKeys, nowMs, relax,
    });
    reason = pick.reason;
    if (!pick.candidate && !rejectReason) {
      rejectReason = /neutral/i.test(pick.reason) ? 'score_below_bar' : 'no_suitable_market';
    }
    if (pick.candidate) {
      const c = pick.candidate;
      const gate = await checkPolymarketEntry({
        userId, strategy: POLYMARKET_SHADOW_STRATEGY, marketRef: c.market.id,
        side: c.side, entryProb: c.entryProb, score, paper: true,
      });
      if (gate.blocked) {
        reason = `Brain avoid: ${gate.reasons.join('; ')}`;
        rejectReason = 'brain_avoid';
      } else {
        const { tpProb, slProb } = shadowTpSl(c.entryProb);
        const { rows: inserted } = await pool.query(
          `INSERT INTO polymarket_shadow_trades
             (user_id,strategy,market_id,market_question,outcome,side,entry_prob,
              tp_prob,sl_prob,stake_usd,score,sentiment_label,volume,end_date,token_id,last_prob,last_checked_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$7,now())
           ON CONFLICT (user_id, market_id, outcome, strategy) WHERE status='open' DO NOTHING
           RETURNING id`,
          [userId, POLYMARKET_SHADOW_STRATEGY, c.market.id, c.market.question, c.outcome,
           c.side, c.entryProb, tpProb, slProb, STAKE_USD(), score,
           sentiment.sentimentLabel, c.market.volume, c.market.endDate,
           c.market.yesTokenId ?? null]);
        if (inserted.length) {
          const id = Number(inserted[0].id);
          const dims = polymarketDims({ side: c.side, entryProb: c.entryProb, score, nowMs });
          const conf = confluenceScore({
            viaPlan: null, htfAligned: score >= 70 || score <= 30,
            direction: c.side, fundingRate: null,
          });
          stampWinMind({
            lane: 'polymarket', userId, tradeRef: `polyshadow:${id}`,
            strategy: POLYMARKET_SHADOW_STRATEGY, family: 'other',
            confluence: conf.score, confluenceLegs: conf.legs,
            expectancyBucket: `${dims.score_band}|${dims.prob_band}`,
          });
          actions.push(`opened #${id} ${reason} TP ${tpProb}% SL ${slProb}%${gate.explore ? ' (brain explore)' : ''}`);
          reason = actions[actions.length - 1];
        } else {
          reason = `Already open on market ${c.market.id} — one-open dedupe held`;
          rejectReason = 'already_open';
        }
      }
    }
  }

  const opened = actions.some(a => a.startsWith('opened'));
  _lastCycle = {
    at: new Date(nowMs).toISOString(), score,
    action: actions.length ? actions.join('; ') : 'no trade',
    reason: actions.length ? actions.join('; ') : reason,
    rejectReason: opened ? null : rejectReason,
    rawCount: fetchDiag?.rawCount ?? null,
    directionalCount: fetchDiag?.directionalCount ?? null,
    poolCount: fetchDiag?.poolCount ?? null,
    scoredCount: fetchDiag?.scoredCount ?? null,
  };
  await persistShadowCycle(userId, _lastCycle);
  return _lastCycle;
}

// ── status (paper-book surface) ─────────────────────────────────────────────
export async function getPolymarketShadowStatus(userId: number): Promise<any> {
  const loops = polymarketLoopsState();
  const base = {
    enabled: polymarketShadowEnabled(), strategy: POLYMARKET_SHADOW_STRATEGY,
    loops, stopped: loops.stopped,
    killSwitch: 'POLYMARKET_LOOPS=on (re-enable); POLYMARKET_SHADOW_LANE=off', lastCycle: _lastCycle,
    note: loops.stopped
      ? loops.label + ' Shadow book below is the kept record — no new cycles run while stopped.'
      : 'Shadow lane: virtual YES positions on BTC sentiment extremes, TP/SL/time/resolution exits, Gamma mid prices (no spread/slippage modeled). No orders, no live switch.',
  };
  try {
    await ensurePolymarketShadowTables();
    const [open, agg, recent, latestCycle] = await Promise.all([
      pool.query(`SELECT id,market_id,market_question,outcome,side,entry_prob,tp_prob,sl_prob,
                    stake_usd,score,last_prob,end_date,opened_at
                    FROM polymarket_shadow_trades WHERE user_id=$1 AND status='open'
                   ORDER BY opened_at DESC LIMIT 20`, [userId]),
      pool.query(`SELECT count(*) FILTER (WHERE status='open')::int AS open_n,
                    count(*) FILTER (WHERE status='closed' AND exclude_from_stats IS NOT TRUE AND r_multiple IS NOT NULL)::int AS closed_n,
                    count(*) FILTER (WHERE status='closed' AND r_multiple > 0)::int AS wins,
                    avg(r_multiple) FILTER (WHERE status='closed' AND exclude_from_stats IS NOT TRUE) AS avg_r,
                    sum(r_multiple) FILTER (WHERE status='closed' AND exclude_from_stats IS NOT TRUE) AS total_r,
                    max(closed_at) AS last_closed_at, max(opened_at) AS last_opened_at
                    FROM polymarket_shadow_trades WHERE user_id=$1`, [userId]),
      pool.query(`SELECT id,market_id,market_question,side,entry_prob,exit_prob,exit_reason,
                    return_pct,r_multiple,opened_at,closed_at
                    FROM polymarket_shadow_trades WHERE user_id=$1 AND status='closed'
                   ORDER BY closed_at DESC LIMIT 20`, [userId]),
      pool.query(`SELECT raw_count,directional_count,pool_count,scored_count,score,action,reason,reject_reason,created_at
                    FROM polymarket_shadow_cycles WHERE user_id=$1
                   ORDER BY created_at DESC LIMIT 1`, [userId]).catch(() => ({ rows: [] as any[] })),
    ]);
    const a = agg.rows[0] ?? {};
    const closedN = Number(a.closed_n ?? 0);
    const lc = latestCycle.rows[0] ?? null;
    const diagnostics: (ShadowCycleDiagnostics & { stale: boolean; staleAfterMinutes: number }) | null = lc ? {
      at: new Date(lc.created_at).toISOString(),
      score: lc.score == null ? null : Number(lc.score),
      action: lc.action ?? 'no trade', reason: lc.reason ?? '',
      rejectReason: lc.reject_reason ?? null,
      rawCount: lc.raw_count == null ? null : Number(lc.raw_count),
      directionalCount: lc.directional_count == null ? null : Number(lc.directional_count),
      poolCount: lc.pool_count == null ? null : Number(lc.pool_count),
      scoredCount: lc.scored_count == null ? null : Number(lc.scored_count),
      stale: shadowDiagnosticsStale(new Date(lc.created_at).toISOString(), Date.now()),
      staleAfterMinutes: POLYMARKET_SHADOW_STALE_AFTER_MIN,
    } : _lastCycle ? {
      ..._lastCycle,
      stale: shadowDiagnosticsStale(_lastCycle.at, Date.now()),
      staleAfterMinutes: POLYMARKET_SHADOW_STALE_AFTER_MIN,
    } : null;
    return {
      ...base,
      diagnostics,
      diagnosticsStale: diagnostics ? diagnostics.stale : true,
      wired: Number(a.open_n ?? 0) > 0 || closedN > 0 || _lastCycle != null,
      totals: {
        open: Number(a.open_n ?? 0), closed: closedN, wins: Number(a.wins ?? 0),
        winRate: closedN ? Number(a.wins ?? 0) / closedN : null,
        avgR: a.avg_r == null ? null : Number(a.avg_r),
        totalR: a.total_r == null ? null : Number(a.total_r),
        lastOpenedAt: a.last_opened_at ?? null, lastClosedAt: a.last_closed_at ?? null,
      },
      openPositions: open.rows, recentCloses: recent.rows,
    };
  } catch (e: any) {
    return { ...base, wired: false, error: e?.message ?? String(e), totals: null, openPositions: [], recentCloses: [] };
  }
}

// ── boot wiring (mirrors the Kalshi shadow lanes' starter shape) ────────────
let _ownerId: number | null = null;
async function resolveOwnerUserId(): Promise<number | null> {
  if (_ownerId) return _ownerId;
  const env = Number(process.env.POLYMARKET_SHADOW_USER_ID);
  if (Number.isFinite(env) && env > 0) { _ownerId = env; return _ownerId; }
  try {
    const { rows } = await pool.query(`SELECT id FROM users WHERE is_admin = true ORDER BY id LIMIT 1`);
    _ownerId = rows[0]?.id ?? 1;
  } catch { _ownerId = 1; }
  return _ownerId;
}

let _started = false;
/** Start the shadow lane tick (exits + entry every 5 min by default).
 *  Independent of ENABLE_POLYMARKET and both Polymarket engines.
 *  Idempotent; never throws. */
export function startPolymarketShadow(): void {
  if (_started) return;
  _started = true;
  if (!polymarketShadowEnabled()) { console.log(`[polymarket-shadow] not started — ${polymarketLoopsState().label}`); return; }
  const tick = async () => {
    try {
      const uid = await resolveOwnerUserId();
      if (uid) await runPolymarketShadowCycle(uid);
      loopTick('polymarket-shadow');
    } catch (e: any) { console.error('[polymarket-shadow] tick failed (non-fatal):', e?.message ?? e); }
  };
  setTimeout(tick, 3 * 60_000).unref?.();
  setInterval(tick, EVERY_MS()).unref?.();
  console.log('[polymarket-shadow] started — SHADOW lane on public Gamma/CLOB data (no credentials, no orders, ENABLE_POLYMARKET untouched).');
}
