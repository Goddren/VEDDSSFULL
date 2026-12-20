// ─── VEDD Crypto.com Perpetuals Scanner Service ───────────────────────────────
// Real autonomous AI-driven trading for Crypto.com perpetual futures.
// Previously "Auto-execute" on cryptocomConnections was a dead toggle read by
// nothing — this is the actual scanner/strategy engine behind it, following
// the same architecture as futures-scanner.ts (perpetuals are structurally
// closest to futures: quantity, long/short, leverage), including full FX SS
// AI Engine parity (Kelly sizing, Brain Learning Mode, Drawdown Shield,
// consistency rule, R-multiple trailing stops, Dual-Vote Consensus).

import { storage } from '../storage';
import { loopTick } from '../crash-heartbeat';
import { computeConsistency, consistencyDaysFromHistory, consistencyHaltVerdict } from './consistency-math';
import { CryptoComService, decryptApiSecret } from '../cryptocom';
import { computeAllAdvancedIndicators, type CandleData } from '../indicators';
import type { CryptocomEngineConfig, CryptocomConnection } from '../../shared/schema';
import { getOrRefreshCryptoBrain, cryptoBrainSizeMultiplier, cryptoBrainGate, cryptoBrainReady, recordCryptoBrainOutcome } from './crypto-brain';
import { recordRealizedPnl } from './prop-firm-consistency';
import { weekendBoostActive, boostedMinConfidence, weekendBoostSizeMultiplier } from './weekend-boost';
import { PROCESS_BOOT_ID } from './process-fingerprint';
import { cryptoTrailGuardFor, stampCryptoTradeTrailGuard, type CryptoTrailProfile } from './trail-guards';
import { trailBrainConsult, trailBrainDecide, stampTrailBrainTrade, logTrailBrainDecision } from './trail-brain';
import { cefiEntryBuy, cefiExitSell, baseCoin, type CefiVenue } from './cefi-executor';
import { consensusThrowAllowsTrade, promotionErrorSkipsEntry, evaluateCostFloor, realizedPnlAfterGas, partialCloseSplit, mergePeakEquity } from './crypto-fix-pack';
import { aiBudgetDegradeEnabled, isBudgetRefusalError, cryptoBudgetDegradedAllowed, cryptoBudgetDegradedText } from './ai-budget-degrade';
import { defiEntryTruthOn, defiUniverseOpts, effectivePaperCap } from './defi-entry-truth';
// NOTE: defi-executor is imported LAZILY (dynamic import at the two call sites
// below) — it pulls in defi-swap → ethers, a heavy stack. Keeping it out of the
// module's static graph means the crypto scanner boots without loading ethers,
// so ENABLE_CRYPTO_ENGINE=true is memory-safe for CeFi/perps users. ethers only
// loads if a DeFi trade actually fires.

const MIN_SCAN_INTERVAL_MS = 60000; // trimmed footprint: min 60s between per-user scans (was 30s)
const lastScanAt = new Map<number, number>();
// Cap how many symbols are processed per scan cycle to bound per-cycle memory/CPU
// (candle fetch + full indicator suite per symbol). Large watchlists are covered
// by ROTATING through them across cycles instead of scanning all at once.
// Widened 5 → 10 (2026-11-15, Chris's ask for continuous hot-market coverage):
// at the default 2-minute per-user scan interval a ~40-token DeFi universe
// took ~16 min per full rotation, so a token that started moving could wait
// that long for its next evaluation; 10/cycle halves the rotation to ~8 min.
// The scanner runs in its own isolated worker process now (render.yaml), so
// the footprint that forced 12 → 5 on the web service no longer threatens
// FX/TradeLocker, and GeckoTerminal candle reads are TTL-cached (10 min with
// a CoinGecko key), so the faster rotation mostly re-reads cache instead of
// doubling API spend. Env-tunable: CRYPTO_MAX_SYMBOLS_PER_CYCLE (1–25).
export function maxSymbolsPerCycle(): number {
  const n = Number(process.env.CRYPTO_MAX_SYMBOLS_PER_CYCLE);
  return Number.isFinite(n) && n >= 1 ? Math.min(25, Math.floor(n)) : 10;
}
const scanCursor = new Map<number, number>();

type Decision = 'watching' | 'signal' | 'skipped' | 'error';
interface StrategyResult {
  decision: Decision;
  reasoning: string;
  score: number | null;
  price: number | null;
  dailyChangePercent: number | null;
  strategy: string;
  direction?: 'BUY' | 'SELL';
}

// ── Venue-aware market data ─────────────────────────────────────────────────
// Every strategy used to call CryptoComService.getCandles directly, which meant
// a DeFi bot could only ever see coins an EXCHANGE happened to list. The engine's
// money never touches that exchange. When the venue is DeFi the universe and the
// candles both come from the chain instead, via defi-market-data.
//
// Registered per cycle by refreshDefiUniverse(). Keyed by the symbol the rest of
// the engine passes around, so strategy code is unchanged.
const defiUniverse = new Map<string, { chain: string; address: string; poolAddress: string; priceUsd: number; liquidityUsd: number; volume24Usd?: number; flow?: import('./defi-market-data').PoolFlow; newToken?: boolean }>();

// Compound key: CHAIN + symbol. A single process serves every user, and this
// map is rebuilt per user per cycle from whatever chain their config points
// at — with a bare-symbol key, two different chains (or two users on
// different chains) discovering the same ticker overwrite each other's
// contract address. Since ERC-20 addresses are not globally unique across
// chains, the next signal for that symbol could resolve to and swap real
// money into a completely unrelated contract that happens to exist at that
// address on the OTHER chain. Currently dormant (one active DeFi user, one
// chain) but a real defect the moment either changes.
function universeKey(chain: string, symbol: string): string {
  return `${chain.toLowerCase()}::${symbol.toUpperCase()}`;
}

export function getDefiUniverseEntry(symbol: string, chain: string) { return defiUniverse.get(universeKey(chain, symbol)); }
/** The chain's most liquid discovered tokens (for the crypto ORB paper shadow). */
function topDefiUniverse(chain: string, n: number): Array<{ symbol: string; poolAddress: string; address: string; liquidityUsd: number }> {
  const pre = `${chain.toLowerCase()}::`;
  return Array.from(defiUniverse.entries())
    .filter(([k]) => k.startsWith(pre))
    .sort((a, b) => (b[1].liquidityUsd || 0) - (a[1].liquidityUsd || 0))
    .slice(0, n)
    .map(([k, v]) => ({ symbol: k.slice(pre.length), poolAddress: v.poolAddress, address: v.address, liquidityUsd: v.liquidityUsd || 0 }));
}

/** Candles for a symbol from whichever venue owns it, on THIS chain. */
async function fetchBars(symbol: string, timeframe: string, count: number, chain: string): Promise<{ t: number; o: number; h: number; l: number; c: number; v: number }[]> {
  // Kalshi stock perps ('KALSHI:KXAAPLPERP'): bars come from the public
  // Kalshi margin API (kalshi-perps.ts) — the seam the Kalshi stock-perp
  // SHADOW lane (kalshi-stock-shadow.ts) uses to run these same runners on
  // a stock-perp price series. Public data only; no trading path.
  if (symbol.toUpperCase().startsWith('KALSHI:')) {
    const { getPerpBars } = await import('./kalshi-perps');
    return getPerpBars(symbol.slice(7), timeframe, count);
  }
  // Hyperliquid perps ('HL:BTC'): signals come from Hyperliquid's own mainnet
  // book, the market the position actually trades against.
  if (symbol.toUpperCase().startsWith('HL:')) {
    const { getCandles } = await import('./hyperliquid');
    return getCandles(symbol.slice(3), timeframe, count, false);
  }
  const entry = defiUniverse.get(universeKey(chain, symbol));
  if (entry) {
    const { getDefiCandles } = await import('./defi-market-data');
    return getDefiCandles(entry.chain, entry.poolAddress, timeframe, count);
  }
  return CryptoComService.getCandles(symbol, timeframe, count);
}

/**
 * Rebuild the DeFi universe for a user. Returns the symbols to scan.
 * Throws on a discovery failure so the caller can skip the cycle rather than
 * silently scan nothing — "the API is down" is not "there is nothing to trade".
 */
async function refreshDefiUniverse(chain: string): Promise<string[]> {
  const { discoverDefiTokens } = await import('./defi-market-data');
  const { isTokenizedAsset: _isTokenizedAsset } = await import('./crypto-paper');
  // Stablecoins never trend — scanning them wastes candle/AI budget and can
  // only produce noise trades. Drop known stables and anything USD-named
  // that trades within 1.5% of $1.
  const STABLE = /^(USDT|USDC|USDBC|USDC\.E|DAI|USDE|SUSDE|FDUSD|TUSD|USDS|PYUSD|EURC|EURS|LUSD|CRVUSD|GHO|USD\+|USDZ|FRAX|MIM|USDP|BUSD|USD0|USDX|DOLA|AXLUSDC|USDM|USDB)$/i;
  const tokens = (await discoverDefiTokens(chain, defiUniverseOpts())).filter((t: any) => {
    const sym = String(t.symbol || '').toUpperCase();
    if (STABLE.test(sym)) return false;
    // Staked / wrapped / yield-bearing dollars (sUSDX, sUSDe, wUSDM, stUSD…)
    // drift a few % above $1 and never trend — SUSDX produced 45 candle errors
    // in a day (2026-10-19).
    if (/^(S|W|ST|A|C|Y)?USD[A-Z0-9.+]*$/i.test(sym)) return false;
    const px = Number(t.priceUsd);
    if (/USD|EUR/.test(sym) && px > 0 && Math.abs(px - 1) < 0.015) return false;
    // Tokenized stocks / RWAs (2026-11-07, CRYPTO_EXCLUDE_RWA=off disables).
    if (_isTokenizedAsset(sym)) return false;
    return true;
  });
  for (const t of tokens) {
    defiUniverse.set(universeKey(chain, t.symbol), {
      chain, address: t.address, poolAddress: t.poolAddress,
      priceUsd: t.priceUsd, liquidityUsd: t.liquidityUsd, volume24Usd: t.volume24Usd, flow: t.flow,
    });
  }
  return tokens.map((t) => t.symbol.toUpperCase());
}

function convertToCandles(bars: { t: number; o: number; h: number; l: number; c: number; v: number }[]): CandleData[] {
  return bars.map(b => ({ t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v }));
}

// ── Multi-timeframe + trend-profile helpers (ported from the FX engine) ─────
type RawBar = { t: number; o: number; h: number; l: number; c: number; v: number };
function emaOf(xs: number[], n: number): number { if (xs.length < n) return NaN; const k = 2 / (n + 1); let e = xs.slice(0, n).reduce((a, c) => a + c, 0) / n; for (const x of xs.slice(n)) e = x * k + e * (1 - k); return e; }
/** EMA20/EMA50 + last close: BULLISH / BEARISH / NEUTRAL (null = no data). */
/** Candles for an open trade: its pinned pool first (the exit pass runs before discovery). */
async function barsFor(symbol: string, tf: string, n: number, chain: string, pool?: string | null): Promise<RawBar[]> {
  if (pool) {
    try {
      const { getDefiCandles } = await import('./defi-market-data');
      const b = await getDefiCandles(chain, pool, tf, n);
      if (b?.length) return b as any;
    } catch { /* fall back */ }
  }
  return fetchBars(symbol, tf, n, chain);
}
async function tfTrend(symbol: string, tf: '1h' | '4h', chain: string, pool?: string | null): Promise<'BULLISH' | 'BEARISH' | 'NEUTRAL' | null> {
  try {
    const bars = (await barsFor(symbol, tf, 80, chain, pool)).slice(0, -1);
    if (bars.length < 55) return null;
    const c = bars.map((b) => b.c);
    const e20 = emaOf(c, 20), e50 = emaOf(c, 50), last = c[c.length - 1];
    if (!(e20 > 0) || !(e50 > 0)) return null;
    return e20 > e50 && last > e20 ? 'BULLISH' : e20 < e50 && last < e20 ? 'BEARISH' : 'NEUTRAL';
  } catch { return null; }
}
async function h1Atr(symbol: string, chain: string, pool?: string | null): Promise<{ atr: number; bars: RawBar[] } | null> {
  try {
    const bars = (await barsFor(symbol, '1h', 40, chain, pool)).slice(0, -1);
    if (bars.length < 16) return null;
    const trs = bars.slice(1).map((b, i) => Math.max(b.h - b.l, Math.abs(b.h - bars[i].c), Math.abs(b.l - bars[i].c)));
    return { atr: trs.slice(-14).reduce((a, c) => a + c, 0) / 14, bars };
  } catch { return null; }
}
const CRYPTO_SL_ATR_MULT = Number(process.env.CRYPTO_SL_ATR_MULT ?? 1.5);
const CRYPTO_MIN_RR = Number(process.env.CRYPTO_MIN_RR ?? 2);
// Last DeFi universe + chain per user, for the Model 1 / Model 2 pass.
const _modelUniverse = new Map<number, { symbols: string[]; chain: string }>();
// Gas budget per user from this cycle's exit pass (defi-gas.ts).
const _gasStatus = new Map<number, { entriesAllowed: boolean; reason: string; at: number }>();
const ROTATE_AFTER_H = () => Number(process.env.CRYPTO_ROTATE_AFTER_HOURS ?? 24);
const ROTATE_FLAT_PCT = () => Number(process.env.CRYPTO_ROTATE_FLAT_PCT ?? 2);
const ROTATE_MIN_SCORE = () => Number(process.env.CRYPTO_ROTATE_MIN_SCORE ?? 75);

// ── Strategy: trend/momentum confluence — same read as the FX/futures rule-
// based engines (ADX trend strength, RSI zone, MACD histogram direction). ───
async function runTrendFollowing(symbol: string, cfg: CryptocomEngineConfig): Promise<StrategyResult> {
  const bars = await fetchBars(symbol, '5m', 100, (cfg as any).defiChain || 'base');
  if (bars.length < 30) {
    return { decision: 'error', reasoning: `${symbol}: not enough candle history returned.`, score: null, price: null, dailyChangePercent: null, strategy: 'trend_following' };
  }
  const candles = convertToCandles(bars);
  const indicators = computeAllAdvancedIndicators(candles, 0, symbol, 'M5');
  const price = candles[candles.length - 1].c;
  const dailyChangePercent = ((price - candles[0].c) / candles[0].c) * 100;

  const adx = (indicators.adx as any)?.adx || 0;
  const plusDI = (indicators.adx as any)?.plusDI || 0;
  const minusDI = (indicators.adx as any)?.minusDI || 0;
  const rsi = indicators.rsi?.value || 50;
  const macdHist = indicators.macd?.histogram || 0;

  let direction: 'BUY' | 'SELL' | null = null;
  let score = 0;
  const confluences: string[] = [];
  if (adx > 25 && plusDI > minusDI && rsi < 68 && macdHist > 0) {
    direction = 'BUY'; score = 60 + Math.min(20, adx - 25); confluences.push(`ADX ${adx.toFixed(1)} trend`, 'DI+ dominant', 'MACD bullish');
  } else if (adx > 25 && minusDI > plusDI && rsi > 32 && macdHist < 0) {
    direction = 'SELL'; score = 60 + Math.min(20, adx - 25); confluences.push(`ADX ${adx.toFixed(1)} trend`, 'DI- dominant', 'MACD bearish');
  }

  if (!direction) {
    return { decision: 'watching', reasoning: `${symbol}: no clear trend confluence (ADX ${adx.toFixed(1)}, RSI ${rsi.toFixed(1)}).`, score: Math.round(score), price, dailyChangePercent, strategy: 'trend_following' };
  }
  const directionAllowed = cfg.directionFilter === 'both' ||
    (cfg.directionFilter === 'long_only' && direction === 'BUY') ||
    (cfg.directionFilter === 'short_only' && direction === 'SELL');
  if (!directionAllowed) {
    return { decision: 'skipped', reasoning: `${symbol}: ${direction} confluence found, but direction filter is "${cfg.directionFilter}".`, score: Math.round(score), price, dailyChangePercent, strategy: 'trend_following' };
  }
  if (score < cfg.minConfidence) {
    return { decision: 'watching', reasoning: `${symbol}: ${direction} confluence (${confluences.join(', ')}) but score ${Math.round(score)}/100 below ${cfg.minConfidence} threshold.`, score: Math.round(score), price, dailyChangePercent, strategy: 'trend_following' };
  }
  return {
    decision: 'signal', score: Math.round(score), price, dailyChangePercent, strategy: 'trend_following', direction,
    reasoning: `${symbol}: ${direction} trend confluence — ${confluences.join(', ')}. Score ${Math.round(score)}/100.`,
  };
}

async function runMomentum(symbol: string, cfg: CryptocomEngineConfig): Promise<StrategyResult> {
  const bars = await fetchBars(symbol, '15m', 30, (cfg as any).defiChain || 'base');
  if (bars.length < 10) {
    return { decision: 'error', reasoning: `${symbol}: not enough candle history.`, score: null, price: null, dailyChangePercent: null, strategy: 'momentum' };
  }
  const price = bars[bars.length - 1].c;
  const dailyChangePercent = ((price - bars[0].c) / bars[0].c) * 100;
  const direction: 'BUY' | 'SELL' = dailyChangePercent >= 0 ? 'BUY' : 'SELL';
  const score = Math.round(Math.min(100, 50 + Math.min(Math.abs(dailyChangePercent) / 3, 1) * 50));
  const directionAllowed = cfg.directionFilter === 'both' ||
    (cfg.directionFilter === 'long_only' && direction === 'BUY') ||
    (cfg.directionFilter === 'short_only' && direction === 'SELL');
  if (!directionAllowed) {
    return { decision: 'skipped', reasoning: `${symbol}: moved ${direction === 'BUY' ? 'up' : 'down'} ${Math.abs(dailyChangePercent).toFixed(2)}%, but direction filter is "${cfg.directionFilter}".`, score, price, dailyChangePercent, strategy: 'momentum' };
  }
  if (score < cfg.minConfidence) {
    return { decision: 'watching', reasoning: `${symbol}: momentum score ${score}/100 below ${cfg.minConfidence} threshold.`, score, price, dailyChangePercent, strategy: 'momentum' };
  }
  return { decision: 'signal', score, price, dailyChangePercent, strategy: 'momentum', direction, reasoning: `${symbol}: momentum ${direction} — moved ${Math.abs(dailyChangePercent).toFixed(2)}% this window. Score ${score}/100.` };
}

// ── Strategy: Order Flow (CVD proxy + VWAP) — institutional-pressure read on
// the 5-min candles, same shape as the options-engine order_flow strategy. ────
async function runOrderFlow(symbol: string, cfg: CryptocomEngineConfig): Promise<StrategyResult> {
  const bars = await fetchBars(symbol, '5m', 60, (cfg as any).defiChain || 'base');
  if (bars.length < 20) return { decision: 'error', reasoning: `${symbol}: not enough candles for order flow.`, score: null, price: null, dailyChangePercent: null, strategy: 'order_flow' };
  const c = convertToCandles(bars);
  const price = c[c.length - 1].c;
  const dailyChangePercent = ((price - c[0].c) / c[0].c) * 100;
  const win = c.slice(-30);
  // VWAP over the window
  let pv = 0, vv = 0; for (const b of win) { const tp = (b.h + b.l + b.c) / 3; pv += tp * (b.v ?? 0); vv += (b.v ?? 0); }
  const vwap = vv > 0 ? pv / vv : price;
  // CVD proxy: signed volume by candle direction; compare recent half vs prior half
  const delta = win.map(b => (b.c >= b.o ? 1 : -1) * (b.v ?? 0));
  const mid = Math.floor(delta.length / 2);
  const cvdFirst = delta.slice(0, mid).reduce((s, d) => s + d, 0);
  const cvdSecond = delta.slice(mid).reduce((s, d) => s + d, 0);
  const cvdShiftPct = vv > 0 ? ((cvdSecond - cvdFirst) / vv) * 100 : 0;
  const rangePct = ((Math.max(...win.map(b => b.h)) - Math.min(...win.map(b => b.l))) / price) * 100;
  const last = win[win.length - 1];
  let direction: 'BUY' | 'SELL' | null = null;
  if (rangePct >= 0.8 && price > vwap && cvdShiftPct > 0 && last.c >= last.o) direction = 'BUY';
  else if (rangePct >= 0.8 && price < vwap && cvdShiftPct < 0 && last.c <= last.o) direction = 'SELL';
  if (!direction) return { decision: 'watching', reasoning: `${symbol}: order flow balanced (range ${rangePct.toFixed(2)}%, CVD shift ${cvdShiftPct.toFixed(1)}%, price ${price > vwap ? 'above' : 'below'} VWAP).`, score: 45, price, dailyChangePercent, strategy: 'order_flow' };
  const score = Math.round(Math.min(92, 60 + Math.min(20, Math.abs(cvdShiftPct)) + Math.min(12, rangePct)));
  const directionAllowed = cfg.directionFilter === 'both' || (cfg.directionFilter === 'long_only' && direction === 'BUY') || (cfg.directionFilter === 'short_only' && direction === 'SELL');
  if (!directionAllowed) return { decision: 'skipped', reasoning: `${symbol}: ${direction} order-flow read, but direction filter is "${cfg.directionFilter}".`, score, price, dailyChangePercent, strategy: 'order_flow' };
  if (score < cfg.minConfidence) return { decision: 'watching', reasoning: `${symbol}: ${direction} order flow (CVD ${cvdShiftPct.toFixed(1)}%) but score ${score}/100 below ${cfg.minConfidence}.`, score, price, dailyChangePercent, strategy: 'order_flow' };
  return { decision: 'signal', score, price, dailyChangePercent, strategy: 'order_flow', direction, reasoning: `${symbol}: ${direction} order flow — CVD shift ${cvdShiftPct.toFixed(1)}%, price ${direction === 'BUY' ? 'above' : 'below'} VWAP $${vwap.toFixed(2)}, ${rangePct.toFixed(2)}% range. Score ${score}/100.` };
}

// ── Strategy: Volume Profile (POC / Value Area breakout) ─────────────────────
async function runVolumeProfile(symbol: string, cfg: CryptocomEngineConfig): Promise<StrategyResult> {
  const bars = await fetchBars(symbol, '15m', 96, (cfg as any).defiChain || 'base');
  if (bars.length < 40) return { decision: 'error', reasoning: `${symbol}: not enough candles for volume profile.`, score: null, price: null, dailyChangePercent: null, strategy: 'volume_profile' };
  const c = convertToCandles(bars);
  const price = c[c.length - 1].c;
  const dailyChangePercent = ((price - c[0].c) / c[0].c) * 100;
  const hi = Math.max(...c.map(b => b.h)), lo = Math.min(...c.map(b => b.l));
  const bins = 24, binSize = (hi - lo) / bins || 1;
  const vol = new Array(bins).fill(0);
  for (const b of c) { const tp = (b.h + b.l + b.c) / 3; let i = Math.floor((tp - lo) / binSize); i = Math.max(0, Math.min(bins - 1, i)); vol[i] += (b.v ?? 0); }
  const total = vol.reduce((a, b) => a + b, 0) || 1;
  let poc = 0; for (let i = 1; i < bins; i++) if (vol[i] > vol[poc]) poc = i;
  let inc = vol[poc], loI = poc, hiI = poc;
  while (inc < total * 0.7 && (loI > 0 || hiI < bins - 1)) { const d = loI > 0 ? vol[loI - 1] : -1; const u = hiI < bins - 1 ? vol[hiI + 1] : -1; if (u >= d) { hiI++; inc += vol[hiI]; } else { loI--; inc += vol[loI]; } }
  const VAL = lo + loI * binSize, VAH = lo + (hiI + 1) * binSize;
  const avgVol = total / c.length, recentVol = c.slice(-3).reduce((s, b) => s + (b.v ?? 0), 0) / 3;
  const volConfirm = recentVol > avgVol;
  let direction: 'BUY' | 'SELL' | null = null;
  if (price > VAH && volConfirm) direction = 'BUY'; else if (price < VAL && volConfirm) direction = 'SELL';
  if (!direction) return { decision: 'watching', reasoning: `${symbol}: inside/at value area $${VAL.toFixed(2)}–$${VAH.toFixed(2)} or volume not confirming — no VP edge.`, score: 46, price, dailyChangePercent, strategy: 'volume_profile' };
  const dist = direction === 'BUY' ? (price - VAH) / binSize : (VAL - price) / binSize;
  const score = Math.round(Math.max(55, Math.min(90, 60 + dist * 8)));
  const directionAllowed = cfg.directionFilter === 'both' || (cfg.directionFilter === 'long_only' && direction === 'BUY') || (cfg.directionFilter === 'short_only' && direction === 'SELL');
  if (!directionAllowed) return { decision: 'skipped', reasoning: `${symbol}: ${direction} VP breakout, but direction filter is "${cfg.directionFilter}".`, score, price, dailyChangePercent, strategy: 'volume_profile' };
  if (score < cfg.minConfidence) return { decision: 'watching', reasoning: `${symbol}: ${direction} VP breakout but score ${score}/100 below ${cfg.minConfidence}.`, score, price, dailyChangePercent, strategy: 'volume_profile' };
  return { decision: 'signal', score, price, dailyChangePercent, strategy: 'volume_profile', direction, reasoning: `${symbol}: ${direction} value-area ${direction === 'BUY' ? 'breakout above ' + VAH.toFixed(2) : 'breakdown below ' + VAL.toFixed(2)} (POC ~$${(lo + (poc + 0.5) * binSize).toFixed(2)}), volume confirming. Score ${score}/100.` };
}

