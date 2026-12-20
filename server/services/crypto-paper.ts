// ─────────────────────────────────────────────────────────────────────────────
// Crypto paper trading (DeFi / Base) — 2026-10-30.
//
// The crypto engine's FX-style "shadow" learning: with paper mode on, the FULL
// engine runs (scan, score, AI consensus, brain gate, safety gates, ATR stop
// sizing) and every entry it WOULD swap on-chain is recorded here at the live
// pool price instead. Nothing touches a wallet, no gas, no swaps.
//
// Each open paper trade is marked to the pool price every scan cycle and
// closes at its stop, its target, or after PAPER_MAX_HOURS. Round-trip costs
// (pool fee + slippage + price impact from pool liquidity + gas, both sides;
// paper-costs.ts) come off every result so the
// record is realistic for Base. Every close feeds the crypto brain
// (crypto_brain_outcomes source='paper'), so it learns per token / strategy /
// hour before any real money is used.
//
// Settings live in runtime_state ('crypto_paper', userId): { enabled,
// startBalance, walletAddress } — no schema change, no config allow-list.
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';
import { effectivePaperCap, paperCapDecision, paperCapBlockReason } from './defi-entry-truth';

export interface PaperSettings { enabled: boolean; startBalance: number; walletAddress?: string | null; startedAt?: number }
const DEFAULTS: PaperSettings = { enabled: false, startBalance: 1000 };
const PAPER_MAX_HOURS = () => Math.max(1, Number(process.env.CRYPTO_PAPER_MAX_HOURS ?? 72));

// ── Step 1 paper rules (2026-11-07) ─────────────────────────────────────────
// Paper is the "what live would do" record, so it only holds trades the live
// DeFi rail could actually take. Each rule has an env kill switch.

/** Legacy env-only paper cap (default 12). Since Dec 19 the cap comes from
 *  config maxOpenTrades via effectivePaperCap (defi-entry-truth.ts):
 *  min(config, env when set). This stays only as the
 *  DEFI_PAPER_CAP_FROM_CONFIG=off restore path. */
export const PAPER_MAX_OPEN = () => Math.max(1, Math.floor(Number(process.env.CRYPTO_PAPER_MAX_OPEN ?? 12)));

/** Time limit by the runner's timeframe: 5m/15m runners 24h, 1h runners 72h.
 *  CRYPTO_PAPER_MAX_HOURS still caps both. */
export function paperMaxHoursFor(strategy: string | null | undefined): number {
  const cap = PAPER_MAX_HOURS();
  const s = (strategy || '').toLowerCase();
  const slow = ['trend_following', 'structure', 'composite_autonomous', 'composite'];
  const h = slow.includes(s) ? Number(process.env.CRYPTO_PAPER_SLOW_HOURS ?? 72) : Number(process.env.CRYPTO_PAPER_FAST_HOURS ?? 24);
  return Math.max(1, Math.min(cap, h > 0 ? h : cap));
}

/** Shorts can't be executed on Base spot. Off unless CRYPTO_PAPER_SHORTS=on. */
export const paperShortsAllowed = () => process.env.CRYPTO_PAPER_SHORTS === 'on';

