// ── Sol liquidity watchdog agent (Dec 18, 2026 queue 3) ─────────────────────
// Chris's add-on: an in-app watchdog over open Sol SHADOW/PAPER positions
// that catches liquidity collapse / dead coins — no prints, stale price,
// liquidity/volume collapse, price -90%+ vs entry/mark, bad-print loops —
// stamps/alerts in the activity feed + logs + engine status, and forces a
// GRADED terminal close so the brain/ledger actually learn the loss.
//
// Why: the Dec 18 audit found 2 dead coins frozen ~24h+ (real -99.8%) while
// the DB marked them near-flat. The monitors' bad-print / unconfirmed-print
// guards `continue`d forever — even past max-hold — and unpriced max-hold
// closes recorded NO result, so nothing ever graded. A guard may be
// selective, never shut: repeated dead prints ARE the confirmation.
//
// Hard boundaries: shadow/paper only — this module never touches live
// positions, never places an order, live OFF stays OFF. Gates, sizing,
// the AI pool and mastery thresholds are untouched.
// Kill switches: SOL_LIQUIDITY_WATCHDOG=off (whole agent incl. terminal
// closes), SOL_TERMINAL_FIX=off (terminal closes only, alerts keep firing),
// SOL_BREAKEVEN_ARM_TEST=off (the +4-5% breakeven-arm test lane stamps).

const num = (n: string, d: number) => {
  const v = Number(process.env[n]);
  return Number.isFinite(v) && v > 0 ? v : d;
};

export function solLiquidityWatchdogOn(): boolean {
  return process.env.SOL_LIQUIDITY_WATCHDOG !== 'off';
}
export function solTerminalFixOn(): boolean {
  return solLiquidityWatchdogOn() && process.env.SOL_TERMINAL_FIX !== 'off';
}
export function solBreakevenArmTestOn(): boolean {
  return process.env.SOL_BREAKEVEN_ARM_TEST !== 'off';
}
/** Breakeven-arm test threshold: audit said peak 5-10% finished 0% green
 *  and lowering the partial bank was worse — test arming breakeven at
 *  +4-5% instead (shadow-stamped only, native exits unchanged). */
export function solBreakevenArmAtPct(): number {
  return Math.min(5, Math.max(4, num('SOL_BREAKEVEN_ARM_AT_PCT', 4.5)));
}

export interface SolWatchInput {
  mode: 'paper' | 'shadow';
  ageMs: number;
  maxHoldMs: number;
  entryPrice: number;
  /** Last accepted mark (pos.currentPrice before this poll). */
  lastGoodPrice: number;
  /** Fresh by-mint print this poll, or null when the coin printed nothing. */
  freshPrice: number | null;
  /** Consecutive polls rejected by the bad-print (10x spike) guard. */
  badPrintStreak?: number;
  /** Consecutive polls rejected as unconfirmed big/gap moves. */
  unconfirmedStreak?: number;
  /** Ms since the last fresh print for this mint (0 when fresh exists). */
  noPrintMs?: number;
  /** Ms the accepted mark has been bit-identical. */
  stalePriceMs?: number;
  liquidityUsd?: number | null;
  entryLiquidityUsd?: number | null;
  volume24h?: number | null;
  entryVolume24h?: number | null;
  /** True when OTHER positions printed this cycle (feed alive, coin dead —
   *  not a feed outage, so a no-print terminal close is honest). */
  feedAlive?: boolean;
}

export interface SolWatchVerdict {
  level: 'ok' | 'watch' | 'dead';
  signals: string[];
  forceClose: boolean;
  /** Terminal exit stamp, e.g. 'dead_no_prints' / 'dead_liquidity_crash'. */
  exitReason: string | null;
  /** Price to book the terminal close at (null = no force close). For a
   *  no-print dead coin this is a dust price so gross ≈ -100%, stamped
   *  as an assumed total loss — never dressed up as a real print. */
  exitPrice: number | null;
  exitGrossPct: number | null;
}

const ok = (signals: string[]): SolWatchVerdict => ({
  level: signals.length ? 'watch' : 'ok', signals,
  forceClose: false, exitReason: null, exitPrice: null, exitGrossPct: null,
});

