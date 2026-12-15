/**
 * Brain stages 3-4 (live switch + Marketplace listing) — verification.
 * Run: node --import tsx/esm scripts/check-brain-stage34.ts
 * Pure logic only; no DB writes, no switch flipped. Wiring pinned by
 * source checks. The safety core under test: nothing goes live or
 * listed without the owner's explicit tap + a fresh mastered record,
 * OFF is always allowed, and the crypto auto switches are never
 * written by this module.
 */
import { readFileSync } from 'fs';
import {
  liveSwitchGate, listingGate, applyStageFlag,
  buildStrategyListingSnapshot, isStrategyMasterySnapshot,
  strategyMasteryProof, strategyListingTitle, strategyListingDescription,
  CRYPTO_AUTO_OFF_BLOCKER, LISTING_DISCLAIMER, type StageFlag,
} from '../server/services/brain-stage34';
import { computeMastery, computeGameProgress } from '../server/services/brain-self-teaching';
import { clampPrice } from '../server/services/brain-marketplace';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => {
  if (cond) { pass++; } else { fail++; console.error(`FAIL: ${name}`); }
};

const now = Date.UTC(2026, 11, 13);
const day = 86_400_000;
// Mastered + complete record: 60 trades over 35 days, avg +0.25R, 50% wins.
const masteredRows = Array.from({ length: 60 }, (_, i) => ({
  r: i % 2 === 0 ? 1 : -0.5,
  closedAtMs: now - 35 * day + i * (35 * day / 60),
}));
const mastered = computeMastery('structure', masteredRows, now, 'kalshi_perp');
ok('fixture mastered + listing ready', mastered.stage === 'mastered' && mastered.game.listingReady);
const weak = computeMastery('structure', masteredRows.slice(0, 20), now, 'kalshi_perp');
ok('fixture weak not mastered', weak.stage !== 'mastered');
// Mastered but record too young to list (all closes inside 10 days).
const youngRows = Array.from({ length: 60 }, (_, i) => ({
  r: i % 2 === 0 ? 1 : -0.5, closedAtMs: now - 10 * day + i * (10 * day / 60),
}));
const young = computeMastery('structure', youngRows, now, 'fx');
ok('fixture young mastered, record incomplete', young.stage === 'mastered' && !young.game.listingReady);

// A. Tap-only live gate
ok('ON without confirm refused 400',
  liveSwitchGate({ on: true, killSwitchOff: false, mastery: mastered }).status === 400);
ok('ON confirm:false refused',
  !liveSwitchGate({ on: true, confirm: false, killSwitchOff: false, mastery: mastered }).ok);
ok('ON mastered + confirm passes',
  liveSwitchGate({ on: true, confirm: true, killSwitchOff: false, mastery: mastered }).ok);
const weakGate = liveSwitchGate({ on: true, confirm: true, killSwitchOff: false, mastery: weak });
ok('ON not mastered refused 422 with gaps',
  weakGate.status === 422 && weakGate.gaps.length > 0 && weakGate.checklist.length > 0);
ok('ON no record refused 422',
  liveSwitchGate({ on: true, confirm: true, killSwitchOff: false, mastery: null }).status === 422);
ok('kill switch refuses ON 403',
  liveSwitchGate({ on: true, confirm: true, killSwitchOff: true, mastery: mastered }).status === 403);
ok('OFF always allowed (kill switch + no confirm + weak)',
  liveSwitchGate({ on: false, killSwitchOff: true, mastery: weak }).ok
  && liveSwitchGate({ on: false, killSwitchOff: true, mastery: null }).ok);

// B. Listing gate
ok('list mastered+complete passes', listingGate({ mastery: mastered }).ok);
const youngGate = listingGate({ mastery: young });
ok('list young record refused 422 naming window',
  youngGate.status === 422 && youngGate.gaps.some((g) => g.includes('4-week')));
ok('list weak refused 422', listingGate({ mastery: weak }).status === 422);
ok('list no record refused 422', listingGate({ mastery: null }).status === 422);

