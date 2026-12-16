/**
 * AI pool session reserves — verification checks (2026-12-14).
 *
 * Run:  node --import tsx/esm scripts/check-ai-pool-session-reserves.ts
 * (DATABASE_URL unset: persistence is best-effort, in-process counters
 * are what these checks exercise.)
 *
 * Chris's design: $3.50/day total, $2.00 reserved London
 * (08:00–13:00 UTC), $1.50 reserved New York (13:00–18:00 UTC).
 * Other lanes cannot eat the reserves — they spend only released
 * surplus (unused London money once NY opens, leftovers after NY).
 * FX session spend is capped per window, no borrowing across
 * sessions. Kill switch AI_POOL_SESSION_RESERVES=off reverts to the
 * prior $2.00 pool / 50¢ FX reserve / static tiers.
 *
 * Pinned here:
 *   A. Config defaults + windows + phases.
 *   B. Pre-London: general/protected/FX all fenced off the reserves.
 *   C. London: FX spends to its $2.00 cap, cannot borrow NY money;
 *      non-FX lanes stay fenced.
 *   D. New York: London surplus released to non-FX lanes; FX capped
 *      at $1.50; total hard-stops at $3.50.
 *   E. Post-New York: leftovers spendable by every lane.
 *   F. Watchdog: projections at BOTH session opens, culprit + freeze
 *      when a reserve is threatened.
 *   G. Kill switch reverts to $2.00 / 50¢ / static tiers.
 *   H. Persistence merge (session fields + pre-session rows).
 *   I. Surfaces: dashboard labels, health summary, daily line, error.
 *   J. Dec 15 bucket accounting: surplus/legacy spend cannot strand
 *      session money; general cannot eat cap pre-session or the
 *      FX-priority tail of a release.
 */
import { readFileSync } from 'node:fs';

delete process.env.AI_COST_DISCIPLINE;
delete process.env.AI_BUDGET_RESERVE;
delete process.env.AI_BUDGET_FX_RESERVE;
delete process.env.AI_POOL_SESSION_RESERVES;
delete process.env.AI_ENGINE_DAILY_BUDGET_CENTS;
delete process.env.AI_POOL_LONDON_RESERVE_CENTS;
delete process.env.AI_POOL_NY_RESERVE_CENTS;
delete process.env.AI_POOL_LONDON_UTC_HOUR;
delete process.env.AI_POOL_LONDON_END_UTC_HOUR;
delete process.env.AI_POOL_NY_UTC_HOUR;
delete process.env.AI_POOL_NY_END_UTC_HOUR;
delete process.env.AI_POOL_WATCHDOG;
process.env.AI_ENGINE_CONFIRM_EST_CENTS = '10';

let failures = 0;
let passes = 0;
function check(name: string, cond: boolean, detail = ''): void {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (cond) passes++; else failures++;
}
const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const today = new Date().toISOString().slice(0, 10);
const atUtc = (hhmm: string) => new Date(`${today}T${hhmm}:00.000Z`);

const budget = await import('../server/services/ai-engine-budget');

// ── A. Config ─────────────────────────────────────────────────────────────
{
  check('A1 session reserves on by default', budget.aiPoolSessionReservesEnabled() === true);
  check('A2 cap defaults to $3.50', budget.engineAiBudgetCents() === 350);
  check('A3 London reserve $2.00 / New York reserve $1.50',
    budget.engineAiBudgetLondonReserveCents() === 200 && budget.engineAiBudgetNyReserveCents() === 150);
  const w = budget.aiPoolSessionWindows();
  check('A4 windows London 08–13 UTC, New York 13–18 UTC',
    w.londonStartUtcHour === 8 && w.londonEndUtcHour === 13 && w.nyStartUtcHour === 13 && w.nyEndUtcHour === 18,
    JSON.stringify(w));
  check('A5 phases', budget.aiPoolSessionPhase(atUtc('05:00')) === 'pre-london'
    && budget.aiPoolSessionPhase(atUtc('09:00')) === 'london'
    && budget.aiPoolSessionPhase(atUtc('14:00')) === 'new-york'
    && budget.aiPoolSessionPhase(atUtc('19:00')) === 'post-new-york');
  process.env.AI_POOL_NY_END_UTC_HOUR = '9'; // invalid ordering
  check('A6 invalid window env falls back to defaults whole',
    budget.aiPoolSessionWindows().nyEndUtcHour === 18);
  delete process.env.AI_POOL_NY_END_UTC_HOUR;
  process.env.AI_ENGINE_DAILY_BUDGET_CENTS = '200'; // stale $2-era cap
  check('A7 stale explicit $2 cap floors at $3.50 in session mode',
    budget.engineAiBudgetCents() === 350);
  process.env.AI_ENGINE_DAILY_BUDGET_CENTS = '0';
  check('A8 explicit 0 is still a hard stop', budget.engineAiBudgetCents() === 0);
  process.env.AI_ENGINE_DAILY_BUDGET_CENTS = '500';
  check('A9 explicit cap above the reserves is honored (surplus)',
    budget.engineAiBudgetCents() === 500);
  delete process.env.AI_ENGINE_DAILY_BUDGET_CENTS;
}

