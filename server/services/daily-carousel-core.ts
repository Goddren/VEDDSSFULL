// ── Today's Carousel — core types, seed deck, validation (Dec 12, 2026) ──
// Chris's locked daily-carousel rules: every deck carries (1) the Word +
// Supreme Mathematics lesson + Scripture, (2) concept diagrams teaching
// the EXACT subject, (3) real current events, (4) the daily sentiment
// (Fear & Greed) + the signals being traded (shadow/paper, labeled),
// (5) one chart with support/resistance + a risk line, labeled an
// example, not a signal, and (6) the locked style — white/cream, heavy
// black type, red underline/script, the real logo, numbered slides,
// kickers, a disclaimer footer on every slide, street language, and no
// profit promises anywhere.
//
// Pure and dependency-free so scripts/check-todays-carousel.ts can
// exercise the real seed + validation without a database. The table
// lives in ensure-daily-carousels-table.ts; the API in
// server/routes/carousels.ts; the deck renders natively in
// client/src/components/todays-carousel.tsx from these slide objects.

export const CAROUSEL_SLIDE_TYPES = [
  'cover',
  'word',
  'concept-diagram',
  'stat-cards',
  'sentiment-gauge',
  'chart-levels',
  'scripture-cta',
] as const;
export type CarouselSlideType = (typeof CAROUSEL_SLIDE_TYPES)[number];

/** The concept-diagram variants: each one teaches the day's exact
 *  subject as a drawn mechanism, never decoration. */
export const CAROUSEL_CONCEPT_VARIANTS = ['guardrail', 'dials', 'contrast-paths', 'lesson-visual'] as const;
export type CarouselConceptVariant = (typeof CAROUSEL_CONCEPT_VARIANTS)[number];

export interface CarouselSlide {
  type: CarouselSlideType;
  kicker: string;
  title: string;
  body: string;
  payload: Record<string, unknown>;
}

export interface DailyCarousel {
  date: string; // YYYY-MM-DD (America/Chicago deck date)
  lessonNumber: number; // Supreme Mathematics number, 0–9
  word: string;
  principle: string;
  scripture: string;
  hook: string;
  sentiment: Record<string, unknown>;
  signals: Record<string, unknown>;
  slides: CarouselSlide[];
  status: 'published' | 'draft';
}

export const CAROUSEL_DISCLAIMER = 'Not financial advice. Trading involves risk.';

const K = 'VEDD / LESSON 2 — WISDOM';

/** The Dec 12, 2026 seed deck — Lesson 2 Wisdom, Word: risk rule.
 *  Copy is exact from the approved PNG deck
 *  (sl-build/carousels/build_carousel_riskrule.py; slides in
 *  your_files/carousel-2026-12-12-risk-rule/): BTC ~$47,600, Friday BTC
 *  ETF outflows -$197.2M, extreme fear, 17 setups graded (13 Sol +
 *  4 Kalshi) on paper/shadow, 0 open. Seeded idempotently by the
 *  ensure step — insert-if-absent, never overwriting a published deck. */
