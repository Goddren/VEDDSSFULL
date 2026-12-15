import { MarketDataProvider, MarketDataRequest, OHLCVBar, AssetType } from '../types';
import { rateLimiter } from '../rate-limiter';
import { getPipSize } from '../../utils/pipUtils';
import { fetchIndexFromYahoo, computeAtrFromBars, logIndexSource } from '../yahoo-index';

export interface FetchATRResult {
  atr: number;
  atrPercent: number;
  currentPrice: number;
  suggestedSL: {
    conservative: number;
    moderate: number;
    aggressive: number;
  };
  suggestedSLPips?: {
    conservative: number;
    moderate: number;
    aggressive: number;
  };
}

const TWELVE_DATA_BASE_URL = 'https://api.twelvedata.com';

const FOREX_PAIRS = ['EUR/USD', 'GBP/USD', 'USD/JPY', 'USD/CHF', 'AUD/USD', 'USD/CAD', 'NZD/USD', 
  'EUR/GBP', 'EUR/JPY', 'GBP/JPY', 'AUD/JPY', 'EUR/AUD', 'EUR/CAD', 'EUR/CHF',
  'XAU/USD', 'XAG/USD', 'XPT/USD', 'XPD/USD'];

const CRYPTO_PAIRS = ['BTC/USD', 'ETH/USD', 'XRP/USD', 'LTC/USD', 'ADA/USD', 'DOT/USD', 'DOGE/USD',
  'SOL/USD', 'AVAX/USD', 'MATIC/USD'];

// Twelve Data continuous contract symbol map for futures (exchange suffix required)
const FUTURES_TD_SYMBOL_MAP: Record<string, string> = {
  NQ: 'NQ1!:CME', MNQ: 'MNQ1!:CME', ES: 'ES1!:CME', MES: 'MES1!:CME',
  YM: 'YM1!:CBOT', MYM: 'MYM1!:CBOT', RTY: 'RTY1!:CME', M2K: 'M2K1!:CME',
  GC: 'GC1!:COMEX', MGC: 'MGC1!:COMEX', SI: 'SI1!:COMEX', SIL: 'SIL1!:COMEX',
  CL: 'CL1!:NYMEX', MCL: 'MCL1!:NYMEX', NG: 'NG1!:NYMEX', ZN: 'ZN1!:CBOT', ZB: 'ZB1!:CBOT',
};

// CFD broker index names → Twelvedata index symbols
const INDEX_TD_SYMBOL_MAP: Record<string, string> = {
  US30: 'DJI',      // Dow Jones Industrial Average
  US500: 'SPX',     // S&P 500
  US100: 'NDX',     // Nasdaq 100
  UK100: 'FTSE',    // FTSE 100
  GER40: 'DAX',     // DAX 40
  DE40: 'DAX',
  FRA40: 'CAC40',   // CAC 40
  JP225: 'N225',    // Nikkei 225
  JPN225: 'N225',
  AU200: 'AS51',    // ASX 200
  HK50: 'HSI',      // Hang Seng
};
const VALID_TD_INDEX_SYMBOLS = new Set(Object.values(INDEX_TD_SYMBOL_MAP));

// Broker instrument-name variants for the same underlying index (MT5/TradeLocker
// brokers name these differently — e.g. "WS30", "DOWJONES", "DJIA" all mean US30) —
// resolved to the canonical key above before the Twelvedata symbol lookup.
const INDEX_ALIAS_MAP: Record<string, string> = {
  WS30: 'US30', DJIA: 'US30', DOW: 'US30', DOW30: 'US30', DOWJONES: 'US30',
  USA30: 'US30', CASH30: 'US30', DJA: 'US30', WALLST30: 'US30', WALLSTREET30: 'US30',
  USWALL: 'US30', YM: 'US30',
  USTEC: 'US100', NASDAQ100: 'US100', NDX100: 'US100', NASDAQ: 'US100',
  NQ: 'US100', QQQ: 'US100', NDAQ: 'US100', NA100: 'US100', NASUSD: 'US100',
  TECH100: 'US100', USTECH100: 'US100', NASD100: 'US100', NAS100: 'US100',
  SPXUSD: 'US500', SP500USD: 'US500', USINDEX: 'US500', SPX500USD: 'US500',
  ES: 'US500', SPXC: 'US500', SP500C: 'US500', SPXUSDM: 'US500', SP500: 'US500', SPX500: 'US500',
  FTSE100: 'UK100', UKX: 'UK100',
  GER30: 'GER40', DAX30: 'GER40', DAX40: 'GER40',
  NKY: 'JP225', NIKKEI: 'JP225', N225: 'JP225',
  AUS200: 'AU200', ASX: 'AU200', ASX200: 'AU200',
  HSI: 'HK50',
};

