// Checks for kalshi-ensemble-voter pure vote/weight/grading math.
// Run: npx tsx scripts/check-kalshi-ensemble-voter.ts
import assert from 'node:assert';
import { ensembleWeight, ensembleVote, summarizeEnsemble, type StrategyRecord } from '../server/services/kalshi-ensemble-voter';

// Weights: insufficient whispers, proven-losing near-muted, bar-clearing loudest.
assert.equal(ensembleWeight(undefined), 0.25);
assert.equal(ensembleWeight({ closes: 8, avgR: 0.1, winRate: 0.62 }), 0.25);
assert.equal(ensembleWeight({ closes: 40, avgR: 0.1, winRate: 0.5 }), 0.5);
assert.equal(ensembleWeight({ closes: 82, avgR: -0.193, winRate: 0.463 }), 0.31); // TOP today: barely above whisper
assert.equal(ensembleWeight({ closes: 60, avgR: -0.5, winRate: 0.3 }), 0.1);
assert.equal(ensembleWeight({ closes: 60, avgR: 0.25, winRate: 0.45 }), 1.5);

const recs = new Map<string, StrategyRecord>([
  ['opt_momentum', { closes: 82, avgR: -0.193, winRate: 0.463 }],
  ['order_flow', { closes: 8, avgR: 0.103, winRate: 0.625 }],
  ['volume_profile_15m', { closes: 0, avgR: null, winRate: null }],
  ['orb', { closes: 4, avgR: -1.147, winRate: 0 }],
]);

// Three agreeing voters + HTF stamp leg fires long.
const fire = ensembleVote([
  { strategy: 'opt_momentum', direction: 'long', score: 80 },
  { strategy: 'order_flow', direction: 'long', score: 75 },
  { strategy: 'volume_profile_15m', direction: 'long', score: 70 },
  { strategy: 'composite_autonomous', direction: 'long', score: 90 }, // excluded, no double-count
], recs, [{ name: 'htf', direction: 'long', weight: 0.15 }]);
assert.equal(fire?.direction, 'long');
assert.equal(fire?.voters.length, 3);
assert.ok((fire?.score ?? 0) >= 55 && (fire?.score ?? 0) <= 90);

// Two voters never fire, however loud.
assert.equal(ensembleVote([
  { strategy: 'opt_momentum', direction: 'long', score: 100 },
  { strategy: 'order_flow', direction: 'long', score: 100 },
], recs), null);

// Split vote under 60% share does not fire.
assert.equal(ensembleVote([
  { strategy: 'opt_momentum', direction: 'long', score: 80 },
  { strategy: 'order_flow', direction: 'long', score: 75 },
  { strategy: 'volume_profile_15m', direction: 'long', score: 70 },
  { strategy: 'orb', direction: 'short', score: 90 },
  { strategy: 'breakout', direction: 'short', score: 90 },
  { strategy: 'structure', direction: 'short', score: 90 },
], recs), null);

// Three whispering insufficient strategies alone stay under the weight floor.
assert.equal(ensembleVote([
  { strategy: 'order_flow', direction: 'long', score: 70 },
  { strategy: 'volume_profile_15m', direction: 'long', score: 70 },
  { strategy: 'orb', direction: 'long', score: 70 },
], recs), null);

// Grading: total + per pair, delta vs TOP, floors 30/50.
const rows = [
  ...Array.from({ length: 10 }, () => ({ strategy: 'ensemble_voter', ticker: 'KXBTCPERP', rMultiple: 0.6, returnPct: 1 })),
  ...Array.from({ length: 5 }, () => ({ strategy: 'ensemble_voter', ticker: 'KXETHPERP', rMultiple: -1, returnPct: -1 })),
  ...Array.from({ length: 10 }, () => ({ strategy: 'opt_momentum', ticker: 'KXBTCPERP', rMultiple: -0.2, returnPct: -0.5 })),
];
const { total, perPair } = summarizeEnsemble(rows);
assert.equal(total.closes, 15);
assert.equal(total.toCell, 15);
assert.equal(total.toArm, 35);
assert.ok(Math.abs((total.avgR ?? 0) - (6 - 5) / 15) < 1e-9);
assert.ok(Math.abs((total.deltaVsTop ?? 0) - ((6 - 5) / 15 + 0.2)) < 0.001);
assert.equal(perPair[0].pair, 'KXBTCPERP');
assert.equal(summarizeEnsemble([]).total.deltaVsTop, null);

console.log('check-kalshi-ensemble-voter: all assertions passed');
