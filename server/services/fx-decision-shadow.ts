// ── FX decision shadow: AI lane vs rules lane ───────────────────────────────
// Logs both lanes' picks on every scan, resolves each pick against real M15
// bars (first touch of SL/TP, 24h timeout, spread cost subtracted in R) and
// serves the comparison report. Never trades; every write is fire-and-forget
// and swallows errors so it cannot change the engine's behaviour.
import { pool } from '../db';
import { barsFor } from './fx-models';

const DDL = `
CREATE TABLE IF NOT EXISTS fx_decision_shadow (
  id serial PRIMARY KEY,
  user_id integer NOT NULL,
  scan_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  symbol text,
  session text,
  hour_utc smallint,
  lane text NOT NULL,
  mode text NOT NULL,
  acted boolean NOT NULL DEFAULT false,
  picked boolean NOT NULL DEFAULT false,
  ai_status text,
  direction text,
  score real,
  terms jsonb,
  entry real, sl real, tp real,
  gate_result text,
  resolved_at timestamptz,
  outcome text,
  r_multiple real,
  mfe_r real,
  mae_r real
);
CREATE INDEX IF NOT EXISTS fx_decision_shadow_user_idx ON fx_decision_shadow (user_id, created_at);
CREATE INDEX IF NOT EXISTS fx_decision_shadow_open_idx ON fx_decision_shadow (created_at) WHERE resolved_at IS NULL AND picked;
`;

let ensured: Promise<void> | null = null;
export function ensureDecisionShadowTable(): Promise<void> {
  if (!ensured) {
    ensured = pool.query(DDL).then(() => undefined).catch((e: any) => {
      console.error('[fx-decision-shadow] ensure table failed (non-fatal):', e?.message || e);
      ensured = null;
    });
  }
  return ensured;
}

export interface ShadowRow {
  userId: number; scanId: string; lane: 'ai' | 'rules'; mode: string;
  symbol?: string | null; session?: string | null; hourUtc?: number;
  acted?: boolean; picked?: boolean; aiStatus?: string | null;
  direction?: string | null; score?: number | null; terms?: any;
  entry?: number | null; sl?: number | null; tp?: number | null; gateResult?: string | null;
}

// ── Level guard (Dec 21, 2026 shadow-grading audit) ────────────────────────
// Root cause of the inflated FX shadow R (AUDUSD et al.): the AI prompt
// (live-trading-engine.ts) tells the model to emit SL/TP as pip DISTANCES
// ("Set SL/TP as DISTANCES from entry (e.g. 15 pips SL)"), but every
// consumer of fx_decision_shadow treats sl/tp as PRICES. A BUY AUDUSD row
// could land entry=0.66, sl=15, tp=30 and the resolvers would book a
// fantasy R off levels that were never prices. This guard does NOT convert
// distances to prices (that guess belongs to the live prompt/processDecision
// path, flagged separately — shadow code must not invent levels): a picked
// row whose levels cannot be prices for its direction is stamped
// outcome='invalid_levels' at write time — row kept for audit, no R, no
// Win-Mind stamp, never resolved against bars. Both resolvers run the same
// stamp as a pre-pass so rows written before this guard (or with the kill
// switch flipped) are caught before pricing too.
// Kill switch: FX_SHADOW_LEVEL_GUARD=off (restores pre-guard behaviour).
export const fxShadowLevelGuardOn = () => process.env.FX_SHADOW_LEVEL_GUARD !== 'off';
/** Max plausible SL distance as a fraction of entry (5%). */
export const FX_SHADOW_MAX_SL_FRACTION = 0.05;
/** Max plausible TP distance as a fraction of entry (15%). */
export const FX_SHADOW_MAX_TP_FRACTION = 0.15;

export interface FxShadowLevelsVerdict { valid: boolean; reason: string | null }

/** Pure level sanity: BUY needs sl < entry < tp, SELL needs tp < entry < sl,
 *  with SL within 5% and TP within 15% of entry. Anything else cannot be a
 *  price triple for an FX/index/metal pick (pip distances, wrong-side
 *  levels, missing/non-finite values) and must never book R. */
