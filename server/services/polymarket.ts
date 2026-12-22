/**
 * VEDD Polymarket BTC Live Service
 *
 * Fetches live BTC prediction market data from Polymarket's public Gamma API
 * and CLOB API for real-time YES/NO prices.
 *
 * Gamma API (market discovery): https://gamma-api.polymarket.com
 * CLOB API  (live prices):      https://clob.polymarket.com
 *
 * Short-term BTC markets are fetched first (soonest end date → most relevant
 * for 5-minute style predictions). Cache is kept to 30 s so the UI shows
 * near-real-time data without hammering the API.
 *
 * Dec 21, 2026 shadow-grading audit (Polymarket shadow: 0 rows ever): the
 * Gamma query used `tag=bitcoin` (not a real parameter — ignored) and
 * `sort_by=end_date_min` (invalid — 422), so the fallback returned the
 * default market list (2028 election markets), every question classified
 * neutral, the score pinned at 50, and the shadow lane's entry bar could
 * never clear. The query now uses tag_id=235 (Bitcoin), limit=100,
 * volume order, and an end-date window of +2h…+30d; bearish phrasing
 * ("dip to", …) classifies; the score caps per-market weight and excludes
 * near-resolved YES ≤2/≥98 markets; the returned pool is wider (25) so
 * shadow filters have something to filter; and every fetch carries
 * diagnostics (raw/directional/pool/scored/reject reason) the shadow lane
 * persists per cycle. Shadow/grading only — no order path here.
 */

const GAMMA_BASE = 'https://gamma-api.polymarket.com';
const CLOB_BASE  = 'https://clob.polymarket.com';

const CACHE_TTL_MS      = 30 * 1000;  // 30 s — "live" feel
const LIVE_CACHE_TTL_MS = 10 * 1000;  // 10 s — for the /btc-live endpoint

export interface PolymarketMarket {
  id: string;
  question: string;
  /** YES probability 0–100 */
  yesProbability: number;
  /** NO probability 0–100 */
  noProbability: number;
  /** Total $ volume traded */
  volume: number;
  /** ISO date string when market resolves */
  endDate: string | null;
  /** Whether this market has already resolved */
  closed: boolean;
  /** 'bullish' = YES means price up, 'bearish' = YES means price down */
  direction: 'bullish' | 'bearish' | 'neutral';
  /** Raw outcome labels */
  outcomes: string[];
  /** CLOB YES token ID for live price polling */
  yesTokenId?: string;
  /** CLOB NO token ID */
  noTokenId?: string;
  /** True if price came from live CLOB feed */
  livePrice?: boolean;
  /** Milliseconds until market resolves (null if no end date) */
  msUntilEnd?: number | null;
}

export interface PolymarketFetchDiagnostics {
  /** Markets Gamma returned for the tag_id=235 query. */
  rawCount: number;
  /** Raw markets whose question classified bullish or bearish. */
  directionalCount: number;
  /** Markets in the returned pool after volume/block/window filters. */
  poolCount: number;
  /** Pool markets that actually entered the score (YES 3–97). */
  scoredCount: number;
  /** Why the pool/score is empty, or null when the fetch was usable. */
  rejectReason: string | null;
  fetchedAt: string;
}

export interface PolymarketBTCSentiment {
  overallBullishScore: number;
  sentimentLabel: 'Very Bullish' | 'Bullish' | 'Neutral' | 'Bearish' | 'Very Bearish';
  markets: PolymarketMarket[];
  confidenceAdjustment: number;
  reason: string;
  fetchedAt: string;
  fromCache: boolean;
  /** Whether this response used live CLOB prices */
  livePrices?: boolean;
  /** Seconds until cache expires */
  cacheExpiresIn?: number;
  /** Fetch funnel diagnostics (raw → directional → pool → scored). */
  diagnostics?: PolymarketFetchDiagnostics;
}

// ─── In-memory caches ────────────────────────────────────────────────────────

