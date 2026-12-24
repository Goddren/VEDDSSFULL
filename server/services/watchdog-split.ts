// ─────────────────────────────────────────────────────────────────────────────
// Watchdog split + shadow gate calibration (2026-12-23, owner-approved).
//
// WHY: the engine watchdog counted EVERY engine_guard_events row as a
// "guard firing" — warnings, info, unblocks, AI-health failures and
// per-scan repeats included — then inferred "guards are blocking
// everything" from no-close + activity. 3,981 firings/24h said nothing
// about how many entries were actually blocked. This module splits the
// count honestly:
//
//   entry_block — a guard actually turned an entry away
//                 (*_skip / *_block kinds, minus the exceptions below)
//   warn_info   — everything else: warnings that proceeded
//                 (mtf_missing_warn), thin-data stand-downs
//                 (brain_block_thin_data — explicitly NOT blocking),
//                 shadow lifts/unblocks (brain_block_shadow_lift),
//                 size caps, stop management, AI-health failures,
//                 throttle pause/resume, explore/paper mirrors.
//
// Plus the 24h AI verdict distribution from ai_confirmation_outcomes:
// SMC verdict mapped aligned=CONFIRM, opposed=PASS,
// neutral=REQUIRE_BETTER_PRICE, null=missing/other (split no-model vs
// model-null), and clean confirms/rejects counted from the labels the
// writers actually write (APPROVED/ADJUSTED, model bought, no SMC PASS /
// REJECTED with a model bought) — see verdict-feed.ts. Honest zeros when
// a table is empty or missing.
//
// SHADOW CALIBRATION (read-only): deduped (symbol/direction/day, first
// row wins; blocked rows also keyed by binding gate so two different
// gates on the same setup both count once) counterfactuals per binding
// gate × confidence band, next to deduped taken trades. A gate only
// earns a recommendation when ALL floors clear: >=30 deduped taken,
// >=30 deduped resolved blocked for that gate, >=10 in the band —
// the same floors gate-calibration.ts enforces. Below the floors the
// answer is "not enough data". This module NEVER moves a threshold,
// gate, or live flag; recommendations are text for the owner's tap.
//
// Kill switch: WATCHDOG_SPLIT=off — health/panel report enabled:false
// with honest zeros and the watchdog message reverts to the legacy
// conflated wording. Verdict counting has its own switch:
// VERDICT_FEED_FIX=off restores the legacy clean-confirm/null counting.
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';
import { CONF_BANDS, bandIndexFor, GC_MIN_TAKEN, GC_MIN_BLOCKED, GC_MIN_BAND_N } from './gate-calibration';
import {
  countVerdictGroups, emptyVerdictDistribution, NO_MODEL_REASONING_PATTERNS,
  type VerdictDistribution,
} from './verdict-feed';

export type { VerdictDistribution };

export function watchdogSplitOn(): boolean {
  return process.env.WATCHDOG_SPLIT !== 'off';
}

// Kinds that LOOK like blocks but did not block an entry.
const WARN_INFO_EXCEPTIONS = new Set([
  'brain_block_thin_data',   // "not blocking (needs N)" — stood down
  'brain_block_shadow_lift', // unblocked by shadow results
  'mtf_missing_warn',        // missing data warns and proceeds
]);

export type GuardKindClass = 'entry_block' | 'warn_info';

/** Classify one guard-event kind. Entry blocks are the *_skip / *_block
 *  family minus the non-blocking exceptions; everything else (size_cap,
 *  stop_*, ai_call_failed, fx_guard_warn/explore, throttle pause/resume,
 *  profit_lock, flatten_retry, …) is warn/info. */
export function classifyGuardKind(kind: string): GuardKindClass {
  const k = String(kind || '').toLowerCase();
  if (WARN_INFO_EXCEPTIONS.has(k)) return 'warn_info';
  if (k.endsWith('_skip') || k.endsWith('_block')) return 'entry_block';
  return 'warn_info';
}

export interface KindCount { kind: string; n: number; cls: GuardKindClass }
// VerdictDistribution lives in verdict-feed.ts (pure counting logic).

