// ─────────────────────────────────────────────────────────────────────────────
// HY4.1 FLASH SHADOW TEST PACK (2026-12-25, Chris's tap).
// Tencent Hy4.1 flash on OpenRouter: $0.035 in / $0.1405 out per 1M at
// promo (list $0.07/$0.281), 1M context, image in, structured JSON —
// ~76.7% cheaper than gpt-4o-mini ($0.15/$0.60), which retires
// 2027-01-14. Cheap enough to test hard, too new (released 2026-12-24)
// to trust with rescue money: a model that confirms more loosely
// changes FILL behavior, not just cost.
//
// SHADOW ONLY, every surface. Nothing here gates, blocks, rescues,
// sizes, or switches any live/user-facing model. Two arms:
//  1. OFFLINE REPLAY — stored ai_confirmation_outcomes rows re-asked to
//     Hy. The original prompt was never stored, so the prompt is
//     RECONSTRUCTED from stored fields and labeled as such; baseline
//     verdict/confidence/SMC + WIN/LOSS outcome pair against Hy.
//  2. PARALLEL SHADOW — duplicate ONLY candidates already bought by the
//     live path (wired at the FX vision verdict site), same prompt,
//     schema-locked, temperature 0, reasoning off (low = separate arm),
//     fire-and-forget so it can never delay or change the live verdict.
// Both arms share one hard daily cap (default 25¢, HY41_SHADOW_CAP_CENTS)
// INSIDE the existing $3.50 pool discipline — cap hit = shadow stops,
// live path untouched. Dedupe by prompt hash: the same candidate is
// never bought twice.
//
// OTHER APP SURFACES (chart analysis, content generation, ABBA, watch
// plans, judges) are registered below with cost/quality arms and the
// same generic shadow entry point; each needs its own paired sample
// before any switch talk, and user-facing/content surfaces additionally
// need a human quality read — cheap + wrong voice is still wrong.
//
// Pass bar (per lane/surface): ≥200 paired decisive verdicts,
// JSON-valid ≥99%, p95 latency inside the stale-entry guard, confirm
// rate not inflated vs baseline, decisive-cohort outcome not worse.
// Then canary failover/non-rescue first, owner tap before rescue path.
// Kill switch: HY41_SHADOW=off.
// ─────────────────────────────────────────────────────────────────────────────
import { createHash } from 'crypto';
import { pool } from '../db';
import { registerTrial } from './experiment-registry';

export const hy41ShadowOn = (): boolean => process.env.HY41_SHADOW !== 'off';
export const HY41_MODEL = 'tencent/hy4.1-flash';
export const HY41_STRATEGY = 'hy41_flash_shadow';
export const HY41_MIN_PAIRED = 200; // paired decisive verdicts per lane/surface
export const HY41_JSON_FLOOR_PCT = 99;
export const HY41_P95_BUDGET_MS = 15000; // inside stale-entry guard headroom
export const HY41_CONFIRM_INFLATION_PP = 5; // max confirm-rate lead vs baseline
export const hy41DailyCapCents = (): number => {
  const n = Number(process.env.HY41_SHADOW_CAP_CENTS);
  return Number.isFinite(n) && n >= 0 ? n : 25;
};

/** Per-1M-token USD. Promo has no stated end date — both prices carried
 *  so savings are never quoted on promo alone. */
export const HY41_PRICING = {
  hyPromo: { input: 0.035, output: 0.1405 },
  hyList: { input: 0.07, output: 0.281 },
  mini: { input: 0.15, output: 0.60 },
} as const;
export function costCents(model: keyof typeof HY41_PRICING, inTok: number, outTok: number): number {
  const p = HY41_PRICING[model];
  return ((inTok * p.input + outTok * p.output) / 1_000_000) * 100;
}
/** Typical confirmation call 3K in / 500 out: mini 0.075¢ vs Hy promo
 *  0.0176¢. Savings ratio is price-only — quality is what the arms prove. */
export function savingsPct(tier: 'hyPromo' | 'hyList'): number {
  const hy = costCents(tier, 3000, 500);
  const mini = costCents('mini', 3000, 500);
  return Math.round((1 - hy / mini) * 1000) / 10;
}

