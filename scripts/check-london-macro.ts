/**
 * London Macro shadow pack — verification checks.
 * Run: node --import tsx/esm scripts/check-london-macro.ts
 * Pure logic + wiring pins; no DB.
 */
import { readFileSync } from 'fs';
import {
  MACRO_WINDOWS, MACRO_MIN_ARM, MACRO_MIN_CELL, londonMacroOn,
  etMinutes, macroWindowAt, asiaRangeStamp, noSweepCohort, nyFollowThrough,
} from '../server/services/london-macro';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { if (cond) pass++; else { fail++; console.error(`FAIL: ${name}`); } };

ok('8 macro windows', MACRO_WINDOWS.length === 8);
ok('floors 30/50', MACRO_MIN_CELL === 30 && MACRO_MIN_ARM === 50);
ok('kill switch default on', londonMacroOn() === (process.env.LONDON_MACRO !== 'off'));

// ET conversion: Dec (EST, UTC-5) 07:45Z = 2:45 AM ET inside London macro
ok('etMinutes EST', etMinutes('2026-12-25T07:45:00Z') === 2 * 60 + 45);
// Jul (EDT, UTC-4) 06:45Z = 2:45 AM ET — DST aware
ok('etMinutes EDT', etMinutes('2026-07-15T06:45:00Z') === 2 * 60 + 45);
ok('etMinutes invalid null', etMinutes('nope') === null && etMinutes(null) === null);

ok('london macro window', macroWindowAt('2026-12-25T07:45:00Z').window === 'london_macro_0233');
ok('london macro phase', macroWindowAt('2026-12-25T07:45:00Z').phase === 'in_macro');
ok('window start inclusive 2:33', macroWindowAt('2026-12-25T07:33:00Z').window === 'london_macro_0233');
ok('window end exclusive 3:00', macroWindowAt('2026-12-25T08:00:00Z').window === 'outside_macro');
ok('second macro 4:03', macroWindowAt('2026-12-25T09:10:00Z').window === 'london_macro_0403');
ok('ny macro 9:50', macroWindowAt('2026-12-25T14:55:00Z').window === 'ny_macro_0950');
ok('asia phase pre-london', macroWindowAt('2026-12-25T05:00:00Z').phase === 'asia_pre_london');
ok('ny phase', macroWindowAt('2026-12-25T15:30:00Z').phase === 'new_york');
ok('unknown stamp honest', macroWindowAt(null).window === 'unknown');

// Asia / midnight stamps
const sweepLow = asiaRangeStamp({ price: 1.09, asiaHigh: 1.11, asiaLow: 1.10, midnightOpen: 1.105 });
ok('sweep low position', sweepLow.asiaPosition === 'below_asia_low' && sweepLow.sweepSide === 'sweep_low');
ok('sweep low discount', sweepLow.vsMidnight === 'discount');
ok('sweep low = ny bias long', sweepLow.nyBias === 'ny_bias_long');
const sweepHigh = asiaRangeStamp({ price: 1.12, asiaHigh: 1.11, asiaLow: 1.10, midnightOpen: 1.105 });
ok('sweep high = ny bias short', sweepHigh.sweepSide === 'sweep_high' && sweepHigh.nyBias === 'ny_bias_short');
ok('sweep high premium', sweepHigh.vsMidnight === 'premium');
const wrongSide = asiaRangeStamp({ price: 1.09, asiaHigh: 1.11, asiaLow: 1.10, midnightOpen: 1.08 });
ok('sweep low in premium unconfirmed', wrongSide.nyBias === 'sweep_unconfirmed');
const inside = asiaRangeStamp({ price: 1.105, asiaHigh: 1.11, asiaLow: 1.10, midnightOpen: 1.105 });
ok('inside range no sweep', inside.asiaPosition === 'inside_asia_range' && inside.sweepSide === 'no_sweep' && inside.nyBias === 'no_sweep');
ok('at midnight', inside.vsMidnight === 'at_midnight');
const bare = asiaRangeStamp({ price: 1.10 });
ok('missing levels unknown never no-sweep', bare.sweepSide === 'unknown' && bare.nyBias === 'unknown' && bare.vsMidnight === 'unknown');
ok('explicit sweep flag wins', asiaRangeStamp({ price: 1.105, asiaHigh: 1.11, asiaLow: 1.10, midnightOpen: 1.11, sweptLow: true }).sweepSide === 'sweep_low');
ok('sweep both unconfirmed', asiaRangeStamp({ sweptHigh: true, sweptLow: true }).nyBias === 'sweep_unconfirmed');

// no-sweep cohort timing
const after3 = macroWindowAt('2026-12-25T08:30:00Z'); // 3:30 ET
ok('no sweep by 3 = no-trade cohort', noSweepCohort(after3, inside) === 'no_sweep_by_0300_no_trade');
const before3 = macroWindowAt('2026-12-25T07:00:00Z'); // 2:00 ET
ok('no sweep yet window open', noSweepCohort(before3, inside) === 'no_sweep_yet_window_open');
ok('unknown levels cohort unknown', noSweepCohort(after3, bare) === 'sweep_unknown');

// NY follow-through
ok('long with long bias', nyFollowThrough('BUY', 'ny_bias_long') === 'with_ny_bias');
ok('short against long bias', nyFollowThrough('SELL', 'ny_bias_long') === 'against_ny_bias');
ok('short with short bias', nyFollowThrough('SELL', 'ny_bias_short') === 'with_ny_bias');
ok('traded no-sweep day', nyFollowThrough('BUY', 'no_sweep') === 'traded_no_sweep_day');
ok('follow unknown honest', nyFollowThrough('BUY', 'unknown') === 'unknown' && nyFollowThrough('', 'ny_bias_long') === 'unknown');

// wiring pins
const routes = readFileSync('server/routes.ts', 'utf8');
ok('route view london-macro', routes.includes("view || '') === 'london-macro'"));
ok('health londonMacro', routes.includes('londonMacro'));
const panel = readFileSync('client/src/components/engine-safeguards-panel.tsx', 'utf8');
ok('panel LondonMacroPanel', panel.includes('LondonMacroPanel') && panel.includes('london-macro-panel'));
const page = readFileSync('client/src/pages/guards-trails.tsx', 'utf8');
ok('page mounts panel', page.includes('<LondonMacroPanel lane={lane} />'));
const svc = readFileSync('server/services/london-macro.ts', 'utf8');
ok('kill switch LONDON_MACRO', svc.includes("process.env.LONDON_MACRO !== 'off'"));
ok('no live flip in svc', !/auto_trade|ENABLE_|is_active\s*=/.test(svc));
ok('kalshi stamp-only noted', svc.includes('stamp-only'));

console.log(`check-london-macro: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
