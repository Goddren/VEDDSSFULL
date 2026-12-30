/**
 * VWAP band exhaustion shadow pack — verification checks.
 * Run: node --import tsx/esm scripts/check-vwap-band.ts
 * Pure logic + wiring pins; no DB.
 */
import { readFileSync } from 'fs';
import {
  VWAP_MIN_ARM, VWAP_MIN_CELL, VWAP_STRATEGY, vwapBandOn,
  vwapLaneQuality, vwapLaneAnchor, computeSessionVwap, vwapBandStamp,
  vwapExhaustionStamp, trendDayStamp, vwapFadeCohort, vwapFadePlan,
} from '../server/services/vwap-band-exhaustion';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { if (cond) pass++; else { fail++; console.error(`FAIL: ${name}`); } };

ok('floors 30/50', VWAP_MIN_CELL === 30 && VWAP_MIN_ARM === 50);
ok('strategy name', VWAP_STRATEGY === 'vwap_band_fade');
ok('kill switch default on', vwapBandOn() === (process.env.VWAP_BAND !== 'off'));
ok('kalshi real volume first', vwapLaneQuality('kalshi_perp') === 'real_exchange_volume');
ok('fx proxy-volume labeled', vwapLaneQuality('fx') === 'proxy-volume');
ok('crypto real volume delta proxy', vwapLaneQuality('crypto').includes('delta_proxy'));
ok('sol dex caution', vwapLaneQuality('sol') === 'dex_wash_thin_caution');
ok('fx anchor london proxy tick', vwapLaneAnchor('fx') === 'london_open_0700_utc_proxy_tick');
ok('kalshi anchor us open', vwapLaneAnchor('kalshi_perp') === 'us_session_open_0930_et');
ok('crypto anchor utc day', vwapLaneAnchor('crypto') === 'utc_day_open_0000');
ok('sol anchor dex caution', vwapLaneAnchor('sol').includes('dex_caution'));
ok('unknown lane anchor honest', vwapLaneAnchor('nope') === 'unknown');

// Session VWAP math
const sv = computeSessionVwap([
  { h: 102, l: 98, c: 100, v: 10 },
  { h: 112, l: 108, c: 110, v: 30 },
]);
ok('session vwap weighted', sv != null && sv.vwap === 107.5 && sv.volume === 40);
ok('session sd positive', sv != null && sv.sd > 0);
ok('no volume no vwap invented', computeSessionVwap([{ h: 2, l: 1, c: 1.5, v: 0 }]) === null);
ok('empty bars null', computeSessionVwap([]) === null && computeSessionVwap(null) === null);

// Band stamp
ok('inside 1sd above', (() => { const b = vwapBandStamp({ price: 105, vwap: 100, sd: 10 }); return b.band === 'inside_1sd' && b.side === 'above_vwap' && b.sdDistance === 0.5 && b.outerStretch === false; })());
ok('exactly 1sd still inside', vwapBandStamp({ price: 110, vwap: 100, sd: 10 }).band === 'inside_1sd');
ok('band 2sd', vwapBandStamp({ price: 115, vwap: 100, sd: 10 }).band === 'band_2sd');
ok('band 3sd below', (() => { const b = vwapBandStamp({ price: 75, vwap: 100, sd: 10 }); return b.band === 'band_3sd' && b.side === 'below_vwap' && b.sdDistance === -2.5 && b.outerStretch === true; })());
ok('beyond 3sd', vwapBandStamp({ price: 135, vwap: 100, sd: 10 }).band === 'beyond_3sd');
ok('at vwap', vwapBandStamp({ price: 100, vwap: 100, sd: 10 }).side === 'at_vwap');
ok('missing vwap unknown never invented', vwapBandStamp({ price: 100 }).band === 'unknown' && vwapBandStamp({ price: 100 }).side === 'unknown');
ok('missing sd band unknown side known', (() => { const b = vwapBandStamp({ price: 110, vwap: 100 }); return b.band === 'unknown' && b.side === 'above_vwap' && b.sdDistance === null; })());

