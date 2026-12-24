// ─────────────────────────────────────────────────────────────────────────────
// Verdict-feed counting (2026-12-23, owner-approved).
//
// WHY: the watchdog split's "clean confirms" counted ai_decision
// CONFIRMED/CONFIRM — labels the confirmation writers almost never write.
// The writers (POST /api/mt5/chart-data + TradeLocker backfill) write
// REJECTED, APPROVED, ADJUSTED, AI_OVERRIDE, ADVISORY_OVERRIDE,
// RULES_ONLY_BUDGET and EA_ONLY (plus one breakout CONFIRMED duplicate row
// after a TradeLocker fill). So cleanConfirms read 0 by construction while
// real approvals sat in the same table under their real labels, and the
// SMC-null bucket folded two different things together: rows where no
// model was ever bought (gray-zone decisive-reject, breakout engine-only,
// below-grade / news / daily-limit / no-key / error returns, EA_ONLY,
// rules-only budget) and rows where a model answered but returned no
// smcVerdict. "Null" therefore said nothing about whether the model was
// even asked.
//
// This module is the pure counting logic. Definitions (fix ON):
//   cleanConfirms — APPROVED or ADJUSTED, a model was actually bought,
//                   and smcVerdict is not PASS. AI_OVERRIDE (model passed,
//                   EA below its gate) and ADVISORY_OVERRIDE (rescued
//                   despite STRONG_SKIP / SMC PASS) are counted separately
//                   — they traded, but neither is a clean confirm.
//                   RULES_ONLY_BUDGET and EA_ONLY are never clean AI
//                   confirms: no model saw the trade. The breakout
//                   CONFIRMED duplicate row is counted separately too
//                   (breakoutConfirmed) so one fill is not two confirms.
//   cleanRejects  — REJECTED where a model was actually bought. No-model
//                   rejects (gray-zone, budget, below-grade, news,
//                   no-key, error) land in rejectedNoModel, not here.
//   nullNoModel   — smcVerdict missing/other AND no model was bought.
//   nullModel     — smcVerdict missing/other AND a model answered (it
//                   returned no SMC verdict, or the breakout rubber-stamp
//                   was bought without an SMC question).
//   null          — nullNoModel + nullModel, unchanged total.
//
// No-model detection uses what the rows actually carry: the gate stamps
// (model_used ai-gray-zone-gate / ai-budget-gate / breakout-engine,
// provider gray-zone / budget), the EA_ONLY / RULES_ONLY_BUDGET labels,
// trade_source ea_only/breakout, and the reasoning-text markers of the
// returns that never bought a call — those rows get the SELECTED model's
// name stamped by the writer fallback, so model_used alone would lie.
//
// Kill switch: VERDICT_FEED_FIX=off restores the legacy counting exactly
// (cleanConfirms = CONFIRMED/CONFIRM with smc not PASS, cleanRejects =
// every REJECTED, null unsplit) and, in routes.ts, the legacy rejected-row
// shape (no htf_aligned stamp) and the lean breakout→vision fallback
// (no news/ICT/SMC context passed).
//
// This module moves no threshold, gate, or live flag. It only counts and
// stamps what already happened. No smcVerdict is ever fabricated.
// ─────────────────────────────────────────────────────────────────────────────

/** Master kill switch. Default ON; VERDICT_FEED_FIX=off = legacy. */
export function verdictFeedFixOn(): boolean {
  return process.env.VERDICT_FEED_FIX !== 'off';
}

export interface VerdictRowLike {
  aiDecision?: string | null;
  smcVerdict?: string | null;
  modelUsed?: string | null;
  providerUsed?: string | null;
  tradeSource?: string | null;
  reasoningText?: string | null;
  /** Precomputed by the SQL layer (reasoning markers) when grouping. */
  reasoningNoModel?: boolean;
  htfAligned?: boolean | null;
}

