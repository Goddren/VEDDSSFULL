/**
 * FX queue-1 (Dec 18, 2026) — basket expiry hand-back, JPY margin math,
 * rescue-lane R:R geometry. Run:
 *   node --import tsx/esm scripts/check-fx-basket-jpy-rr.ts
 *
 * Dec 18 full-scan bugs pinned:
 *  (1) XAUUSD SELL rescue limit expired unfilled 11:44 AM CT and the SELL
 *      basket slot was never handed back — SELL lane shut all day, 17 cap
 *      blocks. Release existed only on downstream block in the same
 *      request, never on limit expiry/cancel.
 *  (2) JPY margin math demanded $4.3M–$18.2M vs $398,806 free — notional
 *      multiplied by the JPY price (~155/208) as if it were dollars, so
 *      USDJPY/GBPJPY rescues were killed by the margin gate.
 *  (3) Plans drawn 2.4/4.0 ATR = 1.67R, guard demanded 2.0R — US30 could
 *      never pass as drawn. Rescue lane (>=88, half size, basket-capped)
 *      now judged at the live engine's >=88 sub-2.0 floor (1.5R hard
 *      floor); ordinary signals keep 2.0R; rr/minRR/lane stamped.
 */
import { readFileSync } from 'node:fs';
import {
  claimAdvisoryBasket, advisoryBasketClaimed, _resetAdvisoryBasket,
  registerRescuePendingOrder, releaseRescueBasketForPendingEnd,
  markRescueBasketFilled, rescuePendingCountForClaim,
  rescuePendingOrdersForConnection, rescuePendingGoneDecision,
  plannedRR, rescueRrDecision, RESCUE_RR_FLOOR, STANDARD_RR_FLOOR,
} from '../server/services/fx-advisory-rescue';
import {
  estimateFanoutMarginUsd, estimateFanoutMarginDetail, fxPairOf,
} from '../server/services/fanout-per-account-risk';

let failures = 0, total = 0;
const check = (name: string, cond: boolean, detail = '') => {
  total++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!cond) failures++;
};
const approx = (a: number | null | undefined, b: number, tol = 0.01) =>
  a != null && Math.abs(a - b) < tol;
const src = (p: string) => readFileSync(p, 'utf8');
const DAY = '2026-12-18';

