// ─────────────────────────────────────────────────────────────────────────────
// PRE-GATE CANDIDATE STAMP WIRING (2026-12-28, Chris's tap — huge focus
// this week, grading fast/exact).
//
// Design agreed Dec 27: stamp at candidate BIRTH, before gates, so the
// record shows entered AND blocked both sides. Stamping only survivors
// hides whether a gate protects or chokes. Every candidate is tagged:
// lane, symbol, direction, session, MTF aligned/disagreed/missing,
// range/chase/SMC/rescue score/verdict, every shadow-pack stamp
// (ruler, Gold A+, London Macro, volume+delta, VWAP, SMC, LVN/gamma/
// CVD/TPO, Direction/Entry), disposition entered/blocked/warn +
// binding gate. Outcome grading joins entered vs blocked, deduped
// symbol/direction/day. Floors cell 30 / arm 50.
//
// Fail-open writer: a stamp failure NEVER blocks a trade or a scan.
// Unknown stays unknown — a field the caller did not supply is stamped
// 'unknown', never invented (gamma stays unknown: no dealer feed).
// NEVER moves a gate/threshold/88/live/auto/sizing/AI-pool flag;
// Polymarket stopped untouched. Kill switch: CANDIDATE_STAMPS=off.
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';
import { vpShapePack } from './volume-profile-shapes';
import { swingVpPack } from './swing-anchored-vp';
import { auctionOrderflowPack } from './auction-orderflow';
import { zoneShelfPack } from './zone-shelf';

export const candidateStampsOn = (): boolean => process.env.CANDIDATE_STAMPS !== 'off';
export const STAMP_MIN_CELL = 30;
export const STAMP_MIN_ARM = 50;
export const STAMP_LANES = ['fx', 'kalshi_perp', 'crypto', 'sol'] as const;
export const STAMP_PACKS = [
  'ruler', 'gold_aplus', 'london_macro', 'volume_delta', 'vwap',
  'smc', 'lvn_gamma_tpo', 'direction_entry', 'asian_shadow', 'volume_profile_shapes', 'blueprint', 'swing_vp', 'auction_orderflow', 'zone_shelf',
] as const;
export type StampPack = (typeof STAMP_PACKS)[number];

// ── Lesson 9 blueprint completeness (Dec 29, Chris: "make sure the
// engine is doing this right now with the new + shadow strategies").
// Born on paper first: market+timeframe, exact trigger, entry/stop/
// target written, small same size, count the cost, paper/shadow-test
// + log every try. Stamp measures completeness per candidate —
// complete vs incomplete cohorts graded. Stamp only: an incomplete
// blueprint NEVER blocks a trade here; proof first, Chris tap later.
// Kill switch: BLUEPRINT_STAMP=off.
export const blueprintStampOn = (): boolean => process.env.BLUEPRINT_STAMP !== 'off';
export const BLUEPRINT_FIELDS = [
  'market', 'timeframe', 'trigger', 'entry', 'stop', 'target',
  'size', 'cost', 'shadowLogged',
] as const;

const s = (v: any): string | null => {
  const t = String(v ?? '').trim();
  return t ? t.slice(0, 80) : null;
};
const n = (v: any): number | null => {
  const x = Number(v);
  return v != null && v !== '' && Number.isFinite(x) ? x : null;
};
const b = (v: any): boolean | null => (typeof v === 'boolean' ? v : null);

/** Deep-find a value by any of the given keys in a context object. */
export function ctxFind(ctx: any, keys: string[], depth = 0): any {
  if (!ctx || typeof ctx !== 'object' || depth > 4) return undefined;
  for (const k of keys) if (ctx[k] != null && ctx[k] !== '') return ctx[k];
  for (const v of Object.values(ctx)) {
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const hit = ctxFind(v, keys, depth + 1);
      if (hit != null && hit !== '') return hit;
    }
  }
  return undefined;
}

/**
 * Canonical session slug (server/utils/session.ts sessionForHour):
 * Asian 00-07 · London 07-13 · New York 13-20 · Late NY 20-24 UTC.
 * The UTC hour WINS over any explicit/stored label — legacy labels
 * pollute (fx-models sessionFor 'Asian' meant 21-07 incl. Late NY,
 * 'London/NY overlap' meant 12-16, old stamps used pre_london 00-08).
 * Explicit labels only apply when no hour is known. Labeling/stamping
 * only: no live gate reads this (Gate 4 keeps its own 00-07 check).
 */
export function stampSession(hourUtc?: number | null, explicit?: any): string {
  if (hourUtc != null && Number.isFinite(Number(hourUtc))) {
    const h = ((Math.floor(Number(hourUtc)) % 24) + 24) % 24;
    return h < 7 ? 'asian' : h < 13 ? 'london' : h < 20 ? 'new_york' : 'late_ny';
  }
  const e = String(explicit || '').toLowerCase().replace(/[\s-]+/g, '_');
  if (e === 'asian' || e === 'asia' || e === 'tokyo' || e === 'pre_london') return 'asian';
  if (e === 'london') return 'london';
  if (e === 'new_york' || e === 'ny') return 'new_york';
  if (e === 'late_ny' || e === 'late' || e === 'off' || e === 'overnight') return 'late_ny';
  return stampSession(new Date().getUTCHours());
}

