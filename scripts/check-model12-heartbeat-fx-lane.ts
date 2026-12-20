/**
 * Model 1/2 heartbeat + FX session sub-lane checks (2026-12-20).
 *
 * Run: node --import tsx/esm scripts/check-model12-heartbeat-fx-lane.ts
 *
 * Chris: the Model 1/2 display never changed (cards count resolved
 * only, ~95% of decisions are NONE) and the shadow AI rode the
 * 'general' pool lane, fenced off the London/New York session money.
 * Fix pinned here:
 *   A. Lane choice: FX Model 1/2 -> capped 'fx-models' sub-lane,
 *      crypto stays 'general', kill switch restores 'general'.
 *   B. London: shadow may draw the session bucket under its own
 *      per-session cap; MT5/scan 'fx' lane is never blocked by it.
 *   C. Confirm hold: shadow stops while the bucket still holds the
 *      hold — confirmations own the tail.
 *   D. New York: separate per-session cap, daily cap binds across both.
 *   E. Outside sessions: surplus fence like general (no reserve eating).
 *   F. Legacy pool (session reserves off): protected threshold + daily cap.
 *   G. Heartbeat aggregate + panel line + replay stays 'general' (source pins).
 * Pool size/reserves/windows unchanged throughout.
 */
import { readFileSync } from 'node:fs';

delete process.env.AI_COST_DISCIPLINE;
delete process.env.AI_BUDGET_RESERVE;
delete process.env.AI_BUDGET_FX_RESERVE;
delete process.env.AI_POOL_SESSION_RESERVES;
delete process.env.AI_ENGINE_DAILY_BUDGET_CENTS;
delete process.env.FX_MODELS_SESSION_LANE;
delete process.env.FX_MODELS_SESSION_CAP_CENTS;
delete process.env.FX_MODELS_DAILY_CAP_CENTS;
delete process.env.FX_MODELS_CONFIRM_HOLD_CENTS;
process.env.AI_ENGINE_CONFIRM_EST_CENTS = '1'; // 1 unit = 1¢ for exact cap math

let failures = 0;
let passes = 0;
function check(name: string, cond: boolean, detail = ''): void {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (cond) passes++; else failures++;
}
const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
const today = new Date().toISOString().slice(0, 10);
const atUtc = (hhmm: string) => new Date(`${today}T${hhmm}:00.000Z`);

const budget = await import('../server/services/ai-engine-budget');

// ── A. Lane choice + cap defaults ───────────────────────────────────
{
  check('A1 FX Model 1/2 buys on fx-models sub-lane', budget.fxModelsAiLane('fx') === 'fx-models');
  check('A2 crypto Model 1/2 stays general (no FX session money)', budget.fxModelsAiLane('crypto') === 'general');
  process.env.FX_MODELS_SESSION_LANE = 'off';
  check('A3 kill switch restores general', budget.fxModelsAiLane('fx') === 'general');
  delete process.env.FX_MODELS_SESSION_LANE;
  check('A4 caps: 5¢/session, 10¢/day, 50¢ confirm hold',
    budget.fxModelsSessionCapCents() === 5
    && budget.fxModelsDailyCapCents() === 10
    && budget.fxModelsConfirmHoldCents() === 50);
  check('A5 pool unchanged: $3.50 = London $2.00 + New York $1.50',
    budget.engineAiBudgetCents() === 350
    && budget.engineAiBudgetLondonReserveCents() === 200
    && budget.engineAiBudgetNyReserveCents() === 150);
}

// ── B. London: bucket access under shadow cap, fx lane untouched ────
{
  const U = 980101;
  check('B1 fx-models allowed in London (was fenced as general)',
    (await budget.engineAiBudgetGate(U, 'fx-models', atUtc('09:00'))).allowed === true
    && !(await budget.engineAiBudgetGate(U, 'general', atUtc('09:00'))).allowed);
  budget.meterEngineAiConfirmation(U, 5, 'fx-models', atUtc('09:00')); // 5¢ = session cap
  const g = await budget.engineAiBudgetGate(U, 'fx-models', atUtc('10:00'));
  check('B2 per-session shadow cap binds', !g.allowed && g.blockedBy === 'fx-models-cap', JSON.stringify(g));
  check('B3 fx lane (confirmations/scan) still allowed past shadow cap',
    (await budget.engineAiBudgetGate(U, 'fx', atUtc('10:00'))).allowed === true);
  const p = budget.engineAiSpendToday(U, atUtc('10:00'));
  check('B4 bucket identity: London bucket drew the 5¢, 195¢ remains',
    p.londonFxCents === 5 && p.londonRemainingCents === 195
    && p.fxModelsCents === 5 && p.londonFxModelsCents === 5 && p.cents === 5,
    JSON.stringify({ london: p.londonFxCents, left: p.londonRemainingCents, models: p.fxModelsCents }));

  // D (same user): New York gets its own session cap, daily cap binds.
  check('D1 New York session cap is separate — shadow allowed again',
    (await budget.engineAiBudgetGate(U, 'fx-models', atUtc('14:00'))).allowed === true);
  budget.meterEngineAiConfirmation(U, 5, 'fx-models', atUtc('14:00')); // daily total 10¢
  const gNy = await budget.engineAiBudgetGate(U, 'fx-models', atUtc('15:00'));
  check('D2 daily shadow cap binds across sessions', !gNy.allowed && gNy.blockedBy === 'fx-models-cap');
  const pNy = budget.engineAiSpendToday(U, atUtc('15:00'));
  check('D3 NY bucket drew only the shadow 5¢, 145¢ remains for confirms',
    pNy.nyFxCents === 5 && pNy.nyRemainingCents === 145 && pNy.nyFxModelsCents === 5
    && (await budget.engineAiBudgetGate(U, 'fx', atUtc('15:00'))).allowed === true);
}

