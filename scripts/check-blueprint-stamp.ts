/** Lesson 9 blueprint completeness stamp checks.
 * Run: node --import tsx/esm scripts/check-blueprint-stamp.ts */
import { readFileSync } from 'fs';
import {
  BLUEPRINT_FIELDS, STAMP_PACKS, blueprintHealth, blueprintStampOn,
  buildBlueprint, buildCandidateStamp,
} from '../server/services/candidate-stamps';
import { GUARD_EXPLAINERS, guardExplainerNarration } from '../shared/guards-explainers';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { if (cond) pass++; else { fail++; console.error(`FAIL: ${name}`); } };

ok('9 fields', BLUEPRINT_FIELDS.length === 9);
ok('pack registered', STAMP_PACKS.includes('blueprint'));
ok('kill default on', blueprintStampOn() === (process.env.BLUEPRINT_STAMP !== 'off'));
ok('health floors 30/50', blueprintHealth().floors.cell === 30 && blueprintHealth().floors.arm === 50);

// Complete blueprint: every line written.
const full = buildBlueprint(
  { timeframe: 'H4->M15', trigger: 'candle close above line', size: 0.5, costBps: 12 },
  { lane: 'fx', symbol: 'EURUSD', entry: 1.1, stop: 1.09, target: 1.12, disposition: 'entered', source: 'fx_shadow_decide' });
ok('complete', full.complete === true && full.status === 'complete' && full.missing.length === 0 && full.presentCount === 9);
ok('market lane:symbol', full.market === 'fx:EURUSD');

// Incomplete: missing lines named, never invented.
const bare = buildBlueprint(null, { lane: 'sol', symbol: 'BONK', disposition: 'blocked', source: 'guard_event' });
ok('incomplete', bare.complete === false && bare.status === 'incomplete');
ok('missing named', ['timeframe', 'trigger', 'entry', 'stop', 'target', 'size', 'cost'].every((f) => bare.missing.includes(f)));
ok('present market+log', bare.present.includes('market') && bare.present.includes('shadowLogged') && bare.presentCount === 2);
ok('unknown honest', bare.timeframe === 'unknown' && bare.size === null && bare.cost === null);

// All lanes stamp blueprint via candidate birth.
for (const lane of ['fx', 'kalshi_perp', 'crypto', 'sol']) {
  const s = buildCandidateStamp({ userId: 1, lane, symbol: 'BTC', direction: 'long', disposition: 'entered', entry: 100, stop: 95, target: 110 });
  ok(`${lane} blueprint stamped`, !!s.packs.blueprint && s.knownPacks.includes('blueprint'));
  ok(`${lane} levels present`, s.packs.blueprint.present.includes('entry') && s.packs.blueprint.present.includes('stop') && s.packs.blueprint.present.includes('target'));
}

// Context extraction: kalshi/crypto enriched fields count.
const enriched = buildCandidateStamp({
  userId: 1, lane: 'kalshi_perp', symbol: 'BTC', disposition: 'entered',
  entry: 100, stop: 95, target: 110,
  context: { size: 10, costBps: 8, trigger: 'breakout retest', timeframe: 'H1' },
});
ok('enriched complete', enriched.packs.blueprint.complete === true);

// Explainer: audio script, no quiz.
const e = GUARD_EXPLAINERS.find((x) => x.id === 'blueprint');
ok('explainer 5 scenes all engines', !!e && e.scenes.length >= 5 && e.engines.length === 4);
ok('narration text', (guardExplainerNarration('blueprint') || '').includes('Born on paper'));
ok('no quiz', !JSON.stringify(e).includes('quiz'));

// Wiring pins.
const pin = (path: string, needle: string) => readFileSync(path, 'utf8').includes(needle);
ok('route view', pin('server/routes.ts', "view || '') === 'blueprint'"));
ok('health wired', pin('server/routes.ts', 'blueprintHealth'));
ok('panel wired', pin('client/src/pages/guards-trails.tsx', 'BlueprintPanel'));
ok('all-engine stop/target', pin('server/services/all-engine-strategies.ts', 'stop: lv.sl, target: lv.tp'));
ok('crypto size/cost', pin('server/services/crypto-shadow.ts', 'size: NOTIONAL(), costBps'));
ok('kalshi size/cost', pin('server/services/kalshi-stock-shadow.ts', 'size: contracts, costBps, spreadBps'));
ok('kill switch named', pin('server/services/candidate-stamps.ts', 'BLUEPRINT_STAMP=off'));

console.log(`blueprint-stamp ${pass}/${pass + fail}`);
if (fail) process.exit(1);
