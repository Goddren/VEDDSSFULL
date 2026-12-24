// ─── Polymarket US Auto-Trading Engine ───────────────────────────────────────
// Mirrors the Kalshi engine and REUSES the exact same strategy functions
// (momentum / volume_profile / markov / order_flow / ensemble / auto + value
// picks + confluence + EV + TP/SL). Trades the CFTC-regulated api.polymarket.us
// exchange (no VPN) on its crypto markets, discovered live from the public gateway.
//
// The strategies are BTC-direction predictors shared with Kalshi — single source
// of truth. This engine maps that signal onto whatever crypto market Polymarket US
// currently lists; if none exist yet it runs live and reports "waiting for market".

import { getKalshiSignal, getKalshiConsensus, type KalshiStrategy, type TradeSignal } from './kalshi-strategies';
import { loopTick } from '../crash-heartbeat';
import { recordProcessError } from '../process-guards';
import { scanAllKalshiStrategies } from './kalshi-engine';
import {
  hasPmUsCredentials, findPmUsCryptoMarket, getPmUsBbo, placePmUsOrder, testPmUsConnection, toPmUsNum,
} from './polymarket-us';
import { checkPolymarketEntry, recordPolymarketOutcome, polymarketLiveAllowed } from './polymarket-brain';
import { polymarketLoopsEnabled, polymarketLoopsState } from './polymarket-loops';

export interface PmUsEngineConfig {
  contractsPerTrade: number;
  maxOpenTrades: number;
  cooldownMinutes: number;
  minConfidence: number;
  requireAlignedHourly: boolean;
  requireConfluence: boolean;
  strategy: KalshiStrategy | 'auto';
  autoTradeValuePicks: boolean;
  minValueScore: number;
  takeProfitCents: number;
  stopLossCents: number;
  asset: 'bitcoin' | 'ethereum';
  // Compounding — stake a % of the growing bankroll instead of a fixed count
  compounding: boolean;
  riskPctPerTrade: number;
  startingBankroll: number;
}

export interface PmUsTrade {
  id: string;
  marketSlug: string;
  title: string;
  side: 'yes' | 'no';
  count: number;
  entryPriceCents: number;
  currentPriceCents: number;
  stake: number;
  unrealizedPnl: number;
  signal: { direction: 'BUY' | 'SELL'; confidence: number; strategy: string };
  openedAt: string;
  closedAt?: string;
  realizedPnl?: number;
  exitReason?: 'take_profit' | 'stop_loss' | 'manual';
  status: 'open' | 'closed';
  paper: boolean;
}

export interface PmUsEngineState {
  isRunning: boolean;
  isPaperMode: boolean;
  /** Set when isPaperMode is true because a real credential check FAILED
   * (not merely "no credentials saved") — distinguishes "never connected"
   * from "connected but broken" for the UI. */
  credentialError: string | null;
  lastScanAt: string | null;
  lastScanResult: string | null;
  lastTradeAt: string | null;
  openTrades: PmUsTrade[];
  closedTrades: PmUsTrade[];
  totalRealizedPnl: number;
  totalUnrealizedPnl: number;
  config: PmUsEngineConfig;
}

const DEFAULT_CONFIG: PmUsEngineConfig = {
  contractsPerTrade: 5, maxOpenTrades: 3, cooldownMinutes: 20, minConfidence: 70,
  requireAlignedHourly: true, requireConfluence: true, strategy: 'ensemble',
  autoTradeValuePicks: false, minValueScore: 8, takeProfitCents: 90, stopLossCents: 25,
  asset: 'bitcoin',
  compounding: false, riskPctPerTrade: 5, startingBankroll: 100,
};

const STRATEGY_LABELS: Record<string, string> = {
  momentum: 'Momentum', volume_profile: 'Volume Profile', markov: 'Markov',
  order_flow: 'Order Flow', ensemble: 'AI Ensemble', auto: 'Auto (Best)',
};

const _states = new Map<number, PmUsEngineState>();
const _timers = new Map<number, ReturnType<typeof setInterval>>();

