// ── In-app daily carousel auto-generation — pure core (Dec 13, 2026) ──
// Chris: "This should be full updated in the app not a scheduled task."
// The deck now generates ITSELF inside vedd-web (boot + hourly check,
// daily-carousel-auto.ts). This file is the pure, dependency-free half:
// the 10 core lesson templates (Word + Supreme Mathematics + Scripture,
// education-library), lesson rotation, and buildAutoDeck() which fills
// the locked 9-slide structure with LIVE data gathered by the service.
//
// Rules carried (locked Dec 12): subject first; concept diagrams teach
// the EXACT subject; real current events; daily sentiment + shadow/paper
// signals labeled; one chart example S/R + risk line, not a signal;
// street language; no profit promises; Scripture backs the principle.
// Numbers are NEVER invented: every live figure comes from the caller,
// and a missing feed renders an honest "feed down" line, not a guess.

import type { CarouselSlide, DailyCarousel } from './daily-carousel-core';

export interface CarouselLiveData {
  /** Fear & Greed 0–100 + label, null when the feed is down. */
  fearGreed: { value: number; label: string } | null;
  /** Tape prices, null per symbol when unavailable. */
  tape: { BTC: number | null; ETH: number | null; SOL: number | null };
  /** Headline mood from the sentiment brief, null when unavailable. */
  headlineMood: 'bullish' | 'bearish' | 'neutral' | null;
  /** High-impact calendar events today (names), null = feed down. */
  highImpactEvents: string[] | null;
  crashFlag: boolean;
  /** Win-Mind setups graded today (Chicago day) by lane. */
  gradesToday: { total: number; kalshi: number; sol: number; fx: number; crypto: number } | null;
  /** Open paper/shadow positions by lane; null = could not read. */
  openCounts: { kalshiShadow: number; cryptoPaper: number; fxPaper: number } | null;
  /** ISO time the live data was gathered (shown when feeds are stale). */
  gatheredAt: string;
}

interface LessonTemplate {
  lessonNumber: number;
  principle: string;
  word: string;
  scripture: string;
  scriptureRef: string;
  coverTitle: string;
  coverBody: string;
  highlight: string;
  wordBody: string;
  cardTitle: string;
  cardBody: string;
  concept1: { title: string; body: string; payload: Record<string, unknown> };
  dials: { title: string; body: string; dials: { step: string; value: string; note: string; needleDeg: number }[]; lockTitle: string; lockBody: string; closing: string };
  contrast: { title: string; caption: string; labels: Record<string, unknown>; cardTitle: string; cardBody: string };
  hookTie: string; // how today's market ties to the lesson (no numbers)
  ctaBody: string;
}

const guardrail = (caption: string, labels: Record<string, unknown>) => ({ variant: 'guardrail', caption, labels });