// Exhaustion trigger
const fadeShort = vwapExhaustionStamp({ side: 'up', wickSdDistance: 3.2, nextCandleFailed: true, deltaProxy: -0.2 });
ok('fade short setup', fadeShort.exhaustion === 'vwap_fade_short_setup');
ok('flow labeled proxy', fadeShort.flowLabel === 'flow_proxy');
const fadeLong = vwapExhaustionStamp({ side: 'down', wickSdDistance: -3.1, nextCandleFailed: true, flowFailed: true, flowIsFootprint: true });
ok('fade long setup', fadeLong.exhaustion === 'vwap_fade_long_setup');
ok('footprint only when supplied', fadeLong.flowLabel === 'footprint');
ok('volume drying proxy failure', vwapExhaustionStamp({ side: 'up', wickSdDistance: 3.0, nextCandleFailed: true, volumeRatio: 0.6 }).exhaustion === 'vwap_fade_short_setup');
ok('flow still pressing no fade', vwapExhaustionStamp({ side: 'up', wickSdDistance: 3.4, nextCandleFailed: true, deltaProxy: 0.5 }).exhaustion === 'wick_3sd_flow_still_pressing');
ok('made higher high continuation', vwapExhaustionStamp({ side: 'up', wickSdDistance: 3.4, nextCandleFailed: false, flowFailed: true }).exhaustion === 'wick_3sd_made_higher_high');
ok('made lower low continuation', vwapExhaustionStamp({ side: 'down', wickSdDistance: -3.4, nextCandleFailed: false }).exhaustion === 'wick_3sd_made_lower_low');
ok('next candle unknown honest', vwapExhaustionStamp({ side: 'up', wickSdDistance: 3.4 }).exhaustion === 'wick_3sd_next_candle_unknown');
ok('flow unknown honest', vwapExhaustionStamp({ side: 'up', wickSdDistance: 3.4, nextCandleFailed: true }).exhaustion === 'wick_3sd_failed_next_flow_unknown');
ok('outer stretch no 3sd wick', vwapExhaustionStamp({ side: 'up', wickSdDistance: 2.4, nextCandleFailed: true, flowFailed: true }).exhaustion === 'outer_stretch_no_3sd_wick');
ok('no outer wick', vwapExhaustionStamp({ side: 'down', wickSdDistance: -1.2 }).exhaustion === 'no_outer_wick');
ok('missing wick unknown', vwapExhaustionStamp({ side: 'up', nextCandleFailed: true, flowFailed: true }).exhaustion === 'unknown');
ok('bad side unknown', vwapExhaustionStamp({ side: 'sideways', wickSdDistance: 4 }).exhaustion === 'unknown');
ok('wrong-side wick no setup', vwapExhaustionStamp({ side: 'up', wickSdDistance: -3.5, nextCandleFailed: true, flowFailed: true }).exhaustion === 'no_outer_wick');

// Trend-day guard
ok('trend ride up stay out', trendDayStamp({ closesSdDistance: [2.1, 2.4, 2.8], volumeExpanding: true }) === 'trend_day_ride_up_stay_out');
ok('trend ride down stay out', trendDayStamp({ closesSdDistance: [-2.2, -2.5, -2.9], volumeRatioTrend: 1.4 }) === 'trend_day_ride_down_stay_out');
ok('riding volume not expanding', trendDayStamp({ closesSdDistance: [2.1, 2.4, 2.8], volumeExpanding: false }) === 'riding_band_volume_not_expanding');
ok('riding volume unknown honest', trendDayStamp({ closesSdDistance: [2.1, 2.4, 2.8] }) === 'riding_band_volume_unknown');
ok('not riding band', trendDayStamp({ closesSdDistance: [2.1, 1.4, 2.8], volumeExpanding: true }) === 'not_riding_band');
ok('two closes trend unknown', trendDayStamp({ closesSdDistance: [2.4, 2.8], volumeExpanding: true }) === 'unknown');
ok('missing close trend unknown', trendDayStamp({ closesSdDistance: [2.1, null, 2.8], volumeExpanding: true }) === 'unknown');

