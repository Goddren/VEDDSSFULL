// Shared prop-firm trading-day boundary (Velotrade, Dec 16 2026).
//
// Velotrade moves its daily reset to 5:00 PM America/New_York on
// Thu Dec 17, 2026 (4:00 PM CT). VEDD previously rolled every prop day
// at UTC midnight (6:00 PM CT) — two hours late — so a position closing
// 4-6 PM CT bucketed into the wrong firm day: a loss there reset out of
// VEDD's daily-loss/consistency budget at 6 PM while Velotrade still
// counted it against the next day, overstating next-day headroom by
// exactly that amount.
//
// One helper, used by the consistency ledger, every bucketing call site
// (TradeLocker/DXtrade sync, routes), the prop-daily brain grading, and
// the FX engine's day keys (pnlToday rollover, challengeDailyPnL,
// goal-tracker dailyPnL, drawdown-shield reset, daily trade caps) so
// they can never disagree about which firm day an instant belongs to.
//
// Day label convention: the trading day that STARTS 5 PM ET on Dec 17
// is labeled '2026-12-18' (the calendar date it ends, standard forex
// convention). So: ET wall time >= 17:00 → next ET calendar date;
// before 17:00 → the ET calendar date. DST-aware via Intl (EST/EDT
// handled by the tz database, same pattern as the weekend-close logic).
//
// No historical rewrite: instants before the Dec 17 5 PM ET effective
// moment keep the old UTC-date bucket, so existing ledger rows and a
// broker-history rebuild reproduce history exactly as recorded; only
// closes at/after the firm's new reset use the 5 PM ET boundary.
// Kill switch PROP_DAY_BOUNDARY_ET=off restores UTC-midnight bucketing.

export const PROP_DAY_BOUNDARY_ET_HOUR = 17;
/** Thu Dec 17, 2026 5:00 PM EST = 22:00 UTC — first new-boundary reset. */
export const PROP_DAY_BOUNDARY_EFFECTIVE_MS = Date.UTC(2026, 11, 17, 22, 0, 0);

export function propDayBoundaryEtOn(): boolean {
  return process.env.PROP_DAY_BOUNDARY_ET !== 'off';
}

const etPartsFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', hourCycle: 'h23',
});

function pad2(n: number): string { return String(n).padStart(2, '0'); }

/** 'YYYY-MM-DD' prop trading-day key for an instant. */
export function propTradingDayKey(input: Date | number | string = new Date()): string {
  const d = input instanceof Date ? input : new Date(input);
  const ms = d.getTime();
  if (!Number.isFinite(ms)) return new Date().toISOString().slice(0, 10);
  if (!propDayBoundaryEtOn() || ms < PROP_DAY_BOUNDARY_EFFECTIVE_MS) {
    return d.toISOString().slice(0, 10); // legacy UTC bucket — history untouched
  }
  const parts: Record<string, string> = {};
  for (const p of etPartsFmt.formatToParts(d)) parts[p.type] = p.value;
  let y = Number(parts.year), m = Number(parts.month), day = Number(parts.day);
  const hour = Number(parts.hour) % 24;
  if (hour >= PROP_DAY_BOUNDARY_ET_HOUR) {
    const next = new Date(Date.UTC(y, m - 1, day + 1));
    y = next.getUTCFullYear(); m = next.getUTCMonth() + 1; day = next.getUTCDate();
  }
  return `${y}-${pad2(m)}-${pad2(day)}`;
}

export function todayPropTradingDayKey(): string {
  return propTradingDayKey(new Date());
}