export const CAROUSEL_LESSONS: LessonTemplate[] = [
  {
    lessonNumber: 1, principle: 'Knowledge', word: 'Chart',
    scripture: 'Hosea 4:6 — "My people are destroyed for lack of knowledge."', scriptureRef: 'Hosea 4:6',
    coverTitle: 'Read the chart first.', coverBody: 'Lesson 1 — Knowledge. The chart is price fighting over time. Read it before you risk a dollar.',
    highlight: 'chart',
    wordBody: 'Real talk — a chart ain\'t decoration. It\'s the receipts of every buyer and seller fighting over price. Knowledge means you look before you leap: where has price been, where did it bounce, where did it break?',
    cardTitle: 'Knowledge before money. Always.',
    cardBody: 'Guessing is expensive. Reading is free. The chart tells you what\'s actually happening — your feelings tell you what you wish was happening.',
    concept1: {
      title: 'The chart is a fight, drawn.',
      body: 'Every candle is one round: buyers pushed, sellers pushed back. The line of closes is who\'s winning.',
      payload: guardrail('This is the chart itself: calm-you reads the fight and marks the floor and ceiling before scared-you touches a button.', {
        calm: 'CALM YOU', calmNote: 'reads the chart', scared: 'SCARED YOU', scaredNote: 'wants to guess',
        rail: 'WHAT PRICE DID', railNote: 'the evidence', drop: 'THE DROP', dropNotes: ['blind entries', 'hope trades'],
        ground: 'solid ground: knowledge first',
      }),
    },
    dials: {
      title: 'What to read before any trade.', body: 'Knowledge checks three things on the chart — in order:',
      dials: [
        { step: '1 · TREND', value: 'which way?', note: 'Higher highs or lower lows — don\'t fight the river.', needleDeg: 60 },
        { step: '2 · LEVELS', value: 'floor + ceiling', note: 'Where buyers defended, where sellers capped it.', needleDeg: 90 },
        { step: '3 · ROOM', value: 'space to move', note: 'If the ceiling is right overhead, there\'s no trade.', needleDeg: 40 },
      ],
      lockTitle: 'READ FIRST. TRADE SECOND.', lockBody: 'No read, no entry. That\'s knowledge in action.',
      closing: 'If you can\'t say what the chart is doing in one sentence, you don\'t know enough to trade it yet.',
    },
    contrast: {
      title: 'Guess vs. read.', caption: 'Same market, two endings. The only difference is whether the chart got read first.',
      labels: { chase: 'THE GUESS — no read', chaseNote: 'buys the headline', chaseEnd: 'surprised', rule: 'THE READ — chart first', rail: 'THE EVIDENCE', ruleEnd: ['planned entry,', 'known risk'] },
      cardTitle: 'Knowledge ain\'t a guarantee. It\'s a seatbelt.',
      cardBody: 'Trading can lose money. Reading the chart just stops you paying tuition for lessons that were free.',
    },
    hookTie: 'Whatever the tape is doing today, the chart already drew it. Read the fight before you join it.',
    ctaBody: 'Learn to read charts free in the VEDD Workforce Academy.',
  },
  {
    lessonNumber: 2, principle: 'Wisdom', word: 'Risk rule',
    scripture: 'Proverbs 4:7 — "Wisdom is the principal thing; therefore get wisdom."', scriptureRef: 'Proverbs 4:7',
    coverTitle: 'The risk rule protects you.', coverBody: 'Lesson 2 — Wisdom. A line you set while calm, for the moment you won\'t be.',
    highlight: 'risk rule',
    wordBody: 'Real talk — the market don\'t care how you feel. A risk rule is the line you draw before the trade: where you\'re wrong, and how much that wrong costs. Set it calm. Follow it when it\'s loud.',
    cardTitle: 'No line, no trade. That\'s the rule.',
    cardBody: 'Wisdom ain\'t knowing the future. It\'s deciding your exit before your emotions clock in.',
    concept1: {
      title: 'The line you set while calm.',
      body: 'Two versions of you trade every account. The rule lets the calm one make the decisions.',
      payload: guardrail('This is the risk rule itself: a guardrail calm-you builds, so scared-you can\'t drive the account off the cliff.', {
        calm: 'CALM YOU', calmNote: 'sets the line', scared: 'SCARED YOU', scaredNote: 'honors it',
        rail: 'YOUR RISK LINE', railNote: 'the guardrail', drop: 'THE DROP', dropNotes: ['revenge trades', 'blown account'],
        ground: 'solid ground: your plan',
      }),
    },
    dials: {
      title: 'What the rule controls.', body: 'Before any entry, the risk rule sets three dials — and locks them:',
      dials: [
        { step: '1 · ENTRY', value: 'where you get in', note: 'At your level — not in the middle, not chasing.', needleDeg: 55 },
        { step: '2 · STOP', value: 'where you\'re wrong', note: 'The max loss, decided before hope shows up.', needleDeg: 95 },
        { step: '3 · SIZE', value: '0.5% of account', note: 'Small enough that being wrong can\'t end you.', needleDeg: 35 },
      ],
      lockTitle: 'SET BEFORE ENTRY. LOCKED.', lockBody: 'Once the trade is on, the dials don\'t move. That\'s the rule.',
      closing: 'If you can\'t name all three, you don\'t have a trade. You have a hope.',
    },
    contrast: {
      title: 'Chase vs. rule.', caption: 'Same bounce, two endings. The only difference is whether the line was drawn before the trade.',
      labels: { chase: 'THE CHASE — no line', chaseNote: 'FOMO buys the bounce', chaseEnd: 'praying', rule: 'THE RULE — line holds', rail: 'RISK LINE', ruleEnd: ['small loss,', 'still in the game'] },
      cardTitle: 'Controls ain\'t guarantees. They\'re seatbelts.',
      cardBody: 'Trading can lose money. A risk rule just makes sure one bad day can\'t take the whole account.',
    },
    hookTie: 'Moves like today\'s are exactly when the risk rule earns its keep — set calm, honored loud.',
    ctaBody: 'Learn the levels, the lines, and the discipline — free in the VEDD Workforce Academy.',
  },
  {
    lessonNumber: 3, principle: 'Understanding', word: 'Trade journal',
    scripture: 'Proverbs 16:22 — "Understanding is a wellspring of life unto him that hath it."', scriptureRef: 'Proverbs 16:22',
    coverTitle: 'Your trades talk back.', coverBody: 'Lesson 3 — Understanding. The trade journal: your receipts, so you can see your own pattern clearly.',
    highlight: 'trade journal',
    wordBody: 'Real talk — a trade journal is where every trade gets written down: why you got in, where your line was, how it ended, how you felt. What you wrote down, you can learn from. What you didn\'t, you\'ll repeat.',
    cardTitle: 'Feelings blur. Receipts don\'t.',
    cardBody: 'Understanding ain\'t a vibe. It\'s your own pattern, in writing, where you can\'t argue with it.',
    concept1: {
      title: 'Feelings vs. receipts.',
      body: 'Left side is how it felt — foggy. Right side is what the receipts say — entry, stop, size, result, grade.',
      payload: guardrail('This is the journal itself: a guardrail of receipts between your memory and the story you tell yourself.', {
        calm: 'CALM YOU', calmNote: 'writes it down', scared: 'SCARED YOU', scaredNote: 'rewrites history',
        rail: 'THE RECEIPTS', railNote: 'entry · stop · result', drop: 'THE DROP', dropNotes: ['same loss', 'new date'],
        ground: 'solid ground: your pattern, clear',
      }),
    },
    dials: {
      title: 'The 5 lines every entry needs.', body: 'A journal entry ain\'t an essay. Five honest lines:',
      dials: [
        { step: '1 · WHY', value: 'the setup', note: 'One sentence, written before you enter.', needleDeg: 50 },
        { step: '2 · LINE', value: 'entry/stop/size', note: 'Yesterday\'s three dials, locked before entry.', needleDeg: 90 },
        { step: '3 · RESULT', value: 'win or loss, in R', note: 'No hiding. The number is the number.', needleDeg: 70 },
      ],
      lockTitle: 'THEN: FEELING + LESSON.', lockBody: 'One honest word for the feeling. One line for what it taught you, win or lose.',
      closing: 'Plan → trade (paper first) → write it down → see your pattern → plan better. That loop is understanding.',
    },
    contrast: {
      title: 'Memory vs. journal.', caption: 'Same trader, two endings. The only difference is whether the trades got written down.',
      labels: { chase: 'MEMORY — no journal', chaseNote: '"I think I chased that"', chaseEnd: 'repeats it', rule: 'JOURNAL — receipts', rail: 'THE RECEIPTS', ruleEnd: ['pattern seen,', 'pattern fixed'] },
      cardTitle: 'A journal ain\'t a guarantee. It\'s a mirror.',
      cardBody: 'Trading can lose money. The journal just makes sure every loss teaches instead of just costing.',
    },
    hookTie: 'Journal what you did in the fear and what you did in the bounce — same trader, two different heads. Receipts beat feelings.',
    ctaBody: 'Start free, paper first, write every trade down — in the VEDD Workforce Academy.',
  },
  {
    lessonNumber: 4, principle: 'Culture / Freedom', word: 'Routine',
    scripture: 'John 8:32 — "Ye shall know the truth, and the truth shall make you free."', scriptureRef: 'John 8:32',
    coverTitle: 'Freedom is built by routine.', coverBody: 'Lesson 4 — Culture / Freedom. The same checks, same time, every day.',
    highlight: 'routine',
    wordBody: 'Real talk — a routine is your culture: the checks you run before the market opens, every day, no debate. Freedom in trading ain\'t doing whatever you feel. It\'s a system that frees you from your moods.',
    cardTitle: 'Same checks. Same time. Every day.',
    cardBody: 'The truth that sets you free is boring: routine beats motivation, because motivation don\'t show up on red days.',
    concept1: {
      title: 'Routine is the guardrail.',
      body: 'Calm-you builds the morning checks. Tired-you, rushed-you, greedy-you just follow the list.',
      payload: guardrail('This is the routine itself: a guardrail of habit between your mood and your money.', {
        calm: 'CALM YOU', calmNote: 'builds the checks', scared: 'RUSHED YOU', scaredNote: 'follows the list',
        rail: 'THE ROUTINE', railNote: 'same checks daily', drop: 'THE DROP', dropNotes: ['impulse trades', 'skipped homework'],
        ground: 'solid ground: your culture',
      }),
    },
    dials: {
      title: 'The daily three checks.', body: 'Before any trade, the routine runs three checks:',
      dials: [
        { step: '1 · SENTIMENT', value: 'fear or greed?', note: 'Know the crowd\'s mood before you join it.', needleDeg: 45 },
        { step: '2 · LEVELS', value: 'floor + ceiling', note: 'Mark support and resistance while calm.', needleDeg: 90 },
        { step: '3 · PLAN', value: 'written down', note: 'Entry, stop, size — before the candle, not during.', needleDeg: 65 },
      ],
      lockTitle: 'NO CHECKS, NO TRADES.', lockBody: 'Skipping the routine is how a free trader becomes a slave to the tape.',
      closing: 'Freedom ain\'t no rules. Freedom is rules you chose, kept daily.',
    },
    contrast: {
      title: 'Mood vs. routine.', caption: 'Same morning, two endings. The only difference is whether the checks ran.',
      labels: { chase: 'THE MOOD — no routine', chaseNote: 'trades the feeling', chaseEnd: 'chasing', rule: 'THE ROUTINE — checks done', rail: 'THE CHECKS', ruleEnd: ['planned day,', 'clear head'] },
      cardTitle: 'Routine ain\'t a guarantee. It\'s a seatbelt.',
      cardBody: 'Trading can lose money. Routine just makes sure you lose like a professional, small and planned — not like a gambler.',
    },
    hookTie: 'Days like today reward the routine: checks ran, plan written, mood irrelevant.',
    ctaBody: 'Build your daily routine free in the VEDD Workforce Academy.',
  },
  {
    lessonNumber: 5, principle: 'Power / Refinement', word: 'Position size',
    scripture: 'Luke 14:28 — "Count the cost" before you build.', scriptureRef: 'Luke 14:28',
    coverTitle: 'Count the cost first.', coverBody: 'Lesson 5 — Power / Refinement. Position size: how much you put on one trade.',
    highlight: 'position size',
    wordBody: 'Real talk — position size is the power dial. Same setup, same stop: size decides whether being wrong is a lesson or a funeral. Refinement is VEDD\'s flat rule — risk 0.5% of the account per trade, counted before you build.',
    cardTitle: 'Size is where power lives.',
    cardBody: 'A great entry with dumb size still blows up. A decent entry with refined size survives to compound.',
    concept1: {
      title: 'Size is the guardrail.',
      body: 'Calm-you counts the cost and sets the size. Scared-you can\'t double down to win it back.',
      payload: guardrail('This is position size itself: a guardrail on how much one wrong idea can cost you.', {
        calm: 'CALM YOU', calmNote: 'counts the cost', scared: 'SCARED YOU', scaredNote: 'wants to size up',
        rail: '0.5% RISK', railNote: 'the size rule', drop: 'THE DROP', dropNotes: ['one trade', 'whole account'],
        ground: 'solid ground: still in the game',
      }),
    },
    dials: {
      title: 'How size gets counted.', body: 'Refinement counts three numbers before entry:',
      dials: [
        { step: '1 · ACCOUNT', value: 'what you have', note: 'The whole stack you\'re protecting.', needleDeg: 80 },
        { step: '2 · RISK', value: '0.5% of it', note: 'The most one idea is allowed to cost.', needleDeg: 35 },
        { step: '3 · DISTANCE', value: 'entry to stop', note: 'Wider stop = smaller size. Math, not mood.', needleDeg: 60 },
      ],
      lockTitle: 'COUNTED BEFORE ENTRY.', lockBody: 'Size is set by the stop distance, never by how sure you feel.',
      closing: 'Sure feelings have blown more accounts than bad charts ever did.',
    },
    contrast: {
      title: 'Hero size vs. refined size.', caption: 'Same losing trade, two endings. The only difference is the size.',
      labels: { chase: 'HERO SIZE — all in', chaseNote: '"this one can\'t lose"', chaseEnd: 'account gone', rule: 'REFINED — 0.5% risk', rail: 'THE SIZE RULE', ruleEnd: ['small loss,', 'next trade'] },
      cardTitle: 'Size control ain\'t a guarantee. It\'s a seatbelt.',
      cardBody: 'Trading can lose money. Refined size makes sure you\'re still here tomorrow to trade better.',
    },
    hookTie: 'Whatever today brings, size decides if it\'s a lesson or a funeral. Count the cost first.',
    ctaBody: 'Learn position sizing free in the VEDD Workforce Academy.',
  },
  {
    lessonNumber: 6, principle: 'Equality', word: 'Revenge trade',
    scripture: 'Proverbs 11:1 — "A false balance is abomination to the LORD: but a just weight is his delight."', scriptureRef: 'Proverbs 11:1',
    coverTitle: 'No revenge trades.', coverBody: 'Lesson 6 — Equality. Every trade gets the same rules. Feelings don\'t get a vote.',
    highlight: 'revenge trade',
    wordBody: 'Real talk — a revenge trade is taken to win back a loss, right now, at any size. Equality means the rules weigh every trade the same: same size, same setup bar, same stop — win or lose, the balance don\'t tilt for your feelings.',
    cardTitle: 'The rules treat every trade equal.',
    cardBody: 'A just weight: the trade after a loss gets judged exactly like the trade after a win. No favorites, no payback.',
    concept1: {
      title: 'The scale stays level.',
      body: 'Calm-you set one weight for every trade. Tilted-you wants to slam extra size on the scale.',
      payload: guardrail('This is equality itself: a guardrail keeping every trade weighed the same, so one loss can\'t demand a bigger bet.', {
        calm: 'CALM YOU', calmNote: 'one weight, all trades', scared: 'TILTED YOU', scaredNote: 'wants payback',
        rail: 'JUST WEIGHT', railNote: 'same rules, every trade', drop: 'THE DROP', dropNotes: ['revenge size', 'tilt spiral'],
        ground: 'solid ground: level scale',
      }),
    },
    dials: {
      title: 'After a loss, check three dials.', body: 'Equality runs the same checks after red as after green:',
      dials: [
        { step: '1 · SIZE', value: 'same 0.5%', note: 'The loss don\'t earn a bigger next bet.', needleDeg: 35 },
        { step: '2 · SETUP', value: 'same bar', note: 'If it wouldn\'t qualify fresh, it don\'t qualify angry.', needleDeg: 75 },
        { step: '3 · CLOCK', value: 'walk-away rule', note: 'Two losses? Session over. The scale resets tomorrow.', needleDeg: 55 },
      ],
      lockTitle: 'EQUAL WEIGHT. EVERY TRADE.', lockBody: 'The market don\'t owe you a win-back. The rules don\'t bend for pain.',
      closing: 'Revenge feels like power. It\'s just the account paying for your feelings.',
    },
    contrast: {
      title: 'Revenge vs. equality.', caption: 'Same loss, two endings. The only difference is whether the next trade got weighed fair.',
      labels: { chase: 'REVENGE — double size', chaseNote: '"win it back now"', chaseEnd: 'deeper hole', rule: 'EQUALITY — same weight', rail: 'JUST WEIGHT', ruleEnd: ['small loss,', 'level head'] },
      cardTitle: 'Equal rules ain\'t a guarantee. They\'re a seatbelt.',
      cardBody: 'Trading can lose money. Equality stops one loss from recruiting the whole account into the fight.',
    },
    hookTie: 'Red days like these breed revenge trades. Keep the scale level — same weight, every trade.',
    ctaBody: 'Learn tilt control free in the VEDD Workforce Academy.',
  },
  {
    lessonNumber: 7, principle: 'God', word: 'Self-mastery',
    scripture: 'Psalm 82:6 — "I have said, Ye are gods"; Genesis 1:27 — made in His image.', scriptureRef: 'Psalm 82:6',
    coverTitle: 'You govern the account.', coverBody: 'Lesson 7 — God. Self-mastery: vous êtes des dieux — the brain is a tool in your hand, not your master.',
    highlight: 'self-mastery',
    wordBody: 'Real talk — self-mastery means you are the governor of your account. The AI brain watches, grades, and warns — but you set the rules, you hold the kill switch, you decide. A tool serves. A master obeys his own plan.',
    cardTitle: 'The brain serves. You govern.',
    cardBody: 'Made in His image means dominion with discipline: your plan rules your feelings, not the other way around.',
    concept1: {
      title: 'Governor, not passenger.',
      body: 'Calm-you wrote the plan and holds the switch. Panic-you wants to hand the wheel to the tape.',
      payload: guardrail('This is self-mastery itself: a guardrail of governance between your plan and your panic.', {
        calm: 'GOVERNOR YOU', calmNote: 'holds the switch', scared: 'PANIC YOU', scaredNote: 'wants to grab the wheel',
        rail: 'YOUR PLAN', railNote: 'you set it, you keep it', drop: 'THE DROP', dropNotes: ['panic selling', 'FOMO buying'],
        ground: 'solid ground: dominion',
      }),
    },
    dials: {
      title: 'What the governor controls.', body: 'Self-mastery keeps three dials in your hand:',
      dials: [
        { step: '1 · RULES', value: 'you wrote them', note: 'Risk line, size, walk-away — your law.', needleDeg: 70 },
        { step: '2 · SWITCH', value: 'you can stop', note: 'Kill switch always reachable. Always yours.', needleDeg: 50 },
        { step: '3 · REVIEW', value: 'you grade it', note: 'Journal open, pattern named, plan refined.', needleDeg: 85 },
      ],
      lockTitle: 'YOU GOVERN. TOOLS SERVE.', lockBody: 'No signal, no brain, no headline outranks the plan you set while calm.',
      closing: 'Mastery ain\'t never feeling fear. It\'s fear not getting a vote.',
    },
    contrast: {
      title: 'Passenger vs. governor.', caption: 'Same scary candle, two endings. The only difference is who held the wheel.',
      labels: { chase: 'PASSENGER — tape drives', chaseNote: 'reacts to every candle', chaseEnd: 'whiplash', rule: 'GOVERNOR — plan drives', rail: 'YOUR PLAN', ruleEnd: ['steady hand,', 'account intact'] },
      cardTitle: 'Self-mastery ain\'t a guarantee. It\'s a seatbelt.',
      cardBody: 'Trading can lose money. Governing yourself makes sure losses stay small, planned, and instructive.',
    },
    hookTie: 'Scary tapes test who governs. Today, the plan drives — not the panic.',
    ctaBody: 'Build self-mastery free in the VEDD Workforce Academy.',
  },
  {
    lessonNumber: 8, principle: 'Build / Destroy', word: 'Guard',
    scripture: 'Ecclesiastes 3:3 — "A time to break down, and a time to build up."', scriptureRef: 'Ecclesiastes 3:3',
    coverTitle: 'Build by destroying.', coverBody: 'Lesson 8 — Build / Destroy. The guard: break down the losing setup before it breaks you.',
    highlight: 'guard',
    wordBody: 'Real talk — a guard is a rule that destroys a proven losing setup before it can take your money again. The brain learns which conditions keep losing and blocks them — so the account can build on what actually works.',
    cardTitle: 'Destroy the leak. Build the account.',
    cardBody: 'Every account has a leak: one setup, one hour, one mood that keeps costing. The guard finds it in the record and shuts it down.',
    concept1: {
      title: 'The guard at the gate.',
      body: 'Calm-you armed the guard with your own record. Greedy-you wants to sneak the losing setup past it.',
      payload: guardrail('This is the guard itself: a guardrail built from your losses, so the same setup can\'t bill you twice.', {
        calm: 'CALM YOU', calmNote: 'armed the guard', scared: 'GREEDY YOU', scaredNote: '"this time is different"',
        rail: 'THE GUARD', railNote: 'proven losers blocked', drop: 'THE DROP', dropNotes: ['same setup', 'same loss'],
        ground: 'solid ground: building up',
      }),
    },
    dials: {
      title: 'How a guard gets built.', body: 'Build/destroy runs on evidence, three steps:',
      dials: [
        { step: '1 · RECORD', value: 'trades graded', note: 'Shadow/paper results, counted honestly.', needleDeg: 65 },
        { step: '2 · PATTERN', value: 'loser named', note: 'The condition that keeps bleeding gets identified.', needleDeg: 80 },
        { step: '3 · BLOCK', value: 'guard armed', note: 'That setup gets destroyed at the gate.', needleDeg: 45 },
      ],
      lockTitle: 'EVIDENCE ARMS THE GUARD.', lockBody: 'No record, no block. Guards are built from proof, not superstition.',
      closing: 'You don\'t build by adding more trades. You build by destroying the ones that leak.',
    },
    contrast: {
      title: 'Leak vs. guard.', caption: 'Same setup knocks twice. The only difference is whether the guard was armed.',
      labels: { chase: 'NO GUARD — leak open', chaseNote: 'takes the loser again', chaseEnd: 'bled again', rule: 'GUARD ARMED — blocked', rail: 'THE GUARD', ruleEnd: ['capital kept,', 'building up'] },
      cardTitle: 'Guards ain\'t guarantees. They\'re seatbelts.',
      cardBody: 'Trading can lose money. Guards just stop the proven losers from charging you rent.',
    },
    hookTie: 'The brains graded today\'s setups against their guards — destroy the leak, build the account.',
    ctaBody: 'See the brain\'s guards free in the VEDD Workforce Academy.',
  },
  {
    lessonNumber: 9, principle: 'Born', word: 'Strategy',
    scripture: 'Proverbs 21:5 — "The thoughts of the diligent tend only to plenteousness."', scriptureRef: 'Proverbs 21:5',
    coverTitle: 'Born on paper first.', coverBody: 'Lesson 9 — Born. A strategy: entry, exit, and risk size — tested in shadow before real money.',
    highlight: 'strategy',
    wordBody: 'Real talk — a strategy ain\'t a feeling about a coin. It\'s a plan with an entry, an exit, and a risk size, born on paper and proven in shadow. Diligence means it earns real money by surviving fake money first.',
    cardTitle: 'Born in shadow. Raised on record.',
    cardBody: 'A strategy that can\'t win on paper has no business touching your rent. Proof first, promotion later.',
    concept1: {
      title: 'The shadow nursery.',
      body: 'Calm-you lets the strategy grow up on paper. Impatient-you wants to skip straight to real money.',
      payload: guardrail('This is the strategy itself: a guardrail of proof between an idea and your real account.', {
        calm: 'CALM YOU', calmNote: 'demands proof', scared: 'IMPATIENT YOU', scaredNote: '"just go live"',
        rail: 'SHADOW RECORD', railNote: '50+ graded trades', drop: 'THE DROP', dropNotes: ['unproven idea', 'real losses'],
        ground: 'solid ground: earned promotion',
      }),
    },
    dials: {
      title: 'What a strategy is made of.', body: 'Every born strategy names three things up front:',
      dials: [
        { step: '1 · ENTRY', value: 'the trigger', note: 'Exact condition that says "now" — no vibes.', needleDeg: 60 },
        { step: '2 · EXIT', value: 'win + loss', note: 'Target and stop, both written before birth.', needleDeg: 90 },
        { step: '3 · SIZE', value: '0.5% risk', note: 'Same refined weight as every other trade.', needleDeg: 35 },
      ],
      lockTitle: 'PROOF BEFORE PROMOTION.', lockBody: 'Mastery bar: 50+ trades, positive expectancy, controlled drawdown — then, and only then, live.',
      closing: 'Ideas are cheap. Records are what get born into strategies.',
    },
    contrast: {
      title: 'Idea vs. strategy.', caption: 'Same idea, two endings. The only difference is whether it was born on paper first.',
      labels: { chase: 'RAW IDEA — straight live', chaseNote: 'real money, no record', chaseEnd: 'tuition paid', rule: 'STRATEGY — shadow-proven', rail: 'THE RECORD', ruleEnd: ['earned live,', 'known edge'] },
      cardTitle: 'A strategy ain\'t a guarantee. It\'s a seatbelt.',
      cardBody: 'Trading can lose money. A proven strategy just makes the losses small, counted, and part of a plan.',
    },
    hookTie: 'Today\'s graded setups are strategies in the nursery — born on paper, earning their way up.',
    ctaBody: 'Watch strategies earn promotion free in the VEDD Workforce Academy.',
  },
  {
    lessonNumber: 0, principle: 'Cipher', word: 'Review',
    scripture: 'Ecclesiastes 4:9 — "Two are better than one"; Ecclesiastes 4:12 — "a threefold cord is not quickly broken."', scriptureRef: 'Ecclesiastes 4:9, 12',
    coverTitle: 'Close the circle.', coverBody: 'Lesson 0 — Cipher. Review: look back at the whole week, close the loop, start wiser.',
    highlight: 'review',
    wordBody: 'Real talk — the cipher is the full circle: review what the week actually did to your plan, write it down, and start the next cycle wiser. And the cipher is people — building together, not alone. Two are better than one.',
    cardTitle: 'Review completes the cipher.',
    cardBody: 'A week unreviewed is a week repeated. The circle only teaches when you close it.',
    concept1: {
      title: 'The loop, closed.',
      body: 'Calm-you reviews the receipts. Busy-you wants to skip straight to next week\'s trades.',
      payload: guardrail('This is the review itself: a guardrail closing the circle between last week\'s trades and next week\'s plan.', {
        calm: 'CALM YOU', calmNote: 'closes the loop', scared: 'BUSY YOU', scaredNote: '"no time to review"',
        rail: 'THE REVIEW', railNote: 'week in receipts', drop: 'THE DROP', dropNotes: ['same mistakes', 'next cycle'],
        ground: 'solid ground: cipher complete',
      }),
    },
    dials: {
      title: 'The weekly three questions.', body: 'Review asks three questions of the record:',
      dials: [
        { step: '1 · WHAT PAID?', value: 'best setup', note: 'Do more of what the receipts bless.', needleDeg: 75 },
        { step: '2 · WHAT BLED?', value: 'worst leak', note: 'Name it. Guard it. Destroy it.', needleDeg: 40 },
        { step: '3 · WHAT CHANGES?', value: 'one adjustment', note: 'One change per cycle. Diligence, not overhaul.', needleDeg: 60 },
      ],
      lockTitle: 'CLOSE IT OR REPEAT IT.', lockBody: 'The cipher don\'t care if you review. Your account does.',
      closing: 'Build in the cipher — share the lesson, sharpen each other, start the cycle wiser.',
    },
    contrast: {
      title: 'Repeat vs. review.', caption: 'Same week, two next weeks. The only difference is whether the circle got closed.',
      labels: { chase: 'NO REVIEW — repeat', chaseNote: 'same plan, same leaks', chaseEnd: 'same results', rule: 'REVIEW — loop closed', rail: 'THE RECEIPTS', ruleEnd: ['one fix,', 'wiser cycle'] },
      cardTitle: 'Review ain\'t a guarantee. It\'s a seatbelt.',
      cardBody: 'Trading can lose money. Review makes sure the tuition buys a lesson, every single week.',
    },
    hookTie: 'Whatever this week did, the receipts know. Close the circle before the next cycle opens.',
    ctaBody: 'Review with the cipher free in the VEDD Workforce Academy.',
  },
];