// C. Stage transitions / sellPct (pure game math)
const gLive = computeGameProgress({
  lane: 'kalshi_perp', stage: 'mastered', trades: 60, avgR: 0.25, winRate: 0.5,
  losingWeeks: 0, maxDrawdownPct: 4, firstClosedAtMs: now - 35 * day,
  lastClosedAtMs: now, nowMs: now, live: true,
});
ok('live stage + kill-switch line',
  gLive.stage === 'live' && gLive.needed.includes('live — kill switch on this card')
  && gLive.etaLabel.includes('kill switch'));
const gListed = computeGameProgress({
  lane: 'crypto', stage: 'mastered', trades: 60, avgR: 0.25, winRate: 0.5,
  losingWeeks: 0, maxDrawdownPct: 4, firstClosedAtMs: now - 35 * day,
  lastClosedAtMs: now, nowMs: now, listed: true,
});
ok('listed stage, sellPct 100, marketplace line',
  gListed.stage === 'listed' && gListed.sellPct === 100
  && gListed.sellNeeded.includes('listed in Marketplace — unlist from this card'));
const gBoth = computeGameProgress({
  lane: 'crypto', stage: 'mastered', trades: 60, avgR: 0.25, winRate: 0.5,
  losingWeeks: 0, maxDrawdownPct: 4, firstClosedAtMs: now - 35 * day,
  lastClosedAtMs: now, nowMs: now, live: true, listed: true,
});
ok('live+listed shows listed, keeps kill-switch line',
  gBoth.stage === 'listed' && gBoth.sellPct === 100 && gBoth.livePct === 100
  && gBoth.needed.includes('live — kill switch on this card'));

// D. Flag merge into mastery (monitor layer)
const flag = (patch: Partial<StageFlag>): StageFlag => ({
  lane: 'kalshi_perp', strategy: 'structure', liveEnabled: false,
  liveSince: null, listingId: null, listedAt: null, updatedAt: null, ...patch,
});
ok('no flag = untouched stage', applyStageFlag(mastered, null).game.stage === 'mastered');
ok('empty flag = untouched stage', applyStageFlag(mastered, flag({})).game.stage === 'mastered');
const mergedLive = applyStageFlag(mastered, flag({ liveEnabled: true, liveSince: new Date(now).toISOString() }));
ok('live flag merges', mergedLive.game.stage === 'live' && mergedLive.stageFlag?.liveEnabled === true);
const mergedListed = applyStageFlag(mastered, flag({ listingId: 42, listedAt: new Date(now).toISOString() }));
ok('listed flag merges, sellPct 100',
  mergedListed.game.stage === 'listed' && mergedListed.game.sellPct === 100
  && mergedListed.stageFlag?.listingId === 42);

// E. Listing snapshot accuracy from the fixture record
const history = [
  { action: 'live_on', ok: false, at: new Date(now - 2 * day).toISOString() },
  { action: 'live_on', ok: true, at: new Date(now - day).toISOString() },
];
const snap = buildStrategyListingSnapshot({ lane: 'kalshi_perp', mastery: mastered, stageHistory: history, nowMs: now });
ok('snapshot kind/lane/strategy',
  snap.kind === 'strategy_mastery' && snap.lane === 'kalshi_perp' && snap.strategy === 'structure');
ok('snapshot record exact',
  snap.record.trades === mastered.trades && snap.record.avgR === mastered.avgR
  && snap.record.winRate === mastered.winRate
  && snap.record.maxDrawdownPct === mastered.maxDrawdownPct
  && snap.record.losingWeeks === mastered.losingWeeks
  && snap.record.firstClosedAt === new Date(mastered.firstClosedAtMs!).toISOString()
  && snap.record.lastClosedAt === new Date(mastered.lastClosedAtMs!).toISOString());
ok('snapshot carries history + lessons + disclaimer',
  snap.stageHistory.length === 2 && Array.isArray(snap.lessons.checklist)
  && snap.disclaimer === LISTING_DISCLAIMER && snap.frozenAt === new Date(now).toISOString());
ok('snapshot guard accepts object, rejects rows array',
  isStrategyMasterySnapshot(snap) && !isStrategyMasterySnapshot([snap]) && !isStrategyMasterySnapshot(null));
const proof = strategyMasteryProof(snap);
ok('proof returns record', !!proof && proof.kind === 'strategy_mastery'
  && proof.tradeCount === mastered.trades && proof.avgR === mastered.avgR
  && proof.proofType === 'shadow');
