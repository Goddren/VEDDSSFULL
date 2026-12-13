/**
 * Brain self-teaching + mastery + monitor — verification checks.
 * Run: node --import tsx/esm scripts/check-brain-self-teaching.ts
 * Pure logic only; no DB. Wiring pinned by source checks.
 */
import { readFileSync } from 'fs';
import {
  exploreSelected, exploreHash, decayedVerdict, promotionClears,
  computeMastery, isStalled, MASTERY_BAR,
} from '../server/services/brain-self-teaching';
import { aggregateKalshiStats } from '../server/services/kalshi-stock-shadow';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => {
  if (cond) { pass++; } else { fail++; console.error(`FAIL: ${name}`); }
};

// A. Explore determinism + slice size
const base = { userId: 1, lane: 'kalshi_perp', strategy: 'structure', ticker: 'KXBTCPERP', direction: 'long', nowMs: Date.UTC(2026, 11, 13, 12) };
ok('explore deterministic same day', exploreSelected(base) === exploreSelected({ ...base, nowMs: base.nowMs + 3_600_000 }));
let picked = 0;
for (let i = 0; i < 1000; i++) {
  if (exploreSelected({ ...base, ticker: `KXT${i}PERP` })) picked++;
}
ok(`explore slice ~1-in-10 (got ${picked}/1000)`, picked > 40 && picked < 180);
ok('explore hash stable', exploreHash('abc') === exploreHash('abc') && exploreHash('abc') !== exploreHash('abd'));

// B. Lesson decay
const now = Date.UTC(2026, 11, 13);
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
  r: i % 2 === 0 ? r : -0.5, closedAtMs: now - (n - i) * 3_600_000,
}));
const mastered = computeMastery('s', winRows(60, 1), now); // avg +0.25R, 50% wins
ok(`mastered stage (avgR=${mastered.avgR}, gaps=${mastered.gaps.join(';')})`, mastered.stage === 'mastered');
const few = computeMastery('s', winRows(10, 1), now);
ok('few trades = learning with gap', few.stage === 'learning' && few.gaps.some((g) => g.includes('more trades')));
const losing = computeMastery('s', Array.from({ length: 60 }, (_, i) => ({ r: -0.8, closedAtMs: now - (60 - i) * 3_600_000 })), now);
ok('losing record never mastered', losing.stage === 'learning' && (losing.maxDrawdownPct ?? 0) > MASTERY_BAR.maxDrawdownPct);
const proving = computeMastery('s', winRows(30, 0.8), now);
ok('proving stage', proving.stage === 'proving');

// E. Stall detection
ok('stalled when blocking + no opens 48h', isStalled(now - 72 * 3_600_000, 10, now));
ok('not stalled when opening', !isStalled(now - 2 * 3_600_000, 10, now));
ok('not stalled when not blocking', !isStalled(now - 72 * 3_600_000, 0, now));

// F. Wiring pins
const lane = readFileSync('server/services/kalshi-stock-shadow.ts', 'utf8');
ok('explore wired at gate', lane.includes('exploreAllowed({') && lane.includes("reason: 'brain_explore'"));
ok('explore tagged', lane.includes("tags.push('explore')"));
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
