import { Router, Request, Response } from "express";
import { validateSeminarRegistration } from "@shared/seminar";
import {
  getSeminarCounts,
  registerForSeminar,
  seminarCap,
  seminarRegistrationEnabled,
} from "../services/seminar-registration";

/* ─── VEDD Beginner Night — public registration (Dec 20, 2026) ────────────
   GET  /api/seminar/status   { enabled, full } — no counts leak publicly;
                              the page only needs open / waitlist / closed.
   POST /api/seminar/register { name, email, mobile?, consent?,
                                experience?, attribution? }
     - Public (signed-out beginners are the whole point), server-validated
       through shared/seminar.ts, field-picked (no body spread).
     - Dedupe by normalized email: a repeat submit returns the existing
       status with alreadyRegistered:true and writes nothing.
     - Cap + waitlist decided server-side under a lock (service layer).
     - Honeypot field + per-IP in-memory rate cap (the IP itself is never
       persisted), obvious bots skipped — same shape as the Campaign
       Captain page-view ingest.
     - Kill switch SEMINAR_REGISTRATION=off: status reports enabled:false,
       register answers 503 and writes nothing.
   The owner read (counts) lives in the Agent Center router, admin-only.
   Nothing here sends an email or text — that is a separate owner step. */

const router = Router();

const BOT_RE = /bot|crawler|spider|headless|lighthouse|pingdom|uptime/i;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 10; // registrations per IP per minute — plenty for a human
const rateHits = new Map<string, { count: number; windowStart: number }>();

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const entry = rateHits.get(ip);
  if (!entry || now - entry.windowStart >= RATE_WINDOW_MS) {
    rateHits.set(ip, { count: 1, windowStart: now });
    if (rateHits.size > 5000) {
      rateHits.forEach((v, k) => {
        if (now - v.windowStart >= RATE_WINDOW_MS) rateHits.delete(k);
      });
    }
    return false;
  }
  entry.count += 1;
  return entry.count > RATE_MAX;
}

router.get("/status", async (_req: Request, res: Response) => {
  try {
    if (!seminarRegistrationEnabled()) {
      return res.json({ enabled: false, full: false });
    }
    const counts = await getSeminarCounts();
    return res.json({ enabled: true, full: counts.registered >= seminarCap() });
  } catch (err: any) {
    console.error("[seminar status]", err?.message);
    // Fail honest, not closed: the form still renders and the POST decides.
    return res.json({ enabled: seminarRegistrationEnabled(), full: false });
  }
});

router.post("/register", async (req: Request, res: Response) => {
  try {
    if (!seminarRegistrationEnabled()) {
      return res.status(503).json({
        enabled: false,
        error: "Registration is closed right now. Check back soon.",
      });
    }
    const ua = String(req.headers["user-agent"] ?? "");
    if (BOT_RE.test(ua)) {
      return res.status(403).json({ error: "Registration is for people, not bots." });
    }
    if (rateLimited(req.ip ?? "unknown")) {
      return res.status(429).json({
        error: "Too many tries in a row — wait a minute and try again.",
      });
    }
    // Honeypot: a hidden field humans never fill. Pretend success, write
    // nothing, so the bot learns nothing.
    if (typeof req.body?.website === "string" && req.body.website.trim() !== "") {
      return res.json({ ok: true, status: "registered", alreadyRegistered: false });
    }

    const parsed = validateSeminarRegistration({
      name: req.body?.name,
      email: req.body?.email,
      mobile: req.body?.mobile,
      consent: req.body?.consent,
      experience: req.body?.experience,
      attribution: req.body?.attribution,
    });
    if (!parsed.ok) {
      return res.status(400).json({ error: parsed.error, field: parsed.field });
    }

    const result = await registerForSeminar(parsed.value);
    return res.json({
      ok: true,
      status: result.status,
      alreadyRegistered: result.alreadyRegistered,
    });
  } catch (err: any) {
    console.error("[seminar register]", err?.message);
    return res.status(500).json({
      error: "Something broke on our side — try again in a minute.",
    });
  }
});

export default router;
