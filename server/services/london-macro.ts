// ─────────────────────────────────────────────────────────────────────────────
// LONDON MACRO SHADOW PACK (2026-12-25, Chris's tap).
// ICT London Macro ruler (@crt_mastery): 2:33–3:00 AM ET window, mark Asia
// high/low + midnight open, watch which side London sweeps, no sweep = no
// trade, never buy high / sell low. Sweep Asia low below midnight open =
// low of day, NY builds up (mirror for high).
// Shadow/read-only: macro-window stamp on every FX candidate/close, Asia
// range + midnight premium/discount stamp, sweep-direction → NY-bias
// cohort, no-sweep cohort, NY follow-through grading. Kalshi perps are
// stamp-only (24/7 crypto — macro timing transfer is measured, never
// assumed). Derived at read from stored rows; Asia/midnight levels never
// stored read 'unknown', never invented as no-sweep.
// NEVER moves a gate/threshold/live flag; rescue 88 untouched.
// Kill switch: LONDON_MACRO=off.
//
// LANE SEPARATION (Dec 29): optional lane (fx|kalshi_perp|sol|crypto).
// Undefined = legacy FX + Kalshi stamp-only aggregate, unchanged.
// lane=fx counts only fx_brain_outcomes + fx_model_decisions
// engine='fx' rows (engine='crypto' shadow rows excluded); the Kalshi
// source is dropped entirely. lane=kalshi_perp counts only the
// kalshi_perp_shadow_trades stamp-only window source — FX closes,
// candidates, sweep/NY-bias cohorts read honest zero and the FX trial
// is not registered from a Kalshi-tab read. sol/crypto/invalid: honest
// zero + laneApplicable:false, no queries, never aggregate fallback.
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';
import { aggregateCells, dedupeRulerRows, type Cell, type RulerRow } from './ruler-audit';
import { registerTrial } from './experiment-registry';

export const londonMacroOn = (): boolean => process.env.LONDON_MACRO !== 'off';

export type GuardsLane = 'fx' | 'kalshi_perp' | 'sol' | 'crypto';
const GUARDS_LANE_SET = new Set<string>(['fx', 'kalshi_perp', 'sol', 'crypto']);
/** Normalize the optional Guards lane (lane separation, Dec 29):
 *  undefined/null/'' = legacy aggregate read, unchanged (lane: null).
 *  A valid lane = ONLY that lane's source data counts.
 *  A non-empty invalid lane = honest zero + laneApplicable:false —
 *  NEVER an aggregate fallback under an engine tab. */
function normalizeLane(lane?: string | null): { requested: string | null; valid: GuardsLane | null; invalid: boolean } {
  if (lane == null) return { requested: null, valid: null, invalid: false };
  const s = String(lane).trim().toLowerCase().slice(0, 32);
  if (!s) return { requested: null, valid: null, invalid: false };
  return GUARDS_LANE_SET.has(s)
    ? { requested: s, valid: s as GuardsLane, invalid: false }
    : { requested: s, valid: null, invalid: true };
}

export const MACRO_MIN_CELL = 30;
export const MACRO_MIN_ARM = 50; // sweep-bias / no-sweep verdict floor

/** ICT macro windows in ET minutes-from-midnight [start, end). */
export const MACRO_WINDOWS = [
  { name: 'london_macro_0233', start: 2 * 60 + 33, end: 3 * 60 },
  { name: 'london_macro_0403', start: 4 * 60 + 3, end: 4 * 60 + 30 },
  { name: 'ny_macro_0850', start: 8 * 60 + 50, end: 9 * 60 + 10 },
  { name: 'ny_macro_0950', start: 9 * 60 + 50, end: 10 * 60 + 10 },
  { name: 'ny_macro_1050', start: 10 * 60 + 50, end: 11 * 60 + 10 },
  { name: 'ny_macro_1150', start: 11 * 60 + 50, end: 12 * 60 + 10 },
  { name: 'pm_macro_1350', start: 13 * 60 + 50, end: 14 * 60 + 10 },
  { name: 'pm_macro_1515', start: 15 * 60 + 15, end: 15 * 60 + 45 },
] as const;

