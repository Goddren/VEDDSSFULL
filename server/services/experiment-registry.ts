// ─────────────────────────────────────────────────────────────────────────────
// EXPERIMENT REGISTRY + FORWARD VALIDATION (Dec 20, 2026, Chris's tap
// after the Mercor-quant audit). The brain already had the right
// architecture — shadow-first, deduped honest records, counterfactual
// grading, Chris's tap before live. What it did NOT have is the proof
// layer pros use, and this module is that layer:
//
//  1. TRIAL LEDGER (append-only): every strategy-screen variant the
//     monitor sees is registered once (lane, strategy, kind, variant
//     key = build commit, hypothesis, params, cost model, git SHA,
//     sample target, stop rule). A new deploy is a new variant and a
//     new trial — that is the point: the best of hundreds of trials
//     looks green by construction, so N must be counted, including
//     dropped/failed ones. Manual registration (POST
//     /api/brain-monitor/experiments) covers guard/recipe variants.
//     HONEST FLOOR: history before this registry is NOT backfilled —
//     the count is a floor, labeled as such everywhere it shows.
//
//  2. FORWARD-VALIDATION COHORT: clearing the mastery bar is a SCREEN
//     PASS, not proof (50 trades inside one regime can be noise).
//     On screen pass the strategy FREEZES into a forward cohort with
//     a pre-registered rule (target n, avgR/win/span/active-day
//     floors, Bonferroni-deflated significance over the trial count
//     at freeze). Only closes AFTER the freeze count. No peeking
//     stops: verdict lands at target n — proven or failed. A failed
//     cohort can re-freeze on a later screen pass (new trial).
//
//  3. PROMOTION GATE: live-switch and Marketplace listing now require
//     forward-proven, not just screen-passed (brain-stage34.ts reads
//     the verdict here). Kill switch EXPERIMENT_REGISTRY=off restores
//     the old mastery-only gate and stops registry writes.
//
//  4. LANE HEARTBEAT INVARIANT: a wired lane with no grades in 24h
//     and no opens in 72h screams on the monitor instead of silently
//     dying (shadow wallet $0, Polymarket 0 rows, DeFi flatline all
//     hid behind a ticking heartbeat).
//
// Shadow/proof only: no orders, no live money, no pool, no sizing,
// no switch flips. R is lane-native (costs not yet unified across
// lanes — recorded on every trial so nobody mistakes it for net-R).
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';
import { BUILD_COMMIT } from '../build-info';
import {
  MASTERY_BAR, computeMastery, dedupeMasteryRows, laneTradeRows, winsorizeR,
  type BrainLane, type MasteryRow, type MasteryScore,
} from './brain-self-teaching';

export const experimentRegistryOn = () => process.env.EXPERIMENT_REGISTRY !== 'off';

/** Pre-registered forward rule defaults (frozen onto each cohort). */
export const FORWARD_RULE = {
  targetN: 50, minAvgR: 0.2, minWinRate: 0.4,
  minSpanDays: 7, minActiveDays: 5, alpha: 0.05,
} as const;

export const TRIAL_FLOOR_NOTE =
  'trials logged since the registry started — a floor, not the full history (older variants were never counted)';

// ── pure statistics ─────────────────────────────────────────────────────────
/** Inverse standard-normal CDF (Acklam's approximation). */
export function normalQuantile(p: number): number {
  if (p <= 0) return -Infinity;
  if (p >= 1) return Infinity;
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285984469534e2,
    1.383577518672690e2, -3.066479806614716e1, 2.506628277459239e0];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2,
    6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838e0,
    -2.549732539343734e0, 4.374664141464968e0, 2.938163982698783e0];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996e0,
    3.754408661907416e0];
  const pLow = 0.02425;
  if (p < pLow) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5])
      / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p <= 1 - pLow) {
    const q = p - 0.5;
    const r = q * q;
    return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q
      / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
  }
  const q = Math.sqrt(-2 * Math.log(1 - p));
  return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5])
    / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
}

/**
 * Deflated significance bar: one-sided z critical value with the
 * family-wise alpha split across every trial searched (Bonferroni —
 * the simple, honest cousin of the Deflated Sharpe Ratio). Searching
 * more variants raises the bar a winner must clear.
 */
