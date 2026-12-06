// ─────────────────────────────────────────────────────────────────────────────
// WIN-SIDE BRAIN — ALL-LANES EXTENSION (2026-12-06, Chris's direction:
// "I need the winning trading and shadow added successfully to make sure
// it's added and working on all engines successfully").
//
// PR #130 built the Win-Side Brain for the Kalshi perp lane only
// (win-side-brain.ts). This module carries the SAME machinery to the
// three remaining shadow lanes — Sol, crypto, FX — in the spec's lane
// order (Kalshi perps → Sol → crypto → FX). The pure math (excursion
// folding, recipe grading R0–R4, the promotion bar, setup grading, the
// grade-proof honesty check) is imported from win-side-brain.ts
// unchanged; what lives here is the per-lane adaptation:
//
//  • BUCKETS — each lane's FAVOR dimensions are derived from the
//    context that lane actually records (Sol: session/liquidity/
//    momentum/buy-ratio/age/dex; crypto: side/volatility/HTF/hour/
//    liquidity/buy-share/age; FX: session/side — the brain_shadow
//    record carries nothing richer, and this build does not pretend
//    otherwise). The bar is the shared one (n ≥ 30, avg R ≥ +0.25,
//    WR ≥ 45%). NO dimension is ever the token/ticker/pair itself —
//    buckets key on strategy + durable conditions only (Chris's rule).
//
//  • FACTS — each lane's closed shadow rows are normalized into the
//    shared RecipeTradeFacts shape (direction normalized to
//    long/short, R derived the lane's own way: crypto books r_multiple
//    directly; Sol's record carries net % and the stop %, so R is
//    net ÷ stop; FX books r_multiple against its recorded stop, and
//    its stop % is re-derived from entry/stop). Rows a lane cannot
//    reconstruct honestly (no recorded path) are excluded from recipe
//    grading by the loaders — never fabricated.
//
//  • DEFAULTS — recipe defaults (Chris's tap) are stored per lane in
//    the same runtime-state scope as the Kalshi defaults, under a
//    lane-scoped key, so a tap on one lane can never leak into
//    another lane's same-named strategy.
//
// Kill switches are the shared ones: WIN_SIDE_BRAIN=off (master),
// WIN_SIDE_RECIPES=off, WIN_SIDE_GRADING=off. Zero AI calls — this
// module imports no AI service and no lane engine.
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';
import { getRuntimeStateStrict, saveRuntimeState } from './runtime-state';
import {
  winSideBrainOn, winSideRecipesOn, winSideGradingOn, parsePathR,
  gradeStrategyRecipes, summarizeGradeProof,
  FAVOR_MIN_N, FAVOR_MIN_AVG_R, FAVOR_MIN_WIN_RATE,
  type RecipeId, type RecipeTradeFacts, type StrategyRecipeReport,
  type FavorBucket, type GradeProof, type WinSidePanelReport, type WinSideLoopSection,
} from './win-side-brain';

export type WinSideLane = 'sol' | 'crypto' | 'fx';
export const WIN_SIDE_LANES: WinSideLane[] = ['sol', 'crypto', 'fx'];
export const isWinSideLane = (v: unknown): v is WinSideLane =>
  v === 'sol' || v === 'crypto' || v === 'fx';

// ── per-lane FAVOR bucket dimensions ───────────────────────────────────────
// Every function returns durable-condition dimensions only. There is
// deliberately no symbol/mint/underlying/pair dimension anywhere below.

