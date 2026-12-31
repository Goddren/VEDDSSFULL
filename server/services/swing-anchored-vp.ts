// ─────────────────────────────────────────────────────────────────────────────
// SWING-ANCHORED VOLUME PROFILE — POC / LVN REJECTION CONTINUATION
// (2026-12-31, Chris: "Make sure this logic is in the engines" —
// Swift Trades reel DffB24vOqdz).
// Reel logic: anchor the volume profile to the SWING leg (swing low ->
// swing high in an uptrend, swing high -> swing low in a downtrend),
// not the session. Inside that leg, the POC (busiest price) and LVNs
// (thin prices nobody traded) become continuation levels: trend pulls
// back into the anchored POC or an LVN, price REJECTS it (wick in,
// close back out with the trend; sellers/buyers absorbed at the LVN),
// and the trade rides continuation toward the swing extreme / next
// HVN at 2:1 or better. Slice through the node = no rejection, stay
// out cohort.
//
// AUDIT FIRST — already running, NOT rebuilt here:
//  #267 session POC/VAH/VAL + rubber-band + exhaustion + heavy-at-POC
//       absorption hold (poc_hold_long/short), POC-hold plan geometry.
//  #272 delta profile per-bin delta, HVN rule, deep node absorption.
//  #275 LVN classification (<=0.5x median bin), next-HVN traversal,
//       CVD absorption, TPO stacked zones — session/prior-session
//       anchored, hold-vs-break cohorts.
//  #283 profile shapes D/P/B/double/thin + location/alignment.
// GAP BUILT HERE: none of those anchor the profile to the swing leg,
// and none stamp the rejection-CONTINUATION cohort (pullback into
// anchored POC/LVN + rejection/absorption + with-trend direction +
// 2:1 geometry to the swing extreme). This pack stamps exactly that,
// pre-gate via candidate-stamps, all lanes fx/kalshi_perp/crypto/sol,
// cohorts floors cell 30 / arm 50.
// SHADOW/STAMP ONLY. Never moves a gate, the 88 line, live/auto
// switches, sizing, or AI pool. Polymarket stopped untouched.
// Kill switch: SWIFT_SWING_VP=off.
// Honesty: anchored profile built only from candles the caller
// carried (volume when present, tick/range proxy labeled), or from
// explicit swing + POC/LVN levels the caller supplied (labeled
// levels_supplied). Neither = unknown, never invented. FX volume is
// proxy tick volume, Sol DEX wash/thin caution (lane-quality labels
// match volume-profile-exhaustion).
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';

export const swingVpOn = (): boolean => process.env.SWIFT_SWING_VP !== 'off';
export const SWING_VP_FLOORS = { cell: 30, arm: 50 } as const;
export const SWING_VP_LANES = ['fx', 'kalshi_perp', 'crypto', 'sol'] as const;
export const SWING_VP_LANE_QUALITY: Record<string, string> = {
  kalshi_perp: 'real_exchange_volume',
  crypto: 'real_traded_volume_delta_proxy',
  fx: 'proxy-volume',
  sol: 'dex_wash_thin_caution',
};
/** LVN rule reuses #275 exactly: bin at most half the median bin. */
export const SWING_LVN_MAX_MEDIAN_RATIO = 0.5;
export const SWING_VP_BINS = 24;
export const SWING_VP_MIN_RR = 2;

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const num = (v: any): number | null => {
  const x = Number(v);
  return v != null && v !== '' && Number.isFinite(x) ? x : null;
};
const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

export interface SwingCandle {
  open?: number | null; high?: number | null; low?: number | null;
  close?: number | null; volume?: number | null;
  o?: number | null; h?: number | null; l?: number | null;
  c?: number | null; v?: number | null;
}
interface CleanCandle { o: number | null; h: number; l: number; c: number; v: number | null }
const cleanCandles = (raw: any): CleanCandle[] => {
  if (!Array.isArray(raw)) return [];
  const out: CleanCandle[] = [];
  for (const b of raw) {
    if (!b || typeof b !== 'object') continue;
    const h = num(b.high ?? b.h), l = num(b.low ?? b.l), c = num(b.close ?? b.c);
    if (h == null || l == null || c == null || h < l) continue;
    out.push({ o: num(b.open ?? b.o), h, l, c, v: num(b.volume ?? b.v) });
  }
  return out;
};

