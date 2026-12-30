// ─────────────────────────────────────────────────────────────────────────────
// LVN / GAMMA / CVD-FLOW + TPO STACKED-ZONE SHADOW PACK (2026-12-27, Chris).
// Reel 1 @flowread0: buy the LVN — same entry, opposite outcome. HVN =
// agreement (everybody traded there), LVN = almost nobody traded there, so
// price rejects fast OR breaks straight through to the next HVN. Gamma
// decides: positive gamma dealers buy dips / sell rips (push AGAINST the
// move, level holds); negative gamma dealers sell drops / buy rallies
// (push WITH the move, level breaks). Order-flow absorption: big sellers
// hit, price stops dropping, CVD makes a new low while price holds =
// bounce. No absorption = straight through to the next HVN. Check before
// click: node, gamma, absorption, next HVN.
// Reel 2 @cabatrades: three profiles, same session — Volume = WHERE
// (#267 POC/value), Delta = WHO was aggressive per price (#272), TPO =
// TIME, how long the market stayed at a price (GAP, built here). Single
// prints = price moved through quickly; heavy volume + little time =
// size pushed through; on a return to single prints you want a fast
// rejection. STACK: delta outlier + LVN + single prints at the same price
// = one zone; price returns, sellers push in, absorbed in the wick,
// buyers take control, trend. Profiles on the LAST session, mark the
// alignment, wait for the return, absorption in the wick.
//
// AUDIT FIRST — already running, NOT rebuilt here:
//  #267 volume profile POC/VAH/VAL, rubber-band, 3-push exhaustion,
//       heavy-at-POC absorption, POC-hold cohort.
//  #272 delta profile per-bin delta, HVN (>=10% share, >=1.5x median bin),
//       deep red/green node imbalance (>=0.6), no-progress divergence,
//       push-away confirmation, aggression-accepted stay-out.
//  #268 VWAP bands, #269 SMC confluence, #264 ruler, #265 gold, #266
//       London macro — untouched.
//  CVD already votes in FX (indicators.computeCVD, OHLCV-estimated delta
//       PROXY; orderflow-strategy divergence/absorption) — but the reel
//       form (CVD extreme + price holds, at a node, graded per lane) was
//       never stamped. LVN existed only as an AI-prompt field + chart
//       label, never classified or graded. Dealer gamma: NO feed exists
//       in FX/Kalshi-perp/crypto/Sol (the only "gamma" in the codebase is
//       Polymarket's Gamma API, unrelated and stopped) — gamma stamps
//       UNKNOWN until a real dealer-gamma source is wired; a supplied
//       proxy is labeled proxy, gamma is NEVER derived from price/vol.
// GAPS BUILT HERE (all engines, shadow/stamp/warn ONLY): LVN classification
// + node-to-node traversal (next HVN), gamma-regime stamp (honest
// unknown/proxy), CVD-extreme-vs-price-holds divergence, gamma x node x
// absorption hold-vs-break-through cohorts, TPO time-at-price + single
// prints, heavy-volume/little-time divergence, stacked-zone confluence
// (delta outlier + LVN + single prints, same price), return-to-zone +
// wick-absorption cohort, prior-session profile marking, check-before-
// click completeness stamp.
// NEVER moves a gate/threshold/88/MTF/H4/live/auto/sizing/AI-pool flag;
// Polymarket stopped untouched. Kill switch: LVN_GAMMA_FLOW=off.
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';
import { aggregateCells, dedupeRulerRows, type Cell, type RulerRow } from './ruler-audit';
import { registerTrial } from './experiment-registry';
import { vpLaneQuality, VP_LANE_QUALITY, DELTA_DEEP_IMBALANCE, type DeltaBin } from './volume-profile-exhaustion';

export const lvnGammaFlowOn = (): boolean => process.env.LVN_GAMMA_FLOW !== 'off';
export const LGF_MIN_CELL = 30;
export const LGF_MIN_ARM = 50; // hold/break + stacked-zone verdict floor
export const LGF_STRATEGY = 'lvn_gamma_flow';
export const TPO_STRATEGY = 'tpo_stacked_zone';
/** LVN = bin at most half the median bin's volume (almost nobody traded).
 *  HVN reuses the #272 rule exactly: >=10% of profile, >=1.5x median. */
export const LVN_MAX_MEDIAN_RATIO = 0.5;
export const HVN_MIN_SHARE = 0.10;
export const HVN_MIN_MEDIAN_RATIO = 1.5;

const num = (v: any): number | null => {
  const n = Number(v);
  return v != null && Number.isFinite(n) && n > 0 ? n : null;
};
const fin = (v: any): number | null => {
  const n = Number(v);
  return v != null && Number.isFinite(n) ? n : null;
};
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

export interface ProfileBin extends DeltaBin {
  timeUnits?: number | null; // TPO count: periods (e.g. 30m) spent at price
}
interface CleanBin {
  price: number; volume: number; buy: number | null; sell: number | null;
  delta: number | null; time: number | null;
}
const cleanBins = (bins?: ProfileBin[] | null): CleanBin[] =>
  (bins || [])
    .filter((b) => num(b.price) != null && num(b.volume) != null)
    .map((b) => ({
      price: Number(b.price), volume: Number(b.volume),
      buy: fin(b.buyVolume), sell: fin(b.sellVolume), delta: fin(b.delta),
      time: fin(b.timeUnits),
    }))
    .sort((a, b) => a.price - b.price);

export type NodeType = 'hvn' | 'lvn' | 'normal_node' | 'unknown';
const classifyVolume = (b: CleanBin, total: number, med: number): NodeType =>
  b.volume / total >= HVN_MIN_SHARE && b.volume >= HVN_MIN_MEDIAN_RATIO * med ? 'hvn'
  : med > 0 && b.volume <= LVN_MAX_MEDIAN_RATIO * med ? 'lvn' : 'normal_node';