// ── Strategy: Breakout (N-period high/low with volume confirm) ───────────────
async function runBreakout(symbol: string, cfg: CryptocomEngineConfig): Promise<StrategyResult> {
  const bars = await fetchBars(symbol, '1h', 60, (cfg as any).defiChain || 'base');
  if (bars.length < 25) return { decision: 'error', reasoning: `${symbol}: not enough candles for breakout.`, score: null, price: null, dailyChangePercent: null, strategy: 'breakout' };
  const c = convertToCandles(bars);
  const price = c[c.length - 1].c;
  const dailyChangePercent = ((price - c[0].c) / c[0].c) * 100;
  const lookback = 20;
  const prior = c.slice(-(lookback + 1), -1);
  const priorHigh = Math.max(...prior.map(b => b.h)), priorLow = Math.min(...prior.map(b => b.l));
  const avgVol = prior.reduce((s, b) => s + (b.v ?? 0), 0) / prior.length;
  const last = c[c.length - 1];
  let direction: 'BUY' | 'SELL' | null = null;
  if (last.c > priorHigh) direction = 'BUY'; else if (last.c < priorLow) direction = 'SELL';
  if (!direction) return { decision: 'watching', reasoning: `${symbol}: inside its ${lookback}h range $${priorLow.toFixed(2)}–$${priorHigh.toFixed(2)} — no breakout.`, score: 45, price, dailyChangePercent, strategy: 'breakout' };
  const volConfirm = (last.v ?? 0) > avgVol;
  if (!volConfirm) return { decision: 'watching', reasoning: `${symbol}: ${direction} breakout of ${lookback}h range but volume not confirming (${Math.round(last.v ?? 0)} vs avg ${Math.round(avgVol)}).`, score: 52, price, dailyChangePercent, strategy: 'breakout' };
  const score = Math.round(Math.min(90, 65 + Math.min(20, (Math.abs(last.c - (direction === 'BUY' ? priorHigh : priorLow)) / price) * 2000)));
  const directionAllowed = cfg.directionFilter === 'both' || (cfg.directionFilter === 'long_only' && direction === 'BUY') || (cfg.directionFilter === 'short_only' && direction === 'SELL');
  if (!directionAllowed) return { decision: 'skipped', reasoning: `${symbol}: ${direction} breakout, but direction filter is "${cfg.directionFilter}".`, score, price, dailyChangePercent, strategy: 'breakout' };
  if (score < cfg.minConfidence) return { decision: 'watching', reasoning: `${symbol}: ${direction} volume-confirmed breakout but score ${score}/100 below ${cfg.minConfidence}.`, score, price, dailyChangePercent, strategy: 'breakout' };
  return { decision: 'signal', score, price, dailyChangePercent, strategy: 'breakout', direction, reasoning: `${symbol}: ${direction} volume-confirmed breakout of ${lookback}h range ($${priorLow.toFixed(2)}–$${priorHigh.toFixed(2)}), now $${price.toFixed(2)}. Score ${score}/100.` };
}

// -- Strategy: market structure (BOS/CHOCH + FVG + order block) --------------
// Ported from the FX engine, which already had these as pure candle functions
// in server/utils/smcUtils.ts. Nothing in them is crypto-specific; it is price
// action, so the port is a call, not a rewrite.
//
// ORDERING TRAP: smcUtils reads candles[0] as the CURRENT bar -- it expects
// NEWEST-FIRST. fetchBars returns oldest-first. Passing them straight through
// would analyse the OLDEST bar as "now" and emit confident, wrong signals, so
// they are reversed here exactly once, at the boundary.
async function runStructure(symbol: string, cfg: CryptocomEngineConfig): Promise<StrategyResult> {
  const bars = await fetchBars(symbol, '15m', 120, (cfg as any).defiChain || 'base');
  if (bars.length < 30) {
    return { decision: 'error', reasoning: symbol + ': not enough candle history for structure.', score: null, price: null, dailyChangePercent: null, strategy: 'structure' };
  }
  const { detectBOSCHOCH, detectFairValueGap, detectOrderBlock } = await import('../utils/smcUtils');
  const newestFirst = convertToCandles(bars).slice().reverse();
  const price = bars[bars.length - 1].c;

  // Ask the structure which way it points rather than assuming a side.
  const bull = detectBOSCHOCH(newestFirst, 'BUY');
  const bear = detectBOSCHOCH(newestFirst, 'SELL');
  const struct = (bull.detected && bull.direction === 'BULLISH') ? bull
    : (bear.detected && bear.direction === 'BEARISH') ? bear : null;
  if (!struct) {
    return { decision: 'watching', reasoning: symbol + ': no break of structure -- ' + bull.description, score: 40, price, dailyChangePercent: null, strategy: 'structure' };
  }
  const direction: 'BUY' | 'SELL' = struct.direction === 'BULLISH' ? 'BUY' : 'SELL';

  const fvg = detectFairValueGap(newestFirst, direction);
  const ob = detectOrderBlock(newestFirst, direction);

  // A CHOCH (trend CHANGE) is a stronger read than a BOS (continuation).
  let score = struct.type === 'CHOCH' ? 70 : 62;
  const parts: string[] = [struct.description];
  if (fvg.detected && fvg.direction === (direction === 'BUY' ? 'BULLISH' : 'BEARISH')) {
    score += fvg.inZone ? 12 : 6;
    parts.push(fvg.inZone ? 'price inside the FVG' : 'aligned FVG');
  }
  if (ob.detected && ob.aligns) {
    score += ob.mitigation === 'FRESH' ? 10 : 4;
    parts.push((ob.mitigation === 'FRESH' ? 'fresh' : 'mitigated') + ' order block');
  }
  score = Math.min(97, score);

  const directionAllowed = cfg.directionFilter === 'both'
    || (cfg.directionFilter === 'long_only' && direction === 'BUY')
    || (cfg.directionFilter === 'short_only' && direction === 'SELL');
  if (!directionAllowed) {
    return { decision: 'skipped', reasoning: symbol + ': ' + direction + ' structure read, but direction filter is "' + cfg.directionFilter + '".', score, price, dailyChangePercent: null, strategy: 'structure' };
  }
  const threshold = cfg.minConfidence != null ? cfg.minConfidence : 70;
  const out: StrategyResult = {
    decision: score >= threshold ? 'signal' : 'watching',
    reasoning: symbol + ': ' + direction + ' ' + struct.type + ' -- ' + parts.join('; ') + '. Score ' + score + '/100.',
    score, price, dailyChangePercent: null, strategy: 'structure',
  };
  if (score >= threshold) out.direction = direction;
  return out;
}

// -- Strategy: RSI / price divergence ----------------------------------------
// Price makes a new extreme, momentum does not -- the exhaustion read the FX
// engine uses. Compared across a 12-bar separation so one noisy wick cannot
// manufacture a divergence.
async function runDivergence(symbol: string, cfg: CryptocomEngineConfig): Promise<StrategyResult> {
  const bars = await fetchBars(symbol, '15m', 120, (cfg as any).defiChain || 'base');
  if (bars.length < 40) {
    return { decision: 'error', reasoning: symbol + ': not enough candle history for divergence.', score: null, price: null, dailyChangePercent: null, strategy: 'divergence' };
  }
  const { calculateRSI } = await import('../indicators');
  const candles = convertToCandles(bars);
  const price = bars[bars.length - 1].c;

  const rsiAt = (endIdx: number): number | null => {
    const slice = candles.slice(0, endIdx + 1);
    if (slice.length < 20) return null;
    const r: any = calculateRSI(slice, 14);
    const v = typeof r === 'number' ? r : (r && r.value);
    return Number.isFinite(v) ? Number(v) : null;
  };

  const n = candles.length;
  const recent = n - 1;
  const prior = n - 1 - 12;
  if (prior < 20) {
    return { decision: 'watching', reasoning: symbol + ': not enough separation for a divergence read.', score: 40, price, dailyChangePercent: null, strategy: 'divergence' };
  }

  const pRecent = candles[recent].c, pPrior = candles[prior].c;
  const rRecent = rsiAt(recent), rPrior = rsiAt(prior);
  if (rRecent === null || rPrior === null) {
    return { decision: 'error', reasoning: symbol + ': RSI unavailable for divergence.', score: null, price, dailyChangePercent: null, strategy: 'divergence' };
  }

  let direction: 'BUY' | 'SELL' | null = null;
  let label = '';
  if (pRecent < pPrior * 0.998 && rRecent > rPrior + 2) {
    direction = 'BUY'; label = 'bullish divergence -- lower price low, higher RSI low';
  } else if (pRecent > pPrior * 1.002 && rRecent < rPrior - 2) {
    direction = 'SELL'; label = 'bearish divergence -- higher price high, lower RSI high';
  }

  if (!direction) {
    return { decision: 'watching', reasoning: symbol + ': price and RSI agree (RSI ' + rPrior.toFixed(0) + ' -> ' + rRecent.toFixed(0) + ') -- no divergence.', score: 45, price, dailyChangePercent: null, strategy: 'divergence' };
  }

  // Strength scales with how far RSI pulled away, and counts for more from an
  // extreme (a bullish divergence out of oversold is the textbook setup).
  const gap = Math.abs(rRecent - rPrior);
  const extreme = direction === 'BUY' ? Math.max(0, 40 - rRecent) : Math.max(0, rRecent - 60);
  const score = Math.min(95, Math.round(58 + gap * 1.5 + extreme));

  const directionAllowed = cfg.directionFilter === 'both'
    || (cfg.directionFilter === 'long_only' && direction === 'BUY')
    || (cfg.directionFilter === 'short_only' && direction === 'SELL');
  if (!directionAllowed) {
    return { decision: 'skipped', reasoning: symbol + ': ' + direction + ' divergence, but direction filter is "' + cfg.directionFilter + '".', score, price, dailyChangePercent: null, strategy: 'divergence' };
  }
  const threshold = cfg.minConfidence != null ? cfg.minConfidence : 70;
  const out: StrategyResult = {
    decision: score >= threshold ? 'signal' : 'watching',
    reasoning: symbol + ': ' + label + ' (RSI ' + rPrior.toFixed(0) + ' -> ' + rRecent.toFixed(0) + '). Score ' + score + '/100.',
    score, price, dailyChangePercent: null, strategy: 'divergence',
  };
  if (score >= threshold) out.direction = direction;
  return out;
}

/**
 * Higher-timeframe bias. The FX engine gates entries on HTF alignment; the
 * crypto engine took every setup regardless of the bigger trend.
 * Returns null when genuinely undecided -- and also when the read FAILS, because
 * a failed read is not a bias and must not be treated as one.
 */
async function getHtfBias(symbol: string, chain: string): Promise<'BUY' | 'SELL' | null> {
  try {
    const bars = await fetchBars(symbol, '1h', 60, chain);
    if (bars.length < 25) return null;
    const closes = bars.map(function (b) { return b.c; });
    const sma = function (arr: number[], p: number) { return arr.slice(-p).reduce(function (a, b) { return a + b; }, 0) / p; };
    const fast = sma(closes, 10);
    const slow = sma(closes, 30);
    if (!(fast > 0) || !(slow > 0)) return null;
    const spread = (fast - slow) / slow;
    if (spread > 0.004) return 'BUY';
    if (spread < -0.004) return 'SELL';
    return null;
  } catch {
    return null;
  }
}

/** Exported for the Kalshi stock-perp shadow lane (kalshi-stock-shadow.ts),
 *  which runs these exact runners on Kalshi perp bars via the KALSHI: prefix
 *  in fetchBars — same functions, no copies. */
export const STRATEGY_RUNNERS: Record<string, (sym: string, cfg: CryptocomEngineConfig) => Promise<StrategyResult>> = {
  trend_following: runTrendFollowing,
  momentum: runMomentum,
  order_flow: runOrderFlow,
  volume_profile: runVolumeProfile,
  breakout: runBreakout,
  structure: runStructure,
  divergence: runDivergence,
};

const AUTO_STRATEGIES = ['trend_following', 'momentum', 'volume_profile', 'breakout', 'structure', 'divergence']; // bugscan: order_flow paused (0/6, -0.914R)

/**
 * Gates every signal before it can become an order.
 *
 * 1. CORPORATE-ACTION GUARD. The engine can now trade Coinbase Tokenized Stocks
 *    (AAPLC, NVDAC, TSLAC...) whose underlying really does split. A 4:1 split is
 *    a -75% print on ordinary volume; without this the engine reads it as a
 *    crash and trades it. The same check catches thin-liquidity wicks and bad
 *    prints on ordinary tokens, so it is applied to everything.
 * 2. HTF BIAS. The FX engine refuses setups that fight the higher timeframe;
 *    the crypto engine took them all. A signal opposed by the 1h trend is
 *    demoted to 'watching' rather than executed.
 */
async function applySignalGates(symbol: string, result: StrategyResult, cfg: CryptocomEngineConfig): Promise<StrategyResult> {
  if (result.decision !== 'signal' || !result.direction) return result;

  const chain = (cfg as any).defiChain || 'base';
  try {
    const bars = await fetchBars(symbol, '15m', 40, chain);
    const { assessPriceAnomaly } = await import('../utils/corporateActionGuard');
    const anomaly = assessPriceAnomaly(bars);
    if (anomaly.suspect) {
      return {
        ...result, decision: 'skipped', direction: undefined,
        reasoning: symbol + ': BLOCKED by the corporate-action guard -- ' + anomaly.reason + '. Original read: ' + result.reasoning,
      };
    }
  } catch {
    // A guard that cannot run must not silently wave the trade through.
    return {
      ...result, decision: 'skipped', direction: undefined,
      reasoning: symbol + ': corporate-action guard could not run (no candles) -- refusing the entry rather than trading unchecked. Original read: ' + result.reasoning,
    };
  }

  // H1 + H4 (FX engine rule, "no conflict"): stand down only when either
  // higher timeframe actively OPPOSES the setup. CRYPTO_MTF_RULE=off disables.
  if (process.env.CRYPTO_MTF_RULE !== 'off') {
    const [t1, t4] = await Promise.all([tfTrend(symbol, '1h', chain), tfTrend(symbol, '4h', chain)]);
    const opp = result.direction === 'BUY' ? 'BEARISH' : 'BULLISH';
    if (t1 === opp || t4 === opp) {
      return {
        ...result, decision: 'watching', direction: undefined,
        reasoning: symbol + ': ' + result.direction + ' setup opposed by the higher timeframes (H1 ' + (t1 ?? 'n/a') + ', H4 ' + (t4 ?? 'n/a') + ') -- standing down. ' + result.reasoning,
      };
    }
  }
  return result;
}

async function scanSymbol(symbol: string, cfg: CryptocomEngineConfig): Promise<StrategyResult> {
  return applySignalGates(symbol, await scanSymbolRaw(symbol, cfg), cfg);
}

async function scanSymbolRaw(symbol: string, cfg: CryptocomEngineConfig): Promise<StrategyResult> {
  if (cfg.strategyMode === 'auto') {
    const results = await Promise.all(AUTO_STRATEGIES.map(k => STRATEGY_RUNNERS[k](symbol, cfg).catch(() => null)));
    const valid = results.filter((r): r is StrategyResult => !!r);
    const signals = valid.filter(r => r.decision === 'signal').sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
    if (signals.length > 0) return signals[0];
    // Composite autonomous entry — no single strategy cleared its bar, but if a
    // majority agree on direction and the blended score clears the floor, take it.
    if ((cfg as any).enableCompositeAutonomous) {
      const dir = valid.filter(r => r.direction);
      const buys = dir.filter(r => r.direction === 'BUY'), sells = dir.filter(r => r.direction === 'SELL');
      const side = buys.length > sells.length ? buys : sells.length > buys.length ? sells : [];
      if (side.length >= 2) {
        const composite = Math.round(side.reduce((s, r) => s + (r.score ?? 0), 0) / side.length);
        const floor = (cfg as any).compositeMinEdgeScore ?? 72;
        if (composite >= floor) {
          const direction = side[0].direction!;
          const allowed = cfg.directionFilter === 'both' || (cfg.directionFilter === 'long_only' && direction === 'BUY') || (cfg.directionFilter === 'short_only' && direction === 'SELL');
          if (allowed) return { decision: 'signal', score: composite, price: side[0].price, dailyChangePercent: side[0].dailyChangePercent, strategy: 'composite_autonomous', direction, reasoning: `${symbol}: Composite Autonomous Entry — ${side.length} strategies agree ${direction}, blended ${composite}/100 (floor ${floor}).` };
        }
      }
    }
    const watching = valid.filter(r => r.decision === 'watching').sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
    if (watching.length > 0) return watching[0];
    return valid[0] ?? { decision: 'error', reasoning: `${symbol}: all strategies failed.`, score: null, price: null, dailyChangePercent: null, strategy: 'auto' };
  }
  const runner = STRATEGY_RUNNERS[cfg.strategyMode] || runTrendFollowing;
  return runner(symbol, cfg);
}

// ══════════════════════════════════════════════════════════════════════════
// Sizing (Brain Learning Mode + Kelly), trailing stops (R-multiple), safety
// gates (Drawdown Shield + Consistency Rule), Dual-Vote Consensus — same
// pattern as options-scanner.ts / futures-scanner.ts this session.
// ══════════════════════════════════════════════════════════════════════════

async function computeCryptocomQuantity(userId: number, cfg: CryptocomEngineConfig, accountBalance: number, price: number, symbol?: string): Promise<{ quantity: number; reasoning: string }> {
  if (!price || price <= 0 || accountBalance <= 0) return { quantity: 0, reasoning: '' };
  const riskAmount = accountBalance * (cfg.riskPerTrade / 100) * cfg.leverage;
  let baseQty = Math.max(0, Math.round((riskAmount / price) * 1000) / 1000);

  // Self-learning brain reweight: scale sizing by what has actually been winning
  // for THIS symbol (bounded 0.25–1.5, neutral until ≥10 trades). Reweight is
  // always on when the brain is enabled — it never hard-blocks here (that's the
  // opt-in gate in the scan path).
  let brainNote = '';
  if ((cfg as any).cryptoBrainEnabled !== false && symbol) {
    const bm = cryptoBrainSizeMultiplier(userId, symbol);
    if (bm !== 1.0) { baseQty = Math.round(baseQty * bm * 1000) / 1000; brainNote = ` 🧠 Brain ${bm}× (${symbol}).`; }
  }

  if (cfg.brainLearningMode) {
    const stats = await storage.getCryptocomEngineTradeStats(userId);
    const brainLocked = stats.totalClosed < 10 || stats.winRate < 60;
    if (brainLocked) {
      return { quantity: baseQty > 0 ? Math.min(baseQty, Math.max(0.001, baseQty * 0.25)) : 0, reasoning: `🧠 Learning Mode: sized conservatively (${stats.totalClosed}/10 trades, ${stats.winRate}%/60% WR).` };
    }
    if (cfg.useKellyCriterion) {
      const fractionalKelly = (stats.winRate / 100) * 0.25;
      return { quantity: baseQty * (1 + fractionalKelly), reasoning: `🧠 Brain unlocked (${stats.totalClosed} trades @ ${stats.winRate}% WR) + Kelly sizing.${brainNote}` };
    }
    return { quantity: baseQty, reasoning: `🧠 Brain unlocked (${stats.totalClosed} trades @ ${stats.winRate}% WR) — full risk sizing.${brainNote}` };
  }
  if (cfg.useKellyCriterion) {
    const stats = await storage.getCryptocomEngineTradeStats(userId);
    const fractionalKelly = (stats.winRate / 100) * 0.25;
    return { quantity: baseQty * (1 + fractionalKelly), reasoning: `Kelly sizing (${stats.winRate}% WR over ${stats.totalClosed} trades).${brainNote}` };
  }
  return { quantity: baseQty, reasoning: brainNote.trim() };
}

function computeTrailFloorR(cfg: CryptocomEngineConfig, peakR: number): number {
  switch (cfg.trailMethod) {
    case 'fixed_r': return peakR - cfg.trailFixedR;
    case 'stepped_fixed': { const steps = Math.floor(peakR / cfg.trailStepR); return (steps - 1) * cfg.trailStepR; }
    case 'profit_lock': return peakR * (cfg.trailProfitLockPct / 100);
    case 'chandelier': return peakR - cfg.trailFixedR * 1.5;
    case 'parabolic_sar': { const af = Math.min(cfg.trailSarMaxAF, cfg.trailSarInitialAF + peakR * cfg.trailSarInitialAF); return peakR * (1 - af); }
    case 'r_multiple': return cfg.trailActivationR + (peakR - cfg.trailActivationR) * 0.5;
    case 'swing_structure': return peakR - cfg.trailFixedR * 0.75;
    default: return -Infinity;
  }
}

