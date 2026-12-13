import { Router, Request, Response, NextFunction } from 'express';
import { pool, db } from '../db';
import { users } from '@shared/schema';
import { eq } from 'drizzle-orm';
import {
  INTEREST_SECTIONS, LEAD_TOUCH_POST, OBJECTION_LIBRARY, SALES_DAILY_CAP,
  coachNotes, decideAutoSend, detectInterest, dueFollowUps, isOptOut,
  isWarmTrigger, leadScore, scoreOpeners, scoreSections, sectionById,
  suggestTweaks, type TouchRecord,
} from '@shared/sales-brain';
import { voiceForPresenterGender, presenterGenderOf } from '../services/presenter-voice';

/* ─── Sales Brain + DM automation + voice agents (Dec 13, 2026) ──────
   Chris: a brain that trains how to sell and gets better, DM marketing
   automation, voice agents learning from what is not working, and a
   simple post that raises lead touches.

   HARD COMPLIANCE: warm triggers only (own-post keyword comments,
   inbound DMs, story replies, engaged followers, intros). NO automated
   cold DMs, NO automated commenting on others' posts — decideAutoSend
   blocks both. Pre-approved scripts, 20/day/account cap, opt-out stops
   instantly. No external send happens in this service: cleared touches
   queue here; where a platform needs a human, the owner tap-sends the
   drafted script. Script changes are suggestions until an admin
   approves — live scripts never auto-rewrite.
   Kill switch: SALES_BRAIN=off. */

const router = Router();
const enabled = () => process.env.SALES_BRAIN !== 'off';

