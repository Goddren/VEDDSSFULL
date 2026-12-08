// ─────────────────────────────────────────────────────────────────────────────
// ENTRY VARIANT PROPOSALS — the AI proposer (2026-12-08, Entry Variants
// spec §3/§7; core module: entry-variants.ts).
//
// STUDY-TIME ONLY. This module runs on the improvement loop's 14-day
// rhythm and NEVER at trade time: it proposes variants, it does not open
// trades, and nothing on the entry path may import it. The variants it
// proposes are deterministic knob settings — the shadow engine races them
// exactly like the starter menu.
//
// Rules, enforced in maybeProposeEntryVariants (the ONLY entry point):
//   • Kill switch: entryVariantsOn() false → no proposals at all.
//   • One slot: a batch is proposed only when the strategy has a free
//     active slot (< 3 active variants, starter menu counts).
//   • One batched AI call per strategy per 14 days: the proposal clock
//     (runtime_state scope 'entry_variants', proposalClockKey) is stamped
//     when a batch is ATTEMPTED — even when the batch yields zero valid
//     proposals — so a bad AI day does not retry every loop run.
//   • AI-dark without a key: when no AI key is configured for the user
//     (no saved key, no usable platform key) the function returns
//     skipped 'no-key' WITHOUT calling anything; the starter menu races
//     on alone. The key check reads the same sources the shared AI
//     client itself consults (storage keys + platform env keys +
//     platform-key cost cap); it is a dynamic import inside the check,
//     so this module's static imports stay to the allowed set below.
//   • Grounded hypotheses: every proposal carries one plain sentence
//     naming an aggregate from the strategy's own numbers (loss
//     clustering by hour, MAE vs stop, FAVOR buckets, variant
//     standings). Aggregates come ONLY from data the app already
//     computes (closed Kalshi perp shadow trades + context rows,
//     computeWinSideFavorBuckets, computeVariantReports). Nothing is
//     invented; every read is capped (≤ 500 rows).
//   • Schema-validated: off-schema proposals are discarded mechanically
//     (parseVariantKnobs → null), never thrown on. The control (all
//     knobs at parent values) and any duplicate of a known variant are
//     never proposed. At most 3 per batch, stored via
//     storeProposedVariants (ids A1, A2, …).
//   • Fail-open: any error → { proposed: [], skipped: 'error' }.
//   • One engine-marked AI call per batch, through the SAME shared
//     client the Kalshi perp AI judge uses (getUniversalAIClientForUser
//     with { engine: true, engineLane: 'protected' }) — so the call is
//     gated and metered against the shared daily AI pool exactly like
//     the judge's, and this module meters nothing itself.
//
// Static imports: entry-variants.ts, win-side-brain.ts (favor buckets),
// db, runtime-state, and the judge's AI client (../openai). NOTHING
// from the entry path: no kalshi-stock-shadow.ts, no lane module.
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';
import { getRuntimeStateStrict, saveRuntimeState } from './runtime-state';
import { getUniversalAIClientForUser } from '../openai';
import {
  CONTROL_KNOBS,
  MAX_ACTIVE_VARIANTS_PER_STRATEGY,
  computeVariantReports,
  describeKnobs,
  entryVariantsOn,
  getActiveVariants,
  knownVariants,
  knobsEqual,
  parseVariantKnobs,
  proposalClockKey,
  storeProposedVariants,
  type EntryVariantKnobs,
} from './entry-variants';
import { computeWinSideFavorBuckets, type FavorBucket } from './win-side-brain';

/** 14-day rhythm (spec §3): one batched AI call per strategy per interval. */
export const PROPOSAL_INTERVAL_MS = 14 * 86_400_000;
/** Aggregate window, matching the win-side panel's 60-day window. */
export const PROPOSAL_WINDOW_DAYS = 60;
/** Cap on every read in this module (spec: never an unbounded scan). */
export const PROPOSAL_MAX_ROWS = 500;
/** At most 3 variants per batch (spec §3). */
export const PROPOSAL_MAX_VARIANTS = 3;
/** Hard cap on the one AI call, mirroring the judge's 30s race. */
export const PROPOSAL_AI_TIMEOUT_MS = 30_000;

const SCOPE = 'entry_variants';

