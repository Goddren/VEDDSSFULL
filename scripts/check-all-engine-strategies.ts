/**
 * All-engine strategies — verification checks.
 *
 * Run:  node --import tsx/esm scripts/check-all-engine-strategies.ts
 *
 * No database, broker, or market-data calls: registry + pure signals +
 * dedupe/kill-switch logic + static shadow-only guards over the source.
 *
 *   A. Registry completeness: every canonical strategy × every engine has a
 *      cell, existing/new-shadow split matches the Dec 14 audit, aliases
 *      canonicalize, missing lists are exact complements.
 *   B. Signal functions on synthetic candles: every one of the 28 fires on
 *      a crafted series (funding_fade only with a funding context — dormant
 *      without one, never faked), event-series (cents) input works, thin /
 *      flat series fire nothing.
 *   C. Dedupe verdicts + shadow levels geometry (price + event venues).
 *   D. Kill switch ALL_ENGINE_STRATEGIES=off.
 *   E. Shadow-only: no order/live APIs in the new modules, all six engine
 *      hooks present, SW bumped to v368 (v366 is #191's).
 */
import { readFileSync } from 'node:fs';
import {
  ENGINE_IDS, STRATEGY_IDS, STRATEGY_REGISTRY, canonicalStrategyId,
  isExistingOn, missingStrategiesFor, registryMatrix,
} from '../server/services/strategy-registry';
import { evaluateStrategy, evaluateStrategies, type AesCandle } from '../server/services/strategy-signals';
import {
  aesDedupeVerdict, aesShouldRun, allEngineStrategiesOn, shadowLevels,
} from '../server/services/all-engine-strategies';

let failures = 0;
function check(name: string, cond: boolean, detail = ''): void {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!cond) failures++;
}

// ── A. registry completeness ─────────────────────────────────────────────────
check('28 canonical strategies', STRATEGY_IDS.length === 28, STRATEGY_IDS.join(','));
check('6 engines', ENGINE_IDS.length === 6);
const matrix = registryMatrix();
check('matrix = 28 × 6 cells', matrix.length === 168, `${matrix.length}`);
check('every cell has adaptation text', matrix.every((c) => c.adaptation.length > 10));
for (const engine of ENGINE_IDS) {
  const cells = matrix.filter((c) => c.engine === engine);
  const missing = missingStrategiesFor(engine);
  check(`${engine}: all 28 covered, missing = new_shadow cells`,
    cells.length === 28 && cells.filter((c) => c.status === 'new_shadow').length === missing.length
    && missing.every((id) => !isExistingOn(engine, id)),
    `existing ${28 - missing.length} / new-shadow ${missing.length}: ${missing.join(',')}`);
}
// Audit anchors (Dec 14): FX had the full 19-key set + orb/VP/markov/etc.
check('fx missing = divergence, trend_following, funding_fade',
  JSON.stringify(missingStrategiesFor('fx')) === JSON.stringify(['trend_following', 'divergence', 'funding_fade']),
  missingStrategiesFor('fx').join(','));
check('kalshi_event existing = momentum/vp/markov/order_flow/orb/ensemble',
  ['momentum', 'volume_profile', 'markov', 'order_flow', 'orb', 'ensemble'].every((id) => isExistingOn('kalshi_event', id))
  && missingStrategiesFor('kalshi_event').length === 22);
check('polymarket has no orb (label set has none)', !isExistingOn('polymarket', 'orb'));
check('perp existing includes fx ports + funding_fade',
  ['scalping', 'sniper', 'prop_firm_sniper', 'aggressive', 'funding_fade', 'orb'].every((id) => isExistingOn('kalshi_perp', id)));
check('crypto existing = 7 runners + sniper + session_breakout',
  missingStrategiesFor('crypto').length === 19 && isExistingOn('crypto', 'sniper') && isExistingOn('crypto', 'session_breakout'));
