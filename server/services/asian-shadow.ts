// ─────────────────────────────────────────────────────────────────────────────
// ASIAN SHADOW LANE — JPY/AUD/gold only (2026-12-28, Chris's tap).
//
// Asian 00:00–07:00 UTC (6PM–1AM CST) the scanner runs but AI confirmation
// is session-blocked pre-London and thin-data runs ~64%. EUR/GBP/CHF Asian
// scalps stay hard-blocked by live Gate 4 (unchanged here). No proof yet
// that real Asian trades are being missed — this lane MEASURES it in
// shadow before any live talk: stamp every Asian candidate on the pairs
// that are actually liquid in Asia (USDJPY, AUDUSD, AUDJPY, XAUUSD),
// entered-shadow AND blocked both sides, deduped symbol/direction/day,
// graded against resolved outcomes.
//
// SHADOW/STAMP ONLY. Never trades Asian live prop, never moves a gate,
// the 88 line, live/auto switches or sizing, and spends ZERO AI pool —
// verdicts here are the deterministic/rules verdicts the engine already
// produced; London 200¢ / NY 150¢ pools are untouched (no Asian AI lane,
// capped or otherwise). Polymarket stopped, untouched.
// Kill switch: ASIAN_SHADOW=off (stamps + report; candidate-stamps kill
// CANDIDATE_STAMPS=off also stops the underlying writer).
//
// Session clock (canonical, server/utils/session.ts sessionForHour):
//   Asian 00–07 · London 07–13 · New York 13–20 · Late NY 20–24 UTC.
// Legacy labels map onto it, they do not redefine it: fx-models
// sessionFor 'Asian' meant 21–07 and 'London/NY overlap' meant 12–16 —
// those stored labels are NOT trusted for this lane; the UTC hour is.
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';
import { sessionForHour } from '../utils/session';
import {
  ctxFind, ensureCandidateStampTables, gradeCandidateStamps, stampCandidate,
  type CandidateStampInput,
} from './candidate-stamps';

export const asianShadowOn = (): boolean => process.env.ASIAN_SHADOW !== 'off';
export const ASIAN_PAIRS = ['USDJPY', 'AUDUSD', 'AUDJPY', 'XAUUSD'] as const;
export const ASIAN_EXCLUDED = ['EUR', 'GBP', 'CHF'] as const; // Gate 4 territory, excluded Asian
export const ASIAN_WINDOW_UTC = '00:00-07:00 UTC';
export const ASIAN_PROOF = { closes: 50, avgR: 0.2, winRate: 0.4 } as const;
export const ASIAN_FLOORS = { cell: 30, arm: 50 } as const;

export const normalizePair = (symbol: any): string =>
  String(symbol ?? '').toUpperCase().replace(/[^A-Z]/g, '');

export const isAsianHour = (hourUtc: number): boolean =>
  Number.isFinite(hourUtc) && sessionForHour(((Math.floor(hourUtc) % 24) + 24) % 24) === 'Asian';

export const isAsianPair = (symbol: any): boolean =>
  (ASIAN_PAIRS as readonly string[]).includes(normalizePair(symbol));

export interface AsianEligibility { eligible: boolean; reason: string }
/** Pure gate for the SHADOW stamp (not a trade gate): pair + window only. */
export function asianEligibility(symbol: any, hourUtc: number): AsianEligibility {
  if (!asianShadowOn()) return { eligible: false, reason: 'ASIAN_SHADOW=off' };
  if (!isAsianHour(hourUtc)) return { eligible: false, reason: `outside Asian window ${ASIAN_WINDOW_UTC}` };
  const pair = normalizePair(symbol);
  if (!isAsianPair(pair)) {
    return { eligible: false, reason: `${pair || 'unknown'} not in Asian roster ${ASIAN_PAIRS.join('/')}` };
  }
  return { eligible: true, reason: `${pair} in Asian window ${ASIAN_WINDOW_UTC}` };
}

const num = (v: any): number | null => {
  const x = Number(v);
  return v != null && v !== '' && Number.isFinite(x) ? x : null;
};

/** Spread / liquidity / thin-data per candidate where the caller supplied
 *  them; unknown stays unknown, never invented. */