ok('proof null for trade-row snapshots', strategyMasteryProof([{ symbol: 'EURUSD' }]) === null);
const desc = strategyListingDescription('kalshi_perp', mastered);
ok('description: real record, no deployable copy, disclaimer, no profit promise',
  desc.includes(`${mastered.trades} closed shadow trades`)
  && desc.includes('does NOT give you a deployable copy')
  && desc.includes('does not guarantee'));
ok('title names lane + strategy', strategyListingTitle('sol', 'momentum').includes('momentum'));
ok('price clamp bounds', clampPrice(1) === 5 && clampPrice(9999) === 500 && clampPrice(100) === 100);
ok('crypto auto-off blocker wording', CRYPTO_AUTO_OFF_BLOCKER.includes('auto execution switches are OFF (your order)'));

// F. Wiring + safety pins (source)
const svc = readFileSync('server/services/brain-stage34.ts', 'utf8');
const routes = readFileSync('server/routes.ts', 'utf8');
const panel = readFileSync('client/src/components/brain-monitor-panel.tsx', 'utf8');
ok('kill switch env present', svc.includes('BRAIN_LIVE_SWITCH'));
ok('kalshi wires existing arm + readiness',
  svc.includes('setKalshiPerpArmed(userId, strategy, true)')
  && svc.includes('getKalshiPerpReadiness'));
ok('crypto wires existing toggle + strategy list',
  svc.includes('flipCryptoLiveToggle(userId, strategy, true)')
  && svc.includes('CRYPTO_LIVE_STRATEGIES'));
ok('auto switches read-only in module (SELECT, never UPDATE)',
  svc.includes('SELECT enable_auto_execution, defi_auto_trade_enabled')
  && !/UPDATE\s+cryptocom_engine_configs/i.test(svc));
ok('no order path in module', !/placeOrder|submitOrder|createOrder/i.test(svc));
ok('audit + flags tables ensured',
  svc.includes('brain_strategy_stage_flags') && svc.includes('brain_stage_audit')
  && svc.includes('PRIMARY KEY (user_id, lane, strategy)'));
ok('listing via storage.createBrainListing', svc.includes('storage.createBrainListing'));
ok('routes auth-gated',
  ['"/api/brain-monitor/live-switch"', '"/api/brain-monitor/list-strategy"', '"/api/brain-monitor/unlist-strategy"']
    .every((r) => routes.includes(r)));
ok('purchase grant guards strategy_mastery before generic import',
  routes.indexOf("listing.snapshotData.kind === 'strategy_mastery'", routes.indexOf('grantBrainListingToBuyer'))
    < routes.indexOf('storage.importBrainDataSnapshot(buyerId'));
ok('proof branch in enrich', routes.includes('strategyMasteryProof(listing.snapshotData)'));
ok('panel: confirm modal + kill switch + price modal',
  panel.includes('Confirm — switch it live') && panel.includes('Kill switch')
  && panel.includes('Publish listing') && panel.includes('confirm: true'));
ok('panel: sol/fx real-gate honesty + crypto auto-off warning',
  panel.includes('Sol per-strategy live gate') && panel.includes('FX per-strategy live gate')
  && panel.includes('auto-execution switches stay OFF'));
const monitor = readFileSync('server/services/brain-self-teaching.ts', 'utf8');
ok('monitor merges flags', monitor.includes('applyStageFlag') && monitor.includes('listStageFlags'));
const sw = readFileSync('client/public/sw.js', 'utf8');
ok('SW bumped v366', sw.includes("CACHE_VERSION = 'vedd-v366'"));
const stage34 = readFileSync('server/services/brain-stage34.ts', 'utf8');
ok('param $5 typed (live-switch bug)', stage34.includes('$5::int IS NOT NULL') && stage34.includes('$4::boolean'));
ok('prop_confirm intent-only honesty', stage34.includes("startsWith('prop_confirm')") && stage34.includes('records intent only'));
ok('panel strategy labels', panel.includes('ORB Breakout — MT5 prop-confirm') && panel.includes('strategyLabel(m.strategy)'));
ok('mastery de-double-counts prop_confirm', monitor.includes("coalesce(mode,'') <> 'prop_confirm'"));

console.log(`check-brain-stage34: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
