// Kalshi perp 15-minute shadow lanes (2027-01-01, Chris's ask):
// momentum_15m + volume_profile_15m across ALL liquid Kalshi perp pairs,
// shadow/paper only, graded per pair + total (floors cell 30 / arm 50).
//
// Audit notes that shaped this build:
//  • TOP (opt_momentum) is the options runner's daily-momentum read:
//    score = 50 + min(|daily %| / 3, 1) * 50, signal at score >= 70
//    (i.e. |move| >= 1.2%). momentum_15m keeps that exact score formula
//    and floor, applied to the trailing 4h move on closed 15m bars
//    (16 bars) — same logic, 15-minute clock. It is a separate strategy
//    key so its record never blends into TOP's.
//  • The existing volume_profile crypto port already reads 15m bars
//    (96 bars) but only on the lane's top-40 universe. volume_profile_15m
//    is that same value-area breakout logic (24 bins, 70% value area,
//    recent-volume confirm, same score) as its own key across every
//    liquid pair, so pairs 41+ finally build a VP record and the grade
//    reads per pair. Cross-strategy clone dedupe still applies: one open
//    shadow per ticker+direction across all strategies, so the two VP
//    keys never double-open the same trade.
//
// Nothing here can place an order: pure signal math over bars the lane
// already fetched. Entries flow through the lane's existing machinery
// (touch entry, ATR stop, net-2R target, brain/VP/earnings/HTF/lane-split
// gates, funding + exact costs). No live switch, no gate loosening, 88
// untouched, TOP untouched, Polymarket untouched.
// Kill switch: KALSHI_15M_SHADOW=off.

export interface Bar15m { t: number; o: number; h: number; l: number; c: number; v: number }
export interface Signal15m { strategy: 'momentum_15m' | 'volume_profile_15m'; direction: 'long' | 'short'; score: number }

export const kalshi15mShadowEnabled = () => process.env.KALSHI_15M_SHADOW !== 'off';
export const KALSHI_15M_STRATEGIES = ['momentum_15m', 'volume_profile_15m'] as const;
export const KALSHI_15M_FLOORS = { cell: 30, arm: 50 } as const;

/** Per-strategy open cap for the 15m lanes: wider than the lane's 4 so
 *  closes stack across ~96 pairs, still bounded. Env-tunable. */
export function kalshi15mMaxPerStrategy(): number {
  const n = Number(process.env.KALSHI_15M_MAX_PER_STRATEGY ?? 10);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 10;
}

/** Universe cap for the 15m lanes (all liquid pairs; ~96 at build time). */
export function kalshi15mMaxTickers(): number {
  const n = Number(process.env.KALSHI_15M_MAX_TICKERS ?? 120);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 120;
}

/** TOP's exact momentum score: 50 + min(|move %| / 3, 1) * 50. */
export function momentum15mScore(movePct: number): number {
  const magnitude = Math.min(Math.abs(movePct) / 3, 1);
  return Math.round(50 + magnitude * 50);
}

/**
 * momentum_15m: TOP opt_momentum logic on the 15-minute clock.
 * Move = last closed 15m close vs the close 16 bars (4h) earlier.
 * Signal when the TOP score clears the lane confidence floor (70 =
 * |move| >= 1.2%), direction = sign of the move. Pure.
 */
export function momentum15mSignal(bars: Bar15m[], minConfidence: number): Signal15m | null {
  const LOOKBACK = 16;
  if (bars.length < LOOKBACK + 1) return null;
  const last = bars[bars.length - 1];
  const base = bars[bars.length - 1 - LOOKBACK];
  if (!(last.c > 0) || !(base.c > 0)) return null;
  const movePct = ((last.c - base.c) / base.c) * 100;
  const score = momentum15mScore(movePct);
  if (score < minConfidence) return null;
  return { strategy: 'momentum_15m', direction: movePct >= 0 ? 'long' : 'short', score };
}

/**
 * volume_profile_15m: the crypto volume_profile runner's value-area
 * breakout logic over 96 closed 15m bars (24h) — 24 bins, 70% value
 * area around POC, price outside value + recent-3 volume above average,
 * score 60 + distance-in-bins * 8 clamped 55..90, lane floor applies.
 * Pure mirror so the lane grades it on bars it already fetched.
 */
