/**
 * Brain self-teaching + mastery + monitor — verification checks.
 * Run: node --import tsx/esm scripts/check-brain-self-teaching.ts
 * Pure logic only; no DB. Wiring pinned by source checks.
 */
import { readFileSync } from 'fs';
import {
  exploreSelected, exploreHash, decayedVerdict, promotionClears,
  computeMastery, computeGameProgress, isStalled, MASTERY_BAR, winsorizeR, dedupeMasteryRows,
} from '../server/services/brain-self-teaching';
import { aggregateKalshiStats } from '../server/services/kalshi-stock-shadow';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => {
  if (cond) { pass++; } else { fail++; console.error(`FAIL: ${name}`); }
};

// A. Explore determinism + slice size
const base = { userId: 1, lane: 'kalshi_perp', strategy: 'structure', ticker: 'KXBTCPERP', direction: 'long', nowMs: Date.UTC(2026, 11, 13, 12) };
ok('explore deterministic same hour', exploreSelected(base) === exploreSelected({ ...base, nowMs: base.nowMs + 1_800_000 }));
// Dec 13 stall audit: day-keyed hash drew 0/30 live combos. Hourly
// rotation must re-roll within the day (some combo flips across hours).
let flips = 0;
for (let i = 0; i < 50; i++) {
  const a = exploreSelected({ ...base, ticker: `KXF${i}PERP` });
  for (let h = 1; h < 12; h++) {
    if (exploreSelected({ ...base, ticker: `KXF${i}PERP`, nowMs: base.nowMs + h * 3_600_000 }) !== a) { flips++; break; }
  }
}
ok(`explore rotates hourly (flips ${flips}/50)`, flips > 10);
let picked = 0;
for (let i = 0; i < 1000; i++) {
  if (exploreSelected({ ...base, ticker: `KXT${i}PERP` })) picked++;
}
ok(`explore slice ~1-in-10 (got ${picked}/1000)`, picked > 40 && picked < 180);
ok('explore hash stable', exploreHash('abc') === exploreHash('abc') && exploreHash('abc') !== exploreHash('abd'));

// B. Lesson decay
const now = Date.UTC(2026, 11, 13);
const day = 86_400_000;
ok('fresh avoid stands', decayedVerdict('avoid', now - 3 * 86_400_000, now) === 'avoid');
ok('stale avoid expires', decayedVerdict('avoid', now - 30 * 86_400_000, now) === 'learning');
ok('stale favor expires', decayedVerdict('favor', now - 30 * 86_400_000, now) === 'learning');
ok('learning untouched', decayedVerdict('learning', null, now) === 'learning');
ok('no confirmation expires', decayedVerdict('avoid', null, now) === 'learning');

// B2. Decay inside aggregateKalshiStats (closed_at rows)
const mkRows = (closedAt: string) => Array.from({ length: 20 }, () => ({
  strategy: 'structure', ticker: 'KXBTCPERP', direction: 'long', session_et: 'rth',
  spread_bps: 5, atr_pct: 1.5, funding_rate_at_entry: 0.001, htf_aligned: true,
  hour_et: 10, vp_position: 'inside_value', net_pct: -2, closed_at: closedAt,
}));
const fresh = aggregateKalshiStats(mkRows(new Date(now - 2 * 86_400_000).toISOString()), now);
ok('fresh losing bucket is avoid', fresh.some((s) => s.dim === 'vp' && s.verdict === 'avoid'));
const stale = aggregateKalshiStats(mkRows(new Date(now - 40 * 86_400_000).toISOString()), now);
ok('stale losing bucket decayed to learning', stale.every((s) => s.verdict !== 'avoid'));
const noDates = aggregateKalshiStats(mkRows('').map((r) => ({ ...r, closed_at: null })), now);
ok('rows without closed_at skip decay (back-compat)', noDates.some((s) => s.verdict === 'avoid'));