/** Pure watchdog verdict for one open shadow/paper position. */
export function solWatchdogVerdict(i: SolWatchInput): SolWatchVerdict {
  if (!solLiquidityWatchdogOn()) return ok([]);
  const signals: string[] = [];
  const entry = i.entryPrice;
  const fresh = i.freshPrice != null && i.freshPrice > 0 ? i.freshPrice : null;
  const pastMaxHold = i.maxHoldMs > 0 && i.ageMs >= i.maxHoldMs;
  const noPrintMs = fresh ? 0 : (i.noPrintMs ?? 0);
  const badStreak = i.badPrintStreak ?? 0;
  const uncStreak = i.unconfirmedStreak ?? 0;

  const crashVsEntry = !!fresh && entry > 0 && fresh <= entry * 0.10; // -90%+
  const crashVsMark = !!fresh && i.lastGoodPrice > 0 && fresh <= i.lastGoodPrice * 0.10;
  if (crashVsEntry || crashVsMark) signals.push('price_crash_90');
  const liq = i.liquidityUsd ?? null;
  const liqCollapse = liq != null && liq >= 0 && (
    liq < num('SOL_WATCHDOG_MIN_LIQUIDITY_USD', 1000) ||
    (!!i.entryLiquidityUsd && i.entryLiquidityUsd > 0 && liq < i.entryLiquidityUsd * 0.10));
  if (liqCollapse) signals.push('liquidity_collapse');
  const vol = i.volume24h ?? null;
  const volCollapse = vol != null && !!i.entryVolume24h && i.entryVolume24h > 0
    && vol < i.entryVolume24h * 0.05;
  if (volCollapse) signals.push('volume_collapse');
  if (!fresh && noPrintMs >= num('SOL_WATCHDOG_NO_PRINT_WATCH_MIN', 30) * 60_000) signals.push('no_prints');
  if ((i.stalePriceMs ?? 0) >= num('SOL_WATCHDOG_STALE_WATCH_MIN', 60) * 60_000) signals.push('stale_price');
  if (badStreak >= 3) signals.push('bad_print_loop');
  if (uncStreak >= 3) signals.push('unconfirmed_print_loop');
  if (pastMaxHold) signals.push('past_max_hold');

  if (!solTerminalFixOn()) return { ...ok(signals), level: signals.length ? 'watch' : 'ok' };

  const dead = (exitReason: string, exitPrice: number): SolWatchVerdict => ({
    level: 'dead', signals, forceClose: true, exitReason, exitPrice,
    exitGrossPct: entry > 0 ? ((exitPrice - entry) / entry) * 100 : -100,
  });

  // 1) Repeated -90%+ prints are the confirmation the bad-print guard was
  //    waiting for. One junk print still never closes; a loop does.
  if (fresh && (crashVsEntry || crashVsMark)
      && (badStreak >= 3 || uncStreak >= 3 || pastMaxHold || liqCollapse)) {
    return dead('dead_liquidity_crash', fresh);
  }
  // 2) Bad-print / unconfirmed loop past max-hold: the guard must not loop
  //    forever. Down-junk books at the repeated print; up-junk (the
  //    +453,068% shape) books at the last accepted mark, never the junk.
  if (fresh && pastMaxHold && (badStreak >= 5 || uncStreak >= 5)) {
    return fresh < i.lastGoodPrice
      ? dead('dead_bad_print_loop', fresh)
      : dead('junk_print_terminal', i.lastGoodPrice > 0 ? i.lastGoodPrice : entry);
  }
  // 3) No prints at all past max-hold while the feed is alive for other
  //    coins: the coin is dead. Booked as an assumed total loss (dust
  //    price, gross ≈ -100%) with the honest stamp — a near-flat fake
  //    mark teaches the brain the opposite of what happened.
  if (!fresh && pastMaxHold && i.feedAlive
      && noPrintMs >= num('SOL_DEAD_NO_PRINT_MIN', 120) * 60_000) {
    return dead('dead_no_prints', entry > 0 ? entry * 1e-6 : 0);
  }
  // 4) Liquidity + volume both collapsed past max-hold: exit at the fresh
  //    mark if there is one, else the last accepted mark.
  if (pastMaxHold && liqCollapse && volCollapse) {
    return dead('dead_liquidity_collapse', fresh ?? (i.lastGoodPrice > 0 ? i.lastGoodPrice : entry));
  }
  // 5) Stale identical mark for hours + collapsed liquidity past max-hold.
  if (pastMaxHold && liqCollapse
      && (i.stalePriceMs ?? 0) >= num('SOL_DEAD_STALE_MIN', 360) * 60_000) {
    return dead('dead_stale_liquidity', fresh ?? (i.lastGoodPrice > 0 ? i.lastGoodPrice : entry));
  }
  return ok(signals);
}

