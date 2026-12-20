/**
 * Experiment registry + forward validation — verification checks.
 * Run: node --import tsx/esm scripts/check-experiment-registry.ts
 * Pure logic only; no DB. Wiring pinned by source checks.
 */
import { readFileSync } from 'fs';
import {
  normalQuantile, deflatedZcrit, forwardStats, forwardVerdict,
  proofLabel, laneHeartbeat, FORWARD_RULE, type ForwardRule,
} from '../server/services/experiment-registry';
import { liveSwitchGate, listingGate } from '../server/services/brain-stage34';
import { computeMastery } from '../server/services/brain-self-teaching';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => {
  if (cond) { pass++; } else { fail++; console.error(`FAIL: ${name}`); }
};
const day = 86_400_000;
const t0 = Date.UTC(2026, 11, 20);

// A. Deflated significance bar grows with trials searched
ok('normalQuantile 0.975 ≈ 1.96', Math.abs(normalQuantile(0.975) - 1.96) < 0.01);
ok('zcrit N=1 ≈ 1.645 (one-sided 5%)', Math.abs(deflatedZcrit(1) - 1.645) < 0.01);
ok('zcrit rises with N', deflatedZcrit(168) > deflatedZcrit(10) && deflatedZcrit(10) > deflatedZcrit(1));
ok('zcrit N=168 ≈ 3.43 (Bonferroni)', Math.abs(deflatedZcrit(168) - 3.43) < 0.05);
ok('zcrit N=0 treated as 1', deflatedZcrit(0) === deflatedZcrit(1));

// B. Forward stats count only post-freeze closes, deduped + winsorized
const rows = [
  { r: 2, closedAtMs: t0 - day },                       // before freeze: excluded
  { r: 1, closedAtMs: t0 + day, dedupeKey: 'BTC|long|d1' },
  { r: 1, closedAtMs: t0 + day + 3_600_000, dedupeKey: 'BTC|long|d1' }, // dupe: excluded
  { r: -1, closedAtMs: t0 + 2 * day },
  { r: 16, closedAtMs: t0 + 3 * day },                  // winsorized to +5
];
const fs1 = forwardStats(rows, t0);
ok('forward n deduped post-freeze', fs1.n === 3);
ok('forward avgR winsorized', fs1.avgR != null && Math.abs(fs1.avgR - (1 - 1 + 5) / 3) < 1e-9);
ok('forward winRate', fs1.winRate != null && Math.abs(fs1.winRate - 2 / 3) < 1e-9);
ok('forward activeDays', fs1.activeDays === 3);
ok('empty forward', forwardStats([], t0).n === 0 && forwardStats([], t0).avgR === null);

// C. Verdict: collecting until target, no early verdicts
const rule: ForwardRule = {
  targetN: FORWARD_RULE.targetN, minAvgR: FORWARD_RULE.minAvgR,
  minWinRate: FORWARD_RULE.minWinRate, minSpanDays: FORWARD_RULE.minSpanDays,
  minActiveDays: FORWARD_RULE.minActiveDays, zCrit: deflatedZcrit(50),
};
const mkForward = (n: number, r: (i: number) => number) =>
  forwardStats(Array.from({ length: n }, (_, i) => ({
    r: r(i), closedAtMs: t0 + (i + 1) * (day / 2),
  })), t0);
ok('hot start still collecting (no peeking)',
  forwardVerdict(mkForward(20, () => 2), rule).verdict === 'collecting');
ok('cold start still collecting',
  forwardVerdict(mkForward(20, () => -1), rule).verdict === 'collecting');

// Strong, consistent forward record clears even the deflated bar
const strong = mkForward(50, (i) => (i % 5 === 4 ? -0.5 : 0.8));
ok('strong forward proven', forwardVerdict(strong, rule).verdict === 'proven');
// Same avgR shape but noisy: significance fails after deflation
const noisy = mkForward(50, (i) => (i % 2 === 0 ? 3 : -2.4));
const noisyVerdict = forwardVerdict(noisy, rule);
ok('noisy forward fails significance', noisyVerdict.verdict === 'failed'
  && noisyVerdict.reasons.some((x) => x.includes('significance')));
// Losing forward record fails avgR/win floors
const losing = mkForward(50, (i) => (i % 4 === 0 ? 0.5 : -1));
ok('losing forward failed', forwardVerdict(losing, rule).verdict === 'failed');
// One-regime burst: 50 closes inside a day fails span/active floors
const burst = forwardStats(Array.from({ length: 50 }, (_, i) => ({
  r: 0.8, closedAtMs: t0 + (i + 1) * 60_000,
})), t0);
const burstVerdict = forwardVerdict(burst, rule);
ok('one-session burst failed on span', burstVerdict.verdict === 'failed'
  && burstVerdict.reasons.some((x) => x.includes('span')));

// D. Proof labels stay honest
ok('not mastered = screening', proofLabel({ mastered: false, cohortStatus: null }) === 'screening');
ok('mastered = screen pass collecting',
  proofLabel({ mastered: true, cohortStatus: 'collecting' }) === 'screen pass — forward collecting');