export const SEED_CAROUSEL_DEC12: DailyCarousel = {
  date: '2026-12-12',
  lessonNumber: 2,
  word: 'Risk rule',
  principle: 'Wisdom',
  scripture: 'Proverbs 4:7 — "Wisdom is the principal thing; therefore get wisdom."',
  hook: 'BTC bounced near $47,600 Saturday while Fear & Greed stayed in extreme fear and Friday\'s BTC ETFs saw -$197.2M walk out.',
  sentiment: {
    label: 'Extreme fear',
    needlePct: 9,
    summary: 'BTC ~$47,600, ETH ~$1,460, SOL ~$58 — bouncing, but the crowd is still scared and ETF money walked out Friday.',
  },
  signals: {
    mode: 'shadow/paper',
    graded: 17,
    solGraded: 13,
    kalshiGraded: 4,
    open: 0,
    watching: ['BTC', 'ETH', 'SOL', 'GOLD'],
    note: 'Shadow/paper signals the brains are watching — not live trades to copy.',
  },
  status: 'published',
  slides: [
    {
      type: 'cover',
      kicker: K,
      title: 'The risk rule protects you.',
      body: 'Lesson 2 — Wisdom. A line you set while calm, for the moment you won\'t be.',
      payload: { highlight: 'risk rule' },
    },
    {
      type: 'word',
      kicker: K,
      title: 'Today\'s Word: risk rule.',
      body: 'Real talk — the market don\'t care how you feel. A risk rule is the line you draw before the trade: where you\'re wrong, and how much that wrong costs. Set it calm. Follow it when it\'s loud.',
      payload: {
        scriptWord: 'risk rule.',
        cardTitle: 'No line, no trade. That\'s the rule.',
        cardBody: 'Wisdom ain\'t knowing the future. It\'s deciding your exit before your emotions clock in.',
      },
    },
    {
      type: 'concept-diagram',
      kicker: K,
      title: 'The line you set while calm.',
      body: 'Two versions of you trade every account. The rule lets the calm one make the decisions.',
      payload: {
        variant: 'guardrail',
        caption: 'This is the risk rule itself: a guardrail calm-you builds, so scared-you can\'t drive the account off the cliff.',
        labels: {
          calm: 'CALM YOU', calmNote: 'sets the line',
          scared: 'SCARED YOU', scaredNote: 'honors it',
          rail: 'YOUR RISK LINE', railNote: 'the guardrail',
          drop: 'THE DROP', dropNotes: ['revenge trades', 'blown account'],
          ground: 'solid ground: your plan',
        },
      },
    },
    {
      type: 'concept-diagram',
      kicker: K,
      title: 'What the rule controls.',
      body: 'Before any entry, the risk rule sets three dials — and locks them:',
      payload: {
        variant: 'dials',
        dials: [
          { step: '1 · ENTRY', value: 'where you get in', note: 'At your level — not in the middle, not chasing.', needleDeg: 55 },
          { step: '2 · STOP', value: 'where you\'re wrong', note: 'The max loss, decided before hope shows up.', needleDeg: 95 },
          { step: '3 · SIZE', value: '0.5% of account', note: 'Small enough that being wrong can\'t end you.', needleDeg: 35 },
        ],
        lockTitle: 'SET BEFORE ENTRY. LOCKED.',
        lockBody: 'Once the trade is on, the dials don\'t move. That\'s the rule.',
        closing: 'If you can\'t name all three, you don\'t have a trade. You have a hope.',
      },
    },
    {
      type: 'stat-cards',
      kicker: K,
      title: 'BTC bounced. Fear didn\'t leave.',
      body: 'Saturday, Bitcoin bounced near $47,600 — up about 1.5–2% in 24 hours. But the crowd is still in extreme fear, and Friday the BTC ETFs saw -$197.2M walk out the door.',
      payload: {
        stats: [
          { value: '~$47,600', label: 'BTC bounce level, Saturday' },
          { value: '-$197.2M', label: 'Friday BTC ETF outflows' },
        ],
        cardTitle: 'A bounce inside fear is where chasers get caught.',
      },
    },
    {
      type: 'sentiment-gauge',
      kicker: K,
      title: 'Today\'s sentiment: extreme fear.',
      body: 'BTC ~$47,600, ETH ~$1,460, SOL ~$58 — bouncing, but the crowd is still scared and ETF money walked out Friday.',
      payload: {
        label: 'Extreme fear',
        needlePct: 9,
        signals: [
          { value: '17 setups graded', label: 'VEDD brains scored 13 Sol + 4 Kalshi setups on paper today' },
          { value: '0 open', label: 'No paper position open right now — watching BTC, ETH, SOL, GOLD. Patience is a position.' },
        ],
        caption: 'Shadow/paper signals the brains are watching — not live trades to copy. Extreme fear + a bounce is exactly when the risk rule earns its keep.',
      },
    },
    {
      type: 'chart-levels',
      kicker: K,
      title: 'The rule on a real chart.',
      body: 'Then size it so being wrong only costs 0.5% of the account. Small, steady risk. No hero trades.',
      payload: {
        symbol: 'BTC',
        closes: [48600, 48450, 48200, 48350, 48050, 47800, 47550, 47300, 47100, 47250,
          46900, 46700, 46580, 46650, 46520, 46750, 47000, 47200, 47100, 47350,
          47500, 47400, 47600],
        top: 49000,
        bottom: 45600,
        resistance: 48300,
        support: 46500,
        riskLine: 46100,
        price: 47600,
        priceLabel: 'BTC ~$47,600',
        priceNote: 'bounced Sat +1.5–2%',
        scriptNote: 'set it calm. honor it scared.',
        caption: 'Example illustration, approximate levels — not a live signal. Support = floor buyers defended. Resistance = ceiling sellers defended. Your risk line sits under support: if the floor breaks, the idea is wrong and the stop says so before hope does.',
      },
    },
    {
      type: 'concept-diagram',
      kicker: K,
      title: 'Chase vs. rule.',
      body: '',
      payload: {
        variant: 'contrast-paths',
        caption: 'Same bounce, two endings. The only difference is whether the line was drawn before the trade.',
        labels: {
          chase: 'THE CHASE — no line',
          chaseNote: 'FOMO buys the bounce',
          chaseEnd: 'praying',
          rule: 'THE RULE — line holds',
          rail: 'RISK LINE',
          ruleEnd: ['small loss,', 'still in the game'],
        },
        cardTitle: 'Controls ain\'t guarantees. They\'re seatbelts.',
        cardBody: 'Trading can lose money. A risk rule just makes sure one bad day can\'t take the whole account.',
      },
    },
    {
      type: 'scripture-cta',
      kicker: K,
      title: '"Wisdom is the principal thing; therefore get wisdom."',
      body: 'Learn the levels, the lines, and the discipline — free in the VEDD Workforce Academy.',
      payload: {
        reference: 'Proverbs 4:7',
        cta: 'START FREE AT VEDDBUILD.XYZ →',
        href: '/ambassador-training',
      },
    },
  ],
};

