/** SMC + MTF shadow A/B grader checks.
 * Run: node --import tsx/esm scripts/check-smc-mtf-ab.ts */
import { readFileSync } from 'fs';
import {
  AB_ARMS, armAdmits, blockedByMtf, blockedBySmc, dedupeAbRows,
  gradeAbArms, htfStateOf, scoreBand, smcMtfAbHealth, smcStateOf,
} from '../server/services/smc-mtf-ab';
import { buildCandidateStamp } from '../server/services/candidate-stamps';
import { GUARD_EXPLAINERS, guardExplainerNarration } from '../shared/guards-explainers';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { if (cond) pass++; else { fail++; console.error(`FAIL: ${name}`); } };

ok('4 arms', AB_ARMS.length === 4);
ok('health floors', smcMtfAbHealth().floors.cell === 30 && smcMtfAbHealth().floors.arm === 50);
ok('score bands', scoreBand(88) === '88+' && scoreBand(86) === '85-87' && scoreBand(81) === '80-84' && scoreBand(72) === '72-79' && scoreBand(60) === '<72' && scoreBand(null) === 'unknown');

const entered = { symbol: 'EURUSD', direction: 'long', day: '2026-12-29', disposition: 'entered', bindingGate: 'none', mtf: 'aligned', smcVerdict: 'CONFIRM', score: 90, outcomeR: 1 };
const smcBlocked = { symbol: 'GBPUSD', direction: 'long', day: '2026-12-29', disposition: 'blocked', bindingGate: 'smc_pass_veto', mtf: 'aligned', smcVerdict: 'PASS', score: 89, outcomeR: 2 };
const mtfBlocked = { symbol: 'USDJPY', direction: 'short', day: '2026-12-29', disposition: 'blocked', bindingGate: 'mtf_skip', mtf: 'disagreed', smcVerdict: 'CONFIRM', score: 76, outcomeR: -1 };
const bothBlocked = { symbol: 'XAUUSD', direction: 'long', day: '2026-12-29', disposition: 'blocked', bindingGate: 'mtf_skip', mtf: 'disagreed', smcVerdict: 'PASS', score: 91, outcomeR: 3 };
const otherBlocked = { symbol: 'AUDUSD', direction: 'long', day: '2026-12-29', disposition: 'blocked', bindingGate: 'chase_skip', mtf: 'aligned', smcVerdict: 'CONFIRM', score: 70, outcomeR: 5 };

ok('smc blocked detect', blockedBySmc(smcBlocked) && !blockedByMtf(smcBlocked));
ok('mtf blocked detect', blockedByMtf(mtfBlocked) && !blockedBySmc(mtfBlocked));
ok('both blocked detect', blockedBySmc(bothBlocked) && blockedByMtf(bothBlocked));
ok('current entered only', armAdmits('current', entered) && !armAdmits('current', smcBlocked));
ok('smc arm frees smc only', armAdmits('smc_stamp', smcBlocked) && !armAdmits('smc_stamp', mtfBlocked) && !armAdmits('smc_stamp', bothBlocked));
ok('mtf arm frees mtf only', armAdmits('mtf_stamp', mtfBlocked) && !armAdmits('mtf_stamp', smcBlocked) && !armAdmits('mtf_stamp', bothBlocked));
ok('both arm frees either', armAdmits('both_stamp', smcBlocked) && armAdmits('both_stamp', mtfBlocked) && armAdmits('both_stamp', bothBlocked));
ok('other gate never freed', !AB_ARMS.some((a) => armAdmits(a, otherBlocked)));
ok('htf states', htfStateOf(entered) === 'aligned' && htfStateOf(mtfBlocked) === 'opposed'
  && htfStateOf({ ...entered, htfState: 'neutral' }) === 'neutral'
  && htfStateOf({ ...entered, mtf: 'missing' }) === 'missing');
ok('smc states', smcStateOf(entered) === 'confirm' && smcStateOf(smcBlocked) === 'pass'
  && smcStateOf({ ...entered, smcVerdict: 'REQUIRE_BETTER_PRICE' }) === 'neutral'
  && smcStateOf({ ...entered, smcVerdict: null }) === 'missing');

// Dedupe symbol/direction/day, entered wins over guard spam.
const dup = dedupeAbRows([smcBlocked, { ...smcBlocked, disposition: 'warn', bindingGate: 'thin_data' }, entered, { ...entered, disposition: 'blocked', bindingGate: 'mtf_skip' }]);
ok('dedupe 2 opportunities', dup.length === 2 && dup.find((r) => r.symbol === 'EURUSD')?.disposition === 'entered');

const g = gradeAbArms([entered, smcBlocked, mtfBlocked, bothBlocked, otherBlocked]);
ok('population deduped', g.population === 5);
ok('current arm', g.arms[0].n === 1 && g.arms[0].avgR === 1);
ok('smc arm freed', g.arms[1].n === 2 && g.arms[1].freed.n === 1 && g.arms[1].freed.avgR === 2);
ok('mtf arm freed', g.arms[2].n === 2 && g.arms[2].freed.avgR === -1);
ok('both arm freed 3 avg', g.arms[3].n === 4 && g.arms[3].freed.n === 3 && Math.abs((g.arms[3].freed.avgR ?? 0) - 4 / 3) < 1e-9);
ok('splits present', g.byScore.some((r) => r.cell === '88+') && g.byHtf.some((r) => r.cell === 'opposed') && g.bySmc.some((r) => r.cell === 'pass'));
ok('floors unmet honest', g.arms.every((a) => !a.floorMet));

// Stamp carries SMC verdict + HTF state for the grader.
const stamp = buildCandidateStamp({
  userId: 1, lane: 'fx', symbol: 'EURUSD', direction: 'long', disposition: 'blocked',
  bindingGate: 'smc_pass_veto', context: { smcVerdict: 'PASS', htfState: 'neutral' },
});
ok('stamp smc verdict', stamp.packs.smc.verdict === 'PASS' && stamp.packs.smc.htfState === 'neutral');

// Explainer FX only, audio script, no quiz data.
const e = GUARD_EXPLAINERS.find((x) => x.id === 'smc-mtf-ab');
ok('explainer fx 5 scenes', !!e && e.engines.length === 1 && e.engines[0] === 'fx' && e.scenes.length >= 5);
ok('narration', (guardExplainerNarration('smc-mtf-ab') || '').includes('bouncers'));
ok('no quiz data', !JSON.stringify(e).includes('quiz'));

const pin = (path: string, needle: string) => readFileSync(path, 'utf8').includes(needle);
ok('route view', pin('server/routes.ts', "view || '') === 'smc-mtf-ab'"));
ok('health wired', pin('server/routes.ts', 'smcMtfAbHealth'));
ok('panel wired', pin('client/src/pages/guards-trails.tsx', 'SmcMtfAbPanel'));
ok('kill switch', pin('server/services/smc-mtf-ab.ts', 'SMC_MTF_AB=off'));
ok('sw v460', pin('client/public/sw.js', 'vedd-v461'));

console.log(`smc-mtf-ab ${pass}/${pass + fail}`);
if (fail) process.exit(1);
