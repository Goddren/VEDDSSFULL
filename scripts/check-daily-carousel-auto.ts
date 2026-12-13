/**
 * check-daily-carousel-auto.ts — in-app daily carousel auto-generation
 * (Dec 13, 2026; Chris: "full updated in the app not a scheduled task").
 *
 * A. Rotation: 1→2→…→9→0→1, unknown/missing starts at Lesson 1.
 * B. All 10 lesson templates build a valid 9-slide deck (locked order,
 *    concept diagrams, scripture CTA) passing validateCarouselInput.
 * C. Live data lands honestly: real numbers in hook/stats/signals;
 *    feeds down → "feed down" copy, never invented numbers.
 * D. Service pins: boot + hourly in vedd-web, advisory lock,
 *    ON CONFLICT DO NOTHING (idempotent, owner publish never
 *    overwritten), kill switch DAILY_CAROUSEL_AUTO=off.
 *
 * Run: npx tsx scripts/check-daily-carousel-auto.ts
 */
import { readFileSync } from 'fs';
import { validateCarouselInput } from '../server/services/daily-carousel-core';
import {
  CAROUSEL_LESSONS, CAROUSEL_ROTATION, buildAutoDeck, nextCarouselLesson,
  type CarouselLiveData,
} from '../server/services/daily-carousel-auto-core';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${detail}`); }
}

const LIVE: CarouselLiveData = {
  fearGreed: { value: 7, label: 'Extreme fear' },
  tape: { BTC: 48000, ETH: 1470, SOL: 57.6 },
  headlineMood: 'bearish',
  highImpactEvents: ['USD CPI'],
  crashFlag: false,
  gradesToday: { total: 112, kalshi: 102, sol: 10, fx: 0, crypto: 0 },
  openCounts: { kalshiShadow: 0, cryptoPaper: 4, fxPaper: 0 },
  gatheredAt: '2026-12-13T15:00:00.000Z',
};
const DOWN: CarouselLiveData = {
  fearGreed: null, tape: { BTC: null, ETH: null, SOL: null },
  headlineMood: null, highImpactEvents: null, crashFlag: false,
  gradesToday: null, openCounts: null, gatheredAt: '2026-12-13T15:00:00.000Z',
};

function main() {
  console.log('A. Rotation');
  check('A1 rotation is 1..9,0', JSON.stringify(CAROUSEL_ROTATION) === '[1,2,3,4,5,6,7,8,9,0]');
  check('A2 after 2 comes 3 Understanding', nextCarouselLesson(2).lessonNumber === 3);
  check('A3 after 9 comes 0 Cipher', nextCarouselLesson(9).lessonNumber === 0);
  check('A4 after 0 wraps to 1 Knowledge', nextCarouselLesson(0).lessonNumber === 1);
  check('A5 missing yesterday starts at 1', nextCarouselLesson(null).lessonNumber === 1);
  check('A6 garbage yesterday starts at 1', nextCarouselLesson(42).lessonNumber === 1);

  console.log('B. All 10 lessons build valid decks');
  check('B0 ten templates, one per number',
    CAROUSEL_LESSONS.length === 10 &&
    new Set(CAROUSEL_LESSONS.map((l) => l.lessonNumber)).size === 10);
  const order = ['cover', 'word', 'concept-diagram', 'concept-diagram', 'stat-cards',
    'sentiment-gauge', 'chart-levels', 'concept-diagram', 'scripture-cta'];
  for (const lesson of CAROUSEL_LESSONS) {
    const deck = buildAutoDeck('2026-12-14', lesson, LIVE);
    const valid = validateCarouselInput(deck);
    check(`B${lesson.lessonNumber} Lesson ${lesson.lessonNumber} ${lesson.principle}/${lesson.word} valid 9-slide deck`,
      valid.ok && deck.slides.length === 9 &&
      JSON.stringify(deck.slides.map((s) => s.type)) === JSON.stringify(order) &&
      deck.scripture.length > 10 && deck.status === 'published',
      valid.ok ? '' : valid.error);
    const copy = JSON.stringify(deck).toLowerCase();
    check(`B${lesson.lessonNumber}b no profit promises`,
      !/guaranteed|will profit|easy money|get rich/.test(copy));
  }

  console.log('C. Live data honesty');
  const deck = buildAutoDeck('2026-12-13', nextCarouselLesson(2), LIVE);
  check('C1 hook carries live BTC + Fear & Greed', deck.hook.includes('$48,000') && deck.hook.includes('7'));
  check('C2 signals carry real grades/open', deck.signals.graded === 112 && deck.signals.open === 4);
  check('C3 sentiment labeled extreme fear', deck.sentiment.label === 'Extreme fear');
  const down = buildAutoDeck('2026-12-13', nextCarouselLesson(2), DOWN);
  const downCopy = JSON.stringify(down);
  check('C4 feeds down says so, invents nothing',
    downCopy.includes('feed is down') && down.signals.graded === null && down.signals.open === null &&
    !down.hook.includes('$48,000'));
  check('C5 down deck still valid', validateCarouselInput(down).ok);
  check('C6 chart labeled example not-a-signal',
    String((deck.slides[6].payload as any).caption).includes('not a live signal'));

  console.log('D. Service pins');
  const svc = readFileSync('server/services/daily-carousel-auto.ts', 'utf8');
  const idx = readFileSync('server/index.ts', 'utf8');
  check('D1 boot + hourly timer', svc.includes('setInterval(run, 60 * 60 * 1000)') && svc.includes('startDailyCarouselAuto'));
  check('D2 wired at boot in vedd-web', idx.includes('startDailyCarouselAuto()'));
  check('D3 advisory lock serializes', svc.includes('pg_advisory_lock') && svc.includes('daily-carousel-auto'));
  check('D4 idempotent insert, never overwrites', svc.includes('ON CONFLICT (carousel_date) DO NOTHING'));
  check('D5 existing deck short-circuits', svc.includes("action: 'exists'"));
  check('D6 kill switch', svc.includes("DAILY_CAROUSEL_AUTO !== 'off'"));
  check('D7 live sources: sentiment brief + grades + open counts',
    svc.includes('getSentimentBrief') && svc.includes('win_mind_grades') &&
    svc.includes('kalshi_perp_shadow_trades') && svc.includes('crypto_paper_trades') &&
    svc.includes('fx_paper_trades'));
  check('D8 Chicago deck date', svc.includes('carouselToday') && svc.includes('chicagoDayStart'));

  console.log(`\n${pass}/${pass + fail} checks passed`);
  if (fail) process.exit(1);
}
main();
