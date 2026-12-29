// ── All-engine strategies shadow runner ────────────────────────────────────
// Chris's order (Dec 14, 2026): every canonical strategy (strategy-
// registry.ts) on every engine — FX, Kalshi event, Kalshi perp, Polymarket,
// Sol, crypto. Strategies an engine already had keep their existing runner
// (registry marks them 'existing'); this module implements ONLY the missing
// ones, SHADOW-FIRST and deterministic:
//
//   • No live orders, no live flips, no gate loosening, no AI calls — the
//     $2/day AI pool is untouched and paper/live modes are never read.
//   • Rows land in each engine's EXISTING shadow/grading book with the
//     canonical strategy name stamped, so the existing resolvers, bucket
//     stats, brain mastery and Win-Mind grading pick them up natively:
//       fx           → brain_shadow_trades (source = strategy)
//       kalshi_perp  → kalshi_perp_shadow_trades + context
//       crypto       → crypto_shadow_trades + context
//       sol          → sol_shadow_context (long-only spot; SELL signals
//                      never open — Sol guards stay strategy/durable-only,
//                      never per-token)
//       kalshi_event → prediction_grades (kind='all_engine_strategy')
//       polymarket   → prediction_grades (kind='all_engine_strategy')
//     Event/Sol rows have no native resolver, so this module resolves them
//     itself on later price notes (SL/TP/timeout walk, R booked).
//   • Every opened row gets a Win-Mind grade stamp in that engine's lane
//     (win_mind_grades), same as the native lanes.
//   • Dedupe per engine/symbol/strategy/direction (open row or a close
//     inside the cooldown window blocks a re-open; an open opposite-
//     direction row for the same strategy also blocks), caps per symbol
//     per cycle and per engine per window, throttle per symbol.
//   • Kill switch: ALL_ENGINE_STRATEGIES=off disables every hook.
//
// Series kinds (stamped on every row's reason/tags/context, never hidden):
//   'ohlcv'                 instrument candles (FX/perp/crypto)
//   'contract_price_series' event contract traded-price snapshots, stitched
//                           across successive contracts of the same series
//   'underlying_proxy'      event fallback until 30 contract snapshots exist
//   'scan_price_series'     Sol successive scan prices (no per-token candles)

import { pool } from '../db';
import {
  ENGINE_IDS, ENGINE_LABELS, EVENT_ENGINES, STRATEGY_REGISTRY,
  canonicalStrategyId, missingStrategiesFor, registryMatrix,
  type EngineId,
} from './strategy-registry';
import { evaluateStrategies, type AesCandle, type AesContext, type AesSignal } from './strategy-signals';
import { stampWinMind, strategyFamily, classifyRegime, regimeWouldBlock } from './win-mind';
import { dedupeStrictEnabled, perpCloneVerdict } from './kalshi-perp-upgrade';
import { isSolJunkPct, solAesQuarantineOn } from './sol-liquidity-watchdog';
import { solEntryPriceFresh } from './sol-mechanics';

export const allEngineStrategiesOn = (): boolean => process.env.ALL_ENGINE_STRATEGIES !== 'off';

const num = (name: string, dflt: number) => {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : dflt;
};
const MAX_PER_SYMBOL_CYCLE = () => Math.floor(num('AES_MAX_PER_SYMBOL_CYCLE', 3));
const MAX_PER_ENGINE_WINDOW = () => Math.floor(num('AES_MAX_PER_ENGINE_WINDOW', 20));
const WINDOW_MS = () => num('AES_WINDOW_MIN', 10) * 60_000;
const MIN_INTERVAL_MS = () => num('AES_MIN_INTERVAL_MIN', 10) * 60_000;
const COOLDOWN_MS = () => num('AES_COOLDOWN_MIN', 60) * 60_000;
const MAX_HOLD_HOURS = () => num('AES_MAX_HOLD_HOURS', 48);

export type SeriesKind = 'ohlcv' | 'contract_price_series' | 'underlying_proxy' | 'scan_price_series';

export interface AllEngineHookInput {
  engine: EngineId;
  userId: number;
  /** Symbol / ticker / contract ref the shadow row is booked under. */
  symbol: string;
  candles: AesCandle[];
  seriesKind: SeriesKind;
  context?: AesContext;
  /** Engine-specific extras for the native book (chain, mint, underlying…). */
  extra?: Record<string, any>;
}

const WIN_MIND_LANE: Record<EngineId, 'fx' | 'kalshi_perp' | 'crypto' | 'sol' | 'polymarket' | 'kalshi_event'> = {
  fx: 'fx', kalshi_perp: 'kalshi_perp', crypto: 'crypto', sol: 'sol',
  polymarket: 'polymarket', kalshi_event: 'kalshi_event',
};

// ── throttle / window caps (in-memory; shadow bookkeeping only) ─────────────
const _lastRun = new Map<string, number>();
const _windowOpens = new Map<string, number[]>();

