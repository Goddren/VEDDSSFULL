/**
 * Consistency denominator + halt-learning + scan lane + close writer
 * — verification checks (Dec 15, 2026).
 *
 * Run:  node --import tsx/esm scripts/check-consistency-halt-writer.ts
 * (DATABASE_URL unset: pure math / gate / plan functions + source pins.)
 *
 * Live audit being fixed: +$1,363.57 GBPUSD day read as 77% of
 * positive-days-only total (halt, 30% cap) while the audit journal
 * said biggest day 37.7% (cap 20%); halt early-returned the scan
 * chain (no shadow/brain learning); scan AI was protected/general so
 * session reserves froze it (303 ai_call_failed/24h); TradeLocker
 * close writer stale since Dec 11 (placement-stamp close dates).
 *
 * Pinned here:
 *   A. Net denominator alignment (halt verdict = audit math = journal),
 *      net ≤ 0 honest handling, 30% threshold value untouched.
 *   B. Halt blocks orders only (state helper + source pins: no scan
 *      early-return, processDecision gate, shadow record, dedupe).
 *   C. Scan AI fx session lane: London $2 cap, no borrowing NY, NY
 *      $1.50 cap, kill switch reverts, watch plans/judges unchanged.
 *   D. Writer: resolveCloseTime placement-stamp rule, reconcile plan
 *      idempotence (Dec 11 misattribution removed, Dec 15 set, second
 *      run empty), boot sweep + kill switches wired.
 */
import { readFileSync } from 'node:fs';

delete process.env.CONSISTENCY_NET_DENOMINATOR;
delete process.env.FX_HALT_LEARNING;
delete process.env.FX_SCAN_SESSION_LANE;
delete process.env.AI_COST_DISCIPLINE;
delete process.env.AI_POOL_SESSION_RESERVES;
delete process.env.AI_ENGINE_DAILY_BUDGET_CENTS;
process.env.AI_ENGINE_CONFIRM_EST_CENTS = '10';

let failures = 0;
let passes = 0;
function check(name: string, cond: boolean, detail = ''): void {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (cond) passes++; else failures++;
}
const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

const math = await import('../server/services/consistency-math');
const writer = await import('../server/services/fx-brain-writer');
const budget = await import('../server/services/ai-engine-budget');
const propBrain = await import('../server/services/prop-pnl-brain');

