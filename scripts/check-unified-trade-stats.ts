/**
 * check-unified-trade-stats.ts — UNIFIED TRADE STATS (the numbers-unification fix).
 *
 * A. Chicago day window: Intl-based America/Chicago boundaries — a close at
 *    2026-11-30T05:30:00Z (Nov 29, 11:30 PM CT) counts in Chicago Nov 29;
 *    2026-11-30T06:30:00Z counts Nov 30; DST days are 23h / 25h.
 * B. Week window: the shared trading-week convention (Sunday 21:00 UTC).
 * C. Scope classifiers: tradelocker_auto + dxtrade land in the TradeLocker
 *    bucket, never MT5; kalshi/polymarket/solana in neither FX bucket.
 * D. The one loader merge: DB + MT5 EA cache merged, deduped by ticket,
 *    PENDING excluded, close time = closedAt || createdAt.
 * E. The one summarizer: win rate = wins/(wins+losses), flats excluded
 *    (1W/1L/1 flat → 50%); realized P&L from closed rows only — floating can
 *    never leak in because open/PENDING rows never enter the merged set.
 * F. End-to-end scenario over the shared helpers (the Nov 30 live proof:
 *    dashboard +$152.12 vs weekly +$159.94 — one realized figure, floating
 *    separate, per-bucket scopes that can't contaminate each other).
 * G. Kill switch: UNIFIED_TRADE_STATS=off disables; anything else enables.
 * H. Source pins: all five endpoints use the shared helper behind the flag;
 *    the platform-monitors scope fix is present; the vedd-live-engine status
 *    goalTracker and live-trading-engine.ts are untouched; sw vedd-v306.
 *
 * Run: npx tsx scripts/check-unified-trade-stats.ts  (no DATABASE_URL needed)
 */
import { readFileSync } from 'fs';
import path from 'path';

