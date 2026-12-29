export interface CandleData {
  o: number;
  h: number;
  l: number;
  c: number;
  v?: number;
  t?: number | string;
}

export interface AdvancedIndicators {
  adx?: { value: number; plusDI: number; minusDI: number; trend: string; signal: string };
  rsi?: { value: number; trend: 'oversold' | 'overbought' | 'neutral' };
  macd?: { macd: number; signal: number; histogram: number; trend: 'bullish' | 'bearish' | 'neutral' };
  stochastic?: { k: number; d: number; status: string; signal: string };
  vwap?: { value: number; priceRelation: string; signal: string };
  obv?: { value: number; trend: string; divergence: string };
  pivotPoints?: { pp: number; r1: number; r2: number; r3: number; s1: number; s2: number; s3: number };
  fibonacci?: { trend: string; levels: { level: string; price: number }[]; nearestLevel: string; nearestPrice: number };
  supportResistance?: { supports: number[]; resistances: number[]; nearestSupport: number; nearestResistance: number };
  candlePatterns?: string[];
  sessionContext?: { session: string; dayOfWeek: string; hourUTC: number; isSessionOpen: boolean; distanceFromSessionHigh: number; distanceFromSessionLow: number };
  volatilityContext?: { currentATR: number; atr30Avg: number; volatilityPercentile: string; isExpanding: boolean };
  swingPoints?: { lastSwingHigh: number; lastSwingLow: number; swingHighIndex: number; swingLowIndex: number };
  volumeProfile?: { avgVolume: number; currentVolume: number; volumeRatio: number; volumeTrend: string; poc?: number; vah?: number; val?: number; pocStrength?: number; bins?: number[]; profileHigh?: number; profileLow?: number };
  cvd?: {
    cumulativeDelta: number;
    deltaPerBar: number;
    cvdTrend: 'RISING' | 'FALLING' | 'FLAT';
    cvdDivergence: 'BULLISH' | 'BEARISH' | 'NONE';
    aggressionSide: 'BUYERS' | 'SELLERS' | 'NEUTRAL';
    aggressionStrength: 'STRONG' | 'MODERATE' | 'WEAK';
    signal: 'BUY' | 'SELL' | 'NEUTRAL';
  };
  locationAggression?: {
    location: 'PREMIUM' | 'HIGH_VALUE' | 'FAIR_VALUE' | 'LOW_VALUE' | 'DISCOUNT';
    locationDescription: string;
    locationBias: 'BUY' | 'SELL' | 'NEUTRAL';
    aggression: 'STRONG_BUY' | 'BUY' | 'NEUTRAL' | 'SELL' | 'STRONG_SELL';
    alignment: 'ALIGNED' | 'CONFLICTED' | 'NEUTRAL';
    confidenceVotes: number;
    note: string;
  };
  keltner?: {
    upper: number;
    middle: number;
    lower: number;
    bandwidth: number;
    position: 'ABOVE_UPPER' | 'NEAR_UPPER' | 'INSIDE' | 'NEAR_LOWER' | 'BELOW_LOWER';
    squeeze: boolean;
    volatilityPhase: 'EXPANSION' | 'CONTRACTION' | 'SQUEEZE';
    signal: 'BUY' | 'SELL' | 'NEUTRAL';
    note: string;
  };
  recentTradeContext?: { openPositionsOnSymbol: number; recentWinRate: number; recentTradeCount: number; avgHoldingPeriod: string };
  breakoutDetection?: {
    isBreakoutWindow: boolean;
    session: string;
    minutesSinceOpen: number;
    preSessionRange: { high: number; low: number; range: number };
    breakoutDetected: boolean;
    breakoutDirection: 'BULLISH' | 'BEARISH' | 'NONE';
    breakoutStrength: 'STRONG' | 'MODERATE' | 'WEAK' | 'NONE';
    priceVsRange: string;
    breakoutDistance: number;
    volumeConfirmed: boolean;
    signal: 'BUY' | 'SELL' | 'NEUTRAL';
    approachingBreakout?: boolean;
    approachingDirection?: 'BULLISH' | 'BEARISH' | 'NONE';
    rangePosition?: number;
  };
}

export function calculateADX(candles: CandleData[], period: number = 14): AdvancedIndicators['adx'] {
  if (candles.length < period + 1) return undefined;
  const chronological = [...candles].reverse();
  const trList: number[] = [];
  const plusDMList: number[] = [];
  const minusDMList: number[] = [];

  for (let i = 1; i < chronological.length; i++) {
    const high = chronological[i].h;
    const low = chronological[i].l;
    const prevClose = chronological[i - 1].c;
    const prevHigh = chronological[i - 1].h;
    const prevLow = chronological[i - 1].l;

    trList.push(Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose)));
    const plusDM = high - prevHigh > prevLow - low ? Math.max(high - prevHigh, 0) : 0;
    const minusDM = prevLow - low > high - prevHigh ? Math.max(prevLow - low, 0) : 0;
    plusDMList.push(plusDM);
    minusDMList.push(minusDM);
  }

  if (trList.length < period) return undefined;

  let atr = trList.slice(0, period).reduce((a, b) => a + b, 0) / period;
  let smoothPlusDM = plusDMList.slice(0, period).reduce((a, b) => a + b, 0) / period;
  let smoothMinusDM = minusDMList.slice(0, period).reduce((a, b) => a + b, 0) / period;

  for (let i = period; i < trList.length; i++) {
    atr = (atr * (period - 1) + trList[i]) / period;
    smoothPlusDM = (smoothPlusDM * (period - 1) + plusDMList[i]) / period;
    smoothMinusDM = (smoothMinusDM * (period - 1) + minusDMList[i]) / period;
  }

  // A dead ATR (0/NaN — malformed or flat candles) collapses every DI and DX to 0,
  // which used to be returned as `{ value: 0, trend: 'WEAK' }`. Downstream that
  // phantom zero read as a genuine "ranging market": it applied the 0.8 ADX penalty
  // to every directional confidence, told the quant agent "ADX 0 ranging ✗", and
  // fed `adx: {value: 0}` to the LLM — so the reasoning treated broken data as a
  // real regime. Return undefined (callers already guard `if (advanced.adx)`) so
  // a missing ADX is treated as MISSING, not as a market condition.
  if (!(atr > 0)) return undefined;

  const plusDI = atr > 0 ? (smoothPlusDM / atr) * 100 : 0;
  const minusDI = atr > 0 ? (smoothMinusDM / atr) * 100 : 0;
  const dx = (plusDI + minusDI) > 0 ? Math.abs(plusDI - minusDI) / (plusDI + minusDI) * 100 : 0;

  const dxList: number[] = [];
  let tempATR = trList.slice(0, period).reduce((a, b) => a + b, 0) / period;
  let tempPlusDM = plusDMList.slice(0, period).reduce((a, b) => a + b, 0) / period;
  let tempMinusDM = minusDMList.slice(0, period).reduce((a, b) => a + b, 0) / period;

  for (let i = period; i < trList.length; i++) {
    tempATR = (tempATR * (period - 1) + trList[i]) / period;
    tempPlusDM = (tempPlusDM * (period - 1) + plusDMList[i]) / period;
    tempMinusDM = (tempMinusDM * (period - 1) + minusDMList[i]) / period;
    const pdi = tempATR > 0 ? (tempPlusDM / tempATR) * 100 : 0;
    const mdi = tempATR > 0 ? (tempMinusDM / tempATR) * 100 : 0;
    dxList.push((pdi + mdi) > 0 ? Math.abs(pdi - mdi) / (pdi + mdi) * 100 : 0);
  }

  let adxValue = dx;
  if (dxList.length >= period) {
    adxValue = dxList.slice(0, period).reduce((a, b) => a + b, 0) / period;
    for (let i = period; i < dxList.length; i++) {
      adxValue = (adxValue * (period - 1) + dxList[i]) / period;
    }
  }

  const trend = adxValue > 50 ? 'VERY STRONG' : adxValue > 25 ? 'STRONG' : adxValue > 20 ? 'MODERATE' : 'WEAK';
  const signal = plusDI > minusDI ? 'BUY' : minusDI > plusDI ? 'SELL' : 'NEUTRAL';

  return {
    value: Math.round(adxValue * 100) / 100,
    plusDI: Math.round(plusDI * 100) / 100,
    minusDI: Math.round(minusDI * 100) / 100,
    trend,
    signal
  };
}

