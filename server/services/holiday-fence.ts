// ─────────────────────────────────────────────────────────────────────────────
// FX holiday fence (Dec 23, 2026 — Chris tap).
//
// No NEW FX entries on thin holiday tape: Dec 24–25, 2026 and
// Dec 31, 2026 – Jan 1, 2027, by America/Chicago calendar date (Chris's
// timezone; the fence flips at Chicago midnight, not UTC). Scan, shadow
// recording, and brain grading keep running — turned-away setups are
// shadow-recorded + counterfactual-logged so the brain still grades what
// the fence refused. Open positions are still managed/exited (exits never
// come through the entry gates this fences). Outside these dates nothing
// changes: rescue ≥88, confidence, MTF/H4 all untouched.
// Kill switch: HOLIDAY_FENCE=off.
// ─────────────────────────────────────────────────────────────────────────────

export const HOLIDAY_FENCE_DATES_CT = [
  '2026-12-24',
  '2026-12-25',
  '2026-12-31',
  '2027-01-01',
] as const;

export interface HolidayFenceState {
  /** Kill switch: false only when HOLIDAY_FENCE=off. */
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
  const enabled = process.env.HOLIDAY_FENCE !== 'off';
  const ctDate = ctDateString(now);
  const fenced = enabled && (HOLIDAY_FENCE_DATES_CT as readonly string[]).includes(ctDate);
  const label = !enabled
    ? 'Holiday fence OFF (HOLIDAY_FENCE=off) — FX entries follow the normal gates, including Dec 24–25 + Dec 31–Jan 1.'
    : fenced
      ? `🎄 HOLIDAY FENCE ACTIVE (${ctDate} America/Chicago) — no new FX entries today; scan/shadow/brain grading keep learning, open positions still managed and exited. Fenced dates: Dec 24–25, 2026 + Dec 31, 2026–Jan 1, 2027 (Chicago dates).`
      : `Holiday fence armed — no new FX entries Dec 24–25, 2026 + Dec 31, 2026–Jan 1, 2027 (America/Chicago dates); today (${ctDate} CT) entries follow the normal gates.`;
  return { enabled, fenced, ctDate, timezone: 'America/Chicago', dates: HOLIDAY_FENCE_DATES_CT, label };
}

/** Entry-gate check: true = refuse this new FX entry. */
export function isHolidayFenced(now: Date = new Date()): boolean {
  return holidayFenceState(now).fenced;
}