export function deflatedZcrit(trialsSearched: number, alpha: number = FORWARD_RULE.alpha): number {
  const n = Math.max(1, Math.floor(trialsSearched) || 1);
  return normalQuantile(1 - alpha / n);
}

export interface ForwardStats {
  n: number; avgR: number | null; winRate: number | null;
  activeDays: number; spanDays: number;
  /** One-sample t of avgR vs 0 (winsorized R, same as mastery). */
  tStat: number | null;
}

/** Forward record: deduped, winsorized closes strictly after freeze. */
export function forwardStats(rows: MasteryRow[], frozenAtMs: number): ForwardStats {
  const clean = dedupeMasteryRows(rows)
    .filter((x) => x.r != null && Number.isFinite(Number(x.r))
      && x.closedAtMs != null && x.closedAtMs > frozenAtMs)
    .map((x) => ({ r: winsorizeR(Number(x.r)), at: x.closedAtMs as number }))
    .sort((a, b) => a.at - b.at);
  const n = clean.length;
  if (!n) return { n: 0, avgR: null, winRate: null, activeDays: 0, spanDays: 0, tStat: null };
  const avgR = clean.reduce((a, x) => a + x.r, 0) / n;
  const winRate = clean.filter((x) => x.r > 0).length / n;
  const activeDays = new Set(clean.map((x) => new Date(x.at).toISOString().slice(0, 10))).size;
  const spanDays = n > 1 ? (clean[n - 1].at - clean[0].at) / 86_400_000 : 0;
  let tStat: number | null = null;
  if (n >= 2) {
    const variance = clean.reduce((a, x) => a + (x.r - avgR) ** 2, 0) / (n - 1);
    const se = Math.sqrt(variance / n);
    tStat = se > 0 ? avgR / se : (avgR > 0 ? Infinity : avgR < 0 ? -Infinity : 0);
  }
  return { n, avgR, winRate, activeDays, spanDays, tStat };
}

export type ForwardVerdict = 'collecting' | 'proven' | 'failed';
export interface ForwardRule {
  targetN: number; minAvgR: number; minWinRate: number;
  minSpanDays: number; minActiveDays: number; zCrit: number;
}

/**
 * Pre-registered verdict. Collecting until target n — no early
 * verdicts either way, because stopping when it looks good (or bad)
 * is exactly the peeking this layer exists to kill.
 */
export function forwardVerdict(stats: ForwardStats, rule: ForwardRule): {
  verdict: ForwardVerdict; reasons: string[];
} {
  if (stats.n < rule.targetN) {
    return { verdict: 'collecting', reasons: [`${stats.n}/${rule.targetN} forward closes`] };
  }
  const reasons: string[] = [];
  if (stats.avgR == null || stats.avgR < rule.minAvgR)
    reasons.push(`forward avgR ${stats.avgR == null ? '—' : stats.avgR.toFixed(2)} vs +${rule.minAvgR} floor`);
  if (stats.winRate == null || stats.winRate < rule.minWinRate)
    reasons.push(`forward win rate ${stats.winRate == null ? '—' : Math.round(stats.winRate * 100) + '%'} vs ${Math.round(rule.minWinRate * 100)}% floor`);
  if (stats.spanDays < rule.minSpanDays)
    reasons.push(`forward span ${stats.spanDays.toFixed(1)}d vs ${rule.minSpanDays}d floor`);
  if (stats.activeDays < rule.minActiveDays)
    reasons.push(`forward active days ${stats.activeDays} vs ${rule.minActiveDays} floor`);
  if (stats.tStat == null || stats.tStat < rule.zCrit)
    reasons.push(`significance t=${stats.tStat == null ? '—' : stats.tStat.toFixed(2)} vs deflated bar ${rule.zCrit.toFixed(2)} (trial-count adjusted)`);
  return reasons.length
    ? { verdict: 'failed', reasons }
    : { verdict: 'proven', reasons: [`forward ${stats.n} closes, avgR +${(stats.avgR ?? 0).toFixed(2)}, t=${(stats.tStat ?? 0).toFixed(2)} clears deflated bar ${rule.zCrit.toFixed(2)}`] };
}

export type ProofLabel =
  | 'screening' | 'screen pass — forward collecting'
  | 'proven (forward)' | 'forward failed — re-screen to retry';