let cachedSentiment:     PolymarketBTCSentiment | null = null;
let cacheTimestamp       = 0;
let cachedLiveSentiment: PolymarketBTCSentiment | null = null;
let liveCacheTimestamp   = 0;

// ─── Direction classifier ────────────────────────────────────────────────────

export function classifyPolymarketDirection(question: string): 'bullish' | 'bearish' | 'neutral' {
  const q = question.toLowerCase();
  if (
    q.includes('below') || q.includes('under $') || q.includes('crash') ||
    q.includes('drop to') || q.includes('drop below') || q.includes('drops to') ||
    q.includes('drops below') || q.includes('fall below') || q.includes('fall to') ||
    q.includes('falls below') || q.includes('falls to') || q.includes('lose') ||
    q.includes('dip to') || q.includes('dip below') || q.includes('dips to') ||
    q.includes('dips below') || q.includes('decline to') || q.includes('declines to') ||
    q.includes('sink to') || q.includes('sinks below') || q.includes('down to $') ||
    (q.includes('less than') && (q.includes('btc') || q.includes('bitcoin')))
  ) return 'bearish';
  if (
    q.includes('above') || q.includes('exceed') || q.includes('over $') ||
    q.includes('reach $') || q.includes('hit $') || q.includes('cross $') ||
    q.includes('surpass') || q.includes('higher than') ||
    q.includes('rise to') || q.includes('rises to') || q.includes('climb to') ||
    (q.includes('at least') && (q.includes('btc') || q.includes('bitcoin')))
  ) return 'bullish';
  return 'neutral';
}
const classifyDirection = classifyPolymarketDirection;

/** Score from the pool: volume-weighted bullish %, with each market's
 *  weight capped at 2× the pool's median volume (floor $1k) so one
 *  mega-volume market cannot pin the score alone, and near-resolved
 *  markets (YES ≤2 or ≥98) excluded — they carry no live sentiment.
 *  No scored markets → 50 (neutral), with scoredCount saying why. Pure. */
export function computePolymarketBullishScore(
  markets: Array<Pick<PolymarketMarket, 'direction' | 'yesProbability' | 'volume'>>,
): { score: number; scoredCount: number; excludedExtreme: number } {
  const eligible = markets.filter(m => m.direction !== 'neutral');
  const scored = eligible.filter(m => m.yesProbability > 2 && m.yesProbability < 98);
  const excludedExtreme = eligible.length - scored.length;
  if (!scored.length) return { score: 50, scoredCount: 0, excludedExtreme };
  const vols = scored.map(m => Math.max(0, m.volume)).sort((a, b) => a - b);
  const mid = Math.floor(vols.length / 2);
  const median = vols.length % 2 ? vols[mid] : (vols[mid - 1] + vols[mid]) / 2;
  const cap = Math.max(1000, median * 2);
  let totalWeight = 0;
  let weightedBull = 0;
  for (const m of scored) {
    const w = Math.min(Math.max(0, m.volume), cap);
    const bull = m.direction === 'bullish' ? m.yesProbability : 100 - m.yesProbability;
    weightedBull += bull * w;
    totalWeight += w;
  }
  const score = totalWeight > 0 ? Math.round(weightedBull / totalWeight) : 50;
  return { score, scoredCount: scored.length, excludedExtreme };
}

function computeSentimentLabel(score: number): PolymarketBTCSentiment['sentimentLabel'] {
  if (score >= 70) return 'Very Bullish';
  if (score >= 55) return 'Bullish';
  if (score >= 45) return 'Neutral';
  if (score >= 30) return 'Bearish';
  return 'Very Bearish';
}

function computeConfidenceAdjustment(score: number, dir?: 'BUY' | 'SELL'): number {
  if (!dir) return 0;
  const raw = Math.round(((score - 50) / 50) * 8);
  return dir === 'BUY' ? raw : -raw;
}

