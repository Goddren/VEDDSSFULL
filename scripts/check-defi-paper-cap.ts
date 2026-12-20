/**
 * DeFi paper max-open cap — verification checks (Dec 19, 2026).
 *
 * Run:  node --import tsx/esm scripts/check-defi-paper-cap.ts
 *
 * Traced bug: config maxOpenTrades=3, 7 paper trades open. checkSafetyGates
 * counted the live table in paper mode, the paper insert used
 * CRYPTO_PAPER_MAX_OPEN default 12, ORB never saw the config, eviction at
 * 7/3 freed one + inserted one (stayed 7), no lock against concurrent
 * entries, cap blocks (ORB/shadow) stamped nothing.
 *
 * No DB / market calls: pure cap logic + static guards over source.
 *   A. Effective cap = min(config, env when set); env unset = config;
 *      no config = schema default 3; kill switch restores legacy env/12.
 *   B. Decision: under = allow, at = evict-then-allow, over = hard block.
 *   C. Block reason stamps open/cap + shadow recount.
 *   D. Static: cfg threaded main + ORB, advisory lock + recount paper and
 *      shadow inside it, gate counts paper table in paper mode, stamps on
 *      paper/ORB/shadow cap blocks, auto switches untouched, SW v410.
 */
import { readFileSync } from 'node:fs';
import {
  effectivePaperCap, paperCapDecision, paperCapBlockReason, defiPaperCapFromConfigOn,
} from '../server/services/defi-entry-truth';

let failures = 0;
function check(name: string, cond: boolean, detail = ''): void {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!cond) failures++;
}

// A. effective cap (the traced case: config 3, env unset → 3, not 12)
delete process.env.DEFI_PAPER_CAP_FROM_CONFIG;
check('config 3 + env unset = 3 (was 12)', effectivePaperCap(3, undefined) === 3);
check('config 3 + env 12 = 3 (min)', effectivePaperCap(3, '12') === 3);
check('config 5 + env 2 = 2 (min, env can only tighten)', effectivePaperCap(5, '2') === 2);
check('config 5 + env unset = 5', effectivePaperCap(5, undefined) === 5);
check('no config + env unset = 3 (schema default, not 12)', effectivePaperCap(null, undefined) === 3);
check('no config + env 8 = 8', effectivePaperCap(undefined, '8') === 8);
check('config 0/garbage falls back, never 0-cap', effectivePaperCap(0, undefined) === 3 && effectivePaperCap(3, 'junk') === 3);
check('env empty string = unset', effectivePaperCap(3, '') === 3);
process.env.DEFI_PAPER_CAP_FROM_CONFIG = 'off';
check('kill switch off = legacy env cap', !defiPaperCapFromConfigOn() && effectivePaperCap(3, '12') === 12);
check('kill switch off + env unset = legacy 12', effectivePaperCap(3, undefined) === 12);
delete process.env.DEFI_PAPER_CAP_FROM_CONFIG;

// B. decision (traced book: 7 open / cap 3)
check('7 open / cap 3 = hard block (no evict-stay-over)', paperCapDecision(7, 3) === 'block_over_cap');
check('4 open / cap 3 = hard block', paperCapDecision(4, 3) === 'block_over_cap');
check('3 open / cap 3 = evict one flat, land back at cap', paperCapDecision(3, 3) === 'evict_then_allow');
check('2 open / cap 3 = allow', paperCapDecision(2, 3) === 'allow');
check('0 open / cap 3 = allow', paperCapDecision(0, 3) === 'allow');

// C. stamped reason carries open/cap + shadow recount
const over = paperCapBlockReason({ openCount: 7, cap: 3, configMaxOpen: 3, envRaw: undefined, shadowOpenCount: 21, overCap: true });
check('over-cap reason stamps open 7/3', over.includes('open 7/3') && over.includes('hard block'), over);
check('reason stamps shadow recount, not counted', over.includes('shadow open 21') && over.includes('not counted'));
const full = paperCapBlockReason({ openCount: 3, cap: 3, configMaxOpen: 3, envRaw: '12', shadowOpenCount: null, overCap: false });
check('at-cap reason stamps open 3/3 + env', full.includes('open 3/3') && full.includes('CRYPTO_PAPER_MAX_OPEN=12'), full);

