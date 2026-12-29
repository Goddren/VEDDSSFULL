// ─────────────────────────────────────────────────────────────────────────────
// Canonical FX session labels.
//
// WHY THIS EXISTS: the brain STORES sessions as 'Asian' | 'London' | 'NY' |
// 'Late' (runBrainLearning's sessions array), while every gate that reads it
// computes 'Asian' | 'London' | 'New York' | 'Late NY'. So
//
//     k.topSessions.find(s => s.session === 'New York')
//
// never matched, and the brain's session rule was structurally dead for
// 13:00-24:00 UTC — the entire New York session, where this account does most
// of its damage. Gate 2e had never blocked a single trade in its lifetime:
// zero rows in mt5_confirm_diag with a 'Brain:' gate_block, all-time.
//
// Compare through canonSession() on BOTH sides rather than by string equality.
// Deliberately does NOT change what the brain stores: other consumers read
// those labels, and a lookup-side fix cannot break them.
// ─────────────────────────────────────────────────────────────────────────────

export type CanonicalSession = 'Asian' | 'London' | 'New York' | 'Late NY';

/** Canonical windows (UTC): Asian 00-07, London 07-13, New York 13-20,
 *  Late NY 20-24. Asian = 6PM-1AM CST. This is THE session definition
 *  for labeling/stamping/audit (candidate-stamps stampSession,
 *  ruler-audit fxSession, asian-shadow lane all derive from it).
 *  Legacy labels map by UTC hour, never raw: fx-models sessionFor
 *  'Asian' meant 21-07 (incl. Late NY) and 'London/NY overlap' meant
 *  12-16; old candidate stamps used pre_london 00-08. Those producers
 *  keep their behavior (day-type scoring, lesson slices, stored rows)
 *  — only the label readers align. Live Gate 4 (EUR/GBP/CHF Asian
 *  scalp block, live-trading-engine) keeps its own 00-07 check and is
 *  unchanged by this mapping. */
export const SESSION_WINDOWS_UTC = {
  Asian: '00:00-07:00 UTC', London: '07:00-13:00 UTC',
  'New York': '13:00-20:00 UTC', 'Late NY': '20:00-24:00 UTC',
} as const;

/** Session for a UTC hour. The single definition — do not re-derive inline. */
export function sessionForHour(hourUtc: number): CanonicalSession {
  const h = Number(hourUtc);
  if (!isFinite(h)) return 'Asian';
  return h < 7 ? 'Asian' : h < 13 ? 'London' : h < 20 ? 'New York' : 'Late NY';
}

/**
 * Normalise any spelling the codebase has ever used to one canonical label.
 * Falls back to the hour when the value is missing or unrecognised.
 */
export function canonSession(value: any, hourUtc?: number | null): CanonicalSession | null {
  const raw = String(value ?? '').trim().toLowerCase();
  if (raw === 'ny' || raw === 'new york' || raw === 'newyork' || raw === 'new-york') return 'New York';
  if (raw === 'late' || raw === 'late ny' || raw === 'latency' || raw === 'late-ny' || raw === 'lateny') return 'Late NY';
  if (raw === 'asian' || raw === 'asia' || raw === 'tokyo' || raw === 'pre-london' || raw === 'pre_london') return 'Asian';
  if (raw === 'london' || raw === 'europe' || raw === 'eu') return 'London';
  if (hourUtc == null || !isFinite(Number(hourUtc))) return null;
  return sessionForHour(Number(hourUtc));
}

/** True when two session labels mean the same session, whatever their spelling. */
export function sameSession(a: any, b: any): boolean {
  const ca = canonSession(a);
  const cb = canonSession(b);
  return ca != null && cb != null && ca === cb;
}