/** ET wall-clock minutes for a Date, DST-aware via Intl. Null if invalid. */
export function etMinutes(at: Date | string | number | null | undefined): number | null {
  if (at == null) return null;
  const d = at instanceof Date ? at : new Date(at);
  if (!Number.isFinite(d.getTime())) return null;
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hour12: false,
    }).formatToParts(d);
    const h = Number(parts.find((p) => p.type === 'hour')?.value);
    const m = Number(parts.find((p) => p.type === 'minute')?.value);
    if (!Number.isFinite(h) || !Number.isFinite(m)) return null;
    return (h % 24) * 60 + m;
  } catch { return null; }
}

export interface MacroStamp { window: string; phase: string; etMinutes: number | null }
/** Which macro window (if any) a timestamp sits in, plus day phase. */
export function macroWindowAt(at: Date | string | number | null | undefined): MacroStamp {
  const mins = etMinutes(at);
  if (mins == null) return { window: 'unknown', phase: 'unknown', etMinutes: null };
  const hit = MACRO_WINDOWS.find((w) => mins >= w.start && mins < w.end);
  const phase = hit ? 'in_macro'
    : mins < 2 * 60 + 33 ? 'asia_pre_london'
    : mins < 8 * 60 + 30 ? 'london_post_macro'
    : mins < 16 * 60 ? 'new_york'
    : 'after_hours';
  return { window: hit ? hit.name : 'outside_macro', phase, etMinutes: mins };
}

const num = (v: any): number | null => {
  const n = Number(v);
  return v != null && Number.isFinite(n) && n > 0 ? n : null;
};
export interface AsiaStamp {
  asiaPosition: string;      // above_asia_high | below_asia_low | inside_asia_range | unknown
  vsMidnight: string;        // premium | discount | at_midnight | unknown
  sweepSide: string;         // sweep_high | sweep_low | no_sweep | unknown
  nyBias: string;            // ny_bias_long | ny_bias_short | sweep_unconfirmed | no_sweep | unknown
}
/** Asia H/L + midnight-open stamp. Missing levels = unknown, never no-sweep.
 *  Sweep low in discount (below midnight) = low-of-day → NY bias long;
 *  sweep high in premium = high-of-day → NY bias short. A sweep on the
 *  wrong side of midnight is unconfirmed, not a bias. */
export function asiaRangeStamp(input: {
  price?: number | null; asiaHigh?: number | null;
  asiaLow?: number | null; midnightOpen?: number | null;
  sweptHigh?: boolean | null; sweptLow?: boolean | null;
}): AsiaStamp {
  const price = num(input.price), hi = num(input.asiaHigh);
  const lo = num(input.asiaLow), mid = num(input.midnightOpen);
  const asiaPosition = price == null || hi == null || lo == null ? 'unknown'
    : price > hi ? 'above_asia_high' : price < lo ? 'below_asia_low' : 'inside_asia_range';
  const vsMidnight = price == null || mid == null ? 'unknown'
    : price > mid ? 'premium' : price < mid ? 'discount' : 'at_midnight';
  // Explicit sweep flags win; otherwise derive from price beyond the range.
  let sweepSide: string;
  if (input.sweptLow === true && input.sweptHigh !== true) sweepSide = 'sweep_low';
  else if (input.sweptHigh === true && input.sweptLow !== true) sweepSide = 'sweep_high';
  else if (input.sweptHigh === true && input.sweptLow === true) sweepSide = 'sweep_both';
  else if (asiaPosition === 'below_asia_low') sweepSide = 'sweep_low';
  else if (asiaPosition === 'above_asia_high') sweepSide = 'sweep_high';
  else if (asiaPosition === 'inside_asia_range'
    || (input.sweptHigh === false && input.sweptLow === false)) sweepSide = 'no_sweep';
  else sweepSide = 'unknown';
  const nyBias = sweepSide === 'sweep_low'
      ? (vsMidnight === 'discount' || vsMidnight === 'at_midnight' ? 'ny_bias_long' : vsMidnight === 'premium' ? 'sweep_unconfirmed' : 'unknown')
    : sweepSide === 'sweep_high'
      ? (vsMidnight === 'premium' || vsMidnight === 'at_midnight' ? 'ny_bias_short' : vsMidnight === 'discount' ? 'sweep_unconfirmed' : 'unknown')
    : sweepSide === 'no_sweep' ? 'no_sweep'
    : sweepSide === 'sweep_both' ? 'sweep_unconfirmed'
    : 'unknown';
  return { asiaPosition, vsMidnight, sweepSide, nyBias };
}