// ── B. Pre-London fence ───────────────────────────────────────────────────
{
  const U = 970101;
  for (const lane of ['general', 'protected', 'fx'] as const) {
    const g = await budget.engineAiBudgetGate(U, lane, atUtc('05:00'));
    check(`B ${lane} fenced off the session reserves pre-London`,
      !g.allowed && g.reserveBlocked && g.sessionBlocked && g.blockedBy === 'london-reserve',
      JSON.stringify(g));
  }
  const p = budget.engineAiSpendToday(U, atUtc('05:00'));
  check('B4 balances: $3.50 pool, London $2.00 + NY $1.50 intact',
    p.capCents === 350 && p.poolRemainingCents === 350
    && p.londonRemainingCents === 200 && p.nyRemainingCents === 150
    && p.sessionReservesEnabled === true && p.sessionPhase === 'pre-london');
}

// ── C. London session cap, no borrowing ───────────────────────────────────
{
  const U = 970102;
  check('C1 FX allowed in London', (await budget.engineAiBudgetGate(U, 'fx', atUtc('09:00'))).allowed === true);
  budget.meterEngineAiConfirmation(U, 20, 'fx', atUtc('09:00')); // 200¢ London allowance spent
  const gFx = await budget.engineAiBudgetGate(U, 'fx', atUtc('10:00'));
  check('C2 FX capped at the $2.00 London allowance — cannot borrow NY money',
    !gFx.allowed && gFx.sessionBlocked && gFx.blockedBy === 'london-session-cap');
  for (const lane of ['general', 'protected'] as const) {
    const g = await budget.engineAiBudgetGate(U, lane, atUtc('10:00'));
    check(`C ${lane} cannot eat the NY reserve during London`, !g.allowed && g.sessionBlocked);
  }
  const p = budget.engineAiSpendToday(U, atUtc('10:00'));
  check('C5 London remaining $0, NY remaining $1.50, pool $1.50 left',
    p.londonRemainingCents === 0 && p.nyRemainingCents === 150 && p.poolRemainingCents === 150
    && p.londonFxCents === 200 && p.nyFxCents === 0);
  check('C6 FX allowed again when New York opens',
    (await budget.engineAiBudgetGate(U, 'fx', atUtc('13:30'))).allowed === true);
}

