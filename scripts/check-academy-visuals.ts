/**
 * check-academy-visuals.ts — Workforce Academy explainer visuals (Dec 6, 2026).
 *
 * Proves: the visuals manifest covers courses 1–13 (course 14 excluded —
 * it carries its own video media); the URL scheme is stable; the lesson
 * player falls back to the 3-card set when a lesson has no media of its
 * own and renders the video only when one exists; every produced card
 * file exists (non-empty) in the production folders; sw is vedd-v327.
 *
 * Media dir: ACADEMY_MEDIA_DIR env, default ~/workspace/lesson-videos/academy-visuals.
 * Run: npx tsx scripts/check-academy-visuals.ts
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ACADEMY_VISUAL_COURSES, ACADEMY_DARK_STYLE_COURSES, academyCardsFor } from '../shared/academy-visuals';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
}
const read = (p: string) => fs.readFileSync(p, 'utf8');

console.log('── manifest ──');
check('covers courses 1..13', ACADEMY_VISUAL_COURSES.join(',') === '1,2,3,4,5,6,7,8,9,10,11,12,13');
check('dark style is the trading set', ACADEMY_DARK_STYLE_COURSES.join(',') === '3,5,9,13');
check('course 14 not covered', academyCardsFor(14, 1) === undefined);
const sample = academyCardsFor(3, 2)!;
check('URL scheme', sample.join('|') ===
  '/lesson-media/academy/course-3/lesson-2/card1.png|/lesson-media/academy/course-3/lesson-2/card2.png|/lesson-media/academy/course-3/lesson-2/card3.png');

console.log('── academy page ──');
const page = read('client/src/pages/workforce-academy.tsx');
check('imports academyCardsFor', page.includes('import { academyCardsFor, academyAudioFor } from "@shared/academy-visuals";'));
check('player falls back to card set', page.includes('const lessonVisuals = lesson.media ??'));
check('video renders only when present', page.includes('{lessonVisuals.videoUrl && ('));
check('image-only caption present', page.includes('The lesson in pictures: the concept, a real example, and the rule to remember.'));

console.log('── tap-to-full-screen lightbox ──');
const lightboxComp = read('client/src/components/zoomable-cards.tsx');
check('ZoomableCards component exists', lightboxComp.includes('export function ZoomableCards'));
check('lightbox is a full-screen overlay', lightboxComp.includes('fixed inset-0') && lightboxComp.includes('object-contain'));
check('lightbox closes and steps through the set', lightboxComp.includes('onClick={close}') && lightboxComp.includes('step(1)') && lightboxComp.includes('step(-1)'));
check('academy page uses ZoomableCards', page.includes('<ZoomableCards cards='));
check('academy page captions the tap', page.includes('Tap any card to see it full screen.'));

console.log('── sw ──');
check('sw bumped to vedd-v327', read('client/public/sw.js').includes("const CACHE_VERSION = 'vedd-v327';"));

console.log('── produced media ──');
const LESSON_COUNTS: Record<number, number> = { 1: 8, 2: 7, 3: 7, 4: 6, 5: 8, 6: 7, 7: 7, 8: 8, 9: 9, 10: 8, 11: 7, 12: 8, 13: 5 };
const mediaRoot = process.env.ACADEMY_MEDIA_DIR || path.join(os.homedir(), 'workspace/lesson-videos/academy-visuals');
let expected = 0;
for (const [cidStr, count] of Object.entries(LESSON_COUNTS)) {
  const cid = Number(cidStr);
  for (let n = 1; n <= count; n++) {
    for (let c = 1; c <= 3; c++) {
      expected++;
      const f = path.join(mediaRoot, `course-${cid}`, `lesson-${n}`, `card${c}.png`);
      check(`course ${cid} lesson ${n} card${c}`, fs.existsSync(f) && fs.statSync(f).size > 10_000, f);
    }
  }
}
check(`expected card total is 285`, expected === 285, String(expected));

console.log(`\ncheck-academy-visuals: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