// Cached credential-validity check — same rationale as kalshi-engine.ts's
// refreshKalshiCredValidity: hasPmUsCredentials() only checked file
// presence, never whether the key actually authenticates (a corrupted file
// or a rotated encryption key makes loadPmUsCredentials silently return
// null while hasPmUsCredentials still returns true) — so the LIVE badge
// could disagree with reality indefinitely. Cached + refreshed once per
// scan cycle rather than on every state read (real API round trip).
const _credValidity = new Map<number, { valid: boolean; error?: string; checkedAt: number }>();
const CRED_VALIDITY_TTL_MS = 10 * 60 * 1000;

export async function refreshPmUsCredValidity(userId: number): Promise<void> {
  if (!hasPmUsCredentials(userId)) { _credValidity.delete(userId); return; }
  const cached = _credValidity.get(userId);
  if (cached && Date.now() - cached.checkedAt < CRED_VALIDITY_TTL_MS) return;
  try {
    const result = await testPmUsConnection(userId);
    _credValidity.set(userId, { valid: result.connected, error: result.connected ? undefined : JSON.stringify(result.detail).slice(0, 200), checkedAt: Date.now() });
  } catch { /* transient failure — keep previous cached result, if any */ }
}

export function getPmUsEngineState(userId: number): PmUsEngineState {
  if (!_states.has(userId)) {
    _states.set(userId, {
      isRunning: false, isPaperMode: !hasPmUsCredentials(userId), credentialError: null,
      lastScanAt: null, lastScanResult: null, lastTradeAt: null,
      openTrades: [], closedTrades: [], totalRealizedPnl: 0, totalUnrealizedPnl: 0,
      config: { ...DEFAULT_CONFIG },
    });
  }
  const s = _states.get(userId)!;
  const hasCreds = hasPmUsCredentials(userId);
  const validity = _credValidity.get(userId);
  const knownInvalid = validity?.valid === false;
  const nextPaperMode = !hasCreds || knownInvalid;
  // engine_run_state.is_paper_mode was previously only written at explicit
  // start/stop — a credential turning out to be undecryptable mid-run (this
  // exact scenario: a corrupted saved key) would correctly flip isPaperMode
  // in memory right away, but the DB record stayed stale/wrong indefinitely,
  // disagreeing with what the live engine was actually doing. Persist on
  // any real transition, not just start/stop.
  if (s.isPaperMode !== nextPaperMode && s.isRunning) {
    _persistPmUsRunState(userId, s.isRunning, nextPaperMode);
  }
  s.isPaperMode = nextPaperMode;
  s.credentialError = knownInvalid ? (validity!.error ?? 'Credential check failed') : null;
  return s;
}

export function updatePmUsEngineConfig(userId: number, patch: Partial<PmUsEngineConfig>): void {
  const s = getPmUsEngineState(userId);
  const clean: any = { ...patch };
  if (clean.strategy && !STRATEGY_LABELS[clean.strategy]) delete clean.strategy;
  if (clean.minValueScore != null) clean.minValueScore = Math.max(1, Math.min(50, clean.minValueScore));
  if (clean.takeProfitCents != null) clean.takeProfitCents = Math.max(0, Math.min(99, clean.takeProfitCents));
  if (clean.stopLossCents != null) clean.stopLossCents = Math.max(0, Math.min(95, clean.stopLossCents));
  if (clean.riskPctPerTrade != null) clean.riskPctPerTrade = Math.max(1, Math.min(25, clean.riskPctPerTrade));
  if (clean.startingBankroll != null) clean.startingBankroll = Math.max(10, Math.min(1_000_000, clean.startingBankroll));
  s.config = { ...s.config, ...clean };
}

// Compounding sizing — bankroll grows with realized P&L so stakes scale up automatically
export function pmUsBankroll(s: PmUsEngineState): number {
  return Math.max(1, (s.config.startingBankroll || 100) + (s.totalRealizedPnl || 0));
}
export function pmUsContractsFor(s: PmUsEngineState, priceInCents: number): number {
  if (!s.config.compounding) return s.config.contractsPerTrade;
  const stakeTarget = pmUsBankroll(s) * ((s.config.riskPctPerTrade || 5) / 100);
  const perContract = Math.max(0.01, priceInCents / 100);
  return Math.max(1, Math.min(200, Math.floor(stakeTarget / perContract)));
}

