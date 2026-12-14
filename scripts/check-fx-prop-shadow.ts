/**
 * FX prop-mode shadow grading checks (Dec 14).
 * Run: node --import tsx/esm scripts/check-fx-prop-shadow.ts
 * Pure logic + wiring pins; no DB writes, no orders, no paper check.
 */
import { readFileSync } from 'fs';
import { propConfirmVerdict, shouldGradeNow } from '../server/services/fx-prop-shadow';

let pass = 0, fail = 0;
const ok = (n: string, c: boolean) => { if (c) pass++; else { fail++; console.error(`FAIL: ${n}`); } };
const src = (f: string) => readFileSync(f, 'utf8');

const base = { userId: 1, symbol: 'GBPUSD', signal: 'SELL', confidence: 98, entry: 1.30, stopLoss: 1.31, takeProfit: 1.28 };
ok('rejected budget grades', propConfirmVerdict({ ...base, decision: 'REJECTED', stage: 'ai_budget_blocked' }).grade);
ok('rejected gateResult blocked:stage', propConfirmVerdict({ ...base, decision: 'REJECTED', stage: 'ai_budget_blocked' }).gateResult === 'blocked:ai_budget_blocked');
ok('confirmed acted+filled', (() => { const v = propConfirmVerdict({ ...base, decision: 'CONFIRMED' }); return v.grade && v.acted && v.gateResult === 'filled'; })());
ok('neutral no grade', !propConfirmVerdict({ ...base, signal: 'NEUTRAL' }).grade);
ok('missing levels no grade', !propConfirmVerdict({ ...base, stopLoss: null }).grade);
ok('inverted sell levels no grade', !propConfirmVerdict({ ...base, stopLoss: 1.29 }).grade);
ok('buy valid grades', propConfirmVerdict({ ...base, signal: 'BUY', stopLoss: 1.29, takeProfit: 1.32 }).grade);
ok('dedupe first passes', shouldGradeNow('t|GBPUSD|SELL', 1_000_000));
ok('dedupe repeat blocked', !shouldGradeNow('t|GBPUSD|SELL', 1_000_000 + 60_000));
ok('dedupe after 15m passes', shouldGradeNow('t|GBPUSD|SELL', 1_000_000 + 16 * 60_000));

const svc = src('server/services/fx-prop-shadow.ts');
ok('no paper check', !svc.includes('fx_paper_accounts') && !svc.includes('is_enabled'));
ok('kill switch', svc.includes("FX_PROP_SHADOW !== 'off'"));
ok('logs decision shadow prop_confirm', svc.includes("mode: 'prop_confirm'"));
ok('brain shadow on reject', svc.includes("source: 'prop_confirm'") && svc.includes("rule: 'fx_brain_gate'"));
ok('resolves from EA bars', svc.includes('resolveDecisionShadowWithBars') && svc.includes('resolveShadows('));
ok('no orders', !/placeOrder|executeTrade|closePosition/.test(svc));

const routes = src('server/routes.ts');
ok('chart-data hook', routes.includes('gradePropConfirm({') && routes.includes('preConfirmSignal'));
const engine = src('server/services/live-trading-engine.ts');
ok('scan watchdog cap', engine.includes('FX_SCAN_CAP_MS') && engine.includes('Scan watchdog'));

console.log(`check-fx-prop-shadow: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
