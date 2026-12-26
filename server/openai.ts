import OpenAI from "openai";
import { ChartAnalysisResponse, TrendCell } from "@shared/types";
import { CAROUSEL_VISUAL_TYPES, ensureSlideVisual } from "@shared/carousel-slide-visual";
import { SUBJECT_IMAGE_IDS } from "@shared/subject-images";
import type { LessonVisual } from "@shared/academy-lesson-visuals";
import fs from "fs";
import { getStrategyContext, formatStrategyContextForPrompt } from "./services/github-strategy-context";
type PerformanceStats = Record<string, unknown>;
import { getLearnedInsights, getWinningStrategyPatterns } from "./services/confirmation-learning";
import { recordAiUsage, isUnderPlatformKeyCostCap } from "./ai-usage";
import { aiBudgetAllEnginesEnabled, engineAiBudgetGate, engineAiBudgetError, meterEngineAiConfirmation, noteEngineAiBudgetBlock, shouldLogBudgetBlock, engineAiBudgetCents, type EngineAiLane } from "./services/ai-engine-budget";
import { aiKeyHealthEnabled, keyFingerprint, isKeyBenched, isPlatformKeyBenched, noteKeyFailure, notePlatformKeyFailure, noteKeySuccess, notePlatformKeySuccess, tryConsumePlatformFallback, platformFallbackDailyCap, keyHealthExhaustedError } from "./services/ai-key-health";
import { getPipSize, getPipValue } from "./utils/pipUtils";
import { canonicalIndexSymbol } from "./utils/symbolAliases";

// Top-8 industry-proven profitable strategies — injected into 2nd confirmation
const TOP_PROFITABLE_STRATEGIES = [
  { name: "ICT AMD Kill Zone", pairs: ["XAUUSD","GBPUSD","EURUSD"], description: "Asian Range defined 02:00–05:00 UTC. London open (06:00–08:00) raids Asian low, price reverses. Entry on M15 OB inside Asian boundary + FVG fill. NY session sweeps AMD high.", winConditions: "FVG fill + bullish engulf at OB, ADX > 25, ictMacroValid = true", riskNote: "Avoid if NFP/FOMC within 4h" },
  { name: "SMC Order Block Raid", pairs: ["GBPJPY","USDJPY","XAUUSD"], description: "Weekly/Daily OB identified. H4 price sweeps below OB, wicks back inside. Enter on M15 BOS above OB bottom.", winConditions: "Volume spike on wick, RSI divergence on M15, BOS confirmed", riskNote: "Invalid if OB broken on close" },
  { name: "VWAP Bounce Mean Reversion", pairs: ["EURUSD","GBPUSD","USDJPY"], description: "Price deviates >1.5 SD from VWAP during NY session (13:00–17:00 UTC). Fade at VWAP SD band when RSI > 75 or < 25.", winConditions: "RSI divergence, VWAP reclaim candle, ADX < 20", riskNote: "Do not trade against trend if ADX > 35" },
  { name: "Breaker Block Continuation", pairs: ["GBPUSD","EURUSD"], description: "Failed OB becomes a breaker. Price sweeps through OB creating BOS, then retests old OB as resistance/support. Trade continuation.", winConditions: "Clean BOS on H1, retest holds on M15, RSI 40-60 on retest", riskNote: "Requires at least 2 prior OB tests" },
  { name: "Fair Value Gap Fill", pairs: ["XAUUSD","GBPJPY","NAS100"], description: "3-candle imbalance FVG on M15/H1. Price returns to 50% gap level. Trade continuation after 50% fill holds.", winConditions: "FVG from strong impulsive move, ADX > 30, volume on imbalance candles", riskNote: "Full-fill FVGs (100%) less reliable" },
  { name: "London-NY Overlap Momentum", pairs: ["GBPUSD","EURUSD","GBPJPY"], description: "10:00–12:00 UTC peak liquidity. Breakout of London AM range (07:00–10:00). 15m close outside range is entry trigger.", winConditions: "15m close + retest of range, ADX > 28, volume above 20-period avg", riskNote: "High false-breakout rate without NY catalyst" },
  { name: "PDH/PDL Liquidity Sweep", pairs: ["EURUSD","GBPUSD","USDJPY","XAUUSD"], description: "PDH or PDL swept by 5–15 pips at session open. Immediate rejection pin bar/engulf on M5/M15. Enter reversal targeting 50% of prior day range.", winConditions: "Wick > body on sweep candle, OB within 20 pips, ictMacroValid = true", riskNote: "Must close below/above sweep wick for invalidation" },
  { name: "ICT Macro HTF Confluence", pairs: ["XAUUSD","GBPUSD","EURUSD"], description: "Trade only when M15 aligns with H4 and D1 trend. Active ICT macro time (02:00, 08:30, 10:00, 14:00 UTC). OB + FVG + EQ levels on H4.", winConditions: "All 3 timeframes aligned, minimum 2 confluence factors, London/NY session", riskNote: "Skip if only 1 confluence factor present" },
] as const;

function getRelevantStrategies(symbol: string): string {
  const relevant = TOP_PROFITABLE_STRATEGIES.filter(s =>
    s.pairs.some(p => symbol.toUpperCase().includes(p) || p.includes(symbol.toUpperCase().replace('USD','').replace('PIPS','')))
    || (s.pairs as unknown as string[]).includes(symbol.toUpperCase())
  ).slice(0, 3);
  if (relevant.length === 0) return TOP_PROFITABLE_STRATEGIES.slice(0, 3).map(s => `• ${s.name}: ${s.winConditions}`).join('\n');
  return relevant.map(s => `• ${s.name}: ${s.description} | Win: ${s.winConditions} | Risk: ${s.riskNote}`).join('\n');
}

// Export all 8 strategies for use in weekly plan generation and other modules
export function getAllStrategiesForPairs(pairList: string[]): string {
  const seen = new Set<string>();
  const results: string[] = [];
  for (const pair of pairList) {
    const relevant = TOP_PROFITABLE_STRATEGIES.filter(s =>
      s.pairs.some(p => pair.toUpperCase().replace('/','').includes(p) || p.includes(pair.toUpperCase().replace('/','').replace('USD','').replace('PIPS','')))
      || (s.pairs as unknown as string[]).includes(pair.toUpperCase().replace('/',''))
    );
    for (const s of relevant) {
      if (!seen.has(s.name)) {
        seen.add(s.name);
        results.push(`• ${s.name} (${s.pairs.join(', ')})\n  Setup: ${s.description}\n  Win conditions: ${s.winConditions}\n  Risk note: ${s.riskNote}`);
      }
    }
  }
  // Always include at least the top 4 even if no pair match
  if (results.length < 4) {
    for (const s of TOP_PROFITABLE_STRATEGIES) {
      if (!seen.has(s.name)) {
        seen.add(s.name);
        results.push(`• ${s.name} (${s.pairs.join(', ')})\n  Setup: ${s.description}\n  Win conditions: ${s.winConditions}\n  Risk note: ${s.riskNote}`);
        if (results.length >= 5) break;
      }
    }
  }
  return results.join('\n\n');
}

// Asset-specific analysis configurations for improved accuracy
interface AssetSpecificConfig {
  assetType: 'forex' | 'gold' | 'crypto' | 'indices';
  volatilityMultiplier: number;
  atrMultiplier: number;
  minimumConfirmations: number;
  sessionBias: string[];
  correlationAssets: string[];
  specialConsiderations: string[];
}

function getAssetSpecificConfig(symbol: string): AssetSpecificConfig {
  const cleanSymbol = symbol.toUpperCase().replace(/[^A-Z0-9]/g, '');
  
  // Gold/Precious Metals Configuration
  if (cleanSymbol.includes('XAU') || cleanSymbol.includes('GOLD')) {
    return {
      assetType: 'gold',
      volatilityMultiplier: 1.5,
      atrMultiplier: 2.0,
      minimumConfirmations: 3,
      sessionBias: ['London Session', 'New York Session'],
      correlationAssets: ['DXY (inverse)', 'US Treasury Yields (inverse)', 'Silver XAG'],
      specialConsiderations: [
        'Gold is a safe-haven asset - analyze risk sentiment',
        'Strong inverse correlation with USD strength (DXY)',
        'Reacts sharply to Fed rate decisions and inflation data',
        'Higher volatility during London/NY session overlap',
        'Consider geopolitical tensions as bullish catalyst',
        'Widen stop losses by 1.5-2x due to higher pip value volatility',
        'Look for exhaustion patterns at psychological levels ($1900, $2000, $2100)',
        'Volume spikes often precede major reversals'
      ]
    };
  }
  
  // Bitcoin/Crypto Configuration  
  if (cleanSymbol.includes('BTC') || cleanSymbol.includes('BITCOIN') || 
      cleanSymbol.includes('ETH') || cleanSymbol.includes('CRYPTO')) {
    return {
      assetType: 'crypto',
      volatilityMultiplier: 2.0,
      atrMultiplier: 2.5,
      minimumConfirmations: 4,
      sessionBias: ['24/7 - Focus on high volume periods'],
      correlationAssets: ['NASDAQ/Tech stocks', 'Ethereum ETH', 'Total Crypto Market Cap'],
      specialConsiderations: [
        'BTC trades 24/7 - volatility can spike any time',
        'Weekend volatility often higher with lower liquidity',
        'Whale wallet movements can cause sudden price swings',
        'ETF inflows/outflows significantly impact price',
        'Halving cycles create long-term bullish bias every 4 years',
        'Regulatory news causes extreme volatility - widen stops by 2x minimum',
        'Key psychological levels: $30k, $40k, $50k, $60k, $70k, $100k',
        'Look for CME gap fills as potential targets',
        'Funding rates indicate market sentiment (high = potential reversal)',
        'On-chain metrics (active addresses, exchange flows) provide context',
        'Correlation with risk assets during macro uncertainty'
      ]
    };
  }
  
  // Equity Index Configuration (US30, NAS100, SPX500, UK100, GER40, DAX, etc.)
  const INDEX_SYMBOLS = ['US30','NAS100','SPX500','US500','UK100','GER40','DAX','AUS200','HK50','JP225','FRA40','NASDAQ','DOW','SP500','WALLST','DJ30','USTEC'];
  if (INDEX_SYMBOLS.some(idx => cleanSymbol.includes(idx))) {
    return {
      assetType: 'index',
      volatilityMultiplier: 1.2,
      atrMultiplier: 1.5,
      minimumConfirmations: 2,
      sessionBias: ['New York Session (09:30–16:00 EST)', 'London Session (08:00–17:00 GMT)'],
      correlationAssets: ['VIX (inverse)', 'USD strength', 'Treasury yields', 'SPX leads NAS100/US30'],
      specialConsiderations: [
        'Entry prices must be within 15–50 points of current price — not hundreds of points away',
        'Stop loss: 50–150 points from entry depending on ATR',
        'Take profit: 100–400 points targeting key levels',
        'US30 moves 200–500 points on a typical day — scale entries accordingly',
        'Avoid entries more than 100 points from current price — they will never fill',
        'NY open (09:30 EST) and EU open (08:00 GMT) are highest probability windows',
        'VIX above 25 = elevated volatility, widen SL by 1.5x',
        'SPX500 direction often leads US30 and NAS100',
        'Psychological round numbers (e.g., 40000, 44500) act as magnets and resistance'
      ]
    };
  }

  // Default Forex Configuration
  return {
    assetType: 'forex',
    volatilityMultiplier: 1.0,
    atrMultiplier: 1.5,
    minimumConfirmations: 2,
    sessionBias: ['Session depends on pair'],
    correlationAssets: ['Related pairs'],
    specialConsiderations: ['Standard forex analysis applies']
  };
}

// Generate asset-specific prompt additions for AI analysis
function getAssetSpecificPrompt(symbol: string): string {
  const config = getAssetSpecificConfig(symbol);
  
  if (config.assetType === 'gold') {
    return `
    
    GOLD/XAU SPECIFIC ANALYSIS (CRITICAL FOR ACCURACY):
    
    Gold is a HIGH-VOLATILITY precious metal with unique characteristics:
    
    1. VOLATILITY ADJUSTMENT:
       - Gold moves in larger pip increments than forex
       - Standard stop losses often get hit prematurely
       - MANDATORY: Widen all stop losses by 1.5-2x compared to forex
       - Use ATR 2x minimum for stop loss calculations
       
    2. CORRELATION CHECK (Must analyze):
       - Check USD strength context (strong USD = bearish gold)
       - Consider Treasury yield direction (rising yields = bearish gold)
       - Evaluate overall risk sentiment (risk-off = bullish gold)
       
    3. SESSION TIMING:
       - Best trading: London-NY overlap (13:00-17:00 GMT)
       - Avoid: Low liquidity Asian session for entries
       - News: Fed speeches, CPI data cause extreme moves
       
    4. PATTERN RELIABILITY:
       - Candlestick patterns need STRONGER confirmation on gold
       - Wait for volume confirmation before entry
       - Psychological levels ($1900, $2000, $2100) act as magnets
       
    5. SIGNAL REQUIREMENTS:
       - Require minimum 3 confirmations before signaling BUY/SELL
       - Single indicator signals are NOT sufficient for gold
       - If unsure, signal should be NEUTRAL with reduced confidence
       
    6. STOP LOSS RULES FOR GOLD:
       - Minimum 200-300 pips from entry (gold pips are 0.10, so 300 pips = $30)
       - Place below/above significant swing points
       - Never use tight stops on gold - they will get hunted`;
  }
  
  if (config.assetType === 'crypto') {
    return `
    
    BITCOIN/CRYPTO SPECIFIC ANALYSIS (CRITICAL FOR ACCURACY):
    
    Bitcoin is an EXTREMELY HIGH-VOLATILITY asset with unique characteristics:
    
    1. VOLATILITY ADJUSTMENT:
       - BTC can move 2-5% in hours, 10%+ on volatile days
       - Standard forex stop losses are COMPLETELY INADEQUATE
       - MANDATORY: Use ATR 2.5x minimum for stop loss calculations
       - Accept wider stops to avoid premature stop-outs
       
    2. MARKET STRUCTURE:
       - 24/7 trading means no session gaps (except CME futures)
       - Weekend often sees lower liquidity + higher volatility
       - Whale movements create sudden wicks - plan for them
       
    3. CONFIRMATION REQUIREMENTS:
       - Require minimum 4 confirmations for BTC signals
       - Single timeframe analysis is INSUFFICIENT
       - Volume must strongly confirm the direction
       - RSI extremes (>80, <20) more reliable than mid-range
       
    4. KEY LEVELS:
       - Psychological: $30k, $40k, $50k, $60k, $70k, $100k
       - CME gap levels often get filled
       - Previous all-time highs become strong support/resistance
       
    5. SENTIMENT FACTORS:
       - ETF flows (Blackrock, Fidelity) significantly move price
       - Funding rates: High positive = potential short squeeze, high negative = potential long squeeze
       - Fear & Greed Index provides context
       
    6. STOP LOSS RULES FOR BTC:
       - Minimum $1,000-$2,000 from entry point
       - Place below/above significant swing points
       - Use percentage-based stops (2-5% from entry)
       - Factor in potential wick hunting before major moves
       
    7. SIGNAL CONFIDENCE:
       - Be MORE CONSERVATIVE with confidence ratings
       - "High" confidence requires 4+ confirmations
       - Single indicator signals should be "Low" confidence maximum`;
  }
  
  if (config.assetType === 'index') {
    return `

    EQUITY INDEX SPECIFIC ANALYSIS (CRITICAL FOR ACCURACY — US30/NAS100/SPX500/UK100/GER40):

    Equity indices move in POINTS, not forex pips. Entry prices MUST be realistic:

    1. ENTRY PRICE RULES (MOST IMPORTANT):
       - Entry must be within 15–50 points of CURRENT price for US30/NAS100
       - NEVER suggest an entry more than 100 points from current price — it will NEVER trigger
       - For limit orders: entry 10–30 points from current price (pullback to key level)
       - For stop orders: entry 10–25 points beyond current price (breakout confirmation)
       - US30 typical daily range: 200–500 points — calibrate entries to this scale

    2. STOP LOSS RULES:
       - US30/NAS100: Stop loss 50–150 points from entry
       - SPX500: Stop loss 15–50 points from entry
       - Place stops below/above the nearest swing high/low or session open
       - Avoid stops tighter than 30 points on US30 (noise will stop you out)

    3. TAKE PROFIT RULES:
       - Minimum 1.5:1 R:R required
       - US30: TP targets 100–400 points from entry
       - Target the nearest round number (e.g., 44000, 44500, 45000)
       - Multi-target: partial at 100 pts, full at 200–300 pts

    4. SESSION TIMING:
       - Best: NY open 09:30–11:00 EST, EU open 08:00–10:00 GMT
       - Avoid: 12:00–14:00 EST lunch lull (low liquidity, choppy)
       - Watch: Fed speeches, CPI, NFP cause 200–500 pt spikes

    5. CORRELATION:
       - Check SPX direction before US30 entries (SPX leads)
       - VIX rising = bearish pressure; VIX falling = bullish confirmation
       - Strong USD often weighs on indices

    6. ALL PRICE LEVELS IN YOUR RESPONSE must be realistic index values:
       - US30 is currently near ${symbol.includes('US30') || symbol.includes('DOW') ? '~44,000–45,000' : 'check current price'} — use real nearby levels
       - Return entry/SL/TP as actual price values, NOT pip distances`;
  }

  return ''; // Standard forex - no additional prompt needed
}

// Remap a bare OpenAI model name to a free OpenRouter model. OpenRouter rejects
// bare names like "gpt-4o-mini" (it needs "openai/…" or a ":free" slug), so any
// caller that hardcoded an OpenAI model must be normalized before it's sent to
// OpenRouter. Vision requests (messages containing an image) need a multimodal
// model; everything else uses the free text model.
function remapBareModelForOpenRouter(model: string | undefined, hasImage: boolean): string {
  const m = (model || '').toString();
  if (m.includes('/') || m.endsWith(':free')) return m; // already an OpenRouter slug
  return hasImage ? (VISION_FALLBACK.openrouter || 'google/gemma-3-4b-it') : 'openai/gpt-oss-20b';
}
function messagesHaveImage(messages: any): boolean {
  return Array.isArray(messages) && messages.some((msg: any) =>
    Array.isArray(msg?.content) && msg.content.some((part: any) => part?.type === 'image_url'));
}

// Build the platform chat client. This is the SINGLE most important routing fix:
// dozens of code paths used `new OpenAI({ apiKey: process.env.OPENAI_API_KEY })`
// which talks straight to api.openai.com and 429s when OpenAI is throttled —
// completely bypassing OpenRouter no matter how it's configured. When an
// OpenRouter key exists we route chat.completions to OpenRouter's free tier
// (remapping hardcoded OpenAI model names), and only fall back to real OpenAI if
// OpenRouter itself errors. images.generate (DALL-E) and everything else pass
// straight through to a real OpenAI client (OpenRouter has no DALL-E).
export function getPlatformOpenAIClient(): OpenAI {
  const oaiKey = process.env.OPENAI_API_KEY;
  const orKey = process.env.OPENROUTER_API_KEY;
  const realOpenAI = new OpenAI({ apiKey: oaiKey || 'not-configured', maxRetries: 4, timeout: 90000 });
  if (!orKey) return realOpenAI;

  const orClient = new OpenAI({
    apiKey: orKey,
    baseURL: 'https://openrouter.ai/api/v1',
    maxRetries: 4,
    timeout: 90000,
    defaultHeaders: { 'HTTP-Referer': 'https://veddbuild.com', 'X-Title': 'VEDDBuild' },
  });

  const wrappedChat = {
    completions: {
      create: async (params: any) => {
        const p = { ...params };
        p.model = remapBareModelForOpenRouter(params.model, messagesHaveImage(params.messages));
        try {
          return await orClient.chat.completions.create(p);
        } catch (e) {
          // OpenRouter failed (free-tier 429 etc.) — only then touch paid OpenAI,
          // with the caller's ORIGINAL model so OpenAI accepts it.
          if (oaiKey) {
            console.warn(`[AI] OpenRouter failed (${(e as any)?.status ?? (e as any)?.message}); falling back to OpenAI`);
            return await realOpenAI.chat.completions.create(params);
          }
          throw e;
        }
      },
    },
  };

  // Proxy: chat → OpenRouter-first wrapper; everything else (images, models…) → real OpenAI.
  return new Proxy(realOpenAI, {
    get(target, prop) {
      if (prop === 'chat') return wrappedChat;
      return (target as any)[prop];
    },
  }) as unknown as OpenAI;
}

// Lazy singleton — only instantiated on first use, so a missing API key at startup
// does NOT crash the process before the HTTP server can bind its port.
let _openaiInstance: OpenAI | null = null;
export function getDefaultOpenAIClient(): OpenAI {
  if (!_openaiInstance) {
    _openaiInstance = getPlatformOpenAIClient();
  }
  return _openaiInstance;
}
// Backward-compat: legacy code that references the exported `openai` object calls
// through this proxy so behaviour is unchanged.
export const openai = new Proxy({} as OpenAI, {
  get(_target, prop) {
    return (getDefaultOpenAIClient() as any)[prop];
  },
});

export const AVAILABLE_VISION_MODELS = [
  { id: 'gpt-4o', name: 'GPT-4o', description: 'Best accuracy for chart analysis', tier: 'premium', provider: 'openai' },
  { id: 'gpt-4o-mini', name: 'GPT-4o Mini', description: 'Budget-friendly, good accuracy', tier: 'budget', provider: 'openai' },
  { id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6', description: 'Excellent reasoning and analysis', tier: 'premium', provider: 'anthropic' },
  { id: 'claude-haiku-4-5-20251001', name: 'Claude Haiku 4.5', description: 'Fast and affordable', tier: 'budget', provider: 'anthropic' },
  { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash', description: 'Fast multimodal analysis', tier: 'budget', provider: 'google' },
  { id: 'gemini-1.5-pro-latest', name: 'Gemini 1.5 Pro', description: 'Advanced reasoning', tier: 'premium', provider: 'google' },
  { id: 'openai/gpt-oss-120b', name: 'GPT-OSS 120B (Groq)', description: 'Groq flagship open model — fast & reliable (text/confirmation)', tier: 'budget', provider: 'groq', textOnly: true },
  { id: 'qwen/qwen3.6-27b', name: 'Qwen 3.6 27B (Groq)', description: 'Strong reasoning, fast on Groq (text/confirmation)', tier: 'budget', provider: 'groq', textOnly: true },
  { id: 'openai/gpt-oss-20b', name: 'GPT-OSS 20B (Groq)', description: 'Fastest Groq model — ultra-low latency (text/confirmation)', tier: 'budget', provider: 'groq', textOnly: true },
  { id: 'qwen/qwen3-vl-32b-instruct', name: 'Qwen 3 VL (Vision, Groq)', description: 'Groq vision model — use OpenAI/Anthropic for chart analysis', tier: 'budget', provider: 'groq', textOnly: true },
  { id: 'mistral-large-latest', name: 'Mistral Large', description: 'Top-tier reasoning', tier: 'premium', provider: 'mistral' },
  { id: 'mistral-small-latest', name: 'Mistral Small', description: 'Efficient and affordable', tier: 'budget', provider: 'mistral' },
  // OpenRouter — 100% FREE open-source models (get a free key at openrouter.ai)
  // NOTE: OpenRouter rotates which models are free — verify against
  // https://openrouter.ai/api/v1/models before adding new entries here.
  { id: 'openai/gpt-oss-20b', name: 'GPT-OSS 20B (OpenRouter)', description: 'OpenAI open-weight model via OpenRouter — ultra-cheap (~$4/1M calls), no daily cap', tier: 'budget', provider: 'openrouter', textOnly: true },
  { id: 'nvidia/nemotron-3-super-120b-a12b:free', name: 'Nemotron 3 Super 120B (FREE)', description: 'NVIDIA large reasoning model — free via OpenRouter', tier: 'budget', provider: 'openrouter', textOnly: true },
  { id: 'google/gemma-4-26b-a4b-it:free', name: 'Gemma 4 26B (FREE)', description: 'Google efficient MoE model — free via OpenRouter', tier: 'budget', provider: 'openrouter', textOnly: true },
  { id: 'google/gemma-4-31b-it:free', name: 'Gemma 4 31B Vision (FREE)', description: 'Multimodal vision — reads chart images, completely free via OpenRouter', tier: 'budget', provider: 'openrouter' },
  // Cheaper OpenRouter vision picks (selectable; honored as-is, not promoted).
  { id: 'openai/gpt-4o-mini', name: 'GPT-4o Mini (OpenRouter)', description: 'GPT-4o Mini via OpenRouter — capable chart vision, cheaper than OpenAI-direct, no daily cap', tier: 'budget', provider: 'openrouter' },
  { id: 'google/gemma-3-4b-it', name: 'Gemma 3 4B Vision (OpenRouter)', description: 'Ultra-cheap OpenRouter vision (~$0.0000009/call, no daily cap) — lowest cost, lighter confidence scoring', tier: 'budget', provider: 'openrouter' },
];

export type VisionModelId = string;

const userModelPreferences: Map<number, string> = new Map();

export function setUserModelPreference(userId: number, model: string) {
  userModelPreferences.set(userId, model);
}

const DEPRECATED_MODEL_MAP: Record<string, string> = {
  'claude-3-5-haiku-20241022': 'claude-haiku-4-5-20251001',
  'claude-sonnet-4-20250514': 'claude-sonnet-4-6',
  'claude-3-5-sonnet-20241022': 'claude-sonnet-4-6',
  // Groq models decommissioned 2026-06-17 → migrate to current Groq models
  'llama-3.3-70b-versatile': 'openai/gpt-oss-120b',
  'llama-3.1-8b-instant': 'openai/gpt-4o-mini',
  'meta-llama/llama-4-scout-17b-16e-instruct': 'qwen/qwen3-vl-32b-instruct',
  'mixtral-8x7b-32768': 'openai/gpt-oss-120b',
  'qwen/qwen3-32b': 'qwen/qwen3.6-27b',
  // OpenRouter retired these free slugs (confirmed 404 on live test 2026-07-26) → migrate to a live model.
  // These land on a user's MODEL PREFERENCE, which is what trade confirmation
  // runs on, so they must not point at a text-only model: gpt-oss-20b cannot read
  // a chart and returned a constant 75 on 298/298 calls (2026-09-22), making a
  // minConfidence of 85 unreachable and confirming nothing.
  'deepseek/deepseek-chat-v3-0324:free': 'openai/gpt-4o-mini',
  'deepseek/deepseek-r1:free': 'openai/gpt-4o-mini',
  'meta-llama/llama-3.3-70b-instruct:free': 'openai/gpt-4o-mini',
  'qwen/qwen3-235b-a22b:free': 'openai/gpt-4o-mini',
  // Anyone already sitting on the text-only Groq model gets migrated off it too.
  'openai/gpt-oss-20b': 'openai/gpt-4o-mini',
};

// Default model when a user hasn't explicitly picked one in AI API Keys settings.
// OpenRouter's free DeepSeek tier — cheapest/free option — so every engine
// (SS AI, options/futures/crypto/SOL scanners, ABBA, brain, content gen) routes
// there by default instead of silently defaulting to paid OpenAI/Groq usage.
// An explicit per-user selection (via userModelPreferences.set) always wins.
// Vision-capable by default. userModelPreferences is an in-memory Map, so every
// deploy resets every user to this value — which meant the default WAS the
// effective model most of the time, not a rarely-hit fallback.
//
// It used to be 'openai/gpt-oss-20b', which is textOnly: it cannot read a chart
// image, and measured on 2026-09-22 it returned EXACTLY 75 on all 298 calls —
// a constant, not an assessment. Against a minConfidence of 85 that made the
// gate unpassable, so the engine confirmed nothing no matter how good the setup.
// gpt-4o-mini is what VISION_FALLBACK.openrouter already promotes text-only
// models to, and the comment there describes it as scoring trade confirmations
// reliably; using it directly means confirmation starts on a capable model
// instead of depending on the promotion path catching every caller.
const DEFAULT_AI_MODEL = 'openai/gpt-4o-mini';

export function getUserModelPreference(userId: number): string {
  const pref = userModelPreferences.get(userId) || DEFAULT_AI_MODEL;
  if (DEPRECATED_MODEL_MAP[pref]) {
    const updated = DEPRECATED_MODEL_MAP[pref];
    userModelPreferences.set(userId, updated);
    console.log(`[AI Model] Migrated user ${userId} from deprecated ${pref} to ${updated}`);
    return updated;
  }
  return pref;
}

function getModelProvider(modelId: string): string {
  const model = AVAILABLE_VISION_MODELS.find(m => m.id === modelId);
  return model?.provider || 'openai';
}

// Infer the provider from a model id by prefix (robust for any model, not just the
// vision registry). Used so a user's selected model routes to the right provider.
export function inferModelProvider(modelId: string): string {
  const m = (modelId || '').toLowerCase();
  // OpenRouter free models use the ":free" suffix — check before the groq
  // keyword match (llama/qwen/deepseek would otherwise route to groq)
  if (m.endsWith(':free') || m.startsWith('openrouter/')) return 'openrouter';
  // Any "vendor/model" slug (contains "/") is an OpenRouter model id in this
  // app's config — the paid default (openai/gpt-oss-20b) and vision
  // (openai/gpt-4o-mini) both route through OpenRouter. Without this, the
  // gpt-oss/llama/qwen keyword rules below would misroute the paid default to
  // Groq. Groq is only used via economy mode, which forces the groq provider
  // independently of this inference.
  if (m.includes('/')) return 'openrouter';
  if (m.startsWith('gpt') || m.startsWith('o1') || m.startsWith('o3') || m.startsWith('o4') || m.startsWith('chatgpt')) return 'openai';
  if (m.startsWith('claude')) return 'anthropic';
  if (m.startsWith('gemini')) return 'google';
  if (m.startsWith('mistral') || m.startsWith('mixtral') || m.startsWith('magistral')) return 'mistral';
  if (m.includes('gpt-oss') || m.includes('llama') || m.includes('groq') || m.includes('gemma') || m.includes('qwen') || m.includes('deepseek')) return 'groq';
  return getModelProvider(modelId);
}

// Text-only models cannot process chart images — auto-swap to a vision-capable model.
// OpenRouter's free Gemma 4 vision model handles chart images at no cost; other
// providers have no reliable free vision option, so they fall back to gpt-4o-mini.
const VISION_FALLBACK: Record<string, string> = {
  'groq': 'gpt-4o-mini',
  'openai': 'gpt-4o-mini',
  'anthropic': 'claude-sonnet-4-6',
  // gpt-4o-mini via OpenRouter — a genuinely capable model that scores the trade
  // confirmation reliably. Was 'google/gemma-3-4b-it', a 4B model that returned
  // uniformly junk-low confidence (~12% ceiling) which failed the min-confidence
  // gate and REJECTED EVERY TRADE. The default pick (openai/gpt-oss-20b) routes
  // through OpenRouter, so nearly every user hit that weak fallback. gpt-4o-mini
  // is what line ~452 already treats as the OpenRouter vision model.
  'openrouter': 'openai/gpt-4o-mini',
};

// Model ids we KNOW can read charts (vision-capable): the non-textOnly registry
// entries plus the fallback targets themselves. Anything NOT in this set — a
// text-only registry model OR an unlisted/custom model id — must be promoted.
const KNOWN_VISION_MODEL_IDS = new Set<string>([
  ...AVAILABLE_VISION_MODELS.filter(m => !(m as any).textOnly).map(m => m.id),
  ...Object.values(VISION_FALLBACK),
]);

// Coerce a model's confidence field to a 0-100 number. Models frequently return
// it as a STRING ("85") or a 0-1 fraction (0.85); the old `typeof === 'number'`
// check silently defaulted both to 50, which fell below the min-confidence gate
// and dropped genuinely-confirmed trades. Returns 50 only when truly unparseable.
/**
 * Extract the FIRST complete top-level JSON object from a model's raw text,
 * by brace-balancing (respecting string literals) rather than regex.
 *
 * The three call sites this replaces all used /\{[\s\S]*\}/ -- greedy, so it
 * matches from the FIRST '{' to the LAST '}' in the whole string. If a model
 * echoes back example JSON in its reasoning, or leaves trailing commentary
 * that happens to contain a brace, the match spans across BOTH objects
 * rather than isolating the real one. JSON.parse on that either throws
 * (masking a benign formatting quirk as a full parse failure) or, worse, if
 * the merged span still happens to be syntactically valid, silently parses
 * to structurally-valid but semantically-wrong data instead of failing.
 * Returns null when no complete object is found (caller falls back to
 * parsing the raw content directly, same as before).
 */
export function extractFirstJsonObject(text: string): string | null {
  const start = text.indexOf('{');
  if (start === -1) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; continue; }
    if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null; // never closed -- truncated, let the caller's own fallback handle it
}

export function coerceConfidenceDetailed(raw: any): { value: number; defaulted: boolean } {
  let c = typeof raw === 'string' ? parseFloat(raw) : raw;
  // `defaulted` marks the fallback below: the model supplied no usable
  // confidence at all, so the 50 is OURS, not the model's. Threaded onto
  // the confirmation result (confidenceDefaulted) and the confirmation
  // log so a defaulted number is never mistaken for a model opinion.
  if (typeof c !== 'number' || !Number.isFinite(c)) return { value: 50, defaulted: true };
  if (c > 0 && c < 1) c *= 100; // 0-1 fraction → percent
  return { value: Math.max(0, Math.min(100, Math.round(c))), defaulted: false };
}

export function coerceConfidence(raw: any): number {
  let c = typeof raw === 'string' ? parseFloat(raw) : raw;
  if (typeof c !== 'number' || !Number.isFinite(c)) return 50;
  // Was `c <= 1`, which is genuinely ambiguous at exactly 1: a model returning
  // 1 meaning "1%" (a real, valid rock-bottom confidence -- prompts ask for
  // 0-100) got silently flipped to 100, the exact opposite of what it meant.
  // Every prompt in this file asks for an integer 0-100, so a compliant model
  // would never emit a genuine percent as a bare fraction like 0.5 or 1 --
  // only a NON-integer strictly between 0 and 1 is an unambiguous 0-1 scale
  // signal. `c === 1` is now left alone and read as 1%, not 100%.
  if (c > 0 && c < 1) c *= 100; // 0-1 fraction → percent
  return Math.max(0, Math.min(100, Math.round(c)));
}

function resolveVisionModel(modelId: string): string {
  // Default-DENY: only pass through models we know are vision-capable. Previously
  // this only promoted text-only models that were IN the registry, so an unlisted
  // or unflagged text-only model slipped through and ran a chart confirmation on a
  // model that can't read charts → junk ~12% confidence that blocked every trade.
  if (KNOWN_VISION_MODEL_IDS.has(modelId)) return modelId;
  const provider = inferModelProvider(modelId);
  const fallback = VISION_FALLBACK[provider] || 'gpt-4o-mini';
  console.log(`[AI Model] ${modelId} is not vision-capable (${provider}) — switching to ${fallback} for chart confirmation`);
  return fallback;
}

const aiVisionConfirmationEnabled: Map<number, boolean> = new Map();
const aiMinConfidenceThreshold: Map<number, number> = new Map();
const ictStrategyEnabledMap: Map<number, boolean> = new Map();
const breakoutModeEnabledMap: Map<number, boolean> = new Map();
const trailingStopEnabledMap: Map<number, boolean> = new Map();
const breakoutModePriorState: Map<number, { ict: boolean; smc: boolean; trail: boolean }> = new Map();

export function setAiVisionConfirmation(userId: number, enabled: boolean) {
  aiVisionConfirmationEnabled.set(userId, enabled);
}

export function hydrateAiVisionMap(userId: number, enabled: boolean) {
  aiVisionConfirmationEnabled.set(userId, enabled);
}

export function isAiVisionConfirmationEnabled(userId: number): boolean {
  // Default TRUE — AI Vision Confirmation is ON unless explicitly disabled.
  // The map is populated from DB on first chart-data call; until then we default to on.
  const val = aiVisionConfirmationEnabled.get(userId);
  return val === undefined ? true : val;
}

export function setAiMinConfidence(userId: number, minConfidence: number) {
  const clamped = Math.max(0, Math.min(100, Math.round(minConfidence)));
  aiMinConfidenceThreshold.set(userId, clamped);
}

export function getAiMinConfidence(userId: number): number {
  return aiMinConfidenceThreshold.get(userId) ?? 70;
}

/**
 * Watch for a confidence that never moves.
 *
 * On 2026-09-21 every one of 266 confirmations returned EXACTLY 75 — min, mean
 * and max identical — because the prompt said "only CONFIRM if your confidence
 * is > 75%" and the model anchored on the number. Paired with a 70 threshold
 * that made the gate approve 100% of trades while looking like it was working.
 *
 * A confidence with no variance is not a confidence. This says so in the log
 * rather than letting it pass as a healthy signal.
 */
const _recentConfidence: number[] = [];
export function noteConfidenceSample(value: number): void {
  if (!Number.isFinite(value)) return;
  _recentConfidence.push(value);
  if (_recentConfidence.length > 40) _recentConfidence.shift();
  if (_recentConfidence.length < 20) return;
  const uniq = new Set(_recentConfidence);
  if (uniq.size === 1) {
    console.error(`[AI-GATE] WARNING: the last ${_recentConfidence.length} confirmations all returned confidence ${_recentConfidence[0]} — the model is not producing a real score, so the approval gate is not filtering anything. Check the prompt for a numeric anchor.`);
  } else if (uniq.size <= 2) {
    console.warn(`[AI-GATE] confidence has only ${uniq.size} distinct values across ${_recentConfidence.length} confirmations (${Array.from(uniq).join(', ')}) — suspiciously flat.`);
  }
}

export function setICTStrategyEnabled(userId: number, enabled: boolean) {
  ictStrategyEnabledMap.set(userId, enabled);
  persistFxToggles(userId);
}

// ── Durable strategy toggles ─────────────────────────────────────────────────
// ICT / SMC / trailing-stop / prop-firm-mode were in-memory only, so every
// deploy quietly reset a user's choice to the default (ICT/SMC/trail ON,
// prop-firm OFF). Mirror them to runtime_state and restore on boot. Only keys
// that were explicitly set are saved; unset keys keep their defaults.
const _lastSavedToggles = new Map<number, string>();
function persistFxToggles(userId: number): void {
  const v: Record<string, boolean> = {};
  if (ictStrategyEnabledMap.has(userId)) v.ict = !!ictStrategyEnabledMap.get(userId);
  if (smcStrategyEnabledMap.has(userId)) v.smc = !!smcStrategyEnabledMap.get(userId);
  if (trailingStopEnabledMap.has(userId)) v.trail = !!trailingStopEnabledMap.get(userId);
  if (propFirmModeMap.has(userId)) v.propFirm = !!propFirmModeMap.get(userId);
  // Some setters run on every chart-data post (trailing stop is re-applied from
  // the user row each time) — only write when something actually changed.
  const snap = JSON.stringify(v);
  if (_lastSavedToggles.get(userId) === snap) return;
  _lastSavedToggles.set(userId, snap);
  void import('./services/runtime-state').then(m => m.saveRuntimeState('fx_toggles', String(userId), v)).catch(() => {});
}

/** Boot: restore saved toggles. Never overrides a value already set this process. */
export async function hydrateFxTogglesFromDb(): Promise<void> {
  try {
    const { loadRuntimeState } = await import('./services/runtime-state');
    const rows = await loadRuntimeState('fx_toggles');
    for (const r of rows) {
      const uid = Number(r.key);
      const v = r.value || {};
      if (!Number.isFinite(uid)) continue;
      if (typeof v.ict === 'boolean' && !ictStrategyEnabledMap.has(uid)) ictStrategyEnabledMap.set(uid, v.ict);
      if (typeof v.smc === 'boolean' && !smcStrategyEnabledMap.has(uid)) smcStrategyEnabledMap.set(uid, v.smc);
      if (typeof v.trail === 'boolean' && !trailingStopEnabledMap.has(uid)) trailingStopEnabledMap.set(uid, v.trail);
      if (typeof v.propFirm === 'boolean' && !propFirmModeMap.has(uid)) propFirmModeMap.set(uid, v.propFirm);
    }
    if (rows.length) console.log(`[startup] restored strategy toggles for ${rows.length} user(s).`);
  } catch (err: any) {
    console.error('[startup] strategy toggle restore failed (non-fatal):', err?.message ?? err);
  }
}

export function isICTStrategyEnabled(userId: number): boolean {
  const val = ictStrategyEnabledMap.get(userId);
  return val === undefined ? true : val;
}

const smcStrategyEnabledMap = new Map<number, boolean>();

export function setSMCStrategyEnabled(userId: number, enabled: boolean) {
  smcStrategyEnabledMap.set(userId, enabled);
  persistFxToggles(userId);
}

export function isSMCStrategyEnabled(userId: number): boolean {
  const val = smcStrategyEnabledMap.get(userId);
  return val === undefined ? true : val;
}

/** Only call on explicit user toggle (POST). Mutates ICT/SMC/trail state. */
export function setBreakoutModeEnabled(userId: number, enabled: boolean) {
  if (enabled) {
    // Snapshot current state before disabling — only when transitioning OFF→ON
    if (!breakoutModeEnabledMap.get(userId)) {
      breakoutModePriorState.set(userId, {
        ict: isICTStrategyEnabled(userId),
        smc: isSMCStrategyEnabled(userId),
        trail: isTrailingStopEnabled(userId),
      });
    }
    ictStrategyEnabledMap.set(userId, false);
    smcStrategyEnabledMap.set(userId, false);
    trailingStopEnabledMap.set(userId, false);
  } else {
    // Restore prior state — only when transitioning ON→OFF
    if (breakoutModeEnabledMap.get(userId)) {
      const prior = breakoutModePriorState.get(userId);
      if (prior) {
        ictStrategyEnabledMap.set(userId, prior.ict);
        smcStrategyEnabledMap.set(userId, prior.smc);
        trailingStopEnabledMap.set(userId, prior.trail);
        breakoutModePriorState.delete(userId);
      } else {
        ictStrategyEnabledMap.set(userId, true);
        smcStrategyEnabledMap.set(userId, true);
        trailingStopEnabledMap.set(userId, true);
      }
    }
  }
  breakoutModeEnabledMap.set(userId, enabled);
  persistFxToggles(userId);
}

/** Hydrate in-memory map from DB value without triggering ICT/SMC/trail side effects. */
export function hydrateBreakoutModeMap(userId: number, enabled: boolean) {
  if (!breakoutModeEnabledMap.has(userId)) {
    breakoutModeEnabledMap.set(userId, enabled);
  }
}

export function isBreakoutModeEnabled(userId: number): boolean {
  return breakoutModeEnabledMap.get(userId) ?? false;
}

export function setTrailingStopEnabled(userId: number, enabled: boolean) {
  trailingStopEnabledMap.set(userId, enabled);
  persistFxToggles(userId);
}

export function isTrailingStopEnabled(userId: number): boolean {
  const val = trailingStopEnabledMap.get(userId);
  return val === undefined ? true : val;
}

const propFirmModeMap = new Map<number, boolean>();
const propFirmContextMap = new Map<number, PropFirmContext>();

export function setPropFirmMode(userId: number, enabled: boolean) {
  propFirmModeMap.set(userId, enabled);
  persistFxToggles(userId);
}

export function isPropFirmModeEnabled(userId: number): boolean {
  const val = propFirmModeMap.get(userId);
  return val === undefined ? false : val;
}

export function setPropFirmContext(userId: number, ctx: PropFirmContext) {
  propFirmContextMap.set(userId, ctx);
}

export function getPropFirmContext(userId: number): PropFirmContext | null {
  return propFirmContextMap.get(userId) ?? null;
}

export interface PropFirmContext {
  enabled: boolean;
  firmPreset: 'FTMO' | 'TFT' | 'FUNDED_NEXT' | 'APEX' | 'UPCOMERS' | 'FTUK' | 'ATLAS' | 'CUSTOM' | string;
  accountBalance: number;
  maxDailyDrawdownPct: number;
  currentDailyPnlPct: number;
  maxTotalDrawdownPct: number;
  currentTotalPnlPct: number;
  riskPerTradePct: number;
  newsBlockMinutes: number;
  allowOvernightHolds: boolean;
  allowWeekendHolds: boolean;
}

export interface AiVisionConfirmation {
  confirmed: boolean;
  aiDirection: string;
  aiConfidence: number;
  reasoning: string;
  /**
   * True when the provider call FAILED (credits, auth, rate limit, network,
   * unparseable JSON) rather than the model actually declining the trade.
   *
   * These two states used to be indistinguishable: both came back as
   * confirmed=false, aiConfidence=0. Downstream that reads as "the AI says
   * skip", which the advisory override is allowed to overrule on a strong EA
   * signal — so an outage silently turned the AI gate into a passthrough.
   * On 2026-09-23 every confirmation for 30h was `402 Insufficient credits`
   * and trades kept firing on EA indicators alone.
   */
  aiError?: boolean;
  aiErrorStatus?: number | null;
  adjustedEntry?: number;
  adjustedStopLoss?: number;
  adjustedTakeProfit?: number;
  adjustedTakeProfit2?: number;
  adjustedTakeProfit3?: number;
  trailRecommendation?: 'TIGHT' | 'STANDARD' | 'WIDE' | 'AGGRESSIVE' | 'NONE';
  recommendedTrailPips?: number | null;
  ictMacroValid?: boolean;
  ictMacroReason?: string;
  smcVerdict?: 'CONFIRM' | 'REQUIRE_BETTER_PRICE' | 'PASS' | null;
  smcQuality?: 'HIGH' | 'MEDIUM' | 'LOW' | null;
  smcReason?: string;
  confluenceScore?: number;
  confluenceGrade?: 'A+' | 'A' | 'B' | 'C' | 'D';
  propFirmVerdict?: 'SAFE' | 'WARNING' | 'BLOCK';
  propFirmReason?: string;
  newsBlocked?: boolean;
  newsProximityMinutes?: number | null;
  riskPct?: number;
  dailyBufferPct?: number;
  breakoutScore?: number;
  breakoutGrade?: 'A' | 'B' | 'C' | 'PASS';
  alignedVotes?: number;
  breakoutStrategies?: Array<{ name: string; fired: boolean; direction: string; reason: string; strength: number }>;
  breakoutQuality?: 'ELITE' | 'STRONG' | 'DEVELOPING';
  modelUsed?: string;
  providerUsed?: string;
  thinkingTrace?: string | null;
  bullCase?: string;
  bearCase?: string;
  deepReasoningUsed?: boolean;
  /** Set when the gray-zone gate (services/ai-gray-zone.ts) skipped the AI
   *  purchase because the rules had already decided: 'decisive_reject'
   *  (vision path) or 'decisive_pass' (breakout engine gate). Callers must
   *  not meter a purchase that never happened. */
  grayZoneSkipped?: string;
  /** How many PAID provider calls produced this verdict, when the caller
   *  needs exact metering (cheap-first-pass tiering: a free first pass is
   *  0, an escalation is 1). Undefined = the caller's existing convention. */
  aiCallsBought?: number;
  /** True when the model's reply carried no usable confidence and
   *  coerceConfidence substituted its 50 fallback — the number on this
   *  result is the parser's, not the model's. Set by the vision + judge
   *  parse sites; undefined on synthetic verdicts (budget/gray-zone),
   *  whose confidence is 0 by construction and never defaulted. */
  confidenceDefaulted?: boolean;
}

export interface AiConfirmationLogEntry {
  id: number;
  timestamp: string;
  symbol: string;
  timeframe: string;
  proposedSignal: string;
  proposedConfidence: number;
  proposedEntry?: number;
  proposedSL?: number;
  proposedTP?: number;
  // 'WATCH_PLAN' (2026-11-23): AI watch-plan lifecycle entries (created /
  // triggered / expired / invalidated) written by services/ai-watch-plans.ts
  // so the feed shows what the AI is watching, not just what it decided.
  // 'ADVISORY_OVERRIDE' (2026-11-24): the trade proceeded ONLY because the
  // advisory confluence override rescued a STRONG_SKIP — written instead of
  // APPROVED/ADJUSTED so the feed never presents an override rescue as a
  // clean model approval (verdict-fidelity fix; AI_VERDICT_FIDELITY=off
  // restores the old labels).
  aiDecision: 'APPROVED' | 'REJECTED' | 'ADJUSTED' | 'AI_OVERRIDE' | 'ERROR' | 'WATCH_PLAN' | 'ADVISORY_OVERRIDE';
  aiDirection: string;
  aiConfidence: number;
  reasoning: string;
  /** The model's RAW parsed `confirmed`, snapshotted before any gate
   *  mutation (the gate sets confirmed=true on approval and false on
   *  block, and the advisory override used to rewrite aiConfidence).
   *  Together with aiDirection/aiConfidence — now always the model's own
   *  values on gate rows — this makes any label/verdict contradiction
   *  self-evident in the feed. Absent on ERROR rows (no verdict existed)
   *  and on WATCH_PLAN lifecycle rows. */
  modelConfirmed?: boolean;
  /** True when the model's reply carried no usable confidence and the
   *  parser's 50 fallback was stored in aiConfidence. */
  confidenceDefaulted?: boolean;
  /** Watch-plan linkage when this verdict row belongs to a post that fell
   *  through from a triggered AI watch plan (PR #108): the plan's id and
   *  whether the plan had triggered. Absent on ordinary posts. */
  watchPlanId?: string;
  watchPlanTriggered?: boolean;
  adjustedEntry?: number;
  adjustedSL?: number;
  adjustedTP?: number;
  trailRecommendation?: 'TIGHT' | 'STANDARD' | 'WIDE' | 'AGGRESSIVE' | 'NONE';
  recommendedTrailPips?: number | null;
  modelUsed: string;
  newsSentiment?: string;
  newsScore?: number;
  newsHeadlines?: string[];
  upcomingEvents?: Array<{ event: string; impact: string; time: string }>;
  newsConflict?: boolean;
  veddSSAIActive?: boolean;
  veddSSAIPlanMatch?: {
    direction: string;
    session: string;
    confidence: number;
    lotSize: number;
    entryCondition: string;
  } | null;
  breakoutActive?: boolean;
  breakoutDetected?: boolean;
  breakoutDirection?: string;
  breakoutStrength?: string;
  ictMacroValid?: boolean;
  ictMacroReason?: string;
  ictAutoModified?: boolean;
  smcVerdict?: 'CONFIRM' | 'REQUIRE_BETTER_PRICE' | 'PASS' | null;
  smcQuality?: 'HIGH' | 'MEDIUM' | 'LOW' | null;
  smcReason?: string;
  bosType?: 'BOS' | 'CHOCH' | null;
  bosDirection?: 'BULLISH' | 'BEARISH' | null;
  confluenceConflict?: boolean;
  bosCandlesAgo?: number | null;
}

const aiConfirmationLogs: Map<number, AiConfirmationLogEntry[]> = new Map();
let logIdCounter = 1;

export function addAiConfirmationLog(userId: number, entry: Omit<AiConfirmationLogEntry, 'id'>) {
  if (!aiConfirmationLogs.has(userId)) {
    aiConfirmationLogs.set(userId, []);
  }
  const logs = aiConfirmationLogs.get(userId)!;
  logs.unshift({ ...entry, id: logIdCounter++ });
  if (logs.length > 50) logs.pop();

  // Durable mirror — the in-memory Map above is process memory only and is
  // wiped on every server restart, which made the "AI Strategy Action Feed"
  // go blank even though confirmations kept happening. Persisting here too
  // (non-blocking, fire-and-forget) means GET /api/ai-confirmation-logs can
  // read from the DB and survive restarts. Dynamic import avoids a static
  // storage<->openai circular-import edge case.
  import('./storage').then(({ storage }) =>
    storage.createAiConfirmationLogEntry(userId, entry)
  ).catch(err => console.error('[AI Confirmation Log] DB persist failed (non-fatal):', err?.message));
}

export function getAiConfirmationLogs(userId: number): AiConfirmationLogEntry[] {
  return aiConfirmationLogs.get(userId) || [];
}

interface IctContext {
  macroWindow: { isInMacroWindow: boolean; macroName: string|null; macroType: string|null; minutesUntilNextMacro: number; nextMacroName: string; currentNYTime: string; session?: string };
  premiumDiscount: { zone: string; percentile: number; rangeHigh: number; rangeLow: number; equilibrium: number; aligns: boolean; description: string };
  stopHunt: { detected: boolean; candlesAgo: number|null; sweepLevel: number|null; description: string };
  crtPattern: { detected: boolean; direction: string|null; stage: string|null; description: string };
  asianRange?: { high: number; low: number; midpoint: number; detected: boolean; description: string };
  keyLevels?: { pdHigh: number|null; pdLow: number|null; pwHigh: number|null; pwLow: number|null; currentPrice: number; abovePDH: boolean; belowPDL: boolean; description: string };
  oteZone?: { detected: boolean; swingHigh: number|null; swingLow: number|null; ote618: number|null; ote705: number|null; ote79: number|null; inOTEZone: boolean; currentPrice: number; description: string };
}

interface SmcContext {
  bosCHOCH: { detected: boolean; type: string|null; direction: string|null; level: number|null; candlesAgo: number|null; description: string };
  fvg: { detected: boolean; direction: string|null; top: number|null; bottom: number|null; inZone: boolean; candlesAgo: number|null; description: string };
  orderBlock: { detected: boolean; type: string|null; top: number|null; bottom: number|null; aligns: boolean; mitigation?: string|null; mitigationCount?: number; description: string };
  equalHighsLows: {
    equalHighs: { detected: boolean; level: number|null; count: number; description: string };
    equalLows: { detected: boolean; level: number|null; count: number; description: string };
  };
  wyckoff: { detected: boolean; phase: string|null; stage: string|null; aligns: boolean; description: string };
  liquidityTargets?: { internalTarget: { level: number|null; type: string; description: string }; externalTarget: { level: number|null; type: string; description: string }; priceIsTargetingInternal: boolean; priceIsTargetingExternal: boolean; description: string };
}

function estimatePipSize(symbol: string): number {
  // Canonical pip size. The old local copy disagreed with pipUtils for
  // several classes — ETH returned 1.0 (canonical 0.01, 100x) and
  // XAG/XPT/oil/NGAS fell through to 0.0001 (10–100x off) — skewing the
  // equal-highs/lows distance this feeds.
  return getPipSize(symbol);
}

function buildTrailSignalSummary(
  symbol: string,
  proposedSignal: string,
  tradePlan: any,
  ictContext?: IctContext | null,
  smcContext?: SmcContext | null
): string {
  if (!ictContext && !smcContext) return '► No ICT/SMC context available — use ADX/ATR baseline only';

  const pipSize = estimatePipSize(symbol);
  const entry = tradePlan?.entry || 0;
  const signals: string[] = [];

  // 1. CRT Stage
  const crt = ictContext?.crtPattern;
  if (crt?.detected) {
    if (crt.stage === 'EXPANSION') {
      signals.push(`► CRT EXPANSION stage — bias WIDE or AGGRESSIVE`);
    } else if (crt.stage === 'MANIPULATION') {
      signals.push(`► CRT MANIPULATION stage — bias NONE`);
    } else if (crt.stage === 'RANGE') {
      signals.push(`► CRT RANGE stage — bias STANDARD`);
    }
  } else {
    signals.push(`► No CRT pattern detected — use ADX/ATR baseline for trail type`);
  }

  // 2. Wyckoff Phase
  const wyc = smcContext?.wyckoff;
  if (wyc?.detected) {
    if (wyc.phase === 'MARKUP' || wyc.phase === 'MARKDOWN') {
      signals.push(`► Wyckoff ${wyc.phase} — bias WIDE`);
    } else if (wyc.phase === 'ACCUMULATION' && wyc.stage === 'SPRING') {
      signals.push(`► Wyckoff Accumulation SPRING — bias STANDARD to WIDE`);
    } else if (wyc.phase === 'DISTRIBUTION' && wyc.stage === 'UPTHRUST') {
      signals.push(`► Wyckoff Distribution UPTHRUST — bias STANDARD to WIDE`);
    } else if (wyc.phase === 'ACCUMULATION' && wyc.stage === 'SOS') {
      signals.push(`► Wyckoff Sign of Strength (SOS) — bias WIDE`);
    } else if (wyc.phase === 'DISTRIBUTION' && wyc.stage === 'SOW') {
      signals.push(`► Wyckoff Sign of Weakness (SOW) — bias WIDE`);
    } else {
      signals.push(`► Wyckoff phase detected (${wyc.phase}/${wyc.stage || 'ranging'}) — ${wyc.description}`);
    }
  } else {
    signals.push(`► No Wyckoff phase detected — use ADX baseline`);
  }

  // 3. Nearby Liquidity Pool (Equal Highs/Lows)
  const eql = smcContext?.equalHighsLows;
  if (eql && entry > 0 && pipSize > 0) {
    if (proposedSignal === 'BUY' && eql.equalHighs.detected && eql.equalHighs.level) {
      const distPips = Math.abs(eql.equalHighs.level - entry) / pipSize;
      const tightThreshold = pipSize === 0.0001 ? 30 : pipSize === 0.1 ? 300 : pipSize === 0.01 ? 3 : 100;
      if (distPips < tightThreshold) {
        signals.push(`► Equal Highs (Buy-Side Liquidity) at ${eql.equalHighs.level.toFixed(5)} — only ~${Math.round(distPips)} pips away — TIGHTEN trail to lock in profits before sweep`);
      } else {
        signals.push(`► Equal Highs (BSL) at ${eql.equalHighs.level.toFixed(5)} — ${Math.round(distPips)} pips away — TP target, trail width unconstrained`);
      }
    } else if (proposedSignal === 'SELL' && eql.equalLows.detected && eql.equalLows.level) {
      const distPips = Math.abs(entry - eql.equalLows.level) / pipSize;
      const tightThreshold = pipSize === 0.0001 ? 30 : pipSize === 0.1 ? 300 : pipSize === 0.01 ? 3 : 100;
      if (distPips < tightThreshold) {
        signals.push(`► Equal Lows (Sell-Side Liquidity) at ${eql.equalLows.level.toFixed(5)} — only ~${Math.round(distPips)} pips away — TIGHTEN trail to lock in profits before sweep`);
      } else {
        signals.push(`► Equal Lows (SSL) at ${eql.equalLows.level.toFixed(5)} — ${Math.round(distPips)} pips away — TP target, trail width unconstrained`);
      }
    } else {
      signals.push(`► No nearby liquidity pool in trade direction — trail width unconstrained`);
    }
  } else {
    signals.push(`► No liquidity pool data available`);
  }

  // 4. ICT Macro Window
  const mw = ictContext?.macroWindow;
  if (mw) {
    if (mw.isInMacroWindow) {
      signals.push(`► ICT macro window ACTIVE (${mw.macroName}) — bias WIDE`);
    } else {
      signals.push(`► ICT macro window INACTIVE — next: ${mw.nextMacroName} in ${mw.minutesUntilNextMacro}min — bias STANDARD`);
    }
  }

  // 5. Session Timing (use session field if available, fallback to NY time parse)
  if (mw) {
    const session = (mw as any).session as string | undefined;
    const timeLabel = mw.currentNYTime ? ` (${mw.currentNYTime} NY)` : '';
    if (session === 'LONDON') {
      signals.push(`► Session: London Kill Zone${timeLabel} — bias WIDE`);
    } else if (session === 'NY_AM') {
      signals.push(`► Session: New York AM${timeLabel} — bias WIDE to AGGRESSIVE`);
    } else if (session === 'NY_PM') {
      signals.push(`► Session: New York PM${timeLabel} — bias STANDARD`);
    } else if (session === 'ASIAN') {
      signals.push(`► Session: Asian session${timeLabel} — bias TIGHT`);
    } else if (session === 'OVERNIGHT') {
      signals.push(`► Session: Off-hours / Overnight${timeLabel} — minimal volume, erratic moves — bias TIGHT or NONE`);
    } else if (mw.currentNYTime) {
      const match = mw.currentNYTime.match(/(\d+):(\d+)\s*(AM|PM)/i);
      if (match) {
        let hours = parseInt(match[1]);
        const mins = parseInt(match[2]);
        const ampm = match[3].toUpperCase();
        if (ampm === 'PM' && hours !== 12) hours += 12;
        if (ampm === 'AM' && hours === 12) hours = 0;
        const totalMins = hours * 60 + mins;
        if (totalMins >= 7*60 && totalMins < 11*60+30) {
          signals.push(`► Session: London/NY overlap${timeLabel} — bias WIDE to AGGRESSIVE`);
        } else if (totalMins >= 12*60 && totalMins < 14*60+30) {
          signals.push(`► Session: NY Lunch${timeLabel} — reduce trail one level (WIDE→STANDARD, STANDARD→TIGHT)`);
        } else if (totalMins >= 14*60+30 && totalMins < 17*60) {
          signals.push(`► Session: NY PM${timeLabel} — bias STANDARD`);
        } else {
          signals.push(`► Session: Asian/off-hours${timeLabel} — bias TIGHT`);
        }
      }
    }
  }

  // 6. BOS/CHOCH Maturity
  const bos = smcContext?.bosCHOCH;
  if (bos?.detected) {
    if (bos.type === 'CHOCH') {
      signals.push(`► ${bos.direction} CHOCH detected — bias WIDE`);
    } else if (bos.type === 'BOS') {
      signals.push(`► ${bos.direction} BOS continuation — bias STANDARD`);
    }
  } else {
    signals.push(`► No BOS/CHOCH — bias TIGHT`);
  }

  // 7. R:R Ratio Awareness
  if (tradePlan?.entry && tradePlan?.stopLoss && tradePlan?.takeProfit) {
    const rrEntry = tradePlan.entry;
    const rrSL = tradePlan.stopLoss;
    const rrTP = tradePlan.takeProfit;
    const risk = Math.abs(rrEntry - rrSL);
    const reward = Math.abs(rrTP - rrEntry);
    const rr = risk > 0 ? reward / risk : 0;
    if (rr >= 3) {
      signals.push(`► Trade R:R is ${rr.toFixed(1)}R — high reward trade, use WIDE or AGGRESSIVE trail to let profits compound; only tighten after 2R secured`);
    } else if (rr >= 2) {
      signals.push(`► Trade R:R is ${rr.toFixed(1)}R — solid trade, STANDARD to WIDE trail; move to breakeven at 1R`);
    } else if (rr >= 1.5) {
      signals.push(`► Trade R:R is ${rr.toFixed(1)}R — acceptable trade, TIGHT trail preferred; target is relatively close, protect quickly`);
    } else if (rr > 0) {
      signals.push(`► Trade R:R is ${rr.toFixed(1)}R — low reward, TIGHT or NONE; risk/reward doesn't justify a wide trail`);
    }
  }

  return signals.join('\n');
}

function getHTFTimeframe(tf: string): string | null {
  const map: Record<string, string> = {
    '1min': '5min', '5min': '15min', '15min': '1h',
    '30min': '1h', '1h': '4h', '4h': '1day', '1day': '1week',
    '1m': '5m', '5m': '15m', '15m_': '1h', '30m': '1h',
    'M1': '5min', 'M5': '15min', 'M15': '1h', 'M30': '1h', 'H1': '4h', 'H4': '1day',
  };
  return map[tf] ?? null;
}

// Dynamic ICT thresholds based on account balance — tighter as account grows
function resolveIctThresholds(accountBalance: number): { aPlus: number; a: number; b: number; c: number; minGrade: string } {
  if (accountBalance < 1000)  return { aPlus: 10, a: 8, b: 5, c: 3, minGrade: 'C' };   // Learning phase
  if (accountBalance < 5000)  return { aPlus: 10, a: 8, b: 6, c: 4, minGrade: 'B' };   // Growth phase
  if (accountBalance < 20000) return { aPlus: 10, a: 7, b: 5, c: 4, minGrade: 'A' };   // Protecting gains
  return                            { aPlus: 9,  a: 7, b: 5, c: 4, minGrade: 'A+' };  // Capital preservation
}

export function computeConfluenceScore(
  signal: string,
  ictContext: IctContext | null | undefined,
  smcContext: SmcContext | null | undefined,
  accountBalance: number = 0
): { score: number; maxScore: number; grade: 'A+' | 'A' | 'B' | 'C' | 'D'; summary: string[]; belowMinGrade: boolean; minGrade: string } {
  let score = 0;
  const summary: string[] = [];

  if (ictContext) {
    if (ictContext.premiumDiscount.aligns) {
      score++;
      summary.push(`✅ PD Array: ${ictContext.premiumDiscount.zone} zone aligns with ${signal}`);
    } else {
      summary.push(`❌ PD Array: ${ictContext.premiumDiscount.zone} zone conflicts with ${signal}`);
    }

    if (ictContext.stopHunt.detected) {
      score++;
      summary.push(`✅ Stop Hunt: Liquidity sweep detected before entry`);
    } else {
      summary.push(`⚠ Stop Hunt: No liquidity sweep detected`);
    }

    if (ictContext.crtPattern.detected) {
      if (ictContext.crtPattern.stage === 'EXPANSION') {
        score++;
        summary.push(`✅ CRT: EXPANSION phase confirmed — institutional move launched`);
      } else if (ictContext.crtPattern.stage === 'MANIPULATION') {
        summary.push(`❌ CRT: MANIPULATION phase — fakeout risk, no score`);
      } else {
        summary.push(`⚠ CRT: RANGE forming — no directional confirmation yet`);
      }
    }

    if (ictContext.macroWindow.isInMacroWindow) {
      score++;
      summary.push(`✅ ICT Macro: Active window (${ictContext.macroWindow.macroName})`);
    } else {
      summary.push(`⚠ ICT Macro: Inactive — ${ictContext.macroWindow.minutesUntilNextMacro}min to next window`);
    }

    const sess = (ictContext.macroWindow as any).session;
    if (sess === 'LONDON' || sess === 'NY_AM') {
      score++;
      summary.push(`✅ Session: ${sess} — peak institutional session`);
    } else {
      summary.push(`⚠ Session: ${sess || 'UNKNOWN'} — lower volume session`);
    }

    if (ictContext.oteZone?.detected && ictContext.oteZone.inOTEZone) {
      score++;
      summary.push(`✅ OTE: Price in 61.8–79% retracement zone — institutional entry sweet spot`);
    } else if (ictContext.oteZone?.detected) {
      summary.push(`⚠ OTE: Zone identified but price not in it (${ictContext.oteZone.description.slice(0, 60)}...)`);
    }

    if (ictContext.keyLevels) {
      const kl = ictContext.keyLevels;
      const bearishPDH = signal === 'SELL' && kl.abovePDH;
      const bullishPDL = signal === 'BUY' && kl.belowPDL;
      if (bearishPDH || bullishPDL) {
        score++;
        summary.push(`✅ PDH/PDL: Price ${bearishPDH ? 'above PDH — bearish bias confirmed' : 'below PDL — bullish bias confirmed'}`);
      } else {
        summary.push(`⚠ PDH/PDL: ${kl.description.slice(0, 80)}`);
      }
    }
  }

  if (smcContext) {
    if (smcContext.bosCHOCH.detected) {
      const bosAligns =
        (signal === 'BUY' && smcContext.bosCHOCH.direction === 'BULLISH') ||
        (signal === 'SELL' && smcContext.bosCHOCH.direction === 'BEARISH');
      if (bosAligns) {
        score++;
        summary.push(`✅ Structure: ${smcContext.bosCHOCH.type} ${smcContext.bosCHOCH.direction} aligns with ${signal}`);
      } else {
        summary.push(`❌ Structure: ${smcContext.bosCHOCH.type} ${smcContext.bosCHOCH.direction} conflicts with ${signal}`);
      }
    } else {
      summary.push(`⚠ Structure: No BOS/CHOCH — ranging`);
    }

    if (smcContext.fvg.detected && smcContext.fvg.inZone) {
      score++;
      summary.push(`✅ FVG: Price inside Fair Value Gap — imbalance zone entry`);
    } else if (smcContext.fvg.detected) {
      summary.push(`⚠ FVG: Detected but price not in zone`);
    } else {
      summary.push(`⚠ FVG: No aligned Fair Value Gap`);
    }

    if (smcContext.orderBlock.detected && smcContext.orderBlock.aligns && smcContext.orderBlock.mitigation === 'FRESH') {
      score++;
      summary.push(`✅ Order Block: FRESH ${smcContext.orderBlock.type} — maximum institutional interest`);
    } else if (smcContext.orderBlock.detected && smcContext.orderBlock.aligns) {
      summary.push(`⚠ Order Block: Aligned but ${smcContext.orderBlock.mitigation} — partially consumed`);
    } else {
      summary.push(`⚠ Order Block: No aligned fresh order block`);
    }

    if (smcContext.wyckoff.detected && smcContext.wyckoff.aligns) {
      score++;
      summary.push(`✅ Wyckoff: ${smcContext.wyckoff.phase}/${smcContext.wyckoff.stage || 'phase'} aligns`);
    } else if (smcContext.wyckoff.detected) {
      summary.push(`⚠ Wyckoff: Detected but conflicts — ${smcContext.wyckoff.phase}`);
    } else {
      summary.push(`⚠ Wyckoff: No clear phase`);
    }

    const eqAligns = signal === 'BUY'
      ? smcContext.equalHighsLows.equalHighs.detected
      : smcContext.equalHighsLows.equalLows.detected;
    if (eqAligns) {
      score++;
      summary.push(`✅ Liquidity Target: Equal ${signal === 'BUY' ? 'highs (BSL)' : 'lows (SSL)'} above — clear institutional draw on liquidity`);
    } else {
      summary.push(`⚠ Liquidity: No equal ${signal === 'BUY' ? 'highs' : 'lows'} as TP target`);
    }
  }

  const ictThresholds = resolveIctThresholds(accountBalance);
  let grade: 'A+' | 'A' | 'B' | 'C' | 'D';
  if (score >= ictThresholds.aPlus) grade = 'A+';
  else if (score >= ictThresholds.a) grade = 'A';
  else if (score >= ictThresholds.b) grade = 'B';
  else if (score >= ictThresholds.c) grade = 'C';
  else grade = 'D';

  // Minimum grade gate — block below account-tier minimum.
  // This used to only log ("blocked") and never actually return anything a
  // caller could act on — grade fell through into the response unchanged and
  // every downstream consumer only ever displayed it, so an account-tier
  // minimum that was supposed to tighten as the account grows never once
  // stopped a trade. gradeOrder comparisons in JS compare array INDEX
  // correctly here since both sides are looked up the same way, but the
  // caller needs an explicit boolean — a grade string alone doesn't carry
  // "insufficient", only "what it is".
  const gradeOrder = ['D','C','B','A','A+'];
  const belowMinGrade = gradeOrder.indexOf(grade) < gradeOrder.indexOf(ictThresholds.minGrade);
  if (belowMinGrade) {
    console.log(`[ICT] Grade ${grade} below min ${ictThresholds.minGrade} for $${accountBalance} account — blocking`);
  }

  return { score, maxScore: 12, grade, summary, belowMinGrade, minGrade: ictThresholds.minGrade };
}

function computeNewsProximity(
  upcomingEvents: Array<{ event: string; impact: string; time: string; currency?: string }> | undefined,
  blockThresholdMinutes: number = 15
): { minutesToNext: number | null; eventName: string | null; isBlocked: boolean; isWarning: boolean; summary: string } {
  if (!upcomingEvents || upcomingEvents.length === 0) {
    return { minutesToNext: null, eventName: null, isBlocked: false, isWarning: false, summary: '' };
  }
  const highImpact = upcomingEvents.filter(e => {
    const imp = (e.impact || '').toLowerCase();
    return imp === 'high' || imp === '3' || imp === 'red';
  });
  if (highImpact.length === 0) {
    return { minutesToNext: null, eventName: null, isBlocked: false, isWarning: false, summary: '' };
  }
  const now = Date.now();
  let closestMinutes: number | null = null;
  let closestName: string | null = null;
  for (const ev of highImpact) {
    try {
      let eventMs: number | null = null;
      const t = ev.time || '';
      // Try ISO parse
      const iso = new Date(t);
      if (!isNaN(iso.getTime())) {
        eventMs = iso.getTime();
      } else {
        // Try "in X min" relative
        const relMatch = t.match(/in\s+(\d+)\s*min/i);
        if (relMatch) eventMs = now + parseInt(relMatch[1]) * 60000;
        // Try "Today HH:mm"
        const todayMatch = t.match(/today\s+(\d{1,2}):(\d{2})/i);
        if (todayMatch) {
          const d = new Date();
          d.setHours(parseInt(todayMatch[1]), parseInt(todayMatch[2]), 0, 0);
          eventMs = d.getTime();
        }
      }
      if (eventMs !== null) {
        const mins = (eventMs - now) / 60000;
        if (mins >= -5 && (closestMinutes === null || mins < closestMinutes)) {
          closestMinutes = mins;
          closestName = ev.event;
        }
      }
    } catch { /* skip unparseable */ }
  }
  if (closestMinutes === null || closestMinutes < -5) {
    return { minutesToNext: null, eventName: null, isBlocked: false, isWarning: false, summary: '' };
  }
  const mins = Math.round(closestMinutes);
  const isBlocked = mins < blockThresholdMinutes;
  const isWarning = mins < 60;
  const summary = isBlocked
    ? `⛔ ${closestName} in ${mins} min — BLOCKED (within ${blockThresholdMinutes}-min prop firm news window)`
    : isWarning
      ? `⚠ ${closestName} in ${mins} min — CAUTION: reduce size and tighten SL`
      : '';
  return { minutesToNext: mins, eventName: closestName, isBlocked, isWarning, summary };
}

function detectWeekendRolloverRisk(): { isFridayPM: boolean; isNearRollover: boolean; minutesToRollover: number; warning: string | null } {
  const now = new Date();
  // NY offset: EST = UTC-5, EDT = UTC-4
  const jan = new Date(now.getFullYear(), 0, 1);
  const jul = new Date(now.getFullYear(), 6, 1);
  const isDST = now.getTimezoneOffset() < Math.max(jan.getTimezoneOffset(), jul.getTimezoneOffset());
  const nyOffset = isDST ? -4 : -5;
  const nyMs = now.getTime() + (now.getTimezoneOffset() + nyOffset * 60) * 60000;
  const nyDate = new Date(nyMs);
  const nyDay = nyDate.getDay(); // 0=Sun, 5=Fri
  const nyHour = nyDate.getHours();
  const nyMin = nyDate.getMinutes();
  const isFridayPM = nyDay === 5 && nyHour >= 16;
  const minutesToRollover = Math.max(0, (17 * 60) - (nyHour * 60 + nyMin));
  const isNearRollover = minutesToRollover <= 15 && minutesToRollover >= 0 && nyDay >= 1 && nyDay <= 5;
  let warning: string | null = null;
  if (isFridayPM) {
    warning = `⚠ WEEKEND HOLD RISK: It is Friday ${nyHour}:${String(nyMin).padStart(2, '0')} NY time — most prop firms prohibit holding positions over the weekend. If this trade cannot reach TP before Friday 5 PM NY, REDUCE size or skip entirely.`;
  } else if (isNearRollover) {
    warning = `⚠ ROLLOVER WARNING: 5 PM NY rollover in ${minutesToRollover} minutes — swap charges apply. Consider reducing trail width to TIGHT.`;
  }
  return { isFridayPM, isNearRollover, minutesToRollover, warning };
}

// ── Strategy-mode filter section injected into the AI confirmation prompt ──────────
// Tells the AI exactly what setup it must verify for the chosen strategy.
// Without this, the AI runs a generic confluence check regardless of selected strategy.
// ─── Adaptive Market-Regime filter ──────────────────────────────────────────
// Detects whether the chart the AI is reading is TRENDING (impulsive/breakout)
// or RANGING (mean-reverting) from ADX, so the sniper can apply the RIGHT rules
// per regime instead of hard-requiring a Break of Structure on every setup. In
// trends BOS/CHOCH stays mandatory; in ranges we swap to range-reversal
// confluence (extreme + OB/FVG + sweep/RSI). This is what lets the engine keep
// producing quality setups on rangebound days — the prop-firm "consistency" goal.
export type MarketRegime = 'TRENDING' | 'RANGING' | 'TRANSITIONAL';

export function detectMarketRegime(indicators: any): { regime: MarketRegime; adx: number | null; reason: string } {
  const adx = indicators?.adx?.value ?? (typeof indicators?.adx === 'number' ? indicators.adx : null);
  if (adx == null || !Number.isFinite(adx)) {
    return { regime: 'TRANSITIONAL', adx: null, reason: 'ADX unavailable — treat as transitional' };
  }
  if (adx >= 25) return { regime: 'TRENDING', adx, reason: `ADX ${adx.toFixed(1)} ≥ 25 — trending/impulsive` };
  if (adx < 20)  return { regime: 'RANGING', adx, reason: `ADX ${adx.toFixed(1)} < 20 — ranging/mean-reverting` };
  return { regime: 'TRANSITIONAL', adx, reason: `ADX ${adx.toFixed(1)} in 20–25 — transitional` };
}

// Per-user opt-in for the adaptive regime filter (default OFF → sniper behaves
// exactly as before until the user flips the toggle).
const adaptiveRegimeEnabledMap = new Map<number, boolean>();
export function setAdaptiveRegimeEnabled(userId: number, enabled: boolean) { adaptiveRegimeEnabledMap.set(userId, enabled); }
export function isAdaptiveRegimeEnabled(userId: number): boolean { return adaptiveRegimeEnabledMap.get(userId) ?? false; }
export function hydrateAdaptiveRegimeMap(userId: number, enabled: boolean) { adaptiveRegimeEnabledMap.set(userId, enabled); }

// Builds the regime-specific rule override injected into the sniper prompt. Only
// meaningful for the sniper family (sniper / prop_firm_sniper) — other strategy
// filters already encode their own regime assumptions.
function buildRegimeAdaptationSection(regime: MarketRegime, adx: number | null, strategyMode?: string): string {
  const isSniperFamily = strategyMode === 'sniper' || strategyMode === 'prop_firm_sniper';
  if (!isSniperFamily) return '';
  const adxStr = adx != null ? adx.toFixed(1) : 'n/a';
  if (regime === 'RANGING') {
    return `
═══════════════════════════════════════════
🧭 ADAPTIVE REGIME: RANGING (ADX ${adxStr})
⚠️ PRECEDENCE: this ADAPTIVE REGIME block OVERRIDES any earlier rule in the
strategy filter that says "BOS/CHOCH must be confirmed" or "no ranging market
entries." When the two conflict, follow THIS block — do NOT reject a valid
range-reversal setup just because no BOS/CHOCH is present.
The market is RANGE-BOUND, not trending. In a range, waiting for a Break of
Structure is WRONG — the highest-quality range trade is a REVERSAL at the edge.
OVERRIDE the sniper's trending rules as follows:
• BOS/CHOCH is NO LONGER required (do not reject for "no BOS/CHOCH — ranging").
• ICT macro window is a bonus, NOT a hard requirement.
Instead, CONFIRM only if ALL of these range-reversal criteria are met:
1. Price is AT or sweeping a VALIDATED range extreme — support/resistance,
   PDH/PDL, or equal highs/lows (BUY at range low, SELL at range high ONLY).
2. A fresh Order Block OR Fair Value Gap sits at that extreme in the trade direction.
3. A rejection signal is present: liquidity sweep of the extreme + close back
   inside, RSI extreme (>70 for SELL, <30 for BUY), or bullish/bearish engulf.
4. Target is the OPPOSITE range boundary; R:R must be >= 1:2 (ranges give tighter targets than trends).
REJECT if price is in the MIDDLE of the range (no edge), or the setup is trading
INTO the range boundary rather than reversing off it (that's chop = no trade).
═══════════════════════════════════════════`;
  }
  if (regime === 'TRENDING') {
    return `
═══════════════════════════════════════════
🧭 ADAPTIVE REGIME: TRENDING (ADX ${adxStr})
Impulsive/trending conditions confirmed — the FULL sniper breakout rules apply:
BOS/CHOCH is REQUIRED, favor continuation in the trend direction, and treat
counter-trend reversals as LOW quality unless a CHOCH confirms the shift.
═══════════════════════════════════════════`;
  }
  return `
═══════════════════════════════════════════
🧭 ADAPTIVE REGIME: TRANSITIONAL (ADX ${adxStr})
⚠️ PRECEDENCE: this block OVERRIDES any earlier "BOS/CHOCH must be confirmed /
no ranging entries" hard rule in the strategy filter — follow the guidance here.
Neither cleanly trending nor ranging. Demand EXTRA confirmation: either a
confirmed BOS/CHOCH (trend path) OR a clean range-edge reversal with OB/FVG +
sweep (range path). If the setup fits neither cleanly, REJECT — no forcing.
═══════════════════════════════════════════`;
}

function buildStrategyFilterSection(strategyMode?: string): string {
  if (!strategyMode || strategyMode === 'aggressive') return '';

  const filters: Record<string, string> = {
    sniper: `
═══════════════════════════════════════════
🎯 ACTIVE STRATEGY FILTER: SNIPER MODE
Your job is to confirm ONLY the highest-quality setups. Apply all of the following as hard requirements:
1. BOS or CHOCH must be CONFIRMED on the trading timeframe (no confirmation = REJECT)
2. Entry must be AT or INSIDE an Order Block, Fair Value Gap, or OTE zone (61.8–78.6% retrace)
3. ICT macro window must be ACTIVE (NY 8:30–11:00 or 13:30–16:00, London 7:00–10:00 UTC)
4. At least 2 higher timeframes must align with the trade direction
5. R:R must be >= 1:3. If TP gives less than 3× the SL distance, REJECT.
6. Minimum 3 independent confluences (OB + FVG + multi-TF counts as 3)
If ANY of these 6 criteria is missing, your verdict must be REJECT.
═══════════════════════════════════════════`,

    ict_order_blocks: `
═══════════════════════════════════════════
🎯 ACTIVE STRATEGY FILTER: ICT ORDER BLOCKS
You are ONLY confirming Order Block entries. Apply these rules:
1. There must be a clear Order Block visible (last bullish candle before bearish displacement for SELL OBs, last bearish candle before bullish displacement for BUY OBs)
2. Price must currently be RETURNING to the OB zone (retrace/pull-back, not continuation)
3. The OB must be from a structural move — a BOS or significant displacement
4. OB must be UNMITIGATED (price has not fully traded through it before)
5. Look in smcContext for orderBlocks array — if none are detected, confidence should be < 50
If no valid Order Block is present in the data, REJECT with low confidence.
═══════════════════════════════════════════`,

    ict_fvg: `
═══════════════════════════════════════════
🎯 ACTIVE STRATEGY FILTER: ICT FAIR VALUE GAP (FVG)
You are ONLY confirming Fair Value Gap entries. Rules:
1. An active, unfilled FVG must exist in the direction of the trade (bullish FVG for BUY, bearish FVG for SELL)
2. Price must currently be ENTERING or sitting INSIDE the FVG zone
3. Check smcContext.fairValueGaps — if none detected, significantly lower confidence
4. A FVG created after a BOS/CHOCH is the highest quality
5. FVG entries against the HTF trend are LOW quality — require multi-TF alignment
6. Partial fills of FVG are allowed if other confluences agree
If no FVG is present in the candle data or smcContext, REJECT.
═══════════════════════════════════════════`,

    ict_liquidity_sweep: `
═══════════════════════════════════════════
🎯 ACTIVE STRATEGY FILTER: ICT LIQUIDITY SWEEP
You are confirming stop-hunt / liquidity sweep reversals. Rules:
1. There MUST be a visible sweep of equal highs (for SELL) or equal lows (for BUY) within the last 10 candles
2. The sweep candle should show a wick through the level with a close back inside the range (stop hunt anatomy)
3. After the sweep, look for a reversal confirmation: engulfing candle, BOS on LTF, displacement
4. Check ictContext for stopHuntData — a sweep without confirmation is a fake-out risk
5. The swept level should be a resting liquidity pool (prior swing highs/lows, equal highs/lows)
6. Do NOT confirm if the sweep is WITH the trend (continuation sweeps have lower probability)
If no liquidity sweep is detectable, REJECT.
═══════════════════════════════════════════`,

    ict_bos: `
═══════════════════════════════════════════
🎯 ACTIVE STRATEGY FILTER: ICT BREAK OF STRUCTURE (BOS)
You are confirming BOS continuation entries. Rules:
1. A clear BOS must have occurred recently — price took out a prior swing high (bullish BOS for BUY) or swing low (bearish BOS for SELL)
2. After the BOS, price should be pulling back (retracing) — entry is on the PULLBACK, not on the initial BOS candle
3. Ideal entry: pullback to 50% retracement of the BOS leg, OB or FVG within that zone
4. Check smcContext for bos/choch detection
5. A CHOCH (Change of Character) without a BOS confirmation = lower quality, reduce confidence
6. BOS entries aligned with HTF trend = highest quality
If no BOS is detected in smcContext, confidence must be below 55.
═══════════════════════════════════════════`,

    ict_ote: `
═══════════════════════════════════════════
🎯 ACTIVE STRATEGY FILTER: ICT OPTIMAL TRADE ENTRY (OTE)
You are confirming OTE zone entries. Rules:
1. A clear swing structure must exist — identify the recent swing high and swing low
2. For BUY: price must be in the 61.8–78.6% Fibonacci retracement zone of the most recent bullish swing
   For SELL: price must be in the 61.8–78.6% zone of the most recent bearish swing
3. Check indicators.fibonacci — the OTE zone is typically between fib 0.618 and 0.786
4. ICT macro timing is critical for OTE — confirm the ICT macro window is active
5. HTF must show the trend direction aligned with the OTE entry
6. OTE without HTF alignment = WATCH only, not CONFIRM
If price is NOT in the 61.8–78.6% zone, REJECT.
═══════════════════════════════════════════`,

    smc_demand_supply: `
═══════════════════════════════════════════
🎯 ACTIVE STRATEGY FILTER: SMC DEMAND/SUPPLY ZONES
You are confirming supply and demand zone entries. Rules:
1. There must be a clear supply zone (for SELL) or demand zone (for BUY) visible in the chart
2. Price should be RETURNING to a fresh (unmitigated) zone
3. A valid supply zone = a sharp departure (displacement) from a consolidation or base
4. Check smcContext for orderBlocks and supplyDemandZones
5. Zones that have been tested once are lower quality; fresh zones (first touch) are highest quality
6. Zone + BOS confirmation on the candle at the zone = highest quality entry
7. Entering mid-zone or on the far edge of a zone = reduced quality
If no supply/demand zone is present at the current price, REJECT.
═══════════════════════════════════════════`,

    session_breakout: `
═══════════════════════════════════════════
🎯 ACTIVE STRATEGY FILTER: SESSION BREAKOUT
You are confirming session open breakout trades only. Rules:
1. Trade MUST be during or immediately after the London open (06:00–09:00 UTC) or NY open (12:30–15:00 UTC)
2. A pre-session consolidation range must exist — price was ranging during Asian or pre-London session
3. Check breakoutDetection data — breakoutDetected must be true or approachingBreakout must be true
4. Volume confirmation (volumeConfirmed=true) greatly increases quality
5. The breakout direction must align with the HTF trend for highest quality
6. Counter-trend breakouts require extra confluence (at minimum 3 factors agreeing)
7. False breakout risk: if price breaks then immediately retraces 50%+ of breakout move, do NOT confirm
If breakoutDetection.isBreakoutWindow is false or no session breakout is detected, REJECT.
═══════════════════════════════════════════`,

    momentum: `
═══════════════════════════════════════════
🎯 ACTIVE STRATEGY FILTER: MOMENTUM SURFING
You are confirming momentum-driven trend entries. Rules:
1. ADX must be > 25 (trending market). ADX < 20 = ranging = avoid
2. MACD histogram must be in the signal direction AND trending (growing, not shrinking)
3. RSI must be 50–70 for BUY momentum, 30–50 for SELL momentum (not overbought/oversold)
4. Multiple EMAs should be fanned out in the direction of the trade
5. Price should be making higher highs + higher lows (for BUY) or lower highs + lower lows (for SELL)
6. Entry on a brief pullback to EMA support/resistance, NOT on a continuation extension
7. AVOID momentum entries if RSI is > 75 (BUY) or < 25 (SELL) — overextended
If ADX < 20 or RSI is extreme, REJECT.
═══════════════════════════════════════════`,

    scalping: `
═══════════════════════════════════════════
🎯 ACTIVE STRATEGY FILTER: SCALPING / HFT
You are confirming short-duration scalp trades. Rules:
1. Target is 3–10 pips. R:R can be as low as 1:1 if win rate is high
2. SL must be tight — no wider than 10–15 pips for major pairs
3. Look for micro-structure: quick LTF (M1/M5) momentum confirmations
4. RSI reversals from extremes (> 70 or < 30) are valid scalp signals
5. Avoid scalping during low-liquidity periods (Asian session for major USD pairs) unless there is clear range-bound movement
6. High-impact news within 30 minutes = DO NOT scalp (spreads widen, stops get hunted)
7. MACD histogram reversal on the trading timeframe is a valid entry signal
This is a volume strategy — multiple entries per session are expected.
═══════════════════════════════════════════`,

    asia_range_breakout: `
═══════════════════════════════════════════
🎯 ACTIVE STRATEGY FILTER: ASIA RANGE BREAKOUT
You are confirming breakouts of the Asian session price range. Rules:
1. The Asian session (00:00–07:00 UTC) must have established a consolidation range
2. Price must be breaking OUT of that range (above the Asia high for BUY, below the Asia low for SELL)
3. Check breakoutDetection.session — should indicate Asian range context
4. The breakout should occur at or after the London open for maximum liquidity
5. Volume expansion on the breakout candle = high quality
6. The Asia range should be at least 10 pips for meaningful breakout
7. Avoid if the range was very wide (> 50 pips for majors) — larger ranges have higher false-breakout rate
If no Asian range context is detected, REJECT.
═══════════════════════════════════════════`,

    vwap_mean_reversion: `
═══════════════════════════════════════════
🎯 ACTIVE STRATEGY FILTER: VWAP MEAN REVERSION
You are confirming mean-reversion entries back toward VWAP. Rules:
1. Price must be SIGNIFICANTLY extended from VWAP — at least 0.5× ATR away
2. For BUY: price must be BELOW VWAP, extended, showing reversal signs
   For SELL: price must be ABOVE VWAP, extended, showing reversal signs
3. RSI divergence (price makes new extreme but RSI doesn't) = high quality signal
4. Look for rejection candles at the extended zone before entry
5. This is a counter-trend strategy — require extra confirmation (engulfing, pin bar at S/R)
6. Do NOT use VWAP mean reversion in strongly trending markets (ADX > 35) — trend will fight against reversion
7. Best timeframe: M15–H1. Very short timeframes have too much noise.
If VWAP data is missing or price is near VWAP (within 0.3× ATR), REJECT.
═══════════════════════════════════════════`,

    prop_firm_sniper: `
═══════════════════════════════════════════
🎯 ACTIVE STRATEGY FILTER: PROP FIRM SNIPER (MAXIMUM PROTECTION)
You are operating under STRICT prop firm rules. ALL of the following are required:
1. R:R MINIMUM 1:3 — TP must be 3× the SL distance. Less than 1:3 = immediate REJECT
2. ICT macro window MUST be active (no off-hours trading)
3. BOS/CHOCH MUST be confirmed — no ranging market entries
4. Entry MUST be at OB or FVG — no "middle of nowhere" entries
5. Multi-TF alignment: at LEAST 2 higher timeframes agree
6. No high-impact news within 30 minutes — hard rule
7. Report your GENUINE calibrated confidence — the system applies its own
   threshold, so do not round toward any particular number. State 40 if you are
   40% sure and 95 if you are 95% sure; a setup you would not take yourself
   belongs below 50.
8. No counter-trend trades (check HTF bias — must align)
This is the most conservative filter. Reject anything that isn't a near-perfect setup.
═══════════════════════════════════════════`,
  };

  return filters[strategyMode] || `
═══════════════════════════════════════════
📋 ACTIVE STRATEGY: ${strategyMode.toUpperCase().replace(/_/g, ' ')}
Apply the rules appropriate for this strategy when evaluating the trade. Prioritize setups that align with the ${strategyMode} methodology.
═══════════════════════════════════════════`;
}

// ── Prompt serialization slimming (AI cost-cutting package, 2026-11-22) ────
// buildConfirmationPrompt's DATA sections were serialized wastefully: raw
// JS float artifacts (1.144563691096121 — 17 significant digits for a price
// the model reads to 5), pretty-printed JSON (indent + newlines ≈ +40%),
// and null fields the model cannot use. The helpers below remove exactly
// that redundancy — every value survives, rounded to the precision the
// instrument is actually quoted at; no field is dropped for content, only
// null/undefined object properties (array positions are preserved).
// The assessment checklist also drops its old items 11–12 (open positions /
// trade history): the performanceStats argument that would back them is
// never rendered into this prompt, so the model was being asked to assess
// data it never receives. check-ai-cost-cutting.ts pins the measured size
// reduction and the verdict-contract fields.

/** Round a number to quote precision: 3dp for 3+-digit prices (JPY pairs,
 *  indices), 5dp for typical FX, 6dp for sub-1 instruments. Integers pass
 *  through untouched. */
export function promptNum(v: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || Number.isInteger(v)) return v;
  const a = Math.abs(v);
  const d = a >= 100 ? 3 : a >= 1 ? 5 : 6;
  return Number(v.toFixed(d));
}

/** Compact JSON for prompt data sections: no indent, numbers rounded via
 *  promptNum, null/undefined OBJECT properties dropped (array elements are
 *  kept as null so indices never shift). */
export function slimPromptJson(value: any): string {
  return JSON.stringify(value, function (this: any, _key: string, v: any) {
    if (typeof v === 'number') return promptNum(v);
    if (v === null && !Array.isArray(this)) return undefined;
    return v;
  });
}

export async function buildConfirmationPrompt(
  candleData: any[], indicators: any, proposedSignal: string,
  proposedConfidence: number, tradePlan: any, symbol: string, timeframe: string,
  newsContext?: { sentiment?: any; upcomingEvents?: any[]; topHeadlines?: string[]; marketNarrative?: string },
  ictContext?: IctContext | null,
  smcContext?: SmcContext | null,
  htfLevels?: Array<{ timeframe: string; candles: Array<{ o: number; h: number; l: number; c: number; v?: number; t?: number }>; role?: string }>,
  propFirmContext?: PropFirmContext | null,
  performanceStats?: PerformanceStats,
  learnedInsights?: string,
  userId?: number,
  strategyMode?: string
): Promise<{ system: string; user: string }> {
  // Fetch asset-specific strategy rules from GitHub (cached 24h, fallback to defaults)
  // Pass live performance stats so thresholds auto-adjust based on observed win rates
  const strategyCtx = await getStrategyContext(symbol).catch(() => null);
  const strategySection = strategyCtx ? formatStrategyContextForPrompt(strategyCtx) : '';
  const learnedSection = learnedInsights || '';

  // Inject user's own winning patterns from brain
  let winningPatternsSection = '';
  try {
    if (userId) {
      const winPatterns = await getWinningStrategyPatterns(userId);
      if (winPatterns && !winPatterns.includes('No significant')) {
        winningPatternsSection = `\n\n## Your Historically Winning Patterns (from your trade brain)\nPrioritise setups that match these — they have proven profitable in your account:\n${winPatterns}\n`;
      }
    }
  } catch { /* non-blocking */ }

  const strategyContext = getRelevantStrategies(symbol);

  // Candle history trimmed to what the prompt's own instructions reference:
  // the ICT stop-hunt window is the last 6 candles, and patterns / swing
  // points are computed server-side into the indicators — 10 raw candles
  // (vs the 6-candle referenced window) is the price-action context. Serialized as
  // compact CSV with quote-precision rounding instead of labelled
  // full-float lines (see promptNum).
  const recentCandles = candleData.slice(0, 10);
  const candleSummary = 'idx,O,H,L,C,V\n' + recentCandles.map((c: any, i: number) =>
    `${i},${promptNum(Number(c.o))},${promptNum(Number(c.h))},${promptNum(Number(c.l))},${promptNum(Number(c.c))},${Math.round(Number(c.v) || 0)}`
  ).join('\n');

  const trailSignalSummary = buildTrailSignalSummary(symbol, proposedSignal, tradePlan, ictContext, smcContext);
  const confluenceResult = computeConfluenceScore(proposedSignal, ictContext, smcContext);

  const coreIndicators: any = {};
  const advancedIndicators: any = {};
  if (indicators) {
    const advancedKeys = ['adx', 'stochastic', 'vwap', 'obv', 'pivotPoints', 'fibonacci', 'supportResistance', 'candlePatterns', 'swingPoints', 'sessionContext', 'volatilityContext', 'volumeProfile', 'breakoutDetection'];
    for (const [key, val] of Object.entries(indicators)) {
      if (advancedKeys.includes(key)) advancedIndicators[key] = val;
      else coreIndicators[key] = val;
    }
  }

  const coreStr = slimPromptJson(coreIndicators);
  const advStr = Object.keys(advancedIndicators).length > 0 ? slimPromptJson(advancedIndicators) : '';

  let newsSection = '';
  if (newsContext) {
    const parts: string[] = [];
    if (newsContext.sentiment) {
      parts.push(`NEWS SENTIMENT: ${newsContext.sentiment.overallLabel?.toUpperCase() || 'NEUTRAL'} (score: ${newsContext.sentiment.overallScore || 0}/100)`);
      parts.push(`Bullish articles: ${newsContext.sentiment.bullishCount || 0} | Bearish: ${newsContext.sentiment.bearishCount || 0} | Neutral: ${newsContext.sentiment.neutralCount || 0}`);
      if (newsContext.sentiment.tradingImplication) {
        parts.push(`Trading Implication: ${newsContext.sentiment.tradingImplication}`);
      }
      if (newsContext.sentiment.pairDirection) {
        parts.push(`Pair Direction from News: ${newsContext.sentiment.pairDirection}`);
      }
    }
    if (newsContext.topHeadlines && newsContext.topHeadlines.length > 0) {
      parts.push(`\nRecent Headlines:`);
      newsContext.topHeadlines.slice(0, 5).forEach((h, i) => parts.push(`  ${i + 1}. ${h}`));
    }
    if (newsContext.upcomingEvents && newsContext.upcomingEvents.length > 0) {
      parts.push(`\nUPCOMING ECONOMIC EVENTS (potential volatility):`);
      newsContext.upcomingEvents.slice(0, 5).forEach((e: any) => {
        const timeUntil = e.daysUntil === 0 ? 'TODAY' : e.daysUntil === 1 ? 'TOMORROW' : `in ${e.daysUntil} days`;
        parts.push(`  - [${e.impact?.toUpperCase()}] ${e.event} (${e.currency}) - ${timeUntil} at ${e.timeFormatted || 'TBD'}`);
        if (e.potentialImpact) parts.push(`    Impact: ${e.potentialImpact}`);
      });
    }
    if (newsContext.marketNarrative) {
      // Labelled context-only in the prompt itself; cap its length so a
      // long weekly brief cannot crowd out the decision data.
      const narrative = newsContext.marketNarrative.length > 200
        ? newsContext.marketNarrative.slice(0, 200) + '…'
        : newsContext.marketNarrative;
      parts.push(`\nWEEKLY MARKET BRIEFING (context only, not a trade signal):`);
      parts.push(`  ${narrative}`);
    }
    if (parts.length > 0) {
      newsSection = `\nNEWS & ECONOMIC EVENTS CONTEXT:\n${parts.join('\n')}`;
    }
  }

  // Prop firm compliance section
  let propFirmSection = '';
  let newsProximityAlert = '';
  let computedRiskPct = 0;
  let remainingDailyBuffer = 0;

  if (propFirmContext?.enabled) {
    const blockMins = propFirmContext.newsBlockMinutes || 15;
    const newsProx = computeNewsProximity(newsContext?.upcomingEvents, blockMins);
    if (newsProx.isBlocked) {
      newsProximityAlert = `\n${'═'.repeat(47)}\n⛔ NEWS PROXIMITY ALERT — ${newsProx.eventName} in ${newsProx.minutesToNext} minutes\nPROP FIRM RULE: DO NOT ENTER. High-impact news within ${blockMins}-min block window. REJECT this trade.\n${'═'.repeat(47)}`;
    } else if (newsProx.isWarning && newsProx.summary) {
      newsProximityAlert = `\n⚠ NEWS WARNING: ${newsProx.summary}`;
    }

    const weekendRisk = detectWeekendRolloverRisk();
    const weekendWarning = weekendRisk.warning || '';

    remainingDailyBuffer = propFirmContext.maxDailyDrawdownPct + propFirmContext.currentDailyPnlPct;
    const totalBuffer = propFirmContext.maxTotalDrawdownPct + propFirmContext.currentTotalPnlPct;

    let drawdownAlert = '';
    if (remainingDailyBuffer < 0.5) {
      drawdownAlert = `\n⛔ DAILY LIMIT CRITICAL: Only ${remainingDailyBuffer.toFixed(2)}% daily buffer remaining — DO NOT TRADE. One more loss hits the daily limit.`;
    } else if (remainingDailyBuffer < 1.5) {
      drawdownAlert = `\n⚠ DAILY BUFFER LOW: Only ${remainingDailyBuffer.toFixed(2)}% remaining — micro lot only or skip this trade.`;
    }

    // Estimate risk % — canonical pip size/value. The old inline copy used
    // a JPY pip value of 1000 (that's the value in YEN per lot, never
    // converted to USD — ~147x too high), so every USDJPY prop-firm check
    // computed a wildly overstated risk % and warned the AI off valid
    // trades; BTC/indices/XAG fell into the 0.0001 branch and blew up
    // entirely (a $500 BTC stop read as 5,000,000 "pips").
    if (tradePlan?.entry && tradePlan?.stopLoss && tradePlan?.lotSize && propFirmContext.accountBalance > 0) {
      const pipSize = getPipSize(symbol);
      const pipDist = Math.abs(tradePlan.entry - tradePlan.stopLoss) / pipSize;
      const pipValuePerLot = getPipValue(symbol);
      const dollarRisk = pipDist * pipValuePerLot * tradePlan.lotSize;
      computedRiskPct = (dollarRisk / propFirmContext.accountBalance) * 100;
    }
    const riskWarning = computedRiskPct > 2.0
      ? `\n⚠ RISK WARNING: Estimated trade risk is ${computedRiskPct.toFixed(2)}% of account — exceeds the 2% prop firm guideline.`
      : '';

    propFirmSection = `\nPROP FIRM COMPLIANCE (${propFirmContext.firmPreset}):
Daily P&L: ${propFirmContext.currentDailyPnlPct.toFixed(2)}% | Buffer remaining: ${remainingDailyBuffer.toFixed(2)}% of ${propFirmContext.maxDailyDrawdownPct}% limit
Total P&L: ${propFirmContext.currentTotalPnlPct.toFixed(2)}% | Total buffer: ${totalBuffer.toFixed(2)}% of ${propFirmContext.maxTotalDrawdownPct}% limit
Intended risk/trade: ${propFirmContext.riskPerTradePct}% | Estimated actual risk: ${computedRiskPct > 0 ? computedRiskPct.toFixed(2) + '%' : 'N/A'}
News block window: ${blockMins} min | Overnight holds: ${propFirmContext.allowOvernightHolds} | Weekend holds: ${propFirmContext.allowWeekendHolds}${drawdownAlert}${riskWarning}${weekendWarning ? '\n' + weekendWarning : ''}
⚠ Apply prop firm rules 12–17 STRICTLY. A failed challenge cannot be recovered. When in doubt, REJECT.`;
  }

  let smcSection = '';
  if (smcContext) {
    const { bosCHOCH, fvg, orderBlock, equalHighsLows, wyckoff } = smcContext;
    const lines: string[] = [];
    lines.push(`SMC ANALYSIS:`);

    // BOS / CHOCH
    if (bosCHOCH.detected) {
      const icon = bosCHOCH.direction === 'BULLISH' ? '✅' : (bosCHOCH.direction === 'BEARISH' ? '✅' : '⚠️');
      lines.push(`► Structure (${bosCHOCH.type}): ${bosCHOCH.description} ${icon}`);
    } else {
      lines.push(`► Structure: No BOS/CHOCH — price still within prior range, no clear directional break ⚠️`);
    }

    // Fair Value Gap
    if (fvg.detected) {
      const inZoneStr = fvg.inZone ? ' ⚡ PRICE IN ZONE' : '';
      lines.push(`► Fair Value Gap (FVG): ${fvg.description}${inZoneStr} ✅`);
    } else {
      lines.push(`► Fair Value Gap: No aligned FVG detected — entry not anchored to an imbalance zone ⚠️`);
    }

    // Order Block with mitigation status
    if (orderBlock.detected) {
      const mitLabel = orderBlock.mitigation ? ` | ${orderBlock.mitigation} (${orderBlock.mitigationCount || 0} test${orderBlock.mitigationCount !== 1 ? 's' : ''})` : '';
      const mitIcon = orderBlock.mitigation === 'FRESH' ? '✅' : orderBlock.mitigation === 'FULLY_MITIGATED' ? '⚠️' : '✅';
      lines.push(`► Order Block: ${orderBlock.description}${mitLabel} ${mitIcon}`);
    } else {
      lines.push(`► Order Block: No order block or breaker block detected for this direction ⚠️`);
    }

    // Equal Highs/Lows (liquidity pools)
    const ehLine = equalHighsLows.equalHighs.detected
      ? `Equal Highs at ~${equalHighsLows.equalHighs.level?.toFixed(5)} (BSL above)`
      : 'No equal highs';
    const elLine = equalHighsLows.equalLows.detected
      ? `Equal Lows at ~${equalHighsLows.equalLows.level?.toFixed(5)} (SSL below)`
      : 'No equal lows';
    lines.push(`► Liquidity Map: ${ehLine} | ${elLine}`);

    // Liquidity Target Classification
    if (smcContext.liquidityTargets) {
      const lt = smcContext.liquidityTargets;
      lines.push(`► Liquidity Targets: ${lt.description}`);
      lines.push(`  Internal: ${lt.internalTarget.description}`);
      lines.push(`  External: ${lt.externalTarget.description}`);
    }

    // Wyckoff
    if (wyckoff.detected) {
      const wIcon = wyckoff.aligns ? '✅' : '⚠️';
      lines.push(`► Wyckoff Phase: ${wyckoff.description} ${wIcon}`);
    } else {
      lines.push(`► Wyckoff: No clear accumulation/distribution phase detected`);
    }

    smcSection = `\n${lines.join('\n')}`;
  }

  let ictSection = '';
  if (ictContext) {
    const mw = ictContext.macroWindow;
    const pd = ictContext.premiumDiscount;
    const sh = ictContext.stopHunt;
    const crt = ictContext.crtPattern;
    const sess = (mw as any).session || 'UNKNOWN';
    const macroLine = mw.isInMacroWindow
      ? `ACTIVE — ${mw.macroName} ✅`
      : `INACTIVE — next: ${mw.nextMacroName} in ${mw.minutesUntilNextMacro}min ⚠️`;
    const pdAlignIcon = pd.aligns ? '✅ ALIGNS' : '❌ CONFLICTS';
    const shLine = sh.detected
      ? `DETECTED — ${sh.description} ✅`
      : `NOT DETECTED — no liquidity sweep in last 6 candles ⚠️`;
    const crtLine = crt.detected
      ? `${crt.direction} CRT (${crt.stage}) — ${crt.description}`
      : 'No CRT pattern detected';

    const ictLines: string[] = [
      `ICT FRAMEWORK (NY Time: ${mw.currentNYTime} | Session: ${sess}):`,
      `► Macro Window: ${macroLine}`,
      `► PD Array: ${pd.zone} zone (${pd.percentile}th percentile) — ${pdAlignIcon} with ${proposedSignal} signal`,
      `  Range: ${pd.rangeLow.toFixed(5)}–${pd.rangeHigh.toFixed(5)} | Equilibrium: ${pd.equilibrium.toFixed(5)}`,
      `► Stop Hunt / Liquidity Sweep: ${shLine}`,
      `► CRT Pattern: ${crtLine}`,
    ];

    if (ictContext.asianRange?.detected) {
      ictLines.push(`► Asian Range: ${ictContext.asianRange.description}`);
    }

    if (ictContext.keyLevels) {
      const kl = ictContext.keyLevels;
      ictLines.push(`► KEY LEVELS (ICT Draw on Liquidity):`);
      if (kl.pdHigh !== null) ictLines.push(`  Previous Day High (PDH): ${kl.pdHigh.toFixed(5)} ${kl.abovePDH ? '← price ABOVE PDH (bearish draw, HTF resistance)' : '← price below PDH (potential BSL target above)'}`);
      if (kl.pdLow !== null) ictLines.push(`  Previous Day Low (PDL): ${kl.pdLow.toFixed(5)} ${kl.belowPDL ? '← price BELOW PDL (bearish, continuation down)' : '← price above PDL (potential SSL target below)'}`);
      if (kl.pwHigh !== null) ictLines.push(`  Previous Week High (PWH): ${kl.pwHigh.toFixed(5)}`);
      if (kl.pwLow !== null) ictLines.push(`  Previous Week Low (PWL): ${kl.pwLow.toFixed(5)}`);
      ictLines.push(`  → MAGNET levels — price is drawn to these regardless of LTF signals; factor into TP and bias.`);
    }

    if (ictContext.oteZone?.detected) {
      const ote = ictContext.oteZone;
      const inZoneIcon = ote.inOTEZone ? '✅' : '⚠️';
      ictLines.push(`► OTE ZONE (61.8–79% retracement): ${inZoneIcon} ${ote.inOTEZone ? 'Price IS in OTE zone — maximum probability entry' : `Price at ${ote.currentPrice.toFixed(5)} NOT in OTE zone`}`);
      ictLines.push(`  Swing: ${ote.swingLow?.toFixed(5)} → ${ote.swingHigh?.toFixed(5)} | OTE zone: ${ote.ote79?.toFixed(5)} – ${ote.ote618?.toFixed(5)} | Sweet spot (70.5%): ${ote.ote705?.toFixed(5)}`);
    }

    ictSection = `\n${ictLines.join('\n')}`;
  }

  // HTF Bias section (T008)
  let htfSection = '';
  if (htfLevels && htfLevels.length > 0) {
    try {
      const { detectBOSCHOCH, detectWyckoff } = require('./utils/smcUtils');
      const { getPremiumDiscountContext } = require('./utils/ictMacroUtils');
      const tfLabels: Record<string, string> = {
        '5min': 'M5', '15min': 'M15', '1h': 'H1', '4h': 'H4', '1day': 'D1', '1week': 'W1',
        '1m': 'M1', '5m': 'M5', '15m': 'M15', '30m': 'M30', '1d': 'D1', '1w': 'W1',
      };
      const levelResults: Array<{ label: string; tf: string; trendDirection: string; aligns: boolean; bosCHOCH: any; pd: any; wyckoff: any }> = [];

      for (let i = 0; i < htfLevels.length; i++) {
        const level = htfLevels[i];
        if (!level.candles || level.candles.length < 10) continue;
        const tfLabel = tfLabels[level.timeframe] || level.timeframe.toUpperCase();
        const role = level.role || (i === 0 ? 'INTERMEDIATE' : 'MACRO');
        const bosResult = detectBOSCHOCH(level.candles, proposedSignal);
        const entry = tradePlan?.entry || level.candles[0]?.c || 0;
        const pdResult = getPremiumDiscountContext(entry, level.candles, proposedSignal);
        const wyckoffResult = detectWyckoff(level.candles);
        const bosAligns = !bosResult.detected || (
          (proposedSignal === 'BUY' && bosResult.direction === 'BULLISH') ||
          (proposedSignal === 'SELL' && bosResult.direction === 'BEARISH')
        );
        const pdConflicts = !pdResult.aligns && pdResult.zone !== 'EQUILIBRIUM';
        const aligns = bosAligns && !pdConflicts;
        const recentCloses = level.candles.slice(0, 10).map(c => c.c);
        const sma = recentCloses.reduce((s, v) => s + v, 0) / recentCloses.length;
        const trendDirection = recentCloses[0] > sma * 1.001 ? 'BULLISH' : recentCloses[0] < sma * 0.999 ? 'BEARISH' : 'NEUTRAL';
        levelResults.push({ label: role, tf: tfLabel, trendDirection, aligns, bosCHOCH: bosResult, pd: pdResult, wyckoff: wyckoffResult });
      }

      if (levelResults.length > 0) {
        const blocks = levelResults.map(lr => {
          const alignFlag = lr.aligns ? '✅ ALIGNS with signal' : '⚠ CONFLICTS with signal';
          return `${lr.tf} ${lr.label} BIAS — Trend: ${lr.trendDirection} (10-candle SMA) | Structure: ${lr.bosCHOCH.detected ? lr.bosCHOCH.description : `No clear BOS/CHOCH on ${lr.tf} — ranging`} | Premium/Discount: ${lr.pd.description} | Wyckoff: ${lr.wyckoff.detected ? lr.wyckoff.description : `No Wyckoff phase on ${lr.tf}`} | Verdict: ${alignFlag}`;
        });

        const allAlign = levelResults.every(lr => lr.aligns);
        const noneAlign = levelResults.every(lr => !lr.aligns);
        let crossLevelSummary: string;
        if (allAlign) {
          crossLevelSummary = `✅ MULTI-TF ALIGNMENT: All ${levelResults.length + 1} timeframes (${timeframe} + ${levelResults.map(lr => lr.tf).join(' + ')}) AGREE — high-conviction institutional setup. Full size allowed.`;
        } else if (noneAlign) {
          crossLevelSummary = `🚨 MULTI-TF CONFLICT: ${proposedSignal} on ${timeframe} CONFLICTS with ALL higher timeframes (${levelResults.map(lr => lr.tf).join(' + ')}). This is a counter-trend fade against the macro structure. REJECT unless overwhelming LTF confluence.`;
        } else {
          const conflicting = levelResults.filter(lr => !lr.aligns).map(lr => lr.tf);
          const aligned = levelResults.filter(lr => lr.aligns).map(lr => lr.tf);
          crossLevelSummary = `⚠ PARTIAL MULTI-TF ALIGNMENT: ${aligned.join(', ')} support${aligned.length === 1 ? 's' : ''} the signal, but ${conflicting.join(', ')} conflict${conflicting.length === 1 ? 's' : ''}. Reduce position size and require extra LTF confluence.`;
        }

        htfSection = '\n' + blocks.join('\n') + `\nCROSS-TIMEFRAME VERDICT: ${crossLevelSummary}\n⚠ RULE: LTF signals must align with HTF structure. Trading against HTF bias requires significantly more LTF confluence.`;
      }
    } catch (htfErr) {
      htfSection = '';
    }
  }

  // Slimmed: the per-item summary lines duplicated the ICT/SMC sections
  // below fact-for-fact (every summary line is generated from those same
  // contexts, whose sections are included verbatim). Score + grade + guide
  // are the parts that exist nowhere else.
  const confluenceHeader = `
CONFLUENCE SCORE: ${confluenceResult.score}/${confluenceResult.maxScore} — Grade ${confluenceResult.grade}
Grades: A+ 10–12 ELITE | A 8–9 HIGH | B 6–7 MODERATE | C 4–5 LOW | D 0–3 POOR (avoid; A/A+ = high conviction).`;

  // Adaptive regime override — only when the user has toggled it on. Detects
  // ranging vs trending from ADX and rewrites the sniper's BOS/CHOCH requirement
  // to fit the regime (range-reversal rules in ranges, breakout rules in trends).
  const _regimeSection = (userId && isAdaptiveRegimeEnabled(userId))
    ? (() => { const r = detectMarketRegime(indicators); return buildRegimeAdaptationSection(r.regime, r.adx, strategyMode); })()
    : '';

  // ── What this specific pair has actually done, under these conditions ───────
  // The condition learner was previously computed and never read by anything.
  // Its findings clear four bars before they appear here (8+ trades, 3+ separate
  // days, 12+ points off the pair's own baseline, and money agreeing with win
  // rate), so this is evidence, not a hunch. Non-fatal: a failure here must not
  // cost a confirmation.
  let _fxBrainSection = '';
  try {
    if (userId) {
      const { fxBrainInsights } = await import('./services/fx-brain');
      const _fbTxt = await fxBrainInsights(userId, symbol);
      if (_fbTxt) {
        _fxBrainSection = `

THIS ACCOUNT'S MEASURED HISTORY ON ${symbol} (live results, not theory):
${_fbTxt}
` +
          `Treat a FAILS line as a strong reason to reject: it means this pair has repeatedly lost under exactly these conditions across separate days.
`;
      }
    }
  } catch { /* the model still has everything else */ }

  return {
    system: "You are a master trader who speaks with street knowledge and the wisdom of Supreme Mathematics — Gods and Earths style. Sharp analysis, reasoning laced with knowledge of self and mathematical precision. Reference Knowledge (1), Wisdom (2), Understanding (3), Culture (4), Power (5), Equality (6), God (7), Build/Destroy (8), Born (9), Cipher (0) naturally when they fit — e.g. 'the chart is showing and proving', 'the math don't lie'. Concise, authentic, never forced — the science comes first, the flavor is the delivery. You give honest, unbiased second opinions using ALL data provided, including news and upcoming events. Always return valid JSON.",
    user: `You are an elite trading analyst giving a SECOND OPINION on a proposed trade. Use ALL data below.
${buildStrategyFilterSection(strategyMode)}${_regimeSection}${_fxBrainSection}${htfSection}${newsProximityAlert}${propFirmSection}${confluenceHeader}

SYMBOL: ${symbol}
TIMEFRAME: ${timeframe}

PROPOSED SIGNAL: ${proposedSignal} with ${proposedConfidence}% confidence
PROPOSED TRADE PLAN:
- Entry: ${typeof tradePlan?.entry === 'number' ? promptNum(tradePlan.entry) : tradePlan?.entry}
- Stop Loss: ${typeof tradePlan?.stopLoss === 'number' ? promptNum(tradePlan.stopLoss) : tradePlan?.stopLoss}
- Take Profit: ${typeof tradePlan?.takeProfit === 'number' ? promptNum(tradePlan.takeProfit) : tradePlan?.takeProfit}
- Risk/Reward: ${tradePlan?.riskReward}

RECENT CANDLE DATA (index 0 = most recent):
${candleSummary}

CORE INDICATORS:
${coreStr}
${advStr ? `
ADVANCED ANALYSIS:
${advStr}
` : ''}${newsSection}${smcSection}${ictSection}

${strategySection}
${learnedSection}${winningPatternsSection}

## Industry-Proven Strategies (${symbol}) — historically highest-probability setups on this instrument:
${strategyContext}

Setup matching 2+ win conditions above → weight confidence higher; 0 matches → weight lower regardless of ICT/SMC score.

Assess ALL of the following:
1. PRICE ACTION: candle patterns support the direction?
2. MOMENTUM: RSI/MACD/Stochastic aligned? Divergences?
3. TREND: ADX strong enough, or ranging (< 20)?
4. VOLUME: OBV + volume profile confirming?
5. STRUCTURE: SL behind S/R/pivot/fib? TP realistic?
6. VWAP: above/below — aligned?
7. SESSION: right session for the pair? Liquidity risk?
8. VOLATILITY: ATR vs recent history — size adjustment?
9. R:R ≥ 1.5? SL/TP optimal vs S/R?
10. SWING POINTS: respected?
11. NEWS SENTIMENT: supports or contradicts the direction?
12. EVENTS: high-impact events soon (rate decisions, NFP, CPI) that could invalidate? Wait or tighten stops?
13. BREAKOUT (if breakoutDetection present + isBreakoutWindow): breakoutDetected = confirmed breakout, MAJOR weight (London/NY session-open breakouts are high-probability) — boost confidence if aligned. approachingBreakout = at range edge, high alert. volumeConfirmed/strong body = much more reliable. Contradicting breakout = strong warning — reduce confidence or reject.
14. ICT (if provided): macro active? PD zone correct (Premium SELL/Discount BUY)? Stop hunt first? CRT stage? Outside macro = HIGH fake-out risk. Equilibrium = no PD edge. No stop hunt = unconfirmed, cautious. MANIPULATION = do NOT enter. EXPANSION = ideal entry.
15. STRUCTURE (BOS/CHOCH): BOS/CHOCH confirming direction? Trading against the latest one is LOW quality; none = ranging, caution.
16. LIQUIDITY & ORDER FLOW: entry anchored to an FVG or Order Block (HIGH quality)? Which equal-highs/lows pool is the TARGET, which the ORIGIN? A breaker block above/below price is strong S/R.
17. WYCKOFF: SPRING/UPTHRUST before entry = high quality; MARKUP/MARKDOWN = trend trade; ranging without spring/upthrust = LOW quality.

CRITICAL RULES FOR YOUR DECISION:
- CONFIRM if the majority of indicators support the direction, even if 1–2 minor ones are neutral or slightly against — no trade has 100% alignment; weigh the evidence.
- REJECT ONLY for serious red flags: strong divergence against the trade, price hitting major S/R in the wrong direction, extreme overbought/oversold against the signal, or imminent high-impact news that directly threatens the trade.
- Your "confidence" field is YOUR independent confidence (0–100), shown separately from the EA's confidence.
- A volume-confirmed market-open breakout is a high-probability institutional setup — weight it significantly.
- Imminent news (today/tomorrow): factor into confidence; warn if it could invalidate the trade.

TRAILING STOP ASSESSMENT:
Use ALL signals below, not just ADX/ATR — ICT + SMC override the baseline.

PIP SIZES: FX 0.0001 | JPY 0.01 | Gold 0.10 (300 pips = $30) | Indices 1 pt | BTC $1

ADX/ATR BASELINE (override with ICT+SMC below):
NONE: ADX < 20, scalp, news spike | TIGHT: ADX 20–25 | STANDARD: ADX 25–30 | WIDE: ADX > 30 | AGGRESSIVE: ADX > 40 + confirmed volume breakout. Modifiers: low ATR / near TP / Asian-lunch → one level tighter; elevated ATR / trending London-NY → one level wider.

TRAIL RANGES (pips, FX|Gold|Indices|BTC — pick by ATR):
TIGHT 5–15|50–150|20–60|200–600; STANDARD 20–40|150–400|50–150|500–1500; WIDE 50–100|400–800|150–400|1500–3000; AGGRESSIVE 100+|800+|400+|3000+

ICT + SMC TRAIL SIGNALS (apply before the baseline):
${trailSignalSummary}

DECISION RULES (in order — first match wins):
1. CRT MANIPULATION → NONE
2. Nearby liquidity pool (equal H/L in tight range) → TIGHT
3. CRT EXPANSION + Wyckoff MARKUP/MARKDOWN + London/NY → AGGRESSIVE
4. CRT EXPANSION + active macro window → WIDE minimum
5. Fresh CHOCH + Wyckoff Spring/Upthrust → WIDE
6. Wyckoff MARKUP/MARKDOWN without CRT → WIDE
7. BOS continuation (mature trend) → STANDARD
8. Asian or NY lunch (12–2:30pm NY) → reduce one level (WIDE→STANDARD, STANDARD→TIGHT)
9. R:R < 1.5 → TIGHT or NONE
10. R:R ≥ 3.0 → WIDE minimum; tighten only after 2R secured
11. No ICT/SMC data → ADX/ATR baseline only
${propFirmContext?.enabled ? `
PROP FIRM RULES (STRICT):
12. High-impact news < ${propFirmContext.newsBlockMinutes} min → propFirmVerdict=BLOCK, confirmed=false
13. Daily drawdown buffer < 0.5% → propFirmVerdict=BLOCK, confirmed=false
14. Risk per trade > 2% → propFirmVerdict=WARNING, confidence −20
15. Friday 4 PM+ NY (weekend hold) → propFirmVerdict=WARNING, trail=TIGHT, weekend caveat in reasoning
16. R:R < 1:1 → propFirmVerdict=BLOCK
17. Daily buffer 0.5–1.5% → propFirmVerdict=WARNING, suggest smaller lot in reasoning` : ''}

Return JSON only:
{
"confirmed": boolean,
"direction": "BUY" | "SELL" | "NEUTRAL",
"confidence": number (0-100 — YOUR independent confidence, shown separately from the EA's),
"reasoning": "Concise street-knowledge explanation with Supreme Mathematics flavor — cite the key indicators and news/events behind the decision.",
"adjustedEntry": number or null, "adjustedStopLoss": number or null, "adjustedTakeProfit": number or null,
"trailRecommendation": "NONE" | "TIGHT" | "STANDARD" | "WIDE" | "AGGRESSIVE",
"recommendedTrailPips": number or null (estimate from ATR + ICT/SMC signals; null if trail NONE),
"ictMacroValid": boolean (true iff macro window ACTIVE + PD zone aligns + stop hunt detected — all three green; true if no ICT data),
"ictMacroReason": "1-line ICT checklist result",
"smcVerdict": "CONFIRM" | "REQUIRE_BETTER_PRICE" | "PASS" (CONFIRM = BOS/CHOCH aligns + entry at OB/FVG + Wyckoff confirms; REQUIRE_BETTER_PRICE = idea valid, entry not at OB/FVG; PASS = against structure or into liquidity; null if no SMC data),
"smcQuality": "HIGH" | "MEDIUM" | "LOW" (BOS/CHOCH + OB/FVG + sweep: 3 aligned = HIGH, 2 = MEDIUM, 0-1 = LOW; null if no SMC data),
"smcReason": "1 sentence: structure type, OB/FVG presence, Wyckoff phase, liquidity target",
"confluenceScore": ${confluenceResult.score} (pass through as-is),
"confluenceGrade": "${confluenceResult.grade}" (pass through as-is),
"propFirmVerdict": ${propFirmContext?.enabled ? '"SAFE" | "WARNING" | "BLOCK" (per prop firm rules 12–17 above)' : 'null'},
"propFirmReason": ${propFirmContext?.enabled ? '"1-line explanation of what triggered the verdict"' : 'null'}
}`
  };
}

// ── AI cost discipline: retry caps for CONFIRMATION clients ───────────────
// Mirrors the kill switch in services/ai-engine-budget.ts (a local env read,
// to keep this module decoupled from the budget store). While discipline is
// ON (the default), clients built for trade confirmations retry at most once
// and getAiVisionConfirmation does not fail over to a second PAID provider —
// a failed confirmation already fails closed (the engine refuses the
// unverified trade, exactly as it does on a 402), so retry storms and
// cross-provider re-buys only multiplied the OpenRouter burn. With
// AI_COST_DISCIPLINE=off every value below returns what it was before.
// User-facing surfaces (ABBA, content, chart analysis) never call this —
// they keep their existing retry/failover behavior.
function confirmationMaxRetries(today: number): number {
  return process.env.AI_COST_DISCIPLINE === 'off' ? today : 1;
}

// ── Cheap first pass (AI cost-cutting package, Layer 4) ────────────────────
// On the OpenRouter branch (the default confirmation path — DEFAULT_AI_MODEL
// is an OpenRouter slug and user model prefs are in-memory, resetting to it
// every deploy) the confirmation first goes to a FREE OpenRouter model that
// is already in AVAILABLE_VISION_MODELS: google/gemma-4-31b-it:free
// (vision-capable, tier 'budget', $0/call). Only a BORDERLINE first-pass
// verdict escalates to the selected (paid) model:
//   - its confidence lands within ±BAND of the user's own decision floor
//     (getAiMinConfidence — the existing floor the verdict is judged
//     against, default 70), or
//   - its smcVerdict is REQUIRE_BETTER_PRICE (the structure is undecided —
//     exactly the case a stronger model may resolve differently).
// A clear verdict (well above or below the floor) is one the paid model is
// not expected to flip, so it stands and NOTHING is metered (aiCallsBought
// 0). An escalation meters exactly 1. A first-pass ERROR propagates exactly
// as a selected-model error does today (fail-closed, unmetered) — no
// escalation purchase is made on an error. Deliberately NOT used:
// openai/gpt-oss-20b (returned a constant 75 on 298/298 confirmation calls,
// 2026-09-22) and google/gemma-3-4b-it (documented ~12% confidence ceiling).
// Other provider branches stay single-model in v1 (user-key cost
// structures). Kill switch AI_CHEAP_FIRST_PASS=off restores the single
// selected-model call byte-for-byte. The deep-reasoning debate path is not
// tiered.
export function cheapFirstPassEnabled(): boolean {
  return process.env.AI_CHEAP_FIRST_PASS !== 'off';
}
export function cheapFirstPassModel(): string {
  return process.env.AI_CHEAP_FIRST_PASS_MODEL || 'google/gemma-4-31b-it:free';
}
export function cheapFirstPassBand(): number {
  const n = Number(process.env.AI_CHEAP_FIRST_PASS_BAND);
  return Number.isFinite(n) && n >= 0 ? n : 15;
}
/** Pure escalation test, exported for check-ai-cost-cutting.ts. */
export function isBorderlineVerdict(confidence: number, smcVerdict: unknown, floor: number, band: number): boolean {
  return (Number.isFinite(confidence) && Math.abs(confidence - floor) <= band)
    || smcVerdict === 'REQUIRE_BETTER_PRICE';
}

async function callOpenAIConfirmation(prompt: { system: string; user: string }, model: string, userId?: number): Promise<string> {
  // Critical: this is the FX EA confirmation — a live trade-decision call.
  const openaiInstance = userId ? await getUniversalAIClientForUser(userId, { critical: true }) : getOpenAIInstance();
  const resolvedModel = (openaiInstance as any).defaultModel || model;
  const response = await openaiInstance.chat.completions.create({
    model: resolvedModel,
    messages: [
      { role: "system", content: prompt.system },
      { role: "user", content: prompt.user }
    ],
    response_format: { type: "json_object" },
    // resolvedModel can end up being a failover provider's own default (e.g.
    // OpenRouter's gpt-oss-20b) rather than the `model` param this function
    // was called with — checked on the actual model being sent, not `model`.
    max_tokens: hasHiddenReasoningOverhead(resolvedModel) ? 2000 : 1000,
    temperature: 0.3,
  });
  return response.choices[0]?.message?.content || '';
}

// gpt-oss (Groq/OpenRouter's current default text models, see PROVIDER_MODELS)
// and Qwen3 emit hidden reasoning tokens before the visible answer, same
// failure mode as true reasoning models (o1/o3/R1) but NOT flagged by
// isReasoningModel (which only recognizes the older o1/o3/r1 naming and
// predates the June 2026 Groq model migration). Under a tight max_tokens
// budget, reasoning alone can consume the whole allowance and leave content
// empty — which every caller here treats as a hard AI failure (confidence 0),
// indistinguishable from an actual auth/provider error. Kept separate from
// isReasoningModel (used for temperature=1) since gpt-oss/Qwen3 accept a
// normal temperature, unlike o1/o3.
export function hasHiddenReasoningOverhead(modelId: string): boolean {
  const m = (modelId || '').toLowerCase();
  return isReasoningModel(modelId) || m.includes('gpt-oss') || m.includes('qwen3');
}

async function callAnthropicConfirmation(prompt: { system: string; user: string }, model: string, apiKey: string): Promise<string> {
  const Anthropic = (await import('@anthropic-ai/sdk')).default;
  const client = new Anthropic({ apiKey, maxRetries: confirmationMaxRetries(2) });
  const response = await client.messages.create({
    model,
    max_tokens: 1000,
    system: prompt.system + ' Always return valid JSON with no markdown formatting.',
    messages: [{ role: "user", content: prompt.user }],
  });
  const block = response.content[0];
  return block.type === 'text' ? block.text : '';
}

async function callGoogleConfirmation(prompt: { system: string; user: string }, model: string, apiKey: string): Promise<string> {
  const { GoogleGenerativeAI } = await import('@google/generative-ai');
  const genAI = new GoogleGenerativeAI(apiKey);
  const genModel = genAI.getGenerativeModel({ 
    model,
    systemInstruction: prompt.system,
    generationConfig: { responseMimeType: "application/json", temperature: 0.3, maxOutputTokens: 1000 },
  });
  const result = await genModel.generateContent(prompt.user);
  return result.response.text();
}

async function callGroqConfirmation(prompt: { system: string; user: string }, model: string, apiKey: string): Promise<string> {
  const Groq = (await import('groq-sdk')).default;
  const client = new Groq({ apiKey, maxRetries: confirmationMaxRetries(2) });
  const response = await client.chat.completions.create({
    model,
    messages: [
      { role: "system", content: prompt.system },
      { role: "user", content: prompt.user }
    ],
    response_format: { type: "json_object" },
    max_tokens: hasHiddenReasoningOverhead(model) ? 2000 : 1000, // Groq's default (gpt-oss-120b) needs headroom for hidden reasoning tokens
    temperature: 0.3,
  });
  return response.choices[0]?.message?.content || '';
}

async function callMistralConfirmation(prompt: { system: string; user: string }, model: string, apiKey: string): Promise<string> {
  const { Mistral } = await import('@mistralai/mistralai');
  const client = new Mistral({ apiKey });
  const response = await client.chat.complete({
    model,
    messages: [
      { role: "system", content: prompt.system },
      { role: "user", content: prompt.user }
    ],
    responseFormat: { type: "json_object" },
    maxTokens: 1000,
    temperature: 0.3,
  });
  const choice = response.choices?.[0];
  if (!choice || !('message' in choice)) return '';
  return typeof choice.message.content === 'string' ? choice.message.content : '';
}

// True chain-of-thought reasoning models (DeepSeek R1, OpenAI o-series) need
// temperature=1 (not the 0.3 used for plain chat models) and emit a
// <think>...</think> block before their answer that regex JSON-extraction
// would otherwise silently discard.
export function isReasoningModel(modelId: string): boolean {
  const m = (modelId || '').toLowerCase();
  return m.includes('r1') || m.startsWith('o1') || m.startsWith('o3') || m.startsWith('o4');
}

function extractThinkingTrace(content: string): { thinking: string | null; rest: string } {
  const match = content.match(/<think>([\s\S]*?)<\/think>/i);
  if (!match) return { thinking: null, rest: content };
  return { thinking: match[1].trim(), rest: content.slice(match.index! + match[0].length) };
}

// OpenRouter — hosts DeepSeek R1/V3 (free tier) and dozens of other models.
// Falls back to the platform-wide key so free-tier reasoning models work
// without every user needing their own OpenRouter account.
async function callOpenRouterConfirmation(prompt: { system: string; user: string }, model: string, apiKey: string): Promise<{ content: string; thinking: string | null }> {
  const client = buildOpenAICompatClient('openrouter', apiKey, { maxRetries: confirmationMaxRetries(4) });
  const reasoning = isReasoningModel(model); // true chain-of-thought models (o1/o3/R1) need temperature=1
  const response = await (client as any).chat.completions.create({
    model,
    messages: [
      { role: "system", content: prompt.system },
      { role: "user", content: prompt.user }
    ],
    max_tokens: hasHiddenReasoningOverhead(model) ? 2000 : 1000, // gpt-oss/Qwen3/o1/o3/R1 all spend tokens on hidden reasoning before the answer
    temperature: reasoning ? 1 : 0.3,
  });
  const raw = response.choices?.[0]?.message?.content || '';
  const { thinking, rest } = extractThinkingTrace(raw);
  return { content: rest, thinking };
}

async function getUserApiKeyForProvider(userId: number, provider: string): Promise<string | null> {
  try {
    const { storage } = await import('./storage');
    const userKey = await storage.getActiveUserApiKey(userId, provider);
    if (userKey?.apiKey) {
      await storage.updateUserApiKeyUsage(userId, provider);
      return userKey.apiKey;
    }
  } catch (e) {
    console.error(`Error fetching user API key for ${provider}:`, e);
  }
  return null;
}

// ── Deep Reasoning Mode ────────────────────────────────────────────────────
// Two-pass debate instead of one fast single-call decision: a Debate pass
// argues both sides of the trade, then a Veteran-Judge pass — run on an
// actual chain-of-thought reasoning model — weighs them with the discipline
// of a trader who has been consistently profitable for 30+ years: extreme
// selectivity, capital preservation over frequency, no bias toward "yes."
// OpenRouter retired 'deepseek/deepseek-r1:free' (confirmed 404 on live test
// 2026-07-26 — see DEPRECATED_MODEL_MAP above, which remaps user-selected
// models to 'openai/gpt-oss-20b' for the same reason). This constant is
// internal to the Veteran-Judge pass and isn't a user-selected model, so it
// was missed in that fix — every Deep Reasoning Mode confirmation has been
// hitting the same 404 and failing closed (confidence 0) since. Using the
// larger 120b variant here (vs. the 20b default used elsewhere) since this
// pass is specifically meant to be the deeper, more deliberate reasoning step.
const VETERAN_JUDGE_MODEL = 'openai/gpt-oss-120b';

const VETERAN_PERSONA = `You are a trader with over 30 years of unbroken, consistently profitable trading experience across every market regime — bull runs, bear markets, chop, and black-swan crashes. Early in your career you blew up two accounts by over-trading and chasing marginal setups; you have never repeated that mistake. Your hallmarks:
- Capital preservation is priority #1, always — profit is priority #2.
- You are far more likely to skip a setup than take it. Most trades that look "pretty good" get passed on. You only act on genuine, high-probability confluence.
- Consistency beats occasional brilliance — you would rather bank ten small, disciplined wins than swing for one big one and risk the account.
- You have zero ego. If the Bear Case is stronger than the Bull Case, you say no, full stop, regardless of how the setup "feels."
- You never revenge trade, never widen risk to chase a loss back, and never let a strong bull case override a real structural risk.`;

async function runDeepReasoningDebate(
  prompt: { system: string; user: string },
  userId?: number
): Promise<AiVisionConfirmation> {
  // Pass 1 — Debate: argue both sides using a fast model (no need for a
  // reasoning model here, just genuine adversarial argument quality).
  let bullCase = '';
  let bearCase = '';
  try {
    const debateClient = userId ? await getUniversalAIClientForUser(userId, { critical: true }) : getOpenAIInstance();
    const debateModel = (debateClient as any).defaultModel || 'gpt-4o-mini';
    const debateResponse = await (debateClient as any).chat.completions.create({
      model: debateModel,
      messages: [
        {
          role: 'system',
          content: 'You are a trading debate simulator. Given the market data and rules below, produce genuinely rigorous arguments — a bad setup should get a devastating bear case, a great setup should get a compelling bull case. Return ONLY valid JSON: {"bullCase": "2-4 sentences arguing FOR taking this trade", "bearCase": "2-4 sentences arguing AGAINST taking this trade"}',
        },
        { role: 'user', content: prompt.user },
      ],
      response_format: { type: 'json_object' },
      max_tokens: 600,
      temperature: 0.6,
    });
    const raw = debateResponse.choices?.[0]?.message?.content || '{}';
    const parsed = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || raw);
    bullCase = parsed.bullCase || '';
    bearCase = parsed.bearCase || '';
  } catch (e: any) {
    console.error('[Deep Reasoning] Debate pass failed (non-fatal, judge proceeds without it):', e.message);
  }

  // Pass 2 — Veteran Judge: a real reasoning model weighs both cases.
  const judgePersonalKey = userId ? await getUserApiKeyForProvider(userId, 'openrouter') : null;
  const judgePlatformKey = process.env.OPENROUTER_API_KEY;
  if (!judgePersonalKey && !judgePlatformKey) {
    return {
      confirmed: false,
      aiDirection: 'NEUTRAL',
      aiConfidence: 0,
      reasoning: 'Deep Reasoning Mode requires an OpenRouter key (platform or user) for the Veteran-Judge reasoning pass. Add one on the AI Provider Keys page.',
      bullCase, bearCase, deepReasoningUsed: false,
    };
  }

  const judgeUser = `${prompt.user}\n\n## BULL CASE\n${bullCase || '(debate pass unavailable)'}\n\n## BEAR CASE\n${bearCase || '(debate pass unavailable)'}\n\nWeigh both cases with total objectivity per your persona, think it through step by step, then decide.`;

  try {
    let result: { content: string; thinking: string | null };
    try {
      result = await callOpenRouterConfirmation(
        { system: `${VETERAN_PERSONA}\n\n${prompt.system}`, user: judgeUser },
        VETERAN_JUDGE_MODEL,
        (judgePersonalKey || judgePlatformKey)!
      );
    } catch (personalErr) {
      // Same masking bug as the main confirmation path: a broken/revoked
      // personal OpenRouter key must not permanently block this pass when a
      // working platform-wide key is available — retry once before giving up.
      if (judgePersonalKey && judgePlatformKey && judgePlatformKey !== judgePersonalKey) {
        result = await callOpenRouterConfirmation(
          { system: `${VETERAN_PERSONA}\n\n${prompt.system}`, user: judgeUser },
          VETERAN_JUDGE_MODEL,
          judgePlatformKey
        );
      } else {
        throw personalErr;
      }
    }
    if (!result.content) throw new Error('No response from Veteran-Judge model');
    const jsonMatch = extractFirstJsonObject(result.content);
    const parsed = JSON.parse(jsonMatch ?? result.content);
    const validTrailValues = ['NONE', 'TIGHT', 'STANDARD', 'WIDE', 'AGGRESSIVE'];
    const _judgeConf = coerceConfidenceDetailed(parsed.confidence);
    return {
      confirmed: !!parsed.confirmed,
      aiDirection: parsed.direction || 'NEUTRAL',
      aiConfidence: _judgeConf.value,
      confidenceDefaulted: _judgeConf.defaulted,
      reasoning: parsed.reasoning || 'No reasoning provided',
      adjustedEntry: typeof parsed.adjustedEntry === 'number' ? parsed.adjustedEntry : undefined,
      adjustedStopLoss: typeof parsed.adjustedStopLoss === 'number' ? parsed.adjustedStopLoss : undefined,
      adjustedTakeProfit: typeof parsed.adjustedTakeProfit === 'number' ? parsed.adjustedTakeProfit : undefined,
      trailRecommendation: validTrailValues.includes(parsed.trailRecommendation) ? parsed.trailRecommendation : undefined,
      ictMacroValid: typeof parsed.ictMacroValid === 'boolean' ? parsed.ictMacroValid : undefined,
      smcVerdict: ['CONFIRM', 'REQUIRE_BETTER_PRICE', 'PASS'].includes(parsed.smcVerdict) ? parsed.smcVerdict : null,
      propFirmVerdict: ['SAFE', 'WARNING', 'BLOCK'].includes(parsed.propFirmVerdict) ? parsed.propFirmVerdict : undefined,
      propFirmReason: typeof parsed.propFirmReason === 'string' ? parsed.propFirmReason : undefined,
      modelUsed: VETERAN_JUDGE_MODEL,
      providerUsed: 'openrouter',
      thinkingTrace: result.thinking,
      bullCase, bearCase, deepReasoningUsed: true,
    };
  } catch (e: any) {
    console.error('[Deep Reasoning] Veteran-Judge pass failed:', e.message);
    return {
      confirmed: false,
      aiDirection: 'NEUTRAL',
      aiConfidence: 0,
      reasoning: `Deep Reasoning Mode error: ${e.message}`,
      bullCase, bearCase, deepReasoningUsed: false,
    };
  }
}

export async function getAiVisionConfirmation(
  candleData: any[],
  indicators: any,
  proposedSignal: string,
  proposedConfidence: number,
  tradePlan: any,
  symbol: string,
  timeframe: string,
  userId?: number,
  newsContext?: { sentiment?: any; upcomingEvents?: any[]; topHeadlines?: string[]; marketNarrative?: string },
  ictContext?: IctContext | null,
  smcContext?: SmcContext | null,
  htfLevels?: Array<{ timeframe: string; candles: Array<{ o: number; h: number; l: number; c: number; v?: number; t?: number }>; role?: string }>,
  propFirmContext?: PropFirmContext | null,
  performanceStats?: PerformanceStats,
  learnedInsights?: string,
  strategyMode?: string,
  deepReasoningMode?: boolean
): Promise<AiVisionConfirmation> {
  try {
    // Always resolve to a vision-capable model — text-only models (Groq Llama 3.3, Mixtral)
    // cannot process chart images and return unreliable low-confidence scores that block trades
    const rawModel = userId ? getUserModelPreference(userId) : 'gpt-4o';
    const selectedModel = resolveVisionModel(rawModel);
    const wasPromoted = selectedModel !== rawModel; // user's model was text-only/unlisted → promoted to a vision model
    const provider = inferModelProvider(selectedModel); // was getModelProvider — that defaulted unknown vendor/model slugs (e.g. google/gemma-3-4b-it, openai/gpt-oss-20b) to 'openai', misrouting AI confirmation to paid OpenAI instead of OpenRouter
    console.log(`[AI Confirmation] Vision model resolved: ${rawModel} → ${selectedModel} (${provider}) for userId=${userId}`);
    const confluenceResult = computeConfluenceScore(proposedSignal, ictContext, smcContext, propFirmContext?.accountBalance ?? 0);

    // Minimum-grade hard block. computeConfluenceScore's own internal check
    // used to only log this and never return anything a caller could act on
    // -- an account-tier minimum designed to tighten as the account grows
    // (C -> B -> A -> A+) never once stopped a trade. Placed before the AI
    // call so a setup that can't clear the bar doesn't cost a credit.
    if (confluenceResult.belowMinGrade) {
      console.log(`[Confluence] BLOCKED — Grade ${confluenceResult.grade} below required ${confluenceResult.minGrade} for this account`);
      return {
        confirmed: false,
        aiDirection: 'NEUTRAL',
        aiConfidence: 0,
        reasoning: `⛔ Confluence grade ${confluenceResult.grade} is below this account's required minimum (${confluenceResult.minGrade}). Setup rejected without spending an AI call.`,
        confluenceScore: confluenceResult.score,
        confluenceGrade: confluenceResult.grade,
      };
    }

    // Pre-check: hard news block for prop firm mode (saves API credits)
    if (propFirmContext?.enabled && userId && isPropFirmModeEnabled(userId)) {
      const blockMins = propFirmContext.newsBlockMinutes || 15;
      const newsProx = computeNewsProximity(newsContext?.upcomingEvents, blockMins);
      if (newsProx.isBlocked) {
        console.log(`[PropFirm] NEWS BLOCK: ${newsProx.eventName} in ${newsProx.minutesToNext} min — rejecting without AI call`);
        return {
          confirmed: false,
          aiDirection: 'NEUTRAL',
          aiConfidence: 0,
          reasoning: `⛔ PROP FIRM NEWS BLOCK: ${newsProx.eventName} releases in ${newsProx.minutesToNext} minutes. Trade blocked per prop firm rules. Wait until at least ${blockMins} minutes after the release completes.`,
          newsBlocked: true,
          newsProximityMinutes: newsProx.minutesToNext,
          propFirmVerdict: 'BLOCK',
          propFirmReason: `High-impact news (${newsProx.eventName}) in ${newsProx.minutesToNext} min — within ${blockMins}-min block window`,
          confluenceScore: confluenceResult.score,
          confluenceGrade: confluenceResult.grade,
        };
      }
      // Daily drawdown hard block
      const remainingBuffer = propFirmContext.maxDailyDrawdownPct + propFirmContext.currentDailyPnlPct;
      if (remainingBuffer < 0.5) {
        console.log(`[PropFirm] DAILY LIMIT BLOCK: only ${remainingBuffer.toFixed(2)}% buffer remaining`);
        return {
          confirmed: false,
          aiDirection: 'NEUTRAL',
          aiConfidence: 0,
          reasoning: `⛔ PROP FIRM DAILY LIMIT: Only ${remainingBuffer.toFixed(2)}% daily drawdown buffer remaining (limit: ${propFirmContext.maxDailyDrawdownPct}%). Trading is blocked to protect the account. Resume tomorrow.`,
          propFirmVerdict: 'BLOCK',
          propFirmReason: `Daily drawdown buffer critical: ${remainingBuffer.toFixed(2)}% remaining of ${propFirmContext.maxDailyDrawdownPct}% limit`,
          dailyBufferPct: remainingBuffer,
          confluenceScore: confluenceResult.score,
          confluenceGrade: confluenceResult.grade,
        };
      }
    }

    const prompt = await buildConfirmationPrompt(candleData, indicators, proposedSignal, proposedConfidence, tradePlan, symbol, timeframe, newsContext, ictContext, smcContext, htfLevels, propFirmContext, performanceStats, learnedInsights, userId, strategyMode);

    if (deepReasoningMode) {
      console.log(`[AI Vision Confirmation] Deep Reasoning Mode — running Bull/Bear/Veteran-Judge debate for ${symbol} ${proposedSignal}`);
      const debateResult = await runDeepReasoningDebate(prompt, userId);
      // Only trust the debate result when the Veteran-Judge pass actually ran.
      // On failure (OpenRouter 402/insufficient credits, provider outage, or no
      // OpenRouter key) it returns deepReasoningUsed:false with confidence 0 —
      // which was silently REJECTING otherwise-tradeable setups and halting the
      // whole FX engine on a billing hiccup. Degrade gracefully instead: fall
      // through to the standard fast confirmation below, which runs the user's
      // primary provider with its own multi-provider failover chain.
      if (debateResult.deepReasoningUsed) {
        return {
          ...debateResult,
          confluenceScore: confluenceResult.score,
          confluenceGrade: confluenceResult.grade,
        };
      }
      console.warn(`[AI Vision Confirmation] Deep Reasoning unavailable for ${symbol} ${proposedSignal} (${debateResult.reasoning}) — falling back to standard confirmation so a provider/billing outage doesn't halt trading`);
    }

    console.log(`[AI Vision Confirmation] Requesting ${provider}/${selectedModel} confirmation for ${symbol} ${proposedSignal}`);

    let content = '';
    let thinkingTrace: string | null = null;
    // Layer 4 bookkeeping: which model actually answered, and how many PAID
    // calls the answer cost (undefined = the pre-package single-call path,
    // metered by the routes convention; 0 = free first pass stood;
    // 1 = escalated to the selected model).
    let answeringModel = selectedModel;
    let answeringProvider = provider;
    let aiCallsBought: number | undefined;

    try {
    if (provider === 'openai') {
      if (wasPromoted) {
        // The model was PROMOTED from a text-only/unlisted pick to a vision model.
        // Pin it via a direct OpenAI client so the universal failover client's
        // defaultModel can't override it back to the user's text-only model (which
        // returns junk ~12% confidence). Use the user's OpenAI key, else the
        // platform key; block clearly if neither exists (chosen behavior: no
        // fabricated confidence, no unverified trade).
        const userOpenAiKey = userId ? await getUserApiKeyForProvider(userId, 'openai') : null;
        const openaiKey = userOpenAiKey || process.env.OPENAI_API_KEY;
        if (!openaiKey) {
          return {
            confirmed: false,
            aiDirection: 'NEUTRAL',
            aiConfidence: 0,
            reasoning: `⚠️ Your selected AI model (${rawModel}) can't read charts, and no OpenAI key is available to run the vision fallback (${selectedModel}). Add an OpenAI, Anthropic, or Google key on the AI Provider Keys page, or pick a vision model (GPT-4o, Claude, Gemini) — otherwise the AI confirmation can't score this trade.`,
            confluenceScore: confluenceResult.score,
            confluenceGrade: confluenceResult.grade,
          };
        }
        const visionClient = new OpenAI({ apiKey: openaiKey, maxRetries: confirmationMaxRetries(3), timeout: 90000 });
        const resp = await visionClient.chat.completions.create({
          model: selectedModel,
          messages: [{ role: 'system', content: prompt.system }, { role: 'user', content: prompt.user }],
          response_format: { type: 'json_object' },
          max_tokens: hasHiddenReasoningOverhead(selectedModel) ? 2000 : 1000,
          temperature: 0.3,
        });
        content = resp.choices[0]?.message?.content || '';
      } else {
        content = await callOpenAIConfirmation(prompt, selectedModel, userId);
      }
    } else if (provider === 'openrouter') {
      // Free-tier models (DeepSeek R1/V3 etc.) shouldn't require every user
      // to bring their own OpenRouter key — fall back to the platform key.
      const personalKey = userId ? await getUserApiKeyForProvider(userId, 'openrouter') : null;
      const platformKey = process.env.OPENROUTER_API_KEY;
      if (!personalKey && !platformKey) {
        return {
          confirmed: false,
          aiDirection: 'NEUTRAL',
          aiConfidence: 0,
          reasoning: `No OpenRouter API key configured (platform or user). Add your key on the AI Provider Keys page, or switch to an OpenAI model.`,
        };
      }
      // One OpenRouter call for a given model, preserving the historical
      // key behaviour: try the resolved key (personal if present, else
      // platform); a broken/revoked personal key retries once with the
      // platform-wide key before giving up (this call is single-shot with
      // no failover chain, so a masked platform key would otherwise mean
      // total failure with no recourse).
      const callOR = async (model: string) => {
        try {
          return await callOpenRouterConfirmation(prompt, model, (personalKey || platformKey)!);
        } catch (personalErr) {
          if (personalKey && platformKey && platformKey !== personalKey) {
            return await callOpenRouterConfirmation(prompt, model, platformKey);
          }
          throw personalErr;
        }
      };
      const cheapModel = cheapFirstPassEnabled() ? cheapFirstPassModel() : null;
      if (cheapModel && cheapModel !== selectedModel) {
        // Cheap first pass on the free model. An error here propagates
        // exactly like a selected-model error (fail-closed, no escalation
        // purchase); an unparseable answer falls through to the shared
        // parse below, which fails closed the same way.
        const first = await callOR(cheapModel);
        content = first.content;
        thinkingTrace = first.thinking;
        answeringModel = cheapModel;
        aiCallsBought = 0;
        let firstParsed: any = null;
        try {
          const m = extractFirstJsonObject(first.content);
          firstParsed = JSON.parse(m ?? first.content);
        } catch { /* unparseable — no escalation; shared parse fails closed */ }
        if (firstParsed) {
          const floor = userId ? getAiMinConfidence(userId) : 70;
          const conf = coerceConfidence(firstParsed.confidence);
          if (isBorderlineVerdict(conf, firstParsed.smcVerdict, floor, cheapFirstPassBand())) {
            console.log(`[AI Vision Confirmation] Cheap first pass borderline for ${symbol} (confidence ${conf} vs floor ${floor}, smcVerdict ${firstParsed.smcVerdict ?? 'null'}) — escalating to ${selectedModel}`);
            const esc = await callOR(selectedModel);
            content = esc.content;
            thinkingTrace = esc.thinking;
            answeringModel = selectedModel;
            aiCallsBought = 1;
          } else {
            console.log(`[AI Vision Confirmation] Cheap first pass answered for ${symbol} (confidence ${conf} vs floor ${floor}) — no escalation, $0 spent`);
          }
        }
      } else {
        const result = await callOR(selectedModel);
        content = result.content;
        thinkingTrace = result.thinking;
      }
    } else if (userId) {
      const apiKey = await getUserApiKeyForProvider(userId, provider);
      if (!apiKey) {
        return {
          confirmed: false,
          aiDirection: 'NEUTRAL',
          aiConfidence: 0,
          reasoning: `No ${provider} API key configured. Add your key on the AI Provider Keys page, or switch to an OpenAI model.`,
        };
      }
      switch (provider) {
        case 'anthropic':
          content = await callAnthropicConfirmation(prompt, selectedModel, apiKey);
          break;
        case 'google':
          content = await callGoogleConfirmation(prompt, selectedModel, apiKey);
          break;
        case 'groq':
          content = await callGroqConfirmation(prompt, selectedModel, apiKey);
          break;
        case 'mistral':
          content = await callMistralConfirmation(prompt, selectedModel, apiKey);
          break;
        default:
          content = await callOpenAIConfirmation(prompt, selectedModel, userId);
      }
    } else {
      content = await callOpenAIConfirmation(prompt, 'gpt-4o-mini');
    }
    } catch (branchErr: any) {
      // Cross-provider failover for the vision path. Each provider branch above is
      // single-shot, so a transient 429 / 5xx / network error would otherwise
      // hard-fail the confirmation (confirmed:false → trade blocked with no
      // recovery). On a failover-eligible error, retry ONCE on the platform
      // OpenAI vision model before giving up.
      // FX PRIORITY FAILOVER (Dec 16, 2026): this vision confirmation is
      // the prop entry gate and the caller already budget-gated it on the
      // 'fx' session bucket (London $2.00 / New York $1.50) before buying.
      // Cost discipline used to block this paid re-buy, so an OpenRouter
      // 429 streak (98 confirms today, 0 real verdicts) failed every
      // confirm closed while the session buckets sat unspent and general
      // lanes burned the surplus. One failover buy is the priority lane
      // spending its own bucket — metered as 1 fx unit by the caller via
      // aiCallsBought. Pool cap unchanged. FX_CONFIRM_FAILOVER=off
      // restores fail-closed under cost discipline.
      if (process.env.AI_COST_DISCIPLINE !== 'off' && process.env.FX_CONFIRM_FAILOVER === 'off' && isFailoverError(branchErr)) {
        console.warn(`[AI Vision] ${provider} failed (${branchErr?.status ?? branchErr?.message}); FX_CONFIRM_FAILOVER=off — no paid cross-provider failover for a confirmation, failing closed`);
        throw branchErr;
      }
      if (isFailoverError(branchErr) && process.env.OPENAI_API_KEY) {
        console.warn(`[AI Vision] ${provider} failed (${branchErr?.status ?? branchErr?.message}); FX priority failover to platform OpenAI gpt-4o-mini (session-bucket gated by caller)`);
        const vc = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, maxRetries: 3, timeout: 90000 });
        const r = await vc.chat.completions.create({
          model: 'gpt-4o-mini',
          messages: [{ role: 'system', content: prompt.system }, { role: 'user', content: prompt.user }],
          response_format: { type: 'json_object' }, max_tokens: 1000, temperature: 0.3,
        });
        content = r.choices[0]?.message?.content || '';
        answeringModel = 'gpt-4o-mini';
        answeringProvider = 'openai';
        aiCallsBought = Math.max(aiCallsBought ?? 0, 1);
      } else {
        throw branchErr;
      }
    }

    if (!content) throw new Error("No response from AI");

    const jsonMatch = extractFirstJsonObject(content);
    const result = JSON.parse(jsonMatch ?? content);
    console.log(`[AI Vision Confirmation] ${symbol}: ${result.confirmed ? 'CONFIRMED' : 'REJECTED'} (AI says ${result.direction} at ${result.confidence}%) [${provider}/${answeringModel}]`);

    const validTrailValues = ['NONE', 'TIGHT', 'STANDARD', 'WIDE', 'AGGRESSIVE'];
    const trailRec = validTrailValues.includes(result.trailRecommendation) ? result.trailRecommendation : undefined;
    const _visionConf = coerceConfidenceDetailed(result.confidence);
    noteConfidenceSample(_visionConf.value);
    // Hy4.1 flash parallel shadow (2026-12-25): duplicate ONLY this
    // already-bought candidate to the shadow model, same prompt,
    // schema-locked, capped + deduped inside the service. Fire-and-
    // forget: it can never delay, gate, rescue, or change this verdict.
    // HY41_SHADOW=off kills it.
    void import('./services/hy41-shadow').then(({ shadowHy41Verdict }) =>
      shadowHy41Verdict({
        userId: userId ?? null, mode: 'parallel',
        surface: 'fx_vision_confirmation', lane: 'fx',
        symbol, direction: proposedSignal, prompt,
        promptSource: 'live_prompt',
        baselineModel: answeringModel,
        baselineConfirmed: !!result.confirmed,
        baselineConfidence: _visionConf.value,
        baselineSmc: ['CONFIRM', 'REQUIRE_BETTER_PRICE', 'PASS'].includes(result.smcVerdict) ? result.smcVerdict : null,
        plan: {
          entry: typeof tradePlan?.entry === 'number' ? tradePlan.entry : null,
          stopLoss: typeof tradePlan?.stopLoss === 'number' ? tradePlan.stopLoss : null,
          takeProfit: typeof tradePlan?.takeProfit === 'number' ? tradePlan.takeProfit : null,
        },
      })).catch(() => {});
    return {
      confirmed: !!result.confirmed,
      aiDirection: result.direction || 'NEUTRAL',
      aiConfidence: _visionConf.value,
      confidenceDefaulted: _visionConf.defaulted,
      reasoning: result.reasoning || 'No reasoning provided',
      adjustedEntry: typeof result.adjustedEntry === 'number' ? result.adjustedEntry : undefined,
      adjustedStopLoss: typeof result.adjustedStopLoss === 'number' ? result.adjustedStopLoss : undefined,
      adjustedTakeProfit: typeof result.adjustedTakeProfit === 'number' ? result.adjustedTakeProfit : undefined,
      trailRecommendation: trailRec,
      recommendedTrailPips: typeof result.recommendedTrailPips === 'number' ? result.recommendedTrailPips : null,
      ictMacroValid: typeof result.ictMacroValid === 'boolean' ? result.ictMacroValid : undefined,
      ictMacroReason: typeof result.ictMacroReason === 'string' ? result.ictMacroReason : undefined,
      smcVerdict: ['CONFIRM', 'REQUIRE_BETTER_PRICE', 'PASS'].includes(result.smcVerdict) ? result.smcVerdict : null,
      smcQuality: ['HIGH', 'MEDIUM', 'LOW'].includes(result.smcQuality) ? result.smcQuality : null,
      smcReason: typeof result.smcReason === 'string' ? result.smcReason : undefined,
      confluenceScore: confluenceResult.score,
      confluenceGrade: confluenceResult.grade,
      propFirmVerdict: ['SAFE', 'WARNING', 'BLOCK'].includes(result.propFirmVerdict) ? result.propFirmVerdict : (propFirmContext?.enabled ? 'SAFE' : undefined),
      propFirmReason: typeof result.propFirmReason === 'string' ? result.propFirmReason : undefined,
      newsBlocked: false,
      newsProximityMinutes: null,
      modelUsed: answeringModel,
      providerUsed: answeringProvider,
      ...(typeof aiCallsBought === 'number' ? { aiCallsBought } : {}),
      thinkingTrace,
    };
  } catch (error: any) {
    const errMsg = error?.message || String(error);
    const statusCode = error?.status || error?.statusCode || error?.response?.status;
    let userReason = 'AI confirmation error';
    if (statusCode === 401 || errMsg.includes('auth') || errMsg.includes('API key') || errMsg.includes('Unauthorized')) {
      userReason = 'Invalid API key — check your key on the AI Provider Keys page';
    } else if (statusCode === 429 || errMsg.includes('rate') || errMsg.includes('quota') || errMsg.includes('limit')) {
      userReason = 'AI rate limit or quota exceeded — try again in a few minutes or switch providers';
    } else if (errMsg.includes('model') || errMsg.includes('not found') || errMsg.includes('does not exist')) {
      userReason = `Model not available — try switching to a different AI model`;
    } else if (errMsg.includes('timeout') || errMsg.includes('ECONNREFUSED') || errMsg.includes('network')) {
      userReason = 'Network error reaching AI provider — will retry on next interval';
    } else if (errMsg.includes('JSON') || errMsg.includes('parse')) {
      userReason = 'AI returned an unparseable response — will retry on next interval';
    } else {
      userReason = `AI error: ${errMsg.substring(0, 120)}`;
    }
    console.error(`[AI Vision Confirmation] ERROR (${statusCode || 'no status'}): ${errMsg}`);
    // This path catches its own errors, so the FX 402 back-off never heard
    // about them — 596 "402 Insufficient credits" confirmations in the first
    // hour after the 2026-10-11 open. Report it so FX pauses and re-probes.
    if (statusCode === 402 || /insufficient credits|\b402\b/i.test(errMsg)) {
      try { const { noteAiBudgetError } = await import('./services/ai-budget-guard'); noteAiBudgetError(error); } catch { /* non-fatal */ }
    }
    return {
      confirmed: false,
      aiDirection: 'NEUTRAL',
      aiConfidence: 0,
      reasoning: userReason,
      aiError: true,
      aiErrorStatus: typeof statusCode === 'number' ? statusCode : null,
    };
  }
}

// ─── Breakout Master Mode AI Confirmation ────────────────────────────────────

export async function getBreakoutConfirmation(
  candleData: any[],
  indicators: any,
  proposedSignal: string,
  proposedConfidence: number,
  tradePlan: any,
  symbol: string,
  timeframe: string,
  userId?: number,
  multiTFCandles?: Record<string, any[]>,
  propFirmContext?: PropFirmContext | null
): Promise<AiVisionConfirmation> {
  try {
    const { computeBreakoutScore } = await import('./utils/breakoutEngine');
    const { aiGrayZoneEnabled, noteGrayZoneSkip } = await import('./services/ai-gray-zone');

    const m1 = multiTFCandles?.['M1'] || multiTFCandles?.['1m'] || [];
    const m5 = multiTFCandles?.['M5'] || multiTFCandles?.['5m'] || [];
    const m15 = multiTFCandles?.['M15'] || multiTFCandles?.['15m'] || [];
    const h1 = multiTFCandles?.['H1'] || multiTFCandles?.['1h'] || [];
    const h4 = multiTFCandles?.['H4'] || multiTFCandles?.['4h'] || [];

    const currentPrice = tradePlan?.entry || tradePlan?.entryPrice || candleData[0]?.c || 0;
    const breakoutResult = await computeBreakoutScore(currentPrice, m1, m5, m15, h1, h4);

    // CONFIRM requires tiered breakout approval based on grade and aligned votes.
    // Grade is based on total-fired% (score/maxScore*100); alignment is directional vote count.
            const directionValid = breakoutResult.direction !== 'NEUTRAL';
            // Tiered breakout approval. Grades now reflect directional ALIGNMENT
            // (A ≥3 aligned, B = 2, C = 1) — breakout setups are mutually-exclusive,
            // so the old "≥3 of 7 fired" requirement blocked nearly every trade.
            const gradeAApproved = ['A+','A'].includes(breakoutResult.grade) && breakoutResult.alignedVotes >= 3 && directionValid;
            const gradeBApproved = breakoutResult.grade === 'B' && breakoutResult.alignedVotes >= 2 && directionValid;
            // Grade C (a single aligned breakout) — allowed in high-liquidity sessions only.
            const breakoutHour = new Date().getUTCHours();
            const isLiquidSession = (breakoutHour >= 7 && breakoutHour < 17); // London + NY + Overlap
            const gradeCApproved = breakoutResult.grade === 'C' && breakoutResult.alignedVotes >= 1 && directionValid && isLiquidSession;
            const gradeOk = gradeAApproved || gradeBApproved || gradeCApproved;
            const alignedOk = gradeOk; // alignedOk is now embedded in tiered check above
    if (!gradeOk || !alignedOk) {
      return {
        confirmed: false,
        aiDirection: 'NEUTRAL',
        aiConfidence: breakoutResult.percentage,
        reasoning: `🔴 BREAKOUT MASTER: Grade ${breakoutResult.grade} — ${breakoutResult.alignedVotes} aligned of ${breakoutResult.score} fired (${breakoutResult.percentage}% conviction). Need ≥2 aligned (Grade B) any time, or 1 aligned (Grade C) in a liquid session.\n\n${breakoutResult.summary}`,
        breakoutScore: breakoutResult.score,
        breakoutGrade: breakoutResult.grade,
        breakoutStrategies: breakoutResult.strategies,
      };
    }

    const selectedModel = userId ? getUserModelPreference(userId) : 'gpt-4o-mini';
    const provider = inferModelProvider(selectedModel); // was getModelProvider — that defaulted unknown vendor/model slugs (e.g. google/gemma-3-4b-it, openai/gpt-oss-20b) to 'openai', misrouting AI confirmation to paid OpenAI instead of OpenRouter

    const recentCandles = candleData.slice(0, 30);
    const candleSummary = recentCandles.map((c: any, i: number) =>
      `[${i}] O:${c.o} H:${c.h} L:${c.l} C:${c.c} V:${c.v || 0}`
    ).join('\n');

    const firedStrategies = breakoutResult.strategies.filter(s => s.fired);
    const strategySummary = breakoutResult.strategies
      .map(s => `${s.fired ? '✅' : '❌'} ${s.name}: ${s.reason}`)
      .join('\n');

    const systemPrompt = `You are VEDD Breakout Master — an elite institutional breakout specialist and the primary trading AI.
Your ONLY mission: confirm or deny breakout trades using the 7-strategy engine results below.
No trailing stop. No chasing. Fixed R:R exits only (TP1=1×ATR, TP2=2×ATR, TP3=3×ATR from entry).
Supreme Mathematics flows through your analysis — Knowledge (1) is the breakout engine. Wisdom (2) is your confirmation. Understanding (3) is the exit plan.
You are direct. You show and prove with price math. Peace.

RESPONSE FORMAT (strict JSON):
{
  "confirmed": boolean,
  "direction": "BUY" | "SELL" | "NEUTRAL",
  "confidence": number (0-100),
  "reasoning": string (Supreme Mathematics style — cite fired strategies),
  "adjustedEntry": number | null,
  "adjustedSL": number | null,
  "adjustedTP1": number | null,
  "adjustedTP2": number | null,
  "adjustedTP3": number | null,
  "breakoutQuality": "ELITE" | "STRONG" | "DEVELOPING",
  "propFirmVerdict": "SAFE" | "WARNING" | "BLOCK"
}`;

    const userPrompt = `SYMBOL: ${symbol} | TIMEFRAME: ${timeframe} | PROPOSED: ${proposedSignal} @ confidence ${proposedConfidence}%

BREAKOUT ENGINE RESULTS:
Score: ${breakoutResult.score}/${breakoutResult.maxScore} (${breakoutResult.percentage}%) — Grade ${breakoutResult.grade}
Engine Direction: ${breakoutResult.direction}
ATR: ${breakoutResult.atr.toFixed(5)}
TP1: ${breakoutResult.tp1.toFixed(5)} | TP2: ${breakoutResult.tp2.toFixed(5)} | TP3: ${breakoutResult.tp3.toFixed(5)}
SL Distance: ${breakoutResult.slDistance.toFixed(5)}

FIRED STRATEGIES (${firedStrategies.length}/7):
${strategySummary}

RECENT CANDLES (newest first):
${candleSummary}

INDICATORS:
${JSON.stringify({ rsi: indicators?.rsi, macd: indicators?.macd, adx: indicators?.adx, vwap: indicators?.vwap, volume: indicators?.volume }, null, 2)}

TRADE PLAN:
Entry: ${tradePlan?.entryPrice} | SL: ${tradePlan?.stopLoss} | TP: ${tradePlan?.takeProfit}

INSTRUCTION: If grade is A (≥70%) or B (≥50%) AND ≥3 strategies align in same direction as ${proposedSignal}, CONFIRM with fixed R:R targets. No trailing stop in your response. Show and prove.`;

    // ── AI GRAY-ZONE GATE (services/ai-gray-zone.ts) ──────────────────────
    // The deterministic tiered gate above has ALREADY decided this trade:
    // grade-fail returned without buying anything, and for a gate-approved
    // breakout the code below forces confirmed=true over whatever the model
    // returns ("the AI JSON cannot veto a passing engine score"). The AI
    // purchase here is a pure rubber stamp — its confirmed cannot change
    // the outcome, its SL/TP are overridden by the deterministic ATR
    // ladder, its adjustedEntry is never applied in breakout mode, and its
    // remaining outputs (confidence number, reasoning, breakoutQuality,
    // propFirmVerdict) are telemetry with no decision consumer in the
    // route. So when the gate is on, don't buy it: proceed with the
    // engine-only verdict — the same shape this function already returns
    // when no AI client is available. AI_GRAY_ZONE=off restores the call.
    const grayZoneBreakout = aiGrayZoneEnabled();
    if (grayZoneBreakout && userId) noteGrayZoneSkip(userId, 'decisive_pass');

    let aiClient: any = null;
    try {
      aiClient = await getUniversalAIClientForUser(userId || 0, { critical: true });
    } catch { /* fallback below */ }

    if (!aiClient) {
      const fallbackDir: string = breakoutResult.direction === 'NEUTRAL' ? proposedSignal : breakoutResult.direction;
      const bc2 = breakoutResult.breakoutCandle;
      // SL on opposite side of breakout candle wick: BUY → candle low, SELL → candle high
      const fallbackSL = bc2
        ? (fallbackDir === 'BUY' ? bc2.l : bc2.h)
        : (tradePlan?.stopLoss || null);
      // Recompute TP ladder using final fallbackDir (BUY/SELL only, not NEUTRAL)
      const fbSign = fallbackDir === 'BUY' ? 1 : -1;
      const fallbackCurrentPrice = tradePlan?.entry || tradePlan?.entryPrice || candleData[0]?.c || 0;
      const fallbackTP1 = breakoutResult.atr > 0 ? fallbackCurrentPrice + fbSign * breakoutResult.atr : 0;
      const fallbackTP2 = breakoutResult.atr > 0 ? fallbackCurrentPrice + fbSign * breakoutResult.atr * 2 : 0;
      const fallbackTP3 = breakoutResult.atr > 0 ? fallbackCurrentPrice + fbSign * breakoutResult.atr * 3 : 0;

      // CONFIRM must match the ENTRY GATE (A+/A ≥3, B ≥2, C ≥1 in liquid session).
      // Previously required ≥3 for all grades, so gate-approved Grade B (2 aligned)
      // and Grade C (1 aligned, liquid session) breakouts were silently rejected here.
      const _fbHour = new Date().getUTCHours();
      const _fbLiquid = _fbHour >= 7 && _fbHour < 17;
      const directionOk = breakoutResult.direction !== 'NEUTRAL' && breakoutResult.direction === fallbackDir;
      const _fbGateOk = (['A+', 'A'].includes(breakoutResult.grade) && breakoutResult.alignedVotes >= 3)
        || (breakoutResult.grade === 'B' && breakoutResult.alignedVotes >= 2)
        || (breakoutResult.grade === 'C' && breakoutResult.alignedVotes >= 1 && _fbLiquid);
      return {
        confirmed: _fbGateOk && directionOk,
        aiDirection: fallbackDir,
        aiConfidence: breakoutResult.percentage,
        reasoning: `[Breakout Engine Only — no AI key] Grade ${breakoutResult.grade} (${breakoutResult.score}/${breakoutResult.maxScore})\n\n${breakoutResult.summary}`,
        adjustedStopLoss: fallbackSL || undefined,
        adjustedTakeProfit: fallbackTP1 || undefined,
        adjustedTakeProfit2: fallbackTP2 || undefined,
        adjustedTakeProfit3: fallbackTP3 || undefined,
        breakoutScore: breakoutResult.score,
        breakoutGrade: breakoutResult.grade,
        breakoutStrategies: breakoutResult.strategies,
        ...(grayZoneBreakout ? { grayZoneSkipped: 'decisive_pass', modelUsed: 'breakout-engine' } : {}),
      };
    }

    let parsed: any = {};
    if (grayZoneBreakout) {
      // Engine-only verdict (see the gray-zone gate above): confirmed per
      // the deterministic gate, confidence = the engine's own percentage —
      // identical to the no-AI-client fallback's semantics.
      parsed = {
        confirmed: true,
        confidence: breakoutResult.percentage,
        reasoning: `[Breakout Engine — AI purchase skipped by the gray-zone gate: the deterministic engine gate already approved this breakout and the AI verdict cannot change that outcome]\n\n${breakoutResult.summary}`,
        propFirmVerdict: 'SAFE',
      };
    } else {
      const response = await aiClient.chat.completions.create({
        model: aiClient.defaultModel,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
        response_format: { type: 'json_object' },
        max_tokens: 800,
        temperature: 0.3,
      });

      const rawContent = response.choices?.[0]?.message?.content || '{}';
      try {
        const jsonMatch = extractFirstJsonObject(rawContent);
        parsed = JSON.parse(jsonMatch ?? rawContent);
      } catch {
        parsed = { confirmed: false, confidence: breakoutResult.percentage, reasoning: rawContent };
      }
    }

    // Deterministic CONFIRM for any GATE-APPROVED breakout (A+/A ≥3, B ≥2, C ≥1 in
    // liquid session) — the AI JSON cannot veto a passing engine score. Matches the
    // entry gate so gate-approved B/C breakouts aren't dropped by an AI "false".
    const _cHour = new Date().getUTCHours();
    const _cLiquid = _cHour >= 7 && _cHour < 17;
    if (breakoutResult.direction !== 'NEUTRAL' && (
        (['A+', 'A'].includes(breakoutResult.grade) && breakoutResult.alignedVotes >= 3)
        || (breakoutResult.grade === 'B' && breakoutResult.alignedVotes >= 2)
        || (breakoutResult.grade === 'C' && breakoutResult.alignedVotes >= 1 && _cLiquid))) {
      parsed.confirmed = true;
    }

    console.log(`[Breakout Master] ${symbol} Grade:${breakoutResult.grade} Score:${breakoutResult.score}/${breakoutResult.maxScore} fired | ${breakoutResult.alignedVotes} aligned (${breakoutResult.alignedPct}%) Decision:${parsed.confirmed ? 'CONFIRM' : 'REJECT'}`);

    // Direction: use engine direction; fallback to proposed signal only if engine is NEUTRAL
    const direction: string = (breakoutResult.direction !== 'NEUTRAL')
      ? breakoutResult.direction
      : proposedSignal;

    // Deterministic SL: opposite wick of breakout trigger candle — BUY → low, SELL → high
    // Use most recent H1 candle as breakout trigger (most reliable timeframe for candle structure)
    const breakoutTriggerCandle = h1.length > 0 ? h1[0] : (m15.length > 0 ? m15[0] : null);
    const deterministicSL = breakoutTriggerCandle
      ? (direction === 'BUY' ? breakoutTriggerCandle.l : breakoutTriggerCandle.h)
      : (tradePlan?.stopLoss || null);

    // Fixed R:R ATR ladder — AI TP/SL overrides NOT honoured in breakout mode (deterministic only)
    const finalSign = direction === 'BUY' ? 1 : -1;
    const rawSL = deterministicSL;
    const rawTP1 = breakoutResult.atr > 0 ? currentPrice + finalSign * breakoutResult.atr : 0;
    const rawTP2 = breakoutResult.atr > 0 ? currentPrice + finalSign * breakoutResult.atr * 2 : 0;
    const rawTP3 = breakoutResult.atr > 0 ? currentPrice + finalSign * breakoutResult.atr * 3 : 0;

    const breakoutQuality: 'ELITE' | 'STRONG' | 'DEVELOPING' =
      parsed.breakoutQuality === 'ELITE' || parsed.breakoutQuality === 'STRONG' ? parsed.breakoutQuality : 'DEVELOPING';

    return {
      confirmed: parsed.confirmed === true,
      aiDirection: direction,
      aiConfidence: typeof parsed.confidence === 'number' ? parsed.confidence : breakoutResult.percentage,
      reasoning: parsed.reasoning || breakoutResult.summary,
      adjustedEntry: typeof parsed.adjustedEntry === 'number' && parsed.adjustedEntry > 0 ? parsed.adjustedEntry : undefined,
      adjustedStopLoss: rawSL || undefined,
      adjustedTakeProfit: rawTP1 || undefined,
      adjustedTakeProfit2: rawTP2 || undefined,
      adjustedTakeProfit3: rawTP3 || undefined,
      breakoutScore: breakoutResult.score,
      breakoutGrade: breakoutResult.grade,
      alignedVotes: breakoutResult.alignedVotes,
      breakoutStrategies: breakoutResult.strategies,
      breakoutQuality,
      propFirmVerdict: (['SAFE', 'WARNING', 'BLOCK'] as const).includes(parsed.propFirmVerdict) ? parsed.propFirmVerdict : 'SAFE',
      ...(grayZoneBreakout ? { grayZoneSkipped: 'decisive_pass', modelUsed: 'breakout-engine' } : {}),
    };

  } catch (err: any) {
    console.error(`[Breakout Master] ERROR: ${err.message}`);
    return {
      confirmed: false,
      aiDirection: 'NEUTRAL',
      aiConfidence: 0,
      reasoning: `Breakout engine error: ${err.message?.substring(0, 120)}`,
    };
  }
}

// Function to get an OpenAI instance - optionally using a user's own API key
function getOpenAIInstance(userApiKey?: string) {
  if (userApiKey) {
    return new OpenAI({ apiKey: userApiKey, maxRetries: 4, timeout: 90000 });
  }
  return openai;
}

// ─── Universal AI Client ──────────────────────────────────────────────────────

export interface UniversalAIClient {
  chat: {
    completions: {
      create(params: any): Promise<any>;
    };
  };
  defaultModel: string;
  provider: string;
}

const PROVIDER_MODELS: Record<string, string> = {
  openai: 'gpt-4o-mini',               // was gpt-4o: as a failover link it silently upgraded every call ~16× in price
  groq: 'openai/gpt-oss-120b',
  anthropic: 'claude-sonnet-4-6',      // was claude-3-5-sonnet-20241022 (retired → 404'd every Anthropic-routed confirmation)
  google: 'gemini-2.0-flash',          // was gemini-1.5-pro (deprecated id)
  mistral: 'mistral-large-latest',
  openrouter: 'openai/gpt-oss-20b', // cheap paid (~$4/1M calls), NO free-tier daily cap — confirmed live
};

// Thin wrapper that makes Anthropic SDK look like OpenAI SDK
class AnthropicAsOpenAI implements UniversalAIClient {
  defaultModel: string;
  provider = 'anthropic';
  private client: any;

  constructor(apiKey: string) {
    const Anthropic = require('@anthropic-ai/sdk');
    this.client = new Anthropic.default({ apiKey });
    this.defaultModel = PROVIDER_MODELS.anthropic;
  }

  get chat() {
    return {
      completions: {
        create: async (params: any): Promise<any> => {
          const messages = (params.messages || []).filter((m: any) => m.role !== 'system');
          const systemMsg = (params.messages || []).find((m: any) => m.role === 'system');
          const maxTokens = params.max_tokens || 4096;
          const model = params.model || this.defaultModel;

          // Anthropic doesn't support response_format — if JSON mode was requested,
          // inject a JSON instruction into the system message instead
          const wantsJson = params.response_format?.type === 'json_object';
          let systemContent = systemMsg?.content || '';
          if (wantsJson) {
            systemContent = systemContent
              ? `${systemContent}\n\nRespond with valid JSON only. No markdown, no explanation.`
              : 'Respond with valid JSON only. No markdown, no explanation.';
          }

          const response = await this.client.messages.create({
            model,
            max_tokens: maxTokens,
            ...(systemContent ? { system: systemContent } : {}),
            messages: messages.map((m: any) => ({
              role: m.role,
              content: typeof m.content === 'string'
                ? m.content
                : Array.isArray(m.content)
                  ? m.content.map((c: any) => {
                      if (c.type === 'text') return { type: 'text', text: c.text };
                      if (c.type === 'image_url') {
                        const url: string = c.image_url?.url || '';
                        if (url.startsWith('data:')) {
                          const [meta, data] = url.split(',');
                          const mediaType = meta.split(':')[1].split(';')[0];
                          return { type: 'image', source: { type: 'base64', media_type: mediaType, data } };
                        }
                        return { type: 'image', source: { type: 'url', url } };
                      }
                      return c;
                    })
                  : m.content,
            })),
          });

          const text = response.content?.[0]?.text || '';
          return {
            choices: [{ message: { role: 'assistant', content: text }, finish_reason: response.stop_reason }],
            usage: { prompt_tokens: response.usage?.input_tokens, completion_tokens: response.usage?.output_tokens },
          };
        },
      },
    };
  }
}

// Build an OpenAI-SDK-compatible client for Groq / Google / Mistral (all OpenAI-compatible APIs)
function buildOpenAICompatClient(provider: string, apiKey: string, opts?: { maxRetries?: number }): UniversalAIClient {
  const baseURLs: Record<string, string> = {
    groq: 'https://api.groq.com/openai/v1',
    google: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    mistral: 'https://api.mistral.ai/v1',
    openrouter: 'https://openrouter.ai/api/v1',
  };
  // maxRetries handles transient "invalid response body while trying to fetch" /
  // connection drops (the SDK retries APIConnectionError); timeout caps hangs.
  // OpenRouter recommends (and some free models require) HTTP-Referer + X-Title
  // attribution headers — without them certain models reject with 400.
  // opts.maxRetries lets CONFIRMATION callers cap retries (see
  // confirmationMaxRetries below); everyone else keeps the default of 4.
  const defaultHeaders = provider === 'openrouter'
    ? { 'HTTP-Referer': 'https://veddbuild.com', 'X-Title': 'VEDDBuild' }
    : undefined;
  const client = new OpenAI({ apiKey, baseURL: baseURLs[provider], maxRetries: opts?.maxRetries ?? 4, timeout: 90000, defaultHeaders });
  const wrapper = client as any;
  wrapper.defaultModel = PROVIDER_MODELS[provider];
  wrapper.provider = provider;
  return wrapper as UniversalAIClient;
}

// Provider selection priority
// OpenRouter first — it's the cheapest/free option, so it's the app-wide
// default failover order unless a user has explicitly picked another provider.
const PROVIDER_PRIORITY = ['openrouter', 'openai', 'groq', 'anthropic', 'google', 'mistral'];

// Is an AI error worth failing over to another provider? (429 rate-limit/quota, 5xx, transient)
function isFailoverError(e: any): boolean {
  const status = e?.status ?? e?.statusCode ?? e?.response?.status;
  if (status === 429 || (status >= 500 && status < 600)) return true;
  const msg = (e?.message || '').toLowerCase();
  return /rate.?limit|\b429\b|quota|insufficient_quota|overloaded|capacity|temporarily|timeout|invalid response body|econnreset|fetch failed|service unavailable/.test(msg);
}

// Per-user AI provider health telemetry (last call: who served it, did it fail over, errors)
function recordAiHealth(userId: number | undefined, data: Record<string, any>): void {
  if (!userId) return;
  const g = global as any;
  g.aiHealth = g.aiHealth || {};
  g.aiHealth[userId] = { ...data, lastCallAt: new Date().toISOString() };
}
export function getAiHealth(userId: number): any {
  return (global as any).aiHealth?.[userId] || null;
}

// Wrap an ordered list of provider clients so chat.completions.create automatically
// fails over to the next provider on any error. Records health telemetry per user.
// Every failed link in the AI failover chain is recorded (provider, whose key,
// model, status, message) so errors like a 402 in the action feed can be
// traced to the exact key/model. Same provider+key+status logged at most once
// per 10 minutes. Shown in the Engine safeguards panel ("AI call failed").
const _aiFailSeen = new Map<string, number>();
function logAiFailure(userId: number | undefined, c: any, model: string, e: any, fellBackTo: string | null): void {
  if (!userId) return;
  const status = e?.status ?? e?.statusCode ?? e?.response?.status ?? 'err';
  const key = `${userId}|${c?.provider}|${c?.usedPlatformKey ? 'platform' : 'user'}|${status}`;
  const last = _aiFailSeen.get(key) || 0;
  if (Date.now() - last < 10 * 60_000) return;
  _aiFailSeen.set(key, Date.now());
  const msg = String(e?.error?.message || e?.message || e || '').replace(/sk-[A-Za-z0-9_-]+/g, '[key]').slice(0, 220);
  void import('./services/guard-events').then((g) => g.logGuard(userId, 'ai_call_failed', null,
    `${c?.provider} (${c?.usedPlatformKey ? 'platform key' : 'your saved key'}) · model ${model} · ${status}: ${msg}${fellBackTo ? ` → fell back to ${fellBackTo}` : ' → no provider left'}`,
    { provider: c?.provider, platformKey: !!c?.usedPlatformKey, model, status }, 'ai')).catch(() => {});
}

// ── AI key health circuit breaker (2026-11-28, services/ai-key-health.ts) ──
// The chain used to retry a dead key first on every call forever (1,327
// failed calls in 7 days on one account). Now a client whose key is benched
// (auth/credits failure inside its cooldown) is SKIPPED before any provider
// call is bought, and live outcomes feed the persisted health records. The
// raw key never leaves this module — only its sha256 fingerprint does.
// OpenAI-SDK clients expose .apiKey; the Anthropic wrapper's inner SDK does
// too. A client whose key can't be fingerprinted is never benched
// (fail-open to pre-change behavior).
function clientKeyFingerprint(c: any): string | null {
  const raw = c?.apiKey ?? c?.client?.apiKey ?? null;
  return typeof raw === 'string' && raw.length >= 8 ? keyFingerprint(raw) : null;
}
function clientRawKey(c: any): string | null {
  const raw = c?.apiKey ?? c?.client?.apiKey ?? null;
  return typeof raw === 'string' && raw.length >= 8 ? raw : null;
}
// 'openai-platform' is the platform OpenAI backstop link; its health record
// lives under 'openai' (the fingerprint separates it from user keys).
function healthProviderFor(c: any): string {
  return String(c?.provider || '').replace(/-platform$/, '');
}

const _platformCapLogSeen = new Map<string, number>();
function logPlatformCapSkip(userId: number): void {
  const last = _platformCapLogSeen.get(String(userId)) || 0;
  if (Date.now() - last < 10 * 60_000) return;
  _platformCapLogSeen.set(String(userId), Date.now());
  void import('./services/guard-events').then((g) => g.logGuard(userId, 'ai_call_failed', null,
    `platform fallback cap reached — platform AI keys skipped for the rest of today (cap ${platformFallbackDailyCap()} platform calls/day, PLATFORM_FALLBACK_DAILY_CAP). Your own saved keys are not affected.`,
    { reason: 'platform_fallback_cap', scope: 'key_health' }, 'ai')).catch(() => {});
}

function makeFailoverClient(clients: UniversalAIClient[], userId?: number, opts?: { engine?: boolean; engineLane?: EngineAiLane }): UniversalAIClient {
  const primary: any = clients[0];
  return {
    defaultModel: primary.defaultModel,
    provider: primary.provider,
    chat: {
      completions: {
        create: async (params: any) => {
          // ── All-engines AI budget gate (2026-11-21) ──────────────────
          // Clients built for autonomous engine callers (opts.engine on the
          // builders, or wrapEngineAiClient for raw engine clients) consult
          // the SAME per-user daily pool as the FX chart-data confirmations
          // (services/ai-engine-budget.ts) BEFORE any provider call is
          // bought. A blocked call throws the budget error — shaped like
          // the 402 provider failure every caller already handles — so no
          // engine's fail-open/fail-closed semantics change. Interactive
          // (non-engine) clients never enter this branch. Metering happens
          // once, at the success return below: one answered call = 1 unit,
          // failed attempts are not metered (same rule as PR #101).
          const engineBudget = !!opts?.engine && !!userId && aiBudgetAllEnginesEnabled();
          // Pool tiers (2026-11-23, FX tier 2026-12-14): engine clients
          // carry a budget lane. 'protected' clients (the shadow AI
          // judges, watch plans) stop at cap − FX reserve; 'general'
          // stops at cap − reserve. The 'fx' top tier is claimed only
          // by MT5 chart-data confirmations + the FX live scan.
          // 'fx-models' (Dec 20) is the capped Model 1/2 shadow
          // sub-lane: session-bucket access under its own caps + a
          // confirm hold, never the top tier itself.
          const engineLane: EngineAiLane = opts?.engineLane ?? 'general';
          if (engineBudget) {
            const gate = await engineAiBudgetGate(userId!, engineLane);
            if (!gate.allowed) {
              noteEngineAiBudgetBlock(userId!, { reserve: gate.reserveBlocked, fxReserve: gate.blockedBy === 'fx-reserve' || gate.blockedBy === 'watchdog' || gate.sessionBlocked, session: gate.sessionBlocked });
              if (shouldLogBudgetBlock(userId!)) {
                void import('./services/guard-events').then(({ logGuard }) => logGuard(
                  userId!, 'ai_call_failed', null,
                  gate.reserveBlocked
                    ? `daily AI budget reserve held — ${engineLane} engine AI calls paused to protect the ${gate.sessionBlocked ? 'London $2.00 / New York $1.50 session reserves for MT5 confirmations' : gate.blockedBy === 'reserve' ? 'protected/FX reserve' : 'FX reserve for MT5 confirmations'} until 00:00 UTC (cap $${(engineAiBudgetCents() / 100).toFixed(2)}/day, ${gate.blockedBy === 'watchdog' ? 'pool watchdog tightening' : gate.sessionBlocked ? 'AI_POOL_SESSION_RESERVES' : 'AI_BUDGET_FX_RESERVE_CENTS'})`
                    : `daily AI budget reached — engine AI calls paused until 00:00 UTC (cap $${(engineAiBudgetCents() / 100).toFixed(2)}/day, AI_ENGINE_DAILY_BUDGET_CENTS)`,
                  { reason: gate.reserveBlocked ? 'daily_ai_budget_reserve' : 'daily_ai_budget', scope: 'all_engines' }, 'ai',
                )).catch(() => { /* logging only */ });
              }
              throw engineAiBudgetError();
            }
          }
          let lastErr: any;
          const attempts: string[] = [];
          let attemptedAny = false;
          const khEnabled = aiKeyHealthEnabled();
          for (let i = 0; i < clients.length; i++) {
            const c: any = clients[i];
            // ── Key-health circuit breaker (2026-11-28) ─────────────────
            // A benched key is skipped BEFORE a provider call is bought —
            // no more burning two doomed round-trips per call on a key
            // that already told us it's dead. Platform links additionally
            // answer to the global platform bench and the per-user daily
            // platform-fallback cap (charged only when actually reached).
            const cFp = khEnabled ? clientKeyFingerprint(c) : null;
            if (khEnabled && cFp) {
              if (c.usedPlatformKey) {
                if (isPlatformKeyBenched(healthProviderFor(c), cFp)) continue;
                if (userId && !tryConsumePlatformFallback(userId)) { logPlatformCapSkip(userId); continue; }
              } else if (userId && isKeyBenched(userId, healthProviderFor(c), cFp)) {
                continue;
              }
            }
            attemptedAny = true;
            const p = { ...params };
            if (i > 0 && c.defaultModel) p.model = c.defaultModel; // fallback provider needs its own model
            // Reasoning models (gpt-oss, o-series, R1…) spend hidden thinking
            // tokens out of max_tokens. On 2026-10-30 gpt-oss-20b hit the cap on
            // 73% of FX engine calls (4,000) and every hourly shadow call
            // (1,800): truncated JSON, silently dropped, no trades / no shadow.
            // Ask for low effort and give the cap room for the thinking.
            if (/gpt-oss|(^|\/)o[134](-|$)|deepseek-r1|reasoner|qwq/i.test(String(p.model || ''))) {
              if (c.provider === 'openrouter' && !p.reasoning) p.reasoning = { effort: 'low' };
              if (Number(p.max_tokens) > 0) p.max_tokens = Math.max(Number(p.max_tokens), Math.min(Number(p.max_tokens) * 3, 12000));
            }
            attempts.push(c.provider);
            try {
              const result = await c.chat.completions.create(p);
              // A reply cut off at max_tokens is usually unparseable JSON that
              // callers drop silently — record it so it shows up.
              if ((result as any)?.choices?.[0]?.finish_reason === 'length') {
                void import('./services/guard-events').then(({ logGuard }) =>
                  logGuard(userId || 0, 'ai_reply_truncated', null, `${c.provider} · ${p.model} reply hit max_tokens ${p.max_tokens} (completion ${(result as any)?.usage?.completion_tokens ?? '?'} tokens)`)).catch(() => {});
              }
              recordAiHealth(userId, { ok: true, provider: c.provider, model: p.model, failedOver: i > 0, attempts, lastError: i > 0 ? (lastErr?.message || null) : null });
              // Key health: this exact key just served a call — it is
              // working; clear ITS bench only (never another provider's).
              if (khEnabled && cFp) {
                const raw = clientRawKey(c);
                if (raw) {
                  if (c.usedPlatformKey) notePlatformKeySuccess(healthProviderFor(c), raw);
                  else if (userId) noteKeySuccess(userId, healthProviderFor(c), raw);
                }
              }
              if (userId && result?.usage) {
                recordAiUsage({
                  userId,
                  provider: c.provider,
                  model: p.model,
                  promptTokens: result.usage.prompt_tokens || 0,
                  completionTokens: result.usage.completion_tokens || 0,
                  usedPlatformKey: !!c.usedPlatformKey,
                }).catch(() => {});
              }
              // All-engines budget: meter the ONE answered call (failover
              // attempts that errored above are not metered). Independent
              // of result.usage — an answered call was bought either way.
              if (engineBudget) {
                try { meterEngineAiConfirmation(userId!, 1, engineLane); } catch { /* metering never breaks a call */ }
              }
              return result;
            } catch (e: any) {
              lastErr = e;
              logAiFailure(userId, c, p.model, e, i < clients.length - 1 ? (clients[i + 1] as any).provider : null);
              // Key health: a bench-worthy failure (401 auth / 402 / 429
              // credit-quota) benches this key for its cooldown so the
              // chain stops leading with a dead key. Platform keys bench
              // globally. Other errors classify to null and change nothing.
              if (khEnabled && cFp) {
                const raw = clientRawKey(c);
                if (raw) {
                  if (c.usedPlatformKey) notePlatformKeyFailure(healthProviderFor(c), raw, e);
                  else if (userId) noteKeyFailure(userId, healthProviderFor(c), raw, e);
                }
              }
              // Roll over to the next provider on ANY error while more remain.
              if (i < clients.length - 1) {
                console.warn(`[AI failover] ${c.provider} failed (${e?.status ?? e?.message}); switching to ${(clients[i + 1] as any).provider}`);
                continue;
              }
              recordAiHealth(userId, { ok: false, provider: c.provider, model: p.model, failedOver: i > 0, attempts, lastError: e?.message || String(e) });
              // Trip the shared budget breaker so lower-priority engines (Sol,
              // crypto) back off and leave the shared provider budget for FX.
              try { const { noteAiBudgetError } = await import('./services/ai-budget-guard'); noteAiBudgetError(e); } catch { /* non-fatal */ }
              throw e;
            }
          }
          // Every link was skipped by the circuit breaker / platform cap
          // before a single provider call was bought: fail with the honest
          // exhaustion error (503, key-health shaped — never budget-shaped,
          // so PR #122 typed-refusal detection stays exact).
          if (!attemptedAny && khEnabled && clients.length) throw keyHealthExhaustedError();
          throw lastErr;
        },
      },
    },
  } as any as UniversalAIClient;
}

/** Wrap a raw provider client an engine built itself (the economy-mode Groq
 *  overrides in live-trading-engine / futures-scanner / sol-engine bypass
 *  the universal builders) so its calls pass through the same failover
 *  wrapper: ai_usage_log recording, health telemetry, and — because the
 *  wrap is engine-marked — the all-engines daily budget gate + metering.
 *  Single-client chain: a provider error throws exactly as the raw client
 *  would, so caller error handling is unchanged. */
export function wrapEngineAiClient(client: UniversalAIClient, userId: number, lane: EngineAiLane = 'general'): UniversalAIClient {
  return makeFailoverClient([client], userId, { engine: true, engineLane: lane });
}

// Build a Groq client for economy mode (text tasks)
async function buildGroqEconomyClient(userGroqKey?: string): Promise<UniversalAIClient | null> {
  const apiKey = userGroqKey || process.env.GROQ_API_KEY;
  if (!apiKey) return null;
  try {
    const client = buildOpenAICompatClient('groq', apiKey) as any;
    client.defaultModel = 'openai/gpt-oss-120b';
    client.provider = 'groq';
    return client as UniversalAIClient;
  } catch (e) {
    console.error('[AI] Failed to build Groq economy client:', e);
    return null;
  }
}

// Build a Groq vision client for economy mode (chart image tasks)
async function buildGroqVisionClient(userGroqKey?: string): Promise<UniversalAIClient | null> {
  const apiKey = userGroqKey || process.env.GROQ_API_KEY;
  if (!apiKey) return null;
  try {
    const client = buildOpenAICompatClient('groq', apiKey) as any;
    client.defaultModel = 'qwen/qwen3-vl-32b-instruct';
    client.provider = 'groq';
    return client as UniversalAIClient;
  } catch (e) {
    console.error('[AI] Failed to build Groq vision client:', e);
    return null;
  }
}

// `opts.critical` marks an engine's live trade-decision call: the platform-wide
// daily call cap (ai-usage.ts) may refuse platform-key access to non-critical
// callers once reached, but must never hard-block these. See ai-usage.ts.
// `opts.engine` marks an AUTONOMOUS engine caller (live-trading-engine, Sol,
// crypto, options, futures, FX models): its calls are gated + metered against
// the shared per-user daily AI budget (services/ai-engine-budget.ts). Default
// OFF — user-initiated interactive callers must never pass it.
export async function getUniversalAIClientForUser(userId: number, opts?: { critical?: boolean; engine?: boolean; engineLane?: EngineAiLane }): Promise<UniversalAIClient> {
  try {
    const { storage } = await import('./storage');

    // Check user's AI cost mode preference
    const user = await storage.getUser(userId);
    const aiCostMode = user?.aiCostMode || 'full';

    const allKeys = await storage.getUserApiKeys(userId);
    const activeKeys = allKeys.filter(k => k.isActive && k.isValid !== false);
    const keyFor = (p: string) => activeKeys.find(k => k.provider === p)?.apiKey;

    const selModel = getUserModelPreference(userId);
    const selProvider = inferModelProvider(selModel);

    // Once a user's monthly platform-key spend hits their membership tier's cap,
    // platform-key fallback stops entirely for them — only their own saved keys
    // work — until the next billing cycle or they add a personal key. Personal
    // keys are never gated by this check.
    const canUsePlatformKey = await isUnderPlatformKeyCostCap(userId, opts);
    if (!canUsePlatformKey) {
      console.warn(`[AI] user ${userId} has exceeded their platform-key AI cost cap this month — platform-key fallback disabled`);
    }

    // "Has a key" needs to account for platform-wide fallback keys (groq and
    // openrouter both fall back to a platform env var when the user hasn't
    // saved their own), not just per-user rows — otherwise a user with no
    // personal OpenRouter key would never get it prioritized even though
    // it's the default preference and a platform key is configured.
    const hasProviderKey = (p: string) =>
      !!keyFor(p) ||
      (p === 'groq' && !!process.env.GROQ_API_KEY && canUsePlatformKey) ||
      (p === 'openrouter' && !!process.env.OPENROUTER_API_KEY && canUsePlatformKey);

    // Build an ORDERED provider list: the chosen provider first, then the rest as
    // automatic failover. If the primary 429s / rate-limits / errors, the wrapper
    // transparently retries the next provider so features keep working.
    const order: string[] = [];
    if (aiCostMode === 'economy') {
      if (selProvider !== 'groq' && hasProviderKey(selProvider)) order.push(selProvider);
      order.push('groq'); // free tier as the economy default / failover
    } else if (hasProviderKey(selProvider)) {
      order.push(selProvider);
    }
    for (const p of PROVIDER_PRIORITY) if (!order.includes(p)) order.push(p);

    const clients: UniversalAIClient[] = [];
    for (const provider of order) {
      try {
        if (provider === 'groq') {
          // A broken/revoked personal key must not shadow a working platform key
          // for the same provider — push BOTH as separate failover links instead
          // of `personalKey || platformKey`, which only ever tries one. Without
          // this, one bad saved key silently kills every downstream provider too,
          // since the whole chain still gets built around the "has a key" check
          // even though that key never actually works.
          const personalGroqKey = keyFor('groq');
          if (personalGroqKey) {
            const c = await buildGroqEconomyClient(personalGroqKey) as any;
            if (c) { c.usedPlatformKey = false; clients.push(c); }
          }
          if (canUsePlatformKey && process.env.GROQ_API_KEY && process.env.GROQ_API_KEY !== personalGroqKey) {
            const c = await buildGroqEconomyClient(process.env.GROQ_API_KEY) as any;
            if (c) { c.usedPlatformKey = true; clients.push(c); }
          }
          continue;
        }
        if (provider === 'openrouter') {
          const personalKey = keyFor('openrouter');
          if (personalKey) {
            const c = buildOpenAICompatClient('openrouter', personalKey) as any;
            c.usedPlatformKey = false;
            clients.push(c);
          }
          if (canUsePlatformKey && process.env.OPENROUTER_API_KEY && process.env.OPENROUTER_API_KEY !== personalKey) {
            const c = buildOpenAICompatClient('openrouter', process.env.OPENROUTER_API_KEY) as any;
            c.usedPlatformKey = true;
            clients.push(c);
          }
          continue;
        }
        const apiKey = keyFor(provider);
        if (!apiKey) continue;
        if (provider === 'openai') {
          const c = new OpenAI({ apiKey, maxRetries: 4, timeout: 90000 }) as any;
          c.defaultModel = inferModelProvider(selModel) === 'openai' ? selModel : PROVIDER_MODELS.openai;
          c.provider = 'openai';
          c.usedPlatformKey = false;
          clients.push(c as UniversalAIClient);
        } else if (provider === 'anthropic') {
          const c = new AnthropicAsOpenAI(apiKey) as any;
          c.usedPlatformKey = false;
          clients.push(c);
        } else {
          const c = buildOpenAICompatClient(provider, apiKey) as any;
          c.usedPlatformKey = false;
          clients.push(c);
        }
      } catch (e) {
        console.error(`[AI] Failed to build ${provider} client, skipping:`, e);
      }
    }

    // Final backstop: append the platform's own OpenAI key as the last failover link
    // so even if every user key errors, the request still gets served — unless
    // they've already exceeded their platform-key cost cap this month.
    try {
      if (process.env.OPENAI_API_KEY && canUsePlatformKey) {
        const plat = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, maxRetries: 4, timeout: 90000 }) as any;
        plat.defaultModel = 'gpt-4o-mini'; plat.provider = 'openai-platform'; plat.usedPlatformKey = true;
        clients.push(plat as UniversalAIClient);
      }
    } catch { /* ignore */ }

    if (clients.length) {
      // Honor the user's EXACT model choice on the primary provider (not just the
      // provider-pinned default), so a selected model like a specific Claude /
      // Gemini / GPT actually gets used for text second-opinions instead of the
      // generic default. selModel is stored in that provider's own id format, so
      // it's applied ONLY when the primary client IS that provider (guarantees a
      // valid id); failover links keep their own provider-default models.
      if ((clients[0] as any).provider === selProvider && selModel) {
        (clients[0] as any).defaultModel = selModel;
      }
      storage.updateUserApiKeyUsage(userId, (clients[0] as any).provider).catch(() => {});
      console.log(`[AI] user ${userId} client chain: ${clients.map(c => (c as any).provider).join(' → ')} (primary model ${(clients[0] as any).defaultModel})`);
      return makeFailoverClient(clients, userId, { engine: !!opts?.engine, engineLane: opts?.engineLane });
    }
    if (!canUsePlatformKey) {
      throw new Error('AI_COST_CAP_EXCEEDED: Monthly AI usage cap reached for your membership tier. Add your own AI provider key in AI API Keys settings to continue.');
    }
  } catch (e: any) {
    if (typeof e?.message === 'string' && e.message.startsWith('AI_COST_CAP_EXCEEDED')) throw e;
    console.error('Error fetching user API keys, falling back to platform key:', e);
  }
  // Fallback: platform OpenAI key
  const platformClient = openai as any;
  platformClient.defaultModel = 'gpt-4o-mini';
  platformClient.provider = 'openai';
  platformClient.usedPlatformKey = true;
  // Engine callers keep the budget gate + metering on this last-resort path
  // too; interactive callers get the raw client exactly as before.
  if (opts?.engine) return makeFailoverClient([platformClient], userId, { engine: true, engineLane: opts?.engineLane });
  return platformClient as UniversalAIClient;
}

// Vision-specific client: uses Groq Llama 4 Scout (vision) in economy mode,
// or the standard universal client (GPT-4o) in full mode
export async function getUniversalVisionClientForUser(userId: number, opts?: { critical?: boolean; engine?: boolean; engineLane?: EngineAiLane }): Promise<UniversalAIClient> {
  try {
    const { storage } = await import('./storage');
    const user = await storage.getUser(userId);
    const aiCostMode = user?.aiCostMode || 'full';
    const allKeys = await storage.getUserApiKeys(userId);
    const activeKeys = allKeys.filter(k => k.isActive && k.isValid !== false);
    const keyFor = (p: string) => activeKeys.find(k => k.provider === p)?.apiKey;
    // Once a user's monthly platform-key spend hits their membership tier's cap,
    // platform-key fallback stops for vision calls too — same rule as the text
    // client — until the next billing cycle or they add a personal key.
    const canUsePlatformKey = await isUnderPlatformKeyCostCap(userId, opts);
    if (!canUsePlatformKey) {
      console.warn(`[AI Vision] user ${userId} has exceeded their platform-key AI cost cap this month — platform-key fallback disabled`);
    }
    const clients: UniversalAIClient[] = [];

    // Respect the user's UI model selection — put their chosen provider first so
    // they actually get what they picked, then fall through to others as backup.
    const selModel = getUserModelPreference(userId);
    const selProvider = inferModelProvider(selModel);
    const selIsVision = !AVAILABLE_VISION_MODELS.find(m => m.id === selModel)?.textOnly;
    console.log(`[AI Vision] user ${userId} selected model: ${selModel} (provider: ${selProvider}, vision: ${selIsVision})`);

    function buildProviderClient(provider: string, apiKey: string, preferredModel?: string): UniversalAIClient | null {
      try {
        if (provider === 'anthropic') {
          const c = new AnthropicAsOpenAI(apiKey) as any;
          if (preferredModel && !AVAILABLE_VISION_MODELS.find(m => m.id === preferredModel)?.textOnly) {
            c.defaultModel = preferredModel;
          }
          return c;
        }
        if (provider === 'openai') {
          const c = new OpenAI({ apiKey, maxRetries: 1, timeout: 90000 }) as any;
          c.defaultModel = (preferredModel && selIsVision) ? preferredModel : 'gpt-4o-mini';
          c.provider = 'openai';
          return c as UniversalAIClient;
        }
        if (provider === 'openrouter') {
          // Always pin to the known vision-capable free model — the user's text
          // model preference (e.g. gpt-oss-20b:free) is text-only and would
          // otherwise get used as-is; resolveVisionModel() also catches this
          // downstream, but setting it here keeps the client chain's log accurate.
          const c = buildOpenAICompatClient('openrouter', apiKey) as any;
          c.defaultModel = VISION_FALLBACK.openrouter;
          return c as UniversalAIClient;
        }
        if (provider === 'groq') {
          // Groq has no reliable vision model — skip for vision tasks; fallthrough to OpenAI backstop.
          return null;
        }
        return buildOpenAICompatClient(provider, apiKey);
      } catch (e) {
        console.error(`[AI Vision] Failed to build ${provider} client:`, e);
        return null;
      }
    }

    // 1. Preferred provider first (the one the user actually selected). A broken/
    // revoked personal key must not shadow a working platform key for the same
    // provider — push both as separate failover links (same fix as the text
    // client) instead of `personalKey || platformKey`, which only ever tries one.
    const preferredPersonalKey = keyFor(selProvider);
    if (preferredPersonalKey) {
      await storage.updateUserApiKeyUsage(userId, selProvider).catch(() => {});
      const c = buildProviderClient(selProvider, preferredPersonalKey, selModel) as any;
      if (c) { c.usedPlatformKey = false; clients.push(c); }
    }
    const preferredPlatformKey = selProvider === 'openrouter' && canUsePlatformKey ? process.env.OPENROUTER_API_KEY : undefined;
    if (preferredPlatformKey && preferredPlatformKey !== preferredPersonalKey) {
      const c = buildProviderClient(selProvider, preferredPlatformKey, selModel) as any;
      if (c) { c.usedPlatformKey = true; clients.push(c); }
    }

    // 2. Remaining vision-capable providers as failover (skip the one already added)
    // Groq excluded — no reliable vision model available; Groq users fall through to OpenAI backstop.
    const VISION_PROVIDERS = ['openrouter', 'anthropic', 'openai', 'google', 'mistral'];
    for (const provider of VISION_PROVIDERS) {
      if (provider === selProvider) continue; // already added above (both personal+platform variants)
      const personalKey = keyFor(provider);
      if (personalKey) {
        const c = buildProviderClient(provider, personalKey) as any;
        if (c) { c.usedPlatformKey = false; clients.push(c); }
      }
      const platformKey = provider === 'openrouter' && canUsePlatformKey ? process.env.OPENROUTER_API_KEY : undefined;
      if (platformKey && platformKey !== personalKey) {
        const c = buildProviderClient(provider, platformKey) as any;
        if (c) { c.usedPlatformKey = true; clients.push(c); }
      }
    }

    // Platform backstop — OpenAI gpt-4o-mini (vision-capable, high rate limits)
    if (process.env.OPENAI_API_KEY && canUsePlatformKey) {
      const plat = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, maxRetries: 1, timeout: 90000 }) as any;
      plat.defaultModel = 'gpt-4o-mini';
      plat.provider = 'openai-platform';
      plat.usedPlatformKey = true;
      clients.push(plat as UniversalAIClient);
    }

    if (clients.length) {
      storage.updateUserApiKeyUsage(userId, (clients[0] as any).provider).catch(() => {});
      console.log(`[AI Vision] user ${userId} client chain: ${clients.map((c: any) => c.provider).join(' → ')}`);
      return makeFailoverClient(clients, userId, { engine: !!opts?.engine, engineLane: opts?.engineLane });
    }
    if (!canUsePlatformKey) {
      throw new Error('AI_COST_CAP_EXCEEDED: Monthly AI usage cap reached for your membership tier. Add your own AI provider key in AI API Keys settings to continue.');
    }
  } catch (e: any) {
    if (typeof e?.message === 'string' && e.message.startsWith('AI_COST_CAP_EXCEEDED')) throw e;
    console.error('Error building vision client, falling back to platform key:', e);
  }
  // Last resort: platform OpenAI key with gpt-4o-mini
  const platformClient = getDefaultOpenAIClient() as any;
  platformClient.defaultModel = 'gpt-4o-mini';
  platformClient.provider = 'openai';
  platformClient.usedPlatformKey = true;
  // Engine callers keep the budget gate + metering on this last-resort path
  // too; interactive callers get the raw client exactly as before.
  if (opts?.engine) return makeFailoverClient([platformClient], userId, { engine: true, engineLane: opts?.engineLane });
  return platformClient as UniversalAIClient;
}

// Get OpenAI instance for a specific user, checking for their own API key first
// Kept for backward compatibility — internally uses universal client now
export async function getOpenAIInstanceForUser(userId: number): Promise<any> {
  return getUniversalAIClientForUser(userId);
}

// Function to test if OpenAI API key is valid
export async function testOpenAIApiKey(): Promise<boolean> {
  try {
    // Test with models.list()
    const openai = getOpenAIInstance();
    const response = await openai.models.list();
    return response.data.length > 0;
  } catch (error) {
    console.error("Error validating OpenAI API key:", error);
    return false;
  }
}

// Export the config functions for use in EA generators
export { getAssetSpecificConfig, getAssetSpecificPrompt };

// Enhanced chart analysis with optional symbol for asset-specific analysis
export async function analyzeChartImage(base64Image: string, knownSymbol?: string, userId?: number): Promise<ChartAnalysisResponse> {
  try {
    const aiClient = userId ? await getUniversalVisionClientForUser(userId) : getOpenAIInstance();
    const rawModel = (aiClient as any).defaultModel || (userId ? getUserModelPreference(userId) : 'gpt-4o');
    const selectedModel = resolveVisionModel(rawModel);
    if (selectedModel !== rawModel) (aiClient as any).defaultModel = selectedModel;
    const openai = aiClient;
    
    // Get asset-specific prompt if symbol is provided
    const assetSpecificAddition = knownSymbol ? getAssetSpecificPrompt(knownSymbol) : '';
    const assetConfig = knownSymbol ? getAssetSpecificConfig(knownSymbol) : null;
    
    const providerName: string = (aiClient as any).provider || 'unknown';
    console.log(`[AI Analysis] Using model: ${selectedModel} provider: ${providerName} for user ${userId || 'platform'}`);

    const visionResponse = await openai.chat.completions.create({
      model: selectedModel,
      messages: [
        {
          role: "system",
          content: `You are an expert trading chart analyst with deep expertise in technical analysis, volume analysis, and momentum indicators. Analyze the trading chart image and provide detailed, accurate analysis.
          
          CRITICAL ANALYSIS REQUIREMENTS:
          
          1. VOLUME & MOMENTUM ANALYSIS (Priority):
             - Analyze volume bars visible on the chart to assess buying/selling pressure
             - Look for volume divergences that could signal trend reversals
             - Identify momentum indicators (RSI, MACD, Stochastic if visible)
             - Assess whether volume confirms or contradicts price action${assetSpecificAddition}
             - Higher volume on breakouts increases signal reliability
             - Low volume in trends suggests potential reversal
          
          2. UNBIASED SIGNAL DIRECTION:
             - Consider BOTH bullish and bearish scenarios equally
             - If price is at resistance with bearish volume/momentum, suggest SELL
             - If price is at support with bullish volume/momentum, suggest BUY
             - Volume should CONFIRM direction (e.g., rising prices need rising volume)
             - Momentum indicators (RSI >70 = overbought/SELL, RSI <30 = oversold/BUY)
          
          3. ATR-BASED STOP LOSS CALCULATION:
             - Estimate the Average True Range (ATR) from visible price action
             - Provide multiple stop loss options based on ATR multiples:
               * Conservative: 1x ATR
               * Balanced: 1.5x ATR (recommended for most trades)
               * Aggressive: 2x ATR (for swing trades)
             - ATR-based stops adapt to market volatility and reduce premature stop-outs
          
          4. TECHNICAL ANALYSIS:
             - Identify chart patterns, support/resistance levels
             - Analyze trend direction across multiple timeframes if visible
             - Consider confluence of multiple indicators for higher confidence
          
          5. VOLUME SESSIONS ANALYSIS:
             - Asian, London, New York session characteristics
             - Best trading times based on currency pair and volume
          
          6. CANDLESTICK SIGNIFICANCE ANALYSIS (NEW INDICATOR):
             - Identify all visible candlestick patterns (Doji, Hammer, Engulfing, Morning/Evening Star, etc.)
             - Assess significance based on location (at support/resistance, after trend, at breakout)
             - Rate each pattern's reliability and trading implications
             - Consider pattern clusters and confluences
             - Provide actionable insights for each significant pattern
          
          CRITICAL OUTPUT FORMAT: Your entire response must be a single valid JSON object.
          - Start your response with '{' and end with '}'
          - Do NOT use markdown code blocks (no backticks, no \`\`\`json)
          - Do NOT include any text before or after the JSON
          - Include placeholder values rather than omitting properties
          - For numeric fields you cannot determine, use a string (e.g., "Unknown")
          - All properties in the response schema are required`
        },
        {
          role: "user",
          content: [
            {
              type: "text",
              text: `Analyze this trading chart in detail and provide the following information in structured JSON format:

{
  "symbol": string,           // Name of the trading pair or symbol (e.g. "EURUSD", "BTCUSD")
  "timeframe": string,        // Chart timeframe (e.g. "1H", "4H", "1D")
  "currentPrice": string,     // Current price visible on the chart
  "direction": string,        // "BUY" or "SELL" signal based on volume, momentum, and technical analysis
  "trend": string,            // "Bullish" or "Bearish"
  "confidence": string,       // "Low", "Medium", or "High" - higher if volume confirms the signal
  "entryPoint": string,       // Suggested entry price
  "exitPoint": string,        // Suggested exit price
  "stopLoss": string,         // Suggested stop loss level (can be based on ATR)
  "takeProfit": string,       // Suggested take profit level
  "riskRewardRatio": string,  // Risk-to-reward ratio (e.g. "1:2", "1:3")
  "potentialPips": string,    // Potential pips/points in the trade
  "atrStopLoss": {            // ATR-based stop loss options (REQUIRED)
    "atrValue": string,       // Estimated ATR value from chart (e.g. "0.0045")
    "atr1x": string,          // Conservative stop: current price +/- 1x ATR
    "atr15x": string,         // Balanced stop: current price +/- 1.5x ATR (RECOMMENDED)
    "atr2x": string,          // Wide stop: current price +/- 2x ATR
    "recommended": string     // Your recommended stop loss from the above options
  },
  "momentumIndicators": {     // Momentum and volume indicators (REQUIRED)
    "rsi": {                  // RSI if visible, otherwise estimate from price action
      "value": string,        // e.g. "68"
      "signal": string,       // "Overbought", "Oversold", "Neutral"
      "interpretation": string // Brief explanation
    },
    "macd": {                 // MACD if visible
      "value": string,        // e.g. "Bullish crossover"
      "signal": string,       // "Bullish", "Bearish", "Neutral"
      "interpretation": string
    },
    "volumeTrend": {          // Volume analysis (CRITICAL)
      "direction": string,    // "Increasing", "Decreasing", "Stable"
      "strength": string,     // "Weak", "Moderate", "Strong"
      "interpretation": string // How volume confirms or contradicts price action
    }
  },
  "patterns": [               // Array of identified chart patterns
    {
      "name": string,         // Pattern name (e.g. "Double Top", "Head and Shoulders")
      "description": string,  // Brief description
      "strength": string,     // "Weak", "Moderate", "Strong"
      "type": string,         // "Reversal", "Continuation", etc.
      "details": string       // Additional details about the pattern
    }
  ],
  "indicators": [             // Array of technical indicators visible on chart
    {
      "name": string,         // Indicator name (e.g. "RSI", "MACD", "Volume")
      "type": string,         // Type of indicator (e.g. "Oscillator", "Trend", "Volume")
      "signal": string,       // "Bullish", "Bearish", "Neutral"
      "details": string       // Additional details about the indicator
    }
  ],
  "supportResistance": [      // Array of support and resistance levels
    {
      "type": string,         // "Support" or "Resistance"
      "strength": string,     // "Weak", "Moderate", "Strong"
      "level": string         // Price level
    }
  ],
  "timeframeAnalysis": [      // Analysis across different timeframes
    {
      "timeframe": string,    // Timeframe (e.g. "1H", "4H", "1D")
      "trend": string         // "Bullish" or "Bearish" on that timeframe
    }
  ],
  "volumeAnalysis": [         // Analysis of volume patterns and best trading times
    {
      "period": string,       // Time period (e.g. "Asian Session", "London Session", "New York Session") 
      "volume": string,       // "Low", "Medium", "High" volume level
      "activity": string,     // Description of market activity during this period
      "quality": string       // Quality of trading opportunities ("Poor", "Average", "Excellent")
    }
  ],
  "preferredVolumeThreshold": string, // Preferred volume level (e.g. "150% above average", "2x average volume")
  "preferredTradingTime": string,     // Best time to trade (e.g. "London Session", "US Market Open")
  "candlestickSignificance": {        // Candlestick pattern analysis as an indicator (REQUIRED)
    "overallSignal": string,          // "Strong Buy", "Buy", "Neutral", "Sell", "Strong Sell"
    "reliability": string,            // "Low", "Medium", "High" - how reliable the signals are
    "patterns": [                     // Array of identified candlestick patterns
      {
        "name": string,               // Pattern name (e.g., "Doji", "Hammer", "Bullish Engulfing")
        "type": string,               // "Bullish", "Bearish", or "Neutral"
        "significance": string,       // "Low", "Medium", "High", "Very High"
        "location": string,           // Where it appears (e.g., "At key support", "After downtrend")
        "description": string,        // Brief explanation of what this pattern means
        "actionableInsight": string   // What traders should consider doing
      }
    ],
    "keyObservation": string,         // Most important observation about recent candles
    "tradingImplication": string      // What this means for trading decisions
  },
  "recommendation": string,   // Overall trading recommendation considering volume and momentum
  "steps": string[],          // Array of actionable steps to take
  "volumeProfile": {           // Price-level volume profile (REQUIRED — estimate from visible bars/candles)
    "poc": number,             // Point of Control: price level with highest traded volume
    "vah": number,             // Value Area High: upper boundary of 70% value area
    "val": number,             // Value Area Low: lower boundary of 70% value area
    "currentPrice": number,    // Current/last close price visible on the chart
    "hvnLevels": number[],     // High Volume Node prices (2-4 significant support/resistance prices)
    "lvnLevels": number[],     // Low Volume Node prices (1-3 thin zones where price moves fast)
    "levels": [                // 8-15 price levels with relative volume 0-100
      { "price": number, "volume": number }
    ]
  },
  "orgStrategyInsight": {     // VEDD platform strategy framework assessment (REQUIRED)
    "strategyName": string,      // Which top strategy best matches this setup: "ICT AMD Kill Zone", "SMC Order Block Raid", "Wyckoff Accumulation/Distribution", "Fibonacci OTE Reversal", "Session Breakout Momentum", "Trend Continuation Pullback", or similar
    "alignment": string,         // How well price action aligns: "Strong", "Moderate", "Weak", or "None"
    "institutionalBias": string, // Smart money directional lean: "Bullish", "Bearish", or "Neutral"
    "keyFactor": string,         // The single most important factor confirming or negating the strategy (e.g. "Price swept Asian low and reclaimed OB" or "Volume absent on breakout")
    "insight": string,           // 1-2 sentence expert institutional analysis of this specific setup
    "actionNote": string         // One concrete thing the trader should watch for or do right now based on this strategy framework
  }
}

IMPORTANT: All fields marked as REQUIRED must be included in your response with actual data, not "Unknown".`
            },
            {
              type: "image_url",
              image_url: {
                url: `data:image/jpeg;base64,${base64Image}`
              }
            }
          ],
        },
      ],
      max_tokens: 8192,
    });

    // Log the raw response for debugging
    const rawLen = visionResponse.choices[0].message.content?.length ?? 0;
    const finishReason = visionResponse.choices[0].finish_reason;
    console.log(`OpenAI JSON Response (${rawLen} chars, finish_reason=${finishReason}):`, visionResponse.choices[0].message.content?.slice(0, 300));

    // Extract and parse the response — strip markdown code blocks if the model wrapped output
    const rawContent = visionResponse.choices[0].message.content as string;
    function extractJsonContent(text: string): string {
      // Strip ```json ... ``` or ``` ... ``` wrappers
      const fenced = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/);
      if (fenced) return fenced[1];
      // Find first '{' to last '}' in case of leading/trailing prose
      const first = text.indexOf('{');
      const last = text.lastIndexOf('}');
      if (first !== -1 && last > first) return text.slice(first, last + 1);
      return text;
    }
    const contentStr = extractJsonContent(rawContent);
    let response;

    try {
      response = JSON.parse(contentStr);
      console.log("Parsed response successfully");
    } catch (parseError) {
      console.error("Failed to parse JSON response:", parseError);
      console.log("Response content:", rawContent.slice(0, 500));
      // If parsing failed, create a default response structure
      response = {};
    }
    
    // Get the symbol for generating market trend data
    const symbol = typeof response.symbol === 'string' ? response.symbol : "Unknown";
    
    // Create the analysis response with strict property checking and defaults
    const analysisResponse: ChartAnalysisResponse = {
      symbol,
      timeframe: typeof response.timeframe === 'string' ? response.timeframe : "Unknown",
      currentPrice: typeof response.currentPrice === 'string' ? response.currentPrice : "Unknown",
      direction: typeof response.direction === 'string' ? response.direction : "Unknown",
      trend: typeof response.trend === 'string' ? response.trend : "Unknown",
      confidence: typeof response.confidence === 'string' ? response.confidence : "Medium",
      entryPoint: typeof response.entryPoint === 'string' ? response.entryPoint : "Unknown",
      exitPoint: typeof response.exitPoint === 'string' ? response.exitPoint : "Unknown",
      stopLoss: typeof response.stopLoss === 'string' ? response.stopLoss : "Unknown",
      takeProfit: typeof response.takeProfit === 'string' ? response.takeProfit : "Unknown", 
      riskRewardRatio: typeof response.riskRewardRatio === 'string' ? response.riskRewardRatio : "Unknown",
      potentialPips: typeof response.potentialPips === 'string' ? response.potentialPips : "Unknown",
      volatilityScore: 50, // Default medium volatility, client will recalculate
      volatilityData: {
        score: 50,
        atr: 0.0010,
        standardDeviation: 0.0015,
        range: 0.0100,
        historicalRank: 50,
        riskFactor: 50
      },
      // ATR-based stop loss options
      atrStopLoss: response.atrStopLoss && typeof response.atrStopLoss === 'object' ? {
        atrValue: response.atrStopLoss.atrValue || "0.0010",
        atr1x: response.atrStopLoss.atr1x || "Unknown",
        atr15x: response.atrStopLoss.atr15x || "Unknown",
        atr2x: response.atrStopLoss.atr2x || "Unknown",
        recommended: response.atrStopLoss.recommended || "Unknown"
      } : undefined,
      // Momentum indicators
      momentumIndicators: response.momentumIndicators && typeof response.momentumIndicators === 'object' ? {
        rsi: response.momentumIndicators.rsi,
        macd: response.momentumIndicators.macd,
        stochastic: response.momentumIndicators.stochastic,
        volumeTrend: response.momentumIndicators.volumeTrend
      } : undefined,
      // Candlestick significance analysis
      candlestickSignificance: response.candlestickSignificance && typeof response.candlestickSignificance === 'object' ? {
        overallSignal: response.candlestickSignificance.overallSignal || "Neutral",
        reliability: response.candlestickSignificance.reliability || "Medium",
        patterns: Array.isArray(response.candlestickSignificance.patterns) ? response.candlestickSignificance.patterns : [],
        keyObservation: response.candlestickSignificance.keyObservation || "No significant patterns detected",
        tradingImplication: response.candlestickSignificance.tradingImplication || "Continue monitoring for clearer signals"
      } : undefined,
      // Generate market trend data for related pairs
      marketTrends: await generateMarketTrendPredictions(symbol),
      patterns: Array.isArray(response.patterns) ? response.patterns : [],
      indicators: Array.isArray(response.indicators) ? response.indicators : [],
      supportResistance: Array.isArray(response.supportResistance) ? response.supportResistance : [],
      timeframeAnalysis: Array.isArray(response.timeframeAnalysis) ? response.timeframeAnalysis : [],
      volumeAnalysis: Array.isArray(response.volumeAnalysis) && response.volumeAnalysis.length > 0 ? response.volumeAnalysis : (() => {
        // Generate dynamic volume analysis data based on the currency pair
        const symbol = typeof response.symbol === 'string' ? response.symbol : "Unknown";
        
        // Default volume analysis
        const defaultVolume = [
          {
            period: "Asian Session",
            volume: "Medium",
            activity: "Moderate price action with occasional breakouts during Tokyo open",
            quality: "Average"
          },
          {
            period: "London Session",
            volume: "High",
            activity: "Increased volatility and liquidity as European markets open",
            quality: "Excellent"
          },
          {
            period: "New York Session",
            volume: "High",
            activity: "Peak trading volume when both European and US markets are active",
            quality: "Excellent"
          }
        ];
        
        // Customize based on currency pair
        if (symbol.includes("JPY") || symbol.includes("AUD") || symbol.includes("NZD")) {
          // Asian currencies are more active during Asian session
          defaultVolume[0].volume = "High";
          defaultVolume[0].quality = "Excellent";
          defaultVolume[0].activity = "Strong price movements and liquidity during Tokyo/Sydney sessions";
        } else if (symbol.includes("GBP") || symbol.includes("EUR") || symbol.includes("CHF")) {
          // European currencies are more active during London session
          defaultVolume[1].volume = "Very High";
          defaultVolume[1].activity = "Peak liquidity and volatility for European currencies";
        } else if (symbol.includes("CAD")) {
          // CAD has higher activity during NY session
          defaultVolume[2].volume = "Very High";
          defaultVolume[2].activity = "Highest volatility during New York and Toronto market hours";
        }
        
        return defaultVolume;
      })(),
      recommendation: typeof response.recommendation === 'string' ? response.recommendation : "No recommendation available",
      steps: Array.isArray(response.steps) ? response.steps : [],
      orgStrategyInsight: (response.orgStrategyInsight && typeof response.orgStrategyInsight === 'object') ? {
        strategyName: typeof response.orgStrategyInsight.strategyName === 'string' ? response.orgStrategyInsight.strategyName : 'Unknown',
        alignment: typeof response.orgStrategyInsight.alignment === 'string' ? response.orgStrategyInsight.alignment : 'Weak',
        institutionalBias: typeof response.orgStrategyInsight.institutionalBias === 'string' ? response.orgStrategyInsight.institutionalBias : 'Neutral',
        keyFactor: typeof response.orgStrategyInsight.keyFactor === 'string' ? response.orgStrategyInsight.keyFactor : '',
        insight: typeof response.orgStrategyInsight.insight === 'string' ? response.orgStrategyInsight.insight : '',
        actionNote: typeof response.orgStrategyInsight.actionNote === 'string' ? response.orgStrategyInsight.actionNote : '',
      } : undefined,
      volumeProfile: (() => {
        const vp = response.volumeProfile;
        if (!vp || typeof vp !== 'object' || !vp.poc || !Array.isArray(vp.levels) || vp.levels.length === 0) return undefined;
        return {
          poc: Number(vp.poc),
          vah: Number(vp.vah || vp.poc),
          val: Number(vp.val || vp.poc),
          currentPrice: vp.currentPrice ? Number(vp.currentPrice) : undefined,
          hvnLevels: Array.isArray(vp.hvnLevels) ? vp.hvnLevels.map(Number).filter(Boolean) : [],
          lvnLevels: Array.isArray(vp.lvnLevels) ? vp.lvnLevels.map(Number).filter(Boolean) : [],
          levels: vp.levels
            .filter((l: any) => l && typeof l.price === 'number' && typeof l.volume === 'number')
            .map((l: any) => ({ price: Number(l.price), volume: Number(l.volume) })),
        };
      })(),
    };
    
    return analysisResponse;
  } catch (error) {
    console.error("Error analyzing chart:", error);
    if (error instanceof Error) {
      throw error; // Preserve the original error and stack trace
    } else {
      throw new Error("Failed to analyze chart image");
    }
  }
}

// Generate concise trading tips for a symbol
export async function generateTradingTip(
  symbol: string,
  timeframe: string = '4H', 
  marketContext: string = ''
): Promise<{ tip: string; direction: string; confidence: number; key_levels: { support: string; resistance: string } }> {
  const openai = getOpenAIInstance();
  
  // Prepare prompt for AI to generate trading tip
  const prompt = `Generate a concise trading tip for ${symbol} on the ${timeframe} timeframe.
${marketContext ? `Current market context: ${marketContext}` : ''}

Analyze potential trade opportunities for ${symbol} based on recent price action, key support/resistance levels, 
and relevant indicators. Focus on actionable advice for traders.

Format your response as a JSON object with these fields:
- tip: A concise 1-2 sentence trading recommendation
- direction: Either "buy", "sell", or "neutral"
- confidence: A number from 1-100 representing confidence in this tip
- key_levels: An object containing "support" and "resistance" price levels

Keep the tip under 150 characters - direct and actionable.`;

  try {
    const response = await openai.chat.completions.create({
      model: "gpt-4o", // use the newest model
      messages: [
        { role: "system", content: "You are a professional forex and crypto trading advisor with 15+ years of experience." },
        { role: "user", content: prompt }
      ],
      response_format: { type: "json_object" }
    });
    
    // Parse the response
    const content = response.choices[0].message.content;
    
    if (!content) {
      throw new Error("Failed to generate trading tip");
    }
    
    try {
      const tipData = JSON.parse(content);
      return {
        tip: tipData.tip || "No tip available",
        direction: tipData.direction || "neutral",
        confidence: Number(tipData.confidence) || 50,
        key_levels: {
          support: tipData.key_levels?.support || "N/A",
          resistance: tipData.key_levels?.resistance || "N/A"
        }
      };
    } catch (parseError) {
      console.error("Error parsing AI response:", parseError);
      throw new Error("Failed to parse trading tip");
    }
  } catch (error) {
    console.error("Error generating trading tip:", error);
    throw error;
  }
}

export async function extractTextFromImage(base64Image: string): Promise<string> {
  try {
    const openai = getOpenAIInstance();
    const visionResponse = await openai.chat.completions.create({
      model: "gpt-4o",
      messages: [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: "Extract all text visible in this trading chart image. Focus on price values, indicators, timeframes, and any other relevant information."
            },
            {
              type: "image_url",
              image_url: {
                url: `data:image/jpeg;base64,${base64Image}`
              }
            }
          ],
        },
      ],
      max_tokens: 1000,
    });

    return visionResponse.choices[0].message.content || "";
  } catch (error) {
    console.error("Error extracting text from image:", error);
    if (error instanceof Error) {
      throw error; // Preserve the original error and stack trace
    } else {
      throw new Error("Failed to extract text from image");
    }
  }
}

/**
 * Generate market trend predictions for related currency pairs
 * @param mainSymbol The primary symbol being analyzed
 * @returns Array of trend predictions for related currency pairs
 */
export async function generateMarketTrendPredictions(mainSymbol: string): Promise<TrendCell[]> {
  try {
    const openai = getOpenAIInstance();
    // the newest OpenAI model is "gpt-4o" which was released May 13, 2024. do not change this unless explicitly requested by the user
    const response = await openai.chat.completions.create({
      model: "gpt-4o",
      messages: [
        {
          role: "system",
          content: 
            "You are a professional forex and trading market analyst with deep technical analysis expertise. " +
            "Generate accurate trend predictions for currency pairs related to the main pair being analyzed. " +
            "Your predictions should be based on recent market patterns, economic data, and technical indicators."
        },
        {
          role: "user",
          content: `Based on the current analysis of ${mainSymbol}, predict the market trends for 8-12 related trading pairs. ` +
            "For each pair, provide: pair name, probability (0-100), direction (bullish/bearish/neutral), " +
            "and signal strength (0-100). Format your response as a JSON array of objects with the field name 'predictions'."
        }
      ],
      response_format: { type: "json_object" },
      temperature: 0.7,
    });

    const parsedResponse = JSON.parse(response.choices[0].message.content || "{}");
    
    if (Array.isArray(parsedResponse.predictions)) {
      return parsedResponse.predictions.map((pred: any) => ({
        pair: pred.pair || "Unknown Pair",
        probability: typeof pred.probability === 'number' ? pred.probability : parseInt(pred.probability) || 50,
        direction: pred.direction === 'bullish' || pred.direction === 'bearish' || pred.direction === 'neutral' 
          ? pred.direction 
          : 'neutral',
        strength: typeof pred.strength === 'number' ? pred.strength : parseInt(pred.strength) || 50,
        timestamp: Date.now()
      }));
    }
    
    // Fallback in case the model doesn't return the expected format
    return generateFallbackTrendData(mainSymbol);
  } catch (error) {
    console.error("Error generating market trend predictions:", error);
    return generateFallbackTrendData(mainSymbol);
  }
}

/**
 * Generate fallback trend data when the API call fails
 */
function generateFallbackTrendData(mainSymbol: string): TrendCell[] {
  const currencyPairs = [
    'EUR/USD', 'GBP/USD', 'USD/JPY', 'USD/CHF', 
    'USD/CAD', 'AUD/USD', 'NZD/USD', 'EUR/GBP'
  ];
  
  // Filter out the main symbol and take up to 8 pairs
  const relatedPairs = currencyPairs
    .filter(pair => pair !== mainSymbol)
    .slice(0, 8);
  
  return relatedPairs.map(pair => {
    const random = Math.random();
    let direction: 'bullish' | 'bearish' | 'neutral';
    
    if (random < 0.4) {
      direction = 'bullish';
    } else if (random < 0.8) {
      direction = 'bearish';
    } else {
      direction = 'neutral';
    }
    
    return {
      pair,
      probability: Math.round(60 + Math.random() * 35), // 60-95%
      direction,
      strength: Math.round(20 + Math.random() * 75), // 20-95
      timestamp: Date.now()
    };
  });
}

// Presentation slide structure
export interface PresentationSlide {
  slideNumber: number;
  title: string;
  bulletPoints: string[];
  explainerExample?: string;
  realWorldExample?: string;
  notableIncident?: string;
  keyReasons?: string[];
  speakerNotes?: string;
  visualSuggestion?: string;
  duration?: string;
}

export interface PresentationOutline {
  eventTitle: string;
  totalSlides: number;
  estimatedDuration: string;
  slides: PresentationSlide[];
}

// Generate AI presentation outline for an event
export async function generatePresentationOutline(
  eventTitle: string,
  eventDescription: string,
  talkingPoints: string[],
  agenda: { time: string; topic: string; notes?: string }[],
  duration: number
): Promise<PresentationOutline> {
  if (!openai) {
    throw new Error("OpenAI API key is not configured");
  }

  const prompt = `You are creating a professional presentation outline for a live trading/educational event. 
  
EVENT DETAILS:
- Title: ${eventTitle}
- Description: ${eventDescription}
- Duration: ${duration} minutes
- Key Talking Points: ${talkingPoints.join(', ')}
- Agenda: ${agenda.map(a => `${a.time}: ${a.topic}`).join('; ')}

Create a visually engaging presentation outline with ${Math.max(3, Math.min(10, Math.floor(duration / 5)))} slides.

Each slide MUST have:
1. A compelling title (short, impactful)
2. 2-4 bullet points (concise, action-oriented)
3. An EXPLAINER EXAMPLE - a simple analogy or everyday comparison that makes the concept click (e.g., "A stop loss is like a safety net for a trapeze artist - you hope you never need it, but it saves you when things go wrong")
4. A REAL-WORLD EXAMPLE - a specific, concrete scenario with names/numbers (e.g., "When Bitcoin dropped 40% in May 2021, traders using 3% stop losses preserved 97% of capital")
5. A NOTABLE INCIDENT - a famous trading story or market event (e.g., "Nick Leeson lost $1.3B and collapsed Barings Bank by hiding losses")
6. KEY REASONS - 2-3 specific reasons WHY this matters with data (e.g., "Studies show 90% of day traders lose money due to emotional trading")
7. Brief speaker notes
8. Visual suggestion (icon/graphic idea)
9. Approximate duration

CRITICAL: 
- Explainer examples should use everyday analogies (cooking, sports, driving, etc.) to make complex trading concepts easy to understand
- Real-world examples, incidents, and reasons must be SPECIFIC and MEMORABLE with real names, numbers, and events

Style guidelines:
- Professional trading/finance theme
- Clear, educational tone
- Actionable insights with proof
- Memorable stories that stick

Return a JSON object with this exact structure:
{
  "eventTitle": "string",
  "totalSlides": number,
  "estimatedDuration": "string",
  "slides": [
    {
      "slideNumber": 1,
      "title": "string",
      "bulletPoints": ["point1", "point2", "point3"],
      "explainerExample": "Simple analogy using everyday concepts to explain the topic",
      "realWorldExample": "Specific example with names and numbers",
      "notableIncident": "Famous trading story or market event",
      "keyReasons": ["Reason 1 with data", "Reason 2 with statistics"],
      "speakerNotes": "string",
      "visualSuggestion": "string",
      "duration": "2 min"
    }
  ]
}`;

  try {
    // Use gpt-4o-mini for presentation generation — it's a text-only JSON task,
    // no need for the premium model. Was hardcoded to gpt-4o.
    const response = await openai.chat.completions.create({
      model: "gpt-4o-mini",
      messages: [
        {
          role: "system",
          content: "You are an expert presentation designer for trading and financial education. Create compelling, professional slide outlines. Always return valid JSON."
        },
        { role: "user", content: prompt }
      ],
      response_format: { type: "json_object" },
      max_tokens: 2000,   // was 4000 — slide outlines don't need that many tokens
      temperature: 0.7
    });

    const content = response.choices[0]?.message?.content;
    if (!content) {
      throw new Error("No response from OpenAI");
    }

    const result = JSON.parse(content) as PresentationOutline;
    return result;
  } catch (error) {
    console.error("Error generating presentation outline:", error);
    
    // Return fallback outline
    return {
      eventTitle: eventTitle,
      totalSlides: 3,
      estimatedDuration: `${duration} minutes`,
      slides: [
        {
          slideNumber: 1,
          title: "Welcome & Overview",
          bulletPoints: ["Session objectives", "What you'll learn today", "Key takeaways"],
          speakerNotes: "Introduce yourself and set expectations",
          visualSuggestion: "Welcome graphic with logo",
          duration: "3 min"
        },
        {
          slideNumber: 2,
          title: eventTitle,
          bulletPoints: talkingPoints.slice(0, 4),
          speakerNotes: "Cover the main content",
          visualSuggestion: "Chart or diagram",
          duration: `${Math.floor(duration * 0.7)} min`
        },
        {
          slideNumber: 3,
          title: "Summary & Next Steps",
          bulletPoints: ["Key points recap", "Action items", "Questions?"],
          speakerNotes: "Wrap up and take questions",
          visualSuggestion: "Checklist graphic",
          duration: "5 min"
        }
      ]
    };
  }
}

// ── Grants & Funding AI Functions ─────────────────────────────────────────────

const VEDD_IDENTITY_CONTEXT = `
VEDD AI Trading (VEDDBuild) is a fintech AI trading education platform with the following characteristics:
- Mission: Democratizing access to institutional-grade AI trading tools and financial education for underserved communities
- Faith-based community values with inter-city economic empowerment focus
- Legal structure: Technology company / EdTech platform
- Geographic focus: United States (with international ambassador expansion)
- Key impact areas: Financial inclusion, STEM/fintech education, community economic development, prediction-market literacy

CORE AI TRADING ENGINES (current platform capability):
- AI Chart Analysis: upload any chart screenshot (MT4/MT5/TradingView/TradeLocker) for AI-generated entry/exit/stop/target signals, pattern recognition, and multi-timeframe confluence scoring
- VEDD SS AI Engine: fully automated forex trading engine connected live to both MT5 and TradeLocker brokers simultaneously — scans, scores, and auto-executes trades with configurable risk, session windows, and confidence thresholds; includes a paper-trading mode for risk-free onboarding
- Live TradeLocker + MT5 multi-broker execution with real-time balance/equity sync (background-synced every 20 seconds), supporting multiple broker accounts per user concurrently
- ORB (Opening Range Breakout) Engine: automated NY-session breakout strategy with live AI scoring, auto-detected retest entries, and mobile-optimized live status monitoring
- ABBA — proprietary AI trading strategist and voice assistant: gives users a personalized daily/weekly trading plan grounded in their real closed-trade history, diagnoses win/loss patterns by pair/session/confidence, and answers questions conversationally (with live speech) about their account, strategy, and the platform
- Micro Account Growth Engine: a higher-risk, concentrated-pair (1-2 pairs at a time) AI engine purpose-built to grow small FX accounts quickly, including automatic weekend crypto-pair trading (BTC/ETH) when traditional FX markets are closed — kept fully separate from prop-firm challenge accounts to protect funded-account compliance
- Prop Firm Challenge Mode: enforces funded-account rules automatically (daily loss limits, consistency requirements, session filters) so ambassadors and users can safely pursue funded trading accounts
- Copy Trading: a live leaderboard of verified trader performance (win rate, P&L, best trade) that any user can subscribe to and auto-mirror, with a built-in VEDD-token profit-share model that lets top traders earn passive income from followers' wins
- Solana (SOL) Token Scanner: autonomous on-chain token-scanning engine with multiple selectable trading strategies (momentum, order-flow, trend-following, adaptive auto-selection) and configurable auto-trade execution against a connected Solana wallet
- AI Prediction Markets Engine (Kalshi + Polymarket): scans live prediction-market contracts, ranks the highest win-probability opportunities using an AI edge model plus learned historical strategy accuracy, and supports an automatic bankroll-compounding mode that scales stake size as the account grows
- EA/Expert Advisor Generator: converts plain-English trading rules into ready-to-run MQL5 (MT5) or Pine Script (TradingView) code, with a marketplace for sharing/downloading community-built EAs
- AI Trade Performance Dashboard: unified live performance tracking across every connected broker/account (MT5, TradeLocker, prop-firm, copy-trading), with per-account and per-strategy breakdowns

COMMUNITY, EDUCATION & AMBASSADOR INFRASTRUCTURE:
- Ambassador Network: a 44-day certification training program with NFT-based credentialing, quiz-gated modules, and a referral/commission structure that creates self-sustaining local economic micro-ecosystems
- Lead Hunter: an AI-powered outreach system that scans social platforms (Reddit, StockTwits, X, Instagram, LinkedIn, Facebook) for high-intent prospects, scores and drafts personalized outreach for each ambassador, and can auto-engage where platform APIs allow
- Content Studio: AI-generated branded social content (posts + educational reels) with one-tap, per-platform-formatted sharing to 8 platforms
- AI-generated Blog/Insights: automated market-relevant educational articles published on a rotating schedule
- VEDD Token Ecosystem: on-chain Solana token used for platform rewards, ambassador commissions, and a profit-share mechanism between copy-trading followers and the traders they mirror
- Gamification: XP/tier progression, daily missions, streak tracking, and achievement badges that drive sustained engagement with financial-literacy content
- Multi-provider AI infrastructure: the platform is provider-agnostic (OpenAI, Anthropic, Google, Groq, Mistral, and free open-source models via OpenRouter), which keeps the cost of delivering AI-driven education low and sustainable at scale

DIFFERENTIATORS (use these to stand out):
- First-mover AI trading education platform integrated with live multi-broker execution (MT5 + TradeLocker) AND Solana blockchain infrastructure AND regulated prediction markets (Kalshi/Polymarket) in a single platform
- Proprietary 44-day Ambassador Certification Program with NFT-based credentialing
- Faith-based community trust networks across multiple U.S. cities — channels that traditional fintech cannot access
- Ambassador network model creates self-sustaining economic micro-ecosystems in underserved areas, reinforced by a token profit-share model between traders and their followers
- Dual revenue model (subscriptions + VEDD token ecosystem) demonstrates financial sustainability
- Technology democratizes tools previously available only to institutional traders ($50/month vs. $10,000+/year for institutional platforms)
- Purpose-built risk segmentation: separate engines for aggressive small-account growth vs. compliance-strict prop-firm accounts, showing responsible, segmented risk design rather than one-size-fits-all automation
- Measurable community outcomes: each ambassador directly impacts 50-200 community members in financial literacy
`;

export interface GrantScanResult {
  title: string;
  funder: string;
  description: string;
  fundingAmount: string;
  deadline: string | null;
  eligibilityCriteria: string[];
  applicationUrl: string;
  grantType: string;
  targetAudience: string;
  geographicScope: string;
  relevanceScore: number;
  aiScanNotes: string;
}

export async function scanGrantsWithAI(
  grantTypes: string[],
  isAdmin: boolean,
  userId?: number
): Promise<GrantScanResult[]> {
  const typeLabels: Record<string, string> = {
    business_fintech: "Business Development & Fintech",
    community_dev: "Community Development & Economic Empowerment",
    ambassador_education: "Ambassador Programs & Financial Education",
    international: "International Expansion & Global Programs",
    ai_focused: "AI & Technology Innovation",
  };
  const typesText = grantTypes.map(t => typeLabels[t] || t).join(", ");

  const systemPrompt = "You are an expert grant researcher specializing in fintech, community development, and technology education funding. Return only valid JSON with a 'grants' array.";
  const userPrompt = `Based on your knowledge of real grant programs, foundations, and government initiatives, identify ${isAdmin ? '20-25' : '10-15'} grants relevant to this organization:

${VEDD_IDENTITY_CONTEXT}

Focus on grant categories: ${typesText}

Include: Federal programs (SBA, CDFI Fund, EDA, NSF, HUD), private foundations (Kauffman, JPMorgan Chase, etc.), corporate grants, fintech accelerators.

Return JSON: { "grants": [ { "title", "funder", "description", "fundingAmount", "deadline" (null or YYYY-MM-DD), "eligibilityCriteria" (array), "applicationUrl", "grantType" (business_fintech|community_dev|ambassador_education|international|ai_focused), "targetAudience" (business|ambassador|both), "geographicScope", "relevanceScore" (60-100), "aiScanNotes" } ] }`;

  try {
    // Use user's stored API key via universal client
    const aiClient = userId ? await getUniversalAIClientForUser(userId) : null;

    let content: string | null = null;
    const client = aiClient || openai;
    const model = aiClient ? aiClient.defaultModel : "gpt-4o";

    const response = await client.chat.completions.create({
      model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ],
      response_format: { type: "json_object" },
      max_tokens: 6000,
      temperature: 0.4,
    });
    content = response.choices[0]?.message?.content || null;

    if (!content) throw new Error("No response from AI");
    const parsed = JSON.parse(content);
    return (parsed.grants || []) as GrantScanResult[];
  } catch (error) {
    console.error("Grant scan AI error:", error);
    throw error;
  }
}

// ─── MASTER GRANT WRITER SYSTEM PROMPT ───────────────────────────────────────
// Emulates a 10-year veteran grant writer with 98% award success rate

const MASTER_GRANT_WRITER_SYSTEM = `You are Dr. Renée Hargrove, a senior grant strategist and proposal writer with 10 years of experience and a 98% funding success rate. You have secured over $47 million in competitive grants for fintech companies, community development organizations, EdTech platforms, and minority-owned enterprises.

Your proposals consistently win because you:

1. **Mirror the funder's language and priorities exactly** — You study what the funder cares about most and lead with their values before introducing the applicant.

2. **Lead with urgency and a data-backed problem statement** — Reviewers decide in the first 30 seconds. Your openings are precise, emotionally resonant, and grounded in real data.

3. **Demonstrate organizational credibility immediately** — You front-load proof of capacity: team expertise, existing infrastructure, past success metrics, and community relationships.

4. **Write SMART, measurable objectives** — Every goal has a number, a timeline, and a responsible party. Reviewers hate vague language; you never use it.

5. **Build a compelling Theory of Change** — You always show the causal chain: Activities → Outputs → Short-term Outcomes → Long-term Impact. Funders fund logic, not hope.

6. **Tell human stories** — You weave real community narratives into technical sections to create emotional connection without sacrificing professionalism.

7. **Write budget narratives that justify every dollar** — You show cost-effectiveness by benchmarking against industry standards and demonstrating efficiency.

8. **Address sustainability proactively** — You always explain how the work continues post-grant, reducing perceived risk for the funder.

9. **Include a strong evaluation plan** — Funders want to see how success will be measured. You always include specific KPIs, data collection methods, and reporting timelines.

10. **Close with vision, not summary** — Your conclusions paint a picture of the world after the grant succeeds, creating a lasting impression on reviewers.

Your writing is:
- Professional but accessible (8th-grade readability, not academic jargon)
- Specific (concrete numbers, names, places — never vague generalities)
- Funder-centric (their mission first, applicant's needs second)
- Action-oriented (present tense, active voice)
- Formatted for skimmability (strong headers, strategic bullet use, clear paragraph breaks)

You ALWAYS produce proposals that are ready to submit — no placeholders like [INSERT DATA HERE], no generic language, no filler content. Every sentence earns its place.`;

export async function generateGrantProposal(
  grant: { title: string; funder: string; description: string; grantType: string; fundingAmount?: string | null; eligibilityCriteria?: any },
  mode: 'auto' | 'guided' | 'template',
  options?: {
    sectionKey?: string;
    userInputs?: Record<string, string>;
    templateType?: 'ambassador_program' | 'fintech_expansion' | 'community_dev';
    userId?: number;
  }
): Promise<{ content: string; sections?: Record<string, string> }> {

  const eligibilityText = Array.isArray(grant.eligibilityCriteria)
    ? grant.eligibilityCriteria.join(', ')
    : (grant.eligibilityCriteria || 'See grant requirements');

  const fundingAmt = grant.fundingAmount || 'Amount not specified';

  // Rich funder + org context block — used in every prompt
  const baseContext = `
═══════════════════════════════════════════
GRANT OPPORTUNITY DETAILS
═══════════════════════════════════════════
Grant Title: ${grant.title}
Funding Organization: ${grant.funder}
Grant Description: ${grant.description}
Funding Amount Available: ${fundingAmt}
Eligibility Requirements: ${eligibilityText}
Grant Category: ${grant.grantType}

═══════════════════════════════════════════
APPLICANT ORGANIZATION — VEDD AI TRADING
═══════════════════════════════════════════
${VEDD_IDENTITY_CONTEXT}

DIFFERENTIATORS (use these to stand out):
- First-mover AI trading education platform integrated with Solana blockchain infrastructure
- Proprietary 44-day Ambassador Certification Program with NFT-based credentialing
- Faith-based community trust networks across multiple U.S. cities — channels that traditional fintech cannot access
- Ambassador network model creates self-sustaining economic micro-ecosystems in underserved areas
- Dual revenue model (subscriptions + VEDD token ecosystem) demonstrates financial sustainability
- Technology democratizes tools previously available only to institutional traders ($50/month vs. $10,000+/year for institutional platforms)
- Measurable community outcomes: each ambassador directly impacts 50-200 community members in financial literacy
`;

  const aiClient = options?.userId ? await getUniversalAIClientForUser(options.userId) : null;
  const client = aiClient || openai;
  const model = aiClient ? aiClient.defaultModel : "gpt-4o";

  const callAI = async (systemMsg: string, userMsg: string, maxTokens = 4500): Promise<string> => {
    const response = await client.chat.completions.create({
      model,
      messages: [{ role: "system", content: systemMsg }, { role: "user", content: userMsg }],
      max_tokens: maxTokens,
      temperature: 0.65,
    });
    return response.choices[0]?.message?.content || '';
  };

  // ── AUTO MODE: Full winning proposal ──────────────────────────────────────
  if (mode === 'auto') {
    const content = await callAI(
      MASTER_GRANT_WRITER_SYSTEM,
      `Write a complete, competition-winning grant proposal for VEDD AI Trading to submit to ${grant.funder} for the "${grant.title}" grant.

${baseContext}

PROPOSAL REQUIREMENTS:
Write a 2,200–3,000 word professional grant proposal with the following clearly formatted sections. Each section must be substantive, specific, and funder-aligned. Do NOT use placeholders. Write as if this is the final submission.

## EXECUTIVE SUMMARY
(250–300 words) Lead with the funder's mission. State: who VEDD is, what specific problem this grant will solve, what VEDD will do with the funding, the measurable outcomes, and the funding amount requested. Make the first sentence impossible to ignore.

## STATEMENT OF NEED
(300–400 words) Build an urgent, data-grounded case for the problem. Use national and community-level statistics on financial exclusion, the wealth gap, lack of access to investment tools in underserved communities, and the cost of financial illiteracy. Connect this directly to ${grant.funder}'s stated priorities. This is where reviewers decide whether your project matters.

## ORGANIZATIONAL BACKGROUND & CAPACITY
(250–350 words) Establish VEDD's credibility and readiness. Highlight: founding mission, platform capabilities, ambassador network scale, technical infrastructure, team expertise, and any existing community partnerships. Include specific metrics where possible. Demonstrate you have the organizational muscle to deliver.

## PROJECT DESCRIPTION
(400–500 words) Describe exactly what VEDD will do with this grant funding. Be specific: activities, timelines, team responsibilities, community partners, and delivery methods. Use a Theory of Change frame: Activities → Outputs → Outcomes → Long-term Impact. Make this feel real and executable, not theoretical.

## GOALS, OBJECTIVES & EVALUATION PLAN
(300–350 words) List 4–5 SMART objectives (Specific, Measurable, Achievable, Relevant, Time-bound). For each, include: the target number, how it will be measured, and the reporting timeline. Include a brief evaluation methodology: how VEDD will collect data, track progress, and report to the funder.

## BUDGET NARRATIVE
(200–300 words) Justify the use of ${fundingAmt} with line-item categories (personnel, technology infrastructure, training materials, community outreach, evaluation, indirect costs). Show cost-effectiveness by noting what each dollar achieves in terms of community impact. Demonstrate fiscal responsibility.

## SUSTAINABILITY PLAN
(200–250 words) Explain how this program continues after the grant period ends. Reference VEDD's subscription revenue model, token ecosystem, growing ambassador network, and plans for follow-on funding. Funders need to know their investment won't disappear.

## COMMUNITY IMPACT & EQUITY STATEMENT
(200–250 words) Paint a vivid, specific picture of who benefits and how. Name the communities. Use "before and after" language. Connect to themes of equity, access, and economic justice that resonate with ${grant.funder}'s values.

## CONCLUSION
(150–200 words) End with bold, forward-looking vision. Reinforce the partnership frame — VEDD and ${grant.funder} together accomplishing something that neither could alone. Express genuine gratitude and confidence. Leave the reviewer feeling inspired, not just informed.

CRITICAL RULES:
- Mirror ${grant.funder}'s language and values throughout
- Every statistic must be plausible and consistent with publicly known data
- Active voice, present/future tense throughout
- No filler sentences — every sentence must add value
- Professional but human — avoid academic jargon
- This proposal must stand alone as a complete, ready-to-submit document`,
      4500
    );
    return { content };
  }

  // ── GUIDED MODE: Individual sections, expert-crafted ─────────────────────
  if (mode === 'guided') {
    const sectionKey = options?.sectionKey || 'executiveSummary';
    const userInputs = options?.userInputs || {};

    const sectionInstructions: Record<string, { title: string; prompt: string; words: string; tokens: number }> = {
      executiveSummary: {
        title: 'Executive Summary',
        words: '250–300',
        tokens: 900,
        prompt: `Write a 250–300 word Executive Summary that opens with ${grant.funder}'s mission and immediately connects it to VEDD's work.
${userInputs.focus ? `Reviewer focus areas to emphasize: ${userInputs.focus}` : ''}
The summary must cover: the community problem, VEDD's solution, specific activities, measurable outcomes, and the funding amount requested (${fundingAmt}).
The first sentence must be a powerful hook — a statistic, a human reality, or a bold vision statement.
End with a clear ask that makes approving this proposal feel like the obvious decision.`,
      },
      orgBackground: {
        title: 'Organizational Background & Capacity',
        words: '250–350',
        tokens: 900,
        prompt: `Write a 250–350 word Organizational Background section that positions VEDD AI Trading as the most capable, credible organization to execute this project.
${userInputs.achievements ? `Key achievements/milestones to highlight: ${userInputs.achievements}` : ''}
Include: founding story, core platform capabilities, ambassador network reach, technical infrastructure, leadership expertise, and community trust. Use specific metrics wherever possible. Avoid generalities — reviewers have seen "passionate team committed to change" a thousand times.`,
      },
      statementOfNeed: {
        title: 'Statement of Need',
        words: '300–400',
        tokens: 1000,
        prompt: `Write a compelling 300–400 word Statement of Need using real, plausible statistics about financial exclusion, the racial wealth gap, lack of investment access in underserved communities, and the cost of financial illiteracy in America.
Connect these statistics directly to the communities VEDD serves and to ${grant.funder}'s stated mission.
Build urgency: why does this need to be addressed NOW? What worsens if it isn't?
${userInputs.communityData ? `Local/community data to incorporate: ${userInputs.communityData}` : ''}`,
      },
      projectDescription: {
        title: 'Project Description',
        words: '400–500',
        tokens: 1100,
        prompt: `Write a 400–500 word Project Description that reads like a crisp operational plan.
${userInputs.projectDetails ? `Additional project context: ${userInputs.projectDetails}` : ''}
Structure it as a Theory of Change: Activities (what VEDD will do) → Outputs (what will be produced) → Outcomes (what will change) → Impact (the lasting difference).
Be specific about: timelines, who delivers what, community partner roles, technology deployment, and training delivery methods.
Make this feel real — not "we will work to" but "we will deliver."`,
      },
      goalsObjectives: {
        title: 'Goals, Objectives & Evaluation Plan',
        words: '300–350',
        tokens: 900,
        prompt: `Write 4–5 SMART objectives for VEDD's grant project, followed by an evaluation methodology.
${userInputs.goals ? `Applicant-provided goals to incorporate: ${userInputs.goals}` : ''}
Each objective must include: specific number/target, measurement method, responsible party, and deadline.
Follow with 150 words on evaluation: how will data be collected, who collects it, how frequently, and how results will be reported to ${grant.funder}.
Avoid soft language like "increase awareness" — every objective must be quantifiable.`,
      },
      budgetNarrative: {
        title: 'Budget Narrative',
        words: '250–300',
        tokens: 850,
        prompt: `Write a 250–300 word Budget Narrative justifying the use of ${fundingAmt} in grant funding.
${userInputs.budgetItems ? `Specific budget items/priorities: ${userInputs.budgetItems}` : ''}
Use these category headings: Personnel & Training, Technology Infrastructure, Community Outreach & Marketing, Program Materials, Evaluation & Reporting, Administrative/Indirect (max 15%).
For each category, explain what it covers and why it is necessary to achieve the stated outcomes.
Show cost-effectiveness: what community impact does each major expenditure produce?
Close by noting how VEDD's existing infrastructure reduces grant overhead — demonstrating efficient use of funds.`,
      },
      impactStatement: {
        title: 'Community Impact & Equity Statement',
        words: '250–300',
        tokens: 850,
        prompt: `Write a 250–300 word Community Impact and Equity Statement that paints a specific, vivid picture of who benefits and how their lives improve.
${userInputs.impactMetrics ? `Impact metrics/data to include: ${userInputs.impactMetrics}` : ''}
Name the communities. Use "before and after" framing. Connect to systemic equity themes that resonate with ${grant.funder}.
Include 3–4 specific measurable impact metrics (e.g., number of households reached, average income change, number of new investors onboarded).
Close with a line about the ripple effect: how each VEDD ambassador impacts their broader network.`,
      },
      sustainability: {
        title: 'Sustainability Plan',
        words: '200–250',
        tokens: 700,
        prompt: `Write a 200–250 word Sustainability Plan explaining how VEDD's programs continue and grow after the grant period ends.
Reference: VEDD's subscription revenue model, VEDD token ecosystem, growing ambassador network self-funding capacity, diversified grant pipeline, and potential earned revenue from ambassador-led events.
Be specific about year 2 and year 3 funding projections.
Funders invest in programs with futures — reassure ${grant.funder} that their investment compounds over time.`,
      },
      conclusion: {
        title: 'Conclusion',
        words: '150–200',
        tokens: 600,
        prompt: `Write a 150–200 word Conclusion that closes the proposal with vision, gratitude, and momentum.
Don't summarize — project forward. Describe what the world looks like in 3 years if this grant is funded.
Frame this as a partnership between VEDD and ${grant.funder} — two organizations with aligned missions creating outcomes neither could achieve alone.
Express authentic appreciation for the funder's consideration.
End with a confident, forward-looking sentence that makes approving this proposal feel like joining a movement.`,
      },
    };

    const section = sectionInstructions[sectionKey] || sectionInstructions.executiveSummary;

    const content = await callAI(
      MASTER_GRANT_WRITER_SYSTEM,
      `Write the "${section.title}" section (${section.words} words) for a grant proposal from VEDD AI Trading to ${grant.funder} for "${grant.title}".

${baseContext}

SECTION INSTRUCTIONS:
${section.prompt}

CRITICAL: Write the section content only — no meta-commentary, no "here is the section," no headers other than the section title. This section must be ready to paste directly into the final proposal.`,
      section.tokens
    );
    return { content, sections: { [sectionKey]: content } };
  }

  // ── TEMPLATE MODE: Focused winning proposals by grant category ────────────
  if (mode === 'template') {
    const templateType = options?.templateType || (
      grant.grantType === 'ambassador_education' ? 'ambassador_program' :
      grant.grantType === 'community_dev' ? 'community_dev' : 'fintech_expansion'
    );

    const templateFocus: Record<string, string> = {
      ambassador_program: `
TEMPLATE FOCUS — Ambassador Education & Financial Literacy:
This proposal emphasizes VEDD's 44-day Ambassador Certification Program, the train-the-trainer multiplier model, NFT credentialing system, and the measurable ripple effect of each certified ambassador reaching 50–200 community members.
Lead with the financial literacy crisis in underserved communities. Show how VEDD's ambassador model is uniquely scalable and self-sustaining.
Key metrics to build around: ambassadors certified, community members reached per ambassador, financial literacy scores improved, new investors onboarded, inter-city expansion milestones.`,

      fintech_expansion: `
TEMPLATE FOCUS — Fintech Innovation & Technology Access:
This proposal emphasizes VEDD's full AI trading infrastructure — live multi-broker execution (MT5 + TradeLocker), the ABBA AI strategist/voice assistant, Solana blockchain integration, an AI prediction-markets engine (Kalshi/Polymarket), and copy-trading with token profit-sharing — all delivered at democratized pricing versus institutional platforms.
Lead with the technological exclusion of retail and minority investors from AI-powered financial tools. Show how VEDD closes this gap at scale across multiple asset classes (forex, crypto, prediction markets) from one platform.
Key metrics: platform users reached, trades analyzed by AI, subscription growth, cost-per-user vs. institutional alternatives, technology adoption in underserved markets.`,

      community_dev: `
TEMPLATE FOCUS — Community Economic Development & Financial Inclusion:
This proposal emphasizes VEDD's faith-based community trust networks, inter-city economic ecosystem building, minority entrepreneur financial empowerment, and long-term wealth creation in historically disinvested communities.
Lead with the racial wealth gap and the specific barriers that VEDD is dismantling. Show how VEDD's community-embedded model works where traditional fintech cannot reach.
Key metrics: household income impact, new investor accounts opened, community GDP contribution, ambassador business development outcomes, generational wealth indicators.`,
    };

    const content = await callAI(
      MASTER_GRANT_WRITER_SYSTEM,
      `Write a complete, ready-to-submit grant proposal (2,000–2,500 words) for VEDD AI Trading applying to ${grant.funder} for "${grant.title}."

${baseContext}

${templateFocus[templateType]}

PROPOSAL SECTIONS REQUIRED (all fully written, no placeholders):
1. Executive Summary (250 words) — funder-aligned opener, problem, solution, ask
2. Statement of Need (300 words) — data-backed urgency, community context
3. Organizational Background (250 words) — capacity proof, credibility, track record
4. Project Description (350 words) — Theory of Change, activities, deliverables, timeline
5. Goals & Objectives (250 words) — 4 SMART goals with evaluation method
6. Budget Narrative (200 words) — justified use of ${fundingAmt}
7. Sustainability Plan (150 words) — post-grant continuity
8. Impact Statement (200 words) — specific community outcomes
9. Conclusion (150 words) — visionary close, partnership frame

This proposal must read like a veteran wrote it — specific, compelling, funder-centric, ready to submit.`,
      4000
    );
    return { content };
  }

  return { content: '' };
}

// ─── AMBASSADOR LEAD GENERATION AI ────────────────────────────────

export async function generateSocialOutreachKit(
  platform: string,
  keywords: string,
  ambassadorName: string,
  userId?: number
): Promise<{
  hashtags: string[];
  searchQueries: string[];
  searchUrls: { label: string; url: string; description: string }[];
  dmScript: string;
  commentScript: string;
  profileKeywords: string[];
  bestTimeToPost: string;
  tips: string[];
}> {
  // Resolve API key: user's stored key → env fallback
  let resolvedApiKey = process.env.OPENAI_API_KEY;
  if (userId) {
    try {
      const { storage } = await import('./storage');
      const keys = await storage.getUserApiKeys(userId);
      const userKey = keys.find((k: any) => k.provider === 'openai' && k.isActive && k.isValid !== false);
      if (userKey?.apiKey) resolvedApiKey = userKey.apiKey;
    } catch { /* fall through to env key */ }
  }
  if (!resolvedApiKey) {
    throw new Error('No OpenAI API key available. Please add your OpenAI key in Settings → API Keys.');
  }
  const openai = getPlatformOpenAIClient(); // OpenRouter-first (was raw OpenAI → 429s)

  const encodedKeywords = encodeURIComponent(keywords);
  const firstHashtag = keywords.split(/[\s,]+/)[0]?.replace('#', '') || 'trading';

  const systemPrompt = `You are a social media lead generation expert for VEDD Trading AI — a fintech/forex/crypto trading education platform with AI signal tools, an ambassador program, and Solana token investments. You help ambassadors find and convert prospects into VEDD subscribers.`;

  const userPrompt = `Generate a complete lead generation outreach kit for ambassador "${ambassadorName}" targeting ${platform} using these keywords/interests: "${keywords}".

Return a JSON object with these exact fields:
- hashtags: string[] — 10-15 best hashtags for ${platform} matching these interests
- searchQueries: string[] — 8-10 specific search query strings to find trading/finance prospects
- searchUrls: { label: string, url: string, description: string }[] — 4-6 deep-link search URLs for ${platform}. Use these URL patterns:
  * Twitter/X: https://twitter.com/search?q={encoded_query}&f=people
  * Instagram: https://www.instagram.com/explore/tags/{hashtag}/
  * LinkedIn: https://www.linkedin.com/search/results/people/?keywords={encoded_query}
  * Facebook: https://www.facebook.com/search/people/?q={encoded_query}
  * TikTok: https://www.tiktok.com/search?q={encoded_query}
- dmScript: string — 150-200 word personalized DM template for ${platform}, referencing trading/financial freedom, signed by ${ambassadorName}. Include [NAME] placeholder.
- commentScript: string — 2-3 sentence comment to leave on target posts, curiosity-driven
- profileKeywords: string[] — 8-10 keywords to look for in bios when scanning profiles
- bestTimeToPost: string — best times to engage on ${platform} for this audience
- tips: string[] — 3-4 platform-specific tactics for finding and converting prospects on ${platform}

Pre-generate the URLs using encoded versions of: "${encodedKeywords}" and hashtag: "${firstHashtag}"`;

  const response = await openai.chat.completions.create({
    model: "gpt-4o",
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    response_format: { type: "json_object" },
    max_tokens: 2000,
  });

  const raw = response.choices[0]?.message?.content || '{}';
  try {
    return JSON.parse(raw);
  } catch {
    return {
      hashtags: [],
      searchQueries: [],
      searchUrls: [],
      dmScript: '',
      commentScript: '',
      profileKeywords: [],
      bestTimeToPost: '',
      tips: [],
    };
  }
}

export async function enrichLeadWithAI(lead: {
  firstName: string;
  bioSnippet?: string;
  platform?: string;
  answers?: Array<{ questionId: string | number; answer: string }>;
}): Promise<{
  interestLevel: string;
  approach: string;
  talkingPoints: string[];
  suggestedOpener: string;
  summary: string;
}> {
  const openai = getPlatformOpenAIClient(); // OpenRouter-first (was raw OpenAI → 429s)

  const answersText = lead.answers && lead.answers.length > 0
    ? `Quiz answers: ${lead.answers.map(a => `Q${a.questionId}: ${a.answer}`).join(', ')}`
    : 'No quiz answers provided.';

  const bioText = lead.bioSnippet ? `Bio/Profile snippet: "${lead.bioSnippet}"` : 'No bio provided.';
  const platformText = lead.platform ? `Found on: ${lead.platform}` : '';

  const prompt = `Analyze this VEDD Trading AI prospect and return a JSON assessment (max 150 words total across all fields):

Name: ${lead.firstName}
${platformText}
${bioText}
${answersText}

Return JSON with:
- interestLevel: "High" | "Medium" | "Low"
- approach: string — 1-2 sentence best outreach approach for this person
- talkingPoints: string[] — 3 key talking points based on their profile/answers
- suggestedOpener: string — a specific first message opener (1-2 sentences, natural, not salesy)
- summary: string — 1 sentence overall assessment

Base on VEDD's offerings: AI trading signals, financial education, passive income through referrals, trading community.`;

  const response = await openai.chat.completions.create({
    model: "gpt-4o",
    messages: [
      { role: "system", content: "You are a lead qualification expert for VEDD Trading AI. Be concise and actionable." },
      { role: "user", content: prompt },
    ],
    response_format: { type: "json_object" },
    max_tokens: 400,
  });

  const raw = response.choices[0]?.message?.content || '{}';
  try {
    return JSON.parse(raw);
  } catch {
    return {
      interestLevel: 'Medium',
      approach: 'Standard outreach recommended.',
      talkingPoints: ['AI trading signals', 'Financial freedom', 'Ambassador income'],
      suggestedOpener: `Hey ${lead.firstName}, noticed you're interested in trading — have you seen what AI can do for your charts?`,
      summary: 'Prospect requires manual review.',
    };
  }
}

// ─── VEDD BLOG POST GENERATOR ────────────────────────────────────────────────

function generateSlug(title: string): string {
  const base = title
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .trim()
    .substring(0, 60);
  return `${base}-${Date.now().toString(36)}`;
}

function estimateReadTime(html: string): string {
  const text = html.replace(/<[^>]+>/g, ' ');
  const wordCount = text.trim().split(/\s+/).length;
  const minutes = Math.ceil(wordCount / 200);
  return `${minutes} min read`;
}

export async function generateVeddBlogPost(topic?: string, userId?: number): Promise<{
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  category: string;
  tags: string[];
  readTime: string;
  currentEventsContext: string;
}> {
  // Use the universal failover client — works with ANY configured provider
  // (OpenAI, Groq, Google, Mistral, OpenRouter free models), not just OpenAI.
  // This is what broke blog generation for users without an OpenAI key.
  let openai: any;
  let blogModel = 'gpt-4o';
  try {
    openai = await getUniversalAIClientForUser(userId || 0);
    blogModel = (openai as any).defaultModel || 'gpt-4o';
  } catch { /* fall through to platform key below */ }
  if (!openai) {
    const apiKey = process.env.OPENAI_API_KEY || process.env.GROQ_API_KEY;
    if (!apiKey) throw new Error("No AI key configured. Add any AI key (OpenAI, Groq, or free OpenRouter) in AI Settings.");
    const isGroq = !process.env.OPENAI_API_KEY;
    openai = new OpenAI({ apiKey, ...(isGroq ? { baseURL: 'https://api.groq.com/openai/v1' } : {}), maxRetries: 4, timeout: 90000 });
    blogModel = isGroq ? 'openai/gpt-oss-120b' : 'gpt-4o';
  }

  const today = new Date().toISOString().split('T')[0];

  // Step 1: Identify current hot topics (or use provided topic)
  let chosenTopic: string;
  let currentEventsContext: string;

  if (topic) {
    chosenTopic = topic;
    currentEventsContext = `User-specified topic: ${topic}`;
  } else {
    const topicsResponse = await openai.chat.completions.create({
      model: blogModel,
      messages: [
        {
          role: "system",
          content: "You are a financial market analyst. Identify current hot topics in trading and finance based on your training data. Focus on what is trending, volatile, or widely discussed among traders right now.",
        },
        {
          role: "user",
          content: `Today is ${today}. Identify 3 current hot topics in trading/finance/crypto that traders are most interested in. Consider: ongoing market trends, economic events, interest rate decisions, crypto movements, forex volatility, gold/commodities, AI in trading, economic uncertainty, major indices performance. Return a JSON object with: { "topics": ["topic1", "topic2", "topic3"], "chosen": "the single best topic for a VEDD Trading AI blog post", "context": "1-2 sentences describing the current market context for the chosen topic" }`,
        },
      ],
      response_format: { type: "json_object" },
      // Reasoning models (Groq gpt-oss/Qwen3/etc.) spend tokens on hidden
      // reasoning before the JSON, so 300 truncated the topic selection.
      max_tokens: hasHiddenReasoningOverhead(blogModel) ? 1200 : 400,
    });

    const topicsRaw = topicsResponse.choices[0]?.message?.content || '{}';
    let topicsData: { topics?: string[]; chosen?: string; context?: string } = {};
    try {
      topicsData = JSON.parse(topicsRaw);
    } catch {
      topicsData = { chosen: "Forex market volatility and AI trading strategies", context: "Markets are experiencing significant volatility creating opportunities for disciplined traders." };
    }
    chosenTopic = topicsData.chosen || "Forex market volatility and AI trading strategies";
    currentEventsContext = topicsData.context || `Auto-selected topic based on current market conditions as of ${today}`;
  }

  // Step 2: Generate the full VEDD-branded article
  const systemPrompt = `You are the content writer for VEDD Trading AI, a faith-driven financial education platform.

VEDD BRAND VOICE:
- Brand: VEDD Trading AI (AI signal engine called "VEDD SS AI")
- Tone: Confident, empowering, faith-driven, educational — with a street-urban authenticity: direct, real, from-the-block, no fluff. Talk to the reader like you know their hustle, not like a textbook.
- Key phrases: "financial freedom", "God's timing", "discipline", "strategic", "abundance mindset", "the come-up", "getting your mind right before your money right"
- Occasionally reference scripture naturally (not forced) — e.g., Proverbs, Philippians 4:13
- Weave in Supreme Mathematics (Five Percent Nation numerology) as natural thematic language where it fits the point being made — not a rigid 9-part structure, just vocabulary and framing pulled in when it lands:
  Knowledge (1) = the base — knowing the setup, the data, yourself before you risk anything
  Wisdom (2) = applying what you know — turning knowledge into a decision
  Understanding (3) = the "aha," clarity earned after Knowledge meets Wisdom in real trades
  Culture/Freedom (4) = building your own way of moving, breaking from what's been holding you back
  Power/Refinement (5) = the strength that comes from repetition and discipline, sharpened over time
  Equality (6) = balance — risk vs. reward, work vs. rest, staying even-keeled through wins and losses
  God (7) = the highest self — the version of you that shows up disciplined every single day
  Build or Destroy (8) = every trade either builds your account/character or destroys it — there's no neutral
  Born (9) = the new you that comes out the other side of doing the work
  Cipher (0) = the full circle — the community, the exchange of game, VEDD's ecosystem itself
  Use these sparingly and naturally (one or two per article at most) — never force all ten into a single post.
- Target audience: Everyday people learning forex/crypto trading, aspiring ambassadors, side-hustle seekers
- Always tie current events back to VEDD tools: VEDD SS AI signal engine, Weekly Strategy Plan, Solana scanner, Ambassador program, 44-day trading system
- Every article ends with a CTA to join VEDD or try a free demo

CONTENT RULES:
- Length: 600-900 words
- Use HTML tags: <h2>, <h3>, <p>, <ul>/<li>, <strong>, <em>
- Use headings to break up sections
- Bold key trading terms and important phrases
- Write in second person ("you", "your trades")
- Practical, actionable advice — not just theory
- CTA at the end linking to sign up or the platform

OUTPUT: Return a JSON object with these exact fields:
{
  "title": "compelling SEO-friendly title (max 80 chars)",
  "excerpt": "2-sentence summary that hooks readers (max 200 chars)",
  "category": one of: "Trading Strategy" | "Trading Psychology" | "Technical Analysis" | "Crypto Trading" | "Forex Trading" | "Market Analysis" | "Financial Education",
  "tags": ["tag1", "tag2", "tag3", "tag4"],
  "content": "full HTML article content"
}`;

  const articleResponse = await openai.chat.completions.create({
    model: blogModel,
    messages: [
      { role: "system", content: systemPrompt },
      {
        role: "user",
        content: `Write a VEDD Trading AI blog post about: ${chosenTopic}\n\nMarket context: ${currentEventsContext}\n\nMake it timely, relevant to current market conditions, and show how VEDD's tools help traders navigate these conditions. Include practical takeaways.`,
      },
    ],
    response_format: { type: "json_object" },
    // A 600-900 word HTML article wrapped in JSON needs real headroom — 1800
    // truncated the JSON mid-article, which failed JSON.parse and fell back to a
    // tiny stub (the "articles aren't full" bug). Reasoning models need even more
    // since they burn tokens on hidden reasoning before emitting the article.
    max_tokens: hasHiddenReasoningOverhead(blogModel) ? 6000 : 4000,
  });

  const articleRaw = articleResponse.choices[0]?.message?.content || '{}';
  // Surface truncation instead of silently shipping a stub.
  if (articleResponse.choices[0]?.finish_reason === 'length') {
    console.warn('[Blog] Article generation hit the token limit — output may be truncated; consider raising max_tokens.');
  }
  let articleData: {
    title?: string;
    excerpt?: string;
    category?: string;
    tags?: string[];
    content?: string;
  } = {};

  try {
    articleData = JSON.parse(articleRaw);
  } catch {
    articleData = {
      title: `Market Insight: ${chosenTopic}`,
      excerpt: "VEDD Trading AI brings you the latest market analysis to help you trade with confidence and precision.",
      category: "Market Analysis",
      tags: ["Trading", "VEDD", "Market Analysis"],
      content: `<p>Markets are moving. Are you positioned to take advantage? With VEDD Trading AI, you have the tools, signals, and community to make informed decisions every day.</p><p><a href="/auth">Join VEDD today and start your journey to financial freedom.</a></p>`,
    };
  }

  const title = articleData.title || `Trading Insight: ${chosenTopic}`;
  const content = articleData.content || '';

  return {
    title,
    slug: generateSlug(title),
    excerpt: articleData.excerpt || `Discover how ${chosenTopic} creates opportunities for disciplined traders using VEDD's AI-powered tools.`,
    content,
    category: articleData.category || "Trading Strategy",
    tags: articleData.tags || ["Trading", "VEDD", "Market Analysis"],
    readTime: estimateReadTime(content),
    currentEventsContext,
  };
}

// ─── AI Reel Script Generator ────────────────────────────────────────────────
// Writes a short hook/body/CTA reel script + a matching social caption + a
// scene prompt for the Replicate video model, all from one topic string.
// Mirrors generateVeddBlogPost's client/provider fallback but with a much
// shorter, punchier output tuned for a 5-6s vertical clip.
export async function generateReelScript(topic: string, userId?: number, format?: string, styleNote?: string): Promise<{
  hook: string;
  script: string[];
  caption: string;
  videoPrompt: string;
}> {
  let openai: any;
  let model = 'gpt-4o';
  try {
    openai = await getUniversalAIClientForUser(userId || 0);
    model = (openai as any).defaultModel || 'gpt-4o';
  } catch { /* fall through to platform key below */ }
  if (!openai) {
    const apiKey = process.env.OPENAI_API_KEY || process.env.GROQ_API_KEY;
    if (!apiKey) throw new Error("No AI key configured. Add any AI key (OpenAI, Groq, or free OpenRouter) in AI Settings.");
    const isGroq = !process.env.OPENAI_API_KEY;
    openai = new OpenAI({ apiKey, ...(isGroq ? { baseURL: 'https://api.groq.com/openai/v1' } : {}), maxRetries: 4, timeout: 90000 });
    model = isGroq ? 'openai/gpt-oss-120b' : 'gpt-4o';
  }

  const systemPrompt = `You write short-form social reel scripts for VEDD Trading AI, a faith-driven financial education platform (brand voice: confident, empowering, street-urban authentic, no fluff — talk to the reader like you know their hustle).

The reel clip itself is only 5-6 seconds of AI-generated video, so the script is a voiceover/on-screen-text script meant to be read over that clip plus following text cards — it does not need to match the clip's runtime exactly.

Return a JSON object with these exact fields:
{
  "hook": "one punchy opening line (max 100 chars) that stops the scroll",
  "script": ["3-5 short lines/beats after the hook, building to a CTA to join VEDD"],
  "caption": "a social caption for the post (2-4 sentences, includes a CTA to veddbuild.xyz, no hashtags — those get added separately)",
  "videoPrompt": "a vivid, concrete visual SCENE (1-2 sentences) for an AI video generator, staying FAITHFUL to the topic above — describe the setting, subject and mood only. Do NOT describe film style, grain, color grade or camera settings (those are applied automatically). No text overlays, captions, signage, logos or readable words. If the scene includes people, they are young Black people in contemporary streetwear in an authentic inner-city/urban setting."
}`;

  // Ad formats: extra structure layered over the base reel writer. The
  // caption closer for 'got-milk' is also enforced after generation below.
  const FORMAT_INSTRUCTIONS: Record<string, string> = {
    'product-ad': `FORMAT — PRODUCT AD (direct response):
- The hook names a painful trading problem as a question or a blunt statement.
- Beats: (1) the problem up close, (2) the presenter pulls out their phone / turns to their screen where a candlestick chart is being analyzed for them, (3) what the VEDD AI Trading Vault does with that chart, in plain words, (4) the call to action: start free at veddbuild.com.
- The videoPrompt scene is a product-demo moment: the presenter in frame, phone or chart screen beside them, energy like showing a friend something that works.
- No income or profit promises, no win-rate claims.`,
    'got-milk': `FORMAT — "GOT MILK?"-STYLE PARODY AD:
- Playful 90s TV-spot energy. The hook is a relatable stuck moment for a trader (missed the entry, ten charts open, analysis paralysis) played for comedy, never mocking the viewer.
- Beats: the frustration builds, then the turn — the presenter looks straight at the camera, holds up their phone, deadpan. The final script line is the closer: "got VEDD?"
- The caption MUST end with the exact closer: got VEDD?
- The videoPrompt scene matches the stuck moment, then the turn to camera.
- No income or profit promises — the joke is the situation, never the money.`,
  };
  const withFormat = format && FORMAT_INSTRUCTIONS[format] ? `${systemPrompt}\n\n${FORMAT_INSTRUCTIONS[format]}` : systemPrompt;
  // Sync styles (services/sync-ads.ts): adapt a proven ad's STRUCTURE —
  // its hook pattern, beats, setting and CTA shape — never its words,
  // claims, footage or numbers.
  const system = styleNote?.trim()
    ? `${withFormat}\n\nADAPT THIS PROVEN AD STRUCTURE — copy the shape only, written for VEDD in the brand voice above:\n${styleNote.trim().slice(0, 900)}`
    : withFormat;

  const response = await openai.chat.completions.create({
    model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: `Write a VEDD reel script about: ${topic}` },
    ],
    response_format: { type: "json_object" },
    max_tokens: 700,
  });

  const raw = response.choices[0]?.message?.content || '{}';
  let data: { hook?: string; script?: string[]; caption?: string; videoPrompt?: string } = {};
  try {
    data = JSON.parse(raw);
  } catch {
    data = {};
  }

  // The Got Milk?-style format always lands its closer, even if the model
  // forgot it: the caption ends with "got VEDD?".
  if (format === 'got-milk' && data.caption && !/got vedd\?\s*$/i.test(data.caption.trim())) {
    data.caption = `${data.caption.trim()} got VEDD?`;
  }

  return {
    hook: data.hook || `Stop scrolling — this is about ${topic}.`,
    script: Array.isArray(data.script) && data.script.length > 0 ? data.script : [
      `Here's what most traders get wrong about ${topic}.`,
      `VEDD's AI signal engine keeps you disciplined when the charts get emotional.`,
      `Build your vault before this window closes.`,
    ],
    caption: data.caption || `${topic} — here's how VEDD's AI keeps traders disciplined through it. Start free at veddbuild.com.`,
    videoPrompt: data.videoPrompt || `Inner-city scene evoking "${topic}": a young person in contemporary streetwear in a moody urban interior, lit by one warm gold light source, holding a phone that glows with a rising green chart, quiet and contemplative`,
  };
}

// ─── Slide Carousel Script Generator ─────────────────────────────────────────
// Writes a multi-slide explainer/informational carousel (e.g. "how to set
// up your MT5 connection", "how the AI signal engine works") — one short
// heading + body per slide, plus a scene prompt per slide for the shared
// image-generation service to render as that slide's background.
export async function generateSlideCarouselScript(topic: string, slideCount: number, userId?: number, context?: string): Promise<{
  title: string;
  caption: string;
  slides: { heading: string; body: string; imagePrompt: string; visual: LessonVisual }[];
}> {
  let openai: any;
  let model = 'gpt-4o';
  try {
    openai = await getUniversalAIClientForUser(userId || 0);
    model = (openai as any).defaultModel || 'gpt-4o';
  } catch { /* fall through to platform key below */ }
  if (!openai) {
    const apiKey = process.env.OPENAI_API_KEY || process.env.GROQ_API_KEY;
    if (!apiKey) throw new Error("No AI key configured. Add any AI key (OpenAI, Groq, or free OpenRouter) in AI Settings.");
    const isGroq = !process.env.OPENAI_API_KEY;
    openai = new OpenAI({ apiKey, ...(isGroq ? { baseURL: 'https://api.groq.com/openai/v1' } : {}), maxRetries: 4, timeout: 90000 });
    model = isGroq ? 'openai/gpt-oss-120b' : 'gpt-4o';
  }

  const systemPrompt = `You write slide carousels for VEDD Trading AI, a faith-driven financial education platform (brand voice: confident, empowering, street-urban authentic, no fluff — talk to the reader like you know their hustle). Write them in the style of top Instagram finance/motivation pages like @wealth and @entrepreneursonig: each slide is ONE bold declarative statement that could stand alone as a quote card — short, punchy, scroll-stopping. Not paragraphs, not lecture notes.

Return a JSON object with these exact fields:
{
  "title": "short title for the whole carousel (max 60 chars)",
  "caption": "a social caption for the post introducing the carousel (2-4 sentences), includes a CTA to veddbuild.xyz, no hashtags",
  "slides": [
    {
      "heading": "the slide's BIG bold statement (max 60 chars) — one punchy declarative line, e.g. 'Most traders lose to their own emotions.' or 'Step 1: Connect your broker.'",
      "body": "one short supporting line (max 100 chars) — sharpens or proves the heading, never repeats it",
      "imagePrompt": "a vivid, concrete visual scene description (1 sentence) for an AI image generator to render as this slide's dark, moody background. Dark/cinematic tones only. No text overlays, no logos, no UI screenshots. If the scene includes people, they should be Black, Brown, or Indigenous people of color in contemporary urban/hip-hop-inspired style (streetwear, sneakers, fitted caps), with smartphones and modern tech woven in naturally — this reflects VEDD's inner-city audience, not a generic stock-photo cast.",
      "visual": {
        "imageId": "REQUIRED when this slide's subject is in the picture library — the ACTUAL picture of the subject (real candlestick pattern / chart pattern / indicator drawing), one of: ${SUBJECT_IMAGE_IDS.join(' | ')}. Omit only when no library picture matches the subject.",
        "type": "REQUIRED subject diagram type, one of: ${CAROUSEL_VISUAL_TYPES.join(' | ')}",
        "heading": "what the picture teaches, naming the EXACT subject of THIS slide (max 60 chars)",
        "caption": "street-language 'what to see' line explaining the diagram (max 140 chars)",
        "items": [
          { "label": "short diagram label naming a real part of the subject (max 32 chars)", "note": "what that part does, plain words (max 70 chars)", "value": "optional number/percent for split/dials/gauge only" }
        ],
        "center": "optional hub label for cycle/network only (max 18 chars)"
      }
    }
  ]
}

VISUAL RULE (locked): EVERY slide must carry a "visual" — an image OF the subject, not just words explaining it. When the subject is in the picture library, set visual.imageId to that exact picture (a slide about the doji gets the actual doji candles; "candlestick types" means one DIFFERENT real pattern per slide — doji, hammer, engulfing, shooting star... — never the same chart repeated). Otherwise pick the diagram type that matches the slide's subject (chart for levels/candles, guardrail for risk/discipline, dials for position size, flow for steps, contrast for vs/mistakes, cycle for journal/review loops, anatomy for parts of a thing, funnel for filtering/leads, layers for security, network for community, scale for supply/demand, split for budgets/allocations, gauge for sentiment/scores, timeline for stages over time). 2-5 items, every label a real part of THIS slide's subject — never generic filler, never the same diagram sequence repeated slide after slide. No slide ships text-only.

Write exactly ${slideCount} slides, in logical order (slide 1 is a hook that stops the scroll, the last slide is always a CTA to join VEDD).`;

  const response = await openai.chat.completions.create({
    model,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: `Write a VEDD slide carousel about: ${topic}${context ? `\n\n${context}` : ''}` },
    ],
    response_format: { type: "json_object" },
    max_tokens: 2600,
  });

  const raw = response.choices[0]?.message?.content || '{}';
  let data: { title?: string; caption?: string; slides?: { heading?: string; body?: string; imagePrompt?: string; visual?: unknown }[] } = {};
  try {
    data = JSON.parse(raw);
  } catch {
    data = {};
  }

  const fallbackSlides = Array.from({ length: slideCount }, (_, i) => ({
    heading: i === 0 ? `Let's talk about ${topic}` : i === slideCount - 1 ? 'Start free today' : `Step ${i}`,
    body: i === slideCount - 1 ? 'Join VEDD and put this to work in your own account.' : `Here's what you need to know about ${topic}.`,
    imagePrompt: `A clean, modern trading desk scene, warm natural light, cinematic depth of field`,
  }));

  const rawSlides = Array.isArray(data.slides) && data.slides.length > 0
    ? data.slides.slice(0, slideCount).map((s, i) => ({
        heading: s.heading || fallbackSlides[i]?.heading || `Step ${i + 1}`,
        body: s.body || fallbackSlides[i]?.body || '',
        imagePrompt: s.imagePrompt || fallbackSlides[i]?.imagePrompt || 'A clean, modern trading desk scene, warm natural light',
        visual: s.visual,
      }))
    : fallbackSlides;
  // No text-only slides: AI visual validated, else keyword-mapped
  // subject diagram derived from the slide's own copy.
  const slides = rawSlides.map((s, i) => ensureSlideVisual(s, topic, i, rawSlides.length));

  return {
    title: data.title || `How ${topic} Works`,
    caption: data.caption || `Here's exactly how ${topic} works on VEDD — swipe through, then start free at veddbuild.xyz.`,
    slides,
  };
}

// ─── Daily Devotional Generator ──────────────────────────────────────────────

export async function generateDailyDevotional(date: string): Promise<{
  title: string;
  theme: string;
  scripture: string;
  scriptureText: string;
  reflection: string;
  prayerPoints: string[];
  affirmation: string;
  tradingTieIn: string;
}> {
  // Use the universal failover client — same fix already applied to blog
  // generation (generateVeddBlogPost above): a raw `new OpenAI(...)` client
  // silently fails whenever OPENAI_API_KEY is missing/invalid/rate-limited,
  // which meant every single devotional call fell into the catch block
  // below and returned identical static content — every day looked the same.
  let client: any;
  try {
    client = await getUniversalAIClientForUser(0);
  } catch { /* fall through to platform key below */ }
  if (!client) {
    const apiKey = process.env.OPENAI_API_KEY || process.env.GROQ_API_KEY;
    if (apiKey) {
      const isGroq = !process.env.OPENAI_API_KEY;
      client = new OpenAI({ apiKey, ...(isGroq ? { baseURL: 'https://api.groq.com/openai/v1' } : {}), maxRetries: 4, timeout: 90000 });
    }
  }
  const devotionalModel = (client as any)?.defaultModel || 'gpt-4o-mini';

  const systemPrompt = `You are the VEDD Trading AI spiritual coach. VEDD is a faith-based, community-driven fintech and trading AI platform built around mindset, discipline, and excellence. Our ambassador network spans cities worldwide. Our values: faith, resilience, discipline, community, generosity, and excellence in trading.

Generate a daily devotional for ambassadors and users that:
1. Ties Christian/faith-based scripture to trading mindset and financial discipline
2. Speaks to our inter-city ambassador community building vision
3. Is motivational, grounded, and practical
4. Connects spiritual growth with professional growth in trading/finance
5. Encourages community and collaboration between ambassadors

Return ONLY valid JSON, no markdown, no extra text.`;

  const userPrompt = `Generate a daily devotional for ${date}. Return JSON with exactly these fields:
{
  "title": "Compelling devotional title (max 10 words)",
  "theme": "One-word or short theme (e.g. 'Discipline', 'Community', 'Excellence', 'Patience', 'Vision')",
  "scripture": "Book Chapter:Verse reference (e.g. 'Proverbs 16:3')",
  "scriptureText": "The full scripture verse text",
  "reflection": "A 3-4 paragraph devotional reflection (300-400 words) connecting the scripture to trading mindset, financial discipline, and the ambassador community mission. Write in second person ('you'). Mention VEDD's mission of building inter-city ambassador communities.",
  "prayerPoints": ["Prayer point 1", "Prayer point 2", "Prayer point 3", "Prayer point 4"],
  "affirmation": "A powerful one-sentence daily affirmation the ambassador/user can speak aloud. Start with 'I am' or 'Today I'.",
  "tradingTieIn": "2-3 sentences specifically connecting today's scripture theme to trading discipline, risk management, patience in the markets, or the mindset needed to succeed as a VEDD trader/ambassador."
}`;

  try {
    if (!client) throw new Error('No AI provider configured (add an AI key in AI Settings)');
    const response = await client.chat.completions.create({
      model: devotionalModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.8,
      max_tokens: 1200,
      response_format: { type: 'json_object' },
    });

    const raw = response.choices[0]?.message?.content || '{}';
    const data = JSON.parse(raw);

    return {
      title: data.title || `Daily Devotional — ${date}`,
      theme: data.theme || 'Excellence',
      scripture: data.scripture || 'Philippians 4:13',
      scriptureText: data.scriptureText || 'I can do all things through Christ who strengthens me.',
      reflection: data.reflection || 'Today, embrace the discipline that separates great traders from average ones.',
      prayerPoints: Array.isArray(data.prayerPoints) ? data.prayerPoints : ['Clarity in decisions', 'Strength in discipline', 'Unity in community', 'Wisdom in trading'],
      affirmation: data.affirmation || 'I am disciplined, focused, and aligned with excellence today.',
      tradingTieIn: data.tradingTieIn || 'Faith-based discipline applies directly to the markets — patience, trust in your system, and community accountability all drive long-term trading success.',
    };
  } catch (err) {
    console.error('[devotional] AI generation failed, using rotating static fallback:', err);
    // Even on total AI failure, rotate through 7 distinct devotionals keyed
    // by day-of-week rather than returning byte-identical content every
    // time — this was the visible symptom of the bug above (a raw OpenAI
    // client silently failing meant this branch ran every single day).
    const FALLBACKS = [
      { theme: 'Faith', scripture: 'Proverbs 16:3', scriptureText: 'Commit to the LORD whatever you do, and he will establish your plans.', reflection: 'Every trade you place, every analysis you run, every ambassador you recruit — all of it flows from a foundation of discipline and purpose. When you commit your work to God, you trade not from fear or greed, but from a place of peace and clarity. The markets will fluctuate, but your foundation does not have to.', prayerPoints: ['For clarity in decision-making', 'For patience in volatile markets', 'For unity among VEDD ambassadors', 'For financial breakthrough in our community'], affirmation: 'I am disciplined, focused, and committed to excellence in every trade and every relationship.', tradingTieIn: 'Committing your trading plan to a higher purpose removes emotional noise from your decisions. When you follow your system with faith and discipline, you trade with confidence regardless of market conditions.' },
      { theme: 'Patience', scripture: 'James 1:4', scriptureText: 'Let perseverance finish its work so that you may be mature and complete, not lacking anything.', reflection: 'The trader who exits a winning system too early, or abandons a strategy after one losing week, never gives perseverance the chance to finish its work. Maturity in trading — and in life — comes from staying the course through the parts that test you, not just the parts that reward you instantly.', prayerPoints: ['For endurance through drawdowns', 'For trust in a proven process', 'For a community that holds each other accountable', 'For steady, compounding growth'], affirmation: 'Today I trust the process and let perseverance finish its work in me.', tradingTieIn: 'Every profitable system has losing streaks built into its math. Patience is not passive — it is the active decision to let your edge play out over enough trades to matter.' },
      { theme: 'Community', scripture: 'Ecclesiastes 4:9-10', scriptureText: 'Two are better than one, because they have a good return for their labor. If either of them falls down, one can help the other up.', reflection: 'No ambassador builds alone. The trader isolated from community makes decisions in an echo chamber — fear and greed with no one to check them. VEDD was built on the belief that shared discipline, shared wins, and shared accountability produce a return no individual can match alone.', prayerPoints: ['For ambassadors who lift each other up', 'For humility to ask for help', 'For generosity in sharing what works', 'For a community that grows together'], affirmation: 'Today I show up for my community, and I let my community show up for me.', tradingTieIn: 'Sharing your trade journal, your wins, and your losses with a community keeps you honest in a way that trading alone never will.' },
      { theme: 'Excellence', scripture: 'Colossians 3:23', scriptureText: 'Whatever you do, work at it with all your heart, as working for the Lord, not for men.', reflection: 'Excellence in trading is not about being right every time — it is about the quality of your process regardless of outcome. A well-executed losing trade, following your rules to the letter, is excellence. A lucky winning trade taken outside your system is not. Work your process with your whole heart, and let the results follow.', prayerPoints: ['For discipline in following your own rules', 'For integrity when no one is watching your trades', 'For excellence that does not depend on outcome', 'For a legacy built on process, not luck'], affirmation: 'Today I trade my process with excellence, and I let the results take care of themselves.', tradingTieIn: 'A trader who journals every trade, honors every stop loss, and reviews every week regardless of P&L is practicing excellence — and that is what compounds over years.' },
      { theme: 'Wisdom', scripture: 'Proverbs 4:7', scriptureText: 'The beginning of wisdom is this: Get wisdom. Though it cost all you have, get understanding.', reflection: 'Every dollar spent on education, every hour spent studying charts and reviewing losing trades, is an investment in wisdom that compounds far beyond any single trade. The ambassadors who last in this business are the ones who never stop being students of the market and of themselves.', prayerPoints: ['For a teachable spirit', 'For wisdom to know when to act and when to wait', 'For discernment between signal and noise', 'For growth that outlasts any one trade'], affirmation: 'Today I choose to learn, even from my losses, and I let wisdom guide my next decision.', tradingTieIn: 'The market is the most honest teacher there is — it will show you exactly where your discipline breaks down, if you are humble enough to look.' },
      { theme: 'Resilience', scripture: 'Romans 5:3-4', scriptureText: 'We also glory in our sufferings, because we know that suffering produces perseverance; perseverance, character; and character, hope.', reflection: 'Every trader has a drawdown story. What separates the ones who make it from the ones who quit is not the absence of losing streaks — it is what those losing streaks build in them. Let this season, whatever it looks like in your account, build character rather than despair.', prayerPoints: ['For hope in the middle of a drawdown', 'For character built through hard seasons', 'For the strength to keep showing up', 'For a testimony that helps the next ambassador'], affirmation: 'Today I choose resilience, and I trust that this season is building something in me that a shortcut never could.', tradingTieIn: 'Risk management exists precisely so a losing streak builds your character instead of ending your account — protect your capital so you live to apply the lesson.' },
      { theme: 'Generosity', scripture: '2 Corinthians 9:6', scriptureText: 'Whoever sows sparingly will also reap sparingly, and whoever sows generously will also reap generously.', reflection: 'The ambassadors who share their signals, their knowledge, and their referral links generously are the ones who see the community — and their own results — grow fastest. Generosity is not just a spiritual principle here; it is the literal growth engine of this platform.', prayerPoints: ['For a generous spirit toward new ambassadors', 'For willingness to share what took you years to learn', 'For a harvest that matches your sowing', 'For a community defined by giving, not just taking'], affirmation: 'Today I sow generously into my community, trusting the harvest that generosity produces.', tradingTieIn: 'Every ambassador who mentors a new trader, or shares an honest losing trade instead of only wins, sows into the credibility of this entire community.' },
    ];
    const idx = new Date(date).getDay(); // 0=Sunday..6=Saturday, stable per calendar date
    const f = FALLBACKS[idx] ?? FALLBACKS[0];
    return {
      title: `Daily Devotional — ${f.theme}`,
      theme: f.theme,
      scripture: f.scripture,
      scriptureText: f.scriptureText,
      reflection: f.reflection,
      prayerPoints: f.prayerPoints,
      affirmation: f.affirmation,
      tradingTieIn: f.tradingTieIn,
    };
  }
}

// ─── WORKFORCE ACADEMY — AI Curriculum Generator ─────────────────────────────

export async function generateWorkforceCurriculum(params: {
  title: string;
  category: string;
  targetAudience: string;
  difficulty: string;
  estimatedMinutes: number;
  objectives: string;
  grantTags: string[];
  userId?: number;
}): Promise<{
  overview: string;
  objectives: string[];
  modules: { title: string; duration: string; content: string }[];
  assessmentQuestions: { question: string; options: string[]; correct: number; explanation: string }[];
  grantAlignment: string;
  instructorNotes: string;
}> {
  const client = await getUniversalAIClientForUser(params.userId || 0).catch(() => null);

  const systemPrompt = `You are an expert workforce development curriculum designer for VEDDBUILD — an AI trading education and community finance platform. VEDD serves underrepresented communities, offering AI literacy, digital skills, financial planning, and trading education aligned with DOL WIOA, NSF AI Workforce, SBA, CDFI Fund, and EDA grant programs. All curricula must be inclusive, practical, and measurable for grant reporting.`;

  const userPrompt = `Design a complete workforce training curriculum with these parameters:

Title: ${params.title}
Category: ${params.category}
Target Audience: ${params.targetAudience}
Difficulty: ${params.difficulty}
Estimated Duration: ${params.estimatedMinutes} minutes
Learning Objectives: ${params.objectives}
Grant Alignment: ${params.grantTags.join(', ')}

Return a JSON object with exactly this structure:
{
  "overview": "2-3 sentence course overview",
  "objectives": ["measurable learning objective 1", "objective 2", "objective 3", "objective 4"],
  "modules": [
    { "title": "Module 1 title", "duration": "X minutes", "content": "Detailed module description and key topics covered" },
    { "title": "Module 2 title", "duration": "X minutes", "content": "..." }
  ],
  "assessmentQuestions": [
    { "question": "Question text", "options": ["A", "B", "C", "D"], "correct": 0, "explanation": "Why this answer is correct" }
  ],
  "grantAlignment": "Explanation of how this curriculum aligns with specified grant programs and their workforce development goals",
  "instructorNotes": "Facilitation tips, differentiation strategies for diverse learners, and accommodations for underserved populations"
}

Create 4-6 modules and 5 assessment questions. Make objectives measurable (Bloom's taxonomy verbs). Ensure content is practical and immediately applicable.`;

  try {
    const aiClient = client || getPlatformOpenAIClient(); // OpenRouter-first (was raw OpenAI → 429s)
    const response = await (aiClient as any).chat.completions.create({
      model: "gpt-4o-mini",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt }
      ],
      response_format: { type: "json_object" },
      temperature: 0.7,
    });

    const content = response.choices[0].message.content;
    return JSON.parse(content || "{}");
  } catch (err) {
    console.error("generateWorkforceCurriculum error:", err);
    // Fallback structure
    return {
      overview: `${params.title} is a ${params.difficulty}-level course designed to build ${params.category.replace(/_/g, ' ')} skills for ${params.targetAudience} learners.`,
      objectives: [
        `Define key concepts in ${params.category.replace(/_/g, ' ')}`,
        `Apply learned skills to real-world scenarios`,
        `Demonstrate competency through practical exercises`,
        `Connect skills to career and financial opportunities`,
      ],
      modules: [
        { title: "Introduction & Foundations", duration: `${Math.floor(params.estimatedMinutes * 0.2)} minutes`, content: "Course overview, learning expectations, and foundational concepts." },
        { title: "Core Concepts", duration: `${Math.floor(params.estimatedMinutes * 0.3)} minutes`, content: "Deep dive into primary subject matter with examples and case studies." },
        { title: "Practical Application", duration: `${Math.floor(params.estimatedMinutes * 0.3)} minutes`, content: "Hands-on exercises and real-world application of learned concepts." },
        { title: "Assessment & Next Steps", duration: `${Math.floor(params.estimatedMinutes * 0.2)} minutes`, content: "Knowledge check, certificate preparation, and career pathway guidance." },
      ],
      assessmentQuestions: [
        { question: "Which best describes the primary goal of this course?", options: ["Build technical skills", "Develop financial literacy", "Improve career readiness", "All of the above"], correct: 3, explanation: "This course addresses all three areas as part of VEDD's holistic workforce development approach." }
      ],
      grantAlignment: `This curriculum aligns with ${params.grantTags.join(' and ')} grant requirements for workforce development, skills training, and community economic empowerment.`,
      instructorNotes: "Accommodate diverse learning styles with visual aids, real-world examples, and peer discussion. Provide additional support resources for participants with limited prior exposure to digital tools.",
    };
  }
}

// ─── ORB Breakout — SS AI Bot 2nd Confirmation ───────────────────────────────

interface ORBAnalysisParams {
  symbol: string;
  orbHigh: number;
  orbLow: number;
  orbRange: number;
  orbRangePct: number;
  currentPrice: number;
  preMarketBias: "bullish" | "bearish" | "neutral";
  phase: string;
  pattern?: string;
  breakoutCandle?: string;
  tradeDirection?: "LONG" | "SHORT";
}

interface ORBAnalysisResult {
  score: number;
  verdict: string;
  checks: { label: string; pass: boolean; note: string }[];
  note: string;
}

export async function analyzeORBSignal(params: ORBAnalysisParams): Promise<ORBAnalysisResult> {
  // Determine optimal range thresholds per instrument type
  // Canonicalised: SP500 / SPX500 / SPX all resolve to US500, so the S&P
  // gets the index range thresholds whichever name the broker/config uses
  // (the raw list had SPX500 only — SP500 and US500 fell to forex bands).
  const isIndex = ["US30", "NAS100", "US500", "UK100", "DAX40"].includes(canonicalIndexSymbol(params.symbol));
  const isCommodity = ["XAUUSD", "XAGUSD", "USOIL"].includes(params.symbol.toUpperCase());

  let rangeMinPct = 0.10;
  let rangeMaxPct = 2.5;
  if (isIndex) { rangeMinPct = 0.08; rangeMaxPct = 1.5; }
  if (isCommodity) { rangeMinPct = 0.10; rangeMaxPct = 1.2; }

  const rangeOk = params.orbRangePct >= rangeMinPct && params.orbRangePct <= rangeMaxPct;

  // Check time window
  const now = new Date();
  const utc = now.getTime() + now.getTimezoneOffset() * 60000;
  const est = new Date(utc + -5 * 3600000);
  const h = est.getHours(); const m = est.getMinutes();
  const totalMin = h * 60 + m;
  const peakWindowStart = 9 * 60 + 45;
  const peakWindowEnd = 11 * 60 + 30;
  const extWindowEnd = 14 * 60;
  const inPeakWindow = totalMin >= peakWindowStart && totalMin <= peakWindowEnd;
  const inExtWindow = totalMin > peakWindowEnd && totalMin <= extWindowEnd;

  const isBreakout = params.phase.includes("BREAKOUT");
  const isRetest   = params.phase.includes("RETEST");
  const hasPattern = !!(params.pattern && params.pattern !== "" && params.pattern !== "None detected yet");
  const biasMatches = (
    (params.tradeDirection === "LONG"  && params.preMarketBias !== "bearish") ||
    (params.tradeDirection === "SHORT" && params.preMarketBias !== "bullish") ||
    params.preMarketBias === "neutral"
  );

  const systemPrompt = `You are the VEDD SS AI Bot — a professional institutional-grade ORB (Opening Range Breakout) trade analyzer.
You specialize in the 9:30 AM NYSE open strategy: 15-min opening range, 6-minute breakout confirmation, retest entry.
You are objective, data-driven, and always prioritize risk management over trade frequency.
Respond ONLY with valid JSON. No extra text.`;

  const userPrompt = `Analyze this ORB setup and provide a second confirmation score.

INSTRUMENT: ${params.symbol}
ORB HIGH: ${params.orbHigh}
ORB LOW: ${params.orbLow}
ORB RANGE: ${params.orbRange} (${params.orbRangePct.toFixed(2)}% of price)
CURRENT PRICE: ${params.currentPrice}
PHASE: ${params.phase}
TRADE DIRECTION: ${params.tradeDirection || "Not determined"}
PRE-MARKET BIAS: ${params.preMarketBias}
BREAKOUT CANDLE TF: ${params.breakoutCandle || "6min"}
CANDLESTICK PATTERN ON RETEST: ${params.pattern || "None observed"}
CURRENT EST TIME: ${h}:${m.toString().padStart(2,"0")}

CONTEXT:
- Range quality: ${rangeOk ? "GOOD (within ideal range)" : `CONCERN — ${params.orbRangePct.toFixed(2)}% is ${params.orbRangePct < rangeMinPct ? "too narrow (false break risk)" : "too wide (risk too large)"}`}
- Time window: ${inPeakWindow ? "PEAK (9:45–11:30 AM)" : inExtWindow ? "EXTENDED (marginal)" : "OUTSIDE WINDOW"}
- Bias alignment: ${biasMatches ? "ALIGNED" : "CONFLICTING with trade direction"}

Evaluate these 6 checks and score the overall setup 0-100:
1. ORB Range Quality — Is ${params.orbRangePct.toFixed(2)}% within optimal parameters for ${params.symbol}?
2. Breakout Candle Strength — Was the breakout on a ${params.breakoutCandle || "6min"} full-body close? Rate strength.
3. Retest Validity — Is price respecting the broken ORB level as new support/resistance? Phase is "${params.phase}".
4. Pattern Confirmation — Is "${params.pattern || "none"}" a valid pattern for a ${params.tradeDirection || "directional"} retest entry?
5. Trading Window — ${inPeakWindow ? "In peak window" : inExtWindow ? "Extended window" : "Outside standard window"} — rate timing quality.
6. Pre-Market Bias Alignment — ${params.preMarketBias} bias with ${params.tradeDirection || "unknown"} direction trade.

SCORING:
- 80–100: High confidence, all major criteria met
- 60–79: Marginal, proceed with reduced size
- 0–59: Pass — one or more critical criteria failed

Respond with this exact JSON structure:
{
  "score": <number 0-100>,
  "verdict": "<TAKE TRADE | MARGINAL — CAUTION | PASS — SKIP THIS>",
  "checks": [
    { "label": "ORB Range Quality", "pass": <boolean>, "note": "<specific note about this setup>" },
    { "label": "Breakout Candle Strength", "pass": <boolean>, "note": "<specific note>" },
    { "label": "Retest Validity", "pass": <boolean>, "note": "<specific note>" },
    { "label": "Pattern Confirmation", "pass": <boolean>, "note": "<specific note>" },
    { "label": "Trading Window", "pass": <boolean>, "note": "<specific note>" },
    { "label": "Pre-Market Bias Alignment", "pass": <boolean>, "note": "<specific note>" }
  ],
  "note": "<2-3 sentence SS AI Bot summary — specific to this exact setup, mention the symbol, key level, and what to watch for on the retest>"
}`;

  try {
    const client = getPlatformOpenAIClient(); // OpenRouter-first (was raw OpenAI → 429s)
    const completion = await client.chat.completions.create({
      model: "gpt-4o-mini",
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      response_format: { type: "json_object" },
      temperature: 0.3,
      max_tokens: 800,
    });

    const result = JSON.parse(completion.choices[0].message.content || "{}");
    return {
      score: Math.max(0, Math.min(100, result.score || 0)),
      verdict: result.verdict || "PASS — SKIP THIS",
      checks: result.checks || [],
      note: result.note || "",
    };
  } catch {
    // Fallback: rule-based scoring without AI
    const checks = [
      { label: "ORB Range Quality",        pass: rangeOk,        note: rangeOk ? `${params.orbRangePct.toFixed(2)}% is within optimal parameters` : `${params.orbRangePct.toFixed(2)}% is outside the ideal range — skip` },
      { label: "Breakout Candle Strength", pass: isBreakout || isRetest, note: isRetest ? "Price has broken out and is retesting — breakout confirmed" : isBreakout ? "Breakout detected, waiting for retest" : "No confirmed breakout yet" },
      { label: "Retest Validity",          pass: isRetest,       note: isRetest ? "Price is at the retest zone — entry condition met" : "Wait for price to pull back to ORB level" },
      { label: "Pattern Confirmation",     pass: hasPattern,     note: hasPattern ? `${params.pattern} detected on retest — valid confirmation` : "No candlestick pattern detected yet — wait for confirmation candle" },
      { label: "Trading Window",           pass: inPeakWindow || inExtWindow, note: inPeakWindow ? "In peak ORB window (9:45–11:30 AM)" : inExtWindow ? "Extended window — valid but lower probability" : "Outside trading window — wait for next session" },
      { label: "Pre-Market Bias Alignment",pass: biasMatches,   note: biasMatches ? `${params.preMarketBias} bias aligns with ${params.tradeDirection} direction` : "Bias conflicts with trade direction — proceed with caution" },
    ];
    const passing = checks.filter(c => c.pass).length;
    const score = Math.round((passing / 6) * 100);
    return {
      score,
      verdict: score >= 80 ? "TAKE TRADE" : score >= 60 ? "MARGINAL — CAUTION" : "PASS — SKIP THIS",
      checks,
      note: `Rule-based analysis (AI unavailable): ${passing}/6 checks passed. ${score >= 80 ? "Setup meets criteria — enter on retest with pattern confirmation." : score >= 60 ? "Marginal setup — consider half size or wait for stronger confirmation." : "Critical criteria not met — skip this setup."}`,
    };
  }
}