/** Bin spacing (median gap) — "at a node" tolerance when ATR is missing. */
const binSpacing = (bins: CleanBin[]): number | null => {
  if (bins.length < 2) return null;
  const gaps = bins.slice(1).map((b, i) => b.price - bins[i].price).filter((g) => g > 0);
  return gaps.length ? median(gaps) : null;
};
const atTolerance = (atr: number | null, spacing: number | null): number | null =>
  atr != null ? 0.5 * atr : spacing != null ? 0.75 * spacing : null;

export interface NodeMapStamp {
  nodeType: NodeType;        // classification of the bin price sits at
  atNode: boolean | null;    // within tolerance of that bin
  nodePrice: number | null; nodeShare: number | null;
  hvnCount: number; lvnCount: number;
  nextHvnAbove: number | null; nextHvnBelow: number | null;
  /** Node-to-node traversal: distance (ATR) to the next HVN each way —
   *  the break-through target. Null leg = no HVN that way / no ATR. */
  traversalUpAtr: number | null; traversalDownAtr: number | null;
  /** Thin air between price and the next HVN = fast travel if it breaks. */
  lvnBetweenUp: boolean | null; lvnBetweenDown: boolean | null;
  profileSession: string;    // prior_session | current_session | unknown
}
/** LVN/HVN map over profile bins. HVN rule is #272's, reused not rebuilt;
 *  LVN + next-HVN traversal are the gap. <3 bins / no price = unknown. */
export function nodeMapStamp(input: {
  price?: number | null; bins?: ProfileBin[] | null; atr?: number | null;
  profileSession?: string | null;
}): NodeMapStamp {
  const session = ['prior_session', 'current_session'].includes(String(input.profileSession || ''))
    ? String(input.profileSession) : 'unknown';
  const unknown: NodeMapStamp = {
    nodeType: 'unknown', atNode: null, nodePrice: null, nodeShare: null,
    hvnCount: 0, lvnCount: 0, nextHvnAbove: null, nextHvnBelow: null,
    traversalUpAtr: null, traversalDownAtr: null,
    lvnBetweenUp: null, lvnBetweenDown: null, profileSession: session,
  };
  const bins = cleanBins(input.bins);
  const price = num(input.price);
  if (bins.length < 3 || price == null) return unknown;
  const total = bins.reduce((a, b) => a + b.volume, 0);
  if (total <= 0) return unknown;
  const med = median(bins.map((b) => b.volume));
  const typed = bins.map((b) => ({ ...b, type: classifyVolume(b, total, med) }));
  const nearest = typed.reduce((a, b) => Math.abs(b.price - price) < Math.abs(a.price - price) ? b : a);
  const tol = atTolerance(num(input.atr), binSpacing(bins));
  const hvns = typed.filter((b) => b.type === 'hvn');
  const above = hvns.filter((b) => b.price > price).sort((a, b) => a.price - b.price)[0] ?? null;
  const below = hvns.filter((b) => b.price < price).sort((a, b) => b.price - a.price)[0] ?? null;
  const atr = num(input.atr);
  const lvnBetween = (target: CleanBin | null, dir: 1 | -1): boolean | null => {
    if (!target) return null;
    return typed.some((b) => b.type === 'lvn'
      && (dir > 0 ? b.price > price && b.price < target.price
                  : b.price < price && b.price > target.price));
  };
  return {
    nodeType: nearest.type,
    atNode: tol != null ? Math.abs(nearest.price - price) <= tol : null,
    nodePrice: nearest.price, nodeShare: r3(nearest.volume / total),
    hvnCount: hvns.length, lvnCount: typed.filter((b) => b.type === 'lvn').length,
    nextHvnAbove: above?.price ?? null, nextHvnBelow: below?.price ?? null,
    traversalUpAtr: above && atr ? r3((above.price - price) / atr) : null,
    traversalDownAtr: below && atr ? r3((price - below.price) / atr) : null,
    lvnBetweenUp: lvnBetween(above, 1), lvnBetweenDown: lvnBetween(below, -1),
    profileSession: session,
  };
}

export interface GammaStamp {
  regime: string;   // positive_gamma | negative_gamma | near_gamma_flip | unknown
  quality: string;  // dealer_feed | proxy_labeled | unknown_no_dealer_gamma_feed
  dealerFlow: string; // buy_dips_sell_rips | sell_drops_buy_rallies | unknown
  flipDistanceAtr: number | null;
}
/** Dealer-gamma regime. HONEST: no lane feed carries options dealer gamma,
 *  so without an explicitly sourced input this reads unknown — gamma is
 *  never inferred from price, vol, or flow. Signed dealerGamma + source
 *  'dealer' = dealer_feed; source 'proxy' (incl. price-vs-flip only) =
 *  proxy_labeled; an unsourced number is not trusted as either. */
export function gammaStamp(input: {
  dealerGamma?: number | null; gammaFlip?: number | null;
  price?: number | null; atr?: number | null;
  gammaSource?: string | null; // 'dealer' | 'proxy'
}): GammaStamp {
  const price = num(input.price), flip = num(input.gammaFlip), atr = num(input.atr);
  const flipDistanceAtr = price != null && flip != null && atr != null
    ? r3((price - flip) / atr) : null;
  const unknown: GammaStamp = {
    regime: 'unknown', quality: 'unknown_no_dealer_gamma_feed',
    dealerFlow: 'unknown', flipDistanceAtr,
  };
  const source = String(input.gammaSource || '').toLowerCase();
  const g = fin(input.dealerGamma);
  let regime: string | null = null, quality: string | null = null;
  if (g != null && (source === 'dealer' || source === 'proxy')) {
    regime = g > 0 ? 'positive_gamma' : g < 0 ? 'negative_gamma' : 'near_gamma_flip';
    quality = source === 'dealer' ? 'dealer_feed' : 'proxy_labeled';
  } else if (price != null && flip != null && source === 'proxy') {
    // Price vs flip as a regime PROXY only, labeled as such.
    regime = flipDistanceAtr != null && Math.abs(flipDistanceAtr) <= 0.25 ? 'near_gamma_flip'
      : price > flip ? 'positive_gamma' : price < flip ? 'negative_gamma' : 'near_gamma_flip';
    quality = 'proxy_labeled';
  }
  if (!regime || !quality) return unknown;
  return {
    regime, quality, flipDistanceAtr,
    dealerFlow: regime === 'positive_gamma' ? 'buy_dips_sell_rips'
      : regime === 'negative_gamma' ? 'sell_drops_buy_rallies' : 'unknown',
  };
}

