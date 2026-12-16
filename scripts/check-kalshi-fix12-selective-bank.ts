/**
 * Kalshi fix #1+#2 (Dec 15 night audit) — checks.
 * Run: node --import tsx/esm scripts/check-kalshi-fix12-selective-bank.ts
 * Pure fixtures + source wiring pins. No DB/market calls.
 *  A. Selective gate: HTF-aligned+≥2 passes regime mismatch; regime-fit
 *     passes; 1-leg blocks explore-eligible; spread hard-blocks.
 *  B. Partial bank: new main entry stamps partial_bank_v1, variant
 *     legacy; trigger +0.8R; trail floor ≥+0.2R; blended winner green.
 *  C. Wiring: lane uses selectiveGateDecision + explore lane, AES/mimic
 *     stamp exit_model explicitly, explore cap counts selective explores,
 *     SW bumped.
 */
import { readFileSync } from 'node:fs';
import { selectiveGateDecision, selectiveGateOn } from '../server/services/win-mind';
import {
  exitModelForNewEntry, partialBankTriggered, partialTrailFloorR,
  blendedCloseMath, EXIT_MODEL_PARTIAL,
} from '../server/services/kalshi-perp-upgrade';

let failures = 0, total = 0;
const check = (name: string, cond: boolean) => {
  total++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}`); if (!cond) failures++;
};
const src = (p: string) => readFileSync(p, 'utf8');

// A. selective gate
check('A1 HTF-aligned conf2 passes momentum-in-range (was blanket-blocked)',
  selectiveGateDecision({ family: 'momentum', regime: 'range', htfAligned: true, confluence: 2, spreadBlock: false }).action === 'pass');
check('A2 HTF-aligned conf3 passes fade-in-trend',
  selectiveGateDecision({ family: 'fade', regime: 'trend', htfAligned: true, confluence: 3, spreadBlock: false }).reason === 'selective_pass_htf');
check('A3 regime-fit conf2 neutral HTF passes',
  selectiveGateDecision({ family: 'momentum', regime: 'trend', htfAligned: null, confluence: 2, spreadBlock: false }).reason === 'regime_fit');
const low = selectiveGateDecision({ family: 'momentum', regime: 'trend', htfAligned: true, confluence: 1, spreadBlock: false });
check('A4 1-leg never trades, explore-eligible', low.action === 'block' && low.reason === 'winmind_low_confluence' && low.exploreEligible);
const reg = selectiveGateDecision({ family: 'momentum', regime: 'range', htfAligned: false, confluence: 2, spreadBlock: false });
check('A5 regime mismatch + HTF against blocks, explore-eligible', reg.action === 'block' && reg.reason === 'winmind_regime' && reg.exploreEligible);
const spr = selectiveGateDecision({ family: 'momentum', regime: 'trend', htfAligned: true, confluence: 3, spreadBlock: true });
check('A6 spread hard-blocks, never explored', spr.action === 'block' && spr.reason === 'winmind_spread' && !spr.exploreEligible);
check('A7 dead regime + HTF aligned conf2 passes selective',
  selectiveGateDecision({ family: 'other', regime: 'dead', htfAligned: true, confluence: 2, spreadBlock: false }).action === 'pass');
check('A8 kill switch default on', selectiveGateOn() === (process.env.KALSHI_SELECTIVE_GATE !== 'off'));

// B. partial bank stamp/fire math
check('B1 main entry stamps partial_bank_v1', exitModelForNewEntry(false) === EXIT_MODEL_PARTIAL);
check('B2 variant entry stays legacy', exitModelForNewEntry(true) === 'legacy');
check('B3 bank triggers at +0.8R (1.6% on 2% stop), not before',
  partialBankTriggered(1.6, 2) && !partialBankTriggered(1.59, 2));
check('B4 trail floor locks ≥+0.2R', (partialTrailFloorR(1.6, 2) ?? 0) >= 0.2);
check('B5 trail floor = peak−0.5R when higher', Math.abs((partialTrailFloorR(4, 2) ?? 0) - 1.5) < 1e-9);
const blended = blendedCloseMath({
  banked: true, bankGrossPct: 1.6, restGrossPct: 0.4, slPct: 2,
  costBps: 24, fundingPct: 0, bankFrac: 0.5,
} as any);
check('B6 banked winner handed back to floor still books green R', blended.rMultiple > 0);

// C. wiring pins
const lane = src('server/services/kalshi-stock-shadow.ts');
check('C1 lane uses selectiveGateDecision', lane.includes('selectiveGateDecision({'));
check('C2 selective explore lane + shared cap reason', lane.includes("lane: 'kalshi_perp_selective'") && lane.includes('winmind_selective_explore'));
check('C3 main insert stamps exitModelForNewEntry(false)', lane.includes('exitModelForNewEntry(false)'));
check('C4 bank fire logged', lane.includes('partial bank fired'));
check('C5 AES stamps legacy explicitly', src('server/services/all-engine-strategies.ts').includes("'aes','legacy'"));
check('C6 mimic copies source exit_model', src('server/services/perp-mimic.ts').includes('t.exit_model'));
check('C7 explore cap counts selective explores',
  src('server/services/brain-self-teaching.ts').includes("'winmind_selective_explore'"));
check('C8 SW bumped v382', src('client/public/sw.js').includes('vedd-v382'));

console.log(`\n${total - failures}/${total} passed`);
process.exit(failures ? 1 : 0);