export function calculateStochastic(candles: CandleData[], kPeriod: number = 14, dPeriod: number = 3): AdvancedIndicators['stochastic'] {
  if (candles.length < kPeriod) return undefined;

  const chronological = [...candles].reverse();
  const kValues: number[] = [];
  for (let i = kPeriod - 1; i < chronological.length; i++) {
    const window = chronological.slice(i - kPeriod + 1, i + 1);
    const highest = Math.max(...window.map(c => c.h));
    const lowest = Math.min(...window.map(c => c.l));
    const close = chronological[i].c;
    kValues.push(highest !== lowest ? ((close - lowest) / (highest - lowest)) * 100 : 50);
  }

  const k = kValues[kValues.length - 1];
  const d = kValues.length >= dPeriod ? kValues.slice(-dPeriod).reduce((a, b) => a + b, 0) / dPeriod : k;

  const status = k > 80 ? 'OVERBOUGHT' : k < 20 ? 'OVERSOLD' : 'NEUTRAL';
  let signal = 'NEUTRAL';
  if (k < 20 && k > d) signal = 'BUY';
  else if (k > 80 && k < d) signal = 'SELL';

  return {
    k: Math.round(k * 100) / 100,
    d: Math.round(d * 100) / 100,
    status,
    signal
  };
}

export function calculateVWAP(candles: CandleData[]): AdvancedIndicators['vwap'] {
  if (candles.length < 2) return undefined;

  let cumulativeTPV = 0;
  let cumulativeVolume = 0;

  for (let i = candles.length - 1; i >= 0; i--) {
    const tp = (candles[i].h + candles[i].l + candles[i].c) / 3;
    const vol = candles[i].v || 1;
    cumulativeTPV += tp * vol;
    cumulativeVolume += vol;
  }

  const vwapValue = cumulativeVolume > 0 ? cumulativeTPV / cumulativeVolume : candles[0].c;
  const currentPrice = candles[0].c;
  const priceRelation = currentPrice > vwapValue * 1.001 ? 'ABOVE' : currentPrice < vwapValue * 0.999 ? 'BELOW' : 'AT';
  const signal = priceRelation === 'ABOVE' ? 'BUY' : priceRelation === 'BELOW' ? 'SELL' : 'NEUTRAL';

  return {
    value: Math.round(vwapValue * 100000) / 100000,
    priceRelation,
    signal
  };
}

export function calculateOBV(candles: CandleData[]): AdvancedIndicators['obv'] {
  if (candles.length < 5) return undefined;

  let obv = 0;
  const obvValues: number[] = [0];

  for (let i = candles.length - 2; i >= 0; i--) {
    const vol = candles[i].v || 0;
    if (candles[i].c > candles[i + 1].c) obv += vol;
    else if (candles[i].c < candles[i + 1].c) obv -= vol;
    obvValues.push(obv);
  }

  const recent = obvValues.slice(-5);
  const avgRecent = recent.reduce((a, b) => a + b, 0) / recent.length;
  const trend = obv > avgRecent * 1.05 ? 'RISING' : obv < avgRecent * 0.95 ? 'FALLING' : 'FLAT';

  const priceRising = candles[0].c > candles[Math.min(4, candles.length - 1)].c;
  const obvRising = trend === 'RISING';
  let divergence = 'NONE';
  if (priceRising && !obvRising) divergence = 'BEARISH';
  else if (!priceRising && obvRising) divergence = 'BULLISH';

  return { value: Math.round(obv), trend, divergence };
}

export function calculatePivotPoints(candles: CandleData[]): AdvancedIndicators['pivotPoints'] {
  if (candles.length < 2) return undefined;

  const prevCandle = candles[1];
  const pp = (prevCandle.h + prevCandle.l + prevCandle.c) / 3;
  const r1 = 2 * pp - prevCandle.l;
  const s1 = 2 * pp - prevCandle.h;
  const r2 = pp + (prevCandle.h - prevCandle.l);
  const s2 = pp - (prevCandle.h - prevCandle.l);
  const r3 = prevCandle.h + 2 * (pp - prevCandle.l);
  const s3 = prevCandle.l - 2 * (prevCandle.h - pp);

  const round = (n: number) => Math.round(n * 100000) / 100000;
  return { pp: round(pp), r1: round(r1), r2: round(r2), r3: round(r3), s1: round(s1), s2: round(s2), s3: round(s3) };
}

export function calculateFibonacci(candles: CandleData[], lookback: number = 50): AdvancedIndicators['fibonacci'] {
  const len = Math.min(lookback, candles.length);
  if (len < 5) return undefined;

  const slice = candles.slice(0, len);
  const highest = Math.max(...slice.map(c => c.h));
  const lowest = Math.min(...slice.map(c => c.l));
  const currentPrice = candles[0].c;

  const isUptrend = candles[0].c > candles[len - 1].c;
  const diff = highest - lowest;
  if (diff === 0) return undefined;

  const fibLevels = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
  const levels = fibLevels.map(fib => ({
    level: `${(fib * 100).toFixed(1)}%`,
    price: Math.round((isUptrend ? highest - diff * fib : lowest + diff * fib) * 100000) / 100000,
  }));

  let nearestIdx = 0;
  let nearestDist = Infinity;
  levels.forEach((l, i) => {
    const dist = Math.abs(currentPrice - l.price);
    if (dist < nearestDist) { nearestDist = dist; nearestIdx = i; }
  });

  return {
    trend: isUptrend ? 'UPTREND' : 'DOWNTREND',
    levels,
    nearestLevel: levels[nearestIdx].level,
    nearestPrice: levels[nearestIdx].price,
  };
}

