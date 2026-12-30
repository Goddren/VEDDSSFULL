// ─────────────────────────────────────────────────────────────────────────────
// GOLD A+ CHECKLIST SHADOW PACK (2026-12-25, Chris's tap).
// @goldhunter_ict A+ Continuation model as ruler vs VEDD gold:
//  HTF bias → 15m order flow → HTF key level → 1st liquidity sweep →
//  1m order-flow shift → 2nd stop hunt/SMT → LTF key level →
//  IFVG/Breaker/OB confirmation → stop → 1:2 target. Sequence in order.
// Shadow/read-only: 10-item scorer on XAUUSD candidates/closes, cohort by
// score band + per-item, sweep→shift→hunt→IFVG state machine as shadow
// strategy `gold_continuation` (registered trial, 50-close screen),
// SMT divergence warn-only stamp, 1m-confirmation entry arm, Telegram
// Gold signal checklist-grade hook. Derived at read from stored context
// (fx_brain_outcomes / fx_model_decisions / telegram_signals); items never
// stored read 'unknown', never invented as present/missing.
// NEVER moves a gate/threshold/live flag; rescue 88 untouched.
// Kill switch: GOLD_APLUS=off.
//
// LANE SEPARATION (Dec 29): optional lane (fx|kalshi_perp|sol|crypto).
// Gold A+ is an FX-lane pack (XAUUSD closes/candidates + Telegram gold
// signals, which are FX-lane). Undefined = legacy read unchanged.
// lane=fx counts only fx_brain_outcomes XAU rows + fx_model_decisions
// engine='fx' XAU rows (engine='crypto' shadow rows excluded) +
// telegram_signals. Any other/invalid lane: honest zero +
// laneApplicable:false, no queries, no trial registration, never an
// aggregate fallback.
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';
import { aggregateCells, type Cell, type RulerRow } from './ruler-audit';
import { registerTrial } from './experiment-registry';

export const goldAplusOn = (): boolean => process.env.GOLD_APLUS !== 'off';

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

export const GOLD_MIN_CELL = 30;
export const GOLD_MIN_ARM = 50; // gold_continuation / 1m arm screen floor

export const GOLD_CHECKLIST = [
  'htf_bias', 'm15_order_flow', 'htf_key_level', 'first_sweep',
  'm1_shift', 'second_hunt_smt', 'ltf_key_level', 'ifvg_confirmation',
  'stop_defined', 'target_1to2',
] as const;
export type GoldItem = typeof GOLD_CHECKLIST[number];
export type ItemState = 'present' | 'missing' | 'unknown';

export interface GoldChecklistInput {
  direction?: string | null;
  htfAligned?: boolean | null;
  smcVerdict?: string | null;
  ictMacroValid?: boolean | null;
  timeframe?: string | null;
  plannedRr?: number | null;
  entry?: number | null; stop?: number | null; target?: number | null;
  context?: Record<string, any> | null;
}
const boolItem = (v: any): ItemState =>
  v === true || v === 'true' || v === 1 ? 'present'
    : v === false || v === 'false' || v === 0 ? 'missing' : 'unknown';
const ctxBool = (c: Record<string, any>, ...keys: string[]): ItemState => {
  for (const k of keys) if (c[k] !== undefined && c[k] !== null) return boolItem(c[k]);
  return 'unknown';
};

