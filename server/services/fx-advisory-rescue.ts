// ── FX advisory rescue (Dec 17, 2026) ───────────────────────────────────────
// Counterfactual audit (read-only prod, Dec 17): AI-rejected prop setups
// deduped 45 trades, 57.8% win, +1.62R. Proposed score discriminated
// sharply: >=88 → 96.2% win, +3.45R (26); <88 → 5.3%, -0.87R (19).
// The binding gate was NOT the AI confidence threshold: 115/125 clean
// rejects carried smcVerdict=PASS, a hard veto in routes.ts that also
// killed the existing advisory override (proposed >=85, no BOS/CHOCH
// conflict) — the rescue Chris's code already intended was structurally
// dead whenever SMC said PASS. London Dec 17: ~36 clean verdicts, all
// rejected at 15-45% confidence on proposed 88-98 setups.
//
// Scoped fix (Chris tap Dec 17): a setup at proposed >=88 with a CLEAN
// AI verdict (the model actually answered — not error/budget/credits)
// and no active BOS/CHOCH structural conflict is exempt from the SMC
// PASS hard veto and trades as a reduced-size ADVISORY_OVERRIDE entry.
// Score <88 stays blocked, MTF stays strict, AI_MIN_CONFIDENCE is NOT
// lowered. Basket cap: max 1 advisory-rescue entry per direction per
// prop trading day, so one macro move cannot fill 7 correlated prop
// positions (the audit's wins came in same-minute baskets).
// Kill switch: FX_ADVISORY_RESCUE=off restores the SMC PASS hard veto.

export const ADVISORY_RESCUE_FLOOR = 88;

export function advisoryRescueEnabled(): boolean {
  return process.env.FX_ADVISORY_RESCUE !== 'off';
}

export interface AdvisoryRescueInput {
  proposedConfidence: number;      // rules/EA proposed score, 0-100
  aiConfidence?: number | null;    // model's own confidence
  aiErrored?: boolean;             // provider error / budget refusal verdict
  smcVerdict?: string | null;      // CONFIRM | REQUIRE_BETTER_PRICE | PASS
  confluenceConflicts?: boolean;   // active opposite BOS/CHOCH
}

export interface AdvisoryRescueDecision {
  eligible: boolean;
  reason: string;
}

/** Pure eligibility: strong proposed score + clean verdict + no
 *  structural conflict. Only exempts the SMC PASS veto — a setup the
 *  model confirmed normally never needs (or claims) the rescue. */
export function advisoryRescueDecision(i: AdvisoryRescueInput): AdvisoryRescueDecision {
  if (!advisoryRescueEnabled()) return { eligible: false, reason: 'kill_switch_off' };
  let prop = Number(i.proposedConfidence) || 0;
  if (prop > 0 && prop <= 1) prop *= 100;
  if (prop < ADVISORY_RESCUE_FLOOR) return { eligible: false, reason: `score_below_${ADVISORY_RESCUE_FLOOR}` };
  if (i.aiErrored) return { eligible: false, reason: 'ai_errored_not_clean' };
  const aiConf = Number(i.aiConfidence);
  if (!Number.isFinite(aiConf) || aiConf <= 0) return { eligible: false, reason: 'no_clean_verdict' };
  if (i.smcVerdict !== 'PASS') return { eligible: false, reason: 'smc_not_pass_no_veto_to_exempt' };
  if (i.confluenceConflicts) return { eligible: false, reason: 'bos_choch_conflict' };
  return { eligible: true, reason: 'advisory_rescue' };
}

// ── Basket cap: 1 advisory-rescue entry / direction / prop day ─────────────
// In-memory claim, taken synchronously at gate time so concurrent EA
// posts for correlated symbols cannot all claim the same basket slot.
// A restart resets the day's claim — conservative direction is bounded
// by the downstream daily trade caps; the stamp on the prop_confirm
// row (terms.advisoryRescue) makes every claim auditable after the fact.
const _claims = new Map<string, string>(); // user|direction -> dayKey

export function claimAdvisoryBasket(userId: number, direction: string, dayKey: string): boolean {
  const dir = String(direction || '').toUpperCase();
  if (dir !== 'BUY' && dir !== 'SELL') return false;
  const k = `${userId}|${dir}`;
  if (_claims.get(k) === dayKey) return false;
  _claims.set(k, dayKey);
  if (_claims.size > 5000) _claims.clear();
  return true;
}

export function advisoryBasketClaimed(userId: number, direction: string, dayKey: string): boolean {
  return _claims.get(`${userId}|${String(direction || '').toUpperCase()}`) === dayKey;
}

export function _resetAdvisoryBasket(): void { _claims.clear(); }

/** Reduced size: half the computed lots, floored to the 0.01 step
 *  (never rounds up into more risk), minimum broker lot 0.01. */
export function advisoryReducedLots(lots: number): number {
  const v = Number(lots);
  if (!Number.isFinite(v) || v <= 0) return 0.01;
  return Math.max(0.01, Math.floor(v * 0.5 * 100) / 100);
}
