// FX guard starvation fix (Dec 13, 2026 audit).
//
// Live evidence (7d): mtf_skip 604 guard firings, 326 blocked plans recorded;
// resolved counterfactuals of mtf-blocked plans: 173W/142L, avg +0.54R —
// the strict H1+H4-both-agree rule is over-blocking, and >half its firings
// are generic (NEUTRAL or missing H1/H4 read), not active opposition.
// Earned guards by counterfactual: range_day_skip avg -0.97R (1W/38L),
// h4_filter_skip -0.89R (0W/6L), chase_skip 0.00R (16W/30L) — those keep
// hard-blocking live exactly as before.
//
// Fix is PAPER-ONLY, mirroring Kalshi #163/#180:
//  - generic mtf (neutral/missing, never opposed): warn-only for the paper
//    lane — a capped paper explore mirror opens so the brain gets closes;
//    the live decision is still blocked and returns exactly as before.
//  - specific/earned guards (opposed mtf, chase, range, h4): paper explore
//    only under starvation (no FX paper opened in 48h) + 1-in-10 hash,
//    same daily cap — the ban keeps getting tested, live untouched.
//  - audit-logged (fx_guard_warn / fx_guard_explore), kill switch
//    FX_GUARD_EXPLORE=off. No live gate, sizing, or order path changes.
import { pool } from '../db';
import { logGuard } from './guard-events';
import { exploreSelected } from './brain-self-teaching';

export const fxGuardExploreOn = () => process.env.FX_GUARD_EXPLORE !== 'off';
export const fxGuardExploreDailyCap = () => {
  const n = Number(process.env.FX_GUARD_EXPLORE_DAILY_CAP ?? 3);
  return Number.isFinite(n) ? Math.max(0, Math.min(20, Math.floor(n))) : 3;
};
export const FX_GUARD_STARVED_MS = 48 * 60 * 60 * 1000;

export type FxGuardClass = 'generic' | 'specific';

/** mtf why: 'opposed' is specific/earned; 'neutral'/'data missing' generic. */
export function classifyMtfWhy(why: string): FxGuardClass {
  return why === 'opposed' ? 'specific' : 'generic';
}

/**
 * MTF entry verdict (Dec 15, 2026). Missing H1/H4 data is not opposition:
 * deduped counterfactuals for missing-only blocks were +0.83R, while neutral
 * was -0.65R and any opposed TF -1.00R. So under strict, missing-only warns
 * and proceeds to the remaining gates; opposed/neutral still hard-block.
 * Kill switch MTF_MISSING_WARN=off restores strict missing-block.
 */
export function mtfEntryVerdict(input: {
  rule: string; direction: string; trends: Array<string | null | undefined>;
}): { action: 'pass' | 'warn' | 'block'; why: 'aligned' | 'opposed' | 'neutral' | 'data missing' } {
  const rule = String(input.rule || 'strict').toLowerCase();
  if (rule === 'off') return { action: 'pass', why: 'aligned' };
  const want = String(input.direction || '').toUpperCase() === 'BUY' ? 'BULLISH' : 'BEARISH';
  const opp = want === 'BULLISH' ? 'BEARISH' : 'BULLISH';
  if (input.trends.some(t => t === opp)) return { action: 'block', why: 'opposed' };
  if (rule === 'no_conflict') return { action: 'pass', why: 'aligned' };
  if (input.trends.some(t => t === 'NEUTRAL')) return { action: 'block', why: 'neutral' };
  if (input.trends.some(t => !t)) {
    return process.env.MTF_MISSING_WARN === 'off'
      ? { action: 'block', why: 'data missing' }
      : { action: 'warn', why: 'data missing' };
  }
  return { action: 'pass', why: 'aligned' };
}

/**
 * H4 bias expiry (Dec 23, 2026 scan). refreshH4Bias keeps the previous
 * cached value forever on fetch failure and mtfStack read it with no age
 * check, so a stale H4 could block (or falsely align) entries indefinitely.
 * A cached H4 older than 2h is expired -> treated as missing data, which
 * under strict warns and proceeds (missing-only +0.83R deduped; neutral
 * -0.65R and opposed -1.00R still hard-block — unchanged).
 * Kill switch H4_BIAS_EXPIRY=off restores never-expire behavior.
 */
export const H4_BIAS_MAX_AGE_MS = 2 * 60 * 60 * 1000;
export function h4BiasExpired(cachedAtMs: number | null | undefined, nowMs: number): boolean {
  if (process.env.H4_BIAS_EXPIRY === 'off') return false;
  if (!cachedAtMs || !Number.isFinite(cachedAtMs)) return true;
  return nowMs - cachedAtMs > H4_BIAS_MAX_AGE_MS;
}