export interface VerdictDistribution {
  total: number;
  aligned: number;   // smc_verdict = CONFIRM
  opposed: number;   // smc_verdict = PASS (the hard veto)
  neutral: number;   // smc_verdict = REQUIRE_BETTER_PRICE
  null: number;      // smc_verdict missing/other — never counted as a pass
  /** Split of `null` (fix ON; both 0 when VERDICT_FEED_FIX=off). */
  nullNoModel: number; // never bought an SMC verdict
  nullModel: number;   // model answered, no SMC verdict returned
  cleanConfirms: number;
  cleanRejects: number;
  rejected: number;        // every REJECTED row
  rejectedNoModel: number; // REJECTED with no model bought
  approved: number;
  adjusted: number;
  aiOverride: number;
  advisoryOverride: number;
  rulesOnlyBudget: number; // rules decided, pool refused the call
  eaOnly: number;          // no AI confirmation at all
  breakoutConfirmed: number; // breakout CONFIRMED duplicate rows
  otherDecisions: number;
  htfAligned: number;
  htfNotAligned: number;
  htfNull: number;
  /** False when VERDICT_FEED_FIX=off (legacy counting, null unsplit). */
  verdictFeedFix: boolean;
}

export function emptyVerdictDistribution(fixOn = verdictFeedFixOn()): VerdictDistribution {
  return {
    total: 0, aligned: 0, opposed: 0, neutral: 0, null: 0,
    nullNoModel: 0, nullModel: 0,
    cleanConfirms: 0, cleanRejects: 0, rejected: 0, rejectedNoModel: 0,
    approved: 0, adjusted: 0, aiOverride: 0, advisoryOverride: 0,
    rulesOnlyBudget: 0, eaOnly: 0, breakoutConfirmed: 0, otherDecisions: 0,
    htfAligned: 0, htfNotAligned: 0, htfNull: 0,
    verdictFeedFix: fixOn,
  };
}

// Gate stamps: verdicts synthesized without buying a model call.
const NO_MODEL_MODELS = new Set(['ai-gray-zone-gate', 'ai-budget-gate', 'breakout-engine']);
const NO_MODEL_PROVIDERS = new Set(['gray-zone', 'budget']);

/**
 * Reasoning-text markers of the no-purchase returns. Exported as SQL LIKE
 * patterns so the grouped query in watchdog-split.ts and this pure
 * classifier can never drift apart. Anchored where the writer stores the
 * return's reasoning verbatim at the start of reasoning_text.
 */
export const NO_MODEL_REASONING_PATTERNS: string[] = [
  'AI call skipped by the gray-zone gate%',        // gray-zone decisive-reject
  '%daily AI budget reached%',                     // budget gate verdict
  '[Breakout Engine%',                             // engine-only / gray-zone breakout
  '%without spending an AI call%',                 // below-min-grade block
  '%PROP FIRM NEWS BLOCK%',                        // prop news block, no call
  '%PROP FIRM DAILY LIMIT%',                       // prop daily-limit block, no call
  '%No OpenRouter API key configured%',            // no key
  '%API key configured. Add your key%',            // no key (other providers)
  '%no OpenAI key is available%',                  // text-only model, no vision key
  'Invalid API key%',                              // provider error return
  'AI rate limit or quota exceeded%',              // provider error return
  'Model not available%',                          // provider error return
  'Network error reaching AI provider%',           // provider error return
  'AI returned an unparseable response%',          // provider error return
  'AI error:%',                                    // provider error return
  'Breakout engine error:%',                       // breakout error return
];

/** JS mirror of the LIKE patterns above (for row-level classification). */
export function reasoningSaysNoModel(reasoning: string | null | undefined): boolean {
  const r = String(reasoning ?? '');
  if (!r) return false;
  return NO_MODEL_REASONING_PATTERNS.some((p) => {
    const core = p.replace(/^%/, '').replace(/%$/, '');
    if (p.startsWith('%') && p.endsWith('%')) return r.includes(core);
    if (p.endsWith('%')) return r.startsWith(core);
    return r === core;
  });
}

/** True when the row's verdict never bought a model call. */
export function isNoModelRow(row: VerdictRowLike): boolean {
  const decision = String(row.aiDecision ?? '').toUpperCase();
  if (decision === 'EA_ONLY' || decision === 'RULES_ONLY_BUDGET') return true;
  if (NO_MODEL_MODELS.has(String(row.modelUsed ?? '').toLowerCase())) return true;
  if (NO_MODEL_PROVIDERS.has(String(row.providerUsed ?? '').toLowerCase())) return true;
  const source = String(row.tradeSource ?? '').toLowerCase();
  if (source === 'ea_only' || source === 'breakout') return true;
  if (row.reasoningNoModel === true) return true;
  return reasoningSaysNoModel(row.reasoningText);
}