// ── C. Confirm hold: shadow never draws the bucket tail ─────────────
{
  const U = 980102;
  budget.meterEngineAiConfirmation(U, 160, 'fx', atUtc('09:00')); // London left 40¢ ≤ 50¢ hold
  const g = await budget.engineAiBudgetGate(U, 'fx-models', atUtc('10:00'));
  check('C1 shadow blocked by confirm hold at 40¢ bucket balance',
    !g.allowed && g.blockedBy === 'fx-models-hold', JSON.stringify(g));
  check('C2 fx lane still spends the tail', (await budget.engineAiBudgetGate(U, 'fx', atUtc('10:00'))).allowed === true);

  const U2 = 980103;
  budget.meterEngineAiConfirmation(U2, 149, 'fx', atUtc('09:00')); // left 51¢ > hold
  check('C3 shadow allowed while bucket holds more than the hold',
    (await budget.engineAiBudgetGate(U2, 'fx-models', atUtc('10:00'))).allowed === true);
}

// ── E. Outside sessions: surplus fence, no reserve eating ───────────
{
  const U = 980104;
  const gPre = await budget.engineAiBudgetGate(U, 'fx-models', atUtc('05:00'));
  check('E1 pre-London shadow fenced off reserves like general',
    !gPre.allowed && gPre.blockedBy === 'london-reserve', JSON.stringify(gPre));
  check('E2 post-New York shadow may spend released leftovers',
    (await budget.engineAiBudgetGate(U, 'fx-models', atUtc('19:00'))).allowed === true);
}

// ── F. Legacy pool: protected threshold + daily cap ─────────────────
{
  process.env.AI_POOL_SESSION_RESERVES = 'off';
  process.env.AI_POOL_WATCHDOG = 'off';
  const U = 980105;
  check('F1 legacy: fx-models allowed under protected threshold',
    (await budget.engineAiBudgetGate(U, 'fx-models', atUtc('09:00'))).allowed === true);
  budget.meterEngineAiConfirmation(U, 10, 'fx-models', atUtc('09:00')); // daily cap
  const g = await budget.engineAiBudgetGate(U, 'fx-models', atUtc('10:00'));
  check('F2 legacy: daily shadow cap binds', !g.allowed && g.blockedBy === 'fx-models-cap');
  const U2 = 980106;
  budget.meterEngineAiConfirmation(U2, 150, 'general', atUtc('09:00')); // cap 200 − FX reserve 50
  const g2 = await budget.engineAiBudgetGate(U2, 'fx-models', atUtc('10:00'));
  check('F3 legacy: shadow stops at cap − FX reserve (protected tier)',
    !g2.allowed && g2.blockedBy === 'fx-reserve', JSON.stringify(g2));
  delete process.env.AI_POOL_SESSION_RESERVES;
  delete process.env.AI_POOL_WATCHDOG;
}

// ── G. Heartbeat + wiring source pins ───────────────────────────────
{
  const fx = src('../server/services/fx-models.ts');
  const panel = src('../client/src/components/fx-models-panel.tsx');
  const replay = src('../server/services/fx-models-replay.ts');
  check('G1 heartbeat aggregate: last decision + today NONE/ideas + open + resolved today, own rows only',
    fx.includes('today_no_trade') && fx.includes('open_now') && fx.includes('resolved_today')
    && fx.includes("source='own'") && fx.includes('heartbeat'));
  check('G2 panel renders heartbeat line on the model cards',
    panel.includes('HeartbeatLine') && panel.includes('fx-model-heartbeat') && panel.includes('resolved today'));
  check('G3 live shadow passes fx-models lane; replay omits it (stays general)',
    fx.includes('aiLane: fxModelsAiLane(engine)') && !replay.includes('aiLane'));
  check('G4 crypto never claims the sub-lane at the call site',
    fx.includes("fxModelsAiLane(engine) === 'fx-models' ? 'fx-models' : 'general'"));
}

console.log(`\n${passes} passed, ${failures} failed`);
if (failures) process.exit(1);
