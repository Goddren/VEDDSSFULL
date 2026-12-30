/**
 * SMC confluence shadow pack — verification checks.
 * Run: node --import tsx/esm scripts/check-smc-confluence.ts
 * Pure logic + wiring pins; no DB.
 */
import { readFileSync } from 'fs';
import {
  SMC_MIN_ARM, SMC_MIN_CELL, SMC_STRATEGY, SMC_LANES,
  SMC_BASELINE_STRATEGIES, FVG_FILL_CLAIM_PCT, smcConfluenceOn,
  structureBreakLabel, isChoch, isBos, sweepQualityStamp,
  fvgFillStamp, fvgFillClaimVerdict, smcSequenceScore,
} from '../server/services/smc-confluence';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { if (cond) pass++; else { fail++; console.error(`FAIL: ${name}`); } };

ok('floors 30/50', SMC_MIN_CELL === 30 && SMC_MIN_ARM === 50);
ok('strategy name', SMC_STRATEGY === 'smc_confluence_sequence');
ok('kill switch default on', smcConfluenceOn() === (process.env.SMC_CONFLUENCE !== 'off'));
ok('all engines lanes', SMC_LANES.join(',') === 'kalshi_perp,crypto,fx,sol');
ok('baselines are existing 4 concepts', ['ict_fvg', 'ict_liquidity_sweep', 'ict_bos', 'ict_order_blocks']
  .every((s) => SMC_BASELINE_STRATEGIES.has(s)));
ok('fill claim 90 under test', FVG_FILL_CLAIM_PCT === 90);

// CHoCH vs BOS
ok('bos continuation up', structureBreakLabel({ priorTrend: 'up', breakDirection: 'BUY' }) === 'bos_continuation_up');
ok('bos continuation down', structureBreakLabel({ priorTrend: 'down', breakDirection: 'SELL' }) === 'bos_continuation_down');
ok('choch reversal up', structureBreakLabel({ priorTrend: 'down', breakDirection: 'long' }) === 'choch_reversal_up');
ok('choch reversal down', structureBreakLabel({ priorTrend: 'bullish', breakDirection: 'short' }) === 'choch_reversal_down');
ok('range trend label unknown', structureBreakLabel({ priorTrend: 'range', breakDirection: 'BUY' }) === 'unknown');
ok('missing trend unknown never guessed', structureBreakLabel({ breakDirection: 'BUY' }) === 'unknown');
ok('missing break unknown', structureBreakLabel({ priorTrend: 'up' }) === 'unknown');
ok('isChoch/isBos', isChoch('choch_reversal_up') && isBos('bos_continuation_down')
  && !isChoch('bos_continuation_up') && !isBos('unknown'));

// Long-wick sweep quality
const longWick = sweepQualityStamp({ side: 'high', open: 100, high: 110, low: 99, close: 101, level: 105, atr: 10 });
ok('long wick sweep high', longWick.quality === 'long_wick_sweep' && (longWick.wickToBody ?? 0) >= 2);
ok('long wick mirror low', sweepQualityStamp({ side: 'low', open: 100, high: 101, low: 90, close: 99, level: 95, atr: 10 }).quality === 'long_wick_sweep');
ok('body close through not sweep', sweepQualityStamp({ side: 'high', open: 100, high: 110, low: 99, close: 108, level: 105 }).quality === 'body_close_through_not_sweep');
ok('no poke no sweep', sweepQualityStamp({ side: 'high', open: 100, high: 104, low: 99, close: 101, level: 105 }).quality === 'no_sweep_poke');
ok('short wick weak sweep', sweepQualityStamp({ side: 'high', open: 100, high: 106, low: 99, close: 104, level: 105, atr: 10 }).quality === 'short_wick_sweep');
ok('wick atr stamped', longWick.wickAtr === 0.9);
ok('missing candle unknown', sweepQualityStamp({ side: 'high', open: 100 }).quality === 'unknown');
ok('bad side unknown', sweepQualityStamp({ side: 'mid', open: 1, high: 2, low: 1, close: 1 }).quality === 'unknown');

