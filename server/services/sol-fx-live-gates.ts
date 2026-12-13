// ─────────────────────────────────────────────────────────────────────────────
// SOL + FX PER-STRATEGY LIVE GATES (Dec 13, 2026, Chris's go).
//
// Stage 3 (brain-stage34.ts) left Sol/FX as intent-only: the tap recorded
// a flag but no lane path consulted it. This module is the consult —
// checked inside the EXISTING live entry paths only:
//   • Sol: sol-engine.ts live-signal creation (before server-side buy /
//     Phantom queue). Paper + shadow entries are practice and are never
//     gated. Exits are never gated. confirmLiveTrade records an
//     already-executed Phantom tx and is deliberately NOT gated —
//     blocking the record would orphan a real position.
//   • FX: live-trading-engine.ts processDecision, AFTER the paper-mode
//     intercept (paper untouched) and before shield/MT5 broadcast/
//     TradeLocker/DXtrade fan-out. Position management never reaches
//     this point as an OPEN_TRADE, so exits are untouched.
//
// The rule, all three legs required for a live entry:
//   1. the strategy is MASTERED right now (laneMastery re-read, cached
//      ≤60s — a record that slips below the bar stops live entries),
//   2. the owner tapped it live (brain_strategy_stage_flags.live_enabled,
//      set only by stage34's confirm+mastery gate; default OFF for all),
//   3. this gate system is on (kill switch below).
// No new order path, no sizing change, $2/day pool untouched. Nothing
// here flips anything on. OFF (stage34 kill tap) is instant: the flag
// read below is uncached, so the next entry consult sees it.
//
// Kill switch BRAIN_SOL_FX_LIVE_GATES=off bypasses these gates entirely
// (the CRYPTO_LIVE_TOGGLE=off house pattern): Sol/FX live entries run on
// their pre-existing engine switches exactly as before this module.
// It is a rollback lever, not a way to go live — stage34 still refuses
// ON without mastery + confirm while it is set.
//
// FX key mapping (honest, because the namespaces differ): FX mastery
// rows group by brain_shadow_trades.source — 'ai' (AI decisions shadowed
// during session blocks) and 'trend' (H1+H4-aligned trend shadows).
// Live decisions carry decision.strategy names (momentum, sniper, …)
// that have no shadow record of their own. A live FX decision therefore
// consults its own strategy key AND its origin family key:
//   decisionLane 'rules' → 'trend' · orb_breakout / sunday_gap /
//   fx_model_* → own key only (no family claim) · everything else
//   (AI-origin) → 'ai'.
// So mastering + tapping 'ai' arms AI-origin live entries, 'trend' arms
// rules-lane entries, and ORB / Sunday-gap / FX-model live entries stay
// blocked until those lanes build a mastery record under their own key
// (paper unaffected). That gap is stated, not papered over.
//
// Gate blocks are audited to brain_stage_audit (action
// 'live_gate_block'), throttled to one row per user/lane/key/hour so a
// hot scan loop cannot flood the audit table; the engines also log
// every block to their activity feed.
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';
import { laneMastery, type BrainLane } from './brain-self-teaching';

export type SolFxLane = Extract<BrainLane, 'sol' | 'fx'>;

export const solFxLiveGatesOn = () => process.env.BRAIN_SOL_FX_LIVE_GATES !== 'off';

