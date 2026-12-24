/**
 * Verdict-feed fix — verification checks.
 *
 * Run:  node --import tsx/esm scripts/check-verdict-feed.ts
 *
 * Diagnosis (Dec 23 audit): cleanConfirms counted CONFIRMED/CONFIRM labels
 * the writers almost never write (they write APPROVED / ADJUSTED /
 * AI_OVERRIDE / ADVISORY_OVERRIDE / RULES_ONLY_BUDGET / REJECTED / EA_ONLY),
 * so it read 0 by construction. SMC-null folded no-model rows (gray-zone
 * decisive-reject, breakout engine-only, below-grade/news/no-key/error,
 * budget, EA_ONLY) together with model-answered-but-no-SMC-verdict rows.
 * The rejected outcome writer omitted htf_aligned; the breakout→vision
 * fallback passed undefined for news/ICT/SMC context already computed.
 *
 * Pinned here: pure counting (fix ON + legacy kill switch), no-model
 * detection for every no-purchase shape, htfAlignedFor arithmetic, and
 * source wiring pins for routes/watchdog/panel/sw.
 */
import { readFileSync } from 'node:fs';

let failures = 0;
let passes = 0;
function check(name: string, cond: boolean, detail = ''): void {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (cond) passes++; else failures++;
}
const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

const vf = await import('../server/services/verdict-feed');
const routes = src('../server/routes.ts');
const watchdog = src('../server/services/watchdog-split.ts');
const panel = src('../client/src/components/engine-safeguards-panel.tsx');
const sw = src('../client/public/sw.js');

// ── A. Clean confirms count the real labels ──────────────────────────────
const model = { modelUsed: 'gpt-4o-mini', providerUsed: 'openai' };
const rows = [
  { aiDecision: 'APPROVED', smcVerdict: 'CONFIRM', ...model },                 // clean
  { aiDecision: 'APPROVED', smcVerdict: null, ...model },                      // clean, model-null
  { aiDecision: 'ADJUSTED', smcVerdict: 'REQUIRE_BETTER_PRICE', ...model },    // clean
  { aiDecision: 'APPROVED', smcVerdict: 'PASS', ...model },                    // vetoed — not clean
  { aiDecision: 'AI_OVERRIDE', smcVerdict: 'CONFIRM', ...model },              // override, not clean
  { aiDecision: 'ADVISORY_OVERRIDE', smcVerdict: 'PASS', ...model },           // rescue, not clean
  { aiDecision: 'RULES_ONLY_BUDGET', smcVerdict: null, modelUsed: 'ai-budget-gate', providerUsed: 'budget' },
  { aiDecision: 'EA_ONLY', smcVerdict: null, tradeSource: 'ea_only' },
  { aiDecision: 'CONFIRMED', smcVerdict: null, tradeSource: 'breakout' },      // duplicate row
  { aiDecision: 'APPROVED', smcVerdict: null, modelUsed: 'breakout-engine' },  // engine-only approval
  { aiDecision: 'REJECTED', smcVerdict: 'PASS', ...model },                    // clean reject
  { aiDecision: 'REJECTED', smcVerdict: null, ...model },                      // clean reject, model-null
];
const v = vf.countVerdictRows(rows, true);
check('A1 total', v.total === 12, `total=${v.total}`);
check('A2 cleanConfirms = APPROVED/ADJUSTED model rows, no PASS', v.cleanConfirms === 3, `clean=${v.cleanConfirms}`);
check('A3 cleanRejects = model REJECTED only', v.cleanRejects === 2, `cleanRejects=${v.cleanRejects}`);
check('A4 overrides separate', v.aiOverride === 1 && v.advisoryOverride === 1);
check('A5 rules-only + EA-only separate, never clean', v.rulesOnlyBudget === 1 && v.eaOnly === 1);
check('A6 breakout CONFIRMED duplicate separate', v.breakoutConfirmed === 1);
check('A7 SMC buckets', v.aligned === 2 && v.opposed === 3 && v.neutral === 1 && v.null === 6,
  `a=${v.aligned} o=${v.opposed} n=${v.neutral} null=${v.null}`);
check('A8 null split: no-model vs model-null', v.nullNoModel === 4 && v.nullModel === 2,
  `noModel=${v.nullNoModel} model=${v.nullModel}`);
