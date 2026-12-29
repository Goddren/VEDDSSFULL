// ─────────────────────────────────────────────────────────────────────────────
// SMC CONFLUENCE SHADOW PACK (2026-12-25, Chris's tap, after #267 + VWAP).
// Audit verdict first: the 4 Smart Money Concepts are ALREADY in every
// engine brain — registry ict_fvg / ict_liquidity_sweep / ict_bos /
// ict_order_blocks, AES shadow runner fills the lanes (FX, Kalshi perp,
// crypto, Sol, Kalshi event), smcUtils detectors FX/crypto, Sol native
// sweep, gold sequence XAU. Nothing here rebuilds a detector.
// GAPS ONLY, shadow/stamp-only, all engines:
//  1. CHoCH-vs-BOS label — AES lanes break structure without naming
//     continuation (BOS, with prior trend) vs reversal (CHoCH, against
//     it). Prior trend never stored = unknown, never guessed.
//  2. Sequence cohort — sweep → BOS/CHoCH → FVG/OB retest scored 0–4
//     (sweep, structure, FVG retest, OB retest), order checked when leg
//     timestamps exist; out-of-order never counts as the sequence.
//  3. FVG fill-rate test — the reel's "90% fill" claim measured, not
//     repeated: filled / partial / unfilled per gap, claim only judged
//     at n≥30 measured gaps.
//  4. Long-wick sweep quality — sweep candle wick vs body/ATR stamped;
//     a long rejection wick that closed back inside is a different
//     animal from a body-close through the level.
// Legs were never stored together on shadow closes, so sequence / label
// / fill / wick read 'unknown' until candidate stamps land — unknown
// stays unknown. NEVER moves a gate/threshold/live/auto/sizing flag;
// rescue 88 untouched; Polymarket stopped untouched.
// Kill switch: SMC_CONFLUENCE=off.
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';
import { aggregateCells, dedupeRulerRows, type Cell, type RulerRow } from './ruler-audit';
import { registerTrial } from './experiment-registry';

export const smcConfluenceOn = (): boolean => process.env.SMC_CONFLUENCE !== 'off';
export const SMC_MIN_CELL = 30;
export const SMC_MIN_ARM = 50; // sequence cohort verdict floor (50-close screen)
export const SMC_STRATEGY = 'smc_confluence_sequence';
export const SMC_LANES = ['kalshi_perp', 'crypto', 'fx', 'sol'] as const;
/** The 4 concepts already in the brain — baselines measured beside the
 *  sequence, never relabeled or rebuilt. */
export const SMC_BASELINE_STRATEGIES = new Set([
  'ict_fvg', 'ict_liquidity_sweep', 'ict_bos', 'ict_order_blocks',
  'ict_ote', 'structure',
]);
export const FVG_FILL_CLAIM_PCT = 90; // the reel's claim, under test

const num = (v: any): number | null => {
  const n = Number(v);
  return v != null && Number.isFinite(n) && n > 0 ? n : null;
};
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const dirOf = (v: any): 'up' | 'down' | null => {
  const s = String(v || '').toLowerCase();
  if (['buy', 'long', 'up', 'bullish'].includes(s)) return 'up';
  if (['sell', 'short', 'down', 'bearish'].includes(s)) return 'down';
  return null;
};

/** 1) CHoCH vs BOS. Break WITH the prior trend = BOS continuation;
 *  break AGAINST it = CHoCH reversal. No prior trend stored, range, or
 *  no break direction = unknown — the label is never invented. */
export function structureBreakLabel(input: {
  priorTrend?: string | null; // up | down | range (swing sequence read)
  breakDirection?: string | null; // BUY/SELL/long/short/up/down
}): string {
  const trend = dirOf(input.priorTrend);
  const brk = dirOf(input.breakDirection);
  if (!trend || !brk) return 'unknown';
  if (trend === brk) return brk === 'up' ? 'bos_continuation_up' : 'bos_continuation_down';
  return brk === 'up' ? 'choch_reversal_up' : 'choch_reversal_down';
}
export const isChoch = (label: string): boolean => label.startsWith('choch_');
export const isBos = (label: string): boolean => label.startsWith('bos_');