// Tokenized stocks / RWAs: their price follows NAV and stock hours, so 24/7
// momentum signals on them are noise. Matches equity tickers with the
// Backed/xStocks-style suffixes seen on Base (TSLAC, MUC, AAPLX…) plus named
// RWAs. CRYPTO_RWA_EXTRA adds symbols (comma list). CRYPTO_EXCLUDE_RWA=off disables.
const EQUITY_TICKERS = 'TSLA|AAPL|GOOGL|GOOG|MSFT|AMZN|META|NVDA|NFLX|AMD|INTC|MU|SNDK|SPCX|COIN|MSTR|HOOD|CRCL|PLTR|ORCL|AVGO|TSM|BABA|SPY|QQQ|IVV|VOO|GLD|SLV|IBIT|DIS|UBER|SHOP|PYPL|V|MA|JPM|BAC|GS|WMT|COST|KO|PEP|NKE|BRKB|LLY|UNH|XOM|CVX|ABNB|RDDT|ARM|SMCI';
const RWA_RE = new RegExp(`^(${EQUITY_TICKERS})(C|X|ON|B)$`, 'i');
const RWA_NAMED = new Set(['XAUG', 'XAUT', 'PAXG', 'ANTHROPIC', 'OPENAI', 'SPACEX', 'STRIPE', 'XAI', 'TBILL', 'USTB', 'OUSG', 'BUIDL']);
export function isTokenizedAsset(symbol: string): boolean {
  if (process.env.CRYPTO_EXCLUDE_RWA === 'off') return false;
  const s = (symbol || '').toUpperCase();
  const extra = (process.env.CRYPTO_RWA_EXTRA || '').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean);
  return RWA_RE.test(s) || RWA_NAMED.has(s) || extra.includes(s);
}

/** Underlying asset for dedupe (one open paper position per underlying). */
const UNDERLYING: Record<string, string> = {
  ETH: 'ETH', WETH: 'ETH', CBETH: 'ETH', WSTETH: 'ETH', STETH: 'ETH', RETH: 'ETH', WEETH: 'ETH', EZETH: 'ETH', SUPEROETHB: 'ETH',
  BTC: 'BTC', WBTC: 'BTC', CBBTC: 'BTC', TBTC: 'BTC', LBTC: 'BTC',
  SOL: 'SOL', CBSOL: 'SOL', WSOL: 'SOL',
  XRP: 'XRP', CBXRP: 'XRP',
  DOGE: 'DOGE', CBDOGE: 'DOGE', LTC: 'LTC', CBLTC: 'LTC', ADA: 'ADA', CBADA: 'ADA',
};
export function underlyingOf(symbol: string): string {
  const s = (symbol || '').toUpperCase();
  return UNDERLYING[s] ?? s;
}

let _ensured: Promise<void> | null = null;
export function ensurePaperTable(): Promise<void> {
  if (!_ensured) {
    _ensured = pool.query(`CREATE TABLE IF NOT EXISTS crypto_paper_trades (
      id serial PRIMARY KEY, user_id int NOT NULL, symbol text NOT NULL, chain text, token_address text, pool_address text,
      strategy text, score real, direction text NOT NULL DEFAULT 'long',
      entry_price double precision NOT NULL, stop_loss double precision NOT NULL, take_profit double precision NOT NULL,
      notional_usd double precision NOT NULL, cost_bps int NOT NULL DEFAULT 0, reasoning text,
      status text NOT NULL DEFAULT 'open', exit_price double precision, exit_reason text,
      return_pct double precision, r_multiple double precision, pnl_usd double precision,
      opened_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz)`)
      .then(() => pool.query(`CREATE INDEX IF NOT EXISTS crypto_paper_trades_user_status ON crypto_paper_trades (user_id, status)`))
      // Gross vs net (2026-11-06): return_pct stays NET of costs; these show the
      // raw price move, the dollar cost, and the pool liquidity the cost used.
      .then(() => pool.query(`ALTER TABLE crypto_paper_trades ADD COLUMN IF NOT EXISTS gross_return_pct double precision,
                                ADD COLUMN IF NOT EXISTS cost_usd double precision, ADD COLUMN IF NOT EXISTS liquidity_usd double precision`))
      .then(() => undefined)
      .catch((e) => { _ensured = null; throw e; });
  }
  return _ensured;
}

export async function getPaperSettings(userId: number): Promise<PaperSettings> {
  try {
    const { getRuntimeStateStrict } = await import('./runtime-state');
    const v = await getRuntimeStateStrict('crypto_paper', String(userId));
    return { ...DEFAULTS, ...(v || {}) };
  } catch {
    return { ...DEFAULTS }; // unreadable → paper off
  }
}

