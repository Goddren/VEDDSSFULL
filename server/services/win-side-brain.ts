// ─────────────────────────────────────────────────────────────────────────────
// WIN-SIDE BRAIN (2026-12-01, Chris's direction Nov 21: "~30% win rate is
// not good enough — the brain must improve risk-reward and create better
// opportunities, not just block trades into fewer trades").
//
// Every learning system the brain had before this build was defensive:
// the improvement loop throttles degraders, bucket stats build avoid
// lists, promotions out of shadow are mostly blocks. The record proved
// the brain can learn what NOT to do and had no proven way to win. This
// module is the offensive half, for the Kalshi stock-perp lane first
// (Chris's lane order: Kalshi perps → Sol → crypto → FX):
//
//  • EXCURSION — the shadow resolver's candle walk now records the full
//    path of every shadow trade (peak_loss_pct, when each peak printed,
//    and R-multiple checkpoints at 15m/30m/1h/2h/4h/close) next to the
//    peak_gain_pct the lane already kept. Helpers live here; the walk
//    itself stays in kalshi-stock-shadow.ts. No new market-data calls.
//
//  • RECIPE RACING — five exit-management recipes (R0 control = exactly
//    as traded) are graded counterfactually over the SAME closed
//    signals from the recorded path. Deterministic math on recorded
//    data — ZERO AI calls, so the $2/day pool is untouched. A recipe
//    that clears the promotion bar becomes a proposal on the panel;
//    only Chris's tap makes it a strategy's default. Defaults act
//    mechanically in the shadow lane: R1/R2 arm a breakeven trail in
//    the resolver, R3 widens new entries' stops ×1.5, R4 adds the 2h
//    time stop. (R2's bank-half cannot be booked by the one-row shadow
//    model, so in shadow R2 runs as its trail half — the panel says so;
//    its graded number still counts the banked half, labeled as such.)
//
//  • FAVOR BUCKETS — the mirror of the avoid machinery with the
//    opposite sign and a harder bar: a setup bucket (strategy × one
//    durable context dimension — never the ticker) earns FAVOR at
//    n ≥ 30 AND avg R ≥ +0.25 AND win rate ≥ 45%. Status re-validates
//    on the improvement loop's 14-day rhythm; a bucket that falls
//    under the bar drops back to neutral. FAVOR never passes a gate —
//    it feeds grading only.
//
//  • SETUP GRADING — every shadow entry is stamped A / B / C from
//    three legs (FAVOR match, AI judge approve, watch-plan trigger).
//    A = the FAVOR leg plus every active leg true; B = at least one
//    leg true; C = none. On the LIVE lane (WIN_SIDE_GRADING on), the
//    grade scales the size the lane's own systems already computed —
//    A full, B half, C no live entry — and can never raise size above
//    the lane's configured risk. With grading off, live sizing is the
//    pre-build sizing exactly; grades are still recorded when the
//    master switch is on.
//
// HONEST GRADING NOTE: recipes are graded at checkpoint granularity —
// the recorded path is five checkpoints plus the two peaks, not a tick
// tape. Intra-checkpoint ordering is unknowable from the record, so
// each recipe's rule below states exactly what it assumes. R0 is not
// an approximation: it IS the trade's booked r_multiple, and the check
// suite pins that identity — if the control ever drifted from reality,
// every ΔR on the panel would be fiction.
//
// Kill switches: WIN_SIDE_BRAIN=off (master — no excursion writes, no
// grading stamps, no defaults act, panel section reports disabled),
// WIN_SIDE_RECIPES=off (no recipe standings/proposals, defaults inert),
// WIN_SIDE_GRADING=off (grades still recorded; live sizing flat).
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';
import { getRuntimeStateStrict, saveRuntimeState } from './runtime-state';

export const winSideBrainOn = (): boolean => process.env.WIN_SIDE_BRAIN !== 'off';
export const winSideRecipesOn = (): boolean => winSideBrainOn() && process.env.WIN_SIDE_RECIPES !== 'off';
export const winSideGradingOn = (): boolean => winSideBrainOn() && process.env.WIN_SIDE_GRADING !== 'off';

// ── excursion record (pure) ────────────────────────────────────────────────
/** Fixed checkpoint marks, minutes after open. The 'close' checkpoint is
 *  stamped by the close path with the trade's final R. */
