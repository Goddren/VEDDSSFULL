/* Real subject images for make-a-carousel (Dec 13, 2026).
   Chris: "still matching chart images from previous; I need actual
   pics of candlestick types for the lesson ... user to generate a
   carousel based on whatever they type in with actual images of
   the subject."

   This is a data-driven picture library, rendered natively (SVG in
   the viewer, canvas in the exporter — same specs, same picture):
   every candlestick pattern is drawn from its real OHLC shape with
   trend context and labeled parts; chart patterns are real price
   paths with necklines; indicators are real line/band geometry.
   No generic chart reuse, no AI-generated text in images. */

export type CandleSpec = [open: number, high: number, low: number, close: number];

export interface SubjectLabel {
  text: string;
  /** candle index (candlestick) or 0..1 x fraction (path/lines) */
  at: number;
  anchor: "high" | "low" | "close" | "open" | "point";
  y?: number; // price-space y for path/lines labels
}

export interface CandlestickPattern {
  kind: "candlestick";
  id: string;
  name: string;
  bias: "bullish" | "bearish" | "indecision";
  signal: string; // what it signals, street language
  candles: CandleSpec[]; // context + pattern, price space 0..100
  highlight: number[]; // indices that ARE the pattern
  labels: SubjectLabel[];
}

export interface ChartPattern {
  kind: "chart-pattern";
  id: string;
  name: string;
  bias: "bullish" | "bearish" | "either";
  signal: string;
  points: [number, number][]; // [x 0..1, price 0..100] real price path
  neckline?: number; // price-space y of the neckline / breakout line
  labels: SubjectLabel[];
}

export interface IndicatorImage {
  kind: "indicator";
  id: string;
  name: string;
  signal: string;
  /** price panel series (top) */
  price: number[];
  /** overlay lines on the price panel (MA, bands, VWAP, fib handled apart) */
  overlays?: { name: string; values: number[]; dashed?: boolean }[];
  /** lower panel series (RSI / MACD / volume bars) */
  panel?: { name: string; values: number[]; bars?: boolean; guides?: [number, string][]; zero?: boolean };
  /** horizontal levels on the price panel (Fibonacci) */
  levels?: { y: number; label: string }[];
  labels: SubjectLabel[];
}

export interface LinesImage {
  kind: "lines";
  id: string;
  name: string;
  signal: string;
  series: { name: string; points: [number, number][]; dashed?: boolean }[];
  xLabel: string;
  yLabel: string;
  labels: SubjectLabel[];
}

export type SubjectImage = CandlestickPattern | ChartPattern | IndicatorImage | LinesImage;

const down = (n: number, from: number, step: number): CandleSpec[] =>
  Array.from({ length: n }, (_, i) => {
    const o = from - i * step;
    return [o, o + 2, o - step - 2, o - step] as CandleSpec;
  });
const up = (n: number, from: number, step: number): CandleSpec[] =>
  Array.from({ length: n }, (_, i) => {
    const o = from + i * step;
    return [o, o + step + 2, o - 2, o + step] as CandleSpec;
  });

