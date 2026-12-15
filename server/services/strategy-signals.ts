// ── Shared pure strategy signals (all-engines strategies build) ────────────
// One deterministic signal function per canonical strategy in
// strategy-registry.ts, operating on a plain OHLCV series. Price venues pass
// instrument candles; event venues pass the contract's traded-price
// (probability) series — the math is identical, the registry documents what
// each name honestly means per venue. No I/O, no AI, no orders: these only
// ever feed SHADOW books (all-engine-strategies.ts). Kill switch and caps
// live in the runner, not here.

export interface AesCandle { t: number; o: number; h: number; l: number; c: number; v?: number }

export interface AesContext {
  /** Funding rate as a fraction (0.0005 = 0.05%). Absent → funding_fade dormant. */
  fundingRate?: number | null;
  /** Event venues: minutes until the contract closes (sniper late-window leg). */
  minutesToClose?: number | null;
  /** Signed % move of a just-printed news spike, when the caller knows it. */
  newsMovePct?: number | null;
  /** Signed % open gap, when the caller knows it (else detected from bars). */
  gapPct?: number | null;
  /** Override "now" for session math (tests). Defaults to last candle time. */
  nowMs?: number;
}

export interface AesSignal {
  strategy: string;
  direction: 'BUY' | 'SELL';
  /** 55–95 deterministic strength. */
  score: number;
  reason: string;
  entry: number;
  /** ATR(14) in series units (price or cents). */
  atr: number;
}

// ── small pure helpers ───────────────────────────────────────────────────────
const closes = (b: AesCandle[]) => b.map((x) => x.c);
export function emaSeries(vals: number[], n: number): number[] {
  if (!vals.length) return [];
  const k = 2 / (n + 1);
  const out: number[] = [];
  let e = vals[0];
  for (let i = 0; i < vals.length; i++) { e = i === 0 ? vals[0] : vals[i] * k + e * (1 - k); out.push(e); }
  return out;
}
const last = <T,>(a: T[]): T => a[a.length - 1];
export function atrOf(b: AesCandle[], n = 14): number {
  if (b.length < 2) return 0;
  const trs: number[] = [];
  for (let i = 1; i < b.length; i++) {
    trs.push(Math.max(b[i].h - b[i].l, Math.abs(b[i].h - b[i - 1].c), Math.abs(b[i].l - b[i - 1].c)));
  }
  const tail = trs.slice(-n);
  return tail.length ? tail.reduce((a, x) => a + x, 0) / tail.length : 0;
}
export function rsiOf(vals: number[], n = 14): number | null {
  if (vals.length < n + 1) return null;
  let g = 0, l = 0;
  for (let i = vals.length - n; i < vals.length; i++) {
    const d = vals[i] - vals[i - 1];
    if (d > 0) g += d; else l -= d;
  }
  if (l === 0) return 100;
  const rs = (g / n) / (l / n);
  return 100 - 100 / (1 + rs);
}
function macdHist(vals: number[]): number | null {
  if (vals.length < 35) return null;
  const fast = emaSeries(vals, 12), slow = emaSeries(vals, 26);
  const macd = vals.map((_, i) => fast[i] - slow[i]);
  const sig = emaSeries(macd, 9);
  return last(macd) - last(sig);
}
export function vwapOf(b: AesCandle[]): number | null {
  let pv = 0, vv = 0;
  for (const x of b) {
    const v = x.v && x.v > 0 ? x.v : 1; // unit weight when volume is absent — labeled by callers
    pv += ((x.h + x.l + x.c) / 3) * v; vv += v;
  }
  return vv > 0 ? pv / vv : null;
}
export interface VolumeProfile { poc: number; vah: number; val: number }
/** POC + 70% value area over the series (price bins, volume-weighted). */
export function volumeProfileOf(b: AesCandle[], bins = 24): VolumeProfile | null {
  if (b.length < 20) return null;
  const lo = Math.min(...b.map((x) => x.l)), hi = Math.max(...b.map((x) => x.h));
  if (!(hi > lo)) return null;
  const size = (hi - lo) / bins;
  const vol = new Array(bins).fill(0);
  for (const x of b) {
    const idx = Math.min(bins - 1, Math.max(0, Math.floor((x.c - lo) / size)));
    vol[idx] += x.v && x.v > 0 ? x.v : 1;
  }
  const total = vol.reduce((a, x) => a + x, 0);
  let pocIdx = 0;
  for (let i = 1; i < bins; i++) if (vol[i] > vol[pocIdx]) pocIdx = i;
  let loIdx = pocIdx, hiIdx = pocIdx, covered = vol[pocIdx];
  while (covered < total * 0.7 && (loIdx > 0 || hiIdx < bins - 1)) {
    const down = loIdx > 0 ? vol[loIdx - 1] : -1;
    const up = hiIdx < bins - 1 ? vol[hiIdx + 1] : -1;
    if (up >= down) { hiIdx++; covered += vol[hiIdx]; } else { loIdx--; covered += vol[loIdx]; }
  }
  return { poc: lo + (pocIdx + 0.5) * size, vah: lo + (hiIdx + 1) * size, val: lo + loIdx * size };
}
interface Swing { idx: number; price: number }
function swings(b: AesCandle[], kind: 'high' | 'low', wing = 2): Swing[] {
  const out: Swing[] = [];
  for (let i = wing; i < b.length - wing; i++) {
    const p = kind === 'high' ? b[i].h : b[i].l;
    let ok = true;
    for (let j = i - wing; j <= i + wing; j++) {
      if (j === i) continue;
      if (kind === 'high' ? b[j].h >= p : b[j].l <= p) { ok = false; break; }
    }
    if (ok) out.push({ idx: i, price: p });
  }
  return out;
}
const avgVol = (b: AesCandle[]) => {
  const vs = b.map((x) => x.v ?? 0).filter((v) => v > 0);
  return vs.length ? vs.reduce((a, x) => a + x, 0) / vs.length : 0;
};
const volConfirm = (b: AesCandle[], mult = 1.15): boolean => {
  const a = avgVol(b.slice(0, -1));
  const lv = b[b.length - 1].v ?? 0;
  if (!(a > 0) || !(lv > 0)) return true; // no volume feed — body/ATR legs carry it
  return lv >= a * mult;
};
const clampScore = (n: number) => Math.max(55, Math.min(95, Math.round(n)));