export interface CvdStamp {
  divergence: string;
  // sellers_absorbed_cvd_new_low_price_holds | buyers_absorbed_cvd_new_high_price_holds
  // cvd_confirms_down_no_absorption | cvd_confirms_up_no_absorption
  // cvd_no_extreme | unknown
  absorption: string; // absorbed_long | absorbed_short | no_absorption | unknown
  quality: string;    // footprint | ohlcv_proxy | delta_proxy | unknown
}
/** Reel absorption test: CVD pushes to a NEW extreme while price refuses
 *  to follow = the other side is absorbing (bounce / rejection). CVD
 *  extreme WITH price confirming = nobody absorbing, move continues.
 *  Distinct from #272 (per-bin node imbalance) and from the FX CVD votes
 *  (trend/aggression): this is cumulative-extreme vs price-hold, at a
 *  node, graded. Series form derives the extremes; flag form takes them
 *  as stamped. Missing either side = unknown, never guessed. */
export function cvdDivergenceStamp(input: {
  cvdMadeNewLow?: boolean | null; cvdMadeNewHigh?: boolean | null;
  priceMadeNewLow?: boolean | null; priceMadeNewHigh?: boolean | null;
  cvdSeries?: Array<number | null> | null;
  priceSeries?: Array<number | null> | null;
  cvdQuality?: string | null; // footprint | ohlcv_proxy | delta_proxy
}): CvdStamp {
  const quality = ['footprint', 'ohlcv_proxy', 'delta_proxy'].includes(String(input.cvdQuality || ''))
    ? String(input.cvdQuality) : 'unknown';
  let { cvdMadeNewLow, cvdMadeNewHigh, priceMadeNewLow, priceMadeNewHigh } = input;
  const extreme = (s?: Array<number | null> | null) => {
    const xs = (s || []).map(fin).filter((x): x is number => x != null);
    if (xs.length < 3) return null;
    const last = xs[xs.length - 1], prior = xs.slice(0, -1);
    return { newLow: last < Math.min(...prior), newHigh: last > Math.max(...prior) };
  };
  if (cvdMadeNewLow == null && cvdMadeNewHigh == null) {
    const e = extreme(input.cvdSeries);
    if (e) { cvdMadeNewLow = e.newLow; cvdMadeNewHigh = e.newHigh; }
  }
  if (priceMadeNewLow == null && priceMadeNewHigh == null) {
    const e = extreme(input.priceSeries);
    if (e) { priceMadeNewLow = e.newLow; priceMadeNewHigh = e.newHigh; }
  }
  const unknown: CvdStamp = { divergence: 'unknown', absorption: 'unknown', quality };
  if (cvdMadeNewLow == null || cvdMadeNewHigh == null
    || priceMadeNewLow == null || priceMadeNewHigh == null) return unknown;
  if (cvdMadeNewLow && !priceMadeNewLow)
    return { divergence: 'sellers_absorbed_cvd_new_low_price_holds', absorption: 'absorbed_long', quality };
  if (cvdMadeNewHigh && !priceMadeNewHigh)
    return { divergence: 'buyers_absorbed_cvd_new_high_price_holds', absorption: 'absorbed_short', quality };
  if (cvdMadeNewLow && priceMadeNewLow)
    return { divergence: 'cvd_confirms_down_no_absorption', absorption: 'no_absorption', quality };
  if (cvdMadeNewHigh && priceMadeNewHigh)
    return { divergence: 'cvd_confirms_up_no_absorption', absorption: 'no_absorption', quality };
  return { divergence: 'cvd_no_extreme', absorption: 'unknown', quality };
}

export interface TpoStamp {
  timeType: string; // single_print | low_time | high_time | normal_time | unknown
  timeUnits: number | null; timeShare: number | null;
  singlePrintCount: number;
  nearestSinglePrint: number | null;
  volumeTime: string;
  // heavy_volume_little_time_size_pushed_through | light_volume_long_time_acceptance
  // volume_time_aligned | unknown
}
/** TPO = TIME at price (reel 2 gap; volume=WHERE #267, delta=WHO #272).
 *  Single print = one TPO period at that price — market blew through.
 *  Heavy volume + little time at the same bin = size pushed through.
 *  No timeUnits on bins = unknown, never derived from volume. */
