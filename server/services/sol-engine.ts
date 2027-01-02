import { scanAndAnalyzeTokens, fetchCryptoMacroContext, type DexSource, type TokenAnalysis, type CryptoMacroContext } from '../solana-scanner';
import { loopTick } from '../crash-heartbeat';
import { db } from '../db';
import { solEngineSettings, solEnginePositions } from '../../shared/schema';
import { eq, sql } from 'drizzle-orm';
import crypto from 'crypto';
import { getOrRefreshSolBrain, solBrainSizeMultiplier, solBrainGate, recordSolBrainOutcome } from './sol-brain';
import { weekendBoostActive, boostedMinConfidence, weekendBoostSizeMultiplier } from './weekend-boost';
import { solLearnedRulesOn, SOL_LR, learnedExitStep, blendGain, cappedSlPct, isFallingEntry, isSolStrategyPaused, solCostFloorOk } from './sol-learned-rules';
import { FAST_EXIT_ID, FAST_EXIT_TIME_STOP_SEC, fastExitOn, passesFastExitGate, newFastExitState, fastExitStep, fastExitBlendGain, fastExitCostPct, type FastExitState } from './sol-fast-exit';
import { solTrailGuardFor, type SolTrailProfile } from './trail-guards';
import { trailBrainSolConsult, trailBrainDecide } from './trail-brain';
import type { ExcursionState } from './win-side-brain';
import { solMechanicsOn, solCoinAlreadyOpen, solReentryBlocked, solEntryPriceFresh, solStopVelocityExit, solGapPrintNeedsConfirm } from './sol-mechanics';
import {
  solWatchdogVerdict, breakevenArmStep, noteSolWatchdogScan, noteSolWatchdogAlert,
  getSolLiquidityWatchdogStatus, type SolWatchVerdict, type BreakevenArmState,
} from './sol-liquidity-watchdog';

// ── Sol-engine "edge" config (ported from the proven crypto engine) ──────────
// Brain + gating default ON to match the crypto engine. Confluence gate applies
// to LIVE entries only (paper keeps trading so the brain keeps learning).
const SOL_BRAIN_ENABLED = true;          // reweight-and-size (bounded, neutral until enough data)
const SOL_BRAIN_GATING = true;           // hard-block proven-losing setups (live-only)
const SOL_CONFLUENCE_REQUIRED = 2;       // min # of strategies that must independently confirm a live entry
const SOL_COMPOSITE_FLOOR = 72;          // min composite edge score for a live entry
const SOL_CONFLUENCE_BONUS = 4;          // composite bonus per extra confirming strategy beyond the first

// FIX 8 — max-hold time stop. Force-exit any open position older than this so
// nothing can orphan indefinitely even if pricing fails. Override with env.
const SOL_MAX_HOLD_HOURS = Number(process.env.SOL_MAX_HOLD_HOURS) || 12;
const SOL_MAX_HOLD_MS = SOL_MAX_HOLD_HOURS * 60 * 60 * 1000;
// Price-spike guard: reject a monitor price sample that implies an implausible
// single-cycle jump vs the last good price. A corrupt DexScreener/Jupiter print
// (e.g. RAY read ~4,900× entry) would otherwise fire a phantom TP and poison the
// self-learning brain with an impossible return. 10× per ~30-120s sample is far
// beyond any real move between two monitor cycles; cumulative gains across many
// cycles are unaffected (each step just has to be < 10×).
const MAX_PRICE_SPIKE = 10;
function isBadPriceSample(next: number, lastGood: number): boolean {
  if (!(next > 0) || !(lastGood > 0)) return false;
  return next / lastGood > MAX_PRICE_SPIKE || lastGood / next > MAX_PRICE_SPIKE;
}

// ── Price sanity (2026-11-06) ────────────────────────────────────────────────
// Scan prices come from whichever DexScreener pool a SEARCH returned first for
// a token, which can be a tiny junk pool. Paper/shadow entries were priced from
// it, and every monitor fell back to it whenever the by-mint fetch missed (the
// Jupiter v2 fallback had started returning 404, so misses were common). Result:
// RAY marked at exactly $4.00 (real ~$1.61) and mSOL at 331.87 (real ~136);
// RAY paper trades opened and "hit TP" 0.2s later at +148%, and those fake wins
// went into sol_brain_outcomes and the shadow lessons fed to the AI prompts.
// The 10× guard above misses a 2.4× print.
//   • entries are priced from the by-mint reference (highest-liquidity pair),
//     and skipped when the scan price disagrees by > SOL_ENTRY_PRICE_MAX_DIFF_PCT
//   • monitors no longer fall back to the scan price
//   • an UPWARD jump > SOL_BIG_MOVE_PCT vs the last mark must be confirmed by
//     Jupiter within SOL_SOURCE_AGREE_PCT before it counts. Downward moves are
//     deliberately not held back — a real crash must still reach the stop.
const SOL_ENTRY_PRICE_MAX_DIFF_PCT = Number(process.env.SOL_ENTRY_PRICE_MAX_DIFF_PCT) || 15;
const SOL_BIG_MOVE_PCT = Number(process.env.SOL_BIG_MOVE_PCT) || 40;
const SOL_SOURCE_AGREE_PCT = Number(process.env.SOL_SOURCE_AGREE_PCT) || 15;
// After a paper position on a mint closes, don't re-enter that mint for this long.
const SOL_REENTRY_COOLDOWN_MS = (Number(process.env.SOL_REENTRY_COOLDOWN_MIN) || 30) * 60 * 1000;

function pctApart(a: number, b: number): number {
  return (Math.abs(a - b) / Math.min(a, b)) * 100;
}

async function fetchJupiterPrices(mints: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  const unique = Array.from(new Set(mints.filter(Boolean)));
  for (let i = 0; i < unique.length; i += 50) {
    const batch = unique.slice(i, i + 50);
    try {
      // v2 (lite-api.jup.ag/price/v2) returns 404 since ~2026-10; v3 keys by mint with `usdPrice`.
      const resp = await fetch(`https://lite-api.jup.ag/price/v3?ids=${batch.join(',')}`, { signal: AbortSignal.timeout(5000) });
      if (!resp.ok) continue;
      const data = await resp.json();
      for (const mint of batch) {
        const p = Number(data?.[mint]?.usdPrice) || 0;
        if (p > 0) out[mint] = p;
      }
    } catch (err) {
      console.warn('[SolEngine] Jupiter v3 price fetch failed:', err instanceof Error ? err.message : err);
    }
  }
  return out;
}

/** True unless `sample` is an upward jump > SOL_BIG_MOVE_PCT over `lastGood`
 *  that Jupiter does not confirm (missing Jupiter price = not confirmed). */
async function confirmBigUpMove(mint: string, sample: number, lastGood: number): Promise<boolean> {
  if (!(lastGood > 0) || !(sample > lastGood * (1 + SOL_BIG_MOVE_PCT / 100))) return true;
  const jp = (await fetchJupiterPrices([mint]).catch(() => ({} as Record<string, number>)))[mint];
  return !!jp && pctApart(sample, jp) <= SOL_SOURCE_AGREE_PCT;
}

/** Mechanics fix: a gap-down print beyond 3x the stop must be confirmed
 *  by Jupiter before it records as the exit (junk-pool -52% prints). */
async function confirmGapDownPrint(pos: { mint: string; entryPrice: number; slPct: number }, sample: number, lastGood: number): Promise<boolean> {
  if (!solGapPrintNeedsConfirm({ entryPrice: pos.entryPrice, lastPrice: lastGood, currentPrice: sample, slPct: pos.slPct })) return true;
  const jp = (await fetchJupiterPrices([pos.mint]).catch(() => ({} as Record<string, number>)))[pos.mint];
  return !!jp && pctApart(sample, jp) <= SOL_SOURCE_AGREE_PCT;
}

/** Reference entry price for a paper/shadow entry, or null (skip the entry). */
async function referenceEntryPrice(state: SolEngineState, symbol: string, mint: string, scanPrice: number): Promise<number | null> {
  if (!mint || !(scanPrice > 0)) return null;
  const ref = (await fetchPricesByMint([mint]).catch(() => ({} as Record<string, number>)))[mint];
  if (!(ref > 0)) {
    addActivity(state, { type: 'info', message: `⚠️ ${symbol}: no reliable by-mint price — entry skipped` });
    return null;
  }
  if (pctApart(scanPrice, ref) > SOL_ENTRY_PRICE_MAX_DIFF_PCT) {
    addActivity(state, { type: 'info', message: `⚠️ ${symbol}: scan price $${scanPrice} vs reference $${ref} (${pctApart(scanPrice, ref).toFixed(0)}% apart) — entry skipped` });
    return null;
  }
  // Mechanics fix: tight freshness band + second-source agreement.
  if (solMechanicsOn()) {
    const second = (await fetchJupiterPrices([mint]).catch(() => ({} as Record<string, number>)))[mint] ?? null;
    if (!solEntryPriceFresh(scanPrice, ref, second)) {
      addActivity(state, { type: 'info', message: `⚠️ ${symbol}: entry price not fresh (scan $${scanPrice} vs ref $${ref}${second ? ` vs jupiter $${second}` : ''}) — entry skipped` });
      return null;
    }
  }
  return ref;
}

interface OpenPositionSummary {
  symbol: string;
  entryPrice: number;
  currentPrice: number;
  gainPct: number;
  volumeStatus: string;
}

export interface SolEngineConfig {
  dexFilter: DexSource;
  minConfidence: number;
  maxTokens: number;
  useKelly: boolean;
  shieldEnabled: boolean;
  shieldThreshold: number;
  adaptiveScan: boolean;
  aiMode: 'full' | 'economy';
  // Risk controls
  directionFilter: 'buy_only' | 'sell_only' | 'both';
  riskPerTradePct: number;   // % of portfolio per trade (e.g. 1.0 = 1%)
  maxDailyTrades: number;    // 0 = unlimited
  stopOrdersEnabled: boolean; // use price-level stop orders vs % SL
}

export interface SolActivityEntry {
  type: 'info' | 'signal' | 'shield' | 'trigger' | 'kelly' | 'goal' | 'strategy' | 'paper_buy' | 'paper_sell' | 'live_signal' | 'live_buy' | 'live_sell' | 'signal_expired' | 'exit_expired';
  message: string;
  timestamp: string;
}

export interface SolAutoPosition {
  id: string;
  symbol: string;
  mint: string;
  entryPrice: number;
  currentPrice: number;
  targetPct: number;
  slPct: number;
  size: number;
  tokenAmount: number;
  decimals: number;
  strategyId: string;
  /** Tightest strategy time-stop (minutes) among the strategies that
   *  confirmed this entry — e.g. Pump Scalp 60 stamps 60. The monitors
   *  force-exit when it elapses. Falls back to the strategy lookup. */
  maxHoldMinutes?: number;
  /** Fast-exit scalp: hard time stop in seconds (90) + ladder state. */
  maxHoldSeconds?: number;
  fastExit?: FastExitState;
  mode: 'paper' | 'live' | 'shadow';
  txHash?: string;
  openedAt: string;
  closedAt?: string;
  closePnlPct?: number;      // NET of costPct for paper/shadow (2026-11-06)
  /** Paper/shadow only: estimated round-trip cost, % of position (paper-costs.ts). */
  costPct?: number;
  /** Paper/shadow only: the raw price move before costs. */
  grossPnlPct?: number;
  status: 'open' | 'closed';
  // Trailing stop — staged volume-momentum model
  peakPrice?: number;
  /** Win-Side Brain (win-side-lanes.ts): low-water price + excursion
   *  state, maintained by the SHADOW monitor only. Like peakPrice,
   *  these live in memory and reset if the process restarts — the
   *  close record keeps whatever was folded up to the close. */
  troughPrice?: number;
  exc?: ExcursionState;
  trailingActive?: boolean;
  breakevenActive?: boolean;
  /** Learned rules: gain % at which half the paper/shadow position was banked. */
  partialGainPct?: number;
  /** Trail-guard attribution (2026-11-13): set when a promoted trail
   *  guard's profile governed this position's learned exit step. Carried
   *  to the close record (sol_shadow_context for shadow) so closes under
   *  a guard are countable by the guard's self-evaluation loop. */
  trailGuardId?: string;
  trailGuardAction?: string;
  trailGuardProfile?: SolTrailProfile;
  trailBrainVersion?: number;
  trailBrainGroup?: string;
  trailActivationPct?: number;
  trailDistancePct?: number;
  closeReason?: 'tp' | 'sl' | 'trail' | 'abandoned' | 'max_hold' | 'breakeven' | 'dead';
  exitReason?: string;       // distinct terminal reason (e.g. 'abandoned_sell_failed')
  entryVolume24h?: number;
  /** Liquidity at entry — watchdog collapse baseline (in-memory). */
  entryLiquidityUsd?: number;
  /** Breakeven-arm test lane state (shadow only, stamped at close). */
  beArmTest?: BreakevenArmState;
  stopLossPrice?: number;    // absolute price-level stop order (when stopOrdersEnabled)
  takeProfitPrice?: number;  // absolute price-level take profit (when stopOrdersEnabled)
  // DEX the token traded on at entry ('raydium'/'orca'/'pumpfun', from
  // token.dexId.split('_')[0]). Recorded so a close can key kellyStats /
  // signalWeights by the SAME dimension computeAutoSolSize reads them by —
  // previously this field didn't exist, so the close side fell back to
  // strategyId, and every DEX-keyed lookup at sizing time was a permanent miss.
  dex?: string;
}

export interface SolPendingSignal {
  id: string;
  symbol: string;
  mint: string;
  signal: 'BUY';
  confidence: number;
  price: number;
  sizeSOL: number;
  strategyId: string;
  createdAt: string;
  expiresAt: string;
  stopLossPrice?: number;    // absolute price stop order
  takeProfitPrice?: number;  // absolute price TP order
  dex?: string;              // carried onto the live SolAutoPosition on confirm
  maxHoldMinutes?: number;   // tightest confirming-strategy time stop, carried onto the position
}

export interface SolPendingExit {
  positionId: string;
  symbol: string;
  mint: string;
  tokenAmount: number;
  decimals: number;
  reason: 'tp' | 'sl';
  createdAt: string;
  expiresAt: string;
}

export interface SolStrategy {
  id: string;
  name: string;
  icon: string;
  description: string;
  minConfidence: number;
  maxRisk: 'LOW' | 'MEDIUM' | 'HIGH' | 'EXTREME';
  baseFraction: number;
  minSignal: 'BUY' | 'STRONG_BUY';
  holdTarget: string;
  dexPreference?: string;
  /** True when this strategy also runs in the engine's shadow-test lane:
   *  evaluated on every scan and traded virtually (mode 'shadow') whether
   *  or not the user selected it, so it builds a shadow-ledger track
   *  record without touching paper/live portfolios. */
  shadowTest?: boolean;
  /** Hard per-strategy time stop: positions opened under this strategy are
   *  force-exited after this many minutes, regardless of TP/SL. The global
   *  SOL_MAX_HOLD still applies as an outer bound. */
  maxHoldMinutes?: number;
  maxHoldSeconds?: number;
}

export interface SolWeeklyGoal {
  targetSol: number;
  targetPct: number;
  startPortfolio: number;
  currentProfitSol: number;
  phase: 'idle' | 'warming_up' | 'building' | 'accelerating' | 'cruising' | 'pushing' | 'target_reached';
  weekStart: number;
  winStreak: number;
  tradeHistory: Array<{
    timestamp: string;
    symbol: string;
    sol: number;
    gainPct: number;
    outcome: 'WIN' | 'LOSS';
    strategy: string;
  }>;
}

export interface AgentConsensusResult {
  symbol: string;
  quantVerdict: 'CONFIRM_BUY' | 'WATCH' | 'SKIP';
  quantScore: number;
  gptVerdict: string;
  consensus: 'STRONG_CONFIRM' | 'STRONG_SKIP' | 'CAUTION' | 'WATCH';
  timestamp: string;
}

interface SolEngineState {
  isRunning: boolean;
  config: SolEngineConfig;
  lastScanAt: number;
  lastTokenSnapshot: Record<string, { volume: number; price: number; signal: string; confidence: number }>;
  lastTriggerAt: Record<string, number>;
  activityFeed: SolActivityEntry[];
  signalWeights: Record<string, number>;
  kellyStats: Record<string, { wins: number; losses: number; totalGainPct: number }>;
  sessionHighWatermark: number;
  currentPortfolioValue: number;
  shieldActive: boolean;
  scanTimer: NodeJS.Timeout | null;
  exitTimer: NodeJS.Timeout | null;
  exitMonitorInFlight: boolean;
  isScanning: boolean; // in-flight guard — prevents overlapping/surge-triggered parallel scans
  lastResults: TokenAnalysis[];
  lastMacro: CryptoMacroContext | null;
  weeklyGoal: SolWeeklyGoal;
  activeStrategy: string;
  activeStrategies: string[];
  lastAgentConsensus: AgentConsensusResult[];
  autoTradeEnabled: boolean;
  liveTradeEnabled: boolean;
  paperPositions: SolAutoPosition[];
  closedPaperPositions: SolAutoPosition[];
  livePositions: SolAutoPosition[];
  closedLivePositions: SolAutoPosition[];
  shadowPositions: SolAutoPosition[];
  closedShadowPositions: SolAutoPosition[];
  pendingSignals: SolPendingSignal[];
  pendingExits: SolPendingExit[];
  signalCooldowns: Map<string, number>; // mint -> timestamp of last rejection/failure
  autoTradeTP: number;
  autoTradeSL: number;
  autoTrailActivationPct: number;
  autoTrailDistancePct: number;
  paperTradeSize: number;       // fixed SOL per paper trade (0 = use portfolio fraction)
  // Compounding system
  compoundMode: boolean;
  compoundRate: number;         // 0–100: % of profit/loss to fold back into paper capital
  paperBaseCapital: number;     // starting SOL the user allocated for paper trading
  paperPortfolioValue: number;  // current compounded paper portfolio value
  paperPortfolioHistory: Array<{ t: number; v: number }>; // sparkline (up to 50 points)
  autoTradeStats: {
    totalTrades: number;
    wins: number;
    losses: number;
    totalPnlPct: number;
    bestTradePct: number;
    worstTradePct: number;
  };
  aiReviewCache: Record<string, { ts: number; result: any[] }>;
  _adaptiveStrategy?: string; // current auto-selected strategy when in adaptive mode
  serverWalletBalance: number;   // live on-chain SOL balance (refreshed each scan cycle)
  lastWalletRefreshAt: number;   // epoch ms — throttle RPC calls to once per minute
  // Risk controls state
  dailyTradeCount: number;   // # of trades taken today (resets at UTC midnight)
  dailyTradeDate: string;    // YYYY-MM-DD of current counting day
  // Liquidity watchdog per-position tracking (shadow/paper only).
  watchState: Record<string, {
    lastPrintAt: number; lastChangeAt: number; lastSeenPrice: number;
    badStreak: number; uncStreak: number; alerted: string;
  }>;
  watchCounts: { watch: number; dead: number };
}

const DEX_NAMES = ['raydium', 'orca', 'meteora', 'pumpfun', 'jupiter'];

export const SOL_STRATEGIES: SolStrategy[] = [
  {
    id: 'momentum_surfer',
    name: 'Momentum Surfer',
    icon: '🏄',
    description: 'Rides strong directional price momentum with buy pressure confirmation',
    minConfidence: 70,
    maxRisk: 'MEDIUM',
    baseFraction: 0.03,
    minSignal: 'BUY',
    holdTarget: '1–4h',
  },
  {
    id: 'breakout_hunter',
    name: 'Breakout Hunter',
    icon: '🚀',
    description: 'Targets tokens breaking out of consolidation on strong buy signals',
    minConfidence: 75,
    maxRisk: 'MEDIUM',
    baseFraction: 0.025,
    minSignal: 'STRONG_BUY',
    holdTarget: '30min–2h',
  },
  {
    id: 'dip_sniper',
    name: 'Dip Sniper',
    icon: '🎯',
    description: 'Enters on brief pullbacks in overall uptrends — low risk entries',
    minConfidence: 68,
    maxRisk: 'LOW',
    baseFraction: 0.02,
    minSignal: 'BUY',
    holdTarget: '2–8h',
  },
  {
    id: 'meme_velocity',
    name: 'Meme Velocity',
    icon: '⚡',
    description: 'Captures explosive meme token moves with quick in-out on Pump.fun',
    minConfidence: 65,
    maxRisk: 'HIGH',
    baseFraction: 0.04,
    minSignal: 'BUY',
    holdTarget: '10–15min',
    dexPreference: 'pumpfun',
  },
  {
    id: 'pump_scalp_60',
    name: 'Pump Scalp 60',
    icon: '⏱️',
    description: 'The top pump.fun traders\' playbook, as a strategy: only enters a pump.fun token that is exploding — up 40%+ within the last hour with buyers dominating — and is OUT within 60 minutes no matter what. Pump.fun is pump-and-dump: get in fast, get out fast, never hold.',
    minConfidence: 60,
    maxRisk: 'HIGH',
    baseFraction: 0.03,
    minSignal: 'BUY',
    holdTarget: '≤60min',
    dexPreference: 'pumpfun',
    maxHoldMinutes: 60,
    shadowTest: true,
  },
  {
    id: 'whale_follower',
    name: 'Whale Follower',
    icon: '🐋',
    description: 'Tracks large wallet accumulation patterns and high maker counts',
    minConfidence: 72,
    maxRisk: 'MEDIUM',
    baseFraction: 0.02,
    minSignal: 'BUY',
    holdTarget: '4–24h',
  },
  {
    id: 'volume_explosion',
    name: 'Volume Explosion',
    icon: '💥',
    description: 'Enters tokens with sudden 3x+ volume spikes on strong buy signals',
    minConfidence: 65,
    maxRisk: 'MEDIUM',
    baseFraction: 0.035,
    minSignal: 'STRONG_BUY',
    holdTarget: '20–45min',
  },
  {
    id: 'smart_money_flow',
    name: 'Smart Money Flow',
    icon: '🧠',
    description: 'Institutional-grade entries on high-confidence, low-risk accumulation',
    minConfidence: 78,
    maxRisk: 'LOW',
    baseFraction: 0.025,
    minSignal: 'STRONG_BUY',
    holdTarget: '1–3 days',
  },
  {
    id: 'liquidity_sweep',
    name: 'Liquidity Sweep',
    icon: '🌊',
    description: 'Scalps sharp moves after liquidity pool sweeps — small, frequent gains',
    minConfidence: 60,
    maxRisk: 'HIGH',
    baseFraction: 0.03,
    minSignal: 'BUY',
    holdTarget: '10–30min',
  },
  {
    id: 'order_flow_scalper',
    name: 'Order Flow Scalper',
    icon: '📊',
    description: 'Institutional order flow — enters when buy/sell delta diverges from price, signalling hidden accumulation or distribution',
    minConfidence: 70,
    maxRisk: 'MEDIUM',
    baseFraction: 0.025,
    minSignal: 'BUY',
    holdTarget: '15–60min',
  },
  {
    id: 'trend_rider',
    name: 'Trend Rider',
    icon: '📈',
    description: 'Rides established multi-hour uptrends with steady volume and consistent buy pressure — fewer, higher-quality entries that compound',
    minConfidence: 74,
    maxRisk: 'MEDIUM',
    baseFraction: 0.03,
    minSignal: 'BUY',
    holdTarget: '6–24h',
  },
  {
    id: 'fast_exit_scalp',
    name: 'Fast Exit Scalp',
    icon: '🏁',
    description: 'Shadow only: sweep-proxy + volume-burst entry, bank 1/3 into USDC at +0.5R and +1R, trail the rest, hard 90-second clock. Exit accuracy graded vs Momentum Surfer; fees/slippage modeled on every ladder sell.',
    minConfidence: 65,
    maxRisk: 'HIGH',
    baseFraction: 0.02,
    minSignal: 'BUY',
    holdTarget: '≤90s',
    maxHoldSeconds: FAST_EXIT_TIME_STOP_SEC,
    shadowTest: true,
  },
  {
    id: 'adaptive',
    name: 'Adaptive (Auto)',
    icon: '🤖',
    description: 'Auto-selects the best strategy each scan based on current market conditions — whale activity, breakouts, dips, macro bias',
    minConfidence: 68,
    maxRisk: 'MEDIUM',
    baseFraction: 0.03,
    minSignal: 'BUY',
    holdTarget: 'varies',
  },
];

const DEFAULT_CONFIG: SolEngineConfig = {
  dexFilter: 'all',
  minConfidence: 65,
  maxTokens: 10,
  useKelly: false,
  shieldEnabled: true,
  shieldThreshold: 10,
  adaptiveScan: true,
  aiMode: 'full',
  directionFilter: 'buy_only',
  riskPerTradePct: 1.0,
  maxDailyTrades: 0,
  stopOrdersEnabled: false,
};

const DEFAULT_WEEKLY_GOAL: SolWeeklyGoal = {
  targetSol: 0,
  targetPct: 0,
  startPortfolio: 0,
  currentProfitSol: 0,
  phase: 'idle',
  weekStart: 0,
  winStreak: 0,
  tradeHistory: [],
};

const engineStates = new Map<number, SolEngineState>();
// Synchronous guard against double-start: startSolEngine awaits DB work before it
// registers the new state, so two concurrent cold starts (boot-resume racing a
// user Start, or two API calls) could each build a separate state and each launch
// a runScan loop — two permanent loops on orphaned state objects the in-flight
// guard can't see. Reserve the userId synchronously for the duration of a start.
const startingSolUsers = new Set<number>();

// ── Encryption helpers for server wallet key ──────────────────────────────────
function getEncryptionKey(): Buffer {
  const seed = (process.env.DATABASE_URL || 'vedd-sol-engine-fallback') + 'sol-v1';
  return crypto.createHash('sha256').update(seed).digest();
}

function encryptWalletKey(plain: string): string {
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-cbc', getEncryptionKey(), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return iv.toString('hex') + ':' + enc.toString('hex');
}

