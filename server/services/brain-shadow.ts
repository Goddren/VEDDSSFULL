// Shadow outcomes for brain-blocked sessions.
//
// A brain session block (e.g. GBPUSD Asian 22% WR) stops new entries, so the
// session gets no new data and the block can never lift. While a pair is
// blocked we open a SHADOW trade (no order) and resolve it against real M15
// highs/lows. Resolved shadows are blended into the session win rate at reduced
// weight (BRAIN_SHADOW_WEIGHT, default 0.5) so a session whose blocked setups
// keep winning unblocks itself, and one that keeps losing stays blocked.
//
// One open shadow per user/symbol/direction. Stop = 1.5 × M15 ATR, target = 2R
// (or the AI decision's own SL/TP when a blocked decision supplies them). A bar
// that touches both levels counts as a loss. Unresolved after 24h = expired
// (not counted).

import { sessionForHour, sameSession } from '../utils/session';
import {
  winSideBrainOn, newExcursionState, observeExcursionCandle, withCloseCheckpoint,
  gradeSetup, favorMatchFor, type ExcursionState,
} from './win-side-brain';
import { computeLaneFavorBuckets, fxWinSideBucketsOf } from './win-side-lanes';
import { stampWinMind, strategyFamily } from './win-mind';

export interface ShadowBar { timestamp: number; high: number; low: number }

/** Typed FX brain block rules (Dec 14). The old wiring string-matched
 *  ' session only ' in the reason text, so hour/direction/news/cooldown/
 *  ATR/fx-brain-gate blocks NEVER opened a shadow — brain_shadow_trades
 *  sat at 0 rows while every other book had data. Callers now pass the
 *  rule itself; every rule shadows. */
export type FxBrainBlockRule =
  | 'session_block' | 'hour_block' | 'direction_bias' | 'news_block'
  | 'loss_cooldown' | 'atr_filter' | 'fx_brain_gate';
export const FX_SHADOW_RULES: ReadonlySet<string> = new Set([
  'session_block', 'hour_block', 'direction_bias', 'news_block',
  'loss_cooldown', 'atr_filter', 'fx_brain_gate',
]);
export function shouldShadowFxBlock(rule: string | null | undefined, enabled: boolean): boolean {
  return enabled && !!rule && FX_SHADOW_RULES.has(rule);
}

interface SessionStat { wins: number; losses: number }

let _tableReady = false;
let _statsAt = 0;
let _statsLoading = false;
// key: `${userId}|${SYMBOL}|${session}`
let _stats = new Map<string, SessionStat>();
// key: `${userId}|${SYMBOL}|${direction}` — avoid a DB round-trip per scan
const _openKeys = new Set<string>();
let _openKeysLoaded = false;

const STATS_TTL_MS = 10 * 60_000;
const EXPIRE_MS = 24 * 3_600_000;
const LOOKBACK_DAYS = 60;

const norm = (s: string) => String(s || '').toUpperCase().replace('/', '');

/** Exported for the all-engine strategies runner, which inserts its own
 *  shadow rows (source = canonical strategy) into this same book. */
export async function ensureBrainShadowTable(): Promise<void> { await ensureTable(); }

/** Register an externally-inserted open shadow so resolveShadows walks it
 *  in this process (the resolver early-returns on unknown symbol/direction). */
export function noteShadowOpen(userId: number, symbol: string, direction: string): void {
  _openKeys.add(`${userId}|${norm(symbol)}|${direction}`);
}