export const PATH_MARKS_MIN = [15, 30, 60, 120, 240] as const;

/** path_r shape: { "15": r, "30": r, ..., "close": r } — R multiples. */
export type PathR = Record<string, number>;

export interface ExcursionState {
  peakGainPct: number;
  peakLossPct: number;
  peakGainAtMin: number | null;
  peakLossAtMin: number | null;
  pathR: PathR;
}

/** Signed return % of a price vs entry, from the position's side. */
export function signedReturnPct(direction: string, entry: number, price: number): number {
  if (!(entry > 0)) return 0;
  return (direction === 'short' ? entry - price : price - entry) / entry * 100;
}

/** Return % → R multiple against the trade's stop distance. */
export function rFromReturnPct(returnPct: number, slPct: number): number | null {
  if (!(slPct > 0)) return null;
  return returnPct / slPct;
}

export function newExcursionState(seed?: Partial<ExcursionState> | null): ExcursionState {
  return {
    peakGainPct: seed?.peakGainPct ?? 0,
    peakLossPct: seed?.peakLossPct ?? 0,
    peakGainAtMin: seed?.peakGainAtMin ?? null,
    peakLossAtMin: seed?.peakLossAtMin ?? null,
    pathR: seed?.pathR ? { ...seed.pathR } : {},
  };
}

/**
 * Fold one walked candle into the excursion state. gainPct/adversePct
 * are the candle's favorable/adverse extremes (positive magnitudes,
 * the lane's existing convention); closeR is the candle close's R.
 * A checkpoint is stamped by the FIRST candle at or past its mark —
 * the walk re-walks the trade's whole life each resolver pass, so the
 * stamps are deterministic re-derivations, not accumulations.
 */
export function observeExcursionCandle(
  st: ExcursionState,
  obs: { atMin: number; gainPct: number; adversePct: number; closeR: number | null },
): void {
  if (obs.gainPct > st.peakGainPct) { st.peakGainPct = obs.gainPct; st.peakGainAtMin = obs.atMin; }
  if (obs.adversePct > st.peakLossPct) { st.peakLossPct = obs.adversePct; st.peakLossAtMin = obs.atMin; }
  if (obs.closeR != null && Number.isFinite(obs.closeR)) {
    for (const m of PATH_MARKS_MIN) {
      if (obs.atMin >= m && st.pathR[String(m)] == null) st.pathR[String(m)] = obs.closeR;
    }
  }
}

/** The path with its terminal checkpoint set to the booked final R. */
export function withCloseCheckpoint(pathR: PathR | null, finalR: number | null): PathR | null {
  if (pathR == null || finalR == null || !Number.isFinite(finalR)) return pathR;
  return { ...pathR, close: finalR };
}

/** Parse a stored path_r (jsonb arrives as an object; be liberal). */
export function parsePathR(v: any): PathR | null {
  if (v == null) return null;
  let o: any = v;
  if (typeof v === 'string') { try { o = JSON.parse(v); } catch { return null; } }
  if (typeof o !== 'object' || Array.isArray(o)) return null;
  const out: PathR = {};
  for (const [k, val] of Object.entries(o)) {
    const n = Number(val);
    if (Number.isFinite(n)) out[k] = n;
  }
  return Object.keys(out).length ? out : null;
}

/** Ordered [markMin, r] checkpoint pairs (the 'close' key excluded). */
export function orderedCheckpoints(pathR: PathR | null): Array<[number, number]> {
  if (!pathR) return [];
  return PATH_MARKS_MIN
    .filter((m) => pathR[String(m)] != null)
    .map((m) => [m, pathR[String(m)]] as [number, number]);
}

// ── recipe racing (pure) ───────────────────────────────────────────────────
export type RecipeId = 'R0' | 'R1' | 'R2' | 'R3' | 'R4';
export const RECIPE_IDS: RecipeId[] = ['R0', 'R1', 'R2', 'R3', 'R4'];
export const RECIPE_NAMES: Record<RecipeId, string> = {
  R0: 'Control — exactly as traded',
  R1: 'Trail at +1R — stop moves to breakeven',
  R2: 'Bank half at +1R, trail the rest',
  R3: 'Wide stop — 1.5× the distance',
  R4: 'Time stop — out at 2h if under +0.3R',
};