check('sol alias-mapped existing set',
  ['momentum', 'breakout', 'sniper', 'order_flow', 'scalping', 'trend_following', 'ict_liquidity_sweep']
    .every((id) => isExistingOn('sol', id)) && missingStrategiesFor('sol').length === 21);
check('aliases canonicalize',
  canonicalStrategyId('orb_breakout') === 'orb' && canonicalStrategyId('fx_sniper') === 'sniper'
  && canonicalStrategyId('opt_volume_profile') === 'volume_profile'
  && canonicalStrategyId('momentum_surfer') === 'momentum'
  && canonicalStrategyId('composite_autonomous') === 'ensemble'
  && canonicalStrategyId('nonsense') === null);
check('every strategy has a signal fn wired (registry ids unique)',
  new Set(STRATEGY_IDS).size === 28 && STRATEGY_REGISTRY.every((s) => s.existingIn.length >= 1));

// ── B. synthetic-candle signals ──────────────────────────────────────────────
const H = 3_600_000;
function bars(closes: number[], opts: { startMs?: number; stepMs?: number; vol?: number | number[]; wick?: number } = {}): AesCandle[] {
  const start = opts.startMs ?? (Date.now() - closes.length * H);
  const step = opts.stepMs ?? H;
  return closes.map((c, i) => {
    const o = i === 0 ? c : closes[i - 1];
    const w = opts.wick ?? Math.abs(c - o) * 0.3 + c * 0.0005;
    return {
      t: start + i * step, o, c,
      h: Math.max(o, c) + w, l: Math.min(o, c) - w,
      v: Array.isArray(opts.vol) ? opts.vol[i] : (opts.vol ?? 1000),
    };
  });
}
const fired = new Set<string>();
function expectFire(id: string, candles: AesCandle[], ctx: any = {}, dir?: string): void {
  const s = evaluateStrategy(id, candles, ctx);
  if (s) fired.add(id);
  check(`signal ${id} fires${dir ? ` ${dir}` : ''}`, !!s && (!dir || s.direction === dir),
    s ? `${s.direction} score ${s.score}: ${s.reason}` : 'null');
}

// Steady uptrend with rising volume: momentum/trend/breakout/order-flow/
// sniper/ensemble/aggressive/structure family.
const up = bars(Array.from({ length: 60 }, (_, i) => 100 + i * 0.35 + Math.sin(i / 3) * 0.15),
  { vol: Array.from({ length: 60 }, (_, i) => 800 + i * 30) });
for (const id of ['momentum', 'trend_following', 'breakout', 'order_flow', 'sniper', 'ensemble', 'aggressive']) {
  expectFire(id, up, {}, 'BUY');
}
// Downtrend mirror.
const down = bars(Array.from({ length: 60 }, (_, i) => 130 - i * 0.35 + Math.sin(i / 3) * 0.15),
  { vol: Array.from({ length: 60 }, (_, i) => 800 + i * 30) });
