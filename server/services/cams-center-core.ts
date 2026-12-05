/* ─── Cams Center — core read-model helpers (Dec 4, 2026) ────────────────
   Spec: goals/veddbuild-app-and-content-studio-improvements/files/
   CAMS-CENTER-SPEC.md. Pure functions only (no DB, no env) so the check
   script can pin the math: lane status is DERIVED from real last-activity
   timestamps, totals are computed from real resolved rows only, and an
   empty lane renders an honest empty state. Nothing here invents a
   number — if a lane produced nothing, the panel says so. */

export type LaneStatus = 'scanning' | 'idle' | 'off';

export interface CamsOpenRow {
  symbol: string;
  direction: string | null;
  entry: number | null;
  /** Formatted entry for cent-priced lanes (e.g. "62¢"). Wins over entry. */
  entryLabel: string | null;
  /** Real current price move since entry, where the table keeps a live mark. */
  currentPct: number | null;
  /** Best favourable move so far, where the table tracks excursion. */
  bestPct: number | null;
  note: string | null;
  openedAt: string | null;
  ageMin: number | null;
}

export interface CamsResolvedRow {
  symbol: string;
  direction: string | null;
  result: 'win' | 'loss' | 'flat';
  returnPct: number | null;
  rMultiple: number | null;
  exitReason: string | null;
  closedAt: string | null;
}

export interface CamsTotals {
  open: number;
  resolved: number;
  wins: number;
  winRatePct: number | null;
  avgR: number | null;
  avgPct: number | null;
}

export interface CamsBook {
  id: string;
  title: string;
  totals: CamsTotals;
  open: CamsOpenRow[];
  recent: CamsResolvedRow[];
}

export interface CamsFeedItem {
  kind: string;
  text: string;
  at: string | null;
}

export interface CamsSubfeed {
  id: string;
  title: string;
  status: LaneStatus;
  statusLabel: string;
  lastActivityAt: string | null;
  totals: CamsTotals;
  latest: CamsResolvedRow | null;
}

export interface CamsPanel {
  id: string;
  title: string;
  subtitle: string;
  status: LaneStatus;
  statusLabel: string;
  lastActivityAt: string | null;
  /** True when the lane could not be read at all — the wall still renders. */
  unavailable: boolean;
  /** True when the lane read fine but has produced nothing yet. */
  empty: boolean;
  emptyNote: string | null;
  /** Honest structural note (e.g. a lane with no practice book of its own). */
  note: string | null;
  totals: CamsTotals;
  books: CamsBook[];
  subfeeds: CamsSubfeed[];
  feed: CamsFeedItem[];
  stats: { label: string; value: string }[];
}

export const SCANNING_WINDOW_MS = 20 * 60_000;
export const IDLE_WINDOW_MS = 24 * 3_600_000;

/** Status comes from the lane's real last-activity timestamp, never a
 *  hard-coded light: fresh activity = scanning, same-day = quiet, older
 *  or never = off. */
export function deriveLaneStatus(lastActivityAt: string | null, nowMs: number): LaneStatus {
  if (!lastActivityAt) return 'off';
  const t = Date.parse(lastActivityAt);
  if (!Number.isFinite(t)) return 'off';
  const age = nowMs - t;
  if (age <= SCANNING_WINDOW_MS) return 'scanning';
  if (age <= IDLE_WINDOW_MS) return 'idle';
  return 'off';
}

/** Status is always carried as words too — never colour-only. */
export function laneStatusLabel(status: LaneStatus, lastActivityAt: string | null): string {
  if (status === 'scanning') return 'Scanning now';
  if (status === 'idle') return 'Quiet right now';
  return lastActivityAt ? 'Off — nothing recent' : 'No activity yet';
}

export function resultOf(returnPct: number | null, rMultiple: number | null): 'win' | 'loss' | 'flat' {
  const v = rMultiple ?? returnPct;
  if (v == null || !Number.isFinite(v) || v === 0) return 'flat';
  return v > 0 ? 'win' : 'loss';
}

/** Totals from resolved rows only. Averages skip NULLs instead of
 *  treating a missing R as a zero — a missing number is not a result. */
export function summarizeResolved(
  rows: { returnPct: number | null; rMultiple: number | null }[],
  openCount: number,
): CamsTotals {
  const resolved = rows.length;
  const wins = rows.filter((r) => resultOf(r.returnPct, r.rMultiple) === 'win').length;
  const rs = rows.map((r) => r.rMultiple).filter((v): v is number => v != null && Number.isFinite(v));
  const ps = rows.map((r) => r.returnPct).filter((v): v is number => v != null && Number.isFinite(v));
  return {
    open: openCount,
    resolved,
    wins,
    winRatePct: resolved > 0 ? Math.round((wins / resolved) * 1000) / 10 : null,
    avgR: rs.length ? Math.round((rs.reduce((a, b) => a + b, 0) / rs.length) * 100) / 100 : null,
    avgPct: ps.length ? Math.round((ps.reduce((a, b) => a + b, 0) / ps.length) * 100) / 100 : null,
  };
}

export function ageMinutes(openedAt: string | null, nowMs: number): number | null {
  if (!openedAt) return null;
  const t = Date.parse(openedAt);
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.round((nowMs - t) / 60_000));
}

export function truncate(text: string | null | undefined, max = 140): string | null {
  if (!text) return null;
  const s = String(text).replace(/\s+/g, ' ').trim();
  if (!s) return null;
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

type PanelBase = Partial<CamsPanel> & Pick<CamsPanel, 'id' | 'title' | 'subtitle'>;

const ZERO_TOTALS: CamsTotals = { open: 0, resolved: 0, wins: 0, winRatePct: null, avgR: null, avgPct: null };

/** An honest empty panel: the lane exists, it just has produced nothing
 *  the user can look at yet — say that, in plain words. */
export function emptyPanel(base: PanelBase): CamsPanel {
  const lastActivityAt = base.lastActivityAt ?? null;
  const status = deriveLaneStatus(lastActivityAt, Date.now());
  return {
    note: null, emptyNote: null,
    ...base,
    lastActivityAt,
    status,
    statusLabel: laneStatusLabel(status, lastActivityAt),
    unavailable: false,
    empty: true,
    totals: base.totals ?? ZERO_TOTALS,
    books: base.books ?? [],
    subfeeds: base.subfeeds ?? [],
    feed: base.feed ?? [],
    stats: base.stats ?? [],
  };
}

export function unavailablePanel(base: PanelBase): CamsPanel {
  return {
    note: null,
    ...base,
    lastActivityAt: base.lastActivityAt ?? null,
    status: 'off',
    statusLabel: 'Could not be read',
    unavailable: true,
    empty: true,
    emptyNote: 'This lane could not be read just now. The rest of the wall is live — this one will catch up on the next refresh.',
    totals: ZERO_TOTALS,
    books: [],
    subfeeds: [],
    feed: [],
    stats: [],
  };
}