/** skipped is '' on success (≥1 variant stored); otherwise the reason
 *  nothing was proposed: 'off' | 'no-slot' | 'too-soon' | 'no-data' |
 *  'no-key' | 'none-valid' (batch ran, zero storable proposals) | 'error'. */
export interface EntryVariantProposalResult {
  proposed: string[];
  skipped: string;
}

// ── the strategy's own aggregates (pure summarization) ─────────────────────
export interface StrategyAggregateRow {
  rMultiple: number | null;
  returnPct: number | null;
  peakLossPct: number | null;
  slPct: number | null;
  score: number | null;
  hourEt: number | null;
  sessionEt: string | null;
  htfAligned: boolean | null;
}

export interface HourWindowStat { label: string; n: number; losses: number; avgR: number }
export interface SessionStat { session: string; n: number; avgR: number }
export interface HtfSplit { n: number; avgR: number | null; winRate: number | null }

export interface StrategyAggregates {
  n: number;
  winRate: number | null;
  avgR: number | null;
  worstHourWindow: HourWindowStat | null;
  bestHourWindow: HourWindowStat | null;
  /** Median adverse excursion as a fraction of the stop (peak_loss_pct / sl_pct). */
  medianMaeRatio: number | null;
  worstSession: SessionStat | null;
  bestSession: SessionStat | null;
  htfAligned: HtfSplit | null;
  htfAgainst: HtfSplit | null;
  medianScoreWinners: number | null;
  medianScoreLosers: number | null;
}

