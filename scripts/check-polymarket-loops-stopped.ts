// Polymarket loops stopped pins (Dec 24, 2026, Chris: "Stop Polymarket
// loops, keep data"): default OFF, POLYMARKET_LOOPS=on is the only
// re-enable, shadow/US/autonomous starts + manual scans gated, boot
// restore skips polymarket rows, health/paper-book/panel label honest,
// tables/data untouched (no deletes anywhere in the diff surface).
import { readFileSync } from 'fs';
import { polymarketLoopsEnabled, polymarketLoopsState, POLYMARKET_LOOP_NAMES } from '../server/services/polymarket-loops';
import { polymarketShadowEnabled } from '../server/services/polymarket-shadow';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { cond ? pass++ : (fail++, console.error('FAIL', name)); };
const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// ── switch matrix ──
const saved = process.env.POLYMARKET_LOOPS;
const savedLane = process.env.POLYMARKET_SHADOW_LANE;
delete process.env.POLYMARKET_LOOPS; delete process.env.POLYMARKET_SHADOW_LANE;
ok('unset = stopped', polymarketLoopsEnabled() === false && polymarketLoopsState().stopped === true);
ok('shadow off by default', polymarketShadowEnabled() === false);
for (const v of ['off', 'true', '1', 'yes', 'ON', '']) {
  process.env.POLYMARKET_LOOPS = v;
  ok(`POLYMARKET_LOOPS=${JSON.stringify(v)} still stopped`, polymarketLoopsEnabled() === false);
}
process.env.POLYMARKET_LOOPS = 'on';
ok('=on re-enables', polymarketLoopsEnabled() === true && polymarketLoopsState().stopped === false);
ok('shadow on when loops on + lane not off', polymarketShadowEnabled() === true);
process.env.POLYMARKET_SHADOW_LANE = 'off';
ok('lane kill switch still applies', polymarketShadowEnabled() === false);
delete process.env.POLYMARKET_SHADOW_LANE;
if (saved === undefined) delete process.env.POLYMARKET_LOOPS; else process.env.POLYMARKET_LOOPS = saved;
if (savedLane === undefined) delete process.env.POLYMARKET_SHADOW_LANE; else process.env.POLYMARKET_SHADOW_LANE = savedLane;

// ── label honesty ──
delete process.env.POLYMARKET_LOOPS;
const stopped = polymarketLoopsState();
ok('stopped label names hold + re-enable', /STOPPED/.test(stopped.label) && /Dec 24, 2026/.test(stopped.label) && /POLYMARKET_LOOPS=on/.test(stopped.label) && /data kept/.test(stopped.label));
ok('all three loops named', POLYMARKET_LOOP_NAMES.join(',') === 'polymarket-shadow,polymarket-us,polymarket-autonomous');
process.env.POLYMARKET_LOOPS = 'on';
ok('on label honest', /loops ON/.test(polymarketLoopsState().label));
delete process.env.POLYMARKET_LOOPS;

// ── wiring pins ──
const shadow = src('server/services/polymarket-shadow.ts');
ok('shadow start gated', shadow.includes('polymarketLoopsEnabled() && process.env.POLYMARKET_SHADOW_LANE'));
ok('shadow status carries loops', shadow.includes('loops, stopped: loops.stopped'));
const us = src('server/services/polymarket-us-engine.ts');
ok('us start refused while stopped', us.includes("if (!polymarketLoopsEnabled()) { console.log(`[PolymarketUS] start refused"));
ok('us manual scan refused', us.includes('manualPmUsScan') && us.includes('return { fired: false, reason: polymarketLoopsState().label }'));
const auto = src('server/services/polymarket-autonomous-engine.ts');
ok('autonomous start refused while stopped', auto.includes("if (!polymarketLoopsEnabled()) { console.log(`[Polymarket] start refused"));
ok('autonomous manual scan refused', auto.includes('return { fired: false, reason: polymarketLoopsState().label }'));
const idx = src('server/index.ts');
ok('boot restore skips polymarket rows', idx.includes("polymarketLoopsEnabled() && row.isPaperMode !== false && row.engine === 'polymarket'") && idx.includes("polymarketLoopsEnabled() && row.isPaperMode !== false && row.engine === 'polymarket-us'"));
ok('kalshi restore untouched', idx.includes("if (row.isPaperMode === true && row.engine === 'kalshi')"));
const routes = src('server/routes.ts');
ok('health polymarketLoops field', routes.includes('polymarketLoops: await'));
ok('paper-book loops + stopped note', routes.includes('loops.stopped') && routes.includes('Book below is the kept record'));
ok('status routes carry loops', (routes.match(/loops: polymarketLoopsState\(\)/g) ?? []).length >= 2);
const page = src('client/src/pages/polymarket.tsx');
ok('polymarket page stopped banner', page.includes('Polymarket loops STOPPED') && page.includes('book?.loops?.stopped'));
const eng = src('client/src/pages/polymarket-engine.tsx');
ok('engine page stopped banner', eng.includes('Polymarket loops STOPPED') && eng.includes('pmUsEngine?.loops?.stopped'));

// ── keep-data pins: no destructive writes introduced ──
// (polymarket-shadow.ts has a pre-existing 30-day cycle-diagnostics prune —
// not touched here; the new switch module itself writes nothing at all.)
ok('loops module: no DELETE/DROP/TRUNCATE/INSERT/UPDATE', !/\b(DELETE\s+FROM|DROP\s+TABLE|TRUNCATE|INSERT\s+INTO|UPDATE\s+\w+\s+SET)\b/i.test(src('server/services/polymarket-loops.ts')));
ok('us start refusal returns before persist', us.includes("start refused — ${polymarketLoopsState().label}`); return; }"));
ok('autonomous start refusal returns before persist', auto.includes("start refused — ${polymarketLoopsState().label}`); return; }"));

console.log(`check-polymarket-loops-stopped: ${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
