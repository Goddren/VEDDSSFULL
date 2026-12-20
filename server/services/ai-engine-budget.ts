// ─────────────────────────────────────────────────────────────────────────────
// AI engine-confirmation daily budget + the AI_COST_DISCIPLINE kill switch.
//
// WHY: the FX engine's AI confirmations (POST /api/mt5/chart-data →
// getAiVisionConfirmation / getBreakoutConfirmation in server/openai.ts) are
// the app's biggest AI spend. The calls are individually cheap
// (openai/gpt-4o-mini via OpenRouter), so the burn is VOLUME: the repo's own
// measurement (routes.ts, 2026-09-22) recorded 11,354 confirmation calls in a
// day — ~$15/day at the per-call estimate below — repeatedly draining the
// shared OpenRouter balance mid-session and halting confirmation on 402s.
//
// The verdict cache (ai-confirmation-cache.ts) reuses answers for setups that
// have not moved; this module is the hard backstop behind it: a per-user,
// per-UTC-day spend cap for ENGINE CONFIRMATIONS ONLY. When the cap is hit,
// the route returns the same fail-closed verdict shape the engine already
// produces on a 402 ("AI confirmation unavailable" → trade refused), but with
// aiErrorStatus 'budget' and a "daily AI budget reached" reason, so a budget
// stop is never confused with empty provider credits in the decision feed or
// the safeguards panel.
//
// SCOPE (extended 2026-11-21, "AI budget on all engines"): PR #101 metered
// only the chart-data (MT5 EA) confirmation path. Chris directed the same
// $2/day discipline on ALL engines, so the universal failover client in
// openai.ts now consults THIS SAME per-user daily pool for every call made
// through an engine-marked client (opts.engine on the client builders, or
// wrapEngineAiClient for the engines' raw economy-Groq overrides). One
// counter, one cap: engine calls and chart-data confirmations draw from the
// same pool — it is NOT $2 per engine. User-initiated interactive AI (ABBA
// chat/TTS, Content Studio, chart analysis, and every other user-facing
// surface) is NOT engine-marked and stays outside this pool, under the
// platform caps in ai-usage.ts only. AI_BUDGET_ALL_ENGINES=off reverts to
// the PR #101 FX-only scope (engine marking becomes inert; the chart-data
// route keeps its own gate). The chart-data route remains the ONLY meter
// for confirmations: getAiVisionConfirmation / getBreakoutConfirmation
// build their clients inside openai.ts WITHOUT engine marking, so nothing
// on that path can double-meter (see the PR body for the full audit).
//
// METERING IS AN ESTIMATE, deliberately. The confirmation functions do not
// return token usage, and ai_usage_log never sees this path (recordAiUsage
// only fires inside the universal failover client), so there is no exact
// per-call cost to read back. Each confirmation that returns a real answer
// is metered at AI_ENGINE_CONFIRM_EST_CENTS (default 0.15¢), derived from a
// typical vision-confirmation call — ~5k input + ~1k output tokens at
// gpt-4o-mini OpenRouter pricing (15¢ / 60¢ per 1M) ≈ 0.135¢ — and consistent
// with the observed burn (~$15/day ÷ ~11k calls/day). Deep-reasoning
// confirmations meter 2 units (debate + judge passes). Failed calls
// (aiError verdicts — 402/429/auth) are NOT metered: they are not billed,
// and the 402 back-off in ai-budget-guard.ts already pauses that failure
// mode. The breakout path meters 1 unit per invocation that reaches the
// route's call branch, including its free deterministic grade-fail returns —
// a slight overcount, acceptable for a cap (this is a budget, not an invoice).
//
// POOL RESERVE (2026-11-23): the cap above is ONE pool, but a full Monday
// of evidence showed the 24/7 general lanes (Sol consensus, crypto live
// confirmations, options/futures, the ensemble, the FX Models cycle)
// re-draining it to the cap overnight — 25,532 blocked calls in a day —
// so the FX confirmation path, the AI watch plans, and the two shadow AI
// judges never got a cent. The reserve fixes the ORDER, not the size:
// the cap does not change, but calls are classified by lane. PROTECTED
// lanes (the FX chart-data confirmations in routes.ts, AI watch-plan
// deep analyses, the Kalshi perp AI judge, the crypto shadow AI judge)
// may spend the whole pool down to the last cent. GENERAL lanes (every
// other engine-marked call) may spend only while the day's spend is
// below cap − reserve (AI_BUDGET_RESERVE_CENTS, default 100¢ — half the
// default $2 pool). A general call stopped by the reserve fails with the
// exact same 402-shaped budget error as a cap stop, so no engine's
// fail-open/fail-closed behavior changes; it is counted separately
// (reserveBlocked) so the protection is visible on /api/health. Kill
// switch AI_BUDGET_RESERVE=off restores the single undifferentiated pool.
//
// FX RESERVE + POOL WATCHDOG (2026-12-14): the protected lane itself
// crept — FX chart-data + AI watch plans + both shadow judges + crypto /
// Kalshi watch plans + entry-variant proposals + the FX live scan all
// bought as 'protected', so by London (08:00 UTC; the pool resets
// 00:00 UTC = 18:00 CT, eight hours earlier) the reserve was already
// drained and MT5 confirmations were REJECTED "AI tapped out" with the
// pool over cap (live: cap 200¢, spend 206.85¢, protected 138.3¢,
// general 68.55¢, 4,296 blocked). Chris's design: FX gets its own
// money. Three tiers now: 'fx' — ONLY the MT5 chart-data confirmations
// in routes.ts — may spend the whole pool; 'protected' stops at
// cap − FX reserve (AI_BUDGET_FX_RESERVE_CENTS, default 50¢, kill
// switch AI_BUDGET_FX_RESERVE=off); 'general' still stops at
// cap − reserve (100¢). On top of the tiers, the pool watchdog
// (AI_POOL_WATCHDOG=off kills it) samples per-lane burn, projects the
// pool's remaining balance at London open, and — when the projection
// threatens London coverage — tightens the general/protected gates
// EARLIER (freezing them at today's spend until London) and alerts
// with the culprit lane named. It never raises the cap and never
// loosens a gate past its tier threshold; FX confirmations are never
// tightened. A tightened/reserve stop throws the same 402 budget shape,
// so every lane still degrades to rules only when truly dry.
//
// SESSION RESERVES (2026-12-14, Chris): the pool is now $3.50/day,
// split by FX session — $2.00 reserved for London, $1.50 reserved for
// New York. Windows (UTC, fixed like the existing London watchdog
// hour): London 08:00–13:00 (02:00–07:00 CT in winter), New York
// 13:00–18:00 (07:00–12:00 CT in winter). The reserves SUM to the
// cap, so there is no unreserved slice: every non-FX lane (general,
// protected, watch plans, judges) and FX confirmations outside a
// session window may spend ONLY released surplus — London money left
// unspent is released once New York opens, and any leftover is
// released after New York closes. Inside London, FX confirmations
// may spend up to the $2.00 London allowance and cannot borrow the
// New York $1.50; inside New York they may spend up to $1.50. A
// session cap stop is the same typed 402 budget refusal as every
// other fence, so lanes degrade to rules-only (ai-budget-degrade.ts)
// — spend is capped, trading/brain/strategies are untouched. The
// watchdog now projects coverage at BOTH session opens. Kill switch
// AI_POOL_SESSION_RESERVES=off reverts to the prior $2.00/day pool
// with the 50¢ FX reserve and the three static tiers above.
//
// BUCKET ACCOUNTING (2026-12-15): Dec 15 live pool read spend
// 351¢/350¢, fx 150¢ / general 191¢ / protected 9¢, yet London
// "remaining" 199.55¢ and NY 144.75¢ with pool remaining 0 — the
// reserves were allowances, not segregated money. Two leaks: (1)
// the gate checked total spend ≥ cap BEFORE the session allowance,
// so spend accrued outside the buckets (legacy pre-#195 evening
// spend, then general lanes racing the post-NY release) made the
// session money unusable in-session; (2) released surplus was
// first-come-first-served, so 24/7 general lanes burned ~140¢ of
// the noon release by 17:00 CT and MT5 confirmations degraded to
// rules-only. Fix: three real buckets — London, New York, surplus
// (all non-session spend). FX in-window spends ONLY its bucket and
// is never blocked by total spend; surplus lanes spend only
// RELEASED surplus (unused London once NY opens, both leftovers
// post-NY, any cap above the reserve sum), and non-FX lanes stop
// 50¢ short of the released surplus (the old FX reserve) so FX
// confirmations outside a window keep priority on the tail. With
// the fences armed from day start the buckets sum to the cap;
// total can exceed it only by spend that leaked before the fences
// (legacy rows), never by new gated spend.
//
// FX MODELS SUB-LANE (2026-12-20, Chris): Model 1/2 shadow was on
// 'general', so in London/New York it was fenced off the very session
// money meant for FX work and only thought on surplus releases. It
// now buys on 'fx-models': inside a session it may draw that session
// bucket (metered into fx + the session counter, so bucket identity
// holds), but ONLY up to a small per-session cap (default 5¢) and a
// daily cap (default 10¢), and only while the bucket still holds
// more than the confirm hold (default 50¢) — MT5 confirmations and
// the FX scan keep priority on the tail and can always outspend it.
// Outside a session it is a surplus lane like general (FX-priority
// hold included). Crypto Model 1/2 stays 'general'. Kill switch
// FX_MODELS_SESSION_LANE=off restores 'general' at the call site.
// Pool size/reserves/windows unchanged — this is order, not size.
//
// PERSISTENCE: in-process counters (authoritative for the single web process
// that serves chart-data), debounced into runtime_state scope
// 'ai_engine_budget' so a mid-day restart does not reset the day's spend.
// Persistence is best-effort: if the store is unreachable the in-process
// counter still bounds this process, and loading NEVER blocks a confirmation
// (any load error resolves to "no saved spend").
//
// KILL SWITCH: AI_COST_DISCIPLINE=off disables everything in this PR —
// budgetAllows() always returns true, metering is a no-op, the routes.ts
// breakout→vision fallback goes back to calling the model uncached, and the
// confirmation clients in openai.ts restore their previous retry counts and
// cross-provider failover. The pre-existing verdict-cache wiring on the
// vision/breakout paths predates this PR and is NOT part of the switch.
// ─────────────────────────────────────────────────────────────────────────────