export function findSupportResistance(candles: CandleData[], lookback: number = 50): AdvancedIndicators['supportResistance'] {
  const len = Math.min(lookback, candles.length);
  if (len < 10) return undefined;

  const currentPrice = candles[0].c;
  const levels: number[] = [];

  for (let i = 2; i < len - 2; i++) {
    if (candles[i].h > candles[i - 1].h && candles[i].h > candles[i - 2].h &&
        candles[i].h > candles[i + 1].h && candles[i].h > candles[i + 2].h) {
      levels.push(candles[i].h);
    }
    if (candles[i].l < candles[i - 1].l && candles[i].l < candles[i - 2].l &&
        candles[i].l < candles[i + 1].l && candles[i].l < candles[i + 2].l) {
      levels.push(candles[i].l);
    }
  }

  const clustered: number[] = [];
  const tolerance = currentPrice * 0.001;
  for (const level of levels.sort((a, b) => a - b)) {
    if (clustered.length === 0 || Math.abs(level - clustered[clustered.length - 1]) > tolerance) {
      clustered.push(Math.round(level * 100000) / 100000);
    }
  }

  const supports = clustered.filter(l => l < currentPrice).slice(-3);
  const resistances = clustered.filter(l => l > currentPrice).slice(0, 3);

  return {
    supports,
    resistances,
    nearestSupport: supports.length > 0 ? supports[supports.length - 1] : 0,
    nearestResistance: resistances.length > 0 ? resistances[0] : 0,
  };
}

export function detectCandlePatterns(candles: CandleData[]): string[] {
  if (candles.length < 3) return [];
  const patterns: string[] = [];
  const c0 = candles[0];
  const c1 = candles[1];
  const c2 = candles[2];

  const bodySize = (c: CandleData) => Math.abs(c.c - c.o);
  const candleRange = (c: CandleData) => c.h - c.l;
  const isBullish = (c: CandleData) => c.c > c.o;
  const isBearish = (c: CandleData) => c.c < c.o;
  const upperWick = (c: CandleData) => c.h - Math.max(c.o, c.c);
  const lowerWick = (c: CandleData) => Math.min(c.o, c.c) - c.l;

  const range0 = candleRange(c0);
  const body0 = bodySize(c0);
  const body1 = bodySize(c1);

  if (range0 > 0 && body0 / range0 < 0.1) {
    patterns.push('Doji');
  }

  if (range0 > 0) {
    const lw = lowerWick(c0);
    const uw = upperWick(c0);
    if (lw > body0 * 2 && uw < body0 * 0.5 && isBullish(c0)) {
      patterns.push('Hammer (Bullish)');
    }
    if (uw > body0 * 2 && lw < body0 * 0.5 && isBearish(c0)) {
      patterns.push('Shooting Star (Bearish)');
    }
  }

  if (isBearish(c1) && isBullish(c0) && c0.c > c1.o && c0.o < c1.c && body0 > body1 * 0.5) {
    patterns.push('Bullish Engulfing');
  }
  if (isBullish(c1) && isBearish(c0) && c0.c < c1.o && c0.o > c1.c && body0 > body1 * 0.5) {
    patterns.push('Bearish Engulfing');
  }

  if (candles.length >= 3) {
    if (isBearish(c2) && bodySize(c2) > 0 &&
        bodySize(c1) < bodySize(c2) * 0.3 &&
        isBullish(c0) && c0.c > (c2.o + c2.c) / 2) {
      patterns.push('Morning Star (Bullish)');
    }
    if (isBullish(c2) && bodySize(c2) > 0 &&
        bodySize(c1) < bodySize(c2) * 0.3 &&
        isBearish(c0) && c0.c < (c2.o + c2.c) / 2) {
      patterns.push('Evening Star (Bearish)');
    }
  }

  if (range0 > 0 && body0 / range0 < 0.3 && upperWick(c0) > range0 * 0.3 && lowerWick(c0) > range0 * 0.3) {
    patterns.push('Spinning Top');
  }

  if (body0 > 0) {
    const avgBody = candles.slice(0, 10).reduce((s, c) => s + bodySize(c), 0) / Math.min(10, candles.length);
    if (body0 > avgBody * 2 && isBullish(c0)) patterns.push('Strong Bullish Candle');
    if (body0 > avgBody * 2 && isBearish(c0)) patterns.push('Strong Bearish Candle');
  }

  return patterns;
}

export function findSwingPoints(candles: CandleData[], lookback: number = 30): AdvancedIndicators['swingPoints'] {
  const len = Math.min(lookback, candles.length);
  if (len < 5) return undefined;

  let swingHigh = candles[0].h, swingHighIdx = 0;
  let swingLow = candles[0].l, swingLowIdx = 0;

  for (let i = 2; i < len - 2; i++) {
    if (candles[i].h > candles[i - 1].h && candles[i].h > candles[i - 2].h &&
        candles[i].h > candles[i + 1].h && candles[i].h > candles[i + 2].h) {
      if (swingHighIdx === 0 || i < swingHighIdx) {
        swingHigh = candles[i].h;
        swingHighIdx = i;
      }
      break;
    }
  }

  for (let i = 2; i < len - 2; i++) {
    if (candles[i].l < candles[i - 1].l && candles[i].l < candles[i - 2].l &&
        candles[i].l < candles[i + 1].l && candles[i].l < candles[i + 2].l) {
      if (swingLowIdx === 0 || i < swingLowIdx) {
        swingLow = candles[i].l;
        swingLowIdx = i;
      }
      break;
    }
  }

  return {
    lastSwingHigh: Math.round(swingHigh * 100000) / 100000,
    lastSwingLow: Math.round(swingLow * 100000) / 100000,
    swingHighIndex: swingHighIdx,
    swingLowIndex: swingLowIdx,
  };
}

export function getSessionContext(symbol: string): AdvancedIndicators['sessionContext'] {
  const now = new Date();
  const hourUTC = now.getUTCHours();
  const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const dayOfWeek = days[now.getUTCDay()];

  let session = 'OFF';
  let isSessionOpen = false;

  if (hourUTC >= 0 && hourUTC < 9) { session = 'ASIAN'; isSessionOpen = true; }
  else if (hourUTC >= 7 && hourUTC < 16) { session = 'LONDON'; isSessionOpen = true; }
  else if (hourUTC >= 13 && hourUTC < 22) { session = 'NEW_YORK'; isSessionOpen = true; }

  if (hourUTC >= 13 && hourUTC < 16) session = 'LONDON_NY_OVERLAP';
  if (hourUTC >= 7 && hourUTC < 9) session = 'ASIAN_LONDON_OVERLAP';

  if (dayOfWeek === 'Saturday' || dayOfWeek === 'Sunday') {
    isSessionOpen = false;
    session = 'WEEKEND';
  }

  return {
    session,
    dayOfWeek,
    hourUTC,
    isSessionOpen,
    distanceFromSessionHigh: 0,
    distanceFromSessionLow: 0,
  };
}

