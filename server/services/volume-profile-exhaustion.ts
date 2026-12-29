// ─────────────────────────────────────────────────────────────────────────────
// VOLUME PROFILE EXHAUSTION / ABSORPTION SHADOW PACK (2026-12-25, Chris's tap).
// Ruler (@poxisfx, ES/NQ): breakout to new highs on DECLINING buying volume =
// exhaustion, price rubber-bands back to the POC (point of control). Heavy
// selling INTO the POC while price holds = absorption (bids absorbing) —
// buy the POC hold, stop through/under the POC, target the breakout high.
// Price slices THROUGH the POC instead = stay out, no hold, no trade.
// Mirror for new lows / heavy buying into POC from above.
// Shadow/stamp-only, data-quality order: Kalshi perp FIRST (real exchange
// volume; vp_poc/vp_vah/vp_val already stamped in kalshi context), crypto
// next (real traded volume, delta = buy-share PROXY, POC not stored yet),
// FX proxy-labeled (OTC tick volume is a proxy, never real volume), Sol
// last with DEX wash/thin caution. Derived at read from durable context;
// push-by-push volumes / heavy-at-POC were never stored, so exhaustion and
// absorption read 'unknown' until stamps land — never invented.
// NEVER moves a gate/threshold/live/auto/sizing flag; rescue 88 untouched;
// Polymarket stopped untouched. Kill switch: VOLUME_PROFILE=off.
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';
import { aggregateCells, dedupeRulerRows, type Cell, type RulerRow } from './ruler-audit';
import { registerTrial } from './experiment-registry';

export const volumeProfileOn = (): boolean => process.env.VOLUME_PROFILE !== 'off';
export const VP_MIN_CELL = 30;
export const VP_MIN_ARM = 50; // POC-hold cohort verdict floor (50-close screen)
export const VP_STRATEGY = 'poc_hold_absorption';
export const DELTA_STRATEGY = 'delta_node_absorption';
export const DELTA_DEEP_IMBALANCE = 0.6; // |buy-sell|/total at node = deep red/green
/** Volume-quality label per lane — the honesty stamp on every cell. */
export const VP_LANE_QUALITY: Record<string, string> = {
  kalshi_perp: 'real_exchange_volume',
  crypto: 'real_traded_volume_delta_proxy',
  fx: 'proxy-volume', // OTC tick volume, not traded volume
  sol: 'dex_wash_thin_caution',
};
export const vpLaneQuality = (lane: string): string => VP_LANE_QUALITY[lane] ?? 'unknown';

const num = (v: any): number | null => {
  const n = Number(v);
  return v != null && Number.isFinite(n) && n > 0 ? n : null;
};
const r3 = (v: number) => Math.round(v * 1000) / 1000;

export interface PocStamp {
  position: string;   // above_value | inside_value | below_value | unknown
  vsPoc: string;      // above_poc | at_poc | below_poc | unknown
  distanceAtr: number | null; // signed (price-poc)/ATR, rubber-band stretch
  rubberBand: string; // at_poc | near_poc | stretched | extreme_stretch | unknown
}
/** POC/VAH/VAL stamp. Missing levels = unknown, never invented. At a value
 *  edge exactly = still inside value (not broken out until past the edge). */
export function pocStamp(input: {
  price?: number | null; poc?: number | null;
  vah?: number | null; val?: number | null; atr?: number | null;
}): PocStamp {
  const price = num(input.price), poc = num(input.poc);
  const vah = num(input.vah), val = num(input.val), atr = num(input.atr);
  const position = price == null || vah == null || val == null || vah <= val ? 'unknown'
    : price > vah ? 'above_value' : price < val ? 'below_value' : 'inside_value';
  const distanceAtr = price != null && poc != null && atr != null
    ? r3((price - poc) / atr) : null;
  const vsPoc = price == null || poc == null ? 'unknown'
    : distanceAtr != null
      ? (Math.abs(distanceAtr) <= 0.25 ? 'at_poc' : distanceAtr > 0 ? 'above_poc' : 'below_poc')
      : price === poc ? 'at_poc' : price > poc ? 'above_poc' : 'below_poc';
  const rubberBand = distanceAtr == null ? 'unknown'
    : Math.abs(distanceAtr) <= 0.25 ? 'at_poc'
    : Math.abs(distanceAtr) <= 1 ? 'near_poc'
    : Math.abs(distanceAtr) <= 2 ? 'stretched' : 'extreme_stretch';
  return { position, vsPoc, distanceAtr, rubberBand };
}

/** Exhaustion: 3 pushes to new extremes on strictly declining volume.
 *  Expanding volume into the extreme = continuation fuel, NOT exhaustion.
 *  Fewer than 3 pushes / missing volumes = unknown, never guessed. */
