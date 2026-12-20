// ── Win-Mind v1 (Dec 12, 2026, Chris's direction) ──────────────────────────
// "Enter like a steward, exit like a winner." The exit recipes proved the
// brain was cutting winners early (R4 let-it-run leading). Entries are the
// weak link. Win-Mind grades entry QUALITY without blocking anything:
//   1. Regime (trend / range / dead) stamped on every Kalshi perp shadow
//      candidate; momentum-family in range/dead and fade-family in trend
//      get a would-block flag — graded against outcomes, never enforced,
//      until Chris promotes it with proof in hand.
//   2. Confluence score 0-4: strategy signal + watch-plan trigger + HTF
//      trend agreement + funding direction. Panel grades win rate / R by
//      tier so Chris sees whether stacked confirmation actually pays.
//   3. Spread flag: spread wider than 10% of the target distance.
//   4. Expectancy buckets: per strategy x regime from closed shadow
//      trades; negative buckets (n>=30) flagged, not blocked.
//   5. Sol: expectancy per strategy x condition bucket + size-by-edge
//      multiplier (fractional-Kelly style, capped 0.5x-1.5x) recorded as
//      a graded variant. Live sizing NEVER changes here. Sol buckets key
//      on strategy + market conditions, NEVER per-token (Chris's rule).
// Zero new AI calls. Kill switch: WIN_MIND=off covers everything.
// Nothing here touches live money, gates, sizing, or trade count.

import { pool } from '../db';

export const winMindOn = (): boolean => process.env.WIN_MIND !== 'off';
/** Active shadow enforcement (Dec 14): Win-Mind stops being record-only
 *  on SHADOW/PAPER books — spread cap + regime skip + confluence sizing
 *  actually shape the practice trade. Live sizing/orders never read this.
 *  Kill switch WIN_MIND_ACTIVE=off restores record-only everywhere. */
export const winMindActiveOn = (): boolean => winMindOn() && process.env.WIN_MIND_ACTIVE !== 'off';

export type Regime = 'trend' | 'range' | 'dead';
export type StrategyFamily = 'momentum' | 'fade' | 'other';

/** Strategy family by name — durable behavior class, not per-market. */
export function strategyFamily(strategy: string): StrategyFamily {
  const s = String(strategy || '').toLowerCase();
  if (/(fade|reversion|mean|range|structure|volume_profile|vp)/.test(s)) return 'fade';
  if (/(momentum|breakout|orb|trend|order_flow|composite|aggressive|scalping)/.test(s)) return 'momentum';
  return 'other';
}

/**
 * Regime from what the entry already knows: H1/H4 trend labels + ATR%.
 * Both timeframes pointing the same way with real movement = trend.
 * Disagreement / flat = range. ATR near zero = dead (nothing moves,
 * spread eats everything). Pure + testable.
 */
export function classifyRegime(input: {
  h1Trend?: string | null; h4Trend?: string | null; atrPct?: number | null;
}): Regime {
  const atr = Number(input.atrPct);
  if (Number.isFinite(atr) && atr > 0 && atr < 0.08) return 'dead';
  const dir = (t?: string | null) => {
    const s = String(t || '').toLowerCase();
    if (/(up|bull|long|rising)/.test(s)) return 1;
    if (/(down|bear|short|falling)/.test(s)) return -1;
    return 0;
  };
  const h1 = dir(input.h1Trend), h4 = dir(input.h4Trend);
  if (h1 !== 0 && h1 === h4) return 'trend';
  if (h4 !== 0 && h1 === 0 && Number.isFinite(atr) && atr >= 0.35) return 'trend';
  return 'range';
}

/** Would the regime rule have blocked this entry? Recorded, not enforced. */
export function regimeWouldBlock(family: StrategyFamily, regime: Regime): boolean {
  if (family === 'momentum') return regime !== 'trend';
  if (family === 'fade') return regime === 'trend';
  return regime === 'dead';
}

/**
 * HTF alignment leg (Dec 16 fix): true only when the H4 trend actually
 * agrees with the trade direction, false only when it strictly opposes,
 * null when H4 is NEUTRAL/unknown — neutral is missing confirmation,
 * never counted as opposed (the old inline read stamped NEUTRAL false).
 */
