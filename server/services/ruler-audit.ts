// ─────────────────────────────────────────────────────────────────────────────
// RULER SHADOW AUDIT PACK (2026-12-25, Chris's tap: "Build all 7").
// Seven research rulers measured against FX + Kalshi perp, shadow/read-only:
//  1 regime+session stamp matrix   2 Win-Mind grade separation
//  3 entry-method arms             4 DXY/macro contradiction (warn-only)
//  5 failed-setup investigator     6 hypothesis feeder -> trial registry
//  7 Asian/overnight session shadow
// Stamps are DERIVED at read from durable entry context already stored
// (fx_brain_outcomes session/hold_regime/adx/grade; kalshi context
// h1/h4/atr/session/grade; fx_model_decisions counterfactuals) so history
// counts from day one — no backfill invented, unknown stays 'unknown'.
// DXY trend was never stored: alignment reads 'unknown' until a macro
// stamp lands via stampMacroAlignment (warn-only, never a gate).
// NEVER moves a threshold/gate/live flag; rescue 88 untouched.
// Kill switch: RULER_AUDIT=off.
//
// LANE SEPARATION (Dec 29): optional lane (fx|kalshi_perp|sol|crypto).
// Undefined = legacy FX+Kalshi aggregate, unchanged. lane=fx counts
// only fx_brain_outcomes + fx_model_decisions engine='fx' rows (the
// table also holds engine='crypto' shadow rows — excluded under the
// FX tab; legacy reads keep the old unfiltered behavior).
// lane=kalshi_perp counts only kalshi_perp_shadow_trades (+context);
// blocked counterfactuals are an FX source and read zero there.
// sol/crypto/invalid have no ruler source: honest zero +
// laneApplicable:false, no queries, no trial registration, never an
// aggregate fallback. hypotheses.trialsSearched/deflatedZcrit stay
// GLOBAL by design (multiple-testing deflation counts every searched
// trial, not one lane's) — the one truly-global number left.
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';
import { classifyRegime } from './win-mind';
import { deflatedZcrit, registerTrial, countTrials } from './experiment-registry';

export const rulerAuditOn = (): boolean => process.env.RULER_AUDIT !== 'off';
export const RULER_MIN_CELL = 30;      // matrix cell floor before any claim
export const RULER_MIN_ARM = 50;       // entry-arm verdict floor (per arm)
export const RULER_GRADE_SEP_R = 0.2;  // A must beat C by this to "work"

export type RulerLane = 'fx' | 'kalshi_perp';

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

export interface RulerRow {
  lane: RulerLane; strategy: string; symbol: string; direction: string;
  day: string; r: number | null; regime: string; session: string;
  grade: string | null; entryArm: string; macroAlign: string;
  trap: string | null; blocked?: boolean;
}
const r3 = (v: number | null) => (v == null ? null : Math.round(v * 1000) / 1000);
const winsor = (r: number) => Math.max(-2, Math.min(5, r));

/**
 * FX session slug on the CANONICAL clock (server/utils/session.ts):
 * Asian 00-07 · London 07-13 · New York 13-20 · Late NY 20-24 UTC.
 * The UTC hour WINS over stored labels — the old fallback (London
 * 07-12 / overlap 12-16 / NY 16-21 / else asian 21-07) polluted the
 * Asian cell with Late NY, and stored fx-models labels carry the same
 * pollution ('Asian' = 21-07, 'London/NY overlap' = 12-16). Stored
 * labels only apply when no hour is known; 'overlap' with no hour
 * stays london_ny_overlap (12-16 spans London+NY, cannot split).
 * Read-only audit labeling — no live gate reads this.
 */
