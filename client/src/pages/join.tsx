import { useState } from "react";
import { Link } from "wouter";
import { BookOpen, Eye, Coins, ChevronRight, Check, Flame, ShieldCheck, Users, RotateCcw, Video } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { PageTransition } from "@/components/vault-motion";

/* /join?ref=CODE — the referral landing (Vault Home v3, Dec 4, 2026;
   interactive v2 the same night). Spec: VAULT-HOME-LEADS-TRANSITIONS-
   SPEC.md §A2 + CAMS-CENTER-POP-SPEC.md §C. A referred visitor lands
   HERE, not on a paywall: the pitch is the trial/education side — start
   free, open on VEDDED Path Day 1 (the Word + Learn pillars, paper/
   shadow Watch). The auth page already captures ?ref= and pays the
   referrer the existing referral_signup price through the existing
   flow; this page just gets the visitor there with the code intact,
   and its email capture writes a 'page' lead the Circle can see.
   V2 makes the landing earn the click: a 3-tap "ARE YOU VEDDED?"
   check whose reveal maps the answers to the Path pillar they'd start
   with — honestly: everybody starts free on Day 1, the answers are
   never scored, they only pick which pillar gets shown first. The
   email capture moved into the reveal so the interaction carries it.
   The ref code is captured once at mount and persists through the
   whole flow — quiz, reveal, signup, and the lead all carry it. */

type QuizOption = { id: string; label: string };
const QUESTIONS: { q: string; options: QuizOption[] }[] = [
  {
    q: "Have you ever traded with real money?",
    options: [
      { id: "yes", label: "Yes" },
      { id: "notyet", label: "Not yet" },
    ],
  },
  {
    q: "When a trade goes against you, what's the move?",
    options: [
      { id: "chase", label: "Chase it" },
      { id: "plan", label: "Cut it by the plan" },
      { id: "freeze", label: "Freeze up" },
    ],
  },
  {
    q: "Who's watching your risk while you sleep?",
    options: [
      { id: "nobody", label: "Nobody" },
      { id: "app", label: "An app with no rules" },
      { id: "vedd", label: "VEDD's brain with a leash on every trade" },
    ],
  },
];

type QuizResult = { pillar: string; title: string; body: string };
function resultFor(answers: string[]): QuizResult {
  const [traded, move] = answers;
  if (traded === "notyet") {
    return {
      pillar: "Learn",
      title: "Your start: Path Day 1 — Knowledge first",
      body: "You have not risked a dollar yet — that is the best seat to start from. Day 1 opens with the Word and the day's lesson, every trading term in plain words, so the first trade you ever watch already makes sense.",
    };
  }
  if (move === "chase" || move === "freeze") {
    return {
      pillar: "Watch",
      title: "Your start: the Watch pillar — see the brain work before a dollar moves",
      body: "A trade going against you is where most accounts bleed — chasing it or freezing on it. On the Path you start by watching the brain take practice trades on real prices, every exit ruled before entry, until trading by the plan feels normal.",
    };
  }
  return {
    pillar: "Move",
    title: "Your start: Path Day 1 — the full five beats",
    body: "You already trade by a plan — Day 1 puts you on the daily game: Word, Learn, Watch, Move, Prove. Five beats a day, VEDD paid for showing up, and real tool trials unlocking as the days stack.",
  };
}

const VALUE_BLOCKS: { icon: typeof Coins; title: string; body: string; chip: string }[] = [
  {
    icon: Coins,
    title: "Free means free",
    body: "No card to start. Watch the brain work, take the lessons, run the paper lanes — and upgrade only if you decide it earned it.",
    chip: "Lesson 4 — Freedom · John 8:32",
  },
  {
    icon: BookOpen,
    title: "Learn the words",
    body: "The VEDD Initiative teaches every trading term in plain language, one lesson a day on the Path. Knowledge before money — you can't trust what you can't understand.",
    chip: "Lesson 1 — Knowledge · Hosea 4:6",
  },
  {
    icon: ShieldCheck,
    title: "A leash on every trade",
    body: "Every position the brain opens carries its risk rules with it — size capped, exits planned before entry. Count the cost first, then trade small enough to stay in the game.",
    chip: "Lesson 5 — Power / Refinement · Luke 14:28",
  },
  {
    icon: Users,
    title: "Your people earn with you",
    body: "Bring someone in, and when they go paid you earn 30% of their plan — every month they stay. What that adds up to depends on who you bring; nobody here will promise you a number.",
    chip: "Lesson 0 — Cipher · Ecclesiastes 4:9",
  },
];

