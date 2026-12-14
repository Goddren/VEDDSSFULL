/**
 * FX brain shadow + Win-Mind active + perp loss cap + monitor sources
 * + Polymarket standalone page — verification checks (Dec 14).
 * Run: node --import tsx/esm scripts/check-fx-brain-winmind.ts
 * Pure logic + source wiring pins; no DB, no orders.
 */
import { readFileSync } from 'fs';
import {
  winMindActiveOn, spreadCapBlocks, regimeShadowBlocks, confluenceSizeMultiplier,
  perpCostFloorSlPct, perpEffectiveSlPct, perpNetTargetPct, perpDedupeVerdict,
  trailProtectFloorPct, winMindVerdict, classifyRegime, strategyFamily,
} from '../server/services/win-mind';
import { shouldShadowFxBlock, FX_SHADOW_RULES } from '../server/services/brain-shadow';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => {
  if (cond) { pass++; } else { fail++; console.error(`FAIL: ${name}`); }
};
const src = (f: string) => readFileSync(f, 'utf8');

// A. FX typed shadow rules — every block rule shadows, no string match
for (const r of ['session_block', 'hour_block', 'direction_bias', 'news_block', 'loss_cooldown', 'atr_filter', 'fx_brain_gate']) {
  ok(`rule ${r} shadows`, shouldShadowFxBlock(r, true));
}
ok('disabled toggle no shadow', !shouldShadowFxBlock('session_block', false));
ok('unknown rule no shadow', !shouldShadowFxBlock('direction_caution', true));
ok('null rule no shadow', !shouldShadowFxBlock(null, true));
ok('7 rules pinned', FX_SHADOW_RULES.size === 7);
const engine = src('server/services/live-trading-engine.ts');
ok('no session-string shadow wiring', !engine.includes("includes(' session only ')"));
ok('typed rule on enforcement result', engine.includes("rule?: FxBrainBlockRule"));
for (const r of ['session_block', 'hour_block', 'direction_bias', 'news_block', 'loss_cooldown', 'atr_filter']) {
  ok(`engine returns rule ${r}`, engine.includes(`rule: '${r}'`));
}
ok('fx-brain gate shadows', engine.includes("source: 'fx_brain_gate'") && engine.includes("rule: 'fx_brain_gate'"));
ok('pre+post hooks typed', (engine.match(/shouldShadowFxBlock\(/g) || []).length >= 2);
ok('fx paper stamped', engine.includes('fxpaper:${_newPaperTradeId}'));

// B. Perp cost floor / net target / loss cap math (24bps round trip)
ok('cost floor 6x24bps = 1.44%', Math.abs(perpCostFloorSlPct(24) - 1.44) < 1e-9);
ok('old 0.8 stop widened to floor', perpEffectiveSlPct(0.8, 24, 4) === 1.44);
ok('wide ATR stop untouched', perpEffectiveSlPct(2.5, 24, 4) === 2.5);
ok('floor capped at SL_HI', perpEffectiveSlPct(0.8, 24, 1.2) === 1.2);
const stopNetR = -(perpEffectiveSlPct(0.8, 24, 4) + 0.24) / perpEffectiveSlPct(0.8, 24, 4);
ok(`stop-out caps ~-1.17R (got ${stopNetR.toFixed(2)})`, stopNetR > -1.2 && stopNetR < -1.1);
ok('net 2R target covers cost', Math.abs(perpNetTargetPct(1.44, 24, 2) - 3.12) < 1e-9);
const targetNetR = (perpNetTargetPct(1.44, 24, 2) - 0.24) / 1.44;
ok('target nets exactly 2R', Math.abs(targetNetR - 2) < 1e-9);
ok('R3 wider stop keeps net 2R', Math.abs((perpNetTargetPct(2.16, 24, 2) - 0.24) / 2.16 - 2) < 1e-9);

// C. Dedupe / opposing
const open = [{ underlying: 'AAPL', direction: 'long' }, { underlying: 'NVDA', direction: 'short' }];
ok('duplicate same underlying+dir', perpDedupeVerdict(open, 'AAPL', 'long') === 'duplicate');
ok('opposing blocked', perpDedupeVerdict(open, 'AAPL', 'short') === 'opposing');
ok('fresh underlying passes', perpDedupeVerdict(open, 'TSLA', 'long') === null);
ok('case-insensitive', perpDedupeVerdict(open, 'aapl', 'LONG') === 'duplicate');

// D. Trail protect
ok('no floor before +1R', trailProtectFloorPct(1.0, 1.44, 24) === null);
ok('floor at breakeven+cost after +1R', trailProtectFloorPct(1.5, 1.44, 24) === 0.24);

// E. Win-Mind active shadow
ok('active by default', winMindActiveOn());
ok('spread cap blocks wide', spreadCapBlocks({ spreadBps: 60, slPct: 1.44, targetR: 2 }));
ok('spread cap passes clean', !spreadCapBlocks({ spreadBps: 10, slPct: 1.44, targetR: 2 }));
ok('regime skip momentum in range', regimeShadowBlocks('momentum', 'range'));
ok('regime pass momentum in trend', !regimeShadowBlocks('momentum', 'trend'));
ok('confluence sizing ladder', confluenceSizeMultiplier(4) === 1.25 && confluenceSizeMultiplier(3) === 1
  && confluenceSizeMultiplier(2) === 0.75 && confluenceSizeMultiplier(1) === 0.5);
ok('verdict street words', winMindVerdict({ confluence: 4, regimeWouldBlock: false, spreadFlag: false, blocked: false }).includes('stacked'));
ok('regime classify sane', classifyRegime({ h1Trend: 'BULLISH', h4Trend: 'BULLISH', atrPct: 1 }) === 'trend');
ok('family sane', strategyFamily('momentum_breakout') === 'momentum');
process.env.WIN_MIND_ACTIVE = 'off';
ok('kill switch off', !winMindActiveOn() && confluenceSizeMultiplier(4) === 1
  && !spreadCapBlocks({ spreadBps: 60, slPct: 1.44, targetR: 2 }));
delete process.env.WIN_MIND_ACTIVE;

// F. Monitor real sources wiring
const monitor = src('server/services/brain-self-teaching.ts');
ok('crypto reads paper book', monitor.includes('crypto_paper_trades') && monitor.includes("coalesce(source,'') <> 'paper'"));
ok('fx reads decision shadow unacted', monitor.includes('fx_decision_shadow') && monitor.includes('NOT acted'));
ok('fx reads outcomes+paper', monitor.includes('fx_brain_outcomes') && monitor.includes('fx_paper_trades'));
ok('polymarket tables ensured', monitor.includes('ensurePolymarketBrainTables'));
ok('polymarket honest not-wired', monitor.includes('Not wired yet'));
ok('grades today+total', monitor.includes('gradesTotal'));
ok('winMind embedded per lane', monitor.includes('winMind: winMindByLane[lane]'));
ok('trades learned persisted fallback', monitor.includes('readTradesLearned') && monitor.includes("data', 'brains'"));
const wm = src('server/services/win-mind.ts');
ok('monitor report exported', wm.includes('getWinMindMonitorReport'));
ok('lane R joins all books', wm.includes('fxds:') && wm.includes('crypto:') && wm.includes('cryptoshadow:'));

// G. Stamps flow on fx/crypto/polymarket
ok('decision shadow stamped', src('server/services/fx-decision-shadow.ts').includes('fxds:${id}'));
ok('crypto paper stamped', src('server/services/crypto-paper.ts').includes('crypto:${rows[0].id}'));
ok('crypto shadow stamped', src('server/services/crypto-shadow.ts').includes('cryptoshadow:${id}'));
ok('polymarket outcome stamped', src('server/services/polymarket-brain.ts').includes('polyoutcome:${id}'));
ok('sol shadow sizing applied', src('server/services/sol-engine.ts').includes('winMindActiveOn() && mult !== 1'));

// H. Perp wiring
const perp = src('server/services/kalshi-stock-shadow.ts');
ok('cost floor wired', perp.includes('perpEffectiveSlPct(slPctRaw, costBps, SL_HI())'));
ok('old dead 3x floor gone', !perp.includes('slPct < 3 * (costBps / 100)'));
ok('dedupe wired', perp.includes('perpDedupeVerdict(open, mkt.underlying, sig.direction)'));
ok('winmind active gates wired', perp.includes('winmind_spread') && perp.includes('winmind_regime'));
ok('trail protect wired', perp.includes("'trail_protect'"));
ok('gross+net R stored', perp.includes('gross_r_multiple=$12'));
ok('confluence shadow sizing wired', perp.includes('confluenceSizeMultiplier(wm?.confluence)'));

// I. Cams honest FX
const cams = src('server/routes/cams-center.ts');
ok('cams reads decision book', cams.includes('fx-decision-shadow'));
ok('cams enabled state + last block', cams.includes('Brain shadow') && cams.includes('Last block shadowed'));
ok('cams no false empty claim', !cams.includes('none has been blocked yet'));

// J. Polymarket standalone page + venue links both ways
const page = src('client/src/pages/polymarket.tsx');
ok('poly page markets+book+monitor', page.includes('/api/polymarket/btc-live')
  && page.includes('/api/polymarket/paper-book') && page.includes('BrainMonitorPanel'));
ok('poly page venue selector', page.includes('VenueSelector current="polymarket"'));
ok('route registered', src('client/src/App.tsx').includes('path="/polymarket"'));
ok('venue selector points standalone', src('client/src/components/venue-selector.tsx').includes('href="/polymarket"'));
ok('kalshi venue link present', src('client/src/pages/kalshi.tsx').includes('VenueSelector current="kalshi"'));
ok('paper-book endpoint', src('server/routes.ts').includes('/api/polymarket/paper-book'));
ok('brain snapshot disk fallback', src('server/routes.ts').includes('Persisted fallback (Dec 14)'));

// K. Panel surfaces share source
const panel = src('client/src/components/brain-monitor-panel.tsx');
ok('panel winmind section', panel.includes('WinMindSection'));
ok('vault home summary line', panel.includes('l.winMind.summaryLine'));
ok('panel sources + trades learned', panel.includes('Books feeding this lane') && panel.includes('Trades learned'));

// ── Dead-section wiring (Dec 14): display-only sections now graded ─────────
import { btcPredictionR, sportsPickR, bracketContains } from '../server/services/prediction-grades';
ok('btc SELL 30% call grades positive when price falls', (btcPredictionR('SELL', 100000, 99900) ?? 0) > 0);
ok('btc BUY grades negative when price falls', (btcPredictionR('BUY', 100000, 99900) ?? 0) < 0);
ok('btc NEUTRAL not graded as trade', btcPredictionR('NEUTRAL', 100000, 99900) === null);
ok('sports win R from market price', sportsPickR(true, 40) === 1.5);
ok('sports loss R = -1', sportsPickR(false, 40) === -1);
ok('bracket contains price', bracketContains({ floorStrike: 99000, capStrike: 99250 }, 99100) === true);
ok('bracket misses price', bracketContains({ floorStrike: 99000, capStrike: 99250 }, 99500) === false);
const pg = src('server/services/prediction-grades.ts');
ok('prediction grades stamp Win-Mind', pg.includes("tradeRef: `pred:${id}`"));
ok('prediction grades kill switch', pg.includes("PREDICTION_GRADES !== 'off'"));
ok('bracket context feature exported', pg.includes('noteKalshiBracketContext') && pg.includes('bracket_consensus'));
ok('sports resolve vs final winner', pg.includes("game.status !== 'final'") && pg.includes('homeWon'));
const routes2 = src('server/routes.ts');
ok('btc5min endpoint records grade', routes2.includes("kind: 'btc5min'"));
ok('poly sentiment endpoint records grade', routes2.includes("kind: 'poly_btc_sentiment'"));
ok('kalshi bracket endpoint records grade', routes2.includes("kind: 'kalshi_btc_bracket'"));
ok('sports predictions record shadow edge grades', routes2.includes("kind: 'sports_edge'"));
ok('sports status honest STOPPED shadow note', routes2.includes('STOPPED = no paper/live orders'));
ok('sports wiring never starts engine', !routes2.includes('startSportsEngine(uid)') && pg.includes('no engine starts'));
ok('kalshi account $0 balance gate', routes2.includes('zero_balance_live_blocked_shadow_only'));
ok('prediction-grades summary endpoint', routes2.includes('/api/prediction-grades'));
const pe = src('client/src/pages/polymarket-engine.tsx');
ok('UI labels graded sections', pe.includes('graded vs outcome') && pe.includes('sentiment graded') && pe.includes('bracket = grade context'));
ok('UI shows $0 balance note + sports shadow note', pe.includes('balanceNote') && pe.includes('shadowNote'));
const sp = src('server/services/sports-predictor.ts');
ok('sports predictor exposes homeWon', sp.includes('homeWon:'));
const wm2 = src('server/services/win-mind.ts');
ok('win-mind polymarket R joins prediction grades', wm2.includes("'pred:' || t.id::text"));

console.log(`\ncheck-fx-brain-winmind: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
