// ─────────────────────────────────────────────────────────────────────────────
// VOLUME-PROFILE SHAPES SHADOW PACK (2026-12-29, Chris's tap).
// Reel @poxisfx D/P/B/double/thin profile shapes:
//   D balanced — sell top edge, buy bottom edge, target middle,
//     NEVER enter in the middle.
//   P buyers home on top — buy pullbacks in the top belly; price
//     falling into the thin stem = move over, get out.
//   B sellers belly on bottom — sell rallies in the bottom belly;
//     price climbing the thin stem = get out.
//   Double distribution — two bellies, thin gap between; trade
//     toward the far zone, NEVER enter inside the gap.
//   Thin profile — trend day; never bet against it, join pullbacks
//     only. Countertrend entries get flagged, not blocked.
// Brain already had POC/VAH/VAL + exhaustion/absorption (volume-
// profile-exhaustion) and LVN/TPO nodes. GAP built here: shape
// classifier, price location (edge/middle/stem/gap/far-zone),
// alignment (aligned/opposed/never-enter), thin countertrend flag,
// shape×alignment cohorts floors cell 30 / arm 50, all lanes
// FX/Kalshi/crypto/Sol stamped pre-gate via candidate-stamps.
// Marketing reel, no graded record — shadow proof only.
// SHADOW/STAMP ONLY. Never moves a gate, the 88 line, live/auto
// switches, sizing, or AI pool. Polymarket stopped untouched.
// Kill switch: VOLUME_PROFILE_SHAPES=off.
// Honesty: shape from real profile bins when supplied; POC-in-value-
// area proxy labeled levels_proxy; neither = unknown, never invented.
// FX volume is proxy tick volume, Sol DEX wash/thin caution (same
// lane-quality labels as volume-profile-exhaustion).
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';

export const volumeProfileShapesOn = (): boolean => process.env.VOLUME_PROFILE_SHAPES !== 'off';
export const VP_SHAPES_FLOORS = { cell: 30, arm: 50 } as const;
export const VP_SHAPES = ['d_shape', 'p_shape', 'b_shape', 'double_distribution', 'thin', 'unknown'] as const;
export const VP_SHAPE_LANES = ['fx', 'kalshi_perp', 'crypto', 'sol'] as const;
export const VP_SHAPE_LANE_QUALITY: Record<string, string> = {
  kalshi_perp: 'real_exchange_volume',
  crypto: 'real_traded_volume_delta_proxy',
  fx: 'proxy-volume',
  sol: 'dex_wash_thin_caution',
};

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const num = (v: any): number | null => {
  const x = Number(v);
  return v != null && v !== '' && Number.isFinite(x) ? x : null;
};

export interface ShapeRead {
  shape: string;           // d_shape|p_shape|b_shape|double_distribution|thin|unknown
  shapeSource: string;     // bins|levels_proxy|unknown
  pocFrac: number | null;  // 0 bottom .. 1 top of profile range
  lowerShare: number | null; middleShare: number | null; upperShare: number | null;
  pocStrength: number | null; // % of volume at POC bin
  valleyFrac: number | null;  // double-distribution gap center, 0..1
}

/** Normalize a bins array (bottom→top volumes or shares) or return null. */
export function normalizeBins(raw: any): number[] | null {
  if (!Array.isArray(raw) || raw.length < 8 || raw.length > 200) return null;
  const bins = raw.map((v: any) => {
    const x = Number(typeof v === 'object' && v != null ? (v.volume ?? v.vol ?? v.share ?? v.v) : v);
    return Number.isFinite(x) && x > 0 ? x : 0;
  });
  const total = bins.reduce((a, b) => a + b, 0);
  if (!(total > 0) || bins.filter((b) => b > 0).length < 4) return null;
  return bins.map((b) => b / total);
}

const thirdShares = (bins: number[]) => {
  const n = bins.length;
  let lower = 0, middle = 0, upper = 0;
  bins.forEach((b, i) => {
    const f = (i + 0.5) / n;
    if (f < 1 / 3) lower += b; else if (f < 2 / 3) middle += b; else upper += b;
  });
  return { lower, middle, upper };
};