/** 4) Long-wick sweep quality. The sweep candle poked through the level
 *  and (for a true sweep) closed back inside; quality is the rejection
 *  wick vs body and vs ATR. Body-close through = breakout, not sweep.
 *  Missing legs = unknown. */
export function sweepQualityStamp(input: {
  side?: string | null; // 'high' swept swing high (fade short) | 'low'
  open?: number | null; high?: number | null;
  low?: number | null; close?: number | null;
  level?: number | null; atr?: number | null;
}): { quality: string; wickToBody: number | null; wickAtr: number | null } {
  const side = String(input.side || '').toLowerCase();
  const o = num(input.open), h = num(input.high), l = num(input.low);
  const c = num(input.close), level = num(input.level), atr = num(input.atr);
  if ((side !== 'high' && side !== 'low') || o == null || h == null || l == null || c == null) {
    return { quality: 'unknown', wickToBody: null, wickAtr: null };
  }
  const body = Math.abs(c - o);
  const wick = side === 'high' ? h - Math.max(o, c) : Math.min(o, c) - l;
  const wickToBody = body > 0 ? r3(wick / body) : null;
  const wickAtr = atr != null ? r3(wick / atr) : null;
  if (level != null) {
    const poked = side === 'high' ? h > level : l < level;
    if (!poked) return { quality: 'no_sweep_poke', wickToBody, wickAtr };
    const closedBack = side === 'high' ? c < level : c > level;
    if (!closedBack) return { quality: 'body_close_through_not_sweep', wickToBody, wickAtr };
  }
  // Long rejection wick: at least 2× the body, and (when ATR is known)
  // at least half an ATR of rejection. Short wick = weak sweep.
  const longWick = wickToBody != null && wickToBody >= 2
    && (wickAtr == null || wickAtr >= 0.5);
  if (longWick) return { quality: 'long_wick_sweep', wickToBody, wickAtr };
  if (wickToBody != null && wickToBody >= 1) return { quality: 'medium_wick_sweep', wickToBody, wickAtr };
  return { quality: 'short_wick_sweep', wickToBody, wickAtr };
}

/** 3) FVG fill measurement. Bullish gap [gapLow, gapHigh] fills as
 *  later price trades down into it; bearish mirror. Fill % is how much
 *  of the gap got revisited. No later extreme stored = unknown, and an
 *  unmeasured gap never counts toward the 90% claim either way. */
export function fvgFillStamp(input: {
  direction?: string | null; // bullish gap (price above) | bearish
  gapLow?: number | null; gapHigh?: number | null;
  laterLow?: number | null; // lowest low after the gap formed (bullish)
  laterHigh?: number | null; // highest high after (bearish)
}): { fill: string; fillPct: number | null } {
  const dir = dirOf(input.direction);
  const lo = num(input.gapLow), hi = num(input.gapHigh);
  if (!dir || lo == null || hi == null || hi <= lo) return { fill: 'unknown', fillPct: null };
  const size = hi - lo;
  let filled = 0;
  if (dir === 'up') {
    const later = num(input.laterLow);
    if (later == null) return { fill: 'unknown', fillPct: null };
    filled = Math.min(size, Math.max(0, hi - later));
  } else {
    const later = num(input.laterHigh);
    if (later == null) return { fill: 'unknown', fillPct: null };
    filled = Math.min(size, Math.max(0, later - lo));
  }
  const fillPct = r3((filled / size) * 100);
  const fill = fillPct >= 100 ? 'fvg_fully_filled'
    : fillPct >= 50 ? 'fvg_half_filled'
    : fillPct > 0 ? 'fvg_touched_partial' : 'fvg_unfilled';
  return { fill, fillPct };
}
/** Judge the reel's 90% claim only on measured gaps at/over the floor. */
export function fvgFillClaimVerdict(measured: number, fullyFilled: number): string {
  if (measured < SMC_MIN_CELL) {
    return `FVG fill claim untested: ${measured}/${SMC_MIN_CELL} measured gaps — the ${FVG_FILL_CLAIM_PCT}% number is not repeated as fact.`;
  }
  const rate = Math.round((fullyFilled / measured) * 1000) / 10;
  return rate >= FVG_FILL_CLAIM_PCT
    ? `FVG fill rate ${rate}% on ${measured} measured gaps — reel's ${FVG_FILL_CLAIM_PCT}% claim holds in shadow so far.`
    : `FVG fill rate ${rate}% on ${measured} measured gaps — reel's ${FVG_FILL_CLAIM_PCT}% claim does NOT hold here.`;
}

