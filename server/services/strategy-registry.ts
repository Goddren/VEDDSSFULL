// ── Canonical strategy registry (all-engines strategies build) ─────────────
// Chris's order: ALL strategies on ALL engines — FX, Kalshi event, Kalshi
// perp, Polymarket, Sol, crypto. This file is the single source of truth for
// WHAT the canonical set is and WHERE each strategy already ran before this
// build (audited Dec 14, 2026 against main #190 / 13072a78):
//
//   FX (live-trading-engine ALL_STRATEGY_KEYS + fx-models named signals):
//     the 19 engine keys, plus orb (orb_breakout mode / ORB lane),
//     breakout (breakout-monitor + ict_bos alias), volume_profile and
//     markov (fx-models named signals), structure (ict_bos structure),
//     ensemble (multi-model ensemble routing).
//   Kalshi event (kalshi-strategies KalshiStrategy): momentum,
//     volume_profile, markov, order_flow, ensemble, orb.
//   Polymarket US (polymarket-us-engine STRATEGY_LABELS, same signal
//     library): momentum, volume_profile, markov, order_flow, ensemble.
//   Kalshi perp (kalshi-stock-shadow): crypto ports (breakout,
//     trend_following, structure, divergence, order_flow, volume_profile),
//     options ports (opt_orb/opt_volume_profile/opt_breakout/opt_momentum/
//     opt_order_flow), FX mechanical ports (fx_scalping/fx_momentum/
//     fx_aggressive/fx_sniper/fx_prop_firm_sniper), orb, funding_fade.
//   Crypto (cryptocom-scanner STRATEGY_RUNNERS + crypto-ports shadow
//     ports): trend_following, momentum, order_flow, volume_profile,
//     breakout, structure, divergence, sniper, session_breakout.
//   Sol (sol-engine SOL_STRATEGIES, alias-mapped): momentum_surfer→
//     momentum, breakout_hunter→breakout, dip_sniper→sniper,
//     order_flow_scalper→order_flow+scalping, trend_rider→
//     trend_following, liquidity_sweep→ict_liquidity_sweep. (Sol's
//     meme_velocity/pump_scalp_60/whale_follower/volume_explosion/
//     smart_money_flow are venue-native token-flow plays, not part of the
//     portable canonical set; they keep running as-is.)
//
// Everything NOT in a venue's existing list is implemented by
// all-engine-strategies.ts as a NEW SHADOW-FIRST deterministic runner on
// that venue. Existing runners are never duplicated: the all-engine runner
// only evaluates strategies the registry marks missing for that engine.
//
// Venue adaptation (honest labeling, no fake equivalence):
//   • Price-series venues (FX / Kalshi perp / Sol / crypto) run the signal
//     math on OHLCV candles of the traded instrument. Sol has no candle
//     feed per token, so its series is built from successive scan prices
//     (labeled scan_price_series wherever it is stamped).
//   • Event venues (Kalshi event / Polymarket) run the same math on the
//     CONTRACT's own traded-price (probability) series — range break of
//     the contract price, volume profile of traded contract price,
//     momentum of probability, sniper = late + high confluence. Contract
//     series are stitched across successive contracts of the same series
//     (nearest-to-money bracket) because one hourly contract only lives
//     ~12 five-minute snapshots; until 30 contract snapshots exist the
//     runner falls back to the underlying price series and stamps
//     series_kind='underlying_proxy' so the record never pretends the two
//     are the same thing.

export type EngineId = 'fx' | 'kalshi_event' | 'kalshi_perp' | 'polymarket' | 'sol' | 'crypto';

export const ENGINE_IDS: EngineId[] = ['fx', 'kalshi_event', 'kalshi_perp', 'polymarket', 'sol', 'crypto'];

export const ENGINE_LABELS: Record<EngineId, string> = {
  fx: 'FX',
  kalshi_event: 'Kalshi event',
  kalshi_perp: 'Kalshi perp',
  polymarket: 'Polymarket',
  sol: 'Sol',
  crypto: 'Crypto',
};

/** Event venues trade a probability; price venues trade an instrument. */
export const EVENT_ENGINES: ReadonlySet<EngineId> = new Set<EngineId>(['kalshi_event', 'polymarket']);

export interface StrategyMeta {
  id: string;
  label: string;
  family: 'momentum' | 'fade' | 'structure' | 'composite' | 'event';
  /** What the signal reads on a price-series venue. */
  priceAdaptation: string;
  /** What the same name honestly means on an event (probability) venue. */
  eventAdaptation: string;
  /** Engines where a runner for this strategy already existed pre-build. */
  existingIn: EngineId[];
  /** Legacy / venue-prefixed names that mean this canonical strategy. */
  aliases: string[];
}

