/**
 * FX rescue TL execute (Dec 17, 2026) — checks.
 * Run: node --import tsx/esm scripts/check-fx-rescue-tl-execute.ts
 * Trace pinned: both v388 rescues stopped at tl_skip "CHART-DATA
 * AUTOTRADE OFF" — TL fan-out env-gated since Oct 13 kill; rescue
 * chain had no execution venue. Fix: fan-out only for advisoryRescue
 * (kill FX_RESCUE_TL_EXECUTE=off), CHART_DATA_AUTOTRADE_ENABLED NOT
 * flipped, acted/execution stamped after fan-out, basket released on
 * zero proven TL fills even when EA-execute flag is true.
 */
import { readFileSync } from 'node:fs';
import {
  rescueTlFanoutAllowed, rescueTlExecuteEnabled, shouldReleaseRescueBasket,
  claimAdvisoryBasket, releaseAdvisoryBasket, advisoryBasketClaimed, _resetAdvisoryBasket,
} from '../server/services/fx-advisory-rescue';
import { propConfirmVerdict } from '../server/services/fx-prop-shadow';

let failures = 0, total = 0;
const check = (name: string, cond: boolean) => {
  total++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`); if (!cond) failures++;
};
const src = (p: string) => readFileSync(p, 'utf8');

// A. fan-out allowed only chart-on or rescue
delete process.env.FX_RESCUE_TL_EXECUTE;
check('A1 rescue execute enabled by default', rescueTlExecuteEnabled());
check('A2 rescue enters fan-out with chart autotrade OFF', rescueTlFanoutAllowed({ chartAutoOn: false, advisoryRescue: true }));
check('A3 ordinary signal stays OFF', !rescueTlFanoutAllowed({ chartAutoOn: false, advisoryRescue: false }));
check('A4 ordinary signal undefined rescue stays OFF', !rescueTlFanoutAllowed({ chartAutoOn: false }));
check('A5 legacy chart-on path unchanged', rescueTlFanoutAllowed({ chartAutoOn: true, advisoryRescue: false }));
process.env.FX_RESCUE_TL_EXECUTE = 'off';
check('A6 kill switch blocks rescue fan-out', !rescueTlFanoutAllowed({ chartAutoOn: false, advisoryRescue: true }));
check('A7 kill switch does not touch legacy chart-on', rescueTlFanoutAllowed({ chartAutoOn: true, advisoryRescue: true }));
delete process.env.FX_RESCUE_TL_EXECUTE;
check('A8 kill switch restored', rescueTlFanoutAllowed({ chartAutoOn: false, advisoryRescue: true }));

// B. basket release on no TL fill
check('B1 rescue zero fills + reason releases', shouldReleaseRescueBasket({ advisoryRescue: true, tlOpenedTotal: 0, downstreamReason: 'fan-out skip' }));
check('B2 filled slot never released', !shouldReleaseRescueBasket({ advisoryRescue: true, tlOpenedTotal: 1, downstreamReason: 'x' }));
check('B3 non-rescue never releases', !shouldReleaseRescueBasket({ advisoryRescue: false, tlOpenedTotal: 0, downstreamReason: 'x' }));
check('B4 no reason no release', !shouldReleaseRescueBasket({ advisoryRescue: true, tlOpenedTotal: 0, downstreamReason: '' }));
_resetAdvisoryBasket();
check('B5 claim then release frees slot for later setup',
  claimAdvisoryBasket(1, 'SELL', '2026-12-17')
  && shouldReleaseRescueBasket({ advisoryRescue: true, tlOpenedTotal: 0, downstreamReason: 'no fill' })
  && releaseAdvisoryBasket(1, 'SELL', '2026-12-17')
  && !advisoryBasketClaimed(1, 'SELL', '2026-12-17')
  && claimAdvisoryBasket(1, 'SELL', '2026-12-17'));

// C. acted labeling at grade time
const base = { userId: 1, symbol: 'GBPJPY', signal: 'SELL', entry: 200, stopLoss: 201, takeProfit: 197, decision: 'REJECTED', stage: 'ai_returned' };
check('C1 rescue row pending execution, not blocked:ai_returned',
  propConfirmVerdict({ ...base, advisoryRescue: true }).gateResult === 'advisory_rescue_pending_execution');
check('C2 rescue acted false until stamp proves fill',
  propConfirmVerdict({ ...base, advisoryRescue: true }).acted === false);
check('C3 non-rescue rejected labeling unchanged',
  propConfirmVerdict(base).gateResult === 'blocked:ai_returned');
check('C4 confirmed still acted+filled',
  (() => { const v = propConfirmVerdict({ ...base, decision: 'CONFIRMED' }); return v.acted && v.gateResult === 'filled'; })());

// D. wiring pins
const routes = src('server/routes.ts');
check('D1 fan-out gated by rescueTlFanoutAllowed', routes.includes('const _fanoutAllowed = rescueTlFanoutAllowed({ chartAutoOn: _chartAutoOn, advisoryRescue: _isAdvisoryRescue })'));
check('D2 fan-out loop enters on _fanoutAllowed', routes.includes('if (_fanoutAllowed && !tlGateBlocked'));
check('D3 chart env not flipped in code', !routes.includes("process.env.CHART_DATA_AUTOTRADE_ENABLED = 'true'"));
check('D4 kill-off skip reason honest', routes.includes('RESCUE TL EXECUTE OFF (FX_RESCUE_TL_EXECUTE=off)'));
check('D5 release no longer requires !shouldMT5Execute', !routes.includes('_tlOpenedTotal === 0 && !shouldMT5Execute'));
check('D6 execution stamp wired with opened total + EA flag',
  routes.includes('stampPropConfirmExecution({') && routes.includes('tlOpenedTotal: _tlOpenedTotal') && routes.includes('eaExecute: shouldMT5Execute'));
const prop = src('server/services/fx-prop-shadow.ts');
check('D7 stamp sets acted from proven fills (Dec 18: placed limit is not a fill)', prop.includes('acted = $4::boolean') && prop.includes('filled > 0, gate, outcome'));
check('D8 stamp matches rescue rows only', prop.includes("terms->>'advisoryRescue' = 'true'"));
check('D9 stamp merges execution_outcome/tl_opened_total/ea_execute/tl_skip',
  prop.includes("'execution_outcome'") && prop.includes("'tl_opened_total'") && prop.includes("'ea_execute'") && prop.includes("'tl_skip'"));
check('D10 grade terms carry execution fields null initially',
  prop.includes('execution_outcome: null, tl_opened_total: null'));
check('D11 SW v390', src('client/public/sw.js').includes('vedd-v390'));

console.log(`\n${total - failures}/${total} passed`);
if (failures) process.exit(1);