export function stampDirection(v: any): string {
  const t = String(v || '').toLowerCase();
  if (['buy', 'long', 'up', 'bullish'].includes(t)) return 'long';
  if (['sell', 'short', 'hypothetical_short', 'down', 'bearish'].includes(t)) return 'short';
  return 'unknown';
}

/** MTF tag: aligned / disagreed / missing — never guessed. */
export function stampMtf(ctx: any, input: Record<string, any> = {}): string {
  const direct = s(input.mtf ?? ctxFind(ctx, ['mtf', 'mtfState', 'htf_state']));
  if (direct && ['aligned', 'disagreed', 'missing'].includes(direct.toLowerCase())) {
    return direct.toLowerCase();
  }
  const aligned = b(input.htfAligned ?? ctxFind(ctx, ['htf_aligned', 'htfAligned']));
  if (aligned != null) return aligned ? 'aligned' : 'disagreed';
  const h1 = s(ctxFind(ctx, ['h1_trend', 'h1Trend']));
  const h4 = s(ctxFind(ctx, ['h4_trend', 'h4Trend']));
  if (h1 && h4) {
    const norm = (t: string) => (/up|bull|long/i.test(t) ? 'up' : /down|bear|short/i.test(t) ? 'down' : null);
    const a = norm(h1), c = norm(h4);
    if (a && c) return a === c ? 'aligned' : 'disagreed';
    return 'missing';
  }
  return 'missing';
}

export interface CandidateStampInput {
  userId: number;
  lane: string;
  symbol?: string | null;
  direction?: string | null;
  strategy?: string | null;
  session?: string | null;
  hourUtc?: number | null;
  disposition: 'entered' | 'blocked' | 'warn' | 'no_trade';
  bindingGate?: string | null;
  entry?: number | null;
  stop?: number | null;
  target?: number | null;
  score?: number | null; // rescue/confidence score where the lane has one
  verdict?: string | null; // AI verdict where present
  context?: any; // rich candidate context; pack fields extracted, rest unknown
  packs?: Partial<Record<StampPack, Record<string, any>>>;
  source?: string | null;
}

export interface BuiltStamp {
  userId: number; lane: string; symbol: string; direction: string;
  strategy: string; session: string; mtf: string;
  disposition: string; bindingGate: string;
  entry: number | null; stop: number | null; target: number | null;
  score: number | null; verdict: string;
  packs: Record<StampPack, Record<string, any>>;
  knownPacks: StampPack[];
  dedupeKey: string; day: string; source: string;
}

/** Blueprint completeness for one candidate. Missing stays missing. */
export function buildBlueprint(ctx: any, opts: {
  lane?: string; symbol?: string | null; entry?: number | null;
  stop?: number | null; target?: number | null;
  disposition?: string; source?: string | null;
} = {}): Record<string, any> {
  const f = (...keys: string[]) => ctxFind(ctx, keys);
  if (!blueprintStampOn()) {
    return {
      status: 'off', complete: false, present: [], missing: [...BLUEPRINT_FIELDS],
      presentCount: 0, totalFields: BLUEPRINT_FIELDS.length,
      market: 'unknown', timeframe: 'unknown', trigger: 'unknown',
      entry: null, stop: null, target: null, size: null, cost: null,
      shadowLogged: 'unknown',
    };
  }
  const symbol = s(opts.symbol ?? f('symbol', 'ticker', 'pair'));
  const fields: Record<string, any> = {
    market: symbol && symbol.toLowerCase() !== 'unknown'
      ? `${opts.lane ?? 'fx'}:${symbol.toUpperCase().replace('/', '')}` : 'unknown',
    timeframe: s(f('timeframe', 'tf', 'interval', 'dePair', 'timeframePair')) ?? 'unknown',
    trigger: s(f('trigger', 'triggerReason', 'reason', 'setup', 'advice_at_entry', 'reasoning')) ?? 'unknown',
    entry: n(opts.entry ?? f('entryPrice', 'entry')),
    stop: n(opts.stop ?? f('stopLoss', 'stop_loss', 'stop')),
    target: n(opts.target ?? f('takeProfit', 'take_profit', 'target')),
    size: n(f('size', 'positionSize', 'lots', 'quantity', 'qty', 'contracts', 'notional', 'notionalUsd', 'notional_usd', 'riskPct', 'risk_pct')),
    cost: n(f('cost', 'costBps', 'cost_bps', 'spreadBps', 'spread_bps', 'spread', 'spreadPips', 'fee', 'slippage')),
    // This stamp IS the log row (entered/blocked/warn, deduped) —
    // shadow/paper logging present by construction, labeled as such.
    shadowLogged: opts.disposition ? `shadow_stamp:${opts.disposition}:${s(opts.source) ?? 'candidate_birth'}` : 'unknown',
  };
  const present = BLUEPRINT_FIELDS.filter((k) => fields[k] != null && fields[k] !== 'unknown');
  const missing = BLUEPRINT_FIELDS.filter((k) => !present.includes(k));
  return {
    status: missing.length === 0 ? 'complete' : 'incomplete',
    complete: missing.length === 0,
    present, missing, presentCount: present.length,
    totalFields: BLUEPRINT_FIELDS.length, ...fields,
  };
}