export function calculateVolatilityContext(candles: CandleData[], currentATR: number): AdvancedIndicators['volatilityContext'] {
  if (candles.length < 30) return undefined;

  const atrValues: number[] = [];
  for (let start = 0; start <= candles.length - 15; start++) {
    let sum = 0;
    for (let i = start; i < start + 14 && i < candles.length - 1; i++) {
      const tr = Math.max(
        candles[i].h - candles[i].l,
        Math.abs(candles[i].h - candles[i + 1].c),
        Math.abs(candles[i].l - candles[i + 1].c)
      );
      sum += tr;
    }
    atrValues.push(sum / 14);
  }

  const atr30Avg = atrValues.slice(0, 30).reduce((a, b) => a + b, 0) / Math.min(30, atrValues.length);
  const ratio = atr30Avg > 0 ? currentATR / atr30Avg : 1;

  const volatilityPercentile = ratio > 1.5 ? 'VERY HIGH' : ratio > 1.2 ? 'HIGH' : ratio > 0.8 ? 'NORMAL' : 'LOW';
  const isExpanding = atrValues.length >= 3 && atrValues[0] > atrValues[1] && atrValues[1] > atrValues[2];

  return {
    currentATR: Math.round(currentATR * 100000) / 100000,
    atr30Avg: Math.round(atr30Avg * 100000) / 100000,
    volatilityPercentile,
    isExpanding,
  };
}

export function calculateVolumeProfile(candles: CandleData[]): AdvancedIndicators['volumeProfile'] {
  if (candles.length < 5) return undefined;

  const totalVol = candles.reduce((s, c) => s + (c.v || 0), 0);
  const avgVolume = totalVol / candles.length;
  const currentVolume = candles[0].v || 0;
  const volumeRatio = avgVolume > 0 ? currentVolume / avgVolume : 1;

  const recentAvg = candles.slice(0, 5).reduce((s, c) => s + (c.v || 0), 0) / 5;
  const olderAvg = candles.slice(5, 15).reduce((s, c) => s + (c.v || 0), 0) / Math.min(10, Math.max(1, candles.length - 5));
  const volumeTrend = recentAvg > olderAvg * 1.2 ? 'INCREASING' : recentAvg < olderAvg * 0.8 ? 'DECREASING' : 'STABLE';

  // ── True Volume Profile: POC, VAH, VAL ───────────────────────────────────
  const vp = computeTrueVolumeProfile(candles);

  return {
    avgVolume: Math.round(avgVolume),
    currentVolume: Math.round(currentVolume),
    volumeRatio: Math.round(volumeRatio * 100) / 100,
    volumeTrend,
    poc: vp?.poc,
    vah: vp?.vah,
    val: vp?.val,
    pocStrength: vp?.pocStrength,
    // Dec 29 shapes pack: normalized profile bins (bottom→top shares)
    // + range, so shape classifier reads the real distribution.
    bins: vp?.bins,
    profileHigh: vp?.profileHigh,
    profileLow: vp?.profileLow,
  };
}

/**
 * Compute true volume profile from candle data.
 * Returns POC (Point of Control), VAH/VAL (70% Value Area High/Low), and pocStrength (% of total vol at POC).
 * Works on any instrument — uses relative price buckets.
 */
export function computeTrueVolumeProfile(candles: CandleData[]): { poc: number; vah: number; val: number; pocStrength: number; bins: number[]; profileHigh: number; profileLow: number } | undefined {
  if (candles.length < 10) return undefined;

  // Skip candles with non-finite h/l/c/v — a single NaN/Infinity poisons the
  // price range (Math.max/min propagate NaN) and the volume total.
  const usable = candles.filter(c =>
    Number.isFinite(c.h) && Number.isFinite(c.l) && Number.isFinite(c.c) &&
    (c.v === undefined || Number.isFinite(c.v)));
  if (usable.length < 10) return undefined;

  const NUM_BUCKETS = 50;
  const priceHigh = Math.max(...usable.map(c => c.h));
  const priceLow  = Math.min(...usable.map(c => c.l));
  const priceRange = priceHigh - priceLow;
  const totalVol   = usable.reduce((s, c) => s + (c.v || 0), 0);

  if (!Number.isFinite(priceRange) || !Number.isFinite(totalVol) || priceRange <= 0 || totalVol === 0) return undefined;

  const bucketSize = priceRange / NUM_BUCKETS;
  const buckets: number[] = new Array(NUM_BUCKETS).fill(0);

  for (const candle of usable) {
    const vol = candle.v || 0;
    if (vol === 0) continue;
    const candleRange = candle.h - candle.l;
    if (candleRange <= 0) {
      // Zero-range candle — put all volume in the closest bucket
      const bi = Math.min(Math.floor((candle.c - priceLow) / bucketSize), NUM_BUCKETS - 1);
      if (bi >= 0) buckets[bi] += vol;
      continue;
    }
    // Distribute volume evenly across price buckets the candle spans
    const startBi = Math.max(0, Math.floor((candle.l - priceLow) / bucketSize));
    const endBi   = Math.min(NUM_BUCKETS - 1, Math.floor((candle.h - priceLow) / bucketSize));
    const span    = endBi - startBi + 1;
    const volPerBucket = vol / span;
    for (let bi = startBi; bi <= endBi; bi++) {
      buckets[bi] += volPerBucket;
    }
  }

  // POC = bucket index with max volume
  const maxVol  = Math.max(...buckets);
  const pocIdx  = buckets.indexOf(maxVol);
  const poc     = priceLow + (pocIdx + 0.5) * bucketSize;
  const pocStrength = Math.round((maxVol / totalVol) * 100);

  // Value Area = 70% of total volume, expanded outward from POC.
  // Termination is STRUCTURAL, not data-dependent: every iteration strictly
  // moves loIdx down or hiIdx up (an exhausted side is never re-selected),
  // and the loop is hard-capped at NUM_BUCKETS iterations — expanding from
  // any POC to both edges takes at most NUM_BUCKETS - 1 moves. The previous
  // version compared neighbor volumes with an exhausted side counting as 0:
  // with the POC at bucket 0 and bucket 1 empty it picked the low side
  // (0 >= 0), loIdx stayed 0 and vaVol grew by 0 — an infinite loop that
  // froze the whole process (production stall capture, 2026-11-18T00:13:34Z).
  let vaVol = maxVol;
  let loIdx = pocIdx, hiIdx = pocIdx;
  const vaTarget = totalVol * 0.70;
  for (let iter = 0; iter < NUM_BUCKETS && vaVol < vaTarget; iter++) {
    const canLo = loIdx > 0;
    const canHi = hiIdx < NUM_BUCKETS - 1;
    if (!canLo && !canHi) break;
    const loNext = canLo ? buckets[loIdx - 1] : 0;
    const hiNext = canHi ? buckets[hiIdx + 1] : 0;
    if (canLo && (!canHi || loNext >= hiNext)) {
      // Larger neighbor wins; ties prefer the low side. When the low side is
      // the only side left it expands even into empty buckets.
      loIdx--;
      vaVol += loNext;
    } else {
      // High side is larger, or the low side is exhausted — expand up, even
      // across empty buckets, toward the volume above.
      hiIdx++;
      vaVol += hiNext;
    }
  }
  const vah = priceLow + (hiIdx + 1) * bucketSize;
  const val = priceLow + loIdx       * bucketSize;

  // Round to 5 decimal places (handles forex precision; indices just get trimmed)
  const r = (n: number) => Math.round(n * 100000) / 100000;
  return { poc: r(poc), vah: r(vah), val: r(val), pocStrength, bins: buckets.map((b) => Math.round((b / totalVol) * 10000) / 10000), profileHigh: r(priceHigh), profileLow: r(priceLow) };
}

