import type { OHLCVBar, Timeframe } from './types';
import { yahooIndexSymbol } from './yahoo-index';

// ── Yahoo Finance bars for BACKTESTS ONLY (no key) ──────────────────────
// The spec-backtest route's primary source is Twelve Data; when that
// errors or returns <50 bars (e.g. the paid period ended 2026-12-23 and
// the retry charge failed), this is the fallback so the Strategy Studio
// still returns real replay results instead of an empty Results step.
//
// Deliberately separate from yahoo-index.ts: the live/index path refuses
// stale intraday bars (a live scan must never trade on old prices), but a
// historical replay does not need fresh bars — a weekend backtest on
// Friday's candles is exactly right. So there is NO freshness check here,
// and nothing in the live scan path imports this module.

/** Wizard timeframe → market-data timeframe. The wizard speaks
 *  M1/M5/M15/M30/H1/H4/D1; every provider speaks 1m/5m/15m/30m/1h/4h/1d.
 *  (The old map sent Twelve-style '15min' etc., which no provider map
 *  recognised, so M1–M30/D1 backtests silently replayed hourly bars
 *  mislabelled as the chosen timeframe.) */
export const BACKTEST_TIMEFRAME: Record<string, Timeframe> = {
  M1: '1m', M5: '5m', M15: '15m', M30: '30m', H1: '1h', H4: '4h', D1: '1d',
};

const CRYPTO_BASES = ['BTC', 'ETH', 'SOL', 'XRP', 'LTC', 'DOGE', 'ADA', 'DOT', 'AVAX', 'MATIC'];

/** Pure: the Yahoo chart symbol for a wizard symbol, or null when Yahoo
 *  has no honest equivalent (unknown names are refused, never guessed). */
export function yahooBacktestSymbol(symbol: string): string | null {
  const clean = String(symbol || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (!clean) return null;
  const index = yahooIndexSymbol(clean);
  if (index) return index;
  if (clean === 'XAUUSD' || clean === 'GOLD') return 'GC=F'; // gold futures
  if (clean === 'XAGUSD' || clean === 'SILVER') return 'SI=F'; // silver futures
  for (const base of CRYPTO_BASES) {
    if (clean === `${base}USD` || clean === `${base}USDT`) return `${base}-USD`;
  }
  if (/^[A-Z]{6}$/.test(clean)) return `${clean}=X`; // forex pair, e.g. EURUSD=X
  return null;
}

/** Pure: Yahoo interval + range that can actually serve `timeframe`.
 *  Yahoo caps intraday history (1m ≈ 7d, 5m/15m/30m ≈ 60d, 60m ≈ 730d);
 *  asking for more just returns what exists. 4h is aggregated from 60m. */
export function yahooBacktestIntervalRange(timeframe: Timeframe): { interval: string; range: string } {
  switch (timeframe) {
    case '1m': return { interval: '1m', range: '7d' };
    case '5m': return { interval: '5m', range: '60d' };
    case '15m': return { interval: '15m', range: '60d' };
    case '30m': return { interval: '30m', range: '60d' };
    case '1h': return { interval: '60m', range: '730d' };
    case '4h': return { interval: '60m', range: '730d' };
    case '1w': return { interval: '1wk', range: '10y' };
    default: return { interval: '1d', range: '10y' };
  }
}

/** Pure: parse a Yahoo chart payload into oldest-first bars. Null-gap
 *  rows (closed sessions / thin liquidity) are skipped, duplicates
 *  collapsed, 4h aggregated from the 60m bars Yahoo actually serves.
 *  No freshness gate — see the header. */
export function parseYahooBacktestBars(payload: any, timeframe: Timeframe, limit?: number): OHLCVBar[] {
  const res = payload?.chart?.result?.[0];
  const q = res?.indicators?.quote?.[0];
  if (!Array.isArray(res?.timestamp) || !q) return [];
  const byTs = new Map<number, OHLCVBar>();
  res.timestamp.forEach((t: number, i: number) => {
    const open = q.open?.[i], high = q.high?.[i], low = q.low?.[i], close = q.close?.[i];
    if (![t, open, high, low, close].every((x) => Number.isFinite(x))) return;
    const timestamp = t * 1000;
    byTs.set(timestamp, {
      timestamp, open, high, low, close,
      volume: Number.isFinite(q.volume?.[i]) ? q.volume[i] : 0,
    });
  });
  let bars = Array.from(byTs.values()).sort((a, b) => a.timestamp - b.timestamp);
  if (timeframe === '4h') {
    const buckets = new Map<number, OHLCVBar>();
    for (const b of bars) {
      const k = Math.floor(b.timestamp / 14_400_000) * 14_400_000;
      const x = buckets.get(k);
      if (!x) buckets.set(k, { ...b, timestamp: k });
      else {
        x.high = Math.max(x.high, b.high);
        x.low = Math.min(x.low, b.low);
        x.close = b.close;
        x.volume += b.volume;
      }
    }
    bars = Array.from(buckets.values()).sort((a, b) => a.timestamp - b.timestamp);
  }
  const lim = limit && limit > 0 ? limit : bars.length;
  return bars.slice(-lim);
}

/** Fetch backtest bars from Yahoo. Returns [] on any failure — the
 *  caller keeps its refuse-under-50-bars rule, so no numbers are ever
 *  invented to fill a gap. */
export async function fetchYahooBacktestBars(req: {
  symbol: string;
  timeframe: Timeframe;
  limit?: number;
}): Promise<OHLCVBar[]> {
  const yahooSymbol = yahooBacktestSymbol(req.symbol);
  if (!yahooSymbol) return [];
  const { interval, range } = yahooBacktestIntervalRange(req.timeframe);
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(yahooSymbol)}?interval=${interval}&range=${range}`;
  try {
    const r = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      signal: AbortSignal.timeout(15_000),
    });
    if (!r.ok) return [];
    return parseYahooBacktestBars(await r.json(), req.timeframe, req.limit);
  } catch {
    return [];
  }
}