/* ── Subject-specific concept visuals (Dec 13, 2026) ─────────────────
   Chris: "more specific to the subject not same images from previous
   day just changing the info." Every lesson gets its OWN visual
   metaphor drawn from the subject itself — candlestick anatomy for
   Chart, a ledger page for Journal, a day timeline for Routine, a
   balance scale for Equality, an audit wheel for Cipher — reusing
   the 14 lesson-visual diagram types. No two lessons share the same
   diagram sequence (check script asserts uniqueness). */
type LVItem = [string, string, string?];
const lv = (type: string, heading: string, caption: string, items: LVItem[], center?: string) => ({
  variant: 'lesson-visual',
  caption,
  visual: { type, heading, caption, center, items: items.map(([label, note, value]) => ({ label, note, value })) },
});

export const CAROUSEL_LESSON_VISUALS: Record<number, { concept1: any; concept2: any; contrast?: any }> = {
  1: { // Knowledge / Chart — candlestick anatomy + reading order
    concept1: lv('chart', 'Anatomy of a candle fight', 'Each candle is one round: wick = how far price reached, body = where it settled. Green close up, red close down. The chart is the fight, drawn.', [
      ['RESISTANCE', 'ceiling sellers defended'], ['PRICE NOW', 'last close'], ['SUPPORT', 'floor buyers defended'], ['RISK LINE', 'under support — idea wrong here']]),
    concept2: lv('anatomy', 'Read the chart in this order', 'Trend first, levels second, room third. Skip a step and you are guessing with extra steps.', [
      ['1 · TREND', 'Higher highs or lower lows? Don\'t fight the river.'], ['2 · LEVELS', 'Floor buyers defended, ceiling sellers capped.'], ['3 · ROOM', 'Ceiling right overhead = no trade. Wait.']]),
  },
  2: { // Wisdom / Risk rule — guardrail + dials (original, kept)
    concept1: null, concept2: null,
  },
  3: { // Understanding / Journal — feelings vs receipts, ledger, loop
    concept1: lv('contrast', 'Feelings vs. receipts', 'Left: how it felt, foggy and rewritten. Right: what the receipts say. Understanding lives on the right.', [
      ['HOW IT FELT', '"I think I chased that one…" — memory edits itself'], ['WHAT RECEIPTS SAY', 'Entry · stop · size · result · grade — no argument']]),
    concept2: lv('anatomy', 'The ledger page: 5 lines', 'A journal entry ain\'t an essay. Five honest lines, same page, every trade.', [
      ['WHY', 'The setup in one sentence, before entry'], ['LINE', 'Entry / stop / size, locked'], ['RESULT', 'Win or loss in R — no hiding'], ['FEELING', 'Calm, scared, greedy — one honest word'], ['LESSON', 'What it taught you, win or lose']]),
    contrast: lv('cycle', 'The understanding loop', 'Plan, trade paper first, write it, see your pattern, plan better. Break the loop and the same loss gets a new date.', [
      ['PLAN', 'written first'], ['TRADE', 'paper first'], ['WRITE IT', '5 lines'], ['SEE PATTERN', 'receipts'], ['PLAN BETTER', 'one fix']], 'LOOP'),
  },
  4: { // Culture/Freedom / Routine — day timeline + check flow
    concept1: lv('timeline', 'One routine day, in blocks', 'Freedom ain\'t random. Same blocks, same order, every day — the mood don\'t get to rearrange them.', [
      ['WAKE + WORD', 'Lesson + Scripture first'], ['SENTIMENT', 'Fear or greed today?'], ['LEVELS', 'Floor + ceiling marked calm'], ['PLAN', 'Entry/stop/size written'], ['TRADE / WATCH', 'Plan only, nothing extra'], ['REVIEW', 'Journal before bed']]),
    concept2: lv('flow', 'The morning checks, in order', 'Checks run like a pilot list: sentiment, levels, plan. No checks, no trades.', [
      ['SENTIMENT', 'Crowd mood known'], ['LEVELS', 'Floor + ceiling marked'], ['PLAN WRITTEN', 'Before the candle'], ['THEN TRADE', 'Or patience']]),
  },
  5: { // Power / Position size — account split + sizing funnel
    concept1: lv('split', 'Where the account actually sits', 'One trade risks half of one percent. The other 99.5% stays protected — that\'s the power.', [
      ['Protected stack', 'Never on one idea', '99.5'], ['At risk', 'One idea\'s max cost', '0.5']]),
    concept2: lv('funnel', 'How size gets counted', 'Account narrows to risk, risk narrows by stop distance. What comes out is your size — math, not mood.', [
      ['ACCOUNT', 'The whole stack you protect'], ['RISK 0.5%', 'Most one idea may cost'], ['STOP DISTANCE', 'Wider stop = smaller size'], ['POSITION SIZE', 'Counted, locked, entered']]),
  },
  6: { // Equality / Revenge trade — just-weight scale + reset flow
    concept1: lv('scale', 'A just weight, every trade', 'The scale don\'t tilt for pain. Trade after a loss weighs exactly like trade after a win.', [
      ['AFTER A WIN', 'Same 0.5%, same bar'], ['AFTER A LOSS', 'Same 0.5%, same bar — no payback size']]),
    concept2: lv('flow', 'The tilt reset', 'Loss lands, feelings spike, rules answer: same size, same setup bar, or walk away. That\'s the whole reset.', [
      ['LOSS LANDS', 'Feelings spike'], ['SAME SIZE?', '0.5% or no trade'], ['SAME BAR?', 'Would it qualify fresh?'], ['WALK AWAY', 'Two losses = session over']]),
  },
  7: { // God / Self-mastery — governor hub + two selves
    concept1: lv('network', 'You govern, tools serve', 'You sit in the center. Brain, signals, headlines report to the governor — none of them outrank your plan.', [
      ['RULES', 'you wrote them'], ['KILL SWITCH', 'always yours'], ['BRAIN', 'watches + grades'], ['JOURNAL', 'you review'], ['PLAN', 'drives the day']], 'YOU'),
    concept2: lv('contrast', 'Two selves, one account', 'Governor-you set the plan while calm. Panic-you shows up loud. Self-mastery is which one holds the wheel.', [
      ['PANIC YOU', 'Reacts to every candle, grabs the wheel'], ['GOVERNOR YOU', 'Plan drives, fear gets no vote']]),
  },
  8: { // Build/Destroy / Guard — filter funnel + guard build
    concept1: lv('funnel', 'The guard filter', 'Setups pour in. The guard destroys proven losers at the gate so only building trades reach your money.', [
      ['EVERY SETUP', 'Ideas knocking'], ['GUARD CHECK', 'Proven loser? Blocked'], ['CLEAN SETUPS', 'Pass the record test'], ['YOUR ACCOUNT', 'Builds, doesn\'t leak']]),
    concept2: lv('anatomy', 'How a guard gets built', 'Evidence arms the guard: record first, pattern named, block armed. No record, no block.', [
      ['RECORD', 'Shadow/paper trades graded honestly'], ['PATTERN', 'The condition that keeps bleeding, named'], ['BLOCK', 'Guard armed — destroyed at the gate']]),
  },
  9: { // Born / Strategy — blueprint layers + birth flow
    concept1: lv('layers', 'A strategy blueprint', 'Born strategies stack: trigger on top of exit on top of size on top of proof. Missing a layer, it ain\'t a strategy yet.', [
      ['ENTRY TRIGGER', 'Exact condition that says "now"'], ['EXIT — WIN + LOSS', 'Target and stop written at birth'], ['SIZE 0.5%', 'Same refined weight'], ['SHADOW RECORD', '50+ graded trades = the foundation']]),
    concept2: lv('flow', 'Born on paper, promoted on proof', 'Idea enters the nursery, grades in shadow, masters the bar, then — your tap — live. No skipping stages.', [
      ['IDEA', 'Cheap, unproven'], ['SHADOW', 'Paper record builds'], ['MASTERY BAR', '50+ trades, +R, controlled DD'], ['YOUR TAP', 'Live only after proof']]),
  },
  0: { // Cipher / Review — audit wheel + cipher people
    concept1: lv('cycle', 'The weekly audit wheel', 'Close the circle: what paid, what bled, what changes. Then the next cycle starts wiser.', [
      ['WHAT PAID?', 'best setup'], ['WHAT BLED?', 'worst leak'], ['GUARD IT', 'destroy the leak'], ['ONE CHANGE', 'single adjustment'], ['NEW CYCLE', 'wiser start']], 'CIPHER'),
    concept2: lv('network', 'Build in the cipher', 'Two are better than one. Review with people who sharpen you — a threefold cord is not quickly broken.', [
      ['YOU', 'receipts open'], ['ACCOUNTABILITY', 'checks your plan'], ['MENTOR LESSON', 'Word + Mathematics'], ['COMMUNITY', 'shares the lesson']], 'CIPHER'),
  },
};

