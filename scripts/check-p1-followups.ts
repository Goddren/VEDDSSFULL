/**
 * #196 P1 follow-ups verification — sports matching, DeFi shadow/cursor,
 * Sol exit timer/cost floor, DX/MT5 brain writer, prediction resolver.
 * Run: node --import tsx/esm scripts/check-p1-followups.ts
 * Pure helpers + source pins; no network, no DB writes, no live paths.
 */
import { readFileSync } from 'node:fs';
import {
  matchKalshiGameDiag, fixtureMatchesKalshiGame, fixtureLeagueOk,
  type KalshiGame, type BookGame,
} from '../server/services/kalshi-sports-shadow';
import { predictionExpired, btcPredictionR } from '../server/services/prediction-grades';
import { fxRealisedRR, fxPlannedRR, strategyFromNotes } from '../server/services/fx-brain-writer';
import { learnedExitStep, solCostFloorOk } from '../server/services/sol-learned-rules';

let failures = 0; let total = 0;
function check(name: string, cond: boolean, detail = ''): void {
  total++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!cond) failures++;
}
const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

// ── Sports ──
const game: KalshiGame = {
  eventTicker: 'KXNFLGAME-1', seriesTicker: 'KXNFLGAME', league: 'NFL',
  closeTime: new Date(Date.now() + 24 * 3600_000).toISOString(),
  sides: [
    { ticker: 'A', teamLabel: 'Kansas City', yesBid: 55, yesAsk: 57, lastPrice: 56, volume: 1 },
    { ticker: 'B', teamLabel: 'Buffalo', yesBid: 43, yesAsk: 45, lastPrice: 44, volume: 1 },
  ],
};
const bg: BookGame = {
  source: 'oddspapi', league: 'NFL', bookmaker: 'pinnacle',
  commenceTime: new Date(Date.now() + 20 * 3600_000).toISOString(),
  sides: [{ team: 'Kansas City Chiefs', priceDec: 1.8 }, { team: 'Buffalo Bills', priceDec: 2.1 }],
};
check('sports diag matched', matchKalshiGameDiag(game, [bg]).reason === 'matched');
check('sports diag ambiguous', matchKalshiGameDiag(game, [bg, { ...bg, bookmaker: 'dk' }]).reason === 'ambiguous');
check('sports diag no candidate', matchKalshiGameDiag(game, []).reason === 'no_candidate');
const fxOk = { participant1Name: 'Kansas City Chiefs', participant2Name: 'Buffalo Bills', startTime: bg.commenceTime, tournamentName: 'NFL' };
check('fixture team pre-filter accepts both-team match', fixtureMatchesKalshiGame(fxOk, [game]) === game);
check('fixture pre-filter rejects other league teams', fixtureMatchesKalshiGame(
  { participant1Name: 'Real Madrid', participant2Name: 'Barcelona', startTime: bg.commenceTime }, [game]) === null);
check('fixture league token rejects NBA fixture in NFL lane', !fixtureLeagueOk({ tournamentName: 'NBA' }, 'NFL'));
check('fixture league token accepts NFL', fixtureLeagueOk({ tournamentName: 'NFL' }, 'NFL'));
check('fixture league unknown name passes to team filter', fixtureLeagueOk({}, 'NFL'));
const sportsSrc = src('server/services/kalshi-sports-shadow.ts');
check('sports catalog never caches empty + TTL', sportsSrc.includes('names.size > 0') && sportsSrc.includes('CATALOG_TTL_MS'));
check('sports per-league budget', sportsSrc.includes('ODDSPAPI_PER_LEAGUE_CAP') && sportsSrc.includes('globalOddsLeft'));
check('sports cycle reasons persisted', sportsSrc.includes('kalshi_sports_shadow_cycles') && sportsSrc.includes('persistSportsCycle'));
check('sports no order path', !/placeOrder|createOrder/.test(sportsSrc));

