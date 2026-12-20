import { Router, Request, Response, NextFunction } from 'express';
import { pool, db } from '../db';
import { users } from '@shared/schema';
import { eq } from 'drizzle-orm';
import { resolveAmbassadorTier } from '@shared/token-rewards';
import {
  AgentCenterSnapshot,
  agentCenterEnabled,
  chicagoToday,
  decideAgentCenterAccess,
  ingestTokenAccepted,
  isReportDate,
  pickDisplayReport,
  summarizeHistory,
  toReportView,
  validateSnapshotInput,
} from '../services/agent-center-core';
import { getCampaignStats } from '../services/campaign-tracking';
import { getSeminarStats } from '../services/seminar-registration';
import { EARN_YOUR_WAY_LINKS } from '@shared/campaign-tracking';

/* ─── Agent Center Dashboard (Dec 5, 2026) ─────────────────────────────────
   Spec: workspace/vedd-ambassador-sales-team/AGENT-CENTER-DASHBOARD-SPEC.md.
   The daily Agent Center report as a living page. READ-ONLY for members:
   the only write is the ingest endpoint the daily-report job publishes
   through. Numbers come ONLY from published snapshots in
   agent_center_reports — the app never invents them. Access is
   server-side with no exceptions: admins (users.is_admin — the same
   check the owner-only leads pool uses, server/routes/vedd-token.ts) OR
   ambassadors at the tiers in AGENT_CENTER_TIERS, resolved from the
   member's real referral record (completed/credited referrals →
   resolveAmbassadorTier, the same source the tier-credit scheduler
   grades by). Kill switch: AGENT_CENTER_DASH=off. */

const router = Router();