export class TwelveDataProvider implements MarketDataProvider {
  name = 'twelvedata';
  supportedAssets: AssetType[] = ['forex', 'stock', 'crypto', 'index', 'futures'];
  
  private apiKey: string;
  
  constructor(apiKey: string) {
    this.apiKey = apiKey;
    // Dec 14 scan-hang fix: this was hardcoded to the FREE tier (8 req/min)
    // while the account is on a PAID plan (renewed Dec 14, $29/mo; key
    // verified working, only DJI/US30 404 as plan-excluded). One FX scan
    // needs up to ~24 calls on cache expiry (8 pairs x M15/H1/H4), so 8/min
    // guaranteed a multi-minute queue every cold scan. Default 30/min is
    // paid-plan-safe headroom for one scan burst; TWELVE_DATA_RPM overrides
    // (set 8 to restore free-tier pacing). A real 429 still throws below and
    // the pair is skipped honestly that cycle.
    rateLimiter.registerProvider(this.name, {
      maxRequests: Number(process.env.TWELVE_DATA_RPM) || 30,
      windowMs: 60 * 1000,
      retryAfterMs: 8000
    });
  }
  
  private normalizeSymbol(symbol: string, assetType: AssetType): string {
    let normalized = symbol.toUpperCase().replace('_', '/');

    if (assetType === 'futures') {
      const root = normalized.replace(/1!.*$/, '').replace(/:.*$/, '');
      return FUTURES_TD_SYMBOL_MAP[root] || `${root}1!:CME`;
    }

    if (assetType === 'index') {
      const root = normalized.replace(/1!.*$/, '').replace(/:.*$/, '');
      // Already a correct Twelvedata symbol (e.g. "DJI", "SPX") — pass through
      // untouched. Checked first so the suffix-stripping below never mangles
      // a symbol that's already right (e.g. stripping trailing "I" off "DJI").
      if (VALID_TD_INDEX_SYMBOLS.has(root)) return root;
      if (INDEX_TD_SYMBOL_MAP[root]) return INDEX_TD_SYMBOL_MAP[root];
      if (INDEX_ALIAS_MAP[root]) return INDEX_TD_SYMBOL_MAP[INDEX_ALIAS_MAP[root]] || INDEX_ALIAS_MAP[root];
      // Broker suffix variants — "US30.cash", "US30USD", "US30m" etc — none of
      // which match the exact-key lookups above and previously fell straight
      // through to Twelvedata unmapped, producing a 404.
      const stripped = root.replace(/[.#]/g, '').replace(/(CASH|USD|RAW|PRO|ECN|MT5|SB|[MCI])$/, '');
      const canonical = INDEX_ALIAS_MAP[stripped] || stripped;
      return INDEX_TD_SYMBOL_MAP[canonical] || canonical;
    }

    if (!normalized.includes('/')) {
      if (assetType === 'forex' && normalized.length === 6) {
        normalized = `${normalized.slice(0, 3)}/${normalized.slice(3)}`;
      } else if (assetType === 'crypto') {
        const cryptoBases = ['BTC', 'ETH', 'XRP', 'LTC', 'ADA', 'DOT', 'DOGE', 'SOL', 'AVAX', 'MATIC', 'BNB', 'LINK'];
        for (const base of cryptoBases) {
          if (normalized.startsWith(base)) {
            normalized = `${base}/${normalized.slice(base.length)}`;
            break;
          }
        }
      }
    }
    
    return normalized;
  }
  
  private mapTimeframe(timeframe: string): string {
    const map: Record<string, string> = {
      '1m': '1min',
      '5m': '5min',
      '15m': '15min',
      '30m': '30min',
      '1h': '1h',
      '4h': '4h',
      '1d': '1day',
      '1w': '1week'
    };
    return map[timeframe] || '1h';
  }
  
  isSymbolSupported(symbol: string, assetType: AssetType): boolean {
    const normalized = this.normalizeSymbol(symbol, assetType);
    
    if (assetType === 'forex') {
      return FOREX_PAIRS.some(p => p === normalized || p.replace('/', '') === normalized.replace('/', ''));
    }
    if (assetType === 'crypto') {
      return CRYPTO_PAIRS.some(p => p === normalized || p.replace('/', '') === normalized.replace('/', ''));
    }
    return true;
  }
  
  async fetchOHLCV(request: MarketDataRequest): Promise<OHLCVBar[]> {
    await rateLimiter.waitForSlot(this.name);
    
    const symbol = this.normalizeSymbol(request.symbol, request.assetType);
    const interval = this.mapTimeframe(request.timeframe);
    const outputSize = request.limit || 50;
    
    const url = new URL(`${TWELVE_DATA_BASE_URL}/time_series`);
    url.searchParams.set('symbol', symbol);
    url.searchParams.set('interval', interval);
    url.searchParams.set('outputsize', outputSize.toString());
    url.searchParams.set('apikey', this.apiKey);
    // Ask for UTC stamps: TwelveData defaults to the EXCHANGE timezone for
    // stocks/indices (and always for 1day/1week bars), returning offset-less
    // datetime strings that JS then parses as server-local — US indices
    // landed +4/+5h in the future (DST-varying). With UTC requested, the
    // parse below (explicit Z) is correct on any host.
    url.searchParams.set('timezone', 'UTC');
    
    try {
      rateLimiter.recordRequest(this.name);
      
      const response = await fetch(url.toString(), { signal: AbortSignal.timeout(Number(process.env.TWELVE_DATA_FETCH_TIMEOUT_MS) || 15_000) }); // Dec 14: no timeout = hung socket hangs the whole scan
      
      // Handle HTTP errors first
      if (response.status === 401) {
        throw new Error('Twelve Data API key is invalid or expired. Please check your TWELVE_DATA_API_KEY in secrets.');
      }
      if (response.status === 429) {
        throw new Error('Twelve Data rate limit exceeded (HTTP 429). Wait a moment and try again.');
      }
      if (!response.ok) {
        throw new Error(`Twelve Data API error: ${response.status} ${response.statusText}`);
      }
      
      const data = await response.json();
      
      if (data.status === 'error') {
        throw new Error(data.message || 'Twelve Data API error');
      }
      
      if (!data.values || !Array.isArray(data.values)) {
        throw new Error('Invalid response from Twelve Data');
      }
      
      return data.values.map((bar: any) => ({
        // Parse as UTC (see the timezone=UTC request above): a bare
        // "YYYY-MM-DD HH:mm:ss" would otherwise be read as server-local.
        timestamp: (() => { const d = String(bar.datetime || ''); return /(?:Z|[+-]\d{2}:?\d{2})$/.test(d) ? new Date(d).getTime() : new Date(d.replace(' ', 'T') + 'Z').getTime(); })(),
        open: parseFloat(bar.open),
        high: parseFloat(bar.high),
        low: parseFloat(bar.low),
        close: parseFloat(bar.close),
        volume: parseFloat(bar.volume) || 0
      })).reverse();
      
    } catch (error) {
      console.error(`Twelve Data fetch error for ${symbol}:`, error);
      throw error;
    }
  }
  
  /**
   * ATR dispatcher. For INDEX symbols the Twelve Data plan on this account
   * doesn't cover the instrument (DJI/NDX 404 on /atr and /price just like
   * /time_series), and this method historically had NO fallback at all —
   * so index ATR derives from Yahoo cash-index candles first, with Twelve
   * Data as the fallback (INDEX_YAHOO_PRIMARY=off restores Twelve Data
   * first). Both sources down = one clear error naming the symbol and
   * both sources. Non-index symbols go straight to Twelve Data, exactly
   * as before.
   */
  async fetchATR(symbol: string, assetType: AssetType, timeframe: string = '1d', period: number = 14): Promise<FetchATRResult> {
    if (assetType !== 'index') {
      return this.fetchATRFromTwelveData(symbol, assetType, timeframe, period);
    }
    const yahooFirst = process.env.INDEX_YAHOO_PRIMARY !== 'off';
    const fromTwelveData = async (): Promise<{ res: FetchATRResult | null; err: Error | null }> => {
      try {
        const r = await this.fetchATRFromTwelveData(symbol, assetType, timeframe, period);
        logIndexSource(symbol, 'twelvedata', 'ATR');
        return { res: r, err: null };
      } catch (err) {
        return { res: null, err: err instanceof Error ? err : new Error(String(err)) };
      }
    };
    let tdError: Error | null = null;
    if (yahooFirst) {
      const y = await this.fetchIndexATRFromYahoo(symbol, timeframe, period);
      if (y) return y;
      const t = await fromTwelveData();
      tdError = t.err;
      if (t.res) return t.res;
    } else {
      const t = await fromTwelveData();
      tdError = t.err;
      if (t.res) return t.res;
      const y = await this.fetchIndexATRFromYahoo(symbol, timeframe, period);
      if (y) return y;
    }
    const message = `Index data unavailable for ${symbol}: Yahoo returned no data and Twelve Data failed (${tdError ? tdError.message : 'unknown error'})`;
    console.error(`[market-data] ${message}`);
    throw new Error(message);
  }

  /** ATR computed from Yahoo cash-index candles; null when Yahoo has none. */
  private async fetchIndexATRFromYahoo(symbol: string, timeframe: string, period: number): Promise<FetchATRResult | null> {
    const bars = await fetchIndexFromYahoo({
      symbol,
      assetType: 'index',
      timeframe: timeframe as MarketDataRequest['timeframe'],
      limit: period + 5,
    }).catch(() => null);
    if (!bars || bars.length < 2) return null;
    const computed = computeAtrFromBars(bars, period);
    if (!computed || !(computed.atr > 0) || !(computed.currentPrice > 0)) return null;
    logIndexSource(symbol, 'yahoo', 'ATR');
    const { atr, currentPrice } = computed;
    return {
      atr,
      atrPercent: (atr / currentPrice) * 100,
      currentPrice,
      suggestedSL: {
        conservative: atr * 2,
        moderate: atr * 1.5,
        aggressive: atr
      }
    };
  }

  private async fetchATRFromTwelveData(symbol: string, assetType: AssetType, timeframe: string = '1d', period: number = 14): Promise<FetchATRResult> {
    await rateLimiter.waitForSlot(this.name);
    
    const normalizedSymbol = this.normalizeSymbol(symbol, assetType);
    const interval = this.mapTimeframe(timeframe);
    
    // Fetch ATR indicator
    const atrUrl = new URL(`${TWELVE_DATA_BASE_URL}/atr`);
    atrUrl.searchParams.set('symbol', normalizedSymbol);
    atrUrl.searchParams.set('interval', interval);
    atrUrl.searchParams.set('time_period', period.toString());
    atrUrl.searchParams.set('outputsize', '1');
    atrUrl.searchParams.set('apikey', this.apiKey);
    
    // Fetch current price
    const priceUrl = new URL(`${TWELVE_DATA_BASE_URL}/price`);
    priceUrl.searchParams.set('symbol', normalizedSymbol);
    priceUrl.searchParams.set('apikey', this.apiKey);
    
    try {
      rateLimiter.recordRequest(this.name);
      
      const _tdTimeoutMs = Number(process.env.TWELVE_DATA_FETCH_TIMEOUT_MS) || 15_000;
      const [atrResponse, priceResponse] = await Promise.all([
        fetch(atrUrl.toString(), { signal: AbortSignal.timeout(_tdTimeoutMs) }),
        fetch(priceUrl.toString(), { signal: AbortSignal.timeout(_tdTimeoutMs) })
      ]);
      
      // Handle HTTP errors with specific messaging
      if (atrResponse.status === 401 || priceResponse.status === 401) {
        throw new Error('Twelve Data API key is invalid or expired. Please check your TWELVE_DATA_API_KEY in secrets.');
      }
      if (atrResponse.status === 429 || priceResponse.status === 429) {
        throw new Error('Twelve Data rate limit exceeded (HTTP 429). Wait a moment and try again.');
      }
      if (!atrResponse.ok || !priceResponse.ok) {
        throw new Error(`Twelve Data API error: ATR ${atrResponse.status}, Price ${priceResponse.status}`);
      }
      
      const atrData = await atrResponse.json();
      const priceData = await priceResponse.json();
      
      if (atrData.status === 'error') {
        throw new Error(atrData.message || 'ATR fetch failed');
      }
      
      const atrValue = atrData.values && atrData.values[0] 
        ? parseFloat(atrData.values[0].atr) 
        : 0;
      const currentPrice = parseFloat(priceData.price) || 0;
      
      // Calculate ATR as percentage of price
      const atrPercent = currentPrice > 0 ? (atrValue / currentPrice) * 100 : 0;
      
      // Calculate suggested SL distances based on ATR multiples
      // Conservative: 2x ATR (wider, fewer stop-outs)
      // Moderate: 1.5x ATR (balanced)
      // Aggressive: 1x ATR (tighter, higher risk)
      const suggestedSL = {
        conservative: atrValue * 2,
        moderate: atrValue * 1.5,
        aggressive: atrValue * 1
      };
      
      // For forex pairs, convert to pips (assuming standard pip size)
      let suggestedSLPips: { conservative: number; moderate: number; aggressive: number } | undefined;
      
      if (assetType === 'forex') {
        // Canonical pip size. The old JPY-vs-everything multiplier also
        // covered metals (detectAssetType maps them to 'forex'), so a
        // $3.00 gold ATR read as ~30,000 suggested pips instead of 30
        // (XAG 10x over as well). Display/API-only, but wrong by 1000x.
        const pipSize = getPipSize(normalizedSymbol);
        suggestedSLPips = {
          conservative: Math.round(suggestedSL.conservative / pipSize),
          moderate: Math.round(suggestedSL.moderate / pipSize),
          aggressive: Math.round(suggestedSL.aggressive / pipSize)
        };
      }
      
      return {
        atr: atrValue,
        atrPercent,
        currentPrice,
        suggestedSL,
        suggestedSLPips
      };
      
    } catch (error) {
      console.error(`Twelve Data ATR fetch error for ${symbol}:`, error);
      throw error;
    }
  }
}