export function exhaustionStamp(input: {
  side?: string | null; // 'up' (new highs) | 'down' (new lows)
  pushVolumes?: Array<number | null | undefined> | null;
  madeNewExtreme?: Array<boolean | null | undefined> | null;
}): string {
  const side = String(input.side || '').toLowerCase();
  if (side !== 'up' && side !== 'down') return 'unknown';
  const vols = (input.pushVolumes || []).slice(-3);
  if (vols.length < 3 || vols.some((v) => num(v) == null)) return 'unknown';
  const [a, b, c] = vols.map((v) => Number(v));
  if (input.madeNewExtreme) {
    const ex = input.madeNewExtreme.slice(-3);
    if (ex.length < 3 || ex.some((e) => e !== true)) return 'no_new_extreme_pushes';
  }
  if (a > b && b > c) return side === 'up' ? 'exhaustion_up' : 'exhaustion_down';
  if (a < b && b < c) return side === 'up' ? 'expanding_up' : 'expanding_down';
  return 'mixed_push_volume';
}

export interface AbsorptionStamp { absorption: string; deltaLabel: string }
/** Absorption at the POC: heavy volume into the POC + price holds.
 *  Heavy selling absorbed = poc_hold_long; heavy buying absorbed from
 *  above = poc_hold_short. Slice through the POC = stay out cohort.
 *  Delta is footprint only when supplied as such; buy-share / signed-flow
 *  inputs are labeled proxy, never dressed up as footprint delta. */
export function absorptionStamp(input: {
  price?: number | null; poc?: number | null; atr?: number | null;
  volumeRatio?: number | null; heavyVolume?: boolean | null;
  priceHeld?: boolean | null; slicedThrough?: boolean | null;
  flowSide?: string | null; // selling_into_poc | buying_into_poc
  deltaProxy?: number | null; // signed -1..1 proxy (e.g. 2*buyShare-1)
}): AbsorptionStamp {
  const deltaLabel = input.deltaProxy != null && Number.isFinite(Number(input.deltaProxy))
    ? 'delta_proxy' : 'delta_unknown';
  const poc = num(input.poc), price = num(input.price), atr = num(input.atr);
  if (input.slicedThrough === true) return { absorption: 'slice_through_poc_stay_out', deltaLabel };
  if (poc == null || price == null) return { absorption: 'unknown', deltaLabel };
  const distAtr = atr != null ? Math.abs(price - poc) / atr : null;
  const atPoc = distAtr != null ? distAtr <= 0.5 : price === poc;
  if (!atPoc) return { absorption: 'not_at_poc', deltaLabel };
  const heavy = input.heavyVolume === true
    || (input.volumeRatio != null && Number(input.volumeRatio) >= 1.5);
  const heavyKnown = input.heavyVolume != null || input.volumeRatio != null;
  if (!heavyKnown) return { absorption: 'unknown', deltaLabel };
  if (!heavy) return { absorption: 'no_absorption_light_volume', deltaLabel };
  if (input.priceHeld == null) return { absorption: 'heavy_at_poc_hold_unknown', deltaLabel };
  if (input.priceHeld !== true) return { absorption: 'slice_through_poc_stay_out', deltaLabel };
  const flow = String(input.flowSide || '').toLowerCase();
  const delta = input.deltaProxy != null ? Number(input.deltaProxy) : null;
  const selling = flow === 'selling_into_poc' || (delta != null && delta < 0);
  const buying = flow === 'buying_into_poc' || (delta != null && delta > 0);
  if (selling && !buying) return { absorption: 'poc_hold_long', deltaLabel };
  if (buying && !selling) return { absorption: 'poc_hold_short', deltaLabel };
  return { absorption: 'poc_hold_direction_unknown', deltaLabel };
}

/** The full shadow sequence cohort: exhaustion -> rubber-band snapback to
 *  POC -> absorption hold = poc_hold setup; slice-through = stay out. */
export function pocHoldCohort(exhaustion: string, absorption: string): string {
  if (absorption === 'slice_through_poc_stay_out') return 'slice_through_stay_out';
  if (exhaustion === 'exhaustion_up' && absorption === 'poc_hold_long') return 'poc_hold_long_setup';
  if (exhaustion === 'exhaustion_down' && absorption === 'poc_hold_short') return 'poc_hold_short_setup';
  if (absorption === 'poc_hold_long' || absorption === 'poc_hold_short') return 'absorption_without_exhaustion';
  if (exhaustion === 'exhaustion_up' || exhaustion === 'exhaustion_down') return 'exhaustion_no_absorption_yet';
  if (exhaustion === 'expanding_up' || exhaustion === 'expanding_down') return 'expanding_continuation_no_fade';
  if (exhaustion === 'unknown' || absorption === 'unknown') return 'unknown';
  return 'no_setup';
}


