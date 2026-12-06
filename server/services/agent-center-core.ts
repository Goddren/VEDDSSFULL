import { timingSafeEqual } from 'crypto';

/* ─── Agent Center Dashboard — core (Dec 5, 2026) ──────────────────────────
   Spec: workspace/vedd-ambassador-sales-team/AGENT-CENTER-DASHBOARD-SPEC.md.
   The daily Agent Center report (email + chat today) becomes a page in the
   app. The numbers live OUTSIDE the app (G's tracker files), so the app
   stores PUBLISHED daily snapshots (agent_center_reports, one row per
   date) and renders them verbatim — it never invents, estimates, or
   recomputes a number the report didn't publish. This module holds the
   pure logic: the access rule, the ingest-token check, snapshot
   validation, attainment math (done HERE, server-side, so the page shows
   exactly what the emailed report shows), and the honest empty-state
   pick. Kill switch: AGENT_CENTER_DASH=off (enforced in the router). */

/** Ambassador tiers allowed into the Agent Center. ONE named constant —
 *  Chris widens or narrows access with a one-line change here. Tier names
 *  come from AMBASSADOR_TIERS in shared/token-rewards.ts (Bronze → Silver
 *  → Gold → Platinum), resolved from the member's real referral record. */
export const AGENT_CENTER_TIERS: readonly string[] = ['Gold', 'Platinum'];

/** The access rule, in one place: admins always; ambassadors only at the
 *  tiers named in AGENT_CENTER_TIERS; everyone else is out. */
export function decideAgentCenterAccess(input: {
  isAdmin: boolean;
  tierName: string | null | undefined;
}): boolean {
  if (input.isAdmin) return true;
  if (!input.tierName) return false;
  return AGENT_CENTER_TIERS.includes(input.tierName);
}

export function agentCenterEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.AGENT_CENTER_DASH !== 'off';
}

/** Ingest-token check for POST /api/agent-center/report. Constant-time
 *  compare; when AGENT_CENTER_INGEST_TOKEN is unset/empty, token ingest
 *  is DISABLED (returns false for everything) and only an admin session
 *  can publish. */
export function ingestTokenAccepted(
  provided: string | null | undefined,
  envToken: string | undefined,
): boolean {
  if (!envToken) return false;
  if (!provided) return false;
  const a = Buffer.from(String(provided));
  const b = Buffer.from(String(envToken));
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/* ─── Snapshot shape ───────────────────────────────────────────────────────
   Every metric is { value, goal }: value null means the report logged no
   data for it ("no data logged" on the page — never a 0 dressed up as a
   measurement, never an estimate). Goals ride inside the snapshot, so a
   goal change in the daily report flows to the page with no code change. */

export interface AgentCenterMetric {
  value: number | null;
  goal: number | null;
}

export interface AgentCenterQuality {
  responseRatePct: number | null;
  qaScore: number | null;
  qaGoal: number | null;
  followUpsDue: number | null;
  followUpsSent: number | null;
  optOuts: number | null;
}

export interface AgentCenterFunnel {
  found: number | null;
  engaged: number | null;
  warm: number | null;
  dm: number | null;
  reply: number | null;
  free: number | null;
  paidAmbassador: number | null;
}

export interface AgentCenterAgentLine {
  name: string;
  line: string;
}

export interface AgentCenterSprint {
  activePaying: number | null;
  targetSubs: number | null;
  paidToday: number | null;
  rampTargetToday: number | null;
  churnPct: number | null;
}

export interface AgentCenterLesson {
  word: string;
  number: number | null;
  principle: string;
  verse: string;
  quote: string;
}

export interface AgentCenterPulseItem {
  headline: string;
  note: string | null;
}

export interface AgentCenterSnapshot {
  reportDate: string; // YYYY-MM-DD (America/Chicago report day)
  publishedAt: string; // ISO timestamp
  metrics: {
    prospects: AgentCenterMetric;
    touches: AgentCenterMetric;
    qualifiedConversations: AgentCenterMetric;
    freeSignups: AgentCenterMetric;
    paidSignups: AgentCenterMetric;
    ambassadorsRecruited: AgentCenterMetric;
  };
  quality: AgentCenterQuality;
  funnel: AgentCenterFunnel;
  agents: AgentCenterAgentLine[];
  sprint: AgentCenterSprint;
  lesson: AgentCenterLesson | null;
  pulse: AgentCenterPulseItem[];
  notes: string;
}

export const WALLBOARD_KEYS = [
  'prospects',
  'touches',
  'qualifiedConversations',
  'freeSignups',
  'paidSignups',
  'ambassadorsRecruited',
] as const;

export const FUNNEL_STAGES: { key: keyof AgentCenterFunnel; label: string }[] = [
  { key: 'found', label: 'Found' },
  { key: 'engaged', label: 'Engaged' },
  { key: 'warm', label: 'Warm' },
  { key: 'dm', label: 'DM conversation' },
  { key: 'reply', label: 'Reply' },
  { key: 'free', label: 'Free signup' },
  { key: 'paidAmbassador', label: 'Paid / Ambassador' },
];

/* ─── Attainment (server-side, so the page can't drift from the report) ── */

/** % of goal, rounded; null when either side is missing or the goal is 0
 *  (a % against no goal is not a number the report published). */
export function attainmentPct(m: AgentCenterMetric): number | null {
  if (m.value == null || m.goal == null || m.goal <= 0) return null;
  return Math.round((m.value / m.goal) * 100);
}

export interface AgentCenterMetricView extends AgentCenterMetric {
  attainmentPct: number | null;
}

export interface AgentCenterReportView extends Omit<AgentCenterSnapshot, 'metrics' | 'sprint'> {
  metrics: Record<(typeof WALLBOARD_KEYS)[number], AgentCenterMetricView>;
  sprint: AgentCenterSprint & { progressPct: number | null };
}

/** The snapshot, plus the derived percentages the wallboard renders. The
 *  derivation happens here and only here — the client prints it. */
export function toReportView(s: AgentCenterSnapshot): AgentCenterReportView {
  const metrics = {} as Record<(typeof WALLBOARD_KEYS)[number], AgentCenterMetricView>;
  for (const k of WALLBOARD_KEYS) {
    metrics[k] = { ...s.metrics[k], attainmentPct: attainmentPct(s.metrics[k]) };
  }
  const progressPct =
    s.sprint.activePaying != null && s.sprint.targetSubs != null && s.sprint.targetSubs > 0
      ? Math.round((s.sprint.activePaying / s.sprint.targetSubs) * 100)
      : null;
  return { ...s, metrics, sprint: { ...s.sprint, progressPct } };
}

/* ─── Validation / normalization of an ingest payload ─────────────────────
   Strict about shape, silent about nothing: a bad payload is rejected
   with a reason. A MISSING metric is not an error — it normalizes to
   { value: null, goal: null } ("no data logged"), because a report day
   with nothing logged is a real day. Numbers are never filled in. */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isReportDate(s: unknown): s is string {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function numOrNull(v: unknown, field: string): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) {
    throw new Error(`${field} must be a non-negative number or null`);
  }
  return v;
}

