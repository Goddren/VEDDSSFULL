// Sol engine self-learning brain — a faithful mirror of crypto-brain.ts.
// A derived model recomputed from the durable per-trade feature store
// (sol_brain_outcomes) after every close. Learns which tokens / strategies /
// hours actually win for THIS account and exposes bounded knobs the engine uses:
//   - solBrainSizeMultiplier() → scales entry sizing (Kelly-clamped)
//   - solBrainGate()           → hard-block of proven-losing setups (live-only)
// Reweight-and-size is always on (bounded, neutral until enough data); gating is
// wired on by default in the engine. The DB rows are the source of truth; the
// computed brain is a cache. Long-only (Sol is spot) — direction is always 'long'.

import { pool } from '../db';

const MIN_TRADES = 10;
const REFRESH_TTL_MS = 60 * 1000;

// ── Bad-price-era quarantine (2026-11-06) ────────────────────────────────────
// Before the 8dd6a74 fix, paper closes were priced from junk-pool scan prices
// (RAY marked $4.00 vs real ~$1.61) and booked impossible outcomes — RAY "hit
// TP" at +148% in 0.2 seconds. Those rows sit in sol_brain_outcomes forever:
// brain aggregates have no aging, so without this filter the brain would keep
// sizing and gating from wins that never happened. The signature of the
// artifact is an instant, huge move: held ≤1 minute with |return| ≥ 40%.
// Rows closed before the fixed deploy (started 2026-11-06 19:10 UTC) matching
// that signature are excluded from learning, the backfill skips them, and the
// same signature is rejected at write time so a future bad-price recurrence
// can never re-poison the store.
const BAD_PRICE_ERA_END = '2026-11-06 19:15:00';
const QUARANTINE_MAX_HOLD_MIN = 1;
const QUARANTINE_MIN_ABS_RETURN_PCT = 40;
// Tokens the junk-pool scan price is known to have mispriced (RAY $4.00 vs
// ~$1.61, mSOL 331.87 vs ~136.5). Their bad prints also landed hours into a
// hold (rows held 9-35h booked +142-148%), which the hold-time signature
// misses, so pre-fix ≥40% moves on these symbols are quarantined at ANY hold.
export const BAD_PRICE_SYMBOLS = ['RAY', 'mSOL'];
function isFakeWinSignature(holdingMinutes: number | null | undefined, returnPct: number | null | undefined): boolean {
  return holdingMinutes != null && holdingMinutes <= QUARANTINE_MAX_HOLD_MIN
    && returnPct != null && Math.abs(returnPct) >= QUARANTINE_MIN_ABS_RETURN_PCT;
}