/** Cheap pre-check so hooks can skip fetching series when throttled/off. */
export function aesShouldRun(engine: EngineId, userId: number, symbol: string): boolean {
  if (!allEngineStrategiesOn()) return false;
  const key = `${engine}|${userId}|${symbol}`;
  return Date.now() - (_lastRun.get(key) || 0) >= MIN_INTERVAL_MS();
}
function windowCapHit(engine: EngineId, userId: number): boolean {
  const key = `${engine}|${userId}`;
  const now = Date.now();
  const arr = (_windowOpens.get(key) || []).filter((t) => now - t < WINDOW_MS());
  _windowOpens.set(key, arr);
  return arr.length >= MAX_PER_ENGINE_WINDOW();
}
function noteWindowOpen(engine: EngineId, userId: number): void {
  const key = `${engine}|${userId}`;
  const arr = _windowOpens.get(key) || [];
  arr.push(Date.now());
  _windowOpens.set(key, arr);
}

// ── price-note ring buffers (contract series + Sol scan series) ─────────────
const _series = new Map<string, AesCandle[]>();
const SERIES_CAP = 240;

/** Append a traded-price snapshot and return the stitched series so far.
 *  One candle per note (o=prev close); notes closer than 60s are folded
 *  into the last candle so a fast poll can't fabricate bars. */
export function notePriceSnapshot(key: string, price: number, volume?: number | null, nowMs = Date.now()): AesCandle[] {
  if (!(price > 0)) return _series.get(key) || [];
  const arr = _series.get(key) || [];
  const prev = arr[arr.length - 1];
  if (prev && nowMs - prev.t < 60_000) {
    prev.h = Math.max(prev.h, price); prev.l = Math.min(prev.l, price); prev.c = price;
    if (volume != null && volume > 0) prev.v = (prev.v || 0) + volume;
  } else {
    arr.push({ t: nowMs, o: prev ? prev.c : price, h: Math.max(prev?.c ?? price, price), l: Math.min(prev?.c ?? price, price), c: price, v: volume ?? undefined });
    if (arr.length > SERIES_CAP) arr.splice(0, arr.length - SERIES_CAP);
  }
  _series.set(key, arr);
  return arr;
}
export function priceSeriesFor(key: string): AesCandle[] {
  return _series.get(key) || [];
}

// ── stop/target geometry ─────────────────────────────────────────────────────
export function shadowLevels(engine: EngineId, direction: 'BUY' | 'SELL', entry: number, atr: number):
  { sl: number; tp: number; slPct: number } {
  if (EVENT_ENGINES.has(engine)) {
    // Entry is contract cents (contract series) or underlying price (proxy);
    // either way risk = 1.5 ATR in series units, clamped so a probability
    // stop stays inside the 1–99¢ book when entry is in cents.
    let risk = Math.max(atr * 1.5, entry * 0.02);
    if (entry <= 100) risk = Math.min(Math.max(risk, 3), 25);
    const buy = direction === 'BUY';
    const sl = buy ? entry - risk : entry + risk;
    const tp = buy ? entry + 2 * risk : entry - 2 * risk;
    return {
      sl: entry <= 100 ? Math.max(1, sl) : sl,
      tp: entry <= 100 ? Math.min(99, tp) : tp,
      slPct: (risk / entry) * 100,
    };
  }
  const lo = engine === 'sol' ? 2 : 0.3;
  const hi = engine === 'sol' ? 15 : 8;
  const slPct = Math.min(hi, Math.max(lo, (atr * 1.5 / entry) * 100));
  const buy = direction === 'BUY';
  return {
    sl: buy ? entry * (1 - slPct / 100) : entry * (1 + slPct / 100),
    tp: buy ? entry * (1 + (2 * slPct) / 100) : entry * (1 - (2 * slPct) / 100),
    slPct,
  };
}

// ── dedupe ───────────────────────────────────────────────────────────────────
/** Pure dedupe verdict over a book's rows for one symbol (check-pinned). */
export function aesDedupeVerdict(
  rows: Array<{ strategy: string; direction: string; open: boolean; closedAtMs?: number | null }>,
  strategy: string, direction: string, nowMs: number, cooldownMs: number,
): 'open_duplicate' | 'open_opposing' | 'cooldown' | null {
  const d = direction.toLowerCase();
  const opp = d === 'buy' || d === 'long' ? ['sell', 'short', 'hypothetical_short'] : ['buy', 'long'];
  for (const r of rows) {
    if (r.strategy !== strategy) continue;
    const rd = String(r.direction || '').toLowerCase();
    if (r.open && rd === d) return 'open_duplicate';
    if (r.open && opp.includes(rd)) return 'open_opposing';
    if (!r.open && rd === d && r.closedAtMs != null && nowMs - r.closedAtMs < cooldownMs) return 'cooldown';
  }
  return null;
}

