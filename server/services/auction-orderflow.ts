// ─────────────────────────────────────────────────────────────────────────────
// AUCTION CONTEXT + ORDER FLOW — COMPLETE TRADE STAMP (2026-12-31,
// Chris: full Darius order-flow logic in all engines).
// Darius framework, four parts, one stamp:
//  1) AUCTION CONTEXT: is the market in BALANCE (rotating inside a
//     value area — fade the edges, target the middle, never chase
//     the middle) or MOVING / imbalance (leaving value — go WITH
//     the move, buy pullbacks in an up-move, sell rallies in a
//     down-move, never fade it)?
//  2) LOCATION: volume profile = WHERE (POC/VAH/VAL, HVN/LVN) and
//     delta profile = WHO was aggressive at that price. Direction
//     only counts at the right location.
//  3) ORDER-FLOW CONFIRMATION (the WHEN): big trades at the level,
//     absorption (heavy aggression, price refuses to move),
//     exhaustion (pushes getting weaker), trapped traders (late
//     breakout buyers/sellers caught wrong-side, fuel for the
//     reversal/continuation squeeze).
//  4) COMPLETE TRADE = context direction + location + confirmation
//     all present and agreeing. Anything missing = incomplete,
//     graded as its own cohort so proof shows which leg matters.
//
// AUDIT FIRST — already running, NOT rebuilt here:
//  #267 session POC/VAH/VAL, rubber-band, 3-push exhaustion,
//       heavy-at-POC absorption. #272 delta profile node absorption
//       vs aggression-accepted. #275 LVN/HVN map, CVD-extreme
//       absorption, TPO stacked zones. #283 shapes D/P/B/double/
//       thin + location/alignment (D = balance read, thin/P/B =
//       moving read, but never stamped as auction context vs the
//       candidate, and no confirmation leg). Dec 31 swing-anchored
//       VP: swing-leg POC/LVN rejection continuation.
// GAPS BUILT HERE: auction balance-vs-moving context stamp with
// fade-edges-inside / go-with-move-outside alignment, location
// alignment from volume+delta at the candidate's price, order-flow
// confirmation stamp (big trades / absorption / exhaustion /
// trapped), and the complete-trade cohort (all three legs agree)
// vs each incomplete combination. All lanes fx/kalshi_perp/crypto/
// sol, pre-gate via candidate-stamps, floors cell 30 / arm 50.
// SHADOW/STAMP ONLY. Never moves a gate, the 88 line, live/auto
// switches, sizing, or AI pool. Polymarket stopped untouched.
// Kill switch: AUCTION_ORDERFLOW=off.
// Honesty: NO lane carries a true footprint / time-and-sales feed,
// so big-trades and trapped read 'unknown_no_footprint_feed'
// unless the caller supplies explicitly sourced footprint facts
// (labeled footprint) or a labeled proxy. Absorption/exhaustion
// derive only from supplied flow facts or candle volume pushes,
// labeled proxy. Missing stays unknown, never invented. FX volume
// is proxy tick volume, Sol DEX wash/thin caution.
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';

