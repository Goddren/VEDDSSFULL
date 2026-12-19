/**
 * Queue 4 DeFi entry-loop truth + grading — verification checks.
 *
 * Run:  node --import tsx/esm scripts/check-defi-entry-truth.ts
 *
 * No DB / market calls: pure verdict logic + static guards over source.
 *   A. Entry-truth alarm: fresh heartbeat + flatlined entry loop alarms;
 *      fresh attempt reads ok; dead heartbeat reads unknown (not alarm).
 *   B. Cost floor SL >= 3x round-trip cost (65.5bps audit anchor).
 *   C. Universe widening scoped + kill switch restores old floors.
 *   D. Static: stamps on every scanOneUser exit path, shadow lane
 *      bounded, grading sweep in exit pass, brain writer + exclusion,
 *      dead_no_price grading, auto switches untouched, SW v404.
 */
import { readFileSync } from 'node:fs';
import {
  entryTruthVerdict, defiCostFloorOk, defiUniverseOpts,
} from '../server/services/defi-entry-truth';

let failures = 0;
function check(name: string, cond: boolean, detail = ''): void {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!cond) failures++;
}
const now = Date.now();
const H = 3_600_000;

// A. entry truth
let v = entryTruthVerdict({ nowMs: now, heartbeatMs: now - 2 * 60_000, lastEntryAttemptMs: now - 45 * H, lastEntryReason: 'no_signals', universeSize: 4 });
check('45h flatline + fresh heartbeat = ALARM', v.alarm && v.message.includes('FLATLINED') && v.message.includes('no_signals'), v.message);
v = entryTruthVerdict({ nowMs: now, heartbeatMs: now - 60_000, lastEntryAttemptMs: null });
check('no attempt ever stamped + fresh heartbeat = ALARM', v.alarm);
v = entryTruthVerdict({ nowMs: now, heartbeatMs: now - 60_000, lastEntryAttemptMs: now - 5 * 60_000, lastEntryReason: 'no_signals', universeSize: 18 });
check('attempt 5m ago = ok (no signals is honest, not dead)', !v.alarm && v.level === 'ok');
v = entryTruthVerdict({ nowMs: now, heartbeatMs: now - 3 * H, lastEntryAttemptMs: now - 45 * H });
check('dead heartbeat = unknown, not entry alarm', !v.alarm && v.level === 'unknown');
process.env.DEFI_ENTRY_TRUTH = 'off';
check('DEFI_ENTRY_TRUTH=off disables alarm', !entryTruthVerdict({ nowMs: now, heartbeatMs: now, lastEntryAttemptMs: null }).alarm);
delete process.env.DEFI_ENTRY_TRUTH;

// B. cost floor (audit: 65.5bps costs; SL must clear 3x = 1.965%)
check('SL 1.5% under 3x 65.5bps cost = blocked', !defiCostFloorOk(1.5, 65.5));
check('SL 2.0% over 3x 65.5bps cost = passes', defiCostFloorOk(2.0, 65.5));
check('SL exactly 3x cost passes', defiCostFloorOk(1.965, 65.5));
process.env.DEFI_COST_FLOOR = 'off';
check('DEFI_COST_FLOOR=off restores', defiCostFloorOk(0.5, 200));
delete process.env.DEFI_COST_FLOOR;

// C. universe
const wide = defiUniverseOpts();
check('universe widened scoped ($100k/$50k/5 pages)', wide.minLiquidityUsd === 100_000 && wide.minVolume24Usd === 50_000 && wide.pages === 5, JSON.stringify(wide));
process.env.DEFI_UNIVERSE_WIDEN = 'off';
const old = defiUniverseOpts();
check('DEFI_UNIVERSE_WIDEN=off restores $250k/$100k/3', old.minLiquidityUsd === 250_000 && old.minVolume24Usd === 100_000 && old.pages === 3);
delete process.env.DEFI_UNIVERSE_WIDEN;

// D. static wiring
const read = (f: string) => readFileSync(new URL(`../server/services/${f}`, import.meta.url), 'utf8');
const scanner = read('cryptocom-scanner.ts');
const shadow = read('crypto-shadow.ts');
const paper = read('crypto-paper.ts');
const brain = read('crypto-brain.ts');
const health = read('crypto-health.ts');
const sw = readFileSync(new URL('../client/public/sw.js', import.meta.url), 'utf8');
for (const reason of ['no_config', 'config_inactive', 'scan_throttled', 'no_active_connection', 'discovery_failed', 'universe_empty', 'auto_execute_off', 'entry_attempted', 'no_signals']) {
  check(`stamp reason ${reason}`, scanner.includes(`'${reason}'`) || scanner.includes(reason));
}
check('entry attempt stamp before loop', scanner.includes('entry_last_attempt_at: new Date()'));
check('shadow lane bounded (entry loop cannot starve)', scanner.includes('DEFI_SHADOW_BUDGET_MS') && scanner.includes('entry loop proceeds'));
check('grading sweep in exit pass', scanner.includes('shadow_grading') && scanner.includes('gradeCryptoShadowCloses'));
check('universe opts wired', scanner.includes('discoverDefiTokens(chain, defiUniverseOpts())'));
check('shadow brain writer + grading backfill', shadow.includes("source: 'shadow'") && shadow.includes('gradeCryptoShadowCloses') && shadow.includes('brain_outcome_recorded'));
check('shadow dead_no_price grades (not NULL)', shadow.includes("why = 'dead_no_price'") && shadow.includes('short ? 100 : -100'));
check('shadow cost floor + skip count + tag', shadow.includes('defiCostFloorOk(slPct, costBps)') && shadow.includes('costFloorSkips') && shadow.includes('cost_floor_3x_pass'));
check('paper cost floor always on', paper.includes('defiCostFloorOk(t.slPct, costBps)') && !paper.includes("CRYPTO_ATR_LEVELS !== 'off' && costFloorMult"));
check('paper dead_no_price honest terminal', paper.includes("why = 'dead_no_price'") && !paper.includes('closed flat'));
check('brain excludes shadow from sizing/gating', brain.includes("source <> 'shadow'"));
check('health entry-loop alarm downgrades ok', health.includes('ENTRY LOOP ALARM') && health.includes('entryLoop'));
check('auto switches not flipped by this build', !/defiAutoTradeEnabled\s*[:=]\s*true/.test(read('defi-entry-truth.ts'))
  && !scanner.includes('enableAutoExecution = true') && !scanner.includes('enableAutoExecution: true'));
check('SW v404', sw.includes('vedd-v404'));

console.log(failures ? `\n${failures} FAILURES` : '\nALL PASS');
process.exit(failures ? 1 : 0);
