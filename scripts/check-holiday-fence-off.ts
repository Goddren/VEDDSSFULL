/**
 * Holiday fence UNDO — verification checks (Dec 23, 2026).
 *
 * Run:  node --import tsx/esm scripts/check-holiday-fence-off.ts
 *
 * Proves: default (env unset) fence is OFF and never fences any date,
 * including Dec 24–25 + Dec 31–Jan 1 CT; HOLIDAY_FENCE=off also off;
 * only explicit HOLIDAY_FENCE=on re-arms and fences those CT dates.
 */
import { holidayFenceState, isHolidayFenced } from '../server/services/holiday-fence';

let pass = 0;
let fail = 0;
function check(name: string, cond: boolean) {
  if (cond) { pass++; console.log(`  ok  ${name}`); }
  else { fail++; console.log(`FAIL  ${name}`); }
}

// Instants pinned in UTC; CT = UTC-6 in Dec/Jan (CST).
const cases: Array<[string, string]> = [
  ['2026-12-24', '2026-12-24T18:00:00Z'], // Dec 24 noon CT
  ['2026-12-25', '2026-12-25T18:00:00Z'],
  ['2026-12-31', '2026-12-31T18:00:00Z'],
  ['2027-01-01', '2027-01-01T18:00:00Z'],
  ['2026-12-23', '2026-12-24T05:59:00Z'], // Dec 23 11:59 PM CT
  ['2026-12-26', '2026-12-26T18:00:00Z'],
];

delete process.env.HOLIDAY_FENCE;
for (const [ct, iso] of cases) {
  const s = holidayFenceState(new Date(iso));
  check(`default unset ${ct}: ctDate matches`, s.ctDate === ct);
  check(`default unset ${ct}: enabled=false fenced=false`, !s.enabled && !s.fenced && !isHolidayFenced(new Date(iso)));
}
check('default label says OFF', holidayFenceState(new Date(cases[0][1])).label.includes('Holiday fence OFF'));

process.env.HOLIDAY_FENCE = 'off';
for (const [ct, iso] of cases) {
  check(`HOLIDAY_FENCE=off ${ct}: not fenced`, !isHolidayFenced(new Date(iso)));
}

process.env.HOLIDAY_FENCE = 'on';
for (const [ct, iso] of cases) {
  const shouldFence = ['2026-12-24', '2026-12-25', '2026-12-31', '2027-01-01'].includes(ct);
  check(`HOLIDAY_FENCE=on ${ct}: fenced=${shouldFence}`, isHolidayFenced(new Date(iso)) === shouldFence);
}

delete process.env.HOLIDAY_FENCE;
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
