import { pool } from "../db";
import {
  CampaignAttribution,
  DIRECT_CAMPAIGN_LABEL,
  conversionPct,
  hasCampaignSignal,
  sanitizeAttribution,
  sanitizePath,
} from "@shared/campaign-tracking";

/* ─── Campaign Captain — server tracking (Dec 20, 2026) ────────────────────
   Measurement first (plan: vedd-marketing-campaign-agent/PLAN.md). Stores:
   - page_views: one row per in-app page view (path + UTM/ref + user id when
     signed in). No IP, no user-agent, no fingerprint.
   - users.signup_utm_* / signup_ref / signup_landing_path /
     signup_attributed_at: first-touch signup source, written once.
   - users.last_login_at: stamped on register + login.
   Raw SQL + lazy ensure, following the home_lat / allow_copiers pattern:
   these columns deliberately stay OUT of the drizzle users schema so auth
   can never select a column that boot DDL has not created yet. Every write
   is fail-open (tracking must never break signup/login/page loads).
   Kill switch: CAMPAIGN_TRACKING=off (writes become no-ops, the dashboard
   endpoint reports enabled:false). Trading lanes untouched. */

export function campaignTrackingEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.CAMPAIGN_TRACKING !== "off";
}

let ensurePromise: Promise<void> | null = null;

export function ensureCampaignTables(): Promise<void> {
  if (!ensurePromise) {
    ensurePromise = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS page_views (
          id serial PRIMARY KEY,
          path text NOT NULL,
          utm_source text,
          utm_medium text,
          utm_campaign text,
          utm_content text,
          utm_term text,
          ref text,
          user_id integer REFERENCES users(id),
          created_at timestamptz NOT NULL DEFAULT now()
        )`);
      await pool.query(
        `CREATE INDEX IF NOT EXISTS idx_page_views_created ON page_views(created_at DESC)`,
      );
      await pool.query(
        `CREATE INDEX IF NOT EXISTS idx_page_views_campaign ON page_views(utm_campaign, created_at DESC)`,
      );
      for (const col of [
        "signup_utm_source text",
        "signup_utm_medium text",
        "signup_utm_campaign text",
        "signup_utm_content text",
        "signup_utm_term text",
        "signup_ref text",
        "signup_landing_path text",
        "signup_attributed_at timestamptz",
        "last_login_at timestamptz",
      ]) {
        await pool.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS ${col}`);
      }
    })().catch((err) => {
      ensurePromise = null; // retry on next call instead of caching a failure
      throw err;
    });
  }
  return ensurePromise;
}

/** Record one page view. Returns false when tracking is off, the path is
 *  not a real in-app path, or the write failed (all non-fatal). */
