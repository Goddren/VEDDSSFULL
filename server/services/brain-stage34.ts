// ─────────────────────────────────────────────────────────────────────────────
// BRAIN STAGES 3-4 — LIVE SWITCH + MARKETPLACE LISTING (Dec 13, 2026,
// Chris's "Ready"). Stages 1-2 (self-teaching + mastery + gamified
// monitor) live in brain-self-teaching.ts; this module is the two owner
// taps at the end of the road:
//
//   Stage 3 — POST /api/brain-monitor/live-switch: a MASTERED strategy
//   goes live ONLY on the owner's explicit tap (confirm:true required
//   for ON; mastery re-verified fresh at flip time, refused 422 with
//   the gaps when the bar is not met). Wiring goes through the EXISTING
//   lane paths only — no new order path is built here:
//     • kalshi_perp → setKalshiPerpArmed(true) (shadow-live-toggles.ts).
//       Arming is intent; kalshi-perp-live.ts re-verifies arm + bar +
//       margin every cycle before any order. Margin/readiness state is
//       reported back as blockers, never assumed.
//     • crypto → flipCryptoLiveToggle(true) for strategies in
//       CRYPTO_LIVE_STRATEGIES (its own go-live bar must ALSO pass — a
//       refusal there refuses here). Strategies outside that list get
//       an intent flag + an honest blocker. The engine auto switches
//       (enable_auto_execution / defi_auto_trade_enabled) are READ and
//       reported, NEVER flipped here — they stay OFF per Chris's order
//       until he flips them himself in engine settings.
//     • sol / fx → per-strategy live gates (sol-fx-live-gates.ts,
//       Dec 13): the flag this tap sets is consulted inside the
//       existing Sol live-signal path and the FX processDecision live
//       path (after the paper intercept). Default OFF for every
//       strategy; entry also re-checks mastery at consult time.
//       Engine-level switches (Sol Live Trade / wallet, MT5
//       connection + fresh balance) are READ and reported as
//       blockers, never flipped here.
//   OFF is instant and unconditional on every lane (kill switch
//   included): kalshi disarm / crypto flip off / intent flag off.
//   Kill switch BRAIN_LIVE_SWITCH=off refuses ON only.
//
//   Stage 4 — POST /api/brain-monitor/list-strategy: a mastered
//   strategy with a complete record (game.listingReady, re-verified
//   fresh) can be listed in the Brain Marketplace on a SEPARATE owner
//   tap. The listing is a frozen strategy_mastery snapshot (the real
//   record, stage history, lessons/checklist) in brain_data_listings
//   with source_category = the lane. Buyers get the frozen record +
//   lessons — NOT a deployable copy and NOT trade rows merged into
//   their brain (the purchase/subscribe grant branch in routes.ts
//   returns the record and imports nothing). No profit promise
//   anywhere in the copy; risk disclaimer rides along.
//
// Every attempt — applied, refused, or intent-only — is audited to
// brain_stage_audit. Flags live in brain_strategy_stage_flags.
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';
import {
  BRAIN_LANES, computeGameProgress, laneMastery,
  type BrainLane, type MasteryScore,
} from './brain-self-teaching';
import { clampPrice } from './brain-marketplace';

export const brainLiveSwitchOn = () => process.env.BRAIN_LIVE_SWITCH !== 'off';
export const isBrainLane = (v: any): v is BrainLane =>
  typeof v === 'string' && (BRAIN_LANES as string[]).includes(v);

export const STRATEGY_MASTERY_KIND = 'strategy_mastery';
export const LISTING_DISCLAIMER =
  'Past shadow performance does not guarantee future results. This is a frozen record of practice (shadow) trades, not a promise of profit. Trading involves risk of loss — only risk what you can afford to lose.';

// ── pure gates (pinned in scripts/check-brain-stage34.ts) ───────────────────
export interface GateVerdict {
  ok: boolean; status: number; error?: string;
  gaps: string[]; checklist: string[];
}

/**
 * The tap-only live gate. OFF always passes (kill switch included).
 * ON needs confirm:true (the owner's explicit tap — a bare request is
 * refused), the kill switch clear, and a FRESH mastered record.
 */