async function monitorOpenPositions(userId: number, cfg: CryptocomEngineConfig): Promise<void> {
  const openTrades = await storage.getOpenCryptocomEngineTrades(userId);
  if (openTrades.length === 0) return;

  // Gas first: exits must always be able to pay for their swap.
  const _defiOpen = openTrades.filter((t: any) => t.venue === 'defi').length;
  if (_defiOpen > 0) {
    try {
      const { manageGas } = await import('./defi-gas');
      const g = await manageGas(userId, (cfg as any)?.defiChain || 'base', _defiOpen);
      if (g.ok) _gasStatus.set(userId, { entriesAllowed: g.entriesAllowed, reason: g.reason, at: Date.now() });
      if (g.action) {
        await storage.createCryptocomEngineActivity({ userId, symbol: 'GAS', decision: g.action === 'refilled' ? 'signal' : g.action === 'refill_failed' ? 'error' : 'skipped', strategy: 'gas_manager', reasoning: `⛽ ${g.reason}`, score: null, price: null, dailyChangePercent: null, source: 'cryptocom' }).catch(() => {});
      }
    } catch { /* gas manager is advisory; exits proceed as before */ }
  }

  for (const trade of openTrades) {
    try {
      const isHl = (trade as any).venue === 'hyperliquid';
      // CeFi spot trades: fixed %-TP/%-SL against the public price, always checked.
      if ((trade as any).venue && (trade as any).venue !== 'cryptocom' && !isHl) {
        // A token discovered on-chain has no listing on Coinbase/Kraken, so the
        // aggregated quote returns nothing for it. Price it from its own pool.
        let px = 0;
        const pool = (trade as any).poolAddress as string | null;
        if (pool) {
          const { getDefiPrice } = await import('./defi-market-data');
          px = (await getDefiPrice((cfg as any)?.defiChain || 'base', pool).catch(() => null)) ?? 0;
        }
        if (!px) {
          const { getAggregatedQuote } = await import('./crypto-market-data');
          const q = await getAggregatedQuote(baseCoin(trade.symbol)).catch(() => null);
          px = q?.best?.price ?? 0;
        }
        if (!px) continue;
        // A stop triggered by a corporate action is the expensive failure: a
        // 4:1 split prints -75%, the stop fires, and the engine market-sells a
        // non-event into thin liquidity. Verify the move is real trading before
        // acting on it. Take-profits get the same treatment -- a bad print in
        // the other direction would book a fictional win and a real exit.
        try {
          const guardBars = await fetchBars(trade.symbol, '15m', 40, (cfg as any).defiChain || 'base');
          const { assessPriceAnomaly } = await import('../utils/corporateActionGuard');
          const anomaly = assessPriceAnomaly(guardBars);
          if (anomaly.suspect) {
            console.error('[cryptocom-scanner] HOLDING trade ' + trade.id + ' (' + trade.symbol + '): ' + anomaly.reason);
            await storage.createCryptocomEngineActivity({ userId, symbol: trade.symbol, decision: 'skipped', strategy: trade.strategy, reasoning: trade.symbol + ': exit BLOCKED by the corporate-action guard -- ' + anomaly.reason + '. Position held; verify whether a split or dividend occurred.', score: null, price: px, dailyChangePercent: null, source: 'cryptocom' }).catch(() => {});
            continue;
          }
        } catch { /* no candles to check with: fall through to the normal rules */ }
        if (trade.takeProfit && px >= trade.takeProfit) { await closePosition(userId, trade, px, 'take_profit'); continue; }
        if (trade.stopLoss && px <= trade.stopLoss) { await closePosition(userId, trade, px, 'stop_loss'); continue; }
        // Trail Brain (spot branch — the DeFi hot wallet's exit path):
        // the group's learned trail parameters raise the persisted stop
        // or exit the position outright. Only ever tightens: the floor
        // is clamped at the trade's ORIGINAL stop inside
        // trailBrainDecide, the stop write below is guarded to raises
        // only, and the hard TP/SL checks above have already run.
        // CRYPTO_TRAIL=off (the spot trail's own switch) stands it down.
        if (process.env.CRYPTO_TRAIL !== 'off' && Number(trade.stopLoss) > 0 && trade.entryPrice > 0) {
          try {
            const tb = await trailBrainConsult(userId, 'crypto', trade.strategy || 'all', trade.symbol || 'all');
            if (tb) {
              const { getRuntimeStateStrict, insertRuntimeStateIfAbsent } = await import('./runtime-state');
              const k = String(trade.id);
              const stored = await getRuntimeStateStrict('crypto_initial_stop', k);
              const initial = Number(stored?.sl) > 0 ? Number(stored.sl) : Number((await insertRuntimeStateIfAbsent('crypto_initial_stop', k, { sl: trade.stopLoss }))?.sl);
              const risk = trade.entryPrice - initial;
              if (risk > 0) {
                const favR = (px - trade.entryPrice) / risk;
                // Peak R persisted on the trade row — the same column
                // the perps path and the trail study read.
                const peakR = Math.max(Number(trade.peakRMultiple) || 0, favR);
                if (peakR > (Number(trade.peakRMultiple) || 0)) {
                  trade.peakRMultiple = peakR;
                  await storage.updateCryptocomEngineTradeTrailState(trade.id, { peakRMultiple: peakR, trailArmed: !!trade.trailArmed }).catch(() => {});
                }
                const d = trailBrainDecide(tb.params, { peak: peakR, current: favR, stopFloor: -1 });
                if (d.binding) {
                  void stampTrailBrainTrade('cryptocom_engine_trades', trade.id, tb);
                  if (d.exitNow) {
                    logTrailBrainDecision(userId, { engine: 'crypto', groupKey: tb.groupKey, version: tb.version, text: `${trade.symbol}: trail exit at ${favR.toFixed(2)}R — peaked ${peakR.toFixed(2)}R, learned floor ${d.floor.toFixed(2)}R` });
                    await storage.createCryptocomEngineActivity({ userId, symbol: trade.symbol, decision: 'exit', strategy: trade.strategy, reasoning: `${trade.symbol}: Trail Brain exit — peaked +${peakR.toFixed(2)}R, now +${favR.toFixed(2)}R, at the learned floor ${d.floor.toFixed(2)}R (group v${tb.version}).`, score: null, price: px, dailyChangePercent: null, source: 'cryptocom' }).catch(() => {});
                    await closePosition(userId, trade, px, 'trail_brain');
                    continue;
                  }
                  const want = trade.entryPrice + d.floor * risk;
                  if (want > Number(trade.stopLoss) && want < px) {
                    const { pool: dbp } = await import('../db');
                    await dbp.query(`UPDATE cryptocom_engine_trades SET stop_loss=$2 WHERE id=$1 AND status='open' AND (stop_loss IS NULL OR stop_loss < $2)`, [trade.id, want]);
                    trade.stopLoss = want;
                  }
                }
              }
            }
          } catch { /* the brain is an optimisation; TP/SL protection above already ran */ }
        }
        // Trend profile (spot is long-only): at +CRYPTO_MIN_RR R lock +1R, then
        // trail behind the lowest low of the last 3 H1 candles. Only tightens;
        // every move is logged. The initial stop is persisted so R survives restarts.
        if (process.env.CRYPTO_TRAIL !== 'off' && Number(trade.stopLoss) > 0 && trade.entryPrice > 0) {
          try {
            const { getRuntimeStateStrict, insertRuntimeStateIfAbsent } = await import('./runtime-state');
            const k = String(trade.id);
            const stored = await getRuntimeStateStrict('crypto_initial_stop', k);
            const initial = Number(stored?.sl) > 0 ? Number(stored.sl) : Number((await insertRuntimeStateIfAbsent('crypto_initial_stop', k, { sl: trade.stopLoss }))?.sl);
            const risk = trade.entryPrice - initial;
            if (risk > 0) {
              const favR = (px - trade.entryPrice) / risk;
              if (favR >= CRYPTO_MIN_RR) {
                let want = trade.entryPrice + risk;
                const ax = await h1Atr(trade.symbol, (cfg as any)?.defiChain || 'base', (trade as any).poolAddress);
                const last3 = ax?.bars.slice(-3) ?? [];
                if (last3.length === 3) want = Math.max(want, Math.min(...last3.map((b) => b.l)));
                if (want > Number(trade.stopLoss) && want < px) {
                  const { pool: dbp } = await import('../db');
                  await dbp.query(`UPDATE cryptocom_engine_trades SET stop_loss=$2 WHERE id=$1 AND status='open' AND (stop_loss IS NULL OR stop_loss < $2)`, [trade.id, want]);
                  await storage.createCryptocomEngineActivity({ userId, symbol: trade.symbol, decision: 'watching', strategy: trade.strategy, reasoning: `${trade.symbol}: STOP MOVED ${Number(trade.stopLoss).toPrecision(6)} → ${want.toPrecision(6)} (trade at +${favR.toFixed(1)}R; locks ≥ +1R, trails the last 3 H1 lows).`, score: null, price: px, dailyChangePercent: null, source: 'cryptocom' }).catch(() => {});
                  trade.stopLoss = want;
                }
              }
            }
          } catch { /* trail is an optimisation; protection above already ran */ }
        }
        // Time exit (opt-in): a position that has gone nowhere for
        // CRYPTO_MAX_HOLD_DAYS ties up the small wallet — AERO/MORPHO/XDP sat
        // 8–9 days between stop and target (2026-10-13). Close only when it is
        // still near entry (|move| < CRYPTO_STALE_FLAT_PCT); a trade that is
        // clearly moving keeps running to its stop or target. 0 = off.
        {
          const maxDays = Number(process.env.CRYPTO_MAX_HOLD_DAYS ?? 0);
          const opened = new Date((trade as any).createdAt ?? (trade as any).openedAt ?? 0).getTime();
          if (maxDays > 0 && opened > 0 && trade.entryPrice > 0) {
            const ageDays = (Date.now() - opened) / 86_400_000;
            const movePct = ((px - trade.entryPrice) / trade.entryPrice) * 100;
            const flatPct = Number(process.env.CRYPTO_STALE_FLAT_PCT ?? 3);
            // Anti-shakeout: a flat trade whose H1 AND H4 trend still point its
            // way is waiting, not dead — keep it (stop/target still protect it).
            let _trendHolds = false;
            if (ageDays >= maxDays && Math.abs(movePct) < flatPct && process.env.CRYPTO_MTF_RULE !== 'off') {
              const ch = (cfg as any)?.defiChain || 'base';
              const [t1, t4] = await Promise.all([tfTrend(trade.symbol, '1h', ch, (trade as any).poolAddress), tfTrend(trade.symbol, '4h', ch, (trade as any).poolAddress)]);
              _trendHolds = t1 === 'BULLISH' && t4 === 'BULLISH';
              if (_trendHolds) await storage.createCryptocomEngineActivity({ userId, symbol: trade.symbol, decision: 'watching', strategy: trade.strategy, reasoning: `${trade.symbol}: time exit HELD — flat for ${ageDays.toFixed(1)} days but H1 and H4 are still bullish.`, score: null, price: px, dailyChangePercent: null, source: 'cryptocom' }).catch(() => {});
            }
            if (ageDays >= maxDays && Math.abs(movePct) < flatPct && !_trendHolds) {
              await storage.createCryptocomEngineActivity({ userId, symbol: trade.symbol, decision: 'exit', strategy: trade.strategy, reasoning: `${trade.symbol}: time exit — open ${ageDays.toFixed(1)} days (limit ${maxDays}) and only ${movePct.toFixed(2)}% from entry (flat band ±${flatPct}%).`, score: null, price: px, dailyChangePercent: null, source: 'cryptocom' }).catch(() => {});
              await closePosition(userId, trade, px, 'time_exit');
              continue;
            }
          }
        }
        continue;
      }
      // ── PERPS ───────────────────────────────────────────────────────────────
      // Entry places a bare MARKET order — nothing is ever attached at the
      // venue — so trade.stopLoss / trade.takeProfit exist ONLY as DB columns
      // and this loop is the entire protection. It used to open with
      //     if (cfg.trailMethod === 'none') continue;
      // which sat ABOVE the hard-stop check. trail_method defaults to 'none'
      // (schema.ts:913), so on a default config the loop skipped every position
      // on every cycle: no venue stop, no software stop, a leveraged position
      // running to liquidation. Take-profit was never checked here in ANY
      // config, so a perp could blow through its TP and round-trip.
      //
      // Stop-loss and take-profit are protection and now ALWAYS run. Only the
      // TRAILING logic — which is an optimisation, not protection — stays gated
      // on trailMethod.
      let currentPrice: number | null;
      if (isHl) {
        const hlx = await import('./hyperliquid-executor');
        currentPrice = await hlx.hlMid(userId, trade.symbol).catch(() => null);
        // The exchange-side stop can close the position without us (it is the
        // point of having one). Resolve that from the real fills.
        const stillOpen = await hlx.hlPositionOpen(userId, trade.symbol, trade.direction as 'long' | 'short').catch(() => null);
        if (stillOpen === false) { await closePosition(userId, trade, currentPrice ?? 0, 'exchange_stop'); continue; }
      } else {
        currentPrice = await CryptoComService.getTicker(trade.symbol);
      }
      // A failed/zero ticker read must not be mistaken for a price: getTicker
      // returns null on a non-ok response, and closing on a bogus 0 would book
      // a catastrophic fake loss.
      if (!currentPrice || currentPrice <= 0) continue;

      const isLong = trade.direction === 'long';

      // Absolute price stops first — these work even when riskDistance is
      // unusable (e.g. stopLoss equal to entry), which the R-multiple path below
      // cannot evaluate.
      if (trade.takeProfit && (isLong ? currentPrice >= trade.takeProfit : currentPrice <= trade.takeProfit)) {
        await closePosition(userId, trade, currentPrice, 'take_profit');
        continue;
      }
      if (trade.stopLoss && (isLong ? currentPrice <= trade.stopLoss : currentPrice >= trade.stopLoss)) {
        await closePosition(userId, trade, currentPrice, 'stop_loss');
        continue;
      }

      // R-multiple bookkeeping + trailing. Needs a usable risk distance.
      if (!trade.stopLoss) continue;
      const riskDistance = Math.abs(trade.entryPrice - trade.stopLoss);
      if (riskDistance <= 0) continue;
      const currentR = isLong ? (currentPrice - trade.entryPrice) / riskDistance : (trade.entryPrice - currentPrice) / riskDistance;
      const peakR = Math.max(trade.peakRMultiple, currentR);
      // Trail guards: a promoted per-group profile overrides the global
      // trail settings for this trade's strategy/symbol (fails open).
      // When a guard governs, stamp the trade with the guard's identity —
      // closes under a guard are how the guard's own record is counted
      // (trail-guard-learning.ts). Absolute TP/SL closes above never reach
      // this point, so they are never stamped: the guard governed nothing.
      const tgGuard = await cryptoTrailGuardFor(userId, trade.strategy, trade.symbol);
      const tgProfile = tgGuard ? (tgGuard.profile as CryptoTrailProfile) : null;
      if (tgGuard) void stampCryptoTradeTrailGuard(userId, trade.id, tgGuard);
      const tCfg = tgProfile ? { ...cfg, trailMethod: tgProfile.method, trailActivationR: tgProfile.activationR, trailFixedR: tgProfile.fixedR, trailStepR: tgProfile.stepR, trailProfitLockPct: tgProfile.profitLockPct, trailSarInitialAF: tgProfile.sarInitialAF, trailSarMaxAF: tgProfile.sarMaxAF, breakevenBufferR: tgProfile.breakevenBufferR } : cfg;
      const armed = trade.trailArmed || peakR >= tCfg.trailActivationR;

      // Trail Brain: when NO guard governs, the group's learned
      // parameters supply (or tighten) the trail floor — including when
      // the configured method is 'none', where the brain is the only
      // trail. Guards win: with a guard in force the brain is skipped
      // here and only observes (its learning reads the group record).
      // The brain floor is clamped at −1R (the trade's original stop)
      // inside trailBrainDecide, so it can only ever tighten.
      let brainFloor = -Infinity;
      let brainConsult: Awaited<ReturnType<typeof trailBrainConsult>> = null;
      if (!tgGuard) {
        brainConsult = await trailBrainConsult(userId, 'crypto', trade.strategy || 'all', trade.symbol || 'all');
        if (brainConsult) {
          const d = trailBrainDecide(brainConsult.params, { peak: peakR, current: currentR, stopFloor: -1 });
          if (d.binding) {
            brainFloor = d.floor;
            void stampTrailBrainTrade('cryptocom_engine_trades', trade.id, brainConsult);
          }
        }
      }

      if (currentR <= -1) { // hard stop already breached
        await closePosition(userId, trade, currentPrice, 'stop_loss');
        continue;
      }
      const cfgFloor = tCfg.trailMethod !== 'none' && armed
        ? Math.max(computeTrailFloorR(tCfg, peakR), tCfg.breakevenBufferR)
        : -Infinity;
      const floor = Math.max(cfgFloor, brainFloor);
      if (floor > -Infinity && currentR <= floor) {
        const brainBound = brainFloor > cfgFloor;
        if (brainBound && brainConsult) {
          logTrailBrainDecision(userId, { engine: 'crypto', groupKey: brainConsult.groupKey, version: brainConsult.version, text: `${trade.symbol}: trail exit at ${currentR.toFixed(2)}R — peaked ${peakR.toFixed(2)}R, learned floor ${brainFloor.toFixed(2)}R` });
        }
        await closePosition(userId, trade, currentPrice, brainBound ? 'trail_brain' : 'trailing_stop');
        continue;
      }
      if (peakR !== trade.peakRMultiple || armed !== trade.trailArmed) {
        await storage.updateCryptocomEngineTradeTrailState(trade.id, { peakRMultiple: peakR, trailArmed: armed });
      }
    } catch (err: any) {
      console.error(`[cryptocom-scanner] monitor failed for trade ${trade.id}:`, err.message);
    }
  }
}