export function tpoStamp(input: {
  price?: number | null; bins?: ProfileBin[] | null;
}): TpoStamp {
  const unknown: TpoStamp = {
    timeType: 'unknown', timeUnits: null, timeShare: null,
    singlePrintCount: 0, nearestSinglePrint: null, volumeTime: 'unknown',
  };
  const bins = cleanBins(input.bins).filter((b) => b.time != null && b.time > 0);
  const price = num(input.price);
  if (bins.length < 3 || price == null) return unknown;
  const totalTime = bins.reduce((a, b) => a + (b.time as number), 0);
  const totalVol = bins.reduce((a, b) => a + b.volume, 0);
  if (totalTime <= 0 || totalVol <= 0) return unknown;
  const medTime = median(bins.map((b) => b.time as number));
  const medVol = median(bins.map((b) => b.volume));
  const nearest = bins.reduce((a, b) => Math.abs(b.price - price) < Math.abs(a.price - price) ? b : a);
  const t = nearest.time as number;
  const timeType = t <= 1 ? 'single_print'
    : medTime > 0 && t <= LVN_MAX_MEDIAN_RATIO * medTime ? 'low_time'
    : t / totalTime >= HVN_MIN_SHARE && t >= HVN_MIN_MEDIAN_RATIO * medTime ? 'high_time'
    : 'normal_time';
  const singles = bins.filter((b) => (b.time as number) <= 1);
  const heavyVol = nearest.volume / totalVol >= HVN_MIN_SHARE
    && nearest.volume >= HVN_MIN_MEDIAN_RATIO * medVol;
  const lightVol = medVol > 0 && nearest.volume <= LVN_MAX_MEDIAN_RATIO * medVol;
  const volumeTime = heavyVol && (timeType === 'single_print' || timeType === 'low_time')
    ? 'heavy_volume_little_time_size_pushed_through'
    : lightVol && timeType === 'high_time' ? 'light_volume_long_time_acceptance'
    : 'volume_time_aligned';
  return {
    timeType, timeUnits: t, timeShare: r3(t / totalTime),
    singlePrintCount: singles.length,
    nearestSinglePrint: singles.length
      ? singles.reduce((a, b) => Math.abs(b.price - price) < Math.abs(a.price - price) ? b : a).price
      : null,
    volumeTime,
  };
}

export interface StackedZoneStamp {
  score: number | null;        // 0..3, null when nothing is known
  known: number;               // components actually measurable (0..3)
  zone: string; // stacked_3of3 | stacked_2of3 | single_component | no_stack | unknown
  deltaOutlier: boolean | null; lvn: boolean | null; singlePrint: boolean | null;
  deltaSide: string; // deep_red | deep_green | balanced | unknown (reuses #272 bar)
}
/** Reel 2 STACK: delta outlier + LVN + single prints at the SAME price =
 *  one zone. All three read off the bin nearest price, so "same price"
 *  is structural, not eyeballed. Delta outlier reuses #272's deep bar
 *  (>=0.6 imbalance); footprint buy/sell preferred, signed delta = proxy
 *  imbalance, no delta on the bin = component unknown, score says so. */
export function stackedZoneStamp(input: {
  price?: number | null; bins?: ProfileBin[] | null;
}): StackedZoneStamp {
  const unknown: StackedZoneStamp = {
    score: null, known: 0, zone: 'unknown',
    deltaOutlier: null, lvn: null, singlePrint: null, deltaSide: 'unknown',
  };
  const bins = cleanBins(input.bins);
  const price = num(input.price);
  if (bins.length < 3 || price == null) return unknown;
  const total = bins.reduce((a, b) => a + b.volume, 0);
  if (total <= 0) return unknown;
  const med = median(bins.map((b) => b.volume));
  const bin = bins.reduce((a, b) => Math.abs(b.price - price) < Math.abs(a.price - price) ? b : a);
  const lvn = classifyVolume(bin, total, med) === 'lvn';
  const singlePrint = bin.time != null && bin.time > 0 ? bin.time <= 1 : null;
  let imbalance: number | null = null;
  if (bin.buy != null && bin.sell != null && bin.buy + bin.sell > 0)
    imbalance = (bin.buy - bin.sell) / (bin.buy + bin.sell);
  else if (bin.delta != null && bin.volume > 0)
    imbalance = Math.max(-1, Math.min(1, bin.delta / bin.volume));
  const deltaOutlier = imbalance != null ? Math.abs(imbalance) >= DELTA_DEEP_IMBALANCE : null;
  const deltaSide = imbalance == null ? 'unknown'
    : imbalance <= -DELTA_DEEP_IMBALANCE ? 'deep_red'
    : imbalance >= DELTA_DEEP_IMBALANCE ? 'deep_green' : 'balanced';
  const parts = [deltaOutlier, lvn, singlePrint];
  const known = parts.filter((p) => p != null).length;
  const score = parts.filter((p) => p === true).length;
  return {
    score, known, deltaOutlier, lvn, singlePrint, deltaSide,
    zone: known === 0 ? 'unknown'
      : score === 3 ? 'stacked_3of3'
      : score === 2 ? 'stacked_2of3'
      : score === 1 ? 'single_component' : 'no_stack',
  };
}

export interface FlowCohort {
  cohort: string;
  expected: string;
  // level_holds_bias | level_breaks_bias | conflict_gamma_vs_flow
  // flow_only_gamma_unknown | unknown
  checkBeforeClick: {
    nodeKnown: boolean; gammaKnown: boolean; absorptionKnown: boolean;
    nextHvnKnown: boolean; tpoKnown: boolean; complete: boolean;
  };
}
/** The interaction the reels actually trade: node type x gamma regime x
 *  absorption = hold vs break-through. Positive gamma pushes against the
 *  move (holds), negative pushes with it (breaks); absorption agreeing
 *  with gamma = aligned, fighting it = conflict cohort, gamma unknown =
 *  flow-only (the honest default until a dealer feed exists). */