export function fxSession(hourUtc: number | null | undefined, stored?: string | null): string {
  if (hourUtc != null && Number.isFinite(Number(hourUtc))) {
    const h = ((Math.floor(Number(hourUtc)) % 24) + 24) % 24;
    return h < 7 ? 'asian' : h < 13 ? 'london' : h < 20 ? 'new_york' : 'late_ny';
  }
  if (stored) {
    const s = stored.toLowerCase();
    if (s.includes('overlap')) return 'london_ny_overlap';
    if (s.includes('late')) return 'late_ny';
    if (s.includes('london')) return 'london';
    if (s.includes('new york') || s.includes('ny')) return 'new_york';
    if (s.includes('asian') || s.includes('asia') || s.includes('tokyo')) return 'asian';
  }
  return 'unknown';
}
/** Kalshi perp session on the same canonical boundaries. */
export function kalshiSession(hourUtc: number | null | undefined): string {
  if (hourUtc == null || !Number.isFinite(Number(hourUtc))) return 'unknown';
  const h = ((Math.floor(Number(hourUtc)) % 24) + 24) % 24;
  if (h < 7) return 'asian_overnight';
  if (h < 13) return 'london_overnight';
  if (h < 20) return 'us_hours';
  return 'late_ny_overnight';
}
export function fxRegime(holdRegime?: string | null, adx?: number | null): string {
  const s = String(holdRegime || '').toLowerCase();
  if (s.includes('trend')) return 'trend';
  if (s.includes('volatil')) return 'high_vol';
  if (s.includes('rang')) return 'range';
  const a = Number(adx);
  if (Number.isFinite(a) && a > 0) return a >= 25 ? 'trend' : a < 20 ? 'range' : 'transition';
  return 'unknown';
}
/** USD exposure sign of an FX trade: +1 long USD, -1 short USD, 0 neither. */
export function usdExposure(symbol: string, direction: string): number {
  const sym = String(symbol || '').toUpperCase().replace(/[^A-Z]/g, '');
  const long = /^(BUY|LONG)/i.test(String(direction || ''));
  if (sym.startsWith('USD')) return long ? 1 : -1;
  if (sym.endsWith('USD')) return long ? -1 : 1;
  return 0;
}
/** Warn-only DXY alignment: aligned/contradicted/unknown. Never blocks. */
export function macroAlignment(symbol: string, direction: string, dxyTrend?: string | null): string {
  const exp = usdExposure(symbol, direction);
  const t = String(dxyTrend || '').toUpperCase();
  if (!exp || (t !== 'UP' && t !== 'DOWN')) return 'unknown';
  return (t === 'UP') === (exp > 0) ? 'aligned' : 'contradicted';
}
export function normalizeEntryArm(raw?: string | null): string {
  const s = String(raw || '').toLowerCase();
  if (!s || s === 'parent' || s === 'v0' || s === 'control') return 'control';
  if (s.includes('pullback') || s === 'v3') return 'pullback';
  if (s.includes('retest')) return 'retest';
  if (s.includes('breakout') || s.includes('confirm') || s === 'v1') return 'breakout_close';
  return s;
}
export function trapType(raw?: string | null): string | null {
  const s = String(raw || '').toLowerCase();
  if (!s) return null;
  if (s.includes('chase')) return 'chase_false_breakout';
  if (s.includes('mtf')) return 'mtf_opposed';
  if (s.includes('smc') || s.includes('pass')) return 'smc_pass_veto';
  if (s.includes('h4')) return 'h4_conflict';
  if (s.includes('range')) return 'range_day';
  if (s.includes('stale')) return 'stale_entry';
  if (s.includes('spread')) return 'wide_spread';
  if (s.includes('news')) return 'news_window';
  return s;
}

/** Dedupe lane/strategy/symbol/direction/day, first wins — same move once. */
export function dedupeRulerRows(rows: RulerRow[]): RulerRow[] {
  const seen = new Set<string>(); const out: RulerRow[] = [];
  for (const row of rows) {
    const k = [row.lane, row.strategy, row.symbol.toUpperCase(), row.direction.toUpperCase(), row.day].join('|');
    if (seen.has(k)) continue;
    seen.add(k); out.push(row);
  }
  return out;
}
export interface Cell { key: string; n: number; wins: number; winRate: number | null; avgR: number | null; meetsFloor: boolean }
export function aggregateCells(rows: RulerRow[], keyOf: (r: RulerRow) => string, floor = RULER_MIN_CELL): Cell[] {
  const map = new Map<string, number[]>();
  for (const row of rows) {
    if (row.r == null || !Number.isFinite(row.r)) continue;
    const k = keyOf(row);
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(winsor(row.r));
  }
  return Array.from(map.entries()).map(([key, rs]) => ({
    key, n: rs.length, wins: rs.filter((r) => r > 0).length,
    winRate: r3(rs.filter((r) => r > 0).length / rs.length),
    avgR: r3(rs.reduce((a, b) => a + b, 0) / rs.length),
    meetsFloor: rs.length >= floor,
  })).sort((a, b) => b.n - a.n);
}

