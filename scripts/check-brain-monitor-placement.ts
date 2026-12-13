/**
 * check-brain-monitor-placement.ts — Brain Monitor placement
 * (Dec 13, 2026; Chris: timeframe to ready for real profits must be
 * front and center — Vault Home + Brain page, not buried on Kalshi).
 *
 * A. Vault Home renders BrainRoadCard.
 * B. Brain page (kalshi-brain) renders full BrainMonitorPanel.
 * C. Kalshi page panel kept.
 * D. Card copy: road to real profits, % to live, stage, timeframe
 *    estimate labeled honest, top needed, tap → full monitor.
 *    No profit promises.
 * E. SW bumped v355.
 *
 * Run: npx tsx scripts/check-brain-monitor-placement.ts
 */
import { readFileSync } from 'fs';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${detail}`); }
}
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const panel = read('client/src/components/brain-monitor-panel.tsx');
const vault = read('client/src/pages/vault-home.tsx');
const brain = read('client/src/pages/kalshi-brain.tsx');
const kalshi = read('client/src/pages/kalshi.tsx');
const sw = read('client/public/sw.js');

console.log('A. Vault Home card');
check('vault imports BrainRoadCard', vault.includes('BrainRoadCard'));
check('vault renders <BrainRoadCard', vault.includes('<BrainRoadCard'));

console.log('B. Brain page full panel');
check('brain page imports BrainMonitorPanel', brain.includes('BrainMonitorPanel'));
check('brain page renders <BrainMonitorPanel', brain.includes('<BrainMonitorPanel'));
check('panel has brain-monitor anchor', panel.includes('id="brain-monitor"'));

console.log('C. Kalshi page kept');
check('kalshi still renders panel', kalshi.includes('<BrainMonitorPanel'));

console.log('D. Card copy + data');
check('exports BrainRoadCard', panel.includes('export function BrainRoadCard'));
check('headline road to real profits', panel.includes("Your brain's road to real profits"));
check('per-engine % to live', panel.includes('% to live'));
check('stage badge from ladder', panel.includes('LADDER.find'));
check('timeframe etaLabel shown', panel.includes('etaLabel'));
check('top needed shown', panel.includes('needed[0]'));
check('tap opens full monitor', panel.includes('/kalshi-brain#brain-monitor'));
check('estimate labeled, no promise', panel.includes('not a promise'));
check('no profit guarantee copy', !/guaranteed profit|will make you|promise of profit/i.test(panel));

console.log('E. SW');
check('SW bumped v355', sw.includes("CACHE_VERSION = 'vedd-v355'"));

console.log(`\n${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