export function flowCohort(node: NodeMapStamp, gamma: GammaStamp, cvd: CvdStamp, tpo?: TpoStamp): FlowCohort {
  const checkBeforeClick = {
    nodeKnown: node.nodeType !== 'unknown',
    gammaKnown: gamma.regime !== 'unknown',
    absorptionKnown: cvd.absorption !== 'unknown',
    nextHvnKnown: node.nextHvnAbove != null || node.nextHvnBelow != null,
    tpoKnown: !!tpo && tpo.timeType !== 'unknown',
    complete: false,
  };
  checkBeforeClick.complete = checkBeforeClick.nodeKnown && checkBeforeClick.gammaKnown
    && checkBeforeClick.absorptionKnown && checkBeforeClick.nextHvnKnown;
  const at = node.atNode === true;
  let cohort = 'unknown';
  if (node.nodeType === 'lvn' && at) {
    if (cvd.absorption === 'absorbed_long') cohort = 'lvn_hold_long_absorption';
    else if (cvd.absorption === 'absorbed_short') cohort = 'lvn_hold_short_absorption';
    else if (cvd.divergence === 'cvd_confirms_down_no_absorption') cohort = 'lvn_breakthrough_down_to_next_hvn';
    else if (cvd.divergence === 'cvd_confirms_up_no_absorption') cohort = 'lvn_breakthrough_up_to_next_hvn';
    else if (cvd.absorption === 'no_absorption') cohort = 'lvn_no_absorption_breakthrough_risk';
    else cohort = 'lvn_at_node_flow_unknown';
  } else if (node.nodeType === 'hvn' && at) {
    cohort = cvd.absorption === 'absorbed_long' ? 'hvn_agreement_absorbed_long'
      : cvd.absorption === 'absorbed_short' ? 'hvn_agreement_absorbed_short'
      : cvd.absorption === 'no_absorption' ? 'hvn_agreement_no_absorption'
      : 'hvn_at_agreement_flow_unknown';
  } else if (node.nodeType !== 'unknown') {
    cohort = at ? 'normal_node_at_price' : 'between_nodes';
  }
  const holds = cohort.includes('_hold_') || cohort.includes('agreement_absorbed');
  const breaks = cohort.includes('breakthrough');
  let expected = 'unknown';
  if (holds || breaks) {
    if (gamma.regime === 'unknown' || gamma.regime === 'near_gamma_flip')
      expected = 'flow_only_gamma_unknown';
    else if ((holds && gamma.regime === 'positive_gamma')
      || (breaks && gamma.regime === 'negative_gamma'))
      expected = holds ? 'level_holds_bias' : 'level_breaks_bias';
    else expected = 'conflict_gamma_vs_flow';
  }
  return { cohort, expected, checkBeforeClick };
}

/** Return-to-zone (reel 2): profiles marked on the prior session, price
 *  comes back to the stacked zone, sellers push in and get absorbed in
 *  the wick, buyers take control = trend cohort. No wick absorption on
 *  the return = through the zone. Unstamped legs stay unknown. */
export function returnToZoneCohort(input: {
  returnedToZone?: boolean | null;
  pushSide?: string | null; // sellers_into_zone | buyers_into_zone
  wickAbsorption?: boolean | null;   // rejection wick against the push
  controlConfirmed?: boolean | null; // buyers/sellers took control after
  zone?: string | null;              // stacked_3of3 | stacked_2of3 | ...
  profileSession?: string | null;
}): string {
  if (input.returnedToZone == null) return 'unknown';
  if (input.returnedToZone !== true) return 'no_return_yet';
  const stacked = input.zone === 'stacked_3of3' || input.zone === 'stacked_2of3';
  const prior = input.profileSession === 'prior_session';
  const tag = stacked && prior ? '_stacked_prior_session' : stacked ? '_stacked' : '';
  if (input.wickAbsorption == null) return `return_to_zone_wick_unknown${tag}`;
  const push = String(input.pushSide || '').toLowerCase();
  if (input.wickAbsorption !== true)
    return push === 'sellers_into_zone' ? `return_no_absorption_through_zone_down${tag}`
      : push === 'buyers_into_zone' ? `return_no_absorption_through_zone_up${tag}`
      : `return_no_absorption_through_zone${tag}`;
  if (push === 'sellers_into_zone')
    return input.controlConfirmed === true ? `return_absorbed_long_trend${tag}`
      : `return_absorbed_long_unconfirmed${tag}`;
  if (push === 'buyers_into_zone')
    return input.controlConfirmed === true ? `return_absorbed_short_trend${tag}`
      : `return_absorbed_short_unconfirmed${tag}`;
  return `return_absorbed_direction_unknown${tag}`;
}

/** Shadow plan geometry: hold = entry at the LVN/zone, stop through it
 *  (0.25 ATR past), target the next HVN in the bounce direction;
 *  break-through = target the next HVN in the break direction (node-to-
 *  node traversal). Measurement only, never an order. */
export function lvnPlan(input: {
  side?: string | null; // long | short (hold) — target flips for break
  mode?: string | null; // hold | breakthrough
  nodePrice?: number | null; atr?: number | null;
  nextHvnAbove?: number | null; nextHvnBelow?: number | null;
}): { entry: number | null; stop: number | null; target: number | null } {
  const node = num(input.nodePrice), atr = num(input.atr);
  const side = String(input.side || '').toLowerCase();
  if (node == null || (side !== 'long' && side !== 'short'))
    return { entry: null, stop: null, target: null };
  // Hold long bounces up to the HVN above; break-through short travels
  // down to the HVN below — either way the target is the next HVN in the
  // trade direction, mode only names which cohort is being measured.
  const targetUp = side === 'long';
  return {
    entry: node,
    stop: atr != null ? r3(side === 'long' ? node - 0.25 * atr : node + 0.25 * atr) : null,
    target: num(targetUp ? input.nextHvnAbove : input.nextHvnBelow),
  };
}