const medianOf = (vals: number[]): number | null => {
  if (!vals.length) return null;
  const s = vals.slice().sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

const avgOf = (vals: number[]): number | null =>
  vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;

/** Pure: turn the strategy's closed parent trades into the aggregates the
 *  prompt carries. Loss clustering by 4h ET window, MAE vs the stop,
 *  session split, HTF split, winner/loser score medians. */
export function summarizeStrategyRows(rows: StrategyAggregateRow[]): StrategyAggregates {
  const rs = rows
    .map((r) => r.rMultiple)
    .filter((r): r is number => r != null && Number.isFinite(r));
  const wins = rs.filter((r) => r > 0).length;

  // Loss clustering by 4-hour ET window (00-04, 04-08, … 20-24).
  const hourGroups = new Map<string, number[]>();
  for (const r of rows) {
    if (r.hourEt == null || r.rMultiple == null || !Number.isFinite(r.rMultiple)) continue;
    const s = Math.floor(r.hourEt / 4) * 4;
    const label = `${String(s).padStart(2, '0')}-${String(s + 4).padStart(2, '0')}ET`;
    (hourGroups.get(label) ?? hourGroups.set(label, []).get(label)!).push(r.rMultiple);
  }
  const hourStats: HourWindowStat[] = Array.from(hourGroups.entries())
    .filter(([, v]) => v.length >= 3)
    .map(([label, v]) => ({
      label, n: v.length, losses: v.filter((r) => r < 0).length,
      avgR: v.reduce((a, b) => a + b, 0) / v.length,
    }))
    .sort((a, b) => a.avgR - b.avgR);
  const worstHourWindow = hourStats.length ? hourStats[0] : null;
  const bestHourWindow = hourStats.length ? hourStats[hourStats.length - 1] : null;

  // MAE: median peak adverse excursion as a fraction of the stop.
  const maeRatios = rows
    .filter((r) => r.peakLossPct != null && r.slPct != null && r.slPct! > 0)
    .map((r) => r.peakLossPct! / r.slPct!);

  // Session split (n ≥ 5 to name a session).
  const sessionGroups = new Map<string, number[]>();
  for (const r of rows) {
    if (r.sessionEt == null || r.rMultiple == null || !Number.isFinite(r.rMultiple)) continue;
    (sessionGroups.get(r.sessionEt) ?? sessionGroups.set(r.sessionEt, []).get(r.sessionEt)!).push(r.rMultiple);
  }
  const sessionStats: SessionStat[] = Array.from(sessionGroups.entries())
    .filter(([, v]) => v.length >= 5)
    .map(([session, v]) => ({ session, n: v.length, avgR: v.reduce((a, b) => a + b, 0) / v.length }))
    .sort((a, b) => a.avgR - b.avgR);
  const worstSession = sessionStats.length ? sessionStats[0] : null;
  const bestSession = sessionStats.length ? sessionStats[sessionStats.length - 1] : null;

  // HTF split (n ≥ 5 to name a side).
  const split = (aligned: boolean): HtfSplit | null => {
    const v = rows.filter((r) => r.htfAligned === aligned && r.rMultiple != null && Number.isFinite(r.rMultiple))
      .map((r) => r.rMultiple as number);
    if (v.length < 5) return null;
    return { n: v.length, avgR: avgOf(v), winRate: v.filter((r) => r > 0).length / v.length };
  };

  return {
    n: rs.length,
    winRate: rs.length ? wins / rs.length : null,
    avgR: avgOf(rs),
    worstHourWindow,
    bestHourWindow,
    medianMaeRatio: medianOf(maeRatios),
    worstSession,
    bestSession,
    htfAligned: split(true),
    htfAgainst: split(false),
    medianScoreWinners: medianOf(rows.filter((r) => r.rMultiple != null && r.rMultiple > 0 && r.score != null).map((r) => r.score as number)),
    medianScoreLosers: medianOf(rows.filter((r) => r.rMultiple != null && r.rMultiple < 0 && r.score != null).map((r) => r.score as number)),
  };
}

/** The strategy's closed PARENT trades (variant_id NULL — V0 only) with
 *  their context rows, 60-day window, capped at 500 rows. Same sanity
 *  filters as the panel's parent-trade loader. */
async function loadStrategyAggregateRows(userId: number, strategy: string): Promise<StrategyAggregateRow[]> {
  const { rows } = await pool.query(
    `SELECT t.r_multiple, t.return_pct, t.peak_loss_pct, t.sl_pct, t.score,
            c.hour_et, c.session_et, c.htf_aligned
       FROM kalshi_perp_shadow_trades t
       LEFT JOIN kalshi_perp_shadow_context c ON c.trade_id = t.id
      WHERE t.user_id=$1 AND t.strategy=$2 AND t.status='closed'
        AND t.variant_id IS NULL AND t.exclude_from_stats IS NOT TRUE
        AND t.r_multiple IS NOT NULL AND abs(t.return_pct) <= 100
        AND t.closed_at >= now() - ($3::int * interval '1 day')
      ORDER BY t.closed_at DESC LIMIT $4`,
    [userId, strategy, PROPOSAL_WINDOW_DAYS, PROPOSAL_MAX_ROWS]);
  return rows.map((r: any): StrategyAggregateRow => ({
    rMultiple: r.r_multiple == null ? null : Number(r.r_multiple),
    returnPct: r.return_pct == null ? null : Number(r.return_pct),
    peakLossPct: r.peak_loss_pct == null ? null : Number(r.peak_loss_pct),
    slPct: r.sl_pct == null ? null : Number(r.sl_pct),
    score: r.score == null ? null : Number(r.score),
    hourEt: r.hour_et == null ? null : Number(r.hour_et),
    sessionEt: r.session_et ?? null,
    htfAligned: r.htf_aligned ?? null,
  }));
}

// ── proposal clock ─────────────────────────────────────────────────────────
async function readProposalClock(userId: number, strategy: string): Promise<number | null> {
  const v = await getRuntimeStateStrict(SCOPE, proposalClockKey(userId, strategy));
  if (v == null) return null;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const asNum = Number(v);
    if (Number.isFinite(asNum) && v.trim() !== '') return asNum;
    const asDate = Date.parse(v);
    if (Number.isFinite(asDate)) return asDate;
  }
  return null;
}

/** Stamp the clock NOW — a batch is being attempted, even if it later
 *  yields zero valid proposals. Fire-and-forget, like every
 *  runtime-state write (a failed write just means the next loop run
 *  retries; it never blocks the batch). */
function stampProposalClock(userId: number, strategy: string): void {
  saveRuntimeState(SCOPE, proposalClockKey(userId, strategy), Date.now());
}

// ── no-key check (AI-dark without a key) ───────────────────────────────────
/**
 * True when the user has any usable AI key: a saved personal key, or a
 * platform key (Groq / OpenRouter / OpenAI env) while the platform-key
 * cost cap still allows it. Mirrors the shared client's own
 * hasProviderKey logic — but as a read, so the proposer can return
 * 'no-key' WITHOUT buying a call that is doomed to 401. The storage /
 * ai-usage reads are dynamic imports (the same pattern openai.ts uses
 * for storage) so this module's static imports stay to the allowed set;
 * a failed read is treated as "no key" — fail-open, the starter menu
 * races on and the next loop run retries.
 */
