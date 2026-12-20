// Polymarket shadow lane pins (Dec 19): entry selection mirrors the
// paper engine, TP/SL/time/resolution exits, binary R math, Gamma parse,
// and the wiring that makes closes grade exactly once (deduped brain
// outcome + Win-Mind polyshadow join + shadow_ledger arm + paper-book
// status + boot start independent of ENABLE_POLYMARKET).
import { readFileSync } from 'fs';
import {
  selectShadowCandidate, shadowExitVerdict, shadowReturnPct, shadowTpSl,
  parseGammaMarketState, polymarketShadowEnabled, POLYMARKET_SHADOW_STRATEGY,
} from '../server/services/polymarket-shadow';
import type { PolymarketMarket } from '../server/services/polymarket';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { cond ? pass++ : (fail++, console.error('FAIL', name)); };
const now = Date.now();
const mkt = (over: Partial<PolymarketMarket>): PolymarketMarket => ({
  id: 'm1', question: 'Will BTC be above $100k?', yesProbability: 55, noProbability: 45,
  volume: 10000, endDate: new Date(now + 24 * 3_600_000).toISOString(), closed: false,
  direction: 'bullish', outcomes: ['Yes', 'No'], ...over,
});

// ── entry selection ──
let pick = selectShadowCandidate({ markets: [mkt({})], score: 75, openKeys: new Set(), nowMs: now });
ok('bullish extreme opens BUY YES', pick.candidate?.side === 'BUY' && pick.candidate?.entryProb === 55);
pick = selectShadowCandidate({ markets: [mkt({ direction: 'bearish', question: 'Will BTC fall below $90k?' })], score: 25, openKeys: new Set(), nowMs: now });
ok('bearish extreme opens SELL-side YES', pick.candidate?.side === 'SELL');
pick = selectShadowCandidate({ markets: [mkt({})], score: 55, openKeys: new Set(), nowMs: now });
ok('neutral sentiment no entry', pick.candidate === null && /neutral/i.test(pick.reason));
pick = selectShadowCandidate({ markets: [mkt({})], score: 65, openKeys: new Set(), nowMs: now, relax: 10 });
ok('starvation relax lowers bar', pick.candidate !== null);
pick = selectShadowCandidate({
  markets: [mkt({})], score: 80, nowMs: now,
  openKeys: new Set([`m1|YES|${POLYMARKET_SHADOW_STRATEGY}`]),
});
ok('one-open dedupe blocks clone', pick.candidate === null);
pick = selectShadowCandidate({ markets: [mkt({ yesProbability: 97 })], score: 80, openKeys: new Set(), nowMs: now });
ok('extreme prob skipped', pick.candidate === null);
pick = selectShadowCandidate({ markets: [mkt({ endDate: new Date(now + 3_600_000).toISOString() })], score: 80, openKeys: new Set(), nowMs: now });
ok('closing <2h skipped', pick.candidate === null);
pick = selectShadowCandidate({
  markets: [mkt({ id: 'low', volume: 600 }), mkt({ id: 'high', volume: 50000 })],
  score: 80, openKeys: new Set(), nowMs: now,
});
ok('highest volume wins', pick.candidate?.market.id === 'high');
pick = selectShadowCandidate({ markets: [mkt({ direction: 'bearish' })], score: 80, openKeys: new Set(), nowMs: now });
ok('direction must match side', pick.candidate === null);

// ── TP/SL geometry + R math ──
const { tpProb, slProb } = shadowTpSl(55, 15, 12);
ok('tp/sl points', tpProb === 70 && slProb === 43);
ok('tp clamped', shadowTpSl(90, 15, 12).tpProb === 97);
ok('sl clamped', shadowTpSl(10, 15, 12).slProb === 3);
ok('return pct win', Math.abs(shadowReturnPct(50, 75) - 50) < 1e-9);
ok('return pct resolution loss', shadowReturnPct(50, 0) === -100);
ok('return pct resolution win', shadowReturnPct(25, 100) === 300);

