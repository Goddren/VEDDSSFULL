/**
 * check-win-side-lanes.ts — Win-Side Brain, all-lanes extension
 * (2026-12-06): the Kalshi perp win-side machinery (PR #130) carried
 * to the Sol, crypto, and FX shadow lanes. Spec:
 * goals/continuous-learning-upgrade-across-all-engines-kalshi-perp-first/
 * files/WIN-SIDE-BRAIN-SPEC.md (§3–§7, lane order Kalshi → Sol →
 * crypto → FX).
 *
 * A. Lane bucket maps: durable conditions only — NO symbol/mint/
 *    underlying/pair dimension anywhere (Chris's never-per-token rule).
 * B. Fact normalizers: each lane's closed rows become the shared
 *    RecipeTradeFacts honestly (direction normalized, R derived the
 *    lane's own way, unreconstructable rows refused, never invented).
 * C. Recipe grading on lane-shaped fixtures: R0 identity per lane;
 *    the promotion bar at 50 vs 49 shared signals; FX's R4 honestly
 *    null (its M15 bars carry no close, so no 2h checkpoint exists).
 * D. FAVOR aggregation: the SHARED bar (n ≥ 30, avgR ≥ +0.25,
 *    WR ≥ 45%) at its edges, computed from per-lane bucket maps.
 * E. Kill switches: with WIN_SIDE_BRAIN=off the lane panel report is
 *    the disabled shape and the favor map is empty — no DB touched.
 * F. Source pins: excursion columns ensured per lane; each lane's
 *    resolver/monitor folds the record; each lane's entries are
 *    grade-stamped; the lane tap route exists; the improvement loop
 *    carries the per-lane section; the lanes module imports no AI
 *    service (zero new AI calls).
 * G. Diff scope vs HEAD: server/services changes are exactly the
 *    win-side scope for this build (the sibling-lane files the
 *    Kalshi-only check pinned as untouched are THIS build's subject;
 *    the AI pool, judges, watch plans, and live lanes stay untouched).
 *
 * Run: DATABASE_URL unset → all sections (pure + source pins only).
 *   npx tsx scripts/check-win-side-lanes.ts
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

  const lanes = await import('../server/services/win-side-lanes');
  const ws = await import('../server/services/win-side-brain');

  // ── A. lane bucket maps ───────────────────────────────────────────
  console.log('A. lane bucket maps — durable conditions only');
  {
    const sol = lanes.solWinSideBucketsOf({ session: 'New York', hour_utc: 17, liquidity_usd: 50_000, price_change_1h: 55, buy_ratio_1h: 0.7, token_age_hours: 10, dex: 'raydium' });
    check('A1 sol dims: session/hour/liquidity/momentum/buyRatio/age/dex', sol.session === 'New York' && sol.hourUtc === '16-20UTC' && sol.liquidity === '25-100k' && sol.momentum1h === 'up40%+' && sol.buyRatio === 'buyers65%+' && sol.age === '<24h' && sol.dex === 'raydium');
    const crypto = lanes.cryptoWinSideBucketsOf({ direction: 'hypothetical_short', atr_pct: 1.4, htf_aligned: false, hour_utc: 3, liquidity_usd: 2_000_000, buy_share_h1: 0.4, token_age_hours: 100 });
    check('A2 crypto dims: side normalized, volatility band matches the Kalshi bands', crypto.side === 'short' && crypto.volatility === 'atr1-2%' && crypto.htf === 'against' && crypto.hourUtc === '00-04UTC' && crypto.liquidity === '1M-10M' && crypto.buyShare === 'sellers<45%' && crypto.age === '3-30d');
    const fx = lanes.fxWinSideBucketsOf({ session: 'Asian', direction: 'SELL' });
    check('A3 fx dims: session + side only (that is all the lane records)', fx.session === 'Asian' && fx.side === 'short' && Object.keys(fx).length === 2);
    const all = { ...sol, ...crypto, ...fx };
    check('A4 NEVER per-token: no symbol/mint/underlying/pair/ticker dimension in any lane',
      !['symbol', 'mint', 'underlying', 'pair', 'ticker', 'token'].some((k) => k in all));
    check('A5 empty context → empty buckets (no invented dimensions)',
      Object.keys(lanes.solWinSideBucketsOf({})).length === 0 && Object.keys(lanes.cryptoWinSideBucketsOf({})).length === 0 && Object.keys(lanes.fxWinSideBucketsOf({})).length === 0);
  }

  // ── B. fact normalizers ───────────────────────────────────────────
  console.log('B. fact normalizers');
  {
    const c = lanes.cryptoRecipeFacts({ strategy: 'momentum', direction: 'hypothetical_short', entry_price: 100, take_profit: 96, sl_pct: 2, r_multiple: 2, exit_reason: 'target', peak_gain_pct: 4, peak_gain_at_min: 30, peak_loss_pct: 1, path_r: { '15': 0.5 } });
    check('B1 crypto: hypothetical_short → short, fields carried', c.direction === 'short' && c.rMultiple === 2 && c.pathR?.['15'] === 0.5);
    const s = lanes.solRecipeFacts({ strategy_id: 'pump_scalp_60', entry_price: 2, target_pct: 30, sl_pct: 15, net_pct: 7.5, exit_reason: 'tp', peak_gain_pct: 12, peak_gain_at_min: 20, peak_loss_pct: 6, path_r: { '30': 0.4 } });
    check('B2 sol: R = net ÷ stop, target price re-derived, tp → target', !!s && s.rMultiple === 0.5 && near(s.takeProfit, 2.6) && s.exitReason === 'target');
    check('B3 sol: a row with no stop % is refused, never graded on invented R', lanes.solRecipeFacts({ strategy_id: 'x', entry_price: 2, target_pct: 30, sl_pct: null, net_pct: 5 }) === null);
    const f = lanes.fxRecipeFacts({ source: 'session_block', direction: 'SELL', entry: 1.27, stop_loss: 1.2725, take_profit: 1.265, r_multiple: -1, status: 'loss', peak_gain_pct: 0.1, peak_gain_at_min: 45, peak_loss_pct: 0.2, path_r: { close: -1 } });
    check('B4 fx: SELL → short, stop % re-derived from entry/stop, loss → stop', !!f && f.direction === 'short' && near(f.slPct, 0.0025 / 1.27 * 100, 1e-6) && f.exitReason === 'stop' && f.strategy === 'session_block');
    check('B5 fx: a row with stop == entry is refused', lanes.fxRecipeFacts({ source: 'x', direction: 'BUY', entry: 100, stop_loss: 100, take_profit: 101, r_multiple: 0, status: 'win' }) === null);
  }

  // ── C. recipe grading on lane fixtures ────────────────────────────
  console.log('C. recipe grading on lane fixtures');
  {
    const mkCrypto = (n: number) => Array.from({ length: n }, () => lanes.cryptoRecipeFacts({
      strategy: 'momentum', direction: 'long', entry_price: 100, take_profit: 104, sl_pct: 2,
      r_multiple: -1, exit_reason: 'stop', peak_gain_pct: 2.6, peak_gain_at_min: 25, peak_loss_pct: 2,
      path_r: { '30': 1.2, '120': -0.2 },
    }));
    const rep50 = ws.gradeStrategyRecipes('momentum', mkCrypto(50));
    const r1 = rep50.standings.find((s) => s.recipe === 'R1')!;
    check('C1 crypto fixtures: R0 identity + R1 clears the bar at 50 shared signals', rep50.standings.find((s) => s.recipe === 'R0')!.avgR === -1 && r1.avgR === 0 && r1.clearsBar === true);
    const rep49 = ws.gradeStrategyRecipes('momentum', mkCrypto(49));
    check('C2 the bar refuses at 49', rep49.standings.find((s) => s.recipe === 'R1')!.clearsBar === false);
    const fxTrade = lanes.fxRecipeFacts({ source: 's', direction: 'BUY', entry: 100, stop_loss: 99, take_profit: 102, r_multiple: -1, status: 'loss', peak_gain_pct: 0.5, peak_gain_at_min: 10, peak_loss_pct: 1, path_r: { close: -1 } })!;
    check('C3 fx: R0 identity holds; R4 is honestly null (no 2h checkpoint exists in high/low-only bars)',
      ws.gradeRecipe(fxTrade, 'R0') === -1 && ws.gradeRecipe(fxTrade, 'R4') === null);
    const solTrade = lanes.solRecipeFacts({ strategy_id: 's', entry_price: 100, target_pct: 30, sl_pct: 15, net_pct: -15, exit_reason: 'sl', peak_gain_pct: 20, peak_gain_at_min: 12, peak_loss_pct: 15, path_r: { '15': 1.3, '30': 0.1 } })!;
    check('C4 sol: R1 armed by the +1R checkpoint then trailed to breakeven = 0', ws.gradeRecipe(solTrade, 'R1') === 0);
  }

  // ── D. FAVOR aggregation — the shared bar ─────────────────────────
  console.log('D. FAVOR aggregation');
  {
    const rows = (n: number, r: number) => Array.from({ length: n }, () => ({
      strategy: 's', rMultiple: r, buckets: lanes.cryptoWinSideBucketsOf({ direction: 'long', atr_pct: 1.2 }),
    }));
    const at30 = lanes.aggregateLaneFavorBuckets([...rows(15, 1), ...rows(15, -0.4)]);
    const fav = at30.find((b) => b.dim === 'side' && b.bucket === 'long')!;
    check('D1 bar met: n=30, avgR +0.30, WR 50% → FAVOR (same bar as Kalshi)', fav.favor === true && fav.n === 30 && near(fav.avgR, 0.3));
    const at29 = lanes.aggregateLaneFavorBuckets([...rows(15, 1), ...rows(14, -0.4)]);
    check('D2 n=29 → not FAVOR', at29.find((b) => b.dim === 'side')!.favor === false);
    const lowR = lanes.aggregateLaneFavorBuckets([...rows(20, 0.4), ...rows(20, 0)]);
    check('D3 avgR under +0.25 → not FAVOR', lowR.find((b) => b.dim === 'side')!.favor === false);
    check('D4 favorMatchFor works on lane buckets (the entry path consult)',
      ws.favorMatchFor(at30, 's', lanes.cryptoWinSideBucketsOf({ direction: 'long', atr_pct: 1.2 })) === true &&
      ws.favorMatchFor(at30, 'other', lanes.cryptoWinSideBucketsOf({ direction: 'long', atr_pct: 1.2 })) === false);
  }

  // ── E. kill switches ──────────────────────────────────────────────
  console.log('E. kill switches');
  {
    process.env.WIN_SIDE_BRAIN = 'off';
    const rep = await lanes.getLaneWinSidePanelReport('crypto', 1);
    check('E1 master off → disabled report shape, no strategies, no proposals',
      rep.enabled === false && rep.strategies.length === 0 && rep.proposals.length === 0 && rep.lane === 'crypto');
    const favOff = await lanes.computeLaneFavorBuckets('sol', 1);
    check('E2 master off → favor map empty (entries grade exactly as before)', favOff.length === 0);
    const repsOff = await lanes.computeLaneRecipeReports('fx', 1);
    check('E3 master off → no recipe reports', repsOff.length === 0);
    delete process.env.WIN_SIDE_BRAIN;
    check('E4 switches read live from env (back on)', ws.winSideBrainOn() === true);
  }

  // ── F. source pins ────────────────────────────────────────────────
  console.log('F. source pins');
  {
    const crypto = read('server/services/crypto-shadow.ts');
    check('F1 crypto: excursion + grade columns ensured', ['peak_loss_pct', 'peak_gain_at_min', 'peak_loss_at_min', 'path_r jsonb', 'setup_grade', 'grade_favor', 'grade_judge', 'grade_plan'].every((s) => crypto.includes(s)));
    check('F2 crypto: the resolver folds polls into the excursion record + close checkpoint',
      crypto.includes('observeExcursionCandle') && crypto.includes('withCloseCheckpoint') && crypto.includes('peak_loss_pct=$2'));
    check('F3 crypto: entries are grade-stamped at the context insert',
      crypto.includes('setupGrade = gradeSetup(') && crypto.includes('setup_grade, grade_favor, grade_judge, grade_plan') && crypto.includes("judge?.verdict === 'confirmed'"));
    const solStats = read('server/services/sol-shadow-stats.ts');
    check('F4 sol: excursion + R + grade columns ensured on the context row',
      ['peak_loss_pct', 'peak_gain_at_min', 'path_r jsonb', 'sl_pct', 'target_pct', 'r_multiple', 'setup_grade', 'grade_favor'].every((s) => solStats.includes(s)));
    check('F5 sol: the close write carries the excursion + R record',
      solStats.includes('peak_loss_pct=COALESCE($12') && solStats.includes('path_r=COALESCE($15::jsonb') && solStats.includes('r_multiple=COALESCE($18'));
    const solEngine = read('server/services/sol-engine.ts');
    check('F6 sol: the shadow monitor folds the excursion + entries are grade-stamped',
      solEngine.includes('observeExcursionCandle') && solEngine.includes('troughPrice') && solEngine.includes('withCloseCheckpoint') && solEngine.includes('computeLaneFavorBuckets') && solEngine.includes('setupGrade'));
    const fx = read('server/services/brain-shadow.ts');
    check('F7 fx: excursion + grade columns ensured; the bar walk folds the peaks; the close stamps the terminal checkpoint',
      ['peak_loss_pct', 'path_r jsonb', 'setup_grade', 'grade_favor'].every((s) => fx.includes(s)) && fx.includes('observeExcursionCandle') && fx.includes('withCloseCheckpoint'));
    check('F8 fx: shadow opens are grade-stamped (FAVOR leg)', fx.includes('gradeSetup(legs') && fx.includes('setup_grade, grade_favor'));
    const routes = read('server/routes.ts');
    check('F9 the lane panel + tap routes exist and validate lane + recipe',
      routes.includes('/api/win-side-lanes') && routes.includes('/api/win-side-lanes/recipe-default') && routes.includes('isWinSideLane') && routes.includes('setLaneRecipeDefault'));
    const loop = read('server/services/improvement-loop.ts');
    check('F10 the improvement loop snapshot carries the per-lane section', loop.includes('winSideLanes') && loop.includes('buildLaneWinSideLoopSection'));
    const mod = read('server/services/win-side-lanes.ts');
    check('F11 zero new AI calls: the lanes module imports no AI service and no lane engine',
      !/from '\.\/(crypto-shadow|sol-engine|brain-shadow|kalshi|ai-|engine-ai)/.test(mod) && !mod.includes('openai') && !mod.includes('anthropic'));
    check('F12 lane defaults are lane-scoped (a tap cannot leak across lanes)', mod.includes('recipe_defaults:${lane}:${userId}'));
  }

  // ── G. diff scope ─────────────────────────────────────────────────
  console.log('G. diff scope vs HEAD');
  {
    let changed: string[] = [];
    try {
      changed = execSync('git diff --name-only HEAD -- server/services', { encoding: 'utf8' }).split('\n').filter(Boolean);
    } catch { check('G0 git diff available', false, 'could not run git diff'); }
    const untouchable = [
      'server/services/ai-engine-budget.ts', 'server/services/ai-budget-degrade.ts',
      'server/services/kalshi-perp-ai-judge.ts', 'server/services/kalshi-perp-watch-plans.ts',
      'server/services/crypto-watch-plans.ts', 'server/services/kalshi-perp-small-account.ts',
      'server/services/kalshi-perp-live.ts', 'server/services/kalshi-stock-shadow.ts',
      'server/services/win-side-brain.ts', 'server/services/sol-brain.ts', 'server/services/crypto-brain.ts',
    ];
    check('G1 AI pool, judges, plans, ladder, live lanes, and the Kalshi module untouched', untouchable.every((f) => !changed.includes(f)), changed.join(','));
    const allowed = [
      'server/services/crypto-shadow.ts', 'server/services/sol-engine.ts',
      'server/services/sol-shadow-stats.ts', 'server/services/brain-shadow.ts',
      'server/services/improvement-loop.ts',
    ];
    check('G2 tracked server/services changes are exactly the extension scope (win-side-lanes.ts is new/untracked)', changed.every((f) => allowed.includes(f)), changed.join(','));
  }

  console.log(`\ncheck-win-side-lanes: ${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