export function htfAlignedOf(h4Trend: string | null | undefined, direction: string): boolean | null {
  const t = String(h4Trend || '').toUpperCase();
  if (t !== 'BULLISH' && t !== 'BEARISH') return null;
  return direction === 'short' ? t === 'BEARISH' : t === 'BULLISH';
}

/**
 * H4 closes from the H1 closes already in hand (Dec 16 fix): every 4th
 * hourly close, anchored on the latest bar — same derivation the crypto
 * lane uses. The perp lane used to re-fetch hourly candles in a second
 * API call per ticker and swallow failures to [], so the HTF leg read
 * null on ~90% of grades (122/133 after #207) and selective_pass_htf
 * could never fire. Deriving from fetched bars removes that call.
 */
export function h4ClosesFromHourly(hourlyCloses: number[]): number[] {
  return hourlyCloses.filter((_, i) => (hourlyCloses.length - 1 - i) % 4 === 0);
}

/** Confluence 0-4: signal (always true at entry) + plan + HTF + funding. */
export function confluenceScore(input: {
  viaPlan?: boolean | null; htfAligned?: boolean | null;
  direction?: string | null; fundingRate?: number | null;
}): { score: number; legs: Record<string, boolean | null> } {
  const fr = input.fundingRate == null ? null : Number(input.fundingRate);
  // Funding pays the side opposite the crowd: long with negative funding
  // (shorts pay longs) or short with positive funding = tailwind.
  const fundingLeg = fr == null || !Number.isFinite(fr) || fr === 0 ? null
    : (String(input.direction).toLowerCase() === 'short' ? fr > 0 : fr < 0);
  const legs: Record<string, boolean | null> = {
    signal: true,
    plan: input.viaPlan == null ? null : !!input.viaPlan,
    htf: input.htfAligned == null ? null : !!input.htfAligned,
    funding: fundingLeg,
  };
  const score = Object.values(legs).filter(v => v === true).length;
  return { score, legs };
}

/** Spread wider than 10% of the distance to target = flagged entry. */
export function spreadFlag(input: {
  spreadBps?: number | null; slPct?: number | null; targetR?: number | null;
}): boolean | null {
  const spreadPct = Number(input.spreadBps) / 100;
  const targetPct = Number(input.slPct) * (Number(input.targetR) || 2);
  if (!Number.isFinite(spreadPct) || !Number.isFinite(targetPct) || targetPct <= 0) return null;
  return spreadPct > targetPct * 0.10;
}

export interface ExpectancyBucket {
  strategy: string; bucket: string; n: number;
  winRate: number | null; avgR: number | null; expectancyR: number | null;
  flagged: boolean; // n>=30 and expectancy negative — Chris's call to gate
}

/** Pure expectancy aggregation over closed trades with known R. */
export function expectancyBuckets(
  rows: Array<{ strategy: string; bucket: string; r: number | null }>,
): ExpectancyBucket[] {
  const map = new Map<string, { strategy: string; bucket: string; rs: number[] }>();
  for (const row of rows) {
    if (row.r == null || !Number.isFinite(Number(row.r))) continue;
    const key = `${row.strategy}|${row.bucket}`;
    if (!map.has(key)) map.set(key, { strategy: row.strategy, bucket: row.bucket, rs: [] });
    map.get(key)!.rs.push(Number(row.r));
  }
  return Array.from(map.values()).map(({ strategy, bucket, rs }: { strategy: string; bucket: string; rs: number[] }) => {
    const n = rs.length;
    const wins = rs.filter((r: number) => r > 0).length;
    const avgR = n ? rs.reduce((a: number, b: number) => a + b, 0) / n : null;
    return {
      strategy, bucket, n,
      winRate: n ? wins / n : null,
      avgR, expectancyR: avgR,
      flagged: n >= 30 && avgR != null && avgR < 0,
    };
  }).sort((a, b) => b.n - a.n);
}

/**
 * Size-by-edge multiplier (Sol graded variant): fractional Kelly from the
 * bucket's own record, hard-capped 0.5x-1.5x, neutral 1x until n>=20.
 * Recorded only — never applied to live or shadow sizing in v1.
 */
export function sizeByEdgeMultiplier(bucket: { n: number; winRate: number | null; avgR: number | null } | null): number {
  if (!bucket || bucket.n < 20 || bucket.winRate == null || bucket.avgR == null) return 1;
  // Kelly fraction approx: edge / variance proxy, quarter-Kelly, then map
  // [-0.25, +0.25] edge onto [0.5, 1.5].
  const edge = Math.max(-0.25, Math.min(0.25, bucket.avgR * 0.25));
  return Math.round((1 + edge * 2) * 100) / 100;
}