export function solWinSideBucketsOf(c: {
  session?: string | null; hour_utc?: number | null; liquidity_usd?: number | null;
  price_change_1h?: number | null; buy_ratio_1h?: number | null; token_age_hours?: number | null;
  dex?: string | null;
}): Record<string, string> {
  const b: Record<string, string> = {};
  if (c.session) b.session = c.session;
  if (c.hour_utc != null) { const s = Math.floor(c.hour_utc / 4) * 4; b.hourUtc = `${String(s).padStart(2, '0')}-${String(s + 4).padStart(2, '0')}UTC`; }
  if (c.liquidity_usd != null && c.liquidity_usd > 0) b.liquidity = c.liquidity_usd < 25_000 ? '<25k' : c.liquidity_usd < 100_000 ? '25-100k' : c.liquidity_usd < 1_000_000 ? '100k-1M' : '1M+';
  if (c.price_change_1h != null) b.momentum1h = c.price_change_1h < -10 ? 'down10%+' : c.price_change_1h < 0 ? 'down0-10%' : c.price_change_1h < 40 ? 'up0-40%' : 'up40%+';
  if (c.buy_ratio_1h != null) b.buyRatio = c.buy_ratio_1h < 0.45 ? 'sellers<45%' : c.buy_ratio_1h < 0.55 ? 'balanced' : c.buy_ratio_1h < 0.65 ? 'buyers55-65%' : 'buyers65%+';
  if (c.token_age_hours != null) b.age = c.token_age_hours < 24 ? '<24h' : c.token_age_hours < 168 ? '1-7d' : '7d+';
  if (c.dex) b.dex = c.dex;
  return b;
}

export function cryptoWinSideBucketsOf(c: {
  direction?: string | null; atr_pct?: number | null; htf_aligned?: boolean | null;
  hour_utc?: number | null; liquidity_usd?: number | null; buy_share_h1?: number | null;
  token_age_hours?: number | null;
}): Record<string, string> {
  const b: Record<string, string> = {};
  if (c.direction) b.side = c.direction === 'long' ? 'long' : 'short';
  if (c.atr_pct != null) b.volatility = c.atr_pct < 0.5 ? 'atr<0.5%' : c.atr_pct < 1 ? 'atr0.5-1%' : c.atr_pct < 2 ? 'atr1-2%' : 'atr2%+';
  if (c.htf_aligned != null) b.htf = c.htf_aligned ? 'aligned' : 'against';
  if (c.hour_utc != null) { const s = Math.floor(c.hour_utc / 4) * 4; b.hourUtc = `${String(s).padStart(2, '0')}-${String(s + 4).padStart(2, '0')}UTC`; }
  if (c.liquidity_usd != null && c.liquidity_usd > 0) b.liquidity = c.liquidity_usd < 100_000 ? '<100k' : c.liquidity_usd < 1_000_000 ? '100k-1M' : c.liquidity_usd < 10_000_000 ? '1M-10M' : '10M+';
  if (c.buy_share_h1 != null) b.buyShare = c.buy_share_h1 < 0.45 ? 'sellers<45%' : c.buy_share_h1 < 0.55 ? 'balanced' : c.buy_share_h1 < 0.65 ? 'buyers55-65%' : 'buyers65%+';
  if (c.token_age_hours != null) b.age = c.token_age_hours < 72 ? '<3d' : c.token_age_hours < 720 ? '3-30d' : '30d+';
  return b;
}

export function fxWinSideBucketsOf(c: {
  session?: string | null; direction?: string | null;
}): Record<string, string> {
  const b: Record<string, string> = {};
  if (c.session) b.session = c.session;
  if (c.direction) b.side = c.direction === 'BUY' ? 'long' : 'short';
  return b;
}

// ── FAVOR aggregation (shared bar, per-lane bucket maps) ───────────────────
export interface LaneFavorRow { strategy: string; rMultiple: number | null; buckets: Record<string, string> }

/** Aggregate closed-trade rows into per-bucket R stats + FAVOR flags,
 *  using the SAME bar as the Kalshi lane (win-side-brain.ts constants). */
