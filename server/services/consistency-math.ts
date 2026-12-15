// ─────────────────────────────────────────────────────────────────────────────
// CONSISTENCY MATH — one formula for every consistency surface (Dec 15, 2026).
//
// THE FORMULA (documented, single source):
//   ratioPct       = max(0, todayPnl)  / denominatorPnl × 100
//   maxDayRatioPct = maxDayPnl          / denominatorPnl × 100
//   denominatorPnl = NET challenge profit = Σ daily realized P&L over the
//                    whole challenge window, losing days included, today
//                    included.
//
// Before this module the FX engine halt, the per-account Consistency
// Monitor / audit loop (prop-firm-consistency.ts), the prop-day brain
// journal (prop-pnl-brain.ts) and the futures/options/crypto guards each
// hand-rolled the ratio with a POSITIVE-DAYS-ONLY denominator
// (Σ max(0, day)). Live audit Dec 15: a +$1,363.57 GBPUSD day read as
// "77% of total" against ~$1,770 of positive days while the audit journal
// said the biggest day was 37.7% — two systems, two answers, and the halt
// won. Positive-only also flatters the ratio exactly when the account is
// digging out of a hole: red days vanish from the denominator.
//
// Net ≤ 0 handling (honest, no divide-by-zero, no false halt): when the
// challenge is net flat or net down there is no profit for one day to be
// a share OF, so the ratio is not measurable — ratioPct/maxDayRatioPct
// report 0 with ratioMeasurable=false and callers must not halt/block on
// it. Other guards (daily loss, drawdown, profit target) are untouched.
//
// The threshold VALUE is never changed here (Chris's 30% engine setting
// stays 30%; per-account thresholds stay whatever they are set to).
// Kill switch CONSISTENCY_NET_DENOMINATOR=off restores the prior
// positive-days-only denominator everywhere this module is used.
// ─────────────────────────────────────────────────────────────────────────────

export interface ConsistencyDay {
  date: string; // 'YYYY-MM-DD' UTC
  pnl: number;
}

export interface ConsistencyMath {
  /** Σ all days, red days included — the net challenge profit. */
  netTotalPnl: number;
  /** Σ positive days only — reported for transparency, no longer the denominator. */
  totalPositivePnl: number;
  /** The denominator actually used (net, or positive-only under the kill switch). */
  denominatorPnl: number;
  denominatorKind: 'net' | 'positive';
  /** False when denominator ≤ 0: no profit to share, ratio undefined, never halt on it. */
  ratioMeasurable: boolean;
  todayPnl: number;
  todayPositivePnl: number;
  /** Today's positive profit as % of the denominator (0 when not measurable). */
  ratioPct: number;
  maxDayPnl: number;
  maxDayDate: string | null;
  maxDayRatioPct: number;
  positiveDays: number;
  tradingDays: number;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Kill switch: CONSISTENCY_NET_DENOMINATOR=off → prior positive-only denominator. */
export function consistencyNetDenominatorOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.CONSISTENCY_NET_DENOMINATOR !== 'off';
}

/**
 * Compute the consistency ratios for a daily-P&L series. Pure — same
 * input, same answer, which is what makes the engine halt, the audit
 * loop, the monitor and the brain journal agree. Duplicate dates are
 * summed (a series built from two sources for one day is one day).
 */
export function computeConsistency(
  days: ConsistencyDay[],
  today: string,
  opts?: { netDenominator?: boolean },
): ConsistencyMath {
  const netDenominator = opts?.netDenominator ?? consistencyNetDenominatorOn();
  const byDate = new Map<string, number>();
  for (const d of days) {
    if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d.date)) continue;
    const pnl = Number(d.pnl);
    if (!Number.isFinite(pnl)) continue;
    byDate.set(d.date, round2((byDate.get(d.date) ?? 0) + pnl));
  }
  let netTotalPnl = 0;
  let totalPositivePnl = 0;
  let maxDayPnl = 0;
  let maxDayDate: string | null = null;
  let positiveDays = 0;
  for (const [date, pnl] of Array.from(byDate.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
    netTotalPnl = round2(netTotalPnl + pnl);
    if (pnl > 0) {
      totalPositivePnl = round2(totalPositivePnl + pnl);
      positiveDays++;
      if (pnl > maxDayPnl) { maxDayPnl = pnl; maxDayDate = date; }
    }
  }
  const denominatorPnl = netDenominator ? netTotalPnl : totalPositivePnl;
  const ratioMeasurable = denominatorPnl > 0;
  const todayPnl = round2(byDate.get(today) ?? 0);
  const todayPositivePnl = Math.max(0, todayPnl);
  return {
    netTotalPnl,
    totalPositivePnl,
    denominatorPnl,
    denominatorKind: netDenominator ? 'net' : 'positive',
    ratioMeasurable,
    todayPnl,
    todayPositivePnl,
    ratioPct: ratioMeasurable && todayPositivePnl > 0
      ? round2((todayPositivePnl / denominatorPnl) * 100) : 0,
    maxDayPnl: round2(maxDayPnl),
    maxDayDate,
    maxDayRatioPct: ratioMeasurable && maxDayPnl > 0
      ? round2((maxDayPnl / denominatorPnl) * 100) : 0,
    positiveDays,
    tradingDays: byDate.size,
  };
}

/** Convenience: a { 'YYYY-MM-DD': pnl } history map → day series. */
export function consistencyDaysFromHistory(
  history: Record<string, number> | null | undefined,
): ConsistencyDay[] {
  if (!history) return [];
  return Object.entries(history).map(([date, pnl]) => ({ date, pnl: Number(pnl) || 0 }));
}

/**
 * Halt verdict for the engine-style guard: halt only when the ratio is
 * measurable, a threshold is set, and today is at/over it. Net ≤ 0 can
 * never halt on consistency (see header).
 */
export function consistencyHaltVerdict(
  math: ConsistencyMath,
  thresholdPct: number,
): { halt: boolean; reason: string } {
  if (!(thresholdPct > 0)) return { halt: false, reason: 'consistency cap disabled (0%)' };
  if (!math.ratioMeasurable) {
    return {
      halt: false,
      reason: `net challenge profit is $${math.netTotalPnl.toFixed(2)} (not positive) — one day's share of profit is not measurable, so the consistency rule does not halt`,
    };
  }
  if (math.todayPositivePnl > 0 && math.ratioPct >= thresholdPct) {
    return {
      halt: true,
      reason: `today's profit is ${math.ratioPct.toFixed(1)}% of net challenge profit $${math.denominatorPnl.toFixed(2)} (limit ${thresholdPct}%)`,
    };
  }
  return {
    halt: false,
    reason: `today's profit is ${math.ratioPct.toFixed(1)}% of net challenge profit $${math.denominatorPnl.toFixed(2)} (limit ${thresholdPct}%)`,
  };
}