export function fxShadowLevelsVerdict(
  direction: string | null | undefined,
  entry: number | null | undefined,
  sl: number | null | undefined,
  tp: number | null | undefined,
): FxShadowLevelsVerdict {
  const dir = String(direction ?? '').toUpperCase();
  if (dir !== 'BUY' && dir !== 'SELL') return { valid: false, reason: 'bad_direction' };
  const e = Number(entry), s = Number(sl), t = Number(tp);
  if (entry == null || sl == null || tp == null
    || !Number.isFinite(e) || !Number.isFinite(s) || !Number.isFinite(t) || !(e > 0) || !(s > 0) || !(t > 0)) {
    return { valid: false, reason: 'missing_levels' };
  }
  if (dir === 'BUY' && !(s < e && e < t)) return { valid: false, reason: 'wrong_side' };
  if (dir === 'SELL' && !(t < e && e < s)) return { valid: false, reason: 'wrong_side' };
  if (Math.abs(e - s) > e * FX_SHADOW_MAX_SL_FRACTION) return { valid: false, reason: 'sl_too_far' };
  if (Math.abs(t - e) > e * FX_SHADOW_MAX_TP_FRACTION) return { valid: false, reason: 'tp_too_far' };
  return { valid: true, reason: null };
}

/** SQL mirror of fxShadowLevelsVerdict for rows that HAVE all three levels
 *  (missing-level rows keep their existing 'unpriced' stamp). Used by both
 *  resolvers' pre-pass; the check script pins the caps/side logic to the
 *  pure function above. */
export const FX_SHADOW_INVALID_LEVELS_SQL = `(
  entry IS NOT NULL AND sl IS NOT NULL AND tp IS NOT NULL AND (
    entry <= 0 OR sl <= 0 OR tp <= 0
    OR direction IS NULL OR upper(direction) NOT IN ('BUY', 'SELL')
    OR (upper(direction) = 'BUY' AND NOT (sl < entry AND entry < tp))
    OR (upper(direction) = 'SELL' AND NOT (tp < entry AND entry < sl))
    OR abs(entry - sl) > entry * ${FX_SHADOW_MAX_SL_FRACTION}
    OR abs(tp - entry) > entry * ${FX_SHADOW_MAX_TP_FRACTION}
  )
)`;

/** Bulk-stamp open picked rows with impossible levels as 'invalid_levels'
 *  (no R). Optionally scoped to one user+symbol (the EA-bars resolver).
 *  Returns rows stamped; never throws into a resolver. */
export async function stampInvalidFxShadowLevels(scope?: { userId: number; symbol: string }): Promise<number> {
  if (!fxShadowLevelGuardOn()) return 0;
  try {
    const scoped = scope ? ` AND user_id = $1 AND symbol = $2` : '';
    const res = await pool.query(
      `UPDATE fx_decision_shadow
          SET resolved_at = now(), outcome = 'invalid_levels', r_multiple = NULL,
              terms = COALESCE(terms, '{}'::jsonb) || jsonb_build_object('invalid_levels', true)
        WHERE resolved_at IS NULL AND picked AND ${FX_SHADOW_INVALID_LEVELS_SQL}${scoped}`,
      scope ? [scope.userId, scope.symbol] : [],
    );
    return res.rowCount ?? 0;
  } catch { return 0; }
}

// Non-picks are only kept for calibration: one per user+symbol+direction per 15 min.
const _seen = new Map<string, number>();
const NONPICK_DEDUPE_MS = 15 * 60_000;