function decryptWalletKey(ciphertext: string): string {
  const [ivHex, encHex] = ciphertext.split(':');
  const iv = Buffer.from(ivHex, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-cbc', getEncryptionKey(), iv);
  const dec = Buffer.concat([decipher.update(Buffer.from(encHex, 'hex')), decipher.final()]);
  return dec.toString('utf8');
}

// ── DB: persist settings + positions ─────────────────────────────────────────
async function saveEngineState(userId: number, state: SolEngineState): Promise<void> {
  try {
    await db.insert(solEngineSettings).values({
      userId,
      activeStrategy: state.activeStrategy,
      activeStrategies: state.activeStrategies as any,
      autoTradeEnabled: state.autoTradeEnabled,
      liveTradeEnabled: state.liveTradeEnabled,
      autoTradeTP: state.autoTradeTP,
      autoTradeSL: state.autoTradeSL,
      weeklyGoal: state.weeklyGoal as any,
      autoTradeStats: state.autoTradeStats as any,
      updatedAt: new Date(),
    } as any).onConflictDoUpdate({
      target: solEngineSettings.userId,
      set: {
        activeStrategy: state.activeStrategy,
        activeStrategies: state.activeStrategies as any,
        autoTradeEnabled: state.autoTradeEnabled,
        liveTradeEnabled: state.liveTradeEnabled,
        autoTradeTP: state.autoTradeTP,
        autoTradeSL: state.autoTradeSL,
        weeklyGoal: state.weeklyGoal as any,
        autoTradeStats: state.autoTradeStats as any,
        updatedAt: new Date(),
      } as any,
    });
  } catch (err) {
    console.error('[SolEngine] saveEngineState settings error:', err);
  }
}

async function upsertPosition(userId: number, pos: SolAutoPosition): Promise<void> {
  try {
    await db.insert(solEnginePositions).values({
      userId,
      positionId: pos.id,
      mode: pos.mode,
      symbol: pos.symbol,
      mint: pos.mint,
      entryPrice: pos.entryPrice,
      currentPrice: pos.currentPrice,
      targetPct: pos.targetPct,
      slPct: pos.slPct,
      size: pos.size,
      tokenAmount: pos.tokenAmount,
      decimals: pos.decimals,
      strategyId: pos.strategyId,
      txHash: pos.txHash,
      status: pos.status,
      openedAt: pos.openedAt,
      closedAt: pos.closedAt,
      closePnlPct: pos.closePnlPct,
      costPct: pos.costPct,
      grossPnlPct: pos.grossPnlPct,
      exitReason: pos.exitReason ?? pos.closeReason ?? null,
      peakPrice: pos.peakPrice ?? null,
      troughPrice: pos.troughPrice ?? null,
      trailingActive: pos.trailingActive ?? null,
      breakevenActive: pos.breakevenActive ?? null,
      partialGainPct: pos.partialGainPct ?? null,
      trailActivationPct: pos.trailActivationPct ?? null,
      trailDistancePct: pos.trailDistancePct ?? null,
      maxHoldMinutes: pos.maxHoldMinutes ?? null,
      updatedAt: new Date(),
    }).onConflictDoUpdate({
      target: solEnginePositions.positionId,
      set: {
        currentPrice: pos.currentPrice,
        status: pos.status,
        closedAt: pos.closedAt,
        closePnlPct: pos.closePnlPct,
        costPct: pos.costPct,
        grossPnlPct: pos.grossPnlPct,
        exitReason: pos.exitReason ?? pos.closeReason ?? null,
        peakPrice: pos.peakPrice ?? null,
        troughPrice: pos.troughPrice ?? null,
        trailingActive: pos.trailingActive ?? null,
        breakevenActive: pos.breakevenActive ?? null,
        partialGainPct: pos.partialGainPct ?? null,
        trailActivationPct: pos.trailActivationPct ?? null,
        trailDistancePct: pos.trailDistancePct ?? null,
        maxHoldMinutes: pos.maxHoldMinutes ?? null,
        tokenAmount: pos.tokenAmount,
        updatedAt: new Date(),
      },
    });
  } catch (err) {
    console.error('[SolEngine] upsertPosition error:', err);
  }
}

async function loadEngineStateFromDb(userId: number, state: SolEngineState): Promise<void> {
  try {
    const [settings] = await db.select().from(solEngineSettings).where(eq(solEngineSettings.userId, userId));
    if (settings) {
      state.activeStrategy = settings.activeStrategy;
      state.activeStrategies = (settings.activeStrategies as string[]) || [settings.activeStrategy];
      state.autoTradeEnabled = settings.autoTradeEnabled;
      state.liveTradeEnabled = settings.liveTradeEnabled;
      state.autoTradeTP = settings.autoTradeTP;
      state.autoTradeSL = settings.autoTradeSL;
      state.autoTrailActivationPct = (settings as any).autoTrailActivationPct ?? 4;
      state.autoTrailDistancePct = (settings as any).autoTrailDistancePct ?? 3;
      if (settings.weeklyGoal && typeof settings.weeklyGoal === 'object') {
        state.weeklyGoal = { ...DEFAULT_WEEKLY_GOAL, ...(settings.weeklyGoal as Partial<SolWeeklyGoal>) };
      }
      if (settings.autoTradeStats && typeof settings.autoTradeStats === 'object') {
        state.autoTradeStats = { ...state.autoTradeStats, ...(settings.autoTradeStats as any) };
      }

      // ── Auto-populate portfolio value from server wallet balance ─────────
      // currentPortfolioValue = 0 silently blocks ALL trades (sizeSOL = 0).
      // If a server wallet is configured, fetch its live balance so the
      // engine can size positions correctly without manual portfolio entry.
      if (settings.serverWalletKey && state.currentPortfolioValue <= 0) {
        try {
          const privateKeyBase58 = decryptWalletKey(settings.serverWalletKey);
          const { Keypair, Connection } = await import('@solana/web3.js');
          const bs58 = (await import('bs58')).default;
          const keypair = Keypair.fromSecretKey(bs58.decode(privateKeyBase58));
          const rpcUrl = process.env.SOLANA_RPC_URL || 'https://mainnet.helius-rpc.com/?api-key=15319bf4-5b40-4958-ac8d-6313aa55eb92';
          const connection = new Connection(rpcUrl, { commitment: 'confirmed' });
          const lamports = await connection.getBalance(keypair.publicKey);
          const solBalance = lamports / 1e9;
          if (solBalance > 0) {
            state.currentPortfolioValue = solBalance;
            console.log(`[SolEngine] Auto-set portfolio value from server wallet: ${solBalance.toFixed(4)} SOL`);
          }
        } catch (walletErr) {
          console.warn('[SolEngine] Could not fetch server wallet balance for portfolio init:', walletErr);
        }
      }
    }

    const positions = await db.select().from(solEnginePositions).where(eq(solEnginePositions.userId, userId));
    for (const row of positions) {
      const pos: SolAutoPosition = {
        id: row.positionId,
        symbol: row.symbol,
        mint: row.mint,
        entryPrice: row.entryPrice,
        currentPrice: row.currentPrice,
        targetPct: row.targetPct,
        slPct: row.slPct,
        size: row.size,
        tokenAmount: row.tokenAmount,
        decimals: row.decimals,
        strategyId: row.strategyId,
        txHash: row.txHash || undefined,
        mode: row.mode as 'paper' | 'live' | 'shadow',
        status: row.status as 'open' | 'closed',
        openedAt: row.openedAt,
        closedAt: row.closedAt || undefined,
        closePnlPct: row.closePnlPct ?? undefined,
        costPct: row.costPct ?? undefined,
        grossPnlPct: row.grossPnlPct ?? undefined,
        exitReason: row.exitReason ?? undefined,
        peakPrice: (row as any).peakPrice ?? undefined,
        troughPrice: (row as any).troughPrice ?? undefined,
        trailingActive: (row as any).trailingActive ?? undefined,
        breakevenActive: (row as any).breakevenActive ?? undefined,
        partialGainPct: (row as any).partialGainPct ?? undefined,
        trailActivationPct: (row as any).trailActivationPct ?? undefined,
        trailDistancePct: (row as any).trailDistancePct ?? undefined,
        maxHoldMinutes: (row as any).maxHoldMinutes ?? undefined,
      };
      if (pos.mode === 'paper') {
        if (pos.status === 'open') state.paperPositions.push(pos);
        else state.closedPaperPositions.push(pos);
      } else if (pos.mode === 'shadow') {
        if (pos.status === 'open') state.shadowPositions.push(pos);
        else state.closedShadowPositions.push(pos);
      } else {
        if (pos.status === 'open') state.livePositions.push(pos);
        else state.closedLivePositions.push(pos);
      }
    }
    console.log(`[SolEngine] Loaded state for user ${userId}: ${positions.length} positions restored`);
  } catch (err) {
    console.error('[SolEngine] loadEngineStateFromDb error:', err);
  }
}

// ── Fresh price fetch BY MINT (independent of the trending scan) ─────────────
// FIX 1: open positions must be marked continuously even after a token stops
// trending, otherwise TP/SL never evaluate and positions get stuck open forever.
// Batches DexScreener's tokens endpoint (highest-liquidity pair per mint), then
// fills any misses via Jupiter's price API. Every network call is guarded so a
// price-fetch failure can never crash the monitor cycle — it returns whatever it
// managed to gather.
export interface SolMintMark { price: number; liquidityUsd: number | null; volume24h: number | null }
/** By-mint marks WITH liquidity/volume (watchdog collapse inputs). */
async function fetchMintMarks(mints: string[]): Promise<Record<string, SolMintMark>> {
  const marks: Record<string, SolMintMark> = {};
  const out: Record<string, number> = {};
  const unique = Array.from(new Set(mints.filter(Boolean)));
  if (unique.length === 0) return marks;

  // DexScreener — up to 30 mints per call. Take the highest-liquidity pair per mint.
  for (let i = 0; i < unique.length; i += 30) {
    const batch = unique.slice(i, i + 30);
    try {
      const resp = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${batch.join(',')}`, { signal: AbortSignal.timeout(5000) });
      if (!resp.ok) continue;
      const data = await resp.json();
      const pairs: any[] = data?.pairs || [];
      const bestLiq: Record<string, number> = {};
      for (const pair of pairs) {
        if (pair?.chainId && pair.chainId !== 'solana') continue;
        const mint = pair?.baseToken?.address;
        if (!mint) continue;
        const price = parseFloat(pair?.priceUsd) || 0;
        const liq = pair?.liquidity?.usd || 0;
        if (price <= 0) continue;
        if (out[mint] === undefined || liq > (bestLiq[mint] ?? -1)) {
          out[mint] = price;
          bestLiq[mint] = liq;
          marks[mint] = { price, liquidityUsd: liq || null, volume24h: pair?.volume?.h24 ?? null };
        }
      }
    } catch (err) {
      console.warn('[SolEngine] fetchPricesByMint DexScreener batch failed:', err instanceof Error ? err.message : err);
    }
  }

  // Jupiter fallback for any mint DexScreener missed (v3; v2 is gone).
  const missing = unique.filter(m => !(out[m] > 0));
  if (missing.length > 0) {
    const jp = await fetchJupiterPrices(missing).catch(() => ({} as Record<string, number>));
    for (const mint of missing) if (jp[mint] > 0) { out[mint] = jp[mint]; marks[mint] = { price: jp[mint], liquidityUsd: null, volume24h: null }; }
  }

  return marks;
}

async function fetchPricesByMint(mints: string[]): Promise<Record<string, number>> {
  const marks = await fetchMintMarks(mints);
  const out: Record<string, number> = {};
  for (const [mint, m] of Object.entries(marks)) out[mint] = m.price;
  return out;
}

// ── Liquidity watchdog wiring (queue 3, shadow/paper only) ─────────────────
type WatchTrack = SolEngineState['watchState'][string];
function watchTrack(state: SolEngineState, pos: SolAutoPosition, fresh: number): WatchTrack & { noPrintMs: number; staleMs: number } {
  const now = Date.now();
  let t = state.watchState[pos.id];
  if (!t) {
    t = state.watchState[pos.id] = {
      lastPrintAt: new Date(pos.openedAt).getTime() || now,
      lastChangeAt: now, lastSeenPrice: pos.currentPrice,
      badStreak: 0, uncStreak: 0, alerted: '',
    };
  }
  const noPrintMs = fresh > 0 ? 0 : Math.max(0, now - t.lastPrintAt);
  if (fresh > 0) {
    t.lastPrintAt = now;
    if (fresh !== t.lastSeenPrice) { t.lastSeenPrice = fresh; t.lastChangeAt = now; }
  }
  return Object.assign(t, { noPrintMs, staleMs: Math.max(0, now - t.lastChangeAt) });
}
function scanMarkMap(state: SolEngineState): Record<string, { liquidity: number; volume: number }> {
  const m: Record<string, { liquidity: number; volume: number }> = {};
  for (const r of state.lastResults) {
    if (r.token.address) m[r.token.address] = { liquidity: r.token.liquidity || 0, volume: r.token.volume24h || 0 };
  }
  return m;
}
function watchdogFor(
  userId: number, state: SolEngineState, pos: SolAutoPosition,
  mode: 'paper' | 'shadow', maxHoldMs: number, fresh: number,
  marks: Record<string, SolMintMark>, feedAlive: boolean,
): { verdict: SolWatchVerdict; track: WatchTrack } {
  const track = watchTrack(state, pos, fresh);
  const mark = marks[pos.mint];
  const scan = scanMarkMap(state)[pos.mint];
  const verdict = solWatchdogVerdict({
    mode, ageMs: Date.now() - new Date(pos.openedAt).getTime(), maxHoldMs,
    entryPrice: pos.entryPrice,
    lastGoodPrice: pos.currentPrice > 0 ? pos.currentPrice : pos.entryPrice,
    freshPrice: fresh > 0 ? fresh : null,
    badPrintStreak: track.badStreak, unconfirmedStreak: track.uncStreak,
    noPrintMs: track.noPrintMs, stalePriceMs: track.staleMs,
    liquidityUsd: mark?.liquidityUsd ?? (scan?.liquidity || null),
    entryLiquidityUsd: pos.entryLiquidityUsd ?? null,
    volume24h: mark?.volume24h ?? (scan?.volume || null),
    entryVolume24h: pos.entryVolume24h ?? null,
    feedAlive,
  });
  if (verdict.level === 'watch') state.watchCounts.watch++;
  if (verdict.level === 'dead') state.watchCounts.dead++;
  const key = verdict.signals.join(',') + (verdict.forceClose ? '|force' : '');
  if (verdict.signals.length && track.alerted !== key) {
    track.alerted = key;
    const action = verdict.forceClose
      ? `FORCED graded terminal close (${verdict.exitReason}, gross ${verdict.exitGrossPct?.toFixed(1)}%) — ${mode} only, no live trade`
      : 'watching — no action yet';
    addActivity(state, {
      type: 'info',
      message: `🐕 Liquidity watchdog: ${pos.symbol} (${mode}) ${verdict.signals.join(', ')} → ${action}`,
    });
    noteSolWatchdogAlert(userId, {
      symbol: pos.symbol, mode, signals: verdict.signals, action,
      forcedClose: verdict.forceClose,
    });
  }
  return { verdict, track };
}

// ── Terminal-state reconciler for un-exitable live positions ─────────────────
// FIX 4/5: give a live position a TERMINAL 'closed' state when it can never be
// sold normally (sell repeatedly failed, or it holds zero tokens). This stops it
// counting as open forever. Logged loudly for manual on-chain handling.
function finalizeAbandonedPosition(userId: number, state: SolEngineState, pos: SolAutoPosition, reason: string): void {
  const gainPct = pos.entryPrice > 0 ? ((pos.currentPrice - pos.entryPrice) / pos.entryPrice) * 100 : 0;
  pos.status = 'closed';
  pos.closedAt = new Date().toISOString();
  pos.closePnlPct = gainPct;
  pos.closeReason = 'abandoned';
  pos.exitReason = reason;
  state.livePositions = state.livePositions.filter(p => p.id !== pos.id);
  state.closedLivePositions.unshift(pos);
  if (state.closedLivePositions.length > 50) state.closedLivePositions = state.closedLivePositions.slice(0, 50);
  addActivity(state, {
    type: 'live_sell',
    message: `🚨 ABANDONED: ${pos.symbol} marked closed (${reason}) — could not exit on-chain. MANUAL HANDLING REQUIRED. mint: ${pos.mint} | tokenAmount: ${pos.tokenAmount}`,
  });
  console.error(`[SolEngine] ABANDONED position ${pos.id} (${pos.symbol}) reason=${reason} mint=${pos.mint} tokenAmount=${pos.tokenAmount}`);
  upsertPosition(userId, pos).catch(() => {});
  saveEngineState(userId, state).catch(() => {});
}

// ── Server-side Jupiter sell execution ───────────────────────────────────────
async function executeServerSideSell(userId: number, pos: SolAutoPosition, reason: 'tp' | 'sl', state: SolEngineState): Promise<boolean> {
  try {
    const [settings] = await db.select({ serverWalletKey: solEngineSettings.serverWalletKey })
      .from(solEngineSettings).where(eq(solEngineSettings.userId, userId));
    if (!settings?.serverWalletKey) return false;

    const privateKeyBase58 = decryptWalletKey(settings.serverWalletKey);
    const { Keypair, Connection, VersionedTransaction } = await import('@solana/web3.js');
    const bs58 = (await import('bs58')).default;
    const secretKey = bs58.decode(privateKeyBase58);
    const keypair = Keypair.fromSecretKey(secretKey);

    const SOL_MINT = 'So11111111111111111111111111111111111111112';
    const amount = Math.floor(pos.tokenAmount);
    if (amount <= 0) {
      // Nothing to sell — reconcile to a terminal state (FIX 5).
      finalizeAbandonedPosition(userId, state, pos, `${reason}_zero_amount`);
      return true;
    }

    const rpcUrl = process.env.SOLANA_RPC_URL || 'https://mainnet.helius-rpc.com/?api-key=15319bf4-5b40-4958-ac8d-6313aa55eb92';
    const connection = new Connection(rpcUrl, { commitment: 'confirmed' });

    // FIX 4: confirm the sell on-chain (err===null) and retry with escalating
    // slippage before treating it as closed. A signature alone is NOT a fill.
    const slippageLadder = [300, 800, 1500];
    let signature: string | null = null;
    for (let attempt = 0; attempt < slippageLadder.length; attempt++) {
      const slippageBps = slippageLadder[attempt];
      try {
        const quoteResp = await fetch(
          `https://quote-api.jup.ag/v6/quote?inputMint=${pos.mint}&outputMint=${SOL_MINT}&amount=${amount}&slippageBps=${slippageBps}`
        );
        if (!quoteResp.ok) continue;
        const quote = await quoteResp.json();
        if (quote?.error) continue;

        const swapResp = await fetch('https://quote-api.jup.ag/v6/swap', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            quoteResponse: quote,
            userPublicKey: keypair.publicKey.toBase58(),
            wrapAndUnwrapSol: true,
            dynamicComputeUnitLimit: true,
            prioritizationFeeLamports: 'auto',
          }),
        });
        if (!swapResp.ok) continue;
        const { swapTransaction } = await swapResp.json();
        if (!swapTransaction) continue;

        const txBuffer = Buffer.from(swapTransaction, 'base64');
        const transaction = VersionedTransaction.deserialize(txBuffer);
        transaction.sign([keypair]);
        const sig = await connection.sendRawTransaction(transaction.serialize(), { skipPreflight: true, maxRetries: 3 });

        // Confirm on-chain — only a null err counts as a real fill.
        let ok = false;
        try {
          const latest = await connection.getLatestBlockhash('confirmed');
          const conf = await connection.confirmTransaction(
            { signature: sig, blockhash: latest.blockhash, lastValidBlockHeight: latest.lastValidBlockHeight },
            'confirmed'
          );
          ok = !conf.value.err;
        } catch {
          // confirmTransaction timed out — poll signature status up to ~40s.
          for (let i = 0; i < 20; i++) {
            await new Promise(r => setTimeout(r, 2000));
            try {
              const st = await connection.getSignatureStatuses([sig]);
              const s = st.value[0];
              if (s && (s.confirmationStatus === 'confirmed' || s.confirmationStatus === 'finalized')) { ok = !s.err; break; }
              if (s && s.err) { ok = false; break; }
            } catch { /* keep polling */ }
          }
        }
        if (ok) { signature = sig; break; }
        addActivity(state, {
          type: 'live_sell',
          message: `↻ Sell attempt ${attempt + 1}/${slippageLadder.length} unconfirmed for ${pos.symbol} (slippage ${slippageBps}bps) — retrying`,
        });
      } catch (attemptErr) {
        console.warn(`[SolEngine] sell attempt ${attempt + 1} failed:`, attemptErr instanceof Error ? attemptErr.message : attemptErr);
      }
    }

    if (!signature) {
      // FIX 4: all retries failed — TERMINAL abandoned state so it stops counting as open.
      finalizeAbandonedPosition(userId, state, pos, 'abandoned_sell_failed');
      return true;
    }

    const gainPct = pos.entryPrice > 0 ? ((pos.currentPrice - pos.entryPrice) / pos.entryPrice) * 100 : 0;
    const label = reason === 'tp' ? 'TP ✅' : 'SL 🛡️';

    // Close the position
    pos.status = 'closed';
    pos.closedAt = new Date().toISOString();
    pos.closePnlPct = gainPct;
    state.livePositions = state.livePositions.filter(p => p.id !== pos.id);
    state.closedLivePositions.unshift(pos);
    if (state.closedLivePositions.length > 50) state.closedLivePositions = state.closedLivePositions.slice(0, 50);

    const isWin = gainPct >= 0;
    state.autoTradeStats.totalTrades++;
    state.autoTradeStats.totalPnlPct += gainPct;
    if (isWin) {
      state.autoTradeStats.wins++;
      if (gainPct > state.autoTradeStats.bestTradePct) state.autoTradeStats.bestTradePct = gainPct;
    } else {
      state.autoTradeStats.losses++;
      if (gainPct < state.autoTradeStats.worstTradePct) state.autoTradeStats.worstTradePct = gainPct;
    }

    // Update DEX/strategy weights and Kelly stats from this live auto-close
    // Was keyed by pos.strategyId (e.g. 'momentum_surfer'), while every read
    // (computeAutoSolSize) looks up by DEX (e.g. 'raydium'/'orca'). Every close
    // wrote win/loss history under a key sizing never consulted — Kelly sizing
    // was a permanent no-op. pos.dex is only present on positions opened after
    // this fix; 'unknown' is the correct bucket for older ones, not a silent miss.
    const dexKeyLive = (pos.dex || 'unknown').toLowerCase().replace(/[^a-z]/g, '') || 'unknown';
    if (!state.signalWeights[dexKeyLive]) state.signalWeights[dexKeyLive] = 1.0;
    if (!state.kellyStats[dexKeyLive]) state.kellyStats[dexKeyLive] = { wins: 0, losses: 0, totalGainPct: 0 };
    if (isWin) {
      state.signalWeights[dexKeyLive] = Math.min(2.0, state.signalWeights[dexKeyLive] + 0.05);
      state.kellyStats[dexKeyLive].wins++;
      state.kellyStats[dexKeyLive].totalGainPct += Math.abs(gainPct);
      state.weeklyGoal.winStreak = (state.weeklyGoal.winStreak || 0) + 1;
    } else {
      state.signalWeights[dexKeyLive] = Math.max(0.2, state.signalWeights[dexKeyLive] - 0.08);
      state.kellyStats[dexKeyLive].losses++;
      state.weeklyGoal.winStreak = 0;
    }
    if (state.weeklyGoal.phase !== 'idle') {
      state.weeklyGoal.currentProfitSol += pos.size * (gainPct / 100);
      state.weeklyGoal.tradeHistory.unshift({
        timestamp: new Date().toISOString(),
        symbol: pos.symbol,
        sol: pos.size,
        gainPct,
        outcome: isWin ? 'WIN' : 'LOSS',
        strategy: pos.strategyId || state.activeStrategy,
      });
      if (state.weeklyGoal.tradeHistory.length > 100) state.weeklyGoal.tradeHistory = state.weeklyGoal.tradeHistory.slice(0, 100);
    }

    addActivity(state, {
      type: 'live_sell',
      message: `🤖 Server auto-sold ${pos.symbol} [${label}] ${gainPct >= 0 ? '+' : ''}${gainPct.toFixed(2)}% — TX: ${signature.slice(0, 16)}...`,
    });

    // Feed the self-learning brain with this live close.
    recordSolBrainOutcome({
      userId, symbol: pos.symbol, strategy: pos.strategyId || 'unknown', direction: 'long',
      returnPct: gainPct, holdingMinutes: Math.max(0, Math.round((Date.now() - new Date(pos.openedAt).getTime()) / 60000)),
      exitReason: reason, profitLoss: pos.size * (gainPct / 100),
    }).catch(() => {});

    upsertPosition(userId, pos).catch(() => {});
    saveEngineState(userId, state).catch(() => {});

    // Refresh wallet balance immediately after selling — bypass the 60s throttle
    state.lastWalletRefreshAt = 0;
    refreshServerWalletBalance(userId, state).catch(() => {});

    return true;
  } catch (err) {
    console.error('[SolEngine] executeServerSideSell error:', err);
    return false;
  }
}

// ── Server-side Jupiter BUY execution (mirrors executeServerSideSell) ────────
async function executeServerSideBuy(
  userId: number,
  signal: SolPendingSignal,
  state: SolEngineState
): Promise<boolean> {
  try {
    const [settings] = await db.select({ serverWalletKey: solEngineSettings.serverWalletKey })
      .from(solEngineSettings).where(eq(solEngineSettings.userId, userId));
    if (!settings?.serverWalletKey) return false;

    const privateKeyBase58 = decryptWalletKey(settings.serverWalletKey);
    const { Keypair, Connection, VersionedTransaction } = await import('@solana/web3.js');
    const bs58 = (await import('bs58')).default;
    const secretKey = bs58.decode(privateKeyBase58);
    const keypair = Keypair.fromSecretKey(secretKey);

    const SOL_MINT = 'So11111111111111111111111111111111111111112';
    const lamports = Math.floor(signal.sizeSOL * 1e9);
    if (lamports <= 0) return false;

    const quoteResp = await fetch(
      `https://quote-api.jup.ag/v6/quote?inputMint=${SOL_MINT}&outputMint=${signal.mint}&amount=${lamports}&slippageBps=200`
    );
    if (!quoteResp.ok) return false;
    const quote = await quoteResp.json();
    if (quote.error) {
      console.warn('[SolEngine] Jupiter buy quote error:', quote.error);
      return false;
    }

    const swapResp = await fetch('https://quote-api.jup.ag/v6/swap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        quoteResponse: quote,
        userPublicKey: keypair.publicKey.toBase58(),
        wrapAndUnwrapSol: true,
        dynamicComputeUnitLimit: true,
        prioritizationFeeLamports: 'auto',
      }),
    });
    if (!swapResp.ok) return false;
    const { swapTransaction } = await swapResp.json();

    const txBuffer = Buffer.from(swapTransaction, 'base64');
    const transaction = VersionedTransaction.deserialize(txBuffer);
    transaction.sign([keypair]);

    const rpcUrl = process.env.SOLANA_RPC_URL || 'https://mainnet.helius-rpc.com/?api-key=15319bf4-5b40-4958-ac8d-6313aa55eb92';
    const connection = new Connection(rpcUrl, { commitment: 'confirmed' });
    const signature = await connection.sendRawTransaction(transaction.serialize(), {
      skipPreflight: true,
      maxRetries: 3,
    });

    // FIX 3: confirm the swap on-chain BEFORE recording a position. A reverted
    // swap still returns a signature → phantom 'open'. Only proceed on err===null.
    let confirmedOk = false;
    try {
      const latest = await connection.getLatestBlockhash('confirmed');
      const conf = await connection.confirmTransaction(
        { signature, blockhash: latest.blockhash, lastValidBlockHeight: latest.lastValidBlockHeight },
        'confirmed'
      );
      confirmedOk = !conf.value.err;
    } catch {
      // confirmTransaction timed out — poll signature status up to ~60s.
      for (let i = 0; i < 30; i++) {
        await new Promise(r => setTimeout(r, 2000));
        try {
          const st = await connection.getSignatureStatuses([signature]);
          const s = st.value[0];
          if (s && (s.confirmationStatus === 'confirmed' || s.confirmationStatus === 'finalized')) { confirmedOk = !s.err; break; }
          if (s && s.err) { confirmedOk = false; break; }
        } catch { /* keep polling */ }
      }
    }

    if (!confirmedOk) {
      addActivity(state, {
        type: 'live_signal',
        message: `❌ Buy not confirmed — no position recorded: ${signal.symbol} (TX ${signature.slice(0, 16)}...). SOL not deployed.`,
      });
      return false;
    }

    // FIX 3: read the ACTUAL received SPL balance + real decimals for the bought
    // mint. Never record the quote estimate or a hardcoded decimals=9.
    let tokenAmount = 0;
    let decimals = 9;
    try {
      const { PublicKey } = await import('@solana/web3.js');
      const balResp = await connection.getParsedTokenAccountsByOwner(keypair.publicKey, { mint: new PublicKey(signal.mint) });
      for (const acc of balResp.value) {
        const info = acc.account?.data?.parsed?.info?.tokenAmount;
        if (info) {
          tokenAmount += Number(info.amount) || 0; // raw base units
          if (info.decimals != null) decimals = Number(info.decimals);
        }
      }
    } catch (balErr) {
      console.warn('[SolEngine] getParsedTokenAccountsByOwner failed after buy:', balErr instanceof Error ? balErr.message : balErr);
    }

    if (!(tokenAmount > 0)) {
      addActivity(state, {
        type: 'live_signal',
        message: `❌ Buy confirmed but zero token balance found — no position recorded: ${signal.symbol}. MANUAL CHECK (TX ${signature.slice(0, 16)}...).`,
      });
      return false;
    }

    const pos: SolAutoPosition = {
      id: `live_pos_${Date.now()}_${signal.symbol}`,
      symbol: signal.symbol,
      mint: signal.mint,
      entryPrice: signal.price,
      currentPrice: signal.price,
      targetPct: state.autoTradeTP,
      slPct: state.autoTradeSL,
      size: signal.sizeSOL,
      tokenAmount,
      decimals,
      strategyId: signal.strategyId,
      maxHoldMinutes: signal.maxHoldMinutes,
      mode: 'live',
      txHash: signature,
      openedAt: new Date().toISOString(),
      status: 'open',
      stopLossPrice: signal.stopLossPrice,
      takeProfitPrice: signal.takeProfitPrice,
      dex: signal.dex,
    };
    state.livePositions.push(pos);
    state.dailyTradeCount++; // counted here, not at signal creation — see the note above
    addActivity(state, {
      type: 'live_buy',
      message: `🤖 Server auto-bought ${signal.symbol} — ${signal.sizeSOL.toFixed(3)} SOL @ $${signal.price.toFixed(6)} | TX: ${signature.slice(0, 16)}... | TP: +${state.autoTradeTP}% | SL: -${state.autoTradeSL}%`,
    });
    upsertPosition(userId, pos).catch(() => {});
    saveEngineState(userId, state).catch(() => {});

    // Refresh wallet balance immediately after buying — bypass the 60s throttle
    state.lastWalletRefreshAt = 0;
    refreshServerWalletBalance(userId, state).catch(() => {});

    return true;
  } catch (err) {
    console.error('[SolEngine] executeServerSideBuy error:', err);
    return false;
  }
}