// ── active shadow rules (pure, pinned in check-fx-brain-winmind) ────────────
/** Spread cap: spread wider than 10% of target distance = cover charge too
 *  heavy, shadow entry skipped (same line spreadFlag graded). */
export function spreadCapBlocks(input: { spreadBps?: number | null; slPct?: number | null; targetR?: number | null }): boolean {
  return winMindActiveOn() && spreadFlag(input) === true;
}
/** Confluence size-by-edge for shadow books: stacked confirmation sizes up,
 *  thin confirmation sizes down. 0-1 legs 0.5x, 2 legs 0.75x, 3 legs 1x, 4 legs 1.25x. */
export function confluenceSizeMultiplier(score: number | null | undefined): number {
  if (!winMindActiveOn()) return 1;
  const n = Number(score);
  if (!Number.isFinite(n)) return 1;
  return n >= 4 ? 1.25 : n === 3 ? 1 : n === 2 ? 0.75 : 0.5;
}
/** Regime would-block, now enforced on shadow: skip the practice entry
 *  (still graded blocked: so the skip itself accumulates proof). */
export function regimeShadowBlocks(family: StrategyFamily, regime: Regime): boolean {
  return winMindActiveOn() && regimeWouldBlock(family, regime);
}

// ── selective gate (Dec 15 night audit, Chris fix #2) ─────────────────────
// The blanket regime block choked the perp lane shut: 98% of grades
// blocked, zero opens since Dec 14, so the #197 partial bank never got
// a stamped entry to fire on. Selective replacement, shadow only:
//   • spread cap stays a hard block (cost, not opinion) — never explored
//   • confluence < 2 (signal alone) never trades — 1-leg entries are
//     where the 5% win rate was born; explore-eligible for proof
//   • HTF-aligned + confluence ≥2 PASSES even on a regime mismatch —
//     the higher timeframe agreeing is the confirmation that matters
//   • regime-fit + confluence ≥2 passes (HTF-opposed still faces the
//     HTF gate downstream, with its own explore slice)
//   • everything else blocks, explore-eligible (deterministic 1-in-10,
//     daily-capped, shared cap) so the lane keeps learning
// Kill switch: KALSHI_SELECTIVE_GATE=off restores the blanket
// spread/regime block exactly.
export const selectiveGateOn = (): boolean => process.env.KALSHI_SELECTIVE_GATE !== 'off';
// Spread-explore (Dec 17 audit): cap mostly right — 300+bps overnight
// spreads eat the whole target and stay hard-blocked forever (>100bps
// never explores). Marginal band only: spread 10-20% of target AND
// <=75bps absolute AND HTF-aligned AND confluence >=2 may take the
// shared 1-in-10 daily-capped explore slice, stamped spread_explore,
// shadow only. Kill switch: KALSHI_SPREAD_EXPLORE=off.
export const spreadExploreOn = (): boolean => process.env.KALSHI_SPREAD_EXPLORE !== 'off';
export function spreadExploreEligible(input: {
  spreadBps?: number | null; slPct?: number | null; targetR?: number | null;
  htfAligned?: boolean | null; confluence?: number | null;
}): boolean {
  if (!spreadExploreOn()) return false;
  const bps = Number(input.spreadBps);
  if (!Number.isFinite(bps) || bps > 75) return false; // >100 hard-blocked; 75 is the explore ceiling
  if (input.htfAligned !== true || !(Number(input.confluence) >= 2)) return false;
  const targetPct = Number(input.slPct) * (Number(input.targetR) || 2);
  if (!Number.isFinite(targetPct) || targetPct <= 0) return false;
  const ratio = (bps / 100) / targetPct;
  return ratio > 0.10 && ratio <= 0.20;
}
export interface SelectiveGateDecision {
  action: 'pass' | 'block';
  reason: 'selective_pass_htf' | 'regime_fit' | 'winmind_spread' | 'winmind_low_confluence' | 'winmind_regime';
  exploreEligible: boolean;
}
export function selectiveGateDecision(input: {
  family: StrategyFamily; regime: Regime;
  htfAligned: boolean | null; confluence: number; spreadBlock: boolean;
  spreadExploreEligible?: boolean;
}): SelectiveGateDecision {
  if (input.spreadBlock) return { action: 'block', reason: 'winmind_spread', exploreEligible: input.spreadExploreEligible === true };
  if (!(input.confluence >= 2)) return { action: 'block', reason: 'winmind_low_confluence', exploreEligible: true };
  if (input.htfAligned === true) return { action: 'pass', reason: 'selective_pass_htf', exploreEligible: false };
  if (!regimeWouldBlock(input.family, input.regime)) return { action: 'pass', reason: 'regime_fit', exploreEligible: false };
  return { action: 'block', reason: 'winmind_regime', exploreEligible: true };
}
/** Perp cost floor, real this time (Dec 14 audit): 24bps round trip on a
 *  0.8% stop = -1.30R at the stop. Stop must be >= 6x round-trip cost so
 *  a stop-out books ~-1.17R worst case, target side nets a true 2R.
 *  Returns the minimum slPct; caller raises the stop to it (never skips
 *  the whole ticker — ATR stops below the floor widen to the floor). */