async function aiKeyConfigured(userId: number): Promise<boolean> {
  try {
    const { storage } = await import('../storage');
    const keys = await storage.getUserApiKeys(userId);
    if (keys.some((k: any) => k?.isActive && k?.isValid !== false && k?.apiKey)) return true;
  } catch {
    return false;
  }
  try {
    const { isUnderPlatformKeyCostCap } = await import('../ai-usage');
    if (!(await isUnderPlatformKeyCostCap(userId))) return false;
  } catch {
    // Cap check unavailable — fall through to the env-key check.
  }
  return !!(process.env.OPENAI_API_KEY || process.env.OPENROUTER_API_KEY || process.env.GROQ_API_KEY);
}

// ── prompt (pure) ──────────────────────────────────────────────────────────
export interface ProposalPromptInput {
  strategy: string;
  aggregates: StrategyAggregates;
  favorBuckets: FavorBucket[];
  /** One line per currently racing variant, for the "don't repeat" rule. */
  racingLines: string[];
}

const fmtR = (r: number | null | undefined): string =>
  r == null ? 'n/a' : `${r >= 0 ? '+' : ''}${r.toFixed(2)}R`;
const fmtPct = (p: number | null | undefined): string =>
  p == null ? 'n/a' : `${Math.round(p * 100)}%`;

/** Short, deterministic prompt: the strategy's own aggregates, its FAVOR
 *  buckets, and what is already racing — nothing else. The model answers
 *  with up to 3 variants, each hypothesis one plain sentence naming the
 *  aggregate it answers. Pure. */
export function buildProposalPrompt(input: ProposalPromptInput): { system: string; user: string } {
  const { strategy, aggregates: a, favorBuckets, racingLines } = input;
  const system =
    'You are a disciplined trading researcher proposing entry variants for one stock perpetual-futures strategy. ' +
    'A variant changes ONLY how the strategy enters — never stops, targets, sizing, or risk gates. ' +
    'Propose at most 3 variants as JSON: {"variants": [{"knobs": {"trigger_style": "as_is"|"pullback"|"breakout_confirm"|"retest", "confirm_bars": 0|1|2, "min_strength": 1.0|1.25|1.5, "context_filter": "none"|"favor_only"|"htf_aligned"|"best_session", "entry_delay_min": 0|5|15}, "hypothesis": "one plain sentence"}]}. ' +
    'Each hypothesis must be ONE plain sentence grounded in a named aggregate from the data below (for example "losses cluster 20-24ET"). ' +
    'Use ONLY the knob values listed. Never propose the control (all knobs at as_is / 0 / 1.0 / none / 0) and never repeat a variant already racing. ' +
    'Respond ONLY with that JSON.';
  const favor = favorBuckets
    .filter((b) => b.strategy === strategy && b.favor && b.n >= 10)
    .sort((x, y) => y.n - x.n)
    .slice(0, 3)
    .map((b) => `${b.dim}=${b.bucket} (n=${b.n}, avg ${fmtR(b.avgR)}, ${fmtPct(b.winRate)} WR)`);
  const cold = favorBuckets
    .filter((b) => b.strategy === strategy && !b.favor && b.n >= 10)
    .sort((x, y) => x.avgR - y.avgR)
    .slice(0, 3)
    .map((b) => `${b.dim}=${b.bucket} (n=${b.n}, avg ${fmtR(b.avgR)}, ${fmtPct(b.winRate)} WR)`);
  const lines = [
    `STRATEGY: ${strategy} — parent (V0) record, last ${PROPOSAL_WINDOW_DAYS} days: ${a.n} closed shadow trades, ${fmtPct(a.winRate)} WR, avg ${fmtR(a.avgR)}.`,
    a.worstHourWindow
      ? `Losses cluster ${a.worstHourWindow.label} (${a.worstHourWindow.losses} losses of ${a.worstHourWindow.n} trades, avg ${fmtR(a.worstHourWindow.avgR)}).`
      : 'No hour window has enough losses to name a cluster.',
    a.bestHourWindow && a.bestHourWindow.label !== a.worstHourWindow?.label
      ? `Best window ${a.bestHourWindow.label} (n=${a.bestHourWindow.n}, avg ${fmtR(a.bestHourWindow.avgR)}).`
      : null,
    a.medianMaeRatio != null
      ? `Adverse excursion: median peak loss ${a.medianMaeRatio.toFixed(2)}x the stop${a.medianMaeRatio >= 0.8 ? ' — entries run deep into the stop before recovering or losing' : ''}.`
      : null,
    a.worstSession
      ? `Worst session ${a.worstSession.session} (n=${a.worstSession.n}, avg ${fmtR(a.worstSession.avgR)}).`
      : null,
    a.bestSession && a.bestSession.session !== a.worstSession?.session
      ? `Best session ${a.bestSession.session} (n=${a.bestSession.n}, avg ${fmtR(a.bestSession.avgR)}).`
      : null,
    a.htfAgainst && a.htfAligned
      ? `Against the higher-timeframe trend: ${a.htfAgainst.n} trades, avg ${fmtR(a.htfAgainst.avgR)}; with the trend: ${a.htfAligned.n} trades, avg ${fmtR(a.htfAligned.avgR)}.`
      : null,
    a.medianScoreWinners != null && a.medianScoreLosers != null
      ? `Median signal score: winners ${a.medianScoreWinners.toFixed(1)}, losers ${a.medianScoreLosers.toFixed(1)}.`
      : null,
    favor.length ? `FAVOR buckets for this strategy: ${favor.join('; ')}.` : 'No FAVOR bucket has enough history yet for this strategy.',
    cold.length ? `Coldest buckets (lowest avg R, n>=10): ${cold.join('; ')}.` : null,
    racingLines.length ? `Already racing — do NOT repeat these: ${racingLines.join('; ')}.` : 'Nothing racing yet beyond the starter menu.',
    `Propose up to 3 NEW entry variants from the knob space, each hypothesis one plain sentence naming the aggregate it answers.`,
  ].filter(Boolean).join('\n');
  return { system, user: lines };
}