// ── Paper / shadow trading costs (2026-11-06) ────────────────────────────────
// Round-trip cost (DEX fee + slippage + price impact + tx fee, both sides) is
// stamped on each paper/shadow position at entry and taken off its recorded
// result at close. Model + env overrides: paper-costs.ts. Live is untouched.
const SOL_MINT_ADDR = 'So11111111111111111111111111111111111111112';
let _solUsdCache: { v: number; at: number } | null = null;
async function solUsdCached(): Promise<number | null> {
  if (_solUsdCache && Date.now() - _solUsdCache.at < 10 * 60_000) return _solUsdCache.v;
  const px = (await fetchPricesByMint([SOL_MINT_ADDR]).catch(() => ({} as Record<string, number>)))[SOL_MINT_ADDR];
  if (px > 0) { _solUsdCache = { v: px, at: Date.now() }; return px; }
  return _solUsdCache?.v ?? (Number(process.env.SOL_PAPER_SOL_USD_FALLBACK) || 150);
}
async function solPaperCostPct(dex: string | undefined, sizeSol: number, liquidityUsd: number | undefined): Promise<number> {
  const { estimateSolRoundTripCost } = await import('./paper-costs');
  const c = estimateSolRoundTripCost({ dex, sizeSol, solUsd: await solUsdCached(), liquidityUsd: liquidityUsd ?? null });
  return Math.round(c.roundTripPct * 100) / 100;
}

// ── Pump Scalp 60 gate ──────────────────────────────────────────────────────
// The pattern the top pump.fun wallets ride: a token making a HIGH
// percentage move inside a ~50–60 minute window, with buyers dominating
// that same window. Thresholds are env-tunable. Liquidity floor keeps the
// strategy out of pools too thin to exit from.
export const PUMP_SCALP_MIN_GAIN_1H_PCT = Number(process.env.PUMP_SCALP_MIN_GAIN_1H_PCT ?? 40);
export const PUMP_SCALP_MIN_LIQ_USD = Number(process.env.PUMP_SCALP_MIN_LIQ_USD ?? 10000);
export const PUMP_SCALP_MIN_BUY_RATIO = Number(process.env.PUMP_SCALP_MIN_BUY_RATIO ?? 0.55);

export function passesPumpScalpGate(token: TokenAnalysis['token']): boolean {
  if (token.dexSource !== 'pumpfun') return false;
  if ((token.priceChange1h ?? 0) < PUMP_SCALP_MIN_GAIN_1H_PCT) return false;
  if ((token.liquidity ?? 0) < PUMP_SCALP_MIN_LIQ_USD) return false;
  // Buy pressure inside the hot window: prefer the last-hour tape; when it
  // is too thin to judge (<10 trades), fall back to the 24h tape.
  const h1Total = (token.txnsH1?.buys ?? 0) + (token.txnsH1?.sells ?? 0);
  if (h1Total >= 10) {
    return (token.txnsH1.buys / h1Total) > PUMP_SCALP_MIN_BUY_RATIO;
  }
  const total = token.txns24h.buys + token.txns24h.sells;
  return total > 0 ? (token.txns24h.buys / total) > PUMP_SCALP_MIN_BUY_RATIO : false;
}

/** The effective max-hold for a position: the time stop stamped at entry
 *  (tightest across confirming strategies), else its own strategy's stop,
 *  else the global cap. The global cap always wins as an outer bound. */
export function effectiveMaxHoldMs(pos: SolAutoPosition): { ms: number; label: string } {
  const strat = SOL_STRATEGIES.find(s => s.id === pos.strategyId);
  const secs = (pos.maxHoldSeconds && pos.maxHoldSeconds > 0 ? pos.maxHoldSeconds : undefined) ?? strat?.maxHoldSeconds;
  if (secs && secs > 0 && secs * 1000 < SOL_MAX_HOLD_MS) {
    return { ms: secs * 1000, label: `${strat?.name ?? 'Strategy'} ${secs}-sec window` };
  }
  const stamped = pos.maxHoldMinutes && pos.maxHoldMinutes > 0 ? pos.maxHoldMinutes : undefined;
  const minutes = stamped ?? strat?.maxHoldMinutes;
  if (minutes && minutes > 0) {
    const stratMs = minutes * 60 * 1000;
    if (stratMs < SOL_MAX_HOLD_MS) return { ms: stratMs, label: `${strat?.name ?? 'Strategy'} ${minutes}-min window` };
  }
  return { ms: SOL_MAX_HOLD_MS, label: `${SOL_MAX_HOLD_HOURS}h max-hold` };
}

// ── Strategy-specific entry filters ─────────────────────────────────────────
// Each strategy has UNIQUE entry criteria beyond the shared confidence/risk gates.
// This is what actually differentiates whale accumulation from momentum, dip from bounce, etc.
function passesStrategyFilter(analysis: TokenAnalysis, strategy: SolStrategy): boolean {
  const token = analysis.token;
  const totalTxns = token.txns24h.buys + token.txns24h.sells;
  const buyRatio  = totalTxns > 0 ? token.txns24h.buys / totalTxns : 0.5;
  const avgTxSize = totalTxns > 0 ? token.volume24h / totalTxns : 0;
  const priceChg  = token.priceChange24h;

  switch (strategy.id) {
    case 'whale_follower':
      // Loosened: avgTxSize was >1000, now >200; makers was <150, now <500
      return avgTxSize > 200 && token.makers24h < 500 && buyRatio > 0.55 && analysis.whaleScore >= 60;

    case 'momentum_surfer':
      // Riding an existing price move — token already going up, volume confirming
      return priceChg >= 5 && priceChg <= 80 && buyRatio > 0.55 && token.volume24h >= 30000;

    case 'breakout_hunter':
      // Loosened: was 80K volume, now 30K; was >58% buy ratio, now >54%; was >=12%, now >=10%
      return priceChg >= 10 && priceChg <= 80 && token.volume24h >= 30000 && buyRatio > 0.54;

    case 'dip_sniper':
      // Price dropped BUT smart money is quietly accumulating at the low
      // Negative price change + STRONG buy ratio = accumulation, not panic selling
      return priceChg >= -40 && priceChg <= -4 && buyRatio > 0.62;

    case 'meme_velocity':
      // Extreme velocity pump — move fast, exit fast
      return priceChg >= 20 && token.volume24h >= 15000;

    case 'pump_scalp_60':
      // Top-trader pump pattern: explosive LAST-HOUR gain on pump.fun with
      // buyers dominating the same window. Exit side is the 60-minute
      // strategy max-hold in the monitors.
      return passesPumpScalpGate(token);

    case 'volume_explosion':
      // Massive volume surge — institutional attention or viral event
      return token.volume24h >= 250000 && buyRatio > 0.52;

    case 'smart_money_flow':
      // Loosened: makers24h now uses txns proxy so ≥50 instead of ≥150
      return analysis.riskLevel === 'LOW' && token.makers24h >= 50 && analysis.signal === 'STRONG_BUY';

    case 'liquidity_sweep':
      // Price bounced off a key level — recent dip/recovery with strong buying
      return priceChg >= -15 && priceChg <= 10 && buyRatio > 0.62 && analysis.sentimentScore >= 55;

    case 'order_flow_scalper':
      // Delta divergence proxy: buy ratio strongly positive while price hasn't moved yet
      // (price lags the buy/sell flow — classic order flow setup for SOL tokens)
      return buyRatio > 0.65 && priceChg >= -5 && priceChg <= 20 && token.volume24h >= 50000;

    case 'trend_rider':
      // Established, orderly uptrend: solid but not parabolic gain, healthy sustained
      // volume, consistent (not euphoric) buy pressure, and enough participants that
      // the trend isn't one whale — the highest-quality "boring" entries.
      return priceChg >= 8 && priceChg <= 60 && buyRatio > 0.56 && buyRatio < 0.80
        && token.volume24h >= 75000 && token.makers24h >= 40 && analysis.riskLevel !== 'HIGH';

    case 'fast_exit_scalp':
      return passesFastExitGate(token);

    case 'adaptive':
      // Adaptive mode delegates to the auto-selected strategy — always passes here
      return true;

    default:
      return true;
  }
}

// ── Adaptive strategy auto-selector ─────────────────────────────────────────
// Runs at the START of each scan cycle. Reads current market conditions from
// scan results + macro bias and picks the most appropriate strategy for this moment.
function selectAdaptiveSolStrategy(
  macro: CryptoMacroContext | null,
  scanResult: TokenAnalysis[],
): { strategyId: string; reason: string } {
  if (scanResult.length === 0) {
    return { strategyId: 'momentum_surfer', reason: 'No scan data — defaulting to momentum' };
  }

  // Measure market conditions from the current scan batch
  const counts = { whale: 0, dip: 0, breakout: 0, volExplosion: 0, meme: 0, smartMoney: 0, orderFlow: 0 };
  for (const t of scanResult) {
    const tt = t.token.txns24h.buys + t.token.txns24h.sells;
    const br = tt > 0 ? t.token.txns24h.buys / tt : 0.5;
    const avgTx = tt > 0 ? t.token.volume24h / tt : 0;
    const chg = t.token.priceChange24h;
    if (avgTx > 1000 && t.token.makers24h < 150 && t.whaleScore >= 65) counts.whale++;
    if (chg >= -40 && chg <= -4 && br > 0.62) counts.dip++;
    if (chg >= 12 && chg <= 70 && t.token.volume24h >= 80000) counts.breakout++;
    if (t.token.volume24h >= 250000) counts.volExplosion++;
    if (chg >= 20 && ((t.token.dexSource === 'pumpfun') || (t.token.dexId || '').toLowerCase().includes('pump'))) counts.meme++;
    if (t.riskLevel === 'LOW' && t.signal === 'STRONG_BUY' && t.token.makers24h >= 150) counts.smartMoney++;
    // Order flow proxy: strong buy delta but price not yet moved (delta leads price)
    if (br > 0.65 && chg >= -5 && chg <= 20 && t.token.volume24h >= 50000) counts.orderFlow++;
  }

  // RISK_OFF macro = be conservative
  if (macro?.bias === 'RISK_OFF') {
    if (counts.smartMoney >= 1) return { strategyId: 'smart_money_flow', reason: `RISK_OFF macro — ${counts.smartMoney} LOW-risk STRONG_BUY token(s). Institutional-grade entries only` };
    if (counts.dip >= 1)        return { strategyId: 'dip_sniper',       reason: `RISK_OFF macro — ${counts.dip} accumulation dip(s) with strong buy pressure. Cautious entries only` };
    return { strategyId: 'smart_money_flow', reason: 'RISK_OFF macro — conservative mode, waiting for institutional quality setups' };
  }

  // Abundance-based priority (pick the setup with the most confirmations)
  if (counts.volExplosion >= 2) return { strategyId: 'volume_explosion',  reason: `${counts.volExplosion} tokens with explosive volume (>$250K) — institutional attention confirmed` };
  if (counts.whale >= 2)        return { strategyId: 'whale_follower',    reason: `${counts.whale} tokens with real whale accumulation (large avg tx + concentrated wallets)` };
  if (counts.breakout >= 2)     return { strategyId: 'breakout_hunter',   reason: `${counts.breakout} confirmed breakout setups (12–70% move + volume >$80K)` };
  if (counts.meme >= 2)         return { strategyId: 'meme_velocity',     reason: `${counts.meme} meme tokens pumping on Pump.fun — velocity play` };
  if (counts.dip >= 2)          return { strategyId: 'dip_sniper',        reason: `${counts.dip} tokens dipping with smart-money accumulation` };
  if (counts.whale >= 1)        return { strategyId: 'whale_follower',    reason: `${counts.whale} whale accumulation token detected — follow the smart money` };
  if (counts.volExplosion >= 1) return { strategyId: 'volume_explosion',  reason: `${counts.volExplosion} explosive volume token — institutional move in progress` };

  if (counts.orderFlow >= 2)  return { strategyId: 'order_flow_scalper', reason: `${counts.orderFlow} tokens with strong buy delta but price not yet moved — order flow leading price, entry before the move` };

  // RISK_ON = ride the wave
  if (macro?.bias === 'RISK_ON') return { strategyId: 'momentum_surfer', reason: `RISK_ON macro — BTC/ETH/SOL all positive. Ride the momentum` };

  return { strategyId: 'momentum_surfer', reason: 'Mixed market — default momentum scan' };
}

// ── Strategy entry criteria descriptions (for AI prompt context) ─────────────
// Tells the AI reviewer exactly what each strategy is hunting for so it gives
// relevant, not generic, trade analysis in the confirm/skip reasoning.
function getStrategyEntryContext(strategyId: string): string {
  switch (strategyId) {
    case 'whale_follower':
      return 'ENTRY FILTER: avg transaction size >$1K (whale-sized, not retail), <150 unique wallets (concentrated accumulation), whale score ≥65, buy/sell ratio >58%. SKIP tokens with many small retail txns or scattered wallets.';
    case 'momentum_surfer':
      return 'ENTRY FILTER: price up 5–80%, buy ratio >55%, volume >$30K. Riding an existing uptrend. Skip flat or down tokens.';
    case 'breakout_hunter':
      return 'ENTRY FILTER: price up 12–70% (not overextended), volume >$80K, buy ratio >58%. STRONG_BUY preferred. Skip micro-cap low-volume setups.';
    case 'dip_sniper':
      return 'ENTRY FILTER: price DOWN 4–40% in 24h BUT buy ratio >62% (smart accumulation against the trend). Counter-trend entry — requires clear accumulation signal in the dip.';
    case 'meme_velocity':
      return 'ENTRY FILTER: price up >20%, Pump.fun preferred, high velocity short-lived pump. Quick in-out (10–15 min). Accept HIGH risk. Prioritise momentum and exit speed.';
    case 'pump_scalp_60':
      return 'ENTRY FILTER: Pump.fun tokens ONLY, up ≥40% in the LAST HOUR (not 24h), last-hour buys dominating sells, liquidity ≥$10K. This mirrors what top pump.fun wallets ride. HARD EXIT at 60 minutes regardless of P&L — pump-and-dump names are never held. Accept HIGH risk; speed over everything.';
    case 'volume_explosion':
      return 'ENTRY FILTER: 24h volume >$250K (institutional or viral event), buy ratio >52%. Volume is the primary signal — price direction secondary.';
    case 'smart_money_flow':
      return 'ENTRY FILTER: LOW risk ONLY, STRONG_BUY only, ≥150 unique wallets (distributed, not pumped), multi-day hold target. SKIP HIGH/EXTREME risk tokens.';
    case 'liquidity_sweep':
      return 'ENTRY FILTER: recent dip then bounce (price -15% to +10%), buy ratio >62%, sentiment ≥55. Quick scalp on a liquidity sweep bounce. Small size, fast exit.';
    case 'order_flow_scalper':
      return 'ENTRY FILTER: buy/sell ratio >65% (strong delta imbalance), price movement -5% to +20% (delta leading price — hasn\'t moved yet), volume >$50K. SKIP tokens where price has already moved >20% — you want to catch the move BEFORE price reacts to the flow. 15–60min hold. This is an institutional order flow play — buy pressure is accumulating before the price reflects it.';
    case 'adaptive':
      return 'ENTRY FILTER: adaptive mode — strategy selected each scan based on current conditions. Evaluate against the actual strategy in use this cycle.';
    default:
      return '';
  }
}

function createInitialState(config: SolEngineConfig): SolEngineState {
  return {
    isRunning: false,
    config,
    lastScanAt: 0,
    lastTokenSnapshot: {},
    lastTriggerAt: {},
    activityFeed: [],
    signalWeights: Object.fromEntries(DEX_NAMES.map(d => [d, 1.0])),
    kellyStats: Object.fromEntries(DEX_NAMES.map(d => [d, { wins: 0, losses: 0, totalGainPct: 0 }])),
    sessionHighWatermark: 0,
    currentPortfolioValue: 0,
    shieldActive: false,
    scanTimer: null,
    exitTimer: null,
    exitMonitorInFlight: false,
    isScanning: false,
    lastResults: [],
    lastMacro: null,
    weeklyGoal: { ...DEFAULT_WEEKLY_GOAL },
    activeStrategy: 'momentum_surfer',
    activeStrategies: ['momentum_surfer'],
    lastAgentConsensus: [],
    autoTradeEnabled: false,
    liveTradeEnabled: false,
    paperPositions: [],
    closedPaperPositions: [],
    livePositions: [],
    closedLivePositions: [],
    shadowPositions: [],
    closedShadowPositions: [],
    pendingSignals: [],
    pendingExits: [],
    signalCooldowns: new Map(),
    autoTradeTP: 8,
    autoTradeSL: 4,
    autoTrailActivationPct: 4,
    autoTrailDistancePct: 3,
    paperTradeSize: 0,
    compoundMode: false,
    compoundRate: 100,
    paperBaseCapital: 0,
    paperPortfolioValue: 0,
    paperPortfolioHistory: [],
    autoTradeStats: { totalTrades: 0, wins: 0, losses: 0, totalPnlPct: 0, bestTradePct: 0, worstTradePct: 0 },
    aiReviewCache: {},
    serverWalletBalance: 0,
    lastWalletRefreshAt: 0,
    dailyTradeCount: 0,
    dailyTradeDate: '',
    watchState: {},
    watchCounts: { watch: 0, dead: 0 },
  };
}

function addActivity(state: SolEngineState, entry: Omit<SolActivityEntry, 'timestamp'>) {
  state.activityFeed.unshift({ ...entry, timestamp: new Date().toISOString() });
  if (state.activityFeed.length > 100) state.activityFeed = state.activityFeed.slice(0, 100);
}

function getAdaptiveScanInterval(config: SolEngineConfig): number {
  if (!config.adaptiveScan) return 60000;
  const hourUtc = new Date().getUTCHours();
  const dayUtc = new Date().getUTCDay();
  if (dayUtc === 0 || dayUtc === 6) return 120000;
  if (hourUtc >= 13 && hourUtc < 20) return 30000;
  if (hourUtc >= 7 && hourUtc < 13) return 60000;
  return 120000;
}

function calculateSolKellySize(wins: number, losses: number, totalGainPct: number, portfolioSol: number): number {
  const total = wins + losses;
  if (total < 3 || portfolioSol <= 0) return 0;
  const winRate = wins / total;
  const avgGain = wins > 0 ? totalGainPct / wins / 100 : 0.5;
  const kelly = winRate - (1 - winRate) / Math.max(avgGain, 0.01);
  const fractional = Math.max(0.005, Math.min(0.15, kelly * 0.25));
  return Math.round(portfolioSol * fractional * 1000) / 1000;
}

function getPhaseMultiplier(phase: SolWeeklyGoal['phase'], winStreak: number): number {
  switch (phase) {
    case 'warming_up': return 0.8;
    case 'building': return 1.0;
    case 'accelerating': return 1.25;
    case 'cruising': return 1.0;
    case 'pushing': return Math.min(2.0, 1.5 + (winStreak >= 3 ? 0.25 : 0));
    case 'target_reached': return 0.5;
    default: return 1.0;
  }
}

function computeGoalPhase(goal: SolWeeklyGoal): SolWeeklyGoal['phase'] {
  if (goal.targetSol <= 0 || goal.phase === 'idle') return 'idle';
  const pct = goal.currentProfitSol / goal.targetSol;
  if (pct >= 1.0) return 'target_reached';
  if (pct >= 0.85) return 'pushing';
  if (pct >= 0.70) return 'cruising';
  if (pct >= 0.50) return 'accelerating';
  if (pct >= 0.20) return 'building';
  return 'warming_up';
}

const PAPER_DEFAULT_PORTFOLIO_SOL = 10; // virtual SOL used when no portfolio value is configured

function computeAutoSolSize(state: SolEngineState, dex: string, overrideStrategy?: SolStrategy, mode: 'paper' | 'live' = 'live'): number {
  // Fixed paper trade size overrides all fraction math
  if (mode === 'paper' && state.paperTradeSize > 0) return state.paperTradeSize;

  let portfolio: number;
  if (mode === 'paper') {
    // Paper: size off the PAPER bankroll — never the live wallet balance.
    // (currentPortfolioValue holds the server-wallet SOL, which is often just
    // dust; using it here rounded every paper size to 0 → zero paper trades.)
    // Priority: compounded pool (when compounding) → fixed paper base capital
    // → compounded pool even when compounding is off → live portfolio (only if
    // no paper capital is configured at all) → default virtual pool.
    portfolio = (state.compoundMode && state.paperPortfolioValue > 0)
      ? state.paperPortfolioValue
      : state.paperBaseCapital > 0
        ? state.paperBaseCapital
        : state.paperPortfolioValue > 0
          ? state.paperPortfolioValue
          : state.currentPortfolioValue > 0
            ? state.currentPortfolioValue
            : PAPER_DEFAULT_PORTFOLIO_SOL;
  } else {
    portfolio = state.currentPortfolioValue;
  }
  if (portfolio <= 0) return 0;

  // Weekend boost: Friday through Sunday, size up while FX is closed/thin.
  // Applied to the fraction BEFORE the 0.005-0.15 clamp below, same as every
  // other multiplier here (phase, Kelly) — the clamp is the real safety
  // ceiling and always wins; the boost only matters when there's room under it.
  const _sizeBoost = weekendBoostSizeMultiplier();

  // If riskPerTradePct is explicitly set (> 0), it overrides the strategy fraction
  const riskPct = state.config.riskPerTradePct;
  if (riskPct > 0) {
    const phaseMultiplier = getPhaseMultiplier(state.weeklyGoal.phase, state.weeklyGoal.winStreak);
    const riskFraction = (riskPct / 100) * phaseMultiplier * _sizeBoost;
    const capped = Math.max(0.005, Math.min(0.15, riskFraction));
    return Math.round(portfolio * capped * 1000) / 1000;
  }

  const strategy = overrideStrategy || SOL_STRATEGIES.find(s => s.id === state.activeStrategy) || SOL_STRATEGIES[0];
  const phaseMultiplier = getPhaseMultiplier(state.weeklyGoal.phase, state.weeklyGoal.winStreak);

  let fraction = strategy.baseFraction * phaseMultiplier;

  if (state.config.useKelly) {
    const stats = state.kellyStats[dex] || { wins: 0, losses: 0, totalGainPct: 0 };
    const kellySize = calculateSolKellySize(stats.wins, stats.losses, stats.totalGainPct, portfolio);
    if (kellySize > 0) {
      const kellyFrac = kellySize / portfolio;
      fraction = (fraction + kellyFrac) / 2;
    }
  }

  fraction = fraction * _sizeBoost;
  fraction = Math.max(0.005, Math.min(0.15, fraction));
  return Math.round(portfolio * fraction * 1000) / 1000;
}

function runQuantRulesAgent(
  token: TokenAnalysis,
  macroBias: string | null
): { verdict: 'CONFIRM_BUY' | 'WATCH' | 'SKIP'; score: number } {
  let score = 0;

  // Sentiment score
  if (token.sentimentScore > 70) score += 20;
  else if (token.sentimentScore >= 50) score += 5;
  else if (token.sentimentScore < 40) score -= 15;

  // Tokenomics score
  if (token.tokenomicsScore > 70) score += 20;
  else if (token.tokenomicsScore >= 50) score += 5;
  else if (token.tokenomicsScore < 40) score -= 15;

  // Whale score
  if (token.whaleScore > 65) score += 15;
  else if (token.whaleScore >= 45) score += 5;
  else if (token.whaleScore < 35) score -= 10;

  // Volume (txns buy/sell ratio)
  const buys = token.token.txns24h?.buys ?? 0;
  const sells = token.token.txns24h?.sells ?? 0;
  const totalTxns = buys + sells;
  if (totalTxns > 0) {
    const buyRatio = buys / totalTxns;
    if (buyRatio > 0.65) score += 15;
    else if (buyRatio > 0.5) score += 5;
    else if (buyRatio < 0.35) score -= 15;
  }

  // 24h price change — avoid overextended
  const chg = token.token.priceChange24h;
  if (chg > 50) score -= 15;
  else if (chg > 20) score -= 5;
  else if (chg >= 5) score += 10;
  else if (chg >= 0) score += 5;
  else score -= 5;

  // Macro bias
  if (macroBias === 'bullish') score += 10;
  else if (macroBias === 'bearish') score -= 15;

  // Risk level penalty
  if (token.riskLevel === 'EXTREME') score -= 10;
  else if (token.riskLevel === 'LOW') score += 5;

  if (score >= 60) return { verdict: 'CONFIRM_BUY', score };
  if (score >= 30) return { verdict: 'WATCH', score };
  return { verdict: 'SKIP', score };
}

