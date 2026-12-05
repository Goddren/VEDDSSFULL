/**
 * check-vault-lessons.ts — Vault Daily Lessons wiring (Dec 5, 2026).
 *
 * Proves: the manifest is complete and in curriculum order; rotation by
 * Path Day wraps correctly on both tracks; every media file the manifest
 * names exists (non-empty) in the staged bundle; the two lesson actions
 * are priced in TOKEN_REWARDS and wired into the right Path pillars; the
 * reward-config rows are upserted at boot (and seeded for fresh installs);
 * the endpoints, kill switch, media mount, and the Vault Home section all
 * exist; sw is bumped past vedd-v316.
 *
 * Bundle dir: LESSON_BUNDLE_DIR env, default the workspace staging dir.
 * Run: npx tsx scripts/check-vault-lessons.ts
 */
import * as fs from 'fs';
import * as path from 'path';
import { CORE_LESSONS, MARKETING_LESSONS, lessonForPathDay } from '../shared/lesson-videos';
import { TOKEN_REWARDS, PATH_PILLARS } from '../shared/token-rewards';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
}
const read = (p: string) => fs.readFileSync(p, 'utf8'); // run from repo root, like the other check scripts

console.log('── manifest ──');
check('10 core lessons', CORE_LESSONS.length === 10);
check('core order is 1..9 then 0', CORE_LESSONS.map(l => l.id).join(',') ===
  'core-1,core-2,core-3,core-4,core-5,core-6,core-7,core-8,core-9,core-0');
check('9 marketing lessons', MARKETING_LESSONS.length === 9);
check('every lesson has 5 cards', [...CORE_LESSONS, ...MARKETING_LESSONS].every(l => l.cards.length === 5));
check('every video URL is under /lesson-media/', [...CORE_LESSONS, ...MARKETING_LESSONS]
  .every(l => l.videoUrl.startsWith('/lesson-media/') && l.cards.every(c => c.startsWith('/lesson-media/'))));

console.log('── rotation ──');
check('Path Day 1 → Lesson 1 + Marketing 1',
  lessonForPathDay(CORE_LESSONS, 1).id === 'core-1' && lessonForPathDay(MARKETING_LESSONS, 1).id === 'marketing-1');
check('Path Day 10 → Cipher', lessonForPathDay(CORE_LESSONS, 10).id === 'core-0');
check('Path Day 11 wraps to Lesson 1', lessonForPathDay(CORE_LESSONS, 11).id === 'core-1');
check('Path Day 10 wraps marketing to M1', lessonForPathDay(MARKETING_LESSONS, 10).id === 'marketing-1');
check('Path Day 0 clamps to Day 1', lessonForPathDay(CORE_LESSONS, 0).id === 'core-1');

console.log('── media bundle ──');
const bundleRoot = process.env.LESSON_BUNDLE_DIR || '/home/hatch/workspace/lesson-videos/media-bundle';
let allExist = true, totalBytes = 0;
for (const l of [...CORE_LESSONS, ...MARKETING_LESSONS]) {
  for (const url of [l.videoUrl, ...l.cards]) {
    const fp = path.join(bundleRoot, url.replace('/lesson-media/', ''));
    if (!fs.existsSync(fp) || fs.statSync(fp).size === 0) { allExist = false; console.log(`    missing: ${url}`); }
    else totalBytes += fs.statSync(fp).size;
  }
}
check('all 114 manifest files exist non-empty in the bundle', allExist);
check('bundle is phone-sized (< 80 MB)', totalBytes < 80 * 1e6, `${(totalBytes / 1e6).toFixed(1)} MB`);

console.log('── economy wiring ──');
check('lesson_video_core priced 50', (TOKEN_REWARDS as any).lesson_video_core === 50);
check('lesson_video_marketing priced 50', (TOKEN_REWARDS as any).lesson_video_marketing === 50);
const pillar = (id: string) => PATH_PILLARS.find(p => p.id === id) as any;
check('core lesson checks Word', pillar('word').actions.includes('lesson_video_core'));
check('core lesson checks Learn', pillar('learn').actions.includes('lesson_video_core'));
check('marketing lesson checks Move', pillar('move').actions.includes('lesson_video_marketing'));
check('Watch/Prove untouched by lesson actions',
  !pillar('watch').actions.includes('lesson_video_core') && !pillar('prove').actions.includes('lesson_video_marketing'));

console.log('── server ──');
const idx = read('server/index.ts');
check('boot upsert has lesson_video_core row', idx.includes("('lesson_video_core',      50,  1.0, 1,"));
check('boot upsert has lesson_video_marketing row', idx.includes("('lesson_video_marketing', 50,  1.0, 1,"));
check('/lesson-media static mount with env dir', idx.includes("app.use('/lesson-media'") && idx.includes('LESSON_MEDIA_DIR'));
const seed = read('server/seed.ts');
check('seed list has both lesson configs', seed.includes("actionType: 'lesson_video_core'") && seed.includes("actionType: 'lesson_video_marketing'"));
const routes = read('server/routes/vedd-token.ts');
check('GET /daily-lessons exists', routes.includes("router.get('/daily-lessons'"));
check('POST /lesson-complete exists', routes.includes("router.post('/lesson-complete'"));
check('completion pays via enqueueReward (same economy)', routes.includes("veddTokenService.enqueueReward(userId, actionType)"));
check('kill switch VAULT_LESSONS honored', routes.includes("process.env.VAULT_LESSONS === 'off'"));
check('rotation comes from the shared manifest', routes.includes("lessonForPathDay(CORE_LESSONS, pathDay)") && routes.includes("lessonForPathDay(MARKETING_LESSONS, pathDay)"));

console.log('── client ──');
const page = read('client/src/pages/vault-home.tsx');
check('Today\'s Lessons section renders', page.includes("Today's Lessons — Path Day"));
check('daily-lessons query wired', page.includes('"/api/vedd/daily-lessons"'));
check('lesson-complete mutation wired', page.includes('"/api/vedd/lesson-complete"'));
check('video element uses manifest URLs', page.includes('src={lesson.videoUrl}') && page.includes('poster={lesson.cards[0]}'));
check('mission labels exist for both actions', page.includes('lesson_video_core: "Watch today\'s core lesson video"'));
const sw = read('client/public/sw.js');
const swMatch = sw.match(/vedd-v(\d+)/);
check('sw bumped past v316', !!swMatch && Number(swMatch[1]) >= 317, swMatch?.[0]);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