import { getRuntimeStateStrict, saveRuntimeState } from './runtime-state';

/** Master kill switch for the AI cost-discipline PR. Default ON. */
export function aiCostDisciplineEnabled(): boolean {
  return process.env.AI_COST_DISCIPLINE !== 'off';
}

/** Scope switch for the all-engines extension: when off, engine-marked
 *  clients are inert (no gate, no metering) and the budget applies only to
 *  the chart-data confirmation route, exactly as in PR #101. Default ON. */
export function aiBudgetAllEnginesEnabled(): boolean {
  return aiCostDisciplineEnabled() && process.env.AI_BUDGET_ALL_ENGINES !== 'off';
}

/** Daily per-user cap for engine confirmations, in cents. Default
 *  $3.50/day in session-reserve mode (London $2.00 + New York $1.50);
 *  $2.00/day with AI_POOL_SESSION_RESERVES=off (the prior pool). An
 *  explicit AI_ENGINE_DAILY_BUDGET_CENTS is honored subject to the
 *  session-reserve floor below (0 = hard stop); a non-numeric value
 *  falls back to the mode default rather
 *  than silently disabling or zeroing the cap. */
let staleCapWarned = false;
export function engineAiBudgetCents(): number {
  const sessionOn = aiPoolSessionReservesEnabled();
  const reserveSum = engineAiBudgetLondonReserveCents() + engineAiBudgetNyReserveCents();
  const fallback = sessionOn ? reserveSum : 200;
  const raw = process.env.AI_ENGINE_DAILY_BUDGET_CENTS;
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return fallback;
  // A stale $2-era explicit cap must not silently unfund the session
  // reserves Chris ordered: in session mode a positive cap below the
  // reserve sum floors at the sum (warned once). An explicit 0 is
  // still a hard stop, and a cap above the sum leaves the excess as
  // spendable surplus. AI_POOL_SESSION_RESERVES=off honors the
  // explicit cap exactly, as before.
  if (sessionOn && n > 0 && n < reserveSum) {
    if (!staleCapWarned) {
      staleCapWarned = true;
      console.warn(`[AI Budget] AI_ENGINE_DAILY_BUDGET_CENTS (${n}) is below the London+New York session reserves (${reserveSum}) — flooring the pool cap at ${reserveSum}¢ so both sessions stay funded. Unset it, raise it, or set AI_POOL_SESSION_RESERVES=off for the prior $2 pool.`);
    }
    return reserveSum;
  }
  return n;
}

/** Estimated cost of one confirmation call, in cents. See header. */
export function engineAiEstCentsPerCall(): number {
  const n = Number(process.env.AI_ENGINE_CONFIRM_EST_CENTS ?? 0.15);
  return Number.isFinite(n) && n > 0 ? n : 0.15;
}

/** Budget lane for an engine AI call — three tiers (2026-12-14):
 *  'fx' (the MT5 chart-data confirmations in routes.ts AND, since
 *  Dec 15, the FX live scan's own analysis call) spends its session
 *  allowance inside the session window; 'protected' lanes (AI watch
 *  plans, the shadow AI judges, crypto/Kalshi watch plans, entry-
 *  variant proposals) stop at cap − FX reserve; 'general' lanes (every
 *  other engine-marked call) stop at cap − reserve. Default everywhere
 *  is 'general' — a call site climbs a tier only by opting in
 *  explicitly. Dec 15 flaw: the FX scan was 'protected' (economy-mode
 *  Groq wrap was 'general'), so the London/NY session reserves froze
 *  the very scan they exist to fund — 303 ai_call_failed/24h while only
 *  MT5 confirms could spend the fx reserve. */
export type EngineAiLane = 'fx' | 'fx-models' | 'protected' | 'general';

/** Lane for the FX live scan's analysis call (runAILiveAnalysis).
 *  Default 'fx': inside London it spends the $2.00 London allowance,
 *  inside New York the $1.50 NY allowance, never borrowing across
 *  sessions (engineAiBudgetGate enforces the per-session cap); outside
 *  a window it spends released surplus only. When the session cap is
 *  dry the gate's typed refusal degrades the scan to rules-only
 *  (ai-budget-degrade.ts) — the pool stays a spend cap, never a trade
 *  lock. Watch plans / judges / every other lane are unchanged.
 *  Kill switch FX_SCAN_SESSION_LANE=off restores the prior lane the
 *  caller passes as `fallback` ('protected' main client, 'general'
 *  economy-Groq wrap — exactly the pre-Dec-15 classification). */
export function fxScanAiLane(fallback: EngineAiLane = 'protected'): EngineAiLane {
  return process.env.FX_SCAN_SESSION_LANE === 'off' ? fallback : 'fx';
}

/** Lane for the FX Model 1/2 shadow decision call. FX engine only:
 *  crypto Model 1/2 stays 'general' (its silence is a separate lane
 *  question, and crypto must not draw FX session money). Kill switch
 *  FX_MODELS_SESSION_LANE=off restores the pre-Dec-20 'general'. */
export function fxModelsAiLane(engine: string = 'fx'): EngineAiLane {
  return engine === 'fx' && process.env.FX_MODELS_SESSION_LANE !== 'off' ? 'fx-models' : 'general';
}

function fxModelsCapCents(raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}
/** Max Model 1/2 metered spend inside ONE session bucket (default
 *  5¢ — the hourly batched call meters 0.15¢, so ~33 calls of room
 *  against a 5-call session; the cap binds only if the estimate or
 *  cadence changes). Explicit 0 = shadow buys nothing in-session. */
export function fxModelsSessionCapCents(): number {
  return fxModelsCapCents(process.env.FX_MODELS_SESSION_CAP_CENTS, 5);
}
/** Max Model 1/2 metered spend per UTC day, all buckets (default 10¢). */
export function fxModelsDailyCapCents(): number {
  return fxModelsCapCents(process.env.FX_MODELS_DAILY_CAP_CENTS, 10);
}
/** Bucket balance Model 1/2 may never draw down to: once a session
 *  bucket holds this much or less (default 50¢, the old FX reserve),
 *  shadow stops and the tail belongs to confirmations/scan alone. */
export function fxModelsConfirmHoldCents(): number {
  return fxModelsCapCents(process.env.FX_MODELS_CONFIRM_HOLD_CENTS, 50);
}

/** Kill switch for the pool reserve. Default ON. When off, the pool is
 *  the single undifferentiated pool of PR #103 — lane is ignored. */
export function aiBudgetReserveEnabled(): boolean {
  return aiCostDisciplineEnabled() && process.env.AI_BUDGET_RESERVE !== 'off';
}

/** Protected reserve inside the daily pool, in cents. Default 100¢
 *  (half the default $2 cap). Validated like the cap: a non-numeric or
 *  negative value falls back to the default rather than silently
 *  disabling or exploding the reserve; an explicit 0 is honored (no
 *  protection, equivalent to the kill switch). A reserve ≥ the cap is
 *  allowed — general lanes then get nothing — and is logged once. */
export function engineAiBudgetReserveCents(): number {
  const raw = process.env.AI_BUDGET_RESERVE_CENTS;
  if (raw === undefined) return 100;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : 100;
}

let reserveConfigWarned = false;
function noteReserveConfig(reserve: number, cap: number): void {
  if (reserveConfigWarned || reserve < cap) return;
  reserveConfigWarned = true;
  console.warn(`[AI Budget] AI_BUDGET_RESERVE_CENTS (${reserve}) >= the daily cap (${cap}) — general engine lanes get no AI spend while the reserve is on; protected lanes still stop at cap − FX reserve and FX confirmations may spend the whole pool.`);
}

/** Kill switch for the FX reserve (the top tier). Default ON. When off
 *  — or when the whole reserve system is off — 'protected' goes back to
 *  spending the whole pool and the watchdog does not tighten. */
export function aiBudgetFxReserveEnabled(): boolean {
  return aiBudgetReserveEnabled() && process.env.AI_BUDGET_FX_RESERVE !== 'off';
}

/** FX-only reserve inside the daily pool, in cents: the slice only the
 *  MT5 chart-data confirmations may spend. Default 50¢ (a quarter of
 *  the default $2 cap — ~333 confirmations at the 0.15¢ estimate,
 *  enough for a London + New York session). Validated like the other
 *  reserves; an explicit 0 is honored (protected may spend it all). */
export function engineAiBudgetFxReserveCents(): number {
  const raw = process.env.AI_BUDGET_FX_RESERVE_CENTS;
  if (raw === undefined) return 50;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : 50;
}

/** Kill switch for the $3.50 session-reserve pool. Default ON.
 *  AI_POOL_SESSION_RESERVES=off reverts to the prior $2.00/day pool,
 *  50¢ FX reserve and static fx/protected/general tiers. Turning the
 *  reserve system (AI_BUDGET_RESERVE / AI_BUDGET_FX_RESERVE) off also
 *  turns session reserves off — there is no fence left to hold them. */
export function aiPoolSessionReservesEnabled(): boolean {
  return aiBudgetFxReserveEnabled() && process.env.AI_POOL_SESSION_RESERVES !== 'off';
}

