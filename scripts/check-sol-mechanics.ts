/** Sol mechanics fix (Dec 17 audit): one position per coin, re-entry
 *  cooldown, entry-price freshness, stop-slippage guards.
 *  Run: node --import tsx/esm scripts/check-sol-mechanics.ts */
import { readFileSync } from 'node:fs';
import { solCoinAlreadyOpen, solReentryBlocked, solEntryPriceFresh, solStopVelocityExit, solGapPrintNeedsConfirm } from '../server/services/sol-mechanics';
let failures = 0, total = 0;
const check = (n: string, c: boolean) => { total++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}`); if (!c) failures++; };
const src = (p: string) => readFileSync(p, 'utf8');
const now = Date.now();
const open = [{ mint: 'M1', symbol: 'AAA', strategyId: 's1', status: 'open' }];
// A: one position per coin across strategies
check('A1 same mint other strategy blocked', solCoinAlreadyOpen(open, 'M1', 'AAA'));
check('A2 different mint allowed', !solCoinAlreadyOpen(open, 'M2', 'BBB'));
check('A3 closed position does not block', !solCoinAlreadyOpen([{ mint: 'M1', status: 'closed' }], 'M1'));
check('A4 symbol fallback when mint missing', solCoinAlreadyOpen(open, '', 'AAA'));
// B: re-entry cooldown
check('B1 10m after win blocked (30m base)', solReentryBlocked([{ mint: 'M1', closedAt: new Date(now - 10 * 60000).toISOString(), closePnlPct: 5 }], 'M1', now));
check('B2 40m after win allowed', !solReentryBlocked([{ mint: 'M1', closedAt: new Date(now - 40 * 60000).toISOString(), closePnlPct: 5 }], 'M1', now));
check('B3 40m after loss still blocked (2h)', solReentryBlocked([{ mint: 'M1', closedAt: new Date(now - 40 * 60000).toISOString(), closePnlPct: -5 }], 'M1', now));
check('B4 3h after loss allowed', !solReentryBlocked([{ mint: 'M1', closedAt: new Date(now - 180 * 60000).toISOString(), closePnlPct: -5 }], 'M1', now));
check('B5 other mint not blocked', !solReentryBlocked([{ mint: 'M9', closedAt: new Date(now - 60000).toISOString(), closePnlPct: -5 }], 'M1', now));
// C: entry freshness
check('C1 scan/ref within 5% fresh', solEntryPriceFresh(1.04, 1.0, 1.02));
check('C2 scan 10% from ref stale', !solEntryPriceFresh(1.10, 1.0, null));
check('C3 second source disagrees stale', !solEntryPriceFresh(1.0, 1.0, 1.10));
check('C4 no second source ok if scan/ref agree', solEntryPriceFresh(1.0, 1.01, null));
check('C5 zero price rejected', !solEntryPriceFresh(0, 1.0, null));
// D: stop velocity (entry 100, sl 5%)
check('D1 fast fall to -3.5% exits early', solStopVelocityExit({ entryPrice: 100, lastPrice: 99, currentPrice: 96.5, slPct: 5 }));
check('D2 slow drift to -3.5% holds', !solStopVelocityExit({ entryPrice: 100, lastPrice: 96.8, currentPrice: 96.5, slPct: 5 }));
check('D3 small dip holds', !solStopVelocityExit({ entryPrice: 100, lastPrice: 100, currentPrice: 98, slPct: 5 }));
// E: gap print confirm (sl 5%, >15% single-poll drop)
check('E1 -52% print needs confirm', solGapPrintNeedsConfirm({ entryPrice: 100, lastPrice: 100, currentPrice: 48, slPct: 5 }));
check('E2 normal -6% stop no confirm', !solGapPrintNeedsConfirm({ entryPrice: 100, lastPrice: 100, currentPrice: 94, slPct: 5 }));
check('E3 -16% gap needs confirm', solGapPrintNeedsConfirm({ entryPrice: 100, lastPrice: 100, currentPrice: 84, slPct: 5 }));
// F: kill switch
process.env.SOL_MECHANICS_FIX = 'off';
check('F1 kill off: dedupe off', !solCoinAlreadyOpen(open, 'M1', 'AAA'));
check('F2 kill off: cooldown off', !solReentryBlocked([{ mint: 'M1', closedAt: new Date(now - 60000).toISOString(), closePnlPct: -5 }], 'M1', now));
check('F3 kill off: velocity off', !solStopVelocityExit({ entryPrice: 100, lastPrice: 99, currentPrice: 96.5, slPct: 5 }));
check('F4 kill off: freshness back to 15%', solEntryPriceFresh(1.10, 1.0, null));
delete process.env.SOL_MECHANICS_FIX;
// G: wiring
const eng = src('server/services/sol-engine.ts');
check('G1 shadow one-per-coin wired', eng.includes('solCoinAlreadyOpen(openAll, mint'));
check('G2 shadow cooldown wired', eng.includes('solReentryBlocked(state.closedShadowPositions, mint)'));
check('G3 paper cooldown wired', eng.includes('solReentryBlocked(state.closedPaperPositions, tokenMint)'));
check('G4 live mint dedupe+cooldown wired', eng.includes('solCoinAlreadyOpen(state.livePositions, tokenMint') && eng.includes('solReentryBlocked(state.closedLivePositions, tokenMint)'));
check('G5 entry freshness wired', eng.includes('solEntryPriceFresh(scanPrice, ref, second)'));
check('G6 gap confirm wired both monitors', (eng.match(/confirmGapDownPrint\(pos, fresh, lastGood\)/g) || []).length === 2);
check('G7 velocity wired both monitors', (eng.match(/solStopVelocityExit\(\{ entryPrice: pos\.entryPrice/g) || []).length === 2);
check('G8 sl_velocity stamped', eng.includes("'sl_velocity'"));
check('G9 live gate consult untouched', eng.includes('consultSolFxLiveGate'));
check('G10 SW v392', src('client/public/sw.js').includes('vedd-v392'));
console.log(`\n${total - failures}/${total} passed`);
if (failures) process.exit(1);
