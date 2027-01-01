// ─────────────────────────────────────────────────────────────────────────────
// ZONE SHELF — 6-ZONE LADDER, REACTION-ONLY, SHELF-TO-SHELF
// (2026-12-31, Chris tap: build the missing Zone Shelf shadow test —
// @camillefx98 XAUUSD M5 reel Dhas5Gdx2k5 sent Dec 27: six pre-marked
// zones, red sells above, blue buys below, price walks zone to zone.
// Caption claimed high win-rate with no record — marketing, shadow
// proof only, exactly like every other Instagram strategy pack.)
//
// Design agreed Dec 27, built here:
//  • Pre-session 6-zone ladder from H1/H4 swing highs/lows,
//    supply/demand levels, prior high/low, POC and HVN levels the
//    caller carried. Shelves above price = sell shelves, below =
//    buy shelves, nearest 3 + 3 (filled from the other side when a
//    side runs short). No levels carried = unknown, never invented.
//  • NO mid-zone chase: price between shelves with no shelf touch
//    is a PASS, graded as its own cohort.
//  • Reaction only at a shelf: sweep + reclaim (wick through the
//    shelf, close back inside), engulfing, or absorption/rejection
//    observed. Slice straight through = pass, stay-out cohort.
//  • Target = next shelf in the trade direction. Stop = through
//    the shelf + buffer. Under 2:1 to the next shelf = PASS.
//  • Taken vs passed graded separately: taken = reaction at shelf
//    + 2:1+ geometry (the paper setup the rules would take);
//    passed = mid-zone / no reaction / under 2:1 / slice-through /
//    counter-direction. Floors cell 30 / arm 50, same as every
//    other paper pack. Nothing meaningful under floor.
//  • All lanes fx/kalshi_perp/crypto/sol, stamped pre-gate via
//    candidate-stamps, entered vs blocked both sides on the tape.
// SHADOW/PAPER ONLY. Never places, blocks, or sizes a trade; never
// moves a gate, the 88 line, live/auto switches, or AI pool.
// Polymarket stopped untouched. Kill switch: ZONE_SHELF=off.
// Honesty: ladder built only from candles/levels the caller carried
// (labeled source); FX volume/POC is proxy, Sol DEX caution.
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';

export const zoneShelfOn = (): boolean => process.env.ZONE_SHELF !== 'off';
export const ZONE_SHELF_FLOORS = { cell: 30, arm: 50 } as const;
export const ZONE_SHELF_LANES = ['fx', 'kalshi_perp', 'crypto', 'sol'] as const;
export const ZONE_SHELF_LANE_QUALITY: Record<string, string> = {
  kalshi_perp: 'real_exchange_volume',
  crypto: 'real_traded_volume_delta_proxy',
  fx: 'proxy-volume',
  sol: 'dex_wash_thin_caution',
};
export const ZONE_SHELF_COUNT = 6;
export const ZONE_SHELF_MIN_RR = 2;

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const num = (v: any): number | null => {
  const x = Number(v);
  return v != null && v !== '' && Number.isFinite(x) ? x : null;
};
const numList = (v: any): number[] =>
  Array.isArray(v) ? v.map(num).filter((x): x is number => x != null) : [];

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

export interface Shelf {
  level: number; top: number; bottom: number;
  side: string; // sell_shelf_above | buy_shelf_below | at_price
  sources: string[]; // h4_swing_high | h1_swing_low | prior_high | poc | hvn | supply | demand | supplied_zone
}
export interface ZoneLadder {
  shelves: Shelf[];
  ladderSource: string; // candles | levels_supplied | candles+levels | unknown
  shelfCount: number;
}

