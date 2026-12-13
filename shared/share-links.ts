// ── Share links + pre-approved share copy (Dec 12, 2026) ──────────────
// Chris: today's carousel and every lesson/teaching must be easy to
// share to social media, lessons with their audio. Pure builders shared
// by client (ShareButton), server (OG meta), and the check script.
// Copy rules: name the lesson/Word/Scripture, link veddbuild.xyz, carry
// the risk line, never promise profit.

export const SHARE_ORIGIN = 'https://veddbuild.xyz';
export const SHARE_RISK_LINE = 'Not financial advice. Trading involves risk — controls are seatbelts, not guarantees.';

export interface ShareDeckLike {
  date: string;
  lessonNumber: number;
  word: string;
  principle: string;
  scripture: string;
  hook: string;
  slides: { title: string }[];
}

export function carouselSharePath(date: string, slideIndex?: number): string {
  const base = `/carousel/${date}`;
  return slideIndex != null && slideIndex > 0 ? `${base}?slide=${slideIndex + 1}` : base;
}

export function carouselShareUrl(date: string, slideIndex?: number, origin = SHARE_ORIGIN): string {
  return `${origin}${carouselSharePath(date, slideIndex)}`;
}

/** Deck-level (or per-slide) pre-approved share text. */
export function carouselShareText(deck: ShareDeckLike, slideIndex?: number): string {
  const head = `Lesson ${deck.lessonNumber} — ${deck.principle}: the Word is "${deck.word.toLowerCase()}."`;
  const slide = slideIndex != null ? deck.slides[slideIndex] : undefined;
  const lines = slide
    ? [head, `Slide ${slideIndex! + 1}: ${slide.title}`, deck.scripture]
    : [head, deck.hook, deck.scripture];
  return [...lines, `Free daily lesson at ${SHARE_ORIGIN}`, SHARE_RISK_LINE].join('\n');
}

export type LessonSource = 'academy' | 'ambassador' | 'vault';

export function lessonSharePath(source: LessonSource, id: string, lessonNumber?: number): string {
  if (source === 'academy') return `/lesson/academy/${id}/${lessonNumber ?? 1}`;
  if (source === 'ambassador') return `/lesson/ambassador/${encodeURIComponent(id)}`;
  return `/lesson/vault/${encodeURIComponent(id)}`;
}

export function lessonShareUrl(source: LessonSource, id: string, lessonNumber?: number, origin = SHARE_ORIGIN): string {
  return `${origin}${lessonSharePath(source, id, lessonNumber)}`;
}

/** Existing Listen audio paths (same coverage as the visuals systems;
 *  files staged on the host under /lesson-media, never fabricated). */
export function lessonAudioPath(source: LessonSource, id: string, lessonNumber?: number): string | undefined {
  if (source === 'academy') {
    const courseId = Number(id);
    if (!Number.isInteger(courseId) || courseId < 1 || courseId > 13) return undefined;
    return `/lesson-media/audio/academy/course-${courseId}/lesson-${lessonNumber ?? 1}.mp3`;
  }
  if (source === 'ambassador') return `/lesson-media/audio/ambassador/${encodeURIComponent(id)}.mp3`;
  return undefined; // vault daily lessons carry narrated video, not an mp3
}

export function lessonShareText(title: string, context?: string): string {
  return [
    `VEDD lesson: ${title}`,
    ...(context ? [context] : []),
    `Listen free at ${SHARE_ORIGIN}`,
    SHARE_RISK_LINE,
  ].join('\n');
}

export interface ShareDevotionalLike {
  date: string;
  title: string;
  scripture: string;
  scriptureText?: string;
  tradingTieIn?: string;
}

export function devotionalSharePath(date: string): string {
  return `/devotional/${date}`;
}

export function devotionalShareUrl(date: string, origin = SHARE_ORIGIN): string {
  return `${origin}${devotionalSharePath(date)}`;
}

/** Existing Listen narration path (staged /lesson-media mp3, same
 *  pattern the devotional page's ListenButton already uses). */
export function devotionalAudioPath(date: string): string {
  return `/lesson-media/audio/devotional/${date}.mp3`;
}

/** Pre-approved devotional share text — Scripture backs the principle,
 *  never a profit promise; hashtags kept from the original share. */
export function devotionalShareText(d: ShareDevotionalLike): string {
  return [
    `📖 ${d.scripture}`,
    ...(d.scriptureText ? [`"${d.scriptureText}"`] : []),
    ...(d.tradingTieIn ? [`💹 Trading wisdom: ${d.tradingTieIn}`] : []),
    `Today's VEDD devotional, free at ${SHARE_ORIGIN}`,
    SHARE_RISK_LINE,
    '#VEDDDevotional #FaithAndTrades',
  ].join('\n');
}