export interface SmcSequence {
  score: number | null; // 0–4, null when legs unknown
  cohort: string;
  ordered: boolean | null;
}
/** 2) Sequence cohort: sweep → BOS/CHoCH → FVG/OB retest, score 0–4
 *  (sweep, structure break, FVG retest, OB retest). Leg booleans must
 *  be explicit — a missing leg read is unknown, not absent. When leg
 *  timestamps exist the order is checked: out-of-order legs score but
 *  never cohort as the sequence. */
export function smcSequenceScore(input: {
  sweep?: boolean | null; structureBreak?: boolean | null;
  fvgRetest?: boolean | null; obRetest?: boolean | null;
  sweepAt?: number | null; structureAt?: number | null; retestAt?: number | null;
}): SmcSequence {
  const legs = [input.sweep, input.structureBreak, input.fvgRetest, input.obRetest];
  if (legs.some((v) => v == null)) return { score: null, cohort: 'unknown', ordered: null };
  const score = legs.filter((v) => v === true).length;
  const ts = [input.sweepAt, input.structureAt, input.retestAt];
  let ordered: boolean | null = null;
  if (ts.every((v) => v != null && Number.isFinite(Number(v)))) {
    ordered = Number(ts[0]) <= Number(ts[1]) && Number(ts[1]) <= Number(ts[2]);
  }
  if (ordered === false && score >= 3) return { score, cohort: 'smc_out_of_order', ordered };
  const cohort = score === 4 ? 'smc_full_sequence_4'
    : score === 3 ? 'smc_sequence_3'
    : score === 2 ? 'smc_partial_2'
    : score === 1 ? 'smc_single_leg_1' : 'smc_no_legs_0';
  return { score, cohort, ordered };
}

let _ensured: Promise<void> | null = null;
export function ensureSmcConfluenceTables(): Promise<void> {
  if (!_ensured) {
    _ensured = pool.query(`CREATE TABLE IF NOT EXISTS smc_confluence_stamps (
      id serial PRIMARY KEY, lane text NOT NULL, symbol text, direction text,
      prior_trend text, structure_label text, sweep_quality text,
      wick_to_body double precision, wick_atr double precision,
      fvg_fill text, fvg_fill_pct double precision,
      sequence_score int, sequence_cohort text, sequence_ordered boolean,
      stamped_at timestamptz NOT NULL DEFAULT now())`)
      .then(() => pool.query(`CREATE INDEX IF NOT EXISTS smc_confluence_stamps_at ON smc_confluence_stamps (stamped_at DESC)`))
      .then(() => undefined)
      .catch((e) => { _ensured = null; throw e; });
  }
  return _ensured;
}
/** Warn-only stamp writer for future candidates. NOT wired into any
 *  entry path (same as prior packs) — a caller must stamp prior trend,
 *  the sweep candle, gap + later extreme, and the four sequence legs
 *  explicitly before label/fill/sequence can read anything but
 *  unknown. Never throws, never gates. */
