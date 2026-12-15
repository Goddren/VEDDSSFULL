/**
 * FX AI pool reserve + pool watchdog — verification checks (2026-12-14).
 *
 * Run:  node --import tsx/esm scripts/check-fx-ai-pool-reserve.ts
 * (DATABASE_URL unset: persistence is best-effort, in-process counters
 * are what these checks exercise.)
 *
 * The incident: pool resets 00:00 UTC, London opens 08:00 UTC; the
 * protected lane (watch plans + judges + entry variants + FX scan)
 * drained the reserve before London and MT5 confirmations were
 * REJECTED "AI tapped out" (live: cap 200¢, spend 206.85¢,
 * protected 138.3¢, general 68.55¢, 4,296 blocked).
 *
 * Pinned here:
 *   A. FX-reserve env parsing + kill switches.
 *   B. Three tiers: general stops cap−100, protected stops cap−50
 *      (fx-reserve stop), fx spends the whole pool to the cap.
 *   C. Balances: pool remaining, FX reserve remaining, lane spends.
 *   D. Watchdog: pre-London burn projection tightens/freezes
 *      general+protected earlier (never fx, never raises cap), names
 *      the culprit lane, alerts throttled, expires at London;
 *      AI_POOL_WATCHDOG=off disables tightening.
 *   E. Persistence merge (old rows, watchdog freeze survives).
 *   F. Source pins: 'fx' claimed only by routes.ts chart-data ×3;
 *      decision-feed + dashboard + daily report + health surfaces;
 *      watchdog started on boot.
 */
import { readFileSync, readdirSync } from 'node:fs';

delete process.env.AI_COST_DISCIPLINE;
delete process.env.AI_BUDGET_RESERVE;
delete process.env.AI_BUDGET_FX_RESERVE;
delete process.env.AI_POOL_LONDON_UTC_HOUR;
process.env.AI_ENGINE_DAILY_BUDGET_CENTS = '200';
process.env.AI_BUDGET_RESERVE_CENTS = '100';
process.env.AI_BUDGET_FX_RESERVE_CENTS = '50';
process.env.AI_ENGINE_CONFIRM_EST_CENTS = '10';
process.env.AI_POOL_WATCHDOG = 'off';
process.env.AI_POOL_SESSION_RESERVES = 'off'; // legacy $2 pool suite; session reserves in check-ai-pool-session-reserves // A–C test static tiers; D re-arms it

let failures = 0;
let passes = 0;
function check(name: string, cond: boolean, detail = ''): void {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (cond) passes++; else failures++;
}
const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const count = (haystack: string, needle: string) => haystack.split(needle).length - 1;
const today = new Date().toISOString().slice(0, 10);
const atUtc = (hhmm: string) => new Date(`${today}T${hhmm}:00.000Z`);

const budget = await import('../server/services/ai-engine-budget');

// ── A. Env parsing / kill switches ────────────────────────────────────────
{
  delete process.env.AI_BUDGET_FX_RESERVE_CENTS;
  check('A1 FX reserve defaults to 50 cents', budget.engineAiBudgetFxReserveCents() === 50);
  process.env.AI_BUDGET_FX_RESERVE_CENTS = '0';
  check('A2 explicit FX reserve 0 is honored', budget.engineAiBudgetFxReserveCents() === 0);
  process.env.AI_BUDGET_FX_RESERVE_CENTS = 'abc';
  check('A3 non-numeric FX reserve falls back to 50', budget.engineAiBudgetFxReserveCents() === 50);
  process.env.AI_BUDGET_FX_RESERVE_CENTS = '50';
  check('A4 FX reserve on by default', budget.aiBudgetFxReserveEnabled() === true);
  process.env.AI_BUDGET_FX_RESERVE = 'off';
  check('A5 AI_BUDGET_FX_RESERVE=off reports off (and watchdog with it)',
    budget.aiBudgetFxReserveEnabled() === false && budget.aiPoolWatchdogEnabled() === false);
  delete process.env.AI_BUDGET_FX_RESERVE;
  check('A6 London hour defaults to 08 UTC', budget.aiPoolLondonUtcHour() === 8);
}