let pass = 0, fail = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`); }
}
const read = (p: string) => readFileSync(path.join(process.cwd(), p), 'utf8');

async function main() {
  // Deterministic env for the kill-switch section.
  delete process.env.UNIFIED_TRADE_STATS;

  const stats = await import('../server/services/trade-stats');
  const { chicagoDayWindow, tradingWeekStartUTC, classifyTradeBucket,
    mergeUnifiedClosedTrades, summarizeUnified, rowsInWindow,
    unifiedTradeStatsEnabled } = stats;

  console.log('A. Chicago day window');
  const w29 = chicagoDayWindow(new Date('2026-11-30T05:30:00Z')); // Nov 29, 11:30 PM CT
  check('A1 05:30Z close belongs to Chicago Nov 29', w29.dateStr === '2026-11-29', w29.dateStr);
  check('A2 Nov 29 window is 06:00Z → 06:00Z (CST)', w29.start.toISOString() === '2026-11-29T06:00:00.000Z'
    && w29.end.toISOString() === '2026-11-30T06:00:00.000Z', `${w29.start.toISOString()} → ${w29.end.toISOString()}`);
  const w30 = chicagoDayWindow(new Date('2026-11-30T06:30:00Z')); // Nov 30, 12:30 AM CT
  check('A3 06:30Z close belongs to Chicago Nov 30', w30.dateStr === '2026-11-30', w30.dateStr);
  check('A4 Nov 30 window starts where Nov 29 ends', w30.start.getTime() === w29.end.getTime());
  const spring = chicagoDayWindow(new Date('2026-03-08T12:00:00Z'));
  check('A5 spring-forward day is 23h (06:00Z → 05:00Z)', spring.dateStr === '2026-03-08'
    && (spring.end.getTime() - spring.start.getTime()) === 23 * 3600_000
    && spring.start.toISOString() === '2026-03-08T06:00:00.000Z'
    && spring.end.toISOString() === '2026-03-09T05:00:00.000Z',
    `${spring.start.toISOString()} → ${spring.end.toISOString()}`);
  const fall = chicagoDayWindow(new Date('2026-11-01T12:00:00Z'));
  check('A6 fall-back day is 25h (05:00Z → 06:00Z)', fall.dateStr === '2026-11-01'
    && (fall.end.getTime() - fall.start.getTime()) === 25 * 3600_000
    && fall.start.toISOString() === '2026-11-01T05:00:00.000Z'
    && fall.end.toISOString() === '2026-11-02T06:00:00.000Z',
    `${fall.start.toISOString()} → ${fall.end.toISOString()}`);

  console.log('B. week window — Sunday 21:00 UTC');
  check('B1 Mon Nov 30 10:00Z → week opened Sun Nov 29 21:00Z',
    tradingWeekStartUTC(new Date('2026-11-30T10:00:00Z')).toISOString() === '2026-11-29T21:00:00.000Z');
  check('B2 Sun Nov 29 20:00Z (before the open) → Sun Nov 22 21:00Z',
    tradingWeekStartUTC(new Date('2026-11-29T20:00:00Z')).toISOString() === '2026-11-22T21:00:00.000Z');
  check('B3 Sun Nov 29 21:00Z exactly → itself',
    tradingWeekStartUTC(new Date('2026-11-29T21:00:00Z')).toISOString() === '2026-11-29T21:00:00.000Z');

  console.log('C. scope classifiers');
  check('C1 tradelocker → tradelocker', classifyTradeBucket('tradelocker') === 'tradelocker');
  check('C2 tradelocker_auto → tradelocker (never MT5)', classifyTradeBucket('tradelocker_auto') === 'tradelocker');
  check('C3 dxtrade → tradelocker (never MT5)', classifyTradeBucket('dxtrade') === 'tradelocker');
  check('C4 mt5_ea → mt5', classifyTradeBucket('mt5_ea') === 'mt5');
  check('C5 mt5_copier → mt5', classifyTradeBucket('mt5_copier') === 'mt5');
  check('C6 manual / missing source → mt5 (legacy default)', classifyTradeBucket('manual') === 'mt5'
    && classifyTradeBucket(null) === 'mt5' && classifyTradeBucket('') === 'mt5');
  check('C7 kalshi/polymarket/solana → other (neither FX bucket)',
    classifyTradeBucket('kalshi') === 'other' && classifyTradeBucket('polymarket') === 'other'
    && classifyTradeBucket('solana') === 'other');

  console.log('D. loader merge — DB + EA cache, deduped by ticket');
  const dbRows = [
    { id: 1, result: 'WIN', profitLoss: 10, closedAt: '2026-11-30T14:00:00Z', createdAt: '2026-11-30T13:00:00Z', source: 'mt5_ea', mt5Ticket: '111', symbol: 'EURUSD' },
    { id: 2, result: 'PENDING', profitLoss: 0, closedAt: null, createdAt: '2026-11-30T14:05:00Z', source: 'mt5_ea', mt5Ticket: '222', symbol: 'EURUSD' },
    { id: 3, result: 'LOSS', profitLoss: -5, closedAt: null, createdAt: '2026-11-30T15:00:00Z', source: 'tradelocker_auto', mt5Ticket: null, symbol: 'USDJPY' },
    { id: 4, result: 'CLOSED_UNKNOWN', profitLoss: 2, closedAt: '2026-11-30T16:00:00Z', createdAt: '2026-11-30T15:30:00Z', source: 'mt5_copier', mt5Ticket: '444', symbol: 'XAUUSD' },
  ];
  const cacheRows = [
    { ticket: '111', closeTime: '2026-11-30T14:00:00Z', profit: 10, symbol: 'EURUSD' },   // dup of DB #1
    { ticket: '555', closeTime: '2026-11-30T17:00:00Z', profit: 25.5, symbol: 'GBPUSD' }, // cache only
    { ticket: null, closeTime: '2026-11-30T18:00:00Z', profit: 0, symbol: 'GBPUSD' },     // $0 close → breakeven
  ];
  const merged = mergeUnifiedClosedTrades(dbRows, cacheRows);
  check('D1 merged set = 5 rows (PENDING out, ticket dup out)', merged.length === 5, `got ${merged.length}`);
  check('D2 DB row wins the ticket collision (one EURUSD +$10 row)',
    merged.filter((r) => r.ticket === '111').length === 1 && merged.find((r) => r.ticket === '111')!.pnl === 10);
  check('D3 closedAt-null DB row closes at createdAt', (() => {
    const r = merged.find((x) => x.symbol === 'USDJPY');
    return !!r && r.closeTimeMs === new Date('2026-11-30T15:00:00Z').getTime() && r.bucket === 'tradelocker';
  })());
  check('D4 cache-only row included, derived WIN, MT5 bucket', (() => {
    const r = merged.find((x) => x.ticket === '555');
    return !!r && r.outcome === 'WIN' && r.pnl === 25.5 && r.bucket === 'mt5' && r.result === 'WIN';
  })());
  check('D5 $0 cache close is BREAKEVEN', merged.some((r) => r.outcome === 'BREAKEVEN' && r.pnl === 0));
  check('D6 rows sorted newest first', merged.every((r, i) => i === 0 || merged[i - 1].closeTimeMs >= r.closeTimeMs));

  console.log('E. summarizer — one convention');
  const s1 = summarizeUnified(merged);
  check('E1 counts: 5 trades, 2W / 1L / 1 breakeven / 1 other', s1.trades === 5 && s1.wins === 2 && s1.losses === 1
    && s1.breakeven === 1 && s1.other === 1, JSON.stringify(s1));
  check('E2 flat is the residual (trades − wins − losses)', s1.flat === 2 && s1.wins + s1.losses + s1.flat === s1.trades);
  check('E3 realized P&L sums closed rows only', s1.pnl === 32.5, `got ${s1.pnl}`); // +10 −5 +2 +25.5 +0
  const trio = mergeUnifiedClosedTrades([
    { result: 'WIN', profitLoss: 30, closedAt: '2026-11-30T14:00:00Z', createdAt: '2026-11-30T14:00:00Z', source: 'mt5_ea', symbol: 'EURUSD' },
    { result: 'LOSS', profitLoss: -10, closedAt: '2026-11-30T15:00:00Z', createdAt: '2026-11-30T15:00:00Z', source: 'mt5_ea', symbol: 'EURUSD' },
    { result: 'BREAKEVEN', profitLoss: 0, closedAt: '2026-11-30T16:00:00Z', createdAt: '2026-11-30T16:00:00Z', source: 'mt5_ea', symbol: 'EURUSD' },
  ], []);
  check('E4 1W/1L/1 flat → win rate 50% (flats excluded)', summarizeUnified(trio).winRate === 50);
  check('E5 no decided trades → win rate 0', summarizeUnified([]).winRate === 0
    && summarizeUnified(mergeUnifiedClosedTrades([{ result: 'BREAKEVEN', profitLoss: 0, closedAt: '2026-11-30T16:00:00Z', createdAt: '2026-11-30T16:00:00Z', source: 'mt5_ea' }], [])).winRate === 0);
  check('E6 floating can never enter: an open (PENDING) row contributes nothing',
    summarizeUnified(mergeUnifiedClosedTrades([
      { result: 'WIN', profitLoss: 100, closedAt: '2026-11-30T14:00:00Z', createdAt: '2026-11-30T14:00:00Z', source: 'mt5_ea' },
      { result: 'PENDING', profitLoss: -7.82, closedAt: null, createdAt: '2026-11-30T15:00:00Z', source: 'mt5_ea' },
    ], [])).pnl === 100);

  console.log('F. end-to-end scenario — windows × scopes × summarizer');
  const scenario = mergeUnifiedClosedTrades([
    { result: 'WIN', profitLoss: 159.94, closedAt: '2026-11-30T13:05:00Z', createdAt: '2026-11-30T12:00:00Z', source: 'tradelocker_auto', symbol: 'USDJPY' }, // Nov 30 07:05 CT
    { result: 'LOSS', profitLoss: -20, closedAt: '2026-11-30T15:00:00Z', createdAt: '2026-11-30T14:00:00Z', source: 'mt5_ea', symbol: 'EURUSD' },              // Nov 30 09:00 CT
    { result: 'WIN', profitLoss: 61.60, closedAt: '2026-11-30T05:30:00Z', createdAt: '2026-11-30T04:00:00Z', source: 'mt5_ea', symbol: 'USDJPY' },              // Nov 29 23:30 CT
    { result: 'WIN', profitLoss: 47.29, closedAt: '2026-11-29T14:45:00Z', createdAt: '2026-11-29T13:00:00Z', source: 'dxtrade', symbol: 'USDJPY' },             // Nov 29 08:45 CT
  ], []);
  const todayWin = chicagoDayWindow(new Date('2026-11-30T18:00:00Z'));
  const todayRows = rowsInWindow(scenario, todayWin.start.getTime(), todayWin.end.getTime());
  check('F1 Chicago Nov 30 holds exactly the two Nov-30 CT closes', todayRows.length === 2, `got ${todayRows.length}`);
  check('F2 ALL today = +$139.94 realized', summarizeUnified(todayRows).pnl === 139.94);
  check('F3 MT5 bucket today = −$20 (no TL contamination)', summarizeUnified(todayRows.filter((r) => r.bucket === 'mt5')).pnl === -20);
  check('F4 TradeLocker bucket today = +$159.94 (auto rows counted)', summarizeUnified(todayRows.filter((r) => r.bucket === 'tradelocker')).pnl === 159.94);
  const yWin = chicagoDayWindow(new Date('2026-11-29T18:00:00Z'));
  const yRows = rowsInWindow(scenario, yWin.start.getTime(), yWin.end.getTime());
  check('F5 Chicago Nov 29 holds the 23:30 CT close + the dxtrade win', yRows.length === 2
    && summarizeUnified(yRows).pnl === 108.89, `got ${yRows.length} rows`);
  const wk = tradingWeekStartUTC(new Date('2026-11-30T18:00:00Z'));
  check('F6 week window holds the 3 closes since Sun 21:00 UTC (the Sun-morning CT close is the prior trading week)',
    rowsInWindow(scenario, wk.getTime()).length === 3, `got ${rowsInWindow(scenario, wk.getTime()).length}`);

  console.log('G. kill switch');
  check('G1 default (unset) → enabled', unifiedTradeStatsEnabled() === true);
  process.env.UNIFIED_TRADE_STATS = 'off';
  check('G2 UNIFIED_TRADE_STATS=off → disabled', unifiedTradeStatsEnabled() === false);
  process.env.UNIFIED_TRADE_STATS = 'on';
  check('G3 any other value → enabled', unifiedTradeStatsEnabled() === true);
  delete process.env.UNIFIED_TRADE_STATS;

  console.log('H. source pins — five endpoints on the shared helper, engine untouched');
  const routes = read('server/routes.ts');
  const regionOf = (marker: string) => {
    const i = routes.indexOf(marker);
    if (i < 0) return '';
    const rest = routes.slice(i + marker.length);
    const next = rest.search(/\n  app\.(get|post|put|patch|delete)\("/);
    return next < 0 ? rest : rest.slice(0, next);
  };
  check('H1 routes.ts imports the shared module', routes.includes("from './services/trade-stats'"));
  const tp = regionOf('app.get("/api/trade-performance"');
  check('H2 trade-performance: flag + loader + summarizer + Chicago window',
    tp.includes('unifiedTradeStatsEnabled()') && tp.includes('loadUnifiedClosedTrades')
    && tp.includes('summarizeUnified') && tp.includes('chicagoDayWindow'));
  check('H3 trade-performance: ledger preference is behind the flag (not deleted)',
    tp.includes('prop_firm_daily_pnl') && tp.includes('if (!unified)'));
  const ds = regionOf('app.get("/api/mt5/daily-summary"');
  check('H4 daily-summary: flag + loader + Chicago window + realized-only totals',
    ds.includes('unifiedTradeStatsEnabled()') && ds.includes('loadUnifiedClosedTrades')
    && ds.includes('chicagoDayWindow') && ds.includes('unified ? todayClosedProfit : todayClosedProfit + unrealizedPnL'));
  const pm = regionOf('app.get("/api/platform-monitors"');
  check('H5 platform-monitors: loader replaces the 500-row read behind the flag',
    pm.includes('loadUnifiedClosedTrades') && pm.includes('getAiTradeResults(userId, 500)'));
  check('H6 platform-monitors SCOPE FIX: buckets drive both sides',
    pm.includes("t.bucket === 'mt5'") && pm.includes("t.bucket === 'tradelocker'"));
  const tr = regionOf('app.get("/api/trade-review/today"');
  check('H7 trade-review: flag + loader + Chicago window',
    tr.includes('unifiedTradeStatsEnabled()') && tr.includes('loadUnifiedClosedTrades') && tr.includes('chicagoDayWindow'));
  const up = regionOf('app.post("/api/weekly-strategy/update-progress"');
  check('H8 update-progress: flag + loader + summarizer + Chicago window + realized-only today total',
    up.includes('unifiedTradeStatsEnabled()') && up.includes('loadUnifiedClosedTrades')
    && up.includes('summarizeUnified') && up.includes('chicagoDayWindow')
    && up.includes('todayTotalProfit = unified'));
  const engineStatus = regionOf('app.get("/api/vedd-live-engine/status"');
  check('H9 vedd-live-engine/status goalTracker NOT converted (engine-internal)',
    engineStatus.length > 0 && !engineStatus.includes('loadUnifiedClosedTrades'));
  check('H10 live-trading-engine.ts does not import trade-stats',
    !read('server/services/live-trading-engine.ts').includes('trade-stats'));
  check('H11 trade-stats module pins: Chicago tz + kill switch + week convention',
    read('server/services/trade-stats.ts').includes("America/Chicago")
    && read('server/services/trade-stats.ts').includes("UNIFIED_TRADE_STATS")
    && read('server/services/trade-stats.ts').includes('setUTCHours(21, 0, 0, 0)'));
  check('H12 service worker bumped to vedd-v306', read('client/public/sw.js').includes("CACHE_VERSION = 'vedd-v306'"));

  console.log(`\nunified-trade-stats: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