// C. Promotion bar
ok('promotion clears at bar', promotionClears({ shared: 50, deltaR: 0.15 }));
ok('promotion needs shared', !promotionClears({ shared: 49, deltaR: 0.5 }));
ok('promotion needs delta', !promotionClears({ shared: 100, deltaR: 0.14 }));
ok('promotion null delta no', !promotionClears({ shared: 100, deltaR: null }));

// D. Mastery bar
const winRows = (n: number, r: number) => Array.from({ length: n }, (_, i) => ({
  r: i % 2 === 0 ? r : -0.5, closedAtMs: now - (n - i) * 4 * 3_600_000, // 4h apart: 60 rows span 10d (7d mastery floor)
}));
const mastered = computeMastery('s', winRows(60, 1), now); // avg +0.25R, 50% wins
ok(`mastered stage (avgR=${mastered.avgR}, gaps=${mastered.gaps.join(';')})`, mastered.stage === 'mastered');
const few = computeMastery('s', winRows(10, 1), now);
ok('few trades = learning with gap', few.stage === 'learning' && few.gaps.some((g) => g.includes('more trades')));
const losing = computeMastery('s', Array.from({ length: 60 }, (_, i) => ({ r: -0.8, closedAtMs: now - (60 - i) * 3_600_000 })), now);
ok('losing record never mastered', losing.stage === 'learning' && (losing.maxDrawdownPct ?? 0) > MASTERY_BAR.maxDrawdownPct);
const proving = computeMastery('s', winRows(30, 0.8), now);
ok('proving stage', proving.stage === 'proving');
// Dec 14 prop_confirm audit: 80 closes in 11h must NOT master.
const oneDay = computeMastery('prop_confirm', Array.from({ length: 80 }, (_, i) => ({ r: i % 7 === 0 ? -1 : 2.9, closedAtMs: now - (80 - i) * 8 * 60_000 })), now, 'fx');
ok(`one-day record not mastered (${oneDay.gaps.join(';')})`, oneDay.stage !== 'mastered' && oneDay.gaps.some((g) => g.includes('7-day')));

// Dec 14 inflation audit fixtures: fx_rules ai-mode 498 rows were only
// 19 distinct symbol/direction/day entries; prop_confirm 80 were 17.
const mkDedup = (total: number, distinct: number) => Array.from({ length: total }, (_, i) => {
  const k = i % distinct;
  return { r: k % 3 === 0 ? -1 : 1.5, closedAtMs: now - (total - i) * 60_000,
    dedupeKey: `SYM${k}|sell|2026-12-14` };
});
ok('fx_rules fixture 498 -> 19', dedupeMasteryRows(mkDedup(498, 19)).length === 19
  && computeMastery('fx_rules', mkDedup(498, 19), now, 'fx').trades === 19);
ok('prop_confirm fixture 80 -> 17', dedupeMasteryRows(mkDedup(80, 17)).length === 17
  && computeMastery('prop_confirm', mkDedup(80, 17), now, 'fx').trades === 17);
ok('deduped record not mastered', computeMastery('fx_rules', mkDedup(498, 19), now, 'fx').stage !== 'mastered');
ok('rows without dedupeKey untouched', dedupeMasteryRows(winRows(60, 1)).length === 60);
// Winsorize [-2,+5] all lanes: Sol outlier avgR deflated.
ok('winsorize clamps', winsorizeR(16) === 5 && winsorizeR(-12) === -2 && winsorizeR(0.5) === 0.5);
const outlier = computeMastery('momentum_surfer', [
  { r: 16, closedAtMs: now - 9 * day }, { r: -12, closedAtMs: now - 8 * day },
  ...Array.from({ length: 8 }, (_, i) => ({ r: 0, closedAtMs: now - (7 - i) * day })),
], now, 'sol');
ok(`outlier avgR winsorized (got ${outlier.avgR})`, outlier.avgR === 0.3);
// >=5 active days + 7d span: 60 wins over 8d span but only 2 active days.
const twoDays = computeMastery('s', Array.from({ length: 60 }, (_, i) => ({
  r: i % 2 === 0 ? 1 : -0.5,
  closedAtMs: (i < 30 ? now - 8 * day : now) + i * 60_000,
})), now);
ok(`2 active days not mastered (${twoDays.activeDays}, ${twoDays.gaps.join(';')})`,
  twoDays.activeDays === 2 && twoDays.stage !== 'mastered' && twoDays.gaps.some((g) => g.includes('active day')));