let _ensured: Promise<void> | null = null;
export function ensureLvnGammaFlowTables(): Promise<void> {
  if (!_ensured) {
    _ensured = pool.query(`CREATE TABLE IF NOT EXISTS lvn_gamma_flow_stamps (
      id serial PRIMARY KEY, lane text NOT NULL, symbol text, direction text,
      price double precision, node_type text, node_price double precision,
      next_hvn_above double precision, next_hvn_below double precision,
      gamma_regime text, gamma_quality text, cvd_divergence text,
      absorption text, cohort text, expected text, tpo_time_type text,
      volume_time text, stacked_score int, stacked_zone text,
      return_cohort text, profile_session text, volume_quality text,
      stamped_at timestamptz NOT NULL DEFAULT now())`)
      .then(() => pool.query(`CREATE INDEX IF NOT EXISTS lvn_gamma_flow_stamps_at ON lvn_gamma_flow_stamps (stamped_at DESC)`))
      .then(() => undefined)
      .catch((e) => { _ensured = null; throw e; });
  }
  return _ensured;
}
/** Warn-only stamp writer for future candidates. NOT wired into any entry
 *  path (same known debt as prior packs — stamps this week) — a caller
 *  must stamp bins/gamma/CVD/TPO explicitly before cohorts can read
 *  anything but unknown. Never throws, never gates. */