export function perpCostFloorSlPct(costBps: number, mult = 6): number {
  const c = Number(costBps);
  return Number.isFinite(c) && c > 0 ? (mult * c) / 100 : 0;
}
export function perpEffectiveSlPct(slPct: number, costBps: number, slHi: number): number {
  return Math.min(slHi, Math.max(slPct, perpCostFloorSlPct(costBps)));
}
/** Target distance (%) for a NET 2R: gross move must cover cost too.
 *  R3 wide stop keeps the same net target off the BASE stop. */
export function perpNetTargetPct(baseSlPct: number, costBps: number, targetR = 2): number {
  return baseSlPct * targetR + (Number(costBps) || 0) / 100;
}
/** Cross-strategy dedupe (Dec 14: 6 duplicate pairs + 5 opposing live in
 *  the book at once). One open shadow per underlying+direction across ALL
 *  strategies; opposing direction on same underlying also blocked (netting
 *  two practice trades against each other teaches nothing). Variants are
 *  graded via win_mind blocked: stamps, not opened. */
export function perpDedupeVerdict(
  open: Array<{ underlying: string; direction?: string | null }>,
  underlying: string, direction: string,
): 'duplicate' | 'opposing' | null {
  const u = String(underlying).toUpperCase();
  const d = String(direction).toLowerCase();
  let opposing = false;
  for (const o of open) {
    if (String(o.underlying).toUpperCase() !== u) continue;
    const od = String(o.direction || '').toLowerCase();
    if (!od || od === d) return 'duplicate';
    opposing = true;
  }
  return opposing ? 'opposing' : null;
}
/** Trail protect: once peak >= +1R gross, floor locks at breakeven+cost
 *  (net ~0). 113 perp trades reached +1R, only 14 closed green — this is
 *  the give-back killer. Returns floor gain % or null. */
export function trailProtectFloorPct(peakGainPct: number, slPct: number, costBps: number): number | null {
  if (!(slPct > 0) || !(peakGainPct / slPct >= 1)) return null;
  return (Number(costBps) || 0) / 100;
}

// ── storage: one self-created grades table, both lanes ─────────────────────
let _ensured: Promise<any> | null = null;
function ensureWinMindTable(): Promise<any> {
  if (!_ensured) {
    _ensured = pool.query(`CREATE TABLE IF NOT EXISTS win_mind_grades (
      id SERIAL PRIMARY KEY,
      lane TEXT NOT NULL,
      user_id INTEGER NOT NULL,
      trade_ref TEXT NOT NULL,
      strategy TEXT NOT NULL,
      regime TEXT,
      family TEXT,
      regime_would_block BOOLEAN,
      confluence INTEGER,
      confluence_legs JSONB,
      spread_flag BOOLEAN,
      spread_bps DOUBLE PRECISION,
      expectancy_bucket TEXT,
      size_multiplier DOUBLE PRECISION,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (lane, trade_ref)
    )`).then(() => pool.query(`ALTER TABLE win_mind_grades ADD COLUMN IF NOT EXISTS spread_bps DOUBLE PRECISION`))
      .catch((e: any) => { _ensured = null; throw e; });
  }
  return _ensured;
}