function buildReason(score: number, label: string, adj: number, dir?: 'BUY' | 'SELL'): string {
  if (!dir) return `Polymarket BTC: ${label} (${score}% bullish)`;
  const alignText = adj > 0 ? `aligns with ${dir}` : adj < 0 ? `conflicts with ${dir}` : 'neutral vs';
  const adjText   = adj !== 0 ? ` → ${adj > 0 ? '+' : ''}${adj}%` : ' → no adjustment';
  return `📊 Polymarket BTC: ${label} (${score}%) ${alignText}${adjText}`;
}

// ─── CLOB live price fetcher ─────────────────────────────────────────────────

/**
 * Fetch current mid prices for up to 20 token IDs in a single CLOB call.
 * Returns a map of tokenId → price (0–1 float).
 */
async function fetchCLOBPrices(tokenIds: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (!tokenIds.length) return map;

  try {
    for (let i = 0; i < tokenIds.length; i += 20) {
      const ids = tokenIds.slice(i, i + 20).join(',');
      const res = await fetch(`${CLOB_BASE}/prices?token_ids=${ids}`, {
        headers: { 'Accept': 'application/json', 'User-Agent': 'VEDD-Trading-AI/1.0' },
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) continue;
      const data = await res.json() as any[];
      if (Array.isArray(data)) {
        for (const item of data) {
          if (item?.token_id && item?.price != null) {
            map.set(item.token_id, parseFloat(item.price));
          }
        }
      }
    }
  } catch { /* ignore — fall back to Gamma prices */ }

  return map;
}

// ─── Gamma market fetcher ─────────────────────────────────────────────────────

/** Gamma discovery query: Bitcoin tag (tag_id=235), active/open only,
 *  top 100 by volume, resolving in +2h…+30d. The old query
 *  (`tag=bitcoin&sort_by=end_date_min`) was invalid on both params — the
 *  fallback silently returned unrelated default markets. Pure. */
export function buildGammaBtcMarketsUrl(nowMs: number, limit = 100): string {
  const min = new Date(nowMs + 2 * 3_600_000).toISOString();
  const max = new Date(nowMs + 30 * 24 * 3_600_000).toISOString();
  const params = new URLSearchParams({
    tag_id: '235', active: 'true', closed: 'false',
    limit: String(Math.max(1, Math.min(100, Math.floor(limit) || 100))),
    order: 'volume_num', ascending: 'false',
    end_date_min: min, end_date_max: max,
  });
  return `${GAMMA_BASE}/markets?${params.toString()}`;
}

/** Wider pool than the old top-8: shadow entry filters (direction, 2h
 *  close guard, 5–95 band, one-open dedupe) need candidates to filter. */
export const POLYMARKET_POOL_SIZE = 25;

async function fetchBTCMarketsFromGamma(limit = 100): Promise<{ markets: PolymarketMarket[]; diagnostics: PolymarketFetchDiagnostics }> {
  const now = Date.now();
  const res = await fetch(buildGammaBtcMarketsUrl(now, limit), {
    headers: { 'Accept': 'application/json', 'User-Agent': 'VEDD-Trading-AI/1.0' },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`Polymarket Gamma API ${res.status}`);

  const raw = await res.json() as any[];
  if (!Array.isArray(raw)) throw new Error('Unexpected Gamma response');

  const markets: PolymarketMarket[] = [];
  let directionalCount = 0;

  for (const item of raw) {
    const direction = classifyDirection(item.question || '');
    if (direction === 'neutral') continue;
    directionalCount++;

    const outcomes: string[] = (() => {
      try { return Array.isArray(item.outcomes) ? item.outcomes : JSON.parse(item.outcomes || '["Yes","No"]'); }
      catch { return ['Yes', 'No']; }
    })();

    const prices: number[] = (() => {
      try {
        const p = Array.isArray(item.outcomePrices) ? item.outcomePrices : JSON.parse(item.outcomePrices || '[0.5,0.5]');
        return p.map((x: any) => parseFloat(String(x)));
      } catch { return [0.5, 0.5]; }
    })();

    const clobTokenIds: string[] = (() => {
      try { return Array.isArray(item.clobTokenIds) ? item.clobTokenIds : JSON.parse(item.clobTokenIds || '[]'); }
      catch { return []; }
    })();

    const endDate   = item.endDate || item.endDateIso || null;
    const msUntilEnd = endDate ? new Date(endDate).getTime() - now : null;
    const volume    = parseFloat(item.volumeNum ?? item.volume ?? '0') || 0;
    const yesProb   = Math.round((prices[0] ?? 0.5) * 100);

    markets.push({
      id:           item.id || item.conditionId || '',
      question:     item.question || 'Unknown market',
      yesProbability: yesProb,
      noProbability:  100 - yesProb,
      volume,
      endDate,
      closed:       item.closed ?? false,
      direction,
      outcomes,
      yesTokenId:   clobTokenIds[0] || undefined,
      noTokenId:    clobTokenIds[1] || undefined,
      msUntilEnd:   msUntilEnd,
    });
  }

  // Block obviously long-term / meme speculative markets
  const BLOCK_PHRASES = [
    'gta', 'grand theft', 'before 20', 'by 202', 'end of 202',
    'never', 'all time high', 'all-time high', 'ath', 'halving',
    'etf', 'election', 'president', 'trump', 'biden',
    '$1 million', '$1m', '1,000,000', '500,000', '$500k',
  ];
  function isBlockedMarket(question: string): boolean {
    const q = question.toLowerCase();
    return BLOCK_PHRASES.some(p => q.includes(p));
  }

  const minMs = 2 * 3_600_000;              // +2h (shadow close guard parity)
  const maxMs = 30 * 24 * 60 * 60 * 1000;   // +30d
  const pool = markets
    .filter(m => m.volume > 500)
    .filter(m => !isBlockedMarket(m.question))
    .filter(m => m.msUntilEnd != null && m.msUntilEnd >= minMs && m.msUntilEnd <= maxMs)
    .sort((a, b) => b.volume - a.volume)
    .slice(0, POLYMARKET_POOL_SIZE);

  const { scoredCount } = computePolymarketBullishScore(pool);
  const rejectReason = raw.length === 0 ? 'no_raw_markets'
    : directionalCount === 0 ? 'no_directional_markets'
    : pool.length === 0 ? 'pool_empty_after_filters'
    : scoredCount === 0 ? 'all_markets_extreme_yes'
    : null;

  return {
    markets: pool,
    diagnostics: {
      rawCount: raw.length, directionalCount, poolCount: pool.length,
      scoredCount, rejectReason, fetchedAt: new Date(now).toISOString(),
    },
  };
}

// ─── Live fetch: Gamma + CLOB price overlay ──────────────────────────────────

async function fetchLiveBTCMarkets(): Promise<{ markets: PolymarketMarket[]; livePrices: boolean; diagnostics: PolymarketFetchDiagnostics }> {
  const { markets, diagnostics } = await fetchBTCMarketsFromGamma(100);

  // Collect all YES token IDs and fetch live CLOB prices in one batch
  const tokenIds = markets.map(m => m.yesTokenId).filter(Boolean) as string[];
  const clobPrices = await fetchCLOBPrices(tokenIds);

  let livePricesApplied = false;
  const enriched = markets.map(m => {
    if (m.yesTokenId && clobPrices.has(m.yesTokenId)) {
      const livePrice = clobPrices.get(m.yesTokenId)!;
      livePricesApplied = true;
      return {
        ...m,
        yesProbability: Math.round(livePrice * 100),
        noProbability:  Math.round((1 - livePrice) * 100),
        livePrice: true,
      };
    }
    return m;
  });

  return { markets: enriched, livePrices: livePricesApplied, diagnostics };
}

// ─── Sentiment builder ────────────────────────────────────────────────────────

function buildSentiment(
  markets: PolymarketMarket[],
  livePrices: boolean,
  fromCache: boolean,
  signalDirection?: 'BUY' | 'SELL',
  cacheAge?: number,
  diagnostics?: PolymarketFetchDiagnostics,
): PolymarketBTCSentiment {
  const { score: overallBullishScore, scoredCount } = computePolymarketBullishScore(markets);
  // CLOB overlay can move a market into/out of the extreme band after the
  // Gamma-side diagnostics were counted — refresh scoredCount/rejectReason
  // against the prices the score actually used.
  const diag = diagnostics ? {
    ...diagnostics, scoredCount,
    rejectReason: diagnostics.poolCount === 0 ? diagnostics.rejectReason
      : scoredCount === 0 ? 'all_markets_extreme_yes' : null,
  } : undefined;
  const sentimentLabel      = computeSentimentLabel(overallBullishScore);
  const adj                 = computeConfidenceAdjustment(overallBullishScore, signalDirection);
  const reason              = buildReason(overallBullishScore, sentimentLabel, adj, signalDirection);

  return {
    overallBullishScore,
    sentimentLabel,
    markets,
    confidenceAdjustment: adj,
    reason,
    fetchedAt: new Date().toISOString(),
    fromCache,
    livePrices,
    cacheExpiresIn: fromCache && cacheAge != null
      ? Math.max(0, Math.round((CACHE_TTL_MS - cacheAge) / 1000))
      : undefined,
    diagnostics: diag,
  };
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Standard BTC sentiment — 30-second cache with CLOB price overlay.
 * Used by the engine and general sentiment display.
 */
export async function getPolymarketBTCSentiment(
  signalDirection?: 'BUY' | 'SELL',
  forceRefresh = false,
): Promise<PolymarketBTCSentiment> {
  const now = Date.now();
  const age = now - cacheTimestamp;

  if (!forceRefresh && cachedSentiment && age < CACHE_TTL_MS) {
    return {
      ...buildSentiment(cachedSentiment.markets, cachedSentiment.livePrices ?? false, true, signalDirection, age, cachedSentiment.diagnostics),
    };
  }

  try {
    const { markets, livePrices, diagnostics } = await fetchLiveBTCMarkets();
    const result = buildSentiment(markets, livePrices, false, signalDirection, undefined, diagnostics);
    cachedSentiment  = result;
    cacheTimestamp   = now;
    return result;
  } catch (err: any) {
    if (cachedSentiment) {
      return { ...cachedSentiment, fromCache: true, confidenceAdjustment: 0, reason: 'Polymarket: using stale cache (fetch failed)' };
    }
    throw err;
  }
}

/**
 * Live BTC predictions — 10-second cache with CLOB prices.
 * Used by the /api/polymarket/btc-live endpoint for the real-time UI panel.
 */
export async function getPolymarketBTCLive(): Promise<PolymarketBTCSentiment> {
  const now = Date.now();
  const age = now - liveCacheTimestamp;

  if (cachedLiveSentiment && age < LIVE_CACHE_TTL_MS) {
    return { ...cachedLiveSentiment, fromCache: true, cacheExpiresIn: Math.max(0, Math.round((LIVE_CACHE_TTL_MS - age) / 1000)) };
  }

  try {
    const { markets, livePrices, diagnostics } = await fetchLiveBTCMarkets();
    const result = buildSentiment(markets, livePrices, false, undefined, undefined, diagnostics);
    cachedLiveSentiment = result;
    liveCacheTimestamp  = now;
    return result;
  } catch (err: any) {
    if (cachedLiveSentiment) {
      return { ...cachedLiveSentiment, fromCache: true, reason: 'Using stale data — Polymarket temporarily unavailable' };
    }
    throw err;
  }
}

export function clearPolymarketCache(): void {
  cachedSentiment     = null;
  cacheTimestamp      = 0;
  cachedLiveSentiment = null;
  liveCacheTimestamp  = 0;
}

export function getCachedPolymarketSentiment(): PolymarketBTCSentiment | null {
  return cachedSentiment;
}
