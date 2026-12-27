/**
 * Backtest Yahoo fallback — verification.
 *
 * Run:  node --import tsx/esm scripts/check-backtest-yahoo-fallback.ts
 *
 *   A. Timeframe map: wizard M1–D1 → provider 1m–1d (the old '15min'
 *      map matched nothing and silently replayed hourly bars).
 *   B. Symbol map: forex =X, gold GC=F, silver SI=F, crypto -USD,
 *      indices via the cash-index map; unknown names refused (null).
 *   C. Parser: null gaps skipped, duplicates collapsed, oldest-first,
 *      limit honoured, 4h aggregated from 60m, and OLD bars accepted
 *      (backtest path has no freshness gate — weekend replay is right).
 *   D. Route wiring (source pins): Yahoo only after Twelve Data fails
 *      or returns <50 bars, provider labelled 'yahoo', MT5 cache still
 *      last, refuse-under-50 rule intact.
 *   E. Live path untouched: yahoo-index freshness refusal still present
 *      and nothing live imports the backtest module.
 */
import { readFileSync, readdirSync } from 'node:fs';
import {
  BACKTEST_TIMEFRAME, yahooBacktestSymbol,
  yahooBacktestIntervalRange, parseYahooBacktestBars,
} from '../server/market-data/yahoo-backtest';

let pass = 0, fail = 0;
function check(name: string, cond: boolean, extra?: string) {
  if (cond) { pass++; console.log(`PASS  ${name}`); }
  else { fail++; console.log(`FAIL  ${name}${extra ? ` — ${extra}` : ''}`); }
}
const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// ── A. Timeframe map ───────────────────────────────────────────────────
check('A1 wizard timeframes map to provider timeframes',
  BACKTEST_TIMEFRAME.M1 === '1m' && BACKTEST_TIMEFRAME.M5 === '5m'
  && BACKTEST_TIMEFRAME.M15 === '15m' && BACKTEST_TIMEFRAME.M30 === '30m'
  && BACKTEST_TIMEFRAME.H1 === '1h' && BACKTEST_TIMEFRAME.H4 === '4h'
  && BACKTEST_TIMEFRAME.D1 === '1d');
check('A2 no Twelve-style timeframe strings survive',
  !Object.values(BACKTEST_TIMEFRAME).some((v) => /min|day/.test(v)));

// ── B. Symbol map ──────────────────────────────────────────────────────
check('B1 forex pair → =X', yahooBacktestSymbol('EURUSD') === 'EURUSD=X'
  && yahooBacktestSymbol('gbpjpy') === 'GBPJPY=X');
check('B2 gold/silver → futures', yahooBacktestSymbol('XAUUSD') === 'GC=F'
  && yahooBacktestSymbol('XAGUSD') === 'SI=F');
check('B3 crypto → -USD', yahooBacktestSymbol('BTCUSD') === 'BTC-USD'
  && yahooBacktestSymbol('ETHUSDT') === 'ETH-USD'
  && yahooBacktestSymbol('SOLUSD') === 'SOL-USD');
check('B4 index → cash index', yahooBacktestSymbol('US30') === '^DJI'
  && yahooBacktestSymbol('NAS100') === '^NDX');
check('B5 unknown symbol refused, never guessed',
  yahooBacktestSymbol('') === null && yahooBacktestSymbol('FOO') === null
  && yahooBacktestSymbol('AAPL') === null);

