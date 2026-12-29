/** Guards lane separation checks (Dec 29, 2026).
 * Every Guards panel under an engine tab must fetch lane-filtered counts;
 * no all-lane aggregate under a tab. Static source checks (no DB).
 * Run: node --import tsx/esm scripts/check-guards-lane-separation.ts */
import { readFileSync } from 'fs';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { if (cond) pass++; else { fail++; console.error(`FAIL: ${name}`); } };
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const page = read('client/src/pages/guards-trails.tsx');
const panel = read('client/src/components/engine-safeguards-panel.tsx');
const routes = read('server/routes.ts');

// Page: every section panel receives the selected lane.
for (const id of ['candidate-stamps', 'blueprint', 'watchdog', 'ruler', 'gold-aplus', 'london-macro',
  'volume-delta', 'volume-profile-shapes', 'lvn-gamma-tpo', 'vwap', 'smc', 'direction-entry', 'hy41']) {
  ok(`page passes lane: ${id}`, new RegExp(`"${id}": \\(lane\\) =>`).test(page) || new RegExp(`${id}: \\(lane\\) =>`).test(page));
}
ok('asian FX-only section', page.includes('"asian-shadow": () => <AsianShadowPanel />'));
ok('trail study off FX tab', !/fx: \(\) => \(<>[\s\S]*?<TrailStudyPanel/.test(page.split('kalshi_perp:')[0].split('ENGINE_EXTRA')[1] ?? ''));
ok('trail study sol tab', page.includes('<TrailStudyPanel lane="sol" />'));
ok('trail study crypto tab', page.includes('<TrailStudyPanel lane="crypto" />'));
ok('trail brain fx+kalshi tabs', page.includes('<TrailBrainPanel lane="fx" />') && page.includes('<TrailBrainPanel lane="kalshi_perp" />'));
ok('polymarket stopped separate', page.includes('guards-polymarket-stopped'));

// Client panels: lane in queryKey, LaneTag visible.
for (const view of ['watchdog-split', 'ruler-audit', 'gold-aplus', 'london-macro', 'volume-profile',
  'lvn-gamma-flow', 'vwap-band', 'smc-confluence', 'direction-entry', 'hy41-shadow', 'candidate-stamps',
  'volume-profile-shapes', 'blueprint', 'trails']) {
  ok(`queryKey lane: ${view}`, panel.includes(`view=${view}&days=90\${lane ? \`&lane=\${lane}\` : ""}`));
}
ok('guard events engine filter', (panel.match(/&engine=\$\{lane\}/g) ?? []).length >= 4);
ok('LaneTag rendered', (panel.match(/<LaneTag /g) ?? []).length >= 15);
ok('asian FX-only tag', panel.includes('Asian shadow is an FX-only lane'));
ok('no all-lane deduped count line', !panel.includes('Kalshi {v.counts.kalshiPerp} · crypto'));
ok('top strategies lane filtered', panel.includes('filter((e) => !lane || e === lane)'));
ok('trail brain lane filtered', panel.includes('brainGroups') && panel.includes('brainDecisions'));
ok('trail guards lane filtered', panel.includes('c.engine === lane') && panel.includes('g.engine === lane'));
ok('bulk promote hidden under lane', panel.includes('fresh.length > 0 && !lane'));

// Server routes pass lane through.
for (const fn of ['getWatchdogSplit', 'getShadowGateCalibration', 'getRulerAudit', 'getGoldAplus',
  'getLondonMacro', 'getVolumeProfile', 'getVwapBand', 'getSmcConfluence', 'getLvnGammaFlow',
  'getCandidateStamps', 'getDirectionEntry', 'getHy41Shadow', 'trailStudyReport']) {
  ok(`route lane: ${fn}`, new RegExp(`${fn}\\(.*req\\.query\\.lane`).test(routes));
}
ok('route engine: rates/counterfactuals/recent',
  (routes.match(/req\.query\.engine \|\| req\.query\.lane/g) ?? []).length >= 3);

// Server services accept lane + report laneApplicable.
const services: Record<string, string> = {
  'watchdog-split': 'getWatchdogSplit', 'ruler-audit': 'getRulerAudit', 'gold-aplus': 'getGoldAplus',
  'london-macro': 'getLondonMacro', 'volume-profile-exhaustion': 'getVolumeProfile',
  'vwap-band-exhaustion': 'getVwapBand', 'smc-confluence': 'getSmcConfluence',
  'lvn-gamma-flow': 'getLvnGammaFlow', 'direction-entry': 'getDirectionEntry',
  'hy41-shadow': 'getHy41Shadow', 'candidate-stamps': 'getCandidateStamps', 'trail-study': 'trailStudyReport',
};
for (const [file, fn] of Object.entries(services)) {
  const src = read(`server/services/${file}.ts`);
  ok(`service lane param: ${file}`, new RegExp(`${fn}\\([^)]*lane\\?`).test(src));
  ok(`service laneApplicable: ${file}`, src.includes('laneApplicable'));
}
const asian = read('server/services/asian-shadow.ts');
ok('asian report lane fx', asian.includes("lane: 'fx'") || asian.includes('lane: "fx"'));
const guardEvents = read('server/services/guard-events.ts');
ok('guard-events engine param', /recentGuardEvents\([^)]*engine\?/.test(guardEvents)
  && /guardFireRates\([^)]*engine\?/.test(guardEvents)
  && /guardCounterfactuals\([^)]*engine\?/.test(guardEvents));

console.log(`guards-lane-separation: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