// ── A. Basket hand-back on pending expiry/cancel ────────────────────────────
_resetAdvisoryBasket();
check('A1 SELL claim taken at gate', claimAdvisoryBasket(1, 'SELL', DAY));
check('A2 second SELL same day refused while slot held', !claimAdvisoryBasket(1, 'SELL', DAY));
check('A3 rescue limit registers against claim', registerRescuePendingOrder({
  userId: 1, direction: 'SELL', dayKey: DAY, symbol: 'XAUUSD',
  orderId: 'ord-1', connectionId: '31', orderType: 'limit_entry', placedMs: Date.now(),
}));
check('A4 market order never registers (fill consumes slot)', !registerRescuePendingOrder({
  userId: 1, direction: 'SELL', dayKey: DAY, symbol: 'XAUUSD',
  orderId: 'ord-mkt', connectionId: '31', orderType: 'market', placedMs: Date.now(),
}));
check('A5 pending listed for its connection', rescuePendingOrdersForConnection('31').length === 1
  && rescuePendingOrdersForConnection('99').length === 0);
{
  const r = releaseRescueBasketForPendingEnd({ connectionId: '31', orderId: 'ord-1', reason: 'pending_expired_unfilled' });
  check('A6 expiry unfilled hands slot back', r.tracked && r.released && r.remainingPending === 0);
}
check('A7 slot actually free after hand-back', !advisoryBasketClaimed(1, 'SELL', DAY));
check('A8 later eligible SELL can claim same day', claimAdvisoryBasket(1, 'SELL', DAY));
{
  const r = releaseRescueBasketForPendingEnd({ connectionId: '31', orderId: 'ord-unknown', reason: 'pending_expired_unfilled' });
  check('A9 untracked order never touches claim', !r.tracked && !r.released && advisoryBasketClaimed(1, 'SELL', DAY));
}
// Multi-account fan-out: one expiry must not free slot while sibling works.
_resetAdvisoryBasket();
claimAdvisoryBasket(1, 'BUY', DAY);
registerRescuePendingOrder({ userId: 1, direction: 'BUY', dayKey: DAY, symbol: 'EURUSD', orderId: 'a1', connectionId: '30', orderType: 'limit_entry', placedMs: 1 });
registerRescuePendingOrder({ userId: 1, direction: 'BUY', dayKey: DAY, symbol: 'EURUSD', orderId: 'a2', connectionId: '31', orderType: 'stop_entry', placedMs: 1 });
check('A10 two sibling pendings tracked', rescuePendingCountForClaim(1, 'BUY', DAY) === 2);
{
  const r = releaseRescueBasketForPendingEnd({ connectionId: '30', orderId: 'a1', reason: 'pending_expired_unfilled' });
  check('A11 first sibling expiry holds slot (one still working)', r.tracked && !r.released && r.remainingPending === 1
    && advisoryBasketClaimed(1, 'BUY', DAY));
  const r2 = releaseRescueBasketForPendingEnd({ connectionId: '31', orderId: 'a2', reason: 'pending_friday_close_unfilled' });
  check('A12 last sibling end releases slot', r2.tracked && r2.released && !advisoryBasketClaimed(1, 'BUY', DAY));
}
// Proven fill consumes: sibling expiry afterwards must NOT release.
_resetAdvisoryBasket();
claimAdvisoryBasket(1, 'SELL', DAY);
registerRescuePendingOrder({ userId: 1, direction: 'SELL', dayKey: DAY, symbol: 'GBPJPY', orderId: 'b1', connectionId: '30', orderType: 'limit_entry', placedMs: 1 });
markRescueBasketFilled(1, 'SELL', DAY);
{
  const r = releaseRescueBasketForPendingEnd({ connectionId: '30', orderId: 'b1', reason: 'pending_expired_unfilled' });
  check('A13 filled claim never released by sibling expiry', !r.tracked && advisoryBasketClaimed(1, 'SELL', DAY));
}
// Kill switch restores old behavior.
_resetAdvisoryBasket();
claimAdvisoryBasket(1, 'SELL', DAY);
process.env.FX_BASKET_EXPIRY_RELEASE = 'off';
check('A14 kill switch: no registration', !registerRescuePendingOrder({
  userId: 1, direction: 'SELL', dayKey: DAY, symbol: 'XAUUSD',
  orderId: 'c1', connectionId: '31', orderType: 'limit_entry', placedMs: 1,
}));
delete process.env.FX_BASKET_EXPIRY_RELEASE;
registerRescuePendingOrder({ userId: 1, direction: 'SELL', dayKey: DAY, symbol: 'XAUUSD', orderId: 'c1', connectionId: '31', orderType: 'limit_entry', placedMs: 1 });
process.env.FX_BASKET_EXPIRY_RELEASE = 'off';
{
  const r = releaseRescueBasketForPendingEnd({ connectionId: '31', orderId: 'c1', reason: 'pending_expired_unfilled' });
  check('A15 kill switch: no hand-back', !r.released && advisoryBasketClaimed(1, 'SELL', DAY));
}
delete process.env.FX_BASKET_EXPIRY_RELEASE;
// Reconcile verdicts.
check('A16 gone + open position = filled', rescuePendingGoneDecision({ hasOpenPosition: true, inFilledHistory: false }) === 'filled');
check('A17 gone + filled history = filled (filled then closed)', rescuePendingGoneDecision({ hasOpenPosition: false, inFilledHistory: true }) === 'filled');
check('A18 gone + no evidence = ended unfilled', rescuePendingGoneDecision({ hasOpenPosition: false, inFilledHistory: false }) === 'ended_unfilled');