let solMintHint: string | null = null;
async function bookRows(engine: EngineId, userId: number, symbol: string):
  Promise<Array<{ strategy: string; direction: string; open: boolean; closedAtMs: number | null; mint?: string | null; symbol?: string | null }>> {
  const q = async (sql: string, params: any[]) => {
    try { return (await pool.query(sql, params)).rows; } catch { return []; }
  };
  switch (engine) {
    case 'fx': {
      const rows = await q(
        `SELECT source AS strategy, direction, status, resolved_at FROM brain_shadow_trades
          WHERE user_id=$1 AND symbol=$2 AND created_at >= now() - interval '7 days'`, [userId, symbol.toUpperCase().replace('/', '')]);
      return rows.map((r: any) => ({ strategy: String(r.strategy), direction: String(r.direction), open: r.status === 'open', closedAtMs: r.resolved_at ? new Date(r.resolved_at).getTime() : null }));
    }
    case 'kalshi_perp': {
      const rows = await q(
        `SELECT strategy, direction, status, closed_at FROM kalshi_perp_shadow_trades
          WHERE user_id=$1 AND ticker=$2 AND variant_id IS NULL AND opened_at >= now() - interval '7 days'`, [userId, symbol]);
      return rows.map((r: any) => ({ strategy: String(r.strategy), direction: String(r.direction), open: r.status === 'open', closedAtMs: r.closed_at ? new Date(r.closed_at).getTime() : null }));
    }
    case 'crypto': {
      const rows = await q(
        `SELECT strategy, direction, status, closed_at FROM crypto_shadow_trades
          WHERE user_id=$1 AND symbol=$2 AND opened_at >= now() - interval '7 days'`, [userId, symbol]);
      return rows.map((r: any) => ({ strategy: String(r.strategy), direction: String(r.direction), open: r.status === 'open', closedAtMs: r.closed_at ? new Date(r.closed_at).getTime() : null }));
    }
    case 'sol': {
      const rows = await q(
        `SELECT strategy_id AS strategy, closed_at, mint, symbol FROM sol_shadow_context
          WHERE user_id=$1 AND (symbol=$2 OR ($3::text IS NOT NULL AND mint=$3)) AND opened_at >= now() - interval '7 days'`,
        [userId, symbol, solMintHint]);
      return rows.map((r: any) => ({ strategy: String(r.strategy), direction: 'long', open: r.closed_at == null, closedAtMs: r.closed_at ? new Date(r.closed_at).getTime() : null, mint: r.mint ?? null, symbol: r.symbol ?? null }));
    }
    default: { // event venues
      const rows = await q(
        `SELECT strategy, direction, resolved_at FROM prediction_grades
          WHERE user_id=$1 AND kind='all_engine_strategy' AND ref=$2 AND created_at >= now() - interval '7 days'`,
        [userId, `${engine}:${symbol}`]);
      return rows.map((r: any) => ({ strategy: String(r.strategy), direction: String(r.direction), open: r.resolved_at == null, closedAtMs: r.resolved_at ? new Date(r.resolved_at).getTime() : null }));
    }
  }
}

// ── native-book inserts ──────────────────────────────────────────────────────
let _predEnsured: Promise<void> | null = null;
function ensurePredictionGrades(): Promise<void> {
  if (!_predEnsured) {
    _predEnsured = pool.query(`CREATE TABLE IF NOT EXISTS prediction_grades (
      id serial PRIMARY KEY, user_id int NOT NULL, kind text NOT NULL,
      strategy text NOT NULL, ref text NOT NULL, direction text,
      confidence double precision, entry_price double precision,
      context jsonb, created_at timestamptz NOT NULL DEFAULT now(),
      resolve_after timestamptz, resolved_at timestamptz,
      outcome text, r_multiple double precision)`)
      .then(() => undefined)
      .catch((e) => { _predEnsured = null; throw e; });
  }
  return _predEnsured;
}