// ── Surface registry: every AI surface gets an arm, none gets a switch ──
export interface Hy41Surface {
  surface: string; lane: string;
  risk: 'live_gate' | 'shadow_judge' | 'user_facing' | 'content';
  baseline: string; qualityMetrics: string[];
  sampleFloor: number; switchBar: string; wired: boolean;
}
export const HY41_SURFACES: Hy41Surface[] = [
  { surface: 'fx_vision_confirmation', lane: 'fx', risk: 'live_gate', baseline: 'openai/gpt-4o-mini (OpenRouter) + cheap first pass', qualityMetrics: ['json_valid', 'verdict_agreement', 'confirm_inflation', 'invented_levels', 'p95_latency', 'outcome_r'], sampleFloor: HY41_MIN_PAIRED, switchBar: 'pass bar + canary non-rescue + owner tap before rescue ≥88 path', wired: true },
  { surface: 'breakout_vision_fallback', lane: 'fx', risk: 'live_gate', baseline: 'same vision path', qualityMetrics: ['json_valid', 'verdict_agreement', 'confirm_inflation'], sampleFloor: HY41_MIN_PAIRED, switchBar: 'rides fx_vision verdict; separate cohort stamp', wired: false },
  { surface: 'kalshi_perp_ai_judge', lane: 'kalshi_perp', risk: 'shadow_judge', baseline: 'gpt-4o-mini judge', qualityMetrics: ['json_valid', 'grade_agreement', 'outcome_r'], sampleFloor: HY41_MIN_PAIRED, switchBar: 'judge-only swap after paired sample + owner tap; never gates', wired: false },
  { surface: 'crypto_ai_confirmation', lane: 'crypto', risk: 'live_gate', baseline: 'universal client default', qualityMetrics: ['json_valid', 'verdict_agreement', 'confirm_inflation', 'p95_latency'], sampleFloor: HY41_MIN_PAIRED, switchBar: 'pass bar + owner tap; auto switches stay off regardless', wired: false },
  { surface: 'chart_analysis', lane: 'app', risk: 'user_facing', baseline: 'gpt-4o / vision models', qualityMetrics: ['json_valid', 'level_accuracy_vs_chart', 'human_quality_read', 'latency'], sampleFloor: 100, switchBar: 'human quality read on paired charts + owner tap; image input must prove out', wired: false },
  { surface: 'content_generation', lane: 'app', risk: 'content', baseline: 'persona/ambassador/blog generators', qualityMetrics: ['format_valid', 'length_in_range', 'invented_stats', 'voice_human_read'], sampleFloor: 100, switchBar: 'zero invented stats + voice read + owner tap; domain/CTA rules unchanged', wired: false },
  { surface: 'abba_chat_strategy', lane: 'app', risk: 'user_facing', baseline: 'ABBA model routing', qualityMetrics: ['json_valid', 'instruction_following', 'human_quality_read'], sampleFloor: 100, switchBar: 'human read + owner tap', wired: false },
  { surface: 'watch_plans', lane: 'fx', risk: 'shadow_judge', baseline: 'gpt-4o-mini', qualityMetrics: ['json_valid', 'plan_agreement', 'outcome_r'], sampleFloor: HY41_MIN_PAIRED, switchBar: 'paired sample + owner tap; plans stay advisory', wired: false },
  { surface: 'lead_hunter_persona', lane: 'app', risk: 'content', baseline: 'lead-hunter/persona engine', qualityMetrics: ['format_valid', 'invented_stats', 'voice_human_read'], sampleFloor: 100, switchBar: 'zero invented stats + owner tap; outreach rules unchanged', wired: false },
];

// ── Schema-locked verdict ────────────────────────────────────────────────
export const HY41_VERDICT_SCHEMA = {
  type: 'object', additionalProperties: false,
  required: ['confirmed', 'direction', 'confidence', 'smcVerdict', 'reasoning'],
  properties: {
    confirmed: { type: 'boolean' },
    direction: { type: 'string', enum: ['BUY', 'SELL', 'NEUTRAL'] },
    confidence: { type: 'number', minimum: 0, maximum: 100 },
    smcVerdict: { type: ['string', 'null'], enum: ['CONFIRM', 'REQUIRE_BETTER_PRICE', 'PASS', null] },
    adjustedEntry: { type: ['number', 'null'] },
    adjustedStopLoss: { type: ['number', 'null'] },
    adjustedTakeProfit: { type: ['number', 'null'] },
    reasoning: { type: 'string', maxLength: 600 },
  },
} as const;

export interface Hy41Verdict {
  confirmed: boolean; direction: string; confidence: number;
  smcVerdict: string | null; reasoning: string;
  adjustedEntry: number | null; adjustedStopLoss: number | null;
  adjustedTakeProfit: number | null;
}
export interface Hy41Parse { verdict: Hy41Verdict | null; jsonValid: boolean; schemaValid: boolean; errors: string[] }

/** Strict validator: JSON that parses but breaks the schema is a FAIL,
 *  counted separately — format-breaking is the known Hy risk. */
export function parseHy41Verdict(content: string): Hy41Parse {
  let raw: any;
  try {
    const m = String(content || '').match(/\{[\s\S]*\}/);
    raw = JSON.parse(m ? m[0] : content);
  } catch { return { verdict: null, jsonValid: false, schemaValid: false, errors: ['unparseable_json'] }; }
  const errors: string[] = [];
  if (typeof raw?.confirmed !== 'boolean') errors.push('confirmed_not_boolean');
  if (!['BUY', 'SELL', 'NEUTRAL'].includes(raw?.direction)) errors.push('direction_enum');
  const conf = Number(raw?.confidence);
  if (!Number.isFinite(conf) || conf < 0 || conf > 100) errors.push('confidence_range');
  if (!(raw?.smcVerdict === null || raw?.smcVerdict === undefined
    || ['CONFIRM', 'REQUIRE_BETTER_PRICE', 'PASS'].includes(raw.smcVerdict))) errors.push('smc_enum');
  for (const k of ['adjustedEntry', 'adjustedStopLoss', 'adjustedTakeProfit']) {
    if (raw?.[k] != null && !Number.isFinite(Number(raw[k]))) errors.push(`${k}_not_number`);
  }
  if (typeof raw?.reasoning !== 'string' || !raw.reasoning.trim()) errors.push('reasoning_missing');
  if (errors.length) return { verdict: null, jsonValid: true, schemaValid: false, errors };
  const lvl = (v: any) => (v == null ? null : Number(v));
  return {
    jsonValid: true, schemaValid: true, errors: [],
    verdict: {
      confirmed: raw.confirmed, direction: raw.direction, confidence: conf,
      smcVerdict: raw.smcVerdict ?? null, reasoning: String(raw.reasoning).slice(0, 600),
      adjustedEntry: lvl(raw.adjustedEntry), adjustedStopLoss: lvl(raw.adjustedStopLoss),
      adjustedTakeProfit: lvl(raw.adjustedTakeProfit),
    },
  };
}