export function aggregateLaneFavorBuckets(rows: LaneFavorRow[]): FavorBucket[] {
  const g = new Map<string, number[]>();
  for (const r of rows) {
    if (r.rMultiple == null || !Number.isFinite(r.rMultiple)) continue;
    for (const [dim, bucket] of Object.entries(r.buckets)) {
      const k = `${r.strategy}|${dim}|${bucket}`;
      (g.get(k) ?? g.set(k, []).get(k)!).push(r.rMultiple);
    }
  }
  return Array.from(g.entries()).map(([k, v]) => {
    const [strategy, dim, bucket] = k.split('|');
    const avgR = v.reduce((a, b) => a + b, 0) / v.length;
    const winRate = v.filter((x) => x > 0).length / v.length;
    return {
      strategy, dim, bucket, n: v.length, avgR, winRate,
      favor: v.length >= FAVOR_MIN_N && avgR >= FAVOR_MIN_AVG_R && winRate >= FAVOR_MIN_WIN_RATE,
    };
  }).sort((a, b) => b.avgR - a.avgR || b.n - a.n);
}

// ── recipe-fact normalizers (pure) ─────────────────────────────────────────
const numOrNull = (v: any): number | null => (v == null ? null : (Number.isFinite(Number(v)) ? Number(v) : null));

/** crypto_shadow_trades row → facts. Direction: 'long' vs everything
 *  else (the lane books shorts as 'hypothetical_short'). */
export function cryptoRecipeFacts(r: any): RecipeTradeFacts & { strategy: string } {
  return {
    strategy: String(r.strategy),
    direction: r.direction === 'long' ? 'long' : 'short',
    entryPrice: Number(r.entry_price),
    takeProfit: Number(r.take_profit),
    slPct: Number(r.sl_pct),
    rMultiple: numOrNull(r.r_multiple),
    exitReason: r.exit_reason == null ? null : String(r.exit_reason),
    peakGainPct: numOrNull(r.peak_gain_pct),
    peakGainAtMin: numOrNull(r.peak_gain_at_min),
    peakLossPct: numOrNull(r.peak_loss_pct),
    pathR: parsePathR(r.path_r),
  };
}

/** sol_shadow_context closed row → facts. Sol is long-only spot: the
 *  target price is re-derived from the recorded target %, and R is the
 *  booked net % against the trade's own stop % — the same convention
 *  the lane's trail-brain learning already uses. */
export function solRecipeFacts(r: any): (RecipeTradeFacts & { strategy: string }) | null {
  const entry = Number(r.entry_price), slPct = Number(r.sl_pct), net = numOrNull(r.net_pct);
  if (!(entry > 0) || !(slPct > 0) || net == null) return null;
  const targetPct = Number(r.target_pct);
  const reason = r.exit_reason == null ? null : String(r.exit_reason);
  return {
    strategy: String(r.strategy_id),
    direction: 'long',
    entryPrice: entry,
    takeProfit: Number.isFinite(targetPct) ? entry * (1 + targetPct / 100) : entry,
    slPct,
    rMultiple: net / slPct,
    exitReason: reason === 'tp' ? 'target' : reason === 'sl' ? 'stop' : reason,
    peakGainPct: numOrNull(r.peak_gain_pct),
    peakGainAtMin: numOrNull(r.peak_gain_at_min),
    peakLossPct: numOrNull(r.peak_loss_pct),
    pathR: parsePathR(r.path_r),
  };
}

/** brain_shadow_trades resolved row → facts. FX books r_multiple
 *  directly (+target R on a win, −1 on a loss); the stop % is
 *  re-derived from the recorded entry/stop. Status maps to the
 *  recipe vocabulary: win → 'target', loss → 'stop'. */
export function fxRecipeFacts(r: any): (RecipeTradeFacts & { strategy: string }) | null {
  const entry = Number(r.entry), stop = Number(r.stop_loss);
  if (!(entry > 0) || !(stop > 0) || stop === entry) return null;
  const status = String(r.status);
  return {
    strategy: String(r.source || 'fx_shadow'),
    direction: r.direction === 'BUY' ? 'long' : 'short',
    entryPrice: entry,
    takeProfit: Number(r.take_profit),
    slPct: Math.abs(entry - stop) / entry * 100,
    rMultiple: numOrNull(r.r_multiple),
    exitReason: status === 'win' ? 'target' : status === 'loss' ? 'stop' : status,
    peakGainPct: numOrNull(r.peak_gain_pct),
    peakGainAtMin: numOrNull(r.peak_gain_at_min),
    peakLossPct: numOrNull(r.peak_loss_pct),
    pathR: parsePathR(r.path_r),
  };
}