export function startPmUsEngine(userId: number): void {
  // Dec 24, 2026: Polymarket loops STOPPED by default (Chris). Refuse the
  // start WITHOUT rewriting engine_run_state — the kept row is what lets
  // POLYMARKET_LOOPS=on resume exactly where it left off.
  if (!polymarketLoopsEnabled()) { console.log(`[PolymarketUS] start refused — ${polymarketLoopsState().label}`); return; }
  const s = getPmUsEngineState(userId);
  if (s.isRunning) return;
  s.isRunning = true;
  _persistPmUsRunState(userId, true, s.isPaperMode);
  // Crash-hunt hardening: .catch(console.error) → named recording + ticks.
  _runScan(userId)
    .then(() => loopTick('polymarket-us', `user ${userId}`))
    .catch((e) => recordProcessError('guardedJob', e, 'polymarket-us'));
  _timers.set(userId, setInterval(() => {
    _runScan(userId)
      .then(() => loopTick('polymarket-us', `user ${userId}`))
      .catch((e) => recordProcessError('guardedJob', e, 'polymarket-us'));
  }, 5 * 60 * 1000));
}

export function stopPmUsEngine(userId: number): void {
  const s = getPmUsEngineState(userId);
  s.isRunning = false;
  _persistPmUsRunState(userId, false, s.isPaperMode);
  const iv = _timers.get(userId);
  if (iv) { clearInterval(iv); _timers.delete(userId); }
}

// ── Restart-persistence — without this, the engine silently reverts to
// "stopped" on every server restart/redeploy (Render redeploys on every
// push), with no error and no user-visible indication. Mirrors
// kalshi-engine.ts's _persistKalshiRunState/restoreKalshiEngineStateFromDb.
function _persistPmUsRunState(userId: number, isRunning: boolean, isPaperMode: boolean): void {
  import('../db').then(({ db }) => {
    import('../../shared/schema').then(({ engineRunState }) => {
      db.insert(engineRunState)
        .values({ userId, engine: 'polymarket-us', isRunning, isPaperMode })
        .onConflictDoUpdate({
          target: [engineRunState.userId, engineRunState.engine],
          set: { isRunning, isPaperMode, updatedAt: new Date() },
        })
        .catch(console.error);
    });
  });
}

export async function restorePmUsEngineStateFromDb(userId: number): Promise<void> {
  try {
    // totalRealizedPnl was purely in-memory (reset to 0 on every fresh
    // state), and until the fix above, closed trades weren't even persisted
    // anywhere durable — meaning every redeploy silently reset the displayed
    // cumulative P&L to zero regardless of real trading history. Restore
    // from the now-durable trade history unconditionally.
    await _restorePmUsRealizedPnl(userId);

    const { db } = await import('../db');
    const { engineRunState } = await import('../../shared/schema');
    const { eq, and } = await import('drizzle-orm');
    const rows = await db.select().from(engineRunState)
      .where(and(eq(engineRunState.userId, userId), eq(engineRunState.engine, 'polymarket-us')));
    const row = rows[0];
    if (row?.isRunning) {
      console.log(`[PolymarketUS] Restoring engine for user ${userId}`);
      startPmUsEngine(userId);
    }
  } catch (e) {
    console.error('[PolymarketUS] Failed to restore engine state:', e);
  }
}

async function _restorePmUsRealizedPnl(userId: number): Promise<void> {
  try {
    const { db } = await import('../db');
    const { aiTradeResults } = await import('../../shared/schema');
    const { eq, and, sql } = await import('drizzle-orm');
    const [row] = await db.select({ total: sql<string>`coalesce(sum(${aiTradeResults.profitLoss}), 0)` })
      .from(aiTradeResults)
      .where(and(eq(aiTradeResults.userId, userId), eq(aiTradeResults.source, 'polymarket-us')));
    const total = parseFloat(row?.total ?? '0') || 0;
    const s = getPmUsEngineState(userId);
    s.totalRealizedPnl = total;
  } catch (e: any) {
    console.error(`[PolymarketUS] Failed to restore totalRealizedPnl for user ${userId}:`, e?.message);
  }
}

