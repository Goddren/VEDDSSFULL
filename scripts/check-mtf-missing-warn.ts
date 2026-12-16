/**
 * MTF missing-data warn — verification checks.
 * Run: node --import tsx/esm scripts/check-mtf-missing-warn.ts
 * Pure verdict matrix + wiring pins; no DB.
 */
import { readFileSync } from 'fs';
import { mtfEntryVerdict } from '../server/services/fx-guard-explore';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => {
  if (cond) { pass++; } else { fail++; console.error(`FAIL: ${name}`); }
};
const v = (rule: string, direction: string, trends: Array<string | null>) =>
  mtfEntryVerdict({ rule, direction, trends });

// Strict: aligned passes
ok('buy both bullish pass', v('strict', 'BUY', ['BULLISH', 'BULLISH']).action === 'pass');
ok('sell both bearish pass', v('strict', 'SELL', ['BEARISH', 'BEARISH']).action === 'pass');
// Strict: missing-only warns (the fix)
ok('buy h1 missing h4 bullish warn', v('strict', 'BUY', [null, 'BULLISH']).action === 'warn');
ok('buy h4 missing h1 bullish warn', v('strict', 'BUY', ['BULLISH', null]).action === 'warn');
ok('both missing warn', v('strict', 'BUY', [null, null]).action === 'warn');
ok('sell missing-only warn', v('strict', 'SELL', [null, 'BEARISH']).action === 'warn');
ok('warn why data missing', v('strict', 'BUY', [null, null]).why === 'data missing');
// Strict: opposed hard-blocks even when other TF missing (earned -1.00R)
ok('missing+opposed blocks', v('strict', 'SELL', [null, 'BULLISH']).action === 'block');
ok('opposed why', v('strict', 'SELL', [null, 'BULLISH']).why === 'opposed');
ok('aligned+opposed blocks', v('strict', 'BUY', ['BULLISH', 'BEARISH']).action === 'block');
// Strict: neutral hard-blocks (earned -0.65R), even with missing other TF
ok('neutral blocks', v('strict', 'BUY', ['NEUTRAL', 'BULLISH']).action === 'block');
ok('neutral+missing blocks', v('strict', 'BUY', ['NEUTRAL', null]).action === 'block');
ok('neutral why', v('strict', 'BUY', ['NEUTRAL', null]).why === 'neutral');
// Kill switch restores strict missing-block
process.env.MTF_MISSING_WARN = 'off';
ok('kill switch blocks missing', v('strict', 'BUY', [null, 'BULLISH']).action === 'block');
ok('kill switch aligned still passes', v('strict', 'BUY', ['BULLISH', 'BULLISH']).action === 'pass');
delete process.env.MTF_MISSING_WARN;
// no_conflict / off unchanged
ok('no_conflict missing passes', v('no_conflict', 'BUY', [null, null]).action === 'pass');
ok('no_conflict neutral passes', v('no_conflict', 'BUY', ['NEUTRAL', null]).action === 'pass');
ok('no_conflict opposed blocks', v('no_conflict', 'BUY', ['BEARISH', null]).action === 'block');
ok('off passes opposed', v('off', 'BUY', ['BEARISH', 'BEARISH']).action === 'pass');
// Single-TF (primary H1) stack
ok('single missing warns', v('strict', 'BUY', [null]).action === 'warn');
ok('single opposed blocks', v('strict', 'BUY', ['BEARISH']).action === 'block');

// Wiring pins
const engine = readFileSync(new URL('../server/services/live-trading-engine.ts', import.meta.url), 'utf8');
ok('verdict wired', engine.includes('mtfEntryVerdict({ rule: _rule'));
ok('warn guard kind', engine.includes("'mtf_missing_warn'"));
ok('warn shadow-recorded', engine.includes("recordBlockedTrade(userId, 'mtf_missing_warn'"));
ok('block still mtf_skip', engine.includes("logGuard(userId, 'mtf_skip'"));
ok('cache merge not replace', engine.includes('state.htfBiasCache = { ...(state.htfBiasCache || {}), ...htfMarketData }'));
ok('no cache replace left', !engine.includes('state.htfBiasCache = htfMarketData;'));
ok('chase guard untouched', engine.includes("logGuard(userId, 'chase_skip'"));

console.log(`check-mtf-missing-warn: ${pass}/${pass + fail}`);
if (fail) process.exit(1);