export async function recordPageView(input: {
  path: unknown;
  attribution: unknown;
  userId: number | null;
}): Promise<boolean> {
  if (!campaignTrackingEnabled()) return false;
  const path = sanitizePath(input.path);
  if (!path || path.startsWith("/api/")) return false;
  const a = sanitizeAttribution(input.attribution);
  try {
    await ensureCampaignTables();
    await pool.query(
      `INSERT INTO page_views (path, utm_source, utm_medium, utm_campaign, utm_content, utm_term, ref, user_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [path, a.utmSource, a.utmMedium, a.utmCampaign, a.utmContent, a.utmTerm, a.ref, input.userId],
    );
    return true;
  } catch (err: any) {
    console.error("[campaign-tracking] page view write failed (non-fatal):", err?.message);
    return false;
  }
}

/** Stamp first-touch signup source on a brand-new user. Written once: the
 *  WHERE clause refuses to overwrite an existing attribution, so a later
 *  login/click can never re-credit the signup. No signal = no stamp, the
 *  user honestly reads as direct/unknown. */
export async function recordSignupAttribution(
  userId: number,
  attribution: unknown,
): Promise<boolean> {
  if (!campaignTrackingEnabled()) return false;
  const a: CampaignAttribution = sanitizeAttribution(attribution);
  if (!hasCampaignSignal(a)) return false;
  try {
    await ensureCampaignTables();
    const res = await pool.query(
      `UPDATE users SET
         signup_utm_source = $2,
         signup_utm_medium = $3,
         signup_utm_campaign = $4,
         signup_utm_content = $5,
         signup_utm_term = $6,
         signup_ref = $7,
         signup_landing_path = $8,
         signup_attributed_at = now()
       WHERE id = $1 AND signup_attributed_at IS NULL`,
      [userId, a.utmSource, a.utmMedium, a.utmCampaign, a.utmContent, a.utmTerm, a.ref, a.landingPath],
    );
    return (res.rowCount ?? 0) > 0;
  } catch (err: any) {
    console.error("[campaign-tracking] signup attribution failed (non-fatal):", err?.message);
    return false;
  }
}

/** Stamp users.last_login_at (register counts as a login — the session
 *  starts there). Fail-open. */
export async function touchLastLogin(userId: number): Promise<void> {
  if (!campaignTrackingEnabled()) return;
  try {
    await ensureCampaignTables();
    await pool.query(`UPDATE users SET last_login_at = now() WHERE id = $1`, [userId]);
  } catch (err: any) {
    console.error("[campaign-tracking] last_login stamp failed (non-fatal):", err?.message);
  }
}

export interface CampaignStatRow {
  campaign: string;
  source: string | null;
  medium: string | null;
  views: number;
  signups: number;
  firstLesson: number | null;
  paid: number;
  viewToSignupPct: number | null;
  signupToLessonPct: number | null;
}

export interface CampaignStats {
  enabled: boolean;
  days: number;
  generatedAt: string;
  totals: {
    views: number;
    signups: number;
    attributedSignups: number;
    firstLesson: number | null;
    paid: number;
    usersWithLastLogin: number;
  };
  campaigns: CampaignStatRow[];
  topPaths: { path: string; views: number }[];
  definitions: string[];
}

/** Per-campaign funnel for the Agent Center card.
 *  - views: page_views rows in window, grouped by utm_campaign/source/medium.
 *  - signups: users created in window, grouped by their FIRST-TOUCH signup
 *    campaign (a view row and a signup row join only through the campaign
 *    label — there is no per-visitor id, by design).
 *  - firstLesson: of those signups, how many have any completed-lesson
 *    record (ambassador training, workforce progress, or 44-day journey).
 *    Null when none of those tables exist to read — never a dressed-up 0.
 *  - paid: of those signups, subscription_status active/trialing WITH a
 *    Stripe/Lemon Squeezy subscription id on file. Token-gated free Premium
 *    (status active, no payment subscription) does NOT count as paid. */
export async function getCampaignStats(days: number): Promise<CampaignStats> {
  const definitions = [
    "Views = page views recorded in-app (path + UTM only; no IP or device data). Tracking starts the day this ships — earlier traffic is not backfilled.",
    "Signups = new accounts grouped by first-touch campaign. Accounts created before tracking show under (direct / none).",
    "First lesson = signup has a completed-lesson record (ambassador training, Initiative course progress, or a completed 44-day journey day).",
    "Paid = active/trialing subscription with a Stripe or Lemon Squeezy subscription on file. Earned free Premium does not count as paid.",
  ];
  if (!campaignTrackingEnabled()) {
    return {
      enabled: false,
      days,
      generatedAt: new Date().toISOString(),
      totals: { views: 0, signups: 0, attributedSignups: 0, firstLesson: null, paid: 0, usersWithLastLogin: 0 },
      campaigns: [],
      topPaths: [],
      definitions,
    };
  }
  await ensureCampaignTables();

  const viewsRes = await pool.query(
    `SELECT coalesce(utm_campaign, $2) AS campaign,
            utm_source AS source, utm_medium AS medium,
            count(*)::int AS views
       FROM page_views
      WHERE created_at >= now() - ($1::int || ' days')::interval
      GROUP BY 1, 2, 3`,
    [days, DIRECT_CAMPAIGN_LABEL],
  );

  // First-lesson sources: only reference tables that actually exist.
  const reg = await pool.query(
    `SELECT to_regclass('public.ambassador_training_progress') AS amb,
            to_regclass('public.workforce_course_progress') AS wf,
            to_regclass('public.ambassador_journey') AS journey`,
  );
  const lessonClauses: string[] = [];
  if (reg.rows[0]?.amb) {
    lessonClauses.push(
      `EXISTS (SELECT 1 FROM ambassador_training_progress p
                WHERE p.user_id = u.id AND jsonb_typeof(p.completed_lessons) = 'array'
                  AND jsonb_array_length(p.completed_lessons) > 0)`,
    );
  }
  if (reg.rows[0]?.wf) {
    lessonClauses.push(
      `EXISTS (SELECT 1 FROM workforce_course_progress w
                WHERE w.user_id = u.id AND (w.progress_pct > 0 OR w.completed))`,
    );
  }
  if (reg.rows[0]?.journey) {
    lessonClauses.push(
      `EXISTS (SELECT 1 FROM ambassador_journey j
                WHERE j.user_id = u.id AND jsonb_typeof(j.completed_days) = 'array'
                  AND jsonb_array_length(j.completed_days) > 0)`,
    );
  }
  const lessonExpr = lessonClauses.length > 0 ? `(${lessonClauses.join(" OR ")})` : null;

  const signupsRes = await pool.query(
    `SELECT coalesce(u.signup_utm_campaign, $2) AS campaign,
            u.signup_utm_source AS source, u.signup_utm_medium AS medium,
            count(*)::int AS signups,
            count(*) FILTER (WHERE u.signup_attributed_at IS NOT NULL)::int AS attributed,
            ${lessonExpr ? `count(*) FILTER (WHERE ${lessonExpr})::int` : "NULL::int"} AS first_lesson,
            count(*) FILTER (
              WHERE u.subscription_status IN ('active', 'trialing')
                AND (u.stripe_subscription_id IS NOT NULL OR u.ls_subscription_id IS NOT NULL)
            )::int AS paid
       FROM users u
      WHERE u.created_at >= now() - ($1::int || ' days')::interval
      GROUP BY 1, 2, 3`,
    [days, DIRECT_CAMPAIGN_LABEL],
  );

  const pathsRes = await pool.query(
    `SELECT path, count(*)::int AS views
       FROM page_views
      WHERE created_at >= now() - ($1::int || ' days')::interval
      GROUP BY path ORDER BY views DESC LIMIT 8`,
    [days],
  );

  const loginRes = await pool.query(
    `SELECT count(*) FILTER (WHERE last_login_at IS NOT NULL)::int AS stamped FROM users`,
  );

  type Key = string;
  const byKey = new Map<Key, CampaignStatRow & { attributed: number }>();
  const keyOf = (campaign: string, source: string | null, medium: string | null) =>
    `${campaign}|${source ?? ""}|${medium ?? ""}`;
  const ensureRow = (campaign: string, source: string | null, medium: string | null) => {
    const k = keyOf(campaign, source, medium);
    if (!byKey.has(k)) {
      byKey.set(k, {
        campaign, source, medium,
        views: 0, signups: 0, attributed: 0,
        firstLesson: lessonExpr ? 0 : null, paid: 0,
        viewToSignupPct: null, signupToLessonPct: null,
      });
    }
    return byKey.get(k)!;
  };
  for (const r of viewsRes.rows) {
    ensureRow(r.campaign, r.source, r.medium).views += Number(r.views ?? 0);
  }
  for (const r of signupsRes.rows) {
    const row = ensureRow(r.campaign, r.source, r.medium);
    row.signups += Number(r.signups ?? 0);
    row.attributed += Number(r.attributed ?? 0);
    if (row.firstLesson != null) row.firstLesson += Number(r.first_lesson ?? 0);
    row.paid += Number(r.paid ?? 0);
  }
  const campaigns = Array.from(byKey.values())
    .map(({ attributed: _attributed, ...row }) => ({
      ...row,
      viewToSignupPct: conversionPct(row.signups, row.views),
      signupToLessonPct: row.firstLesson == null ? null : conversionPct(row.firstLesson, row.signups),
    }))
    .sort((a, b) => b.signups - a.signups || b.views - a.views);

  const totals = {
    views: campaigns.reduce((s, c) => s + c.views, 0),
    signups: campaigns.reduce((s, c) => s + c.signups, 0),
    attributedSignups: Array.from(byKey.values()).reduce((s, c) => s + c.attributed, 0),
    firstLesson: lessonExpr
      ? campaigns.reduce((s, c) => s + (c.firstLesson ?? 0), 0)
      : null,
    paid: campaigns.reduce((s, c) => s + c.paid, 0),
    usersWithLastLogin: Number(loginRes.rows[0]?.stamped ?? 0),
  };

  return {
    enabled: true,
    days,
    generatedAt: new Date().toISOString(),
    totals,
    campaigns,
    topPaths: pathsRes.rows.map((r: any) => ({ path: r.path, views: Number(r.views ?? 0) })),
    definitions,
  };
}