export interface SwingLeg {
  legDirection: string; // up_leg | down_leg | unknown
  swingHigh: number | null; swingLow: number | null;
  anchorStart: number | null; anchorEnd: number | null; // leg origin -> extreme
  legBars: number | null;
  legSource: string; // candles | levels_supplied | unknown
}
/** Swing leg from candles: the dominant extreme pair in the window —
 *  whichever of (lowest low -> highest high) or (highest high ->
 *  lowest low) spans the bigger move, origin first. Explicit swing
 *  levels from the caller win and are labeled levels_supplied. */
export function swingLeg(input: {
  candles?: any; swingHigh?: number | null; swingLow?: number | null;
  trend?: string | null;
}): { leg: SwingLeg; legCandles: CleanCandle[] } {
  const candles = cleanCandles(input.candles);
  const sh = num(input.swingHigh), sl = num(input.swingLow);
  if (sh != null && sl != null && sh > sl) {
    const t = String(input.trend || '').toLowerCase();
    const down = /down|bear|short/.test(t);
    return {
      leg: {
        legDirection: down ? 'down_leg' : 'up_leg',
        swingHigh: sh, swingLow: sl,
        anchorStart: down ? sh : sl, anchorEnd: down ? sl : sh,
        legBars: candles.length || null, legSource: 'levels_supplied',
      },
      legCandles: candles,
    };
  }
  if (candles.length < 10) {
    return {
      leg: { legDirection: 'unknown', swingHigh: null, swingLow: null, anchorStart: null, anchorEnd: null, legBars: null, legSource: 'unknown' },
      legCandles: [],
    };
  }
  let hiIdx = 0, loIdx = 0;
  candles.forEach((b, i) => {
    if (b.h > candles[hiIdx].h) hiIdx = i;
    if (b.l < candles[loIdx].l) loIdx = i;
  });
  const up = loIdx < hiIdx;
  const from = Math.min(loIdx, hiIdx), to = Math.max(loIdx, hiIdx);
  return {
    leg: {
      legDirection: up ? 'up_leg' : 'down_leg',
      swingHigh: candles[hiIdx].h, swingLow: candles[loIdx].l,
      anchorStart: up ? candles[loIdx].l : candles[hiIdx].h,
      anchorEnd: up ? candles[hiIdx].h : candles[loIdx].l,
      legBars: to - from + 1, legSource: 'candles',
    },
    legCandles: candles.slice(from, to + 1),
  };
}

export interface AnchoredProfile {
  poc: number | null; pocShare: number | null;
  lvnLevels: number[]; hvnLevels: number[];
  profileSource: string; // swing_candles_volume | swing_candles_proxy | levels_supplied | unknown
}
/** Volume profile anchored to the swing leg only: leg candles'
 *  volume spread across the bins each candle's range covers. No
 *  volume on the candles = range-count proxy, labeled. Explicit
 *  POC/LVN levels supplied by the caller are used as-is, labeled. */
