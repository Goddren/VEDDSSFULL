/** Sol mechanics fix (Dec 17, 2026 audit).
 * Leaks: duplicate correlated shadow entries (dedupe was per-strategy, so
 * the same coin stacked across strategies), same-token re-entry all day
 * (cooldown was per-strategy too), stale/junk-pool entry prices, and stop
 * exits recording -52% against a ~5% stop (one bad/gap print between polls).
 * Guards key on mint identity for dedupe/cooldown only — never a per-token
 * lesson or ban (strategy/durable-condition rule untouched). Live stays
 * gated exactly as before; this only tightens entries/exits mechanics.
 * Kill switch: SOL_MECHANICS_FIX=off restores prior behavior. */
export function solMechanicsOn(): boolean {
  return process.env.SOL_MECHANICS_FIX !== 'off';
}

export interface SolMechPos {
  mint?: string;
  symbol?: string;
  strategyId?: string;
  status?: string;
  closedAt?: string | null;
  closePnlPct?: number | null;
}

/** One position per coin: any open position on the mint (any strategy)
 *  blocks a new one. Symbol is only a fallback when mint is missing. */
export function solCoinAlreadyOpen(open: SolMechPos[], mint: string, symbol?: string): boolean {
  if (!solMechanicsOn()) return false;
  return open.some(p => p.status === 'open' && (
    (!!mint && p.mint === mint) || (!mint && !!symbol && p.symbol === symbol)
  ));
}

export const SOL_REENTRY_BASE_MS = 30 * 60 * 1000;
export const SOL_REENTRY_LOSS_MS = 2 * 60 * 60 * 1000;

/** Re-entry cooldown across ALL strategies on the mint: 30m after any
 *  close, 2h after a losing close (no revenge re-entry into a dumper). */
export function solReentryBlocked(closed: SolMechPos[], mint: string, nowMs = Date.now()): boolean {
  if (!solMechanicsOn() || !mint) return false;
  return closed.some(p => {
    if (p.mint !== mint || !p.closedAt) return false;
    const age = nowMs - new Date(p.closedAt).getTime();
    if (!(age >= 0)) return false;
    const window = (p.closePnlPct != null && p.closePnlPct < 0) ? SOL_REENTRY_LOSS_MS : SOL_REENTRY_BASE_MS;
    return age < window;
  });
}

/** Entry-price freshness: scan price must agree with the by-mint reference
 *  within a tight band (default 5%, was 15%), and when a second source
 *  (Jupiter) has a print it must agree with the reference too. */
export function solEntryPriceFresh(scanPrice: number, refPrice: number, secondPrice?: number | null): boolean {
  if (!(scanPrice > 0) || !(refPrice > 0)) return false;
  const maxDiff = Number(process.env.SOL_ENTRY_FRESH_MAX_DIFF_PCT) > 0
    ? Number(process.env.SOL_ENTRY_FRESH_MAX_DIFF_PCT) : 5;
  const apart = (a: number, b: number) => (Math.abs(a - b) / Math.min(a, b)) * 100;
  if (!solMechanicsOn()) return apart(scanPrice, refPrice) <= 15;
  if (apart(scanPrice, refPrice) > maxDiff) return false;
  if (secondPrice != null && secondPrice > 0 && apart(refPrice, secondPrice) > maxDiff) return false;
  return true;
}

/** Stop-slippage guard, part 1 — velocity exit: price falling fast toward
 *  the stop between polls exits early instead of gapping through it.
 *  Fires when already at >=60% of the stop distance AND this poll dropped
 *  >=40% of the stop distance. */
export function solStopVelocityExit(args: {
  entryPrice: number; lastPrice: number; currentPrice: number; slPct: number;
}): boolean {
  if (!solMechanicsOn()) return false;
  const { entryPrice, lastPrice, currentPrice, slPct } = args;
  if (!(entryPrice > 0) || !(lastPrice > 0) || !(currentPrice > 0) || !(slPct > 0)) return false;
  const gainPct = ((currentPrice - entryPrice) / entryPrice) * 100;
  const pollDropPct = ((lastPrice - currentPrice) / entryPrice) * 100;
  return gainPct <= -0.6 * slPct && pollDropPct >= 0.4 * slPct;
}

/** Stop-slippage guard, part 2 — gap-print confirmation: a single-poll
 *  drop beyond 3x the stop distance (the -52% vs 5% stop prints) must be
 *  confirmed by a second source before it records as the exit. Real
 *  crashes confirm and exit next poll; junk-pool prints don't poison
 *  the ledger. Returns true when confirmation is required. */
export function solGapPrintNeedsConfirm(args: {
  entryPrice: number; lastPrice: number; currentPrice: number; slPct: number;
}): boolean {
  if (!solMechanicsOn()) return false;
  const { entryPrice, lastPrice, currentPrice, slPct } = args;
  if (!(entryPrice > 0) || !(lastPrice > 0) || !(currentPrice > 0) || !(slPct > 0)) return false;
  const pollDropPct = ((lastPrice - currentPrice) / entryPrice) * 100;
  return pollDropPct > 3 * slPct;
}
