/**
 * LVN/gamma/CVD-flow + TPO stacked-zone shadow pack — verification checks.
 * Run: node --import tsx/esm scripts/check-lvn-gamma-flow.ts
 * Pure logic + wiring pins; no DB.
 */
import { readFileSync } from 'fs';
import {
  LGF_MIN_ARM, LGF_MIN_CELL, LGF_STRATEGY, TPO_STRATEGY, lvnGammaFlowOn,
  nodeMapStamp, gammaStamp, cvdDivergenceStamp, tpoStamp, stackedZoneStamp,
  flowCohort, returnToZoneCohort, lvnPlan,
} from '../server/services/lvn-gamma-flow';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { if (cond) pass++; else { fail++; console.error(`FAIL: ${name}`); } };

ok('floors 30/50', LGF_MIN_CELL === 30 && LGF_MIN_ARM === 50);
ok('strategy names', LGF_STRATEGY === 'lvn_gamma_flow' && TPO_STRATEGY === 'tpo_stacked_zone');
ok('kill switch default on', lvnGammaFlowOn() === (process.env.LVN_GAMMA_FLOW !== 'off'));

// Profile: HVN 96/100/104 (agreement), LVN 98/102 (nobody traded), rest normal.
// Bin 98 also carries deep-red delta + a TPO single print = stacked zone.
const bins = [
  { price: 96, volume: 500, buyVolume: 250, sellVolume: 250, timeUnits: 8 },
  { price: 97, volume: 100, buyVolume: 50, sellVolume: 50, timeUnits: 4 },
  { price: 98, volume: 40, buyVolume: 2, sellVolume: 38, timeUnits: 1 },
  { price: 99, volume: 100, buyVolume: 50, sellVolume: 50, timeUnits: 4 },
  { price: 100, volume: 600, buyVolume: 300, sellVolume: 300, timeUnits: 9 },
  { price: 101, volume: 100, buyVolume: 50, sellVolume: 50, timeUnits: 4 },
  { price: 102, volume: 40, buyVolume: 20, sellVolume: 20, timeUnits: 1 },
  { price: 103, volume: 100, buyVolume: 50, sellVolume: 50, timeUnits: 4 },
  { price: 104, volume: 500, buyVolume: 250, sellVolume: 250, timeUnits: 8 },
];

// Node map: LVN classification + node-to-node traversal
const atLvn = nodeMapStamp({ price: 98, bins, atr: 2, profileSession: 'prior_session' });
ok('lvn classified', atLvn.nodeType === 'lvn' && atLvn.atNode === true && atLvn.nodePrice === 98);
ok('hvn/lvn counts', atLvn.hvnCount === 3 && atLvn.lvnCount === 2);
ok('next hvn both ways', atLvn.nextHvnAbove === 100 && atLvn.nextHvnBelow === 96);
ok('traversal atr', atLvn.traversalUpAtr === 1 && atLvn.traversalDownAtr === 1);
ok('prior session marked', atLvn.profileSession === 'prior_session');
const atHvn = nodeMapStamp({ price: 100, bins, atr: 2 });
ok('hvn agreement', atHvn.nodeType === 'hvn' && atHvn.atNode === true);
ok('session unknown honest', atHvn.profileSession === 'unknown');
const between = nodeMapStamp({ price: 101, bins, atr: 2 });
ok('lvn thin air to next hvn up', between.nextHvnAbove === 104 && between.lvnBetweenUp === true);
ok('no bins node unknown', nodeMapStamp({ price: 98 }).nodeType === 'unknown');
ok('two bins node unknown', nodeMapStamp({ price: 98, bins: bins.slice(0, 2) }).nodeType === 'unknown');
ok('no price node unknown', nodeMapStamp({ bins }).nodeType === 'unknown');
ok('no atr traversal null not invented', nodeMapStamp({ price: 98, bins }).traversalUpAtr === null);

// Gamma: honest unknown without a sourced feed, proxy labeled, never derived
const gUnknown = gammaStamp({ price: 98, atr: 2 });
ok('gamma unknown no feed', gUnknown.regime === 'unknown' && gUnknown.quality === 'unknown_no_dealer_gamma_feed' && gUnknown.dealerFlow === 'unknown');
ok('unsourced gamma number not trusted', gammaStamp({ dealerGamma: 5 }).regime === 'unknown');
const gPos = gammaStamp({ dealerGamma: 5, gammaSource: 'dealer' });
ok('positive gamma dealer buys dips', gPos.regime === 'positive_gamma' && gPos.quality === 'dealer_feed' && gPos.dealerFlow === 'buy_dips_sell_rips');
const gNeg = gammaStamp({ dealerGamma: -5, gammaSource: 'dealer' });
ok('negative gamma dealer sells drops', gNeg.regime === 'negative_gamma' && gNeg.dealerFlow === 'sell_drops_buy_rallies');
const gProxy = gammaStamp({ price: 110, gammaFlip: 100, atr: 4, gammaSource: 'proxy' });
ok('flip proxy labeled', gProxy.regime === 'positive_gamma' && gProxy.quality === 'proxy_labeled' && gProxy.flipDistanceAtr === 2.5);
ok('below flip proxy negative', gammaStamp({ price: 90, gammaFlip: 100, atr: 4, gammaSource: 'proxy' }).regime === 'negative_gamma');
ok('at flip near', gammaStamp({ price: 100.5, gammaFlip: 100, atr: 4, gammaSource: 'proxy' }).regime === 'near_gamma_flip');
ok('flip without source still unknown', gammaStamp({ price: 110, gammaFlip: 100, atr: 4 }).regime === 'unknown');