let ensured = false;
async function ensureTables(): Promise<void> {
  if (ensured) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS sales_leads (
      id serial PRIMARY KEY,
      owner_id integer NOT NULL,
      name text NOT NULL DEFAULT '',
      handle text NOT NULL DEFAULT '',
      platform text NOT NULL DEFAULT 'instagram',
      trigger text NOT NULL,
      interest_section text NOT NULL DEFAULT 'ai-trading',
      interest_text text NOT NULL DEFAULT '',
      score integer NOT NULL DEFAULT 0,
      status text NOT NULL DEFAULT 'new',
      opted_out boolean NOT NULL DEFAULT false,
      sent_days jsonb NOT NULL DEFAULT '[]'::jsonb,
      first_touch_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS sales_touches (
      id serial PRIMARY KEY,
      owner_id integer NOT NULL,
      lead_id integer,
      section_id text NOT NULL,
      channel text NOT NULL DEFAULT 'dm',
      outcome text NOT NULL DEFAULT 'sent',
      objection_id text,
      opener_variant text,
      script_text text NOT NULL DEFAULT '',
      decision jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS sales_voice_sessions (
      id serial PRIMARY KEY,
      owner_id integer NOT NULL,
      lead_id integer,
      section_id text NOT NULL,
      presenter_gender text NOT NULL DEFAULT 'male',
      voice_name text NOT NULL DEFAULT '',
      opener_variant text NOT NULL DEFAULT 'A',
      outcome text NOT NULL DEFAULT 'sent',
      objection_id text,
      objection_text text NOT NULL DEFAULT '',
      notes text NOT NULL DEFAULT '',
      created_at timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS sales_script_suggestions (
      id text PRIMARY KEY,
      section_id text NOT NULL,
      kind text NOT NULL,
      finding text NOT NULL,
      suggestion text NOT NULL,
      status text NOT NULL DEFAULT 'pending_approval',
      decided_by integer,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );`);
  ensured = true;
}

async function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!enabled()) return res.json({ enabled: false });
  if (!req.isAuthenticated()) return res.status(401).json({ error: 'Not authenticated' });
  const userId = (req.user as any).id;
  const [user] = await db.select({ isAdmin: users.isAdmin }).from(users).where(eq(users.id, userId)).limit(1);
  (req as any).salesUser = { id: userId, isAdmin: !!user?.isAdmin };
  next();
}

async function loadTouches(ownerId: number, isAdmin: boolean): Promise<TouchRecord[]> {
  const { rows } = await pool.query(
    `SELECT section_id, outcome, objection_id, opener_variant, channel FROM sales_touches
      WHERE ($2 OR owner_id = $1) ORDER BY created_at DESC LIMIT 5000`,
    [ownerId, isAdmin],
  );
  const voice = await pool.query(
    `SELECT section_id, outcome, objection_id, opener_variant FROM sales_voice_sessions
      WHERE ($2 OR owner_id = $1) ORDER BY created_at DESC LIMIT 5000`,
    [ownerId, isAdmin],
  );
  return [
    ...rows.map((r: any) => ({ sectionId: r.section_id, outcome: r.outcome, objectionId: r.objection_id, openerVariant: r.opener_variant, channel: r.channel })),
    ...voice.rows.map((r: any) => ({ sectionId: r.section_id, outcome: r.outcome, objectionId: r.objection_id, openerVariant: r.opener_variant, channel: 'voice' as const })),
  ];
}

async function sentToday(ownerId: number): Promise<number> {
  const { rows } = await pool.query(
    `SELECT count(*)::int AS cnt FROM sales_touches
      WHERE owner_id = $1 AND outcome = 'sent'
        AND (created_at AT TIME ZONE 'America/Chicago')::date = (now() AT TIME ZONE 'America/Chicago')::date`,
    [ownerId],
  );
  return Number(rows[0]?.cnt ?? 0);
}

/* Overview = the daily sales-brain report: section scores, what is not
   working, suggestions awaiting approval, coach notes, queue state. */
router.get('/overview', requireAuth, async (req: Request, res: Response) => {
  try {
    if (!enabled()) return;
    await ensureTables();
    const { id, isAdmin } = (req as any).salesUser;
    const touches = await loadTouches(id, isAdmin);
    const suggestions = suggestTweaks(touches);
    for (const s of suggestions) {
      await pool.query(
        `INSERT INTO sales_script_suggestions (id, section_id, kind, finding, suggestion)
         VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id) DO NOTHING`,
        [s.id, s.sectionId, s.kind, s.finding, s.suggestion],
      );
    }
    const stored = await pool.query(
      `SELECT id, section_id, kind, finding, suggestion, status FROM sales_script_suggestions
        ORDER BY created_at DESC LIMIT 50`,
    );
    const queue = await pool.query(
      `SELECT status, count(*)::int AS cnt FROM sales_leads
        WHERE ($2 OR owner_id = $1) GROUP BY status`,
      [id, isAdmin],
    );
    res.json({
      enabled: true,
      dailyCap: SALES_DAILY_CAP,
      sentToday: await sentToday(id),
      sections: INTEREST_SECTIONS.map((s) => ({ id: s.id, label: s.label, discovery: s.discovery, scalePath: s.scalePath, lesson: s.lesson })),
      scores: scoreSections(touches),
      openers: scoreOpeners(touches),
      coachNotes: coachNotes(touches),
      suggestions: stored.rows,
      queue: queue.rows,
      objections: OBJECTION_LIBRARY,
      compliance: 'Warm triggers only. No automated cold DMs, no automated commenting on other posts. Opt-out stops instantly.',
    });
  } catch (err: any) {
    console.error('[sales-brain overview]', err);
    res.status(500).json({ error: 'Failed to load the Sales Brain' });
  }
});

/* Ingest a warm lead (own-post keyword comment, inbound DM, story
   reply, engaged follower, intro). Cold triggers are refused here —
   they never enter the automation queue. */
router.post('/leads', requireAuth, async (req: Request, res: Response) => {
  try {
    if (!enabled()) return;
    await ensureTables();
    const { id } = (req as any).salesUser;
    const b = req.body || {};
    if (!isWarmTrigger(b.trigger)) {
      return res.status(422).json({ error: 'Only warm triggers enter the DM queue (own-post keyword, inbound DM, story reply, engaged follower, intro). Cold outreach is never automated.' });
    }
    const interestText = String(b.interestText ?? b.commentText ?? '');
    const sectionId = sectionById(b.sectionId)?.id ?? detectInterest(interestText);
    const optedOut = isOptOut(interestText);
    const score = leadScore({ trigger: b.trigger, interestText, replied: !!b.replied, clicked: !!b.clicked });
    const { rows } = await pool.query(
      `INSERT INTO sales_leads (owner_id, name, handle, platform, trigger, interest_section, interest_text, score, status, opted_out)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [id, String(b.name ?? ''), String(b.handle ?? ''), String(b.platform ?? 'instagram'),
       b.trigger, sectionId, interestText, score, optedOut ? 'opted_out' : 'new', optedOut],
    );
    res.json({ lead: rows[0], section: sectionById(sectionId) });
  } catch (err: any) {
    console.error('[sales-brain lead]', err);
    res.status(500).json({ error: 'Failed to add the lead' });
  }
});