/** No-sweep cohort label: only claimable once the 2:33 window has passed
 *  AND levels were actually known. Unknown levels stay unknown. */
export function noSweepCohort(stamp: MacroStamp, asia: AsiaStamp): string {
  if (asia.sweepSide === 'unknown') return 'sweep_unknown';
  if (asia.sweepSide !== 'no_sweep') return asia.sweepSide;
  return stamp.etMinutes != null && stamp.etMinutes >= 3 * 60
    ? 'no_sweep_by_0300_no_trade' : 'no_sweep_yet_window_open';
}

/** NY follow-through: does a NY-session trade direction agree with the
 *  London sweep bias? unknown when no bias was stamped. */
export function nyFollowThrough(direction?: string | null, nyBias?: string | null): string {
  const long = /^(BUY|LONG)/i.test(String(direction || ''));
  const short = /^(SELL|SHORT)/i.test(String(direction || ''));
  if ((!long && !short) || !nyBias || nyBias === 'unknown') return 'unknown';
  if (nyBias === 'no_sweep') return 'traded_no_sweep_day';
  if (nyBias === 'sweep_unconfirmed') return 'traded_unconfirmed_sweep';
  if (nyBias === 'ny_bias_long') return long ? 'with_ny_bias' : 'against_ny_bias';
  if (nyBias === 'ny_bias_short') return short ? 'with_ny_bias' : 'against_ny_bias';
  return 'unknown';
}