async function closePosition(userId: number, trade: any, currentPrice: number, reason: string): Promise<void> {
  // ── Claim the trade BEFORE sending any order ────────────────────────────────
  // 'open' -> 'closing', atomically. Whoever loses the race gets undefined and
  // returns without touching the venue. This is the guard against a DUPLICATE
  // CLOSE ORDER: manualCloseCryptoTrade runs in the WEB process (dashboard Close
  // button) while monitorOpenPositions runs in the worker/cron, and both could
  // previously fire a market close for the same trade. On a perpetual the second
  // order does not flatten — it opens an equal REVERSED position. It also
  // double-wrote crypto_brain_outcomes and double-counted into
  // prop_firm_daily_pnl, which is a non-idempotent accumulator.
  const claimed = await storage.claimCryptocomEngineTradeForClose(trade.id).catch((e: any) => {
    console.error(`[cryptocom-scanner] could not claim trade ${trade.id} for close (${e?.message}) — skipping to avoid a duplicate order`);
    return undefined;
  });
  if (!claimed) {
    console.warn(`[cryptocom-scanner] trade ${trade.id} already being closed by another process — skipping duplicate close`);
    return;
  }
  // Any path that does NOT complete the close must hand the claim back, or the
  // trade is stranded in 'closing' where nothing monitors it.
  let finished = false;
  // Crypto fix pack #8/#5: the quantity this close actually books (less
  // than trade.quantity on a partial DeFi exit), the exit swap's gas in
  // USD, and a note appended to the close activity row.
  let bookedQty = trade.quantity;
  let exitGasUsd: number | null | undefined = undefined;
  let closeNote = '';
  try {
    const venue = trade.venue && trade.venue !== 'cryptocom' ? trade.venue : null;
    if (venue === 'hyperliquid') {
      await phase(`exit:trade_${trade.id}:hyperliquid`);
      const { hyperliquidExit } = await import('./hyperliquid-executor');
      const exit = await hyperliquidExit(userId, trade).catch((e: any) => ({ ok: false, exitPrice: 0, reason: e?.message || String(e) } as any));
      if (exit.phantom) {
        console.error(`[cryptocom-scanner] trade ${trade.id} (${trade.symbol}) is NOT on Hyperliquid: ${exit.reason} — flagging for reconciliation`);
        await storage.flagCryptocomEngineTradeUnreconciled(trade.id, String(exit.reason).slice(0, 500)).catch((e: any) =>
          console.error(`[cryptocom-scanner] could not flag trade ${trade.id} (${e?.message})`));
        await storage.createCryptocomEngineActivity({ userId, symbol: trade.symbol, decision: 'skipped', strategy: trade.strategy, reasoning: `${trade.symbol}: position NOT on Hyperliquid and no closing fill found — parked as needs_reconciliation; NO P&L booked.`, score: null, price: currentPrice, dailyChangePercent: null, source: 'cryptocom' }).catch(() => {});
        finished = true;
        return;
      }
      if (!exit.ok) {
        console.error(`[cryptocom-scanner] Hyperliquid exit FAILED for trade ${trade.id} (${trade.symbol}): ${exit.reason} — position left OPEN`);
        await storage.createCryptocomEngineActivity({ userId, symbol: trade.symbol, decision: 'signal', strategy: trade.strategy, reasoning: `${trade.symbol}: Hyperliquid EXIT FAILED (${exit.reason}) — position still OPEN, will retry next cycle. No P&L booked.`, score: null, price: currentPrice, dailyChangePercent: null, source: 'cryptocom' }).catch(() => {});
        return;
      }
      currentPrice = exit.exitPrice;
      if (exit.closedOnExchange) reason = 'exchange_stop';
    } else if (venue === 'defi') {
      // DeFi exit — swap the held token back to USDC via the hot wallet.
      const cfg = await storage.getUserCryptocomEngineConfig(userId).catch(() => null);
      await phase(`exit:trade_${trade.id}:defi_swap`); // the likeliest hang: an unbounded on-chain wait
      const { defiExitSell } = await import('./defi-executor'); // lazy — loads ethers only on a real DeFi exit
      // Sell the pinned contract; fall back to the ticker only for legacy rows
      // written before token_address existed.
      const sellToken = ((trade as any).tokenAddress as string | null) || baseCoin(trade.symbol);
      const exit = await defiExitSell(userId, (cfg as any)?.defiChain || 'base', sellToken, trade.quantity, (cfg as any)?.defiSlippageBps ?? 100, currentPrice > 0 ? currentPrice : undefined).catch((e: any) => ({ ok: false, exitPrice: 0, reason: e?.message || String(e) } as any));
      // A7: NEVER book a close the broker/chain didn't actually execute. If the
      // swap failed (needs token approval, no liquidity, RPC error, etc.) leave
      // the trade OPEN for retry next cycle — booking a phantom close would
      // record fabricated P&L while the tokens still sit in the hot wallet.
      // The tokens are not on-chain. Retrying cannot help: every attempt builds
      // a swap for a balance that does not exist, fails, and costs gas. Park the
      // trade so it leaves the exit loop, WITHOUT inventing a P&L for it.
      if ((exit as any)?.phantom) {
        console.error(`[cryptocom-scanner] trade ${trade.id} (${trade.symbol}) is NOT on-chain: ${(exit as any).reason} — flagging for reconciliation, no further exit attempts`);
        await storage.flagCryptocomEngineTradeUnreconciled(trade.id, String((exit as any).reason).slice(0, 500)).catch((e: any) =>
          console.error(`[cryptocom-scanner] could not flag trade ${trade.id} (${e?.message}) — it will keep retrying until this succeeds`));
        await storage.createCryptocomEngineActivity({ userId, symbol: trade.symbol, decision: 'skipped', strategy: trade.strategy, reasoning: `${trade.symbol}: position NOT on-chain — wallet holds none of this token. Trade parked as needs_reconciliation; NO P&L booked (real proceeds unknown). Verify on a block explorer.`, score: null, price: currentPrice, dailyChangePercent: null, source: 'cryptocom' }).catch(() => {});
        finished = true; // parked, not open — the claim must not be handed back
        return;
      }
      if (!exit?.ok) {
        console.error(`[cryptocom-scanner] DeFi exit FAILED for trade ${trade.id} (${trade.symbol}): ${(exit as any)?.reason || 'unknown'} — position left OPEN`);
        await storage.createCryptocomEngineActivity({ userId, symbol: trade.symbol, decision: 'signal', strategy: trade.strategy, reasoning: `${trade.symbol}: DeFi EXIT FAILED (${(exit as any)?.reason || 'error'}) — position still OPEN, will retry next cycle. No P&L booked.`, score: null, price: currentPrice, dailyChangePercent: null, source: 'cryptocom' }).catch(() => {});
        return;
      }
      if (exit.exitPrice) currentPrice = exit.exitPrice;
      exitGasUsd = (exit as any).gasUsd ?? null;
      // A8 + fix pack #8 (2026-11-26): the realized fill price is actual
      // USDC received ÷ quantity SOLD. A shortfall sale (the wallet held
      // less than this trade's booked quantity — the balance is shared
      // across the token's trades) used to divide by the FULL quantity
      // and book a full close at that diluted price. Now only the sold
      // portion closes, at its true price; the unsold remainder is parked
      // as its own needs_reconciliation row with no P&L booked (the sale
      // emptied the wallet, so no tokens back it and it must leave the
      // exit loop), and the claimed row's quantity is corrected to the
      // sold portion before it closes.
      const split = partialCloseSplit(trade.quantity, (exit as any).soldQty);
      if ((exit as any).proceedsUsd && split.bookedQty > 0) currentPrice = (exit as any).proceedsUsd / split.bookedQty;
      if (split.isPartial) {
        bookedQty = split.bookedQty;
        await storage.createCryptocomEngineTrade({
          userId, connectionId: trade.connectionId, venue: trade.venue, symbol: trade.symbol, strategy: trade.strategy,
          direction: trade.direction, quantity: split.remainderQty, entryPrice: trade.entryPrice,
          stopLoss: trade.stopLoss, takeProfit: trade.takeProfit, entryOrderId: trade.entryOrderId,
          entryReasoning: `Unsold remainder of trade #${trade.id} after a partial exit — parked for reconciliation; no P&L booked on it.`,
          tokenAddress: (trade as any).tokenAddress ?? null, poolAddress: (trade as any).poolAddress ?? null,
          status: 'needs_reconciliation',
          exitReason: `partial close of trade #${trade.id}: sold ${split.bookedQty} of ${trade.quantity}; the remainder was not in the wallet when the exit sold`,
        } as any);
        await storage.correctCryptocomEngineTradeQuantityForClose(trade.id, split.bookedQty);
        closeNote = ` Partial exit: sold ${split.bookedQty} of ${trade.quantity}; the remaining ${split.remainderQty} was parked as needs_reconciliation with no P&L booked on it.`;
      }
    } else if (venue) {
      // CeFi spot exit — sell the held base amount on the venue.
      const exit = await cefiExitSell(userId, venue as CefiVenue, baseCoin(trade.symbol), trade.quantity).catch((e: any) => ({ ok: false, exitPrice: 0, reason: e?.message || String(e) } as any));
      if (!exit?.ok) {
        console.error(`[cryptocom-scanner] CeFi exit FAILED for trade ${trade.id} (${trade.symbol}) on ${venue}: ${(exit as any)?.reason || 'unknown'} — position left OPEN`);
        await storage.createCryptocomEngineActivity({ userId, symbol: trade.symbol, decision: 'signal', strategy: trade.strategy, reasoning: `${trade.symbol}: ${venue} EXIT FAILED (${(exit as any)?.reason || 'error'}) — position still OPEN, will retry. No P&L booked.`, score: null, price: currentPrice, dailyChangePercent: null, source: 'cryptocom' }).catch(() => {});
        return;
      }
      if (exit.exitPrice) currentPrice = exit.exitPrice;
    } else {
      // A7 (perp): NEVER book a close the venue didn't execute — same rule the
      // DeFi and CeFi branches above already follow. This branch used to be
      //     if (connection) { ... .placeOrder(...).catch(() => {}); }
      // and then fell through to closeCryptocomEngineTrade UNCONDITIONALLY. So a
      // rejected close (insufficient margin, rate limit, non-zero code, 12s
      // timeout) — or simply a missing/inactive connection, which skipped the
      // order entirely — flipped the row to `closed` with fabricated P&L. The
      // brain and the prop-firm ledger then learned from that invented number,
      // while a REAL leveraged position stayed open at the venue and dropped out
      // of getOpenCryptocomEngineTrades, so nothing ever monitored or closed it
      // again. Leaving the trade OPEN means the next monitor cycle retries.
      const connection = await storage.getUserCryptocomConnections(userId)
        .then(c => c.find(x => x.id === trade.connectionId))
        .catch(() => undefined);
      if (!connection) {
        console.error(`[cryptocom-scanner] perp exit SKIPPED for trade ${trade.id} (${trade.symbol}): connection ${trade.connectionId} not found/inactive — position left OPEN`);
        await storage.createCryptocomEngineActivity({ userId, symbol: trade.symbol, decision: 'signal', strategy: trade.strategy, reasoning: `${trade.symbol}: perp EXIT SKIPPED (connection unavailable) — position still OPEN, will retry next cycle. No P&L booked.`, score: null, price: currentPrice, dailyChangePercent: null, source: 'cryptocom' }).catch(() => {});
        return;
      }
      const closeSide = trade.direction === 'long' ? 'SELL' : 'BUY';
      try {
        const service = new CryptoComService(connection.apiKey, decryptApiSecret(connection.encryptedApiSecret));
        // call() throws on HTTP failure and on any non-zero Crypto.com code, so
        // reaching the next line means the venue ACCEPTED the close order.
        // NOTE: acceptance is not proof of fill — verifying the position is gone
        // needs a positions read, which CryptoComService does not implement yet.
        // That is a separate gap; this guard only stops us booking a close the
        // venue outright rejected.
        await service.placeOrder({ instrumentName: trade.symbol, side: closeSide, quantity: trade.quantity, type: 'MARKET' });
      } catch (e: any) {
        console.error(`[cryptocom-scanner] perp exit FAILED for trade ${trade.id} (${trade.symbol}): ${e?.message ?? e} — position left OPEN`);
        await storage.createCryptocomEngineActivity({ userId, symbol: trade.symbol, decision: 'signal', strategy: trade.strategy, reasoning: `${trade.symbol}: perp EXIT FAILED (${e?.message ?? 'error'}) — position still OPEN, will retry next cycle. No P&L booked.`, score: null, price: currentPrice, dailyChangePercent: null, source: 'cryptocom' }).catch(() => {});
        return;
      }
    }
    const grossPnl = (trade.direction === 'long' ? currentPrice - trade.entryPrice : trade.entryPrice - currentPrice) * bookedQty;
    // Fix pack #5 (2026-11-26): realized P&L nets out the round-trip
    // native gas (entry + exit swaps). Missing gas data counts as 0 —
    // rows that predate gas capture are never re-scored. Kill switch
    // CRYPTO_GAS_IN_PNL=off restores the gross math.
    const gasInPnl = process.env.CRYPTO_GAS_IN_PNL !== 'off';
    const totalGasUsd = (Number((trade as any).entryGasUsd) || 0) + (Number(exitGasUsd) || 0);
    const realizedPnl = realizedPnlAfterGas(grossPnl, (trade as any).entryGasUsd, exitGasUsd, gasInPnl);
    const gasNote = gasInPnl && totalGasUsd > 0 ? ` P&L is net of $${totalGasUsd.toFixed(2)} round-trip gas.` : '';
    const closedRow = await storage.closeCryptocomEngineTrade(trade.id, { exitPrice: currentPrice, exitReason: reason, realizedPnl, exitGasUsd });
    if (!closedRow) {
      // Belt-and-braces: the claim should make this unreachable, but if the row
      // is no longer in 'closing' someone else finalised it. Do NOT run the
      // follow-up writes again — recordRealizedPnl accumulates and the brain
      // feature store has no unique key, so both would double-count.
      console.warn(`[cryptocom-scanner] trade ${trade.id} was already finalised elsewhere — skipping duplicate P&L/brain writes`);
      finished = true;
      return;
    }
    finished = true;
    await storage.createCryptocomEngineActivity({
      userId, symbol: trade.symbol, decision: 'signal', strategy: trade.strategy,
      reasoning: `${trade.symbol}: CLOSED ${bookedQty} @ ~$${currentPrice.toFixed(2)} (${reason.replace('_', ' ')}). Realized P&L: $${realizedPnl.toFixed(2)}.${closeNote}${gasNote}`,
      score: null, price: currentPrice, dailyChangePercent: null, source: 'cryptocom',
    });
    // Feed the shared prop-firm consistency ledger (no-op unless the connection
    // is flagged prop-firm) and the self-learning brain feature store.
    // Hyperliquid rows carry the hyperliquid_connections id, so they get their
    // own ledger rather than colliding with a Crypto.com connection's ids.
    try { await recordRealizedPnl(userId, trade.connectionId, trade.venue === 'hyperliquid' ? 'hyperliquid' : 'cryptocom', realizedPnl); } catch { /* non-critical */ }
    try {
      const notional = (trade.entryPrice || 0) * (bookedQty || 0);
      const returnPct = notional > 0 ? (realizedPnl / notional) * 100 : 0;
      const entered = trade.createdAt ? new Date(trade.createdAt).getTime() : Date.now();
      await recordCryptoBrainOutcome({
        userId, symbol: trade.symbol, strategy: trade.strategy || 'unknown', direction: trade.direction,
        entryConfidence: trade.entryConfidence ?? null, returnPct,
        holdingMinutes: Math.max(0, Math.round((Date.now() - entered) / 60000)), exitReason: reason, profitLoss: realizedPnl,
      });
    } catch { /* non-critical */ }
  } catch (err: any) {
    console.error(`[cryptocom-scanner] closePosition failed for trade ${trade.id}:`, err.message);
  } finally {
    // Every early return above (failed DeFi/CeFi/perp exit, unavailable
    // connection) and any thrown error lands here with finished=false, so the
    // trade goes back to 'open' and the next cycle retries it. Only a completed
    // close leaves it closed.
    if (!finished) {
      await storage.releaseCryptocomEngineTradeClaim(trade.id)
        .catch((e: any) => console.error(`[cryptocom-scanner] FAILED to release close-claim on trade ${trade.id} (${e?.message}) — stale-claim recovery will re-open it`));
    }
  }
}

// Manual close of a single open trade (from the UI "Close" button). Reuses the
// same venue-aware closePosition path as the auto TP/SL monitor — records
// realized P&L, brain outcome, and consistency ledger. Values the close at the
// latest candle close (same source the monitor uses).
export async function manualCloseCryptoTrade(userId: number, tradeId: number): Promise<{ ok: boolean; error?: string }> {
  try {
    const open = await storage.getOpenCryptocomEngineTrades(userId);
    const trade = open.find((t: any) => t.id === tradeId);
    if (!trade) return { ok: false, error: 'Trade not found or already closed' };
    // No config is threaded into this manual-close handler, so the chain has to
    // be looked up rather than assumed 'base' -- a wrong default here would
    // read the closing price from the wrong chain's pool for a DeFi position.
    const cfgForClose = await storage.getUserCryptocomEngineConfig(userId).catch(() => undefined);
    const closeChain = (cfgForClose as any)?.defiChain || 'base';
    let px = 0;
    try {
      const bars = await fetchBars(trade.symbol, '5m', 2, closeChain);
      px = bars?.[bars.length - 1]?.c ?? 0;
    } catch { /* fall through */ }
    if (!(px > 0)) return { ok: false, error: 'Could not fetch current price to close' };
    await closePosition(userId, trade, px, 'manual');
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'close failed' };
  }
}

const sessionPeakEquity = new Map<number, number>();

async function checkSafetyGates(userId: number, cfg: CryptocomEngineConfig, equity: number): Promise<{ allowed: boolean; reason?: string; riskMultiplier: number }> {
  if (cfg.maxDailyTrades > 0) {
    const count = await storage.getTodayCryptocomEngineTradeCount(userId);
    if (count >= cfg.maxDailyTrades) return { allowed: false, reason: `max daily trades (${cfg.maxDailyTrades}) reached`, riskMultiplier: 1 };
  }
  if ((cfg as any)._paper) {
    // Paper mode counts the PAPER book, not the live table (Dec 19: this
    // gate read cryptocom_engine_trades while 7 paper trades sat open over
    // a config cap of 3 — the gate never saw them). Over cap = hard block
    // here; exactly at cap passes through so openPaperTrade's locked claim
    // can evict one flat trade or stamp the block with open/cap. A failed
    // count fails OPEN at the gate only — openPaperTrade re-counts under
    // the advisory lock and is the hard authority either way.
    const cap = effectivePaperCap(cfg.maxOpenTrades);
    try {
      const { pool } = await import('../db');
      const { rows } = await pool.query(
        `SELECT count(*)::int AS n FROM crypto_paper_trades WHERE user_id=$1 AND status='open'`, [userId]);
      const open = Number(rows[0]?.n ?? 0);
      if (open > cap) return { allowed: false, reason: `paper cap block: open ${open}/${cap} — already over cap, hard block until closes bring it down (config maxOpenTrades=${cfg.maxOpenTrades})`, riskMultiplier: 1 };
    } catch { /* paper table unreadable/missing — locked insert claim still enforces */ }
  } else {
    const openTrades = await storage.getOpenCryptocomEngineTrades(userId);
    if (openTrades.length >= cfg.maxOpenTrades) return { allowed: false, reason: `max open trades (${cfg.maxOpenTrades}) reached`, riskMultiplier: 1 };
  }

  let riskMultiplier = 1;
  if (equity > 0) {
    const todayPnl = await storage.getTodayCryptocomEngineRealizedPnl(userId);
    if (cfg.dailyLossLimit > 0 && todayPnl <= -(equity * cfg.dailyLossLimit / 100)) {
      return { allowed: false, reason: `daily loss limit (${cfg.dailyLossLimit}%) reached`, riskMultiplier: 1 };
    }
    if (cfg.dailyProfitTarget > 0 && todayPnl >= (equity * cfg.dailyProfitTarget / 100)) {
      return { allowed: false, reason: `daily profit target (${cfg.dailyProfitTarget}%) already reached`, riskMultiplier: 1 };
    }
    // Fix pack #7 (2026-11-26): this peak used to live only in process
    // memory, and the engine runs as a cron (a fresh process per scan),
    // so the peak reset every run and the drawdown shield / ruin guard
    // only ever measured from one cycle's equity. The peak is now
    // persisted per user in runtime_state: loaded the first time this
    // process needs it, re-saved whenever it rises. Behavior is
    // otherwise identical (same merge rule, same thresholds).
    let peak = mergePeakEquity(null, sessionPeakEquity.get(userId), equity);
    if (!sessionPeakEquity.has(userId)) {
      try {
        const { getRuntimeStateStrict } = await import('./runtime-state');
        const stored = await getRuntimeStateStrict('crypto_peak_equity', String(userId));
        peak = mergePeakEquity(stored ? Number(stored.peak) : null, sessionPeakEquity.get(userId), equity);
      } catch { /* unreadable store → in-process peak only, as before */ }
    }
    const prevPeak = sessionPeakEquity.get(userId);
    sessionPeakEquity.set(userId, peak);
    if (prevPeak == null || peak > prevPeak) {
      void import('./runtime-state').then((m) => m.saveRuntimeState('crypto_peak_equity', String(userId), { peak, at: Date.now() })).catch(() => {});
    }
    const ddFromPeakPct = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
    if (ddFromPeakPct >= cfg.drawdownShieldThreshold) riskMultiplier = Math.min(riskMultiplier, 0.25);

    // ── Ruin Guard — hard circuit breaker (opt-in), parity with the FX/Kalshi
    // engines. Halts NEW trades once a hard daily-loss or drawdown limit (% of
    // the configured account balance) is hit, instead of merely down-sizing.
    if ((cfg as any).ruinGuardEnabled) {
      const base = cfg.accountBalance > 0 ? cfg.accountBalance : equity;
      const dailyLimitPct = (cfg as any).dailyLossLimitPct ?? 5;
      const maxDdPct = (cfg as any).maxDrawdownLimitPct ?? 10;
      if (dailyLimitPct > 0 && todayPnl <= -(base * dailyLimitPct / 100)) {
        return { allowed: false, reason: `🛑 Ruin Guard: daily P&L hit the −${dailyLimitPct}% limit — halted until next UTC day`, riskMultiplier: 1 };
      }
      if (maxDdPct > 0 && ddFromPeakPct >= maxDdPct) {
        return { allowed: false, reason: `🛑 Ruin Guard: drawdown ${ddFromPeakPct.toFixed(1)}% from peak hit the ${maxDdPct}% max-DD limit — halted until equity recovers`, riskMultiplier: 1 };
      }
    }

    if (cfg.consistencyEnforcementEnabled) {
      const history = await storage.getCryptocomEngineDailyPnlHistory(userId, cfg.consistencyPeriodDays);
      const today = new Date().toISOString().split('T')[0];
      history[today] = todayPnl;
      if (cfg.maxDailyProfitPctOfTotal > 0) {
        // Net denominator, shared formula (consistency-math.ts, Dec 15).
        const verdict = consistencyHaltVerdict(
          computeConsistency(consistencyDaysFromHistory(history), today), cfg.maxDailyProfitPctOfTotal);
        if (verdict.halt) {
          return { allowed: false, reason: `consistency rule — ${verdict.reason}`, riskMultiplier: 1 };
        }
      }
    }
  }
  return { allowed: true, riskMultiplier };
}

// ── Dual-Vote Consensus — Quant Rules Agent (trend/RSI/MACD score already
// computed) + AI Agent (real LLM second opinion). ───────────────────────────
type QuantVerdict = 'CONFIRM' | 'WATCH' | 'SKIP';
type ConsensusLabel = 'STRONG_CONFIRM' | 'STRONG_SKIP' | 'CAUTION' | 'WATCH';

function quantVerdictFromScore(score: number | null): QuantVerdict {
  if (score === null) return 'SKIP';
  if (score >= 65) return 'CONFIRM';
  if (score >= 40) return 'WATCH';
  return 'SKIP';
}

// Lightweight numeric second-opinion — used as the FALLBACK when the full SS AI
// reasoner can't run (no candles, model error, etc.). Text-from-numbers only.
async function getCryptocomAiConfirmationLite(userId: number, symbol: string, result: StrategyResult): Promise<{ confirmed: boolean; confidence: number; reasoning: string; budgetBlocked?: boolean }> {
  try {
    const { getUniversalAIClientForUser } = await import('../openai');
    const client = await getUniversalAIClientForUser(userId, { engine: true });
    const system = 'You are a disciplined crypto perpetual futures second opinion. Given a rules-based signal, decide whether you would independently confirm or skip it. Respond ONLY with JSON: {"confirmed": boolean, "confidence": number (0-100), "reasoning": string}.';
    const user = `Symbol: ${symbol}\nStrategy: ${result.strategy}\nDirection: ${result.direction}\nQuant score: ${result.score}/100\nPrice: ${result.price}\nDaily change %: ${result.dailyChangePercent}\nReasoning: ${result.reasoning}`;
    const r = await (client as any).chat.completions.create({
      model: (client as any).defaultModel || 'gpt-4o-mini',
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
      response_format: { type: 'json_object' },
      max_tokens: 300, temperature: 0.3,
    });
    const rawContent = r.choices?.[0]?.message?.content || '{}';
    const parsed = JSON.parse(rawContent);
    // Traced 2026-09-27: several consensus rows showed SKIP, confidence
    // exactly 0, and a completely BLANK reasoning -- not an error, since
    // JSON.parse succeeded, but the model's object simply omitted the
    // "reasoning" and/or "confidence" keys, and `|| ''` / `|| 0` silently
    // accepted the gap. That's indistinguishable in the log from "the model
    // reviewed this and confidence is genuinely 0" unless it's labeled.
    if (parsed.reasoning == null || parsed.confidence == null) {
      console.warn(`[cryptocom-scanner] lite confirmation for ${symbol}: model omitted ${parsed.reasoning == null ? 'reasoning' : ''}${parsed.reasoning == null && parsed.confidence == null ? ' and ' : ''}${parsed.confidence == null ? 'confidence' : ''} — raw: ${rawContent.slice(0, 200)}`);
    }
    const reasoning = parsed.reasoning != null && String(parsed.reasoning).trim()
      ? String(parsed.reasoning)
      : '(lite fallback: model returned no reasoning text)';
    return { confirmed: !!parsed.confirmed, confidence: Math.max(0, Math.min(100, Number(parsed.confidence) || 0)), reasoning };
  } catch (err: any) {
    // Propagate the budget layer's TYPED refusal (its markers ride the
    // thrown error) so the consensus layer can degrade on it; every other
    // failure keeps the plain unavailable shape it has always had.
    return { confirmed: false, confidence: 0, reasoning: `AI confirmation unavailable: ${err.message}`, ...(isBudgetRefusalError(err) ? { budgetBlocked: true } : {}) };
  }
}

// Crypto-native SS AI reasoning for the Dual-Vote Consensus gate.
//
// Used to reuse getAiVisionConfirmation() verbatim -- the FX confirmation
// function -- on the assumption a text-serialized candle/indicator prompt
// "drops in cleanly" for any asset class. Measured 2026-09-27: quant scores
// of 78-100 (CONFIRM) were paired with AI confidence 25-35 and "Confluence
// Grade D" on nearly every signal, with reasoning built entirely around
// FX/ICT concepts (order blocks, liquidity sweeps, an ICT macro window tied
// to session timing) that don't describe a 24/7 perpetuals market. Net
// effect: 0 real crypto trades over 24h+ despite plenty of 80+ quant setups.
// Replaced with getCryptoAiConfirmation() (crypto-ai-confirmation.ts) -- same
// underlying model selection/failover, a prompt built around what actually
// matters for a perpetual (trend/momentum/volume/order-flow), explicitly
// told not to reach for FX-only concepts.
async function getCryptocomAiConfirmation(userId: number, symbol: string, result: StrategyResult, chain: string): Promise<{ confirmed: boolean; confidence: number; reasoning: string; budgetBlocked?: boolean }> {
  // Priority back-off: crypto is lower priority than the FX engine and draws on
  // the same AI provider budget. When that budget is exhausted (402) or rate
  // limited (429), skip the AI confirmation (no new crypto entry this cycle) so
  // FX keeps the budget. Exits/monitoring are unaffected.
  try {
    const { shouldDeferLowPriorityAi, aiBudgetDeferReason } = await import('./ai-budget-guard');
    if (shouldDeferLowPriorityAi()) {
      return { confirmed: false, confidence: 0, reasoning: `AI review deferred — shared AI budget ${aiBudgetDeferReason()} (FX priority)` };
    }
  } catch { /* non-fatal */ }
  try {
    const bars = await fetchBars(symbol, '5m', 100, chain);
    if (!bars || bars.length < 30) return getCryptocomAiConfirmationLite(userId, symbol, result);
    const candles = convertToCandles(bars);
    const indicators = computeAllAdvancedIndicators(candles, 0, symbol, 'M5');
    const { getCryptoAiConfirmation } = await import('./crypto-ai-confirmation');
    const proposedSignal = result.direction === 'BUY' ? 'BUY' : result.direction === 'SELL' ? 'SELL' : 'NEUTRAL';
    if (proposedSignal === 'NEUTRAL') return getCryptocomAiConfirmationLite(userId, symbol, result);
    const conf = await getCryptoAiConfirmation({
      userId, symbol, strategy: result.strategy, direction: proposedSignal,
      price: result.price ?? 0, quantScore: Math.max(0, Math.min(100, result.score ?? 0)),
      quantReasoning: result.reasoning ?? '', indicators, candles,
    });
    if (conf.aiError) {
      if (conf.aiBudgetBlocked && aiBudgetDegradeEnabled()) {
        // The budget layer's typed refusal — NOT an outage. Do not fall
        // through to the lite call: it draws on the same dry pool, would
        // be refused too, and its generic "unavailable" text would bury
        // the real reason. Surface the marker; assembleConsensus degrades
        // on it. (With AI_BUDGET_DEGRADE=off this branch is skipped and
        // the legacy lite path below runs exactly as before.)
        return { confirmed: false, confidence: 0, reasoning: conf.reasoning, budgetBlocked: true };
      }
      // Same distinction fixed on the FX side: an outage is not the same as
      // the model reviewing and rejecting the setup. Fall back to the lite
      // numeric opinion rather than let the gate silently hard-block on a
      // transient provider error.
      return getCryptocomAiConfirmationLite(userId, symbol, result);
    }
    // Second opinion must agree on DIRECTION too — a confirmed long on a SELL signal is a skip.
    const dirOk = conf.aiDirection === 'NEUTRAL' || conf.aiDirection === proposedSignal;
    return {
      confirmed: conf.confirmed && dirOk,
      confidence: conf.aiConfidence,
      reasoning: `[Crypto AI${conf.modelUsed ? ` · ${conf.modelUsed}` : ''}] ${conf.reasoning}${dirOk ? '' : ` (direction mismatch: AI says ${conf.aiDirection}, signal is ${proposedSignal} — skipped)`}`,
    };
  } catch (err: any) {
    // Never hard-fail the gate on an SS AI error — fall back to the numeric opinion.
    return getCryptocomAiConfirmationLite(userId, symbol, result);
  }
}

interface ConsensusEntry {
  symbol: string; strategy: string;
  quantVerdict: QuantVerdict; quantScore: number;
  aiVerdict: 'CONFIRM' | 'SKIP'; aiConfidence: number; aiReasoning: string;
  consensus: ConsensusLabel; tradeAllowed: boolean; timestamp: string;
}