/** Extract every shadow-pack stamp from context; missing = unknown. */
export function buildPacks(ctx: any, explicit: CandidateStampInput['packs'] = {}, opts: { lane?: string; direction?: string; price?: number | null; symbol?: string | null; entry?: number | null; stop?: number | null; target?: number | null; disposition?: string; source?: string | null } = {}): Record<StampPack, Record<string, any>> {
  const f = (...keys: string[]) => ctxFind(ctx, keys);
  const packs: Record<StampPack, Record<string, any>> = {
    ruler: {
      regime: s(f('regime')) ?? 'unknown',
      grade: s(f('setup_grade', 'grade', 'grade_v2')) ?? 'unknown',
      entryArm: s(f('entry_arm', 'entryArm', 'exit_arm')) ?? 'unknown',
    },
    gold_aplus: {
      checklistScore: n(f('goldAplusScore', 'gold_aplus_score', 'aplusScore')),
      band: s(f('goldBand', 'aplusBand')) ?? 'unknown',
    },
    london_macro: {
      window: s(f('macroWindow', 'macro_window')) ?? 'unknown',
      asiaHigh: n(f('asiaHigh', 'asia_high')),
      asiaLow: n(f('asiaLow', 'asia_low')),
      sweep: s(f('macroSweep', 'sweepSide')) ?? 'unknown',
    },
    volume_delta: {
      poc: n(f('vp_poc', 'poc')),
      vah: n(f('vp_vah', 'vah')),
      val: n(f('vp_val', 'val')),
      position: s(f('vp_position', 'valuePosition')) ?? 'unknown',
      absorption: s(f('absorption')) ?? 'unknown',
      delta: s(f('deltaState', 'delta_state')) ?? 'unknown',
    },
    vwap: {
      vwap: n(f('vwap')),
      band: s(f('vwapBand', 'sdBand')) ?? 'unknown',
      exhaustion: s(f('vwapExhaustion', 'exhaustion')) ?? 'unknown',
    },
    smc: {
      verdict: s(f('smcVerdict', 'smc_verdict')) ?? 'unknown',
      htfState: s(f('htfState', 'htf_state', 'mtfState')) ?? 'unknown',
      label: s(f('smcLabel', 'structureLabel', 'chochBos')) ?? 'unknown',
      sequenceScore: n(f('smcSequenceScore', 'sequenceScore')),
      sweepQuality: s(f('sweepQuality')) ?? 'unknown',
      fvgFill: s(f('fvgFill')) ?? 'unknown',
    },
    lvn_gamma_tpo: {
      node: s(f('nodeType', 'lvnNode')) ?? 'unknown',
      gamma: 'unknown_no_dealer_gamma_feed', // never invented
      cvd: s(f('cvdState', 'cvd')) ?? 'unknown',
      tpoStacked: s(f('tpoStacked', 'stackedZone')) ?? 'unknown',
    },
    direction_entry: {
      pair: s(f('dePair', 'pair')) ?? 'unknown',
      role: s(f('deRole', 'role')) ?? 'unknown',
      sequenceStep: n(f('deSequenceStep', 'sequenceStep')),
      targetType: s(f('deTargetType', 'targetType')) ?? 'unknown',
    },
    asian_shadow: {
      window: s(f('asianWindow')) ?? 'unknown',
      pair: s(f('asianPair')) ?? 'unknown',
      dispositionLabel: s(f('asianDispositionLabel')) ?? 'unknown',
      spread: n(f('spread', 'spreadPips', 'spread_pips')),
      liquidityRelVol: n(f('relativeVolume', 'relVol', 'rel_volume')),
      thinData: s(f('thinData', 'thin_data')) ?? 'unknown',
    },
    // Dec 29 volume-profile shapes: classifier runs on whatever profile
    // data the caller carried (bins, else POC/VAH/VAL proxy, else unknown).
    volume_profile_shapes: vpShapePack({
      lane: opts.lane ?? 'fx',
      direction: opts.direction ?? stampDirection(f('direction')),
      price: opts.price ?? n(f('entryPrice', 'entry', 'currentPrice', 'price')),
      bins: f('vpBins', 'profileBins', 'volumeProfileBins', 'bins', 'buckets'),
      poc: n(f('vp_poc', 'poc')), vah: n(f('vp_vah', 'vah')), val: n(f('vp_val', 'val')),
      pocStrength: n(f('pocStrength', 'vp_poc_strength')),
      profileHigh: n(f('profileHigh', 'vp_high')), profileLow: n(f('profileLow', 'vp_low')),
      trend: s(f('trend', 'h4_trend', 'h4Trend', 'htf_trend')),
    }),
    // Dec 31 Swift Trades swing-anchored VP: profile anchored to the
    // swing leg, POC/LVN rejection-continuation, 2:1 geometry.
    swing_vp: swingVpPack({
      lane: opts.lane ?? 'fx',
      direction: opts.direction ?? stampDirection(f('direction')),
      price: opts.price ?? n(f('entryPrice', 'entry', 'currentPrice', 'price')),
      candles: f('candles', 'bars', 'klines', 'ohlcv'),
      swingHigh: n(f('swingHigh', 'swing_high')), swingLow: n(f('swingLow', 'swing_low')),
      poc: n(f('swingPoc', 'anchoredPoc')),
      lvnLevels: f('swingLvnLevels', 'anchoredLvnLevels'),
      hvnLevels: f('swingHvnLevels', 'anchoredHvnLevels'),
      trend: s(f('trend', 'h4_trend', 'h4Trend', 'htf_trend')),
      atr: n(f('atr', 'atrValue')),
      entry: opts.entry ?? opts.price, stop: opts.stop, target: opts.target,
      rejectionObserved: b(f('pocRejection', 'lvnRejection', 'nodeRejection', 'rejectionObserved')),
      absorptionObserved: b(f('lvnAbsorption', 'nodeAbsorption', 'absorptionObserved')),
      slicedThrough: b(f('nodeSlicedThrough', 'slicedThroughNode')),
    }),
    // Dec 31 Darius auction + order flow complete-trade stamp.
    auction_orderflow: auctionOrderflowPack({
      lane: opts.lane ?? 'fx',
      direction: opts.direction ?? stampDirection(f('direction')),
      price: opts.price ?? n(f('entryPrice', 'entry', 'currentPrice', 'price')),
      poc: n(f('vp_poc', 'poc')), vah: n(f('vp_vah', 'vah')), val: n(f('vp_val', 'val')),
      atr: n(f('atr', 'atrValue')),
      nodeType: s(f('nodeType', 'lvnNode')),
      shape: s(f('vpShape', 'profileShape', 'shape')),
      trend: s(f('trend', 'h4_trend', 'h4Trend', 'htf_trend')),
      rangeState: s(f('rangeState', 'auctionContext', 'marketContext', 'regime')),
      delta: n(f('delta', 'deltaValue')), deltaState: s(f('deltaState', 'delta_state')),
      buyShare: n(f('buyShare', 'buy_share')),
      flowSource: s(f('flowSource', 'footprintSource')),
      bigTradesSide: s(f('bigTradesSide', 'bigTrades')),
      absorptionSide: s(f('absorptionSide')),
      exhaustionState: s(f('exhaustionState', 'exhaustion')),
      trappedSide: s(f('trappedSide', 'trapped')),
      pushVolumes: f('pushVolumes'),
    }),
    // Dec 31 Zone Shelf: 6-zone ladder, reaction-only, next-shelf
    // target, under 2:1 passes, taken vs passed graded.
    zone_shelf: zoneShelfPack({
      lane: opts.lane ?? 'fx',
      direction: opts.direction ?? stampDirection(f('direction')),
      price: opts.price ?? n(f('entryPrice', 'entry', 'currentPrice', 'price')),
      candles: f('candles', 'bars', 'klines', 'ohlcv'),
      h1Candles: f('h1Candles', 'h1_candles', 'candlesH1'),
      h4Candles: f('h4Candles', 'h4_candles', 'candlesH4'),
      zones: f('zoneShelfZones', 'shelfZones', 'shelves'),
      supplyLevels: f('supplyLevels', 'supply_zones', 'supplyZones'),
      demandLevels: f('demandLevels', 'demand_zones', 'demandZones'),
      priorHigh: n(f('priorHigh', 'prior_high', 'prevDayHigh')),
      priorLow: n(f('priorLow', 'prior_low', 'prevDayLow')),
      poc: n(f('vp_poc', 'poc')),
      hvnLevels: f('hvnLevels', 'swingHvnLevels', 'anchoredHvnLevels'),
      atr: n(f('atr', 'atrValue')),
      entry: opts.entry ?? opts.price, stop: opts.stop, target: opts.target,
      sweepReclaimObserved: b(f('shelfSweepReclaim', 'sweepReclaim')),
      engulfingObserved: b(f('shelfEngulfing', 'engulfing')),
      absorptionObserved: b(f('shelfAbsorption')),
      rejectionObserved: b(f('shelfRejection')),
      slicedThrough: b(f('shelfSlicedThrough')),
    }),
    blueprint: buildBlueprint(ctx, {
      lane: opts.lane, symbol: opts.symbol,
      entry: opts.entry ?? opts.price, stop: opts.stop, target: opts.target,
      disposition: opts.disposition, source: opts.source,
    }),
  };
  for (const p of STAMP_PACKS) {
    if (explicit?.[p]) packs[p] = { ...packs[p], ...explicit[p] };
  }
  return packs;
}