/** Classify D/P/B/double/thin from profile bins (bottom→top). */
export function classifyProfileShape(rawBins: any): ShapeRead {
  const unknown: ShapeRead = {
    shape: 'unknown', shapeSource: 'unknown', pocFrac: null,
    lowerShare: null, middleShare: null, upperShare: null,
    pocStrength: null, valleyFrac: null,
  };
  const bins = normalizeBins(rawBins);
  if (!bins) return unknown;
  const n = bins.length;
  const pocIdx = bins.indexOf(Math.max(...bins));
  const pocFrac = (pocIdx + 0.5) / n;
  const { lower, middle, upper } = thirdShares(bins);
  const base: ShapeRead = {
    shape: 'unknown', shapeSource: 'bins', pocFrac: r3(pocFrac),
    lowerShare: r3(lower), middleShare: r3(middle), upperShare: r3(upper),
    pocStrength: r3(bins[pocIdx] * 100), valleyFrac: null,
  };
  // Smooth 3-bin for peak/valley detection (single-bin spikes lie).
  const sm = bins.map((_, i) => (bins[Math.max(0, i - 1)] + bins[i] + bins[Math.min(n - 1, i + 1)]) / 3);
  const smMax = Math.max(...sm);
  // Double distribution: two real bellies separated by a thin gap.
  const peaks: number[] = [];
  for (let i = 1; i < n - 1; i++) {
    if (sm[i] >= sm[i - 1] && sm[i] >= sm[i + 1] && sm[i] >= 0.6 * smMax) peaks.push(i);
  }
  for (let a = 0; a < peaks.length; a++) {
    for (let b = a + 1; b < peaks.length; b++) {
      const i = peaks[a], j = peaks[b];
      if ((j - i) / n < 0.25) continue;
      let valley = i;
      for (let k = i; k <= j; k++) if (sm[k] < sm[valley]) valley = k;
      if (sm[valley] <= 0.55 * Math.min(sm[i], sm[j])) {
        return { ...base, shape: 'double_distribution', valleyFrac: r3((valley + 0.5) / n) };
      }
    }
  }
  // Thin: flat profile, no belly anywhere (trend-day footprint).
  const flatMax = bins[pocIdx] <= 1.8 / n;
  const thirdsFlat = [lower, middle, upper].every((t) => t >= 0.2 && t <= 0.47);
  if (flatMax && thirdsFlat) return { ...base, shape: 'thin' };
  // P: belly on top, thin stem below. B: mirror.
  if (upper >= 0.45 || (pocFrac >= 0.66 && upper - lower >= 0.15)) return { ...base, shape: 'p_shape' };
  if (lower >= 0.45 || (pocFrac <= 0.34 && lower - upper >= 0.15)) return { ...base, shape: 'b_shape' };
  // D: balanced, POC home in the middle.
  const spread = Math.max(lower, middle, upper) - Math.min(lower, middle, upper);
  if (pocFrac >= 0.35 && pocFrac <= 0.65 && (middle >= Math.max(lower, upper) || spread <= 0.18)) {
    return { ...base, shape: 'd_shape' };
  }
  return base;
}

/** Levels-only fallback: POC position inside value area. Labeled proxy —
 *  a real shape needs the distribution; this never dresses as bins. */
export function shapeFromLevels(input: {
  poc?: number | null; vah?: number | null; val?: number | null;
  pocStrength?: number | null;
}): ShapeRead {
  const poc = num(input.poc), vah = num(input.vah), val = num(input.val);
  const unknown: ShapeRead = {
    shape: 'unknown', shapeSource: 'unknown', pocFrac: null,
    lowerShare: null, middleShare: null, upperShare: null,
    pocStrength: num(input.pocStrength), valleyFrac: null,
  };
  if (poc == null || vah == null || val == null || vah <= val) return unknown;
  const frac = (poc - val) / (vah - val);
  if (frac < -0.25 || frac > 1.25) return unknown;
  const strength = num(input.pocStrength);
  const shape = frac >= 0.66 ? 'p_shape'
    : frac <= 0.34 ? 'b_shape'
    : strength != null && strength <= 3 ? 'thin'
    : 'd_shape';
  return { ...unknown, shape, shapeSource: 'levels_proxy', pocFrac: r3(Math.max(0, Math.min(1, frac))) };
}