async function ensureTable(): Promise<any> {
  const { pool } = await import('../db');
  if (!_tableReady) {
    await pool.query(`CREATE TABLE IF NOT EXISTS brain_shadow_trades (
      id serial primary key, user_id int not null, symbol text not null, session text not null,
      direction text not null, entry real not null, stop_loss real not null, take_profit real not null,
      source text, reason text, status text not null default 'open', r_multiple real,
      created_at timestamptz default now(), resolved_at timestamptz)`);
    await pool.query(`CREATE INDEX IF NOT EXISTS brain_shadow_open ON brain_shadow_trades (user_id, symbol, status)`);
    // Win-Side Brain, all-lanes extension (2026-12-06, win-side-lanes.ts):
    // the excursion record + setup-grade stamp. The resolver walks real
    // M15 bars, so the peaks are exact; the bars carry high/low only
    // (no close), so path_r honestly carries just the terminal
    // checkpoint — recipes that need an intra-trade checkpoint (R4)
    // grade null on this lane rather than inventing a price.
    await pool.query(`ALTER TABLE brain_shadow_trades ADD COLUMN IF NOT EXISTS peak_gain_pct double precision`);
    await pool.query(`ALTER TABLE brain_shadow_trades ADD COLUMN IF NOT EXISTS peak_loss_pct double precision`);
    await pool.query(`ALTER TABLE brain_shadow_trades ADD COLUMN IF NOT EXISTS peak_gain_at_min double precision`);
    await pool.query(`ALTER TABLE brain_shadow_trades ADD COLUMN IF NOT EXISTS peak_loss_at_min double precision`);
    await pool.query(`ALTER TABLE brain_shadow_trades ADD COLUMN IF NOT EXISTS path_r jsonb`);
    await pool.query(`ALTER TABLE brain_shadow_trades ADD COLUMN IF NOT EXISTS setup_grade text`);
    await pool.query(`ALTER TABLE brain_shadow_trades ADD COLUMN IF NOT EXISTS grade_favor boolean`);
    await pool.query(`ALTER TABLE brain_shadow_trades ADD COLUMN IF NOT EXISTS block_rule text`);
    _tableReady = true;
  }
  if (!_openKeysLoaded) {
    const r = await pool.query(`SELECT user_id, symbol, direction FROM brain_shadow_trades WHERE status='open'`);
    for (const row of r.rows) _openKeys.add(`${row.user_id}|${norm(row.symbol)}|${row.direction}`);
    _openKeysLoaded = true;
  }
  return pool;
}

