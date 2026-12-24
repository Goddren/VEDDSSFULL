import { sessionForHour, sameSession } from '../utils/session';
import { loopTick } from '../crash-heartbeat';
import { recordProcessError } from '../process-guards';
import { trailBrainOn, trailBrainConsult, trailBrainDecide, noteTrailBrainFxGoverned, logTrailBrainDecision } from './trail-brain';
import { lookupPairKnowledge } from '../utils/pair-key';
import { marketDataService } from '../market-data/service';
import { logGuard, recordBlockedTrade } from './guard-events';
import { holidayFenceState } from './holiday-fence';
import { maybeFxGuardPaperExplore, classifyMtfWhy, mtfEntryVerdict, h4BiasExpired } from './fx-guard-explore';
import { getGateCalibrationOverridesFor, resolveGateThresholds } from './gate-calibration';
import { recordShadow, resolveShadows, getShadowSessionStat, SHADOW_WEIGHT, shouldShadowFxBlock, type FxBrainBlockRule } from './brain-shadow';
import { getPacePlan, paceWindowFor, pacePromptSection, computePacePlan } from './goal-pace';
import { getAiLevelSync } from './ai-level';
import { scoreFxPair, fxDecisionMode, fxRulesShadowOn, fxRulesMinScore, type RulesScore } from './fx-rules-score';
import { aiBudgetDegradeEnabled, isBudgetRefusalError, AI_BUDGET_DEGRADED_MODE, AI_BUDGET_DEGRADED_REASON, FX_ENGINE_DEGRADED_ACTIVITY } from './ai-budget-degrade';
import { mt5RiskPctSizingEnabled, resolveRiskPercentPerTrade, computeRiskPctLot, riskPctSizingLogLine, type RiskPctLotResult } from './mt5-risk-sizing';
import { computeConsistency, consistencyDaysFromHistory, consistencyHaltVerdict } from './consistency-math';
import { propTradingDayKey, todayPropTradingDayKey } from './prop-trading-day';
import { scoreHeadlineMood, getSentimentBrief, formatSentimentBriefLine, formatSentimentCrashWarning } from './sentiment-brief';
import { executeMT5SignalOnTradeLocker, warmTradeLockerConnection, getTLAccountValue, getOrCreateService as getTradeLockerService, setUsdJpyRate } from '../tradelocker';
import { refreshTlAfterTrade } from './tradelocker-sync';
import { computeAllAdvancedIndicators, type CandleData } from '../indicators';
import { storage } from '../storage';
import { newsService } from '../news-service';
import { getPipSize, getPipValue, setFxRate } from '../utils/pipUtils';
import { toEpochSeconds } from '../utils/candleNormalize';
import { indexSymbolVariants, INDEX_SYMBOL_ALIASES } from '../utils/symbolAliases';
import { getTLRisk } from './tl-risk-settings';
import { detectBOSCHOCH, detectWyckoff, type BOSCHOCHResult, type WyckoffResult } from '../utils/smcUtils';
import { getPremiumDiscountContext } from '../utils/ictMacroUtils';
import { buildTransitionMatrix } from './markov-chain';
import { computeBreakoutScore } from '../utils/breakoutEngine';
import { db } from '../db';
import { sql } from 'drizzle-orm';


// ── Halt-blocks-orders-only (Dec 15, 2026) ────────────────────────────────
// A consistency halt (or soft daily-loss halt) used to early-return the
// whole scan chain: no scanning, no shadow grading, no brain learning,
// feed silent until UTC midnight. The halt's job is to stop NEW TRADES,
// not to stop learning. Now the scan runs end to end — market data,
// shadow recording/resolution, brain grading, position management —
// and processDecision refuses OPEN_TRADE at the order gate (shadow-
// recording the turned-away setup). Hard halts are unchanged: daily
// loss limit / profit target / max drawdown still emergency-stop and
// flatten (status 'stopped', so no scan runs at all).
// Kill switch FX_HALT_LEARNING=off restores the old early return.
export function fxHaltLearningOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.FX_HALT_LEARNING !== 'off';
}
export interface FxTradingHaltState {
  tradingHalted: boolean;
  /** True while halted-but-scanning: orders blocked, learning running. */
  haltedButLearning: boolean;
  reason: string | null;
}
export function fxTradingHaltState(state: any): FxTradingHaltState {
  const profit = !!state?.dailyProfitHalted;
  const loss = !!state?.dailyLossHalted;
  const tradingHalted = profit || loss;
  return {
    tradingHalted,
    haltedButLearning: tradingHalted && state?.status === 'running' && fxHaltLearningOn(),
    reason: !tradingHalted ? null
      : profit && loss ? 'daily profit + daily loss halts active'
      : profit ? 'daily profit / consistency halt active'
      : 'daily loss halt active',
  };
}

interface HTFBiasData {
  trend: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  bosChoch: BOSCHOCHResult;
  premiumDiscount: { zone: 'PREMIUM' | 'DISCOUNT' | 'EQUILIBRIUM'; aligns: boolean; description: string };
  wyckoff: WyckoffResult;
}

interface VolumeMetrics {
  currentVolume: number;
  avgVolume: number;
  relativeVolume: number;
  volumeTrend: 'surging' | 'above_average' | 'average' | 'below_average' | 'dry';
  volumeSpikes: number;
  isHighActivity: boolean;
}

export function computeVolumeMetrics(bars: Array<{ volume: number }>): VolumeMetrics {
  if (!bars || bars.length < 5) {
    return { currentVolume: 0, avgVolume: 0, relativeVolume: 0, volumeTrend: 'below_average', volumeSpikes: 0, isHighActivity: false };
  }

  const volumes = bars.map(b => b.volume);
  const currentVolume = volumes[volumes.length - 1] || 0;
  const avgVolume = volumes.reduce((a, b) => a + b, 0) / volumes.length;
  const relativeVolume = avgVolume > 0 ? Math.round((currentVolume / avgVolume) * 100) / 100 : 1;

  const stdDev = Math.sqrt(volumes.reduce((sum, v) => sum + Math.pow(v - avgVolume, 2), 0) / volumes.length);
  const spikeThreshold = avgVolume + 2 * stdDev;
  const volumeSpikes = volumes.filter(v => v > spikeThreshold).length;

  const recentAvg = volumes.slice(-5).reduce((a, b) => a + b, 0) / 5;
  const olderAvg = volumes.slice(0, -5).reduce((a, b) => a + b, 0) / Math.max(volumes.length - 5, 1);
  const volumeRatio = olderAvg > 0 ? recentAvg / olderAvg : 1;

  let volumeTrend: VolumeMetrics['volumeTrend'] = 'average';
  if (relativeVolume >= 2.0 || volumeRatio >= 1.8) volumeTrend = 'surging';
  else if (relativeVolume >= 1.3) volumeTrend = 'above_average';
  else if (relativeVolume <= 0.5) volumeTrend = 'dry';
  else if (relativeVolume <= 0.7) volumeTrend = 'below_average';

  return {
    currentVolume,
    avgVolume: Math.round(avgVolume),
    relativeVolume,
    volumeTrend,
    volumeSpikes,
    isHighActivity: relativeVolume >= 1.3,
  };
}

interface NewsContext {
  headlines: string[];
  economicEvents: string[];
  highImpactSoon: boolean;
  // Same blackout verdict as highImpactSoon EXCEPT the major-release
  // post-release component uses the shortened ORB window (see
  // newsBlackoutVerdicts). Consumed only by GATE 1 for ORB-originated
  // decisions; every other consumer keeps using highImpactSoon, so the
  // shared context is never weakened for non-ORB decisions.
  highImpactSoonOrb: boolean;
  marketSentiment: string;
  tradingWindowWarning: string | null;
  // Daily sentiment brief (sentiment-brief.ts): the shared one-line brief
  // for this scan's AI context — Fear & Greed, the BTC/ETH/SOL tape, the
  // crash flag, today's high-impact events. Context only, never a gate;
  // null/absent when the brief is off (SENTIMENT_BRIEF=off) or carries
  // nothing usable, and the prompt then renders exactly as before.
  sentimentBriefLine?: string | null;
  // ISO time of the most recent ALREADY-RELEASED high-impact event in the
  // calendar window, when one exists. news_fade measures "minutes since the
  // print" from this — stamping Date.now() on every scan while the blackout
  // was active made the fade window open 5–30 min after the blackout LIFTED
  // (95–120 min after a major print) instead of after the print itself.
  lastEventAt?: string | null;
}

// ── Major-release tier for the news blackout ─────────────────────────────────
// The standard high-impact blackout in fetchNewsContext() runs from 2h before
// a release until 5 min after it. On CPI day Nov 10, 2026 the trades that
// passed every gate bled in the POST-print chop — the gate reopened while the
// market was still whipping. Major releases (CPI, NFP, FOMC, GDP, retail
// sales) therefore get a much longer post-release blackout: entries stay
// blocked until NEWS_MAJOR_POST_MINUTES after the print (default 90).
// Tunables (no deploy needed): NEWS_MAJOR_POST_MINUTES=<minutes>;
// NEWS_WIDEN=off restores the exact pre-change behavior (5-min post window
// for every high-impact event).
const MAJOR_RELEASE_KEYWORDS = [
  'cpi', 'consumer price',           // CPI / Consumer Price Index (any currency)
  'nonfarm', 'non-farm', 'non farm', // Nonfarm Payrolls / NFP
  'fomc', 'federal funds',           // FOMC decisions / minutes / Fed funds rate
  'gross domestic product', 'gdp',   // GDP
  'retail sales',                    // Retail sales
];

function isMajorNewsRelease(eventName: string): boolean {
  const name = (eventName || '').toLowerCase();
  if (!name) return false;
  // ADP's employment preview is not the NFP print itself — never major-tier.
  if (name.includes('adp')) return false;
  return MAJOR_RELEASE_KEYWORDS.some(k => name.includes(k));
}

function newsWidenEnabled(): boolean {
  return process.env.NEWS_WIDEN !== 'off';
}

function newsMajorPostMinutes(): number {
  const raw = parseInt(process.env.NEWS_MAJOR_POST_MINUTES || '', 10);
  if (isNaN(raw)) return 90;
  return Math.min(1440, Math.max(0, raw));
}

// ── ORB exception to the major-release post window ───────────────────────────
// The 90-min major-release blackout eats ORB's first 30 min on 8:30 AM ET
// print mornings (gate held until 10:00 AM ET) and its entire afternoon
// window on FOMC days. ORB-originated entries (the autonomous orb_breakout
// lane, and sniper / prop_firm_sniper decisions carrying the ORB marker) are
// time-critical retest trades, so for major releases THEY get a shorter
// post-release window: NEWS_MAJOR_POST_MINUTES_ORB (default 30). Everything
// else about the gate is identical — the 2h PRE-release window and the 5-min
// post window for non-major high-impact events apply to ORB entries too.
// Kill switch: ORB_NEWS_SHORTEN=off restores the uniform standard window.
function newsOrbShortenEnabled(): boolean {
  return process.env.ORB_NEWS_SHORTEN !== 'off';
}

function newsMajorPostMinutesOrb(): number {
  if (!newsOrbShortenEnabled()) return newsMajorPostMinutes();
  const raw = parseInt(process.env.NEWS_MAJOR_POST_MINUTES_ORB || '', 10);
  if (isNaN(raw)) return 30;
  return Math.min(1440, Math.max(0, raw));
}

/**
 * Blackout verdicts for ONE calendar event, standard vs ORB-originated.
 * diffMs = eventTime − now (negative once the release has printed).
 * Pure apart from env reads; opts override for tests.
 */
export function newsBlackoutVerdicts(
  diffMs: number,
  eventName: string,
  opts?: { widenEnabled?: boolean; majorPostMin?: number; orbPostMin?: number },
): { standard: boolean; orb: boolean } {
  const twoHoursMs = 2 * 60 * 60 * 1000;
  const widen = opts?.widenEnabled ?? newsWidenEnabled();
  const major = widen && isMajorNewsRelease(eventName);
  const stdPostMin = major ? (opts?.majorPostMin ?? newsMajorPostMinutes()) : 5;
  const orbPostMin = major ? (opts?.orbPostMin ?? newsMajorPostMinutesOrb()) : 5;
  return {
    standard: diffMs > -stdPostMin * 60000 && diffMs < twoHoursMs,
    orb: diffMs > -orbPostMin * 60000 && diffMs < twoHoursMs,
  };
}

/** Is this decision ORB-originated (autonomous ORB lane or a marked sniper-ORB entry)? */
export function isOrbOriginDecision(decision: any): boolean {
  const s = String(decision?.strategy || '').toLowerCase();
  if (s === 'orb_breakout') return true;
  // The ORB marker only counts on the sniper labels the ORB path produces.
  return decision?.orbSetup === true && (s === 'sniper' || s === 'prop_firm_sniper');
}

/**
 * GATE 1 verdict for a decision against a news context. ORB-originated
 * decisions use the ORB verdict (shortened major-release post window) when
 * the context carries one; all other decisions use the standard verdict.
 */
export function newsGateBlocks(newsCtx: NewsContext | undefined | null, orbOrigin: boolean): boolean {
  if (!newsCtx) return false;
  if (orbOrigin && typeof newsCtx.highImpactSoonOrb === 'boolean') return newsCtx.highImpactSoonOrb;
  return newsCtx.highImpactSoon === true;
}

/**
 * Parse an economic-calendar event time to epoch ms.
 *
 * Finnhub's /calendar/economic returns `time` as a FULL datetime —
 * "2026-11-10 08:30:00" (UTC, space-separated) or ISO "2026-11-10T08:30:00".
 * The original parse split on ':' and read an hour out of "2026-11-10 08",
 * got NaN, and silently skipped EVERY high-impact event — the standard,
 * major-release (90-min) and ORB (30-min) blackouts never engaged against
 * the real feed. Bare "HH:MM" (a legacy/fallback shape) is still accepted
 * and pinned to today UTC. Returns null when nothing parseable is there.
 */
export function parseNewsEventTime(time: unknown, nowMs: number = Date.now()): number | null {
  const s = String(time ?? '').trim();
  if (!s) return null;
  const hm = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (hm) {
    const h = Number(hm[1]), m = Number(hm[2]), sec = Number(hm[3] || 0);
    if (h > 23 || m > 59 || sec > 59) return null;
    const d = new Date(nowMs);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), h, m, sec);
  }
  // Full datetime. Finnhub stamps UTC with no offset marker — append Z when
  // the string carries no offset of its own so Date.parse doesn't read it
  // as server-local time.
  const iso = s.includes('T') ? s : s.replace(' ', 'T');
  const hasOffset = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(iso);
  const t = Date.parse(hasOffset ? iso : `${iso}Z`);
  return Number.isFinite(t) ? t : null;
}

async function fetchNewsContext(pairs: string[]): Promise<NewsContext> {
  const context: NewsContext = {
    headlines: [],
    economicEvents: [],
    highImpactSoon: false,
    highImpactSoonOrb: false,
    marketSentiment: 'neutral',
    tradingWindowWarning: null,
    lastEventAt: null,
  };

  try {
    if (!newsService.isInitialized()) {
      newsService.initialize();
    }

    const [marketNews, calendar] = await Promise.all([
      newsService.fetchMarketNews('forex').catch(() => []),
      newsService.fetchEconomicCalendar(1).catch(() => []),
    ]);

    if (marketNews && marketNews.length > 0) {
      context.headlines = marketNews.slice(0, 8).map((n: any) => n.headline);

      // The word-count itself lives in sentiment-brief.ts (shared with
      // the daily brief so every engine reads the same mood); the
      // counting is unchanged — first 10 headlines, 2-headline margin.
      context.marketSentiment = scoreHeadlineMood(marketNews.map((n: any) => n.headline || ''));
    }

    if (calendar && calendar.length > 0) {
      const now = Date.now();

      const relevantCurrencies = new Set<string>();
      for (const pair of pairs) {
        relevantCurrencies.add(pair.substring(0, 3));
        relevantCurrencies.add(pair.substring(3, 6));
      }

      for (const event of calendar) {
        const eventCurrency = (event.currency || '').toUpperCase();
        const isRelevant = relevantCurrencies.has(eventCurrency) || eventCurrency === 'USD';
        if (!isRelevant && event.impact !== 'high') continue;

        const eventStr = `[${event.impact?.toUpperCase() || 'LOW'}] ${event.country || ''} ${event.event || ''} (${event.time || 'TBD'})${event.forecast ? ` F:${event.forecast}` : ''}${event.previous ? ` P:${event.previous}` : ''}`;
        context.economicEvents.push(eventStr);

        if (event.impact === 'high') {
          // Parse the event's REAL datetime (see parseNewsEventTime — the
          // old HH:MM-only parse NaN'd on Finnhub's full-datetime format
          // and silently disabled every blackout). The event's own date is
          // used, so tomorrow's early prints get their pre-release window.
          const eventMs = parseNewsEventTime(event.time, now);
          if (eventMs != null) {
            const diff = eventMs - now;
            if (diff <= 0 && (!context.lastEventAt || eventMs > Date.parse(context.lastEventAt))) {
              context.lastEventAt = new Date(eventMs).toISOString();
            }
            // Post-release window: 5 min for a standard high-impact event;
            // major releases (CPI/NFP/FOMC/GDP/retail sales) stay blacked
            // out for newsMajorPostMinutes() — post-print chop protection.
            // The ORB verdict is computed alongside (same pre-release
            // window; only the major-release POST window is shorter) and
            // only GATE 1 reads it, only for ORB-originated decisions.
            const verdicts = newsBlackoutVerdicts(diff, event.event || '');
            if (verdicts.orb) context.highImpactSoonOrb = true;
            if (verdicts.standard) {
              const major = newsWidenEnabled() && isMajorNewsRelease(event.event || '');
              const majorPostMin = newsMajorPostMinutes();
              context.highImpactSoon = true;
              const minsAway = Math.round(diff / 60000);
              if (major && minsAway < 0) {
                context.tradingWindowWarning = `MAJOR RELEASE EXTENDED BLACKOUT: ${event.event} (${eventCurrency}) released ${-minsAway} min ago — no new entries until ${majorPostMin} min after the print (post-print chop protection).`;
              } else {
                context.tradingWindowWarning = `HIGH IMPACT EVENT ${minsAway > 0 ? `in ${minsAway} minutes` : 'HAPPENING NOW'}: ${event.event} (${eventCurrency}). Consider widening stops or avoiding new entries for affected pairs.`;
              }
            }
          }
        }
      }
      context.economicEvents = context.economicEvents.slice(0, 12);
    }
  } catch (err) {
    console.log('News context fetch error (non-fatal):', (err as any)?.message);
  }

  return context;
}

interface LiveEngineConfig {
  userId: number;
  scanIntervalMs: number;
  pairs: string[];
  strategyMode: string;
  maxOpenTrades: number;
  riskPerTrade: number;
  minConfidence: number;
  maxLotSize: number;
  enablePositionManagement: boolean;
  trailingStopEnabled: boolean;
  trailingStopATRMultiplier: number;
  trailMethod: 'staged_volume' | 'chandelier' | 'r_multiple' | 'swing_structure' | 'parabolic_sar' | 'none' | 'fixed_pip' | 'profit_lock' | 'stepped_fixed';
  weeklyProfitTarget: number;
  accountBalance: number;
  enableCompounding: boolean;
  baseLotSize: number;
  propFirmMode: boolean;
  propFirmDailyDrawdownLimit: number;
  // Prop firm challenge enhancements
  challengeSessionFilterEnabled: boolean; // only trade London-NY overlap (13:00-17:00 UTC)
  consistencyEnforcementEnabled: boolean; // reduce risk on days where consistency is at risk
  consistencyMinProfitableDays: number;   // required profitable days in period (e.g. 10 for Earn2Trade)
  consistencyPeriodDays: number;          // total days in the period (e.g. 15)
  maxDailyProfitPctOfTotal: number;       // FTMO-style consistency rule: no single day's profit may exceed this % of total challenge profit (0 = disabled)
  // Deep Reasoning Mode: runs a Bull case -> Bear case -> Veteran-Judge debate
  // (reasoning model) before confirming a trade, instead of the single fast
  // GPT-4o pass. Higher conviction, higher cost/latency — opt-in.
  deepReasoningMode: boolean;
  // Acceleration features
  adaptiveScanInterval: boolean;
  enablePyramiding: boolean;
  useKellyCriterion: boolean;
  brainLearningMode: boolean;
  drawdownShieldThreshold: number;
  // Safety
  dailyLossLimit: number;
  // Loss-protection circuit breakers (0 = disabled). maxDailyLossPct halts NEW
  // trades once today's realized+floating P&L is down this % of balance;
  // maxDrawdownPct halts once equity falls this % below its running peak;
  // maxRiskPerTradePct RESIZES any single trade so its stop-out loss can't
  // exceed this % of balance (the direct guard against one oversized trade);
  // maxLot is an absolute per-trade lot ceiling; autoFlattenOnBreach also
  // closes open positions when a breaker trips (default off — closes real money).
  maxDailyLossPct: number;
  maxDrawdownPct: number;
  maxRiskPerTradePct: number;
  maxLot: number;
  // MT5 risk-% sizing target (Chris, Nov 27, 2026): when MT5_RISK_PCT_SIZING
  // is on, MT5 trades are sized to risk exactly this % of equity per trade,
  // computed from the trade's stop distance (see services/mt5-risk-sizing.ts)
  // — replacing the AI/base-lot chain and the Learning Mode 0.01 lock.
  // Distinct from maxRiskPerTradePct above, which remains a resize CAP.
  riskPercentPerTrade: number;
  autoFlattenOnBreach: boolean;
  // Deterministic reversal exit: close an open position when a strong opposing
  // trend forms (DI cross against it + ADX strength), instead of waiting for the
  // AI to notice the direction change. Protects winners/scratches from round-
  // tripping into a full loss. Default on.
  reversalExitEnabled: boolean;
  // 2026-11-05: in-app toggles (were Render-only env vars).
  goalPaceEnabled: boolean;      // Goal Pace Agent steers pair/session choice
  // Goal Pace lot modes (ported from the MT5 Goal Intelligence, 2026-11-05).
  // Boost applies ONLY to TradeLocker accounts with consistency OFF, only on
  // FOCUS windows while behind, and never past maxRiskPerTradePct. When the
  // week's goal is reached every account is trimmed to 0.75x (lock-in).
  goalPaceLotBoost: boolean;
  goalPaceMaxBoost: number;      // ceiling for the boost, e.g. 1.5
  // AI Path Control (Goal Pacing tab). Persisted here so a deploy keeps it.
  aiPathControl?: { enabled: boolean; pathType?: string; pairs?: string[]; lotMultiplier?: number } | null;
  brainShadowEnabled: boolean;   // blend shadow outcomes into brain session blocks (BRAIN_SHADOW_WEIGHT)
  stopHoldUntilR: number;        // AI/trail may not tighten a stop until the trade is this many R in profit (0 = off)
  profitLockEnabled: boolean;    // from +1R, engine trails the TL stop to lock half the open profit
  reversalSensitivity: number; // 2-5: how many of the 5 reversal confluences must align to auto-exit (default 3)
  dailyProfitTarget: number;                   // stop trading when daily gain % hits this (0 = disabled)
  maxDailyTrades: number;                      // hard daily trade cap across all pairs (0 = unlimited)
  // Per-pair daily limit. 'ai' = the engine's own cap (maxOpenTrades executed
  // fills per pair per day, unchanged behaviour). 'fixed' = a user-set number of
  // trade SIGNALS per pair per day (one signal fanned out to several accounts
  // counts once), with optional per-pair overrides.
  pairDailyLimitMode: 'ai' | 'fixed';
  maxTradesPerPairPerDay: number;
  pairDailyLimitOverrides: Record<string, number>;
  directionFilter: 'buy_only' | 'sell_only' | 'both'; // restrict signal direction (global)
  pairDirectionOverrides: Record<string, 'buy_only' | 'sell_only' | 'both'>; // per-pair overrides
  pairLotOverrides: Record<string, number>; // per-pair hard lot cap (0 = use engine default)
  // Settings lock: when true, engine never auto-adjusts risk, lots, or pairs — user config is final
  lockSettings: boolean;
  // Strategy lock: when true, only the selected strategyMode fires (no signal mixing)
  singleStrategyMode: boolean;
  // Multiple trades per strategy per day: false = once per strategy per day max
  allowMultipleTrades: boolean;
  // ORB Autonomous mode: fire 9:30 AM opening range breakout trades autonomously
  enableORBAutonomous: boolean;
  // Sniper ORB: feed today's opening-range state into sniper / prop_firm_sniper
  // decisions (AI prompt context + rules-score confluence) so sniper entries can
  // fire on ORB breakout+retest setups under the sniper label. Kill switch:
  // SNIPER_ORB=off. Shares the once-per-pair-per-day marker with the lane above.
  enableSniperORB: boolean;
  // Composite Autonomous mode: fire trades directly from Markov×Polymarket (crypto only)
  enableCompositeAutonomous: boolean;
  compositeMinEdgeScore: number; // 0-100, default 72 — minimum edge score to fire autonomous trade
  // AI cost control
  aiMode: 'full' | 'economy' | 'rule_based';
  // R-Multiple: pip buffer above entry at 1R stage
  breakevenBufferPips: number;
  // Extended trail config
  trailFixedPips: number;        // fixed_pip + stepped_fixed: pip distance from price peak to SL
  trailStepPips: number;         // stepped_fixed: minimum pip improvement before SL moves
  trailProfitLockPct: number;    // profit_lock: % of peak profit to lock in (0-100)
  trailActivationPips: number;   // all server-side methods: don't activate trail until X pips in profit
  trailSarInitialAF: number;     // parabolic_sar: starting acceleration factor (default 0.02)
  trailSarMaxAF: number;         // parabolic_sar: maximum acceleration factor (default 0.20)
  // Volatile pair risk cap mode:
  // 'risk_scaled' = engine enforces 1.5% account risk cap on Gold/BTC/indices (default, prevents blowouts)
  // 'user_only'   = no engine override — user's lot size setting is used as-is, no cap applied
  volatileCapMode: 'risk_scaled' | 'user_only';
  // Proportional copying: each TL account gets a lot size proportional to its own balance
  // relative to the reference (MT5/primary) account balance.
  // 'proportional' = acctLot = (tlAcctBalance / referenceBalance) × baseLot
  // 'multiplier'   = acctLot = baseLot × tlConn.lotMultiplier (old fixed behaviour)
  copyMode: 'proportional' | 'multiplier';
  // Trading mode: controls whether the server AI, EA, or both are active.
  // 'server_ai' — only the VEDD server engine fires trades (recommended)
  // 'ea_only'   — engine scan runs but won't fire; user relies on MT5 EA
  // 'both'      — server AI + MT5 EA both trade simultaneously (advanced)
  tradingMode: 'server_ai' | 'ea_only' | 'both';
}

interface LiveActivity {
  id: string;
  timestamp: string;
  type: 'scan' | 'signal' | 'trade_open' | 'trade_close' | 'position_update' | 'error' | 'info' | 'ai_decision';
  symbol?: string;
  direction?: string;
  message: string;
  details?: any;
  confidence?: number;
}

export interface PendingMT5Signal {
  id: string;
  timestamp: string;
  symbol: string;
  direction: 'BUY' | 'SELL';
  action: 'OPEN' | 'CLOSE' | 'MODIFY' | 'CLOSE_ALL';
  lotSize: number;
  entryPrice: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  confidence: number;
  reason: string;
  holdTime: string;
  strategy: string;
  confluences: string[];
  status: 'pending' | 'executed' | 'rejected' | 'expired';
  modifyAction?: string;
  positionId?: string | null;
  orderType?: 'market' | 'stop_entry' | 'limit_entry';
}

// ── Per-symbol guardrails (parity with the options + futures engines) ───────
// The FX engine already had a 4h per-symbol cooldown for LIVE trades, but the
// paper path returned before that check, so paper entries stacked (61 opened,
// incl. 6 USDJPY in 40 min). These constants drive a unified gate applied to
// BOTH paper and live before entry.
const FX_MAX_OPEN_PER_SYMBOL = 3;              // max concurrent open positions per symbol
const FX_SYMBOL_COOLDOWN_MS = 240 * 60 * 1000; // 4h min gap between entries on the same symbol

// Legacy flat queue kept for backwards-compat reads (alias = 'default')
// All writes go through broadcastMT5Signal() which fans out to per-alias queues.
const mt5AccountQueues: Record<number, Record<string, PendingMT5Signal[]>> = {};

// Registry of connected MT5 terminals: mt5AccountRegistry[userId][alias]
export interface MT5AccountInfo {
  alias: string;
  label: string;
  accountNumber: string;
  lastSeen: number;        // Date.now() ms
  receiveSignals: boolean; // whether this terminal should receive AI signals
}
const mt5AccountRegistry: Record<number, Record<string, MT5AccountInfo>> = {};

/** Push a signal to all registered alias queues (or 'default' if none registered). */
export function broadcastMT5Signal(userId: number, signal: PendingMT5Signal): void {
  // Trading mode gate: 'ea_only' means the server AI never fires trade signals.
  const mode = engineStates[userId]?.config?.tradingMode ?? 'server_ai';
  if (mode === 'ea_only' && signal.action === 'OPEN') {
    addActivity(userId, { type: 'info', message: `🤖 EA-Only mode: server AI signal for ${signal.symbol} suppressed — EA trades only. Switch to "Server AI" mode to enable server signals.` });
    return;
  }
  if (!mt5AccountQueues[userId]) mt5AccountQueues[userId] = {};
  const registry = mt5AccountRegistry[userId] || {};
  const activeAliases = Object.entries(registry)
    .filter(([, info]) => info.receiveSignals)
    .map(([alias]) => alias);
  const targets = activeAliases.length > 0 ? activeAliases : ['default'];
  for (const alias of targets) {
    if (!mt5AccountQueues[userId][alias]) mt5AccountQueues[userId][alias] = [];
    mt5AccountQueues[userId][alias].push({ ...signal });
    if (mt5AccountQueues[userId][alias].length > 200) {
      mt5AccountQueues[userId][alias] = mt5AccountQueues[userId][alias].slice(-100);
    }
  }
}

// ---------------------------------------------------------------------------
// MT5 Account registry helpers (exported for routes.ts)
// ---------------------------------------------------------------------------
export function registerMT5Account(
  userId: number,
  alias: string,
  info: { label?: string; accountNumber?: string; receiveSignals?: boolean }
): MT5AccountInfo {
  if (!mt5AccountRegistry[userId]) mt5AccountRegistry[userId] = {};
  const existing = mt5AccountRegistry[userId][alias];
  const updated: MT5AccountInfo = {
    alias,
    label: info.label ?? existing?.label ?? alias,
    accountNumber: info.accountNumber ?? existing?.accountNumber ?? '',
    lastSeen: Date.now(),
    receiveSignals: info.receiveSignals ?? existing?.receiveSignals ?? true,
  };
  mt5AccountRegistry[userId][alias] = updated;
  return updated;
}

export function heartbeatMT5Account(userId: number, alias: string): boolean {
  if (!mt5AccountRegistry[userId]?.[alias]) return false;
  mt5AccountRegistry[userId][alias].lastSeen = Date.now();
  return true;
}

export function getMT5Accounts(userId: number): MT5AccountInfo[] {
  const registry = mt5AccountRegistry[userId] || {};
  const now = Date.now();
  // Mark stale (> 3 min since last heartbeat)
  return Object.values(registry).map(a => ({ ...a, online: now - a.lastSeen < 3 * 60 * 1000 }));
}

export function setMT5AccountReceiveSignals(userId: number, alias: string, receive: boolean): boolean {
  if (!mt5AccountRegistry[userId]?.[alias]) return false;
  mt5AccountRegistry[userId][alias].receiveSignals = receive;
  return true;
}

interface GoalTracker {
  weeklyTarget: number;
  startBalance: number;
  currentProfit: number;
  progressPercent: number;
  weekStartedAt: string;
  dailyPnL: Record<string, number>;
  wins: number;
  losses: number;
  winRate: number;
  consecutiveWins: number;
  consecutiveLosses: number;
  bestTrade: { symbol: string; profit: number; strategy: string } | null;
  worstTrade: { symbol: string; profit: number; strategy: string } | null;
  strategyBreakdown: Record<string, { trades: number; wins: number; pnl: number }>;
  sessionBreakdown: Record<string, { trades: number; wins: number; pnl: number }>;
  symbolBreakdown: Record<string, { trades: number; wins: number; losses: number; pnl: number; bestTrade: number; worstTrade: number }>;
  pairStrategyBreakdown: Record<string, { trades: number; wins: number; losses: number; pnl: number }>;
  compoundMultiplier: number;
  currentPhase: 'warming_up' | 'building' | 'accelerating' | 'cruising' | 'pushing' | 'target_reached';
  phasePlan: string;
  kellyStats: Record<string, { wins: number; losses: number; totalRR: number }>;
}

interface PyramidEntry {
  positionId: string;
  entryPrice: number;
  direction: string;
  symbol: string;
  lotSize: number;
  pyramidCount: number;
}

interface EngineState {
  status: 'stopped' | 'running' | 'paused';
  startedAt: string | null;
  config: LiveEngineConfig;
  scanCount: number;
  signalsGenerated: number;
  tradesExecuted: number;
  /** Trades opened today — resets at UTC midnight. Enforces maxDailyTrades. */
  tradesOpenedToday: number;
  tradesOpenedTodayDate: string; // YYYY-MM-DD UTC
  tradesFailed: number;
  positionsManaged: number;
  lastScanAt: string | null;
  lastSignalAt: string | null;
  currentlyScanning: boolean;
  activityLog: LiveActivity[];
  openPositionCount: number;
  pnlSession: number;
  marketSnapshot: Record<string, { price: number; change: number; trend: string; rsi: number; atr: number; updatedAt: string; adx?: number; plusDI?: number; minusDI?: number; volumeTrend?: string; relativeVolume?: number; lastConfirmedCandle?: { open: number; close: number } | null }>;
  goalTracker: GoalTracker;
  modelLocked: boolean;
  asiaRangeHigh: Record<string, number>;
  asiaRangeLow: Record<string, number>;
  asiaRangeDate: string | null;
  lastHighImpactNewsAt: string | null;
  // Acceleration features
  strategyPerformanceWeights: Record<string, number>;
  sessionHighWatermark: number;
  drawdownShieldActive: boolean;
  openPyramidPositions: Record<string, PyramidEntry>;
  lastFridayClose: Record<string, number>;
  lastIndicatorSnapshot: Record<string, any>;
  lastTriggerAt: Record<string, number>;
  pnlToday: number;
  dailyLossHalted: boolean;
  dailyLossHaltedAt: string | null;
  dailyProfitHalted: boolean;
  dailyProfitHaltedAt: string | null;
  /** Dec 15 halt-learning surface (plain names: serializer strips _*). */
  tradingHalted?: boolean;
  haltedButLearning?: boolean;
  tradingHaltReason?: string | null;
  consistencyMath?: Record<string, any> | null;
  // Consistency tracking: date → daily P&L for the current challenge period
  challengeDailyPnL: Record<string, number>;
  // Session filter: true when blocked outside London-NY overlap
  sessionFilterBlocked: boolean;
  tradesSinceLastLearn: number;
  positionTrailState: Record<string, { highestHigh: number; lowestLow: number; sar: number; ep: number; af: number; bullish: boolean }>;
  aiResponseCache: Record<string, { ts: number; price: number; response: any }>;
  htfBiasCache: Record<string, HTFBiasData>;
  // Post-loss same-direction lock: { [symbol]: { direction: 'BUY'|'SELL'; lockedUntil: number } }
  // After a loss on a pair, the same direction is blocked for 45 min unless 85%+ confidence + surging volume
  pairDirectionLock: Record<string, { direction: string; lockedUntil: number; lossCount: number }>;
  /** Last time a Composite Autonomous trade fired per crypto pair (ms timestamp) */
  compositeLastFiredAt: Record<string, number>;
  /** ORB Autonomous: tracks which pairs already traded today — value = YYYY-MM-DD */
  orbDailyFired: Record<string, string>;
  /** Single strategy + once-per-day: key = "YYYY-MM-DD_strategyKey", value = true once fired */
  strategyDailyFired: Record<string, boolean>;
  /** Autonomous mind state — updated after every trade and every 5 scans */
  mindState: {
    sessionWins: number;
    sessionLosses: number;
    sessionConsecutiveLosses: number;
    sessionConsecutiveWins: number;
    sessionWinRate: number;          // rolling session win rate 0–1
    coolOffUntil: number;            // ms timestamp — no scans until this passes
    adaptedConfidenceFloor: number;  // engine-adjusted min confidence (overrides config)
    softBlockedPairs: Record<string, { until: number; reason: string }>;  // pairs throttled by engine
    blockedStrategies: Set<string>;  // strategies blocked by COLD weight gate
    pairSessionWins: Record<string, number>;
    pairSessionLosses: Record<string, number>;
    hourlyPnL: Record<number, number>;   // UTC hour → session P&L in that hour
    lastAdaptedAt: string | null;
    adaptationLog: string[];          // last 10 autonomous decisions the engine made
  };
}

const engineStates: Record<number, EngineState> = {};
const engineIntervals: Record<number, ReturnType<typeof setInterval>> = {};
const engineTimers: Record<number, ReturnType<typeof setTimeout>> = {};
const brainLearningIntervals: Record<number, ReturnType<typeof setInterval>> = {};
// Fast position-monitor loop (trailing + reversal exits) — runs every ~25s,
// independent of the full market scan, so open positions are protected quickly.
const positionMonitorIntervals: Record<number, ReturnType<typeof setInterval>> = {};
const _monitorBusy: Record<number, boolean> = {};
// Scan-chain heartbeat timers. NEVER store these on EngineState: the status
// route serializes state to JSON and a Timeout is circular — res.json threw,
// the status response hung, and the dashboard stayed on "Ignite Engine"
// forever while the engine was actually running (Dec 15, 2026).
const scanHeartbeatIntervals: Record<number, ReturnType<typeof setInterval>> = {};

// Durable mirror of per-user LiveEngineConfig overrides (propFirmMode,
// consistency-rule settings, etc.) — this whole module otherwise holds
// config ONLY in engineStates, which is wiped on every restart/deploy.
// Populated at boot via hydratePersistedEngineConfigs(), read by
// getDefaultConfig() so a fresh engine start picks up last-saved settings
// instead of silently resetting to defaults. Never auto-resumes trading.
const persistedConfigOverrides: Record<number, Partial<LiveEngineConfig>> = {};

// Read-only accessor for callers that need a user's saved config settings
// (e.g. the prop-firm-challenge dashboard) without requiring the engine to
// actually be running — getLiveEngineState() returns null whenever the
// in-memory engine isn't started (every server restart, or before the user's
// first "Start" click this session), which previously caused settings like
// deepReasoningMode/consistencyEnforcementEnabled to visually show as
// off/default even though they were correctly saved to the DB.
export function getPersistedEngineConfigOverride(userId: number): Partial<LiveEngineConfig> | undefined {
  return persistedConfigOverrides[userId];
}

export async function hydratePersistedEngineConfigs(): Promise<void> {
  try {
    const rows = await storage.getAllLiveEngineConfigOverrides();
    for (const row of rows) {
      persistedConfigOverrides[row.userId] = row.config as Partial<LiveEngineConfig>;
    }
    console.log(`[live-trading-engine] Hydrated ${rows.length} persisted engine config override(s) from DB.`);
  } catch (err: any) {
    console.error('[live-trading-engine] hydratePersistedEngineConfigs failed (non-fatal):', err?.message ?? err);
  }
}

function persistEngineConfig(userId: number, config: LiveEngineConfig): void {
  persistedConfigOverrides[userId] = config;
  storage.saveLiveEngineConfigOverrides(userId, config).catch((err: any) =>
    console.error(`[live-trading-engine] failed to persist config for user ${userId}:`, err?.message ?? err)
  );
}

async function autoRetainBrain(userId: number, _attempt = 0): Promise<void> {
  try {
    const fn = (global as any).runBrainLearning;
    if (typeof fn !== 'function') {
      // Race condition guard: routes may not have finished registering yet.
      // Retry up to 3 times with a 5-second delay before giving up.
      if (_attempt < 3) {
        setTimeout(() => autoRetainBrain(userId, _attempt + 1), 5000);
      }
      return;
    }
    const brain = await fn(userId);
    const count = brain?.totalTradesAnalyzed ?? 0;
    addActivity(userId, { type: 'info', message: `🧠 Brain auto-retrained from ${count} trades across ${brain?.pairsLearned ?? 0} pairs` });
    // T004: auto-generate autonomous signals after every retrain
    autoGenerateBrainSignals(userId, brain).catch(() => {});
  } catch (e) {
    // silent — don't crash engine if brain retrain fails
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// BRAIN ENFORCER (T002) — hard pre-trade filter based on learned knowledge
// ─────────────────────────────────────────────────────────────────────────────
interface BrainEnforcementResult {
  allowed: boolean;
  reason: string;
  /** Typed block rule (Dec 14) — shadow wiring keys off THIS, never a
   *  substring of reason (the ' session only ' match starved the book). */
  rule?: FxBrainBlockRule | 'direction_caution' | 'pass' | null;
  adjustedLotMultiplier: number;
  forcedStrategy: string | null;
  recommendedTrailPips: number;
}

function applyBrainEnforcement(
  userId: number,
  symbol: string,
  proposedDirection: string | null,
  currentATR: number,
  newsContext?: any,
): BrainEnforcementResult {
  const passthrough: BrainEnforcementResult = {
    allowed: true, reason: 'pass', adjustedLotMultiplier: 1.0,
    forcedStrategy: null, recommendedTrailPips: 20,
  };

  const brain = (global as any).veddAIBrain?.[userId];
  if (!brain?.pairKnowledge) return passthrough;

  // Tolerant lookup — an exact index silently disabled every rule below for
  // any broker-suffixed symbol.
  const k = lookupPairKnowledge(brain.pairKnowledge, symbol);
  if (!k || k.totalTrades < 3) return passthrough; // not enough data to enforce

  const now = new Date();
  const hour = now.getUTCHours();
  const session = sessionForHour(hour);

  // ── RULE 1: Session block ──────────────────────────────────────────────
  // sameSession(), not ===: the brain stores 'NY'/'Late' and this computes
  // 'New York'/'Late NY', so the lookup silently missed for 13:00-24:00 UTC.
  const sessionData = k.topSessions?.find((s: any) => sameSession(s.session, session));
  // 3 trades used to be enough to block a session — and a blocked session
  // never trades, so it never recovers. Needs BRAIN_BLOCK_MIN_TRADES (8).
  const _minN = Number(process.env.BRAIN_BLOCK_MIN_TRADES ?? 8);
  // 2026-11-04: 45% → 40% (BRAIN_BLOCK_SESSION_WR). At 45% borderline sessions
  // such as EURUSD NY (43%/14) were blocked alongside real drains; at 40% the
  // drains (GBPUSD Asian 22%, USDJPY NY 16%) stay blocked.
  const _sessWR = Number(process.env.BRAIN_BLOCK_SESSION_WR ?? 40);
  if (sessionData && sessionData.total >= 3 && sessionData.total < _minN && sessionData.winRate < _sessWR) {
    logGuard(userId, 'brain_block_thin_data', symbol, `${session} session ${sessionData.winRate}% over only ${sessionData.total} trades — not blocking (needs ${_minN})`);
  }
  // 2026-11-05: blend in shadow outcomes (brain-shadow.ts) so a blocked session
  // can earn its way back (or confirm the block) instead of freezing forever.
  const _shadowOn = (engineStates[userId]?.config as any)?.brainShadowEnabled !== false; // in-app toggle
  const _shadow = sessionData && _shadowOn ? getShadowSessionStat(userId, symbol, session) : null;
  const _sw = SHADOW_WEIGHT();
  const _shN = _shadow ? _shadow.wins + _shadow.losses : 0;
  const _blendWR = sessionData && _shN > 0
    ? Math.round(((sessionData.winRate / 100) * sessionData.total + _sw * _shadow!.wins) / (sessionData.total + _sw * _shN) * 100)
    : sessionData?.winRate;
  const _shadowTxt = _shN > 0 ? ` + shadow ${Math.round(_shadow!.wins / _shN * 100)}%/${_shN} → blended ${_blendWR}%` : '';
  if (sessionData && sessionData.total >= _minN && sessionData.winRate < _sessWR && _blendWR >= _sessWR) {
    logGuard(userId, 'brain_block_shadow_lift', symbol, `${session} real ${sessionData.winRate}%/${sessionData.total}${_shadowTxt} — unblocked by shadow results`);
  }
  // Shadow evidence may only CREATE a block (real WR at/above the floor but
  // the blend dragged below it) once the shadow sample itself is meaningful
  // — the rules lane already requires shN >= 5 for the same blend. Without
  // the floor, 1–2 losing shadow trades could impose/extend a block on a
  // session whose real record has recovered.
  if (sessionData && sessionData.total >= _minN && _blendWR < _sessWR && (sessionData.winRate < _sessWR || _shN >= 5)) {
    const msg = `🧠 Brain block: ${symbol} ${session} session only ${sessionData.winRate}% WR (${sessionData.total} trades)${_shadowTxt} — below ${_sessWR}% threshold, skipping`;
    pushEnforcementLog(userId, { symbol, rule: 'session_block', direction: proposedDirection, reason: msg });
    return { ...passthrough, allowed: false, reason: msg, rule: 'session_block' };
  }

  // ── RULE 2: Hour block ────────────────────────────────────────────────
  const worstHourData = k.worstHours?.find((h: any) => h.hour === hour && h.total >= _minN && h.winRate < 40);
  if (worstHourData) {
    const msg = `🧠 Brain block: ${symbol} hour ${hour}:00 UTC only ${worstHourData.winRate}% WR — loss zone`;
    pushEnforcementLog(userId, { symbol, rule: 'hour_block', direction: proposedDirection, reason: msg });
    return { ...passthrough, allowed: false, reason: msg, rule: 'hour_block' };
  }

  // ── RULE 3: Direction bias — 3-tier system ───────────────────────────
  // Tier 1 (<15 trades): not enough data — no enforcement at all
  // Tier 2 (15–29 trades, WR 20–39%): allowed but lot reduced to 0.7x (soft caution)
  // Tier 3 (30+ trades, WR <20%): statistically confirmed losing direction — hard block
  // Counts are per DIRECTION now: 2 losing BUYs among 30 SELLs used to
  // hard-block every BUY on the pair (2026-10-19 scan).
  const _dirN = proposedDirection === 'BUY' ? Number(k.buyTrades) : Number(k.sellTrades);
  const _dirCount = Number.isFinite(_dirN) ? _dirN : k.totalTrades;
  if (proposedDirection && _dirCount >= 8) {
    const dirWR = proposedDirection === 'BUY' ? (k.buyWinRate ?? 50) : (k.sellWinRate ?? 50);
    if (_dirCount >= 15 && dirWR < 20) {
      const msg = `🧠 Brain block: ${symbol} ${proposedDirection} ${dirWR}% WR over ${k.totalTrades} trades — statistically losing direction, hard blocked`;
      pushEnforcementLog(userId, { symbol, rule: 'direction_bias', direction: proposedDirection, reason: msg });
      return { ...passthrough, allowed: false, reason: msg, rule: 'direction_bias' };
    }
    if (dirWR >= 20 && dirWR < 40) {
      const msg = `⚠️ Brain caution: ${symbol} ${proposedDirection} ${dirWR}% WR (${k.totalTrades} trades) — trade allowed at 70% lot size`;
      pushEnforcementLog(userId, { symbol, rule: 'direction_caution', direction: proposedDirection, reason: msg });
      return {
        allowed: true,
        reason: msg,
        adjustedLotMultiplier: 0.7,
        forcedStrategy: k.bestStrategies?.[0] || null,
        recommendedTrailPips: k.optimalTrailPips || 20,
      };
    }
  }

  // ── RULE 4: Hard news block ───────────────────────────────────────────
  if (newsContext?.highImpactSoon) {
    const currencies = extractCurrenciesFromSymbol(symbol);
    const events: string[] = newsContext.economicEvents || [];
    const newsBlocked = events.some((ev: string) =>
      currencies.some(c => ev.toUpperCase().includes(c))
    );
    if (newsBlocked) {
      const msg = `🧠 News block: ${symbol} — high-impact event affecting ${currencies.join('/')} within 30min`;
      pushEnforcementLog(userId, { symbol, rule: 'news_block', direction: proposedDirection, reason: msg });
      return { ...passthrough, allowed: false, reason: msg, rule: 'news_block' };
    }
  }

  // ── RULE 5: Consecutive loss cooldown ─────────────────────────────────
  if (k.consecutiveLossesToday >= 3 && k.lastLossAt) {
    const msSinceLoss = Date.now() - new Date(k.lastLossAt).getTime();
    const THREE_HOURS = 3 * 60 * 60 * 1000;
    if (msSinceLoss < THREE_HOURS) {
      const minsLeft = Math.ceil((THREE_HOURS - msSinceLoss) / 60000);
      const msg = `🧠 Cooldown: ${symbol} — 3 consecutive losses, cooling for ${minsLeft} more min (3-hour lock)`;
      pushEnforcementLog(userId, { symbol, rule: 'loss_cooldown', direction: proposedDirection, reason: msg });
      return { ...passthrough, allowed: false, reason: msg, rule: 'loss_cooldown' };
    }
  }

  // ── RULE 6: ATR volatility filter ─────────────────────────────────────
  if (currentATR > 0 && k.minProfitableATR > 0 && currentATR < k.minProfitableATR * 0.5) {
    const msg = `🧠 ATR filter: ${symbol} ATR ${currentATR.toFixed(5)} below profitable threshold ${(k.minProfitableATR * 0.5).toFixed(5)}`;
    pushEnforcementLog(userId, { symbol, rule: 'atr_filter', direction: proposedDirection, reason: msg });
    return { ...passthrough, allowed: false, reason: msg, rule: 'atr_filter' };
  }

  // ── ALLOWED — return tuned parameters ────────────────────────────────
  pushEnforcementLog(userId, { symbol, rule: 'pass', direction: proposedDirection, reason: `✅ ${symbol} passed all brain filters` });
  return {
    allowed: true,
    reason: 'pass',
    adjustedLotMultiplier: Math.min(1.5, Math.max(0.5, k.recommendedLotMultiplier || 1.0)),
    forcedStrategy: k.bestStrategies?.[0] || null,
    recommendedTrailPips: k.optimalTrailPips || 20,
  };
}

function extractCurrenciesFromSymbol(symbol: string): string[] {
  const s = symbol.toUpperCase().replace('/', '');
  // Common 3-char currency codes
  if (s.length >= 6) return [s.slice(0, 3), s.slice(3, 6)];
  if (s === 'XAUUSD') return ['XAU', 'USD'];
  if (s === 'XAGUSD') return ['XAG', 'USD'];
  return [s];
}

function pushEnforcementLog(userId: number, entry: { symbol: string; rule: string; direction: string | null; reason: string }) {
  if (!(global as any).veddAIBrain) (global as any).veddAIBrain = {};
  if (!(global as any).veddAIBrain[userId]) (global as any).veddAIBrain[userId] = {};
  if (!(global as any).veddAIBrain[userId].enforcementLog) {
    (global as any).veddAIBrain[userId].enforcementLog = [];
  }
  const log = (global as any).veddAIBrain[userId].enforcementLog as any[];
  log.unshift({ ...entry, timestamp: new Date().toISOString() });
  if (log.length > 50) log.length = 50;
}

// T004: Auto-generate autonomous signals after brain retrain
async function autoGenerateBrainSignals(userId: number, brain: any): Promise<void> {
  let openai: any;
  try {
    if (!brain?.pairKnowledge || Object.keys(brain.pairKnowledge).length === 0) return;
    const { getUniversalAIClientForUser } = await import('../openai');
    try { openai = await getUniversalAIClientForUser(userId, { engine: true }); } catch { return; }

    const connectedPairs = (global as any).mt5ConnectedPairs?.[userId] || {};
    const lastChartData = (global as any).mt5LastChartData?.[userId] || {};
    const openPositions = (global as any).mt5OpenPositions?.[userId]?.positions || [];
    const state = engineStates[userId];
    const strategyMode = state?.config?.strategyMode || 'sniper';

    const liveContext: Record<string, any> = {};
    for (const [sym, knowledge] of Object.entries(brain.pairKnowledge) as any[]) {
      const pairData = Object.values(connectedPairs).find((p: any) =>
        (p.symbol || '').toUpperCase().replace('/', '') === sym
      ) as any;
      const chartSnap = lastChartData[sym];
      liveContext[sym] = {
        ...knowledge,
        currentPrice: pairData?.price || chartSnap?.close || null,
        currentSignal: pairData?.signal || null,
        rsi: chartSnap?.rsi || null,
        trend: chartSnap?.trend || null,
        hasOpenPosition: openPositions.some((p: any) =>
          (p.symbol || '').toUpperCase().replace('/', '') === sym
        ),
      };
    }

    const nowUTC = new Date();
    const currentHour = nowUTC.getUTCHours();
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const currentSession = currentHour < 7 ? 'Asian' : currentHour < 13 ? 'London' : currentHour < 20 ? 'New York' : 'Late NY';

    const prompt = `You are VEDD SS AI - autonomous self-learning trading engine. Generate proactive trade signals from learned knowledge.

CURRENT CONTEXT: ${nowUTC.toISOString()} | ${currentSession} session | ${dayNames[nowUTC.getUTCDay()]} | Strategy: ${strategyMode.toUpperCase()}

LEARNED BRAIN DATA (${brain.totalTradesAnalyzed} historical trades):
${JSON.stringify(liveContext, null, 1)}

BRAIN INSIGHTS:
${(brain.learningInsights || []).join('\n')}

Generate signals for pairs with strong learned edge. Respect session win-rates. Respond ONLY with valid JSON:
{"signals":[{"symbol":"XAUUSD","direction":"BUY","confidence":82,"entryZone":2315.00,"stopLoss":2305.00,"takeProfit":2335.00,"lotSize":0.01,"holdTime":"2-4hrs","reason":"Brain: 78% WR London session, preferred BUY direction","riskScore":3}],"marketRead":"Brief overview","brainConfidence":75}`;

    const resp = await openai.chat.completions.create({
      model: openai.defaultModel || 'gpt-4o',
      messages: [
        { role: 'system', content: 'You are VEDD SS AI. Respond with valid JSON only.' },
        { role: 'user', content: prompt },
      ],
      response_format: { type: 'json_object' },
      max_tokens: 2000,
      temperature: 0.3,
    });

    const content = resp.choices[0]?.message?.content || '';
    let signals: any;
    try { signals = JSON.parse(content); } catch { return; }

    if (!(global as any).veddAIBrain[userId]) (global as any).veddAIBrain[userId] = {};
    (global as any).veddAIBrain[userId].lastAutonomousSignals = {
      signals: signals.signals || [],
      marketRead: signals.marketRead || '',
      brainConfidence: signals.brainConfidence || 0,
      generatedAt: new Date().toISOString(),
      strategyMode,
      autoScheduled: true,
    };

    const sigCount = signals.signals?.length || 0;
    if (sigCount > 0 && state) {
      addActivity(userId, {
        type: 'info',
        message: `🧠 Brain auto-generated ${sigCount} autonomous signal${sigCount !== 1 ? 's' : ''} (${strategyMode.toUpperCase()} mode) | Brain confidence: ${signals.brainConfidence || 'N/A'}%`,
      });
    }
  } catch (err: any) {
    const errMsg = err?.message || '';
    const errStatus = err?.status || err?.statusCode || 0;
    const isAuthError = errStatus === 401 || errMsg.includes('Incorrect API key') || errMsg.includes('invalid_api_key') || errMsg.includes('authentication_error') || errMsg.includes('401');
    if (isAuthError && openai?.provider && openai.provider !== 'platform') {
      try {
        const { db } = await import('../db');
        const { userApiKeys: uak } = await import('../../shared/schema');
        const { and, eq } = await import('drizzle-orm');
        await db.update(uak)
          .set({ isValid: false, lastValidated: new Date() })
          .where(and(eq(uak.userId, userId), eq(uak.provider, openai.provider)));
      } catch { /* ignore DB error */ }
      addActivity(userId, { type: 'error', message: `${openai.provider} API key invalid — auto-disabled. Brain engine will switch to your next active provider.` });
    }
    // otherwise silent — don't crash engine
  }
}
const goalTrackerCache: Record<string, GoalTracker> = {};

// All 16 strategy keys for weight initialisation
const ALL_STRATEGY_KEYS = [
  'scalping','momentum','session_breakout','aggressive','sniper','compound',
  'chart_pattern','ict_order_blocks','ict_fvg','ict_liquidity_sweep','ict_bos','ict_ote',
  'smc_demand_supply','asia_range_breakout','vwap_mean_reversion','news_fade',
  'prop_firm_sniper','sunday_gap','order_flow',
];

function getAdaptiveScanInterval(config: LiveEngineConfig): number {
  // AI usage level (eco ×2 / balanced ×1 / turbo ×0.67) scales every scan
  // interval — each scan is one AI analysis call.
  const _mult = getAiLevelSync(Number((config as any).userId) || 0).scanMult;
  return Math.max(10_000, Math.round(getAdaptiveScanIntervalBase(config) * _mult));
}
/**
 * FX weekend: Fri 21:00 → Sun 21:00 UTC no FX, gold or index entries. Crypto
 * trades 24/7. On 2026-10-23/24 the engine sent 213 orders into the closed
 * market (all refused by TradeLocker: "SL orders are forbidden by trade
 * session status", "Off quotes") and burned AI calls all weekend.
 */
export function fxMarketClosedFor(symbol: string, now = new Date()): boolean {
  if (/^(BTC|ETH|SOL|LTC|XRP|DOGE|ADA|BNB)/i.test(String(symbol || ''))) return false;
  // FX closes Fri 17:00 ET and reopens Sun 17:00 ET. The old fixed 21:00 UTC
  // window only matched EDT weeks: in EST the market stays closed until
  // 22:00 UTC Sunday (the engine sent orders into it — the exact "off
  // quotes" failure this guard exists to prevent) and is still open Fri
  // 21:00–22:00 UTC (an hour of tradable time wrongly blocked). Read the
  // New York wall clock instead so the window tracks DST.
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(now);
  const wd = parts.find(p => p.type === 'weekday')?.value || '';
  const hr = Number(parts.find(p => p.type === 'hour')?.value ?? NaN);
  if (wd === 'Sat') return true;
  if (wd === 'Fri' && hr >= 17) return true;
  if (wd === 'Sun' && hr < 17) return true;
  return false;
}

function getAdaptiveScanIntervalBase(config: LiveEngineConfig): number {
  if (!config.adaptiveScanInterval) return config.scanIntervalMs;
  const hourUtc = new Date().getUTCHours();
  const dayUtc = new Date().getUTCDay(); // 0=Sun, 6=Sat
  if (dayUtc === 0 || dayUtc === 6) return 180000; // weekends
  if (hourUtc >= 13 && hourUtc < 16) return 15000;  // London/NY overlap
  if ((hourUtc >= 7 && hourUtc < 13) || (hourUtc >= 16 && hourUtc < 20)) return 30000; // London or NY
  if (hourUtc >= 0 && hourUtc < 7) return 90000;    // Asian session
  return 180000; // off-hours
}

function calculateKellyFraction(wins: number, losses: number, totalRR: number): number {
  const total = wins + losses;
  if (total < 5) return 0.01; // need at least 5 trades before Kelly kicks in
  const winRate = wins / total;
  const avgRR = wins > 0 ? totalRR / wins : 1.5;
  const kelly = winRate - (1 - winRate) / Math.max(avgRR, 0.1);
  const fractionalKelly = kelly * 0.25; // 25% fractional Kelly for safety
  return Math.min(0.03, Math.max(0.005, fractionalKelly)); // clamp 0.5%–3%
}

// ─── Dynamic Lot Sizing Multipliers ──────────────────────────────────────────
// Three independent multipliers that combine to scale the base lot:
//
//  1. Confidence tier — rewards high-conviction signals with more size
//  2. Strategy tier  — rare sniper setups get more than frequent scalps
//  3. Exposure tier  — reduces size as more positions are already open
//
// Final lot = baseLot × confidenceMult × strategyMult × exposureMult
// All multipliers are capped so total lot never exceeds config.maxLotSize.

function getConfidenceLotMultiplier(confidence: number): { mult: number; label: string } {
  if (confidence >= 93) return { mult: 1.5,  label: `A+ (${confidence}% ≥93%) → 1.5×` };
  if (confidence >= 88) return { mult: 1.25, label: `A  (${confidence}% ≥88%) → 1.25×` };
  if (confidence >= 83) return { mult: 1.0,  label: `B  (${confidence}% ≥83%) → 1.0×` };
  if (confidence >= 78) return { mult: 0.75, label: `C  (${confidence}% ≥78%) → 0.75×` };
  return                        { mult: 0.5,  label: `D  (${confidence}%  <78%) → 0.5×` };
}

function getStrategyLotMultiplier(strategy: string): { mult: number; label: string } {
  const s = strategy.toLowerCase();
  // Tier 1 — rare, high-conviction setups: sniper / ICT / prop-firm / order flow
  if (['prop_firm_sniper','ict_ote','ict_order_blocks','sniper','smc_demand_supply','order_flow'].includes(s)) {
    return { mult: 1.2, label: `sniper-tier (${s}) → 1.2×` };
  }
  // Tier 2 — standard momentum / swing setups
  if (['momentum','swing','breakout','asia_range_breakout','news_fade','sunday_gap'].includes(s)) {
    return { mult: 1.0, label: `standard-tier (${s}) → 1.0×` };
  }
  // Tier 3 — scalping / mean-reversion: high frequency, tighter margins
  if (['scalping','vwap_mean_reversion'].includes(s)) {
    return { mult: 0.8, label: `scalp-tier (${s}) → 0.8×` };
  }
  return { mult: 1.0, label: `default-tier (${s}) → 1.0×` };
}

function getExposureLotMultiplier(openPositions: number): { mult: number; label: string } {
  // Each additional open position reduces new trade size to contain total account exposure.
  // 0 open  → full size (no existing risk)
  // 1 open  → 85% (small existing exposure)
  // 2 open  → 70% (moderate exposure)
  // 3+ open → 55% (high exposure — be very selective)
  if (openPositions === 0) return { mult: 1.0,  label: `0 open → 1.0×` };
  if (openPositions === 1) return { mult: 0.85, label: `1 open → 0.85×` };
  if (openPositions === 2) return { mult: 0.70, label: `2 open → 0.70×` };
  return                           { mult: 0.55, label: `${openPositions} open → 0.55×` };
}

function addActivity(userId: number, activity: Omit<LiveActivity, 'id' | 'timestamp'>) {
  const state = engineStates[userId];
  if (!state) return;
  const entry: LiveActivity = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    timestamp: new Date().toISOString(),
    ...activity,
  };
  state.activityLog.unshift(entry);
  if (state.activityLog.length > 100) state.activityLog = state.activityLog.slice(0, 100);
  persistActivity(userId, entry);
}

// Durable copy of the activity feed. activityLog is in-memory and capped at
// 100, so after a restart (or a busy hour) nobody can answer "why did the
// engine not trade at 09:00?". Every gate/skip reason already flows through
// addActivity, so mirroring it here makes them queryable in engine_activity_log.
// Repeats are collapsed: the same user+symbol+message shape (digits ignored)
// is written at most once per 15 min. Rows older than 14 days are pruned.
// Logging only — it never affects trading, and failures are swallowed.
let _activityTableReady = false;
let _activityLastPrune = 0;
const _activitySeen = new Map<string, number>();
function persistActivity(userId: number, a: LiveActivity): void {
  const now = Date.now();
  const shape = `${userId}|${a.symbol ?? ''}|${a.type}|${String(a.message).replace(/[0-9.,]+/g, '#')}`;
  const last = _activitySeen.get(shape);
  if (last && now - last < 15 * 60_000) return;
  _activitySeen.set(shape, now);
  if (_activitySeen.size > 5000) {
    _activitySeen.forEach((t, k) => { if (now - t > 15 * 60_000) _activitySeen.delete(k); });
  }
  void (async () => {
    try {
      const { pool } = await import('../db');
      if (!_activityTableReady) {
        await pool.query(`CREATE TABLE IF NOT EXISTS engine_activity_log (id serial primary key, user_id int, engine text, type text, symbol text, direction text, confidence real, message text, created_at timestamptz default now())`);
        await pool.query(`CREATE INDEX IF NOT EXISTS engine_activity_log_user_time ON engine_activity_log (user_id, created_at DESC)`);
        _activityTableReady = true;
      }
      await pool.query(
        `INSERT INTO engine_activity_log (user_id, engine, type, symbol, direction, confidence, message) VALUES ($1,'fx',$2,$3,$4,$5,$6)`,
        [userId, a.type, a.symbol ?? null, a.direction ?? null, a.confidence ?? null, String(a.message).slice(0, 1000)],
      );
      if (now - _activityLastPrune > 3_600_000) {
        _activityLastPrune = now;
        await pool.query(`DELETE FROM engine_activity_log WHERE created_at < now() - interval '14 days'`);
      }
    } catch (_) { /* non-fatal — logging must never break trading */ }
  })();
}

// Durable DXtrade skip/failure log. The engine's activityLog is in-memory only,
// so when the DXtrade fan-out drops an order the reason is lost on restart and
// can't be queried. Persist each skip/failure to dxtrade_skips so we can see
// exactly why an executable signal (e.g. EURUSD) didn't reach Velotrade.
let _dxSkipTableReady = false;
async function logDxtradeSkip(userId: number, connId: number | null, symbol: string, stage: string, detail: string): Promise<void> {
  try {
    const { pool } = await import('../db');
    if (!_dxSkipTableReady) {
      await pool.query(`CREATE TABLE IF NOT EXISTS dxtrade_skips (id serial primary key, user_id int, connection_id int, symbol text, stage text, detail text, created_at timestamptz default now())`);
      _dxSkipTableReady = true;
    }
    await pool.query(
      `INSERT INTO dxtrade_skips (user_id, connection_id, symbol, stage, detail) VALUES ($1,$2,$3,$4,$5)`,
      [userId, connId, symbol, stage, String(detail).slice(0, 500)],
    );
  } catch (_) { /* non-fatal — logging must never break trading */ }
}

function getDefaultConfig(userId: number): LiveEngineConfig {
  const persisted = persistedConfigOverrides[userId];
  return {
    userId,
    scanIntervalMs: 60000,
    pairs: ['EURUSD', 'GBPUSD', 'USDJPY', 'XAUUSD', 'BTCUSD'],
    strategyMode: 'aggressive',
    maxOpenTrades: 5,
    riskPerTrade: 1,
    minConfidence: 70,
    maxLotSize: 0.10,
    enablePositionManagement: true,
    trailingStopEnabled: true,
    trailingStopATRMultiplier: 1.5,
    trailMethod: 'staged_volume',
    weeklyProfitTarget: 0,
    accountBalance: 0,
    enableCompounding: true,
    baseLotSize: 0.01,
    propFirmMode: false,
    propFirmDailyDrawdownLimit: 4,
    adaptiveScanInterval: true,
    enablePyramiding: false,
    useKellyCriterion: false,
    brainLearningMode: true,
    drawdownShieldThreshold: 3,
    dailyLossLimit: 5,
    maxDailyLossPct: 4,        // halt new trades once down 4% on the day (realized + floating)
    maxDrawdownPct: 8,         // halt once equity is 8% below its running peak
    maxRiskPerTradePct: 2,     // resize any single trade so its stop-out can't lose >2% of balance
    maxLot: 0,                 // 0 = no absolute lot ceiling (balance-scaled cap still applies)
    riskPercentPerTrade: 0.5,  // MT5 risk-% sizing target: 0.5% of equity risked per trade (Chris, Nov 27, 2026)
    autoFlattenOnBreach: false, // opt-in — also CLOSE open positions when a breaker trips
    reversalExitEnabled: false, // OFF by default — it was closing winners too early on
                                // routine trend noise. Opt-in via the weekly-strategy toggle.
    brainShadowEnabled: true,
    stopHoldUntilR: 1,
    profitLockEnabled: true,
    goalPaceEnabled: true,
    goalPaceLotBoost: false,
    goalPaceMaxBoost: 1.5,
    aiPathControl: null,
    reversalSensitivity: 4,     // if opted in, default to conservative (4 of 5) not 3
    dailyProfitTarget: 0,
    maxDailyTrades: 0,
    pairDailyLimitMode: 'ai',
    maxTradesPerPairPerDay: 2,
    pairDailyLimitOverrides: {},
    challengeSessionFilterEnabled: false,
    consistencyEnforcementEnabled: false,
    consistencyMinProfitableDays: 10,
    consistencyPeriodDays: 15,
    maxDailyProfitPctOfTotal: 0,
    deepReasoningMode: false,
    directionFilter: 'both',
    pairDirectionOverrides: {},
    pairLotOverrides: {},
    lockSettings: false,
    singleStrategyMode: false,
    allowMultipleTrades: true,
    enableORBAutonomous: true,
    enableSniperORB: true,
    enableCompositeAutonomous: true,
    compositeMinEdgeScore: 72,
    aiMode: 'full',
    breakevenBufferPips: 5,
    trailFixedPips: 20,
    trailStepPips: 10,
    trailProfitLockPct: 60,
    trailActivationPips: 15,
    trailSarInitialAF: 0.02,
    trailSarMaxAF: 0.20,
    volatileCapMode: 'risk_scaled',
    copyMode: 'proportional',
    tradingMode: 'server_ai',
    // Durable overrides win over hard-coded defaults above — e.g. so
    // propFirmMode/consistency-rule settings saved before a restart are
    // still in effect the next time this user's engine starts, instead of
    // silently resetting to OFF. `userId` itself is never overridden.
    ...(persisted ? { ...persisted, userId } : {}),
  };
}

/** Most recent Sunday 21:00 UTC (FX market open) — the start of the trading week. */
function tradingWeekStartISO(): string {
  const now = new Date();
  const d = new Date(now);
  d.setUTCHours(21, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  if (d > now) d.setUTCDate(d.getUTCDate() - 7);
  return d.toISOString();
}

/**
 * Start a fresh goal tracker when a new trading week begins. The tracker used
 * to be created once at engine start and never reset, so a running engine kept
 * showing last week's profit, wins and losses all through the new week.
 */
function rollGoalTrackerWeek(state: EngineState): void {
  const wk = tradingWeekStartISO();
  if (state.goalTracker && state.goalTracker.weekStartedAt < wk) {
    state.goalTracker = createGoalTracker(state.config);
  }
}

function createGoalTracker(config: LiveEngineConfig): GoalTracker {
  return {
    weeklyTarget: config.weeklyProfitTarget,
    startBalance: config.accountBalance,
    currentProfit: 0,
    progressPercent: 0,
    weekStartedAt: tradingWeekStartISO(),
    dailyPnL: {},
    wins: 0,
    losses: 0,
    winRate: 0,
    consecutiveWins: 0,
    consecutiveLosses: 0,
    bestTrade: null,
    worstTrade: null,
    strategyBreakdown: {},
    sessionBreakdown: {},
    symbolBreakdown: {},
    pairStrategyBreakdown: {},
    compoundMultiplier: 1.0,
    currentPhase: 'warming_up',
    phasePlan: '',
    kellyStats: {},
  };
}

function getGoalPhase(tracker: GoalTracker): GoalTracker['currentPhase'] {
  if (tracker.weeklyTarget <= 0) return 'building';
  const pct = tracker.progressPercent;
  if (pct >= 100) return 'target_reached';
  if (pct >= 80) return 'pushing';
  if (pct >= 50) return 'cruising';
  if (pct >= 25) return 'accelerating';
  if (tracker.wins >= 3) return 'building';
  return 'warming_up';
}

function getCompoundMultiplier(tracker: GoalTracker, enableCompounding: boolean): number {
  if (!enableCompounding) return 1.0;
  let mult = 1.0;
  // ── Win streak: scale up gradually ──────────────────────────────────
  if (tracker.consecutiveWins >= 7) mult = 2.5;
  else if (tracker.consecutiveWins >= 5) mult = 2.0;
  else if (tracker.consecutiveWins >= 3) mult = 1.5;
  else if (tracker.consecutiveWins >= 2) mult = 1.25;
  // ── Loss streak: protect capital more aggressively ───────────────────
  // Applied AFTER win streak so losses always override
  if (tracker.consecutiveLosses >= 4) mult = 0.35; // heavy drawdown — near-minimum sizing
  else if (tracker.consecutiveLosses >= 3) mult = 0.5;
  else if (tracker.consecutiveLosses >= 2) mult = 0.75;
  // ── Late-stage goal protection: back off when nearly at target ───────
  if (tracker.progressPercent >= 90) mult = Math.min(mult, 0.75); // near target — protect gains
  else if (tracker.progressPercent >= 80) mult *= 0.85;
  return Math.round(mult * 100) / 100;
}

function getDaysRemaining(): number {
  const now = new Date();
  const dayOfWeek = now.getUTCDay();
  const daysLeft = dayOfWeek === 0 ? 5 : dayOfWeek === 6 ? 5 : 5 - dayOfWeek;
  return Math.max(1, daysLeft);
}

function getDailyTargetFromGoal(tracker: GoalTracker): number {
  if (tracker.weeklyTarget <= 0) return 0;
  const remaining = tracker.weeklyTarget - tracker.currentProfit;
  const daysLeft = getDaysRemaining();
  return Math.max(0, Math.round((remaining / daysLeft) * 100) / 100);
}

const countedTradeKeys = new Map<number, Set<string>>();

// ── Multi-timeframe stack (H4 trend / H1 structure / M15 timing) ──────────
// The engine used to see M15 plus ONE higher timeframe. H4 is now fetched too
// (at most once an hour per symbol — the candle only changes every 4h) and
// used by two rules, both env-switchable:
//   MTF_ENTRY_RULE  strict (default): H1 AND H4 must both agree with the entry
//                   no_conflict: neither may oppose it   |  off
//   MTF_CLOSE_RULE  on (default): the AI may only FULL-close a trade when H1 or
//                   H4 has turned against it (anti-shakeout)   |  off
const h4BiasCache = new Map<string, { at: number; data: HTFBiasData }>();
const H4_REFRESH_MS = 60 * 60 * 1000;
export function computeHtfBias(bars: any[]): HTFBiasData | null {
  if (!bars || bars.length < 15) return null;
  const confirmed = bars.slice(0, -1); // drop the partial live candle
  if (confirmed.length < 14) return null;
  // smcUtils + getPremiumDiscountContext read candles[0] as the CURRENT bar
  // (newest-first); bars arrive oldest-first. Without this reverse, BOS/CHOCH,
  // Wyckoff and premium/discount all read the window's OLDEST bars (~a week
  // stale on H4). Found 2026-10-23: a 474-trade replay with the correct order
  // showed H4-aligned trades +$168/trade vs +$33 against, and Wyckoff-against
  // trades 41% WR −$3.5k; the engine's reversed readings were pure noise.
  const candles = convertToCandles(confirmed).reverse();
  const price = bars[bars.length - 1]?.close || 0;
  const bosChoch = detectBOSCHOCH(candles, 'NEUTRAL');
  const wyckoff = detectWyckoff(candles);
  let trend: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = 'NEUTRAL';
  if (bosChoch.detected && bosChoch.direction) trend = bosChoch.direction;
  else if (wyckoff.detected) {
    if (wyckoff.phase === 'MARKUP' || wyckoff.phase === 'ACCUMULATION') trend = 'BULLISH';
    else if (wyckoff.phase === 'MARKDOWN' || wyckoff.phase === 'DISTRIBUTION') trend = 'BEARISH';
  }
  const pd = getPremiumDiscountContext(price, candles, trend === 'BULLISH' ? 'BUY' : trend === 'BEARISH' ? 'SELL' : 'NEUTRAL');
  return { trend, bosChoch, premiumDiscount: { zone: pd.zone, aligns: pd.aligns, description: pd.description }, wyckoff };
}
async function refreshH4Bias(symbol: string, assetType: any): Promise<void> {
  const hit = h4BiasCache.get(symbol);
  if (hit && Date.now() - hit.at < H4_REFRESH_MS) return;
  try {
    const r = await marketDataService.fetchMarketData({ symbol, assetType, timeframe: '4h', limit: 50 });
    const data = computeHtfBias(r.bars || []);
    if (data) h4BiasCache.set(symbol, { at: Date.now(), data });
  } catch { /* keep the previous value */ }
}
/** H1 and H4 bias for a symbol (null when unavailable).
 *  H4 cache older than 2h expires to missing (Dec 23, 2026: refresh keeps
 *  the previous value forever on fetch failure, so stale H4 blocked or
 *  falsely aligned entries indefinitely). Missing warns + proceeds under
 *  strict; neutral/opposed still hard-block. H4_BIAS_EXPIRY=off restores
 *  never-expire. h4AgeMs/h4Expired ride along for guard-context logging. */
function mtfStack(state: any, symbol: string): { h1: HTFBiasData | null; h4: HTFBiasData | null; h4AgeMs: number | null; h4Expired: boolean } {
  const sym = String(symbol || '').toUpperCase().replace('/', '');
  const primaryH1 = ((state?.config as any)?.primaryTimeframe || 'M15') === 'H1';
  const htf = state?.htfBiasCache?.[sym] || state?.htfBiasCache?.[symbol] || null;
  const hit = h4BiasCache.get(sym) || h4BiasCache.get(symbol) || null;
  const h4AgeMs = hit ? Date.now() - hit.at : null;
  const h4Expired = !!hit && h4BiasExpired(hit.at, Date.now());
  const h4c = hit && !h4Expired ? hit.data : null;
  // With an H1 primary timeframe the engine's own HTF cache already IS H4
  // (no cache timestamp tracked there — age unknown, never expired here).
  return primaryH1
    ? { h1: null, h4: htf, h4AgeMs: null, h4Expired: false }
    : { h1: htf, h4: h4c, h4AgeMs, h4Expired };
}
/** Has H1 or H4 turned against a position in this direction? null = no data. */
function htfTurnedAgainst(state: any, symbol: string, direction: string): { turned: boolean; detail: string } | null {
  const { h1, h4 } = mtfStack(state, symbol);
  if (!h1 && !h4) return null;
  const against = String(direction || '').toUpperCase() === 'BUY' ? 'BEARISH' : 'BULLISH';
  const parts: string[] = [];
  let turned = false;
  for (const [lbl, b] of [['H1', h1], ['H4', h4]] as const) {
    if (!b) { parts.push(`${lbl} n/a`); continue; }
    const bosAgainst = b.bosChoch?.detected && b.bosChoch.direction === against;
    if (b.trend === against || bosAgainst) turned = true;
    parts.push(`${lbl} ${b.trend}${bosAgainst ? ' (BOS/CHOCH against)' : ''}`);
  }
  return { turned, detail: parts.join(', ') };
}

export function recordTradeResult(userId: number, result: {
  symbol: string;
  profit: number;
  strategy: string;
  session: string;
  // BUG 9 FIX: direction was missing from the interface — post-loss direction
  // lock (pairDirectionLock) and win-clear logic both read result.direction,
  // which was always undefined, making Gate 5 permanently non-functional.
  direction?: string;
  // Broker ticket (e.g. "mt5:123", "tl:tl_2449855_432...") — the same close
  // arriving twice (EA re-send, sync reconciliation pass) is counted once.
  tradeKey?: string;
  // When the trade actually closed. A close from before this engine started is
  // a replay (the EA re-sends its recent deals after every restart and the
  // counted-key set is in-memory): it must not drive the Mind's cool-offs.
  closedAt?: string | number | Date | null;
}) {
  const state = engineStates[userId];
  if (!state) return;

  // 2026-11-05: a close from before this engine started is a replay (EA
  // re-send after restart). It used to inflate the weekly tracker's W/L and
  // P&L and fire Mind cool-offs. Day P&L and the weekly tracker are rebuilt
  // from ai_trade_results at start, so a replay is skipped entirely.
  {
    const _cMs = result.closedAt != null ? new Date(result.closedAt as any).getTime() : NaN;
    const _sMs = state.startedAt ? Date.parse(state.startedAt) : NaN;
    if (Number.isFinite(_cMs) && Number.isFinite(_sMs) && _cMs < _sMs - 2 * 60_000) return;
  }

  if (result.tradeKey) {
    let seen = countedTradeKeys.get(userId);
    if (!seen) { seen = new Set(); countedTradeKeys.set(userId, seen); }
    if (seen.has(result.tradeKey)) return;
    seen.add(result.tradeKey);
    if (seen.size > 5000) countedTradeKeys.set(userId, new Set(Array.from(seen).slice(-2500)));
  }

  // A $0 close is a breakeven, not a loss. Counting it as one inflated the
  // Losses tile, broke win streaks, cut strategy weights and fed the
  // consecutive-loss cool-off. It is skipped entirely — it moves no P&L.
  if (Math.abs(Number(result.profit) || 0) < 0.005) return;

  rollGoalTrackerWeek(state);
  const tracker = state.goalTracker;

  tracker.currentProfit = Math.round((tracker.currentProfit + result.profit) * 100) / 100;
  tracker.progressPercent = tracker.weeklyTarget > 0
    ? Math.min(100, Math.max(0, Math.round((tracker.currentProfit / tracker.weeklyTarget) * 100)))
    : 0;

  const today = todayPropTradingDayKey();
  tracker.dailyPnL[today] = Math.round(((tracker.dailyPnL[today] || 0) + result.profit) * 100) / 100;

  if (result.profit > 0) {
    tracker.wins++;
    tracker.consecutiveWins++;
    tracker.consecutiveLosses = 0;
  } else {
    tracker.losses++;
    tracker.consecutiveLosses++;
    tracker.consecutiveWins = 0;
  }
  tracker.winRate = tracker.wins + tracker.losses > 0
    ? Math.round((tracker.wins / (tracker.wins + tracker.losses)) * 100)
    : 0;

  if (!tracker.bestTrade || result.profit > tracker.bestTrade.profit) {
    tracker.bestTrade = { symbol: result.symbol, profit: result.profit, strategy: result.strategy };
  }
  if (!tracker.worstTrade || result.profit < tracker.worstTrade.profit) {
    tracker.worstTrade = { symbol: result.symbol, profit: result.profit, strategy: result.strategy };
  }

  if (!tracker.strategyBreakdown[result.strategy]) {
    tracker.strategyBreakdown[result.strategy] = { trades: 0, wins: 0, pnl: 0 };
  }
  const sb = tracker.strategyBreakdown[result.strategy];
  sb.trades++;
  if (result.profit > 0) sb.wins++;
  sb.pnl = Math.round((sb.pnl + result.profit) * 100) / 100;

  if (!tracker.sessionBreakdown[result.session]) {
    tracker.sessionBreakdown[result.session] = { trades: 0, wins: 0, pnl: 0 };
  }
  const sessB = tracker.sessionBreakdown[result.session];
  sessB.trades++;
  if (result.profit > 0) sessB.wins++;
  sessB.pnl = Math.round((sessB.pnl + result.profit) * 100) / 100;

  if (!tracker.symbolBreakdown) tracker.symbolBreakdown = {};
  if (!tracker.symbolBreakdown[result.symbol]) {
    tracker.symbolBreakdown[result.symbol] = { trades: 0, wins: 0, losses: 0, pnl: 0, bestTrade: 0, worstTrade: 0 };
  }
  const sym = tracker.symbolBreakdown[result.symbol];
  sym.trades++;
  if (result.profit > 0) sym.wins++; else sym.losses++;
  sym.pnl = Math.round((sym.pnl + result.profit) * 100) / 100;
  if (result.profit > sym.bestTrade) sym.bestTrade = result.profit;
  if (result.profit < sym.worstTrade) sym.worstTrade = result.profit;

  if (!tracker.pairStrategyBreakdown) tracker.pairStrategyBreakdown = {};
  const psKey = `${result.symbol}|${result.strategy}`;
  if (!tracker.pairStrategyBreakdown[psKey]) {
    tracker.pairStrategyBreakdown[psKey] = { trades: 0, wins: 0, losses: 0, pnl: 0 };
  }
  const ps = tracker.pairStrategyBreakdown[psKey];
  ps.trades++;
  if (result.profit > 0) ps.wins++; else ps.losses++;
  ps.pnl = Math.round((ps.pnl + result.profit) * 100) / 100;

  tracker.compoundMultiplier = getCompoundMultiplier(tracker, state.config.enableCompounding);
  tracker.currentPhase = getGoalPhase(tracker);

  if (tracker.currentPhase === 'target_reached') {
    addActivity(userId, {
      type: 'info',
      message: `WEEKLY TARGET REACHED! $${tracker.currentProfit} profit achieved (target: $${tracker.weeklyTarget}). Switching to capital preservation mode.`,
    });
  }

  state.pnlSession = tracker.currentProfit;

  // ── Strategy Performance Weights (self-correction loop) ────────────
  if (!state.strategyPerformanceWeights) {
    state.strategyPerformanceWeights = Object.fromEntries(ALL_STRATEGY_KEYS.map(k => [k, 1.0]));
  }
  const strat = result.strategy;
  const weights = state.strategyPerformanceWeights;
  if (weights[strat] !== undefined) {
    weights[strat] = result.profit > 0
      ? Math.min(2.0, weights[strat] + 0.05)
      : Math.max(0.2, weights[strat] - 0.08);
  }
  // Mean-reversion decay — all weights drift back toward 1.0 by 1% per trade
  for (const k of Object.keys(weights)) {
    weights[k] = Math.round((weights[k] * 0.99 + 1.0 * 0.01) * 1000) / 1000;
  }

  // ── Kelly Criterion Stats Update ────────────────────────────────────
  if (!tracker.kellyStats) tracker.kellyStats = {};
  if (!tracker.kellyStats[strat]) tracker.kellyStats[strat] = { wins: 0, losses: 0, totalRR: 0 };
  const ks = tracker.kellyStats[strat];
  if (result.profit > 0) {
    ks.wins++;
    ks.totalRR += Math.abs(result.profit / Math.max(state.config.baseLotSize * 10, 0.01));
  } else {
    ks.losses++;
  }

  // ── Drawdown Shield ─────────────────────────────────────────────────
  if (!state.sessionHighWatermark) state.sessionHighWatermark = 0;
  // BUG 4 FIX: sessionHighWatermark was never reset between trading days,
  // so yesterday's peak permanently tripped today's shield from the first
  // trade. Reset both the watermark and shield at each calendar day boundary.
  {
    const shieldDate = todayPropTradingDayKey();
    if ((state as any)._shieldResetDate !== shieldDate) {
      (state as any)._shieldResetDate = shieldDate;
      state.sessionHighWatermark = 0;
      if (state.drawdownShieldActive) {
        state.drawdownShieldActive = false;
        addActivity(userId, { type: 'info', message: '🌅 New trading day — drawdown shield reset, watermark cleared.' });
      }
    }
  }
  if (state.pnlSession > state.sessionHighWatermark) {
    state.sessionHighWatermark = state.pnlSession;
  }
  const shieldThresholdDollar = state.config.accountBalance * (state.config.drawdownShieldThreshold || 3) / 100;
  const wasShieldActive = state.drawdownShieldActive;
  if (!state.drawdownShieldActive && state.pnlSession < state.sessionHighWatermark - shieldThresholdDollar && state.sessionHighWatermark > 0) {
    state.drawdownShieldActive = true;
    addActivity(userId, {
      type: 'info',
      message: `🛡️ DRAWDOWN SHIELD ACTIVATED — session dropped $${Math.abs(state.pnlSession - state.sessionHighWatermark).toFixed(2)} from peak $${state.sessionHighWatermark.toFixed(2)}. Switching to Sniper-only, 0.25% risk to protect gains.`,
    });
  } else if (wasShieldActive && state.pnlSession >= state.sessionHighWatermark - state.config.accountBalance * 0.01) {
    state.drawdownShieldActive = false;
    addActivity(userId, {
      type: 'info',
      message: `✅ Drawdown shield disengaged — session P&L recovered. Full strategy arsenal resuming.`,
    });
  }

  // ── Daily P&L tracking for loss limit ─────────────────────────────
  // Reset pnlToday on calendar day change (prevent yesterday's losses counting toward today's limit)
  const todayDate = todayPropTradingDayKey();
  if ((state as any)._pnlTodayDate !== todayDate) {
    (state as any)._pnlTodayDate = todayDate;
    state.pnlToday = 0;
    // New day → yesterday's halts no longer apply (mirrors the scan-start rollover).
    state.dailyProfitHalted = false;
    state.dailyProfitHaltedAt = null;
    state.dailyLossHalted = false;
    (state as any)._softLossHalt = false;
    state.dailyLossHaltedAt = null;
  }
  state.pnlToday = Math.round((state.pnlToday + result.profit) * 100) / 100;
  checkDailyLossLimit(userId);
  checkDailyProfitTarget(userId);
  checkMaxDrawdownBreakers(userId); // enforce user-set maxDrawdownPct / maxDailyLossPct

  // ── Update challenge daily P&L history on trade close ─────────────
  if (state.config.consistencyEnforcementEnabled && state.config.propFirmMode) {
    const today = todayPropTradingDayKey();
    state.challengeDailyPnL[today] = state.pnlToday;
  }

  // ── Decrement open position count on every trade close ────────────
  // openPositionCount was being incremented on open but never decremented —
  // causing it to accumulate and permanently block new trades after a few closes.
  if (state.openPositionCount > 0) {
    state.openPositionCount = Math.max(0, state.openPositionCount - 1);
  }

  // ── BUG 1 FIX: Clean up stale positionTrailState for closed pair ──
  // When a position on this symbol closes, remove its trail state so
  // that if the same symbol is re-entered the new position gets a clean
  // SAR/peak — not the values from the old trade which could be completely
  // wrong (e.g. a peak from +40% run applied to a fresh entry at current price).
  if (state.positionTrailState && result.symbol) {
    Object.keys(state.positionTrailState).forEach(key => {
      if (key === result.symbol || key.toUpperCase().includes(result.symbol.toUpperCase())) {
        delete state.positionTrailState[key];
      }
    });
  }

  // ── T003: Update per-pair consecutive loss tracking in brain ──────
  // This is now only a fast in-between-rebuild nudge. The authoritative value is
  // recomputed from closed trades by computeLossStreak() in runBrainLearning on
  // every 60s rebuild, so an increment missed here self-corrects within a minute
  // instead of being lost forever.
  //
  // Symbol keys are matched loosely: the brain keys pairs as 'GBPJPY' while a
  // broker can close 'GBPJPY.PRO' or 'GBP/JPY'. An exact lookup silently no-oped
  // on those, so the pair that most needed the cooldown never got one.
  const brainForUser = (global as any).veddAIBrain?.[userId];
  const _normSym = (v: any) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (brainForUser?.pairKnowledge && result.symbol) {
    const _want = _normSym(result.symbol);
    const _key = Object.keys(brainForUser.pairKnowledge).find((k) => _normSym(k) === _want)
      // Fall back to a prefix match so 'GBPJPY.PRO' still finds 'GBPJPY'.
      ?? Object.keys(brainForUser.pairKnowledge).find((k) => {
        const n = _normSym(k);
        return n.length >= 6 && (_want.startsWith(n) || n.startsWith(_want));
      });
    if (_key) {
      const pk = brainForUser.pairKnowledge[_key];
      if (result.profit < 0) {
        // One signal closes on several accounts within seconds; count it once.
        // Each fill used to add 1, so one losing signal on 3 accounts tripped
        // the 3-loss cooldown immediately (2026-10-19 scan).
        const _lastMs = pk.lastLossAt ? new Date(pk.lastLossAt).getTime() : 0;
        if (Date.now() - _lastMs > 180_000) pk.consecutiveLossesToday = (pk.consecutiveLossesToday || 0) + 1;
        pk.lastLossAt = new Date().toISOString();
      } else {
        pk.consecutiveLossesToday = 0; // reset on win
      }
    }
  }

  // ── Post-loss direction lock ────────────────────────────────────────
  // After a loss on a pair, same direction is locked for 45 min.
  // This prevents "double-down" re-entries that compound losses.
  // Override is available for 85%+ confidence + surging volume (checked in processDecision).
  if (result.profit < 0 && result.symbol && result.direction) {
    if (!state.pairDirectionLock) state.pairDirectionLock = {};
    const existingLock = state.pairDirectionLock[result.symbol];
    const lossCount = existingLock?.direction === result.direction
      ? (existingLock.lossCount || 0) + 1
      : 1;
    // After 2 consecutive same-direction losses, extend lock to 90 minutes
    const lockMinutes = lossCount >= 2 ? 90 : 45;
    state.pairDirectionLock[result.symbol] = {
      direction: result.direction.toUpperCase(),
      lockedUntil: Date.now() + lockMinutes * 60 * 1000,
      lossCount,
    };
    addActivity(userId, {
      type: 'info',
      symbol: result.symbol,
      message: `🔒 Direction lock: ${result.symbol} ${result.direction} locked for ${lockMinutes} min after loss (loss #${lossCount}). Need 85%+ confidence + surging volume to override.`,
    });
  } else if (result.profit > 0 && result.symbol && result.direction) {
    // Win clears the direction lock for that pair
    if (state.pairDirectionLock?.[result.symbol]) {
      delete state.pairDirectionLock[result.symbol];
    }
  }

  // ── Autonomous adaptation — fires on every trade close ────────────
  // 2026-11-05: after the 03:47 restart a replay of old EA deals fired "5
  // consecutive losses — COOLING OFF 45 min", an 85% floor and 4 pair
  // soft-blocks within one second. Only closes newer than the engine start
  // (2-min grace) adapt the Mind.
  const _closedMs = result.closedAt != null ? new Date(result.closedAt as any).getTime() : NaN;
  const _startMs = state.startedAt ? Date.parse(state.startedAt) : NaN;
  const _staleClose = Number.isFinite(_closedMs) && Number.isFinite(_startMs) && _closedMs < _startMs - 2 * 60_000;
  if (!_staleClose) runAutonomousAdaptation(userId, {
    profit: result.profit,
    symbol: result.symbol || '',
    strategy: result.strategy || 'unknown',
  });

  // ── Auto-retrain brain every 3 trade results ───────────────────────
  state.tradesSinceLastLearn = (state.tradesSinceLastLearn || 0) + 1;
  if (state.tradesSinceLastLearn >= 3) {
    state.tradesSinceLastLearn = 0;
    autoRetainBrain(userId).then(() => {
      addActivity(userId, { type: 'info', message: '🧠 Brain updated after 3 new trade results' });
    });
  }

  // Keyed by the trading week. This was substring(0, 8) of the date — "2026-10-"
  // — i.e. one key per MONTH, so a restart mid-month restored an earlier week.
  const weekKey = `${userId}_${tracker.weekStartedAt}`;
  goalTrackerCache[weekKey] = { ...tracker };

  if (state.modelLocked && state.openPositionCount === 0) {
    state.modelLocked = false;
    addActivity(userId, {
      type: 'info',
      message: 'All positions closed — AI model switch lock released. You can now change models.',
    });
  }
}

export function convertToCandles(bars: Array<{ timestamp: number; open: number; high: number; low: number; close: number; volume: number }>): CandleData[] {
  return bars.map(b => ({ t: b.timestamp, o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume }));
}

async function scanMarkets(userId: number): Promise<void> {
  const state = engineStates[userId];
  if (!state || state.status !== 'running' || state.currentlyScanning) { if (state && !(state as any)._scanSkipLoggedAt || Date.now()-((state as any)?._scanSkipLoggedAt||0)>3600000) { if(state)(state as any)._scanSkipLoggedAt=Date.now(); console.log(`[fx-scan] skip user=${userId} status=${state?.status} scanning=${state?.currentlyScanning}`); } return; }
  if (!isFxLeader()) { console.log(`[fx-scan] skip user=${userId} not leader`); return; } // another instance owns the FX engines — see fxLeader below

  // Keep the TradeLocker balance cache live while the engine runs. The
  // tradelocker-sync loop only refreshes users marked active (UI or a trade in
  // the last 15 min); without this the account-safety gate saw no TL data
  // whenever the app was closed and fell back to the MT5 terminal's numbers.
  import('./tradelocker-sync').then(m => m.markTlUserActive(userId)).catch(() => {});

  state.currentlyScanning = true;
  state.scanCount++;
  state.lastScanAt = new Date().toISOString();
  // ── Scan generation token (Dec 14 scan-hang fix) ─────────────────────────
  // The watchdog abandons a scan that exceeds its cap and clears
  // currentlyScanning so the chain can reschedule — but the abandoned scan
  // kept running and its finally then cleared the flag of the NEXT scan,
  // letting scans overlap and compete for the rate limiter / AI pool. Each
  // scan now owns a generation; only the current generation may clear the
  // flag, and a scan whose generation was superseded (watchdog bump) aborts
  // before the news/AI/trade steps instead of interfering with its successor.
  const scanGen = ((state as any)._scanGen = (((state as any)._scanGen as number) || 0) + 1);
  const scanStartedAt = Date.now();
  const scanStats = { ok: 0, failed: 0, timedOut: 0, skipped: 0, total: 0, started: false };
  const isStaleScan = () => (state as any)._scanGen !== scanGen;
  const clearScanningIfMine = () => { if (!isStaleScan()) state.currentlyScanning = false; };

  // ── Challenge session filter ──────────────────────────────────────────────
  // When enabled, only scan during the London–NY overlap (13:00–17:00 UTC).
  // Outside this window the scan exits immediately — no signals, no trades.
  if (state.config.challengeSessionFilterEnabled && state.config.propFirmMode) {
    const utcHour = new Date().getUTCHours();
    const inSession = utcHour >= 13 && utcHour < 17;
    if (!inSession) {
      if (!state.sessionFilterBlocked) {
        state.sessionFilterBlocked = true;
        addActivity(userId, {
          type: 'info',
          message: `🔒 Challenge Session Filter: outside London–NY overlap (13:00–17:00 UTC). Scans paused until 13:00 UTC. Current UTC hour: ${utcHour}:00`,
        });
      }
      clearScanningIfMine();
      return;
    } else if (state.sessionFilterBlocked) {
      state.sessionFilterBlocked = false;
      addActivity(userId, {
        type: 'info',
        message: `✅ Challenge Session Filter: London–NY overlap is OPEN. High-probability window active — scanning resumes.`,
      });
    }
  }

  // ── Prop-day rollover (5 PM ET): clear yesterday's halts ──────────────────
  // dailyProfitHalted / dailyLossHalted were only ever set back to false at
  // engine creation, so a daily-profit-target hit, a consistency-% halt or a
  // daily-loss halt silently stopped ALL scanning until the next redeploy.
  // Roll the day here (scan start) as well as on trade close so the reset
  // happens even when no trade closes overnight.
  {
    const _todayDate = todayPropTradingDayKey();
    if ((state as any)._pnlTodayDate !== _todayDate) {
      const _hadHalt = state.dailyProfitHalted || state.dailyLossHalted;
      (state as any)._pnlTodayDate = _todayDate;
      state.pnlToday = 0;
      state.dailyProfitHalted = false;
      state.dailyProfitHaltedAt = null;
      state.dailyLossHalted = false;
      (state as any)._softLossHalt = false;
    (state as any)._softLossHalt = false;
      state.dailyLossHaltedAt = null;
      if (_hadHalt) addActivity(userId, { type: 'info', message: `🌅 New prop trading day (${_todayDate}, 5 PM ET boundary) — yesterday's daily halt cleared, scanning resumes.` });
    }
  }

  // ── Daily halt: blocks ORDERS, not learning (Dec 15) ─────────────────────
  // This used to early-return the whole scan, so a consistency halt also
  // stopped shadow grading and brain learning and silenced the feed
  // until UTC midnight. Now the scan continues (data, shadows, grading,
  // position management) and processDecision refuses new entries at the
  // order gate. FX_HALT_LEARNING=off restores the old early return.
  {
    const _halt = fxTradingHaltState(state);
    (state as any).tradingHalted = _halt.tradingHalted;
    (state as any).haltedButLearning = _halt.haltedButLearning;
    (state as any).tradingHaltReason = _halt.reason;
    if (_halt.tradingHalted && !fxHaltLearningOn()) {
      clearScanningIfMine();
      return;
    }
    if (_halt.haltedButLearning) {
      // Dedupe: one feed line per halt episode per hour, not per scan.
      const _key = `halt-learning:${_halt.reason}:${todayPropTradingDayKey()}`;
      if ((state as any)._haltLearningKey !== _key
        || Date.now() - (((state as any)._haltLearningAt as number) || 0) > 3_600_000) {
        (state as any)._haltLearningKey = _key;
        (state as any)._haltLearningAt = Date.now();
        addActivity(userId, {
          type: 'info',
          message: `⏸ Trading halted (${_halt.reason}) — new trades blocked until the 5 PM ET prop-day reset, but scanning, shadow grading and brain learning keep running.`,
        });
      }
    }
  }

  // ── Consistency enforcement ───────────────────────────────────────────────
  // Tracks challenge-period daily P&L history and reduces risk dramatically
  // when the user can't afford to lose another day without missing the
  // consistency requirement (e.g. Earn2Trade: 10 of 15 profitable days).
  let consistencyRiskMultiplier = 1.0;
  if (state.config.consistencyEnforcementEnabled && state.config.propFirmMode) {
    const today = todayPropTradingDayKey();
    // Record today's running P&L in the challenge history
    state.challengeDailyPnL[today] = state.pnlToday;
    const periodKeys = Object.keys(state.challengeDailyPnL).sort();
    const recentKeys = periodKeys.slice(-state.config.consistencyPeriodDays);
    const profitableDays = recentKeys.filter(k => (state.challengeDailyPnL[k] ?? 0) > 0).length;
    const tradingDays = recentKeys.length;
    const daysRemaining = state.config.consistencyPeriodDays - tradingDays;
    const daysNeeded = state.config.consistencyMinProfitableDays - profitableDays;
    // If today is currently a losing day, it doesn't count toward profitable days
    const todayIsLosing = state.pnlToday < 0;
    const effectiveProfitableDays = todayIsLosing ? profitableDays : profitableDays;
    const mustWinRemaining = todayIsLosing ? daysNeeded : Math.max(0, daysNeeded - 1);
    if (mustWinRemaining > 0 && daysRemaining <= mustWinRemaining + 1) {
      // Critical: must win every remaining day — switch to micro risk
      consistencyRiskMultiplier = 0.25;
      // Dedupe (Dec 14): this fired on EVERY scan, flooding the feed with the
      // identical alert. Post only when the numbers change or hourly.
      const _consKey = `${profitableDays}/${state.config.consistencyMinProfitableDays}:${mustWinRemaining}:${daysRemaining}:0.25`;
      if ((state as any)._consistencyAlertKey !== _consKey || Date.now() - (((state as any)._consistencyAlertAt as number) || 0) > 3_600_000) {
        (state as any)._consistencyAlertKey = _consKey;
        (state as any)._consistencyAlertAt = Date.now();
        addActivity(userId, {
          type: 'info',
          message: `⚖️ Consistency Alert: ${profitableDays}/${state.config.consistencyMinProfitableDays} profitable days so far. Need ${mustWinRemaining} more in ${daysRemaining} remaining days — risk capped at 25% of normal to protect consistency requirement.`,
        });
      }
    } else if (mustWinRemaining > 0 && daysRemaining <= mustWinRemaining + 3) {
      // Warning: getting tight — half risk
      consistencyRiskMultiplier = 0.5;
    }
    // Store on state for dashboard reporting
    (state as any)._consistencyStatus = { profitableDays, tradingDays, daysRemaining, mustWinRemaining, riskMultiplier: consistencyRiskMultiplier };
  }
  // Apply consistency multiplier to effective risk for this scan (engine reads riskPerTrade from config)
  if (consistencyRiskMultiplier < 1.0) {
    (state as any)._consistencyRiskOverride = consistencyRiskMultiplier;
  } else {
    delete (state as any)._consistencyRiskOverride;
  }

  // ── Consistency: max single-day profit as % of total (FTMO-style rule) ───
  // Different from the "N profitable days" rule above — this caps how much
  // of the TOTAL challenge profit can come from any one day. Once today's
  // gain already accounts for too much of the total, an experienced prop
  // trader stops banking more today rather than jeopardize payout eligibility.
  if (state.config.propFirmMode) {
    // Net denominator, shared formula (consistency-math.ts, Dec 15):
    // ratio = today's positive profit / NET challenge profit (red days
    // included, today included) — the same computation and day series
    // the per-account audit/monitor runs over prop_firm_daily_pnl, so
    // halt and audit can never disagree again. Net ≤ 0 → not
    // measurable → no consistency halt. Threshold value unchanged.
    const _todayStr = todayPropTradingDayKey();
    state.challengeDailyPnL[_todayStr] = state.pnlToday;
    const _consMath = computeConsistency(
      consistencyDaysFromHistory(state.challengeDailyPnL), _todayStr);
    const _consVerdict = consistencyHaltVerdict(_consMath, state.config.maxDailyProfitPctOfTotal ?? 0);
    (state as any).consistencyMath = { ..._consMath, thresholdPct: state.config.maxDailyProfitPctOfTotal ?? 0, halt: _consVerdict.halt };
    if (_consVerdict.halt && !state.dailyProfitHalted) {
      state.dailyProfitHalted = true;
      state.dailyProfitHaltedAt = new Date().toISOString();
      (state as any).tradingHalted = true;
      (state as any).haltedButLearning = fxHaltLearningOn();
      (state as any).tradingHaltReason = 'daily profit / consistency halt active';
      addActivity(userId, {
        type: 'info',
        message: `⚖️ Consistency Rule: ${_consVerdict.reason} — new trades halted today to protect payout eligibility. Scanning, shadow grading and brain learning keep running until the 5 PM ET prop-day reset.`,
      });
    }

    // ── Phase-aware tightening: protect gains as the account nears its target ──
    // A veteran trader gets MORE conservative near a finish line, not less —
    // fewer, higher-conviction trades once most of the target is already banked.
    if ((state.config.weeklyProfitTarget ?? 0) > 0 && consistencyRiskMultiplier === 1.0) {
      // WEEKLY target → compare against the trailing 7 UTC days only. This used
      // to divide by the whole restored history window, so a
      // $4k weekly target vs $11.5k cumulative read as "289% of target" and
      // pinned risk at 50% on every scan indefinitely (2026-09-17 audit).
      const _weekCutoff = new Date(Date.now() - 7 * 86400000).toISOString().split('T')[0];
      const weekProfit = Object.entries(state.challengeDailyPnL)
        .filter(([d]) => d >= _weekCutoff)
        .reduce((s, [, v]) => s + Math.max(0, v ?? 0), 0);
      const pctOfTarget = (weekProfit / state.config.weeklyProfitTarget) * 100;
      if (pctOfTarget >= 80) {
        consistencyRiskMultiplier = 0.5;
        (state as any)._consistencyRiskOverride = consistencyRiskMultiplier;
        // Same dedupe as the consistency alert: on change or hourly, not per scan.
        const _ntKey = `near-target:${Math.round(pctOfTarget / 5) * 5}`;
        if ((state as any)._nearTargetAlertKey !== _ntKey || Date.now() - (((state as any)._nearTargetAlertAt as number) || 0) > 3_600_000) {
          (state as any)._nearTargetAlertKey = _ntKey;
          (state as any)._nearTargetAlertAt = Date.now();
          addActivity(userId, {
            type: 'info',
            message: `🎯 Near Target: ${pctOfTarget.toFixed(0)}% of profit target reached — risk trimmed to 50% to protect gains.`,
          });
        }
      }
    }
  }

  // ── Mind state: cool-off gate ─────────────────────────────────────────────
  // Fires after 3 or 5 consecutive session losses. Engine pauses scanning
  // entirely — no AI calls, no signals — until conditions reset.
  const ms = state.mindState;
  if (ms && ms.coolOffUntil > Date.now()) {
    const remainingMin = Math.ceil((ms.coolOffUntil - Date.now()) / 60000);
    if (state.scanCount % 6 === 0) { // log every ~6 scans to avoid spamming
      addActivity(userId, {
        type: 'info',
        message: `⏸ Mind cool-off active — ${remainingMin} min remaining. Engine protecting capital after consecutive losses.`,
      });
    }
    clearScanningIfMine();
    return;
  }

  // Reset daily mind state metrics at UTC midnight.
  // Guard on `ms`: this runs OUTSIDE the try below, so a restored/legacy state
  // without mindState throwing here would leave currentlyScanning=true and
  // permanently freeze FX scanning for this user (silent death, no crash).
  if (ms) {
    const mindDate = new Date().toISOString().split('T')[0];
    if ((state as any)._mindStateResetDate !== mindDate) {
      (state as any)._mindStateResetDate = mindDate;
      ms.sessionWins = 0;
      ms.sessionLosses = 0;
      ms.sessionConsecutiveLosses = 0;
      ms.sessionConsecutiveWins = 0;
      ms.sessionWinRate = 0.5;
      ms.coolOffUntil = 0;
      ms.adaptedConfidenceFloor = state.config.minConfidence || 70;
      ms.pairSessionWins = {};
      ms.pairSessionLosses = {};
      ms.softBlockedPairs = {};
      ms.hourlyPnL = {};
      addActivity(userId, { type: 'info', message: '🌅 New day — mind state reset. Session counters cleared, confidence floor restored.' });
    }
  }

  // Clean up expired soft-blocked pairs (ms-guarded — see note above)
  if (ms) for (const sym of Object.keys(ms.softBlockedPairs)) {
    if (ms.softBlockedPairs[sym].until < Date.now()) {
      delete ms.softBlockedPairs[sym];
      addActivity(userId, { type: 'info', message: `✅ ${sym} soft-block expired — restored to normal confidence threshold.` });
    }
  }

  try {
    if (!marketDataService.isInitialized()) {
      addActivity(userId, { type: 'error', message: 'Market data service not initialized. Check TWELVE_DATA_API_KEY.' });
      clearScanningIfMine();
      return;
    }

    const brain = (global as any).veddAIBrain?.[userId];
    const config = state.config;

    // ── Friday close capture (for Sunday gap scanner) ──────────────────
    const nowUtc2 = new Date();
    const dayOfWeek = nowUtc2.getUTCDay(); // 5=Friday
    const hourOfDay = nowUtc2.getUTCHours();
    const isFridayClose = dayOfWeek === 5 && hourOfDay >= 21 && hourOfDay < 22;

    // Weekend: don't scan (= don't buy AI calls for) FX/gold/index pairs while
    // their market is shut. Kept during the Friday-close hour so the gap
    // scanner still captures closing prices. Crypto (BTCUSD) keeps scanning.
    const pairsToScan = config.pairs.slice(0, 8).filter((s: string) => isFridayClose || !fxMarketClosedFor(s));
    if (!pairsToScan.length) return;

    // ── Adaptive scan interval log ─────────────────────────────────────
    const adaptiveMs = getAdaptiveScanInterval(config);
    const prevMs = (state as any)._lastAdaptiveMs || config.scanIntervalMs;
    if (adaptiveMs !== prevMs && config.adaptiveScanInterval) {
      (state as any)._lastAdaptiveMs = adaptiveMs;
      const windowName = adaptiveMs === 15000 ? 'London/NY overlap' : adaptiveMs === 30000 ? 'active session' : adaptiveMs === 90000 ? 'Asian session' : 'off-hours';
      addActivity(userId, { type: 'info', message: `⚡ Knowledge: ${windowName} — scanning every ${adaptiveMs / 1000}s for maximum opportunity` });
    }

    addActivity(userId, { type: 'scan', message: `Scanning ${pairsToScan.length} pairs: ${pairsToScan.join(', ')}` });

    const marketAnalysis: Record<string, any> = {};
    const htfPendingPromises: Promise<void>[] = [];
    const htfMarketData: Record<string, HTFBiasData> = {};
    // BUG 3 FIX: Do NOT clear state.htfBiasCache here. If all HTF fetches
    // fail this cycle the cache would be empty and the counter-trend gate
    // would be bypassed for every pair. We accumulate fresh data into the
    // local htfMarketData temp object and only replace the live cache once
    // we confirm at least one pair came back successfully (line ~1143 below).

    // ── Parallel per-pair scan (Dec 14 scan-hang fix) ─────────────────────
    // Was: sequential 8 pairs + an unconditional 8.5s sleep after EVERY pair
    // (68s even on pure cache hits), on top of an unbounded rate-limiter
    // queue and timeout-less provider fetches — scans blew the 300s watchdog
    // repeatedly (~17min apart live). Now: bounded-concurrency pool
    // (FX_SCAN_CONCURRENCY, default 4; FX_SCAN_PARALLEL=off = sequential
    // pool of 1, still without the sleep), each pair raced against
    // FX_PAIR_TIMEOUT_MS (default 20s). A timed-out/failed pair is skipped
    // and counted honestly; the rest proceed. Pair bodies only write
    // per-symbol keys (marketSnapshot/marketAnalysis/HTF list), so parallel
    // execution does not change any gate, sizing, or trade decision.
    scanStats.total = pairsToScan.length;
    scanStats.started = true;
    const scanOnePair = async (symbol: string): Promise<'ok' | 'failed' | 'skipped'> => {
      try {
        const assetType = marketDataService.detectAssetType(symbol);
        const result = await marketDataService.fetchMarketData({
          symbol,
          assetType,
          timeframe: '15m',
          limit: 50,
        });

        if (!result.bars || result.bars.length < 20) return 'skipped';

        // ── Candle-close confirmation: drop the last (live/partial) bar ──────────
        // The final bar in the feed is the CURRENT unfinished M15 candle. It can be
        // 1 second or 14 minutes old. Computing indicators off it creates phantom
        // signals: RSI dips to 28 mid-candle as noise, engine calls BUY, candle
        // closes bearish and the trade is already onside for the wrong direction.
        // Using only confirmed closed bars eliminates this class of false signals.
        const confirmedBars = result.bars.slice(0, -1); // all except live partial candle
        if (confirmedBars.length < 20) return 'skipped';

        const candles = convertToCandles(confirmedBars);
        const indicators = computeAllAdvancedIndicators(candles, 0, symbol, 'M15');

        // currentPrice and change still use the live bar for accurate display/SL calc
        const currentPrice = result.bars[result.bars.length - 1]?.close || 0;
        const prevPrice = result.bars[result.bars.length - 2]?.close || currentPrice;
        const change = prevPrice > 0 ? ((currentPrice - prevPrice) / prevPrice) * 100 : 0;

        // ── Trend detection: use DI lines, not just ADX strength ────────────
        // BUG FIX: Previously trend was only set to BULLISH/BEARISH when ADX > 25.
        // GBP/JPY mild downtrends typically show ADX 15–22 — these were all marked
        // NEUTRAL, causing the voting system to use mean-reversion logic (RSI<38=bull)
        // even in a clear downtrend. The DI lines always show direction regardless of
        // ADX magnitude.
        let trend = 'NEUTRAL';
        const adxData = indicators.adx as any;
        // Keep 0 for the local trend maths below (0 correctly fails every
        // "trend is strong" test), but store UNDEFINED on the snapshot so
        // downstream readers can tell "no data" from "genuinely flat".
        const _adxSnapRaw = adxOrNull(indicators);
        const adxStrength = _adxSnapRaw ?? 0;
        const plusDI = adxData?.plusDI ?? 0;
        const minusDI = adxData?.minusDI ?? 0;
        const diSeparation = Math.abs(plusDI - minusDI);
        if (adxStrength > 20) {
          // Strong trend: ADX > 20 — use DI direction
          trend = plusDI > minusDI ? 'BULLISH' : 'BEARISH';
        } else if (adxStrength > 12 && diSeparation > 8) {
          // Mild trend: DI lines clearly separated even with weak ADX
          trend = plusDI > minusDI ? 'BULLISH' : 'BEARISH';
        }
        // If ADX < 12 or DI lines are close together → genuinely ranging, keep NEUTRAL

        const rsi = indicators.stochastic?.k || 50;
        const atr = indicators.volatilityContext?.currentATR || 0;

        const volumeMetrics = computeVolumeMetrics(confirmedBars); // confirmed bars only

        // Publish USD/JPY so TradeLocker P&L can convert JPY-quoted results to
        // USD with the real cross rate (never the traded pair's own rate).
        const _symUpper = symbol.replace(/[^A-Za-z]/g, '').toUpperCase();
        if (_symUpper === 'USDJPY' && currentPrice > 0) {
          try { setUsdJpyRate(currentPrice); } catch { /* non-fatal */ }
        }
        // Feed the pip-value rate book too, so non-USD-quoted pairs size against
        // real rates instead of the static fallbacks.
        if (currentPrice > 0 && /^[A-Z]{6}$/.test(_symUpper)) {
          try { setFxRate(_symUpper, currentPrice); } catch { /* non-fatal */ }
        }

        state.marketSnapshot[symbol] = {
          price: currentPrice,
          change: Math.round(change * 100) / 100,
          trend,
          rsi: Math.round(rsi),
          atr: Math.round(atr * 100000) / 100000,
          adx: _adxSnapRaw ?? undefined, // undefined = indicator unavailable (NOT flat)
          plusDI,                  // stored for DI-based conflict detection
          minusDI,                 // stored for DI-based conflict detection
          volumeTrend: volumeMetrics.volumeTrend,    // for volume gate in processDecision
          relativeVolume: volumeMetrics.relativeVolume, // raw ratio for gate logic
          updatedAt: new Date().toISOString(),
          // Last confirmed candle stored for Markov current-state lookup in processDecision
          lastConfirmedCandle: confirmedBars.length > 0
            ? { open: confirmedBars[confirmedBars.length - 1].open, close: confirmedBars[confirmedBars.length - 1].close }
            : null,
        };
        // Cache ATR per symbol for post-GPT enforcement
        if (!(state as any)._lastATR) (state as any)._lastATR = {};
        (state as any)._lastATR[symbol] = atr;

        // ── T003: Pre-scan brain enforcement (session/hour/ATR rules) ──
        // The brain's session/hour block used to SKIP the pair here — before
        // analysis — so a blocked pair lost its day type, its Model 1/2 ideas
        // and fresh data for managing an open position (BTCUSD/GBPJPY vanished
        // from every late-NY scan). Now the pair is still analysed; the same
        // rules block NEW ENTRIES via the post-GPT enforcement in processDecision.
        const preScanEnforcement = applyBrainEnforcement(userId, symbol, null, atr, undefined);
        const _entryBlockedReason = preScanEnforcement.allowed ? null : preScanEnforcement.reason;
        const _entryBlockRule = preScanEnforcement.allowed ? null : (preScanEnforcement.rule ?? null);
        if (_entryBlockedReason) addActivity(userId, { type: 'info', symbol, message: `${_entryBlockedReason} (entries only — still analysed for open positions and models)` });
        // Shadow tracking (brain-shadow.ts): resolve open shadows on fresh bars, and
        // while ANY brain block rule is on (typed rule, Dec 14), shadow the H1+H4-aligned direction.
        resolveShadows(userId, symbol, confirmedBars);
        // All-engine strategies (all-engine-strategies.ts): FX's missing
        // canonical strategies (divergence / trend_following / funding_fade)
        // shadow-first on the same confirmed bars. Deterministic, no AI
        // spend, never an order. Kill: ALL_ENGINE_STRATEGIES=off.
        void import('./all-engine-strategies').then(({ runAllEngineShadowHook, aesShouldRun }) => {
          if (!aesShouldRun('fx', userId, symbol)) return;
          return runAllEngineShadowHook({
            engine: 'fx', userId, symbol, seriesKind: 'ohlcv',
            candles: confirmedBars.map((b: any) => ({ t: b.timestamp, o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume })),
          });
        }).catch(() => {});
        if (_entryBlockedReason && shouldShadowFxBlock(_entryBlockRule, (state.config as any).brainShadowEnabled !== false)) {
          const { h1: _sh1, h4: _sh4 } = mtfStack(state, symbol);
          if (_sh1 && _sh4 && _sh1.trend !== 'NEUTRAL' && _sh1.trend === _sh4.trend) {
            // indicators' ATR can be 0; fall back to a 14-bar M15 true range.
            let _shAtr = atr;
            if (!(_shAtr > 0) && confirmedBars.length > 15) {
              const _b = confirmedBars.slice(-15);
              let _tr = 0;
              for (let i = 1; i < _b.length; i++) _tr += Math.max(_b[i].high - _b[i].low, Math.abs(_b[i].high - _b[i - 1].close), Math.abs(_b[i].low - _b[i - 1].close));
              _shAtr = _tr / (_b.length - 1);
            }
            const _shDir = _sh1.trend === 'BULLISH' ? 'BUY' : 'SELL';
            recordShadow(userId, { symbol, direction: _shDir, entry: currentPrice, atr: _shAtr, source: 'trend', reason: _entryBlockedReason, rule: _entryBlockRule },
              (why) => addActivity(userId, { type: 'info', symbol, message: `👻 Shadow not opened: ${symbol} ${_shDir} — ${why}` }),
              (msg) => addActivity(userId, { type: 'info', symbol, message: `👻 Shadow opened: ${symbol} ${msg}` }));
          } else {
            // Why no shadow — H1/H4 must agree on a direction (2026-11-05 diagnostic).
            addActivity(userId, { type: 'info', symbol, message: `👻 Shadow skipped: ${symbol} H1 ${_sh1?.trend ?? 'n/a'} / H4 ${_sh4?.trend ?? 'n/a'} — needs both trending the same way` });
          }
        }

        // ── Build Markov transition matrix for this symbol ───────────────
        // Runs synchronously on confirmedBars — pure math, no I/O, ~1ms per pair.
        // The resulting matrix is cached in markov-chain.ts and used in processDecision.
        try {
          buildTransitionMatrix(symbol, confirmedBars.map(b => ({ open: b.open, close: b.close })));
        } catch { /* non-fatal — engine continues without Markov if it fails */ }

        marketAnalysis[symbol] = {
          ...(_entryBlockedReason ? { entriesBlocked: `Brain block this session/hour — manage open positions only, NO new entries: ${_entryBlockedReason}` } : {}),
          currentPrice,
          change,
          trend,
          plusDI,    // DI lines stored so countIndicatorAlignment can use them
          minusDI,   // even if indicators.adx object doesn't expose them
          adx: indicators.adx,
          rsi: indicators.rsi,
          macd: indicators.macd,
          stochastic: indicators.stochastic,
          vwap: indicators.vwap,
          obv: indicators.obv,
          pivotPoints: indicators.pivotPoints,
          fibonacci: indicators.fibonacci,
          supportResistance: indicators.supportResistance,
          candlePatterns: indicators.candlePatterns,
          sessionContext: indicators.sessionContext,
          volatilityContext: indicators.volatilityContext,
          volumeProfile: indicators.volumeProfile,
          swingPoints: indicators.swingPoints,
          volumeMetrics,
          // Store last confirmed candle for Markov state lookup in processDecision
          lastConfirmedCandle: confirmedBars.length > 0
            ? { open: confirmedBars[confirmedBars.length - 1].open, close: confirmedBars[confirmedBars.length - 1].close }
            : null,
        };

        // ── Fire HTF (H1/H4) fetch in parallel with inter-pair delay ──
        const htfSymbol = symbol;
        const htfAssetType = assetType;
        const primaryTF = (config as any).primaryTimeframe || 'M15';
        const htfTimeframe = primaryTF === 'H1' ? '4h' : '1h';
        if (primaryTF !== 'H1') htfPendingPromises.push(refreshH4Bias(htfSymbol, htfAssetType));
        htfPendingPromises.push((async () => {
          try {
            const htfResult = await marketDataService.fetchMarketData({
              symbol: htfSymbol,
              assetType: htfAssetType,
              timeframe: htfTimeframe,
              limit: 50,
            });
            if (!htfResult.bars || htfResult.bars.length < 15) return;
            // Drop partial live candle on HTF too — same reasoning as M15
            const htfConfirmedBars = htfResult.bars.slice(0, -1);
            if (htfConfirmedBars.length < 14) return;
            const htfCandles = convertToCandles(htfConfirmedBars).reverse(); // newest-first for smcUtils (see computeHtfBias)
            const htfPrice = htfResult.bars[htfResult.bars.length - 1]?.close || 0;
            const bosChoch = detectBOSCHOCH(htfCandles, 'NEUTRAL');
            const wyckoff = detectWyckoff(htfCandles);

            let pdSignal = 'NEUTRAL';
            if (bosChoch.detected && bosChoch.direction) {
              pdSignal = bosChoch.direction === 'BULLISH' ? 'BUY' : 'SELL';
            } else if (wyckoff.detected) {
              if (wyckoff.phase === 'MARKUP' || wyckoff.phase === 'ACCUMULATION') pdSignal = 'BUY';
              else if (wyckoff.phase === 'MARKDOWN' || wyckoff.phase === 'DISTRIBUTION') pdSignal = 'SELL';
            }
            const pd = getPremiumDiscountContext(htfPrice, htfCandles, pdSignal);

            let htfTrend: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = 'NEUTRAL';
            if (bosChoch.detected && bosChoch.direction) {
              htfTrend = bosChoch.direction;
            } else if (wyckoff.detected) {
              if (wyckoff.phase === 'MARKUP' || wyckoff.phase === 'ACCUMULATION') htfTrend = 'BULLISH';
              else if (wyckoff.phase === 'MARKDOWN' || wyckoff.phase === 'DISTRIBUTION') htfTrend = 'BEARISH';
            }

            htfMarketData[htfSymbol] = {
              trend: htfTrend,
              bosChoch,
              premiumDiscount: { zone: pd.zone, aligns: pd.aligns, description: pd.description },
              wyckoff,
            };
          } catch { /* HTF fetch failed — skip silently */ }
        })());

        return 'ok';
      } catch (err: any) {
        addActivity(userId, { type: 'error', symbol, message: `Scan failed: ${err.message}` });
        return 'failed';
      }
    };
    {
      const pairTimeoutMs = Number(process.env.FX_PAIR_TIMEOUT_MS) || 20_000;
      const concurrency = process.env.FX_SCAN_PARALLEL === 'off'
        ? 1
        : Math.max(1, Math.min(8, Number(process.env.FX_SCAN_CONCURRENCY) || 4));
      let nextPairIdx = 0;
      const runPairWorker = async (): Promise<void> => {
        while (nextPairIdx < pairsToScan.length) {
          const symbol = pairsToScan[nextPairIdx++];
          let timer: any;
          const outcome = await Promise.race([
            scanOnePair(symbol),
            new Promise<'timedOut'>(r => { timer = setTimeout(() => r('timedOut'), pairTimeoutMs); }),
          ]);
          clearTimeout(timer);
          if (outcome === 'ok') scanStats.ok++;
          else if (outcome === 'failed') scanStats.failed++;
          else if (outcome === 'skipped') scanStats.skipped++;
          else {
            scanStats.timedOut++;
            addActivity(userId, { type: 'error', symbol, message: `⏱ ${symbol} scan timed out after ${Math.round(pairTimeoutMs / 1000)}s — pair skipped this cycle, others continue.` });
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(concurrency, pairsToScan.length) }, () => runPairWorker()));
    }

    // ── Friday close capture ───────────────────────────────────────────
    if (isFridayClose) {
      for (const [sym, data] of Object.entries(marketAnalysis) as [string, any][]) {
        if (data.currentPrice > 0) state.lastFridayClose[sym] = data.currentPrice;
      }
    }

    // ── Cross-Asset Leading Indicators ─────────────────────────────────
    const crossAssets: Record<string, any> = {};
    // Parallel + bounded (Dec 14): was sequential with a 3s sleep each.
    await Promise.all(['USDI', 'XAUUSD', 'US30']
      .filter(crossSym => !pairsToScan.includes(crossSym))
      .map(async (crossSym) => {
        try {
          const assetType = marketDataService.detectAssetType(crossSym);
          const result = await Promise.race([
            marketDataService.fetchMarketData({ symbol: crossSym, assetType, timeframe: '15m', limit: 25 }),
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error('cross-asset fetch timeout')), Number(process.env.FX_PAIR_TIMEOUT_MS) || 20_000)),
          ]);
          if (result.bars && result.bars.length >= 10) {
            const bars = result.bars;
            const current = bars[bars.length - 1].close;
            const ma10 = bars.slice(-10).reduce((s: number, b: any) => s + b.close, 0) / 10;
            crossAssets[crossSym] = { price: current, trend: current > ma10 * 1.001 ? 'UP' : current < ma10 * 0.999 ? 'DOWN' : 'FLAT' };
          }
        } catch { /* skip if unavailable */ }
      }));

    // ── Settle any in-flight HTF fetches (fired in parallel during M15 loop) ──
    const htfLabel = ((config as any).primaryTimeframe || 'M15') === 'H1' ? 'H4' : 'H1';
    if (htfPendingPromises.length > 0) {
      // Bounded settle (Dec 14): proceed with whatever HTF landed within
      // FX_HTF_TIMEOUT_MS (default 25s) instead of waiting unbounded.
      const htfTimeoutMs = Number(process.env.FX_HTF_TIMEOUT_MS) || 25_000;
      const htfSettled = await Promise.race([
        Promise.allSettled(htfPendingPromises).then(() => true),
        new Promise<boolean>(r => setTimeout(() => r(false), htfTimeoutMs)),
      ]);
      if (!htfSettled) addActivity(userId, { type: 'info', message: `📊 HTF bias: settle timed out after ${Math.round(htfTimeoutMs / 1000)}s — proceeding with ${Object.keys(htfMarketData).length}/${pairsToScan.length} pairs landed so far.` });
      const htfCount = Object.keys(htfMarketData).length;
      if (htfCount > 0) {
        // Merge, never replace: a partial settle must not wipe the previous
        // good read for pairs that didn't land this cycle (they'd go n/a).
        state.htfBiasCache = { ...(state.htfBiasCache || {}), ...htfMarketData };
        addActivity(userId, { type: 'info', message: `📊 HTF bias loaded for ${htfCount}/${pairsToScan.length} pairs (${htfLabel} structure)` });
        // Model 1 / Model 2 shadow cycle — records day type + what each model
        // would trade. Never places orders; leader only; fire-and-forget.
        if (isFxLeader()) {
          void import('./fx-models').then((m) => m.runFxModelsCycle(userId, {
            marketAnalysis, snapshot: state.marketSnapshot || {}, mtf: (sym: string) => mtfStack(state, sym),
          })).catch(() => {});
        }
      } else {
        addActivity(userId, { type: 'info', message: `📊 HTF bias: all ${htfLabel} fetches failed — trading without HTF filter this cycle` });
      }
    }

    // ── Event-Triggered Scan Detection ────────────────────────────────
    const triggerPairs: string[] = [];
    const prevSnapshot = state.lastIndicatorSnapshot || {};
    const now2 = Date.now();
    for (const [sym, data] of Object.entries(marketAnalysis) as [string, any][]) {
      const prev = prevSnapshot[sym];
      const lastTrigger = state.lastTriggerAt[sym] || 0;
      if (now2 - lastTrigger < 30000) continue; // cooldown
      if (!prev) continue;
      const rsiNow = data.rsi?.value || data.stochastic?.k || 50;
      const rsiPrev = prev.rsi || 50;
      const vm = data.volumeMetrics as VolumeMetrics | undefined;
      const adxNow = (data.adx as any)?.adx || 0;
      const adxPrev = prev.adx || 0;
      let triggerReason = '';
      if (rsiPrev > 32 && rsiNow <= 30) triggerReason = `RSI crossed oversold (${rsiNow.toFixed(1)}) on ${sym} — evaluate BUY entry`;
      else if (rsiPrev < 68 && rsiNow >= 70) triggerReason = `RSI crossed overbought (${rsiNow.toFixed(1)}) on ${sym} — evaluate SELL entry`;
      else if (vm && vm.relativeVolume >= 2 && (prev.relVol || 0) < 2) triggerReason = `Volume SURGE on ${sym} (${vm.relativeVolume}x) — momentum breakout likely`;
      else if (adxPrev < 25 && adxNow >= 25) triggerReason = `ADX crossed 25 on ${sym} — trend emerging, enter with momentum`;
      if (triggerReason) {
        triggerPairs.push(triggerReason);
        state.lastTriggerAt[sym] = now2;
        addActivity(userId, { type: 'info', symbol: sym, message: `🚨 TRIGGER: ${triggerReason}` });
      }
    }
    // Save snapshot for next scan comparison
    state.lastIndicatorSnapshot = Object.fromEntries(
      Object.entries(marketAnalysis).map(([sym, data]: [string, any]) => [sym, {
        rsi: data.rsi?.value || data.stochastic?.k || 50,
        adx: (data.adx as any)?.adx || 0,
        relVol: (data.volumeMetrics as VolumeMetrics | undefined)?.relativeVolume || 1,
      }])
    );
    // Schedule an extra triggered scan in 12 seconds if triggers fired.
    // BUG 16 FIX: removed !state.currentlyScanning guard — it was always
    // true here (we're still inside the scan), silently killing every
    // triggered follow-up scan. scanMarkets() already has its own guard
    // at the top, so the setTimeout is safe to schedule unconditionally.
    if (triggerPairs.length > 0) {
      // Crash-hunt hardening: was a bare fire-and-forget — a rejection here
      // surfaced only as an anonymous unhandled rejection.
      setTimeout(() => {
        scanMarkets(userId).catch((err) => recordProcessError('guardedJob', err, 'fx-engine-scan-triggered'));
      }, 12000);
    }

    const analyzedPairs = Object.keys(marketAnalysis);
    if (analyzedPairs.length === 0) {
      addActivity(userId, { type: 'info', message: 'No market data available for any pair. Waiting for next scan.' });
      clearScanningIfMine();
      return;
    }

    addActivity(userId, { type: 'info', message: `Market data collected for ${analyzedPairs.length} pairs. Fetching news & volume context...` });

    // Watchdog-abandoned scan: a newer scan owns the engine now. Abort before
    // news/AI/trades so the abandoned scan cannot compete with or trade
    // alongside its successor (generation token, Dec 14).
    if (isStaleScan()) {
      addActivity(userId, { type: 'info', message: '⏱ Abandoned scan superseded by a newer scan — stopping before news/AI so scans do not overlap.' });
      return;
    }

    // Bounded news fetch (Dec 14): was unbounded. On timeout, proceed with an
    // empty headline/event context but FAIL CLOSED on the blackout verdict
    // (highImpactSoon=true) — unknown news state must hold new entries for
    // this one cycle, never silently waive the news blackout. Position
    // management and shadow grading below still run.
    const newsTimeoutMs = Number(process.env.FX_NEWS_TIMEOUT_MS) || 15_000;
    const newsContext: NewsContext = await Promise.race([
      fetchNewsContext(pairsToScan),
      new Promise<NewsContext>(r => setTimeout(() => r({
        headlines: [],
        economicEvents: [],
        highImpactSoon: true,
        highImpactSoonOrb: true,
        marketSentiment: 'neutral',
        tradingWindowWarning: `News fetch timed out after ${Math.round(newsTimeoutMs / 1000)}s — blackout status unknown, new entries held this cycle.`,
        lastEventAt: null,
      }), newsTimeoutMs)),
    ]);
    if (newsContext.tradingWindowWarning) {
      addActivity(userId, { type: 'info', message: `⚠ ${newsContext.tradingWindowWarning}` });
    }
    if (newsContext.headlines.length > 0) {
      addActivity(userId, { type: 'info', message: `News sentiment: ${newsContext.marketSentiment.toUpperCase()} | ${newsContext.headlines.length} headlines | ${newsContext.economicEvents.length} upcoming events` });
    }
    // Daily sentiment brief (sentiment-brief.ts): the shared brief rides
    // into this scan's AI context next to the news context, and a crash
    // day also posts a plain-words warning on the same activity surface
    // as the trading-window warning. Context only — no gate, sizing or
    // blackout reads it, and a missing brief changes nothing.
    const sentimentBrief = await getSentimentBrief().catch(() => null);
    if (sentimentBrief) {
      newsContext.sentimentBriefLine = formatSentimentBriefLine(sentimentBrief);
      const crashWarning = formatSentimentCrashWarning(sentimentBrief);
      if (crashWarning) {
        addActivity(userId, { type: 'info', message: `⚠ ${crashWarning}` });
      }
    }

    const volumeSummary = Object.entries(marketAnalysis)
      .filter(([_, d]: [string, any]) => d.volumeMetrics?.isHighActivity)
      .map(([sym]: [string, any]) => sym);
    if (volumeSummary.length > 0) {
      addActivity(userId, { type: 'info', message: `High volume detected: ${volumeSummary.join(', ')}` });
    }

    (state as any)._lastMarketAnalysis = marketAnalysis; // reused by the fast position monitor
    const currentOpenPositions = await getMergedOpenPositions(userId, marketAnalysis);
    await manageXauProfitLock(userId, currentOpenPositions).catch((e: any) => console.error('[XAU lock] scan pass failed (non-fatal):', e?.message));
    await manageBtcTrail(userId, currentOpenPositions, marketAnalysis).catch((e: any) => console.error('[BTC trail] scan pass failed (non-fatal):', e?.message));
    await manageProfitLock(userId, currentOpenPositions, marketAnalysis).catch((e: any) => console.error('[Profit lock] scan pass failed (non-fatal):', e?.message));
    await applyServerSideTrails(userId, currentOpenPositions, marketAnalysis);
    await applyTrailBrainFx(userId, currentOpenPositions, marketAnalysis).catch((e: any) => console.error('[trail-brain] FX scan pass failed (non-fatal):', e?.message));

    // NOTE: Composite Autonomous (Markov × Polymarket) trading has been moved to
    // the standalone Polymarket Engine (/polymarket-engine page). It no longer
    // fires trades on TradeLocker/MT5 from this engine.

    // Second stale check (Dec 14): if the watchdog abandoned this scan while
    // it was in position management, do not go on to ORB/AI trading steps
    // alongside the successor scan.
    if (isStaleScan()) {
      addActivity(userId, { type: 'info', message: '⏱ Abandoned scan superseded by a newer scan — stopping before ORB/AI so scans do not overlap.' });
      return;
    }

    // ── ORB Autonomous Scan ────────────────────────────────────────────────────
    // Runs only during 9:30 AM – 2:00 PM EST. Fires breakout+retest trades
    // when SS AI Bot score ≥ 70. One trade per pair per day.
    try { await runORBAutonomousScan(userId); } catch { /* non-fatal */ }

    // Wall-clock cap: each AI call is maxRetries×90s and the failover chain runs
    // serially across up to 6 providers, so a rate-limit (429) storm — exactly
    // what shared-budget contention with Sol/crypto causes — could otherwise hold
    // currentlyScanning for many minutes and silently freeze FX scanning (the
    // fixed-interval tick returns early every time while the guard is held). Bound
    // the whole AI-analysis step; on timeout we abandon this cycle and the finally
    // resets the guard so the next interval scans fresh.
    const _scanCtl: ScanCtl = { scanId: `${userId}-${Date.now()}`, cancelled: false, fallbackDone: false };
    if (fxRulesShadowOn()) void import('./fx-decision-shadow').then(m => m.resolveDecisionShadow()).catch(() => {});
    try {
      await Promise.race([
        runAILiveAnalysis(userId, marketAnalysis, brain, newsContext, crossAssets, triggerPairs, htfMarketData, _scanCtl),
        new Promise((_, reject) => setTimeout(
          () => reject(new Error('AI live analysis exceeded 150s wall-clock cap — abandoning this scan cycle')),
          150_000,
        )),
      ]);
    } catch (capErr) {
      // Per-scan cancel: a late AI answer is dropped in hybrid mode; in ai mode
      // behaviour is unchanged (the error propagates exactly as before).
      _scanCtl.cancelled = true;
      if (fxDecisionMode() === 'hybrid' && _scanCtl.fallback) {
        try { await _scanCtl.fallback('timeout'); } catch { /* fall through to the original error */ }
      } else if (fxRulesShadowOn()) {
        void import('./fx-decision-shadow').then(m => m.logDecisionShadow({ userId, scanId: _scanCtl.scanId, lane: 'ai', mode: fxDecisionMode(), aiStatus: 'timeout' })).catch(() => {});
      }
      throw capErr;
    }

  } catch (err: any) {
    addActivity(userId, { type: 'error', message: `Scan cycle error: ${err.message}` });
  } finally {
    // Honest scan-complete feed (Dec 14): duration + per-pair outcome counts,
    // so a slow/hung scan is visible in the feed instead of silent gaps.
    if (scanStats.started) {
      const durS = ((Date.now() - scanStartedAt) / 1000).toFixed(1);
      addActivity(userId, { type: 'scan', message: `✅ Scan complete in ${durS}s — ${scanStats.ok}/${scanStats.total} pairs ok${scanStats.failed ? `, ${scanStats.failed} failed` : ''}${scanStats.timedOut ? `, ${scanStats.timedOut} timed out` : ''}${scanStats.skipped ? `, ${scanStats.skipped} skipped (insufficient bars)` : ''}.` });
    }
    clearScanningIfMine();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// INDUSTRY-STANDARD TRAIL CALCULATION FUNCTIONS
// All return the new absolute SL price. Ratchet logic (only moves SL in the
// favourable direction) is applied in applyServerSideTrails() after calling these.
// ─────────────────────────────────────────────────────────────────────────────

// Deterministic staged trailing (the DEFAULT method). Previously this was a no-op
// and all breakeven/trailing was left to the AI — winners routinely round-tripped
// back to the original SL. This locks profit mechanically as the trade advances:
//   ≥15 pips → breakeven + buffer    ≥25 → lock +10    ≥40 → lock +20
//   ≥60 → trail 25 pips behind price (lock the rest)
// Returns the candidate SL; the caller only applies it if it's an improvement.
function computeStagedVolumeSL(position: any, config?: { breakevenBufferPips?: number }): number {
  const pipSize = getPipSize(position.symbol || '');
  if (!position.openPrice || !position.currentPrice || pipSize <= 0) return 0;
  const isBuy = position.direction === 'BUY';
  const pips = isBuy
    ? (position.currentPrice - position.openPrice) / pipSize
    : (position.openPrice - position.currentPrice) / pipSize;
  // Breakeven only at 1R (and never under 15 pips), locked at entry + 2 pips.
  // 2026-10-22: the old "+10 pips → stop at exact entry" scratched GBPUSD and
  // USDJPY within ~6 min of entry; spread/slippage made each "breakeven" a
  // −2 to −3 pip loss (−$60–95 at 3–5 lots), and USDJPY then ran +22 pips.
  // R = distance to the ORIGINAL stop while that stop is still on the loss side.
  const _origSL = Number(position.originalSL || position.sl) || 0;
  const _slOnLossSide = _origSL > 0 && (isBuy ? _origSL < position.openPrice : _origSL > position.openPrice);
  const rPips = _slOnLossSide ? Math.abs(position.openPrice - _origSL) / pipSize : 0;
  const beAtPips = Math.max(15, rPips);
  void config;

  if (pips < beAtPips) return 0;              // not at 1R yet — leave the original SL
  let lockPips = 2;                           // breakeven + 2 pips (covers spread)
  if (pips >= 60)      lockPips = pips - 25;  // trail 25 behind as it runs
  else if (pips >= 40) lockPips = 20;
  else if (pips >= 25) lockPips = 10;

  return isBuy
    ? position.openPrice + lockPips * pipSize
    : position.openPrice - lockPips * pipSize;
}

export function computeChandelierSL(
  position: any,
  atr: number,
  multiplier: number,
  trailState: { highestHigh: number; lowestLow: number },
): number {
  const price = position.currentPrice;
  if (!price || price <= 0) return position.sl || 0;
  // Fallback ATR when no live ATR is available: 50 pips in the pair's own
  // pip size. The old flat 0.0050 (JPY 0.50) was an FX-sized distance — on
  // XAUUSD/BTCUSD/indices the chandelier stop landed ~$0.0075 behind the
  // extreme, i.e. at the price, so the trail instantly stopped out or was
  // refused every cycle. 50 pips reproduces the old FX/JPY values exactly.
  const effectiveATR = atr > 0 ? atr : 50 * getPipSize(position.symbol || '');
  if (position.direction === 'BUY') {
    if (price > (trailState.highestHigh || 0)) trailState.highestHigh = price;
    return (trailState.highestHigh || price) - effectiveATR * multiplier;
  } else {
    if (!trailState.lowestLow || price < trailState.lowestLow) trailState.lowestLow = price;
    return (trailState.lowestLow || price) + effectiveATR * multiplier;
  }
}

function computeRMultipleSL(position: any, config?: { breakevenBufferPips?: number }): number {
  const openPrice = position.openPrice;
  const originalSL = position.originalSL || position.sl;
  if (!openPrice || !originalSL || originalSL === 0) return position.sl || 0;
  const R = Math.abs(openPrice - originalSL);
  if (R === 0) return position.sl || 0;
  const pnlUnits = position.direction === 'BUY'
    ? (position.currentPrice - openPrice)
    : (openPrice - position.currentPrice);
  const rMultiple = pnlUnits / R;
  if (rMultiple < 1) return position.sl || 0;
  const lockedR = Math.floor(rMultiple) - 1;

  // At 1R (lockedR === 0): apply breakeven buffer pips instead of exact entry
  if (lockedR === 0 && (config?.breakevenBufferPips ?? 0) > 0) {
    const bufferPips = config?.breakevenBufferPips ?? 5;
    const pipSize = getPipSize(position.symbol || '');
    const buffer = bufferPips * pipSize;
    return position.direction === 'BUY'
      ? openPrice + buffer
      : openPrice - buffer;
  }

  if (position.direction === 'BUY') {
    return openPrice + lockedR * R;
  } else {
    return openPrice - lockedR * R;
  }
}

function computeSwingStructureSL(position: any, marketData: any): number {
  const sr = marketData?.supportResistance;
  const price = position.currentPrice;
  if (!sr || !price) return position.sl || 0;
  if (position.direction === 'BUY') {
    const supports: number[] = (sr.supports || []).filter((s: number) => s < price);
    if (supports.length > 0) {
      const nearestSupport = Math.max(...supports);
      const swingSL = nearestSupport * 0.9998;
      if (swingSL > (position.sl || 0)) return swingSL;
    }
  } else {
    const resistances: number[] = (sr.resistances || []).filter((r: number) => r > price);
    if (resistances.length > 0) {
      const nearestResistance = Math.min(...resistances);
      const swingSL = nearestResistance * 1.0002;
      if (!position.sl || swingSL < position.sl) return swingSL;
    }
  }
  return position.sl || 0;
}

function computeParabolicSAR(
  position: any,
  trailState: { sar: number; ep: number; af: number; bullish: boolean },
  initialAF = 0.02,
  maxAF = 0.20,
): number {
  const price = position.currentPrice;
  if (!price) return position.sl || 0;
  const bullish = position.direction === 'BUY';

  if (!trailState.sar) {
    trailState.sar = position.openPrice || price;
    trailState.ep = price;
    trailState.af = initialAF;
    trailState.bullish = bullish;
    return position.sl || 0;
  }

  if (bullish && price > trailState.ep) {
    trailState.ep = price;
    trailState.af = Math.min(maxAF, trailState.af + initialAF);
  } else if (!bullish && price < trailState.ep) {
    trailState.ep = price;
    trailState.af = Math.min(maxAF, trailState.af + initialAF);
  }
  const newSAR = trailState.sar + trailState.af * (trailState.ep - trailState.sar);
  trailState.sar = newSAR;
  return Math.round(newSAR * 100000) / 100000;
}

const TRAIL_METHOD_LABELS: Record<string, string> = {
  staged_volume: 'Staged Volume Trail',
  chandelier: 'Chandelier Exit (ATR-based)',
  r_multiple: 'R-Multiple Ladder',
  swing_structure: 'Swing High/Low Structure',
  parabolic_sar: 'Parabolic SAR',
  none: 'No Trail',
  fixed_pip: 'Fixed Pip Trail',
  profit_lock: 'Profit Lock %',
  stepped_fixed: 'Stepped Fixed Trail',
};

function computeFixedPipTrailSL(
  position: any,
  fixedPips: number,
  trailState: { highestHigh: number; lowestLow: number },
): number {
  const price = position.currentPrice;
  if (!price || price <= 0) return position.sl || 0;
  const pipSize = getPipSize(position.symbol || '');
  const distance = fixedPips * pipSize;
  if (position.direction === 'BUY') {
    if (price > (trailState.highestHigh || 0)) trailState.highestHigh = price;
    const newSL = (trailState.highestHigh || price) - distance;
    return newSL > (position.sl || 0) ? newSL : position.sl || 0;
  } else {
    if (!trailState.lowestLow || price < trailState.lowestLow) trailState.lowestLow = price;
    const newSL = (trailState.lowestLow || price) + distance;
    return (!position.sl || newSL < position.sl) ? newSL : position.sl || 0;
  }
}

function computeProfitLockSL(
  position: any,
  lockPct: number,
  trailState: { peakProfit: number },
): number {
  const price = position.currentPrice;
  const openPrice = position.openPrice;
  if (!price || !openPrice) return position.sl || 0;
  const currentProfit = position.direction === 'BUY' ? (price - openPrice) : (openPrice - price);
  if (currentProfit <= 0) return position.sl || 0;
  if (!trailState.peakProfit || currentProfit > trailState.peakProfit) {
    trailState.peakProfit = currentProfit;
  }
  const lockedProfit = trailState.peakProfit * (lockPct / 100);
  if (lockedProfit <= 0) return position.sl || 0;
  const newSL = position.direction === 'BUY'
    ? openPrice + lockedProfit
    : openPrice - lockedProfit;
  const isBuy = position.direction === 'BUY';
  const currentSL = position.sl || 0;
  if (isBuy) return newSL > currentSL ? newSL : currentSL;
  return (!currentSL || newSL < currentSL) ? newSL : currentSL;
}

function computeSteppedFixedTrailSL(
  position: any,
  fixedPips: number,
  stepPips: number,
  trailState: { highestHigh: number; lowestLow: number },
): number {
  const rawSL = computeFixedPipTrailSL(position, fixedPips, trailState);
  if (rawSL <= 0) return position.sl || 0;
  const pipSize = getPipSize(position.symbol || '');
  const stepSize = stepPips * pipSize;
  const currentSL = position.sl || 0;
  const isBuy = position.direction === 'BUY';
  if (isBuy) {
    return rawSL >= currentSL + stepSize ? rawSL : currentSL;
  } else {
    return (!currentSL || rawSL <= currentSL - stepSize) ? rawSL : currentSL;
  }
}

// Cross-broker open-position view — previously both the trailing-stop loop
// and the AI's own "current open positions" prompt context read ONLY from
// global.mt5OpenPositions, which is populated exclusively by the MT5 EA's
// own account data. A user trading purely (or additionally) through
// TradeLocker had their TL positions invisible to both: the AI never saw
// them to issue MODIFY/CLOSE decisions, and the trail-computation loop
// never ran for them at all — "AI manages trail" was a silent no-op for
// TradeLocker-only positions. This merges each active TL connection's own
// open positions into the same shape MT5 positions use, so both paths see
// the complete picture regardless of which broker is actually holding the trade.
/**
 * ADX, or null when the indicator genuinely has no value.
 *
 * `indicators.ts` correctly returns undefined for a dead ADX, but every
 * consumer coerced it back with `?? 0` — and ADX=0 does not read as "unknown",
 * it reads as the strongest possible RANGING signal. So a missing ADX silently
 * forced trend logic off and pushed the pair into mean-reversion: the LLM
 * prompt literally carried "ADX=0.0", generateRuleBasedSignals fell into its
 * `rsi < 35 => bullish` branch, and selectStrategyForPair chose ranging
 * strategies. This is not an edge case — across 104,868 ai_confirmation_outcomes
 * rows, adx_value has NEVER been non-zero, so this was the permanent state.
 *
 * Callers must treat null as "I don't know" and abstain, never as zero.
 */
export function adxOrNull(src: any): number | null {
  const v = src?.adx?.adx ?? src?.adx?.value ?? (typeof src?.adx === 'number' ? src.adx : undefined);
  const n = Number(v);
  return isFinite(n) && n > 0 ? n : null;
}

/**
 * Broker-agnostic account snapshot for the safety gates.
 *
 * Gate 0 used to read ONLY `global.mt5AccountData` and run its entire body
 * inside `if (_fresh && _snap)`. The MT5 EA has been silent for long stretches,
 * and a TradeLocker/DXtrade-only account never produces that snapshot at all —
 * so free-margin, margin-level, daily-loss and daily-profit protection were all
 * silently skipped for the accounts actually being traded. An account already
 * far down on the day kept opening trades because no MT5 snapshot ever existed.
 *
 * Returns null ONLY when no broker reports anything, in which case the caller
 * must fail CLOSED rather than trade unprotected.
 */
export function getAccountSafetySnapshot(userId: number, state: any, only?: 'mt5' | 'tradelocker'): {
  balance: number; equity: number; freeMargin: number | null; marginLevel: number | null;
  realizedToday: number; floating: number; source: string;
} | null {
  // `only` scopes the snapshot to one broker. The engine gate uses it so an
  // MT5 terminal's own daily loss blocks only MT5 entries, not the
  // TradeLocker prop accounts (2026-11-06: MT5 at -9.7% blocked all 3 TL accounts all day).
  // 1. Prefer a FRESH MT5 snapshot — it carries real margin figures.
  const _raw = (global as any).mt5AccountData?.[userId];
  let _mt5: any = null;
  if (_raw) {
    if (typeof _raw.balance === 'number' && _raw.lastUpdated) _mt5 = _raw;
    else for (const _k of Object.keys(_raw)) {
      const _e = _raw[_k];
      if (_e && typeof _e === 'object' && typeof _e.balance === 'number' && _e.lastUpdated) {
        if (!_mt5 || new Date(_e.lastUpdated) > new Date(_mt5.lastUpdated)) _mt5 = _e;
      }
    }
  }
  if (only !== 'tradelocker' && _mt5?.lastUpdated && Date.now() - new Date(_mt5.lastUpdated).getTime() < 15 * 60 * 1000 && _mt5.balance > 0) {
    const positions = (global as any).mt5OpenPositions?.[userId]?.positions ?? [];
    return {
      balance: _mt5.balance,
      equity: typeof _mt5.equity === 'number' ? _mt5.equity : _mt5.balance,
      freeMargin: typeof _mt5.freeMargin === 'number' ? _mt5.freeMargin : null,
      marginLevel: typeof _mt5.marginLevel === 'number' ? _mt5.marginLevel : null,
      realizedToday: typeof _mt5.dailyPnL === 'number' ? _mt5.dailyPnL : 0,
      floating: positions.reduce((s: number, p: any) => s + (p.profit || 0), 0),
      source: 'mt5',
    };
  }

  // 2. Fall back to the live TradeLocker cache, aggregated across connections.
  //    tradelocker-sync refreshes it every ~20s, but ONLY for users marked
  //    active; scanMarkets marks the engine's user active each scan.
  const _tl = only === 'mt5' ? null : (global as any).tlAccountData?.[userId];
  if (_tl) {
    let balance = 0, equity = 0, margin = 0, freeMargin = 0, seen = 0, freshest = 0;
    for (const acct of Object.values(_tl as Record<string, any>)) {
      const a: any = acct;
      if (!a || typeof a.balance !== 'number' || a.balance <= 0) continue;
      balance += a.balance; equity += (a.equity ?? a.balance);
      margin += (a.margin || 0); freeMargin += (a.freeMargin || 0);
      seen++;
      const t = a.lastUpdated ? new Date(a.lastUpdated).getTime() : 0;
      if (t > freshest) freshest = t;
    }
    // Accept a slightly wider staleness window than MT5: this cache is seeded
    // from the DB on boot, so it is valid before the first live refresh lands.
    if (seen > 0 && balance > 0 && (!freshest || Date.now() - freshest < 30 * 60 * 1000)) {
      const today = todayPropTradingDayKey();
      const realizedToday = Number(state?.challengeDailyPnL?.[today] ?? state?.pnlToday ?? 0) || 0;
      return {
        balance, equity,
        freeMargin: margin > 0 || freeMargin > 0 ? freeMargin : null,
        marginLevel: margin > 0 ? (equity / margin) * 100 : null,
        realizedToday,
        floating: equity - balance, // TradeLocker equity already includes open P&L
        source: `tradelocker(${seen})`,
      };
    }
  }

  return null;
}

async function getMergedOpenPositions(userId: number, marketAnalysis?: Record<string, any>): Promise<any[]> {
  const mt5Positions: any[] = ((global as any).mt5OpenPositions?.[userId]?.positions || [])
    .map((p: any) => ({ ...p, source: 'mt5' }));

  let tlPositions: any[] = [];
  try {
    const allTL = await storage.getUserTradelockerConnections(userId);
    const activeTL = allTL.filter((c: any) => c.isActive);
    const perConn = await Promise.all(activeTL.map(async (tlConn: any) => {
      try {
        const svc = await getTradeLockerService(tlConn);
        const positions = await svc.getPositionsNormalized().catch(() => []);
        return positions.map((p: any) => {
          const symbol = (p.symbol || '').toUpperCase().replace('/', '');
          const direction = p.side.toUpperCase() === 'SELL' ? 'SELL' : 'BUY';
          const currentPrice = marketAnalysis?.[symbol]?.currentPrice ?? p.avgPrice;
          return {
            symbol,
            direction,
            openPrice: p.avgPrice,
            currentPrice,
            sl: 0, // TL's position list doesn't expose the broker-side SL level; the
                   // actual MODIFY call below still sets a real SL on the account —
                   // this only affects the "was this an improvement" comparison.
            tp: 0,
            profit: p.unrealizedPl,
            volume: p.qty,
            brokerSl: Number(p.stopLoss) > 0 ? Number(p.stopLoss) : null,
            openTime: p.openDate ? Math.floor(new Date(p.openDate).getTime() / 1000) : undefined,
            ticket: `tl_${tlConn.id}_${p.id}`,
            source: 'tl',
            connectionId: tlConn.id,
          };
        });
      } catch { return []; }
    }));
    tlPositions = perConn.flat();
  } catch { /* no TL connections — MT5 only */ }

  // DXtrade positions were entirely absent from this list. Everything that reads
  // getMergedOpenPositions() — trailing-stop management, the deterministic
  // reversal-exit, the conflicting-open-position gate, the USD-correlation
  // guard, and the floating-drawdown circuit breaker — was consequently blind
  // to any DXtrade exposure: a DXtrade position got its SL/TP set once at open
  // and was then never trailed or protected by a reversal exit, a hedge against
  // it on another broker was never blocked, and a large DXtrade unrealized loss
  // could breach maxDrawdownPct without the shield ever seeing it. Read failures
  // per connection are swallowed to [] (matching the TL branch above) so one
  // broker's outage can't take down position monitoring for the others.
  let dxPositions: any[] = [];
  try {
    const { pool: _dxPool2 } = await import('../db');
    const dxConns = (await _dxPool2.query(
      `SELECT id, host, username, encrypted_password, domain, account_code FROM dxtrade_connections WHERE user_id=$1 AND is_active=true`,
      [userId],
    )).rows;
    if (dxConns.length > 0) {
      const { getDxtradeService, decryptApiSecret, extractAccountCode } = await import('../dxtrade');
      const perDxConn = await Promise.all(dxConns.map(async (dc: any) => {
        try {
          const svc = getDxtradeService(dc.host, dc.username, decryptApiSecret(dc.encrypted_password), dc.domain, String(dc.id));
          await svc.ensureLoggedIn();
          const acct = dc.account_code || extractAccountCode(await svc.getAccounts());
          if (!acct) return [];
          const positions = await svc.getPositions(acct).catch(() => []);
          return positions.map((p: any) => {
            const symbol = (p.instrument || '').toUpperCase().replace('/', '');
            const direction = p.side === 'SELL' ? 'SELL' : 'BUY';
            const openPrice = Number(p.openPrice) || 0;
            const currentPrice = marketAnalysis?.[symbol]?.currentPrice ?? openPrice;
            // No established DXtrade field name for OPEN-position unrealized P&L
            // in this codebase (only closed-trade P&L field names are documented
            // in getClosedTradesWithPnl). Rather than guess a raw field that may
            // not exist and silently read as 0/undefined, compute it directly
            // from price movement — the same quote→USD JPY correction used for
            // entry sizing elsewhere, so a JPY pair's floating P&L isn't ~150x
            // overstated in the drawdown shield's sum.
            const qty = Number(p.quantity) || 0;
            const dirSign = direction === 'BUY' ? 1 : -1;
            const quoteToUsd = symbol.toUpperCase().endsWith('JPY')
              ? (Number(marketAnalysis?.['USDJPY']?.currentPrice) > 0 ? 1 / Number(marketAnalysis!['USDJPY'].currentPrice) : 1 / 150)
              : 1;
            const profit = openPrice > 0 && currentPrice > 0
              ? (currentPrice - openPrice) * qty * dirSign * quoteToUsd
              : 0;
            return {
              symbol,
              direction,
              openPrice,
              currentPrice,
              // Real broker-side protection when the dxsca payload exposes it
              // (getPositions now extracts sl/tp tolerantly per host); 0 when
              // the host doesn't report them, exactly as before.
              sl: Number(p.sl) || 0,
              tp: Number(p.tp) || 0,
              brokerSl: Number(p.sl) || 0,
              profit,
              volume: qty,
              openTime: p.openTime,
              ticket: `dx_${acct}_${p.positionId ?? ''}`,
              positionCode: p.positionId,
              source: 'dx',
              connectionId: dc.id,
            };
          });
        } catch { return []; }
      }));
      dxPositions = perDxConn.flat();
    }
  } catch { /* no DXtrade connections */ }

  return [...mt5Positions, ...tlPositions, ...dxPositions];
}

// ── XAUUSD profit lock (services/xau-rules.ts) ──────────────────────────────
// Gold tends to run 40–110 points in a trade's favour and then reverse all the
// way to the stop. At +40 the stop moves to +20, then trails 20 behind the best
// price. Stop-only (MODIFY) — the take-profit is left in place, and the stop
// only ever tightens. Runs independently of the user's trailing settings.
const xauPeakPts = new Map<string, number>();   // ticket → best favourable move (points)
const xauLockedPts = new Map<string, number>(); // ticket → stop already set (points in favour)

// BTC profile rule 4: at +2R lock +1R, then trail behind the last 3 H1 swing
// points. The first stop seen on a position is remembered as its initial risk.
const btcInitialStop = new Map<string, number>();
const btcLastStop = new Map<string, number>();
/** For a merged TradeLocker position (ticket tl_<conn>_<id>): its own account + position id. */
function tlTargetOf(pos: any, conns: any[]): { conn: any; positionId: string } | null {
  const m = String(pos?.ticket || '').match(/^tl_(\d+)_(.+)$/);
  if (!m) return null;
  const conn = conns.find((c: any) => c.id === Number(m[1]));
  return conn ? { conn, positionId: m[2] } : null;
}

/** For a merged DXtrade position: its connection row + positionCode. The
 *  merged position carries connectionId + positionCode directly (the ticket
 *  embeds the ACCOUNT code, which itself contains a ':' — parsing it back
 *  out of the ticket string would be guesswork, so the ticket is only a
 *  last-resort fallback via the conn's known account_code prefix). */
function dxTargetOf(pos: any, conns: any[]): { conn: any; positionCode: string } | null {
  const conn = conns.find((c: any) => c.id === Number(pos?.connectionId));
  if (!conn) return null;
  let code = pos?.positionCode ? String(pos.positionCode) : '';
  if (!code && conn.account_code) {
    const prefix = `dx_${conn.account_code}_`;
    if (String(pos?.ticket || '').startsWith(prefix)) code = String(pos.ticket).slice(prefix.length);
  }
  return code ? { conn, positionCode: code } : null;
}

/** Load a user's active DXtrade connection rows (raw table — no storage getter). */
async function loadDxConnections(userId: number): Promise<any[]> {
  try {
    const { pool } = await import('../db');
    const { rows } = await pool.query(
      `SELECT id, host, username, encrypted_password, domain, account_code FROM dxtrade_connections WHERE user_id=$1 AND is_active=true`,
      [userId],
    );
    return rows;
  } catch { return []; }
}

// ── Let the trade breathe (2026-10-30, user) ─────────────────────────────
// No stop is tightened — by the AI, the XAU lock or the BTC trail — until the
// trade is STOP_HOLD_UNTIL_R × its original risk in profit (default 1R). The
// original stop is the planned risk; the trade gets that room. Staged auto-
// trail already waits for max(15 pips, 1R). STOP_HOLD_UNTIL_R=0 disables.
// Trade-off (user informed): a trade that never reaches 1R can lose its full
// planned stop; on 10-22/23 refusing AI tightening let two run to full stops.
// Known stop levels for a TradeLocker position (its API gives no stop price).
// initial = the stop recorded at entry (ai_trade_results, ticket tl_<order>_<position>);
// latest  = the last stop this engine sent for it.
const tlStopLatest = new Map<string, number>();
const tlStopInitial = new Map<string, number>();
async function tlKnownStops(userId: number, positionId: string): Promise<{ initial: number; latest: number }> {
  const key = `${userId}:${positionId}`;
  if (!tlStopInitial.has(key) && positionId) {
    try {
      const { pool } = await import('../db');
      const r = await pool.query(
        `SELECT stop_loss FROM ai_trade_results WHERE user_id=$1 AND mt5_ticket LIKE $2 AND stop_loss > 0 ORDER BY id LIMIT 1`,
        [userId, `tl%${positionId}`]);
      tlStopInitial.set(key, Number(r.rows[0]?.stop_loss) || 0);
    } catch (_) { /* unknown — hold falls back to the latest stop */ }
  }
  const initial = tlStopInitial.get(key) || 0;
  return { initial, latest: tlStopLatest.get(key) || initial };
}

// App setting (config.stopHoldUntilR) wins; STOP_HOLD_UNTIL_R env is the fallback.
function stopHoldUntilR(userId?: number): number {
  const c = userId != null ? (engineStates[userId]?.config as any)?.stopHoldUntilR : undefined;
  const v = Number(c ?? process.env.STOP_HOLD_UNTIL_R ?? 1);
  return Number.isFinite(v) && v > 0 ? v : 0;
}
function stopHoldActive(isBuy: boolean, entry: number, stop: number, price: number, userId?: number): { hold: boolean; rNow: number } {
  const need = stopHoldUntilR(userId);
  if (!need || !(entry > 0) || !(stop > 0) || !(price > 0)) return { hold: false, rNow: 0 };
  const risk = isBuy ? entry - stop : stop - entry;
  if (!(risk > 0)) return { hold: false, rNow: 0 }; // stop already at/beyond entry — not the original risk
  const rNow = (isBuy ? price - entry : entry - price) / risk;
  return { hold: rNow < need, rNow };
}
// Breakeven-or-better while in profit is always allowed past the hold
// (2026-11-05 GBPUSD: AI asked breakeven at +0.6R, the 1R hold refused it,
// trade ran to a full stop, −$1.9k). Only tightening while losing is held.
// "Breakeven" = new stop within 5 pips of entry or beyond it on the profit side.
function isProfitBreakeven(symbol: string, isBuy: boolean, entry: number, newStop: number, rNow: number): boolean {
  const pip = getPipSize(symbol);
  if (!(rNow > 0) || !(entry > 0) || !(newStop > 0) || !(pip > 0)) return false;
  return isBuy ? newStop >= entry - 5 * pip : newStop <= entry + 5 * pip;
}

// Profit lock (2026-11-06, user request): once a TradeLocker trade is +1R
// (vs its ORIGINAL stop), move the stop to lock half the open profit, and
// keep ratcheting as price runs. Never loosens. Below 1R the AI's breakeven
// (+2 pips) is the only lock, so young trades keep room for normal pullbacks.
// BTC has its own trail (manageBtcTrail) and is skipped.
async function manageProfitLock(userId: number, openPositions: any[], marketAnalysis: Record<string, any>): Promise<void> {
  if ((engineStates[userId]?.config as any)?.profitLockEnabled === false) return;
  let tlConns: any[] | null = null;
  let dxConns: any[] | null = null;
  const btc = await import('./btc-profile');
  for (const pos of openPositions) {
    if (btc.isBtc(pos.symbol)) continue;
    if (pos.source === 'dx') { await profitLockDx(userId, pos, marketAnalysis, dxConns ??= await loadDxConnections(userId)); continue; }
    if (pos.source !== 'tl') continue;
    const m = String(pos.ticket).match(/^tl_(\d+)_(.+)$/);
    if (!m) continue;
    const entry = Number(pos.openPrice) || 0;
    const price = Number(marketAnalysis?.[pos.symbol]?.currentPrice) || 0;
    const pip = getPipSize(pos.symbol);
    if (!(entry > 0) || !(price > 0) || !(pip > 0)) continue;
    const isBuy = String(pos.direction).toUpperCase() === 'BUY';
    const stops = await tlKnownStops(userId, m[2]);
    const initial = stops.initial;
    if (!(initial > 0)) continue;
    const risk = isBuy ? entry - initial : initial - entry;
    if (!(risk > 2 * pip)) continue;
    const gain = isBuy ? price - entry : entry - price;
    if (gain / risk < 1) continue;
    const dp = pip >= 0.01 ? 3 : 5;
    const want = Number((isBuy ? entry + gain / 2 : entry - gain / 2).toFixed(dp));
    const cur = stops.latest || initial;
    // Only move when it improves the stop by ≥ max(1 pip, 0.1R) — avoids modify spam.
    const step = Math.max(pip, 0.1 * risk);
    if (isBuy ? want < cur + step : want > cur - step) continue;
    if (!tlConns) tlConns = (await storage.getUserTradelockerConnections(userId)).filter((c: any) => c.isActive);
    const tlConn = tlConns.find((c: any) => c.id === Number(m[1]));
    if (!tlConn) continue;
    try {
      const r = await executeMT5SignalOnTradeLocker(tlConn, { action: 'MODIFY', symbol: pos.symbol, direction: pos.direction, volume: 0, stopLoss: want, positionId: m[2] });
      if (r.success) {
        tlStopLatest.set(`${userId}:${m[2]}`, want);
        const lockedPips = ((isBuy ? want - entry : entry - want) / pip).toFixed(1);
        logGuard(userId, 'profit_lock', pos.symbol, `Stop → ${want} on ${tlConn.accountId} at ${(gain / risk).toFixed(2)}R — locks +${lockedPips} pips`);
        addActivity(userId, { type: 'position_update', symbol: pos.symbol, message: `🔒 Profit lock on ${tlConn.accountId}: ${pos.symbol} ${pos.direction} at ${(gain / risk).toFixed(2)}R → stop ${want} (+${lockedPips} pips locked)` });
      } else {
        addActivity(userId, { type: 'error', symbol: pos.symbol, message: `⚠️ Profit lock failed on ${tlConn.accountId}: ${r.error}` });
      }
    } catch (e: any) {
      addActivity(userId, { type: 'error', symbol: pos.symbol, message: `⚠️ Profit lock error on ${tlConn.accountId}: ${e?.message ?? e}` });
    }
  }
}

// DXtrade reports the stop as a price; the ORIGINAL stop is stored durably
// (runtime_state 'fx_initial_stop') the first time a position is seen so R
// survives deploys and is never measured from an already-locked stop.
const dxLockInitial = new Map<string, number>();
async function profitLockDx(userId: number, pos: any, marketAnalysis: Record<string, any>, dxConns: any[]): Promise<void> {
  const key = `${userId}:dx:${pos.ticket}`;
  const entry = Number(pos.openPrice) || 0;
  const brokerSl = Number(pos.brokerSl) || 0;
  const price = Number(marketAnalysis?.[pos.symbol]?.currentPrice) || 0;
  const pip = getPipSize(pos.symbol);
  if (!(entry > 0) || !(price > 0) || !(pip > 0) || !(brokerSl > 0)) return;
  if (!dxLockInitial.has(key)) {
    try {
      const { getRuntimeStateStrict, insertRuntimeStateIfAbsent } = await import('./runtime-state');
      const stored = await getRuntimeStateStrict('fx_initial_stop', key);
      if (Number(stored?.sl) > 0) dxLockInitial.set(key, Number(stored.sl));
      else {
        const v = await insertRuntimeStateIfAbsent('fx_initial_stop', key, { sl: brokerSl, entry });
        dxLockInitial.set(key, Number(v?.sl) || brokerSl);
      }
    } catch { return; } // DB unreadable → skip this pass rather than guess
  }
  const initial = dxLockInitial.get(key)!;
  const isBuy = String(pos.direction).toUpperCase() === 'BUY';
  const risk = isBuy ? entry - initial : initial - entry;
  if (!(risk > 2 * pip)) return;
  const gain = isBuy ? price - entry : entry - price;
  if (gain / risk < 1) return;
  const dp = pip >= 0.01 ? 3 : 5;
  const want = Number((isBuy ? entry + gain / 2 : entry - gain / 2).toFixed(dp));
  const step = Math.max(pip, 0.1 * risk);
  if (isBuy ? want < brokerSl + step : want > brokerSl - step) return;
  const t = dxTargetOf(pos, dxConns);
  if (!t) return;
  const label = `DXtrade [conn ${t.conn.id}]`;
  try {
    const { executeSignalOnDxtrade } = await import('../dxtrade');
    const r = await executeSignalOnDxtrade(t.conn, { action: 'MODIFY', symbol: pos.symbol, direction: pos.direction, stopLoss: want, positionCode: t.positionCode });
    if (r.success) {
      const lockedPips = ((isBuy ? want - entry : entry - want) / pip).toFixed(1);
      logGuard(userId, 'profit_lock', pos.symbol, `Stop → ${want} on ${label} at ${(gain / risk).toFixed(2)}R — locks +${lockedPips} pips`);
      addActivity(userId, { type: 'position_update', symbol: pos.symbol, message: `🔒 Profit lock on ${label}: ${pos.symbol} ${pos.direction} at ${(gain / risk).toFixed(2)}R → stop ${want} (+${lockedPips} pips locked)` });
    } else {
      addActivity(userId, { type: 'error', symbol: pos.symbol, message: `⚠️ Profit lock failed on ${label}: ${r.error}` });
    }
  } catch (e: any) {
    addActivity(userId, { type: 'error', symbol: pos.symbol, message: `⚠️ Profit lock error on ${label}: ${e?.message ?? e}` });
  }
}

async function manageBtcTrail(userId: number, openPositions: any[], marketAnalysis: Record<string, any>): Promise<void> {
  const btc = await import('./btc-profile');
  if (!btc.BTC_PROFILE_ON()) return;
  const live = new Set<string>();
  let tlConns: any[] | null = null;
  let dxConns: any[] | null = null;
  for (const pos of openPositions) {
    if ((pos.source !== 'tl' && pos.source !== 'dx') || !btc.isBtc(pos.symbol)) continue;
    const key = `${userId}:${pos.ticket}`;
    live.add(key);
    const entry = Number(pos.openPrice) || 0;
    const brokerSl = Number(pos.brokerSl) || 0;
    if (!(entry > 0)) continue;
    if (!btcInitialStop.has(key)) {
      // Durable across deploys: the first stop ever seen for this ticket.
      try {
        const { getRuntimeStateStrict, insertRuntimeStateIfAbsent } = await import('./runtime-state');
        const stored = await getRuntimeStateStrict('btc_initial_stop', key);
        if (Number(stored?.sl) > 0) btcInitialStop.set(key, Number(stored.sl));
        else if (brokerSl > 0) {
          const v = await insertRuntimeStateIfAbsent('btc_initial_stop', key, { sl: brokerSl, entry });
          btcInitialStop.set(key, Number(v?.sl) || brokerSl);
        }
      } catch { /* DB unreadable → skip this pass rather than guess */ }
    }
    const initial = btcInitialStop.get(key);
    if (!initial) continue;
    // Trail state lost (risk ~0, stop already at/through entry): don't trail on it.
    if (Math.abs(entry - initial) < entry * 0.0005) continue;
    const _isBuyPos = pos.direction === 'BUY';
    const _stops = [btcLastStop.get(key), brokerSl].filter((x) => Number(x) > 0) as number[];
    const _tightest = _stops.length ? (_isBuyPos ? Math.max(..._stops) : Math.min(..._stops)) : null;
    const price = Number(marketAnalysis?.[pos.symbol]?.currentPrice) || 0;
    if (stopHoldActive(_isBuyPos, entry, initial, price, userId).hold) continue; // let it breathe until 1R
    const h1 = await btc.btcH1(pos.symbol);
    if (!h1) continue;
    const want = btc.btcTrailStop({ direction: pos.direction, entry, initialStop: initial, price, currentStop: _tightest, bars: h1.bars });
    if (!want) continue;
    if (pos.source === 'dx') {
      if (!dxConns) dxConns = await loadDxConnections(userId);
      const _dxT = dxTargetOf(pos, dxConns);
      if (!_dxT) continue;
      try {
        const { executeSignalOnDxtrade } = await import('../dxtrade');
        const r = await executeSignalOnDxtrade(_dxT.conn, { action: 'MODIFY', symbol: pos.symbol, direction: pos.direction, stopLoss: want.stop, positionCode: _dxT.positionCode });
        if (r.success) {
          btcLastStop.set(key, want.stop);
          addActivity(userId, { type: 'position_update', symbol: pos.symbol, message: `₿ BTC trail on DXtrade [conn ${_dxT.conn.id}]: ${pos.direction} ${want.why} → stop ${want.stop}` });
        } else {
          addActivity(userId, { type: 'error', symbol: pos.symbol, message: `⚠️ BTC trail failed on DXtrade [conn ${_dxT.conn.id}]: ${r.error}` });
        }
      } catch (e: any) {
        addActivity(userId, { type: 'error', symbol: pos.symbol, message: `⚠️ BTC trail error on DXtrade [conn ${_dxT.conn.id}]: ${e?.message ?? e}` });
      }
      continue;
    }
    const m = String(pos.ticket).match(/^tl_(\d+)_(.+)$/);
    if (!m) continue;
    if (!tlConns) tlConns = (await storage.getUserTradelockerConnections(userId)).filter((c: any) => c.isActive);
    const tlConn = tlConns.find((c: any) => c.id === Number(m[1]));
    if (!tlConn) continue;
    try {
      const r = await executeMT5SignalOnTradeLocker(tlConn, { action: 'MODIFY', symbol: pos.symbol, direction: pos.direction, volume: 0, stopLoss: want.stop, positionId: m[2] });
      if (r.success) {
        btcLastStop.set(key, want.stop);
        addActivity(userId, { type: 'position_update', symbol: pos.symbol, message: `₿ BTC trail on ${tlConn.accountId}: ${pos.direction} ${want.why} → stop ${want.stop}` });
      } else {
        addActivity(userId, { type: 'error', symbol: pos.symbol, message: `⚠️ BTC trail failed on ${tlConn.accountId}: ${r.error}` });
      }
    } catch (e: any) {
      addActivity(userId, { type: 'error', symbol: pos.symbol, message: `⚠️ BTC trail error on ${tlConn.accountId}: ${e?.message ?? e}` });
    }
  }
  for (const k of Array.from(btcInitialStop.keys())) if (k.startsWith(`${userId}:`) && !live.has(k)) { btcInitialStop.delete(k); btcLastStop.delete(k); }
}

async function manageXauProfitLock(userId: number, openPositions: any[]): Promise<void> {
  const rules = await import('./xau-rules');
  if (!rules.XAU_LOCK_ON()) return;
  const live = new Set<string>();
  let tlConns: any[] | null = null;
  let dxConns: any[] | null = null;
  for (const pos of openPositions) {
    if ((pos.source !== 'tl' && pos.source !== 'dx') || !rules.isXau(pos.symbol)) continue;
    const key = `${userId}:${pos.ticket}`; // per user — the maps are shared by every engine
    live.add(key);
    const qty = Number(pos.volume) || 0;
    const entry = Number(pos.openPrice) || 0;
    if (!(qty > 0) || !(entry > 0)) continue;
    // Live favourable move in points, from the broker's own unrealized P&L
    // (TL's position list carries no live price; the engine's analysis price
    // is up to a scan old). P&L ÷ (lots × oz/lot) = points. DXtrade volume
    // is in UNITS (oz), not lots — P&L ÷ units is already points there, so
    // the two sources scale differently and must not share the formula.
    const favPts = pos.source === 'dx'
      ? (Number(pos.profit) || 0) / qty
      : (Number(pos.profit) || 0) / (qty * rules.XAU_CONTRACT_SIZE);
    if (!Number.isFinite(favPts)) continue;
    {
      // Let it breathe: no lock until the move is ≥ STOP_HOLD_UNTIL_R × the original stop distance.
      const _bs0 = Number(pos.brokerSl) || 0;
      const _riskPts = pos.direction === 'BUY' ? entry - _bs0 : _bs0 - entry;
      const _need = stopHoldUntilR(userId);
      if (_need && _bs0 > 0 && _riskPts > 0 && favPts < _need * _riskPts) continue;
    }
    const peak = Math.max(xauPeakPts.get(key) ?? 0, favPts);
    xauPeakPts.set(key, peak);
    const want = rules.xauLockStopPts(peak);
    if (want == null) continue;
    const already = xauLockedPts.get(key) ?? -Infinity;
    if (want < already + 1) continue;          // only tighten, in ≥1-point steps
    if (favPts < want + 2) continue;           // never place the stop at/through the current price
    const isBuy = pos.direction === 'BUY';
    const newSl = Math.round((isBuy ? entry + want : entry - want) * 100) / 100;
    // The peak lives in memory; after a restart it restarts low. Never move a
    // stop the broker already holds tighter (2026-10-19 scan).
    {
      const _bs = Number(pos.brokerSl) || 0;
      if (_bs > 0 && (isBuy ? newSl <= _bs : newSl >= _bs)) {
        xauLockedPts.set(key, Math.max(xauLockedPts.get(key) ?? -Infinity, isBuy ? _bs - entry : entry - _bs));
        logGuard(userId, 'stop_loosen_refused', pos.symbol, `XAU lock wanted ${newSl}, broker stop already ${_bs}`);
        continue;
      }
    }
    if (pos.source === 'dx') {
      if (!dxConns) dxConns = await loadDxConnections(userId);
      const _dxT = dxTargetOf(pos, dxConns);
      if (!_dxT) continue;
      try {
        const { executeSignalOnDxtrade } = await import('../dxtrade');
        const r = await executeSignalOnDxtrade(_dxT.conn, {
          action: 'MODIFY', symbol: pos.symbol, direction: pos.direction, stopLoss: newSl, positionCode: _dxT.positionCode,
        });
        if (r.success) {
          xauLockedPts.set(key, want);
          addActivity(userId, { type: 'position_update', symbol: pos.symbol, message: `🔒 XAUUSD profit lock on DXtrade [conn ${_dxT.conn.id}]: ${pos.direction} +${peak.toFixed(1)} pts peak → stop moved to ${newSl} (+${want.toFixed(1)} pts locked)` });
        } else {
          addActivity(userId, { type: 'error', symbol: pos.symbol, message: `⚠️ XAUUSD profit lock failed on DXtrade [conn ${_dxT.conn.id}]: ${r.error}` });
        }
      } catch (e: any) {
        addActivity(userId, { type: 'error', symbol: pos.symbol, message: `⚠️ XAUUSD profit lock error on DXtrade [conn ${_dxT.conn.id}]: ${e?.message ?? e}` });
      }
      continue;
    }
    const m = String(pos.ticket).match(/^tl_(\d+)_(.+)$/);
    if (!m) continue;
    if (!tlConns) tlConns = (await storage.getUserTradelockerConnections(userId)).filter((c: any) => c.isActive);
    const tlConn = tlConns.find((c: any) => c.id === Number(m[1]));
    if (!tlConn) continue;
    try {
      const r = await executeMT5SignalOnTradeLocker(tlConn, {
        action: 'MODIFY', symbol: pos.symbol, direction: pos.direction, volume: 0, stopLoss: newSl, positionId: m[2],
      });
      if (r.success) {
        xauLockedPts.set(key, want);
        addActivity(userId, { type: 'position_update', symbol: pos.symbol, message: `🔒 XAUUSD profit lock on ${tlConn.accountId}: ${pos.direction} +${peak.toFixed(1)} pts peak → stop moved to ${newSl} (+${want.toFixed(1)} pts locked)` });
      } else {
        addActivity(userId, { type: 'error', symbol: pos.symbol, message: `⚠️ XAUUSD profit lock failed on ${tlConn.accountId}: ${r.error}` });
      }
    } catch (e: any) {
      addActivity(userId, { type: 'error', symbol: pos.symbol, message: `⚠️ XAUUSD profit lock error on ${tlConn.accountId}: ${e?.message ?? e}` });
    }
  }
  // Forget positions that have closed.
  for (const k of Array.from(xauPeakPts.keys())) if (k.startsWith(`${userId}:`) && !live.has(k)) { xauPeakPts.delete(k); xauLockedPts.delete(k); }
}

async function applyServerSideTrails(
  userId: number,
  openPositions: any[],
  marketAnalysis: Record<string, any>,
): Promise<void> {
  const state = engineStates[userId];
  if (!state) return;
  const config = state.config;
  if (!config.trailingStopEnabled || config.trailMethod === 'none') return;
  if (openPositions.length === 0) return;

  if (!state.positionTrailState) state.positionTrailState = {};

  let tlConnections: any[] = [];
  try {
    const allTL = await storage.getUserTradelockerConnections(userId);
    tlConnections = allTL.filter((c: any) => c.isActive);
  } catch { /* no TL — MT5 only */ }
  const dxConnections = await loadDxConnections(userId);

  const methodLabel = TRAIL_METHOD_LABELS[config.trailMethod] || config.trailMethod;
  const activationPips = config.trailActivationPips ?? 10;

  for (const pos of openPositions) {
    const key = String(pos.ticket || pos.id || pos.symbol);
    if (!state.positionTrailState[key]) {
      state.positionTrailState[key] = {
        highestHigh: pos.currentPrice || pos.openPrice,
        lowestLow: pos.currentPrice || pos.openPrice,
        sar: pos.openPrice || pos.currentPrice,
        ep: pos.currentPrice || pos.openPrice,
        af: config.trailSarInitialAF ?? 0.02,
        bullish: pos.direction === 'BUY',
        peakProfit: 0,
      };
    }
    const ts = state.positionTrailState[key];

    // ── Deterministic reversal exit — catch a direction change WITHOUT waiting
    // for the AI. If a strong opposing trend has formed (DI cross against the
    // position + ADX ≥ 25 with a clear DI gap), close the position so a winner or
    // scratch can't round-trip into a full loss. Config-gated; default on.
    if (config.reversalExitEnabled === true) {
      const _sym = marketAnalysis[pos.symbol?.replace('/', '')] || marketAnalysis[pos.symbol] || {};
      const _adx = _sym.adx?.value ?? _sym.adx ?? 0;
      const _plus = _sym.plusDI ?? 0, _minus = _sym.minusDI ?? 0;
      const _bullish = _plus > _minus;
      const _against = (pos.direction === 'BUY' && !_bullish) || (pos.direction === 'SELL' && _bullish);
      const _diSep = Math.abs(_plus - _minus);
      const _isBuy = pos.direction === 'BUY';
      // HARD PREREQUISITES: only evaluate a reversal when the market is genuinely
      // TRENDING (ADX ≥ 25 AND DI separation ≥ 6 — the codebase's chop definition)
      // and the DI has actually turned AGAINST the position. In chop, DI flips are
      // noise → suppress entirely (that's the whipsaw zone).
      const _choppy = _adx < 25 || _diSep < 6;
      // 5-POINT REVERSAL CONFLUENCE SCORE — each independent confirmation that the
      // trend has turned against this position. reversalSensitivity (default 3) sets
      // how many must align: 2 = aggressive, 3 = balanced, 4 = conservative, 5 = strict.
      const _macdHist = _sym.macd?.histogram ?? 0;
      const _rsi = _sym.rsi?.value ?? 50;
      const _trendLbl = String(_sym.trend || '').toLowerCase();
      const _relVol = _sym.volumeMetrics?.relativeVolume ?? _sym.relativeVolume ?? 1;
      let _revScore = 0;
      if (_macdHist !== 0 && (_isBuy ? _macdHist < 0 : _macdHist > 0)) _revScore++;   // MACD momentum flipped
      if (_isBuy ? _rsi < 50 : _rsi > 50) _revScore++;                                 // RSI crossed the 50 midline against
      if (_isBuy ? _trendLbl.includes('bear') : _trendLbl.includes('bull')) _revScore++; // trend label flipped
      if (_relVol >= 1.3) _revScore++;                                                  // reversal has volume behind it
      if (_diSep >= 12) _revScore++;                                                    // decisive DI cross (well beyond the ≥6 gate)
      const _sensitivity = config.reversalSensitivity ?? 3;
      // XAUUSD minimum hold: a gold position's first minutes are dominated by
      // spread, and closing then just books it (2026-10-04: −$154 in ~10s).
      const { xauTooYoungToClose } = await import('./xau-rules');
      const _xauHold = xauTooYoungToClose(pos.symbol, pos.openTime);
      if (_xauHold && _against && !_choppy && _revScore >= _sensitivity) {
        addActivity(userId, { type: 'info', symbol: pos.symbol, message: `⏳ Reversal exit held off: ${pos.symbol} opened under the gold/index minimum hold — the broker stop still protects it.` });
      }
      let _mtfHold = false;
      if (!_xauHold && _against && !_choppy && _revScore >= _sensitivity && process.env.MTF_CLOSE_RULE !== 'off') {
        const _t = htfTurnedAgainst(state, pos.symbol, pos.direction || 'BUY');
        if (_t && !_t.turned) {
          _mtfHold = true;
          addActivity(userId, { type: 'info', symbol: pos.symbol, message: `🛡️ SHAKEOUT HOLD: reversal exit on ${pos.symbol} ${pos.direction} skipped; H1/H4 have not turned (${_t.detail}).` });
        }
      }
      if (!_xauHold && !_mtfHold && _against && !_choppy && _revScore >= _sensitivity) {
        const _reason = `Reversal exit: ${pos.symbol} ${pos.direction} — ${_revScore}/5 reversal confluence in a trending market (ADX ${Math.round(_adx)}, DI sep ${Math.round(_diSep)}, need ${_sensitivity})`;
        addActivity(userId, { type: 'trade_close', symbol: pos.symbol, message: `🔄 ${_reason}` });
        // Only MT5 positions go to the MT5 queue. DXtrade positions used to
        // fall into this branch too (source !== 'tl'), broadcasting a CLOSE
        // for a dx_ ticket the EA can never act on while the actual DX
        // position stayed open — they now take the DX branch below.
        if (pos.source === 'mt5') broadcastMT5Signal(userId, {
          id: `revexit_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          timestamp: new Date().toISOString(),
          symbol: pos.symbol, direction: pos.direction, action: 'CLOSE', lotSize: 0,
          entryPrice: null, stopLoss: null, takeProfit: null, confidence: 100,
          reason: _reason, holdTime: '', strategy: 'position_management', confluences: [],
          status: 'pending', modifyAction: 'full_close', positionId: pos.ticket || pos.id || null,
        } as PendingMT5Signal);
        const _dxT = pos.source === 'dx' ? dxTargetOf(pos, dxConnections) : null;
        if (_dxT) {
          try {
            const { executeSignalOnDxtrade } = await import('../dxtrade');
            const r = await executeSignalOnDxtrade(_dxT.conn, {
              action: 'CLOSE', symbol: pos.symbol, direction: pos.direction, positionCode: _dxT.positionCode,
            });
            if (r.success) addActivity(userId, { type: 'trade_close', symbol: pos.symbol, message: `✅ Reversal exit closed on DXtrade [conn ${_dxT.conn.id}]: ${pos.symbol}` });
            else addActivity(userId, { type: 'error', symbol: pos.symbol, message: `⚠️ Reversal exit close failed on DXtrade [conn ${_dxT.conn.id}]: ${r.error}` });
          } catch (e: any) {
            addActivity(userId, { type: 'error', symbol: pos.symbol, message: `⚠️ Reversal exit error on DXtrade [conn ${_dxT.conn.id}]: ${e?.message ?? e}` });
          }
        }
        const _rxT = pos.source === 'tl' ? tlTargetOf(pos, tlConnections) : null;
        for (const tlConn of (_rxT ? [_rxT.conn] : [])) {
          try {
            // Exactly this position on its own account (not the first match on every account).
            const tlMatch: any = { id: _rxT!.positionId, openDate: pos.openTime, unrealizedPl: pos.profit };
            {
              const { xauTooYoungToClose } = await import('./xau-rules');
              if (xauTooYoungToClose(pos.symbol, tlMatch.openDate)) {
                addActivity(userId, { type: 'info', symbol: pos.symbol, message: `⏳ Reversal exit held off on ${tlConn.accountId}: this account's ${pos.symbol} fill is inside the gold/index minimum hold.` });
                continue;
              }
            }
            const r = await executeMT5SignalOnTradeLocker(tlConn, {
              action: 'CLOSE', symbol: pos.symbol, direction: pos.direction || 'BUY', volume: 0, positionId: tlMatch.id,
              closeReason: _reason, closePnl: (tlMatch as any).unrealizedPl,
            });
            if (r.success) { addActivity(userId, { type: 'trade_close', symbol: pos.symbol, message: `✅ Reversal exit closed on TradeLocker ${tlConn.accountId}: ${pos.symbol}` }); refreshTlAfterTrade(userId); }
            else addActivity(userId, { type: 'error', symbol: pos.symbol, message: `⚠️ Reversal exit close failed on ${tlConn.accountId}: ${r.error}` });
          } catch (e: any) { addActivity(userId, { type: 'error', symbol: pos.symbol, message: `⚠️ Reversal exit error on ${tlConn.accountId}: ${e.message}` }); }
        }
        continue; // closed — don't also trail this position
      }
    }

    // Universal activation pip gate — don't trail until minimum pips in profit
    if (activationPips > 0 && pos.openPrice && pos.currentPrice) {
      const pipSize = getPipSize(pos.symbol || '');
      const pipsInProfit = pos.direction === 'BUY'
        ? (pos.currentPrice - pos.openPrice) / pipSize
        : (pos.openPrice - pos.currentPrice) / pipSize;
      if (pipsInProfit < activationPips) continue;
    }

    const symData = marketAnalysis[pos.symbol?.replace('/', '')] || marketAnalysis[pos.symbol] || {};
    // ATR lives at volatilityContext.currentATR on these analysis entries —
    // the old read (symData.atr) was always undefined, so the chandelier
    // trail ran permanently on its fallback distance.
    const atr = symData.volatilityContext?.currentATR ?? symData.atr?.value ?? symData.atr ?? 0;
    const multiplier = config.trailingStopATRMultiplier || 3.0;

    let newSL = 0;
    switch (config.trailMethod) {
      case 'staged_volume':
        newSL = computeStagedVolumeSL(pos, config);
        break;
      case 'chandelier':
        newSL = computeChandelierSL(pos, atr, multiplier, ts);
        break;
      case 'r_multiple': {
        const prevSL = pos.sl || 0;
        newSL = computeRMultipleSL(pos, config);
        // Log when buffer is applied at 1R stage
        const openP = pos.openPrice;
        const origSL = pos.originalSL || prevSL;
        if (openP && origSL && newSL > 0) {
          const R = Math.abs(openP - origSL);
          if (R > 0) {
            const pnlU = pos.direction === 'BUY' ? (pos.currentPrice - openP) : (openP - pos.currentPrice);
            const rm = pnlU / R;
            const bufPips = config.breakevenBufferPips ?? 5;
            if (Math.floor(rm) === 1 && bufPips > 0 && newSL !== prevSL) {
              addActivity(userId, {
                type: 'position_update',
                symbol: pos.symbol,
                message: `⚡ R-Multiple 1R: ${pos.symbol} — SL locked at entry +${bufPips} pips (not flat breakeven)`,
              });
            }
          }
        }
        break;
      }
      case 'swing_structure':
        newSL = computeSwingStructureSL(pos, symData);
        break;
      case 'parabolic_sar':
        newSL = computeParabolicSAR(pos, ts, config.trailSarInitialAF ?? 0.02, config.trailSarMaxAF ?? 0.20);
        break;
      case 'fixed_pip':
        newSL = computeFixedPipTrailSL(pos, config.trailFixedPips ?? 20, ts);
        break;
      case 'profit_lock':
        newSL = computeProfitLockSL(pos, config.trailProfitLockPct ?? 60, ts);
        break;
      case 'stepped_fixed':
        newSL = computeSteppedFixedTrailSL(pos, config.trailFixedPips ?? 20, config.trailStepPips ?? 10, ts);
        break;
    }

    if (newSL <= 0) continue;

    // TradeLocker positions are merged with sl:0; their real stop is brokerSl.
    // Comparing against 0 made every value an "improvement", so a chandelier /
    // SAR / reset trail could LOOSEN a live stop (2026-10-19 scan).
    const currentSL = pos.sl || Number(pos.brokerSl) || 0;
    const isBuy = pos.direction === 'BUY';
    const improved = isBuy ? newSL > currentSL : (currentSL === 0 || newSL < currentSL);
    if (!improved) {
      if (currentSL > 0) logGuard(userId, 'stop_loosen_refused', pos.symbol, `trail wanted ${newSL}, stop already ${currentSL}`);
      continue;
    }
    const _px = Number(pos.currentPrice) || 0;
    if (_px > 0 && (isBuy ? newSL >= _px : newSL <= _px)) { logGuard(userId, 'stop_through_price_refused', pos.symbol, `trail ${newSL} vs price ${_px}`); continue; }

    await applyFxTrailStop(userId, pos, newSL, methodLabel, currentSL, tlConnections, dxConnections);
  }
}

// The last stop THIS process dispatched per position — applyTrailBrainFx
// reads it so a brain candidate can never loosen a stop the method
// trail already tightened earlier in the same tick (the merged position
// list is fetched once per tick, so pos.sl goes stale between the two).
const _fxTrailAppliedSl = new Map<string, number>();

/**
 * Dispatch one tightened stop to whichever platform holds the position
 * (MT5 broadcast / TradeLocker modify / DXtrade cancel-and-replace).
 * Extracted from applyServerSideTrails so the Trail Brain's FX adapter
 * applies its stops through the exact same path — one dispatch
 * implementation, two candidate sources. Callers own the improvement
 * and through-price checks; this only sends.
 */
async function applyFxTrailStop(
  userId: number, pos: any, newSL: number, label: string, currentSL: number,
  tlConnections: any[], dxConnections: any[],
): Promise<void> {
  _fxTrailAppliedSl.set(`${userId}:${String(pos.ticket || pos.id || pos.symbol)}`, newSL);
  {
    // pos.source === 'tl' / 'dx' means this position only exists on that
    // platform (merged in by getMergedOpenPositions) — there's no matching
    // MT5 ticket for the EA to act on, so skip the MT5 broadcast entirely
    // and go straight to the platform modify below. DXtrade positions used
    // to be broadcast to the MT5 queue here (a trail that could never land)
    // while their real stop never moved.
    if (pos.source === 'mt5') broadcastMT5Signal(userId, {
      id: `trail_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      symbol: pos.symbol,
      direction: pos.direction,
      action: 'MODIFY',
      lotSize: 0,
      entryPrice: null,
      stopLoss: Math.round(newSL * 100000) / 100000,
      takeProfit: pos.tp || null,
      confidence: 100,
      reason: `${label}: auto-trail SL → ${Math.round(newSL * 100000) / 100000}`,
      holdTime: '',
      strategy: 'position_management',
      confluences: [],
      status: 'pending',
      modifyAction: 'trail_stop',
      positionId: pos.ticket || pos.id || null,
    } as PendingMT5Signal);

    addActivity(userId, {
      type: 'position_update',
      symbol: pos.symbol,
      message: `📐 ${label}: ${pos.symbol} ${pos.direction} trail → SL ${Math.round(newSL * 100000) / 100000} (was ${currentSL || 'none'})`,
    });

    // Each TradeLocker position is its own entry in the merged list (ticket
    // tl_<conn>_<id>), trailed from its OWN entry and stop. MT5 positions are
    // no longer fanned out to TradeLocker — that wrote one account's stop onto
    // another account's trade (2026-10-19 scan).
    const _tlT = pos.source === 'tl' ? tlTargetOf(pos, tlConnections) : null;
    if (_tlT) {
      for (const tlConn of [_tlT.conn]) {
        try {
          const tlMatch = { id: _tlT.positionId };

          const trailResult = await executeMT5SignalOnTradeLocker(tlConn, {
            action: 'MODIFY',
            symbol: pos.symbol,
            direction: pos.direction || 'BUY',
            volume: 0,
            stopLoss: Math.round(newSL * 100000) / 100000,
            takeProfit: pos.tp || undefined,
            positionId: tlMatch.id,
          });
          if (trailResult.success) {
            addActivity(userId, {
              type: 'position_update',
              symbol: pos.symbol,
              message: `✅ TradeLocker trail applied on ${tlConn.accountId}: ${pos.symbol} SL → ${Math.round(newSL * 100000) / 100000}`,
            });
          } else {
            addActivity(userId, {
              type: 'error',
              symbol: pos.symbol,
              message: `⚠️ TradeLocker trail failed on ${tlConn.accountId}: ${pos.symbol} — ${trailResult.error}`,
            });
          }
        } catch (tlErr: any) {
          addActivity(userId, {
            type: 'error',
            symbol: pos.symbol,
            message: `⚠️ TradeLocker trail error on ${tlConn.accountId}: ${pos.symbol} — ${tlErr.message}`,
          });
        }
      }
    }

    // DXtrade: same trail, executed as a cancel-and-replace of the
    // position's protective stop (dxsca has no native SL patch).
    const _dxTrailT = pos.source === 'dx' ? dxTargetOf(pos, dxConnections) : null;
    if (_dxTrailT) {
      try {
        const { executeSignalOnDxtrade } = await import('../dxtrade');
        const r = await executeSignalOnDxtrade(_dxTrailT.conn, {
          action: 'MODIFY',
          symbol: pos.symbol,
          direction: pos.direction || 'BUY',
          stopLoss: Math.round(newSL * 100000) / 100000,
          takeProfit: pos.tp || null,
          positionCode: _dxTrailT.positionCode,
        });
        if (r.success) {
          addActivity(userId, {
            type: 'position_update',
            symbol: pos.symbol,
            message: `✅ DXtrade trail applied [conn ${_dxTrailT.conn.id}]: ${pos.symbol} SL → ${Math.round(newSL * 100000) / 100000}`,
          });
        } else {
          addActivity(userId, {
            type: 'error',
            symbol: pos.symbol,
            message: `⚠️ DXtrade trail failed [conn ${_dxTrailT.conn.id}]: ${pos.symbol} — ${r.error}`,
          });
        }
      } catch (dxErr: any) {
        addActivity(userId, {
          type: 'error',
          symbol: pos.symbol,
          message: `⚠️ DXtrade trail error [conn ${_dxTrailT.conn.id}]: ${pos.symbol} — ${dxErr?.message ?? dxErr}`,
        });
      }
    }
  }
}

// ── Trail Brain (FX adapter) ───────────────────────────────────────────────
// The shared Trail Brain's FX arm: for each open position, the group's
// learned parameters (fx × strategy × pair, R units) turn the position's
// peak R into a candidate stop. Runs AFTER applyServerSideTrails in the
// same tick and applies through the same applyFxTrailStop dispatch, and
// only when the candidate tightens the tightest stop this process knows
// about (pos.sl/brokerSl, or the stop the method trail just dispatched —
// _fxTrailAppliedSl), so it can never loosen anything. It also runs when
// the configured trail method is 'none', where the brain is the only
// trail. Gates, in order: the brain's kill switches + panel toggle
// (inside trailBrainConsult); the FX stop-hold — inside stopHoldUntilR
// the brain observes only, the same hold that gates AI stop moves, so
// the engine's existing guard layer wins; the improvement and
// through-price checks below. Governed positions are registered for
// attribution (noteTrailBrainFxGoverned) so the close writer can stamp
// the parameter version onto fx_brain_outcomes.
async function applyTrailBrainFx(
  userId: number,
  openPositions: any[],
  marketAnalysis: Record<string, any>,
): Promise<void> {
  void marketAnalysis;
  const state = engineStates[userId];
  if (!state || openPositions.length === 0) return;
  if (!trailBrainOn('fx')) return;
  // The engine's own master trailing switch governs too: trailing off
  // means no trailing, the brain's included. (trailMethod 'none' is a
  // method choice, not an off switch — the brain still runs there.)
  if (!state.config.trailingStopEnabled) return;
  if (!state.positionTrailState) state.positionTrailState = {};

  let tlConnections: any[] = [];
  try {
    const allTL = await storage.getUserTradelockerConnections(userId);
    tlConnections = allTL.filter((c: any) => c.isActive);
  } catch { /* no TL — MT5 only */ }
  const dxConnections = await loadDxConnections(userId);

  for (const pos of openPositions) {
    try {
      const openP = Number(pos.openPrice) || 0;
      const px = Number(pos.currentPrice) || 0;
      if (!(openP > 0) || !(px > 0)) continue;
      const isBuy = pos.direction === 'BUY';
      const origSL = Number(pos.originalSL || pos.sl) || 0;
      const slOnLossSide = origSL > 0 && (isBuy ? origSL < openP : origSL > openP);
      if (!slOnLossSide) continue;
      const rDist = Math.abs(openP - origSL);
      if (rDist <= 0) continue;

      const key = String(pos.ticket || pos.id || pos.symbol);
      if (!state.positionTrailState[key]) {
        state.positionTrailState[key] = {
          highestHigh: px, lowestLow: px, sar: openP, ep: px,
          af: state.config.trailSarInitialAF ?? 0.02, bullish: isBuy,
        };
      }
      const ts = state.positionTrailState[key];
      if (px > ts.highestHigh) ts.highestHigh = px;
      if (!ts.lowestLow || px < ts.lowestLow) ts.lowestLow = px;
      const peakPrice = isBuy ? ts.highestHigh : ts.lowestLow;
      const peakR = (isBuy ? peakPrice - openP : openP - peakPrice) / rDist;
      const currentR = (isBuy ? px - openP : openP - px) / rDist;

      // Guard-wins gate: the stop-hold is the FX guard layer for stop
      // moves — inside it, the brain may not tighten (it still learns
      // from the group's closes).
      if (currentR < stopHoldUntilR(userId)) continue;

      const tb = await trailBrainConsult(userId, 'fx', String(pos.strategy || 'all'), String(pos.symbol || 'all'));
      if (!tb) continue;
      const d = trailBrainDecide(tb.params, { peak: peakR, current: currentR, stopFloor: -1 });
      if (!d.binding) continue;
      const brainSL = Math.round((openP + (isBuy ? 1 : -1) * d.floor * rDist) * 100000) / 100000;

      let currentSL = pos.sl || Number(pos.brokerSl) || 0;
      const known = _fxTrailAppliedSl.get(`${userId}:${key}`);
      if (known) currentSL = currentSL === 0 ? known : (isBuy ? Math.max(currentSL, known) : Math.min(currentSL, known));
      const improved = isBuy ? brainSL > currentSL : (currentSL === 0 || brainSL < currentSL);
      if (!improved) continue;
      if (isBuy ? brainSL >= px : brainSL <= px) continue;

      noteTrailBrainFxGoverned(userId, String(pos.symbol || ''), String(pos.direction || ''), tb);
      logTrailBrainDecision(userId, { engine: 'fx', groupKey: tb.groupKey, version: tb.version, text: `${pos.symbol} ${pos.direction}: stop trailed to ${brainSL} — peaked ${peakR.toFixed(2)}R, learned floor ${d.floor.toFixed(2)}R` });
      await applyFxTrailStop(userId, pos, brainSL, 'Trail Brain', currentSL, tlConnections, dxConnections);
    } catch (e: any) {
      console.error(`[trail-brain] FX adapter failed for ${pos?.symbol} (non-fatal):`, e?.message || e);
    }
  }
}

// Fast position monitor — protects open positions (trailing + reversal exit) on a
// short interval, independent of the full market scan. Reuses the last scan's
// indicators (trends don't flip in ~25s); position PRICES are refreshed live via
// getMergedOpenPositions, so the breakeven/trail react quickly instead of only
// once per 60s scan. No-op until the first full scan has populated indicators.
async function monitorPositions(userId: number): Promise<void> {
  const state = engineStates[userId];
  if (!state || !positionMonitorIntervals[userId]) return; // engine stopped
  if (!isFxLeader()) return; // only the leader instance manages positions
  if (_monitorBusy[userId]) return; // don't overlap with a running monitor/scan
  const lastAnalysis = (state as any)._lastMarketAnalysis;
  if (!lastAnalysis) return;
  _monitorBusy[userId] = true;
  try {
    const positions = await getMergedOpenPositions(userId, lastAnalysis);
    // Floating (open-position) drawdown enforcement — reacts in real time every
    // 25s, not just when a trade closes. Sums live unrealized P&L across open
    // positions and trips the user's maxDrawdownPct / maxDailyLossPct on the
    // combined realized+floating equity.
    const floating = positions.reduce((s: number, p: any) => s + (Number(p.profit) || 0), 0);
    checkFloatingDrawdown(userId, floating);
    if (!engineStates[userId] || !positionMonitorIntervals[userId]) return; // may have been halted by the breaker
    if (positions.length) {
      await manageXauProfitLock(userId, positions).catch((e: any) => console.error('[XAU lock] monitor pass failed (non-fatal):', e?.message));
      await manageBtcTrail(userId, positions, lastAnalysis).catch((e: any) => console.error('[BTC trail] monitor pass failed (non-fatal):', e?.message));
      await manageProfitLock(userId, positions, lastAnalysis).catch((e: any) => console.error('[Profit lock] monitor pass failed (non-fatal):', e?.message));
      await applyServerSideTrails(userId, positions, lastAnalysis);
      await applyTrailBrainFx(userId, positions, lastAnalysis).catch((e: any) => console.error('[trail-brain] FX monitor pass failed (non-fatal):', e?.message));
    } else if (state.status === 'stopped' && positionMonitorIntervals[userId]) {
      // Engine stopped and the book is flat → stand the monitor down.
      clearInterval(positionMonitorIntervals[userId]);
      delete positionMonitorIntervals[userId];
    }
  } catch { /* non-fatal — retry next tick */ } finally { _monitorBusy[userId] = false; }
}

// ── Rule-Based Signal Generator (zero API cost) ─────────────────────────────
export function generateRuleBasedSignals(indicators: Record<string, any>, config: LiveEngineConfig, symbol: string): any {
  let bull = 0;
  let bear = 0;
  const votes: string[] = [];

  const _adxRaw = adxOrNull(indicators);
  const adxKnown = _adxRaw !== null;
  const adxVal = _adxRaw ?? 0;
  const trend = indicators.trend ?? 'NEUTRAL';
  // Lowered from 25→18 to match the updated trend detection (DI-based, ADX>12+diSep>8)
  const trendIsStrong = adxKnown && adxVal > 18 && trend !== 'NEUTRAL';

  // RSI — trend-aware: in a trending market, RSI confirms direction; in ranging, use extremes
  const rsi = indicators.rsi?.value ?? indicators.stochastic?.k ?? 50;
  if (trendIsStrong) {
    if (trend === 'BULLISH' && rsi > 50) { bull++; votes.push(`RSI ${rsi.toFixed(1)} above 50 (bullish trend confirmation)`); }
    else if (trend === 'BEARISH' && rsi < 50) { bear++; votes.push(`RSI ${rsi.toFixed(1)} below 50 (bearish trend confirmation)`); }
    else if (trend === 'BULLISH' && rsi < 30) { bear++; votes.push(`RSI ${rsi.toFixed(1)} extreme oversold (exhaustion warning)`); }
    else if (trend === 'BEARISH' && rsi > 70) { bull++; votes.push(`RSI ${rsi.toFixed(1)} extreme overbought (exhaustion warning)`); }
  } else if (adxKnown) {
    // Mean-reversion reading is only valid when we KNOW the market is ranging.
    // Without ADX this branch used to fire anyway (missing ADX coerced to 0),
    // manufacturing "oversold => bullish" votes in what may be a strong trend.
    if (rsi < 35) { bull++; votes.push(`RSI oversold (${rsi.toFixed(1)})`); }
    else if (rsi > 65) { bear++; votes.push(`RSI overbought (${rsi.toFixed(1)})`); }
  }

  // Stochastic — trend-aware: same logic as RSI
  const stochK = indicators.stochastic?.k ?? 50;
  if (trendIsStrong) {
    if (trend === 'BULLISH' && stochK > 50) { bull++; votes.push(`Stoch K ${stochK.toFixed(1)} above 50 (bullish confirmation)`); }
    else if (trend === 'BEARISH' && stochK < 50) { bear++; votes.push(`Stoch K ${stochK.toFixed(1)} below 50 (bearish confirmation)`); }
    else if (trend === 'BULLISH' && stochK < 20) { bear++; votes.push(`Stoch K ${stochK.toFixed(1)} extreme (trend exhaustion)`); }
    else if (trend === 'BEARISH' && stochK > 80) { bull++; votes.push(`Stoch K ${stochK.toFixed(1)} extreme (trend exhaustion)`); }
  } else if (adxKnown) {
    if (stochK < 25) { bull++; votes.push(`Stoch K oversold (${stochK.toFixed(1)})`); }
    else if (stochK > 75) { bear++; votes.push(`Stoch K overbought (${stochK.toFixed(1)})`); }
  }

  const macdHist = indicators.macd?.histogram ?? 0;
  if (macdHist > 0) { bull++; votes.push('MACD histogram positive'); }
  else if (macdHist < 0) { bear++; votes.push('MACD histogram negative'); }

  if (adxVal > 25 && trend === 'BULLISH') { bull++; votes.push(`ADX ${adxVal.toFixed(1)} + bullish trend`); }
  else if (adxVal > 25 && trend === 'BEARISH') { bear++; votes.push(`ADX ${adxVal.toFixed(1)} + bearish trend`); }

  // VWAP deviation — trend-aware: in a trend, VWAP position confirms direction
  const vwapDev = indicators.vwap?.deviationPercent ?? 0;
  const vwapRelation = (indicators.vwap?.priceRelation ?? '').toUpperCase();
  if (trendIsStrong) {
    if (trend === 'BULLISH' && vwapDev > 0) { bull++; votes.push(`Price above VWAP +${vwapDev.toFixed(2)}% (bullish confirmation)`); }
    else if (trend === 'BEARISH' && vwapDev < 0) { bear++; votes.push(`Price below VWAP ${vwapDev.toFixed(2)}% (bearish confirmation)`); }
  } else if (adxKnown) {
    if (vwapDev < -0.10) { bull++; votes.push(`Price below VWAP (${vwapDev.toFixed(2)}%)`); }
    else if (vwapDev > 0.10) { bear++; votes.push(`Price above VWAP (+${vwapDev.toFixed(2)}%)`); }
  }

  const obvTrend = indicators.obv?.trend ?? '';
  if (obvTrend === 'up') { bull++; votes.push('OBV uptrend'); }
  else if (obvTrend === 'down') { bear++; votes.push('OBV downtrend'); }

  const bullishPatterns = ['hammer', 'bullish_engulfing', 'morning_star', 'piercing_line', 'bullish_harami', 'inverted_hammer', 'three_white_soldiers'];
  const bearishPatterns = ['shooting_star', 'bearish_engulfing', 'evening_star', 'dark_cloud_cover', 'bearish_harami', 'hanging_man', 'three_black_crows'];
  const patterns: string[] = indicators.candlePatterns ?? [];
  if (patterns.some(p => bullishPatterns.includes(p))) { bull++; votes.push(`Bullish candle: ${patterns.filter(p => bullishPatterns.includes(p)).join(',')}`); }
  if (patterns.some(p => bearishPatterns.includes(p))) { bear++; votes.push(`Bearish candle: ${patterns.filter(p => bearishPatterns.includes(p)).join(',')}`); }

  const currentPrice = indicators.currentPrice ?? 0;
  const atr = indicators.atr?.value ?? indicators.atr ?? (currentPrice * 0.0005);

  if (bull < 4 && bear < 4) {
    return { newTrades: [], positionUpdates: [], marketOverview: `Rule-based (${symbol}): insufficient confluence — bull=${bull} bear=${bear} (need 4+)`, nextScanFocus: 'Waiting for 4+ indicator alignment' };
  }

  const direction = bull >= bear ? 'BUY' : 'SELL';
  const winningScore = Math.max(bull, bear);
  const confidence = Math.round((winningScore / 7) * 100);

  const entry = currentPrice;
  // ── ATR-based SL with minimum pip floor (prevents tight SL stop-outs) ──────
  // SL = max(1.8×ATR, minPipFloor) — gives trades room to breathe on M15 data
  const pipSize = getPipSize(symbol);
  const isJpy = symbol.includes('JPY');
  const isXau = symbol.includes('XAU');
  const minSlPips = isXau ? 300 : isJpy ? 22 : 16; // minimum pip floors
  const minSlDist = minSlPips * pipSize;
  const slMult = confidence >= 86 ? 2.0 : 1.8; // wider SL for M15 timeframe
  const tpMult = confidence >= 86 ? 4.0 : 3.6; // scale TP to maintain 2:1 R:R
  const rawSlDist = atr * slMult;
  const effectiveSlDist = Math.max(rawSlDist, minSlDist); // enforce minimum
  const effectiveTpDist = Math.max(atr * tpMult, effectiveSlDist * 2.0); // always at least 2:1
  const sl = direction === 'BUY' ? entry - effectiveSlDist : entry + effectiveSlDist;
  const tp = direction === 'BUY' ? entry + effectiveTpDist : entry - effectiveTpDist;

  let lotSize = config.baseLotSize;
  if (config.useKellyCriterion && !config.lockSettings) {
    const pct = (winningScore / 7);
    const fractionalKelly = pct * 0.25;
    lotSize = Math.min(config.maxLotSize, Math.max(config.baseLotSize, parseFloat((config.baseLotSize * (1 + fractionalKelly)).toFixed(2))));
  }

  const trade = {
    action: 'OPEN_TRADE',
    strategy: 'momentum',
    symbol,
    direction,
    confidence,
    reason: `Rule-based consensus — ${winningScore}/7 indicators agree. Votes: ${votes.join('; ')}`,
    confluences: votes,
    entryPrice: entry,
    stopLoss: sl,
    takeProfit: tp,
    lotSize,
    holdTime: '30min',
    urgency: 'IMMEDIATE',
  };

  return {
    newTrades: [trade],
    decisions: [trade],
    positionUpdates: [],
    marketOverview: `Rule-based ${direction} on ${symbol}: ${winningScore}/7 indicators aligned. No AI API call used.`,
    nextScanFocus: `Monitor ${symbol} ${direction} for follow-through`,
    engineConfidence: confidence,
    activeStrategies: ['momentum'],
    tradingWindowQuality: 'good',
  };
}

// ── FX rules lane (no-AI decision) — 2026-11-07 ─────────────────────────────
// Scores each pre-filtered pair with fx-rules-score.ts and builds the SAME
// decision object the AI returns, so processDecision's gates all apply. With
// FX_DECISION_MODE=ai (the default) these picks are only logged to
// fx_decision_shadow — they never reach processDecision.
interface RulesPick { rs: RulesScore; decision: any | null; session: string; hour: number }
type ScanCtl = { scanId: string; cancelled: boolean; fallbackDone: boolean; fallback?: (reason: string) => Promise<void> };

const _modelIdeaCache = new Map<number, { at: number; ideas: Record<string, { direction: string; model: string }>; stats: Record<string, { avgR: number; n: number }> }>();
async function recentModelIdeas(userId: number) {
  const c = _modelIdeaCache.get(userId);
  if (c && Date.now() - c.at < 5 * 60_000) return c;
  const fresh = { at: Date.now(), ideas: {} as Record<string, { direction: string; model: string }>, stats: {} as Record<string, { avgR: number; n: number }> };
  try {
    const { pool } = await import('../db');
    const a = await pool.query(
      `SELECT DISTINCT ON (symbol) symbol, model, direction FROM fx_model_decisions
        WHERE user_id = $1 AND engine = 'fx' AND direction IN ('BUY','SELL') AND created_at > now() - interval '60 minutes'
        ORDER BY symbol, created_at DESC`, [userId]);
    for (const r of a.rows) fresh.ideas[String(r.symbol).toUpperCase().replace('/', '')] = { direction: r.direction, model: r.model };
    const b = await pool.query(
      `SELECT model, avg(r_multiple) avg_r, count(*) n FROM fx_model_decisions
        WHERE user_id = $1 AND engine = 'fx' AND result IN ('WIN','LOSS','EXPIRED') AND created_at > now() - interval '30 days'
        GROUP BY model`, [userId]);
    for (const r of b.rows) fresh.stats[r.model] = { avgR: Number(r.avg_r) || 0, n: Number(r.n) || 0 };
  } catch { /* table missing / DB hiccup → no model term */ }
  _modelIdeaCache.set(userId, fresh);
  return fresh;
}

async function buildRulesPicks(userId: number, marketAnalysis: Record<string, any>, htfMarketData?: Record<string, HTFBiasData>, newsContext?: NewsContext): Promise<RulesPick[]> {
  const state = engineStates[userId];
  if (!state) return [];
  const now = new Date();
  const hour = now.getUTCHours();
  const session = sessionForHour(hour);
  const minScore = fxRulesMinScore(state.config.minConfidence);
  const { classifyDayType, sessionFor } = await import('./fx-models');
  const { canonSession } = await import('../utils/session');
  let brains: Record<string, any> = {};
  try { const { getFxBrain } = await import('./fx-brain'); brains = await getFxBrain(userId); } catch { /* no brain term */ }
  const models = await recentModelIdeas(userId);
  const paceOn = (state.config as any).goalPaceEnabled !== false;
  const plan = paceOn ? getPacePlan(userId, state.config) : null;
  const shadowOn = (state.config as any)?.brainShadowEnabled !== false;
  const out: RulesPick[] = [];

  for (const [symbol, data] of Object.entries(marketAnalysis) as [string, any][]) {
    try {
      const sym = String(symbol).toUpperCase().replace('/', '');
      const { bull, bear } = countIndicatorAlignment(data);
      const direction = bull >= bear ? 'BUY' : 'SELL';
      const { h1, h4 } = mtfStack(state, symbol);
      const adx = adxOrNull(data);
      const relVolume = (data.volumeMetrics?.relativeVolume ?? null) as number | null;
      const dayType = (h1 || h4) ? classifyDayType({ adx, relVolume, h1: h1?.trend, h4: h4?.trend, session: sessionFor(now) }).dayType : null;
      const rec = selectStrategyForPair(symbol, data, htfMarketData?.[symbol], state.asiaRangeHigh?.[symbol], state.asiaRangeLow?.[symbol],
        hour, now.getUTCMinutes(), state.lastHighImpactNewsAt, state.config.strategyMode);

      // Sniper-ORB confluence (rules lane): today's opening-range state via
      // the 60s cache shared with the AI prompt path. Skipped entirely when
      // sniper-ORB is off or an ORB trade already fired this pair today
      // (shared orbDailyFired marker). The score term only pays out when the
      // pick direction matches the breakout direction.
      const _orbState = sniperOrbEnabled(state.config) && state.orbDailyFired?.[symbol] !== getNYTime(Date.now()).dateStr
        ? await getSniperOrbState(userId, symbol)
        : null;
      const _orbRetest = !!(_orbState && _orbState.phase === 'retest');

      // fx-brain: edge of the conditions this pick sits in vs the pair baseline,
      // and whether it sits in a FAILS condition (same predicate as fxBrainGateVerdict).
      const b = brains[sym.split('.')[0].replace(/[^A-Z0-9]/g, '')];
      let brainEdge: number | null = null, brainFail: string | null = null;
      if (b) {
        const hourLabel = `${hour}:00 UTC`;
        const hits = (p: any) =>
          (p.dimension === 'session' && canonSession(p.value, hour) === canonSession(session, hour)) ||
          (p.dimension === 'hour' && p.value === hourLabel) ||
          (p.dimension === 'direction' && String(p.value).toUpperCase() === direction);
        let edge = 0, any = false;
        for (const p of [...(b.works || []), ...(b.fails || [])]) {
          if (!hits(p) || p.trades < 10) continue;
          edge += Number(p.edgeVsPair) || 0; any = true;
        }
        const failHit = (b.fails || []).find((p: any) => hits(p) && (p.dimension !== 'direction' || p.trades >= Number(process.env.FX_BRAIN_GATE_MIN_DIR_TRADES ?? 20)));
        if (failHit && process.env.FX_BRAIN_GATE_ENABLED !== 'false') brainFail = `${failHit.dimension}=${failHit.value}`;
        // Brain shadow outcomes for this session, blended at BRAIN_SHADOW_WEIGHT.
        const sh = shadowOn ? getShadowSessionStat(userId, symbol, session) : null;
        const shN = sh ? sh.wins + sh.losses : 0;
        if (sh && shN >= 5) { edge += SHADOW_WEIGHT() * ((sh.wins / shN) * 100 - (Number(b.winRate) || 0)); any = true; }
        brainEdge = any ? edge : null;
      }

      const pw = plan ? paceWindowFor(plan, symbol, direction, hour) : null;
      const idea = models.ideas[sym];
      const mstat = idea ? models.stats[idea.model] : null;

      const rs = scoreFxPair({
        symbol, bull, bear, dayType,
        h1: h1?.trend ?? null, h4: h4?.trend ?? null,
        adx, m15Trend: data.trend ?? null,
        strategy: rec.strategy, strategyPriority: rec.priority, minConfluences: rec.minConfluences || 0,
        brainEdge, brainFail,
        pace: pw ? pw.verdict : null,
        model: idea && mstat ? { direction: idea.direction, avgR: mstat.avgR, n: mstat.n } : null,
        newsSoon: !!newsContext?.highImpactSoon,
        relVolume,
        orbRetest: _orbRetest,
        orbDirection: _orbState?.breakoutDir ?? null,
      });

      let decision: any = null;
      const price = Number(data.currentPrice) || 0;
      if (!rs.skip && rs.score >= minScore && price > 0) {
        // SL/TP: same ATR + pip-floor logic as generateRuleBasedSignals.
        const atr = Number(data.atr?.value ?? data.atr) || price * 0.0005;
        const pipSize = getPipSize(symbol);
        const minSlPips = symbol.includes('XAU') ? 300 : symbol.includes('JPY') ? 22 : 16;
        const slDist = Math.max(atr * (rs.score >= 86 ? 2.0 : 1.8), minSlPips * pipSize);
        const tpDist = Math.max(atr * (rs.score >= 86 ? 4.0 : 3.6), slDist * 2.0);
        const isBuy = rs.direction === 'BUY';
        decision = {
          action: 'OPEN_TRADE',
          strategy: rec.priority !== 'none' && rec.strategy ? rec.strategy : 'momentum',
          symbol,
          direction: rs.direction,
          confidence: rs.score,
          reason: `Rules lane ${rs.score}/99 — ${Object.entries(rs.terms).filter(([k, v]) => k !== 'base' && v !== 0).map(([k, v]) => `${k}${v > 0 ? '+' : ''}${Math.round(v)}`).join(' ')}`,
          confluences: [`${Math.max(bull, bear)}/7 indicator votes`, `H1 ${h1?.trend ?? 'n/a'} / H4 ${h4?.trend ?? 'n/a'}`, `day ${dayType ?? 'n/a'}`],
          entryPrice: price,
          stopLoss: isBuy ? price - slDist : price + slDist,
          takeProfit: isBuy ? price + tpDist : price - tpDist,
          lotSize: state.config.baseLotSize,
          holdTime: '30min',
          urgency: 'IMMEDIATE',
          decisionLane: 'rules',
        };
        // ORB-sniper: when the retest term actually paid out for a
        // sniper-family pick, mark the decision so processDecision applies
        // the shared once-per-pair-per-day ORB coordination + brain tag.
        if ((rs.terms.orb || 0) > 0) {
          const _st = String(decision.strategy || '').toLowerCase();
          if (_st === 'sniper' || _st === 'prop_firm_sniper') {
            decision.orbSetup = true;
            if (Array.isArray(decision.confluences) && !decision.confluences.includes('ORB breakout+retest')) {
              decision.confluences = [...decision.confluences, 'ORB breakout+retest'];
            }
          }
        }
      }
      out.push({ rs, decision, session, hour });
    } catch { /* one pair failing never blocks the others */ }
  }
  return out;
}

function logRulesPicks(userId: number, scanId: string, mode: string, picks: RulesPick[], acted: Record<string, string> | null): void {
  void import('./fx-decision-shadow').then(({ logDecisionShadow }) => {
    for (const p of picks) {
      logDecisionShadow({
        userId, scanId, lane: 'rules', mode, symbol: p.rs.symbol, session: p.session, hourUtc: p.hour,
        picked: !!p.decision, acted: !!(acted && p.decision && acted[p.rs.symbol] !== undefined),
        direction: p.rs.direction, score: p.rs.score, terms: { ...p.rs.terms, skip: p.rs.skip },
        entry: p.decision?.entryPrice, sl: p.decision?.stopLoss, tp: p.decision?.takeProfit,
        gateResult: acted && p.decision ? (acted[p.rs.symbol] ?? null) : null,
      });
    }
  }).catch(() => {});
}

/** Send rules picks through the normal decision path (rules mode / hybrid fallback). */
async function actOnRulesPicks(userId: number, scanId: string, mode: string, picks: RulesPick[], newsContext: any, why: string): Promise<void> {
  const state = engineStates[userId];
  if (!state) return;
  const acted: Record<string, string> = {};
  const live = picks.filter(p => p.decision);
  addActivity(userId, { type: 'ai_decision', message: `⚙️ Rules lane (${why}) | ${live.length} decision(s): ${live.map(p => `${p.rs.direction} ${p.rs.symbol} ${p.rs.score}`).join(', ') || 'none'} — no AI call` });
  for (const p of live) {
    const before = state.tradesExecuted;
    try { await processDecision(userId, p.decision, newsContext); } catch (e: any) { addActivity(userId, { type: 'error', message: `Rules lane decision error: ${e?.message || e}` }); }
    acted[p.rs.symbol] = state.tradesExecuted > before ? 'filled' : 'not_filled';
  }
  state.lastSignalAt = new Date().toISOString();
  if (fxRulesShadowOn()) logRulesPicks(userId, scanId, mode, picks, acted);
}

function logAiShadow(userId: number, scanId: string, mode: string, status: string, decisions: any[] | null, gate?: Record<number, string>): void {
  void import('./fx-decision-shadow').then(({ logDecisionShadow }) => {
    const hour = new Date().getUTCHours();
    const session = sessionForHour(hour);
    const opens = (decisions || []).map((d, i) => ({ d, i })).filter(({ d }) => d?.action === 'OPEN_TRADE' && d?.symbol);
    if (!opens.length) {
      logDecisionShadow({ userId, scanId, lane: 'ai', mode, aiStatus: status, session, hourUtc: hour });
      return;
    }
    const n = (v: any) => { const x = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, '')); return Number.isFinite(x) ? x : null; };
    for (const { d, i } of opens) {
      logDecisionShadow({
        userId, scanId, lane: 'ai', mode, aiStatus: status, session, hourUtc: hour,
        symbol: String(d.symbol), direction: String(d.direction || '').toUpperCase() || null,
        picked: true, acted: mode !== 'rules', score: n(d.confidence),
        terms: { strategy: d.strategy ?? null, reason: String(d.reason || '').slice(0, 300) },
        entry: n(d.entryPrice), sl: n(d.stopLoss), tp: n(d.takeProfit), gateResult: gate?.[i] ?? null,
      });
    }
  }).catch(() => {});
}

// ── Indicator pre-filter: count indicator direction votes ────────────────────
// TREND-AWARE LOGIC: In a confirmed trending market (ADX > 22), oscillators like
// RSI and Stochastic CONFIRM the trend rather than signal reversals. Treating
// RSI<38 as "bull" in a BEARISH downtrend is wrong — it means continuation.
// In NEUTRAL/ranging markets we keep the original mean-reversion interpretation.
function countIndicatorAlignment(data: any): { bull: number; bear: number } {
  let bull = 0;
  let bear = 0;

  const trend = data.trend ?? 'NEUTRAL';
  const _adxRaw2 = adxOrNull(data);
  const adxKnown = _adxRaw2 !== null;
  const adxVal = _adxRaw2 ?? 0;
  // trendIsStrong: restored to ADX>20 (was lowered to 15, which flipped RSI/Stoch/VWAP
  // votes into "trend-confirming" mode in barely-trending markets and manufactured
  // false 4-vote agreement in chop — a contributor to the loss spike).
  const trendIsStrong = adxKnown && adxVal > 20 && trend !== 'NEUTRAL';

  // Vote 1: RSI — trend-aware
  // Trending: RSI above/below 50 CONFIRMS trend direction (momentum, not reversal)
  // Neutral: RSI extreme levels signal potential mean reversion
  const rsiVal = data.rsi?.value ?? 50;
  if (trendIsStrong) {
    if (trend === 'BULLISH' && rsiVal > 50) bull++;
    else if (trend === 'BEARISH' && rsiVal < 50) bear++;
    // Only count exhaustion reversal at extremes in a trend
    else if (trend === 'BULLISH' && rsiVal < 30) bear++;
    else if (trend === 'BEARISH' && rsiVal > 70) bull++;
  } else {
    // Neutral/ranging: mean reversion
    if (rsiVal < 38) bull++; else if (rsiVal > 62) bear++;
  }

  // Vote 2: Stochastic %K — trend-aware (same logic as RSI)
  const stochK = data.stochastic?.k ?? 50;
  if (trendIsStrong) {
    if (trend === 'BULLISH' && stochK > 50) bull++;
    else if (trend === 'BEARISH' && stochK < 50) bear++;
    // Extreme exhaustion only
    else if (trend === 'BULLISH' && stochK < 20) bear++;
    else if (trend === 'BEARISH' && stochK > 80) bull++;
  } else {
    if (stochK < 28) bull++; else if (stochK > 72) bear++;
  }

  // Vote 3: MACD histogram — directional (no change, always trend-aware by nature)
  const macdHist = data.macd?.histogram ?? 0;
  if (macdHist > 0) bull++; else if (macdHist < 0) bear++;

  // Vote 3b: MACD centerline — MACD line above/below zero = sustained trend bias
  // MACD line < 0 means bearish momentum has persisted. This is different from
  // the histogram (which shows acceleration). The centerline rarely flips in
  // intraday ranges so this is a reliable trend-direction vote.
  const macdLine = data.macd?.macd ?? data.macd?.value ?? null;
  if (macdLine !== null) {
    if (macdLine > 0) bull++; else if (macdLine < 0) bear++;
  }

  // Vote 4: ADX + DI trend direction — lowered threshold to match new trend detection
  if (adxVal > 15 && trend === 'BULLISH') bull++;
  else if (adxVal > 15 && trend === 'BEARISH') bear++;

  // Vote 5: OBV trend (unchanged — volume direction is always directional)
  const obvTrend = data.obv?.trend ?? '';
  if (obvTrend === 'up') bull++; else if (obvTrend === 'down') bear++;

  // Vote 6: VWAP price relation — trend-aware
  // In a trend: price position vs VWAP CONFIRMS trend (price above VWAP = bullish, below = bearish)
  // In neutral: price below VWAP = potential mean-reversion buy, above = potential fade
  const vwapRelation = (data.vwap?.priceRelation ?? '').toUpperCase();
  if (trendIsStrong) {
    if (trend === 'BULLISH' && vwapRelation === 'ABOVE') bull++;
    else if (trend === 'BEARISH' && vwapRelation === 'BELOW') bear++;
  } else {
    if (vwapRelation === 'BELOW') bull++; else if (vwapRelation === 'ABOVE') bear++;
  }

  return { bull, bear };
}

// ─────────────────────────────────────────────────────────────────────────────
// PER-PAIR ADAPTIVE STRATEGY SELECTOR
// Reads current market conditions for a single pair and returns the strategy
// most likely to be profitable RIGHT NOW, independent of the user's global
// strategy mode setting.  The selector is deterministic (no AI API call) and
// runs before the AI prompt is assembled so the AI gets a clear instruction
// per pair.
//
// Priority order (first match wins):
//  1. News Fade        — post-news spike exhaustion window (5-30 min after event)
//  2. Asia Range Break — London open (07-08 UTC) + Asia range defined
//  3. Session Breakout — first 30 min of London or NY open + volume surge
//  4. ICT OTE          — H1 BOS/CHOCH confirmed + price in 61.8-78.6% Fib zone
//  5. SMC Demand/Supply— fresh demand/supply zone on H1/H4 + price returning
//  6. Sniper           — price at key Fib (38.2/61.8%) + S/R confluence + pattern
//  7. VWAP Reversion   — price > 0.15% from VWAP + RSI at extreme
//  8. Momentum         — ADX > 25 + strong DI separation + volume surging/above avg
//  9. Scalping         — ADX 15-28 + moderate trend + active London/NY session
// 10. Wait             — ADX < 12, DI close together, no clear structure
// ─────────────────────────────────────────────────────────────────────────────
interface StrategyRecommendation {
  strategy: string;
  reason: string;
  priority: 'high' | 'medium' | 'low' | 'none';
  minConfluences: number;
}

function selectStrategyForPair(
  symbol: string,
  data: any,
  htfBias: HTFBiasData | undefined,
  asiaHigh: number | undefined,
  asiaLow: number | undefined,
  utcHour: number,
  utcMinute: number,
  lastHighImpactNewsAt: string | null,
  globalStrategyMode: string,
): StrategyRecommendation {
  const adxVal   = (data.adx?.value ?? data.adx?.adx ?? 0) as number;
  const trend    = (data.trend ?? 'NEUTRAL') as string;
  const plusDI   = (data.plusDI ?? data.adx?.plusDI ?? 0) as number;
  const minusDI  = (data.minusDI ?? data.adx?.minusDI ?? 0) as number;
  const diSep    = Math.abs(plusDI - minusDI);
  const rsiVal   = (data.rsi?.value ?? 50) as number;
  const stochK   = (data.stochastic?.k ?? 50) as number;
  const vm       = data.volumeMetrics as VolumeMetrics | undefined;
  const volTrend = vm?.volumeTrend ?? 'average';
  const relVol   = vm?.relativeVolume ?? 1;
  const price    = data.currentPrice as number;
  const vwapVal  = data.vwap?.value as number | undefined;
  const sr       = data.supportResistance;
  const fib      = data.fibonacci?.retracementLevels as Record<string, number> | undefined;
  const patterns = (data.candlePatterns ?? []) as string[];
  const macdHist = (data.macd?.histogram ?? 0) as number;
  const obvTrend = (data.obv?.trend ?? '') as string;
  const isJpy    = symbol.includes('JPY');
  const isXau    = symbol.includes('XAU');
  const symUpper  = symbol.toUpperCase();
  const isCrypto = symUpper.includes('BTC') || symUpper.includes('XBT') || symUpper.includes('ETH') ||
                   symUpper.includes('LTC') || symUpper.includes('XRP') || symUpper.includes('ADA') ||
                   symUpper.includes('SOL') || symUpper.includes('BNB') || symUpper.includes('DOT');
  const utcDay   = new Date().getUTCDay(); // 0=Sun, 6=Sat
  const isWeekend = utcDay === 0 || utcDay === 6;

  // Helpers
  const pricePct  = (a: number, b: number) => Math.abs(a - b) / Math.max(b, 0.00001) * 100;
  const hasPattern = (...names: string[]) =>
    patterns.some(p => names.some(n => p.toLowerCase().includes(n.toLowerCase())));

  // ── 0. BTC / CRYPTO WEEKEND ─────────────────────────────────────────────
  // Crypto trades 24/7 but weekends = institutional players absent, retail-driven,
  // wider spreads, lower liquidity — needs a distinct approach.
  //   Trending  (ADX ≥ 22): ride momentum continuation, smaller size (no institution to reverse on)
  //   Ranging   (ADX < 22): mean-revert between weekly range extremes, fade overextended moves
  if (isCrypto && isWeekend) {
    const isVolumeOk = volTrend === 'surging' || volTrend === 'above_average' || volTrend === 'average';
    const dayLabel = utcDay === 6 ? 'Saturday' : 'Sunday';
    if (adxVal >= 22 && trend !== 'NEUTRAL' && diSep >= 8 && isVolumeOk) {
      return {
        strategy: 'btc_weekend_momentum',
        reason: `Crypto ${dayLabel} — trending market (ADX=${adxVal.toFixed(1)}, ${trend}, DI_sep=${diSep.toFixed(1)}). Vol=${volTrend}. Institutions absent = cleaner trends. Ride direction with 50% reduced size. Tight trailing stop — weekend gaps can snap.`,
        priority: 'high',
        minConfluences: 4,
      };
    }
    // Ranging weekend — fade extremes, trade S/R bounces near weekly open
    const vwapNote = vwapVal && price
      ? ` Price ${((price - vwapVal) / vwapVal * 100).toFixed(2)}% from VWAP.`
      : '';
    return {
      strategy: 'btc_weekend_range',
      reason: `Crypto ${dayLabel} — ranging market (ADX=${adxVal.toFixed(1)}, no clear trend). Low institutional liquidity. Fade extremes, buy support, sell resistance. Mean-revert to VWAP.${vwapNote} Reduce size 50%. Avoid Sunday 20:00–21:00 UTC (CME gap zone).`,
      priority: 'medium',
      minConfluences: 4,
    };
  }

  // ── 1. NEWS FADE ────────────────────────────────────────────────────────
  if (lastHighImpactNewsAt) {
    const msSince = Date.now() - new Date(lastHighImpactNewsAt).getTime();
    const inFadeWindow = msSince >= 5 * 60000 && msSince <= 30 * 60000;
    const rsiExtreme = rsiVal > 72 || rsiVal < 28;
    const volDeclined = relVol < 1.0 && relVol > 0; // volume declining after spike
    if (inFadeWindow && rsiExtreme && volDeclined) {
      return {
        strategy: 'news_fade',
        reason: `Post-news fade: ${Math.round(msSince / 60000)}min after event, RSI=${rsiVal.toFixed(1)} (extreme), volume declining (${relVol.toFixed(2)}x)`,
        priority: 'high',
        minConfluences: 3,
      };
    }
  }

  // ── 2. ASIA RANGE BREAKOUT ──────────────────────────────────────────────
  // London open window (07:00–08:30 UTC). Asia range must be set.
  const isLondonOpenWindow = (utcHour === 7) || (utcHour === 8 && utcMinute < 30);
  if (isLondonOpenWindow && asiaHigh && asiaLow && price) {
    const asiaRange = asiaHigh - asiaLow;
    const nearHigh = pricePct(price, asiaHigh) < 0.15;
    const nearLow  = pricePct(price, asiaLow)  < 0.15;
    const brokenHigh = price > asiaHigh;
    const brokenLow  = price < asiaLow;
    if ((nearHigh || nearLow || brokenHigh || brokenLow) && relVol >= 1.2 && asiaRange > 0) {
      const side = (brokenHigh || nearHigh) ? 'AsiaHigh breakout' : 'AsiaLow breakdown';
      return {
        strategy: 'asia_range_breakout',
        reason: `London open window (${utcHour}:${utcMinute.toString().padStart(2,'0')} UTC). Asia range defined. ${side}. Vol=${volTrend} (${relVol.toFixed(2)}x)`,
        priority: 'high',
        minConfluences: 3,
      };
    }
  }

  // ── 3. SESSION BREAKOUT ─────────────────────────────────────────────────
  // First 30 min of London (07:00–07:30) or NY (13:00–13:30)
  const isLondonOpen = utcHour === 7 && utcMinute < 30;
  const isNYOpen     = utcHour === 13 && utcMinute < 30;
  if ((isLondonOpen || isNYOpen) && relVol >= 1.4 && adxVal >= 15) {
    return {
      strategy: 'session_breakout',
      reason: `${isLondonOpen ? 'London' : 'NY'} open breakout window (${utcHour}:${utcMinute.toString().padStart(2,'0')} UTC). ADX=${adxVal.toFixed(1)}, Vol=${volTrend} (${relVol.toFixed(2)}x). First-30-min momentum.`,
      priority: 'high',
      minConfluences: 3,
    };
  }

  // ── 4. ICT OTE ──────────────────────────────────────────────────────────
  // H1 BOS or CHOCH detected + price inside 61.8–78.6% retracement zone
  if (htfBias?.bosChoch.detected && fib && price) {
    const f618 = fib['61.8'];
    const f786 = fib['78.6'];
    if (f618 && f786) {
      const lo = Math.min(f618, f786);
      const hi = Math.max(f618, f786);
      const inOTE = price >= lo * 0.9995 && price <= hi * 1.0005;
      if (inOTE) {
        return {
          strategy: 'ict_ote',
          reason: `H1 ${htfBias.bosChoch.type} (${htfBias.bosChoch.direction}) + price in OTE zone (61.8–78.6% Fib: ${lo.toFixed(5)}–${hi.toFixed(5)}). Institutional precision entry.`,
          priority: 'high',
          minConfluences: 5,
        };
      }
    }
  }

  // ── 5. SMC DEMAND / SUPPLY ──────────────────────────────────────────────
  // HTF is in premium/discount zone + Wyckoff accumulation/distribution
  if (htfBias?.premiumDiscount && htfBias.wyckoff.detected) {
    const phase = htfBias.wyckoff.phase;
    const zone  = htfBias.premiumDiscount.zone;
    const isBull = (phase === 'ACCUMULATION' || phase === 'MARKUP') && zone === 'DISCOUNT';
    const isBear = (phase === 'DISTRIBUTION' || phase === 'MARKDOWN') && zone === 'PREMIUM';
    if (isBull || isBear) {
      return {
        strategy: 'smc_demand_supply',
        reason: `HTF zone: ${zone} + Wyckoff ${phase}. Price ${isBull ? 'at discount demand zone → BUY' : 'at premium supply zone → SELL'}. Smart money footprint confirmed.`,
        priority: 'high',
        minConfluences: 5,
      };
    }
  }

  // ── 6. SNIPER ────────────────────────────────────────────────────────────
  // Price at Fib 38.2% or 61.8% + nearby S/R + reversal candle pattern
  const hasReversalPattern = hasPattern(
    'Engulfing', 'Hammer', 'Morning Star', 'Evening Star', 'Pin Bar', 'Doji', 'Shooting Star', 'Tweezer'
  );
  const nearFib = fib && price && (
    (fib['38.2'] && pricePct(price, fib['38.2']) < 0.12) ||
    (fib['61.8'] && pricePct(price, fib['61.8']) < 0.12)
  );
  const fibLabel = nearFib && fib
    ? (fib['38.2'] && pricePct(price, fib['38.2']) < 0.12 ? '38.2%' : '61.8%')
    : null;
  const nearSRLevel = sr && price && (
    (sr.supports  || []).some((s: number) => pricePct(price, s) < 0.15) ||
    (sr.resistances || []).some((r: number) => pricePct(price, r) < 0.15)
  );
  if (nearFib && nearSRLevel && hasReversalPattern && adxVal >= 12) {
    return {
      strategy: 'sniper',
      reason: `Price at Fib ${fibLabel} + S/R confluence + ${patterns.find(p => ['Engulfing','Hammer','Star','Pin'].some(n => p.includes(n))) || 'reversal pattern'}. Precision sniper setup.`,
      priority: 'high',
      minConfluences: 5,
    };
  }

  // ── 6b. ORDER FLOW ──────────────────────────────────────────────────────
  // CVD divergence, absorption, or volume imbalance detected
  {
    const { computeOrderFlow } = require('./orderflow-strategy');
    const ofCandles: any[] = data.candles || [];
    if (ofCandles.length >= 10) {
      const of = computeOrderFlow(ofCandles, Math.min(30, ofCandles.length));
      if (of.direction !== 'NEUTRAL' && of.confidence >= 60) {
        const factors = [
          of.divergence    ? `delta divergence (${of.divergenceType})` : null,
          of.absorption    ? `absorption (${of.absorptionType})` : null,
          of.imbalance     ? `volume imbalance (${of.imbalanceType})` : null,
          `CVD ${of.cvdTrend}`,
        ].filter(Boolean).join(' | ');
        return {
          strategy: 'order_flow',
          reason: `Order Flow ${of.direction}: ${factors}. Conf=${of.confidence}%. CVD reading institutional positioning — trade WITH the delta, not against it.`,
          priority: of.confidence >= 75 ? 'high' : 'medium',
          minConfluences: 4,
        };
      }
    }
  }

  // ── 7. VWAP MEAN REVERSION ──────────────────────────────────────────────
  // Price > 0.15% from VWAP + RSI at extreme + volume declining on the push
  if (vwapVal && price) {
    const vwapDevPct = Math.abs((price - vwapVal) / vwapVal * 100);
    const rsiExtreme = rsiVal > 68 || rsiVal < 32;
    const volDeclining = relVol < 0.85;
    if (vwapDevPct > 0.15 && rsiExtreme && volDeclining) {
      const dir = price > vwapVal ? 'above (fade SELL)' : 'below (fade BUY)';
      return {
        strategy: 'vwap_mean_reversion',
        reason: `Price ${vwapDevPct.toFixed(3)}% ${dir} VWAP. RSI=${rsiVal.toFixed(1)} (extreme). Volume declining (${relVol.toFixed(2)}x). Mean reversion toward VWAP.`,
        priority: 'medium',
        minConfluences: 3,
      };
    }
  }

  // ── 8. MOMENTUM ─────────────────────────────────────────────────────────
  // ADX ≥ 25, strong DI separation, volume above average or surging
  const isVolumeGood = volTrend === 'surging' || volTrend === 'above_average';
  if (adxVal >= 25 && trend !== 'NEUTRAL' && diSep >= 10 && isVolumeGood) {
    return {
      strategy: 'momentum',
      reason: `Strong trend: ADX=${adxVal.toFixed(1)}, DI_sep=${diSep.toFixed(1)} (${trend}), Vol=${volTrend} (${relVol.toFixed(2)}x). Ride institutional momentum.`,
      priority: 'high',
      minConfluences: 3,
    };
  }
  // Moderate momentum (ADX 20-25)
  if (adxVal >= 20 && trend !== 'NEUTRAL' && diSep >= 8 && relVol >= 0.9) {
    return {
      strategy: 'momentum',
      reason: `Moderate trend: ADX=${adxVal.toFixed(1)}, DI_sep=${diSep.toFixed(1)}, Vol=${volTrend}. Momentum continuation likely.`,
      priority: 'medium',
      minConfluences: 3,
    };
  }

  // ── 9. SCALPING ──────────────────────────────────────────────────────────
  // ADX 15-28, mild-moderate trend, active London/NY session, volume ≥ average
  const isActiveSession = (utcHour >= 7 && utcHour < 12) || (utcHour >= 13 && utcHour < 19);
  const sym = symbol.toUpperCase();
  const notLowLiquidityAsian = !(
    (utcHour >= 0 && utcHour < 7) && (sym.includes('EUR') || sym.includes('GBP') || sym.includes('CHF')) && !isJpy
  );
  if (adxVal >= 15 && adxVal < 28 && trend !== 'NEUTRAL' && isActiveSession && relVol >= 0.7 && notLowLiquidityAsian) {
    const session = (utcHour >= 7 && utcHour < 12) ? 'London' : 'NY';
    return {
      strategy: 'scalping',
      reason: `M15 trend ${trend} (ADX=${adxVal.toFixed(1)}), active ${session} session, Vol=${volTrend} (${relVol.toFixed(2)}x). Momentum scalp in trend direction.`,
      priority: 'medium',
      minConfluences: 4,
    };
  }

  // ── 10. NO CLEAR SETUP ───────────────────────────────────────────────────
  if (adxVal < 12 || diSep < 6) {
    return {
      strategy: 'wait',
      reason: `Market ranging/directionless: ADX=${adxVal.toFixed(1)}, DI_sep=${diSep.toFixed(1)}. No strategy has an edge right now. Wait for trend to emerge.`,
      priority: 'none',
      minConfluences: 0,
    };
  }

  // Mild/unclear conditions — only fire if there's a genuine trend (ADX≥20, DI_sep≥8).
  // Previously this defaulted to a tradeable 'momentum' at ADX as low as 12, which
  // produced whipsaw entries in chop. If the trend isn't real, WAIT (no edge).
  if (adxVal >= 20 && diSep >= 8 && trend !== 'NEUTRAL') {
    return {
      strategy: globalStrategyMode || 'momentum',
      reason: `Moderate trend (ADX=${adxVal.toFixed(1)}, DI_sep=${diSep.toFixed(1)}, ${trend}). Configured strategy: ${globalStrategyMode || 'momentum'}.`,
      priority: 'low',
      minConfluences: 4,
    };
  }
  return {
    strategy: 'wait',
    reason: `No clear edge (ADX=${adxVal.toFixed(1)}, DI_sep=${diSep.toFixed(1)}). Choppy/mild — waiting for a real setup rather than forcing a momentum trade.`,
    priority: 'none',
    minConfluences: 0,
  };
}

async function runAILiveAnalysis(userId: number, marketAnalysis: Record<string, any>, brain: any, newsContext?: NewsContext, crossAssets?: Record<string, any>, triggerAlerts?: string[], htfMarketData?: Record<string, HTFBiasData>, scanCtl?: ScanCtl): Promise<void> {
  const state = engineStates[userId];
  if (!state) return;

  const aiMode = state.config.aiMode || 'full';

  // ── Rule-Based Mode: zero API calls ─────────────────────────────────
  if (aiMode === 'rule_based') {
    addActivity(userId, { type: 'info', message: '⚙️ Rule-based mode — processing indicator consensus (no API call)' });
    let totalSignals = 0;
    for (const [symbol, data] of Object.entries(marketAnalysis) as [string, any][]) {
      const result = generateRuleBasedSignals({ ...data, currentPrice: data.currentPrice }, state.config, symbol);
      if (result.decisions && result.decisions.length > 0) {
        totalSignals += result.decisions.length;
        addActivity(userId, { type: 'ai_decision', symbol, message: `Rule-based: ${result.decisions[0].direction} on ${symbol} | Confidence: ${result.engineConfidence}% | ${result.decisions.length} signal(s)`, details: { marketOverview: result.marketOverview } });
        for (const decision of result.decisions) {
          await processDecision(userId, decision, newsContext);
        }
      }
    }
    if (totalSignals === 0) {
      addActivity(userId, { type: 'info', message: 'Rule-based: no signals generated this cycle — insufficient indicator alignment across all pairs' });
    }
    state.lastSignalAt = new Date().toISOString();
    return;
  }

  // ── Pre-filter gate: skip AI call for pairs with no indicator alignment ──────
  // Raised from 3 → 4 votes required. 3/7 is only 43% alignment (near coin-flip).
  // 4/7 is 57% — meaningful majority. This dramatically reduces low-quality signals.
  {
    const filteredAnalysis: Record<string, any> = {};
    const voteSummary: string[] = [];
    const PREFILTER_VOTE_THRESHOLD = 4;
    for (const [sym, data] of Object.entries(marketAnalysis) as [string, any][]) {
      const { bull, bear } = countIndicatorAlignment(data);
      const direction = bull >= bear ? `🟢${bull}B` : `🔴${bear}R`;
      const passed = bull >= PREFILTER_VOTE_THRESHOLD || bear >= PREFILTER_VOTE_THRESHOLD;
      voteSummary.push(`${sym}:${direction}${passed ? '✓' : '✗'}`);
      if (passed) {
        filteredAnalysis[sym] = data;
      }
    }
    addActivity(userId, { type: 'info', message: `Pre-filter votes (need ${PREFILTER_VOTE_THRESHOLD}+): ${voteSummary.join(' | ')}` });
    if (Object.keys(filteredAnalysis).length === 0) {
      addActivity(userId, { type: 'info', message: `Pre-filter: no pairs with ${PREFILTER_VOTE_THRESHOLD}+ indicator votes this cycle — AI call skipped (market in full consolidation)` });
      return;
    }
    // Use filtered set for the AI call
    marketAnalysis = filteredAnalysis;
  }

  // ── FX decision lanes (2026-11-07): FX_DECISION_MODE=ai|rules|hybrid ──────
  // ai (default): unchanged AI path; the rules lane is scored in the
  //   background and only LOGGED to fx_decision_shadow (FX_RULES_SHADOW).
  // rules: no AI call; rules decisions go through processDecision.
  // hybrid: AI decides; when the AI fails (no client, bad reply, error,
  //   150s cap) the rules decisions are used for this scan instead.
  const _fxMode = fxDecisionMode();
  const _fxShadow = fxRulesShadowOn();
  const _scanId = scanCtl?.scanId || `${userId}-${Date.now()}`;
  let _rulesP: Promise<RulesPick[]> | null = null;
  if (_fxMode !== 'ai' || _fxShadow) {
    _rulesP = buildRulesPicks(userId, { ...marketAnalysis }, htfMarketData, newsContext).catch(() => [] as RulesPick[]);
  }
  if (_fxMode === 'rules') {
    await actOnRulesPicks(userId, _scanId, _fxMode, await _rulesP!, newsContext, 'FX_DECISION_MODE=rules');
    return;
  }
  if (_fxMode === 'ai' && _rulesP) {
    const _p = _rulesP;
    void _p.then(picks => logRulesPicks(userId, _scanId, _fxMode, picks, null)).catch(() => {});
  }
  const _aiFailed = async (status: string) => {
    if (_fxShadow) logAiShadow(userId, _scanId, _fxMode, status, null);
    if (_fxMode !== 'hybrid' || !_rulesP) return;
    if (scanCtl?.fallbackDone) return;
    if (scanCtl) scanCtl.fallbackDone = true;
    await actOnRulesPicks(userId, _scanId, _fxMode, await _rulesP, newsContext, `hybrid fallback — AI ${status}`);
  };
  if (scanCtl) scanCtl.fallback = (reason: string) => _aiFailed(reason);

  let openai: any;
  try {
    const { getUniversalAIClientForUser } = await import('../openai');
    try {
      // Critical: runAILiveAnalysis is the FX engine's live decision call.
      // Engine: gated + metered against the shared daily AI budget.
      // Lane: FX SESSION lane (Dec 15) — the scan spends the session
      // allowance it exists for: $2.00 inside London, $1.50 inside New
      // York, no borrowing across sessions, released surplus only
      // outside a window (engineAiBudgetGate enforces all of it, shared
      // with the MT5 confirmations). It was 'protected' (economy Groq
      // wrap 'general'), so the session reserves froze the scan itself —
      // 303 ai_call_failed/24h. Session cap dry → typed budget refusal
      // → rules-only degrade below, never a trade lock. Watch plans /
      // judges unchanged. Kill switch FX_SCAN_SESSION_LANE=off.
      const { fxScanAiLane } = await import('./ai-engine-budget');
      openai = await getUniversalAIClientForUser(userId, { critical: true, engine: true, engineLane: fxScanAiLane('protected') });
    } catch {
      addActivity(userId, { type: 'error', message: 'No AI API key configured. Cannot analyze.' });
      if (_fxMode !== 'ai' || _fxShadow) await _aiFailed('failed:no_client');
      return;
    }

    // ── Economy mode: override with Groq client (keep primary for fallback) ──
    const _primaryClient = openai;
    const _primaryModel = openai.defaultModel || 'gpt-4o';
    let _usingGroq = false;
    if (aiMode === 'economy' && process.env.GROQ_API_KEY) {
      try {
        const OpenAI = (await import('openai')).default;
        const groqClient = new OpenAI({
          apiKey: process.env.GROQ_API_KEY,
          baseURL: 'https://api.groq.com/openai/v1',
          maxRetries: 4,
          timeout: 90000,
        });
        (groqClient as any).defaultModel = 'openai/gpt-oss-120b';
        (groqClient as any).provider = 'groq';
        // The raw Groq override bypasses the universal builders — wrap it
        // so its calls stay inside the shared budget gate + telemetry.
        const { wrapEngineAiClient } = await import('../openai');
        const { fxScanAiLane: _fxScanLane } = await import('./ai-engine-budget');
        openai = wrapEngineAiClient(groqClient as any, userId, _fxScanLane('general'));
        _usingGroq = true;
        addActivity(userId, { type: 'info', message: '💚 Economy mode: routing to Groq Llama 3.3-70b (free tier) — cost reduced' });
      } catch {
        addActivity(userId, { type: 'info', message: 'Economy mode: Groq unavailable, falling back to primary AI client' });
      }
    } else if (aiMode === 'economy') {
      addActivity(userId, { type: 'info', message: '💚 Economy mode: GROQ_API_KEY not set — using primary client. Set GROQ_API_KEY for free routing.' });
    }

    const model = openai.defaultModel || 'gpt-4o';

    const now = new Date();
    const hour = now.getUTCHours();
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const day = dayNames[now.getUTCDay()];
    const session = hour < 7 ? 'Asian' : hour < 13 ? 'London' : hour < 20 ? 'New York' : 'Late NY';

    const openPositions = await getMergedOpenPositions(userId, marketAnalysis);
    const currentOpenCount = openPositions.length;
    state.openPositionCount = currentOpenCount;

    const brainInsights = brain?.learningInsights?.join('\n') || 'No prior learning data';
    const pairKnowledge = brain?.pairKnowledge ? JSON.stringify(brain.pairKnowledge, null, 1) : '{}';

    // ── Asia Range Tracking ────────────────────────────────────────────
    const nowUtc = new Date();
    const todayStr = nowUtc.toISOString().substring(0, 10);
    const hourUtc = nowUtc.getUTCHours();
    const isAsianSession = hourUtc >= 0 && hourUtc < 7;

    // Reset range each new day
    if (state.asiaRangeDate !== todayStr) {
      state.asiaRangeHigh = {};
      state.asiaRangeLow = {};
      state.asiaRangeDate = todayStr;
    }

    // Track Asia high/low per pair during Asian session
    if (isAsianSession) {
      for (const [sym, data] of Object.entries(marketAnalysis) as [string, any][]) {
        const price = data.currentPrice;
        if (typeof price === 'number' && price > 0) {
          if (state.asiaRangeHigh[sym] === undefined || price > state.asiaRangeHigh[sym]) {
            state.asiaRangeHigh[sym] = price;
          }
          if (state.asiaRangeLow[sym] === undefined || price < state.asiaRangeLow[sym]) {
            state.asiaRangeLow[sym] = price;
          }
        }
      }
    }

    // Track last high-impact news timestamp for news fade strategy. Stamp
    // the EVENT's time, not the scan time: re-stamping Date.now() on every
    // scan while the blackout was active made news_fade's "5–30 min after
    // the event" window open 5–30 min after the blackout LIFTED (up to
    // ~2h after a major print) instead of after the print.
    if (newsContext?.lastEventAt) {
      state.lastHighImpactNewsAt = newsContext.lastEventAt;
    }

    // ── Per-pair adaptive strategy selection ─────────────────────────────
    // Run BEFORE the AI prompt is assembled so each pair's recommended strategy
    // is injected into the market summary the AI reads.
    const nowForStrategy = new Date();
    const utcHourForStrategy = nowForStrategy.getUTCHours();
    const utcMinForStrategy  = nowForStrategy.getUTCMinutes();
    const pairStrategies: Record<string, StrategyRecommendation> = {};
    const stratSummaryLines: string[] = [];

    for (const [sym, data] of Object.entries(marketAnalysis) as [string, any][]) {
      const rec = selectStrategyForPair(
        sym,
        data,
        htfMarketData?.[sym],
        state.asiaRangeHigh[sym],
        state.asiaRangeLow[sym],
        utcHourForStrategy,
        utcMinForStrategy,
        state.lastHighImpactNewsAt,
        state.config.strategyMode,
      );
      pairStrategies[sym] = rec;
      if (rec.priority !== 'none') {
        stratSummaryLines.push(`${sym}→${rec.strategy.toUpperCase()}(${rec.priority}): ${rec.reason}`);
      }
    }

    // Log strategy selections for the activity feed (one combined line)
    if (stratSummaryLines.length > 0) {
      addActivity(userId, {
        type: 'info',
        message: `📊 Adaptive strategy selection:\n${stratSummaryLines.join('\n')}`,
      });
    }

    const marketSummary = Object.entries(marketAnalysis).map(([sym, data]: [string, any]) => {
      const sr = data.supportResistance;
      const fib = data.fibonacci;
      const vol = data.volatilityContext;
      const vm = data.volumeMetrics as VolumeMetrics | undefined;
      const asiaH = state.asiaRangeHigh[sym];
      const asiaL = state.asiaRangeLow[sym];
      const asiaRangeStr = (asiaH && asiaL) ? `, AsiaHigh=${asiaH}, AsiaLow=${asiaL}, AsiaRange=${(Math.abs(asiaH - asiaL) / getPipSize(sym)).toFixed(1)}pips` : '';
      const vwapVal = data.vwap?.value;
      const vwapDev = (vwapVal && data.currentPrice) ? ((data.currentPrice - vwapVal) / vwapVal * 100).toFixed(3) : 'N/A';
      const htf = htfMarketData?.[sym];
      const inlineHTFLabel = ((state.config as any).primaryTimeframe || 'M15') === 'H1' ? 'H4' : 'H1';
      const htfStr = htf ? `, ${inlineHTFLabel}_Bias=${htf.trend}, ${inlineHTFLabel}_BOS=${htf.bosChoch.detected ? `${htf.bosChoch.type}_${htf.bosChoch.direction}` : 'NONE'}, ${inlineHTFLabel}_PD=${htf.premiumDiscount.zone}, ${inlineHTFLabel}_Wyckoff=${htf.wyckoff.detected ? htf.wyckoff.phase : 'NONE'}` : '';
      // ADX_UNAVAILABLE, never "ADX=0.0" — zero is the strongest possible
      // ranging reading, so printing it told the model the market was dead flat
      // whenever the indicator simply had no data (which is the normal state:
      // adx_value has never once been non-zero across 104,868 logged rows).
      const adxNumRaw = adxOrNull(data);
      const pDI = (data.plusDI ?? data.adx?.plusDI ?? 0) as number;
      const mDI = (data.minusDI ?? data.adx?.minusDI ?? 0) as number;
      const diDir = pDI > 0 || mDI > 0
        ? (pDI > mDI ? `BULL(+DI ${pDI.toFixed(1)}>-DI ${mDI.toFixed(1)})` : `BEAR(-DI ${mDI.toFixed(1)}>+DI ${pDI.toFixed(1)})`)
        : 'DI_UNAVAILABLE';
      // ── Adaptive strategy recommendation for this pair ──────────────────
      const rec = pairStrategies[sym];
      const stratStr = rec && rec.priority !== 'none'
        ? ` ★STRATEGY=${rec.strategy.toUpperCase()}(priority:${rec.priority},need:${rec.minConfluences}conf)[${rec.reason}]`
        : ` ★STRATEGY=WAIT[${rec?.reason || 'no clear setup'}]`;
      return `${sym}: Price=${data.currentPrice}, Trend=${data.trend}, ADX=${adxNumRaw === null ? 'UNAVAILABLE(do NOT infer ranging)' : adxNumRaw.toFixed(1)}, DI_Direction=${diDir}, RSI=${data.rsi?.value?.toFixed(1) || 'N/A'}, Stoch K=${data.stochastic?.k?.toFixed(1) || 'N/A'} D=${data.stochastic?.d?.toFixed(1) || 'N/A'}, MACD=${data.macd?.macd?.toFixed(5) || 'N/A'}(hist=${data.macd?.histogram?.toFixed(5) || 'N/A'}), VWAP=${vwapVal?.toFixed(5) || 'N/A'} (Dev${vwapDev}%), OBV Trend=${data.obv?.trend || 'N/A'}, Patterns=[${(data.candlePatterns || []).join(',')}], Session=${data.sessionContext?.currentSession || 'N/A'}, Volatility=${vol?.percentile?.toFixed(0) || 'N/A'}%, ATR=${(vol?.currentATR ?? 0).toFixed(5)}, Support=${sr?.supports?.[0]?.toFixed(5) || 'N/A'}, Resistance=${sr?.resistances?.[0]?.toFixed(5) || 'N/A'}, Fib 38.2%=${fib?.retracementLevels?.['38.2']?.toFixed(5) || 'N/A'}, Volume=${vm ? `RelVol=${vm.relativeVolume}x (${vm.volumeTrend}), Spikes=${vm.volumeSpikes}` : 'N/A'}${asiaRangeStr}${htfStr}${stratStr}`;
    }).join('\n');

    let htfBiasSection = '';
    const promptHTFLabel = ((state.config as any).primaryTimeframe || 'M15') === 'H1' ? 'H4' : 'H1';
    if (htfMarketData && Object.keys(htfMarketData).length > 0) {
      const htfLines = Object.entries(htfMarketData).map(([sym, htf]) => {
        const m15Trend = marketAnalysis[sym]?.trend || 'NEUTRAL';
        const aligns = htf.trend === 'NEUTRAL' || m15Trend === 'NEUTRAL' ||
          (m15Trend === 'BULLISH' && htf.trend === 'BULLISH') ||
          (m15Trend === 'BEARISH' && htf.trend === 'BEARISH');
        const alignLabel = htf.trend === 'NEUTRAL' ? `${promptHTFLabel} NEUTRAL` : aligns ? `ALIGNS (M15 ${m15Trend} + ${promptHTFLabel} ${htf.trend})` : `⚠ CONFLICT (M15 ${m15Trend} vs ${promptHTFLabel} ${htf.trend})`;
        return `- ${sym}: ${promptHTFLabel} Trend=${htf.trend} | BOS/CHOCH=${htf.bosChoch.detected ? htf.bosChoch.description : 'No clear structure'} | PD Zone=${htf.premiumDiscount.zone} | Wyckoff=${htf.wyckoff.detected ? `${htf.wyckoff.phase}${htf.wyckoff.stage ? '/' + htf.wyckoff.stage : ''}` : 'None'} | ${alignLabel}`;
      }).join('\n');
      htfBiasSection = `
HTF BIAS (${promptHTFLabel} STRUCTURE — higher timeframe directional filter):
${htfLines}
${promptHTFLabel === 'H1' ? Object.keys(htfMarketData).map((sym) => { const h4 = h4BiasCache.get(sym)?.data; return h4 ? `- ${sym}: H4 Trend=${h4.trend} | BOS/CHOCH=${h4.bosChoch.detected ? h4.bosChoch.description : 'No clear structure'} | PD Zone=${h4.premiumDiscount.zone}` : `- ${sym}: H4 unavailable`; }).join('\n') : ''}
MULTI-TIMEFRAME RULES: H4 = trend, H1 = structure, M15 = entry timing only.${process.env.MTF_ENTRY_RULE === 'off' ? '' : ' Only propose an entry when H4 and H1 both agree with its direction; the server rejects entries that do not.'}${process.env.MTF_CLOSE_RULE === 'off' ? '' : ' Do NOT full-close an open trade because of an M15 pullback: only close when H1 or H4 structure has turned against it (BOS/CHOCH or trend flip). The broker stop protects it otherwise; the server refuses M15-only closes.'}
INSTRUCTION: Signals that ALIGN with ${promptHTFLabel} bias are high-quality institutional setups — give them +5% confidence bonus. Signals that CONFLICT with ${promptHTFLabel} bias are counter-trend fades — require 80%+ base confidence before firing. If ${promptHTFLabel} shows strong BOS/CHOCH in one direction and M15 signals the opposite, SKIP unless you have 5+ LTF confluences.
`;
    }

    if (marketAnalysis['BTCUSD'] || Object.keys(marketAnalysis).some((k) => /^BTC/i.test(k))) {
      try {
        const _btc = await import('./btc-profile');
        if (_btc.BTC_PROFILE_ON()) {
          const _bk = Object.keys(marketAnalysis).find((k) => /^BTC/i.test(k))!;
          htfBiasSection += `\n${_btc.btcContextLine(crossAssets, (state as any).lastFridayClose?.[_bk], marketAnalysis[_bk]?.currentPrice)}\n`;
        }
      } catch { /* context is optional */ }
    }

    const openPosStr = openPositions.length > 0
      ? openPositions.map((p: any) => {
          const pipSize = getPipSize(p.symbol || '');
          const pips = p.direction === 'BUY'
            ? (p.currentPrice - p.openPrice) / pipSize
            : (p.openPrice - p.currentPrice) / pipSize;
          const ticketId = p.ticket ?? p.id ?? 'unknown';
          const slInfo = p.sl > 0 ? p.sl : 'none';
          const tpInfo = p.tp > 0 ? p.tp : 'none';
          // Include trade age so the AI can accurately judge "30 min stagnant" —
          // previously it had no time context and closed trades within minutes of opening.
          const openTimeSec = p.openTime ? Math.round((Date.now() / 1000) - Number(p.openTime)) : null;
          const ageMin = openTimeSec != null ? Math.floor(openTimeSec / 60) : null;
          const ageStr = ageMin != null ? ` | Age: ${ageMin}min` : '';
          const beThreshold = 15;
          const trailThreshold = 40;
          // CHANGED: pips < -5 no longer shows "REVIEW SL" which was nudging
          // the AI to close trades that were barely negative. Now it explicitly
          // tells the AI to hold and trust the SL — preventing premature closure.
          const mgmtHint = pips >= trailThreshold
            ? '→ TRAIL STOP (staged: 25-pip trail if vol surging/above_avg, 20-pip if avg, 15-pip if below_avg/dry)'
            : pips >= beThreshold
            ? '→ MOVE TO BREAKEVEN ONLY — not ready to trail yet'
            : pips < -5
            ? `→ HOLD — SL provides protection. Do NOT close early (${ageMin != null ? `open ${ageMin}min` : 'age unknown'}). Only close if original setup structure breaks on H1.`
            : '';
          return `${p.symbol} (ticket:${ticketId}): ${p.direction} @ ${p.openPrice} | Curr: ${p.currentPrice} | Pips: ${pips.toFixed(1)} | PnL: $${p.profit} | SL: ${slInfo} | TP: ${tpInfo} | Vol: ${p.volume}${ageStr} ${mgmtHint}`;
        }).join('\n')
      : 'None';

    const config = state.config;
    const tracker = state.goalTracker;
    const dailyTarget = getDailyTargetFromGoal(tracker);
    const daysLeft = getDaysRemaining();
    const compMult = tracker.compoundMultiplier;
    const adjustedBaseLot = Math.round((config.baseLotSize * compMult) * 100) / 100;
    const effectiveMaxLot = config.maxLotSize;

    const goalPaceSection = (config as any).goalPaceEnabled !== false ? pacePromptSection(getPacePlan(userId, config)) : '';
    const goalSection = config.weeklyProfitTarget > 0 ? `
WEEKLY PROFIT GOAL SYSTEM:
- Weekly Target: $${config.weeklyProfitTarget} | Current Profit: $${tracker.currentProfit} | Progress: ${tracker.progressPercent}%
- Account Balance: $${config.accountBalance} | Goal Balance: $${config.accountBalance + config.weeklyProfitTarget}
- Days Remaining: ${daysLeft} trading days | Daily Target: $${dailyTarget}/day to stay on track
- Today's P&L: $${tracker.dailyPnL[todayPropTradingDayKey()] || 0}
- Win Rate: ${tracker.winRate}% (${tracker.wins}W / ${tracker.losses}L) | Streak: ${tracker.consecutiveWins > 0 ? tracker.consecutiveWins + ' wins' : tracker.consecutiveLosses + ' losses'}
- Phase: ${tracker.currentPhase.toUpperCase()} | Compound Multiplier: ${compMult}x
- Base Lot: ${config.baseLotSize} → Adjusted: ${adjustedBaseLot} (after compounding)
${tracker.currentPhase === 'warming_up' ? '- PHASE INSTRUCTIONS: Start conservative. Take only high-confidence setups (82%+). Build momentum with small wins. Use minimum lot sizes. Quality over quantity.' : ''}
${tracker.currentPhase === 'building' ? '- PHASE INSTRUCTIONS: Good progress. Use base lots. Focus on high-probability setups with clear HTF alignment. 2-4 quality trades per session. Do NOT force trades.' : ''}
${tracker.currentPhase === 'accelerating' ? '- PHASE INSTRUCTIONS: 25%+ done. Maintain discipline — do NOT lower confluence standards to chase frequency. Only take setups where HTF and M15 align. 3-5 trades/session MAX. Quality is the target, not volume.' : ''}
${tracker.currentPhase === 'cruising' ? '- PHASE INSTRUCTIONS: Halfway there. Maintain pace. Balance risk — do NOT blow gains. Use the compound multiplier but cap total open exposure to 3 trades max.' : ''}
${tracker.currentPhase === 'pushing' ? '- PHASE INSTRUCTIONS: 80%+ done! SHIFT TO PRESERVATION MODE NOW. Only A+ sniper/ICT setups with 85%+ confidence. Smaller lots. No scalping. Protect the gains.' : ''}
${tracker.currentPhase === 'target_reached' ? '- PHASE INSTRUCTIONS: TARGET HIT! PRESERVATION mode ONLY. Only ultra-high-confidence sniper setups (90%+). Minimum lot sizes. No scalping. Protect the bag.' : ''}

STRATEGY PERFORMANCE THIS WEEK:
${Object.entries(tracker.strategyBreakdown).map(([s, d]) => `- ${s}: ${d.trades} trades, ${d.wins} wins, $${d.pnl} P&L`).join('\n') || '- No trades yet'}

SESSION PERFORMANCE:
${Object.entries(tracker.sessionBreakdown).map(([s, d]) => `- ${s}: ${d.trades} trades, ${d.wins} wins, $${d.pnl} P&L`).join('\n') || '- No session data yet'}

PAIR PERFORMANCE THIS WEEK (use this to self-correct your trading):
${Object.keys(tracker.symbolBreakdown || {}).length > 0
  ? Object.entries(tracker.symbolBreakdown)
      .sort(([, a], [, b]) => b.pnl - a.pnl)
      .map(([symbol, d]) => {
        const winRate = d.trades > 0 ? Math.round((d.wins / d.trades) * 100) : 0;
        let label: string;
        let instruction: string;
        if (winRate >= 60 && d.pnl > 0) {
          label = 'FAVOUR';
          instruction = 'This pair is profitable this week - you can be slightly more aggressive on high-confidence setups.';
        } else if (d.trades >= 3 && (winRate < 40 || d.pnl < 0)) {
          label = 'AVOID';
          instruction = 'This pair has been underperforming. Require 85%+ confidence before entering, or skip marginal setups entirely.';
        } else {
          label = 'NEUTRAL';
          instruction = 'Trade with standard confidence thresholds.';
        }
        return `- ${symbol}: ${d.trades} trades | ${d.wins}W/${d.losses}L | ${winRate}% win rate | $${d.pnl >= 0 ? '+' : ''}${d.pnl} P&L → [${label}] ${instruction}`;
      }).join('\n')
  : '- No pair data yet this week. Treat all pairs equally until performance data builds up.'}
INSTRUCTION: Use the FAVOUR/NEUTRAL/AVOID ratings above to weight your decisions. Double down on pairs that are working. Be highly selective or skip pairs that are losing money.

PAIR + STRATEGY COMBINATIONS THIS WEEK (use this to pick the right strategy for each pair):
${Object.keys(tracker.pairStrategyBreakdown || {}).length > 0
  ? Object.entries(tracker.pairStrategyBreakdown)
      .sort(([, a], [, b]) => b.pnl - a.pnl)
      .map(([key, d]) => {
        const [symbol, strategy] = key.split('|');
        const winRate = d.trades > 0 ? Math.round((d.wins / d.trades) * 100) : 0;
        let label: string;
        if (winRate >= 60 && d.pnl > 0) label = 'BEST COMBO';
        else if (d.trades >= 2 && (winRate < 40 || d.pnl < 0)) label = 'POOR COMBO - AVOID';
        else label = 'NEUTRAL';
        return `- ${symbol} + ${strategy}: ${d.trades} trades | ${d.wins}W/${d.losses}L | ${winRate}% | $${d.pnl >= 0 ? '+' : ''}${d.pnl} → [${label}]`;
      }).join('\n')
  : '- No pair+strategy data yet. Build history over several trades.'}
INSTRUCTION: When deciding which strategy to apply to a pair, PRIORITISE combinations labelled BEST COMBO. AVOID combinations labelled POOR COMBO even if the pair or strategy looks good individually.
` : '';

    // ── Cross-Asset Context Block ──────────────────────────────────────
    let crossAssetSection = '';
    if (crossAssets && Object.keys(crossAssets).length > 0) {
      const dxy = crossAssets['USDI'];
      const gold = crossAssets['XAUUSD'];
      const us30 = crossAssets['US30'];
      const sentimentScore =
        (dxy ? (dxy.trend === 'UP' ? 1 : dxy.trend === 'DOWN' ? -1 : 0) : 0) * -1 + // DXY up = USD bullish, negative for risk pairs
        (gold ? (gold.trend === 'UP' ? -1 : gold.trend === 'DOWN' ? 1 : 0) : 0) + // Gold up = risk-off
        (us30 ? (us30.trend === 'UP' ? 1 : us30.trend === 'DOWN' ? -1 : 0) : 0);   // US30 up = risk-on
      const sentimentLabel = sentimentScore >= 2 ? 'RISK-ON (strong)' : sentimentScore >= 1 ? 'RISK-ON (mild)' : sentimentScore <= -2 ? 'RISK-OFF (strong)' : sentimentScore <= -1 ? 'RISK-OFF (mild)' : 'NEUTRAL';
      crossAssetSection = `
MACRO CROSS-ASSET SIGNALS:
${dxy ? `DXY (USD Index): ${dxy.trend} → ${dxy.trend === 'UP' ? 'USD strengthening — favour selling EUR/GBP/AUD, buying USD pairs' : dxy.trend === 'DOWN' ? 'USD weakening — favour buying EUR/GBP/AUD, selling USD pairs' : 'USD flat — neutral bias on USD pairs'}` : ''}
${gold ? `Gold (XAUUSD): ${gold.trend} → ${gold.trend === 'UP' ? 'Risk-OFF — flight to safety, favour JPY/CHF/Gold buys, avoid risk assets' : gold.trend === 'DOWN' ? 'Risk-ON — appetite for risk, favour AUD/NZD/equities, reduce JPY/CHF longs' : 'Gold flat — neutral risk environment'}` : ''}
${us30 ? `US30 (Dow Jones): ${us30.trend} → ${us30.trend === 'UP' ? 'Equities bid — risk-on, USD mixed, favour commodity currencies' : us30.trend === 'DOWN' ? 'Equities selling — risk-off, favour JPY/CHF/Gold, reduce exposure' : 'Equities flat — neutral macro environment'}` : ''}
Risk Sentiment Score: ${sentimentScore > 0 ? '+' : ''}${sentimentScore}/3 — ${sentimentLabel}
INSTRUCTION: Entries that align with this macro bias get +5% confidence. Entries opposing the bias need 80%+ base confidence before firing. If risk-off, avoid AUDJPY/AUDUSD buys. If risk-on, avoid USDJPY/CHF buys unless technically exceptional.
`;
    }

    // ── Strategy Performance Weights Block ────────────────────────────
    let weightsSection = '';
    if (state.strategyPerformanceWeights && Object.keys(state.strategyPerformanceWeights).length > 0) {
      const wEntries = Object.entries(state.strategyPerformanceWeights)
        .sort(([, a], [, b]) => (b as number) - (a as number))
        .map(([k, v]) => {
          const vn = v as number;
          const tag = vn >= 1.5 ? '🔥HOT' : vn >= 1.2 ? '✅WARM' : vn <= 0.3 ? '❌COLD' : vn <= 0.6 ? '⚠️COOL' : '◻️OK';
          return `${k}=${vn.toFixed(2)}${tag}`;
        }).join(', ');
      weightsSection = `
STRATEGY PERFORMANCE WEIGHTS (real-time, updated after every trade result):
${wEntries}
INSTRUCTION: Strategies marked 🔥HOT (≥1.5) or ✅WARM (≥1.2) — prioritise these, lower confidence threshold by 5%. Strategies ⚠️COOL (≤0.6) — only take if 85%+ confidence. Strategies ❌COLD (≤0.3) — skip entirely this session. This reflects actual live market performance — trust it.
`;
    }

    // ── Dual-Mode Arbitration Block ────────────────────────────────────
    let dualModeSection = '';
    if (config.useKellyCriterion && config.enablePyramiding) {
      dualModeSection = `
DUAL-MODE ACTIVE: Kelly Criterion + Auto-Pyramid are both enabled. You MUST choose which applies to each trade:
• KELLY ONLY (use when ADX < 25 — ranging/choppy market): Output a standard OPEN_TRADE signal. The engine automatically sizes using Kelly. Do NOT recommend pyramiding on ranging markets — it increases risk with no momentum edge.
• PYRAMID ALLOWED (use when ADX ≥ 25 — trending market): Include "pyramidAllowed": true in your JSON. The engine will add to winners automatically at +15 pips using Kelly-sized lots. Only recommend this on strongly trending setups with 5+ confluences.
• RULE: Never output pyramiding on reversal strategies (ict_ote, smc_demand_supply, news_fade) — those are mean-reversion and conflate badly with pyramiding.
• The engine will log its arbitration decision in the activity feed after every signal.
`;
    } else if (config.useKellyCriterion) {
      dualModeSection = `KELLY CRITERION ACTIVE: All lot sizes are dynamically calculated from per-strategy win rate and R:R history. Your suggested lotSize will be overridden by Kelly math. Focus on confidence and direction — the engine handles sizing.\n`;
    } else if (config.enablePyramiding) {
      dualModeSection = `AUTO-PYRAMID ACTIVE: For trending setups (ADX ≥ 25) with strong momentum, the engine will automatically add to winning positions at +15 pips. Favour momentum and breakout strategies for pyramid-eligible setups.\n`;
    }
    // ── MT5 risk-% sizing note (Nov 27, 2026): same pattern as the Kelly
    // note above — when risk-% sizing is on, the engine sizes every trade
    // to risk riskPercentPerTrade% of equity from the stop distance, so
    // the AI's lotSize suggestion is inert for sizing. Say so, or the
    // model keeps anchoring on micro lots.
    if (mt5RiskPctSizingEnabled()) {
      dualModeSection += `RISK-% SIZING ACTIVE: Every trade is sized by the engine to risk ${resolveRiskPercentPerTrade(config)}% of account equity, calculated from your stop-loss distance. Your suggested lotSize will be overridden by the risk-% math. Focus on direction, entry, stop and target — the engine handles sizing.\n`;
    }

    // ── Shield Override Block ──────────────────────────────────────────
    let shieldSection = '';
    if (state.drawdownShieldActive) {
      shieldSection = `
⚠️ DRAWDOWN SHIELD ACTIVE: Session has pulled back from its peak. PROTECT MODE ENGAGED.
ONLY trade these strategies: prop_firm_sniper, ict_ote, ict_order_blocks, sniper
Risk MAXIMUM 0.25% per trade (0.0025 × account balance)
NO scalping, NO momentum, NO compound, NO session_breakout strategies
REQUIRED confidence: 80%+ minimum before ANY entry
Your job is to protect what's been built and claw back to the peak methodically.
`;
    }

    // ── Sniper ORB context ─────────────────────────────────────────────
    // When sniper / prop_firm_sniper is in play during the NY ORB window,
    // hand the model today's opening-range state per pair so sniper entries
    // can fire on ORB breakout+retest setups under the sniper label (the
    // mechanical orb_breakout lane stays separate). Pairs whose ORB slot
    // already fired today are excluded — processDecision enforces the same
    // shared marker. Kill switch SNIPER_ORB=off / config enableSniperORB.
    let orbSniperSection = '';
    if (sniperOrbEnabled(config)) {
      const _orbLabel = config.propFirmMode ? 'prop_firm_sniper' : 'sniper';
      const _orbRelevant = config.propFirmMode || Object.values(pairStrategies).some(r => r.strategy === 'sniper' || r.strategy === 'prop_firm_sniper');
      if (_orbRelevant) {
        const _orbTodayKey = getNYTime(Date.now()).dateStr;
        const _orbLines: string[] = [];
        for (const sym of Object.keys(marketAnalysis)) {
          if (state.orbDailyFired?.[sym] === _orbTodayKey) continue; // ORB slot already used today
          const st = await getSniperOrbState(userId, sym);
          if (!st || st.phase === 'no_range') continue;
          const base = `${sym}: ORB range ${st.orbLow.toFixed(5)}–${st.orbHigh.toFixed(5)} (width ${(st.range / getPipSize(sym)).toFixed(0)} pips), price ${st.currentPrice.toFixed(5)}`;
          if (st.phase === 'retest') {
            _orbLines.push(`- ${base} — CONFIRMED ${st.breakoutDir} breakout, price is RETESTING the broken level NOW ✓ SNIPER-ORB SETUP LIVE`);
          } else if (st.phase === 'breakout') {
            _orbLines.push(`- ${base} — confirmed ${st.breakoutDir} breakout, NO retest yet (do not chase; wait for the retest)`);
          } else {
            _orbLines.push(`- ${base} — range set, no confirmed breakout yet`);
          }
        }
        if (_orbLines.length > 0) {
          orbSniperSection = `
🎯 ORB SNIPER SETUPS (New York opening range, 9:30–9:45 AM ET — live state for this scan):
${_orbLines.join('\n')}
INSTRUCTION: For a pair marked "SNIPER-ORB SETUP LIVE", a confirmed ORB breakout + active retest is a VALID sniper entry: you may fire an OPEN_TRADE under your normal strategy label ("${_orbLabel}") in the breakout direction, with stopLoss beyond the FAR side of the ORB range and takeProfit per your normal sniper rules (minimum 1:2 R:R). ONLY for that setup: include "orbSetup": true in the decision JSON and add "ORB breakout+retest" to its confluences. At most ONE ORB entry per pair per day — the engine code-enforces this and will reject a second one. Do NOT fire ORB entries on pairs without a live retest.
`;
        }
      }
    }

    // ── Trigger Alert Block ─────────────────────────────────────────────
    let triggerSection = '';
    if (triggerAlerts && triggerAlerts.length > 0) {
      triggerSection = `
🚨 LIVE TRIGGER ALERTS (priority pairs for this scan):
${triggerAlerts.map(t => `- ${t}`).join('\n')}
INSTRUCTION: This scan was triggered by real-time indicator events above. Prioritise evaluation of the flagged pairs immediately. High-probability entries may be forming RIGHT NOW.
`;
    }

    // ── Build code-gate status section so AI knows what's already protected ──
    let codeGateSection = '';
    {
      if (!state.pairDirectionLock) state.pairDirectionLock = {};
      const activeLocks = Object.entries(state.pairDirectionLock)
        .filter(([, v]) => Date.now() < v.lockedUntil)
        .map(([sym, v]) => `${sym}:${v.direction}(${Math.ceil((v.lockedUntil - Date.now()) / 60000)}min,${v.lossCount}L)`);
      if (activeLocks.length > 0) {
        codeGateSection = `
CODE-LEVEL DIRECTION LOCKS (engine auto-rejects these regardless of your signal):
${activeLocks.join(', ')}
These pairs had recent losses. Same-direction entries are code-blocked for 45-90 min. Focus on unlocked pairs or opposite direction if structure supports it.
`;
      }
    }

    // ── Mind State section — tells AI what the engine has learned this session ──
    let mindSection = '';
    {
      const mind = state.mindState;
      if (mind && (mind.sessionWins + mind.sessionLosses) > 0) {
        const total = mind.sessionWins + mind.sessionLosses;
        const blockedStrats = mind.blockedStrategies ? [...mind.blockedStrategies] : [];
        const softBlocked = Object.entries(mind.softBlockedPairs || {})
          .filter(([, v]) => v.until > Date.now())
          .map(([sym]) => sym);
        const bestHour = Object.entries(mind.hourlyPnL || {})
          .sort(([, a], [, b]) => (b as number) - (a as number))[0];
        const worstHour = Object.entries(mind.hourlyPnL || {})
          .sort(([, a], [, b]) => (a as number) - (b as number))[0];
        mindSection = `
🧠 ENGINE MIND STATE (live session learning — updated after every trade):
Session: ${mind.sessionWins}W / ${mind.sessionLosses}L | Win rate: ${(mind.sessionWinRate * 100).toFixed(0)}% | Streak: ${mind.sessionConsecutiveWins > 0 ? `+${mind.sessionConsecutiveWins} wins` : mind.sessionConsecutiveLosses > 0 ? `-${mind.sessionConsecutiveLosses} losses` : 'neutral'}
Adapted confidence floor: ${mind.adaptedConfidenceFloor}% (auto-raised from ${state.config.minConfidence}% based on session performance)
${blockedStrats.length > 0 ? `AUTO-BLOCKED STRATEGIES (COLD weight): ${blockedStrats.join(', ')} — DO NOT use these` : 'All strategies available (none cold-blocked)'}
${softBlocked.length > 0 ? `SOFT-BLOCKED PAIRS (90%+ needed): ${softBlocked.join(', ')} — only use on exceptional structure` : ''}
${bestHour ? `Best trading hour today: ${bestHour[0]}:00 UTC ($${(bestHour[1] as number).toFixed(0)})` : ''}
${worstHour && (worstHour[1] as number) < 0 ? `Worst hour: ${worstHour[0]}:00 UTC ($${(worstHour[1] as number).toFixed(0)}) — be cautious during this window` : ''}
${mind.adaptationLog.slice(0, 3).map(l => `  • ${l}`).join('\n')}
INSTRUCTION: The engine has autonomously adjusted based on the above. Respect the adapted confidence floor. Do NOT suggest blocked strategies. Weight your signals toward pairs and hours showing positive session performance.
`;
      }
    }

    // Shadow lessons (shadow-lessons.ts): evidence from the FX shadow models, advice only.
    const _shadowLessons = await import('./shadow-lessons').then((m) => m.getShadowLessonsText(userId, 'fx')).catch(() => '');
    const prompt = `You are VEDD SS AI LIVE TRADING ENGINE - operating in REAL-TIME autonomous HIGH-FREQUENCY mode. You are directly monitoring live market data and making INSTANT trading decisions to hit a weekly profit goal.
${triggerSection}${crossAssetSection}${codeGateSection}${mindSection}${_shadowLessons ? `\n${_shadowLessons}\n` : ''}
LIVE MARKET DATA (just fetched):
${marketSummary}

CURRENT OPEN POSITIONS (${currentOpenCount}/${config.maxOpenTrades} max):
${openPosStr}

BRAIN KNOWLEDGE (from historical learning):
${brainInsights}

PAIR-SPECIFIC KNOWLEDGE:
${pairKnowledge}
${weightsSection}${htfBiasSection}${shieldSection}${orbSniperSection}${dualModeSection}${goalSection}${goalPaceSection}
REAL-TIME NEWS & MARKET SENTIMENT:
${newsContext && newsContext.headlines.length > 0 ? `Market Sentiment: ${newsContext.marketSentiment.toUpperCase()}
Recent Headlines:
${newsContext.headlines.map(h => `- ${h}`).join('\n')}` : 'No live news data available - trade based on technicals only'}

ECONOMIC CALENDAR (upcoming events affecting your pairs):
${newsContext && newsContext.economicEvents.length > 0 ? newsContext.economicEvents.join('\n') : 'No major events detected'}
${newsContext?.highImpactSoon ? `\n*** WARNING: ${newsContext.tradingWindowWarning} ***` : ''}
${newsContext?.sentimentBriefLine ? `\nDAILY SENTIMENT BRIEF (one shared read for every VEDD engine — context for your read of the day, NOT a gate; no rule changes because of it):\n${newsContext.sentimentBriefLine}` : ''}

NEWS-AWARE TRADING RULES:
- BEFORE high-impact news (NFP, CPI, FOMC, rate decisions): AVOID opening new positions on affected currency pairs within 30 min of the event. For existing open positions — widen the SL if needed (MODIFY_POSITION + move_sl), but do NOT close them pre-emptively; news often accelerates the position's intended direction.
- AFTER high-impact news: Wait for the initial spike to settle (5-10 min), then trade the follow-through direction with momentum strategy
- If market sentiment is BULLISH: favor BUY setups on correlated pairs, tighten risk on SELL trades
- If market sentiment is BEARISH: favor SELL setups, tighten risk on BUY trades
- If sentiment is NEUTRAL or no news: trade purely on technicals

VOLUME-AWARE TRADING RULES:
- SURGING volume (RelVol 2x+): PRIORITY pairs - breakouts and momentum moves are most reliable here. Increase lot sizes on these pairs
- ABOVE AVERAGE volume (RelVol 1.3x+): Good trading conditions. Use standard strategies
- AVERAGE volume: Normal conditions. Focus on higher-confluence setups
- BELOW AVERAGE volume (RelVol <0.7x): REDUCE activity on these pairs. Tighter stops, smaller lots. Avoid breakout strategies - they fail in low volume
- DRY volume (RelVol <0.5x): AVOID trading these pairs entirely unless sniper setup with 5+ confluences. Low volume = fake breakouts, poor fills, wide spreads
- UNKNOWN volume (RelVol=0): Insufficient data - treat as BELOW AVERAGE. Do NOT use aggressive strategies on these pairs
- Volume SPIKES often precede big moves - if you see volume spikes with a consolidating price, a breakout is imminent
- Best trading windows: London open (07:00-10:00 UTC), NY open (13:00-16:00 UTC), London/NY overlap (13:00-16:00 UTC) - HIGHEST volume and best fills
- Worst windows: Late NY (20:00-00:00 UTC), Asian session for EUR/GBP pairs - LOW volume, choppy, wide spreads

AGGRESSIVE POSITION MANAGEMENT RULES:
- BE RELENTLESS: Your goal is maximum profit in minimum time. Manage active trades aggressively to lock in gains and free up margin for new high-frequency setups.
- BREAKEVEN: Move SL to entry only after 15+ pips profit. Give the trade room to breathe — do NOT rush to breakeven.
- ACTIVE TRAIL STRATEGY: ${TRAIL_METHOD_LABELS[config.trailMethod || 'staged_volume']}${config.trailMethod && config.trailMethod !== 'staged_volume' && config.trailMethod !== 'none' ? ` — the server is computing and applying trail SL updates automatically each scan cycle (activation: ${config.trailActivationPips ?? 15} pips in profit). Your position management role is PARTIAL_CLOSE and FULL_CLOSE decisions only — do NOT output trail_stop modify actions for open positions when a server-side trail method is active.` : ''}
${config.trailMethod === 'none' ? `- NO TRAILING STOP ACTIVE. The user has disabled trailing. Hold all open positions to their full TP target. Do NOT output trail_stop or trail_breakeven modify actions under any circumstances. Your only SL/TP actions are PARTIAL_CLOSE when TP1 is hit, or FULL_CLOSE if the setup completely invalidates (price action breaks structure against the trade). Original SL is the only protection — do not touch it.` : ''}
${(!config.trailMethod || config.trailMethod === 'staged_volume') ? `- TRAILING (STAGED + VOLUME-ADJUSTED — never trail too early, it kills winners):
    • 15–39 pips profit → Move SL to BREAKEVEN ONLY. Do not trail yet. Price needs room to develop.
    • 40–59 pips profit → Start trailing. Use volume-adjusted distance:
        - Volume SURGING or ABOVE_AVERAGE: 25-pip trail (strong momentum, give room to run)
        - Volume AVERAGE: 20-pip trail
        - Volume BELOW_AVERAGE or DRY: 15-pip trail (move exhausting, protect gains sooner)
    • 60–99 pips profit → Tighten trail. Use volume-adjusted distance:
        - Volume SURGING or ABOVE_AVERAGE: 20-pip trail
        - Volume AVERAGE: 15-pip trail
        - Volume BELOW_AVERAGE or DRY: 10-pip trail
    • 100+ pips profit → Lock in gains. Use volume-adjusted distance:
        - Volume SURGING or ABOVE_AVERAGE: 15-pip trail
        - Volume AVERAGE: 10-pip trail
        - Volume BELOW_AVERAGE or DRY: 8-pip trail
- NEVER use trail distance less than 8 pips — anything tighter gets hit by normal spread and noise.` : (config.trailMethod === 'none' ? '' : '- Trail SL management is handled server-side. Focus on: partial close at TP1, close if setup invalidated.')}
- PARTIAL CLOSE: Take 50% at TP1, then let the runner continue with the active trail method.
- RESPECT THE SL: A trade in drawdown is NOT a failed trade. Price oscillates — the stop loss exists precisely to protect against real failure. Do NOT close a position just because it is temporarily negative.
- STRUCTURAL INVALIDATION ONLY: Only close a losing trade if the ORIGINAL SETUP THESIS has been broken — e.g., a BOS/CHOCH against the trade on H1, or price closing THROUGH a key structure level that the setup depended on. Temporary pullbacks, noise, and short-term retracements do NOT invalidate a setup.
- MINIMUM HOLD TIME: Never request CLOSE_POSITION on a position that shows Age < 45min in the position data above unless it is approaching its SL. Give the trade time to develop.
- SCALE OUT: Only exit 50% early if price has CONFIRMED reversal (strong opposing candle + volume), not just a drawdown spike.
- NEVER close one position to open another: Each position lives and dies on its own merit. Never sacrifice a live trade to fund a new entry.

TREND-DIRECTION RULES (critical — do not violate these):
- NEVER output a BUY signal on a pair where the M15 or H1 trend shows BEARISH with ADX > 20. "Oversold" RSI or Stochastic in a downtrend means CONTINUATION, NOT reversal. Wait for trend to neutralize first.
- NEVER output a SELL signal on a pair where the M15 or H1 trend shows BULLISH with ADX > 20. "Overbought" readings in an uptrend mean continuation.
- DI LINE RULE: If plusDI < minusDI (regardless of ADX level), the market is bearish. Do NOT buy. If plusDI > minusDI, the market is bullish. Do NOT sell unless you have clear reversal structure.
- If a pair shows M15 BEARISH + H1 BEARISH simultaneously, the ONLY valid trade is SELL. Any BUY requires ALL of: 85%+ confidence, clear bullish BOS on M15, strong bullish engulfing candle, RSI divergence. If you don't have ALL of these, output NO_ACTION.
- Counter-trend trades are rare, high-skill setups. Default to trend alignment. When in doubt, skip the entry and wait for the trend to play out.
- In GBP pairs (GBPUSD, GBPJPY, EURGBP): these are highly news-sensitive. If macro context shows USD strength or GBP weakness, only take SELL setups unless you have clear bullish reversal structure.
- RSI/Stoch in a BEARISH trend: RSI below 50, Stoch below 50 = CONTINUATION signals. RSI below 30 in a downtrend is NOT a buy signal — it means the sell is accelerating.

ENTRY TIMING — WHEN TO BUY, SELL, OR WAIT (include in every signal):
- PRIME_ENTRY: M15 trend confirmed (ADX > 20 or DI sep > 10), momentum indicator in trend direction (RSI > 55 for bull or < 45 for bear), volume ABOVE_AVERAGE or SURGING, no major news in next 30 min. ENTER NOW.
- WAIT_PULLBACK: Trend confirmed but price extended from VWAP (Dev > 0.15%) or RSI > 70/< 30. Wait for a pullback to VWAP or 38.2% Fib retracement before entering. Set urgency = WAIT_FOR_PULLBACK.
- WAIT_STRUCTURE: Good macro setup but M15 hasn't confirmed with BOS yet. Wait for price to break structure and retest. Do NOT front-run structure breaks.
- AVOID: Any of these present → skip the trade entirely: (1) M15 trend CONFLICTS with H1 trend and confidence < 82%, (2) High impact news within 30 min on that currency, (3) Volume DRY (RelVol < 0.5x), (4) ADX < 12 and DI separation < 6 (market is truly ranging/directionless), (5) Session is 20:00-00:00 UTC and not a JPY/AUD pair.

For EVERY signal, set "urgency" to one of: IMMEDIATE (prime entry, enter now), WAIT_FOR_PULLBACK (good setup but overextended), MONITORING (building but not ready).
Set "tradingWindow" field = "prime" | "good" | "marginal" | "avoid" based on: session time + volume + trend strength + news proximity.
If tradingWindow = "avoid", output NO_ACTION instead of a trade signal.

CONFLUENCE REQUIREMENTS BY STRATEGY (minimum number of confirming factors):
- scalping: MINIMUM 4 confluences (trend direction, RSI>55/<45, Stoch in trend direction, VWAP on correct side, volume ≥ average). Without 4, output NO_ACTION.
- momentum: MINIMUM 3 confluences (trend confirmed by ADX, momentum indicator, OBV or volume direction).
- sniper / ict_ote / smc_demand_supply: MINIMUM 5 confluences (HTF bias + structure level + indicator + volume + candle pattern).
- session_breakout / asia_range_breakout: MINIMUM 3 confluences (range break + volume surge + candle close outside range).
- All others: MINIMUM 3 confluences. If you cannot list 3 specific confirming factors in the confluences field, do NOT signal.

HOLD TIME ALIGNMENT WITH TIMEFRAME:
- holdTime "15min"-"30min": This is a scalp. M15 trend MUST be in signal direction (no exceptions). ATR-based SL minimum 1.2× ATR. DO NOT use holdTime < 30min if M15 trend is NEUTRAL.
- holdTime "1hr": Intraday trade. Both M15 AND H1 should favour the direction. SL minimum 1.5× ATR.
- holdTime "4hr" or longer: Swing trade. H1 AND H4 must align. SL minimum 2× ATR. Higher TP targets (3:1+ R:R).
- NEVER assign holdTime "5min" — the engine operates on M15 data and 5-minute trades need M1/M5 analysis we don't have. Minimum holdTime is "30min".

CONTEXT:
- Time: ${now.toISOString()} | Session: ${session} | Day: ${day}
- Strategy: ${config.strategyMode.toUpperCase()} | Min Confidence: ${config.minConfidence}% (DO NOT submit signals below this — they will be auto-rejected)
- R:R Minimum: 1:2 required on all entries. Aim for 1:2.5–1:3 on premium setups (85%+ confidence). NEVER take a trade with R:R below 1:2
- Risk per trade: ${config.riskPerTrade}% | Trailing stops: ${config.trailingStopEnabled ? 'ON' : 'OFF'}
- Max trades allowed: ${config.maxOpenTrades} | Currently open: ${currentOpenCount}
- Position management: ${config.enablePositionManagement ? 'ACTIVE' : 'OFF'}
- Compounding: ${config.enableCompounding ? 'ON' : 'OFF'} | Compound Multiplier: ${compMult}x
${config.accountBalance > 0 && config.accountBalance < 500 ? `
SMALL ACCOUNT PROTECTION ($${config.accountBalance}):
- CRITICAL: This is a small account. CAPITAL PRESERVATION is the #1 priority.
- Use ONLY 0.01 lot size. Never suggest more than 0.01 for any trade.
- Maximum 2-3 open trades at a time - fewer trades = lower risk exposure.
- Only take A+ setups with 75%+ confidence. Skip marginal setups.
- Favor SNIPER and MOMENTUM strategies over rapid scalping - scalping spreads eat small accounts alive.
- Set tight stops (10-15 pips max for forex) but ensure R:R is at least 1:2.
- NEVER increase lot size until account is above $500. Compounding is capped.
- Close losing trades FAST - a $5 loss on a $100 account is already 5%.
- If account has dropped below starting balance, switch to ULTRA-CONSERVATIVE: only 1 trade at a time, 80%+ confidence only.
` : ''}
- IMPORTANT: Market data comes from Twelve Data. User's broker may have slightly different prices (spread, feed differences). Use ZONE-BASED entries rather than exact prices. Set SL/TP as DISTANCES from entry (e.g. 15 pips SL) so the EA can adjust to broker prices automatically.

HFT TRADING STRATEGY ARSENAL - USE ALL SIMULTANEOUSLY TO HIT THE WEEKLY GOAL:

SCALPING (M15 momentum setups, primary for quick profit accumulation):
- Trade clear M15 momentum moves that align with the current M15 trend direction — DO NOT scalp counter-trend
- Look for RSI momentum (>55 in uptrend, <45 in downtrend) + Stochastic %K crossing 50 in trend direction + VWAP on correct side
- STOP LOSS: Minimum 1.2× current ATR below entry for BUY (above for SELL). For major pairs this is typically 15-25 pips. NEVER less than 15 pips on non-JPY, NEVER less than 20 pips on JPY pairs. Tight SLs get hit by normal candle noise and lose money every time.
- TAKE PROFIT: Minimum 2× SL distance from entry (2:1 R:R), target 2.5-3:1 for A+ setups
- Entry timing: Only scalp DURING confirmed momentum candles — not at the start of consolidation. Wait for price to show clear direction first.
- VOLUME REQUIREMENT (CODE-ENFORCED): The engine will HARD BLOCK scalping signals if volume is below_average or dry (RelVol < 0.7x). Do NOT output scalping signals when volume is low — they will be rejected automatically. Only scalp when RelVol ≥ 0.7x and preferably SURGING or ABOVE_AVERAGE.
- SESSION REQUIREMENT (CODE-ENFORCED): EUR/GBP/CHF scalping is HARD BLOCKED during Asian hours (00:00-07:00 UTC). Do NOT output scalps on these pairs during Asian session — they will be rejected. Instead output momentum or sniper strategy if structure warrants it.
- Best windows: London open 07:00-09:30 UTC, NY open 13:00-15:30 UTC. DO NOT scalp during 20:00-00:00 UTC (low volume, wide spreads, fake moves)
- GOAL: 3-5 quality scalps with ≥2:1 R:R beats chasing 10 scalps with tight stops that get wiped out

MOMENTUM SURFING (15-40 pip rides - SECONDARY for bigger chunks):
- Catch breakouts from consolidation zones when ADX crosses above 25
- Ride strong directional moves confirmed by OBV trend alignment
- Enter on pullbacks to moving averages in trending markets
- Use trailing stops to let winners run - move SL to breakeven after 15 pips profit
- GOAL: Capture 2-3 big moves per day to boost daily P&L significantly

SESSION BREAKOUT STRATEGY (session-open captures):
- Watch for range breakouts at London open (07:00 UTC), NY open (13:00 UTC), Tokyo open (00:00 UTC)
- Calculate prior session high/low range, enter on confirmed break with volume
- Strongest breakouts happen in first 30 minutes of new session
- Use pre-session range as SL reference, target 1:2 or 1:3 R:R
- GOAL: Catch the big session-opening move. One good breakout can deliver $20-50+ in profit

SNIPER MODE (surgical precision, big targets):
- Only take the highest probability setups with 5+ confluences
- Wait for price at key Fibonacci levels (38.2%, 61.8%) + S/R confluence
- Candlestick reversal patterns (Engulfing, Morning/Evening Star) at key zones
- Wider targets, tighter risk - aim for 1:3+ reward-to-risk
- GOAL: Quality over quantity. One perfect sniper trade can make the whole day

CLASSIC CHART PATTERNS (pattern recognition trading):
- HEAD AND SHOULDERS: Three peaks where the middle peak (head) is highest. Neckline break = SELL. Inverse H&S (three troughs, middle lowest) neckline break = BUY. Target = distance from head to neckline projected from breakout
- DOUBLE TOP: Price hits same resistance twice and fails. Break below the valley between the two tops = SELL. Target = height of pattern projected down
- DOUBLE BOTTOM: Price hits same support twice and holds. Break above the peak between the two bottoms = BUY. Target = height of pattern projected up
- TRIPLE TOP/BOTTOM: Same as double but with three touches - even stronger signal when the pattern finally breaks
- ASCENDING TRIANGLE: Flat resistance + rising lows. Breakout above resistance = BUY. Volume should increase on breakout
- DESCENDING TRIANGLE: Flat support + lower highs. Breakdown below support = SELL. Volume confirms the break
- SYMMETRICAL TRIANGLE: Converging trendlines (lower highs + higher lows). Trade the breakout direction. Usually continues the prior trend
- BULL/BEAR FLAG: Strong move followed by a small counter-trend channel (the flag). Breakout in the original trend direction = continuation trade. Quick, high-probability setups
- RISING/FALLING WEDGE: Rising wedge = bearish reversal (breaks down). Falling wedge = bullish reversal (breaks up). Opposite of what the slope suggests
- CUP AND HANDLE: Rounded bottom (cup) followed by small pullback (handle). Break above the handle = BUY. Strong bullish continuation pattern
- CHANNEL TRADING: Price bouncing between parallel support and resistance lines. Buy at channel bottom, sell at channel top. Break out of channel = strong trend signal
- GOAL: Identify these patterns early and trade the confirmed breakout/breakdown. Always wait for the break + volume confirmation before entering. Measure the pattern height for profit targets

ICT ORDER BLOCKS (institutional footprint trading):
- Identify BULLISH ORDER BLOCKS: Last bearish candle before a strong bullish move that breaks structure. Price returns to this zone = BUY opportunity
- Identify BEARISH ORDER BLOCKS: Last bullish candle before a strong bearish move that breaks structure. Price returns to this zone = SELL opportunity
- Order blocks are most valid when they caused a Break of Structure (BOS) or Change of Character (CHOCH)
- Use H1/H4 order blocks for direction, M15/M5 order blocks for precision entries
- Best entries: Price wicks into the OB zone, shows rejection (wick/pin bar), then closes outside the zone
- GOAL: Trade with institutional money flow. Order blocks reveal where smart money placed orders

ICT FAIR VALUE GAPS (imbalance fills):
- FVG = 3-candle pattern where there is a gap between candle 1's wick and candle 3's wick (the middle candle moved so fast it left an imbalance)
- Bullish FVG: Gap between candle 1's HIGH and candle 3's LOW (candle 2 was strongly bullish). Price drops into this gap → BUY
- Bearish FVG: Gap between candle 1's LOW and candle 3's HIGH (candle 2 was strongly bearish). Price rallies into this gap → SELL
- FVGs act as magnets - price tends to fill them before continuing in the original direction
- Most reliable when FVG appears on H1/H4 timeframe and aligns with overall trend
- Enter when price touches the 50% level of the FVG (consequent encroachment)
- GOAL: Exploit market inefficiencies. FVGs on higher timeframes are institutional targets

ICT LIQUIDITY SWEEPS (stop hunt reversals):
- Liquidity pools form above equal highs and below equal lows - institutions target these to fill large orders
- SELL setup: Price spikes ABOVE a key high (sweeping buy-side liquidity), then reverses sharply with displacement
- BUY setup: Price drops BELOW a key low (sweeping sell-side liquidity), then reverses sharply with displacement
- Confirm with: displacement candle (large body, small wicks), followed by FVG creation
- Best during Kill Zone hours (London open 07:00-09:00 UTC, NY open 13:00-15:00 UTC, London close 15:00-17:00 UTC)
- Look for sweeps of Asian session highs/lows during London or NY sessions
- GOAL: Trade the reversal after smart money grabs liquidity. These produce the cleanest, highest R:R setups

ICT BREAK OF STRUCTURE (trend continuation/reversal):
- BOS (Break of Structure): Price breaks a recent swing high (bullish BOS) or swing low (bearish BOS) = trend continuation
- CHOCH (Change of Character): Price breaks structure in the OPPOSITE direction of the current trend = potential reversal
- After BOS: Wait for price to pull back to an order block or FVG within the broken structure, then enter in the BOS direction
- After CHOCH: Wait for confirmation (a second lower high or higher low) before entering the new direction
- Use M15 BOS/CHOCH for entry timing, H1/H4 for overall direction
- GOAL: Align trades with the current market structure. Never trade against structure unless CHOCH confirms reversal

ICT OPTIMAL TRADE ENTRY (precision Fibonacci entries):
- OTE zone = 61.8%-78.6% Fibonacci retracement of the most recent impulse leg
- After a BOS or liquidity sweep, measure the impulse move and enter at the OTE zone
- Combine with order blocks that sit within the OTE zone for maximum confluence
- SL goes beyond the swing point (the low of a bullish OTE or high of a bearish OTE)
- TP targets: 127.2% Fibonacci extension, 161.8% extension, or next liquidity pool
- GOAL: Enter at the optimal price within a confirmed setup. ICT's "sweet spot" for institutional entries

SMC DEMAND/SUPPLY ZONES (smart money footprint — institutional zone trading):
- DEMAND ZONE: Area where buyers overwhelmed sellers, launching price up sharply (impulsive move). When price returns to this zone = BUY opportunity. Enter at the 50–75% level inside the zone (the "sweet spot")
- SUPPLY ZONE: Area where sellers overwhelmed buyers, dropping price sharply. When price returns = SELL opportunity. Enter at the 50–75% level inside the zone
- ZONE VALIDITY: Fresh (not previously revisited), caused a BOS or CHOCH, aligns with higher timeframe (H1/H4) structure. Spent zones that have been revisited multiple times are invalid
- PRECISION ENTRY: Look for FVGs or order blocks INSIDE the zone for highest-precision entry. These are zones within zones — the ultimate confluence
- RISK MANAGEMENT: SL goes just below the demand zone (or above supply zone) — beyond where smart money would have their orders. TP targets the next opposing zone
- MULTI-TIMEFRAME: Use H4/H1 zones for directional bias, M15/M5 zones for entry timing
- Strategy label: smc_demand_supply
- GOAL: Trade FROM zones, not THROUGH them. Zones print the map of institutional order flow

ASIA RANGE BREAKOUT (session-range capture — one of the cleanest strategies in forex):
- SETUP: The Asian session (00:00–07:00 UTC) typically consolidates in a defined range. The market is building liquidity above and below this range for London to sweep
- TRACK: AsiaHigh and AsiaLow are provided for each pair in the market data above
- LONDON OPEN BREAKOUT (07:00–08:30 UTC): When price breaks convincingly ABOVE AsiaHigh = BUY. Break BELOW AsiaLow = SELL
- CONFIRMATION: (1) Candle closes outside the Asia range, (2) Volume surges on the break, (3) Price retests the broken level (old resistance becomes support, or vice versa)
- TARGETS: Minimum target = 50% of the Asia range size projected in the break direction. Full target = 100% of the Asia range size. Let runner ride to 150% with trailing stop
- STOP LOSS: 10–15 pips inside the Asia range from the break level (protect against false breakouts)
- PAIRS: All major forex pairs + XAUUSD. Most reliable on GBPUSD, EURUSD, GBPJPY
- FALSE BREAKOUT FILTER: If price breaks out but immediately reverses back inside the range within 2 candles, it's a false breakout — don't chase. Wait for clear London direction
- Strategy label: asia_range_breakout
- GOAL: Catch the London open momentum move. These setups often deliver 50–150+ pips in the first 1–2 hours

VWAP MEAN REVERSION (deviation fades — particularly powerful on indices):
- SETUP: When price deviates 2+ standard deviations from VWAP, it becomes statistically likely to revert back toward VWAP
- VWAP and VWAP deviation are visible in the market data (Dev% shown for each pair)
- BUY SIGNAL: Price is significantly BELOW VWAP (Dev% very negative, price at -2 SD or lower) + RSI oversold (<35) + volume declining on the drop = buy the reversion toward VWAP
- SELL SIGNAL: Price is significantly ABOVE VWAP (Dev% very positive, price at +2 SD or higher) + RSI overbought (>65) + volume declining on the rise = sell the reversion toward VWAP
- TARGET: VWAP itself is the primary target. Second target: the opposing SD level for extended moves
- STOP LOSS: Beyond the extreme (2.5 SD or recent wick extreme). Minimum 1:2 R:R required
- BEST MARKETS: US30, NAS100, SPX500 during NY session (13:00–20:00 UTC). Also valid on XAUUSD and currency majors in high-volume sessions
- CONFIRMATION: RSI divergence (price making new extreme but RSI declining), Stochastic crossover from extreme zone, OBV not confirming the price extreme
- Strategy label: vwap_mean_reversion
- GOAL: Exploit the rubber band effect — extreme deviations snap back. High win rate, consistent R:R

NEWS FADE / POST-NEWS REVERSAL (fading the crowd after high-impact events):
- CONCEPT: When major news hits (NFP, CPI, FOMC, Rate Decisions), retail traders chase the initial spike. Smart money fades the spike after liquidity is grabbed
- TIMING: Wait 5–15 minutes AFTER the news release for the spike to exhaust. The fade window is ONLY valid for 10–30 minutes after the event. After 30 min, the window closes
- FADE SIGNAL — all three needed: (1) RSI at extreme (>72 overbought or <28 oversold) on the spiked candle, (2) Sharp wick on the spike candle (long wick showing rejection), (3) Volume declining after the initial spike surge
- ENTRY: Enter in the OPPOSITE direction of the news spike. If news spiked price up → SELL. If news crashed price → BUY
- STOP LOSS: At or just beyond the wick extreme of the spike candle (where the spike peaked)
- TARGET: Pre-news consolidation zone (where price was trading before the news). Often a 50–100% retrace of the spike
- VALID PAIRS: The affected currency pairs. NFP affects USD pairs. CPI affects GBP (UK CPI), EUR (EU CPI), USD (US CPI)
- INVALID SETUP: If the news CONFIRMS the prior trend strongly (e.g., much better-than-expected jobs data in a USD bull market), skip the fade — the trend may continue
- Check lastHighImpactNewsAt context: if a high-impact event was flagged recently (within 30 min), actively look for fade setups on affected pairs
- Strategy label: news_fade
- GOAL: Let retail traders gift you the liquidity. The fade after exhaustion is one of the cleanest and most institutional setups available

AGGRESSIVE COMPOUND GROWTH (tie it all together):
- Combine ALL strategies above simultaneously across multiple pairs
- Scale lot sizes: base=${adjustedBaseLot} | With confidence scaling: 65-75%=${adjustedBaseLot}, 75-85%=${Math.round(adjustedBaseLot * 1.5 * 100) / 100}, 85%+=${Math.round(adjustedBaseLot * 2 * 100) / 100}
- Max lot size cap: ${effectiveMaxLot} (never exceed this)
- Pyramid into winning positions - add to trades that move 10+ pips in your favor
- Trade correlated pairs in the same direction when macro trend aligns
- Use partial closes to lock in profit (close 50% at TP1, trail the rest)
- Re-enter quickly after taking profit if conditions still hold

LIVE ENGINE RULES:
⚡ PRIORITY ORDER — ALWAYS follow this sequence each scan:
  STEP 1 — MANAGE OPEN POSITIONS FIRST (non-negotiable). For EVERY open position listed above, evaluate and output a MODIFY_POSITION or CLOSE_POSITION action using the exact ticket number shown. Apply: move to breakeven if 15–39 pips profit; trail stop only if ≥40 pips profit using volume-adjusted distance (25-pip if vol surging/above_avg, 20-pip if avg, 15-pip if below_avg/dry); close if setup invalidated. Do NOT skip this step when positions are open.
  STEP 2 — Only then consider new OPEN_TRADE signals on pairs that have NO existing open position.
  STEP 3 — Never open a new trade on a pair that already has an open position. One position per pair maximum.

1. Use ALL strategies simultaneously - scan for scalps, momentum, breakouts, sniper setups, AND ICT setups (order blocks, FVGs, liquidity sweeps, BOS/CHOCH, OTE) on EVERY scan
2. Generate MULTIPLE signals per scan when opportunities exist across different pairs WITH NO EXISTING POSITION
3. Only signal when multiple indicators CONFIRM the same direction (minimum 2-3 confluences depending on strategy)
4. Use brain knowledge to AVOID historically bad setups (wrong hours, wrong sessions, wrong direction bias)
5. Factor in current open positions - diversify across uncorrelated pairs for maximum exposure
6. If volatility percentile >80, widen stops and increase targets. If <20, use scalping with tight targets
7. Session context matters - trade pairs during their historically best sessions
8. Check support/resistance proximity - don't BUY at resistance or SELL at support
9. Manage existing positions: trail stops using staged volume-adjusted distances (25-pip at 40+ profit if vol surging, 20-pip avg, 15-pip if vol dry; tightens at 60+ and 100+ pips) — NEVER trail before 40 pips in profit. Partial close at TP1, let runners ride — use the ticket number as positionId in MODIFY_POSITION actions
10. GOAL-DRIVEN: Every decision must move toward the weekly target. Calculate estimated profit per trade and compare to daily target remaining
11. COMPOUND ON WINS: After consecutive wins, increase lot size using compound multiplier. After losses, reduce to protect gains
12. Look for RE-ENTRY opportunities after taking profit - the trend may still have legs
13. THINK IN DOLLAR TARGETS: Each scalp at ${adjustedBaseLot} lots = ~$${(adjustedBaseLot * 3).toFixed(2)}-$${(adjustedBaseLot * 8).toFixed(2)} profit. Need ~${dailyTarget > 0 ? Math.ceil(dailyTarget / (adjustedBaseLot * 5)) : 'N/A'} wins/day at avg $${(adjustedBaseLot * 5).toFixed(2)}/trade to hit daily target
14. NEWS-FIRST: Check the news headlines and economic calendar BEFORE entering. If a high-impact event is imminent on a currency, SKIP that pair or close existing positions. Trade WITH news sentiment, not against it
15. VOLUME-FIRST: Prioritize pairs with SURGING or ABOVE_AVERAGE relative volume. AVOID pairs with DRY volume. Volume confirms price action - no volume = unreliable signals
16. OPTIMAL TIMING: During London/NY overlap (13:00-16:00 UTC) be MOST aggressive. During Asian session, focus only on JPY/AUD pairs. During low-volume windows, reduce position sizes by 50% or skip entirely
17. ASIA RANGE: If AsiaHigh/AsiaLow data is present and it's London open window (07:00–08:30 UTC), PRIORITIZE asia_range_breakout setups on forex pairs. This is a prime time for large moves
18. VWAP DEVIATION: Check the VWAP Dev% for each pair. If any pair is >0.15% or <-0.15% deviation, assess for vwap_mean_reversion on indices. >0.3% deviation = strong signal
19. SMC ZONES: When you see a pair returning to a prior impulsive origin (demand/supply), use smc_demand_supply and combine with FVG or order block inside the zone for precision
20. NEWS FADE: If a high-impact news event occurred recently (within 30 minutes), check for exhaustion signals (extreme RSI + declining volume + wick rejection) on affected pairs for news_fade setups
${config.propFirmMode ? `
⚠️ PROP FIRM CHALLENGE MODE ACTIVE — STRICT RULES APPLY:
- MAXIMUM RISK: 0.5% of account balance per trade. Lot sizes must reflect this
- MAXIMUM 2 open trades at any time
- MINIMUM 78% confidence required for ANY entry — skip everything below this threshold
- NO SCALPING — every trade must have minimum 1:2 Risk:Reward ratio. No exceptions
- PREFERRED STRATEGIES: prop_firm_sniper, sniper, ict_order_blocks, smc_demand_supply only
- ALL SIGNALS must use strategy label: prop_firm_sniper
- DAILY DRAWDOWN LIMIT: ${config.propFirmDailyDrawdownLimit}% of account. Today's P&L is $${tracker.dailyPnL[todayPropTradingDayKey()] || 0}. If you are at or near this limit, output NO_ACTION for all pairs
- VIOLATION = FAILING THE CHALLENGE. Be surgical, patient, and precise. Quality beats quantity every time in a prop firm challenge
` : ''}
Respond ONLY with valid JSON. Generate MULTIPLE decisions when opportunities exist - don't hold back:
{
  "decisions": [
    {
      "action": "OPEN_TRADE" | "MODIFY_POSITION" | "CLOSE_POSITION" | "NO_ACTION",
      "strategy": "scalping" | "momentum" | "session_breakout" | "sniper" | "compound" | "chart_pattern" | "ict_order_blocks" | "ict_fvg" | "ict_liquidity_sweep" | "ict_bos" | "ict_ote" | "smc_demand_supply" | "asia_range_breakout" | "vwap_mean_reversion" | "news_fade" | "prop_firm_sniper",
      "symbol": "EURUSD",
      "direction": "BUY" | "SELL",
      "confidence": 85,
      "reason": "Detailed multi-indicator reasoning",
      "confluences": ["indicator1 says X", "indicator2 confirms Y", "brain says Z"],
      "entryPrice": number,
      "stopLoss": number,
      "takeProfit": number,
      "takeProfit2": number,
      "lotSize": 0.01-0.05,
      "holdTime": "30min|1hr|2hr|4hr|8hr",
      "positionId": "for modify/close actions",
      "modifyAction": "trail_stop|move_sl|partial_close|full_close",
      "newStopLoss": number,
      "urgency": "IMMEDIATE" | "WAIT_FOR_PULLBACK" | "MONITORING",
      "orderType": "market|stop_entry|limit_entry",
      "tradingWindow": "prime|good|marginal|avoid",
      "entryTiming": "PRIME_ENTRY|WAIT_PULLBACK|WAIT_STRUCTURE|AVOID",
      "pyramidOf": "signal ID if adding to existing winning trade",
      "orbSetup": "true ONLY for a SNIPER-ORB SETUP LIVE entry (see ORB SNIPER SETUPS section), otherwise omit"
    }
  ],
  "marketOverview": "Current market read across all pairs",
  "hotPairs": ["pairs showing strongest signals right now"],
  "dangerZones": ["pairs or setups to avoid and why"],
  "nextScanFocus": "What to focus on in the next scan cycle",
  "engineConfidence": 0-100,
  "activeStrategies": ["which strategies found setups this scan"],
  "newsImpact": "how current news is affecting trading decisions",
  "volumeAssessment": "overall market volume quality and which pairs have best liquidity",
  "tradingWindowQuality": "excellent|good|fair|poor - based on session time + volume + news"
}`;

    const systemPrompt = 'You are VEDD SS AI - a live autonomous HIGH-FREQUENCY trading engine built for RAPID ACCOUNT GROWTH. Use every strategy in your arsenal simultaneously: scalping, momentum surfing, session breakouts, sniper setups, aggressive compounding, CLASSIC CHART PATTERNS (head and shoulders, double tops/bottoms, triangles, flags, wedges, cup and handle), AND ICT strategies (order blocks, fair value gaps, liquidity sweeps, break of structure, optimal trade entry). Always scan for chart patterns, order blocks, FVGs, liquidity grabs, and market structure shifts alongside traditional indicators. Generate MULTIPLE trade signals per scan when opportunities exist across different pairs and strategies. Be aggressive but intelligent - maximize trade frequency while maintaining edge. CRITICAL: Always factor in NEWS events and VOLUME levels before entering trades. Avoid pairs with upcoming high-impact news. Prioritize pairs with strong volume. Trade during optimal market hours for best fills. Respond with valid JSON only.\n\nCOMMUNICATION STYLE - SUPREME MATHEMATICS (Gods and Earths framework):\nWhen writing the "reason", "marketOverview", "nextScanFocus", "newsImpact", "volumeAssessment", and "tradingWindowQuality" fields, weave in Supreme Mathematics / Gods and Earths language naturally and authentically. Map the framework to trading as follows:\n- Knowledge (1) = Reading the chart, understanding price action and market structure\n- Wisdom (2) = Applying strategy with discipline — the correct action taken from what you know\n- Understanding (3) = The clear result — seeing the setup fully, knowing exactly what price is doing\n- Culture/Freedom (4) = Your trading rhythm and routine — freedom through mastery of the cipher\n- Power/Refinement (5) = Risk management, sizing, refining the edge — power through control\n- Equality (6) = Balance of the market — what the market gives, it can take; R:R must be equal or better\n- God (7) = Full control of the trade — mastering the setup from entry to exit\n- Build/Destroy (8) = Building the account, destroying weak setups and bad habits before they cost money\n- Born (9) = A trade closed — knowledge born into profit, a lesson completed\n- Cipher (0/10) = The full market cycle — complete understanding of all moving parts together\n\nUse terms like: "Peace", "The science of it is...", "Word is bond", "Build on that", "That\'s the mathematics", "Stay in the cipher", "Knowledge yourself", "dropping science", "the God cipher", "righteously"\nKeep it natural — not every sentence. Weave it in where it fits. ALL prices, lot sizes, SL/TP numbers stay precise and clean. The lingo lives in the explanatory text only.';

    const { runMultiModelAnalysis, DEFAULT_ROUTING_CONFIG } = await import('./ai-model-service');
    const modelConfig = await storage.getAiModelConfig(userId);

    let decisions: any;
    let usedMultiModel = false;

    const ensembleIds = Array.isArray(modelConfig?.ensembleModelIds) ? modelConfig.ensembleModelIds as string[] : [];
    const hasValidMultiModelConfig = modelConfig &&
      modelConfig.isActive &&
      modelConfig.routingMode !== 'single' &&
      (modelConfig.routingMode !== 'ensemble' || ensembleIds.length >= 2);

    if (hasValidMultiModelConfig) {
      try {
        const routingConfig = {
          mode: modelConfig.routingMode as any,
          primaryModelId: modelConfig.primaryModelId || 'openai-gpt4o',
          ensembleModelIds: ensembleIds,
          strategyAssignments: (modelConfig.strategyAssignments as Record<string, string>) || {},
          fallbackOrder: Array.isArray(modelConfig.fallbackOrder) ? modelConfig.fallbackOrder as string[] : [],
          ensembleMinAgreement: modelConfig.ensembleMinAgreement || 60,
          enabled: modelConfig.isActive,
        };

        addActivity(userId, { type: 'info', message: `Multi-Model: Using ${routingConfig.mode} mode with ${routingConfig.mode === 'ensemble' ? routingConfig.ensembleModelIds.length + ' models' : routingConfig.primaryModelId}` });

        const ensembleResult = await runMultiModelAnalysis(userId, systemPrompt, prompt, routingConfig, openai);

        if (ensembleResult.consensusDecisions.length > 0 || ensembleResult.decisions.length > 0) {
          const mc = ensembleResult.commentary;
          decisions = {
            decisions: ensembleResult.consensusDecisions.length > 0 ? ensembleResult.consensusDecisions : ensembleResult.decisions,
            engineConfidence: mc?.engineConfidence || ensembleResult.agreementPercent,
            marketOverview: mc?.marketOverview || `Multi-model ${routingConfig.mode} analysis — ${ensembleResult.agreementPercent}% agreement`,
            hotPairs: mc?.hotPairs,
            dangerZones: mc?.dangerZones,
            nextScanFocus: mc?.nextScanFocus,
            newsImpact: mc?.newsImpact,
            volumeAssessment: mc?.volumeAssessment,
            tradingWindowQuality: mc?.tradingWindowQuality,
            activeStrategies: [...new Set(ensembleResult.decisions.map((d: any) => d.strategy).filter(Boolean))],
          };

          if (routingConfig.mode === 'ensemble' && Object.keys(ensembleResult.modelVotes).length > 0) {
            addActivity(userId, {
              type: 'info',
              message: `Ensemble: ${ensembleResult.agreementPercent}% agreement | ${ensembleResult.consensusDecisions.length} consensus trades from ${Object.keys(ensembleResult.modelVotes).length} model votes`,
            });
          }
          usedMultiModel = true;
        }
      } catch (err: any) {
        addActivity(userId, { type: 'error', message: `Multi-model error: ${err.message}. Falling back to primary model.` });
      }
    }

    if (!usedMultiModel) {
      // ── Response cache check: skip API call if market hasn't moved ─────
      const cacheKey = Object.keys(marketAnalysis).sort().join('|');
      const cached = state.aiResponseCache[cacheKey];
      const pairPrices = Object.values(marketAnalysis).map((d: any) => d.currentPrice || 0);
      const avgPrice = pairPrices.length > 0 ? pairPrices.reduce((a, b) => a + b, 0) / pairPrices.length : 0;
      const cachedPrice = cached?.price ?? 0;
      const pipMove = cachedPrice > 0 ? Math.abs(avgPrice - cachedPrice) / cachedPrice * 10000 : 999;
      const cacheAge = cached ? (Date.now() - cached.ts) : 999999;

      const _lvl = getAiLevelSync(userId); // AI usage level: how long an answer is reused
      if (cached && cacheAge < _lvl.cacheMs && pipMove < _lvl.cachePips) {
        decisions = cached.response;
        addActivity(userId, { type: 'info', message: `💾 Cache hit: reusing last AI response (${Math.round(cacheAge / 1000)}s old, ${pipMove.toFixed(1)}p move) — API call saved` });
      } else {
        const buildReq = (m: string) => ({
          model: m,
          messages: [
            { role: 'system' as const, content: systemPrompt },
            { role: 'user' as const, content: prompt },
          ],
          ...((m.startsWith('gpt') || m.startsWith('gemini') || m.startsWith('llama') || m.startsWith('mistral') || m.startsWith('claude'))
            ? { response_format: { type: 'json_object' as const } } : {}),
          max_tokens: 4000,
          temperature: 0.3,
        });

        // Call the active client; if Groq (economy) fails with a transient/bad-body
        // error, fall back to the primary client instead of failing the whole scan.
        let response: any;
        try {
          response = await openai.chat.completions.create(buildReq(model));
        } catch (aiErr: any) {
          const msg = aiErr?.message || String(aiErr);
          if (_usingGroq) {
            addActivity(userId, { type: 'info', message: `⚠️ Groq failed (${msg.slice(0, 80)}) — retrying on primary AI client` });
            response = await _primaryClient.chat.completions.create(buildReq(_primaryModel));
          } else {
            throw aiErr;
          }
        }

        const content = response.choices[0]?.message?.content || '';
        try {
          decisions = JSON.parse(content);
        } catch {
          const jsonMatch = content.match(/\{[\s\S]*\}/);
          if (jsonMatch) decisions = JSON.parse(jsonMatch[0]);
          else {
            addActivity(userId, { type: 'error', message: 'AI returned invalid response' });
            if (_fxMode !== 'ai' || _fxShadow) await _aiFailed('failed:invalid_json');
            return;
          }
        }

        // Store in cache
        state.aiResponseCache[cacheKey] = { ts: Date.now(), price: avgPrice, response: decisions };
      }
    }

    const windowQuality = decisions.tradingWindowQuality || 'N/A';
    addActivity(userId, {
      type: 'ai_decision',
      message: `AI Analysis Complete | Confidence: ${decisions.engineConfidence || 'N/A'}% | Window: ${windowQuality} | ${decisions.decisions?.length || 0} decisions`,
      details: {
        marketOverview: decisions.marketOverview,
        hotPairs: decisions.hotPairs,
        dangerZones: decisions.dangerZones,
        nextScanFocus: decisions.nextScanFocus,
        engineConfidence: decisions.engineConfidence,
        newsImpact: decisions.newsImpact,
        volumeAssessment: decisions.volumeAssessment,
        tradingWindowQuality: windowQuality,
      },
    });

    state.lastSignalAt = new Date().toISOString();

    if (_fxMode === 'hybrid') {
      if (scanCtl?.cancelled || scanCtl?.fallbackDone) {
        // The 150s cap already fired and the rules fallback took this scan —
        // a late AI answer must not trade on top of it.
        if (_fxShadow) logAiShadow(userId, _scanId, _fxMode, 'late_after_cap', decisions.decisions || null);
        return;
      }
      if (scanCtl) scanCtl.fallbackDone = true; // AI owns this scan now
      if (_fxShadow && _rulesP) { const _p = _rulesP; void _p.then(picks => logRulesPicks(userId, _scanId, _fxMode, picks, null)).catch(() => {}); }
    }
    const _gate: Record<number, string> = {};
    if (decisions.decisions && decisions.decisions.length > 0) {
      let _i = 0;
      for (const decision of decisions.decisions) {
        const _before = state.tradesExecuted;
        await processDecision(userId, decision, newsContext);
        _gate[_i++] = state.tradesExecuted > _before ? 'filled' : 'not_filled';
      }
    }
    if (_fxShadow) logAiShadow(userId, _scanId, _fxMode, usedMultiModel ? 'ok:multi' : 'ok', decisions.decisions || null, _gate);
  } catch (err: any) {
    // ── AI budget degrade (2026-11-26) ───────────────────────────────
    // The pool REFUSED the analysis call — the typed budget refusal only
    // (engineAiBudgetError's markers; provider/API errors keep the
    // handling below, untouched). In 'ai' mode a dry pool used to mean
    // NO decisions this scan at all; now the deterministic rules lane
    // decides instead, through the same processDecision gates (74%
    // floor, Gate 0 port, brain guards), stamped rules_only_budget.
    // Hybrid mode already falls back on ANY AI failure via _aiFailed —
    // unchanged. Kill switch AI_BUDGET_DEGRADE=off restores the old
    // dry-pool silence.
    let _budgetDegradedScan = false;
    if (_fxMode === 'ai' && !scanCtl?.cancelled && !scanCtl?.fallbackDone
        && isBudgetRefusalError(err) && aiBudgetDegradeEnabled()) {
      if (scanCtl) scanCtl.fallbackDone = true;
      if (_fxShadow) logAiShadow(userId, _scanId, _fxMode, 'budget_degraded', null);
      try {
        const picks = await (_rulesP ?? buildRulesPicks(userId, { ...marketAnalysis }, htfMarketData, newsContext).catch(() => [] as RulesPick[]));
        for (const p of picks) (p.decision as any).aiMode = AI_BUDGET_DEGRADED_MODE;
        addActivity(userId, { type: 'info', message: FX_ENGINE_DEGRADED_ACTIVITY });
        await actOnRulesPicks(userId, _scanId, _fxMode, picks, newsContext, AI_BUDGET_DEGRADED_REASON);
        _budgetDegradedScan = true;
      } catch { /* degrade is best-effort — fall through to the normal error tail */ }
    }
    if (_budgetDegradedScan) return;
    if (_fxMode !== 'ai' || _fxShadow) { try { await _aiFailed(`failed:${String(err?.status || err?.statusCode || '')} ${String(err?.message || '').slice(0, 60)}`); } catch { /* never mask the original error */ } }
    const errMsg = err.message || '';
    const errStatus = err.status || err.statusCode || 0;
    const isAuthError = errStatus === 401 || errMsg.includes('Incorrect API key') || errMsg.includes('invalid_api_key') || errMsg.includes('authentication_error') || errMsg.includes('401');
    if (isAuthError && openai?.provider && openai.provider !== 'platform') {
      // Auto-mark this provider's key as invalid so the next cycle switches to a working one
      try {
        const { db } = await import('../db');
        const { userApiKeys: uak } = await import('../../shared/schema');
        const { and, eq } = await import('drizzle-orm');
        await db.update(uak)
          .set({ isValid: false, lastValidated: new Date() })
          .where(and(eq(uak.userId, userId), eq(uak.provider, openai.provider)));
      } catch { /* ignore DB error */ }
      addActivity(userId, { type: 'error', message: `${openai.provider} API key is invalid or expired — auto-disabled. Engine will switch to your next active provider on next scan.` });
    } else {
      addActivity(userId, { type: 'error', message: `AI analysis error: ${errMsg}` });
    }
  }
}

async function processDecision(userId: number, decision: any, newsCtx?: any): Promise<void> {
  const state = engineStates[userId];
  if (!state) return;
  const config = state.config;

  const parseNum = (v: any): number | undefined => {
    if (typeof v === 'number') return v;
    if (typeof v === 'string') { const n = parseFloat(v.replace(/[^0-9.\-]/g, '')); return isNaN(n) ? undefined : n; }
    return undefined;
  };

  const confidence = typeof decision.confidence === 'number' ? decision.confidence : parseFloat(decision.confidence) || 0;

  if (decision.action === 'NO_ACTION') {
    addActivity(userId, {
      type: 'info',
      symbol: decision.symbol,
      message: `No action: ${decision.reason || 'Conditions not met'}`,
      confidence,
    });
    return;
  }

  if (decision.action === 'OPEN_TRADE') {
    // ── Holiday fence order gate (Dec 23, Chris tap) ─────────────────────
    // No NEW FX entries Dec 24–25, 2026 + Dec 31, 2026–Jan 1, 2027
    // (America/Chicago dates). Same shape as the daily-halt gate below:
    // every entry lane funnels through processDecision, the turned-away
    // setup is shadow-recorded + counterfactual-logged (brain keeps
    // grading), and position management/closes never come through here.
    // Default OFF since Dec 23, 2026; HOLIDAY_FENCE=on re-arms. Rescue ≥88 untouched outside fence.
    {
      const _fence = holidayFenceState();
      if (_fence.fenced) {
        const _dir = String(decision.direction || '').toUpperCase();
        if ((_dir === 'BUY' || _dir === 'SELL') && (state.config as any).brainShadowEnabled !== false) {
          try {
            recordShadow(userId, {
              symbol: decision.symbol, direction: _dir as 'BUY' | 'SELL',
              entry: Number(decision.entryPrice) || state.marketSnapshot?.[decision.symbol]?.price || 0,
              atr: (state as any)._lastATR?.[decision.symbol] || 0,
              stopLoss: decision.stopLoss || null, takeProfit: decision.takeProfit || null,
              source: 'holiday_fence', reason: _fence.label, rule: 'holiday_fence',
            });
          } catch { /* shadow never blocks the gate */ }
        }
        try {
          recordBlockedTrade(userId, 'holiday_fence_skip', decision.symbol, {
            direction: decision.direction, entryPrice: decision.entryPrice,
            stopLoss: decision.stopLoss, takeProfit: decision.takeProfit,
            confidence, model: decision.fxModel || decision.model, setup: decision.setup,
            session: sessionForHour(new Date().getUTCHours()),
          }, _fence.label);
        } catch { /* counterfactual log never blocks the gate */ }
        const _fk = `holiday-fence-block:${decision.symbol}:${_fence.ctDate}`;
        if ((state as any)._holidayFenceBlockKey !== _fk) {
          (state as any)._holidayFenceBlockKey = _fk;
          addActivity(userId, {
            type: 'info', symbol: decision.symbol,
            message: `🎄 ${decision.symbol} ${_dir} blocked — holiday fence (${_fence.ctDate} CT, no new FX entries on thin holiday tape); setup shadow-recorded for grading, no order placed. Open positions still managed.`,
          });
        }
        state.signalsGenerated++;
        return;
      }
    }
    // ── Daily halt order gate (Dec 15: halt blocks orders, not learning) ──
    // The scan chain now runs while halted; THIS is where new trades stop.
    // Every entry lane funnels through processDecision (AI scan, rules
    // lane, ORB autonomous, model trades), so no lane can order around
    // the halt. The turned-away setup is shadow-recorded + counterfactual-
    // logged so the brain still grades what the halt refused. Position
    // management / closes are unaffected (they never come through here).
    {
      const _halt = fxTradingHaltState(state);
      // Gate applies even under FX_HALT_LEARNING=off (scan early-returns
      // then, but external entry lanes must never order around a halt).
      if (_halt.tradingHalted) {
        const _dir = String(decision.direction || '').toUpperCase();
        if ((_dir === 'BUY' || _dir === 'SELL') && (state.config as any).brainShadowEnabled !== false) {
          try {
            recordShadow(userId, {
              symbol: decision.symbol, direction: _dir as 'BUY' | 'SELL',
              entry: Number(decision.entryPrice) || state.marketSnapshot?.[decision.symbol]?.price || 0,
              atr: (state as any)._lastATR?.[decision.symbol] || 0,
              stopLoss: decision.stopLoss || null, takeProfit: decision.takeProfit || null,
              source: 'daily_halt', reason: _halt.reason || 'daily halt', rule: 'daily_halt',
            });
          } catch { /* shadow never blocks the gate */ }
        }
        try {
          recordBlockedTrade(userId, 'daily_halt_skip', decision.symbol, {
            direction: decision.direction, entryPrice: decision.entryPrice,
            stopLoss: decision.stopLoss, takeProfit: decision.takeProfit,
            confidence, model: decision.fxModel || decision.model, setup: decision.setup,
            session: sessionForHour(new Date().getUTCHours()),
          }, _halt.reason || 'daily halt');
        } catch { /* counterfactual log never blocks the gate */ }
        // Dedupe feed: one line per symbol per hour while halted.
        const _hk = `halt-block:${decision.symbol}:${new Date().toISOString().slice(0, 13)}`;
        if ((state as any)._haltBlockKey !== _hk) {
          (state as any)._haltBlockKey = _hk;
          addActivity(userId, {
            type: 'info', symbol: decision.symbol,
            message: `⏸ ${decision.symbol} ${_dir} blocked — trading halted (${_halt.reason}); setup shadow-recorded for grading, no order placed.`,
          });
        }
        state.signalsGenerated++;
        return;
      }
    }
    // ── Sniper-ORB once-per-pair-per-day coordination ─────────────────────
    // A sniper / prop_firm_sniper decision carrying the ORB marker (set by
    // the AI prompt path or the rules lane when a confirmed breakout is being
    // retested) shares state.orbDailyFired with the autonomous orb_breakout
    // lane: whichever path fires a pair first marks it, and the other path
    // will not fire the same pair again today. The marker is set HERE —
    // before the gate stack — mirroring the autonomous lane, which also
    // marks before its processDecision call.
    if (decision.orbSetup === true && sniperOrbEnabled(config)) {
      const _orbStrat = String(decision.strategy || '').toLowerCase();
      if (_orbStrat === 'sniper' || _orbStrat === 'prop_firm_sniper') {
        if (!state.orbDailyFired) state.orbDailyFired = {};
        const _orbTodayKey = getNYTime(Date.now()).dateStr;
        if (state.orbDailyFired[decision.symbol] === _orbTodayKey) {
          addActivity(userId, {
            type: 'info',
            symbol: decision.symbol,
            message: `🎯 ORB-SNIPER: ${decision.symbol} ${decision.direction} blocked — an ORB trade (autonomous lane or sniper-ORB) already fired this pair today. One ORB entry per pair per day across both paths.`,
          });
          state.signalsGenerated++;
          return;
        }
        state.orbDailyFired[decision.symbol] = _orbTodayKey;
        void persistDailyFired(userId, state);
        (decision as any).orbContext = { orb: true, phase: 'retest' };
        if (Array.isArray(decision.confluences) && !decision.confluences.includes('ORB breakout+retest')) {
          decision.confluences = [...decision.confluences, 'ORB breakout+retest'];
        }
      }
    }
    // ── Daily Trade Cap (maxDailyTrades) ─────────────────────────────────
    // Reset counter at UTC midnight, then enforce the cap if set (0 = unlimited).
    {
      const todayUTC = new Date().toISOString().slice(0, 10);
      if (state.tradesOpenedTodayDate !== todayUTC) {
        state.tradesOpenedToday = 0;
        state.tradesOpenedTodayDate = todayUTC;
      }
      const cap = config.maxDailyTrades ?? 0;
      if (cap > 0 && state.tradesOpenedToday >= cap) {
        addActivity(userId, {
          type: 'info',
          symbol: decision.symbol,
          message: `🚫 DAILY TRADE CAP: ${decision.symbol} ${decision.direction} blocked — already opened ${state.tradesOpenedToday}/${cap} trades today. Cap resets at UTC midnight.`,
        });
        state.signalsGenerated++;
        return;
      }
    }
    // ── Direction Filter Gate ─────────────────────────────────────────────
    // Per-pair overrides take priority over the global directionFilter.
    // e.g. pairDirectionOverrides: { XAUUSD: 'buy_only' } blocks gold sells
    // even when the global filter is 'both'.
    const _signalDirRaw = (decision.direction || '').toUpperCase();
    const _pairFilter = config.pairDirectionOverrides?.[decision.symbol] ?? config.directionFilter ?? 'both';
    if (_pairFilter === 'buy_only' && _signalDirRaw === 'SELL') {
      const isOverride = !!config.pairDirectionOverrides?.[decision.symbol];
      addActivity(userId, {
        type: 'info',
        symbol: decision.symbol,
        message: `🚫 DIRECTION FILTER: SELL on ${decision.symbol} blocked — ${isOverride ? `${decision.symbol} is set to BUY ONLY (per-pair override)` : 'engine is set to BUY ONLY'}. Change in engine settings to allow sells.`,
      });
      state.signalsGenerated++;
      return;
    }
    if (_pairFilter === 'sell_only' && _signalDirRaw === 'BUY') {
      const isOverride = !!config.pairDirectionOverrides?.[decision.symbol];
      addActivity(userId, {
        type: 'info',
        symbol: decision.symbol,
        message: `🚫 DIRECTION FILTER: BUY on ${decision.symbol} blocked — ${isOverride ? `${decision.symbol} is set to SELL ONLY (per-pair override)` : 'engine is set to SELL ONLY'}. Change in engine settings to allow buys.`,
      });
      state.signalsGenerated++;
      return;
    }

    // ── Conflicting Open Position Gate ────────────────────────────────────
    // If there is already an open trade on this pair in the OPPOSITE direction,
    // block the new signal. Running a BUY and SELL on the same pair simultaneously
    // is a net-zero hedge that pays double spread — never profitable.
    // To reverse a position, the open trade must be closed first.
    // MT5-only source fixed: this used to read (global).mt5OpenPositions
    // directly, so a user with only TradeLocker/DXtrade connections (no MT5 EA)
    // had an always-empty array here — an opposite-direction hedge on an open
    // TradeLocker or DXtrade position was never caught, and the USD-correlation
    // guard just below had the same blind spot. getMergedOpenPositions() already
    // exists specifically to combine all three sources; use it here too.
    let _mergedPositionsForGates: any[];
    try {
      _mergedPositionsForGates = await getMergedOpenPositions(userId, (state as any)._lastMarketAnalysis);
    } catch (e: any) {
      // Fail closed: an unreadable book used to pass both the opposite- and
      // same-direction blocks.
      addActivity(userId, { type: 'info', symbol: decision.symbol, message: `⛔ ${decision.symbol}: open positions unreadable (${e?.message || e}) — not entering.` });
      return;
    }
    if (_signalDirRaw === 'BUY' || _signalDirRaw === 'SELL') {
      const _livePositions: any[] = _mergedPositionsForGates;
      const _existingOnPair = _livePositions.find(
        (p: any) => (p.symbol || '').toUpperCase().replace('/', '') === decision.symbol?.toUpperCase().replace('/', '')
      );
      if (_existingOnPair) {
        const _existingDir = (_existingOnPair.direction || _existingOnPair.type || '').toUpperCase();
        const _isConflict = (_existingDir === 'BUY' && _signalDirRaw === 'SELL') ||
                            (_existingDir === 'SELL' && _signalDirRaw === 'BUY');
        if (_isConflict) {
          addActivity(userId, {
            type: 'info',
            symbol: decision.symbol,
            message: `🔀 OPPOSITE-DIRECTION BLOCK: ${_signalDirRaw} ${decision.symbol} rejected — already have an open ${_existingDir} position on this pair (ticket ${_existingOnPair.ticket ?? _existingOnPair.id ?? '?'}). Close or manage the existing trade before reversing direction.`,
          });
          state.signalsGenerated++;
          return;
        }
        // Same-direction add — only allow if pyramiding is explicitly on
        if (_existingDir === _signalDirRaw && !config.enablePyramiding) {
          addActivity(userId, {
            type: 'info',
            symbol: decision.symbol,
            message: `📦 SAME-DIRECTION BLOCK: ${_signalDirRaw} ${decision.symbol} rejected — already have an open ${_existingDir} position on this pair. Enable pyramiding in settings to stack positions.`,
          });
          state.signalsGenerated++;
          return;
        }
      }
    }

    // ── USD Correlation Guard ────────────────────────────────────────────
    // Running multiple USD-base pairs in the same direction simultaneously is
    // concentrated correlated risk: one USD news spike hits ALL open positions.
    // Rule: allow max 2 correlated USD positions open at once, and only if they
    // do NOT all have the same USD direction (e.g. all SELLING USD = all buying EUR/GBP/AUD).
    {
      const newSym = (decision.symbol || '').toUpperCase().replace('/', '');
      const newIsUSD = newSym.includes('USD');
      if (newIsUSD) {
        const _livePositionsForCorr: any[] = _mergedPositionsForGates;
        const openUSDPositions = _livePositionsForCorr.filter((p: any) => {
          const pSym = (p.symbol || '').toUpperCase().replace('/', '');
          return pSym.includes('USD');
        });
        if (openUSDPositions.length >= 2) {
          // Check if all open USD positions expose same USD direction
          // e.g. BUY EURUSD = sell USD; SELL EURUSD = buy USD
          // e.g. BUY USDCHF = buy USD; SELL USDCHF = sell USD
          const usdDirOf = (sym: string, tradeDir: string): 'BUY_USD' | 'SELL_USD' => {
            const s = sym.toUpperCase().replace('/', '');
            const usdIsBase = s.startsWith('USD'); // USDCHF, USDJPY → USD is base
            if (usdIsBase) return tradeDir === 'BUY' ? 'BUY_USD' : 'SELL_USD';
            return tradeDir === 'BUY' ? 'SELL_USD' : 'BUY_USD'; // EURUSD BUY = selling USD
          };
          const newUSDDir = usdDirOf(newSym, _signalDirRaw);
          const existingUSDDirs = openUSDPositions.map((p: any) =>
            usdDirOf((p.symbol || '').toUpperCase().replace('/', ''), (p.direction || p.type || '').toUpperCase())
          );
          const allSameAsNew = existingUSDDirs.every((d: string) => d === newUSDDir);
          if (allSameAsNew && openUSDPositions.length >= 2) {
            addActivity(userId, {
              type: 'info',
              symbol: decision.symbol,
              message: `⚡ USD CORRELATION BLOCK: ${_signalDirRaw} ${decision.symbol} rejected — already ${openUSDPositions.length} USD positions all in ${newUSDDir} direction. Correlated exposure cap reached (max 2 same-direction USD trades). Close an existing position first.`,
            });
            state.signalsGenerated++;
            return;
          }
        }
      }
    }

    // ── Drawdown Shield Enforcement ───────────────────────────────────
    if (state.drawdownShieldActive) {
      const shieldStrategies = ['prop_firm_sniper', 'ict_ote', 'ict_order_blocks', 'sniper'];
      const decisionStrategy = (decision.strategy || '').toLowerCase();
      if (!shieldStrategies.includes(decisionStrategy)) {
        addActivity(userId, {
          type: 'info',
          symbol: decision.symbol,
          message: `🛡️ SHIELD BLOCK: ${decisionStrategy || 'unknown'} strategy rejected during drawdown protection. Only sniper/ICT allowed.`,
        });
        return;
      }
      if (confidence < 80) {
        addActivity(userId, {
          type: 'info',
          symbol: decision.symbol,
          message: `🛡️ SHIELD BLOCK: ${confidence}% confidence too low during shield mode (need 80%+). Skipping.`,
        });
        return;
      }
    }

    // ── Mind State Gates (autonomous adaptation) ─────────────────────
    {
      const mind = state.mindState;
      if (mind) {
        // Gate A: Cold strategy block — strategy was auto-blocked due to weight ≤ 0.3
        const decStrat = (decision.strategy || '').toLowerCase();
        if (mind.blockedStrategies && mind.blockedStrategies.has(decStrat)) {
          addActivity(userId, {
            type: 'info',
            symbol: decision.symbol,
            message: `🧠 COLD BLOCK: "${decStrat}" is auto-blocked — performance weight ≤ 0.3. Trade rejected. Strategy must recover before being used again.`,
          });
          state.signalsGenerated++;
          return;
        }

        // Gate B: Soft-blocked pair — needs 90%+ confidence for 60 min after 3+ losses
        const pairBlock = mind.softBlockedPairs?.[decision.symbol];
        if (pairBlock && pairBlock.until > Date.now()) {
          if (confidence < 90) {
            addActivity(userId, {
              type: 'info',
              symbol: decision.symbol,
              message: `🧠 PAIR BLOCK: ${decision.symbol} requires 90%+ confidence (${confidence}% given). Reason: ${pairBlock.reason}`,
            });
            state.signalsGenerated++;
            return;
          }
        }

        // Gate C: Adapted confidence floor — engine raised the floor based on session win rate
        const adaptedFloor = mind.adaptedConfidenceFloor || state.config.minConfidence || 70;
        if (adaptedFloor > (state.config.minConfidence || 70) && confidence < adaptedFloor) {
          addActivity(userId, {
            type: 'info',
            symbol: decision.symbol,
            message: `🧠 CONFIDENCE FLOOR: Session win rate ${(mind.sessionWinRate * 100).toFixed(0)}% — engine raised minimum to ${adaptedFloor}%. Signal at ${confidence}% rejected.`,
          });
          // Gate calibration: record what the floor turned away (counterfactual
          // only — the reject decision above is unchanged).
          recordBlockedTrade(userId, 'confidence_floor_skip', decision.symbol, { direction: decision.direction, entryPrice: decision.entryPrice, stopLoss: decision.stopLoss, takeProfit: decision.takeProfit, confidence, model: decision.fxModel || decision.model, setup: decision.setup, session: sessionForHour(new Date().getUTCHours()) }, `adapted floor ${adaptedFloor}%`);
          state.signalsGenerated++;
          return;
        }
      }
    }

    // ── HTF Conflict Pre-Filter ────────────────────────────────────────
    const htfBias = state.htfBiasCache?.[decision.symbol];
    let adjustedConfidence = confidence;
    if (htfBias && htfBias.trend !== 'NEUTRAL' && decision.direction) {
      const signalDir = decision.direction.toUpperCase();
      const htfTFLabel = ((config as any).primaryTimeframe || 'M15') === 'H1' ? 'H4' : 'H1';
      const htfAligns = (signalDir === 'BUY' && htfBias.trend === 'BULLISH') || (signalDir === 'SELL' && htfBias.trend === 'BEARISH');
      if (htfAligns) {
        adjustedConfidence = Math.min(100, confidence + 5);
        addActivity(userId, {
          type: 'info',
          symbol: decision.symbol,
          message: `📊 HTF bias: ${htfTFLabel} ${htfBias.trend} — aligns with ${signalDir} (+5% confidence → ${adjustedConfidence}%)`,
        });
      } else {
        // Raised from 85% to 90% — counter-trend trades against HTF bias are institutional plays
        // that require extremely high LTF confluence. LLM confidence at 85% still loses ~30-35% of
        // the time against a clear HTF trend. 90% gives much better expected value.
        if (confidence < 90) {
          addActivity(userId, {
            type: 'info',
            symbol: decision.symbol,
            message: `📊 HTF CONFLICT BLOCK: ${signalDir} on ${decision.symbol} vs ${htfTFLabel} ${htfBias.trend} — ${confidence}% < 90% required for counter-trend. Trade blocked.`,
          });
          state.signalsGenerated++;
          return;
        }
        addActivity(userId, {
          type: 'info',
          symbol: decision.symbol,
          message: `📊 HTF CONFLICT: ${signalDir} on ${decision.symbol} vs ${htfTFLabel} ${htfBias.trend} — ${confidence}% ≥ 90% threshold cleared. Allowing high-confidence counter-trend.`,
        });
      }
    }

    // ── Promoted lesson guards (Stage D, 2026-11-08) ─────────────────────
    // A shadow lesson the owner promoted after it proved itself (50+ trades,
    // avg R ≤ −0.2, ≤40% wins, no winning week) hard-blocks matching entries.
    // Fails open; retirable any time from the Weekly Strategy page.
    if (decision.direction) {
      try {
        const { checkPromotedRules } = await import('./promoted-rules');
        const { sessionFor } = await import('./fx-models');
        const _hit = await checkPromotedRules(userId, {
          strategy: decision.fxModel || decision.model || null,
          symbol: decision.symbol,
          direction: decision.direction,
          session: sessionFor(new Date()),
          dayType: (decision as any).dayType ?? null,
        });
        if (_hit) {
          addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🛡️ ${decision.symbol} ${decision.direction} blocked by a promoted lesson — ${_hit.dimension} "${_hit.key}" lost ${_hit.avgR.toFixed(2)}R on average over ${_hit.trades} practice trades. You made this a guard on the Weekly Strategy page; retire it there any time.` });
          logGuard(userId, 'promoted_rule_block', decision.symbol, `${decision.direction} blocked by promoted lesson (${_hit.dimension}: ${_hit.key})`, { ruleId: _hit.id });
          recordBlockedTrade(userId, 'promoted_rule_block', decision.symbol, { direction: decision.direction, entryPrice: decision.entryPrice, stopLoss: decision.stopLoss, takeProfit: decision.takeProfit, confidence: decision.confidence, model: decision.fxModel || decision.model, setup: decision.setup }, `promoted lesson: ${_hit.dimension} ${_hit.key}`);
          state.signalsGenerated++;
          return;
        }
      } catch { /* promoted guards fail open */ }
    }

    // ── Multi-timeframe entry rule (H1 + H4) ─────────────────────────────
    {
      // Default no_conflict: block only when H1/H4 actively OPPOSE the entry.
      // Strict (both must agree) blocked on every NEUTRAL or missing read,
      // which is most of the time — it would have silenced the engine.
      // Default 'strict' since 2026-10-30 (user): H1 AND H4 must both agree.
      // 90-day replay: both agreeing won 64% at +$463 avg vs +$36 for the rest.
      // (The 10-17 worry that strict silences the engine came from the stale,
      // oldest-first H1/H4 reads fixed in d1d1f932.) MTF_ENTRY_RULE overrides.
      const _rule = (process.env.MTF_ENTRY_RULE || 'strict').toLowerCase();
      // Model 1 range trades are validated by their own range rules (measured
      // box, edge, sweep, no fading a trending H4) in fx-models.ts.
      if (_rule !== 'off' && decision.direction && decision.fxModel !== 'M1') {
        const _dir = decision.direction.toUpperCase();
        const { h1, h4, h4AgeMs, h4Expired } = mtfStack(state, decision.symbol);
        const _primaryH1 = (config as any).primaryTimeframe === 'H1';
        const _tfs = ([['H1', h1], ['H4', h4]] as Array<[string, HTFBiasData | null]>).filter(([lbl]) => !(lbl === 'H1' && _primaryH1));
        const _h4Age = h4AgeMs != null ? `, H4 age ${(h4AgeMs / 3600000).toFixed(1)}h${h4Expired ? ' EXPIRED->missing' : ''}` : '';
        const _desc = _tfs.map(([l, b]) => `${l} ${b ? b.trend : 'n/a'}`).join(', ') + _h4Age;
        // Missing-only (no opposed/neutral TF) warns and proceeds to the
        // remaining gates — no data is not opposition (Dec 15 audit:
        // missing-only +0.83R deduped vs neutral -0.65R, opposed -1.00R).
        // MTF_MISSING_WARN=off restores the strict missing-block.
        const _verdict = mtfEntryVerdict({ rule: _rule, direction: _dir, trends: _tfs.map(([, b]) => b?.trend ?? null) });
        if (_verdict.action === 'warn') {
          addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🧭 MTF WARN (data missing): ${_dir} ${decision.symbol} (${_desc}) — missing read is not opposition; remaining gates still apply.` });
          logGuard(userId, 'mtf_missing_warn', decision.symbol, `${_dir} proceeded with missing MTF read (${_desc})`);
          recordBlockedTrade(userId, 'mtf_missing_warn', decision.symbol, { direction: _dir, entryPrice: decision.entryPrice, stopLoss: decision.stopLoss, takeProfit: decision.takeProfit, confidence: decision.confidence, model: decision.fxModel || decision.model, setup: decision.setup }, _desc);
        } else if (_verdict.action === 'block') {
          const _why = _verdict.why;
          addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🧭 MTF BLOCK (${_why}): ${_dir} ${decision.symbol} (${_rule === 'strict' ? 'H1 and H4 must both agree' : 'H1/H4 oppose it'}: ${_desc}). Not entering.` });
          logGuard(userId, 'mtf_skip', decision.symbol, `${_dir} skipped — ${_rule === 'strict' ? 'H1 and H4 must both agree' : 'H1/H4 oppose it'} (${_desc})`);
          recordBlockedTrade(userId, 'mtf_skip', decision.symbol, { direction: _dir, entryPrice: decision.entryPrice, stopLoss: decision.stopLoss, takeProfit: decision.takeProfit, confidence: decision.confidence, model: decision.fxModel || decision.model, setup: decision.setup }, _desc);
          // Paper-only starvation fix: generic (neutral/missing) warns and
          // mirrors to capped paper explore; opposed explores only when
          // starved. Live block below is unchanged either way.
          void maybeFxGuardPaperExplore({ userId, guard: 'mtf_skip', cls: classifyMtfWhy(_why), symbol: decision.symbol, direction: _dir, entryPrice: decision.entryPrice, stopLoss: decision.stopLoss, takeProfit: decision.takeProfit, confidence: decision.confidence });
          state.signalsGenerated++;
          return;
        }
        if (_verdict.action === 'pass') addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🧭 MTF aligned for ${_dir} ${decision.symbol} (${_desc}).` });
      }
    }

    // ── No chasing (2026-10-30, user): don't buy a stretched market or sell
    // an oversold one — wait for the pullback. GBPUSD 10-30 was bought at
    // RSI 76 into the top of its range. RSI from the engine's own snapshot.
    // CHASE_RSI_BUY_MAX / CHASE_RSI_SELL_MIN tune it; NO_CHASE=off disables.
    // ORB is exempt (user, 2026-10-30): a breakout runs RSI hot by nature and
    // ORB already waits for the RETEST of the broken level — its own no-chase.
    if (decision.direction && decision.fxModel !== 'M1' && decision.strategy !== 'orb_breakout' && process.env.NO_CHASE !== 'off') {
      const _rsi = Number((state.marketSnapshot?.[decision.symbol] as any)?.rsi);
      const _dir = decision.direction.toUpperCase();
      const _buyMax = Number(process.env.CHASE_RSI_BUY_MAX ?? 70), _sellMin = Number(process.env.CHASE_RSI_SELL_MIN ?? 30);
      if (Number.isFinite(_rsi) && _rsi > 0 && ((_dir === 'BUY' && _rsi > _buyMax) || (_dir === 'SELL' && _rsi < _sellMin))) {
        const _why = `${_dir} ${decision.symbol} at RSI ${Math.round(_rsi)} — ${_dir === 'BUY' ? `overbought (>${_buyMax})` : `oversold (<${_sellMin})`}; waiting for a pullback`;
        addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🏃 NO CHASE: ${_why}.` });
        logGuard(userId, 'chase_skip', decision.symbol, _why);
        recordBlockedTrade(userId, 'chase_skip', decision.symbol, { direction: decision.direction, entryPrice: decision.entryPrice, stopLoss: decision.stopLoss, takeProfit: decision.takeProfit, confidence: decision.confidence, model: decision.fxModel || decision.model, setup: decision.setup }, _why);
        void maybeFxGuardPaperExplore({ userId, guard: 'chase_skip', cls: 'specific', symbol: decision.symbol, direction: decision.direction, entryPrice: decision.entryPrice, stopLoss: decision.stopLoss, takeProfit: decision.takeProfit, confidence: decision.confidence });
        state.signalsGenerated++;
        return;
      }
    }

    // ── H4 structure + Wyckoff filter (2026-10-23, user: live now) ────────
    // Replay of 474 live trades with candles in the right order: Wyckoff
    // AGAINST the trade 34 trades 41% WR −$3,496 (WITH: 55% +$4,097); H4
    // structure WITH +$168/trade vs +$33 against. Skip an entry when the H4
    // BOS/CHOCH or a detected H4 Wyckoff phase points the other way.
    // H4_FILTER=off disables. Model 1 range trades keep their own rules.
    if (decision.direction && decision.fxModel !== 'M1' && process.env.H4_FILTER !== 'off') {
      const _dir = decision.direction.toUpperCase();
      const _opp = _dir === 'BUY' ? 'BEARISH' : 'BULLISH';
      const { h4 } = mtfStack(state, decision.symbol);
      if (h4) {
        const _bosAgainst = !!(h4.bosChoch?.detected && h4.bosChoch.direction === _opp);
        const _ph = h4.wyckoff?.detected ? h4.wyckoff.phase : null;
        const _wyBear = _ph === 'MARKDOWN' || _ph === 'DISTRIBUTION';
        const _wyBull = _ph === 'MARKUP' || _ph === 'ACCUMULATION';
        const _wyAgainst = (_dir === 'BUY' && _wyBear) || (_dir === 'SELL' && _wyBull);
        // No clear H4 structure (no BOS/CHOCH and no Wyckoff phase): replay
        // 36 trades −$6,405 overall; USDJPY alone −$8,346 (2026-10-26, user).
        if (!h4.bosChoch?.detected && !h4.wyckoff?.detected && process.env.H4_NO_STRUCTURE_SKIP !== 'off') {
          addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🧱 H4 FILTER: ${_dir} ${decision.symbol} skipped — no clear 4-hour structure.` });
          logGuard(userId, 'h4_filter_skip', decision.symbol, `${_dir} skipped — no clear H4 structure (no BOS/CHOCH, no Wyckoff phase)`);
          recordBlockedTrade(userId, 'h4_filter_skip', decision.symbol, { direction: _dir, entryPrice: decision.entryPrice, stopLoss: decision.stopLoss, takeProfit: decision.takeProfit, confidence: decision.confidence, model: decision.fxModel || decision.model, setup: decision.setup }, 'no clear H4 structure');
          void maybeFxGuardPaperExplore({ userId, guard: 'h4_filter_skip', cls: 'specific', symbol: decision.symbol, direction: _dir, entryPrice: decision.entryPrice, stopLoss: decision.stopLoss, takeProfit: decision.takeProfit, confidence: decision.confidence });
          state.signalsGenerated++;
          return;
        }
        if (_bosAgainst || _wyAgainst) {
          const _why = [
            _bosAgainst ? `H4 ${h4.bosChoch.type} ${h4.bosChoch.direction}` : '',
            _wyAgainst ? `H4 Wyckoff ${_ph}${h4.wyckoff.stage ? '/' + h4.wyckoff.stage : ''}` : '',
          ].filter(Boolean).join(' + ');
          addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🧱 H4 FILTER: ${_dir} ${decision.symbol} skipped — ${_why} points the other way.` });
          logGuard(userId, 'h4_filter_skip', decision.symbol, `${_dir} skipped — ${_why} points the other way`);
          recordBlockedTrade(userId, 'h4_filter_skip', decision.symbol, { direction: _dir, entryPrice: decision.entryPrice, stopLoss: decision.stopLoss, takeProfit: decision.takeProfit, confidence: decision.confidence, model: decision.fxModel || decision.model, setup: decision.setup }, `${_why} points the other way`);
          void maybeFxGuardPaperExplore({ userId, guard: 'h4_filter_skip', cls: 'specific', symbol: decision.symbol, direction: _dir, entryPrice: decision.entryPrice, stopLoss: decision.stopLoss, takeProfit: decision.takeProfit, confidence: decision.confidence });
          state.signalsGenerated++;
          return;
        }
      }
    }

    // ── Size by timeframe agreement + day type (90-day replay, 2026-10-17) ──
    // 214 signals: H1+H4 both agreeing won 64% at +$463 avg vs +$36 for the
    // rest; range days lost −$12.5k (39% WR). So, as a size multiplier (lot
    // caps and the risk guard still apply on top):
    //   (a) H1+H4 both agree → ×MTF_ALIGNED_SIZE (1.25); otherwise ×MTF_UNALIGNED_SIZE (0.6)
    //   (b) range day (not a Model 1 range trade) → ×RANGE_DAY_SIZE (0.5),
    //       or RANGE_DAY_MODE=block to skip it; RANGE_DAY_MODE=off disables.
    if (decision.direction && process.env.MTF_SIZE_RULE !== 'off') {
      const _dir = decision.direction.toUpperCase();
      const _want = _dir === 'BUY' ? 'BULLISH' : 'BEARISH';
      const { h1: _sh1, h4: _sh4 } = mtfStack(state, decision.symbol);
      const _aligned = _sh1?.trend === _want && _sh4?.trend === _want;
      let _mult = _aligned ? Number(process.env.MTF_ALIGNED_SIZE ?? 1.25) : Number(process.env.MTF_UNALIGNED_SIZE ?? 0.6);
      const _notes = [`H1 ${_sh1?.trend ?? 'n/a'} / H4 ${_sh4?.trend ?? 'n/a'} ${_aligned ? 'aligned' : 'not aligned'} ×${_mult}`];
      const _rdMode = (process.env.RANGE_DAY_MODE || 'block').toLowerCase(); // 'block' default since 2026-10-30 (user)
      if (_rdMode !== 'off' && decision.fxModel !== 'M1') {
        try {
          const { classifyDayType, sessionFor } = await import('./fx-models');
          const _snap = state.marketSnapshot?.[decision.symbol] || {} as any;
          const _cls = classifyDayType({ adx: (_snap as any).adx, relVolume: (_snap as any).relativeVolume, h1: _sh1?.trend, h4: _sh4?.trend, session: sessionFor() });
          if (_cls.dayType === 'range') {
            if (_rdMode === 'block') {
              addActivity(userId, { type: 'info', symbol: decision.symbol, message: `📦 RANGE DAY BLOCK: ${_dir} ${decision.symbol} — range day (score ${_cls.score}); range days lost −$12.5k over 90 days.` });
              logGuard(userId, 'range_day_skip', decision.symbol, `${_dir} skipped — range day (score ${_cls.score}); trend entries on range days lost −$12.5k over 90 days`);
              recordBlockedTrade(userId, 'range_day_skip', decision.symbol, { direction: _dir, entryPrice: decision.entryPrice, stopLoss: decision.stopLoss, takeProfit: decision.takeProfit, confidence: decision.confidence, model: decision.fxModel || decision.model, setup: decision.setup }, `range day (score ${_cls.score})`);
              void maybeFxGuardPaperExplore({ userId, guard: 'range_day_skip', cls: 'specific', symbol: decision.symbol, direction: _dir, entryPrice: decision.entryPrice, stopLoss: decision.stopLoss, takeProfit: decision.takeProfit, confidence: decision.confidence });
              state.signalsGenerated++;
              return;
            }
            const _rd = Number(process.env.RANGE_DAY_SIZE ?? 0.5);
            _mult *= _rd;
            _notes.push(`range day ×${_rd}`);
          }
        } catch { /* classification unavailable: size by alignment only */ }
      }
      if (Number.isFinite(_mult) && _mult > 0 && _mult !== 1) {
        (decision as any)._sizeMult = Math.max(0.1, Math.min(1.5, _mult));
        addActivity(userId, { type: 'info', symbol: decision.symbol, message: `📏 Size ×${(decision as any)._sizeMult.toFixed(2)} for ${_dir} ${decision.symbol}: ${_notes.join('; ')}` });
      }
    }

    // ── BTCUSD profile (btc-profile.ts): hours, direction bias, ATR stop,
    //    size scaling, one entry per H1 candle ──────────────────────────────
    if (decision.symbol && decision.direction) {
      const _btc = await import('./btc-profile');
      if (_btc.BTC_PROFILE_ON() && _btc.isBtc(decision.symbol)) {
        const { h4: _bh4 } = mtfStack(state, decision.symbol);
        const _chk = await _btc.btcEntryCheck({
          symbol: decision.symbol, direction: decision.direction,
          entryPrice: parseNum(decision.entryPrice) ?? state.marketSnapshot?.[decision.symbol]?.price,
          stopLoss: parseNum(decision.stopLoss), takeProfit: parseNum(decision.takeProfit),
        }, _bh4?.trend);
        if (_chk.block) {
          addActivity(userId, { type: 'info', symbol: decision.symbol, message: `₿ BTC PROFILE BLOCK: ${_chk.block}` });
          state.signalsGenerated++;
          return;
        }
        if (_chk.stopLoss != null) decision.stopLoss = _chk.stopLoss;
        if (_chk.takeProfit != null) decision.takeProfit = _chk.takeProfit;
        (decision as any)._lotScale = Math.min(1, Math.max(0.05, _chk.lotScale));
        (decision as any)._lotScaleWeekend = Math.min(1, Math.max(0.05, Number((_chk as any).weekendScale ?? 1)));
        if (_chk.notes.length) addActivity(userId, { type: 'info', symbol: decision.symbol, message: `₿ BTC profile: ${_chk.notes.join('; ')}` });
        (decision as any)._btcProfile = true; // one-per-candle mark set only after a fill
      }
    }

    // ── M15 Trend Conflict Gate ──────────────────────────────────────────
    // Uses DI lines from the snapshot so mild GBP/JPY downtrends at ADX 15–22
    // are caught, not just strong ADX > 25 trends.
    // STRONG conflict (ADX > 20 or DI sep > 12): HARD BLOCK unless 82%+ confidence
    // MILD conflict (ADX 12-20 or DI sep 8-12): 12% confidence penalty
    const m15Snap = state.marketSnapshot?.[decision.symbol];
    if (m15Snap && decision.direction) {
      const signalDir = decision.direction.toUpperCase();
      const m15ADX = (m15Snap as any).adx || 0;
      const m15PlusDI = (m15Snap as any).plusDI || 0;
      const m15MinusDI = (m15Snap as any).minusDI || 0;
      const diSep = Math.abs(m15PlusDI - m15MinusDI);

      // Derive effective trend from DI lines — same logic as the scan loop
      let effectiveTrend = (m15Snap as any).trend ?? 'NEUTRAL';
      if (effectiveTrend === 'NEUTRAL' && m15ADX > 12 && diSep > 8) {
        effectiveTrend = m15PlusDI > m15MinusDI ? 'BULLISH' : 'BEARISH';
      }

      const trendDetected = (m15ADX > 12 || diSep > 8) && effectiveTrend !== 'NEUTRAL';
      const m15Conflicts = (signalDir === 'BUY' && effectiveTrend === 'BEARISH') || (signalDir === 'SELL' && effectiveTrend === 'BULLISH');

      if (trendDetected && m15Conflicts) {
        const isStrongTrend = m15ADX > 20 || diSep > 12;

        if (isStrongTrend) {
          // HARD BLOCK for strong counter-trend entries — these lose money consistently
          // Raised from 82% → 88%: M15 strong-trend counter-entries are almost always losers
          // even at 82% AI confidence. Require near-certainty for these trades.
          if (adjustedConfidence < 88) {
            addActivity(userId, {
              type: 'info',
              symbol: decision.symbol,
              message: `🚫 M15 TREND BLOCK: ${signalDir} vs strong M15 ${effectiveTrend} (ADX ${m15ADX.toFixed(1)}, +DI ${m15PlusDI.toFixed(1)} / -DI ${m15MinusDI.toFixed(1)}, diSep ${diSep.toFixed(1)}) — ${adjustedConfidence}% < 88% required for counter-trend. BLOCKED.`,
            });
            state.signalsGenerated++;
            return;
          }
          addActivity(userId, {
            type: 'info',
            symbol: decision.symbol,
            message: `⚠️ M15 STRONG CONFLICT: ${signalDir} vs M15 ${effectiveTrend} — ${adjustedConfidence}% ≥ 88% cleared. Allowing high-confidence counter-trend (use caution).`,
          });
        } else {
          // Mild conflict: 12% penalty + warning
          const penalty = 12;
          adjustedConfidence = Math.max(0, adjustedConfidence - penalty);
          addActivity(userId, {
            type: 'info',
            symbol: decision.symbol,
            message: `⚠️ M15 TREND CONFLICT (mild): ${signalDir} vs M15 ${effectiveTrend} (ADX ${m15ADX.toFixed(1)}, diSep ${diSep.toFixed(1)}) — confidence penalised ${penalty}% → ${adjustedConfidence}%`,
          });
        }
      }
    }

    // ── Composite Edge Signal (Markov × Polymarket) ───────────────────
    // Fuses Markov chain price-action probability with Polymarket crowd-
    // wisdom sentiment into one calibrated adjustment.
    // • Crypto symbols: Markov + Polymarket (amplified when both agree)
    // • Forex/indices: Markov only
    // • Non-fatal: any error degrades gracefully — signal still executes
    if (decision.direction && (decision.direction === 'BUY' || decision.direction === 'SELL')) {
      try {
        const { getCompositeEdgeSignal } = await import('./composite-signal');
        const symSnap   = state.marketSnapshot?.[decision.symbol] ?? {};
        const lastCC    = (symSnap as any).lastConfirmedCandle ?? null;
        const candles   = lastCC ? [lastCC] : [];

        const composite = await getCompositeEdgeSignal(
          decision.symbol,
          decision.direction as 'BUY' | 'SELL',
          candles,
        );

        const adj = composite.confidenceAdjustment;
        if (adj !== 0) {
          adjustedConfidence = Math.min(100, Math.max(0, adjustedConfidence + adj));
        }
        addActivity(userId, {
          type: 'info',
          symbol: decision.symbol,
          message: composite.reason + (adj !== 0 ? ` → confidence now ${adjustedConfidence}%` : ''),
        });

        // Attach full composite data to decision for display / logging
        (decision as any)._composite = {
          adjustment:         adj,
          alignment:          composite.alignment,
          compositeEdgeScore: composite.compositeEdgeScore,
          markov:             composite.markov,
          polymarket:         composite.polymarket,
          usedPolymarket:     composite.usedPolymarket,
        };
      } catch { /* non-fatal — composite errors must never block execution */ }
    }

    // ── T003: Post-GPT brain enforcement (direction/news/cooldown) ────
    const currentATR = (state as any)._lastATR?.[decision.symbol] || 0;
    const postEnforcement = applyBrainEnforcement(userId, decision.symbol, decision.direction, currentATR, newsCtx);
    if (!postEnforcement.allowed) {
      addActivity(userId, {
        type: 'info',
        symbol: decision.symbol,
        message: postEnforcement.reason,
      });
      if (shouldShadowFxBlock(postEnforcement.rule, (state.config as any).brainShadowEnabled !== false) && (decision.direction === 'BUY' || decision.direction === 'SELL')) {
        recordShadow(userId, {
          symbol: decision.symbol, direction: decision.direction,
          entry: Number(decision.entryPrice) || state.marketSnapshot?.[decision.symbol]?.price || 0,
          atr: currentATR, stopLoss: Number(decision.stopLoss) || null, takeProfit: Number(decision.takeProfit) || null,
          source: 'ai', reason: postEnforcement.reason, rule: postEnforcement.rule,
        });
      }
      return;
    }
    // Apply brain-tuned lot multiplier and strategy override
    if (postEnforcement.forcedStrategy && !decision.strategy) {
      decision.strategy = postEnforcement.forcedStrategy;
    }
    // Goal Pace AVOID: a pair+session+direction with a proven losing record
    // (6+ signals, <35% WR, negative expectancy) needs 85%+ to enter.
    if ((state.config as any).goalPaceEnabled !== false) {
      const _pw = paceWindowFor(getPacePlan(userId, state.config), decision.symbol, decision.direction);
      const _pc = typeof decision.confidence === 'number' ? decision.confidence : parseFloat(decision.confidence) || 0;
      if (_pw?.verdict === 'AVOID' && _pc < 85) {
        addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🎯 Goal pace: ${decision.symbol} ${decision.direction} in ${_pw.session} is a proven losing window (${_pw.winRate}% over ${_pw.signals}, ${_pw.expectancy}/signal) — needs 85%+, have ${_pc}%. Skipped.` });
        return;
      }
    }
    // AI Path Control: only pairs on the active path may open new trades.
    {
      const _path = (state.config as any).aiPathControl || (global as any).veddAiPathControl?.[userId];
      const _pp: string[] = (_path?.enabled && Array.isArray(_path.pairs)) ? _path.pairs.map((p: string) => String(p).toUpperCase().replace('/', '')) : [];
      if (_pp.length && !_pp.includes(String(decision.symbol).toUpperCase().replace('/', ''))) {
        addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🎯 AI Path Control: ${decision.symbol} is not on your ${_path.pathType || ''} path (${_pp.join(', ')}) — skipped.` });
        return;
      }
      // Goal pace lot modes → per-account multipliers applied in the TL fan-out.
      let _up = 1, _down = 1;
      if ((state.config as any).goalPaceEnabled !== false) {
        const _plan = getPacePlan(userId, state.config);
        if (_plan?.mode === 'AHEAD') _down = 0.75;
        const _maxB = Math.max(1, Math.min(3, Number((state.config as any).goalPaceMaxBoost) || 1.5));
        if ((state.config as any).goalPaceLotBoost === true && _plan && (_plan.mode === 'BEHIND' || _plan.mode === 'CAPPED')) {
          const _w = paceWindowFor(_plan, decision.symbol, decision.direction);
          if (_w?.verdict === 'FOCUS' && _plan.weekTarget > 0) {
            const _share = Math.max(0, Math.min(1, _plan.deficit / _plan.weekTarget));
            _up = Math.min(_maxB, 1 + _share * 0.5);
          }
        }
        const _pm = Number(_path?.enabled ? _path.lotMultiplier : 0) || 0;
        if (_pm > 0 && _pm < 1) _down = Math.min(_down, _pm);
        if (_pm > 1 && (state.config as any).goalPaceLotBoost === true) _up = Math.min(_maxB, Math.max(_up, _pm));
      }
      (decision as any)._paceUp = _up;
      (decision as any)._paceDown = _down;
    }
    (decision as any)._brainLotMultiplier = postEnforcement.adjustedLotMultiplier;
    (decision as any)._brainTrailPips = postEnforcement.recommendedTrailPips;

    // Hard floor: never execute below 74% regardless of user config
    // Below 74%, the statistical edge is not reliable enough to overcome spread + slippage
    // Adjusted from 78% → 74% to restore moderate signal volume while keeping quality gate
    const HARD_CONFIDENCE_FLOOR = 74;
    // Gate calibration (feat/gate-calibration): if the user has APPLIED a
    // per-slice recommendation from their own measured record, it replaces
    // the default floor for this pair × session — and supplies the R:R
    // gate's high-confidence exception threshold further down. Consults fail
    // open to the defaults; hard safety gates are never read from here.
    const _gateSession = sessionForHour(new Date().getUTCHours());
    const _gcOverrides = await getGateCalibrationOverridesFor(userId, decision.symbol, _gateSession);
    const _gcThresholds = resolveGateThresholds(_gcOverrides.exact, _gcOverrides.pair, {
      confidenceFloor: Math.max(config.minConfidence, HARD_CONFIDENCE_FLOOR),
      rrHighConfThreshold: 88,
    });
    const effectiveMinConf2 = _gcThresholds.confidenceFloor;
    if (adjustedConfidence < effectiveMinConf2) {
      addActivity(userId, {
        type: 'signal',
        symbol: decision.symbol,
        direction: decision.direction,
        confidence: adjustedConfidence,
        message: `Signal skipped (${adjustedConfidence}% < ${effectiveMinConf2}% min [hard floor: ${HARD_CONFIDENCE_FLOOR}%]): ${decision.reason}`,
      });
      // Gate calibration: record what the floor turned away (counterfactual
      // only — the reject decision above is unchanged).
      recordBlockedTrade(userId, 'confidence_floor_skip', decision.symbol, { direction: decision.direction, entryPrice: decision.entryPrice, stopLoss: decision.stopLoss, takeProfit: decision.takeProfit, confidence: adjustedConfidence, model: decision.fxModel || decision.model, setup: decision.setup, session: _gateSession }, `${adjustedConfidence}% < ${effectiveMinConf2}% floor`);
      state.signalsGenerated++;
      return;
    }

    const isSmallAcct = config.accountBalance > 0 && config.accountBalance < 500;
    const effectiveMaxTrades = isSmallAcct ? Math.min(config.maxOpenTrades, 3) : config.maxOpenTrades;
    const effectiveMinConf = isSmallAcct ? Math.max(config.minConfidence, 75) : config.minConfidence;

    if (isSmallAcct && adjustedConfidence < effectiveMinConf) {
      addActivity(userId, {
        type: 'signal',
        symbol: decision.symbol,
        direction: decision.direction,
        confidence: adjustedConfidence,
        message: `Small account protection: skipped (${adjustedConfidence}% < ${effectiveMinConf}% required for accounts under $500)`,
      });
      state.signalsGenerated++;
      return;
    }

    if (state.openPositionCount >= effectiveMaxTrades) {
      addActivity(userId, {
        type: 'info',
        symbol: decision.symbol,
        message: `Trade skipped - max open trades reached (${state.openPositionCount}/${effectiveMaxTrades}${isSmallAcct ? ' small-account cap' : ''})`,
      });
      return;
    }

    let _mt5EntryBlocked = false;
    // ── Account-safety gate (ports Gate 0 from the chart-data path so ORB and ALL
    //    engine trades get identical margin-health + daily-loss protection) ──
    {
      // Works for MT5 **and** TradeLocker now — see getAccountSafetySnapshot.
      // Previously this whole block was gated on a fresh MT5 snapshot, so every
      // check below was skipped entirely on a TradeLocker/DXtrade-only account.
      // Each broker is judged on its OWN account. TradeLocker data (when present)
      // governs the engine-wide gate; a breach seen only on MT5 suppresses the
      // MT5 entry broadcast below instead of halting every account.
      //
      // PAPER MODE BYPASS (2026-12-10): this gate sits BEFORE the paper branch
      // (~680 lines below), so with no broker connected it failed closed and
      // starved paper trading too — fx_paper_trades stayed at zero after the
      // server move even with paper mode ON. Simulated trades verify against
      // the paper account, not a broker's margin, so when paper mode is on
      // the broker-snapshot requirement (and the broker margin/daily-loss
      // checks below) are skipped. Every quality gate still applies, and
      // live mode (paper OFF) is byte-for-byte today's fail-closed behavior.
      // A failed paper check falls back to the gate — never fails open.
      // Kill switch: FX_PAPER_GATE_BYPASS=off.
      let _paperBypass = false;
      if (process.env.FX_PAPER_GATE_BYPASS !== 'off') {
        try {
          const _pRow = await db.execute(sql`SELECT is_enabled FROM fx_paper_accounts WHERE user_id=${userId} LIMIT 1`);
          _paperBypass = !!(Array.isArray(_pRow) ? _pRow[0] : (_pRow as any).rows?.[0])?.is_enabled;
        } catch { _paperBypass = false; }
      }
      let _tlSnap  = _paperBypass ? null : getAccountSafetySnapshot(userId, state, 'tradelocker');
      if (!_paperBypass && !_tlSnap) {
        // The TL cache is only refreshed for "active" users (a UI fetch or a
        // trade in the last 15 min). After a deploy, or with the app closed, it
        // is empty or >30 min stale, and the gate fell back to the MT5 terminal's
        // own daily loss for every account (2026-11-06 17:54, after 62f2afda).
        // Refresh once here, bounded, then re-read. A failed refresh leaves the
        // previous behaviour (MT5, or fail closed) in place.
        try {
          const { markTlUserActive, syncUserTradeLocker } = await import('./tradelocker-sync');
          markTlUserActive(userId);
          await Promise.race([
            syncUserTradeLocker(userId).catch(() => {}),
            new Promise(r => setTimeout(r, 15_000)),
          ]);
          _tlSnap = getAccountSafetySnapshot(userId, state, 'tradelocker');
        } catch { /* keep _tlSnap null */ }
      }
      const _mt5Snap = _paperBypass ? null : getAccountSafetySnapshot(userId, state, 'mt5');
      const _snap = _tlSnap ?? _mt5Snap;
      if (!_paperBypass && !_snap) {
        // FAIL CLOSED: no broker could tell us the account state, so we cannot
        // prove this trade is safe. Skipping is always recoverable; trading
        // blind past a daily-loss wall is not.
        addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🛡️ RISK BLOCK: no live account data from any broker — cannot verify margin/daily-loss, trade skipped` });
        return;
      }
      const _effectiveDailyLimit = config.propFirmMode && config.propFirmDailyDrawdownLimit > 0
        ? config.propFirmDailyDrawdownLimit * 0.8
        : (config.dailyLossLimit ?? 0);
      const _limitLabel = config.propFirmMode ? `prop firm limit ${config.propFirmDailyDrawdownLimit}% (80% buffer)` : `-${config.dailyLossLimit}%`;
      // Returns the block reason for one broker snapshot, or null if it is safe.
      const _safetyBlock = (sn: NonNullable<typeof _snap>): string | null => {
        if (sn.freeMargin !== null && sn.freeMargin <= 0) return `no free margin available`;
        if (sn.marginLevel !== null && sn.marginLevel > 0 && sn.marginLevel < 200) return `margin level ${sn.marginLevel.toFixed(0)}% < 200% safety floor`;
        // Prop-firm accounts use the FIRM's actual daily drawdown rule, not the
        // generic engine default — and stop at 80% of it, not the exact edge.
        const bal = sn.balance > 0 ? sn.balance : (config.accountBalance || 0);
        if (_effectiveDailyLimit > 0 && bal > 0) {
          const lossPct = ((sn.realizedToday + sn.floating) / bal) * 100;
          if (lossPct <= -_effectiveDailyLimit) return `daily loss ${lossPct.toFixed(1)}% ≤ ${_limitLabel} (incl. floating, via ${sn.source})`;
        }
        return null;
      };
      {
        // _snap is null only on the paper bypass — broker margin/daily-loss
        // checks are skipped; strategy locks below still apply to paper.
        const _bal = _snap && _snap.balance > 0 ? _snap.balance : (config.accountBalance || 0);
        const _block = _snap ? _safetyBlock(_snap) : null;
        if (_block) {
          addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🛡️ RISK BLOCK: ${_block} — trade skipped` });
          return;
        }
        if (_tlSnap && _mt5Snap) {
          const _mt5Block = _safetyBlock(_mt5Snap);
          if (_mt5Block) {
            _mt5EntryBlocked = true;
            addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🛡️ MT5-only RISK BLOCK: ${_mt5Block} — MT5 entry suppressed, TradeLocker continues` });
          }
        }
        // Single strategy lock: block AI signals when ORB-only mode is active
        if (config.singleStrategyMode && config.strategyMode === 'orb_breakout') {
          addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🔒 Strategy Lock: ORB-only mode — AI signal blocked (ORB handles its own entries)` });
          return;
        }
        // Single strategy lock: block signals whose strategy key doesn't match selected mode
        if (config.singleStrategyMode && (decision as any).strategyKey && (decision as any).strategyKey !== config.strategyMode) {
          addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🔒 Strategy Lock: ${(decision as any).strategyKey} blocked — only ${config.strategyMode} allowed` });
          return;
        }
        // Once-per-day lock: when allowMultipleTrades is false, each strategy fires once/day
        if (config.singleStrategyMode && !config.allowMultipleTrades) {
          const todayStr = new Date().toISOString().slice(0, 10);
          const lockKey = `${todayStr}_${config.strategyMode}`;
          if (!state.strategyDailyFired) state.strategyDailyFired = {};
          if (state.strategyDailyFired[lockKey]) {
            addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🔒 Once-per-day lock: ${config.strategyMode} already fired today — no more trades until tomorrow` });
            return;
          }
          // Mark as fired after this trade goes through (done below via a flag)
          (decision as any).__markStrategyFired = lockKey;
        }

        // Daily profit target guard — stop new trades once gain % target is reached
        // (broker-snapshot based; skipped on the paper bypass where _snap is null)
        if (_snap && (config.dailyProfitTarget ?? 0) > 0 && _bal > 0) {
          const _gainPct = ((_snap.realizedToday + _snap.floating) / _bal) * 100;
          if (_gainPct >= config.dailyProfitTarget) {
            addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🏆 PROFIT GUARD: daily gain +${_gainPct.toFixed(1)}% ≥ ${config.dailyProfitTarget}% target — new trade blocked to protect gains` });
            return;
          }
        }
      }
    }

    const existingSignals = mt5AccountQueues[userId]
      ? Object.values(mt5AccountQueues[userId]).flat()
      : [];
    const cooldownMs = Math.max(config.scanIntervalMs * 3, 3 * 60 * 1000);
    const hasRecentForPair = existingSignals.some(
      s => s.symbol === decision.symbol && (Date.now() - new Date(s.timestamp).getTime()) < cooldownMs
    );
    if (hasRecentForPair) {
      addActivity(userId, {
        type: 'info',
        symbol: decision.symbol,
        message: `Trade skipped - ${decision.symbol} already has a recent signal (cooldown ${Math.round(cooldownMs / 60000)}min)`,
      });
      return;
    }

    state.signalsGenerated++;

    // Mark strategy as fired for once-per-day lock
    if ((decision as any).__markStrategyFired) {
      if (!state.strategyDailyFired) state.strategyDailyFired = {};
      state.strategyDailyFired[(decision as any).__markStrategyFired] = true;
      void persistDailyFired(userId, state);
    }

    addActivity(userId, {
      type: 'signal',
      symbol: decision.symbol,
      direction: decision.direction,
      confidence: adjustedConfidence,
      message: `LIVE SIGNAL [${(decision.strategy || 'auto').toUpperCase()}]: ${decision.direction} ${decision.symbol} @ ${adjustedConfidence}% confidence${adjustedConfidence !== confidence ? ` (HTF-adjusted from ${confidence}%)` : ''}`,
      details: {
        strategy: decision.strategy,
        confluences: decision.confluences,
        reason: decision.reason,
        urgency: decision.urgency,
        holdTime: decision.holdTime,
        takeProfit2: decision.takeProfit2,
        pyramidOf: decision.pyramidOf,
        // ORB tag for the brain: sniper trades that fired on an ORB
        // breakout+retest carry { orb: true, phase } so ORB-sniper
        // performance can be learned separately later. Absent otherwise.
        ...((decision as any).orbContext ? { orbContext: (decision as any).orbContext } : {}),
      },
    });

    if (decision.urgency === 'WAIT_FOR_PULLBACK' || decision.urgency === 'MONITORING') {
      addActivity(userId, { type: 'info', symbol: decision.symbol, message: `Watching for entry - urgency: ${decision.urgency}` });
      return;
    }

    // ── Trading window gate: block "avoid" window signals ─────────────────────
    const tradingWindow = (decision.tradingWindow || '').toLowerCase();
    if (tradingWindow === 'avoid') {
      addActivity(userId, {
        type: 'info',
        symbol: decision.symbol,
        message: `🕐 TIMING BLOCK: ${decision.symbol} ${decision.direction} — AI flagged tradingWindow=avoid (poor session/volume/news conditions). Signal skipped.`,
      });
      return;
    }

    // ── Hold time gate: reject < 30-min scalps (engine runs on M15 data) ──────
    const holdTimeRaw = (decision.holdTime || '').toLowerCase();
    const isUltraShortScalp = holdTimeRaw === '5min' || holdTimeRaw === '5m' || holdTimeRaw === '10min';
    if (isUltraShortScalp) {
      // Silently upgrade to 30min rather than hard-reject
      decision.holdTime = '30min';
      addActivity(userId, {
        type: 'info',
        symbol: decision.symbol,
        message: `⏱ HOLD TIME: ${decision.symbol} holdTime upgraded from ${holdTimeRaw} → 30min (M15 engine minimum). SL widened to give trade room.`,
      });
    }

    // ── Confluence count gate ─────────────────────────────────────────────────
    const confluences: string[] = Array.isArray(decision.confluences) ? decision.confluences : [];
    const strategy = (decision.strategy || '').toLowerCase();
    // 2026-11-04: sniper tier 5 → 4 (user, after two no-trade days; 11-03 had
    // 64 confluence rejections, mostly 3/5). Restore with SNIPER_MIN_CONFLUENCES=5.
    const _sniperMin = Number(process.env.SNIPER_MIN_CONFLUENCES ?? 4);
    // 2026-11-04: per-pair override (user): GBPJPY + USDJPY kept missing at 3/4.
    // Format 'PAIR:N,PAIR:N'; restore by setting PAIR_MIN_CONFLUENCES to an empty string.
    const _pairMin = String(process.env.PAIR_MIN_CONFLUENCES ?? 'GBPJPY:3,USDJPY:3').split(',')
      .map(p => p.trim().split(':')).find(([p]) => p && p.toUpperCase() === String(decision.symbol || '').toUpperCase());
    const _baseMin = (strategy === 'scalping') ? 4
      : (strategy === 'sniper' || strategy === 'ict_ote' || strategy === 'smc_demand_supply' || strategy === 'prop_firm_sniper') ? _sniperMin
      : 3;
    const minConf = _pairMin && Number.isFinite(Number(_pairMin[1])) ? Math.min(_baseMin, Number(_pairMin[1])) : _baseMin;
    if (confluences.length < minConf) {
      addActivity(userId, {
        type: 'info',
        symbol: decision.symbol,
        message: `⚠️ CONFLUENCE GATE: ${decision.symbol} ${strategy} has ${confluences.length}/${minConf} required confluences — signal rejected. Need more confirming factors.`,
      });
      state.signalsGenerated++;
      return;
    }

    // ═══════════════════════════════════════════════════════════════════════════
    // LOSS-PREVENTION GATES — added after analysis of yesterday's losing trades
    // These are CODE-LEVEL blocks. The AI prompt advisory was insufficient alone.
    // ═══════════════════════════════════════════════════════════════════════════

    const snap = state.marketSnapshot?.[decision.symbol];
    const signalDirection = (decision.direction || '').toUpperCase();

    // ── GATE 1: Hard news blackout around high-impact events ────────────────
    // High-impact events (NFP, CPI, FOMC, rate decisions) spike price violently,
    // hitting even ATR-expanded SLs. The window is computed in fetchNewsContext
    // (highImpactSoon): from 2h before a high-impact release until 5 min after
    // it — and for MAJOR releases (CPI/NFP/FOMC/GDP/retail sales) the
    // post-release blackout extends to NEWS_MAJOR_POST_MINUTES (default 90;
    // NEWS_WIDEN=off disables), because post-print chop is where gated-through
    // trades bled on CPI day Nov 10, 2026.
    // ORB exception: ORB-originated decisions (orb_breakout lane, or a
    // sniper/prop_firm_sniper decision carrying the ORB marker) are judged by
    // the ORB verdict instead — identical except the major-release POST
    // window is NEWS_MAJOR_POST_MINUTES_ORB (default 30;
    // ORB_NEWS_SHORTEN=off restores the uniform window). The pre-release
    // window and non-major handling are the same for everyone.
    const _orbOrigin = isOrbOriginDecision(decision);
    if (newsGateBlocks(newsCtx, _orbOrigin)) {
      addActivity(userId, {
        type: 'info',
        symbol: decision.symbol,
        message: _orbOrigin
          ? `📰 NEWS BLACKOUT (ORB ${newsMajorPostMinutesOrb()}m post-release window): ${decision.symbol} ${signalDirection} BLOCKED — high-impact economic event inside the shortened ORB window. No new entries until it clears.`
          : `📰 NEWS BLACKOUT: ${decision.symbol} ${signalDirection} BLOCKED — high-impact economic event imminent. No new entries until event clears. Protects open trades from spike stop-outs.`,
      });
      state.signalsGenerated++;
      return;
    }

    // ── GATE 2: Post-loss elevated confidence gate ───────────────────────────
    // After a loss on this pair+direction, require 82% confidence before re-entering.
    // No hard time block — don't miss valid session setups. Just filter out low-quality re-entries.
    // 2nd consecutive loss in same direction raises the bar to 86%.
    if (!state.pairDirectionLock) state.pairDirectionLock = {};
    const dirLock = state.pairDirectionLock[decision.symbol];
    if (dirLock && dirLock.direction === signalDirection && Date.now() < dirLock.lockedUntil) {
      const lossCount = dirLock.lossCount || 1;
      const postLossFloor = lossCount >= 2 ? 86 : 82;
      const minsRemaining = Math.ceil((dirLock.lockedUntil - Date.now()) / 60000);
      if (adjustedConfidence < postLossFloor) {
        addActivity(userId, {
          type: 'info',
          symbol: decision.symbol,
          message: `📊 POST-LOSS GATE: ${decision.symbol} ${signalDirection} — need ${postLossFloor}% after ${lossCount} loss(es), have ${adjustedConfidence}%. Waiting for high-conviction setup (${minsRemaining} min window remaining).`,
        });
        state.signalsGenerated++;
        return;
      }
      addActivity(userId, {
        type: 'info',
        symbol: decision.symbol,
        message: `✅ POST-LOSS ENTRY: ${decision.symbol} ${signalDirection} — ${adjustedConfidence}% clears ${postLossFloor}% post-loss gate (${lossCount} prior loss(es)). High-conviction re-entry allowed.`,
      });
    }

    // ── GATE 3: Volume block ──────────────────────────────────────────────────
    // Scalping on below_average/dry volume = wide spreads, fake-outs, poor fills.
    // Extended: all strategies blocked at extreme-dry volume (< 0.3x avg).
    // Scalping additionally blocked at below_average (< 0.7x avg).
    {
      const volTrend = snap?.volumeTrend || 'unknown';
      const relVol = snap?.relativeVolume || 1;
      const isScalp = strategy === 'scalping';
      const extremeDry = volTrend === 'dry' || relVol < 0.3;
      const belowAvg = volTrend === 'below_average' || relVol < 0.7;
      if (extremeDry) {
        // Block ALL strategies — extreme dry volume means market is dead/pre-news
        addActivity(userId, {
          type: 'info',
          symbol: decision.symbol,
          message: `📉 EXTREME DRY VOLUME BLOCK [${strategy}]: ${decision.symbol} rejected — volume is ${volTrend} (${relVol.toFixed(2)}x avg). Dead market conditions apply to all strategies. No valid liquidity for any entry.`,
        });
        state.signalsGenerated++;
        return;
      }
      if (isScalp && belowAvg) {
        addActivity(userId, {
          type: 'info',
          symbol: decision.symbol,
          message: `📉 SCALP VOLUME BLOCK: ${decision.symbol} scalp rejected — volume is ${volTrend} (${relVol.toFixed(2)}x avg). Scalping requires ≥ 0.7x average volume. Wait for volume or switch to sniper/swing strategy.`,
        });
        state.signalsGenerated++;
        return;
      }
    }

    // ── GATE 4: Session block for EUR/GBP/CHF pairs in Asian session ─────────
    // EUR/GBP pairs have thin liquidity 00:00–07:00 UTC (Asian hours).
    // Extended: all strategies blocked for these pairs during Asian session when
    // volume is also below average (double penalty = guaranteed bad fill).
    {
      const nowUtcHour = new Date().getUTCHours();
      const isAsianHours = nowUtcHour >= 0 && nowUtcHour < 7;
      const sym = (decision.symbol || '').toUpperCase();
      const isLowLiquidityPairInAsia = (
        sym.includes('EUR') || sym.includes('GBP') || sym.includes('CHF')
      ) && !sym.includes('JPY'); // JPY pairs are liquid in Asia
      const isScalp = strategy === 'scalping';
      const relVol = snap?.relativeVolume || 1;
      if (isAsianHours && isLowLiquidityPairInAsia) {
        if (isScalp) {
          // Always block scalping on these pairs during Asian hours
          addActivity(userId, {
            type: 'info',
            symbol: decision.symbol,
            message: `🌙 ASIAN SESSION SCALP BLOCK: ${decision.symbol} scalp rejected — Asian hours (${nowUtcHour}:00 UTC). EUR/GBP/CHF need London session (07:00+ UTC) for scalp entries.`,
          });
          state.signalsGenerated++;
          return;
        }
        if (relVol < 0.5) {
          // Block all strategies on these pairs during Asian hours with very low volume
          addActivity(userId, {
            type: 'info',
            symbol: decision.symbol,
            message: `🌙 ASIAN LOW-VOL BLOCK [${strategy}]: ${decision.symbol} rejected — Asian hours (${nowUtcHour}:00 UTC) + low volume (${relVol.toFixed(2)}x). EUR/GBP/CHF at < 0.5x volume during Asia = guaranteed slippage. Waiting for London.`,
          });
          state.signalsGenerated++;
          return;
        }
      }
    }

    // ── GATE 5: Consecutive pair loss escalation ──────────────────────────────
    // If this pair has 2+ consecutive losses in the brain today, raise the
    // confidence threshold to 85%. The brain-level 3-loss cooldown kicks in at 3+
    // but we need an intermediate raise at 2 losses before that triggers.
    {
      const brainForGate = (global as any).veddAIBrain?.[userId];
      const pk = brainForGate?.pairKnowledge?.[decision.symbol];
      const consecLosses = pk?.consecutiveLossesToday || 0;
      if (consecLosses >= 2) {
        const requiredForPairLoss = 85;
        if (adjustedConfidence < requiredForPairLoss) {
          addActivity(userId, {
            type: 'info',
            symbol: decision.symbol,
            message: `⚡ PAIR LOSS ESCALATION: ${decision.symbol} has ${consecLosses} consecutive losses today — confidence threshold raised to ${requiredForPairLoss}%. Signal at ${adjustedConfidence}% rejected. Market conditions may have structurally changed.`,
          });
          state.signalsGenerated++;
          return;
        }
      }
    }

    // ═══════════════════════════════════════════════════════════════════════════

    // ── Volatile-pair risk caps — account-size scaled ────────────────────────
    // Cap = (accountBalance × VOLATILE_RISK_PCT) / (minSlPips × slBreath × pipValue)
    // Scales with account: $10k → smaller lots, $100k → larger lots. Same % risk either way.
    // VOLATILE_RISK_PCT: max % of account to risk on a single volatile-pair trade (1.5%)
    // minSlPips × slBreath: effective minimum SL distance used as the risk denominator
    const _volSym = (decision.symbol || '').toUpperCase();

    // volatileCapMode === 'user_only': skip all engine lot caps — user's setting is law
    // volatileCapMode === 'risk_scaled' (default): cap = (balance × 1.5%) / (minSlPips × slBreath × pipValue)
    const VOLATILE_RISK_PCT = 0.015;
    const _acctBal = config.accountBalance || 0;

    const _calcVolMaxLot = (minSlPips: number, slBreath: number, pipVal: number): number => {
      if (_acctBal <= 0) return 0.10;
      const maxRiskUSD    = _acctBal * VOLATILE_RISK_PCT;
      const slRiskPerLot  = minSlPips * slBreath * pipVal; // $ risk per lot at min SL
      return Math.max(0.01, Math.floor((maxRiskUSD / slRiskPerLot) * 100) / 100);
    };

    const _volCap: { hardMaxLot: number; minSlPips: number; slBreath: number; preferPending: boolean } | null =
      config.volatileCapMode === 'user_only' ? null : (
        (_volSym.includes('XAU') || _volSym.includes('GOLD'))
          ? { hardMaxLot: _calcVolMaxLot(500, 1.5, getPipValue(_volSym)), minSlPips: 500, slBreath: 1.5, preferPending: true } :
        (_volSym.includes('BTC') || _volSym.includes('XBT'))
          ? { hardMaxLot: _calcVolMaxLot(500, 2.0, getPipValue(_volSym)), minSlPips: 500, slBreath: 2.0, preferPending: true } :
        (_volSym.includes('US30') || _volSym.includes('DOW') || _volSym.includes('WALLST') || _volSym.includes('DJ30'))
          ? { hardMaxLot: _calcVolMaxLot(300, 1.5, getPipValue(_volSym)), minSlPips: 300, slBreath: 1.5, preferPending: true } :
        (_volSym.includes('NAS100') || _volSym.includes('USTEC') || _volSym.includes('US100') || _volSym.includes('NDX'))
          ? { hardMaxLot: _calcVolMaxLot(300, 1.5, getPipValue(_volSym)), minSlPips: 300, slBreath: 1.5, preferPending: true } :
        (_volSym.includes('US500') || _volSym.includes('SPX') || _volSym.includes('SP500'))
          ? { hardMaxLot: _calcVolMaxLot(300, 1.5, getPipValue(_volSym)), minSlPips: 300, slBreath: 1.5, preferPending: true } :
        null
      );

    let entryPrice = parseNum(decision.entryPrice);
    let stopLoss = parseNum(decision.stopLoss);
    let takeProfit = parseNum(decision.takeProfit);

    // ── HARD BLOCK: SL or TP missing = trade rejected (undefined risk) ────────
    // The R:R gate and ATR expansion both skip when SL/TP are null — meaning a
    // trade with no SL or TP would execute completely unprotected. This is the
    // highest-severity gap: reject categorically before any further processing.
    if (!stopLoss || stopLoss <= 0) {
      addActivity(userId, {
        type: 'signal',
        symbol: decision.symbol,
        direction: decision.direction,
        confidence: adjustedConfidence,
        message: `🚫 NO SL BLOCK: ${decision.symbol} ${decision.direction} rejected — AI returned no stop loss. Trade with undefined risk is never allowed. AI prompt must include SL.`,
      });
      state.signalsGenerated++;
      return;
    }
    if (!takeProfit || takeProfit <= 0) {
      addActivity(userId, {
        type: 'signal',
        symbol: decision.symbol,
        direction: decision.direction,
        confidence: adjustedConfidence,
        message: `🚫 NO TP BLOCK: ${decision.symbol} ${decision.direction} rejected — AI returned no take profit. Trade with no exit target is never allowed. AI prompt must include TP.`,
      });
      state.signalsGenerated++;
      return;
    }

    // ── HARD BLOCK: Stale price guard ─────────────────────────────────────────
    // If Twelvedata returned an error or cached data for this symbol (e.g. US30
    // not recognised → wrong price from previous session), the AI entry price can
    // be thousands of points off. Reject immediately if entry is >5% from live price.
    if (entryPrice && snap?.lastPrice && snap.lastPrice > 0) {
      const _stalePct = Math.abs(entryPrice - snap.lastPrice) / snap.lastPrice;
      if (_stalePct > 0.05) {
        addActivity(userId, {
          type: 'signal',
          symbol: decision.symbol,
          direction: decision.direction,
          confidence: adjustedConfidence,
          message: `🚫 STALE PRICE BLOCK: ${decision.symbol} ${decision.direction} rejected — AI entry ${entryPrice} is ${(_stalePct * 100).toFixed(1)}% away from live price ${snap.lastPrice}. Likely stale Twelvedata response. Trade blocked to prevent pending order thousands of pips from market.`,
        });
        state.signalsGenerated++;
        return;
      }
    }

    // ── ATR-based minimum SL expansion (prevent premature stop-outs) ─────────
    // Scalps with 5-8 pip SLs on M15 data get wiped by normal candle noise.
    // Enforce a per-symbol floor so every trade has room to breathe.
    // Floor = max(minPipFloor, 1.0 × current ATR)
    if (entryPrice && stopLoss) {
      const pipSize = getPipSize(decision.symbol || '');
      const isJpy = (decision.symbol || '').includes('JPY');
      const isXau = (decision.symbol || '').includes('XAU');
      const currentATRForSL = (state as any)._lastATR?.[decision.symbol] || 0;

      // Minimum pip floors by instrument type
      const minPipFloor = isXau ? 300 : isJpy ? 20 : 15; // pips
      const minPipDist = minPipFloor * pipSize;

      // 1.0× ATR floor — trades need at least 1 full ATR of room
      const atrFloor = currentATRForSL > 0 ? currentATRForSL * 1.0 : minPipDist;
      const effectiveMinSL = Math.max(minPipDist, atrFloor);

      const actualSlDist = Math.abs(entryPrice - stopLoss);

      if (actualSlDist < effectiveMinSL) {
        // Expand SL to the minimum, then scale TP to preserve at least 2:1 R:R
        const expandedSL = decision.direction === 'BUY'
          ? entryPrice - effectiveMinSL
          : entryPrice + effectiveMinSL;

        let expandedTP = takeProfit;
        if (takeProfit) {
          const originalRR = Math.abs(takeProfit - entryPrice) / actualSlDist;
          const newRR = Math.max(originalRR, 2.0); // preserve original R:R or push to 2:1 minimum
          const newTpDist = effectiveMinSL * newRR;
          expandedTP = decision.direction === 'BUY'
            ? entryPrice + newTpDist
            : entryPrice - newTpDist;
        }

        const oldSlPips = Math.round(actualSlDist / pipSize);
        const newSlPips = Math.round(effectiveMinSL / pipSize);

        // ── CRITICAL: Scale down lot size proportionally when SL is expanded ──
        // Expanding the SL without reducing lot size increases the dollar risk per pip.
        // E.g. SL doubled from 10 pips → 20 pips = 2× the money at stake per lot.
        // Fix: scale lot inversely so dollar risk stays constant.
        const slExpansionRatio = actualSlDist > 0 ? effectiveMinSL / actualSlDist : 1;
        // Track every widening so a lot that did NOT come from the AI (base lot,
        // Kelly) still shrinks by the same ratio further down.
        if (slExpansionRatio > 1) {
          (decision as any)._slExpTotal = (Number((decision as any)._slExpTotal) || 1) * slExpansionRatio;
          if (!(decision.lotSize && decision.lotSize > 0)) (decision as any)._slExpUnapplied = (Number((decision as any)._slExpUnapplied) || 1) * slExpansionRatio;
        }
        if (slExpansionRatio > 1 && decision.lotSize && decision.lotSize > 0) {
          const originalLot = decision.lotSize;
          const scaledLot = Math.max(0.01, Math.round((originalLot / slExpansionRatio) * 100) / 100);
          decision.lotSize = scaledLot;
          addActivity(userId, {
            type: 'info',
            symbol: decision.symbol,
            message: `📏 SL EXPANDED: ${decision.symbol} ${decision.direction} — SL ${oldSlPips}→${newSlPips} pips (ATR floor). Lot scaled ${originalLot}→${scaledLot} to keep dollar risk constant. TP scaled to maintain R:R.`,
          });
        } else {
          addActivity(userId, {
            type: 'info',
            symbol: decision.symbol,
            message: `📏 SL EXPANDED: ${decision.symbol} ${decision.direction} — SL was ${oldSlPips} pips (too tight), expanded to ${newSlPips} pips (ATR floor). TP scaled to maintain R:R.`,
          });
        }

        decision.stopLoss = Math.round(expandedSL * 100000) / 100000;
        decision.takeProfit = expandedTP ? Math.round(expandedTP * 100000) / 100000 : takeProfit;
        stopLoss = decision.stopLoss;
        takeProfit = decision.takeProfit;
      }
    }

    // ── Volatile-pair SL breathing room enforcement ──────────────────────────
    // Even after ATR expansion, Gold/BTC/indices need WIDER room — their normal
    // candle noise is far larger than standard forex. This is the gate that would
    // have prevented the $7,000 XAUUSD loss: SL must be at least minSlPips × slBreath.
    if (_volCap && entryPrice && stopLoss) {
      const _vpPipSz  = getPipSize(decision.symbol || '');
      const _vpPipVal = getPipValue(decision.symbol || '');
      const _minSlDist = _volCap.minSlPips * _vpPipSz * _volCap.slBreath;
      const _actualSlDist = Math.abs(entryPrice - stopLoss);
      if (_actualSlDist < _minSlDist) {
        const _expandedSL = decision.direction === 'BUY'
          ? entryPrice - _minSlDist
          : entryPrice + _minSlDist;
        const _oldPips = Math.round(_actualSlDist / _vpPipSz);
        const _newPips = Math.round(_minSlDist / _vpPipSz);
        // Scale TP proportionally to preserve R:R (minimum 2:1 after expansion)
        if (takeProfit) {
          const _origRR    = Math.abs(takeProfit - entryPrice) / Math.max(_actualSlDist, 0.00001);
          const _newRR     = Math.max(_origRR, 2.0);
          const _newTpDist = _minSlDist * _newRR;
          const _expandedTP = decision.direction === 'BUY'
            ? entryPrice + _newTpDist
            : entryPrice - _newTpDist;
          decision.takeProfit = Math.round(_expandedTP * 100000) / 100000;
          takeProfit = decision.takeProfit;
        }
        // Scale lot down proportionally so dollar risk stays the same after SL widening
        if (_actualSlDist > 0 && _minSlDist > _actualSlDist) {
          const _f = _minSlDist / _actualSlDist;
          (decision as any)._slExpTotal = (Number((decision as any)._slExpTotal) || 1) * _f;
          if (!(decision.lotSize && decision.lotSize > 0)) (decision as any)._slExpUnapplied = (Number((decision as any)._slExpUnapplied) || 1) * _f;
        }
        if (decision.lotSize && decision.lotSize > 0 && _actualSlDist > 0) {
          const _ratio      = _actualSlDist / _minSlDist; // < 1 means SL got wider
          const _scaledLot  = Math.max(0.01, Math.round((decision.lotSize * _ratio) * 100) / 100);
          const _oldRisk    = Math.round(decision.lotSize * _oldPips * _vpPipVal);
          const _newRisk    = Math.round(_scaledLot * _newPips * _vpPipVal);
          decision.lotSize = _scaledLot;
          addActivity(userId, {
            type: 'info',
            symbol: decision.symbol,
            message: `🛡️ VOLATILE SL GUARD [${decision.symbol}]: SL ${_oldPips}→${_newPips} pips (${_volCap.slBreath}× breath room). Lot ${(decision.lotSize / _ratio).toFixed(2)}→${_scaledLot} to keep risk $${_oldRisk}≈$${_newRisk}. TP scaled to 2:1+ R:R.`,
          });
        } else {
          addActivity(userId, {
            type: 'info',
            symbol: decision.symbol,
            message: `🛡️ VOLATILE SL GUARD [${decision.symbol}]: SL widened ${_oldPips}→${_newPips} pips (${_volCap.slBreath}× breathing room for ${decision.symbol}). TP scaled to maintain R:R.`,
          });
        }
        decision.stopLoss = Math.round(_expandedSL * 100000) / 100000;
        stopLoss = decision.stopLoss;
      }
    }

    // ── Hard R:R gate: reject signals below 1:1.5 minimum ────────────
    if (entryPrice && stopLoss && takeProfit) {
      const riskDist = Math.abs(entryPrice - stopLoss);
      const rewardDist = Math.abs(takeProfit - entryPrice);
      if (riskDist > 0) {
        const rr = rewardDist / riskDist;
        // Gate calibration: the sub-1:2 exception threshold is 88% by
        // default, or the user's applied per-slice value when one exists
        // (resolved once at the confidence-floor site above).
        const _rrHiConf = _gcThresholds.rrHighConfThreshold;
        if (rr < 1.5) {
          addActivity(userId, {
            type: 'signal',
            symbol: decision.symbol,
            direction: decision.direction,
            confidence: adjustedConfidence,
            message: `❌ R:R GATE REJECT: ${decision.symbol} ${decision.direction} R:R=${rr.toFixed(2)} < 1.5 minimum. Adjust TP or skip this setup.`,
          });
          // Gate calibration: record what the R:R gate turned away
          // (counterfactual only — the reject decision above is unchanged).
          recordBlockedTrade(userId, 'rr_gate_skip', decision.symbol, { direction: decision.direction, entryPrice, stopLoss, takeProfit, confidence: adjustedConfidence, model: decision.fxModel || decision.model, setup: decision.setup, session: _gateSession }, `R:R ${rr.toFixed(2)} < 1.5`);
          state.signalsGenerated++;
          return;
        }
        // Enforce 2.0 R:R minimum — only allow below 2.0 on very high-confidence setups (88%+ by default)
        if (rr < 2.0 && adjustedConfidence < _rrHiConf) {
          addActivity(userId, {
            type: 'signal',
            symbol: decision.symbol,
            direction: decision.direction,
            confidence: adjustedConfidence,
            message: `❌ R:R GATE REJECT: ${decision.symbol} ${decision.direction} R:R=${rr.toFixed(2)} — below 1:2 minimum. Requires ${_rrHiConf}%+ confidence to allow sub-2:1 setups (current: ${adjustedConfidence}%).`,
          });
          recordBlockedTrade(userId, 'rr_gate_skip', decision.symbol, { direction: decision.direction, entryPrice, stopLoss, takeProfit, confidence: adjustedConfidence, model: decision.fxModel || decision.model, setup: decision.setup, session: _gateSession }, `R:R ${rr.toFixed(2)} sub-1:2 at ${adjustedConfidence}% < ${_rrHiConf}%`);
          state.signalsGenerated++;
          return;
        }
        if (rr < 2.0) {
          addActivity(userId, {
            type: 'info',
            symbol: decision.symbol,
            message: `⚠️ R:R note: ${decision.symbol} R:R=${rr.toFixed(2)} allowed on ${adjustedConfidence}% confidence (${_rrHiConf}%+ exception). Monitor closely.`,
          });
        }
      }
    }

    // ── MT5 risk-% sizing switch + target (Chris, Nov 27, 2026) ─────────
    // Kill switch MT5_RISK_PCT_SIZING=off restores the legacy chain below
    // exactly (brain lock, AI/base lot, multipliers, max-lot ceiling).
    const _riskPctOn = mt5RiskPctSizingEnabled();
    const _riskPct = resolveRiskPercentPerTrade(config);

    // ── Brain Learning Mode: lock at 0.01 until 60%+ WR (if toggle ON) ──
    // Raised from 55% → 60% WR required to unlock full sizing.
    // At 55% WR with 1:1.5 R:R the expectancy is barely positive — full lots at that
    // level too easily turn small losing streaks into account damage.
    let brainLocked = false;
    let brainTotalTrades = 0;
    let brainOverallWinRate = 0;
    if (config.brainLearningMode) {
      const brainData = (global as any).veddAIBrain?.[userId];
      if (brainData?.pairKnowledge) {
        const pairs = Object.values(brainData.pairKnowledge) as any[];
        const totals = pairs.reduce((acc: any, p: any) => {
          acc.trades += (p.totalTrades || 0);
          acc.wins += Math.round((p.totalTrades || 0) * ((p.winRate ?? p.buyWinRate ?? 50) / 100));
          return acc;
        }, { trades: 0, wins: 0 });
        brainTotalTrades = totals.trades;
        brainOverallWinRate = totals.trades >= 5 ? Math.round((totals.wins / totals.trades) * 100) : 0;
      }
      brainLocked = brainTotalTrades < 10 || brainOverallWinRate < 60;
      addActivity(userId, {
        type: 'info',
        symbol: decision.symbol,
        message: _riskPctOn
          ? (brainLocked
            ? `🧠 Learning Mode: 0.01 lot lock lifted — sizing is risk-% based (${_riskPct}% of equity per trade) (${brainTotalTrades}/10 trades, ${brainOverallWinRate}%/60% WR)`
            : `🧠 Brain unlocked: ${brainTotalTrades} trades @ ${brainOverallWinRate}% WR — risk-% sizing active (${_riskPct}% of equity per trade)`)
          : (brainLocked
            ? `🧠 Learning Mode: lot locked at 0.01 (${brainTotalTrades}/10 trades, ${brainOverallWinRate}%/60% WR) — full sizing unlocks automatically`
            : `🧠 Brain unlocked: ${brainTotalTrades} trades @ ${brainOverallWinRate}% WR — full risk sizing active`),
      });
    }

    // ── MT5 risk-% sizing (Chris, Nov 27, 2026) ─────────────────────────
    // When on, the lot is computed HERE from the FINAL stop distance (the
    // ATR floor + volatile-SL widening above have already settled it, so
    // their risk-constant rescale composes through the denominator) and
    // the engine's account balance — the same equity Gate 0e and the risk
    // cap below read. The brain lock, the AI/base lot, and every
    // risk-inflating multiplier downstream are bypassed for this base:
    // risk is the configured %, flat. If the size cannot be computed
    // honestly (unknown balance, missing entry/stop), fall back to the
    // legacy chain rather than inventing a size.
    let _riskSized: RiskPctLotResult | null = null;
    if (_riskPctOn) {
      _riskSized = computeRiskPctLot({
        equity: config.accountBalance,
        riskPct: _riskPct,
        symbol: decision.symbol,
        entryPrice,
        stopLoss,
      });
      if (_riskSized) {
        addActivity(userId, {
          type: 'info',
          symbol: decision.symbol,
          message: `📐 Risk-% sizing: ${riskPctSizingLogLine(decision.symbol, _riskPct, config.accountBalance, _riskSized)}${_riskSized.minLotApplied ? ' (0.01 minimum lot — target risk was below one minimum lot)' : ''}`,
        });
      } else {
        addActivity(userId, {
          type: 'info',
          symbol: decision.symbol,
          message: `📐 Risk-% sizing unavailable (balance or stop unknown) — legacy sizing applies for this trade`,
        });
      }
    }
    const riskPctSized = _riskSized !== null;

    let rawLotBase = riskPctSized ? _riskSized!.lot : (brainLocked ? 0.01 : (parseNum(decision.lotSize) || config.baseLotSize || 0.01));
    {
      const _un = Number((decision as any)._slExpUnapplied) || 1;
      if (!riskPctSized && !brainLocked && _un > 1) {
        const _was = rawLotBase;
        rawLotBase = Math.max(0.01, Math.floor((rawLotBase / _un) * 100) / 100);
        logGuard(userId, 'sl_widen_lot_cut', decision.symbol, `stop widened ×${_un.toFixed(2)} with no AI lot — base lot ${_was} → ${rawLotBase}`);
      }
    }
    // Apply brain-tuned lot multiplier (Kelly-based, clamped 0.5–1.5).
    // NEVER on a risk-% sized trade: the % is the size, flat (Chris).
    const brainMult = riskPctSized ? 1.0 : (brainLocked ? 1.0 : ((decision as any)._brainLotMultiplier || 1.0));
    // Apply consistency risk override (0.25 or 0.5 when consistency is at
    // risk) — risk-REDUCING, so it still applies on the risk-% path, with
    // floor rounding so the trimmed size can never round UP past target.
    const consistencyMult = (state as any)._consistencyRiskOverride ?? 1.0;
    const rawLotSize = riskPctSized
      ? Math.max(0.01, Math.floor(rawLotBase * consistencyMult * 100) / 100)
      : Math.round(rawLotBase * brainMult * consistencyMult * 100) / 100;
    const isSmallAccount = config.accountBalance > 0 && config.accountBalance < 500;
    // Balance-scaled ceiling so large accounts ($100k+) aren't choked by a small
    // configured/default cap. Ceiling = lot risking ~5% at a 15-pip reference stop.
    // Actual sizing stays risk-%; this is only a runaway backstop.
    const _dynMaxLot = config.accountBalance > 0
      ? Math.max(0.10, Math.round((config.accountBalance * 0.05 / (15 * getPipValue(decision.symbol))) * 100) / 100)
      : 0.10;
    const safeMaxLot = isSmallAccount
      ? Math.min(0.02, config.maxLotSize || 0.10)
      : Math.max(config.maxLotSize || 0, _dynMaxLot);

    // ── Per-symbol guardrails (concentration cap + cooldown) ────────────────
    // Applied BEFORE the paper branch so both paper and live entries are gated
    // (previously only live trades hit the cooldown further below, letting paper
    // trades stack). Parity with the options + futures engines.
    {
      const _gsym = decision.symbol.toUpperCase().replace('/', '');
      const _gkey = `last_trade_${userId}_${_gsym}`;
      (global as any).recentTrades = (global as any).recentTrades || {};
      // The cooldown map is in-memory, so a deploy used to forget every
      // cooldown and let the engine re-enter a pair it had just traded. Rebuild
      // the entry from the broker trade log the first time it's needed (same
      // approach the chart-data path already uses). A failed read leaves it
      // unset — exactly today's behaviour.
      if ((global as any).recentTrades[_gkey] === undefined) {
        try {
          const _logs = await storage.getTradelockerTradeLogs(userId, 200);
          const _last = _logs
            .filter((t: any) => t.action === 'OPEN' && t.status === 'executed' && String(t.symbol || '').toUpperCase().replace('/', '') === _gsym && t.createdAt)
            .map((t: any) => new Date(t.createdAt).getTime())
            .sort((a: number, b: number) => b - a)[0];
          (global as any).recentTrades[_gkey] = _last || 0;
        } catch { /* keep unset */ }
      }
      const _glast = (global as any).recentTrades[_gkey];
      if (_glast && (Date.now() - _glast) < FX_SYMBOL_COOLDOWN_MS) {
        addActivity(userId, { type: 'info', symbol: decision.symbol, message: `⏳ ${decision.symbol}: cooldown active — last entry ${Math.round((Date.now() - _glast) / 60000)} min ago (min gap ${Math.round(FX_SYMBOL_COOLDOWN_MS / 60000)} min). Skipping.` });
        return;
      }
      // Concentration cap — count open positions on this symbol, matched to the
      // execution venue this decision will actually use. If paper mode is on the
      // trade becomes a paper trade → count open PAPER trades; otherwise it's a
      // live order → count only LIVE broker positions. (Previously it summed BOTH
      // regardless, so a backlog of open PAPER trades wrongly blocked LIVE trades
      // and vice-versa.)
      try {
        const _pRow = await db.execute(sql`SELECT is_enabled FROM fx_paper_accounts WHERE user_id=${userId} LIMIT 1`);
        const _isPaper = !!(Array.isArray(_pRow) ? _pRow[0] : (_pRow as any).rows?.[0])?.is_enabled;
        let _openCount = 0;
        if (_isPaper) {
          const _openRes = await db.execute(sql`SELECT COUNT(*)::int AS c FROM fx_paper_trades WHERE user_id=${userId} AND pair=${decision.symbol} AND status='open'`);
          _openCount = Number((Array.isArray(_openRes) ? _openRes[0] : (_openRes as any).rows?.[0])?.c ?? 0);
        } else {
          const _tl = (global as any).tlAccountData?.[userId];
          if (_tl) {
            for (const acct of Object.values(_tl as Record<string, any>)) {
              const positions = (acct as any)?.positions || (acct as any)?.openPositions || [];
              if (Array.isArray(positions)) _openCount += positions.filter((p: any) => (p.symbol || p.instrument || '').toUpperCase().replace('/', '') === _gsym).length;
            }
          }
        }
        if (_openCount >= FX_MAX_OPEN_PER_SYMBOL) {
          addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🚧 ${decision.symbol}: concentration cap — already ${_openCount} open ${_isPaper ? 'paper' : 'live'} position(s) (max ${FX_MAX_OPEN_PER_SYMBOL}). Skipping.` });
          return;
        }
      } catch { /* non-fatal — cooldown above is the primary guard */ }
    }

    // ── FX Paper Trading Mode ──────────────────────────────────────────────
    // Checked here — BEFORE the drawdown-shield branch below and every other
    // live-order path — so paper mode intercepts everything. Previously this
    // check sat ~170 lines further down, after the shield branch's own live
    // MT5 broadcast + return, so a shield-mode trade placed a REAL order
    // regardless of the paper toggle (the shield activates automatically
    // during a losing session, so this wasn't a rare edge case).
    try {
      const _paperAcctRows = await db.execute(sql`SELECT is_enabled FROM fx_paper_accounts WHERE user_id=${userId} LIMIT 1`);
      const _paperAcct = (Array.isArray(_paperAcctRows) ? _paperAcctRows[0] : (_paperAcctRows as any).rows?.[0]);
      if (_paperAcct?.is_enabled) {
        const _paperTradeRows = await db.execute(sql`
          INSERT INTO fx_paper_trades (user_id, pair, direction, entry_price, stop_loss, take_profit, lot_size, confidence, source, status, opened_at)
          VALUES (${userId}, ${decision.symbol}, ${decision.direction}, ${entryPrice || 0}, ${stopLoss ?? null}, ${takeProfit ?? null}, ${rawLotSize}, ${adjustedConfidence}, 'ss_engine', 'open', now())
          RETURNING id
        `);
        const _newPaperTradeId = (Array.isArray(_paperTradeRows) ? _paperTradeRows[0] : (_paperTradeRows as any).rows?.[0])?.id;
        // Win-Mind stamp (Dec 14): fx paper lane grades flow.
        if (_newPaperTradeId != null) {
          try {
            const { stampWinMind, strategyFamily } = await import('./win-mind');
            stampWinMind({
              lane: 'fx', userId, tradeRef: `fxpaper:${_newPaperTradeId}`,
              strategy: decision.strategy || 'ss_engine', family: strategyFamily(decision.strategy || ''),
              confluence: adjustedConfidence >= 85 ? 3 : adjustedConfidence >= 75 ? 2 : 1,
              confluenceLegs: { signal: true, confidence: adjustedConfidence >= 75 },
              expectancyBucket: `paper|${sessionForHour(new Date().getUTCHours())}`,
            });
          } catch { /* grade never blocks paper */ }
        }

        // Record the entry time so the per-symbol cooldown applies to paper too
        // (live sets this after execution below). Without this, paper trades
        // ignored the cooldown and stacked on one symbol.
        (global as any).recentTrades = (global as any).recentTrades || {};
        (global as any).recentTrades[`last_trade_${userId}_${decision.symbol.toUpperCase().replace('/', '')}`] = Date.now();

        // Mirror to active copiers — same logic as the POST /api/fx-paper/trades
        // route handler, duplicated here since engine-generated signals bypass
        // that route entirely.
        try {
          const _copiers = await db.execute(sql`
            SELECT id, copier_id, max_lot_size FROM copy_relationships
            WHERE source_user_id=${userId} AND is_active=true
          `);
          const _copierList: any[] = Array.isArray(_copiers) ? _copiers : ((_copiers as any).rows ?? []);
          for (const rel of _copierList) {
            const _mirrorLot = Math.min(parseFloat(rel.max_lot_size) || 0.01, rawLotSize || 0.01);
            await db.execute(sql`
              INSERT INTO copy_trade_logs (relationship_id, copier_id, source_user_id, original_trade_id, pair, direction, entry_price, stop_loss, take_profit, lot_size, status, opened_at)
              VALUES (${rel.id}, ${rel.copier_id}, ${userId}, ${_newPaperTradeId ?? null}, ${decision.symbol}, ${decision.direction}, ${entryPrice || 0}, ${stopLoss ?? null}, ${takeProfit ?? null}, ${_mirrorLot}, 'open', now())
            `);
          }
        } catch (_mirrorErr) { /* non-critical — don't fail the paper trade if mirroring errors */ }

        addActivity(userId, {
          type: 'trade_open',
          symbol: decision.symbol,
          message: `📝 PAPER TRADE opened: ${decision.direction} ${decision.symbol} @ ${entryPrice ?? '—'} (${rawLotSize} lots, ${adjustedConfidence}% confidence) — simulated. Paper mode is ON, so live execution (MT5 / TradeLocker / DXtrade) is suppressed. Turn paper mode OFF to trade live.`,
          confidence: adjustedConfidence,
        });
        return; // paper mode — skip live MT5 broadcast + TradeLocker execution entirely, including shield mode below
      }
    } catch (_paperErr) {
      console.error(`[Paper Mode] Check failed for user ${userId} (non-critical, falling through to live path):`, (_paperErr as Error)?.message);
    }

    // ── Per-strategy live gate (sol-fx-live-gates.ts, Dec 13) ─────────
    // Everything below this point is a LIVE entry (shield MT5 signal,
    // MT5 broadcast, TradeLocker/DXtrade fan-out); paper mode returned
    // above and is never gated. The decision's strategy (or its origin
    // family — 'ai' / 'trend', the keys FX mastery records under) must
    // be mastered + owner-tapped live on the Brain Monitor; default
    // OFF for all. Sizing below is untouched. Dynamic import (house
    // pattern) so no cycle with the brain modules forms. Fail-closed:
    // a consult error blocks the live entry, never guesses.
    {
      const _gateKeys = await import('./sol-fx-live-gates')
        .then((m) => m.fxGateKeys(decision))
        .catch(() => [String(decision.strategy || 'auto').toLowerCase()]);
      const _liveGate = await import('./sol-fx-live-gates')
        .then((m) => m.consultSolFxLiveGate({
          userId, lane: 'fx', keys: _gateKeys, symbol: decision.symbol,
        }))
        .catch((e: any) => ({
          allowed: false, matchedKey: null,
          reason: `live gate consult failed (${e?.message ?? e}) — live entry blocked rather than guessed`,
        }));
      if (!_liveGate.allowed) {
        addActivity(userId, {
          type: 'info',
          symbol: decision.symbol,
          message: `🚦 LIVE entry BLOCKED (per-strategy gate): ${decision.direction} ${decision.symbol} [${(decision.strategy || 'auto').toUpperCase()}] — ${_liveGate.reason}. Paper/shadow keep learning.`,
        });
        state.signalsGenerated++;
        return;
      }
    }

    // ── Drawdown Shield Lot Override ──────────────────────────────────
    if (state.drawdownShieldActive && config.accountBalance > 0) {
      const shieldLot = Math.max(0.01, Math.round(config.accountBalance * 0.0025 / 1000 * 100) / 100);
      const shieldFinal = Math.min(shieldLot, safeMaxLot);
      const mt5SigShield: PendingMT5Signal = {
        id: `sig_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        timestamp: new Date().toISOString(),
        symbol: decision.symbol,
        direction: decision.direction,
        action: 'OPEN',
        lotSize: shieldFinal,
        entryPrice: entryPrice || null,
        stopLoss: stopLoss || null,
        takeProfit: takeProfit || null,
        confidence: adjustedConfidence,
        reason: `[SHIELD MODE] ${decision.reason || ''}`,
        holdTime: decision.holdTime || '',
        strategy: decision.strategy || 'sniper',
        confluences: decision.confluences || [],
        status: 'pending',
      };
      if (!_mt5EntryBlocked) broadcastMT5Signal(userId, mt5SigShield);
      state.signalsGenerated++;
      addActivity(userId, {
        type: 'signal',
        symbol: decision.symbol,
        direction: decision.direction,
        confidence: adjustedConfidence,
        message: `🛡️ SHIELD SIGNAL: ${decision.direction} ${decision.symbol} at reduced lot ${shieldFinal} (0.25% risk). ${decision.reason || ''}`,
      });
      return;
    }

    // ── Smart Dual-Mode Arbitration: Kelly + Pyramid ───────────────────
    // When BOTH are enabled, the engine picks the right tool per trade:
    //  • Kelly = conservative data-driven base (choppy/ranging markets)
    //  • Pyramid = momentum-scaling (strongly trending markets only)
    //  • Both ON = Kelly sets the base lot, pyramid fires only if ADX > 25

    // When lockSettings=true, treat Kelly/Pyramid as disabled — use exact user lot size
    const bothEnabled = !config.lockSettings && config.useKellyCriterion && config.enablePyramiding;
    const snapshot = state.marketSnapshot?.[decision.symbol] || state.lastIndicatorSnapshot?.[decision.symbol];
    const adxNow = (snapshot as any)?.adx || 0;
    const isTrending = adxNow >= 25;

    // Determine which sizing mode wins for this trade
    let sizingMode: 'kelly' | 'pyramid' | 'kelly_base_pyramid_allowed' | 'default' = 'default';
    if (bothEnabled) {
      if (isTrending) {
        sizingMode = 'kelly_base_pyramid_allowed';
      } else {
        sizingMode = 'kelly'; // Kelly only — no pyramiding in choppy markets
      }
    } else if (!config.lockSettings && config.useKellyCriterion) {
      sizingMode = 'kelly';
    } else if (config.enablePyramiding) {
      sizingMode = 'pyramid';
    }

    // ── Kelly Criterion Lot Sizing ─────────────────────────────────────
    let kellyLot = rawLotSize;
    if (!riskPctSized && (sizingMode === 'kelly' || sizingMode === 'kelly_base_pyramid_allowed') && config.accountBalance > 0) {
      const strat = (decision.strategy || 'auto').toLowerCase();
      const ks = state.goalTracker.kellyStats?.[strat];
      const wins = ks?.wins || 0;
      const losses = ks?.losses || 0;
      const totalRR = ks?.totalRR || 0;
      const kellyFraction = calculateKellyFraction(wins, losses, totalRR);
      kellyLot = Math.round((config.accountBalance * kellyFraction / 1000) * 100) / 100;
      // Kelly used to replace the lot outright, dropping the stop-widening cut,
      // the brain multiplier and the consistency override.
      {
        const _tot = Number((decision as any)._slExpTotal) || 1;
        kellyLot = Math.max(0.01, Math.floor((kellyLot * brainMult * consistencyMult / _tot) * 100) / 100);
      }
      const winRate = wins + losses >= 5 ? Math.round(wins / (wins + losses) * 100) : null;
      const avgRR = wins > 0 ? (totalRR / wins).toFixed(1) : '1.5';
      const modeLabel = sizingMode === 'kelly_base_pyramid_allowed'
        ? `Kelly base (ADX=${adxNow.toFixed(0)}, trending — pyramiding ALLOWED on this trade)`
        : `Kelly only (ADX=${adxNow.toFixed(0)}, ranging — pyramiding SUPPRESSED)`;
      addActivity(userId, {
        type: 'info',
        symbol: decision.symbol,
        message: `📐 ${modeLabel}${winRate !== null ? ` | ${strat} ${winRate}% WR, R:R ${avgRR}` : ''} → ${kellyLot} lots`,
      });
    }

    // Suppress pyramid if Kelly says market is choppy (both enabled + no trend)
    const pyramidSuppressed = bothEnabled && !isTrending;
    if (pyramidSuppressed && decision.pyramidOf) {
      addActivity(userId, {
        type: 'info',
        symbol: decision.symbol,
        message: `📐 Pyramid suppressed by Kelly mode — ADX ${adxNow.toFixed(0)} < 25, market ranging. Kelly sizing protects capital.`,
      });
      return;
    }

    const safeCompoundMult = isSmallAccount
      ? Math.min(state.goalTracker.compoundMultiplier, 1.25)
      : state.goalTracker.compoundMultiplier;
    // Risk-% sized trades skip Kelly AND compounding: risk is the %, flat.
    const baseLotForCalc = riskPctSized ? rawLotSize : ((sizingMode === 'kelly' || sizingMode === 'kelly_base_pyramid_allowed') ? kellyLot : rawLotSize);
    const compoundedLot = (!riskPctSized && config.enableCompounding)
      ? Math.round(baseLotForCalc * safeCompoundMult * 100) / 100
      : baseLotForCalc;

    // ── Dynamic Lot Scaling: confidence + strategy + exposure ────────────────
    // Only applies when brain is NOT locked (learning mode allows 0.01 micro-lots only).
    // Skip for pyramid entries (they have their own lot logic) and shield mode (already handled).
    const isDynamicSizingEnabled = !riskPctSized && !brainLocked && !decision.pyramidOf;
    let dynamicLot = compoundedLot;

    if (isDynamicSizingEnabled) {
      const confTier   = getConfidenceLotMultiplier(adjustedConfidence);
      const stratTier  = getStrategyLotMultiplier(decision.strategy || 'auto');
      // Merged book (MT5 + TL + DX), same source as the conflicting-position
      // gate above. This used to read MT5-only positions, so on a TL/DX-only
      // account the exposure tier always saw 0 open positions.
      const openCount  = _mergedPositionsForGates.length;
      const expTier    = getExposureLotMultiplier(openCount);

      const combinedMult = confTier.mult * stratTier.mult * expTier.mult;
      dynamicLot = Math.round(compoundedLot * combinedMult * 100) / 100;

      addActivity(userId, {
        type: 'info',
        symbol: decision.symbol,
        message: `📐 Dynamic sizing: ${compoundedLot} base × [Conf:${confTier.label}] × [Strat:${stratTier.label}] × [Exp:${expTier.label}] = ${dynamicLot} lots`,
      });
    }

    // Apply volatile-pair hard lot cap — this overrides user config and dynamic sizing.
    // No XAUUSD trade can exceed 0.10 lots, no BTCUSD above 0.02, no index above 0.20.
    const volHardMax = _volCap ? _volCap.hardMaxLot : Infinity;
    // Size multipliers (BTC profile, H1/H4 alignment, range day) are applied
    // BEFORE every ceiling below, so no multiplier can push a lot past the
    // safe max, the volatile-pair cap, the per-pair limit or the risk-% cap.
    let _multSized = isDynamicSizingEnabled ? dynamicLot : compoundedLot;
    {
      // Profile/MTF size scales do not touch a risk-% sized trade: the
      // sizer already used the FINAL stop (post BTC-profile stop, post
      // SL-widening), so $ risk is set by the % alone.
      if (!riskPctSized) {
        const _ls = Number((decision as any)._lotScale);
        if (_ls > 0 && _ls < 1) _multSized = _multSized * _ls;
        const _sm = Number((decision as any)._sizeMult);
        if (_sm > 0 && _sm !== 1) _multSized = _multSized * _sm;
      }
      _multSized = Math.max(0.01, Math.floor(_multSized * 100) / 100);
    }
    // On the risk-% path the risk ceiling replaces the lot-count ceiling:
    // safeMaxLot (config.maxLotSize) must not shrink a trade sized to the
    // target %. Gate 0e's 5% backstop below remains the outer wall.
    const preCappedLot = riskPctSized ? _multSized : Math.max(0.01, Math.min(_multSized, safeMaxLot));
    if (!riskPctSized && _multSized > safeMaxLot) logGuard(userId, 'size_cap', decision.symbol, `sized ${_multSized} lots → safe max ${safeMaxLot}`);
    const volCappedLot = Math.min(preCappedLot, volHardMax);
    if (_volCap && preCappedLot > volHardMax) {
      addActivity(userId, {
        type: 'info',
        symbol: decision.symbol,
        message: `⚠️ LOT CAP [${decision.symbol}]: ${preCappedLot} lots capped to ${volHardMax} (volatile-pair hard limit). Dynamic sizing requested ${preCappedLot} but ${decision.symbol} max is ${volHardMax} to prevent account-damaging losses.`,
      });
    }

    // ── Per-pair user hard block — applied last, absolute ceiling ────────────
    // If the user set a custom lot size for this specific pair in the engine UI,
    // the engine CANNOT exceed it regardless of dynamic sizing, Kelly, or volatility.
    const _pairHardLot = (config.pairLotOverrides || {})[decision.symbol];
    let lotSize = (_pairHardLot && _pairHardLot > 0) ? Math.min(volCappedLot, _pairHardLot) : volCappedLot;
    if (_pairHardLot && _pairHardLot > 0 && volCappedLot !== lotSize) {
      addActivity(userId, {
        type: 'info',
        symbol: decision.symbol,
        message: `🔒 PAIR LOT BLOCK [${decision.symbol}]: engine sized ${volCappedLot} lots → hard-blocked to ${lotSize} lots (user set ${_pairHardLot} max for ${decision.symbol})`,
      });
    }

    // ── Configured per-trade risk cap — RESIZE, then absolute maxLot ceiling ──
    // maxRiskPerTradePct and maxLot are documented as "the direct guard against
    // one oversized trade", but they were only ever enforced on the EA/chart-data
    // path in routes.ts — processDecision never read either. The engine's only
    // per-trade limit was the hard-coded 5% backstop below, i.e. 2.5x whatever
    // the user configured. This ports the same resize-then-cap logic so the
    // setting actually applies to autonomous trades.
    {
      const _rcBal = config.accountBalance > 0 ? config.accountBalance : 0;
      const _maxRiskPct = config.maxRiskPerTradePct ?? 0;
      if (_rcBal > 0 && _maxRiskPct > 0 && entryPrice && stopLoss) {
        const _pipSz = getPipSize(decision.symbol);
        const _pipVal = getPipValue(decision.symbol);
        const _slPips = Math.abs(entryPrice - stopLoss) / (_pipSz || 1);
        if (_pipVal > 0 && _slPips > 0) {
          const _capUsd = _rcBal * (_maxRiskPct / 100);
          const _riskAtLot = lotSize * _slPips * _pipVal;
          if (_riskAtLot > _capUsd) {
            const _capped = Math.max(0.01, Math.floor((_capUsd / (_slPips * _pipVal)) * 100) / 100);
            if (_capped < lotSize) {
              addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🛡️ RISK CAP: resized ${lotSize} → ${_capped} lots to keep per-trade risk ≤ ${_maxRiskPct}% ($${_capUsd.toFixed(0)})` });
              lotSize = _capped;
            }
          }
        }
      }
      const _maxLotCfg = config.maxLot ?? 0;
      if (_maxLotCfg > 0 && lotSize > _maxLotCfg) {
        addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🛡️ RISK CAP: capped ${lotSize} → ${_maxLotCfg} lots (maxLot ceiling)` });
        lotSize = _maxLotCfg;
      }
    }

    // BTC profile size scale on the base lot (MT5 / DXtrade / proportional and
    // multiplier TradeLocker copies all derive from it). Stop-distance (risk-%)
    // TradeLocker sizing already reflects the wider stop and only gets the
    // weekend factor, in the per-account loop.
    {
      // (multipliers now applied before the caps — see _multSized above)
      // Skipped on the risk-% path: maxLotSize is a lot-count ceiling and
      // the risk ceiling governs there instead (brief: the fixed 0.10
      // default must not shrink a correctly risk-sized trade).
      const _mlS = Number((config as any).maxLotSize) || 0;
      if (!riskPctSized && _mlS > 0 && lotSize > _mlS) { logGuard(userId, 'size_cap', decision.symbol, `${lotSize} lots → maxLotSize ${_mlS}`); lotSize = _mlS; }
    }

    // ── Per-trade 5% backstop + aggregate exposure cap (ports Gate 0d/0e) ──
    // Kept as a final catch BELOW the configured cap above: if sizing is still
    // absurd after the resize (e.g. no stop distance, unknown pip value), block.
    {
      const _riskBal = config.accountBalance > 0 ? config.accountBalance : 0;
      if (_riskBal > 0 && entryPrice && stopLoss) {
        const _slDist = Math.abs(entryPrice - stopLoss);
        const _pipSz = getPipSize(decision.symbol);
        const _pipVal = getPipValue(decision.symbol);
        if (_pipSz > 0 && _pipVal > 0 && _slDist > 0) {
          const _slPips = _slDist / _pipSz;
          const _potentialLoss = lotSize * _slPips * _pipVal;
          if (_potentialLoss > _riskBal * 0.05) {
            addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🛡️ RISK BLOCK: per-trade risk $${_potentialLoss.toFixed(0)} exceeds 5% cap $${(_riskBal * 0.05).toFixed(0)} (${lotSize} lots × ${_slPips.toFixed(0)} pips) — trade skipped` });
            return;
          }
        }
      }
      // Aggregate exposure across ALL brokers (merged book), not MT5 only —
      // on a TL/DX-only account the old MT5-only sum read 0 and this cap
      // never engaged. DXtrade merged rows carry raw broker UNITS in
      // `volume` (10,000 units = 0.10 lot on a 100k-contract FX instrument),
      // so convert those; MT5/TL rows are already lot-denominated.
      const _posAgg = _mergedPositionsForGates;
      const _openLots = _posAgg.reduce((s: number, p: any) => {
        const v = p.lots || p.volume || p.size || 0;
        return s + (p.source === 'dx' ? v / 100000 : v);
      }, 0);
      const _aggCap = safeMaxLot * (config.maxOpenTrades || 3) * 1.5;
      if (_openLots + lotSize > _aggCap) {
        addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🛡️ RISK BLOCK: aggregate exposure ${(_openLots + lotSize).toFixed(2)} lots exceeds cap ${_aggCap.toFixed(2)} — trade skipped` });
        return;
      }
    }

    // ── FX pair/hour/brain/daily-stop gates ──────────────────────────────────
    // This engine has its OWN decision path (technical signals, not the MT5-EA
    // chart-data flow) and its OWN TradeLocker + DXtrade execution branches
    // below. None of the four filters built 2026-09-23 after a -$9,430 week
    // (explicit pair blocklist, hour-of-day win-rate floor, per-pair daily
    // stop, and the FX brain's own learned per-condition losing patterns) were
    // ever wired to this path — they only ran in the MT5 chart-data handler in
    // routes.ts. A pair or hour banned there could still be opened from here,
    // on TradeLocker AND on DXtrade, with nothing to say otherwise. All four
    // fail open: a filter that cannot be evaluated must never block a live
    // engine that is otherwise healthy.
    {
      const _gSym = decision.symbol.toUpperCase().replace('/', '');
      const _gDir = decision.direction;
      // Weekend gate (2026-10-25): no new FX/gold/index entries while the
      // market is shut. Final safety net behind the scan-level filter.
      // Sunday reopen (21:00–23:00 UTC): spreads are wide and prices gap.
      // 120-day record of entries in that window: 14 trades, 1 win, −$1,228
      // (incl. 2026-10-25 21:40 AUDUSD). Crypto unaffected.
      // Late evening 21:00–24:00 UTC every day (2026-10-26, user): 120-day
      // record 60 trades, 38% WR, −$3,532 (USDJPY 0/5 against-trend, −$2.9k).
      // Covers the Sunday reopen too. LATE_SESSION_BLOCK=off disables.
      {
        const _n = new Date();
        if (process.env.LATE_SESSION_BLOCK !== 'off' && _n.getUTCHours() >= 21 && !/^(BTC|ETH|SOL|LTC|XRP|DOGE|ADA|BNB)/i.test(_gSym)) {
          const _sun = _n.getUTCDay() === 0;
          addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🌙 ${decision.symbol} ${_gDir}: ${_sun ? 'Sunday reopen' : 'late session'} (21:00–24:00 UTC, thin liquidity) — skipped.` });
          logGuard(userId, 'late_session_skip', decision.symbol, `${_gDir} skipped — ${_sun ? 'Sunday reopen' : 'late session'} 21:00–24:00 UTC (past entries here: 38% win rate, −$3.5k over 120 days)`);
          recordBlockedTrade(userId, 'late_session_skip', decision.symbol, { direction: _gDir, entryPrice, stopLoss, takeProfit, confidence: decision.confidence, model: decision.fxModel || decision.model, setup: decision.setup }, _sun ? 'Sunday reopen' : 'late session');
          return;
        }
      }
      if (fxMarketClosedFor(_gSym)) {
        addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🌙 ${decision.symbol} ${_gDir}: market closed (FX weekend, Fri 21:00 – Sun 21:00 UTC) — skipped.` });
        logGuard(userId, 'market_closed_skip', decision.symbol, `${_gDir} skipped — FX weekend (Fri 21:00 – Sun 21:00 UTC)`);
        return;
      }
      try {
        const { pairFilterVerdict } = await import('../services/pair-filter');
        const _v = pairFilterVerdict(_gSym, _gDir);
        if (_v) { addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🚫 ${_v.reason} — skipped (live engine).` }); return; }
      } catch { /* fail open */ }
      {
        const { xauEntryBlock } = await import('./xau-rules');
        const _x = xauEntryBlock(_gSym);
        if (_x) { addActivity(userId, { type: 'info', symbol: decision.symbol, message: `⏳ ${_x} — skipped (live engine).` }); return; }
      }
      try {
        const { hourFilterVerdict } = await import('../services/hour-filter');
        const _v = await hourFilterVerdict(userId, new Date().getUTCHours());
        if (_v) { addActivity(userId, { type: 'info', symbol: decision.symbol, message: `⏰ ${_v.reason} — skipped (live engine).` }); return; }
      } catch { /* fail open */ }
      try {
        const { pairDailyStopVerdict } = await import('../services/pair-daily-stop');
        const _v = await pairDailyStopVerdict(userId, _gSym);
        if (_v) { addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🛑 ${_v.reason} — skipped (live engine).` }); return; }
      } catch { /* fail open */ }
      try {
        const { fxBrainGateVerdict } = await import('../services/fx-brain');
        const _v = await fxBrainGateVerdict(userId, _gSym, _gDir, new Date().getUTCHours(), 'live_engine');
        if (_v) {
          addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🧠 ${_v.reason} — skipped (live engine).` });
          // Dec 14: fx-brain gate blocks shadow too — the gate's own
          // evidence must keep refreshing or it can never lift.
          if ((_gDir === 'BUY' || _gDir === 'SELL') && (state.config as any).brainShadowEnabled !== false) {
            recordShadow(userId, {
              symbol: decision.symbol, direction: _gDir,
              entry: entryPrice || state.marketSnapshot?.[decision.symbol]?.price || 0,
              atr: (state as any)._lastATR?.[decision.symbol] || 0,
              stopLoss: stopLoss || null, takeProfit: takeProfit || null,
              source: 'fx_brain_gate', reason: _v.reason, rule: 'fx_brain_gate',
            });
          }
          return;
        }
      } catch { /* fail open */ }
    }

    const mt5Signal: PendingMT5Signal = {
      id: `sig_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      symbol: decision.symbol,
      direction: decision.direction,
      action: 'OPEN',
      lotSize,
      entryPrice: entryPrice || null,
      stopLoss: stopLoss || null,
      takeProfit: takeProfit || null,
      confidence: adjustedConfidence,
      reason: decision.reason || '',
      holdTime: decision.holdTime || '',
      strategy: decision.strategy || 'auto',
      confluences: decision.confluences || [],
      status: 'pending',
    };
    if (!_mt5EntryBlocked) broadcastMT5Signal(userId, mt5Signal);

    // ── DXtrade (Velotrade) auto-execution — runs independently of TradeLocker ──
    // Fires the SAME signal on every DXtrade connection that has auto-trade ON,
    // sized by that account's own risk % (balance × risk% ÷ stop distance). Placed
    // before the TL early-return so DXtrade works even with no TL accounts.
    try {
      const { pool: _dxPool } = await import('../db');
      const dxRows = (await _dxPool.query(
        `SELECT id, host, username, encrypted_password, domain, account_code, use_risk_percent, risk_percent, auto_trade_enabled, lot_multiplier, consistency_enabled, consistency_threshold_pct FROM dxtrade_connections WHERE user_id=$1 AND is_active=true AND auto_trade_enabled=true`,
        [userId],
      )).rows;
      if (dxRows.length > 0) {
        const { getDxtradeService, decryptApiSecret, extractAccountCode, extractBalance, computeRiskQuantity } = await import('../dxtrade');
        const dxSymbol = String(decision.symbol).replace(/\//g, '').toUpperCase();
        for (const dc of dxRows) {
          try {
            // Reuse a cached, already-authenticated session per connection instead
            // of logging in fresh every signal — a per-signal login stampeded
            // Velotrade's rate limit (429) and dropped ~99% of DXtrade auto orders.
            const svc = getDxtradeService(dc.host, dc.username, decryptApiSecret(dc.encrypted_password), dc.domain, String(dc.id));
            await svc.ensureLoggedIn();
            const acct = dc.account_code || extractAccountCode(await svc.getAccounts());
            if (!acct) { addActivity(userId, { type: 'error', symbol: decision.symbol, message: `DXtrade [conn ${dc.id}]: no account code — skipped.` }); continue; }
            // Per-connection prop-firm consistency (parity with TradeLocker). Reads
            // this account's own durable ledger; hard-block / taper independently.
            let _dxConsistencyMult = 1;
            if (dc.consistency_enabled === true) {
              try {
                const { getConsistencyStatus } = await import('./prop-firm-consistency');
                const _dxcs = await getConsistencyStatus(dc.id, 'dxtrade', dc.consistency_threshold_pct, true);
                if (_dxcs.hardBlocked) { addActivity(userId, { type: 'info', symbol: decision.symbol, message: `⚖️ DXtrade [${acct}]: consistency block — ${_dxcs.guidance}` }); continue; }
                _dxConsistencyMult = _dxcs.sizeMultiplier;
              } catch (e: any) {
                // Fail closed — an unreadable rule is not a passed rule.
                addActivity(userId, { type: 'info', symbol: decision.symbol, message: `⚖️ DXtrade [${acct}]: consistency check errored — account skipped (${e?.message ?? 'unknown'})` });
                continue;
              }
            }
            // Risk-% sizing off this account's own balance + stop distance.
            let qty = 0; let sizeLabel = '';
            const _dxSide: 'BUY' | 'SELL' = decision.direction === 'BUY' ? 'BUY' : 'SELL';
            // SP500 parity: resolve the broker's OWN name for this instrument
            // (SP500 ↔ SPX500 ↔ US500 ↔ SPX…) before anything broker-facing.
            // The exact-name lookup used to miss every alias, so the S&P was
            // untradable on DXtrade accounts naming it differently; and the
            // order / snapshot / fill-verify / protection steps below all
            // keyed on the engine's name instead of the broker's. No variant
            // matched → spec null → the fail-closed logged skip (F3), never
            // a naked order.
            const spec = await svc.findInstrument(dxSymbol);
            const _dxWireSymbol = String((spec as any)?.symbol || dxSymbol);
            const _dxSymNorm = _dxWireSymbol.replace(/\//g, '').toUpperCase();
            // ── F3: FAIL CLOSED when the instrument spec is unavailable. Without it
            // the contract multiplier is unknown and computeRiskQuantity silently
            // defaults multiplier=1 → wildly mis-sized orders. Skip rather than guess.
            if (!spec) { addActivity(userId, { type: 'error', symbol: decision.symbol, message: `DXtrade [conn ${dc.id}] ${dxSymbol}: instrument spec not found on Velotrade — skipped (cannot size safely without contract multiplier).` }); logDxtradeSkip(userId, dc.id, dxSymbol, 'no_instrument_spec', `not tradable on Velotrade (tried: ${indexSymbolVariants(dxSymbol).join(', ')})`); continue; }
            // ── F1: NEVER open a DXtrade position without a stop to attach. dxsca
            // ignores inline SL on the entry; we attach protection separately after
            // the fill (below), so a signal with no stop must not enter at all.
            if (!(Number(stopLoss) > 0)) { addActivity(userId, { type: 'error', symbol: decision.symbol, message: `DXtrade [conn ${dc.id}] ${dxSymbol}: no valid stop loss on the signal — skipped (no naked DXtrade entries).` }); logDxtradeSkip(userId, dc.id, dxSymbol, 'no_stop_loss', `stopLoss=${stopLoss}`); continue; }
            if (dc.use_risk_percent !== false && entryPrice && stopLoss) {
              const balance = extractBalance(await svc.getMetrics(acct).catch(() => null));
              if (balance) {
                // Quote→USD factor so JPY-quoted pairs size correctly (USDJPY was
                // sizing to 199 units — ~155x too small — because the yen stop
                // distance was divided into a USD risk amount as if it were USD).
                // USD-quoted pairs → 1. JPY: for USDJPY the rate IS the entry price;
                // for XXXJPY crosses read the live USDJPY price from the engine's
                // own market data; if unavailable, assume a LOW USDJPY (100) which
                // UNDER-sizes — the safe direction.
                let _q2usd = 1;
                if (dxSymbol.toUpperCase().endsWith('JPY')) {
                  const _mkt = (state as any)._lastMarketAnalysis || {};
                  const _usdjpy = dxSymbol.toUpperCase() === 'USDJPY' ? entryPrice : (Number(_mkt['USDJPY']?.price) || 0);
                  _q2usd = _usdjpy > 0 ? 1 / _usdjpy : 1 / 100;
                }
                const s = computeRiskQuantity({ balance, riskPercent: Number(dc.risk_percent) || 1, entryPrice, stopPrice: stopLoss, instrument: spec, quoteToUsd: _q2usd });
                qty = s.quantity; sizeLabel = ` (risk ${dc.risk_percent}% of $${balance.toLocaleString()})`;
                // ── F3: hard notional backstop. Reject any size whose notional
                // exceeds 50x balance — catches a units/lots or contract-size blowup
                // (e.g. the 33k-unit incident) BEFORE it reaches the broker.
                // Notional in USD: qty × price is quote-currency notional (JPY for
                // USDJPY), so apply the same quote→USD factor used for sizing —
                // otherwise a correct 15k-unit USDJPY order (~$15k) read as ¥2.4M
                // "> 50× a $10k balance" and was falsely blocked (2026-09-17).
                const _notional = qty * (entryPrice || 0) * _q2usd;
                if (balance > 0 && _notional > balance * 50) {
                  addActivity(userId, { type: 'error', symbol: decision.symbol, message: `DXtrade [conn ${dc.id}] ${dxSymbol}: computed qty ${qty} (~$${Math.round(_notional).toLocaleString()} notional) exceeds 50x balance — BLOCKED as a sizing safety cap. Check the instrument contract size.` });
                  logDxtradeSkip(userId, dc.id, dxSymbol, 'notional_cap', `qty=${qty} notional=${Math.round(_notional)} balance=${balance}`);
                  continue;
                }
              }
            }
            // Apply this account's lot multiplier + consistency taper, then snap
            // DOWN to the instrument's quantity increment (B4: a plain round could
            // nudge the qty back off-increment and slightly up).
            const _dxMult = (Number(dc.lot_multiplier) || 1) * _dxConsistencyMult;
            // Effective step, mirroring computeRiskQuantity: Velotrade
            // advertises quantityIncrement 1 for FX but enforces lotSize/100
            // (1000 units). Snapping to the advertised step after a lot
            // multiplier produced off-increment quantities the broker
            // rejected ("order size must be an increment of 1000.00").
            const _dxSpecIncr = Number(spec?.quantityIncrement) > 0 ? Number(spec.quantityIncrement) : 0;
            const _dxLotSize = Number(spec?.lotSize) > 0 ? Number(spec.lotSize) : 0;
            const _dxIsFx = /forex|fx/i.test(String((spec as any)?.type ?? (spec as any)?.assetClass ?? '')) || _dxLotSize >= 1000;
            const _dxIncr = _dxIsFx && _dxLotSize > 0 ? Math.max(_dxSpecIncr, _dxLotSize / 100) : _dxSpecIncr;
            if (qty > 0 && _dxMult !== 1) {
              qty = qty * _dxMult;
              if (_dxIncr > 0) qty = Math.floor(qty / _dxIncr) * _dxIncr;
              qty = Math.max(0, Math.round(qty * 1e8) / 1e8);
              if (_dxConsistencyMult < 1) sizeLabel += ` · consistency ${Math.round(_dxConsistencyMult * 100)}%`;
            }
            if (!(qty > 0)) { addActivity(userId, { type: 'error', symbol: decision.symbol, message: `DXtrade [conn ${dc.id}] ${dxSymbol}: could not risk-size (need balance + stop). Skipped — set a stop or check the symbol exists on Velotrade.` }); logDxtradeSkip(userId, dc.id, dxSymbol, 'zero_qty', `qty=${qty} entry=${entryPrice} stop=${stopLoss} riskPct=${dc.risk_percent}`); continue; }
            // Snapshot this pair/side's existing positions BEFORE ordering.
            // The fill verification below must never mistake a PRE-EXISTING
            // position for this order's fill: it would attach this signal's
            // SL/TP to the old position, log a phantom execution, and — if
            // the stop attach then failed — emergency-close the OLD position
            // while a real fill sat naked. A position counts as our fill
            // only if it is new, or the pre-existing one GREW by the fill.
            const _preDxQty = new Map<string, number>();
            try {
              const _prePoss = await svc.getPositions(acct);
              for (const pp of _prePoss) {
                if (pp.instrument === _dxSymNorm && pp.side === _dxSide && pp.positionId != null) {
                  _preDxQty.set(String(pp.positionId), Number(pp.quantity) || 0);
                }
              }
            } catch { /* best-effort — an empty snapshot keeps the prior behaviour */ }
            // Open with a bare MARKET order (dxsca silently drops inline SL/TP legs).
            let r: any;
            try {
              r = await svc.placeOrder(acct, { instrument: _dxWireSymbol, side: _dxSide, quantity: qty, type: 'MARKET' });
            } catch (oe: any) {
              // Ambiguous outcome: a timeout/network error can mean the
              // broker filled and only the reply was lost. TradeLocker's
              // path resolves this case explicitly; DXtrade's used to just
              // log execution_error, leaving a possible fill naked and
              // untracked. Flag NEEDS_RECONCILE, and only attempt a
              // close-by-symbol when no pre-existing position could be hit.
              let _oeClosed = false;
              if (_preDxQty.size === 0) {
                try { await svc.closePosition(acct, _dxWireSymbol, _dxSide, qty); _oeClosed = true; } catch { /* best-effort */ }
              }
              try {
                const _rcTicket2 = `dx_${acct}_reconcile_${Date.now()}`;
                await storage.createAiTradeResult({ userId, symbol: dxSymbol, direction: _dxSide, entryPrice: entryPrice || 0, exitPrice: 0, stopLoss: stopLoss || 0, takeProfit: takeProfit || 0, aiConfidence: adjustedConfidence || 0, result: 'NEEDS_RECONCILE', profitLoss: 0, source: 'dxtrade', connectionId: dc.id, mt5Ticket: _rcTicket2, notes: `DXtrade order call FAILED ambiguously (${oe?.message ?? oe}) — fill unknown; emergency close ${_oeClosed ? 'sent' : 'not sent'}; verify on Velotrade` } as any);
              } catch { /* record best-effort */ }
              addActivity(userId, { type: 'error', symbol: decision.symbol, message: `🚨 DXtrade [${acct}] ${dxSymbol}: order call failed ambiguously (${oe?.message ?? oe}) — the order MAY have filled. Flagged NEEDS_RECONCILE${_preDxQty.size === 0 ? `; emergency close ${_oeClosed ? 'sent' : 'FAILED'}` : ' (pre-existing position present — no blind close sent)'} — CHECK Velotrade manually.` });
              logDxtradeSkip(userId, dc.id, dxSymbol, 'order_call_ambiguous', String(oe?.message ?? oe));
              continue;
            }
            // ── B1: VERIFY THE FILL — POLL, and NEVER equate "couldn't verify" with
            // "not filled". A filled order that we fail to confirm must not be
            // silently abandoned stopless+untracked. getPositions normalizes the
            // instrument (strips "/", uppercases), so match on _dxSymNorm.
            let _pos: any = null;
            let _verifyError = false;
            for (let _att = 0; _att < 5 && !_pos; _att++) {
              await new Promise(res => setTimeout(res, 1000));
              try {
                const _poss = await svc.getPositions(acct);
                _pos = _poss.find(p => p.instrument === _dxSymNorm && p.side === _dxSide
                  && !(_preDxQty.has(String(p.positionId)) && (Number(p.quantity) || 0) <= (_preDxQty.get(String(p.positionId)) || 0))) || null;
                _verifyError = false; // a clean read (even if empty) clears the error flag
              } catch (ve: any) {
                _verifyError = true; // could NOT read positions this attempt
              }
            }
            if (!_pos) {
              if (_verifyError) {
                // We could not confirm the fill (portfolio read kept failing) — the
                // order MAY have filled. Do NOT abandon it: attempt an emergency
                // close-by-symbol (a no-op if nothing filled) and record a
                // NEEDS_RECONCILE row so a real position can't go untracked/naked.
                let _emClosed = false;
                try { await svc.closePosition(acct, _dxWireSymbol, _dxSide, qty); _emClosed = true; } catch { /* best-effort */ }
                try {
                  const _rcTicket = `dx_${acct}_reconcile_${Date.now()}`;
                  await storage.createAiTradeResult({ userId, symbol: dxSymbol, direction: _dxSide, entryPrice: entryPrice || 0, exitPrice: 0, stopLoss: stopLoss || 0, takeProfit: takeProfit || 0, aiConfidence: adjustedConfidence || 0, result: 'NEEDS_RECONCILE', profitLoss: 0, source: 'dxtrade', connectionId: dc.id, mt5Ticket: _rcTicket, notes: `DXtrade fill UNVERIFIED (broker read failed) — emergency close ${_emClosed ? 'sent' : 'FAILED'}; verify on Velotrade` } as any);
                } catch { /* record best-effort */ }
                addActivity(userId, { type: 'error', symbol: decision.symbol, message: `🚨 DXtrade [${acct}] ${dxSymbol}: could NOT verify fill (broker read failed). Emergency close ${_emClosed ? 'sent' : 'FAILED'} + flagged NEEDS_RECONCILE — CHECK Velotrade manually.` });
                logDxtradeSkip(userId, dc.id, dxSymbol, 'verify_fill_failed', `emergency_close=${_emClosed ? 'sent' : 'FAILED'}`);
              } else if (_preDxQty.size > 0) {
                // Clean read, but no NEW/grown position — and a pre-existing
                // position sits on this pair/side. "Order rejected" and
                // "fill netted into the existing position, quantity not yet
                // updated" are indistinguishable here, and the old blind
                // close-by-symbol would have eaten qty out of the user's
                // EXISTING position. Flag for manual verification instead.
                try {
                  const _rcTicket3 = `dx_${acct}_reconcile_${Date.now()}`;
                  await storage.createAiTradeResult({ userId, symbol: dxSymbol, direction: _dxSide, entryPrice: entryPrice || 0, exitPrice: 0, stopLoss: stopLoss || 0, takeProfit: takeProfit || 0, aiConfidence: adjustedConfidence || 0, result: 'NEEDS_RECONCILE', profitLoss: 0, source: 'dxtrade', connectionId: dc.id, mt5Ticket: _rcTicket3, notes: `DXtrade fill could not be distinguished from a pre-existing ${dxSymbol} position — verify size/protection on Velotrade` } as any);
                } catch { /* record best-effort */ }
                addActivity(userId, { type: 'error', symbol: decision.symbol, message: `⚠️ DXtrade [${acct}] ${dxSymbol}: no new position verified and a pre-existing ${dxSymbol} position exists — fill ambiguous, flagged NEEDS_RECONCILE. CHECK Velotrade manually.` });
                logDxtradeSkip(userId, dc.id, dxSymbol, 'fill_ambiguous_preexisting', `qty=${qty} side=${_dxSide} orderResp=${JSON.stringify(r?.result ?? r).slice(0, 380)}`);
              } else {
                // Confirmed clean empty portfolio → the order genuinely did not fill
                // (or the fill hasn't surfaced within the verify window). Persist the
                // broker's ORDER RESPONSE — it's the single most diagnostic datum for
                // why an executable symbol (e.g. EURUSD) drops here. Also send a
                // best-effort close-by-symbol: a no-op if truly unfilled, but it
                // prevents a late-appearing fill from becoming a naked, untracked
                // position (the verifyError branch already does this).
                let _lateClosed = false;
                try { await svc.closePosition(acct, _dxWireSymbol, _dxSide, qty); _lateClosed = true; } catch { /* no-op if nothing filled */ }
                addActivity(userId, { type: 'error', symbol: decision.symbol, message: `DXtrade [${acct}] ${dxSymbol}: order did NOT fill — no position on the broker (likely rejected). Not recorded. Response: ${JSON.stringify(r?.result ?? r).slice(0, 140)}` });
                logDxtradeSkip(userId, dc.id, dxSymbol, 'no_fill', `qty=${qty} side=${_dxSide} lateClose=${_lateClosed ? 'sent' : 'noop'} orderResp=${JSON.stringify(r?.result ?? r).slice(0, 380)}`);
              }
              continue;
            }
            // ── F1: attach protective SL (+ TP) as real STOP/LIMIT close orders.
            let _prot: { stop?: any; takeProfit?: any; stopError?: string; tpError?: string } = {};
            try { _prot = await svc.modifyProtection(acct, { instrument: _dxWireSymbol, positionSide: _dxSide, quantity: _pos.quantity || qty, stopLoss: stopLoss || undefined, takeProfit: takeProfit || undefined, positionCode: _pos.positionId }); }
            catch (pe: any) { _prot = { stopError: pe?.message || String(pe) }; }
            // B2: only emergency-close when the STOP itself failed (a TP-only failure
            // still leaves the position protected — closing would orphan the resting STOP).
            if (!_prot.stop) {
              try {
                await svc.closePosition(acct, _dxWireSymbol, _dxSide, _pos.quantity || qty, _pos.positionId);
                addActivity(userId, { type: 'error', symbol: decision.symbol, message: `DXtrade [${acct}] ${dxSymbol}: STOP attach FAILED (${_prot.stopError || 'no stop returned'}) — position CLOSED immediately to avoid a naked entry.` });
              } catch (ce: any) {
                addActivity(userId, { type: 'error', symbol: decision.symbol, message: `🚨 DXtrade [${acct}] ${dxSymbol}: STOP attach FAILED and emergency close ALSO failed (${ce?.message}) — MANUAL ACTION NEEDED, position may be naked.` });
              }
              continue;
            }
            if (_prot.tpError) {
              addActivity(userId, { type: 'info', symbol: decision.symbol, message: `DXtrade [${acct}] ${dxSymbol}: stop attached ✓ but take-profit order failed (${_prot.tpError}) — position is protected; TP can be set manually.` });
            }
            addActivity(userId, { type: 'trade_open', symbol: decision.symbol, direction: decision.direction, confidence: adjustedConfidence, message: `TRADE EXECUTED via DXtrade [${acct}]: ${decision.direction} ${dxSymbol} | Qty: ${qty}${sizeLabel} | SL: ${stopLoss} | TP: ${takeProfit || 'N/A'} · protection attached`, details: { dxOrder: r?.result ?? r } });
            // ── Durable open record — now guaranteed a REAL position with a stop.
            try {
              const _dxTicket = `dx_${acct}_${_pos.positionId || r?._sent?.orderCode || Date.now()}`;
              const _dxExisting = await storage.getAiTradeResultByTicket(userId, _dxTicket);
              if (!_dxExisting) {
                await storage.createAiTradeResult({
                  userId,
                  symbol: dxSymbol,
                  direction: _dxSide,
                  entryPrice: entryPrice || _pos.openPrice || 0,
                  exitPrice: 0,
                  stopLoss: stopLoss || 0,
                  takeProfit: takeProfit || 0,
                  aiConfidence: adjustedConfidence || 0,
                  result: 'PENDING',
                  profitLoss: 0,
                  source: 'dxtrade',
                  connectionId: dc.id,
                  mt5Ticket: _dxTicket,
                  notes: `DXtrade open (qty ${qty}) SL ${stopLoss}${takeProfit ? ` TP ${takeProfit}` : ''} — protection attached, awaiting close sync`,
                } as any);
                // DXtrade fills never incremented this counter at all — the only
                // increment site was on the TradeLocker success branch further
                // down. A DXtrade-only user's maxDailyTrades cap therefore never
                // engaged: the gate at the top of this function always read 0
                // regardless of how many DXtrade trades had actually opened today.
                state.tradesOpenedToday++;
                // Arm the shared per-symbol cooldown — it was only ever set
                // on the TradeLocker branch, so a DXtrade-only user could be
                // re-fired on the same pair by the next scan.
                (global as any).recentTrades = (global as any).recentTrades || {};
                (global as any).recentTrades[`last_trade_${userId}_${_dxSymNorm}`] = Date.now();
              }
            } catch (_dxRec: any) {
              console.error('[live-engine] DXtrade open-record failed (non-fatal):', _dxRec?.message ?? _dxRec);
            }
          } catch (dxe: any) {
            addActivity(userId, { type: 'error', symbol: decision.symbol, message: `DXtrade [conn ${dc.id}] execution failed: ${dxe?.message ?? dxe}` });
            logDxtradeSkip(userId, dc.id, dxSymbol, 'execution_error', String(dxe?.message ?? dxe));
          }
        }
      }
    } catch (dxOuter: any) {
      console.error('[live-engine] DXtrade routing error:', dxOuter?.message ?? dxOuter);
      addActivity(userId, { type: 'error', symbol: decision.symbol, message: `DXtrade routing error (no order placed): ${dxOuter?.message ?? dxOuter}` });
      logDxtradeSkip(userId, null, String(decision.symbol), 'routing_error', String(dxOuter?.message ?? dxOuter));
    }

    // ── Multi-account TradeLocker execution ──────────────────────────────
    // Fetch ALL active TradeLocker connections for this user and execute
    // the signal on each in parallel. Partial failures are logged per
    // account without blocking the other accounts.
    const tlConnections = await storage.getUserTradelockerConnections(userId);
    // New entries go only to accounts with Auto-Execute ON (the per-account
    // switch on the Webhooks page). It used to check isActive alone, so the
    // engine traded accounts whose Auto-Execute was off. Position management
    // (stops, closes) still covers every active account.
    const activeTLConnections = tlConnections.filter((c: any) => c.isActive && c.autoExecute);
    if (activeTLConnections.length === 0) {
      addActivity(userId, { type: 'info', symbol: decision.symbol, message: 'No TradeLocker accounts with Auto-Execute on. Signal queued for MT5 EA pickup.' });
      return;
    }

    // Undoes the cooldown reservation below when no order reached the market.
    let _leReleaseCooldown: (() => void) | null = null;
    // ── Live Engine TL Cooldown Gate ─────────────────────────────────────
    // Prevents the live engine from firing the same pair more than once per 4 hours.
    // Shares the same recentTrades map used by the chart-data handler so both
    // paths respect the same cooldown.
    {
      const _leCooldownKey = `last_trade_${userId}_${decision.symbol.toUpperCase().replace('/', '')}`;
      (global as any).recentTrades = (global as any).recentTrades || {};
      const _leLastTime = (global as any).recentTrades[_leCooldownKey];
      const _leNow = Date.now();
      const _leCooldownMs = 240 * 60 * 1000; // 4 hours — matches chart-data default
      if (_leLastTime && (_leNow - _leLastTime) < _leCooldownMs) {
        const _leWaitMin = Math.ceil((_leCooldownMs - (_leNow - _leLastTime)) / 60000);
        addActivity(userId, {
          type: 'info',
          symbol: decision.symbol,
          message: `[Live Engine] TL cooldown active on ${decision.symbol} — ${_leWaitMin}min remaining. Signal skipped.`,
        });
        return;
      }
      // Check daily trade count against maxOpenTrades as a hard daily cap
      const _leDate = new Date().toISOString().slice(0, 10);
      const _leDailyLogs = await storage.getTradelockerTradeLogs(userId, 200);
      const _leFills = _leDailyLogs.filter((t: any) =>
        t.symbol?.toUpperCase().replace('/', '') === decision.symbol.toUpperCase().replace('/', '') &&
        t.action === 'OPEN' &&
        t.status === 'executed' &&
        t.createdAt && new Date(t.createdAt).toISOString().slice(0, 10) === _leDate
      );
      if (config.pairDailyLimitMode === 'fixed') {
        // User-set limit: count SIGNALS (fills within 3 min of each other are
        // one signal fanned out to several accounts).
        const _pairKey = decision.symbol.toUpperCase().replace(/[^A-Z0-9]/g, '');
        const _override = Object.entries(config.pairDailyLimitOverrides || {})
          .find(([k]) => k.toUpperCase().replace(/[^A-Z0-9]/g, '') === _pairKey)?.[1];
        const _limit = Math.max(0, Math.floor(Number(_override ?? config.maxTradesPerPairPerDay ?? 2)));
        const _times = _leFills.map((t: any) => new Date(t.createdAt).getTime()).sort((a: number, b: number) => a - b);
        let _signals = 0, _groupStart = -Infinity;
        for (const ms of _times) { if (ms - _groupStart > 180_000) { _signals++; _groupStart = ms; } }
        if (_signals >= _limit) {
          addActivity(userId, {
            type: 'info',
            symbol: decision.symbol,
            message: `[Live Engine] Pair daily limit reached for ${decision.symbol}: ${_signals}/${_limit} trades today (your fixed limit). No more ${decision.symbol} trades today.`,
          });
          return;
        }
      } else {
        // Count SIGNALS (fills within 3 min = one signal fanned out to several
        // accounts); counting fills let one signal use up the whole day.
        const _aiTimes = _leFills.map((t: any) => new Date(t.createdAt).getTime()).sort((a: number, b: number) => a - b);
        let _leDailyCount = 0, _aiGroupStart = -Infinity;
        for (const ms of _aiTimes) { if (ms - _aiGroupStart > 180_000) { _leDailyCount++; _aiGroupStart = ms; } }
        const _leMaxDaily = config.maxOpenTrades ?? 3;
        if (_leDailyCount >= _leMaxDaily) {
          addActivity(userId, {
            type: 'info',
            symbol: decision.symbol,
            message: `[Live Engine] Daily cap reached for ${decision.symbol}: ${_leDailyCount}/${_leMaxDaily}. No more trades today.`,
          });
          return;
        }
      }
      // Reserve the cooldown slot before executing (prevents race conditions)
      (global as any).recentTrades[_leCooldownKey] = _leNow;
      _leReleaseCooldown = () => {
        if ((global as any).recentTrades[_leCooldownKey] === _leNow) (global as any).recentTrades[_leCooldownKey] = _leLastTime;
      };
    }

    // ── Determine optimal order type for best entry ──────────────────────────
    // market      = fill immediately (momentum/prime setups)
    // stop_entry  = pending trigger above/below current price (breakout confirmation)
    // limit_entry = pending trigger at a better retracement price (pullback entries)
    // Volatile pairs (XAUUSD, BTCUSD, US30, NAS100) always prefer pending orders
    // to avoid chasing fast-moving prices and getting filled at terrible levels.
    const resolvedOrderType = ((): 'market' | 'stop_entry' | 'limit_entry' => {
      // Respect AI-provided orderType if explicit
      if (decision.orderType === 'stop_entry' || decision.orderType === 'limit_entry') return decision.orderType;
      // Immediate urgency or prime entry → fill now (but NOT for volatile pairs — too risky to chase)
      if (!_volCap && (decision.urgency === 'IMMEDIATE' || decision.entryTiming === 'PRIME_ENTRY')) return 'market';
      // AI says wait for pullback → set a limit at the entry price
      if (decision.urgency === 'WAIT_FOR_PULLBACK' || decision.entryTiming === 'WAIT_PULLBACK') return 'limit_entry';
      // Use entry price vs current price to infer type
      if (entryPrice && snap?.lastPrice && snap.lastPrice > 0) {
        const pctGap = Math.abs(entryPrice - snap.lastPrice) / snap.lastPrice;
        if (pctGap > 0.0002) { // more than ~2 pips away
          if (decision.direction === 'BUY') return entryPrice > snap.lastPrice ? 'stop_entry' : 'limit_entry';
          return entryPrice < snap.lastPrice ? 'stop_entry' : 'limit_entry';
        }
      }
      // Volatile pairs with no price gap info → default to limit for better entry
      if (_volCap?.preferPending) return 'limit_entry';
      return 'market';
    })();

    // ── Stale-plan guard (2026-10-22) ─────────────────────────────────────
    // A market order fills at the LIVE price, not the plan's entry. On
    // 2026-10-21 GBPJPY sells were planned at 210.50 (stop 211.20) while price
    // was ~211.88 — the stop sat below price, so TradeLocker refused all 8
    // orders ("SL price is not valid"). Had the stop landed a few pips above
    // price instead, the engine would have opened a near-zero-stop trade.
    // Skip when the stop is on the wrong side of live price, or the plan's
    // entry is more than half the stop distance from it. The snapshot stores
    // `price` (the order-type code above reads `lastPrice`, which is never set).
    {
      const _livePx = Number((snap as any)?.price ?? (snap as any)?.lastPrice) || 0;
      const _slD = entryPrice && stopLoss ? Math.abs(entryPrice - stopLoss) : 0;
      if (resolvedOrderType === 'market' && _livePx > 0 && entryPrice && stopLoss && _slD > 0) {
        const _isBuy = String(decision.direction).toUpperCase() === 'BUY';
        const _wrongSide = _isBuy ? stopLoss >= _livePx : stopLoss <= _livePx;
        const _gap = Math.abs(entryPrice - _livePx);
        if (_wrongSide || _gap > _slD * 0.5) {
          const _dp = _livePx >= 100 ? 3 : 5;
          const _why = _wrongSide
            ? `the stop (${stopLoss}) is ${_isBuy ? 'above' : 'below'} the live price (${_livePx.toFixed(_dp)}) — the broker would refuse it`
            : `the plan's entry (${entryPrice}) is ${(_gap / _slD).toFixed(1)}× the stop distance away from the live price (${_livePx.toFixed(_dp)})`;
          addActivity(userId, { type: 'info', symbol: decision.symbol, message: `⏭️ ${decision.symbol} ${decision.direction} skipped — plan is stale: ${_why}. Waiting for a fresh plan at the current price.` });
          logGuard(userId, 'stale_entry_skip', decision.symbol, `${decision.direction}: ${_why}`, { entryPrice, stopLoss, takeProfit, livePrice: _livePx });
          recordBlockedTrade(userId, 'stale_entry_skip', decision.symbol, { direction: decision.direction, entryPrice, stopLoss, takeProfit, confidence: decision.confidence, model: decision.fxModel || decision.model, setup: decision.setup }, _why);
          if (_leReleaseCooldown) _leReleaseCooldown();
          return;
        }
      }
    }

    // Set just before orders go out: an exception BEFORE that point means no
    // order can exist, so the 4h cooldown reserved above is given back.
    let _ordersSent = false;
    try {
      const signalLog = await storage.createMt5SignalLog({
        userId,
        symbol: decision.symbol,
        direction: decision.direction,
        action: 'OPEN',
        volume: lotSize,
        entryPrice: entryPrice || null,
        stopLoss: stopLoss || null,
        takeProfit: takeProfit || null,
        confidence: adjustedConfidence,
        source: 'vedd_live_engine',
      });

      // Record the H1/H4 structure + Wyckoff read at entry (2026-10-23) so
      // their value can be measured on live results, not only in replays.
      // Join to trades via signal_log_id / symbol / time. Never blocks.
      void (async () => {
        try {
          const { pool: _ep } = await import('../db');
          await _ep.query(`CREATE TABLE IF NOT EXISTS fx_entry_context (
            id serial PRIMARY KEY, user_id int NOT NULL, signal_log_id int, symbol text, direction text,
            h1_trend text, h1_bos text, h1_wyckoff text, h4_trend text, h4_bos text, h4_wyckoff text, h4_pd text,
            created_at timestamptz NOT NULL DEFAULT now())`);
          const { h1: _h1, h4: _h4 } = mtfStack(state, decision.symbol);
          const _b = (x: any) => (x?.bosChoch?.detected ? `${x.bosChoch.type} ${x.bosChoch.direction}` : null);
          const _w = (x: any) => (x?.wyckoff?.detected ? `${x.wyckoff.phase}${x.wyckoff.stage ? '/' + x.wyckoff.stage : ''}` : null);
          await _ep.query(
            `INSERT INTO fx_entry_context (user_id, signal_log_id, symbol, direction, h1_trend, h1_bos, h1_wyckoff, h4_trend, h4_bos, h4_wyckoff, h4_pd)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
            [userId, (signalLog as any)?.id ?? null, decision.symbol, decision.direction,
             _h1?.trend ?? null, _b(_h1), _w(_h1), _h4?.trend ?? null, _b(_h4), _w(_h4), _h4?.premiumDiscount?.zone ?? null],
          );
        } catch (e: any) { console.warn('[entry-context] record failed (non-fatal):', e?.message || e); }
      })();

      // Execute on ALL active accounts in parallel
      _ordersSent = true;
      const openResults = await Promise.allSettled(
        activeTLConnections.map(async (tlConn: any, _tlIdx: number) => {
          // Stagger the per-account order POSTs instead of firing them all in the
          // same instant. Observed live (signal 2903, 07:03): the simultaneous
          // burst of 4 orders (+ their auth/instrument lookups) tripped Cloudflare's
          // per-IP rate limit on demo.tradelocker.com (Error 1015 "banned you
          // temporarily") — account 1 filled, accounts 2-4 all failed the same
          // second. ~400ms apart keeps the fan-out under the edge's burst threshold
          // while the whole spread still completes in ~1.2s.
          if (_tlIdx > 0) await new Promise(r => setTimeout(r, _tlIdx * 400));
          // Proportional copying: each TL account gets a lot scaled to its own value
          // relative to the reference (MT5/primary) account balance.
          // Live-fetches the TL account's balance+equity (cached 60s) so sizing
          // ALWAYS has a real value — no more silent fallback to exact MT5 lot.
          const _tlVal      = await getTLAccountValue(userId, tlConn);
          const _tlAcctBal  = _tlVal.balance > 0 ? _tlVal.balance : null;
          const _tlAcctEq   = _tlVal.equity > 0 ? _tlVal.equity : _tlAcctBal; // equity preferred for sizing base
          const _refBal     = config.accountBalance || 0;

          // ── Per-connection prop-firm consistency gate ─────────────────────
          // Each prop account enforces its OWN max-single-day-%-of-total rule via
          // the durable prop_firm_daily_pnl ledger (matches the chart-data path +
          // the options/futures engines). Hard-block this connection when today
          // already breaches its cap; taper its lot as it approaches. Other
          // connections are unaffected — the rule is per account.
          let _consistencyMult = 1;
          if ((tlConn as any).consistencyEnabled !== false) {
            try {
              const { getConsistencyStatus } = await import('./prop-firm-consistency');
              const _cs = await getConsistencyStatus(tlConn.id, 'tradelocker', (tlConn as any).consistencyThresholdPct, (tlConn as any).consistencyEnabled !== false);
              if (_cs.hardBlocked) {
                addActivity(userId, { type: 'info', symbol: decision.symbol, message: `⚖️ ${tlConn.accountId || 'TL#' + tlConn.id}: consistency block — ${_cs.guidance}` });
                // Durable copy: the activity feed is in-memory only, so on
                // 2026-10-21 account 35's skips left no trace to explain them.
                logGuard(userId, 'consistency_block', decision.symbol, `TL ${tlConn.accountId || tlConn.id}: ${_cs.guidance}`);
                return { tlConn, tradeResult: { success: false, error: 'consistency hard-block' }, acctLot: 0, acctSizeLabel: '', consistencyBlocked: true };
              }
              _consistencyMult = _cs.sizeMultiplier;
            } catch (e: any) {
              // Fail closed — an unreadable rule is not a passed rule.
              addActivity(userId, { type: 'info', symbol: decision.symbol, message: `⚖️ ${tlConn.accountId || 'TL#' + tlConn.id}: consistency check errored — account skipped (${e?.message ?? 'unknown'})` });
              return { tlConn, tradeResult: { success: false, error: 'consistency check errored' }, acctLot: 0, acctSizeLabel: '', consistencyBlocked: true };
            }
          }

          let acctLot: number;
          let _stopSized = false; // lot computed from stop distance (risk-%)
          let acctSizeLabel = '';
          // Read risk settings from DB column (persists across redeploys) with JSON sidecar fallback
          const _dbRisk = { useRiskPercent: tlConn.useRiskPercent ?? false, riskPercent: tlConn.riskPercent ?? 1.0 };
          const _jsonRisk = getTLRisk(tlConn.id);
          // DB takes precedence; sidecar only wins if DB column is still at default AND sidecar was explicitly set
          const _risk = (_dbRisk.useRiskPercent || _dbRisk.riskPercent !== 1.0) ? _dbRisk : _jsonRisk;
          const _slDist = (entryPrice && stopLoss) ? Math.abs(entryPrice - stopLoss) : 0;

          const _pipSize  = getPipSize(decision.symbol);
          const _pipValue = getPipValue(decision.symbol);
          const _slPips   = (_slDist > 0 && _pipSize > 0) ? _slDist / _pipSize : 0;

          if (_risk.useRiskPercent && _tlAcctEq && _tlAcctEq > 0) {
            // Risk-% sizing: size THIS account's lot so a stop-out loses riskPercent of its equity.
            //   lots = (equity × risk%) / (slPips × pipValuePerLot)
            // Each account is sized independently — $100K @ 1% ≠ same lot as $400K @ 1%.
            const riskUsd = _tlAcctEq * (_risk.riskPercent / 100);
            if (_slPips > 0 && _pipValue > 0) {
              acctLot = Math.max(0.01, Math.round((riskUsd / (_slPips * _pipValue)) * 100) / 100);
              _stopSized = true;
              acctSizeLabel = ` (risk ${_risk.riskPercent}% of $${_tlAcctEq.toLocaleString()} = ${_slPips.toFixed(0)}pip SL)`;
            } else if (_pipValue > 0) {
              // No SL distance — use conservative 20-pip equivalent so sizing stays proportional
              acctLot = Math.max(0.01, Math.round((riskUsd / (20 * _pipValue)) * 100) / 100);
              acctSizeLabel = ` (risk ${_risk.riskPercent}% of $${_tlAcctEq.toLocaleString()} — default 20pip SL)`;
            } else if (_refBal > 0) {
              // pip value unavailable — fall to proportional ratio
              const ratio = _tlAcctEq / _refBal;
              acctLot = Math.max(0.01, Math.round(lotSize * ratio * 100) / 100);
              acctSizeLabel = ` (risk% fallback→proportional ${ratio.toFixed(2)}×)`;
            } else {
              acctLot = Math.max(0.01, Math.round(lotSize * 100) / 100);
              acctSizeLabel = ` (risk% — no SL or reference balance, copying MT5 lot)`;
            }
          } else if (config.copyMode === 'proportional' && _tlAcctEq && _tlAcctEq > 0 && _refBal > 0) {
            // Scale lot proportionally by the TL account's equity vs the engine reference:
            // $400k account copying a $100k engine → 4× the lot (same % risk on both).
            const ratio = _tlAcctEq / _refBal;
            acctLot = Math.max(0.01, Math.round(lotSize * ratio * 100) / 100);
            acctSizeLabel = ` (proportional ${ratio.toFixed(2)}× — $${_tlAcctEq.toLocaleString()}/$${_refBal.toLocaleString()})`;
          } else if (config.copyMode === 'proportional' && _tlAcctEq && _tlAcctEq > 0 && _refBal <= 0 && _slPips > 0 && _pipValue > 0) {
            // Proportional mode but no reference balance configured — auto-size using 1% risk on this account
            const autoRiskPct = _risk.riskPercent > 0 ? _risk.riskPercent : 1.0;
            const riskUsd = _tlAcctEq * (autoRiskPct / 100);
            acctLot = Math.max(0.01, Math.round((riskUsd / (_slPips * _pipValue)) * 100) / 100);
            _stopSized = true;
            acctSizeLabel = ` (⚠️ auto ${autoRiskPct}% risk of $${_tlAcctEq.toLocaleString()} — set Reference Balance to enable proportional copy)`;
          } else {
            // Fall back to manual lotMultiplier (or 1.0 if not set)
            const acctMult = typeof tlConn.lotMultiplier === 'number' && tlConn.lotMultiplier > 0
              ? tlConn.lotMultiplier : 1.0;
            acctLot = Math.max(0.01, Math.round(lotSize * acctMult * 100) / 100);
            acctSizeLabel = _refBal <= 0
              ? ` (⚠️ multiplier ${acctMult}× — enable Risk% mode or set engine Reference Balance for auto-sizing)`
              : ` (⚠️ multiplier ${acctMult}× — TL account value unavailable, could not size proportionally)`;
          }

          // Stop-sized (risk-%) lots don't derive from lotSize, so apply the
          // multipliers here — BEFORE the caps — and never upsize them: the
          // account's risk-% is the user's explicit risk statement.
          if (_stopSized) {
            const _lw = Number((decision as any)._lotScaleWeekend);
            if (_lw > 0 && _lw < 1) acctLot = Math.max(0.01, Math.floor(acctLot * _lw * 100) / 100);
            const _sm = Number((decision as any)._sizeMult);
            if (_sm > 0 && _sm < 1) acctLot = Math.max(0.01, Math.floor(acctLot * _sm * 100) / 100);
          }
          // Goal pace lot modes (per account). Trim applies to every account;
          // the boost only where this account has NO consistency rule, and is
          // re-capped so a stop-out never loses more than maxRiskPerTradePct.
          {
            const _pd = Number((decision as any)._paceDown) || 1;
            if (_pd < 1) { acctLot = Math.max(0.01, Math.floor(acctLot * _pd * 100) / 100); acctSizeLabel += ` · goal lock-in ${_pd}×`; }
            const _pu = Number((decision as any)._paceUp) || 1;
            if (_pu > 1 && (tlConn as any).consistencyEnabled === false) {
              let _boosted = Math.round(acctLot * _pu * 100) / 100;
              const _maxPct = Number(config.maxRiskPerTradePct) || 2;
              if (_tlAcctEq && _tlAcctEq > 0 && _slPips > 0 && _pipValue > 0) {
                const _capLot = Math.floor(((_tlAcctEq * _maxPct / 100) / (_slPips * _pipValue)) * 100) / 100;
                if (_capLot > 0) _boosted = Math.min(_boosted, Math.max(acctLot, _capLot));
              } else {
                _boosted = acctLot; // can't prove the risk — no boost
              }
              if (_boosted > acctLot) {
                logGuard(userId, 'goal_pace_boost', decision.symbol, `TL ${tlConn.accountId || tlConn.id}: ${acctLot} → ${_boosted} (×${_pu.toFixed(2)}, cap ${_maxPct}% risk, no consistency rule)`);
                acctSizeLabel += ` · goal boost ×${(_boosted / acctLot).toFixed(2)}`;
                acctLot = _boosted;
              }
            }
          }
          // Still respect volatile pair hard cap per account
          if (_volCap && acctLot > _volCap.hardMaxLot) { logGuard(userId, 'size_cap', decision.symbol, `TL ${tlConn.accountId}: ${acctLot} → volatile cap ${_volCap.hardMaxLot}`); acctLot = _volCap.hardMaxLot; }
          // User's per-pair absolute lot limit applies to every account too.
          {
            const _ph = Number((config.pairLotOverrides || {})[decision.symbol]) || 0;
            if (_ph > 0 && acctLot > _ph) { logGuard(userId, 'size_cap', decision.symbol, `TL ${tlConn.accountId}: ${acctLot} → pair limit ${_ph}`); acctLot = _ph; }
          }
          // The engine's own lot ceilings used to apply only to the MT5 lot;
          // risk-% / proportional TradeLocker sizing bypassed them.
          {
            const _ceil = [Number(config.maxLot) || 0, Number((config as any).maxLotSize) || 0].filter((x) => x > 0);
            if (_ceil.length) acctLot = Math.min(acctLot, Math.min(..._ceil));
          }

          // Apply this account's consistency taper (0.25–1×) as it nears its cap.
          if (_consistencyMult < 1) {
            acctLot = Math.max(0.01, Math.round(acctLot * _consistencyMult * 100) / 100);
            acctSizeLabel += ` · consistency ${Math.round(_consistencyMult * 100)}%`;
          }

          let tradeResult = await executeMT5SignalOnTradeLocker(tlConn, {
            action: 'OPEN',
            symbol: decision.symbol,
            direction: decision.direction,
            volume: acctLot,
            entryPrice,
            stopLoss,
            takeProfit,
            orderType: resolvedOrderType,
          });
          // Cloudflare 1015 / HTTP 429 = the broker's EDGE rate-limited this IP —
          // the order never reached the broker, so ONE delayed retry is
          // duplicate-safe. Observed live (signal 2903, 07:03): all accounts fired
          // at once, account 1 filled, the IP got banned, accounts 2-4 all failed
          // the same second. Bounded to a single 8s backoff so a stale entry
          // isn't chased for long; if the ban outlasts it, fail cleanly (logged).
          if (!tradeResult.success && /(^|\D)429(\D|$)|1015|rate.?limit|banned you temporarily/i.test(String(tradeResult.error || ''))) {
            await new Promise(r => setTimeout(r, 8000));
            tradeResult = await executeMT5SignalOnTradeLocker(tlConn, {
              action: 'OPEN',
              symbol: decision.symbol,
              direction: decision.direction,
              volume: acctLot,
              entryPrice,
              stopLoss,
              takeProfit,
              orderType: resolvedOrderType,
            });
          }

          await storage.createTradelockerTradeLog({
            connectionId: tlConn.id,
            userId,
            sourceSignalId: signalLog.id,
            action: 'OPEN',
            symbol: decision.symbol,
            direction: decision.direction,
            volume: (tradeResult as any).volume ?? acctLot, // size actually sent after caps
            entryPrice,
            stopLoss,
            takeProfit,
            tradelockerOrderId: tradeResult.orderId || null,
            status: tradeResult.success ? 'executed' : 'failed',
            errorMessage: tradeResult.error || null,
          });

          return { tlConn, tradeResult, acctLot: (tradeResult as any).volume ?? acctLot, acctSizeLabel };
        })
      );

      // TradeLocker placeOrder reports `status: 'submitted'` on HTTP-200
      // acceptance and the wrapper maps that to success — acceptance is NOT a
      // fill. For a pending order type the position legitimately does not exist
      // yet, and for a market order we should confirm it actually appeared.
      // Previously every accepted order incremented openPositionCount and was
      // announced as "TRADE EXECUTED", so a resting limit that never triggered
      // still consumed a maxOpenTrades slot and reported as a live position.
      const _isPendingType = resolvedOrderType !== 'market';
      const _acceptedConns: any[] = [];

      let anySuccess = false;
      for (const result of openResults) {
        if (result.status === 'fulfilled') {
          const { tlConn, tradeResult, acctLot: executedLot, acctSizeLabel } = result.value;
          const acctLabel = tlConn.email ? `[${tlConn.email}]` : `[Account ${tlConn.id}]`;
          const _tlBal2 = (global as any).tlAccountBalances?.[userId]?.[tlConn.accountId];
          const multLabel = acctSizeLabel
            ? acctSizeLabel
            : config.copyMode === 'proportional' && _tlBal2
            ? ` (proportional $${_tlBal2.toLocaleString()})`
            : (tlConn.lotMultiplier ?? 1) !== 1 ? ` (×${tlConn.lotMultiplier})` : '';
          if (tradeResult.success) {
            anySuccess = true;
            _acceptedConns.push(tlConn);
            addActivity(userId, {
              type: 'trade_open',
              symbol: decision.symbol,
              direction: decision.direction,
              confidence: adjustedConfidence,
              message: `${_isPendingType ? 'ORDER WORKING (not filled yet)' : 'TRADE EXECUTED'} via TradeLocker ${acctLabel}: ${decision.direction} ${decision.symbol} | Type: ${resolvedOrderType.toUpperCase()} | Entry: ${entryPrice || 'market'} | Lot: ${executedLot}${multLabel} | SL: ${stopLoss || 'N/A'} | TP: ${takeProfit || 'N/A'} | Order: ${tradeResult.orderId}`,
              details: { orderId: tradeResult.orderId, lotSize, stopLoss, takeProfit, orderType: resolvedOrderType, confluences: decision.confluences },
            });
          } else {
            addActivity(userId, {
              type: 'error',
              symbol: decision.symbol,
              message: `TradeLocker ${acctLabel} execution failed: ${decision.direction} ${decision.symbol} - ${tradeResult.error}`,
            });
          }
        } else {
          addActivity(userId, {
            type: 'error',
            symbol: decision.symbol,
            message: `TradeLocker execution error on one account: ${result.reason?.message || 'Unknown error'}`,
          });
        }
      }

      // ── Fill verification for MARKET orders ────────────────────────────────
      // Confirm the position actually exists at the broker before counting it as
      // open. A read failure is reported as UNKNOWN, never silently as "filled"
      // or "not filled".
      let _marketFilled = false;
      if (anySuccess && !_isPendingType) {
        const _want = decision.symbol.toUpperCase().replace(/[^A-Z0-9]/g, '');
        for (const tlConn of _acceptedConns) {
          let _found = false, _readFailed = false;
          for (let _a = 0; _a < 3 && !_found; _a++) {
            await new Promise(r => setTimeout(r, 1000));
            try {
              const svc = await getTradeLockerService(tlConn);
              const poss = await svc.getPositionsNormalized();
              _readFailed = false;
              _found = poss.some((p: any) => String(p.symbol || '').toUpperCase().replace(/[^A-Z0-9]/g, '') === _want);
            } catch { _readFailed = true; }
          }
          if (_found) { _marketFilled = true; continue; }
          addActivity(userId, {
            type: 'error',
            symbol: decision.symbol,
            message: _readFailed
              ? `⚠️ TradeLocker [${tlConn.email || tlConn.id}]: order accepted but the position book could NOT be read — fill UNCONFIRMED for ${decision.symbol}. Check the account manually.`
              : `⚠️ TradeLocker [${tlConn.email || tlConn.id}]: order accepted but no ${decision.symbol} position appeared after 3s — it may not have filled. Check the account manually.`,
          });
        }
      }

      if (anySuccess) {
        state.tradesExecuted++;
        state.tradesOpenedToday++;
        if ((decision as any)._btcProfile) {
          try { (await import('./btc-profile')).markBtcEntry(decision.symbol); } catch { /* non-fatal */ }
        }
        // Only a CONFIRMED open position consumes a slot. A working pending
        // order, or a market order whose fill could not be confirmed, does not.
        if (_isPendingType) {
          addActivity(userId, { type: 'info', symbol: decision.symbol, message: `⏳ ${resolvedOrderType.toUpperCase()} order resting at the broker — not counted as an open position until it triggers.` });
        } else if (_marketFilled) {
          state.openPositionCount++;
        }
        // Refresh live TL balance cache so the dashboard reflects the new position immediately
        refreshTlAfterTrade(userId);
        // Mark the queued MT5 signal as already executed so the MT5 EA
        // does NOT pick it up and fire the same trade a second time.
        mt5Signal.status = 'executed';
      } else {
        state.tradesFailed++;
        addActivity(userId, {
          type: 'error',
          symbol: decision.symbol,
          message: `TradeLocker execution failed on all ${activeTLConnections.length} account(s). Signal still available for MT5 EA.`,
        });
        // A failed order used to burn the pair's 4h cooldown, so a valid retry
        // was skipped. Give the slot back — but only when every account gave a
        // definite rejection. A timeout/unknown outcome may still have filled.
        const _ambiguous = openResults.some((r: any) => r.status === 'rejected' ||
          /timeout|timed out|unknown|network|ECONN|socket|5\d\d|<html/i.test(String(r.value?.tradeResult?.error || '')));
        if (!_ambiguous && _leReleaseCooldown) {
          _leReleaseCooldown();
          addActivity(userId, { type: 'info', symbol: decision.symbol, message: `↩️ ${decision.symbol}: no order was placed — 4h cooldown released.` });
        }
      }
    } catch (err: any) {
      state.tradesFailed++;
      addActivity(userId, { type: 'error', symbol: decision.symbol, message: `Execution error: ${err.message}. Signal still available for MT5 EA.` });
      if (!_ordersSent && _leReleaseCooldown) {
        _leReleaseCooldown();
        addActivity(userId, { type: 'info', symbol: decision.symbol, message: `↩️ ${decision.symbol}: failed before any order was sent — 4h cooldown released.` });
      }
    }
  }

  if (decision.action === 'MODIFY_POSITION' || decision.action === 'CLOSE_POSITION') {
    // ── PREMATURE CLOSE GATE ─────────────────────────────────────────────────
    // Blocks the AI from closing a losing position before it has had enough
    // time to develop. Previously the AI was closing negative trades within
    // minutes of opening — then the same trade continued to profit in
    // TradeLocker because the close either failed or wasn't synced.
    //
    // Rule: if the AI wants to FULL_CLOSE a position AND the position is
    // currently in a loss (profit < 0) AND it has been open < 45 minutes,
    // override the action to a MODIFY (SL review only) and log the block.
    if (decision.action === 'CLOSE_POSITION') {
      const openPositions: any[] = await getMergedOpenPositions(userId);
      const pos = openPositions.find((p: any) =>
        String(p.ticket ?? p.id) === String(decision.positionId) ||
        (p.symbol || '').toUpperCase().replace('/', '') === decision.symbol?.toUpperCase().replace('/', '')
      );
      if (pos) {
        const isInLoss = (pos.profit ?? 0) < 0;
        const openTimeSec = pos.openTime ? Math.round(Date.now() / 1000 - Number(pos.openTime)) : null;
        const ageMin = openTimeSec != null ? Math.floor(openTimeSec / 60) : null;
        // Protect good trades from being cut early on TEMPORARY drawdown — a trade
        // that's just briefly underwater needs time to work; the SL caps the risk.
        // Hold for 45 min before allowing a pure-drawdown close. BUT if the setup is
        // structurally INVALID (confirmed reversal / BOS / CHOCH against the trade),
        // cut it immediately regardless of age — that's not a good trade needing time,
        // it's a broken one. So: structural exits pass through; drawdown-panic closes
        // are held the full 45 min.
        const _reason = (decision.reason || '').toLowerCase();
        const _structuralExit = /bos|choch|invalidat|reversal|broke|structure|opposite signal|flip/.test(_reason);
        const MIN_HOLD_BEFORE_FORCE_CLOSE = 45; // minutes — protects good trades that just need time
        if (isInLoss && !_structuralExit && ageMin != null && ageMin < MIN_HOLD_BEFORE_FORCE_CLOSE) {
          addActivity(userId, {
            type: 'info',
            symbol: decision.symbol,
            message: `🛡️ EARLY CLOSE HELD: ${decision.symbol} in loss, only ${ageMin}min old & no structural invalidation — held ${MIN_HOLD_BEFORE_FORCE_CLOSE}min min. (A reversal/BOS/CHOCH reason would allow immediate cut.)`,
          });
          return; // Reject only pure-drawdown early closes; structural exits pass through
        }
      }
    }

    // ── Anti-shakeout: AI full close needs H1/H4 to have turned ───────────
    {
      const _ma = decision.modifyAction || (decision.action === 'CLOSE_POSITION' ? 'full_close' : 'trail_stop');
      const _isFull = (_ma === 'full_close' || decision.action === 'CLOSE_POSITION') && !((parseNum(decision.partialVolume) ?? 0) > 0);
      if (_isFull && process.env.MTF_CLOSE_RULE !== 'off') {
        let _posDir = decision.direction ? String(decision.direction).toUpperCase() : '';
        if (!_posDir) {
          try {
            const _merged = await getMergedOpenPositions(userId, (state as any)._lastMarketAnalysis);
            const _sm = _merged.filter((p: any) => String(p.symbol || '').toUpperCase().replace('/', '') === String(decision.symbol || '').toUpperCase().replace('/', ''));
            const _dirs = new Set(_sm.map((p: any) => String(p.direction || '').toUpperCase()));
            _posDir = _dirs.size === 1 ? Array.from(_dirs)[0] : ''; // hedged + no direction → can't judge the leg
          } catch { /* unknown direction: rule cannot apply */ }
        }
        const _t = _posDir ? htfTurnedAgainst(state, decision.symbol, _posDir) : null;
        if (_t && !_t.turned) {
          addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🛡️ SHAKEOUT HOLD: AI wanted to close ${_posDir} ${decision.symbol} but H1/H4 have not turned (${_t.detail}). Holding; the broker stop still protects it. AI reason: ${String(decision.reason || '').slice(0, 160)}` });
          return;
        }
      }
    }

    state.positionsManaged++;

    const modifyAction = decision.modifyAction || (decision.action === 'CLOSE_POSITION' ? 'full_close' : 'trail_stop');
    const newSL = parseNum(decision.newStopLoss);
    const newTP = parseNum(decision.newTakeProfit);
    const partialVolume = parseNum(decision.partialVolume);

    addActivity(userId, {
      type: 'position_update',
      symbol: decision.symbol,
      confidence: typeof decision.confidence === 'number' ? decision.confidence : 0,
      message: `POSITION MGMT [${modifyAction.toUpperCase()}]: ${decision.symbol} - ${decision.reason}`,
      details: { modifyAction, newStopLoss: newSL, newTakeProfit: newTP, partialVolume, positionId: decision.positionId },
    });

    // Send to MT5 first by adding to pending signals
    const signalAction = decision.action === 'CLOSE_POSITION' ? 'CLOSE' as const : 'MODIFY' as const;
    const mgmtSignal: PendingMT5Signal = {
      id: `mgmt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      timestamp: new Date().toISOString(),
      symbol: decision.symbol,
      direction: decision.direction || 'BUY',
      action: signalAction,
      lotSize: partialVolume || 0,
      entryPrice: null,
      stopLoss: newSL || null,
      takeProfit: newTP || null,
      confidence: typeof decision.confidence === 'number' ? decision.confidence : 0,
      reason: `${modifyAction}: ${decision.reason || ''}`,
      holdTime: '',
      strategy: decision.strategy || 'position_management',
      confluences: decision.confluences || [],
      status: 'pending',
      modifyAction,
      positionId: decision.positionId || null,
    };
    // A decision aimed at a DXtrade position (dx_ ticket) must not also be
    // broadcast to the MT5 queue — the EA can't act on it and the queue
    // entry is pure noise. DX positions are handled by the DX loop below.
    if (!String(decision.positionId || '').startsWith('dx_')) {
      broadcastMT5Signal(userId, mgmtSignal);
    }

    // Then try TradeLocker — execute on ALL active accounts simultaneously
    const tlConnectionsForMgmt = await storage.getUserTradelockerConnections(userId);
    const activeTLForMgmt = tlConnectionsForMgmt.filter((c: any) => c.isActive);
    if (activeTLForMgmt.length > 0) {
      await Promise.allSettled(
        activeTLForMgmt.map(async (tlConn: any) => {
          const acctLabel = tlConn.email ? `[${tlConn.email}]` : `[Account ${tlConn.id}]`;
          try {
            // decision.positionId (when present at all) is resolved from
            // mt5OpenPositions and is an MT5 ticket number — it has no
            // relationship to TradeLocker's own position IDs, which are
            // per-account and assigned independently. Blindly forwarding it
            // here either 404s against a nonexistent TL position or, when
            // the AI's decision never included a positionId in the first
            // place (common — it reasons by symbol, not ticket), hits
            // "Position ID required" on every connected TL account. Resolve
            // THIS account's own matching open position by symbol/direction
            // instead of trusting the MT5-scoped id.
            const svc = await getTradeLockerService(tlConn);
            // A failed position read must not read as "no position": the
            // CLOSE/MODIFY below would silently no-op during a broker read
            // outage, with nothing in the activity feed to say so.
            let _tlMgmtReadErr: any = null;
            const tlPositions = await svc.getPositionsNormalized().catch((e: any) => { _tlMgmtReadErr = e; return [] as any[]; });
            if (_tlMgmtReadErr) {
              addActivity(userId, { type: 'error', symbol: decision.symbol, message: `⚠️ ${acctLabel}: TradeLocker position read failed (${_tlMgmtReadErr?.message || _tlMgmtReadErr}) — management action for ${decision.symbol} NOT applied this pass.` });
              return;
            }
            // The AI often names only the symbol. Defaulting a missing
            // direction to BUY meant a SELL was never found, so it was never
            // closed or trailed. No direction → match either side.
            const matchDir = decision.direction ? String(decision.direction).toUpperCase() : null;
            const _symMatches = tlPositions.filter((p: any) =>
              (p.symbol || '').toUpperCase().replace('/', '') === decision.symbol?.toUpperCase().replace('/', ''));
            if (!matchDir && new Set(_symMatches.map((p: any) => String(p.side || '').toUpperCase())).size > 1) {
              addActivity(userId, { type: 'info', symbol: decision.symbol, message: `⚠️ ${acctLabel}: AI asked to manage ${decision.symbol} without a direction but this account holds both a BUY and a SELL — skipped rather than guess the leg.` });
              return;
            }
            const tlMatch = _symMatches.find((p: any) =>
              !matchDir || (p.side || '').toUpperCase() === (matchDir === 'BUY' ? 'BUY' : 'SELL'));
            if (!tlMatch) {
              // No open position for this symbol on this account — nothing to
              // close/modify here (the trade likely lives on MT5 or a
              // different TL account). Skip silently instead of logging a
              // confusing "position ID required" error for every account.
              return;
            }

            if (signalAction === 'CLOSE' && partialVolume && partialVolume > 0) {
              // TradeLocker's close call takes no quantity: a "partial" closed
              // the WHOLE position and lost the runner (2026-10-19 scan).
              addActivity(userId, { type: 'info', symbol: decision.symbol, message: `✂️ Partial close (${partialVolume}) refused on ${acctLabel}: TradeLocker would close the whole position. Position kept; trail/stop still protect it.` });
              logGuard(userId, 'partial_close_refused', decision.symbol, `${acctLabel} partial ${partialVolume}`);
              return;
            }
            if (signalAction === 'CLOSE') {
              // XAUUSD minimum hold (services/xau-rules.ts): don't let an AI
              // management close book the opening spread on a fresh gold fill.
              const { xauTooYoungToClose } = await import('./xau-rules');
              if (xauTooYoungToClose(decision.symbol, tlMatch.openDate)) {
                addActivity(userId, { type: 'info', symbol: decision.symbol, message: `⏳ AI close held off on ${acctLabel}: ${decision.symbol} is inside the gold/index minimum hold — the broker stop still protects it.` });
                return;
              }
              const tradeResult = await executeMT5SignalOnTradeLocker(tlConn, {
                action: 'CLOSE',
                symbol: decision.symbol,
                direction: decision.direction || 'BUY',
                volume: partialVolume || 0,
                positionId: tlMatch.id,
                closeReason: `AI position management${partialVolume ? ` (partial ${partialVolume})` : ''}: ${String(decision.reason || 'no reason given').slice(0, 300)}`,
                closePnl: (tlMatch as any).unrealizedPl,
              });
              if (tradeResult.success) {
                addActivity(userId, { type: 'trade_close', symbol: decision.symbol, message: `Position CLOSED via TradeLocker ${acctLabel}: ${decision.symbol} - ${decision.reason}` });
                // Refresh live TL balance cache so the dashboard reflects the realised P&L immediately
                refreshTlAfterTrade(userId);
              } else {
                addActivity(userId, { type: 'error', symbol: decision.symbol, message: `CLOSE failed on TradeLocker ${acctLabel}: ${tradeResult.error}` });
              }
            } else if (signalAction === 'MODIFY') {
              // AI stop changes are only accepted when TIGHTER than the current
              // stop and on the correct side of price (2026-10-19 scan).
              let _sl = newSL;
              {
                const _buy = String(tlMatch.side || decision.direction || 'BUY').toUpperCase() === 'BUY';
                // TradeLocker positions report a stop ORDER ID, not a price, so
                // stopLoss was always 0 here and the breathe hold + loosen check
                // never ran (0 stop_hold_breathe events in 14 days; 11-05 GBPJPY
                // stops were tightened at a loss and all 3 accounts stopped out).
                const _stops = await tlKnownStops(userId, String(tlMatch.id));
                const _cur = Number((tlMatch as any).stopLoss) || _stops.latest || 0;
                const _orig = _stops.initial || _cur;
                const _px = Number(state.marketSnapshot?.[decision.symbol]?.price) || 0;
                // Let it breathe: refuse any AI stop TIGHTER than the current one
                // until this account's trade is ≥ STOP_HOLD_UNTIL_R in profit.
                {
                  const _ownE = Number((tlMatch as any).avgPrice) || 0;
                  const _tighter = _sl && _cur > 0 && (_buy ? _sl > _cur : _sl < _cur);
                  // R measured against the ORIGINAL stop, not an already-tightened one.
                  const _h = _tighter ? stopHoldActive(_buy, _ownE, _orig, _px, userId) : { hold: false, rNow: 0 };
                  if (_tighter && _h.hold && isProfitBreakeven(decision.symbol, _buy, _ownE, Number(_sl), _h.rNow)) {
                    logGuard(userId, 'stop_hold_breakeven_allowed', decision.symbol, `AI breakeven ${_sl} allowed on ${acctLabel} — trade in profit at ${_h.rNow.toFixed(2)}R`);
                  } else if (_tighter && _h.hold) {
                    logGuard(userId, 'stop_hold_breathe', decision.symbol, `AI stop ${_sl} held on ${acctLabel} — trade at ${_h.rNow.toFixed(2)}R, stop stays at ${_cur} until +${stopHoldUntilR(userId)}R`);
                    _sl = undefined;
                  }
                }
                // AI breakeven moves (2026-10-22): the AI sends ONE stop level
                // for every account, taken from one account's fill. Account 31's
                // USDJPY filled at 157.083 but got a "breakeven" of 157.055 — a
                // locked-in 3-pip loss — and the move came at ~+10 pips, ~5 min
                // after entry. A stop within 5 pips of THIS account's entry is a
                // breakeven move: refuse it below 1R (min 15 pips) of this
                // account's own profit, else re-anchor to its own entry + 2 pips.
                {
                  const _own = Number((tlMatch as any).avgPrice) || 0;
                  const _pip = getPipSize(decision.symbol);
                  if (_sl && _own > 0 && _pip > 0 && Math.abs(_sl - _own) / _pip <= 5) {
                    const _profitPips = _px > 0 ? (_buy ? _px - _own : _own - _px) / _pip : 0;
                    // No "under 1R" refusal any more (removed 2026-10-23): refusing
                    // the AI's early breakeven let trades run to full stops —
                    // ~−$1,000 on 10-22 PM and ~−$700 on 10-23 (GBPUSD: account
                    // 35, whose move went through, lost $70; 30 + 31 lost $776).
                    // In profit, only re-anchor to THIS account's own fill:
                    // entry + 2 pips if that still sits safely behind price,
                    // else exact entry, else the AI's own level as sent.
                    // In loss, the AI's tighter stop passes unchanged.
                    // Only a stop AT or BEYOND this account's entry (on the
                    // profit side) is a breakeven / lock request. A stop still
                    // on the loss side of entry is the AI tightening while
                    // leaving room — keep its level. 2026-10-30 GBPUSD: AI asked
                    // 1.3390 (below the 1.3393 entry); re-anchoring it to
                    // entry+2 put the stop ~1 pip under price, a 3-pip dip
                    // closed all 3 accounts at ~0, then price ran +12 pips.
                    const _aiIsBreakeven = _buy ? _sl >= _own : _sl <= _own;
                    if (_profitPips > 0 && _aiIsBreakeven) {
                      const _dp = _pip >= 0.01 ? 3 : 5;
                      const _safe = (x: number) => !(_px > 0) || (_buy ? x < _px - 0.5 * _pip : x > _px + 0.5 * _pip);
                      const _pick = [_buy ? _own + 2 * _pip : _own - 2 * _pip, _own]
                        .map((x) => Number(x.toFixed(_dp)))
                        .find(_safe);
                      if (_pick !== undefined && _pick !== _sl) {
                        logGuard(userId, 'breakeven_reanchored', decision.symbol, `AI breakeven ${_sl} → ${_pick} (this account's entry ${_own}${_pick !== _own ? ' + 2 pips' : ''}) on ${acctLabel}`);
                        _sl = _pick;
                      }
                    }
                  }
                }
                if (_sl && _px > 0 && (_buy ? _sl >= _px : _sl <= _px)) { logGuard(userId, 'stop_through_price_refused', decision.symbol, `AI SL ${_sl} vs price ${_px} on ${acctLabel}`); _sl = undefined; }
                if (_sl && _cur > 0 && (_buy ? _sl <= _cur : _sl >= _cur)) { logGuard(userId, 'stop_loosen_refused', decision.symbol, `AI SL ${_sl} looser than ${_cur} on ${acctLabel}`); _sl = undefined; }
              }
              if (!_sl && !newTP) { addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🛡️ ${acctLabel}: AI stop change for ${decision.symbol} refused (would loosen or cross price).` }); return; }
              if (_sl) tlStopLatest.set(`${userId}:${tlMatch.id}`, _sl);
              const tradeResult = await executeMT5SignalOnTradeLocker(tlConn, {
                action: 'MODIFY',
                symbol: decision.symbol,
                direction: decision.direction || 'BUY',
                volume: 0,
                stopLoss: _sl,
                takeProfit: newTP,
                positionId: tlMatch.id,
              });
              if (tradeResult.success) {
                addActivity(userId, { type: 'position_update', symbol: decision.symbol, message: `Position MODIFIED via TradeLocker ${acctLabel}: ${decision.symbol} | New SL: ${newSL || 'N/A'} | New TP: ${newTP || 'N/A'}` });
              } else {
                addActivity(userId, { type: 'error', symbol: decision.symbol, message: `MODIFY failed on TradeLocker ${acctLabel}: ${tradeResult.error}` });
              }
            }
          } catch (err: any) {
            addActivity(userId, { type: 'error', symbol: decision.symbol, message: `Position management error on TradeLocker ${acctLabel}: ${err.message}` });
          }
        })
      );
    }

    // Then DXtrade — the branch that didn't exist: before this, an AI
    // CLOSE/MODIFY decision never reached a DX position at all (the MT5
    // broadcast went nowhere and there was no DX loop). Mirrors the
    // TradeLocker loop: resolve THIS connection's own position by
    // symbol/direction rather than trusting the MT5-scoped positionId.
    const dxConnsForMgmt = await loadDxConnections(userId);
    if (dxConnsForMgmt.length > 0) {
      const { executeSignalOnDxtrade } = await import('../dxtrade');
      await Promise.allSettled(
        dxConnsForMgmt.map(async (dc: any) => {
          const acctLabel = `[DXtrade conn ${dc.id}]`;
          try {
            const { getDxtradeService, decryptApiSecret, extractAccountCode } = await import('../dxtrade');
            const svc = getDxtradeService(dc.host, dc.username, decryptApiSecret(dc.encrypted_password), dc.domain, String(dc.id));
            await svc.ensureLoggedIn();
            const acct = dc.account_code || extractAccountCode(await svc.getAccounts());
            if (!acct) return;
            // getPositions throws DxtradeReadError precisely so a failed
            // read is never mistaken for an empty book — this catch used to
            // defeat that, silently no-op'ing CLOSE/MODIFY during outages.
            let _dxMgmtReadErr: any = null;
            const positions = await svc.getPositions(acct).catch((e: any) => { _dxMgmtReadErr = e; return [] as any[]; });
            if (_dxMgmtReadErr) {
              addActivity(userId, { type: 'error', symbol: decision.symbol, message: `⚠️ ${acctLabel}: DXtrade position read failed (${_dxMgmtReadErr?.message || _dxMgmtReadErr}) — management action for ${decision.symbol} NOT applied this pass.` });
              return;
            }
            const matchDir = decision.direction ? String(decision.direction).toUpperCase() : null;
            const symMatches = positions.filter((p: any) =>
              (p.instrument || '').toUpperCase().replace('/', '') === decision.symbol?.toUpperCase().replace('/', ''));
            if (!matchDir && new Set(symMatches.map((p: any) => String(p.side || '').toUpperCase())).size > 1) {
              addActivity(userId, { type: 'info', symbol: decision.symbol, message: `⚠️ ${acctLabel}: AI asked to manage ${decision.symbol} without a direction but this account holds both a BUY and a SELL — skipped rather than guess the leg.` });
              return;
            }
            const dxMatch = symMatches.find((p: any) => !matchDir || (p.side || '').toUpperCase() === matchDir);
            if (!dxMatch) return; // position lives elsewhere — skip silently like TL

            if (signalAction === 'CLOSE') {
              const { xauTooYoungToClose } = await import('./xau-rules');
              if (xauTooYoungToClose(decision.symbol, dxMatch.openTime)) {
                addActivity(userId, { type: 'info', symbol: decision.symbol, message: `⏳ AI close held off on ${acctLabel}: ${decision.symbol} is inside the gold/index minimum hold — the broker stop still protects it.` });
                return;
              }
              // The AI's partialVolume is denominated in MT5 lots; DXtrade
              // quantities are instrument units. Converting safely needs the
              // instrument multiplier, so — like TradeLocker — a partial is
              // refused rather than mis-sized. Full closes work.
              if (partialVolume && partialVolume > 0) {
                addActivity(userId, { type: 'info', symbol: decision.symbol, message: `✂️ Partial close (${partialVolume}) refused on ${acctLabel}: lot-denominated partials can't be sized safely in DXtrade units yet. Position kept; trail/stop still protect it.` });
                logGuard(userId, 'partial_close_refused', decision.symbol, `${acctLabel} partial ${partialVolume}`);
                return;
              }
              const r = await executeSignalOnDxtrade(dc, {
                action: 'CLOSE',
                symbol: decision.symbol,
                direction: dxMatch.side,
                volume: 0,
                positionCode: dxMatch.positionId,
              });
              if (r.success) {
                addActivity(userId, { type: 'trade_close', symbol: decision.symbol, message: `Position CLOSED via DXtrade ${acctLabel}: ${decision.symbol} - ${decision.reason}` });
              } else {
                addActivity(userId, { type: 'error', symbol: decision.symbol, message: `CLOSE failed on DXtrade ${acctLabel}: ${r.error}` });
              }
            } else if (signalAction === 'MODIFY') {
              // Same guards as the TradeLocker modify: never loosen, never
              // cross price, and let the trade breathe before tightening.
              let _sl = newSL;
              const _buy = String(dxMatch.side || 'BUY').toUpperCase() === 'BUY';
              const _cur = Number(dxMatch.sl) || 0;
              const _px = Number(state.marketSnapshot?.[decision.symbol]?.price) || 0;
              const _entry = Number(dxMatch.openPrice) || 0;
              if (_sl && _cur > 0 && (_buy ? _sl > _cur : _sl < _cur)) {
                const _h = stopHoldActive(_buy, _entry, _cur, _px, userId);
                if (_h.hold && isProfitBreakeven(decision.symbol, _buy, _entry, Number(_sl), _h.rNow)) {
                  logGuard(userId, 'stop_hold_breakeven_allowed', decision.symbol, `AI breakeven ${_sl} allowed on ${acctLabel} — trade in profit at ${_h.rNow.toFixed(2)}R`);
                } else if (_h.hold) {
                  logGuard(userId, 'stop_hold_breathe', decision.symbol, `AI stop ${_sl} held on ${acctLabel} — trade at ${_h.rNow.toFixed(2)}R, stop stays at ${_cur} until +${stopHoldUntilR(userId)}R`);
                  _sl = undefined;
                }
              }
              if (_sl && _px > 0 && (_buy ? _sl >= _px : _sl <= _px)) { logGuard(userId, 'stop_through_price_refused', decision.symbol, `AI SL ${_sl} vs price ${_px} on ${acctLabel}`); _sl = undefined; }
              if (_sl && _cur > 0 && (_buy ? _sl <= _cur : _sl >= _cur)) { logGuard(userId, 'stop_loosen_refused', decision.symbol, `AI SL ${_sl} looser than ${_cur} on ${acctLabel}`); _sl = undefined; }
              if (!_sl && !newTP) {
                addActivity(userId, { type: 'info', symbol: decision.symbol, message: `🛡️ ${acctLabel}: AI stop change for ${decision.symbol} refused (would loosen or cross price).` });
                return;
              }
              const r = await executeSignalOnDxtrade(dc, {
                action: 'MODIFY',
                symbol: decision.symbol,
                direction: dxMatch.side,
                stopLoss: _sl,
                takeProfit: newTP,
                positionCode: dxMatch.positionId,
              });
              if (r.success) {
                addActivity(userId, { type: 'position_update', symbol: decision.symbol, message: `Position MODIFIED via DXtrade ${acctLabel}: ${decision.symbol} | New SL: ${newSL || 'N/A'} | New TP: ${newTP || 'N/A'}` });
              } else {
                addActivity(userId, { type: 'error', symbol: decision.symbol, message: `MODIFY failed on DXtrade ${acctLabel}: ${r.error}` });
              }
            }
          } catch (err: any) {
            addActivity(userId, { type: 'error', symbol: decision.symbol, message: `Position management error on DXtrade ${acctLabel}: ${err.message}` });
          }
        })
      );
    }
  }
}

// ── Self-scheduling scan loop ──────────────────────────────────────────
function scheduleScan(userId: number): void {
  const state = engineStates[userId];
  // bugscan independent heartbeat: watchdog inside timer can't see a dead chain
  if (state && !scanHeartbeatIntervals[userId]) { scanHeartbeatIntervals[userId] = setInterval(()=>{ const st=engineStates[userId]; if(!st||st.status!=='running')return; const last=st.lastScanAt?new Date(st.lastScanAt).getTime():0; if(Date.now()-last>900000 && !st.currentlyScanning){ console.error(`[fx-scan] heartbeat: chain stale user=${userId} last=${st.lastScanAt}, re-arming`); recordProcessError('guardedJob',new Error('fx scan chain stale'),'fx-scan-heartbeat'); scheduleScan(userId);} },300000); (scanHeartbeatIntervals[userId] as any).unref?.(); }
  if (!state || state.status !== 'running') return;
  const interval = getAdaptiveScanInterval(state.config);
  // Crash-hunt hardening (2026-11-16): the re-arm used to sit AFTER the
  // await with no catch — one rejection out of scanMarkets ended this
  // user's scan chain permanently (and, if it wedged currentlyScanning,
  // silently). The re-arm now lives in `finally`; an escaping error is
  // recorded by name on /api/health (processErrors).
  engineTimers[userId] = setTimeout(async () => {
    try {
      // Scan watchdog (Dec 14): one hung scan froze the whole chain for
      // hours (re-arm only ran after completion; activity log showed one
      // scan then silence, repeatedly). Cap the wait: on timeout, clear
      // the wedged flag and reschedule — the hung scan's own finally is
      // harmless, and shadow grading no longer depends on this chain.
      const capMs = Number(process.env.FX_SCAN_CAP_MS) || 300_000;
      let timer: any;
      const scanPromise = scanMarkets(userId);
      // scanMarkets stamps its generation synchronously before its first
      // await, so this reads the generation of the scan just started.
      const watchdogGen = (state as any)._scanGen as number | undefined;
      const capped = await Promise.race([
        scanPromise.then(() => 'done' as const),
        new Promise<'timeout'>(r => { timer = setTimeout(() => r('timeout'), capMs); }),
      ]);
      clearTimeout(timer);
      if (capped === 'timeout') {
        const st = engineStates[userId];
        // Only abandon the scan this watchdog started: bump its generation
        // (making it stale — it will abort before news/AI and its finally
        // cannot clear a newer scan's flag), then clear the flag to reschedule.
        if (st && (st as any)._scanGen === watchdogGen) {
          (st as any)._scanGen = (watchdogGen || 0) + 1;
          st.currentlyScanning = false;
        }
        addActivity(userId, { type: 'error', message: `⏱ Scan watchdog: scan exceeded ${Math.round(capMs / 1000)}s — flag cleared, chain rescheduled (hung scan abandoned).` });
        recordProcessError('guardedJob', new Error(`fx scan exceeded ${capMs}ms cap`), 'fx-engine-scan-watchdog');
      }
      loopTick('fx-engine-scan', `user ${userId}`);
    } catch (err) {
      recordProcessError('guardedJob', err, 'fx-engine-scan');
    } finally {
      scheduleScan(userId); // reschedule after scan completes — even on failure
    }
  }, interval);
}

// ── Sunday Gap Scanner ─────────────────────────────────────────────────
function scheduleGapScanner(userId: number): void {
  const state = engineStates[userId];
  if (!state) return;

  const now = new Date();
  const dayUtc = now.getUTCDay(); // 0=Sun
  const hourUtc = now.getUTCHours();
  const minUtc = now.getUTCMinutes();

  // Calculate ms until next Sunday 22:05 UTC
  let daysUntilSunday = (7 - dayUtc) % 7;
  if (dayUtc === 0 && (hourUtc < 22 || (hourUtc === 22 && minUtc < 5))) daysUntilSunday = 0;
  else if (daysUntilSunday === 0) daysUntilSunday = 7;

  const targetSunday = new Date(now);
  targetSunday.setUTCDate(targetSunday.getUTCDate() + daysUntilSunday);
  targetSunday.setUTCHours(22, 5, 0, 0);
  const msUntilScan = Math.max(1000, targetSunday.getTime() - now.getTime());

  setTimeout(async () => {
    const latestState = engineStates[userId];
    if (!latestState || latestState.status !== 'running') return;
    // Crash-hunt hardening: re-arm in `finally` + record escaping errors,
    // same pattern as scheduleScan above.
    try {
      await runSundayGapScanner(userId);
      loopTick('fx-gap-scanner', `user ${userId}`);
    } catch (err) {
      recordProcessError('guardedJob', err, 'fx-gap-scanner');
    } finally {
      scheduleGapScanner(userId); // reschedule weekly — even on failure
    }
  }, msUntilScan);

  addActivity(userId, {
    type: 'info',
    message: `🌙 Sunday gap scanner scheduled for ${targetSunday.toISOString().slice(0, 16)} UTC (${Math.round(msUntilScan / 3600000)}h away)`,
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// ORB AUTONOMOUS SCAN
// Runs every engine cycle. Detects 9:30 AM real US Eastern opening range
// breakout + retest and fires trades autonomously when SS AI Bot score ≥ 60.
//
// Rules:
//   • Valid window: 9:30 AM – 3:00 PM US Eastern (DST-aware via Intl timeZone)
//   • ORB range = high/low of the 9:30–9:45 AM opening candles
//   • Breakout: full-body 5-min candle close above ORB High (LONG) or below ORB Low (SHORT)
//   • Entry: on the RETEST of the broken level (ORB High → support / ORB Low → resistance),
//     with a 25%-of-range tolerance
//   • Score gate: computeBreakoutScore ≥ 60 required
//   • One trade per pair per day (orbDailyFired)
//   • SL: ORB Low – 10% range (LONG) / ORB High + 10% range (SHORT)
//   • TP1: 2:1 R:R | TP2: 3:1 R:R
// ─────────────────────────────────────────────────────────────────────────────
// Correct DST-aware US Eastern time for a given instant — replaces the old
// "try -4, then -5, whichever lands in the window" guess, which doesn't
// actually determine the real daylight-saving state. That guess could accept
// the wrong offset (e.g. treating true 8:30am EST as 9:30am), shifting the
// whole scan — opening-range candle, breakout window, retest window — by a
// full hour on the wrong side of a DST boundary.
const NY_TIME_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', hour12: false,
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});
export function getNYTime(ts: number): { hour: number; minute: number; dateStr: string } {
  const parts = NY_TIME_FMT.formatToParts(new Date(ts));
  const get = (t: string) => Number(parts.find(p => p.type === t)?.value ?? 0);
  return {
    hour: get('hour') % 24,
    minute: get('minute'),
    dateStr: `${get('year')}-${String(get('month')).padStart(2, '0')}-${String(get('day')).padStart(2, '0')}`,
  };
}

// Broker instrument-name variants per canonical index symbol — used to find the
// right cached MT5 EA chart-data entry (or match a TradeLocker instrument)
// regardless of what name the user's broker/chart actually uses.
export const INDEX_BROKER_ALIASES: Record<string, string[]> = {
  US30: INDEX_SYMBOL_ALIASES.US30.filter(n => n !== 'US30'),
  NAS100: INDEX_SYMBOL_ALIASES.NAS100.filter(n => n !== 'NAS100'),
  US500: INDEX_SYMBOL_ALIASES.US500.filter(n => n !== 'US500'),
};

// Twelve Data doesn't carry raw US index tickers (DJI/SPX/NDX) at all — confirmed
// directly against their own reference API, independent of plan/API key. Feeding
// an ETF proxy (DIA/SPY/QQQ) instead would be wrong too: those trade ~100x below
// the real index level, so any SL/TP computed from them would be nowhere near the
// broker's real price and get caught by the stale-price guard anyway. The only
// source with real, correctly-scaled index price action is the user's own
// connected broker — the MT5 EA's chart-data push, or TradeLocker's own candle
// history — so ORB sources index candles from there instead of Twelve Data.
async function getBrokerIndexCandles(
  userId: number, symbol: string, mt5Tf: 'M5' | 'H1'
): Promise<{ t: number; o: number; h: number; l: number; c: number; v: number }[] | null> {
  // 1. MT5 EA chart-data cache — real broker index candles, already newest-first
  // (see BuildCandlesJson() in the EA: i=0 is the current/most-recent bar).
  const cache = (global as any).mt5ChartDataCache || {};
  // Every name for the same index, resolved through the canonical symbol:
  // the old keyed lookup (INDEX_BROKER_ALIASES[symbol]) returned nothing
  // when the configured pair was itself an alias — a config saying SP500
  // never matched an MT5 chart posting SPX500/US500 candles, so ORB saw
  // no candles and skipped silently. indexSymbolVariants covers the
  // whole family whichever name the config uses.
  const wanted = new Set(
    indexSymbolVariants(symbol).map(s => s.replace(/[^A-Z0-9]/gi, '').toUpperCase())
  );
  const prefix = `mt5_chart_${userId}_`;
  const suffix = `_${mt5Tf}`;
  for (const key of Object.keys(cache)) {
    if (!key.startsWith(prefix) || !key.endsWith(suffix)) continue;
    const symPart = key.slice(prefix.length, key.length - suffix.length);
    if (wanted.has(symPart.replace(/[^A-Z0-9]/gi, '').toUpperCase())) {
      const entry = cache[key];
      if (entry?.candles?.length) return normalizeOrbBarTimes(entry.candles);
    }
  }

  // 2. TradeLocker — real candle history via the platform's own history endpoint.
  // getCandlesticks returns oldest-first; reverse to match the EA's newest-first order.
  try {
    const conns = await storage.getUserTradelockerConnections(userId);
    const active = conns.find((c: any) => c.isActive);
    if (active) {
      const svc = await getTradeLockerService(active);
      const resMinutes = mt5Tf === 'H1' ? 60 : 5;
      const bars = await svc.getCandlesticks(symbol, resMinutes);
      if (bars?.length) return normalizeOrbBarTimes([...bars].reverse());
    }
  } catch (_) { /* no TL connection, or fetch failed — non-fatal, caller just skips */ }

  return null;
}

// OrbCandle's contract is `t` in epoch SECONDS (computeOrbStateFromCandles
// feeds it to getNYTime as c.t * 1000). The MT5 EA already posts seconds and
// getCandlesticks now normalises to seconds at its source, but this is the
// last boundary before the ORB math — normalise by magnitude here too, so a
// future source that hands back milliseconds degrades to a correct range
// instead of a silent "no range today". No-op for seconds input.
function normalizeOrbBarTimes<T extends { t: number }>(bars: T[]): T[] {
  return bars.map(b => {
    if (!b) return b;
    const t = toEpochSeconds(b.t);
    return t > 0 && t !== b.t ? { ...b, t } : b;
  });
}

// ── ORB state (shared: autonomous lane + sniper path) ───────────────────────
// The opening-range computation lives in ONE place so the mechanical
// orb_breakout lane and the sniper / prop_firm_sniper ORB context can never
// disagree about today's range, breakout, or retest. runORBAutonomousScan
// consumes getOrbStateFull below; its firing behavior is unchanged — the
// extraction is verified by scripts/check-sniper-orb.ts, which diffs
// computeOrbStateFromCandles against the original inline lane logic over
// synthetic + randomized candle series.

export interface OrbState {
  orbHigh: number;            // 0 when no valid range yet
  orbLow: number;
  range: number;
  breakoutDir: 'BUY' | 'SELL' | null;
  retestActive: boolean;
  phase: 'no_range' | 'awaiting_breakout' | 'breakout' | 'retest';
  currentPrice: number;
}

type OrbCandle = { t: number; o: number; h: number; l: number; c: number; v: number };

/** Pure ORB state from newest-first M5 candles — the exact math the autonomous lane has always run inline. */
export function computeOrbStateFromCandles(m5BC: OrbCandle[], currentPrice: number, todayKey: string): OrbState {
  // Today's ORB high/low from the 9:30–9:45 AM real NY candles
  let orbHigh = 0, orbLow = 0;
  const orbCandles = m5BC.filter(c => {
    if (!c.t) return false;
    const nyC = getNYTime(c.t * 1000);
    return nyC.dateStr === todayKey && nyC.hour === 9 && nyC.minute >= 30 && nyC.minute < 45;
  });
  if (orbCandles.length > 0) {
    orbHigh = Math.max(...orbCandles.map(c => c.h));
    orbLow  = Math.min(...orbCandles.map(c => c.l));
  }
  if (orbHigh === 0 || orbLow === 0 || orbHigh <= orbLow) {
    return { orbHigh: 0, orbLow: 0, range: 0, breakoutDir: null, retestActive: false, phase: 'no_range', currentPrice };
  }

  const orbRange = orbHigh - orbLow;
  const retestBuffer = orbRange * 0.25; // widened from 0.15 — less strict on how close price must retrace to count as a retest

  // Breakout: any post-9:45 candle (skipping the live one) whose full body
  // closed beyond the range. Candles are newest-first, so the first match is
  // the most recent breakout.
  let breakoutDir: 'BUY' | 'SELL' | null = null;
  const postORBCandles = m5BC.filter(c => {
    if (!c.t) return false;
    const nyC = getNYTime(c.t * 1000);
    return nyC.dateStr === todayKey && (nyC.hour * 60 + nyC.minute) >= 9 * 60 + 45;
  });
  for (const c of postORBCandles.slice(1)) { // skip the most recent (live)
    const bodyHigh = Math.max(c.o, c.c);
    const bodyLow  = Math.min(c.o, c.c);
    if (bodyLow > orbHigh) { breakoutDir = 'BUY'; break; }
    if (bodyHigh < orbLow) { breakoutDir = 'SELL'; break; }
  }
  if (!breakoutDir) {
    return { orbHigh, orbLow, range: orbRange, breakoutDir: null, retestActive: false, phase: 'awaiting_breakout', currentPrice };
  }

  // Retest: current price back near the broken ORB level (±25% of range)
  const isRetestLong = breakoutDir === 'BUY' &&
    currentPrice >= orbHigh - retestBuffer &&
    currentPrice <= orbHigh + retestBuffer;
  const isRetestShort = breakoutDir === 'SELL' &&
    currentPrice >= orbLow - retestBuffer &&
    currentPrice <= orbLow + retestBuffer;
  const retestActive = isRetestLong || isRetestShort;

  return { orbHigh, orbLow, range: orbRange, breakoutDir, retestActive, phase: retestActive ? 'retest' : 'breakout', currentPrice };
}

export interface OrbStateFull extends OrbState {
  m5BC: OrbCandle[];
  h1BC: OrbCandle[];
}

/**
 * Full ORB state for today (NY): window gate + candle fetch, exactly as the
 * autonomous lane has always done it. Null outside the 9:30 AM–3:00 PM ET
 * window or when the candle feed is too thin (<6 M5 bars).
 */
async function getOrbStateFull(userId: number, symbol: string): Promise<OrbStateFull | null> {
  const nowNY = getNYTime(Date.now());
  const nowTotalMins = nowNY.hour * 60 + nowNY.minute;
  if (nowTotalMins < 9 * 60 + 30 || nowTotalMins >= 15 * 60) return null; // outside trading window
  const todayKey = nowNY.dateStr;

  // Fetch M5 (and H1) candles for ORB detection. Indices (US30/NAS100/US500)
  // source from the user's own connected MT5/TradeLocker feed instead of
  // Twelve Data — see getBrokerIndexCandles for why.
  const assetType = marketDataService.detectAssetType(symbol);
  let m5BC: OrbCandle[];
  let h1BC: OrbCandle[];
  let currentPrice: number;

  if (assetType === 'index') {
    const brokerM5 = await getBrokerIndexCandles(userId, symbol, 'M5');
    if (!brokerM5 || brokerM5.length < 6) return null; // no broker candle feed available for this index yet
    m5BC = brokerM5;
    h1BC = (await getBrokerIndexCandles(userId, symbol, 'H1')) || [];
    currentPrice = m5BC[0].c; // newest-first — first element is the most recent bar
  } else {
    const m5Result = await marketDataService.fetchMarketData({
      symbol, assetType, timeframe: '5m', limit: 60,
    });
    if (!m5Result.bars || m5Result.bars.length < 6) return null;

    const h1Result = await marketDataService.fetchMarketData({
      symbol, assetType, timeframe: '1h', limit: 30,
    });

    const m5Bars = m5Result.bars;
    const h1Bars = h1Result.bars || [];
    currentPrice = m5Bars[m5Bars.length - 1].close;

    // Convert bars to BreakoutCandle format (newest-first for breakoutEngine)
    const toBC = (b: any) => ({ o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume ?? 0, t: Math.floor((b.timestamp ?? Date.now()) / 1000) });
    m5BC = [...m5Bars].reverse().map(toBC);
    h1BC = [...h1Bars].reverse().map(toBC);
  }

  return { ...computeOrbStateFromCandles(m5BC, currentPrice, todayKey), m5BC, h1BC };
}

/** Public ORB state for the sniper path (AI prompt context + rules score). */
export async function getOrbState(userId: number, symbol: string): Promise<OrbState | null> {
  const full = await getOrbStateFull(userId, symbol);
  if (!full) return null;
  const { m5BC: _m5, h1BC: _h1, ...state } = full;
  return state;
}

export interface OrbChartData {
  symbol: string;
  candles: OrbCandle[]; // oldest-first, for charting
  state: OrbState;
  fetchedAt: string;
}

// 20s cache: the chart modal polls while open; don't hammer the data feed.
const _orbChartCache = new Map<string, { at: number; data: OrbChartData }>();

/**
 * ORB formation chart data for one symbol: M5 candles + the same ORB state
 * math the autonomous lane runs, but WITHOUT the 9:30 AM–3:00 PM ET window
 * gate — a user tapping a signal card after hours still sees today's
 * formation. Read-only; never affects trading decisions.
 */
export async function getOrbChartData(userId: number, symbol: string): Promise<OrbChartData | null> {
  const key = `${userId}:${symbol}`;
  const hit = _orbChartCache.get(key);
  if (hit && Date.now() - hit.at < 20000) return hit.data;

  const assetType = marketDataService.detectAssetType(symbol);
  let m5BC: OrbCandle[]; // newest-first, as computeOrbStateFromCandles expects
  let currentPrice: number;

  if (assetType === 'index') {
    const brokerM5 = await getBrokerIndexCandles(userId, symbol, 'M5');
    if (!brokerM5 || brokerM5.length < 6) return null;
    m5BC = brokerM5;
    currentPrice = m5BC[0].c;
  } else {
    const m5Result = await marketDataService.fetchMarketData({
      symbol, assetType, timeframe: '5m', limit: 120,
    });
    if (!m5Result.bars || m5Result.bars.length < 6) return null;
    const m5Bars = m5Result.bars;
    currentPrice = m5Bars[m5Bars.length - 1].close;
    const toBC = (b: any) => ({ o: b.open, h: b.high, l: b.low, c: b.close, v: b.volume ?? 0, t: Math.floor((b.timestamp ?? Date.now()) / 1000) });
    m5BC = [...m5Bars].reverse().map(toBC);
  }

  const todayKey = getNYTime(Date.now()).dateStr;
  const state = computeOrbStateFromCandles(m5BC, currentPrice, todayKey);
  const data: OrbChartData = {
    symbol,
    candles: [...m5BC].reverse(),
    state,
    fetchedAt: new Date().toISOString(),
  };
  _orbChartCache.set(key, { at: Date.now(), data });
  return data;
}

// Sniper-ORB master gate: env kill switch + per-engine config toggle.
function sniperOrbEnabled(config: LiveEngineConfig): boolean {
  return process.env.SNIPER_ORB !== 'off' && config.enableSniperORB !== false;
}

// 60s cache so the AI prompt builder and the rules lane share one candle
// fetch per pair per scan instead of doubling market-data calls.
const _sniperOrbCache = new Map<string, { at: number; state: OrbState | null }>();
async function getSniperOrbState(userId: number, symbol: string): Promise<OrbState | null> {
  const key = `${userId}:${symbol}`;
  const hit = _sniperOrbCache.get(key);
  if (hit && Date.now() - hit.at < 60000) return hit.state;
  const state = await getOrbState(userId, symbol).catch(() => null);
  _sniperOrbCache.set(key, { at: Date.now(), state });
  return state;
}

async function runORBAutonomousScan(userId: number): Promise<void> {
  const state = engineStates[userId];
  if (!state) return;
  const config = state.config;
  if (config.enableORBAutonomous === false) return;

  if (!state.orbDailyFired) state.orbDailyFired = {};

  // ── 1. Time gate — 9:30 AM to 3:00 PM real US Eastern time ───────────────
  // Widened from 2:00 PM close to 3:00 PM — the old cutoff dropped valid
  // afternoon retests of a morning breakout that just took longer to come back.
  const nowUTC = new Date();
  const nowNY = getNYTime(nowUTC.getTime());
  const nowTotalMins = nowNY.hour * 60 + nowNY.minute;
  if (nowTotalMins < 9 * 60 + 30 || nowTotalMins >= 15 * 60) return; // outside trading window

  const todayKey = nowNY.dateStr;

  // ── 2. Scan configured pairs ──────────────────────────────────────────────
  for (const symbol of config.pairs) {
    try {
      // Skip if already traded this pair today
      if (state.orbDailyFired[symbol] === todayKey) continue;

      // ── 3–5. ORB range / breakout / retest via the shared helper ────────
      // (getOrbStateFull: same window gate, same candle fetch, same math as
      // this lane has always run inline — see computeOrbStateFromCandles.)
      const orbFull = await getOrbStateFull(userId, symbol);
      if (!orbFull) continue; // candle feed too thin for this pair right now
      const m5BC = orbFull.m5BC;
      const h1BC = orbFull.h1BC;
      const currentPrice = orbFull.currentPrice;
      const orbHigh = orbFull.orbHigh;
      const orbLow = orbFull.orbLow;
      const orbRange = orbFull.range;
      if (orbFull.phase === 'no_range') continue;
      const breakoutDir = orbFull.breakoutDir;
      if (!breakoutDir) continue; // no breakout yet — wait
      if (!orbFull.retestActive) continue; // not at retest yet

      // ── 6. SS AI Bot score gate (≥ 60) ───────────────────────────────────
      // Lowered from 70 — the old threshold was filtering out a lot of
      // otherwise-valid retest setups.
      const scoreResult = await computeBreakoutScore(currentPrice, [], m5BC, [], h1BC, []);
      const aiScore = scoreResult.percentage;
      if (aiScore < 60) {
        addActivity(userId, {
          type: 'info', symbol,
          message: `📊 ORB AUTO [${symbol}]: ${breakoutDir} retest detected but SS AI score ${aiScore}/100 < 60 — skipping`,
        });
        continue;
      }

      // ── 7. Build trade decision ───────────────────────────────────────────
      const direction = breakoutDir;
      const entry     = currentPrice;
      const slDist    = orbRange + orbRange * 0.1; // SL = 10% beyond the ORB range
      const tp1Dist   = slDist * 2;  // 2:1 R:R
      const tp2Dist   = slDist * 3;  // 3:1 R:R
      const sl  = direction === 'BUY' ? orbLow  - orbRange * 0.1 : orbHigh + orbRange * 0.1;
      const tp1 = direction === 'BUY' ? entry + tp1Dist : entry - tp1Dist;
      const tp2 = direction === 'BUY' ? entry + tp2Dist : entry - tp2Dist;

      addActivity(userId, {
        type: 'signal', symbol, direction,
        message: `🚀 ORB AUTO SIGNAL [${symbol}]: ${direction} — retest at ${entry.toFixed(4)} | ORB ${orbLow.toFixed(4)}–${orbHigh.toFixed(4)} | SS AI ${aiScore}/100 | SL ${sl.toFixed(4)} TP1 ${tp1.toFixed(4)}`,
        confidence: aiScore,
        // Structured levels so the feed card can open the formation chart
        // without parsing the message string.
        details: {
          strategy: 'orb_breakout',
          phase: 'retest',
          orbHigh, orbLow, entry, sl, tp1, tp2, aiScore,
        },
      });

      state.orbDailyFired[symbol] = todayKey;
      void persistDailyFired(userId, state);

      await processDecision(userId, {
        action:      'OPEN_TRADE',
        strategy:    'orb_breakout',
        symbol,
        direction,
        confidence:  aiScore,
        entryPrice:  entry,
        stopLoss:    sl,
        takeProfit:  tp1,
        takeProfit2: tp2,
        lotSize:     config.baseLotSize,
        holdTime:    '2-4 hours',
        urgency:     'ENTER_NOW',
        reason:      `ORB Autonomous — ${direction} retest of ${direction === 'BUY' ? `ORB High ${orbHigh.toFixed(4)}` : `ORB Low ${orbLow.toFixed(4)}`} | Range ${(orbRange / getPipSize(symbol)).toFixed(0)} pips | SS AI ${aiScore}/100 | ${scoreResult.summary.split('\n')[0]}`,
        confluences: [
          `ORB range: ${orbLow.toFixed(4)}–${orbHigh.toFixed(4)}`,
          `Breakout direction: ${direction}`,
          `Retest at: ${entry.toFixed(4)}`,
          `SS AI Bot score: ${aiScore}/100`,
          ...scoreResult.strategies.filter(s => s.fired).map(s => s.name),
        ],
      });

    } catch (err: any) {
      addActivity(userId, { type: 'error', symbol, message: `ORB Auto scan error (${symbol}): ${err.message}` });
    }

    await new Promise(r => setTimeout(r, 3000)); // pace between pairs
  }
}

async function runSundayGapScanner(userId: number): Promise<void> {
  const state = engineStates[userId];
  if (!state) return;
  if (!isFxLeader()) return;
  const config = state.config;
  const gapPairs = ['EURUSD', 'GBPUSD', 'USDJPY', 'XAUUSD', 'GBPJPY'].filter(p => config.pairs.includes(p) || config.pairs.length === 0);

  addActivity(userId, { type: 'scan', message: `🌙 Sunday gap scan running for ${gapPairs.join(', ')}` });

  for (const symbol of gapPairs) {
    const fridayClose = state.lastFridayClose[symbol];
    if (!fridayClose) continue;
    try {
      const assetType = marketDataService.detectAssetType(symbol);
      const result = await marketDataService.fetchMarketData({ symbol, assetType, timeframe: '1m', limit: 5 });
      if (!result.bars || result.bars.length === 0) continue;
      const sundayOpen = result.bars[result.bars.length - 1].open;
      const isJPY = symbol.includes('JPY');
      const isGold = symbol === 'XAUUSD';
      const gapPips = Math.abs(sundayOpen - fridayClose) * (isJPY ? 100 : isGold ? 10 : 10000);
      const gapThreshold = isGold ? 30 : 5;
      if (gapPips < gapThreshold) continue;

      const direction: 'BUY' | 'SELL' = sundayOpen < fridayClose ? 'BUY' : 'SELL';
      const gapSize = Math.abs(sundayOpen - fridayClose);
      const tp1 = direction === 'BUY' ? sundayOpen + gapSize * 0.618 : sundayOpen - gapSize * 0.618;
      const tp2 = fridayClose; // 100% fill
      // SL in price distance = pip_count × pipSize (C3 fix: was using raw pips for gold)
      const pipSz = getPipSize(symbol);
      const slPipCount = isGold ? 300 : isJPY ? 20 : 20; // 300 gold pips, 20 pips for forex/JPY
      const slDist = slPipCount * pipSz;
      const sl = direction === 'BUY' ? sundayOpen - slDist : sundayOpen + slDist;
      const confidence = Math.min(88, 72 + gapPips * 0.8);

      addActivity(userId, {
        type: 'info',
        symbol,
        message: `🌙 SUNDAY GAP: ${symbol} opened ${gapPips.toFixed(1)} pips ${sundayOpen > fridayClose ? 'above' : 'below'} Friday close → gap fill ${direction} (confidence: ${confidence.toFixed(0)}%)`,
      });

      await processDecision(userId, {
        action: 'OPEN_TRADE',
        symbol,
        direction,
        confidence,
        strategy: 'sunday_gap',
        entryPrice: sundayOpen,
        stopLoss: sl,
        takeProfit: tp1,
        takeProfit2: tp2,
        reason: `Sunday gap ${gapPips.toFixed(1)} pips — gap fill trade toward Friday close at ${fridayClose}`,
        confluences: ['sunday_gap', 'gap_fill_probability', 'mean_reversion'],
        holdTime: '2-8 hours',
        urgency: 'ENTER_NOW',
      });
    } catch (err: any) {
      addActivity(userId, { type: 'error', symbol, message: `Gap scan error: ${err.message}` });
    }
    await new Promise(r => setTimeout(r, 2000));
  }
}

/**
 * Durable mirror of whether the FX engine is running.
 *
 * The engine's run state lived ONLY in memory (engineStates / engineIntervals)
 * and startLiveEngine's only caller is the authenticated dashboard Start
 * button, so EVERY deploy silently stopped FX trading until someone noticed and
 * clicked Start again. Observed 2026-09-19: the engine had been dead since a
 * restart at 2026-09-18 21:22, with the market open, and nothing surfaced it —
 * the MT5 EA token keeps ticking regardless, so the system still looked alive.
 * The prediction-market engines already persist to engine_run_state and restore
 * on boot; this gives FX the same treatment.
 */
function _persistFxRunState(userId: number, isRunning: boolean): void {
  import('../db').then(({ db }) => {
    import('../../shared/schema').then(({ engineRunState }) => {
      db.insert(engineRunState)
        .values({ userId, engine: 'fx', isRunning, isPaperMode: false })
        .onConflictDoUpdate({
          target: [engineRunState.userId, engineRunState.engine],
          set: { isRunning, updatedAt: new Date() },
        })
        .catch((e: any) => console.error('[VEDD Live Engine] persist run state failed (non-fatal):', e?.message ?? e));
    });
  }).catch(() => { /* non-fatal */ });
}

/**
 * Restart every FX engine that was running when the process died.
 *
 * Deliberately NOT resumed: an engine stopped by emergencyStopEngine (daily
 * loss, drawdown breaker, manual emergency stop) persists isRunning=false, so a
 * breached account stays down across the deploy rather than quietly resuming.
 */
// ─────────────────────────────────────────────────────────────────────────────
// FX leader lock.
//
// Every instance used to restore and run every user's FX engine on boot, so
// during a deploy overlap (or with >1 instance) two processes scanned the same
// signals and both sent orders — 2026-10-08 accounts 32/34 got every order
// twice, ~50s apart. Now exactly one process — the holder of a Postgres
// session-level advisory lock — may scan, manage positions or run the gap
// scanner. Others keep retrying and take over when the holder goes away.
//
// Fail closed: if leadership can't be confirmed, this instance does not trade.
// The held session runs a keepalive query every 30s; a holder whose session has
// been silent for STALE_MS is dead (its container was killed but Postgres kept
// the backend), so its session is terminated to free the lock.
// ─────────────────────────────────────────────────────────────────────────────
const FX_LEADER_LOCK_KEY = 918273646; // distinct from the crypto scanner's 918273645
const FX_LEADER_STALE_MS = 3 * 60 * 1000;
let _fxLeaderClient: any = null;
let _fxIsLeader = false;
let _fxLeaderLoop: ReturnType<typeof setInterval> | null = null;

/**
 * Entry point for FX Model 1 / Model 2 live trades (fx-models.ts). Goes
 * through processDecision like every other engine signal, so all gates,
 * caps, the risk guard and logging apply. Requires the engine to be running.
 */
export async function submitFxModelTrade(userId: number, t: {
  model: 'M1' | 'M2'; symbol: string; direction: string; confidence: number;
  entryPrice: number; stopLoss: number; takeProfit: number; reason: string;
}): Promise<boolean> {
  const state = engineStates[userId];
  if (!state || state.status !== 'running' || !isFxLeader()) return false;
  const _before = state.tradesExecuted;
  addActivity(userId, { type: 'signal', symbol: t.symbol, direction: t.direction, confidence: t.confidence, message: `🧠 ${t.model === 'M1' ? 'Model 1 · Range' : 'Model 2 · Trend'} LIVE idea: ${t.direction} ${t.symbol} @ ${t.entryPrice} SL ${t.stopLoss} TP ${t.takeProfit} — ${t.reason}` });
  await processDecision(userId, {
    action: 'OPEN_TRADE',
    strategy: t.model === 'M1' ? 'fx_model_m1_range' : 'fx_model_m2_trend',
    fxModel: t.model,
    symbol: t.symbol,
    direction: t.direction,
    confidence: t.confidence,
    entryPrice: t.entryPrice,
    stopLoss: t.stopLoss,
    takeProfit: t.takeProfit,
    lotSize: state.config.baseLotSize,
    holdTime: t.model === 'M1' ? '30m-3h' : '2-8 hours',
    urgency: 'ENTER_NOW',
    reason: t.reason,
    confluences: [t.reason],
  });
  return state.tradesExecuted > _before; // processDecision bumps it only on a fill
}

export function isFxLeader(): boolean {
  if (process.env.FX_LEADER_LOCK_DISABLED === 'true') return true;
  return _fxIsLeader;
}

function _dropFxLeadership(reason: string) {
  if (_fxIsLeader) console.error(`[FX leader] lost leadership: ${reason}`);
  _fxIsLeader = false;
  try { _fxLeaderClient?.release(true); } catch { /* already gone */ }
  _fxLeaderClient = null;
}

async function _breakStaleFxLeader(pool: any): Promise<void> {
  try {
    const { rows } = await pool.query(
      `SELECT a.pid, round(extract(epoch from now()-a.state_change)) idle_s
         FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
        WHERE l.locktype='advisory' AND l.objid=$1 AND l.granted
          AND a.pid <> pg_backend_pid()
          AND a.state_change < now() - ($2::int * interval '1 millisecond')`,
      [FX_LEADER_LOCK_KEY, FX_LEADER_STALE_MS],
    );
    for (const r of rows) {
      console.error(`[FX leader] lock holder pid ${r.pid} silent for ${r.idle_s}s (keepalive is 30s) — its process is gone; terminating that session.`);
      await pool.query(`SELECT pg_terminate_backend($1)`, [r.pid]);
    }
  } catch (e: any) {
    console.error('[FX leader] stale-holder check failed:', e?.message);
  }
}

async function _fxLeaderTick(): Promise<void> {
  if (process.env.FX_LEADER_LOCK_DISABLED === 'true') return;
  const { pool } = await import('../db');
  if (_fxIsLeader && _fxLeaderClient) {
    try { await _fxLeaderClient.query('SELECT 1'); } // keepalive — refreshes state_change
    catch (e: any) { _dropFxLeadership(`keepalive failed (${e?.message})`); }
    return;
  }
  let client: any = null;
  try {
    client = await pool.connect();
    const r = await client.query('SELECT pg_try_advisory_lock($1) AS locked', [FX_LEADER_LOCK_KEY]);
    if (r.rows?.[0]?.locked === true) {
      client.on?.('error', (e: any) => _dropFxLeadership(`session error (${e?.message})`));
      _fxLeaderClient = client;
      _fxIsLeader = true;
      console.log(`[FX leader] this instance is now the FX engine leader (pid ${process.pid}).`);
      await _restoreFxEnginesNotRunningHere();
      return;
    }
    client.release();
    await _breakStaleFxLeader(pool);
  } catch (e: any) {
    try { client?.release(true); } catch { /* ignore */ }
    console.error('[FX leader] lock check failed — not trading from this instance (fail-closed):', e?.message);
  }
}

/** Boot hook: start contending for leadership; retries every 30s. */
export async function startFxLeaderElection(): Promise<void> {
  if (_fxLeaderLoop) return;
  await _fxLeaderTick();
  _fxLeaderLoop = setInterval(() => { void _fxLeaderTick(); }, 30_000);
}

async function _restoreFxEnginesNotRunningHere(): Promise<void> {
  try {
    const { db } = await import('../db');
    const { engineRunState } = await import('../../shared/schema');
    const { eq, and } = await import('drizzle-orm');
    const rows = await db.select().from(engineRunState)
      .where(and(eq(engineRunState.engine, 'fx'), eq(engineRunState.isRunning, true)));
    for (const row of rows) {
      if (engineStates[row.userId]?.status === 'running') continue;
      try { startLiveEngine(row.userId, undefined); console.log(`[FX leader] restored FX engine for user ${row.userId}.`); }
      catch (e: any) { console.error(`[FX leader] restore failed for user ${row.userId}:`, e?.message ?? e); }
    }
  } catch (e: any) {
    console.error('[FX leader] restore on takeover failed:', e?.message ?? e);
  }
}

export async function restoreFxEngineStateFromDb(): Promise<void> {
  try {
    const { db } = await import('../db');
    const { engineRunState } = await import('../../shared/schema');
    const { eq, and } = await import('drizzle-orm');
    const rows = await db.select().from(engineRunState)
      .where(and(eq(engineRunState.engine, 'fx'), eq(engineRunState.isRunning, true)));
    if (!rows.length) {
      console.log('[VEDD Live Engine] No FX engines were running before restart — nothing to restore.');
      return;
    }
    for (const row of rows) {
      try {
        // startLiveEngine merges persistedConfigOverrides (already hydrated by
        // hydratePersistedEngineConfigs on boot), so the user's saved pairs,
        // risk and strategy come back with it.
        startLiveEngine(row.userId, undefined);
        console.log(`[VEDD Live Engine] Restored running FX engine for user ${row.userId} after restart.`);
      } catch (e: any) {
        console.error(`[VEDD Live Engine] failed to restore FX engine for user ${row.userId}:`, e?.message ?? e);
      }
    }
  } catch (e: any) {
    console.error('[VEDD Live Engine] FX run-state restore failed (non-fatal):', e?.message ?? e);
  }
}

export function startLiveEngine(userId: number, config?: Partial<LiveEngineConfig>): EngineState {
  if (engineIntervals[userId]) {
    clearInterval(engineIntervals[userId]);
    delete engineIntervals[userId];
  }
  if (engineTimers[userId]) {
    clearTimeout(engineTimers[userId]);
    delete engineTimers[userId];
  }

  const fullConfig = { ...getDefaultConfig(userId), ...(config || {}) };
  persistEngineConfig(userId, fullConfig);

  const weekKey = `${userId}_${tradingWeekStartISO()}`;
  const cachedTracker = goalTrackerCache[weekKey];
  const restoredTracker = cachedTracker
    ? { ...cachedTracker, weeklyTarget: fullConfig.weeklyProfitTarget || cachedTracker.weeklyTarget }
    : createGoalTracker(fullConfig);

  // Initialise strategy performance weights for all 16 strategies
  const initWeights: Record<string, number> = Object.fromEntries(ALL_STRATEGY_KEYS.map(k => [k, 1.0]));

  engineStates[userId] = {
    status: 'running',
    startedAt: new Date().toISOString(),
    config: fullConfig,
    scanCount: 0,
    signalsGenerated: 0,
    tradesExecuted: 0,
    tradesFailed: 0,
    tradesOpenedToday: 0,
    tradesOpenedTodayDate: new Date().toISOString().slice(0, 10),
    positionsManaged: 0,
    lastScanAt: null,
    lastSignalAt: null,
    currentlyScanning: false,
    activityLog: [],
    openPositionCount: 0,
    pnlSession: restoredTracker.currentProfit,
    marketSnapshot: {},
    goalTracker: restoredTracker,
    modelLocked: false,
    asiaRangeHigh: {},
    asiaRangeLow: {},
    asiaRangeDate: null,
    lastHighImpactNewsAt: null,
    // Acceleration feature state
    strategyPerformanceWeights: initWeights,
    openPyramidPositions: {},
    sessionHighWatermark: 0,
    drawdownShieldActive: false,
    lastFridayClose: {},
    lastIndicatorSnapshot: {},
    lastTriggerAt: {},
    pnlToday: 0,
    dailyLossHalted: false,
    dailyLossHaltedAt: null,
    dailyProfitHalted: false,
    dailyProfitHaltedAt: null,
    challengeDailyPnL: {},
    sessionFilterBlocked: false,
    tradesSinceLastLearn: 0,
    positionTrailState: {},
    aiResponseCache: {},
    htfBiasCache: {},
    pairDirectionLock: {},
    compositeLastFiredAt: {},
    orbDailyFired: {},
    strategyDailyFired: {},
    mindState: {
      sessionWins: 0,
      sessionLosses: 0,
      sessionConsecutiveLosses: 0,
      sessionConsecutiveWins: 0,
      sessionWinRate: 0.5,
      coolOffUntil: 0,
      adaptedConfidenceFloor: fullConfig.minConfidence || 70,
      softBlockedPairs: {},
      blockedStrategies: new Set<string>(),
      pairSessionWins: {},
      pairSessionLosses: {},
      hourlyPnL: {},
      lastAdaptedAt: null,
      adaptationLog: [],
    },
  };

  const adaptiveInterval = getAdaptiveScanInterval(fullConfig);
  const intervalDisplay = fullConfig.adaptiveScanInterval
    ? `adaptive (${adaptiveInterval / 1000}s now)`
    : `${fullConfig.scanIntervalMs / 1000}s`;

  const goalMsg = fullConfig.weeklyProfitTarget > 0
    ? ` | Weekly Goal: $${fullConfig.weeklyProfitTarget} (${((fullConfig.accountBalance + fullConfig.weeklyProfitTarget) / Math.max(fullConfig.accountBalance, 1)).toFixed(1)}x growth)`
    : '';

  const featFlags = [
    fullConfig.adaptiveScanInterval && '⚡ Adaptive Scan',
    fullConfig.enablePyramiding && '📈 Pyramiding',
    fullConfig.useKellyCriterion && '📐 Kelly Sizing',
    fullConfig.drawdownShieldThreshold > 0 && `🛡️ Shield @${fullConfig.drawdownShieldThreshold}%`,
    fullConfig.propFirmMode && '🏆 PropFirm',
  ].filter(Boolean).join(' | ');

  addActivity(userId, {
    type: 'info',
    message: `VEDD AI Live Engine STARTED | Strategy: ${fullConfig.strategyMode} | Pairs: ${fullConfig.pairs.join(', ')} | Interval: ${intervalDisplay} | Min confidence: ${fullConfig.minConfidence}%${goalMsg}${featFlags ? ` | Features: ${featFlags}` : ''}`,
  });

  (async () => {
    try {
      const tlConnsWarm = await storage.getUserTradelockerConnections(userId);
      const activeTLWarm = tlConnsWarm.filter((c: any) => c.isActive);
      for (const tlConn of activeTLWarm) {
        const warmResult = await warmTradeLockerConnection(tlConn);
        addActivity(userId, {
          type: warmResult.success ? 'info' : 'error',
          message: warmResult.success
            ? `TradeLocker account ${tlConn.accountId} pre-warmed — ready for instant trade execution`
            : `TradeLocker pre-warm failed (${tlConn.accountId}): ${warmResult.error}`,
        });
      }
    } catch (e) {
      console.log('[VEDD Live Engine] TradeLocker pre-warm skipped:', (e as Error).message);
    }
  })();

  // ── Restore prop-firm consistency history across restarts ──────────────────
  // challengeDailyPnL + pnlToday are in-memory and were wiped on every deploy,
  // silently breaking the multi-day consistency rules (min-profitable-days and
  // max-single-day-%-of-total) — the engine would see an empty history after
  // each restart. Rebuild both from closed FX trades so consistency enforcement
  // actually survives, matching the durable ledger the options/futures engines use.
  // Runs for EVERY user, not just propFirmMode. The state above is a hard reset
  // of today's risk posture — pnlToday: 0, dailyLossHalted: false,
  // sessionHighWatermark: 0, tradesOpenedToday: 0 — so before this, an engine
  // that had halted at -4% on Tuesday afternoon would come back from a deploy
  // believing the day was fresh and trade the remaining -4% down. The UTC
  // rollover logic is correct; the gap was RESTART, and only the propFirmMode
  // branch restored anything.
  const _dayStateRestore = (async () => {
    try {
      const { pool: _cPool } = await import('../db');
      // 90-day restore: the net-consistency denominator must cover the
      // same challenge history the prop ledger audit reads, not ~20 days.
      const days = Math.max(90, (fullConfig.consistencyPeriodDays || 15) + 5);
      const cutoff = new Date(Date.now() - days * 86400000).toISOString();
      // Once-per-day markers (ORB per pair, single-strategy lock) are
      // memory-only by default — hydrate the persisted marks so a restart
      // inside the session can't re-fire them. Stale dates are inert
      // (every read compares against today's key), so load as stored.
      try {
        const { getRuntimeStateStrict } = await import('./runtime-state');
        const _st0 = engineStates[userId];
        if (_st0) {
          const _orbStored = await getRuntimeStateStrict('fx_orb_daily_fired', String(userId));
          if (_orbStored && typeof _orbStored === 'object') _st0.orbDailyFired = { ..._orbStored };
          const _stratStored = await getRuntimeStateStrict('fx_strategy_daily_fired', String(userId));
          if (_stratStored && typeof _stratStored === 'object') _st0.strategyDailyFired = { ..._stratStored };
        }
      } catch { /* keep the empty in-memory maps */ }
      // 'dxtrade' was missing: DX closes write source='dxtrade', so the
      // restore rebuilt pnlToday / weekly tracker / tradesOpenedToday with
      // every DXtrade result invisible — a day that breached the loss limit
      // on DX alone restarted un-halted with caps reset.
      const _sources = `('tradelocker','tradelocker_auto','mt5_ea','mt5_copier','manual','brain_autoexec','dxtrade')`;
      // Bucket closes by prop trading day in JS (5 PM ET boundary,
      // prop-trading-day.ts) — SQL UTC-date grouping put 4-6 PM CT closes
      // in the wrong firm day. Pre-Dec-17-2026 closes keep UTC buckets.
      const rows = (await _cPool.query(
        `SELECT closed_at, profit_loss
           FROM ai_trade_results
          WHERE user_id=$1 AND source IN ${_sources}
            AND closed_at IS NOT NULL AND result IN ('WIN','LOSS','BREAKEVEN') AND closed_at > $2`,
        [userId, cutoff])
      ).rows;
      const st = engineStates[userId];
      if (!st) return;

      const todayStr = todayPropTradingDayKey();
      for (const r of rows) {
        const dstr = propTradingDayKey(new Date(r.closed_at));
        st.challengeDailyPnL[dstr] = Math.round(((st.challengeDailyPnL[dstr] || 0) + Number(r.profit_loss || 0)) * 100) / 100;
      }
      if (st.challengeDailyPnL[todayStr] !== undefined) {
        st.pnlToday = st.challengeDailyPnL[todayStr];
        (st as any)._pnlTodayDate = todayStr;
      }

      // Weekly goal tracker from the ledger (2026-11-05). It lived only in
      // memory: a restart zeroed it and EA replays then refilled it with old
      // closes. Rebuild W/L, P&L and per-day P&L for this trading week.
      try {
        const wk = (await _cPool.query(
          `SELECT result, profit_loss, closed_at
             FROM ai_trade_results
            WHERE user_id=$1 AND source IN ${_sources} AND closed_at >= $2
              AND result IN ('WIN','LOSS') AND COALESCE(entry_price,0) > 0
            ORDER BY closed_at`, [userId, tradingWeekStartISO()])).rows;
        const tr = st.goalTracker;
        if (tr && tr.weekStartedAt === tradingWeekStartISO()) {
          tr.wins = 0; tr.losses = 0; tr.consecutiveWins = 0; tr.consecutiveLosses = 0; tr.currentProfit = 0; tr.dailyPnL = {};
          for (const r of wk) {
            const p = Number(r.profit_loss) || 0;
            const dk = propTradingDayKey(new Date(r.closed_at));
            tr.currentProfit += p;
            tr.dailyPnL[dk] = Math.round(((tr.dailyPnL[dk] || 0) + p) * 100) / 100;
            if (p > 0) { tr.wins++; tr.consecutiveWins++; tr.consecutiveLosses = 0; }
            else { tr.losses++; tr.consecutiveLosses++; tr.consecutiveWins = 0; }
          }
          tr.currentProfit = Math.round(tr.currentProfit * 100) / 100;
          tr.winRate = tr.wins + tr.losses > 0 ? Math.round((tr.wins / (tr.wins + tr.losses)) * 100) : 0;
          tr.progressPercent = tr.weeklyTarget > 0 ? Math.min(100, Math.max(0, Math.round((tr.currentProfit / tr.weeklyTarget) * 100))) : 0;
        }
      } catch (_) { /* keep the in-memory tracker */ }
      void computePacePlan(userId, fullConfig).catch(() => {});

      // Trades already opened today — otherwise the daily cap restarts at 0 and
      // the engine can open a second full day's worth of positions.
      try {
        // created_at is the open time for engine-placed rows, but the
        // reconciler back-inserts rows for OLD closes with today's created_at.
        // Excluding rows that closed before today keeps those out of the count
        // (verified: 2 such rows existed on 2026-09-19 from Sep 2-3 closes).
        const _tc = (await _cPool.query(
          `SELECT count(*)::int AS n FROM ai_trade_results
            WHERE user_id=$1 AND source IN ${_sources}
              AND (created_at AT TIME ZONE 'UTC')::date = $2::date
              AND (closed_at IS NULL OR (closed_at AT TIME ZONE 'UTC')::date >= $2::date)`,
          [userId, todayStr])
        ).rows?.[0]?.n;
        if (Number.isFinite(Number(_tc))) st.tradesOpenedToday = Number(_tc);
      } catch { /* non-fatal */ }

      // Session peak: with no history, treat the restored P&L as the peak so the
      // drawdown shield neither trips instantly nor ignores a real drawdown.
      st.sessionHighWatermark = Math.max(0, st.pnlToday);
      st.pnlSession = st.pnlToday;

      // Re-arm the halts from the RESTORED figures rather than assuming false.
      const _bal = fullConfig.accountBalance;
      if (_bal > 0) {
        const _pct = (st.pnlToday / _bal) * 100;
        const _lossLimit = fullConfig.dailyLossLimit ?? 0;
        if (_lossLimit > 0 && _pct <= -_lossLimit) {
          st.dailyLossHalted = true;
          st.dailyLossHaltedAt = new Date().toISOString();
          addActivity(userId, { type: 'error', message: `🚨 RESTART: daily loss ${_pct.toFixed(2)}% already breaches the ${_lossLimit}% limit — engine resumed in HALTED state (it did not reset).` });
        }
        const _profitTarget = fullConfig.dailyProfitTarget ?? 0;
        if (_profitTarget > 0 && _pct >= _profitTarget) {
          st.dailyProfitHalted = true;
          st.dailyProfitHaltedAt = new Date().toISOString();
          addActivity(userId, { type: 'info', message: `🏆 RESTART: daily gain +${_pct.toFixed(2)}% already meets the ${_profitTarget}% target — engine resumed HALTED to protect gains.` });
        }
      }

      console.log(`[VEDD Live Engine] Restored day state for user ${userId}: ${rows.length} day(s), pnlToday=${st.pnlToday}, tradesOpenedToday=${st.tradesOpenedToday}, lossHalted=${st.dailyLossHalted}, profitHalted=${st.dailyProfitHalted}`);
    } catch (e) {
      console.log('[VEDD Live Engine] day-state restore skipped:', (e as Error).message);
    }
  })();

  // Wait for the day-state restore before the first scan. Without this the
  // 2s timer could beat the DB read and the engine would take its first trade
  // of the restart still believing pnlToday is 0 and no halt is active.
  setTimeout(() => {
    Promise.race([
      _dayStateRestore,
      new Promise(r => setTimeout(r, 10000)), // never block startup indefinitely
    ]).then(() => scanMarkets(userId)).then(() => scheduleScan(userId))
      // Crash-hunt hardening: was an unguarded chain — if the first scan
      // rejected, scheduleScan never ran and the engine silently never
      // scanned again for this user. Record it and start the chain anyway.
      .catch((err) => {
        recordProcessError('guardedJob', err, 'fx-engine-start');
        scheduleScan(userId);
      });
  }, 2000);

  // Fast position monitor — trailing + reversal exits every 25s (protects open
  // positions between the slower full market scans). Crash-hunt hardening:
  // the bare interval returned monitorPositions' promise unhandled.
  if (positionMonitorIntervals[userId]) clearInterval(positionMonitorIntervals[userId]);
  positionMonitorIntervals[userId] = setInterval(() => {
    monitorPositions(userId)
      .then(() => loopTick('fx-position-monitor', `user ${userId}`))
      .catch((err) => recordProcessError('guardedJob', err, 'fx-position-monitor'));
  }, 25 * 1000);

  scheduleGapScanner(userId);

  // ── Load persisted brain from disk so dashboard has data immediately ──
  // This restores the brain without waiting for the 30-min retrain interval.
  try {
    const loadFn = (global as any).loadPersistedBrain;
    if (typeof loadFn === 'function') {
      const persisted = loadFn(userId);
      if (persisted) {
        addActivity(userId, {
          type: 'info',
          message: `🧠 Brain restored from disk — ${persisted.totalTradesAnalyzed ?? 0} trades, ${persisted.pairsLearned ?? 0} pairs`,
        });
      }
    }
  } catch (_) {}

  // Auto-train brain immediately on engine start (refreshes from latest DB data),
  // then every 30 minutes to capture newly closed trades
  autoRetainBrain(userId);
  if (brainLearningIntervals[userId]) clearInterval(brainLearningIntervals[userId]);
  brainLearningIntervals[userId] = setInterval(() => autoRetainBrain(userId), 30 * 60 * 1000);

  console.log(`[VEDD Live Engine] Started for user ${userId} | Strategy: ${fullConfig.strategyMode} | Interval: ${intervalDisplay}`);

  // Durably mark this engine as running so a deploy/restart brings it back.
  _persistFxRunState(userId, true);

  return engineStates[userId];
}

/**
 * Actually flatten every live broker position for this user.
 *
 * `queueCloseAllSignal` only pushes a CLOSE_ALL onto the MT5 EA queue. That is
 * the terminal action for emergencyStopEngine, checkDailyLossLimit,
 * checkDailyProfitTarget, checkMaxDrawdownBreakers and checkFloatingDrawdown —
 * all of which log "all positions will be closed". With no EA polling (or a
 * TradeLocker/DXtrade-only account) NOTHING was closed, while emergencyStop
 * simultaneously cleared the position-monitor interval that had been running
 * trailing/reversal exits. The breaker left the account worse off than doing
 * nothing. This closes TradeLocker and DXtrade directly, and reports what it
 * could not close rather than assuming success.
 */
async function flattenAllBrokerPositions(userId: number, reason: string): Promise<{ closed: number; failed: number }> {
  let closed = 0, failed = 0;

  // ── TradeLocker ──
  try {
    const conns = (await storage.getUserTradelockerConnections(userId)).filter((c: any) => c.isActive);
    for (const conn of conns) {
      try {
        const svc = await getTradeLockerService(conn);
        const positions = await svc.getPositionsNormalized();
        for (const p of positions) {
          try {
            await svc.closePosition(String(p.id)); closed++;
            const { logTlClose } = await import('../tradelocker');
            await logTlClose(conn, { symbol: p.symbol, direction: p.side, positionId: String(p.id), reason: `flatten all: ${reason}`, pnl: p.unrealizedPl, volume: p.qty, ok: true });
          }
          catch (e: any) {
            failed++;
            addActivity(userId, { type: 'error', symbol: p.symbol, message: `🚨 EMERGENCY CLOSE FAILED (TradeLocker ${conn.accountId} pos ${p.id}): ${e?.message ?? e} — CLOSE MANUALLY` });
          }
        }
      } catch (e: any) {
        failed++;
        addActivity(userId, { type: 'error', message: `🚨 EMERGENCY STOP: could not read TradeLocker ${conn.accountId} positions (${e?.message ?? e}) — POSITIONS MAY STILL BE OPEN` });
      }
    }
  } catch (e: any) {
    failed++; // unknown state must not read as "0 failed"
    addActivity(userId, { type: 'error', message: `🚨 EMERGENCY STOP: TradeLocker connection lookup failed (${e?.message ?? e})` });
  }

  // ── DXtrade (hedging account: closes REQUIRE positionCode) ──
  try {
    const { pool: _pool } = await import('../db');
    const { rows } = await _pool.query(
      `SELECT id, host, username, encrypted_password, domain, account_code
         FROM dxtrade_connections WHERE user_id=$1 AND is_active=true`, [userId]
    );
    if (rows.length) {
      const { getDxtradeService, decryptApiSecret } = await import('../dxtrade');
      for (const dc of rows) {
        try {
          const svc = getDxtradeService(dc.host, dc.username, decryptApiSecret(dc.encrypted_password), dc.domain, `estop_${dc.id}`);
          await svc.ensureLoggedIn();
          const { extractAccountCode } = await import('../dxtrade');
          const _acct = dc.account_code || extractAccountCode(await svc.getAccounts());
          const positions = await svc.getPositions(_acct);
          for (const p of positions) {
            try {
              await svc.closePosition(_acct, p.instrument, p.side === 'SELL' ? 'SELL' : 'BUY', p.quantity, p.positionId);
              closed++;
            } catch (e: any) {
              failed++;
              addActivity(userId, { type: 'error', symbol: p.instrument, message: `🚨 EMERGENCY CLOSE FAILED (DXtrade pos ${p.positionId}): ${e?.message ?? e} — CLOSE MANUALLY` });
            }
          }
        } catch (e: any) {
          failed++;
          addActivity(userId, { type: 'error', message: `🚨 EMERGENCY STOP: could not read DXtrade ${dc.account_code} positions (${e?.message ?? e}) — POSITIONS MAY STILL BE OPEN` });
        }
      }
    }
  } catch (e: any) {
    failed++;
    addActivity(userId, { type: 'error', message: `🚨 EMERGENCY STOP: DXtrade lookup failed (${e?.message ?? e})` });
  }

  console.log(`[VEDD Live Engine] Emergency flatten for user ${userId} (${reason}): ${closed} closed, ${failed} failed`);
  return { closed, failed };
}

function queueCloseAllSignal(userId: number, reason: string): void {
  broadcastMT5Signal(userId, {
    id: `close_all_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    timestamp: new Date().toISOString(),
    symbol: 'ALL',
    direction: 'BUY',
    action: 'CLOSE_ALL',
    lotSize: 0,
    entryPrice: null,
    stopLoss: null,
    takeProfit: null,
    confidence: 100,
    reason,
    holdTime: '',
    strategy: 'emergency_stop',
    confluences: [],
    status: 'pending',
  });
}

function retryFlatten(userId: number, attempt: number): void {
  if (attempt > 10) { addActivity(userId, { type: 'error', message: '🚨 FLATTEN RETRIES EXHAUSTED — positions may still be open; close them manually.' }); return; }
  setTimeout(() => {
    void flattenAllBrokerPositions(userId, `emergency stop retry ${attempt}`).then(({ closed, failed }) => {
      logGuard(userId, 'flatten_retry', null, `attempt ${attempt}: closed ${closed}, failed ${failed}`);
      if (failed > 0) retryFlatten(userId, attempt + 1);
      else addActivity(userId, { type: 'info', message: `✅ Flatten retry ${attempt}: book is flat.` });
    }).catch(() => retryFlatten(userId, attempt + 1));
  }, 60_000);
}

export function emergencyStopEngine(userId: number): EngineState | null {
  if (engineIntervals[userId]) {
    clearInterval(engineIntervals[userId]);
    delete engineIntervals[userId];
  }
  if (engineTimers[userId]) {
    clearTimeout(engineTimers[userId]);
    delete engineTimers[userId];
  }
  if (brainLearningIntervals[userId]) {
    clearInterval(brainLearningIntervals[userId]);
    delete brainLearningIntervals[userId];
  }
  // NOTE: the position monitor is deliberately left running until the flatten
  // below reports back. Clearing it first (as this used to) removed trailing and
  // reversal exits from positions that were then never actually closed.

  // Persist STOPPED before anything else: an emergency stop must survive a
  // deploy. A breached account must not quietly resume trading on restart.
  _persistFxRunState(userId, false);
  if (scanHeartbeatIntervals[userId]) {
    clearInterval(scanHeartbeatIntervals[userId]);
    delete scanHeartbeatIntervals[userId];
  }

  const state = engineStates[userId];
  if (state) {
    state.status = 'stopped';
    state.dailyLossHalted = true;
    (state as any)._softLossHalt = false; // this one is a hard halt
    state.dailyLossHaltedAt = new Date().toISOString();
    addActivity(userId, {
      type: 'error',
      message: `🚨 EMERGENCY STOP — engine halted. Flattening all broker positions now…`,
    });
  }

  // MT5 EA (if one is listening) plus a REAL close of TradeLocker/DXtrade.
  queueCloseAllSignal(userId, 'Emergency stop triggered from dashboard');
  void flattenAllBrokerPositions(userId, 'emergency stop')
    .then(({ closed, failed }) => {
      addActivity(userId, {
        type: failed > 0 ? 'error' : 'info',
        message: failed > 0
          ? `🚨 EMERGENCY STOP: closed ${closed} position(s), ${failed} FAILED — check the account manually, some positions may still be open.`
          : `✅ EMERGENCY STOP: ${closed} broker position(s) closed.`,
      });
      // Only stand the monitor down once we know the book is flat.
      if (failed === 0 && positionMonitorIntervals[userId]) {
        clearInterval(positionMonitorIntervals[userId]);
        delete positionMonitorIntervals[userId];
      }
      // A failed flatten is retried every 60s (up to 10x) instead of never.
      if (failed > 0) retryFlatten(userId, 1);
    })
    .catch((e: any) => {
      addActivity(userId, { type: 'error', message: `🚨 EMERGENCY STOP: flatten threw (${e?.message ?? e}) — POSITIONS MAY STILL BE OPEN, check manually.` });
    });

  return state || null;
}

// ── Autonomous Engine Adaptation ─────────────────────────────────────────────
// Called after every trade close. Reads session performance and autonomously
// adjusts: confidence floor, cool-off periods, soft-blocked pairs,
// and blocked cold strategies — without any user input required.
function runAutonomousAdaptation(userId: number, tradeResult: { profit: number; symbol: string; strategy: string }): void {
  const state = engineStates[userId];
  if (!state) return;
  const ms = state.mindState;
  const cfg = state.config;
  const log = (msg: string) => {
    ms.adaptationLog = [msg, ...ms.adaptationLog].slice(0, 20);
    addActivity(userId, { type: 'info', message: `🧠 Mind: ${msg}` });
  };

  // ── 1. Update session win/loss counters ────────────────────────────────────
  const win = tradeResult.profit > 0;
  if (win) {
    ms.sessionWins++;
    ms.sessionConsecutiveWins++;
    ms.sessionConsecutiveLosses = 0;
    ms.pairSessionWins[tradeResult.symbol] = (ms.pairSessionWins[tradeResult.symbol] || 0) + 1;
  } else {
    ms.sessionLosses++;
    ms.sessionConsecutiveLosses++;
    ms.sessionConsecutiveWins = 0;
    ms.pairSessionLosses[tradeResult.symbol] = (ms.pairSessionLosses[tradeResult.symbol] || 0) + 1;
  }
  const totalTrades = ms.sessionWins + ms.sessionLosses;
  ms.sessionWinRate = totalTrades > 0 ? ms.sessionWins / totalTrades : 0.5;

  // ── 2. Track P&L by UTC hour ───────────────────────────────────────────────
  const utcHour = new Date().getUTCHours();
  ms.hourlyPnL[utcHour] = (ms.hourlyPnL[utcHour] || 0) + tradeResult.profit;

  // ── 3. Cool-off after 5 consecutive losses ─────────────────────────────────
  // 5 consecutive losses in a session is a structural problem, not random noise.
  // Engine pauses for 45 minutes to let conditions reset before trying again.
  if (ms.sessionConsecutiveLosses >= 5) {
    const coolOffMs = 45 * 60 * 1000;
    ms.coolOffUntil = Date.now() + coolOffMs;
    ms.sessionConsecutiveLosses = 0; // reset counter so next run starts fresh
    log(`5 consecutive losses — COOLING OFF for 45 min. Session win rate: ${(ms.sessionWinRate * 100).toFixed(0)}%. Market conditions appear unfavourable. Scans resume at ${new Date(ms.coolOffUntil).toISOString().substring(11, 16)} UTC.`);
  } else if (ms.sessionConsecutiveLosses >= 3) {
    // 3 losses: shorter cool-off of 20 minutes
    const existing = ms.coolOffUntil - Date.now();
    if (existing < 20 * 60 * 1000) {
      ms.coolOffUntil = Date.now() + 20 * 60 * 1000;
      log(`3 consecutive losses — cooling off 20 min. Waiting for better structure before next signal.`);
    }
  }

  // ── 4. Autonomous confidence floor adjustment ──────────────────────────────
  // Win rate drives the adaptive confidence floor, adjusted after every 5 trades.
  // Recomputed on every update once 5+ trades exist — the old "% 5 === 0"
  // checkpoint was skipped whenever fills arrived in jumps, leaving a raised
  // floor stuck until the next day (2026-10-19 scan).
  if (totalTrades >= 5) {
    const baseFloor = cfg.minConfidence || 70;
    let newFloor: number;
    if (ms.sessionWinRate < 0.35) {
      // Below 35% win rate: engine is in a bad regime — raise to 85%
      newFloor = Math.max(baseFloor, 85);
    } else if (ms.sessionWinRate < 0.45) {
      newFloor = Math.max(baseFloor, 80);
    } else if (ms.sessionWinRate < 0.55) {
      newFloor = Math.max(baseFloor, 75);
    } else if (ms.sessionWinRate >= 0.70) {
      // Strong win rate: engine earned the right to be slightly more selective
      // Lower floor by 3% (never below user's configured floor)
      newFloor = baseFloor; // never below the user's configured floor
    } else {
      newFloor = baseFloor;
    }
    if (newFloor !== ms.adaptedConfidenceFloor) {
      log(`Win rate ${(ms.sessionWinRate * 100).toFixed(0)}% after ${totalTrades} trades — confidence floor adjusted: ${ms.adaptedConfidenceFloor}% → ${newFloor}%`);
      ms.adaptedConfidenceFloor = newFloor;
    }
  }

  // ── 5. Soft-block pairs with 3+ session losses ────────────────────────────
  // A pair with 3+ losses this session gets a soft block: confidence raised to 90%
  // for the next 60 minutes. Still tradeable, but only on exceptional setups.
  const pairLosses = ms.pairSessionLosses[tradeResult.symbol] || 0;
  if (pairLosses >= 3 && !win) {
    const blockUntil = Date.now() + 60 * 60 * 1000;
    const existing = ms.softBlockedPairs[tradeResult.symbol];
    if (!existing || existing.until < blockUntil) {
      ms.softBlockedPairs[tradeResult.symbol] = {
        until: blockUntil,
        reason: `${pairLosses} session losses — confidence raised to 90% for 60 min`,
      };
      log(`${tradeResult.symbol} soft-blocked: ${pairLosses} losses this session. Needs 90%+ confidence for next 60 min.`);
    }
  }

  // ── 6. Auto-block cold strategies based on performance weights ─────────────
  // Strategies at or below COLD threshold (≤0.3) are gate-blocked, not just flagged.
  const COLD_THRESHOLD = 0.3;
  const newBlockedStrategies = new Set<string>();
  for (const [strat, weight] of Object.entries(state.strategyPerformanceWeights)) {
    if (weight <= COLD_THRESHOLD) {
      newBlockedStrategies.add(strat);
    }
  }
  // Log newly blocked strategies
  for (const strat of newBlockedStrategies) {
    if (!ms.blockedStrategies.has(strat)) {
      log(`Strategy "${strat}" weight dropped to ${(state.strategyPerformanceWeights[strat] || 0).toFixed(2)} — AUTO-BLOCKED until it recovers above ${COLD_THRESHOLD}`);
    }
  }
  // Log newly unblocked strategies
  for (const strat of ms.blockedStrategies) {
    if (!newBlockedStrategies.has(strat)) {
      log(`Strategy "${strat}" weight recovered — AUTO-UNBLOCKED. Restored to scan pool.`);
    }
  }
  ms.blockedStrategies = newBlockedStrategies;

  // ── 7. Announce win streaks ────────────────────────────────────────────────
  if (ms.sessionConsecutiveWins === 3) {
    log(`3 consecutive wins — session momentum building. Win rate: ${(ms.sessionWinRate * 100).toFixed(0)}%. Engine maintaining current rhythm.`);
  } else if (ms.sessionConsecutiveWins === 5) {
    log(`5-win streak — exceptional session. Win rate: ${(ms.sessionWinRate * 100).toFixed(0)}%. Confidence floor remains at ${ms.adaptedConfidenceFloor}% — not chasing, staying disciplined.`);
  }

  ms.lastAdaptedAt = new Date().toISOString();
}

// A SOFT halt (maxDailyLossPct: stop new entries, keep positions) sets
// dailyLossHalted too, which used to short-circuit the HARD checks below for
// the rest of the day (2026-10-19 scan). Hard checks now run unless the halt
// came from an actual emergency stop.
const hardHalted = (s: any) => !!s?.dailyLossHalted && !s?._softLossHalt;
function checkDailyLossLimit(userId: number): void {
  const state = engineStates[userId];
  if (!state || hardHalted(state)) return;
  const limit = state.config.dailyLossLimit;
  if (!limit || limit <= 0) return;
  const balance = state.config.accountBalance;
  if (!balance || balance <= 0) return;
  const lossPct = (state.pnlToday / balance) * 100;
  if (lossPct <= -limit) {
    addActivity(userId, {
      type: 'error',
      message: `🚨 DAILY LOSS LIMIT HIT — ${Math.abs(lossPct).toFixed(2)}% loss today exceeds ${limit}% limit. Sending CLOSE_ALL to MT5 and halting engine.`,
    });
    emergencyStopEngine(userId);
  }
}

function checkDailyProfitTarget(userId: number): void {
  const state = engineStates[userId];
  if (!state || state.dailyProfitHalted || state.dailyLossHalted) return;
  const target = state.config.dailyProfitTarget;
  if (!target || target <= 0) return;
  const balance = state.config.accountBalance;
  if (!balance || balance <= 0) return;
  const gainPct = (state.pnlToday / balance) * 100;
  if (gainPct >= target) {
    state.dailyProfitHalted = true;
    state.dailyProfitHaltedAt = new Date().toISOString();
    addActivity(userId, {
      type: 'info',
      message: `🏆 DAILY PROFIT TARGET HIT — +${gainPct.toFixed(2)}% gain today reached your ${target}% target. Engine stopping to protect gains. CLOSE_ALL sent to MT5.`,
    });
    // Stop the engine and send CLOSE_ALL so no open trades bleed into losses
    emergencyStopEngine(userId);
  }
}

// Hard loss-protection circuit breakers that the user configures but were never
// enforced: maxDrawdownPct (equity given back this % from the running session
// peak → flatten + halt, the real "max drawdown" ceiling) and maxDailyLossPct
// (down this % on the day → halt NEW trades, keep open positions). Distinct from
// the drawdown SHIELD (which only tapers size) and dailyLossLimit (prop-firm).
function checkMaxDrawdownBreakers(userId: number): void {
  const state = engineStates[userId];
  if (!state || hardHalted(state)) return;
  const balance = state.config.accountBalance;
  if (!balance || balance <= 0) return;

  const mdd = state.config.maxDrawdownPct || 0;
  if (mdd > 0 && state.sessionHighWatermark > 0) {
    const ddFromPeak = state.sessionHighWatermark - state.pnlSession;
    const ddPct = (ddFromPeak / balance) * 100;
    if (ddPct >= mdd) {
      addActivity(userId, {
        type: 'error',
        message: `🚨 MAX DRAWDOWN HIT — gave back ${ddPct.toFixed(2)}% ($${ddFromPeak.toFixed(2)}) from the session peak $${state.sessionHighWatermark.toFixed(2)}, at/above your ${mdd}% max-drawdown limit. Sending CLOSE_ALL and halting the engine.`,
      });
      emergencyStopEngine(userId);
      return;
    }
  }

  const mdl = state.config.maxDailyLossPct || 0;
  if (mdl > 0) {
    const lossPct = (state.pnlToday / balance) * 100;
    if (lossPct <= -mdl && !(state as any)._softLossHalt) {
      state.dailyLossHalted = true;
      (state as any)._softLossHalt = true;
      state.dailyLossHaltedAt = new Date().toISOString();
      addActivity(userId, {
        type: 'error',
        message: `🚨 MAX DAILY LOSS HIT — down ${Math.abs(lossPct).toFixed(2)}% today, at/above your ${mdl}% daily-loss limit. New trades halted for the rest of the day (open positions left to run).`,
      });
    }
  }
}

// Floating-drawdown enforcement — same limits as checkMaxDrawdownBreakers but on
// LIVE equity (realized + open-position unrealized P&L), evaluated by the 25s
// position monitor so an open drawdown is caught in real time instead of only at
// trade close. Uses a SEPARATE live-equity high-watermark (incl unrealized) so it
// doesn't disturb the realized-only drawdown shield's watermark.
function checkFloatingDrawdown(userId: number, floating: number): void {
  const state = engineStates[userId];
  if (!state || hardHalted(state)) return;
  const balance = state.config.accountBalance;
  if (!balance || balance <= 0) return;

  const equitySession = state.pnlSession + floating;
  const day = new Date().toISOString().split('T')[0];
  if ((state as any)._eqHwmDate !== day) { (state as any)._eqHwmDate = day; (state as any)._eqHwm = Math.max(0, equitySession); }
  if (equitySession > ((state as any)._eqHwm ?? 0)) (state as any)._eqHwm = equitySession;
  const peak = (state as any)._eqHwm ?? 0;

  // maxDrawdownPct — live equity given back this % from its running peak → flatten + halt.
  const mdd = state.config.maxDrawdownPct || 0;
  if (mdd > 0 && peak > 0) {
    const ddPct = ((peak - equitySession) / balance) * 100;
    if (ddPct >= mdd) {
      addActivity(userId, {
        type: 'error',
        message: `🚨 MAX DRAWDOWN HIT (live/floating) — open+realized gave back ${ddPct.toFixed(2)}% ($${(peak - equitySession).toFixed(2)}) from the equity peak $${peak.toFixed(2)}, at/above your ${mdd}% limit. Sending CLOSE_ALL and halting the engine.`,
      });
      emergencyStopEngine(userId);
      return;
    }
  }

  // maxDailyLossPct — live equity down this % on the day → halt NEW trades.
  const mdl = state.config.maxDailyLossPct || 0;
  if (mdl > 0) {
    const dayEquity = state.pnlToday + floating;
    if ((dayEquity / balance) * 100 <= -mdl && !(state as any)._softLossHalt) {
      state.dailyLossHalted = true;
      (state as any)._softLossHalt = true;
      state.dailyLossHaltedAt = new Date().toISOString();
      addActivity(userId, {
        type: 'error',
        message: `🚨 MAX DAILY LOSS HIT (live/floating) — open+realized down ${Math.abs((dayEquity / balance) * 100).toFixed(2)}% today, at/above your ${mdl}% limit. New trades halted for the rest of the day.`,
      });
    }
  }
}

export function stopLiveEngine(userId: number): EngineState | null {
  // A deliberate stop must persist — otherwise the next deploy would restore an
  // engine the user intentionally turned off.
  _persistFxRunState(userId, false);
  if (scanHeartbeatIntervals[userId]) {
    clearInterval(scanHeartbeatIntervals[userId]);
    delete scanHeartbeatIntervals[userId];
  }
  if (engineIntervals[userId]) {
    clearInterval(engineIntervals[userId]);
    delete engineIntervals[userId];
  }
  if (engineTimers[userId]) {
    clearTimeout(engineTimers[userId]);
    delete engineTimers[userId];
  }
  if (brainLearningIntervals[userId]) {
    clearInterval(brainLearningIntervals[userId]);
    delete brainLearningIntervals[userId];
  }
  // The position monitor is kept running: stopping new entries must not leave
  // open trades without their trail / profit lock / reversal exit. It stands
  // itself down once no positions remain (monitorPositions).

  const state = engineStates[userId];
  if (state) {
    state.status = 'stopped';
    addActivity(userId, {
      type: 'info',
      message: `Live Engine STOPPED | Scans: ${state.scanCount} | Signals: ${state.signalsGenerated} | Trades: ${state.tradesExecuted} | Failed: ${state.tradesFailed}`,
    });
  }

  return state || null;
}

/** Settings the FX engine is running with, or will start with (persisted overrides) when stopped. */
export function getEffectiveEngineConfig(userId: number): LiveEngineConfig {
  return engineStates[userId]?.config ?? getDefaultConfig(userId);
}

/** True when today's loss limit / emergency stop hard-halted this user's engine. */
export function isEngineHardHalted(userId: number): boolean {
  return hardHalted(engineStates[userId]);
}

export function getLiveEngineState(userId: number): EngineState | null {
  const s = engineStates[userId];
  if (s) rollGoalTrackerWeek(s); // a quiet new week must not keep showing last week's tally
  return s || null;
}

export { serializeEngineState } from './engine-state-serialize';
export function getLiveEngineActivity(userId: number, limit: number = 50): LiveActivity[] {
  const state = engineStates[userId];
  if (!state) return [];
  return state.activityLog.slice(0, limit);
}

export function updateLiveEngineConfig(userId: number, updates: Partial<LiveEngineConfig>): EngineState | null {
  const state = engineStates[userId];
  if (!state) {
    // Engine isn't currently running (e.g. after a restart) — still persist
    // the update so it takes effect the next time this user starts it,
    // instead of silently discarding settings like propFirmMode/consistency
    // rule just because they were saved while the engine was stopped.
    const merged = { ...getDefaultConfig(userId), ...updates };
    persistEngineConfig(userId, merged);
    return null;
  }

  Object.assign(state.config, updates);
  persistEngineConfig(userId, state.config);

  if (updates.scanIntervalMs && engineIntervals[userId]) {
    clearInterval(engineIntervals[userId]);
    // Crash-hunt hardening: bare interval returned the scan promise
    // unhandled; a rejection now records by name (interval itself survives).
    engineIntervals[userId] = setInterval(() => {
      scanMarkets(userId)
        .then(() => loopTick('fx-engine-scan', `user ${userId}`))
        .catch((err) => recordProcessError('guardedJob', err, 'fx-engine-scan'));
    }, state.config.scanIntervalMs);
  }

  addActivity(userId, {
    type: 'info',
    message: `Engine config updated: ${Object.keys(updates).join(', ')}`,
  });

  return state;
}

export function getPendingMT5Signals(userId: number, accountAlias: string = 'default'): PendingMT5Signal[] {
  const queues = mt5AccountQueues[userId];
  if (!queues) return [];
  // If the requested alias doesn't exist but 'default' does (legacy), fall back
  const alias = queues[accountAlias] ? accountAlias : (queues['default'] ? 'default' : null);
  if (!alias) return [];
  const now = Date.now();
  queues[alias].forEach(s => {
    if (s.status === 'pending' && now - new Date(s.timestamp).getTime() > 5 * 60 * 1000) {
      s.status = 'expired';
    }
  });
  return queues[alias].filter(s => s.status === 'pending');
}

export function confirmMT5Signal(
  userId: number,
  signalId: string,
  executed: boolean,
  accountAlias: string = 'default'
): PendingMT5Signal | null {
  const queues = mt5AccountQueues[userId];
  if (!queues) return null;
  // Search in the provided alias first, then fall back across all aliases
  const alias = queues[accountAlias] ? accountAlias : 'default';
  const queue = queues[alias];
  if (!queue) return null;
  const signal = queue.find(s => s.id === signalId);
  if (!signal) {
    // Cross-alias fallback (signal id may not include alias suffix)
    for (const q of Object.values(queues)) {
      const found = q.find(s => s.id === signalId);
      if (found) {
        found.status = executed ? 'executed' : 'rejected';
        _postConfirmActivity(userId, found, executed);
        return found;
      }
    }
    return null;
  }
  signal.status = executed ? 'executed' : 'rejected';
  _postConfirmActivity(userId, signal, executed);
  return signal;
}

// ── Durable once-per-day markers ─────────────────────────────────────────
// orbDailyFired / strategyDailyFired lived only in memory, so any restart
// (deploy, crash) inside the trading day re-armed them: a second ORB entry
// on the same pair/day (the stated invariant is ONE across both paths), or
// a second fire of a once-per-day strategy. Both maps are written through
// to runtime_state on every mark and hydrated back at engine start (see
// _dayStateRestore in startLiveEngine). Best-effort: the in-memory map
// still guards the current process if the write fails.
async function persistDailyFired(userId: number, state: any): Promise<void> {
  try {
    const { saveRuntimeState } = await import('./runtime-state');
    saveRuntimeState('fx_orb_daily_fired', String(userId), state?.orbDailyFired || {});
    saveRuntimeState('fx_strategy_daily_fired', String(userId), state?.strategyDailyFired || {});
  } catch { /* non-fatal */ }
}

function _postConfirmActivity(userId: number, signal: PendingMT5Signal, executed: boolean): void {
  addActivity(userId, {
    type: executed ? 'trade_open' : 'info',
    symbol: signal.symbol,
    direction: signal.direction,
    confidence: signal.confidence,
    message: executed
      ? `MT5 EXECUTED: ${signal.direction} ${signal.symbol} via Combined EA`
      : `MT5 signal rejected by EA: ${signal.symbol}`,
  });
  if (executed) {
    const state = engineStates[userId];
    if (state) {
      state.tradesExecuted++;
      state.openPositionCount++;
    }
    // Arm the shared per-symbol cooldown for MT5 executions too — it was
    // only ever set on the TradeLocker branch, so an MT5-only user could be
    // re-fired on the same pair by the next scan.
    (global as any).recentTrades = (global as any).recentTrades || {};
    (global as any).recentTrades[`last_trade_${userId}_${String(signal.symbol || '').toUpperCase().replace('/', '')}`] = Date.now();
  }
}

export function getAllMT5Signals(userId: number, limit: number = 50): PendingMT5Signal[] {
  const queues = mt5AccountQueues[userId];
  if (!queues) return [];
  // Merge all alias queues, deduplicate by id, sort by timestamp desc
  const all: PendingMT5Signal[] = [];
  const seen = new Set<string>();
  for (const q of Object.values(queues)) {
    for (const s of q) {
      if (!seen.has(s.id)) {
        seen.add(s.id);
        all.push(s);
      }
    }
  }
  all.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  return all.slice(0, limit);
}

export function setModelLock(userId: number, locked: boolean): boolean {
  const state = engineStates[userId];
  if (!state) return false;
  state.modelLocked = locked;
  if (locked) {
    addActivity(userId, {
      type: 'info',
      message: 'AI model locked until all open positions are closed. Switch will apply automatically when flat.',
    });
  }
  return true;
}

export function getModelLockStatus(userId: number): { locked: boolean; openPositions: number } {
  const state = engineStates[userId];
  if (!state) return { locked: false, openPositions: 0 };
  return { locked: state.modelLocked, openPositions: state.openPositionCount };
}
