/* ─── Campaign Captain — measurement core (Dec 20, 2026) ───────────────────
   Plan: workspace/vedd-marketing-campaign-agent/PLAN.md (measurement first,
   organic first, no spend/publish in this build).

   One hook -> one landing -> one CTA -> tracked signup -> first lesson ->
   paid. This module is the PURE half shared by client, server, and the
   check script: attribution shape, sanitizing, URL parsing/building, and
   the Earn-Your-Way link presets. No DB, no env, no side effects here.

   Attribution rules (honest by construction):
   - FIRST touch wins: the first campaign that brought a visitor is the one
     credited at signup; later clicks never overwrite it client- or
     server-side.
   - Only the five UTM fields + ref + landing path are kept. No IP, no
     user-agent, no fingerprint is stored with a page view.
   - Values are slug-sanitized (lowercase, [a-z0-9._-], capped length) so a
     crafted link cannot inject markup or unbounded text into the dashboard.
   - A visitor with no UTMs is "(direct / none)" — never dressed up as a
     campaign. Pre-tracking users have NULL signup source for the same
     reason: unknown stays unknown. */

export interface CampaignAttribution {
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  utmContent: string | null;
  utmTerm: string | null;
  ref: string | null;
  landingPath: string | null;
}

export const EMPTY_ATTRIBUTION: CampaignAttribution = {
  utmSource: null,
  utmMedium: null,
  utmCampaign: null,
  utmContent: null,
  utmTerm: null,
  ref: null,
  landingPath: null,
};

export const DIRECT_CAMPAIGN_LABEL = "(direct / none)";

const MAX_FIELD_LEN = 80;
const MAX_PATH_LEN = 200;

/** Slug-sanitize one attribution value. Returns null for empty/garbage. */
export function sanitizeAttributionValue(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, "_")
    .replace(/[^a-z0-9._-]/g, "")
    .replace(/^[-._]+|[-._]+$/g, "")
    .slice(0, MAX_FIELD_LEN);
  return cleaned.length > 0 ? cleaned : null;
}

/** Ref codes are case-sensitive in the referral system, so they keep their
 *  case — but still charset/length capped. */
export function sanitizeRefCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/[^A-Za-z0-9._-]/g, "").slice(0, MAX_FIELD_LEN);
  return cleaned.length > 0 ? cleaned : null;
}

/** Landing/page path: path only, never query/hash (queries can carry codes
 *  and personal data). Must be an in-app absolute path. */
