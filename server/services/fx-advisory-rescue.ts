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
// and no active CHOCH structural conflict is exempt from the SMC
// PASS hard veto and trades as a reduced-size ADVISORY_OVERRIDE entry.
// Score <88 stays blocked, MTF stays strict, AI_MIN_CONFIDENCE is NOT
// lowered. Basket cap: max 1 advisory-rescue entry per direction per
// prop trading day, so one macro move cannot fill 7 correlated prop
// positions (the audit's wins came in same-minute baskets).
// Kill switch: FX_ADVISORY_RESCUE=off restores the SMC PASS hard veto.
//
// BOS-conflict follow-up (Chris tap Dec 17, counterfactual audit):
// conflict-blocked >=88 setups won 7/8, +2.76R deduped — better than
// non-conflict (70%, +2.19R); every conflict case was BOS (CHOCH
// conflict n=0). The BOS detector reads bullish by default (74% of
// reads), so BOS conflict starved the rescue (14/15 blocked since
// v386). Only CHOCH conflict (actual reversal against the trade)
// blocks the rescue now; BOS-only conflict is eligible. Unknown-type
// conflict fails closed. Detector symmetry is a separate shadow-
// graded change, NOT included here.

export const ADVISORY_RESCUE_FLOOR = 88;

export function advisoryRescueEnabled(): boolean {
  return process.env.FX_ADVISORY_RESCUE !== 'off';
}

// ── Rescue TL execution (Dec 17, Chris tap) ────────────────────────────────
// Trace: both v388 rescues stopped at tl_skip "CHART-DATA AUTOTRADE OFF" —
// the TradeLocker fan-out in routes.ts is env-gated by
// CHART_DATA_AUTOTRADE_ENABLED (deliberate Oct 13 kill after oversized/
// stacked orders, -$10.3k). The rescue chain (#211/#212/#213) lives in
// the chart-data confirm path, so execution was never wired to it.
// Scoped re-arm: fan-out allowed when chart autotrade is on (unchanged
// legacy path) OR this signal is an advisory rescue (score >=88, clean
// verdict, basket-capped 1/direction/prop-day, half size — every
// per-account gate inside the loop still applies). Ordinary chart-data
// signals stay OFF. Do NOT flip CHART_DATA_AUTOTRADE_ENABLED for this.
// Kill switch: FX_RESCUE_TL_EXECUTE=off restores rescue-no-TL-execute.
export function rescueTlExecuteEnabled(): boolean {
  return process.env.FX_RESCUE_TL_EXECUTE !== 'off';
}

export function rescueTlFanoutAllowed(i: {
  chartAutoOn: boolean;
  advisoryRescue?: boolean;
}): boolean {
  if (i.chartAutoOn) return true;
  return !!i.advisoryRescue && rescueTlExecuteEnabled();
}

/** Basket release on no fill (Dec 17 trace): #213 released only when
 *  the MT5 EA also was not executing, but shouldMT5Execute was true on
 *  both v388 rescues while zero TL fills were proven — slots burned
 *  for the prop day via a different door. The rescue's intended venue
 *  is TradeLocker, so release keys on proven TL fills alone: rescue +
 *  zero opened + a named downstream reason. A filled slot
 *  (tlOpenedTotal > 0) is never released. */
export function shouldReleaseRescueBasket(i: {
  advisoryRescue?: boolean;
  tlOpenedTotal: number;
  downstreamReason?: string | null;
}): boolean {
  return !!i.advisoryRescue
    && Number(i.tlOpenedTotal) === 0
    && !!String(i.downstreamReason || '').trim();
}