export async function manualPmUsScan(userId: number) {
  if (!polymarketLoopsEnabled()) return { fired: false, reason: polymarketLoopsState().label };
  return _runScan(userId, true);
}

function _recalc(s: PmUsEngineState) {
  s.totalUnrealizedPnl = Math.round(s.openTrades.reduce((sum, t) => sum + t.unrealizedPnl, 0) * 100) / 100;
}

async function _updateOpenTrades(userId: number, s: PmUsEngineState): Promise<void> {
  for (const t of [...s.openTrades]) {
    const bbo = await getPmUsBbo(t.marketSlug);
    if (!bbo) continue;
    const rawYesCents = Math.round((bbo.bestBid > 0 ? bbo.bestBid : bbo.currentPx) * 100);
    if (!rawYesCents) continue;
    // getPmUsBbo quotes the YES side. A 'no' position profits as the YES
    // price FALLS, so its effective price is the complement (100 - yes),
    // not the raw YES quote. Previously this used the raw YES quote for
    // both sides, so every SELL/NO trade's P&L and TP/SL comparisons were
    // tracked against the wrong side of the market entirely.
    const liveCents = t.side === 'yes' ? rawYesCents : Math.max(1, Math.min(99, 100 - rawYesCents));
    t.currentPriceCents = liveCents;
    t.unrealizedPnl = Math.round(((liveCents / 100) * t.count - t.stake) * 100) / 100;
    const tp = s.config.takeProfitCents, sl = s.config.stopLossCents;
    if (tp > 0 && liveCents >= tp) await _closeTrade(userId, t.id, liveCents, 'take_profit');
    else if (sl > 0 && liveCents <= sl) await _closeTrade(userId, t.id, liveCents, 'stop_loss');
  }
  _recalc(s);
}

