/**
 * Prop daily P&L -> FX brain grading — verification checks.
 * Run: node --import tsx/esm scripts/check-prop-pnl-brain.ts
 * Pure logic + source wiring pins; no DB, no live trades.
 */
import { readFileSync } from 'fs';
import {
  gradePropDays, summarizePropDays, PROP_DAILY_SOURCE,
  type PropLedgerDay, type PropAccountGuard,
} from '../server/services/prop-pnl-brain';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => {
  if (cond) pass++; else { fail++; console.error(`FAIL: ${name}`); }
};
const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const day = (tradeDate: string, realizedPnl: number): PropLedgerDay => ({
  userId: 1, connectionId: 7, connectionType: 'tradelocker', tradeDate, realizedPnl,
});
const TODAY = '2026-12-14';

// A. Win/loss/flat grading + running peak/drawdown context
const grades = gradePropDays([
  day('2026-12-01', 100), day('2026-12-02', -40), day('2026-12-03', 0),
  day('2026-12-04', 60), day('2026-12-05', -150),
], null, TODAY);
ok('results graded WIN/LOSS/FLAT', grades.map((g) => g.result).join() === 'WIN,LOSS,FLAT,WIN,LOSS');
ok('source labeled prop_daily', grades.every((g) => g.source === PROP_DAILY_SOURCE && g.source === 'prop_daily'));
ok('cumulative tracked', grades[4].cumulativePnl === -30);
ok('peak tracked', grades[3].peakCumulativePnl === 120 && grades[4].peakCumulativePnl === 120);
ok('drawdown from peak', grades[1].drawdownFromPeak === 40 && grades[4].drawdownFromPeak === 150);
ok('past days not provisional', grades.every((g) => !g.provisional));
ok('lesson says green/red in plain words', /Green day/.test(grades[0].lesson) && /Red day/.test(grades[1].lesson));
ok('day of week computed (2026-12-01 = Tuesday)', grades[0].dayOfWeek === 2);

// B. Idempotence of grading (backfill re-run grades identically) + order independence
const again = gradePropDays([...grades].reverse().map((g) => day(g.tradeDate, g.realizedPnl)), null, TODAY);
ok('re-grade identical (idempotent backfill)', JSON.stringify(again) === JSON.stringify(grades));

// C. Provisional today re-grades as P&L moves, same day key
const t1 = gradePropDays([day(TODAY, 25)], null, TODAY)[0];
const t2 = gradePropDays([day(TODAY, -10)], null, TODAY)[0];
ok('today provisional', t1.provisional && t2.provisional);
ok('today flips WIN->LOSS as ledger moves', t1.result === 'WIN' && t2.result === 'LOSS');

// D. Consistency guard context: young account never breaches; mature account can
const young = gradePropDays([day('2026-12-01', 500)], null, TODAY)[0];
ok('young account 100% share is context, not breach', young.dayShareOfProfitPct === 100 && young.guardStatus === 'safe');
ok('young lesson says cap not measurable', /not measurable yet/.test(young.lesson));
const many = gradePropDays([
  ...Array.from({ length: 9 }, (_, i) => day(`2026-11-${String(i + 1).padStart(2, '0')}`, 10)),
  day('2026-11-10', 200),
], null, TODAY);
ok('mature account monster day breaches consistency', many[9].guardStatus === 'breached' && many[9].dayShareOfProfitPct > 20);

// E. Daily-drawdown guard context from account state
const guard: PropAccountGuard = {
  phase: 'challenge', phaseStartBalance: 10_000, dailyDrawdownLimitPct: 5,
  consistencyEnabled: true, consistencyThresholdPct: 30,
};
const dd = gradePropDays([
  day('2026-12-01', -100), day('2026-12-02', -400), day('2026-12-03', -600),
], guard, TODAY);
ok('dd used % of $500 allowance', dd[0].dailyDrawdownUsedPct === 20 && dd[1].dailyDrawdownUsedPct === 80 && dd[2].dailyDrawdownUsedPct === 120);
ok('dd warning at >=70%', dd[1].guardStatus === 'warning');
ok('dd breach at >=100%', dd[2].guardStatus === 'breached');
ok('no account state -> dd unknown, not invented', grades[1].dailyDrawdownUsedPct === null);