// ── exits ──
const row = {
  tp_prob: 70, sl_prob: 43,
  opened_at: new Date(now - 3_600_000).toISOString(),
  end_date: new Date(now + 24 * 3_600_000).toISOString(),
};
ok('tp exit', shadowExitVerdict({ row, currentProb: 71, marketClosed: false, nowMs: now }).reason === 'take_profit');
ok('sl exit', shadowExitVerdict({ row, currentProb: 42, marketClosed: false, nowMs: now }).reason === 'stop_loss');
ok('hold inside band', shadowExitVerdict({ row, currentProb: 55, marketClosed: false, nowMs: now }).exit === false);
ok('resolution beats tp, snaps 100',
  shadowExitVerdict({ row, currentProb: 99.6, marketClosed: true, nowMs: now }).reason === 'resolution'
  && shadowExitVerdict({ row, currentProb: 99.6, marketClosed: true, nowMs: now }).exitProb === 100);
ok('resolution snaps 0', shadowExitVerdict({ row, currentProb: 0.4, marketClosed: true, nowMs: now }).exitProb === 0);
const oldRow = { ...row, opened_at: new Date(now - 49 * 3_600_000).toISOString() };
ok('time limit exit at observed price',
  shadowExitVerdict({ row: oldRow, currentProb: 58, marketClosed: false, nowMs: now }).reason === 'time_limit');
ok('time limit no price keeps trying before end+24h',
  shadowExitVerdict({ row: oldRow, currentProb: null, marketClosed: false, nowMs: now }).exit === false);
const deadRow = { ...oldRow, end_date: new Date(now - 25 * 3_600_000).toISOString() };
const dead = shadowExitVerdict({ row: deadRow, currentProb: null, marketClosed: false, nowMs: now });
ok('vanished market expires excluded, no invented price',
  dead.reason === 'expired_unresolved' && dead.exitProb === null && dead.excludeFromStats === true);

// ── Gamma parse ──
const g = parseGammaMarketState({ outcomePrices: '["0.625","0.375"]', closed: false, endDate: '2026-12-25T00:00:00Z' });
ok('gamma parse prob', g.yesProb === 62.5 && g.closed === false);
ok('gamma parse junk', parseGammaMarketState({ outcomePrices: 'nope' }).yesProb === null);

// ── kill switch ──
ok('enabled by default', polymarketShadowEnabled() === (process.env.POLYMARKET_SHADOW_LANE !== 'off'));

// ── wiring pins ──
const read = (f: string) => readFileSync(f, 'utf8');
const shadow = read('server/services/polymarket-shadow.ts');
ok('no order path / no keys / no ENABLE flip in lane',
  !/placeClobOrder|sellClobPosition|privateKey|ENABLE_POLYMARKET\s*=|setPolymarketLiveMode/.test(shadow));
ok('one-open unique index', shadow.includes("polymarket_shadow_trades_open_uniq")
  && shadow.includes("WHERE status='open'"));
ok('deduped brain outcome stamp', shadow.includes('ON CONFLICT (shadow_trade_id)'));
ok('win-mind polyshadow stamp', shadow.includes('polyshadow:${row.id}') || shadow.includes('`polyshadow:'));
ok('brain tables shadow_trade_id unique',
  read('server/services/polymarket-brain.ts').includes('polymarket_brain_outcomes_shadow_uniq'));
ok('win-mind R join polyshadow', read('server/services/win-mind.ts').includes("'polyshadow:' || t.id::text"));
ok('shadow_ledger arm', read('server/services/shadow-ledger.ts').includes("'polymarket_shadow', 'polymarket'")
  && read('server/services/shadow-ledger.ts').includes('ensurePolymarketShadowTables'));
ok('brain monitor shadow source', read('server/services/brain-self-teaching.ts').includes('polymarket_shadow_trades'));
ok('paper-book shadow status', read('server/routes.ts').includes('getPolymarketShadowStatus'));
ok('boot start independent', read('server/index.ts').includes('startPolymarketShadow()'));
ok('sw v411', read('client/public/sw.js').includes('vedd-v411'));

console.log(`check-polymarket-shadow ${pass}/${pass + fail}`);
if (fail) process.exit(1);