export interface WinMindStamp {
  lane: 'kalshi_perp' | 'sol' | 'fx' | 'crypto' | 'polymarket' | 'kalshi_event';
  userId: number; tradeRef: string | number; strategy: string;
  regime?: Regime | null; family?: StrategyFamily | null;
  regimeWouldBlock?: boolean | null; confluence?: number | null;
  confluenceLegs?: Record<string, boolean | null> | null;
  spreadFlag?: boolean | null; spreadBps?: number | null; expectancyBucket?: string | null;
  sizeMultiplier?: number | null;
}

/** Fire-and-forget stamp. Never throws into an entry path. */
export function stampWinMind(s: WinMindStamp): Promise<void> {
  if (!winMindOn()) return Promise.resolve();
  return ensureWinMindTable()
    .then(() => pool.query(
      `INSERT INTO win_mind_grades (lane, user_id, trade_ref, strategy, regime, family,
         regime_would_block, confluence, confluence_legs, spread_flag, expectancy_bucket, size_multiplier, spread_bps)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13)
       ON CONFLICT (lane, trade_ref) DO NOTHING`,
      [s.lane, s.userId, String(s.tradeRef), s.strategy, s.regime ?? null, s.family ?? null,
       s.regimeWouldBlock ?? null, s.confluence ?? null,
       s.confluenceLegs ? JSON.stringify(s.confluenceLegs) : null,
       s.spreadFlag ?? null, s.expectancyBucket ?? null, s.sizeMultiplier ?? null,
       s.spreadBps != null && Number.isFinite(Number(s.spreadBps)) ? Number(s.spreadBps) : null]))
    .then(() => undefined)
    .catch(() => {});
}

// ── panel report: what the brain is learning, in numbers ───────────────────
export interface WinMindPanelReport {
  on: boolean;
  gradedEntries: number;
  /** Hard-blocked candidates graded anyway (trade_ref 'blocked:...') so
   *  the brain's blocks themselves accumulate proof. */
  blockedGrades: number;
  confluenceTiers: Array<{ tier: number; n: number; winRate: number | null; avgR: number | null }>;
  regimeProof: Array<{ label: string; n: number; winRate: number | null; avgR: number | null }>;
  spreadProof: Array<{ label: string; n: number; winRate: number | null; avgR: number | null }>;
  expectancy: ExpectancyBucket[];
  solExpectancy: ExpectancyBucket[];
  solSizeVariant: { n: number; avgMultiplier: number | null };
}

const agg = (rows: any[]) => {
  const rs = rows.map(r => Number(r.r)).filter(Number.isFinite);
  return {
    n: rs.length,
    winRate: rs.length ? rs.filter(r => r > 0).length / rs.length : null,
    avgR: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null,
  };
};