router.get('/leads', requireAuth, async (req: Request, res: Response) => {
  try {
    if (!enabled()) return;
    await ensureTables();
    const { id, isAdmin } = (req as any).salesUser;
    const { rows } = await pool.query(
      `SELECT * FROM sales_leads WHERE ($2 OR owner_id = $1)
        ORDER BY score DESC, created_at DESC LIMIT 200`,
      [id, isAdmin],
    );
    const now = new Date().toISOString();
    res.json({
      leads: rows.map((r: any) => ({
        ...r,
        dueFollowUps: r.first_touch_at
          ? dueFollowUps({ firstTouchAt: new Date(r.first_touch_at).toISOString(), now, status: r.status, sentDays: r.sent_days ?? [] })
          : [],
        draft: sectionById(r.interest_section)?.dmScript ?? '',
      })),
    });
  } catch (err: any) {
    console.error('[sales-brain leads]', err);
    res.status(500).json({ error: 'Failed to load the DM queue' });
  }
});

/* Log a touch / queue the approved script. The compliance gate decides
   auto_queue vs owner_send vs blocked; nothing sends externally here. */
router.post('/leads/:leadId/touch', requireAuth, async (req: Request, res: Response) => {
  try {
    if (!enabled()) return;
    await ensureTables();
    const { id, isAdmin } = (req as any).salesUser;
    const leadId = Number(req.params.leadId);
    const { rows } = await pool.query(
      `SELECT * FROM sales_leads WHERE id = $1 AND ($3 OR owner_id = $2)`,
      [leadId, id, isAdmin],
    );
    const lead = rows[0];
    if (!lead) return res.status(404).json({ error: 'Lead not found' });
    const b = req.body || {};
    const section = sectionById(b.sectionId) ?? sectionById(lead.interest_section) ?? INTEREST_SECTIONS[0];
    const outcome = String(b.outcome ?? 'sent');
    const replyText = String(b.replyText ?? '');
    const optedOut = lead.opted_out || outcome === 'opt_out' || isOptOut(replyText);
    const scriptApproved = !b.scriptText || b.scriptText === section.dmScript
      || section.followUps.some((f) => f.text === b.scriptText);
    const decision = decideAutoSend({
      trigger: lead.trigger, optedOut, sentToday: await sentToday(id),
      scriptApproved, channelSupportsAuto: false, // no Meta auto channel connected — owner tap-sends the draft
    });
    const scriptText = String(b.scriptText ?? section.dmScript);
    const ins = await pool.query(
      `INSERT INTO sales_touches (owner_id, lead_id, section_id, channel, outcome, objection_id, opener_variant, script_text, decision)
       VALUES ($1,$2,$3,'dm',$4,$5,$6,$7,$8) RETURNING *`,
      [id, leadId, section.id, outcome, b.objectionId ?? null, b.openerVariant ?? null, scriptText, JSON.stringify(decision)],
    );
    const status = optedOut ? 'opted_out'
      : outcome === 'paid' ? 'paid' : outcome === 'signup' ? 'signup'
      : outcome === 'no' ? 'closed' : outcome === 'replied' || outcome === 'objection' ? 'engaged' : 'touched';
    const sentDays = Array.isArray(lead.sent_days) ? lead.sent_days : [];
    if (b.followUpDay && !sentDays.includes(Number(b.followUpDay))) sentDays.push(Number(b.followUpDay));
    await pool.query(
      `UPDATE sales_leads SET status = $2, opted_out = $3, sent_days = $4,
         first_touch_at = COALESCE(first_touch_at, now()), updated_at = now() WHERE id = $1`,
      [leadId, status, optedOut, JSON.stringify(sentDays)],
    );
    res.json({ touch: ins.rows[0], decision, draft: scriptText });
  } catch (err: any) {
    console.error('[sales-brain touch]', err);
    res.status(500).json({ error: 'Failed to log the touch' });
  }
});

