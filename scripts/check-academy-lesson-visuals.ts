/**
 * check-academy-lesson-visuals.ts — subject-matched concept visuals for
 * every Workforce Academy lesson (Dec 13, 2026).
 *
 * Proves: all 100 lessons across 14 courses map to a visual; diagram types
 * are valid; every visual carries heading/caption/labeled items; split
 * visuals sum to 100; chart visuals carry the example/not-a-signal label
 * in the component; the lesson player renders the visual above the
 * explainer cards; Listen/share/practice wiring untouched; sw vedd-v345.
 *
 * Run: npx tsx scripts/check-academy-lesson-visuals.ts
 */
import * as fs from 'fs';
import { ACADEMY_LESSON_VISUALS, academyLessonVisualFor } from '../shared/academy-lesson-visuals';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
}
const read = (p: string) => fs.readFileSync(p, 'utf8');

const LESSON_COUNTS: Record<number, number> = {
  1: 8, 2: 7, 3: 7, 4: 6, 5: 8, 6: 7, 7: 7, 8: 8, 9: 9, 10: 8, 11: 7, 12: 8, 13: 5, 14: 5,
};
const VALID_TYPES = new Set([
  'flow', 'cycle', 'contrast', 'scale', 'funnel', 'timeline', 'anatomy',
  'gauge', 'dials', 'guardrail', 'chart', 'split', 'layers', 'network',
]);

console.log('── coverage: every Academy lesson ──');
let total = 0, covered = 0;
for (const [cidStr, count] of Object.entries(LESSON_COUNTS)) {
  const cid = Number(cidStr);
  for (let n = 1; n <= count; n++) {
    total++;
    const visual = academyLessonVisualFor(cid, n);
    if (visual) covered++;
    check(`course ${cid} lesson ${n} has visual`, !!visual);
  }
}
check('total Academy lessons is 100', total === 100, String(total));
check('covered 100/100', covered === 100, `${covered}/${total}`);
check('no extra mapping keys', Object.keys(ACADEMY_LESSON_VISUALS).length === 100,
  String(Object.keys(ACADEMY_LESSON_VISUALS).length));

console.log('── visual validity ──');
const typeCounts: Record<string, number> = {};
for (const [key, visual] of Object.entries(ACADEMY_LESSON_VISUALS)) {
  typeCounts[visual.type] = (typeCounts[visual.type] ?? 0) + 1;
  check(`${key} type valid`, VALID_TYPES.has(visual.type), visual.type);
  check(`${key} heading+caption`, visual.heading.length > 8 && visual.caption.length > 30);
  check(`${key} items labeled`, visual.items.length >= 2 &&
    visual.items.every(i => i.label.length > 1 && i.note.length > 3));
  if (visual.type === 'split') {
    const sum = visual.items.reduce((s, i) => s + Number(i.value ?? 0), 0);
    check(`${key} split sums to 100`, sum === 100, String(sum));
  }
  if (visual.type === 'contrast' || visual.type === 'scale') {
    check(`${key} two-sided`, visual.items.length === 2);
  }
}
check('diagram variety >= 12 types used', Object.keys(typeCounts).length >= 12,
  JSON.stringify(typeCounts));
console.log('  types:', JSON.stringify(typeCounts));

console.log('── component + wiring ──');
const comp = read('client/src/components/lesson-visual.tsx');
for (const t of VALID_TYPES) {
  check(`renderer case ${t}`, comp.includes(`case "${t}"`));
}
check('chart labeled example not-a-signal',
  comp.includes('Example illustration, approximate levels — not a live signal.'));
check('tap-to-fullscreen', comp.includes('fixed inset-0') && comp.includes('setOpen(true)'));
check('locked style cream/red', comp.includes('#FFF9EF') && comp.includes('#E63B32'));

const page = read('client/src/pages/workforce-academy.tsx');
check('page imports visual mapping', page.includes('academyLessonVisualFor'));
check('page renders LessonVisualBlock', page.includes('<LessonVisualBlock'));
check('visual above explainer cards',
  page.indexOf('<LessonVisualBlock') < page.indexOf('<ZoomableCards'));
check('listen unchanged', page.includes('<ListenButton'));
check('share unchanged', page.includes('<ShareButton'));
check('practice unchanged', page.includes('<LessonPractice'));

console.log('── sw ──');
check('sw bumped to vedd-v345', read('client/public/sw.js').includes("const CACHE_VERSION = 'vedd-v345';"));

console.log(`\ncheck-academy-lesson-visuals: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