const S = (
  id: string, label: string, family: StrategyMeta['family'],
  priceAdaptation: string, eventAdaptation: string,
  existingIn: EngineId[], aliases: string[] = [],
): StrategyMeta => ({ id, label, family, priceAdaptation, eventAdaptation, existingIn, aliases });

export const STRATEGY_REGISTRY: StrategyMeta[] = [
  S('momentum', 'Momentum', 'momentum',
    'EMA9/21 alignment + rate-of-change on OHLCV',
    'Probability momentum: EMA/ROC of the contract price series',
    ['fx', 'kalshi_event', 'kalshi_perp', 'polymarket', 'sol', 'crypto'],
    ['fx_momentum', 'opt_momentum', 'momentum_surfer']),
  S('trend_following', 'Trend Following', 'momentum',
    'Slow EMA21/50 trend + slope persistence',
    'Slow probability trend (EMA21/50 of contract price)',
    ['kalshi_perp', 'sol', 'crypto'], ['trend_rider', 'trend']),
  S('breakout', 'Breakout', 'momentum',
    'Close through prior 20-bar range with volume/body confirmation',
    'Contract price breaks its prior traded range (probability range break)',
    ['fx', 'kalshi_perp', 'sol', 'crypto'], ['opt_breakout', 'breakout_hunter']),
  S('orb', 'ORB (Opening Range Breakout)', 'momentum',
    'Break of the session opening range (first bars of the UTC day)',
    'Break of the contract\'s opening traded range for the session',
    ['fx', 'kalshi_event', 'kalshi_perp'], ['orb_breakout', 'opt_orb', 'opening_range']),
  S('session_breakout', 'Session Breakout', 'momentum',
    'Prior-session range break at a session open (07/13/14 UTC)',
    'Contract range break into a new session window',
    ['fx', 'crypto']),
  S('asia_range_breakout', 'Asia Range Breakout', 'momentum',
    'Break of the 00–07 UTC Asia range after 07 UTC',
    'Break of the contract\'s Asia-hours probability range',
    ['fx']),
  S('volume_profile', 'Volume Profile', 'structure',
    'POC / VAH / VAL from traded volume; value-area break or VAL/VAH rejection',
    'Volume profile of traded contract price (POC/VAH/VAL in cents)',
    ['fx', 'kalshi_event', 'kalshi_perp', 'polymarket', 'crypto'],
    ['opt_volume_profile', 'vp']),
  S('order_flow', 'Order Flow', 'momentum',
    'CVD proxy (signed volume) + VWAP side agreement',
    'Signed contract-volume flow + probability VWAP side',
    ['fx', 'kalshi_event', 'kalshi_perp', 'polymarket', 'sol', 'crypto'],
    ['opt_order_flow', 'order_flow_scalper']),
  S('divergence', 'RSI Divergence', 'fade',
    'Price swing extreme not confirmed by RSI swing',
    'Contract price extreme not confirmed by probability RSI',
    ['kalshi_perp', 'crypto']),
  S('structure', 'Market Structure (BOS)', 'structure',
    'Close breaks the last swing high/low (break of structure)',
    'Contract price breaks its last probability swing',
    ['fx', 'kalshi_perp', 'crypto'], ['bos', 'choch']),
  S('sniper', 'Sniper', 'composite',
    'High-confluence stack (trend+RSI+MACD+structure+volume+VWAP ≥4 legs)',
    'Late-window high-confluence probability entry (same stack on contract series)',
    ['fx', 'kalshi_perp', 'sol', 'crypto'], ['fx_sniper', 'dip_sniper']),
  S('prop_firm_sniper', 'Prop Firm Sniper', 'composite',
    'Sniper stack ≥5 legs, sane ATR band, not extended from EMA21',
    'Strictest late confluence on the contract series, probability not extended',
    ['fx', 'kalshi_perp'], ['fx_prop_firm_sniper']),
  S('scalping', 'Scalping', 'momentum',
    'EMA5/13 cross with RSI momentum (fast bars)',
    'Fast EMA cross on the contract snapshot series',
    ['fx', 'kalshi_perp', 'sol'], ['fx_scalping']),
  S('aggressive', 'Aggressive Compound', 'composite',
    'Momentum AND range breakout firing together',
    'Probability momentum + probability range break together',
    ['fx', 'kalshi_perp'], ['fx_aggressive']),
  S('compound', 'Compound (trend pullback)', 'composite',
    'Established trend, pullback to EMA21, bounce candle resumes',
    'Probability trend pullback to its EMA21 and resume',
    ['fx']),
  S('chart_pattern', 'Chart Pattern', 'structure',
    'Double bottom/top neckline break',
    'Double bottom/top in traded contract price, neckline break',
    ['fx']),
  S('ict_order_blocks', 'ICT Order Blocks', 'structure',
    'Retest of the last opposing candle before displacement, rejection',
    'Retest of the contract-price order block before a probability displacement',
    ['fx']),
  S('ict_fvg', 'ICT Fair Value Gap', 'structure',
    'Retrace into an unfilled fair-value gap, close back through mid-gap',
    'Retrace into a probability fair-value gap on the contract series',
    ['fx']),
  S('ict_liquidity_sweep', 'ICT Liquidity Sweep', 'fade',
    'Wick sweeps a prior swing, close back inside — fade the sweep',
    'Contract price wicks through a prior probability swing and closes back',
    ['fx', 'sol'], ['liquidity_sweep']),
  S('ict_bos', 'ICT Break of Structure', 'structure',
    'Displacement-bodied close through a swing (BOS/CHOCH)',
    'Displacement move in contract price through a probability swing',
    ['fx']),
  S('ict_ote', 'ICT Optimal Trade Entry', 'structure',
    '62–79% fib retrace of an impulse leg + rejection candle',
    '62–79% retrace of a probability impulse leg + rejection',
    ['fx']),
  S('smc_demand_supply', 'SMC Demand/Supply', 'structure',
    'Return to a base zone price displaced from, rejection at the zone',
    'Return to a contract-price base zone, rejection',
    ['fx']),
  S('vwap_mean_reversion', 'VWAP Mean Reversion', 'fade',
    'Stretch ≥1.5 ATR from VWAP with RSI extreme — fade to VWAP',
    'Contract price stretched from probability VWAP with RSI extreme — fade',
    ['fx']),
  S('news_fade', 'News Fade', 'fade',
    'Spike candle (≥3 ATR range / news move context) closing back — fade it',
    'Probability spike closing back toward pre-spike — fade the overreaction',
    ['fx']),
  S('sunday_gap', 'Sunday Gap Fill', 'fade',
    'Open gap ≥1.5 ATR, trade toward the fill',
    'Contract price gaps between sessions, trade toward the fill (rare on 24/7 books — fires only on a real gap)',
    ['fx']),
  S('funding_fade', 'Funding Fade', 'fade',
    'Funding-rate extreme (context) — fade the crowded side; dormant without a funding feed',
    'No funding on event contracts — dormant unless a funding context is supplied (never faked)',
    ['kalshi_perp']),
  S('markov', 'Markov Regime', 'composite',
    'Candle-state transition matrix; fire when P(next up|state) is lopsided',
    'Contract-price state transitions; lopsided next-step probability',
    ['fx', 'kalshi_event', 'polymarket']),
  S('ensemble', 'Ensemble', 'composite',
    '≥4 core signals (momentum/breakout/trend/order-flow/structure/VP) agree',
    '≥4 core probability signals agree on the contract series',
    ['fx', 'kalshi_event', 'polymarket'], ['composite_autonomous', 'composite']),
];