export interface RecipeTradeFacts {
  direction: string;
  entryPrice: number;
  takeProfit: number;
  slPct: number;
  rMultiple: number | null;
  exitReason: string | null;
  peakGainPct: number | null;
  peakGainAtMin: number | null;
  peakLossPct: number | null;
  pathR: PathR | null;
}

/** The target's R (positive): how far the target sits, in stop units. */
export function targetRof(t: RecipeTradeFacts): number | null {
  if (!(t.entryPrice > 0) || !(t.slPct > 0)) return null;
  const r = signedReturnPct(t.direction, t.entryPrice, t.takeProfit) / t.slPct;
  return Number.isFinite(r) && r > 0 ? r : null;
}

/** The trade's peak gain in R (from the recorded % peak). */
export function peakRof(t: RecipeTradeFacts): number | null {
  if (t.peakGainPct == null || !(t.slPct > 0)) return null;
  return t.peakGainPct / t.slPct;
}

/**
 * R1 — trail at +1R. Once armed (a checkpoint at ≥ +1R, or the recorded
 * peak crossing +1R before a checkpoint), the stop sits at breakeven:
 * the first later checkpoint at ≤ 0 exits at 0. A checkpoint at the
 * target exits at the target. Terminal reads: a target exit books the
 * target; anything else under an armed trail books max(0, actual) —
 * the breakeven stop bounds the loss at 0 from the arming moment on.
 */
export function gradeR1(t: RecipeTradeFacts): number | null {
  if (t.rMultiple == null) return null;
  const cps = orderedCheckpoints(t.pathR);
  const peakR = peakRof(t);
  if (!cps.length && peakR == null) return null;
  const targetR = targetRof(t);
  let armed = false;
  for (const [min, r] of cps) {
    if (armed && r <= 0) return 0;
    if (targetR != null && r >= targetR) return targetR;
    if (r >= 1 || (peakR != null && peakR >= 1 && t.peakGainAtMin != null && min >= t.peakGainAtMin)) armed = true;
  }
  if (!armed && peakR != null && peakR >= 1) armed = true;
  if (t.exitReason === 'target' && targetR != null) return targetR;
  if (!armed) return t.rMultiple;
  return Math.max(0, t.rMultiple);
}

/**
 * R2 — bank half at +1R, trail the rest. The banked half is worth
 * +0.5R the moment +1R is reached (checkpoint or recorded peak); the
 * remaining half follows R1 exactly. A trade that never reached +1R
 * grades as traded.
 */
export function gradeR2(t: RecipeTradeFacts): number | null {
  const r1 = gradeR1(t);
  if (r1 == null || t.rMultiple == null) return null;
  const peakR = peakRof(t);
  const reached = orderedCheckpoints(t.pathR).some(([, r]) => r >= 1) || (peakR != null && peakR >= 1);
  if (!reached) return t.rMultiple;
  return 0.5 + 0.5 * r1;
}

/**
 * R3 — wide stop at 1.5×. If the recorded adverse excursion never
 * breached 1.5R, the original stop-out was noise: a target exit still
 * books the target; a stop exit is graded at the last checkpoint
 * before the record ends (the position was still alive there; what
 * happened after the original management closed it is not in the
 * record, and this build does not invent it — with no checkpoint, the
 * original −1R stands). A breach of the wide stop books −1.5R.
 */
export function gradeR3(t: RecipeTradeFacts): number | null {
  if (t.rMultiple == null || t.peakLossPct == null || !(t.slPct > 0)) return null;
  const maeR = t.peakLossPct / t.slPct;
  if (maeR > 1.5) return -1.5;
  if (t.exitReason === 'target') return targetRof(t) ?? t.rMultiple;
  if (t.exitReason === 'stop') {
    const cps = orderedCheckpoints(t.pathR);
    return cps.length ? cps[cps.length - 1][1] : t.rMultiple;
  }
  return t.rMultiple;
}

/** R4 — time stop: at the 2h checkpoint, out if R < +0.3. */
export function gradeR4(t: RecipeTradeFacts): number | null {
  if (t.rMultiple == null) return null;
  const r120 = t.pathR?.['120'];
  if (r120 == null) return null;
  return r120 < 0.3 ? r120 : t.rMultiple;
}