// CVD extreme vs price holds (reel absorption)
const absorbed = cvdDivergenceStamp({ cvdMadeNewLow: true, cvdMadeNewHigh: false, priceMadeNewLow: false, priceMadeNewHigh: false, cvdQuality: 'footprint' });
ok('cvd new low price holds absorbed long', absorbed.absorption === 'absorbed_long' && absorbed.divergence === 'sellers_absorbed_cvd_new_low_price_holds');
ok('cvd new high price holds absorbed short', cvdDivergenceStamp({ cvdMadeNewLow: false, cvdMadeNewHigh: true, priceMadeNewLow: false, priceMadeNewHigh: false }).absorption === 'absorbed_short');
ok('cvd+price new low no absorption', cvdDivergenceStamp({ cvdMadeNewLow: true, cvdMadeNewHigh: false, priceMadeNewLow: true, priceMadeNewHigh: false }).divergence === 'cvd_confirms_down_no_absorption');
ok('cvd+price new high no absorption', cvdDivergenceStamp({ cvdMadeNewLow: false, cvdMadeNewHigh: true, priceMadeNewLow: false, priceMadeNewHigh: true }).absorption === 'no_absorption');
ok('cvd no extreme', cvdDivergenceStamp({ cvdMadeNewLow: false, cvdMadeNewHigh: false, priceMadeNewLow: false, priceMadeNewHigh: false }).divergence === 'cvd_no_extreme');
ok('cvd missing side unknown', cvdDivergenceStamp({ cvdMadeNewLow: true }).divergence === 'unknown');
ok('cvd quality unknown honest', absorbed.quality === 'footprint' && cvdDivergenceStamp({}).quality === 'unknown');
const series = cvdDivergenceStamp({ cvdSeries: [10, 5, 0, -8], priceSeries: [100, 99, 98, 98.5], cvdQuality: 'ohlcv_proxy' });
ok('series form absorbed, proxy labeled', series.absorption === 'absorbed_long' && series.quality === 'ohlcv_proxy');

// TPO: time at price, single prints, heavy-volume/little-time
const tpo98 = tpoStamp({ price: 98, bins });
ok('single print at 98', tpo98.timeType === 'single_print' && tpo98.timeUnits === 1 && tpo98.singlePrintCount === 2);
ok('nearest single print', tpo98.nearestSinglePrint === 98);
ok('high time at poc bin', tpoStamp({ price: 100, bins }).timeType === 'high_time');
const pushed = bins.map((b) => b.price === 100 ? { ...b, timeUnits: 1 } : b);
ok('heavy volume little time pushed through', tpoStamp({ price: 100, bins: pushed }).volumeTime === 'heavy_volume_little_time_size_pushed_through');
ok('no time units tpo unknown', tpoStamp({ price: 98, bins: bins.map(({ timeUnits, ...b }) => b) }).timeType === 'unknown');

// Stacked zone: delta outlier + LVN + single print, same price
const stack98 = stackedZoneStamp({ price: 98, bins });
ok('stacked 3of3 at 98', stack98.zone === 'stacked_3of3' && stack98.score === 3 && stack98.known === 3);
ok('stack components', stack98.deltaOutlier === true && stack98.lvn === true && stack98.singlePrint === true && stack98.deltaSide === 'deep_red');
const stack100 = stackedZoneStamp({ price: 100, bins });
ok('no stack at hvn', stack100.zone === 'no_stack' && stack100.score === 0);
const stack102 = stackedZoneStamp({ price: 102, bins });
ok('lvn+single no delta outlier = 2of3', stack102.zone === 'stacked_2of3' && stack102.score === 2);
ok('no bins stack unknown', stackedZoneStamp({ price: 98 }).zone === 'unknown' && stackedZoneStamp({ price: 98 }).score === null);

