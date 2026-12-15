// ─────────────────────────────────────────────────────────────────────────────
// Kalshi perp SHADOW upgrade (Dec 14, 2026 audit) — partial bank + HTF gate
// + recalibrated grade. SHADOW ONLY: nothing here imports an order path, a
// credential store, or the live perp lane, and no function here can flip a
// live switch. The audit that forced this build (366 closed shadow perps):
// 5.7% wins, −0.747R avg, peak +1.42% handed back to −1.46% (giveback),
// HTF-aligned entries won 13.8% vs HTF-opposed 1.4%, and 364/366 trades
// carried legacy grade C — the grade separated nothing.
//
// 1) PARTIAL BANK (exit_model='partial_bank_v1', stamped at entry so open
//    legacy trades are never rewritten mid-flight): bank 50% at +0.8R
//    gross, then trail the rest with a floor of max(+0.2R, peakR − 0.5R).
//    Blended R is booked honestly: gross = ½·bank + ½·rest, the SAME
//    round-trip cost_bps (entry leg on the full position + two half exit
//    legs = the same total bps of original notional), funding accrued on
//    the full contracts before the bank and half after it. The old exit
//    stays comparable via legacy_same_exit_r (what the full position
//    would have booked exiting entirely at the final exit price — a
//    same-exit comparison, NOT a claim about where the old path would
//    have exited later; that counterfactual is unknowable at close).
//    Kill switch: KALSHI_PERP_PARTIAL_BANK=off (new entries stamp
//    'legacy'; an already-banked trade keeps its banked half — un-banking
//    would rewrite history).
// 2) HTF GATE: strictly-opposed entries (long into H4 BEARISH / short
//    into H4 BULLISH; H4 NEUTRAL is neutral, not opposed) are blocked in
//    shadow except a deterministic 1-in-10 explore slice, daily-capped,
//    audit-logged 'htf_opposed' / 'htf_explore'. Aligned candidates rank
//    first within a ticker. Kill switch: KALSHI_PERP_HTF_GATE=off.
// 3) RECALIBRATED GRADE (grade_v2 / grade_score_v2 / grade_version):
//    0–100 from HTF state, regime, confluence, spread and the strategy's
//    own expectancy record, banded A/B/C/D/F so the distribution actually
//    separates. It lives BESIDE the legacy setup_grade, which is
//    untouched — the legacy grade still feeds live sizing exactly as
//    before (gradeSizeMultiplier), so this build loosens no live gate.
//    Backfill-safe: backfillKalshiPerpGradeV2 fills only NULL grade_v2
//    rows, never overwrites, and its expectancy leg is neutral (using
//    today's strategy record on yesterday's trade would be lookahead).
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';
import { ensureKalshiPerpShadowTables } from './ensure-kalshi-perp-shadow-tables';

const envNum = (key: string, dflt: number, lo: number, hi: number): number => {
  const v = Number(process.env[key]);
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : dflt;
};

// ── 1) partial bank geometry (pure) ─────────────────────────────────────────
export const partialBankEnabled = () => process.env.KALSHI_PERP_PARTIAL_BANK !== 'off';
/** Bank trigger in R, clamped to the audited 0.7–1.0 band. Default +0.8R. */
export const partialBankR = () => envNum('KALSHI_PERP_PARTIAL_BANK_R', 0.8, 0.7, 1.0);
/** Fraction banked at the trigger. Default 50%. */
export const partialBankFrac = () => envNum('KALSHI_PERP_PARTIAL_BANK_FRAC', 0.5, 0.25, 0.75);
/** Floor the trailed rest can never give back below, in R. Default +0.2R. */
export const partialBankLockR = () => envNum('KALSHI_PERP_PARTIAL_LOCK_R', 0.2, 0, 0.7);
/** Max giveback from the running peak for the trailed rest, in R. */
export const partialBankTrailGivebackR = () => envNum('KALSHI_PERP_PARTIAL_TRAIL_GIVEBACK_R', 0.5, 0.2, 1.5);
export const EXIT_MODEL_PARTIAL = 'partial_bank_v1';
export const EXIT_MODEL_LEGACY = 'legacy';

/** Exit model stamped on a NEW shadow entry. Variant books stay legacy
 *  (pure entry comparison — the resolver also refuses to bank them). */
