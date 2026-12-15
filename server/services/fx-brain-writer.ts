// ── FX brain writer for DXtrade / MT5 / TradeLocker closes ───────────
// Dec 15 P1: only TradeLocker closes fed fx_brain_outcomes; DX/MT5
// closes never reached the brain. Dec 15 audit, same day: the
// TradeLocker writer itself was stale — 42 brain rows, last Dec 11,
// prop_firm_daily_pnl stopping Dec 11, while a +$1,363.57 GBPUSD close
// (Dec 14 ~6:09pm CT) fed the engine's pnlToday but never landed in
// either store under its real close date. Root cause: TradeLocker
// stamps the closing leg with ORDER PLACEMENT time (the SL/TP is placed
// at entry), so every writer that trusted broker closeTime booked the
// close to the OPEN day. Fixes here + tradelocker-sync/routes:
//   • resolveCloseTime() — placement-stamp detection, observed close wins;
//   • backfill now covers tradelocker sources too, and corrects brain
//     rows whose closed_at is a placement stamp;
//   • reconcilePropDailyPnl() — prop_firm_daily_pnl recomputed (SET,
//     idempotent, no double-count) from ai_trade_results per
//     connection/day on boot + every sweep, then prop-day grading.
// Learning only: no orders, gates, sizing, or live switches touched.
// Kill switches FX_BRAIN_WRITER=off (brain writes),
// PROP_DAILY_RECONCILE=off (daily-ledger recompute/correction).
import { pool } from '../db';

export const fxBrainWriterOn = () => process.env.FX_BRAIN_WRITER !== 'off';
export const propDailyReconcileOn = () => process.env.PROP_DAILY_RECONCILE !== 'off';

/**
 * The real close instant for a broker close. TradeLocker stamps fills
 * with order PLACEMENT time: the closing SL/TP leg was placed at entry,
 * so its "closeTime" sits within seconds of the open even when the
 * position ran for days (documented in tradelocker.ts
 * getClosedTradesWithPnl). Trusting it books P&L, brain rows and the
 * consistency ledger to the open day — the Dec 15 stale-writer flaw.
 *
 * Rule (pure, check-pinned): a broker stamp that is missing/invalid,
 * in the future, at/before the open, or within 5 minutes after the
 * open while we only observed the close >5 minutes after that stamp,
 * is a placement stamp → the observed close time wins. A stamp well
 * after the open (manual close order, real execution stamp) is kept.
 * A genuine sub-5-minute trade observed promptly keeps its stamp
 * (observed − stamp is small, so the placement test does not fire).
 */
export function resolveCloseTime(args: {
  brokerCloseTime?: string | number | Date | null;
  openedAt?: string | number | Date | null;
  observedAt?: Date;
}): Date {
  const observed = args.observedAt && !isNaN(args.observedAt.getTime()) ? args.observedAt : new Date();
  const broker = args.brokerCloseTime != null ? new Date(args.brokerCloseTime as any) : null;
  if (!broker || isNaN(broker.getTime())) return observed;
  if (broker.getTime() > observed.getTime() + 60_000) return observed; // future stamp
  const opened = args.openedAt != null ? new Date(args.openedAt as any) : null;
  if (opened && !isNaN(opened.getTime())) {
    const sinceOpenMs = broker.getTime() - opened.getTime();
    const observedAfterMs = observed.getTime() - broker.getTime();
    if (sinceOpenMs <= 5 * 60_000 && observedAfterMs > 5 * 60_000) return observed;
    if (sinceOpenMs <= 0) return observed;
  }
  return broker;
}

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
          AND r.source IN ('dxtrade','mt5_ea','mt5_copier','tradelocker','tradelocker_auto')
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
        // Effective close: PENDING-update rows carry the observed close
        // in closed_at (created_at ≈ open); recon-create rows carry a
        // placement stamp in closed_at and the observed close in
        // created_at (insert time). The later of the two is the close
        // in both shapes; resolveCloseTime keeps it honest vs the open.
        closedAt: (() => {
          const closed = r.closed_at ? new Date(r.closed_at) : null;
          const created = r.created_at ? new Date(r.created_at) : null;
          const effective = closed && created && closed.getTime() < created.getTime() - 5 * 60_000
            ? created : (closed ?? created ?? new Date());
          return resolveCloseTime({ brokerCloseTime: effective, openedAt: null, observedAt: effective });
        })(),
      });
      if (ok) written++;
    }
    if (written) console.log(`[FxBrainWriter] backfilled ${written} close(s) into fx_brain_outcomes`);
    return written;
  } catch (e: any) {
    console.error('[FxBrainWriter] backfill failed (non-fatal):', e?.message ?? e);
    return 0;
  }
}


