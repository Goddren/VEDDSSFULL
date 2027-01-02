import assert from 'node:assert';
import {
  passesFastExitGate, newFastExitState, fastExitStep,
  fastExitBlendGain, fastExitCostPct, FAST_EXIT_TIME_STOP_SEC,
} from '../server/services/sol-fast-exit';

const good = {
  priceChange1h: 5, priceChange24h: -5, volume24h: 120000, liquidity: 60000,
  txnsH1: { buys: 80, sells: 20 }, txns24h: { buys: 400, sells: 300 },
};
assert.equal(passesFastExitGate(good), true, 'sweep+burst passes');
assert.equal(passesFastExitGate({ ...good, liquidity: 10000 }), false, 'thin liquidity blocked');
assert.equal(passesFastExitGate({ ...good, priceChange1h: -3 }), false, 'still falling blocked');
assert.equal(passesFastExitGate({ ...good, txnsH1: { buys: 22, sells: 18 } }), false, 'weak buy ratio blocked');
assert.equal(passesFastExitGate({ ...good, txns24h: { buys: 2000, sells: 1500 } }), false, 'no burst blocked');
assert.equal(passesFastExitGate({ ...good, priceChange24h: 40 }), false, 'extended blocked');

// Ladder: R=10 → bank at +5, +10; trail remainder.
const st = newFastExitState();
let step = fastExitStep(st, 6, 20, 10);
assert.equal(step.action, 'hold'); assert.equal(st.banked.length, 1);
step = fastExitStep(st, 12, 40, 10);
assert.equal(step.action, 'hold'); assert.equal(st.banked.length, 2);
// Peak 12, floor max(12-5, 0)=7 → exit at 6.5, blend = (6+12)/3 + 6.5/3
step = fastExitStep(st, 6.5, 60, 10);
assert.equal(step.action, 'exit'); assert.equal(step.reason, 'ladder_trail');
assert.ok(Math.abs(fastExitBlendGain(st, 6.5) - (18 / 3 + 6.5 / 3)) < 1e-9);
assert.equal(fastExitCostPct(st, 2), 4, 'two ladder sells double the cost');

// Time stop + stop.
const st2 = newFastExitState();
assert.equal(fastExitStep(st2, 1, FAST_EXIT_TIME_STOP_SEC, 10).reason, 'time_stop');
const st3 = newFastExitState();
assert.equal(fastExitStep(st3, -10, 10, 10).reason, 'stop');

console.log('sol fast-exit checks passed');