function pushConsensus(userId: number, entry: ConsensusEntry): void {
  (global as any).cryptocomEngineConsensus = (global as any).cryptocomEngineConsensus || {};
  const list: ConsensusEntry[] = (global as any).cryptocomEngineConsensus[userId] || [];
  const deduped = list.filter(e => e.symbol !== entry.symbol);
  (global as any).cryptocomEngineConsensus[userId] = [entry, ...deduped].slice(0, 20);
  // Mirror to the durable table so a server restart doesn't blank the panel
  // until the next scan cycle happens to run (fire-and-forget, non-fatal).
  import('./engine-consensus').then(({ recordEngineConsensus }) =>
    recordEngineConsensus(userId, 'cryptocom', entry)
  ).catch(() => {});
}

async function assembleConsensus(userId: number, symbol: string, result: StrategyResult, cfg: CryptocomEngineConfig): Promise<boolean> {
  // Single insertion point: EVERY consensus row, from every path this
  // function can take, passes through one of the two pushConsensus() calls
  // below -- so tagging both here covers rule-based, deferred, error,
  // truncated-salvage, lite-fallback and full-success rows alike. Answers
  // "which OS process wrote this row" with a SQL query against
  // engine_consensus_log directly, rather than needing Render's own log UI
  // (which isn't queryable from here) to prove or rule out a stale process
  // still running old code in parallel with a correctly-redeployed one.
  const procTag = ` [proc:${PROCESS_BOOT_ID}]`;
  const quantVerdict = quantVerdictFromScore(result.score);
  if (cfg.aiMode === 'rule_based') {
    const tradeAllowed = quantVerdict !== 'SKIP';
    pushConsensus(userId, {
      symbol, strategy: result.strategy, quantVerdict, quantScore: result.score ?? 0,
      aiVerdict: 'CONFIRM', aiConfidence: 0, aiReasoning: 'Rule-based mode — AI confirmation skipped.' + procTag,
      consensus: quantVerdict === 'CONFIRM' ? 'STRONG_CONFIRM' : quantVerdict === 'SKIP' ? 'STRONG_SKIP' : 'WATCH',
      tradeAllowed, timestamp: new Date().toISOString(),
    });
    return tradeAllowed;
  }
  const ai = await getCryptocomAiConfirmation(userId, symbol, result, (cfg as any).defiChain || 'base');
  const aiVerdict: 'CONFIRM' | 'SKIP' = ai.confirmed && ai.confidence >= Math.max(60, cfg.minConfidence) ? 'CONFIRM' : 'SKIP';
  let consensus: ConsensusLabel;
  if (quantVerdict === 'CONFIRM' && aiVerdict === 'CONFIRM') consensus = 'STRONG_CONFIRM';
  else if (quantVerdict === 'SKIP' && aiVerdict === 'SKIP') consensus = 'STRONG_SKIP';
  else if ((quantVerdict === 'CONFIRM' && aiVerdict === 'SKIP') || (quantVerdict === 'SKIP' && aiVerdict === 'CONFIRM')) consensus = 'CAUTION';
  else consensus = 'WATCH';
  let tradeAllowed = consensus !== 'STRONG_SKIP' && aiVerdict === 'CONFIRM';
  let aiReasoningOut = ai.reasoning || '';
  // ── AI budget degrade (2026-11-26) ──────────────────────────────────
  // The AI vote was REFUSED BY THE BUDGET LAYER (typed marker, not a
  // provider error and not a consensus throw — the PR #120 fail-closed
  // throw path in the caller is untouched). The pool caps spend, never
  // trading: the Dual-Vote "both must agree" rule binds only when the AI
  // actually voted, so the quant score decides alone here. aiVerdict
  // stays SKIP — the AI gave no confirmation and the row must not claim
  // one — while the reasoning carries the honest degraded stamp. Every
  // deterministic gate downstream (brain guards incl. promoted shadow
  // guards, cost floor, safety/risk gates) still runs unchanged.
  // AI_BUDGET_DEGRADE=off restores the block above.
  if ((ai as any).budgetBlocked === true && aiBudgetDegradeEnabled()) {
    tradeAllowed = cryptoBudgetDegradedAllowed(quantVerdict);
    // Plain voice (2026-11-26): the degraded text STANDS ALONE on the
    // consensus row — it replaces the budget error text the confirmation
    // carried ("Crypto AI confirmation error: 402 … daily AI budget
    // reached"), never appends to it.
    const _degradedText = cryptoBudgetDegradedText(quantVerdict, result.score ?? 0);
    aiReasoningOut = _degradedText;
    if (tradeAllowed) {
      // Stamp the strategy result itself: every trade record and
      // execution activity row downstream is built from result.reasoning,
      // so the degraded approval reads honestly wherever it lands.
      result.reasoning = `${result.reasoning || ''} ${_degradedText}`.trim();
    }
  }
  // Tag even a blank/empty ai.reasoning -- the tag itself is never empty, so a
  // truly-blank-except-for-the-tag row is now unambiguous proof of which
  // process produced it, instead of an untraceable empty string.
  pushConsensus(userId, { symbol, strategy: result.strategy, quantVerdict, quantScore: result.score ?? 0, aiVerdict, aiConfidence: ai.confidence, aiReasoning: aiReasoningOut + procTag, consensus, tradeAllowed, timestamp: new Date().toISOString() });
  return tradeAllowed;
}

// ══════════════════════════════════════════════════════════════════════════
// Execution
// ══════════════════════════════════════════════════════════════════════════

// ── Multi-venue fan-out wrapper ──────────────────────────────────────────────
// When multiVenueEnabled is on, one confirmed signal fires on EVERY connected +
// enabled rail at once — Crypto.com perps + DeFi hot wallet + any connected CeFi
// spot exchange — instead of only the single executionVenue. Each rail runs
// independently (its own gate/size/execute + activity log); one failing never
// blocks the others. Perps take long AND short; DeFi/spot take the long side
// only (shorts are skipped there). Off = legacy single-venue routing, unchanged.
async function executeSignal(service: CryptoComService, connection: CryptocomConnection, userId: number, symbol: string, result: StrategyResult, cfg: CryptocomEngineConfig): Promise<void> {
  if (!result.direction || !result.price) return;
  // Paper mode: one route only — the DeFi branch, which records a paper trade
  // before any wallet/gas/swap code. No other rail ever runs in paper mode.
  if ((cfg as any)._paperOn) {
    const paperCfg = { ...cfg, executionVenue: 'defi', defiAutoTradeEnabled: true, cefiAutoTradeEnabled: false, multiVenueEnabled: false, _paper: true } as any;
    return executeSignalSingle(service, connection, userId, symbol, result, paperCfg);
  }
  if (!(cfg as any).multiVenueEnabled) {
    return executeSignalSingle(service, connection, userId, symbol, result, cfg);
  }

  const arms: Array<{ venue: string; label: string }> = [];
  // Perps — always in the fan-out when the Crypto.com connection is live.
  if (connection) arms.push({ venue: 'cryptocom', label: 'perps' });
  // DeFi hot wallet — only when explicitly enabled (a funded burner + ZEROX key).
  if ((cfg as any).defiAutoTradeEnabled) arms.push({ venue: 'defi', label: 'DeFi' });
  // Hyperliquid perps — only when a connection exists with auto-trade switched on.
  try {
    const { getHyperliquidConnection } = await import('./hyperliquid-executor');
    const hlc = await getHyperliquidConnection(userId);
    if (hlc?.autoTradeEnabled) arms.push({ venue: 'hyperliquid', label: 'Hyperliquid' });
  } catch { /* detection best-effort */ }
  // CeFi spot — every connected exchange, so a newly-connected wallet auto-joins.
  if ((cfg as any).cefiAutoTradeEnabled) {
    try {
      const { pool } = await import('../db');
      for (const [tbl, v] of [['coinbase_connections', 'coinbase'], ['kraken_connections', 'kraken'], ['gemini_connections', 'gemini']] as const) {
        const r = await pool.query(`SELECT 1 FROM ${tbl} WHERE user_id=$1 AND is_active=true LIMIT 1`, [userId]).catch(() => null);
        if (r && r.rows.length) arms.push({ venue: v, label: v });
      }
    } catch { /* spot detection best-effort */ }
  }

  for (const arm of arms) {
    // Clone the config with this arm's venue forced, and the OTHER rails' flags
    // cleared, so executeSignalSingle routes cleanly into exactly one branch.
    const armCfg = {
      ...cfg,
      executionVenue: arm.venue,
      defiAutoTradeEnabled: arm.venue === 'defi',
      cefiAutoTradeEnabled: arm.venue !== 'defi' && arm.venue !== 'cryptocom' && arm.venue !== 'hyperliquid',
    } as CryptocomEngineConfig;
    await executeSignalSingle(service, connection, userId, symbol, result, armCfg)
      .catch((e: any) => console.error(`[cryptocom-scanner] fan-out ${arm.label} failed for ${symbol}:`, e?.message ?? e));
  }
}