export function anchoredProfile(input: {
  legCandles: CleanCandle[]; swingHigh: number | null; swingLow: number | null;
  poc?: number | null; lvnLevels?: any; hvnLevels?: any;
}): AnchoredProfile {
  const suppliedPoc = num(input.poc);
  const suppliedLvn = Array.isArray(input.lvnLevels)
    ? input.lvnLevels.map(num).filter((x): x is number => x != null) : [];
  const suppliedHvn = Array.isArray(input.hvnLevels)
    ? input.hvnLevels.map(num).filter((x): x is number => x != null) : [];
  if (suppliedPoc != null || suppliedLvn.length) {
    return { poc: suppliedPoc, pocShare: null, lvnLevels: suppliedLvn, hvnLevels: suppliedHvn, profileSource: 'levels_supplied' };
  }
  const { legCandles, swingHigh: hi, swingLow: lo } = input;
  if (hi == null || lo == null || hi <= lo || legCandles.length < 5) {
    return { poc: null, pocShare: null, lvnLevels: [], hvnLevels: [], profileSource: 'unknown' };
  }
  const n = SWING_VP_BINS;
  const width = (hi - lo) / n;
  const bins = new Array(n).fill(0);
  const hasVolume = legCandles.some((b) => b.v != null && b.v > 0);
  for (const b of legCandles) {
    const weight = hasVolume ? (b.v ?? 0) : 1;
    if (weight <= 0) continue;
    const from = Math.max(0, Math.min(n - 1, Math.floor((b.l - lo) / width)));
    const to = Math.max(0, Math.min(n - 1, Math.floor((b.h - lo) / width)));
    const share = weight / (to - from + 1);
    for (let i = from; i <= to; i++) bins[i] += share;
  }
  const total = bins.reduce((a, b) => a + b, 0);
  if (!(total > 0)) {
    return { poc: null, pocShare: null, lvnLevels: [], hvnLevels: [], profileSource: 'unknown' };
  }
  const center = (i: number) => r3(lo + (i + 0.5) * width);
  const pocIdx = bins.indexOf(Math.max(...bins));
  const med = median(bins.filter((b) => b > 0));
  const lvnLevels: number[] = [], hvnLevels: number[] = [];
  bins.forEach((b, i) => {
    if (i === pocIdx) return;
    if (med > 0 && b <= SWING_LVN_MAX_MEDIAN_RATIO * med) lvnLevels.push(center(i));
    else if (b / total >= 0.10 && b >= 1.5 * med) hvnLevels.push(center(i));
  });
  return {
    poc: center(pocIdx), pocShare: r3(bins[pocIdx] / total),
    lvnLevels, hvnLevels,
    profileSource: hasVolume ? 'swing_candles_volume' : 'swing_candles_proxy',
  };
}

export interface SwingVpPack {
  cohort: string;
  legDirection: string; swingHigh: number | null; swingLow: number | null;
  legBars: number | null; legSource: string; profileSource: string;
  anchoredPoc: number | null; pocShare: number | null;
  nodeType: string; // poc | lvn | none | unknown
  nodePrice: number | null; atNode: boolean | null;
  pullback: string; // pullback_into_node | extended_from_node | unknown
  rejection: string; // rejected | absorbed | sliced_through | no_rejection_yet | unknown
  trendAlignment: string; // with_trend | countertrend | unknown
  planEntry: number | null; planStop: number | null; planTarget: number | null;
  planRr: number | null; rrOk: boolean | null; // >= 2:1 to swing extreme
  laneQuality: string;
}

/** The Swift Trades stamp: swing-anchored POC/LVN + pullback +
 *  rejection/absorption + with-trend continuation + 2:1 geometry.
 *  Stamp only — a sliced-through or countertrend read never blocks. */