// ── A. Net denominator ────────────────────────────────────────────────────
{
  // Audit shape: today +1363.57, prior positive days ~407, prior red
  // days deep enough that net is still negative (account digging out).
  const days = [
    { date: '2026-12-08', pnl: -1800 },
    { date: '2026-12-09', pnl: 250 },
    { date: '2026-12-10', pnl: -725 },
    { date: '2026-12-11', pnl: 157 },
    { date: '2026-12-15', pnl: 1363.57 },
  ];
  const m = math.computeConsistency(days, '2026-12-15');
  check('A1 denominator is NET (red days included)', m.denominatorKind === 'net'
    && Math.abs(m.netTotalPnl - (-754.43)) < 0.01 && m.denominatorPnl === m.netTotalPnl,
    `net=${m.netTotalPnl} positive=${m.totalPositivePnl}`);
  check('A2 net ≤ 0 → ratio not measurable, no false halt at 30%',
    !m.ratioMeasurable && m.ratioPct === 0
    && math.consistencyHaltVerdict(m, 30).halt === false,
    math.consistencyHaltVerdict(m, 30).reason);
  // Positive-only (kill switch) reproduces the old 77% halt — proving
  // the flaw and that the switch really reverts.
  const old = math.computeConsistency(days, '2026-12-15', { netDenominator: false });
  check('A3 kill-switch denominator reproduces old ~77% positive-only ratio',
    old.denominatorKind === 'positive' && old.ratioPct > 76 && old.ratioPct < 78
    && math.consistencyHaltVerdict(old, 30).halt === true, `ratio=${old.ratioPct}`);
  process.env.CONSISTENCY_NET_DENOMINATOR = 'off';
  check('A4 CONSISTENCY_NET_DENOMINATOR=off flips the default',
    math.consistencyNetDenominatorOn() === false
    && math.computeConsistency(days, '2026-12-15').denominatorKind === 'positive');
  delete process.env.CONSISTENCY_NET_DENOMINATOR;

  // Net positive: halt and audit are the same function over the same
  // series, so today% and maxDay% share one denominator.
  const green = [
    { date: '2026-12-01', pnl: 1000 }, { date: '2026-12-02', pnl: -200 },
    { date: '2026-12-03', pnl: 500 }, { date: '2026-12-15', pnl: 700 },
  ];
  const g = math.computeConsistency(green, '2026-12-15');
  check('A5 net-positive ratio = today / net (700/2000 = 35%)',
    g.netTotalPnl === 2000 && g.ratioPct === 35 && g.maxDayRatioPct === 50
    && math.consistencyHaltVerdict(g, 30).halt === true
    && math.consistencyHaltVerdict(g, 40).halt === false);
  check('A6 zero/negative threshold never halts',
    math.consistencyHaltVerdict(g, 0).halt === false);
  const dup = math.computeConsistency(
    [{ date: '2026-12-15', pnl: 100 }, { date: '2026-12-15', pnl: 50 }], '2026-12-15');
  check('A7 duplicate dates summed as one day', dup.todayPnl === 150 && dup.tradingDays === 1);

  // Journal alignment: prop-day brain share uses net cumulative.
  const grades = propBrain.gradePropDays([
    { userId: 1, connectionId: 1, connectionType: 'tradelocker', tradeDate: '2026-12-01', realizedPnl: 1000 },
    { userId: 1, connectionId: 1, connectionType: 'tradelocker', tradeDate: '2026-12-02', realizedPnl: -200 },
    { userId: 1, connectionId: 1, connectionType: 'tradelocker', tradeDate: '2026-12-03', realizedPnl: 500 },
  ], null, '2026-12-15');
  check('A8 prop-day journal share is net-based (500/1300 = 38.46%)',
    grades[2].dayShareOfProfitPct === 38.46, `share=${grades[2].dayShareOfProfitPct}`);
  const summary = propBrain.summarizePropDays(grades).summary;
  check('A9 journal max-day share is net-based (1000/1300 = 76.92%)',
    summary.maxDayShareOfProfitPct === 76.92, `share=${summary.maxDayShareOfProfitPct}`);

  const engine = src('../server/services/live-trading-engine.ts');
  const audit = src('../server/services/prop-firm-consistency.ts');
  check('A10 engine halt + audit both call shared computeConsistency',
    engine.includes('computeConsistency(') && engine.includes('consistencyHaltVerdict(')
    && audit.includes('computeConsistency('));
  check('A11 no positive-only denominator left in halt/audit/scanners',
    !engine.includes('Math.max(0, v ?? 0), 0);\n    const todayProfit')
    && !src('../server/services/futures-scanner.ts').includes('totalProfitAllTime')
    && !src('../server/services/options-scanner.ts').includes('totalProfitAllTime')
    && !src('../server/services/cryptocom-scanner.ts').includes('totalProfitAllTime'));
  check('A12 30% setting value untouched (no threshold rewrite in diff surfaces)',
    !engine.includes('maxDailyProfitPctOfTotal = 30') && !audit.includes('threshold = 30'));
}

// ── B. Halt blocks orders only ────────────────────────────────────────────
{
  const engine = src('../server/services/live-trading-engine.ts');
  check('B1 halt-learning on by default, kill switch works',
    engine.includes("env.FX_HALT_LEARNING !== 'off'"));
  check('B2 scan no longer early-returns on halt (only under kill switch)',
    engine.includes('if (_halt.tradingHalted && !fxHaltLearningOn())')
    && !engine.includes('Daily profit target — early exit before AI call'));
  check('B3 processDecision order gate shadow-records turned-away setups',
    engine.includes("source: 'daily_halt'") && engine.includes("recordBlockedTrade(userId, 'daily_halt_skip'"));
  check('B4 halted-but-learning feed line deduped hourly',
    engine.includes('_haltLearningKey') && engine.includes('shadow grading and brain learning keep running'));
  check('B5 hard halts unchanged (emergency stop still flattens)',
    engine.includes('emergencyStopEngine(userId);')
    && engine.includes('Hard halts are unchanged'));
  const routes = src('../server/routes.ts');
  check('B6 status API exposes haltedButLearning + consistencyMath',
    routes.includes('haltedButLearning:') && routes.includes('consistencyMath:'));
  check('B7 client banners say still-learning, not engine stopped',
    src('../client/src/pages/prop-firm-challenge.tsx').includes('Still Learning')
    && src('../client/src/pages/weekly-strategy.tsx').includes('Still Learning'));
}

