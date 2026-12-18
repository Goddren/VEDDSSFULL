// check-audio-holes.ts — Dec 17, 2026 audio-hole fix guards.
import { readFileSync } from 'fs';
import { COURSE14_NARRATION } from '../shared/course14-narration';
import { academyAudioFor } from '../shared/academy-visuals';
import { safeDisplayName } from '../shared/display-name';
let pass=0,fail=0;
const check=(n:string,c:boolean)=>{c?pass++:fail++;console.log(`${c?'PASS':'FAIL'} ${n}`)};
for(let i=1;i<=5;i++){
  check(`course14 L${i} narration text >250 words`, (COURSE14_NARRATION[i]?.split(/\s+/).length??0)>250);
  check(`course14 L${i} audio endpoint`, academyAudioFor(14,i)===`/api/academy/course-14/lesson-${i}/narration`);
}
check('L5 complete text >600 words (199wpm file was fast, not truncated)', COURSE14_NARRATION[5].split(/\s+/).length>600);
check('academy other course static', academyAudioFor(3,2)==='/lesson-media/audio/academy/course-3/lesson-2.mp3');
check('email username masked', safeDisplayName('donchismkos@gmail.com')==='do***');
check('full name preferred', safeDisplayName('x@y.com','Chris C')==='Chris C');
check('plain username kept', safeDisplayName('veddbuilder')==='veddbuilder');
const routes=readFileSync('server/routes.ts','utf8');
check('course14 narration route', routes.includes('/api/academy/course-14/lesson-:n/narration'));
check('devotional asset backfill on existing', routes.includes('ensureDevotionalAssets(today, existing[0])'));
check('hero never nulled on conflict', routes.includes('COALESCE(EXCLUDED.hero_image, devotionals.hero_image)'));
check('leaderboard auth+mask', routes.includes('safeDisplayName(r.username, r.full_name)'));
const drop=readFileSync('server/services/daily-training-drop.ts','utf8');
check('training drop narration prewarm', drop.includes('training-drop-${drop.date}') && drop.includes('drop.news.length'));
const academy=readFileSync('client/src/pages/workforce-academy.tsx','utf8');
check('course14 requireRecordedVoice (no robotic)', academy.includes('requireRecordedVoice={courseId === 14}'));
check('no stale static L5 audioUrl', !academy.includes('course-14/lesson-5.mp3'));
const sw=readFileSync('client/public/sw.js','utf8');
check('SW v393', sw.includes('vedd-v393'));
console.log(`\ncheck-audio-holes: ${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