// ── defensive parse (pure) ─────────────────────────────────────────────────
function extractJsonValue(content: string): any | null {
  if (!content) return null;
  const stripped = content.replace(/```(?:json)?\s*/gi, '').replace(/```/g, '');
  try { return JSON.parse(stripped.trim()); } catch { /* fall through to salvage */ }
  const obj = stripped.match(/\{[\s\S]*\}/);
  if (obj) { try { return JSON.parse(obj[0]); } catch { /* fall through */ } }
  const arr = stripped.match(/\[[\s\S]*\]/);
  if (arr) { try { return JSON.parse(arr[0]); } catch { /* fall through */ } }
  return null;
}

/**
 * Parse the model's reply into storable proposals. Tolerates surrounding
 * prose and code fences, and a bare array as well as the {"variants": [...]}
 * object the prompt asks for. EVERY proposal is validated with
 * parseVariantKnobs; off-schema entries and entries without a written
 * hypothesis are discarded silently. Pure.
 */
export function parseProposalResponse(content: string): Array<{ knobs: EntryVariantKnobs; hypothesis: string }> {
  const parsed = extractJsonValue(content);
  if (parsed == null) return [];
  const list: any[] = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.variants) ? parsed.variants : [];
  const out: Array<{ knobs: EntryVariantKnobs; hypothesis: string }> = [];
  for (const item of list) {
    const knobs = parseVariantKnobs(item?.knobs);
    if (!knobs) continue; // off-schema — discarded mechanically, never thrown on
    const hypothesis = String(item?.hypothesis ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
    if (!hypothesis) continue; // no written hypothesis → not a proposal
    out.push({ knobs, hypothesis });
  }
  return out;
}

// ── the one AI call (same shared engine-marked client as the judge) ───────
async function callProposalAi(userId: number, prompt: { system: string; user: string }): Promise<string> {
  // Same call path as kalshi-perp-ai-judge.ts realJudgeCall: the shared
  // engine-marked failover client, so this call is gated by and metered
  // against the SAME per-user daily AI pool, exactly once per answered
  // call, by that client. This module meters nothing itself.
  const client: any = await getUniversalAIClientForUser(userId, { engine: true, engineLane: 'protected' });
  const modelId = client.defaultModel || 'gpt-4o-mini';
  const call = client.chat.completions.create({
    model: modelId,
    messages: [
      { role: 'system', content: prompt.system },
      { role: 'user', content: prompt.user },
    ],
    response_format: { type: 'json_object' },
    temperature: 0,
    max_tokens: 600,
  });
  const timeout = new Promise<never>((_, reject) => {
    const t = setTimeout(() => reject(new Error(`proposal call timed out after ${PROPOSAL_AI_TIMEOUT_MS}ms`)), PROPOSAL_AI_TIMEOUT_MS);
    (t as any).unref?.();
  });
  const r = await Promise.race([call, timeout]);
  return r?.choices?.[0]?.message?.content || '';
}