export const CANDLESTICK_PATTERNS: CandlestickPattern[] = [
  {
    kind: "candlestick", id: "candle-anatomy", name: "Anatomy of one candle", bias: "indecision",
    signal: "One candle is the whole fight: open, high, low, close. Body = who won. Wicks = where price got rejected.",
    candles: [[38, 88, 14, 72]], highlight: [0],
    labels: [
      { text: "HIGH — buyers' best push", at: 0, anchor: "high" },
      { text: "CLOSE — who won", at: 0, anchor: "close" },
      { text: "OPEN — where it started", at: 0, anchor: "open" },
      { text: "LOW — sellers' best drag", at: 0, anchor: "low" },
    ],
  },
  {
    kind: "candlestick", id: "doji", name: "Doji", bias: "indecision",
    signal: "Open and close at the same spot — nobody won. After a run, a doji says the move is tired. Wait for confirmation.",
    candles: [...up(3, 30, 11), [63, 78, 48, 63.5]], highlight: [3],
    labels: [
      { text: "long upper wick — buyers rejected", at: 3, anchor: "high" },
      { text: "open ≈ close — a tie", at: 3, anchor: "close" },
      { text: "long lower wick — sellers rejected", at: 3, anchor: "low" },
    ],
  },
  {
    kind: "candlestick", id: "hammer", name: "Hammer", bias: "bullish",
    signal: "Sellers dragged it down, buyers snatched it back before the close. At the bottom of a drop, that's a reversal warning.",
    candles: [...down(3, 78, 12), [42, 46, 14, 44]], highlight: [3],
    labels: [
      { text: "small body up top", at: 3, anchor: "close" },
      { text: "long lower wick — dip bought up", at: 3, anchor: "low" },
    ],
  },
  {
    kind: "candlestick", id: "inverted-hammer", name: "Inverted Hammer", bias: "bullish",
    signal: "Buyers pushed it way up, sellers pulled it back — but buyers showed up at the bottom. Needs a green confirm next candle.",
    candles: [...down(3, 80, 12), [42, 74, 39, 45]], highlight: [3],
    labels: [
      { text: "long upper wick — buyers tested higher", at: 3, anchor: "high" },
      { text: "small body down low", at: 3, anchor: "open" },
    ],
  },
  {
    kind: "candlestick", id: "shooting-star", name: "Shooting Star", bias: "bearish",
    signal: "Same shape as inverted hammer, but at the TOP of a run: buyers pushed, got rejected hard. Reversal warning down.",
    candles: [...up(3, 28, 12), [64, 92, 61, 66]], highlight: [3],
    labels: [
      { text: "long upper wick — push rejected", at: 3, anchor: "high" },
      { text: "small body — closed near open", at: 3, anchor: "close" },
    ],
  },
  {
    kind: "candlestick", id: "hanging-man", name: "Hanging Man", bias: "bearish",
    signal: "Hammer shape at the TOP of a run. Sellers showed they can drag it down — if the next candle confirms, get careful.",
    candles: [...up(3, 26, 12), [62, 66, 34, 64]], highlight: [3],
    labels: [
      { text: "small body at the top", at: 3, anchor: "close" },
      { text: "long lower wick — sellers flexed", at: 3, anchor: "low" },
    ],
  },
  {
    kind: "candlestick", id: "bullish-engulfing", name: "Bullish Engulfing", bias: "bullish",
    signal: "A big green body swallows the whole red candle before it. Buyers just took the wheel — classic bottom signal.",
    candles: [...down(2, 80, 10), [58, 61, 44, 47], [45, 74, 43, 72]], highlight: [2, 3],
    labels: [
      { text: "red candle — sellers in control", at: 2, anchor: "high" },
      { text: "green body swallows it whole", at: 3, anchor: "close" },
    ],
  },
  {
    kind: "candlestick", id: "bearish-engulfing", name: "Bearish Engulfing", bias: "bearish",
    signal: "A big red body swallows the whole green candle before it at the top. Sellers just took the wheel.",
    candles: [...up(2, 26, 11), [50, 62, 47, 59], [61, 63, 34, 37]], highlight: [2, 3],
    labels: [
      { text: "green candle — buyers in control", at: 2, anchor: "low" },
      { text: "red body swallows it whole", at: 3, anchor: "close" },
    ],
  },
  {
    kind: "candlestick", id: "morning-star", name: "Morning Star", bias: "bullish",
    signal: "Three acts: big red, tiny pause, big green closing back into the red. The night ends — bottom reversal.",
    candles: [...down(2, 84, 8), [66, 68, 40, 43], [42, 48, 38, 45], [46, 76, 44, 73]], highlight: [2, 3, 4],
    labels: [
      { text: "1 · big red — sellers push", at: 2, anchor: "high" },
      { text: "2 · tiny star — pause", at: 3, anchor: "low" },
      { text: "3 · big green — buyers answer", at: 4, anchor: "close" },
    ],
  },
  {
    kind: "candlestick", id: "evening-star", name: "Evening Star", bias: "bearish",
    signal: "Big green, tiny pause at the top, big red closing back into the green. Day is over — top reversal.",
    candles: [...up(2, 22, 9), [42, 68, 40, 65], [66, 72, 62, 68], [67, 69, 38, 41]], highlight: [2, 3, 4],
    labels: [
      { text: "1 · big green — buyers push", at: 2, anchor: "low" },
      { text: "2 · tiny star — pause", at: 3, anchor: "high" },
      { text: "3 · big red — sellers answer", at: 4, anchor: "close" },
    ],
  },
  {
    kind: "candlestick", id: "harami", name: "Harami", bias: "indecision",
    signal: "A small candle tucked inside the big one before it — momentum just stalled. The pause before a possible turn.",
    candles: [...down(2, 84, 8), [66, 68, 36, 39], [52, 56, 46, 50]], highlight: [2, 3],
    labels: [
      { text: "big mother candle", at: 2, anchor: "high" },
      { text: "small candle inside her range", at: 3, anchor: "close" },
    ],
  },
  {
    kind: "candlestick", id: "marubozu", name: "Marubozu", bias: "bullish",
    signal: "All body, no wicks — buyers owned it from open to close, no rejection anywhere. Pure conviction candle.",
    candles: [...down(2, 62, 6), [44, 82, 44, 82]], highlight: [2],
    labels: [
      { text: "close = high — no upper wick", at: 2, anchor: "high" },
      { text: "open = low — no lower wick", at: 2, anchor: "low" },
    ],
  },
  {
    kind: "candlestick", id: "spinning-top", name: "Spinning Top", bias: "indecision",
    signal: "Small body, wicks both ways — buyers and sellers both took shots, nobody landed. Indecision; wait for the next candle.",
    candles: [...up(3, 30, 10), [58, 76, 42, 61]], highlight: [3],
    labels: [
      { text: "wick up — buyers tried", at: 3, anchor: "high" },
      { text: "tiny body — tie game", at: 3, anchor: "close" },
      { text: "wick down — sellers tried", at: 3, anchor: "low" },
    ],
  },
  {
    kind: "candlestick", id: "three-white-soldiers", name: "Three White Soldiers", bias: "bullish",
    signal: "Three strong green candles marching up, each closing higher. Buyers in formation — trend reversal with muscle.",
    candles: [...down(2, 56, 6), [42, 60, 40, 58], [54, 72, 52, 70], [66, 84, 64, 82]], highlight: [2, 3, 4],
    labels: [
      { text: "soldier 1 — buyers step in", at: 2, anchor: "low" },
      { text: "soldier 3 — higher close again", at: 4, anchor: "close" },
    ],
  },
  {
    kind: "candlestick", id: "three-black-crows", name: "Three Black Crows", bias: "bearish",
    signal: "Three strong red candles marching down, each closing lower. Sellers in formation — top reversal with muscle.",
    candles: [...up(2, 40, 7), [60, 62, 42, 44], [48, 50, 30, 32], [36, 38, 18, 20]], highlight: [2, 3, 4],
    labels: [
      { text: "crow 1 — sellers step in", at: 2, anchor: "high" },
      { text: "crow 3 — lower close again", at: 4, anchor: "close" },
    ],
  },
  {
    kind: "candlestick", id: "piercing-line", name: "Piercing Line", bias: "bullish",
    signal: "Red candle, then green opens lower but closes back above the red's halfway point. Buyers pierced the selling.",
    candles: [...down(2, 82, 8), [64, 66, 42, 45], [40, 62, 38, 59]], highlight: [2, 3],
    labels: [
      { text: "red body — sellers push", at: 2, anchor: "high" },
      { text: "green closes past halfway up", at: 3, anchor: "close" },
    ],
  },
  {
    kind: "candlestick", id: "dark-cloud-cover", name: "Dark Cloud Cover", bias: "bearish",
    signal: "Green candle, then red opens higher but closes back below the green's halfway point. A cloud over the rally.",
    candles: [...up(2, 24, 9), [44, 66, 42, 63], [68, 70, 46, 50]], highlight: [2, 3],
    labels: [
      { text: "green body — buyers push", at: 2, anchor: "low" },
      { text: "red closes past halfway down", at: 3, anchor: "close" },
    ],
  },
  {
    kind: "candlestick", id: "tweezer-bottom", name: "Tweezer Bottom", bias: "bullish",
    signal: "Two candles, same exact low — sellers hit that floor twice and couldn't break it. The floor is real.",
    candles: [...down(2, 80, 12), [54, 57, 30, 36], [37, 58, 30, 55]], highlight: [2, 3],
    labels: [
      { text: "first test of the floor", at: 2, anchor: "low" },
      { text: "same low — floor holds", at: 3, anchor: "low" },
    ],
  },
  {
    kind: "candlestick", id: "tweezer-top", name: "Tweezer Top", bias: "bearish",
    signal: "Two candles, same exact high — buyers hit that ceiling twice and couldn't break it. The ceiling is real.",
    candles: [...up(2, 24, 12), [50, 76, 47, 70], [69, 76, 48, 53]], highlight: [2, 3],
    labels: [
      { text: "first test of the ceiling", at: 2, anchor: "high" },
      { text: "same high — ceiling holds", at: 3, anchor: "high" },
    ],
  },
  {
    kind: "candlestick", id: "dragonfly-doji", name: "Dragonfly Doji", bias: "bullish",
    signal: "Open, high, close all at the top, one long tail down — sellers got fully rejected. Bullish at a bottom.",
    candles: [...down(3, 80, 12), [44, 46, 12, 45]], highlight: [3],
    labels: [
      { text: "open ≈ high ≈ close", at: 3, anchor: "close" },
      { text: "one long tail — dip rejected", at: 3, anchor: "low" },
    ],
  },
  {
    kind: "candlestick", id: "gravestone-doji", name: "Gravestone Doji", bias: "bearish",
    signal: "Open, low, close all at the bottom, one long wick up — buyers got fully rejected. Bearish at a top.",
    candles: [...up(3, 26, 12), [64, 92, 62, 65]], highlight: [3],
    labels: [
      { text: "one long wick — rally rejected", at: 3, anchor: "high" },
      { text: "open ≈ low ≈ close", at: 3, anchor: "open" },
    ],
  },
];