// ── DB loaders ─────────────────────────────────────────────────────────────
async function loadLaneRecipeTrades(lane: WinSideLane, userId: number, days: number, cap = 2000): Promise<Map<string, Array<RecipeTradeFacts & { strategy: string }>>> {
  const byStrategy = new Map<string, Array<RecipeTradeFacts & { strategy: string }>>();
  const push = (t: (RecipeTradeFacts & { strategy: string }) | null) => {
    if (!t) return;
    (byStrategy.get(t.strategy) ?? byStrategy.set(t.strategy, []).get(t.strategy)!).push(t);
  };
  if (lane === 'crypto') {
    const { rows } = await pool.query(
      `SELECT strategy, direction, entry_price, take_profit, sl_pct, r_multiple, exit_reason,
              peak_gain_pct, peak_gain_at_min, peak_loss_pct, path_r
         FROM crypto_shadow_trades
        WHERE user_id=$1 AND status='closed' AND r_multiple IS NOT NULL AND path_r IS NOT NULL
          AND closed_at >= now() - ($2::int * interval '1 day')
        ORDER BY closed_at ASC LIMIT $3`,
      [userId, days, cap]).catch(() => ({ rows: [] as any[] }));
    rows.forEach((r: any) => push(cryptoRecipeFacts(r)));
  } else if (lane === 'sol') {
    const { rows } = await pool.query(
      `SELECT strategy_id, entry_price, target_pct, sl_pct, net_pct, exit_reason,
              peak_gain_pct, peak_gain_at_min, peak_loss_pct, path_r
         FROM sol_shadow_context
        WHERE user_id=$1 AND closed_at IS NOT NULL AND net_pct IS NOT NULL AND path_r IS NOT NULL
          AND closed_at >= now() - ($2::int * interval '1 day')
        ORDER BY closed_at ASC LIMIT $3`,
      [userId, days, cap]).catch(() => ({ rows: [] as any[] }));
    rows.forEach((r: any) => push(solRecipeFacts(r)));
  } else {
    const { rows } = await pool.query(
      `SELECT source, direction, entry, stop_loss, take_profit, r_multiple, status,
              peak_gain_pct, peak_gain_at_min, peak_loss_pct, path_r
         FROM brain_shadow_trades
        WHERE user_id=$1 AND status IN ('win','loss') AND r_multiple IS NOT NULL AND path_r IS NOT NULL
          AND resolved_at >= now() - ($2::int * interval '1 day')
        ORDER BY resolved_at ASC LIMIT $3`,
      [userId, days, cap]).catch(() => ({ rows: [] as any[] }));
    rows.forEach((r: any) => push(fxRecipeFacts(r)));
  }
  return byStrategy;
}

export async function computeLaneRecipeReports(lane: WinSideLane, userId: number, days = 60): Promise<StrategyRecipeReport[]> {
  if (!winSideBrainOn()) return [];
  const byStrategy = await loadLaneRecipeTrades(lane, userId, days);
  return Array.from(byStrategy.entries())
    .map(([strategy, trades]) => gradeStrategyRecipes(strategy, trades))
    .sort((a, b) => b.shared - a.shared || a.strategy.localeCompare(b.strategy));
}

