/**
 * ABBA ask-to-shadow + shared content import — verification checks.
 * Run: node --import tsx/esm scripts/check-abba-shadow-studies.ts
 * Pure parser logic + wiring/safety pins; no DB writes, no AI calls.
 */
import { readFileSync } from 'fs';
import {
  STUDY_AI_PARSE_CAP_PER_DAY, STUDY_MAX_ACTIVE, STUDY_MIN_ARM,
  abbaShadowHealth, abbaShadowOn, extractSourceUrl,
  parseStudyDeterministic, sanitizeStudyRules,
} from '../server/services/abba-shadow-studies';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { if (cond) pass++; else { fail++; console.error(`FAIL: ${name}`); } };
const pin = (file: string, needle: string) => readFileSync(file, 'utf8').includes(needle);

ok('floor 50', STUDY_MIN_ARM === 50);
ok('ai cap 20/day', STUDY_AI_PARSE_CAP_PER_DAY === 20);
ok('max active 10', STUDY_MAX_ACTIVE === 10);
ok('kill switch default on', abbaShadowOn() === (process.env.ABBA_SHADOW_STUDIES !== 'off'));
ok('health floor/cap', abbaShadowHealth().floor === 50 && abbaShadowHealth().aiParseCapPerDay === 20);
ok('health never-live note', /Never flips live/.test(abbaShadowHealth().note));

// Chris's exact ask: Asian session.
const asian = parseStudyDeterministic('Should we trade Asian session on USDJPY, AUDUSD and gold?', 'ask');
ok('asian session parsed', asian.rules.sessions.includes('asian'));
ok('asian pairs parsed', asian.rules.pairs.includes('USDJPY') && asian.rules.pairs.includes('AUDUSD') && asian.rules.pairs.includes('XAUUSD'));
ok('asian title', /Asian session study/.test(asian.title));
ok('ask no marketing flags', asian.flags.length === 0);
ok('summary no promise', /no live money, no promise/.test(asian.summary));

// Shared reel: marketing + concepts + brain map + gap.
const reel = parseStudyDeterministic(
  'https://instagram.com/reel/xyz High win-rate zone strategy! Mark 6 zones on XAUUSD M5, wait for liquidity sweep into order block, enter after CHoCH, target next zone, stop loss beyond zone, 2:1 risk. Join my signal group, made $500 per day!',
  'shared');
ok('shared url extracted', reel.sourceUrl === 'https://instagram.com/reel/xyz');
ok('shared gold pair', reel.rules.pairs.includes('XAUUSD'));
ok('shared concepts', ['liquidity_sweep', 'order_block', 'choch'].every((c) => reel.rules.concepts.includes(c)));
ok('marketing flagged', reel.flags.length >= 3);
ok('no-record flagged', reel.flags.some((f) => /no graded record/.test(f)));
ok('brain map in-brain', reel.brainMap.alreadyInBrain.length >= 3);
ok('timeframe parsed', reel.rules.timeframe === 'M5');

const gamma = parseStudyDeterministic('Use gamma levels and LVN on EURUSD London session, only buy pullbacks to VWAP', 'shared');
ok('gamma gap honest', gamma.brainMap.gaps.some((g) => /NO feed/.test(g)));
ok('lvn/vwap in brain', gamma.brainMap.alreadyInBrain.length >= 2);
ok('direction long only', gamma.rules.direction === 'long');
ok('london session', gamma.rules.sessions.includes('london'));

// Sanitizer: client cannot invent pairs or a live status path.
ok('sanitize drops fake pair', sanitizeStudyRules({ pairs: ['FAKEUSD', 'EURUSD'], sessions: ['asian'] })?.pairs.join() === 'EURUSD');
ok('sanitize empty null', sanitizeStudyRules({ pairs: [], sessions: [], concepts: [] }) === null);
ok('sanitize direction both default', sanitizeStudyRules({ sessions: ['asian'], direction: 'live' })?.direction === 'both');
ok('url none', extractSourceUrl('no link here') === null);

// Wiring pins.
ok('routes parse', pin('server/routes.ts', "/api/abba/shadow-study/parse"));
ok('routes start confirm', pin('server/routes.ts', "/api/abba/shadow-study/start"));
ok('routes board', pin('server/routes.ts', "/api/abba/shadow-studies"));
ok('health field', pin('server/routes.ts', 'abbaShadowStudies'));
ok('panel mounted abba tab', pin('client/src/pages/abba-bot.tsx', '<ShadowStudyPanel />'));
ok('panel start tap', pin('client/src/components/abba/shadow-study-panel.tsx', 'Start shadow study'));
ok('panel promote locked', pin('client/src/components/abba/shadow-study-panel.tsx', 'Promote locked'));
ok('board candidate stamps', pin('server/services/abba-shadow-studies.ts', 'FROM candidate_stamps'));
ok('board entered vs blocked', pin('server/services/abba-shadow-studies.ts', "disposition='entered'"));
ok('sw v462', pin('client/public/sw.js', 'vedd-v462'));

// Safety pins: no live/auto/gate writes in the new service.
const svc = readFileSync('server/services/abba-shadow-studies.ts', 'utf8');
ok('no live flag writes', !/auto_trade|is_active\s*=|ENABLE_KALSHI|rescue.*88\s*=/.test(svc));
ok('status never live', !/'live'/.test(svc.split('setStudyStatus')[1]?.split('}')[0] || ''));

console.log(`check-abba-shadow-studies: ${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
