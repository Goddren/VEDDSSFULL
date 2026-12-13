/**
 * Sol + FX per-strategy live gates — verification.
 * Run: node --import tsx/esm scripts/check-sol-fx-live-gates.ts
 * Pure logic + source wiring pins; no DB writes, nothing flipped.
 * Safety core: default OFF blocks live, mastered+tap+flag is the only
 * way through, kill (flag off) blocks again instantly, paper/shadow
 * paths carry no consult, exits carry no consult.
 */
import { readFileSync } from 'fs';
import {
  evaluateSolFxGate, fxGateKeys, normalizeGateKey, fxReadinessFromCache,
} from '../server/services/sol-fx-live-gates';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => {
  if (cond) { pass++; } else { fail++; console.error(`FAIL: ${name}`); }
};

// A. Default OFF — no flags, even mastered, blocks live.
const mastered = new Set(['momentum_surfer', 'ai', 'trend']);
ok('sol default OFF blocks (mastered, no tap)',
  !evaluateSolFxGate({ gatesOn: true, lane: 'sol', keys: ['momentum_surfer'], flags: {}, mastered }).allowed);
ok('fx default OFF blocks (mastered family, no tap)',
  !evaluateSolFxGate({ gatesOn: true, lane: 'fx', keys: ['momentum', 'ai'], flags: {}, mastered }).allowed);
ok('default OFF reason names the live tap',
  evaluateSolFxGate({ gatesOn: true, lane: 'sol', keys: ['momentum_surfer'], flags: {}, mastered })
    .reason.includes('live tap'));

// B. Mastered + tap (flag on) is the only way through.
const solOn = evaluateSolFxGate({
  gatesOn: true, lane: 'sol', keys: ['momentum_surfer'],
  flags: { momentum_surfer: true }, mastered,
});
ok('sol mastered + flag on passes', solOn.allowed && solOn.matchedKey === 'momentum_surfer');
const fxOn = evaluateSolFxGate({
  gatesOn: true, lane: 'fx', keys: ['momentum', 'ai'],
  flags: { ai: true }, mastered,
});
ok('fx mastered family + flag on passes', fxOn.allowed && fxOn.matchedKey === 'ai');

// C. Flag on but mastery slipped → blocked, reason says so.
const slipped = evaluateSolFxGate({
  gatesOn: true, lane: 'sol', keys: ['momentum_surfer'],
  flags: { momentum_surfer: true }, mastered: new Set(),
});
ok('flag on + mastery slipped blocks', !slipped.allowed && slipped.reason.includes('no longer mastered'));

// D. Kill per strategy: flag flipped off blocks the next consult.
ok('kill (flag off) blocks again',
  !evaluateSolFxGate({
    gatesOn: true, lane: 'sol', keys: ['momentum_surfer'],
    flags: { momentum_surfer: false }, mastered,
  }).allowed);
ok('other strategy flag does not leak',
  !evaluateSolFxGate({
    gatesOn: true, lane: 'sol', keys: ['dip_sniper'],
    flags: { momentum_surfer: true }, mastered: new Set(['dip_sniper', 'momentum_surfer']),
  }).allowed);

// E. Kill-switch env bypass is explicit and labeled.
const bypass = evaluateSolFxGate({ gatesOn: false, lane: 'fx', keys: ['ai'], flags: {}, mastered: new Set() });
ok('env bypass passes + labels itself', bypass.allowed && bypass.reason.includes('BRAIN_SOL_FX_LIVE_GATES=off'));

// F. FX key mapping — own strategy + origin family; ORB/model own-only.
ok('ai decision keys', JSON.stringify(fxGateKeys({ strategy: 'Momentum' })) === JSON.stringify(['momentum', 'ai']));
ok('rules decision keys', JSON.stringify(fxGateKeys({ strategy: 'sniper', decisionLane: 'rules' })) === JSON.stringify(['sniper', 'trend']));
ok('orb own key only', JSON.stringify(fxGateKeys({ strategy: 'orb_breakout' })) === JSON.stringify(['orb_breakout']));
ok('fx model own key only', JSON.stringify(fxGateKeys({ strategy: 'fx_model_m2_trend' })) === JSON.stringify(['fx_model_m2_trend']));
ok('normalize keys', normalizeGateKey(' Momentum Surfer ') === 'momentum_surfer');