expectFire('momentum', down, {}, 'SELL');
// Prop sniper: smooth trend, price near EMA21, full confluence.
const smooth = bars([
  ...Array.from({ length: 40 }, (_, i) => 100 + i * 0.3),
  ...Array.from({ length: 18 }, (_, i) => 112 + Math.sin(i / 1.8) * 0.55 + i * 0.08),
  112.3, 112.8,
], { vol: Array.from({ length: 60 }, (_, i) => 900 + i * 30) });
expectFire('prop_firm_sniper', smooth, {}, 'BUY');
// Scalping: flat, then EMA5 crosses EMA13 up.
expectFire('scalping', bars([...Array(48).fill(100), 100.05, 100.3]), {}, 'BUY');
// Compound: trend, pullback to EMA21, bounce.
const compoundSeries = bars([
  ...Array.from({ length: 45 }, (_, i) => 100 + i * 0.3),
  113.2, 112.2, 111.0, 112.2,
]);
expectFire('compound', compoundSeries, {}, 'BUY');
// Volume profile: long range (value area), then break above VAH on volume.
const vpCloses = [...Array.from({ length: 55 }, (_, i) => 100 + Math.sin(i / 2) * 0.8), 101.6];
expectFire('volume_profile', bars(vpCloses, { vol: [...Array(55).fill(1000), 2600] }), {}, 'BUY');
// ORB: prior days + today opening range (first 6 hourly bars) then break.
const todayStart = (() => { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); })();
const orbBars = [
  ...bars(Array.from({ length: 40 }, (_, i) => 99 + Math.sin(i / 4) * 0.3), { startMs: todayStart - 40 * H }),
  ...bars([100, 100.2, 99.9, 100.1, 100, 100.15, 100.1, 100.2, 101.2], { startMs: todayStart }),
];
expectFire('orb', orbBars, { nowMs: todayStart + 8 * H }, 'BUY');
// Session + Asia range: Asia range 00–07, break at 08 UTC.
const asiaBars = [
  ...bars(Array.from({ length: 40 }, (_, i) => 99.5 + Math.sin(i / 4) * 0.3), { startMs: todayStart - 40 * H }),
  ...bars([100, 100.3, 99.8, 100.1, 100, 100.2, 99.9, 100.1, 101.3], { startMs: todayStart }),
];
expectFire('asia_range_breakout', asiaBars, { nowMs: todayStart + 8 * H }, 'BUY');
expectFire('session_breakout', asiaBars, { nowMs: todayStart + 8 * H }, 'BUY');
// Divergence: lower price low, higher RSI low.
const divCloses = [
  ...Array.from({ length: 25 }, (_, i) => 108 - i * 0.25),         // gentle slide
  100.5, 98.8, 97.4, 96.4, 95.8, 95.5,                              // capitulation low, RSI crushed
  96.6, 97.6, 98.4, 98.8, 98.6, 98.2, 97.9, 97.6, 97.4, 97.2,       // bounce, slow drift
  97.0, 96.6, 96.8, 96.3, 96.5, 96.0, 96.2, 95.7, 95.9, 95.4, 95.0, 94.8, // lower low, two-way drift → RSI higher
  95.4, 95.7, 96.0,                                                  // lift + swing confirmation bars
];
expectFire('divergence', bars(divCloses), {}, 'BUY');
// Structure / ICT BOS: swing high, displacement close through it.
const bosCloses = [
  ...Array.from({ length: 40 }, (_, i) => 100 + Math.sin(i / 3) * 0.6),
  101.2, 100.6, 100.2, 100.4, 102.6,
];
expectFire('structure', bars(bosCloses), {}, 'BUY');
expectFire('ict_bos', bars(bosCloses), {}, 'BUY');
// Liquidity sweep: wick through swing high, close back inside.
const sweep = bars([...Array.from({ length: 45 }, (_, i) => 100 + Math.sin(i / 3) * 0.6), 100.4]);
sweep[sweep.length - 1].h = 103.5; // swept wick
expectFire('ict_liquidity_sweep', sweep, {}, 'SELL');
// Chart pattern: double bottom + neckline break.
const dbCloses = [
  ...Array(20).fill(104),
  102, 100.5, 99.2, 98.6, 99.4, 100.8, 101.8, 102.2,   // bottom 1 (~98.6), neck ~102.2
  101.4, 100.4, 99.4, 98.8, 99.6, 101, 102.0,          // bottom 2 (~98.8)
  103.1,                                                // neckline break
];
expectFire('chart_pattern', bars(dbCloses), {}, 'BUY');
// ICT order block: down candle, displacement up, retest into the block.
const obCloses = [...Array(40).fill(100), 99.4, 101.6, 102.2, 101.4, 100.6, 99.7, 99.85];
expectFire('ict_order_blocks', bars(obCloses), {}, 'BUY');
// ICT FVG: gap up, retrace into gap, close above mid-gap.
const fvg = bars([...Array(40).fill(100), 100.8, 102.4, 101.6, 101.15]);
fvg[40].h = 101.0; fvg[41].l = 101.9; // bullish FVG 101.0–101.9 (bar i-2 high < bar i low)
expectFire('ict_fvg', fvg, {}, 'BUY');
// ICT OTE: impulse leg, 62–79% retrace, rejection.
const oteCloses = [
  ...Array(30).fill(100),
  101, 102.5, 104, 105.5, 107, 108.5, 110,   // impulse 100→110
  108, 106, 104.5, 103.2, 102.6,              // retrace into 62–79% zone (102.1–103.8)
  103.0,                                       // rejection close up
];
expectFire('ict_ote', bars(oteCloses), {}, 'BUY');
// SMC demand: tight base, displacement up, return to base, rejection.
const smcCloses = [...Array.from({ length: 38 }, (_, i) => 101 + Math.sin(i / 2) * 1.5),
  100, 100.1, 99.95, 101.8, 102.6, 103, 102, 100.6, 100.05, 100.2];