export interface WatchdogSplit {
  enabled: boolean;
  windowHours: number;
  guardEventsTotal: number;
  entryBlocks: number;
  warnInfo: number;
  topEntryBlockKinds: KindCount[];
  topWarnInfoKinds: KindCount[];
  verdicts: VerdictDistribution;
}

const emptyVerdicts = (): VerdictDistribution => emptyVerdictDistribution();

export function emptyWatchdogSplit(enabled = watchdogSplitOn()): WatchdogSplit {
  return {
    enabled, windowHours: 24, guardEventsTotal: 0, entryBlocks: 0, warnInfo: 0,
    topEntryBlockKinds: [], topWarnInfoKinds: [], verdicts: emptyVerdicts(),
  };
}

/** Pure split of per-kind counts (exported for tests / reuse). */
export function splitKindCounts(rows: Array<{ kind: string; n: number }>): {
  total: number; entryBlocks: number; warnInfo: number;
  topEntryBlockKinds: KindCount[]; topWarnInfoKinds: KindCount[];
} {
  const kinds: KindCount[] = rows
    .map((r) => ({ kind: String(r.kind), n: Number(r.n) || 0, cls: classifyGuardKind(String(r.kind)) }))
    .filter((k) => k.n > 0)
    .sort((a, b) => b.n - a.n);
  const entry = kinds.filter((k) => k.cls === 'entry_block');
  const warn = kinds.filter((k) => k.cls === 'warn_info');
  return {
    total: kinds.reduce((s, k) => s + k.n, 0),
    entryBlocks: entry.reduce((s, k) => s + k.n, 0),
    warnInfo: warn.reduce((s, k) => s + k.n, 0),
    topEntryBlockKinds: entry.slice(0, 8),
    topWarnInfoKinds: warn.slice(0, 8),
  };
}

/**
 * 24h split. userId=null → platform-wide (health/watchdog, matching the
 * legacy guardEvents24h scope); a userId scopes to that user (panel).
 * Never throws — missing tables read as honest zeros.
 */
export async function getWatchdogSplit(userId: number | null): Promise<WatchdogSplit> {
  if (!watchdogSplitOn()) return emptyWatchdogSplit(false);
  const out = emptyWatchdogSplit(true);
  try {
    const { rows } = userId == null
      ? await pool.query(
          `SELECT kind, count(*)::int AS n FROM engine_guard_events
            WHERE engine='fx' AND created_at > now() - interval '24 hours'
            GROUP BY kind ORDER BY n DESC`)
      : await pool.query(
          `SELECT kind, count(*)::int AS n FROM engine_guard_events
            WHERE engine='fx' AND user_id=$1 AND created_at > now() - interval '24 hours'
            GROUP BY kind ORDER BY n DESC`, [userId]);
    Object.assign(out, splitKindCounts(rows));
    out.guardEventsTotal = out.entryBlocks + out.warnInfo;
  } catch { /* honest zeros */ }
  try {
    // Group by everything the pure classifier reads, so counting rules
    // live in exactly one place (verdict-feed.ts). The reasoning-marker
    // flag is computed in SQL from the same pattern list the classifier
    // mirrors — grouping by raw reasoning_text would explode the groups.
    const params: unknown[] = userId == null ? [] : [userId];
    const where = userId == null ? '' : 'AND user_id=$1';
    const markerParams = NO_MODEL_REASONING_PATTERNS.map((p) => {
      params.push(p);
      return `coalesce(reasoning_text,'') ILIKE $${params.length}`;
    });
    const { rows } = await pool.query(
      `SELECT ai_decision, smc_verdict, model_used, provider_used, trade_source,
              htf_aligned,
              (${markerParams.join(' OR ')}) AS reasoning_no_model,
              count(*)::int AS n
         FROM ai_confirmation_outcomes
        WHERE confirmed_at > now() - interval '24 hours' ${where}
        GROUP BY ai_decision, smc_verdict, model_used, provider_used, trade_source,
                 htf_aligned, reasoning_no_model`, params);
    out.verdicts = countVerdictGroups(rows.map((r: any) => ({
      aiDecision: r.ai_decision,
      smcVerdict: r.smc_verdict,
      modelUsed: r.model_used,
      providerUsed: r.provider_used,
      tradeSource: r.trade_source,
      reasoningNoModel: r.reasoning_no_model === true,
      htfAligned: r.htf_aligned,
      n: Number(r.n) || 0,
    })));
  } catch { /* honest zeros */ }
  return out;
}

