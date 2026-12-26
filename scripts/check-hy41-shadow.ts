/**
 * Hy4.1 flash shadow test pack — verification checks.
 * Run: node --import tsx/esm scripts/check-hy41-shadow.ts
 * Pure logic + wiring pins; no DB, no network, no spend.
 */
import { readFileSync } from 'fs';
import {
  HY41_MODEL, HY41_MIN_PAIRED, HY41_SURFACES, hy41ShadowOn,
  hy41DailyCapCents, costCents, savingsPct, parseHy41Verdict,
  inventedLevels, isDecisive, percentile, hy41PassVerdict,
  promptHash, replayPrompt, HY41_VERDICT_SCHEMA, hy41Drift,
} from '../server/services/hy41-shadow';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { if (cond) pass++; else { fail++; console.error(`FAIL: ${name}`); } };

ok('model slug', HY41_MODEL === 'tencent/hy4.1-flash');
ok('paired floor 200', HY41_MIN_PAIRED === 200);
ok('kill switch default on', hy41ShadowOn() === (process.env.HY41_SHADOW !== 'off'));
ok('cap default 25c', process.env.HY41_SHADOW_CAP_CENTS ? true : hy41DailyCapCents() === 25);

// Pricing: typical call 3K/500, promo ~76.7% cheaper, list ~53.3%
ok('mini typical 0.075c', Math.abs(costCents('mini', 3000, 500) - 0.075) < 0.001);
ok('hy promo typical ~0.0176c', Math.abs(costCents('hyPromo', 3000, 500) - 0.0176) < 0.001);
ok('promo savings ~76.7', Math.abs(savingsPct('hyPromo') - 76.7) < 0.2);
ok('list savings ~53.3', Math.abs(savingsPct('hyList') - 53.3) < 0.2);
ok('pool 350c mini tokens = ~82c hy promo', Math.abs(350 * (1 - savingsPct('hyPromo') / 100) - 81.6) < 2);

// Schema lock shape
ok('schema strict additionalProperties false', (HY41_VERDICT_SCHEMA as any).additionalProperties === false);
ok('schema requires verdict fields', ['confirmed', 'direction', 'confidence', 'smcVerdict', 'reasoning']
  .every((k) => (HY41_VERDICT_SCHEMA as any).required.includes(k)));

// Parser: valid, fenced, broken JSON, schema breaks counted separately
const good = parseHy41Verdict('{"confirmed":true,"direction":"BUY","confidence":82,"smcVerdict":"CONFIRM","adjustedEntry":1.1,"adjustedStopLoss":1.09,"adjustedTakeProfit":1.12,"reasoning":"structure aligns"}');
ok('valid verdict parses', good.jsonValid && good.schemaValid && good.verdict?.confirmed === true);
ok('fenced json parses', parseHy41Verdict('```json\n{"confirmed":false,"direction":"NEUTRAL","confidence":40,"smcVerdict":"PASS","reasoning":"against structure"}\n```').schemaValid);
const broken = parseHy41Verdict('not json at all');
ok('broken json invalid', !broken.jsonValid && !broken.schemaValid && broken.verdict === null);
const schemaBreak = parseHy41Verdict('{"confirmed":"yes","direction":"LONG","confidence":140,"smcVerdict":"MAYBE","reasoning":""}');
ok('schema break json-valid but schema-invalid', schemaBreak.jsonValid && !schemaBreak.schemaValid && schemaBreak.errors.length >= 4);
ok('null smc allowed', parseHy41Verdict('{"confirmed":false,"direction":"SELL","confidence":30,"smcVerdict":null,"reasoning":"no smc data"}').schemaValid);

// Invented levels
const plan = { entry: 1.1000, stopLoss: 1.0950, takeProfit: 1.1100 };
ok('sane levels not invented', inventedLevels(good.verdict!, { entry: 1.1, stopLoss: 1.09, takeProfit: 1.12 }) === false);
ok('far level invented', inventedLevels({ ...good.verdict!, adjustedEntry: 1.30 }, plan) === true);
ok('stop wrong side invented', inventedLevels({ ...good.verdict!, adjustedStopLoss: 1.1050 }, plan) === true);
ok('target wrong side invented', inventedLevels({ ...good.verdict!, adjustedTakeProfit: 1.0900 }, plan) === true);
ok('no plan unknown never assumed', inventedLevels(good.verdict!, null) === null);

// Decisive definition
ok('confirm decisive', isDecisive({ confirmed: true, confidence: 60, smcVerdict: null }));
ok('pass decisive', isDecisive({ confirmed: false, confidence: 20, smcVerdict: 'PASS' }));
ok('require better price not decisive alone', !isDecisive({ confirmed: false, confidence: 40, smcVerdict: 'REQUIRE_BETTER_PRICE' }));
ok('low reject not decisive', !isDecisive({ confirmed: false, confidence: 30, smcVerdict: null }));