async function _closeTrade(userId: number, id: string, exitCents: number, reason: PmUsTrade['exitReason']): Promise<boolean> {
  const s = getPmUsEngineState(userId);
  const idx = s.openTrades.findIndex(t => t.id === id);
  if (idx === -1) return false;
  const t = s.openTrades[idx];

  if (!t.paper) {
    // Real position — must actually sell it back before we can call it
    // closed. This previously only ever mutated in-memory/DB state: TP/SL and
    // manual close all reported "closed, realized $X" while the real
    // position stayed open on Polymarket US indefinitely (ORDER_INTENT_
    // SELL_LONG/SELL_SHORT were declared but never used anywhere).
    const intent = t.side === 'yes' ? 'ORDER_INTENT_SELL_LONG' : 'ORDER_INTENT_SELL_SHORT';
    try {
      const r = await placePmUsOrder(userId, {
        marketSlug: t.marketSlug, intent: intent as any, type: 'ORDER_TYPE_MARKET', quantity: t.count,
      });
      if (!r.ok) {
        const msg = `Could not close "${t.title}": HTTP ${r.status} ${JSON.stringify(r.data).slice(0, 160)}`;
        console.error(`[PolymarketUS] ${msg} — leaving position open, will retry next cycle.`);
        s.lastScanResult = `⚠️ ${msg}`;
        return false;
      }
    } catch (err: any) {
      console.error(`[PolymarketUS] Sell order threw for ${t.marketSlug} (leaving position open, will retry next cycle): ${err.message}`);
      s.lastScanResult = `⚠️ Could not close "${t.title}": ${err.message}`;
      return false;
    }
  }

  const realized = Math.round(((exitCents / 100) * t.count - t.stake) * 100) / 100;
  t.status = 'closed'; t.closedAt = new Date().toISOString(); t.realizedPnl = realized;
  t.exitReason = reason; t.unrealizedPnl = 0;
  s.openTrades.splice(idx, 1);
  s.closedTrades.unshift(t);
  if (s.closedTrades.length > 50) s.closedTrades.length = 50;
  s.totalRealizedPnl = Math.round((s.totalRealizedPnl + realized) * 100) / 100;
  void import('./kalshi-performance').then(m=>m.recordKalshiOutcome(userId, `pmus:${t.signal.strategy}`, realized)).catch((e:any)=>console.error('[pmus] outcome record failed:',e?.message||e)); // bugscan ESM require fix
  recordPolymarketOutcome({ userId, strategy: t.signal.strategy, marketRef: t.marketSlug, side: t.signal.direction, entryProb: t.entryPriceCents, score: t.signal.direction === 'BUY' ? t.signal.confidence : 100 - t.signal.confidence, stake: t.stake, realizedPnl: realized, paper: t.paper, openedAt: t.openedAt });

  // Persist to aiTradeResults so the dashboard/mobile nav can display
  // Polymarket US trades — this was missing entirely (unlike Kalshi and the
  // Polymarket crypto engine, which both already do this), so every closed
  // Polymarket US trade vanished with nothing but the in-memory
  // totalRealizedPnl to show for it — reset to zero on every redeploy.
  Promise.resolve().then(async () => {
    try {
      const { db } = await import('../db');
      const { aiTradeResults } = await import('../../shared/schema');
      await db.insert(aiTradeResults).values({
        userId,
        symbol: `PMUS:${t.marketSlug}`,
        direction: t.signal.direction === 'SELL' ? 'SELL' : 'BUY',
        entryPrice: t.entryPriceCents / 100,
        exitPrice: exitCents / 100,
        result: realized > 0 ? 'WIN' : realized < 0 ? 'LOSS' : 'BREAKEVEN',
        profitLoss: realized,
        closedAt: new Date(),
        source: 'polymarket-us',
        mt5Ticket: t.id,
        notes: `${t.signal.strategy}: ${t.title}${reason !== 'manual' ? ' | ' + reason : ''}`,
      });
    } catch { /* non-blocking */ }
  });

  _recalc(s);
  return true;
}

export async function closePmUsTrade(userId: number, id: string): Promise<boolean> {
  const s = getPmUsEngineState(userId);
  const t = s.openTrades.find(x => x.id === id);
  return t ? _closeTrade(userId, id, t.currentPriceCents, 'manual') : false;
}