/** The deck date for "today" — decks are dated on Chris's clock
 *  (America/Chicago), not the server's UTC clock, so a deck published
 *  for Saturday night CT is still "today" after UTC midnight. */
export function carouselToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(now);
}

/** Token pay for completing today's deck (Chris, Dec 12, 2026: 20).
 *  The price itself lives in shared/token-rewards.ts (TOKEN_REWARDS.
 *  daily_carousel) — this is the action name the ledger records. */
export const CAROUSEL_REWARD_ACTION = 'daily_carousel';

/** Start of the current America/Chicago day as a UTC instant — the
 *  idempotency window for the once-a-day carousel reward, on Chris's
 *  clock like the deck dates (not server-local midnight). */
export function chicagoDayStart(now = new Date()): Date {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value || 0);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  const offsetMs = asUtc - Math.floor(now.getTime() / 1000) * 1000;
  const chicagoMidnightAsUtc = Date.UTC(get('year'), get('month') - 1, get('day'));
  return new Date(chicagoMidnightAsUtc - offsetMs);
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const str = (v: unknown, max: number): string | null =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null;

export type CarouselValidation =
  | { ok: true; value: DailyCarousel }
  | { ok: false; error: string };

/** Validate one publish payload (owner-only POST /api/carousels). The
 *  shape is the locked deck contract: a dated lesson with its Word,
 *  principle, Scripture, hook, sentiment + signals objects, and an
 *  ordered slide list whose types the viewer knows how to render.
 *  Unknown slide types and unknown concept variants are refused here
 *  so a published deck can never render a blank slide. */
