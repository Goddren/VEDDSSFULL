/**
 * Sol brain clamp — verification checks.
 * Run: node --import tsx/esm scripts/check-sol-brain-clamp.ts
 * Pure clamp logic + static guards. No DB / market calls.
 */
import { readFileSync } from 'node:fs';
import { clampSolBrainReturn, solBrainClampOn } from '../server/services/sol-brain';

let failures = 0;
function check(name: string, cond: boolean, detail = ''): void {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!cond) failures++;
}

// Terminal dead-coin net past -100 (fees) clamps and grades
let r = clampSolBrainReturn(-101.2, 'dead_liquidity_crash');
check('dead crash net -101.2 clamps to -100', r.ok && r.clamped && r.returnPct === -100, JSON.stringify(r));
r = clampSolBrainReturn(-100.4, 'dead_no_prints');
check('dead_no_prints net -100.4 clamps', r.ok && r.clamped && r.returnPct === -100);
r = clampSolBrainReturn(-109.9, 'dead_bad_print_loop');
check('dead loop -109.9 inside clamp band', r.ok && r.clamped);
r = clampSolBrainReturn(-101, 'junk_print_terminal');
check('junk_print_terminal -101 clamps', r.ok && r.clamped);

// Junk still rejected
r = clampSolBrainReturn(-101.2, 'sl');
check('non-terminal -101.2 rejected (bad print)', !r.ok);
r = clampSolBrainReturn(-150, 'dead_liquidity_crash');
check('terminal -150 deeper than band rejected', !r.ok);
r = clampSolBrainReturn(453068, 'tp');
check('+453,068% junk rejected', !r.ok);
r = clampSolBrainReturn(-101.2, null);
check('no exit reason -101.2 rejected', !r.ok);

// Normal outcomes untouched
r = clampSolBrainReturn(-99.8, 'dead_liquidity_crash');
check('real -99.8 passes unclamped', r.ok && !r.clamped && r.returnPct === -99.8);
r = clampSolBrainReturn(19.4, 'tp');
check('+19.4% win passes unclamped', r.ok && !r.clamped && r.returnPct === 19.4);
r = clampSolBrainReturn(null, 'dead_no_prints');
check('null return passes as null', r.ok && r.returnPct === null);

// Kill switch restores reject-all
process.env.SOL_BRAIN_CLAMP = 'off';
check('SOL_BRAIN_CLAMP=off disables clamp', !solBrainClampOn() && !clampSolBrainReturn(-101.2, 'dead_liquidity_crash').ok);
delete process.env.SOL_BRAIN_CLAMP;
check('clamp back on after kill switch cleared', solBrainClampOn());

// Static wiring
const brain = readFileSync('server/services/sol-brain.ts', 'utf8');
check('record path uses clamp', brain.includes('clampSolBrainReturn(o.returnPct, o.exitReason)'));
check('clamped profitLoss rescaled, LOSS kept', brain.includes("o.profitLoss * (-100 / o.returnPct)"));
check('missed dead-close backfill sweep present', brain.includes('backfillSolDeadBrainOutcomes') && brain.includes("p.exit_reason LIKE 'dead"));
check('backfill dedupes near-close brain row', brain.includes('NOT EXISTS') && brain.includes('< 86400'));
check('backfill wired into learn', brain.includes('await backfillSolDeadBrainOutcomes(userId)'));
check('shadow/aes still excluded from sizing/gating', brain.includes("source NOT IN ('shadow', 'aes_shadow')"));
const sw = readFileSync('client/public/sw.js', 'utf8');
check('SW v407', sw.includes('vedd-v407'));

console.log(failures ? `\n${failures} FAILURES` : '\nALL PASS');
process.exit(failures ? 1 : 0);