/** Honest label: mastered = screen pass until forward data proves it. */
export function proofLabel(input: {
  mastered: boolean; cohortStatus: ForwardVerdict | null;
}): ProofLabel {
  if (input.cohortStatus === 'proven') return 'proven (forward)';
  if (input.cohortStatus === 'failed' && !input.mastered) return 'forward failed — re-screen to retry';
  if (input.mastered) return 'screen pass — forward collecting';
  if (input.cohortStatus === 'failed') return 'forward failed — re-screen to retry';
  return 'screening';
}

// ── lane heartbeat invariant (pure) ─────────────────────────────────────────
export interface LaneHeartbeat {
  lane: string; alarm: boolean; detail: string;
}
/**
 * Rows-moved invariant: a wired lane that graded nothing in 24h AND
 * opened nothing in 72h is dead until proven otherwise — surface it,
 * never let a ticking process heartbeat impersonate a working lane.
 * 72h covers the FX weekend; grades are the faster signal.
 */
export function laneHeartbeat(input: {
  lane: string; wired: boolean; grades24h: number;
  lastOpenMs: number | null; nowMs: number;
}): LaneHeartbeat {
  const ageH = input.lastOpenMs == null ? null : (input.nowMs - input.lastOpenMs) / 3_600_000;
  const alarm = input.wired && input.grades24h === 0 && (ageH == null || ageH > 72);
  return {
    lane: input.lane, alarm,
    detail: !input.wired
      ? 'not wired yet — no rows expected'
      : alarm
        ? `⚠️ rows not moving: 0 grades in 24h, last open ${ageH == null ? 'never' : `${Math.round(ageH)}h ago`} — lane may be silently dead`
        : `rows moving (${input.grades24h} grades/24h${ageH == null ? '' : `, last open ${ageH < 1 ? '<1h' : `${Math.round(ageH)}h`} ago`})`,
  };
}