export function exitModelForNewEntry(isVariant: boolean): string {
  return !isVariant && partialBankEnabled() ? EXIT_MODEL_PARTIAL : EXIT_MODEL_LEGACY;
}

/** Price at which the bank leg fills: exactly bankR × slPct from entry
 *  (a resting-limit convention — candle overshoot past the trigger is
 *  NOT booked as bank profit). Null on unusable geometry. Pure. */
export function partialBankPrice(direction: string, entryPrice: number, slPct: number, bankR: number = partialBankR()): number | null {
  if (!(entryPrice > 0) || !(slPct > 0) || !(bankR > 0)) return null;
  const movePct = bankR * slPct;
  return direction === 'short' ? entryPrice * (1 - movePct / 100) : entryPrice * (1 + movePct / 100);
}

/** Has this candle's favorable extreme reached the bank trigger?
 *  gainPct is the lane's signed favorable excursion for the candle. Pure. */
export function partialBankTriggered(gainPct: number, slPct: number, bankR: number = partialBankR()): boolean {
  return slPct > 0 && Number.isFinite(gainPct) && gainPct / slPct >= bankR;
}

/** Trailed-rest floor in R: never below the lock, never more than the
 *  giveback allowance under the running peak. Pure. */
export function partialTrailFloorR(peakGainPct: number, slPct: number): number | null {
  if (!(slPct > 0) || !Number.isFinite(peakGainPct)) return null;
  const peakR = peakGainPct / slPct;
  return Math.max(partialBankLockR(), peakR - partialBankTrailGivebackR());
}

/** Floor as a signed gain % (the resolver prices it like trail_protect). */
export function partialTrailFloorPct(peakGainPct: number, slPct: number): number | null {
  const floorR = partialTrailFloorR(peakGainPct, slPct);
  return floorR == null ? null : floorR * slPct;
}

export interface BlendedClose {
  /** Blended gross return % of original notional (bank leg + rest leg). */
  grossPct: number;
  /** Net return %: blended gross + signed funding − round-trip cost. */
  netPct: number;
  /** Net R on the trade's own stop. */
  rMultiple: number;
  /** Gross R (before funding/costs), blended the same way. */
  grossR: number;
  /** Same-exit legacy comparison: full position out at the final exit
   *  price, same funding/cost conventions. Null when not banked (the
   *  booked R already IS the legacy number). */
  legacySameExitR: number | null;
  legacySameExitPct: number | null;
}

/**
 * Honest blended close math. bankGrossPct is the banked leg's gross %
 * (bankR × slPct by construction); restGrossPct is the remainder's gross
 * % at the final exit. Costs: costBps is the stamped ROUND-TRIP figure —
 * entry leg on 100% + exit legs on 50% + 50% sums to the same bps of
 * original notional, so it is charged once, in full, never halved and
 * never doubled. Funding arrives already accrued on the right contract
 * count per period (full before the bank, half after — the lane's
 * accrual split). Pure — fixture-pinned in the check script.
 */
export function blendedCloseMath(args: {
  banked: boolean;
  bankFrac?: number | null;
  bankGrossPct?: number | null;
  restGrossPct: number;
  fundingPct: number;
  costBps: number;
  slPct: number;
}): BlendedClose {
  const frac = args.banked ? Math.max(0, Math.min(1, Number(args.bankFrac ?? partialBankFrac()))) : 0;
  const bankGross = frac > 0 && Number.isFinite(Number(args.bankGrossPct)) ? Number(args.bankGrossPct) : 0;
  const grossPct = frac * bankGross + (1 - frac) * args.restGrossPct;
  const netPct = grossPct + (Number(args.fundingPct) || 0) - (Number(args.costBps) || 0) / 100;
  const rMultiple = args.slPct > 0 ? netPct / args.slPct : 0;
  const grossR = args.slPct > 0 ? grossPct / args.slPct : 0;
  const legacySameExitPct = frac > 0
    ? args.restGrossPct + (Number(args.fundingPct) || 0) - (Number(args.costBps) || 0) / 100
    : null;
  return {
    grossPct, netPct, rMultiple, grossR,
    legacySameExitPct,
    legacySameExitR: legacySameExitPct != null && args.slPct > 0 ? legacySameExitPct / args.slPct : null,
  };
}