export function calculateRSI(candles: CandleData[], period: number = 14): AdvancedIndicators['rsi'] {
  if (candles.length < period + 1) return undefined;
  const chronological = [...candles].reverse();
  const closes = chronological.map(c => c.c);

  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) avgGain += diff;
    else avgLoss += Math.abs(diff);
  }
  avgGain /= period;
  avgLoss /= period;

  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff >= 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }

  const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
  const value = Math.round((100 - 100 / (1 + rs)) * 100) / 100;
  const trend: 'oversold' | 'overbought' | 'neutral' =
    value < 38 ? 'oversold' : value > 62 ? 'overbought' : 'neutral';
  return { value, trend };
}

function calcEMA(values: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const ema: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    ema.push(values[i] * k + ema[i - 1] * (1 - k));
  }
  return ema;
}

export function calculateMACD(
  candles: CandleData[],
  fast: number = 12,
  slow: number = 26,
  signalPeriod: number = 9
): AdvancedIndicators['macd'] {
  if (candles.length < slow + signalPeriod) return undefined;
  const closes = [...candles].reverse().map(c => c.c);

  const emaFast = calcEMA(closes, fast);
  const emaSlow = calcEMA(closes, slow);
  const macdLine = emaFast.map((v, i) => v - emaSlow[i]).slice(slow - 1);
  const signalLine = calcEMA(macdLine, signalPeriod);
  const lastIdx = signalLine.length - 1;

  const macdVal = Math.round(macdLine[macdLine.length - 1] * 1e6) / 1e6;
  const signalVal = Math.round(signalLine[lastIdx] * 1e6) / 1e6;
  const histogram = Math.round((macdVal - signalVal) * 1e6) / 1e6;
  const trend: 'bullish' | 'bearish' | 'neutral' =
    histogram > 0 ? 'bullish' : histogram < 0 ? 'bearish' : 'neutral';

  return { macd: macdVal, signal: signalVal, histogram, trend };
}

export function detectMarketOpenBreakout(
  candles: CandleData[],
  symbol: string,
  timeframe: string
): AdvancedIndicators['breakoutDetection'] {
  if (candles.length < 20) return undefined;

  const now = new Date();
  const hourUTC = now.getUTCHours();
  const minuteUTC = now.getUTCMinutes();
  const dayOfWeek = now.getUTCDay();

  if (dayOfWeek === 0 || dayOfWeek === 6) return undefined;

  const sessionDefs = [
    { name: 'LONDON', openHour: 7, preSessionHours: 7, windowMinutes: 90 },
    { name: 'NEW_YORK', openHour: 13, preSessionHours: 6, windowMinutes: 90 },
    { name: 'TOKYO', openHour: 0, preSessionHours: 3, windowMinutes: 60 },
  ];

  let activeSession: typeof sessionDefs[0] | null = null;
  let minutesSinceOpen = 0;

  for (const sess of sessionDefs) {
    const totalMinutes = hourUTC * 60 + minuteUTC;
    const openMinutes = sess.openHour * 60;
    let diff = totalMinutes - openMinutes;
    if (diff < 0) diff += 1440;
    if (diff >= 0 && diff <= sess.windowMinutes) {
      activeSession = sess;
      minutesSinceOpen = diff;
      break;
    }
  }

  if (!activeSession) {
    return {
      isBreakoutWindow: false,
      session: 'NONE',
      minutesSinceOpen: 0,
      preSessionRange: { high: 0, low: 0, range: 0 },
      breakoutDetected: false,
      breakoutDirection: 'NONE',
      breakoutStrength: 'NONE',
      priceVsRange: 'Outside breakout window',
      breakoutDistance: 0,
      volumeConfirmed: false,
      signal: 'NEUTRAL',
    };
  }

  const chronological = [...candles].reverse();

  let tfMinutes = 60;
  if (timeframe.includes('M1')) tfMinutes = 1;
  else if (timeframe.includes('M5')) tfMinutes = 5;
  else if (timeframe.includes('M15')) tfMinutes = 15;
  else if (timeframe.includes('M30')) tfMinutes = 30;
  else if (timeframe.includes('H1')) tfMinutes = 60;
  else if (timeframe.includes('H4')) tfMinutes = 240;

  const preSessionCandles = Math.max(4, Math.ceil((activeSession.preSessionHours * 60) / tfMinutes));
  const openCandles = Math.max(1, Math.ceil(minutesSinceOpen / tfMinutes));

  const endIdx = chronological.length;
  const preSessionSlice = chronological.slice(
    Math.max(0, endIdx - openCandles - preSessionCandles),
    Math.max(0, endIdx - openCandles)
  );

  if (preSessionSlice.length < 2) {
    return {
      isBreakoutWindow: true,
      session: activeSession.name,
      minutesSinceOpen,
      preSessionRange: { high: 0, low: 0, range: 0 },
      breakoutDetected: false,
      breakoutDirection: 'NONE',
      breakoutStrength: 'NONE',
      priceVsRange: 'Insufficient pre-session data',
      breakoutDistance: 0,
      volumeConfirmed: false,
      signal: 'NEUTRAL',
    };
  }

  let rangeHigh = -Infinity;
  let rangeLow = Infinity;
  for (const c of preSessionSlice) {
    if (c.h > rangeHigh) rangeHigh = c.h;
    if (c.l < rangeLow) rangeLow = c.l;
  }
  const range = rangeHigh - rangeLow;

  if (range <= 0) {
    return {
      isBreakoutWindow: true,
      session: activeSession.name,
      minutesSinceOpen,
      preSessionRange: { high: rangeHigh === -Infinity ? 0 : rangeHigh, low: rangeLow === Infinity ? 0 : rangeLow, range: 0 },
      breakoutDetected: false,
      breakoutDirection: 'NONE',
      breakoutStrength: 'NONE',
      priceVsRange: 'Range too narrow for breakout detection',
      breakoutDistance: 0,
      volumeConfirmed: false,
      signal: 'NEUTRAL',
    };
  }

  const currentPrice = candles[0].c;
  const breakoutDistance = currentPrice > rangeHigh
    ? currentPrice - rangeHigh
    : currentPrice < rangeLow
      ? rangeLow - currentPrice
      : 0;

  let breakoutDirection: 'BULLISH' | 'BEARISH' | 'NONE' = 'NONE';
  let breakoutDetected = false;

  const threshold = range * 0.05;
  if (currentPrice > rangeHigh + threshold) {
    breakoutDirection = 'BULLISH';
    breakoutDetected = true;
  } else if (currentPrice < rangeLow - threshold) {
    breakoutDirection = 'BEARISH';
    breakoutDetected = true;
  }

  let breakoutStrength: 'STRONG' | 'MODERATE' | 'WEAK' | 'NONE' = 'NONE';
  if (breakoutDetected) {
    const ratio = breakoutDistance / range;
    if (ratio > 0.4) breakoutStrength = 'STRONG';
    else if (ratio > 0.15) breakoutStrength = 'MODERATE';
    else breakoutStrength = 'WEAK';
  }

  let volumeConfirmed = false;
  if (breakoutDetected && candles.length >= 10) {
    const hasVolume = candles.slice(0, 11).some(c => c.v && c.v > 0);
    if (hasVolume) {
      const avgVol = candles.slice(1, 11).reduce((s, c) => s + (c.v || 0), 0) / 10;
      volumeConfirmed = avgVol > 0 && (candles[0].v || 0) > avgVol * 1.2;
    } else {
      const recentCandles = candles.slice(0, 5);
      const avgBodySize = recentCandles.reduce((s, c) => s + Math.abs(c.c - c.o), 0) / recentCandles.length;
      const currentBodySize = Math.abs(candles[0].c - candles[0].o);
      volumeConfirmed = currentBodySize > avgBodySize * 1.3;
    }
  }

  let approachingBreakout = false;
  let approachingDirection: 'BULLISH' | 'BEARISH' | 'NONE' = 'NONE';
  if (!breakoutDetected) {
    const upperZone = rangeHigh - range * 0.08;
    const lowerZone = rangeLow + range * 0.08;
    if (currentPrice >= upperZone && currentPrice <= rangeHigh + threshold) {
      approachingBreakout = true;
      approachingDirection = 'BULLISH';
    } else if (currentPrice <= lowerZone && currentPrice >= rangeLow - threshold) {
      approachingBreakout = true;
      approachingDirection = 'BEARISH';
    }
  }

  const rangePosition = range > 0 ? ((currentPrice - rangeLow) / range) * 100 : 50;

  let priceVsRange: string;
  if (currentPrice > rangeHigh) priceVsRange = `Price ABOVE range high by ${breakoutDistance.toFixed(5)}`;
  else if (currentPrice < rangeLow) priceVsRange = `Price BELOW range low by ${breakoutDistance.toFixed(5)}`;
  else if (approachingBreakout) priceVsRange = `Price APPROACHING ${approachingDirection} breakout (${rangePosition.toFixed(0)}% in range)`;
  else priceVsRange = `Price INSIDE range (${rangePosition.toFixed(0)}% from low)`;

  let signal: 'BUY' | 'SELL' | 'NEUTRAL' = 'NEUTRAL';
  if (breakoutDetected && breakoutStrength !== 'NONE') {
    signal = breakoutDirection === 'BULLISH' ? 'BUY' : 'SELL';
  }

  return {
    isBreakoutWindow: true,
    session: activeSession.name,
    minutesSinceOpen,
    preSessionRange: {
      high: Math.round(rangeHigh * 100000) / 100000,
      low: Math.round(rangeLow * 100000) / 100000,
      range: Math.round(range * 100000) / 100000,
    },
    breakoutDetected,
    breakoutDirection,
    breakoutStrength,
    priceVsRange,
    breakoutDistance: Math.round(breakoutDistance * 100000) / 100000,
    volumeConfirmed,
    signal,
    approachingBreakout,
    approachingDirection,
    rangePosition: Math.round(rangePosition * 100) / 100,
  };
}

