// trade-stats.ts — ONE definition of "today / this week" trade statistics,
// shared by every surface that reports closed-trade results:
//   GET  /api/trade-performance
//   GET  /api/mt5/daily-summary
//   GET  /api/platform-monitors
//   GET  /api/trade-review/today
//   POST /api/weekly-strategy/update-progress
//
// Before this module each endpoint computed its own numbers: different day
// boundaries (server-local midnight vs UTC midnight — neither of them the
// user's America/Chicago day), different data sources (DB-only vs DB + the
// in-memory MT5 EA closed-trades cache), a closedAt requirement on some
// surfaces but not others, row limits of 500 vs 5000, three different ways of
// folding floating (open-position) P&L into "today", different win-rate
// denominators, and a scope bug in platform-monitors whose "MT5" bucket
// included tradelocker_auto + dxtrade rows while its TradeLocker rows missed
// tradelocker_auto entirely. The same day therefore showed different P&L on
// different pages (live proof, Nov 30 2026: dashboard today +$152.12 vs
// weekly-strategy +$159.94 — the difference was one open trade's −$7.82
// floating P&L, counted on one page and not the other).
//
// THE shared semantics (the only ones, from here on):
//   Day window   — the America/Chicago calendar day (Intl-based, no deps).
//   Week window  — the FX trading week: most recent Sunday 21:00 UTC
//                  (identical to routes.ts tradingWeekStartUTC / getWeekStart).
//   Rows         — ai_trade_results closed rows (result set, not PENDING),
//                  close time = closedAt || createdAt, limit 5000, MERGED with
//                  the in-memory MT5 EA closed-trades cache, deduped by ticket
//                  (the merge daily-summary / update-progress already did).
//   Scopes       — TradeLocker bucket = sources {tradelocker,
//                  tradelocker_auto, dxtrade}; MT5 bucket = everything except
//                  {tradelocker, tradelocker_auto, dxtrade, kalshi,
//                  polymarket, solana}; ALL = every row.
//   Summary      — realized P&L from closed rows ONLY. Win rate =
//                  wins / (wins + losses) with flats EXCLUDED (the convention
//                  /api/trade-performance already used). Floating/unrealized
//                  P&L is computed by callers from open positions and returned
//                  as its own field — it is NEVER added into a realized /
//                  today / week / goal figure produced from this module.
//
// Kill switch: UNIFIED_TRADE_STATS=off → each converted endpoint falls back
// to its legacy inline computation (kept behind the flag in routes.ts).
import { storage } from '../storage';

export function unifiedTradeStatsEnabled(): boolean {
  return process.env.UNIFIED_TRADE_STATS !== 'off';
}

// ── Week window ─────────────────────────────────────────────────────────────
/**
 * Start of the current FX trading week: the most recent Sunday 21:00 UTC
 * (the market open). Byte-for-byte the same convention as routes.ts
 * tradingWeekStartUTC() / getWeekStart() — reused here so the converted
 * endpoints share one implementation; routes.ts keeps its own copy for its
 * many non-stats call sites.
 */
export function tradingWeekStartUTC(now: Date = new Date()): Date {
  const d = new Date(now);
  d.setUTCHours(21, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() - d.getUTCDay()); // this week's Sunday 21:00
  if (d > now) d.setUTCDate(d.getUTCDate() - 7); // before Sunday's open → last week's
  return d;
}

// ── Chicago day window ──────────────────────────────────────────────────────
const CHICAGO_TZ = 'America/Chicago';
const _chicagoFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: CHICAGO_TZ,
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit',
  hourCycle: 'h23',
});

function _chicagoParts(ms: number): { year: number; month: number; day: number; hour: number; minute: number; second: number } {
  const parts = _chicagoFmt.formatToParts(new Date(ms));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
  return {
    year: get('year'), month: get('month'), day: get('day'),
    hour: get('hour') % 24, minute: get('minute'), second: get('second'),
  };
}

/** Offset (Chicago local − UTC) in ms at the given UTC instant. */
function _chicagoOffsetMs(utcMs: number): number {
  const p = _chicagoParts(utcMs);
  const asUTC = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUTC - Math.floor(utcMs / 1000) * 1000;
}

/** UTC instant of Chicago local midnight (00:00) on the Chicago date y-m-d. */
function _chicagoMidnightUtcMs(year: number, month: number, day: number): number {
  const guess = Date.UTC(year, month - 1, day, 0, 0, 0);
  let start = guess - _chicagoOffsetMs(guess);
  // One refinement pass: the offset at the resolved instant can differ from
  // the offset at the naive guess across a DST transition.
  const refined = guess - _chicagoOffsetMs(start);
  if (refined !== start) start = refined;
  return start;
}

