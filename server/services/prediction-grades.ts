// ── Prediction grades: dead display sections wired into the brain ──────────
// Dec 14 dead-section audit: 5-Min BTC Prediction, Polymarket BTC
// supplemental, Kalshi BTC brackets, and Sports Prediction Agent were
// live-data DISPLAY only — nothing graded them, so the brain learned
// nothing from them. This module records each prediction as a shadow
// grade (Win-Mind stamped, lane polymarket), resolves it against the
// real outcome, and books R. Shadow only: no orders, no engine starts,
// sports live auto-trade untouched. Kill switch PREDICTION_GRADES=off.
import { pool } from '../db';
import { stampWinMind } from './win-mind';

export const predictionGradesOn = () => process.env.PREDICTION_GRADES !== 'off';

let _ensured: Promise<void> | null = null;
function ensureTable(): Promise<void> {
  if (!_ensured) {
    _ensured = pool.query(`CREATE TABLE IF NOT EXISTS prediction_grades (
      id serial PRIMARY KEY, user_id int NOT NULL, kind text NOT NULL,
      strategy text NOT NULL, ref text NOT NULL, direction text,
      confidence double precision, entry_price double precision,
      context jsonb, created_at timestamptz NOT NULL DEFAULT now(),
      resolve_after timestamptz, resolved_at timestamptz,
      outcome text, r_multiple double precision)`)
      .then(() => pool.query(`CREATE INDEX IF NOT EXISTS prediction_grades_user_kind ON prediction_grades (user_id, kind, created_at)`))
      .then(() => undefined)
      .catch((e) => { _ensured = null; throw e; });
  }
  return _ensured;
}

/** Last Kalshi BTC bracket consensus — context feature stamped into
 *  BTC prediction grades (brackets stop being display-only). */
let _bracketCtx: { at: number; consensus: string | null; consensusProb: number | null; nearest: string | null; liquidity: boolean; closeTime: string | null } | null = null;
export function noteKalshiBracketContext(ev: any): void {
  if (!ev) return;
  _bracketCtx = {
    at: Date.now(),
    consensus: ev.consensusBracket?.subtitle ?? null,
    consensusProb: ev.consensusBracket?.yesProbability ?? null,
    nearest: ev.nearestBracket?.subtitle ?? null,
    liquidity: !!ev.hasActiveLiquidity,
    closeTime: ev.closeTime ?? null,
  };
}
export function kalshiBracketContext(): typeof _bracketCtx {
  return _bracketCtx && Date.now() - _bracketCtx.at < 30 * 60_000 ? _bracketCtx : null;
}

/** Pure outcome math (check-pinned). R unit = 0.1% BTC move. */
export function btcPredictionR(direction: string, entry: number, exit: number): number | null {
  if (!(entry > 0) || !(exit > 0) || direction === 'NEUTRAL') return null;
  const movePct = ((exit - entry) / entry) * 100;
  const signed = direction === 'SELL' ? -movePct : movePct;
  return Math.round((signed / 0.1) * 100) / 100;
}
/** Sports shadow R: edge pick at market price, settle win/loss. */
export function sportsPickR(won: boolean, marketPricePct: number): number | null {
  const p = Number(marketPricePct);
  if (!(p > 0 && p < 100)) return null;
  return won ? Math.round(((100 - p) / p) * 100) / 100 : -1;
}
/** Bracket contains price? (between/greater/less variants) */
export function bracketContains(b: { strikeType?: string; floorStrike?: number | null; capStrike?: number | null }, price: number): boolean | null {
  if (!(price > 0)) return null;
  const lo = b.floorStrike ?? null, hi = b.capStrike ?? null;
  if (lo != null && hi != null) return price >= lo && price <= hi;
  if (lo != null) return price >= lo;
  if (hi != null) return price <= hi;
  return null;
}

export interface PredictionGradeInput {
  userId: number; kind: 'btc5min' | 'poly_btc_sentiment' | 'kalshi_btc_bracket' | 'sports_edge';
  strategy: string; ref: string; direction?: string | null;
  confidence?: number | null; entryPrice?: number | null;
  context?: Record<string, any> | null; resolveAfterMs?: number;
  dedupeMinutes: number;
}