// ── B. JPY margin math ──────────────────────────────────────────────────────
// Dec 18: free margin $398,806.81. 14 lots USDJPY @155 legacy demanded
// 14×100k×155/50 = $4.34M; correct is 14×$100k/50 = $28,000.
{
  const legacy = estimateFanoutMarginUsd({ lots: 14, contractSize: 100_000, price: 155, leverage: 50 });
  check('B1 legacy formula reproduces the $4.3M bug (no symbol)', approx(legacy, 4_340_000, 1), `$${legacy}`);
  const fixed = estimateFanoutMarginDetail({ lots: 14, contractSize: 100_000, price: 155, leverage: 50, symbol: 'USDJPY' });
  check('B2 USDJPY margin = lots×$100k/leverage ($28,000)', approx(fixed?.requiredUsd, 28_000, 1), `$${fixed?.requiredUsd}`);
  check('B3 USDJPY basis exact 1/price', fixed?.basis === 'base_usd_exact' && approx(fixed?.quoteToUsd, 1 / 155, 1e-9));
  check('B4 USDJPY rescue fits $398,806 free', (fixed?.requiredUsd ?? Infinity) < 398_806.81);
}
// GBPJPY cross: 208 × (1/155 USDJPY) = 1.3419 GBPUSD → 1 lot margin $2,683.87 @1:50.
// Legacy demanded 1×100k×208/50 = $416,000/lot ($18.2M at ~43.75 lots).
{
  const d = estimateFanoutMarginDetail({ lots: 1, contractSize: 100_000, price: 208, leverage: 50, symbol: 'GBPJPY', quoteToUsd: 1 / 155 });
  check('B5 GBPJPY margin converts via USDJPY', approx(d?.requiredUsd, 208 * 100_000 / 155 / 50, 0.5), `$${d?.requiredUsd}`);
  check('B6 GBPJPY basis quote_converted, quote JPY', d?.basis === 'quote_converted' && d?.quoteCurrency === 'JPY');
  const big = estimateFanoutMarginDetail({ lots: 43.75, contractSize: 100_000, price: 208, leverage: 50, symbol: 'GBPJPY', quoteToUsd: 1 / 155 });
  check('B7 the $18.2M demand becomes ~$117k', approx(big?.requiredUsd, 43.75 * 208 * 100_000 / 155 / 50, 5)
    && (big?.requiredUsd ?? Infinity) < 398_806.81, `$${big?.requiredUsd}`);
  const book = estimateFanoutMarginDetail({ lots: 1, contractSize: 100_000, price: 208, leverage: 50, symbol: 'GBPJPY' });
  check('B8 GBPJPY rate-book fallback still sane (<$5k/lot, not $416k)', book != null && book.requiredUsd < 5_000, `$${book?.requiredUsd}`);
}
// Unchanged lanes.
check('B9 EURUSD unchanged $2,160', approx(estimateFanoutMarginUsd({ lots: 1, contractSize: 100_000, price: 1.08, leverage: 50, symbol: 'EURUSD' }), 2160));
check('B10 XAUUSD unchanged $7,338', approx(estimateFanoutMarginUsd({ lots: 1, contractSize: 100, price: 3669, leverage: 50, symbol: 'XAUUSD' }), 7338));
check('B11 US30 unchanged $9,922.80', approx(estimateFanoutMarginUsd({ lots: 10, contractSize: 1, price: 49_614, leverage: 50, symbol: 'US30' }), 9922.8));
check('B12 USDCHF exact: 1 lot = $2,000 @1:50 any price', approx(estimateFanoutMarginUsd({ lots: 1, contractSize: 100_000, price: 0.88, leverage: 50, symbol: 'USDCHF' }), 2000));
check('B13 broker suffix pair parsed', fxPairOf('USDJPYm') === 'USDJPY' && fxPairOf('GBPJPY.pro') === 'GBPJPY' && fxPairOf('US30') === null && fxPairOf('XAUUSD') === null);
check('B14 kill switch restores legacy JPY demand', approx(
  estimateFanoutMarginUsd({ lots: 14, contractSize: 100_000, price: 155, leverage: 50, symbol: 'USDJPY', legacyMarginFormula: true }), 4_340_000, 1));
check('B15 unusable inputs still null (fail closed)',
  estimateFanoutMarginUsd({ lots: 0, contractSize: 100_000, price: 155, leverage: 50, symbol: 'USDJPY' }) === null
  && estimateFanoutMarginUsd({ lots: 1, contractSize: 100_000, price: 0, leverage: 50, symbol: 'USDJPY' }) === null);

