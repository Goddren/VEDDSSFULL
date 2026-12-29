// ─────────────────────────────────────────────────────────────────────────────
// DIRECTION/ENTRY TIMEFRAME SHADOW PACK (2026-12-27, Chris's tap,
// @skylinetradersclub reel DhVuevuPNT7 — logic studied, native build,
// no creator copy/claims).
// Audit verdict first: MTF H1+H4 agreement already hard-gates FX, and
// SMC FVG / liquidity / BOS-CHoCH / order blocks already run in every
// brain (#269 graded the sequence). Nothing here rebuilds a detector
// or loosens the MTF bouncer.
// GAPS ONLY, shadow/stamp-only:
//  1. Direction/Entry ROLES — big timeframe is boss (direction only),
//     small timeframe is trigger finger (entry only). Pair ladder
//     D1->H1, H4->M15, H1->M5, M15->M1 graded separately: a pair that
//     prints is not the pair that is noise.
//  2. Countertrend LTF bounce inside an HTF trend = pullback timing,
//     NOT a reversal signal. Tagged, never traded against the boss.
//  3. Ordered trigger sequence stamp: HTF direction -> HTF FVG /
//     liquidity target marked -> LTF CHoCH in HTF direction -> order
//     block retest entry candidate. Step reached + missing step named.
//  4. Target from the big chart (HTF FVG / old high-low liquidity),
//     stop beyond OB/trigger invalidation, R:R computed pre-entry.
// Pair/step/target were never stored together on closes, so cohorts
// read 'unknown' until candidate stamps land — unknown stays unknown.
// NEVER moves a gate/threshold/live/auto/sizing flag; rescue 88 and
// MTF gate untouched; Polymarket stopped untouched; no AI spend.
// Kill switch: DIRECTION_ENTRY=off.
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';
import { aggregateCells, dedupeRulerRows, type Cell, type RulerRow } from './ruler-audit';
import { registerTrial } from './experiment-registry';

export const directionEntryOn = (): boolean => process.env.DIRECTION_ENTRY !== 'off';
export const DE_MIN_CELL = 30;
export const DE_MIN_ARM = 50;
export const DE_STRATEGY = 'direction_entry_timeframe';
export const DE_LANES = ['fx', 'kalshi_perp', 'crypto', 'sol'] as const;

/** 1) The pair ladder. HTF = direction boss, LTF = entry trigger.
 *  FX first; other lanes stamp the same pairs where their candle data
 *  supports them and label missing/proxy honestly in the stamp. */
export const DE_PAIRS = [
  { pair: 'D1->H1', htf: 'D1', ltf: 'H1' },
  { pair: 'H4->M15', htf: 'H4', ltf: 'M15' },
  { pair: 'H1->M5', htf: 'H1', ltf: 'M5' },
  { pair: 'M15->M1', htf: 'M15', ltf: 'M1' },
] as const;
export type DePair = (typeof DE_PAIRS)[number]['pair'];
export const isDePair = (v: any): v is DePair =>
  DE_PAIRS.some((p) => p.pair === String(v || ''));

const num = (v: any): number | null => {
  const n = Number(v);
  return v != null && Number.isFinite(n) && n > 0 ? n : null;
};
const r3 = (v: number) => Math.round(v * 1000) / 1000;
export type DeDir = 'up' | 'down' | null;
export const deDirOf = (v: any): DeDir => {
  const s = String(v || '').toLowerCase();
  if (['buy', 'long', 'up', 'bullish'].includes(s)) return 'up';
  if (['sell', 'short', 'down', 'bearish'].includes(s)) return 'down';
  return null;
};

/** 2) Role classification. HTF direction is the only direction that
 *  counts. LTF moving WITH it = aligned trigger; LTF bouncing AGAINST
 *  it = pullback timing (wait for rollover in HTF direction), never a
 *  reversal signal. Missing either read = unknown, never guessed. */