/** Grade separation: working only if A and C both clear floor and A-C>=0.2R. */
export function gradeSeparation(rows: RulerRow[]): {
  grades: Cell[]; aMinusC: number | null; working: boolean; verdict: string;
} {
  const grades = aggregateCells(rows.filter((r) => r.grade), (r) => `${r.lane}:${String(r.grade).toUpperCase()}`);
  const a = grades.filter((g) => g.key.endsWith(':A'));
  const c = grades.filter((g) => g.key.endsWith(':C'));
  const poolAvg = (cells: Cell[]) => {
    const n = cells.reduce((s, x) => s + x.n, 0);
    return n ? { n, avgR: cells.reduce((s, x) => s + (x.avgR ?? 0) * x.n, 0) / n } : { n: 0, avgR: null as number | null };
  };
  const pa = poolAvg(a), pc = poolAvg(c);
  const aMinusC = pa.avgR != null && pc.avgR != null ? r3(pa.avgR - pc.avgR) : null;
  const working = pa.n >= RULER_MIN_CELL && pc.n >= RULER_MIN_CELL && aMinusC != null && aMinusC >= RULER_GRADE_SEP_R;
  return {
    grades, aMinusC, working,
    verdict: working
      ? `Grades separate: A beats C by ${aMinusC}R (A n=${pa.n}, C n=${pc.n}) — label earns trust, still shadow until forward proof.`
      : `Grades do NOT separate yet: A−C = ${aMinusC == null ? 'unknown' : aMinusC + 'R'} (A n=${pa.n}, C n=${pc.n}, need n>=${RULER_MIN_CELL} each and A−C>=${RULER_GRADE_SEP_R}R). Grade is a label, not a filter.`,
  };
}

/** Hypotheses from floored matrix cells only — thin cells never feed. */
export function hypothesesFromCells(cells: Cell[]): Array<{ key: string; hypothesis: string; n: number; avgR: number }> {
  return cells.filter((c) => c.meetsFloor && c.avgR != null && Math.abs(c.avgR) >= 0.2)
    .map((c) => ({
      key: c.key, n: c.n, avgR: c.avgR as number,
      hypothesis: `${c.key} averaged ${c.avgR}R over ${c.n} deduped closes — forward-test this cell in shadow before any gate/sizing use.`,
    }));
}

let _ensured: Promise<void> | null = null;
export function ensureRulerTables(): Promise<void> {
  if (!_ensured) {
    _ensured = pool.query(`CREATE TABLE IF NOT EXISTS ruler_macro_stamps (
      id serial PRIMARY KEY, lane text NOT NULL, symbol text NOT NULL,
      dxy_trend text, btc_trend text, stamped_at timestamptz NOT NULL DEFAULT now())`)
      .then(() => pool.query(`CREATE INDEX IF NOT EXISTS ruler_macro_stamps_at ON ruler_macro_stamps (stamped_at DESC)`))
      .then(() => undefined)
      .catch((e) => { _ensured = null; throw e; });
  }
  return _ensured;
}
/** Warn-only macro stamp writer for future entries. Never throws, never gates. */
export function stampMacroAlignment(lane: string, symbol: string, dxyTrend?: string | null, btcTrend?: string | null): Promise<void> {
  if (!rulerAuditOn()) return Promise.resolve();
  return ensureRulerTables()
    .then(() => pool.query(
      `INSERT INTO ruler_macro_stamps (lane, symbol, dxy_trend, btc_trend) VALUES ($1,$2,$3,$4)`,
      [lane, symbol, dxyTrend ?? null, btcTrend ?? null]))
    .then(() => undefined).catch(() => {});
}

export interface RulerAuditReport {
  /** Lane this read was scoped to; null = legacy aggregate read. */
  lane: string | null;
  /** False for sol/crypto/invalid lanes (no ruler source, honest zero). */
  laneApplicable: boolean;
  enabled: boolean; windowDays: number; dedupe: string;
  floors: { cell: number; arm: number; gradeSepR: number };
  counts: { fx: number; kalshiPerp: number; blockedCounterfactuals: number };
  regimeSessionMatrix: Cell[];          // 1
  gradeSeparation: ReturnType<typeof gradeSeparation>; // 2
  entryArms: Cell[];                    // 3 (floor 50/arm)
  macro: { cells: Cell[]; note: string }; // 4 warn-only
  failedSetups: Cell[];                 // 5 trap-type counterfactuals
  hypotheses: { candidates: ReturnType<typeof hypothesesFromCells>; registered: number; trialsSearched: number; deflatedZcrit: number | null; note: string }; // 6
  asianOvernight: Cell[];               // 7
}
const emptyReport = (days: number, lane: string | null = null, laneApplicable = true): RulerAuditReport => ({
  lane, laneApplicable,
  enabled: rulerAuditOn(), windowDays: days,
  dedupe: 'lane/strategy/symbol/direction/day, first row wins; R winsorized [-2,+5]',
  floors: { cell: RULER_MIN_CELL, arm: RULER_MIN_ARM, gradeSepR: RULER_GRADE_SEP_R },
  counts: { fx: 0, kalshiPerp: 0, blockedCounterfactuals: 0 },
  regimeSessionMatrix: [], gradeSeparation: gradeSeparation([]), entryArms: [],
  macro: { cells: [], note: 'warn-only stamp; unknown until macro stamps land — never a block' },
  failedSetups: [], hypotheses: { candidates: [], registered: 0, trialsSearched: 0, deflatedZcrit: null, note: 'floored cells only, registered as trials so the bar deflates' },
  asianOvernight: [],
});

