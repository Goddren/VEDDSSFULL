import { Router, Request, Response } from "express";
import { campaignTrackingEnabled, recordPageView } from "../services/campaign-tracking";

/* ─── Campaign Captain — page-view ingest (Dec 20, 2026) ───────────────────
   POST /api/track/page-view { path, attribution }
   Public (signed-out visitors are the whole point of campaign measurement)
   but tightly bounded: in-app paths only, slug-sanitized UTM/ref, no IP or
   user-agent stored, obvious bots skipped, per-IP in-memory rate cap (the
   IP itself is never persisted). Always answers 200 { ok } so tracking can
   never surface an error in the visitor's face. Kill switch:
   CAMPAIGN_TRACKING=off. The read side (per-campaign funnel) lives in the
   Agent Center router, admin-only. */

const router = Router();

const BOT_RE = /bot|crawler|spider|headless|lighthouse|pingdom|uptime/i;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 120; // page views per IP per minute — generous for a human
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

router.post("/page-view", async (req: Request, res: Response) => {
  try {
    if (!campaignTrackingEnabled()) return res.json({ ok: true, enabled: false });
    const ua = String(req.headers["user-agent"] ?? "");
    if (BOT_RE.test(ua)) return res.json({ ok: true, skipped: "bot" });
    if (rateLimited(req.ip ?? "unknown")) return res.json({ ok: true, skipped: "rate" });
    const userId = req.isAuthenticated() ? ((req.user as any)?.id ?? null) : null;
    const recorded = await recordPageView({
      path: req.body?.path,
      attribution: req.body?.attribution,
      userId: typeof userId === "number" ? userId : null,
    });
    return res.json({ ok: true, recorded });
  } catch {
    return res.json({ ok: true, recorded: false });
  }
});

export default router;
