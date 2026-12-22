/**
 * Kalshi perp exit/HTF upgrade + event outcome grading — checks.
 *
 * Run:  node --import tsx/esm scripts/check-kalshi-exit-htf-upgrade.ts
 *
 * No DB, broker, market-data, or provider calls: pure geometry/grade/
 * gate/mapping math on fixtures, the judge call seam faked, and lane
 * wiring pinned by source checks.
 *
 *   A. Partial bank geometry: trigger at +0.8R, limit-convention bank
 *      price, trailed-rest floor max(+0.2R, peak−0.5R), env clamps.
 *   B. Blended close honesty: banked winner handed back to the floor
 *      still books green; full round-trip cost charged once; legacy
 *      same-exit comparison; unbanked math identical to legacy.
 *   C. HTF gate: aligned/neutral allow, opposed blocks, 1-in-10 explore
 *      with daily cap, kill switch, ranking aligned-first.
 *   D. Recalibrated grade separates on an audit-shaped population
 *      (legacy was 364/366 C); backfill mapping is lookahead-free.
 *   E. Judge stewardship: daily cap, setup dedupe (price-insensitive),
 *      disabled/capped stamp no_verdict instead of silent NULL, and the
 *      verdict still cannot gate (lane source order).
 *   F. Event outcomes: shadow rows map to idempotent outcome rows;
 *      ungradeable rows (open/excluded/no return) map to null; lane
 *      cycles call the sync; brain learner excludes shadow/paper.
 *   G. Shadow isolation: no live lane imports the upgrade modules;
 *      legacy setup_grade untouched; SW bumped to vedd-v425.
 */
import { readFileSync } from 'node:fs';
import {
  partialBankR, partialBankFrac, partialBankPrice, partialBankTriggered,
  partialTrailFloorR, blendedCloseMath, htfStateOf, rankSignalsByHtf,
  htfGateDecision, recalibratedGrade, gradeV2FromContextRow,
  exitModelForNewEntry, GRADE_V2_VERSION,
} from '../server/services/kalshi-perp-upgrade';
import {
  judgeKalshiPerpCandidate, judgeCandidateKey, clearJudgeDedupe,
  clearJudgeDailyCap, judgeCallsToday, type PerpJudgeCandidate,
} from '../server/services/kalshi-perp-ai-judge';
import {
  eventShadowOutcomeRow, eventSettlementReturnPct,
} from '../server/services/kalshi-event-outcomes';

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