export function validateCarouselInput(body: any): CarouselValidation {
  if (!isPlainObject(body)) return { ok: false, error: 'A carousel object is required.' };

  const date = typeof body.date === 'string' ? body.date.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T12:00:00Z`))) {
    return { ok: false, error: 'date must be a real YYYY-MM-DD date.' };
  }
  const lessonNumber = Number(body.lessonNumber);
  if (!Number.isInteger(lessonNumber) || lessonNumber < 0 || lessonNumber > 9) {
    return { ok: false, error: 'lessonNumber must be a Supreme Mathematics number, 0–9.' };
  }
  const word = str(body.word, 80);
  const principle = str(body.principle, 80);
  const scripture = str(body.scripture, 300);
  const hook = str(body.hook, 500);
  if (!word || !principle || !scripture || !hook) {
    return { ok: false, error: 'word, principle, scripture, and hook are all required.' };
  }
  if (!isPlainObject(body.sentiment)) return { ok: false, error: 'sentiment must be an object (the daily Fear & Greed read).' };
  if (!isPlainObject(body.signals)) return { ok: false, error: 'signals must be an object (the shadow/paper signals being traded).' };

  if (!Array.isArray(body.slides) || body.slides.length < 1 || body.slides.length > 15) {
    return { ok: false, error: 'slides must be an ordered list of 1–15 slides.' };
  }
  const slides: CarouselSlide[] = [];
  for (let i = 0; i < body.slides.length; i++) {
    const raw = body.slides[i];
    if (!isPlainObject(raw)) return { ok: false, error: `Slide ${i + 1} must be an object.` };
    if (!(CAROUSEL_SLIDE_TYPES as readonly string[]).includes(String(raw.type))) {
      return { ok: false, error: `Slide ${i + 1} type must be one of: ${CAROUSEL_SLIDE_TYPES.join(', ')}.` };
    }
    const type = raw.type as CarouselSlideType;
    const kicker = str(raw.kicker, 80) ?? '';
    const title = str(raw.title, 200);
    if (!title) return { ok: false, error: `Slide ${i + 1} needs a title.` };
    const slideBody = typeof raw.body === 'string' ? raw.body.trim().slice(0, 1200) : '';
    const payload = isPlainObject(raw.payload) ? raw.payload : {};
    if (type === 'concept-diagram' &&
        !(CAROUSEL_CONCEPT_VARIANTS as readonly string[]).includes(String(payload.variant))) {
      return { ok: false, error: `Slide ${i + 1} concept-diagram variant must be one of: ${CAROUSEL_CONCEPT_VARIANTS.join(', ')}.` };
    }
    if (type === 'concept-diagram' && payload.variant === 'lesson-visual') {
      const vis: any = (payload as any).visual;
      const TYPES = ['flow','cycle','contrast','scale','funnel','timeline','anatomy','gauge','dials','guardrail','chart','split','layers','network'];
      if (!isPlainObject(vis) || !TYPES.includes(String(vis.type)) ||
          !Array.isArray(vis.items) || vis.items.length < 2 ||
          vis.items.some((it: any) => !isPlainObject(it) || !String(it.label ?? '').trim())) {
        return { ok: false, error: `Slide ${i + 1} lesson-visual needs a valid type and labeled items.` };
      }
    }
    slides.push({ type, kicker, title, body: slideBody, payload });
  }

  const status = body.status === 'draft' ? 'draft' : 'published';
  return {
    ok: true,
    value: {
      date, lessonNumber, word, principle, scripture, hook,
      sentiment: body.sentiment, signals: body.signals, slides, status,
    },
  };
}

/* ── One deck, every surface (Dec 12, 2026) ─────────────────────────
   The Today tab (ambassador-agent) used to AI-generate its OWN
   6-slide dark carousel, so Chris saw two different "Today's
   carousel" decks. The daily_carousels deck is the single source:
   this adapter shapes it for the ExplainerCarousel PNG exporter
   (heading/body + the structured type/payload so the exporter draws
   the concept visuals), and the content-studio generate endpoint
   returns it when asked for today's deck. AI generation is fallback
   only, and its prompt must carry the locked rules below. */

export const CAROUSEL_RULES_PROMPT = [
  'VEDD DAILY CAROUSEL RULES (locked):',
  '(1) Teach the EXACT subject of the day — every slide explains that one concept itself, never generic trading filler.',
  '(2) Concept-first: every slide carries a visual — an image OF the exact subject (diagram type + labels naming its real parts), not just words explaining it. No text-only slides.',
  '(3) Hook to real current events with real numbers when provided; never invent prices, stats, or results.',
  '(4) Include the daily market sentiment (Fear & Greed) and the shadow/paper signals being traded, labeled paper/shadow — never live trades to copy.',
  '(5) One chart application with support/resistance + a risk line, labeled an example with approximate levels, not a signal.',
  '(6) Carry the Word + Supreme Mathematics lesson + Scripture; Scripture backs the principle, never a profit promise.',
  '(7) Plain street/urban language for first-time traders. No profit promises, no guaranteed returns, no win-rate claims.',
  '(8) CTA to veddbuild.xyz (free Workforce Academy). Risk honesty: trading can lose money, controls are not guarantees.',
].join(' ');

export interface ExplainerDeckSlide {
  heading: string;
  body: string;
  type: CarouselSlideType;
  kicker: string;
  payload: Record<string, unknown>;
  disclaimer: string;
}

/** Shape a daily deck for the ExplainerCarousel exporter — same
 *  slides, same order, same date as Vault Home. No cover is added
 *  by the exporter: slide 1 IS the cover. */
export function deckToExplainer(deck: DailyCarousel & { id?: number }) {
  return {
    title: `Lesson ${deck.lessonNumber} — ${deck.principle}: ${deck.word}`,
    caption: `${deck.hook} ${deck.scripture} Free lesson at veddbuild.xyz. ${CAROUSEL_DISCLAIMER}`,
    source: 'daily_carousels' as const,
    date: deck.date,
    lessonNumber: deck.lessonNumber,
    word: deck.word,
    principle: deck.principle,
    scripture: deck.scripture,
    slides: deck.slides.map((s): ExplainerDeckSlide => ({
      heading: s.title,
      body: s.body,
      type: s.type,
      kicker: s.kicker,
      payload: s.payload ?? {},
      disclaimer: CAROUSEL_DISCLAIMER,
    })),
  };
}
