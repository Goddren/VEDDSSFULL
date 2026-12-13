/**
 * check-ambassador-vault-visuals.ts — subject-matched concept visuals for
 * every Ambassador Training + Vault daily lesson (Dec 13, 2026).
 * Run: npx tsx scripts/check-ambassador-vault-visuals.ts
 */
import * as fs from 'fs';
import { AMBASSADOR_LESSON_VISUALS, ambassadorLessonVisualFor } from '../shared/ambassador-lesson-visuals';
import { VAULT_LESSON_VISUALS, vaultLessonVisualFor } from '../shared/vault-lesson-visuals';
import { AMBASSADOR_VISUAL_LESSONS } from '../shared/ambassador-visuals';
import { CORE_LESSONS, MARKETING_LESSONS } from '../shared/lesson-videos';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
}
const read = (p: string) => fs.readFileSync(p, 'utf8');
const VALID = new Set(['flow','cycle','contrast','scale','funnel','timeline','anatomy','gauge','dials','guardrail','chart','split','layers','network']);

console.log('── Ambassador coverage ──');
let covered = 0;
for (const id of AMBASSADOR_VISUAL_LESSONS) {
  if (ambassadorLessonVisualFor(id)) covered++;
  check(`ambassador ${id} has visual`, !!ambassadorLessonVisualFor(id));
}
check('ambassador total 100', AMBASSADOR_VISUAL_LESSONS.length === 100, String(AMBASSADOR_VISUAL_LESSONS.length));
check('ambassador covered 100/100', covered === 100, `${covered}/100`);
check('ambassador no extra keys', Object.keys(AMBASSADOR_LESSON_VISUALS).length === 100,
  String(Object.keys(AMBASSADOR_LESSON_VISUALS).length));

console.log('── Vault coverage ──');
const vaultIds = [...CORE_LESSONS, ...MARKETING_LESSONS].map(l => l.id);
let vCovered = 0;
for (const id of vaultIds) {
  if (vaultLessonVisualFor(id)) vCovered++;
  check(`vault ${id} has visual`, !!vaultLessonVisualFor(id));
}
check('vault total 19', vaultIds.length === 19, String(vaultIds.length));
check('vault covered 19/19', vCovered === 19, `${vCovered}/19`);
check('vault no extra keys', Object.keys(VAULT_LESSON_VISUALS).length === 19,
  String(Object.keys(VAULT_LESSON_VISUALS).length));

console.log('── validity ──');
const types: Record<string, number> = {};
for (const [src, map] of [['amb', AMBASSADOR_LESSON_VISUALS], ['vault', VAULT_LESSON_VISUALS]] as const) {
  for (const [key, visual] of Object.entries(map)) {
    types[visual.type] = (types[visual.type] ?? 0) + 1;
    check(`${src} ${key} type valid`, VALID.has(visual.type), visual.type);
    check(`${src} ${key} heading+caption`, visual.heading.length > 8 && visual.caption.length > 30);
    check(`${src} ${key} items labeled`, visual.items.length >= 2 &&
      visual.items.every(i => i.label.length > 1 && i.note.length > 3));
    if (visual.type === 'split') {
      const sum = visual.items.reduce((s, i) => s + Number(i.value ?? 0), 0);
      check(`${src} ${key} split sums 100`, sum === 100, String(sum));
    }
    if (visual.type === 'contrast' || visual.type === 'scale') {
      check(`${src} ${key} two-sided`, visual.items.length === 2);
    }
    check(`${src} ${key} no profit promise`, !/(we|i) guarantee|guaranteed (profit|return|income)/i.test(visual.caption + visual.heading));
  }
}
check('diagram variety >= 12 types', Object.keys(types).length >= 12, JSON.stringify(types));
console.log('  types:', JSON.stringify(types));

console.log('── wiring ──');
const amb = read('client/src/pages/ambassador-training.tsx');
check('amb imports mapping', amb.includes('ambassadorLessonVisualFor'));
check('amb renders LessonVisualBlock', amb.includes('<LessonVisualBlock'));
check('amb visual above explainer cards', amb.indexOf('<LessonVisualBlock') < amb.indexOf('<ZoomableCards'));
check('amb listen/share/practice unchanged',
  amb.includes('<ListenButton') && amb.includes('<ShareButton') && amb.includes('AMBASSADOR_PRACTICE'));
const vault = read('client/src/pages/vault-home.tsx');
check('vault imports mapping', vault.includes('vaultLessonVisualFor'));
check('vault renders LessonVisualBlock', vault.includes('<LessonVisualBlock'));
check('vault visual above video/cards', vault.indexOf('<LessonVisualBlock') < vault.indexOf('lesson.cards.map'));
check('vault share/practice unchanged', vault.includes('<ShareButton') && vault.includes('VAULT_PRACTICE'));
check('sw vedd-v348', read('client/public/sw.js').includes("const CACHE_VERSION = 'vedd-v348';"));

console.log(`\ncheck-ambassador-vault-visuals: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