/** Grade one trade under one recipe. R0 is the booked truth, always. */
export function gradeRecipe(t: RecipeTradeFacts, recipe: RecipeId): number | null {
  switch (recipe) {
    case 'R0': return t.rMultiple;
    case 'R1': return gradeR1(t);
    case 'R2': return gradeR2(t);
    case 'R3': return gradeR3(t);
    case 'R4': return gradeR4(t);
  }
}

// Promotion bar (spec): ≥50 shared signals AND ΔavgR ≥ +0.15 AND win
// rate not worse by more than 3 points AND replay drawdown no worse
// than the control's — all computed on the PAIRED subset (trades both
// the recipe and R0 graded), so the comparison is apples to apples.
export const RECIPE_BAR_MIN_SHARED = 50;
export const RECIPE_BAR_MIN_DELTA_R = 0.15;
export const RECIPE_BAR_MAX_WR_DROP = 0.03;

export interface RecipeStanding {
  recipe: RecipeId;
  n: number;
  avgR: number | null;
  winRate: number | null;
  totalR: number;
  maxDrawdownR: number;
  deltaR: number | null;
  deltaWinRate: number | null;
  clearsBar: boolean;
  barReasons: string[];
}

export interface StrategyRecipeReport {
  strategy: string;
  shared: number;
  standings: RecipeStanding[];
  leader: RecipeId | null;
  leaderDeltaR: number | null;
}

function maxDrawdownR(series: number[]): number {
  let cum = 0, peak = 0, dd = 0;
  for (const r of series) { cum += r; if (cum > peak) peak = cum; if (peak - cum > dd) dd = peak - cum; }
  return dd;
}

/** Standings for one strategy's closed trades, in close order. */
export function gradeStrategyRecipes(strategy: string, trades: RecipeTradeFacts[]): StrategyRecipeReport {
  const standings: RecipeStanding[] = RECIPE_IDS.map((recipe) => {
    const pairs: Array<{ control: number; graded: number }> = [];
    for (const t of trades) {
      const g = gradeRecipe(t, recipe);
      const c = gradeRecipe(t, 'R0');
      if (g != null && c != null) pairs.push({ control: c, graded: g });
    }
    const n = pairs.length;
    const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
    const wr = (xs: number[]) => (xs.length ? xs.filter((x) => x > 0).length / xs.length : null);
    const avgR = avg(pairs.map((p) => p.graded));
    const avgC = avg(pairs.map((p) => p.control));
    const winRate = wr(pairs.map((p) => p.graded));
    const wrC = wr(pairs.map((p) => p.control));
    const dd = maxDrawdownR(pairs.map((p) => p.graded));
    const ddC = maxDrawdownR(pairs.map((p) => p.control));
    const deltaR = avgR != null && avgC != null ? avgR - avgC : null;
    const deltaWinRate = winRate != null && wrC != null ? winRate - wrC : null;
    const barReasons: string[] = [];
    if (recipe !== 'R0') {
      if (n < RECIPE_BAR_MIN_SHARED) barReasons.push(`needs ${RECIPE_BAR_MIN_SHARED} shared signals (has ${n})`);
      if (deltaR == null || deltaR < RECIPE_BAR_MIN_DELTA_R) barReasons.push(`needs ΔR ≥ +${RECIPE_BAR_MIN_DELTA_R} (has ${deltaR == null ? '—' : deltaR.toFixed(2)})`);
      if (deltaWinRate == null || deltaWinRate < -RECIPE_BAR_MAX_WR_DROP) barReasons.push('win rate drops more than 3 points vs control');
      if (dd > ddC + 1e-9) barReasons.push('replay drawdown worse than control');
    }
    return {
      recipe, n, avgR, winRate,
      totalR: pairs.reduce((a, p) => a + p.graded, 0),
      maxDrawdownR: dd, deltaR, deltaWinRate,
      clearsBar: recipe !== 'R0' && barReasons.length === 0,
      barReasons,
    };
  });
  const challengers = standings.filter((s) => s.recipe !== 'R0' && s.n > 0 && s.deltaR != null)
    .sort((a, b) => (b.deltaR! - a.deltaR!));
  const shared = standings.find((s) => s.recipe === 'R0')?.n ?? 0;
  return {
    strategy, shared, standings,
    leader: challengers.length ? challengers[0].recipe : null,
    leaderDeltaR: challengers.length ? challengers[0].deltaR : null,
  };
}