const packKnown = (pack: Record<string, any>): boolean =>
  Object.entries(pack).some(([k, v]) =>
    // Labels/flags alone never make a pack known (gamma feed note,
    // lane-quality label, countertrend flag, shape source tag).
    !['gamma', 'laneQuality', 'thinCountertrend', 'shapeSource', 'presentCount', 'totalFields', 'present', 'missing', 'complete', 'status', 'zones'].includes(k)
    && v != null && v !== false && v !== 'unknown' && v !== 'unknown_no_dealer_gamma_feed' && v !== 'off');

export function buildCandidateStamp(input: CandidateStampInput, now = new Date()): BuiltStamp {
  const lane = (STAMP_LANES as readonly string[]).includes(input.lane) ? input.lane : 'fx';
  const symbol = (s(input.symbol) ?? 'unknown').toUpperCase().replace('/', '');
  const direction = stampDirection(input.direction ?? ctxFind(input.context, ['direction']));
  const day = now.toISOString().slice(0, 10);
  const disposition = ['entered', 'blocked', 'warn', 'no_trade'].includes(input.disposition)
    ? input.disposition : 'warn';
  const bindingGate = s(input.bindingGate) ?? (disposition === 'entered' ? 'none' : 'unknown');
  const packs = buildPacks(input.context, input.packs, {
    lane, direction, price: n(input.entry), symbol,
    entry: n(input.entry), stop: n(input.stop), target: n(input.target),
    disposition, source: input.source,
  });
  return {
    userId: input.userId,
    lane, symbol, direction,
    strategy: s(input.strategy ?? ctxFind(input.context, ['strategy', 'model'])) ?? 'unknown',
    session: stampSession(input.hourUtc ?? now.getUTCHours(), input.session ?? ctxFind(input.context, ['session', 'session_et'])),
    mtf: stampMtf(input.context, input as any),
    disposition, bindingGate,
    entry: n(input.entry), stop: n(input.stop), target: n(input.target),
    score: n(input.score ?? ctxFind(input.context, ['score', 'confidence', 'rescueScore'])),
    verdict: s(input.verdict ?? ctxFind(input.context, ['ai_judge_verdict', 'verdict'])) ?? 'unknown',
    packs,
    knownPacks: STAMP_PACKS.filter((p) => packKnown(packs[p])),
    // Dedupe symbol/direction/day per disposition+gate: one stamp per
    // independent opportunity, guard spam cannot inflate cohorts.
    dedupeKey: [input.userId, lane, symbol, direction, day, disposition, bindingGate].join('|'),
    day,
    source: s(input.source) ?? 'candidate_birth',
  };
}