async function insertShadowRow(input: AllEngineHookInput, s: AesSignal): Promise<string | number | null> {
  const { engine, userId, symbol } = input;
  const lv = shadowLevels(engine, s.direction, s.entry, s.atr);
  void import('./candidate-stamps').then(({ stampCandidate }) => stampCandidate({
    userId, lane: engine, symbol, direction: s.direction, strategy: s.strategy,
    disposition: 'entered', bindingGate: 'none',
    entry: s.entry, stop: lv.sl, target: lv.tp, score: s.score,
    context: { ...(input.extra ?? {}), trigger: s.reason },
    source: 'all_engine_shadow',
  })).catch(() => {});
  const reason = `[all-engine shadow · ${input.seriesKind}] ${s.reason}`.slice(0, 300);
  const tags = ['all_engine_strategies', 'shadow_first', input.seriesKind];
  const maxHours = MAX_HOLD_HOURS();
  switch (engine) {
    case 'fx': {
      const { ensureBrainShadowTable, noteShadowOpen } = await import('./brain-shadow');
      const { sessionForHour } = await import('../utils/session');
      await ensureBrainShadowTable();
      const sym = symbol.toUpperCase().replace('/', '');
      const { rows } = await pool.query(
        `INSERT INTO brain_shadow_trades (user_id, symbol, session, direction, entry, stop_loss, take_profit, source, reason)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [userId, sym, sessionForHour(new Date().getUTCHours()), s.direction, s.entry, lv.sl, lv.tp, s.strategy, reason]);
      noteShadowOpen(userId, sym, s.direction);
      return rows[0]?.id ?? null;
    }
    case 'kalshi_perp': {
      const { ensureKalshiPerpShadowTables } = await import('./ensure-kalshi-perp-shadow-tables');
      await ensureKalshiPerpShadowTables();
      // Strict dedupe (Dec 18 queue 2): one open per ticker+direction
      // across the stats-counted book (parent + aes). This hook's own
      // dedupe was per-strategy only, so AES clones opened beside the
      // native parent and beside each other (161 clone entries in the
      // audit). Checked at insert against the live book, so a clone
      // opened earlier in this same cycle also blocks. Entry-variant
      // books stay parallel (exclude_from_stats). Kill switch:
      // KALSHI_PERP_DEDUPE_STRICT=off.
      if (dedupeStrictEnabled()) {
        const underlying = String(input.extra?.underlying || symbol);
        const direction = s.direction === 'BUY' ? 'long' : 'short';
        const { rows: openNow } = await pool.query(
          `SELECT ticker, underlying, direction FROM kalshi_perp_shadow_trades
            WHERE user_id=$1 AND status='open' AND (variant_id IS NULL OR variant_id='aes')
              AND (ticker=$2 OR underlying=$3)`,
          [userId, symbol, underlying]).catch(() => ({ rows: [] as any[] }));
        if (perpCloneVerdict(openNow, symbol, underlying, direction)) return null;
      }
      const notional = 250;
      const { rows } = await pool.query(
        `INSERT INTO kalshi_perp_shadow_trades (user_id, strategy, ticker, underlying, direction, entry_price,
           stop_loss, take_profit, sl_pct, contracts, notional_usd, cost_bps, cost_model, score, max_hours, variant_id, exit_model)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'placeholder',$13,$14,'aes','legacy') RETURNING id // bugscan AES excluded from native mastery stats (variant_id IS NULL filters)`,
        [userId, s.strategy, symbol, String(input.extra?.underlying || symbol),
         s.direction === 'BUY' ? 'long' : 'short', s.entry, lv.sl, lv.tp, lv.slPct,
         Math.max(0.01, notional / s.entry), notional, 24, s.score, maxHours]);
      const id = rows[0]?.id;
      if (id != null) {
        await pool.query(
          `INSERT INTO kalshi_perp_shadow_context (trade_id, user_id, strategy, ticker, direction, atr_pct, hour_utc, day_of_week, tags, advice_at_entry)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (trade_id) DO NOTHING`,
          [id, userId, s.strategy, symbol, s.direction === 'BUY' ? 'long' : 'short',
           (s.atr / s.entry) * 100, new Date().getUTCHours(), new Date().getUTCDay(), tags, reason]).catch(() => {});
      }
      return id ?? null;
    }
    case 'crypto': {
      const { ensureCryptoShadowTables } = await import('./crypto-shadow');
      await ensureCryptoShadowTables();
      const { rows } = await pool.query(
        `INSERT INTO crypto_shadow_trades (user_id, strategy, symbol, underlying, chain, token_address, pool_address, direction,
           entry_price, stop_loss, take_profit, sl_pct, notional_usd, cost_bps, score, max_hours)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,20,100,$13,$14) RETURNING id`,
        [userId, s.strategy, symbol, String(input.extra?.underlying || symbol),
         input.extra?.chain ?? null, input.extra?.tokenAddress ?? null, input.extra?.poolAddress ?? null,
         s.direction === 'BUY' ? 'long' : 'hypothetical_short', s.entry, lv.sl, lv.tp, lv.slPct, s.score, maxHours]);
      const id = rows[0]?.id;
      if (id != null) {
        await pool.query(
          `INSERT INTO crypto_shadow_context (trade_id, user_id, strategy, symbol, direction, atr_pct, hour_utc, day_of_week, score, tags, advice_at_entry)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (trade_id) DO NOTHING`,
          [id, userId, s.strategy, symbol, s.direction === 'BUY' ? 'long' : 'hypothetical_short',
           (s.atr / s.entry) * 100, new Date().getUTCHours(), new Date().getUTCDay(), s.score, tags, reason]).catch(() => {});
      }
      return id ?? null;
    }
    case 'sol': {
      // Long-only spot: SELL signals never open (filtered by the runner).
      const { recordSolShadowEntry, ensureSolShadowContextTable } = await import('./sol-shadow-stats');
      await ensureSolShadowContextTable();
      const positionId = `aes_${s.strategy}_${Date.now()}_${symbol}`;
      await recordSolShadowEntry({
        userId, positionId, strategyId: s.strategy, symbol,
        mint: input.extra?.mint ?? null, dex: input.extra?.dex ?? null,
        liquidityUsd: input.extra?.liquidityUsd ?? null,
        priceChange1h: input.extra?.priceChange1h ?? null,
        priceChange24h: input.extra?.priceChange24h ?? null,
        volume24h: input.extra?.volume24h ?? null,
        signal: 'BUY', confidence: s.score, entryPrice: s.entry, sizeSol: 0.25, costPct: 1.5,
      }, reason);
      await pool.query(
        `UPDATE sol_shadow_context SET sl_pct=$2, target_pct=$3 WHERE position_id=$1`,
        [positionId, lv.slPct, lv.slPct * 2]).catch(() => {});
      return positionId;
    }
    default: { // kalshi_event / polymarket
      await ensurePredictionGrades();
      const { rows } = await pool.query(
        `INSERT INTO prediction_grades (user_id, kind, strategy, ref, direction, confidence, entry_price, context, resolve_after)
         VALUES ($1,'all_engine_strategy',$2,$3,$4,$5,$6,$7::jsonb,$8) RETURNING id`,
        [userId, s.strategy, `${engine}:${symbol}`, s.direction, s.score, s.entry,
         JSON.stringify({
           engine, seriesKind: input.seriesKind, sl: lv.sl, tp: lv.tp, slPct: lv.slPct,
           reason, adaptation: 'event probability-series shadow (see strategy-registry)',
         }),
         new Date(Date.now() + maxHours * 3_600_000)]);
      return rows[0]?.id ?? null;
    }
  }
}

