// ── DeFi entry-loop truth + cost floor (Dec 18, 2026 queue 4) ──────────────
// Audit: no new DeFi entry since Dec 17 1:25 AM (~45h) while the heartbeat
// kept ticking and scans kept cycling — the heartbeat proved the PROCESS
// was alive, not that the ENTRY LOOP ever ran. Paper gross +0.01% became
// net -0.65% after 65.5bps costs; shadow grading only 2/20, brain
// outcomes 0 shadow; universe shrank to 4 Base coins.
//
// This module is the pure core: entry-truth verdict (heartbeat fresh but
// entry loop flatlined = alarm, with the last stamped reason), the
// SL >= 3x cost floor, and the scoped universe widening.
// Boundaries: auto switches OFF stay OFF, hot-wallet funding parked, no
// live anything. Kill switches: DEFI_ENTRY_TRUTH=off (stamps/alarm),
// DEFI_COST_FLOOR=off, DEFI_UNIVERSE_WIDEN=off, DEFI_SHADOW_GRADING=off.

const num = (n: string, d: number) => {
  const v = Number(process.env[n]);
  return Number.isFinite(v) && v > 0 ? v : d;
};

export function defiEntryTruthOn(): boolean {
  return process.env.DEFI_ENTRY_TRUTH !== 'off';
}
export function defiShadowGradingOn(): boolean {
  return process.env.DEFI_SHADOW_GRADING !== 'off';
}

/** Cost floor: a stop must be at least 3x the round-trip cost or the
 *  trade is decided by fees/slippage, not the market (65.5bps costs ate
 *  the whole paper gross). Shadow/paper stamped; live path keeps its
 *  own existing floor in the scanner. */
export function defiCostFloorMult(): number {
  return num('DEFI_COST_FLOOR_MULT', Number(process.env.CRYPTO_PAPER_COST_FLOOR_MULT ?? 3) || 3);
}
export function defiCostFloorOk(slPct: number, costBps: number): boolean {
  if (process.env.DEFI_COST_FLOOR === 'off') return true;
  if (!(slPct > 0) || !(costBps > 0)) return true;
  return slPct >= defiCostFloorMult() * (costBps / 100);
}

export interface EntryTruthInput {
  nowMs: number;
  /** Newest heartbeat tick (process alive). */
  heartbeatMs: number | null;
  /** Last time the entry loop actually attempted/reached entries. */
  lastEntryAttemptMs: number | null;
  lastEntryOpenedMs?: number | null;
  lastEntryReason?: string | null;
  universeSize?: number | null;
}
export interface EntryTruthVerdict {
  alarm: boolean;
  level: 'ok' | 'watch' | 'alarm' | 'unknown';
  message: string;
  attemptAgeMin: number | null;
}

/** Scanner truth: a fresh heartbeat with a flatlined entry loop is an
 *  ALARM, not health. Alarm window default 2h (scans cycle in minutes;
 *  45h of silence must never read OK again). */
export function entryTruthVerdict(i: EntryTruthInput): EntryTruthVerdict {
  if (!defiEntryTruthOn()) return { alarm: false, level: 'unknown', message: 'entry-truth off (DEFI_ENTRY_TRUTH=off)', attemptAgeMin: null };
  const alarmMin = num('DEFI_ENTRY_ALARM_MIN', 120);
  const hbAgeMin = i.heartbeatMs ? (i.nowMs - i.heartbeatMs) / 60_000 : null;
  const attemptAgeMin = i.lastEntryAttemptMs ? (i.nowMs - i.lastEntryAttemptMs) / 60_000 : null;
  const reason = i.lastEntryReason ? ` Last stamped reason: ${i.lastEntryReason}.` : '';
  const uni = i.universeSize != null ? ` Universe: ${i.universeSize} coin(s).` : '';
  if (hbAgeMin == null || hbAgeMin > 30) {
    return { alarm: false, level: 'unknown', attemptAgeMin,
      message: `entry loop unknown — heartbeat itself is ${hbAgeMin == null ? 'missing' : `${Math.round(hbAgeMin)} min old`}.${reason}${uni}` };
  }
  if (attemptAgeMin == null) {
    return { alarm: true, level: 'alarm', attemptAgeMin,
      message: `ENTRY LOOP FLATLINED — heartbeat is fresh (${Math.round(hbAgeMin)} min) but no entry attempt has ever been stamped.${reason}${uni}` };
  }
  if (attemptAgeMin > alarmMin) {
    return { alarm: true, level: 'alarm', attemptAgeMin,
      message: `ENTRY LOOP FLATLINED — heartbeat fresh (${Math.round(hbAgeMin)} min) but last entry attempt was ${Math.round(attemptAgeMin)} min ago (alarm at ${alarmMin} min).${reason}${uni}` };
  }
  return { alarm: false, level: 'ok', attemptAgeMin,
    message: `entry loop alive — last attempt ${Math.round(attemptAgeMin)} min ago.${reason}${uni}` };
}

