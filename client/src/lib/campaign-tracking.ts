import {
  CampaignAttribution,
  hasCampaignSignal,
  mergeFirstTouch,
  parseAttributionFromSearch,
  sanitizeAttribution,
} from "@shared/campaign-tracking";

/* Campaign Captain — client capture (Dec 20, 2026).
   First touch wins: the first UTM/ref a visitor arrives with is stored on
   device (90 days) and rides into signup; later campaign clicks do not
   overwrite it. Page views post path + that attribution only — no query
   string, no fingerprint. Everything here is fail-silent: tracking must
   never break a page for a visitor. */

const STORAGE_KEY = "vedd_attribution_v1";
const MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;

interface StoredAttribution {
  attribution: CampaignAttribution;
  storedAt: number;
}

function readStored(): CampaignAttribution | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredAttribution;
    if (!parsed || typeof parsed.storedAt !== "number") return null;
    if (Date.now() - parsed.storedAt > MAX_AGE_MS) {
      localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return sanitizeAttribution(parsed.attribution);
  } catch {
    return null;
  }
}

/** Capture attribution from the current URL (call on every route change —
 *  SPA landings and in-app navigations both pass through here). Returns the
 *  effective first-touch attribution. */
export function captureAttribution(): CampaignAttribution {
  const incoming = parseAttributionFromSearch(window.location.search, window.location.pathname);
  const stored = readStored();
  const effective = mergeFirstTouch(stored, incoming);
  if (hasCampaignSignal(effective) && effective !== stored) {
    try {
      const payload: StoredAttribution = { attribution: effective, storedAt: Date.now() };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch { /* private mode — signup still works, source reads direct */ }
  }
  return effective;
}

/** The stored first touch, for the register payload. Null when the visitor
 *  arrived with no campaign signal (honest direct). */
export function getStoredAttribution(): CampaignAttribution | null {
  const stored = readStored();
  return stored && hasCampaignSignal(stored) ? stored : null;
}

let lastViewPath = "";
let lastViewAt = 0;

/** Beacon one page view. Dedupes the same path inside 2s (StrictMode double
 *  effects, rapid re-renders) so one human view is one row. */
export function trackPageView(path: string): void {
  try {
    const now = Date.now();
    if (path === lastViewPath && now - lastViewAt < 2000) return;
    lastViewPath = path;
    lastViewAt = now;
    const attribution = captureAttribution();
    fetch("/api/track/page-view", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      keepalive: true,
      body: JSON.stringify({ path, attribution }),
    }).catch(() => {});
  } catch { /* never break the page for a metric */ }
}
