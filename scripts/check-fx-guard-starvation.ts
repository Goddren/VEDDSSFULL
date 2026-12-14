/**
 * FX guard starvation — verification checks.
 * Run: node --import tsx/esm scripts/check-fx-guard-starvation.ts
 * Pure logic only; no DB. Wiring pinned by source checks.
 */
import { readFileSync } from 'fs';
import { classifyMtfWhy, fxGuardExploreDecision, validPaperPlan } from '../server/services/fx-guard-explore';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => {
  if (cond) { pass++; } else { fail++; console.error(`FAIL: ${name}`); }
};

// Classification: opposed earned/specific, neutral+missing generic
ok('opposed specific', classifyMtfWhy('opposed') === 'specific');
ok('neutral generic', classifyMtfWhy('neutral') === 'generic');
ok('missing generic', classifyMtfWhy('data missing') === 'generic');

// Decision matrix
ok('generic explores paper', fxGuardExploreDecision({ cls: 'generic', starved: false, hashPicked: false }).explore);
ok('specific not starved blocked', !fxGuardExploreDecision({ cls: 'specific', starved: false, hashPicked: true }).explore);
ok('specific starved unpicked blocked', !fxGuardExploreDecision({ cls: 'specific', starved: true, hashPicked: false }).explore);
ok('specific starved picked explores', fxGuardExploreDecision({ cls: 'specific', starved: true, hashPicked: true }).explore);
process.env.FX_GUARD_EXPLORE = 'off';
ok('kill switch blocks generic', !fxGuardExploreDecision({ cls: 'generic', starved: true, hashPicked: true }).explore);
delete process.env.FX_GUARD_EXPLORE;

// Plan validity mirrors recordBlockedTrade geometry
ok('buy plan valid', validPaperPlan('BUY', 1.1, 1.09, 1.12));
ok('sell plan valid', validPaperPlan('SELL', 1.1, 1.11, 1.08));
ok('buy sl wrong side invalid', !validPaperPlan('BUY', 1.1, 1.11, 1.12));
ok('zero entry invalid', !validPaperPlan('BUY', 0, 1.09, 1.12));

// Wiring pins: paper mirror only, live returns preserved, audit kinds
const engine = readFileSync(new URL('../server/services/live-trading-engine.ts', import.meta.url), 'utf8');
const explore = readFileSync(new URL('../server/services/fx-guard-explore.ts', import.meta.url), 'utf8');
ok('mtf wired generic/specific', engine.includes("guard: 'mtf_skip', cls: classifyMtfWhy(_why)"));
ok('chase wired specific', engine.includes("guard: 'chase_skip', cls: 'specific'"));
ok('range wired specific', engine.includes("guard: 'range_day_skip', cls: 'specific'"));
ok('h4 wired specific x2', (engine.match(/guard: 'h4_filter_skip', cls: 'specific'/g) || []).length === 2);
ok('explore inserts paper only', explore.includes('INSERT INTO fx_paper_trades') && !/INSERT INTO (mt5|tradelocker|dxtrade)/i.test(explore));
ok('explore source tagged', explore.includes('fx_guard_explore:'));
ok('daily cap enforced', explore.includes('fxGuardExploreDailyCap()'));
ok('one open per symbol', explore.includes('open_symbol'));
ok('audit warn+explore kinds', explore.includes("'fx_guard_warn'") && explore.includes("'fx_guard_explore'"));
ok('kill switch present', explore.includes("FX_GUARD_EXPLORE !== 'off'"));
ok('no live flag flips', !/auto_trade_enabled|enable_auto_execution|is_enabled\s*=\s*true/.test(explore));

console.log(`check-fx-guard-starvation: ${pass}/${pass + fail}`);
if (fail) process.exit(1);