export interface DeltaBin { price?: number|null; volume?: number|null; buyVolume?: number|null; sellVolume?: number|null; delta?: number|null }
export interface DeltaProfileStamp {
  nodePrice:number|null; nodeShare:number|null; nodeIsPoc:boolean|null;
  hvnCount:number; imbalance:number|null; // -1 deep red .. +1 deep green
  aggression:string; // deep_red|deep_green|balanced|unknown
  deltaQuality:string; // footprint|delta_proxy|delta_unknown
  divergence:string; cohort:string; confirmation:string;
}
/** Delta profile beside volume profile (@zak.elga): volume = level, delta =
 *  side. Per-bin buy/sell = footprint; signed delta alone = proxy, labeled.
 *  HVN = bin >=10% of profile volume and >=1.5x median bin. Nearest HVN to
 *  price (else heaviest bin). Deep aggression + NO price progress = absorbed
 *  divergence; deep + progress = aggression accepted, stay out. Push-away
 *  from node = confirmation cohort. Missing bins/progress = unknown. */
export function deltaProfileStamp(input:{
  price?:number|null; poc?:number|null; bins?:DeltaBin[]|null;
  madeLowerLow?:boolean|null; madeHigherHigh?:boolean|null;
  pushedUpFromNode?:boolean|null; pushedDownFromNode?:boolean|null;
}):DeltaProfileStamp{
  const bins=(input.bins||[]).filter(b=>num(b.price)!=null && num(b.volume)!=null)
    .map(b=>({price:Number(b.price),volume:Number(b.volume),
      buy:b.buyVolume!=null&&Number.isFinite(Number(b.buyVolume))?Number(b.buyVolume):null,
      sell:b.sellVolume!=null&&Number.isFinite(Number(b.sellVolume))?Number(b.sellVolume):null,
      delta:b.delta!=null&&Number.isFinite(Number(b.delta))?Number(b.delta):null}));
  const unknown:DeltaProfileStamp={nodePrice:null,nodeShare:null,nodeIsPoc:null,hvnCount:0,
    imbalance:null,aggression:'unknown',deltaQuality:'delta_unknown',
    divergence:'unknown',cohort:'unknown',confirmation:'unknown'};
  if(bins.length<3) return unknown;
  const total=bins.reduce((a,b)=>a+b.volume,0); if(total<=0) return unknown;
  const vols=[...bins.map(b=>b.volume)].sort((a,b)=>a-b);
  const median=vols[Math.floor(vols.length/2)]||0;
  const hvns=bins.filter(b=>b.volume/total>=0.10 && b.volume>=1.5*median);
  const poolBins=hvns.length?hvns:[bins.reduce((a,b)=>b.volume>a.volume?b:a)];
  const price=num(input.price);
  const node=price!=null?poolBins.reduce((a,b)=>Math.abs(b.price-price)<Math.abs(a.price-price)?b:a)
    :poolBins.reduce((a,b)=>b.volume>a.volume?b:a);
  let imbalance:number|null=null, deltaQuality='delta_unknown';
  if(node.buy!=null&&node.sell!=null&&(node.buy+node.sell)>0){
    imbalance=r3((node.buy-node.sell)/(node.buy+node.sell)); deltaQuality='footprint';
  } else if(node.delta!=null&&node.volume>0){
    imbalance=r3(Math.max(-1,Math.min(1,node.delta/node.volume))); deltaQuality='delta_proxy';
  }
  const aggression=imbalance==null?'unknown':imbalance<=-DELTA_DEEP_IMBALANCE?'deep_red'
    :imbalance>=DELTA_DEEP_IMBALANCE?'deep_green':'balanced';
  let divergence='unknown',cohort='unknown',confirmation='unknown';
  if(aggression==='deep_red'){
    if(input.madeLowerLow===false){divergence='sellers_absorbed_no_lower_low';
      confirmation=input.pushedUpFromNode===true?'confirmed_push_up':input.pushedUpFromNode===false?'unconfirmed':'unknown';
      cohort=confirmation==='confirmed_push_up'?'delta_node_absorption_long_confirmed':'delta_node_absorption_long';}
    else if(input.madeLowerLow===true){divergence='aggression_accepted_down';cohort='aggression_accepted_down_stay_out';}
  } else if(aggression==='deep_green'){
    if(input.madeHigherHigh===false){divergence='buyers_absorbed_no_higher_high';
      confirmation=input.pushedDownFromNode===true?'confirmed_push_down':input.pushedDownFromNode===false?'unconfirmed':'unknown';
      cohort=confirmation==='confirmed_push_down'?'delta_node_absorption_short_confirmed':'delta_node_absorption_short';}
    else if(input.madeHigherHigh===true){divergence='aggression_accepted_up';cohort='aggression_accepted_up_stay_out';}
  } else if(aggression==='balanced'){divergence='no_deep_aggression';cohort='no_delta_setup';}
  const poc=num(input.poc);
  return {nodePrice:node.price,nodeShare:r3(node.volume/total),
    nodeIsPoc:poc!=null?node.price===poc:null,hvnCount:hvns.length,
    imbalance,aggression,deltaQuality,divergence,cohort,confirmation};
}