/** Record a shadow grade + Win-Mind stamp. Deduped per user/kind/ref/
 *  direction inside the window so a 30s poll doesn't flood the book.
 *  Fire-and-forget; never throws into a display endpoint. */
export function recordPredictionGrade(g: PredictionGradeInput): void {
  if (!predictionGradesOn()) return;
  void (async () => {
    try {
      await ensureTable();
      const { rows: dup } = await pool.query(
        `SELECT id FROM prediction_grades WHERE user_id=$1 AND kind=$2 AND ref=$3
           AND coalesce(direction,'') = coalesce($4,'')
           AND created_at >= now() - ($5 || ' minutes')::interval LIMIT 1`,
        [g.userId, g.kind, g.ref, g.direction ?? null, String(g.dedupeMinutes)]);
      if (dup.length) return;
      const { rows } = await pool.query(
        `INSERT INTO prediction_grades (user_id, kind, strategy, ref, direction, confidence, entry_price, context, resolve_after)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9) RETURNING id`,
        [g.userId, g.kind, g.strategy, g.ref, g.direction ?? null, g.confidence ?? null,
         g.entryPrice ?? null, g.context ? JSON.stringify(g.context) : null,
         g.resolveAfterMs ? new Date(g.resolveAfterMs) : null]);
      const id = rows[0]?.id;
      if (id != null) {
        const bracket = kalshiBracketContext();
        stampWinMind({
          lane: 'polymarket', userId: g.userId, tradeRef: `pred:${id}`, strategy: g.strategy,
          family: 'other',
          confluence: (g.confidence ?? 0) >= 70 ? 3 : (g.confidence ?? 0) >= 55 ? 2 : 1,
          confluenceLegs: {
            signal: true,
            confidence: (g.confidence ?? 0) >= 55,
            bracket_consensus: bracket ? true : null,
            bracket_liquidity: bracket ? bracket.liquidity : null,
          },
          expectancyBucket: g.kind,
        });
      }
    } catch { /* grading never breaks display */ }
  })();
}

const _lastResolveByUser = new Map<number, number>();
/** Pure: a BTC grade resolved long after its window grades the wrong
 *  move — past the grace it expires honestly (r null) instead of
 *  booking a stale-price win/loss. Sports get a week to go final. */
export function predictionExpired(kind: string, resolveAfterMs: number | null, createdMs: number, nowMs: number): boolean {
  if (kind === 'sports_edge') return nowMs - createdMs > 7 * 24 * 3600_000;
  const due = resolveAfterMs ?? createdMs;
  return nowMs - due > 30 * 60_000;
}
/** Resolve due grades vs real outcomes. Throttled per user; called
 *  from display endpoints AND the background loop below, so grades
 *  resolve even when nobody opens the page. */