interface Ctx {
  b: AesCandle[]; c: number[]; price: number; atr: number; atrPct: number;
  ema9: number[]; ema21: number[]; ema50: number[]; rsi: number | null;
  nowMs: number; hourUtc: number; input: AesContext;
}
function makeCtx(b: AesCandle[], input: AesContext): Ctx | null {
  if (b.length < 35) return null;
  const price = last(b).c;
  if (!(price > 0) || b.some((x) => !(x.c > 0) || !(x.h >= x.l))) return null;
  const atr = atrOf(b);
  if (!(atr > 0)) return null;
  const c = closes(b);
  const nowMs = input.nowMs ?? last(b).t;
  return {
    b, c, price, atr, atrPct: (atr / price) * 100,
    ema9: emaSeries(c, 9), ema21: emaSeries(c, 21), ema50: emaSeries(c, 50),
    rsi: rsiOf(c), nowMs, hourUtc: new Date(nowMs).getUTCHours(), input,
  };
}
const sig = (x: Ctx, strategy: string, direction: 'BUY' | 'SELL', score: number, reason: string): AesSignal =>
  ({ strategy, direction, score: clampScore(score), reason, entry: x.price, atr: x.atr });

// ── individual strategies ────────────────────────────────────────────────────
type Fn = (x: Ctx) => AesSignal | null;