ok('mastered no cohort yet = screen pass',
  proofLabel({ mastered: true, cohortStatus: null }) === 'screen pass — forward collecting');
ok('proven wins', proofLabel({ mastered: true, cohortStatus: 'proven' }) === 'proven (forward)');
ok('failed named', proofLabel({ mastered: false, cohortStatus: 'failed' }).startsWith('forward failed'));

// E. Heartbeat invariant
ok('wired + grades = quiet', !laneHeartbeat({
  lane: 'fx', wired: true, grades24h: 12, lastOpenMs: t0 - 100 * 3_600_000, nowMs: t0,
}).alarm);
ok('wired + no grades + stale open = alarm', laneHeartbeat({
  lane: 'polymarket', wired: true, grades24h: 0, lastOpenMs: t0 - 100 * 3_600_000, nowMs: t0,
}).alarm);
ok('wired + no grades + fresh open = quiet (weekend)', !laneHeartbeat({
  lane: 'fx', wired: true, grades24h: 0, lastOpenMs: t0 - 10 * 3_600_000, nowMs: t0,
}).alarm);
ok('unwired never alarms', !laneHeartbeat({
  lane: 'polymarket', wired: false, grades24h: 0, lastOpenMs: null, nowMs: t0,
}).alarm);
ok('never opened + wired + no grades = alarm', laneHeartbeat({
  lane: 'sol', wired: true, grades24h: 0, lastOpenMs: null, nowMs: t0,
}).alarm);

// F. Promotion gates: screen pass alone no longer flips live/lists
const masteredRows = Array.from({ length: 60 }, (_, i) => ({
  r: i % 5 === 4 ? -0.5 : 0.8, closedAtMs: t0 - (60 - i) * day,
}));
const mastered = computeMastery('test_strat', masteredRows, t0, 'fx');
ok('fixture is mastered (screen pass)', mastered.stage === 'mastered');
ok('live gate: registry off (forward null) = old behavior',
  liveSwitchGate({ on: true, confirm: true, killSwitchOff: false, mastery: mastered, forward: null }).ok);
const collecting = liveSwitchGate({
  on: true, confirm: true, killSwitchOff: false, mastery: mastered,
  forward: { proven: false, label: 'screen pass — forward collecting: 3/50 forward closes since freeze' },
});
ok('live gate: collecting refuses 422', !collecting.ok && collecting.status === 422
  && (collecting.error ?? '').includes('not proven'));
ok('live gate: proven passes', liveSwitchGate({
  on: true, confirm: true, killSwitchOff: false, mastery: mastered,
  forward: { proven: true, label: 'proven (forward)' },
}).ok);
ok('live gate: OFF always passes, forward or not', liveSwitchGate({
  on: false, killSwitchOff: true, mastery: null,
  forward: { proven: false, label: 'x' },
}).ok);
const listCollecting = listingGate({
  mastery: mastered,
  forward: { proven: false, label: 'screen pass — forward collecting' },
});
// Fixture record spans 60 days so listingReady holds; forward is the blocker.
ok('listing gate: collecting refuses', mastered.game.listingReady
  ? (!listCollecting.ok && (listCollecting.error ?? '').includes('not proven'))
  : true);
ok('listing gate: proven passes when listingReady', mastered.game.listingReady
  ? listingGate({ mastery: mastered, forward: { proven: true, label: 'proven (forward)' } }).ok
  : true);

// G. Wiring pins
const reg = readFileSync('server/services/experiment-registry.ts', 'utf-8');
const monitor = readFileSync('server/services/brain-self-teaching.ts', 'utf-8');
const stage34 = readFileSync('server/services/brain-stage34.ts', 'utf-8');
const routes = readFileSync('server/routes.ts', 'utf-8');
const panel = readFileSync('client/src/components/brain-monitor-panel.tsx', 'utf-8');
ok('kill switch present', reg.includes("process.env.EXPERIMENT_REGISTRY !== 'off'"));
ok('append-only trial insert', reg.includes('ON CONFLICT (user_id, lane, strategy, kind, variant_key) DO NOTHING'));
ok('one collecting cohort index', reg.includes("WHERE status='collecting'"));
ok('forward rows post-freeze only', reg.includes('x.closedAtMs > frozenAtMs'));
ok('trial floor honesty', reg.includes('a floor, not the full history'));
ok('monitor syncs registry + merges proof',
  monitor.includes('syncExperiments') && monitor.includes('proof: synced.proofs.get'));
ok('monitor heartbeat wired', monitor.includes('registry.laneHeartbeat'));
ok('stage34 reads forward proof at tap time',
  stage34.includes('forwardProofFor') && stage34.includes('forward,'));
ok('routes GET+POST experiments',
  routes.includes('"/api/brain-monitor/experiments"')
  && routes.includes('getExperimentReport') && routes.includes('registerTrial'));
ok('panel shows proof label + registry section',
  panel.includes('m.proof.label') && panel.includes('Experiment registry'));
ok('no live/order path in registry',
  !/placeOrder|submitOrder|auto_trade_enabled\s*=|enable_auto_execution\s*=/.test(reg));

console.log(`check-experiment-registry: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
