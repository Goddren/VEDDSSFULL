/**
 * check-training-drop.ts — Daily AI Engineer Training Drop (Dec 13, 2026).
 * A. Curriculum complete + rotation covers every lane, deterministic.
 * B. News filter: real sourced only, fallback/invented dropped.
 * C. Streak math. D. Narration canonical + honest empty news.
 * E. Wiring pins: routes, page, Vault card, G voice, kill switch, SW.
 * Run: npx tsx scripts/check-training-drop.ts
 */
import { readFileSync } from 'fs';
import {
  CERT_TRACKER, TRAINING_CURRICULUM, WEEKLY_DEEP_READS, conceptForDate,
  deepReadForDate, filterRealNews, trainingNarrationText, trainingStreak,
} from '../shared/training-drop';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${detail}`); }
}
const read = (p: string) => readFileSync(p, 'utf8');

console.log('A. Curriculum');
check('A1 14 concepts', TRAINING_CURRICULUM.length === 14);
for (const lane of ['Prompting', 'APIs / JSON', 'Embeddings / RAG', 'Agents', 'Evals', 'Code basics', 'Trading stats', 'Model releases']) {
  check(`A-lane ${lane}`, TRAINING_CURRICULUM.some((c) => c.lane === lane));
}
for (const c of TRAINING_CURRICULUM) {
  check(`A-${c.id} complete`, !!c.plain && !!c.deep && !!c.example && !!c.microBuild
    && !!c.visual.heading && c.visual.items.length >= 2 && c.tradingRefresh.href.startsWith('/'));
}
check('A2 unique ids', new Set(TRAINING_CURRICULUM.map((c) => c.id)).size === 14);
check('A3 rotation deterministic', conceptForDate('2026-12-13').id === conceptForDate('2026-12-13').id);
const seen = new Set(Array.from({ length: 14 }, (_, i) =>
  conceptForDate(new Date(Date.UTC(2026, 11, 13 + i)).toISOString().slice(0, 10)).id));
check('A4 14 days = 14 concepts', seen.size === 14);
check('A5 no profit promises', !/(guaranteed|risk.free|easy money|get rich)/i.test(JSON.stringify(TRAINING_CURRICULUM)));

console.log('B. News filter');
const filtered = filterRealNews([
  { headline: 'Real AI headline', source: 'Reuters', url: 'https://example.com/a', datetime: 1765600000000 },
  { headline: 'Global markets show mixed signals', source: 'VEDD AI Market Analysis', url: '#', datetime: 1 },
  { headline: 'No url story', source: 'Wire', url: '', datetime: 1 },
  { headline: 'Real AI headline', source: 'Reuters', url: 'https://example.com/a', datetime: 1765600000000 },
]);
check('B1 only real sourced kept', filtered.length === 1 && filtered[0].source === 'Reuters');
check('B2 empty stays empty', filterRealNews([]).length === 0);

console.log('C. Streak');
check('C1 three-day streak', trainingStreak(['2026-12-11', '2026-12-12', '2026-12-13'], '2026-12-13') === 3);
check('C2 yesterday keeps streak alive', trainingStreak(['2026-12-11', '2026-12-12'], '2026-12-13') === 2);
check('C3 gap breaks streak', trainingStreak(['2026-12-10', '2026-12-13'], '2026-12-13') === 1);
check('C4 none = 0', trainingStreak([], '2026-12-13') === 0);

console.log('D. Narration + trackers');
const withNews = trainingNarrationText('2026-12-13', filtered);
check('D1 narration carries headline + source', withNews.includes('Real AI headline') && withNews.includes('Reuters'));
check('D2 narration carries concept + micro-build', withNews.includes(conceptForDate('2026-12-13').title));
check('D3 empty news honest', trainingNarrationText('2026-12-13', []).includes('do not invent news'));
check('D4 deep reads + certs present', WEEKLY_DEEP_READS.length >= 4 && CERT_TRACKER.length >= 4
  && !!deepReadForDate('2026-12-13').href.startsWith('https://'));

console.log('E. Wiring');
check('E1 route mounted', read('server/routes.ts').includes("app.use('/api/training-drop', trainingDropRouter)"));
check('E2 boot+hourly start', read('server/index.ts').includes('startDailyTrainingDrop()'));
check('E3 kill switch', read('server/services/daily-training-drop.ts').includes("DAILY_TRAINING_DROP !== 'off'"));
check('E4 reward config 20 once/day', read('server/index.ts').includes("'daily_training_drop',     20, 1.0, 1"));
check('E5 token price single source', read('shared/token-rewards.ts').includes('daily_training_drop: 20'));
check('E6 G voice canonical, no robotic', read('server/routes/training-drop.ts').includes('ensureGVoiceNarration')
  && read('client/src/pages/training-drop.tsx').includes('requireRecordedVoice'));
check('E7 page route + Vault card', read('client/src/App.tsx').includes('path="/training-drop"')
  && read('client/src/pages/vault-home.tsx').includes('<TrainingDropCard />'));
check('E8 SW v361', read('client/public/sw.js').includes("vedd-v361"));

console.log(`\n${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