async function loadLaneFavorRows(lane: WinSideLane, userId: number, sinceMs: number | null, untilMs: number | null): Promise<LaneFavorRow[]> {
  const since = sinceMs ? new Date(sinceMs).toISOString() : null;
  const until = untilMs ? new Date(untilMs).toISOString() : null;
  if (lane === 'crypto') {
    const { rows } = await pool.query(
      `SELECT c.strategy, t.r_multiple, c.direction, c.atr_pct, c.htf_aligned, c.hour_utc,
              c.liquidity_usd, c.buy_share_h1, c.token_age_hours
         FROM crypto_shadow_context c JOIN crypto_shadow_trades t ON t.id = c.trade_id
        WHERE c.user_id=$1 AND c.closed_at IS NOT NULL AND t.r_multiple IS NOT NULL
          AND ($2::timestamptz IS NULL OR c.closed_at >= $2)
          AND ($3::timestamptz IS NULL OR c.closed_at < $3)`,
      [userId, since, until]).catch(() => ({ rows: [] as any[] }));
    return rows.map((r: any): LaneFavorRow => ({
      strategy: String(r.strategy),
      rMultiple: numOrNull(r.r_multiple),
      buckets: cryptoWinSideBucketsOf(r),
    }));
  }
  if (lane === 'sol') {
    const { rows } = await pool.query(
      `SELECT strategy_id, net_pct, sl_pct, session, hour_utc, liquidity_usd,
              price_change_1h, buy_ratio_1h, token_age_hours, dex
         FROM sol_shadow_context
        WHERE user_id=$1 AND closed_at IS NOT NULL AND net_pct IS NOT NULL AND sl_pct IS NOT NULL AND sl_pct > 0
          AND ($2::timestamptz IS NULL OR closed_at >= $2)
          AND ($3::timestamptz IS NULL OR closed_at < $3)`,
      [userId, since, until]).catch(() => ({ rows: [] as any[] }));
    return rows.map((r: any): LaneFavorRow => ({
      strategy: String(r.strategy_id),
      rMultiple: Number(r.sl_pct) > 0 ? Number(r.net_pct) / Number(r.sl_pct) : null,
      buckets: solWinSideBucketsOf(r),
    }));
  }
  const { rows } = await pool.query(
    `SELECT source, session, direction, r_multiple
       FROM brain_shadow_trades
      WHERE user_id=$1 AND status IN ('win','loss') AND r_multiple IS NOT NULL
        AND ($2::timestamptz IS NULL OR resolved_at >= $2)
        AND ($3::timestamptz IS NULL OR resolved_at < $3)`,
    [userId, since, until]).catch(() => ({ rows: [] as any[] }));
  return rows.map((r: any): LaneFavorRow => ({
    strategy: String(r.source || 'fx_shadow'),
    rMultiple: numOrNull(r.r_multiple),
    buckets: fxWinSideBucketsOf(r),
  }));
}

// 15-minute cache, the same cadence as the Kalshi lane's favor map.
const _favorCache = new Map<string, { at: number; buckets: FavorBucket[] }>();
export async function computeLaneFavorBuckets(lane: WinSideLane, userId: number, days = 60): Promise<FavorBucket[]> {
  if (!winSideBrainOn()) return [];
  const key = `${lane}|${userId}|${days}`;
  const hit = _favorCache.get(key);
  if (hit && Date.now() - hit.at < 15 * 60_000) return hit.buckets;
  const rows = await loadLaneFavorRows(lane, userId, Date.now() - days * 86_400_000, null);
  const buckets = aggregateLaneFavorBuckets(rows);
  _favorCache.set(key, { at: Date.now(), buckets });
  return buckets;
}

