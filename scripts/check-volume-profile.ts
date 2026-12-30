/**
 * Volume Profile exhaustion/absorption shadow pack — verification checks.
 * Run: node --import tsx/esm scripts/check-volume-profile.ts
 * Pure logic + wiring pins; no DB.
 */
import { readFileSync } from 'fs';
import {
  VP_MIN_ARM, VP_MIN_CELL, VP_STRATEGY, volumeProfileOn, vpLaneQuality,
  pocStamp, exhaustionStamp, absorptionStamp, pocHoldCohort, pocHoldPlan, deltaProfileStamp, DELTA_STRATEGY,
} from '../server/services/volume-profile-exhaustion';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { if (cond) pass++; else { fail++; console.error(`FAIL: ${name}`); } };

ok('floors 30/50', VP_MIN_CELL === 30 && VP_MIN_ARM === 50);
ok('strategy name', VP_STRATEGY === 'poc_hold_absorption');
ok('kill switch default on', volumeProfileOn() === (process.env.VOLUME_PROFILE !== 'off'));
ok('kalshi real volume first', vpLaneQuality('kalshi_perp') === 'real_exchange_volume');
ok('fx proxy-volume labeled', vpLaneQuality('fx') === 'proxy-volume');
ok('crypto delta proxy labeled', vpLaneQuality('crypto').includes('delta_proxy'));
ok('sol dex caution', vpLaneQuality('sol') === 'dex_wash_thin_caution');
ok('unknown lane quality honest', vpLaneQuality('nope') === 'unknown');

// POC stamp
const above = pocStamp({ price: 112, poc: 100, vah: 105, val: 95, atr: 4 });
ok('above value', above.position === 'above_value' && above.vsPoc === 'above_poc');
ok('distance atr signed', above.distanceAtr === 3);
ok('extreme stretch', above.rubberBand === 'extreme_stretch');
const inside = pocStamp({ price: 101, poc: 100, vah: 105, val: 95, atr: 4 });
ok('inside value at poc', inside.position === 'inside_value' && inside.vsPoc === 'at_poc' && inside.rubberBand === 'at_poc');
const below = pocStamp({ price: 90, poc: 100, vah: 105, val: 95, atr: 10 });
ok('below value stretched', below.position === 'below_value' && below.distanceAtr === -1 && below.rubberBand === 'near_poc');
ok('at vah edge still inside', pocStamp({ price: 105, poc: 100, vah: 105, val: 95, atr: 4 }).position === 'inside_value');
ok('missing poc unknown never invented', pocStamp({ price: 100 }).position === 'unknown' && pocStamp({ price: 100 }).distanceAtr === null);
ok('no atr distance unknown', pocStamp({ price: 110, poc: 100, vah: 105, val: 95 }).rubberBand === 'unknown');
ok('inverted value area unknown', pocStamp({ price: 100, poc: 100, vah: 95, val: 105, atr: 4 }).position === 'unknown');

// Exhaustion: 3 pushes declining vs expanding
ok('exhaustion up declining', exhaustionStamp({ side: 'up', pushVolumes: [300, 200, 100], madeNewExtreme: [true, true, true] }) === 'exhaustion_up');
ok('exhaustion down declining', exhaustionStamp({ side: 'down', pushVolumes: [300, 200, 100] }) === 'exhaustion_down');
ok('expanding not exhaustion', exhaustionStamp({ side: 'up', pushVolumes: [100, 200, 300] }) === 'expanding_up');
ok('mixed push volume', exhaustionStamp({ side: 'up', pushVolumes: [200, 300, 100] }) === 'mixed_push_volume');
ok('two pushes unknown', exhaustionStamp({ side: 'up', pushVolumes: [200, 100] }) === 'unknown');
ok('missing volume unknown', exhaustionStamp({ side: 'up', pushVolumes: [300, null, 100] }) === 'unknown');
ok('no new extreme no exhaustion', exhaustionStamp({ side: 'up', pushVolumes: [300, 200, 100], madeNewExtreme: [true, false, true] }) === 'no_new_extreme_pushes');
ok('last 3 pushes used', exhaustionStamp({ side: 'up', pushVolumes: [50, 300, 200, 100] }) === 'exhaustion_up');
ok('bad side unknown', exhaustionStamp({ side: 'sideways', pushVolumes: [3, 2, 1] }) === 'unknown');

// Absorption at POC
const holdLong = absorptionStamp({ price: 100.5, poc: 100, atr: 4, volumeRatio: 2.1, priceHeld: true, flowSide: 'selling_into_poc' });
ok('heavy selling holds = poc_hold_long', holdLong.absorption === 'poc_hold_long');
const holdShort = absorptionStamp({ price: 99.5, poc: 100, atr: 4, heavyVolume: true, priceHeld: true, deltaProxy: 0.4 });
ok('heavy buying holds = poc_hold_short', holdShort.absorption === 'poc_hold_short');
ok('delta labeled proxy', holdShort.deltaLabel === 'delta_proxy');
ok('slice through stay out', absorptionStamp({ price: 100, poc: 100, atr: 4, volumeRatio: 3, priceHeld: false, flowSide: 'selling_into_poc' }).absorption === 'slice_through_poc_stay_out');
ok('explicit slice flag stay out', absorptionStamp({ slicedThrough: true }).absorption === 'slice_through_poc_stay_out');
ok('light volume no absorption', absorptionStamp({ price: 100, poc: 100, atr: 4, volumeRatio: 0.8, priceHeld: true }).absorption === 'no_absorption_light_volume');
ok('heavy hold unknown honest', absorptionStamp({ price: 100, poc: 100, atr: 4, volumeRatio: 2 }).absorption === 'heavy_at_poc_hold_unknown');
ok('not at poc', absorptionStamp({ price: 112, poc: 100, atr: 4, volumeRatio: 2, priceHeld: true }).absorption === 'not_at_poc');
ok('missing poc absorption unknown', absorptionStamp({ price: 100, volumeRatio: 2, priceHeld: true }).absorption === 'unknown');
ok('missing volume absorption unknown', absorptionStamp({ price: 100, poc: 100, atr: 4, priceHeld: true }).absorption === 'unknown');