export async function savePaperSettings(userId: number, patch: Partial<PaperSettings>): Promise<PaperSettings> {
  const cur = await getPaperSettings(userId);
  const next: PaperSettings = {
    enabled: typeof patch.enabled === 'boolean' ? patch.enabled : cur.enabled,
    startBalance: Number(patch.startBalance) > 0 ? Math.min(1_000_000, Number(patch.startBalance)) : cur.startBalance,
    walletAddress: patch.walletAddress !== undefined ? patch.walletAddress : cur.walletAddress ?? null,
    startedAt: cur.startedAt ?? (patch.enabled ? Date.now() : undefined),
  };
  const { ensureRuntimeStateTable } = await import('./runtime-state');
  await ensureRuntimeStateTable();
  await pool.query(
    `INSERT INTO runtime_state (scope, key, value, updated_at) VALUES ('crypto_paper', $1, $2::jsonb, now())
     ON CONFLICT (scope, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [String(userId), JSON.stringify(next)],
  );
  return next;
}

export interface PaperCapBlockInfo { openCount: number; cap: number; shadowOpenCount: number | null }

/** Record a paper entry. Returns false (with a reason) when one is already open on this token.
 *  Cap (Dec 19): effective cap = min(config maxOpenTrades threaded by the
 *  caller, CRYPTO_PAPER_MAX_OPEN when set) — see effectivePaperCap. The
 *  count, dedupe, eviction decision and insert all run under a per-user
 *  advisory lock with a fresh recount of paper AND shadow opens, so two
 *  concurrent entries (main lane + ORB) can never both slip past the cap.
 *  Already over cap = hard block, stamped with open/cap in the reason and
 *  the structured fields. Kill: DEFI_PAPER_CAP_FROM_CONFIG=off. */
export async function openPaperTrade(t: {
  userId: number; symbol: string; chain: string; tokenAddress?: string | null; poolAddress?: string | null;
  strategy?: string | null; score?: number | null; entry: number; slPct: number; tpPct: number;
  notionalUsd: number; slippageBps: number; reasoning?: string | null;
  /** Pool liquidity at entry — drives the per-pool cost estimate (paper-costs.ts). */
  liquidityUsd?: number | null;
  /** 'long' (default) or 'short'. Shorts are PAPER-ONLY (DeFi spot on Base can't short) so the brain learns from falling markets too. */
  direction?: 'long' | 'short';
  /** Engine config maxOpenTrades — the paper cap source (Dec 19). Every
   *  caller must thread it (main lane + ORB); missing = schema default 3. */
  maxOpenTrades?: number | null;
}): Promise<{ ok: boolean; reason?: string; id?: number; capBlocked?: boolean; openCount?: number; cap?: number; shadowOpenCount?: number | null }> {
  await ensurePaperTable();
  const dir = t.direction === 'short' ? 'short' : 'long';
  if (dir === 'short' && !paperShortsAllowed()) return { ok: false, reason: 'short signal not recorded — Base spot is long-only (CRYPTO_PAPER_SHORTS=on to record)' };
  if (isTokenizedAsset(t.symbol)) return { ok: false, reason: 'tokenized stock / RWA excluded (CRYPTO_EXCLUDE_RWA)' };
  const stop = dir === 'short' ? t.entry * (1 + t.slPct / 100) : t.entry * (1 - t.slPct / 100);
  const target = dir === 'short' ? t.entry * (1 - t.tpPct / 100) : t.entry * (1 + t.tpPct / 100);
  // Round-trip cost from the pool's liquidity (fee tier + slippage + impact + gas,
  // both sides). Falls back to fee + half the slippage cap when liquidity is unknown.
  const { estimateCryptoRoundTripBps } = await import('./paper-costs');
  const costBps = estimateCryptoRoundTripBps({ notionalUsd: t.notionalUsd, liquidityUsd: t.liquidityUsd, slippageCapBps: Number(t.slippageBps) || 0 }).roundTripBps;
  // Queue 4 cost floor: SL >= 3x round-trip cost, always — it used to
  // switch off with CRYPTO_ATR_LEVELS, and 65.5bps costs ate the whole
  // paper gross (+0.01% gross -> -0.65% net). Kill: DEFI_COST_FLOOR=off.
  const { defiCostFloorOk, defiCostFloorMult } = await import('./defi-entry-truth');
  if (!defiCostFloorOk(t.slPct, costBps)) {
    return { ok: false, reason: `cost floor: stop ${t.slPct.toFixed(2)}% is under ${defiCostFloorMult()}x the ${(costBps / 100).toFixed(2)}% round-trip cost` };
  }
  const cap = effectivePaperCap(t.maxOpenTrades);
  const und = underlyingOf(t.symbol);
  // ── Cap claim under lock ────────────────────────────────────────────────
  // Recount AFTER taking the lock: the pre-lock count is exactly what raced
  // (main lane + ORB + a second process all seeing "2/3" and inserting).
  // Shadow opens are recounted in the same breath and stamped on a block —
  // the shadow lane keeps its own cap (CRYPTO_SHADOW_MAX_OPEN) and never
  // eats a paper slot, but a cap block must show both books, not go silent.
  const client = await pool.connect();
  let insertedId: number | undefined;
  let evicted: EvictedPaper | null = null;
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1, $2)', [918274100, t.userId]);
    const { rows: openRows } = await client.query(
      `SELECT id, symbol FROM crypto_paper_trades WHERE user_id=$1 AND status='open'`, [t.userId]);
    let shadowOpenCount: number | null = null;
    try {
      const reg = await client.query(`SELECT to_regclass('public.crypto_shadow_trades') AS t`);
      if (reg.rows[0]?.t) {
        const sc = await client.query(
          `SELECT count(*)::int AS n FROM crypto_shadow_trades WHERE user_id=$1 AND status='open'`, [t.userId]);
        shadowOpenCount = Number(sc.rows[0]?.n ?? 0);
      }
    } catch { shadowOpenCount = null; /* stamp is best-effort; cap still enforced */ }
    const same = openRows.find((r: any) => underlyingOf(r.symbol) === und);
    if (same) {
      await client.query('ROLLBACK');
      return { ok: false, reason: same.symbol.toUpperCase() === t.symbol.toUpperCase() ? 'already holding a paper position in this token' : `already holding ${same.symbol} (same underlying ${und})`, openCount: openRows.length, cap, shadowOpenCount };
    }
    const decision = paperCapDecision(openRows.length, cap);
    if (decision === 'block_over_cap') {
      await client.query('ROLLBACK');
      return { ok: false, capBlocked: true, openCount: openRows.length, cap, shadowOpenCount,
        reason: paperCapBlockReason({ openCount: openRows.length, cap, configMaxOpen: t.maxOpenTrades, envRaw: process.env.CRYPTO_PAPER_MAX_OPEN, shadowOpenCount, overCap: true }) };
    }
    if (decision === 'evict_then_allow') {
      evicted = await evictOldestFlat(t.userId, (sql, params) => client.query(sql, params));
      if (!evicted) {
        await client.query('ROLLBACK');
        return { ok: false, capBlocked: true, openCount: openRows.length, cap, shadowOpenCount,
          reason: paperCapBlockReason({ openCount: openRows.length, cap, configMaxOpen: t.maxOpenTrades, envRaw: process.env.CRYPTO_PAPER_MAX_OPEN, shadowOpenCount, overCap: false }) };
      }
    }
    const { rows } = await client.query(
      `INSERT INTO crypto_paper_trades (user_id, symbol, chain, token_address, pool_address, strategy, score, entry_price, stop_loss, take_profit, notional_usd, cost_bps, reasoning, direction, liquidity_usd)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
      [t.userId, t.symbol, t.chain, t.tokenAddress ?? null, t.poolAddress ?? null, t.strategy ?? null, t.score ?? null,
       t.entry, stop, target, t.notionalUsd, Math.max(1, Math.round(costBps)), (t.reasoning || '').slice(0, 2000), dir,
       t.liquidityUsd && t.liquidityUsd > 0 ? t.liquidityUsd : null],
    );
    insertedId = rows[0]?.id;
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
  // Brain outcome for an evicted trade records only after COMMIT — a rolled
  // back eviction must never teach the brain a close that did not happen.
  if (evicted) {
    try {
      const { recordCryptoBrainOutcome } = await import('./crypto-brain');
      await recordCryptoBrainOutcome({
        userId: t.userId, symbol: evicted.symbol, strategy: evicted.strategy || 'unknown',
        direction: evicted.short ? 'short' : 'long', entryConfidence: evicted.score ?? null,
        returnPct: evicted.net, holdingMinutes: evicted.holdingMinutes, exitReason: 'paper evicted',
        profitLoss: evicted.pnl, source: 'paper',
      });
    } catch { /* learning must never break the paper loop */ }
  }
  // Win-Mind stamp (Dec 14): crypto paper lane grades flow (was 0).
  if (insertedId != null) {
    try {
      const { stampWinMind, strategyFamily, spreadFlag } = await import('./win-mind');
      stampWinMind({
        lane: 'crypto', userId: t.userId, tradeRef: `crypto:${insertedId}`,
        strategy: t.strategy || 'crypto_paper', family: strategyFamily(t.strategy || ''),
        confluence: (t.score ?? 0) >= 85 ? 3 : (t.score ?? 0) >= 70 ? 2 : 1,
        confluenceLegs: { signal: true, score: (t.score ?? 0) >= 70 },
        spreadFlag: spreadFlag({ spreadBps: costBps, slPct: t.slPct, targetR: t.slPct > 0 ? t.tpPct / t.slPct : 2 }),
        expectancyBucket: dir,
      });
    } catch { /* grade never blocks paper */ }
  }
  return { ok: true, id: insertedId, cap };
}

