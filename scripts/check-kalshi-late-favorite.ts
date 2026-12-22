/**
 * check-kalshi-late-favorite.ts — Kalshi LATE-WINDOW FAVORITE shadow lane.
 *
 * A. Pure helpers: fee model, fee-net settlement math, the full entry-gate
 *    matrix (window edges 61/60/2/1 min, band edges 84/85/97/98¢, edge
 *    2.9/3.0 pts AFTER fees, spread 4/5, liquidity floor), maker
 *    counterfactual from the bid, excursions, weekly losing flags, the
 *    readiness bar (win rate is NOT an input), bucket aggregation.
 * B. Kill switch: KALSHI_LATE_FAVORITE=off idles the lane before any DB
 *    work; strict book matching skips ambiguity.
 * C. Source pins: lane identity, shadow-by-construction import contract
 *    (no authenticated Kalshi client / credentials / order path, no AI
 *    spend), tables + unique-open index, shadow-ledger + improvement-loop
 *    registration, startup/route/panel wiring, sw version.
 * D. Diff scope vs c5018bf3: the perp lane, the sibling lanes' logic, the
 *    AI pool and the sizing files are untouched; sibling check scripts
 *    changed only by the sw version pin bump; registration additions in
 *    shadow-ledger.ts / improvement-loop.ts are the enumerated scope.
 * E. Report shape against a scratch user (DATABASE_URL only).
 *
 * Run: DATABASE_URL unset → A–D only.  npx tsx scripts/check-kalshi-late-favorite.ts
 */
import { execSync } from 'child_process';
import { readFileSync } from 'fs';
import path from 'path';