/** Open a shadow trade for a blocked session entry. Fire-and-forget. */
export function recordShadow(userId: number, p: {
  symbol: string; direction: 'BUY' | 'SELL'; entry: number; atr?: number;
  stopLoss?: number | null; takeProfit?: number | null; source: string; reason: string;
  rule?: FxBrainBlockRule | string | null;
}, onSkip?: (why: string) => void, onOpen?: (msg: string) => void): void {
  void (async () => {
    try {
      const sym = norm(p.symbol);
      const key = `${userId}|${sym}|${p.direction}`;
      const pool = await ensureTable();
      if (_openKeys.has(key)) return; // one open shadow per pair/direction — normal
      if (!(p.entry > 0)) { onSkip?.(`no entry price`); return; }
      const buy = p.direction === 'BUY';
      let sl = Number(p.stopLoss), tp = Number(p.takeProfit);
      const validSL = sl > 0 && (buy ? sl < p.entry : sl > p.entry);
      if (!validSL) {
        if (!(Number(p.atr) > 0)) { onSkip?.(`no ATR (got ${p.atr}) and no stop`); return; }
        const risk = 1.5 * Number(p.atr);
        sl = buy ? p.entry - risk : p.entry + risk;
      }
      const risk = Math.abs(p.entry - sl);
      const validTP = tp > 0 && (buy ? tp > p.entry : tp < p.entry);
      if (!validTP) tp = buy ? p.entry + 2 * risk : p.entry - 2 * risk;
      const session = sessionForHour(new Date().getUTCHours());
      // Win-Side Brain setup grade: this lane's candidates carry no AI
      // judge verdict and no watch plan, so the grade rests on the
      // FAVOR leg alone (the other legs are inactive, never counted
      // against the candidate). A record only — the shadow opens
      // exactly as before.
      let setupGrade: string | null = null;
      let gradeFavor: boolean | null = null;
      if (winSideBrainOn()) {
        const fav = await computeLaneFavorBuckets('fx', userId).catch(() => []);
        const legs = {
          favor: favorMatchFor(fav, p.source, fxWinSideBucketsOf({ session, direction: p.direction })),
          judge: false, plan: false,
        };
        setupGrade = gradeSetup(legs, { judge: false, plan: false });
        gradeFavor = legs.favor;
      }
      _openKeys.add(key);
      const inserted = await pool.query(
        `INSERT INTO brain_shadow_trades (user_id, symbol, session, direction, entry, stop_loss, take_profit, source, reason, setup_grade, grade_favor, block_rule)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
        [userId, sym, session, p.direction, p.entry, sl, tp, p.source, String(p.reason).slice(0, 300), setupGrade, gradeFavor, p.rule ?? null],
      ).catch((e: any) => { _openKeys.delete(key); throw e; });
      // Win-Mind grading for FX (brain-self-teaching build): same grade
      // book as Sol/Kalshi. This hook knows session + favor leg only —
      // regime/spread stay null rather than invented. Record-only.
      const fxTradeId = inserted?.rows?.[0]?.id;
      if (fxTradeId != null) {
        stampWinMind({
          lane: 'fx', userId, tradeRef: fxTradeId, strategy: p.source,
          family: strategyFamily(p.source),
          confluence: 1 + (gradeFavor ? 1 : 0),
          confluenceLegs: { signal: true, favor: gradeFavor, session: true },
          expectancyBucket: p.rule ? `${session}|${p.rule}` : session,
        });
      }
      onOpen?.(`${p.direction} @ ${p.entry} SL ${+sl.toFixed(5)} TP ${+tp.toFixed(5)} (${session})`);
    } catch (e: any) { onSkip?.(`error: ${String(e?.message || e).slice(0, 120)}`); /* never breaks trading */ }
  })();
}

/** Resolve open shadows for one symbol against confirmed M15 bars. Fire-and-forget. */
export function resolveShadows(userId: number, symbol: string, bars: ShadowBar[]): void {
  const sym = norm(symbol);
  if (!_openKeysLoaded) { void ensureTable().catch(() => {}); return; }
  if (!_openKeys.has(`${userId}|${sym}|BUY`) && !_openKeys.has(`${userId}|${sym}|SELL`)) return;
  void (async () => {
    try {
      const pool = await ensureTable();
      const r = await pool.query(
        `SELECT id, direction, entry, stop_loss, take_profit, created_at FROM brain_shadow_trades
         WHERE user_id=$1 AND symbol=$2 AND status='open'`, [userId, sym]);
      // Feeds can stamp bars in broker time (e.g. UTC+2), which makes OLD bars
      // look newer than the shadow (11-05: GBPUSD shadow "lost" 12s after opening).
      // If the newest bar is in the future, shift every bar back by whole hours;
      // and only score bars that have fully closed (open + 15m <= now).
      const _now = Date.now();
      const _last = bars.length ? Math.max(...bars.map(b => b.timestamp)) : 0;
      const _shift = _last > _now + 60_000 ? Math.round((_last - _now) / 3_600_000) * 3_600_000 : 0;
      const _bars = bars.map(b => ({ ...b, timestamp: b.timestamp - _shift })).filter(b => b.timestamp + 15 * 60_000 <= _now).sort((a,b)=>a.timestamp-b.timestamp); // bugscan: chronological walk, excursion stops at exit bar
      for (const s of r.rows) {
        const opened = new Date(s.created_at).getTime();
        const buy = s.direction === 'BUY';
        let outcome: 'win' | 'loss' | null = null;
        // Win-Side Brain excursion: fold each walked bar's extremes
        // into the peak record (exact from high/low). The bars carry
        // no close, so no intra-trade checkpoints are stamped — the
        // path gets its terminal checkpoint at resolution only.
        const wsOn = winSideBrainOn();
        const exc: ExcursionState = newExcursionState();
        // Bar timestamp = bar open; only bars that opened after the shadow count.
        for (const b of _bars) {
          if (!(b.timestamp >= opened)) continue; // bar opened at/after the shadow
          if (wsOn && s.entry > 0) {
            const atMin = (b.timestamp - opened) / 60000;
            const gainPct = buy ? (b.high - s.entry) / s.entry * 100 : (s.entry - b.low) / s.entry * 100;
            const advPct = buy ? (s.entry - b.low) / s.entry * 100 : (b.high - s.entry) / s.entry * 100;
            observeExcursionCandle(exc, { atMin, gainPct: Math.max(gainPct, 0), adversePct: Math.max(advPct, 0), closeR: null });
          }
          const hitSL = buy ? b.low <= s.stop_loss : b.high >= s.stop_loss;
          const hitTP = buy ? b.high >= s.take_profit : b.low <= s.take_profit;
          if (hitSL) { outcome = 'loss'; break; }   // both in one bar → loss
          if (hitTP) { outcome = 'win'; break; }
        }
        let status: string | null = outcome;
        if (!status && Date.now() - opened > EXPIRE_MS) status = 'expired';
        if (!status) continue;
        const rr = Math.abs(s.take_profit - s.entry) / (Math.abs(s.entry - s.stop_loss) || 1);
        const finalR = status === 'win' ? rr : status === 'loss' ? -1 : 0;
        await pool.query(
          `UPDATE brain_shadow_trades SET status=$1, r_multiple=$2, resolved_at=now(),
                  peak_gain_pct=$4, peak_loss_pct=$5, peak_gain_at_min=$6, peak_loss_at_min=$7, path_r=$8::jsonb
            WHERE id=$3 AND status='open'`,
          [status, finalR, s.id,
           wsOn ? exc.peakGainPct : null, wsOn ? exc.peakLossPct : null,
           wsOn ? exc.peakGainAtMin : null, wsOn ? exc.peakLossAtMin : null,
           wsOn ? JSON.stringify(withCloseCheckpoint(exc.pathR, finalR) ?? {}) : null]);
        // Multiple strategies can now hold open shadows on one pair/direction
        // (all-engine runner): keep the key while any row stays unresolved.
        if (!r.rows.some((o: any) => o.direction === s.direction && o.id !== s.id && !(o as any)._resolvedNow)) {
          _openKeys.delete(`${userId}|${sym}|${s.direction}`);
        }
        (s as any)._resolvedNow = true;
        _statsAt = 0; // refresh blended stats on next read
      }
    } catch (_) { /* non-fatal */ }
  })();
}

function refreshStats(): void {
  if (_statsLoading || Date.now() - _statsAt < STATS_TTL_MS) return;
  _statsLoading = true;
  void (async () => {
    try {
      const pool = await ensureTable();
      const r = await pool.query(
        `SELECT user_id, symbol, session, count(*) FILTER (WHERE status='win')::int w, count(*) FILTER (WHERE status='loss')::int l
         FROM brain_shadow_trades WHERE status IN ('win','loss') AND created_at > now() - interval '${LOOKBACK_DAYS} days'
         GROUP BY 1,2,3`);
      const m = new Map<string, SessionStat>();
      for (const row of r.rows) m.set(`${row.user_id}|${norm(row.symbol)}|${row.session}`, { wins: row.w, losses: row.l });
      _stats = m;
      _statsAt = Date.now();
    } catch (_) { /* keep previous stats */ }
    finally { _statsLoading = false; }
  })();
}

/** Resolved shadow wins/losses for a symbol+session (sync; refreshes in the background). */
export function getShadowSessionStat(userId: number, symbol: string, session: string): SessionStat | null {
  refreshStats();
  const sym = norm(symbol);
  let hit: SessionStat | null = null;
  _stats.forEach((v, k) => {
    const [u, s, sess] = k.split('|');
    if (Number(u) === userId && s === sym && sameSession(sess, session)) {
      hit = hit ? { wins: hit.wins + v.wins, losses: hit.losses + v.losses } : { ...v };
    }
  });
  return hit;
}

export const SHADOW_WEIGHT = () => {
  const w = Number(process.env.BRAIN_SHADOW_WEIGHT ?? 0.5);
  return Number.isFinite(w) && w >= 0 ? w : 0.5;
};