/** Rotation order: 1 Knowledge → 9 Born → 0 Cipher → back to 1. */
export const CAROUSEL_ROTATION = [1, 2, 3, 4, 5, 6, 7, 8, 9, 0];

/** Next lesson after yesterday's published lesson number. Unknown or
 *  missing yesterday starts the cycle at Lesson 1 Knowledge. */
export function nextCarouselLesson(prevLessonNumber: number | null | undefined): LessonTemplate {
  const idx = prevLessonNumber == null ? -1 : CAROUSEL_ROTATION.indexOf(prevLessonNumber);
  const next = CAROUSEL_ROTATION[(idx + 1) % CAROUSEL_ROTATION.length];
  return CAROUSEL_LESSONS.find((l) => l.lessonNumber === next) ?? CAROUSEL_LESSONS[0];
}

const fmtUsd = (v: number | null): string | null => {
  if (v == null || !Number.isFinite(v) || v <= 0) return null;
  return v >= 1000 ? `$${Math.round(v).toLocaleString('en-US')}` : `$${v.toFixed(v >= 100 ? 0 : 2)}`;
};

const fgLabel = (v: number): string =>
  v <= 24 ? 'Extreme fear' : v <= 44 ? 'Fear' : v <= 55 ? 'Neutral' : v <= 74 ? 'Greed' : 'Extreme greed';