// D. static wiring
const read = (f: string) => readFileSync(new URL(`../server/services/${f}`, import.meta.url), 'utf8');
const paper = read('crypto-paper.ts');
const scanner = read('cryptocom-scanner.ts');
const shadow = read('crypto-shadow.ts');
const truth = read('defi-entry-truth.ts');
const sw = readFileSync(new URL('../client/public/sw.js', import.meta.url), 'utf8');

check('openPaperTrade takes maxOpenTrades', paper.includes('maxOpenTrades?: number | null'));
check('effective cap from config in insert path', paper.includes('effectivePaperCap(t.maxOpenTrades)'));
check('no env-default-12 cap in insert path', !paper.includes('openRows.length >= PAPER_MAX_OPEN()'));
check('advisory lock per user', paper.includes('pg_advisory_xact_lock($1, $2)') && paper.includes('918274100, t.userId'));
check('recount inside lock (paper)', paper.indexOf('pg_advisory_xact_lock') < paper.indexOf("FROM crypto_paper_trades WHERE user_id=$1 AND status='open'"));
check('recount shadow inside lock', paper.includes("FROM crypto_shadow_trades WHERE user_id=$1 AND status='open'"));
check('insert inside same transaction', paper.includes("client.query('BEGIN')") && paper.includes("client.query('COMMIT')") && paper.includes('INSERT INTO crypto_paper_trades'));
check('over-cap hard block branch', paper.includes("decision === 'block_over_cap'") && paper.includes('capBlocked: true'));
check('eviction only at cap, on txn client', paper.includes("decision === 'evict_then_allow'") && paper.includes('evictOldestFlat(t.userId, (sql, params) => client.query(sql, params))'));
check('brain outcome after commit, not in txn', paper.indexOf("client.query('COMMIT')") < paper.indexOf("exitReason: 'paper evicted'"));
check('ORB threads maxOpenTrades', paper.includes('maxOpenTrades: opts?.maxOpenTrades ?? null'));
check('ORB cap block surfaced + stops', paper.includes('onCapBlock') && paper.includes('r.capBlocked'));
check('main lane threads cfg.maxOpenTrades', scanner.includes('maxOpenTrades: cfg.maxOpenTrades'));
check('ORB call threads config.maxOpenTrades', scanner.includes('maxOpenTrades: config.maxOpenTrades'));
check('gate counts paper table in paper mode', scanner.includes('effectivePaperCap(cfg.maxOpenTrades)') && scanner.includes("FROM crypto_paper_trades WHERE user_id=$1 AND status='open'"));
check('gate over-cap hard block, at-cap passes to locked claim', scanner.includes('if (open > cap)') && scanner.includes('paper cap block: open ${open}/${cap}'));
check('live gate unchanged for live mode', scanner.includes('getOpenCryptocomEngineTrades(userId)') && scanner.includes('openTrades.length >= cfg.maxOpenTrades'));
check('paper cap block stamps open/cap', scanner.includes('paper_cap_block open ${(pr as any).openCount}/${(pr as any).cap}'));
check('ORB cap block stamps open/cap + activity', scanner.includes('paper_cap_block orb open ${info.openCount}/${info.cap}'));
check('shadow cap returns open/cap', shadow.includes('capBlocked') && shadow.includes('capOpen: open.length') && shadow.includes('capLimit: MAX_OPEN()'));
check('shadow cap block stamps open/cap', scanner.includes('shadow_cap_block open ${_r.capOpen}/${_r.capLimit}'));
check('kill switch named', truth.includes("DEFI_PAPER_CAP_FROM_CONFIG !== 'off'"));
check('auto switches not flipped by this build',
  !/defiAutoTradeEnabled\s*[:=]\s*true/.test(truth)
  && !scanner.includes('enableAutoExecution = true') && !scanner.includes('enableAutoExecution: true')
  && !paper.includes('defiAutoTradeEnabled'));
check('SW v410', sw.includes('vedd-v410'));

console.log(failures ? `\n${failures} FAILURES` : '\nALL PASS');
process.exit(failures ? 1 : 0);