async function runSolAIReview(
  userId: number,
  state: SolEngineState,
  scanResult: TokenAnalysis[],
  openPositions: OpenPositionSummary[]
): Promise<void> {
  const buySignals = scanResult
    .filter(t => t.signal === 'STRONG_BUY' || t.signal === 'BUY')
    .slice(0, 5);
  if (buySignals.length === 0 && openPositions.length === 0) return;

  // Priority back-off: FX is the main engine and shares the AI provider budget
  // with Sol. When that budget is exhausted (402) or rate-limited (429), skip the
  // Sol AI review so FX keeps the budget — Sol's own quant filters still run.
  try {
    const { shouldDeferLowPriorityAi, aiBudgetDeferReason } = await import('./ai-budget-guard');
    if (shouldDeferLowPriorityAi()) {
      addActivity(state, { type: 'info', message: `⏸ Sol AI review deferred — shared AI budget ${aiBudgetDeferReason()} (FX priority). Quant filters still active.` });
      return;
    }
  } catch { /* non-fatal */ }

  // ── Response cache ────────────────────────────────────────────────────────
  const cacheKey = [
    ...buySignals.map(t => t.token.symbol).sort(),
    ...openPositions.map(p => p.symbol).sort(),
  ].join('|');
  // Cache for 5 minutes (was 90s — expired on almost every scan cycle).
  // The scan interval is already 30-120s; there's no value in re-asking the AI
  // about the same set of tokens every other cycle. The symbols in the cache key
  // change naturally when new signals appear.
  const REVIEW_CACHE_TTL = 5 * 60_000; // 5 minutes
  const cached = state.aiReviewCache[cacheKey];
  if (cached && Date.now() - cached.ts < REVIEW_CACHE_TTL) {
    const ageS = Math.round((Date.now() - cached.ts) / 1000);
    // Rebuild consensus from cached decisions so lastAgentConsensus is always
    // populated every scan cycle — not just on fresh AI calls.
    const macroBiasCache = state.lastMacro?.bias ?? null;
    const cacheConsensus: AgentConsensusResult[] = [];
    let confirms = 0, skips = 0;
    for (const d of cached.result) {
      if (!d || !d.symbol || d.type !== 'signal') continue;
      const tokenData = buySignals.find(t => t.token.symbol === d.symbol);
      if (!tokenData) continue;
      const quant = runQuantRulesAgent(tokenData, macroBiasCache);
      let consensusLabel: AgentConsensusResult['consensus'] = 'WATCH';
      if (quant.verdict === 'CONFIRM_BUY' && d.action === 'CONFIRM_BUY') { consensusLabel = 'STRONG_CONFIRM'; confirms++; }
      else if (quant.verdict === 'SKIP' && d.action === 'SKIP') { consensusLabel = 'STRONG_SKIP'; skips++; }
      else if ((quant.verdict === 'CONFIRM_BUY' && d.action === 'SKIP') || (quant.verdict === 'SKIP' && d.action === 'CONFIRM_BUY')) consensusLabel = 'CAUTION';
      else if (quant.verdict === 'WATCH' || d.action === 'WATCH') consensusLabel = 'WATCH';
      cacheConsensus.push({
        symbol: d.symbol,
        quantVerdict: quant.verdict,
        quantScore: quant.score,
        gptVerdict: d.action,
        consensus: consensusLabel,
        timestamp: new Date().toISOString(),
      });
    }
    if (cacheConsensus.length > 0) {
      state.lastAgentConsensus = [...cacheConsensus, ...state.lastAgentConsensus].slice(0, 20);
    }
    addActivity(state, {
      type: 'info',
      message: `💾 Sol AI cache hit (${ageS}s old) — consensus rebuilt: ${confirms} confirm, ${skips} skip${cacheConsensus.length > 0 ? ` across ${cacheConsensus.length} signals` : ' (no matching signals)'}`,
    });
    return;
  }

  try {
    const { getUniversalAIClientForUser } = await import('../openai');

    // ── Economy mode: route to Groq Llama 3.3-70b (free) ─────────────────
    // Check BOTH the engine config AND the user's profile aiCostMode so that
    // users who set economy mode in their profile always get free routing even
    // if the engine was started with the default 'full' config.
    let openai: any;
    let modelLabel = 'GPT-4o';
    const userClient = await getUniversalAIClientForUser(userId, { engine: true });
    const useEconomy = state.config.aiMode === 'economy'
      || (userClient as any).provider === 'groq'; // user's profile resolved to Groq

    if (useEconomy) {
      const groqKey = process.env.GROQ_API_KEY;
      if (groqKey) {
        const OpenAI = (await import('openai')).default;
        openai = new OpenAI({ apiKey: groqKey, baseURL: 'https://api.groq.com/openai/v1', maxRetries: 4, timeout: 90000 });
        (openai as any).defaultModel = 'openai/gpt-oss-120b';
        (openai as any).provider = 'groq';
        // The raw Groq override bypasses the universal builders — wrap it
        // so its calls stay inside the shared budget gate + telemetry.
        const { wrapEngineAiClient } = await import('../openai');
        openai = wrapEngineAiClient(openai, userId);
        modelLabel = 'Groq Llama';
        addActivity(state, {
          type: 'info',
          message: '💚 Sol Economy: Groq Llama 3.3-70b (free) — full analysis, zero cost',
        });
      } else {
        // No platform Groq key — fall back to user's key (may still be Groq if they have one)
        openai = userClient;
        modelLabel = (userClient as any).defaultModel || 'User model';
      }
    } else {
      openai = userClient;
    }

    // When adaptive mode is running, use the auto-selected sub-strategy for the prompt
    const effectiveStrategyId = (state.activeStrategy === 'adaptive' || state.activeStrategies.includes('adaptive'))
      ? (state._adaptiveStrategy || 'momentum_surfer')
      : state.activeStrategy;
    const strategy = SOL_STRATEGIES.find(s => s.id === effectiveStrategyId) || SOL_STRATEGIES[0];
    const macro = state.lastMacro;
    const goal = state.weeklyGoal;

    const macroLine = macro
      ? `MACRO: BTC ${macro.btcChange >= 0 ? '+' : ''}${macro.btcChange.toFixed(1)}% | ETH ${macro.ethChange >= 0 ? '+' : ''}${macro.ethChange.toFixed(1)}% | SOL ${macro.solChange >= 0 ? '+' : ''}${macro.solChange.toFixed(1)}% — Bias: ${macro.bias}`
      : '';

    const goalLine = goal.phase !== 'idle'
      ? `WEEKLY GOAL: ${goal.currentProfitSol.toFixed(3)} / ${goal.targetSol.toFixed(3)} SOL (${((goal.currentProfitSol / Math.max(goal.targetSol, 0.001)) * 100).toFixed(1)}%) — Phase: ${goal.phase.replace(/_/g, ' ').toUpperCase()}`
      : 'WEEKLY GOAL: None set';

    const entryContext = getStrategyEntryContext(effectiveStrategyId);

    // Compact system prompt — same instructions, ~60% fewer input tokens.
    // Supreme Mathematics style is preserved via a short reference line.
    const systemPrompt = `You are VEDD Sol AI — autonomous Solana trading mind. Supreme Mathematics style: use "Peace", "Word is bond", "That's the mathematics", "Stay in the cipher", "dropping science" naturally in reason fields.
STRATEGY: ${strategy.icon} ${strategy.name} — ${strategy.description} | Hold: ${strategy.holdTarget} | Min conf: ${strategy.minConfidence}% | Max risk: ${strategy.maxRisk}
${entryContext ? entryContext + '\n' : ''}${goalLine} | Win streak: ${goal.winStreak} | Shield: ${state.shieldActive ? 'ACTIVE' : 'off'}
${macroLine}

Output a JSON array only (no markdown):
- Signals: {symbol, type:"signal", action:CONFIRM_BUY|SKIP|WATCH|WAIT, reason:<80chars}
  CONFIRM_BUY only if token matches THIS strategy's entry criteria. SKIP if it doesn't fit regardless of confidence.
- Positions: {symbol, type:"position", action:HOLD|TRAIL|PARTIAL_CLOSE|CLOSE, trailPct?:int, reason:<80chars}`;

    const signalsText = buySignals.length > 0
      ? buySignals.map(t =>
          `${t.token.symbol}: ${t.signal} | Conf:${t.confidence}% | Sent:${t.sentimentScore} | Tok:${t.tokenomicsScore} | Whale:${t.whaleScore} | Vol:$${(t.token.volume24h / 1000).toFixed(0)}K | Chg:${t.token.priceChange24h.toFixed(1)}%`
        ).join('\n')
      : 'None';

    const positionsText = openPositions.length > 0
      ? openPositions.map(p =>
          `${p.symbol}: entry $${p.entryPrice.toFixed(8)} → now $${p.currentPrice.toFixed(8)} | ${p.gainPct >= 0 ? '+' : ''}${p.gainPct.toFixed(1)}% | vol:${p.volumeStatus}`
        ).join('\n')
      : 'None';

    // Shadow lessons (shadow-lessons.ts): Sol paper evidence, advice only.
    const _solLessons = await import('./shadow-lessons').then((m) => m.getShadowLessonsText(userId, 'sol', 8)).catch(() => '');
    const _solShadowStats = await import('./sol-shadow-stats').then((m) => m.getSolShadowStatsText(userId, 12)).catch(() => '');
    const userPrompt = `${_solLessons ? `${_solLessons}\n\n` : ''}${_solShadowStats ? `${_solShadowStats}\n\n` : ''}SIGNALS:\n${signalsText}\n\nOPEN POSITIONS:\n${positionsText}`;

    const response = await openai.chat.completions.create({
      model: (openai as any).defaultModel || 'gpt-4o',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
      temperature: 0.25,
      max_tokens: 600,
    });

    const raw = response.choices[0]?.message?.content?.trim() || '[]';
    let decisions: Array<{ symbol: string; type: 'signal' | 'position'; action: string; trailPct?: number; reason: string }> = [];
    try {
      decisions = JSON.parse(raw.replace(/```json|```/g, '').trim());
      if (!Array.isArray(decisions)) decisions = [];
    } catch {
      // Log to activity feed so the user can see why consensus is empty
      addActivity(state, {
        type: 'info',
        message: `⚠️ 2nd confirmation AI returned invalid JSON — consensus skipped this cycle. Raw: ${raw.slice(0, 80)}`,
      });
      return;
    }

    // ── Store result in cache ─────────────────────────────────────────────
    state.aiReviewCache[cacheKey] = { ts: Date.now(), result: decisions };

    const newConsensus: AgentConsensusResult[] = [];
    const macroBias = state.lastMacro?.bias ?? null;

    for (const d of decisions) {
      if (!d || !d.symbol) continue;
      if (d.type === 'signal') {
        const tokenData = buySignals.find(t => t.token.symbol === d.symbol);
        let gptVerdict = d.action as string;
        let consensusLabel: AgentConsensusResult['consensus'] = 'WATCH';

        if (tokenData) {
          const quant = runQuantRulesAgent(tokenData, macroBias);
          const bothConfirm = quant.verdict === 'CONFIRM_BUY' && d.action === 'CONFIRM_BUY';
          const bothSkip = quant.verdict === 'SKIP' && d.action === 'SKIP';
          const disagree = (quant.verdict === 'CONFIRM_BUY' && d.action === 'SKIP') ||
                           (quant.verdict === 'SKIP' && d.action === 'CONFIRM_BUY');
          const oneWatch = quant.verdict === 'WATCH' || d.action === 'WATCH';

          if (bothConfirm) consensusLabel = 'STRONG_CONFIRM';
          else if (bothSkip) consensusLabel = 'STRONG_SKIP';
          else if (disagree) consensusLabel = 'CAUTION';
          else if (oneWatch) consensusLabel = 'WATCH';

          newConsensus.push({
            symbol: d.symbol,
            quantVerdict: quant.verdict,
            quantScore: quant.score,
            gptVerdict,
            consensus: consensusLabel,
            timestamp: new Date().toISOString(),
          });

          const consensusMsg =
            consensusLabel === 'STRONG_CONFIRM' ? `🤝 STRONG CONFIRM: ${d.symbol} — Both agents aligned. Word is bond.` :
            consensusLabel === 'STRONG_SKIP' ? `❌ STRONG SKIP: ${d.symbol} — Both agents say pass. That's the mathematics.` :
            consensusLabel === 'CAUTION' ? `⚠️ SPLIT SIGNAL: ${d.symbol} — Agents disagree. Knowledge yourself before entry.` :
            `👁️ WATCH: ${d.symbol} — Mixed readings. Stay in the cipher.`;

          addActivity(state, { type: 'signal', message: consensusMsg });
        }

        const icon = d.action === 'CONFIRM_BUY' ? '🤖✅' : d.action === 'SKIP' ? '🤖❌' : d.action === 'WAIT' ? '🤖⏸️' : '🤖👁️';
        addActivity(state, {
          type: 'signal',
          message: `${icon} ${modelLabel} ${d.action}: ${d.symbol} — ${d.reason || ''}`,
        });
      } else if (d.type === 'position') {
        const icon = d.action === 'CLOSE' ? '📊🔴' : d.action === 'TRAIL' ? '📊🔼' : d.action === 'PARTIAL_CLOSE' ? '📊⚡' : '📊🟢';
        addActivity(state, {
          type: 'strategy',
          message: `${icon} AI ${d.action}: ${d.symbol}${d.trailPct ? ` (${d.trailPct}% trail dist)` : ''} — ${d.reason || ''}`,
        });
      }
    }

    if (newConsensus.length > 0) {
      state.lastAgentConsensus = [...newConsensus, ...state.lastAgentConsensus].slice(0, 20);
    }
  } catch (reviewErr) {
    // Log to activity feed so users can see when the 2nd confirmation fails
    addActivity(state, {
      type: 'info',
      message: `⚠️ 2nd confirmation AI error: ${reviewErr instanceof Error ? reviewErr.message : 'unknown'} — trades will proceed without consensus this cycle`,
    });
  }
}

export async function triggerSolAIReview(userId: number, openPositions: OpenPositionSummary[] = []): Promise<void> {
  const state = engineStates.get(userId);
  if (!state) return;
  await runSolAIReview(userId, state, state.lastResults, openPositions);
}

// Staged volume-adjusted trail distance — mirrors client-side computeTrailDistance
function computeServerTrailDist(gainPct: number, volStatus: string): number {
  const isStrong = volStatus === 'surging' || volStatus === 'above_average';
  const isWeak = volStatus === 'below_average' || volStatus === 'dry';
  if (gainPct >= 80) return isStrong ? 10 : isWeak ? 6 : 8;
  if (gainPct >= 40) return isStrong ? 12 : isWeak ? 8 : 10;
  return isStrong ? 15 : isWeak ? 10 : 12; // 20–39% zone
}

function getVolStatus(entryVol: number, currentVol: number): string {
  if (entryVol <= 0) return 'average';
  const ratio = currentVol / entryVol;
  if (ratio >= 2.5) return 'surging';
  if (ratio >= 1.25) return 'above_average';
  if (ratio <= 0.5) return 'dry';
  if (ratio <= 0.75) return 'below_average';
  return 'average';
}

/** Independent exit pass (Dec 15 P1): paper+shadow exits on their own
 *  timer, not only at the end of a scan cycle — SL overshoot came from
 *  exits waiting on scan cadence. Overlap-guarded; live monitor is
 *  deliberately NOT on this timer (live behavior unchanged). Open
 *  positions are re-persisted so peak/partial/trail survive deploys. */
export async function runSolExitMonitors(userId: number, state: SolEngineState): Promise<void> {
  if (state.exitMonitorInFlight) return;
  state.exitMonitorInFlight = true;
  try {
    state.watchCounts = { watch: 0, dead: 0 };
    await monitorPaperPositions(userId, state);
    await monitorShadowPositions(userId, state);
    // AES quarantine sweep: dead/junk all-engine Sol rows resolve even
    // when their coin never re-enters the scan (queue 3). Shadow only.
    await import('./all-engine-strategies')
      .then((aes) => aes.resolveSolAesSweep(userId, fetchPricesByMint))
      .catch(() => 0);
    noteSolWatchdogScan(
      userId,
      state.paperPositions.filter(p => p.status === 'open').length
        + state.shadowPositions.filter(p => p.status === 'open').length,
      state.watchCounts.watch, state.watchCounts.dead,
    );
    for (const pos of [...state.paperPositions, ...state.shadowPositions]) {
      if (pos.status === 'open') upsertPosition(userId, pos).catch(() => {});
    }
  } catch (e: any) {
    console.error(`[SolEngine] exit monitor failed for user ${userId}:`, e?.message ?? e);
  } finally {
    state.exitMonitorInFlight = false;
  }
}
function startSolExitTimer(userId: number, state: SolEngineState): void {
  if (process.env.SOL_EXIT_TIMER === 'off') return;
  if (state.exitTimer) clearInterval(state.exitTimer);
  const everyMs = Math.max(5, Number(process.env.SOL_EXIT_EVERY_SEC) || 20) * 1000;
  state.exitTimer = setInterval(() => {
    if (state.isRunning) void runSolExitMonitors(userId, state);
  }, everyMs);
  state.exitTimer.unref?.();
}

async function monitorPaperPositions(userId: number, state: SolEngineState) {
  const openPositions = state.paperPositions.filter(p => p.status === 'open');
  if (openPositions.length === 0) return;

  // FIX 1/7: price is fetched FRESH BY MINT (not by scan membership) so a paper
  // position is marked continuously even after its token stops trending. Volume
  // is best-effort from the scan, keyed by MINT (symbols collide on memecoins).
  const volumeMap: Record<string, number> = {};
  for (const r of state.lastResults) {
    if (r.token.address) volumeMap[r.token.address] = r.token.volume24h || 0;
  }
  // No fallback to the scan price: it comes from an arbitrary search-result
  // pool and was the source of the fake RAY/mSOL wins (see SOL_BIG_MOVE_PCT).
  const marks = await fetchMintMarks(openPositions.map(p => p.mint)).catch(() => ({} as Record<string, SolMintMark>));
  const priceMap: Record<string, number> = {};
  for (const [mint, m] of Object.entries(marks)) priceMap[mint] = m.price;
  const feedAlive = Object.keys(priceMap).length > 0;

  for (const pos of openPositions) {
    // Strategy time stop (Pump Scalp 60: out at 60 minutes, win or lose).
    // Fires even without a fresh print — the last mark prices the exit.
    const effHoldP = effectiveMaxHoldMs(pos);
    const isMaxHold = Date.now() - new Date(pos.openedAt).getTime() > effHoldP.ms;
    const fresh = priceMap[pos.mint] > 0 ? priceMap[pos.mint] : 0;
    // Liquidity watchdog (queue 3): dead-coin verdict BEFORE the guards
    // below can `continue` forever. A forced terminal close books the
    // honest graded result; live positions are never watched here.
    const { verdict: watchVerdict, track: watchT } = watchdogFor(userId, state, pos, 'paper', effHoldP.ms, fresh, marks, feedAlive);
    const terminal = watchVerdict.forceClose ? watchVerdict : null;
    let currentPrice = terminal?.exitPrice ?? (fresh || (isMaxHold ? pos.currentPrice : 0));
    if (!currentPrice || currentPrice <= 0) continue;
    // Never priced since entry and no print now: the "result" would be a fake 0%.
    // A watchdog terminal close is graded on purpose — never "unpriced".
    const unpriced = !terminal && !fresh && pos.currentPrice === pos.entryPrice;
    const lastGood = pos.currentPrice > 0 ? pos.currentPrice : pos.entryPrice;
    // Reject a corrupt price print before it can trigger a phantom TP/SL.
    if (!terminal && isBadPriceSample(currentPrice, lastGood)) {
      watchT.badStreak++;
      addActivity(state, { type: 'info', message: `⚠️ ${pos.symbol}: bad price sample ignored ($${currentPrice} vs $${lastGood}) — skipping this cycle` });
      continue;
    }
    if (!terminal && fresh && !(await confirmBigUpMove(pos.mint, fresh, lastGood))) {
      watchT.uncStreak++;
      addActivity(state, { type: 'info', message: `⚠️ ${pos.symbol}: +${(((fresh - lastGood) / lastGood) * 100).toFixed(0)}% jump ($${lastGood} → $${fresh}) not confirmed by a second source — ignored this cycle` });
      continue;
    }
    // Mechanics fix: gap-down print beyond 3x stop needs second-source
    // confirmation before it records as the exit.
    if (!terminal && fresh && !(await confirmGapDownPrint(pos, fresh, lastGood))) {
      watchT.uncStreak++;
      addActivity(state, { type: 'info', message: `⚠️ ${pos.symbol}: gap-down print $${fresh} vs last $${lastGood} not confirmed by a second source — ignored this cycle` });
      continue;
    }
    if (fresh) { watchT.badStreak = 0; watchT.uncStreak = 0; }

    pos.currentPrice = currentPrice;
    const gainPct = ((currentPrice - pos.entryPrice) / pos.entryPrice) * 100;

    // ── Update peak price ────────────────────────────────────────────────
    if (!pos.peakPrice || currentPrice > pos.peakPrice) {
      pos.peakPrice = currentPrice;
    }

    // ── Volume status ────────────────────────────────────────────────────
    const currentVol = volumeMap[pos.mint] || 0;
    const volStatus = getVolStatus(pos.entryVolume24h || 0, currentVol);

    // ── Staged volume-momentum trailing stop ─────────────────────────────
    // Stage 1 (<8% gain): SL-only, no floor movement
    // Stage 2 (8–19% gain): Breakeven floor — trail floor locks at entry price
    // Stage 3 (≥trailActivationPct gain): Active trail with volume-adjusted distance
    // trailActivationPct is sourced from the position (user-configured), default 20
    const trailActivation = (pos.trailActivationPct && pos.trailActivationPct > 0) ? pos.trailActivationPct : 20;
    let isTrailHit = false;

    // Learned rules (sol-learned-rules.ts) replace the staged model for paper.
    if (!solLearnedRulesOn() && gainPct >= trailActivation) {
      // Stage 3 — activate real trail
      if (!pos.trailingActive) {
        pos.trailingActive = true;
        const dist = computeServerTrailDist(gainPct, volStatus);
        addActivity(state, {
          type: 'info',
          message: `🔒 Trail LOCKED: ${pos.symbol} hit +${gainPct.toFixed(1)}% (activation: ${trailActivation}%) — staged trail active | vol: ${volStatus} | dist: ${dist}% from peak`,
        });
      }
      const dist = computeServerTrailDist(gainPct, volStatus);
      // Floor is the higher of: (a) computed trail floor, (b) breakeven (entry price)
      const trailFloor = pos.peakPrice * (1 - dist / 100);
      const effectiveFloor = Math.max(trailFloor, pos.entryPrice);
      if (currentPrice <= effectiveFloor) {
        isTrailHit = true;
      }
    } else if (!solLearnedRulesOn() && gainPct >= 8) {
      // Stage 2 — breakeven protection, no trail exit yet
      if (!pos.breakevenActive) {
        pos.breakevenActive = true;
        addActivity(state, {
          type: 'info',
          message: `🛡️ Breakeven floor set: ${pos.symbol} at +${gainPct.toFixed(1)}% — floor locked at entry price`,
        });
      }
    }

    const isWin = gainPct >= pos.targetPct;
    // Mechanics fix: velocity exit — falling fast toward the stop exits
    // early instead of gapping through it between polls.
    const isVelocity = !!fresh && solStopVelocityExit({ entryPrice: pos.entryPrice, lastPrice: lastGood, currentPrice, slPct: pos.slPct });
    const isLoss = gainPct <= -pos.slPct || isVelocity;

    // Learned rules: breakeven floor, half off at +15%, trail the rest.
    let lrBreakeven = false;
    if (solLearnedRulesOn()) {
      const tgGuard = await solTrailGuardFor(userId, pos.strategyId, pos.symbol);
      if (tgGuard) { pos.trailGuardId = tgGuard.id; pos.trailGuardAction = tgGuard.action; pos.trailGuardProfile = tgGuard.profile as SolTrailProfile; }
      const step = learnedExitStep(pos, currentPrice, tgGuard ? (tgGuard.profile as SolTrailProfile) : undefined);
      if (step.action === 'exit') {
        isTrailHit = true;
        lrBreakeven = step.reason === 'breakeven';
      } else {
        if (step.breakevenJustSet) pos.breakevenActive = true;
        if (step.partialJustTaken != null) {
          pos.partialGainPct = step.partialJustTaken;
          addActivity(state, { type: 'info', message: `💰 Paper partial: ${pos.symbol} half closed at +${step.partialJustTaken.toFixed(1)}% — rest trails ${SOL_LR.trailDistPct}% under the peak` });
        }
      }
      // Trail Brain: the strategy's learned trail parameters (strategy-
      // keyed ONLY — the consult takes no symbol) may exit at their
      // floor where the learned-rules step holds. Guards win: with a
      // guard in force the brain is not consulted. The floor is
      // clamped at the position's own stop inside trailBrainDecide.
      if (!tgGuard) {
        const tb = await trailBrainSolConsult(userId, pos.strategyId);
        if (tb) {
          const peakGain = pos.peakPrice && pos.entryPrice > 0 ? ((pos.peakPrice - pos.entryPrice) / pos.entryPrice) * 100 : gainPct;
          const d = trailBrainDecide(tb.params, { peak: Math.max(peakGain, gainPct), current: gainPct, stopFloor: -(pos.slPct || 15) });
          if (d.binding) {
            pos.trailBrainVersion = tb.version;
            pos.trailBrainGroup = tb.groupKey;
            if (d.exitNow) isTrailHit = true;
          }
        }
      }
    }

    if (isWin || isLoss || isTrailHit || isMaxHold || terminal) {
      const reason = terminal ? 'dead' : isMaxHold ? 'max_hold' : lrBreakeven ? 'breakeven' : isTrailHit ? 'trail' : isWin ? 'tp' : 'sl';
      pos.status = 'closed';
      pos.closedAt = new Date().toISOString();
      // Costs (2026-11-06): exits trigger on the price move, but the recorded
      // result is NET of the round-trip cost stamped at entry.
      // With a partial banked, the result blends both halves.
      const wholeGain = blendGain(gainPct, pos.partialGainPct);
      const netPct = wholeGain - (pos.costPct ?? 0);
      pos.grossPnlPct = wholeGain;
      pos.closePnlPct = netPct;
      pos.closeReason = reason;
      pos.exitReason = terminal ? terminal.exitReason! : isVelocity && reason === 'sl' ? 'sl_velocity' : reason;

      if (unpriced) {
        // Close it (frees the slot) but record NO result: close_pnl_pct stays
        // NULL, which the scorecard and shadow_ledger skip, and nothing goes to
        // the brain or the stats. 20 such 0% "BREAKEVEN" rows were in the brain.
        pos.closePnlPct = undefined;
        pos.exitReason = 'max_hold_unpriced';
        state.closedPaperPositions.unshift(pos);
        if (state.closedPaperPositions.length > 50) state.closedPaperPositions = state.closedPaperPositions.slice(0, 50);
        upsertPosition(userId, pos).catch(() => {});
        addActivity(state, { type: 'info', message: `⏱️ ${pos.symbol}: max-hold reached but never priced since entry — closed with no result recorded` });
        continue;
      }

      state.closedPaperPositions.unshift(pos);
      if (state.closedPaperPositions.length > 50) state.closedPaperPositions = state.closedPaperPositions.slice(0, 50);
      upsertPosition(userId, pos).catch(() => {}); // persist the close (paper scorecard reads sol_engine_positions)

      // Feed the self-learning brain (paper keeps learning even when live is gated).
      recordSolBrainOutcome({
        userId, symbol: pos.symbol, strategy: pos.strategyId || 'unknown', direction: 'long',
        returnPct: netPct, holdingMinutes: Math.max(0, Math.round((Date.now() - new Date(pos.openedAt).getTime()) / 60000)),
        exitReason: reason, profitLoss: pos.size * (netPct / 100), source: 'paper',
      }).catch(() => {});

      state.autoTradeStats.totalTrades++;
      state.autoTradeStats.totalPnlPct += netPct;
      const isProfit = netPct > 0;
      if (isProfit) {
        state.autoTradeStats.wins++;
        if (netPct > state.autoTradeStats.bestTradePct) state.autoTradeStats.bestTradePct = netPct;
      } else {
        state.autoTradeStats.losses++;
        if (netPct < state.autoTradeStats.worstTradePct) state.autoTradeStats.worstTradePct = netPct;
      }

      // Compounding: fold P&L back into the paper portfolio
      if (state.compoundMode && state.paperPortfolioValue > 0) {
        const tradeSol = pos.size;
        const rawPnlSol = tradeSol * (netPct / 100);
        const compoundedPnl = rawPnlSol * (state.compoundRate / 100);
        const prev = state.paperPortfolioValue;
        state.paperPortfolioValue = Math.max(0.001, prev + compoundedPnl);
        state.paperPortfolioHistory.push({ t: Date.now(), v: state.paperPortfolioValue });
        if (state.paperPortfolioHistory.length > 50) state.paperPortfolioHistory = state.paperPortfolioHistory.slice(-50);
        const growthPct = ((state.paperPortfolioValue - state.paperBaseCapital) / state.paperBaseCapital) * 100;
        addActivity(state, {
          type: 'info',
          message: `💹 Compound update: ${compoundedPnl >= 0 ? '+' : ''}${compoundedPnl.toFixed(4)} SOL ${state.compoundRate < 100 ? `(${state.compoundRate}% reinvested)` : 'fully reinvested'} → pool now ${state.paperPortfolioValue.toFixed(4)} SOL (${growthPct >= 0 ? '+' : ''}${growthPct.toFixed(1)}% from base)`,
        });
      }

      const emoji = terminal ? '🐕' : isMaxHold ? '⏱️' : isTrailHit ? '🔒' : isWin ? '✅' : '❌';
      const label = terminal ? `DEAD-COIN EXIT (${terminal.exitReason})` : isMaxHold ? `TIME EXIT` : isTrailHit ? `TRAIL EXIT` : isWin ? 'WIN' : 'LOSS';
      addActivity(state, {
        type: 'paper_sell',
        message: `${emoji} Paper ${label}: ${pos.symbol} closed @ $${currentPrice.toFixed(6)} — ${netPct >= 0 ? '+' : ''}${netPct.toFixed(2)}% net (${gainPct >= 0 ? '+' : ''}${gainPct.toFixed(2)}% gross) | ${pos.size.toFixed(3)} SOL ${isMaxHold ? `(${effHoldP.label} over — out per strategy)` : isTrailHit ? '(trailing stop hit)' : isWin ? 'profit sealed' : 'lesson built'}`,
      });

      // Update DEX signal weights and Kelly stats from auto-closes
      // Same fix as the live-close path above — key by DEX, not strategy.
      const dexKeyClose = (pos.dex || 'unknown').toLowerCase().replace(/[^a-z]/g, '') || 'unknown';
      if (!state.signalWeights[dexKeyClose]) state.signalWeights[dexKeyClose] = 1.0;
      if (!state.kellyStats[dexKeyClose]) state.kellyStats[dexKeyClose] = { wins: 0, losses: 0, totalGainPct: 0 };
      if (isProfit) {
        state.signalWeights[dexKeyClose] = Math.min(2.0, state.signalWeights[dexKeyClose] + 0.05);
        state.kellyStats[dexKeyClose].wins++;
        state.kellyStats[dexKeyClose].totalGainPct += Math.abs(netPct);
        state.weeklyGoal.winStreak = (state.weeklyGoal.winStreak || 0) + 1;
      } else {
        state.signalWeights[dexKeyClose] = Math.max(0.2, state.signalWeights[dexKeyClose] - 0.08);
        state.kellyStats[dexKeyClose].losses++;
        state.weeklyGoal.winStreak = 0;
      }
      // Update weekly goal P&L with actual gain
      if (state.weeklyGoal.phase !== 'idle') {
        state.weeklyGoal.currentProfitSol += pos.size * (netPct / 100);
        state.weeklyGoal.tradeHistory.unshift({
          timestamp: new Date().toISOString(),
          symbol: pos.symbol,
          sol: pos.size,
          gainPct: netPct,
          outcome: isProfit ? 'WIN' : 'LOSS',
          strategy: pos.strategyId || state.activeStrategy,
        });
        if (state.weeklyGoal.tradeHistory.length > 100) state.weeklyGoal.tradeHistory = state.weeklyGoal.tradeHistory.slice(0, 100);
      }
    }
  }

  state.paperPositions = state.paperPositions.filter(p => p.status === 'open');
}

