import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  Bell, BookOpen, CalendarDays, Check, ChevronRight, Flame, Globe,
  Coins, GraduationCap, Heart, Lock, Play, Sparkles, Trophy, Users,
} from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/hooks/use-auth";
import { UniversityCrest } from "@/components/university-crest";
import { UniversityOrientation, ORIENTATION_SEEN_KEY } from "@/components/university-orientation";
import VeddLogo from "@/components/ui/vedd-logo";
import { TOKEN_REWARDS, DAILY_VEDD_CAP, WEEKLY_VEDD_CAP, JOURNEY_FREE_MONTH_TOKENS } from "@shared/token-rewards";

/* VEDD University (Chris, Dec 15, 2026) — one home for every training:
   Workforce Academy courses, Ambassador Training, the 44-day journey,
   Daily Devotional, and Vault daily lessons. This page is the primary
   entry; the original pages/routes/deep links stay exactly as they were
   (nothing moved out from under a share link, token earn, or progress
   record). Every number below is read live from the same endpoints those
   pages use — no invented counts. Signed-out visitors see the catalog
   and honest "sign in to track" states. */

const WORKFORCE_COURSE_LESSONS: Record<number, number> = {
  1: 8, 2: 7, 3: 7, 4: 6, 5: 8, 6: 7, 7: 7, 8: 8, 9: 9, 10: 8, 11: 7, 12: 8, 13: 5, 14: 5,
};
const WORKFORCE_TOTAL_LESSONS = Object.values(WORKFORCE_COURSE_LESSONS).reduce((a, b) => a + b, 0); // 100
const AMBASSADOR_TOTAL_LESSONS = 100;
const JOURNEY_TOTAL_DAYS = 44;

type WorkforceProgress = { progress: { courseId: number; progress: number; completed: boolean; currentLesson: number }[] };
type AmbassadorProgress = { completedLessons?: string[] } | null;
type Journey = { currentDay: number; completedDays: number[]; streakDays: number; tokensEarned: number } | null;
type DevotionalStats = { totalCompleted: number; streak: number; todaySession: { is_completed: boolean } | null } | null;
type PathData = { streak: number; veddedDays: number; pillarsDone: number; complete: boolean } | null;
type DailyLessons = {
  core: { title: string; completed: boolean } | null;
  marketing: { title: string; completed: boolean } | null;
} | null;

const REMINDER_KEY = "vedd-university-reminder";
type Reminder = { enabled: boolean; time: string };

function loadReminder(): Reminder {
  try {
    const raw = localStorage.getItem(REMINDER_KEY);
    if (raw) return { enabled: false, time: "08:00", ...JSON.parse(raw) };
  } catch { /* fresh device */ }
  return { enabled: false, time: "08:00" };
}

function Bar({ pct }: { pct: number }) {
  return (
    <div className="h-2.5 rounded-full bg-white/10 overflow-hidden">
      <div
        className="h-full rounded-full transition-all"
        style={{ width: `${Math.min(100, Math.max(0, pct))}%`, background: "linear-gradient(90deg,#9a6f12,#f5cf6b)" }}
      />
    </div>
  );
}

