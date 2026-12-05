import { useState } from "react";
import { Link } from "wouter";
import { BookOpen, Eye, Coins, ChevronRight, Check, Flame } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { PageTransition } from "@/components/vault-motion";

/* /join?ref=CODE — the referral landing (Vault Home v3, Dec 4, 2026).
   Spec: VAULT-HOME-LEADS-TRANSITIONS-SPEC.md §A2. A referred visitor
   lands HERE, not on a paywall: the pitch is the trial/education side —
   start free, open on VEDDED Path Day 1 (the Word + Learn pillars,
   paper/shadow Watch). The auth page already captures ?ref= and pays
   the referrer the existing referral_signup price through the existing
   flow; this page just gets the visitor there with the code intact,
   and its email capture writes a 'page' lead the Circle can see. */

export default function JoinPage() {
  const { user } = useAuth();
  const ref = typeof window !== "undefined"
    ? new URLSearchParams(window.location.search).get("ref") || ""
    : "";
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState(""); // honeypot — see the hidden field below
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const authHref = ref ? `/auth?ref=${encodeURIComponent(ref)}` : "/auth";

  const saveSpot = async () => {
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/vedd/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contact: email, source: "page", referralCode: ref || undefined, website }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "That did not save — check the email and try again.");
      }
      setSaved(true);
    } catch (err: any) {
      setError(err?.message || "That did not save — try again in a minute.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <PageTransition>
      <div className="container mx-auto px-4 py-10 max-w-2xl">
        <p className="text-xs uppercase tracking-widest text-red-400 font-bold">You were invited to the Vault</p>
        <h1 className="text-4xl font-extrabold tracking-tight mt-2">
          Start free. Learn first.<br />Day 1 starts now.
        </h1>
        <p className="text-gray-400 mt-3">
          VEDD is the brain that trades while you sleep — and your first days here are the
          education side, not a sales pitch. You open on <strong className="text-gray-200">Day 1 of the
          VEDDED Path</strong>: the daily Word, the day's lesson, and paper + shadow watch so you can
          see how it works with practice money before real money is ever discussed.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-6">
          <div className="rounded-xl border border-gray-800 bg-gray-900/60 p-4">
            <BookOpen className="h-5 w-5 text-amber-400" />
            <p className="font-bold mt-2 text-sm">Learn the words</p>
            <p className="text-xs text-gray-400 mt-1">Academy lessons in plain language — every trading term explained, none dropped bare.</p>
          </div>
          <div className="rounded-xl border border-gray-800 bg-gray-900/60 p-4">
            <Eye className="h-5 w-5 text-amber-400" />
            <p className="font-bold mt-2 text-sm">Watch it work</p>
            <p className="text-xs text-gray-400 mt-1">Paper trading and shadow lanes are open from Day 1. Practice numbers, real mechanics — not a promise of live results.</p>
          </div>
          <div className="rounded-xl border border-gray-800 bg-gray-900/60 p-4">
            <Coins className="h-5 w-5 text-amber-400" />
            <p className="font-bold mt-2 text-sm">Earn VEDD</p>
            <p className="text-xs text-gray-400 mt-1">Lessons, devotionals, and showing up pay VEDD — the token that powers the Vault. Earned tokens trade in for free access time.</p>
          </div>
        </div>

        <div className="rounded-2xl border border-red-900/50 bg-gray-900/60 p-5 mt-6">
          <p className="font-bold flex items-center gap-2">
            <Flame className="h-5 w-5 text-red-500" /> Your Path starts at signup
          </p>
          <p className="text-sm text-gray-400 mt-1">
            Five beats a day — Word, Learn, Watch, Move, Prove. Finish the days, unlock real tool
            trials along the way, and work toward a free year earned on the calendar.
          </p>
          {user ? (
            <Link
              href="/vault-home"
              className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-5 py-2.5 text-sm font-bold text-white mt-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
            >
              Open your Vault Home <ChevronRight className="h-4 w-4" />
            </Link>
          ) : (
            <a
              href={authHref}
              className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-5 py-2.5 text-sm font-bold text-white mt-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
            >
              Create my free account <ChevronRight className="h-4 w-4" />
            </a>
          )}
        </div>

        {!user && (
          <div className="rounded-2xl border border-gray-800 bg-gray-900/60 p-5 mt-4">
            <p className="font-bold text-sm">Not ready to sign up? Save your spot.</p>
            <p className="text-xs text-gray-400 mt-1">
              Drop your email and the person who invited you can see you are interested — no spam, no pressure.
            </p>
            {saved ? (
              <p className="mt-3 flex items-center gap-2 text-sm text-emerald-400">
                <Check className="h-4 w-4" /> Saved. When you are ready, the free account button above starts your Day 1.
              </p>
            ) : (
              <div className="flex gap-2 mt-3">
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@email.com"
                  className="flex-1 min-w-0 rounded-lg bg-gray-900 border border-gray-700 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-red-500"
                />
                {/* Honeypot — humans never see or fill this; bots do. */}
                <input type="text" name="website" value={website} onChange={(e) => setWebsite(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
                <button
                  onClick={saveSpot}
                  disabled={saving || !email.trim()}
                  className="shrink-0 rounded-lg border border-red-800 px-4 py-2 text-sm font-bold text-red-400 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                >
                  {saving ? "Saving…" : "Save my spot"}
                </button>
              </div>
            )}
            {error && <p className="text-sm text-red-300 mt-2">{error}</p>}
          </div>
        )}

        <p className="text-xs text-gray-600 mt-6">
          Trading involves risk. VEDD is a tool for learning and trading — nothing here is a promise
          of profit. <Link href="/vedd-tokenomics" className="text-red-400 font-semibold">How VEDD works</Link>
        </p>
      </div>
    </PageTransition>
  );
}