// ── Shadow-test lane ────────────────────────────────────────────────────────
// Since 2026-11-07 EVERY strategy in SOL_STRATEGIES (except 'adaptive', which
// only picks among the others) is evaluated on EVERY scan with its own entry
// filter and traded virtually — mode 'shadow' rows in sol_engine_positions —
// whether or not the user selected the strategy and whether paper/live
// trading is on. A running engine is the only requirement. Shadow trades
// never touch the paper portfolio, the live wallet, the daily trade count
// or the auto-trade stats; closed ones land in the shadow ledger (source
// 'sol_shadow') where the lessons job and the weekly review read them.
// Each entry also writes its market context to sol_shadow_context
// (sol-shadow-stats.ts), which the AI review reads as per-strategy advice.
// Caps: SOL_SHADOW_MAX_PER_STRATEGY (3) open per strategy, SOL_SHADOW_MAX_OPEN
// (20) in total; no duplicate token within a strategy; 30-min re-entry
// cooldown per strategy+token. Sized at a nominal SOL_SHADOW_SIZE_SOL (0.25).
// Kill switches: SOL_PUMP_SHADOW=off (whole lane), SOL_SHADOW_ALL=off (back
// to Pump Scalp 60 only), SOL_SHADOW_LESSONS=off (lesson gate below).
// Lesson gate (2026-11-12): a strategy whose OWN shadow record is proven
// losing on the platform lesson bar (shadow-lesson-gate.ts: 50+ resolved
// in the rolling window, avg R ≤ −0.2, win rate ≤ 40%, no winning week)
// stops taking new shadow entries — per STRATEGY, never per token —
// until its rolling record clears and entries resume on their own.
// Every block is audited in shadow_lesson_blocks.
const _envInt = (n: string, d: number) => { const v = Number(process.env[n]); return Number.isFinite(v) && v > 0 ? Math.floor(v) : d; };
export const SHADOW_MAX_OPEN = _envInt('SOL_SHADOW_MAX_OPEN', 20);
export const SHADOW_MAX_PER_STRATEGY = _envInt('SOL_SHADOW_MAX_PER_STRATEGY', 3);
const SHADOW_SIZE_SOL = Number(process.env.SOL_SHADOW_SIZE_SOL) > 0 ? Number(process.env.SOL_SHADOW_SIZE_SOL) : 0.25;

export function shadowTestEnabled(): boolean {
  return process.env.SOL_PUMP_SHADOW !== 'off';
}

/** Strategies traded in the shadow lane. */
export function shadowStrategies(): SolStrategy[] {
  if (process.env.SOL_SHADOW_ALL === 'off') return SOL_STRATEGIES.filter(s => s.shadowTest);
  return SOL_STRATEGIES.filter(s => s.id !== 'adaptive' && (s.id !== FAST_EXIT_ID || fastExitOn()));
}

/** Pure entry decision for the shadow lane: buy signal + the strategy's
 *  confidence bar + its own gate (Pump Scalp 60: the hot-hour pump gate). */
export function shadowEntryCandidate(analysis: TokenAnalysis, strat: SolStrategy): boolean {
  if (!(analysis.signal === 'BUY' || analysis.signal === 'STRONG_BUY')) return false;
  if (strat.minSignal === 'STRONG_BUY' && analysis.signal !== 'STRONG_BUY') return false;
  if (analysis.confidence < strat.minConfidence) return false;
  if (strat.id === 'pump_scalp_60') return passesPumpScalpGate(analysis.token);
  return passesStrategyFilter(analysis, strat);
}

async function evaluateShadowEntries(userId: number, state: SolEngineState, scanResult: TokenAnalysis[]) {
  if (!shadowTestEnabled()) return;
  const strategies = shadowStrategies();
  if (!strategies.length) return;
  const statsMod = await import('./sol-shadow-stats');
  const stats = await statsMod.computeSolShadowStats(userId).catch(() => [] as Awaited<ReturnType<typeof statsMod.computeSolShadowStats>>);
  // Lesson gate: per-strategy proven-loser verdicts from the shared
  // ledger's sol_shadow arm (cached ~15 min in shadow-lesson-gate.ts).
  const gateMod = await import('./shadow-lesson-gate');
  const lessonVerdicts = gateMod.solShadowLessonsOn()
    ? await gateMod.getSolShadowLessonVerdicts(userId).catch(() => null)
    : null;
  // Improvement-loop throttle (improvement-loop.ts): the shared
  // cross-engine evaluation pauses NEW shadow entries for a strategy
  // whose last-14-days trend is DEGRADING vs the prior 14. A different
  // signal from the lesson gate above (trend, not level) — both must
  // pass. The consult fails open.
  const impMod = await import('./improvement-loop');
  for (const strat of strategies) {
    if (await impMod.improvementThrottleBlocks(userId, 'sol', strat.id).catch(() => false)) {
      impMod.logImprovementBlock(userId, 'sol', strat.id, null);
      continue;
    }
    const lv = lessonVerdicts?.get(strat.id);
    if (lv?.blocked) {
      void gateMod.logShadowLessonBlock({
        lane: 'sol_shadow', userId, strategyKey: strat.id, bucket: 'strategy (all directions)',
        n: lv.trades, winRate: lv.trades ? lv.wins / lv.trades : null, avgR: lv.avgR,
        reason: `proven losing on the lesson bar: ${lv.trades} resolved, avg ${lv.avgR.toFixed(2)}R, win ${Math.round((lv.wins / Math.max(1, lv.trades)) * 100)}%, no winning week in the rolling window`,
      });
      continue;
    }
    for (const analysis of scanResult) {
      const openAll = state.shadowPositions.filter(p => p.status === 'open');
      if (openAll.length >= SHADOW_MAX_OPEN) return;
      if (openAll.filter(p => p.strategyId === strat.id).length >= SHADOW_MAX_PER_STRATEGY) break;
      if (!shadowEntryCandidate(analysis, strat)) continue;
      // Learned rule: no entries on a falling hour (losers avg −6.9% 1h).
      if (isFallingEntry(analysis.token.priceChange1h)) continue;
      const mint = analysis.token.address;
      if (!mint) continue;
      if (openAll.some(p => p.mint === mint && p.strategyId === strat.id)) continue;
      // Mechanics fix: one shadow position per coin across ALL strategies
      // (was per-strategy — same coin stacked correlated duplicates).
      if (solCoinAlreadyOpen(openAll, mint, analysis.token.symbol)) continue;
      if (state.closedShadowPositions.some(p => p.mint === mint && p.strategyId === strat.id && !!p.closedAt && Date.now() - new Date(p.closedAt).getTime() < SOL_REENTRY_COOLDOWN_MS)) continue;
      // Mechanics fix: cooldown across strategies, 2h after a losing close.
      if (solReentryBlocked(state.closedShadowPositions, mint)) continue;
      const scanPrice = parseFloat(analysis.token.priceUsd) || 0;
      if (scanPrice <= 0) continue;
      // Price from the by-mint reference, not the scan's search-result pool.
      const tokenPrice = await referenceEntryPrice(state, analysis.token.symbol, mint, scanPrice);
      if (!tokenPrice) continue;
      const tk = analysis.token;
      const dexKey = (tk.dexId || '').toLowerCase().split('_')[0];
      const now = new Date();
      const pos: SolAutoPosition = {
        id: `shadow_${strat.id}_${Date.now()}_${tk.symbol}`,
        symbol: tk.symbol,
        mint,
        entryPrice: tokenPrice,
        currentPrice: tokenPrice,
        targetPct: state.autoTradeTP,
        slPct: cappedSlPct(state.autoTradeSL),
        size: SHADOW_SIZE_SOL,
        tokenAmount: 0,
        decimals: 9,
        strategyId: strat.id,
        maxHoldMinutes: strat.maxHoldMinutes,
        maxHoldSeconds: strat.maxHoldSeconds,
        fastExit: strat.id === FAST_EXIT_ID ? newFastExitState() : undefined,
        dex: dexKey,
        mode: 'shadow',
        openedAt: now.toISOString(),
        status: 'open',
        peakPrice: tokenPrice,
        troughPrice: tokenPrice,
        trailingActive: false,
        breakevenActive: false,
        entryVolume24h: tk.volume24h || 0,
        entryLiquidityUsd: tk.liquidity || 0,
        costPct: await solPaperCostPct(dexKey, SHADOW_SIZE_SOL, tk.liquidity),
      };
      if (!solCostFloorOk(pos.slPct, pos.costPct)) continue; // stop can't outrun costs
      // Context for the learning table (sol-shadow-stats.ts).
      const h1Total = (tk.txnsH1?.buys ?? 0) + (tk.txnsH1?.sells ?? 0);
      const d1Total = (tk.txns24h?.buys ?? 0) + (tk.txns24h?.sells ?? 0);
      const createdMs = tk.createdAt ? new Date(tk.createdAt).getTime() : NaN;
      const ctx = {
        userId, positionId: pos.id, strategyId: strat.id, symbol: tk.symbol, mint, dex: dexKey,
        liquidityUsd: tk.liquidity ?? null, priceChange1h: tk.priceChange1h ?? null, priceChange24h: tk.priceChange24h ?? null,
        buyRatio1h: h1Total >= 10 ? tk.txnsH1.buys / h1Total : null, buyRatio24h: d1Total > 0 ? tk.txns24h.buys / d1Total : null,
        volume24h: tk.volume24h ?? null, marketCapUsd: tk.fdv || null,
        tokenAgeHours: Number.isFinite(createdMs) && createdMs > 0 ? (Date.now() - createdMs) / 3_600_000 : null,
        signal: analysis.signal, confidence: analysis.confidence, riskLevel: analysis.riskLevel,
        whaleScore: analysis.whaleScore, sentimentScore: analysis.sentimentScore, tokenomicsScore: analysis.tokenomicsScore,
        entryPrice: tokenPrice, sizeSol: SHADOW_SIZE_SOL, costPct: pos.costPct ?? null, openedAt: now,
      };
      const advice = statsMod.adviceFor(stats, strat.id, {
        hour_utc: now.getUTCHours(), liquidity_usd: ctx.liquidityUsd, dex: dexKey, price_change_1h: ctx.priceChange1h,
        price_change_24h: ctx.priceChange24h, token_age_hours: ctx.tokenAgeHours, buy_ratio_1h: ctx.buyRatio1h, buy_ratio_24h: ctx.buyRatio24h,
      });
      // Win-Side Brain setup grade (win-side-lanes.ts): this lane has
      // no AI judge and no watch plans, so the grade rests on the
      // FAVOR leg alone (inactive legs never count against the
      // candidate). A record only — the entry stands exactly as before.
      try {
        const wsb = await import('./win-side-brain');
        if (wsb.winSideBrainOn()) {
          const wsl = await import('./win-side-lanes');
          const fav = await wsl.computeLaneFavorBuckets('sol', userId).catch(() => []);
          const legs = {
            favor: wsb.favorMatchFor(fav, strat.id, wsl.solWinSideBucketsOf({
              session: statsMod.sessionOf(now.getUTCHours()), hour_utc: now.getUTCHours(),
              liquidity_usd: ctx.liquidityUsd, price_change_1h: ctx.priceChange1h,
              buy_ratio_1h: ctx.buyRatio1h, token_age_hours: ctx.tokenAgeHours, dex: dexKey,
            })),
            judge: false, plan: false,
          };
          (ctx as any).setupGrade = wsb.gradeSetup(legs, { judge: false, plan: false });
          (ctx as any).gradeFavor = legs.favor;
        }
      } catch { /* the grade is a record; it never blocks an entry */ }
      // Win-Mind (win-mind.ts): expectancy bucket + size-by-edge.
      // Dec 14 active shadow: multiplier sizes the SHADOW position;
      // live sizing untouched. Bucket = conditions, never token.
      try {
        const wm = await import('./win-mind');
        if (wm.winMindOn()) {
          const liqTier = (ctx.liquidityUsd ?? 0) >= 100_000 ? 'deep-liquidity'
            : (ctx.liquidityUsd ?? 0) >= 25_000 ? 'mid-liquidity' : 'thin-liquidity';
          const buyTier = ctx.buyRatio1h == null ? 'buyers-unknown'
            : ctx.buyRatio1h >= 0.6 ? 'buyers-strong' : ctx.buyRatio1h >= 0.45 ? 'buyers-even' : 'buyers-weak';
          const bucket = `${liqTier}|${buyTier}`;
          const own = stats.filter(s => s.strategy === strat.id && s.dim === 'all');
          const rec = own[0];
          const mult = wm.sizeByEdgeMultiplier(rec
            ? { n: rec.n, winRate: rec.winRate, avgR: rec.medianNet / Math.max(1, pos.slPct || 10) } : null);
          // Win-Mind ACTIVE shadow (Dec 14): size-by-edge actually sizes
          // the shadow position now. Live sizing never reads this.
          // WIN_MIND_ACTIVE=off restores record-only.
          if (wm.winMindActiveOn() && mult !== 1) {
            pos.size = Math.round(SHADOW_SIZE_SOL * mult * 10000) / 10000;
            (ctx as any).sizeSol = pos.size;
          }
          wm.stampWinMind({
            lane: 'sol', userId, tradeRef: pos.id, strategy: strat.id,
            expectancyBucket: bucket, sizeMultiplier: mult,
          });
        }
      } catch { /* record only; never blocks an entry */ }
      state.shadowPositions.push(pos);
      upsertPosition(userId, pos).catch(() => {});
      statsMod.recordSolShadowEntry(ctx, advice.verdict === 'learning' ? 'learning' : `${advice.verdict}: ${advice.reasons.join('; ')}`.slice(0, 500)).catch(() => {});
      // Only Pump Scalp 60 narrates every entry; the other strategies would flood the feed.
      if (strat.id === 'pump_scalp_60') {
        addActivity(state, {
          type: 'strategy',
          message: `🕶️ SHADOW entry (Pump Scalp 60 test): ${tk.symbol} — +${(tk.priceChange1h ?? 0).toFixed(0)}% in the last hour, virtual ${pos.size.toFixed(3)} SOL @ $${tokenPrice.toFixed(6)} | 60-min clock running, TP +${state.autoTradeTP}% / SL -${state.autoTradeSL}%`,
        });
      }
    }
  }
}

// All-engine strategies (Sol): canonical strategies Sol didn't have run
// shadow-first on a scan-price series built from successive scan prints
// (Sol has no per-token candle feed — stamped scan_price_series, never
// dressed up as candles). Long-only spot; rows land in sol_shadow_context
// and resolve on later scan prices. Guards stay strategy/durable-only,
// never per-token. Kill: ALL_ENGINE_STRATEGIES=off.
async function evaluateAllEngineSolShadow(userId: number, scanResult: TokenAnalysis[]): Promise<void> {
  try {
    const aes = await import('./all-engine-strategies');
    if (!aes.allEngineStrategiesOn()) return;
    const state = engineStates.get(userId);
    for (const analysis of scanResult.slice(0, 12)) {
      const tk = analysis.token;
      const price = parseFloat(tk.priceUsd) || 0;
      if (!(price > 0) || !tk.symbol) continue;
      const series = aes.notePriceSnapshot(`sol|${tk.address || tk.symbol}`, price, null) // no per-bar volume feed — unit weight, never faked;
      await aes.resolveSolAesRows(userId, tk.symbol, price).catch(() => 0);
      if (series.length < 35 || !aes.aesShouldRun('sol', userId, tk.symbol)) continue;
      // AES quarantine (queue 3): same mint / fresh-price / dedupe rules
      // as the native lane — the AES lane bypassed #217 mechanics and
      // stacked 671 clone rows over 58 coin-days. Kill: SOL_AES_QUARANTINE=off.
      let refPrice: number | null = null;
      if (process.env.SOL_AES_QUARANTINE !== 'off') {
        if (!tk.address) continue; // mint identity required, never symbol-only
        const openNative = state
          ? [...state.shadowPositions, ...state.paperPositions].filter(p => p.status === 'open')
          : [];
        if (solCoinAlreadyOpen(openNative, tk.address, tk.symbol)) continue;
        if (state && solReentryBlocked(state.closedShadowPositions, tk.address)) continue;
        if (!state) continue; // no native book to dedupe against — stay quarantined
        refPrice = await referenceEntryPrice(state, tk.symbol, tk.address, price);
        if (!refPrice) continue; // stale/junk-pool scan price — same skip as native
      }
      await aes.runAllEngineShadowHook({
        engine: 'sol', userId, symbol: tk.symbol, seriesKind: 'scan_price_series',
        candles: series,
        extra: {
          mint: tk.address, dex: (tk.dexId || '').toLowerCase().split('_')[0],
          liquidityUsd: tk.liquidity ?? null, priceChange1h: tk.priceChange1h ?? null,
          priceChange24h: tk.priceChange24h ?? null, volume24h: tk.volume24h ?? null,
          refPrice, tokenAgeHours: tk.createdAt ? (Date.now() - new Date(tk.createdAt).getTime()) / 3_600_000 : null,
        },
      }).catch(() => ({ opened: 0, signals: 0 }));
    }
  } catch { /* shadow lane never breaks a scan */ }
}

async function monitorShadowPositions(userId: number, state: SolEngineState) {
  const openPositions = state.shadowPositions.filter(p => p.status === 'open');
  if (openPositions.length === 0) return;
  const wsb = await import('./win-side-brain').catch(() => null);
  const wsOn = !!wsb && wsb.winSideBrainOn();
  // No scan-price fallback (see SOL_BIG_MOVE_PCT).
  const marks = await fetchMintMarks(openPositions.map(p => p.mint)).catch(() => ({} as Record<string, SolMintMark>));
  const priceMap: Record<string, number> = {};
  for (const [mint, m] of Object.entries(marks)) priceMap[mint] = m.price;
  const feedAlive = Object.keys(priceMap).length > 0;
  for (const pos of openPositions) {
    const effHold = effectiveMaxHoldMs(pos);
    const isMaxHold = Date.now() - new Date(pos.openedAt).getTime() > effHold.ms;
    // The 60-minute stop fires even without a fresh print — last mark prices it.
    const fresh = priceMap[pos.mint] > 0 ? priceMap[pos.mint] : 0;
    // Liquidity watchdog (queue 3): same dead-coin terminal rules as
    // paper. Shadow only — live is never watched or forced here.
    const { verdict: watchVerdict, track: watchT } = watchdogFor(userId, state, pos, 'shadow', effHold.ms, fresh, marks, feedAlive);
    const terminal = watchVerdict.forceClose ? watchVerdict : null;
    const currentPrice = terminal?.exitPrice ?? (fresh || (isMaxHold ? pos.currentPrice : 0));
    if (!currentPrice || currentPrice <= 0) continue;
    const unpriced = !terminal && !fresh && pos.currentPrice === pos.entryPrice;
    const lastGood = pos.currentPrice > 0 ? pos.currentPrice : pos.entryPrice;
    if (!terminal && isBadPriceSample(currentPrice, lastGood)) { watchT.badStreak++; continue; }
    if (!terminal && fresh && !(await confirmBigUpMove(pos.mint, fresh, lastGood))) { watchT.uncStreak++; continue; }
    // Mechanics fix: gap-down beyond 3x stop needs second-source confirm.
    if (!terminal && fresh && !(await confirmGapDownPrint(pos, fresh, lastGood))) { watchT.uncStreak++; continue; }
    if (fresh) { watchT.badStreak = 0; watchT.uncStreak = 0; }
    pos.currentPrice = currentPrice;
    if (!pos.peakPrice || currentPrice > pos.peakPrice) pos.peakPrice = currentPrice;
    // Breakeven-arm test lane (queue 3): stamp-only counterfactual —
    // would a +4-5% breakeven arm have exited? Native exits unchanged.
    if (fresh && !terminal) {
      pos.beArmTest = breakevenArmStep(
        pos.beArmTest ?? { armed: false, wouldExit: false, exitGainPct: null }, pos, currentPrice);
    }
    const rawGainPct = ((currentPrice - pos.entryPrice) / pos.entryPrice) * 100;
    // Win-Side Brain excursion fold (win-side-lanes.ts): this monitor's
    // own polled prices — the running high-water/low-water marks plus
    // an R checkpoint at the first poll at or past each fixed mark.
    // Prices between polls are never reconstructed.
    if (wsOn && wsb) {
      if (!pos.troughPrice || currentPrice < pos.troughPrice) pos.troughPrice = currentPrice;
      if (!pos.exc) pos.exc = wsb.newExcursionState();
      const peakGain = pos.peakPrice && pos.entryPrice > 0 ? ((pos.peakPrice - pos.entryPrice) / pos.entryPrice) * 100 : 0;
      const troughLoss = pos.troughPrice && pos.entryPrice > 0 ? Math.max((pos.entryPrice - pos.troughPrice) / pos.entryPrice * 100, 0) : 0;
      wsb.observeExcursionCandle(pos.exc, {
        atMin: (Date.now() - new Date(pos.openedAt).getTime()) / 60000,
        gainPct: Math.max(peakGain, 0), adversePct: troughLoss,
        closeR: pos.slPct > 0 ? rawGainPct / pos.slPct : null,
      });
    }
    const isFastExit = pos.strategyId === FAST_EXIT_ID;
    // Fast-exit scalp (shadow only): own ladder/trail/90s clock replaces
    // the learned-rules exit for this strategy; every other guard stands.
    let feReason: string | null = null;
    if (isFastExit && !terminal) {
      if (!pos.fastExit) pos.fastExit = newFastExitState();
      const ageSec = (Date.now() - new Date(pos.openedAt).getTime()) / 1000;
      const fe = fastExitStep(pos.fastExit, rawGainPct, ageSec, pos.slPct);
      if (fe.bankedNow) {
        addActivity(state, { type: 'strategy', message: `🏁 SHADOW fast-exit: ${pos.symbol} banked 1/3 into USDC at +${fe.bankedNow.gainPct.toFixed(2)}% (${pos.fastExit.banked.length}/2 legs)` });
      }
      if (fe.action === 'exit') feReason = `fast_${fe.reason}`;
    }
    const isWin = !isFastExit && rawGainPct >= pos.targetPct;
    // Mechanics fix: velocity exit before the gap through the stop.
    const isVelocity = !!fresh && solStopVelocityExit({ entryPrice: pos.entryPrice, lastPrice: lastGood, currentPrice, slPct: pos.slPct });
    const isLoss = rawGainPct <= -pos.slPct || isVelocity;
    // Learned rules: breakeven floor, half off at +15%, trail the rest.
    let lrReason: 'breakeven' | 'trail' | null = null;
    if (!isFastExit && solLearnedRulesOn() && !isWin && !isLoss && !isMaxHold) {
      const tgGuard = await solTrailGuardFor(userId, pos.strategyId, pos.symbol);
      if (tgGuard) { pos.trailGuardId = tgGuard.id; pos.trailGuardAction = tgGuard.action; pos.trailGuardProfile = tgGuard.profile as SolTrailProfile; }
      const step = learnedExitStep(pos, currentPrice, tgGuard ? (tgGuard.profile as SolTrailProfile) : undefined);
      if (step.action === 'exit') lrReason = step.reason;
      else {
        if (step.breakevenJustSet) pos.breakevenActive = true;
        if (step.partialJustTaken != null) pos.partialGainPct = step.partialJustTaken;
      }
      // Trail Brain (shadow): strategy-keyed learned parameters, same
      // rule as the paper monitor — guards win, the floor is clamped
      // at the position's own stop, attribution rides the close write.
      if (!tgGuard) {
        const tb = await trailBrainSolConsult(userId, pos.strategyId);
        if (tb) {
          const peakGain = pos.peakPrice && pos.entryPrice > 0 ? ((pos.peakPrice - pos.entryPrice) / pos.entryPrice) * 100 : rawGainPct;
          const d = trailBrainDecide(tb.params, { peak: Math.max(peakGain, rawGainPct), current: rawGainPct, stopFloor: -(pos.slPct || 15) });
          if (d.binding) {
            pos.trailBrainVersion = tb.version;
            pos.trailBrainGroup = tb.groupKey;
            if (d.exitNow && !lrReason) lrReason = 'trail';
          }
        }
      }
    }
    // Whole-position gain (blends the banked half when a partial was taken;
    // fast-exit blends its USDC ladder legs instead).
    const gainPct = isFastExit && pos.fastExit
      ? fastExitBlendGain(pos.fastExit, rawGainPct)
      : blendGain(rawGainPct, pos.partialGainPct);
    if (isWin || isLoss || isMaxHold || lrReason || feReason || terminal) {
      const reason = terminal ? 'dead' : feReason ? (feReason === 'fast_stop' ? 'sl' : feReason === 'fast_time_stop' ? 'max_hold' : 'trail') : isMaxHold ? 'max_hold' : isWin ? 'tp' : isLoss ? 'sl' : lrReason!;
      pos.status = 'closed';
      pos.closedAt = new Date().toISOString();
      // NET of the round-trip cost stamped at entry; NULL = no result (shadow_ledger skips it).
      // Fast-exit pays half a round trip extra per ladder sell.
      const totalCostPct = isFastExit && pos.fastExit
        ? fastExitCostPct(pos.fastExit, pos.costPct ?? 0)
        : (pos.costPct ?? 0);
      pos.grossPnlPct = unpriced ? undefined : gainPct;
      pos.closePnlPct = unpriced ? undefined : gainPct - totalCostPct;
      pos.exitReason = terminal ? terminal.exitReason! : unpriced ? 'max_hold_unpriced' : feReason ? feReason : (isVelocity && reason === 'sl' ? 'sl_velocity' : reason);
      pos.closeReason = reason as SolAutoPosition['closeReason'];
      import('./sol-shadow-stats').then((m) => m.recordSolShadowClose({
        positionId: pos.id, exitReason: pos.exitReason || reason,
        holdMinutes: (Date.now() - new Date(pos.openedAt).getTime()) / 60000,
        grossPct: unpriced ? null : gainPct, netPct: pos.closePnlPct ?? null,
        peakGainPct: pos.peakPrice && pos.entryPrice > 0 ? ((pos.peakPrice - pos.entryPrice) / pos.entryPrice) * 100 : null,
        trailGuardId: pos.trailGuardId ?? null, trailGuardAction: pos.trailGuardAction ?? null,
        trailGuardProfile: pos.trailGuardProfile ?? null,
        trailBrainVersion: pos.trailBrainVersion ?? null, trailBrainGroup: pos.trailBrainGroup ?? null,
        peakLossPct: pos.exc?.peakLossPct ?? null,
        peakGainAtMin: pos.exc?.peakGainAtMin ?? null,
        peakLossAtMin: pos.exc?.peakLossAtMin ?? null,
        pathR: pos.exc && wsb ? wsb.withCloseCheckpoint(pos.exc.pathR, pos.closePnlPct != null && pos.slPct > 0 ? pos.closePnlPct / pos.slPct : null) : null,
        slPct: pos.slPct, targetPct: pos.targetPct,
        rMultiple: pos.closePnlPct != null && pos.slPct > 0 ? pos.closePnlPct / pos.slPct : null,
        beArmTestArmed: pos.beArmTest?.armed ?? null,
        beArmTestWouldExit: pos.beArmTest?.wouldExit ?? null,
        beArmTestExitGainPct: pos.beArmTest?.exitGainPct ?? null,
      })).catch(() => {});
      // Brain writer for shadow closes (queue 3 — was missing: only
      // paper/live wrote sol_brain_outcomes). Recorded as source
      // 'shadow'; excluded from sizing/gating in sol-brain.ts.
      if (pos.closePnlPct != null) {
        recordSolBrainOutcome({
          userId, symbol: pos.symbol, strategy: pos.strategyId || 'unknown', direction: 'long',
          returnPct: pos.closePnlPct,
          holdingMinutes: Math.max(0, Math.round((Date.now() - new Date(pos.openedAt).getTime()) / 60000)),
          exitReason: pos.exitReason || reason, profitLoss: pos.size * (pos.closePnlPct / 100),
          source: 'shadow',
        }).catch(() => {});
      }
      state.closedShadowPositions.unshift(pos);
      if (state.closedShadowPositions.length > 50) state.closedShadowPositions = state.closedShadowPositions.slice(0, 50);
      upsertPosition(userId, pos).catch(() => {});
      if (pos.strategyId === 'pump_scalp_60') addActivity(state, {
        type: 'info',
        message: `🕶️ SHADOW exit (${reason === 'max_hold' ? '60-min window over' : reason === 'tp' ? 'target hit' : 'stop hit'}): ${pos.symbol} closed @ $${currentPrice.toFixed(6)} — ${gainPct >= 0 ? '+' : ''}${gainPct.toFixed(2)}% gross, ${(gainPct - (pos.costPct ?? 0)).toFixed(2)}% after ${(pos.costPct ?? 0).toFixed(2)}% costs (shadow test, no real money)`,
      });
    }
  }
  state.shadowPositions = state.shadowPositions.filter(p => p.status === 'open');
}