// ── B. Three tiers ────────────────────────────────────────────────────────
{
  const U = 960101;
  for (let i = 0; i < 10; i++) budget.meterEngineAiConfirmation(U, 1, 'general'); // 100¢
  const gGen = await budget.engineAiBudgetGate(U, 'general');
  check('B1 general refused AT cap − reserve (100), reserve stop',
    !gGen.allowed && gGen.reserveBlocked && gGen.blockedBy === 'reserve');
  check('B2 protected still allowed at 100', (await budget.engineAiBudgetGate(U, 'protected')).allowed === true);
  check('B3 fx still allowed at 100', (await budget.engineAiBudgetGate(U, 'fx')).allowed === true);

  for (let i = 0; i < 5; i++) budget.meterEngineAiConfirmation(U, 1, 'protected'); // 150¢
  const gProt = await budget.engineAiBudgetGate(U, 'protected');
  check('B4 protected refused AT cap − FX reserve (150), fx-reserve stop — pool not dry',
    !gProt.allowed && gProt.reserveBlocked && gProt.blockedBy === 'fx-reserve');
  check('B5 fx still allowed inside its reserve at 150',
    (await budget.engineAiBudgetGate(U, 'fx')).allowed === true);

  for (let i = 0; i < 5; i++) budget.meterEngineAiConfirmation(U, 1, 'fx'); // 200¢
  const gFx = await budget.engineAiBudgetGate(U, 'fx');
  check('B6 fx refused AT the cap — plain cap stop (degrade-to-rules point)',
    !gFx.allowed && !gFx.reserveBlocked && gFx.blockedBy === 'cap');
  const err: any = budget.engineAiBudgetError();
  check('B7 refusal keeps the 402 budget shape', err.status === 402 && err.aiErrorStatus === 'budget' && err.budgetBlocked === true);

  // Kill switch: protected spends the whole pool again.
  const U2 = 960102;
  for (let i = 0; i < 19; i++) budget.meterEngineAiConfirmation(U2, 1, 'protected'); // 190¢
  check('B8 setup: protected refused at 190 with FX reserve on',
    (await budget.engineAiBudgetGate(U2, 'protected')).allowed === false);
  process.env.AI_BUDGET_FX_RESERVE = 'off';
  check('B9 AI_BUDGET_FX_RESERVE=off: protected may spend toward the cap again',
    (await budget.engineAiBudgetGate(U2, 'protected')).allowed === true);
  delete process.env.AI_BUDGET_FX_RESERVE;
}

// ── C. Balances ───────────────────────────────────────────────────────────
{
  const U = 960103;
  for (let i = 0; i < 7; i++) budget.meterEngineAiConfirmation(U, 1, 'general'); // 70
  for (let i = 0; i < 5; i++) budget.meterEngineAiConfirmation(U, 1, 'protected'); // 50 → 120
  const p = budget.engineAiSpendToday(U);
  check('C1 pool remaining = cap − spend', p.poolRemainingCents === 80 && p.cents === 120, JSON.stringify(p.laneSpendCents));
  check('C2 FX reserve fully intact while spend ≤ cap − FX reserve', p.fxReserveRemainingCents === 50);
  check('C3 lane spend attribution', p.fxCents === 0 && p.protectedCents === 50 && p.generalCents === 70
    && p.laneSpendCents.protected === 50 && p.laneSpendCents.general === 70);
  check('C4 tier thresholds exposed', p.laneThresholdCents.general === 100 && p.laneThresholdCents.protected === 150 && p.laneThresholdCents.fx === 200);
  for (let i = 0; i < 6; i++) budget.meterEngineAiConfirmation(U, 1, 'fx'); // 180
  const p2 = budget.engineAiSpendToday(U);
  check('C5 FX spending into its reserve draws the reserve down', p2.poolRemainingCents === 20 && p2.fxReserveRemainingCents === 20 && p2.fxCents === 60);
  const line = budget.aiPoolDailyReportLine(U);
  check('C6 daily-report line carries balances + lane spend', line.includes('AI pool') && line.includes('FX reserve') && line.includes('protected 50¢'), line);
  const summary = budget.engineAiBudgetSummary();
  check('C7 health summary carries FX reserve + lane split + watchdog',
    summary.fxReserveCents === 50 && summary.fxReserveEnabled === true
    && summary.fxSpendCentsToday >= 110 && summary.laneSpendCentsToday.protected >= 240
    && typeof summary.poolRemainingCentsToday === 'number'
    && summary.watchdog && summary.watchdog.londonOpenUtcHour === 8,
    JSON.stringify(summary.watchdog));
}