// ── Breakeven-arm test lane (shadow-stamped only) ───────────────────────────
// Native learned rules arm breakeven at +8% and bank half at +15% —
// UNCHANGED. This test lane only records, per shadow close, whether a
// +4-5% breakeven arm would have fired and at what gain it would have
// exited, so the counterfactual builds on live shadow flow before any
// native exit change is even proposed.
export interface BreakevenArmState {
  armed: boolean;
  wouldExit: boolean;
  exitGainPct: number | null;
}
export function breakevenArmStep(
  s: BreakevenArmState,
  pos: { entryPrice: number; peakPrice?: number; costPct?: number },
  currentPrice: number,
): BreakevenArmState {
  if (!solBreakevenArmTestOn() || s.wouldExit) return s;
  if (!(pos.entryPrice > 0) || !(currentPrice > 0)) return s;
  const peak = Math.max(pos.peakPrice ?? pos.entryPrice, currentPrice);
  const peakGain = ((peak - pos.entryPrice) / pos.entryPrice) * 100;
  const armed = s.armed || peakGain >= solBreakevenArmAtPct();
  if (!armed) return { armed: false, wouldExit: false, exitGainPct: null };
  // Floor sits above entry by round-trip cost, same as learned rules, so
  // a test 'breakeven' exit is actually net >= 0.
  const floor = pos.entryPrice * (1 + Math.max(0, pos.costPct ?? 0) / 100);
  if (currentPrice <= floor) {
    return {
      armed: true, wouldExit: true,
      exitGainPct: ((currentPrice - pos.entryPrice) / pos.entryPrice) * 100,
    };
  }
  return { armed: true, wouldExit: false, exitGainPct: null };
}

// ── AES junk quarantine predicate ───────────────────────────────────────────
/** A spot long cannot lose more than -100% or gain thousands of % on a
 *  scan-price series; rows past this are junk prints (the +453,068% row)
 *  and must never grade into mastery/context. */
export function isSolJunkPct(grossPct: number | null | undefined, netPct?: number | null): boolean {
  const g = Number(grossPct), n = Number(netPct);
  return (Number.isFinite(g) && (g > 1000 || g < -100))
    || (netPct != null && Number.isFinite(n) && (n > 1000 || n < -101));
}
export function solAesQuarantineOn(): boolean {
  return process.env.SOL_AES_QUARANTINE !== 'off';
}

// ── In-app status surface (engine status + scanner page) ────────────────────
export interface SolWatchdogStatus {
  on: boolean;
  terminalFixOn: boolean;
  lastScanAt: string | null;
  openWatched: number;
  watchCount: number;
  deadCount: number;
  forcedCloses: number;
  lastAlerts: Array<{ at: string; symbol: string; mode: string; signals: string[]; action: string }>;
}
const _status = new Map<number, SolWatchdogStatus>();
function blankStatus(): SolWatchdogStatus {
  return {
    on: solLiquidityWatchdogOn(), terminalFixOn: solTerminalFixOn(),
    lastScanAt: null, openWatched: 0, watchCount: 0, deadCount: 0,
    forcedCloses: 0, lastAlerts: [],
  };
}
export function noteSolWatchdogScan(userId: number, openWatched: number, watchCount: number, deadCount: number): void {
  const s = _status.get(userId) ?? blankStatus();
  s.on = solLiquidityWatchdogOn(); s.terminalFixOn = solTerminalFixOn();
  s.lastScanAt = new Date().toISOString();
  s.openWatched = openWatched; s.watchCount = watchCount; s.deadCount = deadCount;
  _status.set(userId, s);
}
export function noteSolWatchdogAlert(
  userId: number,
  alert: { symbol: string; mode: string; signals: string[]; action: string; forcedClose?: boolean },
): void {
  const s = _status.get(userId) ?? blankStatus();
  if (alert.forcedClose) s.forcedCloses++;
  s.lastAlerts.unshift({
    at: new Date().toISOString(), symbol: alert.symbol, mode: alert.mode,
    signals: alert.signals, action: alert.action,
  });
  s.lastAlerts = s.lastAlerts.slice(0, 20);
  _status.set(userId, s);
  console.warn(`[SolLiquidityWatchdog] ${alert.mode} ${alert.symbol}: ${alert.signals.join(',')} → ${alert.action}`);
}
export function getSolLiquidityWatchdogStatus(userId: number): SolWatchdogStatus {
  const s = _status.get(userId) ?? blankStatus();
  return { ...s, on: solLiquidityWatchdogOn(), terminalFixOn: solTerminalFixOn() };
}