export const CHART_PATTERNS: ChartPattern[] = [
  {
    kind: "chart-pattern", id: "head-and-shoulders", name: "Head and Shoulders", bias: "bearish",
    signal: "Left shoulder, higher head, right shoulder — buyers ran out of strength. Break the neckline and the top is in.",
    points: [[0, 34], [0.14, 62], [0.28, 44], [0.44, 84], [0.6, 44], [0.74, 62], [0.88, 42], [1, 24]],
    neckline: 43,
    labels: [
      { text: "left shoulder", at: 0.14, anchor: "point", y: 62 },
      { text: "HEAD — highest push", at: 0.44, anchor: "point", y: 84 },
      { text: "right shoulder — weaker", at: 0.74, anchor: "point", y: 62 },
      { text: "neckline breaks = confirmed", at: 0.9, anchor: "point", y: 43 },
    ],
  },
  {
    kind: "chart-pattern", id: "inverse-head-and-shoulders", name: "Inverse Head and Shoulders", bias: "bullish",
    signal: "The flip: shoulder, deeper head, shoulder at the bottom. Break up through the neckline and the bottom is in.",
    points: [[0, 66], [0.14, 40], [0.28, 58], [0.44, 18], [0.6, 58], [0.74, 40], [0.88, 60], [1, 78]],
    neckline: 59,
    labels: [
      { text: "left shoulder", at: 0.14, anchor: "point", y: 40 },
      { text: "HEAD — deepest drop", at: 0.44, anchor: "point", y: 18 },
      { text: "right shoulder — higher low", at: 0.74, anchor: "point", y: 40 },
      { text: "neckline breaks = confirmed", at: 0.9, anchor: "point", y: 59 },
    ],
  },
  {
    kind: "chart-pattern", id: "double-top", name: "Double Top", bias: "bearish",
    signal: "Price hit the same ceiling twice and got turned away both times. Lose the middle valley and it's confirmed down.",
    points: [[0, 30], [0.2, 78], [0.42, 52], [0.64, 78], [0.84, 50], [1, 30]],
    neckline: 51,
    labels: [
      { text: "top 1 — ceiling", at: 0.2, anchor: "point", y: 78 },
      { text: "top 2 — same ceiling, rejected", at: 0.64, anchor: "point", y: 78 },
      { text: "valley breaks = confirmed", at: 0.85, anchor: "point", y: 51 },
    ],
  },
  {
    kind: "chart-pattern", id: "double-bottom", name: "Double Bottom", bias: "bullish",
    signal: "Price hit the same floor twice and bounced both times. Break the middle peak and it's confirmed up.",
    points: [[0, 72], [0.2, 24], [0.42, 50], [0.64, 24], [0.84, 52], [1, 74]],
    neckline: 51,
    labels: [
      { text: "bottom 1 — floor", at: 0.2, anchor: "point", y: 24 },
      { text: "bottom 2 — same floor, held", at: 0.64, anchor: "point", y: 24 },
      { text: "peak breaks = confirmed", at: 0.85, anchor: "point", y: 51 },
    ],
  },
  {
    kind: "chart-pattern", id: "ascending-triangle", name: "Ascending Triangle", bias: "bullish",
    signal: "Flat ceiling, rising floor — buyers keep paying more, squeezing price against resistance. Breakout usually goes up.",
    points: [[0, 30], [0.16, 74], [0.34, 44], [0.5, 74], [0.66, 56], [0.8, 74], [0.9, 64], [1, 88]],
    neckline: 74,
    labels: [
      { text: "flat resistance ceiling", at: 0.5, anchor: "point", y: 74 },
      { text: "higher lows — buyers squeeze", at: 0.66, anchor: "point", y: 56 },
      { text: "breakout", at: 0.97, anchor: "point", y: 88 },
    ],
  },
  {
    kind: "chart-pattern", id: "descending-triangle", name: "Descending Triangle", bias: "bearish",
    signal: "Flat floor, falling ceiling — sellers keep accepting less, squeezing price against support. Breakdown usually goes down.",
    points: [[0, 72], [0.16, 28], [0.34, 58], [0.5, 28], [0.66, 46], [0.8, 28], [0.9, 38], [1, 14]],
    neckline: 28,
    labels: [
      { text: "flat support floor", at: 0.5, anchor: "point", y: 28 },
      { text: "lower highs — sellers squeeze", at: 0.66, anchor: "point", y: 46 },
      { text: "breakdown", at: 0.97, anchor: "point", y: 14 },
    ],
  },
  {
    kind: "chart-pattern", id: "bull-flag", name: "Bull Flag", bias: "bullish",
    signal: "Sharp pole up, then a small slanted drift down — a breather, not a reversal. Break the flag top and the run continues.",
    points: [[0, 18], [0.3, 80], [0.44, 66], [0.56, 74], [0.68, 60], [0.8, 68], [1, 92]],
    labels: [
      { text: "the pole — sharp run up", at: 0.18, anchor: "point", y: 52 },
      { text: "the flag — small drift down", at: 0.62, anchor: "point", y: 74 },
      { text: "continuation", at: 0.97, anchor: "point", y: 92 },
    ],
  },
  {
    kind: "chart-pattern", id: "bear-flag", name: "Bear Flag", bias: "bearish",
    signal: "Sharp pole down, small slanted drift up — a breather before more downside. Lose the flag bottom and it continues.",
    points: [[0, 84], [0.3, 22], [0.44, 36], [0.56, 28], [0.68, 42], [0.8, 34], [1, 10]],
    labels: [
      { text: "the pole — sharp drop", at: 0.18, anchor: "point", y: 52 },
      { text: "the flag — small drift up", at: 0.62, anchor: "point", y: 42 },
      { text: "continuation", at: 0.97, anchor: "point", y: 10 },
    ],
  },
  {
    kind: "chart-pattern", id: "rising-wedge", name: "Rising Wedge", bias: "bearish",
    signal: "Price climbs but the range keeps narrowing — each push gains less. Wedges rising like this usually break DOWN.",
    points: [[0, 22], [0.16, 52], [0.3, 36], [0.46, 64], [0.6, 50], [0.74, 72], [0.86, 62], [1, 34]],
    labels: [
      { text: "higher highs, barely", at: 0.74, anchor: "point", y: 72 },
      { text: "range narrowing — momentum dying", at: 0.45, anchor: "point", y: 36 },
      { text: "breaks down", at: 0.97, anchor: "point", y: 34 },
    ],
  },
  {
    kind: "chart-pattern", id: "falling-wedge", name: "Falling Wedge", bias: "bullish",
    signal: "Price slides but the range keeps narrowing — sellers running out of steam. Wedges falling like this usually break UP.",
    points: [[0, 80], [0.16, 50], [0.3, 66], [0.46, 38], [0.6, 52], [0.74, 30], [0.86, 40], [1, 68]],
    labels: [
      { text: "lower lows, barely", at: 0.74, anchor: "point", y: 30 },
      { text: "range narrowing — selling dying", at: 0.45, anchor: "point", y: 66 },
      { text: "breaks up", at: 0.97, anchor: "point", y: 68 },
    ],
  },
  {
    kind: "chart-pattern", id: "cup-and-handle", name: "Cup and Handle", bias: "bullish",
    signal: "A rounded U recovery (the cup), a small dip (the handle), then breakout over the rim. Slow base, strong launch.",
    points: [[0, 74], [0.12, 46], [0.26, 28], [0.42, 22], [0.58, 30], [0.7, 52], [0.78, 74], [0.86, 62], [0.93, 70], [1, 90]],
    neckline: 74,
    labels: [
      { text: "the cup — rounded base", at: 0.42, anchor: "point", y: 22 },
      { text: "the handle — small dip", at: 0.86, anchor: "point", y: 62 },
      { text: "rim breaks = launch", at: 0.97, anchor: "point", y: 90 },
    ],
  },
  {
    kind: "chart-pattern", id: "support-resistance", name: "Support & Resistance", bias: "either",
    signal: "Support is the floor buyers defend, resistance the ceiling sellers defend. Trade the reaction at the line, not the middle.",
    points: [[0, 58], [0.14, 76], [0.28, 40], [0.42, 76], [0.56, 40], [0.7, 76], [0.84, 44], [1, 62]],
    labels: [
      { text: "RESISTANCE — ceiling sellers defend", at: 0.42, anchor: "point", y: 76 },
      { text: "SUPPORT — floor buyers defend", at: 0.56, anchor: "point", y: 40 },
    ],
  },
];