/** Per-user read. Never throws; missing tables = honest zeros. */
export async function getRulerAudit(userId: number, days = 90, lane?: string | null): Promise<RulerAuditReport> {
  const d = Math.max(1, Math.min(180, days));
  const ln = normalizeLane(lane);
  const applicable = !ln.invalid
    && (ln.valid == null || ln.valid === 'fx' || ln.valid === 'kalshi_perp');
  const out = emptyReport(d, ln.requested, applicable);
  if (!out.enabled || !applicable) return out;
  const rows: RulerRow[] = []; const blocked: RulerRow[] = [];
  if (ln.valid == null || ln.valid === 'fx') try {
    const { rows: fx } = await pool.query(
      `SELECT symbol, direction, realised_rr AS r, session, hour_utc, hold_regime,
              adx_value, confluence_grade, coalesce(strategy_mode,'fx_live') AS strategy,
              (closed_at AT TIME ZONE 'UTC')::date::text AS day
         FROM fx_brain_outcomes
        WHERE user_id=$1 AND closed_at > now() - ($2 || ' days')::interval
          AND realised_rr IS NOT NULL ORDER BY closed_at ASC`, [userId, String(d)]);
    for (const x of fx) rows.push({
      lane: 'fx', strategy: String(x.strategy), symbol: String(x.symbol), direction: String(x.direction),
      day: String(x.day), r: Number(x.r), regime: fxRegime(x.hold_regime, x.adx_value),
      session: fxSession(x.hour_utc, x.session), grade: x.confluence_grade ?? null,
      entryArm: 'control', macroAlign: 'unknown', trap: null,
    });
  } catch { /* honest zero */ }
  if (ln.valid == null || ln.valid === 'kalshi_perp') try {
    const { rows: kp } = await pool.query(
      `SELECT t.strategy, t.ticker AS symbol, t.direction, t.r_multiple AS r,
              t.variant_id, c.h1_trend, c.h4_trend, c.atr_pct, c.hour_utc,
              coalesce(c.grade_v2, c.setup_grade) AS grade,
              (t.closed_at AT TIME ZONE 'UTC')::date::text AS day
         FROM kalshi_perp_shadow_trades t
         LEFT JOIN kalshi_perp_shadow_context c ON c.trade_id = t.id
        WHERE t.user_id=$1 AND t.status='closed' AND t.r_multiple IS NOT NULL
          AND coalesce(t.stats_invalid_reason,'') = ''
          AND t.closed_at > now() - ($2 || ' days')::interval
        ORDER BY t.closed_at ASC`, [userId, String(d)]);
    for (const x of kp) rows.push({
      lane: 'kalshi_perp', strategy: String(x.strategy), symbol: String(x.symbol), direction: String(x.direction),
      day: String(x.day), r: Number(x.r),
      regime: classifyRegime({ h1Trend: x.h1_trend, h4Trend: x.h4_trend, atrPct: x.atr_pct }),
      session: kalshiSession(x.hour_utc), grade: x.grade ?? null,
      entryArm: normalizeEntryArm(x.variant_id), macroAlign: 'unknown', trap: null,
    });
  } catch { /* honest zero */ }
  if (ln.valid == null || ln.valid === 'fx') try {
    // Failed-setup investigator + FX entry arms from resolved counterfactuals.
    const { rows: dec } = await pool.query(
      `SELECT symbol, direction, r_multiple AS r, session, model AS strategy, setup,
              context, mode, (created_at AT TIME ZONE 'UTC')::date::text AS day,
              extract(hour FROM created_at AT TIME ZONE 'UTC')::int AS hour_utc
         FROM fx_model_decisions
        WHERE user_id=$1 ${ln.valid === 'fx' ? 'AND engine=$3' : ''}
          AND r_multiple IS NOT NULL
          AND upper(coalesce(result,'')) IN ('WIN','LOSS','EXPIRED')
          AND created_at > now() - ($2 || ' days')::interval
        ORDER BY created_at ASC`, [userId, String(d), ...(ln.valid === 'fx' ? ['fx'] : [])]);
    for (const x of dec) {
      const ctx = (x.context && typeof x.context === 'object') ? x.context : {};
      const row: RulerRow = {
        lane: 'fx', strategy: String(x.strategy || 'fx_shadow'), symbol: String(x.symbol),
        direction: String(x.direction || ''), day: String(x.day), r: Number(x.r),
        regime: fxRegime(ctx.regime ?? ctx.hold_regime, ctx.adx ?? null),
        session: fxSession(x.hour_utc, x.session), grade: ctx.grade ?? null,
        entryArm: normalizeEntryArm(ctx.entry_method ?? ctx.entry_arm ?? x.setup),
        macroAlign: macroAlignment(String(x.symbol), String(x.direction || ''), ctx.dxy_trend ?? null),
        trap: trapType(ctx.guard ?? ctx.trap ?? null), blocked: String(x.mode) === 'blocked',
      };
      if (row.blocked) blocked.push(row); else rows.push(row);
    }
  } catch { /* honest zero */ }

  const deduped = dedupeRulerRows(rows);
  const dedupedBlocked = dedupeRulerRows(blocked);
  out.counts = {
    fx: deduped.filter((r) => r.lane === 'fx').length,
    kalshiPerp: deduped.filter((r) => r.lane === 'kalshi_perp').length,
    blockedCounterfactuals: dedupedBlocked.length,
  };
  out.regimeSessionMatrix = aggregateCells(deduped, (r) => `${r.lane}:${r.strategy}:${r.regime}:${r.session}`);
  out.gradeSeparation = gradeSeparation(deduped);
  out.entryArms = aggregateCells(deduped, (r) => `${r.lane}:${r.entryArm}`, RULER_MIN_ARM);
  out.macro.cells = aggregateCells(deduped, (r) => `${r.lane}:${r.macroAlign}`);
  out.failedSetups = aggregateCells(dedupedBlocked, (r) => `fx:${r.trap ?? 'unknown'}`);
  out.asianOvernight = aggregateCells(
    deduped.filter((r) => r.session === 'asian' || r.session === 'asian_overnight'),
    (r) => `${r.lane}:${r.strategy}:${r.session}`);

  // 6 hypothesis feeder: floored cells -> registered trials (idempotent).
  const candidates = hypothesesFromCells(out.regimeSessionMatrix);
  let registered = 0;
  for (const h of candidates.slice(0, 20)) {
    try {
      const [lane, strategy] = h.key.split(':');
      if (await registerTrial({
        userId, lane, strategy, kind: 'ruler_hypothesis', variantKey: h.key,
        hypothesis: h.hypothesis, sampleTarget: 50,
        stopRule: 'forward shadow only; no gate/sizing/live use without 50 fresh closes + owner tap',
        params: { cell: h.key, n: h.n, avgR: h.avgR },
      })) registered++;
    } catch { /* feeder never breaks the read */ }
  }
  // Global on purpose: deflation counts every trial ever searched,
  // across lanes — scoping it to one tab would lower the bar.
  const trials = await countTrials(userId).catch(() => 0);
  out.hypotheses = {
    candidates, registered, trialsSearched: trials,
    deflatedZcrit: trials > 0 ? r3(deflatedZcrit(trials)) : null,
    note: 'floored cells only (n>=30, |avgR|>=0.2R), registered as trials so significance deflates with search count',
  };
  return out;
}

/** Compact health view (platform glance, no per-user cells). */
export function rulerAuditHealth(): { enabled: boolean; lanes: string[]; floors: RulerAuditReport['floors']; note: string } {
  return {
    enabled: rulerAuditOn(), lanes: ['fx', 'kalshi_perp'],
    floors: { cell: RULER_MIN_CELL, arm: RULER_MIN_ARM, gradeSepR: RULER_GRADE_SEP_R },
    note: 'shadow audit pack: regime/session matrix, grade separation, entry arms, macro warn, failed setups, hypothesis feeder, asian/overnight — read-only, RULER_AUDIT=off kills',
  };
}