// ── 2) HTF state + gate (pure decision; the lane logs + counts) ─────────────
export const htfGateEnabled = () => process.env.KALSHI_PERP_HTF_GATE !== 'off';
export const htfExploreOneIn = () => Math.floor(envNum('KALSHI_PERP_HTF_EXPLORE_ONE_IN', 10, 2, 100));
export const htfExploreDailyCap = () => Math.floor(envNum('KALSHI_PERP_HTF_EXPLORE_DAILY_CAP', 2, 0, 50));

export type HtfState = 'aligned' | 'neutral' | 'opposed';
/** Strict HTF state: H4 NEUTRAL (or missing) is neutral — the legacy
 *  htf_aligned boolean folds neutral into false, which is exactly how
 *  opposed and neutral got graded as one bucket. Pure. */
export function htfStateOf(h4Trend: string | null | undefined, direction: string): HtfState {
  const t = String(h4Trend || '').toUpperCase();
  if (t !== 'BULLISH' && t !== 'BEARISH') return 'neutral';
  const aligned = direction === 'short' ? t === 'BEARISH' : t === 'BULLISH';
  return aligned ? 'aligned' : 'opposed';
}

/** Ranking weight: aligned first, neutral next, opposed last. Pure. */
export const htfRank = (s: HtfState): number => (s === 'aligned' ? 0 : s === 'neutral' ? 1 : 2);

/**
 * Order one ticker's signals so HTF-aligned candidates claim the open
 * slots first (score breaks ties, null scores last). Stable for equal
 * keys. Pure — the lane applies it before the candidate loop.
 */
export function rankSignalsByHtf<T extends { direction: string; score: number | null }>(
  signals: T[], h4Trend: string | null | undefined,
): T[] {
  return signals
    .map((s, i) => ({ s, i, rank: htfRank(htfStateOf(h4Trend, s.direction)) }))
    .sort((a, b) => a.rank - b.rank
      || (Number(b.s.score ?? -Infinity) - Number(a.s.score ?? -Infinity))
      || a.i - b.i)
    .map((x) => x.s);
}

export type HtfGateAction = 'allow' | 'block' | 'explore';
/**
 * The gate decision itself. `exploreSelected` is the lane's deterministic
 * 1-in-N pick (brain-self-teaching exploreSelected, lane
 * 'kalshi_perp_htf'); `exploresToday` is today's htf_explore count.
 * Aligned/neutral always allow; opposed blocks unless the explore slice
 * picks it AND the daily cap has room. Kill switch off → always allow.
 * Pure.
 */
export function htfGateDecision(args: {
  state: HtfState;
  exploreSelected: boolean;
  exploresToday: number;
  dailyCap?: number;
  enabled?: boolean;
}): { action: HtfGateAction; reason: string } {
  if (args.enabled === false || !htfGateEnabled()) return { action: 'allow', reason: 'htf gate off' };
  if (args.state !== 'opposed') return { action: 'allow', reason: `htf ${args.state}` };
  const cap = args.dailyCap ?? htfExploreDailyCap();
  if (args.exploreSelected && args.exploresToday < cap) {
    return { action: 'explore', reason: `htf opposed — 1-in-${htfExploreOneIn()} explore slice (${args.exploresToday}/${cap} today)` };
  }
  return {
    action: 'block',
    reason: args.exploreSelected
      ? `htf opposed — explore daily cap hit (${args.exploresToday}/${cap})`
      : `htf opposed — blocked (aligned won 13.8% vs opposed 1.4% in the Dec 14 audit; 1-in-${htfExploreOneIn()} explore keeps testing it)`,
  };
}

/** Today's HTF explores (UTC), from the brain-block audit log. Fail-closed
 *  (cap treated as hit) so a logging outage can't open the floodgate. */
export async function htfExploresToday(userId: number): Promise<number> {
  try {
    const { rows } = await pool.query(
      `SELECT count(*)::int AS n FROM kalshi_perp_brain_blocks
        WHERE user_id=$1 AND reason='htf_explore'
          AND created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`,
      [userId]);
    return Number(rows[0]?.n ?? 0);
  } catch { return htfExploreDailyCap(); }
}