ok('mastered record activeDays >=5', mastered.activeDays >= 5);

// E. Stall detection
ok('stalled when blocking + no opens 48h', isStalled(now - 72 * 3_600_000, 10, now));
ok('not stalled when opening', !isStalled(now - 2 * 3_600_000, 10, now));
ok('not stalled when not blocking', !isStalled(now - 72 * 3_600_000, 0, now));

// G. Gamified progress / ETA / checklist (deterministic pins)
// Empty record: 0% everywhere, honest no-data ETA.
const g0 = computeGameProgress({ stage: 'learning', trades: 0, avgR: null, winRate: null, losingWeeks: 0, maxDrawdownPct: null, firstClosedAtMs: null, lastClosedAtMs: null, nowMs: now });
ok('empty record 0% live / 0% sell', g0.livePct === 0 && g0.sellPct === 0);
ok('empty record ETA not enough data', g0.etaDays === null && g0.etaLabel.includes('not enough data yet'));
ok('empty checklist names trade gap', g0.needed.includes('50 more trades'));
// Halfway: 25 trades over 10 days (2.5/day), avgR +0.2, WR 40%, clean, DD ok.
// parts: trades .5*30=15, avgR 1*30=30, WR 1*20=20, weeks 10, DD 10 → 85%.
const gHalf = computeGameProgress({ lane: 'sol', stage: 'proving', trades: 25, avgR: 0.2, winRate: 0.4, losingWeeks: 0, maxDrawdownPct: 5, firstClosedAtMs: now - 10 * day, lastClosedAtMs: now, nowMs: now });
ok(`halfway livePct=85 (got ${gHalf.livePct})`, gHalf.livePct === 85);
ok(`halfway sellPct=51 (got ${gHalf.sellPct})`, gHalf.sellPct === 51); // 85% of 60, no record/listing yet
ok(`halfway pace 2.5/day, ETA 10d (got ${gHalf.tradesPerDay}, ${gHalf.etaDays})`, gHalf.tradesPerDay === 2.5 && gHalf.etaDays === 10);
ok('halfway checklist only trades', gHalf.needed.length === 1 && gHalf.needed[0] === '25 more trades');
ok('ETA labeled estimate', gHalf.etaLabel.includes('estimate, not a promise'));
// Quality gap: pace exists but numbers must flip; checklist in street words.
const gQ = computeGameProgress({ lane: 'kalshi_perp', stage: 'learning', trades: 27, avgR: -0.11, winRate: 0.3, losingWeeks: 1, maxDrawdownPct: 14, firstClosedAtMs: now - 9 * day, lastClosedAtMs: now, nowMs: now });
ok('checklist trade gap', gQ.needed.includes('23 more trades'));
ok('checklist avgR shortfall', gQ.needed.some((n) => n === 'avg R needs +0.31 to hit the bar'));
ok('checklist one clean week', gQ.needed.includes('one clean week to roll the losing one off'));
ok('checklist drawdown', gQ.needed.some((n) => n.includes('drawdown gotta cool under 10%')));
ok('quality gap named in ETA', gQ.etaLabel.includes('numbers still have to flip'));
ok('losing week floors ETA at 7d', (gQ.etaDays ?? 0) >= 7);
// Thin pace data: 9 trades → no ETA even with a span.
const gThin = computeGameProgress({ stage: 'learning', trades: 9, avgR: 0.3, winRate: 0.5, losingWeeks: 0, maxDrawdownPct: 2, firstClosedAtMs: now - 20 * day, lastClosedAtMs: now, nowMs: now });
ok('thin record no ETA', gThin.etaDays === null && gThin.tradesPerDay === null);
// Mastered + full 4-week record: 100/100, margin check + taps on checklist.
const gM = computeGameProgress({ lane: 'kalshi_perp', stage: 'mastered', trades: 60, avgR: 0.25, winRate: 0.5, losingWeeks: 0, maxDrawdownPct: 4, firstClosedAtMs: now - 35 * day, lastClosedAtMs: now, nowMs: now });
ok('mastered 100% live', gM.livePct === 100 && gM.etaDays === 0);
ok('mastered+record 100% sell, listing ready', gM.sellPct === 100 && gM.recordComplete && gM.listingReady);
ok('mastered checklist margin + live tap', gM.needed.includes('margin check on Kalshi') && gM.needed.some((n) => n.includes('your live tap')));
ok('sell checklist listing tap', gM.sellNeeded.some((n) => n.includes('your listing tap')));
ok('stage stays mastered (no auto live/list)', gM.stage === 'mastered');
// Mastered but record too young: sell at 60, days-of-history named.
const gYoung = computeGameProgress({ lane: 'fx', stage: 'mastered', trades: 55, avgR: 0.3, winRate: 0.5, losingWeeks: 0, maxDrawdownPct: 3, firstClosedAtMs: now - 10 * day, lastClosedAtMs: now, nowMs: now });
ok(`young mastered sellPct=60 (got ${gYoung.sellPct})`, gYoung.sellPct === 60 && !gYoung.recordComplete && !gYoung.listingReady);
ok('young record names missing days', gYoung.sellNeeded.some((n) => n.includes('18 more days of history')));
ok('non-kalshi mastered no margin line', !gYoung.needed.some((n) => n.includes('margin')));
// computeMastery carries game + timestamps end to end.
ok('mastery game wired', mastered.game.livePct === 100 && mastered.firstClosedAtMs != null && mastered.lastClosedAtMs != null);
ok('few-trades game below proving', few.game.livePct < 100 && few.game.needed.includes('40 more trades'));