export function logDecisionShadow(r: ShadowRow): void {
  if (!r.picked) {
    // Null-symbol status rows (AI timeout / no opens) used to bypass the
    // dedupe entirely (it required a symbol) and insert one row per scan.
    // Dedupe them on lane+mode+ai_status+direction instead.
    const k = r.symbol
      ? `${r.userId}|${r.lane}|${r.symbol}|${r.direction}`
      : `${r.userId}|${r.lane}|status|${r.mode}|${r.aiStatus ?? ''}|${r.direction ?? ''}`;
    const last = _seen.get(k) || 0;
    if (Date.now() - last < NONPICK_DEDUPE_MS) return;
    _seen.set(k, Date.now());
    if (_seen.size > 5000) _seen.clear();
  }
  const num = (v: any) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  // Level guard: a picked row with impossible levels is kept for audit but
  // stamped invalid_levels immediately — no R, no Win-Mind, no bar pricing.
  // (Missing levels on a pick keep the existing resolver 'unpriced' path;
  // only present-but-impossible triples are invalid_levels.)
  const verdict = r.picked ? fxShadowLevelsVerdict(r.direction, num(r.entry), num(r.sl), num(r.tp)) : null;
  const invalidLevels = !!(verdict && !verdict.valid && verdict.reason !== 'missing_levels' && fxShadowLevelGuardOn());
  const terms = invalidLevels
    ? { ...(r.terms && typeof r.terms === 'object' ? r.terms : {}), invalid_levels: true, invalid_levels_reason: verdict!.reason }
    : r.terms;
  void ensureDecisionShadowTable().then(() => pool.query(
    `INSERT INTO fx_decision_shadow (user_id, scan_id, symbol, session, hour_utc, lane, mode, acted, picked, ai_status,
       direction, score, terms, entry, sl, tp, gate_result, resolved_at, outcome)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) RETURNING id`,
    [r.userId, r.scanId, r.symbol ?? null, r.session ?? null, r.hourUtc ?? new Date().getUTCHours(), r.lane, r.mode,
     !!r.acted, !!r.picked, r.aiStatus ?? null, r.direction ?? null, num(r.score),
     terms == null ? null : JSON.stringify(terms), num(r.entry), num(r.sl), num(r.tp), r.gateResult ?? null,
     invalidLevels ? new Date() : null, invalidLevels ? 'invalid_levels' : null],
  )).then(async (res: any) => {
    // Win-Mind stamp (Dec 14): picked FX decision-shadow setups grade —
    // this is the FX book with 5,597 rows; grades were 0 because nothing
    // stamped it. Blocked picks grade as blocked: for proof.
    // Invalid-level picks never stamp: their levels were never prices.
    const id = res?.rows?.[0]?.id;
    if (id == null || !r.picked || invalidLevels) return;
    const { stampWinMind, strategyFamily } = await import('./win-mind');
    const score = num(r.score);
    stampWinMind({
      lane: 'fx', userId: r.userId,
      tradeRef: r.gateResult && r.gateResult !== 'filled' ? `blocked:fxds:${id}` : `fxds:${id}`,
      strategy: `fx_${r.lane}`, family: strategyFamily(r.lane),
      confluence: score == null ? 1 : score >= 85 ? 3 : score >= 70 ? 2 : 1,
      confluenceLegs: { signal: true, score: score != null && score >= 70, acted: !!r.acted },
      expectancyBucket: `${r.session ?? 'unknown'}|${r.lane}`,
    });
  }).catch(() => {});
}

// ── Resolver ─────────────────────────────────────────────────────────────────
export const fxShadowCostPrice = (sym: string) => {
  const s = sym.toUpperCase();
  const env = Number(process.env.FX_SHADOW_COST_PIPS);
  const pips = Number.isFinite(env) && process.env.FX_SHADOW_COST_PIPS ? env : /^XAU/.test(s) ? 3.5 : 1.5;
  const pip = /JPY/.test(s) ? 0.01 : /^XAU/.test(s) ? 0.1 : 0.0001;
  return pips * pip;
};

let lastResolveAt = 0;
let lastPruneAt = 0;
let resolving = false;