const seq = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => Math.round(f(i) * 10) / 10);

export const INDICATOR_IMAGES: IndicatorImage[] = [
  {
    kind: "indicator", id: "rsi", name: "RSI — Relative Strength Index",
    signal: "RSI runs 0–100. Over 70 = stretched hot, under 30 = washed out. It's a speedometer, not a signal by itself.",
    price: seq(24, (i) => 34 + i * 2.1 + Math.sin(i / 2.4) * 4),
    panel: {
      name: "RSI", values: seq(24, (i) => 42 + i * 1.7 + Math.sin(i / 2.4) * 7),
      guides: [[70, "70 — overbought"], [30, "30 — oversold"]],
    },
    labels: [
      { text: "price climbing", at: 0.8, anchor: "point", y: 82 },
      { text: "RSI pushing over 70 — stretched", at: 0.8, anchor: "point", y: 20 },
    ],
  },
  {
    kind: "indicator", id: "rsi-divergence", name: "RSI Divergence",
    signal: "Price makes a higher high but RSI makes a lower high — momentum is lying. That's bearish divergence: the run is tired.",
    price: [40, 48, 58, 66, 60, 54, 58, 66, 74, 80, 76, 70],
    panel: {
      name: "RSI", values: [46, 56, 68, 76, 68, 58, 60, 64, 67, 65, 58, 50],
      guides: [[70, "70"], [30, "30"]],
    },
    labels: [
      { text: "price: HIGHER high", at: 0.82, anchor: "point", y: 80 },
      { text: "RSI: LOWER high — divergence", at: 0.82, anchor: "point", y: 18 },
    ],
  },
  {
    kind: "indicator", id: "macd", name: "MACD",
    signal: "Fast line crosses over the slow signal line = momentum shifting up. Histogram bars shrinking = the move is losing steam.",
    price: seq(24, (i) => 40 + Math.sin(i / 3.4) * 12 + i * 1.1),
    panel: {
      name: "MACD", zero: true,
      values: seq(24, (i) => Math.sin(i / 3.4 - 0.5) * 26),
      bars: true,
    },
    labels: [
      { text: "histogram bars grow — momentum builds", at: 0.72, anchor: "point", y: 18 },
    ],
  },
  {
    kind: "indicator", id: "moving-average-crossover", name: "Moving Average Crossover",
    signal: "Fast average crosses ABOVE the slow one (golden cross) = trend turning up. Below (death cross) = trend turning down.",
    price: seq(26, (i) => 62 - i * 1.15 + Math.max(0, i - 13) * 2.6 + Math.sin(i / 2) * 2.5),
    overlays: [
      { name: "fast MA", values: seq(26, (i) => 62 - i * 1.05 + Math.max(0, i - 13) * 2.3) },
      { name: "slow MA", values: seq(26, (i) => 58 - i * 0.45 + Math.max(0, i - 16) * 1.1), dashed: true },
    ],
    labels: [
      { text: "fast MA crosses ABOVE slow MA", at: 0.62, anchor: "point", y: 62 },
    ],
  },
  {
    kind: "indicator", id: "bollinger-bands", name: "Bollinger Bands",
    signal: "Bands wrap price like a rubber band. Squeeze = quiet before a move. Riding the upper band = strong, not automatically a sell.",
    price: seq(26, (i) => 50 + Math.sin(i / 2.6) * (4 + Math.max(0, i - 14) * 1.6) + Math.max(0, i - 15) * 1.8),
    overlays: [
      { name: "upper band", values: seq(26, (i) => 58 + Math.max(0, i - 15) * 2.6) },
      { name: "middle (20 MA)", values: seq(26, (i) => 50 + Math.max(0, i - 15) * 1.8), dashed: true },
      { name: "lower band", values: seq(26, (i) => 42 + Math.max(0, i - 15) * 1.0) },
    ],
    labels: [
      { text: "the squeeze — bands pinch", at: 0.4, anchor: "point", y: 64 },
      { text: "expansion — move releases", at: 0.85, anchor: "point", y: 84 },
    ],
  },
  {
    kind: "indicator", id: "vwap", name: "VWAP",
    signal: "VWAP is the average price weighted by volume — the day's fair price. Above it buyers are winning the day, below it sellers are.",
    price: seq(24, (i) => 46 + Math.sin(i / 3) * 9 + i * 0.9),
    overlays: [{ name: "VWAP", values: seq(24, (i) => 47 + i * 0.75), dashed: true }],
    labels: [
      { text: "price above VWAP — buyers winning", at: 0.78, anchor: "point", y: 80 },
      { text: "VWAP — fair price line", at: 0.3, anchor: "point", y: 40 },
    ],
  },
  {
    kind: "indicator", id: "fibonacci", name: "Fibonacci Retracement",
    signal: "After a big move, price often pulls back to 38.2%, 50%, or 61.8% of it before continuing. Those are the watch levels.",
    price: [24, 34, 46, 58, 70, 82, 76, 68, 62, 58, 64, 74, 84],
    levels: [
      { y: 82, label: "0% — swing high" },
      { y: 60, label: "38.2%" },
      { y: 53, label: "50%" },
      { y: 46, label: "61.8% — golden pocket" },
      { y: 24, label: "100% — swing low" },
    ],
    labels: [
      { text: "pullback stalls near 61.8%", at: 0.72, anchor: "point", y: 58 },
    ],
  },
  {
    kind: "indicator", id: "volume", name: "Volume",
    signal: "Volume is conviction. Breakouts on big green bars are real; breakouts on tiny bars are usually fakeouts.",
    price: [44, 46, 45, 47, 46, 48, 47, 49, 52, 58, 66, 74, 80],
    panel: { name: "VOLUME", bars: true, values: [22, 18, 20, 17, 19, 16, 18, 21, 34, 52, 68, 80, 64] },
    labels: [
      { text: "quiet base — low volume", at: 0.25, anchor: "point", y: 18 },
      { text: "breakout bars explode — conviction", at: 0.85, anchor: "point", y: 18 },
    ],
  },
];