/** Invented-level check: an adjusted level far from the proposed plan
 *  (or on the wrong side) is fabrication, not analysis. Tolerance is
 *  relative to plan risk distance; no plan = unknown, never assumed. */
export function inventedLevels(v: Hy41Verdict, plan?: {
  entry?: number | null; stopLoss?: number | null; takeProfit?: number | null;
} | null): boolean | null {
  if (!plan?.entry || !plan?.stopLoss) return null;
  const risk = Math.abs(plan.entry - plan.stopLoss);
  if (!(risk > 0)) return null;
  const far = (x: number | null, ref?: number | null) =>
    x != null && ref != null && Math.abs(x - ref) > 3 * risk;
  if (far(v.adjustedEntry, plan.entry) || far(v.adjustedStopLoss, plan.stopLoss)
    || far(v.adjustedTakeProfit, plan.takeProfit)) return true;
  // Stop on the profit side / target on the loss side = invented geometry.
  const buy = v.direction === 'BUY';
  if (v.adjustedStopLoss != null && plan.entry != null
    && (buy ? v.adjustedStopLoss >= plan.entry : v.adjustedStopLoss <= plan.entry)) return true;
  if (v.adjustedTakeProfit != null && plan.entry != null
    && (buy ? v.adjustedTakeProfit <= plan.entry : v.adjustedTakeProfit >= plan.entry)) return true;
  return false;
}

/** Decisive = the verdict could move a decision: CONFIRM/PASS SMC or a
 *  confirm/reject at/over the confidence floor band. REQUIRE_BETTER_PRICE
 *  and low-confidence rejects are recorded but don't count to the floor. */
export function isDecisive(v: { confirmed: boolean; confidence: number; smcVerdict: string | null }): boolean {
  return v.smcVerdict === 'CONFIRM' || v.smcVerdict === 'PASS' || v.confirmed || v.confidence >= 55;
}

export interface Hy41PairStats {
  paired: number; decisive: number; jsonValidPct: number | null;
  agreementPct: number | null; hyConfirmPct: number | null;
  baseConfirmPct: number | null; confirmInflationPp: number | null;
  invented: number; p50Ms: number | null; p95Ms: number | null;
  costCentsTotal: number; verdict: string;
}
export function percentile(xs: number[], p: number): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))];
}
export function hy41PassVerdict(s: Omit<Hy41PairStats, 'verdict'>, floor = HY41_MIN_PAIRED): string {
  if (s.decisive < floor) return `Unproven: ${s.decisive}/${floor} paired decisive verdicts — no switch talk yet, shadow keeps collecting.`;
  const fails: string[] = [];
  if ((s.jsonValidPct ?? 0) < HY41_JSON_FLOOR_PCT) fails.push(`JSON-valid ${s.jsonValidPct}% < ${HY41_JSON_FLOOR_PCT}%`);
  if ((s.p95Ms ?? Infinity) > HY41_P95_BUDGET_MS) fails.push(`p95 ${s.p95Ms}ms over stale-guard budget`);
  if ((s.confirmInflationPp ?? 0) > HY41_CONFIRM_INFLATION_PP) fails.push(`confirm inflation +${s.confirmInflationPp}pp — looser than baseline, fail even if cheap`);
  if (s.invented > 0) fails.push(`${s.invented} invented-level verdicts`);
  return fails.length
    ? `FAIL pass bar: ${fails.join('; ')}. Stays shadow.`
    : `Passes shadow bar on ${s.decisive} decisive pairs — next is canary failover/non-rescue only, owner tap before any rescue/live surface.`;
}

// ── Storage ──────────────────────────────────────────────────────────────
let _ensured: Promise<void> | null = null;
export function ensureHy41Tables(): Promise<void> {
  if (!_ensured) {
    _ensured = pool.query(`CREATE TABLE IF NOT EXISTS hy41_shadow_verdicts (
      id serial PRIMARY KEY, user_id int, mode text NOT NULL, surface text NOT NULL,
      lane text, symbol text, direction text, session text,
      prompt_hash text NOT NULL, prompt_source text,
      baseline_model text, baseline_confirmed boolean, baseline_confidence double precision,
      baseline_smc text, outcome text, outcome_pips double precision,
      hy_confirmed boolean, hy_confidence double precision, hy_smc text,
      hy_direction text, json_valid boolean, schema_valid boolean,
      invented_levels boolean, decisive boolean, agree boolean,
      latency_ms int, in_tokens int, out_tokens int, cost_cents double precision,
      reasoning_arm text, provider_returned text, error text,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (mode, surface, prompt_hash))`)
      .then(() => pool.query(`CREATE INDEX IF NOT EXISTS hy41_shadow_at ON hy41_shadow_verdicts (created_at DESC)`))
      .then(() => undefined)
      .catch((e) => { _ensured = null; throw e; });
  }
  return _ensured;
}
export const promptHash = (system: string, user: string): string =>
  createHash('sha256').update(`${system}\n${user}`).digest('hex').slice(0, 32);