// ── 3) recalibrated grade (pure) ────────────────────────────────────────────
export const GRADE_V2_VERSION = 'recalibrated_v2_2026-12-14';
export const gradeV2Enabled = () => process.env.KALSHI_PERP_GRADE_V2 !== 'off';
export type GradeV2 = 'A' | 'B' | 'C' | 'D' | 'F';

export interface GradeV2Input {
  htfState: HtfState;
  /** Win-Mind regime: 'trend' | 'range' | 'dead' (null = unknown). */
  regime?: string | null;
  /** True when the regime rule would block this family in this weather. */
  regimeWouldBlock?: boolean | null;
  /** Win-Mind confluence 0–4 (signal/plan/htf/funding legs). */
  confluence?: number | null;
  /** True when spread is wide vs target (Win-Mind spreadFlag). */
  spreadFlag?: boolean | null;
  spreadBps?: number | null;
  /** Strategy's own closed record at entry (expectancy leg). Null/short
   *  record → neutral leg, never a bonus for having no history. */
  strategyRecord?: { n: number; avgR: number | null; winRate: number | null } | null;
  /** Backfill rows pass true: expectancy leg forced neutral (no lookahead). */
  backfill?: boolean;
}

export interface GradeV2Result {
  grade: GradeV2;
  score: number; // 0–100
  version: string;
  legs: Record<string, number | string | boolean | null>;
}

/**
 * Recalibrated 0–100 setup score. Weights follow the audit's evidence
 * order: HTF state is the strongest separator (30), then regime (20),
 * confluence (20), strategy expectancy (20, shrunk toward neutral on
 * small samples), spread (10). Bands: A ≥75, B ≥60, C ≥45, D ≥30, else F.
 * A typical opposed/thin setup lands D/F; aligned + trend + stacked
 * confluence lands A/B — the distribution separates by construction and
 * the check script pins it on an audit-shaped fixture population.
 */
export function recalibratedGrade(input: GradeV2Input): GradeV2Result {
  const htfPts = input.htfState === 'aligned' ? 30 : input.htfState === 'neutral' ? 12 : 0;
  const regime = String(input.regime || '').toLowerCase();
  let regimePts = regime === 'trend' ? 20 : regime === 'range' ? 8 : regime === 'dead' ? 0 : 6;
  if (input.regimeWouldBlock === true) regimePts = Math.min(regimePts, 4);
  const conf = Number(input.confluence);
  const confluencePts = Number.isFinite(conf) ? Math.max(0, Math.min(4, conf)) * 5 : 5;
  let spreadPts: number;
  if (input.spreadFlag === true) spreadPts = 0;
  else if (input.spreadFlag === false) spreadPts = 10;
  else if (input.spreadBps != null && Number.isFinite(Number(input.spreadBps))) {
    const bps = Number(input.spreadBps);
    spreadPts = bps < 10 ? 10 : bps < 25 ? 7 : bps < 50 ? 3 : 0;
  } else spreadPts = 5;
  // Expectancy: neutral 8/20 with no usable record; with a record, scale
  // by avgR and shrink by sample size (full weight at n≥50). A proven
  // bleeder (avgR −0.75, the audit book) scores near 0; +0.2R at n≥50
  // scores ~16. Win rate is recorded in legs, not double-counted.
  let expectancyPts = 8;
  const rec = input.backfill ? null : input.strategyRecord;
  if (rec && rec.n >= 10 && rec.avgR != null && Number.isFinite(rec.avgR)) {
    const raw = Math.max(0, Math.min(20, 10 + rec.avgR * 30));
    const shrink = Math.min(1, rec.n / 50);
    expectancyPts = Math.round((8 + (raw - 8) * shrink) * 10) / 10;
  }
  const score = Math.round((htfPts + regimePts + confluencePts + spreadPts + expectancyPts) * 10) / 10;
  const grade: GradeV2 = score >= 75 ? 'A' : score >= 60 ? 'B' : score >= 45 ? 'C' : score >= 30 ? 'D' : 'F';
  return {
    grade, score, version: GRADE_V2_VERSION,
    legs: {
      htf_state: input.htfState, htf_pts: htfPts,
      regime: regime || null, regime_pts: regimePts,
      regime_would_block: input.regimeWouldBlock ?? null,
      confluence: Number.isFinite(conf) ? conf : null, confluence_pts: confluencePts,
      spread_pts: spreadPts,
      expectancy_pts: expectancyPts,
      expectancy_n: rec?.n ?? null,
      expectancy_avg_r: rec?.avgR ?? null,
      expectancy_source: input.backfill ? 'neutral_backfill_no_lookahead' : rec && rec.n >= 10 ? 'strategy_record_at_entry' : 'neutral_thin_record',
    },
  };
}