export function stampSmcConfluence(input: {
  lane: string; symbol?: string | null; direction?: string | null;
  priorTrend?: string | null; breakDirection?: string | null;
  sweepSide?: string | null; open?: number | null; high?: number | null;
  low?: number | null; close?: number | null; level?: number | null;
  atr?: number | null;
  fvgDirection?: string | null; gapLow?: number | null; gapHigh?: number | null;
  laterLow?: number | null; laterHigh?: number | null;
  sweep?: boolean | null; structureBreak?: boolean | null;
  fvgRetest?: boolean | null; obRetest?: boolean | null;
  sweepAt?: number | null; structureAt?: number | null; retestAt?: number | null;
}): Promise<void> {
  if (!smcConfluenceOn()) return Promise.resolve();
  const label = structureBreakLabel(input);
  const sweepQ = sweepQualityStamp({
    side: input.sweepSide, open: input.open, high: input.high,
    low: input.low, close: input.close, level: input.level, atr: input.atr,
  });
  const fill = fvgFillStamp({
    direction: input.fvgDirection, gapLow: input.gapLow, gapHigh: input.gapHigh,
    laterLow: input.laterLow, laterHigh: input.laterHigh,
  });
  const seq = smcSequenceScore(input);
  return ensureSmcConfluenceTables()
    .then(() => pool.query(
      `INSERT INTO smc_confluence_stamps
         (lane, symbol, direction, prior_trend, structure_label,
          sweep_quality, wick_to_body, wick_atr, fvg_fill, fvg_fill_pct,
          sequence_score, sequence_cohort, sequence_ordered)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [input.lane, input.symbol ?? null, input.direction ?? null,
       input.priorTrend ?? null, label, sweepQ.quality,
       sweepQ.wickToBody, sweepQ.wickAtr, fill.fill, fill.fillPct,
       seq.score, seq.cohort, seq.ordered]))
    .then(() => undefined).catch(() => {});
}

interface SmcRow extends Omit<RulerRow, 'lane'> {
  lane: string; structureLabel: string; sweepQuality: string;
  fvgFill: string; sequence: SmcSequence;
}

/** Guards lane separation: optional lane filter for per-engine panels.
 *  lane undefined/null/'' = legacy aggregate across all lanes (unchanged
 *  for other callers/health). A valid lane (fx|kalshi_perp|sol|crypto)
 *  reads ONLY that lane's source rows — kalshi_perp_shadow_trades =
 *  kalshi_perp, fx_model_decisions/fx_brain_outcomes = fx, and
 *  crypto_shadow_trades split by chain (chain ~ /sol/i = sol, else
 *  crypto), so sol has a real source here and laneApplicable is true.
 *  smc_confluence_stamps carries a lane column and IS read below
 *  (FVG fill counts), so lane-filtered reads filter stamps by lane too.
 *  Invalid lane = honest zero + laneApplicable:false, NEVER an aggregate
 *  fallback (that would leak mixed-lane counts under an engine tab). */
const GUARD_LANES = new Set(['fx', 'kalshi_perp', 'sol', 'crypto']);
const normalizeGuardLane = (lane?: string | null):
  { lane: string | null; laneApplicable: boolean; invalid: boolean } => {
  if (lane == null || String(lane).trim() === '')
    return { lane: null, laneApplicable: true, invalid: false };
  const normalized = String(lane).trim().toLowerCase();
  return GUARD_LANES.has(normalized)
    ? { lane: normalized, laneApplicable: true, invalid: false }
    : { lane: normalized, laneApplicable: false, invalid: true };
};

export interface SmcConfluenceReport {
  enabled: boolean; windowDays: number; strategy: string;
  lane: string | null; laneApplicable: boolean;
  floors: { cell: number; arm: number };
  counts: {
    kalshiPerp: number; crypto: number; fx: number; sol: number;
    fxCandidates: number; labelKnown: number; sweepKnown: number;
    fillMeasured: number; fillFully: number; sequenceKnown: number;
  };
  structureLabel: Cell[]; sweepQuality: Cell[]; fvgFill: Cell[];
  sequence: Cell[]; baseline: Cell[];
  fillClaim: string; verdict: string; note: string;
}
const emptyReport = (days: number, lane: string | null = null,
  laneApplicable = true): SmcConfluenceReport => ({
  enabled: smcConfluenceOn(), windowDays: days, strategy: SMC_STRATEGY,
  lane, laneApplicable,
  floors: { cell: SMC_MIN_CELL, arm: SMC_MIN_ARM },
  counts: {
    kalshiPerp: 0, crypto: 0, fx: 0, sol: 0, fxCandidates: 0,
    labelKnown: 0, sweepKnown: 0, fillMeasured: 0, fillFully: 0,
    sequenceKnown: 0,
  },
  structureLabel: [], sweepQuality: [], fvgFill: [], sequence: [],
  baseline: [],
  fillClaim: fvgFillClaimVerdict(0, 0),
  verdict: 'No closes in window — honest zero, nothing claimed.',
  note: 'shadow only, gaps only: the 4 SMC concepts already run in every lane (ict_fvg/ict_liquidity_sweep/ict_bos/ict_order_blocks baselines beside); this pack adds CHoCH-vs-BOS label, sweep→structure→FVG/OB sequence score 0–4, FVG fill-rate test of the 90% claim, long-wick sweep quality; unknown stays unknown; SMC_CONFLUENCE=off kills',
});
const ctxBool = (c: Record<string, any>, ...keys: string[]): boolean | null => {
  for (const k of keys) if (typeof c[k] === 'boolean') return c[k];
  return null;
};
const ctxNum = (c: Record<string, any>, ...keys: string[]): number | null => {
  for (const k of keys) { const n = num(c[k]); if (n != null) return n; }
  return null;
};

/** Per-user read. Never throws; missing tables = honest zeros. */
export async function getSmcConfluence(userId: number, days = 90,
  lane?: string | null): Promise<SmcConfluenceReport> {
  const d = Math.max(1, Math.min(180, days));
  const laneScope = normalizeGuardLane(lane);
  const laneFilter = laneScope.invalid ? null : laneScope.lane;
  const out = emptyReport(d, laneScope.lane, laneScope.laneApplicable);
  if (laneScope.invalid) {
    out.verdict = `Invalid lane '${laneScope.lane}' — honest zero, no aggregate fallback.`;
    return out;
  }
  if (!out.enabled) return out;
  const rows: SmcRow[] = [];
  const mkRow = (p: {
    lane: string; strategy: string; symbol: string; direction: string;
    day: string; r: number;
    priorTrend?: string | null; breakDirection?: string | null;
    sweepQuality?: string; fvgFill?: string;
    sequence?: SmcSequence;
  }): SmcRow => ({
    lane: p.lane, strategy: p.strategy, symbol: p.symbol,
    direction: p.direction, day: p.day, r: p.r, regime: 'unknown',
    session: 'unknown', grade: null, entryArm: 'control',
    macroAlign: 'unknown', trap: null,
    structureLabel: structureBreakLabel(p),
    sweepQuality: p.sweepQuality ?? 'unknown',
    fvgFill: p.fvgFill ?? 'unknown',
    sequence: p.sequence ?? { score: null, cohort: 'unknown', ordered: null },
  });

  // 1) Kalshi perp: SMC baselines already close here; legs/prior trend
  //    were never stored together — label/sequence unknown on history.
  try {
    const { rows: kp } = await pool.query(
      `SELECT t.strategy, t.ticker AS symbol, t.direction, t.r_multiple AS r,
              (t.closed_at AT TIME ZONE 'UTC')::date::text AS day
         FROM kalshi_perp_shadow_trades t
        WHERE t.user_id=$1 AND t.status='closed' AND t.r_multiple IS NOT NULL
          AND coalesce(t.stats_invalid_reason,'') = ''
          AND t.closed_at > now() - ($2 || ' days')::interval
          AND ($3::text IS NULL OR $3::text = 'kalshi_perp')
        ORDER BY t.closed_at ASC`, [userId, String(d), laneFilter]);
    for (const x of kp) rows.push(mkRow({
      lane: 'kalshi_perp', strategy: String(x.strategy),
      symbol: String(x.symbol), direction: String(x.direction),
      day: String(x.day), r: Number(x.r),
    }));
  } catch { /* honest zero */ }

  // 2) Crypto/DeFi + Sol (split by chain): same honest unknown legs.
  try {
    const { rows: cr } = await pool.query(
      `SELECT t.strategy, t.symbol, t.direction, t.r_multiple AS r, t.chain,
              (t.closed_at AT TIME ZONE 'UTC')::date::text AS day
         FROM crypto_shadow_trades t
        WHERE t.user_id=$1 AND t.status='closed' AND t.r_multiple IS NOT NULL
          AND t.closed_at > now() - ($2 || ' days')::interval
          AND ($3::text IS NULL
            OR ($3::text = 'sol' AND coalesce(t.chain, '') ILIKE '%sol%')
            OR ($3::text = 'crypto' AND coalesce(t.chain, '') NOT ILIKE '%sol%'))
        ORDER BY t.closed_at ASC`, [userId, String(d), laneFilter]);
    for (const x of cr) rows.push(mkRow({
      lane: /sol/i.test(String(x.chain || '')) ? 'sol' : 'crypto',
      strategy: String(x.strategy), symbol: String(x.symbol),
      direction: String(x.direction), day: String(x.day), r: Number(x.r),
    }));
  } catch { /* honest zero */ }

  // 3) FX decisions: read SMC legs only where a context actually stored
  //    them (smc object or flat keys) — never derived from the verdict.
  try {
    const { rows: dec } = await pool.query(
      `SELECT symbol, direction, r_multiple AS r, context,
              coalesce(model,'fx_shadow') AS strategy,
              (created_at AT TIME ZONE 'UTC')::date::text AS day
         FROM fx_model_decisions
        WHERE user_id=$1 AND created_at > now() - ($2 || ' days')::interval
          AND ($3::text IS NULL OR $3::text = 'fx')
        ORDER BY created_at ASC`, [userId, String(d), laneFilter]);
    out.counts.fxCandidates = dec.length;
    for (const x of dec) {
      if (x.r == null) continue;
      const ctx = (x.context && typeof x.context === 'object') ? x.context : {};
      const smc = (ctx.smc && typeof ctx.smc === 'object') ? ctx.smc : {};
      const fill = fvgFillStamp({
        direction: smc.fvgDirection ?? ctx.fvgDirection,
        gapLow: ctxNum(smc, 'gapLow', 'fvgLow') ?? ctxNum(ctx, 'gapLow', 'fvgLow'),
        gapHigh: ctxNum(smc, 'gapHigh', 'fvgHigh') ?? ctxNum(ctx, 'gapHigh', 'fvgHigh'),
        laterLow: ctxNum(smc, 'laterLow') ?? ctxNum(ctx, 'laterLow'),
        laterHigh: ctxNum(smc, 'laterHigh') ?? ctxNum(ctx, 'laterHigh'),
      });
      rows.push(mkRow({
        lane: 'fx', strategy: String(x.strategy), symbol: String(x.symbol),
        direction: String(x.direction || ''), day: String(x.day),
        r: Number(x.r),
        priorTrend: smc.priorTrend ?? ctx.priorTrend ?? null,
        breakDirection: smc.breakDirection ?? ctx.breakDirection ?? null,
        fvgFill: fill.fill,
        sequence: smcSequenceScore({
          sweep: ctxBool(smc, 'sweep') ?? ctxBool(ctx, 'smcSweep'),
          structureBreak: ctxBool(smc, 'structureBreak', 'bos', 'choch')
            ?? ctxBool(ctx, 'smcStructureBreak'),
          fvgRetest: ctxBool(smc, 'fvgRetest') ?? ctxBool(ctx, 'smcFvgRetest'),
          obRetest: ctxBool(smc, 'obRetest') ?? ctxBool(ctx, 'smcObRetest'),
        }),
      }));
    }
  } catch { /* honest zero */ }
  try {
    const { rows: fx } = await pool.query(
      `SELECT symbol, direction, realised_rr AS r,
              coalesce(strategy_mode,'fx_live') AS strategy,
              (closed_at AT TIME ZONE 'UTC')::date::text AS day
         FROM fx_brain_outcomes
        WHERE user_id=$1 AND closed_at > now() - ($2 || ' days')::interval
          AND realised_rr IS NOT NULL
          AND ($3::text IS NULL OR $3::text = 'fx')
        ORDER BY closed_at ASC`, [userId, String(d), laneFilter]);
    for (const x of fx) rows.push(mkRow({
      lane: 'fx', strategy: String(x.strategy), symbol: String(x.symbol),
      direction: String(x.direction), day: String(x.day), r: Number(x.r),
    }));
  } catch { /* honest zero */ }

  // 4) Candidate stamps (future writers): measured FVG fills count toward
  //    the claim test even before a close exists. Table may not exist.
  try {
    const { rows: st } = await pool.query(
      `SELECT fvg_fill FROM smc_confluence_stamps
        WHERE stamped_at > now() - ($1 || ' days')::interval
          AND fvg_fill IS NOT NULL AND fvg_fill <> 'unknown'
          AND ($2::text IS NULL OR lane = $2::text)`, [String(d), laneFilter]);
    out.counts.fillMeasured += st.length;
    out.counts.fillFully += st.filter((s: any) => s.fvg_fill === 'fvg_fully_filled').length;
  } catch { /* no stamps yet — honest zero */ }

  const deduped = dedupeRulerRows(rows as unknown as RulerRow[]) as unknown as SmcRow[];
  out.counts.kalshiPerp = deduped.filter((r) => r.lane === 'kalshi_perp').length;
  out.counts.crypto = deduped.filter((r) => r.lane === 'crypto').length;
  out.counts.fx = deduped.filter((r) => r.lane === 'fx').length;
  out.counts.sol = deduped.filter((r) => r.lane === 'sol').length;
  out.counts.labelKnown = deduped.filter((r) => r.structureLabel !== 'unknown').length;
  out.counts.sweepKnown = deduped.filter((r) => r.sweepQuality !== 'unknown').length;
  out.counts.sequenceKnown = deduped.filter((r) => r.sequence.cohort !== 'unknown').length;
  const fillRows = deduped.filter((r) => r.fvgFill !== 'unknown');
  out.counts.fillMeasured += fillRows.length;
  out.counts.fillFully += fillRows.filter((r) => r.fvgFill === 'fvg_fully_filled').length;
  out.fillClaim = fvgFillClaimVerdict(out.counts.fillMeasured, out.counts.fillFully);

  const asRows = deduped as unknown as RulerRow[];
  const cell = (fn: (r: SmcRow) => string, floor = SMC_MIN_CELL) =>
    aggregateCells(asRows, (r) => `${(r as unknown as SmcRow).lane}:${fn(r as unknown as SmcRow)}`, floor);
  out.structureLabel = cell((r) => r.structureLabel);
  out.sweepQuality = cell((r) => r.sweepQuality);
  out.fvgFill = cell((r) => r.fvgFill);
  out.sequence = cell((r) => r.sequence.cohort, SMC_MIN_ARM);
  out.baseline = aggregateCells(
    deduped.filter((r) => SMC_BASELINE_STRATEGIES.has(r.strategy)) as unknown as RulerRow[],
    (r) => `${(r as unknown as SmcRow).lane}:${r.strategy}`, SMC_MIN_CELL);

  // Registered sequence trials, one per lane, 50-close screen each.
  for (const lane of (laneFilter ? [laneFilter] : SMC_LANES)) {
    try {
      await registerTrial({
        userId, lane, strategy: SMC_STRATEGY, kind: 'smc_confluence',
        variantKey: `smc_confluence:${lane}:sequence_0_4`,
        hypothesis: `${lane}: sweep → BOS/CHoCH → FVG/OB retest sequence (score 3–4, in order) beats single-leg SMC entries (ict_fvg/ict_liquidity_sweep/ict_bos/ict_order_blocks baselines) in shadow; CHoCH reversals and long-wick sweeps graded separately; FVG fill rate measured against the ${FVG_FILL_CLAIM_PCT}% claim`,
        sampleTarget: SMC_MIN_ARM,
        stopRule: 'forward shadow only; no gate/sizing/live/auto use without 50 fresh closes + owner tap',
        params: { lane, cellFloor: SMC_MIN_CELL, fillClaimPct: FVG_FILL_CLAIM_PCT },
      });
    } catch { /* feeder never breaks the read */ }
  }

  const seq = out.sequence.filter((c) => c.key.includes(':smc_full_sequence_4')
    || c.key.includes(':smc_sequence_3'));
  const seqN = seq.reduce((s, c) => s + c.n, 0);
  out.verdict = !deduped.length
    ? laneFilter
      ? `No ${laneFilter} closes in window — honest zero for this lane, nothing claimed.`
      : 'No closes in window — honest zero, nothing claimed.'
    : out.counts.sequenceKnown === 0 && out.counts.labelKnown === 0
      ? laneFilter
        ? `Deduped ${laneFilter} closes ${deduped.length}; the 4 SMC concepts already run in every lane (baselines below). Sequence/label/fill/wick known on ${out.counts.sequenceKnown}/${out.counts.labelKnown}/${out.counts.fillMeasured}/${out.counts.sweepKnown} — legs were never stored together, so confluence reads unknown until candidate stamps land. Nothing proven either way.`
        : `Deduped closes Kalshi ${out.counts.kalshiPerp} / crypto ${out.counts.crypto} / FX ${out.counts.fx} / Sol ${out.counts.sol}; the 4 SMC concepts already run in every lane (baselines below). Sequence/label/fill/wick known on ${out.counts.sequenceKnown}/${out.counts.labelKnown}/${out.counts.fillMeasured}/${out.counts.sweepKnown} — legs were never stored together, so confluence reads unknown until candidate stamps land. Nothing proven either way.`
      : seq.some((c) => c.meetsFloor)
        ? `SMC sequence 3–4 cohort floored in ${laneFilter ?? 'a lane'} (n=${seqN} total) — shadow evidence only, forward cohort + owner tap before any live talk.`
        : `SMC sequence 3–4 cohort n=${seqN} below ${SMC_MIN_ARM} floor per lane — no claim yet.`;
  if (laneFilter) out.note = `${out.note}; lane filter: ${laneFilter} only`;
  return out;
}

export function smcConfluenceHealth(): {
  enabled: boolean; strategy: string;
  floors: SmcConfluenceReport['floors']; lanes: readonly string[];
  fillClaimPct: number; note: string;
} {
  return {
    enabled: smcConfluenceOn(), strategy: SMC_STRATEGY,
    floors: { cell: SMC_MIN_CELL, arm: SMC_MIN_ARM },
    lanes: SMC_LANES, fillClaimPct: FVG_FILL_CLAIM_PCT,
    note: 'SMC confluence shadow, gaps only (4 concepts already in every brain): CHoCH-vs-BOS label, sweep→structure→FVG/OB sequence score 0–4, FVG fill-rate test of the 90% claim, long-wick sweep quality — all engines, read-only, SMC_CONFLUENCE=off kills',
  };
}
