/**
 * Gold A+ checklist shadow pack — verification checks.
 * Run: node --import tsx/esm scripts/check-gold-aplus.ts
 * Pure logic + wiring pins; no DB.
 */
import { readFileSync } from 'fs';
import {
  GOLD_CHECKLIST, GOLD_MIN_ARM, GOLD_MIN_CELL, goldAplusOn,
  scoreGoldChecklist, goldSequenceState, smtAlignment,
  goldEntryArm, gradeTelegramSignal,
} from '../server/services/gold-aplus';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { if (cond) pass++; else { fail++; console.error(`FAIL: ${name}`); } };

ok('10 checklist items', GOLD_CHECKLIST.length === 10);
ok('floors 30/50', GOLD_MIN_CELL === 30 && GOLD_MIN_ARM === 50);
ok('kill switch default on', goldAplusOn() === (process.env.GOLD_APLUS !== 'off'));

// scorer: full A+
const full = scoreGoldChecklist({
  direction: 'BUY', htfAligned: true, smcVerdict: 'CONFIRM', timeframe: 'M15',
  entry: 2600, stop: 2590, target: 2625,
  context: { htf_key_level: true, first_sweep: true, m1_shift: true, second_hunt: true, ltf_key_level: true, ifvg: true },
});
ok('full score 10', full.score === 10 && full.known === 10);
ok('full band aplus', full.band === 'aplus_8plus');
// unknown stays unknown, never invented
const bare = scoreGoldChecklist({ direction: 'BUY' });
ok('bare all unknown', bare.score === 0 && bare.known === 0);
ok('bare band insufficient_known', bare.band === 'insufficient_known');
ok('sweep unknown not missing', bare.items.first_sweep === 'unknown');
// missing is explicit
const miss = scoreGoldChecklist({
  htfAligned: false, smcVerdict: 'PASS', entry: 2600, stop: 2590, target: 2605,
  context: { first_sweep: false, ifvg: false },
});
ok('htf missing', miss.items.htf_bias === 'missing');
ok('smc PASS m15 missing', miss.items.m15_order_flow === 'missing');
ok('rr under 2 missing', miss.items.target_1to2 === 'missing');
ok('stop present', miss.items.stop_defined === 'present');
ok('low band', miss.band === 'low_under5');
// rr exactly 2 present
ok('rr 2.0 present', scoreGoldChecklist({ entry: 100, stop: 90, target: 120 }).items.target_1to2 === 'present');
ok('planned_rr wins', scoreGoldChecklist({ plannedRr: 2.5 }).items.target_1to2 === 'present');

// sequence state machine: order matters
ok('seq complete', goldSequenceState(['sweep', 'shift', 'second_hunt', 'ifvg']).complete);
ok('seq out of order no advance', goldSequenceState(['ifvg', 'shift']).completed.length === 0);
ok('seq partial stage', goldSequenceState(['liquidity sweep', 'choch shift']).stage === 'waiting_second_hunt');
ok('seq synonyms', goldSequenceState(['grab', 'mss', 'smt hunt', 'inversion']).complete);
ok('seq empty waiting sweep', goldSequenceState([]).stage === 'waiting_sweep');
ok('seq repeat does not skip', goldSequenceState(['sweep', 'sweep', 'ifvg']).completed.length === 1);

// SMT warn-only
ok('smt long aligned', smtAlignment('BUY', 'UP', 'DOWN') === 'aligned');
ok('smt long divergent', smtAlignment('BUY', 'DOWN', 'UP') === 'divergent');
ok('smt short aligned', smtAlignment('SELL', 'DOWN', 'UP') === 'aligned');
ok('smt mixed', smtAlignment('BUY', 'UP', 'UP') === 'mixed');
ok('smt unknown honest', smtAlignment('BUY', null, null) === 'unknown');
ok('smt bad direction unknown', smtAlignment('', 'UP', 'DOWN') === 'unknown');

// 1m arm
ok('arm m1', goldEntryArm('m1_shift_confirm') === 'm1_shift_confirm');
ok('arm 1m', goldEntryArm('1m confirmation') === 'm1_shift_confirm');
ok('arm control default', goldEntryArm(null) === 'm15_control');
ok('arm retest', goldEntryArm('retest') === 'retest');

// telegram grade hook
const tg = gradeTelegramSignal({ direction: 'BUY', entry: 2600, stopLoss: 2590, takeProfit: 2620 });
ok('telegram rr 2', tg.rr === 2);
ok('telegram stop+target present', tg.items.stop_defined === 'present' && tg.items.target_1to2 === 'present');
ok('telegram context unknown', tg.items.first_sweep === 'unknown' && tg.band === 'insufficient_known');
ok('telegram no levels rr null', gradeTelegramSignal({ direction: 'SELL' }).rr === null);

// wiring pins
const routes = readFileSync('server/routes.ts', 'utf8');
ok('route view gold-aplus', routes.includes("view || '') === 'gold-aplus'"));
ok('health goldAplus', routes.includes('goldAplus'));
const panel = readFileSync('client/src/components/engine-safeguards-panel.tsx', 'utf8');
ok('panel GoldAplusPanel', panel.includes('GoldAplusPanel') && panel.includes('gold-aplus-panel'));
const page = readFileSync('client/src/pages/guards-trails.tsx', 'utf8');
ok('page mounts panel', page.includes('<GoldAplusPanel lane={lane} />'));
const svc = readFileSync('server/services/gold-aplus.ts', 'utf8');
ok('kill switch GOLD_APLUS', svc.includes("process.env.GOLD_APLUS !== 'off'"));
ok('no live flip in svc', !/auto_trade|ENABLE_|is_active\s*=/.test(svc));

console.log(`check-gold-aplus: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