async function main(): Promise<void> {
  const lane = src('server/services/kalshi-stock-shadow.ts');
  const ensure = src('server/services/ensure-kalshi-perp-shadow-tables.ts');
  const brainEnsure = src('server/services/ensure-kalshi-brain-tables.ts');
  const brain = src('server/services/kalshi-brain.ts');
  const live = src('server/services/kalshi-perp-live.ts');
  const sw = src('client/public/sw.js');

  // ── A. partial bank geometry ──────────────────────────────────────────
  check('A1 default bank trigger +0.8R, frac 50%', partialBankR() === 0.8 && partialBankFrac() === 0.5);
  process.env.KALSHI_PERP_PARTIAL_BANK_R = '1.4';
  check('A2 bank R env clamped to audited band (≤1.0)', partialBankR() === 1.0);
  process.env.KALSHI_PERP_PARTIAL_BANK_R = '0.5';
  check('A3 bank R env clamped to audited band (≥0.7)', partialBankR() === 0.7);
  delete process.env.KALSHI_PERP_PARTIAL_BANK_R;
  // sl 2% → bank at +1.6% gross
  check('A4 long bank price = entry × (1 + 0.8×sl%)', near(partialBankPrice('long', 100, 2), 101.6));
  check('A5 short bank price mirrors', near(partialBankPrice('short', 100, 2), 98.4));
  check('A6 trigger fires at exactly +0.8R, not below',
    partialBankTriggered(1.6, 2) && !partialBankTriggered(1.59, 2));
  check('A7 floor locks ≥ +0.2R right after bank (peak 0.8R → 0.3R trail)',
    near(partialTrailFloorR(1.6, 2), 0.3));
  check('A8 floor trails peak − 0.5R (peak 2R → 1.5R floor)',
    near(partialTrailFloorR(4, 2), 1.5));
  check('A9 floor never below +0.2R even if peak print is stale-low',
    near(partialTrailFloorR(0.2, 2), 0.2));
  check('A10 variant books stay legacy; parent stamps partial',
    exitModelForNewEntry(true) === 'legacy' && exitModelForNewEntry(false) === 'partial_bank_v1');
  process.env.KALSHI_PERP_PARTIAL_BANK = 'off';
  check('A11 kill switch stamps new entries legacy', exitModelForNewEntry(false) === 'legacy');
  delete process.env.KALSHI_PERP_PARTIAL_BANK;

  // ── B. blended close honesty ──────────────────────────────────────────
  // Audit shape: banked at +0.8R (sl 2% → +1.6% gross on half), rest
  // handed back to the +0.2R floor (+0.4% gross on half). Cost 24bps,
  // funding −0.05%. Blended gross = .5×1.6+.5×.4 = 1.0%; net .71%; R .355.
  const giveback = blendedCloseMath({
    banked: true, bankFrac: 0.5, bankGrossPct: 1.6, restGrossPct: 0.4,
    fundingPct: -0.05, costBps: 24, slPct: 2,
  });
  check('B1 giveback-to-floor still books green blended', near(giveback.grossPct, 1.0) && near(giveback.netPct, 0.71) && near(giveback.rMultiple, 0.355),
    `net ${giveback.netPct}% R ${giveback.rMultiple}`);
  check('B2 legacy same-exit comparison is the unblended number',
    near(giveback.legacySameExitPct, 0.11) && near(giveback.legacySameExitR, 0.055));
  check('B3 bank delta vs legacy is positive on giveback',
    giveback.rMultiple - (giveback.legacySameExitR ?? 0) > 0.29);
  // Rest runs to net-2R target: rest gross 4.24% (2R + cost), blended
  // gross .5×1.6+.5×4.24=2.92, net 2.68, R 1.34 — less than legacy 2R,
  // the honest price of banking early.
  const runner = blendedCloseMath({
    banked: true, bankFrac: 0.5, bankGrossPct: 1.6, restGrossPct: 4.24,
    fundingPct: 0, costBps: 24, slPct: 2,
  });
  check('B4 runner books less than legacy 2R (honest tradeoff)',
    near(runner.rMultiple, 1.34) && near(runner.legacySameExitR, 2.0));
  const unbanked = blendedCloseMath({
    banked: false, restGrossPct: -2, fundingPct: 0, costBps: 24, slPct: 2,
  });
  check('B5 unbanked stop books legacy −1.12R, no comparison field',
    near(unbanked.rMultiple, -1.12) && unbanked.legacySameExitR === null);
  check('B6 cost charged once in full, never halved/doubled',
    near(blendedCloseMath({ banked: true, bankFrac: 0.5, bankGrossPct: 0, restGrossPct: 0, fundingPct: 0, costBps: 24, slPct: 2 }).netPct, -0.24));

  // ── C. HTF gate ───────────────────────────────────────────────────────
  check('C1 strict HTF states (NEUTRAL is neutral, not opposed)',
    htfStateOf('BULLISH', 'long') === 'aligned'
    && htfStateOf('BULLISH', 'short') === 'opposed'
    && htfStateOf('BEARISH', 'short') === 'aligned'
    && htfStateOf('NEUTRAL', 'long') === 'neutral'
    && htfStateOf(null, 'short') === 'neutral');
  check('C2 aligned + neutral allow',
    htfGateDecision({ state: 'aligned', exploreSelected: false, exploresToday: 0 }).action === 'allow'
    && htfGateDecision({ state: 'neutral', exploreSelected: false, exploresToday: 0 }).action === 'allow');
  check('C3 opposed blocks with audited reason',
    htfGateDecision({ state: 'opposed', exploreSelected: false, exploresToday: 0 }).action === 'block');
  check('C4 opposed explore slice lets 1-in-10 through under cap',
    htfGateDecision({ state: 'opposed', exploreSelected: true, exploresToday: 0, dailyCap: 2 }).action === 'explore');
  check('C5 explore daily cap binds',
    htfGateDecision({ state: 'opposed', exploreSelected: true, exploresToday: 2, dailyCap: 2 }).action === 'block');
  process.env.KALSHI_PERP_HTF_GATE = 'off';
  check('C6 kill switch allows opposed',
    htfGateDecision({ state: 'opposed', exploreSelected: false, exploresToday: 0 }).action === 'allow');
  delete process.env.KALSHI_PERP_HTF_GATE;
  const ranked = rankSignalsByHtf([
    { strategy: 'a', direction: 'short', score: 99 },  // opposed into BULLISH
    { strategy: 'b', direction: 'long', score: 70 },   // aligned
    { strategy: 'c', direction: 'long', score: 85 },   // aligned, higher score
  ], 'BULLISH');
  check('C7 ranking: aligned first (score tiebreak), opposed last despite 99',
    ranked.map((r: any) => r.strategy).join(',') === 'c,b,a');
  check('C8 lane logs htf_opposed/htf_explore + ranks signals',
    lane.includes("reason: 'htf_opposed'") && lane.includes("reason: 'htf_explore'")
    && lane.includes('rankSignalsByHtf(signals, h4Trend)'));

  // ── D. recalibrated grade ─────────────────────────────────────────────
  const strong = recalibratedGrade({
    htfState: 'aligned', regime: 'trend', confluence: 4, spreadFlag: false,
    strategyRecord: { n: 80, avgR: 0.25, winRate: 0.45 },
  });
  const weak = recalibratedGrade({
    htfState: 'opposed', regime: 'range', regimeWouldBlock: true, confluence: 1,
    spreadFlag: true, strategyRecord: { n: 200, avgR: -0.75, winRate: 0.06 },
  });
  check('D1 aligned/trend/stacked grades A', strong.grade === 'A' && strong.score >= 75, `${strong.grade} ${strong.score}`);
  check('D2 opposed/thin/bleeder grades F', weak.grade === 'F' && weak.score < 30, `${weak.grade} ${weak.score}`);
  check('D3 grade labeled recalibrated', strong.version === GRADE_V2_VERSION && GRADE_V2_VERSION.includes('recalibrated'));
  // Audit-shaped population: mostly opposed/thin, some neutral, few aligned.
  const pop: string[] = [];
  for (let i = 0; i < 366; i++) {
    const aligned = i % 10 === 0;          // ~10% aligned
    const neutral = !aligned && i % 4 === 0; // ~22% neutral
    pop.push(recalibratedGrade({
      htfState: aligned ? 'aligned' : neutral ? 'neutral' : 'opposed',
      regime: i % 3 === 0 ? 'trend' : 'range',
      confluence: 1 + (i % 4),
      spreadFlag: i % 5 === 0,
      strategyRecord: { n: 120, avgR: -0.4, winRate: 0.12 },
    }).grade);
  }
  const dist = pop.reduce((m: Record<string, number>, g) => ((m[g] = (m[g] || 0) + 1), m), {});
  check('D4 distribution separates (≥4 grades present, no grade >70%)',
    Object.keys(dist).length >= 4 && Math.max(...Object.values(dist)) < 366 * 0.7,
    JSON.stringify(dist));
  const backfilled = gradeV2FromContextRow({
    direction: 'long', h1_trend: 'BULLISH', h4_trend: 'BULLISH',
    spread_bps: 8, funding_rate_at_entry: -0.0002, atr_pct: 1.2,
  });
  check('D5 backfill grades from recorded context, expectancy neutral (no lookahead)',
    backfilled.legs.expectancy_source === 'neutral_backfill_no_lookahead'
    && (backfilled.grade === 'A' || backfilled.grade === 'B'), `${backfilled.grade} ${backfilled.score}`);
  check('D6 legacy setup_grade untouched by grade_v2 wiring',
    lane.includes('setupGrade = gradeSetup(legs') && lane.includes('grade_v2, grade_score_v2, grade_version, grade_v2_legs, htf_state'));
  check('D7 ensure adds partial/grade columns non-destructively',
    ['exit_model text', 'partial_banked_at timestamptz', 'legacy_same_exit_r double precision',
     'grade_v2 text', 'grade_score_v2 double precision', 'htf_state text']
      .every((c) => ensure.includes(`ADD COLUMN IF NOT EXISTS ${c}`)));

  // ── E. judge stewardship ──────────────────────────────────────────────
  const CAND: PerpJudgeCandidate = {
    userId: 7, strategy: 'orb', ticker: 'KXAAPLPERP1', underlying: 'AAPL',
    direction: 'long', entryPrice: 231.5,
  };
  let calls = 0;
  const counting = async () => {
    calls++;
    return { content: JSON.stringify({ verdict: 'approve', confidence: 0.8, reason: 'fixture' }), model: 'fixture' };
  };
  clearJudgeDedupe(); clearJudgeDailyCap();
  const j1 = await judgeKalshiPerpCandidate(CAND, { callAi: counting });
  const j2 = await judgeKalshiPerpCandidate({ ...CAND, entryPrice: 240.9 }, { callAi: counting });
  check('E1 dedupe is setup-keyed (price change reuses verdict, 1 call)',
    calls === 1 && j1.verdict === 'approve' && j2.deduped === true && j2.metered === false);
  check('E2 dedupe key excludes entry price',
    judgeCandidateKey(CAND) === judgeCandidateKey({ ...CAND, entryPrice: 1 }));
  process.env.KALSHI_PERP_AI_JUDGE_DAILY_CAP = '1';
  clearJudgeDedupe();
  const j3 = await judgeKalshiPerpCandidate({ ...CAND, strategy: 'breakout' }, { callAi: counting });
  check('E3 daily cap stamps no_verdict/daily_cap, buys no call',
    j3.verdict === 'no_verdict' && j3.failure === 'daily_cap' && calls === 1
    && judgeCallsToday(7) === 1);
  delete process.env.KALSHI_PERP_AI_JUDGE_DAILY_CAP;
  process.env.KALSHI_PERP_AI_JUDGE = 'off';
  const j4 = await judgeKalshiPerpCandidate(CAND, { callAi: counting });
  check('E4 judge off stamps no_verdict/disabled (never silent NULL), zero calls',
    j4.verdict === 'no_verdict' && j4.failure === 'disabled' && calls === 1);
  delete process.env.KALSHI_PERP_AI_JUDGE;
  check('E5 lane always stamps a judge result (no judgeOn gate on the call)',
    lane.includes('Always judged-or-explained') && !lane.includes('if (judgeOn) {\n        judge = await'));
  const judgeIdx = lane.indexOf('judgeKalshiPerpCandidate({');
  const htfIdx = lane.indexOf("reason: 'htf_opposed'");
  check('E6 judge runs after HTF gate (blocked candidates never judged)',
    judgeIdx > htfIdx && htfIdx > 0);

  // ── F. event outcomes ─────────────────────────────────────────────────
  const weatherClose = {
    id: 42, user_id: 7, status: 'closed', exclude_from_stats: false,
    strategy: 'weather_ensemble', city_code: 'NYC', strike_type: 'greater',
    entry_price_cents: 40, confidence: 72, edge_cents: 14, model_prob_pct: 68,
    notional_usd: 25, return_pct: 140, exit_reason: 'settlement',
    opened_at: '2026-12-14T10:00:00Z', closed_at: '2026-12-14T22:00:00Z',
  };
  const wRow = eventShadowOutcomeRow('weather', weatherClose);
  check('F1 weather close maps to outcome (pnl = notional × net%)',
    !!wRow && wRow.profitLoss === 35 && wRow.result === 'WIN'
    && wRow.source === 'event_shadow:weather' && wRow.sourceRef === 'weather:42'
    && wRow.coin === 'WX-NYC' && wRow.holdingMinutes === 720);
  const sRow = eventShadowOutcomeRow('sports', {
    id: 9, user_id: 7, status: 'closed', exclude_from_stats: false,
    strategy: 'sports_odds_benchmark', league: 'NFL', entry_price_cents: 60,
    divergence_cents: 8, book_prob_pct: 71, notional_usd: 10, return_pct: -102,
    opened_at: '2026-12-14T10:00:00Z', closed_at: '2026-12-14T20:00:00Z',
  });
  check('F2 sports loss maps honestly (fee-inclusive −102% books −$10.20)',
    !!sRow && sRow.profitLoss === -10.2 && sRow.result === 'LOSS' && sRow.coin === 'SPORTS-NFL');
  check('F3 ungradeable rows map to null (open / excluded / no return)',
    eventShadowOutcomeRow('weather', { ...weatherClose, status: 'open' }) === null
    && eventShadowOutcomeRow('weather', { ...weatherClose, status: 'expired', exclude_from_stats: true }) === null
    && eventShadowOutcomeRow('weather', { ...weatherClose, return_pct: null }) === null);
  check('F4 settlement formula matches lane resolvers (win gross − fee, loss floored −100%)',
    near(eventSettlementReturnPct(40, true, 2), 148) && near(eventSettlementReturnPct(40, false, 2), -100));
  check('F5 idempotency key + partial unique index ensured',
    brainEnsure.includes('source_ref') && brainEnsure.includes('uq_kalshi_brain_outcomes_source_ref'));
  for (const f of ['kalshi-weather-shadow', 'kalshi-sports-shadow', 'kalshi-late-favorite-shadow']) {
    check(`F6 ${f} cycle syncs outcomes`, src(`server/services/${f}.ts`).includes('syncClosedKalshiEventOutcomes(userId)'));
  }
  check('F7 brain learner excludes shadow/paper from live sizing',
    brain.includes("notLike(kalshiBrainOutcomes.source, 'event_shadow:%')")
    && brain.includes("ne(kalshiBrainOutcomes.source, 'paper')"));
  const engine = src('server/services/kalshi-engine.ts');
  check('F8 engine paper closes labeled paper + idempotent ref',
    engine.includes("source: trade.paper ? 'paper' : 'live'")
    && engine.includes('sourceRef: `engine:${trade.id}`'));

  // ── G. shadow isolation ───────────────────────────────────────────────
  check('G1 live perp lane imports neither upgrade module',
    !live.includes('kalshi-perp-upgrade') && !live.includes('kalshi-event-outcomes'));
  check('G2 resolver banks only exit_model-stamped non-variant trades',
    lane.includes("bankGeometryForExitModel(t.exit_model)") && lane.includes("!t.variant_id"));
  check('G3 SW bumped to vedd-v425', sw.includes("vedd-v425"));
  check('G4 report carries upgrade proof section',
    lane.includes('KalshiPerpUpgradePanelReport') && lane.includes('avgBankDeltaR'));

  console.log(`\n${total - failures}/${total} checks passed`);
  if (failures) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