/* Voice agents: script per interest section, voice matched to the
   presenter (male = G urban male, female = Rachel). Telephony is not
   connected — this is the in-app voice-agent surface + learning loop;
   sessions are logged from real calls/voice DMs. */
router.get('/voice-script', requireAuth, async (req: Request, res: Response) => {
  try {
    if (!enabled()) return;
    const section = sectionById(req.query.sectionId) ?? INTEREST_SECTIONS[0];
    const gender = presenterGenderOf(req.query.gender);
    const voice = voiceForPresenterGender(gender);
    res.json({
      section: { id: section.id, label: section.label, discovery: section.discovery, scalePath: section.scalePath, lesson: section.lesson },
      presenterGender: gender,
      voiceName: voice.elevenLabsName,
      openers: {
        A: section.voiceScript,
        B: `${section.discovery} ${section.voiceScript}`,
      },
      objections: OBJECTION_LIBRARY,
      telephony: 'not_connected — in-app voice script + outcome learning; live phone provider not integrated yet',
    });
  } catch (err: any) {
    console.error('[sales-brain voice-script]', err);
    res.status(500).json({ error: 'Failed to load the voice script' });
  }
});

router.post('/voice-sessions', requireAuth, async (req: Request, res: Response) => {
  try {
    if (!enabled()) return;
    await ensureTables();
    const { id } = (req as any).salesUser;
    const b = req.body || {};
    const section = sectionById(b.sectionId) ?? INTEREST_SECTIONS[0];
    const gender = presenterGenderOf(b.presenterGender);
    const voice = voiceForPresenterGender(gender);
    const { rows } = await pool.query(
      `INSERT INTO sales_voice_sessions
         (owner_id, lead_id, section_id, presenter_gender, voice_name, opener_variant, outcome, objection_id, objection_text, notes)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [id, b.leadId ?? null, section.id, gender, voice.elevenLabsName,
       String(b.openerVariant ?? 'A'), String(b.outcome ?? 'sent'),
       b.objectionId ?? null, String(b.objectionText ?? ''), String(b.notes ?? '')],
    );
    res.json({ session: rows[0] });
  } catch (err: any) {
    console.error('[sales-brain voice-session]', err);
    res.status(500).json({ error: 'Failed to log the voice session' });
  }
});

/* Lead-touch post pack: carousel + caption + Comment-VEDD keyword CTA.
   Keyword comments on the owner's own post ingest via POST /leads
   with trigger own_post_keyword. */
router.get('/lead-touch-post', requireAuth, async (_req: Request, res: Response) => {
  if (!enabled()) return;
  res.json({ post: LEAD_TOUCH_POST });
});

/* Script suggestions: admin (Chris) approves/rejects. Approval records
   the decision — applying wording to live scripts stays a deliberate
   edit, never an auto-rewrite. */
router.post('/suggestions/:id/decide', requireAuth, async (req: Request, res: Response) => {
  try {
    if (!enabled()) return;
    await ensureTables();
    const { id, isAdmin } = (req as any).salesUser;
    if (!isAdmin) return res.status(403).json({ error: 'Script changes need admin approval' });
    const status = req.body?.approve ? 'approved' : 'rejected';
    const { rows } = await pool.query(
      `UPDATE sales_script_suggestions SET status = $2, decided_by = $3, updated_at = now()
        WHERE id = $1 RETURNING *`,
      [req.params.id, status, id],
    );
    if (!rows[0]) return res.status(404).json({ error: 'Suggestion not found' });
    res.json({ suggestion: rows[0] });
  } catch (err: any) {
    console.error('[sales-brain suggestion]', err);
    res.status(500).json({ error: 'Failed to decide the suggestion' });
  }
});

export default router;