export default function UniversityPage() {
  const { user } = useAuth();
  const [reminder, setReminder] = useState<Reminder>(loadReminder);
  const [now, setNow] = useState(new Date());
  const [orientationOpen, setOrientationOpen] = useState(false);

  // First visit: orientation popup opens once; dismissing remembers on device.
  useEffect(() => {
    try {
      if (!localStorage.getItem(ORIENTATION_SEEN_KEY)) setOrientationOpen(true);
    } catch { /* private mode — Watch button still works */ }
  }, []);
  const closeOrientation = () => {
    setOrientationOpen(false);
    try { localStorage.setItem(ORIENTATION_SEEN_KEY, new Date().toISOString()); } catch { /* private mode */ }
  };

  useEffect(() => {
    try { localStorage.setItem(REMINDER_KEY, JSON.stringify(reminder)); } catch { /* private mode */ }
  }, [reminder]);
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  const workforce = useQuery<WorkforceProgress>({
    queryKey: ["/api/workforce/course-progress"],
    queryFn: () => apiRequest("GET", "/api/workforce/course-progress").then((r) => r.json()),
    enabled: !!user,
  });
  const ambassador = useQuery<AmbassadorProgress>({
    queryKey: ["/api/ambassador/training/progress"],
    enabled: !!user,
  });
  const journey = useQuery<Journey>({
    queryKey: ["/api/ambassador/journey"],
    enabled: !!user,
  });
  const devotional = useQuery<DevotionalStats>({
    queryKey: ["/api/devotionals/my-stats"],
    queryFn: async () => {
      const res = await fetch("/api/devotionals/my-stats", { credentials: "include" });
      return res.ok ? res.json() : null;
    },
    enabled: !!user,
  });
  const path = useQuery<PathData>({
    queryKey: ["/api/vedd/path"],
    queryFn: () => apiRequest("GET", "/api/vedd/path").then((r) => r.json()),
    enabled: !!user,
  });
  const vault = useQuery<{ spendable: number; lifetimeEarned: number } | null>({
    queryKey: ["/api/vedd/vault-home"],
    queryFn: () => apiRequest("GET", "/api/vedd/vault-home").then((r) => r.json()),
    enabled: !!user,
  });
  const dailyLessons = useQuery<DailyLessons>({
    queryKey: ["/api/vedd/daily-lessons"],
    queryFn: () => apiRequest("GET", "/api/vedd/daily-lessons").then((r) => r.json()),
    enabled: !!user,
  });

  const m = useMemo(() => {
    const wfRows = workforce.data?.progress ?? [];
    const wfDone = wfRows.reduce(
      (sum, r) => sum + ((WORKFORCE_COURSE_LESSONS[r.courseId] ?? 0) * Math.min(100, r.progress || 0)) / 100,
      0,
    );
    const wfCoursesDone = wfRows.filter((r) => r.completed).length;
    const ambDone = Math.min(AMBASSADOR_TOTAL_LESSONS, ambassador.data?.completedLessons?.length ?? 0);
    const journeyDone = Math.min(JOURNEY_TOTAL_DAYS, journey.data?.completedDays?.length ?? 0);
    const overallTotal = WORKFORCE_TOTAL_LESSONS + AMBASSADOR_TOTAL_LESSONS + JOURNEY_TOTAL_DAYS;
    const overallDone = wfDone + ambDone + journeyDone;
    return {
      wfDone, wfCoursesDone, ambDone, journeyDone,
      overallPct: overallTotal ? (overallDone / overallTotal) * 100 : 0,
      streak: Math.max(path.data?.streak ?? 0, journey.data?.streakDays ?? 0, devotional.data?.streak ?? 0),
    };
  }, [workforce.data, ambassador.data, journey.data, path.data, devotional.data]);

  const devotionalDoneToday = !!devotional.data?.todaySession?.is_completed;
  const coreDone = !!dailyLessons.data?.core?.completed;
  const reminderDue =
    reminder.enabled &&
    now.toTimeString().slice(0, 5) >= reminder.time &&
    !(devotionalDoneToday && coreDone);

  const nextStep = !user
    ? { label: "Sign in to start your first lesson", href: "/auth" }
    : !devotionalDoneToday
      ? { label: "Today's Devotional — start with the Word", href: "/devotional" }
      : !coreDone
        ? { label: `Today's lesson${dailyLessons.data?.core?.title ? `: ${dailyLessons.data.core.title}` : ""}`, href: "/vault-home" }
        : m.journeyDone < JOURNEY_TOTAL_DAYS
          ? { label: `44-Day Journey — Day ${journey.data?.currentDay ?? m.journeyDone + 1}`, href: "/ambassador/free-path" }
          : m.wfDone < WORKFORCE_TOTAL_LESSONS
            ? { label: "Workforce Academy — pick up your course", href: "/workforce-academy" }
            : { label: "Ambassador Training — keep building", href: "/ambassador-training" };

  const tracks = [
    {
      name: "Workforce Academy",
      blurb: "14 courses, 100 lessons — AI, money, trading, business. Certificates on completion.",
      href: "/workforce-academy",
      icon: <GraduationCap className="h-5 w-5" />,
      done: m.wfDone, total: WORKFORCE_TOTAL_LESSONS, unit: "lessons",
      extra: user ? `${m.wfCoursesDone} of 14 courses finished` : null,
    },
    {
      name: "Ambassador Training",
      blurb: "100 lessons to learn it, live it, and teach it — the duplication playbook.",
      href: "/ambassador-training",
      icon: <Users className="h-5 w-5" />,
      done: m.ambDone, total: AMBASSADOR_TOTAL_LESSONS, unit: "lessons",
      extra: null,
    },
    {
      name: "44-Day Journey",
      blurb: "Free-to-Pro, one day at a time. Finish the journey, earn toward a free Premium month.",
      href: "/ambassador/free-path",
      icon: <CalendarDays className="h-5 w-5" />,
      done: m.journeyDone, total: JOURNEY_TOTAL_DAYS, unit: "days",
      extra: user && journey.data ? `Day ${journey.data.currentDay} of 44 · ${journey.data.streakDays}-day streak` : null,
    },
  ];

  return (
    <div className="min-h-screen text-white" style={{ background: "radial-gradient(120% 60% at 50% 0%, #241a05 0%, #0a0805 55%, #050403 100%)" }}>
      <div className="container mx-auto px-4 py-8 max-w-5xl">
        {/* Crest header */}
        <div className="text-center mb-8">
          <div className="flex justify-center mb-2"><UniversityCrest size={132} /></div>
          <div className="flex justify-center mb-1"><VeddLogo height={34} /></div>
          <h1 className="text-3xl md:text-4xl font-black tracking-wide" style={{ color: "#f5cf6b" }}>
            VEDD UNIVERSITY
          </h1>
          <p className="text-white/70 text-sm mt-2 max-w-xl mx-auto">
            Every training in one house — courses, devotional, ambassador training, and the
            44-day journey. Learn it plain, practice it on paper, then teach somebody else.
          </p>
          <button
            onClick={() => setOrientationOpen(true)}
            data-testid="button-watch-orientation"
            className="mt-4 inline-flex items-center gap-2 rounded-full bg-amber-400 text-black text-sm font-bold px-5 py-2.5"
          >
            <Play className="h-4 w-4" /> Watch Orientation — free start to ambassador rankings
          </button>
        </div>
        <UniversityOrientation open={orientationOpen} onClose={closeOrientation} />

        {reminderDue && (
          <div className="mb-6 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-4 flex items-center gap-3">
            <Bell className="h-5 w-5 text-amber-300 shrink-0" />
            <p className="text-sm">
              <span className="font-bold text-amber-200">Class is in session.</span>{" "}
              Your {reminder.time} reminder — today's devotional and lesson are still open.
            </p>
            <Link href={nextStep.href} className="ml-auto shrink-0 rounded-xl bg-amber-400 text-black text-sm font-bold px-3 py-2">
              Start
            </Link>
          </div>
        )}

        {/* Completion dashboard */}
        <section className="rounded-3xl border border-amber-400/25 bg-white/[0.03] p-5 mb-6">
          <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
            <div>
              <h2 className="text-lg font-bold">Your completion</h2>
              <p className="text-white/60 text-xs">
                {user ? "Live from your real progress — same records the lesson pages use." : "Sign in and this board tracks your real progress."}
              </p>
            </div>
            <div className="flex items-center gap-4">
              <div className="text-center">
                <div className="text-2xl font-black" style={{ color: "#f5cf6b" }}>{Math.round(m.overallPct)}%</div>
                <div className="text-[11px] text-white/60">overall</div>
              </div>
              <div className="text-center">
                <div className="text-2xl font-black flex items-center gap-1"><Flame className="h-5 w-5 text-orange-400" />{m.streak}</div>
                <div className="text-[11px] text-white/60">day streak</div>
              </div>
            </div>
          </div>
          <Bar pct={m.overallPct} />
          <Link href={nextStep.href} className="mt-4 flex items-center gap-2 rounded-2xl bg-amber-400 text-black font-bold px-4 py-3 text-sm">
            <Sparkles className="h-4 w-4" /> Next up: {nextStep.label}
            <ChevronRight className="h-4 w-4 ml-auto" />
          </Link>
          {!user && (
            <p className="mt-3 text-xs text-white/60 flex items-center gap-1">
              <Lock className="h-3.5 w-3.5" /> Progress, streaks, and certificates save to your account once you sign in.
            </p>
          )}
        </section>

        {/* Tracks */}
        <div className="grid md:grid-cols-3 gap-4 mb-6">
          {tracks.map((t) => {
            const pct = t.total ? (t.done / t.total) * 100 : 0;
            return (
              <Link key={t.href} href={t.href} className="block rounded-3xl border border-white/10 bg-white/[0.03] p-5 hover:border-amber-400/40 transition-colors">
                <div className="flex items-center gap-2 text-amber-300 mb-2">{t.icon}<span className="font-bold text-white">{t.name}</span></div>
                <p className="text-white/65 text-sm mb-4">{t.blurb}</p>
                <Bar pct={pct} />
                <div className="flex justify-between text-xs text-white/60 mt-2">
                  <span>{user ? `${Math.floor(t.done)} of ${t.total} ${t.unit}` : `${t.total} ${t.unit}`}</span>
                  <span className="font-bold text-amber-200">{user ? `${Math.round(pct)}%` : "Start free"}</span>
                </div>
                {t.extra && <p className="text-xs text-white/50 mt-1">{t.extra}</p>}
              </Link>
            );
          })}
        </div>

        {/* Today: devotional + daily lessons */}
        <div className="grid md:grid-cols-2 gap-4 mb-6">
          <Link href="/devotional" className="block rounded-3xl border border-white/10 bg-white/[0.03] p-5 hover:border-amber-400/40 transition-colors">
            <div className="flex items-center gap-2 text-red-300 mb-2"><Heart className="h-5 w-5" /><span className="font-bold text-white">Daily Devotional</span></div>
            <p className="text-white/65 text-sm mb-3">The Word first — Scripture, reflection, and how it ties to the chart.</p>
            <p className="text-sm">
              {user
                ? devotionalDoneToday
                  ? <span className="text-emerald-300 font-semibold flex items-center gap-1"><Check className="h-4 w-4" /> Done today · {devotional.data?.totalCompleted ?? 0} total · {devotional.data?.streak ?? 0}-day streak</span>
                  : <span className="text-amber-200 font-semibold">Not done yet today · {devotional.data?.totalCompleted ?? 0} total so far</span>
                : <span className="text-white/60">Open today's devotional</span>}
            </p>
          </Link>
          <Link href="/vault-home" className="block rounded-3xl border border-white/10 bg-white/[0.03] p-5 hover:border-amber-400/40 transition-colors">
            <div className="flex items-center gap-2 text-amber-300 mb-2"><BookOpen className="h-5 w-5" /><span className="font-bold text-white">Today's Lessons</span></div>
            <p className="text-white/65 text-sm mb-3">Daily core + marketing lessons and today's carousel — earn VEDD while you learn.</p>
            <p className="text-sm">
              {user
                ? coreDone
                  ? <span className="text-emerald-300 font-semibold flex items-center gap-1"><Check className="h-4 w-4" /> Core lesson done today</span>
                  : <span className="text-amber-200 font-semibold">{dailyLessons.data?.core?.title ? `Up next: ${dailyLessons.data.core.title}` : "Today's lesson is waiting"}</span>
                : <span className="text-white/60">See today's lessons in Vault Home</span>}
            </p>
          </Link>
        </div>


        {/* Earn your way in — existing Vault token economy, surfaced plain */}
        <section className="rounded-3xl border border-amber-400/25 bg-white/[0.03] p-5 mb-6">
          <div className="flex items-center gap-2 mb-2">
            <Coins className="h-5 w-5 text-amber-300" />
            <h2 className="font-bold text-lg">Free login. Learn. Earn your way to Premium.</h2>
          </div>
          <p className="text-white/65 text-sm mb-4">
            Yes — this is already live. Start free, keep learning every day, and the VEDD you
            earn stacks toward free Premium time. Bring others with you and the Ambassador
            side pays you for building the circle.
          </p>
          <div className="grid sm:grid-cols-3 gap-3 mb-4">
            <div className="rounded-2xl bg-black/30 border border-white/10 p-4">
              <div className="font-bold text-amber-200 text-sm mb-1">1 · Learn daily</div>
              <p className="text-white/65 text-xs leading-relaxed">
                Training lesson +{TOKEN_REWARDS.training_module} VEDD · daily carousel
                +{TOKEN_REWARDS.daily_carousel} VEDD. Caps keep it honest:
                {DAILY_VEDD_CAP}/day, {WEEKLY_VEDD_CAP.toLocaleString()}/week.
              </p>
            </div>
            <div className="rounded-2xl bg-black/30 border border-white/10 p-4">
              <div className="font-bold text-amber-200 text-sm mb-1">2 · Stack to free time</div>
              <p className="text-white/65 text-xs leading-relaxed">
                500 VEDD = 1 free Premium week · 2,000 = 1 free Premium month.
                Finish the 44-day journey and that run alone pays
                {JOURNEY_FREE_MONTH_TOKENS.toLocaleString()} VEDD. Path price for a free year: 12,000.
              </p>
            </div>
            <div className="rounded-2xl bg-black/30 border border-white/10 p-4">
              <div className="font-bold text-amber-200 text-sm mb-1">3 · Bring others</div>
              <p className="text-white/65 text-xs leading-relaxed">
                Ambassador referral split is 30%, with tiers as your circle grows.
                Teach what you learned — that's the whole University idea.
              </p>
            </div>
          </div>
          {user ? (
            <p className="text-sm mb-4">
              Your balance: <span className="font-black text-amber-200">{(vault.data?.spendable ?? 0).toLocaleString()} VEDD spendable</span>
              <span className="text-white/60"> · {(vault.data?.lifetimeEarned ?? 0).toLocaleString()} earned lifetime</span>
              {(vault.data?.spendable ?? 0) >= 500
                ? <span className="text-emerald-300 font-semibold"> — you can claim free Premium time now.</span>
                : <span className="text-white/60"> — {Math.max(0, 500 - (vault.data?.spendable ?? 0)).toLocaleString()} to your free week.</span>}
            </p>
          ) : (
            <p className="text-sm text-white/60 mb-4">Sign in free and your earned VEDD balance shows right here.</p>
          )}
          <div className="flex flex-wrap gap-3">
            <Link href="/vault-home" className="rounded-xl bg-amber-400 text-black text-sm font-bold px-4 py-2.5">Claim in Vault Home</Link>
            <Link href="/ambassador-training" className="rounded-xl bg-white/10 text-sm font-semibold px-4 py-2.5">Become an Ambassador</Link>
          </div>
        </section>

        {/* Daily reminder */}
        <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-5 mb-6">
          <div className="flex flex-wrap items-center gap-3">
            <Bell className="h-5 w-5 text-amber-300" />
            <div className="flex-1 min-w-[200px]">
              <h2 className="font-bold">Daily class reminder</h2>
              <p className="text-white/60 text-xs">
                Pick your time. The reminder shows here in the app when you open it after that
                time with class still open — no spam, and it stops once today's work is done.
              </p>
            </div>
            <input
              type="time"
              value={reminder.time}
              onChange={(e) => setReminder((r) => ({ ...r, time: e.target.value || "08:00" }))}
              className="rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-sm"
              aria-label="Reminder time"
            />
            <button
              onClick={() => setReminder((r) => ({ ...r, enabled: !r.enabled }))}
              className={`rounded-xl px-4 py-2 text-sm font-bold ${reminder.enabled ? "bg-amber-400 text-black" : "bg-white/10 text-white/80"}`}
            >
              {reminder.enabled ? "Reminder on" : "Turn on"}
            </button>
          </div>
        </section>

        {/* Teach others / certification */}
        <section className="rounded-3xl border border-amber-400/25 bg-white/[0.03] p-5 mb-6">
          <div className="flex items-center gap-2 mb-2">
            <Trophy className="h-5 w-5 text-amber-300" />
            <h2 className="font-bold text-lg">Teach it to others — VEDD Initiative</h2>
          </div>
          <p className="text-white/65 text-sm mb-4">
            The goal was never just you winning. Through the VEDD Initiative — our nonprofit
            arm being built to bring free AI, money, and trading education to everyday people —
            certified students become teachers in their own neighborhoods.
          </p>
          <div className="grid sm:grid-cols-4 gap-3 mb-4">
            {[
              ["1 · Learn", "Finish the lessons in plain words — no jargon left standing."],
              ["2 · Practice", "Do the work and test out. Paper and shadow first, real money last."],
              ["3 · Teach back", "Explain it to somebody else in your own words. If you can teach it, you own it."],
              ["4 · Certify", "Earn your certificate and lead classes under the VEDD Initiative."],
            ].map(([title, body]) => (
              <div key={title} className="rounded-2xl bg-black/30 border border-white/10 p-4">
                <div className="font-bold text-amber-200 text-sm mb-1">{title}</div>
                <p className="text-white/65 text-xs leading-relaxed">{body}</p>
              </div>
            ))}
          </div>
          <div className="rounded-2xl bg-black/30 border border-white/10 p-4 mb-4">
            <div className="font-bold text-sm mb-2">Teach-back prep checklist</div>
            <ul className="text-sm text-white/70 space-y-1.5">
              {[
                "Pick one lesson and say the main idea in one plain sentence.",
                "Show the exact picture — chart, diagram, or example — not just words about it.",
                "Name the risk out loud before the reward. No profit promises, ever.",
                "Give them one small practice action they can do today on paper.",
                "Close with the next lesson and when class meets again.",
              ].map((line) => (
                <li key={line} className="flex gap-2"><Check className="h-4 w-4 text-amber-300 shrink-0 mt-0.5" />{line}</li>
              ))}
            </ul>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link href="/certifications" className="rounded-xl bg-amber-400 text-black text-sm font-bold px-4 py-2.5">My certifications</Link>
            <Link href="/ambassador-training" className="rounded-xl bg-white/10 text-sm font-semibold px-4 py-2.5">Ambassador teach track</Link>
            <Link href="/community-impact" className="rounded-xl bg-white/10 text-sm font-semibold px-4 py-2.5">Community impact</Link>
          </div>
          <p className="text-white/50 text-xs mt-4 leading-relaxed">
            Straight talk: the VEDD Initiative nonprofit and its certification program are being
            built now — certificates earned in the Academy and Ambassador Training today are real
            records of your work, and they carry into the Initiative program as it formalizes.
            We don't claim accreditation we don't have yet.
          </p>
        </section>

        {/* Worldwide locations — future */}
        <section className="rounded-3xl border border-white/10 bg-white/[0.03] p-5 mb-8">
          <div className="flex items-center gap-2 mb-2">
            <Globe className="h-5 w-5 text-amber-300" />
            <h2 className="font-bold">Certification locations worldwide</h2>
          </div>
          <p className="text-white/65 text-sm leading-relaxed">
            Tulsa is home base. As the VEDD Initiative grows through future connections —
            libraries, churches, schools, and community partners — certified teachers will be
            able to host classes and certification sessions in cities around the world. Those
            locations aren't announced yet, so we won't list places that don't exist. When a
            city opens, it shows up here first.
          </p>
        </section>

        <p className="text-center text-white/40 text-xs pb-4">
          Not financial advice. Trading involves risk — paper and shadow first, always.
          Tokens have no cash value.
        </p>
      </div>
    </div>
  );
}