// ── FAVOR buckets (pure) ───────────────────────────────────────────────────
// Bucket dimensions mirror the lane's kalshiBucketsOf banding (same
// bands, so the two maps read consistently on the panel) with two
// deliberate differences: NO ticker dimension (Chris's rule — lessons
// key on strategy + durable conditions, never per-token/asset), and a
// judge dimension the lane's stats don't carry. Declared locally on
// purpose: kalshi-perp-brain.ts set the precedent that the lane imports
// these modules, never the reverse.
export function winSideBucketsOf(c: {
  session_et?: string | null; direction?: string | null; atr_pct?: number | null;
  funding_rate_at_entry?: number | null; htf_aligned?: boolean | null; hour_et?: number | null;
  vp_position?: string | null; ai_judge_verdict?: string | null;
}): Record<string, string> {
  const b: Record<string, string> = {};
  if (c.session_et) b.session = c.session_et;
  if (c.direction) b.side = c.direction;
  if (c.atr_pct != null) b.volatility = c.atr_pct < 0.5 ? 'atr<0.5%' : c.atr_pct < 1 ? 'atr0.5-1%' : c.atr_pct < 2 ? 'atr1-2%' : 'atr2%+';
  if (c.funding_rate_at_entry != null) b.funding = c.funding_rate_at_entry < 0 ? 'negative' : c.funding_rate_at_entry > 0 ? 'positive' : 'zero';
  if (c.htf_aligned != null) b.htf = c.htf_aligned ? 'aligned' : 'against';
  if (c.hour_et != null) { const s = Math.floor(c.hour_et / 4) * 4; b.hourEt = `${String(s).padStart(2, '0')}-${String(s + 4).padStart(2, '0')}ET`; }
  if (c.vp_position) b.vp = c.vp_position;
  if (c.ai_judge_verdict) b.judge = c.ai_judge_verdict;
  return b;
}

export const FAVOR_MIN_N = 30;
export const FAVOR_MIN_AVG_R = 0.25;
export const FAVOR_MIN_WIN_RATE = 0.45;

export interface FavorBucket {
  strategy: string;
  dim: string;
  bucket: string;
  n: number;
  avgR: number;
  winRate: number;
  favor: boolean;
}

export interface FavorRow {
  strategy: string;
  rMultiple: number | null;
  session_et?: string | null; direction?: string | null; atr_pct?: number | null;
  funding_rate_at_entry?: number | null; htf_aligned?: boolean | null; hour_et?: number | null;
  vp_position?: string | null; ai_judge_verdict?: string | null;
}

