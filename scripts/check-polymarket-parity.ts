// Polymarket parity pins: buckets, gate warn/block, decay, starvation,
// monitor lane, live gate default-off wiring, venue selector.
import { readFileSync } from 'fs';
import { aggregatePolymarketStats, evaluatePolymarketGate, polymarketDims, polyStarvationRelax } from '../server/services/polymarket-brain';
import { BRAIN_LANES, computeMastery } from '../server/services/brain-self-teaching';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { cond ? pass++ : (fail++, console.error('FAIL', name)); };
const now = Date.now();
const rows = (dim: string, val: string, net: number, n: number, ageMs = 0) =>
  Array.from({ length: n }, () => ({ dims: { [dim]: val }, netPct: net, closedAtMs: now - ageMs }));

// avoid bucket specific dim hard-blocks
let buckets = aggregatePolymarketStats(rows('score_band', 'score70-80', -5, 20), now);
ok('avoid verdict', buckets[0].verdict === 'avoid');
let gate = evaluatePolymarketGate({ score_band: 'score70-80', side: 'buy' }, buckets);
ok('specific hard block', gate.blocked && !gate.warned);
// generic dim warn-only
buckets = aggregatePolymarketStats(rows('side', 'buy', -5, 20), now);
gate = evaluatePolymarketGate({ side: 'buy' }, buckets);
ok('generic warn only', !gate.blocked && gate.warned);
// favor + learning
ok('favor', aggregatePolymarketStats(rows('hourEt', '08-12ET', 3, 20), now)[0].verdict === 'favor');
ok('learning small n', aggregatePolymarketStats(rows('hourEt', '08-12ET', -9, 5), now)[0].verdict === 'learning');
// decay: stale confirmations expire
ok('decay to learning', aggregatePolymarketStats(rows('score_band', 'score80+', -5, 20, 30 * 86400000), now)[0].verdict === 'learning');
// dims + starvation
const d = polymarketDims({ side: 'BUY', entryProb: 55, score: 75, nowMs: now });
ok('dims', d.side === 'buy' && d.prob_band === 'prob50-65' && d.score_band === 'score70-80');
ok('starvation relax', polyStarvationRelax(null, now) === 10 && polyStarvationRelax(now, now) === 0);
// monitor lane + mastery
ok('lane registered', (BRAIN_LANES as string[]).includes('polymarket'));
const m = computeMastery('momentum', Array.from({ length: 60 }, (_, i) => ({ r: 0.5, closedAtMs: now - (60 - i) * 86400000 })), now, 'polymarket');
ok('mastery + checklist', m.stage === 'mastered' && m.game.needed.join(' ').includes('Polymarket'));
// wiring pins
const read = (f: string) => readFileSync(f, 'utf8');
ok('win-mind lane', read('server/services/win-mind.ts').includes("'polymarket'"));
ok('stage34 branch', read('server/services/brain-stage34.ts').includes("lane === 'polymarket'"));
ok('autonomous gate+outcome', read('server/services/polymarket-autonomous-engine.ts').includes('checkPolymarketEntry')
  && read('server/services/polymarket-autonomous-engine.ts').includes('polymarketLiveAllowed'));
ok('us gate+outcome', read('server/services/polymarket-us-engine.ts').includes('checkPolymarketEntry')
  && read('server/services/polymarket-us-engine.ts').includes('recordPolymarketOutcome'));
ok('venue selector both pages', read('client/src/pages/kalshi.tsx').includes('VenueSelector')
  && read('client/src/pages/polymarket-engine.tsx').includes('VenueSelector')
  && read('client/src/pages/polymarket-engine.tsx').includes('BrainMonitorPanel'));
ok('sw v425', read('client/public/sw.js').includes('vedd-v425'));
console.log(`check-polymarket-parity ${pass}/${pass + fail}`);
if (fail) process.exit(1);