export const normalizeGateKey = (v: any): string =>
  String(v ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');

/** FX live decision → gate keys to consult (own strategy + origin family). */
export function fxGateKeys(decision: any): string[] {
  const own = normalizeGateKey(decision?.strategy) || 'auto';
  const keys = [own];
  const ownOnly =
    own === 'orb_breakout' || own === 'sunday_gap' || own.startsWith('fx_model_');
  if (!ownOnly) {
    const family = normalizeGateKey(decision?.decisionLane) === 'rules' ? 'trend' : 'ai';
    if (!keys.includes(family)) keys.push(family);
  }
  return keys;
}

export interface GateVerdict {
  allowed: boolean;
  /** The key that satisfied the gate, when allowed. */
  matchedKey: string | null;
  reason: string;
}

/** Pure gate math — pinned in scripts/check-sol-fx-live-gates.ts. */
export function evaluateSolFxGate(input: {
  gatesOn: boolean;
  lane: SolFxLane;
  keys: string[];
  /** live_enabled flags by strategy key (absent = OFF, the default). */
  flags: Record<string, boolean>;
  /** Strategies whose record is mastered right now. */
  mastered: ReadonlySet<string>;
}): GateVerdict {
  const { gatesOn, lane, keys, flags, mastered } = input;
  if (!gatesOn) {
    return {
      allowed: true, matchedKey: null,
      reason: 'per-strategy live gates bypassed (BRAIN_SOL_FX_LIVE_GATES=off) — existing engine switches govern',
    };
  }
  for (const key of keys) {
    if (flags[key] === true && mastered.has(key)) {
      return { allowed: true, matchedKey: key, reason: `"${key}" is mastered and switched live by the owner` };
    }
  }
  const armedNotMastered = keys.find((k) => flags[k] === true);
  if (armedNotMastered) {
    return {
      allowed: false, matchedKey: null,
      reason: `"${armedNotMastered}" was switched live but its record is no longer mastered — live entries pause until it re-clears the bar (paper/shadow keep learning)`,
    };
  }
  const masteredNotArmed = keys.find((k) => mastered.has(k));
  if (masteredNotArmed) {
    return {
      allowed: false, matchedKey: null,
      reason: `"${masteredNotArmed}" is mastered but not switched live — the owner's live tap on the Brain Monitor is required (default OFF)`,
    };
  }
  return {
    allowed: false, matchedKey: null,
    reason: `no ${lane === 'sol' ? 'Sol' : 'FX'} strategy for this entry (${keys.join(' / ')}) is mastered + switched live — live entry blocked, paper/shadow keep learning`,
  };
}

// ── live consult (flags uncached for instant kill; mastery ≤60s cache) ─────
const _masteryCache = new Map<string, { at: number; mastered: Set<string> }>();
const MASTERY_CACHE_MS = 60_000;

async function masteredKeys(userId: number, lane: SolFxLane): Promise<Set<string>> {
  const ck = `${userId}|${lane}`;
  const hit = _masteryCache.get(ck);
  if (hit && Date.now() - hit.at < MASTERY_CACHE_MS) return hit.mastered;
  const rows = await laneMastery(lane, userId);
  const mastered = new Set(
    rows.filter((m) => m.stage === 'mastered').map((m) => normalizeGateKey(m.strategy)),
  );
  _masteryCache.set(ck, { at: Date.now(), mastered });
  return mastered;
}

/** Test/ops seam: drop the mastery cache (e.g. after a flip). */
export function clearSolFxMasteryCache(): void { _masteryCache.clear(); }

const _blockAuditAt = new Map<string, number>();
const BLOCK_AUDIT_THROTTLE_MS = 3_600_000;

async function auditGateBlock(userId: number, lane: SolFxLane, keys: string[], symbol: string, reason: string): Promise<void> {
  const ak = `${userId}|${lane}|${keys.join('/')}`;
  const now = Date.now();
  if (now - (_blockAuditAt.get(ak) ?? 0) < BLOCK_AUDIT_THROTTLE_MS) return;
  _blockAuditAt.set(ak, now);
  try {
    const { ensureStage34Tables } = await import('./brain-stage34');
    await ensureStage34Tables();
    await pool.query(
      `INSERT INTO brain_stage_audit (user_id, lane, strategy, action, ok, detail)
       VALUES ($1,$2,$3,'live_gate_block',false,$4::jsonb)`,
      [userId, lane, keys[0] ?? 'unknown', JSON.stringify({ keys, symbol, reason })],
    );
  } catch (e: any) {
    console.error('[sol-fx-gates] block audit failed (non-fatal):', e?.message ?? e);
  }
}

/**
 * Engine consult. Never throws. Fail-closed: an unreadable flag/mastery
 * store blocks the live entry rather than guessing (paper/shadow are
 * not routed through here, so learning never stalls on a DB hiccup).
 */
export async function consultSolFxLiveGate(input: {
  userId: number; lane: SolFxLane; keys: string[]; symbol: string;
}): Promise<GateVerdict> {
  const keys = input.keys.map(normalizeGateKey).filter(Boolean);
  if (!solFxLiveGatesOn()) {
    return evaluateSolFxGate({ gatesOn: false, lane: input.lane, keys, flags: {}, mastered: new Set() });
  }
  try {
    const { ensureStage34Tables } = await import('./brain-stage34');
    await ensureStage34Tables();
    const { rows } = await pool.query(
      `SELECT strategy, live_enabled FROM brain_strategy_stage_flags
        WHERE user_id=$1 AND lane=$2 AND strategy = ANY($3::text[])`,
      [input.userId, input.lane, keys],
    );
    const flags: Record<string, boolean> = {};
    for (const r of rows) flags[normalizeGateKey(r.strategy)] = r.live_enabled === true;
    // Mastery read is cached ≤60s per user+lane; flags above are not,
    // so the kill tap lands on the very next consult.
    const mastered = await masteredKeys(input.userId, input.lane);
    const verdict = evaluateSolFxGate({ gatesOn: true, lane: input.lane, keys, flags, mastered });
    if (!verdict.allowed) {
      void auditGateBlock(input.userId, input.lane, keys, input.symbol, verdict.reason);
    }
    return verdict;
  } catch (e: any) {
    const reason = `live gate store unreadable (${e?.message ?? e}) — live entry blocked rather than guessed; paper/shadow unaffected`;
    void auditGateBlock(input.userId, input.lane, keys, input.symbol, reason);
    return { allowed: false, matchedKey: null, reason };
  }
}

// ── readiness blockers for the stage34 tap result (read-only, honest) ──────
export interface FxReadiness {
  mt5Connected: boolean;
  /** A balance seen within the engine's own 15-min freshness window. */
  freshBalance: boolean;
  balanceAgeMin: number | null;
  blockers: string[];
}

/** Pure FX readiness from the MT5 account cache shape (flat or
 *  keyed-by-broker, same shapes getAccountSafetySnapshot reads). */
export function fxReadinessFromCache(raw: any, nowMs: number): FxReadiness {
  const entries: any[] = !raw
    ? []
    : (typeof raw.balance === 'number' && raw.lastUpdated)
      ? [raw]
      : Object.values(raw).filter((e: any) => e && typeof e === 'object' && typeof e.balance === 'number' && e.lastUpdated);
  const freshest = entries.reduce((a: number, e: any) => Math.max(a, new Date(e.lastUpdated).getTime() || 0), 0);
  const mt5Connected = entries.length > 0;
  const balanceAgeMin = freshest ? Math.max(0, Math.round((nowMs - freshest) / 60_000)) : null;
  const freshBalance = entries.some(
    (e: any) => e.balance > 0 && nowMs - new Date(e.lastUpdated).getTime() < 15 * 60_000,
  );
  const blockers: string[] = [];
  if (!mt5Connected) {
    blockers.push('MT5 is not connected (no account data seen) — the gate is armed, but no MT5 signal can execute until the terminal connects; TradeLocker/DXtrade fan-out still needs its own connection');
  } else if (!freshBalance) {
    blockers.push(`MT5 balance is stale (last seen ${balanceAgeMin ?? '—'} min ago; the engine's freshness window is 15 min) — the FX safety gate will hold live entries until a fresh balance lands`);
  }
  return { mt5Connected, freshBalance, balanceAgeMin, blockers };
}

export function getFxReadiness(userId: number): FxReadiness {
  return fxReadinessFromCache((global as any).mt5AccountData?.[userId], Date.now());
}

export interface SolReadiness {
  liveTradeEnabled: boolean | null;
  serverWalletConnected: boolean | null;
  blockers: string[];
}

/** Read (never write) the Sol engine's own live switches. Unreadable =
 *  null + a stated unknown, never dressed up as a state. */
export async function getSolReadiness(userId: number): Promise<SolReadiness> {
  try {
    const { rows } = await pool.query(
      `SELECT live_trade_enabled, server_wallet_key FROM sol_engine_settings WHERE user_id=$1`,
      [userId],
    );
    if (!rows[0]) {
      return {
        liveTradeEnabled: null, serverWalletConnected: null,
        blockers: ['Sol engine settings not found — the gate is armed, but the engine itself still needs Live Trade enabled in Sol settings before anything can execute'],
      };
    }
    const liveTradeEnabled = rows[0].live_trade_enabled === true;
    const serverWalletConnected = !!rows[0].server_wallet_key;
    const blockers: string[] = [];
    if (!liveTradeEnabled) {
      blockers.push('Sol Live Trade is OFF in engine settings — strategy gate armed, engine will not execute until you enable Live Trade there');
    }
    if (!serverWalletConnected) {
      blockers.push('no server wallet connected — live signals queue for Phantom approval instead of auto-executing');
    }
    return { liveTradeEnabled, serverWalletConnected, blockers };
  } catch {
    return {
      liveTradeEnabled: null, serverWalletConnected: null,
      blockers: ['Sol engine settings could not be read — gate armed; live execution state unproven until the engine answers'],
    };
  }
}