// ── C. Scan AI fx session lane ────────────────────────────────────────────
{
  check('C1 scan lane defaults to fx, kill switch reverts to fallback',
    budget.fxScanAiLane('protected') === 'fx' && budget.fxScanAiLane('general') === 'fx');
  process.env.FX_SCAN_SESSION_LANE = 'off';
  check('C2 FX_SCAN_SESSION_LANE=off restores protected/general exactly',
    budget.fxScanAiLane('protected') === 'protected' && budget.fxScanAiLane('general') === 'general');
  delete process.env.FX_SCAN_SESSION_LANE;

  const today = new Date().toISOString().slice(0, 10);
  const atUtc = (hhmm: string) => new Date(`${today}T${hhmm}:00.000Z`);
  const uid = 991_001;
  // London: fx scan spends the $2 London allowance (20 × 10¢ units).
  for (let i = 0; i < 20; i++) budget.meterEngineAiConfirmation(uid, 1, 'fx', atUtc('09:00'));
  const londonDry = await budget.engineAiBudgetGate(uid, 'fx', atUtc('10:00'));
  check('C3 London session cap dry → fx gate refuses (rules degrade upstream)',
    londonDry.allowed === false && londonDry.blockedBy === 'london-session-cap',
    JSON.stringify(londonDry));
  const nyGate = await budget.engineAiBudgetGate(uid, 'fx', atUtc('14:00'));
  check('C4 NY allowance untouched by London spend (no borrowing either way)',
    nyGate.allowed === true, JSON.stringify(nyGate));
  for (let i = 0; i < 15; i++) budget.meterEngineAiConfirmation(uid, 1, 'fx', atUtc('14:00'));
  const nyDry = await budget.engineAiBudgetGate(uid, 'fx', atUtc('15:00'));
  // Pool total ($3.50) and NY session cap land together here; isolate
  // the NY cap on a fresh user who only spent in New York.
  const uidNy = 991_002;
  for (let i = 0; i < 15; i++) budget.meterEngineAiConfirmation(uidNy, 1, 'fx', atUtc('14:00'));
  const nyCapOnly = await budget.engineAiBudgetGate(uidNy, 'fx', atUtc('15:00'));
  check('C5 NY session cap $1.50 enforced', nyDry.allowed === false
    && nyCapOnly.allowed === false && nyCapOnly.blockedBy === 'ny-session-cap',
    JSON.stringify(nyCapOnly));
  const spend = budget.engineAiSpendToday(uid, atUtc('15:00'));
  check('C6 total pool still $3.50 (200¢ London + 150¢ NY)',
    spend.cents === 350 && spend.capCents === 350, `cents=${spend.cents} cap=${spend.capCents}`);
  const general = await budget.engineAiBudgetGate(991_003, 'general', atUtc('09:00'));
  check('C7 general lane still fenced off session reserves',
    general.allowed === false && general.sessionBlocked === true);

  const engine = src('../server/services/live-trading-engine.ts');
  check('C8 scan clients (main + economy Groq) use fxScanAiLane',
    engine.includes("engineLane: fxScanAiLane('protected')")
    && engine.includes("_fxScanLane('general')"));
  check('C9 watch plans / judges unchanged (still protected)',
    src('../server/services/ai-watch-plans.ts').includes("engineAiBudgetGate(input.userId, 'protected')")
    && src('../server/services/kalshi-perp-ai-judge.ts').includes("engineLane: 'protected'"));
  check('C10 budget refusal degrades scan to rules-only (existing path intact)',
    engine.includes('isBudgetRefusalError(err) && aiBudgetDegradeEnabled()')
    && engine.includes('FX_ENGINE_DEGRADED_ACTIVITY'));
}