export interface ChicagoDayWindow {
  /** UTC instant of Chicago midnight at the start of the day. */
  start: Date;
  /** UTC instant of Chicago midnight at the start of the NEXT Chicago day. */
  end: Date;
  /** The Chicago calendar date, 'YYYY-MM-DD'. */
  dateStr: string;
}

/** The America/Chicago calendar day containing `ts` (default: now). */
export function chicagoDayWindow(ts: Date = new Date()): ChicagoDayWindow {
  const p = _chicagoParts(ts.getTime());
  const startMs = _chicagoMidnightUtcMs(p.year, p.month, p.day);
  const next = new Date(Date.UTC(p.year, p.month - 1, p.day) + 86_400_000);
  const endMs = _chicagoMidnightUtcMs(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
  const mm = String(p.month).padStart(2, '0');
  const dd = String(p.day).padStart(2, '0');
  return { start: new Date(startMs), end: new Date(endMs), dateStr: `${p.year}-${mm}-${dd}` };
}

/** UTC instant of the start of the America/Chicago day containing `ts`. */
export function chicagoDayStart(ts: Date = new Date()): Date {
  return chicagoDayWindow(ts).start;
}

// ── Scope classification ────────────────────────────────────────────────────
// Mirrors /api/trade-performance's classification: TradeLocker auto-executed
// trades use source 'tradelocker_auto' (the bulk of prop-firm P&L) and
// DXtrade fills use 'dxtrade' — both are TradeLocker-side prop accounts,
// never MT5. Kalshi / Polymarket / Solana rows belong to neither FX bucket.
export type TradeBucket = 'mt5' | 'tradelocker' | 'other';

export const TRADELOCKER_SOURCES = new Set(['tradelocker', 'tradelocker_auto', 'dxtrade']);
export const NON_MT5_SOURCES = new Set(['tradelocker', 'tradelocker_auto', 'dxtrade', 'kalshi', 'polymarket', 'solana']);

export function classifyTradeBucket(source?: string | null): TradeBucket {
  const s = source || '';
  if (TRADELOCKER_SOURCES.has(s)) return 'tradelocker';
  if (NON_MT5_SOURCES.has(s)) return 'other';
  return 'mt5';
}

// ── Unified closed-trade rows ───────────────────────────────────────────────
export type TradeOutcome = 'WIN' | 'LOSS' | 'BREAKEVEN' | 'OTHER';

export interface UnifiedClosedTrade {
  /** Effective close time (DB: closedAt || createdAt; cache: closeTime || timestamp). */
  closeTimeMs: number;
  /** ISO form of closeTimeMs — also written into `closedAt` so legacy field reads keep working. */
  closedAt: string;
  /** Realized P&L (DB: profitLoss; cache: profit). */
  pnl: number;
  outcome: TradeOutcome;
  bucket: TradeBucket;
  source: string;
  symbol: string;
  ticket: string | null;
  connectionId: number | null;
  // All original row fields are spread onto the object as well (direction,
  // aiConfidence, stopLoss, entryPrice, exitPrice, lotSize, result, …).
  [key: string]: any;
}

function _outcomeOfDb(result: string): TradeOutcome {
  if (result === 'WIN') return 'WIN';
  if (result === 'LOSS') return 'LOSS';
  if (result === 'BREAKEVEN') return 'BREAKEVEN';
  return 'OTHER'; // e.g. CLOSED_UNKNOWN — closed, but not scoreable as W/L/flat
}

function _outcomeOfPnl(pnl: number): TradeOutcome {
  if (pnl > 0) return 'WIN';
  if (pnl < 0) return 'LOSS';
  return 'BREAKEVEN';
}

/**
 * Merge DB closed rows with the MT5 EA closed-trades cache into ONE row set —
 * the exact merge /api/mt5/daily-summary and /api/weekly-strategy/
 * update-progress already performed independently (DB rows win on ticket
 * collisions; cache rows fill the gaps the DB hasn't persisted yet).
 * Pure: no I/O, so check suites can exercise it directly.
 */
export function mergeUnifiedClosedTrades(dbRows: any[], cacheRows: any[]): UnifiedClosedTrade[] {
  const out: UnifiedClosedTrade[] = [];
  const dbTickets = new Set<string>();

  for (const t of dbRows || []) {
    if (!t || !t.result || t.result === 'PENDING') continue;
    const closeMs = new Date(t.closedAt || t.createdAt).getTime();
    if (!Number.isFinite(closeMs)) continue;
    if (t.mt5Ticket != null && t.mt5Ticket !== '') dbTickets.add(String(t.mt5Ticket));
    const pnl = t.profitLoss || 0;
    out.push({
      ...t,
      closeTimeMs: closeMs,
      closedAt: new Date(closeMs).toISOString(),
      pnl,
      profitLoss: pnl,
      outcome: _outcomeOfDb(t.result),
      bucket: classifyTradeBucket(t.source),
      source: t.source || '',
      symbol: t.symbol || '',
      ticket: t.mt5Ticket != null && t.mt5Ticket !== '' ? String(t.mt5Ticket) : null,
      connectionId: t.connectionId ?? null,
    });
  }

  for (const t of cacheRows || []) {
    if (!t) continue;
    const ticket = t.ticket != null && t.ticket !== '' ? String(t.ticket) : null;
    if (ticket && dbTickets.has(ticket)) continue; // DB row already carries this close
    const closeMs = new Date(t.closeTime || t.timestamp || 0).getTime();
    if (!Number.isFinite(closeMs) || closeMs <= 0) continue;
    const pnl = t.profit || 0;
    const outcome = _outcomeOfPnl(pnl);
    out.push({
      ...t,
      closeTimeMs: closeMs,
      closedAt: new Date(closeMs).toISOString(),
      createdAt: new Date(closeMs).toISOString(),
      pnl,
      profitLoss: pnl,
      result: outcome === 'OTHER' ? 'BREAKEVEN' : outcome,
      outcome,
      bucket: 'mt5' as TradeBucket,
      source: 'mt5_ea',
      symbol: t.symbol || '',
      ticket,
      connectionId: null,
    });
  }

  // Newest first — the order every consumer previously sorted to itself.
  out.sort((a, b) => b.closeTimeMs - a.closeTimeMs);
  return out;
}

/**
 * The one closed-trade loader: ai_trade_results (limit 5000) merged with the
 * in-memory MT5 EA closed-trades cache supplement, deduped by ticket.
 * Pass `dbRows` to reuse an already-fetched set instead of querying again.
 */
export async function loadUnifiedClosedTrades(userId: number, dbRows?: any[]): Promise<UnifiedClosedTrade[]> {
  const rows = dbRows ?? (await storage.getAiTradeResults(userId, 5000));
  const cacheRows: any[] = (global as any).mt5ClosedTrades?.[userId]?.trades || [];
  return mergeUnifiedClosedTrades(rows as any[], cacheRows);
}

// ── The one summarizer ──────────────────────────────────────────────────────
export interface UnifiedTradeSummary {
  trades: number;
  wins: number;
  losses: number;
  /** Explicit BREAKEVEN closes (incl. $0 cache closes). */
  breakeven: number;
  /** Closed rows that are none of WIN/LOSS/BREAKEVEN (e.g. CLOSED_UNKNOWN). */
  other: number;
  /** trades − wins − losses (breakeven + other) — the residual that makes the counts add up. */
  flat: number;
  /** Realized P&L from closed rows ONLY — never includes floating. */
  pnl: number;
  /** wins / (wins + losses), flats excluded; integer percent, 0 when nothing decided. */
  winRate: number;
}

export function summarizeUnified(rows: UnifiedClosedTrade[]): UnifiedTradeSummary {
  let wins = 0;
  let losses = 0;
  let breakeven = 0;
  let pnl = 0;
  for (const r of rows || []) {
    pnl += r.pnl || 0;
    if (r.outcome === 'WIN') wins++;
    else if (r.outcome === 'LOSS') losses++;
    else if (r.outcome === 'BREAKEVEN') breakeven++;
  }
  const trades = rows?.length || 0;
  const decided = wins + losses;
  return {
    trades,
    wins,
    losses,
    breakeven,
    other: trades - wins - losses - breakeven,
    flat: trades - wins - losses,
    pnl: Math.round(pnl * 100) / 100,
    winRate: decided > 0 ? Math.round((wins / decided) * 100) : 0,
  };
}

/** Rows whose effective close time falls in [startMs, endMs) (endMs optional). */
export function rowsInWindow(rows: UnifiedClosedTrade[], startMs: number, endMs?: number): UnifiedClosedTrade[] {
  return (rows || []).filter((r) => r.closeTimeMs >= startMs && (endMs === undefined || r.closeTimeMs < endMs));
}
