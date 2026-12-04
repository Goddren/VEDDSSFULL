/**
 * check-win-side-brain.ts — Win-Side Brain (2026-12-01): the offensive
 * half of the Kalshi perp brain. Spec:
 * goals/continuous-learning-upgrade-across-all-engines-kalshi-perp-first/
 * files/WIN-SIDE-BRAIN-SPEC.md.
 *
 * A. Excursion helpers: peaks + timings + checkpoints fold correctly,
 *    path_r parse/close-stamp round-trips, R conversion signs.
 * B. Recipe grader: R0 IS the booked r_multiple on every fixture (the
 *    control identity — if this ever fails, every ΔR is fiction);
 *    R1/R2/R3/R4 hand-computed cases incl. the null-data cases.
 * C. Standings + promotion bar: paired-subset math, the bar's four
 *    conditions, the n=49 vs n=50 edge.
 * D. FAVOR buckets: the spec bar at its edges (n 29/30, avgR
 *    0.24/0.25, WR 0.44/0.45); bucket keys carry NO ticker dimension.
 * E. Setup grading: the A/B/C truth table (all layers live + the
 *    layer-off completions) and the size multipliers.
 * F. Grade proof: A-vs-C expectancy + the honesty flag's n floor.
 * G. Kill switches: WIN_SIDE_BRAIN / WIN_SIDE_RECIPES /
 *    WIN_SIDE_GRADING each read live from env.
 * H. Source pins: excursion columns ensured; the lane writes the
 *    excursion record + grade stamp + recipe defaults act (trail /
 *    time-stop / wide stop); the live lane scales by grade; the tap
 *    route exists; the improvement loop carries the section; the
 *    panel renders it; sw vedd-v308; the win-side module imports no
 *    AI service (zero new AI calls — the $2/day pool is untouched).
 * I. Diff scope vs 4fc2ab9a: the AI pool, judge, watch plans,
 *    small-account ladder, and the crypto/Sol lanes are untouched.
 *
 * Run: DATABASE_URL unset → all sections (pure + source pins only).
 *   npx tsx scripts/check-win-side-brain.ts
 */
import { execSync } from 'child_process';
import { readFileSync } from 'fs';
import path from 'path';