/**
 * Grade a historical context row from what was recorded at entry
 * (backfill path). Confluence is reconstructed from the recorded legs
 * available on the row: signal (always) + HTF + funding tailwind; the
 * plan leg is unknown historically and counts as absent — labeled in
 * legs via backfill. Pure.
 */
export function gradeV2FromContextRow(row: {
  direction?: string | null;
  h1_trend?: string | null;
  h4_trend?: string | null;
  htf_aligned?: boolean | null;
  spread_bps?: number | null;
  funding_rate_at_entry?: number | null;
  atr_pct?: number | null;
}): GradeV2Result {
  const direction = String(row.direction || 'long');
  const state: HtfState = row.h4_trend != null
    ? htfStateOf(row.h4_trend, direction)
    : row.htf_aligned === true ? 'aligned' : row.htf_aligned === false ? 'opposed' : 'neutral';
  // Regime mirror of win-mind classifyRegime, kept local so this module
  // stays import-light; thresholds identical (dead <0.08% ATR, h1==h4
  // directional = trend).
  const dirOf = (t?: string | null) => {
    const s = String(t || '').toLowerCase();
    return /(up|bull|long|rising)/.test(s) ? 1 : /(down|bear|short|falling)/.test(s) ? -1 : 0;
  };
  const atr = Number(row.atr_pct);
  const h1 = dirOf(row.h1_trend), h4 = dirOf(row.h4_trend);
  const regime = Number.isFinite(atr) && atr > 0 && atr < 0.08 ? 'dead'
    : h1 !== 0 && h1 === h4 ? 'trend'
    : h4 !== 0 && h1 === 0 && Number.isFinite(atr) && atr >= 0.35 ? 'trend'
    : 'range';
  const fr = row.funding_rate_at_entry == null ? null : Number(row.funding_rate_at_entry);
  const fundingLeg = fr == null || !Number.isFinite(fr) || fr === 0 ? false
    : direction === 'short' ? fr > 0 : fr < 0;
  const confluence = 1 + (state === 'aligned' ? 1 : 0) + (fundingLeg ? 1 : 0);
  return recalibratedGrade({
    htfState: state, regime, confluence,
    spreadBps: row.spread_bps ?? null, backfill: true,
  });
}

/**
 * Backfill grade_v2 onto context rows that lack it (historical closes
 * included — grading history is how the new grade proves separation on
 * the real book). Idempotent and non-destructive: only NULL grade_v2
 * rows are touched, the legacy setup_grade is never read or written,
 * and re-running after completion is a no-op scan. Bounded per call.
 * Kill switch: KALSHI_PERP_GRADE_V2=off.
 */
export async function backfillKalshiPerpGradeV2(userId: number, limit = 200): Promise<number> {
  if (!gradeV2Enabled()) return 0;
  await ensureKalshiPerpShadowTables();
  const { rows } = await pool.query(
    `SELECT trade_id, direction, h1_trend, h4_trend, htf_aligned, spread_bps,
            funding_rate_at_entry, atr_pct
       FROM kalshi_perp_shadow_context
      WHERE user_id=$1 AND grade_v2 IS NULL
      ORDER BY trade_id ASC LIMIT $2`,
    [userId, Math.max(1, Math.min(1000, Math.floor(limit)))]);
  let filled = 0;
  for (const r of rows) {
    const g = gradeV2FromContextRow(r);
    const upd = await pool.query(
      `UPDATE kalshi_perp_shadow_context
          SET grade_v2=$2, grade_score_v2=$3, grade_version=$4, grade_v2_legs=$5::jsonb
        WHERE trade_id=$1 AND grade_v2 IS NULL`,
      [r.trade_id, g.grade, g.score, g.version, JSON.stringify(g.legs)]).catch(() => null);
    if (upd?.rowCount) filled++;
  }
  return filled;
}