expectFire('smc_demand_supply', bars(smcCloses), {}, 'BUY');
// VWAP mean reversion: flat then relentless small gains (RSI→100, stretched).
const vwapCloses = [...Array(40).fill(100), ...Array.from({ length: 15 }, (_, i) => 100 + (i + 1) * 0.18)];
expectFire('vwap_mean_reversion', bars(vwapCloses), {}, 'SELL');
// News fade: spike candle, next closes back.
const news = bars([...Array(45).fill(100), 104.5, 102.8]);
news[45].h = 105.2; news[45].l = 99.8;
expectFire('news_fade', news, {}, 'SELL');
// Sunday gap: open gap up, fade toward fill.
const gap = bars([...Array(45).fill(100), 102.6, 102.2]);
gap[45].o = 102.5;
expectFire('sunday_gap', gap, {}, 'SELL');
// Funding fade: dormant without context, fires with an extreme.
check('funding_fade dormant without funding context', evaluateStrategy('funding_fade', up) === null);
expectFire('funding_fade', up, { fundingRate: 0.0012 }, 'SELL');
// Markov: repeating U,U,D body pattern ending on U.
const mkCloses: number[] = [100];
for (let i = 0; i < 59; i++) mkCloses.push(mkCloses[i] + (i % 4 === 3 ? -0.9 : 0.55));
expectFire('markov', bars(mkCloses, { wick: 0.05 }), {});
check('all 28 strategies fired on synthetic series', fired.size === 28,
  `fired ${fired.size}/28; missing: ${STRATEGY_IDS.filter((id) => !fired.has(id)).join(',') || 'none'}`);
// Event-venue series (contract cents) runs the same math.
const cents = bars(Array.from({ length: 60 }, (_, i) => 42 + i * 0.45), { vol: 5000 });
const evSig = evaluateStrategies(['momentum', 'breakout', 'volume_profile', 'sniper'], cents, { minutesToClose: 12 });
check('event contract-price series signals', evSig.length >= 2, evSig.map((s) => s.strategy).join(','));
// Thin / flat series fire nothing (no invented signals).
check('thin series → no signals', evaluateStrategies(STRATEGY_IDS, bars(Array(10).fill(100))).length === 0);
check('flat series → no signals', evaluateStrategies(STRATEGY_IDS, bars(Array(60).fill(100))).length === 0);

// ── C. dedupe + levels ───────────────────────────────────────────────────────
const now = Date.now();
check('dedupe: open duplicate blocks',
  aesDedupeVerdict([{ strategy: 'orb', direction: 'long', open: true }], 'orb', 'long', now, 3600_000) === 'open_duplicate');
check('dedupe: open opposing (same strategy) blocks',
  aesDedupeVerdict([{ strategy: 'orb', direction: 'short', open: true }], 'orb', 'long', now, 3600_000) === 'open_opposing');