/** Mark every open paper trade to the pool price; close at stop / target / time limit and teach the brain. */
export async function resolvePaperTrades(userId: number): Promise<number> {
  await ensurePaperTable();
  const { rows } = await pool.query(`SELECT * FROM crypto_paper_trades WHERE user_id=$1 AND status='open'`, [userId]);
  if (!rows.length) return 0;
  const { getDefiPrice } = await import('./defi-market-data');
  let closed = 0;
  for (const t of rows) {
    const px = t.pool_address ? await getDefiPrice(t.chain || 'base', t.pool_address).catch(() => null) : null;
    const ageH = (Date.now() - new Date(t.opened_at).getTime()) / 3_600_000;
    let exit: number | null = null, why = '';
    const short = t.direction === 'short';
    if (px != null && px > 0) {
      if (short ? px >= t.stop_loss : px <= t.stop_loss) { exit = t.stop_loss; why = 'stop'; }
      else if (short ? px <= t.take_profit : px >= t.take_profit) { exit = t.take_profit; why = 'target'; }
      else if (ageH >= paperMaxHoursFor(t.strategy)) { exit = px; why = 'time limit'; }
    } else if (ageH >= paperMaxHoursFor(t.strategy) + 24) {
      // Queue 4: no price a day past the limit = dead pool. Closing
      // "flat" taught the brain a fake 0%; book the honest terminal
      // (long -100% / short +100% gross, stamped dead_no_price).
      exit = 0; why = 'dead_no_price';
    }
    if (exit == null) continue;
    const gross = why === 'dead_no_price' ? (short ? 100 : -100)
      : ((short ? t.entry_price - exit : exit - t.entry_price) / t.entry_price) * 100;
    const net = gross - Number(t.cost_bps || 0) / 100;
    const riskPct = (Math.abs(t.entry_price - t.stop_loss) / t.entry_price) * 100;
    const r = riskPct > 0 ? net / riskPct : 0;
    const pnl = Number(t.notional_usd) * net / 100;
    const upd = await pool.query(
      `UPDATE crypto_paper_trades SET status='closed', exit_price=$2, exit_reason=$3, return_pct=$4, r_multiple=$5, pnl_usd=$6, closed_at=now(),
              gross_return_pct=$7, cost_usd=$8
        WHERE id=$1 AND status='open'`,
      [t.id, exit, why, net, r, pnl, gross, Number(t.notional_usd) * Number(t.cost_bps || 0) / 10_000],
    );
    if (!upd.rowCount) continue; // another process closed it
    closed++;
    try {
      const { recordCryptoBrainOutcome } = await import('./crypto-brain');
      await recordCryptoBrainOutcome({
        userId, symbol: t.symbol, strategy: t.strategy || 'unknown', direction: short ? 'short' : 'long', entryConfidence: t.score ?? null,
        returnPct: net, holdingMinutes: Math.round(ageH * 60), exitReason: `paper ${why}`, profitLoss: pnl, source: 'paper',
      });
    } catch { /* learning must never break the paper loop */ }
  }
  return closed;
}