/** Pure explore decision. Generic = warn-only paper (cap still applies
 *  downstream); specific = starved + hash pick only. */
export function fxGuardExploreDecision(input: {
  cls: FxGuardClass; starved: boolean; hashPicked: boolean;
}): { explore: boolean; reason: string } {
  if (!fxGuardExploreOn()) return { explore: false, reason: 'kill_switch' };
  if (input.cls === 'generic') return { explore: true, reason: 'generic_warn_paper' };
  if (input.starved && input.hashPicked) return { explore: true, reason: 'starved_explore_paper' };
  return { explore: false, reason: input.starved ? 'hash_not_picked' : 'not_starved' };
}

export function validPaperPlan(dir: string, entry: number, sl: number, tp: number): boolean {
  if (dir !== 'BUY' && dir !== 'SELL') return false;
  if (!(entry > 0) || !(sl > 0) || !(tp > 0)) return false;
  return dir === 'BUY' ? sl < entry && tp > entry : sl > entry && tp < entry;
}

/**
 * Maybe open a capped PAPER explore mirror for a guard-blocked candidate.
 * Fire-and-forget safe: never throws into the live path, never places a
 * live order. Returns true only when a paper row was inserted.
 */
export async function maybeFxGuardPaperExplore(input: {
  userId: number; guard: string; cls: FxGuardClass; symbol: string;
  direction?: unknown; entryPrice?: unknown; stopLoss?: unknown;
  takeProfit?: unknown; confidence?: unknown; strategy?: string;
}): Promise<boolean> {
  try {
    if (!fxGuardExploreOn()) return false;
    const dir = String(input.direction ?? '').toUpperCase();
    const entry = Number(input.entryPrice), sl = Number(input.stopLoss), tp = Number(input.takeProfit);
    if (!validPaperPlan(dir, entry, sl, tp)) return false;

    if (input.cls === 'generic') {
      logGuard(input.userId, 'fx_guard_warn', input.symbol,
        `${dir} ${input.symbol} generic ${input.guard} — warn-only for paper lane, live still blocked`);
    }

    const { rows } = await pool.query(
      `SELECT
         count(*) FILTER (WHERE source LIKE 'fx_guard_explore%' AND opened_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')::int AS explores_today,
         count(*) FILTER (WHERE pair = $2 AND status = 'open')::int AS open_symbol,
         max(opened_at) AS last_opened
       FROM fx_paper_trades WHERE user_id = $1`,
      [input.userId, input.symbol],
    );
    const exploresToday = Number(rows[0]?.explores_today ?? 0);
    if (exploresToday >= fxGuardExploreDailyCap()) return false;
    if (Number(rows[0]?.open_symbol ?? 0) > 0) return false;
    const lastOpened = rows[0]?.last_opened ? new Date(rows[0].last_opened).getTime() : null;
    const starved = lastOpened == null || Date.now() - lastOpened > FX_GUARD_STARVED_MS;
    const hashPicked = exploreSelected({
      userId: input.userId, lane: 'fx_guard', strategy: input.guard,
      ticker: input.symbol, direction: dir,
    });
    const decision = fxGuardExploreDecision({ cls: input.cls, starved, hashPicked });
    if (!decision.explore) return false;

    const conf = Number(input.confidence);
    const ins = await pool.query(
      `INSERT INTO fx_paper_trades (user_id, pair, direction, entry_price, stop_loss, take_profit, lot_size, confidence, source, status, opened_at)
       VALUES ($1,$2,$3,$4,$5,$6,0.01,$7,$8,'open',now()) RETURNING id`,
      [input.userId, input.symbol, dir, entry, sl, tp,
       Number.isFinite(conf) ? Math.round(conf) : null,
       `fx_guard_explore:${input.guard}`.slice(0, 60)],
    );
    if (ins.rows[0]?.id != null) {
      try {
        const { stampWinMind } = await import('./win-mind');
        stampWinMind({
          lane: 'fx', userId: input.userId, tradeRef: `fxpaper:${ins.rows[0].id}`,
          strategy: input.strategy || `fx_guard_explore:${input.guard}`,
          confluence: 1, confluenceLegs: { signal: true, explore: true },
          expectancyBucket: `paper|explore|${input.guard}`,
        });
      } catch { /* grade never blocks explore */ }
    }
    logGuard(input.userId, 'fx_guard_explore', input.symbol,
      `${dir} ${input.symbol} paper explore mirror (${decision.reason}, guard ${input.guard}) — live decision unchanged`,
      { guard: input.guard, cls: input.cls, reason: decision.reason, starved });
    return true;
  } catch {
    return false; // explore mirror never blocks or fails the live path
  }
}
