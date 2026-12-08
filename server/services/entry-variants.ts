// ─────────────────────────────────────────────────────────────────────────────
// ENTRY VARIANTS (2026-12-08, approved spec Dec 4, 2026:
// goals/.../files/ENTRY-VARIANTS-SPEC.md).
//
// The Win-Side Brain teaches the brain how to MANAGE trades (recipes) and
// which setups look good (FAVOR, grades) — but every entry still comes
// from the strategy's one original trigger, written once and never varied.
// This build gives each strategy a small family of ENTRY VARIANTS —
// different ways of taking the same strategy's trade — races them in
// shadow on the same market, and proposes the winner to Chris.
//
// A variant is the parent strategy with ENTRY KNOBS set differently, and
// ONLY through the typed knob schema below — no free-form code, nothing
// the shadow engine can't run deterministically:
//
//   trigger_style   as_is · pullback · breakout_confirm · retest
//   confirm_bars    0 · 1 · 2            (extra confirming candles)
//   min_strength    1.0× · 1.25× · 1.5×  (on the strategy's own threshold)
//   context_filter  none · favor_only · htf_aligned · best_session
//   entry_delay_min 0 · 5 · 15
//
// NEVER varied: stop/target construction and exits (variant grading
// always pairs with R0 control), position sizing, every risk gate,
// blackout, and guard. A variant can only ever take FEWER or LATER
// versions of trades the parent's own gates already approved — never a
// trade the parent refused.
//
// Two classes, graded differently because honesty requires it:
//   • Class F (filter variants) — only min_strength / context_filter
//     differ. They accept/reject the parent's own signals, so they grade
//     COUNTERFACTUALLY on shared signals, exactly like recipes: no new
//     trades are opened; the variant's record is the subset of the
//     parent's closed trades it would have taken.
//   • Class T (trigger variants) — trigger_style / confirm_bars /
//     entry_delay_min differ, so entries happen at different times and
//     prices and there is no shared recorded path to grade against.
//     These run as PARALLEL SHADOW BOOKS over the same live candle
//     stream (pending-entry rows that activate on their trigger rule)
//     and grade on their own resolved trades vs the parent's over the
//     same window. A variant that differs in BOTH filter and trigger
//     knobs is Class T (it needs its own book — it cannot be graded
//     counterfactually).
//
// Starter menu (ships zero-AI; the entry-side mirror of R0–R4):
//   V0 Control      — the parent exactly as-is (the comparison baseline;
//                      the parent's own trade row IS the V0 book).
//   V1 Confirmed    — confirm_bars=1.
//   V2 Strong-only  — min_strength=1.25×.
//   V3 Pullback     — trigger_style=pullback (0.3×ATR retrace).
//   V4 Aligned      — context_filter=htf_aligned.
//
// Concurrency: at most 3 active variants per strategy (starter menu
// counts). The initial active set is V1 + V2 + V4 — one trigger variant
// and both filter variants, so both classes produce evidence from day
// one; V3 queues first and activates when a slot frees. A variant
// retires at 50 resolved trades (→ graded) or starves after 30 days
// with < 20 resolved (the panel says so — no silent zombies).
//
// Promotion: the bar IS the recipe bar (≥50 resolved, ΔR ≥ +0.15, WR
// drop ≤ 3 pts, DD no worse), computed on the paired subset for Class F
// and on same-window books for Class T. A proposal-ready variant appears
// on the brain panel; ONLY Chris's tap makes it the strategy's default
// entry (stored in runtime_state, one value per strategy, like recipe
// defaults). A default changes how the parent's own entries are taken
// (a Class F default filters parent signals; a Class T default delays
// the parent entry through the same pending machinery) — it never
// changes the parent's live promotion math: variant trades are stamped
// variant_id AND exclude_from_stats, so the parent's own stats and
// promotion counts include parent (V0) entries only. No double-counting,
// ever. Variant books run pure R0 management (no recipe default, no
// trail-brain tightening) so the entry comparison stays clean.
//
// AI proposals (study-time only): on the improvement loop's 14-day
// rhythm, ONE batched AI call per strategy may propose up to 3
// additional variants from the knob space, each with a written
// hypothesis grounded in that strategy's own numbers. A proposal that
// doesn't compile to the knob schema is discarded mechanically.
// Zero AI at trade time. (See proposeEntryVariants — the call itself
// lives in entry-variant-proposals.ts; this module owns the schema,
// validation, storage, and grading it feeds on.)
//
// Kill switches: ENTRY_VARIANTS=off (master — no variant books open, no
// proposals generated, defaults inert; parent trading untouched) and
// the win-side master WIN_SIDE_BRAIN=off covers this build too.
//
// Lane: Kalshi perps ONLY in this build (Chris's lane order).
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';
import { getRuntimeStateStrict, saveRuntimeState } from './runtime-state';
import {
  winSideBrainOn,
  RECIPE_BAR_MIN_SHARED,
  RECIPE_BAR_MIN_DELTA_R,
  RECIPE_BAR_MAX_WR_DROP,
  favorMatchFor,
  winSideBucketsOf,
  computeWinSideFavorBuckets,
  type FavorBucket,
} from './win-side-brain';

export const entryVariantsOn = (): boolean => winSideBrainOn() && process.env.ENTRY_VARIANTS !== 'off';

