/**
 * FX prop-confirm fix (Dec 16, 2026) — checks.
 * Run: node --import tsx/esm scripts/check-fx-prop-confirm.ts
 * Root pinned: 98 OpenRouter vision confirms, 0 real verdicts (93x 429);
 * cost discipline blocked paid failover; failed verdict still consumed
 * the same-candle saver key, locking symbol/direction for the H1 candle
 * (44,716 ai_skipped posts) while session buckets sat unspent.
 */
import { readFileSync } from 'node:fs';
import {
  shouldRecordCandleCheck, confirmAttemptGate, beginConfirmAttempt,
  endConfirmAttempt, _resetConfirmAttempts, fxConfirmRetryCooldownMs,
} from '../server/services/fx-confirm-attempt';

let failures = 0, total = 0;
const check = (name: string, cond: boolean) => {
  total++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`); if (!cond) failures++;
};
const src = (p: string) => readFileSync(p, 'utf8');

// A. only real verdicts consume the candle check
check('A1 real verdict records', shouldRecordCandleCheck({ aiConfidence: 72 }, 'ai_returned'));
check('A2 cached real verdict records', shouldRecordCandleCheck({ aiConfidence: 72 }, 'ai_cached'));
check('A3 429 error verdict does NOT record', !shouldRecordCandleCheck({ aiConfidence: 0, aiError: true }, 'ai_returned'));
check('A4 zero-confidence does NOT record', !shouldRecordCandleCheck({ aiConfidence: 0 }, 'ai_returned'));
check('A5 budget-blocked does NOT record', !shouldRecordCandleCheck({ aiConfidence: 0, aiError: true }, 'ai_budget_blocked'));
check('A6 gray-zone does NOT record', !shouldRecordCandleCheck({ aiConfidence: 0 }, 'ai_gray_zone_skip'));
check('A7 null verdict does NOT record', !shouldRecordCandleCheck(null, 'ai_returned'));

// B. retry cooldown + in-flight, bounded
_resetConfirmAttempts();
const t0 = 1_000_000_000;
check('B1 first attempt allowed', confirmAttemptGate('k', t0).allow);
beginConfirmAttempt('k', t0);
check('B2 concurrent attempt blocked inflight', !confirmAttemptGate('k', t0 + 1000).allow);
endConfirmAttempt('k', false, t0 + 2000);
check('B3 failed attempt in cooldown', !confirmAttemptGate('k', t0 + 60_000).allow);
check('B4 retry allowed after cooldown', confirmAttemptGate('k', t0 + 2000 + fxConfirmRetryCooldownMs() + 1).allow);
check('B5 cooldown bounded 1-15min', fxConfirmRetryCooldownMs() >= 60_000 && fxConfirmRetryCooldownMs() <= 15 * 60_000);
beginConfirmAttempt('k2', t0); endConfirmAttempt('k2', true, t0 + 1000);
check('B6 real verdict clears cooldown', confirmAttemptGate('k2', t0 + 2000).allow);
beginConfirmAttempt('k3', t0);
check('B7 stuck inflight expires', confirmAttemptGate('k3', t0 + 4 * 60_000).allow);

// C. wiring pins
const openai = src('server/openai.ts');
check('C1 FX priority failover default-on', openai.includes("process.env.FX_CONFIRM_FAILOVER === 'off'"));
check('C2 failover meters 1 fx unit', openai.includes('aiCallsBought = Math.max(aiCallsBought ?? 0, 1)'));
check('C3 failover provider honest', openai.includes("answeringProvider = 'openai'"));
const routes = src('server/routes.ts');
check('C4 saver consults attempt gate', routes.includes('confirmAttemptGate(_k)'));
check('C5 record only real verdict', routes.includes('shouldRecordCandleCheck(aiConfirmation as any, _cdiag.stage)'));
check('C6 confirm still fx-bucket gated', routes.includes("engineAiBudgetAllows(token.userId, 'fx')"));
check('C7 SW v384', src('client/public/sw.js').includes("vedd-v384"));

console.log(`\n${total - failures}/${total} passed`);
if (failures) process.exit(1);