// ── D. Watchdog ───────────────────────────────────────────────────────────
{
  delete process.env.AI_POOL_WATCHDOG; // arm it

  // D1 healthy: small spend pre-London → no tightening.
  const UH = 960201;
  for (let i = 0; i < 3; i++) budget.meterEngineAiConfirmation(UH, 1, 'general'); // 30
  const healthy = budget.evaluateAiPoolWatchdog(UH, atUtc('05:00'));
  check('D1 healthy pool: level 0, no tightening', healthy.level === 0 && healthy.enabled === true, healthy.message);

  // D2 level 1: spend 90 protected by 05:00 → burn 18¢/h → projected
  // 56¢ left at London (between FX reserve 50 and target 75).
  const U1 = 960202;
  for (let i = 0; i < 9; i++) budget.meterEngineAiConfirmation(U1, 1, 'protected'); // 90
  const l1 = budget.evaluateAiPoolWatchdog(U1, atUtc('05:00'));
  check('D2 threatening burn arms level 1 with culprit = protected',
    l1.level === 1 && l1.culpritLane === 'protected' && l1.alertCount === 1, l1.message);
  check('D3 projection math: ~56¢ left at London', Math.abs((l1.projectedRemainingAtLondonCents ?? -1) - 56) < 1,
    `projected=${l1.projectedRemainingAtLondonCents} burn=${l1.burnCentsPerHour}`);
  const gGenFrozen = await budget.engineAiBudgetGate(U1, 'general', atUtc('05:30'));
  check('D4 level 1 freezes general at today\'s spend (watchdog stop)',
    !gGenFrozen.allowed && gGenFrozen.blockedBy === 'watchdog');
  check('D5 level 1 still serves protected (below cap − 75) and fx',
    (await budget.engineAiBudgetGate(U1, 'protected', atUtc('05:30'))).allowed === true
    && (await budget.engineAiBudgetGate(U1, 'fx', atUtc('05:30'))).allowed === true);

  // D6 level 2: the Dec 14 shape — protected drained to 120 by 05:00,
  // projected 8¢ at London → freeze both lower lanes, fx untouched.
  const U2 = 960203;
  for (let i = 0; i < 12; i++) budget.meterEngineAiConfirmation(U2, 1, 'protected'); // 120
  const l2 = budget.evaluateAiPoolWatchdog(U2, atUtc('05:00'));
  check('D6 drained-before-London arms level 2, culprit protected, alert logged',
    l2.level === 2 && l2.culpritLane === 'protected' && l2.alertCount === 1
    && (l2.lastAlert || '').includes('culprit lane: protected'), l2.message);
  check('D7 level 2 freezes protected + general, fx still buys',
    !(await budget.engineAiBudgetGate(U2, 'protected', atUtc('05:30'))).allowed
    && !(await budget.engineAiBudgetGate(U2, 'general', atUtc('05:30'))).allowed
    && (await budget.engineAiBudgetGate(U2, 'fx', atUtc('05:30'))).allowed === true);
  const again = budget.evaluateAiPoolWatchdog(U2, atUtc('05:30'));
  check('D8 alerts throttled to 1/hour/user', again.alertCount === 1);
  check('D9 cap never raised by tightening', budget.engineAiBudgetCents() === 200
    && budget.engineAiSpendToday(U2).laneThresholdCents.protected === 150);

  // D10 expiry at London: tightening clears, static tiers resume.
  const after = budget.evaluateAiPoolWatchdog(U2, atUtc('09:00'));
  check('D10 tightening expires at London open', after.level === 0 && after.hoursToLondon === null, after.message);
  check('D11 after London protected buys again under the static tier (120 < 150)',
    (await budget.engineAiBudgetGate(U2, 'protected', atUtc('09:05'))).allowed === true);

  // D12 culprit = general when general ate the pool.
  const U3 = 960204;
  for (let i = 0; i < 10; i++) budget.meterEngineAiConfirmation(U3, 1, 'general'); // 100
  const l3 = budget.evaluateAiPoolWatchdog(U3, atUtc('05:00'));
  check('D12 culprit attribution names general when general drained it',
    l3.level === 2 && l3.culpritLane === 'general', l3.message);

  // D13 kill switch: no tightening, static tiers only.
  process.env.AI_POOL_WATCHDOG = 'off';
  const U4 = 960205;
  for (let i = 0; i < 12; i++) budget.meterEngineAiConfirmation(U4, 1, 'protected'); // 120
  const off = budget.evaluateAiPoolWatchdog(U4, atUtc('05:00'));
  check('D13 AI_POOL_WATCHDOG=off: no tightening, protected still buys at 120',
    off.enabled === false && off.level === 0
    && (await budget.engineAiBudgetGate(U4, 'protected', atUtc('05:30'))).allowed === true);
  delete process.env.AI_POOL_WATCHDOG;

  // D14 tick sweeps tracked users without throwing.
  const tick = budget.runAiPoolWatchdogTick(atUtc('05:00'));
  check('D14 watchdog tick returns per-user statuses', Array.isArray(tick) && tick.length >= 4);
}