interface EvictedPaper { symbol: string; strategy: string | null; score: number | null; short: boolean; net: number; pnl: number; holdingMinutes: number }

/** Free one slot: close the OLDEST open paper trade that is still "flat" —
 *  within half its stop distance of entry — at the pool price, exit reason
 *  'evicted'. Trades moving toward a stop or target are never evicted.
 *  Runs on the caller's query fn so the eviction commits (or rolls back)
 *  with the cap-claim transaction; the brain outcome is the caller's job,
 *  after COMMIT. Only ever called at exactly the cap — over cap is a hard
 *  block (paperCapDecision), never evict-and-insert staying over. */
async function evictOldestFlat(
  userId: number,
  q: (sql: string, params?: any[]) => Promise<any> = (sql, params) => pool.query(sql, params),
): Promise<EvictedPaper | null> {
  const { rows } = await q(`SELECT * FROM crypto_paper_trades WHERE user_id=$1 AND status='open' ORDER BY opened_at ASC`, [userId]);
  const { getDefiPrice } = await import('./defi-market-data');
  for (const t of rows) {
    const px = t.pool_address ? await getDefiPrice(t.chain || 'base', t.pool_address).catch(() => null) : null;
    if (!(px && px > 0)) continue;
    const stopDist = Math.abs(t.entry_price - t.stop_loss);
    if (!(stopDist > 0) || Math.abs(px - t.entry_price) > stopDist * 0.5) continue;
    const short = t.direction === 'short';
    const gross = ((short ? t.entry_price - px : px - t.entry_price) / t.entry_price) * 100;
    const net = gross - Number(t.cost_bps || 0) / 100;
    const riskPct = (stopDist / t.entry_price) * 100;
    const pnl = Number(t.notional_usd) * net / 100;
    const upd = await q(
      `UPDATE crypto_paper_trades SET status='closed', exit_price=$2, exit_reason='evicted', return_pct=$3, r_multiple=$4, pnl_usd=$5, closed_at=now(),
              gross_return_pct=$6, cost_usd=$7 WHERE id=$1 AND status='open'`,
      [t.id, px, net, riskPct > 0 ? net / riskPct : 0, pnl, gross, Number(t.notional_usd) * Number(t.cost_bps || 0) / 10_000]);
    if (!upd.rowCount) continue;
    return { symbol: t.symbol, strategy: t.strategy ?? null, score: t.score ?? null, short, net, pnl,
      holdingMinutes: Math.round((Date.now() - new Date(t.opened_at).getTime()) / 60000) };
  }
  return null;
}

