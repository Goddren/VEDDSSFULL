/**
 * Queue 3 Sol terminal-state + liquidity watchdog — verification checks.
 *
 * Run:  node --import tsx/esm scripts/check-sol-terminal-watchdog.ts
 *
 * No DB / market calls: pure verdict logic + static guards over source.
 *   A. Dead-coin terminal closes (crash loop, no prints, bad-print loop,
 *      liquidity+volume collapse) — graded, honest stamps.
 *   B. Guards stay selective: one junk print / feed outage / young
 *      position never force-closes.
 *   C. Breakeven-arm test lane (+4-5%, stamp-only) + AES junk predicate.
 *   D. Kill switches.
 *   E. Static: watchdog wired into paper+shadow monitors only (never
 *      live), AES quarantine + sweep + brain writers present, SW v403,
 *      no live-order APIs in the watchdog module.
 */
import { readFileSync } from 'node:fs';
import {
  solWatchdogVerdict, breakevenArmStep, isSolJunkPct,
  solLiquidityWatchdogOn, solTerminalFixOn, solBreakevenArmAtPct,
  type SolWatchInput,
} from '../server/services/sol-liquidity-watchdog';

let failures = 0;
function check(name: string, cond: boolean, detail = ''): void {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!cond) failures++;
}
const H = 3_600_000;
const base: SolWatchInput = {
  mode: 'shadow', ageMs: 2 * H, maxHoldMs: 12 * H,
  entryPrice: 1, lastGoodPrice: 0.98, freshPrice: 0.97, feedAlive: true,
};

// A. terminal closes
let v = solWatchdogVerdict({ ...base, ageMs: 25 * H, freshPrice: 0.002, badPrintStreak: 6 });
check('dead coin -99.8% bad-print loop force-closes graded', v.forceClose && v.exitReason === 'dead_liquidity_crash' && Math.abs((v.exitGrossPct ?? 0) + 99.8) < 0.01, JSON.stringify(v));
v = solWatchdogVerdict({ ...base, ageMs: 25 * H, freshPrice: null, noPrintMs: 3 * H });
check('no prints past max-hold + feed alive = dead_no_prints ~-100%', v.forceClose && v.exitReason === 'dead_no_prints' && (v.exitGrossPct ?? 0) < -99.9);
v = solWatchdogVerdict({ ...base, ageMs: 13 * H, freshPrice: 0.5, badPrintStreak: 5 });
check('bad-print loop past max-hold books repeated print', v.forceClose && v.exitReason === 'dead_bad_print_loop' && v.exitPrice === 0.5);
v = solWatchdogVerdict({ ...base, ageMs: 13 * H, freshPrice: 5000, badPrintStreak: 5 });
check('up-junk loop books last mark, never the junk', v.forceClose && v.exitReason === 'junk_print_terminal' && v.exitPrice === 0.98);
v = solWatchdogVerdict({ ...base, ageMs: 13 * H, liquidityUsd: 100, entryLiquidityUsd: 50_000, volume24h: 10, entryVolume24h: 100_000 });
check('liquidity+volume collapse past max-hold closes', v.forceClose && v.exitReason === 'dead_liquidity_collapse' && v.signals.includes('liquidity_collapse') && v.signals.includes('volume_collapse'));

// B. selective, never shut — and never trigger-happy
v = solWatchdogVerdict({ ...base, freshPrice: 0.001, badPrintStreak: 1 });
check('one crash print alone does not force-close (young, unconfirmed)', !v.forceClose && v.level === 'watch');
v = solWatchdogVerdict({ ...base, ageMs: 25 * H, freshPrice: null, noPrintMs: 3 * H, feedAlive: false });
check('feed outage never books dead_no_prints', !v.forceClose);
v = solWatchdogVerdict({ ...base, freshPrice: null, noPrintMs: 45 * 60_000 });
check('45m no prints = watch signal only', !v.forceClose && v.signals.includes('no_prints'));
v = solWatchdogVerdict(base);
check('healthy position = ok, no signals', v.level === 'ok' && !v.forceClose);

// C. breakeven-arm test + junk predicate
check('breakeven arm threshold in 4-5% band', solBreakevenArmAtPct() >= 4 && solBreakevenArmAtPct() <= 5, String(solBreakevenArmAtPct()));
let be = breakevenArmStep({ armed: false, wouldExit: false, exitGainPct: null },
  { entryPrice: 1, peakPrice: 1.07, costPct: 1.5 }, 1.06);