// ── C. Rescue-lane R:R geometry ─────────────────────────────────────────────
check('C1 floors: rescue 1.5 hard, standard 2.0', RESCUE_RR_FLOOR === 1.5 && STANDARD_RR_FLOOR === 2.0);
check('C2 plan as drawn is 1.67R (4.0/2.4 ATR)', approx(plannedRR(100, 97.6, 104), 4.0 / 2.4, 1e-9));
{
  const us30 = rescueRrDecision({ advisoryRescue: true, rr: 4.0 / 2.4, tightRange: false });
  check('C3 US30 rescue 1.67R passes rescue lane', us30.allow && us30.minRR === 1.5 && us30.lane === 'rescue');
  const ordinary = rescueRrDecision({ advisoryRescue: false, rr: 4.0 / 2.4, tightRange: false });
  check('C4 ordinary 1.67R still blocked at 2.0 (guard not gutted)', !ordinary.allow && ordinary.minRR === 2.0 && ordinary.lane === 'standard');
  const tight = rescueRrDecision({ advisoryRescue: false, rr: 1.67, tightRange: true });
  check('C5 tight-range relaxation unchanged', tight.allow && tight.lane === 'tight_range');
  const subFloor = rescueRrDecision({ advisoryRescue: true, rr: 1.49, tightRange: false });
  check('C6 rescue sub-1.5R still blocked (hard floor)', !subFloor.allow);
  const atFloor = rescueRrDecision({ advisoryRescue: true, rr: 1.5, tightRange: false });
  check('C7 rescue exactly 1.5R passes', atFloor.allow);
}
process.env.FX_RESCUE_RR_ALIGN = 'off';
check('C8 kill switch restores 2.0 demand for rescues',
  !rescueRrDecision({ advisoryRescue: true, rr: 1.67, tightRange: false }).allow);
delete process.env.FX_RESCUE_RR_ALIGN;
check('C9 plannedRR garbage safe', plannedRR(0, 1, 2) === null && plannedRR(100, 100, 104) === null);

// ── D. Wiring pins ──────────────────────────────────────────────────────────
const routes = src('server/routes.ts');
const sync = src('server/services/tradelocker-sync.ts');
const prop = src('server/services/fx-prop-shadow.ts');
check('D1 guard judged with rescue lane', routes.includes('advisoryRescue: _isAdvisoryRescue,'));
check('D2 rr stamp captured from guard', routes.includes('_rrStamp = { rr: analysisGuard.rr, minRR: analysisGuard.minRR'));
check('D3 margin detail + symbol + kill switch wired', routes.includes('estimateFanoutMarginDetail({')
  && routes.includes("legacyMarginFormula: process.env.FANOUT_JPY_MARGIN_FIX === 'off'"));
check('D4 margin calc logged with basis', routes.includes('margin calc:') && routes.includes('_mgDetail.basis'));
check('D5 placed limit registers for hand-back', routes.includes('registerRescuePendingOrder({'));
check('D6 proven fill consumes claim', routes.includes('markRescueBasketFilled(token.userId, _basketDir, _basketDay)'));
check('D7 pending-only stamps pending_unfilled, not filled', routes.includes("? 'pending_unfilled'") && routes.includes('tlFilledTotal: _tlFilledTotal'));
check('D8 downstream release reason stamped', routes.includes("advisoryBasketReleaseReason = 'downstream_no_fill'"));
check('D9 execution stamp carries rr/margin/basket', routes.includes('rrStamp: _rrStamp') && routes.includes('marginStamp: _marginStamp') && routes.includes('basketPending: _basketPending'));
check('D10 sweep releases on confirmed expiry cancel', sync.includes('releaseRescueBasketForPendingEnd({ connectionId: conn.id, orderId: o.id, reason: basketReason })'));
check('D11 sweep reconcile: gone unfilled hands back', sync.includes("reason: 'pending_gone_unfilled'") && sync.includes('rescuePendingGoneDecision({ hasOpenPosition, inFilledHistory })'));
check('D12 failed pending read never frees slots', sync.includes('const orders = await svc.getPendingOrders().catch(() => null);')
  && sync.includes('if (!Array.isArray(orders)) return;'));
check('D13 basket release stamped to prop row + guard log', sync.includes('stampPropConfirmBasketRelease') && sync.includes("'basket_released_pending_end'"));
check('D14 prop terms carry rr/margin/basket stamps', prop.includes("'rr_stamp', $12::jsonb") && prop.includes("'margin_stamp', $13::jsonb") && prop.includes("'basket_release_reason', $14::text"));
check('D15 acted keys on proven fills', prop.includes('filled > 0, gate, outcome'));
check('D16 pool/mastery/live switches untouched', !routes.includes('FX_BASKET_EXPIRY_RELEASE = ')
  && !sync.includes('CHART_DATA_AUTOTRADE_ENABLED'));
check('D17 SW v398', src('client/public/sw.js').includes('vedd-v398'));

console.log(`\n${total - failures}/${total} passed`);
if (failures) process.exit(1);
