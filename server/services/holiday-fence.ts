// ─────────────────────────────────────────────────────────────────────────────
// FX holiday fence — UNDONE Dec 23, 2026, 9:54 PM CT (Chris: "Undo fence
// completely").
//
// The fence built earlier Dec 23 (no new FX entries Dec 24–25, 2026 +
// Dec 31, 2026–Jan 1, 2027, America/Chicago dates) is now OFF BY DEFAULT:
// FX entries follow the normal gates on every date, holidays included.
// Rescue ≥88, confidence, MTF/H4 and every other threshold are untouched —
// this only removes the date-based entry refusal.
//
// The mechanism stays in code, dormant, so it can be re-armed deliberately
// with HOLIDAY_FENCE=on (never by accident: any other value, or unset,
// means off). Health/panel label says OFF plainly in the default state.
// ─────────────────────────────────────────────────────────────────────────────

export const HOLIDAY_FENCE_DATES_CT = [
  '2026-12-24',
  '2026-12-25',
  '2026-12-31',
  '2027-01-01',
] as const;

export interface HolidayFenceState {
  /** True only when HOLIDAY_FENCE=on (default OFF since Dec 23, 2026). */
  enabled: boolean;
  /** True when enabled AND today (America/Chicago) is a fenced date. */
  fenced: boolean;
  /** Current America/Chicago calendar date, YYYY-MM-DD. */
  ctDate: string;
  timezone: 'America/Chicago';
  dates: readonly string[];
  /** Plain label for health/panel, honest in both states. */
  label: string;
}

/** America/Chicago calendar date (YYYY-MM-DD) for an instant. */
export function ctDateString(now: Date = new Date()): string {
  // en-CA gives YYYY-MM-DD; timeZone pins it to Chicago regardless of
  // the server's own timezone (the box runs UTC).
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

export function holidayFenceState(now: Date = new Date()): HolidayFenceState {
  // Default OFF (Chris undid the fence Dec 23, 2026). Re-arm only with an
  // explicit HOLIDAY_FENCE=on.
  const enabled = process.env.HOLIDAY_FENCE === 'on';
  const ctDate = ctDateString(now);
  const fenced = enabled && (HOLIDAY_FENCE_DATES_CT as readonly string[]).includes(ctDate);
  const label = !enabled
    ? 'Holiday fence OFF — undone Dec 23, 2026. FX entries follow the normal gates every day, including Dec 24–25 + Dec 31–Jan 1. (Re-arm: HOLIDAY_FENCE=on.)'
    : fenced
      ? `🎄 HOLIDAY FENCE ACTIVE (${ctDate} America/Chicago) — no new FX entries today; scan/shadow/brain grading keep learning, open positions still managed and exited. Fenced dates: Dec 24–25, 2026 + Dec 31, 2026–Jan 1, 2027 (Chicago dates).`
      : `Holiday fence armed (HOLIDAY_FENCE=on) — no new FX entries Dec 24–25, 2026 + Dec 31, 2026–Jan 1, 2027 (America/Chicago dates); today (${ctDate} CT) entries follow the normal gates.`;
  return { enabled, fenced, ctDate, timezone: 'America/Chicago', dates: HOLIDAY_FENCE_DATES_CT, label };
}

/** Entry-gate check: true = refuse this new FX entry. Always false while off. */
export function isHolidayFenced(now: Date = new Date()): boolean {
  return holidayFenceState(now).fenced;
}