/** Scoped universe widening: 4 Base coins is a starved universe. Lower
 *  the discovery floors (still real liquidity: $100k liq / $50k vol) and
 *  read more pages; the 3x cost floor + existing gates still protect
 *  entries. DEFI_UNIVERSE_WIDEN=off restores $250k/$100k/3 pages. */
export function defiUniverseOpts(): { minLiquidityUsd: number; minVolume24Usd: number; maxTokens: number; pages: number } {
  if (process.env.DEFI_UNIVERSE_WIDEN === 'off') {
    return { minLiquidityUsd: 250_000, minVolume24Usd: 100_000, maxTokens: 40, pages: 3 };
  }
  return {
    minLiquidityUsd: num('DEFI_UNIVERSE_MIN_LIQ_USD', 100_000),
    minVolume24Usd: num('DEFI_UNIVERSE_MIN_VOL_USD', 50_000),
    maxTokens: Math.floor(num('DEFI_UNIVERSE_MAX_TOKENS', 40)),
    pages: Math.floor(num('DEFI_UNIVERSE_PAGES', 5)),
  };
}

// ── Paper max-open cap (Dec 19, 2026) ───────────────────────────────────────
// Traced: config maxOpenTrades=3 was never the paper cap. checkSafetyGates
// counted the LIVE table (cryptocom_engine_trades) in paper mode, the paper
// insert path used CRYPTO_PAPER_MAX_OPEN with a default of 12, the ORB paper
// lane never saw the config at all, eviction at 7 open / cap 3 freed one and
// inserted one (stayed at 7 forever), and there was no lock, so concurrent
// entries could both pass the count. 7 paper trades sat open over a cap of 3.
//
// Rule now: effective paper cap = min(config maxOpenTrades, env
// CRYPTO_PAPER_MAX_OPEN when explicitly set). Env unset no longer means 12 —
// the config is the cap; no config threaded means the schema default 3.
// Kill switch DEFI_PAPER_CAP_FROM_CONFIG=off restores the legacy env-only
// cap (env value, default 12) exactly.

export function defiPaperCapFromConfigOn(): boolean {
  return process.env.DEFI_PAPER_CAP_FROM_CONFIG !== 'off';
}

const posIntOrNull = (v: unknown): number | null => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Effective paper max-open. `envRaw` is injectable for checks. */
export function effectivePaperCap(
  configMaxOpen?: number | null,
  envRaw: string | undefined = process.env.CRYPTO_PAPER_MAX_OPEN,
): number {
  const envCap = envRaw != null && String(envRaw).trim() !== '' ? posIntOrNull(envRaw) : null;
  if (!defiPaperCapFromConfigOn()) return envCap ?? 12; // legacy env-only cap
  const cfgCap = posIntOrNull(configMaxOpen);
  if (cfgCap != null && envCap != null) return Math.min(cfgCap, envCap);
  return cfgCap ?? envCap ?? 3; // schema default max_open_trades=3
}

export type PaperCapDecision = 'allow' | 'evict_then_allow' | 'block_over_cap';

/** At exactly the cap, one flat eviction may free the slot (insert lands
 *  back AT the cap). Already OVER the cap is a hard block — no evict-and-
 *  insert churn that keeps the book over; entries resume once closes /
 *  resolves bring the open count back to the cap. */
export function paperCapDecision(openCount: number, cap: number): PaperCapDecision {
  if (openCount > cap) return 'block_over_cap';
  if (openCount === cap) return 'evict_then_allow';
  return 'allow';
}

/** The stamped block reason: open/cap always named, shadow count recounted
 *  alongside (separate learning lane, own cap — it never eats paper slots). */
export function paperCapBlockReason(i: {
  openCount: number; cap: number; configMaxOpen?: number | null;
  envRaw?: string | undefined; shadowOpenCount?: number | null; overCap: boolean;
}): string {
  const env = i.envRaw != null && String(i.envRaw).trim() !== '' ? i.envRaw : 'unset';
  const shadow = i.shadowOpenCount != null ? `, shadow open ${i.shadowOpenCount} (separate lane, not counted)` : '';
  return `paper cap block: open ${i.openCount}/${i.cap}${i.overCap ? ' — already over cap, hard block until closes bring it down' : ' — slots full, no flat trade to evict'} (config maxOpenTrades=${i.configMaxOpen ?? 'none'}, CRYPTO_PAPER_MAX_OPEN=${env}${shadow})`;
}