/** Throttled (every 15 min); call once per scan. Never throws. */
export async function resolveDecisionShadow(): Promise<void> {
  if (resolving || Date.now() - lastResolveAt < 15 * 60_000) return;
  resolving = true; lastResolveAt = Date.now();
  try {
    await ensureDecisionShadowTable();
    if (Date.now() - lastPruneAt > 24 * 3_600_000) {
      lastPruneAt = Date.now();
      await pool.query(`DELETE FROM fx_decision_shadow WHERE created_at < now() - interval '60 days'`).catch(() => {});
    }
    // Level-guard pre-pass: picked rows written before the guard (pip
    // distances stored as prices) stamp invalid_levels before any pricing.
    await stampInvalidFxShadowLevels();
    // Backlog: non-pick calibration rows older than 48h were never resolved
    // by anything and accumulated forever. Stamp them 'calibration' (no R —
    // they were never picks) so the open queue only holds gradeable rows.
    // This also clears the pre-dedupe null-symbol status-row backlog.
    await pool.query(
      `UPDATE fx_decision_shadow SET resolved_at = now(), outcome = 'calibration'
        WHERE resolved_at IS NULL AND NOT picked AND created_at < now() - interval '48 hours'`,
    ).catch(() => {});
    // Nothing to price: no levels. Close them out so they leave the queue.
    await pool.query(
      `UPDATE fx_decision_shadow SET resolved_at = now(), outcome = 'unpriced'
        WHERE resolved_at IS NULL AND picked AND (entry IS NULL OR sl IS NULL OR tp IS NULL OR entry = sl)`,
    ).catch(() => {});
    // Unpriceable rows (a symbol whose bars never come back) used to stay
    // unresolved forever: selection is oldest-first and capped per run, so
    // a dead symbol's backlog could starve newer symbols indefinitely —
    // fx_model_decisions force-expires its equivalent rows at 50h, this
    // lane had no such path. Expire at 48h into the same 'unpriced' bucket
    // (no R recorded — nothing was ever priced).
    await pool.query(
      `UPDATE fx_decision_shadow SET resolved_at = now(), outcome = 'unpriced'
        WHERE resolved_at IS NULL AND picked AND created_at < now() - interval '48 hours'`,
    ).catch(() => {});
    const { rows } = await pool.query(
      `SELECT id, symbol, direction, entry, sl, tp, created_at FROM fx_decision_shadow
        WHERE resolved_at IS NULL AND picked AND created_at < now() - interval '15 minutes'
        ORDER BY created_at LIMIT 120`,
    );
    const bySym = new Map<string, any[]>();
    for (const r of rows) { const a = bySym.get(r.symbol) || []; a.push(r); bySym.set(r.symbol, a); }
    for (const [symbol, list] of Array.from(bySym.entries()).slice(0, 6)) { // cap data-API calls per run
      let bars: any[] = [];
      try { bars = await barsFor('fx')(symbol, '15m', 200); } catch { continue; }
      if (!bars.length) continue;
      const cost = fxShadowCostPrice(symbol);
      for (const r of list) {
        const t0 = new Date(r.created_at).getTime();
        const entry = Number(r.entry), sl = Number(r.sl), tp = Number(r.tp);
        // Belt-and-braces: a row inserted after the pre-pass still never prices.
        if (fxShadowLevelGuardOn() && !fxShadowLevelsVerdict(r.direction, entry, sl, tp).valid) {
          await pool.query(`UPDATE fx_decision_shadow SET resolved_at=now(), outcome='invalid_levels', r_multiple=NULL WHERE id=$1 AND resolved_at IS NULL`, [r.id]).catch(() => {});
          continue;
        }
        const risk = Math.abs(entry - sl);
        if (!(risk > 0)) continue;
        // bugscan: hallucinated levels (entry far from traded bars / risk <0.05% entry) -> unpriced, never a win
        const _near = bars.filter((b:any)=>{const ts=Number(b.timestamp)<1e12?Number(b.timestamp)*1000:Number(b.timestamp); return ts>=t0-3600000 && ts<=t0+3600000;});
        if (risk < Math.abs(entry)*0.0005 || (_near.length && !(_near.some((b:any)=>entry>=Math.min(b.low,b.high)*0.98 && entry<=Math.max(b.low,b.high)*1.02)))) {
          await pool.query(`UPDATE fx_decision_shadow SET resolved_at=now(), outcome='unpriced' WHERE id=$1 AND resolved_at IS NULL`,[r.id]).catch(()=>{}); continue;
        }
        const buy = String(r.direction).toUpperCase() === 'BUY';
        let outcome: string | null = null, exit = 0, mfe = 0, mae = 0, lastClose = entry;
        const horizon = t0 + 24 * 3_600_000;
        for (const b of bars) {
          const ts = Number(b.timestamp) < 1e12 ? Number(b.timestamp) * 1000 : Number(b.timestamp);
          if (ts < t0) continue;
          if (ts > horizon) break;
          lastClose = Number(b.close) || lastClose;
          const fav = buy ? b.high - entry : entry - b.low;
          const adv = buy ? entry - b.low : b.high - entry;
          mfe = Math.min(10, Math.max(mfe, fav / risk)); mae = Math.min(10, Math.max(mae, adv / risk)); // bugscan cap excursion
          const hitSl = buy ? b.low <= sl : b.high >= sl;
          const hitTp = buy ? b.high >= tp : b.low <= tp;
          if (hitSl) { outcome = 'sl'; exit = sl; break; }      // same-bar ambiguity → stop (conservative)
          if (hitTp) { outcome = 'tp'; exit = tp; break; }
        }
        if (!outcome && Date.now() > horizon) { outcome = 'timeout'; exit = lastClose; }
        if (!outcome) continue;
        const move = (buy ? exit - entry : entry - exit) - cost;
        await pool.query(
          `UPDATE fx_decision_shadow SET resolved_at = now(), outcome = $2, r_multiple = $3, mfe_r = $4, mae_r = $5
            WHERE id = $1 AND resolved_at IS NULL`,
          [r.id, outcome, move / risk, mfe, mae],
        ).catch(() => {});
      }
    }
  } catch (e: any) {
    console.error('[fx-decision-shadow] resolve failed (non-fatal):', e?.message || e);
  } finally {
    resolving = false;
  }
}