/** 10-item A+ scorer. Unknown stays unknown — score counts present only. */
export function scoreGoldChecklist(input: GoldChecklistInput): {
  items: Record<GoldItem, ItemState>; score: number; known: number; band: string;
} {
  const c = (input.context && typeof input.context === 'object') ? input.context : {};
  const smc = String(input.smcVerdict ?? c.smc_verdict ?? c.smc ?? '').toUpperCase();
  const rr = input.plannedRr != null && Number.isFinite(Number(input.plannedRr))
    ? Number(input.plannedRr)
    : (input.entry != null && input.stop != null && input.target != null
        && Number(input.entry) !== Number(input.stop))
      ? Math.abs(Number(input.target) - Number(input.entry)) / Math.abs(Number(input.entry) - Number(input.stop))
      : null;
  const items: Record<GoldItem, ItemState> = {
    htf_bias: input.htfAligned != null ? boolItem(input.htfAligned)
      : ctxBool(c, 'htf_bias', 'htf_aligned', 'htfAligned'),
    m15_order_flow: ctxBool(c, 'm15_order_flow', 'order_flow_15m') !== 'unknown'
      ? ctxBool(c, 'm15_order_flow', 'order_flow_15m')
      : smc ? (smc.includes('PASS') ? 'missing' : 'present')
      : String(input.timeframe ?? '').toUpperCase() === 'M15' ? 'present' : 'unknown',
    htf_key_level: ctxBool(c, 'htf_key_level', 'key_level_htf', 'at_key_level'),
    first_sweep: ctxBool(c, 'first_sweep', 'liquidity_sweep', 'sweep'),
    m1_shift: ctxBool(c, 'm1_shift', 'order_flow_shift_1m', 'shift_1m'),
    second_hunt_smt: ctxBool(c, 'second_hunt', 'second_stop_hunt', 'smt', 'smt_divergence'),
    ltf_key_level: ctxBool(c, 'ltf_key_level', 'key_level_ltf'),
    ifvg_confirmation: ctxBool(c, 'ifvg', 'ifvg_confirmation', 'breaker', 'order_block', 'ob_confirmation'),
    stop_defined: input.stop != null && Number.isFinite(Number(input.stop)) && Number(input.stop) > 0
      ? 'present' : ctxBool(c, 'stop_defined'),
    target_1to2: rr == null ? 'unknown' : rr >= 2 ? 'present' : 'missing',
  };
  const vals = Object.values(items);
  const score = vals.filter((v) => v === 'present').length;
  const known = vals.filter((v) => v !== 'unknown').length;
  // Band only claims A+ when enough items are actually known.
  const band = known < 5 ? 'insufficient_known'
    : score >= 8 ? 'aplus_8plus' : score >= 5 ? 'mid_5_7' : 'low_under5';
  return { items, score, known, band };
}

export const GOLD_SEQUENCE = ['sweep', 'shift', 'second_hunt', 'ifvg'] as const;
/** Sweep→shift→second-hunt→IFVG state machine: order matters, an
 *  out-of-order event never advances the sequence. */
export function goldSequenceState(events: Array<string | null | undefined>): {
  stage: string; completed: string[]; complete: boolean;
} {
  const norm = (e: string) => {
    const s = e.toLowerCase();
    if (s.includes('ifvg') || s.includes('breaker') || s.includes('inversion')) return 'ifvg';
    if (s.includes('second') || s.includes('hunt') || s.includes('smt')) return 'second_hunt';
    if (s.includes('shift') || s.includes('mss') || s.includes('choch')) return 'shift';
    if (s.includes('sweep') || s.includes('grab')) return 'sweep';
    return s;
  };
  const completed: string[] = [];
  for (const raw of events) {
    if (!raw) continue;
    const e = norm(String(raw));
    if (e === GOLD_SEQUENCE[completed.length]) completed.push(e);
  }
  return {
    completed, complete: completed.length === GOLD_SEQUENCE.length,
    stage: completed.length === GOLD_SEQUENCE.length ? 'complete'
      : completed.length === 0 ? 'waiting_sweep' : `waiting_${GOLD_SEQUENCE[completed.length]}`,
  };
}

/** SMT warn-only: gold long wants silver up / DXY down (mirror short).
 *  aligned | divergent | unknown. Never a block. */
export function smtAlignment(direction?: string | null, xagTrend?: string | null, dxyTrend?: string | null): string {
  const long = /^(BUY|LONG)/i.test(String(direction || ''));
  const short = /^(SELL|SHORT)/i.test(String(direction || ''));
  if (!long && !short) return 'unknown';
  const votes: boolean[] = [];
  const xag = String(xagTrend || '').toUpperCase();
  const dxy = String(dxyTrend || '').toUpperCase();
  if (xag === 'UP' || xag === 'DOWN') votes.push((xag === 'UP') === long);
  if (dxy === 'UP' || dxy === 'DOWN') votes.push((dxy === 'DOWN') === long);
  if (!votes.length) return 'unknown';
  return votes.every(Boolean) ? 'aligned' : votes.some(Boolean) ? 'mixed' : 'divergent';
}