export function directionEntryRole(input: {
  htfDirection?: string | null;
  ltfDirection?: string | null;
}): { role: string; mtf: string; tradeDirection: DeDir } {
  const htf = deDirOf(input.htfDirection);
  const ltf = deDirOf(input.ltfDirection);
  if (!htf) return { role: 'unknown_no_htf_direction', mtf: 'missing', tradeDirection: null };
  if (!ltf) return { role: 'htf_direction_only', mtf: 'missing', tradeDirection: htf };
  if (htf === ltf) {
    return { role: htf === 'up' ? 'aligned_long_trigger' : 'aligned_short_trigger', mtf: 'aligned', tradeDirection: htf };
  }
  return {
    role: htf === 'up' ? 'pullback_timing_in_uptrend' : 'pullback_timing_in_downtrend',
    mtf: 'disagreed',
    tradeDirection: htf, // boss still owns direction; bounce is timing only
  };
}

export interface DeSequence {
  step: number | null; // 0-4, null when a leg read is unknown
  cohort: string;
  missingStep: string | null;
}
/** 3) Ordered trigger sequence. Legs must be explicit booleans — a
 *  missing read is unknown, not absent. Step = consecutive legs from
 *  the start; a later leg without an earlier one never advances the
 *  step (out-of-order is named, not credited). */
export function directionEntrySequence(input: {
  htfDirectionKnown?: boolean | null;
  targetMarked?: boolean | null; // HTF FVG and/or liquidity target
  ltfChochInDirection?: boolean | null;
  obRetest?: boolean | null;
}): DeSequence {
  const legs: Array<[string, boolean | null | undefined]> = [
    ['htf_direction', input.htfDirectionKnown],
    ['htf_target', input.targetMarked],
    ['ltf_choch', input.ltfChochInDirection],
    ['ob_retest', input.obRetest],
  ];
  if (legs.some(([, v]) => v == null)) {
    return { step: null, cohort: 'unknown', missingStep: legs.find(([, v]) => v == null)?.[0] ?? null };
  }
  let step = 0;
  for (const [, v] of legs) { if (v === true) step++; else break; }
  const missingStep = step < 4 ? legs[step][0] : null;
  const laterLegPresent = legs.slice(step + 1).some(([, v]) => v === true);
  const cohort = step === 4 ? 'de_full_sequence_4'
    : laterLegPresent ? `de_out_of_order_step_${step}`
    : `de_step_${step}_missing_${missingStep}`;
  return { step, cohort, missingStep };
}

/** 4) Pre-entry R:R from big-chart target. Direction-aware: long
 *  target above entry, stop below; short mirrored. Geometry that
 *  does not bracket entry in the trade direction = invalid, named. */
export function directionEntryRR(input: {
  direction?: string | null;
  entry?: number | null;
  stop?: number | null; // beyond OB / trigger invalidation
  target?: number | null; // HTF FVG edge / liquidity pool
  targetType?: string | null; // htf_fvg | liquidity_high | liquidity_low | other
}): { rr: number | null; geometry: string; targetType: string } {
  const dir = deDirOf(input.direction);
  const entry = num(input.entry), stop = num(input.stop), target = num(input.target);
  const targetType = ['htf_fvg', 'liquidity_high', 'liquidity_low'].includes(String(input.targetType || ''))
    ? String(input.targetType) : 'unknown';
  if (!dir || entry == null || stop == null || target == null) {
    return { rr: null, geometry: 'unknown', targetType };
  }
  const risk = dir === 'up' ? entry - stop : stop - entry;
  const reward = dir === 'up' ? target - entry : entry - target;
  if (risk <= 0 || reward <= 0) return { rr: null, geometry: 'invalid_geometry', targetType };
  const rr = r3(reward / risk);
  const geometry = rr >= 3 ? 'rr_3plus' : rr >= 2 ? 'rr_2_to_3' : rr >= 1.5 ? 'rr_1p5_to_2' : 'rr_under_1p5';
  return { rr, geometry, targetType };
}

/** Session tag from UTC hour (London 08-13, NY 13-18 per engine
 *  windows; else pre/off). Explicit session input wins. */
export function deSession(hourUtc?: number | null, explicit?: string | null): string {
  const s = String(explicit || '').toLowerCase();
  if (['london', 'new_york', 'ny', 'pre_london', 'asia', 'off'].includes(s)) {
    return s === 'ny' ? 'new_york' : s;
  }
  if (hourUtc == null || !Number.isFinite(hourUtc)) return 'unknown';
  const h = ((Math.floor(hourUtc) % 24) + 24) % 24;
  if (h >= 8 && h < 13) return 'london';
  if (h >= 13 && h < 18) return 'new_york';
  if (h >= 0 && h < 8) return 'pre_london';
  return 'off';
}

