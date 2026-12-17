/**
 * Velotrade day-boundary fix (Dec 16) — checks.
 * Run: node --import tsx/esm scripts/check-velotrade-day-boundary.ts
 * Firm reset moves to 5 PM America/New_York Thu Dec 17 2026 (4 PM CT);
 * VEDD rolled prop days at UTC midnight (6 PM CT), bucketing 4-6 PM CT
 * closes into the wrong firm day. One shared helper now; pre-effective
 * closes keep legacy UTC buckets (no historical rewrite).
 */
import { readFileSync } from 'node:fs';
import { propTradingDayKey, PROP_DAY_BOUNDARY_EFFECTIVE_MS } from '../server/services/prop-trading-day';

let failures = 0, total = 0;
const check = (name: string, cond: boolean) => {
  total++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`); if (!cond) failures++;
};
const src = (p: string) => readFileSync(p, 'utf8');
const k = (iso: string) => propTradingDayKey(new Date(iso));

// A. boundary behavior (EST, UTC-5)
check('A1 effective = Dec17 22:00Z', PROP_DAY_BOUNDARY_EFFECTIVE_MS === Date.UTC(2026, 11, 17, 22, 0, 0));
check('A2 Dec17 4:59PM ET still Dec17 day', k('2026-12-17T21:59:00Z') === '2026-12-17');
check('A3 Dec17 5:00PM ET starts Dec18 day', k('2026-12-17T22:00:00Z') === '2026-12-18');
check('A4 Dec17 5:30PM ET (4:30 CT gap close) -> Dec18, not UTC Dec17', k('2026-12-17T22:30:00Z') === '2026-12-18');
check('A5 Dec18 6:30PM ET already Dec19 firm day (old UTC bucket said Dec18)', k('2026-12-18T23:30:00Z') === '2026-12-19');
check('A6 Dec18 noon ET -> Dec18', k('2026-12-18T17:00:00Z') === '2026-12-18');
check('A7 Dec18 5PM ET -> Dec19', k('2026-12-18T22:00:00Z') === '2026-12-19');
// B. DST (EDT, UTC-4): Jul 1 2027 5PM ET = 21:00Z
check('B1 summer 4:59PM EDT -> same day', k('2027-07-01T20:59:00Z') === '2027-07-01');
check('B2 summer 5:00PM EDT -> next day', k('2027-07-01T21:00:00Z') === '2027-07-02');
// C. no historical rewrite
check('C1 Dec16 5:30PM ET close keeps legacy UTC bucket Dec16', k('2026-12-16T22:30:00Z') === '2026-12-16');
check('C2 Dec14 win evening keeps UTC bucket', k('2026-12-15T01:00:00Z') === '2026-12-15');
check('C3 invalid input falls back to a date key', /^\d{4}-\d{2}-\d{2}$/.test(propTradingDayKey('nope')));
// D. wiring: one helper everywhere it matters
const ledger = src('server/services/prop-firm-consistency.ts');
check('D1 ledger buckets via helper', ledger.includes('propTradingDayKey(d)') && ledger.includes('todayPropTradingDayKey()'));
const engine = src('server/services/live-trading-engine.ts');
check('D2 engine day keys via helper', (engine.match(/todayPropTradingDayKey\(\)/g) || []).length >= 8);
check('D3 engine restore buckets via helper', engine.includes('propTradingDayKey(new Date(r.closed_at))'));
check('D4 no UTC-midnight halt copy left in engine', !engine.includes('blocked until UTC midnight'));
const routes = src('server/routes.ts');
check('D5 routes bucketing + caps via helper', routes.includes('propTradingDayKey(_closedAt)') && routes.includes('todayPropTradingDayKey()'));
check('D6 sync paths via helper', src('server/services/tradelocker-sync.ts').includes('propTradingDayKey(_closedAt)')
  && src('server/services/dxtrade-sync.ts').includes('propTradingDayKey(closedAtDx)'));
check('D7 prop-daily brain today via helper', src('server/services/prop-pnl-brain.ts').includes('todayPropTradingDayKey()'));
check('D8 kill switch present', src('server/services/prop-trading-day.ts').includes("PROP_DAY_BOUNDARY_ET !== 'off'"));
check('D9 SW v385 (prop-confirm parallel takes v384)', src('client/public/sw.js').includes("vedd-v385"));

console.log(`\n${total - failures}/${total} passed`);
if (failures) process.exit(1);
