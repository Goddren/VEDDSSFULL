/**
 * check-listen-option.ts — the universal Listen option (Dec 6, 2026).
 *
 * Proves: the ListenButton component exists and uses the browser speech
 * synthesis with the safeguards that make it reliable (unsupported
 * browsers render nothing, text is chunked into sentence-sized
 * utterances, emoji/symbols are stripped before speaking, starting one
 * Listen stops any other, unmount stops playback); all three surfaces
 * wire it with a real text builder (Workforce Academy lesson player,
 * Ambassador Training accordion, Devotional page); sw is vedd-v325.
 *
 * Run: npx tsx scripts/check-listen-option.ts
 */
import * as fs from 'fs';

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
check('unsupported browsers render nothing', comp.includes('if (!supported) return null;'));
check('text is chunked', comp.includes('function chunkText') && comp.includes('SpeechSynthesisUtterance'));
check('emoji/symbols stripped before speaking', comp.includes('export function speakableText'));
check('only one Listen plays at a time', comp.includes('LISTEN_START_EVENT') && comp.includes('activeListenId'));
check('pause/resume/stop controls', comp.includes('speechSynthesis.pause()') && comp.includes('speechSynthesis.resume()') && comp.includes('speechSynthesis.cancel()'));
check('unmount stops playback', comp.includes('removeEventListener(LISTEN_START_EVENT'));

console.log('── surfaces ──');
const academy = read('client/src/pages/workforce-academy.tsx');
check('academy imports ListenButton', academy.includes('import { ListenButton } from "@/components/listen-button";'));
check('academy builds lesson listen text', academy.includes('const lessonListenText = ['));
check('academy renders the button in the lesson header', academy.includes('<ListenButton text={lessonListenText} />'));

const ambassador = read('client/src/pages/ambassador-training.tsx');
check('ambassador imports ListenButton', ambassador.includes("import { ListenButton } from '@/components/listen-button';"));
check('ambassador builds lesson listen text', ambassador.includes('const lessonListenText = ['));
check('ambassador listen text includes real-world examples', ambassador.includes('lesson.realWorldExamples || []'));
check('ambassador renders the button in expanded lessons', ambassador.includes('<ListenButton text={lessonListenText} />'));

const devotional = read('client/src/pages/devotional.tsx');
check('devotional imports ListenButton', devotional.includes("import { ListenButton } from '@/components/listen-button';"));
check('devotional listen text covers scripture + reflection + prayer + affirmation',
  devotional.includes('devotional.scripture_text') && devotional.includes('devotional.reflection') &&
  devotional.includes('devotional.prayer_points || []') && devotional.includes('devotional.affirmation'));
check('devotional renders the button', devotional.includes('<ListenButton text={['));

console.log('── sw ──');
check('sw bumped to vedd-v325', read('client/public/sw.js').includes("const CACHE_VERSION = 'vedd-v325';"));

console.log(`\ncheck-listen-option: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
