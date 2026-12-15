// ── FX brain writer for DXtrade / MT5 closes (Dec 15 P1) ─────────────
// Only TradeLocker closes fed fx_brain_outcomes (42 rows, last Dec 11);
// DXtrade and MT5 closes resolved in ai_trade_results but never reached
// the brain, and attribution fields stayed blank. This writer is the
// shared path: direct calls from the DX sync + MT5 EA close handler,
// plus a backfill sweep that reconciles any closed ai_trade_results
// row (dxtrade / mt5_ea / mt5_copier) missing a brain row — so view-
// triggered syncs and closes across deploys are covered too.
// Learning only: no orders, gates, sizing, or live switches touched.
// Kill switch FX_BRAIN_WRITER=off.
import { pool } from '../db';

export const fxBrainWriterOn = () => process.env.FX_BRAIN_WRITER !== 'off';

/** Pure R math (check-pinned): signed by actual price move vs stop. */
export function fxRealisedRR(args: {
  entry: number | null; exit: number | null; stopLoss: number | null;
  direction: string; result: string;
}): number | null {
  const { entry, exit, stopLoss } = args;
  if (!entry || !exit || !stopLoss || Math.abs(entry - stopLoss) <= 0) return null;
  const risk = Math.abs(entry - stopLoss);
  const move = args.direction === 'SELL' ? entry - exit : exit - entry;
  return Math.round((move / risk) * 1000) / 1000;
}
export function fxPlannedRR(entry: number | null, stopLoss: number | null, takeProfit: number | null): number | null {
  if (!entry || !stopLoss || !takeProfit || Math.abs(entry - stopLoss) <= 0) return null;
  return Math.round((Math.abs(takeProfit - entry) / Math.abs(entry - stopLoss)) * 1000) / 1000;
}
/** Strategy attribution from ai_trade_results.notes ('strategy: x'). */
export function strategyFromNotes(notes: string | null | undefined, source: string): string {
  const m = String(notes ?? '').match(/strategy:\s*([A-Za-z0-9_:-]+)/);
  return m ? m[1] : source;
}

export interface FxBrainClose {
  userId: number;
  source: string;               // 'dxtrade' | 'mt5_ea' | 'mt5_copier' | ...
  ticket: string;
  symbol: string;
  direction: string;
  entryPrice?: number | null;
  exitPrice?: number | null;
  stopLoss?: number | null;
  takeProfit?: number | null;
  result: string;               // WIN | LOSS | BREAKEVEN
  profitLoss: number;
  aiConfidence?: number | null;
  notes?: string | null;
  connectionId?: number | null;
  accountId?: string | null;
  openedAt?: Date | null;
  closedAt: Date;
}

/** Record one closed FX trade into fx_brain_outcomes with entry-setup
 *  attribution from the confirmation that opened it. Idempotent on
 *  (user_id, ticket). Never throws. */