// Cohort: trend-day guard wins over fade
ok('trend stay out beats fade', vwapFadeCohort('vwap_fade_short_setup', 'trend_day_ride_up_stay_out') === 'trend_day_stay_out');
ok('fade short cohort', vwapFadeCohort('vwap_fade_short_setup', 'not_riding_band') === 'vwap_fade_short');
ok('fade long cohort', vwapFadeCohort('vwap_fade_long_setup', 'unknown') === 'vwap_fade_long');
ok('continuation cohort', vwapFadeCohort('wick_3sd_made_higher_high', 'not_riding_band') === 'continuation_no_fade');
ok('outer stretch watch', vwapFadeCohort('outer_stretch_no_3sd_wick', 'not_riding_band') === 'outer_stretch_watch');
ok('unknown cohort honest', vwapFadeCohort('unknown', 'unknown') === 'unknown');
ok('no setup cohort', vwapFadeCohort('no_outer_wick', 'not_riding_band') === 'no_setup');

// Plan geometry: stop beyond wick, target POC not VWAP
const plan = vwapFadePlan({ side: 'short', entry: 128, wickExtreme: 132, poc: 100, atr: 8 });
ok('plan short stop beyond wick target poc', plan.entry === 128 && plan.stop === 134 && plan.target === 100 && plan.targetKind === 'poc');
const planLong = vwapFadePlan({ side: 'long', entry: 72, wickExtreme: 68, poc: 100, atr: 8 });
ok('plan long mirror', planLong.stop === 66 && planLong.target === 100);
ok('poc wrong side no target', vwapFadePlan({ side: 'short', entry: 128, wickExtreme: 132, poc: 140 }).target === null);
ok('no atr stop at wick', vwapFadePlan({ side: 'short', entry: 128, wickExtreme: 132, poc: 100 }).stop === 132);
ok('plan unknown legs null', vwapFadePlan({ side: 'short', entry: 128 }).stop === null && vwapFadePlan({ side: 'short' }).entry === null);

// Wiring pins
const routes = readFileSync('server/routes.ts', 'utf8');
ok('route view vwap-band', routes.includes("view || '') === 'vwap-band'"));
ok('health vwapBand', routes.includes('vwapBand: await'));
ok('guard-events auth gated', routes.includes('app.get("/api/engine/guard-events"') && routes.includes('Authentication required'));
const panel = readFileSync('client/src/components/engine-safeguards-panel.tsx', 'utf8');
ok('panel VwapBandPanel', panel.includes('VwapBandPanel') && panel.includes('vwap-band-panel'));
ok('panel proxy labeled', panel.includes('proxy-volume') && panel.includes('target POC'));
const page = readFileSync('client/src/pages/guards-trails.tsx', 'utf8');
ok('page mounts panel', page.includes('<VwapBandPanel lane={lane} />'));
const svc = readFileSync('server/services/vwap-band-exhaustion.ts', 'utf8');
ok('kill switch VWAP_BAND', svc.includes("process.env.VWAP_BAND !== 'off'"));
ok('no live flip in svc', !/auto_trade|ENABLE_|is_active\s*=/.test(svc));
ok('kalshi first in svc', svc.indexOf('kalshi_perp_shadow_trades') < svc.indexOf('crypto_shadow_trades'));
ok('poc reused from 267', svc.includes("from './volume-profile-exhaustion'") && svc.includes('vp_poc'));
ok('stamp writer not wired honest', svc.includes('NOT wired into any entry'));
ok('trials per lane', svc.includes("['kalshi_perp', 'crypto', 'fx', 'sol']"));
ok('target poc not vwap pinned', svc.includes("targetKind: 'poc'"));
const sw = readFileSync('client/public/sw.js', 'utf8');
ok('sw v462', sw.includes('vedd-v462'));

console.log(`check-vwap-band: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
