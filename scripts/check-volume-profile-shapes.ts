/**
 * Volume-profile shapes D/P/B/double/thin shadow pack — checks.
 * Run: node --import tsx/esm scripts/check-volume-profile-shapes.ts
 * Pure logic + wiring pins; no DB writes.
 */
import { readFileSync } from 'fs';
import {
  classifyProfileShape, shapeFromLevels, shapeLocation, shapeAlignment,
  vpShapePack, volumeProfileShapesHealth, VP_SHAPES_FLOORS,
} from '../server/services/volume-profile-shapes';
import { buildCandidateStamp, STAMP_PACKS } from '../server/services/candidate-stamps';
import { computeTrueVolumeProfile } from '../server/indicators';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { if (cond) pass++; else { fail++; console.error(`FAIL: ${name}`); } };

// Synthetic profiles bottom→top, 24 bins
const bell = (center: number, width = 4, n = 24) =>
  Array.from({ length: n }, (_, i) => Math.exp(-((i - center) ** 2) / (2 * width ** 2)) + 0.02);
const dBins = bell(11.5, 4.5);
const pBins = bell(19, 3);
const bBins = bell(4, 3);
const doubleBins = bell(5, 2.5).map((v, i) => v + bell(18, 2.5)[i]);
const thinBins = Array.from({ length: 24 }, () => 1);

ok('D balanced classified', classifyProfileShape(dBins).shape === 'd_shape');
ok('P buyers top classified', classifyProfileShape(pBins).shape === 'p_shape');
ok('B sellers bottom classified', classifyProfileShape(bBins).shape === 'b_shape');
ok('double distribution classified', classifyProfileShape(doubleBins).shape === 'double_distribution');
ok('double valley located', classifyProfileShape(doubleBins).valleyFrac != null);
ok('thin flat classified', classifyProfileShape(thinBins).shape === 'thin');
ok('bins source labeled', classifyProfileShape(dBins).shapeSource === 'bins');
ok('empty bins unknown', classifyProfileShape([]).shape === 'unknown');
ok('short bins unknown', classifyProfileShape([1, 2, 3]).shape === 'unknown');
ok('garbage bins unknown', classifyProfileShape('nope' as any).shape === 'unknown');
ok('poc frac top for P', (classifyProfileShape(pBins).pocFrac ?? 0) > 0.66);
ok('upper share dominates P', (classifyProfileShape(pBins).upperShare ?? 0) > 0.45);

// Levels proxy labeled, never dressed as bins
ok('levels poc top = P proxy', shapeFromLevels({ poc: 110, vah: 112, val: 100 }).shape === 'p_shape'
  && shapeFromLevels({ poc: 110, vah: 112, val: 100 }).shapeSource === 'levels_proxy');
ok('levels poc bottom = B proxy', shapeFromLevels({ poc: 102, vah: 112, val: 100 }).shape === 'b_shape');
ok('levels poc middle strong = D proxy', shapeFromLevels({ poc: 106, vah: 112, val: 100, pocStrength: 9 }).shape === 'd_shape');
ok('levels poc middle weak = thin proxy', shapeFromLevels({ poc: 106, vah: 112, val: 100, pocStrength: 2 }).shape === 'thin');
ok('levels missing unknown', shapeFromLevels({}).shape === 'unknown');
ok('levels inverted VA unknown', shapeFromLevels({ poc: 106, vah: 100, val: 112 }).shape === 'unknown');

// Locations edge/middle/stem/gap/far-zone
ok('D middle location', shapeLocation('d_shape', 0.5) === 'middle');
ok('D edge top', shapeLocation('d_shape', 0.95) === 'edge_top');
ok('D edge bottom', shapeLocation('d_shape', 0.05) === 'edge_bottom');
ok('P far zone top', shapeLocation('p_shape', 0.8) === 'far_zone');
ok('P stem bottom', shapeLocation('p_shape', 0.2) === 'stem');
ok('B far zone bottom', shapeLocation('b_shape', 0.2) === 'far_zone');
ok('B stem top', shapeLocation('b_shape', 0.8) === 'stem');
ok('double gap at valley', shapeLocation('double_distribution', 0.5, 0.5) === 'gap');
ok('double far zone at belly', shapeLocation('double_distribution', 0.85, 0.5) === 'far_zone');
ok('location unknown without price', shapeLocation('d_shape', null) === 'unknown');