/** Build today's deck from a lesson template + live data. Pure: same
 *  inputs, same deck. Missing feeds degrade to honest copy. */
export function buildAutoDeck(date: string, lesson: LessonTemplate, live: CarouselLiveData): DailyCarousel {
  const K = `VEDD / LESSON ${lesson.lessonNumber} — ${lesson.principle.toUpperCase()}`;
  const btc = fmtUsd(live.tape.BTC), eth = fmtUsd(live.tape.ETH), sol = fmtUsd(live.tape.SOL);
  const fg = live.fearGreed;
  const fgText = fg ? `${fg.label.toLowerCase()} (${fg.value})` : null;
  const tapeText = [btc && `BTC ~${btc}`, eth && `ETH ~${eth}`, sol && `SOL ~${sol}`].filter(Boolean).join(', ');
  const eventText = live.highImpactEvents && live.highImpactEvents.length
    ? ` On the calendar: ${live.highImpactEvents.slice(0, 2).join('; ')}.`
    : '';
  const moodText = live.headlineMood ? ` Headlines lean ${live.headlineMood}.` : '';

  const hook = fg && btc
    ? `BTC near ${btc} with Fear & Greed at ${fg.value} — ${fg.label.toLowerCase()}.${eventText} ${lesson.hookTie}`
    : btc
      ? `BTC near ${btc} today; the sentiment feed is down, so no Fear & Greed number gets invented.${eventText} ${lesson.hookTie}`
      : `The market tape feed is down right now — no prices get invented here.${eventText} ${lesson.hookTie}`;

  const sentimentSummary = fg
    ? `${tapeText ? `${tapeText} — ` : ''}Fear & Greed ${fg.value}, ${fg.label.toLowerCase()}.${moodText}`
    : 'Sentiment feed is down right now — the deck says so instead of inventing a number. The lesson still stands.';

  const g = live.gradesToday;
  const o = live.openCounts;
  const openTotal = o ? o.kalshiShadow + o.cryptoPaper + o.fxPaper : null;
  const signalsNote = 'Shadow/paper signals the brains are watching — not live trades to copy.';
  const gradedLine = g
    ? { value: `${g.total} setups graded`, label: `VEDD brains scored ${g.kalshi} Kalshi + ${g.sol} Sol${g.fx ? ` + ${g.fx} FX` : ''}${g.crypto ? ` + ${g.crypto} crypto` : ''} setups on paper/shadow today` }
    : { value: 'Grading feed down', label: 'The brain-grade count could not be read — no number invented. Brains still grade on paper/shadow.' };
  const openLine = o && openTotal != null
    ? { value: `${openTotal} open`, label: openTotal === 0
        ? 'No paper/shadow position open right now — watching BTC, ETH, SOL, GOLD. Patience is a position.'
        : `Open on paper/shadow: ${o.kalshiShadow} Kalshi shadow, ${o.cryptoPaper} crypto paper, ${o.fxPaper} FX paper.` }
    : { value: 'Open count unread', label: 'Open paper/shadow positions could not be read right now — nothing invented.' };

  // Chart example: illustrative path anchored to the real BTC price
  // when available (labeled approximate example, not a signal); a
  // unitless shape when the tape is down, labeled as such.
  const price = live.tape.BTC && live.tape.BTC > 0 ? live.tape.BTC : 100;
  const shape = [1.023, 1.020, 1.015, 1.018, 1.012, 1.007, 1.002, 0.997, 0.993, 0.996,
    0.989, 0.985, 0.982, 0.984, 0.981, 0.986, 0.991, 0.995, 0.993, 0.998, 1.001, 0.999, 1.0];
  const closes = shape.map((m) => Math.round(price * m));
  const resistance = Math.round(price * 1.015);
  const support = Math.round(price * 0.978);
  const riskLine = Math.round(price * 0.970);

  const statCards: { value: string; label: string }[] = [];
  if (btc) statCards.push({ value: `~${btc}`, label: 'BTC right now (live tape)' });
  if (fg) statCards.push({ value: `${fg.value} — ${fg.label}`, label: 'Fear & Greed today' });
  if (g) statCards.push({ value: `${g.total} graded`, label: 'Setups the brains scored today (paper/shadow)' });
  if (!statCards.length) statCards.push({ value: 'Feeds down', label: 'Live tape + sentiment unavailable — no numbers invented' });

  const slides: CarouselSlide[] = [
    { type: 'cover', kicker: K, title: lesson.coverTitle, body: lesson.coverBody, payload: { highlight: lesson.highlight } },
    {
      type: 'word', kicker: K, title: `Today's Word: ${lesson.word.toLowerCase()}.`, body: lesson.wordBody,
      payload: { scriptWord: `${lesson.word.toLowerCase()}.`, cardTitle: lesson.cardTitle, cardBody: lesson.cardBody },
    },
    { type: 'concept-diagram', kicker: K, title: lesson.concept1.title, body: lesson.concept1.body,
      payload: CAROUSEL_LESSON_VISUALS[lesson.lessonNumber]?.concept1 ?? lesson.concept1.payload },
    {
      type: 'concept-diagram', kicker: K, title: lesson.dials.title, body: lesson.dials.body,
      payload: CAROUSEL_LESSON_VISUALS[lesson.lessonNumber]?.concept2
        ? { ...CAROUSEL_LESSON_VISUALS[lesson.lessonNumber].concept2,
            lockTitle: lesson.dials.lockTitle, lockBody: lesson.dials.lockBody, closing: lesson.dials.closing }
        : {
            variant: 'dials', dials: lesson.dials.dials,
            lockTitle: lesson.dials.lockTitle, lockBody: lesson.dials.lockBody, closing: lesson.dials.closing,
          },
    },
    {
      type: 'stat-cards', kicker: K,
      title: fg ? `Sentiment check: ${fg.label.toLowerCase()}.` : 'Today\'s tape, honestly.',
      body: `${hook}`,
      payload: { stats: statCards.slice(0, 3), cardTitle: lesson.hookTie },
    },
    {
      type: 'sentiment-gauge', kicker: K,
      title: fg ? `Today's sentiment: ${fg.label.toLowerCase()}.` : 'Today\'s sentiment: feed down.',
      body: sentimentSummary,
      payload: {
        label: fg ? fg.label : 'Feed down',
        needlePct: fg ? fg.value : 50,
        signals: [gradedLine, openLine],
        caption: `${signalsNote}${live.crashFlag ? ' Crash flag is up on the brief — extra caution, smaller size, wider patience.' : ''}`,
      },
    },
    {
      type: 'chart-levels', kicker: K, title: 'The lesson on a chart.',
      body: `Floor, ceiling, risk line — marked before any entry. Size it so being wrong only costs 0.5% of the account.`,
      payload: {
        symbol: 'BTC', closes,
        top: Math.round(price * 1.03), bottom: Math.round(price * 0.96),
        resistance, support, riskLine, price: Math.round(price),
        priceLabel: btc ? `BTC ~${btc}` : 'BTC (tape down — shape only)',
        priceNote: btc ? 'live tape anchor' : 'illustrative shape',
        scriptNote: 'mark it calm. honor it loud.',
        caption: 'Example illustration, approximate levels — not a live signal. Support = floor buyers defended. Resistance = ceiling sellers defended. Your risk line sits under support: if the floor breaks, the idea is wrong and the stop says so before hope does.',
      },
    },
    {
      type: 'concept-diagram', kicker: K, title: lesson.contrast.title, body: '',
      payload: CAROUSEL_LESSON_VISUALS[lesson.lessonNumber]?.contrast
        ? { ...CAROUSEL_LESSON_VISUALS[lesson.lessonNumber].contrast,
            cardTitle: lesson.contrast.cardTitle, cardBody: lesson.contrast.cardBody }
        : {
            variant: 'contrast-paths', caption: lesson.contrast.caption, labels: lesson.contrast.labels,
            cardTitle: lesson.contrast.cardTitle, cardBody: lesson.contrast.cardBody,
          },
    },
    {
      type: 'scripture-cta', kicker: K,
      title: lesson.scripture.replace(/^[^—]+—\s*/, ''),
      body: lesson.ctaBody,
      payload: { reference: lesson.scriptureRef, cta: 'START FREE AT VEDDBUILD.XYZ →', href: '/ambassador-training' },
    },
  ];

  return {
    date, lessonNumber: lesson.lessonNumber, word: lesson.word, principle: lesson.principle,
    scripture: lesson.scripture, hook,
    sentiment: {
      label: fg ? fg.label : 'Feed down',
      needlePct: fg ? fg.value : 50,
      fearGreed: fg?.value ?? null,
      summary: sentimentSummary,
      gatheredAt: live.gatheredAt,
      autoGenerated: true,
    },
    signals: {
      mode: 'shadow/paper',
      graded: g?.total ?? null,
      kalshiGraded: g?.kalshi ?? null,
      solGraded: g?.sol ?? null,
      fxGraded: g?.fx ?? null,
      cryptoGraded: g?.crypto ?? null,
      open: openTotal,
      openCounts: o,
      watching: ['BTC', 'ETH', 'SOL', 'GOLD'],
      note: signalsNote,
      autoGenerated: true,
    },
    slides, status: 'published',
  };
}