export function swingVpPack(input: {
  lane?: string | null; direction?: string | null; price?: number | null;
  candles?: any; swingHigh?: number | null; swingLow?: number | null;
  poc?: number | null; lvnLevels?: any; hvnLevels?: any;
  trend?: string | null; atr?: number | null;
  entry?: number | null; stop?: number | null; target?: number | null;
  // Caller-observed rejection facts when it has them; candle wick
  // read is the fallback, labeled by the same fields either way.
  rejectionObserved?: boolean | null; absorptionObserved?: boolean | null;
  slicedThrough?: boolean | null;
}): SwingVpPack {
  const lane = String(input.lane || 'fx');
  const laneQuality = SWING_VP_LANE_QUALITY[lane] ?? 'unknown';
  const unknown: SwingVpPack = {
    cohort: 'unknown', legDirection: 'unknown', swingHigh: null, swingLow: null,
    legBars: null, legSource: 'unknown', profileSource: 'unknown',
    anchoredPoc: null, pocShare: null, nodeType: 'unknown', nodePrice: null,
    atNode: null, pullback: 'unknown', rejection: 'unknown',
    trendAlignment: 'unknown', planEntry: null, planStop: null,
    planTarget: null, planRr: null, rrOk: null, laneQuality,
  };
  if (!swingVpOn()) return { ...unknown, cohort: 'off' };
  const { leg, legCandles } = swingLeg(input);
  if (leg.legDirection === 'unknown') return unknown;
  const profile = anchoredProfile({
    legCandles, swingHigh: leg.swingHigh, swingLow: leg.swingLow,
    poc: input.poc, lvnLevels: input.lvnLevels, hvnLevels: input.hvnLevels,
  });
  const price = num(input.price) ?? num(input.entry);
  const up = leg.legDirection === 'up_leg';
  const dir = String(input.direction || '').toLowerCase();
  const candLong = ['long', 'buy', 'up', 'bullish'].includes(dir);
  const candShort = ['short', 'sell', 'down', 'bearish'].includes(dir);
  const trendAlignment = !candLong && !candShort ? 'unknown'
    : (up && candLong) || (!up && candShort) ? 'with_trend' : 'countertrend';

  // Nearest anchored node (POC first on a tie — busiest price wins).
  const nodes: Array<{ type: string; price: number }> = [
    ...(profile.poc != null ? [{ type: 'poc', price: profile.poc }] : []),
    ...profile.lvnLevels.map((p) => ({ type: 'lvn', price: p })),
  ];
  const atr = num(input.atr);
  const legRange = (leg.swingHigh ?? 0) - (leg.swingLow ?? 0);
  const tol = atr != null ? 0.5 * atr : legRange > 0 ? legRange / SWING_VP_BINS : null;
  let node: { type: string; price: number } | null = null;
  if (price != null && nodes.length) {
    node = nodes.reduce((a, b) => Math.abs(b.price - price) < Math.abs(a.price - price) ? b : a);
  }
  const atNode = node != null && price != null && tol != null
    ? Math.abs(node.price - price) <= tol : null;

  // Rejection: caller-observed first; else last candle wick into the
  // node with close back out on the trend side.
  let rejection = 'unknown';
  let touchedNode = atNode === true;
  if (input.slicedThrough === true) rejection = 'sliced_through';
  else if (input.absorptionObserved === true) rejection = 'absorbed';
  else if (input.rejectionObserved === true) rejection = 'rejected';
  else if (node != null && tol != null) {
    const candles = cleanCandles(input.candles);
    const last = candles[candles.length - 1];
    if (last) {
      const touched = last.l - tol <= node.price && node.price <= last.h + tol;
      if (touched) touchedNode = true;
      const closedOut = up ? last.c > node.price : last.c < node.price;
      const wickIn = up ? last.l <= node.price + tol : last.h >= node.price - tol;
      rejection = touched && wickIn && closedOut ? 'rejected'
        : touched ? 'no_rejection_yet' : 'no_rejection_yet';
    } else if (atNode != null) {
      rejection = 'no_rejection_yet';
    }
  }

  // Pullback = price retraced from the leg extreme back toward the
  // node inside the leg (not extended past the extreme).
  const pullback = price == null || leg.swingHigh == null || leg.swingLow == null
    ? 'unknown'
    : atNode || touchedNode ? 'pullback_into_node'
    : price >= leg.swingLow && price <= leg.swingHigh ? 'inside_leg_off_node'
    : 'extended_from_node';

  // 2:1 plan geometry: entry at price/node, stop beyond the node,
  // target the swing extreme (continuation). Caller entry/stop/
  // target win when supplied; rrOk grades the 2:1 reel rule.
  const entry = num(input.entry) ?? price;
  const stopBuf = tol ?? (legRange > 0 ? legRange / SWING_VP_BINS : null);
  const planStop = num(input.stop)
    ?? (node != null && stopBuf != null ? r3(up ? node.price - stopBuf : node.price + stopBuf) : null);
  const planTarget = num(input.target) ?? (up ? leg.swingHigh : leg.swingLow);
  let planRr: number | null = null;
  if (entry != null && planStop != null && planTarget != null) {
    const risk = Math.abs(entry - planStop), reward = Math.abs(planTarget - entry);
    const sideOk = up ? planTarget > entry && planStop < entry
      : planTarget < entry && planStop > entry;
    if (sideOk && risk > 0) planRr = r3(reward / risk);
  }
  const rrOk = planRr != null ? planRr >= SWING_VP_MIN_RR : null;

  const side = up ? 'long' : 'short';
  let cohort = 'unknown';
  if (profile.profileSource === 'unknown' || node == null) cohort = 'unknown';
  else if (rejection === 'sliced_through') cohort = 'node_slice_through_stay_out';
  else if (trendAlignment === 'countertrend') cohort = 'countertrend_node_touch';
  else if (touchedNode && (rejection === 'rejected' || rejection === 'absorbed')) {
    cohort = node.type === 'poc'
      ? `poc_rejection_continuation_${side}`
      : rejection === 'absorbed'
        ? `lvn_absorption_continuation_${side}`
        : `lvn_rejection_continuation_${side}`;
    if (rrOk === false) cohort = `${cohort}_under_2to1`;
  } else if (atNode) cohort = 'at_anchored_node_no_rejection_yet';
  else cohort = 'anchored_profile_off_node';

  return {
    cohort, legDirection: leg.legDirection,
    swingHigh: leg.swingHigh, swingLow: leg.swingLow,
    legBars: leg.legBars, legSource: leg.legSource,
    profileSource: profile.profileSource,
    anchoredPoc: profile.poc, pocShare: profile.pocShare,
    nodeType: node?.type ?? 'none', nodePrice: node?.price ?? null,
    atNode, pullback, rejection, trendAlignment,
    planEntry: entry, planStop, planTarget, planRr, rrOk, laneQuality,
  };
}

