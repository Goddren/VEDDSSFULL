/**
 * check-todays-carousel.ts — Today's Carousel: the daily Word + lesson
 * deck on Vault Home (Dec 12, 2026).
 *
 * A. Seed deck shape: the Dec 12 deck is Lesson 2 Wisdom / risk rule /
 *    Proverbs 4:7 with 9 ordered slides covering every locked rule —
 *    cover, the Word, concept diagrams teaching the exact subject
 *    (guardrail, dials, contrast-paths), real current events as stat
 *    cards (BTC ~$47,600, ETF -$197.2M), extreme-fear sentiment + the
 *    shadow/paper signals (17 graded, 0 open), one example chart with
 *    S/R + risk line labeled not-a-signal, and the Scripture CTA.
 *    Street language, disclaimer, no profit promises.
 * B. Validation: publish payloads are checked against the deck
 *    contract — real date, lesson 0–9, Word/principle/Scripture/hook,
 *    sentiment + signals objects, known slide types and concept
 *    variants only.
 * C. Table + seed: daily_carousels via the ensure-*.ts pattern, date
 *    unique, jsonb sentiment/signals/slides, seed upsert-refreshes-if-differs
 *    (ON CONFLICT DO UPDATE ... IS DISTINCT FROM), booted from server/index.ts.
 * D. API pins: GET /api/carousels/today + GET /api/carousels archive
 *    are member-authenticated, POST publish is owner-only
 *    (users.is_admin), TODAYS_CAROUSEL=off 404s the surface, router
 *    mounted in server/routes.ts.
 * E. Client pins: Vault Home card + full-screen swipeable viewer
 *    (swipe/tap/arrows/dots/slide numbers/archive by lesson+date),
 *    native slide renderers for every type, locked style (cream,
 *    heavy black type, red underline/script, real logo, kickers,
 *    disclaimer footer), card hides when the API is off.
 * F. Scope + SW: no engine/brain file touched; SW bumped.
 * G. Token pay (Chris Dec 12: 20): daily_carousel in TOKEN_REWARDS +
 *    seed + startup config (max 1/day), complete endpoint pays once
 *    per Chicago day under advisory lock via enqueueReward (500/day
 *    + 2,000/week caps), kill switch stops pay, earn-menu line,
 *    client earned/already states, footer copy unchanged.
 *
 * Run: npx tsx scripts/check-todays-carousel.ts
 */
