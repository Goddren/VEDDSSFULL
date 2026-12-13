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
      expectancy_bucket TEXT,
      size_multiplier DOUBLE PRECISION,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      UNIQUE (lane, trade_ref)
    )`).catch((e: any) => { _ensured = null; throw e; });
  }
  return _ensured;
}

export interface WinMindStamp {
  lane: 'kalshi_perp' | 'sol' | 'fx' | 'crypto' | 'polymarket';
  userId: number; tradeRef: string | number; strategy: string;
  regime?: Regime | null; family?: StrategyFamily | null;
  regimeWouldBlock?: boolean | null; confluence?: number | null;
  confluenceLegs?: Record<string, boolean | null> | null;
  spreadFlag?: boolean | null; expectancyBucket?: string | null;
  sizeMultiplier?: number | null;
}

/** Fire-and-forget stamp. Never throws into an entry path. */
export function stampWinMind(s: WinMindStamp): void {
  if (!winMindOn()) return;
  ensureWinMindTable()
    .then(() => pool.query(
      `INSERT INTO win_mind_grades (lane, user_id, trade_ref, strategy, regime, family,
         regime_would_block, confluence, confluence_legs, spread_flag, expectancy_bucket, size_multiplier)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12)
       ON CONFLICT (lane, trade_ref) DO NOTHING`,
      [s.lane, s.userId, String(s.tradeRef), s.strategy, s.regime ?? null, s.family ?? null,
       s.regimeWouldBlock ?? null, s.confluence ?? null,
       s.confluenceLegs ? JSON.stringify(s.confluenceLegs) : null,
       s.spreadFlag ?? null, s.expectancyBucket ?? null, s.sizeMultiplier ?? null]))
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
