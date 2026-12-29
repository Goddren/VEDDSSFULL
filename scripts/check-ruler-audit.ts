/**
 * Ruler shadow audit pack — verification checks.
 * Run: node --import tsx/esm scripts/check-ruler-audit.ts
 * Pure logic + wiring pins; no DB.
 */
import { readFileSync } from 'fs';
import {
  fxSession, kalshiSession, fxRegime, usdExposure, macroAlignment,
  normalizeEntryArm, trapType, dedupeRulerRows, aggregateCells,
  gradeSeparation, hypothesesFromCells, rulerAuditOn,
  RULER_MIN_CELL, RULER_MIN_ARM, type RulerRow,
} from '../server/services/ruler-audit';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { if (cond) pass++; else { fail++; console.error(`FAIL: ${name}`); } };
const row = (p: Partial<RulerRow>): RulerRow => ({
  lane: 'fx', strategy: 's', symbol: 'EURUSD', direction: 'BUY', day: '2026-12-25',
  r: 1, regime: 'trend', session: 'london', grade: null, entryArm: 'control',
  macroAlign: 'unknown', trap: null, ...p,
});

// 1 regime+session stamps
ok('fx asian 03UTC', fxSession(3) === 'asian');
ok('fx london 09UTC', fxSession(9) === 'london');
ok('fx ny 14UTC canonical (was overlap)', fxSession(14) === 'new_york');
ok('fx late ny 22UTC not asian', fxSession(22) === 'late_ny');
ok('fx london 12UTC canonical', fxSession(12) === 'london');
ok('fx ny 18UTC', fxSession(18) === 'new_york');
ok('fx hour wins over polluted stored label', fxSession(22, 'Asian') === 'late_ny' && fxSession(3, 'London') === 'asian');
ok('fx stored label only without hour', fxSession(null, 'London') === 'london' && fxSession(null, 'London/NY overlap') === 'london_ny_overlap');
ok('fx unknown hour', fxSession(null) === 'unknown');
ok('kalshi us hours', kalshiSession(15) === 'us_hours');
ok('kalshi asian overnight', kalshiSession(3) === 'asian_overnight');
ok('kalshi london overnight', kalshiSession(10) === 'london_overnight');
ok('kalshi late ny overnight', kalshiSession(22) === 'late_ny_overnight');
ok('fx regime adx trend', fxRegime(null, 30) === 'trend');
ok('fx regime adx range', fxRegime(null, 15) === 'range');
ok('fx regime hold volatile', fxRegime('volatile', null) === 'high_vol');
ok('fx regime unknown honest', fxRegime(null, null) === 'unknown');

// dedupe + matrix floors + winsorize
const dup = dedupeRulerRows([row({}), row({ r: -1 }), row({ day: '2026-12-26' })]);
ok('dedupe same symbol/dir/day', dup.length === 2);
const cells = aggregateCells([row({ r: 10 }), row({ day: '2026-12-26', r: -10 })], (r) => r.session);
ok('winsorized avg 5/-2', cells[0].avgR === 1.5);
ok('thin cell below floor', !cells[0].meetsFloor && RULER_MIN_CELL === 30);
ok('arm floor 50', RULER_MIN_ARM === 50);

// 2 grade separation: A≈C must read not working; clear A>C works
const mk = (grade: string, r: number, n: number) =>
  Array.from({ length: n }, (_, i) => row({ grade, r, day: `2026-12-${String(i + 1).padStart(2, '0')}`, symbol: `S${i}USD` }));
ok('A=C not working', !gradeSeparation([...mk('A', 1, 30), ...mk('C', 1, 30)]).working);
ok('A beats C working', gradeSeparation([...mk('A', 1, 30), ...mk('C', -0.5, 30)]).working);
ok('thin grades not working', !gradeSeparation([...mk('A', 2, 5), ...mk('C', -1, 30)]).working);

// 3 entry arms
ok('arm pullback', normalizeEntryArm('pullback') === 'pullback');
ok('arm retest', normalizeEntryArm('breakout_retest') === 'retest');
ok('arm breakout close', normalizeEntryArm('breakout_confirm') === 'breakout_close');
ok('arm control default', normalizeEntryArm(null) === 'control' && normalizeEntryArm('PARENT') === 'control');

// 4 DXY warn-only alignment
ok('usd exposure long EURUSD short USD', usdExposure('EURUSD', 'BUY') === -1);
ok('usd exposure long USDJPY long USD', usdExposure('USDJPY', 'BUY') === 1);
ok('dxy contradicted', macroAlignment('EURUSD', 'BUY', 'UP') === 'contradicted');
ok('dxy aligned', macroAlignment('EURUSD', 'BUY', 'DOWN') === 'aligned');
ok('dxy unknown no stamp', macroAlignment('EURUSD', 'BUY', null) === 'unknown');
ok('non-usd unknown', macroAlignment('EURGBP', 'BUY', 'UP') === 'unknown');

// 5 failed setups
ok('trap chase', trapType('chase_skip') === 'chase_false_breakout');
ok('trap mtf', trapType('mtf_skip') === 'mtf_opposed');
ok('trap null', trapType(null) === null);

// 6 hypothesis feeder floors
const hyps = hypothesesFromCells([
  { key: 'fx:s:trend:london', n: 40, wins: 20, winRate: 0.5, avgR: 0.4, meetsFloor: true },
  { key: 'fx:s:range:asian', n: 10, wins: 9, winRate: 0.9, avgR: 2, meetsFloor: false },
  { key: 'fx:s:trend:asian', n: 40, wins: 20, winRate: 0.5, avgR: 0.05, meetsFloor: true },
]);
ok('only floored material cells feed', hyps.length === 1 && hyps[0].key.includes('trend:london'));

// kill switch
process.env.RULER_AUDIT = 'off'; ok('kill switch off', !rulerAuditOn());
delete process.env.RULER_AUDIT; ok('kill switch back on', rulerAuditOn());

// wiring pins + safety: no live/gate/88 writes in the module
const svc = readFileSync(new URL('../server/services/ruler-audit.ts', import.meta.url), 'utf8');
ok('registers hypotheses as trials', svc.includes('registerTrial({'));
ok('deflated bar', svc.includes('deflatedZcrit(trials)'));
ok('no live flag writes', !/auto_trade|is_active|ENABLE_|live_gate/.test(svc));
ok('no threshold writes', !/UPDATE .*config|rescue.*88|88.*rescue/i.test(svc.replace(/rescue 88 untouched/, '')));
const routes = readFileSync(new URL('../server/routes.ts', import.meta.url), 'utf8');
ok('route view wired', routes.includes("view || '') === 'ruler-audit'"));
ok('health wired', routes.includes('rulerAuditHealth()'));
const panel = readFileSync(new URL('../client/src/components/engine-safeguards-panel.tsx', import.meta.url), 'utf8');
ok('panel wired', panel.includes('ruler-audit-panel'));
const page = readFileSync(new URL('../client/src/pages/guards-trails.tsx', import.meta.url), 'utf8');
ok('page mounts panel', page.includes('<RulerAuditPanel lane={lane} />'));
const sw = readFileSync(new URL('../client/public/sw.js', import.meta.url), 'utf8');
ok('SW v460', sw.includes('vedd-v461'));

console.log(`check-ruler-audit: ${pass}/${pass + fail}`);
if (fail) process.exit(1);
