// ── Academy Explainer Visuals (Dec 6, 2026) ────────────────────────────────
// Every lesson in the Workforce Academy's original 13 courses gets a
// 3-card explainer set for visual learners:
//   card 1 — THE CONCEPT (the idea, in plain words)
//   card 2 — THE EXAMPLE (a concrete incident / real-world case)
//   card 3 — THE RULE (why it matters / what to remember)
// Two style treatments, one brand family: cream classroom cards for the
// general courses, dark chart-style cards for the trading courses
// (3, 5, 9, 13). Course 14 (AI for Business Owners) carries its own
// video + cards via BUSINESS_LESSONS and is not covered here.
// Media served from /lesson-media/academy/ (staged on the host, not in git).

/** Courses covered by the explainer-card system (all except course 14). */
export const ACADEMY_VISUAL_COURSES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];

/** Trading-flavored courses rendered in the dark chart style. */
export const ACADEMY_DARK_STYLE_COURSES = [3, 5, 9, 13];

export function academyCardsFor(courseId: number, lessonNumber: number): string[] | undefined {
  if (!ACADEMY_VISUAL_COURSES.includes(courseId)) return undefined;
  return [1, 2, 3].map(
    i => `/lesson-media/academy/course-${courseId}/lesson-${lessonNumber}/card${i}.png`,
  );
}

/**
 * The lesson's pre-recorded narration in G's voice (same coverage as the
 * cards). Course 14 routes to the G-voice narration endpoint below.
 */
export function academyAudioFor(courseId: number, lessonNumber: number): string | undefined {
  // Course 14 (Dec 17, 2026): G-voice narration generated+cached server-side
  // from canonical text — lessons 1-4 had NO recorded file and Listen fell
  // back to robotic device speech. Never again: endpoint or honest error.
  if (courseId === 14) return `/api/academy/course-14/lesson-${lessonNumber}/narration`;
  if (!ACADEMY_VISUAL_COURSES.includes(courseId)) return undefined;
  return `/lesson-media/audio/academy/course-${courseId}/lesson-${lessonNumber}.mp3`;
}