// ── Shadow gate calibration (read-only) ─────────────────────────────────────
export interface CalibrationBand { band: string; n: number; wins: number; winRate: number | null; avgR: number | null; meetsBandFloor: boolean }
export interface GateCalibrationRow {
  gate: string;
  blockedRecorded: number;   // deduped recorded (incl. pending)
  blockedResolved: number;   // deduped resolved — the floor counts these
  blockedWins: number;
  blockedAvgR: number | null;
  bands: CalibrationBand[];
  /** All floors clear (>=30 taken overall, >=30 resolved for this gate,
   *  >=10 in at least one band) — only then may a recommendation print. */
  eligible: boolean;
  recommendation: string | null;
}
export interface ShadowCalibration {
  enabled: boolean;
  windowDays: number;
  dedupe: string;
  takenDeduped: number;
  takenWins: number;
  takenAvgR: number | null;
  floors: { minTaken: number; minBlocked: number; minBand: number };
  gates: GateCalibrationRow[];
}

interface BlockedAggRow { gate: string; confidence: number | null; resolved: boolean; win: boolean; r: number | null }

/** Pure per-gate × band aggregation over deduped rows (exported for tests). */
export function aggregateGateCalibration(
  taken: Array<{ win: boolean; r: number | null }>,
  blocked: BlockedAggRow[],
): { takenDeduped: number; takenWins: number; takenAvgR: number | null; gates: GateCalibrationRow[] } {
  const takenScored = taken.filter((t) => t.r != null && Number.isFinite(t.r));
  const takenWins = takenScored.filter((t) => t.win).length;
  const takenAvgR = takenScored.length
    ? Math.round((takenScored.reduce((s, t) => s + (t.r as number), 0) / takenScored.length) * 1000) / 1000
    : null;

  const byGate = new Map<string, BlockedAggRow[]>();
  for (const b of blocked) {
    const arr = byGate.get(b.gate) ?? [];
    arr.push(b);
    byGate.set(b.gate, arr);
  }

  const gates: GateCalibrationRow[] = Array.from(byGate.entries()).map(([gate, rows]) => {
    const resolved = rows.filter((r) => r.resolved && r.r != null && Number.isFinite(r.r));
    const wins = resolved.filter((r) => r.win).length;
    const avgR = resolved.length
      ? Math.round((resolved.reduce((s, r) => s + (r.r as number), 0) / resolved.length) * 1000) / 1000
      : null;
    const bands: CalibrationBand[] = CONF_BANDS.map((b) => ({
      band: b.key, n: 0, wins: 0, winRate: null, avgR: null, meetsBandFloor: false,
    }));
    const bandSum = CONF_BANDS.map(() => 0);
    for (const r of resolved) {
      if (r.confidence == null || !Number.isFinite(r.confidence)) continue;
      const i = bandIndexFor(r.confidence);
      bands[i].n++;
      if (r.win) bands[i].wins++;
      bandSum[i] += r.r as number;
    }
    bands.forEach((b, i) => {
      b.winRate = b.n > 0 ? Math.round((b.wins / b.n) * 1000) / 1000 : null;
      b.avgR = b.n > 0 ? Math.round((bandSum[i] / b.n) * 1000) / 1000 : null;
      b.meetsBandFloor = b.n >= GC_MIN_BAND_N;
    });
    const eligible =
      takenScored.length >= GC_MIN_TAKEN &&
      resolved.length >= GC_MIN_BLOCKED &&
      bands.some((b) => b.meetsBandFloor);
    let recommendation: string | null = null;
    if (eligible && avgR != null) {
      // Text only — nothing here moves a live threshold. The 88 rescue
      // floor is never a calibration output.
      recommendation = avgR <= -0.1
        ? `Earning its keep: deduped blocked plans averaged ${avgR.toFixed(2)}R (n=${resolved.length}) — keep this gate as-is.`
        : avgR >= 0.1
          ? `Mostly stops winners on deduped evidence: blocked plans averaged +${avgR.toFixed(2)}R (n=${resolved.length}) — loosening candidate for owner review, shadow first.`
          : `Mixed: deduped blocked plans averaged ${avgR >= 0 ? '+' : ''}${avgR.toFixed(2)}R (n=${resolved.length}) — no change recommended.`;
    }
    return {
      gate, blockedRecorded: rows.length, blockedResolved: resolved.length,
      blockedWins: wins, blockedAvgR: avgR, bands, eligible, recommendation,
    };
  }).sort((a, b) => b.blockedResolved - a.blockedResolved || b.blockedRecorded - a.blockedRecorded);

  return { takenDeduped: takenScored.length, takenWins, takenAvgR, gates };
}