let _ensured: Promise<void> | null = null;
export function ensureCandidateStampTables(): Promise<void> {
  if (!_ensured) {
    _ensured = pool.query(`
      CREATE TABLE IF NOT EXISTS candidate_stamps (
        id serial PRIMARY KEY,
        user_id integer NOT NULL,
        lane text NOT NULL, symbol text NOT NULL, direction text NOT NULL,
        strategy text, session text, mtf text,
        disposition text NOT NULL, binding_gate text,
        entry double precision, stop_loss double precision, target double precision,
        score double precision, verdict text,
        packs jsonb NOT NULL DEFAULT '{}'::jsonb,
        known_packs text[] NOT NULL DEFAULT '{}',
        dedupe_key text NOT NULL UNIQUE,
        day date NOT NULL DEFAULT CURRENT_DATE,
        source text,
        outcome_r double precision,
        stamped_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE INDEX IF NOT EXISTS candidate_stamps_user_at ON candidate_stamps (user_id, stamped_at DESC);
      CREATE INDEX IF NOT EXISTS candidate_stamps_lane_disp ON candidate_stamps (lane, disposition, day);
    `).then(() => undefined).catch((e) => { _ensured = null; throw e; });
  }
  return _ensured;
}

/** Fail-open stamp writer. Never throws, never gates, never blocks. */
export function stampCandidate(input: CandidateStampInput): Promise<boolean> {
  if (!candidateStampsOn() || !input?.userId) return Promise.resolve(false);
  let built: BuiltStamp;
  try { built = buildCandidateStamp(input); } catch { return Promise.resolve(false); }
  return ensureCandidateStampTables()
    .then(() => pool.query(
      `INSERT INTO candidate_stamps
         (user_id, lane, symbol, direction, strategy, session, mtf,
          disposition, binding_gate, entry, stop_loss, target, score,
          verdict, packs, known_packs, dedupe_key, day, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16,$17,$18,$19)
       ON CONFLICT (dedupe_key) DO UPDATE SET
         packs = candidate_stamps.packs || EXCLUDED.packs,
         known_packs = EXCLUDED.known_packs,
         score = coalesce(EXCLUDED.score, candidate_stamps.score),
         verdict = CASE WHEN EXCLUDED.verdict <> 'unknown' THEN EXCLUDED.verdict ELSE candidate_stamps.verdict END`,
      [built.userId, built.lane, built.symbol, built.direction, built.strategy,
       built.session, built.mtf, built.disposition, built.bindingGate,
       built.entry, built.stop, built.target, built.score, built.verdict,
       JSON.stringify(built.packs), built.knownPacks, built.dedupeKey,
       built.day, built.source]))
    .then(() => true)
    .catch(() => false);
}

/** Grade stamps against resolved outcomes, entered vs blocked both
 *  sides. Bounded, fail-open; matching is symbol+direction+day. */