// ── D. Close writer ───────────────────────────────────────────────────────
{
  const opened = new Date('2026-12-11T15:00:00Z');
  const observed = new Date('2026-12-15T00:09:00Z');
  const stamp = new Date('2026-12-11T15:00:00.450Z'); // placement stamp
  check('D1 placement stamp → observed close wins (Dec 11 open, Dec 15 close)',
    writer.resolveCloseTime({ brokerCloseTime: stamp, openedAt: opened, observedAt: observed }).getTime() === observed.getTime());
  const realClose = new Date('2026-12-14T20:00:00Z');
  check('D2 genuine close stamp well after open is kept',
    writer.resolveCloseTime({ brokerCloseTime: realClose, openedAt: opened, observedAt: observed }).getTime() === realClose.getTime());
  const quickOpen = new Date('2026-12-15T10:00:00Z');
  const quickStamp = new Date('2026-12-15T10:02:00Z');
  check('D3 genuine quick trade observed promptly keeps its stamp',
    writer.resolveCloseTime({ brokerCloseTime: quickStamp, openedAt: quickOpen, observedAt: new Date('2026-12-15T10:03:00Z') }).getTime() === quickStamp.getTime());
  check('D4 missing/invalid/future stamp → observed',
    writer.resolveCloseTime({ brokerCloseTime: null, openedAt: opened, observedAt: observed }).getTime() === observed.getTime()
    && writer.resolveCloseTime({ brokerCloseTime: 'junk', openedAt: opened, observedAt: observed }).getTime() === observed.getTime()
    && writer.resolveCloseTime({ brokerCloseTime: new Date(observed.getTime() + 3600_000), openedAt: opened, observedAt: observed }).getTime() === observed.getTime());

  // Reconcile plan: ledger has the +1363.57 misattributed to Dec 11;
  // close rows say Dec 15. Plan sets Dec 15, removes Dec 11, and a
  // second run over the reconciled ledger is empty (no double-count).
  const wanted = [
    { userId: 1, connectionId: 7, connectionType: 'tradelocker', date: '2026-12-15', pnl: 1363.57 },
    { userId: 1, connectionId: 7, connectionType: 'tradelocker', date: '2026-12-10', pnl: -725 },
  ];
  const ledgerBefore = [
    { connectionId: 7, connectionType: 'tradelocker', date: '2026-12-11', pnl: 1363.57 },
    { connectionId: 7, connectionType: 'tradelocker', date: '2026-12-10', pnl: -725 },
    { connectionId: 9, connectionType: 'tradelocker', date: '2026-12-11', pnl: 50 },
  ];
  const plan = writer.propDailyReconcilePlan(wanted, ledgerBefore, '2026-11-01');
  check('D5 reconcile sets real close day, removes misattributed day only',
    plan.toSet.length === 1 && plan.toSet[0].date === '2026-12-15'
    && plan.toRemove.length === 1 && plan.toRemove[0].date === '2026-12-11'
    && plan.toRemove[0].connectionId === 7,
    JSON.stringify(plan));
  const ledgerAfter = [
    { connectionId: 7, connectionType: 'tradelocker', date: '2026-12-15', pnl: 1363.57 },
    { connectionId: 7, connectionType: 'tradelocker', date: '2026-12-10', pnl: -725 },
  ];
  const plan2 = writer.propDailyReconcilePlan(wanted, ledgerAfter, '2026-11-01');
  check('D6 reconcile idempotent — second sweep is a no-op',
    plan2.toSet.length === 0 && plan2.toRemove.length === 0);
  const plan3 = writer.propDailyReconcilePlan(wanted,
    [{ connectionId: 7, connectionType: 'tradelocker', date: '2026-11-01', pnl: 999 }], '2026-11-01');
  check('D7 window first partial day never removed', plan3.toRemove.length === 0);

  const wsrc = src('../server/services/fx-brain-writer.ts');
  check('D8 backfill covers tradelocker + boot sweep + kill switches',
    wsrc.includes("'tradelocker','tradelocker_auto'")
    && wsrc.includes('setTimeout(tick, 15_000)')
    && wsrc.includes('PROP_DAILY_RECONCILE')
    && wsrc.includes('correctFxBrainCloseTimes')
    && wsrc.includes('gradePropDailySoon'));
  check('D9 TL sync + routes book daily/brain by plausible close, not stamp',
    src('../server/services/tradelocker-sync.ts').includes('resolveCloseTime')
    && src('../server/routes.ts').includes('resolveCloseTime, recordFxBrainClose'));
  check('D10 watchdog reads real last close, brain lag named separately',
    src('../server/services/engine-watchdog.ts').includes('lastRealCloseAt')
    && src('../server/services/engine-watchdog.ts').includes('brainWriterLagging')
    && src('../server/services/fx-brain.ts').includes('lastRealCloseAt'));
}

console.log(`\n${passes} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