async function _runScan(userId: number, manual = false): Promise<{ fired: boolean; reason: string }> {
  await refreshPmUsCredValidity(userId);
  const s = getPmUsEngineState(userId);
  s.lastScanAt = new Date().toISOString();
  await _updateOpenTrades(userId, s);

  // All-engine strategies (Polymarket): canonical strategies this engine
  // didn't have run shadow-first on the contract's traded-price series
  // (stitched YES-price snapshots; underlying-proxy until 30 exist —
  // stamped honestly). Rows go to prediction_grades, Win-Mind lane
  // polymarket. Fire-and-forget before the early returns; no orders, no AI.
  void (async () => {
    try {
      const aes = await import('./all-engine-strategies');
      if (!aes.allEngineStrategiesOn()) return;
      const coin = s.config.asset === 'ethereum' ? 'ETH' : 'BTC';
      const { getCryptoCandles } = await import('./btc-5min-predictor');
      const { candles } = await getCryptoCandles(coin as any, 100).catch(() => ({ candles: [] as any[] }));
      const underlying = candles.map((c: any) => ({ t: c.openTime, o: c.open, h: c.high, l: c.low, c: c.close, v: c.volume }));
      let contractSeries: any[] = [];
      const market = await findPmUsCryptoMarket(s.config.asset).catch(() => null);
      if (market?.slug) {
        const bbo = await getPmUsBbo(market.slug).catch(() => null);
        const bid = bbo && bbo.bestBid > 0 ? bbo.bestBid * 100 : toPmUsNum(market.bestBid) * 100;
        const ask = bbo && bbo.bestAsk > 0 ? bbo.bestAsk * 100 : toPmUsNum(market.bestAsk) * 100;
        const mid = bid > 0 && ask > 0 ? (bid + ask) / 2 : Math.max(bid, ask);
        if (mid > 0 && mid < 100) {
          contractSeries = aes.notePriceSnapshot(`polymarket|${s.config.asset}`, mid, null);
        }
      }
      const useContract = contractSeries.length >= 30;
      const series = useContract ? contractSeries : underlying;
      if (series.length) {
        await aes.resolveEventAesRows('polymarket', userId, coin, series[series.length - 1].c, useContract ? 'contract_price_series' : 'underlying_proxy').catch(() => 0);
      }
      if (series.length >= 35 && aes.aesShouldRun('polymarket', userId, coin)) {
        await aes.runAllEngineShadowHook({
          engine: 'polymarket', userId, symbol: coin,
          seriesKind: useContract ? 'contract_price_series' : 'underlying_proxy',
          candles: series,
        }).catch(() => ({ opened: 0, signals: 0 }));
      }
    } catch { /* shadow lane never breaks the scan */ }
  })();

  if (s.openTrades.length >= s.config.maxOpenTrades) {
    const r = `Max open trades (${s.config.maxOpenTrades}) reached`; s.lastScanResult = r; return { fired: false, reason: r };
  }
  if (!manual && s.lastTradeAt) {
    const elapsed = Date.now() - new Date(s.lastTradeAt).getTime();
    if (elapsed < s.config.cooldownMinutes * 60000) {
      const r = `Cooldown: ${Math.ceil((s.config.cooldownMinutes * 60000 - elapsed) / 60000)}m left`; s.lastScanResult = r; return { fired: false, reason: r };
    }
  }

  try {
    // Resolve strategy (auto → best by accuracy)
    let strat: KalshiStrategy;
    let label: string;
    if (s.config.strategy === 'auto') {
      const scan = await scanAllKalshiStrategies(userId);
      if (!scan.selected) { const r = 'Auto: all strategies NEUTRAL'; s.lastScanResult = r; return { fired: false, reason: r }; }
      strat = scan.selected; label = `Auto→${STRATEGY_LABELS[strat]}`;
    } else { strat = s.config.strategy; label = STRATEGY_LABELS[strat] ?? strat; }

    const pred: TradeSignal = await getKalshiSignal(strat);
    if (!pred || pred.direction === 'NEUTRAL') { const r = `${label}: NEUTRAL`; s.lastScanResult = r; return { fired: false, reason: r }; }
    if (pred.confidence < s.config.minConfidence) { const r = `${label}: ${pred.confidence}% < ${s.config.minConfidence}%`; s.lastScanResult = r; return { fired: false, reason: r }; }

    if (s.config.requireAlignedHourly) {
      const aligned = (pred.direction === 'BUY' && pred.priceChange1h > 0) || (pred.direction === 'SELL' && pred.priceChange1h < 0);
      if (!aligned) { const r = `1h trend conflicts with ${pred.direction}`; s.lastScanResult = r; return { fired: false, reason: r }; }
    }
    if (s.config.requireConfluence) {
      const c = await getKalshiConsensus();
      if (!(c.direction === pred.direction && c.agreement >= 0.6)) { const r = `Confluence fail (consensus ${c.direction} ${Math.round(c.agreement * 100)}%)`; s.lastScanResult = r; return { fired: false, reason: r }; }
    }

    // Find a tradable crypto market on Polymarket US
    const market = await findPmUsCryptoMarket(s.config.asset);
    if (!market) {
      const r = `🟢 Engine live — no ${s.config.asset.toUpperCase()} market on Polymarket US yet (waiting). Signal was ${label} ${pred.direction} ${pred.confidence}%.`;
      s.lastScanResult = r; return { fired: false, reason: r };
    }
    const bbo = await getPmUsBbo(market.slug);
    // market.bestAsk/bestBid can be a raw number OR a { value, currency }
    // object depending on the listing shape — multiplying a structured price
    // object directly produced a silent NaN (always skipped that market with
    // no error) whenever getPmUsBbo failed and this fallback kicked in.
    const rawYesAsk = bbo && bbo.bestAsk > 0 ? Math.round(bbo.bestAsk * 100) : Math.round(toPmUsNum(market.bestAsk) * 100);
    const rawYesBid = bbo && bbo.bestBid > 0 ? Math.round(bbo.bestBid * 100) : Math.round(toPmUsNum(market.bestBid) * 100);

    // Map direction → outcome: BUY → buy YES (long), SELL → buy NO (short)
    const side: 'yes' | 'no' = pred.direction === 'BUY' ? 'yes' : 'no';
    const intent = pred.direction === 'BUY' ? 'ORDER_INTENT_BUY_LONG' : 'ORDER_INTENT_BUY_SHORT';
    // getPmUsBbo quotes the YES side only. The cost to buy NO is the
    // complement of the YES bid (100 - yesBid), not the raw YES ask —
    // previously this used the raw YES ask for BOTH sides, so every SELL
    // signal's entry price (and therefore stake, EV gate, and every P&L
    // calc downstream) was priced against the wrong side of the market.
    const askCents = side === 'yes' ? rawYesAsk : (rawYesBid > 0 ? 100 - rawYesBid : 0);
    if (!askCents || askCents >= 97) { const r = `${market.slug}: no/expensive price (${askCents}¢)`; s.lastScanResult = r; return { fired: false, reason: r }; }

    // Expected-value gate: don't pay more than the signal's implied probability
    if (askCents > pred.confidence - 5) { const r = `No edge: ${askCents}¢ vs ~${pred.confidence}% — skip`; s.lastScanResult = r; return { fired: false, reason: r }; }
    const contracts = pmUsContractsFor(s, askCents);
    const stake = (askCents / 100) * contracts;

    const gate = await checkPolymarketEntry({ userId, strategy: strat, marketRef: market.slug, side: pred.direction, entryProb: askCents, score: pred.direction === 'BUY' ? pred.confidence : 100 - pred.confidence, paper: s.isPaperMode });
    if (gate.blocked) { const r = `Brain avoid: ${gate.reasons.join('; ')}`; s.lastScanResult = r; return { fired: false, reason: r }; }
    if (!s.isPaperMode && !(await polymarketLiveAllowed(userId, strat))) {
      const r = 'Polymarket live gate: strategy not mastered + live-tapped yet — paper/shadow only (Brain Monitor shows the road)';
      s.lastScanResult = r; return { fired: false, reason: r };
    }
    if (!s.isPaperMode) {
      const r = await placePmUsOrder(userId, {
        marketSlug: market.slug, intent: intent as any, type: 'ORDER_TYPE_MARKET',
        quantity: contracts,
      });
      if (!r.ok) { const msg = `Order failed (HTTP ${r.status}): ${JSON.stringify(r.data).slice(0, 160)}`; s.lastScanResult = msg; return { fired: false, reason: msg }; }
    }

    const trade: PmUsTrade = {
      id: `pmus-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      marketSlug: market.slug, title: market.title || market.question || market.slug,
      side, count: contracts, entryPriceCents: askCents, currentPriceCents: askCents,
      stake, unrealizedPnl: 0,
      signal: { direction: pred.direction, confidence: pred.confidence, strategy: strat },
      openedAt: new Date().toISOString(), status: 'open', paper: s.isPaperMode,
    };
    s.openTrades.push(trade);
    s.lastTradeAt = new Date().toISOString();
    _recalc(s);

    const compNote = s.config.compounding ? ` · compounding ${s.config.riskPctPerTrade}% of $${pmUsBankroll(s).toFixed(0)}` : '';
    const r = `${s.isPaperMode ? '[PAPER]' : '[LIVE]'} ${label}: ${side.toUpperCase()} × ${contracts} on "${trade.title}" @ ${askCents}¢ (stake $${stake.toFixed(2)})${compNote}`;
    s.lastScanResult = r;
    return { fired: true, reason: r };
  } catch (err: any) {
    const r = `Scan error: ${err.message}`; s.lastScanResult = r; return { fired: false, reason: r };
  }
}