// ── D. New York: surplus release + NY cap + total cap ─────────────────────
{
  const U = 970103;
  budget.meterEngineAiConfirmation(U, 10, 'fx', atUtc('09:00')); // London spends 100 of 200
  check('D1 London surplus released to general lane in NY',
    (await budget.engineAiBudgetGate(U, 'general', atUtc('14:00'))).allowed === true);
  budget.meterEngineAiConfirmation(U, 10, 'general', atUtc('14:00')); // surplus 100 spent, total 200
  const gGen = await budget.engineAiBudgetGate(U, 'general', atUtc('14:30'));
  check('D2 general fenced again once surplus is gone (NY reserve intact)',
    !gGen.allowed && gGen.sessionBlocked && gGen.blockedBy === 'ny-reserve');
  check('D3 FX allowed in New York', (await budget.engineAiBudgetGate(U, 'fx', atUtc('14:30'))).allowed === true);
  budget.meterEngineAiConfirmation(U, 15, 'fx', atUtc('14:30')); // NY 150 spent, total 350
  const gFx = await budget.engineAiBudgetGate(U, 'fx', atUtc('15:00'));
  check('D4 buckets exhausted hard-stop every lane (NY bucket cap, surplus fenced)',
    !gFx.allowed && gFx.blockedBy === 'ny-session-cap'
    && !(await budget.engineAiBudgetGate(U, 'general', atUtc('15:00'))).allowed
    && !(await budget.engineAiBudgetGate(U, 'protected', atUtc('15:00'))).allowed);
  const p = budget.engineAiSpendToday(U, atUtc('15:00'));
  check('D5 session attribution: London 100¢ / NY 150¢',
    p.londonFxCents === 100 && p.nyFxCents === 150 && p.cents === 350);
}

// ── E. Post-New York leftovers ────────────────────────────────────────────
{
  const U = 970104;
  budget.meterEngineAiConfirmation(U, 10, 'fx', atUtc('09:00')); // London 100
  budget.meterEngineAiConfirmation(U, 5, 'fx', atUtc('14:00')); // NY 50, total 150
  check('E1 post-NY general may spend leftovers',
    (await budget.engineAiBudgetGate(U, 'general', atUtc('19:00'))).allowed === true);
  check('E2 post-NY FX may spend leftovers',
    (await budget.engineAiBudgetGate(U, 'fx', atUtc('19:00'))).allowed === true);
  check('E3 NY session cap alone (no total-cap interference) blocks FX in-window',
    await (async () => {
      const U2 = 970105;
      budget.meterEngineAiConfirmation(U2, 15, 'fx', atUtc('14:00')); // NY 150, total 150
      const g = await budget.engineAiBudgetGate(U2, 'fx', atUtc('15:00'));
      return !g.allowed && g.blockedBy === 'ny-session-cap' && g.sessionBlocked;
    })());
}

// ── F. Watchdog projections for both sessions ─────────────────────────────
{
  const UH = 970201;
  const healthy = budget.evaluateAiPoolWatchdog(UH, atUtc('05:00'));
  check('F1 healthy pre-London: level 0, projected $3.50 at London / $1.50 at NY',
    healthy.level === 0 && healthy.sessionReservesEnabled === true
    && healthy.projectedRemainingAtLondonCents === 350
    && healthy.projectedRemainingAtNewYorkCents === 150,
    healthy.message);

  const UL = 970202;
  budget.meterEngineAiConfirmation(UL, 10, 'fx', atUtc('09:00')); // London 100
  const inLondon = budget.evaluateAiPoolWatchdog(UL, atUtc('10:00'));
  check('F2 in-London NY projection assumes London spends its full allowance',
    inLondon.projectedRemainingAtNewYorkCents === 150
    && inLondon.londonRemainingCents === 100 && inLondon.nyRemainingCents === 150,
    inLondon.message);

  // Legacy/pre-upgrade spend ate into the reserves before London.
  const UBad = 970203;
  budget.meterEngineAiConfirmation(UBad, 5, 'protected', atUtc('05:00')); // 50¢ non-FX
  const bad = budget.evaluateAiPoolWatchdog(UBad, atUtc('06:00'));
  check('F3 threatened reserve arms level 2, names culprit, alerts with both projections',
    bad.level === 2 && bad.culpritLane === 'protected' && bad.alertCount === 1
    && (bad.lastAlert || '').includes('London reserve')
    && (bad.lastAlert || '').includes('projected')
    && (bad.lastAlert || '').includes('New York'),
    bad.message);
  check('F4 freeze holds non-FX lanes, FX session allowance untouched',
    !(await budget.engineAiBudgetGate(UBad, 'general', atUtc('06:30'))).allowed
    && (await budget.engineAiBudgetGate(UBad, 'fx', atUtc('09:00'))).allowed === true);
}