function metricOrEmpty(v: unknown, field: string): AgentCenterMetric {
  if (v === null || v === undefined) return { value: null, goal: null };
  if (typeof v !== 'object') throw new Error(`${field} must be an object`);
  const o = v as Record<string, unknown>;
  return { value: numOrNull(o.value, `${field}.value`), goal: numOrNull(o.goal, `${field}.goal`) };
}

function strOr(v: unknown, fallback: string, max: number): string {
  if (typeof v !== 'string') return fallback;
  return v.slice(0, max);
}

export function validateSnapshotInput(
  body: any,
  now: Date = new Date(),
): { ok: true; snapshot: AgentCenterSnapshot } | { ok: false; error: string } {
  try {
    if (!body || typeof body !== 'object') return { ok: false, error: 'Body must be a JSON object' };
    if (!isReportDate(body.reportDate)) {
      return { ok: false, error: 'reportDate must be a real date as YYYY-MM-DD' };
    }
    let publishedAt = now.toISOString();
    if (body.publishedAt !== undefined && body.publishedAt !== null) {
      const t = Date.parse(String(body.publishedAt));
      if (!Number.isFinite(t)) return { ok: false, error: 'publishedAt must be an ISO timestamp' };
      publishedAt = new Date(t).toISOString();
    }
    const m = (body.metrics ?? {}) as Record<string, unknown>;
    const metrics = {} as AgentCenterSnapshot['metrics'];
    for (const k of WALLBOARD_KEYS) metrics[k] = metricOrEmpty(m[k], `metrics.${k}`);

    const q = (body.quality ?? {}) as Record<string, unknown>;
    const quality: AgentCenterQuality = {
      responseRatePct: numOrNull(q.responseRatePct, 'quality.responseRatePct'),
      qaScore: numOrNull(q.qaScore, 'quality.qaScore'),
      qaGoal: numOrNull(q.qaGoal, 'quality.qaGoal'),
      followUpsDue: numOrNull(q.followUpsDue, 'quality.followUpsDue'),
      followUpsSent: numOrNull(q.followUpsSent, 'quality.followUpsSent'),
      optOuts: numOrNull(q.optOuts, 'quality.optOuts'),
    };

    const f = (body.funnel ?? {}) as Record<string, unknown>;
    const funnel: AgentCenterFunnel = {
      found: numOrNull(f.found, 'funnel.found'),
      engaged: numOrNull(f.engaged, 'funnel.engaged'),
      warm: numOrNull(f.warm, 'funnel.warm'),
      dm: numOrNull(f.dm, 'funnel.dm'),
      reply: numOrNull(f.reply, 'funnel.reply'),
      free: numOrNull(f.free, 'funnel.free'),
      paidAmbassador: numOrNull(f.paidAmbassador, 'funnel.paidAmbassador'),
    };

    const agentsRaw = Array.isArray(body.agents) ? body.agents : [];
    const agents: AgentCenterAgentLine[] = agentsRaw.slice(0, 12).map((a: any, i: number) => {
      if (!a || typeof a !== 'object' || typeof a.name !== 'string' || typeof a.line !== 'string') {
        throw new Error(`agents[${i}] must be { name, line } strings`);
      }
      return { name: a.name.slice(0, 60), line: a.line.slice(0, 500) };
    });

    const sp = (body.sprint ?? {}) as Record<string, unknown>;
    const sprint: AgentCenterSprint = {
      activePaying: numOrNull(sp.activePaying, 'sprint.activePaying'),
      targetSubs: numOrNull(sp.targetSubs, 'sprint.targetSubs'),
      paidToday: numOrNull(sp.paidToday, 'sprint.paidToday'),
      rampTargetToday: numOrNull(sp.rampTargetToday, 'sprint.rampTargetToday'),
      churnPct: numOrNull(sp.churnPct, 'sprint.churnPct'),
    };

    let lesson: AgentCenterLesson | null = null;
    if (body.lesson !== null && body.lesson !== undefined) {
      const l = body.lesson as Record<string, unknown>;
      if (typeof l !== 'object') return { ok: false, error: 'lesson must be an object or null' };
      lesson = {
        word: strOr(l.word, '', 120),
        number: numOrNull(l.number, 'lesson.number'),
        principle: strOr(l.principle, '', 120),
        verse: strOr(l.verse, '', 120),
        quote: strOr(l.quote, '', 600),
      };
    }

    const pulseRaw = Array.isArray(body.pulse) ? body.pulse : [];
    const pulse: AgentCenterPulseItem[] = pulseRaw.slice(0, 20).map((p: any, i: number) => {
      if (typeof p === 'string') return { headline: p.slice(0, 300), note: null };
      if (!p || typeof p !== 'object' || typeof p.headline !== 'string') {
        throw new Error(`pulse[${i}] must be a headline string or { headline, note }`);
      }
      return { headline: p.headline.slice(0, 300), note: typeof p.note === 'string' ? p.note.slice(0, 300) : null };
    });

    return {
      ok: true,
      snapshot: {
        reportDate: body.reportDate,
        publishedAt,
        metrics,
        quality,
        funnel,
        agents,
        sprint,
        lesson,
        pulse,
        notes: strOr(body.notes, '', 5000),
      },
    };
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Invalid snapshot' };
  }
}

