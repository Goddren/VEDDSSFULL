/**
 * Asian shadow lane JPY/AUD/gold — verification checks.
 * Run: node --import tsx/esm scripts/check-asian-shadow.ts
 * Pure logic + wiring pins; no DB writes (fail-open paths only).
 */
import { readFileSync } from 'fs';
import {
  ASIAN_PAIRS, ASIAN_PROOF, asianEligibility, asianPackFields,
  asianShadowHealth, asianShadowOn, isAsianHour, isAsianPair,
  stampAsianCandidate,
} from '../server/services/asian-shadow';
import { buildCandidateStamp, stampSession } from '../server/services/candidate-stamps';
import { fxSession, kalshiSession } from '../server/services/ruler-audit';
import { sessionForHour } from '../server/utils/session';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { if (cond) pass++; else { fail++; console.error(`FAIL: ${name}`); } };

// Canonical clock everywhere relevant: Asian 00-07 London 07-13 NY 13-20 Late 20-24
ok('canonical asian 0/6', sessionForHour(0) === 'Asian' && sessionForHour(6) === 'Asian');
ok('canonical london 7/12', sessionForHour(7) === 'London' && sessionForHour(12) === 'London');
ok('canonical ny 13/19', sessionForHour(13) === 'New York' && sessionForHour(19) === 'New York');
ok('canonical late ny 20/23', sessionForHour(20) === 'Late NY' && sessionForHour(23) === 'Late NY');
ok('stamp session canonical', stampSession(3) === 'asian' && stampSession(9) === 'london'
  && stampSession(15) === 'new_york' && stampSession(22) === 'late_ny');
ok('stamp hour wins over polluted legacy Asian label', stampSession(22, 'Asian') === 'late_ny');
ok('ruler fx hour wins, Late NY out of Asian', fxSession(22, 'Asian') === 'late_ny' && fxSession(3) === 'asian'
  && fxSession(12) === 'london' && fxSession(14) === 'new_york');
ok('ruler stored only without hour', fxSession(null, 'London/NY overlap') === 'london_ny_overlap');
ok('kalshi canonical boundaries', kalshiSession(3) === 'asian_overnight' && kalshiSession(10) === 'london_overnight'
  && kalshiSession(15) === 'us_hours' && kalshiSession(22) === 'late_ny_overnight');

// Roster: JPY/AUD/gold only, EUR/GBP/CHF excluded Asian
ok('roster exact', ASIAN_PAIRS.join(',') === 'USDJPY,AUDUSD,AUDJPY,XAUUSD');
ok('roster pairs in', ['USDJPY', 'AUD/USD', 'audjpy', 'XAUUSD'].every(isAsianPair));
ok('eur/gbp/chf out', ['EURUSD', 'GBPUSD', 'USDCHF', 'GBPJPY', 'EURJPY'].every((s) => !isAsianPair(s)));
ok('asian hour window', isAsianHour(0) && isAsianHour(6) && !isAsianHour(7) && !isAsianHour(23));
ok('eligible asian usdjpy', asianEligibility('USDJPY', 3).eligible);
ok('ineligible eur asian', !asianEligibility('EURUSD', 3).eligible);
ok('ineligible usdjpy london', !asianEligibility('USDJPY', 9).eligible);
ok('ineligible usdjpy late ny', !asianEligibility('USDJPY', 22).eligible);

// Pack fields: supplied spread/liquidity/thin carried, missing = unknown
const rich = asianPackFields({
  userId: 1, lane: 'fx', symbol: 'USDJPY', disposition: 'entered',
  context: { spreadPips: 1.2, relativeVolume: 0.8, thinData: true },
});
ok('pack entered-shadow label', rich.dispositionLabel === 'entered-shadow' && rich.pair === 'USDJPY');
ok('pack spread/liquidity/thin', rich.spread === 1.2 && rich.liquidityRelVol === 0.8 && rich.thinData === 'thin');
const bare = asianPackFields({ userId: 1, lane: 'fx', symbol: 'XAUUSD', disposition: 'blocked', bindingGate: 'mtf_skip' });
ok('pack unknown stays unknown', bare.spread === null && bare.liquidityRelVol === null && bare.thinData === 'unknown');
const thinGate = asianPackFields({ userId: 1, lane: 'fx', symbol: 'AUDUSD', disposition: 'warn', bindingGate: 'brain_block_thin_data' });
ok('pack thin from binding gate', thinGate.thinData === 'thin');

