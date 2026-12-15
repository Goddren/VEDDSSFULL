// ── Vault Daily Lessons (Dec 5, 2026) ──────────────────────────────────────
// The narrated lesson videos + explainer cards that live inside Vault
// Home's VEDDED Path. Two tracks, both built from material that already
// existed (the 10 core lessons of the education library; the Ambassador
// Training marketing modules + the guerrilla playbook):
//   • core      — one per Supreme Mathematics number, dual-backed by its
//                 KJV verse. Watching today's core lesson is the day's
//                 Word AND Learn act (it teaches the Word and the concept
//                 in one sitting — the library dual-files them too).
//   • marketing — the guerrilla / social-media strategy track. Watching
//                 today's marketing lesson is the day's Move act.
// Rotation is by Path Day: Path Day N shows lesson ((N-1) mod len), so a
// member's tunnel serves the curriculum in order as they show up.
// Media files are served from /lesson-media/ (LESSON_MEDIA_DIR on the
// host, default /opt/vedd-media) — they are NOT committed to the repo.
// Kill switch: VAULT_LESSONS=off.

export interface VaultLesson {
  id: string;
  label: string;        // "Lesson 1" / "Marketing 3"
  title: string;        // "Knowledge" / "Build the Community"
  word: string;         // core: the trading word; marketing: the backing principle
  detail: string;       // core: verse reference; marketing: backing line
  videoUrl: string;
  cards: string[];      // the 5 explainer cards, card1 is the poster
}

function coreLesson(num: string, slug: string, title: string, word: string, verse: string): VaultLesson {
  const nn = num.padStart(2, '0');
  return {
    id: `core-${num}`,
    label: `Lesson ${num}`,
    title,
    word,
    detail: verse,
    videoUrl: `/lesson-media/core/vedd-lesson-${nn}-${slug}.mp4`,
    cards: [1, 2, 3, 4, 5].map(i => `/lesson-media/core/cards-${nn}/card${i}.png`),
  };
}

export const CORE_LESSONS: VaultLesson[] = [
  coreLesson('1', 'knowledge', 'Knowledge', 'Chart', 'Hosea 4:6'),
  coreLesson('2', 'wisdom', 'Wisdom', 'Risk rule', 'Proverbs 4:7'),
  coreLesson('3', 'understanding', 'Understanding', 'Trade journal', 'Proverbs 16:22'),
  coreLesson('4', 'freedom', 'Culture / Freedom', 'Routine', 'John 8:32'),
  coreLesson('5', 'power', 'Power / Refinement', 'Position size', 'Luke 14:28'),
  coreLesson('6', 'equality', 'Equality', 'Revenge trade', 'Proverbs 11:1'),
  coreLesson('7', 'god', 'God', 'Self-mastery', 'Psalm 82:6'),
  coreLesson('8', 'build-destroy', 'Build / Destroy', 'Guard', 'Ecclesiastes 3:3'),
  coreLesson('9', 'born', 'Born', 'Strategy', 'Proverbs 21:5'),
  coreLesson('0', 'cipher', 'Cipher', 'Review', 'Ecclesiastes 4:9'),
];

function marketingLesson(n: number, slug: string, title: string, backing: string, detail: string): VaultLesson {
  return {
    id: `marketing-${n}`,
    label: `Marketing ${n}`,
    title,
    word: backing,
    detail,
    videoUrl: `/lesson-media/marketing/vedd-marketing-m${n}-${slug}.mp4`,
    cards: [1, 2, 3, 4, 5].map(i => `/lesson-media/marketing/cards-m${n}/card${i}.png`),
  };
}

export const MARKETING_LESSONS: VaultLesson[] = [
  marketingLesson(1, 'drop-real-content', 'Drop Real Content', 'Knowledge', 'Backing: Knowledge — Hosea 4:6'),
  marketingLesson(2, 'show-up-live', 'Show Up Live', 'Wisdom', 'Backing: Wisdom — Proverbs 4:7'),
  marketingLesson(3, 'build-the-community', 'Build the Community', 'Cipher', 'Backing: Cipher — Ecclesiastes 4:9'),
  marketingLesson(4, 'represent-the-brand-right', 'Represent the Brand Right', 'Equality', 'Backing: Equality — Proverbs 11:1'),
  marketingLesson(5, 'grow-the-bag', 'Grow the Bag', 'Born', 'Backing: Born — Proverbs 21:5'),
  marketingLesson(6, 'know-your-niche', 'Know Your Niche', 'Guerrilla rule 1', 'Everything is aimed — nothing generic'),
  marketingLesson(7, 'ride-the-current-event', 'Ride the Current Event', 'Guerrilla rule 2', "Today's content hooks to something alive today"),
  marketingLesson(8, 'teach-dont-sell', "Teach, Don't Sell", 'Guerrilla rule 3', 'The education is the marketing — value first'),
  marketingLesson(9, 'warm-outreach-tactics', 'Warm Outreach Tactics', 'Guerrilla rule 4', 'Warm only — raised hands first, never cold blasts'),
];

// ── Business track (Dec 6, 2026) ───────────────────────────────────────────
// "AI for Business Owners" — the Workforce Academy course (course 14) Chris
// teaches to local small-business owners, and the workshop backbone for the
// OpenWorks / Grow with Google / Anthropic trainer programs. Four lessons,
// one per course session; each lesson's video + cards are embedded in the
// Academy lesson player. Media served from /lesson-media/ like the other
// tracks — NOT committed to the repo.

function businessLesson(n: number, slug: string, title: string, hook: string, detail: string): VaultLesson {
  const nn = String(n).padStart(2, '0');
  return {
    id: `business-${n}`,
    label: `Business ${n}`,
    title,
    word: hook,
    detail,
    videoUrl: `/lesson-media/business/vedd-business-${nn}-${slug}.mp4`,
    cards: [1, 2, 3, 4, 5].map(i => `/lesson-media/business/cards-${nn}/card${i}.png`),
  };
}

export const BUSINESS_LESSONS: VaultLesson[] = [
  businessLesson(1, 'new-hire', 'AI Is a New Hire', 'The frame', 'Train it once on your business — then it works like staff'),
  businessLesson(2, 'messages-marketing', 'The Message Pile & Marketing in One Sitting', 'The daily hours', 'A day of messages in minutes; a month of marketing in one sitting'),
  businessLesson(3, 'money-paperwork', 'Money & Paperwork', 'The invisible hours', 'Invoices, billing errors, price checks — the paperwork that eats the week'),
  businessLesson(4, 'growth-30-day', 'Customers, Growth & Your 30-Day Plan', 'The plan', 'Three tasks, one per week — then count the hours you got back'),
  businessLesson(5, 'credit-stewardship', 'Stewardship of AI Credits', 'The budget', 'Cap it, reserve it for the money hours, degrade to rules — never let the meter run the shop'),
];

/** The lesson a Path Day is served from a track (1-based Path Days). */
export function lessonForPathDay(track: VaultLesson[], pathDay: number): VaultLesson {
  const idx = ((Math.max(1, pathDay) - 1) % track.length + track.length) % track.length;
  return track[idx];
}