// Lazy table guard — ensures the feature store exists even if the boot ensure
// (server/index.ts) has not run yet. Idempotent; runs at most once per process.
let _ensured = false;
async function ensureTable(): Promise<void> {
  if (_ensured) return;
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS "sol_brain_outcomes" (
        "id" serial PRIMARY KEY NOT NULL,
        "user_id" integer NOT NULL,
        "symbol" text NOT NULL,
        "strategy" text NOT NULL,
        "direction" text NOT NULL,
        "entry_confidence" double precision,
        "return_pct" double precision,
        "hour_utc" integer,
        "holding_minutes" integer,
        "exit_reason" text,
        "result" text NOT NULL,
        "profit_loss" double precision NOT NULL DEFAULT 0,
        "source" text NOT NULL DEFAULT 'live',
        "closed_at" timestamp DEFAULT now() NOT NULL,
        "created_at" timestamp DEFAULT now() NOT NULL
      );
      CREATE INDEX IF NOT EXISTS "idx_sol_brain_outcomes_user_symbol" ON "sol_brain_outcomes" ("user_id", "symbol");
    `);
    _ensured = true;
  } catch (err: any) {
    console.error('[sol-brain] ensureTable failed (non-fatal):', err?.message ?? err);
  }
}

interface Bucket { trades: number; wins: number; winRate: number; }
interface SymbolKnowledge {
  totalTrades: number; wins: number; losses: number; winRate: number;
  totalPnl: number; avgWin: number; avgLoss: number; riskReward: number;
  byStrategy: Record<string, Bucket>; byHour: Record<string, Bucket>;
  bestStrategy: string | null; recommendedSizeMultiplier: number;
}
export interface SolBrain {
  userId: number; lastLearned: string; totalTrades: number; overallWinRate: number; totalPnl: number;
  symbolKnowledge: Record<string, SymbolKnowledge>; insights: string[];
}

const _cache = new Map<number, { brain: SolBrain; at: number }>();

function bump(map: Record<string, Bucket>, key: string, win: boolean) {
  const s = (map[key] ??= { trades: 0, wins: 0, winRate: 0 });
  s.trades++; if (win) s.wins++; s.winRate = Math.round((s.wins / s.trades) * 100);
}
function sizeMult(winRate: number, rr: number, trades: number): number {
  if (trades < MIN_TRADES) return 1.0;
  const w = winRate / 100, r = rr > 0 ? rr : 1;
  const kelly = w - (1 - w) / r;
  return Math.max(0.25, Math.min(1.5, 1 + kelly));
}

/** One-time seed from sol_engine_positions closed rows when the store is empty.
 *  sol_engine_positions has no realized-pnl column — only close_pnl_pct (gain %) —
 *  so we use close_pnl_pct as the profit_loss proxy and direction='long'. It DOES
 *  carry strategy_id, so we seed the real strategy (falling back to 'unknown'). */
async function backfillIfEmpty(userId: number): Promise<void> {
  const { rows } = await pool.query(`SELECT count(*)::int n FROM sol_brain_outcomes WHERE user_id=$1`, [userId]);
  if (rows[0].n > 0) return;
  const { rows: trades } = await pool.query(
    `SELECT token_symbol, strategy_id, close_pnl_pct, opened_at, closed_at FROM sol_engine_positions
     WHERE user_id=$1 AND status='closed' AND close_pnl_pct IS NOT NULL ORDER BY closed_at DESC LIMIT 1000`, [userId]);
  if (!trades.length) return;
  for (const t of trades) {
    const pnl = Number(t.close_pnl_pct) || 0;
    // Quarantine: never seed the brain with bad-price-era artifacts (same
    // signature as the ledger view: <2-minute hold, ≥40% move, closed pre-fix).
    const openedMs = t.opened_at ? new Date(t.opened_at).getTime() : NaN;
    const closedMs = t.closed_at ? new Date(t.closed_at).getTime() : NaN;
    if (Number.isFinite(openedMs) && Number.isFinite(closedMs)
        && closedMs < Date.parse('2026-11-06T19:15:00Z')
        && Math.abs(pnl) >= QUARANTINE_MIN_ABS_RETURN_PCT
        && (closedMs - openedMs < 120_000 || BAD_PRICE_SYMBOLS.includes(t.token_symbol))) continue;
    const d = t.closed_at ? new Date(t.closed_at) : new Date();
    await pool.query(
      `INSERT INTO sol_brain_outcomes (user_id, symbol, strategy, direction, result, profit_loss, return_pct, hour_utc, source, closed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'backfill',$9)`,
      [userId, t.token_symbol || 'UNKNOWN', t.strategy_id || 'unknown', 'long', pnl > 0 ? 'WIN' : pnl < 0 ? 'LOSS' : 'BREAKEVEN', pnl, pnl, d.getUTCHours(), d]
    ).catch(() => {});
  }
}

export async function learnFromSolTrades(userId: number): Promise<SolBrain> {
  await ensureTable();
  await backfillIfEmpty(userId).catch(() => {});
  await backfillSolDeadBrainOutcomes(userId).catch(() => {});
  const { rows } = await pool.query(
    `SELECT symbol, strategy, direction, result, profit_loss, hour_utc FROM sol_brain_outcomes
     WHERE user_id=$1
       -- Queue 3 (Dec 18): shadow/AES closes are recorded below so the
       -- graded outcome exists, but they do NOT feed sizing/gating —
       -- gates and sizing stay exactly as they were. Shadow learning
       -- runs through sol_shadow_context stats + the shadow ledger.
       AND source NOT IN ('shadow', 'aes_shadow')
       -- return_pct, not profit_loss: profit_loss is in SOL (~0.09) and never reached 40.
       AND NOT (closed_at < TIMESTAMP '${BAD_PRICE_ERA_END}' AND abs(COALESCE(return_pct, 0)) >= ${QUARANTINE_MIN_ABS_RETURN_PCT}
                AND ((holding_minutes IS NOT NULL AND holding_minutes <= ${QUARANTINE_MAX_HOLD_MIN}) OR symbol = ANY($2::text[])))
     ORDER BY closed_at DESC LIMIT 2000`, [userId, BAD_PRICE_SYMBOLS]);

  const symbols: Record<string, SymbolKnowledge> = {};
  const winSum: Record<string, number> = {}, winN: Record<string, number> = {}, lossSum: Record<string, number> = {}, lossN: Record<string, number> = {};
  let totalWins = 0, totalDecided = 0, totalPnl = 0;
  for (const r of rows) {
    const sym = r.symbol || 'UNKNOWN';
    const k = (symbols[sym] ??= { totalTrades: 0, wins: 0, losses: 0, winRate: 0, totalPnl: 0, avgWin: 0, avgLoss: 0, riskReward: 0, byStrategy: {}, byHour: {}, bestStrategy: null, recommendedSizeMultiplier: 1.0 });
    const pnl = Number(r.profit_loss) || 0;
    const win = r.result === 'WIN', loss = r.result === 'LOSS';
    k.totalTrades++; k.totalPnl += pnl; totalPnl += pnl;
    if (win) { k.wins++; totalWins++; winSum[sym] = (winSum[sym] ?? 0) + pnl; winN[sym] = (winN[sym] ?? 0) + 1; }
    if (loss) { k.losses++; lossSum[sym] = (lossSum[sym] ?? 0) + Math.abs(pnl); lossN[sym] = (lossN[sym] ?? 0) + 1; }
    if (win || loss) totalDecided++;
    if (r.strategy) bump(k.byStrategy, r.strategy, win);
    if (r.hour_utc != null) bump(k.byHour, String(r.hour_utc), win);
  }
  for (const [sym, k] of Object.entries(symbols)) {
    const decided = k.wins + k.losses;
    k.winRate = decided ? Math.round((k.wins / decided) * 100) : 0;
    k.avgWin = winN[sym] ? winSum[sym] / winN[sym] : 0;
    k.avgLoss = lossN[sym] ? lossSum[sym] / lossN[sym] : 0;
    k.riskReward = k.avgLoss > 0 ? k.avgWin / k.avgLoss : (k.avgWin > 0 ? 2 : 1);
    k.recommendedSizeMultiplier = sizeMult(k.winRate, k.riskReward, decided);
    let best: string | null = null, bestWr = -1;
    for (const [s, b] of Object.entries(k.byStrategy)) if (b.trades >= 3 && b.winRate > bestWr) { best = s; bestWr = b.winRate; }
    k.bestStrategy = best;
  }
  const insights: string[] = [];
  for (const [sym, k] of Object.entries(symbols)) {
    if (k.wins + k.losses >= MIN_TRADES) insights.push(`${sym}: ${k.winRate}% WR over ${k.wins + k.losses} → sizing ×${k.recommendedSizeMultiplier}${k.bestStrategy ? `, best on ${k.bestStrategy}` : ''}.`);
    else insights.push(`${sym}: still learning (${k.wins + k.losses}/${MIN_TRADES}).`);
  }
  const brain: SolBrain = { userId, lastLearned: new Date().toISOString(), totalTrades: rows.length, overallWinRate: totalDecided ? Math.round((totalWins / totalDecided) * 100) : 0, totalPnl: Math.round(totalPnl * 100) / 100, symbolKnowledge: symbols, insights };
  _cache.set(userId, { brain, at: Date.now() });
  return brain;
}

export async function getOrRefreshSolBrain(userId: number, force = false): Promise<SolBrain> {
  const hit = _cache.get(userId);
  if (!force && hit && Date.now() - hit.at < REFRESH_TTL_MS) return hit.brain;
  return learnFromSolTrades(userId);
}

/** Size multiplier for a symbol (0.25–1.5, 1.0 neutral). Cache-only. */
export function solBrainSizeMultiplier(userId: number, symbol: string): number {
  const k = _cache.get(userId)?.brain?.symbolKnowledge[symbol];
  return k ? k.recommendedSizeMultiplier : 1.0;
}

/** Gating (hard-block): skip symbols/strategies/hours proven to lose. */
export function solBrainGate(userId: number, symbol: string, strategy?: string | null, hourUtc?: number | null): { blocked: boolean; reason: string } {
  const k = _cache.get(userId)?.brain?.symbolKnowledge[symbol];
  if (!k) return { blocked: false, reason: '' };
  const decided = k.wins + k.losses;
  if (decided >= 15 && k.winRate < 35) return { blocked: true, reason: `🧠 Sol brain: ${symbol} ${k.winRate}% WR over ${decided} — skipping symbol` };
  if (strategy) { const st = k.byStrategy[strategy]; if (st && st.trades >= 8 && st.winRate < 30) return { blocked: true, reason: `🧠 Sol brain: ${symbol}/${strategy} ${st.winRate}% WR over ${st.trades} — skipping` }; }
  if (hourUtc != null) { const h = k.byHour[String(hourUtc)]; if (h && h.trades >= 8 && h.winRate < 30) return { blocked: true, reason: `🧠 Sol brain: ${symbol} @ ${hourUtc}:00 UTC ${h.winRate}% WR over ${h.trades} — skipping this hour` }; }
  return { blocked: false, reason: '' };
}


/** Brain clamp (Dec 19): a watchdog terminal dead-coin close is honest —
 *  gross ~-99.9% minus modeled costs nets past -100% (WIN/ASSTRA netted
 *  about -101%), and the old impossible-return guard REJECTED it, so the
 *  exact dead-coin lesson never graded. Clamp terminal dead_* closes in
 *  [-110,-100) to -100 and record the LOSS. Anything else past -100, or
 *  deeper than -110 even terminal, is still junk and rejected.
 *  Kill switch SOL_BRAIN_CLAMP=off restores reject-all. */
export function solBrainClampOn(): boolean { return process.env.SOL_BRAIN_CLAMP !== 'off'; }
export function clampSolBrainReturn(returnPct: number | null | undefined, exitReason?: string | null):
  { ok: boolean; returnPct: number | null; clamped: boolean } {
  if (returnPct == null || !Number.isFinite(returnPct)) return { ok: true, returnPct: returnPct ?? null, clamped: false };
  if (returnPct > 1000) return { ok: false, returnPct, clamped: false };
  if (returnPct >= -100) return { ok: true, returnPct, clamped: false };
  const terminal = !!exitReason && (exitReason.startsWith('dead_') || exitReason === 'junk_print_terminal');
  if (solBrainClampOn() && terminal && returnPct >= -110) return { ok: true, returnPct: -100, clamped: true };
  return { ok: false, returnPct, clamped: false };
}

const _deadBackfillAt = new Map<number, number>();
/** One sweep per user per process (throttled hourly): grade terminal
 *  dead-coin closes the old guard rejected (net past -100, no brain row
 *  near the close) so WIN/ASSTRA-type lessons actually land. Dedupe by
 *  symbol+exit_reason+source with a brain row within a day of the close. */
export async function backfillSolDeadBrainOutcomes(userId: number): Promise<number> {
  if (!solBrainClampOn()) return 0;
  const last = _deadBackfillAt.get(userId) ?? 0;
  if (Date.now() - last < 3_600_000) return 0;
  _deadBackfillAt.set(userId, Date.now());
  try {
    const { rows } = await pool.query(
      `SELECT p.symbol, p.strategy_id, p.mode, p.size, p.close_pnl_pct, p.exit_reason, p.opened_at, p.closed_at
         FROM sol_engine_positions p
        WHERE p.user_id=$1 AND p.status='closed'
          AND p.exit_reason LIKE 'dead\_%'
          AND p.close_pnl_pct < -100 AND p.close_pnl_pct >= -110
          AND NOT EXISTS (
            SELECT 1 FROM sol_brain_outcomes b
             WHERE b.user_id=p.user_id AND b.symbol=p.symbol AND b.exit_reason=p.exit_reason
               AND b.source = CASE p.mode WHEN 'shadow' THEN 'shadow' WHEN 'paper' THEN 'paper' ELSE 'live' END
               AND p.closed_at IS NOT NULL
               AND abs(extract(epoch FROM (b.closed_at - p.closed_at::timestamptz))) < 86400)
        ORDER BY p.closed_at DESC LIMIT 50`, [userId]);
    let n = 0;
    for (const r of rows) {
      const openedMs = r.opened_at ? Date.parse(r.opened_at) : NaN;
      const closedMs = r.closed_at ? Date.parse(r.closed_at) : NaN;
      const holdMin = Number.isFinite(openedMs) && Number.isFinite(closedMs) ? Math.max(0, Math.round((closedMs - openedMs) / 60000)) : null;
      const size = Number(r.size) || 0;
      await pool.query(
        `INSERT INTO sol_brain_outcomes (user_id, symbol, strategy, direction, return_pct, hour_utc, holding_minutes, exit_reason, result, profit_loss, source, closed_at)
         VALUES ($1,$2,$3,'long',-100,$4,$5,$6,'LOSS',$7,$8,$9)`,
        [userId, r.symbol || 'UNKNOWN', r.strategy_id || 'unknown',
         Number.isFinite(closedMs) ? new Date(closedMs).getUTCHours() : new Date().getUTCHours(),
         holdMin, r.exit_reason, -Math.abs(size),
         r.mode === 'shadow' ? 'shadow' : r.mode === 'paper' ? 'paper' : 'live',
         Number.isFinite(closedMs) ? new Date(closedMs) : new Date()]);
      n++;
      console.log(`[sol-brain] backfilled clamped dead-coin lesson ${r.symbol} ${r.exit_reason} net ${r.close_pnl_pct}% -> -100% LOSS (${r.mode})`);
    }
    return n;
  } catch (err: any) {
    console.error('[sol-brain] dead-coin backfill failed (non-fatal):', err?.message ?? err);
    return 0;
  }
}

/** Record one closed trade into the feature store, then relearn. Long-only. */
export async function recordSolBrainOutcome(o: {
  userId: number; symbol: string; strategy: string; direction: string; entryConfidence?: number | null;
  returnPct?: number | null; holdingMinutes?: number | null; exitReason?: string | null; profitLoss: number;
  /** 'paper' for paper closes; 'shadow'/'aes_shadow' for graded shadow
   *  closes (queue 3 — recorded, excluded from sizing/gating above);
   *  default 'live'. */
  source?: 'live' | 'paper' | 'shadow' | 'aes_shadow';
}): Promise<void> {
  try {
    await ensureTable();
    // Final safety net: never persist a mathematically impossible return (a spot
    // long can't lose >100% or gain thousands of % between minute samples). A
    // corrupt price print that slips past the monitor's spike filter must not
    // poison the self-learning brain (the RAY +484,517% incident).
    const _clamp = clampSolBrainReturn(o.returnPct, o.exitReason);
    if (!_clamp.ok) {
      console.warn(`[sol-brain] rejected impossible return ${o.returnPct}% for ${o.symbol} — not recorded (bad price data)`);
      return;
    }
    if (_clamp.clamped) console.log(`[sol-brain] clamped terminal dead-coin net ${o.returnPct}% -> -100% for ${o.symbol} (${o.exitReason}) — lesson graded`);
    const returnPct = _clamp.returnPct;
    const profitLoss = _clamp.clamped && o.returnPct ? o.profitLoss * (-100 / o.returnPct) : o.profitLoss;
    // Quarantine signature: a ≤1-minute hold with a ≥40% return is the
    // bad-price artifact shape (RAY +148% in 0.2s), whatever the era — no real
    // pool moved like that between monitor samples, so the outcome teaches a
    // price move that never happened. Never recorded.
    if (isFakeWinSignature(o.holdingMinutes, o.returnPct)) {
      console.warn(`[sol-brain] rejected instant-huge outcome ${o.returnPct}% in ${o.holdingMinutes}min for ${o.symbol} — quarantined (bad-price signature)`);
      return;
    }
    await pool.query(
      `INSERT INTO sol_brain_outcomes (user_id, symbol, strategy, direction, entry_confidence, return_pct, hour_utc, holding_minutes, exit_reason, result, profit_loss, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [o.userId, o.symbol, o.strategy || 'unknown', o.direction || 'long', o.entryConfidence ?? null, returnPct ?? null,
       new Date().getUTCHours(), o.holdingMinutes ?? null, o.exitReason ?? null,
       profitLoss > 0 ? 'WIN' : profitLoss < 0 ? 'LOSS' : 'BREAKEVEN', profitLoss, o.source ?? 'live']
    );
    await learnFromSolTrades(o.userId);
  } catch (err: any) {
    console.error('[sol-brain] recordSolBrainOutcome failed (non-fatal):', err?.message ?? err);
  }
}