export function sanitizePath(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let p = raw.trim();
  const cut = p.search(/[?#]/);
  if (cut >= 0) p = p.slice(0, cut);
  if (!p.startsWith("/") || p.startsWith("//")) return null;
  if (/[\s<>"'\\]/.test(p)) return null;
  p = p.slice(0, MAX_PATH_LEN);
  return p.length > 0 ? p : null;
}

/** Normalize any untrusted attribution-shaped input (request body, stored
 *  JSON) into the canonical shape. Unknown keys are dropped. */
export function sanitizeAttribution(input: unknown): CampaignAttribution {
  const o = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  return {
    utmSource: sanitizeAttributionValue(o.utmSource ?? o.utm_source),
    utmMedium: sanitizeAttributionValue(o.utmMedium ?? o.utm_medium),
    utmCampaign: sanitizeAttributionValue(o.utmCampaign ?? o.utm_campaign),
    utmContent: sanitizeAttributionValue(o.utmContent ?? o.utm_content),
    utmTerm: sanitizeAttributionValue(o.utmTerm ?? o.utm_term),
    ref: sanitizeRefCode(o.ref),
    landingPath: sanitizePath(o.landingPath ?? o.landing_path),
  };
}

/** True when the attribution carries at least one campaign signal worth
 *  crediting (a bare landing path alone is not a campaign). */
export function hasCampaignSignal(a: CampaignAttribution): boolean {
  return !!(a.utmSource || a.utmMedium || a.utmCampaign || a.utmContent || a.utmTerm || a.ref);
}

/** Parse attribution out of a query string ("?utm_source=ig&ref=ABC") or a
 *  URLSearchParams. landingPath is supplied by the caller (the page the
 *  visitor actually landed on). */
export function parseAttributionFromSearch(
  search: string | URLSearchParams,
  landingPath?: string | null,
): CampaignAttribution {
  const params = typeof search === "string" ? new URLSearchParams(search) : search;
  return sanitizeAttribution({
    utm_source: params.get("utm_source"),
    utm_medium: params.get("utm_medium"),
    utm_campaign: params.get("utm_campaign"),
    utm_content: params.get("utm_content"),
    utm_term: params.get("utm_term"),
    ref: params.get("ref"),
    landingPath: landingPath ?? null,
  });
}

/** First-touch merge: an existing stored attribution with a campaign signal
 *  is kept verbatim; a new one only fills in when nothing was stored. */
export function mergeFirstTouch(
  stored: CampaignAttribution | null,
  incoming: CampaignAttribution,
): CampaignAttribution {
  if (stored && hasCampaignSignal(stored)) return stored;
  if (hasCampaignSignal(incoming)) return incoming;
  return stored ?? incoming;
}

/** Build a tracked landing URL (path + UTM query). Only set fields ride. */
export function buildCampaignUrl(
  path: string,
  a: Partial<Omit<CampaignAttribution, "landingPath">>,
): string {
  const params = new URLSearchParams();
  const pairs: [string, string | null | undefined][] = [
    ["utm_source", a.utmSource],
    ["utm_medium", a.utmMedium],
    ["utm_campaign", a.utmCampaign],
    ["utm_content", a.utmContent],
    ["utm_term", a.utmTerm],
    ["ref", a.ref],
  ];
  for (const [key, value] of pairs) {
    const clean = key === "ref" ? sanitizeRefCode(value) : sanitizeAttributionValue(value);
    if (clean) params.set(key, clean);
  }
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

/* ─── Earn-Your-Way 7-Day Challenge (campaign #2 in the plan, organic) ─────
   "Learn free, earn Premium" — Day 1 lesson -> +50 tokens -> 44-day start.
   Landing = University (the earn section + Start-free CTA live there).
   These are the generated links Chris posts; each platform/content pair is
   its own utm_content so the dashboard can tell a carousel from a bio link.
   No profit claim anywhere in the naming: the hook is learning + earned
   Premium time, tokens have no cash value. */
export const EARN_YOUR_WAY_CAMPAIGN = "earn_your_way_7day";

export interface CampaignLinkPreset {
  label: string;
  path: string; // tracked path+query, ready to append to the site origin
}

export const EARN_YOUR_WAY_LINKS: CampaignLinkPreset[] = [
  { label: "Instagram carousel", path: buildCampaignUrl("/university", { utmSource: "instagram", utmMedium: "organic_social", utmCampaign: EARN_YOUR_WAY_CAMPAIGN, utmContent: "carousel" }) },
  { label: "Instagram bio", path: buildCampaignUrl("/university", { utmSource: "instagram", utmMedium: "organic_social", utmCampaign: EARN_YOUR_WAY_CAMPAIGN, utmContent: "bio_link" }) },
  { label: "Facebook post", path: buildCampaignUrl("/university", { utmSource: "facebook", utmMedium: "organic_social", utmCampaign: EARN_YOUR_WAY_CAMPAIGN, utmContent: "page_post" }) },
  { label: "Threads post", path: buildCampaignUrl("/university", { utmSource: "threads", utmMedium: "organic_social", utmCampaign: EARN_YOUR_WAY_CAMPAIGN, utmContent: "post" }) },
  { label: "Tulsa flyer QR", path: buildCampaignUrl("/university", { utmSource: "tulsa_flyer", utmMedium: "qr", utmCampaign: EARN_YOUR_WAY_CAMPAIGN, utmContent: "library_flyer" }) },
];

/** Conversion percentage, one decimal. Null when the denominator is zero —
 *  "no views yet" is not 0% conversion, it is no measurement. */
export function conversionPct(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return null;
  return Math.round((numerator / denominator) * 1000) / 10;
}