export function stampLvnGammaFlow(input: {
  lane: string; symbol?: string | null; direction?: string | null;
  price?: number | null; atr?: number | null; bins?: ProfileBin[] | null;
  profileSession?: string | null;
  dealerGamma?: number | null; gammaFlip?: number | null; gammaSource?: string | null;
  cvdMadeNewLow?: boolean | null; cvdMadeNewHigh?: boolean | null;
  priceMadeNewLow?: boolean | null; priceMadeNewHigh?: boolean | null;
  cvdSeries?: Array<number | null> | null; priceSeries?: Array<number | null> | null;
  cvdQuality?: string | null;
  returnedToZone?: boolean | null; pushSide?: string | null;
  wickAbsorption?: boolean | null; controlConfirmed?: boolean | null;
}): Promise<void> {
  if (!lvnGammaFlowOn()) return Promise.resolve();
  const node = nodeMapStamp(input);
  const gamma = gammaStamp(input);
  const cvd = cvdDivergenceStamp(input);
  const tpo = tpoStamp(input);
  const stack = stackedZoneStamp(input);
  const flow = flowCohort(node, gamma, cvd, tpo);
  const ret = returnToZoneCohort({
    ...input, zone: stack.zone, profileSession: node.profileSession,
  });
  return ensureLvnGammaFlowTables()
    .then(() => pool.query(
      `INSERT INTO lvn_gamma_flow_stamps
         (lane, symbol, direction, price, node_type, node_price,
          next_hvn_above, next_hvn_below, gamma_regime, gamma_quality,
          cvd_divergence, absorption, cohort, expected, tpo_time_type,
          volume_time, stacked_score, stacked_zone, return_cohort,
          profile_session, volume_quality)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
      [input.lane, input.symbol ?? null, input.direction ?? null,
       input.price ?? null, node.nodeType, node.nodePrice,
       node.nextHvnAbove, node.nextHvnBelow, gamma.regime, gamma.quality,
       cvd.divergence, cvd.absorption, flow.cohort, flow.expected,
       tpo.timeType, tpo.volumeTime, stack.score, stack.zone, ret,
       node.profileSession, vpLaneQuality(input.lane)]))
    .then(() => undefined).catch(() => {});
}

interface LgfRow extends Omit<RulerRow, 'lane'> {
  lane: string; node: NodeMapStamp; gamma: GammaStamp; cvd: CvdStamp;
  tpo: TpoStamp; stack: StackedZoneStamp; flow: FlowCohort; ret: string;
}

/** Guards lane separation: optional lane filter for per-engine panels.
 *  lane undefined/null/'' = legacy aggregate across all lanes (unchanged
 *  for other callers/health). A valid lane (fx|kalshi_perp|sol|crypto)
 *  reads ONLY that lane's source rows — kalshi_perp_shadow_trades =
 *  kalshi_perp, fx_model_decisions/fx_brain_outcomes = fx, and
 *  crypto_shadow_trades split by chain (chain ~ /sol/i = sol, else
 *  crypto), so sol has a real source here and laneApplicable is true.
 *  lvn_gamma_flow_stamps carries a lane column but this report
 *  does not read it, so there are no stamp counts to filter or exclude.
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

export interface LvnGammaFlowReport {
  enabled: boolean; windowDays: number; strategy: string; tpoStrategy: string;
  lane: string | null; laneApplicable: boolean;
  floors: { cell: number; arm: number };
  laneQuality: Record<string, string>;
  gammaNote: string;
  counts: {
    kalshiPerp: number; crypto: number; fx: number; sol: number;
    fxCandidates: number; nodeKnown: number; gammaKnown: number;
    cvdKnown: number; tpoKnown: number; stackedKnown: number;
  };
  nodeType: Cell[]; gamma: Cell[]; cvd: Cell[]; cohort: Cell[];
  interaction: Cell[]; tpo: Cell[]; stacked: Cell[]; returnZone: Cell[];
  baseline: Cell[];
  verdict: string; note: string;
}
const GAMMA_NOTE = 'dealer gamma: no feed in FX/Kalshi-perp/crypto/Sol lanes — regime reads unknown_no_dealer_gamma_feed until a real source is wired; supplied proxy labeled proxy, never derived from price/vol';
const emptyReport = (days: number, lane: string | null = null,
  laneApplicable = true): LvnGammaFlowReport => ({
  enabled: lvnGammaFlowOn(), windowDays: days, strategy: LGF_STRATEGY,
  lane, laneApplicable,
  tpoStrategy: TPO_STRATEGY,
  floors: { cell: LGF_MIN_CELL, arm: LGF_MIN_ARM }, laneQuality: VP_LANE_QUALITY,
  gammaNote: GAMMA_NOTE,
  counts: {
    kalshiPerp: 0, crypto: 0, fx: 0, sol: 0, fxCandidates: 0,
    nodeKnown: 0, gammaKnown: 0, cvdKnown: 0, tpoKnown: 0, stackedKnown: 0,
  },
  nodeType: [], gamma: [], cvd: [], cohort: [], interaction: [],
  tpo: [], stacked: [], returnZone: [], baseline: [],
  verdict: 'No closes in window — honest zero, nothing claimed.',
  note: 'shadow only: LVN/HVN node map + next-HVN traversal, gamma regime (honest unknown/proxy), CVD-extreme absorption, gamma x node x flow hold-vs-break cohorts, TPO single prints + heavy-volume/little-time, stacked zone (delta outlier+LVN+single prints), return-to-zone wick absorption, prior-session marking; extends #267/#272 gaps only; LVN_GAMMA_FLOW=off kills',
});
const BASELINE_STRATEGIES = new Set([
  'volume_profile', 'opt_volume_profile', 'order_flow', 'opt_order_flow',
  'vwap_mean_reversion', 'volume_explosion', 'order_flow_scalper',
  'poc_hold_absorption', 'delta_node_absorption',
  'opt_momentum', // TOP reference lane, measured beside, never relabeled
]);

/** Per-user read. Never throws; missing tables = honest zeros. Bins,
 *  gamma, CVD extremes and TPO were never stored on closes, so every
 *  cohort reads unknown until candidate stamps land — counts still show
 *  the deduped closes per lane the cohorts will grade. */
export async function getLvnGammaFlow(userId: number, days = 90,
  lane?: string | null): Promise<LvnGammaFlowReport> {
  const d = Math.max(1, Math.min(180, days));
  const laneScope = normalizeGuardLane(lane);
  const laneFilter = laneScope.invalid ? null : laneScope.lane;
  const out = emptyReport(d, laneScope.lane, laneScope.laneApplicable);
  if (laneScope.invalid) {
    out.verdict = `Invalid lane '${laneScope.lane}' — honest zero, no aggregate fallback.`;
    return out;
  }
  if (!out.enabled) return out;
  const rows: LgfRow[] = [];
  const mkRow = (p: {
    lane: string; strategy: string; symbol: string; direction: string;
    day: string; r: number;
  }): LgfRow => {
    const node = nodeMapStamp({});
    const gamma = gammaStamp({});
    const cvd = cvdDivergenceStamp({});
    const tpo = tpoStamp({});
    return {
      lane: p.lane, strategy: p.strategy, symbol: p.symbol,
      direction: p.direction, day: p.day, r: p.r, regime: 'unknown',
      session: 'unknown', grade: null, entryArm: 'control',
      macroAlign: 'unknown', trap: null,
      node, gamma, cvd, tpo, stack: stackedZoneStamp({}),
      flow: flowCohort(node, gamma, cvd, tpo),
      ret: returnToZoneCohort({}),
    };
  };

  // 1) Kalshi perp FIRST (real exchange volume, same order as #267).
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
      lane: 'kalshi_perp', strategy: String(x.strategy), symbol: String(x.symbol),
      direction: String(x.direction), day: String(x.day), r: Number(x.r),
    }));
  } catch { /* honest zero */ }

  // 2) Crypto/DeFi + Sol (Sol split by chain, DEX wash/thin caution).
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

  // 3) FX (proxy-volume labeled; bins/gamma/CVD/TPO never stored).
  try {
    const { rows: dec } = await pool.query(
      `SELECT symbol, direction, r_multiple AS r,
              coalesce(model,'fx_shadow') AS strategy,
              (created_at AT TIME ZONE 'UTC')::date::text AS day
         FROM fx_model_decisions
        WHERE user_id=$1 AND created_at > now() - ($2 || ' days')::interval
          AND ($3::text IS NULL OR $3::text = 'fx')
        ORDER BY created_at ASC`, [userId, String(d), laneFilter]);
    out.counts.fxCandidates = dec.length;
    for (const x of dec) {
      if (x.r == null) continue;
      rows.push(mkRow({
        lane: 'fx', strategy: String(x.strategy), symbol: String(x.symbol),
        direction: String(x.direction || ''), day: String(x.day), r: Number(x.r),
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

  const deduped = dedupeRulerRows(rows as unknown as RulerRow[]) as unknown as LgfRow[];
  out.counts.kalshiPerp = deduped.filter((r) => r.lane === 'kalshi_perp').length;
  out.counts.crypto = deduped.filter((r) => r.lane === 'crypto').length;
  out.counts.fx = deduped.filter((r) => r.lane === 'fx').length;
  out.counts.sol = deduped.filter((r) => r.lane === 'sol').length;
  out.counts.nodeKnown = deduped.filter((r) => r.node.nodeType !== 'unknown').length;
  out.counts.gammaKnown = deduped.filter((r) => r.gamma.regime !== 'unknown').length;
  out.counts.cvdKnown = deduped.filter((r) => r.cvd.divergence !== 'unknown').length;
  out.counts.tpoKnown = deduped.filter((r) => r.tpo.timeType !== 'unknown').length;
  out.counts.stackedKnown = deduped.filter((r) => r.stack.zone !== 'unknown').length;
  const asRows = deduped as unknown as RulerRow[];
  const cell = (fn: (r: LgfRow) => string, floor = LGF_MIN_CELL) =>
    aggregateCells(asRows, (r) => fn(r as unknown as LgfRow), floor);
  out.nodeType = cell((r) => `${r.lane}:${r.node.nodeType}:${r.node.profileSession}`);
  out.gamma = cell((r) => `${r.lane}:${r.gamma.regime}:${r.gamma.quality}`);
  out.cvd = cell((r) => `${r.lane}:${r.cvd.divergence}:${r.cvd.quality}`);
  out.cohort = cell((r) => `${r.lane}:${r.flow.cohort}`, LGF_MIN_ARM);
  out.interaction = cell((r) => `${r.lane}:${r.flow.cohort}:${r.gamma.regime}:${r.flow.expected}`, LGF_MIN_ARM);
  out.tpo = cell((r) => `${r.lane}:${r.tpo.timeType}:${r.tpo.volumeTime}`);
  out.stacked = cell((r) => `${r.lane}:${r.stack.zone}`, LGF_MIN_ARM);
  out.returnZone = cell((r) => `${r.lane}:${r.ret}`, LGF_MIN_ARM);
  out.baseline = aggregateCells(
    deduped.filter((r) => BASELINE_STRATEGIES.has(r.strategy)) as unknown as RulerRow[],
    (r) => `${(r as unknown as LgfRow).lane}:${r.strategy}`, LGF_MIN_CELL);

  // Registered trials, one per lane per reel logic, 50-close screen each.
  for (const lane of (laneFilter ? [laneFilter] : ['kalshi_perp', 'crypto', 'fx', 'sol'])) {
    try {
      await registerTrial({
        userId, lane, strategy: LGF_STRATEGY, kind: 'lvn_gamma_flow',
        variantKey: `lvn_gamma_flow:${lane}:hold_vs_break`,
        hypothesis: `${lane} (${vpLaneQuality(lane)}): at an LVN, CVD-extreme absorption (CVD new low/high, price holds) = level holds/bounces; no absorption = break-through to the next HVN. Positive gamma (dealers buy dips/sell rips) favors holds, negative gamma (sell drops/buy rallies) favors breaks; gamma reads unknown until a dealer feed exists, proxy labeled`,
        sampleTarget: LGF_MIN_ARM,
        stopRule: 'forward shadow only; no gate/sizing/live/auto use without 50 fresh closes + owner tap',
        params: { lane, volumeQuality: vpLaneQuality(lane), cellFloor: LGF_MIN_CELL, gamma: 'unknown_no_dealer_gamma_feed' },
      });
    } catch { /* feeder never breaks the read */ }
    try {
      await registerTrial({
        userId, lane, strategy: TPO_STRATEGY, kind: 'tpo_stacked_zone',
        variantKey: `lvn_gamma_flow:${lane}:stacked_zone`,
        hypothesis: `${lane} (${vpLaneQuality(lane)}): prior-session stacked zone (delta outlier + LVN + TPO single prints at the same price; volume=where, delta=who, TPO=time) — price returns, push into the zone absorbed in the wick, control flips = trend; no wick absorption = through the zone. Heavy volume + little time = size pushed through`,
        sampleTarget: LGF_MIN_ARM,
        stopRule: 'forward shadow only; no gate/sizing/live/auto use without 50 fresh closes + owner tap',
        params: { lane, volumeQuality: vpLaneQuality(lane), cellFloor: LGF_MIN_CELL, deepImbalance: DELTA_DEEP_IMBALANCE },
      });
    } catch { /* feeder never breaks the read */ }
  }

  const hold = out.cohort.filter((c) => c.key.includes('_hold_') || c.key.includes('return_absorbed'));
  const holdN = hold.reduce((s, c) => s + c.n, 0);
  out.verdict = !deduped.length
    ? laneFilter
      ? `No ${laneFilter} closes in window — honest zero for this lane, nothing claimed.`
      : 'No closes in window — honest zero, nothing claimed.'
    : out.counts.nodeKnown === 0
      ? laneFilter
        ? `Deduped ${laneFilter} closes ${deduped.length}. Node/gamma/CVD/TPO known on 0 — profile bins, dealer gamma, CVD extremes and time-at-price were never stored on closes, so LVN hold-vs-break, gamma interaction and stacked-zone read unknown until candidate stamps land. Gamma stays unknown (no dealer feed in any lane), never invented. Nothing proven either way.`
        : `Deduped closes Kalshi ${out.counts.kalshiPerp} / crypto ${out.counts.crypto} / FX ${out.counts.fx} (proxy-volume) / Sol ${out.counts.sol}. Node/gamma/CVD/TPO known on 0 — profile bins, dealer gamma, CVD extremes and time-at-price were never stored on closes, so LVN hold-vs-break, gamma interaction and stacked-zone read unknown until candidate stamps land. Gamma stays unknown (no dealer feed in any lane), never invented. Nothing proven either way.`
      : hold.some((c) => c.meetsFloor)
        ? `Hold/absorbed cohort floored in ${laneFilter ?? 'a lane'} (n=${holdN} total) — shadow evidence only, forward cohort + owner tap before any live talk.`
        : `Hold/absorbed cohort n=${holdN} below ${LGF_MIN_ARM} floor per lane — no claim yet. Break-through stays its own cohort.`;
  if (laneFilter) out.note = `${out.note}; lane filter: ${laneFilter} only`;
  return out;
}

export function lvnGammaFlowHealth(): {
  enabled: boolean; strategy: string; tpoStrategy: string;
  floors: LvnGammaFlowReport['floors']; laneQuality: Record<string, string>;
  gammaNote: string; note: string;
} {
  return {
    enabled: lvnGammaFlowOn(), strategy: LGF_STRATEGY, tpoStrategy: TPO_STRATEGY,
    floors: { cell: LGF_MIN_CELL, arm: LGF_MIN_ARM },
    laneQuality: VP_LANE_QUALITY, gammaNote: GAMMA_NOTE,
    note: 'LVN/gamma/CVD-flow + TPO stacked-zone shadow: LVN vs HVN agreement, next-HVN traversal, gamma hold-vs-break (honest unknown/proxy, no dealer feed), CVD-extreme absorption, TPO single prints, delta-outlier+LVN+single-print stack, return-to-zone wick absorption — extends #267/#272 gaps only, read-only, LVN_GAMMA_FLOW=off kills',
  };
}
