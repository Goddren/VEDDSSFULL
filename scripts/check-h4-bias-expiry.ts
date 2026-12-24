/**
 * H4 bias expiry — verification checks.
 * Run: node --import tsx/esm scripts/check-h4-bias-expiry.ts
 * Pure expiry matrix + wiring pins; no DB.
 */
import { readFileSync } from 'fs';
import { h4BiasExpired, H4_BIAS_MAX_AGE_MS, mtfEntryVerdict } from '../server/services/fx-guard-explore';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => {
  if (cond) { pass++; } else { fail++; console.error(`FAIL: ${name}`); }
};
const NOW = 1_800_000_000_000;
const H = 3600000;

ok('max age is 2h', H4_BIAS_MAX_AGE_MS === 2 * H);
ok('fresh 10m not expired', !h4BiasExpired(NOW - 10 * 60000, NOW));
ok('59m not expired', !h4BiasExpired(NOW - 59 * 60000, NOW));
ok('exactly 2h not expired', !h4BiasExpired(NOW - 2 * H, NOW));
ok('2h+1ms expired', h4BiasExpired(NOW - 2 * H - 1, NOW));
ok('5h expired', h4BiasExpired(NOW - 5 * H, NOW));
ok('missing timestamp expired', h4BiasExpired(null, NOW));
ok('undefined timestamp expired', h4BiasExpired(undefined, NOW));
ok('NaN timestamp expired', h4BiasExpired(NaN, NOW));

// Kill switch restores never-expire
process.env.H4_BIAS_EXPIRY = 'off';
ok('kill switch never expires', !h4BiasExpired(NOW - 100 * H, NOW));
ok('kill switch missing not expired', !h4BiasExpired(null, NOW));
delete process.env.H4_BIAS_EXPIRY;
ok('expiry back after kill switch cleared', h4BiasExpired(NOW - 5 * H, NOW));

// Expired H4 -> missing -> strict warns (not blocks); neutral/opposed unchanged
ok('expired h4 missing-only warns', mtfEntryVerdict({ rule: 'strict', direction: 'BUY', trends: ['BULLISH', null] }).action === 'warn');
ok('neutral still blocks', mtfEntryVerdict({ rule: 'strict', direction: 'BUY', trends: ['BULLISH', 'NEUTRAL'] }).action === 'block');
ok('opposed still blocks', mtfEntryVerdict({ rule: 'strict', direction: 'BUY', trends: ['BULLISH', 'BEARISH'] }).action === 'block');
ok('aligned still passes', mtfEntryVerdict({ rule: 'strict', direction: 'BUY', trends: ['BULLISH', 'BULLISH'] }).action === 'pass');

// Wiring pins
const engine = readFileSync(new URL('../server/services/live-trading-engine.ts', import.meta.url), 'utf8');
ok('expiry imported', engine.includes('h4BiasExpired } from'));
ok('mtfStack expires stale h4', engine.includes('const h4Expired = !!hit && h4BiasExpired(hit.at, Date.now())'));
ok('expired h4 nulled', engine.includes('const h4c = hit && !h4Expired ? hit.data : null'));
ok('age logged in guard desc', engine.includes('EXPIRED->missing'));
ok('mtf verdict unchanged wiring', engine.includes('mtfEntryVerdict({ rule: _rule'));
ok('chase guard untouched', engine.includes("logGuard(userId, 'chase_skip'"));
ok('h4 filter untouched', engine.includes("logGuard(userId, 'h4_filter_skip'"));
const sw = readFileSync(new URL('../client/public/sw.js', import.meta.url), 'utf8');
ok('SW v435', sw.includes("vedd-v435"));

console.log(`check-h4-bias-expiry: ${pass}/${pass + fail}`);
if (fail) process.exit(1);