let _ensured: Promise<void> | null = null;
export function ensureDirectionEntryTables(): Promise<void> {
  if (!_ensured) {
    _ensured = pool.query(`CREATE TABLE IF NOT EXISTS direction_entry_stamps (
      id serial PRIMARY KEY, lane text NOT NULL, symbol text, pair text,
      direction text, htf_direction text, ltf_direction text,
      role text, mtf text, sequence_step int, sequence_cohort text,
      missing_step text, target_type text, rr double precision,
      geometry text, session text, data_quality text,
      stamped_at timestamptz NOT NULL DEFAULT now())`)
      .then(() => pool.query(`CREATE INDEX IF NOT EXISTS direction_entry_stamps_at ON direction_entry_stamps (stamped_at DESC)`))
      .then(() => undefined)
      .catch((e) => { _ensured = null; throw e; });
  }
  return _ensured;
}
/** Warn-only stamp writer for candidates. Fail-open: never throws,
 *  never gates. A caller stamps pair + HTF/LTF reads + sequence legs
 *  + target/stop explicitly; unstamped legs stay unknown. */
export function stampDirectionEntry(input: {
  lane: string; symbol?: string | null; pair?: string | null;
  htfDirection?: string | null; ltfDirection?: string | null;
  targetMarked?: boolean | null; ltfChochInDirection?: boolean | null;
  obRetest?: boolean | null;
  entry?: number | null; stop?: number | null; target?: number | null;
  targetType?: string | null; session?: string | null;
  hourUtc?: number | null; dataQuality?: string | null; // real|proxy|missing
}): Promise<void> {
  if (!directionEntryOn()) return Promise.resolve();
  const role = directionEntryRole(input);
  const seq = directionEntrySequence({
    htfDirectionKnown: deDirOf(input.htfDirection) != null ? true
      : input.htfDirection == null ? null : false,
    targetMarked: input.targetMarked,
    ltfChochInDirection: input.ltfChochInDirection,
    obRetest: input.obRetest,
  });
  const rr = directionEntryRR({ direction: role.tradeDirection, ...input });
  const dq = ['real', 'proxy', 'missing'].includes(String(input.dataQuality || ''))
    ? String(input.dataQuality) : 'unknown';
  return ensureDirectionEntryTables()
    .then(() => pool.query(
      `INSERT INTO direction_entry_stamps
         (lane, symbol, pair, direction, htf_direction, ltf_direction,
          role, mtf, sequence_step, sequence_cohort, missing_step,
          target_type, rr, geometry, session, data_quality)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [input.lane, input.symbol ?? null,
       isDePair(input.pair) ? input.pair : 'unknown',
       role.tradeDirection, input.htfDirection ?? null,
       input.ltfDirection ?? null, role.role, role.mtf, seq.step,
       seq.cohort, seq.missingStep, rr.targetType, rr.rr, rr.geometry,
       deSession(input.hourUtc, input.session), dq]))
    .then(() => undefined).catch(() => {});
}

interface DeRow extends Omit<RulerRow, 'lane'> {
  lane: string; pair: string; role: string; mtf: string;
  sequence: DeSequence; targetType: string; geometry: string;
}
export interface DirectionEntryReport {
  enabled: boolean; windowDays: number; strategy: string;
  /** Requested lane (fx|kalshi_perp|sol|crypto) or null = legacy all-lane aggregate. */
  lane: string | null;
  /** False for sol (no dedicated close source — honest zero) / unknown lane. */
  laneApplicable: boolean;
  floors: { cell: number; arm: number };
  pairs: readonly { pair: string; htf: string; ltf: string }[];
  counts: {
    kalshiPerp: number; crypto: number; fx: number; sol: number;
    fxCandidates: number; pairKnown: number; roleKnown: number;
    sequenceKnown: number; fullSequence: number; stamps: number;
  };
  byPair: Cell[]; byRole: Cell[]; byStep: Cell[]; byTarget: Cell[];
  bySession: Cell[]; byMtf: Cell[]; baseline: Cell[];
  verdict: string; note: string;
}
const emptyReport = (days: number, lane: string | null = null): DirectionEntryReport => ({
  enabled: directionEntryOn(), windowDays: days, strategy: DE_STRATEGY,
  lane,
  laneApplicable: lane == null
    || ((DE_LANES as readonly string[]).includes(lane) && lane !== 'sol'),
  floors: { cell: DE_MIN_CELL, arm: DE_MIN_ARM }, pairs: DE_PAIRS,
  counts: {
    kalshiPerp: 0, crypto: 0, fx: 0, sol: 0, fxCandidates: 0,
    pairKnown: 0, roleKnown: 0, sequenceKnown: 0, fullSequence: 0,
    stamps: 0,
  },
  byPair: [], byRole: [], byStep: [], byTarget: [], bySession: [],
  byMtf: [], baseline: [],
  verdict: 'No closes in window — honest zero, nothing claimed.',
  note: 'shadow only, gaps only: MTF H1+H4 gate and SMC FVG/OB/CHoCH already run; this pack adds direction/entry roles (D1->H1, H4->M15, H1->M5, M15->M1 graded separate), pullback-timing tag for countertrend LTF bounces, ordered HTF direction -> HTF FVG/liquidity target -> LTF CHoCH -> OB retest sequence stamp, pre-entry R:R from big-chart target; unknown stays unknown; DIRECTION_ENTRY=off kills',
});
const ctxBool = (c: Record<string, any>, ...keys: string[]): boolean | null => {
  for (const k of keys) if (typeof c[k] === 'boolean') return c[k];
  return null;
};
const ctxNum = (c: Record<string, any>, ...keys: string[]): number | null => {
  for (const k of keys) { const n = num(c[k]); if (n != null) return n; }
  return null;
};
const DE_BASELINES = new Set([
  'ict_fvg', 'ict_liquidity_sweep', 'ict_bos', 'ict_order_blocks',
  'ict_ote', 'structure',
]);

/** Per-user read. Never throws; missing tables = honest zeros.
 *  lane undefined = legacy all-lane aggregate. lane set = ONLY that
 *  lane's sources (kalshi_perp_shadow_trades / crypto_shadow_trades
 *  non-Sol chain / fx_* tables; stamps filtered by their lane column).
 *  Sol has no dedicated close source — honest zero, laneApplicable
 *  false; Sol-chain crypto rows are never counted under crypto or sol. */
export async function getDirectionEntry(userId: number, days = 90, lane?: string): Promise<DirectionEntryReport> {
  const d = Math.max(1, Math.min(180, days));
  const laneFilter = lane ? String(lane) : null;
  const out = emptyReport(d, laneFilter);
  if (laneFilter === 'sol') {
    out.note += '; sol lane: no dedicated direction/entry close source — honest zero (crypto_shadow_trades Sol-chain rows not counted here or under crypto); stamps below are lane-filtered only';
    out.verdict = 'Sol lane: no dedicated direction/entry close source — honest zero, nothing claimed.';
  } else if (laneFilter && !out.laneApplicable) {
    out.note += `; unknown lane '${laneFilter}' — no sources read, honest zero`;
    out.verdict = `Unknown lane '${laneFilter}' — honest zero, nothing claimed.`;
  } else if (laneFilter) {
    out.note += `; lane-filtered to ${laneFilter} only — no other-lane closes, candidates, or stamps counted`;
  }
  if (!out.enabled) return out;
  const want = (l: string) => laneFilter == null || laneFilter === l;
  const rows: DeRow[] = [];
  const mkRow = (p: {
    lane: string; strategy: string; symbol: string; direction: string;
    day: string; r: number; session?: string;
    pair?: string | null; htfDirection?: string | null;
    ltfDirection?: string | null;
    targetMarked?: boolean | null; ltfChochInDirection?: boolean | null;
    obRetest?: boolean | null;
    entry?: number | null; stop?: number | null; target?: number | null;
    targetType?: string | null;
  }): DeRow => {
    const role = directionEntryRole(p);
    const hasLegs = p.targetMarked != null || p.ltfChochInDirection != null || p.obRetest != null;
    const sequence = hasLegs || p.htfDirection != null
      ? directionEntrySequence({
          htfDirectionKnown: deDirOf(p.htfDirection) != null ? true
            : p.htfDirection == null ? null : false,
          targetMarked: p.targetMarked,
          ltfChochInDirection: p.ltfChochInDirection,
          obRetest: p.obRetest,
        })
      : { step: null, cohort: 'unknown', missingStep: null };
    const rr = directionEntryRR({ direction: role.tradeDirection ?? p.direction, ...p });
    return {
      lane: p.lane, strategy: p.strategy, symbol: p.symbol,
      direction: p.direction, day: p.day, r: p.r, regime: 'unknown',
      session: p.session ?? 'unknown', grade: null, entryArm: 'control',
      macroAlign: 'unknown', trap: null,
      pair: isDePair(p.pair) ? String(p.pair) : 'unknown',
      role: role.role, mtf: role.mtf, sequence,
      targetType: rr.targetType, geometry: rr.geometry,
    };
  };

  // Kalshi perp + crypto/Sol closes: pair/legs never stored — unknown.
  if (want('kalshi_perp')) try {
    const { rows: kp } = await pool.query(
      `SELECT t.strategy, t.ticker AS symbol, t.direction, t.r_multiple AS r,
              (t.closed_at AT TIME ZONE 'UTC')::date::text AS day
         FROM kalshi_perp_shadow_trades t
        WHERE t.user_id=$1 AND t.status='closed' AND t.r_multiple IS NOT NULL
          AND coalesce(t.stats_invalid_reason,'') = ''
          AND t.closed_at > now() - ($2 || ' days')::interval
        ORDER BY t.closed_at ASC`, [userId, String(d)]);
    for (const x of kp) rows.push(mkRow({
      lane: 'kalshi_perp', strategy: String(x.strategy),
      symbol: String(x.symbol), direction: String(x.direction),
      day: String(x.day), r: Number(x.r),
    }));
  } catch { /* honest zero */ }
  if (want('crypto')) try {
    const { rows: cr } = await pool.query(
      `SELECT t.strategy, t.symbol, t.direction, t.r_multiple AS r, t.chain,
              (t.closed_at AT TIME ZONE 'UTC')::date::text AS day
         FROM crypto_shadow_trades t
        WHERE t.user_id=$1 AND t.status='closed' AND t.r_multiple IS NOT NULL
          AND t.closed_at > now() - ($2 || ' days')::interval
        ORDER BY t.closed_at ASC`, [userId, String(d)]);
    for (const x of cr) {
      // Lane-pure crypto: Sol-chain closes are not crypto-lane counts
      // (and sol itself has no source here — honest zero above).
      if (laneFilter === 'crypto' && /sol/i.test(String(x.chain || ''))) continue;
      rows.push(mkRow({
      lane: /sol/i.test(String(x.chain || '')) ? 'sol' : 'crypto',
      strategy: String(x.strategy), symbol: String(x.symbol),
      direction: String(x.direction), day: String(x.day), r: Number(x.r),
      }));
    }
  } catch { /* honest zero */ }

  // FX decisions: read direction/entry legs only where a context
  // actually stored them (directionEntry object or flat de* keys).
  if (want('fx')) try {
    const { rows: dec } = await pool.query(
      `SELECT symbol, direction, r_multiple AS r, context,
              coalesce(model,'fx_shadow') AS strategy,
              (created_at AT TIME ZONE 'UTC')::date::text AS day,
              extract(hour from created_at AT TIME ZONE 'UTC')::int AS hour_utc
         FROM fx_model_decisions
        WHERE user_id=$1 AND created_at > now() - ($2 || ' days')::interval
        ORDER BY created_at ASC`, [userId, String(d)]);
    out.counts.fxCandidates = dec.length;
    for (const x of dec) {
      if (x.r == null) continue;
      const ctx = (x.context && typeof x.context === 'object') ? x.context : {};
      const de = (ctx.directionEntry && typeof ctx.directionEntry === 'object')
        ? ctx.directionEntry : {};
      rows.push(mkRow({
        lane: 'fx', strategy: String(x.strategy), symbol: String(x.symbol),
        direction: String(x.direction || ''), day: String(x.day),
        r: Number(x.r),
        session: deSession(x.hour_utc, de.session ?? ctx.session),
        pair: de.pair ?? ctx.dePair ?? null,
        htfDirection: de.htfDirection ?? ctx.deHtfDirection ?? null,
        ltfDirection: de.ltfDirection ?? ctx.deLtfDirection ?? null,
        targetMarked: ctxBool(de, 'targetMarked') ?? ctxBool(ctx, 'deTargetMarked'),
        ltfChochInDirection: ctxBool(de, 'ltfChochInDirection', 'ltfChoch')
          ?? ctxBool(ctx, 'deLtfChoch'),
        obRetest: ctxBool(de, 'obRetest') ?? ctxBool(ctx, 'deObRetest'),
        entry: ctxNum(de, 'entry') ?? ctxNum(ctx, 'deEntry'),
        stop: ctxNum(de, 'stop') ?? ctxNum(ctx, 'deStop'),
        target: ctxNum(de, 'target') ?? ctxNum(ctx, 'deTarget'),
        targetType: de.targetType ?? ctx.deTargetType ?? null,
      }));
    }
  } catch { /* honest zero */ }
  if (want('fx')) try {
    const { rows: fx } = await pool.query(
      `SELECT symbol, direction, realised_rr AS r,
              coalesce(strategy_mode,'fx_live') AS strategy,
              (closed_at AT TIME ZONE 'UTC')::date::text AS day
         FROM fx_brain_outcomes
        WHERE user_id=$1 AND closed_at > now() - ($2 || ' days')::interval
          AND realised_rr IS NOT NULL ORDER BY closed_at ASC`, [userId, String(d)]);
    for (const x of fx) rows.push(mkRow({
      lane: 'fx', strategy: String(x.strategy), symbol: String(x.symbol),
      direction: String(x.direction), day: String(x.day), r: Number(x.r),
    }));
  } catch { /* honest zero */ }
  try {
    if (laneFilter) {
      // Lane-pure stamps only. If this DB's stamps table predates the
      // lane column, exclude stamps entirely (never show all-lane
      // count under one engine) and say so in the note.
      const { rows: col } = await pool.query(
        `SELECT 1 FROM information_schema.columns
          WHERE table_name=$1 AND column_name=$2`,
        ['direction_entry_stamps', 'lane']);
      if (!col.length) {
        out.counts.stamps = 0;
        out.note += '; direction_entry_stamps has no lane column in this DB — stamps excluded from this lane view rather than shown as an all-lane count';
      } else {
        const { rows: st } = await pool.query(
          `SELECT count(*)::int AS n FROM direction_entry_stamps
            WHERE lane=$2 AND stamped_at > now() - ($1 || ' days')::interval`,
          [String(d), laneFilter]);
        out.counts.stamps = Number(st[0]?.n || 0);
      }
    } else {
      const { rows: st } = await pool.query(
        `SELECT count(*)::int AS n FROM direction_entry_stamps
          WHERE stamped_at > now() - ($1 || ' days')::interval`, [String(d)]);
      out.counts.stamps = Number(st[0]?.n || 0);
    }
  } catch { /* no stamps yet — honest zero */ }

  const deduped = dedupeRulerRows(rows as unknown as RulerRow[]) as unknown as DeRow[];
  out.counts.kalshiPerp = deduped.filter((r) => r.lane === 'kalshi_perp').length;
  out.counts.crypto = deduped.filter((r) => r.lane === 'crypto').length;
  out.counts.fx = deduped.filter((r) => r.lane === 'fx').length;
  out.counts.sol = deduped.filter((r) => r.lane === 'sol').length;
  out.counts.pairKnown = deduped.filter((r) => r.pair !== 'unknown').length;
  out.counts.roleKnown = deduped.filter((r) => !r.role.startsWith('unknown')).length;
  out.counts.sequenceKnown = deduped.filter((r) => r.sequence.cohort !== 'unknown').length;
  out.counts.fullSequence = deduped.filter((r) => r.sequence.step === 4).length;

  const asRows = deduped as unknown as RulerRow[];
  const cell = (fn: (r: DeRow) => string, floor = DE_MIN_CELL) =>
    aggregateCells(asRows, (r) => `${(r as unknown as DeRow).lane}:${fn(r as unknown as DeRow)}`, floor);
  out.byPair = cell((r) => r.pair, DE_MIN_ARM);
  out.byRole = cell((r) => r.role);
  out.byStep = cell((r) => r.sequence.cohort, DE_MIN_ARM);
  out.byTarget = cell((r) => `${r.targetType}:${r.geometry}`);
  out.bySession = cell((r) => r.session);
  out.byMtf = cell((r) => r.mtf);
  out.baseline = aggregateCells(
    deduped.filter((r) => DE_BASELINES.has(r.strategy)) as unknown as RulerRow[],
    (r) => `${(r as unknown as DeRow).lane}:${r.strategy}`, DE_MIN_CELL);

  for (const trialLane of DE_LANES) {
    if (laneFilter && trialLane !== laneFilter) continue;
    try {
      await registerTrial({
        userId, lane: trialLane, strategy: DE_STRATEGY, kind: 'direction_entry',
        variantKey: `direction_entry:${trialLane}:pair_ladder`,
        hypothesis: `${trialLane}: entries taken only in HTF direction with LTF trigger (HTF direction -> HTF FVG/liquidity target -> LTF CHoCH -> OB retest, full sequence) beat countertrend LTF entries and partial sequences in shadow; pairs D1->H1/H4->M15/H1->M5/M15->M1 graded separately; pullback-timing bounces are not reversal signals`,
        sampleTarget: DE_MIN_ARM,
        stopRule: 'forward shadow only; no gate/sizing/live/auto use without 50 fresh closes + owner tap',
        params: { lane: trialLane, cellFloor: DE_MIN_CELL, pairs: DE_PAIRS.map((p) => p.pair) },
      });
    } catch { /* feeder never breaks the read */ }
  }

  const full = out.byStep.filter((c) => c.key.includes(':de_full_sequence_4'));
  const fullN = full.reduce((s, c) => s + c.n, 0);
  const laneCloses = laneFilter === 'fx' ? out.counts.fx
    : laneFilter === 'kalshi_perp' ? out.counts.kalshiPerp
    : laneFilter === 'crypto' ? out.counts.crypto : 0;
  out.verdict = laneFilter && !out.laneApplicable
    ? out.verdict // sol / unknown lane honest-zero set above
    : !deduped.length
    ? `${laneFilter ? `${laneFilter} lane: n` : 'N'}o closes in window — honest zero, nothing claimed.`
    : out.counts.sequenceKnown === 0
      ? laneFilter
        ? `${laneFilter} lane deduped closes ${laneCloses}; MTF gate + SMC baselines already run (below). Pair/role/sequence known on ${out.counts.pairKnown}/${out.counts.roleKnown}/${out.counts.sequenceKnown} — direction/entry legs were never stored together, so cohorts read unknown until candidate stamps land (${out.counts.stamps} ${laneFilter} stamps). Nothing proven either way.`
        : `Deduped closes FX ${out.counts.fx} / Kalshi ${out.counts.kalshiPerp} / crypto ${out.counts.crypto} / Sol ${out.counts.sol}; MTF gate + SMC baselines already run (below). Pair/role/sequence known on ${out.counts.pairKnown}/${out.counts.roleKnown}/${out.counts.sequenceKnown} — direction/entry legs were never stored together, so cohorts read unknown until candidate stamps land (${out.counts.stamps} stamps). Nothing proven either way.`
      : full.some((c) => c.meetsFloor)
        ? `Full direction/entry sequence cohort floored ${laneFilter ? `in ${laneFilter}` : 'in a lane'} (n=${fullN}${laneFilter ? '' : ' total'}) — shadow evidence only, forward cohort + owner tap before any live talk.`
        : `Full direction/entry sequence n=${fullN} below ${DE_MIN_ARM} floor ${laneFilter ? `for ${laneFilter}` : 'per lane'} — no claim yet.`;
  return out;
}

export function directionEntryHealth(): {
  enabled: boolean; strategy: string;
  floors: DirectionEntryReport['floors']; lanes: readonly string[];
  pairs: readonly { pair: string; htf: string; ltf: string }[];
  note: string;
} {
  return {
    enabled: directionEntryOn(), strategy: DE_STRATEGY,
    floors: { cell: DE_MIN_CELL, arm: DE_MIN_ARM },
    lanes: DE_LANES, pairs: DE_PAIRS,
    note: 'Direction/Entry timeframe shadow, gaps only (MTF gate + SMC already run): big timeframe direction, small timeframe entry, pairs D1->H1/H4->M15/H1->M5/M15->M1 graded separate, pullback-timing tag, ordered HTF->target->CHoCH->OB sequence, pre-entry R:R — stamp/warn only, DIRECTION_ENTRY=off kills',
  };
}