let reportsEnsured = false;
async function ensureReportsTable(): Promise<void> {
  if (reportsEnsured) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS agent_center_reports (
      id serial PRIMARY KEY,
      report_date date NOT NULL UNIQUE,
      metrics jsonb NOT NULL DEFAULT '{}'::jsonb,
      quality jsonb NOT NULL DEFAULT '{}'::jsonb,
      funnel jsonb NOT NULL DEFAULT '{}'::jsonb,
      agents jsonb NOT NULL DEFAULT '[]'::jsonb,
      sprint jsonb NOT NULL DEFAULT '{}'::jsonb,
      lesson jsonb,
      pulse jsonb NOT NULL DEFAULT '[]'::jsonb,
      notes text NOT NULL DEFAULT '',
      published_at timestamptz NOT NULL DEFAULT now(),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    )`);
  reportsEnsured = true;
}

interface AccessInfo {
  authed: boolean;
  isAdmin: boolean;
  tierName: string | null;
  allowed: boolean;
}

/** Who is asking: session → admin flag (users.is_admin) + ambassador tier
 *  from the real referral record (referrals completed/credited count →
 *  AMBASSADOR_TIERS ladder). Unauthenticated requests resolve to
 *  authed:false rather than throwing, so /access can answer for the nav. */
async function resolveAccess(req: Request): Promise<AccessInfo> {
  if (!req.isAuthenticated()) {
    return { authed: false, isAdmin: false, tierName: null, allowed: false };
  }
  const userId = (req.user as any).id;
  const [user] = await db
    .select({ isAdmin: users.isAdmin })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  const isAdmin = !!user?.isAdmin;
  let tierName: string | null = null;
  if (!isAdmin) {
    const res = await pool.query(
      `SELECT count(*)::int AS cnt FROM referrals
        WHERE referrer_id = $1 AND status IN ('completed', 'credited')`,
      [userId],
    );
    tierName = resolveAmbassadorTier(Number(res.rows[0]?.cnt ?? 0))?.name ?? null;
  }
  return { authed: true, isAdmin, tierName, allowed: decideAgentCenterAccess({ isAdmin, tierName }) };
}

async function requireAgentCenterAccess(req: Request, res: Response, next: NextFunction) {
  if (!agentCenterEnabled()) {
    return res.json({ enabled: false });
  }
  if (!req.isAuthenticated()) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  const access = await resolveAccess(req);
  if (!access.allowed) {
    return res.status(403).json({ error: 'Agent Center access requires an admin account or Gold / Platinum ambassador status' });
  }
  (req as any).agentCenterAccess = access;
  next();
}

function rowToSnapshot(r: any): AgentCenterSnapshot {
  const j = (v: any, fallback: any) => {
    if (v == null) return fallback;
    return typeof v === 'string' ? JSON.parse(v) : v;
  };
  const raw = {
    reportDate: typeof r.report_date === 'string' ? r.report_date : new Date(r.report_date).toISOString().slice(0, 10),
    publishedAt: r.published_at ? new Date(r.published_at).toISOString() : new Date(r.created_at).toISOString(),
    metrics: j(r.metrics, {}),
    quality: j(r.quality, {}),
    funnel: j(r.funnel, {}),
    agents: j(r.agents, []),
    sprint: j(r.sprint, {}),
    lesson: j(r.lesson, null),
    pulse: j(r.pulse, []),
    notes: r.notes ?? '',
  };
  /* Re-normalize through the same validator the ingest path uses, so a
     stored row always reaches the page in the full snapshot shape (any
     missing block reads as "no data logged", never a render crash). */
  const parsed = validateSnapshotInput(raw);
  return parsed.ok ? parsed.snapshot : (raw as AgentCenterSnapshot);
}

/* The live tile: numbers the APP knows first-hand (today's leads, today's
   new accounts — America/Chicago day). Kept in its own block, labeled on
   the page as live-from-the-app, and NEVER blended into the published
   report's numbers. A source that can't be read omits the tile entirely
   rather than showing a dressed-up zero. */
async function readLiveTile(): Promise<{ leadsToday: number; signupsToday: number } | null> {
  try {
    const leads = await pool.query(
      `SELECT count(*)::int AS cnt FROM vedd_leads
        WHERE (created_at AT TIME ZONE 'America/Chicago')::date
            = (now() AT TIME ZONE 'America/Chicago')::date`,
    );
    const signups = await pool.query(
      `SELECT count(*)::int AS cnt FROM users
        WHERE (created_at AT TIME ZONE 'America/Chicago')::date
            = (now() AT TIME ZONE 'America/Chicago')::date`,
    );
    return { leadsToday: Number(leads.rows[0]?.cnt ?? 0), signupsToday: Number(signups.rows[0]?.cnt ?? 0) };
  } catch {
    return null;
  }
}

/* Nav gate: is the Agent Center on, and may this member see it? Answers
   200 for everyone (no numbers in this payload) so the header and mobile
   nav can simply not render the link for anyone else. */
router.get('/access', async (req: Request, res: Response) => {
  try {
    if (!agentCenterEnabled()) return res.json({ enabled: false, allowed: false });
    const access = await resolveAccess(req);
    res.json({ enabled: true, allowed: access.allowed });
  } catch (err: any) {
    console.error('[agent-center access]', err);
    res.json({ enabled: agentCenterEnabled(), allowed: false });
  }
});

/* The report read: latest snapshot + up to 14 prior days as summaries.
   ?date=YYYY-MM-DD views one specific day. No snapshot for today → the
   most recent prior day, labeled by its date (isToday:false) — the page
   says today's lands at 8 PM CT. */
router.get('/report', requireAgentCenterAccess, async (req: Request, res: Response) => {
  try {
    if (!agentCenterEnabled()) return; // middleware already answered
    await ensureReportsTable();
    const requested = typeof req.query.date === 'string' ? req.query.date : null;
    if (requested !== null && !isReportDate(requested)) {
      return res.status(400).json({ error: 'date must be YYYY-MM-DD' });
    }
    const { rows } = await pool.query(
      `SELECT report_date, metrics, quality, funnel, agents, sprint, lesson, pulse, notes, published_at, created_at
         FROM agent_center_reports
        ORDER BY report_date DESC
        LIMIT 60`,
    );
    const snapshots = rows.map(rowToSnapshot);
    const today = chicagoToday();
    const pick = pickDisplayReport(snapshots, today, requested);
    const history = summarizeHistory(snapshots.filter((s) => !pick.report || s.reportDate !== pick.report.reportDate)).slice(0, 14);
    const live = await readLiveTile();
    res.json({
      enabled: true,
      today,
      requestedDate: requested,
      requestedFound: pick.requestedFound,
      isToday: pick.isToday,
      report: pick.report ? toReportView(pick.report) : null,
      history,
      live,
    });
  } catch (err: any) {
    console.error('[agent-center report]', err);
    res.status(500).json({ error: 'Failed to load the Agent Center report' });
  }
});

/* Ingest: the daily-report job publishes the snapshot it already compiled.
   Admin session OR the dedicated ingest token (header
   x-agent-center-token; constant-time compare; token disabled when the
   env is unset). Upsert by date — re-publishing a date corrects it. */
router.post('/report', async (req: Request, res: Response) => {
  try {
    if (!agentCenterEnabled()) {
      return res.status(403).json({ error: 'Agent Center is turned off right now.' });
    }
    const tokenOk = ingestTokenAccepted(
      (req.headers['x-agent-center-token'] as string) || null,
      process.env.AGENT_CENTER_INGEST_TOKEN,
    );
    let sessionAdmin = false;
    if (!tokenOk) {
      if (!req.isAuthenticated()) {
        return res.status(401).json({ error: 'Not authenticated' });
      }
      const access = await resolveAccess(req);
      sessionAdmin = access.isAdmin;
      if (!sessionAdmin) {
        return res.status(403).json({ error: 'Publishing a report requires an admin account or the ingest token' });
      }
    }
    const parsed = validateSnapshotInput(req.body || {});
    if (!parsed.ok) {
      return res.status(400).json({ error: parsed.error });
    }
    await ensureReportsTable();
    const s = parsed.snapshot;
    await pool.query(
      `INSERT INTO agent_center_reports
         (report_date, metrics, quality, funnel, agents, sprint, lesson, pulse, notes, published_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (report_date) DO UPDATE SET
         metrics = EXCLUDED.metrics,
         quality = EXCLUDED.quality,
         funnel = EXCLUDED.funnel,
         agents = EXCLUDED.agents,
         sprint = EXCLUDED.sprint,
         lesson = EXCLUDED.lesson,
         pulse = EXCLUDED.pulse,
         notes = EXCLUDED.notes,
         published_at = EXCLUDED.published_at,
         updated_at = now()`,
      [
        s.reportDate,
        JSON.stringify(s.metrics),
        JSON.stringify(s.quality),
        JSON.stringify(s.funnel),
        JSON.stringify(s.agents),
        JSON.stringify(s.sprint),
        s.lesson ? JSON.stringify(s.lesson) : null,
        JSON.stringify(s.pulse),
        s.notes,
        s.publishedAt,
      ],
    );
    res.json({ ok: true, reportDate: s.reportDate });
  } catch (err: any) {
    console.error('[agent-center ingest]', err);
    res.status(500).json({ error: 'Failed to publish the report' });
  }
});

/* Campaign Captain funnel (Dec 20, 2026): per-campaign views -> signups ->
   first lesson -> paid, counted live from page_views + first-touch signup
   source. ADMIN-ONLY (signup-source data is owner business data, narrower
   than the Gold/Platinum report audience). ?days=7|30|90, default 30.
   Kill switch CAMPAIGN_TRACKING=off reports enabled:false. */
router.get('/campaigns', requireAgentCenterAccess, async (req: Request, res: Response) => {
  try {
    if (!agentCenterEnabled()) return; // middleware already answered
    const access = (req as any).agentCenterAccess as AccessInfo | undefined;
    if (!access?.isAdmin) {
      return res.status(403).json({ error: 'Campaign numbers are admin-only' });
    }
    const daysRaw = Number(req.query.days ?? 30);
    const days = [7, 30, 90].includes(daysRaw) ? daysRaw : 30;
    const stats = await getCampaignStats(days);
    res.json({ ...stats, links: EARN_YOUR_WAY_LINKS });
  } catch (err: any) {
    console.error('[agent-center campaigns]', err);
    res.status(500).json({ error: 'Failed to load campaign numbers' });
  }
});

/* VEDD Beginner Night registrations (Dec 20, 2026): seat + waitlist counts
   for /seminar, counted live from seminar_registrations. ADMIN-ONLY (the
   list is owner business data, same gate as Campaign Captain numbers).
   Counts only — no names or emails leave through here. Kill switch
   SEMINAR_REGISTRATION=off reports enabled:false; counts still read. */
router.get('/seminar', requireAgentCenterAccess, async (req: Request, res: Response) => {
  try {
    if (!agentCenterEnabled()) return; // middleware already answered
    const access = (req as any).agentCenterAccess as AccessInfo | undefined;
    if (!access?.isAdmin) {
      return res.status(403).json({ error: 'Seminar numbers are admin-only' });
    }
    const stats = await getSeminarStats();
    res.json(stats);
  } catch (err: any) {
    console.error('[agent-center seminar]', err);
    res.status(500).json({ error: 'Failed to load seminar numbers' });
  }
});

export default router;