/** Today's shadow spend from durable rows — restart-proof cap. */
export async function hy41SpentTodayCents(): Promise<number> {
  try {
    await ensureHy41Tables();
    const { rows } = await pool.query(
      `SELECT coalesce(sum(cost_cents),0) AS c FROM hy41_shadow_verdicts
        WHERE created_at >= date_trunc('day', now() AT TIME ZONE 'UTC')`);
    return Number(rows[0]?.c || 0);
  } catch { return Number.POSITIVE_INFINITY; } // cap unreadable = don't spend
}

// ── The one call site ────────────────────────────────────────────────────
export interface Hy41CallResult {
  parse: Hy41Parse; latencyMs: number; inTokens: number; outTokens: number;
  costCents: number; providerReturned: string | null; schemaMode: string;
  error: string | null;
}
/** Schema-locked, temperature 0, reasoning off by default (thinking
 *  tokens bill as output and add latency against the stale guard).
 *  Never throws. No key = honest error row, no spend. */
export async function callHy41(prompt: { system: string; user: string }, opts?: {
  reasoningArm?: 'off' | 'low'; timeoutMs?: number;
}): Promise<Hy41CallResult> {
  const t0 = Date.now();
  const fail = (error: string): Hy41CallResult => ({
    parse: { verdict: null, jsonValid: false, schemaValid: false, errors: [error] },
    latencyMs: Date.now() - t0, inTokens: 0, outTokens: 0, costCents: 0,
    providerReturned: null, schemaMode: 'none', error,
  });
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) return fail('no_openrouter_key');
  const arm = opts?.reasoningArm ?? 'off';
  const body = (schemaMode: string) => ({
    model: HY41_MODEL,
    messages: [
      { role: 'system', content: prompt.system },
      { role: 'user', content: prompt.user },
    ],
    temperature: 0, max_tokens: 700,
    reasoning: arm === 'off' ? { enabled: false } : { effort: 'low' },
    ...(schemaMode === 'json_schema'
      ? { response_format: { type: 'json_schema', json_schema: { name: 'hy41_verdict', strict: true, schema: HY41_VERDICT_SCHEMA } } }
      : { response_format: { type: 'json_object' } }),
    ...(process.env.HY41_PROVIDER_ORDER
      ? { provider: { order: process.env.HY41_PROVIDER_ORDER.split(',').map((s) => s.trim()).filter(Boolean) } }
      : {}),
  });
  const post = async (schemaMode: string) => fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body(schemaMode)),
    signal: AbortSignal.timeout(opts?.timeoutMs ?? 30000),
  });
  try {
    let schemaMode = 'json_schema';
    let res = await post(schemaMode);
    if (!res.ok && res.status >= 400 && res.status < 500) {
      // Schema rejected pre-generation: one json_object retry, stamped.
      const txt = await res.text().catch(() => '');
      if (/response_format|json_schema|schema|reasoning/i.test(txt)) {
        schemaMode = 'json_object_fallback';
        res = await post('json_object');
      } else return fail(`openrouter_${res.status}`);
    }
    if (!res.ok) return fail(`openrouter_${res.status}`);
    const j: any = await res.json();
    const content = j?.choices?.[0]?.message?.content || '';
    const inTok = Number(j?.usage?.prompt_tokens || 0);
    const outTok = Number(j?.usage?.completion_tokens || 0);
    return {
      parse: parseHy41Verdict(content), latencyMs: Date.now() - t0,
      inTokens: inTok, outTokens: outTok,
      costCents: Math.round(costCents('hyPromo', inTok, outTok) * 10000) / 10000,
      providerReturned: j?.provider ?? null, schemaMode, error: null,
    };
  } catch (e: any) { return fail(`call_failed:${String(e?.message || e).slice(0, 80)}`); }
}

export interface Hy41ShadowInput {
  userId?: number | null; mode: 'replay' | 'parallel'; surface: string;
  lane?: string; symbol?: string | null; direction?: string | null;
  session?: string | null; prompt: { system: string; user: string };
  promptSource: 'live_prompt' | 'reconstructed_context';
  baselineModel?: string | null; baselineConfirmed?: boolean | null;
  baselineConfidence?: number | null; baselineSmc?: string | null;
  outcome?: string | null; outcomePips?: number | null;
  plan?: { entry?: number | null; stopLoss?: number | null; takeProfit?: number | null } | null;
  reasoningArm?: 'off' | 'low';
}
/** Capped, deduped, never throws, never gates. Returns a status string
 *  for logs/tests; the live caller ignores it (fire-and-forget). */
