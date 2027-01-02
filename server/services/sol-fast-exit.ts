// Sol fast-exit scalp — SHADOW ONLY (Chris, Jan 1 2027).
//
// The ask: in and out within seconds, bank profit into USDC so it locks,
// exit accuracy over entry hype. Honest limits: Sol scan data is not a
// tick feed — entries price off the by-mint reference and exits poll on
// the shadow monitor cadence, so "seconds" means a 30–90s clock graded
// on real polled prints, never reconstructed ticks. The sweep leg is a
// labeled proxy (dip + 1h reclaim + buy dominance); there is no candle
// sweep feed for these tokens and none is invented.
//
// Rules: entry only on sweep-proxy + volume burst (txns last hour vs
// the 24h hourly average) + liquidity floor, on top of every existing
// shadow guard (fresh reference price, one coin open, cooldowns, cost
// floor, lesson/improvement gates). Exit: bank 1/3 into USDC at +0.5R,
// 1/3 at +1R (R = the position's stop %), trail the last 1/3 at
// peak − 0.5R with a breakeven floor once +1R banked, hard time stop
// at 90s, stop at −1R. Costs: the stamped round-trip cost plus half a
// round trip per extra ladder sell — every simulated USDC sell pays
// fees/slippage, nothing is free. Own shadow record vs momentum_surfer,
// floors cell 30 / arm 50. Sol live stays OFF; no wallet, no funds,
// no auto switch touched. Kill: SOL_FAST_EXIT_SCALP=off.

export const FAST_EXIT_ID = 'fast_exit_scalp';
export const FAST_EXIT_TIME_STOP_SEC = 90;
export const FAST_EXIT_MIN_LIQ_USD = Number(process.env.SOL_FAST_EXIT_MIN_LIQ_USD ?? 25000);
export const FAST_EXIT_MIN_VOL24H = Number(process.env.SOL_FAST_EXIT_MIN_VOL24H ?? 50000);
export const FAST_EXIT_MIN_BUY_RATIO_1H = Number(process.env.SOL_FAST_EXIT_MIN_BUY_RATIO_1H ?? 0.62);
export const FAST_EXIT_MIN_BURST = Number(process.env.SOL_FAST_EXIT_MIN_BURST ?? 3);

export function fastExitOn(): boolean {
  return process.env.SOL_FAST_EXIT_SCALP !== 'off';
}

export interface FastExitToken {
  priceChange1h?: number | null;
  priceChange24h: number;
  volume24h: number;
  liquidity?: number | null;
  txnsH1?: { buys: number; sells: number } | null;
  txns24h: { buys: number; sells: number };
}

/** Sweep-proxy + volume-burst entry gate. Pure; unit-checked. */
export function passesFastExitGate(t: FastExitToken): boolean {
  if ((t.liquidity ?? 0) < FAST_EXIT_MIN_LIQ_USD) return false;
  if (t.volume24h < FAST_EXIT_MIN_VOL24H) return false;
  // Sweep proxy: dipped on the day, reclaiming on the hour, not extended.
  if (t.priceChange24h < -15 || t.priceChange24h > 10) return false;
  const chg1h = t.priceChange1h ?? 0;
  if (chg1h < 0 || chg1h > 25) return false;
  const h1 = t.txnsH1;
  if (!h1) return false;
  const h1Total = h1.buys + h1.sells;
  if (h1Total < 20) return false; // too thin to judge the burst
  if (h1.buys / h1Total <= FAST_EXIT_MIN_BUY_RATIO_1H) return false;
  // Volume burst: last-hour txn pace vs the 24h hourly average.
  const d1Total = t.txns24h.buys + t.txns24h.sells;
  if (d1Total <= 0) return false;
  const burst = h1Total / (d1Total / 24);
  return burst >= FAST_EXIT_MIN_BURST;
}

export interface FastExitState {
  /** Banked ladder legs: fraction of original size + gain % at bank. */
  banked: Array<{ frac: number; gainPct: number }>;
  peakGainPct: number;
}

export function newFastExitState(): FastExitState {
  return { banked: [], peakGainPct: 0 };
}

export interface FastExitStep {
  action: 'hold' | 'exit';
  reason: 'ladder_trail' | 'time_stop' | 'stop' | null;
  /** Leg banked this step, if any. */
  bankedNow: { frac: number; gainPct: number } | null;
}

/** One exit-monitor step. R = slPct (stop %). Pure; unit-checked. */
export function fastExitStep(
  st: FastExitState,
  gainPct: number,
  ageSec: number,
  slPct: number,
): FastExitStep {
  const R = slPct > 0 ? slPct : 10;
  if (gainPct > st.peakGainPct) st.peakGainPct = gainPct;
  // Stop first — a gap through −1R exits whole, ladder or not.
  if (gainPct <= -R) return { action: 'exit', reason: 'stop', bankedNow: null };
  // Ladder: 1/3 into USDC at +0.5R, next 1/3 at +1R.
  let bankedNow: FastExitStep['bankedNow'] = null;
  const legs = st.banked.length;
  if (legs === 0 && gainPct >= 0.5 * R) bankedNow = { frac: 1 / 3, gainPct };
  else if (legs === 1 && gainPct >= 1.0 * R) bankedNow = { frac: 1 / 3, gainPct };
  if (bankedNow) st.banked.push(bankedNow);
  // Trail the remainder once anything banked: peak − 0.5R, and once
  // +1R banked the floor never drops below breakeven.
  if (st.banked.length > 0) {
    let floor = st.peakGainPct - 0.5 * R;
    if (st.banked.length >= 2) floor = Math.max(floor, 0);
    if (gainPct <= floor && !bankedNow) {
      return { action: 'exit', reason: 'ladder_trail', bankedNow };
    }
  }
  if (ageSec >= FAST_EXIT_TIME_STOP_SEC) {
    return { action: 'exit', reason: 'time_stop', bankedNow };
  }
  return { action: 'hold', reason: null, bankedNow };
}

/** Whole-position gross gain %: banked legs locked + remainder at mark. */
export function fastExitBlendGain(st: FastExitState, rawGainPct: number): number {
  const bankedFrac = st.banked.reduce((s, b) => s + b.frac, 0);
  const bankedGain = st.banked.reduce((s, b) => s + b.frac * b.gainPct, 0);
  return bankedGain + Math.max(0, 1 - bankedFrac) * rawGainPct;
}

/** Total modeled cost %: stamped round trip + half a round trip per
 *  extra ladder sell (fees/slippage on every simulated USDC exit). */
export function fastExitCostPct(st: FastExitState, roundTripCostPct: number): number {
  return roundTripCostPct * (1 + 0.5 * st.banked.length);
}

export function fastExitHealth() {
  return {
    enabled: fastExitOn(),
    strategy: FAST_EXIT_ID,
    mode: 'shadow_only',
    entry: 'sweep proxy (24h dip, 1h reclaim, buy ratio 1h >62%) + volume burst >=3x hourly pace + liquidity >=$25k, on top of existing shadow guards',
    exit: 'bank 1/3 into USDC at +0.5R, 1/3 at +1R, trail remainder peak-0.5R (breakeven floor after +1R), hard 90s time stop, -1R stop',
    costs: 'stamped round-trip + half round-trip per ladder sell (fees/slippage modeled)',
    floors: { cell: 30, arm: 50 },
    vs: 'momentum_surfer',
    kill: 'SOL_FAST_EXIT_SCALP=off',
    note: 'Sol live OFF, no wallet/funds, exits graded on polled prints — no tick reconstruction',
  };
}