export function liveSwitchGate(input: {
  on: boolean; confirm?: boolean; killSwitchOff: boolean;
  mastery: MasteryScore | null;
  /** Forward-validation verdict (experiment-registry.ts, Dec 20).
   *  Null/absent = registry off, old mastery-only gate. Present and
   *  not proven = screen pass only, live stays locked. */
  forward?: { proven: boolean; label: string } | null;
}): GateVerdict {
  if (!input.on) return { ok: true, status: 200, gaps: [], checklist: [] };
  if (input.confirm !== true) {
    return {
      ok: false, status: 400, gaps: [], checklist: [],
      error: 'Going live needs your explicit confirm tap (confirm: true). Nothing was flipped.',
    };
  }
  if (input.killSwitchOff) {
    return {
      ok: false, status: 403, gaps: [], checklist: [],
      error: 'The live switch is switched off right now (BRAIN_LIVE_SWITCH=off). Nothing was flipped.',
    };
  }
  const m = input.mastery;
  if (!m || m.stage !== 'mastered') {
    const gaps = m?.gaps?.length ? m.gaps : ['no closed shadow record for this strategy yet'];
    return {
      ok: false, status: 422, gaps, checklist: m?.game.needed ?? [],
      error: `Not mastered yet — the live switch stays locked: ${gaps.join(' · ')}.`,
    };
  }
  if (input.forward && !input.forward.proven) {
    return {
      ok: false, status: 422,
      gaps: [`forward validation not proven yet — ${input.forward.label}`],
      checklist: ['forward closes after the freeze clear the pre-registered bar (screen pass alone can be one-regime noise)'],
      error: `Screen pass, not proven yet — the live switch stays locked: ${input.forward.label}.`,
    };
  }
  return { ok: true, status: 200, gaps: [], checklist: [] };
}

/** The listing gate: mastered AND a complete 4-week record AND
 *  forward-proven when the experiment registry is on. */
export function listingGate(input: {
  mastery: MasteryScore | null;
  forward?: { proven: boolean; label: string } | null;
}): GateVerdict {
  const m = input.mastery;
  if (!m || m.stage !== 'mastered' || !m.game.listingReady) {
    const gaps = [
      ...(m?.gaps ?? ['no closed shadow record for this strategy yet']),
      ...(m && m.stage === 'mastered' && !m.game.recordComplete
        ? ['record not complete yet — listing needs a full 4-week window'] : []),
    ];
    return {
      ok: false, status: 422, gaps, checklist: m?.game.sellNeeded ?? [],
      error: `Not listable yet: ${gaps.join(' · ')}.`,
    };
  }
  if (input.forward && !input.forward.proven) {
    return {
      ok: false, status: 422,
      gaps: [`forward validation not proven yet — ${input.forward.label}`],
      checklist: ['forward closes after the freeze clear the pre-registered bar before this record is sold as proven'],
      error: `Screen pass, not proven yet — listing stays locked: ${input.forward.label}.`,
    };
  }
  return { ok: true, status: 200, gaps: [], checklist: [] };
}

// ── stage flags ─────────────────────────────────────────────────────────────
export interface StageFlag {
  lane: BrainLane; strategy: string;
  liveEnabled: boolean; liveSince: string | null;
  listingId: number | null; listedAt: string | null;
  updatedAt: string | null;
}

let _ensured: Promise<void> | null = null;
export function ensureStage34Tables(): Promise<void> {
  if (!_ensured) {
    _ensured = (async () => {
      await pool.query(`CREATE TABLE IF NOT EXISTS brain_strategy_stage_flags (
        user_id int NOT NULL, lane text NOT NULL, strategy text NOT NULL,
        live_enabled boolean NOT NULL DEFAULT false, live_since timestamptz,
        listing_id int, listed_at timestamptz,
        updated_at timestamptz NOT NULL DEFAULT now(),
        PRIMARY KEY (user_id, lane, strategy))`);
      await pool.query(`CREATE TABLE IF NOT EXISTS brain_stage_audit (
        id serial PRIMARY KEY, user_id int NOT NULL, lane text NOT NULL,
        strategy text NOT NULL, action text NOT NULL, ok boolean NOT NULL,
        detail jsonb, created_at timestamptz NOT NULL DEFAULT now())`);
      await pool.query(`CREATE INDEX IF NOT EXISTS brain_stage_audit_user
        ON brain_stage_audit (user_id, lane, strategy, created_at)`);
    })().catch((e) => { _ensured = null; throw e; });
  }
  return _ensured;
}