let _ensured: Promise<void> | null = null;
export function ensureLondonMacroTables(): Promise<void> {
  if (!_ensured) {
    _ensured = pool.query(`CREATE TABLE IF NOT EXISTS london_macro_stamps (
      id serial PRIMARY KEY, lane text NOT NULL DEFAULT 'fx', symbol text,
      direction text, macro_window text, phase text, asia_high double precision,
      asia_low double precision, midnight_open double precision,
      price double precision, sweep_side text, ny_bias text,
      stamped_at timestamptz NOT NULL DEFAULT now())`)
      .then(() => pool.query(`CREATE INDEX IF NOT EXISTS london_macro_stamps_at ON london_macro_stamps (stamped_at DESC)`))
      .then(() => undefined)
      .catch((e) => { _ensured = null; throw e; });
  }
  return _ensured;
}
/** Warn-only stamp writer for future candidates. Never throws/gates. */
export function stampLondonMacro(input: {
  lane?: string; symbol?: string | null; direction?: string | null;
  at?: Date | string | null; price?: number | null;
  asiaHigh?: number | null; asiaLow?: number | null; midnightOpen?: number | null;
  sweptHigh?: boolean | null; sweptLow?: boolean | null;
}): Promise<void> {
  if (!londonMacroOn()) return Promise.resolve();
  const macro = macroWindowAt(input.at ?? new Date());
  const asia = asiaRangeStamp(input);
  return ensureLondonMacroTables()
    .then(() => pool.query(
      `INSERT INTO london_macro_stamps
         (lane, symbol, direction, macro_window, phase, asia_high, asia_low,
          midnight_open, price, sweep_side, ny_bias)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [input.lane ?? 'fx', input.symbol ?? null, input.direction ?? null,
       macro.window, macro.phase, input.asiaHigh ?? null, input.asiaLow ?? null,
       input.midnightOpen ?? null, input.price ?? null, asia.sweepSide, asia.nyBias]))
    .then(() => undefined).catch(() => {});
}

interface MacroRow extends RulerRow {
  macroWindow: string; phase: string; asia: AsiaStamp; noSweep: string; follow: string;
}
export interface LondonMacroReport {
  /** Lane this read was scoped to; null = legacy aggregate read. */
  lane: string | null;
  /** False for sol/crypto/invalid lanes (no macro source, honest zero). */
  laneApplicable: boolean;
  enabled: boolean; windowDays: number; strategy: string;
  floors: { cell: number; arm: number };
  counts: { fxCloses: number; fxCandidates: number; kalshiStampOnly: number; levelsKnown: number };
  windows: Cell[]; sweepBias: Cell[]; noSweep: Cell[];
  premiumDiscount: Cell[]; asiaPosition: Cell[]; nyFollowThrough: Cell[];
  kalshiWindows: Cell[];
  verdict: string; note: string;
}
const emptyReport = (days: number, lane: string | null = null, laneApplicable = true): LondonMacroReport => ({
  lane, laneApplicable,
  enabled: londonMacroOn(), windowDays: days, strategy: 'london_macro_sweep',
  floors: { cell: MACRO_MIN_CELL, arm: MACRO_MIN_ARM },
  counts: { fxCloses: 0, fxCandidates: 0, kalshiStampOnly: 0, levelsKnown: 0 },
  windows: [], sweepBias: [], noSweep: [], premiumDiscount: [],
  asiaPosition: [], nyFollowThrough: [], kalshiWindows: [],
  verdict: 'No FX closes in window — honest zero, nothing claimed.',
  note: 'shadow only: macro-window + Asia/midnight stamps, sweep→NY-bias + no-sweep cohorts; Kalshi stamp-only; unknown levels stay unknown; LONDON_MACRO=off kills',
});
const ctxNum = (c: Record<string, any>, ...keys: string[]): number | null => {
  for (const k of keys) { const n = num(c[k]); if (n != null) return n; }
  return null;
};
const ctxBool = (c: Record<string, any>, ...keys: string[]): boolean | null => {
  for (const k of keys) {
    if (c[k] === true || c[k] === 'true') return true;
    if (c[k] === false || c[k] === 'false') return false;
  }
  return null;
};

/** Per-user read. Never throws; missing tables = honest zeros. */
export async function getLondonMacro(userId: number, days = 90, lane?: string | null): Promise<LondonMacroReport> {
  const d = Math.max(1, Math.min(180, days));
  const ln = normalizeLane(lane);
  const applicable = !ln.invalid
    && (ln.valid == null || ln.valid === 'fx' || ln.valid === 'kalshi_perp');
  const out = emptyReport(d, ln.requested, applicable);
  if (!applicable) {
    out.verdict = `London Macro has no ${ln.requested} source — honest zero, nothing claimed.`;
  }
  if (!out.enabled || !applicable) return out;
  const rows: MacroRow[] = [];
  const mkRow = (p: Partial<MacroRow> & { at: Date | string | null; asia: AsiaStamp }): MacroRow => {
    const { at, asia, ...rest } = p;
    const macro = macroWindowAt(at);
    return {
      lane: 'fx', strategy: 'london_macro_sweep', symbol: '', direction: '',
      day: '', r: null, regime: 'unknown', session: macro.phase, grade: null,
      entryArm: 'control', macroAlign: 'unknown', trap: null,
      macroWindow: macro.window, phase: macro.phase, asia,
      noSweep: noSweepCohort(macro, asia),
      follow: nyFollowThrough(rest.direction, asia.nyBias), ...rest,
    } as MacroRow;
  };
  if (ln.valid == null || ln.valid === 'fx') try {
    // Entry time ≈ closed_at − holding_minutes (stored entry snapshot row).
    const { rows: fx } = await pool.query(
      `SELECT symbol, direction, realised_rr AS r, entry_price,
              coalesce(strategy_mode,'fx_live') AS strategy,
              (closed_at - make_interval(mins => coalesce(holding_minutes,0))) AS entry_at,
              ((closed_at - make_interval(mins => coalesce(holding_minutes,0)))
                 AT TIME ZONE 'UTC')::date::text AS day
         FROM fx_brain_outcomes
        WHERE user_id=$1 AND closed_at > now() - ($2 || ' days')::interval
          AND realised_rr IS NOT NULL ORDER BY closed_at ASC`, [userId, String(d)]);
    for (const x of fx) rows.push(mkRow({
      strategy: String(x.strategy), symbol: String(x.symbol),
      direction: String(x.direction), day: String(x.day), r: Number(x.r),
      at: x.entry_at, asia: asiaRangeStamp({ price: x.entry_price }),
    }));
  } catch { /* honest zero */ }
  let candidates = 0;
  if (ln.valid == null || ln.valid === 'fx') try {
    const { rows: dec } = await pool.query(
      `SELECT symbol, direction, r_multiple AS r, context, created_at,
              (created_at AT TIME ZONE 'UTC')::date::text AS day
         FROM fx_model_decisions
        WHERE user_id=$1 ${ln.valid === 'fx' ? 'AND engine=$3' : ''}
          AND created_at > now() - ($2 || ' days')::interval
        ORDER BY created_at ASC`, [userId, String(d), ...(ln.valid === 'fx' ? ['fx'] : [])]);
    candidates = dec.length;
    for (const x of dec) {
      if (x.r == null) continue;
      const ctx = (x.context && typeof x.context === 'object') ? x.context : {};
      rows.push(mkRow({
        strategy: 'fx_shadow', symbol: String(x.symbol),
        direction: String(x.direction || ''), day: String(x.day), r: Number(x.r),
        at: x.created_at,
        asia: asiaRangeStamp({
          price: ctxNum(ctx, 'price', 'entry_price', 'entry'),
          asiaHigh: ctxNum(ctx, 'asia_high', 'asiaHigh', 'asian_high'),
          asiaLow: ctxNum(ctx, 'asia_low', 'asiaLow', 'asian_low'),
          midnightOpen: ctxNum(ctx, 'midnight_open', 'midnightOpen', 'ny_midnight_open'),
          sweptHigh: ctxBool(ctx, 'swept_asia_high', 'sweep_high'),
          sweptLow: ctxBool(ctx, 'swept_asia_low', 'sweep_low'),
        }),
      }));
    }
  } catch { /* honest zero */ }

  const deduped = dedupeRulerRows(rows) as MacroRow[];
  out.counts.fxCloses = deduped.length;
  out.counts.fxCandidates = candidates;
  out.counts.levelsKnown = deduped.filter((r) => r.asia.sweepSide !== 'unknown').length;
  out.windows = aggregateCells(deduped, (r) => `fx:${(r as MacroRow).macroWindow}`, MACRO_MIN_CELL);
  out.sweepBias = aggregateCells(deduped, (r) => `fx:${(r as MacroRow).asia.nyBias}`, MACRO_MIN_ARM);
  out.noSweep = aggregateCells(deduped, (r) => `fx:${(r as MacroRow).noSweep}`, MACRO_MIN_ARM);
  out.premiumDiscount = aggregateCells(deduped, (r) => `fx:${(r as MacroRow).asia.vsMidnight}`, MACRO_MIN_CELL);
  out.asiaPosition = aggregateCells(deduped, (r) => `fx:${(r as MacroRow).asia.asiaPosition}`, MACRO_MIN_CELL);
  out.nyFollowThrough = aggregateCells(
    deduped.filter((r) => (r as MacroRow).phase === 'new_york' || (r as MacroRow).macroWindow.startsWith('ny_macro')),
    (r) => `fx:${(r as MacroRow).follow}`, MACRO_MIN_ARM);

  // Kalshi: stamp-only window measurement, no bias transfer assumed.
  // Dropped entirely under the FX tab.
  if (ln.valid == null || ln.valid === 'kalshi_perp') try {
    const { rows: kp } = await pool.query(
      `SELECT strategy, ticker AS symbol, direction, r_multiple AS r, opened_at,
              (opened_at AT TIME ZONE 'UTC')::date::text AS day
         FROM kalshi_perp_shadow_trades
        WHERE user_id=$1 AND status='closed' AND r_multiple IS NOT NULL
          AND coalesce(stats_invalid_reason,'') = ''
          AND closed_at > now() - ($2 || ' days')::interval
        ORDER BY closed_at ASC`, [userId, String(d)]);
    const kRows = dedupeRulerRows(kp.map((x: any) => mkRow({
      lane: 'kalshi_perp', strategy: String(x.strategy), symbol: String(x.symbol),
      direction: String(x.direction), day: String(x.day), r: Number(x.r),
      at: x.opened_at, asia: asiaRangeStamp({}),
    }))) as MacroRow[];
    out.counts.kalshiStampOnly = kRows.length;
    out.kalshiWindows = aggregateCells(kRows,
      (r) => `kalshi_perp:${(r as MacroRow).macroWindow}`, MACRO_MIN_CELL);
  } catch { /* honest zero */ }

  // FX trial registration only from legacy/FX reads — a Kalshi-tab
  // read must not register FX hypotheses.
  if (ln.valid == null || ln.valid === 'fx') try {
    await registerTrial({
      userId, lane: 'fx', strategy: 'london_macro_sweep', kind: 'london_macro',
      variantKey: 'london_macro:asia_sweep_ny_bias',
      hypothesis: 'FX trades aligned with London-macro Asia sweep → NY bias (sweep low in discount = long bias, mirror short) beat against-bias and no-sweep-day trades in shadow',
      sampleTarget: MACRO_MIN_ARM,
      stopRule: 'forward shadow only; no gate/sizing/live use without 50 fresh closes + owner tap',
      params: { windows: MACRO_WINDOWS.map((w) => w.name) },
    });
  } catch { /* feeder never breaks the read */ }

  const withBias = out.nyFollowThrough.find((c) => c.key === 'fx:with_ny_bias');
  out.verdict = !deduped.length
    ? 'No FX closes in window — honest zero, nothing claimed.'
    : out.counts.levelsKnown === 0
      ? `FX closes n=${deduped.length} deduped, macro windows stamped, but Asia/midnight levels known on 0 — sweep/no-sweep cohorts read unknown until candidate stamps land. Window timing alone is measured; bias is not proven either way.`
      : withBias?.meetsFloor
        ? `With-NY-bias cohort floored: n=${withBias.n}, avg ${withBias.avgR}R — shadow evidence only, forward cohort + owner tap before any live talk.`
        : `Levels known on ${out.counts.levelsKnown}/${deduped.length} closes; with-bias cohort ${withBias ? `n=${withBias.n}` : 'n=0'} below ${MACRO_MIN_ARM} floor — no claim yet.`;
  if (ln.valid === 'kalshi_perp') {
    out.verdict = `Kalshi stamp-only: n=${out.counts.kalshiStampOnly} deduped closes window-stamped; FX sweep/NY-bias cohorts are not applicable to this lane — no bias transfer claimed.`;
  }
  return out;
}

export function londonMacroHealth(): { enabled: boolean; strategy: string; floors: LondonMacroReport['floors']; windows: string[]; note: string } {
  return {
    enabled: londonMacroOn(), strategy: 'london_macro_sweep',
    floors: { cell: MACRO_MIN_CELL, arm: MACRO_MIN_ARM },
    windows: MACRO_WINDOWS.map((w) => w.name),
    note: 'London Macro shadow: 2:33 ET window + Asia H/L + midnight premium/discount stamps, sweep→NY-bias + no-sweep cohorts, Kalshi stamp-only — read-only, LONDON_MACRO=off kills',
  };
}
