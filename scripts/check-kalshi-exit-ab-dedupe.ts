/**
 * Kalshi perp exit A/B + lane split + strict dedupe — checks (Dec 18 queue 2).
 *
 * Run:  node --import tsx/esm scripts/check-kalshi-exit-ab-dedupe.ts
 *
 * No DB, broker, market-data, or provider calls: pure arm/lane/clone
 * math on fixtures + lane wiring pinned by source checks.
 *
 * Audit that forced this build (467 closed shadow perps): 7.1% wins,
 * −0.748R avg, avg win +0.30R / avg loss −0.83R, 2R target hit 4/467,
 * half touched +0.8R and gave back 1.45R, banked trades closed green,
 * never-banked losers −1.16R, HTF-aligned crypto least bad (31%,
 * −0.40R), stock shorts worst (−0.92R), 161 clone entries.
 *
 *   A. Arm geometry: control = partial_bank_v1 exactly; tight banks
 *      75% @ +0.5R, floor max(+0.3R, peak − 0.3R); target_1r/legacy
 *      never bank; env clamps; blended math on the tight arm.
 *   B. Assignment: deterministic, balanced thirds, kill switches
 *      (AB off / target1r off / partial-bank off), model↔arm mapping.
 *   C. Verdict bar: no leader under 50 closes/arm; leader named at
 *      ≥50; env cannot lower the bar under 50.
 *   D. Lane split: classification (crypto-aligned / standard /
 *      stock-short / overnight / both), explore-only gate with
 *      1-in-10 slice + daily cap + kill switch.
 *   E. Strict dedupe: clone/opposing verdict over parent+aes book,
 *      ticker-or-underlying key, clean book passes.
 *   F. Wiring + isolation: stamps on insert/pending/AES, resolver
 *      geometry seam, report standings, SW v399, live lane / spread
 *      cap / pool / mastery untouched by this build's modules.
 */
import { readFileSync } from 'node:fs';
import {
  EXIT_MODEL_PARTIAL, EXIT_MODEL_TIGHT, EXIT_MODEL_TARGET_1R, EXIT_ARMS,
  bankGeometryForExitModel, exitModelForArm, exitArmForModel, assignExitArm,
  activeExitArms, exitArmVerdict, exitArmMinSample,
  tightBankR, tightBankFrac, tightLockR, tightTrailGivebackR,
  partialBankR, partialBankFrac, partialTrailFloorR, blendedCloseMath,
  classifyEntryLane, laneGateDecision, isCryptoPerpUnderlying,
  perpCloneVerdict, type ExitArmStanding,
} from '../server/services/kalshi-perp-upgrade';

let failures = 0;
let total = 0;
function check(name: string, cond: boolean, detail = ''): void {
  total++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!cond) failures++;
}
const near = (a: number | null | undefined, b: number, eps = 1e-9) =>
  a != null && Math.abs(a - b) <= eps;
const src = (p: string) => readFileSync(p, 'utf8');

