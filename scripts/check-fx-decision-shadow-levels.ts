/**
 * FX decision-shadow level guard — verification checks (Dec 21, 2026).
 *
 * Run:  node --import tsx/esm scripts/check-fx-decision-shadow-levels.ts
 *
 * Root cause pinned here: the AI prompt asks for SL/TP as pip DISTANCES,
 * fx_decision_shadow consumers treat them as PRICES, and the writer
 * validated nothing — AUDUSD-style rows (entry 0.66, sl 15, tp 30) booked
 * fantasy R. The guard stamps such picked rows outcome='invalid_levels'
 * (kept, no R, no Win-Mind), both resolvers pre-pass the same stamp,
 * >48h non-pick calibration backlog stamps 'calibration', and null-symbol
 * status rows dedupe. No distance→price conversion anywhere.
 *
 *   A. Pure verdict: valid BUY/SELL triples pass; pip-distance triples,
 *      wrong-side, too-far SL/TP, missing/bad direction fail with reasons.
 *   B. Caps are exactly 5% (SL) / 15% (TP) of entry, boundaries inclusive.
 *   C. Kill switch FX_SHADOW_LEVEL_GUARD=off.
 *   D. Source pins: writer stamps + skips Win-Mind, both resolvers
 *      pre-pass, calibration backlog, null-symbol dedupe, SQL mirror caps.
 */
import { readFileSync } from 'node:fs';
import {
  fxShadowLevelsVerdict, fxShadowLevelGuardOn,
  FX_SHADOW_MAX_SL_FRACTION, FX_SHADOW_MAX_TP_FRACTION, FX_SHADOW_INVALID_LEVELS_SQL,
} from '../server/services/fx-decision-shadow';

let failures = 0;
let total = 0;
function check(name: string, cond: boolean, detail = ''): void {
  total++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!cond) failures++;
}

// A — pure verdict
{
  check('A1 valid BUY triple passes', fxShadowLevelsVerdict('BUY', 1.0850, 1.0820, 1.0910).valid);
  check('A2 valid SELL triple passes', fxShadowLevelsVerdict('SELL', 1.0850, 1.0880, 1.0790).valid);
  check('A3 valid USDJPY triple passes', fxShadowLevelsVerdict('BUY', 155.20, 154.90, 155.80).valid);
  check('A4 valid XAUUSD triple passes', fxShadowLevelsVerdict('SELL', 2650, 2665, 2620).valid);
  // The AUDUSD pip bug: distances stored where prices belong.
  const audBuy = fxShadowLevelsVerdict('BUY', 0.66, 15, 30);
  check('A5 AUDUSD pip-distance BUY is invalid', !audBuy.valid, audBuy.reason ?? '');
  const audSell = fxShadowLevelsVerdict('SELL', 0.66, 15, 30);
  check('A6 AUDUSD pip-distance SELL is invalid', !audSell.valid, audSell.reason ?? '');
  check('A7 wrong-side BUY (sl above entry) is invalid',
    fxShadowLevelsVerdict('BUY', 1.0850, 1.0880, 1.0910).reason === 'wrong_side');
  check('A8 wrong-side SELL (tp above entry) is invalid',
    fxShadowLevelsVerdict('SELL', 1.0850, 1.0880, 1.0910).reason === 'wrong_side');
  check('A9 sl == entry is invalid', !fxShadowLevelsVerdict('BUY', 1.0850, 1.0850, 1.0910).valid);
  check('A10 missing levels are invalid (missing_levels)',
    fxShadowLevelsVerdict('BUY', 1.0850, null, 1.0910).reason === 'missing_levels'
    && fxShadowLevelsVerdict('BUY', null, 1.0820, 1.0910).reason === 'missing_levels');
  check('A11 NaN / zero / negative levels are invalid',
    !fxShadowLevelsVerdict('BUY', NaN, 1.0820, 1.0910).valid
    && !fxShadowLevelsVerdict('BUY', 1.0850, 0, 1.0910).valid
    && !fxShadowLevelsVerdict('BUY', -1.0850, -1.09, -1.08).valid);
  check('A12 bad direction is invalid',
    fxShadowLevelsVerdict('NEUTRAL', 1.0850, 1.0820, 1.0910).reason === 'bad_direction'
    && fxShadowLevelsVerdict(null, 1.0850, 1.0820, 1.0910).reason === 'bad_direction');
  check('A13 direction is case-insensitive', fxShadowLevelsVerdict('buy', 1.0850, 1.0820, 1.0910).valid);
}

