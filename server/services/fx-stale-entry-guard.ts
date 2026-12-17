// ── FX stale-entry guard (Dec 17, 2026, Chris tap) ─────────────────────────
// First advisory prop fill (XAUUSD SELL 94, 1:39 PM CT): plan entry
// 3694.96 / SL 3703.38, but the order reached TradeLocker ~2 min late
// and filled 3713.47 — already PAST the stop. Stop filled same second,
// -$27.65 (small broker qty saved it from ~-$145). Direction was fine;
// the entry was stale. Nothing re-read live price between signal and
// placement, so a plan the market had already invalidated still fired.
//
// Guard: right before TL placement in the chart-data fan-out, re-read
// the freshest 1m close from TradeLocker itself and skip placement when
//   • market is through the stop (plan invalidated), or
//   • market is through the target (move already done — chasing), or
//   • adverse drift from planned entry >= 50% of the risk distance
//     (half the stop already eaten before entry; R:R wrecked), or
//   • favourable chase drift >= 50% of risk on a MARKET order (entry
//     left behind; limit entries are exempt — waiting is their job).
// Fresh price unreadable/stale candle => skip (fail closed, like every
// other per-account check in the loop): no fresh read, no prop order.
// Kill switch: FX_STALE_ENTRY_GUARD=off restores place-without-reread.
// Does NOT touch score floor, basket cap, half size, pool, mastery,
// MTF, or CHART_DATA_AUTOTRADE_ENABLED (still OFF for ordinary signals).

export const STALE_DRIFT_FRACTION = 0.5;      // of |entry - SL|
export const STALE_CANDLE_MAX_AGE_MS = 180_000; // 1m candle close <=3m old

export function staleEntryGuardEnabled(): boolean {
  return process.env.FX_STALE_ENTRY_GUARD !== 'off';
}

export interface StaleEntryInput {
  direction: string;                 // BUY | SELL
  entry: number | null | undefined;  // planned entry
  stopLoss: number | null | undefined;
  takeProfit?: number | null;
  freshPrice: number | null | undefined; // freshest broker close
  freshAgeMs?: number | null;        // age of that candle close
  orderType?: string | null;         // market | limit_entry | stop_entry
}

export interface StaleEntryDecision {
  allow: boolean;
  reason: string;          // machine tag
  detail: string;          // human, numbers included
  driftFraction: number | null; // signed: + favourable, - adverse (of risk)
}

export function staleEntryDecision(i: StaleEntryInput): StaleEntryDecision {
  if (!staleEntryGuardEnabled()) {
    return { allow: true, reason: 'kill_switch_off', detail: 'FX_STALE_ENTRY_GUARD=off', driftFraction: null };
  }
  const dir = String(i.direction || '').toUpperCase();
  const entry = Number(i.entry), sl = Number(i.stopLoss), tp = Number(i.takeProfit);
  const fresh = Number(i.freshPrice);
  if (dir !== 'BUY' && dir !== 'SELL') {
    return { allow: false, reason: 'no_direction', detail: `direction=${i.direction}`, driftFraction: null };
  }
  if (!(entry > 0) || !(sl > 0) || entry === sl) {
    return { allow: false, reason: 'invalid_levels', detail: `entry=${i.entry} sl=${i.stopLoss}`, driftFraction: null };
  }
  if (!Number.isFinite(fresh) || fresh <= 0) {
    return { allow: false, reason: 'fresh_price_unreadable', detail: 'no fresh broker price — trade not sent', driftFraction: null };
  }
  if (i.freshAgeMs != null && Number.isFinite(Number(i.freshAgeMs)) && Number(i.freshAgeMs) > STALE_CANDLE_MAX_AGE_MS) {
    return { allow: false, reason: 'fresh_price_stale', detail: `freshest candle ${Math.round(Number(i.freshAgeMs) / 1000)}s old (>180s) — trade not sent`, driftFraction: null };
  }
  const buy = dir === 'BUY';
  const risk = Math.abs(entry - sl);
  // Signed drift in risk units: + = moved in trade's favour, - = adverse.
  const drift = (buy ? fresh - entry : entry - fresh) / risk;

  const throughSl = buy ? fresh <= sl : fresh >= sl;
  if (throughSl) {
    return { allow: false, reason: 'market_through_stop', driftFraction: drift,
      detail: `market ${fresh} already through SL ${sl} (plan entry ${entry}) — stale entry skipped` };
  }
  if (tp > 0 && (buy ? fresh >= tp : fresh <= tp)) {
    return { allow: false, reason: 'market_through_target', driftFraction: drift,
      detail: `market ${fresh} already through TP ${tp} (plan entry ${entry}) — move done, not chasing` };
  }
  if (drift <= -STALE_DRIFT_FRACTION) {
    return { allow: false, reason: 'adverse_drift', driftFraction: drift,
      detail: `market ${fresh} drifted ${(Math.abs(drift) * 100).toFixed(0)}% of stop distance against plan entry ${entry} (SL ${sl}) — stale entry skipped` };
  }
  const isLimit = String(i.orderType || '').toLowerCase().includes('limit');
  if (!isLimit && drift >= STALE_DRIFT_FRACTION) {
    return { allow: false, reason: 'chase_drift', driftFraction: drift,
      detail: `market ${fresh} ran ${(drift * 100).toFixed(0)}% of stop distance past plan entry ${entry} — not chasing at market` };
  }
  return { allow: true, reason: 'fresh', driftFraction: drift,
    detail: `market ${fresh} vs plan ${entry} (drift ${(drift * 100).toFixed(0)}% of risk)` };
}

/** Size-mismatch stamp (Dec 17): intended 4.16 lots, broker qty 0.79 —
 *  nothing recorded both numbers, so the mismatch was invisible in data.
 *  Pure compare: mismatch when broker/sent qty differs from intended by
 *  >1% (lot-step rounding) — caps/clamps upstream are a named reason,
 *  still stamped so the audit sees intended vs actual every fill. */
export function sizeMismatch(i: {
  intendedLots: number | null | undefined;
  sentLots?: number | null;
  brokerQty?: number | null;
}): { mismatch: boolean; intended: number | null; sent: number | null; broker: number | null; ratio: number | null } {
  const num = (v: any) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : null);
  const intended = num(i.intendedLots), sent = num(i.sentLots), broker = num(i.brokerQty);
  const actual = broker ?? sent;
  const ratio = intended != null && actual != null ? actual / intended : null;
  return {
    mismatch: ratio != null && Math.abs(ratio - 1) > 0.01,
    intended, sent, broker, ratio,
  };
}