export function volumeProfile15mSignal(bars: Bar15m[], minConfidence: number): Signal15m | null {
  const c = bars.slice(-96);
  if (c.length < 40) return null;
  const price = c[c.length - 1].c;
  if (!(price > 0)) return null;
  const hi = Math.max(...c.map((b) => b.h));
  const lo = Math.min(...c.map((b) => b.l));
  if (!(hi > lo)) return null;
  const bins = 24;
  const binSize = (hi - lo) / bins;
  const vol = new Array(bins).fill(0);
  for (const b of c) {
    const tp = (b.h + b.l + b.c) / 3;
    let i = Math.floor((tp - lo) / binSize);
    i = Math.max(0, Math.min(bins - 1, i));
    vol[i] += b.v ?? 0;
  }
  const total = vol.reduce((a, b) => a + b, 0) || 1;
  let poc = 0;
  for (let i = 1; i < bins; i++) if (vol[i] > vol[poc]) poc = i;
  let inc = vol[poc];
  let loI = poc;
  let hiI = poc;
  while (inc < total * 0.7 && (loI > 0 || hiI < bins - 1)) {
    const d = loI > 0 ? vol[loI - 1] : -1;
    const u = hiI < bins - 1 ? vol[hiI + 1] : -1;
    if (u >= d) { hiI++; inc += vol[hiI]; } else { loI--; inc += vol[loI]; }
  }
  const val = lo + loI * binSize;
  const vah = lo + (hiI + 1) * binSize;
  const avgVol = total / c.length;
  const recentVol = c.slice(-3).reduce((s, b) => s + (b.v ?? 0), 0) / 3;
  const volConfirm = recentVol > avgVol;
  let direction: 'long' | 'short' | null = null;
  if (price > vah && volConfirm) direction = 'long';
  else if (price < val && volConfirm) direction = 'short';
  if (!direction) return null;
  const dist = direction === 'long' ? (price - vah) / binSize : (val - price) / binSize;
  const score = Math.round(Math.max(55, Math.min(90, 60 + dist * 8)));
  if (score < minConfidence) return null;
  return { strategy: 'volume_profile_15m', direction, score };
}

export interface Closed15mRow {
  strategy: string;
  ticker: string;
  underlying?: string | null;
  rMultiple: number | null;
  returnPct: number | null;
}

export interface Grade15m {
  strategy: string;
  pair: string; // ticker, or 'ALL' for the strategy total
  closes: number;
  avgR: number | null;
  winRate: number | null;
  /** closes still needed to the cell floor (30) / arm floor (50) */
  toCell: number;
  toArm: number;
  /** distance from avg R to the +0.2R live bar; null until closes exist */
  rShortOfBar: number | null;
}

function gradeOf(strategy: string, pair: string, rows: Closed15mRow[]): Grade15m {
  const rs = rows.map((r) => r.rMultiple).filter((r): r is number => r != null && Number.isFinite(r));
  const wins = rows.filter((r) => (r.returnPct ?? 0) > 0).length;
  const avgR = rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null;
  return {
    strategy, pair,
    closes: rows.length,
    avgR,
    winRate: rows.length ? wins / rows.length : null,
    toCell: Math.max(0, KALSHI_15M_FLOORS.cell - rows.length),
    toArm: Math.max(0, KALSHI_15M_FLOORS.arm - rows.length),
    rShortOfBar: avgR == null ? null : Math.max(0, 0.2 - avgR),
  };
}

/** Per-pair + total grading for the two 15m lanes. Pure. */
export function summarizeKalshi15m(rows: Closed15mRow[]): { totals: Grade15m[]; perPair: Grade15m[] } {
  const mine = rows.filter((r) => (KALSHI_15M_STRATEGIES as readonly string[]).includes(r.strategy));
  const totals = KALSHI_15M_STRATEGIES.map((s) => gradeOf(s, 'ALL', mine.filter((r) => r.strategy === s)));
  const byPair = new Map<string, Closed15mRow[]>();
  for (const r of mine) {
    const k = `${r.strategy}|${r.ticker}`;
    (byPair.get(k) ?? byPair.set(k, []).get(k)!).push(r);
  }
  const perPair = Array.from(byPair.entries())
    .map(([k, rs]) => gradeOf(k.split('|')[0], k.split('|')[1], rs))
    .sort((a, b) => b.closes - a.closes);
  return { totals, perPair };
}

export function kalshi15mHealth() {
  return {
    enabled: kalshi15mShadowEnabled(),
    strategies: [...KALSHI_15M_STRATEGIES],
    timeframe: '15m',
    universe: 'all liquid Kalshi perp pairs (same liquidity floors as the lane, cap KALSHI_15M_MAX_TICKERS)',
    maxTickers: kalshi15mMaxTickers(),
    maxPerStrategy: kalshi15mMaxPerStrategy(),
    floors: { ...KALSHI_15M_FLOORS },
    note: 'momentum_15m = TOP opt_momentum score logic on trailing 4h of closed 15m bars; volume_profile_15m = value-area breakout on 96x15m bars. Shadow/paper only, same guards, clone dedupe applies, no live switch, 88/TOP untouched. Kill: KALSHI_15M_SHADOW=off.',
  };
}
