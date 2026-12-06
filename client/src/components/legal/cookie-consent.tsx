import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Cookie } from "lucide-react";

/* Cookie consent banner (20-point legal audit, Dec 5, 2026).
   Plain words, non-blocking: the banner floats over the page bottom and
   never stops anyone from using the app. The choice is remembered in
   local storage under `vedd_cookie_consent` ('accepted' | 'declined')
   and the banner stays gone once a choice exists. VEDD's only cookie is
   the strictly-necessary sign-in session cookie (see /privacy, "Cookies
   & Similar Technologies") — declining changes nothing functional, it
   just records the visitor's answer.
   Kill switch: COOKIE_CONSENT=off on the server → /api/config returns
   cookieConsentEnabled=false and this renders nothing. If the config
   fetch fails, the banner also stays hidden (fail quiet, never nag). */

const STORAGE_KEY = "vedd_cookie_consent";

export default function CookieConsent() {
  const { data: appConfig } = useQuery<{ cookieConsentEnabled?: boolean }>({
    queryKey: ["/api/config"],
    staleTime: Infinity,
  });
  const [choice, setChoice] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    try {
      setChoice(window.localStorage.getItem(STORAGE_KEY));
    } catch {
      /* storage unavailable (private mode) — banner simply won't persist */
    }
  }, []);

  if (appConfig?.cookieConsentEnabled !== true) return null;
  if (choice || dismissed) return null;

  const save = (value: "accepted" | "declined") => {
    try {
      window.localStorage.setItem(STORAGE_KEY, value);
    } catch {
      /* ignore — dismiss for this session instead */
    }
    setChoice(value);
    setDismissed(true);
  };

  return (
    <div
      role="region"
      aria-label="Cookie notice"
      className="fixed bottom-4 left-4 right-4 sm:right-auto sm:max-w-md z-[90] rounded-2xl border border-border bg-card shadow-2xl p-4"
    >
      <div className="flex items-start gap-3">
        <Cookie className="h-5 w-5 mt-0.5 shrink-0 text-amber-400" aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm font-bold">One cookie, and it's just to keep you signed in</p>
          <p className="text-xs text-muted-foreground mt-1">
            VEDD sets a single session cookie — no ads, no cross-site tracking. Your other
            preferences stay in your own browser. Details are in our{" "}
            <Link href="/privacy" className="underline font-semibold text-foreground">
              Privacy Policy
            </Link>
            .
          </p>
          <div className="flex gap-2 mt-3">
            <button
              type="button"
              onClick={() => save("accepted")}
              className="rounded-lg bg-red-600 px-4 py-2 text-xs font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
            >
              OK, got it
            </button>
            <button
              type="button"
              onClick={() => save("declined")}
              className="rounded-lg border border-border px-4 py-2 text-xs font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
            >
              No thanks
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
