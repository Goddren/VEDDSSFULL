/**
 * FX stale-entry guard (Dec 17, 2026) — checks.
 * Run: node --import tsx/esm scripts/check-fx-stale-entry-guard.ts
 * Pinned incident: XAUUSD SELL plan 3694.96/SL 3703.38 filled 3713.47
 * (past stop) ~2 min late, -$27.65; intended 4.16 lots, broker 0.79.
 */
import { readFileSync } from 'node:fs';
import { staleEntryDecision, staleEntryGuardEnabled, sizeMismatch } from '../server/services/fx-stale-entry-guard';

let failures = 0, total = 0;
const check = (name: string, cond: boolean) => {
  total++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`); if (!cond) failures++;
};
const src = (p: string) => readFileSync(p, 'utf8');
delete process.env.FX_STALE_ENTRY_GUARD;

// A. the Dec 17 incident itself
const incident = staleEntryDecision({ direction: 'SELL', entry: 3694.96, stopLoss: 3703.38, takeProfit: 3670, freshPrice: 3713.47, freshAgeMs: 30_000, orderType: 'limit_entry' });
check('A1 incident blocked: market through stop', !incident.allow && incident.reason === 'market_through_stop');
check('A2 fresh at plan allowed', staleEntryDecision({ direction: 'SELL', entry: 3694.96, stopLoss: 3703.38, takeProfit: 3670, freshPrice: 3695.5, freshAgeMs: 30_000 }).allow);
check('A3 BUY through stop blocked', !staleEntryDecision({ direction: 'BUY', entry: 100, stopLoss: 99, takeProfit: 103, freshPrice: 98.9 }).allow);
check('A4 through target blocked (move done)', staleEntryDecision({ direction: 'BUY', entry: 100, stopLoss: 99, takeProfit: 103, freshPrice: 103.2 }).reason === 'market_through_target');

// B. drift bands (risk = 1)
check('B1 adverse 60% of risk blocked', staleEntryDecision({ direction: 'BUY', entry: 100, stopLoss: 99, takeProfit: 103, freshPrice: 99.4 }).reason === 'adverse_drift');
check('B2 adverse 40% allowed', staleEntryDecision({ direction: 'BUY', entry: 100, stopLoss: 99, takeProfit: 103, freshPrice: 99.6 }).allow);
check('B3 chase 60% market blocked', staleEntryDecision({ direction: 'BUY', entry: 100, stopLoss: 99, takeProfit: 103, freshPrice: 100.6, orderType: 'market' }).reason === 'chase_drift');
check('B4 chase 60% limit allowed (waiting is its job)', staleEntryDecision({ direction: 'BUY', entry: 100, stopLoss: 99, takeProfit: 103, freshPrice: 100.6, orderType: 'limit_entry' }).allow);
check('B5 SELL adverse drift blocked', !staleEntryDecision({ direction: 'SELL', entry: 100, stopLoss: 101, takeProfit: 97, freshPrice: 100.6 }).allow);

// C. fail closed + kill switch
check('C1 unreadable fresh price blocked', staleEntryDecision({ direction: 'BUY', entry: 100, stopLoss: 99, freshPrice: null }).reason === 'fresh_price_unreadable');
check('C2 stale candle blocked', staleEntryDecision({ direction: 'BUY', entry: 100, stopLoss: 99, freshPrice: 100.1, freshAgeMs: 400_000 }).reason === 'fresh_price_stale');
check('C3 invalid levels blocked', !staleEntryDecision({ direction: 'BUY', entry: 100, stopLoss: 100, freshPrice: 100 }).allow);
process.env.FX_STALE_ENTRY_GUARD = 'off';
check('C4 kill switch allows + labeled', staleEntryDecision({ direction: 'SELL', entry: 3694.96, stopLoss: 3703.38, freshPrice: 3713.47 }).reason === 'kill_switch_off' && !staleEntryGuardEnabled());
delete process.env.FX_STALE_ENTRY_GUARD;
check('C5 kill switch restored', staleEntryGuardEnabled());

// D. size mismatch stamp
const inc = sizeMismatch({ intendedLots: 4.16, sentLots: 4.16, brokerQty: 0.79 });
check('D1 incident mismatch flagged', inc.mismatch && inc.intended === 4.16 && inc.broker === 0.79);
check('D2 exact fill no mismatch', !sizeMismatch({ intendedLots: 2, sentLots: 2, brokerQty: 2 }).mismatch);
check('D3 lot-step rounding no mismatch', !sizeMismatch({ intendedLots: 2.005, sentLots: 2 }).mismatch);
check('D4 clamp-only mismatch flagged via sent', sizeMismatch({ intendedLots: 4.16, sentLots: 0.79 }).mismatch);
check('D5 unknown actuals no false flag', !sizeMismatch({ intendedLots: 4.16 }).mismatch);

// E. wiring pins
const routes = src('server/routes.ts');
check('E1 guard runs before TL placement', routes.indexOf('[StaleGuard]') > 0 && routes.indexOf('[StaleGuard]') < routes.indexOf('const connResult = await executeMT5SignalOnTradeLocker(tlConn, {\n                  action: \'OPEN\',\n                  symbol: sanitizedSymbol,\n                  direction: analysis.signal,\n                  volume: connLot,'));
check('E2 fresh price from TL 1m candles', routes.includes('getCandlesticks(sanitizedSymbol, 1,'));
check('E3 skip marked in tl_skip', routes.includes('STALE ENTRY: ${_stale.detail}'));
check('E4 size stamp computed + warned', routes.includes('_sizeStamp = sizeMismatch({') && routes.includes('[SizeStamp]'));
check('E5 trade log volume = actual sent', routes.includes('volume: (connResult as any).volume ?? connLot,'));
check('E6 stamp pass-through to prop row', routes.includes('staleGuard: _staleGuardStamp') && routes.includes('sizeStamp: _sizeStamp'));
check('E7 chart autotrade env not flipped', !routes.includes("process.env.CHART_DATA_AUTOTRADE_ENABLED = 'true'"));
const tl = src('server/tradelocker.ts');
check('E8 broker fill qty/price returned', tl.includes('filledQuantity: Number(orderResult.filledQuantity)') && tl.includes('filledPrice: Number(orderResult.filledPrice)'));
const prop = src('server/services/fx-prop-shadow.ts');
check('E9 prop stamp merges stale_guard/size_stamp', prop.includes("'stale_guard', $10::jsonb") && prop.includes("'size_stamp', $11::jsonb"));
check('E10 grade terms carry fields null initially', prop.includes('stale_guard: null, size_stamp: null'));
check('E11 SW v390', src('client/public/sw.js').includes('vedd-v390'));

console.log(`\n${total - failures}/${total} passed`);
if (failures) process.exit(1);