/** Shadow plan geometry: entry at POC hold, stop THROUGH the POC
 *  (0.25 ATR past it), target the prior breakout extreme. Unknown ATR or
 *  extreme = null leg, never invented. Measurement only, never an order. */
export function pocHoldPlan(input: {
  side?: string | null; poc?: number | null; atr?: number | null;
  priorHigh?: number | null; priorLow?: number | null;
}): { entry: number | null; stop: number | null; target: number | null } {
  const poc = num(input.poc), atr = num(input.atr);
  const side = String(input.side || '').toLowerCase();
  if (poc == null || (side !== 'long' && side !== 'short')) {
    return { entry: null, stop: null, target: null };
  }
  return {
    entry: poc,
    stop: atr != null ? r3(side === 'long' ? poc - 0.25 * atr : poc + 0.25 * atr) : null,
    target: num(side === 'long' ? input.priorHigh : input.priorLow),
  };
}

let _ensured: Promise<void> | null = null;
export function ensureVolumeProfileTables(): Promise<void> {
  if (!_ensured) {
    _ensured = pool.query(`CREATE TABLE IF NOT EXISTS volume_profile_stamps (
      id serial PRIMARY KEY, lane text NOT NULL, symbol text, direction text,
      price double precision, poc double precision, vah double precision,
      val double precision, atr double precision, volume_ratio double precision,
      delta_proxy double precision, position text, rubber_band text,
      exhaustion text, absorption text, cohort text, volume_quality text,
      stamped_at timestamptz NOT NULL DEFAULT now())`)
      .then(() => pool.query(`ALTER TABLE volume_profile_stamps
        ADD COLUMN IF NOT EXISTS delta_node_price double precision,
        ADD COLUMN IF NOT EXISTS delta_node_share double precision,
        ADD COLUMN IF NOT EXISTS delta_imbalance double precision,
        ADD COLUMN IF NOT EXISTS delta_aggression text,
        ADD COLUMN IF NOT EXISTS delta_quality text,
        ADD COLUMN IF NOT EXISTS delta_divergence text,
        ADD COLUMN IF NOT EXISTS delta_cohort text,
        ADD COLUMN IF NOT EXISTS delta_confirmation text`))
      .then(() => pool.query(`CREATE INDEX IF NOT EXISTS volume_profile_stamps_at ON volume_profile_stamps (stamped_at DESC)`))
      .then(() => undefined)
      .catch((e) => { _ensured = null; throw e; });
  }
  return _ensured;
}
/** Warn-only stamp writer for future candidates. NOT wired into any entry
 *  path (same as prior packs) — a caller must stamp push volumes / heavy-at-
 *  POC explicitly before exhaustion/absorption can read anything but
 *  unknown. Never throws, never gates. */