const flagFromRow = (r: any): StageFlag => ({
  lane: String(r.lane) as BrainLane, strategy: String(r.strategy),
  liveEnabled: r.live_enabled === true,
  liveSince: r.live_since ? new Date(r.live_since).toISOString() : null,
  listingId: r.listing_id == null ? null : Number(r.listing_id),
  listedAt: r.listed_at ? new Date(r.listed_at).toISOString() : null,
  updatedAt: r.updated_at ? new Date(r.updated_at).toISOString() : null,
});

/** All stage flags for a user (monitor merge). Fail-soft: unreadable
 *  flags mean no strategy claims live/listed — never a guess. */
export async function listStageFlags(userId: number): Promise<StageFlag[]> {
  try {
    await ensureStage34Tables();
    const { rows } = await pool.query(
      `SELECT lane, strategy, live_enabled, live_since, listing_id, listed_at, updated_at
         FROM brain_strategy_stage_flags WHERE user_id=$1`, [userId]);
    return rows.map(flagFromRow);
  } catch { return []; }
}

async function getStageFlag(userId: number, lane: BrainLane, strategy: string): Promise<StageFlag | null> {
  await ensureStage34Tables();
  const { rows } = await pool.query(
    `SELECT lane, strategy, live_enabled, live_since, listing_id, listed_at, updated_at
       FROM brain_strategy_stage_flags WHERE user_id=$1 AND lane=$2 AND strategy=$3`,
    [userId, lane, strategy]);
  return rows[0] ? flagFromRow(rows[0]) : null;
}

async function upsertStageFlag(
  userId: number, lane: BrainLane, strategy: string,
  patch: { liveEnabled?: boolean; listingId?: number | null },
): Promise<StageFlag> {
  await ensureStage34Tables();
  const cur = await getStageFlag(userId, lane, strategy);
  const liveEnabled = patch.liveEnabled ?? cur?.liveEnabled ?? false;
  const listingId = patch.listingId !== undefined ? patch.listingId : cur?.listingId ?? null;
  const { rows } = await pool.query(
    `INSERT INTO brain_strategy_stage_flags
       (user_id, lane, strategy, live_enabled, live_since, listing_id, listed_at, updated_at)
     VALUES ($1,$2,$3,$4::boolean, CASE WHEN $4::boolean THEN now() ELSE NULL END,
             $5::int, CASE WHEN $5::int IS NOT NULL THEN now() ELSE NULL END, now())
     ON CONFLICT (user_id, lane, strategy) DO UPDATE SET
       live_enabled = EXCLUDED.live_enabled,
       live_since = CASE WHEN EXCLUDED.live_enabled AND NOT brain_strategy_stage_flags.live_enabled
                         THEN now()
                         WHEN EXCLUDED.live_enabled THEN brain_strategy_stage_flags.live_since
                         ELSE NULL END,
       listing_id = EXCLUDED.listing_id,
       listed_at = CASE WHEN EXCLUDED.listing_id IS NOT NULL
                          AND brain_strategy_stage_flags.listing_id IS DISTINCT FROM EXCLUDED.listing_id
                        THEN now()
                        WHEN EXCLUDED.listing_id IS NOT NULL THEN brain_strategy_stage_flags.listed_at
                        ELSE NULL END,
       updated_at = now()
     RETURNING lane, strategy, live_enabled, live_since, listing_id, listed_at, updated_at`,
    [userId, lane, strategy, liveEnabled, listingId]);
  return flagFromRow(rows[0]);
}