// ── tables ──────────────────────────────────────────────────────────────────
let _ensured: Promise<void> | null = null;
export function ensureExperimentTables(): Promise<void> {
  if (!_ensured) {
    _ensured = (async () => {
      await pool.query(`CREATE TABLE IF NOT EXISTS brain_experiment_trials (
        id serial PRIMARY KEY, user_id int NOT NULL, lane text NOT NULL,
        strategy text NOT NULL, kind text NOT NULL, variant_key text NOT NULL,
        hypothesis text NOT NULL DEFAULT '', params jsonb,
        cost_model text NOT NULL DEFAULT 'lane-native R (costs not yet unified)',
        git_sha text, sample_target int, stop_rule text NOT NULL DEFAULT '',
        status text NOT NULL DEFAULT 'registered',
        registered_at timestamptz NOT NULL DEFAULT now(),
        decided_at timestamptz, decision text, result jsonb,
        UNIQUE (user_id, lane, strategy, kind, variant_key))`);
      await pool.query(`CREATE TABLE IF NOT EXISTS brain_forward_cohorts (
        id serial PRIMARY KEY, user_id int NOT NULL, lane text NOT NULL,
        strategy text NOT NULL, trial_id int,
        frozen_at timestamptz NOT NULL DEFAULT now(),
        screen jsonb NOT NULL, rule jsonb NOT NULL,
        trials_at_freeze int NOT NULL,
        status text NOT NULL DEFAULT 'collecting',
        decided_at timestamptz, verdict_reasons jsonb, forward_stats jsonb)`);
      await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS brain_forward_cohorts_one_collecting
        ON brain_forward_cohorts (user_id, lane, strategy) WHERE status='collecting'`);
      await pool.query(`CREATE INDEX IF NOT EXISTS brain_experiment_trials_user
        ON brain_experiment_trials (user_id, lane, strategy)`);
    })().catch((e) => { _ensured = null; throw e; });
  }
  return _ensured;
}

// ── trial registration (append-only) ────────────────────────────────────────
export interface TrialInput {
  userId: number; lane: string; strategy: string; kind: string;
  variantKey: string; hypothesis?: string; params?: Record<string, any> | null;
  costModel?: string; gitSha?: string | null; sampleTarget?: number | null;
  stopRule?: string;
}

/** Insert-if-absent: a registered trial is never rewritten. Returns
 *  true when this call registered a NEW trial. */
export async function registerTrial(input: TrialInput): Promise<boolean> {
  if (!experimentRegistryOn()) return false;
  await ensureExperimentTables();
  const { rows } = await pool.query(
    `INSERT INTO brain_experiment_trials
       (user_id, lane, strategy, kind, variant_key, hypothesis, params,
        cost_model, git_sha, sample_target, stop_rule)
     VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,$10,$11)
     ON CONFLICT (user_id, lane, strategy, kind, variant_key) DO NOTHING
     RETURNING id`,
    [input.userId, input.lane, input.strategy, input.kind, input.variantKey,
     input.hypothesis ?? '', input.params ? JSON.stringify(input.params) : null,
     input.costModel ?? 'lane-native R (costs not yet unified)',
     input.gitSha ?? BUILD_COMMIT, input.sampleTarget ?? null, input.stopRule ?? '']);
  return rows.length > 0;
}

export async function countTrials(userId: number): Promise<number> {
  try {
    await ensureExperimentTables();
    const { rows } = await pool.query(
      `SELECT count(*)::int AS n FROM brain_experiment_trials WHERE user_id=$1`, [userId]);
    return Number(rows[0]?.n ?? 0);
  } catch { return 0; }
}

// ── forward cohorts ─────────────────────────────────────────────────────────
export interface ForwardCohort {
  id: number; lane: string; strategy: string;
  frozenAt: string; status: ForwardVerdict;
  trialsAtFreeze: number; rule: ForwardRule;
  screen: Record<string, any>;
  stats: ForwardStats | null; reasons: string[];
  decidedAt: string | null;
}

const cohortFromRow = (r: any): ForwardCohort => ({
  id: Number(r.id), lane: String(r.lane), strategy: String(r.strategy),
  frozenAt: new Date(r.frozen_at).toISOString(),
  status: String(r.status) as ForwardVerdict,
  trialsAtFreeze: Number(r.trials_at_freeze),
  rule: r.rule as ForwardRule,
  screen: r.screen ?? {},
  stats: r.forward_stats ?? null,
  reasons: Array.isArray(r.verdict_reasons) ? r.verdict_reasons : [],
  decidedAt: r.decided_at ? new Date(r.decided_at).toISOString() : null,
});

async function listCohorts(userId: number): Promise<ForwardCohort[]> {
  const { rows } = await pool.query(
    `SELECT * FROM brain_forward_cohorts WHERE user_id=$1 ORDER BY frozen_at ASC`, [userId]);
  return rows.map(cohortFromRow);
}

/** Latest cohort per lane|strategy (a re-freeze supersedes a failure). */
function latestCohorts(cohorts: ForwardCohort[]): Map<string, ForwardCohort> {
  const by = new Map<string, ForwardCohort>();
  for (const c of cohorts) by.set(`${c.lane}|${c.strategy}`, c);
  return by;
}

export interface StrategyProof {
  label: ProofLabel;
  /** Trials logged registry-wide (floor — see TRIAL_FLOOR_NOTE). */
  trialsLogged: number;
  forward: {
    status: ForwardVerdict; frozenAt: string;
    n: number; targetN: number; avgR: number | null; winRate: number | null;
    tStat: number | null; zCrit: number; trialsAtFreeze: number;
    reasons: string[];
  } | null;
}

export interface LaneSyncInput {
  lane: BrainLane; mastery: MasteryScore[];
  rows: Array<{ strategy: string } & MasteryRow>;
}

/**
 * Registry sync, run from the monitor read (and before live/list
 * taps): register this build's strategy-screen trials, freeze
 * screen-passed strategies into forward cohorts, evaluate collecting
 * cohorts against post-freeze closes, stamp verdicts at target n.
 * Fail-soft: a registry error returns null and the monitor shows the
 * old record with no proof claim — never an invented one.
 */
export async function syncExperiments(
  userId: number, lanes: LaneSyncInput[],
): Promise<{ trialCount: number; proofs: Map<string, StrategyProof>; cohorts: ForwardCohort[] } | null> {
  if (!experimentRegistryOn()) return null;
  try {
    await ensureExperimentTables();
    // 1. Register current-build screen trials (insert-if-absent).
    for (const { lane, mastery } of lanes) {
      for (const m of mastery) {
        await registerTrial({
          userId, lane, strategy: m.strategy, kind: 'strategy_screen',
          variantKey: BUILD_COMMIT,
          hypothesis: `screen bar: ${MASTERY_BAR.trades}+ trades, +${MASTERY_BAR.avgR}R avg, ${Math.round(MASTERY_BAR.winRate * 100)}%+ wins, no losing week in last 4, DD ≤${MASTERY_BAR.maxDrawdownPct}%, ${MASTERY_BAR.spanDays}d span, ${MASTERY_BAR.activeDays}+ active days`,
          params: { bar: MASTERY_BAR },
          sampleTarget: FORWARD_RULE.targetN,
          stopRule: `forward verdict at ${FORWARD_RULE.targetN} post-freeze closes, no early stops`,
        });
      }
    }
    const trialCount = await countTrials(userId);
    let cohorts = await listCohorts(userId);
    let latest = latestCohorts(cohorts);

    // 2. Freeze screen-passed strategies with no live cohort.
    for (const { lane, mastery } of lanes) {
      for (const m of mastery) {
        if (m.stage !== 'mastered') continue;
        const cur = latest.get(`${lane}|${m.strategy}`);
        if (cur && cur.status !== 'failed') continue;
        const rule: ForwardRule = {
          targetN: FORWARD_RULE.targetN, minAvgR: FORWARD_RULE.minAvgR,
          minWinRate: FORWARD_RULE.minWinRate, minSpanDays: FORWARD_RULE.minSpanDays,
          minActiveDays: FORWARD_RULE.minActiveDays,
          zCrit: Math.round(deflatedZcrit(trialCount) * 1000) / 1000,
        };
        const screen = {
          trades: m.trades, avgR: m.avgR, winRate: m.winRate,
          maxDrawdownPct: m.maxDrawdownPct, losingWeeks: m.losingWeeks,
          activeDays: m.activeDays,
          firstClosedAtMs: m.firstClosedAtMs, lastClosedAtMs: m.lastClosedAtMs,
        };
        const { rows: inserted } = await pool.query(
          `INSERT INTO brain_forward_cohorts
             (user_id, lane, strategy, screen, rule, trials_at_freeze)
           VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6)
           ON CONFLICT (user_id, lane, strategy) WHERE status='collecting' DO NOTHING
           RETURNING *`,
          [userId, lane, m.strategy, JSON.stringify(screen), JSON.stringify(rule), trialCount]);
        if (inserted[0]) {
          const c = cohortFromRow(inserted[0]);
          cohorts = [...cohorts, c];
          latest.set(`${lane}|${m.strategy}`, c);
        }
      }
    }

    // 3. Evaluate collecting cohorts on post-freeze closes only.
    const rowsByKey = new Map<string, MasteryRow[]>();
    for (const { lane, rows } of lanes) {
      for (const r of rows) {
        const key = `${lane}|${r.strategy}`;
        (rowsByKey.get(key) ?? rowsByKey.set(key, []).get(key)!).push(r);
      }
    }
    for (const c of cohorts) {
      if (c.status !== 'collecting') continue;
      const stats = forwardStats(
        rowsByKey.get(`${c.lane}|${c.strategy}`) ?? [],
        new Date(c.frozenAt).getTime(),
      );
      const { verdict, reasons } = forwardVerdict(stats, c.rule);
      c.stats = stats; c.reasons = reasons;
      if (verdict !== 'collecting') {
        c.status = verdict;
        c.decidedAt = new Date().toISOString();
        await pool.query(
          `UPDATE brain_forward_cohorts
              SET status=$2, decided_at=now(), verdict_reasons=$3::jsonb, forward_stats=$4::jsonb
            WHERE id=$1 AND status='collecting'`,
          [c.id, verdict, JSON.stringify(reasons), JSON.stringify(stats)]);
        await pool.query(
          `UPDATE brain_experiment_trials
              SET status=$4, decided_at=now(), decision=$5, result=$6::jsonb
            WHERE user_id=$1 AND lane=$2 AND strategy=$3 AND kind='strategy_screen'
              AND decided_at IS NULL`,
          [userId, c.lane, c.strategy, verdict, reasons.join(' · '), JSON.stringify(stats)]);
      } else {
        await pool.query(
          `UPDATE brain_forward_cohorts SET forward_stats=$2::jsonb, verdict_reasons=$3::jsonb WHERE id=$1`,
          [c.id, JSON.stringify(stats), JSON.stringify(reasons)]);
      }
    }

    // 4. Proof read model per strategy on the board.
    latest = latestCohorts(cohorts);
    const proofs = new Map<string, StrategyProof>();
    for (const { lane, mastery } of lanes) {
      for (const m of mastery) {
        const c = latest.get(`${lane}|${m.strategy}`) ?? null;
        proofs.set(`${lane}|${m.strategy}`, {
          label: proofLabel({ mastered: m.stage === 'mastered', cohortStatus: c?.status ?? null }),
          trialsLogged: trialCount,
          forward: c ? {
            status: c.status, frozenAt: c.frozenAt,
            n: c.stats?.n ?? 0, targetN: c.rule.targetN,
            avgR: c.stats?.avgR ?? null, winRate: c.stats?.winRate ?? null,
            tStat: c.stats?.tStat ?? null, zCrit: c.rule.zCrit,
            trialsAtFreeze: c.trialsAtFreeze, reasons: c.reasons,
          } : null,
        });
      }
    }
    return { trialCount, proofs, cohorts };
  } catch (e: any) {
    console.error('[experiment-registry] sync failed (non-fatal):', e?.message ?? e);
    return null;
  }
}

/**
 * Forward proof for one strategy, synced fresh — the live-switch and
 * listing gates read this. Null = registry off (old gate applies).
 * A registry READ FAILURE also returns null only when the kill
 * switch is off; on failure with the registry on, it returns a
 * not-proven proof so promotion fails closed, never open.
 */
export async function forwardProofFor(
  userId: number, lane: BrainLane, strategy: string,
): Promise<{ proven: boolean; label: string } | null> {
  if (!experimentRegistryOn()) return null;
  try {
    const { rows } = await laneTradeRows(lane, userId);
    const by = new Map<string, MasteryRow[]>();
    for (const r of rows) (by.get(r.strategy) ?? by.set(r.strategy, []).get(r.strategy)!).push(r);
    const mastery = Array.from(by.entries())
      .map(([s, rs]) => computeMastery(s, rs, Date.now(), lane));
    const synced = await syncExperiments(userId, [{ lane, mastery, rows }]);
    const proof = synced?.proofs.get(`${lane}|${strategy}`);
    if (!proof) {
      return { proven: false, label: 'no forward cohort yet — screen pass freezes one, then forward closes decide' };
    }
    return {
      proven: proof.label === 'proven (forward)',
      label: proof.forward
        ? `${proof.label}: ${proof.forward.n}/${proof.forward.targetN} forward closes since freeze`
          + (proof.forward.reasons.length ? ` (${proof.forward.reasons.join(' · ')})` : '')
        : proof.label,
    };
  } catch (e: any) {
    console.error('[experiment-registry] proof read failed:', e?.message ?? e);
    return { proven: false, label: 'forward proof could not be read — promotion stays locked until it answers' };
  }
}

/** Registry report for GET /api/brain-monitor/experiments. */
export async function getExperimentReport(userId: number): Promise<Record<string, any>> {
  const base = {
    on: experimentRegistryOn(), generatedAt: new Date().toISOString(),
    trialCount: 0, trialFloorNote: TRIAL_FLOOR_NOTE,
    forwardRule: FORWARD_RULE, cohorts: [] as ForwardCohort[],
    recentTrials: [] as Array<Record<string, any>>,
  };
  if (!base.on) return base;
  try {
    await ensureExperimentTables();
    base.trialCount = await countTrials(userId);
    base.cohorts = await listCohorts(userId);
    const { rows } = await pool.query(
      `SELECT lane, strategy, kind, variant_key, hypothesis, cost_model, git_sha,
              sample_target, stop_rule, status, registered_at, decided_at, decision
         FROM brain_experiment_trials WHERE user_id=$1
        ORDER BY registered_at DESC LIMIT 50`, [userId]);
    base.recentTrials = rows.map((r: any) => ({
      lane: r.lane, strategy: r.strategy, kind: r.kind, variantKey: r.variant_key,
      hypothesis: r.hypothesis, costModel: r.cost_model, gitSha: r.git_sha,
      sampleTarget: r.sample_target, stopRule: r.stop_rule, status: r.status,
      registeredAt: new Date(r.registered_at).toISOString(),
      decidedAt: r.decided_at ? new Date(r.decided_at).toISOString() : null,
      decision: r.decision,
    }));
  } catch (e: any) {
    console.error('[experiment-registry] report failed (non-fatal):', e?.message ?? e);
  }
  return base;
}
