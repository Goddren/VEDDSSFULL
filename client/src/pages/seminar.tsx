import { useState } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
  BookOpen, CalendarClock, CheckCircle2, Clock3, Eye, ListChecks,
  ShieldCheck, Video, Hourglass,
} from "lucide-react";
import {
  SEMINAR_EXPERIENCE_OPTIONS,
  SEMINAR_TITLE,
} from "@shared/seminar";
import { hasCampaignSignal, parseAttributionFromSearch } from "@shared/campaign-tracking";
import { getStoredAttribution } from "@/lib/campaign-tracking";

/* /seminar — VEDD Beginner Night registration (Dec 20, 2026).
   Free 90-minute virtual night for brand-new people. The date is NOT
   locked yet, so the page says "date announced soon — join the list"
   and never prints a proposed date as fact. Teach first, pitch last:
   what you learn and how the night runs come before the form, and the
   only pitch is one small start-free link at the very bottom.
   No earnings claims, no student stories. Practice / shadow / paper trading
   is labeled practice. The VEDD Initiative nonprofit is being built,
   not formed — no accreditation or tax-exempt claim. */

type SeminarStatusData = { enabled: boolean; full: boolean };
type RegisterResult = {
  ok: boolean;
  status: "registered" | "waitlisted";
  alreadyRegistered: boolean;
};

const LEARN_BLOCKS = [
  {
    icon: BookOpen,
    title: "The words, in plain talk",
    body: "Candle, trend, support, risk — every word broke down street-simple, so the chart stops sounding like a foreign language. Knowledge first, money later.",
  },
  {
    icon: Eye,
    title: "Watch before you touch anything",
    body: "You watch the VEDD brain read a live chart and call hold on, not yet, or a straight pass — with the reason said out loud. Watching is free. Guessing is what costs.",
  },
  {
    icon: ShieldCheck,
    title: "The leash on every trade",
    body: "How size gets capped and exits get planned before entry, so one bad trade cannot blow up the whole account. Count the cost first.",
  },
  {
    icon: ListChecks,
    title: "Practice that is labeled practice",
    body: "Shadow and paper trades run on real prices with practice money. We call it practice because that is what it is — never dressed up as real-money results.",
  },
];

const AGENDA = [
  { time: "First 20", topic: "The words + how a chart really reads" },
  { time: "Next 30", topic: "Watch the brain work a live chart, reasons out loud" },
  { time: "Next 20", topic: "Risk rules — size, exits, and staying in the game" },
  { time: "Last 20", topic: "Your questions + your free first steps after the night" },
];

function seminarAttribution() {
  /* The UTMs on THIS landing win for this registration; with none, the
     stored first touch rides along; with neither, the server defaults
     the campaign to vedd_seminar_virtual. */
  try {
    const landing = parseAttributionFromSearch(window.location.search, "/seminar");
    if (hasCampaignSignal(landing)) return landing;
    return getStoredAttribution() ?? landing;
  } catch {
    return undefined;
  }
}

