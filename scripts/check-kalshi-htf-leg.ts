/**
 * Kalshi HTF leg fix (Dec 16) — checks.
 * Run: node --import tsx/esm scripts/check-kalshi-htf-leg.ts
 * Root cause pinned: H4 was re-fetched in a second per-ticker API call
 * swallowed to [] on failure -> htf leg null 122/133 grades after #207,
 * selective_pass_htf could never fire; NEUTRAL stamped false (opposed);
 * aggregateBars assumed 1-min input so hourly x4 never aggregated.
 * Shadow only; no live/pool/sizing/mastery change.
 */
import { readFileSync } from 'node:fs';
import { htfAlignedOf, h4ClosesFromHourly, confluenceScore, selectiveGateDecision } from '../server/services/win-mind';
import { aggregateBars, type PerpBar } from '../server/services/kalshi-perps';

let failures = 0, total = 0;
const check = (name: string, cond: boolean) => {
  total++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`); if (!cond) failures++;
};
const src = (p: string) => readFileSync(p, 'utf8');

// A. alignment leg honest tri-state
check('A1 BULLISH+long aligned', htfAlignedOf('BULLISH', 'long') === true);
check('A2 BEARISH+short aligned', htfAlignedOf('BEARISH', 'short') === true);
check('A3 BEARISH+long opposed', htfAlignedOf('BEARISH', 'long') === false);
check('A4 NEUTRAL is null, not opposed', htfAlignedOf('NEUTRAL', 'long') === null && htfAlignedOf('NEUTRAL', 'short') === null);
check('A5 unknown/null trend is null', htfAlignedOf(null, 'long') === null && htfAlignedOf(undefined, 'short') === null);

// B. H4 derivation from fetched H1 bars (80 hourly -> 20 H4 closes)
const hourly = Array.from({ length: 80 }, (_, i) => 100 + i);
const h4 = h4ClosesFromHourly(hourly);
check('B1 80 hourly closes -> 20 H4 closes', h4.length === 20);
check('B2 anchored on latest bar', h4[h4.length - 1] === 179 && h4[0] === 103);
check('B3 40 hourly -> 10 H4 (trendOf slow-EMA floor met)', h4ClosesFromHourly(hourly.slice(0, 40)).length === 10);

// C. aligned leg alone reaches conf 2 (signal+HTF, plan leg still null at
//    gate) and passes selective gate on regime mismatch — the #207 intent
const conf = confluenceScore({ viaPlan: null, htfAligned: htfAlignedOf('BULLISH', 'long'), direction: 'long', fundingRate: null });
check('C1 signal+HTF = conf 2 with plan/funding null', conf.score === 2 && conf.legs.plan === null);
check('C2 selective pass on momentum-in-range mismatch',
  selectiveGateDecision({ family: 'momentum', regime: 'range', htfAligned: true, confluence: conf.score, spreadBlock: false }).reason === 'selective_pass_htf');
const confNeutral = confluenceScore({ viaPlan: null, htfAligned: htfAlignedOf('NEUTRAL', 'long'), direction: 'long', fundingRate: null });
check('C3 neutral HTF alone stays conf 1 (no free pass)', confNeutral.score === 1);

// D. aggregateBars hourly input really aggregates
const bar = (t: number, c: number): PerpBar => ({ t, o: c, h: c, l: c, c, v: 1, bid: { o: c, h: c, l: c, c }, ask: { o: c, h: c, l: c, c }, openInterest: 0 });
const hourlyBars = Array.from({ length: 8 }, (_, i) => bar(i * 3_600_000, 100 + i));
check('D1 8 hourly bars x4 -> 2 buckets', aggregateBars(hourlyBars, 4, 60).length === 2);
check('D2 bucket close is last hour close', aggregateBars(hourlyBars, 4, 60)[1].c === 107);
check('D3 1-min default unchanged', aggregateBars(hourlyBars.map((b, i) => bar(i * 60_000, 100 + i)), 4).length === 2);

// E. wiring pins
const shadow = src('server/services/kalshi-stock-shadow.ts');
check('E1 lane derives H4 from fetched H1 bars', shadow.includes('h4ClosesFromHourly(h1Bars.map'));
check('E2 no second hourly-candle fetch for H4', !shadow.includes("getPerpCandles(mkt.ticker, 60, 60 * 60)"));
check('E3 lane uses tri-state htfAlignedOf', shadow.includes('const aligned0 = htfAlignedOf') && shadow.includes('htfAlignedOf(h4Trend, sig.direction)'));
check('E4 SW bumped v383', src('client/public/sw.js').includes("vedd-v383"));

console.log(`\n${total - failures}/${total} passed`);
if (failures) process.exit(1);
