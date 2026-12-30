// SMC + MTF shadow A/B grader (Dec 29, 2026, Chris tap).
// Same FX candidates, four arms: current gates / SMC stamp-only /
// MTF stamp-only / both stamp-only. Reads candidate-stamp tape only,
// deduped symbol/direction/day, would-be R from graded outcomes.
// Shadow/read-only: NEVER loosens a gate, 88, live, auto, sizing,
// or AI pool. Kill switch: SMC_MTF_AB=off.
import { pool } from '../db';
import { ensureCandidateStampTables, gradeCandidateStamps, STAMP_MIN_ARM, STAMP_MIN_CELL } from './candidate-stamps';

export const smcMtfAbOn = (): boolean => process.env.SMC_MTF_AB !== 'off';
export const AB_ARMS = ['current', 'smc_stamp', 'mtf_stamp', 'both_stamp'] as const;
export type AbArm = (typeof AB_ARMS)[number];

export interface AbRow {
  symbol: string; direction: string; day: string;
  disposition: string; bindingGate: string;
  mtf: string; htfState?: string | null; smcVerdict?: string | null;
  score?: number | null; outcomeR?: number | null;
}

export function htfStateOf(r: AbRow): string {
  const h = String(r.htfState || '').toLowerCase();
  if (['aligned', 'opposed', 'neutral', 'missing'].includes(h)) return h;
  if (r.mtf === 'aligned') return 'aligned';
  if (r.mtf === 'disagreed') return 'opposed';
  return 'missing';
}
export function smcStateOf(r: AbRow): string {
  const v = String(r.smcVerdict || '').toUpperCase();
  if (v === 'CONFIRM') return 'confirm';
  if (v === 'PASS') return 'pass';
  if (v === 'REQUIRE_BETTER_PRICE') return 'neutral';
  return 'missing';
}
export function scoreBand(score?: number | null): string {
  if (score == null || !Number.isFinite(Number(score))) return 'unknown';
  const s = Number(score);
  return s >= 88 ? '88+' : s >= 85 ? '85-87' : s >= 80 ? '80-84' : s >= 72 ? '72-79' : '<72';
}
const gateIs = (r: AbRow, re: RegExp) => re.test(String(r.bindingGate || '').toLowerCase());
export const blockedBySmc = (r: AbRow): boolean =>
  r.disposition === 'blocked' && (gateIs(r, /smc|structure.*veto|pass_veto/) || smcStateOf(r) === 'pass');
export const blockedByMtf = (r: AbRow): boolean =>
  r.disposition === 'blocked' && (gateIs(r, /mtf|h1.*h4|htf/) || htfStateOf(r) === 'opposed');

export function armAdmits(arm: AbArm, r: AbRow): boolean {
  if (r.disposition === 'entered') return true;
  if (arm === 'current') return false;
  if (arm === 'smc_stamp') return blockedBySmc(r) && !blockedByMtf(r);
  if (arm === 'mtf_stamp') return blockedByMtf(r) && !blockedBySmc(r);
  return blockedBySmc(r) || blockedByMtf(r);
}

/** One row per independent opportunity: symbol/direction/day.
 *  Prefer entered, then graded, then blocked — guard spam never inflates. */
export function dedupeAbRows(rows: AbRow[]): AbRow[] {
  const rank = (r: AbRow) => (r.disposition === 'entered' ? 0 : r.outcomeR != null ? 1 : r.disposition === 'blocked' ? 2 : 3);
  const best = new Map<string, AbRow>();
  for (const r of rows) {
    const k = [r.symbol, r.direction, r.day].join('|');
    const cur = best.get(k);
    if (!cur || rank(r) < rank(cur)) best.set(k, r);
  }
  return Array.from(best.values());
}

const stats = (rows: AbRow[]) => {
  const graded = rows.filter((r) => r.outcomeR != null && Number.isFinite(Number(r.outcomeR)));
  const avgR = graded.length ? graded.reduce((a, r) => a + Number(r.outcomeR), 0) / graded.length : null;
  return {
    n: rows.length, graded: graded.length,
    winRate: graded.length ? graded.filter((r) => Number(r.outcomeR) > 0).length / graded.length : null,
    avgR, totalR: graded.length ? graded.reduce((a, r) => a + Number(r.outcomeR), 0) : null,
    floorMet: graded.length >= STAMP_MIN_ARM,
  };
};

