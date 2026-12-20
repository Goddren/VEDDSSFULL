// check-street-narration.ts — University street-style G-voice track
// (Chris, Dec 20, 2026): same lesson said plain, full University.
import { readFileSync } from 'fs';
import { buildStreetSegments, streetNarrationText, STREET_GLOSSARY } from '../shared/street-narration';
import { buildNarrationCues } from '../shared/lesson-breakdown';

let pass = 0, fail = 0;
const check = (n: string, c: boolean) => { c ? pass++ : fail++; console.log(`${c ? 'PASS' : 'FAIL'} ${n}`); };

const title = 'The Science Behind AI Confidence %';
const segs = [
  { heading: title, text: title },
  { heading: 'The gauge', text: 'Confidence is a gauge, not a promise. In this lesson, we will utilize the 40-55% zone, the 56-74% zone and the 75-95% zone. It is important to note that a doji candlestick shows indecision, and approximately $398,806 at 1.5R is the example.' },
  { heading: 'Scripture', text: 'For lack of guidance a nation falls, but victory is won through many advisers. Proverbs 11:14' },
  { heading: 'Key takeaways', text: 'Key takeaways. Do not chase price. Risk management protects the bag and position sizing decides how much rides.' },
];
const street = buildStreetSegments(title, segs);

check('same segment count + headings (chapters line up 1:1)',
  street.length === segs.length && street.every((s, i) => s.heading === segs[i].heading));
check('street hook names the subject', street[0].text.includes('Real talk') && street[0].text.includes(title));
check('numbers/%/$/R untouched',
  street[1].text.includes('40-55%') && street[1].text.includes('56-74%') && street[1].text.includes('75-95%')
  && street[1].text.includes('$398,806') && street[1].text.includes('1.5R'));
check('formal phrasing plainified', street[1].text.includes('We about to use') && !/utilize/i.test(street[1].text));
check('fancy words decoded once', (streetNarrationText(title, segs).match(/Plain talk: doji/g) || []).length === 1
  && street[1].text.includes('Plain talk: candlestick'));
check('scripture verbatim, framed not rewritten',
  street[2].text.includes('For lack of guidance a nation falls, but victory is won through many advisers. Proverbs 11:14.')
  && street[2].text.includes('word for word'));
check('takeaways lock it in + contractions', street[3].text.startsWith('Lock it in.') && street[3].text.includes("Don't chase"));
check('glossary is substantial', STREET_GLOSSARY.length >= 50);
check('street cues build (sync engine accepts street script)', buildNarrationCues(street).length >= 10);
check('empty segments dropped, no crash', buildStreetSegments('X', [{ heading: 'A', text: '' }]).length === 0);

// Wiring: every University surface carries the street track.
const read = (p: string) => readFileSync(p, 'utf8');
const workforce = read('client/src/pages/workforce-academy.tsx');
check('Initiative: Street Listen + breakdown street prop',
  workforce.includes('StreetListenButton') && workforce.includes("surface: \"initiative\""));
const ambassador = read('client/src/pages/ambassador-training.tsx');
check('Ambassador: Street Listen + breakdown street prop',
  ambassador.includes('StreetListenButton') && ambassador.includes("surface: 'ambassador'"));
const journey = read('client/src/pages/content-flow-day.tsx');
check('44-day: breakdown street prop', journey.includes("surface: 'journey44'"));
const devotional = read('client/src/pages/devotional.tsx');
check('Devotional: Street Listen + breakdown street prop',
  devotional.includes('StreetListenButton') && devotional.includes("surface: 'devotional'"));
const breakdown = read('client/src/components/lesson-breakdown.tsx');
check('breakdown toggle swaps voice + description together',
  breakdown.includes('breakdown-voice-toggle') && breakdown.includes('buildStreetSegments')
  && breakdown.includes('fetchStreetAudio') && breakdown.includes('Street version'));
check('breakdown never robotic', !breakdown.includes('speechSynthesis'));
const streetBtn = read('client/src/components/street-listen.tsx');
check('street button never robotic + honest retry',
  !streetBtn.includes('speechSynthesis') && streetBtn.includes('warming up'));
const routes = read('server/routes.ts');
check('server endpoint auth + allowlist + caps + kill switch',
  routes.includes('/api/university/street-narration') && routes.includes('STREET_NARRATION')
  && routes.includes("'initiative', 'ambassador', 'journey44', 'devotional'")
  && routes.includes('streetNarrationDaily'));
check('server builds street script with shared builder (sync)',
  routes.includes("import('@shared/street-narration')") && routes.includes('ensureGVoiceNarration(`street-${surface}-${lessonKey}`'));
const sw = read('client/public/sw.js');
check('SW v416', sw.includes('vedd-v416'));

console.log(`\ncheck-street-narration: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