// ── knob schema (typed, validated — the ONLY way to express a variant) ────
export type TriggerStyle = 'as_is' | 'pullback' | 'breakout_confirm' | 'retest';
export type ContextFilter = 'none' | 'favor_only' | 'htf_aligned' | 'best_session';

export interface EntryVariantKnobs {
  trigger_style: TriggerStyle;
  confirm_bars: 0 | 1 | 2;
  min_strength: 1.0 | 1.25 | 1.5;
  context_filter: ContextFilter;
  entry_delay_min: 0 | 5 | 15;
}

export const CONTROL_KNOBS: EntryVariantKnobs = {
  trigger_style: 'as_is', confirm_bars: 0, min_strength: 1.0, context_filter: 'none', entry_delay_min: 0,
};

const TRIGGER_STYLES: TriggerStyle[] = ['as_is', 'pullback', 'breakout_confirm', 'retest'];
const CONFIRM_BARS = [0, 1, 2];
const MIN_STRENGTHS = [1.0, 1.25, 1.5];
const CONTEXT_FILTERS: ContextFilter[] = ['none', 'favor_only', 'htf_aligned', 'best_session'];
const ENTRY_DELAYS = [0, 5, 15];
const KNOB_KEYS = ['trigger_style', 'confirm_bars', 'min_strength', 'context_filter', 'entry_delay_min'] as const;

/** Strict schema check: exactly the five knobs, each in its value set. */
export function validateVariantKnobs(v: any): v is EntryVariantKnobs {
  if (v == null || typeof v !== 'object' || Array.isArray(v)) return false;
  if (Object.keys(v).length !== KNOB_KEYS.length) return false;
  for (const k of KNOB_KEYS) if (!(k in v)) return false;
  return TRIGGER_STYLES.includes(v.trigger_style)
    && CONFIRM_BARS.includes(v.confirm_bars)
    && MIN_STRENGTHS.includes(v.min_strength)
    && CONTEXT_FILTERS.includes(v.context_filter)
    && ENTRY_DELAYS.includes(v.entry_delay_min);
}

/** Parse raw (possibly AI-proposed) knobs; null = off-schema, discard mechanically. */
export function parseVariantKnobs(raw: any): EntryVariantKnobs | null {
  return validateVariantKnobs(raw) ? { ...raw } as EntryVariantKnobs : null;
}

export type VariantClass = 'F' | 'T';

/** Class F iff ONLY filter knobs differ from control; anything that
 *  moves the entry (trigger style / confirms / delay) needs its own book. */
export function variantClass(knobs: EntryVariantKnobs): VariantClass {
  return knobs.trigger_style === 'as_is' && knobs.confirm_bars === 0 && knobs.entry_delay_min === 0 ? 'F' : 'T';
}

export function knobsEqual(a: EntryVariantKnobs, b: EntryVariantKnobs): boolean {
  return KNOB_KEYS.every((k) => (a as any)[k] === (b as any)[k]);
}

/** Plain-language spelling of a variant's knobs, for the panel. */
export function describeKnobs(knobs: EntryVariantKnobs): string {
  const parts: string[] = [];
  if (knobs.trigger_style === 'pullback') parts.push('enters after a 0.3×ATR pullback');
  else if (knobs.trigger_style === 'breakout_confirm') parts.push('enters only on a close beyond the signal level');
  else if (knobs.trigger_style === 'retest') parts.push('enters on the first retest of the signal level');
  if (knobs.confirm_bars > 0) parts.push(`waits ${knobs.confirm_bars} confirming candle${knobs.confirm_bars > 1 ? 's' : ''}`);
  if (knobs.min_strength > 1.0) parts.push(`only signals ≥ ${knobs.min_strength}× strength`);
  if (knobs.context_filter === 'favor_only') parts.push('only in FAVOR buckets');
  else if (knobs.context_filter === 'htf_aligned') parts.push('only when aligned with the higher-timeframe trend');
  else if (knobs.context_filter === 'best_session') parts.push('only in the parent\u2019s best session');
  if (knobs.entry_delay_min > 0) parts.push(`waits ${knobs.entry_delay_min} min after the signal`);
  return parts.length ? parts.join('; ') : 'exactly as the parent trades';
}

// ── starter menu ───────────────────────────────────────────────────────────
export interface StarterVariant {
  id: string;
  knobs: EntryVariantKnobs;
  blurb: string;
}

export const STARTER_MENU: StarterVariant[] = [
  { id: 'V0', knobs: { ...CONTROL_KNOBS }, blurb: 'Control — the parent exactly as-is' },
  { id: 'V1', knobs: { ...CONTROL_KNOBS, confirm_bars: 1 }, blurb: 'Confirmed — waits 1 confirming candle' },
  { id: 'V2', knobs: { ...CONTROL_KNOBS, min_strength: 1.25 }, blurb: 'Strong-only — only signals ≥ 1.25× strength' },
  { id: 'V3', knobs: { ...CONTROL_KNOBS, trigger_style: 'pullback' }, blurb: 'Pullback — enters after a 0.3×ATR retrace' },
  { id: 'V4', knobs: { ...CONTROL_KNOBS, context_filter: 'htf_aligned' }, blurb: 'Aligned — only with the higher-timeframe trend' },
];

export const STARTER_VARIANT_IDS = STARTER_MENU.map((v) => v.id);

/** Concurrency cap (spec §3): at most 3 active variants per strategy. */
export const MAX_ACTIVE_VARIANTS_PER_STRATEGY = 3;