export async function getWinMindPanelReport(userId: number): Promise<WinMindPanelReport> {
  const empty: WinMindPanelReport = {
    on: winMindOn(), gradedEntries: 0, blockedGrades: 0, confluenceTiers: [], regimeProof: [],
    spreadProof: [], expectancy: [], solExpectancy: [], solSizeVariant: { n: 0, avgMultiplier: null },
  };
  if (!winMindOn()) return empty;
  try {
    await ensureWinMindTable();
    // Kalshi: graded entries joined to closed outcomes.
    const { rows: kRows } = await pool.query(
      `SELECT g.strategy, g.regime, g.regime_would_block, g.confluence, g.spread_flag,
              t.r_multiple AS r
         FROM win_mind_grades g
         JOIN kalshi_perp_shadow_trades t
           ON t.id = CASE WHEN g.trade_ref ~ '^[0-9]+$' THEN g.trade_ref::int END
          AND t.user_id = g.user_id
        WHERE g.lane='kalshi_perp' AND g.user_id=$1 AND t.status='closed'`, [userId]);
    const { rows: cnt } = await pool.query(
      `SELECT count(*) FILTER (WHERE trade_ref ~ '^[0-9]+$')::int AS n,
              count(*) FILTER (WHERE trade_ref LIKE 'blocked:%')::int AS blocked
         FROM win_mind_grades WHERE user_id=$1`, [userId]);
    const tiers = [1, 2, 3, 4].map(tier => ({
      tier, ...agg(kRows.filter((r: any) => Number(r.confluence) === tier)),
    })).filter(t => t.n > 0);
    const regimeProof = [
      { label: 'Right weather for the play', ...agg(kRows.filter((r: any) => r.regime_would_block === false)) },
      { label: 'Fighting the weather (would-block)', ...agg(kRows.filter((r: any) => r.regime_would_block === true)) },
    ].filter(x => x.n > 0);
    const spreadProof = [
      { label: 'Clean spread — low cover charge', ...agg(kRows.filter((r: any) => r.spread_flag === false)) },
      { label: 'Wide spread — heavy tax up front', ...agg(kRows.filter((r: any) => r.spread_flag === true)) },
    ].filter(x => x.n > 0);
    const expectancy = expectancyBuckets(kRows.map((r: any) => ({
      strategy: r.strategy, bucket: r.regime || 'unknown', r: r.r == null ? null : Number(r.r),
    })));
    // Sol: expectancy from shadow context closes, bucket = condition tag
    // stamped at entry; size variant from grades table.
    const { rows: sRows } = await pool.query(
      `SELECT g.strategy, g.expectancy_bucket AS bucket, g.size_multiplier,
              c.net_pct, c.r_multiple
         FROM win_mind_grades g
         LEFT JOIN sol_shadow_context c ON c.position_id = g.trade_ref AND c.user_id = g.user_id
        WHERE g.lane='sol' AND g.user_id=$1`, [userId]).catch(() => ({ rows: [] as any[] }));
    const solExpectancy = expectancyBuckets(sRows
      .filter((r: any) => r.net_pct != null)
      .map((r: any) => ({
        strategy: r.strategy, bucket: r.bucket || 'all',
        // Real R when the close stamped it; else net % in 10%-stop units.
        r: r.r_multiple != null ? Number(r.r_multiple) : Number(r.net_pct) / 10,
      })));
    const mults = sRows.map((r: any) => Number(r.size_multiplier)).filter(Number.isFinite);
    return {
      on: true,
      gradedEntries: Number(cnt[0]?.n ?? 0),
      blockedGrades: Number(cnt[0]?.blocked ?? 0),
      confluenceTiers: tiers, regimeProof, spreadProof, expectancy, solExpectancy,
      solSizeVariant: {
        n: mults.length,
        avgMultiplier: mults.length ? mults.reduce((a: number, b: number) => a + b, 0) / mults.length : null,
      },
    };
  } catch {
    return empty;
  }
}