check('A9 null = split sum', v.null === v.nullNoModel + v.nullModel);

// ── B. No-model detection: every no-purchase shape ───────────────────────
const noModelCases: Array<[string, any]> = [
  ['gray-zone decisive-reject', { aiDecision: 'REJECTED', modelUsed: 'ai-gray-zone-gate', providerUsed: 'gray-zone' }],
  ['budget gate', { aiDecision: 'REJECTED', modelUsed: 'ai-budget-gate', providerUsed: 'budget' }],
  ['breakout engine-only', { aiDecision: 'APPROVED', modelUsed: 'breakout-engine' }],
  ['EA_ONLY label', { aiDecision: 'EA_ONLY' }],
  ['RULES_ONLY_BUDGET label', { aiDecision: 'RULES_ONLY_BUDGET' }],
  ['ea_only source', { aiDecision: 'EA_ONLY', tradeSource: 'ea_only' }],
  ['breakout source', { aiDecision: 'CONFIRMED', tradeSource: 'breakout' }],
  // Below-grade/news/no-key/error returns carry no modelUsed, so the writer
  // stamps the SELECTED model name — reasoning markers must catch them.
  ['below-grade (stamped model name)', { aiDecision: 'REJECTED', modelUsed: 'GPT-4o', reasoningText: "⛔ Confluence grade D is below this account's required minimum (C). Setup rejected without spending an AI call." }],
  ['news block (stamped model name)', { aiDecision: 'REJECTED', modelUsed: 'GPT-4o', reasoningText: '⛔ PROP FIRM NEWS BLOCK: CPI releases in 5 minutes.' }],
  ['daily limit (stamped model name)', { aiDecision: 'REJECTED', modelUsed: 'GPT-4o', reasoningText: '⛔ PROP FIRM DAILY LIMIT: Only 0.20% daily drawdown buffer remaining.' }],
  ['no OpenRouter key', { aiDecision: 'REJECTED', modelUsed: 'GPT-4o', reasoningText: 'No OpenRouter API key configured (platform or user).' }],
  ['no provider key', { aiDecision: 'REJECTED', modelUsed: 'GPT-4o', reasoningText: 'No anthropic API key configured. Add your key on the AI Provider Keys page' }],
  ['no vision key', { aiDecision: 'REJECTED', modelUsed: 'GPT-4o', reasoningText: "⚠️ Your selected AI model (x) can't read charts, and no OpenAI key is available to run the vision fallback (gpt-4o)." }],
  ['provider error', { aiDecision: 'REJECTED', modelUsed: 'GPT-4o', reasoningText: 'AI rate limit or quota exceeded — try again in a few minutes or switch providers' }],
  ['breakout no-key fallback', { aiDecision: 'REJECTED', modelUsed: 'GPT-4o', reasoningText: '[Breakout Engine Only — no AI key] Grade C (10/20)' }],
  ['SQL reasoning flag', { aiDecision: 'REJECTED', modelUsed: 'GPT-4o', reasoningNoModel: true }],
];
for (const [name, row] of noModelCases) {
  check(`B no-model: ${name}`, vf.isNoModelRow(row) === true);
}
check('B model row is not no-model', vf.isNoModelRow({ aiDecision: 'REJECTED', smcVerdict: null, ...model, reasoningText: 'Structure is weak here.' }) === false);
check('B no-model rejects excluded from cleanRejects', (() => {
  const r = vf.countVerdictRows(noModelCases.map(([, row]) => ({ smcVerdict: null, ...row })), true);
  return r.cleanRejects === 0 && r.rejectedNoModel === noModelCases.filter(([, row]) => row.aiDecision === 'REJECTED').length;
})());

// ── C. Kill switch restores legacy counting exactly ──────────────────────
const legacy = vf.countVerdictRows(rows, false);
check('C1 legacy cleanConfirms = CONFIRMED/CONFIRM only', legacy.cleanConfirms === 1, `clean=${legacy.cleanConfirms}`);
check('C2 legacy cleanRejects = every REJECTED', legacy.cleanRejects === 2);
check('C3 legacy null unsplit', legacy.null === 6 && legacy.nullNoModel === 0 && legacy.nullModel === 0 && legacy.verdictFeedFix === false);
check('C4 switch reads env', (() => {
  const prev = process.env.VERDICT_FEED_FIX;
  process.env.VERDICT_FEED_FIX = 'off';
  const off = vf.verdictFeedFixOn() === false;
  delete process.env.VERDICT_FEED_FIX;
  const on = vf.verdictFeedFixOn() === true;
  if (prev !== undefined) process.env.VERDICT_FEED_FIX = prev;
  return off && on;
})());