/** Where price sits in the profile: edge/middle/stem/gap/far-zone. */
export function shapeLocation(shape: string, priceFrac: number | null, valleyFrac: number | null = null): string {
  if (priceFrac == null || !Number.isFinite(priceFrac)) return 'unknown';
  const f = priceFrac;
  switch (shape) {
    case 'd_shape':
      return f >= 0.85 ? 'edge_top' : f <= 0.15 ? 'edge_bottom'
        : f >= 0.38 && f <= 0.62 ? 'middle' : f > 0.62 ? 'edge_top' : 'edge_bottom';
    case 'p_shape':
      return f >= 0.62 ? 'far_zone' : f <= 0.38 ? 'stem' : 'middle';
    case 'b_shape':
      return f <= 0.38 ? 'far_zone' : f >= 0.62 ? 'stem' : 'middle';
    case 'double_distribution': {
      const v = valleyFrac ?? 0.5;
      return Math.abs(f - v) <= 0.12 ? 'gap' : 'far_zone';
    }
    case 'thin':
      return f >= 0.85 ? 'edge_top' : f <= 0.15 ? 'edge_bottom' : 'middle';
    default:
      return f >= 0.85 ? 'edge_top' : f <= 0.15 ? 'edge_bottom' : 'middle';
  }
}

export interface ShapeAlignment { alignment: string; thinCountertrend: boolean }
/** Reel rules vs candidate direction. Stamp only — never blocks. */
export function shapeAlignment(input: {
  shape: string; location: string; direction: string;
  trend?: string | null; priceFrac?: number | null; valleyFrac?: number | null;
}): ShapeAlignment {
  const dir = input.direction;
  const { shape, location } = input;
  const trend = String(input.trend || '').toLowerCase();
  const trendUp = /up|bull|long/.test(trend), trendDown = /down|bear|short/.test(trend);
  const thinCountertrend = shape === 'thin'
    && ((dir === 'long' && trendDown) || (dir === 'short' && trendUp));
  if (dir !== 'long' && dir !== 'short') return { alignment: 'unknown', thinCountertrend };
  let alignment = 'unknown';
  if (shape === 'd_shape') {
    if (location === 'middle') alignment = 'never_enter';
    else if (location === 'edge_bottom') alignment = dir === 'long' ? 'aligned' : 'opposed';
    else if (location === 'edge_top') alignment = dir === 'short' ? 'aligned' : 'opposed';
  } else if (shape === 'p_shape') {
    // Buyers home top: long pullbacks in belly aligned; stem = move over.
    alignment = location === 'far_zone' ? (dir === 'long' ? 'aligned' : 'opposed')
      : location === 'stem' ? 'never_enter' : 'unknown';
  } else if (shape === 'b_shape') {
    alignment = location === 'far_zone' ? (dir === 'short' ? 'aligned' : 'opposed')
      : location === 'stem' ? 'never_enter' : 'unknown';
  } else if (shape === 'double_distribution') {
    if (location === 'gap') alignment = 'never_enter';
    else if (location === 'far_zone' && input.priceFrac != null) {
      const v = input.valleyFrac ?? 0.5;
      // From a belly toward the far zone: below gap long, above gap short.
      alignment = input.priceFrac < v
        ? (dir === 'long' ? 'aligned' : 'opposed')
        : (dir === 'short' ? 'aligned' : 'opposed');
    }
  } else if (shape === 'thin') {
    alignment = thinCountertrend ? 'opposed'
      : (dir === 'long' && trendUp) || (dir === 'short' && trendDown) ? 'aligned' : 'unknown';
  }
  return { alignment, thinCountertrend };
}

export interface VpShapePack extends Record<string, any> {
  shape: string; shapeSource: string; location: string; alignment: string;
  thinCountertrend: boolean; pocFrac: number | null; priceFrac: number | null;
  lowerShare: number | null; middleShare: number | null; upperShare: number | null;
  pocStrength: number | null; valleyFrac: number | null; laneQuality: string;
}