// Stamp build: session asian, dedupe merges with caller's own stamp
const asianStamp = buildCandidateStamp({
  userId: 1, lane: 'fx', symbol: 'USDJPY', direction: 'BUY', session: 'asian',
  hourUtc: 3, disposition: 'blocked', bindingGate: 'mtf_skip',
  packs: { asian_shadow: rich },
}, new Date('2026-12-28T03:00:00Z'));
const plainStamp = buildCandidateStamp({
  userId: 1, lane: 'fx', symbol: 'USDJPY', direction: 'BUY',
  hourUtc: 3, disposition: 'blocked', bindingGate: 'mtf_skip',
}, new Date('2026-12-28T03:00:00Z'));
ok('asian stamp session/mtf', asianStamp.session === 'asian');
ok('dedupe merges one row', asianStamp.dedupeKey === plainStamp.dedupeKey);
ok('asian pack known', asianStamp.knownPacks.includes('asian_shadow'));

// Fail-open: off-roster / out-of-window / kill switch resolve false, no throw
ok('fail-open off roster', await stampAsianCandidate({
  userId: 1, lane: 'fx', symbol: 'EURUSD', disposition: 'entered', hourUtc: 3,
}) === false);
ok('fail-open out of window', await stampAsianCandidate({
  userId: 1, lane: 'fx', symbol: 'USDJPY', disposition: 'entered', hourUtc: 22,
}) === false);
process.env.ASIAN_SHADOW = 'off';
ok('kill switch off', !asianShadowOn() && !asianEligibility('USDJPY', 3).eligible
  && await stampAsianCandidate({ userId: 1, lane: 'fx', symbol: 'USDJPY', disposition: 'entered', hourUtc: 3 }) === false);
delete process.env.ASIAN_SHADOW;
ok('kill switch back on', asianShadowOn());

// Health + proof bar
const health = asianShadowHealth();
ok('health enabled/pairs/window', health.enabled && health.pairs.length === 4 && health.windowUtc.includes('00:00-07:00'));
ok('health floors/proof', health.floors.cell === 30 && health.floors.arm === 50
  && ASIAN_PROOF.closes === 50 && ASIAN_PROOF.avgR === 0.2 && ASIAN_PROOF.winRate === 0.4);
ok('health kill note', health.note.includes('ASIAN_SHADOW=off'));

// Wiring pins
const pin = (path: string, needle: string) => readFileSync(path, 'utf8').includes(needle);
ok('wire fx-models birth', pin('server/services/fx-models.ts', "import('./asian-shadow')"));
ok('wire guard-events blocked/warn', pin('server/services/guard-events.ts', 'stampAsianCandidate'));
ok('route view', pin('server/routes.ts', "view || '') === 'asian-shadow'"));
ok('health key', pin('server/routes.ts', 'asianShadow: await'));
ok('panel rendered', pin('client/src/pages/guards-trails.tsx', '<AsianShadowPanel />'));
ok('panel visual', pin('client/src/components/engine-safeguards-panel.tsx', 'data-testid="asian-shadow-panel"')
  && pin('client/src/components/engine-safeguards-panel.tsx', 'Asian night shift'));
ok('sw bumped v457', pin('client/public/sw.js', 'vedd-v457'));

// Safety pins: shadow module touches no gate/live/auto/sizing/AI-pool flag,
// Gate 4 live block byte-unchanged in behavior (own 00-07 check intact).
const mod = readFileSync('server/services/asian-shadow.ts', 'utf8');
ok('no live/auto/ai-pool flags', !/auto_trade|is_active|ENABLE_|aiPool|poolCents|rescueScore\s*>=/.test(mod));
const engine = readFileSync('server/services/live-trading-engine.ts', 'utf8');
ok('gate4 unchanged', engine.includes('GATE 4: Session block for EUR/GBP/CHF pairs in Asian session')
  && engine.includes('const isAsianHours = nowUtcHour >= 0 && nowUtcHour < 7;')
  && engine.includes('ASIAN SESSION SCALP BLOCK'));

console.log(`check-asian-shadow: ${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