// B — distance caps
{
  check('B1 caps are 5% SL / 15% TP', FX_SHADOW_MAX_SL_FRACTION === 0.05 && FX_SHADOW_MAX_TP_FRACTION === 0.15);
  check('B2 SL exactly at 5% passes', fxShadowLevelsVerdict('BUY', 100, 95, 110).valid);
  check('B3 SL beyond 5% fails as sl_too_far', fxShadowLevelsVerdict('BUY', 100, 94.99, 110).reason === 'sl_too_far');
  check('B4 TP exactly at 15% passes', fxShadowLevelsVerdict('BUY', 100, 98, 115).valid);
  check('B5 TP beyond 15% fails as tp_too_far', fxShadowLevelsVerdict('BUY', 100, 98, 115.01).reason === 'tp_too_far');
  check('B6 SELL caps mirror', fxShadowLevelsVerdict('SELL', 100, 105, 85).valid
    && fxShadowLevelsVerdict('SELL', 100, 105.01, 90).reason === 'sl_too_far'
    && fxShadowLevelsVerdict('SELL', 100, 102, 84.99).reason === 'tp_too_far');
}

// C — kill switch
{
  const prev = process.env.FX_SHADOW_LEVEL_GUARD;
  delete process.env.FX_SHADOW_LEVEL_GUARD;
  check('C1 guard on by default', fxShadowLevelGuardOn() === true);
  process.env.FX_SHADOW_LEVEL_GUARD = 'off';
  check('C2 FX_SHADOW_LEVEL_GUARD=off disables the guard', fxShadowLevelGuardOn() === false);
  if (prev === undefined) delete process.env.FX_SHADOW_LEVEL_GUARD; else process.env.FX_SHADOW_LEVEL_GUARD = prev;
}

// D — source pins
{
  const lane = readFileSync(new URL('../server/services/fx-decision-shadow.ts', import.meta.url), 'utf8');
  const prop = readFileSync(new URL('../server/services/fx-prop-shadow.ts', import.meta.url), 'utf8');

  check('D1 writer stamps invalid_levels at insert (row kept, resolved, no R)',
    lane.includes("invalidLevels ? 'invalid_levels' : null") && lane.includes('invalid_levels_reason'));
  check('D2 writer skips Win-Mind stamp for invalid levels',
    lane.includes('if (id == null || !r.picked || invalidLevels) return;'));
  check('D3 missing levels keep the unpriced path (not invalid_levels)',
    lane.includes("verdict.reason !== 'missing_levels'"));
  check('D4 decision resolver pre-passes the stamp before pricing',
    lane.indexOf('await stampInvalidFxShadowLevels();') > -1
    && lane.indexOf('await stampInvalidFxShadowLevels();') < lane.indexOf("outcome = 'unpriced'"));
  check('D5 EA-bars resolver pre-passes the scoped stamp',
    prop.includes('stampInvalidFxShadowLevels({ userId, symbol })'));
  check('D6 both resolvers belt-check per row before pricing',
    lane.includes('fxShadowLevelsVerdict(r.direction, entry, sl, tp)')
    && prop.includes('fxShadowLevelsVerdict(r.direction, entry, sl, tp)'));
  check('D7 >48h non-pick backlog stamps calibration (no R)',
    lane.includes("outcome = 'calibration'") && lane.includes('NOT picked') && lane.includes("interval '48 hours'"));
  check('D8 null-symbol status rows dedupe on lane+mode+ai_status',
    lane.includes('|status|${r.mode}|${r.aiStatus'));
  check('D9 SQL mirror carries the same caps and side checks',
    FX_SHADOW_INVALID_LEVELS_SQL.includes('entry * 0.05')
    && FX_SHADOW_INVALID_LEVELS_SQL.includes('entry * 0.15')
    && FX_SHADOW_INVALID_LEVELS_SQL.includes('sl < entry AND entry < tp')
    && FX_SHADOW_INVALID_LEVELS_SQL.includes('tp < entry AND entry < sl'));
  check('D10 bulk stamp only touches open picked rows and nulls R',
    lane.includes("outcome = 'invalid_levels', r_multiple = NULL")
    && lane.includes('resolved_at IS NULL AND picked'));
  check('D11 kill switch gates writer + bulk stamp',
    lane.includes("process.env.FX_SHADOW_LEVEL_GUARD !== 'off'")
    && lane.includes('if (!fxShadowLevelGuardOn()) return 0;'));
  check('D12 guard never rewrites levels (no entry/sl/tp mutation in writer)',
    !lane.includes('r.entry =') && !lane.includes('r.sl =') && !lane.includes('r.tp ='));
}

console.log(`\n${total - failures}/${total} checks passed`);
if (failures) process.exit(1);