async function executeSignalSingle(service: CryptoComService, connection: CryptocomConnection, userId: number, symbol: string, result: StrategyResult, cfg: CryptocomEngineConfig): Promise<void> {
  if (!result.direction || !result.price) return;

  const venue = (cfg as any).executionVenue as string;

  // ── Hyperliquid perps — long AND short, fill-confirmed, exchange-side stop ──
  if (venue === 'hyperliquid') {
    const act = (decision: Decision, reasoning: string) => storage.createCryptocomEngineActivity({ userId, symbol, decision, strategy: result.strategy, reasoning, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' }).catch(() => {});
    try {
      const hlx = await import('./hyperliquid-executor');
      const equity = (await hlx.hlAccountValue(userId).catch(() => null)) ?? 0;
      if (!(equity > 0)) { await act('skipped', `${symbol}: couldn't read the Hyperliquid account value — skipping entry.`); return; }
      const gateH = await checkSafetyGates(userId, cfg, equity);
      if (!gateH.allowed) { await act('skipped', `${symbol}: signal confirmed, but execution blocked — ${gateH.reason}.`); return; }
      const r = await hlx.hyperliquidEntry(userId, symbol, result.direction, gateH.riskMultiplier);
      if (!r.ok) {
        await act(r.skipped ? 'skipped' : 'error', `${symbol}: Hyperliquid entry ${r.skipped ? 'skipped' : 'failed'} — ${r.reason}.`);
        return;
      }
      const dir = result.direction === 'BUY' ? 'long' : 'short';
      await storage.createCryptocomEngineTrade({
        userId, connectionId: r.connectionId!, venue: 'hyperliquid', symbol: hlx.HL_PREFIX + r.coin, strategy: result.strategy,
        direction: dir, quantity: r.qty!, entryPrice: r.entryPrice!, stopLoss: r.stopLoss!, takeProfit: r.takeProfit!,
        entryOrderId: r.orderId ?? '', entryReasoning: result.reasoning, status: 'open',
      } as any);
      await act('signal', `${symbol}: EXECUTED on Hyperliquid${r.testnet ? ' TESTNET' : ''} — ${dir} ${r.qty} ${r.coin} (~$${(r.notionalUsd ?? 0).toFixed(0)}) @ $${r.entryPrice!.toFixed(4)}. SL $${r.stopLoss!.toFixed(4)} ${r.stopPlaced ? '(on exchange)' : '(⚠ engine-only — exchange stop failed)'} / TP $${r.takeProfit!.toFixed(4)}. ${result.reasoning}`);
    } catch (err: any) {
      await act('error', `${symbol}: Hyperliquid order error: ${err?.message ?? err}`);
    }
    return;
  }

  // ── DeFi hot-wallet routing (Phase B) — unattended on-chain 0x swaps ────────
  // When the engine is set to the DeFi venue AND defiAutoTradeEnabled is on, route
  // BUY signals as USDC->token swaps signed by the burner hot wallet. Long-only.
  if (venue === 'defi' && (cfg as any).defiAutoTradeEnabled) {
    if (result.direction !== 'BUY' && !(cfg as any)._paper) {
      await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'skipped', strategy: result.strategy, reasoning: `${symbol}: DeFi swaps are long-only — SELL/short signals aren't traded on-chain.`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' });
      return;
    }
    const gateD = await checkSafetyGates(userId, cfg, cfg.accountBalance);
    if (!gateD.allowed) {
      await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'skipped', strategy: result.strategy, reasoning: `${symbol}: signal confirmed, but execution blocked — ${gateD.reason}.`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' });
      return;
    }
    const chain = (cfg as any).defiChain || 'base';
    const slip = (cfg as any).defiSlippageBps ?? 100;
    // ── Shadow → live go-live toggle (2026-11-15) ─────────────────────────
    // A strategy trades real money on this arm only while its owner has
    // its go-live toggle ON (shadow-live-toggles.ts; the flip re-verified
    // the strategy's shadow record against the proof bar at flip time).
    // Paper is practice and is never blocked. Kill switch
    // CRYPTO_LIVE_TOGGLE=off bypasses this consult entirely — the arm
    // then runs on its existing switches, exactly as before. The consult
    // never throws; an unreadable toggle store means NOT live.
    if (!(cfg as any)._paper) {
      const toggles = await import('./shadow-live-toggles').catch(() => null);
      if (toggles && !(await toggles.isCryptoStrategyLiveEnabled(userId, result.strategy))) {
        await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'skipped', strategy: result.strategy, reasoning: `${symbol}: ${result.strategy} isn't switched live — a strategy trades real money on the DeFi hot wallet only while its go-live toggle is ON (Guards & Trails → "Crypto strategies — go live"). Its shadow record keeps building either way.`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' }).catch(() => {});
        return;
      }
    }
    // ── Promoted crypto shadow lessons (2026-11-15) ────────────────────────
    // A shadow 'avoid' bucket the owner promoted into a live guard blocks
    // matching hot-wallet entries BEFORE any sizing or swap work. The
    // bucket context is built exactly as the shadow lane builds it
    // (crypto-shadow.ts bucketsOf over the same fields), so a promoted
    // bucket means the same thing on both sides of the bridge. Paper is
    // practice and is never blocked — it keeps generating the evidence.
    // Kill switch CRYPTO_SHADOW_PROMOTIONS=off (inside the consult).
    // Consult ERRORS fail CLOSED (crypto fix pack #2, 2026-11-26): a
    // guard the owner promoted must never silently waive itself because
    // a read threw — the entry is skipped with a logged reason instead.
    // Kill switch CRYPTO_PROMOTION_FAIL_CLOSED=off restores fail-open.
    if (!(cfg as any)._paper) {
      try {
        const promo = await import('./crypto-shadow-promotions');
        if (await promo.hasActiveCryptoPromotion(userId, result.strategy)) {
          const { bucketsOf, oldestFirst, trendOf, pctChange } = await import('./crypto-shadow');
          const { buyShare } = await import('./crypto-ports');
          const discP0 = getDefiUniverseEntry(symbol, chain);
          const ax0 = result.price ? await h1Atr(symbol, chain).catch(() => null) : null;
          const bars0 = ax0 ? oldestFirst(ax0.bars) : [];
          const closes0 = bars0.map((b) => b.c);
          const h4Closes0 = closes0.filter((_, i) => (closes0.length - 1 - i) % 4 === 0);
          const h4Trend0 = trendOf(h4Closes0, 5, 10);
          const btc0 = await h1Atr('CBBTC', chain).catch(() => null);
          const fl0 = discP0?.flow;
          const created0 = fl0?.poolCreatedAt ? new Date(fl0.poolCreatedAt).getTime() : NaN;
          const ctx0 = {
            hour_utc: new Date().getUTCHours(),
            liquidity_usd: discP0?.liquidityUsd ?? null,
            change_24h: bars0.length ? pctChange(bars0, 24) : null,
            atr_pct: ax0 && result.price ? (ax0.atr / result.price) * 100 : null,
            htf_aligned: h4Trend0 == null ? null : h4Trend0 === 'BULLISH',
            btc_change_24h: btc0 ? pctChange(oldestFirst(btc0.bars), 24) : null,
            direction: 'long',
            buy_share_h1: fl0 ? buyShare(fl0.h1) : null,
            txns_h1: fl0 ? fl0.h1.buys + fl0.h1.sells : null,
            market_cap_usd: fl0 ? (fl0.marketCapUsd ?? fl0.fdvUsd) : null,
            token_age_hours: Number.isFinite(created0) ? (Date.now() - created0) / 3_600_000 : null,
          };
          const hit = await promo.checkCryptoPromotion(userId, result.strategy, bucketsOf(ctx0));
          if (hit) {
            const { logShadowLessonBlock } = await import('./shadow-lesson-gate');
            void logShadowLessonBlock({
              lane: 'crypto_promotion', userId, strategyKey: result.strategy,
              bucket: hit.dim === 'all' ? 'strategy (all)' : `${hit.dim} ${hit.bucket}`,
              n: hit.n, winRate: hit.winRate, medianPct: hit.medianNet,
              reason: `live DeFi entry blocked by promoted shadow lesson: bucket verdict 'avoid' at promotion (n=${hit.n}, median net ${hit.medianNet.toFixed(2)}% over the rolling 60 days)`,
            });
            await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'skipped', strategy: result.strategy, reasoning: `${symbol}: 🛡️ entry blocked by a promoted shadow lesson — ${result.strategy} ${hit.dim === 'all' ? '(the whole strategy)' : `when ${hit.dim} is "${hit.bucket}"`} lost a median ${hit.medianNet.toFixed(1)}% across ${hit.n} shadow trades. You made this a guard on the Guards & Trails page; retire it there any time.`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' }).catch(() => {});
            return;
          }
        }
      } catch (promoErr: any) {
        if (promotionErrorSkipsEntry()) {
          await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'skipped', strategy: result.strategy, reasoning: `${symbol}: promoted-guard check FAILED (${promoErr?.message ?? promoErr}) — entry skipped rather than traded without the guards you promoted on Guards & Trails (fail-closed).`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' }).catch(() => {});
          return;
        }
        /* kill switch off: promoted shadow guards fail open, as before */
      }
    }
    // Paper mode sizes from the paper balance (CRYPTO_PAPER_SIZE_PCT, 2%) so a
    // tiny real defiNotionalUsd (e.g. $3) doesn't push every ATR-widened paper
    // entry under the minimum. The real DeFi setting is untouched.
    const _baseN = (cfg as any)._paper
      ? Math.max(5, Number((cfg as any)._paperBalance || 1000) * Number(process.env.CRYPTO_PAPER_SIZE_PCT ?? 2) / 100)
      : Math.max(1, (cfg as any).defiNotionalUsd ?? 25);
    let notionalD = _baseN * (gateD.riskMultiplier < 1 ? gateD.riskMultiplier : 1);
    // Trend profile: stop at least CRYPTO_SL_ATR_MULT x H1 ATR (thin tokens
    // wick through tight % stops); when that widens the stop, the dollar size
    // shrinks by the same ratio so the money at risk does not grow. Target is
    // kept at >= CRYPTO_MIN_RR x the stop.
    let slPctD = Number((cfg as any).cefiStopLossPct ?? 2), tpPctD = Number((cfg as any).cefiTakeProfitPct ?? 3);
    let _sizeNote = '';
    {
      const ax = result.price ? await h1Atr(symbol, chain) : null;
      if (ax && result.price && ax.atr > 0) {
        const atrPct = (ax.atr * CRYPTO_SL_ATR_MULT / result.price) * 100;
        if (atrPct > slPctD) {
          const scale = slPctD / atrPct;
          notionalD = Math.max(1, notionalD * scale);
          _sizeNote = ` Stop widened ${slPctD.toFixed(1)}% → ${atrPct.toFixed(1)}% (${CRYPTO_SL_ATR_MULT}× H1 ATR), size cut to ${(scale * 100).toFixed(0)}% so the risk is unchanged.`;
          slPctD = atrPct;
        }
      }
      tpPctD = Math.max(tpPctD, slPctD * CRYPTO_MIN_RR);
      // Paper (2026-11-07): levels from the token's own volatility instead of
      // the flat config %: stop = CRYPTO_SL_ATR_MULT x H1 ATR clamped to
      // CRYPTO_PAPER_SL_MIN..MAX (1.5..12%), target = CRYPTO_MIN_RR x stop.
      // Size scales so the dollar risk matches the configured stop. Live
      // swaps keep the logic above. CRYPTO_ATR_LEVELS=off restores it.
      if ((cfg as any)._paper && process.env.CRYPTO_ATR_LEVELS !== 'off' && ax && result.price && ax.atr > 0) {
        const cfgSl = Number((cfg as any).cefiStopLossPct ?? 2);
        const lo = Number(process.env.CRYPTO_PAPER_SL_MIN ?? 1.5), hi = Number(process.env.CRYPTO_PAPER_SL_MAX ?? 12);
        const atrSl = Math.min(hi, Math.max(lo, (ax.atr * CRYPTO_SL_ATR_MULT / result.price) * 100));
        notionalD = Math.max(1, _baseN * (gateD.riskMultiplier < 1 ? gateD.riskMultiplier : 1) * Math.min(1, cfgSl / atrSl));
        slPctD = atrSl;
        tpPctD = atrSl * CRYPTO_MIN_RR;
        _sizeNote = ` ATR levels: stop ${atrSl.toFixed(1)}% (${CRYPTO_SL_ATR_MULT}x H1 ATR), target ${tpPctD.toFixed(1)}%.`;
      }
    }
    // A swap this small is eaten by gas + slippage and still takes a slot.
    {
      const minN = Number(process.env.CRYPTO_MIN_NOTIONAL_USD ?? 3);
      if (notionalD < minN) {
        await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'skipped', strategy: result.strategy, reasoning: `${symbol}: entry skipped — ATR stop ${slPctD.toFixed(1)}% would cut the size to $${notionalD.toFixed(2)}, below the $${minN} minimum (too volatile for this account size).`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' }).catch(() => {});
        return;
      }
    }
    // ── Paper entry: record at the live pool price, no wallet / gas / swap ──
    if ((cfg as any)._paper) {
      const discP = getDefiUniverseEntry(symbol, chain);
      const { openPaperTrade } = await import('./crypto-paper');
      const pr = await openPaperTrade({
        userId, symbol, chain, tokenAddress: discP?.address ?? null, poolAddress: discP?.poolAddress ?? null,
        strategy: result.strategy, score: result.score ?? null, entry: result.price, slPct: slPctD, tpPct: tpPctD,
        notionalUsd: notionalD, slippageBps: slip, reasoning: result.reasoning,
        liquidityUsd: discP?.liquidityUsd ?? null,
        direction: result.direction === 'SELL' ? 'short' : 'long',
        maxOpenTrades: cfg.maxOpenTrades,
      }).catch((e: any) => ({ ok: false, reason: e?.message ?? String(e) } as any));
      // Cap blocks stamp open/cap on the entry-truth heartbeat too — the
      // activity row below names it, the stamp keeps it visible on health.
      if ((pr as any).capBlocked) await stampEntryTruth(`paper_cap_block open ${(pr as any).openCount}/${(pr as any).cap} shadow ${(pr as any).shadowOpenCount ?? '?'}`);
      await storage.createCryptocomEngineActivity({
        userId, symbol, decision: pr.ok ? 'signal' : 'skipped', strategy: result.strategy,
        reasoning: pr.ok
          ? `${symbol}: 📝 PAPER entry — ${result.direction === 'SELL' ? 'SHORT (paper only — Base spot is buy-only)' : 'BUY'} ~$${notionalD.toFixed(2)} @ $${result.price} (SL ${result.direction === 'SELL' ? '+' : '-'}${slPctD.toFixed(1)}% / TP ${result.direction === 'SELL' ? '-' : '+'}${tpPctD.toFixed(1)}%).${_sizeNote} No wallet used. ${result.reasoning ?? ''}`
          : `${symbol}: paper entry skipped — ${pr.reason}.`,
        score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom',
      }).catch(() => {});
      return;
    }
    try {
      const { defiEntryBuy } = await import('./defi-executor'); // lazy — loads ethers only on a real DeFi entry
      // Pass the discovered CONTRACT ADDRESS, not the ticker. resolveToken takes
      // an address verbatim, which removes symbol collisions entirely — several
      // unrelated Base tokens share tickers with major assets, and buying the
      // wrong contract is unrecoverable.
      const disc = getDefiUniverseEntry(symbol, chain);

      // ── Gas budget: entries only when exits are covered ──────────────────
      {
        let g = _gasStatus.get(userId);
        if (!g || Date.now() - g.at > 10 * 60_000) {
          const { manageGas } = await import('./defi-gas');
          const openN = (await storage.getOpenCryptocomEngineTrades(userId).catch(() => [] as any[])).filter((t: any) => t.venue === 'defi').length;
          const st = await manageGas(userId, chain, openN);
          if (st.ok) { g = { entriesAllowed: st.entriesAllowed, reason: st.reason, at: Date.now() }; _gasStatus.set(userId, g); }
        }
        if (g && !g.entriesAllowed) {
          await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'skipped', strategy: result.strategy, reasoning: `${symbol}: entry held — ⛽ ${g.reason}. Remaining gas is reserved for exits.`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' }).catch(() => {});
          return;
        }
      }

      // One position per token. Nothing stopped a re-entry into a token already
      // held: on 2026-10-04 the engine re-bought POD, AERO, WETH and MORPHO while
      // holding them (10 attempts in 11h). With USDC available that would have
      // stacked several positions on one coin. Fails closed on a DB error.
      {
        const { pool } = await import('../db');
        const held = await pool.query(
          `SELECT 1 FROM cryptocom_engine_trades
            WHERE user_id=$1 AND venue='defi' AND status IN ('open','closing')
              AND (symbol=$2 OR ($3::text IS NOT NULL AND lower(token_address)=lower($3::text)))
            LIMIT 1`,
          [userId, symbol, disc?.address ?? null],
        ).catch(() => null);
        if (!held || held.rows.length) {
          await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'skipped', strategy: result.strategy, reasoning: held ? `${symbol}: already holding an open DeFi position in this token — not adding another.` : `${symbol}: couldn't verify existing positions — skipping entry to be safe.`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' });
          return;
        }
      }
      // ── Rotation: free capital from the most stagnant position ───────────
      // When a strong signal can't be funded, sell the position that has
      // gone nowhere longest (>= CRYPTO_ROTATE_AFTER_HOURS, |move| <
      // CRYPTO_ROTATE_FLAT_PCT, and NOT still in an H1+H4 uptrend), then
      // buy the new one. CRYPTO_ROTATE=off disables.
      if (process.env.CRYPTO_ROTATE !== 'off' && (result.score ?? 0) >= ROTATE_MIN_SCORE()) {
        try {
          const { hotWalletUsdc } = await import('./defi-gas');
          const usdc = await hotWalletUsdc(userId, chain);
          // Only rotate into something we can actually buy, at most once an hour.
          let _rotOk = usdc != null && usdc < notionalD;
          if (_rotOk) {
            const { isTokenTradeable } = await import('./defi-swap');
            _rotOk = await isTokenTradeable(chain, disc?.address ?? symbol).catch(() => false);
          }
          if (_rotOk) {
            const { getRuntimeStateStrict } = await import('./runtime-state');
            const last = await getRuntimeStateStrict('crypto_rotation', String(userId)).catch(() => ({ at: Date.now() })); // unreadable → don't rotate
            if (last && Date.now() - Number(last.at) < 3_600_000) _rotOk = false;
          }
          if (_rotOk && usdc != null) {
            const { getDefiPrice } = await import('./defi-market-data');
            const open = (await storage.getOpenCryptocomEngineTrades(userId)).filter((t: any) => t.venue === 'defi' && t.symbol !== symbol);
            const cands: Array<{ t: any; px: number; move: number; ageH: number }> = [];
            for (const t of open) {
              const ageH = (Date.now() - new Date((t as any).createdAt ?? 0).getTime()) / 3_600_000;
              if (!(ageH >= ROTATE_AFTER_H())) continue;
              const px = (t as any).poolAddress ? ((await getDefiPrice(chain, (t as any).poolAddress).catch(() => null)) ?? 0) : 0;
              if (!(px > 0) || !(t.entryPrice > 0)) continue;
              const move = ((px - t.entryPrice) / t.entryPrice) * 100;
              if (Math.abs(move) >= ROTATE_FLAT_PCT()) continue;
              const [t1, t4] = await Promise.all([tfTrend(t.symbol, '1h', chain, (t as any).poolAddress), tfTrend(t.symbol, '4h', chain, (t as any).poolAddress)]);
              if (t1 === 'BULLISH' && t4 === 'BULLISH') continue; // still trending its way — keep it
              cands.push({ t, px, move, ageH });
            }
            cands.sort((a, b) => Math.abs(a.move) - Math.abs(b.move) || b.ageH - a.ageH);
            // The sale must actually cover the shortfall (2% haircut for
            // slippage/fees) — never sell just to leave the cash idle.
            const pick = cands.find((c) => usdc + Number(c.t.quantity || 0) * c.px * 0.98 >= notionalD);
            if (pick) {
              const { saveRuntimeState } = await import('./runtime-state');
              saveRuntimeState('crypto_rotation', String(userId), { at: Date.now(), sold: pick.t.symbol, for: symbol });
              await storage.createCryptocomEngineActivity({ userId, symbol: pick.t.symbol, decision: 'exit', strategy: pick.t.strategy, reasoning: `${pick.t.symbol}: ROTATION — open ${pick.ageH.toFixed(0)}h, only ${pick.move >= 0 ? '+' : ''}${pick.move.toFixed(2)}% and no H1+H4 uptrend; selling to fund ${symbol} (score ${result.score}, $${usdc.toFixed(2)} USDC < $${notionalD.toFixed(2)} needed).`, score: null, price: pick.px, dailyChangePercent: null, source: 'cryptocom' }).catch(() => {});
              await closePosition(userId, pick.t, pick.px, 'rotation');
              const after = await hotWalletUsdc(userId, chain);
              if (after == null || after < notionalD) {
                await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'skipped', strategy: result.strategy, reasoning: `${symbol}: rotation sale did not free enough USDC yet ($${(after ?? 0).toFixed(2)}) — entry deferred.`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' }).catch(() => {});
                return;
              }
            }
          }
        } catch (e: any) {
          console.error('[cryptocom-scanner] rotation check failed (non-fatal):', e?.message || e);
        }
      }

      // ── Live cost floor (crypto fix pack #3, 2026-11-26) ──────────────
      // The shadow lane refuses entries whose stop is closer than
      // CRYPTO_PAPER_COST_FLOOR_MULT × the modeled round-trip cost
      // (crypto-shadow.ts) — a trade that cannot outrun its own fees is
      // skipped before it costs anything. The live path never had the
      // check. Same cost model (paper-costs), same multiplier env, so the
      // two lanes judge cost identically. Kill switch
      // CRYPTO_LIVE_COST_FLOOR=off.
      if (process.env.CRYPTO_LIVE_COST_FLOOR !== 'off') {
        const { estimateCryptoRoundTripBps } = await import('./paper-costs');
        const rtBps = estimateCryptoRoundTripBps({ notionalUsd: notionalD, liquidityUsd: disc?.liquidityUsd, slippageCapBps: slip }).roundTripBps;
        const mult = Number(process.env.CRYPTO_PAPER_COST_FLOOR_MULT ?? 3);
        const floor = evaluateCostFloor({ stopPct: slPctD, roundTripBps: rtBps, mult, notionalUsd: notionalD });
        if (!floor.pass) {
          await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'skipped', strategy: result.strategy, reasoning: `${symbol}: cost floor: stop $${floor.stopUsd.toFixed(2)} < ${mult}× round-trip cost $${floor.floorUsd.toFixed(2)} (modeled round trip $${floor.roundTripCostUsd.toFixed(2)} on a $${notionalD.toFixed(2)} trade) — the trade cannot outrun its own fees, so it is skipped.`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' }).catch(() => {});
          return;
        }
      }

      // Hand over the price we already have: discovery's pool price, else the
      // price the strategy computed from the same on-chain candles. Without it
      // the executor asks a CEX for a contract address and gets nothing.
      const r = await defiEntryBuy(userId, chain, disc?.address ?? symbol, notionalD, slip, disc?.priceUsd ?? result.price ?? undefined);
      if (!r.ok) {
        // BROADCAST but unconfirmed is NOT a failure. The transaction is live
        // and will almost certainly land, so recording nothing is the one
        // genuinely unsafe option: on 2026-09-21 that spent $8 and left ZEN and
        // CBBTC in the wallet with no trade row, no stop, and nothing watching
        // them. Record it OPEN with the expected size — reconcileOpenQuantities
        // corrects it from the wallet next cycle, or parks it if it never landed.
        if ((r as any).pending && r.txHash) {
          const slP = r.entryPrice * (1 - slPctD / 100);
          const tpP = r.entryPrice * (1 + tpPctD / 100);
          await storage.createCryptocomEngineTrade({
            userId, connectionId: connection?.id ?? 0, venue: 'defi', symbol, strategy: result.strategy,
            direction: 'long', quantity: r.qtyBase, entryPrice: r.entryPrice, stopLoss: slP, takeProfit: tpP,
            entryOrderId: r.txHash, entryReasoning: `UNCONFIRMED at entry: ${r.reason}. Recorded so the position is monitored; quantity reconciled from the wallet next cycle.`,
            status: 'open', tokenAddress: disc?.address ?? null, poolAddress: disc?.poolAddress ?? null,
            entryGasUsd: (r as any).gasUsd ?? null,
          } as any);
          await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'signal', strategy: result.strategy, reasoning: `${symbol}: entry BROADCAST but unconfirmed (tx ${r.txHash.slice(0, 12)}…) — recorded OPEN so it is monitored rather than abandoned; quantity will be reconciled from the wallet.`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' }).catch(() => {});
          return;
        }
        const _isSkip = !!r.reason && (r.reason.includes("can't trade") || r.reason.startsWith('skipped'));
        await storage.createCryptocomEngineActivity({ userId, symbol, decision: _isSkip ? 'skipped' : 'error', strategy: result.strategy, reasoning: `${symbol}: DeFi swap entry ${_isSkip ? 'skipped' : 'failed'} — ${r.reason}.`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' });
        return;
      }
      const tp = r.entryPrice * (1 + tpPctD / 100);
      const sl = r.entryPrice * (1 - slPctD / 100);
      await storage.createCryptocomEngineTrade({
        userId, connectionId: connection?.id ?? 0, venue: 'defi', symbol, strategy: result.strategy,
        direction: 'long', quantity: r.qtyBase, entryPrice: r.entryPrice, stopLoss: sl, takeProfit: tp,
        entryOrderId: r.txHash ?? '', entryReasoning: result.reasoning, status: 'open',
        // Pin the contract and its price source to the trade. Discovery is a
        // moving window; a token that falls out of it must still be priceable
        // and sellable.
        tokenAddress: disc?.address ?? null, poolAddress: disc?.poolAddress ?? null,
        entryGasUsd: (r as any).gasUsd ?? null,
      } as any);
      await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'signal', strategy: result.strategy, reasoning: `${symbol}: EXECUTED on DeFi (${chain}) — swapped ~$${notionalD.toFixed(0)} USDC → ${r.qtyBase} ${r.token} @ ~$${r.entryPrice.toFixed(2)}. TP +${tpPctD.toFixed(1)}% / SL -${slPctD.toFixed(1)}%.${_sizeNote} tx ${r.txHash?.slice(0, 12) ?? ''}… ${result.reasoning}`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' });
    } catch (err: any) {
      await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'error', strategy: result.strategy, reasoning: `${symbol}: DeFi swap error: ${err.message}`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' });
    }
    return;
  }

  // ── CeFi spot routing (Coinbase / Kraken / Gemini) ─────────────────────────
  // When the engine is set to a spot venue AND CeFi auto-trade is explicitly on,
  // route the signal there instead of Crypto.com perps. Spot is long-only.
  if (venue && venue !== 'cryptocom' && venue !== 'defi' && (cfg as any).cefiAutoTradeEnabled) {
    if (result.direction !== 'BUY') {
      await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'skipped', strategy: result.strategy, reasoning: `${symbol}: ${venue} is spot (long-only) — SELL/short signals aren't traded on this venue.`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' });
      return;
    }
    // Respect max-open + daily caps via the same gate (equity=configured balance).
    const gateC = await checkSafetyGates(userId, cfg, cfg.accountBalance);
    if (!gateC.allowed) {
      await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'skipped', strategy: result.strategy, reasoning: `${symbol}: signal confirmed, but execution blocked — ${gateC.reason}.`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' });
      return;
    }
    const base = baseCoin(symbol);
    const notional = Math.max(1, (cfg as any).cefiNotionalUsd ?? 25) * (gateC.riskMultiplier < 1 ? gateC.riskMultiplier : 1);
    try {
      const r = await cefiEntryBuy(userId, venue as CefiVenue, base, notional);
      if (!r.ok) {
        await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'error', strategy: result.strategy, reasoning: `${symbol}: ${venue} spot entry failed — ${r.reason}.`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' });
        return;
      }
      await storage.createCryptocomEngineTrade({
        userId, connectionId: connection?.id ?? 0, venue, symbol: r.venueSymbol, strategy: result.strategy,
        direction: 'long', quantity: r.qtyBase, entryPrice: r.entryPrice,
        stopLoss: r.entryPrice * (1 - ((cfg as any).cefiStopLossPct ?? 2) / 100),
        takeProfit: r.entryPrice * (1 + ((cfg as any).cefiTakeProfitPct ?? 3) / 100),
        entryOrderId: r.orderId, entryReasoning: result.reasoning, status: 'open',
      } as any);
      await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'signal', strategy: result.strategy, reasoning: `${symbol}: EXECUTED on ${venue.toUpperCase()} — spot BUY ${r.qtyBase} ${base} (~$${notional.toFixed(0)}) @ ~$${r.entryPrice.toFixed(2)}. TP +${(cfg as any).cefiTakeProfitPct ?? 3}% / SL -${(cfg as any).cefiStopLossPct ?? 2}%. ${result.reasoning}`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' });
    } catch (err: any) {
      await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'error', strategy: result.strategy, reasoning: `${symbol}: ${venue} spot order error: ${err.message}`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' });
    }
    return;
  }

  let account;
  try {
    account = await service.getAccountInfo();
  } catch (err: any) {
    await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'error', strategy: result.strategy, reasoning: `${symbol}: couldn't fetch account info: ${err.message}`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' });
    return;
  }

  const gateEquity = account.equity > 0 ? account.equity : cfg.accountBalance;
  const gate = await checkSafetyGates(userId, cfg, gateEquity);
  if (!gate.allowed) {
    await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'skipped', strategy: result.strategy, reasoning: `${symbol}: signal confirmed, but execution blocked — ${gate.reason}.`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' });
    return;
  }

  const sizingCfg = gate.riskMultiplier < 1 ? { ...cfg, riskPerTrade: cfg.riskPerTrade * gate.riskMultiplier } : cfg;
  // Size off the SAME equity the safety gate used (gateEquity), which falls back
  // to the configured accountBalance when the live margin wallet reads 0. Passing
  // raw account.equity here meant a 0-equity derivatives wallet (funds in spot /
  // unfunded margin side) passed the gate but sized to 0 → signal skipped, never
  // traded. This is the "detecting signals but never executing" trap.
  const { quantity, reasoning: sizingReasoning } = await computeCryptocomQuantity(userId, sizingCfg, gateEquity, result.price, symbol);
  if (quantity <= 0) {
    await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'skipped', strategy: result.strategy, reasoning: `${symbol}: signal confirmed, but sizing produced 0 quantity.`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' });
    return;
  }

  const atrDistance = Math.max(result.price * 0.01, result.price * 0.005); // ~1% stop distance proxy
  const stopLoss = result.direction === 'BUY' ? result.price - atrDistance : result.price + atrDistance;
  const takeProfit = result.direction === 'BUY' ? result.price + atrDistance * 2 : result.price - atrDistance * 2;

  let order;
  try {
    order = await service.placeOrder({ instrumentName: symbol, side: result.direction, quantity, type: 'MARKET' });
  } catch (err: any) {
    await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'error', strategy: result.strategy, reasoning: `${symbol}: order failed: ${err.message}`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' });
    return;
  }

  await storage.createCryptocomEngineTrade({
    userId, connectionId: connection.id, symbol, strategy: result.strategy,
    direction: result.direction === 'BUY' ? 'long' : 'short', quantity,
    entryPrice: result.price, stopLoss, takeProfit,
    entryOrderId: order.orderId, entryReasoning: result.reasoning, status: 'open',
  });

  await storage.createCryptocomEngineActivity({
    userId, symbol, decision: 'signal', strategy: result.strategy,
    reasoning: `${symbol}: EXECUTED — ${result.direction === 'BUY' ? 'long' : 'short'} ${quantity} @ ~$${result.price.toFixed(2)}. ${result.reasoning}${sizingReasoning ? ` ${sizingReasoning}` : ''}`,
    score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom',
  });
}

// ══════════════════════════════════════════════════════════════════════════
// Main scan loop — same manual-Start/DB-restore pattern as every other
// engine in this app (no auto-start for users who've never clicked Start).
// ══════════════════════════════════════════════════════════════════════════

async function scanOneUser(userId: number): Promise<void> {
  const config = await storage.getUserCryptocomEngineConfig(userId);
  if (!config || !config.isActive) {
    await stampEntryTruth(!config ? 'no_config' : 'config_inactive');
    return;
  }

  // ── Paper mode (crypto-paper.ts): run the full engine on the DeFi/Base
  // universe, record entries as paper trades, never touch a wallet. Open
  // paper trades are marked to market and settled at the top of each cycle.
  try {
    const { getPaperSettings, resolvePaperTrades } = await import('./crypto-paper');
    const _ps = await getPaperSettings(userId);
    if (_ps.enabled) {
      (config as any)._paperOn = true;
      (config as any)._paperBalance = Number(_ps.startBalance) || 1000;
      (config as any).executionVenue = 'defi';
      (config as any).multiVenueEnabled = false;
      await resolvePaperTrades(userId).catch((e: any) => console.error('[crypto-paper] resolve failed (non-fatal):', e?.message ?? e));
      try {
        const { runCryptoOrbShadow } = await import('./crypto-paper');
        const _chain = (config as any).defiChain || 'base';
        const _n = Math.max(5, (Number(_ps.startBalance) || 1000) * Number(process.env.CRYPTO_PAPER_SIZE_PCT ?? 2) / 100);
        const _o = await runCryptoOrbShadow(userId, topDefiUniverse(_chain, 10), _chain, _n, (config as any).defiSlippageBps ?? 100, {
          maxOpenTrades: config.maxOpenTrades,
          onCapBlock: async (info) => {
            await stampEntryTruth(`paper_cap_block orb open ${info.openCount}/${info.cap} shadow ${info.shadowOpenCount ?? '?'}`);
            await storage.createCryptocomEngineActivity({ userId, symbol: info.symbol, decision: 'skipped', strategy: 'orb_breakout', reasoning: `${info.symbol}: paper ORB entry skipped — ${info.reason}.`, score: null, price: null, dailyChangePercent: null, source: 'cryptocom' }).catch(() => {});
          },
        });
        if (_o > 0) await storage.createCryptocomEngineActivity({ userId, symbol: '—', decision: 'signal', strategy: 'orb_breakout', reasoning: `📝 PAPER ORB: ${_o} NY-open breakout retest${_o > 1 ? 's' : ''} recorded (shadow, no wallet).`, score: null, price: null, dailyChangePercent: null, source: 'cryptocom' }).catch(() => {});
      } catch (e: any) { console.error('[crypto-paper] ORB shadow failed (non-fatal):', e?.message ?? e); }
    }
  } catch { /* paper settings unreadable → engine runs as configured */ }

  // ── Weekend boost: Friday through Sunday, shift more weight onto crypto ──
  // while FX is closed/thin. Mutates this in-memory config for THIS cycle
  // only -- nothing here writes it back to the DB, so the user's real stored
  // settings are untouched and this reverts automatically once the window
  // ends. Touches every sizing path that reads off this same object:
  // riskPerTrade (CEX), defiNotionalUsd, cefiNotionalUsd.
  try {
    if (weekendBoostActive()) {
      const sizeMult = weekendBoostSizeMultiplier();
      (config as any).minConfidence = boostedMinConfidence(config.minConfidence);
      (config as any).riskPerTrade = config.riskPerTrade * sizeMult;
      if ((config as any).defiNotionalUsd != null) (config as any).defiNotionalUsd = (config as any).defiNotionalUsd * sizeMult;
      if ((config as any).cefiNotionalUsd != null) (config as any).cefiNotionalUsd = (config as any).cefiNotionalUsd * sizeMult;
    }
  } catch { /* non-fatal — engine runs at normal settings if this fails */ }

  const now = Date.now();
  const last = lastScanAt.get(userId) || 0;
  if (now - last < Math.max(MIN_SCAN_INTERVAL_MS, config.scanIntervalMs)) {
    await stampEntryTruth('scan_throttled');
    return;
  }
  lastScanAt.set(userId, now);

  // A DeFi bot swaps from its own hot wallet and never sends an order to an
  // exchange, yet this used to refuse to scan at all without an active
  // Crypto.com connection whose secret decrypts — holding an on-chain engine
  // hostage to an account it does not use. On the DeFi venue the connection is
  // optional; a placeholder carries the id the trade rows still require.
  const isDefi = (config as any).executionVenue === 'defi';
  const isHyperliquid = (config as any).executionVenue === 'hyperliquid';
  const connections = await storage.getUserCryptocomConnections(userId);
  const activeConn = connections.find(c => c.isActive);
  if (!activeConn && !isDefi && !isHyperliquid) {
    await stampEntryTruth('no_active_connection');
    await storage.createCryptocomEngineActivity({ userId, symbol: '—', decision: 'error', reasoning: 'No active Crypto.com connection.', score: null, price: null, dailyChangePercent: null, source: 'cryptocom', strategy: null });
    return;
  }

  let service: CryptoComService;
  try {
    service = activeConn
      ? new CryptoComService(activeConn.apiKey, decryptApiSecret(activeConn.encryptedApiSecret))
      : new CryptoComService('', '');
  } catch (err: any) {
    if (!isDefi && !isHyperliquid) {
      await storage.createCryptocomEngineActivity({ userId, symbol: '—', decision: 'error', reasoning: `Could not decrypt credentials: ${err.message}`, score: null, price: null, dailyChangePercent: null, source: 'cryptocom', strategy: null });
      return;
    }
    service = new CryptoComService('', '');
  }
  const conn = activeConn ?? ({ id: 0, autoExecute: true } as any);

  // NOTE: monitorOpenPositions is deliberately NOT called here any more. It now
  // runs unconditionally at the top of runCryptocomEngineScan, before any of
  // this function's four early-return gates, so exits keep working when the
  // engine is stopped or a connection is deactivated. Calling it here too would
  // evaluate the same position twice per cycle and risk a duplicate close.

  // Warm the self-learning brain once per cycle so sizing/gating read fresh learning.
  if ((config as any).cryptoBrainEnabled !== false) {
    await getOrRefreshCryptoBrain(userId).catch((e: any) => {
      // Loud on purpose: a swallowed error here used to be indistinguishable
      // from "no trade history yet" at every gate/size read this cycle.
      console.error(`[cryptocom-scanner] crypto brain warm-up failed for user ${userId} (gate/size reads will use their fail-safe this cycle):`, e?.message ?? e);
    });
  }

  const canAutoExecute = (conn.autoExecute && config.enableAutoExecution) || (config as any)._paperOn === true;

  // On DeFi the universe IS the chain: every token with a liquid pool, ranked by
  // volume, rediscovered each cycle. The stored `symbols` watchlist only applies
  // to exchange venues, where the exchange decides what exists.
  let allSymbols: string[] = Array.isArray(config.symbols) ? config.symbols : [];
  if (isHyperliquid) {
    // The account's own Hyperliquid list, e.g. BTC,ETH,SOL → HL:BTC, HL:ETH, HL:SOL.
    const { getHyperliquidConnection, HL_PREFIX } = await import('./hyperliquid-executor');
    const hlc = await getHyperliquidConnection(userId).catch(() => null);
    if (!hlc) {
      await storage.createCryptocomEngineActivity({ userId, symbol: '—', decision: 'error', reasoning: 'Venue is Hyperliquid but no Hyperliquid account is connected.', score: null, price: null, dailyChangePercent: null, source: 'cryptocom', strategy: null });
      return;
    }
    allSymbols = hlc.symbols.map((c) => HL_PREFIX + c);
  } else if (isDefi) {
    try {
      allSymbols = await refreshDefiUniverse((config as any).defiChain || 'base');
      _modelUniverse.set(userId, { symbols: allSymbols.slice(0, 40), chain: (config as any).defiChain || 'base' });
      console.log(`[cryptocom-scanner] DeFi universe on ${(config as any).defiChain || 'base'}: ${allSymbols.length} tokens`);
    } catch (e: any) {
      // Discovery failed: skip the cycle. Falling back to the exchange watchlist
      // would quietly trade a different universe than the one asked for.
      await stampEntryTruth(`discovery_failed: ${e?.message ?? e}`);
      await storage.createCryptocomEngineActivity({ userId, symbol: '—', decision: 'error', reasoning: `DeFi token discovery failed (${e?.message}) — skipping this scan rather than trading a stale or wrong universe.`, score: null, price: null, dailyChangePercent: null, source: 'cryptocom', strategy: null });
      return;
    }
  }

  // Rotate through a bounded slice each cycle so a large watchlist doesn't build a
  // big working set in one pass (candles + indicators per symbol). The cursor
  // advances each cycle, wrapping, so every symbol is still scanned over time.
  let symbols = allSymbols;
  const maxPerCycle = maxSymbolsPerCycle();
  if (allSymbols.length > maxPerCycle) {
    // Cursor persists across processes (runtime_state): in-memory only
    // meant every cron restart rescanned the same first slice forever
    // (only ATC+ELSA of 21 tokens ever scanned).
    if (!scanCursor.has(userId)) {
      try {
        const { getRuntimeStateStrict } = await import('./runtime-state');
        const saved = await getRuntimeStateStrict('crypto_scan_cursor', String(userId));
        if (saved && Number.isFinite(Number(saved.cursor))) scanCursor.set(userId, Number(saved.cursor));
      } catch { /* start at 0 this cycle */ }
    }
    const start = (scanCursor.get(userId) || 0) % allSymbols.length;
    symbols = [];
    for (let i = 0; i < maxPerCycle; i++) symbols.push(allSymbols[(start + i) % allSymbols.length]);
    const nextCursor = (start + maxPerCycle) % allSymbols.length;
    scanCursor.set(userId, nextCursor);
    try {
      const { saveRuntimeStateAsync } = await import('./runtime-state');
      await saveRuntimeStateAsync('crypto_scan_cursor', String(userId), { cursor: nextCursor, at: Date.now() });
    } catch { /* in-memory cursor still advances this process */ }
  }

  // Shadow lane runs BEFORE the entry loop (Dec 15 P1): it used to run
  // last, past the 60s entry budget, so the cron's process.exit killed
  // it every cycle — 0 shadow rows ever. Grading first, entries after;
  // shadow is virtual only and touches no wallet/auto switch.
  // ── All-strategy shadow lane (crypto-shadow.ts, 2026-11-07) ──────────────
  // Every runner on this cycle's DeFi symbols, traded virtually into
  // crypto_shadow_trades. Never live orders, never the paper table.
  // CRYPTO_SHADOW_ALL=off disables. Non-fatal.
  // Queue 4: the shadow lane runs BEFORE entries (Dec 15) but inside the
  // same 60s entry budget — a slow GeckoTerminal queue there starved the
  // entry loop while the heartbeat kept ticking. Bound the wait: shadow
  // keeps running in the background, entries proceed. Kill:
  // DEFI_SHADOW_BUDGET_MS=0 restores the unbounded wait.
  const _shadowWork = (async () => {
  try {
    const _chainS = (config as any).defiChain || 'base';
    const _defiSyms = symbols.filter((s) => !!getDefiUniverseEntry(s, _chainS));
    // Meme/new-token shadow test (step 4): new Base pools >= $25k liquidity,
    // one shared GeckoTerminal call per discovery TTL. Registered in the
    // universe flagged newToken so ONLY the meme runner evaluates them (the
    // lane, crypto-shadow.ts) — never the main scan, paper or live.
    if (process.env.CRYPTO_PORTS !== 'off' && process.env.CRYPTO_RUNNER_MEME_VELOCITY !== 'off') {
      try {
        const { discoverNewPoolTokens } = await import('./defi-market-data');
        const { isTokenizedAsset: _rwa } = await import('./crypto-paper');
        for (const t of await discoverNewPoolTokens(_chainS, Number(process.env.CRYPTO_MEME_MIN_LIQ_USD ?? 25_000))) {
          const k = universeKey(_chainS, t.symbol);
          if (_rwa(t.symbol) || (defiUniverse.has(k) && !defiUniverse.get(k)!.newToken)) continue;
          defiUniverse.set(k, { chain: _chainS, address: t.address, poolAddress: t.poolAddress, priceUsd: t.priceUsd, liquidityUsd: t.liquidityUsd, volume24Usd: t.volume24Usd, flow: t.flow, newToken: true });
          if (!_defiSyms.includes(t.symbol)) _defiSyms.push(t.symbol);
        }
      } catch { /* new-pool discovery is optional */ }
    }
    if (_defiSyms.length) {
      const { runCryptoShadowAll } = await import('./crypto-shadow');
      // Original runners + the step-3 ports (crypto-ports.ts). Ports live ONLY
      // here — not in AUTO_STRATEGIES, paper or live. CRYPTO_PORTS=off drops
      // the ports; CRYPTO_RUNNER_<ID>=off drops any one runner from the lane.
      const { makePortRunners, runnerEnabled } = await import('./crypto-ports');
      const _shadowRunners: Record<string, any> = {
        ...Object.fromEntries(Object.entries(STRATEGY_RUNNERS).filter(([id]) => runnerEnabled(id))),
        ...makePortRunners(fetchBars, (sym) => getDefiUniverseEntry(sym, _chainS)),
      };
      const _r = await runCryptoShadowAll(userId, config, _defiSyms, _chainS, (config as any).defiSlippageBps ?? 100, {
        runners: _shadowRunners as any,
        gate: (sym, r, c) => applySignalGates(sym, r as any, c) as any,
        universe: (sym) => getDefiUniverseEntry(sym, _chainS) as any,
        h1: (sym) => h1Atr(sym, _chainS, getDefiUniverseEntry(sym, _chainS)?.poolAddress) as any,
      });
      // Shadow cap blocks stamp open/cap (Dec 19: the break was silent).
      if (_r.capBlocked) await stampEntryTruth(`shadow_cap_block open ${_r.capOpen}/${_r.capLimit}`);
      if (_r.opened > 0 || _r.costFloorSkips > 0) await storage.createCryptocomEngineActivity({ userId, symbol: '—', decision: 'watching', strategy: 'shadow_all', reasoning: `🕶️ SHADOW (all strategies): ${_r.opened} virtual entr${_r.opened > 1 ? 'ies' : 'y'} recorded — no wallet, not paper.${_r.costFloorSkips ? ` Cost floor (SL<3x cost) skipped ${_r.costFloorSkips}.` : ''}${_r.capBlocked ? ` Shadow cap reached: open ${_r.capOpen}/${_r.capLimit} — no new shadow entries until closes.` : ''}`, score: null, price: null, dailyChangePercent: null, source: 'cryptocom' }).catch(() => {});
      // All-engine strategies (crypto): canonical strategies this engine
      // didn't have run shadow-first on 120 H1 bars into
      // crypto_shadow_trades (same book/resolver as the native lane).
      // Throttled per symbol inside the runner; fire-and-forget.
      await (async () => {
        try {
          const aes = await import('./all-engine-strategies');
          if (!aes.allEngineStrategiesOn()) return;
          for (const symbol of _defiSyms.slice(0, 12)) {
            const uni = getDefiUniverseEntry(symbol, _chainS) as any;
            if (!uni?.poolAddress || uni.newToken) continue;
            if (!aes.aesShouldRun('crypto', userId, symbol)) continue;
            const bars = await fetchBars(symbol, '1h', 120, _chainS).catch(() => []);
            if (bars.length < 35) continue;
            const { underlyingOf } = await import('./crypto-paper');
            await aes.runAllEngineShadowHook({
              engine: 'crypto', userId, symbol, seriesKind: 'ohlcv',
              candles: bars.map((b: any) => ({ t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v })),
              extra: { underlying: underlyingOf(symbol), chain: _chainS, tokenAddress: uni.address, poolAddress: uni.poolAddress },
            }).catch(() => ({ opened: 0, signals: 0 }));
          }
        } catch { /* shadow lane never breaks the scan */ }
      })();
    }
  } catch (e: any) { console.error('[crypto-shadow] lane failed (non-fatal):', e?.message ?? e); }
  })();
  const _shadowBudgetMs = Number(process.env.DEFI_SHADOW_BUDGET_MS ?? 25_000);
  if (_shadowBudgetMs > 0) {
    const _shadowOutcome = await Promise.race([
      _shadowWork.then(() => 'done' as const),
      new Promise<'timeout'>((r) => setTimeout(() => r('timeout'), _shadowBudgetMs)),
    ]);
    if (_shadowOutcome === 'timeout') {
      console.warn(`[cryptocom-scanner] shadow lane exceeded ${_shadowBudgetMs / 1000}s for user ${userId} — entry loop proceeds, shadow continues in background`);
      await stampEntryTruth('shadow_lane_slow_entry_loop_proceeds');
    }
  } else {
    await _shadowWork;
  }

  // Entry loop reached: stamp the attempt BEFORE scanning symbols so a
  // hang inside the loop is distinguishable from never reaching it.
  let _signalsSeen = 0;
  let _entryAttempts = 0;
  let _entryReason = symbols.length ? 'entry_loop_reached' : 'universe_empty';
  await stampEntryTruth(_entryReason, {
    entry_last_attempt_at: new Date(),
    entry_universe_size: allSymbols.length,
    entry_signals_seen: 0, entry_attempts: 0,
  });
  for (const symbol of symbols) {
    try {
      const result = await scanSymbol(symbol, config);
      await storage.createCryptocomEngineActivity({ userId, symbol, decision: result.decision, reasoning: result.reasoning, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom', strategy: result.strategy });
      if (result.decision === 'signal') {
        _signalsSeen++;
        if (!canAutoExecute) {
          // Queue 4: this used to be silent — signals scanned, nothing
          // attempted, no stamp. Auto switches stay exactly as set;
          // the truth stamp names why no entry happened.
          _entryReason = 'auto_execute_off';
          await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'skipped', strategy: result.strategy, reasoning: `${symbol}: signal seen but auto-execution is OFF (paper off / enableAutoExecution off) — no entry attempted.`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' }).catch(() => {});
        }
      }
      if (result.decision === 'signal' && canAutoExecute) {
        // Brain gate (opt-in hard-block): skip symbols/strategies/hours proven to lose.
        if ((config as any).cryptoBrainEnabled !== false && (config as any).cryptoBrainGating) {
          // The user explicitly opted into a hard safety block. If the brain has
          // never successfully loaded this process (cold start right after a
          // deploy, or the warm-up above just errored), FAIL CLOSED rather than
          // read an empty cache as "nothing to block" — an opt-in safety gate
          // that silently no-ops on error is worse than no gate at all, because
          // it looks identical to a gate that is working.
          if (!cryptoBrainReady(userId)) {
            await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'skipped', strategy: result.strategy, reasoning: '🧠 Crypto brain gating is ON but the brain has not loaded yet this cycle — failing closed rather than trading ungated.', score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' });
            continue;
          }
          const g = cryptoBrainGate(userId, symbol, result.strategy, new Date().getUTCHours());
          if (g.blocked) {
            await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'skipped', strategy: result.strategy, reasoning: g.reason, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' });
            continue;
          }
        }
        // ── AI credit savers: drop signals that cannot become a trade BEFORE
        // paying for the AI review (2026-10-18: ~160 reviews/day, 0 approved).
        {
          const _venue = String((config as any).executionVenue || 'cryptocom');
          const _buyOnly = _venue === 'defi' && !(config as any).multiVenueEnabled;
          const _skip = async (why: string) => storage.createCryptocomEngineActivity({ userId, symbol, decision: 'skipped', strategy: result.strategy, reasoning: `${symbol}: ${why} — no AI review needed.`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' }).catch(() => {});
          if (_buyOnly && result.direction === 'SELL' && !(config as any)._paperOn) { await _skip('SELL signal on a buy-only (DeFi spot) venue'); continue; }
          if (_venue === 'defi') {
            const g = _gasStatus.get(userId);
            if (g && !g.entriesAllowed && Date.now() - g.at < 10 * 60_000) { await _skip(`entries held for gas (${g.reason})`); continue; }
            const { pool: _p } = await import('../db');
            const held = await _p.query(`SELECT 1 FROM cryptocom_engine_trades WHERE user_id=$1 AND venue='defi' AND status IN ('open','closing') AND symbol=$2 LIMIT 1`, [userId, symbol]).catch(() => null);
            if (held && held.rows.length) { await _skip('already holding this token'); continue; }
          }
          // Remember an AI SKIP for 60 min per token+direction+strategy; ask
          // again only if the setup's score improved by >= 10.
          if (process.env.CRYPTO_AI_SKIP_MEMORY !== 'off') {
            try {
              const { getRuntimeStateStrict } = await import('./runtime-state');
              const prev = await getRuntimeStateStrict('crypto_ai_skip', `${userId}|${symbol}|${result.direction}|${result.strategy}`);
              const mins = prev ? (Date.now() - Number(prev.at)) / 60_000 : Infinity;
              const _memMin = Number(process.env.CRYPTO_AI_SKIP_MINUTES ?? (await (await import('./ai-level')).getAiLevel(userId)).cryptoSkipMemoryMin);
              if (prev && mins < _memMin && (result.score ?? 0) < Number(prev.score ?? 0) + 10) {
                await _skip(`AI said SKIP ${Math.round(mins)} min ago at score ${prev.score} (now ${result.score})`);
                continue;
              }
            } catch { /* unreadable memory → ask the AI as before */ }
          }
        }
        // ── Consensus, fail-CLOSED (crypto fix pack #1, 2026-11-26) ──────
        // This used to be .catch(() => true): any throw inside consensus
        // assembly (DB, import, cache) silently became "trade allowed" and
        // the entry proceeded with NO AI vote and no record of why. Now a
        // throw blocks the entry and leaves a durable skipped row naming
        // the failure. Kill switch CRYPTO_CONSENSUS_FAIL_CLOSED=off
        // restores the legacy allow-on-throw.
        let tradeAllowed = false;
        try {
          tradeAllowed = await assembleConsensus(userId, symbol, result, config);
        } catch (consErr: any) {
          if (consensusThrowAllowsTrade()) {
            tradeAllowed = true;
          } else {
            await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'skipped', strategy: result.strategy, reasoning: `${symbol}: consensus check FAILED (${consErr?.message ?? consErr}) — entry skipped rather than allowed without the Dual-Vote verdict (fail-closed).`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' }).catch(() => {});
          }
        }
        if (!tradeAllowed) {
          void import('./runtime-state').then((m) => m.saveRuntimeState('crypto_ai_skip', `${userId}|${symbol}|${result.direction}|${result.strategy}`, { at: Date.now(), score: result.score ?? 0 })).catch(() => {});
        }
        if (tradeAllowed) {
          _entryAttempts++;
          _entryReason = 'entry_attempted';
          await stampEntryTruth('entry_attempted', { entry_last_attempt_at: new Date() });
          await executeSignal(service, conn, userId, symbol, result, config).catch((e: any) => console.error(`[cryptocom-scanner] executeSignal failed for ${symbol}:`, e.message));
        } else {
          await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'skipped', strategy: result.strategy, reasoning: `${symbol}: signal confirmed by quant scan, but Dual-Vote Consensus blocked execution.`, score: result.score, price: result.price, dailyChangePercent: result.dailyChangePercent, source: 'cryptocom' });
        }
      }
    } catch (err: any) {
      await storage.createCryptocomEngineActivity({ userId, symbol, decision: 'error', reasoning: `Scan failed for ${symbol}: ${err.message}`, score: null, price: null, dailyChangePercent: null, source: 'cryptocom', strategy: config.strategyMode });
    }
  }
  if (_entryReason === 'entry_loop_reached') {
    _entryReason = _signalsSeen ? 'signals_seen_no_entry' : 'no_signals';
  }
  await stampEntryTruth(_entryReason, {
    entry_universe_size: allSymbols.length,
    entry_signals_seen: _signalsSeen, entry_attempts: _entryAttempts,
  });
}

/**
 * ONE scan cycle across all active users, guarded by the cross-process run lock.
 *
 * The lock lives HERE rather than only in startCryptocomEngineScanner() because
 * this function is also the direct entry point for crypto-cron.ts, which called
 * it with no lock at all. Worker + cron both deployed therefore scanned the same
 * user in the same window and placed two orders for one signal. That is not
 * theoretical: trades 27/28 are the same UNI signal 22.5s apart with two order
 * ids, and 9/10 and 11/12 show the same pattern. Putting the acquire/release at
 * the single choke point means every caller — worker loop, cron, web — is
 * covered by construction rather than by remembering to wrap the call.
 *
 * A process that already holds the lock for its lifetime (the worker, via
 * startCryptocomEngineScanner) must NOT try to take it again: advisory locks are
 * per-session, so a second session would be refused and the worker would block
 * itself. `_holdsRunLock` distinguishes those cases.
 */
// ── Per-user isolation inside one scan cycle ─────────────────────────────────
const EXIT_BUDGET_MS = 45_000;   // one user's exit pass
const ENTRY_BUDGET_MS = 60_000;  // one user's entry scan
const userInFlight = new Set<string>();
const backgroundWork = new Set<Promise<void>>();
/** Await work that outran its per-user budget (bounded). The cron entry
 *  point calls this before process.exit so a timed-out shadow/entry
 *  pass finishes instead of being killed mid-write. */
export async function drainCryptoBackgroundWork(timeoutMs = 120_000): Promise<number> {
  const pending = Array.from(backgroundWork);
  if (!pending.length) return 0;
  await Promise.race([
    Promise.allSettled(pending),
    new Promise((r) => setTimeout(r, timeoutMs)),
  ]);
  return pending.length;
}
let _cycleNo = 0;

const USER_CONCURRENCY = Math.max(1, Math.floor(Number(process.env.CRYPTO_USER_CONCURRENCY) || 4));

/** Run fn over items with at most `limit` in flight; order of starts preserved. */
async function runInPool<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next++];
      try { await fn(item); } catch (e: any) { console.error('[cryptocom-scanner] pool task failed:', e?.message ?? e); }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
}

function rotate<T>(arr: T[], n: number): T[] {
  if (arr.length < 2) return arr;
  const k = n % arr.length;
  return arr.slice(k).concat(arr.slice(0, k));
}

/**
 * Run one user's work with a time budget. Returns when it finishes OR the
 * budget runs out — whichever is first — so the next user is never blocked.
 * If that user's previous run is still going (it overran last cycle), skip
 * rather than start a second concurrent copy for the same account.
 */
async function runUserBounded(key: string, budgetMs: number, fn: () => Promise<void>): Promise<void> {
  if (userInFlight.has(key)) {
    console.warn(`[cryptocom-scanner] ${key} still running from a previous cycle — skipping this cycle`);
    return;
  }
  userInFlight.add(key);
  const work = fn()
    .catch((e: any) => console.error(`[cryptocom-scanner] ${key} failed:`, e?.message ?? e))
    .finally(() => { userInFlight.delete(key); backgroundWork.delete(work); });
  backgroundWork.add(work);
  let timer: NodeJS.Timeout | undefined;
  const timedOut = new Promise<'timeout'>((r) => { timer = setTimeout(() => r('timeout'), budgetMs); });
  const outcome = await Promise.race([work.then(() => 'done' as const), timedOut]);
  if (timer) clearTimeout(timer);
  if (outcome === 'timeout') {
    console.error(`[cryptocom-scanner] ${key} exceeded ${budgetMs / 1000}s — moving on to the next user (it keeps running in the background)`);
  }
}

export async function runCryptocomEngineScan(): Promise<void> {
  // Only acquire if this process isn't already holding it for its lifetime.
  const ownedHere = !_holdsRunLock;
  if (ownedHere) {
    const locked = await acquireCryptoRunLock();
    if (locked !== 'acquired') {
      console.error(locked === 'held_elsewhere'
        ? '[cryptocom-scanner] SKIPPING scan — another process holds the crypto run lock. This prevents double-trading.'
        : '[cryptocom-scanner] SKIPPING scan — the run lock could not be VERIFIED (database unreachable?). Failing closed.');
      return;
    }
  }
  const _scanT0 = Date.now();
  // Written HERE, not only in the interval tick, because the cron entry point
  // (dist/crypto-cron.js) calls this function directly from a fresh process and
  // never touches the tick handler. Without it, tick_at stayed NULL in cron mode
  // and the health verdict read 'unknown' — blind in the mode actually running.
  // Report whether THIS process can see a CoinGecko key, and the call spacing it
  // implies. Without this the only evidence was scan timing, which is indirect
  // and easy to misread.
  let _cg = { hasKey: false, minIntervalMs: 0 };
  try { const m = await import('./defi-market-data'); const b = m.callBudget(); _cg = { hasKey: b.hasKey, minIntervalMs: b.minIntervalMs }; } catch { /* non-fatal */ }
  await hb({ tick_at: new Date(), scan_started_at: new Date(), phase: 'scan:start', cg_key: _cg.hasKey, cg_interval_ms: _cg.minIntervalMs });
  try {
    // ── EXIT MANAGEMENT FIRST, and unconditionally ──────────────────────────
    // monitorOpenPositions used to be reachable only from inside scanOneUser,
    // which returns early on FOUR separate conditions: no config, config not
    // active, the per-user scan-interval throttle, and no active connection. So
    // stopping the engine, deactivating a connection, or rotating an API key
    // silently abandoned every open position — and since perp entries attach no
    // exchange-side stop, "abandoned" means unprotected.
    //
    // Exits are not part of scanning for new entries and must not share its
    // gates. Stopping the engine should stop new ENTRIES, never orphan live
    // positions. This pass runs for every user holding an open trade, whether
    // or not their engine is switched on, and is throttle-free.
    // A close claim flips status open -> 'closing' so two processes can't fire
    // the same exit. If the claimer dies mid-close (deploy, crash, OOM) the row
    // is left in 'closing', which getOpenCryptocomEngineTrades does not return —
    // i.e. an unmonitored position. Re-open anything that has been 'closing'
    // longer than any real close could take, before listing holders.
    await phase('recover_stale_claims');
    const recovered = await storage.recoverStaleCryptocomCloseClaims().catch((e: any) => {
      console.error('[cryptocom-scanner] stale close-claim recovery failed:', e?.message);
      return 0;
    });
    if (recovered > 0) console.warn(`[cryptocom-scanner] re-opened ${recovered} trade(s) stranded in 'closing' by a dead process`);

    // Correct any position whose recorded size never matched the chain (the
    // unconfirmed-entry case), BEFORE exits run — an exit must sell what is
    // actually held, not an estimate.
    await phase('reconcile_open_quantities');
    await reconcileOpenQuantities().catch((e: any) =>
      console.error('[cryptocom-scanner] open-quantity reconciliation failed (non-fatal):', e?.message));

    await phase('exit_pass:list_holders');
    const holders = await storage.getUserIdsWithOpenCryptocomTrades().catch((e: any) => {
      console.error('[cryptocom-scanner] could not list users with open trades — exit management SKIPPED this cycle:', e?.message);
      return [] as number[];
    });
    // Multi-user fairness. Users run one after another, so ONE hung user (e.g.
    // a DeFi exit stuck waiting on gas — seen live) used to stall exit
    // management for everyone after them, every cycle, in the same order.
    // Now: each user gets a time budget, and the order rotates each cycle so
    // nobody is permanently behind a stuck account. A timed-out call keeps
    // running in the background; the per-user in-flight guard stops the next
    // cycle from starting a second copy of it, and close-claims already stop
    // a duplicate exit order.
    _cycleNo++;
    // Users are independent (own wallet, own config, own trades), so run up to
    // USER_CONCURRENCY of them at once. With one user this is identical to the
    // old one-at-a-time loop; at 100 users it turns a ~100-min cycle into ~25.
    await runInPool(rotate(holders, _cycleNo), USER_CONCURRENCY, async (uid) => {
      await phase(`exit_pass:user_${uid}`);
      await runUserBounded(`exit:${uid}`, EXIT_BUDGET_MS, async () => {
        // The config supplies trail parameters only. A missing config must not
        // block exits, so fall back to defaults that still honour SL/TP.
        const cfg = await storage.getUserCryptocomEngineConfig(uid);
        await monitorOpenPositions(uid, (cfg ?? {
          trailMethod: 'none', trailActivationR: 1, trailFixedR: 0.5,
          trailStepR: 0.5, trailProfitLockPct: 50, trailSarInitialAf: 0.02,
          trailSarMaxAf: 0.2, breakevenBufferR: 0,
        }) as any);
      });
    });

    // Queue 4 shadow grading sweep: resolve + grade shadow closes even
    // when the entry loop is flatlined (grading used to live only inside
    // scanOneUser's shadow lane). Bounded per user; shadow only, no
    // wallet, auto switches untouched. Kill: DEFI_SHADOW_GRADING=off.
    await phase('shadow_grading');
    try {
      const { pool: _gp } = await import('../db');
      const { rows: _shadowUsers } = await _gp.query(
        `SELECT DISTINCT user_id FROM crypto_shadow_trades
          WHERE status='open' OR (status='closed' AND return_pct IS NOT NULL
            AND COALESCE(brain_outcome_recorded, false) = false)
          LIMIT 20`).catch(() => ({ rows: [] as any[] }));
      for (const r of _shadowUsers) {
        await runUserBounded(`shadow-grade:${r.user_id}`, 20_000, async () => {
          const sh = await import('./crypto-shadow');
          await sh.resolveCryptoShadowTrades(r.user_id).catch(() => 0);
          await sh.gradeCryptoShadowCloses(r.user_id).catch(() => 0);
        });
      }
    } catch (e: any) { console.error('[cryptocom-scanner] shadow grading sweep failed (non-fatal):', e?.message ?? e); }

    await phase('entry_scan:list_configs');
    const configs = await storage.getAllActiveCryptocomEngineConfigs();
    await runInPool(rotate(configs, _cycleNo), USER_CONCURRENCY, async (config) => {
      await phase(`entry_scan:user_${config.userId}`);
      await runUserBounded(`entry:${config.userId}`, ENTRY_BUDGET_MS, () => scanOneUser(config.userId));
    });

    // Model 1 / Model 2 (shadow only — never places orders): day type per
    // token + one AI idea pass per H1 candle, scored on the same candles.
    await phase('models_pass');
    // The models pass shares the rate-limited candle queue with exits; without
    // a CoinGecko key (15s spacing) it would delay the next exit pass.
    let _cgKey = false;
    try { _cgKey = (await import('./defi-market-data')).callBudget().hasKey; } catch { /* treat as no key */ }
    for (const config of (_cgKey ? configs : [])) {
      const u = _modelUniverse.get(config.userId);
      if (!u || !u.symbols.length) continue;
      await runUserBounded(`models:${config.userId}`, 50_000, async () => {
        const fm = await import('./fx-models');
        fm.registerBarsProvider('crypto', async (symbol, tf, n) =>
          (await fetchBars(symbol, tf, n, u.chain)).map((b) => ({ timestamp: b.t, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v })));
        await fm.runCryptoModelsCycle(config.userId, u.symbols);
      });
    }
  } catch (err: any) {
    console.error('[cryptocom-scanner] runCryptocomEngineScan failed:', err.message);
  } finally {
    // Counted in SQL, not from a module variable: each cron invocation is a new
    // process starting from zero, so an in-process counter can never accumulate.
    await hbFinishScan(Date.now() - _scanT0);
    // Release only what this call took, so the next cron invocation can acquire.
    // The long-lived worker keeps its lock (ownedHere === false there).
    if (ownedHere) await releaseCryptoRunLock();
  }
}

let started = false;
let scanInFlight = false;
let _skippedTicks = 0;
let _scansCompleted = 0;

// Cross-process mutual exclusion. All in-process guards (started, scanInFlight)
// are per-process, so nothing stops the in-process web scanner (if
// ENABLE_CRYPTO_ENGINE is ever flipped true on web) from running the SAME users
// against the SAME DB at the same time as the crypto-worker/cron — double orders,
// doubled daily-trade accounting, and the shared-process OOM that forced crypto
// out of the web process. A Postgres session-level advisory lock, held for the
// process lifetime, makes only one crypto scanner active across all processes.
// ── Liveness instrumentation ────────────────────────────────────────────────
// On 2026-09-20 the worker held the run lock, reported healthy, and wrote
// nothing for 45 minutes. From outside, a wedged scan and an idle engine are
// indistinguishable: the lock is held either way, and if a scan never settles
// `scanInFlight` stays true so every subsequent tick is skipped silently. This
// records where each scan is, so the next stall is diagnosable from the database
// instead of from Render's log viewer.
//
// Every write is best-effort: instrumentation must never be able to break or
// slow the engine it measures.
const WORKER_ID = `${process.pid}-${Date.now().toString(36)}`;
let _hbBooted = false;

// ── Entry-loop truth stamps (queue 4) ───────────────────────────────────────
// The heartbeat proved the process alive while the entry loop flatlined
// for ~45h. Every scanOneUser exit path now stamps WHY, and reaching the
// entry loop stamps the attempt — crypto-health alarms when the heartbeat
// is fresh but the attempt stamp is stale. Columns ensured lazily here so
// a stamp can never fail on a missing column. Kill: DEFI_ENTRY_TRUTH=off.
let _entryColsEnsured: Promise<void> | null = null;
function ensureEntryTruthColumns(): Promise<void> {
  if (!_entryColsEnsured) {
    _entryColsEnsured = (async () => {
      const { pool } = await import('../db');
      await pool.query(`CREATE TABLE IF NOT EXISTS crypto_engine_heartbeat (
        id integer PRIMARY KEY DEFAULT 1, worker_id text, booted_at timestamptz,
        tick_at timestamptz, scan_started_at timestamptz, scan_finished_at timestamptz,
        last_duration_ms integer, phase text, skipped_ticks integer NOT NULL DEFAULT 0,
        scans_completed integer NOT NULL DEFAULT 0, last_error text,
        updated_at timestamptz NOT NULL DEFAULT now())`);
      await pool.query(`ALTER TABLE crypto_engine_heartbeat
        ADD COLUMN IF NOT EXISTS entry_last_attempt_at timestamptz,
        ADD COLUMN IF NOT EXISTS entry_last_reason text,
        ADD COLUMN IF NOT EXISTS entry_last_reason_at timestamptz,
        ADD COLUMN IF NOT EXISTS entry_universe_size integer,
        ADD COLUMN IF NOT EXISTS entry_signals_seen integer,
        ADD COLUMN IF NOT EXISTS entry_attempts integer`);
    })().catch((e) => { _entryColsEnsured = null; throw e; });
  }
  return _entryColsEnsured;
}
async function stampEntryTruth(reason: string, extra: Record<string, any> = {}): Promise<void> {
  if (!defiEntryTruthOn()) return;
  try {
    await ensureEntryTruthColumns();
    await hb({ entry_last_reason: reason.slice(0, 300), entry_last_reason_at: new Date(), ...extra });
  } catch { /* truth stamps never break the engine */ }
}

async function hb(fields: Record<string, any>): Promise<void> {
  try {
    const { pool } = await import('../db');
    const set: Record<string, any> = { worker_id: WORKER_ID, updated_at: new Date(), ...fields };
    const cols = Object.keys(set);
    const vals = cols.map((c) => set[c]);
    const ph = cols.map((_, i) => `$${i + 1}`).join(',');
    const upd = cols.filter((c) => c !== 'id').map((c) => `"${c}"=EXCLUDED."${c}"`).join(',');
    await pool.query(
      `INSERT INTO crypto_engine_heartbeat ("id",${cols.map((c) => `"${c}"`).join(',')})
       VALUES (1,${ph}) ON CONFLICT ("id") DO UPDATE SET ${upd}`,
      vals,
    );
  } catch { /* never let the heartbeat affect the engine */ }
}

/** Record which step the current scan is on, so a hang can be located. */
async function phase(name: string): Promise<void> { await hb({ phase: name }); }

/** Close out a scan. Increments in SQL so cron invocations accumulate. */
async function hbFinishScan(durationMs: number): Promise<void> {
  try {
    const { pool } = await import('../db');
    await pool.query(
      `UPDATE crypto_engine_heartbeat
          SET scan_finished_at = now(), last_duration_ms = $1, phase = 'idle',
              scans_completed = COALESCE(scans_completed, 0) + 1,
              worker_id = $2, updated_at = now()
        WHERE id = 1`,
      [durationMs, WORKER_ID],
    );
  } catch { /* never let the heartbeat affect the engine */ }
}

const CRYPTO_RUN_LOCK_KEY = 918273645; // arbitrary constant unique to this scanner
// True when THIS process is holding the advisory lock. Needed because advisory
// locks are per-session: a process that already holds it must not open a second
// session and ask again, or it would refuse itself.
let _holdsRunLock = false;

type LockResult = 'acquired' | 'held_elsewhere' | 'check_failed';

async function acquireCryptoRunLock(): Promise<LockResult> {
  try {
    const { pool } = await import('../db');
    const client = await pool.connect();
    const r = await client.query('SELECT pg_try_advisory_lock($1) AS locked', [CRYPTO_RUN_LOCK_KEY]);
    if (r.rows?.[0]?.locked === true) {
      // Hold the client so the session-level lock persists until we release it.
      (global as any).__cryptoRunLockClient = client;
      _holdsRunLock = true;
      return 'acquired';
    }
    client.release();
    return 'held_elsewhere';
  } catch (e: any) {
    // FAIL CLOSED. This used to `return true` on any error, reasoning that a
    // lock-infra problem shouldn't disable the engine — but the failure it
    // permits is two processes trading the same signal with real money, which
    // is strictly worse than not trading for a cycle. A transient DB error now
    // skips the cycle; the next tick/cron retries. Consistent with the rule
    // applied across this codebase: "could not verify" is never "safe to
    // proceed".
    console.error('[cryptocom-scanner] advisory-lock check FAILED — refusing to scan this cycle (fail-closed to prevent double-trading):', e?.message);
    return 'check_failed';
  }
}

/**
 * Break the run lock when its holder is provably dead.
 *
 * An advisory lock lives on the SESSION, not the process, so a worker killed
 * abruptly (deploy, OOM, container replacement) can leave its Postgres backend
 * connected and idle for hours, still holding the lock. Seen live on
 * 2026-09-20: pid 2315945 held it for 341 minutes, its last query being the
 * pg_try_advisory_lock that took it, while the engine did nothing. Every
 * replacement worker was refused and retried forever.
 *
 * A session-level lock can only be released by its owner, so the only remedy is
 * to terminate that backend. This is deliberately narrow: it acts only on a
 * session holding THIS key, and only when the heartbeat proves no scan has run
 * for STALE_AFTER_MS. A live worker refreshes tick_at every 60s, so a healthy
 * holder can never be targeted.
 */
const STALE_AFTER_MS = 5 * 60 * 1000;

async function breakStaleRunLock(): Promise<void> {
  try {
    const { pool } = await import('../db');
    const { rows: hb } = await pool.query(`SELECT worker_id, tick_at FROM crypto_engine_heartbeat WHERE id=1`);
    const tick = hb[0]?.tick_at ? new Date(hb[0].tick_at).getTime() : 0;
    const age = Date.now() - tick;
    // No heartbeat at all means the holder predates this instrumentation, which
    // is itself evidence it is stale — but only once it has held long enough
    // that a live worker would certainly have written one.
    if (tick && age < STALE_AFTER_MS) return; // holder is alive and working
    const { rows } = await pool.query(
      `SELECT a.pid, round(extract(epoch from now()-a.backend_start)/60) held_min
         FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
        WHERE l.locktype='advisory' AND l.objid=$1
          AND a.pid <> pg_backend_pid()
          AND a.backend_start < now() - interval '5 minutes'`,
      [CRYPTO_RUN_LOCK_KEY],
    );
    for (const r of rows) {
      console.error(`[cryptocom-scanner] run lock held by pid ${r.pid} for ${r.held_min} min with a heartbeat ${tick ? Math.round(age / 60000) + ' min' : 'never written'} — its process is gone. Terminating that session to release the lock.`);
      await pool.query(`SELECT pg_terminate_backend($1)`, [r.pid]);
    }
  } catch (e: any) {
    console.error('[cryptocom-scanner] could not check/break a stale run lock:', e?.message);
  }
}

/**
 * Make every OPEN DeFi trade's quantity match the wallet.
 *
 * An entry recorded while its swap was still unconfirmed carries an ESTIMATED
 * size. Once the swap lands, the true amount is whatever the wallet received
 * after slippage and fees — and that is what must be sold on exit. A stale
 * estimate either strands dust or tries to sell more than is held.
 *
 * If the wallet holds nothing for that token, the swap never landed: the trade
 * is parked rather than left open, so nothing tries to exit a position that
 * does not exist. A failed BALANCE READ changes nothing — "could not read" is
 * never treated as "not there".
 */
async function reconcileOpenQuantities(): Promise<void> {
  const userIds = await storage.getUserIdsWithOpenCryptocomTrades();
  for (const uid of userIds) {
    const trades = await storage.getOpenCryptocomEngineTrades(uid).catch(() => [] as any[]);
    const defi = trades.filter((t: any) => t.venue === 'defi' && t.tokenAddress);
    if (!defi.length) continue;
    const cfg = await storage.getUserCryptocomEngineConfig(uid).catch(() => null);
    const chain = (cfg as any)?.defiChain || 'base';
    const { getWalletTokenBalance, addressFromPrivateKey } = await import('./defi-swap');
    const { decryptApiSecret } = await import('../cryptocom');
    const { pool } = await import('../db');
    const { rows } = await pool.query(`SELECT encrypted_private_key k FROM defi_hot_wallets WHERE user_id=$1 AND is_active=true LIMIT 1`, [uid]);
    if (!rows[0]) continue;
    let wallet: string;
    try { wallet = addressFromPrivateKey(decryptApiSecret(rows[0].k)); } catch { continue; }

    // Group by token: the wallet reports ONE balance per token, however many
    // trades claim it. Skipping these entirely (the first version of this) meant
    // duplicates could never be resolved — seen live when the engine re-entered
    // ZEN and CBBTC, those swaps never landed, and the DB showed two open trades
    // against one real position.
    const byToken = new Map<string, any[]>();
    for (const t of defi) {
      const k = String((t as any).tokenAddress).toLowerCase();
      byToken.set(k, [...(byToken.get(k) ?? []), t]);
    }

    for (const t of defi) {
      const sameToken = (byToken.get(String((t as any).tokenAddress).toLowerCase()) ?? [])
        .slice().sort((a: any, b: any) => a.id - b.id); // oldest first

      let held: number;
      try { held = await getWalletTokenBalance(chain, wallet, (t as any).tokenAddress); }
      catch (e: any) { console.error(`[cryptocom-scanner] could not read ${t.symbol} balance (${e?.message}) — leaving trade ${t.id} untouched`); continue; }

      if (!(held > 1e-8)) {
        console.error(`[cryptocom-scanner] trade ${t.id} (${t.symbol}) claims ${t.quantity} but the wallet holds ${held} — the entry never landed; parking it`);
        await storage.flagCryptocomEngineTradeUnreconciled(t.id, `entry never landed: wallet holds ${held} ${t.symbol}`).catch(() => {});
        continue;
      }
      // Several trades on one token: the balance is allocated oldest-first, and
      // anything left unbacked is parked. The oldest entry is the one most
      // likely to have actually landed.
      if (sameToken.length > 1) {
        let remaining = held;
        for (const st of sameToken) {
          const want = Number(st.quantity);
          if (remaining >= want * 0.995) { remaining -= want; continue; }   // backed
          if (remaining > 1e-8) {
            console.warn(`[cryptocom-scanner] trade ${st.id} (${st.symbol}) only partly backed — ${remaining} of ${want} held; correcting`);
            await storage.updateCryptocomEngineTradeQuantity(st.id, remaining).catch(() => {});
            remaining = 0;
          } else {
            console.error(`[cryptocom-scanner] trade ${st.id} (${st.symbol}) is unbacked — the wallet's ${held} is already claimed by an older trade; parking it`);
            await storage.flagCryptocomEngineTradeUnreconciled(st.id, `duplicate/unbacked: wallet holds ${held} ${st.symbol}, already attributed to an earlier open trade`).catch(() => {});
          }
        }
        continue;
      }

      const drift = Math.abs(held - Number(t.quantity)) / Math.max(held, 1e-12);
      if (drift > 0.005) {
        console.warn(`[cryptocom-scanner] trade ${t.id} (${t.symbol}) recorded ${t.quantity}, wallet holds ${held} — correcting to the chain`);
        await storage.updateCryptocomEngineTradeQuantity(t.id, held)
          .catch((e: any) => console.error(`[cryptocom-scanner] could not correct trade ${t.id}: ${e?.message}`));
      }
    }
  }
}

/** Release the run lock held by this process, if any. */
async function releaseCryptoRunLock(): Promise<void> {
  const client = (global as any).__cryptoRunLockClient;
  (global as any).__cryptoRunLockClient = null;
  _holdsRunLock = false;
  if (!client) return;
  try { await client.query('SELECT pg_advisory_unlock($1)', [CRYPTO_RUN_LOCK_KEY]); }
  catch (e: any) { console.error('[cryptocom-scanner] advisory-unlock failed (session close will release it):', e?.message); }
  try { client.release(); } catch { /* pool already gone */ }
}

export function startCryptocomEngineScanner(): void {
  if (started) return;
  started = true;
  // RETRY, never give up. This used to ask for the lock once and `return` on any
  // answer but yes — which left NOTHING holding the event loop open, so the
  // always-on worker exited silently with code 0. Render logged a clean restart,
  // not a crash, and the engine stayed dark. Seen live: a worker with no
  // DATABASE_URL fell back to localhost, the lock check threw, this path fired,
  // and crypto was down until someone went looking. A transient DB blip at boot
  // must not be permanent downtime, so we keep a timer alive and re-ask.
  const RETRY_MS = 60000;
  const tryStart = () => {
    acquireCryptoRunLock().then((locked) => {
    if (locked !== 'acquired') {
      console.error(locked === 'held_elsewhere'
        ? `[cryptocom-scanner] NOT starting — another process already holds the crypto run lock (worker/cron already running). This prevents double-trading. Set ENABLE_CRYPTO_ENGINE=false on the web service if this is the web process. Retrying in ${RETRY_MS / 1000}s.`
        : `[cryptocom-scanner] NOT starting — the run lock could not be VERIFIED, so the database is probably unreachable. Check DATABASE_URL on THIS service (Render does not copy env vars between services). Retrying in ${RETRY_MS / 1000}s.`);
      // Report even while locked out. The first version of this heartbeat only
      // began writing AFTER the lock was acquired, so a worker stuck in this
      // retry loop stayed completely invisible — the exact blind spot the
      // heartbeat exists to remove.
      void hb({ tick_at: new Date(), phase: locked === 'held_elsewhere' ? 'waiting_for_lock' : 'db_unreachable', last_error: `startup: ${locked}` });
      // A holder whose process is gone leaves its Postgres session — and the
      // session-level lock with it — behind. Nothing then ever starts again.
      if (locked === 'held_elsewhere') void breakStaleRunLock();
      // This timer is also what keeps the process alive to retry at all.
      setTimeout(tryStart, RETRY_MS);
      return;
    }
  const LOOP_INTERVAL_MS = 60000;
  setInterval(() => {
    // Re-entrancy guard: a scan cycle (many symbols × AI calls × DeFi RPC) can
    // run longer than the 60s tick. Without this, ticks overlap and pile up —
    // each overlapping run retains candle arrays, brain features and providers
    // in memory simultaneously, compounding into an OOM. Skip the tick if the
    // previous cycle is still running.
    if (scanInFlight) {
      // A handful of these is normal (a scan outran the 60s tick). A rising,
      // unbounded count with no completed scan means the previous scan is WEDGED
      // and the engine has silently stopped — check `phase` for where it stuck.
      _skippedTicks++;
      console.warn(`[cryptocom-scanner] previous scan still running — skipping this tick to avoid overlap/OOM (consecutive skips: ${_skippedTicks})`);
      void hb({ tick_at: new Date(), skipped_ticks: _skippedTicks });
      return;
    }
    _skippedTicks = 0;
    scanInFlight = true;
    loopTick('crypto-scanner');
    const _t0 = Date.now();
    void hb({ tick_at: new Date(), skipped_ticks: 0 });

    // WATCHDOG. A scan that never settles freezes the engine permanently: the
    // re-entrancy guard keeps skipping every tick, and the run lock is held for
    // the process lifetime, so no replacement worker can start either.
    // Observed 2026-09-20: the worker stopped mid DeFi exit at 07:15:50 and did
    // nothing for the next six hours while holding the lock. The hang is inside
    // ethers' sendTransaction (gas estimation has no timeout of its own), so
    // nothing below this level can be relied on to return.
    //
    // The timed-out work cannot be cancelled — it dangles until its socket
    // gives up — but the LOOP must recover. Booking a close it might still
    // complete is prevented by the close-claim (the trade sits in 'closing')
    // and by the pre-flight balance check.
    const SCAN_TIMEOUT_MS = 4 * 60 * 1000; // > a 90s confirm wait plus overhead
    let _timedOut = false;
    const _watchdog = new Promise<void>((resolve) => setTimeout(() => { _timedOut = true; resolve(); }, SCAN_TIMEOUT_MS));

    Promise.race([runCryptocomEngineScan(), _watchdog])
      .then(() => {
        if (_timedOut) {
          console.error(`[cryptocom-scanner] scan EXCEEDED ${SCAN_TIMEOUT_MS / 1000}s and was abandoned — the loop continues so the engine cannot freeze. Check the heartbeat phase for where it hung.`);
          void hb({ scan_finished_at: new Date(), last_duration_ms: Date.now() - _t0, phase: 'timed_out', last_error: `scan abandoned after ${SCAN_TIMEOUT_MS / 1000}s` });
          return;
        }
        _scansCompleted++; // in-process count, for logs only — the durable one is incremented in SQL by hbFinishScan
        void hb({ last_error: null });
      })
      .catch((e: any) => { void hb({ scan_finished_at: new Date(), last_duration_ms: Date.now() - _t0, phase: 'error', last_error: String(e?.message ?? e).slice(0, 500) }); })
      .finally(() => { scanInFlight = false; });
  }, LOOP_INTERVAL_MS);
  console.log('[cryptocom-scanner] Background Crypto.com perpetuals scan loop started (60s tick, re-entrancy guarded, per-user throttled, strategies: trend_following/momentum/auto).');
  if (!_hbBooted) { _hbBooted = true; void hb({ booted_at: new Date(), phase: 'booted', skipped_ticks: 0, last_error: null }); }
    });
  };
  tryStart();
}