// ── grade proof per lane ───────────────────────────────────────────────────
export async function computeLaneGradeProof(lane: WinSideLane, userId: number, days = 60): Promise<GradeProof> {
  const empty: GradeProof = { a: { n: 0, avgR: null }, b: { n: 0, avgR: null }, c: { n: 0, avgR: null }, working: null };
  if (!winSideBrainOn()) return empty;
  let rows: any[] = [];
  if (lane === 'crypto') {
    ({ rows } = await pool.query(
      `SELECT c.setup_grade AS grade, t.r_multiple
         FROM crypto_shadow_context c JOIN crypto_shadow_trades t ON t.id = c.trade_id
        WHERE c.user_id=$1 AND c.closed_at IS NOT NULL AND c.setup_grade IS NOT NULL AND t.r_multiple IS NOT NULL
          AND c.closed_at >= now() - ($2::int * interval '1 day') LIMIT 2000`,
      [userId, days]).catch(() => ({ rows: [] as any[] })));
    return summarizeGradeProof(rows.map((r: any) => ({ grade: r.grade, rMultiple: numOrNull(r.r_multiple) })));
  }
  if (lane === 'sol') {
    ({ rows } = await pool.query(
      `SELECT setup_grade AS grade, net_pct, sl_pct FROM sol_shadow_context
        WHERE user_id=$1 AND closed_at IS NOT NULL AND setup_grade IS NOT NULL
          AND net_pct IS NOT NULL AND sl_pct IS NOT NULL AND sl_pct > 0
          AND closed_at >= now() - ($2::int * interval '1 day') LIMIT 2000`,
      [userId, days]).catch(() => ({ rows: [] as any[] })));
    return summarizeGradeProof(rows.map((r: any) => ({
      grade: r.grade,
      rMultiple: Number(r.sl_pct) > 0 ? Number(r.net_pct) / Number(r.sl_pct) : null,
    })));
  }
  ({ rows } = await pool.query(
    `SELECT setup_grade AS grade, r_multiple FROM brain_shadow_trades
      WHERE user_id=$1 AND status IN ('win','loss') AND setup_grade IS NOT NULL AND r_multiple IS NOT NULL
        AND resolved_at >= now() - ($2::int * interval '1 day') LIMIT 2000`,
    [userId, days]).catch(() => ({ rows: [] as any[] })));
  return summarizeGradeProof(rows.map((r: any) => ({ grade: r.grade, rMultiple: numOrNull(r.r_multiple) })));
}

// ── lane-scoped recipe defaults (Chris's tap) ──────────────────────────────
const DEFAULTS_SCOPE = 'win_side_brain';
const laneDefaultsKey = (lane: WinSideLane, userId: number) => `recipe_defaults:${lane}:${userId}`;

export async function getLaneRecipeDefaults(lane: WinSideLane, userId: number): Promise<Partial<Record<string, RecipeId>>> {
  try {
    const v = await getRuntimeStateStrict(DEFAULTS_SCOPE, laneDefaultsKey(lane, userId));
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const out: Partial<Record<string, RecipeId>> = {};
      for (const [k, val] of Object.entries(v as Record<string, any>)) {
        if (['R0', 'R1', 'R2', 'R3', 'R4'].includes(val as string) && val !== 'R0') out[k] = val as RecipeId;
      }
      return out;
    }
  } catch { /* unreadable store → no defaults; the lane runs as traded */ }
  return {};
}

export async function setLaneRecipeDefault(lane: WinSideLane, userId: number, strategy: string, recipe: RecipeId): Promise<Partial<Record<string, RecipeId>>> {
  const cur = await getLaneRecipeDefaults(lane, userId);
  if (recipe === 'R0') delete cur[strategy];
  else cur[strategy] = recipe;
  saveRuntimeState(DEFAULTS_SCOPE, laneDefaultsKey(lane, userId), cur);
  return cur;
}

// ── panel report per lane ──────────────────────────────────────────────────
export interface LaneWinSidePanelReport extends WinSidePanelReport { lane: WinSideLane }

