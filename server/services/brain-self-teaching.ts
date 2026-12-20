// ─────────────────────────────────────────────────────────────────────────────
// BRAIN SELF-TEACHING + MASTERY + MONITOR (Dec 12, 2026, Chris's direction:
// every brain runs the full 4-stage pipeline — self-teaching → mastery →
// switch live (his tap) → sell in the Brain Marketplace — with a monitor
// over all engines). THIS module is stages 1-2 + the monitor read model.
// Live-switch and Marketplace listing are stages 3-4 in
// brain-stage34.ts (owner taps only); this module still places no
// orders and touches no live money / the $2/day cap — it only merges
// the stage flags into the monitor read model.
//
// Stage 1 — self-teaching:
//  • EXPLORE QUOTA: a deterministic 1-in-10 slice of brain_avoid
//    hard-blocked Kalshi perp candidates still trades on shadow, tagged
//    'explore', capped per day — so a ban keeps getting tested against
//    real prices instead of freezing the lane (the Dec 8-12 starvation).
//    Earnings blackout and the VP value-edge veto are safety blocks and
//    are NEVER explored past; only specific-dim brain_avoid blocks are.
//    Kill switch BRAIN_EXPLORE=off.
//  • LESSON DECAY (staleness rule, implemented in aggregateKalshiStats):
//    an avoid/favor verdict expires back to 'learning' when no trade
//    confirming it has closed in BRAIN_LESSON_DECAY_DAYS (default 21).
//    Old lessons fade unless fresh trades re-prove them. Chosen over
//    recency weighting: it composes with the existing median/n bar and
//    cannot quietly rewrite a verdict's math. BRAIN_LESSON_DECAY=off.
//  • AUTO-PROMOTION IN SHADOW: Win-Side exit recipes that clear the
//    existing promotion bar (≥50 shared signals, ΔavgR ≥ +0.15, win
//    rate not worse) apply themselves as the strategy's shadow recipe
//    default — logged in brain_auto_promotions, reversible (Chris's
//    R0 tap, the kill switch, or auto-revert when the proof collapses
//    below Δ 0). Shadow only; live defaults are never written here.
//    Kill switch BRAIN_AUTO_PROMOTE=off.
//
// Stage 2 — mastery score: per strategy per lane, from the real shadow
// record only: ≥50 trades, avgR ≥ +0.2, win rate ≥ 40%, no losing week
// in the last 4, max drawdown ≤ 10% (of cumulative R, in R units
// against a 100R reference bankroll — documented in computeMastery).
// Stage: learning → proving (≥25 trades and at least half the bar) →
// mastered. A flag + read model only; the live switch stays Chris's tap.
//
// Brain Monitor: one aggregate over Kalshi perp / Sol / crypto / FX —
// grades, blocks vs warns vs explores, promotions, mastery stages,
// stall detection (no opens in 48h while candidates are being blocked).
// Gamified layer (computeGameProgress): per engine + per strategy,
// % to LIVE vs the mastery bar, % to SELL (mastered + record complete
// + listing ready), stage badges Learning→Proving→Mastered→Live→Listed,
// pace ETA from observed closes/day (labeled estimate), and a street-
// language "last things needed" checklist. Display only — no live
// switch, no listing execution. Kill switch BRAIN_MONITOR=off. Zero AI calls.
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';

const num = (key: string, dflt: number, lo: number, hi: number) => {
  const v = Number(process.env[key]);
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : dflt;
};

export const brainExploreOn = () => process.env.BRAIN_EXPLORE !== 'off';
export const brainLessonDecayOn = () => process.env.BRAIN_LESSON_DECAY !== 'off';
export const brainAutoPromoteOn = () => process.env.BRAIN_AUTO_PROMOTE !== 'off';
export const brainMonitorOn = () => process.env.BRAIN_MONITOR !== 'off';
export const exploreDailyCap = () => Math.floor(num('BRAIN_EXPLORE_DAILY_CAP', 3, 0, 50));
export const exploreOneIn = () => Math.floor(num('BRAIN_EXPLORE_ONE_IN', 10, 2, 100));
export const lessonDecayDays = () => num('BRAIN_LESSON_DECAY_DAYS', 21, 1, 365);