// ── G. Kill switch reverts to prior $2 / 50¢ behavior ─────────────────────
{
  process.env.AI_POOL_SESSION_RESERVES = 'off';
  process.env.AI_POOL_WATCHDOG = 'off'; // static legacy tiers here
  check('G1 kill switch: cap back to $2.00, session reserves off',
    budget.aiPoolSessionReservesEnabled() === false && budget.engineAiBudgetCents() === 200);
  const U = 970301;
  check('G2 legacy: general allowed pre-London again',
    (await budget.engineAiBudgetGate(U, 'general', atUtc('05:00'))).allowed === true);
  budget.meterEngineAiConfirmation(U, 10, 'general', atUtc('05:00')); // 100 = cap − reserve
  const gGen = await budget.engineAiBudgetGate(U, 'general', atUtc('05:30'));
  check('G3 legacy tiers: general stops cap−100, protected served, stops cap−50',
    !gGen.allowed && gGen.blockedBy === 'reserve' && !gGen.sessionBlocked
    && (await budget.engineAiBudgetGate(U, 'protected', atUtc('05:30'))).allowed === true);
  budget.meterEngineAiConfirmation(U, 5, 'protected', atUtc('05:30')); // 150 = cap − FX reserve
  const gProt = await budget.engineAiBudgetGate(U, 'protected', atUtc('06:00'));
  check('G4 legacy FX reserve is 50¢ again',
    !gProt.allowed && gProt.blockedBy === 'fx-reserve'
    && budget.engineAiSpendToday(U, atUtc('06:00')).fxReserveCents === 50);
  delete process.env.AI_POOL_SESSION_RESERVES;
  delete process.env.AI_POOL_WATCHDOG;
  check('G5 removing the switch re-arms $3.50 session reserves',
    budget.aiPoolSessionReservesEnabled() === true && budget.engineAiBudgetCents() === 350);
}

// ── H. Persistence merge ──────────────────────────────────────────────────
{
  const fresh = (): any => ({
    day: today, cents: 0, calls: 0, blocked: 0, reserveBlocked: 0, fxReserveBlocked: 0,
    fxCents: 0, protectedCents: 0, generalCents: 0,
    londonFxCents: 0, nyFxCents: 0, sessionBlocked: 0, samples: [],
    watchdogLevel: 0, watchdogGeneralCapCents: null, watchdogProtectedCapCents: null,
    watchdogUntil: null, watchdogCulpritLane: null, watchdogLastEvalAt: 0,
    watchdogLastAlertAt: 0, watchdogAlertCount: 0, watchdogLastAlert: null,
  });
  const row: any = fresh();
  budget.applySavedEngineAiSpend(row, {
    day: today, cents: 250, fxCents: 250, londonFxCents: 200, nyFxCents: 50, sessionBlocked: 7,
  });
  check('H1 session split survives a restart merge',
    row.londonFxCents === 200 && row.nyFxCents === 50 && row.sessionBlocked === 7);
  const oldRow: any = fresh();
  budget.applySavedEngineAiSpend(oldRow, { day: today, cents: 206.85, protectedCents: 138.3, generalCents: 68.55 });
  check('H2 pre-session row loads cleanly, session split starts at 0',
    oldRow.cents === 206.85 && oldRow.londonFxCents === 0 && oldRow.nyFxCents === 0);
}