function main(): void {
  const lane = src('server/services/kalshi-stock-shadow.ts');
  const ensure = src('server/services/ensure-kalshi-perp-shadow-tables.ts');
  const aes = src('server/services/all-engine-strategies.ts');
  const brain = src('server/services/kalshi-perp-brain.ts');
  const live = src('server/services/kalshi-perp-live.ts');
  const panel = src('client/src/components/kalshi-shadow-panel.tsx');
  const sw = src('client/public/sw.js');

  // ── A. arm geometry ───────────────────────────────────────────────────
  const control = bankGeometryForExitModel(EXIT_MODEL_PARTIAL);
  check('A1 control geometry = partial_bank_v1 exactly (50% @ +0.8R, lock +0.2R, giveback 0.5R)',
    !!control && control.arm === 'control_partial_bank' && control.bankR === 0.8
    && control.frac === 0.5 && control.lockR === 0.2 && control.givebackR === 0.5
    && control.trailReason === 'partial_trail');
  const tight = bankGeometryForExitModel(EXIT_MODEL_TIGHT);
  check('A2 tight geometry banks 75% @ +0.5R, lock +0.3R, giveback 0.3R',
    !!tight && tight.arm === 'tight_bank75' && tight.bankR === 0.5 && tight.frac === 0.75
    && tight.lockR === 0.3 && tight.givebackR === 0.3 && tight.trailReason === 'tight_trail');
  check('A3 target_1r and legacy never bank',
    bankGeometryForExitModel(EXIT_MODEL_TARGET_1R) === null
    && bankGeometryForExitModel('legacy') === null
    && bankGeometryForExitModel(null) === null);
  // sl 2%: tight bank triggers at +1.0% gross; floor right after bank
  // (peak 0.5R) locks +0.3R; peak 1.2R trails at 0.9R.
  check('A4 tight floor locks +0.3R at bank peak, trails peak − 0.3R after',
    near(partialTrailFloorR(1.0, 2, tight!), 0.3) && near(partialTrailFloorR(2.4, 2, tight!), 0.9));
  check('A5 control floor unchanged when no geometry passed (Dec 14 defaults)',
    near(partialTrailFloorR(1.6, 2), 0.3) && near(partialTrailFloorR(4, 2), 1.5));
  process.env.KALSHI_PERP_TIGHT_BANK_R = '2';
  process.env.KALSHI_PERP_TIGHT_BANK_FRAC = '0.1';
  check('A6 tight env clamps hold (bankR ≤0.8, frac ≥0.5)',
    tightBankR() === 0.8 && tightBankFrac() === 0.5);
  delete process.env.KALSHI_PERP_TIGHT_BANK_R;
  delete process.env.KALSHI_PERP_TIGHT_BANK_FRAC;
  check('A7 tight defaults restored after env clear',
    tightBankR() === 0.5 && tightBankFrac() === 0.75 && tightLockR() === 0.3 && tightTrailGivebackR() === 0.3
    && partialBankR() === 0.8 && partialBankFrac() === 0.5);
  // Tight blended honesty: bank 75% at +0.5R (sl 2% → +1.0% gross),
  // rest handed back to the +0.3R floor (+0.6% gross). Blended gross
  // = .75×1.0 + .25×0.6 = 0.9%; cost 24bps once → net 0.66%, R 0.33.
  // The audit's giveback shape books green instead of round-tripping.
  const tightClose = blendedCloseMath({
    banked: true, bankFrac: 0.75, bankGrossPct: 1.0, restGrossPct: 0.6,
    fundingPct: 0, costBps: 24, slPct: 2,
  });
  check('A8 tight giveback-to-floor books green blended (cost once)',
    near(tightClose.grossPct, 0.9) && near(tightClose.netPct, 0.66) && near(tightClose.rMultiple, 0.33),
    `net ${tightClose.netPct}% R ${tightClose.rMultiple}`);
  // Never-banked tight loser still books the honest stop (no free lunch).
  const tightStop = blendedCloseMath({
    banked: false, restGrossPct: -2, fundingPct: 0, costBps: 24, slPct: 2,
  });
  check('A9 unbanked stop books legacy −1.12R on every arm',
    near(tightStop.rMultiple, -1.12) && tightStop.legacySameExitR === null);

  // ── B. assignment ─────────────────────────────────────────────────────
  check('B1 arm↔model mapping round-trips',
    EXIT_ARMS.every((a) => exitArmForModel(exitModelForArm(a)) === a)
    && exitModelForArm('control_partial_bank') === 'partial_bank_v1'
    && exitModelForArm('tight_bank75') === 'tight_bank75_v1'
    && exitModelForArm('target_1r') === 'target_1r_v1');
  const key = { userId: 7, ticker: 'KXBTCPERP', strategy: 'breakout', direction: 'long', nowMs: 1_700_000_000_000 };
  check('B2 assignment deterministic in entry identity + minute',
    assignExitArm(key) === assignExitArm({ ...key })
    && assignExitArm(key) !== null);
  const counts = new Map<string, number>();
  const strategies = ['breakout', 'trend_following', 'structure', 'order_flow', 'volume_profile', 'funding_fade', 'orb', 'fx_sniper'];
  const tickers = ['KXBTCPERP', 'KXETHPERP', 'KXNVDA PERP'.replace(' ', ''), 'KXTSLAPERP', 'KXAAPLPERP', 'KXSOLPERP'];
  for (let i = 0; i < 600; i++) {
    const arm = assignExitArm({
      userId: 7, ticker: tickers[i % tickers.length], strategy: strategies[i % strategies.length],
      direction: i % 2 ? 'short' : 'long', nowMs: 1_700_000_000_000 + i * 61_000,
    });
    counts.set(String(arm), (counts.get(String(arm)) || 0) + 1);
  }
  const shares = EXIT_ARMS.map((a) => (counts.get(a) || 0) / 600);
  check('B3 assignment balanced across thirds on a fixture flow',
    shares.every((s) => s > 0.24 && s < 0.43), shares.map((s) => s.toFixed(2)).join('/'));
  process.env.KALSHI_PERP_EXIT_AB_TARGET1R = 'off';
  check('B4 target1r kill switch drops to a two-arm test',
    activeExitArms().length === 2 && !activeExitArms().includes('target_1r'));
  let sawTarget = false;
  for (let i = 0; i < 200; i++) {
    if (assignExitArm({ ...key, nowMs: key.nowMs + i * 61_000 }) === 'target_1r') sawTarget = true;
  }
  check('B5 no target_1r assignments while its switch is off', !sawTarget);
  delete process.env.KALSHI_PERP_EXIT_AB_TARGET1R;
  process.env.KALSHI_PERP_EXIT_AB = 'off';
  check('B6 AB kill switch stamps no arm (pre-build behaviour)', assignExitArm(key) === null);
  delete process.env.KALSHI_PERP_EXIT_AB;
  process.env.KALSHI_PERP_PARTIAL_BANK = 'off';
  check('B7 partial-bank kill switch still rules (no arm, legacy stamps)',
    assignExitArm(key) === null);
  delete process.env.KALSHI_PERP_PARTIAL_BANK;

  // ── C. verdict bar ────────────────────────────────────────────────────
  const standing = (arm: ExitArmStanding['arm'], closed: number, avgR: number | null): ExitArmStanding =>
    ({ arm, open: 0, closed, winRate: 0.3, avgR, banked: 0 });
  check('C1 min sample defaults to 50', exitArmMinSample() === 50);
  process.env.KALSHI_PERP_EXIT_AB_MIN_SAMPLE = '10';
  check('C2 env cannot lower the verdict bar under 50', exitArmMinSample() === 50);
  delete process.env.KALSHI_PERP_EXIT_AB_MIN_SAMPLE;
  const early = exitArmVerdict([
    standing('control_partial_bank', 49, -0.4),
    standing('tight_bank75', 80, 0.1),
    standing('target_1r', 80, -0.1),
  ]);
  check('C3 no leader while any arm is under 50 closes',
    early.ready === false && early.leader === null);
  const ready = exitArmVerdict([
    standing('control_partial_bank', 50, -0.4),
    standing('tight_bank75', 55, 0.1),
    standing('target_1r', 60, -0.1),
  ]);
  check('C4 leader named only at ≥50/arm, by avg R',
    ready.ready === true && ready.leader === 'tight_bank75');

  // ── D. lane split ─────────────────────────────────────────────────────
  check('D1 crypto underlyings recognised, stocks are not crypto',
    isCryptoPerpUnderlying('BTC') && isCryptoPerpUnderlying('eth')
    && !isCryptoPerpUnderlying('NVDA') && !isCryptoPerpUnderlying(null));
  check('D2 crypto + HTF-aligned is its own lane, even overnight/short',
    classifyEntryLane({ underlying: 'BTC', direction: 'short', sessionEt: 'overnight', htfState: 'aligned' }) === 'crypto_aligned'
    && classifyEntryLane({ underlying: 'ETH', direction: 'long', sessionEt: 'regular', htfState: 'aligned' }) === 'crypto_aligned');
  check('D3 stock short / overnight / both are explore-only lanes',
    classifyEntryLane({ underlying: 'NVDA', direction: 'short', sessionEt: 'regular', htfState: 'aligned' }) === 'stock_short_explore'
    && classifyEntryLane({ underlying: 'NVDA', direction: 'long', sessionEt: 'overnight', htfState: 'neutral' }) === 'overnight_explore'
    && classifyEntryLane({ underlying: 'TSLA', direction: 'short', sessionEt: 'overnight', htfState: 'neutral' }) === 'stock_short_overnight_explore'
    && classifyEntryLane({ underlying: 'BTC', direction: 'long', sessionEt: 'overnight', htfState: 'neutral' }) === 'overnight_explore');
  check('D4 ordinary setups stay standard',
    classifyEntryLane({ underlying: 'NVDA', direction: 'long', sessionEt: 'regular', htfState: 'neutral' }) === 'standard'
    && classifyEntryLane({ underlying: 'SOL', direction: 'short', sessionEt: 'regular', htfState: 'neutral' }) === 'standard');
  check('D5 explore-only lane blocks when the slice does not pick it',
    laneGateDecision({ lane: 'stock_short_explore', exploreSelected: false, exploresToday: 0 }).action === 'block');
  check('D6 explore slice lets it through under the daily cap',
    laneGateDecision({ lane: 'overnight_explore', exploreSelected: true, exploresToday: 0 }).action === 'explore');
  check('D7 daily cap blocks even a selected explore',
    laneGateDecision({ lane: 'stock_short_explore', exploreSelected: true, exploresToday: 2 }).action === 'block');
  check('D8 crypto-aligned and standard lanes always allow',
    laneGateDecision({ lane: 'crypto_aligned', exploreSelected: false, exploresToday: 99 }).action === 'allow'
    && laneGateDecision({ lane: 'standard', exploreSelected: false, exploresToday: 99 }).action === 'allow');
  process.env.KALSHI_PERP_LANE_SPLIT = 'off';
  check('D9 lane-split kill switch allows everything (stamp still lands)',
    laneGateDecision({ lane: 'stock_short_explore', exploreSelected: false, exploresToday: 0 }).action === 'allow');
  delete process.env.KALSHI_PERP_LANE_SPLIT;

  // ── E. strict dedupe ──────────────────────────────────────────────────
  const openBook = [
    { ticker: 'KXNVDA PERP'.replace(' ', ''), underlying: 'NVDA', direction: 'long' },
    { ticker: 'KXBTCPERP', underlying: 'BTC', direction: 'short' },
  ];
  check('E1 same ticker+direction is a clone, whoever opened it',
    perpCloneVerdict(openBook, 'KXNVDAPERP', 'NVDA', 'long') === 'duplicate');
  check('E2 same underlying via PERP1 spelling is still a clone',
    perpCloneVerdict(openBook, 'KXNVDAPERP1', 'NVDA', 'long') === 'duplicate');
  check('E3 opposite direction on the same name is netting',
    perpCloneVerdict(openBook, 'KXNVDAPERP', 'NVDA', 'short') === 'opposing');
  check('E4 different name passes; empty book passes',
    perpCloneVerdict(openBook, 'KXAAPLPERP', 'AAPL', 'long') === null
    && perpCloneVerdict([], 'KXAAPLPERP', 'AAPL', 'long') === null);
  check('E5 duplicate outranks opposing when both sit open',
    perpCloneVerdict([...openBook, { ticker: 'KXNVDAPERP', underlying: 'NVDA', direction: 'short' }],
      'KXNVDAPERP', 'NVDA', 'long') === 'duplicate');

  // ── F. wiring + isolation ─────────────────────────────────────────────
  check('F1 stamp columns ensured on the trades row',
    ensure.includes('exit_arm text') && ensure.includes('entry_lane text'));
  check('F2 parent insert stamps exit_model + exit_arm + entry_lane',
    lane.includes('exit_model, exit_arm, entry_lane') && lane.includes('exitModel, exitArm, entryLane'));
  check('F3 arm assigned after gates, target_1r rewrites target to net 1R',
    lane.includes('assignExitArm({') && lane.includes("exitArm === 'target_1r'")
    && lane.includes('perpNetTargetPct(effSlPct, costBps, 1)'));
  check('F4 delayed parent carries arm/lane + 1R pending target',
    lane.includes('exit_arm: exitArm, entry_lane: entryLane')
    && lane.includes("targetR: exitArm === 'target_1r' ? 1 : RR()")
    && lane.includes('parentArm ? exitModelForArm(parentArm)'));
  check('F5 variant books take no arm (legacy, pure entry comparison)',
    lane.includes('exitModelForNewEntry(!isParent)'));
  check('F6 resolver banks by stamped geometry, variant books never bank',
    lane.includes('bankGeometryForExitModel(t.exit_model)') && lane.includes('!t.variant_id')
    && lane.includes('why = bankGeom.trailReason'));
  check('F7 lane gate wired before earnings/brain with audit reasons',
    lane.includes("reason: 'lane_split'") && lane.includes("reason: 'lane_explore'")
    && lane.indexOf("reason: 'lane_split'") < lane.indexOf("reason: 'earnings'"));
  check('F8 block-log reasons registered + counted',
    brain.includes("'lane_split' | 'lane_explore'") && brain.includes("counts.get('lane_split')"));
  check('F9 native dedupe reads parent+aes book, caps stay parent-only',
    lane.includes("variant_id IS NULL OR variant_id='aes'") && lane.includes('openForDedupe')
    && lane.includes('perpCloneVerdict(openForDedupe'));
  check('F10 AES insert clone-checks the live book before opening',
    aes.includes('perpCloneVerdict(openNow') && aes.includes('dedupeStrictEnabled()'));
  check('F11 delayed-parent activation re-checks clones',
    lane.includes('delayed parent activation deduped'));
  check('F12 report carries arm/lane standings with the verdict gate',
    lane.includes('exitArmVerdict(arms)') && lane.includes('verdictReady')
    && panel.includes('exitAb') && panel.includes('Still collecting'));
  check('F13 SW bumped to vedd-v399', sw.includes('vedd-v399'));
  check('F14 live perp lane imports none of this build',
    !live.includes('kalshi-perp-upgrade') && !live.includes('exit_arm')
    && !live.includes('entry_lane'));
  const upgradeSrc = src('server/services/kalshi-perp-upgrade.ts');
  check('F15 spread cap / pool / mastery surfaces untouched by the arm module',
    !upgradeSrc.includes('spreadCapBlocks') && !upgradeSrc.includes("from './win-mind'")
    && !upgradeSrc.includes('ai-engine-budget') && !upgradeSrc.includes('shadow-live-toggles')
    && !upgradeSrc.includes('kalshi-perp-live'));

  console.log(`\n${total - failures}/${total} checks passed`);
  if (failures) process.exit(1);
}

main();