check('peak +7% arms the test lane, no exit while green', be.armed && !be.wouldExit);
be = breakevenArmStep(be, { entryPrice: 1, peakPrice: 1.07, costPct: 1.5 }, 1.01);
check('fall to cost floor = would-exit stamped ~+1%', be.wouldExit && Math.abs((be.exitGainPct ?? 0) - 1) < 0.01);
be = breakevenArmStep({ armed: false, wouldExit: false, exitGainPct: null },
  { entryPrice: 1, peakPrice: 1.03, costPct: 1.5 }, 0.99);
check('peak +3% never arms', !be.armed && !be.wouldExit);
check('junk +453,068% quarantined', isSolJunkPct(453068));
check('junk below -100% quarantined', isSolJunkPct(-150));
check('real -99.8% is NOT junk (it grades)', !isSolJunkPct(-99.8));
check('real +80% is NOT junk', !isSolJunkPct(80));

// D. kill switches
process.env.SOL_LIQUIDITY_WATCHDOG = 'off';
check('SOL_LIQUIDITY_WATCHDOG=off disables agent', !solLiquidityWatchdogOn()
  && !solWatchdogVerdict({ ...base, ageMs: 25 * H, freshPrice: 0.002, badPrintStreak: 9 }).forceClose);
delete process.env.SOL_LIQUIDITY_WATCHDOG;
process.env.SOL_TERMINAL_FIX = 'off';
v = solWatchdogVerdict({ ...base, ageMs: 25 * H, freshPrice: 0.002, badPrintStreak: 9 });
check('SOL_TERMINAL_FIX=off keeps alerts, no force close', !solTerminalFixOn() && !v.forceClose && v.signals.length > 0);
delete process.env.SOL_TERMINAL_FIX;

// E. static wiring guards
const engine = readFileSync(new URL('../server/services/sol-engine.ts', import.meta.url), 'utf8');
const aes = readFileSync(new URL('../server/services/all-engine-strategies.ts', import.meta.url), 'utf8');
const brain = readFileSync(new URL('../server/services/sol-brain.ts', import.meta.url), 'utf8');
const stats = readFileSync(new URL('../server/services/sol-shadow-stats.ts', import.meta.url), 'utf8');
const watchdog = readFileSync(new URL('../server/services/sol-liquidity-watchdog.ts', import.meta.url), 'utf8');
const sw = readFileSync(new URL('../client/public/sw.js', import.meta.url), 'utf8');
const liveMonitor = engine.slice(engine.indexOf('async function monitorLivePositions'), engine.indexOf('async function refreshServerWalletBalance'));
check('watchdog wired paper+shadow', engine.includes("watchdogFor(userId, state, pos, 'paper'") && engine.includes("watchdogFor(userId, state, pos, 'shadow'"));
check('live monitor untouched by watchdog', !liveMonitor.includes('watchdog') && !liveMonitor.includes('forceClose') && !liveMonitor.includes('dead_'));
check('shadow brain writer present', engine.includes("source: 'shadow'"));
check('brain excludes shadow from sizing/gating', brain.includes("source NOT IN ('shadow', 'aes_shadow')"));
check('AES quarantine gate present', aes.includes('solAesQuarantineOn()') && aes.includes('solEntryPriceFresh(lastClose, refPrice)'));
check('AES sweep + junk quarantine present', aes.includes('resolveSolAesSweep') && aes.includes('aes_junk_quarantine'));
check('AES brain writer present', aes.includes("source: 'aes_shadow'"));
check('native stats exclude AES clones', stats.includes("position_id NOT LIKE 'aes"));
check('breakeven-arm stamps in stats', stats.includes('be_arm_test_armed'));
check('watchdog module has no order/live APIs', !/executeServerSide|placeOrder|sendTransaction|liveTradeEnabled\s*=/.test(watchdog));
check('SW v403+ (v404 on stacked DeFi branch)', /vedd-v40[34]/.test(sw));

console.log(failures ? `\n${failures} FAILURES` : '\nALL PASS');
process.exit(failures ? 1 : 0);
