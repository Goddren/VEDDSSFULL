/**
 * check-ambassador-visuals.ts — Ambassador Training explainer visuals
 * (Dec 6, 2026).
 *
 * Proves: the visuals manifest lists exactly the 100 lesson ids that
 * exist in the training page's trainingModules data (parsed from the
 * page itself, so the two can never drift); the URL scheme is stable;
 * the lesson accordion renders the card strip when expanded; every
 * produced card file exists (non-empty) in the production folders;
 * sw is vedd-v327.
 *
 * Media dir: AMBASSADOR_MEDIA_DIR env, default ~/workspace/lesson-videos/ambassador-visuals.
 * Run: npx tsx scripts/check-ambassador-visuals.ts
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { AMBASSADOR_VISUAL_LESSONS, ambassadorCardsFor } from '../shared/ambassador-visuals';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
}
const read = (p: string) => fs.readFileSync(p, 'utf8');

console.log('── manifest vs page data ──');
const page = read('client/src/pages/ambassador-training.tsx');
const start = page.indexOf('const trainingModules');
const block = page.slice(start, page.indexOf('];', start));
const pageLessonIds = [...block.matchAll(/\n      \{\n        id: '([^']+)'/g)].map(m => m[1]);
check('page has 100 training lessons', pageLessonIds.length === 100, String(pageLessonIds.length));
check('manifest has 100 lessons', AMBASSADOR_VISUAL_LESSONS.length === 100);
check('manifest ids match page ids exactly', AMBASSADOR_VISUAL_LESSONS.join(',') === pageLessonIds.join(','));
check('unknown lesson id returns undefined', ambassadorCardsFor('nope-99') === undefined);
check('URL scheme', (ambassadorCardsFor('intro-1') || []).join('|') ===
  '/lesson-media/ambassador/intro-1/card1.png|/lesson-media/ambassador/intro-1/card2.png|/lesson-media/ambassador/intro-1/card3.png');

console.log('── page wiring ──');
check('imports ambassadorCardsFor', page.includes("import { ambassadorCardsFor, ambassadorAudioFor } from '@shared/ambassador-visuals';"));
check('accordion computes lesson cards', page.includes('const lessonCards = ambassadorCardsFor(lesson.id);'));
check('strip renders when expanded', page.includes('{lessonCards && ('));
check('caption present', page.includes('The lesson in pictures: the concept, a real example, and the rule to remember.'));

console.log('── tap-to-full-screen lightbox ──');
const lightboxComp = read('client/src/components/zoomable-cards.tsx');
check('ZoomableCards component exists', lightboxComp.includes('export function ZoomableCards'));
check('lightbox is a full-screen overlay', lightboxComp.includes('fixed inset-0') && lightboxComp.includes('object-contain'));
check('lightbox closes and steps through the set', lightboxComp.includes('onClick={close}') && lightboxComp.includes('step(1)') && lightboxComp.includes('step(-1)'));
check('ambassador page uses ZoomableCards', page.includes('<ZoomableCards cards='));
check('ambassador page captions the tap', page.includes('Tap any card to see it full screen.'));

console.log('── sw ──');
check('sw bumped to vedd-v327', read('client/public/sw.js').includes("const CACHE_VERSION = 'vedd-v327';"));

console.log('── produced media ──');
const mediaRoot = process.env.AMBASSADOR_MEDIA_DIR || path.join(os.homedir(), 'workspace/lesson-videos/ambassador-visuals');
for (const id of AMBASSADOR_VISUAL_LESSONS) {
  for (let c = 1; c <= 3; c++) {
    const f = path.join(mediaRoot, id, `card${c}.png`);
    check(`${id} card${c}`, fs.existsSync(f) && fs.statSync(f).size > 10_000, f);
  }
}

console.log(`\ncheck-ambassador-visuals: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