// ── C. Parser ──────────────────────────────────────────────────────────
const HOUR = 3_600_000;
const oldBase = Date.UTC(2020, 0, 6, 0, 0, 0); // years old on purpose
function payload(n: number, stepMs: number, gaps: number[] = []) {
  const timestamp: number[] = [], open: any[] = [], high: any[] = [], low: any[] = [], close: any[] = [], volume: any[] = [];
  for (let i = 0; i < n; i++) {
    timestamp.push((oldBase + i * stepMs) / 1000);
    const gap = gaps.includes(i);
    open.push(gap ? null : 100 + i); high.push(gap ? null : 101 + i);
    low.push(gap ? null : 99 + i); close.push(gap ? null : 100.5 + i);
    volume.push(10 + i);
  }
  return { chart: { result: [{ timestamp, indicators: { quote: [{ open, high, low, close, volume }] } }] } };
}
{
  const bars = parseYahooBacktestBars(payload(60, HOUR, [3, 7]), '1h');
  check('C1 null-gap rows skipped', bars.length === 58, `${bars.length}`);
  check('C2 oldest-first, ms timestamps',
    bars[0].timestamp === oldBase && bars[bars.length - 1].timestamp === oldBase + 59 * HOUR);
  check('C3 years-old bars accepted (no freshness gate in backtest path)',
    bars.length > 0 && Date.now() - bars[bars.length - 1].timestamp > 365 * 86_400_000);
  const limited = parseYahooBacktestBars(payload(60, HOUR), '1h', 50);
  check('C4 limit keeps the most recent bars',
    limited.length === 50 && limited[0].timestamp === oldBase + 10 * HOUR);
  const dup = payload(3, HOUR);
  dup.chart.result[0].timestamp.push(dup.chart.result[0].timestamp[2]);
  const q = dup.chart.result[0].indicators.quote[0];
  q.open.push(1); q.high.push(2); q.low.push(0.5); q.close.push(1.5); q.volume.push(5);
  check('C5 duplicate timestamps collapsed', parseYahooBacktestBars(dup, '1h').length === 3);
  check('C6 empty/garbage payload → no bars, no invention',
    parseYahooBacktestBars(null, '1h').length === 0
    && parseYahooBacktestBars({ chart: { result: [] } }, '15m').length === 0);
  const h4 = parseYahooBacktestBars(payload(12, HOUR), '4h');
  check('C7 4h aggregated from 60m bars', h4.length === 3
    && h4[0].open === 100 && h4[0].close === 103.5
    && h4[0].high === 104 && h4[0].low === 99 && h4[0].volume === 46,
    JSON.stringify(h4[0]));
  check('C8 interval/range per timeframe',
    yahooBacktestIntervalRange('15m').interval === '15m'
    && yahooBacktestIntervalRange('4h').interval === '60m'
    && yahooBacktestIntervalRange('1d').interval === '1d');
}

// ── D. Route wiring ────────────────────────────────────────────────────
{
  const routes = src('server/routes.ts');
  const start = routes.indexOf('"/api/strategy-wizard/spec-backtest"');
  const route = routes.slice(start, routes.indexOf('"/api/strategy-studio/copilot"', start));
  check('D1 route uses the fixed timeframe map',
    route.includes('BACKTEST_TIMEFRAME[spec.timeframe]') && !route.includes("'15min'"));
  check('D2 Yahoo runs only when bars < 50 after Twelve Data',
    route.indexOf('fetchMarketData') > -1
    && route.indexOf('fetchMarketData') < route.indexOf('fetchYahooBacktestBars({')
    && /if \(bars\.length < 50\) \{\s*\/\/ Yahoo fallback/.test(route));
  check('D3 provider labelled yahoo', route.includes("provider = 'yahoo'"));
  check('D4 MT5 cache still after Yahoo, refuse-under-50 intact',
    route.indexOf('fetchYahooBacktestBars({') < route.indexOf('mt5ChartDataCache')
    && route.includes('need 50+'));
}

// ── E. Live path untouched ─────────────────────────────────────────────
{
  const idx = src('server/market-data/yahoo-index.ts');
  check('E1 live index freshness refusal still present',
    idx.includes('if (ageMs > maxAge) return null;'));
  const importers: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true })) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.ts') && src(p).includes('yahoo-backtest')) importers.push(p);
    }
  };
  walk('server');
  check('E2 only the backtest route imports the backtest module',
    importers.length === 1
    && importers.includes('server/routes.ts'),
    importers.join(', '));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
