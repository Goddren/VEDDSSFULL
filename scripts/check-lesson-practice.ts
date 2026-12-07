/**
 * check-lesson-practice.ts — the practice layer (Dec 6, 2026): every
 * lesson in Ambassador Training and the Workforce Academy carries a
 * hands-on action ("Do the work") and a 3-question test-out, so learners
 * do the work and prove they understand it well enough to teach it.
 *
 * Proves: the LessonPractice component (both parts, device persistence,
 * 3-of-3 pass rule, mastery state); both pages wire it; both manifests
 * cover EVERY lesson (100 ambassador ids parsed from the page itself;
 * 99 academy keys from the known course structure) with structurally
 * valid entries (3 questions × 4 choices, answer in range, explanation
 * present, 3–5 action steps, sane minutes, no duplicated quiz openers).
 *
 * Run: npx tsx scripts/check-lesson-practice.ts
 */
import * as fs from 'fs';
import { AMBASSADOR_PRACTICE } from '../shared/ambassador-practice';
import { ACADEMY_PRACTICE } from '../shared/academy-practice';
import { VAULT_PRACTICE } from '../shared/vault-practice';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
}
const read = (p: string) => fs.readFileSync(p, 'utf8');

function validateManifest(label: string, manifest: Record<string, any>, expectedKeys: string[]) {
  const keys = Object.keys(manifest);
  check(`${label}: full coverage (${expectedKeys.length})`, keys.length === expectedKeys.length, `${keys.length} keys`);
  const missing = expectedKeys.filter(k => !manifest[k]);
  check(`${label}: no lesson missing`, missing.length === 0, missing.slice(0, 5).join(','));
  let badStructure = 0, badQuiz = 0;
  const openers = new Set<string>();
  let dupOpeners = 0;
  for (const k of expectedKeys) {
    const p = manifest[k];
    if (!p) continue;
    if (!p.actionTitle || !Array.isArray(p.actionSteps) || p.actionSteps.length < 3 || p.actionSteps.length > 5 ||
        typeof p.actionMinutes !== 'number' || p.actionMinutes < 3 || p.actionMinutes > 30) badStructure++;
    if (!Array.isArray(p.quiz) || p.quiz.length !== 3) { badQuiz++; continue; }
    for (const q of p.quiz) {
      if (!q.q || !Array.isArray(q.choices) || q.choices.length !== 4 || typeof q.answer !== 'number' ||
          q.answer < 0 || q.answer > 3 || !q.why) badQuiz++;
    }
    if (openers.has(p.quiz[0].q)) dupOpeners++; else openers.add(p.quiz[0].q);
  }
  check(`${label}: every action structurally valid`, badStructure === 0, `${badStructure} bad`);
  check(`${label}: every quiz structurally valid`, badQuiz === 0, `${badQuiz} bad`);
  check(`${label}: no duplicated quiz openers`, dupOpeners === 0, `${dupOpeners} dup`);
}

console.log('── component ──');
const comp = read('client/src/components/lesson-practice.tsx');
check('component exists with LessonPractice export', comp.includes('export function LessonPractice'));
check('has the Do-the-work part', comp.includes('Do the work') && comp.includes('I did the work'));
check('has the Test-out part', comp.includes('Test out') && comp.includes('Check my answers'));
check('pass rule is all questions right', comp.includes('passed: entry.passed || score === practice.quiz.length'));
check('misses explain the answer', comp.includes('{q.why}'));
check('persists on device', comp.includes('localStorage') && comp.includes('vedd-practice-'));
check('mastery needs both parts', comp.includes('const mastered = entry.actionDone && entry.passed;'));

console.log('── ambassador ──');
const ambPage = read('client/src/pages/ambassador-training.tsx');
check('page imports the manifest + panel', ambPage.includes("from '@shared/ambassador-practice'") && ambPage.includes("from '@/components/lesson-practice'"));
check('page renders the panel per lesson', ambPage.includes('<LessonPractice') && ambPage.includes('practice={AMBASSADOR_PRACTICE[lesson.id]}'));
check('ambassador mastery label is Teach-ready', ambPage.includes('masteredLabel="Teach-ready"'));
const ambBlock = ambPage.slice(ambPage.indexOf('const trainingModules'));
const ambIds = [...ambBlock.matchAll(/\n      \{\n        id: '([^']+)'/g)].map(m => m[1]);
validateManifest('ambassador', AMBASSADOR_PRACTICE as any, [...new Set(ambIds)]);

console.log('── academy ──');
const acadPage = read('client/src/pages/workforce-academy.tsx');
check('page imports the manifest + panel', acadPage.includes('from "@shared/academy-practice"') && acadPage.includes('from "@/components/lesson-practice"'));
check('page renders the panel per lesson', acadPage.includes('<LessonPractice') && acadPage.includes('ACADEMY_PRACTICE[`${courseId}:${lesson.number}`]'));
const LESSON_COUNTS: Record<number, number> = { 1: 8, 2: 7, 3: 7, 4: 6, 5: 8, 6: 7, 7: 7, 8: 8, 9: 9, 10: 8, 11: 7, 12: 8, 13: 5, 14: 4 };
const acadKeys: string[] = [];
for (const [cid, count] of Object.entries(LESSON_COUNTS)) for (let n = 1; n <= count; n++) acadKeys.push(`${cid}:${n}`);
validateManifest('academy', ACADEMY_PRACTICE as any, acadKeys);

console.log('── vault daily lessons ──');
const vaultPage = read('client/src/pages/vault-home.tsx');
check('vault page imports the manifest + panel', vaultPage.includes('from "@shared/vault-practice"') && vaultPage.includes('from "@/components/lesson-practice"'));
check('vault page renders the panel per daily lesson', vaultPage.includes('practice={VAULT_PRACTICE[lesson.id]}') && vaultPage.includes('surface="vault"'));
const vaultKeys = ['core-1', 'core-2', 'core-3', 'core-4', 'core-5', 'core-6', 'core-7', 'core-8', 'core-9', 'core-0',
  'marketing-1', 'marketing-2', 'marketing-3', 'marketing-4', 'marketing-5', 'marketing-6', 'marketing-7', 'marketing-8', 'marketing-9'];
validateManifest('vault', VAULT_PRACTICE as any, vaultKeys);

console.log('── sw ──');
check('sw bumped to vedd-v328', read('client/public/sw.js').includes("const CACHE_VERSION = 'vedd-v328';"));

console.log(`\ncheck-lesson-practice: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