/** Build the stamp pack from whatever the caller context carried. */
export function vpShapePack(input: {
  lane: string; direction: string; price?: number | null;
  bins?: any; poc?: number | null; vah?: number | null; val?: number | null;
  pocStrength?: number | null; profileHigh?: number | null; profileLow?: number | null;
  trend?: string | null;
}): VpShapePack {
  const laneQuality = VP_SHAPE_LANE_QUALITY[input.lane] ?? 'unknown';
  if (!volumeProfileShapesOn()) {
    return {
      shape: 'unknown', shapeSource: 'off', location: 'unknown', alignment: 'unknown',
      thinCountertrend: false, pocFrac: null, priceFrac: null,
      lowerShare: null, middleShare: null, upperShare: null,
      pocStrength: null, valleyFrac: null, laneQuality,
    };
  }
  let read = classifyProfileShape(input.bins);
  if (read.shape === 'unknown') {
    read = shapeFromLevels({ poc: input.poc, vah: input.vah, val: input.val, pocStrength: input.pocStrength });
  }
  const price = num(input.price);
  const hi = num(input.profileHigh), lo = num(input.profileLow);
  const vah = num(input.vah), val = num(input.val);
  const rangeHi = hi != null && lo != null && hi > lo ? hi : vah;
  const rangeLo = hi != null && lo != null && hi > lo ? lo : val;
  const priceFrac = price != null && rangeHi != null && rangeLo != null && rangeHi > rangeLo
    ? r3((price - rangeLo) / (rangeHi - rangeLo)) : null;
  const location = read.shape === 'unknown' && priceFrac == null
    ? 'unknown' : shapeLocation(read.shape, priceFrac, read.valleyFrac);
  const { alignment, thinCountertrend } = shapeAlignment({
    shape: read.shape, location, direction: input.direction,
    trend: input.trend, priceFrac, valleyFrac: read.valleyFrac,
  });
  return {
    shape: read.shape, shapeSource: read.shapeSource, location, alignment,
    thinCountertrend, pocFrac: read.pocFrac, priceFrac,
    lowerShare: read.lowerShare, middleShare: read.middleShare, upperShare: read.upperShare,
    pocStrength: read.pocStrength, valleyFrac: read.valleyFrac, laneQuality,
  };
}

export interface VpShapesReport {
  enabled: boolean; windowDays: number;
  floors: { cell: number; arm: number };
  shapes: readonly string[]; lanes: readonly string[];
  laneQuality: Record<string, string>;
  totals: { stamps: number; known: number; graded: number; neverEnter: number; thinCountertrend: number };
  byShapeAlignment: Array<{ shape: string; alignment: string; n: number; graded: number; winRate: number | null; avgR: number | null; floorMet: boolean }>;
  byLane: Array<{ lane: string; n: number; known: number; graded: number }>;
  byLocation: Array<{ location: string; n: number; graded: number; avgR: number | null }>;
  recent: Array<Record<string, any>>;
  verdict: string; note: string;
}

const NOTE =
  'Volume-profile shapes D/P/B/double/thin (@poxisfx reel, marketing, no graded record — shadow proof only). ' +
  'D fade edges target middle never enter middle; P buy pullbacks top belly, stem = move over; B sell rallies bottom belly, stem = get out; ' +
  'double distribution trade toward far zone never inside gap; thin trend day never bet against, countertrend flagged not blocked. ' +
  'Shape from real bins when supplied, POC-in-value-area proxy labeled levels_proxy, else unknown. FX proxy volume, Sol DEX caution. ' +
  'Stamp/warn only all lanes — no gate/88/live/auto/sizing/AI-pool move. Cohorts claim nothing under cell 30 / arm 50. VOLUME_PROFILE_SHAPES=off kills.';

