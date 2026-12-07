/**
 * check-listen-option.ts — the universal Listen option (Dec 6, 2026).
 *
 * Proves: the ListenButton component exists and uses the browser speech
 * synthesis with the safeguards that make it reliable (unsupported
 * browsers render nothing, text is chunked into sentence-sized
 * utterances, emoji/symbols are stripped before speaking, starting one
 * Listen stops any other, unmount stops playback); all three surfaces
 * wire it with a real text builder (Workforce Academy lesson player,
 * Ambassador Training accordion, Devotional page); sw is vedd-v327.
 *
 * Run: npx tsx scripts/check-listen-option.ts
 */
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
}
const read = (p: string) => fs.readFileSync(p, 'utf8');

console.log('── component ──');
const comp = read('client/src/components/listen-button.tsx');
check('component exists with ListenButton export', comp.includes('export function ListenButton'));
check('uses speechSynthesis', comp.includes('"speechSynthesis" in window'));
check('unsupported browsers render nothing', comp.includes('if (!useAudio && !synthSupported) return null;'));
check('text is chunked', comp.includes('function chunkText') && comp.includes('SpeechSynthesisUtterance'));
check('emoji/symbols stripped before speaking', comp.includes('export function speakableText'));
check('only one Listen plays at a time', comp.includes('LISTEN_START_EVENT') && comp.includes('activeListenId'));
check('pause/resume/stop controls', comp.includes('speechSynthesis.pause()') && comp.includes('speechSynthesis.resume()') && comp.includes('speechSynthesis.cancel()'));
check('unmount stops playback', comp.includes('removeEventListener(LISTEN_START_EVENT'));

console.log('── surfaces ──');
const academy = read('client/src/pages/workforce-academy.tsx');
check('academy imports ListenButton', academy.includes('import { ListenButton } from "@/components/listen-button";'));
check('academy builds lesson listen text', academy.includes('const lessonListenText = ['));
check('academy renders the button in the lesson header', academy.includes('<ListenButton text={lessonListenText} audioUrl='));

const ambassador = read('client/src/pages/ambassador-training.tsx');
check('ambassador imports ListenButton', ambassador.includes("import { ListenButton } from '@/components/listen-button';"));
check('ambassador builds lesson listen text', ambassador.includes('const lessonListenText = ['));
check('ambassador listen text includes real-world examples', ambassador.includes('lesson.realWorldExamples || []'));
check('ambassador renders the button in expanded lessons', ambassador.includes('<ListenButton text={lessonListenText} audioUrl='));

const devotional = read('client/src/pages/devotional.tsx');
check('devotional imports ListenButton', devotional.includes("import { ListenButton } from '@/components/listen-button';"));
check('devotional listen text covers scripture + reflection + prayer + affirmation',
  devotional.includes('devotional.scripture_text') && devotional.includes('devotional.reflection') &&
  devotional.includes('devotional.prayer_points || []') && devotional.includes('devotional.affirmation'));
check('devotional renders the button', devotional.includes('<ListenButton text={['));

console.log('── g-voice audio mode ──');
check('component accepts audioUrl', comp.includes('audioUrl?: string'));
check('audio element playback', comp.includes('new Audio(audioUrl)') && comp.includes('audioRef.current.play()'));
check('missing audio falls back to device speech', comp.includes('setAudioBroken(true)') && comp.includes('if (synthSupported) startSynth()'));
check('audio mode honors one-at-a-time', comp.includes('audioRef.current.pause()'));
const academyVisuals = read('shared/academy-visuals.ts');
check('academy audio helper', academyVisuals.includes('export function academyAudioFor') && academyVisuals.includes('/lesson-media/audio/academy/course-'));
const ambassadorVisuals = read('shared/ambassador-visuals.ts');
check('ambassador audio helper', ambassadorVisuals.includes('export function ambassadorAudioFor') && ambassadorVisuals.includes('/lesson-media/audio/ambassador/'));
check('academy passes audioUrl', academy.includes('audioUrl={academyAudioFor(courseId, lesson.number)}'));
check('ambassador passes audioUrl', ambassador.includes('audioUrl={ambassadorAudioFor(lesson.id)}'));
check('devotional passes dated audioUrl', devotional.includes('audioUrl={`/lesson-media/audio/devotional/${devotional.date}.mp3`}'));

console.log('── produced audio ──');
const audioRoot = process.env.LESSON_AUDIO_DIR || path.join(os.homedir(), 'workspace/lesson-audio');
const LESSON_COUNTS: Record<number, number> = { 1: 8, 2: 7, 3: 7, 4: 6, 5: 8, 6: 7, 7: 7, 8: 8, 9: 9, 10: 8, 11: 7, 12: 8, 13: 5 };
for (const [cidStr, count] of Object.entries(LESSON_COUNTS)) {
  for (let n = 1; n <= count; n++) {
    const f = path.join(audioRoot, 'academy', `course-${cidStr}`, `lesson-${n}.mp3`);
    check(`academy course ${cidStr} lesson ${n} audio`, fs.existsSync(f) && fs.statSync(f).size > 50_000, f);
  }
}
const ambIds = [...ambassadorVisuals.matchAll(/\n  '([a-z0-9-]+)',?/g)].map(m => m[1]);
check('ambassador id list parsed (100)', ambIds.length === 100, String(ambIds.length));
for (const id of ambIds) {
  const f = path.join(audioRoot, 'ambassador', `${id}.mp3`);
  check(`ambassador ${id} audio`, fs.existsSync(f) && fs.statSync(f).size > 50_000, f);
}

console.log('── sw ──');
check('sw bumped to vedd-v327', read('client/public/sw.js').includes("const CACHE_VERSION = 'vedd-v327';"));

console.log(`\ncheck-listen-option: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
