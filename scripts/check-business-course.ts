/**
 * check-business-course.ts — "AI for Business Owners" Workforce Academy
 * course (Dec 6, 2026).
 *
 * Proves: the business track manifest is complete (4 lessons, 5 cards
 * each, /lesson-media/business/ URLs); the Academy page carries course 14
 * in the catalog AND in LESSON_CONTENT with 4 lessons whose media comes
 * from the manifest; the lesson player renders the video + cards block;
 * the assessment exists; the produced media files exist (non-empty) in
 * the production folders; sw cache version is current.
 *
 * Media dir: BUSINESS_MEDIA_DIR env, default ~/workspace/lesson-videos/business-track.
 * Run: npx tsx scripts/check-business-course.ts
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { BUSINESS_LESSONS } from '../shared/lesson-videos';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
}
const read = (p: string) => fs.readFileSync(p, 'utf8');

console.log('── manifest ──');
check('4 business lessons', BUSINESS_LESSONS.length === 4);
check('ids in order', BUSINESS_LESSONS.map(l => l.id).join(',') === 'business-1,business-2,business-3,business-4');
for (const l of BUSINESS_LESSONS) {
  check(`${l.id} video URL shape`, /^\/lesson-media\/business\/vedd-business-\d{2}-[a-z0-9-]+\.mp4$/.test(l.videoUrl), l.videoUrl);
  check(`${l.id} has 5 cards`, l.cards.length === 5 && l.cards.every(c => /^\/lesson-media\/business\/cards-\d{2}\/card[1-5]\.png$/.test(c)));
}

console.log('── academy page ──');
const page = read('client/src/pages/workforce-academy.tsx');
check('imports BUSINESS_LESSONS', page.includes('import { BUSINESS_LESSONS } from "@shared/lesson-videos";'));
check('catalog has course 14', page.includes('{ id: 14, title: "AI for Business Owners"'));
check('catalog lessons count is 4', page.includes('lessons: 4, enrolled: 0'));
check('LESSON_CONTENT has course 14', /\n  14: \{/.test(page));
for (let i = 0; i < 4; i++) {
  check(`lesson ${i + 1} media wired from manifest`, page.includes(`media: { videoUrl: BUSINESS_LESSONS[${i}].videoUrl, cards: BUSINESS_LESSONS[${i}].cards }`));
}
check('Lesson type has optional media', page.includes('media?: { videoUrl?: string; cards: string[] };'));
check('player renders a video for lesson media', page.includes('src={lessonVisuals.videoUrl}'));
check('player renders the card strip', page.includes('lessonVisuals.cards'));
check('assessment cert title', page.includes('certTitle: "AI for Business Owners — VEDD Workforce Academy Certified"'));
check('assessment passing score 80', page.includes('passingScore: 80'));

console.log('── sw ──');
check('sw bumped (vedd-v366+)', /const CACHE_VERSION = 'vedd-v(3[6-9][0-9]|[4-9][0-9][0-9])';/.test(read('client/public/sw.js')));

console.log('── produced media ──');
const mediaRoot = process.env.BUSINESS_MEDIA_DIR || path.join(os.homedir(), 'workspace/lesson-videos/business-track');
BUSINESS_LESSONS.forEach((l, i) => {
  const dir = path.join(mediaRoot, `b${i + 1}`);
  const video = path.join(dir, path.basename(l.videoUrl));
  check(`b${i + 1} video exists non-empty`, fs.existsSync(video) && fs.statSync(video).size > 100_000, video);
  for (let c = 1; c <= 5; c++) {
    const card = path.join(dir, 'cards', `card${c}.png`);
    check(`b${i + 1} card${c} exists non-empty`, fs.existsSync(card) && fs.statSync(card).size > 10_000, card);
  }
});

console.log(`\ncheck-business-course: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