// Cohort sequence + plan geometry
ok('full long setup', pocHoldCohort('exhaustion_up', 'poc_hold_long') === 'poc_hold_long_setup');
ok('full short setup', pocHoldCohort('exhaustion_down', 'poc_hold_short') === 'poc_hold_short_setup');
ok('slice cohort wins', pocHoldCohort('exhaustion_up', 'slice_through_poc_stay_out') === 'slice_through_stay_out');
ok('absorption alone cohort', pocHoldCohort('unknown', 'poc_hold_long') === 'absorption_without_exhaustion');
ok('exhaustion alone cohort', pocHoldCohort('exhaustion_up', 'unknown') === 'exhaustion_no_absorption_yet');
ok('expanding no fade', pocHoldCohort('expanding_up', 'no_absorption_light_volume') === 'expanding_continuation_no_fade');
ok('unknown cohort honest', pocHoldCohort('unknown', 'unknown') === 'unknown');
const plan = pocHoldPlan({ side: 'long', poc: 100, atr: 4, priorHigh: 112 });
ok('plan entry poc stop through target high', plan.entry === 100 && plan.stop === 99 && plan.target === 112);
const planShort = pocHoldPlan({ side: 'short', poc: 100, atr: 4, priorLow: 88 });
ok('plan short mirror', planShort.stop === 101 && planShort.target === 88);
ok('plan unknown legs null', pocHoldPlan({ side: 'long', poc: 100 }).stop === null && pocHoldPlan({ side: 'long' }).entry === null);

// wiring pins
const routes = readFileSync('server/routes.ts', 'utf8');
ok('route view volume-profile', routes.includes("view || '') === 'volume-profile'"));
ok('health volumeProfile', routes.includes('volumeProfile: await'));
const panel = readFileSync('client/src/components/engine-safeguards-panel.tsx', 'utf8');
ok('panel VolumeProfilePanel', panel.includes('VolumeProfilePanel') && panel.includes('volume-profile-panel'));
ok('panel proxy labeled', panel.includes('proxy-volume'));
const page = readFileSync('client/src/pages/guards-trails.tsx', 'utf8');
ok('page mounts panel', page.includes('<VolumeProfilePanel lane={lane} />'));
const svc = readFileSync('server/services/volume-profile-exhaustion.ts', 'utf8');
ok('kill switch VOLUME_PROFILE', svc.includes("process.env.VOLUME_PROFILE !== 'off'"));
ok('no live flip in svc', !/auto_trade|ENABLE_|is_active\s*=/.test(svc));
ok('kalshi first in svc', svc.indexOf('kalshi_perp_shadow_trades') < svc.indexOf('crypto_shadow_trades'));
ok('stamp writer not wired honest', svc.includes('NOT wired into any entry'));
ok('trials per lane', svc.includes("['kalshi_perp', 'crypto', 'fx', 'sol']"));
const sw = readFileSync('client/public/sw.js', 'utf8');
ok('sw v457', sw.includes('vedd-v461'));
ok('panel delta lines', panel.includes('Delta at node') && panel.includes('deltaCohort'));
ok('delta trial strategy', DELTA_STRATEGY === 'delta_node_absorption' && svc.includes('delta_node_absorption'));
// Delta profile: deep red at HVN, no lower low = absorbed long; push up confirms
const bins=[{price:98,volume:100,buyVolume:50,sellVolume:50},{price:99,volume:100,buyVolume:50,sellVolume:50},{price:100,volume:600,buyVolume:60,sellVolume:540},{price:101,volume:100,buyVolume:50,sellVolume:50},{price:102,volume:100,buyVolume:50,sellVolume:50}];
const dLong=deltaProfileStamp({price:100,poc:100,bins,madeLowerLow:false,pushedUpFromNode:true});
ok('delta node HVN poc', dLong.nodePrice===100 && dLong.nodeIsPoc===true && dLong.hvnCount>=1);
ok('deep red footprint', dLong.aggression==='deep_red' && dLong.deltaQuality==='footprint' && (dLong.imbalance??0)<=-0.6);
ok('sellers absorbed confirmed long', dLong.cohort==='delta_node_absorption_long_confirmed' && dLong.confirmation==='confirmed_push_up');
ok('deep red lower low stay out', deltaProfileStamp({price:100,bins,madeLowerLow:true}).cohort==='aggression_accepted_down_stay_out');
const binsG=bins.map(b=>({...b,buyVolume:b.sellVolume,sellVolume:b.buyVolume}));
ok('deep green no higher high short', deltaProfileStamp({price:100,bins:binsG,madeHigherHigh:false}).cohort==='delta_node_absorption_short');
ok('deep green higher high stay out', deltaProfileStamp({price:100,bins:binsG,madeHigherHigh:true}).cohort==='aggression_accepted_up_stay_out');
ok('delta missing progress unknown cohort', deltaProfileStamp({price:100,bins}).cohort==='unknown');
ok('no bins delta unknown', deltaProfileStamp({price:100}).aggression==='unknown');
const proxyBins=bins.map(b=>({price:b.price,volume:b.volume,delta:(b.buyVolume-b.sellVolume)}));
ok('signed delta labeled proxy', deltaProfileStamp({price:100,bins:proxyBins,madeLowerLow:false}).deltaQuality==='delta_proxy');

console.log(`check-volume-profile: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
