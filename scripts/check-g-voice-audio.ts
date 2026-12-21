// check-g-voice-audio.ts — Dec 20, 2026 G-voice cache-bust guards.
// Academy 1–13 + Ambassador intro lesson mp3s were regenerated in G voice
// in place (same URLs). Static audio carries a 7-day HTTP cache, so the SW
// must (a) bump version to drop old caches and (b) treat mp3 network-first
// with revalidation, or phones keep playing the old voice for a week.
import { readFileSync } from 'fs';
import { academyAudioFor } from '../shared/academy-visuals';
let pass=0,fail=0;
const check=(n:string,c:boolean)=>{c?pass++:fail++;console.log(`${c?'PASS':'FAIL'} ${n}`)};

const sw=readFileSync('client/public/sw.js','utf8');
check('SW v422', sw.includes("CACHE_VERSION = 'vedd-v422'"));
check('mp3 network-first block', sw.includes("url.pathname.endsWith('.mp3')"));
check('mp3 revalidates (no-cache)', sw.includes("fetch(request, { cache: 'no-cache' })"));
check('mp3 block before cache-first static', sw.indexOf("endsWith('.mp3')") < sw.indexOf('Other static assets'));

const academy=readFileSync('client/src/pages/workforce-academy.tsx','utf8');
check('academy lesson Listen requireRecordedVoice (no robotic)',
  academy.includes('academyAudioFor(courseId, lesson.number)} requireRecordedVoice'));
const ambassador=readFileSync('client/src/pages/ambassador-training.tsx','utf8');
check('ambassador lesson Listen requireRecordedVoice (no robotic)',
  ambassador.includes('ambassadorAudioFor(lesson.id)} requireRecordedVoice'));

check('academyAudioFor course 1 static mp3', academyAudioFor(1,1)==='/lesson-media/audio/academy/course-1/lesson-1.mp3');
check('academyAudioFor course 13 static mp3', academyAudioFor(13,5)==='/lesson-media/audio/academy/course-13/lesson-5.mp3');
check('academyAudioFor course 14 narration endpoint', academyAudioFor(14,1)==='/api/academy/course-14/lesson-1/narration');

console.log(`\ncheck-g-voice-audio: ${pass} passed, ${fail} failed`);
process.exit(fail?1:0);