/** Aggregate closed-trade rows into per-bucket R stats + FAVOR flags. */
export function aggregateFavorBuckets(rows: FavorRow[]): FavorBucket[] {
  const g = new Map<string, number[]>();
  for (const r of rows) {
    if (r.rMultiple == null || !Number.isFinite(r.rMultiple)) continue;
    for (const [dim, bucket] of Object.entries(winSideBucketsOf(r))) {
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

/** Does any FAVOR bucket match this candidate's own bucket values? */
export function favorMatchFor(favorBuckets: FavorBucket[], strategy: string, candidate: Record<string, string>): boolean {
  return favorBuckets.some((b) => b.favor && b.strategy === strategy && candidate[b.dim] === b.bucket);
}

// ── setup grading (pure) ───────────────────────────────────────────────────
export type SetupGrade = 'A' | 'B' | 'C';
export interface GradeLegs { favor: boolean; judge: boolean; plan: boolean }

/**
 * Grade a candidate from its three legs. A leg whose layer is switched
 * off in the lane (judge off / plans off) is not counted at all — a
 * candidate is never punished for a layer that doesn't exist. A needs
 * the FAVOR leg AND every active leg true; B is any leg true short of
 * A; C is none. (With all three layers live this is the spec exactly:
 * 3 of 3 → A, 1–2 → B, 0 → C.)
 */
export function gradeSetup(legs: GradeLegs, active: { judge: boolean; plan: boolean }): SetupGrade {
  const enabled: boolean[] = [legs.favor];
  if (active.judge) enabled.push(legs.judge);
  if (active.plan) enabled.push(legs.plan);
  const trueCount = enabled.filter(Boolean).length;
  if (legs.favor && trueCount === enabled.length) return 'A';
  if (trueCount >= 1) return 'B';
  return 'C';
}

/** Live-size multiplier for a grade: A full, B half, C no live size. */
export function gradeSizeMultiplier(grade: SetupGrade | null | undefined): number {
  if (grade === 'A') return 1;
  if (grade === 'B') return 0.5;
  if (grade === 'C') return 0;
  return 1; // ungraded (switch off / pre-build row) → the lane's own sizing, untouched
}

// ── recipe defaults (Chris's tap) ──────────────────────────────────────────
const DEFAULTS_SCOPE = 'win_side_brain';
const defaultsKey = (userId: number) => `recipe_defaults:${userId}`;

export async function getRecipeDefaults(userId: number): Promise<Partial<Record<string, RecipeId>>> {
  try {
    const v = await getRuntimeStateStrict(DEFAULTS_SCOPE, defaultsKey(userId));
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const out: Partial<Record<string, RecipeId>> = {};
      for (const [k, val] of Object.entries(v as Record<string, any>)) {
        if (RECIPE_IDS.includes(val as RecipeId) && val !== 'R0') out[k] = val as RecipeId;
      }
      return out;
    }
  } catch { /* unreadable store → no defaults; the lane runs as traded */ }
  return {};
}

/** Chris's tap: set (or, with R0, clear) a strategy's default recipe. */
export async function setRecipeDefault(userId: number, strategy: string, recipe: RecipeId): Promise<Partial<Record<string, RecipeId>>> {
  const cur = await getRecipeDefaults(userId);
  if (recipe === 'R0') delete cur[strategy];
  else cur[strategy] = recipe;
  saveRuntimeState(DEFAULTS_SCOPE, defaultsKey(userId), cur);
  _defaultsCache.delete(userId);
  return cur;
}

// Hot-path cache (resolver + entry consults): 60s, fail-open to {}.
const _defaultsCache = new Map<number, { at: number; defaults: Partial<Record<string, RecipeId>> }>();
export async function recipeDefaultsCached(userId: number): Promise<Partial<Record<string, RecipeId>>> {
  const hit = _defaultsCache.get(userId);
  if (hit && Date.now() - hit.at < 60_000) return hit.defaults;
  const defaults = await getRecipeDefaults(userId).catch(() => ({}) as Partial<Record<string, RecipeId>>);
  _defaultsCache.set(userId, { at: Date.now(), defaults });
  return defaults;
}

// ── DB loaders ─────────────────────────────────────────────────────────────
interface RecipeTradeRow extends RecipeTradeFacts { strategy: string }

async function loadRecipeTrades(userId: number, days: number, cap = 2000): Promise<Map<string, RecipeTradeRow[]>> {
  const { rows } = await pool.query(
    `SELECT strategy, direction, entry_price, take_profit, sl_pct, r_multiple, exit_reason,
            peak_gain_pct, peak_gain_at_min, peak_loss_pct, path_r
       FROM kalshi_perp_shadow_trades
      WHERE user_id=$1 AND status='closed' AND exclude_from_stats IS NOT TRUE
        AND r_multiple IS NOT NULL AND path_r IS NOT NULL
        AND closed_at >= now() - ($2::int * interval '1 day')
      ORDER BY closed_at ASC LIMIT $3`,
    [userId, days, cap]).catch(() => ({ rows: [] as any[] }));
  const byStrategy = new Map<string, RecipeTradeRow[]>();
  for (const r of rows) {
    const t: RecipeTradeRow = {
      strategy: String(r.strategy),
      direction: String(r.direction),
      entryPrice: Number(r.entry_price),
      takeProfit: Number(r.take_profit),
      slPct: Number(r.sl_pct),
      rMultiple: r.r_multiple == null ? null : Number(r.r_multiple),
      exitReason: r.exit_reason == null ? null : String(r.exit_reason),
      peakGainPct: r.peak_gain_pct == null ? null : Number(r.peak_gain_pct),
      peakGainAtMin: r.peak_gain_at_min == null ? null : Number(r.peak_gain_at_min),
      peakLossPct: r.peak_loss_pct == null ? null : Number(r.peak_loss_pct),
      pathR: parsePathR(r.path_r),
    };
    (byStrategy.get(t.strategy) ?? byStrategy.set(t.strategy, []).get(t.strategy)!).push(t);
  }
  return byStrategy;
}

export async function computeRecipeReports(userId: number, days = 60): Promise<StrategyRecipeReport[]> {
  const byStrategy = await loadRecipeTrades(userId, days);
  return Array.from(byStrategy.entries())
    .map(([strategy, trades]) => gradeStrategyRecipes(strategy, trades))
    .sort((a, b) => b.shared - a.shared || a.strategy.localeCompare(b.strategy));
}

async function loadFavorRows(userId: number, sinceMs: number | null, untilMs: number | null): Promise<FavorRow[]> {
  const { rows } = await pool.query(
    `SELECT c.strategy, t.r_multiple, c.session_et, c.direction, c.atr_pct, c.funding_rate_at_entry,
            c.htf_aligned, c.hour_et, c.vp_position, c.ai_judge_verdict
       FROM kalshi_perp_shadow_context c JOIN kalshi_perp_shadow_trades t ON t.id = c.trade_id
      WHERE c.user_id=$1 AND c.closed_at IS NOT NULL AND t.r_multiple IS NOT NULL
        AND t.exclude_from_stats IS NOT TRUE AND abs(t.return_pct) <= 100
        AND ($2::timestamptz IS NULL OR c.closed_at >= $2)
        AND ($3::timestamptz IS NULL OR c.closed_at < $3)`,
    [userId, sinceMs ? new Date(sinceMs).toISOString() : null, untilMs ? new Date(untilMs).toISOString() : null])
    .catch(() => ({ rows: [] as any[] }));
  return rows.map((r: any): FavorRow => ({
    strategy: String(r.strategy),
    rMultiple: r.r_multiple == null ? null : Number(r.r_multiple),
    session_et: r.session_et, direction: r.direction,
    atr_pct: r.atr_pct == null ? null : Number(r.atr_pct),
    funding_rate_at_entry: r.funding_rate_at_entry == null ? null : Number(r.funding_rate_at_entry),
    htf_aligned: r.htf_aligned, hour_et: r.hour_et == null ? null : Number(r.hour_et),
    vp_position: r.vp_position, ai_judge_verdict: r.ai_judge_verdict,
  }));
}

// 15-minute cache for the 60-day map the entry path consults (the same
// cadence as the lane's own bucket stats).
const _favorCache = new Map<string, { at: number; buckets: FavorBucket[] }>();
export async function computeWinSideFavorBuckets(userId: number, days = 60): Promise<FavorBucket[]> {
  const key = `${userId}|${days}`;
  const hit = _favorCache.get(key);
  if (hit && Date.now() - hit.at < 15 * 60_000) return hit.buckets;
  const rows = await loadFavorRows(userId, Date.now() - days * 86_400_000, null);
  const buckets = aggregateFavorBuckets(rows);
  _favorCache.set(key, { at: Date.now(), buckets });
  return buckets;
}

// ── grade proof (the honesty check) ────────────────────────────────────────
export interface GradeProofBucket { n: number; avgR: number | null }
export interface GradeProof { a: GradeProofBucket; b: GradeProofBucket; c: GradeProofBucket; working: boolean | null }

export function summarizeGradeProof(rows: Array<{ grade: string | null; rMultiple: number | null }>): GradeProof {
  const acc: Record<'a' | 'b' | 'c', number[]> = { a: [], b: [], c: [] };
  for (const r of rows) {
    if (r.rMultiple == null || !Number.isFinite(r.rMultiple)) continue;
    if (r.grade === 'A') acc.a.push(r.rMultiple);
    else if (r.grade === 'B') acc.b.push(r.rMultiple);
    else if (r.grade === 'C') acc.c.push(r.rMultiple);
  }
  const sum = (xs: number[]): GradeProofBucket => ({ n: xs.length, avgR: xs.length ? xs.reduce((x, y) => x + y, 0) / xs.length : null });
  const a = sum(acc.a), c = sum(acc.c);
  return {
    a, b: sum(acc.b), c,
    // The grading is "working" only when A-graded trades actually
    // out-earn C-graded ones on real counts — otherwise the panel
    // says so instead of letting the labels pose as skill.
    working: a.avgR != null && c.avgR != null && a.n >= 10 && c.n >= 10 ? a.avgR > c.avgR : null,
  };
}

export async function computeGradeProof(userId: number, days = 60): Promise<GradeProof> {
  const { rows } = await pool.query(
    `SELECT c.setup_grade AS grade, t.r_multiple
       FROM kalshi_perp_shadow_context c JOIN kalshi_perp_shadow_trades t ON t.id = c.trade_id
      WHERE c.user_id=$1 AND c.closed_at IS NOT NULL AND c.setup_grade IS NOT NULL
        AND t.r_multiple IS NOT NULL AND t.exclude_from_stats IS NOT TRUE
        AND c.closed_at >= now() - ($2::int * interval '1 day')
      LIMIT 2000`,
    [userId, days]).catch(() => ({ rows: [] as any[] }));
  return summarizeGradeProof(rows.map((r: any) => ({ grade: r.grade, rMultiple: r.r_multiple == null ? null : Number(r.r_multiple) })));
}

// ── panel report ───────────────────────────────────────────────────────────
export interface WinSidePanelReport {
  enabled: boolean;
  recipesEnabled: boolean;
  gradingEnabled: boolean;
  strategies: StrategyRecipeReport[];
  favorBuckets: FavorBucket[];
  favorCount: number;
  gradeProof: GradeProof;
  proposals: Array<{ strategy: string; recipe: RecipeId; deltaR: number | null; n: number }>;
  defaults: Partial<Record<string, RecipeId>>;
}

export async function getWinSidePanelReport(userId: number): Promise<WinSidePanelReport> {
  const base: WinSidePanelReport = {
    enabled: winSideBrainOn(), recipesEnabled: winSideRecipesOn(), gradingEnabled: winSideGradingOn(),
    strategies: [], favorBuckets: [], favorCount: 0,
    gradeProof: { a: { n: 0, avgR: null }, b: { n: 0, avgR: null }, c: { n: 0, avgR: null }, working: null },
    proposals: [], defaults: {},
  };
  if (!base.enabled) return base;
  const [strategies, buckets, gradeProof, defaults] = await Promise.all([
    computeRecipeReports(userId).catch(() => [] as StrategyRecipeReport[]),
    computeWinSideFavorBuckets(userId).catch(() => [] as FavorBucket[]),
    computeGradeProof(userId).catch(() => base.gradeProof),
    getRecipeDefaults(userId).catch(() => ({}) as Partial<Record<string, RecipeId>>),
  ]);
  const favorBuckets = buckets.filter((b) => b.favor);
  const proposals: WinSidePanelReport['proposals'] = [];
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

// ── improvement-loop win-side section ──────────────────────────────────────
export interface WinSideLoopSection {
  recipeLeaders: Array<{ strategy: string; leader: RecipeId; deltaR: number | null; shared: number }>;
  newFavor: string[];
  droppedFavor: string[];
  gradeProof: GradeProof;
  proposals: number;
}

const favorKey = (b: FavorBucket) => `${b.strategy}|${b.dim}|${b.bucket}`;

/**
 * The loop's win-side snapshot section for one user: recipe leaders,
 * FAVOR buckets gained/lost between the prior and current 14d windows
 * (the re-validation rhythm — a bucket that fell under the bar shows
 * up as dropped, never as a permanent trophy), the A-vs-C grade
 * proof, and how many recipe proposals are waiting on Chris's tap.
 */
export async function buildWinSideLoopSection(userId: number, curStartMs: number, priorStartMs: number): Promise<WinSideLoopSection> {
  const empty: WinSideLoopSection = {
    recipeLeaders: [], newFavor: [], droppedFavor: [],
    gradeProof: { a: { n: 0, avgR: null }, b: { n: 0, avgR: null }, c: { n: 0, avgR: null }, working: null },
    proposals: 0,
  };
  if (!winSideBrainOn()) return empty;
  try {
    const [reports, curRows, priorRows, gradeProof, defaults] = await Promise.all([
      computeRecipeReports(userId).catch(() => [] as StrategyRecipeReport[]),
      loadFavorRows(userId, curStartMs, null),
      loadFavorRows(userId, priorStartMs, curStartMs),
      computeGradeProof(userId).catch(() => empty.gradeProof),
      getRecipeDefaults(userId).catch(() => ({}) as Partial<Record<string, RecipeId>>),
    ]);
    const curFavor = new Set(aggregateFavorBuckets(curRows).filter((b) => b.favor).map(favorKey));
    const priorFavor = new Set(aggregateFavorBuckets(priorRows).filter((b) => b.favor).map(favorKey));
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