export const LINES_IMAGES: LinesImage[] = [
  {
    kind: "lines", id: "options-payoff", name: "Options Payoff — Call vs Put",
    signal: "Call pays when price rises past the strike; put pays when it falls. Flat part = max loss is the premium you paid.",
    xLabel: "stock price at expiry →", yLabel: "profit / loss",
    series: [
      { name: "CALL", points: [[0, 34], [0.5, 34], [1, 88]] },
      { name: "PUT", points: [[0, 88], [0.5, 34], [1, 34]], dashed: true },
    ],
    labels: [
      { text: "strike price", at: 0.5, anchor: "point", y: 26 },
      { text: "flat = premium lost, capped", at: 0.22, anchor: "point", y: 44 },
    ],
  },
  {
    kind: "lines", id: "leverage-margin", name: "Leverage & Margin",
    signal: "Leverage multiplies BOTH ways: 10x means a 1% move is 10% of your margin — and a 10% move against you wipes it. Liquidation is real.",
    xLabel: "price move against you →", yLabel: "your margin left",
    series: [
      { name: "1x — no leverage", points: [[0, 88], [1, 78]] },
      { name: "10x leverage", points: [[0, 88], [0.1, 8], [1, 8]] },
    ],
    labels: [
      { text: "10% move = margin gone at 10x", at: 0.12, anchor: "point", y: 20 },
    ],
  },
  {
    kind: "lines", id: "order-types", name: "Order Types on a Chart",
    signal: "Market = now at any price. Limit = only at your price or better. Stop = triggers when price hits your line. Know which one you're placing.",
    xLabel: "time →", yLabel: "price",
    series: [
      { name: "price", points: [[0, 40], [0.2, 58], [0.4, 48], [0.6, 70], [0.8, 62], [1, 78]] },
      { name: "limit buy", points: [[0, 34], [1, 34]], dashed: true },
      { name: "stop loss", points: [[0, 22], [1, 22]], dashed: true },
    ],
    labels: [
      { text: "LIMIT — buy only down here", at: 0.5, anchor: "point", y: 38 },
      { text: "STOP — exit if it falls here", at: 0.5, anchor: "point", y: 14 },
    ],
  },
];