export async function getLaneWinSidePanelReport(lane: WinSideLane, userId: number): Promise<LaneWinSidePanelReport> {
  const base: LaneWinSidePanelReport = {
    lane,
    enabled: winSideBrainOn(), recipesEnabled: winSideRecipesOn(), gradingEnabled: false,
    strategies: [], favorBuckets: [], favorCount: 0,
    gradeProof: { a: { n: 0, avgR: null }, b: { n: 0, avgR: null }, c: { n: 0, avgR: null }, working: null },
    proposals: [], defaults: {},
  };
  // On these lanes the grade is recorded on shadow entries; grade-
  // scaled sizing applies only where a lane's live path already
  // consults it (the Kalshi perp live lane) — the new lanes' live
  // sizing is untouched by this build.
  base.gradingEnabled = winSideGradingOn();
  if (!base.enabled) return base;
  const [strategies, buckets, gradeProof, defaults] = await Promise.all([
    computeLaneRecipeReports(lane, userId).catch(() => [] as StrategyRecipeReport[]),
    computeLaneFavorBuckets(lane, userId).catch(() => [] as FavorBucket[]),
    computeLaneGradeProof(lane, userId).catch(() => base.gradeProof),
    getLaneRecipeDefaults(lane, userId).catch(() => ({}) as Partial<Record<string, RecipeId>>),
  ]);
  const favorBuckets = buckets.filter((b) => b.favor);
  const proposals: LaneWinSidePanelReport['proposals'] = [];
  if (base.recipesEnabled) {
    for (const rep of strategies) {
      for (const s of rep.standings) {
        if (s.clearsBar && defaults[rep.strategy] !== s.recipe) {
          proposals.push({ strategy: rep.strategy, recipe: s.recipe, deltaR: s.deltaR, n: s.n });
        }
      }
    }
  }
  return { ...base, strategies, favorBuckets, favorCount: favorBuckets.length, gradeProof, proposals, defaults };
}

export async function getAllLaneWinSideReports(userId: number): Promise<Record<WinSideLane, LaneWinSidePanelReport>> {
  const [sol, crypto, fx] = await Promise.all([
    getLaneWinSidePanelReport('sol', userId),
    getLaneWinSidePanelReport('crypto', userId),
    getLaneWinSidePanelReport('fx', userId),
  ]);
  return { sol, crypto, fx };
}

// ── improvement-loop win-side section per lane ─────────────────────────────
const favorKey = (b: FavorBucket) => `${b.strategy}|${b.dim}|${b.bucket}`;

export async function buildLaneWinSideLoopSection(lane: WinSideLane, userId: number, curStartMs: number, priorStartMs: number): Promise<WinSideLoopSection> {
  const empty: WinSideLoopSection = {
    recipeLeaders: [], newFavor: [], droppedFavor: [],
    gradeProof: { a: { n: 0, avgR: null }, b: { n: 0, avgR: null }, c: { n: 0, avgR: null }, working: null },
    proposals: 0,
  };
  if (!winSideBrainOn()) return empty;
  try {
    const [reports, curRows, priorRows, gradeProof, defaults] = await Promise.all([
      computeLaneRecipeReports(lane, userId).catch(() => [] as StrategyRecipeReport[]),
      loadLaneFavorRows(lane, userId, curStartMs, null),
      loadLaneFavorRows(lane, userId, priorStartMs, curStartMs),
      computeLaneGradeProof(lane, userId).catch(() => empty.gradeProof),
      getLaneRecipeDefaults(lane, userId).catch(() => ({}) as Partial<Record<string, RecipeId>>),
    ]);
    const curFavor = new Set(aggregateLaneFavorBuckets(curRows).filter((b) => b.favor).map(favorKey));
    const priorFavor = new Set(aggregateLaneFavorBuckets(priorRows).filter((b) => b.favor).map(favorKey));
    let proposals = 0;
    if (winSideRecipesOn()) {
      for (const rep of reports) {
        for (const s of rep.standings) if (s.clearsBar && defaults[rep.strategy] !== s.recipe) proposals++;
      }
    }
    return {
      recipeLeaders: reports
        .filter((r) => r.leader != null)
        .map((r) => ({ strategy: r.strategy, leader: r.leader!, deltaR: r.leaderDeltaR, shared: r.shared })),
      newFavor: Array.from(curFavor).filter((k) => !priorFavor.has(k)),
      droppedFavor: Array.from(priorFavor).filter((k) => !curFavor.has(k)),
      gradeProof,
      proposals,
    };
  } catch {
    return empty;
  }
}