// Interaction: node x gamma x absorption = hold vs break-through
const holdFlow = flowCohort(atLvn, gPos, absorbed, tpo98);
ok('lvn hold long absorption', holdFlow.cohort === 'lvn_hold_long_absorption');
ok('positive gamma aligned holds', holdFlow.expected === 'level_holds_bias');
ok('check before click complete', holdFlow.checkBeforeClick.complete === true && holdFlow.checkBeforeClick.tpoKnown === true);
const conflict = flowCohort(atLvn, gNeg, absorbed, tpo98);
ok('negative gamma fights absorption = conflict', conflict.expected === 'conflict_gamma_vs_flow');
const flowOnly = flowCohort(atLvn, gUnknown, absorbed, tpo98);
ok('gamma unknown flow only', flowOnly.expected === 'flow_only_gamma_unknown' && flowOnly.checkBeforeClick.complete === false && flowOnly.checkBeforeClick.gammaKnown === false);
const breakDown = cvdDivergenceStamp({ cvdMadeNewLow: true, cvdMadeNewHigh: false, priceMadeNewLow: true, priceMadeNewHigh: false });
const breakFlow = flowCohort(atLvn, gNeg, breakDown, tpo98);
ok('lvn breakthrough down to next hvn', breakFlow.cohort === 'lvn_breakthrough_down_to_next_hvn' && breakFlow.expected === 'level_breaks_bias');
ok('hvn agreement cohort', flowCohort(atHvn, gPos, absorbed).cohort === 'hvn_agreement_absorbed_long');
ok('unknown node cohort unknown', flowCohort(nodeMapStamp({}), gUnknown, cvdDivergenceStamp({})).cohort === 'unknown');

// Return to zone + wick absorption (reel 2)
ok('return absorbed trend stacked prior', returnToZoneCohort({ returnedToZone: true, pushSide: 'sellers_into_zone', wickAbsorption: true, controlConfirmed: true, zone: 'stacked_3of3', profileSession: 'prior_session' }) === 'return_absorbed_long_trend_stacked_prior_session');
ok('return absorbed unconfirmed', returnToZoneCohort({ returnedToZone: true, pushSide: 'buyers_into_zone', wickAbsorption: true, controlConfirmed: false, zone: 'stacked_2of3' }) === 'return_absorbed_short_unconfirmed_stacked');
ok('return no absorption through zone', returnToZoneCohort({ returnedToZone: true, pushSide: 'sellers_into_zone', wickAbsorption: false, zone: 'stacked_3of3', profileSession: 'prior_session' }) === 'return_no_absorption_through_zone_down_stacked_prior_session');
ok('no return yet', returnToZoneCohort({ returnedToZone: false }) === 'no_return_yet');
ok('return unknown honest', returnToZoneCohort({}) === 'unknown');
ok('wick unknown honest', returnToZoneCohort({ returnedToZone: true }).startsWith('return_to_zone_wick_unknown'));

// Plan geometry: hold target next HVN in bounce direction, stop through node
const plan = lvnPlan({ side: 'long', mode: 'hold', nodePrice: 98, atr: 2, nextHvnAbove: 100, nextHvnBelow: 96 });
ok('hold plan entry/stop/target', plan.entry === 98 && plan.stop === 97.5 && plan.target === 100);
const planBreak = lvnPlan({ side: 'short', mode: 'breakthrough', nodePrice: 98, atr: 2, nextHvnAbove: 100, nextHvnBelow: 96 });
ok('breakthrough plan targets next hvn below', planBreak.target === 96 && planBreak.stop === 98.5);
ok('plan unknown legs null', lvnPlan({ side: 'long', nodePrice: 98 }).stop === null && lvnPlan({ side: 'long' }).entry === null);

// Wiring pins
const routes = readFileSync('server/routes.ts', 'utf8');
ok('route view lvn-gamma-flow', routes.includes("view || '') === 'lvn-gamma-flow'"));
ok('health lvnGammaFlow', routes.includes('lvnGammaFlow: await'));
const panel = readFileSync('client/src/components/engine-safeguards-panel.tsx', 'utf8');
ok('panel LvnGammaFlowPanel', panel.includes('LvnGammaFlowPanel') && panel.includes('lvn-gamma-flow-panel'));
ok('panel gamma honest', panel.includes('no dealer-gamma feed'));
ok('panel stacked zone', panel.includes('Stacked zone'));
const page = readFileSync('client/src/pages/guards-trails.tsx', 'utf8');
ok('page mounts panel', page.includes('<LvnGammaFlowPanel lane={lane} />'));
const svc = readFileSync('server/services/lvn-gamma-flow.ts', 'utf8');
ok('kill switch LVN_GAMMA_FLOW', svc.includes("process.env.LVN_GAMMA_FLOW !== 'off'"));
ok('no live flip in svc', !/auto_trade|ENABLE_|is_active\s*=/.test(svc));
ok('kalshi first in svc', svc.indexOf('kalshi_perp_shadow_trades') < svc.indexOf('crypto_shadow_trades'));
ok('stamp writer not wired honest', svc.includes('NOT wired into any entry'));
ok('trials per lane', svc.includes("['kalshi_perp', 'crypto', 'fx', 'sol']"));
ok('gamma never invented in svc', svc.includes('unknown_no_dealer_gamma_feed'));
ok('reuses 272 hvn/delta bar', svc.includes('DELTA_DEEP_IMBALANCE') && svc.includes("from './volume-profile-exhaustion'"));
const sw = readFileSync('client/public/sw.js', 'utf8');
ok('sw v460', sw.includes('vedd-v461'));

console.log(`check-lvn-gamma-flow: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