/** Initial active set: one trigger variant + both filter variants, so
 *  both classes produce evidence from day one. V3 queues first. */
export const INITIAL_ACTIVE_VARIANTS: string[] = ['V1', 'V2', 'V4'];
export const INITIAL_QUEUED_VARIANTS: string[] = ['V3'];

/** Retirement: graded at 50 resolved. Starvation: 30 days, < 20 resolved. */
export const VARIANT_RETIRE_RESOLVED = 50;
export const VARIANT_STARVE_DAYS = 30;
export const VARIANT_STARVE_MIN_RESOLVED = 20;

/** A pending trigger entry goes stale after 4h without triggering. */
export const VARIANT_PENDING_MAX_AGE_MS = 4 * 3_600_000;
/** Pullback depth: 0.3×ATR from the signal level (spec §2). */
export const PULLBACK_ATR_MULT = 0.3;

// ── variant records ────────────────────────────────────────────────────────
export type VariantSource = 'starter' | 'ai';
export type VariantStatus = 'active' | 'queued' | 'retired' | 'starved';

export interface EntryVariant {
  id: string;
  strategy: string;
  knobs: EntryVariantKnobs;
  class: VariantClass;
  source: VariantSource;
  hypothesis: string | null;
  createdAtMs: number;
}

/** Lifecycle from live counts (spec §3): retire at 50 resolved, starve
 *  after 30 days with < 20 resolved. Otherwise the variant keeps racing. */
export function variantLifecycle(resolved: number, createdAtMs: number, nowMs = Date.now()): 'racing' | 'retired' | 'starved' {
  if (resolved >= VARIANT_RETIRE_RESOLVED) return 'retired';
  if (nowMs - createdAtMs > VARIANT_STARVE_DAYS * 86_400_000 && resolved < VARIANT_STARVE_MIN_RESOLVED) return 'starved';
  return 'racing';
}

// ── storage: active sets, defaults, proposals ──────────────────────────────
const SCOPE = 'entry_variants';
const activeKey = (userId: number) => `active:${userId}`;
const defaultsKey = (userId: number) => `defaults:${userId}`;
export const proposalClockKey = (userId: number, strategy: string) => `proposed_at:${userId}:${strategy}`;

export interface ActiveSet { active: string[]; queued: string[] }

async function loadActiveSets(userId: number): Promise<Record<string, ActiveSet>> {
  try {
    const v = await getRuntimeStateStrict(SCOPE, activeKey(userId));
    if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, ActiveSet>;
  } catch { /* unreadable → defaults below */ }
  return {};
}

export async function getActiveVariants(userId: number, strategy: string): Promise<ActiveSet> {
  const sets = await loadActiveSets(userId);
  const cur = sets[strategy];
  if (cur && Array.isArray(cur.active)) {
    return { active: cur.active.slice(0, MAX_ACTIVE_VARIANTS_PER_STRATEGY), queued: Array.isArray(cur.queued) ? cur.queued : [] };
  }
  return { active: [...INITIAL_ACTIVE_VARIANTS], queued: [...INITIAL_QUEUED_VARIANTS] };
}

async function saveActiveSets(userId: number, sets: Record<string, ActiveSet>): Promise<void> {
  try { await saveRuntimeState(SCOPE, activeKey(userId), sets); } catch { /* fail-open: the lane races the default set */ }
}

/** Rotate slots: retire/starve finished variants, activate the next
 *  queued one per freed slot. Returns true when a slot changed. */
export async function rotateVariantSlots(
  userId: number,
  resolvedByVariant: (strategy: string, variantId: string) => Promise<{ resolved: number; createdAtMs: number }>,
  strategies: string[],
): Promise<boolean> {
  const sets = await loadActiveSets(userId);
  let changed = false;
  for (const strategy of strategies) {
    const cur = sets[strategy] ?? { active: [...INITIAL_ACTIVE_VARIANTS], queued: [...INITIAL_QUEUED_VARIANTS] };
    const nextActive: string[] = [];
    for (const id of cur.active) {
      let life: 'racing' | 'retired' | 'starved' = 'racing';
      try {
        const r = await resolvedByVariant(strategy, id);
        life = variantLifecycle(r.resolved, r.createdAtMs);
      } catch { life = 'racing'; }
      if (life === 'racing') nextActive.push(id);
      else changed = true;
    }
    while (nextActive.length < MAX_ACTIVE_VARIANTS_PER_STRATEGY && cur.queued.length) {
      nextActive.push(cur.queued.shift()!);
      changed = true;
    }
    sets[strategy] = { active: nextActive, queued: cur.queued };
  }
  if (changed) await saveActiveSets(userId, sets);
  return changed;
}

// ── variant defaults (Chris's tap) ─────────────────────────────────────────
export async function getVariantDefaults(userId: number): Promise<Partial<Record<string, string>>> {
  try {
    const v = await getRuntimeStateStrict(SCOPE, defaultsKey(userId));
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const out: Partial<Record<string, string>> = {};
      for (const [k, val] of Object.entries(v as Record<string, any>)) {
        if (typeof val === 'string' && val !== 'V0') out[k] = val;
      }
      return out;
    }
  } catch { /* unreadable → no defaults; the lane trades as-is */ }
  return {};
}

