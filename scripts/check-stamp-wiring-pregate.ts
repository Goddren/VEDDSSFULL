/**
 * Pre-gate candidate stamp wiring — verification checks.
 * Run: node --import tsx/esm scripts/check-stamp-wiring-pregate.ts
 * Pure logic + wiring pins + sample stamp readback; no DB writes.
 */
import { readFileSync } from 'fs';
import {
  STAMP_MIN_ARM, STAMP_MIN_CELL, STAMP_PACKS, buildCandidateStamp,
  buildPacks, candidateStampsHealth, candidateStampsOn, stampCandidate,
  stampDirection, stampMtf, stampSession,
} from '../server/services/candidate-stamps';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { if (cond) pass++; else { fail++; console.error(`FAIL: ${name}`); } };

ok('floors 30/50', STAMP_MIN_CELL === 30 && STAMP_MIN_ARM === 50);
ok('11 packs incl asian_shadow + volume_profile_shapes + blueprint', STAMP_PACKS.length === 11 && STAMP_PACKS.includes('asian_shadow'));
ok('kill switch default on', candidateStampsOn() === (process.env.CANDIDATE_STAMPS !== 'off'));
ok('health floors', candidateStampsHealth().floors.arm === 50);
ok('direction norm', stampDirection('BUY') === 'long' && stampDirection('hypothetical_short') === 'short' && stampDirection(null) === 'unknown');
ok('session canonical clock', stampSession(9) === 'london' && stampSession(15) === 'new_york' && stampSession(3) === 'asian' && stampSession(22) === 'late_ny');
ok('session hour wins over legacy label', stampSession(22, 'Asian') === 'late_ny' && stampSession(3, 'pre_london') === 'asian');
ok('mtf aligned flag', stampMtf({ htf_aligned: true }) === 'aligned');
ok('mtf disagreed flag', stampMtf({ htf_aligned: false }) === 'disagreed');
ok('mtf trends', stampMtf({ h1_trend: 'up', h4_trend: 'down' }) === 'disagreed');
ok('mtf missing honest', stampMtf({}) === 'missing' && stampMtf(null) === 'missing');

// Sample stamp readback: rich FX candidate, blocked by MTF gate.
const sample = buildCandidateStamp({
  userId: 1, lane: 'fx', symbol: 'GBP/USD', direction: 'SELL',
  strategy: 'M2', session: 'london', disposition: 'blocked',
  bindingGate: 'mtf_skip', entry: 1.27, stop: 1.275, target: 1.26,
  score: 91, verdict: 'reject',
  context: {
    h1_trend: 'down', h4_trend: 'up', regime: 'trend', setup_grade: 'B',
    vp_poc: 1.268, vp_position: 'above_value', vwap: 1.269,
    smcLabel: 'choch', sequenceScore: 3, dePair: 'H4->M15',
    asiaHigh: 1.274, asiaLow: 1.262,
  },
}, new Date('2026-12-28T10:00:00Z'));
ok('sample lane/symbol/dir', sample.lane === 'fx' && sample.symbol === 'GBPUSD' && sample.direction === 'short');
ok('sample mtf disagreed', sample.mtf === 'disagreed');
ok('sample disposition+gate', sample.disposition === 'blocked' && sample.bindingGate === 'mtf_skip');
ok('sample dedupe key', sample.dedupeKey === '1|fx|GBPUSD|short|2026-12-28|blocked|mtf_skip');
ok('sample packs known', sample.knownPacks.includes('ruler') && sample.knownPacks.includes('volume_delta')
  && sample.knownPacks.includes('vwap') && sample.knownPacks.includes('smc')
  && sample.knownPacks.includes('direction_entry') && sample.knownPacks.includes('london_macro'));
ok('gamma never invented', sample.packs.lvn_gamma_tpo.gamma === 'unknown_no_dealer_gamma_feed'
  && !sample.knownPacks.includes('lvn_gamma_tpo'));
ok('gold unknown honest', sample.packs.gold_aplus.band === 'unknown' && !sample.knownPacks.includes('gold_aplus'));

// Empty context: everything unknown, nothing fabricated.
const bare = buildCandidateStamp({ userId: 1, lane: 'kalshi_perp', symbol: 'BTC', disposition: 'entered' });
ok('bare known packs blueprint only', bare.knownPacks.length === 1 && bare.knownPacks[0] === 'blueprint' && bare.mtf === 'missing' && bare.direction === 'unknown');
ok('bare binding gate none', bare.bindingGate === 'none');
const packs = buildPacks(null);
ok('null ctx packs unknown', packs.ruler.regime === 'unknown' && packs.vwap.vwap === null);

// Dedupe: same opportunity same day same gate = same key; entered differs.
const again = buildCandidateStamp({
  userId: 1, lane: 'fx', symbol: 'GBPUSD', direction: 'short',
  disposition: 'blocked', bindingGate: 'mtf_skip',
}, new Date('2026-12-28T15:00:00Z'));
ok('dedupe stable', again.dedupeKey === sample.dedupeKey);
const entered = buildCandidateStamp({
  userId: 1, lane: 'fx', symbol: 'GBPUSD', direction: 'short', disposition: 'entered',
}, new Date('2026-12-28T15:00:00Z'));
ok('entered separate cohort', entered.dedupeKey !== sample.dedupeKey);

// Fail-open: no user / kill switch resolves false, never throws.
ok('fail-open no user', await stampCandidate({ userId: 0, lane: 'fx', disposition: 'entered' }) === false);

// Wiring pins: every lane birth point calls the writer.
const pin = (path: string, needle: string) => readFileSync(path, 'utf8').includes(needle);
ok('wire guard-events', pin('server/services/guard-events.ts', "stampCandidate({"));
ok('wire fx-models', pin('server/services/fx-models.ts', "source: 'fx_shadow_decide'"));
ok('wire all-engine', pin('server/services/all-engine-strategies.ts', "source: 'all_engine_shadow'"));
ok('wire kalshi native', pin('server/services/kalshi-stock-shadow.ts', "source: 'kalshi_perp_shadow'"));
ok('wire crypto native', pin('server/services/crypto-shadow.ts', "source: 'crypto_shadow'"));
ok('route view', pin('server/routes.ts', "view || '') === 'candidate-stamps'"));
ok('health key', pin('server/routes.ts', 'candidateStamps: await'));
ok('panel rendered', pin('client/src/pages/guards-trails.tsx', '<CandidateStampsPanel lane={lane} />'));
ok('sw bumped v457', pin('client/public/sw.js', 'vedd-v460'));
// Safety pins: writer module touches no gate/live/auto/sizing flag.
const mod = readFileSync('server/services/candidate-stamps.ts', 'utf8');
ok('no live/auto flags', !/auto_trade|is_active|ENABLE_|liveGate|rescue.*88.*=/.test(mod));

console.log(`stamp-wiring-pregate: ${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