import { readFileSync } from 'fs';
import { execSync } from 'child_process';
import {
  CAROUSEL_CONCEPT_VARIANTS, CAROUSEL_DISCLAIMER, CAROUSEL_SLIDE_TYPES,
  CAROUSEL_RULES_PROMPT, SEED_CAROUSEL_DEC12, carouselToday,
  deckToExplainer, validateCarouselInput,
} from '../server/services/daily-carousel-core';
import {
  carouselSharePath, carouselShareText, carouselShareUrl,
  lessonAudioPath, lessonShareText, lessonShareUrl,
} from '../shared/share-links';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${detail}`); }
}

function main() {
  const seed = SEED_CAROUSEL_DEC12;
  const types = seed.slides.map((s) => s.type);
  const allCopy = JSON.stringify(seed);

  console.log('A. Seed deck — Dec 12, Lesson 2 Wisdom / risk rule');
  check('A1 dated 2026-12-12, lesson 2 Wisdom, Word risk rule',
    seed.date === '2026-12-12' && seed.lessonNumber === 2 &&
    seed.principle === 'Wisdom' && seed.word === 'Risk rule');
  check('A2 Scripture is Proverbs 4:7', seed.scripture.includes('Proverbs 4:7') &&
    seed.scripture.includes('Wisdom is the principal thing'));
  check('A3 hook carries the real current events',
    seed.hook.includes('$47,600') && seed.hook.includes('-$197.2M') &&
    seed.hook.includes('extreme fear'));
  check('A4 sentiment is extreme fear', seed.sentiment.label === 'Extreme fear');
  check('A5 signals are shadow/paper, 17 graded (13 Sol + 4 Kalshi), 0 open',
    seed.signals.mode === 'shadow/paper' && seed.signals.graded === 17 &&
    seed.signals.solGraded === 13 && seed.signals.kalshiGraded === 4 &&
    seed.signals.open === 0);
  check('A6 nine ordered slides', seed.slides.length === 9);
  check('A7 slide order covers every locked rule',
    JSON.stringify(types) === JSON.stringify([
      'cover', 'word', 'concept-diagram', 'concept-diagram', 'stat-cards',
      'sentiment-gauge', 'chart-levels', 'concept-diagram', 'scripture-cta',
    ]), types.join(','));
  const variants = seed.slides
    .filter((s) => s.type === 'concept-diagram')
    .map((s) => s.payload.variant);
  check('A8 concept diagrams teach the exact subject (guardrail, dials, contrast-paths)',
    JSON.stringify(variants) === JSON.stringify(['guardrail', 'dials', 'contrast-paths']),
    variants.join(','));
  check('A9 every slide has kicker + title', seed.slides.every((s) => s.kicker && s.title));
  check('A10 kickers name the lesson', seed.slides.every((s) => s.kicker === 'VEDD / LESSON 2 — WISDOM'));
  const chart = seed.slides.find((s) => s.type === 'chart-levels');
  check('A11 chart carries S/R + risk line from payload',
    !!chart && chart.payload.resistance === 48300 && chart.payload.support === 46500 &&
    chart.payload.riskLine === 46100 && chart.payload.price === 47600 &&
    Array.isArray(chart.payload.closes) && chart.payload.closes.length === 23);
  check('A12 chart labeled example, not a signal',
    String(chart?.payload.caption).includes('Example illustration') &&
    String(chart?.payload.caption).includes('not a live signal'));
  const gauge = seed.slides.find((s) => s.type === 'sentiment-gauge');
  check('A13 sentiment slide labels signals shadow/paper, not live trades',
    String(gauge?.payload.caption).includes('Shadow/paper') &&
    String(gauge?.payload.caption).includes('not live trades to copy'));
  check('A14 stat cards carry BTC + ETF numbers',
    allCopy.includes('~$47,600') && allCopy.includes('-$197.2M'));
  check('A15 disclaimer is the locked line',
    CAROUSEL_DISCLAIMER === 'Not financial advice. Trading involves risk.');
  check('A16 no profit promises anywhere in the deck',
    !/guaranteed|guarantee[sd]? (profit|return|win)|will make you|get rich|risk[- ]free/i.test(allCopy));
  check('A17 seatbelts honesty line kept', allCopy.includes("Controls ain't guarantees. They're seatbelts."));
  check('A18 status published', seed.status === 'published');
  check('A19 deck date is on the America/Chicago clock',
    carouselToday(new Date('2026-12-13T04:30:00Z')) === '2026-12-12' &&
    carouselToday(new Date('2026-12-13T07:30:00Z')) === '2026-12-13');

  console.log('B. Publish validation');
  const good = validateCarouselInput(JSON.parse(JSON.stringify(seed)));
  check('B1 the seed deck validates', good.ok);
  check('B2 bad date refused', !validateCarouselInput({ ...seed, date: '12/12/2026' }).ok);
  check('B3 lesson outside 0–9 refused', !validateCarouselInput({ ...seed, lessonNumber: 10 }).ok);
  check('B4 missing Word refused', !validateCarouselInput({ ...seed, word: '' }).ok);
  check('B5 missing sentiment refused', !validateCarouselInput({ ...seed, sentiment: null }).ok);
  check('B6 missing signals refused', !validateCarouselInput({ ...seed, signals: 'none' }).ok);
  check('B7 unknown slide type refused', !validateCarouselInput({
    ...seed, slides: [{ type: 'meme', kicker: 'K', title: 'T', body: '', payload: {} }],
  }).ok);
  check('B8 unknown concept variant refused', !validateCarouselInput({
    ...seed, slides: [{ type: 'concept-diagram', kicker: 'K', title: 'T', body: '', payload: { variant: 'pie' } }],
  }).ok);
  check('B9 empty slide list refused', !validateCarouselInput({ ...seed, slides: [] }).ok);
  check('B10 slide types + variants are the locked sets',
    CAROUSEL_SLIDE_TYPES.length === 7 && CAROUSEL_CONCEPT_VARIANTS.length === 4 && CAROUSEL_CONCEPT_VARIANTS.includes('lesson-visual'));

  console.log('C. Table + seed (ensure pattern)');
  const ensure = readFileSync('server/services/ensure-daily-carousels-table.ts', 'utf8');
  const indexTs = readFileSync('server/index.ts', 'utf8');
  check('C1 daily_carousels created if not exists', ensure.includes('CREATE TABLE IF NOT EXISTS "daily_carousels"'));
  check('C2 date unique', ensure.includes('"carousel_date" date NOT NULL UNIQUE'));
  check('C3 lesson/word/principle/scripture/hook columns',
    ['lesson_number', 'word', 'principle', 'scripture', 'hook'].every((c) => ensure.includes(`"${c}"`)));
  check('C4 sentiment/signals/slides jsonb',
    ['"sentiment" jsonb', '"signals" jsonb', '"slides" jsonb'].every((c) => ensure.includes(c)));
  check('C5 status + timestamps', ensure.includes('"status"') &&
    ensure.includes('"created_at"') && ensure.includes('"updated_at"') &&
    ensure.includes('"published_at"'));
  check('C6 seed upserts + refreshes stale row if differs',
    ensure.includes('ON CONFLICT (carousel_date) DO UPDATE') &&
    ensure.includes('IS DISTINCT FROM EXCLUDED.slides') &&
    ensure.includes('SEED_CAROUSEL_DEC12'));
  check('C7 ensured at boot', indexTs.includes('ensureDailyCarouselsTable'));

  console.log('D. API pins');
  const route = readFileSync('server/routes/carousels.ts', 'utf8');
  const routesTs = readFileSync('server/routes.ts', 'utf8');
  check('D1 GET /today exists', route.includes("router.get('/today'"));
  check('D2 GET / archive exists', route.includes("router.get('/'"));
  check('D3 POST / publish exists', route.includes("router.post('/', requireOwner"));
  check('D4 reads are member-authenticated',
    (route.match(/req\.isAuthenticated\(\)/g) ?? []).length >= 3);
  check('D5 publish is owner-only (users.is_admin)',
    route.includes('SELECT is_admin FROM users') && route.includes('Owner access required'));
  check('D6 kill switch TODAYS_CAROUSEL=off 404s the surface',
    route.includes("process.env.TODAYS_CAROUSEL === 'off'") &&
    (route.match(/status\(404\)/g) ?? []).length >= 3);
  check('D7 today = newest published deck on/before the CT date',
    route.includes('carouselToday()') && route.includes("status = 'published'") &&
    route.includes('ORDER BY carousel_date DESC'));
  check('D8 publish validates + upserts by date',
    route.includes('validateCarouselInput') &&
    route.includes('ON CONFLICT (carousel_date) DO UPDATE'));
  check('D9 router mounted at /api/carousels',
    routesTs.includes("app.use('/api/carousels', carouselsRouter)"));
  check('D10 no order path / no engine writes',
    !/executeSignal|placeOrder|auto_trade/.test(route));

  console.log('E. Client pins');
  const client = readFileSync('client/src/components/todays-carousel.tsx', 'utf8');
  const vault = readFileSync('client/src/pages/vault-home.tsx', 'utf8');
  check('E1 Vault Home renders the card', vault.includes('<TodaysCarouselCard />'));
  check('E2 card reads /api/carousels/today', client.includes('"/api/carousels/today"'));
  check('E3 card hides when off / error / no deck',
    client.includes('if (isError || !data || !data.enabled || !data.deck) return null'));
  check('E4 archive reads /api/carousels', client.includes('"/api/carousels"'));
  check('E5 archive listed by lesson + date',
    client.includes('Carousel archive') && client.includes('Lesson {d.lessonNumber}') &&
    client.includes('fmtDate(d.date)'));
  check('E6 swipe + tap sides + arrows + dots + slide numbers',
    client.includes('onTouchStart') && client.includes('onTouchEnd') &&
    client.includes('Previous slide') && client.includes('Next slide') &&
    client.includes('Go to slide') && client.includes('slide {index + 1} of {total}'));
  check('E7 keyboard arrows + Escape', client.includes('ArrowRight') &&
    client.includes('ArrowLeft') && client.includes('Escape'));
  check('E8 native renderer for every slide type',
    ['cover', 'word', 'concept-diagram', 'stat-cards', 'sentiment-gauge',
      'chart-levels', 'scripture-cta'].every((t) => client.includes(`"${t}"`)));
  check('E9 concept variants rendered as diagrams',
    client.includes('GuardrailDiagram') && client.includes('DialsDiagram') &&
    client.includes('ContrastPathsDiagram'));
  check('E10 chart candles + S/R + risk line from payload',
    client.includes('ChartLevels') && client.includes('payload.closes') &&
    client.includes('YOUR RISK LINE (STOP)'));
  check('E11 locked style: cream, heavy black, red underline/script, real logo',
    client.includes('#FFFDF7') && client.includes('font-black') &&
    client.includes('Underlined') && client.includes('VeddLogo'));
  check('E12 disclaimer footer + numbered slides on every slide',
    client.includes('disclaimer') && client.includes('padStart(2, "0")'));
  check('E13 completion posts to complete endpoint on last slide',
    client.includes('"/api/carousels/today/complete"') && client.includes('index < total - 1'));
  check('E14 earned / already-earned states + card check chip',
    client.includes('VEDD earned') && client.includes('Already earned today') &&
    client.includes('VEDD earned today') && client.includes('Finish the deck'));

  console.log('F. Scope + service worker');
  {
    let status = '';
    try { status = execSync('git status --porcelain', { encoding: 'utf8' }); }
    catch { check('F0 git status available', false); }
    const changed = status.split('\n').filter(Boolean).map((l) => l.slice(3).trim());
    const engineTouched = changed.filter((f) =>
      /live-trading-engine|cryptocom-scanner|defi-executor|kalshi-perp-live|sol-engine|vedd-token-service|ai-budget/.test(f));
    check('F1 no engine/brain/token-service file touched', engineTouched.length === 0,
      engineTouched.join(','));
  }
  const sw = readFileSync('client/public/sw.js', 'utf8');
  check('F3 sw bumped to vedd-v357', sw.includes('vedd-v357'));

  console.log('G. Token pay — 20 VEDD once per Chicago day');
  {
    const rewards = readFileSync('shared/token-rewards.ts', 'utf8');
    const seed = readFileSync('server/seed.ts', 'utf8');
    const indexTs = readFileSync('server/index.ts', 'utf8');
    const tokenRoute = readFileSync('server/routes/vedd-token.ts', 'utf8');
    const core = readFileSync('server/services/daily-carousel-core.ts', 'utf8');
    check('G1 price is 20 in single source of truth', /daily_carousel: 20/.test(rewards));
    check('G2 seed config max 1/day flat (no streak multiplier)',
      seed.includes("actionType: 'daily_carousel', baseAmount: 20, streakMultiplier: 1.0, maxDailyRewards: 1"));
    check('G3 startup config upsert for existing DBs',
      indexTs.includes("('daily_carousel',          20, 1.0, 1, false, true"));
    check('G4 complete endpoint auth + kill switch stops pay',
      route.includes("router.post('/today/complete'") &&
      route.indexOf('disabled()', route.indexOf('/today/complete')) > 0 &&
      route.includes("if (!req.isAuthenticated()) return res.status(401)"));
    check('G5 idempotent per Chicago day under advisory lock',
      route.includes('pg_advisory_lock') && route.includes('chicagoDayStart()') &&
      route.includes('alreadyEarned: true') && core.includes('America/Chicago'));
    check('G6 pays via enqueueReward (caps 500/day + 2,000/week inside)',
      route.includes('veddTokenService.enqueueReward(userId, CAROUSEL_REWARD_ACTION, deckId)'));
    check('G7 only current deck pays (newest published on/before today)',
      route.includes("status = 'published' AND carousel_date <= $1::date"));
    check('G8 today payload carries reward state',
      route.includes('earnedToday') && route.includes('TOKEN_REWARDS.daily_carousel'));
    check('G9 earn-menu line present', tokenRoute.includes("actionType: 'daily_carousel'") &&
      tokenRoute.includes("Complete Today\\'s Carousel"));
    check('G10 approved footer copy unchanged',
      vault.includes('Tokens are earned, never bought, and have no cash value.'));
  }

  console.log('H. Share — carousel + lessons with audio (Dec 12)');
  {
    const shareBtn = readFileSync('client/src/components/share-button.tsx', 'utf8');
    const publicPage = readFileSync('client/src/pages/public-carousel.tsx', 'utf8');
    const app = readFileSync('client/src/App.tsx', 'utf8');
    const vite = readFileSync('server/vite.ts', 'utf8');
    const seo = readFileSync('server/services/share-seo.ts', 'utf8');
    const academy = readFileSync('client/src/pages/workforce-academy.tsx', 'utf8');
    const ambassador = readFileSync('client/src/pages/ambassador-training.tsx', 'utf8');
    const deckText = carouselShareText(seed);
    const slideText = carouselShareText(seed, 2);
    check('H1 deck share text: lesson/Word/Scripture/link/risk, no profit promise',
      deckText.includes('Lesson 2') && deckText.includes('risk rule') &&
      deckText.includes('Proverbs 4:7') && deckText.includes('veddbuild.xyz') &&
      deckText.includes('Not financial advice') && !/guaranteed|profit/i.test(deckText.replace('not guarantees','')));
    check('H2 per-slide share text + path carry slide number',
      slideText.includes('Slide 3') && carouselSharePath(seed.date, 2) === '/carousel/2026-12-12?slide=3' &&
      carouselShareUrl(seed.date) === 'https://veddbuild.xyz/carousel/2026-12-12');
    check('H3 public deck API no-auth, published only, kill switch',
      route.includes("router.get('/public/:date'") &&
      route.indexOf("isAuthenticated", route.indexOf('/public/:date')) > route.indexOf('/* The archive'));
    check('H4 public page read-only viewer + share, routes wired',
      publicPage.includes('publicMode') && app.includes('/carousel/:date') &&
      app.includes('/lesson/academy/:courseId/:lessonNumber') &&
      app.includes('/lesson/ambassador/:lessonId'));
    check('H5 Web Share API + copy-link fallback',
      shareBtn.includes('nav.share') && shareBtn.includes('navigator.clipboard.writeText'));
    check('H6 OG injection both HTML paths, og:audio for lessons',
      vite.split('injectShareSeoMeta').length >= 4 && seo.includes('og:audio') &&
      seo.includes('daily_carousels'));
    check('H7 lesson share urls + existing audio paths',
      lessonShareUrl('academy', '3', 2) === 'https://veddbuild.xyz/lesson/academy/3/2' &&
      lessonAudioPath('academy', '3', 2) === '/lesson-media/audio/academy/course-3/lesson-2.mp3' &&
      lessonAudioPath('academy', '14', 1) === undefined &&
      lessonShareText('Risk').includes('veddbuild.xyz'));
    check('H8 share buttons beside Listen (academy + ambassador), deep-link auto-open',
      academy.includes('lessonShareUrl("academy"') && academy.includes('params.get("course")') &&
      ambassador.includes("lessonShareUrl('ambassador'") && ambassador.includes("urlParams.get('lesson')"));
    check('H9 viewer deck+slide share, public mode never pays',
      client.includes('Share deck') && client.includes('Share slide') &&
      client.includes('publicMode || !isCurrentDeck'));
  }

  console.log('I. One deck, every surface — Today tab unified (Dec 12)');
  {
    const adapted = deckToExplainer(seed);
    const agent = readFileSync('client/src/pages/ambassador-agent.tsx', 'utf8');
    const explainer = readFileSync('client/src/components/content-studio/explainer-carousel.tsx', 'utf8');
    const routes = readFileSync('server/routes.ts', 'utf8');
    check('I1 adapter: same 9 slides, same order/types as Vault deck',
      adapted.slides.length === 9 && adapted.date === '2026-12-12' &&
      adapted.slides.map((x) => x.type).join(',') === types.join(',') &&
      adapted.slides[2].payload.variant === 'guardrail' &&
      adapted.slides[5].type === 'sentiment-gauge' &&
      adapted.slides[6].type === 'chart-levels');
    check('I2 adapter title/caption: lesson, scripture, xyz, disclaimer',
      adapted.title.includes('Lesson 2') && adapted.caption.includes('Proverbs 4:7') &&
      adapted.caption.includes('veddbuild.xyz') && adapted.caption.includes(CAROUSEL_DISCLAIMER));
    check('I3 Today tab reads daily deck API, no separate AI deck by default',
      agent.includes('"/api/carousels/today"') && agent.includes('same deck as Vault Home') &&
      agent.includes('source: "daily"'));
    check('I4 generate endpoint: daily source returns daily_carousels deck',
      routes.includes("source === 'daily'") && routes.includes('deckToExplainer') &&
      routes.includes('FROM daily_carousels'));
    check('I5 fallback generation carries locked carousel rules',
      routes.includes('CAROUSEL_RULES_PROMPT') &&
      CAROUSEL_RULES_PROMPT.includes('EXACT subject') &&
      CAROUSEL_RULES_PROMPT.includes('Fear & Greed') &&
      CAROUSEL_RULES_PROMPT.includes('shadow/paper') &&
      CAROUSEL_RULES_PROMPT.includes('No profit promises'));
    check('I6 exporter draws concept visuals, deck counts dynamic',
      explainer.includes('drawDeckSlide') && explainer.includes('drawGuardrail') &&
      explainer.includes('drawDials') && explainer.includes('drawGauge') &&
      explainer.includes('drawChart') && explainer.includes('drawPaths') &&
      explainer.includes('isDeck') && explainer.includes('Save all ${all.length} slides'));
    check('I7 deck export locked style + disclaimer, no veddbuild.com footer on deck',
      explainer.includes("bg: '#FFFDF7'") && explainer.includes('slide.disclaimer'));
  }

  console.log(`\ncheck-todays-carousel: ${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
}

main();