export const STRATEGY_IDS: string[] = STRATEGY_REGISTRY.map((s) => s.id);

const BY_ID = new Map(STRATEGY_REGISTRY.map((s) => [s.id, s]));
const ALIAS_TO_ID = new Map<string, string>();
for (const s of STRATEGY_REGISTRY) for (const a of s.aliases) ALIAS_TO_ID.set(a, s.id);

/** Canonical id for a raw/legacy strategy name, or null when unknown. */
export function canonicalStrategyId(raw: string | null | undefined): string | null {
  const key = String(raw ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (!key) return null;
  if (BY_ID.has(key)) return key;
  return ALIAS_TO_ID.get(key) ?? null;
}

export function strategyMeta(id: string): StrategyMeta | null {
  return BY_ID.get(id) ?? null;
}

export function isExistingOn(engine: EngineId, strategyId: string): boolean {
  return BY_ID.get(strategyId)?.existingIn.includes(engine) ?? false;
}

/** Strategies this build adds (shadow-first) to an engine. */
export function missingStrategiesFor(engine: EngineId): string[] {
  return STRATEGY_REGISTRY.filter((s) => !s.existingIn.includes(engine)).map((s) => s.id);
}

export interface RegistryCell {
  engine: EngineId;
  strategy: string;
  status: 'existing' | 'new_shadow';
  adaptation: string;
}

/** Full strategy × engine matrix (registry completeness is check-pinned). */
export function registryMatrix(): RegistryCell[] {
  const cells: RegistryCell[] = [];
  for (const s of STRATEGY_REGISTRY) {
    for (const engine of ENGINE_IDS) {
      cells.push({
        engine,
        strategy: s.id,
        status: s.existingIn.includes(engine) ? 'existing' : 'new_shadow',
        adaptation: EVENT_ENGINES.has(engine) ? s.eventAdaptation : s.priceAdaptation,
      });
    }
  }
  return cells;
}
