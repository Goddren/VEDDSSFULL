import { pool } from "../db";
import {
  SEMINAR_KEY,
  SeminarRegistrationInput,
  SeminarStatus,
  decideSeminarStatus,
  seminarCapFromEnv,
} from "@shared/seminar";

/* ─── VEDD Beginner Night — seminar registrations (Dec 20, 2026) ───────────
   Free 90-minute virtual Beginner Night, date TBD (announced soon — the
   page never prints an unconfirmed date). One additive table:

   - seminar_registrations: one row per email per seminar_key. Dedupe is
     the UNIQUE(seminar_key, email) index on the normalized (lowercased)
     email — a repeat submit returns the existing status, writes nothing,
     and never overwrites the first row (first-touch UTMs stay).
   - Cap + waitlist: SEMINAR_REGISTRATION_CAP (default 100) seats read as
     status='registered'; everyone after that is 'waitlisted'. The count
     check + insert run in one transaction under an advisory lock keyed
     to the seminar, so two simultaneous submits cannot both take the
     last seat.
   - UTM capture reuses Campaign Captain sanitizing (shared/seminar.ts
     defaults utm_campaign=vedd_seminar_virtual, landing /seminar).
   - Kill switch: SEMINAR_REGISTRATION=off — the public status endpoint
     reports enabled:false and registration writes are refused. Existing
     rows stay; Agent Center counts still read.
   - No IP / user-agent stored. No email or text is sent by this module —
     sending is a separate, owner-approved step.

   Raw SQL + lazy ensure, following the Campaign Captain #247 pattern
   (page_views). The same table is declared in shared/schema.ts. Trading
   lanes are untouched. */

export function seminarRegistrationEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  return env.SEMINAR_REGISTRATION !== "off";
}

export function seminarCap(env: NodeJS.ProcessEnv = process.env): number {
  return seminarCapFromEnv(env.SEMINAR_REGISTRATION_CAP);
}

let ensurePromise: Promise<void> | null = null;