export async function recordFxBrainClose(c: FxBrainClose): Promise<boolean> {
  if (!fxBrainWriterOn()) return false;
  try {
    // Namespace MT5 deal tickets so they can't collide with TradeLocker
    // tickets in the (user_id, ticket) unique index.
    const ticket = c.source.startsWith('mt5') && !c.ticket.startsWith('mt5:')
      ? `mt5:${c.ticket}` : c.ticket;
    const symbol = String(c.symbol || '').toUpperCase().replace(/[^A-Z0-9.]/g, '');
    const direction = String(c.direction || '').toUpperCase();
    if (!symbol || !direction || !c.ticket) return false;
    const { ensureFxBrainTable } = await import('./ensure-fx-brain-table');
    await ensureFxBrainTable();
    const anchor = c.openedAt && !isNaN(c.openedAt.getTime()) ? c.openedAt : c.closedAt;
    const { rows: cf } = await pool.query(
      `SELECT adx_value, rsi_value, macd_direction, confluence_grade, confluence_score,
              smc_verdict, ict_macro_valid, htf_aligned, ai_confidence, proposed_confidence,
              timeframe, session
         FROM ai_confirmation_outcomes
        WHERE user_id = $1 AND symbol = $2 AND direction = $3
          AND confirmed_at BETWEEN $4::timestamp - interval '2 hours' AND $4::timestamp + interval '10 minutes'
        ORDER BY (adx_value IS NOT NULL) DESC,
                 abs(extract(epoch FROM (confirmed_at - $4::timestamp))) ASC
        LIMIT 1`,
      [c.userId, symbol, direction, anchor.toISOString()],
    ).catch(() => ({ rows: [] as any[] }));
    const f = cf[0] || {};
    const entry = Number(c.entryPrice) || null;
    const exit = Number(c.exitPrice) || null;
    const sl = Number(c.stopLoss) || null;
    const tp = Number(c.takeProfit) || null;
    const hour = c.closedAt.getUTCHours();
    const { canonSession } = await import('../utils/session');
    const session = canonSession(f.session, hour) ?? canonSession(null, hour);
    const holdMins = c.openedAt && c.closedAt > c.openedAt
      ? Math.round((c.closedAt.getTime() - c.openedAt.getTime()) / 60000) : null;
    const ins = await pool.query(
      `INSERT INTO fx_brain_outcomes
        (user_id, symbol, direction, timeframe, hour_utc, session, day_of_week,
         adx_value, rsi_value, macd_direction, confluence_grade, confluence_score,
         smc_verdict, ict_macro_valid, htf_aligned, ea_confidence, ai_confidence,
         strategy_mode, entry_price, exit_price, stop_loss, take_profit,
         planned_rr, realised_rr, result, profit_loss, holding_minutes,
         connection_id, account_id, ticket, source, closed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32)
       ON CONFLICT (user_id, ticket) WHERE ticket IS NOT NULL DO NOTHING`,
      [c.userId, symbol, direction, f.timeframe ?? null, hour, session, c.closedAt.getUTCDay(),
       f.adx_value ?? null, f.rsi_value ?? null, f.macd_direction ?? null,
       f.confluence_grade ?? null, f.confluence_score ?? null, f.smc_verdict ?? null,
       f.ict_macro_valid ?? null, f.htf_aligned ?? null, f.proposed_confidence ?? null,
       f.ai_confidence ?? c.aiConfidence ?? null,
       strategyFromNotes(c.notes, c.source),
       entry, exit, sl, tp, fxPlannedRR(entry, sl, tp),
       fxRealisedRR({ entry, exit, stopLoss: sl, direction, result: c.result }),
       c.result, c.profitLoss, holdMins,
       c.connectionId ?? null, c.accountId ?? null, ticket, c.source, c.closedAt],
    );
    return (ins.rowCount ?? 0) > 0;
  } catch (e: any) {
    console.error(`[FxBrainWriter] ${c.source} ${c.symbol} ticket ${c.ticket} failed (non-fatal): ${e?.message}`);
    return false;
  }
}

/** Backfill: closed ai_trade_results rows from DX/MT5 sources with no
 *  brain row yet (30-day window). Covers every close path, including
 *  ones that resolved while this writer didn't exist. */
export async function backfillFxBrainOutcomes(limit = 100): Promise<number> {
  if (!fxBrainWriterOn()) return 0;
  try {
    const { ensureFxBrainTable } = await import('./ensure-fx-brain-table');
    await ensureFxBrainTable();
    const { rows } = await pool.query(
      `SELECT r.* FROM ai_trade_results r
        WHERE r.result IN ('WIN','LOSS','BREAKEVEN')
          AND r.source IN ('dxtrade','mt5_ea','mt5_copier')
          AND r.mt5_ticket IS NOT NULL AND r.mt5_ticket <> ''
          AND r.closed_at >= now() - interval '30 days'
          AND NOT EXISTS (SELECT 1 FROM fx_brain_outcomes b
                           WHERE b.user_id = r.user_id
                             AND b.ticket = CASE WHEN r.source LIKE 'mt5%' AND r.mt5_ticket NOT LIKE 'mt5:%'
                                                 THEN 'mt5:' || r.mt5_ticket ELSE r.mt5_ticket END)
        ORDER BY r.closed_at ASC LIMIT $1`, [limit]);
    let written = 0;
    for (const r of rows) {
      const ok = await recordFxBrainClose({
        userId: Number(r.user_id), source: String(r.source), ticket: String(r.mt5_ticket),
        symbol: String(r.symbol), direction: String(r.direction),
        entryPrice: r.entry_price, exitPrice: r.exit_price,
        stopLoss: r.stop_loss, takeProfit: r.take_profit,
        result: String(r.result), profitLoss: Number(r.profit_loss) || 0,
        aiConfidence: r.ai_confidence, notes: r.notes,
        connectionId: r.connection_id ?? null,
        openedAt: r.created_at ? new Date(r.created_at) : null,
        closedAt: r.closed_at ? new Date(r.closed_at) : new Date(),
      });
      if (ok) written++;
    }
    if (written) console.log(`[FxBrainWriter] backfilled ${written} DX/MT5 close(s) into fx_brain_outcomes`);
    return written;
  } catch (e: any) {
    console.error('[FxBrainWriter] backfill failed (non-fatal):', e?.message ?? e);
    return 0;
  }
}

let _loopStarted = false;
export function startFxBrainWriterLoop(): void {
  if (_loopStarted) return;
  _loopStarted = true;
  const tick = () => { if (fxBrainWriterOn()) void backfillFxBrainOutcomes(); };
  setTimeout(tick, 60_000).unref?.();
  setInterval(tick, 10 * 60_000).unref?.();
}