/** Scorecard + readiness for the UI, using the same go-live bar as the FX shadow models. */
export async function paperSummary(userId: number): Promise<any> {
  await ensurePaperTable();
  const settings = await getPaperSettings(userId);
  const [{ rows: agg }, { rows: open }, { rows: recent }, { rows: byToken }, { rows: weeks }] = await Promise.all([
    pool.query(`SELECT count(*)::int n, count(*) FILTER (WHERE pnl_usd > 0)::int w, COALESCE(sum(pnl_usd),0)::float pnl,
                       COALESCE(avg(r_multiple),0)::float avg_r FROM crypto_paper_trades WHERE user_id=$1 AND status='closed'`, [userId]),
    pool.query(`SELECT id, symbol, direction, strategy, entry_price, stop_loss, take_profit, notional_usd, opened_at FROM crypto_paper_trades WHERE user_id=$1 AND status='open' ORDER BY opened_at DESC`, [userId]),
    pool.query(`SELECT id, symbol, direction, strategy, entry_price, exit_price, exit_reason, return_pct, r_multiple, pnl_usd, opened_at, closed_at FROM crypto_paper_trades WHERE user_id=$1 AND status='closed' ORDER BY closed_at DESC LIMIT 25`, [userId]),
    pool.query(`SELECT symbol, count(*)::int n, count(*) FILTER (WHERE pnl_usd > 0)::int w, COALESCE(sum(r_multiple),0)::float r
                  FROM crypto_paper_trades WHERE user_id=$1 AND status='closed' GROUP BY 1 ORDER BY 4 DESC`, [userId]),
    pool.query(`SELECT date_trunc('week', closed_at) wk, COALESCE(sum(r_multiple),0)::float r FROM crypto_paper_trades
                 WHERE user_id=$1 AND status='closed' AND closed_at >= date_trunc('week', now()) - interval '7 days' GROUP BY 1`, [userId]),
  ]);
  const a = agg[0] || { n: 0, w: 0, pnl: 0, avg_r: 0 };
  const winRate = a.n ? a.w / a.n : 0;
  const noLosingWeek = weeks.every((x: any) => Number(x.r) >= 0);
  const bar = { trades: 50, avgR: 0.2, winRate: 0.4 };
  const ready = a.n >= bar.trades && a.avg_r >= bar.avgR && winRate >= bar.winRate && noLosingWeek;
  return {
    settings,
    balance: settings.startBalance + Number(a.pnl || 0),
    stats: { trades: a.n, wins: a.w, winRate, avgR: a.avg_r, pnlUsd: a.pnl },
    readiness: { ready, bar, progressTrades: Math.min(1, a.n / bar.trades), noLosingWeek },
    open, recent,
    best: byToken.slice(0, 5), worst: byToken.slice(-5).reverse(),
  };
}