// ── monitor report: per-lane Win-Mind grading (Dec 14) ─────────────────────
// ONE source for Brain Monitor panel + Vault Home BrainRoadCard: embedded
// as lanes[].winMind in /api/brain-monitor. Grades today/total, confluence
// + regime + spread distribution, avgR by tier (joined to each lane's real
// closed book), recent setups with street verdict. Fail-soft per lane.
export interface WinMindLaneReport {
  lane: string; on: boolean; active: boolean;
  gradesToday: number; gradesTotal: number; blockedGrades: number;
  confluence: Array<{ tier: number; n: number; winRate: number | null; avgR: number | null }>;
  regime: Array<{ label: string; n: number; winRate: number | null; avgR: number | null }>;
  spread: Array<{ label: string; n: number; winRate: number | null; avgR: number | null }>;
  recent: Array<{ strategy: string; confluence: number | null; regime: string | null; verdict: string; at: string }>;
  summaryLine: string;
}
const WINMIND_LANES = ['kalshi_perp', 'sol', 'crypto', 'fx', 'polymarket'] as const;
// Closed-book R per lane, keyed to win_mind_grades.trade_ref conventions:
// kalshi numeric id; sol position_id; crypto `crypto:<paper id>` /
// `cryptoshadow:<id>`; fx numeric brain_shadow id / `fxds:<decision id>` /
// `fxpaper:<id>` (R from pnl vs stop distance); polymarket market_ref rows
// join on strategy+approx — outcomes carry no grade ref, so R joins via
// expectancy bucket counts only (recent verdicts still flow).
const LANE_R_SQL: Record<string, string> = {
  kalshi_perp: `SELECT g.id AS gid, t.r_multiple AS r FROM win_mind_grades g
    JOIN kalshi_perp_shadow_trades t ON t.id = CASE WHEN g.trade_ref ~ '^[0-9]+$' THEN g.trade_ref::int END
      AND t.user_id = g.user_id
    WHERE g.lane='kalshi_perp' AND g.user_id=$1 AND t.status='closed' AND t.r_multiple IS NOT NULL`,
  sol: `SELECT g.id AS gid, COALESCE(c.r_multiple, CASE WHEN c.sl_pct > 0 THEN c.net_pct / c.sl_pct END) AS r
    FROM win_mind_grades g JOIN sol_shadow_context c ON c.position_id = g.trade_ref AND c.user_id = g.user_id
    WHERE g.lane='sol' AND g.user_id=$1 AND c.closed_at IS NOT NULL AND c.net_pct IS NOT NULL`,
  crypto: `SELECT g.id AS gid, t.r_multiple AS r FROM win_mind_grades g
    JOIN crypto_paper_trades t ON g.trade_ref = 'crypto:' || t.id::text AND t.user_id = g.user_id
    WHERE g.lane='crypto' AND g.user_id=$1 AND t.status='closed' AND t.r_multiple IS NOT NULL
    UNION ALL
    SELECT g.id AS gid, t.r_multiple AS r FROM win_mind_grades g
    JOIN crypto_shadow_trades t ON g.trade_ref = 'cryptoshadow:' || t.id::text AND t.user_id = g.user_id
    WHERE g.lane='crypto' AND g.user_id=$1 AND t.status='closed' AND t.r_multiple IS NOT NULL`,
  fx: `SELECT g.id AS gid, t.r_multiple AS r FROM win_mind_grades g
    JOIN brain_shadow_trades t ON t.id = CASE WHEN g.trade_ref ~ '^[0-9]+$' THEN g.trade_ref::int END
      AND t.user_id = g.user_id
    WHERE g.lane='fx' AND g.user_id=$1 AND t.status IN ('win','loss') AND t.r_multiple IS NOT NULL
    UNION ALL
    SELECT g.id AS gid, t.r_multiple AS r FROM win_mind_grades g
    JOIN fx_decision_shadow t ON g.trade_ref = 'fxds:' || t.id::text AND t.user_id = g.user_id
    WHERE g.lane='fx' AND g.user_id=$1 AND t.outcome IN ('tp','sl','timeout') AND t.r_multiple IS NOT NULL
    UNION ALL
    SELECT g.id AS gid, CASE WHEN t.stop_loss IS NOT NULL AND t.entry_price > 0 AND abs(t.entry_price - t.stop_loss) > 0
        AND t.pnl IS NOT NULL AND t.lot_size > 0
      THEN (t.pnl / (t.lot_size * 100000 * abs(t.entry_price - t.stop_loss))) END AS r
    FROM win_mind_grades g
    JOIN fx_paper_trades t ON g.trade_ref = 'fxpaper:' || t.id::text AND t.user_id = g.user_id
    WHERE g.lane='fx' AND g.user_id=$1 AND t.status='closed'`,
  polymarket: `SELECT g.id AS gid, t.r_multiple AS r FROM win_mind_grades g
    JOIN prediction_grades t ON g.trade_ref = 'pred:' || t.id::text AND t.user_id = g.user_id
    WHERE g.lane='polymarket' AND g.user_id=$1 AND t.resolved_at IS NOT NULL AND t.r_multiple IS NOT NULL
    UNION ALL
    -- Shadow lane (Dec 19): polyshadow:<id> grades join the closed shadow
    -- row's own R — the first Polymarket grades with a real book behind
    -- them (prediction_grades above has 0 rows).
    SELECT g.id AS gid, t.r_multiple AS r FROM win_mind_grades g
    JOIN polymarket_shadow_trades t ON g.trade_ref = 'polyshadow:' || t.id::text AND t.user_id = g.user_id
    WHERE g.lane='polymarket' AND g.user_id=$1 AND t.status='closed'
      AND t.exclude_from_stats IS NOT TRUE AND t.r_multiple IS NOT NULL`,
};
export function winMindVerdict(g: { confluence: number | null; regimeWouldBlock: boolean | null; spreadFlag: boolean | null; blocked: boolean }): string {
  if (g.blocked) return 'blocked — graded anyway so the block gotta prove itself';
  if (g.spreadFlag) return 'wide spread — cover charge too heavy, size down or pass';
  if (g.regimeWouldBlock) return 'fighting the weather — wrong conditions for this play';
  if ((g.confluence ?? 0) >= 3) return 'stacked confirmation — this is the setup we want';
  if ((g.confluence ?? 0) === 2) return 'decent look — two legs agreeing, keep it honest size';
  return 'thin look — one leg only, small or pass';
}
export async function getWinMindMonitorReport(userId: number): Promise<Record<string, WinMindLaneReport>> {
  const out: Record<string, WinMindLaneReport> = {};
  for (const lane of WINMIND_LANES) {
    out[lane] = {
      lane, on: winMindOn(), active: winMindActiveOn(), gradesToday: 0, gradesTotal: 0,
      blockedGrades: 0, confluence: [], regime: [], spread: [], recent: [],
      summaryLine: 'Win-Mind: no grades yet on this lane — entries get graded as they fire.',
    };
  }
  if (!winMindOn()) return out;
  try {
    await ensureWinMindTable();
    const { rows: grades } = await pool.query(
      `SELECT id, lane, strategy, regime, regime_would_block, confluence, spread_flag, trade_ref, created_at
         FROM win_mind_grades WHERE user_id=$1 ORDER BY created_at DESC LIMIT 5000`, [userId]);
    const rByGid = new Map<number, number>();
    for (const lane of WINMIND_LANES) {
      try {
        const { rows } = await pool.query(LANE_R_SQL[lane], [userId]);
        for (const r of rows) if (r.r != null && Number.isFinite(Number(r.r))) rByGid.set(Number(r.gid), Number(r.r));
      } catch { /* lane book missing — grades still count */ }
    }
    const todayMs = Date.now() - 24 * 3_600_000;
    for (const lane of WINMIND_LANES) {
      const gs = grades.filter((g: any) => g.lane === lane);
      if (!gs.length) continue;
      const rep = out[lane];
      rep.gradesTotal = gs.length;
      rep.gradesToday = gs.filter((g: any) => new Date(g.created_at).getTime() >= todayMs).length;
      rep.blockedGrades = gs.filter((g: any) => String(g.trade_ref).startsWith('blocked:')).length;
      const withR = gs.map((g: any) => ({ ...g, r: rByGid.get(Number(g.id)) ?? null }));
      rep.confluence = [0, 1, 2, 3, 4].map((tier) => ({
        tier, ...agg(withR.filter((g: any) => Number(g.confluence) === tier && g.r != null)),
        n: gs.filter((g: any) => Number(g.confluence) === tier).length,
      })).filter((t) => t.n > 0);
      rep.regime = [
        { label: 'Right weather', ...agg(withR.filter((g: any) => g.regime_would_block === false && g.r != null)), n: gs.filter((g: any) => g.regime_would_block === false).length },
        { label: 'Fighting the weather', ...agg(withR.filter((g: any) => g.regime_would_block === true && g.r != null)), n: gs.filter((g: any) => g.regime_would_block === true).length },
        { label: 'Weather unknown', ...agg(withR.filter((g: any) => g.regime_would_block == null && g.r != null)), n: gs.filter((g: any) => g.regime_would_block == null).length },
      ].filter((x) => x.n > 0);
      rep.spread = [
        { label: 'Clean spread', ...agg(withR.filter((g: any) => g.spread_flag === false && g.r != null)), n: gs.filter((g: any) => g.spread_flag === false).length },
        { label: 'Wide spread — heavy tax', ...agg(withR.filter((g: any) => g.spread_flag === true && g.r != null)), n: gs.filter((g: any) => g.spread_flag === true).length },
      ].filter((x) => x.n > 0);
      rep.recent = gs.slice(0, 5).map((g: any) => ({
        strategy: String(g.strategy), confluence: g.confluence == null ? null : Number(g.confluence),
        regime: g.regime ?? null,
        verdict: winMindVerdict({
          confluence: g.confluence == null ? null : Number(g.confluence),
          regimeWouldBlock: g.regime_would_block, spreadFlag: g.spread_flag,
          blocked: String(g.trade_ref).startsWith('blocked:'),
        }),
        at: new Date(g.created_at).toISOString(),
      }));
      const best = [...rep.confluence].filter((t) => t.avgR != null).sort((a, b) => (b.avgR ?? -9) - (a.avgR ?? -9))[0];
      rep.summaryLine = `Win-Mind ${rep.active ? 'active in shadow' : 'grading'}: ${rep.gradesToday} grades today, ${rep.gradesTotal} total`
        + (best ? ` — best tier ${best.tier}/4 confluence at ${best.avgR! >= 0 ? '+' : ''}${best.avgR!.toFixed(2)}R avg` : ' — outcomes still cooking')
        + (rep.blockedGrades ? `, ${rep.blockedGrades} blocked setups graded for proof` : '') + '.';
    }
  } catch { /* fail-soft: empty lanes, honest summary */ }
  return out;
}