// F. Summary + lessons: separate day bucket, honest aggregates
const { summary, lessons } = summarizePropDays(grades);
ok('summary counts days not trades', summary.days === 5 && summary.winDays === 2 && summary.lossDays === 2 && summary.flatDays === 1);
ok('day win rate over decided days', summary.dayWinRatePct === 50);
ok('net + expectancy/day', summary.totalPnl === -30 && summary.expectancyPerDay === -6);
ok('avg green/red day', summary.avgWinDay === 80 && summary.avgLossDay === -95);
ok('best/worst day', summary.bestDay?.pnl === 100 && summary.worstDay?.pnl === -150);
ok('max/current drawdown from peak', summary.maxDrawdownFromPeak === 150 && summary.currentDrawdownFromPeak === 150);
ok('lessons name the separate bucket', lessons.some((l) => /separate bucket from per-trade stats/.test(l)));
ok('lessons carry give-back context', lessons.some((l) => /give-back from the running peak/.test(l)));
const streak = summarizePropDays(gradePropDays([
  day('2026-12-01', -10), day('2026-12-02', -20), day('2026-12-03', -5),
], null, TODAY));
ok('red streak lesson (tilt territory)', streak.summary.currentStreak?.days === 3
  && streak.lessons.some((l) => /tilt territory/.test(l)));
ok('empty summary is honest zeros', summarizePropDays([]).summary.days === 0
  && summarizePropDays([]).lessons.length === 0);

// G. Wiring pins
const svc = read('server/services/prop-pnl-brain.ts');
ok('unique key for idempotent upsert', /UNIQUE\("user_id", "connection_id", "connection_type", "trade_date", "source"\)/.test(svc)
  && /ON CONFLICT \(user_id, connection_id, connection_type, trade_date, source\)/.test(svc));
ok('kill switch PROP_PNL_BRAIN=off', /process\.env\.PROP_PNL_BRAIN !== 'off'/.test(svc));
ok('separate table, not fx_brain_outcomes rows', /fx_brain_day_outcomes/.test(svc)
  && !/INSERT INTO fx_brain_outcomes/.test(svc));
ok('FX connection types only', /'tradelocker', 'dxtrade', 'mt5'/.test(svc));
ok('prunes days a rebuild removed', /NOT EXISTS/.test(svc));
ok('boot + periodic sweep', /startPropPnlBrainLoop/.test(svc) && /setInterval/.test(svc));

const consistency = read('server/services/prop-firm-consistency.ts');
ok('hook where daily pnl is written (record + rebuild)',
  (consistency.match(/gradePropDailySoon/g) ?? []).length >= 2);

const fxBrain = read('server/services/fx-brain.ts');
ok('prompt insights carry prop day lines', /propDailyInsightLines/.test(fxBrain));
const gateBody = fxBrain.slice(fxBrain.indexOf('export async function fxBrainGateVerdict'));
ok('gate never reads prop day bucket', !/prop_daily|prop-pnl|fx_brain_day/.test(gateBody));
const learnBody = fxBrain.slice(fxBrain.indexOf('export async function learnFxBrain'), fxBrain.indexOf('export async function getFxBrain'));
ok('trade pattern learning never reads day bucket', !/fx_brain_day_outcomes|prop_daily/.test(learnBody));

const monitor = read('server/services/brain-self-teaching.ts');
ok('Brain Monitor report carries propDaily', /propDaily/.test(monitor) && /getPropDailyBrainReport/.test(monitor));
const masteryBody = monitor.slice(monitor.indexOf('async function laneTradeRows'), monitor.indexOf('export async function laneMastery'));
ok('mastery loaders never read day bucket', !/fx_brain_day_outcomes|prop_daily|prop_firm_daily_pnl/.test(masteryBody));

const index = read('server/index.ts');
ok('sweep started at boot', /startPropPnlBrainLoop\(\)/.test(index));
const routes = read('server/routes.ts');
ok('prop-daily endpoint auth-gated', /\/api\/brain-monitor\/prop-daily/.test(routes));
const panel = read('client/src/components/brain-monitor-panel.tsx');
ok('monitor/journal UI shows prop history + lessons',
  /Prop account days — graded by the brain/.test(panel) && /PropDailySection/.test(panel)
  && /never inflate trade stats or mastery/.test(panel));
ok('SW bumped to v364', /vedd-v364/.test(read('client/public/sw.js')));

console.log(`check-prop-pnl-brain: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