// Percentiles + pass bar
ok('p95', percentile([1, 2, 3, 4, 100], 95) === 100);
ok('percentile empty null', percentile([], 95) === null);
const baseStats = {
  paired: 220, decisive: 210, jsonValidPct: 99.5, agreementPct: 88,
  hyConfirmPct: 30, baseConfirmPct: 29, confirmInflationPp: 1,
  invented: 0, p50Ms: 2400, p95Ms: 6000, costCentsTotal: 4.2,
};
ok('under floor unproven', hy41PassVerdict({ ...baseStats, decisive: 50 }).startsWith('Unproven'));
ok('clean pass canary only', hy41PassVerdict(baseStats).includes('canary'));
ok('confirm inflation fails even if cheap', hy41PassVerdict({ ...baseStats, confirmInflationPp: 12 }).startsWith('FAIL'));
ok('json floor fails', hy41PassVerdict({ ...baseStats, jsonValidPct: 95 }).startsWith('FAIL'));
ok('invented fails', hy41PassVerdict({ ...baseStats, invented: 2 }).startsWith('FAIL'));
ok('latency fails', hy41PassVerdict({ ...baseStats, p95Ms: 30000 }).startsWith('FAIL'));

// Surfaces registry: engines + app surfaces, only fx wired, none switched
const names = HY41_SURFACES.map((s) => s.surface);
for (const n of ['fx_vision_confirmation', 'kalshi_perp_ai_judge', 'crypto_ai_confirmation',
  'chart_analysis', 'content_generation', 'abba_chat_strategy', 'watch_plans']) {
  ok(`surface ${n}`, names.includes(n));
}
ok('only fx vision wired', HY41_SURFACES.filter((s) => s.wired).map((s) => s.surface).join() === 'fx_vision_confirmation');
ok('every surface has switch bar with owner tap or canary', HY41_SURFACES.every((s) => /owner tap|canary|rides/.test(s.switchBar)));
ok('content surfaces zero invented stats bar', HY41_SURFACES.filter((s) => s.risk === 'content')
  .every((s) => s.switchBar.includes('invented')));

// Dedupe hash + replay prompt honesty
ok('prompt hash stable', promptHash('a', 'b') === promptHash('a', 'b') && promptHash('a', 'b') !== promptHash('a', 'c'));
const rp = replayPrompt({ symbol: 'EURUSD', direction: 'BUY', session: 'London' });
ok('replay prompt carries stored fields', rp.user.includes('EURUSD') && rp.user.includes('London'));

// Wiring pins
const routes = readFileSync('server/routes.ts', 'utf8');
ok('health hy41Shadow', routes.includes('hy41Shadow') && routes.includes('hy41Health'));
ok('view hy41-shadow', routes.includes("view || '') === 'hy41-shadow'"));
ok('replay route auth', routes.includes('/api/engine/hy41-shadow/replay'));
const openai = readFileSync('server/openai.ts', 'utf8');
ok('parallel hook fire-and-forget', openai.includes('shadowHy41Verdict') && openai.includes("mode: 'parallel'"));
ok('hook never awaited in verdict path', !openai.includes('await shadowHy41Verdict'));
const svc = readFileSync('server/services/hy41-shadow.ts', 'utf8');
ok('cap enforced before call', svc.indexOf('cap_hit') < svc.indexOf('callHy41(input.prompt'));
ok('temperature 0 reasoning off default', svc.includes('temperature: 0') && svc.includes("{ enabled: false }"));
ok('no live switch language in service', !/ENABLE_KALSHI|auto_trade|placeOrder/.test(svc));
const panel = readFileSync('client/src/components/engine-safeguards-panel.tsx', 'utf8');
ok('panel present', panel.includes('Hy41ShadowPanel') && panel.includes('hy41-shadow-panel'));
ok('sw v443', readFileSync('client/public/sw.js', 'utf8').includes('vedd-v443'));


// Drift monitor
const mkRows = (n: number, o: any) => Array.from({ length: n }, () => ({
  json_valid: true, schema_valid: true, hy_confirmed: false,
  latency_ms: 2000, cost_cents: 0.02, provider_returned: 'Tencent', ...o,
}));
ok('drift insufficient thin', hy41Drift('fx', mkRows(5, {}), mkRows(30, {})).status === 'insufficient');
ok('drift stable', hy41Drift('fx', mkRows(30, {}), mkRows(30, {})).status === 'stable');
ok('drift json drop alerts', hy41Drift('fx',
  mkRows(30, {}).map((r, i) => i < 5 ? { ...r, json_valid: false } : r),
  mkRows(30, {})).alerts.some((a) => a.includes('JSON-valid')));
ok('drift confirm loosening alerts', hy41Drift('fx',
  mkRows(30, { hy_confirmed: true }), mkRows(30, {})).alerts.some((a) => a.includes('loosening')));
ok('drift cost rising alerts (promo end)', hy41Drift('fx',
  mkRows(30, { cost_cents: 0.05 }), mkRows(30, {})).alerts.some((a) => a.includes('cost/call')));
ok('drift provider change alerts', hy41Drift('fx',
  mkRows(30, { provider_returned: 'DeepInfra' }), mkRows(30, {})).alerts.some((a) => a.includes('provider')));
ok('drift latency creep alerts', hy41Drift('fx',
  mkRows(30, { latency_ms: 9000 }), mkRows(30, {})).alerts.some((a) => a.includes('latency')));

console.log(`check-hy41-shadow: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