// ── DeFi ──
const scanner = src('server/services/cryptocom-scanner.ts');
check('defi cursor persisted', scanner.includes("saveRuntimeStateAsync('crypto_scan_cursor'") && scanner.includes("getRuntimeStateStrict('crypto_scan_cursor'"));
check('defi shadow before entry loop', scanner.indexOf('Shadow lane runs BEFORE') < scanner.indexOf('for (const symbol of symbols)'));
check('defi drain exported', scanner.includes('drainCryptoBackgroundWork'));
check('crypto-cron drains before exit', src('server/crypto-cron.ts').includes('drainCryptoBackgroundWork(120_000)'));
const cryptoShadow = src('server/services/crypto-shadow.ts');
check('defi plan-starvation fallback', cryptoShadow.includes('plan_starved_fallback') && cryptoShadow.includes('CRYPTO_PLAN_STALL_FALLBACK'));
check('defi winmind stamp awaited', cryptoShadow.includes('await stampWinMind'));
check('winmind stamp returns promise', src('server/services/win-mind.ts').includes('stampWinMind(s: WinMindStamp): Promise<void>'));

// ── Sol ──
check('sol cost floor blocks 5% stop vs 1.82% cost', !solCostFloorOk(5, 1.82));
check('sol cost floor allows 15% stop vs 1.82% cost', solCostFloorOk(15, 1.82));
check('sol cost floor passes unknown cost', solCostFloorOk(5, null));
const be = learnedExitStep(
  { entryPrice: 100, peakPrice: 110, breakevenActive: true, costPct: 2 }, 101.5);
check('sol breakeven floor includes cost buffer', be.action === 'exit' && be.reason === 'breakeven');
const beHold = learnedExitStep(
  { entryPrice: 100, peakPrice: 110, breakevenActive: true, costPct: 2 }, 103);
check('sol breakeven holds above cost floor', beHold.action === 'hold');
const solSrc = src('server/services/sol-engine.ts');
check('sol exit timer independent', solSrc.includes('startSolExitTimer') && solSrc.includes('runSolExitMonitors'));
check('sol exit state persisted', solSrc.includes('peakPrice: pos.peakPrice') && solSrc.includes('partialGainPct: pos.partialGainPct'));
check('sol avgR divisor uses slPct', solSrc.includes('rec.medianNet / Math.max(1, pos.slPct'));

// ── DX/MT5 brain writer ──
check('fx realised RR long win', fxRealisedRR({ entry: 100, exit: 110, stopLoss: 95, direction: 'BUY', result: 'WIN' }) === 2);
check('fx realised RR sell loss signed', fxRealisedRR({ entry: 100, exit: 105, stopLoss: 95, direction: 'SELL', result: 'LOSS' }) === -1);
check('fx realised RR null without stop', fxRealisedRR({ entry: 100, exit: 110, stopLoss: null, direction: 'BUY', result: 'WIN' }) === null);
check('fx planned RR', fxPlannedRR(100, 95, 115) === 3);
check('strategy from notes', strategyFromNotes('auto strategy:orb_breakout x', 'mt5_ea') === 'orb_breakout');
check('strategy falls back to source', strategyFromNotes('EA closed trade', 'mt5_ea') === 'mt5_ea');
check('dx sync writes brain', src('server/services/dxtrade-sync.ts').includes('recordFxBrainClose'));
check('mt5 route writes brain', src('server/routes.ts').includes("source: 'mt5_ea'"));
check('brain backfill loop wired', src('server/index.ts').includes('startFxBrainWriterLoop'));

// ── Prediction resolver ──
const now = Date.now();
check('btc grade expires past grace', predictionExpired('btc5min', now - 31 * 60_000, now - 40 * 60_000, now));
check('btc grade inside grace resolves', !predictionExpired('btc5min', now - 10 * 60_000, now - 15 * 60_000, now));
check('sports grade week to settle', !predictionExpired('sports_edge', null, now - 3 * 24 * 3600_000, now)
  && predictionExpired('sports_edge', null, now - 8 * 24 * 3600_000, now));
check('btc R math intact', btcPredictionR('BUY', 100000, 100100) === 1);
check('prediction background loop wired', src('server/index.ts').includes('startPredictionGradeResolver')
  && src('server/services/prediction-grades.ts').includes('DISTINCT user_id'));

// ── Safety pins ──
check('pool untouched by this PR', !src('server/services/fx-brain-writer.ts').includes('aiEngineBudget'));
check('no auto-switch flips in new writer', !/autoExecute\s*=\s*true|liveTradeEnabled\s*=\s*true/.test(src('server/services/fx-brain-writer.ts')));

console.log(`\n${total - failures}/${total} passed`);
if (failures) process.exit(1);