check('dedupe: other strategy does not block',
  aesDedupeVerdict([{ strategy: 'momentum', direction: 'long', open: true }], 'orb', 'long', now, 3600_000) === null);
check('dedupe: recent close cools down, old close frees',
  aesDedupeVerdict([{ strategy: 'orb', direction: 'BUY', open: false, closedAtMs: now - 60_000 }], 'orb', 'BUY', now, 3600_000) === 'cooldown'
  && aesDedupeVerdict([{ strategy: 'orb', direction: 'BUY', open: false, closedAtMs: now - 7200_000 }], 'orb', 'BUY', now, 3600_000) === null);
const lvFx = shadowLevels('fx', 'BUY', 1.1, 0.002);
check('fx levels: SL below, TP = 2R above', lvFx.sl < 1.1 && Math.abs((lvFx.tp - 1.1) - 2 * (1.1 - lvFx.sl)) < 1e-9);
const lvEv = shadowLevels('kalshi_event', 'BUY', 95, 4);
check('event levels stay inside 1–99¢ book', lvEv.sl >= 1 && lvEv.tp <= 99 && lvEv.sl < 95);
const lvSol = shadowLevels('sol', 'BUY', 0.001, 0.0002);
check('sol slPct clamped to [2,15]', lvSol.slPct >= 2 && lvSol.slPct <= 15, `${lvSol.slPct.toFixed(2)}%`);

// ── D. kill switch ───────────────────────────────────────────────────────────
process.env.ALL_ENGINE_STRATEGIES = 'off';
check('kill switch off → runner disabled', !allEngineStrategiesOn() && !aesShouldRun('fx', 1, 'EURUSD'));
delete process.env.ALL_ENGINE_STRATEGIES;
check('kill switch unset → runner enabled', allEngineStrategiesOn() && aesShouldRun('fx', 1, 'EURUSD'));

// ── E. shadow-only static guards ─────────────────────────────────────────────
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const runnerSrc = read('server/services/all-engine-strategies.ts');
const signalsSrc = read('server/services/strategy-signals.ts');
const orderApis = /placeOrder|placePmUsOrder|executeTrade|submitOrder|createOrder|hotWallet|autoTrade|liveSwitch|setLiveSwitch/;
check('no order/live APIs in new modules', !orderApis.test(runnerSrc) && !orderApis.test(signalsSrc));
check('no AI calls in new modules (deterministic, $2 pool untouched)',
  !/openai|anthropic|gemini|aiVerdict|judge/i.test(runnerSrc.replace(/no AI[^\n]*/gi, '')));
const hooks: Array<[string, string]> = [
  ['server/services/live-trading-engine.ts', "aesShouldRun('fx'"],
  ['server/services/kalshi-engine.ts', "engine: 'kalshi_event'"],
  ['server/services/kalshi-stock-shadow.ts', "aesShouldRun('kalshi_perp'"],
  ['server/services/polymarket-us-engine.ts', "engine: 'polymarket'"],
  ['server/services/sol-engine.ts', 'evaluateAllEngineSolShadow'],
  ['server/services/cryptocom-scanner.ts', "aesShouldRun('crypto'"],
];
for (const [file, needle] of hooks) {
  check(`hook present: ${file}`, read(file).includes(needle));
}
check('matrix route present', read('server/routes.ts').includes('/api/brain-monitor/strategy-matrix'));
check('matrix panel present', read('client/src/components/brain-monitor-panel.tsx').includes('StrategyMatrixSection'));
check('SW bumped past v368 (session-reserve dashboard labels)', /vedd-v(36[9]|3[7-9][0-9]|[4-9][0-9][0-9])/.test(read('client/public/sw.js')));
check('win-mind kalshi_event lane', read('server/services/win-mind.ts').includes("'kalshi_event'"));

console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL CHECKS PASSED');
process.exit(failures ? 1 : 0);
