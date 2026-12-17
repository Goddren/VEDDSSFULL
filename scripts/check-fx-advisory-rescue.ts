/**
 * FX advisory rescue (Dec 17, 2026) — checks.
 * Run: node --import tsx/esm scripts/check-fx-advisory-rescue.ts
 * Audit pinned: proposed >=88 AI-rejects 96.2% win/+3.45R deduped,
 * <88 5.3%/-0.87R; SMC PASS hard veto (92% of clean rejects) killed
 * the advisory override. Fix exempts >=88 clean-verdict no-conflict
 * setups, reduced size, 1/direction/prop-day basket cap.
 */
import { readFileSync } from 'node:fs';
import {
  advisoryRescueDecision, claimAdvisoryBasket, advisoryBasketClaimed,
  _resetAdvisoryBasket, advisoryReducedLots, ADVISORY_RESCUE_FLOOR,
} from '../server/services/fx-advisory-rescue';
import { fxShadowCostPrice } from '../server/services/fx-decision-shadow';

let failures = 0, total = 0;
const check = (name: string, cond: boolean) => {
  total++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`); if (!cond) failures++;
};
const src = (p: string) => readFileSync(p, 'utf8');
const base = { proposedConfidence: 98, aiConfidence: 35, aiErrored: false, smcVerdict: 'PASS', confluenceConflicts: false };

// A. eligibility
check('A1 floor is 88 (audit data floor)', ADVISORY_RESCUE_FLOOR === 88);
check('A2 score 98 clean PASS no-conflict eligible', advisoryRescueDecision(base).eligible);
check('A3 score 88 boundary eligible', advisoryRescueDecision({ ...base, proposedConfidence: 88 }).eligible);
check('A4 score 87 blocked', !advisoryRescueDecision({ ...base, proposedConfidence: 87 }).eligible);
check('A5 score 0.98 fraction eligible', advisoryRescueDecision({ ...base, proposedConfidence: 0.98 }).eligible);
check('A6 AI errored not clean', !advisoryRescueDecision({ ...base, aiErrored: true }).eligible);
check('A7 zero AI confidence no clean verdict', !advisoryRescueDecision({ ...base, aiConfidence: 0 }).eligible);
check('A8 BOS-only conflict eligible (audit 7/8 +2.76R)', advisoryRescueDecision({ ...base, confluenceConflicts: true, conflictType: 'BOS' }).eligible);
check('A8b CHOCH conflict blocked', !advisoryRescueDecision({ ...base, confluenceConflicts: true, conflictType: 'CHOCH' }).eligible);
check('A8c unknown-type conflict fails closed', !advisoryRescueDecision({ ...base, confluenceConflicts: true }).eligible);
check('A8d BOS conflict reason labeled', advisoryRescueDecision({ ...base, confluenceConflicts: true, conflictType: 'BOS' }).reason === 'advisory_rescue_bos_conflict');
check('A8e BOS conflict score 87 still blocked', !advisoryRescueDecision({ ...base, proposedConfidence: 87, confluenceConflicts: true, conflictType: 'BOS' }).eligible);
check('A9 SMC CONFIRM needs no rescue', !advisoryRescueDecision({ ...base, smcVerdict: 'CONFIRM' }).eligible);
check('A10 SMC null needs no rescue', !advisoryRescueDecision({ ...base, smcVerdict: null }).eligible);
process.env.FX_ADVISORY_RESCUE = 'off';
check('A11 kill switch off blocks', !advisoryRescueDecision(base).eligible);
delete process.env.FX_ADVISORY_RESCUE;
check('A12 kill switch restored', advisoryRescueDecision(base).eligible);

// B. basket cap 1/direction/day
_resetAdvisoryBasket();
check('B1 first SELL claim wins', claimAdvisoryBasket(1, 'SELL', '2026-12-17'));
check('B2 second SELL same day refused (correlated basket)', !claimAdvisoryBasket(1, 'SELL', '2026-12-17'));
check('B3 BUY same day separate slot', claimAdvisoryBasket(1, 'BUY', '2026-12-17'));
check('B4 next prop day SELL allowed', claimAdvisoryBasket(1, 'SELL', '2026-12-18'));
check('B5 other user unaffected', claimAdvisoryBasket(2, 'SELL', '2026-12-18'));
check('B6 NEUTRAL never claims', !claimAdvisoryBasket(1, 'NEUTRAL', '2026-12-18'));
check('B7 claimed peek', advisoryBasketClaimed(1, 'SELL', '2026-12-18'));

// C. reduced size
check('C1 half lots floored', advisoryReducedLots(0.35) === 0.17);
check('C2 min lot floor', advisoryReducedLots(0.01) === 0.01);
check('C3 garbage lots safe', advisoryReducedLots(NaN) === 0.01);

// D. spread cost model shared with decision resolver
check('D1 EURUSD cost 1.5 pips', Math.abs(fxShadowCostPrice('EURUSD') - 0.00015) < 1e-9);
check('D2 XAUUSD cost wider', fxShadowCostPrice('XAUUSD') > fxShadowCostPrice('EURUSD'));

// E. wiring pins
const routes = src('server/routes.ts');
check('E1 rescue decision wired at SMC veto', routes.includes('advisoryRescueDecision({'));
check('E2 basket claim at gate', routes.includes('claimAdvisoryBasket(token.userId, preConfirmSignal, todayPropTradingDayKey())'));
check('E3 PASS veto exempted only by rescue', routes.includes('(!_smcSaysNo || _advisoryRescue)'));
check('E4 reduced lots applied', routes.includes('mt5Volume = advisoryReducedLots(mt5Volume)'));
check('E5 grade stamps ai/smc/rescue', routes.includes('advisoryRescue: !!(aiConfirmation as any)?.advisoryRescue'));
check('E6 AI threshold untouched (no floor lowering)', !routes.includes('ADVISORY_RESCUE_FLOOR = 85'));
const prop = src('server/services/fx-prop-shadow.ts');
check('E7 prop terms stamp ai_confidence+smc_verdict', prop.includes('ai_confidence: i.aiConfidence') && prop.includes('smc_verdict: i.smcVerdict'));
check('E8 prop resolver charges spread', prop.includes('- fxShadowCostPrice(symbol)'));
check('E9 timeout exits last close not entry', prop.includes("outcome = 'timeout'; exit = lastClose"));
check('E10 SW v387', src('client/public/sw.js').includes('vedd-v387'));
check('E11 conflictType wired from bosCHOCH', routes.includes("conflictType: _confluenceConflicts ? (_bos?.type ?? null) : null"));
check('E12 confirmation log stamps bos fields', routes.includes('bosType: (aiConfirmation as any).bosType') && routes.includes('confluenceConflict: !!(aiConfirmation as any).confluenceConflict'));
check('E13 prop terms stamp bos_type/conflict/candles_ago', prop.includes('bos_type: i.bosType') && prop.includes('confluence_conflict: !!i.confluenceConflict') && prop.includes('bos_candles_ago: i.bosCandlesAgo'));
check('E14 detector untouched (symmetry separate shadow change)', !src('server/services/fx-advisory-rescue.ts').includes('detectBOSCHOCH'));

console.log(`\n${total - failures}/${total} passed`);
if (failures) process.exit(1);