// ── Crypto ORB shadow (paper) — 2026-10-30 ──────────────────────────────────
// The FX engine's opening-range breakout applied to the busiest crypto hour,
// the New York open. Range = 13:30–13:45 UTC on 5m candles. After it, the
// first full-body 5m close beyond the range sets the direction; the entry is
// the RETEST of the broken level (price back within 25% of the range of it).
// Stop = other side of the range + 10% of the range; target = 2R. Long AND
// short (paper only). One ORB per token per day. Deterministic — no AI calls.
// Candles come from the scanner's shared 5m cache, so this adds little load.
const _orbLastRun = new Map<number, number>();
export async function runCryptoOrbShadow(
  userId: number,
  candidates: Array<{ symbol: string; poolAddress: string; address?: string; liquidityUsd?: number }>,
  chain: string, notionalUsd: number, slippageBps: number,
  // Dec 19: ORB used to bypass the config cap entirely (it never saw
  // maxOpenTrades). Thread it, and surface cap blocks to the caller for
  // stamping instead of swallowing them (ORB blocks were silent).
  opts?: { maxOpenTrades?: number | null; onCapBlock?: (info: PaperCapBlockInfo & { symbol: string; reason: string }) => void | Promise<void> },
): Promise<number> {
  if (process.env.CRYPTO_ORB_SHADOW === 'off') return 0;
  const now = new Date();
  const mins = now.getUTCHours() * 60 + now.getUTCMinutes();
  if (mins < 13 * 60 + 50 || mins > 20 * 60) return 0; // after the range completes, through the NY session
  if (Date.now() - (_orbLastRun.get(userId) || 0) < 5 * 60_000) return 0;
  _orbLastRun.set(userId, Date.now());
  await ensurePaperTable();
  const day0 = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const rStart = day0 + (13 * 60 + 30) * 60_000, rEnd = day0 + (13 * 60 + 45) * 60_000;
  const { getDefiCandles } = await import('./defi-market-data');
  let opened = 0;
  for (const c of candidates.slice(0, Number(process.env.CRYPTO_ORB_MAX_TOKENS ?? 6))) {
    if (!c.poolAddress) continue;
    try {
      const done = await pool.query(
        `SELECT 1 FROM crypto_paper_trades WHERE user_id=$1 AND symbol=$2 AND strategy='orb_breakout' AND opened_at >= to_timestamp($3/1000.0) LIMIT 1`,
        [userId, c.symbol, day0]);
      if (done.rows.length) continue;
      const bars = await getDefiCandles(chain, c.poolAddress, '5m', 100);
      const range = bars.filter((b) => b.t >= rStart && b.t < rEnd);
      if (range.length < 2) continue;
      const hi = Math.max(...range.map((b) => b.h)), lo = Math.min(...range.map((b) => b.l)), size = hi - lo;
      if (!(size > 0)) continue;
      const after = bars.filter((b) => b.t >= rEnd).slice(0, -1); // confirmed candles only
      let dir: 'long' | 'short' | null = null;
      for (const b of after) {
        if (Math.min(b.o, b.c) > hi) { dir = 'long'; break; }   // full body above the range
        if (Math.max(b.o, b.c) < lo) { dir = 'short'; break; }  // full body below the range
      }
      if (!dir) continue;
      const px = bars[bars.length - 1].c;
      const level = dir === 'long' ? hi : lo;
      if (Math.abs(px - level) > size * 0.25) continue;          // not at the retest
      if (dir === 'long' ? px < lo : px > hi) continue;          // breakout failed back through the range
      const stop = dir === 'long' ? lo - size * 0.1 : hi + size * 0.1;
      const slPct = (Math.abs(px - stop) / px) * 100;
      if (!(slPct > 0.05) || slPct > 15) continue;               // degenerate or absurd range
      const r = await openPaperTrade({
        userId, symbol: c.symbol, chain, tokenAddress: c.address ?? null, poolAddress: c.poolAddress,
        strategy: 'orb_breakout', score: null, entry: px, slPct, tpPct: slPct * 2, notionalUsd, slippageBps, liquidityUsd: c.liquidityUsd ?? null,
        reasoning: `ORB shadow: NY-open range ${lo}–${hi} (13:30–13:45 UTC), ${dir === 'long' ? 'breakout above' : 'breakdown below'} then retest of ${level}; stop beyond the range, 2R target.`,
        direction: dir, maxOpenTrades: opts?.maxOpenTrades ?? null,
      });
      if (r.ok) opened++;
      else if (r.capBlocked) {
        // Stamp once with open/cap, then stop: every remaining candidate
        // would hit the same cap — no candle fetches burned proving it.
        try { await opts?.onCapBlock?.({ symbol: c.symbol, reason: r.reason ?? 'paper cap block', openCount: r.openCount ?? 0, cap: r.cap ?? 0, shadowOpenCount: r.shadowOpenCount ?? null }); } catch { /* stamp never breaks ORB */ }
        break;
      }
    } catch { /* one token failing never stops the rest */ }
  }
  return opened;
}