/**
 * Keltner Channels
 * Volatility envelope built on EMA (middle) ± ATR multiplier.
 * Used to classify market phase: trending breakout, ranging, or squeeze.
 *
 * Key signals:
 *   ABOVE_UPPER  — price breaking above KC = momentum / bullish breakout
 *   BELOW_LOWER  — price breaking below KC = momentum / bearish breakout
 *   NEAR_UPPER   — price approaching upper band = potential breakout or resistance
 *   NEAR_LOWER   — price approaching lower band = potential bounce or breakdown
 *   SQUEEZE      — Bollinger Bands inside Keltner = compressed volatility, big move imminent
 *
 * Bandwidth contraction → consolidation → lower confidence on directional signals.
 * Bandwidth expansion after squeeze → strongest signal context.
 */
export function computeKeltnerChannels(
  candles: CandleData[],
  emaPeriod = 20,
  atrPeriod = 10,
  multiplier = 2.0
): AdvancedIndicators['keltner'] {
  if (candles.length < emaPeriod + 2) return undefined;
  const chronological = [...candles].reverse(); // oldest first

  // ── EMA (middle line) ────────────────────────────────────────────────────
  const k = 2 / (emaPeriod + 1);
  let ema = chronological.slice(0, emaPeriod).reduce((s, c) => s + c.c, 0) / emaPeriod;
  for (let i = emaPeriod; i < chronological.length; i++) {
    ema = chronological[i].c * k + ema * (1 - k);
  }

  // ── ATR (True Range average) ──────────────────────────────────────────────
  const trValues: number[] = [];
  for (let i = 1; i < chronological.length; i++) {
    const h = chronological[i].h, l = chronological[i].l, pc = chronological[i - 1].c;
    trValues.push(Math.max(h - l, Math.abs(h - pc), Math.abs(l - pc)));
  }
  const atrSlice = trValues.slice(-atrPeriod);
  const atr = atrSlice.length > 0 ? atrSlice.reduce((s, v) => s + v, 0) / atrSlice.length : 0;
  if (atr === 0) return undefined;

  const upper = ema + multiplier * atr;
  const lower = ema - multiplier * atr;
  const currentPrice = chronological[chronological.length - 1].c;

  // Bandwidth as % of middle — used to detect contraction/expansion
  const bandwidth = ((upper - lower) / ema) * 100;
  const prevBandwidths: number[] = [];
  let prevEma = chronological.slice(0, emaPeriod).reduce((s, c) => s + c.c, 0) / emaPeriod;
  for (let i = emaPeriod; i < chronological.length - 5; i++) {
    prevEma = chronological[i].c * k + prevEma * (1 - k);
    const tr = trValues[i - 1] ?? atr;
    const bw = ((prevEma + multiplier * tr - (prevEma - multiplier * tr)) / prevEma) * 100;
    prevBandwidths.push(bw);
  }
  const avgPrevBW = prevBandwidths.length > 0
    ? prevBandwidths.slice(-10).reduce((s, v) => s + v, 0) / Math.min(10, prevBandwidths.length)
    : bandwidth;

  // ── Bollinger Bands for squeeze detection ─────────────────────────────────
  // Squeeze = BB upper < KC upper AND BB lower > KC lower
  let squeeze = false;
  if (candles.length >= 20) {
    const bbPeriod = 20;
    const recentCloses = chronological.slice(-bbPeriod).map(c => c.c);
    const bbMid = recentCloses.reduce((s, v) => s + v, 0) / bbPeriod;
    const std  = Math.sqrt(recentCloses.reduce((s, v) => s + (v - bbMid) ** 2, 0) / bbPeriod);
    const bbUpper = bbMid + 2 * std;
    const bbLower = bbMid - 2 * std;
    squeeze = bbUpper < upper && bbLower > lower;
  }

  // ── Position classification ────────────────────────────────────────────────
  const nearBand = atr * 0.3; // within 0.3× ATR of a band = "near"
  let position: 'ABOVE_UPPER' | 'NEAR_UPPER' | 'INSIDE' | 'NEAR_LOWER' | 'BELOW_LOWER';
  if (currentPrice > upper)                    position = 'ABOVE_UPPER';
  else if (currentPrice >= upper - nearBand)   position = 'NEAR_UPPER';
  else if (currentPrice <= lower)              position = 'BELOW_LOWER';
  else if (currentPrice <= lower + nearBand)   position = 'NEAR_LOWER';
  else                                          position = 'INSIDE';

  // ── Volatility phase ──────────────────────────────────────────────────────
  let volatilityPhase: 'EXPANSION' | 'CONTRACTION' | 'SQUEEZE';
  if (squeeze)                         volatilityPhase = 'SQUEEZE';
  else if (bandwidth > avgPrevBW * 1.1) volatilityPhase = 'EXPANSION';
  else if (bandwidth < avgPrevBW * 0.9) volatilityPhase = 'CONTRACTION';
  else                                  volatilityPhase = 'EXPANSION'; // stable → treat as expansion

  // ── Signal ────────────────────────────────────────────────────────────────
  let signal: 'BUY' | 'SELL' | 'NEUTRAL' = 'NEUTRAL';
  let note = '';

  if (position === 'ABOVE_UPPER') {
    signal = 'BUY';
    note = squeeze ? 'Post-squeeze BULLISH BREAKOUT — strongest signal' : 'Bullish KC breakout — momentum up';
  } else if (position === 'BELOW_LOWER') {
    signal = 'SELL';
    note = squeeze ? 'Post-squeeze BEARISH BREAKDOWN — strongest signal' : 'Bearish KC breakdown — momentum down';
  } else if (position === 'NEAR_UPPER' && volatilityPhase === 'EXPANSION') {
    signal = 'BUY';
    note = 'Approaching KC upper — bullish momentum building';
  } else if (position === 'NEAR_LOWER' && volatilityPhase === 'EXPANSION') {
    signal = 'SELL';
    note = 'Approaching KC lower — bearish pressure building';
  } else if (squeeze) {
    signal = 'NEUTRAL';
    note = 'Keltner SQUEEZE — volatility compressed, major move imminent, wait for direction';
  } else if (position === 'INSIDE' && volatilityPhase === 'CONTRACTION') {
    signal = 'NEUTRAL';
    note = 'Price inside KC, bandwidth contracting — ranging market, lower signal quality';
  } else {
    note = `Price inside Keltner (${position}), ${volatilityPhase.toLowerCase()} phase`;
  }

  return {
    upper:  Math.round(upper  * 100000) / 100000,
    middle: Math.round(ema    * 100000) / 100000,
    lower:  Math.round(lower  * 100000) / 100000,
    bandwidth: Math.round(bandwidth * 100) / 100,
    position,
    squeeze,
    volatilityPhase,
    signal,
    note,
  };
}