async function monitorLivePositions(userId: number, state: SolEngineState) {
  const allOpen = state.livePositions.filter(p => p.status === 'open');
  if (allOpen.length === 0) return;

  const now = Date.now();

  // Prune expired pending exits
  state.pendingExits = state.pendingExits.filter(e => new Date(e.expiresAt).getTime() > now);

  // FIX 5: reconcile any lingering zero-amount open positions to a terminal state
  // instead of skipping them forever (they hold no tokens — can never be sold).
  for (const pos of allOpen) {
    if (!(pos.entryPrice > 0) || !(pos.tokenAmount > 0)) {
      finalizeAbandonedPosition(userId, state, pos, 'reconciled_zero_amount');
    }
  }

  const openPositions = state.livePositions.filter(p => p.status === 'open' && p.entryPrice > 0 && p.tokenAmount > 0);
  if (openPositions.length === 0) return;

  // FIX 1/7: price is fetched FRESH BY MINT (not by scan membership) so TP/SL
  // evaluate every cycle even after a token stops trending. Volume is best-effort
  // from the scan, keyed by MINT (memecoin symbols collide).
  const volumeMap: Record<string, number> = {};
  for (const r of state.lastResults) {
    if (r.token.address) volumeMap[r.token.address] = r.token.volume24h || 0;
  }
  // No scan-price fallback (see SOL_BIG_MOVE_PCT): a junk-pool print could
  // fire a live TP/trail. A missed mint simply isn't acted on this cycle;
  // the max-hold stop below still forces an exit.
  const priceMap = await fetchPricesByMint(openPositions.map(p => p.mint)).catch(() => ({} as Record<string, number>));

  for (const pos of openPositions) {
    // FIX 8: max-hold time stop — force-exit anything older than the limit so a
    // position can never orphan indefinitely, even if pricing keeps failing.
    // The limit is per-position: a strategy time stop (Pump Scalp 60: 60
    // minutes) wins over the global cap via effectiveMaxHoldMs.
    const ageMs = Date.now() - new Date(pos.openedAt).getTime();
    const effHold = effectiveMaxHoldMs(pos);
    if (ageMs > effHold.ms) {
      const alreadyQueuedMH = state.pendingExits.some(e => e.positionId === pos.id);
      if (!alreadyQueuedMH) {
        addActivity(state, {
          type: 'live_sell',
          message: `⏱️ Max-hold reached: ${pos.symbol} held ${(ageMs / 60000).toFixed(0)}min (${effHold.label}) — forcing exit`,
        });
        const forcedSold = await executeServerSideSell(userId, pos, 'sl', state);
        if (!forcedSold) {
          const createdMH = new Date();
          state.pendingExits.push({
            positionId: pos.id, symbol: pos.symbol, mint: pos.mint,
            tokenAmount: pos.tokenAmount, decimals: pos.decimals, reason: 'sl',
            createdAt: createdMH.toISOString(), expiresAt: new Date(createdMH.getTime() + 90000).toISOString(),
          });
        }
      }
      continue;
    }

    const currentPrice = priceMap[pos.mint];
    if (!currentPrice || currentPrice <= 0) continue;
    // Reject a corrupt price print before it can trigger a phantom TP/SL or bank
    // an impossible live P&L (the RAY +484,517% bug).
    if (isBadPriceSample(currentPrice, pos.currentPrice > 0 ? pos.currentPrice : pos.entryPrice)) {
      addActivity(state, { type: 'live_signal', message: `⚠️ ${pos.symbol}: bad price sample ignored ($${currentPrice} vs $${(pos.currentPrice > 0 ? pos.currentPrice : pos.entryPrice)}) — not acting this cycle` });
      continue;
    }
    // Upward jumps need a second source (never blocks a falling price → stops still fire).
    {
      const _lastGood = pos.currentPrice > 0 ? pos.currentPrice : pos.entryPrice;
      if (!(await confirmBigUpMove(pos.mint, currentPrice, _lastGood))) {
        addActivity(state, { type: 'live_signal', message: `⚠️ ${pos.symbol}: +${(((currentPrice - _lastGood) / _lastGood) * 100).toFixed(0)}% jump not confirmed by a second source — not acting this cycle` });
        continue;
      }
    }

    pos.currentPrice = currentPrice;
    const gainPct = ((currentPrice - pos.entryPrice) / pos.entryPrice) * 100;

    // Update peak price
    if (!pos.peakPrice || currentPrice > pos.peakPrice) pos.peakPrice = currentPrice;

    // Skip if a pending exit already queued for this position
    const alreadyQueued = state.pendingExits.some(e => e.positionId === pos.id);
    if (alreadyQueued) continue;

    // Staged trail check (mirrors paper logic) — uses position's stored trailActivationPct
    const liveTrailActivation = (pos.trailActivationPct && pos.trailActivationPct > 0) ? pos.trailActivationPct : 20;
    const volStatus = getVolStatus(pos.entryVolume24h || 0, volumeMap[pos.mint] || 0);
    let trailHit = false;
    if (gainPct >= liveTrailActivation && pos.peakPrice) {
      if (!pos.trailingActive) {
        pos.trailingActive = true;
        addActivity(state, { type: 'info', message: `🔒 Live Trail LOCKED: ${pos.symbol} hit +${gainPct.toFixed(1)}% (activation: ${liveTrailActivation}%) — staged trail active (${volStatus} vol)` });
      }
      const dist = computeServerTrailDist(gainPct, volStatus);
      const effectiveFloor = Math.max(pos.peakPrice * (1 - dist / 100), pos.entryPrice);
      if (currentPrice <= effectiveFloor) trailHit = true;
    }

    // Trail Brain (live): the strategy's learned floor, strategy-keyed
    // only. It can only add an exit the staged trail had not reached —
    // the floor is clamped at the position's own stop inside
    // trailBrainDecide, and TP/SL below are untouched.
    if (!trailHit && pos.peakPrice) {
      const tb = await trailBrainSolConsult(userId, pos.strategyId);
      if (tb) {
        const peakGain = ((pos.peakPrice - pos.entryPrice) / pos.entryPrice) * 100;
        const d = trailBrainDecide(tb.params, { peak: Math.max(peakGain, gainPct), current: gainPct, stopFloor: -(pos.slPct || 15) });
        if (d.binding) {
          pos.trailBrainVersion = tb.version;
          pos.trailBrainGroup = tb.groupKey;
          if (d.exitNow) {
            trailHit = true;
            addActivity(state, { type: 'info', message: `🧠 Trail Brain exit: ${pos.symbol} at ${gainPct.toFixed(1)}% — peaked +${peakGain.toFixed(1)}%, learned floor ${d.floor.toFixed(1)}% (group v${tb.version})` });
          }
        }
      }
    }

    const tpHit = gainPct >= pos.targetPct;
    const slHit = gainPct <= -pos.slPct;

    if (tpHit || slHit || trailHit) {
      const reason: 'tp' | 'sl' | 'trail' = tpHit ? 'tp' : trailHit ? 'trail' : 'sl';

      // Try server-side sell first (if bot wallet is configured)
      const serverSold = await executeServerSideSell(userId, pos, reason as any, state);
      if (!serverSold) {
        // Fall back to browser-based exit queue
        const created = new Date();
        const expires = new Date(created.getTime() + 90000);
        state.pendingExits.push({
          positionId: pos.id,
          symbol: pos.symbol,
          mint: pos.mint,
          tokenAmount: pos.tokenAmount,
          decimals: pos.decimals,
          reason: reason === 'trail' ? 'sl' : reason,
          createdAt: created.toISOString(),
          expiresAt: expires.toISOString(),
        });
        addActivity(state, {
          type: 'live_sell',
          message: tpHit
            ? `🎯 TP hit: ${pos.symbol} +${gainPct.toFixed(1)}% — sell queued for wallet execution`
            : trailHit
            ? `🔒 Trail exit: ${pos.symbol} +${gainPct.toFixed(1)}% — sell queued for wallet execution`
            : `🛡️ SL hit: ${pos.symbol} ${gainPct.toFixed(1)}% — sell queued for wallet execution`,
        });
      }
    }
  }
}

// ── Server wallet balance refresh ────────────────────────────────────────────
// Keeps currentPortfolioValue in sync with the real on-chain balance so the
// engine always sizes live positions from the actual available SOL.
// Throttled to at most once every 60 s to avoid hammering the RPC node.
async function refreshServerWalletBalance(userId: number, state: SolEngineState): Promise<void> {
  if (!state.liveTradeEnabled) return;
  const now = Date.now();
  if (now - state.lastWalletRefreshAt < 60_000) return; // already fresh
  state.lastWalletRefreshAt = now;

  try {
    const [settings] = await db.select({ serverWalletKey: solEngineSettings.serverWalletKey })
      .from(solEngineSettings).where(eq(solEngineSettings.userId, userId));
    if (!settings?.serverWalletKey) return;

    const privateKeyBase58 = decryptWalletKey(settings.serverWalletKey);
    const { Keypair, Connection } = await import('@solana/web3.js');
    const bs58 = (await import('bs58')).default;
    const keypair = Keypair.fromSecretKey(bs58.decode(privateKeyBase58));
    const rpcUrl = process.env.SOLANA_RPC_URL || 'https://mainnet.helius-rpc.com/?api-key=15319bf4-5b40-4958-ac8d-6313aa55eb92';
    const connection = new Connection(rpcUrl, { commitment: 'confirmed' });
    const lamports = await connection.getBalance(keypair.publicKey);
    const solBalance = lamports / 1e9;

    state.serverWalletBalance = solBalance;

    // Always keep currentPortfolioValue in sync with the server wallet for live mode
    if (Math.abs(state.currentPortfolioValue - solBalance) > 0.001) {
      console.log(`[SolEngine] Wallet sync: ${state.currentPortfolioValue.toFixed(4)} → ${solBalance.toFixed(4)} SOL (user ${userId})`);
      state.currentPortfolioValue = solBalance;
    }
  } catch (err) {
    console.warn('[SolEngine] refreshServerWalletBalance failed:', err instanceof Error ? err.message : err);
  }
}

// Prune the per-token maps that otherwise grow one entry per unique memecoin
// forever (Sol runs in the FX web process, so its memory is FX's memory). Called
// once per scan — cheap, bounded work.
function pruneEngineMaps(state: SolEngineState): void {
  const now = Date.now();
  const ONE_HOUR = 60 * 60_000;
  const REVIEW_TTL = 5 * 60_000;
  const MAX_SNAPSHOTS = 500;
  // Timestamp-valued maps: drop stale entries.
  for (const k of Object.keys(state.lastTriggerAt)) {
    if (now - (state.lastTriggerAt[k] || 0) > ONE_HOUR) delete state.lastTriggerAt[k];
  }
  for (const k of Object.keys(state.aiReviewCache)) {
    if (now - (state.aiReviewCache[k]?.ts || 0) > REVIEW_TTL) delete state.aiReviewCache[k];
  }
  state.signalCooldowns.forEach((ts, k) => {
    if (now - (ts || 0) > ONE_HOUR) state.signalCooldowns.delete(k);
  });
  // lastTokenSnapshot has no timestamp — cap by size, evicting oldest-inserted.
  const snapKeys = Object.keys(state.lastTokenSnapshot);
  if (snapKeys.length > MAX_SNAPSHOTS) {
    for (const k of snapKeys.slice(0, snapKeys.length - MAX_SNAPSHOTS)) delete state.lastTokenSnapshot[k];
  }
}