const momentum: Fn = (x) => {
  const roc = ((x.price - x.c[x.c.length - 11]) / x.c[x.c.length - 11]) * 100;
  const up = last(x.ema9) > last(x.ema21) && roc > x.atrPct * 0.6;
  const down = last(x.ema9) < last(x.ema21) && roc < -x.atrPct * 0.6;
  if (!up && !down) return null;
  return sig(x, 'momentum', up ? 'BUY' : 'SELL', 62 + Math.min(25, Math.abs(roc) / Math.max(x.atrPct, 0.01) * 8),
    `EMA9 ${up ? '>' : '<'} EMA21, 10-bar ROC ${roc.toFixed(2)}% vs ATR ${x.atrPct.toFixed(2)}%`);
};
const trendFollowing: Fn = (x) => {
  const slope = last(x.ema50) - x.ema50[x.ema50.length - 6];
  const up = last(x.ema21) > last(x.ema50) && slope > 0 && x.price > last(x.ema21);
  const down = last(x.ema21) < last(x.ema50) && slope < 0 && x.price < last(x.ema21);
  if (!up && !down) return null;
  return sig(x, 'trend_following', up ? 'BUY' : 'SELL', 64 + Math.min(22, Math.abs(slope) / x.atr * 10),
    `EMA21 ${up ? 'above' : 'below'} EMA50 with ${up ? 'rising' : 'falling'} EMA50 slope`);
};
function rangeBreak(x: Ctx, lookback: number): { dir: 'BUY' | 'SELL'; hi: number; lo: number } | null {
  const prior = x.b.slice(-lookback - 1, -1);
  if (prior.length < 8) return null;
  const hi = Math.max(...prior.map((p) => p.h)), lo = Math.min(...prior.map((p) => p.l));
  const prevClose = x.c[x.c.length - 2];
  if (x.price > hi && prevClose <= hi) return { dir: 'BUY', hi, lo };
  if (x.price < lo && prevClose >= lo) return { dir: 'SELL', hi, lo };
  return null;
}
const breakout: Fn = (x) => {
  const r = rangeBreak(x, 20);
  if (!r) return null;
  const body = Math.abs(last(x.b).c - last(x.b).o);
  if (!volConfirm(x.b) && body < x.atr * 0.5) return null;
  return sig(x, 'breakout', r.dir, 68 + (volConfirm(x.b, 1.5) ? 12 : 4),
    `Close broke 20-bar range ${r.lo.toPrecision(6)}–${r.hi.toPrecision(6)}`);
};
function dayBars(x: Ctx): AesCandle[] {
  const d = new Date(x.nowMs);
  const start = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return x.b.filter((p) => p.t >= start);
}
const orb: Fn = (x) => {
  const today = dayBars(x);
  if (today.length < 9) return null; // opening range (first 6 bars) + room to break it
  const range = today.slice(0, 6);
  const hi = Math.max(...range.map((p) => p.h)), lo = Math.min(...range.map((p) => p.l));
  const prevClose = x.c[x.c.length - 2];
  if (x.price > hi && prevClose <= hi) return sig(x, 'orb', 'BUY', 70, `Broke opening range high ${hi.toPrecision(6)}`);
  if (x.price < lo && prevClose >= lo) return sig(x, 'orb', 'SELL', 70, `Broke opening range low ${lo.toPrecision(6)}`);
  return null;
};
const sessionBreakout: Fn = (x) => {
  if (![7, 8, 13, 14, 15].includes(x.hourUtc)) return null;
  const r = rangeBreak(x, 12);
  if (!r) return null;
  return sig(x, 'session_breakout', r.dir, 67, `Session-open break of prior 12-bar range at ${x.hourUtc}:00 UTC`);
};
const asiaRangeBreakout: Fn = (x) => {
  if (x.hourUtc < 7 || x.hourUtc > 12) return null;
  const asia = dayBars(x).filter((p) => new Date(p.t).getUTCHours() < 7);
  if (asia.length < 4) return null;
  const hi = Math.max(...asia.map((p) => p.h)), lo = Math.min(...asia.map((p) => p.l));
  const prevClose = x.c[x.c.length - 2];
  if (x.price > hi && prevClose <= hi) return sig(x, 'asia_range_breakout', 'BUY', 68, `Broke Asia range high ${hi.toPrecision(6)}`);
  if (x.price < lo && prevClose >= lo) return sig(x, 'asia_range_breakout', 'SELL', 68, `Broke Asia range low ${lo.toPrecision(6)}`);
  return null;
};
const volumeProfile: Fn = (x) => {
  const vp = volumeProfileOf(x.b.slice(-60));
  if (!vp) return null;
  const prevClose = x.c[x.c.length - 2];
  const lb = last(x.b);
  if (x.price > vp.vah && prevClose <= vp.vah && volConfirm(x.b)) {
    return sig(x, 'volume_profile', 'BUY', 70, `Value-area breakout above VAH ${vp.vah.toPrecision(6)} (POC ${vp.poc.toPrecision(6)})`);
  }
  if (x.price < vp.val && prevClose >= vp.val && volConfirm(x.b)) {
    return sig(x, 'volume_profile', 'SELL', 70, `Value-area breakdown below VAL ${vp.val.toPrecision(6)} (POC ${vp.poc.toPrecision(6)})`);
  }
  if (lb.l < vp.val && x.price > vp.val && lb.c > lb.o) {
    return sig(x, 'volume_profile', 'BUY', 64, `VAL rejection — wicked below ${vp.val.toPrecision(6)}, closed back inside value`);
  }
  if (lb.h > vp.vah && x.price < vp.vah && lb.c < lb.o) {
    return sig(x, 'volume_profile', 'SELL', 64, `VAH rejection — wicked above ${vp.vah.toPrecision(6)}, closed back inside value`);
  }
  return null;
};
const orderFlow: Fn = (x) => {
  const signed = (bars: AesCandle[]) => bars.reduce((a, p) => a + Math.sign(p.c - p.o) * (p.v && p.v > 0 ? p.v : 1), 0);
  const recent = signed(x.b.slice(-10)), prior = signed(x.b.slice(-20, -10));
  const vw = vwapOf(x.b.slice(-40));
  if (vw == null) return null;
  if (recent > 0 && recent > prior && x.price > vw) {
    return sig(x, 'order_flow', 'BUY', 66, `CVD proxy rising (${prior.toFixed(0)}→${recent.toFixed(0)}), price above VWAP`);
  }
  if (recent < 0 && recent < prior && x.price < vw) {
    return sig(x, 'order_flow', 'SELL', 66, `CVD proxy falling (${prior.toFixed(0)}→${recent.toFixed(0)}), price below VWAP`);
  }
  return null;
};
const divergence: Fn = (x) => {
  const lows = swings(x.b, 'low'), highs = swings(x.b, 'high');
  const rsiAt = (idx: number) => rsiOf(x.c.slice(0, idx + 1));
  if (lows.length >= 2) {
    const [a, b2] = lows.slice(-2);
    const ra = rsiAt(a.idx), rb = rsiAt(b2.idx);
    if (ra != null && rb != null && b2.price < a.price && rb > ra + 3 && x.price > b2.price) {
      return sig(x, 'divergence', 'BUY', 69, `Bullish RSI divergence: price lower low, RSI ${ra.toFixed(0)}→${rb.toFixed(0)}`);
    }
  }
  if (highs.length >= 2) {
    const [a, b2] = highs.slice(-2);
    const ra = rsiAt(a.idx), rb = rsiAt(b2.idx);
    if (ra != null && rb != null && b2.price > a.price && rb < ra - 3 && x.price < b2.price) {
      return sig(x, 'divergence', 'SELL', 69, `Bearish RSI divergence: price higher high, RSI ${ra.toFixed(0)}→${rb.toFixed(0)}`);
    }
  }
  return null;
};
function bosDirection(x: Ctx, needDisplacement: boolean): 'BUY' | 'SELL' | null {
  const highs = swings(x.b.slice(0, -1), 'high'), lows = swings(x.b.slice(0, -1), 'low');
  const body = Math.abs(last(x.b).c - last(x.b).o);
  if (needDisplacement && body < x.atr * 0.8) return null;
  const sh = highs[highs.length - 1], sl = lows[lows.length - 1];
  if (sh && x.price > sh.price && x.c[x.c.length - 2] <= sh.price) return 'BUY';
  if (sl && x.price < sl.price && x.c[x.c.length - 2] >= sl.price) return 'SELL';
  return null;
}
const structure: Fn = (x) => {
  const d = bosDirection(x, false);
  return d ? sig(x, 'structure', d, 67, `Break of structure ${d === 'BUY' ? 'up through last swing high' : 'down through last swing low'}`) : null;
};
const ictBos: Fn = (x) => {
  const d = bosDirection(x, true);
  return d ? sig(x, 'ict_bos', d, 71, `Displacement BOS ${d === 'BUY' ? 'up' : 'down'} (body ≥0.8 ATR through swing)`) : null;
};
function confluenceLegs(x: Ctx): { up: number; down: number; legs: string[] } {
  const vw = vwapOf(x.b.slice(-40));
  const mh = macdHist(x.c);
  const bos = bosDirection(x, false);
  const checks: Array<[string, boolean, boolean]> = [
    ['ema', last(x.ema9) > last(x.ema21), last(x.ema9) < last(x.ema21)],
    ['rsi', (x.rsi ?? 50) >= 52 && (x.rsi ?? 50) <= 72, (x.rsi ?? 50) <= 48 && (x.rsi ?? 50) >= 28],
    ['macd', (mh ?? 0) > 0, (mh ?? 0) < 0],
    ['structure', bos === 'BUY' || last(x.ema21) > last(x.ema50), bos === 'SELL' || last(x.ema21) < last(x.ema50)],
    ['volume', volConfirm(x.b, 1.2) && last(x.b).c > last(x.b).o, volConfirm(x.b, 1.2) && last(x.b).c < last(x.b).o],
    ['vwap', vw != null && x.price > vw, vw != null && x.price < vw],
  ];
  const up = checks.filter(([, u]) => u).length;
  const down = checks.filter(([, , d]) => d).length;
  const legs = checks.filter(([, u, d]) => (up >= down ? u : d)).map(([n]) => n);
  return { up, down, legs };
}
const sniper: Fn = (x) => {
  const { up, down, legs } = confluenceLegs(x);
  const n = Math.max(up, down);
  // Event adaptation leg: late window counts as the extra confirmation.
  const late = x.input.minutesToClose != null && x.input.minutesToClose <= 20;
  if (n < 4 && !(late && n >= 3)) return null;
  if (up === down) return null;
  return sig(x, 'sniper', up > down ? 'BUY' : 'SELL', 74 + n * 3,
    `Sniper confluence ${n}/6 (${legs.join('+')})${late ? ' + late window' : ''}`);
};
const propFirmSniper: Fn = (x) => {
  const { up, down, legs } = confluenceLegs(x);
  const n = Math.max(up, down);
  if (n < 5 || up === down) return null;
  if (x.atrPct < 0.02 || x.atrPct > 3) return null; // sane volatility band
  if (Math.abs(x.price - last(x.ema21)) > x.atr) return null; // not extended
  return sig(x, 'prop_firm_sniper', up > down ? 'BUY' : 'SELL', 80 + n * 2,
    `Prop sniper ${n}/6 (${legs.join('+')}), ATR ${x.atrPct.toFixed(2)}%, not extended`);
};
const scalping: Fn = (x) => {
  const e5 = emaSeries(x.c, 5), e13 = emaSeries(x.c, 13);
  const i = x.c.length - 1;
  const crossedUp = e5[i] > e13[i] && (e5[i - 1] <= e13[i - 1] || e5[i - 2] <= e13[i - 2]);
  const crossedDown = e5[i] < e13[i] && (e5[i - 1] >= e13[i - 1] || e5[i - 2] >= e13[i - 2]);
  if (crossedUp && (x.rsi ?? 50) >= 50) return sig(x, 'scalping', 'BUY', 63, 'EMA5 crossed above EMA13 with RSI ≥50');
  if (crossedDown && (x.rsi ?? 50) <= 50) return sig(x, 'scalping', 'SELL', 63, 'EMA5 crossed below EMA13 with RSI ≤50');
  return null;
};
const aggressive: Fn = (x) => {
  const m = momentum(x), br = breakout(x);
  if (!m || !br || m.direction !== br.direction) return null;
  return sig(x, 'aggressive', m.direction, 76, `Momentum + breakout agree ${m.direction}`);
};
const compound: Fn = (x) => {
  const t = trendFollowing(x);
  if (!t) return null;
  const touched = x.b.slice(-4, -1).some((p, i) => {
    const e = x.ema21[x.ema21.length - 4 + i];
    return t.direction === 'BUY' ? p.l <= e + x.atr * 0.25 : p.h >= e - x.atr * 0.25;
  });
  const bounce = t.direction === 'BUY' ? last(x.b).c > last(x.b).o : last(x.b).c < last(x.b).o;
  if (!touched || !bounce) return null;
  return sig(x, 'compound', t.direction, 70, `Trend pullback to EMA21 + bounce candle (${t.direction})`);
};
const chartPattern: Fn = (x) => {
  const lows = swings(x.b, 'low'), highs = swings(x.b, 'high');
  if (lows.length >= 2) {
    const [a, b2] = lows.slice(-2);
    const between = x.b.slice(a.idx, b2.idx + 1);
    const neck = Math.max(...between.map((p) => p.h));
    if (Math.abs(a.price - b2.price) <= x.atr * 0.6 && x.price > neck && x.c[x.c.length - 2] <= neck) {
      return sig(x, 'chart_pattern', 'BUY', 70, `Double bottom neckline break above ${neck.toPrecision(6)}`);
    }
  }
  if (highs.length >= 2) {
    const [a, b2] = highs.slice(-2);
    const between = x.b.slice(a.idx, b2.idx + 1);
    const neck = Math.min(...between.map((p) => p.l));
    if (Math.abs(a.price - b2.price) <= x.atr * 0.6 && x.price < neck && x.c[x.c.length - 2] >= neck) {
      return sig(x, 'chart_pattern', 'SELL', 70, `Double top neckline break below ${neck.toPrecision(6)}`);
    }
  }
  return null;
};
const ictOrderBlocks: Fn = (x) => {
  // Last opposing candle before a displacement leg, price back in its zone.
  for (let i = x.b.length - 4; i >= Math.max(0, x.b.length - 30); i--) {
    const ob = x.b[i], next = x.b[i + 1];
    const dispUp = next.c - next.o > x.atr * 1.2 && ob.c < ob.o;
    const dispDown = next.o - next.c > x.atr * 1.2 && ob.c > ob.o;
    if (dispUp && x.price >= ob.l && x.price <= ob.h && last(x.b).c > last(x.b).o) {
      return sig(x, 'ict_order_blocks', 'BUY', 69, `Bullish order-block retest ${ob.l.toPrecision(6)}–${ob.h.toPrecision(6)}`);
    }
    if (dispDown && x.price >= ob.l && x.price <= ob.h && last(x.b).c < last(x.b).o) {
      return sig(x, 'ict_order_blocks', 'SELL', 69, `Bearish order-block retest ${ob.l.toPrecision(6)}–${ob.h.toPrecision(6)}`);
    }
  }
  return null;
};
const ictFvg: Fn = (x) => {
  for (let i = x.b.length - 2; i >= Math.max(2, x.b.length - 30); i--) {
    const a = x.b[i - 2], cnd = x.b[i];
    if (cnd.l > a.h) { // bullish FVG a.h..cnd.l
      const mid = (a.h + cnd.l) / 2;
      if (x.price >= a.h && x.price <= cnd.l && last(x.b).c > mid) {
        return sig(x, 'ict_fvg', 'BUY', 68, `Bullish FVG retest ${a.h.toPrecision(6)}–${cnd.l.toPrecision(6)}`);
      }
    }
    if (cnd.h < a.l) { // bearish FVG cnd.h..a.l
      const mid = (cnd.h + a.l) / 2;
      if (x.price <= a.l && x.price >= cnd.h && last(x.b).c < mid) {
        return sig(x, 'ict_fvg', 'SELL', 68, `Bearish FVG retest ${cnd.h.toPrecision(6)}–${a.l.toPrecision(6)}`);
      }
    }
  }
  return null;
};
const ictLiquiditySweep: Fn = (x) => {
  const lb = last(x.b);
  const highs = swings(x.b.slice(0, -1), 'high'), lows = swings(x.b.slice(0, -1), 'low');
  const sh = highs[highs.length - 1], sl = lows[lows.length - 1];
  if (sh && lb.h > sh.price && lb.c < sh.price) {
    return sig(x, 'ict_liquidity_sweep', 'SELL', 70, `Swept swing high ${sh.price.toPrecision(6)}, closed back inside`);
  }
  if (sl && lb.l < sl.price && lb.c > sl.price) {
    return sig(x, 'ict_liquidity_sweep', 'BUY', 70, `Swept swing low ${sl.price.toPrecision(6)}, closed back inside`);
  }
  return null;
};
const ictOte: Fn = (x) => {
  const lows = swings(x.b, 'low'), highs = swings(x.b, 'high');
  const lb = last(x.b);
  const sl = lows[lows.length - 1], sh = highs[highs.length - 1];
  if (sl && sh && sh.idx > sl.idx && sh.price - sl.price > x.atr * 3) {
    const leg = sh.price - sl.price;
    const zoneHi = sh.price - leg * 0.62, zoneLo = sh.price - leg * 0.79;
    if (x.price >= zoneLo && x.price <= zoneHi && lb.c > lb.o) {
      return sig(x, 'ict_ote', 'BUY', 71, `OTE 62–79% retrace of impulse leg, bullish rejection`);
    }
  }
  if (sl && sh && sl.idx > sh.idx && sh.price - sl.price > x.atr * 3) {
    const leg = sh.price - sl.price;
    const zoneLo = sl.price + leg * 0.62, zoneHi = sl.price + leg * 0.79;
    if (x.price >= zoneLo && x.price <= zoneHi && lb.c < lb.o) {
      return sig(x, 'ict_ote', 'SELL', 71, `OTE 62–79% retrace of down impulse, bearish rejection`);
    }
  }
  return null;
};
const smcDemandSupply: Fn = (x) => {
  // Tight base (3 bars, range < 1 ATR) then displacement away; price back at base.
  for (let i = x.b.length - 8; i >= Math.max(0, x.b.length - 40); i--) {
    const base = x.b.slice(i, i + 3);
    const hi = Math.max(...base.map((p) => p.h)), lo = Math.min(...base.map((p) => p.l));
    if (hi - lo > x.atr) continue;
    const after = x.b[i + 3];
    if (!after) continue;
    if (after.c > hi + x.atr && x.price >= lo && x.price <= hi && last(x.b).c > last(x.b).o) {
      return sig(x, 'smc_demand_supply', 'BUY', 69, `Demand base retest ${lo.toPrecision(6)}–${hi.toPrecision(6)}`);
    }
    if (after.c < lo - x.atr && x.price >= lo && x.price <= hi && last(x.b).c < last(x.b).o) {
      return sig(x, 'smc_demand_supply', 'SELL', 69, `Supply base retest ${lo.toPrecision(6)}–${hi.toPrecision(6)}`);
    }
  }
  return null;
};
const vwapMeanReversion: Fn = (x) => {
  const vw = vwapOf(x.b.slice(-40));
  if (vw == null || x.rsi == null) return null;
  const stretch = (x.price - vw) / x.atr;
  if (stretch >= 1.5 && x.rsi >= 70) return sig(x, 'vwap_mean_reversion', 'SELL', 68, `${stretch.toFixed(1)} ATR above VWAP, RSI ${x.rsi.toFixed(0)} — fade`);
  if (stretch <= -1.5 && x.rsi <= 30) return sig(x, 'vwap_mean_reversion', 'BUY', 68, `${Math.abs(stretch).toFixed(1)} ATR below VWAP, RSI ${x.rsi.toFixed(0)} — fade`);
  return null;
};
const newsFade: Fn = (x) => {
  const spike = x.b[x.b.length - 2];
  const ctxMove = x.input.newsMovePct;
  const spikeRange = spike.h - spike.l;
  const isSpike = spikeRange >= x.atr * 3 || (ctxMove != null && Math.abs(ctxMove) >= x.atrPct * 3);
  if (!isSpike) return null;
  const spikeUp = ctxMove != null ? ctxMove > 0 : spike.c > spike.o;
  const closingBack = spikeUp ? last(x.b).c < spike.c : last(x.b).c > spike.c;
  if (!closingBack) return null;
  return sig(x, 'news_fade', spikeUp ? 'SELL' : 'BUY', 66,
    `Spike candle ${(spikeRange / x.atr).toFixed(1)} ATR closing back — fade the overreaction`);
};
const sundayGap: Fn = (x) => {
  let gap = x.input.gapPct ?? null;
  if (gap == null) {
    for (let i = x.b.length - 1; i >= Math.max(1, x.b.length - 6); i--) {
      const g = ((x.b[i].o - x.b[i - 1].c) / x.b[i - 1].c) * 100;
      if (Math.abs(g) >= x.atrPct * 1.5) { gap = g; break; }
    }
  }
  if (gap == null || Math.abs(gap) < x.atrPct * 1.5) return null;
  return sig(x, 'sunday_gap', gap > 0 ? 'SELL' : 'BUY', 64,
    `Open gap ${gap.toFixed(2)}% (≥1.5 ATR) — trade toward the fill`);
};
const fundingFade: Fn = (x) => {
  const fr = x.input.fundingRate;
  if (fr == null || !Number.isFinite(fr) || Math.abs(fr) < 0.0005) return null; // dormant, never faked
  return sig(x, 'funding_fade', fr > 0 ? 'SELL' : 'BUY', 67,
    `Funding ${(fr * 100).toFixed(3)}% extreme — fade the crowded ${fr > 0 ? 'long' : 'short'} side`);
};
const markov: Fn = (x) => {
  const state = (p: AesCandle) => (p.c - p.o > x.atr * 0.25 ? 'U' : p.o - p.c > x.atr * 0.25 ? 'D' : 'F');
  const states = x.b.map(state);
  const cur = states[states.length - 1];
  let up = 0, down = 0;
  for (let i = 0; i < states.length - 1; i++) {
    if (states[i] !== cur) continue;
    if (states[i + 1] === 'U') up++; else if (states[i + 1] === 'D') down++;
  }
  const n = up + down;
  if (n < 8) return null;
  const pUp = up / n;
  if (pUp >= 0.62) return sig(x, 'markov', 'BUY', 60 + pUp * 25, `Markov P(next up | ${cur}) = ${(pUp * 100).toFixed(0)}% (n=${n})`);
  if (pUp <= 0.38) return sig(x, 'markov', 'SELL', 60 + (1 - pUp) * 25, `Markov P(next down | ${cur}) = ${((1 - pUp) * 100).toFixed(0)}% (n=${n})`);
  return null;
};
const ensemble: Fn = (x) => {
  const core = [momentum, breakout, trendFollowing, orderFlow, structure, volumeProfile]
    .map((f) => f(x)).filter((s): s is AesSignal => !!s);
  const buys = core.filter((s) => s.direction === 'BUY'), sells = core.filter((s) => s.direction === 'SELL');
  const side = buys.length > sells.length ? buys : sells;
  if (side.length < 4) return null;
  return sig(x, 'ensemble', side[0].direction, 72 + side.length * 3,
    `Ensemble ${side.length}/6 core signals agree ${side[0].direction} (${side.map((s) => s.strategy).join('+')})`);
};