export function stampVolumeProfile(input: {
  lane: string; symbol?: string | null; direction?: string | null;
  price?: number | null; poc?: number | null; vah?: number | null;
  val?: number | null; atr?: number | null; volumeRatio?: number | null;
  deltaProxy?: number | null; pushSide?: string | null;
  pushVolumes?: Array<number | null> | null;
  madeNewExtreme?: Array<boolean | null> | null;
  heavyVolume?: boolean | null; priceHeld?: boolean | null;
  slicedThrough?: boolean | null; flowSide?: string | null;
  deltaBins?: DeltaBin[] | null; madeLowerLow?: boolean | null;
  madeHigherHigh?: boolean | null; pushedUpFromNode?: boolean | null;
  pushedDownFromNode?: boolean | null;
}): Promise<void> {
  if (!volumeProfileOn()) return Promise.resolve();
  const poc = pocStamp(input);
  const exhaustion = exhaustionStamp({
    side: input.pushSide, pushVolumes: input.pushVolumes,
    madeNewExtreme: input.madeNewExtreme,
  });
  const { absorption } = absorptionStamp(input);
  const delta = deltaProfileStamp({ price: input.price, poc: input.poc, bins: input.deltaBins, madeLowerLow: input.madeLowerLow, madeHigherHigh: input.madeHigherHigh, pushedUpFromNode: input.pushedUpFromNode, pushedDownFromNode: input.pushedDownFromNode });
  return ensureVolumeProfileTables()
    .then(() => pool.query(
      `INSERT INTO volume_profile_stamps
         (lane, symbol, direction, price, poc, vah, val, atr, volume_ratio,
          delta_proxy, position, rubber_band, exhaustion, absorption, cohort,
          volume_quality, delta_node_price, delta_node_share, delta_imbalance,
          delta_aggression, delta_quality, delta_divergence, delta_cohort, delta_confirmation)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)`,
      [input.lane, input.symbol ?? null, input.direction ?? null,
       input.price ?? null, input.poc ?? null, input.vah ?? null,
       input.val ?? null, input.atr ?? null, input.volumeRatio ?? null,
       input.deltaProxy ?? null, poc.position, poc.rubberBand, exhaustion,
       absorption, pocHoldCohort(exhaustion, absorption),
       vpLaneQuality(input.lane), delta.nodePrice, delta.nodeShare, delta.imbalance,
       delta.aggression, delta.deltaQuality, delta.divergence, delta.cohort, delta.confirmation]))
    .then(() => undefined).catch(() => {});
}

interface VpRow extends Omit<RulerRow, 'lane'> {
  lane: string; poc: PocStamp; exhaustion: string; absorption: string;
  cohort: string; deltaLabel: string; delta: DeltaProfileStamp;
}