export async function shadowHy41Verdict(input: Hy41ShadowInput): Promise<string> {
  try {
    if (!hy41ShadowOn()) return 'off';
    await ensureHy41Tables();
    const hash = promptHash(input.prompt.system, input.prompt.user);
    const { rows: dup } = await pool.query(
      `SELECT id FROM hy41_shadow_verdicts WHERE mode=$1 AND surface=$2 AND prompt_hash=$3`,
      [input.mode, input.surface, hash]);
    if (dup.length) return 'deduped';
    const cap = hy41DailyCapCents();
    const spent = await hy41SpentTodayCents();
    // Reserve a worst-case typical call (6K in / 700 out ≈ 0.031¢).
    if (spent + costCents('hyPromo', 6000, 700) > cap) return 'cap_hit';
    const r = await callHy41(input.prompt, { reasoningArm: input.reasoningArm });
    const v = r.parse.verdict;
    const inv = v ? inventedLevels(v, input.plan) : null;
    const decisive = v ? isDecisive(v) : false;
    const agree = v && input.baselineConfirmed != null
      ? v.confirmed === input.baselineConfirmed : null;
    await pool.query(
      `INSERT INTO hy41_shadow_verdicts
         (user_id, mode, surface, lane, symbol, direction, session, prompt_hash,
          prompt_source, baseline_model, baseline_confirmed, baseline_confidence,
          baseline_smc, outcome, outcome_pips, hy_confirmed, hy_confidence, hy_smc,
          hy_direction, json_valid, schema_valid, invented_levels, decisive, agree,
          latency_ms, in_tokens, out_tokens, cost_cents, reasoning_arm,
          provider_returned, error)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,
               $20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31)
       ON CONFLICT (mode, surface, prompt_hash) DO NOTHING`,
      [input.userId ?? null, input.mode, input.surface, input.lane ?? null,
       input.symbol ?? null, input.direction ?? null, input.session ?? null, hash,
       input.promptSource, input.baselineModel ?? null,
       input.baselineConfirmed ?? null, input.baselineConfidence ?? null,
       input.baselineSmc ?? null, input.outcome ?? null, input.outcomePips ?? null,
       v?.confirmed ?? null, v?.confidence ?? null, v?.smcVerdict ?? null,
       v?.direction ?? null, r.parse.jsonValid, r.parse.schemaValid, inv,
       decisive, agree, r.latencyMs, r.inTokens, r.outTokens, r.costCents,
       input.reasoningArm ?? 'off', r.providerReturned,
       r.error ?? (r.parse.errors.length ? r.parse.errors.join(',') : null)]);
    return r.error ? `error:${r.error}` : 'recorded';
  } catch { return 'error:shadow_failed'; }
}

// ── Offline replay ───────────────────────────────────────────────────────
/** Reconstructed prompt from stored outcome fields. The original prompt
 *  was never stored — this is labeled reconstructed_context everywhere,
 *  so replay agreement is evidence about the model, not a byte-identical
 *  rerun. Baseline = the stored ai_decision/confidence/SMC. */
export function replayPrompt(row: Record<string, any>): { system: string; user: string } {
  return {
    system: 'You are an elite trading analyst giving a second opinion on a proposed trade. Return JSON only matching the schema: confirmed, direction, confidence 0-100, smcVerdict, reasoning.',
    user: [
      `SYMBOL: ${row.symbol} TIMEFRAME: ${row.timeframe ?? 'unknown'} SESSION: ${row.session ?? 'unknown'}`,
      `PROPOSED DIRECTION: ${row.direction} with ${row.proposed_confidence ?? 'unknown'}% proposed confidence`,
      `Confluence grade ${row.confluence_grade ?? 'unknown'} score ${row.confluence_score ?? 'unknown'}`,
      `ADX ${row.adx_value ?? 'unknown'} RSI ${row.rsi_value ?? 'unknown'} MACD ${row.macd_direction ?? 'unknown'}`,
      `HTF aligned: ${row.htf_aligned ?? 'unknown'} ICT macro valid: ${row.ict_macro_valid ?? 'unknown'} News conflict: ${row.news_conflict ?? 'unknown'}`,
      'Assess structure, momentum, trend, session and news. CONFIRM only if evidence supports the direction; PASS smcVerdict if against structure.',
    ].join('\n'),
  };
}
/** Replay up to `limit` stored outcomes (cap + dedupe still apply, so a
 *  replay run can never outspend the daily shadow cap). */
export async function replayHy41(userId: number, limit = 25): Promise<{ attempted: number; recorded: number; deduped: number; capHit: boolean }> {
  const out = { attempted: 0, recorded: 0, deduped: 0, capHit: false };
  if (!hy41ShadowOn()) return out;
  let rows: any[] = [];
  try {
    const q = await pool.query(
      `SELECT * FROM ai_confirmation_outcomes
        WHERE user_id=$1 AND ai_decision IN ('CONFIRMED','REJECTED','AI_OVERRIDE','ADJUSTED')
        ORDER BY confirmed_at DESC LIMIT $2`, [userId, Math.max(1, Math.min(100, limit))]);
    rows = q.rows;
  } catch { return out; }
  for (const row of rows) {
    out.attempted++;
    const status = await shadowHy41Verdict({
      userId, mode: 'replay', surface: 'fx_vision_confirmation', lane: 'fx',
      symbol: row.symbol, direction: row.direction, session: row.session,
      prompt: replayPrompt(row), promptSource: 'reconstructed_context',
      baselineModel: row.model_used ?? 'unknown',
      baselineConfirmed: row.ai_decision !== 'REJECTED',
      baselineConfidence: row.ai_confidence != null ? Number(row.ai_confidence) : null,
      baselineSmc: row.smc_verdict ?? null,
      outcome: row.trade_outcome ?? null,
      outcomePips: row.actual_pips != null ? Number(row.actual_pips) : null,
    });
    if (status === 'recorded') out.recorded++;
    else if (status === 'deduped') out.deduped++;
    else if (status === 'cap_hit') { out.capHit = true; break; }
  }
  return out;
}