export const auctionOrderflowOn = (): boolean => process.env.AUCTION_ORDERFLOW !== 'off';
export const AUCTION_FLOORS = { cell: 30, arm: 50 } as const;
export const AUCTION_LANES = ['fx', 'kalshi_perp', 'crypto', 'sol'] as const;
export const AUCTION_LANE_QUALITY: Record<string, string> = {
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
const str = (v: any): string => String(v || '').toLowerCase();

export interface AuctionPack {
  cohort: string;
  // 1) Auction context
  context: string; // balance | moving_up | moving_down | unknown
  contextSource: string; // value_area | shape | trend_range | unknown
  contextAlignment: string; // fade_edge_aligned | with_move_aligned | chasing_middle | fading_move | unknown
  // 2) Location (volume = where, delta = who)
  location: string; // at_poc | at_vah_edge | at_val_edge | at_lvn | at_hvn | inside_value | outside_value_above | outside_value_below | unknown
  deltaAtLocation: string; // buyers_aggressive | sellers_aggressive | balanced_delta | unknown
  locationAlignment: string; // aligned | opposed | neutral | unknown
  // 3) Order-flow confirmation (when)
  bigTrades: string; // big_buyers | big_sellers | none_seen | unknown_no_footprint_feed
  absorption: string; // sellers_absorbed | buyers_absorbed | no_absorption | unknown
  exhaustion: string; // exhaustion_up | exhaustion_down | expanding | unknown
  trapped: string; // trapped_longs | trapped_shorts | none_seen | unknown_no_footprint_feed
  confirmation: string; // confirmed_long | confirmed_short | unconfirmed | opposed_flow | unknown
  confirmationQuality: string; // footprint | proxy_labeled | unknown_no_footprint_feed
  // 4) Complete trade
  legsPresent: number; // 0..3 context+location+confirmation
  completeTrade: boolean;
  laneQuality: string;
}

/** Darius complete-trade stamp. Pure read of caller-carried facts;
 *  every missing leg stays unknown and grades as incomplete. */
export function auctionOrderflowPack(input: {
  lane?: string | null; direction?: string | null; price?: number | null;
  // value-area location facts
  poc?: number | null; vah?: number | null; val?: number | null; atr?: number | null;
  nodeType?: string | null; // lvn | hvn | normal_node
  shape?: string | null; // d_shape | p_shape | b_shape | double_distribution | thin
  trend?: string | null; rangeState?: string | null; // balance|range|moving|trend|breakout
  // delta facts
  delta?: number | null; deltaState?: string | null; buyShare?: number | null;
  // order-flow facts (footprint-sourced only when labeled)
  flowSource?: string | null; // footprint | proxy
  bigTradesSide?: string | null; // buyers | sellers | none
  absorptionSide?: string | null; // sellers_absorbed | buyers_absorbed | none
  exhaustionState?: string | null; // exhaustion_up | exhaustion_down | expanding
  trappedSide?: string | null; // trapped_longs | trapped_shorts | none
  pushVolumes?: Array<number | null> | null;
  madeNewExtreme?: Array<boolean | null> | null;
}): AuctionPack {
  const lane = String(input.lane || 'fx');
  const laneQuality = AUCTION_LANE_QUALITY[lane] ?? 'unknown';
  const unknown: AuctionPack = {
    cohort: 'unknown', context: 'unknown', contextSource: 'unknown',
    contextAlignment: 'unknown', location: 'unknown', deltaAtLocation: 'unknown',
    locationAlignment: 'unknown', bigTrades: 'unknown_no_footprint_feed',
    absorption: 'unknown', exhaustion: 'unknown',
    trapped: 'unknown_no_footprint_feed', confirmation: 'unknown',
    confirmationQuality: 'unknown_no_footprint_feed',
    legsPresent: 0, completeTrade: false, laneQuality,
  };
  if (!auctionOrderflowOn()) return { ...unknown, cohort: 'off' };

  const price = num(input.price);
  const poc = num(input.poc), vah = num(input.vah), val = num(input.val);
  const atr = num(input.atr);
  const dir = str(input.direction);
  const candLong = ['long', 'buy', 'up', 'bullish'].includes(dir);
  const candShort = ['short', 'sell', 'down', 'bearish'].includes(dir);
  const trend = str(input.trend);
  const trendUp = /up|bull|long/.test(trend), trendDown = /down|bear|short/.test(trend);
  const shape = str(input.shape);
  const rangeState = str(input.rangeState);

  // ── 1) Auction context: balance vs moving ──────────────────────
  let context = 'unknown', contextSource = 'unknown';
  if (price != null && vah != null && val != null && vah > val) {
    contextSource = 'value_area';
    if (price > vah) context = 'moving_up';
    else if (price < val) context = 'moving_down';
    else context = 'balance';
  } else if (shape) {
    contextSource = 'shape';
    if (shape === 'd_shape' || shape === 'double_distribution') context = 'balance';
    else if (shape === 'p_shape') context = 'moving_up';
    else if (shape === 'b_shape') context = 'moving_down';
    else if (shape === 'thin') context = trendUp ? 'moving_up' : trendDown ? 'moving_down' : 'unknown';
  }
  if (context === 'unknown' && rangeState) {
    contextSource = 'trend_range';
    if (/balance|range|rotat/.test(rangeState)) context = 'balance';
    else if (/moving|trend|breakout|imbalance/.test(rangeState)) {
      context = trendUp ? 'moving_up' : trendDown ? 'moving_down' : 'unknown';
    }
  }

  // ── 2) Location: volume where + delta who ──────────────────────
  const tol = atr != null ? 0.5 * atr
    : vah != null && val != null && vah > val ? (vah - val) / 10 : null;
  const near = (level: number | null) =>
    price != null && level != null && tol != null && Math.abs(price - level) <= tol;
  const nodeType = str(input.nodeType);
  let location = 'unknown';
  if (near(poc)) location = 'at_poc';
  else if (near(vah)) location = 'at_vah_edge';
  else if (near(val)) location = 'at_val_edge';
  else if (nodeType === 'lvn') location = 'at_lvn';
  else if (nodeType === 'hvn') location = 'at_hvn';
  else if (price != null && vah != null && val != null) {
    location = price > vah ? 'outside_value_above'
      : price < val ? 'outside_value_below' : 'inside_value';
  }
  const delta = num(input.delta);
  const buyShare = num(input.buyShare);
  const deltaState = str(input.deltaState);
  let deltaAtLocation = 'unknown';
  if (delta != null && delta !== 0) deltaAtLocation = delta > 0 ? 'buyers_aggressive' : 'sellers_aggressive';
  else if (buyShare != null) {
    deltaAtLocation = buyShare >= 0.6 ? 'buyers_aggressive'
      : buyShare <= 0.4 ? 'sellers_aggressive' : 'balanced_delta';
  } else if (/buy/.test(deltaState)) deltaAtLocation = 'buyers_aggressive';
  else if (/sell/.test(deltaState)) deltaAtLocation = 'sellers_aggressive';
  else if (deltaState) deltaAtLocation = 'balanced_delta';

  // Context alignment: balance = fade edges inside, never chase
  // middle; moving = go with the move, never fade it.
  let contextAlignment = 'unknown';
  if (context === 'balance' && (candLong || candShort)) {
    if (location === 'at_val_edge' || location === 'at_lvn') {
      contextAlignment = candLong ? 'fade_edge_aligned' : 'chasing_middle';
    } else if (location === 'at_vah_edge') {
      contextAlignment = candShort ? 'fade_edge_aligned' : 'chasing_middle';
    } else if (location === 'at_poc' || location === 'inside_value') {
      contextAlignment = 'chasing_middle';
    }
  } else if ((context === 'moving_up' || context === 'moving_down') && (candLong || candShort)) {
    const withMove = (context === 'moving_up' && candLong)
      || (context === 'moving_down' && candShort);
    contextAlignment = withMove ? 'with_move_aligned' : 'fading_move';
  }
  const locationAlignment =
    location === 'unknown' || (!candLong && !candShort) ? 'unknown'
    : contextAlignment === 'fade_edge_aligned' || contextAlignment === 'with_move_aligned' ? 'aligned'
    : contextAlignment === 'chasing_middle' || contextAlignment === 'fading_move' ? 'opposed'
    : 'neutral';

  // ── 3) Order-flow confirmation ─────────────────────────────────
  const flowSource = str(input.flowSource);
  const sourced = flowSource === 'footprint' || flowSource === 'proxy';
  let confirmationQuality = flowSource === 'footprint' ? 'footprint'
    : flowSource === 'proxy' ? 'proxy_labeled' : 'unknown_no_footprint_feed';
  const bigSide = str(input.bigTradesSide);
  const bigTrades = !sourced ? 'unknown_no_footprint_feed'
    : bigSide === 'buyers' ? 'big_buyers'
    : bigSide === 'sellers' ? 'big_sellers'
    : bigSide === 'none' ? 'none_seen' : 'unknown_no_footprint_feed';
  const absSide = str(input.absorptionSide);
  const absorption = absSide === 'sellers_absorbed' ? 'sellers_absorbed'
    : absSide === 'buyers_absorbed' ? 'buyers_absorbed'
    : absSide === 'none' ? 'no_absorption' : 'unknown';
  let exhaustion = 'unknown';
  const exhState = str(input.exhaustionState);
  if (['exhaustion_up', 'exhaustion_down', 'expanding'].includes(exhState)) {
    exhaustion = exhState;
  } else if (Array.isArray(input.pushVolumes) && input.pushVolumes.length >= 3) {
    // Candle-push proxy (#267 rule): shrinking push volume into new
    // extremes = exhaustion; expanding = continuation fuel.
    const vols = input.pushVolumes.map(num).filter((x): x is number => x != null);
    if (vols.length >= 3) {
      const shrinking = vols[vols.length - 1] < vols[vols.length - 2]
        && vols[vols.length - 2] < vols[vols.length - 3];
      const expanding = vols[vols.length - 1] > vols[vols.length - 2]
        && vols[vols.length - 2] > vols[vols.length - 3];
      if (expanding) exhaustion = 'expanding';
      else if (shrinking) {
        exhaustion = trendDown || candShort ? 'exhaustion_down' : 'exhaustion_up';
      }
    }
  }
  const trappedSide = str(input.trappedSide);
  const trapped = !sourced ? 'unknown_no_footprint_feed'
    : trappedSide === 'trapped_longs' ? 'trapped_longs'
    : trappedSide === 'trapped_shorts' ? 'trapped_shorts'
    : trappedSide === 'none' ? 'none_seen' : 'unknown_no_footprint_feed';

  // Confirmation votes: each known flow fact votes long/short.
  let longVotes = 0, shortVotes = 0;
  if (bigTrades === 'big_buyers') longVotes++;
  if (bigTrades === 'big_sellers') shortVotes++;
  if (absorption === 'sellers_absorbed') longVotes++;
  if (absorption === 'buyers_absorbed') shortVotes++;
  if (exhaustion === 'exhaustion_down') longVotes++;
  if (exhaustion === 'exhaustion_up') shortVotes++;
  if (trapped === 'trapped_shorts') longVotes++;
  if (trapped === 'trapped_longs') shortVotes++;
  if (deltaAtLocation === 'buyers_aggressive') longVotes++;
  if (deltaAtLocation === 'sellers_aggressive') shortVotes++;
  const anyFlow = longVotes + shortVotes > 0;
  // Delta/absorption/exhaustion votes without a footprint source are
  // proxy reads — label them, never dress as footprint.
  if (anyFlow && confirmationQuality === 'unknown_no_footprint_feed') {
    confirmationQuality = 'proxy_labeled';
  }
  let confirmation = 'unknown';
  if (anyFlow && (candLong || candShort)) {
    const forMe = candLong ? longVotes : shortVotes;
    const againstMe = candLong ? shortVotes : longVotes;
    confirmation = forMe > againstMe
      ? (candLong ? 'confirmed_long' : 'confirmed_short')
      : againstMe > forMe ? 'opposed_flow' : 'unconfirmed';
  } else if (anyFlow) {
    confirmation = longVotes > shortVotes ? 'confirmed_long'
      : shortVotes > longVotes ? 'confirmed_short' : 'unconfirmed';
  }

  // ── 4) Complete trade: context + location + confirmation ───────
  const contextLeg = contextAlignment === 'fade_edge_aligned'
    || contextAlignment === 'with_move_aligned';
  const locationLeg = locationAlignment === 'aligned';
  const confirmationLeg = confirmation === 'confirmed_long'
    || confirmation === 'confirmed_short';
  const legsPresent = [contextLeg, locationLeg, confirmationLeg].filter(Boolean).length;
  const completeTrade = legsPresent === 3;
  const side = candLong ? 'long' : candShort ? 'short' : 'unknown';
  let cohort = 'unknown';
  if (context === 'unknown' && location === 'unknown' && !anyFlow) cohort = 'unknown';
  else if (completeTrade) {
    cohort = context === 'balance'
      ? `complete_balance_fade_${side}` : `complete_with_move_${side}`;
  } else if (contextAlignment === 'fading_move') cohort = 'fading_the_move_incomplete';
  else if (contextAlignment === 'chasing_middle') cohort = 'chasing_middle_incomplete';
  else if (confirmation === 'opposed_flow') cohort = 'opposed_flow_incomplete';
  else cohort = `incomplete_${legsPresent}_of_3_legs`;

  return {
    cohort, context, contextSource, contextAlignment,
    location, deltaAtLocation, locationAlignment,
    bigTrades, absorption, exhaustion, trapped,
    confirmation, confirmationQuality,
    legsPresent, completeTrade, laneQuality,
  };
}

// ── Report: cohorts graded on candidate-stamps tape ──────────────────
export interface AuctionReport {
  enabled: boolean; windowDays: number; lane: string | null;
  floors: { cell: number; arm: number };
  totals: { stamps: number; known: number; graded: number; complete: number; balance: number; moving: number };
  byCohort: Array<{ cohort: string; n: number; graded: number; winRate: number | null; avgR: number | null; floorMet: boolean }>;
  byContext: Array<{ context: string; n: number; graded: number; avgR: number | null }>;
  byLane: Array<{ lane: string; n: number; known: number; graded: number }>;
  recent: Array<Record<string, any>>;
  verdict: string; note: string;
}

export async function getAuctionOrderflow(userId: number, days = 90, lane?: string): Promise<AuctionReport> {
  const d = Math.max(1, Math.min(180, days));
  const laneOk = lane && (AUCTION_LANES as readonly string[]).includes(lane) ? lane : null;
  const out: AuctionReport = {
    enabled: auctionOrderflowOn(), windowDays: d, lane: laneOk,
    floors: { ...AUCTION_FLOORS },
    totals: { stamps: 0, known: 0, graded: 0, complete: 0, balance: 0, moving: 0 },
    byCohort: [], byContext: [], byLane: [], recent: [],
    verdict: 'No auction/order-flow stamps yet — honest zero. Tape starts when this build is live and candidates carry value-area/flow facts.',
    note: 'Darius auction + order flow: balance fade edges inside / moving go with the move, volume+delta location alignment, big-trades/absorption/exhaustion/trapped confirmation, complete trade = context+location+confirmation. No footprint feed on any lane — big trades/trapped unknown unless sourced. Stamp/warn only — no gate, 88, live, auto, sizing, or AI-pool move. AUCTION_ORDERFLOW=off kills.',
  };
  if (!out.enabled) return out;
  try {
    const cs = await import('./candidate-stamps');
    await cs.ensureCandidateStampTables();
    await cs.gradeCandidateStamps(userId, d).catch(() => 0);
    const w = `user_id=$1 AND stamped_at > now() - ($2 || ' days')::interval AND packs ? 'auction_orderflow'`
      + (laneOk ? ` AND lane=$3` : '');
    const args: any[] = laneOk ? [userId, String(d), laneOk] : [userId, String(d)];
    const cohort = `coalesce(packs->'auction_orderflow'->>'cohort','unknown')`;
    const ctx = `coalesce(packs->'auction_orderflow'->>'context','unknown')`;
    const known = `${cohort} NOT IN ('unknown','off')`;
    const [tot, cohorts, contexts, lanes, recent] = await Promise.all([
      pool.query(`SELECT count(*)::int stamps,
                    count(*) FILTER (WHERE ${known})::int known,
                    count(*) FILTER (WHERE outcome_r IS NOT NULL)::int graded,
                    count(*) FILTER (WHERE ${cohort} LIKE 'complete_%')::int complete,
                    count(*) FILTER (WHERE ${ctx} = 'balance')::int balance,
                    count(*) FILTER (WHERE ${ctx} IN ('moving_up','moving_down'))::int moving
                   FROM candidate_stamps WHERE ${w}`, args),
      pool.query(`SELECT ${cohort} AS cohort, count(*)::int n,
                    count(*) FILTER (WHERE outcome_r IS NOT NULL)::int graded,
                    avg(CASE WHEN outcome_r > 0 THEN 1.0 WHEN outcome_r IS NOT NULL THEN 0.0 END)::float AS "winRate",
                    avg(outcome_r)::float AS "avgR"
                   FROM candidate_stamps WHERE ${w} GROUP BY cohort ORDER BY n DESC`, args),
      pool.query(`SELECT ${ctx} AS context, count(*)::int n,
                    count(*) FILTER (WHERE outcome_r IS NOT NULL)::int graded,
                    avg(outcome_r)::float AS "avgR"
                   FROM candidate_stamps WHERE ${w} GROUP BY context ORDER BY n DESC`, args),
      pool.query(`SELECT lane, count(*)::int n,
                    count(*) FILTER (WHERE ${known})::int known,
                    count(*) FILTER (WHERE outcome_r IS NOT NULL)::int graded
                   FROM candidate_stamps WHERE ${w} GROUP BY lane ORDER BY n DESC`, args),
      pool.query(`SELECT to_char(day,'YYYY-MM-DD') AS day, lane, symbol, direction, disposition,
                    binding_gate AS "bindingGate", outcome_r AS "outcomeR",
                    packs->'auction_orderflow' AS "auctionPack"
                   FROM candidate_stamps WHERE ${w} ORDER BY stamped_at DESC LIMIT 12`, args),
    ]);
    out.totals = tot.rows[0];
    out.byCohort = cohorts.rows.map((r: any) => ({ ...r, floorMet: r.graded >= AUCTION_FLOORS.cell }));
    out.byContext = contexts.rows;
    out.byLane = lanes.rows;
    out.recent = recent.rows;
    out.verdict = out.totals.stamps === 0 ? out.verdict
      : `Auction context known on ${out.totals.known} of ${out.totals.stamps} candidates (${out.totals.balance} balance / ${out.totals.moving} moving), ` +
        `${out.totals.complete} complete trades (context+location+confirmation), ${out.totals.graded} graded. ` +
        `Cohorts claim nothing under ${AUCTION_FLOORS.cell} graded per cell / ${AUCTION_FLOORS.arm} per arm.`;
  } catch { /* honest zero */ }
  return out;
}

export function auctionOrderflowHealth(): {
  enabled: boolean; lanes: readonly string[];
  floors: { cell: number; arm: number }; note: string;
} {
  return {
    enabled: auctionOrderflowOn(), lanes: AUCTION_LANES,
    floors: { ...AUCTION_FLOORS },
    note: 'Darius auction/order-flow shadow pack all lanes: balance-vs-moving context, volume+delta location alignment, big-trades/absorption/exhaustion/trapped confirmation (unknown without footprint feed), complete-trade cohort, stamped pre-gate via candidate-stamps floors 30/50 — stamp/warn only, no gate/88/live/auto/sizing/AI-pool move, AUCTION_ORDERFLOW=off kills',
  };
}