// ── Report ───────────────────────────────────────────────────────────────────
export async function decisionShadowReport(userId: number, days = 14): Promise<any> {
  await ensureDecisionShadowTable();
  const d = Math.max(1, Math.min(90, Math.floor(Number(days) || 14)));
  const q = (sql: string) => pool.query(sql, [userId, d]).then(r => r.rows);
  const W = `user_id = $1 AND created_at > now() - ($2 || ' days')::interval`;
  const [coverage, lanes, agreement, disagreement, deciles, bySession, byPair] = await Promise.all([
    q(`SELECT count(DISTINCT scan_id) scans,
              count(DISTINCT scan_id) FILTER (WHERE lane='ai' AND (ai_status LIKE 'failed%' OR ai_status = 'timeout')) ai_failed_scans,
              count(DISTINCT scan_id) FILTER (WHERE lane='rules' AND acted) rules_acted_scans
         FROM fx_decision_shadow WHERE ${W}`),
    q(`SELECT lane, count(*) FILTER (WHERE picked) picks,
              count(*) FILTER (WHERE picked AND gate_result = 'filled') filled,
              count(*) FILTER (WHERE picked AND outcome IN ('tp','sl','timeout')) resolved,
              round(100.0 * avg((r_multiple > 0)::int) FILTER (WHERE outcome IN ('tp','sl','timeout')), 1) win_rate,
              round(avg(r_multiple) FILTER (WHERE outcome IN ('tp','sl','timeout'))::numeric, 3) avg_r,
              round(sum(r_multiple) FILTER (WHERE outcome IN ('tp','sl','timeout'))::numeric, 2) total_r
         FROM fx_decision_shadow WHERE ${W} GROUP BY lane`),
    q(`WITH p AS (SELECT scan_id, symbol,
                         max(direction) FILTER (WHERE lane='ai')    ai_dir,
                         max(direction) FILTER (WHERE lane='rules') rules_dir
                    FROM fx_decision_shadow WHERE ${W} AND picked GROUP BY 1,2)
       SELECT count(*) pair_scans,
              count(*) FILTER (WHERE ai_dir = rules_dir) agree,
              count(*) FILTER (WHERE ai_dir IS NOT NULL AND rules_dir IS NULL) ai_only,
              count(*) FILTER (WHERE rules_dir IS NOT NULL AND ai_dir IS NULL) rules_only,
              count(*) FILTER (WHERE ai_dir <> rules_dir) opposite
         FROM p`),
    q(`WITH p AS (SELECT scan_id, symbol, lane, r_multiple, outcome,
                         count(*) OVER (PARTITION BY scan_id, symbol) lanes_here
                    FROM fx_decision_shadow WHERE ${W} AND picked)
       SELECT lane || '_only' slice, count(*) n,
              round(avg(r_multiple) FILTER (WHERE outcome IN ('tp','sl','timeout'))::numeric, 3) avg_r
         FROM p WHERE lanes_here = 1 GROUP BY lane`),
    q(`SELECT lane, width_bucket(score, 0, 100, 10) decile, count(*) n,
              round(100.0 * avg((r_multiple > 0)::int), 1) win_rate, round(avg(r_multiple)::numeric, 3) avg_r
         FROM fx_decision_shadow WHERE ${W} AND picked AND outcome IN ('tp','sl','timeout') GROUP BY 1,2 ORDER BY 1,2`),
    q(`SELECT lane, session, direction, count(*) n, round(avg(r_multiple)::numeric, 3) avg_r
         FROM fx_decision_shadow WHERE ${W} AND picked AND outcome IN ('tp','sl','timeout') GROUP BY 1,2,3 ORDER BY 1,2,3`),
    q(`SELECT lane, symbol, count(*) n, round(sum(r_multiple)::numeric, 2) total_r
         FROM fx_decision_shadow WHERE ${W} AND picked AND outcome IN ('tp','sl','timeout') GROUP BY 1,2 ORDER BY 1,3 DESC`),
  ]);
  return { days: d, coverage: coverage[0], lanes, agreement: agreement[0], disagreement, deciles, bySession, byPair };
}