export default function JoinPage() {
  const { user } = useAuth();
  /* The ref is captured ONCE, at mount, so it persists through the
     whole flow even if the visitor taps around — quiz, reveal, the
     lead write, and the signup link all read this same value. */
  const [ref] = useState(
    () => (typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("ref") || "" : "")
  );
  const [step, setStep] = useState(0); // 0..2 = questions, 3 = reveal
  const [answers, setAnswers] = useState<string[]>([]);
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState(""); // honeypot — see the hidden field below
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const authHref = ref ? `/auth?ref=${encodeURIComponent(ref)}` : "/auth";
  const result = step >= QUESTIONS.length ? resultFor(answers) : null;

  const answer = (id: string) => {
    const next = [...answers, id];
    setAnswers(next);
    setStep(step + 1);
  };
  const restart = () => {
    setAnswers([]);
    setStep(0);
  };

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
        <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight mt-2">ARE YOU VEDDED?</h1>
        <p className="text-lg text-gray-300 mt-2 font-semibold">Let's find out — 3 quick taps.</p>
        <p className="text-gray-400 mt-3">
          VEDD is the brain that trades while you sleep. Three taps and we'll show you exactly
          where you'd start — free, on <strong className="text-gray-200">Day 1 of the
          VEDDED Path</strong>: the daily Word, the day's lesson, and paper + shadow watch, so you
          see how it works with practice money before real money is ever discussed.
        </p>

        {/* ── The 3-tap check ─────────────────────────────────────────── */}
        <div className="rounded-2xl border border-red-900/50 bg-gray-900/60 p-5 sm:p-6 mt-6 overflow-hidden">
          {result === null ? (
            <div key={step} className="page-transition">
              <div className="flex items-center justify-between gap-3">
                <p className="text-xs font-bold uppercase tracking-widest text-gray-500">
                  Question {step + 1} of {QUESTIONS.length}
                </p>
                <div className="flex gap-1.5" aria-hidden="true">
                  {QUESTIONS.map((_, i) => (
                    <span key={i} className={`h-2 w-6 rounded-full ${i <= step ? "bg-red-500" : "bg-gray-700"}`} />
                  ))}
                </div>
              </div>
              <p className="text-xl font-extrabold mt-3">{QUESTIONS[step].q}</p>
              <div className="grid gap-2 mt-4">
                {QUESTIONS[step].options.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => answer(o.id)}
                    className="w-full text-left rounded-xl border border-gray-700 bg-gray-900/60 px-4 py-3.5 font-semibold text-gray-100 hover:border-red-600 hover:bg-gray-800/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                  >
                    {o.label}
                  </button>
                ))}
              </div>
              <p className="text-xs text-gray-600 mt-4">No typing, no wrong answers — this just picks where your Path starts.</p>
            </div>
          ) : (
            <div key="reveal" className="page-transition">
              <div className="vedd-burst">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-red-900/60 bg-red-950/40 px-3 py-1 text-xs font-bold text-red-200">
                  <Flame className="h-3.5 w-3.5" /> Your starting pillar: {result.pillar}
                </span>
                <p className="text-2xl font-extrabold mt-3 leading-snug">{result.title}</p>
                <p className="text-sm text-gray-400 mt-2">{result.body}</p>
                <p className="text-xs text-gray-500 mt-3">
                  Straight talk: everybody starts free on Day 1. Your answers didn't score you —
                  they only picked which pillar we show you first.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 mt-5">
                {user ? (
                  <Link
                    href="/vault-home"
                    className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-5 py-2.5 text-sm font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                  >
                    Open your Vault Home <ChevronRight className="h-4 w-4" />
                  </Link>
                ) : (
                  <a
                    href={authHref}
                    className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-5 py-2.5 text-sm font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                  >
                    Start free — Day 1 <ChevronRight className="h-4 w-4" />
                  </a>
                )}
                {user ? (
                  <Link
                    href="/cams-center"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-gray-700 bg-gray-800/60 px-4 py-2.5 text-sm font-bold text-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                  >
                    <Video className="h-4 w-4 text-red-400" /> Watch the Cams first
                  </Link>
                ) : (
                  <a
                    href={authHref}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-gray-700 bg-gray-800/60 px-4 py-2.5 text-sm font-bold text-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                  >
                    <Video className="h-4 w-4 text-red-400" /> Watch the Cams first
                  </a>
                )}
                <button
                  type="button"
                  onClick={restart}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-gray-500 hover:text-gray-300 px-2 py-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 rounded-lg"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Retake
                </button>
              </div>
              {!user && (
                <p className="text-xs text-gray-600 mt-2">
                  The Cams Center opens free inside your account — it watches your lanes, so it
                  needs you signed in first. No card, either way.
                </p>
              )}

              {!user && (
                <div className="border-t border-gray-800 mt-5 pt-4">
                  <p className="font-bold text-sm">Not ready to sign up? Send me my Day 1 start.</p>
                  <p className="text-xs text-gray-400 mt-1">
                    Drop your email and the person who invited you can see you are interested — no spam, no pressure.
                  </p>
                  {saved ? (
                    <p className="mt-3 flex items-center gap-2 text-sm text-emerald-400">
                      <Check className="h-4 w-4" /> Saved. When you are ready, "Start free — Day 1" above opens your Path.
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
                        {saving ? "Saving…" : "Send me my Day 1 start"}
                      </button>
                    </div>
                  )}
                  {error && <p className="text-sm text-red-300 mt-2">{error}</p>}
                  {!saved && (
                    <p className="text-[11px] text-gray-600 mt-3">
                      By sending your email you agree that VEDD — and the member who invited you —
                      can contact you about VEDD. No spam, no selling your info, and you can opt
                      out any time. See our{" "}
                      <Link href="/privacy" className="underline text-gray-400">Privacy Policy</Link>.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* ── Why starting matters ────────────────────────────────────── */}
        <h2 className="text-2xl font-extrabold tracking-tight mt-10">Why starting matters</h2>
        <p className="text-sm text-gray-400 mt-1">
          Starting is the whole game — here's what Day 1 actually gets you, in plain words.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
          {VALUE_BLOCKS.map((b) => (
            <div key={b.title} className="rounded-xl border border-gray-800 bg-gray-900/60 p-4">
              <b.icon className="h-5 w-5 text-amber-400" />
              <p className="font-bold mt-2 text-sm">{b.title}</p>
              <p className="text-xs text-gray-400 mt-1">{b.body}</p>
              <span className="inline-block rounded-full border border-red-900/60 bg-red-950/40 px-2.5 py-0.5 text-[11px] font-bold text-red-200 mt-3">
                {b.chip}
              </span>
            </div>
          ))}
        </div>

        <div className="rounded-2xl border border-gray-800 bg-gray-900/60 p-5 mt-4">
          <p className="font-bold flex items-center gap-2">
            <Flame className="h-5 w-5 text-red-500" /> Five beats a day
          </p>
          <p className="text-sm text-gray-400 mt-1">
            Word, Learn, Watch, Move, Prove. Finish the days, unlock real tool trials along the
            way, and work toward a free year earned on the calendar — every action paying VEDD,
            the token that powers the Vault.
          </p>
          <p className="text-sm text-gray-400 mt-2 flex items-center gap-2">
            <Eye className="h-4 w-4 text-amber-400 shrink-0" />
            Paper trading and shadow lanes are open from Day 1 — practice numbers, real mechanics, not a promise of live results.
          </p>
        </div>

        <p className="text-xs text-gray-600 mt-6">
          Trading involves risk. VEDD is a tool for learning and trading — nothing here is a promise
          of profit. <Link href="/vedd-tokenomics" className="text-red-400 font-semibold">How VEDD works</Link>
        </p>
      </div>
    </PageTransition>
  );
}