export async function gradeCandidateStamps(userId: number, days = 90): Promise<number> {
  if (!candidateStampsOn()) return 0;
  const d = String(Math.max(1, Math.min(180, days)));
  let graded = 0;
  const run = async (sql: string) => {
    try { const r = await pool.query(sql, [userId, d]); graded += r.rowCount || 0; } catch { /* honest skip */ }
  };
  await ensureCandidateStampTables().catch(() => {});
  // FX: resolved shadow + guard-block counterfactual decisions.
  await run(`
    UPDATE candidate_stamps cs SET outcome_r = sub.r
      FROM (SELECT DISTINCT ON (symbol, direction, day) symbol, direction, day, r
              FROM (SELECT upper(replace(symbol,'/','')) AS symbol,
                           CASE WHEN upper(direction)='BUY' THEN 'long' ELSE 'short' END AS direction,
                           (created_at AT TIME ZONE 'UTC')::date AS day,
                           r_multiple AS r
                      FROM fx_model_decisions
                     WHERE user_id=$1 AND r_multiple IS NOT NULL
                       AND created_at > now() - ($2 || ' days')::interval
                     ORDER BY created_at ASC) x
             ORDER BY symbol, direction, day) sub
     WHERE cs.user_id=$1 AND cs.lane='fx' AND cs.outcome_r IS NULL
       AND cs.symbol=sub.symbol AND cs.direction=sub.direction AND cs.day=sub.day`);
  // Kalshi perp closes.
  await run(`
    UPDATE candidate_stamps cs SET outcome_r = sub.r
      FROM (SELECT DISTINCT ON (ticker, direction, day) ticker, direction, day, r
              FROM (SELECT ticker, direction,
                           (closed_at AT TIME ZONE 'UTC')::date AS day, r_multiple AS r
                      FROM kalshi_perp_shadow_trades
                     WHERE user_id=$1 AND status='closed' AND r_multiple IS NOT NULL
                       AND closed_at > now() - ($2 || ' days')::interval
                     ORDER BY closed_at ASC) x
             ORDER BY ticker, direction, day) sub
     WHERE cs.user_id=$1 AND cs.lane='kalshi_perp' AND cs.outcome_r IS NULL
       AND cs.symbol=sub.ticker AND cs.direction=sub.direction AND cs.day=sub.day`);
  // Crypto/Sol closes.
  await run(`
    UPDATE candidate_stamps cs SET outcome_r = sub.r
      FROM (SELECT DISTINCT ON (symbol, direction, day) symbol, direction, day, r
              FROM (SELECT symbol,
                           CASE WHEN direction LIKE '%short%' THEN 'short' ELSE 'long' END AS direction,
                           (closed_at AT TIME ZONE 'UTC')::date AS day, r_multiple AS r
                      FROM crypto_shadow_trades
                     WHERE user_id=$1 AND status='closed' AND r_multiple IS NOT NULL
                       AND closed_at > now() - ($2 || ' days')::interval
                     ORDER BY closed_at ASC) x
             ORDER BY symbol, direction, day) sub
     WHERE cs.user_id=$1 AND cs.lane IN ('crypto','sol') AND cs.outcome_r IS NULL
       AND cs.symbol=sub.symbol AND cs.direction=sub.direction AND cs.day=sub.day`);
  return graded;
}

export interface CandidateStampsReport {
  enabled: boolean; windowDays: number;
  /** Requested lane or null = legacy all-lane aggregate. */
  lane: string | null;
  /** False only for an unknown lane (all stamp lanes are applicable). */
  laneApplicable: boolean;
  floors: { cell: number; arm: number };
  totals: { stamps: number; entered: number; blocked: number; warn: number; graded: number };
  byLane: Array<{ lane: string; stamps: number; entered: number; blocked: number }>;
  byGate: Array<{ gate: string; n: number; graded: number; avgR: number | null }>;
  byMtf: Array<{ mtf: string; n: number; graded: number; avgR: number | null }>;
  packs: Array<{ pack: string; known: number; floor: number; progressPct: number }>;
  enteredVsBlocked: Array<{ disposition: string; n: number; graded: number; winRate: number | null; avgR: number | null }>;
  recent: Array<Record<string, any>>;
  verdict: string; note: string;
}

/** lane undefined = legacy all-lane aggregate. lane set = EVERY
 *  aggregate (totals, byLane, byGate, byMtf, packs known,
 *  enteredVsBlocked, recent) filtered by candidate_stamps.lane, so
 *  byLane then contains only that lane. */