// Alignment reel rules
ok('D long bottom edge aligned', shapeAlignment({ shape: 'd_shape', location: 'edge_bottom', direction: 'long' }).alignment === 'aligned');
ok('D short bottom edge opposed', shapeAlignment({ shape: 'd_shape', location: 'edge_bottom', direction: 'short' }).alignment === 'opposed');
ok('D short top edge aligned', shapeAlignment({ shape: 'd_shape', location: 'edge_top', direction: 'short' }).alignment === 'aligned');
ok('D middle never enter', shapeAlignment({ shape: 'd_shape', location: 'middle', direction: 'long' }).alignment === 'never_enter');
ok('P long belly aligned', shapeAlignment({ shape: 'p_shape', location: 'far_zone', direction: 'long' }).alignment === 'aligned');
ok('P stem never enter', shapeAlignment({ shape: 'p_shape', location: 'stem', direction: 'long' }).alignment === 'never_enter');
ok('B short belly aligned', shapeAlignment({ shape: 'b_shape', location: 'far_zone', direction: 'short' }).alignment === 'aligned');
ok('B stem never enter', shapeAlignment({ shape: 'b_shape', location: 'stem', direction: 'short' }).alignment === 'never_enter');
ok('double gap never enter', shapeAlignment({ shape: 'double_distribution', location: 'gap', direction: 'long', priceFrac: 0.5, valleyFrac: 0.5 }).alignment === 'never_enter');
ok('double long from lower belly aligned', shapeAlignment({ shape: 'double_distribution', location: 'far_zone', direction: 'long', priceFrac: 0.2, valleyFrac: 0.5 }).alignment === 'aligned');
ok('double short from upper belly aligned', shapeAlignment({ shape: 'double_distribution', location: 'far_zone', direction: 'short', priceFrac: 0.8, valleyFrac: 0.5 }).alignment === 'aligned');
const thinCt = shapeAlignment({ shape: 'thin', location: 'middle', direction: 'short', trend: 'up' });
ok('thin countertrend flagged opposed', thinCt.thinCountertrend && thinCt.alignment === 'opposed');
const thinWith = shapeAlignment({ shape: 'thin', location: 'middle', direction: 'long', trend: 'up' });
ok('thin with-trend aligned no flag', !thinWith.thinCountertrend && thinWith.alignment === 'aligned');
ok('thin unknown trend unknown alignment', shapeAlignment({ shape: 'thin', location: 'middle', direction: 'long' }).alignment === 'unknown');
ok('unknown direction unknown', shapeAlignment({ shape: 'd_shape', location: 'edge_bottom', direction: 'unknown' }).alignment === 'unknown');

// Pack builder
const pack = vpShapePack({ lane: 'fx', direction: 'long', price: 101, bins: dBins, profileHigh: 112, profileLow: 100 });
ok('pack D edge_bottom aligned', pack.shape === 'd_shape' && pack.location === 'edge_bottom' && pack.alignment === 'aligned');
ok('pack fx proxy quality', pack.laneQuality === 'proxy-volume');
const packBare = vpShapePack({ lane: 'sol', direction: 'long' });
ok('pack bare unknown honest', packBare.shape === 'unknown' && packBare.alignment === 'unknown');
ok('pack sol dex caution', packBare.laneQuality === 'dex_wash_thin_caution');

// Candidate stamp integration: every lane stamps the pack pre-gate
ok('pack registered', (STAMP_PACKS as readonly string[]).includes('volume_profile_shapes'));
for (const lane of ['fx', 'kalshi_perp', 'crypto', 'sol']) {
  const st = buildCandidateStamp({
    userId: 1, lane, symbol: 'TEST', direction: 'long', disposition: 'blocked', bindingGate: 'mtf_skip',
    entry: 101, context: { volumeProfile: { poc: 106, vah: 112, val: 100, bins: dBins, profileHigh: 112, profileLow: 100 } },
  });
  ok(`stamp ${lane} shape known`, st.packs.volume_profile_shapes.shape === 'd_shape'
    && st.knownPacks.includes('volume_profile_shapes' as any));
}
const stBare = buildCandidateStamp({ userId: 1, lane: 'fx', symbol: 'EURUSD', direction: 'long', disposition: 'entered' });
ok('stamp bare shape unknown not known-pack', stBare.packs.volume_profile_shapes.shape === 'unknown'
  && !stBare.knownPacks.includes('volume_profile_shapes' as any));

// Indicator bins flow
const candles = Array.from({ length: 60 }, (_, i) => ({
  h: 110 + Math.sin(i / 5), l: 100 + Math.sin(i / 5), c: 105 + Math.sin(i / 5), v: 100 + i,
}));
const vp = computeTrueVolumeProfile(candles as any);
ok('indicator bins present', !!vp && Array.isArray(vp.bins) && vp.bins.length === 50);
ok('indicator bins sum ~1', !!vp && Math.abs(vp.bins.reduce((a, b) => a + b, 0) - 1) < 0.02);
ok('indicator profile range', !!vp && vp.profileHigh > vp.profileLow);

// Health + floors + wiring pins
const health = volumeProfileShapesHealth();
ok('health enabled floors 30/50', health.enabled && health.floors.cell === 30 && health.floors.arm === 50);
ok('floors const', VP_SHAPES_FLOORS.cell === 30 && VP_SHAPES_FLOORS.arm === 50);
const routes = readFileSync('server/routes.ts', 'utf8');
ok('route view wired', routes.includes("view || '') === 'volume-profile-shapes'"));
ok('health wired', routes.includes('volumeProfileShapesHealth'));
const explainers = readFileSync('shared/guards-explainers.ts', 'utf8');
ok('explainer present all engines', explainers.includes('id: "volume-profile-shapes"'));
const page = readFileSync('client/src/pages/guards-trails.tsx', 'utf8');
ok('panel wired per lane', page.includes('VolumeProfileShapesPanel lane={lane}'));
const sw = readFileSync('client/public/sw.js', 'utf8');
ok('SW v457', sw.includes('vedd-v460'));
// Safety pins: pack never touches gates/88/live
const svc = readFileSync('server/services/volume-profile-shapes.ts', 'utf8');
ok('kill switch present', svc.includes('VOLUME_PROFILE_SHAPES'));
ok('no live flag flips in service', !/auto_trade|is_active|ENABLE_KALSHI|POLYMARKET_LOOPS/.test(svc));

console.log(`volume-profile-shapes: ${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