// ── resolvers for books with no native resolver (sol + event) ───────────────
/** Close one Sol AES row graded (or junk-quarantined with NULL result so
 *  mastery/context never read it) + brain outcome writer. Shadow only. */
async function closeSolAesRow(
  userId: number, r: any, why: string, gross: number | null,
): Promise<void> {
  const { recordSolShadowClose } = await import('./sol-shadow-stats');
  const ageH = (Date.now() - new Date(r.opened_at).getTime()) / 3_600_000;
  const sl = Number(r.sl_pct) || 5, tp = Number(r.target_pct) || sl * 2;
  const junk = gross == null || isSolJunkPct(gross, gross - (Number(r.cost_pct) || 0));
  const net = junk ? null : gross! - (Number(r.cost_pct) || 0);
  await recordSolShadowClose({
    positionId: String(r.position_id),
    exitReason: junk ? 'aes_junk_quarantine' : why,
    holdMinutes: ageH * 60,
    grossPct: junk ? null : gross, netPct: net,
    peakGainPct: junk ? null : Math.max(0, gross!),
    slPct: sl, targetPct: tp, rMultiple: net != null && sl > 0 ? net / sl : null,
  });
  if (net != null) {
    const { recordSolBrainOutcome } = await import('./sol-brain');
    await recordSolBrainOutcome({
      userId, symbol: String(r.symbol || 'UNKNOWN'), strategy: String(r.strategy_id || 'unknown'),
      direction: 'long', returnPct: net, holdingMinutes: Math.round(ageH * 60),
      exitReason: why, profitLoss: (Number(r.size_sol) || 0.25) * (net / 100),
      source: 'aes_shadow',
    }).catch(() => {});
  }
}

/** Walk open Sol aes rows for a symbol against the latest scan price. */
export async function resolveSolAesRows(userId: number, symbol: string, price: number): Promise<number> {
  if (!allEngineStrategiesOn() || !(price > 0)) return 0;
  let closed = 0;
  try {
    const { rows } = await pool.query(
      `SELECT position_id, strategy_id, symbol, mint, entry_price, sl_pct, target_pct, cost_pct, size_sol, opened_at FROM sol_shadow_context
        WHERE user_id=$1 AND symbol=$2 AND position_id LIKE 'aes\\_%' AND closed_at IS NULL`,
      [userId, symbol]);
    for (const r of rows) {
      const entry = Number(r.entry_price);
      if (!(entry > 0)) continue;
      const gross = ((price - entry) / entry) * 100;
      const ageH = (Date.now() - new Date(r.opened_at).getTime()) / 3_600_000;
      const sl = Number(r.sl_pct) || 5, tp = Number(r.target_pct) || sl * 2;
      let why: string | null = null;
      if (isSolJunkPct(gross)) why = 'aes_junk_quarantine';
      else if (gross <= -90) why = 'dead_liquidity_crash';
      else if (gross <= -sl) why = 'aes_stop';
      else if (gross >= tp) why = 'aes_target';
      else if (ageH >= MAX_HOLD_HOURS()) why = 'aes_time';
      if (!why) continue;
      await closeSolAesRow(userId, r, why, gross);
      closed++;
    }
  } catch { /* shadow bookkeeping never breaks a scan */ }
  return closed;
}