function sessionReserveCents(raw: string | undefined, fallback: number): number {
  if (raw === undefined) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

/** London session reserve, in cents. Default $2.00. */
export function engineAiBudgetLondonReserveCents(): number {
  return sessionReserveCents(process.env.AI_POOL_LONDON_RESERVE_CENTS, 200);
}

/** New York session reserve, in cents. Default $1.50. */
export function engineAiBudgetNyReserveCents(): number {
  return sessionReserveCents(process.env.AI_POOL_NY_RESERVE_CENTS, 150);
}

export interface AiPoolSessionWindows {
  londonStartUtcHour: number; londonEndUtcHour: number;
  nyStartUtcHour: number; nyEndUtcHour: number;
}

/** Session windows in UTC hours. Defaults London 08–13, New York
 *  13–18 (02:00–07:00 / 07:00–12:00 CT in winter; fixed UTC like the
 *  existing London watchdog hour, so CT clock times shift an hour in
 *  daylight time). Env overrides are accepted only as a sane ordered
 *  set (0 ≤ London start < London end ≤ NY start < NY end ≤ 24);
 *  anything else falls back to the defaults whole, never a half-
 *  applied window that could strand a reserve. */
export function aiPoolSessionWindows(): AiPoolSessionWindows {
  const w: AiPoolSessionWindows = {
    londonStartUtcHour: aiPoolLondonUtcHour(),
    londonEndUtcHour: Math.floor(Number(process.env.AI_POOL_LONDON_END_UTC_HOUR ?? 13)),
    nyStartUtcHour: Math.floor(Number(process.env.AI_POOL_NY_UTC_HOUR ?? 13)),
    nyEndUtcHour: Math.floor(Number(process.env.AI_POOL_NY_END_UTC_HOUR ?? 18)),
  };
  const ok = [w.londonStartUtcHour, w.londonEndUtcHour, w.nyStartUtcHour, w.nyEndUtcHour]
    .every((h) => Number.isFinite(h))
    && w.londonStartUtcHour >= 0 && w.londonStartUtcHour < w.londonEndUtcHour
    && w.londonEndUtcHour <= w.nyStartUtcHour && w.nyStartUtcHour < w.nyEndUtcHour
    && w.nyEndUtcHour <= 24;
  return ok ? w : { londonStartUtcHour: 8, londonEndUtcHour: 13, nyStartUtcHour: 13, nyEndUtcHour: 18 };
}

export type AiPoolSessionPhase = 'pre-london' | 'london' | 'pre-new-york' | 'new-york' | 'post-new-york';

/** Which session phase a moment falls in (UTC windows above). */
export function aiPoolSessionPhase(now: Date = new Date()): AiPoolSessionPhase {
  const w = aiPoolSessionWindows();
  const h = now.getUTCHours() + now.getUTCMinutes() / 60 + now.getUTCSeconds() / 3600;
  if (h < w.londonStartUtcHour) return 'pre-london';
  if (h < w.londonEndUtcHour) return 'london';
  if (h < w.nyStartUtcHour) return 'pre-new-york';
  if (h < w.nyEndUtcHour) return 'new-york';
  return 'post-new-york';
}

/** Kill switch for the pool watchdog. Default ON. When off, no burn
 *  projection, no early tightening, no watchdog alerts — the static
 *  three tiers still apply. */
export function aiPoolWatchdogEnabled(): boolean {
  return aiBudgetFxReserveEnabled() && process.env.AI_POOL_WATCHDOG !== 'off';
}

/** London session open, UTC hour (default 08:00 UTC = 02:00 CT in
 *  winter, when Chris saw the drained pool). The watchdog projects
 *  coverage to this hour and holds any tightening until it. */
export function aiPoolLondonUtcHour(): number {
  const n = Number(process.env.AI_POOL_LONDON_UTC_HOUR ?? 8);
  return Number.isFinite(n) && n >= 0 && n <= 23 ? Math.floor(n) : 8;
}

/** One burn-rate sample: cumulative lane spend at a moment. Metering
 *  appends at most one per 30s; the watchdog reads the slope. */
interface EngineAiBurnSample { t: number; fx: number; protected: number; general: number }

interface EngineAiSpend {
  day: string; cents: number; calls: number; blocked: number;
  /** Calls stopped by a reserve/tightening while the pool still had
   *  room for a higher tier (a subset of blocked, for /api/health). */
  reserveBlocked: number;
  /** Subset of reserveBlocked stopped specifically by the FX reserve
   *  (protected lane at cap − FX reserve) or a watchdog freeze. */
  fxReserveBlocked: number;
  /** Metered spend split by lane — the culprit attribution. cents is
   *  always their sum (modulo rows saved before the lanes existed;
   *  pre-FX-tier rows have the chart-data spend inside protectedCents). */
  fxCents: number; protectedCents: number; generalCents: number;
  /** FX confirmation spend inside each session window (the session
   *  allowances are spent against these, not against fxCents). */
  londonFxCents: number; nyFxCents: number;
  /** Model 1/2 sub-lane spend (subset of fxCents in-session, of the
   *  surplus bucket outside) + its per-session split, for its caps. */
  fxModelsCents: number; londonFxModelsCents: number; nyFxModelsCents: number;
  /** Calls stopped by a session reserve / session cap (subset of
   *  blocked + reserveBlocked, for /api/health). */
  sessionBlocked: number;
  samples: EngineAiBurnSample[];
  /** Watchdog state: 0 normal, 1 tightened, 2 frozen (general +
   *  protected held at the spend when it triggered, until London). */
  watchdogLevel: number;
  watchdogGeneralCapCents: number | null;
  watchdogProtectedCapCents: number | null;
  watchdogUntil: number | null;
  watchdogCulpritLane: string | null;
  watchdogLastEvalAt: number;
  watchdogLastAlertAt: number;
  watchdogAlertCount: number;
  watchdogLastAlert: string | null;
}

function freshSpend(day: string): EngineAiSpend {
  return {
    day, cents: 0, calls: 0, blocked: 0, reserveBlocked: 0, fxReserveBlocked: 0,
    fxCents: 0, protectedCents: 0, generalCents: 0,
    londonFxCents: 0, nyFxCents: 0, fxModelsCents: 0, londonFxModelsCents: 0, nyFxModelsCents: 0,
    sessionBlocked: 0, samples: [],
    watchdogLevel: 0, watchdogGeneralCapCents: null, watchdogProtectedCapCents: null,
    watchdogUntil: null, watchdogCulpritLane: null, watchdogLastEvalAt: 0,
    watchdogLastAlertAt: 0, watchdogAlertCount: 0, watchdogLastAlert: null,
  };
}

const spendByUser = new Map<number, EngineAiSpend>();
const loadStarted = new Set<number>();
const persistTimers = new Map<number, ReturnType<typeof setTimeout>>();
const lastBlockLogAt = new Map<number, number>();

function utcDay(): string {
  return new Date().toISOString().slice(0, 10);
}

function currentSpend(userId: number): EngineAiSpend {
  const day = utcDay();
  let s = spendByUser.get(userId);
  if (!s || s.day !== day) {
    s = freshSpend(day);
    spendByUser.set(userId, s);
  }
  return s;
}

/** Merge a persisted ai_engine_budget row into the in-process counters.
 *  Backward-compatible by construction: rows saved before the reserve
 *  existed have no reserveBlocked / protectedCents / generalCents
 *  fields, and Number(undefined) || 0 reads them as 0 — an old row
 *  loads cleanly and the lane split simply starts counting from the
 *  upgrade. Exported so the check suite can drive the merge directly
 *  (the DB load path itself is best-effort and unreachable in checks). */
export function applySavedEngineAiSpend(s: EngineAiSpend, saved: any): void {
  if (!saved || saved.day !== s.day) return;
  // Take the max so spend metered while the load was in flight is kept.
  s.cents = Math.max(s.cents, Number(saved.cents) || 0);
  s.calls = Math.max(s.calls, Number(saved.calls) || 0);
  s.blocked = Math.max(s.blocked, Number(saved.blocked) || 0);
  s.reserveBlocked = Math.max(s.reserveBlocked, Number(saved.reserveBlocked) || 0);
  s.fxReserveBlocked = Math.max(s.fxReserveBlocked || 0, Number(saved.fxReserveBlocked) || 0);
  s.fxCents = Math.max(s.fxCents || 0, Number(saved.fxCents) || 0);
  s.protectedCents = Math.max(s.protectedCents, Number(saved.protectedCents) || 0);
  s.generalCents = Math.max(s.generalCents, Number(saved.generalCents) || 0);
  // Pre-session rows have no session split: it starts at 0 and the
  // total cap still bounds the day (a mid-session upgrade can grant
  // at most the remaining pool, never more than the $3.50 cap).
  s.londonFxCents = Math.max(s.londonFxCents || 0, Number(saved.londonFxCents) || 0);
  s.nyFxCents = Math.max(s.nyFxCents || 0, Number(saved.nyFxCents) || 0);
  s.sessionBlocked = Math.max(s.sessionBlocked || 0, Number(saved.sessionBlocked) || 0);
  s.fxModelsCents = Math.max(s.fxModelsCents || 0, Number(saved.fxModelsCents) || 0);
  s.londonFxModelsCents = Math.max(s.londonFxModelsCents || 0, Number(saved.londonFxModelsCents) || 0);
  s.nyFxModelsCents = Math.max(s.nyFxModelsCents || 0, Number(saved.nyFxModelsCents) || 0);
  if (Array.isArray(saved.samples) && saved.samples.length > (s.samples?.length || 0)) {
    s.samples = saved.samples.filter((x: any) => x && Number.isFinite(Number(x.t))).slice(-240);
  }
  // Watchdog tightening survives a restart (it is the London guard);
  // a saved freeze is adopted only while still in force.
  if (Number(saved.watchdogUntil) > Date.now() && Number(saved.watchdogLevel) > (s.watchdogLevel || 0)) {
    s.watchdogLevel = Number(saved.watchdogLevel) || 0;
    s.watchdogGeneralCapCents = saved.watchdogGeneralCapCents ?? null;
    s.watchdogProtectedCapCents = saved.watchdogProtectedCapCents ?? null;
    s.watchdogUntil = Number(saved.watchdogUntil) || null;
    s.watchdogCulpritLane = saved.watchdogCulpritLane ?? null;
  }
  s.watchdogAlertCount = Math.max(s.watchdogAlertCount || 0, Number(saved.watchdogAlertCount) || 0);
  if (saved.watchdogLastAlert && !s.watchdogLastAlert) s.watchdogLastAlert = String(saved.watchdogLastAlert);
}

async function ensureLoaded(userId: number): Promise<void> {
  if (loadStarted.has(userId)) return;
  loadStarted.add(userId);
  try {
    const saved: any = await getRuntimeStateStrict('ai_engine_budget', String(userId));
    if (saved && saved.day === utcDay()) {
      applySavedEngineAiSpend(currentSpend(userId), saved);
    }
  } catch { /* best-effort: in-process counter still bounds this process */ }
}

function persistSoon(userId: number): void {
  if (persistTimers.has(userId)) return;
  const t = setTimeout(() => {
    persistTimers.delete(userId);
    try {
      const s = spendByUser.get(userId);
      if (s) saveRuntimeState('ai_engine_budget', String(userId), { ...s });
    } catch { /* best-effort */ }
  }, 5000);
  if (typeof (t as any).unref === 'function') (t as any).unref();
  persistTimers.set(userId, t);
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** Static tier thresholds (spend level at which each lane stops),
 *  before any watchdog tightening. 'fx' = the whole cap. */
function laneThresholds(cap: number, s?: EngineAiSpend, now: Date = new Date()): { fx: number; protected: number; general: number } {
  if (aiPoolSessionReservesEnabled() && s) {
    // Session mode: both non-FX tiers share one fence — total spend
    // may not cross into the money still reserved for the current /
    // upcoming sessions. Only released surplus is spendable.
    const fence = cap - sessionProtectedReserveCents(s, now);
    return { fx: cap, protected: fence, general: fence };
  }
  const reserve = aiBudgetReserveEnabled() ? engineAiBudgetReserveCents() : 0;
  const fxReserve = aiBudgetFxReserveEnabled() ? engineAiBudgetFxReserveCents() : 0;
  noteReserveConfig(reserve, cap);
  return { fx: cap, protected: cap - fxReserve, general: cap - reserve };
}

/** Cents still reserved for FX sessions at this moment — the money
 *  non-FX lanes (and FX outside its window) may not eat. Pre-London:
 *  both reserves. London: unspent London allowance + all of New
 *  York. Between sessions: New York. New York: unspent NY allowance
 *  (London surplus is released). After New York: nothing held. */
export function sessionProtectedReserveCents(s: { londonFxCents?: number; nyFxCents?: number }, now: Date = new Date()): number {
  const london = engineAiBudgetLondonReserveCents();
  const ny = engineAiBudgetNyReserveCents();
  const londonLeft = Math.max(0, london - (s.londonFxCents || 0));
  const nyLeft = Math.max(0, ny - (s.nyFxCents || 0));
  switch (aiPoolSessionPhase(now)) {
    case 'pre-london': return london + ny;
    case 'london': return londonLeft + ny;
    case 'pre-new-york': return ny;
    case 'new-york': return nyLeft;
    case 'post-new-york': return 0;
  }
}

/** Surplus-bucket spend: every metered cent that did NOT draw a
 *  session bucket (general + protected + FX outside its window +
 *  any legacy pre-session spend). Derived, never stored — the lane
 *  and session counters already partition the total. */
export function sessionSurplusSpendCents(s: { cents?: number; londonFxCents?: number; nyFxCents?: number }): number {
  return Math.max(0, (s.cents || 0) - (s.londonFxCents || 0) - (s.nyFxCents || 0));
}

/** Surplus actually RELEASED for spending at this moment: any cap
 *  above the reserve sum is surplus from day start; unused London
 *  money releases once New York opens (pre-new-york gap included);
 *  both leftovers release post-New York. Before that, released = 0
 *  (at the default $3.50 cap) — general lanes cannot eat the cap
 *  ahead of the sessions, by construction. */
export function sessionReleasedSurplusCents(
  s: { londonFxCents?: number; nyFxCents?: number },
  now: Date = new Date(),
): number {
  const london = engineAiBudgetLondonReserveCents();
  const ny = engineAiBudgetNyReserveCents();
  const londonLeft = Math.max(0, london - (s.londonFxCents || 0));
  const nyLeft = Math.max(0, ny - (s.nyFxCents || 0));
  const extra = Math.max(0, engineAiBudgetCents() - london - ny);
  switch (aiPoolSessionPhase(now)) {
    case 'pre-london':
    case 'london': return extra;
    case 'pre-new-york':
    case 'new-york': return extra + londonLeft;
    case 'post-new-york': return extra + londonLeft + nyLeft;
  }
}

/** Session balances for one user's spend record (health/feed/UI). */
export function aiPoolSessionBalances(s: EngineAiSpend, now: Date = new Date()) {
  const londonReserveCents = engineAiBudgetLondonReserveCents();
  const nyReserveCents = engineAiBudgetNyReserveCents();
  return {
    enabled: aiPoolSessionReservesEnabled(),
    phase: aiPoolSessionPhase(now),
    windows: aiPoolSessionWindows(),
    londonReserveCents,
    nyReserveCents,
    londonFxSpendCents: round3(s.londonFxCents || 0),
    nyFxSpendCents: round3(s.nyFxCents || 0),
    londonRemainingCents: round3(Math.max(0, londonReserveCents - (s.londonFxCents || 0))),
    nyRemainingCents: round3(Math.max(0, nyReserveCents - (s.nyFxCents || 0))),
    protectedReserveCents: round3(sessionProtectedReserveCents(s, now)),
    surplusSpendCents: round3(sessionSurplusSpendCents(s)),
    releasedSurplusCents: round3(sessionReleasedSurplusCents(s, now)),
    surplusRemainingCents: round3(Math.max(0,
      sessionReleasedSurplusCents(s, now) - sessionSurplusSpendCents(s))),
    sessionBlocked: s.sessionBlocked || 0,
  };
}

export interface AiPoolWatchdogStatus {
  enabled: boolean;
  level: number; // 0 normal · 1 tightened · 2 frozen until London
  culpritLane: string | null;
  culpritCents: number;
  burnCentsPerHour: number; // non-FX burn (the lanes it can tighten)
  hoursToLondon: number | null; // null once London has opened today
  londonOpenUtcHour: number;
  projectedRemainingAtLondonCents: number | null;
  /** Session-reserve mode (2026-12-14): both session projections +
   *  balances. projectedRemainingAtNewYorkCents assumes London spends
   *  its full remaining allowance — the honest NY-coverage number. */
  sessionReservesEnabled: boolean;
  sessionPhase: AiPoolSessionPhase;
  londonReserveCents: number;
  nyReserveCents: number;
  londonRemainingCents: number;
  nyRemainingCents: number;
  hoursToNewYork: number | null; // null once New York has opened today
  projectedRemainingAtNewYorkCents: number | null;
  projectedLondonFxSpendCents: number | null;
  projectedNyFxSpendCents: number | null;
  poolRemainingCents: number;
  fxReserveRemainingCents: number;
  tightenedUntil: string | null;
  alertCount: number;
  lastAlert: string | null;
  message: string;
}

function culpritOf(s: EngineAiSpend): { lane: string; cents: number } {
  // FX spend is the money doing its job — the culprit is whichever
  // non-FX lane ate the most of the pool.
  return s.protectedCents >= s.generalCents
    ? { lane: 'protected', cents: s.protectedCents }
    : { lane: 'general', cents: s.generalCents };
}

/** Non-FX burn rate (¢/hour) from the metering samples over the last
 *  2h; falls back to the average since the 00:00 UTC reset when the
 *  sample window is too thin (fresh restart). */
function nonFxBurnPerHour(s: EngineAiSpend, nowMs: number): number {
  const nonFx = s.protectedCents + s.generalCents;
  const samples = (s.samples || []).filter((x) => x.t <= nowMs && nowMs - x.t <= 2 * 3_600_000);
  if (samples.length >= 2) {
    const first = samples[0];
    const spanH = (nowMs - first.t) / 3_600_000;
    if (spanH >= 1 / 6) return Math.max(0, (nonFx - (first.protected + first.general)) / spanH);
  }
  const hoursSinceReset = (nowMs - Date.parse(`${s.day}T00:00:00.000Z`)) / 3_600_000;
  return hoursSinceReset >= 0.5 ? Math.max(0, nonFx / hoursSinceReset) : 0;
}

/** FX confirmation burn rate (¢/hour) from metering samples, for the
 *  session-spend projections. Falls back to the current session's
 *  spend over its elapsed window when samples are thin. */
function fxBurnPerHour(s: EngineAiSpend, nowMs: number): number {
  const samples = (s.samples || []).filter((x) => x.t <= nowMs && nowMs - x.t <= 2 * 3_600_000);
  if (samples.length >= 2) {
    const spanH = (nowMs - samples[0].t) / 3_600_000;
    if (spanH >= 1 / 6) return Math.max(0, ((s.fxCents || 0) - samples[0].fx) / spanH);
  }
  return 0;
}

/** The pool watchdog evaluation (2026-12-14). Projects the pool's
 *  remaining balance at London open from the non-FX burn rate; when
 *  London coverage is threatened it tightens the general/protected
 *  gates earlier — level 1 freezes general and drops protected to
 *  cap − 1.5×FX-reserve, level 2 freezes both at today's spend —
 *  held until London opens, never raising the cap, never touching
 *  the 'fx' lane, and alerts (throttled 1/hour/user) naming the
 *  culprit lane. Tightening only arms once spend is material
 *  (≥40% of cap) so an early-morning burst cannot freeze the night.
 *  Once armed it does not de-escalate before London (no oscillation);
 *  it clears at London open. Exported with an injectable clock so
 *  the check suite can drive pre-London scenarios deterministically. */
export function evaluateAiPoolWatchdog(userId: number, now: Date = new Date(), opts?: { dryRun?: boolean }): AiPoolWatchdogStatus {
  const s = currentSpend(userId);
  const cap = engineAiBudgetCents();
  const fxReserve = engineAiBudgetFxReserveCents();
  const londonHour = aiPoolLondonUtcHour();
  const nowMs = now.getTime();
  const remaining = Math.max(0, cap - s.cents);
  const sessionOn = aiPoolSessionReservesEnabled();
  const session = aiPoolSessionBalances(s, now);
  const fxRemaining = sessionOn
    ? Math.max(0, Math.min(session.protectedReserveCents, remaining))
    : Math.max(0, Math.min(fxReserve, remaining));
  const culprit = culpritOf(s);
  const burn = nonFxBurnPerHour(s, nowMs);
  const londonMs = Date.parse(`${s.day}T${String(londonHour).padStart(2, '0')}:00:00.000Z`);
  const preLondon = nowMs < londonMs;
  const hoursToLondon = preLondon ? (londonMs - nowMs) / 3_600_000 : null;
  const projectedRemaining = preLondon
    ? cap - (s.cents + burn * (hoursToLondon as number))
    : null;
  const w = session.windows;
  const nyMs = Date.parse(`${s.day}T${String(w.nyStartUtcHour).padStart(2, '0')}:00:00.000Z`);
  const hoursToNy = nowMs < nyMs ? (nyMs - nowMs) / 3_600_000 : null;
  // NY coverage projection: non-FX burn until NY open, plus London
  // spending its full remaining allowance (its money to spend).
  const projectedAtNy = hoursToNy === null ? null
    : cap - s.cents - burn * hoursToNy
      - (session.phase === 'pre-london' || session.phase === 'london' ? session.londonRemainingCents : 0);
  const fxBurn = fxBurnPerHour(s, nowMs);
  const hoursLeftIn = (endHour: number) => Math.max(0,
    (Date.parse(`${s.day}T${String(endHour).padStart(2, '0')}:00:00.000Z`) - nowMs) / 3_600_000);
  const projectedLondonFx = session.phase === 'london'
    ? Math.min(session.londonReserveCents, session.londonFxSpendCents + fxBurn * hoursLeftIn(w.londonEndUtcHour))
    : null;
  const projectedNyFx = session.phase === 'new-york'
    ? Math.min(session.nyReserveCents, session.nyFxSpendCents + fxBurn * hoursLeftIn(w.nyEndUtcHour))
    : null;

  const status = (message: string): AiPoolWatchdogStatus => ({
    enabled: aiPoolWatchdogEnabled(),
    level: s.watchdogUntil && s.watchdogUntil > nowMs ? (s.watchdogLevel || 0) : 0,
    culpritLane: s.watchdogCulpritLane || culprit.lane,
    culpritCents: round3(culprit.cents),
    burnCentsPerHour: round3(burn),
    hoursToLondon: hoursToLondon === null ? null : round3(hoursToLondon),
    londonOpenUtcHour: londonHour,
    projectedRemainingAtLondonCents: projectedRemaining === null ? null : round3(projectedRemaining),
    sessionReservesEnabled: sessionOn,
    sessionPhase: session.phase,
    londonReserveCents: session.londonReserveCents,
    nyReserveCents: session.nyReserveCents,
    londonRemainingCents: session.londonRemainingCents,
    nyRemainingCents: session.nyRemainingCents,
    hoursToNewYork: hoursToNy === null ? null : round3(hoursToNy),
    projectedRemainingAtNewYorkCents: projectedAtNy === null ? null : round3(projectedAtNy),
    projectedLondonFxSpendCents: projectedLondonFx === null ? null : round3(projectedLondonFx),
    projectedNyFxSpendCents: projectedNyFx === null ? null : round3(projectedNyFx),
    poolRemainingCents: round3(remaining),
    fxReserveRemainingCents: round3(fxRemaining),
    tightenedUntil: s.watchdogUntil && s.watchdogUntil > nowMs ? new Date(s.watchdogUntil).toISOString() : null,
    alertCount: s.watchdogAlertCount || 0,
    lastAlert: s.watchdogLastAlert || null,
    message,
  });

  if (!aiPoolWatchdogEnabled() || (!sessionOn && cap < fxReserve * 2)) return status('pool watchdog off — static FX/protected/general tiers apply');
  if (opts?.dryRun) return status(sessionOn
    ? (s.watchdogLevel > 0 && s.watchdogUntil && s.watchdogUntil > nowMs
      ? `watchdog level ${s.watchdogLevel}: non-FX lanes frozen to protect session reserves; culprit lane ${s.watchdogCulpritLane || culprit.lane}; London ${session.londonRemainingCents}¢ / New York ${session.nyRemainingCents}¢ remaining`
      : `pool healthy: ${round3(remaining)}¢ of ${cap}¢ left; London reserve ${session.londonRemainingCents}¢ of ${session.londonReserveCents}¢, New York reserve ${session.nyRemainingCents}¢ of ${session.nyReserveCents}¢ (${session.phase}), non-FX burn ${round3(burn)}¢/h`)
    : (s.watchdogLevel > 0
      ? `watchdog level ${s.watchdogLevel}: general/protected tightened until London; culprit lane ${s.watchdogCulpritLane || culprit.lane}; FX reserve ${round3(fxRemaining)}¢ intact`
      : `pool healthy: ${round3(remaining)}¢ left, FX reserve ${round3(fxRemaining)}¢ intact, non-FX burn ${round3(burn)}¢/h`));
  s.watchdogLastEvalAt = nowMs;

  // London has opened: any pre-London tightening expires; the tiers
  // (protected stops at cap − FX reserve) guard the rest of the day.
  if (s.watchdogUntil && nowMs >= s.watchdogUntil) {
    s.watchdogLevel = 0;
    s.watchdogGeneralCapCents = null;
    s.watchdogProtectedCapCents = null;
    s.watchdogUntil = null;
    persistSoon(userId);
  }

  const target = fxReserve * 1.5; // London coverage we want in hand
  // Session mode: coverage is threatened when the projection at the
  // next session open falls below that session's reserve (London:
  // both reserves must be in hand; New York: its $1.50, assuming
  // London spends its full allowance). The static session fence
  // already blocks non-FX lanes from the reserves — the watchdog
  // freeze + alert is the belt on top, and it names the culprit when
  // legacy/pre-upgrade spend has already eaten into a reserve.
  const sessionThreatened = sessionOn && (
    (session.phase === 'pre-london'
      && ((projectedRemaining as number) < session.londonReserveCents + session.nyReserveCents
        || remaining < session.londonReserveCents + session.nyReserveCents))
    || ((session.phase === 'london' || session.phase === 'pre-new-york')
      && ((projectedAtNy as number) < session.nyReserveCents
        || remaining < session.protectedReserveCents)));
  const nextSessionMs = session.phase === 'pre-london' ? londonMs
    : (session.phase === 'london' || session.phase === 'pre-new-york') ? nyMs : null;
  let wantLevel = 0;
  if (sessionOn) {
    if (sessionThreatened && nextSessionMs !== null) wantLevel = 2;
  } else if (preLondon && s.cents >= cap * 0.4) {
    if ((projectedRemaining as number) < fxReserve || remaining < target) wantLevel = 2;
    else if ((projectedRemaining as number) < target) wantLevel = 1;
  }
  const escalated = wantLevel > (s.watchdogLevel || 0);
  if (escalated) {
    s.watchdogLevel = wantLevel;
    s.watchdogUntil = sessionOn && nextSessionMs !== null ? nextSessionMs : londonMs;
    s.watchdogCulpritLane = culprit.lane;
    // Freeze at today's spend — but never LOOSEN past the tier
    // threshold, and never raise a freeze already in force.
    const t = laneThresholds(cap, s, now);
    const freeze = (current: number | null, ceiling: number) =>
      Math.min(current ?? Number.POSITIVE_INFINITY, ceiling, s.cents);
    if (wantLevel >= 1) {
      s.watchdogGeneralCapCents = freeze(s.watchdogGeneralCapCents, t.general);
      s.watchdogProtectedCapCents = wantLevel >= 2
        ? freeze(s.watchdogProtectedCapCents, t.protected)
        : Math.min(s.watchdogProtectedCapCents ?? Number.POSITIVE_INFINITY, cap - target);
    }
    persistSoon(userId);
  }

  const drained = sessionOn ? remaining < session.protectedReserveCents / 2 : remaining < fxReserve / 2;
  const lowBeforeLondon = sessionOn ? sessionThreatened : (preLondon && remaining < target);
  if ((escalated || lowBeforeLondon || drained) && nowMs - (s.watchdogLastAlertAt || 0) >= 3_600_000) {
    s.watchdogLastAlertAt = nowMs;
    s.watchdogAlertCount = (s.watchdogAlertCount || 0) + 1;
    const msg = sessionOn
      ? `[ai-pool-watchdog] user ${userId}: pool ${round3(s.cents)}¢/${cap}¢ spent, ${round3(remaining)}¢ left; `
        + `London reserve ${session.londonRemainingCents}¢ of ${session.londonReserveCents}¢, New York reserve ${session.nyRemainingCents}¢ of ${session.nyReserveCents}¢ (${session.phase}); `
        + `lane spend fx=${round3(s.fxCents)}¢ (London ${session.londonFxSpendCents}¢ / NY ${session.nyFxSpendCents}¢) protected=${round3(s.protectedCents)}¢ general=${round3(s.generalCents)}¢ — culprit lane: ${culprit.lane} (${round3(culprit.cents)}¢); `
        + `non-FX burn ${round3(burn)}¢/h`
        + (preLondon ? `, projected ${round3(projectedRemaining as number)}¢ left at London (${String(londonHour).padStart(2, '0')}:00 UTC)` : '')
        + (projectedAtNy !== null ? `, projected ${round3(projectedAtNy)}¢ left at New York (${String(w.nyStartUtcHour).padStart(2, '0')}:00 UTC, London spending its full allowance)` : '')
        + (s.watchdogLevel > 0 ? `; watchdog level ${s.watchdogLevel} — non-FX lanes frozen until the next session, FX session allowances untouched, cap unchanged` : '; no tightening yet')
      : `[ai-pool-watchdog] user ${userId}: pool ${round3(s.cents)}¢/${cap}¢ spent, ${round3(remaining)}¢ left (FX reserve intact: ${round3(fxRemaining)}¢ of ${fxReserve}¢); `
        + `lane spend fx=${round3(s.fxCents)}¢ protected=${round3(s.protectedCents)}¢ general=${round3(s.generalCents)}¢ — culprit lane: ${culprit.lane} (${round3(culprit.cents)}¢); `
        + `non-FX burn ${round3(burn)}¢/h`
        + (preLondon ? `, projected ${round3(projectedRemaining as number)}¢ left at London (${String(londonHour).padStart(2, '0')}:00 UTC, ${round3(hoursToLondon as number)}h away)` : ', London already open')
        + (s.watchdogLevel > 0 ? `; watchdog level ${s.watchdogLevel} — general/protected tightened until London, FX confirmations untouched, cap unchanged` : '; no tightening yet');
    s.watchdogLastAlert = msg;
    console.warn(msg);
    persistSoon(userId);
    return status(msg);
  }
  return status(sessionOn
    ? (s.watchdogLevel > 0 && s.watchdogUntil && s.watchdogUntil > nowMs
      ? `watchdog level ${s.watchdogLevel}: non-FX lanes frozen to protect session reserves; culprit lane ${s.watchdogCulpritLane || culprit.lane}; London ${session.londonRemainingCents}¢ / New York ${session.nyRemainingCents}¢ remaining`
      : `pool healthy: ${round3(remaining)}¢ of ${cap}¢ left; London reserve ${session.londonRemainingCents}¢ of ${session.londonReserveCents}¢, New York reserve ${session.nyRemainingCents}¢ of ${session.nyReserveCents}¢ (${session.phase}), non-FX burn ${round3(burn)}¢/h`)
    : (s.watchdogLevel > 0
      ? `watchdog level ${s.watchdogLevel}: general/protected tightened until London (${String(londonHour).padStart(2, '0')}:00 UTC); culprit lane ${s.watchdogCulpritLane || culprit.lane}; FX reserve ${round3(fxRemaining)}¢ intact`
      : `pool healthy: ${round3(remaining)}¢ left, FX reserve ${round3(fxRemaining)}¢ intact, non-FX burn ${round3(burn)}¢/h`));
}

/** One watchdog sweep over every tracked user (the 5-min timer and
 *  the check suite drive this; the gate also evaluates lazily). */
export function runAiPoolWatchdogTick(now: Date = new Date()): AiPoolWatchdogStatus[] {
  if (!aiPoolWatchdogEnabled()) return [];
  const out: AiPoolWatchdogStatus[] = [];
  spendByUser.forEach((_s, userId) => {
    try { out.push(evaluateAiPoolWatchdog(userId, now)); } catch { /* watchdog never breaks the pool */ }
  });
  return out;
}

let poolWatchdogStarted = false;
/** Start the 5-minute pool watchdog tick. Idempotent; never throws.
 *  Kill switch AI_POOL_WATCHDOG=off (checked every tick, so flipping
 *  it stops tightening without a restart). */
export function startAiPoolWatchdog(): void {
  if (poolWatchdogStarted) return;
  poolWatchdogStarted = true;
  const tick = () => { try { runAiPoolWatchdogTick(); } catch (e: any) { console.error('[ai-pool-watchdog] tick failed (non-fatal):', e?.message || e); } };
  const t = setInterval(tick, 5 * 60_000);
  if (typeof (t as any).unref === 'function') (t as any).unref();
  console.log('[ai-pool-watchdog] started — session reserve (London $2.00 / New York $1.50) coverage checks every 5 min (AI_POOL_WATCHDOG=off kills it; AI_POOL_SESSION_RESERVES=off reverts to the $2 pool).');
}

/** The gate verdict for one prospective engine AI call. reserveBlocked
 *  is true only when the call was refused BY A RESERVE — a lower tier
 *  stopped while a higher tier still had room — as opposed to a plain
 *  cap stop, so callers can count the protection separately
 *  (noteEngineAiBudgetBlock's reserve flag). blockedBy names which
 *  fence stopped it, for logs. */
export interface EngineAiBudgetGateResult {
  allowed: boolean; reserveBlocked: boolean;
  /** True when a session reserve / session cap stopped the call. */
  sessionBlocked: boolean;
  blockedBy: 'cap' | 'reserve' | 'fx-reserve' | 'watchdog'
    | 'london-reserve' | 'ny-reserve' | 'london-session-cap' | 'ny-session-cap'
    | 'fx-models-cap' | 'fx-models-hold' | null;
}

/** Full gate: may this user buy another engine AI call in this lane
 *  today? Session mode (default, see header): FX confirmations spend
 *  their session allowance inside its window ($2.00 London / $1.50
 *  New York, no borrowing across sessions); every other lane — and
 *  FX outside a window — may spend only released surplus, never the
 *  money still reserved for a current/upcoming session. Legacy mode
 *  (AI_POOL_SESSION_RESERVES=off): three tiers, 'fx' spends the whole
 *  $2 pool, 'protected' stops at cap − FX reserve, 'general' at
 *  cap − reserve. An armed watchdog tightens non-FX gates earlier
 *  still in both modes. Always allowed when the kill switch is off.
 *  Fails OPEN on any internal error — a budget-store hiccup must
 *  never halt confirmations; only a positively-known exhausted
 *  budget (or reserve) blocks, and every block is the same typed
 *  budget refusal the degrade layer turns into rules-only. */
export async function engineAiBudgetGate(userId: number, lane: EngineAiLane = 'general', now: Date = new Date()): Promise<EngineAiBudgetGateResult> {
  if (!aiCostDisciplineEnabled()) return { allowed: true, reserveBlocked: false, sessionBlocked: false, blockedBy: null };
  try {
    const cap = engineAiBudgetCents();
    if (cap <= 0) return { allowed: false, reserveBlocked: false, sessionBlocked: false, blockedBy: 'cap' };
    await ensureLoaded(userId);
    const s = currentSpend(userId);
    // Session mode has NO total-spend pre-check: the buckets are the
    // accounting (Dec 15 — a total ≥ cap from surplus/legacy spend
    // must not strand the London/NY money). Legacy mode keeps it.
    if (!aiPoolSessionReservesEnabled() && s.cents >= cap) {
      return { allowed: false, reserveBlocked: false, sessionBlocked: false, blockedBy: 'cap' };
    }
    if (aiPoolSessionReservesEnabled()) {
      if (aiPoolWatchdogEnabled() && now.getTime() - (s.watchdogLastEvalAt || 0) >= 5 * 60_000) {
        try { evaluateAiPoolWatchdog(userId, now); } catch { /* gate still applies the session fences */ }
      }
      const phase = aiPoolSessionPhase(now);
      const session = aiPoolSessionBalances(s, now);
      if (lane === 'fx' && phase === 'london') {
        return session.londonFxSpendCents >= session.londonReserveCents
          ? { allowed: false, reserveBlocked: true, sessionBlocked: true, blockedBy: 'london-session-cap' }
          : { allowed: true, reserveBlocked: false, sessionBlocked: false, blockedBy: null };
      }
      if (lane === 'fx' && phase === 'new-york') {
        return session.nyFxSpendCents >= session.nyReserveCents
          ? { allowed: false, reserveBlocked: true, sessionBlocked: true, blockedBy: 'ny-session-cap' }
          : { allowed: true, reserveBlocked: false, sessionBlocked: false, blockedBy: null };
      }
      if (lane === 'fx-models' && (phase === 'london' || phase === 'new-york')) {
        // Shadow sub-lane: may draw the live session bucket, but its
        // own per-session + daily caps bind first, and it stops while
        // the bucket still holds the confirm hold — confirmations and
        // the FX scan own the tail and are never starved by shadow.
        const modelSessionSpend = phase === 'london' ? (s.londonFxModelsCents || 0) : (s.nyFxModelsCents || 0);
        const bucketRemaining = phase === 'london' ? session.londonRemainingCents : session.nyRemainingCents;
        if (modelSessionSpend >= fxModelsSessionCapCents() || (s.fxModelsCents || 0) >= fxModelsDailyCapCents()) {
          return { allowed: false, reserveBlocked: true, sessionBlocked: true, blockedBy: 'fx-models-cap' };
        }
        if (bucketRemaining <= fxModelsConfirmHoldCents()) {
          return { allowed: false, reserveBlocked: true, sessionBlocked: true, blockedBy: 'fx-models-hold' };
        }
        return { allowed: true, reserveBlocked: false, sessionBlocked: false, blockedBy: null };
      }
      if (lane === 'fx-models' && (s.fxModelsCents || 0) >= fxModelsDailyCapCents()) {
        return { allowed: false, reserveBlocked: true, sessionBlocked: true, blockedBy: 'fx-models-cap' };
      }
      // Non-FX lanes always, FX outside its window: the SURPLUS
      // bucket only, and only the part already released. Non-FX
      // lanes stop the FX-priority hold (50¢, the old FX reserve)
      // short of the released surplus so out-of-window MT5
      // confirmations are never starved by the 24/7 lanes racing a
      // release (Dec 15: general burned the noon release by 17:00).
      const released = sessionReleasedSurplusCents(s, now);
      const surplusSpend = sessionSurplusSpendCents(s);
      const fxHold = lane === 'fx' ? 0 : Math.min(engineAiBudgetFxReserveCents(), released);
      let blockedBy: EngineAiBudgetGateResult['blockedBy'] =
        phase === 'pre-london' || phase === 'london' ? 'london-reserve' : 'ny-reserve';
      if (lane !== 'fx' && aiPoolWatchdogEnabled() && s.watchdogUntil && s.watchdogUntil > now.getTime()) {
        const tightened = lane === 'protected' ? s.watchdogProtectedCapCents : s.watchdogGeneralCapCents;
        if (tightened !== null && s.cents >= tightened) {
          return { allowed: false, reserveBlocked: true, sessionBlocked: true, blockedBy: 'watchdog' };
        }
      }
      if (surplusSpend >= released - fxHold) {
        return { allowed: false, reserveBlocked: true, sessionBlocked: true, blockedBy };
      }
      return { allowed: true, reserveBlocked: false, sessionBlocked: false, blockedBy: null };
    }
    if (lane === 'fx-models' && (s.fxModelsCents || 0) >= fxModelsDailyCapCents()) {
      return { allowed: false, reserveBlocked: true, sessionBlocked: false, blockedBy: 'fx-models-cap' };
    }
    if (lane !== 'fx' && aiBudgetReserveEnabled()) {
      // Lazy watchdog evaluation (throttled) so tightening arms even
      // between timer ticks; the timer covers idle users/alerts.
      if (aiPoolWatchdogEnabled() && now.getTime() - (s.watchdogLastEvalAt || 0) >= 5 * 60_000) {
        try { evaluateAiPoolWatchdog(userId, now); } catch { /* gate still applies the static tiers */ }
      }
      const t = laneThresholds(cap, s, now);
      // Legacy mode: fx-models rides the protected threshold (stops
      // at cap − FX reserve) under its own daily cap above.
      let threshold = lane === 'protected' || lane === 'fx-models' ? t.protected : t.general;
      let blockedBy: EngineAiBudgetGateResult['blockedBy'] = lane === 'protected' || lane === 'fx-models' ? 'fx-reserve' : 'reserve';
      const tightened = lane === 'protected' || lane === 'fx-models' ? s.watchdogProtectedCapCents : s.watchdogGeneralCapCents;
      if (aiPoolWatchdogEnabled() && tightened !== null && s.watchdogUntil && s.watchdogUntil > now.getTime() && tightened < threshold) {
        threshold = tightened;
        blockedBy = 'watchdog';
      }
      if (s.cents >= threshold) return { allowed: false, reserveBlocked: true, sessionBlocked: false, blockedBy };
    }
    return { allowed: true, reserveBlocked: false, sessionBlocked: false, blockedBy: null };
  } catch {
    return { allowed: true, reserveBlocked: false, sessionBlocked: false, blockedBy: null };
  }
}

/** True when another engine confirmation may be bought for this user
 *  today in the given lane (default 'general' — the stricter lane, so
 *  pre-reserve call sites keep working unchanged). Thin wrapper over
 *  engineAiBudgetGate for callers that do not count reserve blocks. */
export async function engineAiBudgetAllows(userId: number, lane: EngineAiLane = 'general'): Promise<boolean> {
  return (await engineAiBudgetGate(userId, lane)).allowed;
}

/** Meter one answered confirmation (units > 1 for deep-reasoning's passes).
 *  No-op when the kill switch is off. Callers meter only real answers —
 *  aiError verdicts are not billed and are not metered. The lane feeds
 *  the per-lane spend split (culprit attribution) and the watchdog's
 *  burn samples; the pool total (cents/calls) is identical whichever
 *  lane meters. */
export function meterEngineAiConfirmation(userId: number, units = 1, lane: EngineAiLane = 'general', now: Date = new Date()): void {
  if (!aiCostDisciplineEnabled()) return;
  const u = Math.max(1, Math.floor(Number(units) || 1));
  const s = currentSpend(userId);
  const cost = engineAiEstCentsPerCall() * u;
  s.cents += cost;
  s.calls += u;
  if (lane === 'fx' || lane === 'fx-models') {
    s.fxCents += cost;
    // Session attribution: FX spend inside a window draws that
    // session's allowance down; outside a window it draws surplus.
    // fx-models meters identically (bucket identity holds) plus its
    // own sub-counters for the per-session/daily shadow caps.
    const phase = aiPoolSessionPhase(now);
    if (phase === 'london') s.londonFxCents = (s.londonFxCents || 0) + cost;
    else if (phase === 'new-york') s.nyFxCents = (s.nyFxCents || 0) + cost;
    if (lane === 'fx-models') {
      s.fxModelsCents = (s.fxModelsCents || 0) + cost;
      if (phase === 'london') s.londonFxModelsCents = (s.londonFxModelsCents || 0) + cost;
      else if (phase === 'new-york') s.nyFxModelsCents = (s.nyFxModelsCents || 0) + cost;
    }
  }
  else if (lane === 'protected') s.protectedCents += cost;
  else s.generalCents += cost;
  const nowMs = now.getTime();
  if (!Array.isArray(s.samples)) s.samples = [];
  const last = s.samples[s.samples.length - 1];
  if (!last || nowMs - last.t >= 30_000) {
    s.samples.push({ t: nowMs, fx: s.fxCents, protected: s.protectedCents, general: s.generalCents });
    while (s.samples.length > 240 || (s.samples.length > 0 && nowMs - s.samples[0].t > 3 * 3_600_000)) s.samples.shift();
  }
  persistSoon(userId);
}

/** Today's metered spend + pool balances for observability (health,
 *  the MT5 decision feed, checks): pool remaining, FX reserve
 *  remaining, the per-lane spend split, tier thresholds, and the
 *  watchdog status. */
export function engineAiSpendToday(userId: number, now: Date = new Date()) {
  const s = currentSpend(userId);
  const cap = engineAiBudgetCents();
  const remaining = Math.max(0, cap - s.cents);
  const sessionOn = aiPoolSessionReservesEnabled();
  const session = aiPoolSessionBalances(s, now);
  const fxReserve = sessionOn
    ? session.londonReserveCents + session.nyReserveCents
    : engineAiBudgetFxReserveCents();
  return {
    cents: round3(s.cents), calls: s.calls, blocked: s.blocked,
    capCents: cap,
    poolRemainingCents: round3(remaining),
    reserveBlocked: s.reserveBlocked,
    fxReserveBlocked: s.fxReserveBlocked || 0,
    fxCents: round3(s.fxCents || 0),
    protectedCents: round3(s.protectedCents),
    generalCents: round3(s.generalCents),
    fxModelsCents: round3(s.fxModelsCents || 0),
    londonFxModelsCents: round3(s.londonFxModelsCents || 0),
    nyFxModelsCents: round3(s.nyFxModelsCents || 0),
    fxModelsSessionCapCents: fxModelsSessionCapCents(),
    fxModelsDailyCapCents: fxModelsDailyCapCents(),
    fxModelsConfirmHoldCents: fxModelsConfirmHoldCents(),
    laneSpendCents: { fx: round3(s.fxCents || 0), fxModels: round3(s.fxModelsCents || 0), protected: round3(s.protectedCents), general: round3(s.generalCents) },
    reserveCents: engineAiBudgetReserveCents(),
    reserveEnabled: aiBudgetReserveEnabled(),
    fxReserveCents: fxReserve,
    fxReserveEnabled: aiBudgetFxReserveEnabled(),
    // Session mode: the reserve remaining IS the bucket balance FX
    // can still spend in-window — not min(bucket, cap − total),
    // which read 0 on Dec 15 while 344¢ of bucket sat unusable.
    fxReserveRemainingCents: round3(sessionOn
      ? session.protectedReserveCents
      : Math.max(0, Math.min(fxReserve, remaining))),
    sessionReservesEnabled: sessionOn,
    session,
    sessionPhase: session.phase,
    londonReserveCents: session.londonReserveCents,
    nyReserveCents: session.nyReserveCents,
    londonFxCents: session.londonFxSpendCents,
    nyFxCents: session.nyFxSpendCents,
    londonRemainingCents: session.londonRemainingCents,
    nyRemainingCents: session.nyRemainingCents,
    surplusSpendCents: session.surplusSpendCents,
    releasedSurplusCents: session.releasedSurplusCents,
    surplusRemainingCents: session.surplusRemainingCents,
    sessionBlocked: session.sessionBlocked,
    laneThresholdCents: laneThresholds(cap, s, now),
    watchdog: evaluateAiPoolWatchdog(userId, now, { dryRun: true }),
  };
}

/** Async pool status for API surfaces: loads the persisted counters
 *  first (a fresh restart must not show an empty pool), then returns
 *  the same balances engineAiSpendToday reports. */
export async function engineAiPoolStatus(userId: number) {
  try { await ensureLoaded(userId); } catch { /* in-process counters still answer */ }
  try { evaluateAiPoolWatchdog(userId); } catch { /* balances still answer */ }
  return engineAiSpendToday(userId);
}

/** One-line pool summary for the daily report hook. */
export function aiPoolDailyReportLine(userId: number): string {
  const p = engineAiSpendToday(userId);
  const wd = p.watchdog;
  if (p.sessionReservesEnabled) {
    return `AI pool: $${(p.poolRemainingCents / 100).toFixed(2)} of $${(p.capCents / 100).toFixed(2)} left `
      + `(London $${(p.londonRemainingCents / 100).toFixed(2)} of $${(p.londonReserveCents / 100).toFixed(2)} / New York $${(p.nyRemainingCents / 100).toFixed(2)} of $${(p.nyReserveCents / 100).toFixed(2)} remaining, ${p.sessionPhase}; `
      + `lane spend fx ${p.fxCents}¢ / protected ${p.protectedCents}¢ / general ${p.generalCents}¢; `
      + `${p.blocked} budget-blocked calls today)`
      + (wd.level > 0 ? ` — watchdog level ${wd.level}, culprit lane ${wd.culpritLane}, non-FX lanes frozen to protect session reserves` : ' — watchdog normal');
  }
  return `AI pool: $${(p.poolRemainingCents / 100).toFixed(2)} of $${(p.capCents / 100).toFixed(2)} left `
    + `(FX reserve $${(p.fxReserveRemainingCents / 100).toFixed(2)} intact; lane spend fx ${p.fxCents}¢ / protected ${p.protectedCents}¢ / general ${p.generalCents}¢; `
    + `${p.blocked} budget-blocked calls today)`
    + (wd.level > 0 ? ` — watchdog level ${wd.level}, culprit lane ${wd.culpritLane}, general/protected tightened until London` : ' — watchdog normal');
}

/** Record one budget-blocked engine call (the gate refused to buy it).
 *  Counted separately from metered spend — a blocked call costs nothing —
 *  and surfaced on /api/health so a capped engine is visible at a glance
 *  instead of looking like a provider outage. opts.reserve marks a
 *  lower-tier call stopped by a reserve while a higher tier still had
 *  room; opts.fxReserve marks the FX-reserve/watchdog subset. Both
 *  count in blocked too (reserveBlocked is the subset). */
export function noteEngineAiBudgetBlock(userId: number, opts?: { reserve?: boolean; fxReserve?: boolean; session?: boolean }): void {
  if (!aiCostDisciplineEnabled()) return;
  const s = currentSpend(userId);
  s.blocked += 1;
  if (opts?.reserve) s.reserveBlocked += 1;
  if (opts?.fxReserve) s.fxReserveBlocked = (s.fxReserveBlocked || 0) + 1;
  if (opts?.session) s.sessionBlocked = (s.sessionBlocked || 0) + 1;
  persistSoon(userId);
}

/** The error thrown by the shared AI client layer when an engine-marked
 *  call is budget-blocked. Deliberately shaped like the provider failure
 *  callers already handle — an Error with a numeric `status` (402, the
 *  exhausted-credits failure mode this cap exists to prevent) thrown out of
 *  chat.completions.create — so every engine's existing try/catch,
 *  fail-open, and fail-closed behavior applies unchanged. The marker
 *  properties (aiErrorStatus 'budget', budgetBlocked) are for logs and
 *  telemetry only; they do not change caller control flow. */
function poolSplitLabel(): string {
  return aiPoolSessionReservesEnabled()
    ? ` — London $${(engineAiBudgetLondonReserveCents() / 100).toFixed(2)} / New York $${(engineAiBudgetNyReserveCents() / 100).toFixed(2)} session reserves`
    : '';
}

export function engineAiBudgetError(): Error & { status: number; aiErrorStatus: string; budgetBlocked: boolean } {
  const err: any = new Error(
    `402 Insufficient credits — daily AI budget reached (engine AI spend cap of $${(engineAiBudgetCents() / 100).toFixed(2)}/day across all engines${poolSplitLabel()}). Engine AI calls resume at 00:00 UTC.`,
  );
  err.status = 402;
  err.aiErrorStatus = 'budget';
  err.budgetBlocked = true;
  return err;
}

/** Platform-wide view of today's engine-budget counters for /api/health:
 *  aggregates the same in-process per-user counters the gate consults (no
 *  parallel surface). Spend is per-user capped; the totals show how much
 *  of the pool the whole platform's engines have drawn today. */
export function engineAiBudgetSummary() {
  const day = utcDay();
  let users = 0, cents = 0, calls = 0, blocked = 0, reserveBlocked = 0, fxReserveBlocked = 0;
  let fxCents = 0, protectedCents = 0, generalCents = 0;
  let londonFxCents = 0, nyFxCents = 0, sessionBlocked = 0, sessionReserveRemaining = 0;
  let surplusSpend = 0, releasedSurplus = 0;
  let watchdogUsersTightened = 0, watchdogMaxLevel = 0, watchdogAlertsToday = 0;
  let watchdogLastAlert: string | null = null;
  spendByUser.forEach((s) => {
    if (s.day !== day) return;
    users++;
    cents += s.cents;
    calls += s.calls;
    blocked += s.blocked;
    reserveBlocked += s.reserveBlocked;
    fxReserveBlocked += s.fxReserveBlocked || 0;
    fxCents += s.fxCents || 0;
    protectedCents += s.protectedCents;
    generalCents += s.generalCents;
    londonFxCents += s.londonFxCents || 0;
    nyFxCents += s.nyFxCents || 0;
    sessionBlocked += s.sessionBlocked || 0;
    sessionReserveRemaining += sessionProtectedReserveCents(s);
    surplusSpend += sessionSurplusSpendCents(s);
    releasedSurplus += sessionReleasedSurplusCents(s);
    if ((s.watchdogLevel || 0) > 0 && s.watchdogUntil && s.watchdogUntil > Date.now()) watchdogUsersTightened++;
    watchdogMaxLevel = Math.max(watchdogMaxLevel, s.watchdogLevel || 0);
    watchdogAlertsToday += s.watchdogAlertCount || 0;
    if (s.watchdogLastAlert) watchdogLastAlert = s.watchdogLastAlert;
  });
  const cap = engineAiBudgetCents();
  const sessionOn = aiPoolSessionReservesEnabled();
  const fxReserve = sessionOn
    ? engineAiBudgetLondonReserveCents() + engineAiBudgetNyReserveCents()
    : engineAiBudgetFxReserveCents();
  return {
    enabled: aiCostDisciplineEnabled(),
    allEngines: aiBudgetAllEnginesEnabled(),
    capCentsPerUser: cap,
    estCentsPerCall: engineAiEstCentsPerCall(),
    usersTracked: users,
    spendCentsToday: round3(cents),
    poolRemainingCentsToday: round3(Math.max(0, cap * users - cents)),
    callsToday: calls,
    blockedToday: blocked,
    reserveCents: engineAiBudgetReserveCents(),
    reserveEnabled: aiBudgetReserveEnabled(),
    reserveBlockedToday: reserveBlocked,
    fxReserveCents: fxReserve,
    fxReserveEnabled: aiBudgetFxReserveEnabled(),
    fxReserveBlockedToday: fxReserveBlocked,
    fxReserveRemainingCentsToday: round3(sessionOn
      ? sessionReserveRemaining
      : Math.max(0, Math.min(fxReserve * users, cap * users - cents))),
    sessionReservesEnabled: sessionOn,
    sessionPhase: aiPoolSessionPhase(),
    sessionWindows: aiPoolSessionWindows(),
    londonReserveCents: engineAiBudgetLondonReserveCents(),
    nyReserveCents: engineAiBudgetNyReserveCents(),
    londonFxSpendCentsToday: round3(londonFxCents),
    nyFxSpendCentsToday: round3(nyFxCents),
    londonRemainingCentsPerUser: round3(Math.max(0, engineAiBudgetLondonReserveCents() - (users ? londonFxCents / users : 0))),
    nyRemainingCentsPerUser: round3(Math.max(0, engineAiBudgetNyReserveCents() - (users ? nyFxCents / users : 0))),
    sessionBlockedToday: sessionBlocked,
    surplusSpendCentsToday: round3(surplusSpend),
    releasedSurplusCentsToday: round3(releasedSurplus),
    surplusRemainingCentsToday: round3(Math.max(0, releasedSurplus - surplusSpend)),
    fxSpendCentsToday: round3(fxCents),
    protectedSpendCentsToday: round3(protectedCents),
    generalSpendCentsToday: round3(generalCents),
    laneSpendCentsToday: { fx: round3(fxCents), protected: round3(protectedCents), general: round3(generalCents) },
    laneThresholdCents: laneThresholds(cap, freshSpend(day)),
    watchdog: {
      enabled: aiPoolWatchdogEnabled(),
      londonOpenUtcHour: aiPoolLondonUtcHour(),
      nyOpenUtcHour: aiPoolSessionWindows().nyStartUtcHour,
      usersTightened: watchdogUsersTightened,
      maxLevel: watchdogMaxLevel,
      alertsToday: watchdogAlertsToday,
      lastAlert: watchdogLastAlert,
    },
  };
}

/** The fail-closed verdict returned when the budget is exhausted. Same shape
 *  the engine already produces on a 402 (confirmed:false, aiConfidence:0,
 *  aiError:true → routes.ts refuses the unverified trade and suppresses the
 *  advisory override), distinguished by aiErrorStatus 'budget', the
 *  'ai-budget-gate' model label, and the "daily AI budget reached" reason. */
export function engineAiBudgetVerdict(): any {
  return {
    confirmed: false,
    aiDirection: 'NEUTRAL',
    aiConfidence: 0,
    reasoning: `AI confirmation unavailable — daily AI budget reached (engine confirmation spend cap of $${(engineAiBudgetCents() / 100).toFixed(2)}/day${poolSplitLabel()}). Confirmations resume at 00:00 UTC; no trade will be taken on an unverified signal.`,
    aiError: true,
    aiErrorStatus: 'budget',
    modelUsed: 'ai-budget-gate',
    providerUsed: 'budget',
  };
}

/** Throttle for the guard-event emitted on a budget block: at most one per
 *  user per hour, so a blocked engine does not flood the safeguards panel. */
export function shouldLogBudgetBlock(userId: number): boolean {
  const now = Date.now();
  const last = lastBlockLogAt.get(userId) || 0;
  if (now - last < 3_600_000) return false;
  lastBlockLogAt.set(userId, now);
  return true;
}