async function runScan(userId: number, state: SolEngineState, triggerToken?: string) {
  if (!state.isRunning) return;
  // In-flight guard: a scan routinely outlives the 8s power-surge re-trigger and
  // can outlast the adaptive interval, so overlapping runScan calls (surge, manual,
  // or a double-start race) must NOT execute concurrently — they would mutate the
  // same position/stats arrays across await points and, via the tail reschedule,
  // spawn additional permanent steady loops that compound Sol's draw on the shared
  // AI provider / Solana RPC / DB pool and starve the FX engine. Skip re-entry.
  if (state.isScanning) return;
  state.isScanning = true;
  try {
    // ── Weekend boost: Friday through Sunday, lower each strategy's confidence
    // floor while FX is closed/thin so Sol carries more of the week's activity.
    // Computed once per cycle; SOL_STRATEGIES' minConfidence values are fixed
    // constants on the shared array, not per-user state, so the boost is
    // applied at the comparison sites below rather than mutated onto the array.
    const _boostActive = weekendBoostActive();
    const _effMinConf = (s: SolStrategy) => _boostActive ? boostedMinConfidence(s.minConfidence) : s.minConfidence;

    // ── Reset daily trade counter at UTC midnight ────────────────────────────
    const todayUTC = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
    if (state.dailyTradeDate !== todayUTC) {
      state.dailyTradeDate = todayUTC;
      state.dailyTradeCount = 0;
    }

    // Sync server wallet balance before each scan so position sizing uses live SOL
    await refreshServerWalletBalance(userId, state).catch(() => {});

    // Warm the self-learning brain once per cycle so sizing/gating read fresh learning.
    if (SOL_BRAIN_ENABLED) await getOrRefreshSolBrain(userId).catch(() => {});

    const macro = await fetchCryptoMacroContext().catch(() => null);
    state.lastMacro = macro;

    // Warn once per scan cycle when macro is bearish so user understands why
    // confidence is reduced — previously this silently blocked ALL trades.
    if (macro && macro.bias === 'RISK_OFF') {
      addActivity(state, {
        type: 'info',
        message: `📉 Macro RISK_OFF: BTC${macro.btcChange >= 0 ? '+' : ''}${macro.btcChange.toFixed(1)}% / ETH${macro.ethChange >= 0 ? '+' : ''}${macro.ethChange.toFixed(1)}% / SOL${macro.solChange >= 0 ? '+' : ''}${macro.solChange.toFixed(1)}% — signal confidence reduced by 8%. Engine still trading at reduced size.`,
      });
    }

    const shieldFilter = state.config.shieldEnabled && state.shieldActive;

    const { getUniversalAIClientForUser } = await import('../openai');
    const userOpenai = await getUniversalAIClientForUser(userId, { engine: true }).catch(() => null);

    const scanResult = await scanAndAnalyzeTokens(
      state.config.maxTokens,
      state.config.dexFilter,
      {
        signalWeights: state.signalWeights,
        macro: macro || undefined,
        kellyStats: state.config.useKelly ? state.kellyStats : undefined,
        portfolioSol: state.currentPortfolioValue,
        shieldActive: shieldFilter,
        minConfidence: state.config.minConfidence,
        openai: userOpenai || undefined,
      }
    );

    const now = Date.now();
    state.lastScanAt = now;

    // ── Run 2nd confirmation AI review BEFORE the trade loop ─────────────────
    // Previously this was fire-and-forget AFTER all trades — meaning new tokens
    // always traded on first appearance with zero AI review. Now we await it so
    // lastAgentConsensus is fully populated before any trade decision is made.
    // The 5-minute cache makes this instant on repeat scans; only the first scan
    // for a new set of signals incurs the AI latency (~3-8s).
    // Open positions are also passed so the AI can recommend TRAIL/CLOSE actions.
    const hasBuySignals = scanResult.some(t => t.signal === 'STRONG_BUY' || t.signal === 'BUY');
    const allOpenPositions = [
      ...state.livePositions.filter(p => p.status === 'open').map(p => {
        // FIX 7: match scan → position by MINT (memecoin symbols collide).
        const latestPrice = scanResult.find(r => r.token.address === p.mint);
        const currentPrice = latestPrice ? parseFloat(latestPrice.token.priceUsd) || p.currentPrice : p.currentPrice;
        const gainPct = p.entryPrice > 0 ? ((currentPrice - p.entryPrice) / p.entryPrice) * 100 : 0;
        return { symbol: p.symbol, entryPrice: p.entryPrice, currentPrice, gainPct, volumeStatus: 'average' };
      }),
      ...state.paperPositions.filter(p => p.status === 'open').map(p => {
        const latestPrice = scanResult.find(r => r.token.address === p.mint);
        const currentPrice = latestPrice ? parseFloat(latestPrice.token.priceUsd) || p.currentPrice : p.currentPrice;
        const gainPct = p.entryPrice > 0 ? ((currentPrice - p.entryPrice) / p.entryPrice) * 100 : 0;
        return { symbol: p.symbol, entryPrice: p.entryPrice, currentPrice, gainPct, volumeStatus: 'average' };
      }),
    ].slice(0, 5); // cap at 5 to keep prompt compact

    // Throttle (2026-10-30): the review ran after EVERY scan — ~10 small AI
    // calls a minute once Sol paper started (40/h → 400–580/h). At most one
    // review per SOL_AI_REVIEW_MIN_SECONDS (180); consensus verdicts stay
    // valid for 10 min (CONSENSUS_TTL_MS), so entries still see fresh ones.
    const _reviewEveryMs = Math.max(30, Number(process.env.SOL_AI_REVIEW_MIN_SECONDS ?? 180)) * 1000;
    const _sinceReview = Date.now() - ((state as any)._lastAIReviewAt || 0);
    if ((hasBuySignals || allOpenPositions.length > 0) && _sinceReview >= _reviewEveryMs) {
      (state as any)._lastAIReviewAt = Date.now();
      await runSolAIReview(userId, state, scanResult, allOpenPositions).catch(() => {});
    }

    for (const dex of DEX_NAMES) {
      state.signalWeights[dex] = Math.round((state.signalWeights[dex] * 0.99 + 1.0 * 0.01) * 1000) / 1000;
    }

    for (const analysis of scanResult) {
      const key = analysis.token.address;
      const prev = state.lastTokenSnapshot[key];
      if (prev && analysis.token.volume24h > 0 && prev.volume > 0) {
        const volumeMultiple = analysis.token.volume24h / prev.volume;
        const lastTrigger = state.lastTriggerAt[key] || 0;
        if (volumeMultiple >= 3 && now - lastTrigger > 60000) {
          state.lastTriggerAt[key] = now;
          addActivity(state, {
            type: 'trigger',
            message: `⚡ Power surge on ${analysis.token.symbol} (${volumeMultiple.toFixed(1)}×) — knowledge deepens in 8s`,
          });
          setTimeout(() => runScan(userId, state, analysis.token.symbol), 8000);
        }
      }
      state.lastTokenSnapshot[key] = {
        volume: analysis.token.volume24h,
        price: parseFloat(analysis.token.priceUsd) || 0,
        signal: analysis.signal,
        confidence: analysis.confidence,
      };

      // Allow entry when:
      //   • Live portfolio value is set (real SOL), OR
      //   • Paper trade is enabled (will use currentPortfolioValue, paperPortfolioValue, or 10 SOL default)
      //   • Live trade enabled with server wallet (portfolio still needed for sizing, but warn separately)
      const hasPaperCapital = state.autoTradeEnabled; // paper always has a fallback default
      const hasLiveCapital  = state.liveTradeEnabled && state.currentPortfolioValue > 0;
      // FIX: only allow entry when a mode is explicitly enabled — do NOT use currentPortfolioValue
      // as a third condition, because it made canEnterTrade=true even when both modes are OFF,
      // which silently swallowed signals without logging a helpful warning or executing any trade.
      const canEnterTrade   = hasPaperCapital || hasLiveCapital;

      if ((analysis.signal === 'STRONG_BUY' || analysis.signal === 'BUY') && !canEnterTrade) {
        // Signal fired but nothing is enabled or configured — log it clearly so the user knows
        if (state.liveTradeEnabled && state.currentPortfolioValue <= 0) {
          addActivity(state, {
            type: 'info',
            message: `⚠️ Live signal skipped: ${analysis.token.symbol} — Live Trade is ON but portfolio SOL value is 0. Set it in engine settings → Portfolio Value.`,
          });
        } else {
          // Both modes are off — show the signal so the user can see activity and knows to enable paper mode
          addActivity(state, {
            type: 'info',
            message: `📡 Signal: ${analysis.token.symbol} [${analysis.signal} ${analysis.confidence}%] — Paper & Live trade are OFF. Toggle Paper Trade ON in the ⚙️ Settings panel to auto-execute.`,
          });
        }
        continue; // Don't process direction filter or trade logic — nothing can execute
      }

      // ── Direction filter ─────────────────────────────────────────────────────
      const dirFilter = state.config.directionFilter || 'buy_only';
      const isBuySignal = analysis.signal === 'STRONG_BUY' || analysis.signal === 'BUY';
      const isSellSignal = analysis.signal === 'SELL' || analysis.signal === 'STRONG_SELL';
      if (dirFilter === 'buy_only' && !isBuySignal) continue;
      if (dirFilter === 'sell_only' && !isSellSignal) continue;
      // 'both' passes all signals through

      if ((analysis.signal === 'STRONG_BUY' || analysis.signal === 'BUY') && canEnterTrade) {

        // ── Overextension filter: skip tokens already up >80% in 24h ───────────
        // Chasing a token after an 80%+ pump dramatically increases the chance of
        // buying the top. These are almost always exits not entries.
        // Pump Scalp 60 exception: when that strategy is armed and the token
        // passes its own hot-window gate, riding a pump IS the strategy (with
        // a hard 60-minute exit), so the 24h gate is waived for it alone —
        // every other strategy keeps the protection because the entry still
        // has to confirm through its own filter below.
        const pumpScalpArmed = state.activeStrategy === 'pump_scalp_60' || state.activeStrategies.includes('pump_scalp_60');
        const waiveOverextension = pumpScalpArmed && passesPumpScalpGate(analysis.token);
        if (analysis.token.priceChange24h > 80 && !waiveOverextension) {
          addActivity(state, {
            type: 'info',
            message: `⛔ Overextended: ${analysis.token.symbol} skipped — already +${analysis.token.priceChange24h.toFixed(0)}% in 24h (>80% = likely top)`,
          });
          continue;
        }

        // ── AI/Quant consensus gate: STRONG_SKIP from prior review blocks entry ─
        // runSolAIReview fires after each scan and stores results in lastAgentConsensus.
        // If both the AI and quant rules said SKIP on this symbol, don't trade it.
        // BUG 5 FIX: Added 10-minute TTL — stale SKIP verdicts from hours ago
        // were permanently blocking tokens even after market structure changed.
        const CONSENSUS_TTL_MS = 10 * 60 * 1000; // 10 minutes
        const priorConsensus = state.lastAgentConsensus?.find(c => c.symbol === analysis.token.symbol);
        const consensusAge = priorConsensus?.timestamp
          ? Date.now() - new Date(priorConsensus.timestamp).getTime()
          : Infinity;
        const consensusStale = consensusAge > CONSENSUS_TTL_MS;
        if (priorConsensus && !consensusStale && priorConsensus.consensus === 'STRONG_SKIP') {
          addActivity(state, {
            type: 'info',
            message: `🤖❌ Consensus BLOCK: ${analysis.token.symbol} — both AI and quant said SKIP (quant score: ${priorConsensus.quantScore}). That's the mathematics.`,
          });
          continue;
        }
        // Also block if quant alone gives a hard SKIP with a very low score (<10)
        if (priorConsensus && !consensusStale && priorConsensus.quantVerdict === 'SKIP' && priorConsensus.quantScore < 10) {
          addActivity(state, {
            type: 'info',
            message: `📐❌ Quant BLOCK: ${analysis.token.symbol} — quant score ${priorConsensus.quantScore} too low. Knowledge yourself.`,
          });
          continue;
        }

        const dexKey = (analysis.token.dexId || '').toLowerCase().split('_')[0];

        // ── Adaptive mode: auto-select strategy from current scan results ──
        let activeStrats = state.activeStrategies.length > 0 ? state.activeStrategies : [state.activeStrategy];
        const isAdaptiveMode = activeStrats.includes('adaptive') || state.activeStrategy === 'adaptive';
        if (isAdaptiveMode) {
          const autoRec = selectAdaptiveSolStrategy(state.lastMacro, scanResult);
          if (!state._adaptiveStrategy || state._adaptiveStrategy !== autoRec.strategyId) {
            state._adaptiveStrategy = autoRec.strategyId;
            addActivity(state, {
              type: 'strategy',
              message: `🤖 Adaptive selected: ${SOL_STRATEGIES.find(s => s.id === autoRec.strategyId)?.icon || ''}${autoRec.strategyId.replace(/_/g, ' ').toUpperCase()} — ${autoRec.reason}`,
            });
          }
          activeStrats = [autoRec.strategyId];
        }

        // Multi-strategy: find all confirming strategies (standard gates + strategy-specific filter)
        // Learned rules: no entries on a falling hour.
        if (isFallingEntry(analysis.token.priceChange1h)) continue;
        const _resolvedStrats = activeStrats
          .map(id => SOL_STRATEGIES.find(s => s.id === id))
          .filter((s): s is SolStrategy => !!s);
        // Learned rules: paused strategies stay shadow-only. If every active
        // strategy is paused, skip the token rather than fall back to one.
        const _unpaused = _resolvedStrats.filter(s => !isSolStrategyPaused(s.id));
        if (_resolvedStrats.length > 0 && _unpaused.length === 0) continue;
        const confirmingStrats = _unpaused
          .filter(s => {
            if (analysis.confidence < _effMinConf(s)) return false;
            if (s.minSignal === 'STRONG_BUY' && analysis.signal !== 'STRONG_BUY') return false;
            if (s.maxRisk === 'LOW' && (analysis.riskLevel === 'HIGH' || analysis.riskLevel === 'EXTREME')) return false;
            // Strategy-specific entry criteria — each strategy has unique conditions
            if (!passesStrategyFilter(analysis, s)) return false;
            return true;
          });

        if (confirmingStrats.length === 0) continue; // bugscan S1: no fallback to paused/unconfirmed strategy
        if (confirmingStrats.length >= 2) {
          const names = confirmingStrats.map(s => `${s.icon}${s.name}`).join(' + ');
          addActivity(state, {
            type: 'strategy',
            message: `🎯 Multi-Strategy Confirmed: ${analysis.token.symbol} — ${names} all in agreement. Knowledge multiplied.`,
          });
        }

        // Tightest time stop among the confirming strategies (Pump Scalp
        // 60's 60 minutes) — stamped onto the position/signal so the
        // monitors force-exit on the strategy's clock, whoever sized it.
        const stratCaps = confirmingStrats.map(s => s.maxHoldMinutes).filter((m): m is number => !!m && m > 0);
        const tightestMaxHold = stratCaps.length ? Math.min(...stratCaps) : undefined;

        // Use highest baseFraction strategy for sizing
        const bestStrat = confirmingStrats.sort((a, b) => b.baseFraction - a.baseFraction)[0];
        const paperAutoSize = computeAutoSolSize(state, dexKey, bestStrat, 'paper');
        const liveAutoSize = computeAutoSolSize(state, dexKey, bestStrat, 'live');
        if (paperAutoSize > 0) {
          analysis.recommendedSolAmount = paperAutoSize;
        }

        const paperSizeSOL = paperAutoSize > 0 ? paperAutoSize : computeAutoSolSize(state, dexKey, undefined, 'paper');
        const sizeSOL = liveAutoSize > 0 ? liveAutoSize : computeAutoSolSize(state, dexKey, undefined, 'live');
        const topStrat = confirmingStrats[0] || SOL_STRATEGIES.find(s => s.id === state.activeStrategy) || SOL_STRATEGIES[0];
        const tokenPrice = parseFloat(analysis.token.priceUsd) || 0;
        const tokenMint = analysis.token.address;
        const now2 = new Date().toISOString();

        // ── Max daily trades gate ────────────────────────────────────────────
        const maxDaily = state.config.maxDailyTrades || 0;
        if (maxDaily > 0 && state.dailyTradeCount >= maxDaily) {
          addActivity(state, {
            type: 'info',
            message: `🚫 Daily limit reached: ${analysis.token.symbol} skipped — ${state.dailyTradeCount}/${maxDaily} trades taken today. Resets at UTC midnight.`,
          });
          continue;
        }

        // ── Stop order price levels (when stopOrdersEnabled) ─────────────────
        let stopLossPrice: number | undefined;
        let takeProfitPrice: number | undefined;
        if (state.config.stopOrdersEnabled && tokenPrice > 0) {
          stopLossPrice = tokenPrice * (1 - state.autoTradeSL / 100);
          takeProfitPrice = tokenPrice * (1 + state.autoTradeTP / 100);
        }

        // Paper auto-trade
        if (state.autoTradeEnabled && paperSizeSOL > 0 && tokenPrice > 0) {
          const alreadyOpen = state.paperPositions.some(p => p.status === 'open' && (p.mint === tokenMint || p.symbol === analysis.token.symbol));
          // Same mint closed moments ago → don't churn straight back in (RAY was
          // entered 3× in 4 min, each closed instantly on a bad print).
          const recentlyClosed = state.closedPaperPositions.some(p =>
            p.mint === tokenMint && !!p.closedAt && Date.now() - new Date(p.closedAt).getTime() < SOL_REENTRY_COOLDOWN_MS)
            // Mechanics fix: 2h cooldown after a losing paper close.
            || solReentryBlocked(state.closedPaperPositions, tokenMint);
          const paperEntryPrice = (!alreadyOpen && !recentlyClosed)
            ? await referenceEntryPrice(state, analysis.token.symbol, tokenMint, tokenPrice)
            : null;
          if (paperEntryPrice) {
            // Paper's own stop levels from its reference entry; the shared
            // stopLossPrice/takeProfitPrice stay as-is for the live path below.
            const paperStop = state.config.stopOrdersEnabled ? paperEntryPrice * (1 - cappedSlPct(state.autoTradeSL) / 100) : undefined;
            const paperTp = state.config.stopOrdersEnabled ? paperEntryPrice * (1 + state.autoTradeTP / 100) : undefined;
            const pos: SolAutoPosition = {
              id: `paper_${Date.now()}_${analysis.token.symbol}`,
              symbol: analysis.token.symbol,
              mint: tokenMint,
              entryPrice: paperEntryPrice,
              currentPrice: paperEntryPrice,
              targetPct: state.autoTradeTP,
              slPct: cappedSlPct(state.autoTradeSL),
              size: paperSizeSOL,
              tokenAmount: 0,
              decimals: 9,
              strategyId: topStrat.id,
              maxHoldMinutes: tightestMaxHold,
              dex: dexKey,
              mode: 'paper',
              openedAt: now2,
              status: 'open',
              peakPrice: paperEntryPrice,
              trailingActive: false,
              breakevenActive: false,
              trailActivationPct: state.autoTrailActivationPct,
              trailDistancePct: state.autoTrailDistancePct,
              entryVolume24h: analysis.token.volume24h || 0,
              entryLiquidityUsd: analysis.token.liquidity || 0,
              stopLossPrice: paperStop,
              takeProfitPrice: paperTp,
              costPct: await solPaperCostPct(dexKey, paperSizeSOL, analysis.token.liquidity),
            };
            if (!solCostFloorOk(pos.slPct, pos.costPct)) {
              addActivity(state, { type: 'info', message: `⏭️ Paper skip ${pos.symbol}: stop ${pos.slPct.toFixed(1)}% can't outrun ${(pos.costPct ?? 0).toFixed(2)}% round-trip cost (cost floor)` });
            } else {
            state.paperPositions.push(pos);
            // Persist paper positions (2026-10-30): they were in-memory only,
            // so every redeploy wiped open paper trades. Restored on start by
            // loadEngineStateFromDb (mode='paper').
            upsertPosition(userId, pos).catch(() => {});
            state.dailyTradeCount++;
            const compoundNote = state.compoundMode ? ` [💹 Compounding ON — ${state.paperPortfolioValue.toFixed(3)} SOL pool]` : '';
            const stopNote = state.config.stopOrdersEnabled && paperStop
              ? ` | 🛑 Stop @$${paperStop.toFixed(6)} · 🎯 TP @$${paperTp?.toFixed(6)}`
              : ` | TP: +${state.autoTradeTP}% | SL: -${state.autoTradeSL}%`;
            addActivity(state, {
              type: 'paper_buy',
              message: `📄 Paper BUY: ${analysis.token.symbol} — ${paperSizeSOL.toFixed(3)} SOL @ $${paperEntryPrice.toFixed(6)} [${topStrat.icon}${topStrat.name}]${stopNote} | Breakeven @+8% · Trail @+20% (vol-adjusted)${compoundNote}`,
            });
            }
          }
        }

        // Live auto-trade: try server-side execution first, then queue for Phantom
        if (state.liveTradeEnabled && sizeSOL > 0 && tokenPrice > 0) {
          const alreadyOpen = state.livePositions.some(p => p.symbol === analysis.token.symbol && p.status === 'open')
            // Mechanics fix: one live position per coin by mint, plus
            // re-entry cooldown after a live close. Live gates unchanged.
            || solCoinAlreadyOpen(state.livePositions, tokenMint, analysis.token.symbol)
            || solReentryBlocked(state.closedLivePositions, tokenMint);
          const alreadyQueued = state.pendingSignals.some(s => s.symbol === analysis.token.symbol || (!!tokenMint && s.mint === tokenMint));
          const SIGNAL_COOLDOWN_MS = 5 * 60 * 1000;
          const lastRejected = state.signalCooldowns.get(tokenMint);
          const onCooldown = lastRejected && (Date.now() - lastRejected) < SIGNAL_COOLDOWN_MS;

          // ── LIVE-only confluence + brain gates (ported from the crypto engine edge) ──
          // Confluence: how many strategies independently confirm this token. We
          // re-evaluate against ALL strategies (not just activeStrats) so the gate
          // still works in adaptive mode, where activeStrats is collapsed to 1 —
          // the user chose "confluence applies to live entries regardless of adaptive".
          const confluenceCount = SOL_STRATEGIES.filter(s => {
            if (analysis.confidence < _effMinConf(s)) return false;
            if (s.minSignal === 'STRONG_BUY' && analysis.signal !== 'STRONG_BUY') return false;
            if (s.maxRisk === 'LOW' && (analysis.riskLevel === 'HIGH' || analysis.riskLevel === 'EXTREME')) return false;
            if (!passesStrategyFilter(analysis, s)) return false;
            return true;
          }).length;
          // Composite edge = token AI confidence + a bonus per extra confirming strategy.
          const compositeEdge = Math.min(100, analysis.confidence + Math.max(0, confluenceCount - 1) * SOL_CONFLUENCE_BONUS);
          const confluenceOk = confluenceCount >= SOL_CONFLUENCE_REQUIRED && compositeEdge >= SOL_COMPOSITE_FLOOR;
          // Brain gate (hard-block proven-losing setups).
          const brainGate = (SOL_BRAIN_ENABLED && SOL_BRAIN_GATING)
            ? solBrainGate(userId, analysis.token.symbol, topStrat.id, new Date().getUTCHours())
            : { blocked: false, reason: '' };
          // Brain size blend: scale the Kelly-blended live size by the brain multiplier.
          const brainMult = SOL_BRAIN_ENABLED ? solBrainSizeMultiplier(userId, analysis.token.symbol) : 1.0;
          const liveSizeSOL = brainMult !== 1.0 ? Math.round(sizeSOL * brainMult * 1000) / 1000 : sizeSOL;

          // Per-strategy live gate (sol-fx-live-gates.ts, Dec 13): the
          // position's strategy must be mastered + owner-tapped live
          // (default OFF). Live entries only — paper/shadow above are
          // practice and never gated; exits never gated. Dynamic import
          // (house pattern) so no cycle with the brain modules forms.
          const _liveGate = (!alreadyOpen && !alreadyQueued && !onCooldown)
            ? await import('./sol-fx-live-gates')
                .then((m) => m.consultSolFxLiveGate({
                  userId, lane: 'sol', keys: [topStrat.id], symbol: analysis.token.symbol,
                }))
                .catch((e: any) => ({
                  allowed: false, matchedKey: null,
                  reason: `live gate consult failed (${e?.message ?? e}) — live entry blocked rather than guessed`,
                }))
            : null;

          if (!alreadyOpen && !alreadyQueued && !onCooldown && _liveGate && !_liveGate.allowed) {
            addActivity(state, {
              type: 'info',
              message: `🚦 Live entry BLOCKED (per-strategy gate): ${analysis.token.symbol} [${topStrat.icon}${topStrat.name}] — ${_liveGate.reason}. Paper still learning.`,
            });
          } else if (!alreadyOpen && !alreadyQueued && !onCooldown && !confluenceOk) {
            addActivity(state, {
              type: 'info',
              message: `🚦 Live entry BLOCKED (confluence): ${analysis.token.symbol} — ${confluenceCount}/${SOL_CONFLUENCE_REQUIRED} strategies agree, composite ${compositeEdge.toFixed(0)} < ${SOL_COMPOSITE_FLOOR}. Paper still learning.`,
            });
          } else if (!alreadyOpen && !alreadyQueued && !onCooldown && brainGate.blocked) {
            addActivity(state, {
              type: 'info',
              message: `${brainGate.reason} (live entry skipped — paper still learning)`,
            });
          } else if (!alreadyOpen && !alreadyQueued && !onCooldown) {
            const created = new Date();
            const expires = new Date(created.getTime() + 90000); // extended to 90s
            const brainNote = brainMult !== 1.0 ? ` 🧠 Brain ${brainMult}×` : '';
            const sig: SolPendingSignal = {
              id: `live_${Date.now()}_${analysis.token.symbol}`,
              symbol: analysis.token.symbol,
              mint: tokenMint,
              signal: 'BUY',
              confidence: analysis.confidence,
              price: tokenPrice,
              sizeSOL: liveSizeSOL,
              strategyId: topStrat.id,
              maxHoldMinutes: tightestMaxHold,
              createdAt: created.toISOString(),
              expiresAt: expires.toISOString(),
              // Carried through to the live SolAutoPosition once confirmed
              // (executeServerSideBuy / the Phantom-approval confirm path).
              // Previously computed above for the paper position only, so a
              // live position stopOrdersEnabled believed it had never
              // actually recorded one.
              stopLossPrice,
              takeProfitPrice,
              dex: dexKey,
            };
            // NOT counted here. This is a SIGNAL, not a trade — it may never be
            // confirmed (executeServerSideBuy can fail, or the 90s Phantom-approval
            // window can lapse with the signal logged as "Missed" and dropped).
            // Counting it here, with no rollback on either failure path, let five
            // signals that all expired unconfirmed exhaust maxDailyTrades and lock
            // out every further LIVE entry for the rest of the day despite zero
            // real trades. Moved to the two places a live position is actually
            // recorded: below (server-side auto-buy) and confirmLiveTrade()
            // (the Phantom-approval path).

            // Attempt fully-automated server-side buy (requires stored private key)
            addActivity(state, {
              type: 'live_signal',
              message: `⚡ Live signal: ${analysis.token.symbol} — ${liveSizeSOL.toFixed(3)} SOL @ $${tokenPrice.toFixed(6)} [${topStrat.icon}${topStrat.name}]${brainNote} | ${confluenceCount} strat confluence (edge ${compositeEdge.toFixed(0)}) | Attempting server-side execution...`,
            });
            executeServerSideBuy(userId, sig, state).then(executed => {
              if (!executed) {
                // No server wallet configured — queue for Phantom approval
                state.pendingSignals.push(sig);
                addActivity(state, {
                  type: 'live_signal',
                  message: `⚡ Live signal queued: ${analysis.token.symbol} — ${liveSizeSOL.toFixed(3)} SOL @ $${tokenPrice.toFixed(6)} [${topStrat.icon}${topStrat.name}]${brainNote} | ⚠️ APPROVE IN PHANTOM (90s window)`,
                });
              }
            }).catch(() => {
              // Fallback to pending signal on any error
              state.pendingSignals.push(sig);
              addActivity(state, {
                type: 'live_signal',
                message: `⚡ Live signal queued: ${analysis.token.symbol} — ${sizeSOL.toFixed(3)} SOL @ $${tokenPrice.toFixed(6)} [${topStrat.icon}${topStrat.name}] | ⚠️ APPROVE IN PHANTOM (90s window)`,
              });
            });
          }
        }
      }
    }

    // BUG 1 FIX: Assign lastResults BEFORE running monitors so both
    // monitorPaperPositions and monitorLivePositions price-map against
    // the current scan cycle's prices, not the previous cycle's stale prices.
    // Previously SL/TP could fire a full scan cycle late (minutes of lag).
    state.lastResults = scanResult;

    // Monitor paper and live positions for SL/TP
    await runSolExitMonitors(userId, state);
    await monitorLivePositions(userId, state);

    // Shadow-test lane (Pump Scalp 60): virtual entries + exits that only
    // feed the shadow ledger — no paper/live money, no stats, no counters.
    await evaluateShadowEntries(userId, state, scanResult);
    await evaluateAllEngineSolShadow(userId, scanResult);
    await runSolExitMonitors(userId, state);

    const label = triggerToken ? ` (trigger: ${triggerToken})` : '';
    const intervalSec = getAdaptiveScanInterval(state.config) / 1000;
    const buys = scanResult.filter(t => t.signal === 'STRONG_BUY' || t.signal === 'BUY').length;
    const shieldNote = shieldFilter ? ' 🛡️' : '';
    const activeStrats2 = state.activeStrategies.length > 0 ? state.activeStrategies : [state.activeStrategy];
    const stratNote = activeStrats2.length > 1
      ? ` [${activeStrats2.map(id => { const s = SOL_STRATEGIES.find(x => x.id === id); return s ? s.icon + s.name : id; }).join(' + ')}]`
      : (() => { const strategy = SOL_STRATEGIES.find(s => s.id === state.activeStrategy); return strategy ? ` [${strategy.icon}${strategy.name}]` : ''; })();
    addActivity(state, {
      type: 'info',
      message: `🔍 Knowledge dropped on ${scanResult.length} tokens${label}${shieldNote}${stratNote} — ${buys} buy signal${buys !== 1 ? 's' : ''} born. Next cipher in ${intervalSec}s`,
    });

    if (macro) {
      const btcStr = `BTC ${macro.btcChange >= 0 ? '+' : ''}${macro.btcChange.toFixed(1)}%`;
      const ethStr = `ETH ${macro.ethChange >= 0 ? '+' : ''}${macro.ethChange.toFixed(1)}%`;
      const solStr = `SOL ${macro.solChange >= 0 ? '+' : ''}${macro.solChange.toFixed(1)}%`;
      addActivity(state, {
        type: 'info',
        message: `📊 The science: ${btcStr} • ${ethStr} • ${solStr} — bias: ${macro.bias}`,
      });
    }

    if (state.currentPortfolioValue > 0) {
      for (const analysis of scanResult) {
        if ((analysis.signal === 'STRONG_BUY' || analysis.signal === 'BUY') && analysis.recommendedSolAmount && analysis.recommendedSolAmount > 0) {
          const dexKey = (analysis.token.dexId || '').toLowerCase().split('_')[0];
          const phase = state.weeklyGoal.phase;
          const mult = getPhaseMultiplier(phase, state.weeklyGoal.winStreak);
          addActivity(state, {
            type: 'kelly',
            message: `📐 Mathematics: ${analysis.token.symbol} on ${dexKey} → ${analysis.recommendedSolAmount.toFixed(3)} SOL (${mult}× ${phase.replace('_', ' ')} phase)`,
          });
        }
      }
    }

  } catch (err) {
    addActivity(state, {
      type: 'info',
      message: `⚠️ Interruption in the cipher: ${err instanceof Error ? err.message : 'unknown'}`,
    });
  } finally {
    state.isScanning = false;
  }

  // Bound the per-token maps so days of memecoin churn can't leak FX's memory.
  try { pruneEngineMaps(state); } catch { /* non-fatal */ }

  // Periodic DB save — persist settings + stats after every scan
  saveEngineState(userId, state).catch(() => {});

  loopTick('sol-engine', `user ${userId}`);
  if (state.isRunning) {
    // Single-timer invariant: clear any existing timer before arming a new one so
    // a surge/orphaned invocation can never leave two steady loops running.
    if (state.scanTimer) clearTimeout(state.scanTimer);
    const nextMs = getAdaptiveScanInterval(state.config);
    state.scanTimer = setTimeout(() => runScan(userId, state), nextMs);
  }
}

export async function startSolEngine(userId: number, config: Partial<SolEngineConfig> = {}): Promise<void> {
  // Reject a concurrent start for the same user (see startingSolUsers note above).
  if (startingSolUsers.has(userId)) return;
  startingSolUsers.add(userId);
  try {
  const existing = engineStates.get(userId);
  if (existing?.isRunning) stopSolEngine(userId);

  const fullConfig: SolEngineConfig = { ...DEFAULT_CONFIG, ...config };
  const state = createInitialState(fullConfig);

  // Restore from in-memory first (if restarting without page refresh)
  if (existing) {
    state.weeklyGoal = existing.weeklyGoal;
    state.activeStrategy = existing.activeStrategy;
    state.activeStrategies = existing.activeStrategies;
    state.signalWeights = existing.signalWeights;
    state.kellyStats = existing.kellyStats;
    state.sessionHighWatermark = existing.sessionHighWatermark;
    state.currentPortfolioValue = existing.currentPortfolioValue;
    state.shieldActive = existing.shieldActive;
    state.autoTradeEnabled = existing.autoTradeEnabled;
    state.liveTradeEnabled = existing.liveTradeEnabled;
    state.paperPositions = existing.paperPositions;
    state.closedPaperPositions = existing.closedPaperPositions;
    state.livePositions = existing.livePositions;
    state.closedLivePositions = existing.closedLivePositions;
    state.shadowPositions = existing.shadowPositions;
    state.closedShadowPositions = existing.closedShadowPositions;
    state.autoTrailActivationPct = existing.autoTrailActivationPct;
    state.autoTrailDistancePct = existing.autoTrailDistancePct;
    state.pendingExits = existing.pendingExits || [];
    state.autoTradeStats = existing.autoTradeStats;
    state.autoTradeTP = existing.autoTradeTP;
    state.autoTradeSL = existing.autoTradeSL;
    state.serverWalletBalance = existing.serverWalletBalance;
    state.lastWalletRefreshAt = existing.lastWalletRefreshAt;
    state.dailyTradeCount = existing.dailyTradeCount;
    state.dailyTradeDate = existing.dailyTradeDate;
  } else {
    // Cold start — load from database (also auto-fetches wallet balance)
    await loadEngineStateFromDb(userId, state);
  }

  // ── Restore persisted PAPER bankroll ─────────────────────────────────────
  // paperBaseCapital / currentPortfolioValue are in-memory only and default to
  // 0 on a cold start, which sizes every paper trade to 0 (no trades). Reload
  // the user's real paper allocation from sol_engine_settings so both the UI
  // Start and the boot-resume seed it automatically. This only seeds the paper
  // bankroll — the live wallet-balance block below still wins for live users.
  try {
    const _res: any = await db.execute(
      sql`SELECT paper_base_capital, server_wallet_key FROM sol_engine_settings WHERE user_id = ${userId}`,
    );
    const rows: any[] = Array.isArray(_res) ? _res : (_res?.rows ?? []);
    let paperBase = Number(rows?.[0]?.paper_base_capital ?? 0);
    // A USD figure stored as SOL (2026-10-30: 99,465 from a $99,465 prop
    // account via "Sync from account") sized each paper trade at ~1,293 SOL.
    if (paperBase > SOL_PAPER_MAX_SOL) {
      console.warn(`[SolEngine] paper_base_capital ${paperBase} > ${SOL_PAPER_MAX_SOL} SOL looks like a USD figure — using 5 SOL`);
      paperBase = 5;
    }
    const hasServerWallet = !!rows?.[0]?.server_wallet_key;
    if (paperBase > 0) {
      state.paperBaseCapital = paperBase;
      if (state.paperPortfolioValue <= 0) state.paperPortfolioValue = paperBase;
      // Only seed the sizing portfolio value for paper users — never override a
      // live wallet balance (loaded above / below when serverWalletKey exists).
      if (!hasServerWallet && state.currentPortfolioValue <= 0) state.currentPortfolioValue = paperBase;
    }
  } catch (err) {
    console.warn('[SolEngine] paper_base_capital restore failed (non-fatal):', err);
  }

  // ── Final safety check: if portfolio value still 0, try wallet balance now ─
  // Covers the case where the engine was previously running but portfolio
  // value was never set and the wallet balance fetch above didn't fire.
  if (state.currentPortfolioValue <= 0) {
    try {
      const [settings] = await db.select({ serverWalletKey: solEngineSettings.serverWalletKey, liveTradeEnabled: solEngineSettings.liveTradeEnabled })
        .from(solEngineSettings).where(eq(solEngineSettings.userId, userId));
      if (settings?.serverWalletKey) {
        const privateKeyBase58 = decryptWalletKey(settings.serverWalletKey);
        const { Keypair, Connection } = await import('@solana/web3.js');
        const bs58 = (await import('bs58')).default;
        const keypair = Keypair.fromSecretKey(bs58.decode(privateKeyBase58));
        const rpcUrl = process.env.SOLANA_RPC_URL || 'https://mainnet.helius-rpc.com/?api-key=15319bf4-5b40-4958-ac8d-6313aa55eb92';
        const connection = new Connection(rpcUrl, { commitment: 'confirmed' });
        const lamports = await connection.getBalance(keypair.publicKey);
        const solBalance = lamports / 1e9;
        if (solBalance > 0) {
          state.currentPortfolioValue = solBalance;
          // Respect the persisted live flag — do NOT silently flip live trading
          // on just because the wallet holds SOL/dust. Boot-resume must honor
          // the user's live_trade_enabled=false hold; live is only enabled via
          // an explicit toggle (setAutoTrade) or wallet-connect (saveServerWallet).
          state.liveTradeEnabled = settings?.liveTradeEnabled === true;
          console.log(`[SolEngine] Portfolio auto-set from wallet on start: ${solBalance.toFixed(4)} SOL (live=${state.liveTradeEnabled})`);
        }
      }
    } catch { /* non-fatal */ }
  }

  state.isRunning = true;
  engineStates.set(userId, state);

  const intervalSec = getAdaptiveScanInterval(fullConfig) / 1000;
  const windowLabel = intervalSec === 30 ? 'peak hours (13–20 UTC)'
    : intervalSec === 60 ? 'standard hours'
    : 'overnight / weekend';
  const activeIds = state.activeStrategies.length > 0 ? state.activeStrategies : [state.activeStrategy];
  const stratLabel = activeIds.map(id => { const s = SOL_STRATEGIES.find(x => x.id === id); return s ? `${s.icon}${s.name}` : id; }).join(' + ');
  addActivity(state, {
    type: 'info',
    message: `⚡ Peace — Sol cipher activated. ${stratLabel} in rotation, dropping knowledge every ${intervalSec}s (${windowLabel})`,
  });

  startSolExitTimer(userId, state);
  runScan(userId, state);
  } finally {
    startingSolUsers.delete(userId);
  }
}

export function stopSolEngine(userId: number): void {
  const state = engineStates.get(userId);
  if (!state) return;
  state.isRunning = false;
  if (state.scanTimer) { clearTimeout(state.scanTimer); state.scanTimer = null; }
  if (state.exitTimer) { clearInterval(state.exitTimer); state.exitTimer = null; }
  addActivity(state, { type: 'info', message: '🛑 Engine at rest — knowledge preserved, cipher closed' });
}