export function goldEntryArm(raw?: string | null): string {
  const s = String(raw || '').toLowerCase();
  if (s.includes('1m') || s.includes('m1')) return 'm1_shift_confirm';
  if (s.includes('retest')) return 'retest';
  if (s.includes('pullback')) return 'pullback';
  return 'm15_control';
}

/** Telegram Gold checklist-grade hook: grade a parsed signal against the
 *  10 items from what the signal itself carries; market-context items the
 *  message cannot prove stay unknown until stamped at grading time. */
export function gradeTelegramSignal(sig: {
  direction?: string | null; entry?: number | null;
  stopLoss?: number | null; takeProfit?: number | null;
  context?: Record<string, any> | null;
}): ReturnType<typeof scoreGoldChecklist> & { rr: number | null } {
  const scored = scoreGoldChecklist({
    direction: sig.direction, entry: sig.entry, stop: sig.stopLoss,
    target: sig.takeProfit, context: sig.context ?? null,
  });
  const rr = sig.entry != null && sig.stopLoss != null && sig.takeProfit != null
    && Number(sig.entry) !== Number(sig.stopLoss)
    ? Math.round(Math.abs(Number(sig.takeProfit) - Number(sig.entry))
        / Math.abs(Number(sig.entry) - Number(sig.stopLoss)) * 100) / 100
    : null;
  return { ...scored, rr };
}