export function asianPackFields(input: CandidateStampInput): Record<string, any> {
  const ctx = input.context;
  const thinRaw = ctxFind(ctx, ['thinData', 'thin_data', 'thinDataFlag', 'brain_block_thin_data']);
  const thinData = typeof thinRaw === 'boolean' ? (thinRaw ? 'thin' : 'ok')
    : typeof thinRaw === 'string' && thinRaw.trim() ? thinRaw.trim().slice(0, 40)
    : /thin/i.test(String(input.bindingGate || '')) ? 'thin'
    : 'unknown';
  return {
    window: ASIAN_WINDOW_UTC,
    pair: normalizePair(input.symbol),
    dispositionLabel: input.disposition === 'entered' ? 'entered-shadow'
      : input.disposition === 'blocked' ? 'blocked' : input.disposition,
    spread: num(ctxFind(ctx, ['spread', 'spreadPips', 'spread_pips', 'bidAskSpread'])),
    liquidityRelVol: num(ctxFind(ctx, ['relativeVolume', 'relVol', 'rel_volume', 'liquidityRelVol'])),
    thinData,
  };
}

/**
 * Stamp an Asian candidate pre-gate via the candidate-stamps writer.
 * Same disposition/bindingGate as the caller's own stamp, so dedupe
 * (symbol/direction/day/disposition/gate) merges into ONE row carrying
 * the asian_shadow pack — the cohort never double-counts. Fail-open:
 * resolves false when off / out of window / off-roster, never throws,
 * never blocks a scan or a trade.
 */
export function stampAsianCandidate(
  input: CandidateStampInput & { now?: Date },
): Promise<boolean> {
  try {
    const hourUtc = input.hourUtc ?? (input.now ?? new Date()).getUTCHours();
    if (!asianEligibility(input.symbol, hourUtc).eligible) return Promise.resolve(false);
    return stampCandidate({
      ...input,
      lane: 'fx',
      session: 'asian',
      hourUtc,
      source: 'asian_shadow',
      packs: { ...(input.packs || {}), asian_shadow: asianPackFields(input) },
    });
  } catch {
    return Promise.resolve(false);
  }
}

export interface AsianShadowReport {
  enabled: boolean; windowDays: number;
  /** FX-only lane by construction — additive lane-separation fields. */
  lane: 'fx'; laneApplicable: true;
  pairs: readonly string[]; excluded: readonly string[]; windowUtc: string;
  sessionMap: string; aiSpend: string;
  floors: { cell: number; arm: number };
  proofBar: { closes: number; avgR: number; winRate: number };
  totals: { candidates: number; enteredShadow: number; blocked: number; warn: number; graded: number };
  enteredVsBlocked: Array<{ disposition: string; n: number; graded: number; winRate: number | null; avgR: number | null }>;
  byPair: Array<{ pair: string; n: number; enteredShadow: number; blocked: number; graded: number; winRate: number | null; avgR: number | null }>;
  thinData: { thin: number; ok: number; unknown: number; known: number; thinRate: number | null };
  known: { spread: number; liquidity: number; mtf: number; total: number };
  proof: {
    gradedEnteredShadow: number; closesToGo: number;
    avgR: number | null; avgRToGo: number | null;
    winRate: number | null; winRateToGo: number | null;
    met: boolean;
  };
  recent: Array<Record<string, any>>;
  verdict: string; note: string;
}

const NOTE =
  'Asian shadow lane JPY/AUD/gold only (USDJPY/AUDUSD/AUDJPY/XAUUSD), 00:00-07:00 UTC = 6PM-1AM CST. ' +
  'EUR/GBP/CHF excluded Asian — live Gate 4 hard block unchanged. Stamp/shadow only: no Asian live prop, ' +
  'no gate/88/live/auto/sizing move, zero AI spend (London 200c / NY 150c pools untouched, deterministic/rules verdicts only). ' +
  'Entered-shadow = candidate the shadow book took, not a live fill. Unknown spread/liquidity/thin-data stays unknown. ' +
  'Legacy pre_london stamps (00-08 UTC, polluted with 07-08 London) are excluded from this cohort. ASIAN_SHADOW=off kills.';

