/**
 * FX TL Gate fix (Dec 17, 2026) — checks.
 * Run: node --import tsx/esm scripts/check-fx-tl-gate.ts
 * Audit pinned: brain session stats bucketed ai_trade_results by
 * created_at (import time) — all 40 reconciled TL rows landed in the
 * NY session, fabricating GBPJPY NY 33% WR (n=9) and blocking both
 * advisory rescues at Gate 2e. By closed_at: GBPJPY NY 60% n=5,
 * USDJPY NY n=0. Plus the basket slot burned on a downstream veto,
 * and prop_confirm rows carried no TL reason.
 * Fix: bucket by closed_at, release basket on downstream block,
 * stamp tl_gate_block. Thresholds (45% / min 8) untouched.
 */
import { readFileSync } from 'node:fs';
import { brainBucketDate, brainBucketHour, brainBucketDay } from '../server/services/brain-trade-time';
import {
  claimAdvisoryBasket, releaseAdvisoryBasket, advisoryBasketClaimed, _resetAdvisoryBasket,
} from '../server/services/fx-advisory-rescue';

let failures = 0, total = 0;
const check = (name: string, cond: boolean) => {
  total++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`); if (!cond) failures++;
};
const src = (p: string) => readFileSync(p, 'utf8');

// A. bucket by closed_at, created_at fallback only
// Import stamp from the audit: Dec 10 16:27 UTC (NY). Actual close in
// London hours must bucket London, not NY.
check('A1 closed_at wins over import created_at',
  brainBucketHour('2026-11-20T09:15:00Z', '2026-12-10T16:27:12Z') === 9);
check('A2 day from closed_at', brainBucketDay('2026-11-20T09:15:00Z', '2026-12-10T16:27:12Z') === 5); // Fri
check('A3 created_at fallback when closed null',
  brainBucketHour(null, '2026-12-10T16:27:12Z') === 16);
check('A4 created_at fallback when closed invalid',
  brainBucketHour('not-a-date', '2026-12-10T16:27:12Z') === 16);
check('A5 both missing -> null/0', brainBucketDate(null, null) === null && brainBucketHour(null, null) === 0);
check('A6 Date objects accepted',
  brainBucketHour(new Date('2026-11-20T14:00:00Z'), new Date('2026-12-10T16:27:12Z')) === 14);
check('A7 empty string closed falls back', brainBucketHour('', '2026-12-10T16:27:12Z') === 16);

// B. basket release on downstream block
_resetAdvisoryBasket();
check('B1 claim SELL', claimAdvisoryBasket(1, 'SELL', '2026-12-17'));
check('B2 second SELL refused while held', !claimAdvisoryBasket(1, 'SELL', '2026-12-17'));
check('B3 release exact claim', releaseAdvisoryBasket(1, 'SELL', '2026-12-17'));
check('B4 slot free after release', !advisoryBasketClaimed(1, 'SELL', '2026-12-17'));
check('B5 later eligible setup can claim', claimAdvisoryBasket(1, 'SELL', '2026-12-17'));
check('B6 release wrong day refused', !releaseAdvisoryBasket(1, 'SELL', '2026-12-18'));
check('B7 claim still held after wrong-day release', advisoryBasketClaimed(1, 'SELL', '2026-12-17'));
check('B8 release other user refused', !releaseAdvisoryBasket(2, 'SELL', '2026-12-17'));
check('B9 release NEUTRAL refused', !releaseAdvisoryBasket(1, 'NEUTRAL', '2026-12-17'));
check('B10 BUY slot independent of SELL release',
  claimAdvisoryBasket(1, 'BUY', '2026-12-17') && releaseAdvisoryBasket(1, 'SELL', '2026-12-17')
  && advisoryBasketClaimed(1, 'BUY', '2026-12-17'));

// C. wiring pins
const routes = src('server/routes.ts');
check('C1 brain buckets by closed_at', routes.includes('hour: brainBucketHour(t.closedAt, t.createdAt)')
  && routes.includes('day: brainBucketDay(t.closedAt, t.createdAt)'));
check('C2 old created_at bucketing gone', !routes.includes('hour: t.createdAt ? new Date(t.createdAt).getUTCHours()'));
check('C3 claim day/direction remembered', routes.includes('advisoryBasketDayKey') && routes.includes('advisoryBasketDirection'));
check('C4 release keys on zero TL fills (EA flag no longer holds slot)', routes.includes('shouldReleaseRescueBasket({') && routes.includes('tlOpenedTotal: _tlOpenedTotal'));
check('C5 release wired', routes.includes('releaseAdvisoryBasket('));
check('C6 TL opened total tracked', routes.includes('_tlOpenedTotal++'));
check('C7 downstream reason prefers TL/full gate', routes.includes('tlFullGatesBlocked && tlFullGateReason'));
check('C8 execution stamp wired (supersedes tl-block stamp)', routes.includes('stampPropConfirmExecution({'));
check('C9 thresholds untouched 45/min8', routes.includes('winRate < 45')
  && routes.includes('BRAIN_BLOCK_MIN_TRADES ?? 8'));
const prop = src('server/services/fx-prop-shadow.ts');
check('C10 prop terms carry tl_gate_block', prop.includes('tl_gate_block: null'));
check('C11 stamp merges tl_gate_block + gate_result', prop.includes("jsonb_build_object('tl_gate_block'")
  && prop.includes("gate_result = 'blocked:tl_gate'"));
check('C12 SW v389', src('client/public/sw.js').includes('vedd-v389'));

console.log(`\n${total - failures}/${total} passed`);
if (failures) process.exit(1);