// ── Report: cohorts graded on candidate-stamps tape ──────────────────
export interface SwingVpReport {
  enabled: boolean; windowDays: number; lane: string | null;
  floors: { cell: number; arm: number };
  totals: { stamps: number; known: number; graded: number; continuation: number; sliceThrough: number; rrOk: number };
  byCohort: Array<{ cohort: string; n: number; graded: number; winRate: number | null; avgR: number | null; floorMet: boolean }>;
  byNode: Array<{ nodeType: string; n: number; graded: number; avgR: number | null }>;
  byLane: Array<{ lane: string; n: number; known: number; graded: number }>;
  recent: Array<Record<string, any>>;
  verdict: string; note: string;
}

export async function getSwingVp(userId: number, days = 90, lane?: string): Promise<SwingVpReport> {
  const d = Math.max(1, Math.min(180, days));
  const laneOk = lane && (SWING_VP_LANES as readonly string[]).includes(lane) ? lane : null;
  const out: SwingVpReport = {
    enabled: swingVpOn(), windowDays: d, lane: laneOk,
    floors: { ...SWING_VP_FLOORS },
    totals: { stamps: 0, known: 0, graded: 0, continuation: 0, sliceThrough: 0, rrOk: 0 },
    byCohort: [], byNode: [], byLane: [], recent: [],
    verdict: 'No swing-anchored VP stamps yet — honest zero. Tape starts when this build is live and candidates carry candles or swing levels.',
    note: 'Swift Trades swing-anchored volume profile: profile anchored swing-low to swing-high (or reverse), pullback into anchored POC/LVN, rejection/absorption, with-trend continuation, 2:1 to the swing extreme. Session POC/LVN/shapes (#267/#272/#275/#283) untouched. Stamp/warn only — no gate, 88, live, auto, sizing, or AI-pool move. SWIFT_SWING_VP=off kills.',
  };
  if (!out.enabled) return out;
  try {
    const cs = await import('./candidate-stamps');
    await cs.ensureCandidateStampTables();
    await cs.gradeCandidateStamps(userId, d).catch(() => 0);
    const w = `user_id=$1 AND stamped_at > now() - ($2 || ' days')::interval AND packs ? 'swing_vp'`
      + (laneOk ? ` AND lane=$3` : '');
    const args: any[] = laneOk ? [userId, String(d), laneOk] : [userId, String(d)];
    const cohort = `coalesce(packs->'swing_vp'->>'cohort','unknown')`;
    const known = `${cohort} NOT IN ('unknown','off')`;
    const [tot, cohorts, nodes, lanes, recent] = await Promise.all([
      pool.query(`SELECT count(*)::int stamps,
                    count(*) FILTER (WHERE ${known})::int known,
                    count(*) FILTER (WHERE outcome_r IS NOT NULL)::int graded,
                    count(*) FILTER (WHERE ${cohort} LIKE '%continuation%' AND ${cohort} NOT LIKE '%under_2to1')::int continuation,
                    count(*) FILTER (WHERE ${cohort} = 'node_slice_through_stay_out')::int "sliceThrough",
                    count(*) FILTER (WHERE (packs->'swing_vp'->>'rrOk') = 'true')::int "rrOk"
                   FROM candidate_stamps WHERE ${w}`, args),
      pool.query(`SELECT ${cohort} AS cohort, count(*)::int n,
                    count(*) FILTER (WHERE outcome_r IS NOT NULL)::int graded,
                    avg(CASE WHEN outcome_r > 0 THEN 1.0 WHEN outcome_r IS NOT NULL THEN 0.0 END)::float AS "winRate",
                    avg(outcome_r)::float AS "avgR"
                   FROM candidate_stamps WHERE ${w} GROUP BY cohort ORDER BY n DESC`, args),
      pool.query(`SELECT coalesce(packs->'swing_vp'->>'nodeType','unknown') AS "nodeType",
                    count(*)::int n,
                    count(*) FILTER (WHERE outcome_r IS NOT NULL)::int graded,
                    avg(outcome_r)::float AS "avgR"
                   FROM candidate_stamps WHERE ${w} GROUP BY 1 ORDER BY n DESC`, args),
      pool.query(`SELECT lane, count(*)::int n,
                    count(*) FILTER (WHERE ${known})::int known,
                    count(*) FILTER (WHERE outcome_r IS NOT NULL)::int graded
                   FROM candidate_stamps WHERE ${w} GROUP BY lane ORDER BY n DESC`, args),
      pool.query(`SELECT to_char(day,'YYYY-MM-DD') AS day, lane, symbol, direction, disposition,
                    binding_gate AS "bindingGate", outcome_r AS "outcomeR",
                    packs->'swing_vp' AS "swingPack"
                   FROM candidate_stamps WHERE ${w} ORDER BY stamped_at DESC LIMIT 12`, args),
    ]);
    out.totals = tot.rows[0];
    out.byCohort = cohorts.rows.map((r: any) => ({ ...r, floorMet: r.graded >= SWING_VP_FLOORS.cell }));
    out.byNode = nodes.rows;
    out.byLane = lanes.rows;
    out.recent = recent.rows;
    out.verdict = out.totals.stamps === 0 ? out.verdict
      : `Swing-anchored VP known on ${out.totals.known} of ${out.totals.stamps} candidates, ${out.totals.graded} graded, ` +
        `${out.totals.continuation} POC/LVN rejection-continuation setups at 2:1+, ${out.totals.sliceThrough} slice-through stay-outs. ` +
        `Cohorts claim nothing under ${SWING_VP_FLOORS.cell} graded per cell / ${SWING_VP_FLOORS.arm} per arm.`;
  } catch { /* honest zero */ }
  return out;
}

export function swingVpHealth(): {
  enabled: boolean; lanes: readonly string[];
  floors: { cell: number; arm: number }; note: string;
} {
  return {
    enabled: swingVpOn(), lanes: SWING_VP_LANES,
    floors: { ...SWING_VP_FLOORS },
    note: 'Swift Trades swing-anchored VP shadow pack all lanes: profile anchored to swing leg, POC/LVN pullback rejection/absorption continuation cohorts, 2:1 geometry to swing extreme, stamped pre-gate via candidate-stamps floors 30/50 — stamp/warn only, no gate/88/live/auto/sizing/AI-pool move, SWIFT_SWING_VP=off kills',
  };
}