/**
 * Correct brain rows whose closed_at is a TradeLocker placement stamp
 * (open day) while ai_trade_results knows the real observed close.
 * Bounded + idempotent: only rows where the brain stamp sits at/before
 * the ai row's creation (open observation) and the effective close is
 * >1h later; a second sweep finds nothing left to move. Session/hour/
 * weekday are recomputed from the corrected instant.
 */
export async function correctFxBrainCloseTimes(limit = 200): Promise<number> {
  if (!fxBrainWriterOn() || !propDailyReconcileOn()) return 0;
  try {
    const { ensureFxBrainTable } = await import('./ensure-fx-brain-table');
    await ensureFxBrainTable();
    const { rows } = await pool.query(
      `SELECT b.id AS brain_id, b.closed_at AS brain_closed_at,
              r.created_at, r.closed_at AS ai_closed_at
         FROM fx_brain_outcomes b
         JOIN ai_trade_results r
           ON r.user_id = b.user_id AND r.mt5_ticket = b.ticket
        WHERE b.ticket IS NOT NULL
          AND r.result IN ('WIN','LOSS','BREAKEVEN')
          AND r.closed_at IS NOT NULL
          AND b.closed_at < (CASE WHEN r.closed_at < r.created_at - interval '5 minutes'
                                  THEN r.created_at ELSE r.closed_at END) - interval '1 hour'
          AND b.closed_at <= r.created_at + interval '5 minutes'
        ORDER BY b.closed_at ASC LIMIT $1`, [limit]);
    const { canonSession } = await import('../utils/session');
    let fixed = 0;
    for (const r of rows) {
      const aiClosed = new Date(r.ai_closed_at);
      const created = new Date(r.created_at);
      const effective = aiClosed.getTime() < created.getTime() - 5 * 60_000 ? created : aiClosed;
      const hour = effective.getUTCHours();
      const upd = await pool.query(
        `UPDATE fx_brain_outcomes
            SET closed_at = $2, hour_utc = $3, day_of_week = $4, session = $5
          WHERE id = $1 AND closed_at < $2 - interval '1 hour'`,
        [r.brain_id, effective, hour, effective.getUTCDay(), canonSession(null, hour)]);
      fixed += upd.rowCount ?? 0;
    }
    if (fixed) console.log(`[FxBrainWriter] corrected ${fixed} brain row close time(s) from placement stamp to observed close`);
    return fixed;
  } catch (e: any) {
    console.error('[FxBrainWriter] close-time correction failed (non-fatal):', e?.message ?? e);
    return 0;
  }
}


export interface PropDailyDayTotal {
  userId: number; connectionId: number; connectionType: string;
  date: string; pnl: number;
}

/**
 * Pure reconcile plan (check-pinned): which ledger days to SET from the
 * close-row totals and which unsupported days to REMOVE. Idempotent —
 * feeding the post-reconcile ledger back in yields an empty plan, so
 * the boot sweep can never double-count no matter how often it runs.
 */
export function propDailyReconcilePlan(
  wantedDays: PropDailyDayTotal[],
  ledgerDays: Array<{ connectionId: number; connectionType: string; date: string; pnl: number }>,
  windowStartDate: string,
): { toSet: PropDailyDayTotal[]; toRemove: Array<{ connectionId: number; connectionType: string; date: string; pnl: number }> } {
  const key = (c: number, t: string, d: string) => `${c}|${t}|${d}`;
  const wanted = new Map(wantedDays.map((g) => [key(g.connectionId, g.connectionType, g.date), g]));
  const connKeys = new Set(wantedDays.map((g) => `${g.connectionId}|${g.connectionType}`));
  const ledgerByKey = new Map(ledgerDays.map((r) => [key(r.connectionId, r.connectionType, r.date), r]));
  const toSet = wantedDays.filter((g) => {
    const existing = ledgerByKey.get(key(g.connectionId, g.connectionType, g.date));
    return !existing || Math.abs(existing.pnl - g.pnl) >= 0.005;
  });
  const toRemove = ledgerDays.filter((r) =>
    !wanted.has(key(r.connectionId, r.connectionType, r.date))
    && r.date > windowStartDate
    && connKeys.has(`${r.connectionId}|${r.connectionType}`));
  return { toSet, toRemove };
}