export async function getAsianShadow(userId: number, days = 90): Promise<AsianShadowReport> {
  const d = Math.max(1, Math.min(180, days));
  const out: AsianShadowReport = {
    enabled: asianShadowOn(), windowDays: d,
    lane: 'fx', laneApplicable: true,
    pairs: ASIAN_PAIRS, excluded: ASIAN_EXCLUDED, windowUtc: ASIAN_WINDOW_UTC,
    sessionMap: 'Asian 00-07 · London 07-13 · New York 13-20 · Late NY 20-24 UTC (canonical sessionForHour; legacy fx-models Asian=21-07 / overlap=12-16 labels map by UTC hour, never trusted raw)',
    aiSpend: 'none — deterministic/rules verdicts only, London/NY AI pools untouched',
    floors: { ...ASIAN_FLOORS },
    proofBar: { ...ASIAN_PROOF },
    totals: { candidates: 0, enteredShadow: 0, blocked: 0, warn: 0, graded: 0 },
    enteredVsBlocked: [], byPair: [],
    thinData: { thin: 0, ok: 0, unknown: 0, known: 0, thinRate: null },
    known: { spread: 0, liquidity: 0, mtf: 0, total: 0 },
    proof: {
      gradedEnteredShadow: 0, closesToGo: ASIAN_PROOF.closes,
      avgR: null, avgRToGo: null, winRate: null, winRateToGo: null, met: false,
    },
    recent: [],
    verdict: 'No Asian shadow candidates stamped yet — honest zero. Stamps fire pre-gate in the 00:00-07:00 UTC window once this build is live.',
    note: NOTE,
  };
  if (!out.enabled) return out;
  try {
    await ensureCandidateStampTables();
    await gradeCandidateStamps(userId, d).catch(() => 0);
    // Cohort: canonical Asian session (legacy explicit 'asia' included,
    // polluted 'pre_london' 00-08 excluded) on the JPY/AUD/gold roster.
    const w = `user_id=$1 AND lane='fx' AND session IN ('asian','asia')
               AND symbol = ANY($3::text[])
               AND stamped_at > now() - ($2 || ' days')::interval`;
    const args = [userId, String(d), [...ASIAN_PAIRS]];
    const [tot, evb, pairs, thin, recent] = await Promise.all([
      pool.query(`SELECT count(*)::int candidates,
                    count(*) FILTER (WHERE disposition='entered')::int "enteredShadow",
                    count(*) FILTER (WHERE disposition='blocked')::int blocked,
                    count(*) FILTER (WHERE disposition IN ('warn','no_trade'))::int warn,
                    count(*) FILTER (WHERE outcome_r IS NOT NULL)::int graded,
                    count(*) FILTER (WHERE packs->'asian_shadow'->>'spread' IS NOT NULL
                                       AND packs->'asian_shadow'->>'spread' <> 'null')::int "knownSpread",
                    count(*) FILTER (WHERE packs->'asian_shadow'->>'liquidityRelVol' IS NOT NULL
                                       AND packs->'asian_shadow'->>'liquidityRelVol' <> 'null')::int "knownLiquidity",
                    count(*) FILTER (WHERE mtf IN ('aligned','disagreed'))::int "knownMtf"
                   FROM candidate_stamps WHERE ${w}`, args),
      pool.query(`SELECT CASE WHEN disposition='entered' THEN 'entered-shadow' ELSE disposition END AS disposition,
                    count(*)::int n,
                    count(*) FILTER (WHERE outcome_r IS NOT NULL)::int graded,
                    avg(CASE WHEN outcome_r > 0 THEN 1.0 WHEN outcome_r IS NOT NULL THEN 0.0 END)::float AS "winRate",
                    avg(outcome_r)::float AS "avgR"
                   FROM candidate_stamps WHERE ${w}
                   GROUP BY 1 ORDER BY n DESC`, args),
      pool.query(`SELECT symbol AS pair, count(*)::int n,
                    count(*) FILTER (WHERE disposition='entered')::int "enteredShadow",
                    count(*) FILTER (WHERE disposition='blocked')::int blocked,
                    count(*) FILTER (WHERE outcome_r IS NOT NULL)::int graded,
                    avg(CASE WHEN outcome_r > 0 THEN 1.0 WHEN outcome_r IS NOT NULL THEN 0.0 END)::float AS "winRate",
                    avg(outcome_r)::float AS "avgR"
                   FROM candidate_stamps WHERE ${w}
                   GROUP BY symbol ORDER BY n DESC`, args),
      pool.query(`SELECT coalesce(packs->'asian_shadow'->>'thinData','unknown') AS thin,
                    count(*)::int n
                   FROM candidate_stamps WHERE ${w} GROUP BY 1`, args),
      pool.query(`SELECT symbol, direction, strategy, session, mtf, disposition,
                    binding_gate AS "bindingGate", score, verdict, outcome_r AS "outcomeR",
                    day::text AS day, source,
                    packs->'asian_shadow' AS "asianPack",
                    stamped_at AS "stampedAt"
                   FROM candidate_stamps WHERE ${w}
                   ORDER BY stamped_at DESC LIMIT 30`, args),
    ]);
    const t = tot.rows[0] || {};
    out.totals = {
      candidates: t.candidates || 0, enteredShadow: t.enteredShadow || 0,
      blocked: t.blocked || 0, warn: t.warn || 0, graded: t.graded || 0,
    };
    out.known = {
      spread: t.knownSpread || 0, liquidity: t.knownLiquidity || 0,
      mtf: t.knownMtf || 0, total: out.totals.candidates,
    };
    out.enteredVsBlocked = evb.rows;
    // Every roster pair shows, honest zero included — a missing pair is data.
    const pairMap = new Map(pairs.rows.map((r: any) => [r.pair, r]));
    out.byPair = ASIAN_PAIRS.map((pair) => pairMap.get(pair) || {
      pair, n: 0, enteredShadow: 0, blocked: 0, graded: 0, winRate: null, avgR: null,
    });
    for (const r of thin.rows) {
      if (r.thin === 'thin') out.thinData.thin += r.n;
      else if (r.thin === 'ok') out.thinData.ok += r.n;
      else out.thinData.unknown += r.n;
    }
    out.thinData.known = out.thinData.thin + out.thinData.ok;
    out.thinData.thinRate = out.thinData.known
      ? Math.round((out.thinData.thin / out.thinData.known) * 1000) / 1000 : null;
    out.recent = recent.rows;
    const entered = evb.rows.find((r: any) => r.disposition === 'entered-shadow');
    const gradedEntered = entered?.graded || 0;
    out.proof = {
      gradedEnteredShadow: gradedEntered,
      closesToGo: Math.max(0, ASIAN_PROOF.closes - gradedEntered),
      avgR: entered?.avgR ?? null,
      avgRToGo: entered?.avgR == null ? null
        : Math.round(Math.max(0, ASIAN_PROOF.avgR - entered.avgR) * 1000) / 1000,
      winRate: entered?.winRate ?? null,
      winRateToGo: entered?.winRate == null ? null
        : Math.round(Math.max(0, ASIAN_PROOF.winRate - entered.winRate) * 1000) / 1000,
      met: gradedEntered >= ASIAN_PROOF.closes
        && (entered?.avgR ?? -Infinity) >= ASIAN_PROOF.avgR
        && (entered?.winRate ?? 0) >= ASIAN_PROOF.winRate,
    };
    if (out.totals.candidates > 0) {
      out.verdict =
        `${out.totals.candidates} Asian candidates stamped (${out.totals.enteredShadow} entered-shadow / ` +
        `${out.totals.blocked} blocked / ${out.totals.warn} warn), ${out.totals.graded} graded. ` +
        `Proof bar ${ASIAN_PROOF.closes} graded entered-shadow closes at +${ASIAN_PROOF.avgR}R / ${Math.round(ASIAN_PROOF.winRate * 100)}% wins: ` +
        `${gradedEntered}/${ASIAN_PROOF.closes} closes, ${out.proof.closesToGo} to go — shadow only until proof + owner tap, no live Asian prop.`;
    }
  } catch { /* honest zero */ }
  return out;
}

export function asianShadowHealth(): {
  enabled: boolean; pairs: readonly string[]; excluded: readonly string[];
  windowUtc: string; floors: { cell: number; arm: number };
  proofBar: { closes: number; avgR: number; winRate: number };
  aiSpend: string; note: string;
} {
  return {
    enabled: asianShadowOn(),
    pairs: ASIAN_PAIRS, excluded: ASIAN_EXCLUDED,
    windowUtc: ASIAN_WINDOW_UTC,
    floors: { ...ASIAN_FLOORS },
    proofBar: { ...ASIAN_PROOF },
    aiSpend: 'none — deterministic/rules verdicts only, London 200c / NY 150c pools untouched',
    note: 'Asian shadow lane JPY/AUD/gold only, stamp pre-gate entered-shadow + blocked both sides, deduped symbol/direction/day — shadow only, no live prop/gate/88/auto/sizing move, EUR/GBP/CHF excluded (Gate 4 unchanged), ASIAN_SHADOW=off kills',
  };
}