/**
 * Cumulative Volume Delta (CVD)
 * Estimates buy/sell pressure per candle using OHLCV data.
 * Formula: delta = vol × (close − low) / (high − low)  − vol × (high − close) / (high − low)
 * A rising CVD while price rises = genuine buying pressure (aligned).
 * A falling CVD while price rises = hidden selling (bearish divergence).
 */
export function computeCVD(candles: CandleData[]): AdvancedIndicators['cvd'] {
  if (candles.length < 5) return undefined;

  const chronological = [...candles].reverse(); // oldest first
  const deltas: number[] = [];

  for (const c of chronological) {
    const vol = c.v || 0;
    const range = c.h - c.l;
    if (range <= 0 || vol === 0) { deltas.push(0); continue; }
    const buyVol  = vol * (c.c - c.l) / range;
    const sellVol = vol * (c.h - c.c) / range;
    deltas.push(buyVol - sellVol);
  }

  // Cumulative delta (most recent candles = candles[0..4] = last in array)
  const cumulativeDelta = deltas.reduce((s, d) => s + d, 0);
  const deltaPerBar = deltas[deltas.length - 1] ?? 0;

  // 5-bar CVD trend
  const last5 = deltas.slice(-5);
  const cvd5 = last5.reduce((s, d) => s + d, 0);
  const cvd5Start = deltas.slice(-10, -5).reduce((s, d) => s + d, 0);
  const cvdTrend: 'RISING' | 'FALLING' | 'FLAT' =
    cvd5 > cvd5Start * 1.1 ? 'RISING' : cvd5 < cvd5Start * 0.9 ? 'FALLING' : 'FLAT';

  // Price direction over same window (for divergence)
  const priceChange = chronological[chronological.length - 1].c - chronological[Math.max(0, chronological.length - 6)].c;
  let cvdDivergence: 'BULLISH' | 'BEARISH' | 'NONE' = 'NONE';
  if (priceChange > 0 && cvdTrend === 'FALLING') cvdDivergence = 'BEARISH';  // price up but CVD down = hidden selling
  if (priceChange < 0 && cvdTrend === 'RISING')  cvdDivergence = 'BULLISH';  // price down but CVD up = hidden buying

  // Aggression classification
  const totalVol = chronological.reduce((s, c) => s + (c.v || 0), 0);
  const deltaRatio = totalVol > 0 ? cumulativeDelta / totalVol : 0; // -1 to +1
  const aggressionSide: 'BUYERS' | 'SELLERS' | 'NEUTRAL' =
    deltaRatio > 0.1 ? 'BUYERS' : deltaRatio < -0.1 ? 'SELLERS' : 'NEUTRAL';
  const aggressionStrength: 'STRONG' | 'MODERATE' | 'WEAK' =
    Math.abs(deltaRatio) > 0.35 ? 'STRONG' : Math.abs(deltaRatio) > 0.15 ? 'MODERATE' : 'WEAK';

  // Signal
  let signal: 'BUY' | 'SELL' | 'NEUTRAL' = 'NEUTRAL';
  if (aggressionSide === 'BUYERS' && aggressionStrength !== 'WEAK' && cvdDivergence !== 'BEARISH') signal = 'BUY';
  else if (aggressionSide === 'SELLERS' && aggressionStrength !== 'WEAK' && cvdDivergence !== 'BULLISH') signal = 'SELL';

  return {
    cumulativeDelta: Math.round(cumulativeDelta),
    deltaPerBar: Math.round(deltaPerBar),
    cvdTrend,
    cvdDivergence,
    aggressionSide,
    aggressionStrength,
    signal,
  };
}