export async function resolvePredictionGrades(userId: number): Promise<number> {
  if (!predictionGradesOn() || Date.now() - (_lastResolveByUser.get(userId) ?? 0) < 60_000) return 0;
  _lastResolveByUser.set(userId, Date.now());
  let resolved = 0;
  try {
    await ensureTable();
    const { rows } = await pool.query(
      `SELECT * FROM prediction_grades WHERE user_id=$1 AND resolved_at IS NULL
         AND kind IN ('btc5min','poly_btc_sentiment','kalshi_btc_bracket','sports_edge')
         AND (resolve_after IS NULL OR resolve_after <= now())
       ORDER BY created_at LIMIT 60`, [userId]);
    if (!rows.length) return 0;
    let btcPrice: number | null = null;
    let sports: any[] | null = null;
    for (const r of rows) {
      let outcome: string | null = null, rMult: number | null = null;
      if (predictionExpired(String(r.kind),
        r.resolve_after ? new Date(r.resolve_after).getTime() : null,
        new Date(r.created_at).getTime(), Date.now())) {
        outcome = 'expired'; rMult = null;
      } else
      if (r.kind === 'btc5min' || r.kind === 'poly_btc_sentiment' || r.kind === 'kalshi_btc_bracket') {
        if (btcPrice == null) {
          try {
            const { getBTC5MinPrediction } = await import('./btc-5min-predictor');
            btcPrice = (await getBTC5MinPrediction()).currentPrice || null;
          } catch { btcPrice = null; }
        }
        if (!btcPrice) continue;
        if (r.kind === 'kalshi_btc_bracket') {
          const ctx = r.context || {};
          const hit = bracketContains(ctx, btcPrice);
          if (hit == null) continue;
          outcome = hit ? 'win' : 'loss';
          const p = Number(ctx.consensusProb);
          rMult = p > 0 && p < 100 ? (hit ? Math.round(((100 - p) / p) * 100) / 100 : -1) : hit ? 1 : -1;
        } else {
          rMult = btcPredictionR(String(r.direction), Number(r.entry_price), btcPrice);
          if (rMult == null) { outcome = 'flat'; rMult = 0; }
          else outcome = rMult > 0 ? 'win' : rMult < 0 ? 'loss' : 'flat';
        }
      } else if (r.kind === 'sports_edge') {
        if (sports == null) {
          try {
            const { getSportsPredictions } = await import('./sports-predictor');
            sports = await getSportsPredictions();
          } catch { sports = []; }
        }
        const game = (sports || []).find((g: any) => g.gameId === r.ref);
        if (!game || game.status !== 'final' || game.homeWon == null) continue;
        const pickedHome = r.direction === 'HOME';
        const won = pickedHome === !!game.homeWon;
        const ctx = r.context || {};
        rMult = sportsPickR(won, Number(ctx.marketPricePct));
        outcome = won ? 'win' : 'loss';
      }
      if (outcome == null) continue;
      const upd = await pool.query(
        `UPDATE prediction_grades SET resolved_at=now(), outcome=$2, r_multiple=$3 WHERE id=$1 AND resolved_at IS NULL`,
        [r.id, outcome, rMult]);
      if (upd.rowCount) resolved++;
    }
  } catch { /* fail-soft */ }
  return resolved;
}

let _loopStarted = false;
/** Background resolver: every 5 min, resolve due grades for every
 *  user who has any — no page view required. Shadow grading only;
 *  kill switch PREDICTION_GRADES=off (checked each tick). */
export function startPredictionGradeResolver(): void {
  if (_loopStarted) return;
  _loopStarted = true;
  const tick = async () => {
    if (!predictionGradesOn()) return;
    try {
      await ensureTable();
      const { rows } = await pool.query(
        `SELECT DISTINCT user_id FROM prediction_grades
          WHERE resolved_at IS NULL
            AND kind IN ('btc5min','poly_btc_sentiment','kalshi_btc_bracket','sports_edge')
            AND (resolve_after IS NULL OR resolve_after <= now())
          LIMIT 50`);
      for (const r of rows) {
        // Bypass the display throttle: the loop is the resolver now.
        _lastResolveByUser.delete(Number(r.user_id));
        await resolvePredictionGrades(Number(r.user_id));
      }
    } catch { /* fail-soft; next tick retries */ }
  };
  setTimeout(() => void tick(), 45_000).unref?.();
  setInterval(() => void tick(), 5 * 60_000).unref?.();
}

export interface PredictionGradeSummary {
  kind: string; graded: number; resolved: number; wins: number;
  winRate: number | null; avgR: number | null; lastAt: string | null;
}
export async function predictionGradeSummaries(userId: number): Promise<PredictionGradeSummary[]> {
  try {
    await ensureTable();
    const { rows } = await pool.query(
      `SELECT kind, count(*)::int AS graded,
              count(*) FILTER (WHERE resolved_at IS NOT NULL AND outcome <> 'expired')::int AS resolved,
              count(*) FILTER (WHERE outcome='win')::int AS wins,
              avg(r_multiple) FILTER (WHERE resolved_at IS NOT NULL AND outcome <> 'expired') AS avg_r,
              max(created_at) AS last_at
         FROM prediction_grades WHERE user_id=$1 GROUP BY kind`, [userId]);
    return rows.map((r: any) => ({
      kind: String(r.kind), graded: Number(r.graded), resolved: Number(r.resolved),
      wins: Number(r.wins),
      winRate: Number(r.resolved) ? Number(r.wins) / Number(r.resolved) : null,
      avgR: r.avg_r == null ? null : Number(r.avg_r),
      lastAt: r.last_at ? new Date(r.last_at).toISOString() : null,
    }));
  } catch { return []; }
}