// ── D. Grouped counting matches row counting; HTF buckets ────────────────
const grouped = vf.countVerdictGroups([
  { aiDecision: 'APPROVED', smcVerdict: 'CONFIRM', ...model, htfAligned: true, n: 5 },
  { aiDecision: 'REJECTED', smcVerdict: null, modelUsed: 'ai-gray-zone-gate', htfAligned: false, n: 7 },
  { aiDecision: 'EA_ONLY', smcVerdict: null, htfAligned: null, n: 3 },
], true);
check('D1 grouped totals', grouped.total === 15 && grouped.cleanConfirms === 5 && grouped.cleanRejects === 0);
check('D2 grouped null split', grouped.nullNoModel === 10 && grouped.nullModel === 0);
check('D3 HTF buckets', grouped.htfAligned === 5 && grouped.htfNotAligned === 7 && grouped.htfNull === 3);
check('D4 empty = honest zeros', (() => { const e = vf.countVerdictRows([], true); return e.total === 0 && e.cleanConfirms === 0 && e.null === 0; })());

// ── E. htfAlignedFor arithmetic (approved-writer semantics) ──────────────
check('E1 no levels = honest null', vf.htfAlignedFor([], 'BUY') === null && vf.htfAlignedFor(null, 'BUY') === null);
check('E2 all HTF up + BUY = aligned', vf.htfAlignedFor([{ candles: [{ c: 2 }, { c: 1 }] }, { candles: [{ c: 5 }, { c: 4 }] }], 'BUY') === true);
check('E3 one HTF down + BUY = not aligned', vf.htfAlignedFor([{ candles: [{ c: 2 }, { c: 1 }] }, { candles: [{ c: 4 }, { c: 5 }] }], 'BUY') === false);
check('E4 HTF down + SELL = aligned', vf.htfAlignedFor([{ candles: [{ c: 1 }, { c: 2 }] }], 'SELL') === true);
check('E5 thin TF does not vote against', vf.htfAlignedFor([{ candles: [{ c: 1 }] }, { candles: [{ c: 2 }, { c: 1 }] }], 'BUY') === true);

// ── F. Wiring pins ────────────────────────────────────────────────────────
check('F1 routes imports verdict-feed helpers', routes.includes("from './services/verdict-feed'"));
check('F2 fallback passes computed context when fix on',
  routes.includes('_fbCtx ? newsContextForAI : undefined')
  && routes.includes('_fbCtx ? ictContext : undefined')
  && routes.includes('_fbCtx ? smcContext : undefined'));
check('F3 fallback cache namespace separates lean vs context verdicts',
  routes.includes(':fallback-ctx') && routes.includes(':fallback`'));
check('F4 rejected writer stamps htfAligned (fix-gated)',
  routes.includes('htfAligned: verdictFeedFixOn() ? htfAlignedFor(htfLevels, preConfirmSignal) : undefined'));
check('F5 approved writer uses shared helper', routes.includes('const htfAlignedFlag = htfAlignedFor(htfLevels, analysis.signal)'));
check('F6 watchdog groups + pure classifier', watchdog.includes('countVerdictGroups(') && watchdog.includes('NO_MODEL_REASONING_PATTERNS'));
check('F7 panel shows split + separate labels', panel.includes('nullNoModel') && panel.includes('rules-only budget') && panel.includes('EA-only'));
check('F8 sw bumped to vedd-v432', sw.includes("CACHE_VERSION = 'vedd-v432'"));
// Untouched fences: rescue floor and SMC PASS veto text remain in routes.
check('F9 advisory rescue path still present (untouched)', routes.includes('advisoryRescueDecision({'));
check('F10 no fabricated smcVerdict in verdict-feed', !src('../server/services/verdict-feed.ts').includes("smcVerdict: 'CONFIRM'"));

console.log(`\n${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