/** Set (or, with 'V0', clear) a strategy's default entry variant. */
export async function setVariantDefault(userId: number, strategy: string, variantId: string): Promise<Partial<Record<string, string>>> {
  const cur = await getVariantDefaults(userId);
  if (variantId === 'V0') delete cur[strategy];
  else cur[strategy] = variantId;
  try { await saveRuntimeState(SCOPE, defaultsKey(userId), cur); } catch { /* fail-open */ }
  _defaultsCache.delete(userId);
  return cur;
}

const _defaultsCache = new Map<number, { at: number; defaults: Partial<Record<string, string>> }>();
export async function variantDefaultsCached(userId: number): Promise<Partial<Record<string, string>>> {
  const hit = _defaultsCache.get(userId);
  if (hit && Date.now() - hit.at < 60_000) return hit.defaults;
  const defaults = await getVariantDefaults(userId).catch(() => ({}) as Partial<Record<string, string>>);
  _defaultsCache.set(userId, { at: Date.now(), defaults });
  return defaults;
}

// ── ensure DDL: proposals + pending-entry tables ───────────────────────────
let _ensured: Promise<void> | null = null;
export function ensureEntryVariantTables(): Promise<void> {
  if (!_ensured) {
    _ensured = pool.query(`CREATE TABLE IF NOT EXISTS entry_variant_proposals (
      id serial PRIMARY KEY, user_id int NOT NULL, strategy text NOT NULL, variant_id text NOT NULL,
      knobs jsonb NOT NULL, hypothesis text, status text NOT NULL DEFAULT 'queued',
      created_at timestamptz NOT NULL DEFAULT now(), activated_at timestamptz, retired_at timestamptz,
      UNIQUE(user_id, strategy, variant_id))`)
      .then(() => pool.query(`CREATE TABLE IF NOT EXISTS entry_variant_pending (
      id serial PRIMARY KEY, user_id int NOT NULL, strategy text NOT NULL, variant_id text NOT NULL,
      ticker text NOT NULL, underlying text NOT NULL, direction text NOT NULL,
      signal_price double precision NOT NULL, atr_pct double precision NOT NULL, sl_pct double precision NOT NULL,
      target_r double precision NOT NULL, score real, contracts double precision NOT NULL,
      notional_usd double precision NOT NULL, cost_bps double precision NOT NULL, cost_model text NOT NULL DEFAULT 'legacy',
      funding_model text NOT NULL DEFAULT 'legacy', max_hours double precision NOT NULL,
      context_json jsonb NOT NULL DEFAULT '{}'::jsonb,
      knobs_json jsonb NOT NULL DEFAULT '{}'::jsonb,
      status text NOT NULL DEFAULT 'pending', status_reason text,
      signal_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
      updated_at timestamptz NOT NULL DEFAULT now())`))
      .then(() => pool.query(`CREATE INDEX IF NOT EXISTS entry_variant_pending_user_status ON entry_variant_pending (user_id, status)`))
      .then(() => undefined)
      .catch((e) => { _ensured = null; throw e; });
  }
  return _ensured;
}

// ── AI proposals: storage (the call itself is entry-variant-proposals.ts) ──
export async function listProposedVariants(userId: number, strategy: string): Promise<EntryVariant[]> {
  await ensureEntryVariantTables().catch(() => {});
  const { rows } = await pool.query(
    `SELECT variant_id, knobs, hypothesis, status, created_at FROM entry_variant_proposals
      WHERE user_id=$1 AND strategy=$2 ORDER BY created_at ASC`,
    [userId, strategy]).catch(() => ({ rows: [] as any[] }));
  return rows.map((r: any): EntryVariant => {
    const knobs = parseVariantKnobs(r.knobs) ?? { ...CONTROL_KNOBS };
    return {
      id: String(r.variant_id), strategy, knobs, class: variantClass(knobs),
      source: 'ai', hypothesis: r.hypothesis ?? null,
      createdAtMs: new Date(r.created_at).getTime(),
    };
  });
}

export async function storeProposedVariants(
  userId: number, strategy: string,
  proposals: Array<{ knobs: EntryVariantKnobs; hypothesis: string }>,
): Promise<string[]> {
  await ensureEntryVariantTables();
  const ids: string[] = [];
  const existing = await listProposedVariants(userId, strategy);
  let n = existing.length;
  for (const p of proposals) {
    const id = `A${++n}`;
    await pool.query(
      `INSERT INTO entry_variant_proposals (user_id, strategy, variant_id, knobs, hypothesis, status)
       VALUES ($1,$2,$3,$4::jsonb,$5,'queued') ON CONFLICT (user_id, strategy, variant_id) DO NOTHING`,
      [userId, strategy, id, JSON.stringify(p.knobs), p.hypothesis]).catch(() => {});
    ids.push(id);
  }
  return ids;
}

/** All known variants for a strategy: starter menu + stored AI proposals. */
export async function knownVariants(userId: number, strategy: string): Promise<EntryVariant[]> {
  const starter: EntryVariant[] = STARTER_MENU.map((v) => ({
    id: v.id, strategy, knobs: v.knobs, class: variantClass(v.knobs),
    source: 'starter' as const, hypothesis: null, createdAtMs: 0,
  }));
  const proposed = await listProposedVariants(userId, strategy).catch(() => [] as EntryVariant[]);
  return [...starter, ...proposed];
}

export function findVariant(variants: EntryVariant[], variantId: string): EntryVariant | undefined {
  return variants.find((v) => v.id === variantId);
}