// FVG fill measurement + claim test
ok('bullish gap fully filled', (() => { const f = fvgFillStamp({ direction: 'bullish', gapLow: 100, gapHigh: 110, laterLow: 99 }); return f.fill === 'fvg_fully_filled' && f.fillPct === 100; })());
ok('bullish gap half filled', fvgFillStamp({ direction: 'up', gapLow: 100, gapHigh: 110, laterLow: 105 }).fill === 'fvg_half_filled');
ok('bullish gap unfilled', (() => { const f = fvgFillStamp({ direction: 'up', gapLow: 100, gapHigh: 110, laterLow: 112 }); return f.fill === 'fvg_unfilled' && f.fillPct === 0; })());
ok('bearish gap fully filled mirror', fvgFillStamp({ direction: 'bearish', gapLow: 100, gapHigh: 110, laterHigh: 111 }).fill === 'fvg_fully_filled');
ok('touched partial', fvgFillStamp({ direction: 'up', gapLow: 100, gapHigh: 110, laterLow: 108 }).fill === 'fvg_touched_partial');
ok('no later extreme unknown', fvgFillStamp({ direction: 'up', gapLow: 100, gapHigh: 110 }).fill === 'unknown');
ok('bad gap unknown', fvgFillStamp({ direction: 'up', gapLow: 110, gapHigh: 100, laterLow: 90 }).fill === 'unknown');
ok('claim untested under floor', fvgFillClaimVerdict(29, 29).includes('untested'));
ok('claim holds at floor', fvgFillClaimVerdict(30, 28).includes('holds'));
ok('claim fails measured', fvgFillClaimVerdict(40, 20).includes('does NOT hold'));

// Sequence score 0–4, order checked
ok('full sequence 4', (() => { const s = smcSequenceScore({ sweep: true, structureBreak: true, fvgRetest: true, obRetest: true, sweepAt: 1, structureAt: 2, retestAt: 3 }); return s.score === 4 && s.cohort === 'smc_full_sequence_4' && s.ordered === true; })());
ok('sequence 3', smcSequenceScore({ sweep: true, structureBreak: true, fvgRetest: true, obRetest: false }).cohort === 'smc_sequence_3');
ok('partial 2', smcSequenceScore({ sweep: true, structureBreak: false, fvgRetest: true, obRetest: false }).score === 2);
ok('single leg 1', smcSequenceScore({ sweep: false, structureBreak: true, fvgRetest: false, obRetest: false }).cohort === 'smc_single_leg_1');
ok('no legs 0', smcSequenceScore({ sweep: false, structureBreak: false, fvgRetest: false, obRetest: false }).cohort === 'smc_no_legs_0');
ok('out of order never sequence', (() => { const s = smcSequenceScore({ sweep: true, structureBreak: true, fvgRetest: true, obRetest: true, sweepAt: 3, structureAt: 2, retestAt: 1 }); return s.cohort === 'smc_out_of_order' && s.ordered === false && s.score === 4; })());
ok('missing leg unknown not absent', (() => { const s = smcSequenceScore({ sweep: true, structureBreak: true }); return s.score === null && s.cohort === 'unknown'; })());
ok('no timestamps ordered null', smcSequenceScore({ sweep: true, structureBreak: true, fvgRetest: false, obRetest: false }).ordered === null);

// Wiring pins
const routes = readFileSync('server/routes.ts', 'utf8');
ok('route view smc-confluence', routes.includes("view || '') === 'smc-confluence'"));
ok('health smcConfluence', routes.includes('smcConfluence: await'));
ok('guard-events auth gated', routes.includes('app.get("/api/engine/guard-events"') && routes.includes('Authentication required'));
const panel = readFileSync('client/src/components/engine-safeguards-panel.tsx', 'utf8');
ok('panel SmcConfluencePanel', panel.includes('SmcConfluencePanel') && panel.includes('smc-confluence-panel'));
ok('panel gaps only honest', panel.includes('already run in every lane'));
const page = readFileSync('client/src/pages/guards-trails.tsx', 'utf8');
ok('page mounts panel', page.includes('<SmcConfluencePanel lane={lane} />'));
const svc = readFileSync('server/services/smc-confluence.ts', 'utf8');
ok('kill switch SMC_CONFLUENCE', svc.includes("process.env.SMC_CONFLUENCE !== 'off'"));
ok('no live flip in svc', !/auto_trade|ENABLE_|is_active\s*=/.test(svc));
ok('all lanes read', svc.includes('kalshi_perp_shadow_trades') && svc.includes('crypto_shadow_trades')
  && svc.includes('fx_model_decisions') && svc.includes('fx_brain_outcomes'));
ok('stamp writer not wired honest', svc.includes('NOT wired into any'));
ok('trials per lane', svc.includes('laneFilter ? [laneFilter] : SMC_LANES'));
ok('no detector rebuilt', !svc.includes('strategy-signals'));
const sw = readFileSync('client/public/sw.js', 'utf8');
ok('sw v462', sw.includes('vedd-v462'));

console.log(`check-smc-confluence: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