// ── AES resolver sweep (queue 3) ────────────────────────────────────────────
// resolveSolAesRows only runs when the coin re-enters the scan top-12, so
// dead AES rows froze open forever and junk closed rows kept grading.
// The sweep (called from the Sol exit monitors) force-closes open AES
// rows past max-hold — fresh by-mint price when there is one, honest
// dead_no_prints total-loss stamp when there is not — and quarantines
// already-closed junk rows (NULL result) so mastery/context exclude them.
const _aesSweepAt = new Map<number, number>();
export async function resolveSolAesSweep(
  userId: number,
  fetchPrices: (mints: string[]) => Promise<Record<string, number>>,
): Promise<number> {
  if (!allEngineStrategiesOn() || !solAesQuarantineOn()) return 0;
  const last = _aesSweepAt.get(userId) || 0;
  if (Date.now() - last < 10 * 60_000) return 0;
  _aesSweepAt.set(userId, Date.now());
  let closed = 0;
  try {
    const { ensureSolShadowContextTable } = await import('./sol-shadow-stats');
    await ensureSolShadowContextTable();
    // Junk already in the book (e.g. the +453,068% row): null the result,
    // stamp the quarantine. AES rows only — native rows are untouched.
    await pool.query(
      `UPDATE sol_shadow_context
          SET gross_pct=NULL, net_pct=NULL, r_multiple=NULL, peak_gain_pct=NULL,
              exit_reason='aes_junk_quarantine'
        WHERE user_id=$1 AND position_id LIKE 'aes\_%' AND closed_at IS NOT NULL
          AND (gross_pct > 1000 OR gross_pct < -100 OR net_pct > 1000 OR net_pct < -101)`,
      [userId]).catch(() => {});
    const { rows } = await pool.query(
      `SELECT position_id, strategy_id, symbol, mint, entry_price, sl_pct, target_pct, cost_pct, size_sol, opened_at
         FROM sol_shadow_context
        WHERE user_id=$1 AND position_id LIKE 'aes\_%' AND closed_at IS NULL
          AND opened_at <= now() - ($2 || ' hours')::interval
        LIMIT 200`,
      [userId, String(MAX_HOLD_HOURS())]);
    if (!rows.length) return 0;
    const mints = Array.from(new Set(rows.map((r: any) => r.mint).filter(Boolean)));
    const prices = mints.length ? await fetchPrices(mints).catch(() => ({} as Record<string, number>)) : {};
    for (const r of rows) {
      const entry = Number(r.entry_price);
      if (!(entry > 0)) { await closeSolAesRow(userId, r, 'aes_junk_quarantine', null); closed++; continue; }
      const price = r.mint ? prices[r.mint] : undefined;
      if (price && price > 0) {
        const gross = ((price - entry) / entry) * 100;
        await closeSolAesRow(userId, r, gross <= -90 ? 'dead_liquidity_crash' : 'aes_time', gross);
      } else {
        // Dead coin, no prints past max-hold: assumed total loss, stamped.
        await closeSolAesRow(userId, r, 'dead_no_prints', -100);
      }
      closed++;
    }
    if (closed) console.warn(`[all-engine-strategies] Sol AES sweep force-closed ${closed} dead/stale row(s) for user ${userId}`);
  } catch (e: any) {
    console.error('[all-engine-strategies] Sol AES sweep failed (non-fatal):', e?.message ?? e);
  }
  return closed;
}

/** Walk open event aes grades for a ref against the latest series price. */
export async function resolveEventAesRows(engine: EngineId, userId: number, symbol: string, price: number, seriesKind?: SeriesKind): Promise<number> {
  if (!allEngineStrategiesOn() || !(price > 0)) return 0;
  let closed = 0;
  try {
    await ensurePredictionGrades();
    const { rows } = await pool.query(
      `SELECT id, direction, entry_price, context, created_at, resolve_after FROM prediction_grades
        WHERE user_id=$1 AND kind='all_engine_strategy' AND ref=$2 AND resolved_at IS NULL
          AND ($3::text IS NULL OR context->>'seriesKind' = $3)`,
      [userId, `${engine}:${symbol}`, seriesKind ?? null]);
    for (const r of rows) {
      const entry = Number(r.entry_price);
      const ctx = r.context || {};
      const sl = Number(ctx.sl), tp = Number(ctx.tp);
      if (!(entry > 0) || !(sl > 0) || !(tp > 0)) continue;
      const buy = r.direction === 'BUY';
      const risk = Math.abs(entry - sl);
      let outcome: string | null = null, rMult: number | null = null;
      if (buy ? price <= sl : price >= sl) { outcome = 'loss'; rMult = -1; }
      else if (buy ? price >= tp : price <= tp) { outcome = 'win'; rMult = Math.abs(tp - entry) / risk; }
      else if (r.resolve_after && Date.now() >= new Date(r.resolve_after).getTime()) {
        const signed = buy ? price - entry : entry - price;
        rMult = risk > 0 ? signed / risk : 0;
        outcome = rMult > 0 ? 'win' : rMult < 0 ? 'loss' : 'flat';
      }
      if (!outcome) continue;
      const upd = await pool.query(
        `UPDATE prediction_grades SET resolved_at=now(), outcome=$2, r_multiple=$3 WHERE id=$1 AND resolved_at IS NULL`,
        [r.id, outcome, rMult == null ? null : Math.round(rMult * 100) / 100]);
      if (upd.rowCount) closed++;
    }
  } catch { /* fail-soft */ }
  return closed;
}

// ── the hook every engine calls ──────────────────────────────────────────────
/**
 * Evaluate this engine's MISSING canonical strategies on the supplied
 * series and open shadow rows for the strongest signals (caps + dedupe).
 * Fire-and-forget safe: never throws into an engine cycle, never orders.
 */