export interface PropDailyReconcileResult {
  daysSet: number; daysRemoved: number; connections: number; skipped: boolean;
}

/**
 * Recompute prop_firm_daily_pnl from ai_trade_results — SET, never add.
 *
 * Why: recordRealizedPnl is additive and several close paths race to
 * call it, while the placement-stamp flaw booked closes to the open
 * day and some closes (Dec 14 +$1,363.57) never landed under their
 * real date at all. Recomputing each (connection, UTC day) total from
 * the durable close rows is idempotent by construction — run it on
 * boot and every sweep, the answer only changes when the close rows
 * do, and nothing can double-count. Days inside the window that the
 * ledger holds but no close row supports (the misattributed open-day
 * rows) are removed, but only for connections that do have close rows
 * in the window, and never the window's first partial day. Broker
 * recon creates an ai_trade_results row for every closed position
 * (manual closes included), so the close rows are the complete set.
 * Effective close date mirrors the brain backfill: closed_at, or
 * created_at when closed_at is a placement stamp before it.
 * After any change, prop-day brain grading re-runs for the account.
 * Kill switch PROP_DAILY_RECONCILE=off.
 */
export async function reconcilePropDailyPnl(windowDays = 45): Promise<PropDailyReconcileResult> {
  const empty: PropDailyReconcileResult = { daysSet: 0, daysRemoved: 0, connections: 0, skipped: true };
  if (!propDailyReconcileOn()) return empty;
  try {
    // Backfill connection_id on resolved rows that lost it, from the
    // ticket's account segment — otherwise their P&L can't be grouped
    // to the account whose ledger it belongs in.
    await pool.query(
      `UPDATE ai_trade_results r SET connection_id = c.id
         FROM tradelocker_connections c
        WHERE r.connection_id IS NULL AND r.source IN ('tradelocker','tradelocker_auto')
          AND r.mt5_ticket LIKE 'tl\\_%' AND c.user_id = r.user_id
          AND split_part(r.mt5_ticket, '_', 2) = c.account_id`).catch(() => {});
    await pool.query(
      `UPDATE ai_trade_results r SET connection_id = c.id
         FROM dxtrade_connections c
        WHERE r.connection_id IS NULL AND r.source = 'dxtrade'
          AND r.mt5_ticket LIKE 'dx\\_%' AND c.user_id = r.user_id
          AND split_part(r.mt5_ticket, '_', 2) = c.account_code`).catch(() => {});

    const { rows: groups } = await pool.query(
      `SELECT user_id, connection_id,
              CASE WHEN source = 'dxtrade' THEN 'dxtrade' ELSE 'tradelocker' END AS connection_type,
              ((CASE WHEN closed_at < created_at - interval '5 minutes'
                     THEN created_at ELSE closed_at END) AT TIME ZONE 'UTC')::date AS trade_date,
              ROUND(SUM(COALESCE(profit_loss, 0))::numeric, 2)::float AS pnl
         FROM ai_trade_results
        WHERE source IN ('tradelocker','tradelocker_auto','dxtrade')
          AND result IN ('WIN','LOSS','BREAKEVEN')
          AND connection_id IS NOT NULL AND closed_at IS NOT NULL
          AND closed_at >= now() - ($1 || ' days')::interval
        GROUP BY 1, 2, 3, 4`, [String(windowDays)]);
    if (!groups.length) return { ...empty, skipped: false };

    const wantedDays: PropDailyDayTotal[] = groups.map((g: any) => ({
      userId: Number(g.user_id), connectionId: Number(g.connection_id),
      connectionType: String(g.connection_type),
      date: new Date(g.trade_date).toISOString().slice(0, 10), pnl: Number(g.pnl),
    }));
    const connKeys = new Set(wantedDays.map((g) => `${g.connectionId}|${g.connectionType}`));
    const { rows: ledger } = await pool.query(
      `SELECT user_id, connection_id, connection_type, trade_date, realized_pnl
         FROM prop_firm_daily_pnl
        WHERE connection_type IN ('tradelocker','dxtrade')
          AND trade_date >= to_char(now() - ($1 || ' days')::interval, 'YYYY-MM-DD')`,
      [String(windowDays)]);
    const windowStartDate = new Date(Date.now() - windowDays * 86400_000).toISOString().slice(0, 10);
    const plan = propDailyReconcilePlan(wantedDays, ledger.map((r: any) => ({
      connectionId: Number(r.connection_id), connectionType: String(r.connection_type),
      date: String(r.trade_date).slice(0, 10), pnl: Number(r.realized_pnl),
      userId: Number(r.user_id),
    } as any)), windowStartDate);
    const affected = new Map<string, { userId: number; connectionId: number; connectionType: string }>();
    let daysSet = 0;
    let daysRemoved = 0;
    for (const g of plan.toSet) {
      await pool.query(
        `INSERT INTO prop_firm_daily_pnl (user_id, connection_id, connection_type, trade_date, realized_pnl)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (connection_id, connection_type, trade_date)
         DO UPDATE SET realized_pnl = $5, user_id = $1, updated_at = now()`,
        [g.userId, g.connectionId, g.connectionType, g.date, g.pnl]);
      daysSet++;
      affected.set(`${g.userId}|${g.connectionId}|${g.connectionType}`,
        { userId: g.userId, connectionId: g.connectionId, connectionType: g.connectionType });
    }
    for (const r of plan.toRemove) {
      const del = await pool.query(
        `DELETE FROM prop_firm_daily_pnl
          WHERE connection_id = $1 AND connection_type = $2 AND trade_date = $3`,
        [r.connectionId, r.connectionType, r.date]);
      if (del.rowCount) {
        daysRemoved++;
        console.log(`[PropDailyReconcile] removed unsupported ledger day conn=${r.connectionId} ${r.connectionType} ${r.date} $${r.pnl.toFixed(2)} (no close rows that day — placement-stamp misattribution)`);
        const uid = (r as any).userId;
        if (uid != null) affected.set(`${uid}|${r.connectionId}|${r.connectionType}`,
          { userId: Number(uid), connectionId: r.connectionId, connectionType: r.connectionType });
      }
    }
    if (daysSet || daysRemoved) {
      console.log(`[PropDailyReconcile] daily P&L ledger reconciled from close rows: ${daysSet} day(s) set, ${daysRemoved} unsupported day(s) removed, ${connKeys.size} connection(s)`);
      try {
        const { gradePropDailySoon } = await import('./prop-pnl-brain');
        for (const a of Array.from(affected.values())) gradePropDailySoon(a.userId, a.connectionId, a.connectionType);
      } catch { /* grading hook must never break the ledger */ }
    }
    return { daysSet, daysRemoved, connections: connKeys.size, skipped: false };
  } catch (e: any) {
    console.error('[PropDailyReconcile] failed (non-fatal):', e?.message ?? e);
    return empty;
  }
}

let _loopStarted = false;
export function startFxBrainWriterLoop(): void {
  if (_loopStarted) return;
  _loopStarted = true;
  // Boot sweep (15s) + every 10 min: brain backfill (incl. TradeLocker),
  // placement-stamp close-time correction, daily-ledger reconcile.
  // Each step is idempotent; kill switches FX_BRAIN_WRITER /
  // PROP_DAILY_RECONCILE gate their halves.
  const tick = () => {
    void (async () => {
      if (fxBrainWriterOn()) await backfillFxBrainOutcomes();
      await correctFxBrainCloseTimes();
      await reconcilePropDailyPnl();
    })().catch(() => {});
  };
  setTimeout(tick, 15_000).unref?.();
  setInterval(tick, 10 * 60_000).unref?.();
}