export function ensureSeminarTables(): Promise<void> {
  if (!ensurePromise) {
    ensurePromise = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS seminar_registrations (
          id serial PRIMARY KEY,
          seminar_key text NOT NULL,
          name text NOT NULL,
          email text NOT NULL,
          mobile text,
          consent boolean NOT NULL DEFAULT false,
          experience text,
          status text NOT NULL DEFAULT 'registered',
          utm_source text,
          utm_medium text,
          utm_campaign text,
          utm_content text,
          utm_term text,
          ref text,
          landing_path text,
          created_at timestamptz NOT NULL DEFAULT now(),
          updated_at timestamptz NOT NULL DEFAULT now()
        )`);
      await pool.query(
        `CREATE UNIQUE INDEX IF NOT EXISTS idx_seminar_registrations_key_email
           ON seminar_registrations(seminar_key, email)`,
      );
      await pool.query(
        `CREATE INDEX IF NOT EXISTS idx_seminar_registrations_key_status
           ON seminar_registrations(seminar_key, status, created_at)`,
      );
    })().catch((err) => {
      ensurePromise = null; // retry on next call instead of caching a failure
      throw err;
    });
  }
  return ensurePromise;
}

export interface SeminarCounts {
  registered: number;
  waitlisted: number;
  total: number;
}

export async function getSeminarCounts(
  seminarKey: string = SEMINAR_KEY,
): Promise<SeminarCounts> {
  await ensureSeminarTables();
  const res = await pool.query(
    `SELECT
       count(*) FILTER (WHERE status = 'registered')::int AS registered,
       count(*) FILTER (WHERE status = 'waitlisted')::int AS waitlisted,
       count(*)::int AS total
     FROM seminar_registrations
     WHERE seminar_key = $1`,
    [seminarKey],
  );
  const row = res.rows[0] ?? {};
  return {
    registered: Number(row.registered ?? 0),
    waitlisted: Number(row.waitlisted ?? 0),
    total: Number(row.total ?? 0),
  };
}

export interface SeminarRegisterResult {
  status: SeminarStatus;
  alreadyRegistered: boolean;
}

/** Register one person (already validated by shared/seminar.ts).
 *  Dedupe: an existing email returns its stored status with
 *  alreadyRegistered:true and no write. Cap: the seat count and insert
 *  are serialized by a transaction-scoped advisory lock. */
export async function registerForSeminar(
  input: SeminarRegistrationInput,
  seminarKey: string = SEMINAR_KEY,
): Promise<SeminarRegisterResult> {
  await ensureSeminarTables();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [
      `seminar_registrations:${seminarKey}`,
    ]);

    const existing = await client.query(
      `SELECT status FROM seminar_registrations
        WHERE seminar_key = $1 AND email = $2`,
      [seminarKey, input.email],
    );
    if (existing.rows[0]) {
      await client.query("COMMIT");
      return {
        status: existing.rows[0].status as SeminarStatus,
        alreadyRegistered: true,
      };
    }

    const countRes = await client.query(
      `SELECT count(*)::int AS registered FROM seminar_registrations
        WHERE seminar_key = $1 AND status = 'registered'`,
      [seminarKey],
    );
    const status = decideSeminarStatus(
      Number(countRes.rows[0]?.registered ?? 0),
      seminarCap(),
    );
    const a = input.attribution;
    const inserted = await client.query(
      `INSERT INTO seminar_registrations
         (seminar_key, name, email, mobile, consent, experience, status,
          utm_source, utm_medium, utm_campaign, utm_content, utm_term, ref,
          landing_path)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       ON CONFLICT (seminar_key, email) DO NOTHING
       RETURNING status`,
      [
        seminarKey,
        input.name,
        input.email,
        input.mobile,
        input.consent,
        input.experience,
        status,
        a.utmSource,
        a.utmMedium,
        a.utmCampaign,
        a.utmContent,
        a.utmTerm,
        a.ref,
        a.landingPath,
      ],
    );
    if (!inserted.rows[0]) {
      // Lost a race outside the lock's scope (should not happen): read the
      // winning row back and report it as the dedupe it is.
      const winner = await client.query(
        `SELECT status FROM seminar_registrations
          WHERE seminar_key = $1 AND email = $2`,
        [seminarKey, input.email],
      );
      await client.query("COMMIT");
      return {
        status: (winner.rows[0]?.status ?? status) as SeminarStatus,
        alreadyRegistered: true,
      };
    }
    await client.query("COMMIT");
    return { status: inserted.rows[0].status as SeminarStatus, alreadyRegistered: false };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export interface SeminarStats {
  enabled: boolean;
  seminarKey: string;
  cap: number;
  registered: number;
  waitlisted: number;
  total: number;
  spotsLeft: number;
  byCampaign: { campaign: string; registered: number; waitlisted: number }[];
  generatedAt: string;
}

/** Owner read for the Agent Center card: seat + waitlist counts and the
 *  per-campaign split. Counts only — no names/emails leave through here. */
export async function getSeminarStats(): Promise<SeminarStats> {
  const cap = seminarCap();
  const counts = await getSeminarCounts();
  await ensureSeminarTables();
  const res = await pool.query(
    `SELECT coalesce(utm_campaign, 'vedd_seminar_virtual') AS campaign,
            count(*) FILTER (WHERE status = 'registered')::int AS registered,
            count(*) FILTER (WHERE status = 'waitlisted')::int AS waitlisted
       FROM seminar_registrations
      WHERE seminar_key = $1
      GROUP BY 1
      ORDER BY count(*) DESC`,
    [SEMINAR_KEY],
  );
  return {
    enabled: seminarRegistrationEnabled(),
    seminarKey: SEMINAR_KEY,
    cap,
    registered: counts.registered,
    waitlisted: counts.waitlisted,
    total: counts.total,
    spotsLeft: Math.max(0, cap - counts.registered),
    byCampaign: res.rows.map((r: any) => ({
      campaign: String(r.campaign),
      registered: Number(r.registered ?? 0),
      waitlisted: Number(r.waitlisted ?? 0),
    })),
    generatedAt: new Date().toISOString(),
  };
}