// ── Cost/quality drift monitor ───────────────────────────────────────────
// The watching agent: recent window vs prior window per surface. Drift
// is an ALERT, never an auto-switch — promo ending, provider rerouting,
// format-breaking creep, confirm loosening, latency creep, or cost/call
// rising all surface here before they can touch a live surface.
export interface Hy41Drift {
  surface: string; recentN: number; priorN: number;
  alerts: string[]; status: 'stable' | 'drift' | 'insufficient';
  recent: { jsonValidPct: number | null; confirmPct: number | null; p95Ms: number | null; costPerCallCents: number | null };
  prior: { jsonValidPct: number | null; confirmPct: number | null; p95Ms: number | null; costPerCallCents: number | null };
}
export function hy41Drift(surface: string, recent: any[], prior: any[]): Hy41Drift {
  const sum = (g: any[]) => ({
    jsonValidPct: g.length ? Math.round((g.filter((r: any) => r.json_valid && r.schema_valid).length / g.length) * 1000) / 10 : null,
    confirmPct: g.length ? Math.round((g.filter((r: any) => r.hy_confirmed === true).length / g.length) * 1000) / 10 : null,
    p95Ms: percentile(g.map((r: any) => Number(r.latency_ms)).filter(Number.isFinite), 95),
    costPerCallCents: g.length ? Math.round((g.reduce((a: number, r: any) => a + Number(r.cost_cents || 0), 0) / g.length) * 10000) / 10000 : null,
  });
  const R = sum(recent), P = sum(prior);
  const alerts: string[] = [];
  if (recent.length < 20 || prior.length < 20) {
    return { surface, recentN: recent.length, priorN: prior.length, alerts, status: 'insufficient', recent: R, prior: P };
  }
  if (R.jsonValidPct != null && P.jsonValidPct != null && P.jsonValidPct - R.jsonValidPct >= 2)
    alerts.push(`JSON-valid dropped ${P.jsonValidPct}% → ${R.jsonValidPct}%`);
  if (R.confirmPct != null && P.confirmPct != null && R.confirmPct - P.confirmPct >= HY41_CONFIRM_INFLATION_PP)
    alerts.push(`confirm rate loosening ${P.confirmPct}% → ${R.confirmPct}%`);
  if (R.p95Ms != null && P.p95Ms != null && R.p95Ms > P.p95Ms * 1.5 && R.p95Ms > 5000)
    alerts.push(`p95 latency creep ${P.p95Ms}ms → ${R.p95Ms}ms`);
  if (R.costPerCallCents != null && P.costPerCallCents != null && P.costPerCallCents > 0
    && R.costPerCallCents > P.costPerCallCents * 1.5)
    alerts.push(`cost/call rising ${P.costPerCallCents}¢ → ${R.costPerCallCents}¢ (promo end or provider reroute?)`);
  const prov = (g: any[]) => Array.from(new Set(g.map((r: any) => r.provider_returned).filter(Boolean))).sort().join(',');
  if (prov(recent) && prov(prior) && prov(recent) !== prov(prior))
    alerts.push(`provider changed ${prov(prior)} → ${prov(recent)}`);
  return { surface, recentN: recent.length, priorN: prior.length, alerts, status: alerts.length ? 'drift' : 'stable', recent: R, prior: P };
}

// ── Report ───────────────────────────────────────────────────────────────
/** Lane → surfaces that belong to that engine tab. Everything else
 *  (chart_analysis / content_generation / abba_chat_strategy /
 *  watch_plans / lead_hunter_persona, plus any unknown surface) is
 *  GLOBAL/app-wide: excluded from a lane view, counted in
 *  globalExcluded, never shown as an engine's numbers. Sol has no
 *  Hy4.1 surface — honest zero / not applicable. */
export const HY41_LANE_SURFACES: Record<string, string[]> = {
  fx: ['fx_vision_confirmation', 'breakout_vision_fallback'],
  kalshi_perp: ['kalshi_perp_ai_judge'],
  crypto: ['crypto_ai_confirmation'],
  sol: [],
};
export const HY41_GLOBAL_SURFACES = [
  'chart_analysis', 'content_generation', 'abba_chat_strategy',
  'watch_plans', 'lead_hunter_persona',
] as const;