// ── E. Persistence merge ──────────────────────────────────────────────────
{
  const fresh = (): any => ({
    day: today, cents: 0, calls: 0, blocked: 0, reserveBlocked: 0, fxReserveBlocked: 0,
    fxCents: 0, protectedCents: 0, generalCents: 0, samples: [],
    watchdogLevel: 0, watchdogGeneralCapCents: null, watchdogProtectedCapCents: null,
    watchdogUntil: null, watchdogCulpritLane: null, watchdogLastEvalAt: 0,
    watchdogLastAlertAt: 0, watchdogAlertCount: 0, watchdogLastAlert: null,
  });
  const oldRow: any = fresh();
  budget.applySavedEngineAiSpend(oldRow, { day: today, cents: 206.85, calls: 1379, blocked: 4296, protectedCents: 138.3, generalCents: 68.55 });
  check('E1 pre-FX-tier row (the Dec 14 live shape) loads cleanly, fx split starts at 0',
    oldRow.cents === 206.85 && oldRow.fxCents === 0 && oldRow.protectedCents === 138.3 && oldRow.generalCents === 68.55);
  const wdRow: any = fresh();
  budget.applySavedEngineAiSpend(wdRow, {
    day: today, cents: 120, fxCents: 0, protectedCents: 120, generalCents: 0,
    watchdogLevel: 2, watchdogGeneralCapCents: 120, watchdogProtectedCapCents: 120,
    watchdogUntil: Date.now() + 3_600_000, watchdogCulpritLane: 'protected', watchdogAlertCount: 1,
  });
  check('E2 an in-force watchdog freeze survives a restart merge',
    wdRow.watchdogLevel === 2 && wdRow.watchdogProtectedCapCents === 120 && wdRow.watchdogCulpritLane === 'protected');
}

// ── F. Source pins ────────────────────────────────────────────────────────
{
  const routes = src('../server/routes.ts');
  check('F1 fx lane claimed exactly 3× in routes.ts (chart-data branches)',
    count(routes, "engineAiBudgetAllows(token.userId, 'fx')") === 3
    && count(routes, "meterEngineAiConfirmation(token.userId, 1, 'fx')") === 1);
  // No other server file may claim the fx lane.
  const serverFiles: string[] = [];
  const walk = (dir: URL) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) walk(new URL(`${e.name}/`, dir));
      else if (e.name.endsWith('.ts')) serverFiles.push(new URL(e.name, dir).pathname);
    }
  };
  walk(new URL('../server/', import.meta.url));
  const fxClaimants = serverFiles.filter((f) => {
    const t = readFileSync(f, 'utf8');
    return t.includes("engineLane: 'fx'")
      || /engineAiBudget(Allows|Gate)\([^)]*'fx'\)/.test(t)
      || /meterEngineAiConfirmation\([^)]*'fx'\)/.test(t);
  }).map((f) => f.split('/').slice(-2).join('/'));
  check('F2 no other server module claims the fx lane', fxClaimants.length === 1 && fxClaimants[0].endsWith('routes.ts'),
    fxClaimants.join(','));
  check('F3 decision-feed API carries aiPool balances',
    routes.includes('engineAiPoolStatus(userId)') && routes.includes('aiPool,'));
  check('F4 daily report carries the pool line',
    routes.includes('aiPoolDailyReportLine(userId)'));
  const dash = src('../client/src/pages/dashboard.tsx');
  check('F5 MT5 decision feed UI shows pool + FX reserve + watchdog',
    dash.includes('decisionFeed.aiPool') && dash.includes('FX reserve') && dash.includes('watchdog'));
  const index = src('../server/index.ts');
  check('F6 watchdog started on boot', index.includes('startAiPoolWatchdog()'));
  const budgetSrc = src('../server/services/ai-engine-budget.ts');
  check('F7 kill switches + env names live in the budget module',
    budgetSrc.includes("AI_BUDGET_FX_RESERVE !== 'off'") && budgetSrc.includes("AI_POOL_WATCHDOG !== 'off'")
    && budgetSrc.includes('AI_BUDGET_FX_RESERVE_CENTS'));
}

console.log(`\n${passes} passed, ${failures} failed`);
console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