async function auditStage(row: {
  userId: number; lane: string; strategy: string; action: string;
  ok: boolean; detail: Record<string, any>;
}): Promise<void> {
  try {
    await ensureStage34Tables();
    await pool.query(
      `INSERT INTO brain_stage_audit (user_id, lane, strategy, action, ok, detail)
       VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
      [row.userId, row.lane, row.strategy, row.action, row.ok, JSON.stringify(row.detail)]);
  } catch (e: any) {
    console.error('[brain-stage34] audit write failed (non-fatal):', e?.message ?? e);
  }
}

export interface StageHistoryEntry { action: string; ok: boolean; at: string }
export async function stageHistory(userId: number, lane: BrainLane, strategy: string): Promise<StageHistoryEntry[]> {
  try {
    await ensureStage34Tables();
    const { rows } = await pool.query(
      `SELECT action, ok, created_at FROM brain_stage_audit
        WHERE user_id=$1 AND lane=$2 AND strategy=$3 ORDER BY created_at ASC LIMIT 100`,
      [userId, lane, strategy]);
    return rows.map((r: any) => ({
      action: String(r.action), ok: r.ok === true,
      at: new Date(r.created_at).toISOString(),
    }));
  } catch { return []; }
}

// ── monitor merge (pure) ────────────────────────────────────────────────────
/**
 * Fold a stage flag into a mastery score's game layer: real live/listed
 * stage, sellPct 100 when listed, honest next-step lines. Pure — the
 * monitor report and the check script share this exact math.
 */
export function applyStageFlag(m: MasteryScore, flag: StageFlag | null): MasteryScore {
  if (!flag || (!flag.liveEnabled && flag.listingId == null)) {
    return { ...m, stageFlag: flag };
  }
  const live = flag.liveEnabled;
  const listed = flag.listingId != null;
  const game = computeGameProgress({
    stage: m.stage, trades: m.trades, avgR: m.avgR, winRate: m.winRate,
    losingWeeks: m.losingWeeks, maxDrawdownPct: m.maxDrawdownPct,
    firstClosedAtMs: m.firstClosedAtMs, lastClosedAtMs: m.lastClosedAtMs,
    live, listed,
  });
  return { ...m, game, stageFlag: flag };
}

// ── stage 3: the live switch ────────────────────────────────────────────────
export interface LiveSwitchResult {
  ok: boolean; status: number; error?: string;
  lane: BrainLane; strategy: string; on: boolean;
  /** True when the flag records intent only — no lane path trades it. */
  intentOnly: boolean;
  blockers: string[]; gaps: string[]; checklist: string[];
  flag: StageFlag | null;
}

export const SOL_GATE_NOTE =
  'armed on the Sol per-strategy live gate — live entries for this strategy now pass the gate (mastery re-checked at entry); sizing, confluence and brain gates unchanged, kill switch on this card stops it instantly';
export const FX_GATE_NOTE =
  'armed on the FX per-strategy live gate — live entries for this strategy now pass the gate inside the MT5/TradeLocker/DXtrade signal path (mastery re-checked at entry; paper mode still intercepts everything while it is on); kill switch on this card stops it instantly';
export const CRYPTO_AUTO_OFF_BLOCKER =
  "auto execution switches are OFF (your order) — strategy armed, engine won't execute until you flip them in engine settings";

/** Read (never write) the crypto engine auto switches. Unreadable =
 *  reported as unknown, treated as off for the blocker wording. */
export async function cryptoAutoSwitches(userId: number): Promise<{
  enableAutoExecution: boolean | null; defiAutoTradeEnabled: boolean | null;
}> {
  try {
    const { rows } = await pool.query(
      `SELECT enable_auto_execution, defi_auto_trade_enabled
         FROM cryptocom_engine_configs WHERE user_id=$1`, [userId]);
    if (!rows[0]) return { enableAutoExecution: null, defiAutoTradeEnabled: null };
    return {
      enableAutoExecution: rows[0].enable_auto_execution === true,
      defiAutoTradeEnabled: rows[0].defi_auto_trade_enabled === true,
    };
  } catch { return { enableAutoExecution: null, defiAutoTradeEnabled: null }; }
}

export async function setLiveSwitch(input: {
  userId: number; lane: BrainLane; strategy: string; on: boolean; confirm?: boolean;
}): Promise<LiveSwitchResult> {
  const { userId, lane, strategy, on } = input;
  const base: LiveSwitchResult = {
    ok: false, status: 500, lane, strategy, on,
    intentOnly: false, blockers: [], gaps: [], checklist: [], flag: null,
  };
  const toggles = await import('./shadow-live-toggles');

  // OFF — instant, unconditional, every lane, kill switch included.
  if (!on) {
    const blockers: string[] = [];
    try {
      if (lane === 'kalshi_perp') await toggles.setKalshiPerpArmed(userId, strategy, false);
      if (lane === 'crypto' && (toggles.CRYPTO_LIVE_STRATEGIES as readonly string[]).includes(strategy)) {
        await toggles.flipCryptoLiveToggle(userId, strategy, false);
      }
    } catch (e: any) {
      blockers.push(`lane disarm reported an error (${e?.message ?? e}) — the stage flag is off; double-check the lane panel`);
    }
    const flag = await upsertStageFlag(userId, lane, strategy, { liveEnabled: false });
    await auditStage({ userId, lane, strategy, action: 'live_off', ok: true, detail: { blockers } });
    return { ...base, ok: true, status: 200, blockers, flag };
  }

  // ON — fresh mastery, explicit confirm, kill switch clear.
  const mastery = (await laneMastery(lane, userId).catch(() => [] as MasteryScore[]))
    .find((m) => m.strategy === strategy) ?? null;
  // Forward proof, synced fresh at tap time (registry off = null =
  // old mastery-only gate; registry on + unreadable = fail closed).
  const forward = mastery?.stage === 'mastered'
    ? await import('./experiment-registry')
      .then((r) => r.forwardProofFor(userId, lane, strategy))
      .catch(() => ({ proven: false, label: 'forward proof could not be read — promotion stays locked until it answers' }))
    : null;
  const gate = liveSwitchGate({
    on, confirm: input.confirm, killSwitchOff: !brainLiveSwitchOn(), mastery, forward,
  });
  if (!gate.ok) {
    await auditStage({
      userId, lane, strategy, action: 'live_on', ok: false,
      detail: { status: gate.status, error: gate.error, gaps: gate.gaps },
    });
    return { ...base, status: gate.status, error: gate.error, gaps: gate.gaps, checklist: gate.checklist };
  }

  const blockers: string[] = [];
  let intentOnly = false;

  if (lane === 'kalshi_perp') {
    const armed = await toggles.setKalshiPerpArmed(userId, strategy, true);
    if (!armed.ok) {
      await auditStage({ userId, lane, strategy, action: 'live_on', ok: false, detail: { error: armed.error } });
      return { ...base, status: armed.status ?? 500, error: armed.error };
    }
    const readiness = await toggles.getKalshiPerpReadiness(userId);
    if (!readiness.livePathBuilt) {
      blockers.push('the Kalshi live lane report could not be read — armed, but live trading is unproven until that lane answers');
    }
    if (readiness.marginStatus === 'disabled') {
      blockers.push('Kalshi margin is DISABLED on the account — the live lane will not place orders until margin is enabled');
    } else if (readiness.marginStatus === 'unknown') {
      blockers.push('Kalshi margin status is unknown (no answer from Kalshi) — the live lane re-checks margin every cycle and will not trade without it');
    }
    blockers.push('armed through the existing Kalshi live lane, which re-verifies the bar + margin every cycle before any order');
  } else if (lane === 'crypto') {
    if ((toggles.CRYPTO_LIVE_STRATEGIES as readonly string[]).includes(strategy)) {
      const flipped = await toggles.flipCryptoLiveToggle(userId, strategy, true);
      if (!flipped.ok) {
        // The crypto lane's own bar is part of the deal — its refusal
        // refuses here too, and no flag claims live.
        await auditStage({
          userId, lane, strategy, action: 'live_on', ok: false,
          detail: { error: flipped.error, missing: flipped.missing ?? [] },
        });
        return {
          ...base, status: flipped.status ?? 422, error: flipped.error,
          gaps: flipped.missing ?? [], checklist: flipped.missing ?? [],
        };
      }
    } else {
      intentOnly = true;
      blockers.push(`"${strategy}" is not a strategy that can trade on the DeFi hot wallet — intent recorded only, nothing will execute from this switch`);
    }
    const auto = await cryptoAutoSwitches(userId);
    if (auto.enableAutoExecution !== true || auto.defiAutoTradeEnabled !== true) {
      blockers.push(CRYPTO_AUTO_OFF_BLOCKER);
    }
  } else if (lane === 'polymarket') {
    blockers.push('armed on the Polymarket live gate — live CLOB/US orders for this strategy require this flag (mastery re-checked at tap); paper stays default, kill switch on this card stops it instantly. Venue choice is yours: Kalshi or Polymarket.');
  } else if (lane === 'sol') {
    // Real gate (sol-fx-live-gates.ts): the flag set below is consulted
    // inside the Sol live-signal path. Engine switches read-only here.
    const { getSolReadiness, solFxLiveGatesOn } = await import('./sol-fx-live-gates');
    if (!solFxLiveGatesOn()) {
      blockers.push('per-strategy live gates are bypassed right now (BRAIN_SOL_FX_LIVE_GATES=off) — Sol live entries run on the existing engine switches until that is unset');
    }
    blockers.push(SOL_GATE_NOTE);
    blockers.push(...(await getSolReadiness(userId)).blockers);
  } else {
    // Real gate (sol-fx-live-gates.ts): consulted in processDecision
    // after the paper intercept, before MT5/TL/DX fan-out.
    const { getFxReadiness, solFxLiveGatesOn } = await import('./sol-fx-live-gates');
    if (!solFxLiveGatesOn()) {
      blockers.push('per-strategy live gates are bypassed right now (BRAIN_SOL_FX_LIVE_GATES=off) — FX live entries run on the existing engine switches until that is unset');
    }
    if (strategy.startsWith('prop_confirm') || strategy.startsWith('fx_')) {
      intentOnly = true;
      blockers.push(`"${strategy}" is a shadow-book record key — no live FX decision carries it yet, so this records intent only and arms nothing until that strategy is wired to a live decision key`);
    } else {
      blockers.push(FX_GATE_NOTE);
    }
    blockers.push(...getFxReadiness(userId).blockers);
  }

  const flag = await upsertStageFlag(userId, lane, strategy, { liveEnabled: true });
  await auditStage({
    userId, lane, strategy, action: 'live_on', ok: true,
    detail: { intentOnly, blockers, trades: mastery?.trades, avgR: mastery?.avgR, winRate: mastery?.winRate },
  });
  return { ...base, ok: true, status: 200, intentOnly, blockers, flag };
}

// ── stage 4: the Marketplace listing ────────────────────────────────────────
export interface StrategyListingSnapshot {
  kind: typeof STRATEGY_MASTERY_KIND;
  lane: BrainLane; strategy: string;
  record: {
    trades: number; avgR: number | null; winRate: number | null;
    maxDrawdownPct: number | null; losingWeeks: number;
    firstClosedAt: string | null; lastClosedAt: string | null;
  };
  stageHistory: StageHistoryEntry[];
  lessons: { gaps: string[]; checklist: string[]; sellChecklist: string[] };
  /** Forward-validation verdict at listing time (Dec 20). Null =
   *  registry was off; the record is screen-pass only, said plain. */
  proof: { proven: boolean; label: string } | null;
  disclaimer: string;
  frozenAt: string;
}

/** Pure snapshot builder — the frozen record is exactly the mastery
 *  record the gate verified, nothing dressed up. */
export function buildStrategyListingSnapshot(input: {
  lane: BrainLane; mastery: MasteryScore;
  stageHistory: StageHistoryEntry[]; nowMs?: number;
  proof?: { proven: boolean; label: string } | null;
}): StrategyListingSnapshot {
  const m = input.mastery;
  const iso = (ms: number | null) => (ms == null ? null : new Date(ms).toISOString());
  return {
    kind: STRATEGY_MASTERY_KIND,
    lane: input.lane, strategy: m.strategy,
    record: {
      trades: m.trades, avgR: m.avgR, winRate: m.winRate,
      maxDrawdownPct: m.maxDrawdownPct, losingWeeks: m.losingWeeks,
      firstClosedAt: iso(m.firstClosedAtMs), lastClosedAt: iso(m.lastClosedAtMs),
    },
    stageHistory: input.stageHistory,
    lessons: { gaps: m.gaps, checklist: m.game.needed, sellChecklist: m.game.sellNeeded },
    proof: input.proof ?? null,
    disclaimer: LISTING_DISCLAIMER,
    frozenAt: new Date(input.nowMs ?? Date.now()).toISOString(),
  };
}

export const isStrategyMasterySnapshot = (snap: any): snap is StrategyListingSnapshot =>
  !!snap && typeof snap === 'object' && !Array.isArray(snap) && snap.kind === STRATEGY_MASTERY_KIND;

/** Marketplace proof block for browse/my-listings/my-purchases. */
export function strategyMasteryProof(snap: any): Record<string, any> | null {
  if (!isStrategyMasterySnapshot(snap)) return null;
  return {
    kind: STRATEGY_MASTERY_KIND, proofType: 'shadow',
    lane: snap.lane, strategy: snap.strategy,
    tradeCount: snap.record?.trades ?? 0,
    winRate: snap.record?.winRate ?? null,
    avgR: snap.record?.avgR ?? null,
    maxDrawdownPct: snap.record?.maxDrawdownPct ?? null,
    losingWeeks: snap.record?.losingWeeks ?? null,
    firstClosedAt: snap.record?.firstClosedAt ?? null,
    lastClosedAt: snap.record?.lastClosedAt ?? null,
    frozenAt: snap.frozenAt ?? null,
  };
}

const LANE_LABEL: Record<BrainLane, string> = {
  kalshi_perp: 'Kalshi perps', sol: 'Sol', crypto: 'Crypto', fx: 'FX', polymarket: 'Polymarket',
};

export function strategyListingTitle(lane: BrainLane, strategy: string): string {
  return `${strategy} — mastered ${LANE_LABEL[lane]} strategy record`;
}

export function strategyListingDescription(lane: BrainLane, m: MasteryScore): string {
  const wr = m.winRate == null ? '—' : `${Math.round(m.winRate * 100)}%`;
  const avg = m.avgR == null ? '—' : `${m.avgR >= 0 ? '+' : ''}${m.avgR.toFixed(2)}R`;
  return [
    `Frozen mastery record for the "${m.strategy}" strategy on the ${LANE_LABEL[lane]} lane, proven in shadow (practice) trading:`,
    `${m.trades} closed shadow trades · avg ${avg} · ${wr} wins · max drawdown ${m.maxDrawdownPct ?? '—'}% · ${m.losingWeeks} losing week(s) in the last 4.`,
    'It cleared the mastery bar (50+ trades, +0.2R avg, 40%+ wins, no losing week in the last 4, drawdown under 10%) over a full 4-week record.',
    'What you get: the frozen record, its stage history, and the lessons/checklist snapshot. This does NOT give you a deployable copy of the strategy, does not merge trades into your brain, and does not place trades for you.',
    LISTING_DISCLAIMER,
  ].join(' ');
}

export interface ListStrategyResult {
  ok: boolean; status: number; error?: string;
  gaps: string[]; checklist: string[];
  listing: Record<string, any> | null; flag: StageFlag | null;
}

export async function listStrategy(input: {
  userId: number; lane: BrainLane; strategy: string;
  priceVedd?: number; priceVeddMonthly?: number | null; title?: string;
}): Promise<ListStrategyResult> {
  const { userId, lane, strategy } = input;
  const base: ListStrategyResult = {
    ok: false, status: 500, gaps: [], checklist: [], listing: null, flag: null,
  };
  const mastery = (await laneMastery(lane, userId).catch(() => [] as MasteryScore[]))
    .find((m) => m.strategy === strategy) ?? null;
  const forward = mastery?.stage === 'mastered'
    ? await import('./experiment-registry')
      .then((r) => r.forwardProofFor(userId, lane, strategy))
      .catch(() => ({ proven: false, label: 'forward proof could not be read — listing stays locked until it answers' }))
    : null;
  const gate = listingGate({ mastery, forward });
  if (!gate.ok || !mastery) {
    await auditStage({
      userId, lane, strategy, action: 'list', ok: false,
      detail: { status: gate.status, error: gate.error, gaps: gate.gaps },
    });
    return { ...base, status: gate.status, error: gate.error, gaps: gate.gaps, checklist: gate.checklist };
  }

  const { storage } = await import('../storage');
  const prior = await getStageFlag(userId, lane, strategy);

  const history = await stageHistory(userId, lane, strategy);
  const snapshot = buildStrategyListingSnapshot({ lane, mastery, stageHistory: history, proof: forward });
  const price = clampPrice(input.priceVedd ?? 100);
  const monthly = input.priceVeddMonthly != null && Number(input.priceVeddMonthly) > 0
    ? clampPrice(Number(input.priceVeddMonthly)) : null;
  const firstMs = mastery.firstClosedAtMs ?? Date.now();
  const lastMs = mastery.lastClosedAtMs ?? Date.now();
  const listing = await storage.createBrainListing({
    sellerId: userId,
    sourceCategory: lane as any,
    symbolFilter: null,
    includesManualTrades: false,
    title: (input.title?.trim() || strategyListingTitle(lane, strategy)).slice(0, 200),
    description: strategyListingDescription(lane, mastery),
    priceVedd: price,
    priceVeddMonthly: monthly,
    suggestedPriceVedd: price,
    snapshotData: snapshot as any,
    tradeCount: mastery.trades,
    // One strategy is what is being sold — pair scope is not tracked
    // per strategy record, so this stays an honest 1, not a guess.
    distinctPairs: 1,
    ageDays: Math.max(0, Math.round((lastMs - firstMs) / 86_400_000)),
    winRate: mastery.winRate,
    oldestTradeAt: new Date(firstMs),
    newestTradeAt: new Date(lastMs),
  } as any);

  // Re-listing replaces the prior active listing with this fresh
  // frozen snapshot — old one retired only after the new one exists,
  // so a failed create never leaves the strategy unlisted.
  if (prior?.listingId != null && prior.listingId !== listing.id) {
    const old = await storage.getBrainListing(prior.listingId).catch(() => undefined);
    if (old && old.sellerId === userId && old.isActive) {
      await storage.deactivateBrainListing(old.id);
    }
  }
  const flag = await upsertStageFlag(userId, lane, strategy, { listingId: listing.id });
  await auditStage({
    userId, lane, strategy, action: 'list', ok: true,
    detail: { listingId: listing.id, priceVedd: price, priceVeddMonthly: monthly, trades: mastery.trades },
  });
  const { snapshotData: _omit, ...safe } = listing as any;
  return {
    ...base, ok: true, status: 201, flag,
    listing: { ...safe, marketplaceProof: strategyMasteryProof(snapshot) },
  };
}

export async function unlistStrategy(input: {
  userId: number; lane: BrainLane; strategy: string;
}): Promise<{ ok: boolean; status: number; error?: string; flag: StageFlag | null }> {
  const { userId, lane, strategy } = input;
  const flag = await getStageFlag(userId, lane, strategy);
  if (!flag || flag.listingId == null) {
    await auditStage({ userId, lane, strategy, action: 'unlist', ok: false, detail: { error: 'not listed' } });
    return { ok: false, status: 404, error: 'This strategy is not listed.', flag };
  }
  const { storage } = await import('../storage');
  const listing = await storage.getBrainListing(flag.listingId).catch(() => undefined);
  if (listing && listing.sellerId === userId && listing.isActive) {
    await storage.deactivateBrainListing(listing.id);
  }
  const cleared = await upsertStageFlag(userId, lane, strategy, { listingId: null });
  await auditStage({ userId, lane, strategy, action: 'unlist', ok: true, detail: { listingId: flag.listingId } });
  return { ok: true, status: 200, flag: cleared };
}