export interface Hy41Report {
  enabled: boolean; windowDays: number; model: string;
  /** Requested lane or null = legacy all-surface aggregate. */
  lane: string | null;
  /** False for sol (no Hy4.1 surface) / unknown lane. */
  laneApplicable: boolean;
  /** Global/app-surface verdict rows excluded from this lane view (0 in aggregate). */
  globalExcluded: number;
  capCentsPerDay: number; spentTodayCents: number;
  pricing: typeof HY41_PRICING; savingsPromoPct: number; savingsListPct: number;
  floors: { pairedDecisive: number; jsonValidPct: number; p95Ms: number };
  surfaces: Hy41Surface[];
  bySurface: Array<{ surface: string; mode: string } & Hy41PairStats>;
  drift: Hy41Drift[];
  verdict: string; note: string;
}
export async function getHy41Shadow(userId: number, days = 90, lane?: string): Promise<Hy41Report> {
  const d = Math.max(1, Math.min(180, days));
  const laneFilter = lane ? String(lane) : null;
  const laneSurfaces = laneFilter ? (HY41_LANE_SURFACES[laneFilter] ?? null) : null;
  const laneApplicable = laneFilter == null
    || (laneSurfaces != null && laneSurfaces.length > 0);
  const base: Hy41Report = {
    enabled: hy41ShadowOn(), windowDays: d, model: HY41_MODEL,
    lane: laneFilter,
    laneApplicable,
    globalExcluded: 0,
    capCentsPerDay: hy41DailyCapCents(), spentTodayCents: 0,
    pricing: HY41_PRICING, savingsPromoPct: savingsPct('hyPromo'),
    savingsListPct: savingsPct('hyList'),
    floors: { pairedDecisive: HY41_MIN_PAIRED, jsonValidPct: HY41_JSON_FLOOR_PCT, p95Ms: HY41_P95_BUDGET_MS },
    surfaces: laneFilter
      ? HY41_SURFACES.filter((s) => (laneSurfaces ?? []).includes(s.surface))
      : HY41_SURFACES,
    bySurface: [], drift: [],
    verdict: laneFilter && !laneApplicable
      ? `${laneFilter} lane: no Hy4.1 surface for this engine — honest zero, not applicable, nothing claimed.`
      : 'No paired shadow verdicts yet — honest zero, nothing claimed.',
    note: 'Hy4.1 flash shadow only: offline replay (reconstructed prompts, labeled) + capped parallel shadow on already-bought candidates, schema-locked, temp 0, reasoning off; never gates/rescues/switches any surface; HY41_SHADOW=off kills, HY41_SHADOW_CAP_CENTS sets daily cap'
      + (laneFilter
        ? `; lane-filtered to ${laneFilter} surfaces only (${(laneSurfaces ?? []).join(', ') || 'none'}) — global/app surfaces (${HY41_GLOBAL_SURFACES.join(', ')}) and other engines excluded, global rows counted in globalExcluded; daily cap itself is app-wide, spentTodayCents is this lane only`
        : ''),
  };
  if (!base.enabled) return base;
  try {
    if (laneFilter) {
      // Lane-only spend today (cap stays app-wide config, above).
      const { rows: spent } = await pool.query(
        `SELECT coalesce(sum(cost_cents),0) AS c FROM hy41_shadow_verdicts
          WHERE surface = ANY($1::text[])
            AND created_at >= date_trunc('day', now() AT TIME ZONE 'UTC')`,
        [laneSurfaces ?? []]);
      base.spentTodayCents = Math.round(Number(spent[0]?.c || 0) * 100) / 100;
    } else {
      base.spentTodayCents = Math.round((await hy41SpentTodayCents()) * 100) / 100;
    }
    const { rows: allRows } = await pool.query(
      `SELECT surface, mode, baseline_confirmed, hy_confirmed, json_valid,
              schema_valid, invented_levels, decisive, agree, latency_ms, cost_cents, provider_returned, created_at
         FROM hy41_shadow_verdicts
        WHERE (user_id=$1 OR user_id IS NULL)
          AND created_at > now() - ($2 || ' days')::interval`, [userId, String(d)]);
    // Lane view: only this engine's surfaces feed bySurface/drift.
    // Global/app surfaces (and unknown surfaces) are excluded and
    // counted; other engines' surfaces are excluded silently.
    const allLaneSurfaces = new Set(Object.values(HY41_LANE_SURFACES).flat());
    const rows = laneFilter
      ? allRows.filter((r: any) => (laneSurfaces ?? []).includes(r.surface))
      : allRows;
    if (laneFilter) {
      base.globalExcluded = allRows.filter((r: any) =>
        (HY41_GLOBAL_SURFACES as readonly string[]).includes(r.surface)
        || !allLaneSurfaces.has(r.surface)).length;
    }
    const groups = new Map<string, any[]>();
    for (const r of rows) {
      const k = `${r.surface}|${r.mode}`;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(r);
    }
    for (const [k, g] of Array.from(groups.entries())) {
      const [surface, mode] = k.split('|');
      const pairedRows = g.filter((r) => r.baseline_confirmed != null && r.hy_confirmed != null);
      const pct = (xs: any[], f: (r: any) => boolean) =>
        xs.length ? Math.round((xs.filter(f).length / xs.length) * 1000) / 10 : null;
      const stats: Omit<Hy41PairStats, 'verdict'> = {
        paired: pairedRows.length,
        decisive: g.filter((r: any) => r.decisive).length,
        jsonValidPct: pct(g, (r: any) => r.json_valid && r.schema_valid),
        agreementPct: pct(pairedRows.filter((r: any) => r.agree != null), (r: any) => r.agree === true),
        hyConfirmPct: pct(pairedRows, (r: any) => r.hy_confirmed === true),
        baseConfirmPct: pct(pairedRows, (r: any) => r.baseline_confirmed === true),
        confirmInflationPp: null,
        invented: g.filter((r: any) => r.invented_levels === true).length,
        p50Ms: percentile(g.map((r: any) => Number(r.latency_ms)).filter(Number.isFinite), 50),
        p95Ms: percentile(g.map((r: any) => Number(r.latency_ms)).filter(Number.isFinite), 95),
        costCentsTotal: Math.round(g.reduce((s: number, r: any) => s + Number(r.cost_cents || 0), 0) * 100) / 100,
      };
      stats.confirmInflationPp = stats.hyConfirmPct != null && stats.baseConfirmPct != null
        ? Math.round((stats.hyConfirmPct - stats.baseConfirmPct) * 10) / 10 : null;
      const floor = HY41_SURFACES.find((s) => s.surface === surface)?.sampleFloor ?? HY41_MIN_PAIRED;
      base.bySurface.push({ surface, mode, ...stats, verdict: hy41PassVerdict(stats, floor) });
    }
    // Drift watch: last 7d vs prior 7–30d, per surface.
    const nowMs = Date.now();
    const bySurf = new Map<string, any[]>();
    for (const r of rows) {
      if (!bySurf.has(r.surface)) bySurf.set(r.surface, []);
      bySurf.get(r.surface)!.push(r);
    }
    for (const [surface, g] of Array.from(bySurf.entries())) {
      const age = (r: any) => (nowMs - new Date(r.created_at).getTime()) / 86400000;
      base.drift.push(hy41Drift(surface,
        g.filter((r: any) => age(r) <= 7),
        g.filter((r: any) => age(r) > 7 && age(r) <= 30)));
    }
    const driftAlerts = base.drift.flatMap((x) => x.alerts.map((a) => `${x.surface}: ${a}`));
    if (base.bySurface.length) {
      const fx = base.bySurface.filter((s) => s.surface === 'fx_vision_confirmation');
      const dec = fx.reduce((s, x) => s + x.decisive, 0);
      const laneDec = base.bySurface.reduce((s, x) => s + x.decisive, 0);
      base.verdict = (driftAlerts.length ? `DRIFT ALERT — ${driftAlerts.join('; ')}. ` : '')
        + (laneFilter
          ? `${laneFilter} lane paired decisive ${laneDec}/${HY41_MIN_PAIRED} across replay+parallel (${(laneSurfaces ?? []).join(', ')} only; ${base.globalExcluded} global/app verdicts excluded); spent today ${base.spentTodayCents}¢ on this lane of ${base.capCentsPerDay}¢ app-wide cap. Promo savings ${base.savingsPromoPct}% vs mini (list ${base.savingsListPct}%) — price only, quality unproven until floors hit. No surface switched.`
          : `FX vision paired decisive ${dec}/${HY41_MIN_PAIRED} across replay+parallel; spent today ${base.spentTodayCents}¢ of ${base.capCentsPerDay}¢ cap. Promo savings ${base.savingsPromoPct}% vs mini (list ${base.savingsListPct}%) — price only, quality unproven until floors hit. No surface switched.`);
    } else if (laneFilter && laneApplicable && base.globalExcluded > 0) {
      base.verdict = `${laneFilter} lane: no paired shadow verdicts on this engine's surfaces yet — honest zero (${base.globalExcluded} global/app verdicts excluded, not counted here). Nothing claimed.`;
    }
  } catch { /* honest zero */ }
  for (const s of HY41_SURFACES) {
    if (laneFilter && !(laneSurfaces ?? []).includes(s.surface)) continue;
    try {
      await registerTrial({
        userId, lane: s.lane, strategy: HY41_STRATEGY, kind: 'hy41_shadow',
        variantKey: `hy41:${s.surface}`,
        hypothesis: `${s.surface}: Hy4.1 flash matches ${s.baseline} quality (${s.qualityMetrics.join(', ')}) at ~${savingsPct('hyPromo')}% lower call cost, without confirm inflation or invented levels`,
        sampleTarget: s.sampleFloor,
        stopRule: 'shadow only; no gate/live/user-facing switch without paired floor + pass bar + owner tap',
        params: { surface: s.surface, risk: s.risk, capCentsPerDay: hy41DailyCapCents() },
      });
    } catch { /* feeder never breaks the read */ }
  }
  return base;
}

export function hy41Health(): {
  enabled: boolean; model: string; strategy: string;
  capCentsPerDay: number; floors: Hy41Report['floors'];
  surfaces: string[]; wiredSurfaces: string[]; note: string;
} {
  return {
    enabled: hy41ShadowOn(), model: HY41_MODEL, strategy: HY41_STRATEGY,
    capCentsPerDay: hy41DailyCapCents(),
    floors: { pairedDecisive: HY41_MIN_PAIRED, jsonValidPct: HY41_JSON_FLOOR_PCT, p95Ms: HY41_P95_BUDGET_MS },
    surfaces: HY41_SURFACES.map((s) => s.surface),
    wiredSurfaces: HY41_SURFACES.filter((s) => s.wired).map((s) => s.surface),
    note: 'Hy4.1 flash shadow test: offline replay + capped parallel shadow, schema-locked, never gates/live; HY41_SHADOW=off kills',
  };
}