// ── Class F: counterfactual filter (pure) ──────────────────────────────────
export interface VariantCandidate {
  score: number | null;
  htfAligned: boolean | null;
  session: string | null;
  buckets: Record<string, string>;
}

export interface FilterContext {
  /** The strategy's own signal-strength threshold (the lane's MIN_CONF). */
  parentThreshold: number;
  favorBuckets: FavorBucket[];
  /** The parent's best session bucket (avgR, n ≥ 10) — null when none qualifies. */
  bestSession: string | null;
}

/** Would this variant have taken this parent signal? Filter knobs only —
 *  trigger knobs never reject a signal (they move the entry, not the
 *  decision), so a Class T variant accepts every parent signal here. */
export function filterAccepts(knobs: EntryVariantKnobs, c: VariantCandidate, ctx: FilterContext, strategy: string): boolean {
  if (knobs.min_strength > 1.0) {
    if (c.score == null || !(c.score >= ctx.parentThreshold * knobs.min_strength)) return false;
  }
  switch (knobs.context_filter) {
    case 'none': break;
    case 'htf_aligned': if (c.htfAligned !== true) return false; break;
    case 'favor_only': if (!favorMatchFor(ctx.favorBuckets, strategy, c.buckets)) return false; break;
    case 'best_session': if (ctx.bestSession == null || c.session !== ctx.bestSession) return false; break;
  }
  return true;
}

/** The parent's best session: highest avgR among sessions with n ≥ 10. */
export function bestSessionOf(trades: Array<{ session: string | null; rMultiple: number | null }>): string | null {
  const g = new Map<string, number[]>();
  for (const t of trades) {
    if (t.session == null || t.rMultiple == null || !Number.isFinite(t.rMultiple)) continue;
    (g.get(t.session) ?? g.set(t.session, []).get(t.session)!).push(t.rMultiple);
  }
  let best: string | null = null, bestAvg = -Infinity;
  for (const [s, v] of Array.from(g.entries())) {
    if (v.length < 10) continue;
    const avg = v.reduce((a: number, b: number) => a + b, 0) / v.length;
    if (avg > bestAvg) { bestAvg = avg; best = s; }
  }
  return best;
}

// ── grading: the promotion bar IS the recipe bar ───────────────────────────
export interface VariantStanding {
  variantId: string;
  class: VariantClass;
  n: number;
  avgR: number | null;
  winRate: number | null;
  totalR: number;
  maxDrawdownR: number;
  deltaR: number | null;
  deltaWinRate: number | null;
  clearsBar: boolean;
  barReasons: string[];
}

function maxDrawdownR(series: number[]): number {
  let cum = 0, peak = 0, dd = 0;
  for (const r of series) { cum += r; if (cum > peak) peak = cum; if (peak - cum > dd) dd = peak - cum; }
  return dd;
}

/**
 * One variant's standing against the parent over the same window.
 * variantRs: the variant's own resolved R series (Class T), or the
 *   parent trades the variant would have taken (Class F) — in close order.
 * parentRs: the parent's (V0) resolved R series over the same window.
 * The bar is the recipe bar: n ≥ 50, ΔR ≥ +0.15, WR drop ≤ 3 pts, DD no worse.
 */
export function gradeVariantStanding(variantId: string, cls: VariantClass, variantRs: number[], parentRs: number[]): VariantStanding {
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  const wr = (xs: number[]) => (xs.length ? xs.filter((x) => x > 0).length / xs.length : null);
  const avgR = avg(variantRs);
  const avgP = avg(parentRs);
  const winRate = wr(variantRs);
  const wrP = wr(parentRs);
  const dd = maxDrawdownR(variantRs);
  const ddP = maxDrawdownR(parentRs);
  const deltaR = avgR != null && avgP != null ? avgR - avgP : null;
  const deltaWinRate = winRate != null && wrP != null ? winRate - wrP : null;
  const barReasons: string[] = [];
  if (variantRs.length < RECIPE_BAR_MIN_SHARED) barReasons.push(`needs ${RECIPE_BAR_MIN_SHARED} resolved trades (has ${variantRs.length})`);
  // 1e-9 epsilon on both edges: a variant at exactly +0.15R or exactly
  // −3pts must clear — float summation noise must never block the bar.
  if (deltaR == null || deltaR < RECIPE_BAR_MIN_DELTA_R - 1e-9) barReasons.push(`needs ΔR ≥ +${RECIPE_BAR_MIN_DELTA_R} (has ${deltaR == null ? '—' : deltaR.toFixed(2)})`);
  if (deltaWinRate == null || deltaWinRate < -RECIPE_BAR_MAX_WR_DROP - 1e-9) barReasons.push('win rate drops more than 3 points vs parent');
  if (dd > ddP + 1e-9) barReasons.push('drawdown worse than parent');
  return {
    variantId, class: cls, n: variantRs.length, avgR, winRate,
    totalR: variantRs.reduce((a, b) => a + b, 0),
    maxDrawdownR: dd, deltaR, deltaWinRate,
    clearsBar: barReasons.length === 0,
    barReasons,
  };
}

// ── Class T: trigger evaluation (pure — over recorded 15m bars) ────────────
export interface PendingTriggerInput {
  knobs: EntryVariantKnobs;
  direction: 'long' | 'short';
  signalPrice: number;
  /** ATR in price units at signal time (0.3× of this = the pullback depth). */
  atrPrice: number;
  signalAtMs: number;
  expiresAtMs: number;
  /** Current touch, by direction (bid for long exits... entry: ask for long, bid for short). */
  touchPrice: number | null;
}