/**
 * Per-user shadow calibration read. Dedupe in SQL: first row per
 * symbol/direction/day (blocked also per binding gate), so correlated
 * re-booking of the same move cannot inflate a gate's record.
 * Never throws; empty evidence reads as honest zeros.
 */
export async function getShadowGateCalibration(userId: number, days = 90): Promise<ShadowCalibration> {
  const d = Math.max(1, Math.min(90, days));
  const base: ShadowCalibration = {
    enabled: watchdogSplitOn(), windowDays: d,
    dedupe: 'symbol/direction/day (blocked also per gate), first row wins',
    takenDeduped: 0, takenWins: 0, takenAvgR: null,
    floors: { minTaken: GC_MIN_TAKEN, minBlocked: GC_MIN_BLOCKED, minBand: GC_MIN_BAND_N },
    gates: [],
  };
  if (!base.enabled) return base;
  try {
    const [takenRes, blockedRes] = await Promise.all([
      pool.query(
        `SELECT DISTINCT ON (upper(symbol), upper(direction), (closed_at AT TIME ZONE 'UTC')::date)
                result, realised_rr
           FROM fx_brain_outcomes
          WHERE user_id=$1 AND closed_at > now() - ($2 || ' days')::interval
            AND realised_rr IS NOT NULL
          ORDER BY upper(symbol), upper(direction), (closed_at AT TIME ZONE 'UTC')::date, closed_at ASC`,
        [userId, String(d)],
      ).catch(() => ({ rows: [] as any[] })),
      pool.query(
        `SELECT DISTINCT ON (upper(symbol), upper(coalesce(direction,'')), (created_at AT TIME ZONE 'UTC')::date, coalesce(context->>'guard','unknown'))
                coalesce(context->>'guard','unknown') AS gate, confidence, result, r_multiple
           FROM fx_model_decisions
          WHERE user_id=$1 AND source='guard_block' AND mode='blocked'
            AND created_at > now() - ($2 || ' days')::interval
          ORDER BY upper(symbol), upper(coalesce(direction,'')), (created_at AT TIME ZONE 'UTC')::date,
                   coalesce(context->>'guard','unknown'), created_at ASC`,
        [userId, String(d)],
      ).catch(() => ({ rows: [] as any[] })),
    ]);
    const taken = takenRes.rows.map((r: any) => ({
      win: String(r.result ?? '').toUpperCase() === 'WIN',
      r: r.realised_rr != null ? Number(r.realised_rr) : null,
    }));
    const blocked: BlockedAggRow[] = blockedRes.rows.map((r: any) => ({
      gate: String(r.gate ?? 'unknown'),
      confidence: r.confidence != null ? Number(r.confidence) : null,
      resolved: ['WIN', 'LOSS', 'EXPIRED'].includes(String(r.result ?? '').toUpperCase()),
      win: String(r.result ?? '').toUpperCase() === 'WIN',
      r: r.r_multiple != null ? Number(r.r_multiple) : null,
    }));
    Object.assign(base, aggregateGateCalibration(taken, blocked));
  } catch { /* honest zeros */ }
  return base;
}