export interface AdvisoryRescueInput {
  proposedConfidence: number;      // rules/EA proposed score, 0-100
  aiConfidence?: number | null;    // model's own confidence
  aiErrored?: boolean;             // provider error / budget refusal verdict
  smcVerdict?: string | null;      // CONFIRM | REQUIRE_BETTER_PRICE | PASS
  confluenceConflicts?: boolean;   // active opposite BOS/CHOCH
  conflictType?: 'BOS' | 'CHOCH' | null; // type of the conflicting break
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
  if (i.confluenceConflicts && i.conflictType === 'CHOCH') return { eligible: false, reason: 'choch_conflict' };
  if (i.confluenceConflicts && i.conflictType !== 'BOS') return { eligible: false, reason: 'unknown_conflict_type' };
  return { eligible: true, reason: i.confluenceConflicts ? 'advisory_rescue_bos_conflict' : 'advisory_rescue' };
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

/** Hand the basket slot back when a DOWNSTREAM gate blocks the fill
 *  (Dec 17 TL Gate audit): the claim is taken at rescue eligibility,
 *  before the TL gates, so one downstream veto (brain session rule,
 *  daily cap, cooldown…) burned the slot and the rescue was dead for
 *  the whole prop day in that direction — every later eligible setup
 *  got "basket cap already claimed" despite nothing having filled.
 *  Only releases the exact claim (same user/direction/day); a slot
 *  that actually filled is never released by the caller. */
export function releaseAdvisoryBasket(userId: number, direction: string, dayKey: string): boolean {
  const dir = String(direction || '').toUpperCase();
  if (dir !== 'BUY' && dir !== 'SELL') return false;
  const k = `${userId}|${dir}`;
  if (_claims.get(k) !== dayKey) return false;
  _claims.delete(k);
  return true;
}

export function _resetAdvisoryBasket(): void { _claims.clear(); _pendingRescue.clear(); }

/** Reduced size: half the computed lots, floored to the 0.01 step
 *  (never rounds up into more risk), minimum broker lot 0.01. */
export function advisoryReducedLots(lots: number): number {
  const v = Number(lots);
  if (!Number.isFinite(v) || v <= 0) return 0.01;
  return Math.max(0.01, Math.floor(v * 0.5 * 100) / 100);
}

// ── Basket release on pending-order expiry/cancel (Dec 18 trace) ───────────
// Dec 18: the XAUUSD SELL rescue limit sat working, expired unfilled at
// 11:44 AM CT (pending sweep cancel), and the SELL basket slot was never
// handed back — the SELL rescue lane stayed shut the rest of the prop day
// (17 basket-cap blocks) despite nothing ever filling. Root cause: the
// fan-out counted a PLACED limit as "opened" (_tlOpenedTotal++ on broker
// accept), so the downstream no-fill release correctly did not fire, and
// nothing tracked the working order to its end. Release existed only for
// downstream blocks in the same request, never for limit expiry/cancel.
//
// Fix: register every rescue limit/stop order that is accepted but NOT
// filled, keyed to the exact basket claim (user/direction/prop-day). When
// that order ends unfilled — app pending-sweep expiry/Friday cancel, or a
// reconcile pass finds it gone from the broker's working orders with no
// position and no filled-order record — hand the slot back, but ONLY when
// the last registered pending for that claim ends: a fan-out can place the
// rescue on several accounts, and one account's expiry must not free the
// slot while another account's rescue order is still working (or filled).
// A proven fill consumes the claim permanently for the day and clears the
// registry, so a later expiry of a sibling pending can never release a
// slot that actually traded. Kill switch: FX_BASKET_EXPIRY_RELEASE=off
// restores the old behavior (slot held all day after a placed limit).
export function basketExpiryReleaseEnabled(): boolean {
  return process.env.FX_BASKET_EXPIRY_RELEASE !== 'off';
}

export interface RescuePendingOrder {
  userId: number;
  direction: string;        // BUY | SELL
  dayKey: string;           // prop trading day the basket claim belongs to
  symbol: string;
  orderId: string;
  connectionId: string;
  orderType: string;        // limit_entry | stop_entry
  placedMs: number;
}

const _pendingRescue = new Map<string, RescuePendingOrder>(); // conn|order -> order
const _pendingKey = (connectionId: unknown, orderId: unknown) =>
  `${String(connectionId ?? '')}|${String(orderId ?? '')}`;
const _claimKey = (o: { userId: number; direction: string; dayKey: string }) =>
  `${o.userId}|${String(o.direction || '').toUpperCase()}|${o.dayKey}`;

/** Register an accepted-but-unfilled rescue limit/stop order against its
 *  basket claim. Market orders and proven fills never register (the slot
 *  is legitimately consumed). Returns false when the order cannot be
 *  tracked (no order id / not pending / kill switch off). */
export function registerRescuePendingOrder(o: RescuePendingOrder): boolean {
  if (!basketExpiryReleaseEnabled()) return false;
  const dir = String(o.direction || '').toUpperCase();
  if (dir !== 'BUY' && dir !== 'SELL') return false;
  if (!/limit|stop/.test(String(o.orderType || ''))) return false;
  if (!String(o.orderId || '').trim() || !String(o.dayKey || '').trim()) return false;
  _pendingRescue.set(_pendingKey(o.connectionId, o.orderId), {
    ...o, direction: dir, orderId: String(o.orderId), connectionId: String(o.connectionId),
    placedMs: Number(o.placedMs) > 0 ? Number(o.placedMs) : Date.now(),
  });
  if (_pendingRescue.size > 5000) _pendingRescue.clear();
  return true;
}

export function rescuePendingOrdersForConnection(connectionId: unknown): RescuePendingOrder[] {
  const cid = String(connectionId ?? '');
  return Array.from(_pendingRescue.values()).filter((o) => o.connectionId === cid);
}

export function rescuePendingCountForClaim(userId: number, direction: string, dayKey: string): number {
  const ck = _claimKey({ userId, direction, dayKey });
  let n = 0;
  _pendingRescue.forEach((o) => { if (_claimKey(o) === ck) n++; });
  return n;
}

/** A proven fill consumes the claim for the prop day: drop every pending
 *  registration for it so no sibling expiry can later release the slot. */
export function markRescueBasketFilled(userId: number, direction: string, dayKey: string): number {
  const ck = _claimKey({ userId, direction, dayKey });
  let n = 0;
  for (const [k, o] of Array.from(_pendingRescue)) {
    if (_claimKey(o) === ck) { _pendingRescue.delete(k); n++; }
  }
  return n;
}

export interface RescuePendingEndResult {
  tracked: boolean;         // this order was a registered rescue pending
  released: boolean;        // basket slot handed back by this call
  remainingPending: number; // sibling rescue pendings still working
  order: RescuePendingOrder | null;
  reason: string;
}

/** A registered rescue pending order ended UNFILLED (expiry sweep cancel,
 *  Friday-close cancel, manual/broker cancel reconciled as gone with no
 *  fill evidence). Hands the basket slot back when it was the last
 *  working rescue order for that claim. Untracked orders (non-rescue,
 *  already filled/consumed, kill switch off) never touch the claim. */
export function releaseRescueBasketForPendingEnd(i: {
  connectionId: unknown; orderId: unknown; reason: string;
}): RescuePendingEndResult {
  const reason = String(i.reason || 'pending_ended_unfilled');
  if (!basketExpiryReleaseEnabled()) {
    return { tracked: false, released: false, remainingPending: 0, order: null, reason };
  }
  const k = _pendingKey(i.connectionId, i.orderId);
  const order = _pendingRescue.get(k) || null;
  if (!order) return { tracked: false, released: false, remainingPending: 0, order: null, reason };
  _pendingRescue.delete(k);
  const remainingPending = rescuePendingCountForClaim(order.userId, order.direction, order.dayKey);
  if (remainingPending > 0) {
    return { tracked: true, released: false, remainingPending, order, reason };
  }
  const released = releaseAdvisoryBasket(order.userId, order.direction, order.dayKey);
  return { tracked: true, released, remainingPending: 0, order, reason };
}

/** Pure reconcile verdict for a registered pending that is no longer in
 *  the broker's working-orders list. Fill evidence (open position on the
 *  symbol/side, or the order id in filled-order history) consumes the
 *  claim; no evidence means it ended unfilled (cancelled/expired) and the
 *  slot goes back. An unreadable broker book must never reach here —
 *  callers skip reconcile entirely on read failure. */
export function rescuePendingGoneDecision(i: {
  hasOpenPosition: boolean;
  inFilledHistory: boolean;
}): 'filled' | 'ended_unfilled' {
  return (i.hasOpenPosition || i.inFilledHistory) ? 'filled' : 'ended_unfilled';
}

export function _resetRescuePending(): void { _pendingRescue.clear(); }

// ── Rescue-lane R:R geometry (Dec 18 trace) ────────────────────────────────
// Chart-data plans are drawn 2.4 ATR stop / 4.0 ATR target = 1.67R by
// construction, but the fan-out signal guard demanded 2.0R unless the stop
// was tight vs price (<0.15% FX) — so wide-stop symbols (US30 above all)
// could NEVER pass as drawn, rescue included. Two honest alignments:
// (a) stretch every plan's target to 4.8 ATR (2.0R) — changes TP geometry
// for every signal and invalidates the audit basis (the >=88 counterfactual
// +3.45R / 96.2% was graded on the 1.67R plans as drawn), or (b) align the
// guard for the rescue lane only. The live engine already encodes (b):
// sub-2.0R is allowed at >=88 confidence with a 1.5R hard floor. The rescue
// lane IS the >=88 lane (half size, basket-capped 1/direction/day), so it
// gets that same 1.5R floor here. Ordinary signals keep the 2.0R demand,
// sub-1.5R stays blocked for everyone, and rr/minRR/lane are stamped on
// every rescue row. Kill switch: FX_RESCUE_RR_ALIGN=off restores the 2.0R
// demand for rescues too.
export const RESCUE_RR_FLOOR = 1.5;
export const STANDARD_RR_FLOOR = 2.0;

export function rescueRrAlignEnabled(): boolean {
  return process.env.FX_RESCUE_RR_ALIGN !== 'off';
}

/** Planned reward:risk of a plan, or null when levels are unusable. */
export function plannedRR(entry: unknown, stopLoss: unknown, takeProfit: unknown): number | null {
  const e = Number(entry), sl = Number(stopLoss), tp = Number(takeProfit);
  if (!(e > 0) || !(sl > 0) || !(tp > 0)) return null;
  const risk = Math.abs(e - sl);
  if (!(risk > 0)) return null;
  return Math.abs(tp - e) / risk;
}

export interface RescueRrDecision {
  minRR: number;
  lane: 'rescue' | 'tight_range' | 'standard';
  allow: boolean;
}

export function rescueRrDecision(i: {
  advisoryRescue?: boolean;
  rr: number;
  tightRange?: boolean;
}): RescueRrDecision {
  const rescueLane = !!i.advisoryRescue && rescueRrAlignEnabled();
  const minRR = rescueLane ? RESCUE_RR_FLOOR
    : i.tightRange ? RESCUE_RR_FLOOR
    : STANDARD_RR_FLOOR;
  return {
    minRR,
    lane: rescueLane ? 'rescue' : i.tightRange ? 'tight_range' : 'standard',
    allow: Number(i.rr) >= minRR,
  };
}