// G. FX readiness — MT5 connected / fresh balance honesty.
const now = Date.UTC(2026, 11, 13, 6, 0, 0);
const noMt5 = fxReadinessFromCache(undefined, now);
ok('no MT5 → blocker', !noMt5.mt5Connected && noMt5.blockers.some((b) => b.includes('not connected')));
const stale = fxReadinessFromCache(
  { '123_mt5': { balance: 500, lastUpdated: new Date(now - 40 * 60_000).toISOString() } }, now);
ok('stale balance → blocker with age', stale.mt5Connected && !stale.freshBalance
  && stale.balanceAgeMin === 40 && stale.blockers.some((b) => b.includes('stale')));
const fresh = fxReadinessFromCache(
  { balance: 500, lastUpdated: new Date(now - 5 * 60_000).toISOString() }, now);
ok('fresh balance → no blockers', fresh.mt5Connected && fresh.freshBalance && fresh.blockers.length === 0);

// H. Wiring pins — consult inside existing live paths only.
const gates = readFileSync('server/services/sol-fx-live-gates.ts', 'utf8');
const sol = readFileSync('server/services/sol-engine.ts', 'utf8');
const fx = readFileSync('server/services/live-trading-engine.ts', 'utf8');
const stage34 = readFileSync('server/services/brain-stage34.ts', 'utf8');
const panel = readFileSync('client/src/components/brain-monitor-panel.tsx', 'utf8');

ok('sol consult in live-signal path', sol.includes('consultSolFxLiveGate')
  && sol.includes("lane: 'sol'") && sol.includes('per-strategy gate'));
ok('sol consult before server buy', sol.indexOf('consultSolFxLiveGate') < sol.indexOf('executeServerSideBuy(userId, sig, state)'));
ok('fx consult in processDecision live path', fx.includes('consultSolFxLiveGate')
  && fx.includes("lane: 'fx'") && fx.includes('fxGateKeys(decision)'));
ok('fx consult after paper intercept, before shield broadcast',
  fx.indexOf('consultSolFxLiveGate') > fx.indexOf('paper mode — skip live MT5 broadcast')
  && fx.indexOf('consultSolFxLiveGate') < fx.indexOf('Drawdown Shield Lot Override'));
ok('stage34 sol/fx arm real gate (no intent-only)',
  stage34.includes('SOL_GATE_NOTE') && stage34.includes('FX_GATE_NOTE')
  && !stage34.includes('SOL_BLOCKER') && !stage34.includes('FX_BLOCKER')
  && stage34.includes('getFxReadiness') && stage34.includes('getSolReadiness'));
ok('panel copy matches real gates',
  panel.includes('Sol per-strategy live gate') && panel.includes('FX per-strategy live gate')
  && !panel.includes('intent only'));
ok('flags default OFF (absent row = off) + uncached flag read',
  gates.includes('brain_strategy_stage_flags') && gates.includes('live_enabled === true'));
ok('fail-closed consult', gates.includes('blocked rather than guessed'));
ok('block audit throttled', gates.includes('live_gate_block') && gates.includes('BLOCK_AUDIT_THROTTLE_MS'));
ok('no order path / sizing in gate module',
  !/placeOrder|sendRawTransaction|broadcastMT5Signal|lotSize|sizeSOL/.test(gates));
ok('exits not gated (no consult in confirm/exit paths)',
  !sol.slice(sol.indexOf('export function confirmLiveTrade')).includes('consultSolFxLiveGate'));
const sw = readFileSync('client/public/sw.js', 'utf8');
ok('SW bumped v349', sw.includes("CACHE_VERSION = 'vedd-v349'"));

console.log(`check-sol-fx-live-gates: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