export async function getCandidateStamps(userId: number, days = 90, lane?: string): Promise<CandidateStampsReport> {
  const d = Math.max(1, Math.min(180, days));
  const laneFilter = lane ? String(lane) : null;
  const out: CandidateStampsReport = {
    enabled: candidateStampsOn(), windowDays: d,
    lane: laneFilter,
    laneApplicable: laneFilter == null
      || (STAMP_LANES as readonly string[]).includes(laneFilter),
    floors: { cell: STAMP_MIN_CELL, arm: STAMP_MIN_ARM },
    totals: { stamps: 0, entered: 0, blocked: 0, warn: 0, graded: 0 },
    byLane: [], byGate: [], byMtf: [],
    packs: STAMP_PACKS.map((pack) => ({ pack, known: 0, floor: STAMP_MIN_ARM, progressPct: 0 })),
    enteredVsBlocked: [], recent: [],
    verdict: laneFilter
      ? `No ${laneFilter} candidate stamps yet — honest zero. Writers fire at candidate birth once this build is live.`
      : 'No candidate stamps yet — honest zero. Writers fire at candidate birth once this build is live.',
    note: 'Pre-gate candidate stamps: entered + blocked both sides, deduped symbol/direction/day, floors cell 30 / arm 50. Stamp/warn only — nothing here moves a gate, 88, live, auto, sizing, or AI pool. Gamma unknown (no dealer feed). CANDIDATE_STAMPS=off kills.'
      + (laneFilter ? ` Lane-filtered to ${laneFilter} only — totals/packs/gates/MTF/entered-vs-blocked/recent count no other lane.` : ''),
  };
  if (!out.enabled) return out;
  try {
    await ensureCandidateStampTables();
    await gradeCandidateStamps(userId, d).catch(() => 0);
    const w = `user_id=$1 AND stamped_at > now() - ($2 || ' days')::interval`
      + (laneFilter ? ` AND lane=$3` : '');
    const args: any[] = laneFilter ? [userId, String(d), laneFilter] : [userId, String(d)];
    const [tot, lanes, gates, mtfs, packs, evb, recent] = await Promise.all([
      pool.query(`SELECT count(*)::int stamps,
                    count(*) FILTER (WHERE disposition='entered')::int entered,
                    count(*) FILTER (WHERE disposition='blocked')::int blocked,
                    count(*) FILTER (WHERE disposition IN ('warn','no_trade'))::int warn,
                    count(*) FILTER (WHERE outcome_r IS NOT NULL)::int graded
                   FROM candidate_stamps WHERE ${w}`, args),
      pool.query(`SELECT lane, count(*)::int stamps,
                    count(*) FILTER (WHERE disposition='entered')::int entered,
                    count(*) FILTER (WHERE disposition='blocked')::int blocked
                   FROM candidate_stamps WHERE ${w} GROUP BY lane ORDER BY stamps DESC`, args),
      pool.query(`SELECT binding_gate AS gate, count(*)::int n,
                    count(*) FILTER (WHERE outcome_r IS NOT NULL)::int graded,
                    avg(outcome_r)::float AS "avgR"
                   FROM candidate_stamps WHERE ${w} AND disposition='blocked'
                   GROUP BY binding_gate ORDER BY n DESC LIMIT 12`, args),
      pool.query(`SELECT mtf, count(*)::int n,
                    count(*) FILTER (WHERE outcome_r IS NOT NULL)::int graded,
                    avg(outcome_r)::float AS "avgR"
                   FROM candidate_stamps WHERE ${w} GROUP BY mtf ORDER BY n DESC`, args),
      pool.query(`SELECT p AS pack, count(*)::int known
                   FROM candidate_stamps, unnest(known_packs) AS p
                   WHERE ${w} GROUP BY p`, args),
      pool.query(`SELECT disposition, count(*)::int n,
                    count(*) FILTER (WHERE outcome_r IS NOT NULL)::int graded,
                    avg(CASE WHEN outcome_r > 0 THEN 1.0 WHEN outcome_r IS NOT NULL THEN 0.0 END)::float AS "winRate",
                    avg(outcome_r)::float AS "avgR"
                   FROM candidate_stamps WHERE ${w}
                   GROUP BY disposition ORDER BY n DESC`, args),
      pool.query(`SELECT to_char(day,'YYYY-MM-DD') AS day, lane, symbol, direction,
                    strategy, session, mtf, disposition,
                    binding_gate AS "bindingGate", score, verdict,
                    outcome_r AS "outcomeR", known_packs AS "knownPacks",
                    stamped_at AS "stampedAt"
                   FROM candidate_stamps WHERE ${w}
                   ORDER BY stamped_at DESC LIMIT 12`, args),
    ]);
    out.totals = tot.rows[0];
    out.byLane = lanes.rows;
    out.byGate = gates.rows;
    out.byMtf = mtfs.rows;
    const knownMap = new Map(packs.rows.map((r: any) => [r.pack, Number(r.known)]));
    out.packs = STAMP_PACKS.map((pack) => {
      const known = knownMap.get(pack) || 0;
      return { pack, known, floor: STAMP_MIN_ARM, progressPct: Math.min(100, Math.round((known / STAMP_MIN_ARM) * 100)) };
    });
    out.enteredVsBlocked = evb.rows;
    out.recent = recent.rows;
    out.verdict = out.totals.stamps === 0
      ? out.verdict
      : `${out.totals.stamps} deduped ${laneFilter ? `${laneFilter} ` : ''}candidate stamps (${out.totals.entered} entered / ${out.totals.blocked} blocked / ${out.totals.warn} warn), ${out.totals.graded} graded against outcomes. Pack known counts below — cohorts claim nothing until ${STAMP_MIN_CELL} cell / ${STAMP_MIN_ARM} arm floors fill.`;
  } catch { /* honest zero */ }
  return out;
}

export function candidateStampsHealth(): {
  enabled: boolean; floors: { cell: number; arm: number };
  lanes: readonly string[]; packs: readonly string[]; note: string;
} {
  return {
    enabled: candidateStampsOn(),
    floors: { cell: STAMP_MIN_CELL, arm: STAMP_MIN_ARM },
    lanes: STAMP_LANES, packs: STAMP_PACKS,
    note: 'Pre-gate candidate stamp wiring: stamp at candidate birth before gates, entered + blocked both sides, MTF/range/chase/SMC/rescue/verdict + all shadow packs, fail-open writer, deduped symbol/direction/day, gamma unknown — stamp/warn only, CANDIDATE_STAMPS=off kills',
  };
}

// ── Blueprint report: complete vs incomplete cohorts ─────────────────
export interface BlueprintReport {
  enabled: boolean; windowDays: number;
  floors: { cell: number; arm: number };
  fields: readonly string[];
  totals: { stamps: number; complete: number; incomplete: number; graded: number };
  cohorts: Array<{ cohort: string; n: number; graded: number; winRate: number | null; avgR: number | null; floorMet: boolean }>;
  byLane: Array<{ lane: string; n: number; complete: number; graded: number }>;
  missingFields: Array<{ field: string; n: number }>;
  recent: Array<Record<string, any>>;
  verdict: string; note: string;
}