let _ensured: Promise<void> | null = null;
export function ensureGoldTables(): Promise<void> {
  if (!_ensured) {
    _ensured = pool.query(`CREATE TABLE IF NOT EXISTS gold_aplus_stamps (
      id serial PRIMARY KEY, symbol text NOT NULL DEFAULT 'XAUUSD',
      direction text, sequence_events jsonb, xag_trend text, dxy_trend text,
      smt text, checklist jsonb, stamped_at timestamptz NOT NULL DEFAULT now())`)
      .then(() => pool.query(`CREATE INDEX IF NOT EXISTS gold_aplus_stamps_at ON gold_aplus_stamps (stamped_at DESC)`))
      .then(() => undefined)
      .catch((e) => { _ensured = null; throw e; });
  }
  return _ensured;
}
/** Warn-only stamp writer for future gold candidates. Never throws/gates. */
export function stampGoldCandidate(input: {
  direction?: string | null; sequenceEvents?: string[];
  xagTrend?: string | null; dxyTrend?: string | null;
  checklist?: GoldChecklistInput;
}): Promise<void> {
  if (!goldAplusOn()) return Promise.resolve();
  const smt = smtAlignment(input.direction, input.xagTrend, input.dxyTrend);
  const checklist = input.checklist ? scoreGoldChecklist(input.checklist) : null;
  return ensureGoldTables()
    .then(() => pool.query(
      `INSERT INTO gold_aplus_stamps (direction, sequence_events, xag_trend, dxy_trend, smt, checklist)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [input.direction ?? null, JSON.stringify(input.sequenceEvents ?? []),
       input.xagTrend ?? null, input.dxyTrend ?? null, smt,
       checklist ? JSON.stringify(checklist) : null]))
    .then(() => undefined).catch(() => {});
}

interface GoldRow extends RulerRow {
  band: string; score: number; known: number;
  items: Record<GoldItem, ItemState>; sequenceComplete: boolean; smt: string;
}
export interface GoldAplusReport {
  /** Lane this read was scoped to; null = legacy aggregate read. */
  lane: string | null;
  /** Gold A+ is FX-only — false (honest zero) for any non-fx/invalid lane. */
  laneApplicable: boolean;
  enabled: boolean; windowDays: number; strategy: string;
  floors: { cell: number; arm: number };
  counts: { goldCloses: number; goldCandidates: number; telegramSignals: number; telegramGraded: number };
  bands: Cell[]; perItem: Cell[]; sequence: Cell[]; smt: Cell[]; entryArms: Cell[];
  telegram: { byStatus: Record<string, number>; bands: Record<string, number>; note: string };
  verdict: string; note: string;
}
const emptyReport = (days: number, lane: string | null = null, laneApplicable = true): GoldAplusReport => ({
  lane, laneApplicable,
  enabled: goldAplusOn(), windowDays: days, strategy: 'gold_continuation',
  floors: { cell: GOLD_MIN_CELL, arm: GOLD_MIN_ARM },
  counts: { goldCloses: 0, goldCandidates: 0, telegramSignals: 0, telegramGraded: 0 },
  bands: [], perItem: [], sequence: [], smt: [], entryArms: [],
  telegram: { byStatus: {}, bands: {}, note: 'checklist grade hooks each parsed signal; first graded signal is proof' },
  verdict: 'No gold closes in window — honest zero, nothing claimed.',
  note: 'shadow only: scorer + gold_continuation sequence + SMT warn + 1m arm; unknown items stay unknown; GOLD_APLUS=off kills',
});

/** Per-user read. Never throws; missing tables = honest zeros. */
export async function getGoldAplus(userId: number, days = 90, lane?: string | null): Promise<GoldAplusReport> {
  const d = Math.max(1, Math.min(180, days));
  const ln = normalizeLane(lane);
  const applicable = !ln.invalid && (ln.valid == null || ln.valid === 'fx');
  const out = emptyReport(d, ln.requested, applicable);
  if (!applicable) {
    out.verdict = `Gold A+ is an FX-lane pack — no ${ln.requested} source; honest zero, nothing claimed.`;
  }
  if (!out.enabled || !applicable) return out;
  const rows: GoldRow[] = [];
  const mkRow = (p: Partial<GoldRow> & { checklist: ReturnType<typeof scoreGoldChecklist> }): GoldRow => ({
    lane: 'fx', strategy: 'gold_continuation', symbol: 'XAUUSD', direction: '',
    day: '', r: null, regime: 'unknown', session: 'unknown', grade: null,
    entryArm: 'm15_control', macroAlign: 'unknown', trap: null,
    band: p.checklist.band, score: p.checklist.score, known: p.checklist.known,
    items: p.checklist.items, sequenceComplete: false, smt: 'unknown', ...p,
  } as GoldRow);
  try {
    const { rows: fx } = await pool.query(
      `SELECT direction, realised_rr AS r, timeframe, htf_aligned, smc_verdict,
              ict_macro_valid, planned_rr, entry_price, stop_loss, take_profit,
              (closed_at AT TIME ZONE 'UTC')::date::text AS day
         FROM fx_brain_outcomes
        WHERE user_id=$1 AND upper(symbol) LIKE 'XAU%'
          AND closed_at > now() - ($2 || ' days')::interval
          AND realised_rr IS NOT NULL ORDER BY closed_at ASC`, [userId, String(d)]);
    for (const x of fx) rows.push(mkRow({
      direction: String(x.direction), day: String(x.day), r: Number(x.r),
      checklist: scoreGoldChecklist({
        direction: x.direction, htfAligned: x.htf_aligned, smcVerdict: x.smc_verdict,
        ictMacroValid: x.ict_macro_valid, timeframe: x.timeframe,
        plannedRr: x.planned_rr, entry: x.entry_price, stop: x.stop_loss, target: x.take_profit,
      }),
    }));
  } catch { /* honest zero */ }
  let candidates = 0;
  try {
    const { rows: dec } = await pool.query(
      `SELECT direction, r_multiple AS r, context, setup,
              (created_at AT TIME ZONE 'UTC')::date::text AS day
         FROM fx_model_decisions
        WHERE user_id=$1 ${ln.valid === 'fx' ? 'AND engine=$3' : ''}
          AND upper(symbol) LIKE 'XAU%'
          AND created_at > now() - ($2 || ' days')::interval
        ORDER BY created_at ASC`, [userId, String(d), ...(ln.valid === 'fx' ? ['fx'] : [])]);
    candidates = dec.length;
    for (const x of dec) {
      if (x.r == null) continue;
      const ctx = (x.context && typeof x.context === 'object') ? x.context : {};
      const seq = goldSequenceState(Array.isArray(ctx.sequence_events) ? ctx.sequence_events : []);
      rows.push(mkRow({
        direction: String(x.direction || ''), day: String(x.day), r: Number(x.r),
        entryArm: goldEntryArm(ctx.entry_method ?? ctx.entry_arm ?? x.setup),
        sequenceComplete: seq.complete,
        smt: smtAlignment(x.direction, ctx.xag_trend ?? ctx.silver_trend, ctx.dxy_trend),
        checklist: scoreGoldChecklist({ direction: x.direction, context: ctx }),
      }));
    }
  } catch { /* honest zero */ }
  // Dedupe direction/day, first wins — same gold move counted once.
  const seen = new Set<string>(); const deduped: GoldRow[] = [];
  for (const r of rows) {
    const k = `${r.direction.toUpperCase()}|${r.day}`;
    if (seen.has(k)) continue;
    seen.add(k); deduped.push(r);
  }
  out.counts.goldCloses = deduped.length;
  out.counts.goldCandidates = candidates;
  out.bands = aggregateCells(deduped, (r) => `gold:${(r as GoldRow).band}`, GOLD_MIN_CELL);
  out.perItem = GOLD_CHECKLIST.flatMap((item) =>
    aggregateCells(deduped, (r) => `${item}:${(r as GoldRow).items[item]}`, GOLD_MIN_CELL)
      .filter((c) => c.key.startsWith(`${item}:`)));
  out.sequence = aggregateCells(deduped,
    (r) => `gold_continuation:${(r as GoldRow).sequenceComplete ? 'sequence_complete' : 'sequence_partial_unknown'}`, GOLD_MIN_ARM);
  out.smt = aggregateCells(deduped, (r) => `smt:${(r as GoldRow).smt}`, GOLD_MIN_CELL);
  out.entryArms = aggregateCells(deduped, (r) => `gold:${r.entryArm}`, GOLD_MIN_ARM);

  try {
    const { rows: tg } = await pool.query(
      `SELECT direction, entry_price, stop_loss, take_profit, status, paper_trade_id
         FROM telegram_signals
        WHERE created_at > now() - ($1 || ' days')::interval`, [String(d)]);
    out.counts.telegramSignals = tg.length;
    out.counts.telegramGraded = tg.filter((t: any) => t.paper_trade_id != null).length;
    for (const t of tg) {
      out.telegram.byStatus[String(t.status)] = (out.telegram.byStatus[String(t.status)] ?? 0) + 1;
      const g = gradeTelegramSignal({
        direction: t.direction, entry: t.entry_price,
        stopLoss: t.stop_loss, takeProfit: t.take_profit,
      });
      out.telegram.bands[g.band] = (out.telegram.bands[g.band] ?? 0) + 1;
    }
  } catch { /* honest zero — 0 graded until login + first signal */ }

  // Register gold_continuation as a trial so the proof bar deflates.
  try {
    await registerTrial({
      userId, lane: 'fx', strategy: 'gold_continuation', kind: 'gold_aplus_sequence',
      variantKey: 'gold_continuation:sweep_shift_hunt_ifvg',
      hypothesis: 'XAUUSD A+ sequence (sweep→1m shift→second hunt/SMT→IFVG, 8+/10 checklist) beats partial-sequence gold in shadow',
      sampleTarget: GOLD_MIN_ARM,
      stopRule: 'forward shadow only; no gate/sizing/live use without 50 fresh closes + owner tap',
      params: { checklist: [...GOLD_CHECKLIST], sequence: [...GOLD_SEQUENCE] },
    });
  } catch { /* feeder never breaks the read */ }

  const aplus = out.bands.find((b) => b.key === 'gold:aplus_8plus');
  out.verdict = !deduped.length
    ? 'No gold closes in window — honest zero, nothing claimed.'
    : aplus?.meetsFloor
      ? `A+ band floored: n=${aplus.n}, avg ${aplus.avgR}R — shadow evidence only, forward cohort + owner tap before any live talk.`
      : `Gold closes n=${deduped.length} deduped; A+ 8+/10 band ${aplus ? `n=${aplus.n}` : 'n=0'} — below ${GOLD_MIN_CELL} floor, no claim yet. Unknown checklist items are the gap to stamp, not proof either way.`;
  return out;
}

export function goldAplusHealth(): { enabled: boolean; strategy: string; floors: GoldAplusReport['floors']; note: string } {
  return {
    enabled: goldAplusOn(), strategy: 'gold_continuation',
    floors: { cell: GOLD_MIN_CELL, arm: GOLD_MIN_ARM },
    note: 'gold A+ checklist shadow: 10-item XAUUSD scorer, sweep→shift→hunt→IFVG sequence, SMT warn-only, 1m arm, Telegram grade hook — read-only, GOLD_APLUS=off kills',
  };
}