// ── explore quota (pure decision + DB cap) ──────────────────────────────────
/** Stable FNV-1a hash — same candidate, same answer, all day. */
export function exploreHash(key: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/**
 * Deterministic explore pick: hash(user|lane|strategy|ticker|direction|
 * UTC day) lands in the 1-in-N slice. Rotates daily so a banned setup
 * gets re-tested on fresh days, never hammered within one day.
 */
export function exploreSelected(input: {
  userId: number; lane: string; strategy: string; ticker: string;
  direction: string; nowMs?: number; oneIn?: number;
}): boolean {
  if (!brainExploreOn()) return false;
  // Hour bucket, not day (Dec 13 stall audit): a day-keyed hash can draw
  // 0-for-30 combos and starve explores for a whole day. Rotating hourly
  // keeps the same 1-in-N rate and the daily cap still bounds total
  // explores; a banned setup gets re-tested within hours, not tomorrow.
  const hour = new Date(input.nowMs ?? Date.now()).toISOString().slice(0, 13);
  const key = `${input.userId}|${input.lane}|${input.strategy}|${input.ticker}|${input.direction}|${hour}`;
  return exploreHash(key) % Math.max(2, input.oneIn ?? exploreOneIn()) === 0;
}

/** Explores already taken today (UTC) — the daily cap's evidence. */
export async function exploresToday(userId: number): Promise<number> {
  try {
    const { rows } = await pool.query(
      `SELECT count(*)::int AS n FROM kalshi_perp_brain_blocks
        WHERE user_id=$1 AND reason IN ('brain_explore','winmind_selective_explore')
          AND created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`,
      [userId]);
    return Number(rows[0]?.n ?? 0);
  } catch { return exploreDailyCap(); /* fail closed: cap treated as hit */ }
}

export async function exploreAllowed(input: Parameters<typeof exploreSelected>[0]): Promise<boolean> {
  if (!exploreSelected(input)) return false;
  return (await exploresToday(input.userId)) < exploreDailyCap();
}

// ── lesson decay (pure) ─────────────────────────────────────────────────────
/**
 * A verdict stands only while fresh trades confirm it. `lastConfirmMs`
 * is the newest closed trade in the bucket that individually agrees
 * with the verdict (avoid: net < 0; favor: net > 0). No confirmation
 * inside the decay window → the lesson has gone stale → 'learning',
 * and the lane re-tests it with real entries.
 */
export function decayedVerdict(
  verdict: 'favor' | 'avoid' | 'learning',
  lastConfirmMs: number | null,
  nowMs: number,
  decayDays: number = lessonDecayDays(),
): 'favor' | 'avoid' | 'learning' {
  if (verdict === 'learning' || !brainLessonDecayOn()) return verdict;
  if (lastConfirmMs == null || !Number.isFinite(lastConfirmMs)) return 'learning';
  return nowMs - lastConfirmMs > decayDays * 86_400_000 ? 'learning' : verdict;
}

// ── auto-promotion (pure bar + logged application) ──────────────────────────
export const PROMOTE_MIN_SHARED = 50;
export const PROMOTE_MIN_DELTA_R = 0.15;

export function promotionClears(input: { shared: number; deltaR: number | null }): boolean {
  return input.shared >= PROMOTE_MIN_SHARED
    && input.deltaR != null && Number.isFinite(input.deltaR)
    && input.deltaR >= PROMOTE_MIN_DELTA_R;
}

let _promoEnsured: Promise<void> | null = null;
function ensurePromotionTable(): Promise<void> {
  if (!_promoEnsured) {
    _promoEnsured = pool.query(`CREATE TABLE IF NOT EXISTS brain_auto_promotions (
      id serial PRIMARY KEY, user_id int NOT NULL, lane text NOT NULL,
      strategy text NOT NULL, kind text NOT NULL, detail text NOT NULL,
      shared_n int, delta_r double precision,
      applied_at timestamptz NOT NULL DEFAULT now(), reverted_at timestamptz,
      revert_reason text)`)
      .then(() => undefined)
      .catch((e) => { _promoEnsured = null; throw e; });
  }
  return _promoEnsured;
}

export interface AutoPromotionRow {
  lane: string; strategy: string; kind: string; detail: string;
  sharedN: number | null; deltaR: number | null;
  appliedAt: string; revertedAt: string | null;
}

export async function listAutoPromotions(userId: number, limit = 20): Promise<AutoPromotionRow[]> {
  try {
    await ensurePromotionTable();
    const { rows } = await pool.query(
      `SELECT lane, strategy, kind, detail, shared_n, delta_r, applied_at, reverted_at
         FROM brain_auto_promotions WHERE user_id=$1 ORDER BY applied_at DESC LIMIT $2`,
      [userId, limit]);
    return rows.map((r: any) => ({
      lane: String(r.lane), strategy: String(r.strategy), kind: String(r.kind),
      detail: String(r.detail), sharedN: r.shared_n == null ? null : Number(r.shared_n),
      deltaR: r.delta_r == null ? null : Number(r.delta_r),
      appliedAt: new Date(r.applied_at).toISOString(),
      revertedAt: r.reverted_at ? new Date(r.reverted_at).toISOString() : null,
    }));
  } catch { return []; }
}

/**
 * Apply proven Win-Side recipe promotions in shadow (Kalshi perp lane —
 * the lane whose defaults this module can write; other lanes report
 * proposals on the monitor until their defaults join the same registry).
 * Idempotent: a strategy already on the proven recipe is left alone and
 * not re-logged. Auto-reverts a prior auto-promotion whose proof has
 * collapsed (standing present, ΔR < 0). Never throws into a caller.
 */
export async function runAutoPromotions(userId: number): Promise<{ applied: number; reverted: number }> {
  const out = { applied: 0, reverted: 0 };
  if (!brainAutoPromoteOn()) return out;
  try {
    await ensurePromotionTable();
    const { getWinSidePanelReport, setRecipeDefault } = await import('./win-side-brain');
    const report = await getWinSidePanelReport(userId);
    if (!report.enabled || !report.recipesEnabled) return out;
    for (const p of report.proposals) {
      const shared = report.strategies.find((s) => s.strategy === p.strategy)?.shared ?? 0;
      if (!promotionClears({ shared, deltaR: p.deltaR })) continue;
      await setRecipeDefault(userId, p.strategy, p.recipe);
      await pool.query(
        `INSERT INTO brain_auto_promotions (user_id, lane, strategy, kind, detail, shared_n, delta_r)
         VALUES ($1,'kalshi_perp',$2,'recipe_default',$3,$4,$5)`,
        [userId, p.strategy, p.recipe, shared, p.deltaR]);
      out.applied++;
    }
    // Auto-revert: our own prior promotion whose recipe now grades worse
    // than as-traded (ΔR < 0) loses its default and is logged reverted.
    const { rows: active } = await pool.query(
      `SELECT id, strategy, detail FROM brain_auto_promotions
        WHERE user_id=$1 AND lane='kalshi_perp' AND kind='recipe_default' AND reverted_at IS NULL`,
      [userId]);
    for (const a of active) {
      const standing = report.strategies.find((s) => s.strategy === a.strategy)
        ?.standings.find((s) => s.recipe === a.detail);
      if (standing && standing.deltaR != null && standing.deltaR < 0
          && report.defaults[a.strategy] === a.detail) {
        await setRecipeDefault(userId, a.strategy, 'R0');
        await pool.query(
          `UPDATE brain_auto_promotions SET reverted_at=now(), revert_reason='proof collapsed (deltaR<0)' WHERE id=$1`,
          [a.id]);
        out.reverted++;
      }
    }
  } catch (e: any) {
    console.error('[brain-self-teaching] auto-promotion failed (non-fatal):', e?.message ?? e);
  }
  return out;
}

// ── mastery (stage 2, pure) ─────────────────────────────────────────────────
export type MasteryStage = 'learning' | 'proving' | 'mastered';
/** Full game ladder shown on the monitor. Live/Listed are Chris's taps —
 *  this module never sets them; they exist so the board shows the road. */
export type GameStage = MasteryStage | 'live' | 'listed';
export interface GameProgress {
  stage: GameStage;
  /** 0-100 toward the mastery bar (= ready for Chris's live tap). */
  livePct: number;
  /** 0-100 toward sellable: mastered 60 + record complete 20 + listing ready 20. */
  sellPct: number;
  recordComplete: boolean;
  listingReady: boolean;
  tradesPerDay: number | null;
  /** Honest pace estimate; null = not enough data yet. Never a promise. */
  etaDays: number | null;
  etaLabel: string;
  /** Street-language "last things needed" to go live. */
  needed: string[];
  /** Street-language "last things needed" to sell. */
  sellNeeded: string[];
}
export interface MasteryScore {
  strategy: string; trades: number; avgR: number | null; winRate: number | null;
  losingWeeks: number; maxDrawdownPct: number | null; stage: MasteryStage;
  /** Distinct UTC days with a close (deduped record). */
  activeDays: number;
  /** Plain-language distance to the bar, e.g. "needs 12 more trades". */
  gaps: string[];
  firstClosedAtMs: number | null; lastClosedAtMs: number | null;
  game: GameProgress;
  /** Stage 3-4 flags (brain-stage34.ts), merged by the monitor report.
   *  Null/absent = never switched live or listed. */
  stageFlag?: {
    liveEnabled: boolean; liveSince: string | null;
    listingId: number | null; listedAt: string | null;
  } | null;
  /** Experiment-registry proof (experiment-registry.ts, Dec 20):
   *  mastered is a SCREEN PASS until forward closes prove it.
   *  Null/absent = registry off or unreadable — no proof claimed. */
  proof?: import('./experiment-registry').StrategyProof | null;
}

export const MASTERY_BAR = { trades: 50, avgR: 0.2, winRate: 0.4, maxDrawdownPct: 10, activeDays: 5, spanDays: 7 };
/** Winsorize R for mastery in ALL lanes (Dec 14 audit): Sol R =
 *  net%/sl fixed produced -12R..+16R outliers that inflated avgR
 *  (momentum_surfer +0.374 uncapped -> +0.074 capped). One moonshot
 *  or blowup must not carry a mastery record. */
export const winsorizeR = (r: number) => Math.max(-2, Math.min(5, r));
export interface MasteryRow { r: number | null; closedAtMs: number | null;
  /** FX decision/brain-shadow only: symbol|direction|UTC entry day.
   *  First row per key counts; hourly re-scans of the same setup on
   *  the same day are one trade, not many (fx_rules 498 -> 19). */
  dedupeKey?: string | null }
export function dedupeMasteryRows<T extends MasteryRow>(rows: T[]): T[] {
  const seen = new Set<string>(); const out: T[] = [];
  for (const row of [...rows].sort((a, b) => (a.closedAtMs ?? 0) - (b.closedAtMs ?? 0))) {
    if (row.dedupeKey) { if (seen.has(row.dedupeKey)) continue; seen.add(row.dedupeKey); }
    out.push(row);
  }
  return out;
}

/**
 * Mastery from the real shadow record. Drawdown: peak-to-trough of
 * cumulative R, expressed against a 100R reference bankroll (1R = 1%
 * risk, the lane's survival sizing ballpark) so "≤10%" means ≤10R of
 * peak-to-trough bleed. Losing weeks counted over the last 4 ISO weeks
 * that have at least one close.
 */
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/**
 * Gamified progress + ETA + checklist (pure, deterministic — pinned in
 * scripts/check-brain-self-teaching.ts). Progress to LIVE is a weighted
 * fill of the five mastery bars (trades 30 / avgR 30 / win rate 20 /
 * clean weeks 10 / drawdown 10); 100 only when actually mastered.
 * Progress to SELL = mastered 60 + record complete 20 (50+ trades over
 * a full 4-week window, so the snapshot shows a real month) + listing
 * ready 20 (mastered + record complete = snapshot can be frozen and
 * priced; the actual listing stays Chris's tap). ETA is pace math only:
 * observed closes/day over the strategy's own record vs the trade gap
 * (and losing weeks rolling off), labeled an estimate; quality gaps
 * (avgR / win rate / drawdown) are named, never ETA'd away.
 */
export function computeGameProgress(input: {
  lane?: string; stage: MasteryStage; trades: number;
  avgR: number | null; winRate: number | null; losingWeeks: number;
  maxDrawdownPct: number | null;
  firstClosedAtMs: number | null; lastClosedAtMs: number | null;
  nowMs?: number; live?: boolean; listed?: boolean; activeDays?: number;
}): GameProgress {
  const { trades, avgR, winRate, losingWeeks, maxDrawdownPct } = input;
  const mastered = input.stage === 'mastered';
  const parts = {
    trades: clamp01(trades / MASTERY_BAR.trades),
    // -1R avg = 0, +0.2R bar = full; no record = 0.
    avgR: avgR == null ? 0 : clamp01((avgR + 1) / (MASTERY_BAR.avgR + 1)),
    winRate: winRate == null ? 0 : clamp01(winRate / MASTERY_BAR.winRate),
    weeks: trades === 0 ? 0 : clamp01(1 - losingWeeks / 4),
    drawdown: maxDrawdownPct == null ? 0
      : maxDrawdownPct <= MASTERY_BAR.maxDrawdownPct ? 1
      : clamp01(1 - (maxDrawdownPct - MASTERY_BAR.maxDrawdownPct) / 20),
  };
  const raw = 30 * parts.trades + 30 * parts.avgR + 20 * parts.winRate
    + 10 * parts.weeks + 10 * parts.drawdown;
  const livePct = mastered ? 100 : Math.min(99, Math.round(raw));

  const spanDays = input.firstClosedAtMs != null && input.lastClosedAtMs != null
    ? (input.lastClosedAtMs - input.firstClosedAtMs) / 86_400_000 : 0;
  const recordComplete = trades >= MASTERY_BAR.trades && spanDays >= 28;
  const listingReady = mastered && recordComplete;
  const sellPct = input.listed ? 100 : Math.round((livePct / 100) * 60
    + (recordComplete ? 20 : 0) + (listingReady ? 20 : 0));

  // Pace: closes/day across the strategy's own observed window.
  const tradesPerDay = trades >= 10 && spanDays >= 3
    ? Math.round((trades / spanDays) * 100) / 100 : null;
  const tradeGap = Math.max(0, MASTERY_BAR.trades - trades);
  const qualityGap = (avgR == null || avgR < MASTERY_BAR.avgR)
    || (winRate == null || winRate < MASTERY_BAR.winRate)
    || (maxDrawdownPct != null && maxDrawdownPct > MASTERY_BAR.maxDrawdownPct);
  let etaDays: number | null = null;
  let etaLabel: string;
  if (input.live) {
    etaDays = 0;
    etaLabel = 'live — kill switch on this card';
  } else if (mastered) {
    etaDays = 0;
    etaLabel = 'ready now — waiting on your tap';
  } else if (tradesPerDay == null) {
    etaLabel = 'not enough data yet — need 10+ closes over 3+ days to call a pace';
  } else {
    etaDays = Math.ceil(Math.max(
      tradeGap / tradesPerDay,
      losingWeeks * 7, // a losing week needs its week to roll off the 4
    ));
    etaLabel = `~${etaDays} day${etaDays === 1 ? '' : 's'} at the current pace (${tradesPerDay} closes/day) — estimate, not a promise`
      + (qualityGap ? '; the numbers still have to flip, pace alone don\'t clear the bar' : '');
  }

  const needed: string[] = [];
  if (input.live) {
    needed.push('live — kill switch on this card');
  } else if (!mastered) {
    if (tradeGap > 0) needed.push(`${tradeGap} more trade${tradeGap === 1 ? '' : 's'}`);
    if (avgR == null || avgR < MASTERY_BAR.avgR)
      needed.push(`avg R needs +${(MASTERY_BAR.avgR - (avgR ?? 0)).toFixed(2)} to hit the bar`);
    if (winRate == null || winRate < MASTERY_BAR.winRate)
      needed.push(`win rate needs ${Math.ceil((MASTERY_BAR.winRate - (winRate ?? 0)) * 100)} more points (40% bar)`);
    if (losingWeeks === 1) needed.push('one clean week to roll the losing one off');
    else if (losingWeeks > 1) needed.push(`${losingWeeks} clean weeks to roll the losing ones off`);
    if (maxDrawdownPct != null && maxDrawdownPct > MASTERY_BAR.maxDrawdownPct)
      needed.push(`drawdown gotta cool under 10% (sitting at ${maxDrawdownPct}%)`);
    if (input.activeDays != null && input.activeDays < MASTERY_BAR.activeDays && trades >= MASTERY_BAR.trades)
      needed.push(`record needs ${MASTERY_BAR.activeDays - input.activeDays} more active day${MASTERY_BAR.activeDays - input.activeDays === 1 ? '' : 's'} (5-day floor, sitting at ${input.activeDays})`);
  } else {
    if (input.lane === 'kalshi_perp') needed.push('margin check on Kalshi');
    if (input.lane === 'polymarket') needed.push('Polymarket wallet/key connected + venue picked');
    if (input.lane === 'fx') needed.push('MT5 connected + fresh balance (15-min window)');
    if (input.lane === 'sol') needed.push('Sol Live Trade on + wallet connected in engine settings');
    needed.push('your live tap — nothing flips without it');
  }
  const sellNeeded: string[] = [];
  if (input.listed) {
    sellNeeded.push('listed in Marketplace — unlist from this card');
    return {
      stage: 'listed',
      livePct: input.live ? 100 : livePct, sellPct, recordComplete, listingReady,
      tradesPerDay, etaDays: 0,
      etaLabel: 'listed in Marketplace',
      needed, sellNeeded,
    };
  }
  if (!mastered) sellNeeded.push('master the bar first');
  if (!recordComplete)
    sellNeeded.push(trades < MASTERY_BAR.trades
      ? `full record: ${MASTERY_BAR.trades - trades} more trades across a 4-week window`
      : `full record: ${Math.ceil(28 - spanDays)} more day${Math.ceil(28 - spanDays) === 1 ? '' : 's'} of history (4-week window)`);
  if (listingReady) sellNeeded.push('your listing tap — snapshot + price ready to freeze');
  else if (mastered) sellNeeded.push('listing unlocks when the record is complete');

  return {
    stage: input.listed ? 'listed' : input.live ? 'live' : input.stage,
    livePct, sellPct, recordComplete, listingReady,
    tradesPerDay, etaDays, etaLabel, needed, sellNeeded,
  };
}

export function computeMastery(
  strategy: string,
  rows: MasteryRow[],
  nowMs: number = Date.now(),
  lane?: string,
): MasteryScore {
  const clean = dedupeMasteryRows(rows)
    .filter((x) => x.r != null && Number.isFinite(Number(x.r)))
    .map((x) => ({ r: winsorizeR(Number(x.r)), at: x.closedAtMs ?? 0 }))
    .sort((a, b) => a.at - b.at);
  const trades = clean.length;
  const avgR = trades ? clean.reduce((a, x) => a + x.r, 0) / trades : null;
  const winRate = trades ? clean.filter((x) => x.r > 0).length / trades : null;
  let cum = 0, peak = 0, maxDdR = 0;
  for (const x of clean) { cum += x.r; peak = Math.max(peak, cum); maxDdR = Math.max(maxDdR, peak - cum); }
  const maxDrawdownPct = trades ? Math.round(maxDdR * 10) / 10 : null;
  const weekMs = 7 * 86_400_000;
  let losingWeeks = 0;
  for (let w = 0; w < 4; w++) {
    const inWeek = clean.filter((x) => x.at > nowMs - (w + 1) * weekMs && x.at <= nowMs - w * weekMs);
    if (inWeek.length && inWeek.reduce((a, x) => a + x.r, 0) < 0) losingWeeks++;
  }
  const gaps: string[] = [];
  if (trades < MASTERY_BAR.trades) gaps.push(`needs ${MASTERY_BAR.trades - trades} more trades`);
  if (avgR == null || avgR < MASTERY_BAR.avgR) gaps.push(`avg R ${avgR == null ? '—' : avgR.toFixed(2)} vs +${MASTERY_BAR.avgR} bar`);
  if (winRate == null || winRate < MASTERY_BAR.winRate) gaps.push(`win rate ${winRate == null ? '—' : Math.round(winRate * 100) + '%'} vs 40% bar`);
  if (losingWeeks > 0) gaps.push(`${losingWeeks} losing week${losingWeeks > 1 ? 's' : ''} in last 4`);
  if (maxDrawdownPct != null && maxDrawdownPct > MASTERY_BAR.maxDrawdownPct) gaps.push(`drawdown ${maxDrawdownPct}% over 10% bar`);
  // Record-span floor (Dec 14 audit): prop_confirm hit 80 closes / 86%
  // wins in ~11 hours of one correlated move — re-entries on the same
  // trend every hour are not 50 independent trades, and "no losing
  // week" is vacuous inside a day. Mastery needs a 7-day span.
  const spanStamps = clean.map((x) => x.at).filter((t) => t > 0);
  const spanDays = spanStamps.length > 1 ? (Math.max(...spanStamps) - Math.min(...spanStamps)) / 86_400_000 : 0;
  if (trades >= MASTERY_BAR.trades && spanDays < MASTERY_BAR.spanDays)
    gaps.push(`record is only ${spanDays < 1 ? Math.max(1, Math.round(spanDays * 24)) + 'h' : spanDays.toFixed(1) + 'd'} old — mastery needs a 7-day record span, not one session's move`);
  const activeDays = new Set(clean.filter((x) => x.at > 0).map((x) => new Date(x.at).toISOString().slice(0, 10))).size;
  if (trades >= MASTERY_BAR.trades && activeDays < MASTERY_BAR.activeDays)
    gaps.push(`record covers only ${activeDays} active day${activeDays === 1 ? '' : 's'} — mastery needs ${MASTERY_BAR.activeDays}+ active days, not one trend counted over and over`);
  const mastered = gaps.length === 0;
  const proving = !mastered && trades >= 25
    && (avgR ?? -Infinity) >= 0 && (winRate ?? 0) >= 0.3;
  const stage: MasteryStage = mastered ? 'mastered' : proving ? 'proving' : 'learning';
  const stamps = clean.map((x) => x.at).filter((t) => t > 0);
  const firstClosedAtMs = stamps.length ? Math.min(...stamps) : null;
  const lastClosedAtMs = stamps.length ? Math.max(...stamps) : null;
  return {
    strategy, trades, avgR, winRate, losingWeeks, maxDrawdownPct, activeDays,
    stage, gaps, firstClosedAtMs, lastClosedAtMs,
    game: computeGameProgress({
      lane, stage, trades, avgR, winRate, losingWeeks, maxDrawdownPct,
      firstClosedAtMs, lastClosedAtMs, nowMs, activeDays,
    }),
  };
}

// ── per-lane mastery loaders (real shadow records, fail-soft) ───────────────
export type BrainLane = 'kalshi_perp' | 'sol' | 'crypto' | 'fx' | 'polymarket';
export const BRAIN_LANES: BrainLane[] = ['kalshi_perp', 'sol', 'crypto', 'fx', 'polymarket'];

export interface LaneSource { label: string; rows: number; note: string }
export interface LaneRows { rows: Array<{ strategy: string } & MasteryRow>; sources: LaneSource[]; lastOpenMs: number | null; wired: boolean; sourceNote: string }

/** Real books per lane (Dec 14 audit): crypto read the EMPTY
 *  crypto_shadow_trades while crypto_paper had 22 closes; FX read the
 *  EMPTY brain_shadow_trades while fx_decision_shadow had 5,597 rows +
 *  41 fx_brain_outcomes; Polymarket tables didn't exist. Sources are
 *  labeled and de-duplicated (acted decision picks excluded — they are
 *  the live outcomes; paper-sourced crypto brain outcomes excluded —
 *  they are the paper book). Derived reads only, no destructive DB. */
export async function laneTradeRows(lane: BrainLane, userId: number): Promise<LaneRows> {
  const q = async (sql: string) => {
    try { return (await pool.query(sql, [userId])).rows; } catch { return []; }
  };
  const ms = (v: any) => (v ? new Date(v).getTime() : null);
  const map = (rows: any[]) => rows.map((r: any) => ({ strategy: String(r.strategy || 'unknown'), r: Number(r.r), closedAtMs: ms(r.closed_at) }));
  if (lane === 'kalshi_perp') {
    const rows = await q(`SELECT strategy, r_multiple AS r, closed_at FROM kalshi_perp_shadow_trades
      WHERE user_id=$1 AND status='closed' AND exclude_from_stats IS NOT TRUE AND r_multiple IS NOT NULL LIMIT 5000`);
    const last = await q(`SELECT max(opened_at) AS last_open FROM kalshi_perp_shadow_trades WHERE user_id=$1`);
    return { rows: map(rows), sources: [{ label: 'kalshi_perp_shadow_trades', rows: rows.length, note: 'perp shadow book' }],
      lastOpenMs: ms(last[0]?.last_open), wired: true, sourceNote: 'Perp shadow book.' };
  }
  if (lane === 'sol') {
    const rows = await q(`SELECT strategy_id AS strategy, net_pct / sl_pct AS r, closed_at FROM sol_shadow_context
      WHERE user_id=$1 AND closed_at IS NOT NULL AND net_pct IS NOT NULL AND sl_pct > 0 LIMIT 5000`);
    const last = await q(`SELECT max(opened_at) AS last_open FROM sol_shadow_context WHERE user_id=$1`);
    return { rows: map(rows), sources: [{ label: 'sol_shadow_context', rows: rows.length, note: 'Sol shadow closes' }],
      lastOpenMs: ms(last[0]?.last_open), wired: true, sourceNote: 'Sol shadow book.' };
  }
  if (lane === 'crypto') {
    const paper = await q(`SELECT coalesce(strategy,'crypto_paper') AS strategy, r_multiple AS r, closed_at FROM crypto_paper_trades
      WHERE user_id=$1 AND status='closed' AND r_multiple IS NOT NULL LIMIT 5000`);
    const shadow = await q(`SELECT strategy, r_multiple AS r, closed_at FROM crypto_shadow_trades
      WHERE user_id=$1 AND status='closed' AND r_multiple IS NOT NULL LIMIT 5000`);
    const outcomes = await q(`SELECT coalesce(strategy,'crypto_brain') AS strategy, return_pct / 10 AS r, closed_at FROM crypto_brain_outcomes
      WHERE user_id=$1 AND return_pct IS NOT NULL AND coalesce(source,'') <> 'paper' LIMIT 5000`);
    const last = await q(`SELECT greatest(
      coalesce((SELECT max(opened_at) FROM crypto_paper_trades WHERE user_id=$1), '-infinity'::timestamptz),
      coalesce((SELECT max(opened_at) FROM crypto_shadow_trades WHERE user_id=$1), '-infinity'::timestamptz)) AS last_open`);
    const rows = [...map(paper), ...map(shadow), ...map(outcomes)];
    return { rows, lastOpenMs: last[0]?.last_open && new Date(last[0].last_open).getTime() > 0 ? ms(last[0].last_open) : null,
      wired: true, sourceNote: 'Crypto paper + shadow + brain outcomes (paper-sourced outcomes excluded, no double count).',
      sources: [
        { label: 'crypto_paper_trades', rows: paper.length, note: 'paper book closes' },
        { label: 'crypto_shadow_trades', rows: shadow.length, note: 'shadow book closes' },
        { label: 'crypto_brain_outcomes', rows: outcomes.length, note: 'non-paper outcomes, R in 10%-stop units' },
      ] };
  }
  if (lane === 'polymarket') {
    // Ensure tables exist so the lane is wired, not missing (Dec 14:
    // tables didn't exist on the box at all).
    try { const { ensurePolymarketBrainTables } = await import('./polymarket-brain'); await ensurePolymarketBrainTables(); } catch { /* read below fails soft */ }
    const rows = await q(`SELECT strategy, r_multiple AS r, closed_at FROM polymarket_brain_outcomes
      WHERE user_id=$1 AND r_multiple IS NOT NULL LIMIT 5000`);
    const blocks = await q(`SELECT count(*)::int AS n, max(created_at) AS last_at FROM polymarket_brain_blocks WHERE user_id=$1`);
    const last = await q(`SELECT max(coalesce(opened_at, closed_at)) AS last_open FROM polymarket_brain_outcomes WHERE user_id=$1`);
    // Shadow lane (Dec 19): closes stamp ONE deduped brain-outcome row
    // above (unique shadow_trade_id), so mastery rows stay single-counted;
    // the shadow book itself only contributes wired/last-open truth here.
    try { const { ensurePolymarketShadowTables } = await import('./polymarket-shadow'); await ensurePolymarketShadowTables(); } catch { /* read below fails soft */ }
    const shadow = await q(`SELECT count(*) FILTER (WHERE status='open')::int AS open_n,
        count(*) FILTER (WHERE status='closed')::int AS closed_n, max(opened_at) AS last_open
        FROM polymarket_shadow_trades WHERE user_id=$1`);
    const shadowOpen = Number(shadow[0]?.open_n ?? 0);
    const shadowClosed = Number(shadow[0]?.closed_n ?? 0);
    const wired = rows.length > 0 || Number(blocks[0]?.n ?? 0) > 0 || shadowOpen > 0 || shadowClosed > 0;
    const lastOpenMs = Math.max(ms(last[0]?.last_open) ?? 0, ms(shadow[0]?.last_open) ?? 0) || null;
    return { rows: map(rows), lastOpenMs: lastOpenMs ?? ms(blocks[0]?.last_at), wired,
      sourceNote: wired ? 'Polymarket paper/shadow outcomes + brain blocks + shadow lane book.' : 'Not wired yet — tables ensured, no paper/shadow outcomes or blocks recorded. The boot-started shadow lane fills this on its own cycle.',
      sources: [
        { label: 'polymarket_brain_outcomes', rows: rows.length, note: 'paper/shadow closes (shadow closes deduped by shadow_trade_id, counted once)' },
        { label: 'polymarket_shadow_trades', rows: shadowClosed, note: `${shadowOpen} open shadow position(s); closes counted via brain outcomes above, not twice` },
        { label: 'polymarket_brain_blocks', rows: Number(blocks[0]?.n ?? 0), note: 'brain gate blocks/warns/explores' },
      ] };
  }
  // FX: decision shadow (unacted picks) + brain shadow + live outcomes + paper.
  // prop_confirm rows are EXCLUDED here: every rejected MT5 confirm is
  // logged in BOTH books (decision fx_rules + brain prop_confirm) —
  // counting both double-counts the same trades (Dec 14: 323 decision
  // rows / 77 distinct entries vs 87 brain rows, all duplicated). The
  // brain book is the single prop_confirm record (one-open dedupe,
  // closed-bar resolver); the decision book keeps grading for audit.
  const decision = await q(`SELECT 'fx_' || lane AS strategy, r_multiple AS r, resolved_at AS closed_at, symbol, direction, created_at FROM fx_decision_shadow
    WHERE user_id=$1 AND picked AND NOT acted AND coalesce(mode,'') <> 'prop_confirm' AND outcome IN ('tp','sl','timeout') AND r_multiple IS NOT NULL LIMIT 5000`);
  const shadow = await q(`SELECT coalesce(source,'fx_shadow') AS strategy, r_multiple AS r, resolved_at AS closed_at, symbol, direction, created_at FROM brain_shadow_trades
    WHERE user_id=$1 AND status IN ('win','loss') AND r_multiple IS NOT NULL LIMIT 5000`);
  const outcomes = await q(`SELECT 'fx_live_outcomes' AS strategy, realised_rr AS r, closed_at FROM fx_brain_outcomes
    WHERE user_id=$1 AND realised_rr IS NOT NULL LIMIT 5000`);
  const paper = await q(`SELECT coalesce(source,'fx_paper') AS strategy,
      CASE WHEN stop_loss IS NOT NULL AND entry_price > 0 AND abs(entry_price - stop_loss) > 0 AND pnl IS NOT NULL AND lot_size > 0
        THEN pnl / (lot_size * (CASE WHEN pair ILIKE 'XAU%' THEN 100 ELSE 100000 END) * abs(entry_price - stop_loss)) END AS r, closed_at
    FROM fx_paper_trades WHERE user_id=$1 AND status='closed' LIMIT 5000`);
  const paperClean = paper.filter((r: any) => r.r != null && Number.isFinite(Number(r.r)));
  const last = await q(`SELECT greatest(
    coalesce((SELECT max(created_at) FROM fx_decision_shadow WHERE user_id=$1), '-infinity'::timestamptz),
    coalesce((SELECT max(created_at) FROM brain_shadow_trades WHERE user_id=$1), '-infinity'::timestamptz),
    coalesce((SELECT max(opened_at) FROM fx_paper_trades WHERE user_id=$1), '-infinity'::timestamptz)) AS last_open`);
  const dedupeMap = (rows: any[]) => rows.map((r: any) => ({ strategy: String(r.strategy || 'unknown'), r: Number(r.r), closedAtMs: ms(r.closed_at),
    dedupeKey: r.symbol && r.direction ? `${String(r.symbol).toUpperCase()}|${String(r.direction).toLowerCase()}|${new Date(r.created_at ?? r.closed_at).toISOString().slice(0, 10)}` : null }));
  return { rows: [...dedupeMap(decision), ...dedupeMap(shadow), ...map(outcomes), ...map(paperClean)],
    lastOpenMs: last[0]?.last_open && new Date(last[0].last_open).getTime() > 0 ? ms(last[0].last_open) : null,
    wired: true, sourceNote: 'FX decision shadow (unacted picks, prop_confirm excluded — counted once in brain shadow) + brain shadow + live outcomes + paper — labeled, no double count.',
    sources: [
      { label: 'fx_decision_shadow', rows: decision.length, note: 'resolved unacted picks' },
      { label: 'brain_shadow_trades', rows: shadow.length, note: 'blocked-entry shadows' },
      { label: 'fx_brain_outcomes', rows: outcomes.length, note: 'live closes with realised R' },
      { label: 'fx_paper_trades', rows: paperClean.length, note: 'paper closes, R from stop distance' },
    ] };
}

export async function laneMastery(lane: BrainLane, userId: number): Promise<MasteryScore[]> {
  const { rows } = await laneTradeRows(lane, userId);
  const by = new Map<string, MasteryRow[]>();
  for (const r of rows) (by.get(r.strategy) ?? by.set(r.strategy, []).get(r.strategy)!).push(r);
  return Array.from(by.entries())
    .map(([strategy, rs]) => computeMastery(strategy, rs, Date.now(), lane))
    .sort((a, b) => b.game.livePct - a.game.livePct || b.trades - a.trades);
}

// ── Brain Monitor (read model + daily summary payload) ──────────────────────
export interface BrainMonitorLane {
  lane: BrainLane; label: string;
  grades24h: number; gradesTotal: number; blocks24h: number; warns24h: number; explores24h: number;
  lastOpenAt: string | null; stalled: boolean;
  /** Rows-moved invariant (experiment-registry.ts, Dec 20). */
  heartbeat: import('./experiment-registry').LaneHeartbeat | null;
  /** Real source books behind mastery (Dec 14) + honest wired state. */
  sources: LaneSource[]; wired: boolean; sourceNote: string;
  /** Win-Mind grading for this lane — same source Vault Home reads. */
  winMind: import('./win-mind').WinMindLaneReport | null;
  mastery: MasteryScore[];
  /** Engine-level game rollup: an engine goes live through its best
   *  strategy, so lane progress = the closest strategy's progress. */
  game: {
    livePct: number; sellPct: number;
    bestStrategy: string | null; etaLabel: string;
    counts: Record<GameStage, number>;
  };
}
export interface BrainMonitorReport {
  on: boolean; generatedAt: string;
  switches: { explore: boolean; lessonDecay: boolean; autoPromote: boolean; liveSwitch: boolean; winMindActive: boolean; propPnlBrain: boolean };
  /** Trades Learned: persisted brain fallback (Dec 14 — in-memory read 0
   *  after restart while disk brain held 44 trades / 38%). */
  tradesLearned: { count: number; winRate: number | null; source: string };
  lanes: BrainMonitorLane[];
  /** Experiment registry + forward validation (Dec 20). Null = off. */
  experiments: {
    trialCount: number; trialFloorNote: string;
    cohortsCollecting: number; cohortsProven: number; cohortsFailed: number;
    heartbeatAlarms: string[];
  } | null;
  promotions: AutoPromotionRow[];
  /** Prop-account day grades (prop-pnl-brain.ts, source prop_daily) —
   *  a separate day-level bucket beside the lanes; never counted in
   *  trade stats or mastery. Null only on read failure. */
  propDaily: import('./prop-pnl-brain').PropDailyReport | null;
  /** Plain-language daily rundown lines (chat/email-ready payload). */
  summary: string[];
}

const LANE_LABELS: Record<BrainLane, string> = {
  kalshi_perp: 'Kalshi perps', sol: 'Sol', crypto: 'Crypto', fx: 'FX', polymarket: 'Polymarket',
};

/** Stall = no shadow opens in 48h while the brain is blocking candidates. */
export function isStalled(lastOpenMs: number | null, blocks48h: number, nowMs: number): boolean {
  return blocks48h > 0 && (lastOpenMs == null || nowMs - lastOpenMs > 48 * 3_600_000);
}

/** Trades Learned with persisted fallback: in-memory brain → disk brain
 *  file (data/brains/brain_<id>.json) → fx_brain_outcomes count. The
 *  in-memory-only read showed 0 after every restart (Dec 14 screenshot)
 *  while the persisted brain held the real record. */
export async function readTradesLearned(userId: number): Promise<{ count: number; winRate: number | null; source: string }> {
  const mem = (global as any).veddAIBrain?.[userId];
  if (mem && Number(mem.totalTradesAnalyzed) > 0) {
    return { count: Number(mem.totalTradesAnalyzed), winRate: mem.overallWinRate ?? null, source: 'in-memory brain' };
  }
  try {
    const fs = await import('fs');
    const path = await import('path');
    const p = path.join(process.cwd(), 'data', 'brains', `brain_${userId}.json`);
    if (fs.existsSync(p)) {
      const disk = JSON.parse(fs.readFileSync(p, 'utf-8'));
      if (Number(disk?.totalTradesAnalyzed) > 0) {
        return { count: Number(disk.totalTradesAnalyzed), winRate: disk.overallWinRate ?? null, source: 'persisted brain (disk)' };
      }
    }
  } catch { /* fall through to DB */ }
  try {
    const { rows } = await pool.query(
      `SELECT count(*)::int AS n, avg(CASE WHEN result='WIN' THEN 1.0 WHEN result='LOSS' THEN 0.0 END) AS wr
         FROM fx_brain_outcomes WHERE user_id=$1`, [userId]);
    const n = Number(rows[0]?.n ?? 0);
    if (n > 0) return { count: n, winRate: rows[0]?.wr == null ? null : Math.round(Number(rows[0].wr) * 100), source: 'fx_brain_outcomes' };
  } catch { /* honest zero below */ }
  return { count: 0, winRate: null, source: 'none yet — no closed trades recorded' };
}

export async function getBrainMonitorReport(userId: number): Promise<BrainMonitorReport> {
  const base: BrainMonitorReport = {
    on: brainMonitorOn(), generatedAt: new Date().toISOString(),
    switches: {
      explore: brainExploreOn(), lessonDecay: brainLessonDecayOn(), autoPromote: brainAutoPromoteOn(),
      liveSwitch: process.env.BRAIN_LIVE_SWITCH !== 'off',
      winMindActive: process.env.WIN_MIND_ACTIVE !== 'off' && process.env.WIN_MIND !== 'off',
      propPnlBrain: process.env.PROP_PNL_BRAIN !== 'off',
    },
    tradesLearned: { count: 0, winRate: null, source: 'none yet' },
    lanes: [], experiments: null, promotions: [], propDaily: null, summary: [],
  };
  if (!base.on) return base;
  const now = Date.now();
  const one = async (sql: string, params: any[] = [userId]) => {
    try { return (await pool.query(sql, params)).rows; } catch { return []; }
  };
  const [gradeRows, blockRows, lastOpenRows, promotions, polyBlockRows, polyLastOpenRows] = await Promise.all([
    one(`SELECT lane, count(*) FILTER (WHERE created_at >= now() - interval '24 hours')::int AS n,
                count(*)::int AS total FROM win_mind_grades
          WHERE user_id=$1 GROUP BY lane`),
    one(`SELECT reason, count(*) FILTER (WHERE created_at >= now() - interval '24 hours')::int AS n24,
                count(*) FILTER (WHERE created_at >= now() - interval '48 hours')::int AS n48
           FROM kalshi_perp_brain_blocks WHERE user_id=$1 GROUP BY reason`),
    one(`SELECT max(opened_at) AS last_open FROM kalshi_perp_shadow_trades WHERE user_id=$1`),
    listAutoPromotions(userId),
    one(`SELECT reason, count(*) FILTER (WHERE created_at >= now() - interval '24 hours')::int AS n24,
                count(*) FILTER (WHERE created_at >= now() - interval '48 hours')::int AS n48
           FROM polymarket_brain_blocks WHERE user_id=$1 GROUP BY reason`),
    one(`SELECT max(opened_at) AS last_open FROM polymarket_brain_outcomes WHERE user_id=$1`),
  ]);
  const grades = new Map(gradeRows.map((r: any) => [String(r.lane), Number(r.n) || 0]));
  const gradesTotal = new Map(gradeRows.map((r: any) => [String(r.lane), Number(r.total) || 0]));
  // Win-Mind per-lane report (one source for panel + Vault Home) and
  // Trades Learned persisted fallback — both fail-soft.
  const winMindByLane = await import('./win-mind')
    .then((m) => m.getWinMindMonitorReport(userId)).catch(() => ({} as Record<string, any>));
  base.tradesLearned = await readTradesLearned(userId).catch(() => base.tradesLearned);
  const blocks = new Map(blockRows.map((r: any) => [String(r.reason), { n24: Number(r.n24) || 0, n48: Number(r.n48) || 0 }]));
  const lastOpenMs = lastOpenRows[0]?.last_open ? new Date(lastOpenRows[0].last_open).getTime() : null;
  const polyBlocks = new Map((polyBlockRows||[]).map((r: any) => [String(r.reason), { n24: Number(r.n24) || 0, n48: Number(r.n48) || 0 }]));
  const polyLastOpenMs = polyLastOpenRows?.[0]?.last_open ? new Date(polyLastOpenRows[0].last_open).getTime() : null;

  // Stage 3-4 flags (brain-stage34.ts) merged at the report layer —
  // dynamic import so no cycle forms; fail-soft to no flags, which
  // means nothing claims live/listed on a read failure.
  const stage34 = await import('./brain-stage34').catch(() => null);
  const stageFlags = stage34 ? await stage34.listStageFlags(userId) : [];
  const flagByKey = new Map(stageFlags.map((f) => [`${f.lane}|${f.strategy}`, f]));
  // Experiment registry (Dec 20): dynamic import, fail-soft to null —
  // no proof is claimed when the registry cannot answer.
  const registry = await import('./experiment-registry').catch(() => null);
  const registryInputs: Array<{ lane: BrainLane; mastery: MasteryScore[]; rows: LaneRows['rows'] }> = [];

  for (const lane of BRAIN_LANES) {
    const laneMeta = await laneTradeRows(lane, userId).catch(() => null);
    const rawMastery = laneMeta
      ? (() => { const by = new Map<string, MasteryRow[]>();
          for (const r of laneMeta.rows) (by.get(r.strategy) ?? by.set(r.strategy, []).get(r.strategy)!).push(r);
          return Array.from(by.entries()).map(([strategy, rs]) => computeMastery(strategy, rs, Date.now(), lane))
            .sort((a, b) => b.game.livePct - a.game.livePct || b.trades - a.trades); })()
      : await laneMastery(lane, userId).catch(() => [] as MasteryScore[]);
    const mastery = stage34
      ? rawMastery.map((m) => stage34.applyStageFlag(m, flagByKey.get(`${lane}|${m.strategy}`) ?? null))
      : rawMastery;
    if (laneMeta) registryInputs.push({ lane, mastery: rawMastery, rows: laneMeta.rows });
    const isKalshi = lane === 'kalshi_perp';
    const isPoly = lane === 'polymarket';
    const laneBlocks = isPoly ? polyBlocks : blocks;
    const laneLastOpen = laneMeta?.lastOpenMs ?? (isPoly ? polyLastOpenMs : isKalshi ? lastOpenMs : null);
    base.lanes.push({
      lane, label: LANE_LABELS[lane],
      grades24h: grades.get(lane) ?? 0,
      gradesTotal: gradesTotal.get(lane) ?? 0,
      blocks24h: (isKalshi || isPoly) ? laneBlocks.get('brain_avoid')?.n24 ?? 0 : 0,
      warns24h: (isKalshi || isPoly) ? laneBlocks.get('brain_warn')?.n24 ?? 0 : 0,
      explores24h: (isKalshi || isPoly) ? laneBlocks.get('brain_explore')?.n24 ?? 0 : 0,
      lastOpenAt: laneLastOpen ? new Date(laneLastOpen).toISOString() : null,
      stalled: (isKalshi || isPoly) ? isStalled(laneLastOpen, laneBlocks.get('brain_avoid')?.n48 ?? 0, now) : false,
      heartbeat: registry ? registry.laneHeartbeat({
        lane, wired: laneMeta?.wired ?? false,
        grades24h: grades.get(lane) ?? 0, lastOpenMs: laneLastOpen, nowMs: now,
      }) : null,
      sources: laneMeta?.sources ?? [], wired: laneMeta?.wired ?? false,
      sourceNote: laneMeta?.sourceNote ?? 'Source read failed — showing nothing rather than inventing numbers.',
      winMind: winMindByLane[lane] ?? null,
      mastery,
      game: (() => {
        const counts: Record<GameStage, number> = { learning: 0, proving: 0, mastered: 0, live: 0, listed: 0 };
        for (const m of mastery) counts[m.game.stage]++;
        const best = mastery[0] ?? null;
        return {
          livePct: mastery.reduce((a, m) => Math.max(a, m.game.livePct), 0),
          sellPct: mastery.reduce((a, m) => Math.max(a, m.game.sellPct), 0),
          bestStrategy: best?.strategy ?? null,
          etaLabel: best?.game.etaLabel ?? 'not enough data yet — no closed shadow record',
          counts,
        };
      })(),
    });
  }
  // Registry sync: register trials, freeze screen passes, grade
  // forward cohorts, merge proof onto each mastery card.
  if (registry) {
    const synced = await registry.syncExperiments(userId, registryInputs).catch(() => null);
    if (synced) {
      for (const l of base.lanes) {
        l.mastery = l.mastery.map((m) => ({
          ...m, proof: synced.proofs.get(`${l.lane}|${m.strategy}`) ?? null,
        }));
      }
      base.experiments = {
        trialCount: synced.trialCount,
        trialFloorNote: registry.TRIAL_FLOOR_NOTE,
        cohortsCollecting: synced.cohorts.filter((c) => c.status === 'collecting').length,
        cohortsProven: synced.cohorts.filter((c) => c.status === 'proven').length,
        cohortsFailed: synced.cohorts.filter((c) => c.status === 'failed').length,
        heartbeatAlarms: base.lanes
          .filter((l) => l.heartbeat?.alarm)
          .map((l) => `${l.label}: ${l.heartbeat!.detail}`),
      };
    }
  }
  base.promotions = promotions;
  // Prop day grades beside the lanes (dynamic import, fail-soft to
  // null — the monitor never blanks over the day bucket).
  base.propDaily = await import('./prop-pnl-brain')
    .then((m) => m.getPropDailyBrainReport(userId))
    .catch(() => null);
  base.summary = base.lanes.map((l) => {
    const mastered = l.mastery.filter((m) => m.stage === 'mastered').length;
    const proving = l.mastery.filter((m) => m.stage === 'proving').length;
    const liveN = l.mastery.filter((m) => m.game.stage === 'live' || m.game.stage === 'listed').length;
    const listedN = l.mastery.filter((m) => m.game.stage === 'listed').length;
    const top = l.mastery[0];
    return `${l.label}: ${l.game.livePct}% to live, ${l.game.sellPct}% to sell; ${l.grades24h} grades today / ${l.gradesTotal} total`
      + `; sources: ${l.sources.map((x) => `${x.label} ${x.rows}`).join(', ') || 'none'}`
      + (l.wired ? '' : ' (not wired yet)')
      + (l.winMind ? `; ${l.winMind.summaryLine}` : '')
      + ((l.lane === 'kalshi_perp' || l.lane === 'polymarket') ? `, ${l.blocks24h} blocked, ${l.warns24h} warned-through, ${l.explores24h} explore tests` : '')
      + ` — ${mastered} mastered, ${proving} proving`
      + (liveN ? `, ${liveN} switched live` : '') + (listedN ? `, ${listedN} listed` : '')
      + (top ? `; closest: ${top.strategy} (${top.trades} trades, ${top.game.etaLabel}${top.game.needed.length ? '; still needs: ' + top.game.needed.join(', ') : ''})` : '; no closed shadow record yet')
      + (l.stalled ? ' ⚠️ STALLED: no opens in 48h while blocking' : '')
      + (l.heartbeat?.alarm ? ` ${l.heartbeat.detail}` : '')
      + (top?.proof ? `; proof: ${top.proof.label}` : '');
  });
  if (base.experiments) {
    const ex = base.experiments;
    base.summary.push(
      `Experiment registry: ${ex.trialCount} trials logged (${ex.trialFloorNote}); `
      + `forward cohorts ${ex.cohortsCollecting} collecting / ${ex.cohortsProven} proven / ${ex.cohortsFailed} failed. `
      + 'Mastered = screen pass; live/listing need forward-proven.');
  }
  if (base.propDaily && base.propDaily.summary.days > 0) {
    const pd = base.propDaily.summary;
    base.summary.push(
      `Prop days (prop_daily, day-level only — not trades, not mastery): ${pd.winDays} green / ${pd.lossDays} red over ${pd.days} days, `
      + `net ${pd.totalPnl < 0 ? '-' : ''}$${Math.abs(pd.totalPnl).toFixed(2)}`
      + (pd.currentDrawdownFromPeak > 0 ? `, $${pd.currentDrawdownFromPeak.toFixed(2)} under the running peak` : '')
      + (pd.guardBreaches ? `, ${pd.guardBreaches} guard-breach day(s)` : '')
      + (base.propDaily.on ? '' : ' — grading paused (PROP_PNL_BRAIN=off), history shown'));
  }
  return base;
}

// ── monitor loop: auto-promotion cadence (6h, mirrors improvement loop) ─────
let _loopStarted = false;
export function startBrainMonitorLoop(): void {
  if (_loopStarted || !brainMonitorOn()) return;
  _loopStarted = true;
  const tick = async () => {
    try {
      // Owner-scoped lanes: users with Kalshi shadow activity.
      const { rows } = await pool.query(
        `SELECT DISTINCT user_id FROM kalshi_perp_shadow_trades LIMIT 50`).catch(() => ({ rows: [] as any[] }));
      for (const r of rows) await runAutoPromotions(Number(r.user_id));
    } catch (e: any) {
      console.error('[brain-monitor] cycle failed (non-fatal):', e?.message ?? e);
    }
  };
  setTimeout(() => { void tick(); }, 5 * 60_000).unref?.();
  setInterval(() => { void tick(); }, 6 * 3_600_000).unref?.();
}