let pass = 0, fail = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`); }
}
const near = (a: number, b: number, eps = 0.011) => Math.abs(a - b) <= eps;
const read = (p: string) => readFileSync(path.join(process.cwd(), p), 'utf8');

async function main() {
  // Deterministic env for the pure/env sections.
  for (const k of Object.keys(process.env)) if (k.startsWith('KALSHI_LATE_FAV')) delete process.env[k];
  delete process.env.KALSHI_LATE_FAVORITE;

  const lane = await import('../server/services/kalshi-late-favorite-shadow');
  const sports = await import('../server/services/kalshi-sports-shadow');

  console.log('A. pure helpers — fees, settlement, gates');
  // Fee model (the sports lane convention, re-exported — never re-derived).
  check('A1 feePct at 97c is 0.21% of stake', near(lane.lateFavFeePct(0.97), 0.21, 0.001));
  check('A2 feeCentsPerContract(97) ≈ 0.2037c', near(lane.feeCentsPerContract(97), 0.2037, 0.001));
  check('A3 feeCentsPerContract(85) ≈ 0.8925c', near(lane.feeCentsPerContract(85), 0.8925, 0.001));
  // Fee-net settlement, both directions.
  check('A4 win at 97c nets ≈ +2.88% (small — the favorite tax)',
    near(lane.lateFavSettlementReturnPct(97, true, lane.lateFavFeePct(0.97)), 2.8828, 0.01));
  check('A5 loss at 85c floors at −100% (inherits sports clamp; raw gross − fee = −101.05%)',
    near(lane.lateFavSettlementReturnPct(85, false, lane.lateFavFeePct(0.85)), -100, 0.01));
  check('A6 win at 85c nets ≈ +16.60%',
    near(lane.lateFavSettlementReturnPct(85, true, lane.lateFavFeePct(0.85)), 16.597, 0.01));
  // Edge after fees.
  check('A7 edge(99% model, 97c ask) ≈ +1.80 pts — under the 3-pt bar',
    near(lane.edgeAfterFeesPts(99, 97), 1.7963, 0.01));
  check('A8 edge(99.5% model, 95c ask) ≈ +4.17 pts — clears the bar',
    near(lane.edgeAfterFeesPts(99.5, 95), 4.1675, 0.01));

  // Gate matrix — each boundary isolated by relaxing the other gates.
  const base = {
    minutesToEnd: 30, askCents: 90, spreadCents: 2, edgeAfterFeesPts: 5, liquidity: 500,
    maxWindowMin: 60, minWindowMin: 2, minEntryCents: 85, maxEntryCents: 97,
    minEdgePts: 3, spreadMaxCents: 4, minLiquidity: 100,
  };
  const q = (over: Partial<typeof base>) => lane.lateFavEntryQualifies({ ...base, ...over });
  check('A9 baseline qualifies', q({}));
  check('A10 window 61 min fails', !q({ minutesToEnd: 61 }));
  check('A11 window 60 min passes', q({ minutesToEnd: 60 }));
  check('A12 window 2 min passes', q({ minutesToEnd: 2 }));
  check('A13 window 1 min fails', !q({ minutesToEnd: 1 }));
  check('A14 ask 84c fails the band', !q({ askCents: 84, minEdgePts: 0 }));
  check('A15 ask 85c passes the band', q({ askCents: 85, minEdgePts: 0 }));
  check('A16 ask 97c passes the band', q({ askCents: 97, minEdgePts: 0 }));
  check('A17 ask 98c fails the band', !q({ askCents: 98, minEdgePts: 0 }));
  check('A18 edge 2.9 pts after fees fails', !q({ edgeAfterFeesPts: 2.9 }));
  check('A19 edge 3.0 pts after fees passes', q({ edgeAfterFeesPts: 3.0 }));
  check('A20 spread 4c passes', q({ spreadCents: 4 }));
  check('A21 spread 5c fails', !q({ spreadCents: 5 }));
  check('A22 liquidity 99 fails the floor', !q({ liquidity: 99 }));
  check('A23 liquidity 100 passes the floor', q({ liquidity: 100 }));
  check('A24 NaN inputs fail closed', !q({ askCents: NaN }) && !q({ minutesToEnd: NaN }) && !q({ edgeAfterFeesPts: NaN }));
  check('A25 real combined case: 99% model vs 97c ask is BLOCKED by the fee-adjusted edge',
    !q({ askCents: 97, edgeAfterFeesPts: lane.edgeAfterFeesPts(99, 97) }));

  // Maker counterfactual (rest at the bid, same result).
  check('A26 maker win from a 95c bid ≈ +4.91%', near(lane.makerCounterfactualReturnPct(95, true)!, 4.9132, 0.01));
  check('A27 maker loss from a 95c bid = −100.35%', near(lane.makerCounterfactualReturnPct(95, false)!, -100.35, 0.01));
  check('A28 maker counterfactual is null without a usable bid',
    lane.makerCounterfactualReturnPct(0, true) === null && lane.makerCounterfactualReturnPct(null, true) === null);

  // Excursions.
  const ex1 = lane.excursionStep({ maxFavorablePct: null, maxAdversePct: null }, 90, 95);
  check('A29 excursion: +5.56% favorable from 90→95', near(ex1.maxFavorablePct!, 5.5556, 0.01) && ex1.maxAdversePct === 0);
  const ex2 = lane.excursionStep(ex1, 90, 85);
  check('A30 excursion folds the adverse side too', near(ex2.maxAdversePct!, -5.5556, 0.01) && near(ex2.maxFavorablePct!, 5.5556, 0.01));

  // Weekly losing flags (Monday-start UTC weeks).
  const nowMs = Date.UTC(2026, 10, 25, 12); // Wed Nov 25 2026
  const thisWeek = Date.UTC(2026, 10, 24, 12); // Tue Nov 24 — current week
  const lastWeek = Date.UTC(2026, 10, 18, 12); // Wed Nov 18 — prior week
  check('A31 no closes → no losing week', lane.weeklyLosingFlags([], nowMs).noLosingWeek === true);
  const f1 = lane.weeklyLosingFlags([{ closedAtMs: thisWeek, pnlUsd: -5 }], nowMs);
  check('A32 a losing close this week flags the current week', f1.currentWeekLosing && !f1.noLosingWeek && !f1.priorWeekLosing);
  const f2 = lane.weeklyLosingFlags([{ closedAtMs: lastWeek, pnlUsd: -3 }], nowMs);
  check('A33 a losing close last week flags the prior week', f2.priorWeekLosing && !f2.noLosingWeek && !f2.currentWeekLosing);
  const f3 = lane.weeklyLosingFlags([{ closedAtMs: thisWeek, pnlUsd: 5 }, { closedAtMs: lastWeek, pnlUsd: 2 }], nowMs);
  check('A34 winning weeks are clean', f3.noLosingWeek === true);
  const f4 = lane.weeklyLosingFlags([{ closedAtMs: thisWeek, pnlUsd: -5 }, { closedAtMs: thisWeek, pnlUsd: 9 }], nowMs);
  check('A35 a week is judged on its NET, not its worst trade', f4.noLosingWeek === true);

  // Readiness bar — win rate is not an input anywhere.
  const readyBase = { resolvedCount: 50, avgNetPct: 0.4, noLosingWeek: true, replayDrawdownPct: 5 };
  check('A36 readiness: all four bars pass → ready', lane.lateFavReadiness(readyBase).ready === true);
  check('A37 readiness: 49 resolved → not ready', lane.lateFavReadiness({ ...readyBase, resolvedCount: 49 }).ready === false);
  check('A38 readiness: avg net ≤ 0 → not ready', lane.lateFavReadiness({ ...readyBase, avgNetPct: 0 }).ready === false);
  check('A39 readiness: a losing week in the last two → not ready', lane.lateFavReadiness({ ...readyBase, noLosingWeek: false }).ready === false);
  check('A40 readiness: replay DD 10.5% → not ready', lane.lateFavReadiness({ ...readyBase, replayDrawdownPct: 10.5 }).ready === false);
  check('A41 readiness: replay DD exactly 10% passes', lane.lateFavReadiness({ ...readyBase, replayDrawdownPct: 10 }).ready === true);
  check('A42 readiness type carries no win-rate field', !('winRate' in lane.lateFavReadiness(readyBase).checks));

  // Bucket aggregation.
  const mk = (net: number) => ({ category: 'sports:NFL', edge_after_fees_pts: 4, model_prob_pct: 92, minutes_to_close: 20, model_source: 'oddspapi:pinnacle', net_pct: net });
  const stats = lane.aggregateLateFavStats(Array.from({ length: 15 }, () => mk(2)));
  const cat = stats.find((s: any) => s.dim === 'category' && s.bucket === 'sports:NFL');
  check('A43 buckets: 15 winning rows in a category → favor', !!cat && cat.n === 15 && cat.verdict === 'favor');
  const stats2 = lane.aggregateLateFavStats(Array.from({ length: 15 }, () => mk(-3)));
  check('A44 buckets: 15 losing rows → avoid', stats2.find((s: any) => s.dim === 'category')?.verdict === 'avoid');
  const stats3 = lane.aggregateLateFavStats([mk(2), mk(2), mk(2)]);
  check('A45 buckets: under 15 rows stays learning', stats3.find((s: any) => s.dim === 'category')?.verdict === 'learning');

  console.log('B. kill switch + strict matching');
  process.env.KALSHI_LATE_FAVORITE = 'off';
  check('B1 kill switch disables the lane', lane.lateFavoriteShadowEnabled() === false);
  const offCycle = await lane.runKalshiLateFavoriteShadowCycle(1);
  check('B2 cycle idles with the switch off (no DB touched)', offCycle.opened === 0 && offCycle.reasons.some((r: string) => r.includes('KALSHI_LATE_FAVORITE=off')));
  delete process.env.KALSHI_LATE_FAVORITE;
  check('B3 lane enabled by default', lane.lateFavoriteShadowEnabled() === true);
  // Strict matching is the sports lane's matcher, reused: two identical
  // book candidates for one Kalshi game = ambiguous = skip (null).
  const game: any = {
    eventTicker: 'KXNFLGAME-TEST', seriesTicker: 'KXNFLGAME', league: 'NFL', closeTime: new Date(nowMs + 3600_000).toISOString(),
    sides: [
      { ticker: 'KXNFLGAME-TEST-KC', teamLabel: 'Kansas City', yesBid: 90, yesAsk: 92, lastPrice: 91, volume: 500 },
      { ticker: 'KXNFLGAME-TEST-BUF', teamLabel: 'Buffalo', yesBid: 8, yesAsk: 10, lastPrice: 9, volume: 500 },
    ],
  };
  const bookGame: any = {
    league: 'NFL', commenceTime: new Date(nowMs - 3600_000).toISOString(), bookmaker: 'pinnacle', source: 'oddspapi',
    sides: [{ team: 'Kansas City Chiefs', priceDec: 1.1 }, { team: 'Buffalo Bills', priceDec: 8.0 }],
  };
  check('B4 strict match: one clean candidate matches', sports.matchKalshiGame(game, [bookGame]) === bookGame);
  check('B5 strict match: two candidates = ambiguous = skip', sports.matchKalshiGame(game, [bookGame, { ...bookGame, bookmaker: 'draftkings' }]) === null);
  check('B6 strict match: wrong teams = no match', sports.matchKalshiGame(game, [{ ...bookGame, sides: [{ team: 'Denver Broncos', priceDec: 2 }, { team: 'Miami Dolphins', priceDec: 2 }] }]) === null);

  console.log('C. source pins');
  const laneSrc = read('server/services/kalshi-late-favorite-shadow.ts');
  const tablesSrc = read('server/services/ensure-kalshi-late-favorite-shadow-tables.ts');
  check("C1 lane identity", laneSrc.includes("LANE = 'kalshi_late_favorite'") && laneSrc.includes("STRATEGY = 'late_window_favorite'"));
  const forbidden = ['kalshi-trading', 'createOrder', 'placeKalshi', 'kalshi-credentials', 'decryptApiSecret', 'kalshi-auth'];
  check('C2 no authenticated Kalshi client / credentials / order path imported',
    forbidden.every((f) => !laneSrc.includes(f) && !tablesSrc.includes(f)), forbidden.filter((f) => laneSrc.includes(f)).join(','));
  check('C3 zero AI spend: no budget/provider imports', !laneSrc.includes('ai-budget') && !laneSrc.includes('recordAiSpend') && !laneSrc.includes('ai-providers'));
  check('C4 model sources are the sibling lanes, reused not copied',
    laneSrc.includes("from './kalshi-sports-shadow'") && laneSrc.includes("from './kalshi-weather-shadow'")
    && laneSrc.includes("from './kalshi-weather'") && laneSrc.includes('bucketProbFromMembers')
    && laneSrc.includes('devigTwoWay') && laneSrc.includes('matchKalshiGame') && laneSrc.includes('biasGuardBlocks'));
  check('C5 settlement reads only Kalshi’s posted result', laneSrc.includes('getKalshiMarketStatus') && laneSrc.includes("from './kalshi'"));
  check('C6 $100 replay comes from kalshi-stock-shadow', laneSrc.includes("from './kalshi-stock-shadow'") && laneSrc.includes('accountReplay'));
  check('C7 one open position per (user, ticker), enforced in SQL',
    tablesSrc.includes('kalshi_late_favorite_shadow_trades') && tablesSrc.includes('kalshi_late_favorite_shadow_context')
    && tablesSrc.includes('kalshi_late_favorite_shadow_trades_open_uniq') && tablesSrc.includes("WHERE status='open'")
    && laneSrc.includes("ON CONFLICT (user_id, ticker) WHERE status='open' DO NOTHING"));
  check('C8 caps present (40 open / 10 per cycle / 8 odds calls)',
    laneSrc.includes("num('KALSHI_LATE_FAV_MAX_OPEN', 40)") && laneSrc.includes("num('KALSHI_LATE_FAV_MAX_PER_CYCLE', 10)")
    && laneSrc.includes("num('KALSHI_LATE_FAV_ODDS_CALL_CAP', 8)"));
  check('C9 window-first: odds are fetched only for in-window games',
    laneSrc.indexOf('inWindow') >= 0 && laneSrc.indexOf('const inWindow = games.filter') < laneSrc.indexOf('fetchOddsPapiGames(league, defaultFetcher, oddsBudget)'));
  const ledgerSrc = read('server/services/shadow-ledger.ts');
  check('C10 shadow-ledger registration (source + tables)',
    ledgerSrc.includes("'kalshi_late_favorite'") && ledgerSrc.includes('kalshi_late_favorite_shadow_trades')
    && ledgerSrc.includes('ensureKalshiLateFavoriteShadowTables'));
  const loopSrc = read('server/services/improvement-loop.ts');
  check('C11 improvement-loop registration (measured, never throttled)',
    loopSrc.includes("kalshi_late_favorite: { engine: 'kalshi', throttleLane: false }"));
  check('C12 startup wiring beside the sibling lanes', read('server/index.ts').includes('startKalshiLateFavoriteShadow'));
  check('C13 report route registered', read('server/routes.ts').includes('"/api/kalshi-late-favorite-shadow"'));
  const pageSrc = read('client/src/pages/kalshi.tsx');
  const panelSrc = read('client/src/components/kalshi-late-favorite-shadow-panel.tsx');
  check('C14 panel rendered on the Kalshi page', pageSrc.includes('KalshiLateFavoriteShadowPanel'));
  check('C15 panel carries its testid + plain-wording readiness copy',
    panelSrc.includes('data-testid="kalshi-late-favorite-shadow-panel"') && panelSrc.includes('not</strong> one of the gates'));
  check('C16 service worker bumped to vedd-v425', read('client/public/sw.js').includes("CACHE_VERSION = 'vedd-v425'"));
  check('C17 loopTick heartbeat registered', laneSrc.includes("loopTick('kalshi-late-favorite')"));

  console.log('D. diff scope vs c5018bf3');
  const BASE = 'c5018bf3';
  const changed = new Set<string>();
  try {
    execSync(`git diff --name-only ${BASE}`, { encoding: 'utf8' }).split('\n').filter(Boolean).forEach((f) => changed.add(f));
    execSync('git ls-files --others --exclude-standard', { encoding: 'utf8' }).split('\n').filter(Boolean).forEach((f) => changed.add(f));
  } catch { /* not a git tree — pins below fail loudly */ }
  const forbiddenPrefixes = ['server/services/kalshi-perp', 'server/services/kalshi-weather-shadow.ts',
    'server/services/kalshi-sports-shadow.ts', 'server/services/ai-budget', 'server/services/mt5-risk-sizing.ts',
    'server/services/live-trading-engine.ts'];
  const touchedForbidden = [...changed].filter((f) => forbiddenPrefixes.some((p) => f.startsWith(p)));
  check('D1 perp lane / sibling lane logic / AI pool / sizing files untouched', touchedForbidden.length === 0, touchedForbidden.join(', '));
  const allowedExact = new Set([
    'server/services/kalshi-late-favorite-shadow.ts', 'server/services/ensure-kalshi-late-favorite-shadow-tables.ts',
    'server/services/shadow-ledger.ts', 'server/services/improvement-loop.ts', 'server/index.ts', 'server/routes.ts',
    'client/src/components/kalshi-late-favorite-shadow-panel.tsx', 'client/src/pages/kalshi.tsx',
    'client/public/sw.js', 'scripts/check-kalshi-late-favorite.ts',
  ]);
  const unexpected = [...changed].filter((f) => {
    if (allowedExact.has(f)) return false;
    if (f.startsWith('dist/')) return false;                       // build output, committed with source
    if (f === 'server/build-info.ts') return false;                // auto-generated build stamp, ditto
    if (/^scripts\/check-[a-z0-9-]+\.ts$/.test(f)) return false;   // sw-pin bumps, verified line-by-line in D3
    return true;
  });
  check('D2 changed files are exactly the enumerated scope', unexpected.length === 0, unexpected.join(', '));
  const pinFiles = [...changed].filter((f) => /^scripts\/check-[a-z0-9-]+\.ts$/.test(f) && f !== 'scripts/check-kalshi-late-favorite.ts');
  let pinClean = true; const pinBad: string[] = [];
  for (const f of pinFiles) {
    const diff = execSync(`git diff ${BASE} -- ${f}`, { encoding: 'utf8' });
    for (const line of diff.split('\n')) {
      if ((line.startsWith('+') || line.startsWith('-')) && !line.startsWith('+++') && !line.startsWith('---')) {
        if (!line.includes('vedd-v30')) { pinClean = false; pinBad.push(`${f}: ${line.slice(0, 60)}`); }
      }
    }
  }
  check('D3 sibling check scripts changed ONLY by the sw pin bump', pinClean, pinBad.join(' | '));

  console.log('E. report shape (DATABASE_URL only)');
  if (process.env.DATABASE_URL) {
    const report = await lane.getKalshiLateFavoriteShadowReport(999999001, 30);
    check('E1 report shape', typeof report.enabled === 'boolean' && report.strategy === 'late_window_favorite'
      && typeof report.summary.openCount === 'number' && typeof report.takerMaker.takerNetPnlUsd === 'number'
      && report.readiness.minResolved === 50 && Array.isArray(report.byCategory));
  } else {
    console.log('  SKIP E1 (no DATABASE_URL)');
  }

  console.log(`\nkalshi-late-favorite: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(1); });
