// ─────────────────────────────────────────────────────────────────────────────
// Polymarket loops — STOPPED Dec 24, 2026, 7:22 AM CT (Chris: "Hold the
// Polymarket just stop for now" → "Stop Polymarket loops, keep data").
//
// Every Polymarket loop is OFF BY DEFAULT: the boot-started shadow lane
// (polymarket-shadow), the Polymarket US engine (polymarket-us), and the
// autonomous Polymarket engine (polymarket-autonomous) do not start, do
// not restore from engine_run_state, and refuse manual scans. Tables,
// rows, brain outcomes, grades and run-state are all KEPT — nothing is
// deleted or rewritten, so re-enabling resumes from the same record.
//
// Re-enable deliberately with POLYMARKET_LOOPS=on (never by accident: any
// other value, or unset, means stopped). This switch does NOT touch
// ENABLE_POLYMARKET / live / auto switches, credentials, or any other
// engine (FX, Kalshi, Sol, crypto untouched).
// ─────────────────────────────────────────────────────────────────────────────

export const POLYMARKET_LOOP_NAMES = [
  'polymarket-shadow',
  'polymarket-us',
  'polymarket-autonomous',
] as const;

export interface PolymarketLoopsState {
  /** True only when POLYMARKET_LOOPS=on (default STOPPED since Dec 24, 2026). */
  enabled: boolean;
  /** True in the default state — loops held at Chris's call. */
  stopped: boolean;
  loops: readonly string[];
  /** Env that re-enables the loops. */
  reEnable: 'POLYMARKET_LOOPS=on';
  /** Plain label for health/panel, honest in both states. */
  label: string;
}

export function polymarketLoopsEnabled(): boolean {
  return process.env.POLYMARKET_LOOPS === 'on';
}

export function polymarketLoopsState(): PolymarketLoopsState {
  const enabled = polymarketLoopsEnabled();
  const label = enabled
    ? 'Polymarket loops ON (POLYMARKET_LOOPS=on) — shadow + US + autonomous loops run under their own gates; live/auto switches untouched.'
    : 'Polymarket loops STOPPED — held Dec 24, 2026 at Chris\'s call. Shadow + US + autonomous loops do not run; tables/data kept. (Re-enable: POLYMARKET_LOOPS=on.)';
  return {
    enabled,
    stopped: !enabled,
    loops: POLYMARKET_LOOP_NAMES,
    reEnable: 'POLYMARKET_LOOPS=on',
    label,
  };
}