// ── I. Surfaces ───────────────────────────────────────────────────────────
{
  const err: any = budget.engineAiBudgetError();
  check('I1 refusal keeps 402 budget shape and names $3.50 + session split',
    err.status === 402 && err.aiErrorStatus === 'budget' && err.budgetBlocked === true
    && String(err.message).includes('$3.50/day') && String(err.message).includes('London $2.00')
    && String(err.message).includes('New York $1.50'), err.message);
  const line = budget.aiPoolDailyReportLine(970101);
  check('I2 daily-report line carries London/NY remaining',
    line.includes('AI pool') && line.includes('London $') && line.includes('New York $'), line);
  const summary = budget.engineAiBudgetSummary();
  check('I3 health summary carries session reserves + split + blocked count',
    summary.sessionReservesEnabled === true && summary.capCentsPerUser === 350
    && summary.londonReserveCents === 200 && summary.nyReserveCents === 150
    && typeof summary.londonFxSpendCentsToday === 'number'
    && typeof summary.sessionBlockedToday === 'number'
    && summary.watchdog.nyOpenUtcHour === 13,
    JSON.stringify(summary.watchdog));
  const dash = src('../client/src/pages/dashboard.tsx');
  check('I4 dashboard feed shows London + New York remaining',
    dash.includes('londonRemainingCents') && dash.includes('nyRemainingCents')
    && dash.includes('London') && dash.includes('New York'));
  const budgetSrc = src('../server/services/ai-engine-budget.ts');
  check('I5 kill switch + env names live in the budget module',
    budgetSrc.includes("AI_POOL_SESSION_RESERVES !== 'off'")
    && budgetSrc.includes('AI_POOL_LONDON_RESERVE_CENTS')
    && budgetSrc.includes('AI_POOL_NY_RESERVE_CENTS'));
  check('I6 SW bumped for the dashboard label change',
    src('../client/public/sw.js').includes("CACHE_VERSION = 'vedd-v376'"));
}

// ── J. Dec 15 bucket accounting ───────────────────────────────────────────
{
  // Replay: 345¢ of surplus/legacy spend accrued outside the buckets
  // (live Dec 15: total 351, London fx 0.45, NY fx 5.25, general 191).
  const U = 970401;
  budget.meterEngineAiConfirmation(U, 34, 'general', atUtc('05:00')); // 340 surplus, pre-London
  budget.meterEngineAiConfirmation(U, 1, 'fx', atUtc('05:30')); // +10 fx outside window = surplus
  check('J1 session money still usable in London despite total ≥ cap',
    (await budget.engineAiBudgetGate(U, 'fx', atUtc('09:00'))).allowed === true);
  check('J2 session money still usable in New York despite total ≥ cap',
    (await budget.engineAiBudgetGate(U, 'fx', atUtc('14:00'))).allowed === true);
  check('J3 general fenced pre-London even with cap already eaten',
    !(await budget.engineAiBudgetGate(U, 'general', atUtc('05:45'))).allowed);
  const p = budget.engineAiSpendToday(U, atUtc('19:00'));
  check('J4 post-NY surplus accounting reconciles (released 350, surplus spend 350, remaining 0)',
    p.releasedSurplusCents === 350 && p.surplusSpendCents === 350 && p.surplusRemainingCents === 0,
    JSON.stringify({ r: p.releasedSurplusCents, s: p.surplusSpendCents, rem: p.surplusRemainingCents }));

  // Post-NY release race: general stops 50¢ short, FX keeps the tail.
  const U2 = 970402;
  budget.meterEngineAiConfirmation(U2, 5, 'fx', atUtc('09:00')); // London 50, leftovers 300 post-NY
  budget.meterEngineAiConfirmation(U2, 25, 'general', atUtc('19:00')); // general burns 250 of release
  check('J5 general blocked at FX-priority tail of released surplus',
    !(await budget.engineAiBudgetGate(U2, 'general', atUtc('20:00'))).allowed
    && !(await budget.engineAiBudgetGate(U2, 'protected', atUtc('20:00'))).allowed);
  check('J6 FX confirmation still served from the priority tail',
    (await budget.engineAiBudgetGate(U2, 'fx', atUtc('20:00'))).allowed === true);

  // Clean day invariant: buckets sum to cap, general gets nothing pre-session.
  const U3 = 970403;
  check('J7 clean day: no released surplus pre-London or in London',
    budget.sessionReleasedSurplusCents({ londonFxCents: 0, nyFxCents: 0 }, atUtc('05:00')) === 0
    && budget.sessionReleasedSurplusCents({ londonFxCents: 50, nyFxCents: 0 }, atUtc('10:00')) === 0
    && budget.sessionReleasedSurplusCents({ londonFxCents: 50, nyFxCents: 0 }, atUtc('14:00')) === 150
    && budget.sessionReleasedSurplusCents({ londonFxCents: 50, nyFxCents: 50 }, atUtc('19:00')) === 250);
}

console.log(`\n${passes} passed, ${failures} failed`);
console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