/** Guards lane separation: optional lane filter for per-engine panels.
 *  lane undefined/null/'' = legacy aggregate across all lanes (unchanged
 *  for other callers/health). A valid lane (fx|kalshi_perp|sol|crypto)
 *  reads ONLY that lane's source rows — kalshi_perp_shadow_trades =
 *  kalshi_perp, fx_model_decisions/fx_brain_outcomes = fx, and
 *  crypto_shadow_trades split by chain (chain ~ /sol/i = sol, else
 *  crypto), so sol has a real source here and laneApplicable is true.
 *  volume_profile_stamps carries a lane column but this report does
 *  not read it, so there are no stamp counts to filter or exclude.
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

export interface VolumeProfileReport {
  enabled: boolean; windowDays: number; strategy: string;
  lane: string | null; laneApplicable: boolean;
  floors: { cell: number; arm: number };
  laneQuality: Record<string, string>;
  counts: {
    kalshiPerp: number; crypto: number; fx: number; sol: number;
    fxCandidates: number; pocKnown: number; exhaustionKnown: number;
    absorptionKnown: number; deltaKnown: number;
  };
  position: Cell[]; rubberBand: Cell[]; exhaustion: Cell[];
  absorption: Cell[]; pocHold: Cell[]; baseline: Cell[];
  deltaNode: Cell[]; deltaCohort: Cell[]; deltaStrategy: string;
  verdict: string; note: string;
}
const emptyReport = (days: number, lane: string | null = null,
  laneApplicable = true): VolumeProfileReport => ({
  enabled: volumeProfileOn(), windowDays: days, strategy: VP_STRATEGY,
  lane, laneApplicable,
  floors: { cell: VP_MIN_CELL, arm: VP_MIN_ARM }, laneQuality: VP_LANE_QUALITY,
  counts: {
    kalshiPerp: 0, crypto: 0, fx: 0, sol: 0, fxCandidates: 0,
    pocKnown: 0, exhaustionKnown: 0, absorptionKnown: 0, deltaKnown: 0,
  },
  position: [], rubberBand: [], exhaustion: [], absorption: [],
  pocHold: [], baseline: [], deltaNode: [], deltaCohort: [], deltaStrategy: DELTA_STRATEGY,
  verdict: 'No closes in window — honest zero, nothing claimed.',
  note: 'shadow only: POC/VAH/VAL + rubber-band, exhaustion, absorption, POC-hold + delta-profile node absorption (per-bin delta beside volume, HVN, deep red/green no-progress divergence, push-away confirmation, footprint vs proxy labeled); Kalshi real volume first, FX proxy-volume, Sol DEX caution; unknown stays unknown; VOLUME_PROFILE=off kills',
});
const BASELINE_STRATEGIES = new Set([
  'volume_profile', 'opt_volume_profile', 'order_flow', 'opt_order_flow',
  'vwap_mean_reversion', 'volume_explosion', 'order_flow_scalper',
  'opt_momentum', // TOP reference lane, measured beside, never relabeled
]);
const ctxNum = (c: Record<string, any>, ...keys: string[]): number | null => {
  for (const k of keys) { const n = num(c[k]); if (n != null) return n; }
  return null;
};

/** Per-user read. Never throws; missing tables = honest zeros. */
export async function getVolumeProfile(userId: number, days = 90,
  lane?: string | null): Promise<VolumeProfileReport> {
  const d = Math.max(1, Math.min(180, days));
  const laneScope = normalizeGuardLane(lane);
  const laneFilter = laneScope.invalid ? null : laneScope.lane;
  const out = emptyReport(d, laneScope.lane, laneScope.laneApplicable);
  if (laneScope.invalid) {
    out.verdict = `Invalid lane '${laneScope.lane}' — honest zero, no aggregate fallback.`;
    return out;
  }
  if (!out.enabled) return out;
  const rows: VpRow[] = [];
  const mkRow = (p: {
    lane: string; strategy: string; symbol: string; direction: string;
    day: string; r: number; price?: number | null; poc?: number | null;
    vah?: number | null; val?: number | null; atr?: number | null;
    exhaustion?: string; absorption?: string; deltaLabel?: string;
  }): VpRow => {
    const exhaustion = p.exhaustion ?? 'unknown';
    const absorption = p.absorption ?? 'unknown';
    return {
      lane: p.lane, strategy: p.strategy, symbol: p.symbol,
      direction: p.direction, day: p.day, r: p.r, regime: 'unknown',
      session: 'unknown', grade: null, entryArm: 'control',
      macroAlign: 'unknown', trap: null,
      poc: pocStamp(p), exhaustion, absorption,
      cohort: pocHoldCohort(exhaustion, absorption),
      deltaLabel: p.deltaLabel ?? 'delta_unknown',
      delta: deltaProfileStamp({ price: p.price, poc: p.poc }),
    };
  };

  // 1) Kalshi perp FIRST: real exchange volume, POC/VAH/VAL already stamped
  //    in context at entry. Push volumes / heavy-at-POC never stored, so
  //    exhaustion/absorption stay unknown until stampVolumeProfile lands.
  try {
    const { rows: kp } = await pool.query(
      `SELECT t.strategy, t.ticker AS symbol, t.direction, t.r_multiple AS r,
              t.entry_price, c.vp_poc, c.vp_vah, c.vp_val, c.atr_pct,
              (t.closed_at AT TIME ZONE 'UTC')::date::text AS day
         FROM kalshi_perp_shadow_trades t
         LEFT JOIN kalshi_perp_shadow_context c ON c.trade_id = t.id
        WHERE t.user_id=$1 AND t.status='closed' AND t.r_multiple IS NOT NULL
          AND coalesce(t.stats_invalid_reason,'') = ''
          AND t.closed_at > now() - ($2 || ' days')::interval
          AND ($3::text IS NULL OR $3::text = 'kalshi_perp')
        ORDER BY t.closed_at ASC`, [userId, String(d), laneFilter]);
    for (const x of kp) {
      const price = num(x.entry_price);
      const atr = price != null && num(x.atr_pct) != null
        ? price * Number(x.atr_pct) / 100 : null;
      rows.push(mkRow({
        lane: 'kalshi_perp', strategy: String(x.strategy),
        symbol: String(x.symbol), direction: String(x.direction),
        day: String(x.day), r: Number(x.r), price,
        poc: num(x.vp_poc), vah: num(x.vp_vah), val: num(x.vp_val), atr,
      }));
    }
  } catch { /* honest zero */ }

  // 2) Crypto/DeFi + Sol: real traded volume, buy-share delta PROXY, but no
  //    POC stored in context — position/absorption unknown, never invented.
  //    Sol split by chain, measured last under DEX wash/thin caution.
  try {
    const { rows: cr } = await pool.query(
      `SELECT t.strategy, t.symbol, t.direction, t.r_multiple AS r, t.chain,
              t.entry_price, c.atr_pct, c.buy_share_h1,
              (t.closed_at AT TIME ZONE 'UTC')::date::text AS day
         FROM crypto_shadow_trades t
         LEFT JOIN crypto_shadow_context c ON c.trade_id = t.id
        WHERE t.user_id=$1 AND t.status='closed' AND t.r_multiple IS NOT NULL
          AND t.closed_at > now() - ($2 || ' days')::interval
          AND ($3::text IS NULL
            OR ($3::text = 'sol' AND coalesce(t.chain, '') ILIKE '%sol%')
            OR ($3::text = 'crypto' AND coalesce(t.chain, '') NOT ILIKE '%sol%'))
        ORDER BY t.closed_at ASC`, [userId, String(d), laneFilter]);
    for (const x of cr) {
      const lane = /sol/i.test(String(x.chain || '')) ? 'sol' : 'crypto';
      const price = num(x.entry_price);
      const atr = price != null && num(x.atr_pct) != null
        ? price * Number(x.atr_pct) / 100 : null;
      const buyShare = x.buy_share_h1 != null ? Number(x.buy_share_h1) : null;
      rows.push(mkRow({
        lane, strategy: String(x.strategy), symbol: String(x.symbol),
        direction: String(x.direction), day: String(x.day), r: Number(x.r),
        price, atr,
        deltaLabel: buyShare != null && Number.isFinite(buyShare)
          ? 'delta_proxy' : 'delta_unknown',
      }));
    }
  } catch { /* honest zero */ }

  // 3) FX: POC/VAH/VAL in decision context where stored, labeled
  //    proxy-volume (OTC tick volume). Live closes carry no POC: unknown.
  try {
    const { rows: dec } = await pool.query(
      `SELECT symbol, direction, r_multiple AS r, context, entry_price,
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
      const vp = (ctx.volumeProfile && typeof ctx.volumeProfile === 'object')
        ? ctx.volumeProfile : {};
      rows.push(mkRow({
        lane: 'fx', strategy: String(x.strategy), symbol: String(x.symbol),
        direction: String(x.direction || ''), day: String(x.day),
        r: Number(x.r),
        price: ctxNum(ctx, 'price', 'entry_price') ?? num(x.entry_price),
        poc: ctxNum(vp, 'poc') ?? ctxNum(ctx, 'vp_poc', 'poc'),
        vah: ctxNum(vp, 'vah') ?? ctxNum(ctx, 'vp_vah', 'vah'),
        val: ctxNum(vp, 'val') ?? ctxNum(ctx, 'vp_val', 'val'),
        atr: ctxNum(ctx, 'atr'),
      }));
    }
  } catch { /* honest zero */ }
  try {
    const { rows: fx } = await pool.query(
      `SELECT symbol, direction, realised_rr AS r, entry_price,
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
      price: num(x.entry_price),
    }));
  } catch { /* honest zero */ }

  const deduped = dedupeRulerRows(rows as unknown as RulerRow[]) as unknown as VpRow[];
  out.counts.kalshiPerp = deduped.filter((r) => r.lane === 'kalshi_perp').length;
  out.counts.crypto = deduped.filter((r) => r.lane === 'crypto').length;
  out.counts.fx = deduped.filter((r) => r.lane === 'fx').length;
  out.counts.sol = deduped.filter((r) => r.lane === 'sol').length;
  out.counts.pocKnown = deduped.filter((r) => r.poc.position !== 'unknown').length;
  out.counts.exhaustionKnown = deduped.filter((r) => r.exhaustion !== 'unknown').length;
  out.counts.absorptionKnown = deduped.filter((r) => r.absorption !== 'unknown').length;
  out.counts.deltaKnown = deduped.filter((r) => r.delta.aggression !== 'unknown').length;
  const asRows = deduped as unknown as RulerRow[];
  out.position = aggregateCells(asRows, (r) => `${(r as unknown as VpRow).lane}:${(r as unknown as VpRow).poc.position}`, VP_MIN_CELL);
  out.rubberBand = aggregateCells(asRows, (r) => `${(r as unknown as VpRow).lane}:${(r as unknown as VpRow).poc.rubberBand}`, VP_MIN_CELL);
  out.exhaustion = aggregateCells(asRows, (r) => `${(r as unknown as VpRow).lane}:${(r as unknown as VpRow).exhaustion}`, VP_MIN_CELL);
  out.absorption = aggregateCells(asRows, (r) => `${(r as unknown as VpRow).lane}:${(r as unknown as VpRow).absorption}`, VP_MIN_CELL);
  out.pocHold = aggregateCells(asRows, (r) => `${(r as unknown as VpRow).lane}:${(r as unknown as VpRow).cohort}`, VP_MIN_ARM);
  out.deltaNode = aggregateCells(asRows, (r) => `${(r as unknown as VpRow).lane}:${(r as unknown as VpRow).delta.aggression}:${(r as unknown as VpRow).delta.deltaQuality}`, VP_MIN_CELL);
  out.deltaCohort = aggregateCells(asRows, (r) => `${(r as unknown as VpRow).lane}:${(r as unknown as VpRow).delta.cohort}`, VP_MIN_ARM);
  out.baseline = aggregateCells(
    deduped.filter((r) => BASELINE_STRATEGIES.has(r.strategy)) as unknown as RulerRow[],
    (r) => `${(r as unknown as VpRow).lane}:${r.strategy}`, VP_MIN_CELL);

  // Registered POC-hold trials, one per lane, 50-close screen each.
  for (const lane of (laneFilter ? [laneFilter] : ['kalshi_perp', 'crypto', 'fx', 'sol'])) {
    try {
      await registerTrial({
        userId, lane, strategy: VP_STRATEGY, kind: 'volume_profile_exhaustion',
        variantKey: `volume_profile:${lane}:poc_hold`,
        hypothesis: `${lane} (${vpLaneQuality(lane)}): exhaustion on declining push volume, rubber-band snapback to POC, heavy flow absorbed at POC with price holding (buy POC hold, stop through POC, target breakout extreme) beats slice-through-POC and expanding-volume continuation in shadow`,
        sampleTarget: VP_MIN_ARM,
        stopRule: 'forward shadow only; no gate/sizing/live/auto use without 50 fresh closes + owner tap',
        params: { lane, volumeQuality: vpLaneQuality(lane), cellFloor: VP_MIN_CELL },
      });
    } catch { /* feeder never breaks the read */ }
    try {
      await registerTrial({
        userId, lane, strategy: DELTA_STRATEGY, kind: 'delta_profile_node',
        variantKey: `volume_profile:${lane}:delta_node`,
        hypothesis: `${lane} (${vpLaneQuality(lane)}): deep delta aggression into a high-volume node with no price progress (deep red, no lower low / deep green, no higher high) = absorption divergence; push-away confirms; deep aggression WITH progress = accepted, stay out. Volume gave the level, delta gave the side`,
        sampleTarget: VP_MIN_ARM,
        stopRule: 'forward shadow only; no gate/sizing/live/auto use without 50 fresh closes + owner tap',
        params: { lane, volumeQuality: vpLaneQuality(lane), deepImbalance: DELTA_DEEP_IMBALANCE, cellFloor: VP_MIN_CELL },
      });
    } catch { /* feeder never breaks the read */ }
  }

  const hold = out.pocHold.filter((c) => c.key.includes('poc_hold_') && c.key.endsWith('_setup'));
  const holdN = hold.reduce((s, c) => s + c.n, 0);
  out.verdict = !deduped.length
    ? laneFilter
      ? `No ${laneFilter} closes in window — honest zero for this lane, nothing claimed.`
      : 'No closes in window — honest zero, nothing claimed.'
    : out.counts.exhaustionKnown === 0 && out.counts.absorptionKnown === 0
      ? laneFilter
        ? `Deduped ${laneFilter} closes ${deduped.length}; POC position known on ${out.counts.pocKnown}. Exhaustion/absorption known on 0 — push volumes and heavy-at-POC were never stored, delta-profile known on ${out.counts.deltaKnown} (per-bin delta never stored) — POC-hold/delta-node read unknown until candidate stamps land. Nothing proven either way.`
        : `Deduped closes Kalshi ${out.counts.kalshiPerp} / crypto ${out.counts.crypto} / FX ${out.counts.fx} (proxy-volume) / Sol ${out.counts.sol}; POC position known on ${out.counts.pocKnown}. Exhaustion/absorption known on 0 — push volumes and heavy-at-POC were never stored, delta-profile known on ${out.counts.deltaKnown} (per-bin delta never stored) — POC-hold/delta-node read unknown until candidate stamps land. Nothing proven either way.`
      : hold.some((c) => c.meetsFloor)
        ? `POC-hold setup floored in ${laneFilter ?? 'a lane'} (n=${holdN} total) — shadow evidence only, forward cohort + owner tap before any live talk.`
        : `POC-hold setup n=${holdN} below ${VP_MIN_ARM} floor per lane — no claim yet. Slice-through stays its own stay-out cohort.`;
  if (laneFilter) out.note = `${out.note}; lane filter: ${laneFilter} only`;
  return out;
}

export function volumeProfileHealth(): {
  enabled: boolean; strategy: string; deltaStrategy: string;
  floors: VolumeProfileReport['floors']; laneQuality: Record<string, string>;
  note: string;
} {
  return {
    enabled: volumeProfileOn(), strategy: VP_STRATEGY, deltaStrategy: DELTA_STRATEGY,
    floors: { cell: VP_MIN_CELL, arm: VP_MIN_ARM },
    laneQuality: VP_LANE_QUALITY,
    note: 'Volume + delta profile shadow: POC/VAH/VAL, exhaustion, absorption, POC-hold + delta-node absorption (HVN, deep red/green no-progress divergence, push-away confirmation, footprint vs proxy) — Kalshi real volume first, FX proxy-volume, Sol DEX caution, read-only, VOLUME_PROFILE=off kills',
  };
}