export interface Bar15 { t: number; o: number; h: number; l: number; c: number; }

export type TriggerAction =
  | { action: 'enter'; entryPrice: number; note: string }
  | { action: 'wait'; note: string }
  | { action: 'expire'; note: string };

const BAR_MS = 15 * 60_000;

/**
 * Evaluate one pending trigger-variant entry against the closed 15m bars
 * since the signal. Deterministic from the recorded bars — nothing is
 * invented: a fill at a level requires a bar that actually touched it.
 *
 *   as_is            enter at the touch (immediately, after any delay).
 *   pullback         the retrace level is signal ∓ 0.3×ATR; the first bar
 *                    after the signal whose range touches it fills there.
 *   breakout_confirm the first closed bar after the signal that CLOSES
 *                    beyond the signal level fills at that close.
 *   retest           after a bar closes beyond the level (the break), the
 *                    first later bar whose range touches the level again
 *                    fills at the level.
 *   confirm_bars     on top of the trigger: that many closed bars after
 *                    the trigger event must close beyond the trigger
 *                    price in the direction before entering at the touch.
 *   entry_delay_min  nothing is evaluated before signal + delay.
 */
export function evaluateVariantTrigger(input: PendingTriggerInput, bars: Bar15[], nowMs: number): TriggerAction {
  const { knobs, direction, signalPrice } = input;
  const long = direction === 'long';
  if (nowMs >= input.expiresAtMs) return { action: 'expire', note: 'signal went stale (4h without triggering)' };
  if (nowMs < input.signalAtMs + knobs.entry_delay_min * 60_000) return { action: 'wait', note: `waiting out the ${knobs.entry_delay_min}-minute delay` };
  const closed = bars.filter((b) => b.t + BAR_MS <= nowMs && b.t >= input.signalAtMs).sort((a, b) => a.t - b.t);
  const beyond = (price: number, level: number) => (long ? price > level : price < level);

  // ── find the trigger event ──
  let triggerPrice: number | null = null;
  let triggerIdx = -1;
  if (knobs.trigger_style === 'as_is') {
    triggerPrice = input.touchPrice;
    triggerIdx = -1; // immediate — confirms count from the signal, not a bar
    if (triggerPrice == null) return { action: 'wait', note: 'no touch price yet' };
  } else if (knobs.trigger_style === 'pullback') {
    const level = long ? signalPrice - PULLBACK_ATR_MULT * input.atrPrice : signalPrice + PULLBACK_ATR_MULT * input.atrPrice;
    for (let i = 0; i < closed.length; i++) {
      const b = closed[i];
      if (long ? b.l <= level : b.h >= level) { triggerPrice = level; triggerIdx = i; break; }
    }
    if (triggerPrice == null) return { action: 'wait', note: 'price has not pulled back 0.3×ATR yet' };
  } else if (knobs.trigger_style === 'breakout_confirm') {
    for (let i = 0; i < closed.length; i++) {
      if (beyond(closed[i].c, signalPrice)) { triggerPrice = closed[i].c; triggerIdx = i; break; }
    }
    if (triggerPrice == null) return { action: 'wait', note: 'no close beyond the signal level yet' };
  } else {
    // retest: a close beyond the level (the break), then a bar whose
    // range touches the level again (the retest).
    let brokeIdx = -1;
    for (let i = 0; i < closed.length; i++) {
      if (beyond(closed[i].c, signalPrice)) { brokeIdx = i; break; }
    }
    if (brokeIdx < 0) return { action: 'wait', note: 'level has not broken yet — no retest to take' };
    for (let i = brokeIdx + 1; i < closed.length; i++) {
      const b = closed[i];
      if (b.l <= signalPrice && b.h >= signalPrice) { triggerPrice = signalPrice; triggerIdx = i; break; }
    }
    if (triggerPrice == null) return { action: 'wait', note: 'broke the level; waiting for the retest' };
  }

  // ── confirming bars, counted after the trigger event ──
  if (knobs.confirm_bars > 0) {
    if (triggerPrice == null) return { action: 'wait', note: 'no trigger yet' };
    const after = closed.slice(triggerIdx + 1);
    const confirmed = after.filter((b) => beyond(b.c, triggerPrice!)).length;
    if (confirmed < knobs.confirm_bars) {
      return { action: 'wait', note: `triggered at ${triggerPrice}; ${confirmed}/${knobs.confirm_bars} confirming closes` };
    }
    if (input.touchPrice == null) return { action: 'wait', note: 'confirmed; no touch price yet' };
    return { action: 'enter', entryPrice: input.touchPrice, note: `triggered at ${triggerPrice}, ${knobs.confirm_bars} confirming close${knobs.confirm_bars > 1 ? 's' : ''}` };
  }
  return { action: 'enter', entryPrice: triggerPrice!, note: `triggered at ${triggerPrice}` };
}

/** The parent's best session (avgR, n ≥ 10) — the 'best_session'
 *  context filter's reference value, computed from the parent's own
 *  closed trades. Null when no session qualifies. */
export async function parentBestSession(userId: number, strategy: string): Promise<string | null> {
  const parent = await loadParentTrades(userId, strategy, 60).catch(() => [] as ParentTradeRow[]);
  return bestSessionOf(parent);
}

/** The variant's resolved-trade count for retirement/starvation (§3):
 *  Class F counts the parent trades it would have taken (counterfactual
 *  n); Class T counts its own closed book. Both over the 60-day window. */