export async function runAllEngineShadowHook(input: AllEngineHookInput): Promise<{ opened: number; signals: number }> {
  const none = { opened: 0, signals: 0 };
  try {
    if (!allEngineStrategiesOn()) return none;
    if (!aesShouldRun(input.engine, input.userId, input.symbol)) return none;
    _lastRun.set(`${input.engine}|${input.userId}|${input.symbol}`, Date.now());
    if (input.candles.length < 35) return none;

    const missing = missingStrategiesFor(input.engine);
    let signals = evaluateStrategies(missing, input.candles, input.context ?? {});
    // Sol spot is long-only: a SELL read is information, never a shadow short.
    if (input.engine === 'sol') signals = signals.filter((s) => s.direction === 'BUY');
    if (!signals.length) return { opened: 0, signals: 0 };

    solMintHint = input.engine === 'sol' ? (input.extra?.mint ?? null) : null;
    const rows = await bookRows(input.engine, input.userId, input.symbol);
    solMintHint = null;
    // AES quarantine (queue 3, Sol): the lane bypassed #217 mechanics —
    // no mint identity, scan-price entries, per-strategy dedupe stacking
    // clones beside native rows. Same rules as native now: mint required,
    // fresh reference price required, one open per coin across the whole
    // book (native + AES), liquidity floor. Kill: SOL_AES_QUARANTINE=off.
    if (input.engine === 'sol' && solAesQuarantineOn()) {
      const mint = input.extra?.mint;
      const refPrice = Number(input.extra?.refPrice);
      const liq = Number(input.extra?.liquidityUsd);
      const lastClose = input.candles[input.candles.length - 1]?.c;
      const minLiq = num('SOL_AES_MIN_LIQUIDITY_USD', 10_000);
      if (!mint || !(refPrice > 0) || !(lastClose > 0)
          || !solEntryPriceFresh(lastClose, refPrice)
          || !(liq >= minLiq)) return { opened: 0, signals: signals.length };
      const coinOpen = rows.some((r) => r.open && (r.mint === mint || r.symbol === input.symbol));
      if (coinOpen) return { opened: 0, signals: signals.length };
    }
    const now = Date.now();
    let opened = 0;
    for (const s of signals) {
      if (opened >= MAX_PER_SYMBOL_CYCLE()) break;
      if (windowCapHit(input.engine, input.userId)) break;
      const dirLabel = input.engine === 'kalshi_perp' || input.engine === 'crypto' || input.engine === 'sol'
        ? (s.direction === 'BUY' ? 'long' : input.engine === 'crypto' ? 'hypothetical_short' : 'short')
        : s.direction;
      if (aesDedupeVerdict(rows, s.strategy, dirLabel, now, COOLDOWN_MS())) continue;
      const id = await insertShadowRow(input, s).catch((e: any) => {
        console.error(`[all-engine-strategies] ${input.engine} ${s.strategy} insert failed (non-fatal):`, e?.message ?? e);
        return null;
      });
      if (id == null) continue;
      rows.push({ strategy: s.strategy, direction: dirLabel, open: true, closedAtMs: null });
      noteWindowOpen(input.engine, input.userId);
      opened++;
      // Win-Mind grading lane for this engine — same grade book as native.
      const atrPct = (s.atr / s.entry) * 100;
      const regime = classifyRegime({
        h1Trend: s.direction === 'BUY' ? 'BULLISH' : 'BEARISH', atrPct,
      });
      const family = strategyFamily(s.strategy);
      stampWinMind({
        lane: WIN_MIND_LANE[input.engine], userId: input.userId,
        tradeRef: input.engine === 'sol' ? String(id)
          : input.engine === 'crypto' ? `cryptoshadow:${id}`
          : input.engine === 'fx' || input.engine === 'kalshi_perp' ? id
          : `aes:${input.engine}:${id}`,
        strategy: s.strategy, regime, family,
        regimeWouldBlock: regimeWouldBlock(family, regime),
        confluence: Math.min(4, 1 + signals.filter((o) => o.direction === s.direction).length - 1),
        confluenceLegs: { signal: true, series: true, agreeing: signals.filter((o) => o.direction === s.direction).length >= 2 },
        expectancyBucket: `${input.engine}|${input.seriesKind}`,
      });
    }
    if (opened > 0) {
      console.log(`[all-engine-strategies] ${input.engine} ${input.symbol}: opened ${opened} shadow (${signals.slice(0, opened).map((s) => s.strategy).join(', ')}) via ${input.seriesKind}`);
    }
    return { opened, signals: signals.length };
  } catch (e: any) {
    console.error('[all-engine-strategies] hook failed (non-fatal):', e?.message ?? e);
    return none;
  }
}

// ── Brain Monitor strategy × engine matrix ───────────────────────────────────
export interface MatrixCellCount {
  engine: EngineId; strategy: string; status: 'existing' | 'new_shadow';
  adaptation: string; open: number; closed: number; wins: number;
  winRate: number | null; avgR: number | null;
}

async function countsByStrategy(sql: string, userId: number): Promise<Map<string, { open: number; closed: number; wins: number; avgR: number | null }>> {
  const map = new Map<string, { open: number; closed: number; wins: number; rSum: number; rN: number }>();
  try {
    const { rows } = await pool.query(sql, [userId]);
    for (const r of rows) {
      const id = canonicalStrategyId(String(r.strategy));
      if (!id) continue;
      const cur = map.get(id) || { open: 0, closed: 0, wins: 0, rSum: 0, rN: 0 };
      cur.open += Number(r.open_n) || 0;
      cur.closed += Number(r.closed_n) || 0;
      cur.wins += Number(r.wins) || 0;
      if (r.avg_r != null && Number(r.closed_n) > 0) { cur.rSum += Number(r.avg_r) * Number(r.closed_n); cur.rN += Number(r.closed_n); }
      map.set(id, cur);
    }
  } catch { /* table may not exist yet — honest zeros */ }
  const out = new Map<string, { open: number; closed: number; wins: number; avgR: number | null }>();
  map.forEach((v, k) => out.set(k, { open: v.open, closed: v.closed, wins: v.wins, avgR: v.rN ? v.rSum / v.rN : null }));
  return out;
}

