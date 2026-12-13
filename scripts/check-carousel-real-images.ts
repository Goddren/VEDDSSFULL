/**
 * check-carousel-real-images.ts — REAL subject images in
 * make-a-carousel (Dec 13, 2026; Chris: "actual pics of candlestick
 * types for the lesson ... generate a carousel based on whatever
 * they type in with actual images of the subject").
 *
 * A. Library: every candlestick pattern has distinct real OHLC
 *    specs, highlight + labeled parts; shapes match their names.
 * B. Topic routing: typed topic / slide section → correct picture.
 * C. Family topics deal a different pattern to every slide.
 * D. ensureSlideVisual attaches the picture; unknown topic keeps
 *    the honest concept diagram, never a recycled chart.
 * E. Wiring: prompt lists library ids, viewer + exporter render
 *    the same specs.
 *
 * Run: npx tsx scripts/check-carousel-real-images.ts
 */
import { readFileSync } from 'fs';
import {
  CANDLESTICK_PATTERNS, CHART_PATTERNS, INDICATOR_IMAGES, LINES_IMAGES,
  SUBJECT_IMAGES, detectSubjectImage, planSubjectImages, resolveSlideImage,
} from '../shared/subject-images';
import { ensureSlideVisual, isValidSlideVisual } from '../shared/carousel-slide-visual';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${detail}`); }
}

console.log('A. Library integrity');
check('A1 coverage: 21 candlestick + 12 chart + 8 indicator + 3 lines',
  CANDLESTICK_PATTERNS.length === 21 && CHART_PATTERNS.length === 12
  && INDICATOR_IMAGES.length === 8 && LINES_IMAGES.length === 3,
  `${CANDLESTICK_PATTERNS.length}/${CHART_PATTERNS.length}/${INDICATOR_IMAGES.length}/${LINES_IMAGES.length}`);
check('A2 ids unique', new Set(SUBJECT_IMAGES.map((i) => i.id)).size === SUBJECT_IMAGES.length);
check('A3 no two candlestick patterns share candle specs', (() => {
  const seen = new Set<string>();
  for (const p of CANDLESTICK_PATTERNS) {
    const key = JSON.stringify(p.candles.slice(-p.highlight.length));
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
})());
check('A4 every pattern: highlight in range, labels, signal', CANDLESTICK_PATTERNS.every((p) =>
  p.highlight.length >= 1 && p.highlight.every((i) => i >= 0 && i < p.candles.length)
  && p.labels.length >= 2 && p.signal.length > 30
  && p.candles.every(([o, h, l, c]) => h >= Math.max(o, c) && l <= Math.min(o, c))));
const pat = (id: string) => CANDLESTICK_PATTERNS.find((p) => p.id === id)!;
const last = (id: string) => { const p = pat(id); return p.candles[p.candles.length - 1]; };
check('A5 doji body ~zero, wicks both ways', (() => {
  const [o, h, l, c] = last('doji'); return Math.abs(c - o) <= 1 && h - c > 10 && o - l > 10;
})());
check('A6 hammer long lower wick, small top body', (() => {
  const [o, h, l, c] = last('hammer');
  return Math.min(o, c) - l > 2 * Math.abs(c - o) + 10 && h - Math.max(o, c) <= 3;
})());
check('A7 shooting star long upper wick at top of uptrend', (() => {
  const [o, h, l, c] = last('shooting-star');
  return h - Math.max(o, c) > 20 && Math.min(o, c) - l <= 4 && pat('shooting-star').candles[0][3] < o;
})());
check('A8 engulfing bodies truly engulf', (() => {
  const b = pat('bullish-engulfing').candles;
  const [ro, , , rc] = b[b.length - 2]; const [go, , , gc] = b[b.length - 1];
  const s = pat('bearish-engulfing').candles;
  const [go2, , , gc2] = s[s.length - 2]; const [ro2, , , rc2] = s[s.length - 1];
  return go <= rc && gc >= ro && ro2 >= gc2 && rc2 <= go2;
})());
check('A9 marubozu no wicks', (() => {
  const [o, h, l, c] = last('marubozu'); return h === c && l === o;
})());
check('A10 chart patterns: real paths + labels', CHART_PATTERNS.every((p) =>
  p.points.length >= 6 && p.labels.length >= 2 && p.signal.length > 30));
check('A11 head-and-shoulders head is the highest point', (() => {
  const p = CHART_PATTERNS.find((x) => x.id === 'head-and-shoulders')!;
  return Math.max(...p.points.map(([, y]) => y)) === 84 && p.neckline === 43;
})());
check('A12 indicators carry real series', INDICATOR_IMAGES.every((i) =>
  i.price.length >= 12 && i.labels.length >= 1 && i.signal.length > 30));
check('A13 RSI divergence: price HH while RSI LH', (() => {
  const img = INDICATOR_IMAGES.find((i) => i.id === 'rsi-divergence')!;
  const pricePeak2 = Math.max(...img.price.slice(6));
  const rsiPeak2 = Math.max(...img.panel!.values.slice(6));
  return pricePeak2 > Math.max(...img.price.slice(0, 6))
    && rsiPeak2 < Math.max(...img.panel!.values.slice(0, 6));
})());

console.log('B. Topic routing');
const ROUTES: [string, string][] = [
  ['candlestick types', 'candle-anatomy'], // family plan, slide 1
  ['the doji candle explained', 'doji'],
  ['inverted hammer vs hammer', 'inverted-hammer'],
  ['shooting star reversal', 'shooting-star'],
  ['bullish engulfing pattern', 'bullish-engulfing'],
  ['RSI divergence', 'rsi-divergence'],
  ['how RSI works', 'rsi'],
  ['head and shoulders pattern', 'head-and-shoulders'],
  ['fibonacci retracement levels', 'fibonacci'],
  ['MACD crossover', 'macd'],
  ['golden cross', 'moving-average-crossover'],
  ['bollinger band squeeze', 'bollinger-bands'],
  ['cup and handle breakout', 'cup-and-handle'],
  ['options payoff diagram', 'options-payoff'],
  ['leverage and liquidation', 'leverage-margin'],
];
for (const [topic, id] of ROUTES) {
  const got = topic === 'candlestick types'
    ? planSubjectImages(topic, 6)[0]?.id
    : detectSubjectImage(topic)?.id;
  check(`B "${topic}" → ${id}`, got === id, `got ${got}`);
}
check('B-section slide subtopic wins over topic', resolveSlideImage(
  'candlestick types', 'The hammer', 'Long lower wick at the bottom.', 4, 6)?.id === 'hammer');
check('B-unknown topic → null (honest diagram, no recycled chart)',
  detectSubjectImage('morning routine for founders') === null
  && planSubjectImages('morning routine for founders', 4).every((i) => i === null));

console.log('C. Family plan deals distinct pictures');
for (const topic of ['candlestick types', 'chart patterns', 'technical indicators']) {
  const plan = planSubjectImages(topic, 6).map((i) => i?.id);
  check(`C "${topic}" 6 slides all distinct real pictures`,
    plan.every(Boolean) && new Set(plan).size === 6, plan.join(','));
}
check('C candlestick plan is actual patterns in teaching order',
  planSubjectImages('candlestick types', 5).map((i) => i?.id).join(',')
  === 'candle-anatomy,doji,hammer,bullish-engulfing,shooting-star');

console.log('D. ensureSlideVisual attaches the picture');
check('D1 candlestick-types carousel: pattern per slide', (() => {
  const slides = Array.from({ length: 6 }, (_, i) =>
    ensureSlideVisual({ heading: `Slide ${i + 1}`, body: 'Learn the shape.' }, 'candlestick types', i, 6));
  const ids = slides.map((s) => s.visual.imageId);
  return ids.every(Boolean) && new Set(ids).size === 6
    && slides.every((s) => isValidSlideVisual(s.visual));
})());
check('D2 doji slide gets doji even if AI picked generic chart', (() => {
  const s = ensureSlideVisual({
    heading: 'The doji', body: 'Open equals close.',
    visual: { type: 'chart', heading: 'x', caption: 'y',
      items: [{ label: 'RESISTANCE', note: 'a' }, { label: 'SUPPORT', note: 'b' }] },
  }, 'candlestick types', 0, 6);
  return s.visual.imageId === 'doji';
})());
check('D3 valid AI library pick honored on unknown topic', (() => {
  const s = ensureSlideVisual({
    heading: 'Momentum check', body: 'Watch the gauge.',
    visual: { type: 'gauge', heading: 'x', caption: 'y', imageId: 'rsi',
      items: [{ label: 'Hot', note: 'a' }, { label: 'Cold', note: 'b' }] },
  }, 'momentum basics', 0, 4);
  return s.visual.imageId === 'rsi';
})());
check('D4 garbage imageId dropped, diagram kept', (() => {
  const s = ensureSlideVisual({
    heading: 'Morning routine', body: 'Plan the day in blocks.',
    visual: { type: 'timeline', heading: 'x', caption: 'y', imageId: 'sparkles',
      items: [{ label: 'Wake', note: 'a' }, { label: 'Work', note: 'b' }] },
  }, 'morning routine', 0, 4);
  return !s.visual.imageId && isValidSlideVisual(s.visual);
})());

console.log('E. Wiring pins');
const openai = readFileSync('server/openai.ts', 'utf8');
const exporter = readFileSync('client/src/components/content-studio/explainer-carousel.tsx', 'utf8');
const viewer = readFileSync('client/src/components/subject-image.tsx', 'utf8');
const lessonVisual = readFileSync('client/src/components/lesson-visual.tsx', 'utf8');
check('E1 prompt lists library ids + one pattern per slide',
  openai.includes('SUBJECT_IMAGE_IDS.join') && openai.includes('one DIFFERENT real pattern per slide'));
check('E2 generator passes slide total for the plan',
  openai.includes('ensureSlideVisual(s, topic, i, rawSlides.length)'));
check('E3 exporter draws subject image from same specs',
  exporter.includes('drawSubjectImage') && exporter.includes('subjectImageById(visual?.imageId)')
  && exporter.includes('ensureSlideVisual(s, title, i, slides.length)'));
check('E4 viewer renders subject image, wins over generic diagram',
  viewer.includes('SubjectImageDiagram') && lessonVisual.includes('if (visual.imageId)'));
check('E5 SW bumped to v358', readFileSync('client/public/sw.js', 'utf8').includes("vedd-v358"));

console.log('F. Ambassador sales script in G voice');
const { SALES_SCRIPT_SECTIONS, SALES_FEATURE_SECTIONS, salesScriptSection } =
  await import('../shared/ambassador-sales-script');
check('F1 8 steps + 8 features + full, full contains every section',
  SALES_SCRIPT_SECTIONS.length === 17
  && SALES_SCRIPT_SECTIONS[16].id === 'full'
  && SALES_SCRIPT_SECTIONS.slice(0, 16).every((s) => SALES_SCRIPT_SECTIONS[16].text.includes(s.title)));
check('F2 every section has real script text', SALES_SCRIPT_SECTIONS.every((s) => s.text.length > 400));
check('F3 unknown section rejected', salesScriptSection('nope') === null);
const salesPage = readFileSync('client/src/pages/ambassador-sales-script.tsx', 'utf8');
const routes = readFileSync('server/routes.ts', 'utf8');
const narration = readFileSync('server/services/devotional-narration.ts', 'utf8');
check('F4 Listen per section + full, recorded voice only',
  salesPage.includes('narration/full') && salesPage.includes('narration/${SALES_SCRIPT_SECTIONS[step].id}')
  && (salesPage.match(/requireRecordedVoice/g) ?? []).length >= 2
  && !salesPage.includes('speechSynthesis'));
check('F5 endpoint auth + canonical text + G voice cache',
  routes.includes('/api/ambassador/sales-script/narration/:section')
  && routes.includes('salesScriptSection') && routes.includes('ensureGVoiceNarration')
  && narration.includes('G_VOICE_ID') && narration.includes('elevenlabs/eleven-turbo-v2.5'));

console.log('G. Feature Finder sections');
check('G1 all 8 VEDD features present', SALES_FEATURE_SECTIONS.map((f) => f.id).join(',') ===
  'feature-engines,feature-brain,feature-chart-ai,feature-academy,feature-vault,feature-trader-feed,feature-ambassador,feature-strategy-builder');
check('G2 every feature: discovery/pain/proof/ladder/close/objection',
  SALES_FEATURE_SECTIONS.every((f) => [f.discovery, f.pain, f.proof, f.ladder, f.close, f.objection]
    .every((t) => t.length > 60)));
check('G3 every ladder scales Free to Premium/ambassador',
  SALES_FEATURE_SECTIONS.every((f) => /free/i.test(f.ladder) && /premium/i.test(f.ladder)));
check('G4 no profit promises anywhere in feature script', (() => {
  const all = SALES_FEATURE_SECTIONS.map((f) =>
    [f.discovery, f.pain, f.proof, f.ladder, f.close, f.objection].join(' ')).join(' ');
  return !/guarantee(d|s)? (profit|return|income|money)|risk[- ]free profit|will make you \$|double your money/i.test(all)
    && /no profit promises|proof first|paper/i.test(all);
})());
check('G5 feature Listen per section in page', salesPage.includes('SALES_FEATURE_SECTIONS.map')
  && salesPage.includes('narration/${f.id}') && salesPage.includes('Feature Finder'));

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