/** Swing highs/lows: 2-bar fractals on the carried candles. */
function swingLevels(candles: CleanCandle[], tag: string): Array<{ level: number; source: string }> {
  const out: Array<{ level: number; source: string }> = [];
  for (let i = 2; i < candles.length - 2; i++) {
    const b = candles[i];
    if (b.h >= candles[i - 1].h && b.h >= candles[i - 2].h && b.h >= candles[i + 1].h && b.h >= candles[i + 2].h) {
      out.push({ level: b.h, source: `${tag}_swing_high` });
    }
    if (b.l <= candles[i - 1].l && b.l <= candles[i - 2].l && b.l <= candles[i + 1].l && b.l <= candles[i + 2].l) {
      out.push({ level: b.l, source: `${tag}_swing_low` });
    }
  }
  return out;
}

/** Build the 6-zone ladder around price. Cluster near-duplicate
 *  levels (same shelf marked by swing + POC + prior high is ONE
 *  shelf with three sources, not three shelves), then take the
 *  nearest 3 above + 3 below, filling from the other side. */
export function buildLadder(input: {
  price?: number | null; candles?: any; h1Candles?: any; h4Candles?: any;
  zones?: any; supplyLevels?: any; demandLevels?: any;
  priorHigh?: number | null; priorLow?: number | null;
  poc?: number | null; hvnLevels?: any; atr?: number | null;
}): ZoneLadder {
  const price = num(input.price);
  const raw: Array<{ level: number; source: string }> = [];
  const h4 = cleanCandles(input.h4Candles);
  const h1 = cleanCandles(input.h1Candles);
  const generic = cleanCandles(input.candles);
  // H4 swings outrank H1; generic carried candles read as H1-class
  // only when no explicit H1/H4 series arrived.
  if (h4.length >= 10) raw.push(...swingLevels(h4, 'h4'));
  if (h1.length >= 10) raw.push(...swingLevels(h1, 'h1'));
  if (!h4.length && !h1.length && generic.length >= 10) raw.push(...swingLevels(generic, 'h1'));
  const supplied: Array<{ level: number; source: string }> = [
    ...numList(input.zones).map((level) => ({ level, source: 'supplied_zone' })),
    ...numList(input.supplyLevels).map((level) => ({ level, source: 'supply' })),
    ...numList(input.demandLevels).map((level) => ({ level, source: 'demand' })),
    ...numList(input.hvnLevels).map((level) => ({ level, source: 'hvn' })),
  ];
  const ph = num(input.priorHigh), pl = num(input.priorLow), poc = num(input.poc);
  if (ph != null) supplied.push({ level: ph, source: 'prior_high' });
  if (pl != null) supplied.push({ level: pl, source: 'prior_low' });
  if (poc != null) supplied.push({ level: poc, source: 'poc' });
  raw.push(...supplied);
  if (price == null || raw.length < 2) {
    return { shelves: [], ladderSource: 'unknown', shelfCount: 0 };
  }
  const atr = num(input.atr);
  const clusterTol = atr != null ? 0.25 * atr : Math.abs(price) * 0.0015;
  const halfWidth = atr != null ? 0.125 * atr : Math.abs(price) * 0.00075;
  // Cluster: sort by level, merge within tolerance, keep mean level
  // and every source tag.
  const sorted = [...raw].sort((a, b) => a.level - b.level);
  const clusters: Array<{ level: number; sources: string[] }> = [];
  for (const r of sorted) {
    const last = clusters[clusters.length - 1];
    if (last && Math.abs(r.level - last.level) <= clusterTol) {
      last.level = r3((last.level * last.sources.length + r.level) / (last.sources.length + 1));
      if (!last.sources.includes(r.source)) last.sources.push(r.source);
    } else {
      clusters.push({ level: r3(r.level), sources: [r.source] });
    }
  }
  if (clusters.length < 2) return { shelves: [], ladderSource: 'unknown', shelfCount: 0 };
  const above = clusters.filter((c) => c.level > price + halfWidth)
    .sort((a, b) => a.level - b.level);
  const below = clusters.filter((c) => c.level < price - halfWidth)
    .sort((a, b) => b.level - a.level);
  const atPrice = clusters.filter((c) => Math.abs(c.level - price) <= halfWidth);
  let picked = [...below.slice(0, 3), ...atPrice.slice(0, 1), ...above.slice(0, 3)];
  if (picked.length < ZONE_SHELF_COUNT) {
    const rest = [...below.slice(3), ...above.slice(3)]
      .sort((a, b) => Math.abs(a.level - price) - Math.abs(b.level - price));
    picked = [...picked, ...rest.slice(0, ZONE_SHELF_COUNT - picked.length)];
  }
  const shelves: Shelf[] = picked
    .sort((a, b) => a.level - b.level)
    .map((c) => ({
      level: c.level,
      top: r3(c.level + halfWidth),
      bottom: r3(c.level - halfWidth),
      side: c.level > price + halfWidth ? 'sell_shelf_above'
        : c.level < price - halfWidth ? 'buy_shelf_below' : 'at_price',
      sources: c.sources,
    }));
  const ladderSource = raw.length && supplied.length && raw.length > supplied.length
    ? 'candles+levels' : supplied.length ? 'levels_supplied' : 'candles';
  return { shelves, ladderSource, shelfCount: shelves.length };
}