export function getSolEngineStatus(userId: number) {
  const state = engineStates.get(userId);
  if (!state) {
    return {
      liquidityWatchdog: getSolLiquidityWatchdogStatus(userId),
      running: false,
      activityFeed: [],
      signalWeights: Object.fromEntries(DEX_NAMES.map(d => [d, 1.0])),
      shieldActive: false,
      lastResults: [],
      kellyStats: {},
      lastMacro: null,
      weeklyGoal: { ...DEFAULT_WEEKLY_GOAL },
      activeStrategy: 'momentum_surfer',
      activeStrategies: ['momentum_surfer'],
    };
  }
  return {
    liquidityWatchdog: getSolLiquidityWatchdogStatus(userId),
    running: state.isRunning,
    config: state.config,
    activityFeed: state.activityFeed.slice(0, 20),
    signalWeights: state.signalWeights,
    kellyStats: state.kellyStats,
    shieldActive: state.shieldActive,
    sessionHighWatermark: state.sessionHighWatermark,
    currentPortfolioValue: state.currentPortfolioValue,
    lastScanAt: state.lastScanAt,
    lastResults: state.lastResults,
    lastMacro: state.lastMacro,
    weeklyGoal: state.weeklyGoal,
    activeStrategy: state.activeStrategy,
    activeStrategies: state.activeStrategies,
    lastAgentConsensus: state.lastAgentConsensus,
    paperTradeSize: state.paperTradeSize,
    compoundMode: state.compoundMode,
    compoundRate: state.compoundRate,
    paperBaseCapital: state.paperBaseCapital,
    paperPortfolioValue: state.paperPortfolioValue,
    paperPortfolioHistory: state.paperPortfolioHistory,
    autoTradeEnabled: state.autoTradeEnabled,
    liveTradeEnabled: state.liveTradeEnabled,
    autoTradeMode: state.liveTradeEnabled ? 'live' : state.autoTradeEnabled ? 'paper' : 'off',
    pendingSignalsCount: state.pendingSignals.filter(s => new Date(s.expiresAt).getTime() > Date.now()).length,
    pendingSignalSymbols: state.pendingSignals
      .filter(s => new Date(s.expiresAt).getTime() > Date.now())
      .map(s => s.symbol),
    serverWalletBalance: state.serverWalletBalance,
    dailyTradeCount: state.dailyTradeCount,
    dailyTradeDate: state.dailyTradeDate,
  };
}

export function getSolStrategies(): SolStrategy[] {
  return SOL_STRATEGIES;
}

export function setSolStrategies(userId: number, strategyIds: string[]): { success: boolean; strategies?: SolStrategy[] } {
  const valid = strategyIds.filter(id => SOL_STRATEGIES.some(s => s.id === id));
  if (valid.length === 0) return { success: false };

  let state = engineStates.get(userId);
  if (!state) {
    state = createInitialState({ ...DEFAULT_CONFIG });
    engineStates.set(userId, state);
  }
  state.activeStrategies = valid;
  state.activeStrategy = valid[0];

  const strats = valid.map(id => SOL_STRATEGIES.find(s => s.id === id)!).filter(Boolean);
  const label = strats.map(s => `${s.icon}${s.name}`).join(' + ');
  const modeNote = valid.length > 1 ? ` — Multi-Strategy Mode 🎯 active` : '';
  addActivity(state, {
    type: 'strategy',
    message: `🔄 Cipher updated — ${label}${modeNote}. Word is bond.`,
  });
  return { success: true, strategies: strats };
}

export function setSolStrategy(userId: number, strategyId: string): { success: boolean; strategy?: SolStrategy } {
  const strategy = SOL_STRATEGIES.find(s => s.id === strategyId);
  if (!strategy) return { success: false };

  let state = engineStates.get(userId);
  if (!state) {
    state = createInitialState({ ...DEFAULT_CONFIG });
    engineStates.set(userId, state);
  }
  state.activeStrategy = strategyId;
  state.activeStrategies = [strategyId];
  addActivity(state, {
    type: 'strategy',
    message: `${strategy.icon} Word is bond — ${strategy.name} now in rotation. Min ${strategy.minConfidence}% confidence, ${strategy.baseFraction * 100}% base size, ${strategy.holdTarget} hold`,
  });
  return { success: true, strategy };
}

export function setSolWeeklyGoal(userId: number, params: { targetSol?: number; targetPct?: number }): { success: boolean } {
  let state = engineStates.get(userId);
  if (!state) {
    state = createInitialState({ ...DEFAULT_CONFIG });
    engineStates.set(userId, state);
  }

  const portfolio = state.currentPortfolioValue;
  let targetSol = params.targetSol || 0;
  let targetPct = params.targetPct || 0;

  if (targetPct > 0 && portfolio > 0 && targetSol <= 0) {
    targetSol = portfolio * (targetPct / 100);
  } else if (targetSol > 0 && portfolio > 0 && targetPct <= 0) {
    targetPct = (targetSol / portfolio) * 100;
  }

  if (targetSol <= 0) return { success: false };

  state.weeklyGoal = {
    targetSol,
    targetPct,
    startPortfolio: portfolio,
    currentProfitSol: 0,
    phase: 'warming_up',
    weekStart: Date.now(),
    winStreak: 0,
    tradeHistory: [],
  };

  addActivity(state, {
    type: 'goal',
    message: `🎯 Target manifested — +${targetSol.toFixed(3)} SOL (${targetPct.toFixed(1)}%) this week. Warming up the cipher (0.8× size)`,
  });

  return { success: true };
}

export function resetSolWeeklyGoal(userId: number): { success: boolean } {
  const state = engineStates.get(userId);
  if (!state) return { success: false };
  state.weeklyGoal = { ...DEFAULT_WEEKLY_GOAL };
  addActivity(state, { type: 'goal', message: '🔄 Cipher cleared — knowledge reset, back to zero point' });
  return { success: true };
}

export function recordSolSignalResult(
  userId: number,
  params: { dex: string; outcome: 'WIN' | 'LOSS'; gainPct: number; symbol?: string; sol?: number }
): { success: boolean } {
  const state = engineStates.get(userId);
  if (!state) return { success: false };

  const dex = (params.dex || 'unknown').toLowerCase().replace(/[^a-z]/g, '') || 'unknown';
  if (!state.signalWeights[dex]) state.signalWeights[dex] = 1.0;
  if (!state.kellyStats[dex]) state.kellyStats[dex] = { wins: 0, losses: 0, totalGainPct: 0 };

  if (params.outcome === 'WIN') {
    state.signalWeights[dex] = Math.min(2.0, state.signalWeights[dex] + 0.05);
    state.kellyStats[dex].wins++;
    state.kellyStats[dex].totalGainPct += Math.abs(params.gainPct);
    state.weeklyGoal.winStreak = (state.weeklyGoal.winStreak || 0) + 1;
    addActivity(state, {
      type: 'signal',
      message: `✅ Born — ${params.symbol || dex} +${params.gainPct.toFixed(1)}% sealed in profit. ${dex} weight ${state.signalWeights[dex].toFixed(2)} | Streak: ${state.weeklyGoal.winStreak}`,
    });
  } else {
    state.signalWeights[dex] = Math.max(0.2, state.signalWeights[dex] - 0.08);
    state.kellyStats[dex].losses++;
    state.weeklyGoal.winStreak = 0;
    addActivity(state, {
      type: 'signal',
      message: `❌ Lesson built — ${params.symbol || dex}. The cipher teaches. ${dex} weight ${state.signalWeights[dex].toFixed(2)} | Streak reset`,
    });
  }

  if (state.weeklyGoal.phase !== 'idle') {
    const solAmount = params.sol || 0;
    // Use the actual gain/loss percentage — not a hardcoded -5% for losses
    const actualGainPct = params.gainPct;
    const gainSol = solAmount * (actualGainPct / 100);

    state.weeklyGoal.currentProfitSol += gainSol;
    state.weeklyGoal.tradeHistory.unshift({
      timestamp: new Date().toISOString(),
      symbol: params.symbol || dex,
      sol: solAmount,
      gainPct: actualGainPct,
      outcome: params.outcome,
      strategy: state.activeStrategy,
    });
    if (state.weeklyGoal.tradeHistory.length > 100) {
      state.weeklyGoal.tradeHistory = state.weeklyGoal.tradeHistory.slice(0, 100);
    }

    const prevPhase = state.weeklyGoal.phase;
    const newPhase = computeGoalPhase(state.weeklyGoal);
    if (newPhase !== prevPhase) {
      state.weeklyGoal.phase = newPhase;
      const mult = getPhaseMultiplier(newPhase, state.weeklyGoal.winStreak);
      const phaseNames: Record<string, string> = {
        warming_up: '🔵 WARMING UP', building: '🔵 BUILDING', accelerating: '🟡 ACCELERATING',
        cruising: '🟢 CRUISING', pushing: '🟠 PUSHING', target_reached: '🏆 TARGET REACHED',
      };
      addActivity(state, {
        type: 'goal',
        message: `${phaseNames[newPhase] || newPhase} — the God builds on. Sizing ${mult}× | Progress: ${((state.weeklyGoal.currentProfitSol / state.weeklyGoal.targetSol) * 100).toFixed(1)}%`,
      });
    }
  }

  return { success: true };
}

export function setAutoTrade(userId: number, opts: { paperEnabled?: boolean; liveEnabled?: boolean; tpPct?: number; slPct?: number; trailActivationPct?: number; trailDistancePct?: number; paperTradeSize?: number }): void {
  let state = engineStates.get(userId);
  if (!state) {
    state = createInitialState({ ...DEFAULT_CONFIG });
    engineStates.set(userId, state);
  }
  if (opts.paperEnabled !== undefined) {
    state.autoTradeEnabled = opts.paperEnabled;
    addActivity(state, {
      type: 'info',
      message: opts.paperEnabled
        ? '📄 Paper Auto-Trade ENABLED — the cipher will open virtual positions on every buy signal'
        : '📄 Paper Auto-Trade DISABLED',
    });
  }
  if (opts.liveEnabled !== undefined) {
    state.liveTradeEnabled = opts.liveEnabled;
    if (!opts.liveEnabled) state.pendingSignals = [];
    addActivity(state, {
      type: 'info',
      message: opts.liveEnabled
        ? '⚡ Live Auto-Trade ENABLED — buy signals will be queued for wallet execution'
        : '⚡ Live Auto-Trade DISABLED — pending signals cleared',
    });
  }
  if (opts.tpPct !== undefined && opts.tpPct > 0 && opts.tpPct <= 200) {
    state.autoTradeTP = opts.tpPct;
    addActivity(state, {
      type: 'info',
      message: `🎯 Take-profit updated — positions will close at +${opts.tpPct}%`,
    });
  }
  if (opts.slPct !== undefined && opts.slPct > 0 && opts.slPct <= 50) {
    state.autoTradeSL = opts.slPct;
    addActivity(state, {
      type: 'info',
      message: `🛡️ Stop-loss updated — positions protected at -${opts.slPct}%`,
    });
  }
  if (opts.trailActivationPct !== undefined && opts.trailActivationPct > 0 && opts.trailActivationPct <= 100) {
    state.autoTrailActivationPct = opts.trailActivationPct;
    addActivity(state, {
      type: 'info',
      message: `🔒 Trail activation updated — trailing stop kicks in at +${opts.trailActivationPct}%`,
    });
  }
  if (opts.trailDistancePct !== undefined && opts.trailDistancePct > 0 && opts.trailDistancePct <= 50) {
    state.autoTrailDistancePct = opts.trailDistancePct;
    addActivity(state, {
      type: 'info',
      message: `📏 Trail distance updated — will exit if price drops ${opts.trailDistancePct}% from peak`,
    });
  }
  if (opts.paperTradeSize !== undefined) {
    const sz = Math.max(0, opts.paperTradeSize);
    state.paperTradeSize = sz;
    addActivity(state, {
      type: 'info',
      message: sz > 0
        ? `📐 Paper trade size fixed at ${sz} SOL per position — overrides portfolio-fraction sizing`
        : `📐 Paper trade size set to auto (portfolio-fraction mode restored)`,
    });
  }
  saveEngineState(userId, state).catch(() => {});
}

export function setCompoundSettings(
  userId: number,
  opts: { compoundMode?: boolean; compoundRate?: number; paperBaseCapital?: number }
): void {
  let state = engineStates.get(userId);
  if (!state) {
    state = createInitialState({ ...DEFAULT_CONFIG });
    engineStates.set(userId, state);
  }

  if (opts.compoundMode !== undefined) {
    state.compoundMode = opts.compoundMode;
    addActivity(state, {
      type: 'info',
      message: opts.compoundMode
        ? `💹 Compound Mode ACTIVATED — profits will grow your paper pool (${state.compoundRate}% reinvestment rate)`
        : '💹 Compound Mode OFF — fixed position sizing restored',
    });
  }

  if (opts.compoundRate !== undefined) {
    const rate = Math.max(1, Math.min(100, opts.compoundRate));
    state.compoundRate = rate;
    addActivity(state, {
      type: 'info',
      message: `💹 Compound rate set to ${rate}% — ${rate === 100 ? 'all profits' : `${rate}% of profits`} reinvested into paper pool`,
    });
  }

  if (opts.paperBaseCapital !== undefined && opts.paperBaseCapital > 0) {
    state.paperBaseCapital = opts.paperBaseCapital;
    state.paperPortfolioValue = opts.paperBaseCapital;
    state.paperPortfolioHistory = [{ t: Date.now(), v: opts.paperBaseCapital }];
    addActivity(state, {
      type: 'info',
      message: `💼 Paper capital reset to ${opts.paperBaseCapital.toFixed(3)} SOL — compound growth clock starts now`,
    });
    // Persist the paper bankroll so it survives deploys / cold starts (non-fatal).
    const persistValue = opts.paperBaseCapital;
    db.execute(sql`UPDATE sol_engine_settings SET paper_base_capital = ${persistValue} WHERE user_id = ${userId}`)
      .catch(err => console.warn('[SolEngine] persist paper_base_capital (setCompoundSettings) failed:', err));
  }
}

export function getPendingSignals(userId: number): SolPendingSignal[] {
  const state = engineStates.get(userId);
  if (!state) return [];
  const now = Date.now();
  const valid = state.pendingSignals.filter(s => new Date(s.expiresAt).getTime() > now);
  // Log missed opportunities — previously these vanished silently when the
  // 90s Phantom-approval window lapsed, leaving no trace of why a signal fired.
  const expired = state.pendingSignals.filter(s => new Date(s.expiresAt).getTime() <= now);
  for (const s of expired) {
    addActivity(state, {
      type: 'signal_expired',
      message: `⏱️ Missed: ${s.symbol} buy signal expired unconfirmed (90s window passed) — no server wallet set up for full auto.`,
    });
  }
  state.pendingSignals = []; // clear after pickup
  return valid;
}

export function cancelSignal(userId: number, mint: string): void {
  const state = engineStates.get(userId);
  if (!state) return;
  // Remove any queued pending signal for this mint
  state.pendingSignals = state.pendingSignals.filter(s => s.mint !== mint);
  // Put it on a 5-minute cooldown so the engine doesn't re-queue it immediately
  state.signalCooldowns.set(mint, Date.now());
}

export function confirmLiveTrade(
  userId: number,
  signalId: string,
  txHash: string,
  tradeData?: { tokenAmount: number; decimals: number; entryPrice: number; mint: string }
): boolean {
  const state = engineStates.get(userId);
  if (!state) return false;

  const parts = signalId.split('_');
  const symbol = parts.slice(2).join('_');
  if (!symbol) return false;

  // BUG 12 FIX: size was hardcoded to 0, so when confirmLiveExit later
  // calculated P&L as `pos.size * gainPct / 100` the weekly goal always
  // received 0 SOL regardless of actual trade size — goal progress never moved.
  // Now we look up the original pending signal to recover the sizeSOL value.
  const signal = state.pendingSignals.find(s => s.id === signalId);
  const sizeSOL = signal?.sizeSOL || 0;
  // Remove signal from pending list — it's been confirmed as a live position
  if (signal) {
    state.pendingSignals = state.pendingSignals.filter(s => s.id !== signalId);
  }

  const pos: SolAutoPosition = {
    id: `live_pos_${Date.now()}_${symbol}`,
    symbol,
    mint: tradeData?.mint || signal?.mint || '',
    entryPrice: tradeData?.entryPrice || 0,
    currentPrice: tradeData?.entryPrice || 0,
    targetPct: state.autoTradeTP,
    slPct: state.autoTradeSL,
    size: sizeSOL,
    tokenAmount: tradeData?.tokenAmount || 0,
    decimals: tradeData?.decimals || 9,
    strategyId: signal?.strategyId || state.activeStrategy,
    maxHoldMinutes: signal?.maxHoldMinutes,
    mode: 'live',
    txHash,
    openedAt: new Date().toISOString(),
    status: 'open',
    stopLossPrice: signal?.stopLossPrice,
    takeProfitPrice: signal?.takeProfitPrice,
    dex: signal?.dex,
  };
  state.livePositions.push(pos);
  state.dailyTradeCount++; // counted here, not at signal creation — see executeServerSideBuy's note
  addActivity(state, {
    type: 'live_buy',
    message: `⚡ Live EXECUTED: ${symbol} — ${tradeData?.tokenAmount ? (tradeData.tokenAmount / Math.pow(10, tradeData.decimals || 9)).toFixed(4) + ' tokens @ $' + (tradeData.entryPrice || 0).toFixed(6) : ''} tx: ${txHash.slice(0, 16)}...`,
  });
  upsertPosition(userId, pos).catch(() => {});
  return true;
}

export function getPendingExits(userId: number): SolPendingExit[] {
  const state = engineStates.get(userId);
  if (!state) return [];
  const now = Date.now();
  const valid = state.pendingExits.filter(e => new Date(e.expiresAt).getTime() > now);
  // Log missed exit approvals — an expired exit leaves the position open with no
  // record of why the SL/TP that triggered it never actually closed the trade.
  const expired = state.pendingExits.filter(e => new Date(e.expiresAt).getTime() <= now);
  for (const e of expired) {
    addActivity(state, {
      type: 'exit_expired',
      message: `⏱️ Missed exit: ${e.symbol} close signal expired unconfirmed (90s window passed) — position remains OPEN, still being monitored.`,
    });
  }
  // BUG 13 FIX: Previously the entire array was wiped on read (`state.pendingExits = []`).
  // Any exit queued between the frontend poll and Phantom confirmation was silently
  // dropped — position stayed open forever, no SL/TP ever fired again.
  // Now we only remove the expired ones; returned (valid) exits stay in the array
  // until confirmLiveExit() or a subsequent expiry sweep removes them.
  state.pendingExits = state.pendingExits.filter(e => new Date(e.expiresAt).getTime() > now);
  return valid;
}

export function confirmLiveExit(userId: number, positionId: string, txHash: string): boolean {
  const state = engineStates.get(userId);
  if (!state) return false;

  const pos = state.livePositions.find(p => p.id === positionId && p.status === 'open');
  if (!pos) return false;

  const gainPct = pos.entryPrice > 0
    ? ((pos.currentPrice - pos.entryPrice) / pos.entryPrice) * 100
    : 0;

  pos.status = 'closed';
  pos.closedAt = new Date().toISOString();
  pos.closePnlPct = gainPct;

  state.closedLivePositions.unshift(pos);
  if (state.closedLivePositions.length > 50) state.closedLivePositions = state.closedLivePositions.slice(0, 50);

  // Update stats
  const isWin = gainPct >= 0;
  state.autoTradeStats.totalTrades++;
  state.autoTradeStats.totalPnlPct += gainPct;
  if (isWin) {
    state.autoTradeStats.wins++;
    if (gainPct > state.autoTradeStats.bestTradePct) state.autoTradeStats.bestTradePct = gainPct;
  } else {
    state.autoTradeStats.losses++;
    if (gainPct < state.autoTradeStats.worstTradePct) state.autoTradeStats.worstTradePct = gainPct;
  }

  // Remove from open
  state.livePositions = state.livePositions.filter(p => p.id !== positionId);

  addActivity(state, {
    type: 'live_sell',
    message: `✅ Live SOLD: ${pos.symbol} — P&L: ${gainPct >= 0 ? '+' : ''}${gainPct.toFixed(2)}% [TX: ${txHash.slice(0, 12)}...]`,
  });

  // Feed the self-learning brain with this manual live close.
  recordSolBrainOutcome({
    userId, symbol: pos.symbol, strategy: pos.strategyId || 'unknown', direction: 'long',
    returnPct: gainPct, holdingMinutes: Math.max(0, Math.round((Date.now() - new Date(pos.openedAt).getTime()) / 60000)),
    exitReason: 'manual', profitLoss: pos.size * (gainPct / 100),
  }).catch(() => {});

  upsertPosition(userId, pos).catch(() => {});
  saveEngineState(userId, state).catch(() => {});
  return true;
}

export function getAutoTradePositions(userId: number) {
  const state = engineStates.get(userId);
  if (!state) {
    return {
      autoTradeEnabled: false,
      liveTradeEnabled: false,
      paperPositions: [],
      closedPaperPositions: [],
      livePositions: [],
      closedLivePositions: [],
      autoTradeStats: { totalTrades: 0, wins: 0, losses: 0, totalPnlPct: 0, bestTradePct: 0, worstTradePct: 0 },
    };
  }
  return {
    autoTradeEnabled: state.autoTradeEnabled,
    liveTradeEnabled: state.liveTradeEnabled,
    autoTradeTP: state.autoTradeTP,
    autoTradeSL: state.autoTradeSL,
    autoTrailActivationPct: state.autoTrailActivationPct,
    autoTrailDistancePct: state.autoTrailDistancePct,
    paperPositions: state.paperPositions,
    closedPaperPositions: state.closedPaperPositions.slice(0, 20),
    livePositions: state.livePositions,
    closedLivePositions: state.closedLivePositions.slice(0, 20),
    autoTradeStats: state.autoTradeStats,
  };
}

/** Max plausible SOL bankroll; anything above is treated as a mistaken USD figure. */
export const SOL_PAPER_MAX_SOL = Number(process.env.SOL_PAPER_MAX_SOL ?? 1000);

export function updateSolPortfolioValue(userId: number, solValue: number): { shieldActive: boolean } {
  const state = engineStates.get(userId);
  if (!state) return { shieldActive: false };
  if (!(solValue > 0) || solValue > SOL_PAPER_MAX_SOL) return { shieldActive: !!state.shieldActive };

  state.currentPortfolioValue = solValue;
  if (solValue > state.sessionHighWatermark) state.sessionHighWatermark = solValue;

  // Persist the paper bankroll so it survives deploys / cold starts (non-fatal).
  db.execute(sql`UPDATE sol_engine_settings SET paper_base_capital = ${solValue} WHERE user_id = ${userId}`)
    .catch(err => console.warn('[SolEngine] persist paper_base_capital (updateSolPortfolioValue) failed:', err));

  if (!state.config.shieldEnabled) return { shieldActive: false };

  const threshold = state.config.shieldThreshold / 100;
  const triggerLevel = state.sessionHighWatermark * (1 - threshold);
  const disengageLevel = state.sessionHighWatermark * 0.97;

  if (!state.shieldActive && state.sessionHighWatermark > 0 && solValue < triggerLevel) {
    state.shieldActive = true;
    const dropPct = ((1 - solValue / state.sessionHighWatermark) * 100).toFixed(1);
    addActivity(state, {
      type: 'shield',
      message: `🛡️ Shield of protection manifested — portfolio dropped ${dropPct}% from peak (${state.sessionHighWatermark.toFixed(3)} SOL). Righteously restricting to 85%+ confidence only`,
    });
  } else if (state.shieldActive && solValue >= disengageLevel) {
    state.shieldActive = false;
    addActivity(state, { type: 'shield', message: '✅ Shield lifted — peace restored. Full cipher resumed' });
  }

  return { shieldActive: state.shieldActive };
}

export function setShieldActive(userId: number, active: boolean): { success: boolean; shieldActive: boolean } {
  const state = engineStates.get(userId);
  if (!state) return { success: false, shieldActive: false };
  state.shieldActive = active;
  addActivity(state, {
    type: 'shield',
    message: active
      ? '🛡️ Shield manually activated — restricting to high-confidence signals only'
      : '✅ Shield manually deactivated — full cipher resumed',
  });
  return { success: true, shieldActive: state.shieldActive };
}

// ── Server wallet management ──────────────────────────────────────────────────
export async function saveServerWallet(userId: number, privateKeyBase58: string): Promise<{ success: boolean; walletAddress?: string; error?: string }> {
  try {
    // Validate the key first
    const { Keypair } = await import('@solana/web3.js');
    const bs58 = (await import('bs58')).default;
    const secretKey = bs58.decode(privateKeyBase58);
    const keypair = Keypair.fromSecretKey(secretKey);
    const walletAddress = keypair.publicKey.toBase58();

    const encrypted = encryptWalletKey(privateKeyBase58);
    await db.insert(solEngineSettings).values({
      userId,
      serverWalletKey: encrypted,
      activeStrategy: 'momentum_surfer',
      activeStrategies: [] as any,
      autoTradeEnabled: false,
      liveTradeEnabled: true,   // auto-enable live trade when wallet is connected
      autoTradeTP: 8,
      autoTradeSL: 4,
      weeklyGoal: {} as any,
      autoTradeStats: {} as any,
      updatedAt: new Date(),
    }).onConflictDoUpdate({
      target: solEngineSettings.userId,
      set: { serverWalletKey: encrypted, liveTradeEnabled: true, updatedAt: new Date() },
    });

    // ── Fetch live SOL balance and update in-memory engine state ─────────────
    // This ensures currentPortfolioValue is set immediately so trades can size
    // correctly without requiring a manual "Update Portfolio" step.
    try {
      const { Connection } = await import('@solana/web3.js');
      const rpcUrl = process.env.SOLANA_RPC_URL || 'https://mainnet.helius-rpc.com/?api-key=15319bf4-5b40-4958-ac8d-6313aa55eb92';
      const connection = new Connection(rpcUrl, { commitment: 'confirmed' });
      const lamports = await connection.getBalance(keypair.publicKey);
      const solBalance = lamports / 1e9;
      if (solBalance > 0) {
        // Update existing engine state if running
        const existing = engineStates.get(userId);
        if (existing) {
          existing.currentPortfolioValue = solBalance;
          existing.liveTradeEnabled = true;
          addActivity(existing, {
            type: 'info',
            message: `🔑 Server wallet connected: ${walletAddress.slice(0,8)}... | Balance: ${solBalance.toFixed(4)} SOL | Live trading ENABLED — ready to execute`,
          });
        }
      }
    } catch { /* non-fatal — balance fetch fails gracefully */ }

    return { success: true, walletAddress };
  } catch (err: any) {
    return { success: false, error: err.message || 'Invalid private key' };
  }
}

export async function clearServerWallet(userId: number): Promise<void> {
  await db.update(solEngineSettings)
    .set({ serverWalletKey: null, updatedAt: new Date() })
    .where(eq(solEngineSettings.userId, userId));
}

export async function getServerWalletStatus(userId: number): Promise<{
  hasServerWallet: boolean;
  walletAddress?: string;
  balanceSol?: number;
  balanceLamports?: number;
}> {
  try {
    const [settings] = await db.select({ serverWalletKey: solEngineSettings.serverWalletKey })
      .from(solEngineSettings).where(eq(solEngineSettings.userId, userId));
    if (!settings?.serverWalletKey) return { hasServerWallet: false };

    const privateKeyBase58 = decryptWalletKey(settings.serverWalletKey);
    const { Keypair, Connection } = await import('@solana/web3.js');
    const bs58 = (await import('bs58')).default;
    const secretKey = bs58.decode(privateKeyBase58);
    const keypair = Keypair.fromSecretKey(secretKey);
    const walletAddress = keypair.publicKey.toBase58();

    // Fetch live on-chain SOL balance
    let balanceLamports = 0;
    let balanceSol = 0;
    try {
      const rpcUrl = process.env.SOLANA_RPC_URL || 'https://mainnet.helius-rpc.com/?api-key=15319bf4-5b40-4958-ac8d-6313aa55eb92';
      const connection = new Connection(rpcUrl, { commitment: 'confirmed' });
      balanceLamports = await connection.getBalance(keypair.publicKey);
      balanceSol = Math.round((balanceLamports / 1e9) * 10000) / 10000;
    } catch {
      // RPC fetch failed — return wallet info without balance
    }

    return { hasServerWallet: true, walletAddress, balanceLamports, balanceSol };
  } catch {
    return { hasServerWallet: false };
  }
}