export async function variantResolvedCount(
  userId: number, strategy: string, variant: EntryVariant, parentThreshold = 70,
): Promise<{ resolved: number; createdAtMs: number }> {
  const createdAtMs = variant.createdAtMs || Date.now();
  if (variant.class === 'T') {
    return { resolved: await resolvedCount(userId, strategy, variant.id), createdAtMs };
  }
  const parent = await loadParentTrades(userId, strategy, 60);
  const favorBuckets = await computeWinSideFavorBuckets(userId).catch(() => [] as FavorBucket[]);
  const ctx: FilterContext = { parentThreshold, favorBuckets, bestSession: bestSessionOf(parent) };
  const n = parent.filter((t) => filterAccepts(variant.knobs, {
    score: t.score, htfAligned: t.htfAligned, session: t.session, buckets: t.buckets,
  }, ctx, strategy)).length;
  return { resolved: n, createdAtMs };
}

// ── panel report ───────────────────────────────────────────────────────────
export interface VariantReport {
  variantId: string;
  strategy: string;
  class: VariantClass;
  source: VariantSource;
  hypothesis: string | null;
  blurb: string;
  knobs: EntryVariantKnobs;
  status: VariantStatus;
  standing: VariantStanding;
}

export interface StrategyVariantReport {
  strategy: string;
  parentTrades: number;
  parentAvgR: number | null;
  variants: VariantReport[];
  leader: string | null;
  leaderDeltaR: number | null;
  proposals: Array<{ variantId: string; deltaR: number | null; n: number; class: VariantClass }>;
  defaultVariant: string | null;
  /** Flat-field evidence that the strategy has no winning entry style
   *  yet (spec §8): every raced variant graded and none ahead. */
  allFlat: boolean;
}

export interface EntryVariantPanelReport {
  enabled: boolean;
  strategies: StrategyVariantReport[];
  defaults: Partial<Record<string, string>>;
}

interface ParentTradeRow {
  rMultiple: number | null;
  score: number | null;
  htfAligned: boolean | null;
  session: string | null;
  buckets: Record<string, string>;
  closedAtMs: number;
}

async function loadParentTrades(userId: number, strategy: string, days: number): Promise<ParentTradeRow[]> {
  const { rows } = await pool.query(
    `SELECT t.r_multiple, t.score, t.closed_at,
            c.htf_aligned, c.session_et
       FROM kalshi_perp_shadow_trades t
       LEFT JOIN kalshi_perp_shadow_context c ON c.trade_id = t.id
      WHERE t.user_id=$1 AND t.strategy=$2 AND t.status='closed'
        AND t.variant_id IS NULL AND t.exclude_from_stats IS NOT TRUE
        AND t.r_multiple IS NOT NULL AND abs(t.return_pct) <= 100
        AND t.closed_at >= now() - ($3::int * interval '1 day')
      ORDER BY t.closed_at ASC LIMIT 2000`,
    [userId, strategy, days]).catch(() => ({ rows: [] as any[] }));
  return rows.map((r: any): ParentTradeRow => ({
    rMultiple: r.r_multiple == null ? null : Number(r.r_multiple),
    score: r.score == null ? null : Number(r.score),
    htfAligned: r.htf_aligned ?? null,
    session: r.session_et ?? null,
    buckets: winSideBucketsOf({
      session_et: r.session_et, direction: null, atr_pct: null,
      funding_rate_at_entry: null, htf_aligned: r.htf_aligned, hour_et: null,
      vp_position: null, ai_judge_verdict: null,
    }),
    closedAtMs: new Date(r.closed_at).getTime(),
  }));
}

async function loadVariantTrades(userId: number, strategy: string, variantId: string, days: number): Promise<number[]> {
  const { rows } = await pool.query(
    `SELECT r_multiple FROM kalshi_perp_shadow_trades
      WHERE user_id=$1 AND strategy=$2 AND variant_id=$3 AND status='closed'
        AND r_multiple IS NOT NULL AND abs(return_pct) <= 100
        AND closed_at >= now() - ($4::int * interval '1 day')
      ORDER BY closed_at ASC LIMIT 2000`,
    [userId, strategy, variantId, days]).catch(() => ({ rows: [] as any[] }));
  return rows.map((r: any) => Number(r.r_multiple)).filter((n) => Number.isFinite(n));
}

async function resolvedCount(userId: number, strategy: string, variantId: string): Promise<number> {
  const { rows } = await pool.query(
    `SELECT count(*)::int AS n FROM kalshi_perp_shadow_trades
      WHERE user_id=$1 AND strategy=$2 AND variant_id=$3 AND status='closed' AND r_multiple IS NOT NULL`,
    [userId, strategy, variantId]).catch(() => ({ rows: [{ n: 0 }] }));
  return Number(rows[0]?.n) || 0;
}