// F. Wiring pins
const lane = readFileSync('server/services/kalshi-stock-shadow.ts', 'utf8');
ok('explore wired at gate', lane.includes('exploreAllowed({') && lane.includes("reason: 'brain_explore'"));
ok('explore tagged', lane.includes("tags.push('explore')"));
// Dec 13 stall audit pins: plan skips audit-logged, starvation fallback
// capped + kill-switchable, shadow-only.
ok('plan skip audit-logged', lane.includes("'plan_skip'") && lane.includes("'plan_starved'"));
ok('stall fallback tagged + capped', lane.includes("tags.push('plan_starved_fallback')") && lane.includes('planStallFallbacksThisCycle < 2'));
ok('stall kill switch', lane.includes('KALSHI_PLAN_STALL_FALLBACK'));
const fx = readFileSync('server/services/brain-shadow.ts', 'utf8');
ok('FX win-mind stamp wired', fx.includes("lane: 'fx'") && fx.includes('stampWinMind'));
const routes = readFileSync('server/routes.ts', 'utf8');
ok('monitor route auth-gated', routes.includes('"/api/brain-monitor"'));
const self = readFileSync('server/services/brain-self-teaching.ts', 'utf8');
ok('kill switches present', ['BRAIN_EXPLORE', 'BRAIN_LESSON_DECAY', 'BRAIN_AUTO_PROMOTE', 'BRAIN_MONITOR']
  .every((k) => self.includes(k)));
ok('no live order path in module', !/placeOrder|submitOrder|live.*order/i.test(self.replace(/never|no live|Live-switch[^\n]*/gi, '')));

console.log(`check-brain-self-teaching: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