export function gradeAbArms(rows: AbRow[]) {
  const deduped = dedupeAbRows(rows);
  const arms = AB_ARMS.map((arm) => {
    const admitted = deduped.filter((r) => armAdmits(arm, r));
    const freed = arm === 'current' ? [] : admitted.filter((r) => r.disposition !== 'entered');
    return { arm, ...stats(admitted), freed: stats(freed) };
  });
  const split = (key: (r: AbRow) => string) => {
    const groups = new Map<string, AbRow[]>();
    for (const r of deduped) groups.set(key(r), [...(groups.get(key(r)) || []), r]);
    return Array.from(groups.entries()).map(([cell, rs]: [string, AbRow[]]) => ({
      cell, ...stats(rs), floorMet: rs.filter((r: AbRow) => r.outcomeR != null).length >= STAMP_MIN_CELL,
      blockedSmc: rs.filter(blockedBySmc).length, blockedMtf: rs.filter(blockedByMtf).length,
    })).sort((a, b) => b.n - a.n);
  };
  return {
    population: deduped.length,
    arms,
    byScore: split((r) => scoreBand(r.score)),
    byHtf: split(htfStateOf),
    bySmc: split(smcStateOf),
  };
}

export async function getSmcMtfAb(userId: number, days = 90) {
  const d = Math.max(1, Math.min(180, days));
  const empty = gradeAbArms([]);
  const out: any = {
    enabled: smcMtfAbOn(), windowDays: d, lane: 'fx',
    floors: { cell: STAMP_MIN_CELL, arm: STAMP_MIN_ARM },
    ...empty,
    verdict: 'No FX candidate stamps yet — honest zero. Tape fills London/NY.',
    note: 'Same FX candidates four ways: current gates, SMC stamp-only, MTF stamp-only, both stamp-only. Deduped symbol/direction/day, would-be R graded, floors cell 30 / arm 50. Shadow only — no gate/88/live/auto/sizing/pool moves. SMC_MTF_AB=off kills.',
  };
  if (!out.enabled) return out;
  try {
    await ensureCandidateStampTables();
    await gradeCandidateStamps(userId, d).catch(() => 0);
    const r = await pool.query(
      `SELECT symbol, direction, to_char(day,'YYYY-MM-DD') AS day, disposition,
              binding_gate AS "bindingGate", mtf, score, outcome_r AS "outcomeR",
              packs->'smc'->>'verdict' AS "smcVerdict",
              packs->'smc'->>'htfState' AS "htfState"
         FROM candidate_stamps
        WHERE user_id=$1 AND lane='fx'
          AND stamped_at > now() - ($2 || ' days')::interval
        ORDER BY stamped_at DESC LIMIT 5000`, [userId, String(d)]);
    Object.assign(out, gradeAbArms(r.rows));
    if (out.population > 0) {
      const both = out.arms.find((a: any) => a.arm === 'both_stamp');
      out.verdict = `${out.population} deduped FX candidates graded four ways. Both-stamp arm would free ${both.freed.n} blocked (${both.freed.graded} graded, avg ${both.freed.avgR == null ? '—' : both.freed.avgR.toFixed(2) + 'R'}). Arms claim nothing under ${STAMP_MIN_ARM} graded / cells under ${STAMP_MIN_CELL}.`;
    }
  } catch { /* honest zero */ }
  return out;
}

export function smcMtfAbHealth() {
  return {
    enabled: smcMtfAbOn(), lane: 'fx', arms: AB_ARMS,
    floors: { cell: STAMP_MIN_CELL, arm: STAMP_MIN_ARM },
    note: 'SMC + MTF shadow A/B grader: same FX candidates current/SMC-stamp/MTF-stamp/both-stamp, deduped would-be R, score/HTF/SMC splits floors 30/50 — shadow only, gates/88/live/auto/sizing/pool untouched, SMC_MTF_AB=off kills',
  };
}