// ── the only entry point ───────────────────────────────────────────────────
/**
 * Maybe propose up to 3 AI entry variants for one strategy (Kalshi perps).
 * Called from the improvement loop — never from the entry path, never at
 * trade time. Fail-open: any error → { proposed: [], skipped: 'error' }.
 * skipped is '' when ≥1 variant was stored.
 */
export async function maybeProposeEntryVariants(userId: number, strategy: string): Promise<EntryVariantProposalResult> {
  try {
    // 1. Kill switch.
    if (!entryVariantsOn()) return { proposed: [], skipped: 'off' };

    // 2. A slot must be free (active < 3 — starter menu counts).
    const active = await getActiveVariants(userId, strategy);
    if (active.active.length >= MAX_ACTIVE_VARIANTS_PER_STRATEGY) {
      return { proposed: [], skipped: 'no-slot' };
    }

    // 3. 14-day rhythm per strategy.
    const lastProposedAt = await readProposalClock(userId, strategy);
    if (lastProposedAt != null && Date.now() - lastProposedAt < PROPOSAL_INTERVAL_MS) {
      return { proposed: [], skipped: 'too-soon' };
    }

    // 4. The strategy's own aggregates — ONLY data the app already
    // computes. No closed parent trades → nothing to ground a
    // hypothesis in, so there is nothing honest to propose.
    const rows = await loadStrategyAggregateRows(userId, strategy);
    if (!rows.length) return { proposed: [], skipped: 'no-data' };
    const aggregates = summarizeStrategyRows(rows);
    const favorBuckets = await computeWinSideFavorBuckets(userId).catch(() => [] as FavorBucket[]);
    const reports = await computeVariantReports(userId).catch(() => []);
    const report = reports.find((r) => r.strategy === strategy);
    const racingLines = (report?.variants ?? [])
      .filter((v) => v.status === 'active' || v.status === 'queued')
      .map((v) => `${v.variantId} (${describeKnobs(v.knobs)}; n=${v.standing.n}, ΔR ${fmtR(v.standing.deltaR)})`);

    // 5. AI-dark without a key: the starter menu races on alone.
    if (!(await aiKeyConfigured(userId))) return { proposed: [], skipped: 'no-key' };

    // 6. Stamp the clock — a batch is being attempted, even if it
    // yields zero valid proposals.
    stampProposalClock(userId, strategy);

    // 7. ONE batched AI call for this strategy.
    const prompt = buildProposalPrompt({ strategy, aggregates, favorBuckets, racingLines });
    const content = await callProposalAi(userId, prompt);
    const candidates = parseProposalResponse(content);

    // 8. Validate + dedupe: never the control, never a duplicate of a
    // known variant (starter menu + stored proposals), never a repeat
    // within this batch. Keep at most 3.
    const known = await knownVariants(userId, strategy);
    const accepted: Array<{ knobs: EntryVariantKnobs; hypothesis: string }> = [];
    for (const c of candidates) {
      if (accepted.length >= PROPOSAL_MAX_VARIANTS) break;
      if (knobsEqual(c.knobs, CONTROL_KNOBS)) continue;
      if (known.some((v) => knobsEqual(v.knobs, c.knobs))) continue;
      if (accepted.some((a) => knobsEqual(a.knobs, c.knobs))) continue;
      accepted.push(c);
    }
    if (!accepted.length) return { proposed: [], skipped: 'none-valid' };

    // 9. Store (ids A1, A2, …) and report what was stored.
    const ids = await storeProposedVariants(userId, strategy, accepted);
    return { proposed: ids, skipped: '' };
  } catch (e: any) {
    console.warn(`[entry-variant-proposals] ${strategy}: ${String(e?.message || e).slice(0, 160)}`);
    return { proposed: [], skipped: 'error' };
  }
}