export const SUBJECT_IMAGES: SubjectImage[] = [
  ...CANDLESTICK_PATTERNS, ...CHART_PATTERNS, ...INDICATOR_IMAGES, ...LINES_IMAGES,
];
export const SUBJECT_IMAGE_IDS = SUBJECT_IMAGES.map((i) => i.id);
export function subjectImageById(id: unknown): SubjectImage | null {
  return SUBJECT_IMAGES.find((i) => i.id === id) ?? null;
}

/* ── Topic router: whatever they type → the actual picture ──────────
   Ordered specific-first so "inverted hammer" never resolves to
   "hammer" and "bearish engulfing" never to generic engulfing. */
const ALIASES: [RegExp, string][] = [
  [/\binverted hammer\b/, "inverted-hammer"],
  [/\bshooting star\b/, "shooting-star"],
  [/\bhanging man\b/, "hanging-man"],
  [/\bdragonfly\b/, "dragonfly-doji"],
  [/\bgravestone\b/, "gravestone-doji"],
  [/\bbullish engulfing\b/, "bullish-engulfing"],
  [/\bbearish engulfing\b/, "bearish-engulfing"],
  [/\bmorning star\b/, "morning-star"],
  [/\bevening star\b/, "evening-star"],
  [/\bthree white soldiers\b/, "three-white-soldiers"],
  [/\bthree black crows\b/, "three-black-crows"],
  [/\bpiercing line\b/, "piercing-line"],
  [/\bdark cloud\b/, "dark-cloud-cover"],
  [/\btweezer (bottom|low)s?\b/, "tweezer-bottom"],
  [/\btweezer (top|high)s?\b/, "tweezer-top"],
  [/\bspinning top\b/, "spinning-top"],
  [/\bmarubozu\b/, "marubozu"],
  [/\bharami\b/, "harami"],
  [/\bdoji\b/, "doji"],
  [/\bhammer\b/, "hammer"],
  [/\bengulfing\b/, "bullish-engulfing"],
  [/\bcandle anatomy\b|\bcandlestick anatomy\b|\banatomy of a candlestick\b|\banatomy of a candle\b|\bparts of a candle\b|\bohlc\b/, "candle-anatomy"],
  [/\binverse head and shoulders\b|\binverted head and shoulders\b/, "inverse-head-and-shoulders"],
  [/\bhead and shoulders\b/, "head-and-shoulders"],
  [/\bdouble top\b/, "double-top"],
  [/\bdouble bottom\b/, "double-bottom"],
  [/\bascending triangle\b/, "ascending-triangle"],
  [/\bdescending triangle\b/, "descending-triangle"],
  [/\bbull flag\b|\bflag after the pole\b/, "bull-flag"],
  [/\bbear flag\b/, "bear-flag"],
  [/\brising wedge\b/, "rising-wedge"],
  [/\bfalling wedge\b/, "falling-wedge"],
  [/\bcup and handle\b/, "cup-and-handle"],
  [/\bsupport and resistance\b|\bsupport & resistance\b|\bsupport floor\b|\bresistance ceiling\b|\bs\/r\b/, "support-resistance"],
  [/\brsi divergence\b|\bdivergence\b/, "rsi-divergence"],
  [/\brsi\b|relative strength/, "rsi"],
  [/\bmacd\b/, "macd"],
  [/\bgolden cross\b|\bdeath cross\b|\bmoving average\b|\bema\b|\bsma\b/, "moving-average-crossover"],
  [/\bbollinger\b/, "bollinger-bands"],
  [/\bvwap\b/, "vwap"],
  [/\bfibonacci\b|\bfib\b/, "fibonacci"],
  [/\bvolume\b/, "volume"],
  [/\boptions? (payoff|basics|explained)\b|\bcall vs put\b|\bcalls and puts\b/, "options-payoff"],
  [/\bleverage\b|\bmargin call\b|\bliquidation\b/, "leverage-margin"],
  [/\border types?\b|\blimit order\b|\bstop order\b|\bmarket order\b/, "order-types"],
];