/** Full variant standings for one user (60-day window, like the recipes). */
export async function computeVariantReports(userId: number, days = 60, parentThreshold = 70): Promise<StrategyVariantReport[]> {
  const base: StrategyVariantReport[] = [];
  if (!entryVariantsOn()) return base;
  const favorBuckets = await computeWinSideFavorBuckets(userId).catch(() => [] as FavorBucket[]);
  const defaults = await getVariantDefaults(userId).catch(() => ({}) as Partial<Record<string, string>>);
  const { rows: strategies } = await pool.query(
    `SELECT DISTINCT strategy FROM kalshi_perp_shadow_trades
      WHERE user_id=$1 AND variant_id IS NULL AND status='closed'
        AND closed_at >= now() - ($2::int * interval '1 day')`,
    [userId, days]).catch(() => ({ rows: [] as any[] }));
  const out: StrategyVariantReport[] = [];
  for (const s of strategies) {
    const strategy = String(s.strategy);
    const parent = await loadParentTrades(userId, strategy, days);
    const parentRs = parent.map((t) => t.rMultiple).filter((r): r is number => r != null && Number.isFinite(r));
    if (!parentRs.length) continue;
    const parentAvgR = parentRs.reduce((a, b) => a + b, 0) / parentRs.length;
    const bestSession = bestSessionOf(parent);
    const variants = await knownVariants(userId, strategy).catch(() => [] as EntryVariant[]);
    const active = await getActiveVariants(userId, strategy).catch(() => ({ active: [...INITIAL_ACTIVE_VARIANTS], queued: [...INITIAL_QUEUED_VARIANTS] }));
    const reports: VariantReport[] = [];
    for (const v of variants) {
      if (v.id === 'V0') continue; // V0 IS the parent book — the baseline, not a challenger
      const cls = v.class;
      let variantRs: number[];
      if (cls === 'F') {
        const ctx: FilterContext = { parentThreshold, favorBuckets, bestSession };
        variantRs = parent
          .filter((t) => filterAccepts(v.knobs, { score: t.score, htfAligned: t.htfAligned, session: t.session, buckets: t.buckets }, ctx, strategy))
          .map((t) => t.rMultiple).filter((r): r is number => r != null && Number.isFinite(r));
      } else {
        variantRs = await loadVariantTrades(userId, strategy, v.id, days);
      }
      const standing = gradeVariantStanding(v.id, cls, variantRs, parentRs);
      const resolved = cls === 'F' ? variantRs.length : await resolvedCount(userId, strategy, v.id);
      const life = variantLifecycle(resolved, v.createdAtMs || Date.now());
      const status: VariantStatus = life === 'retired' ? 'retired'
        : life === 'starved' ? 'starved'
        : active.active.includes(v.id) ? 'active' : 'queued';
      reports.push({
        variantId: v.id, strategy, class: cls, source: v.source,
        hypothesis: v.hypothesis,
        blurb: STARTER_MENU.find((m) => m.id === v.id)?.blurb ?? describeKnobs(v.knobs),
        knobs: v.knobs, status, standing,
      });
    }
    const challengers = reports.filter((r) => r.standing.n > 0 && r.standing.deltaR != null)
      .sort((a, b) => (b.standing.deltaR! - a.standing.deltaR!));
    const proposals = reports
      .filter((r) => r.standing.clearsBar && defaults[strategy] !== r.variantId)
      .map((r) => ({ variantId: r.variantId, deltaR: r.standing.deltaR, n: r.standing.n, class: r.class }));
    const graded = reports.filter((r) => r.status === 'retired' || r.standing.n >= VARIANT_RETIRE_RESOLVED);
    out.push({
      strategy, parentTrades: parentRs.length, parentAvgR,
      variants: reports,
      leader: challengers.length ? challengers[0].variantId : null,
      leaderDeltaR: challengers.length ? challengers[0].standing.deltaR : null,
      proposals,
      defaultVariant: defaults[strategy] ?? null,
      // Flat-field (spec §8): every raced variant has a verdict and
      // none is ahead of the parent — the strategy itself may have no
      // edge in any entry style.
      allFlat: graded.length > 0 && graded.every((r) => (r.standing.deltaR ?? 0) <= 0),
    });
  }
  return out.sort((a, b) => b.parentTrades - a.parentTrades || a.strategy.localeCompare(b.strategy));
}

export async function getEntryVariantPanelReport(userId: number): Promise<EntryVariantPanelReport> {
  const base: EntryVariantPanelReport = { enabled: entryVariantsOn(), strategies: [], defaults: {} };
  if (!base.enabled) return base;
  const [strategies, defaults] = await Promise.all([
    computeVariantReports(userId).catch(() => [] as StrategyVariantReport[]),
    getVariantDefaults(userId).catch(() => ({}) as Partial<Record<string, string>>),
  ]);
  return { enabled: true, strategies, defaults };
}

// ── improvement-loop section ───────────────────────────────────────────────
export interface EntryVariantLoopSection {
  leaders: Array<{ strategy: string; variantId: string; deltaR: number | null; n: number }>;
  proposals: number;
  flatStrategies: string[];
}

export async function buildEntryVariantLoopSection(userId: number): Promise<EntryVariantLoopSection> {
  const empty: EntryVariantLoopSection = { leaders: [], proposals: 0, flatStrategies: [] };
  if (!entryVariantsOn()) return empty;
  try {
    const reports = await computeVariantReports(userId);
    return {
      leaders: reports.filter((r) => r.leader != null)
        .map((r) => ({ strategy: r.strategy, variantId: r.leader!, deltaR: r.leaderDeltaR, n: r.variants.find((v) => v.variantId === r.leader)?.standing.n ?? 0 })),
      proposals: reports.reduce((a, r) => a + r.proposals.length, 0),
      flatStrategies: reports.filter((r) => r.allFlat).map((r) => r.strategy),
    };
  } catch {
    return empty;
  }
}