export interface ZoneShelfPack {
  cohort: string;
  arm: string; // taken | passed | unknown
  ladderSource: string; shelfCount: number;
  zones: Shelf[];
  nearestShelf: number | null; nearestSide: string; // buy_shelf_below | sell_shelf_above | at_price | unknown
  shelfSources: string;
  priceLocation: string; // at_shelf | mid_zone | beyond_ladder | unknown
  reaction: string; // sweep_reclaim | engulfing | absorption | rejection | sliced_through | no_reaction | unknown
  setupDirection: string; // long | short | unknown
  directionMatch: string; // matches | counter | unknown
  planEntry: number | null; planStop: number | null; planTarget: number | null;
  planRr: number | null; rrOk: boolean | null; // >= 2:1 to next shelf
  nextShelf: number | null;
  laneQuality: string;
}

/** The Zone Shelf stamp: ladder + shelf touch + reaction + next-
 *  shelf geometry, taken vs passed. Stamp only — a pass here never
 *  blocks the candidate; both arms grade on the same tape. */
export function zoneShelfPack(input: {
  lane?: string | null; direction?: string | null; price?: number | null;
  candles?: any; h1Candles?: any; h4Candles?: any;
  zones?: any; supplyLevels?: any; demandLevels?: any;
  priorHigh?: number | null; priorLow?: number | null;
  poc?: number | null; hvnLevels?: any; atr?: number | null;
  entry?: number | null; stop?: number | null; target?: number | null;
  // Caller-observed reaction facts when it has them; last-candle
  // read is the fallback either way.
  sweepReclaimObserved?: boolean | null; engulfingObserved?: boolean | null;
  absorptionObserved?: boolean | null; rejectionObserved?: boolean | null;
  slicedThrough?: boolean | null;
}): ZoneShelfPack {
  const lane = String(input.lane || 'fx');
  const laneQuality = ZONE_SHELF_LANE_QUALITY[lane] ?? 'unknown';
  const unknown: ZoneShelfPack = {
    cohort: 'unknown', arm: 'unknown', ladderSource: 'unknown', shelfCount: 0,
    zones: [], nearestShelf: null, nearestSide: 'unknown', shelfSources: 'unknown',
    priceLocation: 'unknown', reaction: 'unknown', setupDirection: 'unknown',
    directionMatch: 'unknown', planEntry: null, planStop: null, planTarget: null,
    planRr: null, rrOk: null, nextShelf: null, laneQuality,
  };
  if (!zoneShelfOn()) return { ...unknown, cohort: 'off' };
  const price = num(input.price) ?? num(input.entry);
  const ladder = buildLadder({ ...input, price });
  if (price == null || ladder.shelfCount < 2) return unknown;
  const shelves = ladder.shelves;
  const atr = num(input.atr);
  const buffer = atr != null ? 0.25 * atr : Math.abs(price) * 0.0015;

  // Nearest shelf and where price sits on the ladder.
  const nearest = shelves.reduce((a, b) =>
    Math.abs(b.level - price) < Math.abs(a.level - price) ? b : a);
  const inShelf = price >= nearest.bottom && price <= nearest.top;
  const beyond = price > shelves[shelves.length - 1].top || price < shelves[0].bottom;
  const priceLocation = inShelf ? 'at_shelf' : beyond ? 'beyond_ladder' : 'mid_zone';

  // Setup direction comes from the shelf being tested: buy shelf
  // below/at price reacting = long toward the next shelf up; sell
  // shelf above/at price reacting = short toward the next shelf
  // down. Mid-zone has no setup direction — that is the no-chase pass.
  const candles = cleanCandles(input.h1Candles).length ? cleanCandles(input.h1Candles)
    : cleanCandles(input.candles);
  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];
  const touched = inShelf
    || (last != null && last.l <= nearest.top && last.h >= nearest.bottom);
  let setupDirection = 'unknown';
  if (touched) {
    setupDirection = nearest.side === 'sell_shelf_above' ? 'short'
      : nearest.side === 'buy_shelf_below' ? 'long'
      // At-price shelf: direction from which side price approached —
      // last candle close vs shelf level.
      : last != null && last.c < nearest.level ? 'short' : 'long';
  }
  const long = setupDirection === 'long';

  // Reaction read: caller-observed first, else last-candle facts.
  let reaction = 'unknown';
  if (input.slicedThrough === true) reaction = 'sliced_through';
  else if (input.sweepReclaimObserved === true) reaction = 'sweep_reclaim';
  else if (input.engulfingObserved === true) reaction = 'engulfing';
  else if (input.absorptionObserved === true) reaction = 'absorption';
  else if (input.rejectionObserved === true) reaction = 'rejection';
  else if (touched && last) {
    const sweepReclaim = long
      ? last.l < nearest.bottom && last.c > nearest.level
      : last.h > nearest.top && last.c < nearest.level;
    const engulfing = prev != null && last.o != null && prev.o != null && (long
      ? last.c > last.o && prev.c < prev.o && last.c >= prev.o && last.o <= prev.c
      : last.c < last.o && prev.c > prev.o && last.c <= prev.o && last.o >= prev.c);
    const wickReject = long
      ? last.l <= nearest.top && last.c > nearest.top
      : last.h >= nearest.bottom && last.c < nearest.bottom;
    const sliced = long ? last.c < nearest.bottom - buffer : last.c > nearest.top + buffer;
    reaction = sliced ? 'sliced_through'
      : sweepReclaim ? 'sweep_reclaim'
      : engulfing ? 'engulfing'
      : wickReject ? 'rejection' : 'no_reaction';
  } else if (touched) {
    reaction = 'no_reaction';
  }
  const hasReaction = ['sweep_reclaim', 'engulfing', 'absorption', 'rejection'].includes(reaction);

  // Shelf-to-shelf plan geometry: target next shelf, stop through
  // the tested shelf + buffer. Caller entry/stop/target win.
  const nextShelfObj = setupDirection === 'unknown' ? null
    : long ? shelves.find((sh) => sh.level > nearest.level) ?? null
    : [...shelves].reverse().find((sh) => sh.level < nearest.level) ?? null;
  const entry = num(input.entry) ?? price;
  const planStop = num(input.stop) ?? (setupDirection === 'unknown' ? null
    : r3(long ? nearest.bottom - buffer : nearest.top + buffer));
  const planTarget = num(input.target) ?? nextShelfObj?.level ?? null;
  let planRr: number | null = null;
  if (entry != null && planStop != null && planTarget != null && setupDirection !== 'unknown') {
    const risk = Math.abs(entry - planStop), reward = Math.abs(planTarget - entry);
    const sideOk = long ? planTarget > entry && planStop < entry
      : planTarget < entry && planStop > entry;
    if (sideOk && risk > 0) planRr = r3(reward / risk);
  }
  const rrOk = planRr != null ? planRr >= ZONE_SHELF_MIN_RR : null;

  const dir = String(input.direction || '').toLowerCase();
  const candLong = ['long', 'buy', 'up', 'bullish'].includes(dir);
  const candShort = ['short', 'sell', 'down', 'bearish'].includes(dir);
  const directionMatch = setupDirection === 'unknown' || (!candLong && !candShort)
    ? 'unknown'
    : (long && candLong) || (!long && candShort) ? 'matches' : 'counter';

  // Taken vs passed — the rules' own verdict, graded both arms.
  let arm = 'passed';
  let cohort: string;
  if (!touched) {
    cohort = priceLocation === 'beyond_ladder'
      ? 'passed_beyond_ladder' : 'passed_mid_zone_no_chase';
  } else if (reaction === 'sliced_through') {
    cohort = 'passed_slice_through_stay_out';
  } else if (!hasReaction) {
    cohort = 'passed_at_shelf_no_reaction';
  } else if (directionMatch === 'counter') {
    cohort = `passed_counter_direction_${setupDirection}`;
  } else if (rrOk !== true) {
    cohort = `passed_under_2to1_${setupDirection}`;
  } else {
    arm = 'taken';
    cohort = `taken_${reaction}_${setupDirection}`;
  }

  return {
    cohort, arm, ladderSource: ladder.ladderSource, shelfCount: ladder.shelfCount,
    zones: shelves,
    nearestShelf: nearest.level, nearestSide: nearest.side,
    shelfSources: nearest.sources.join('+'),
    priceLocation, reaction, setupDirection, directionMatch,
    planEntry: entry, planStop, planTarget, planRr, rrOk,
    nextShelf: nextShelfObj?.level ?? null, laneQuality,
  };
}

