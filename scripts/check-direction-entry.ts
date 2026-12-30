/**
 * Direction/Entry timeframe shadow pack — verification checks.
 * Run: node --import tsx/esm scripts/check-direction-entry.ts
 * Pure logic + wiring pins; no DB.
 */
import { readFileSync } from 'fs';
import {
  DE_MIN_ARM, DE_MIN_CELL, DE_PAIRS, DE_STRATEGY, directionEntryOn,
  directionEntryRole, directionEntrySequence, directionEntryRR,
  deSession, isDePair, directionEntryHealth,
} from '../server/services/direction-entry';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { if (cond) pass++; else { fail++; console.error(`FAIL: ${name}`); } };

ok('floors 30/50', DE_MIN_CELL === 30 && DE_MIN_ARM === 50);
ok('strategy name', DE_STRATEGY === 'direction_entry_timeframe');
ok('kill switch default on', directionEntryOn() === (process.env.DIRECTION_ENTRY !== 'off'));
ok('pair ladder', DE_PAIRS.map((p) => p.pair).join(',') === 'D1->H1,H4->M15,H1->M5,M15->M1');
ok('isDePair', isDePair('H4->M15') && !isDePair('H4->M5') && !isDePair(null));

// Roles: boss direction, pullback timing never reversal
const aligned = directionEntryRole({ htfDirection: 'down', ltfDirection: 'down' });
ok('aligned short', aligned.role === 'aligned_short_trigger' && aligned.mtf === 'aligned' && aligned.tradeDirection === 'down');
const pull = directionEntryRole({ htfDirection: 'down', ltfDirection: 'up' });
ok('countertrend bounce = pullback timing', pull.role === 'pullback_timing_in_downtrend' && pull.mtf === 'disagreed' && pull.tradeDirection === 'down');
const pullUp = directionEntryRole({ htfDirection: 'up', ltfDirection: 'sell' });
ok('pullback in uptrend keeps long boss', pullUp.role === 'pullback_timing_in_uptrend' && pullUp.tradeDirection === 'up');
ok('no htf = unknown', directionEntryRole({ ltfDirection: 'up' }).role === 'unknown_no_htf_direction');
ok('htf only = missing mtf', directionEntryRole({ htfDirection: 'up' }).mtf === 'missing');

// Ordered sequence
const full = directionEntrySequence({ htfDirectionKnown: true, targetMarked: true, ltfChochInDirection: true, obRetest: true });
ok('full sequence 4', full.step === 4 && full.cohort === 'de_full_sequence_4' && full.missingStep === null);
const step2 = directionEntrySequence({ htfDirectionKnown: true, targetMarked: true, ltfChochInDirection: false, obRetest: false });
ok('step 2 missing choch', step2.step === 2 && step2.missingStep === 'ltf_choch');
const ooo = directionEntrySequence({ htfDirectionKnown: true, targetMarked: false, ltfChochInDirection: true, obRetest: true });
ok('out of order not credited', ooo.step === 1 && ooo.cohort === 'de_out_of_order_step_1' && ooo.missingStep === 'htf_target');
const unk = directionEntrySequence({ htfDirectionKnown: true, targetMarked: null, ltfChochInDirection: true, obRetest: true });
ok('missing read = unknown', unk.step === null && unk.cohort === 'unknown' && unk.missingStep === 'htf_target');

// R:R geometry, direction aware
const rrShort = directionEntryRR({ direction: 'down', entry: 100, stop: 102, target: 90, targetType: 'liquidity_low' });
ok('short 5R to liquidity', rrShort.rr === 5 && rrShort.geometry === 'rr_3plus' && rrShort.targetType === 'liquidity_low');
const rrLong = directionEntryRR({ direction: 'up', entry: 100, stop: 98, target: 104, targetType: 'htf_fvg' });
ok('long 2R to htf fvg', rrLong.rr === 2 && rrLong.geometry === 'rr_2_to_3');
ok('invalid geometry named', directionEntryRR({ direction: 'up', entry: 100, stop: 101, target: 104 }).geometry === 'invalid_geometry');
ok('unknown geometry', directionEntryRR({ direction: 'up', entry: 100 }).rr === null);
ok('bad target type unknown', directionEntryRR({ direction: 'up', entry: 100, stop: 98, target: 104, targetType: 'moon' }).targetType === 'unknown');

// Session windows
ok('london session', deSession(9) === 'london');
ok('ny session', deSession(15) === 'new_york');
ok('pre-london', deSession(3) === 'pre_london');
ok('explicit wins', deSession(3, 'london') === 'london');
ok('unknown session', deSession(null) === 'unknown');

// Health + wiring pins
const health = directionEntryHealth();
ok('health pairs/floors', health.pairs.length === 4 && health.floors.cell === 30 && health.floors.arm === 50);
const routes = readFileSync('server/routes.ts', 'utf8');
ok('route view wired', routes.includes("view || '') === 'direction-entry'") && routes.includes('getDirectionEntry'));
ok('health wired', routes.includes('directionEntryHealth'));
const panel = readFileSync('client/src/components/engine-safeguards-panel.tsx', 'utf8');
ok('panel wired', panel.includes('DirectionEntryPanel') && panel.includes('view=direction-entry'));
const guards = readFileSync('client/src/pages/guards-trails.tsx', 'utf8');
ok('guards page panel', guards.includes('<DirectionEntryPanel lane={lane} />'));
const sw = readFileSync('client/public/sw.js', 'utf8');
ok('sw v462', sw.includes('vedd-v462'));
const clientCopilot = readFileSync('client/src/lib/studio-copilot.ts', 'utf8');
const serverCopilot = readFileSync('server/services/studio-copilot.ts', 'utf8');
ok('abba pack client', clientCopilot.includes("'direction_entry'") && clientCopilot.includes('Direction/Entry pack'));
ok('abba pack server parity', serverCopilot.includes("'direction_entry'") && serverCopilot.includes("case 'direction_entry'"));
const svc = readFileSync('server/services/direction-entry.ts', 'utf8');
ok('kill switch env', svc.includes("process.env.DIRECTION_ENTRY !== 'off'"));
ok('no gate/live flips in service', !/auto_trade|is_active|ENABLE_KALSHI|POLYMARKET_LOOPS=on/.test(svc));

console.log(`direction-entry checks: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