/* ─── Dates + the honest empty-state pick ───────────────────────────────── */

/** The report day in America/Chicago (the report lands 8 PM CT). */
export function chicagoToday(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export interface DisplayPick<T> {
  report: T | null;
  /** True when the shown report IS today's — false means the page labels
   *  it as a prior day (today's hasn't published yet). */
  isToday: boolean;
  /** False when a specific ?date= was asked for and no snapshot exists
   *  for it — the page says so instead of silently swapping days. */
  requestedFound: boolean;
}

/** rowsDesc: snapshots sorted newest first. */
export function pickDisplayReport<T extends { reportDate: string }>(
  rowsDesc: T[],
  today: string,
  requestedDate?: string | null,
): DisplayPick<T> {
  if (requestedDate) {
    const found = rowsDesc.find((r) => r.reportDate === requestedDate) || null;
    return { report: found, isToday: !!found && found.reportDate === today, requestedFound: !!found };
  }
  const latest = rowsDesc[0] || null;
  return { report: latest, isToday: !!latest && latest.reportDate === today, requestedFound: true };
}

export interface AgentCenterHistoryDay {
  date: string;
  paid: number | null;
  ambassadors: number | null;
}

/** History strip summaries — date + paid + ambassadors, pulled from the
 *  snapshot's own metrics (nulls stay null: no data logged that day). */
export function summarizeHistory(rows: AgentCenterSnapshot[]): AgentCenterHistoryDay[] {
  return rows.map((r) => ({
    date: r.reportDate,
    paid: r.metrics.paidSignups.value,
    ambassadors: r.metrics.ambassadorsRecruited.value,
  }));
}