/**
 * Count grouped verdict rows (each group carries its row count `n`).
 * Pure — the SQL layer groups, this decides what the groups mean.
 */
export function countVerdictGroups(
  groups: Array<VerdictRowLike & { n: number }>,
  fixOn = verdictFeedFixOn(),
): VerdictDistribution {
  const v = emptyVerdictDistribution(fixOn);
  for (const g of groups) {
    const n = Number(g.n) || 0;
    if (n <= 0) continue;
    const decision = String(g.aiDecision ?? '').toUpperCase();
    const smc = String(g.smcVerdict ?? '').toUpperCase();
    const noModel = isNoModelRow(g);

    v.total += n;
    if (smc === 'CONFIRM') v.aligned += n;
    else if (smc === 'PASS') v.opposed += n;
    else if (smc === 'REQUIRE_BETTER_PRICE') v.neutral += n;
    else {
      v.null += n;
      if (fixOn) {
        if (noModel) v.nullNoModel += n;
        else v.nullModel += n;
      }
    }

    if (g.htfAligned === true) v.htfAligned += n;
    else if (g.htfAligned === false) v.htfNotAligned += n;
    else v.htfNull += n;

    switch (decision) {
      case 'APPROVED': v.approved += n; break;
      case 'ADJUSTED': v.adjusted += n; break;
      case 'AI_OVERRIDE': v.aiOverride += n; break;
      case 'ADVISORY_OVERRIDE': v.advisoryOverride += n; break;
      case 'RULES_ONLY_BUDGET': v.rulesOnlyBudget += n; break;
      case 'EA_ONLY': v.eaOnly += n; break;
      case 'CONFIRMED':
      case 'CONFIRM': v.breakoutConfirmed += n; break;
      case 'REJECTED':
      case 'REJECT':
        v.rejected += n;
        if (noModel) v.rejectedNoModel += n;
        break;
      default: v.otherDecisions += n; break;
    }

    if (fixOn) {
      // Clean confirm: the model itself approved (plain or adjusted),
      // a model was bought, and the SMC PASS veto did not fire.
      if ((decision === 'APPROVED' || decision === 'ADJUSTED') && !noModel && smc !== 'PASS') {
        v.cleanConfirms += n;
      }
      // Clean reject: the model was asked and the answer was no.
      if ((decision === 'REJECTED' || decision === 'REJECT') && !noModel) {
        v.cleanRejects += n;
      }
    } else {
      // Legacy counting, byte-for-byte the pre-fix definitions.
      if ((decision === 'CONFIRMED' || decision === 'CONFIRM') && smc !== 'PASS') {
        v.cleanConfirms += n;
      }
      if (decision === 'REJECTED' || decision === 'REJECT') {
        v.cleanRejects += n;
      }
    }
  }
  return v;
}

/** Row-level convenience wrapper over countVerdictGroups. */
export function countVerdictRows(
  rows: VerdictRowLike[],
  fixOn = verdictFeedFixOn(),
): VerdictDistribution {
  return countVerdictGroups(rows.map((r) => ({ ...r, n: 1 })), fixOn);
}

/**
 * HTF alignment stamp, exactly the approved writer's existing arithmetic:
 * every fetched HTF timeframe's last candle direction must match the
 * signal; a timeframe with <2 candles does not vote against; no HTF
 * levels fetched → honest null (never fabricated).
 */
export function htfAlignedFor(
  htfLevels: Array<{ candles?: Array<{ c: number }> }> | null | undefined,
  signal: string,
): boolean | null {
  if (!htfLevels || htfLevels.length === 0) return null;
  return htfLevels.every((tf) => {
    if (!tf.candles || tf.candles.length < 2) return true;
    const last = tf.candles[0].c;
    const prev = tf.candles[1].c;
    const htfDir = last > prev ? 'BUY' : 'SELL';
    return htfDir === signal;
  });
}