export default function SeminarPage() {
  const { data: status } = useQuery<SeminarStatusData>({
    queryKey: ["/api/seminar/status"],
    queryFn: async () => {
      const res = await fetch("/api/seminar/status", { credentials: "include" });
      if (!res.ok) throw new Error(`status ${res.status}`);
      return res.json();
    },
    retry: false,
  });

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [mobile, setMobile] = useState("");
  const [consent, setConsent] = useState(false);
  const [experience, setExperience] = useState("");
  const [website, setWebsite] = useState(""); // honeypot — humans never see it
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<RegisterResult | null>(null);

  const closed = status?.enabled === false;
  const full = status?.enabled === true && status.full;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/seminar/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          name,
          email,
          mobile: mobile.trim() || undefined,
          consent,
          experience: experience || undefined,
          website,
          attribution: seminarAttribution(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error || "Something broke — try again in a minute.");
        return;
      }
      setResult(data as RegisterResult);
    } catch {
      setError("No connection — check your signal and try again.");
    } finally {
      setSubmitting(false);
    }
  }

  const inputCls =
    "w-full rounded-xl border border-gray-700 bg-black/40 px-3.5 py-3 text-base text-gray-100 placeholder:text-gray-500 focus:border-amber-400 focus:outline-none";

  return (
    <div className="min-h-screen bg-gradient-to-b from-gray-950 via-black to-gray-950 text-gray-100">
      <main className="mx-auto w-full max-w-3xl px-4 py-10 space-y-10">
        {/* ── Hero ─────────────────────────────────────────────────── */}
        <header className="space-y-4 text-center">
          <p className="text-xs font-extrabold uppercase tracking-[0.25em] text-red-400">
            VEDD AI Trading Vault
          </p>
          <h1 className="text-4xl md:text-5xl font-extrabold leading-tight">
            {SEMINAR_TITLE}
          </h1>
          <p className="text-lg text-gray-300 max-w-xl mx-auto">
            A free 90-minute virtual night for people starting from zero.
            Learn the words, watch the brain work, understand the risk —
            before a single dollar moves.
          </p>
          <div className="flex flex-wrap justify-center gap-2 text-sm font-semibold">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-900/70 bg-amber-950/40 px-3 py-1.5 text-amber-200">
              <CalendarClock className="h-4 w-4" /> Date announced soon — join the list
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-gray-800 bg-gray-900/70 px-3 py-1.5">
              <Clock3 className="h-4 w-4 text-amber-400" /> 90 minutes
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-gray-800 bg-gray-900/70 px-3 py-1.5">
              <Video className="h-4 w-4 text-amber-400" /> Virtual — from your phone
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-gray-800 bg-gray-900/70 px-3 py-1.5">
              Free — no card, no catch
            </span>
          </div>
          <p className="text-sm text-gray-400">
            The date is not locked yet, so we are not printing one. Drop your
            name and email below and the list hears first when it locks.
          </p>
          <a
            href="#register"
            className="inline-block rounded-xl bg-red-600 hover:bg-red-500 px-6 py-3 font-extrabold text-white"
          >
            {full ? "Join the waitlist" : "Save my seat"}
          </a>
        </header>

        {/* ── Teach first ──────────────────────────────────────────── */}
        <section className="space-y-4">
          <h2 className="text-2xl font-extrabold">What you walk away knowing</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {LEARN_BLOCKS.map((b) => (
              <div key={b.title} className="rounded-2xl border border-gray-800 bg-gray-900/60 p-5 space-y-2">
                <b.icon className="h-6 w-6 text-amber-400" />
                <h3 className="font-extrabold">{b.title}</h3>
                <p className="text-sm text-gray-300">{b.body}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="space-y-4">
          <h2 className="text-2xl font-extrabold">How the 90 minutes run</h2>
          <ol className="rounded-2xl border border-gray-800 bg-gray-900/60 divide-y divide-gray-800">
            {AGENDA.map((a) => (
              <li key={a.time} className="flex gap-4 p-4">
                <span className="shrink-0 font-extrabold text-amber-300 w-20">{a.time}</span>
                <span className="text-gray-200">{a.topic}</span>
              </li>
            ))}
          </ol>
          <p className="text-sm text-gray-400">
            Built for beginners. If you already trade, you are welcome too —
            just know the night starts at the foundation and builds up.
          </p>
        </section>

        <section className="rounded-2xl border border-gray-800 bg-gray-900/60 p-5 space-y-2">
          <h2 className="font-extrabold text-lg">Real talk before you sign up</h2>
          <ul className="text-sm text-gray-300 space-y-1.5 list-disc pl-5">
            <li>Nobody here promises profit. Trading can lose money — that is exactly why the night teaches risk first.</li>
            <li>Any practice, shadow, or paper trading you see is practice money on real prices, labeled that way.</li>
            <li>You do not need real money, a broker account, or experience to come learn.</li>
            <li>The VEDD Initiative — our nonprofit education arm — is being built right now, not formed yet. No accreditation or tax-exempt claim, just the work in the open.</li>
          </ul>
        </section>

        {/* ── Registration ─────────────────────────────────────────── */}
        <section id="register" className="rounded-2xl border border-amber-900/60 bg-gray-900/60 p-6 space-y-4 scroll-mt-6">
          <h2 className="text-2xl font-extrabold">
            {full ? "Seats are full — join the waitlist" : "Save your seat"}
          </h2>

          {closed ? (
            <p className="text-gray-300" role="status">
              Registration is closed right now. Check back soon — when it
              opens, this page is where the list lives.
            </p>
          ) : result ? (
            <div className="space-y-2" role="status" aria-live="polite">
              {result.status === "waitlisted" ? (
                <>
                  <p className="flex items-center gap-2 font-extrabold text-amber-300">
                    <Hourglass className="h-5 w-5" /> You are on the waitlist.
                  </p>
                  <p className="text-sm text-gray-300">
                    Seats filled before you got in, so your name is in line.
                    If a seat opens, the waitlist hears in order. The date is
                    still being locked — announced soon.
                  </p>
                </>
              ) : (
                <>
                  <p className="flex items-center gap-2 font-extrabold text-emerald-300">
                    <CheckCircle2 className="h-5 w-5" />
                    {result.alreadyRegistered ? "You are already on the list." : "You are in. Seat saved."}
                  </p>
                  <p className="text-sm text-gray-300">
                    {result.alreadyRegistered
                      ? "That email was already registered, so we kept your first spot — no double signup, nothing lost."
                      : "Your name is on the Beginner Night list."}{" "}
                    The date is still being locked — announced soon, and the
                    list hears first.
                  </p>
                </>
              )}
            </div>
          ) : (
            <form onSubmit={onSubmit} className="space-y-4" noValidate={false}>
              {full && (
                <p className="text-sm text-amber-200">
                  Every seat is taken right now. Join the waitlist and you
                  are next in line if one opens.
                </p>
              )}
              <div className="space-y-1.5">
                <label htmlFor="seminar-name" className="text-sm font-bold">Your name *</label>
                <input
                  id="seminar-name"
                  className={inputCls}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="First and last"
                  autoComplete="name"
                  required
                  maxLength={100}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="seminar-email" className="text-sm font-bold">Email *</label>
                <input
                  id="seminar-email"
                  type="email"
                  className={inputCls}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  autoComplete="email"
                  required
                  maxLength={254}
                />
                <p className="text-xs text-gray-500">This is how the date and the join link reach you.</p>
              </div>
              <div className="space-y-1.5">
                <label htmlFor="seminar-mobile" className="text-sm font-bold">
                  Mobile <span className="text-gray-500 font-semibold">(optional)</span>
                </label>
                <input
                  id="seminar-mobile"
                  type="tel"
                  className={inputCls}
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="(555) 555-5555"
                  autoComplete="tel"
                  maxLength={25}
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="seminar-experience" className="text-sm font-bold">
                  Where are you starting from? <span className="text-gray-500 font-semibold">(optional)</span>
                </label>
                <select
                  id="seminar-experience"
                  className={inputCls}
                  value={experience}
                  onChange={(e) => setExperience(e.target.value)}
                >
                  <option value="">Rather not say</option>
                  {SEMINAR_EXPERIENCE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </div>
              <label htmlFor="seminar-consent" className="flex items-start gap-2.5 text-sm text-gray-300 cursor-pointer">
                <input
                  id="seminar-consent"
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 accent-amber-400"
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                />
                <span>
                  Optional: text or email me about Beginner Night and VEDD
                  learning drops. Leave it unchecked and we only use your
                  email for this seminar list.
                </span>
              </label>
              {/* Honeypot: hidden from people, filled by bots. */}
              <input
                type="text"
                name="website"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                className="hidden"
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
              />
              {error && (
                <p className="rounded-xl border border-red-900/70 bg-red-950/40 px-4 py-3 text-sm text-red-200" role="alert">
                  {error}
                </p>
              )}
              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-60 px-6 py-3.5 font-extrabold text-white"
              >
                {submitting ? "Saving…" : full ? "Join the waitlist" : "Save my seat — free"}
              </button>
              <p className="text-xs text-gray-500 text-center">
                One signup per email. No card. No spam list resale — your
                info stays with VEDD for this list.
              </p>
            </form>
          )}
        </section>

        {/* ── Pitch last, small ────────────────────────────────────── */}
        <section className="text-center space-y-2">
          <p className="text-sm text-gray-400">
            Want to start learning before the night? The free lessons are
            already open — knowledge first, same as the seminar.
          </p>
          <Link href="/university" className="font-extrabold text-amber-300 underline">
            Start free at VEDD University →
          </Link>
        </section>

        <footer className="border-t border-gray-800 pt-5 space-y-2 text-xs text-gray-500">
          <p>
            Risk disclaimer: VEDD Beginner Night is education, not financial
            advice. Trading involves real risk of loss, including losing
            everything you put in. Nothing on this page or in the seminar
            promises profit or guarantees any result. Practice, shadow, and
            paper trading use practice money and do not prove real-money
            performance. Only trade money you can afford to lose, and do
            your own homework before any real trade.
          </p>
          <p>
            VEDD AI Trading Vault · The brain that trades while you sleep ·
            VEDD Initiative nonprofit education arm is being built, not
            formed yet.
          </p>
        </footer>
      </main>
    </div>
  );
}
