// Checks for kalshi-15m-shadow pure signal + grading math.
// Run: npx tsx scripts/check-kalshi-15m-shadow.ts
import assert from 'node:assert';
import {
  momentum15mScore, momentum15mSignal, volumeProfile15mSignal,
  summarizeKalshi15m, type Bar15m,
} from '../server/services/kalshi-15m-shadow';

const bar = (i: number, c: number, v = 100): Bar15m =>
  ({ t: i * 900_000, o: c, h: c * 1.001, l: c * 0.999, c, v });

// TOP score formula: 1.2% move = 70 floor, 3% saturates at 100.
assert.equal(momentum15mScore(1.2), 70);
assert.equal(momentum15mScore(3), 100);
assert.equal(momentum15mScore(0), 50);

// momentum_15m: +2% over trailing 16 bars signals long; flat does not.
const up = Array.from({ length: 20 }, (_, i) => bar(i, i < 4 ? 100 : 102));
assert.deepEqual(momentum15mSignal(up, 70)?.direction, 'long');
const flat = Array.from({ length: 20 }, (_, i) => bar(i, 100));
assert.equal(momentum15mSignal(flat, 70), null);
const down = Array.from({ length: 20 }, (_, i) => bar(i, i < 4 ? 100 : 98));
assert.equal(momentum15mSignal(down, 70)?.direction, 'short');
assert.equal(momentum15mSignal(up.slice(0, 10), 70), null); // not enough bars

// volume_profile_15m: price breaks above value area on rising volume.
const vpBars: Bar15m[] = [];
for (let i = 0; i < 93; i++) vpBars.push(bar(i, 100 + (i % 3) * 0.1, 100));
for (let i = 93; i < 96; i++) vpBars.push(bar(i, 103, 500));
assert.equal(volumeProfile15mSignal(vpBars, 70)?.direction, 'long');
assert.equal(volumeProfile15mSignal(flat.concat(flat, flat), 70), null);

// Grading: per pair + total, floors 30/50, R distance to +0.2 bar.
const rows = [
  ...Array.from({ length: 10 }, () => ({ strategy: 'momentum_15m', ticker: 'KXBTCPERP', rMultiple: 0.5, returnPct: 1 })),
  ...Array.from({ length: 5 }, () => ({ strategy: 'momentum_15m', ticker: 'KXETHPERP', rMultiple: -1, returnPct: -1 })),
  { strategy: 'opt_momentum', ticker: 'KXBTCPERP', rMultiple: 2, returnPct: 2 }, // TOP excluded
];
const { totals, perPair } = summarizeKalshi15m(rows);
const mom = totals.find((t) => t.strategy === 'momentum_15m')!;
assert.equal(mom.closes, 15);
assert.equal(mom.toCell, 15);
assert.equal(mom.toArm, 35);
assert.ok(Math.abs((mom.avgR ?? 0) - 0) < 1e-9);
assert.equal(mom.rShortOfBar, 0.2);
assert.equal(perPair.length, 2);
assert.equal(perPair[0].pair, 'KXBTCPERP');

console.log('check-kalshi-15m-shadow: all assertions passed');