export async function getBlueprint(userId: number, days = 90, lane?: string): Promise<BlueprintReport> {
  const d = Math.max(1, Math.min(180, days));
  const out: BlueprintReport = {
    enabled: blueprintStampOn(), windowDays: d,
    floors: { cell: STAMP_MIN_CELL, arm: STAMP_MIN_ARM },
    fields: BLUEPRINT_FIELDS,
    totals: { stamps: 0, complete: 0, incomplete: 0, graded: 0 },
    cohorts: [], byLane: [], missingFields: [], recent: [],
    verdict: 'No blueprint stamps yet — honest zero. Tape starts when this build is live.',
    note: 'Lesson 9 blueprint: market+timeframe, exact trigger, entry/stop/target written, small same size, count cost, shadow-logged. Complete vs incomplete graded both sides, floors cell 30 / arm 50. Stamp only — incomplete never blocks here. BLUEPRINT_STAMP=off kills.',
  };
  if (!out.enabled) return out;
  try {
    await ensureCandidateStampTables();
    await gradeCandidateStamps(userId, d).catch(() => 0);
    const laneOk = lane && (STAMP_LANES as readonly string[]).includes(lane) ? lane : null;
    const w = `user_id=$1 AND stamped_at > now() - ($2 || ' days')::interval AND packs ? 'blueprint'`
      + (laneOk ? ` AND lane=$3` : '');
    const args: any[] = laneOk ? [userId, String(d), laneOk] : [userId, String(d)];
    const completeSql = `(packs->'blueprint'->>'complete') = 'true'`;
    const [tot, cohorts, lanes, missing, recent] = await Promise.all([
      pool.query(`SELECT count(*)::int stamps,
                    count(*) FILTER (WHERE ${completeSql})::int complete,
                    count(*) FILTER (WHERE NOT ${completeSql})::int incomplete,
                    count(*) FILTER (WHERE outcome_r IS NOT NULL)::int graded
                   FROM candidate_stamps WHERE ${w}`, args),
      pool.query(`SELECT CASE WHEN ${completeSql} THEN 'complete' ELSE 'incomplete' END AS cohort,
                    count(*)::int n,
                    count(*) FILTER (WHERE outcome_r IS NOT NULL)::int graded,
                    avg(CASE WHEN outcome_r > 0 THEN 1.0 WHEN outcome_r IS NOT NULL THEN 0.0 END)::float AS "winRate",
                    avg(outcome_r)::float AS "avgR"
                   FROM candidate_stamps WHERE ${w} GROUP BY cohort ORDER BY cohort`, args),
      pool.query(`SELECT lane, count(*)::int n,
                    count(*) FILTER (WHERE ${completeSql})::int complete,
                    count(*) FILTER (WHERE outcome_r IS NOT NULL)::int graded
                   FROM candidate_stamps WHERE ${w} GROUP BY lane ORDER BY n DESC`, args),
      pool.query(`SELECT m AS field, count(*)::int n
                   FROM candidate_stamps, jsonb_array_elements_text(packs->'blueprint'->'missing') AS m
                   WHERE ${w} GROUP BY m ORDER BY n DESC`, args),
      pool.query(`SELECT to_char(day,'YYYY-MM-DD') AS day, lane, symbol, direction, disposition,
                    binding_gate AS "bindingGate", outcome_r AS "outcomeR",
                    packs->'blueprint' AS "blueprintPack"
                   FROM candidate_stamps WHERE ${w} ORDER BY stamped_at DESC LIMIT 12`, args),
    ]);
    out.totals = tot.rows[0];
    out.cohorts = cohorts.rows.map((r: any) => ({ ...r, floorMet: r.graded >= STAMP_MIN_CELL }));
    out.byLane = lanes.rows;
    out.missingFields = missing.rows;
    out.recent = recent.rows;
    out.verdict = out.totals.stamps === 0 ? out.verdict
      : `${out.totals.complete} complete vs ${out.totals.incomplete} incomplete blueprints, ${out.totals.graded} graded. ` +
        (out.missingFields.length ? `Most-missing line: ${out.missingFields[0].field} (${out.missingFields[0].n}). ` : '') +
        `Cohorts claim nothing under ${STAMP_MIN_CELL} graded per cell / ${STAMP_MIN_ARM} per arm.`;
  } catch { /* honest zero */ }
  return out;
}

export function blueprintHealth(): {
  enabled: boolean; fields: readonly string[]; lanes: readonly string[];
  floors: { cell: number; arm: number }; note: string;
} {
  return {
    enabled: blueprintStampOn(), fields: BLUEPRINT_FIELDS, lanes: STAMP_LANES,
    floors: { cell: STAMP_MIN_CELL, arm: STAMP_MIN_ARM },
    note: 'Lesson 9 blueprint completeness stamp every candidate all lanes: market/timeframe/trigger/entry/stop/target/size/cost/shadowLogged, complete vs incomplete cohorts floors 30/50 — stamp only, never blocks, gates/88/live/auto/sizing/pool untouched, BLUEPRINT_STAMP=off kills',
  };
}