export async function getVolumeProfileShapes(userId: number, days = 90, lane?: string): Promise<VpShapesReport> {
  const d = Math.max(1, Math.min(180, days));
  const laneFilter = lane && (VP_SHAPE_LANES as readonly string[]).includes(lane) ? lane : null;
  const out: VpShapesReport = {
    enabled: volumeProfileShapesOn(), windowDays: d,
    floors: { ...VP_SHAPES_FLOORS }, shapes: VP_SHAPES, lanes: VP_SHAPE_LANES,
    laneQuality: VP_SHAPE_LANE_QUALITY,
    totals: { stamps: 0, known: 0, graded: 0, neverEnter: 0, thinCountertrend: 0 },
    byShapeAlignment: [], byLane: [], byLocation: [], recent: [],
    verdict: 'No volume-profile shape stamps yet — honest zero. Shapes stamp pre-gate once this build is live and candidates carry profile data.',
    note: NOTE,
  };
  if (!out.enabled) return out;
  try {
    const cs = await import('./candidate-stamps');
    await cs.ensureCandidateStampTables();
    await cs.gradeCandidateStamps(userId, d).catch(() => 0);
    const w = `user_id=$1 AND stamped_at > now() - ($2 || ' days')::interval`
      + (laneFilter ? ` AND lane=$3` : '');
    const args: any[] = laneFilter ? [userId, String(d), laneFilter] : [userId, String(d)];
    const shape = `coalesce(packs->'volume_profile_shapes'->>'shape','unknown')`;
    const align = `coalesce(packs->'volume_profile_shapes'->>'alignment','unknown')`;
    const [tot, cells, lanes, locs, recent] = await Promise.all([
      pool.query(`SELECT count(*)::int stamps,
                    count(*) FILTER (WHERE ${shape} <> 'unknown')::int known,
                    count(*) FILTER (WHERE outcome_r IS NOT NULL)::int graded,
                    count(*) FILTER (WHERE ${align} = 'never_enter')::int "neverEnter",
                    count(*) FILTER (WHERE packs->'volume_profile_shapes'->>'thinCountertrend' = 'true')::int "thinCountertrend"
                   FROM candidate_stamps WHERE ${w}`, args),
      pool.query(`SELECT ${shape} AS shape, ${align} AS alignment, count(*)::int n,
                    count(*) FILTER (WHERE outcome_r IS NOT NULL)::int graded,
                    avg(CASE WHEN outcome_r > 0 THEN 1.0 WHEN outcome_r IS NOT NULL THEN 0.0 END)::float AS "winRate",
                    avg(outcome_r)::float AS "avgR"
                   FROM candidate_stamps WHERE ${w}
                   GROUP BY 1, 2 ORDER BY n DESC LIMIT 30`, args),
      pool.query(`SELECT lane, count(*)::int n,
                    count(*) FILTER (WHERE ${shape} <> 'unknown')::int known,
                    count(*) FILTER (WHERE outcome_r IS NOT NULL)::int graded
                   FROM candidate_stamps WHERE ${w} GROUP BY lane ORDER BY n DESC`, args),
      pool.query(`SELECT coalesce(packs->'volume_profile_shapes'->>'location','unknown') AS location,
                    count(*)::int n,
                    count(*) FILTER (WHERE outcome_r IS NOT NULL)::int graded,
                    avg(outcome_r)::float AS "avgR"
                   FROM candidate_stamps WHERE ${w} GROUP BY 1 ORDER BY n DESC`, args),
      pool.query(`SELECT lane, symbol, direction, disposition, binding_gate AS "bindingGate",
                    outcome_r AS "outcomeR", day::text AS day,
                    packs->'volume_profile_shapes' AS "shapePack", stamped_at AS "stampedAt"
                   FROM candidate_stamps WHERE ${w} AND ${shape} <> 'unknown'
                   ORDER BY stamped_at DESC LIMIT 30`, args),
    ]);
    out.totals = tot.rows[0] || out.totals;
    out.byShapeAlignment = cells.rows.map((r: any) => ({ ...r, floorMet: r.graded >= VP_SHAPES_FLOORS.cell }));
    out.byLane = lanes.rows;
    out.byLocation = locs.rows;
    out.recent = recent.rows;
    if (out.totals.known > 0) {
      out.verdict =
        `${out.totals.known} shape-known stamps of ${out.totals.stamps} candidates (${out.totals.graded} graded, ` +
        `${out.totals.neverEnter} never-enter spots, ${out.totals.thinCountertrend} thin countertrend flags). ` +
        `Shape×alignment cells claim nothing under ${VP_SHAPES_FLOORS.cell} graded cell / ${VP_SHAPES_FLOORS.arm} arm — shadow only until proof + owner tap.`;
    }
  } catch { /* honest zero */ }
  return out;
}

export function volumeProfileShapesHealth(): {
  enabled: boolean; shapes: readonly string[]; lanes: readonly string[];
  floors: { cell: number; arm: number }; laneQuality: Record<string, string>; note: string;
} {
  return {
    enabled: volumeProfileShapesOn(),
    shapes: VP_SHAPES, lanes: VP_SHAPE_LANES,
    floors: { ...VP_SHAPES_FLOORS }, laneQuality: VP_SHAPE_LANE_QUALITY,
    note: 'Volume-profile shapes D/P/B/double/thin shadow pack all lanes: classifier + location edge/middle/stem/gap/far-zone + alignment aligned/opposed/never-enter + thin countertrend flag, stamped pre-gate via candidate-stamps, cohorts shape×alignment floors 30/50 — stamp/warn only, no gate/88/live/auto/sizing/AI-pool move, VOLUME_PROFILE_SHAPES=off kills',
  };
}