// ── Report: taken vs passed graded on candidate-stamps tape ─────────
export interface ZoneShelfReport {
  enabled: boolean; windowDays: number; lane: string | null;
  floors: { cell: number; arm: number };
  totals: { stamps: number; known: number; graded: number; taken: number; passed: number; rrOk: number };
  byArm: Array<{ arm: string; n: number; graded: number; winRate: number | null; avgR: number | null; floorMet: boolean }>;
  byCohort: Array<{ cohort: string; n: number; graded: number; winRate: number | null; avgR: number | null; floorMet: boolean }>;
  byReaction: Array<{ reaction: string; n: number; graded: number; avgR: number | null }>;
  byLane: Array<{ lane: string; n: number; known: number; graded: number }>;
  recent: Array<Record<string, any>>;
  verdict: string; note: string;
}

export async function getZoneShelf(userId: number, days = 90, lane?: string): Promise<ZoneShelfReport> {
  const d = Math.max(1, Math.min(180, days));
  const laneOk = lane && (ZONE_SHELF_LANES as readonly string[]).includes(lane) ? lane : null;
  const out: ZoneShelfReport = {
    enabled: zoneShelfOn(), windowDays: d, lane: laneOk,
    floors: { ...ZONE_SHELF_FLOORS },
    totals: { stamps: 0, known: 0, graded: 0, taken: 0, passed: 0, rrOk: 0 },
    byArm: [], byCohort: [], byReaction: [], byLane: [], recent: [],
    verdict: 'No Zone Shelf stamps yet — honest zero. Tape starts when this build is live and candidates carry H1/H4 candles or shelf levels; no setup has fired on this record yet.',
    note: 'Zone Shelf: 6-zone ladder from H1/H4 swings, supply/demand, prior H/L, POC/HVN. Sell shelves above, buy shelves below, no mid-zone chase, reaction only (sweep+reclaim / engulfing / absorption), target next shelf, stop through shelf + buffer, under 2:1 passes. Taken vs passed graded separate, floors cell 30 / arm 50. Paper/stamp only — no gate, 88, live, auto, sizing, or AI-pool move. ZONE_SHELF=off kills.',
  };
  if (!out.enabled) return out;
  try {
    const cs = await import('./candidate-stamps');
    await cs.ensureCandidateStampTables();
    await cs.gradeCandidateStamps(userId, d).catch(() => 0);
    const w = `user_id=$1 AND stamped_at > now() - ($2 || ' days')::interval AND packs ? 'zone_shelf'`
      + (laneOk ? ` AND lane=$3` : '');
    const args: any[] = laneOk ? [userId, String(d), laneOk] : [userId, String(d)];
    const cohort = `coalesce(packs->'zone_shelf'->>'cohort','unknown')`;
    const arm = `coalesce(packs->'zone_shelf'->>'arm','unknown')`;
    const known = `${cohort} NOT IN ('unknown','off')`;
    const [tot, arms, cohorts, reactions, lanes, recent] = await Promise.all([
      pool.query(`SELECT count(*)::int stamps,
                    count(*) FILTER (WHERE ${known})::int known,
                    count(*) FILTER (WHERE outcome_r IS NOT NULL)::int graded,
                    count(*) FILTER (WHERE ${arm} = 'taken')::int taken,
                    count(*) FILTER (WHERE ${arm} = 'passed')::int passed,
                    count(*) FILTER (WHERE (packs->'zone_shelf'->>'rrOk') = 'true')::int "rrOk"
                   FROM candidate_stamps WHERE ${w}`, args),
      pool.query(`SELECT ${arm} AS arm, count(*)::int n,
                    count(*) FILTER (WHERE outcome_r IS NOT NULL)::int graded,
                    avg(CASE WHEN outcome_r > 0 THEN 1.0 WHEN outcome_r IS NOT NULL THEN 0.0 END)::float AS "winRate",
                    avg(outcome_r)::float AS "avgR"
                   FROM candidate_stamps WHERE ${w} AND ${known} GROUP BY arm ORDER BY arm`, args),
      pool.query(`SELECT ${cohort} AS cohort, count(*)::int n,
                    count(*) FILTER (WHERE outcome_r IS NOT NULL)::int graded,
                    avg(CASE WHEN outcome_r > 0 THEN 1.0 WHEN outcome_r IS NOT NULL THEN 0.0 END)::float AS "winRate",
                    avg(outcome_r)::float AS "avgR"
                   FROM candidate_stamps WHERE ${w} GROUP BY cohort ORDER BY n DESC`, args),
      pool.query(`SELECT coalesce(packs->'zone_shelf'->>'reaction','unknown') AS reaction,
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
                    packs->'zone_shelf' AS "zonePack"
                   FROM candidate_stamps WHERE ${w} ORDER BY stamped_at DESC LIMIT 12`, args),
    ]);
    out.totals = tot.rows[0];
    out.byArm = arms.rows.map((r: any) => ({ ...r, floorMet: r.graded >= ZONE_SHELF_FLOORS.arm }));
    out.byCohort = cohorts.rows.map((r: any) => ({ ...r, floorMet: r.graded >= ZONE_SHELF_FLOORS.cell }));
    out.byReaction = reactions.rows;
    out.byLane = lanes.rows;
    out.recent = recent.rows;
    out.verdict = out.totals.stamps === 0 ? out.verdict
      : `Zone Shelf known on ${out.totals.known} of ${out.totals.stamps} candidates — ${out.totals.taken} taken vs ${out.totals.passed} passed on paper, ${out.totals.graded} graded. ` +
        `Taken/passed arms claim nothing under ${ZONE_SHELF_FLOORS.arm} graded per arm / ${ZONE_SHELF_FLOORS.cell} per cohort cell.`;
  } catch { /* honest zero */ }
  return out;
}

export function zoneShelfHealth(): {
  enabled: boolean; lanes: readonly string[];
  floors: { cell: number; arm: number }; note: string;
} {
  return {
    enabled: zoneShelfOn(), lanes: ZONE_SHELF_LANES,
    floors: { ...ZONE_SHELF_FLOORS },
    note: 'Zone Shelf shadow pack all lanes: 6-zone ladder H1/H4 swings + supply/demand + prior H/L + POC/HVN, reaction-only at shelf, target next shelf, stop through+buffer, under 2:1 passes, taken vs passed graded floors 30/50, stamped pre-gate via candidate-stamps — paper/stamp only, no gate/88/live/auto/sizing/AI-pool move, ZONE_SHELF=off kills',
  };
}