/** Strategy × engine matrix with live shadow counts per cell. */
export async function getStrategyEngineMatrix(userId: number): Promise<{
  on: boolean; generatedAt: string; engines: Array<{ id: EngineId; label: string }>;
  strategies: Array<{ id: string; label: string; family: string }>;
  cells: MatrixCellCount[]; note: string;
}> {
  const [fx, perp, crypto, sol, event] = await Promise.all([
    countsByStrategy(`SELECT source AS strategy,
        count(*) FILTER (WHERE status='open')::int AS open_n,
        count(*) FILTER (WHERE status IN ('win','loss'))::int AS closed_n,
        count(*) FILTER (WHERE status='win')::int AS wins,
        avg(r_multiple) FILTER (WHERE status IN ('win','loss')) AS avg_r
      FROM brain_shadow_trades WHERE user_id=$1 GROUP BY source`, userId),
    countsByStrategy(`SELECT strategy,
        count(*) FILTER (WHERE status='open')::int AS open_n,
        count(*) FILTER (WHERE status='closed' AND r_multiple IS NOT NULL)::int AS closed_n,
        count(*) FILTER (WHERE status='closed' AND r_multiple > 0)::int AS wins,
        avg(r_multiple) FILTER (WHERE status='closed') AS avg_r
      FROM kalshi_perp_shadow_trades WHERE user_id=$1 AND variant_id IS NULL GROUP BY strategy`, userId),
    countsByStrategy(`SELECT strategy,
        count(*) FILTER (WHERE status='open')::int AS open_n,
        count(*) FILTER (WHERE status='closed' AND r_multiple IS NOT NULL)::int AS closed_n,
        count(*) FILTER (WHERE status='closed' AND r_multiple > 0)::int AS wins,
        avg(r_multiple) FILTER (WHERE status='closed') AS avg_r
      FROM crypto_shadow_trades WHERE user_id=$1 GROUP BY strategy`, userId),
    countsByStrategy(`SELECT strategy_id AS strategy,
        count(*) FILTER (WHERE closed_at IS NULL)::int AS open_n,
        count(*) FILTER (WHERE closed_at IS NOT NULL AND net_pct IS NOT NULL)::int AS closed_n,
        count(*) FILTER (WHERE net_pct > 0)::int AS wins,
        avg(CASE WHEN sl_pct > 0 THEN net_pct / sl_pct END) FILTER (WHERE closed_at IS NOT NULL) AS avg_r
      FROM sol_shadow_context WHERE user_id=$1 GROUP BY strategy_id`, userId),
    (async () => {
      // Event books share prediction_grades; split by stamped engine.
      const per = new Map<EngineId, Map<string, { open: number; closed: number; wins: number; avgR: number | null }>>();
      for (const eng of ['kalshi_event', 'polymarket'] as EngineId[]) {
        per.set(eng, await countsByStrategy(`SELECT strategy,
            count(*) FILTER (WHERE resolved_at IS NULL)::int AS open_n,
            count(*) FILTER (WHERE resolved_at IS NOT NULL AND r_multiple IS NOT NULL)::int AS closed_n,
            count(*) FILTER (WHERE outcome='win')::int AS wins,
            avg(r_multiple) FILTER (WHERE resolved_at IS NOT NULL) AS avg_r
          FROM prediction_grades WHERE user_id=$1 AND kind='all_engine_strategy' AND ref LIKE '${eng}:%' GROUP BY strategy`, userId));
      }
      return per;
    })(),
  ]);
  const byEngine: Record<EngineId, Map<string, { open: number; closed: number; wins: number; avgR: number | null }>> = {
    fx, kalshi_perp: perp, crypto, sol,
    kalshi_event: event.get('kalshi_event')!, polymarket: event.get('polymarket')!,
  };
  const cells: MatrixCellCount[] = registryMatrix().map((cell) => {
    const c = byEngine[cell.engine].get(cell.strategy);
    const closed = c?.closed ?? 0;
    return {
      ...cell,
      open: c?.open ?? 0, closed, wins: c?.wins ?? 0,
      winRate: closed ? (c!.wins / closed) : null,
      avgR: c?.avgR ?? null,
    };
  });
  return {
    on: allEngineStrategiesOn(),
    generatedAt: new Date().toISOString(),
    engines: ENGINE_IDS.map((id) => ({ id, label: ENGINE_LABELS[id] })),
    strategies: STRATEGY_REGISTRY.map((s) => ({ id: s.id, label: s.label, family: s.family })),
    cells,
    note: 'E = runner already existed on that engine · N = new shadow-first runner from the all-engines build. Counts are that engine\'s shadow book (existing + new rows share the book). Nothing here is live — promotion still needs mastery + your tap.',
  };
}