export const STRATEGY_SIGNAL_FNS: Record<string, (candles: AesCandle[], ctx?: AesContext) => AesSignal | null> = {};
const RAW: Record<string, Fn> = {
  momentum, trend_following: trendFollowing, breakout, orb,
  session_breakout: sessionBreakout, asia_range_breakout: asiaRangeBreakout,
  volume_profile: volumeProfile, order_flow: orderFlow, divergence, structure,
  sniper, prop_firm_sniper: propFirmSniper, scalping, aggressive, compound,
  chart_pattern: chartPattern, ict_order_blocks: ictOrderBlocks, ict_fvg: ictFvg,
  ict_liquidity_sweep: ictLiquiditySweep, ict_bos: ictBos, ict_ote: ictOte,
  smc_demand_supply: smcDemandSupply, vwap_mean_reversion: vwapMeanReversion,
  news_fade: newsFade, sunday_gap: sundayGap, funding_fade: fundingFade,
  markov, ensemble,
};
for (const [id, fn] of Object.entries(RAW)) {
  STRATEGY_SIGNAL_FNS[id] = (candles, ctx = {}) => {
    const x = makeCtx(candles, ctx);
    return x ? fn(x) : null;
  };
}

/** Evaluate one canonical strategy. Unknown id / thin series → null. */
export function evaluateStrategy(id: string, candles: AesCandle[], ctx: AesContext = {}): AesSignal | null {
  const fn = STRATEGY_SIGNAL_FNS[id];
  return fn ? fn(candles, ctx) : null;
}

/** Evaluate a set of strategies on one series, strongest first. */
export function evaluateStrategies(ids: string[], candles: AesCandle[], ctx: AesContext = {}): AesSignal[] {
  const x = makeCtx(candles, ctx);
  if (!x) return [];
  const out: AesSignal[] = [];
  for (const id of ids) {
    const fn = RAW[id];
    if (!fn) continue;
    const s = fn(x);
    if (s) out.push(s);
  }
  return out.sort((a, b) => b.score - a.score);
}
