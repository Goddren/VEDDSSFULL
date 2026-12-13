/**
 * check-make-carousel-visuals.ts — Make-a-carousel subject images
 * (Dec 13, 2026; Chris: "images of the subject to not just the words
 * explaining the subject chosen for that section").
 *
 * A. No text-only slide: ensureSlideVisual backfills every slide.
 * B. Keyword mapping picks the subject's diagram type.
 * C. AI visuals validated; garbage falls back, never ships broken.
 * D. Wiring pins: generation prompt requires visual, endpoint passes
 *    it through, exporter renders locked style + diagram per slide.
 *
 * Run: npx tsx scripts/check-make-carousel-visuals.ts
 */
import { readFileSync } from 'fs';
import {
  ensureSlideVisual, fallbackSlideVisual, isValidSlideVisual, normalizeSlideVisual,
} from '../shared/carousel-slide-visual';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${detail}`); }
}

const TOPICS: [string, string, string][] = [
  ['Support and resistance', 'The floor and the ceiling', 'Price bounces off support and stalls at resistance.'],
  ['Risk management', 'No line, no trade', 'Set your stop loss before entry and honor it when scared.'],
  ['Position sizing', 'Size is math', 'Account, stop distance and risk percent set the size.'],
  ['Trade journal', 'Receipts beat feelings', 'Write the plan, grade the trade, see your pattern repeat.'],
  ['How to connect MT5', 'Step 1: connect your broker', 'Open settings, paste the server, then test the feed.'],
  ['Budget basics', 'The 50/30/20 split', 'Needs, wants and future you each get a slice.'],
  ['Wallet security', 'Layers keep you safe', 'Seed phrase offline, hardware for savings, hot wallet for spending.'],
  ['Something entirely new', 'A brand new idea', 'It works in pieces that build on each other over time.'],
];

console.log('A. No text-only slide');
for (const [i, [topic, heading, body]] of TOPICS.entries()) {
  const s = ensureSlideVisual({ heading, body }, topic, i);
  check(`A${i + 1} ${topic} gets a valid visual`, isValidSlideVisual(s.visual),
    JSON.stringify(s.visual));
  check(`A${i + 1}b labels come from the subject`, s.visual.items.every((it) => it.label.length > 0 && it.note.length > 0));
}

console.log('B. Keyword mapping');
check('B1 support/resistance → chart', fallbackSlideVisual(...TOPICS[0]).type === 'chart');
check('B2 risk/stop → guardrail', fallbackSlideVisual(...TOPICS[1]).type === 'guardrail');
check('B3 position sizing → dials', fallbackSlideVisual(...TOPICS[2]).type === 'dials');
check('B4 journal → cycle', fallbackSlideVisual(...TOPICS[3]).type === 'cycle');
check('B5 how-to steps → flow', fallbackSlideVisual(...TOPICS[4]).type === 'flow');
check('B6 budget → split with values summing ~100', (() => {
  const v = fallbackSlideVisual(...TOPICS[5]);
  const sum = v.items.reduce((a, it) => a + Number(it.value ?? 0), 0);
  return v.type === 'split' && sum >= 98 && sum <= 102;
})());
check('B7 wallet security → layers', fallbackSlideVisual(...TOPICS[6]).type === 'layers');
check('B8 chart items are the four levels', (() => {
  const v = fallbackSlideVisual(...TOPICS[0]);
  return v.items.map((it) => it.label).join(',') === 'RESISTANCE,PRICE,SUPPORT,RISK LINE';
})());

console.log('C. AI visual validation');
check('C1 valid AI visual kept', (() => {
  const v = normalizeSlideVisual({
    type: 'anatomy', heading: 'Anatomy of a candle', caption: 'See the fight.',
    items: [{ label: 'High', note: 'Buyers best push' }, { label: 'Low', note: 'Sellers best drag' }],
  }, 'Candlesticks', 'One candle, whole fight', 'Open high low close.');
  return v.type === 'anatomy' && v.imageId === 'candle-anatomy'; // real candle picture attached
})());
check('C2 garbage type falls back', isValidSlideVisual(normalizeSlideVisual(
  { type: 'sparkles', items: [{ label: 'x', note: 'y' }] }, 'Risk', 'No line', 'Stop loss first.')));
check('C3 missing visual falls back', isValidSlideVisual(normalizeSlideVisual(
  undefined, 'Risk', 'No line', 'Stop loss first.')));
check('C4 one-item visual falls back', isValidSlideVisual(normalizeSlideVisual(
  { type: 'flow', items: [{ label: 'Only', note: 'One' }] }, 'Steps', 'How to start', 'First this, then that.')));

console.log('D. Wiring pins');
const openai = readFileSync('server/openai.ts', 'utf8');
const routes = readFileSync('server/routes.ts', 'utf8');
const exporter = readFileSync('client/src/components/content-studio/explainer-carousel.tsx', 'utf8');
const core = readFileSync('server/services/daily-carousel-core.ts', 'utf8');
check('D1 prompt requires visual per slide', openai.includes('VISUAL RULE (locked)') && openai.includes('No slide ships text-only'));
check('D2 prompt lists diagram types', openai.includes('CAROUSEL_VISUAL_TYPES.join'));
check('D3 generator ensures visual', openai.includes('ensureSlideVisual(s, topic, i, rawSlides.length)'));
check('D4 endpoint passes visual through', routes.includes('visual: x.visual') && routes.includes('visual: slide.visual'));
check('D5 exporter backfills + locked concept slide', exporter.includes('ensureSlideVisual(s, title, i, slides.length)')
  && exporter.includes("variant: 'lesson-visual'"));
check('D6 exporter draws guardrail/dials/gauge visuals', exporter.includes("type === 'guardrail'")
  && exporter.includes("type === 'dials'") && exporter.includes("type === 'gauge'"));
check('D7 rules prompt carries visual rule', core.includes('image OF the exact subject') && core.includes('No text-only slides'));

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