let pass = 0, fail = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`); }
}
const near = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) <= eps;
const read = (p: string) => readFileSync(path.join(process.cwd(), p), 'utf8');

async function main() {
  for (const k of Object.keys(process.env)) if (k.startsWith('WIN_SIDE')) delete process.env[k];

  const ws = await import('../server/services/win-side-brain');

  // ── A. excursion helpers ──────────────────────────────────────────
  console.log('A. excursion record');
  {
    const st = ws.newExcursionState();
    ws.observeExcursionCandle(st, { atMin: 10, gainPct: 1.0, adversePct: 0.5, closeR: 0.4 });
    ws.observeExcursionCandle(st, { atMin: 16, gainPct: 2.5, adversePct: 0.7, closeR: 1.1 });
    ws.observeExcursionCandle(st, { atMin: 31, gainPct: 2.0, adversePct: 1.8, closeR: 0.2 });
    ws.observeExcursionCandle(st, { atMin: 61, gainPct: 2.2, adversePct: 1.2, closeR: 0.9 });
    check('A1 peaks tracked', st.peakGainPct === 2.5 && st.peakLossPct === 1.8);
    check('A2 peak timings tracked', st.peakGainAtMin === 16 && st.peakLossAtMin === 31);
    check('A3 checkpoints stamped by first candle at/past the mark', st.pathR['15'] === 1.1 && st.pathR['30'] === 0.2 && st.pathR['60'] === 0.9 && st.pathR['120'] == null);
    const closed = ws.withCloseCheckpoint(st.pathR, -0.75);
    check('A4 close checkpoint = booked R', closed?.close === -0.75 && closed?.['15'] === 1.1);
    check('A5 parsePathR round-trips + rejects junk', ws.parsePathR(JSON.stringify({ '15': 0.5 }))?.['15'] === 0.5 && ws.parsePathR('nope') === null && ws.parsePathR([1, 2]) === null);
    check('A6 signed returns flip with direction', ws.signedReturnPct('long', 100, 103) === 3 && ws.signedReturnPct('short', 100, 103) === -3);
    check('A7 R conversion', ws.rFromReturnPct(3, 2) === 1.5 && ws.rFromReturnPct(3, 0) === null);
  }

  // ── B. recipe grader ──────────────────────────────────────────────
  console.log('B. recipe grader');
  const T = (over: Partial<import('../server/services/win-side-brain').RecipeTradeFacts>): import('../server/services/win-side-brain').RecipeTradeFacts => ({
    direction: 'long', entryPrice: 100, takeProfit: 104, slPct: 2,
    rMultiple: -1, exitReason: 'stop', peakGainPct: 0.5, peakGainAtMin: 10, peakLossPct: 2, pathR: null, ...over,
  });
  {
    const fixtures = [
      T({}), T({ rMultiple: 2, exitReason: 'target' }),
      T({ rMultiple: 0.3, exitReason: 'time limit', pathR: { '15': 0.1 } }),
      T({ rMultiple: -0.5, exitReason: 'trail', pathR: { '15': 1.4, '30': 0.2 } }),
    ];
    check('B1 R0 identity: the control IS the booked R on every fixture', fixtures.every((f) => ws.gradeRecipe(f, 'R0') === f.rMultiple));

    const armedFaded = T({ pathR: { '15': 0.4, '30': 1.2, '60': 0.5, '120': -0.2 } });
    check('B2 R1 armed then trailed back = 0', ws.gradeRecipe(armedFaded, 'R1') === 0);
    check('B3 R2 banks half = +0.5 on the same path', ws.gradeRecipe(armedFaded, 'R2') === 0.5);
    const toTarget = T({ rMultiple: 2, exitReason: 'target', pathR: { '15': 1.1, '30': 2.0 } });
    check('B4 R1 target exit books the target R', ws.gradeRecipe(toTarget, 'R1') === 2);
    const neverArmed = T({ peakGainPct: 0.8, pathR: { '15': 0.3, '30': 0.2 } });
    check('B5 R1 never armed = as traded', ws.gradeRecipe(neverArmed, 'R1') === -1 && ws.gradeRecipe(neverArmed, 'R2') === -1);
    const peakArmed = T({ peakGainPct: 2.6, peakGainAtMin: 20, pathR: { '15': 0.2, '30': -0.5 } });
    check('B6 R1 armed by the recorded peak between checkpoints = 0', ws.gradeRecipe(peakArmed, 'R1') === 0);
    check('B7 R1/R4 need path data (null, never invented)', ws.gradeRecipe(T({ peakGainPct: null }), 'R1') === null && ws.gradeRecipe(T({}), 'R4') === null);
    check('B7b R1 with a sub-1R peak but no checkpoints grades as traded (the trail provably never armed)', ws.gradeRecipe(T({}), 'R1') === -1);
    check('B8 R3 needs the adverse record', ws.gradeRecipe(T({ peakLossPct: null, pathR: { '15': 0 } }), 'R3') === null);
    check('B9 R3 breached wide stop = -1.5', ws.gradeRecipe(T({ peakLossPct: 3.4, pathR: { '15': -0.5 } }), 'R3') === -1.5);
    const noiseStop = T({ peakLossPct: 1.8, pathR: { '15': -0.3, '30': -0.9, '60': -0.4 } });
    check('B10 R3 noise stop graded at the last checkpoint', ws.gradeRecipe(noiseStop, 'R3') === -0.4);
    check('B11 R3 target exit still books the target', ws.gradeRecipe(T({ rMultiple: 2, exitReason: 'target', peakLossPct: 1.0 }), 'R3') === 2);
    check('B12 R4 dead at 2h = out at the checkpoint', ws.gradeRecipe(T({ rMultiple: -1, pathR: { '120': 0.1 } }), 'R4') === 0.1);
    check('B13 R4 alive at 2h = as traded', ws.gradeRecipe(T({ rMultiple: 1.4, exitReason: 'target', pathR: { '120': 0.5 } }), 'R4') === 1.4);
    const short = T({ direction: 'short', takeProfit: 96, rMultiple: 2, exitReason: 'target', peakLossPct: 1.0 });
    check('B14 target R is direction-aware (short)', ws.targetRof(short) === 2 && ws.gradeRecipe(short, 'R3') === 2);
  }

  // ── C. standings + promotion bar ──────────────────────────────────
  console.log('C. standings + promotion bar');
  {
    const mk = (n: number) => Array.from({ length: n }, () => T({ pathR: { '30': 1.2, '120': -0.2 } }));
    const rep50 = ws.gradeStrategyRecipes('s', mk(50));
    const r1 = rep50.standings.find((s) => s.recipe === 'R1')!;
    const r0 = rep50.standings.find((s) => s.recipe === 'R0')!;
    check('C1 paired math: R0 avg = -1, R1 avg = 0, ΔR = +1', r0.avgR === -1 && r1.avgR === 0 && r1.deltaR === 1);
    check('C2 drawdown: control 50R, R1 0R', r0.maxDrawdownR === 50 && r1.maxDrawdownR === 0);
    check('C3 bar clears at exactly 50 shared signals; R2 leads (banked half beats the pure trail here)', r1.clearsBar === true && rep50.leader === 'R2');
    const rep49 = ws.gradeStrategyRecipes('s', mk(49));
    const r1b = rep49.standings.find((s) => s.recipe === 'R1')!;
    check('C4 bar refuses at 49 (reason names the count)', r1b.clearsBar === false && r1b.barReasons.some((x) => x.includes('50')));
    const flat = ws.gradeStrategyRecipes('s', Array.from({ length: 60 }, () => T({ rMultiple: 2, exitReason: 'target', peakLossPct: 1, pathR: { '30': 0.5 } })));
    check('C5 no free bar: a recipe that adds nothing does not clear', flat.standings.every((s) => s.recipe === 'R0' || !s.clearsBar));
  }

  // ── D. FAVOR buckets ──────────────────────────────────────────────
  console.log('D. FAVOR buckets');
  {
    const rows = (n: number, r: number) => Array.from({ length: n }, () => ({
      strategy: 's', rMultiple: r, session_et: 'regular', direction: 'long', atr_pct: 1.2,
      funding_rate_at_entry: 0.01, htf_aligned: true, hour_et: 10, vp_position: 'above_value', ai_judge_verdict: 'approve',
    }));
    const at30 = ws.aggregateFavorBuckets([...rows(15, 1), ...rows(15, -0.4)]); // avgR = 0.3, WR = 0.5
    const fav = at30.find((b) => b.dim === 'session' && b.bucket === 'regular')!;
    check('D1 bar met: n=30, avgR +0.30, WR 50% → FAVOR', fav.favor === true && fav.n === 30 && near(fav.avgR, 0.3));
    const at29 = ws.aggregateFavorBuckets([...rows(15, 1), ...rows(14, -0.4)]);
    check('D2 n=29 → not FAVOR', at29.find((b) => b.dim === 'session')!.favor === false);
    const lowR = ws.aggregateFavorBuckets([...rows(20, 0.4), ...rows(20, 0)]); // avgR 0.2 < 0.25
    check('D3 avgR under +0.25 → not FAVOR', lowR.find((b) => b.dim === 'session')!.favor === false);
    const keys = ws.winSideBucketsOf({ session_et: 'regular', direction: 'long', atr_pct: 1.2, funding_rate_at_entry: 0.01, htf_aligned: true, hour_et: 10, vp_position: 'above_value', ai_judge_verdict: 'approve' });
    check('D4 bucket dims: durable conditions + judge, NEVER a ticker', !('ticker' in keys) && keys.judge === 'approve' && keys.htf === 'aligned' && keys.volatility === 'atr1-2%');
    const alien = { session: 'overnight', side: 'short', volatility: 'atr2%+', funding: 'negative', htf: 'against', hourEt: '20-24ET', vp: 'below_value', judge: 'reject' };
    check('D5 favorMatchFor matches on the candidate\u2019s own values', ws.favorMatchFor(at30, 's', keys) === true && ws.favorMatchFor(at30, 'other', keys) === false && ws.favorMatchFor(at30, 's', alien) === false);
  }

  // ── E. setup grading ──────────────────────────────────────────────
  console.log('E. setup grading');
  {
    const all = { judge: true, plan: true };
    check('E1 3 of 3 → A', ws.gradeSetup({ favor: true, judge: true, plan: true }, all) === 'A');
    check('E2 2 of 3 → B (A demands all three)', ws.gradeSetup({ favor: true, judge: true, plan: false }, all) === 'B');
    check('E3 1 of 3 → B', ws.gradeSetup({ favor: false, judge: true, plan: false }, all) === 'B');
    check('E4 0 of 3 → C', ws.gradeSetup({ favor: false, judge: false, plan: false }, all) === 'C');
    check('E5 judge+plan without FAVOR is never A', ws.gradeSetup({ favor: false, judge: true, plan: true }, all) === 'B');
    check('E6 layers off are not counted against the candidate', ws.gradeSetup({ favor: true, judge: false, plan: false }, { judge: false, plan: false }) === 'A');
    check('E7 multipliers: A full, B half, C zero, ungraded untouched', ws.gradeSizeMultiplier('A') === 1 && ws.gradeSizeMultiplier('B') === 0.5 && ws.gradeSizeMultiplier('C') === 0 && ws.gradeSizeMultiplier(null) === 1);
  }

  // ── F. grade proof ────────────────────────────────────────────────
  console.log('F. grade proof');
  {
    const rows = [
      ...Array.from({ length: 10 }, () => ({ grade: 'A', rMultiple: 1 })),
      ...Array.from({ length: 10 }, () => ({ grade: 'C', rMultiple: -1 })),
      { grade: 'B', rMultiple: 0.2 }, { grade: null, rMultiple: 5 },
    ];
    const proof = ws.summarizeGradeProof(rows);
    check('F1 A out-earns C on real counts → working', proof.working === true && proof.a.avgR === 1 && proof.c.avgR === -1 && proof.b.n === 1);
    const thin = ws.summarizeGradeProof([{ grade: 'A', rMultiple: 3 }, { grade: 'C', rMultiple: -3 }]);
    check('F2 thin counts → verdict withheld (null), never claimed', thin.working === null);
    const bad = ws.summarizeGradeProof([
      ...Array.from({ length: 10 }, () => ({ grade: 'A', rMultiple: -0.5 })),
      ...Array.from({ length: 10 }, () => ({ grade: 'C', rMultiple: 0.5 })),
    ]);
    check('F3 A under C → the panel says NOT working', bad.working === false);
  }

  // ── G. kill switches ──────────────────────────────────────────────
  console.log('G. kill switches');
  {
    check('G1 defaults: all on', ws.winSideBrainOn() && ws.winSideRecipesOn() && ws.winSideGradingOn());
    process.env.WIN_SIDE_GRADING = 'off';
    check('G2 WIN_SIDE_GRADING=off idles sizing only', !ws.winSideGradingOn() && ws.winSideRecipesOn() && ws.winSideBrainOn());
    process.env.WIN_SIDE_RECIPES = 'off';
    check('G3 WIN_SIDE_RECIPES=off idles recipes only', !ws.winSideRecipesOn() && ws.winSideBrainOn());
    process.env.WIN_SIDE_BRAIN = 'off';
    check('G4 WIN_SIDE_BRAIN=off is the master', !ws.winSideBrainOn() && !ws.winSideRecipesOn() && !ws.winSideGradingOn());
    delete process.env.WIN_SIDE_BRAIN; delete process.env.WIN_SIDE_RECIPES; delete process.env.WIN_SIDE_GRADING;
  }

  // ── H. source pins ────────────────────────────────────────────────
  console.log('H. source pins');
  {
    const ensure = read('server/services/ensure-kalshi-perp-shadow-tables.ts');
    check('H1 excursion columns ensured on the trades row', ['peak_loss_pct', 'peak_gain_at_min', 'peak_loss_at_min', 'path_r jsonb'].every((s) => ensure.includes(s)));
    check('H2 grade columns ensured on the context row', ['setup_grade', 'grade_favor', 'grade_judge', 'grade_plan'].every((s) => ensure.includes(s)));
    const lane = read('server/services/kalshi-stock-shadow.ts');
    check('H3 the resolver walk folds the excursion record', lane.includes('observeExcursionCandle') && lane.includes('peak_loss_pct=$2'));
    check('H4 the close stamps the terminal checkpoint', lane.includes('withCloseCheckpoint'));
    check('H5 recipe defaults act: trail + time stop + wide stop', lane.includes("why = 'recipe_trail'") && lane.includes("why = 'recipe_time_stop'") && lane.includes("=== 'R3' ? slPct * 1.5 : slPct"));
    check('H6 entries are grade-stamped at the context insert', lane.includes('setupGrade = gradeSetup(') && lane.includes('setup_grade, grade_favor, grade_judge, grade_plan'));
    check('H7 the panel payload carries the win-side section', lane.includes('getWinSidePanelReport'));
    const live = read('server/services/kalshi-perp-live.ts');
    check('H8 live sizing scales by grade, C blocks the entry', live.includes('gradeSizeMultiplier') && live.includes('win-side grade C'));
    check('H9 the live row carries the grade', live.includes('setup_grade') && read('server/services/ensure-kalshi-perp-live-tables.ts').includes('setup_grade'));
    const routes = read('server/routes.ts');
    check('H10 Chris\u2019s tap route exists and validates the recipe', routes.includes('/api/kalshi-win-side/recipe-default') && routes.includes('RECIPE_IDS'));
    const loop = read('server/services/improvement-loop.ts');
    check('H11 the improvement loop snapshot carries the win-side section', loop.includes('buildWinSideLoopSection') && loop.includes('winSide'));
    const panel = read('client/src/components/kalshi-shadow-panel.tsx');
    check('H12 the panel renders standings, proposals, FAVOR and the grade proof', panel.includes('WinSideSection') && panel.includes('Are the grades real?') && panel.includes('/api/kalshi-win-side/recipe-default'));
    check('H13 sw bumped to vedd-v308', read('client/public/sw.js').includes('vedd-v308'));
    const mod = read('server/services/win-side-brain.ts');
    check('H14 zero new AI calls: the module imports no AI service and no lane', !/from '\.\/(kalshi-perp-ai-judge|kalshi-perp-watch-plans|ai-|engine-ai|kalshi-stock-shadow)/.test(mod) && !mod.includes('openai') && !mod.includes('anthropic'));
    check('H15 FAVOR never gates: the module exports no block/verdict for the entry path', !mod.includes('blocked') && !mod.includes('evaluatePerpBrainGate'));
  }

  // ── I. diff scope ─────────────────────────────────────────────────
  console.log('I. diff scope vs 4fc2ab9a');
  {
    let changed: string[] = [];
    try {
      changed = execSync('git diff --name-only 4fc2ab9a -- server/services', { encoding: 'utf8' }).split('\n').filter(Boolean);
    } catch { check('I0 git diff available', false, 'could not run git diff'); }
    const untouchable = [
      'server/services/ai-engine-budget.ts', 'server/services/ai-budget-degrade.ts',
      'server/services/kalshi-perp-ai-judge.ts', 'server/services/kalshi-perp-watch-plans.ts',
      'server/services/kalshi-perp-small-account.ts', 'server/services/crypto-shadow.ts',
      'server/services/sol-engine.ts', 'server/services/kalshi-perp-brain.ts',
    ];
    check('I1 AI pool, judge, plans, ladder, sibling lanes untouched', untouchable.every((f) => !changed.includes(f)), changed.join(','));
    const allowed = [
      'server/services/win-side-brain.ts', 'server/services/kalshi-stock-shadow.ts',
      'server/services/kalshi-perp-live.ts', 'server/services/improvement-loop.ts',
      'server/services/ensure-kalshi-perp-shadow-tables.ts', 'server/services/ensure-kalshi-perp-live-tables.ts',
    ];
    check('I2 server/services changes are exactly the win-side scope', changed.every((f) => allowed.includes(f)), changed.join(','));
  }

  console.log(`\ncheck-win-side-brain: ${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