export function detectSubjectImage(text: string): SubjectImage | null {
  const hay = ` ${String(text || "").toLowerCase()} `;
  for (const [re, id] of ALIASES) if (re.test(hay)) return subjectImageById(id);
  return null;
}

/** Family topics ("candlestick types") deal a DIFFERENT real picture
 *  to every slide — one pattern per slide, never the same chart. */
const FAMILIES: { re: RegExp; ids: string[] }[] = [
  {
    re: /\bcandlesticks?\b|\bcandle (types|patterns|sticks)\b|\bcandles\b/,
    ids: ["candle-anatomy", "doji", "hammer", "bullish-engulfing", "shooting-star",
      "morning-star", "bearish-engulfing", "spinning-top", "three-white-soldiers",
      "evening-star", "marubozu", "tweezer-bottom"],
  },
  {
    re: /\bchart patterns?\b|\bprice patterns?\b/,
    ids: ["head-and-shoulders", "double-bottom", "ascending-triangle", "bull-flag",
      "double-top", "cup-and-handle", "falling-wedge", "descending-triangle"],
  },
  {
    re: /\bindicators?\b|\btechnical analysis\b/,
    ids: ["rsi", "macd", "moving-average-crossover", "bollinger-bands",
      "fibonacci", "vwap", "volume", "rsi-divergence"],
  },
];

export function planSubjectImages(topic: string, count: number): (SubjectImage | null)[] {
  const hay = String(topic || "").toLowerCase();
  const family = FAMILIES.find((f) => f.re.test(hay));
  if (family) {
    return Array.from({ length: count }, (_, i) =>
      subjectImageById(family.ids[i % family.ids.length]));
  }
  const single = detectSubjectImage(topic);
  return Array.from({ length: count }, () => single);
}

/** The picture for one slide: the section's own subtopic wins
 *  (a slide about the doji gets the doji), else the topic plan
 *  deals this slide its pattern, else null → concept diagram. */
export function resolveSlideImage(
  topic: string, heading: string, body: string, index = 0, total = 1,
): SubjectImage | null {
  const own = detectSubjectImage(`${heading} ${body}`);
  if (own) return own;
  const plan = planSubjectImages(topic, Math.max(total, index + 1));
  return plan[index] ?? null;
}