/**
 * Location & Aggression Analysis
 * Combines Volume Profile (where price is relative to POC/VAH/VAL = LOCATION)
 * with CVD (how aggressively buyers/sellers are entering = AGGRESSION)
 * to generate a directional bias and confidence vote modifier.
 *
 * LOCATION:
 *   DISCOUNT  = price < VAL  → structural demand zone, expect buying
 *   LOW_VALUE = VAL ≤ price < POC → inside value area, below equilibrium
 *   FAIR_VALUE = price ≈ POC (±10% of range) → equilibrium, no location edge
 *   HIGH_VALUE = POC < price ≤ VAH → inside value area, above equilibrium
 *   PREMIUM   = price > VAH → structural supply zone, expect selling
 *
 * ALIGNMENT: location bias + CVD aggression pointing same direction = ALIGNED (+votes)
 *            opposing = CONFLICTED (−votes, warning)
 */
export function analyzeLocationAggression(
  vp: { poc: number; vah: number; val: number } | undefined,
  cvd: AdvancedIndicators['cvd'] | undefined,
  currentPrice: number
): AdvancedIndicators['locationAggression'] {
  if (!vp || !currentPrice) return undefined;

  const { poc, vah, val } = vp;
  const range = vah - val;
  if (range <= 0) return undefined;

  // ── Location ──────────────────────────────────────────────────────────────
  const fairBand = range * 0.10; // ±10% of range = fair value zone
  let location: 'PREMIUM' | 'HIGH_VALUE' | 'FAIR_VALUE' | 'LOW_VALUE' | 'DISCOUNT';
  let locationBias: 'BUY' | 'SELL' | 'NEUTRAL';
  let locationDescription: string;

  if (currentPrice > vah) {
    location = 'PREMIUM';
    locationBias = 'SELL';
    locationDescription = `Price above VAH (${vah.toFixed(5)}) — supply zone, sellers in control`;
  } else if (currentPrice > poc + fairBand) {
    location = 'HIGH_VALUE';
    locationBias = 'SELL';
    locationDescription = `Price in high-value area (above POC ${poc.toFixed(5)}) — slight sell bias`;
  } else if (Math.abs(currentPrice - poc) <= fairBand) {
    location = 'FAIR_VALUE';
    locationBias = 'NEUTRAL';
    locationDescription = `Price at POC (${poc.toFixed(5)}) — equilibrium, no location edge`;
  } else if (currentPrice >= val) {
    location = 'LOW_VALUE';
    locationBias = 'BUY';
    locationDescription = `Price in low-value area (below POC, above VAL ${val.toFixed(5)}) — slight buy bias`;
  } else {
    location = 'DISCOUNT';
    locationBias = 'BUY';
    locationDescription = `Price below VAL (${val.toFixed(5)}) — demand zone, buyers expected`;
  }

  // ── Aggression from CVD ───────────────────────────────────────────────────
  let aggression: 'STRONG_BUY' | 'BUY' | 'NEUTRAL' | 'SELL' | 'STRONG_SELL' = 'NEUTRAL';
  if (cvd) {
    if (cvd.aggressionSide === 'BUYERS') {
      aggression = cvd.aggressionStrength === 'STRONG' ? 'STRONG_BUY' : 'BUY';
    } else if (cvd.aggressionSide === 'SELLERS') {
      aggression = cvd.aggressionStrength === 'STRONG' ? 'STRONG_SELL' : 'SELL';
    }
    // CVD divergence overrides: if price/CVD disagree, downgrade aggression
    if (cvd.cvdDivergence === 'BEARISH' && (aggression === 'STRONG_BUY' || aggression === 'BUY')) {
      aggression = 'NEUTRAL'; // hidden selling negates buy aggression
    }
    if (cvd.cvdDivergence === 'BULLISH' && (aggression === 'STRONG_SELL' || aggression === 'SELL')) {
      aggression = 'NEUTRAL'; // hidden buying negates sell aggression
    }
  }

  // ── Alignment ─────────────────────────────────────────────────────────────
  const agrBias = aggression === 'STRONG_BUY' || aggression === 'BUY' ? 'BUY'
                : aggression === 'STRONG_SELL' || aggression === 'SELL' ? 'SELL' : 'NEUTRAL';
  let alignment: 'ALIGNED' | 'CONFLICTED' | 'NEUTRAL';
  if (locationBias === 'NEUTRAL' || agrBias === 'NEUTRAL') {
    alignment = 'NEUTRAL';
  } else if (locationBias === agrBias) {
    alignment = 'ALIGNED';
  } else {
    alignment = 'CONFLICTED';
  }

  // ── Confidence vote modifier ───────────────────────────────────────────────
  // Aligned DISCOUNT/PREMIUM + STRONG aggression = +3 votes (highest quality)
  // Aligned LOW_VALUE/HIGH_VALUE + strong = +2, moderate = +1.5
  // Conflicted = −2 (fighting structure)
  let confidenceVotes = 0;
  if (alignment === 'ALIGNED') {
    const isExtreme = location === 'DISCOUNT' || location === 'PREMIUM';
    const isStrong  = aggression === 'STRONG_BUY' || aggression === 'STRONG_SELL';
    confidenceVotes = isExtreme && isStrong ? 3 : isExtreme ? 2 : isStrong ? 2 : 1.5;
  } else if (alignment === 'CONFLICTED') {
    confidenceVotes = -2; // fighting the structure reduces confidence
  }

  const note = `${location} (${locationBias} bias) + ${aggression} CVD → ${alignment} (${confidenceVotes > 0 ? '+' : ''}${confidenceVotes} votes)`;

  return { location, locationDescription, locationBias, aggression, alignment, confidenceVotes, note };
}

export function computeAllAdvancedIndicators(
  candles: CandleData[],
  currentATR: number,
  symbol: string,
  timeframe: string = 'H1'
): AdvancedIndicators {
  const cvd = computeCVD(candles);
  const vp  = calculateVolumeProfile(candles);
  const currentPrice = candles[0]?.c ?? 0;
  const vpForLA = (vp?.poc && vp?.vah && vp?.val)
    ? { poc: vp.poc, vah: vp.vah, val: vp.val }
    : undefined;

  return {
    adx: calculateADX(candles),
    rsi: calculateRSI(candles),
    macd: calculateMACD(candles),
    stochastic: calculateStochastic(candles),
    vwap: calculateVWAP(candles),
    obv: calculateOBV(candles),
    pivotPoints: calculatePivotPoints(candles),
    fibonacci: calculateFibonacci(candles),
    supportResistance: findSupportResistance(candles),
    candlePatterns: detectCandlePatterns(candles),
    swingPoints: findSwingPoints(candles),
    sessionContext: getSessionContext(symbol),
    volatilityContext: calculateVolatilityContext(candles, currentATR),
    volumeProfile: vp,
    keltner: computeKeltnerChannels(candles),
    cvd,
    locationAggression: analyzeLocationAggression(vpForLA, cvd, currentPrice),
    breakoutDetection: detectMarketOpenBreakout(candles, symbol, timeframe),
  };
}
