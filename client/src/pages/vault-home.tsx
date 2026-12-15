import { useEffect, useRef, useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  Coins, Trophy, Lock, Check, ChevronRight, Eye, FlaskConical,
  Radio, BookOpen, Flame, Shirt, Sparkles, Users, CalendarDays, Copy,
} from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import {
  TOKEN_REWARDS, VAULT_RANKS, VAULT_PERKS, VAULT_REDEMPTIONS, FREE_PATH_MILESTONES,
} from "@shared/token-rewards";
import { PageTransition, RevealSection, useCountUp, useInView } from "@/components/vault-motion";
import CamsCenterCard from "@/components/cams-center-card";
import TodaysCarouselCard from "@/components/todays-carousel";
import { TrainingDropCard } from "@/pages/training-drop";
import { BrainRoadCard } from "@/components/brain-monitor-panel";
import { LessonPractice } from "@/components/lesson-practice";
import { ShareButton } from "@/components/share-button";
import { lessonShareText, lessonShareUrl } from "@shared/share-links";
import { VAULT_PRACTICE } from "@shared/vault-practice";
import { vaultLessonVisualFor } from "@shared/vault-lesson-visuals";
import { LessonVisualBlock } from "@/components/lesson-visual";
import { ACADEMY_PROOF_LINE, COURSE14_PROOF_LINE } from "@shared/academy-proof";

/* Vault Home — the YG → OG member rewards dashboard (Dec 4, 2026).
   Specs: VAULT-HOME-SPEC.md (v1), VEDDED-PATH-SPEC.md (v2),
   VAULT-HOME-LEADS-TRANSITIONS-SPEC.md (v3: leads + Your Circle,
   responsive web layout, unique transitions, gamified surface).
   All numbers come from @shared/token-rewards (the single source of
   truth) and the /api/vedd endpoints — nothing is priced or promised
   locally. The earn currency is VEDD, the token that powers the Vault
   (see /vedd-tokenomics): lifetimeEarned is VEDD earned in the reward
   ledger; veddTokenBalance is VEDD delivered to the member's wallet. */

type VaultHomeData = {
  username: string | null;
  lifetimeEarned: number;
  pending: number;
  verified: number;
  redeemedTokens: number;
  spendable: number;
  veddTokenBalance: number;
  deliveredVedd?: number;
  pendingDelivery?: number;
  referralCode: string | null;
  rank: (typeof VAULT_RANKS)[number];
  nextRank: (typeof VAULT_RANKS)[number] | null;
  subscription: { planId: number | null; status: string; currentPeriodEnd: string | null };
  redemptionsEnabled: boolean;
  leadsEnabled: boolean;
  transitionsEnabled: boolean;
};

type MissionTask = {
  actionType: string; label: string; veddReward: number; maxCount: number;
  category: string; description: string; completedCount: number;
  earnedVedd: number; completed: boolean;
};
type PathData = {
  date: string;
  pillars: { id: string; name: string; blurb: string; href: string; done: boolean }[];
  pillarsDone: number;
  complete: boolean;
  streak: number;
  veddedDays: number;
  pathDayCount: number;
  trials: { pathDay: number; tool: string; href: string; lesson: string; unlocked: boolean }[];
  recentDays: { day: string; pillarsDone: number; complete: boolean }[];
};

type MissionsData = {
  dailyEarned: number; weeklyEarned: number; dailyCap: number; weeklyCap: number;
  devotionalDaysThisWeek: number; tasks: MissionTask[];
};

type DailyLesson = {
  id: string; label: string; title: string; word: string; detail: string;
  videoUrl: string; cards: string[]; completed: boolean; reward: number;
};
type DailyLessonsData = {
  enabled: boolean; pathDay: number;
  core: DailyLesson | null; marketing: DailyLesson | null;
};

type CircleMember = {
  key: string; kind: string; name: string; status: string;
  statusLabel: string; pathDay: number; joinedAt: string | null; rank: number;
};
type CircleData = {
  enabled: boolean;
  referralCode: string | null;
  counts: { leads: number; started: number; onPath: number; paid: number };
  weeklyTokens: number;
  members: CircleMember[];
};

const MISSION_LINKS: Record<string, string> = {
  devotional_solo: "/devotional",
  devotional_group: "/devotional",
  devotional_streak_bonus: "/devotional",
  strategy_review: "/weekly-strategy",
  analysis_view: "/analysis",
  live_monitor_check: "/live-monitor",
  blog_share: "/blog",
  daily_comment: "/community",
  grant_apply: "/grants",
  training_module: "/ambassador-training",
  lesson_video_core: "/vault-home",
  lesson_video_marketing: "/vault-home",
  daily_carousel: "/vault-home",
  daily_post: "/social-hub",
  event_hosting: "/community",
  event_attendance: "/community",
  journey_day_complete: "/ambassador/free-path",
};

const EARN_LABELS: Record<string, string> = {
  daily_post: "Post VEDD content",
  daily_comment: "Comment in the community",
  referral_signup: "A friend signs up with your link",
  referral_subscription: "Your referral subscribes",
  challenge_completion: "Finish a challenge",
  event_hosting: "Host a community event",
  event_attendance: "Attend a community event",
  journey_day_complete: "Free-to-Pro journey day",
  journey_streak_bonus: "7-day journey streak bonus",
  journey_completion_bonus: "Finish the 44-day journey",
  referral_profit_share: "Copy-trade profit share",
  wear_to_earn: "Wear-to-earn — post yourself in VEDD gear",
  devotional_solo: "Daily devotional (solo)",
  devotional_group: "Group devotional",
  strategy_review: "Review the weekly strategy",
  analysis_view: "Read the brain's chart analysis",
  live_monitor_check: "Check the live monitor",
  blog_share: "Share a blog article",
  grant_apply: "Apply for a grant",
  training_module: "Finish a training module",
  devotional_streak_bonus: "5-day devotional streak bonus",
  lesson_video_core: "Watch today's core lesson video",
  lesson_video_marketing: "Watch today's marketing lesson video",
  daily_carousel: "Complete today's carousel",
};

const PERK_LINKS: Record<string, string> = {
  paper_shadow: "/paper-trades",
  merch_tier_1: "/vedd-clothing",
  merch_tier_2: "/vedd-clothing",
  merch_tier_3: "/vedd-clothing",
  strategy_reviews: "/weekly-strategy",
};

const CHIP_STYLES: Record<string, string> = {
  new: "bg-gray-800 text-gray-300",
  invited: "bg-sky-900/60 text-sky-300",
  signed_up: "bg-emerald-900/60 text-emerald-300",
  on_path: "bg-amber-900/60 text-amber-300",
  trial: "bg-violet-900/60 text-violet-300",
  paid: "bg-red-900/60 text-red-300",
};

const WEEKDAY_LETTERS = ["S", "M", "T", "W", "T", "F", "S"];

function fmt(n: number): string {
  return Math.floor(n).toLocaleString("en-US");
}

/** A number that counts up when its section scrolls into view (or on
 *  mount for above-the-fold numbers). Fixed-width slot — no shift. */
function AnimatedNumber({ value, active = true }: { value: number; active?: boolean }) {
  const shown = useCountUp(value, active);
  return <span className="num-slot">{fmt(shown)}</span>;
}

/** One daily lesson: narrated video + its explainer cards + the count-it
 *  button. Watching is the member's word (same honor system as the rest
 *  of the missions board); the server enforces once-a-day per track. */
function DailyLessonCard({ lesson, pillarLine, pending, onComplete }: {
  lesson: DailyLesson;
  pillarLine: string;
  pending: boolean;
  onComplete: () => void;
}) {
  return (
    <div className="rounded-2xl border border-gray-800 bg-gray-900/60 p-4">
      <p className="text-xs font-bold uppercase tracking-widest text-red-400">{lesson.label} · {pillarLine}</p>
      <h3 className="text-xl font-extrabold mt-1">{lesson.title}</h3>
      <p className="text-sm text-gray-400 mt-0.5">
        The word: <span className="text-gray-200 font-semibold">{lesson.word}</span> · {lesson.detail}
      </p>
      {vaultLessonVisualFor(lesson.id) && (
        <div className="mt-3">
          <LessonVisualBlock
            visual={vaultLessonVisualFor(lesson.id)!}
            lessonTitle={lesson.title}
          />
        </div>
      )}
      <video
        className="w-full max-w-[320px] mx-auto mt-3 rounded-xl border border-gray-800 bg-black block"
        style={{ aspectRatio: "9 / 16" }}
        controls
        playsInline
        preload="none"
        poster={lesson.cards[0]}
        src={lesson.videoUrl}
      />
      <div className="flex gap-2 mt-3 overflow-x-auto pb-1" aria-label={`${lesson.title} explainer cards`}>
        {lesson.cards.map((c, i) => (
          <img key={c} src={c} alt={`${lesson.title} explainer card ${i + 1}`} loading="lazy"
            className="h-32 w-auto rounded-lg border border-gray-800 shrink-0" />
        ))}
      </div>
      {lesson.completed ? (
        <p className="mt-3 inline-flex items-center gap-2 text-sm font-bold text-emerald-400">
          <Check className="h-4 w-4" /> Counted for today · +{lesson.reward} VEDD
        </p>
      ) : (
        <button
          type="button"
          onClick={onComplete}
          disabled={pending}
          className="mt-3 inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-500 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
        >
          <Coins className="h-4 w-4" /> I watched it — count my lesson (+{lesson.reward})
        </button>
      )}
      <div className="mt-3">
        <ShareButton title={lesson.title}
          text={lessonShareText(lesson.title, `The word: ${lesson.word}. ${lesson.detail}`)}
          url={lessonShareUrl("vault", lesson.id)} />
      </div>
      {VAULT_PRACTICE[lesson.id] && (
        <LessonPractice
          surface="vault"
          practiceKey={lesson.id}
          practice={VAULT_PRACTICE[lesson.id]}
          masteredLabel="Lesson mastered"
        />
      )}
    </div>
  );
}

export default function VaultHomePage() {
  const [redeemMsg, setRedeemMsg] = useState<string | null>(null);
  const [redeemErr, setRedeemErr] = useState<string | null>(null);
  const [toast, setToast] = useState<{ amount: number; label: string; key: number } | null>(null);
  const [copied, setCopied] = useState(false);

  const { data: home, isLoading } = useQuery<VaultHomeData>({
    queryKey: ["/api/vedd/vault-home"],
    queryFn: () => apiRequest("GET", "/api/vedd/vault-home").then((r) => r.json()),
  });
  const { data: missions } = useQuery<MissionsData>({
    queryKey: ["/api/vedd/daily-missions"],
    queryFn: () => apiRequest("GET", "/api/vedd/daily-missions").then((r) => r.json()),
  });
  const { data: path } = useQuery<PathData>({
    queryKey: ["/api/vedd/path"],
    queryFn: () => apiRequest("GET", "/api/vedd/path").then((r) => r.json()),
  });
  const { data: circle } = useQuery<CircleData>({
    queryKey: ["/api/vedd/circle"],
    queryFn: () => apiRequest("GET", "/api/vedd/circle").then((r) => r.json()),
    enabled: !!home && home.leadsEnabled,
  });
  const { data: lessons } = useQuery<DailyLessonsData>({
    queryKey: ["/api/vedd/daily-lessons"],
    queryFn: () => apiRequest("GET", "/api/vedd/daily-lessons").then((r) => r.json()),
  });

  const [ringRef, ringInView] = useInView<HTMLDivElement>();
  const [circleRef, circleInView] = useInView<HTMLDivElement>();

  /* Token toast: when a mission flips to complete while the member is
   * looking at the board, celebrate the exact VEDD it paid. The first
   * load only seeds the map — no toast for yesterday's work. */
  const prevCompleted = useRef<Map<string, boolean> | null>(null);
  useEffect(() => {
    if (!missions) return;
    if (prevCompleted.current) {
      for (const t of missions.tasks) {
        if (t.completed && prevCompleted.current.get(t.actionType) === false) {
          setToast({ amount: t.veddReward, label: t.label, key: Date.now() });
        }
      }
    }
    prevCompleted.current = new Map(missions.tasks.map((t) => [t.actionType, t.completed]));
  }, [missions]);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(id);
  }, [toast]);

  const redeem = useMutation({
    mutationFn: (tokens: number) =>
      apiRequest("POST", "/api/vedd/redeem", { tokens }).then((r) => r.json()),
    onSuccess: (data: any) => {
      setRedeemErr(null);
      setRedeemMsg(
        `${data.days} days of ${data.planName} are yours — your access runs through ${new Date(data.periodEnd).toLocaleDateString()}.`
      );
      queryClient.invalidateQueries({ queryKey: ["/api/vedd/vault-home"] });
      queryClient.invalidateQueries({ queryKey: ["/api/subscription"] });
    },
    onError: (err: any) => {
      setRedeemMsg(null);
      setRedeemErr(err?.message || "That claim did not go through. Try again in a minute.");
    },
  });

  const lessonComplete = useMutation({
    mutationFn: (track: "core" | "marketing") =>
      apiRequest("POST", "/api/vedd/lesson-complete", { track }).then((r) => r.json()),
    onSuccess: (data: any) => {
      if (data?.rewarded) {
        setToast({ amount: data.amount ?? 50, label: "Lesson counted", key: Date.now() });
      }
      queryClient.invalidateQueries({ queryKey: ["/api/vedd/daily-lessons"] });
      queryClient.invalidateQueries({ queryKey: ["/api/vedd/path"] });
      queryClient.invalidateQueries({ queryKey: ["/api/vedd/vault-home"] });
      queryClient.invalidateQueries({ queryKey: ["/api/vedd/daily-missions"] });
    },
  });

  if (isLoading || !home) {
    return (
      <div className="container mx-auto px-4 py-10 max-w-3xl">
        <p className="text-gray-400">Loading your Vault Home…</p>
      </div>
    );
  }

  const transitions = home.transitionsEnabled;
  const rank = home.rank;
  const next = home.nextRank;
  const progress = next
    ? Math.min(1, Math.max(0, (home.lifetimeEarned - rank.minLifetime) / (next.minLifetime - rank.minLifetime)))
    : 1;
  const toGo = next ? Math.max(0, next.minLifetime - home.lifetimeEarned) : 0;
  const RING_C = 2 * Math.PI * 52;
  const ringOffset = transitions && !ringInView ? RING_C : RING_C * (1 - progress);

  const unlockedPerks = VAULT_PERKS.filter((p) => rank.rank >= p.minRank);
  const lockedPerks = VAULT_PERKS.filter((p) => rank.rank < p.minRank);
  const dailyTasks = (missions?.tasks || []).filter((t) => t.category === "daily");
  const weeklyTasks = (missions?.tasks || []).filter((t) => t.category === "weekly");

  const shareUrl = circle?.referralCode
    ? `${window.location.origin}/join?ref=${circle.referralCode}`
    : null;
  const copyShareUrl = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard blocked — the link is on screen to copy by hand */ }
  };

  return (
    <div className="container mx-auto px-4 py-6 max-w-7xl" data-transitions={transitions ? "on" : "off"}>
      <PageTransition disabled={!transitions}>
        {/* ── Welcome ─────────────────────────────────────────── */}
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight">
            Welcome back{home.username ? `, ${home.username}` : ""}
          </h1>
          <p className="text-gray-400 mt-1">
            Your home base. Learn, earn, and unlock more of the Vault — one day at a time.
          </p>
        </div>

        <div className="grid gap-6 lg:grid-cols-[300px_minmax(0,1fr)_330px] items-start mt-6">
          {/* ── Left rail: rank + next rank ─────────────────────── */}
          <div className="space-y-6 min-w-0">
            <RevealSection variant="pop" disabled={!transitions}>
              <div ref={ringRef} className="rounded-2xl border border-gray-800 bg-gray-900/60 p-5 flex flex-col items-center text-center gap-4">
                <div className="relative shrink-0">
                  <svg width="120" height="120" viewBox="0 0 120 120">
                    <circle cx="60" cy="60" r="52" fill="none" stroke="#26292f" strokeWidth="8" />
                    <circle
                      cx="60" cy="60" r="52" fill="none" stroke="#dc2626" strokeWidth="8"
                      strokeLinecap="round" strokeDasharray={RING_C}
                      strokeDashoffset={ringOffset}
                      transform="rotate(-90 60 60)"
                      className="rank-ring-progress"
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-[10px] uppercase tracking-widest text-gray-400">Rank</span>
                    <span className="text-xl font-extrabold leading-none">{rank.short}</span>
                  </div>
                </div>
                <div className="min-w-0">
                  <p className="text-xs uppercase tracking-widest text-gray-500">Current rank</p>
                  <p className="text-2xl font-extrabold">{rank.name}</p>
                  <p className="text-amber-400 font-bold flex items-center justify-center gap-1 mt-1">
                    <Coins className="h-4 w-4" /> <AnimatedNumber value={home.lifetimeEarned} /> lifetime VEDD earned
                  </p>
                  <p className="text-sm text-gray-400">
                    {fmt(home.spendable)} spendable · {fmt(home.pending)} still being verified
                  </p>
                  <p className="text-sm text-gray-400 mt-1">
                    {fmt(home.deliveredVedd ?? home.veddTokenBalance)} VEDD delivered to your wallet
                    {(home.pendingDelivery ?? 0) > 0 && <> · {fmt(home.pendingDelivery ?? 0)} earned, delivery pending</>}
                  </p>
                  <p className="text-xs text-gray-500 mt-2">
                    Rewards are paid in VEDD, the token that powers the Vault — verified VEDD is
                    sent to your connected wallet.{" "}
                    <Link href="/vedd-tokenomics" className="text-red-400 font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 rounded">
                      How VEDD works
                    </Link>
                  </p>
                  <p className="text-sm text-gray-500 mt-2">{rank.blurb}</p>
                </div>
              </div>
            </RevealSection>

            {/* ── Next rank ─────────────────────────────────────── */}
            <RevealSection variant="fade-rise" disabled={!transitions}>
              {next ? (
                <div className="rounded-2xl border border-red-900/50 bg-gray-900/60 p-5">
                  <p className="text-xs uppercase tracking-widest text-gray-500">Next rank</p>
                  <div className="flex items-center justify-between mt-1">
                    <p className="text-xl font-bold">{next.name}</p>
                    <p className="text-sm text-gray-400">{fmt(toGo)} VEDD to go</p>
                  </div>
                  <div className="h-2 rounded-full bg-gray-800 mt-3 overflow-hidden">
                    <div className="h-full bg-red-600 rounded-full transition-all duration-700" style={{ width: `${Math.round(progress * 100)}%` }} />
                  </div>
                  {progress >= 0.9 && (
                    <p className="text-sm font-bold text-red-400 mt-2 flex items-center gap-2">
                      <span className="h-2 w-2 rounded-full bg-red-500 pulse-ready inline-block" /> Level Up Ready — almost there
                    </p>
                  )}
                  <p className="text-sm text-gray-500 mt-2">{next.blurb}</p>
                </div>
              ) : (
                <div className="rounded-2xl border border-amber-700/50 bg-gray-900/60 p-5 flex items-center gap-3">
                  <Trophy className="h-6 w-6 text-amber-400 shrink-0" />
                  <p className="text-sm text-gray-300">Top of the ladder. OG status — every perk on this page is yours.</p>
                </div>
              )}
            </RevealSection>
          </div>

          {/* ── Center: Path, watch, missions ───────────────────── */}
          <div className="space-y-6 min-w-0">
            {/* ── The VEDDED Path: today's calendar ─────────────── */}
            {path && (
              <RevealSection variant="fade-rise" disabled={!transitions}>
                <h2 className="text-lg font-bold flex items-center gap-2">
                  <Flame className={`h-5 w-5 text-red-500 ${transitions ? "flame-flicker" : ""}`} /> The VEDDED Path — today
                </h2>
                <p className="text-sm text-gray-400 mt-1">
                  Five beats a day. Finish all five and the day counts as VEDDED. This calendar is the
                  road to the free year at the Path price — 12,000 tokens, half the straight rate.
                </p>
                <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-sm">
                  <span className="text-gray-300"><span className="font-extrabold text-amber-400">{path.streak}</span> day streak</span>
                  <span className="text-gray-300"><span className="font-extrabold text-amber-400">{path.veddedDays}</span> VEDDED days</span>
                  <span className="text-gray-300">Path Day <span className="font-extrabold text-amber-400">{path.pathDayCount + (path.pillarsDone > 0 ? 0 : 1)}</span></span>
                  <span className={`ml-auto font-bold ${path.complete ? "text-emerald-400" : "text-gray-400"}`}>
                    {path.complete ? "Today is VEDDED ✓" : `${path.pillarsDone} of 5 done`}
                  </span>
                </div>
                {/* Streak strip: the last 7 days, from real Path rows */}
                <div className="flex items-end gap-2 mt-3" aria-label={`Current streak: ${path.streak} days`}>
                  {path.recentDays.map((d) => {
                    const dow = WEEKDAY_LETTERS[new Date(`${d.day}T00:00:00Z`).getUTCDay()];
                    return (
                      <div key={d.day} className="flex flex-col items-center gap-1">
                        <span
                          className={`flex h-8 w-8 items-center justify-center rounded-full border text-[11px] font-extrabold ${
                            d.complete
                              ? "bg-red-600 border-red-600 text-white"
                              : d.pillarsDone > 0
                                ? "border-amber-600 text-amber-400"
                                : "border-gray-700 text-gray-600"
                          }`}
                        >
                          {d.complete ? <Flame className="h-4 w-4" /> : d.pillarsDone > 0 ? d.pillarsDone : "·"}
                        </span>
                        <span className="text-[10px] text-gray-500">{dow}</span>
                      </div>
                    );
                  })}
                  <span className="text-xs text-gray-500 pb-4 pl-1">Your last 7 days — a full red flame is a VEDDED day.</span>
                </div>
                <div className="rounded-2xl border border-gray-800 bg-gray-900/60 mt-3 divide-y divide-gray-800">
                  {path.pillars.map((p, i) => (
                    <Link key={p.id} href={p.href} className="flex items-center gap-3 p-4 hover:bg-gray-800/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-red-500">
                      <span className="flex h-7 w-7 items-center justify-center rounded-md bg-gray-800 text-[11px] font-extrabold text-red-400 shrink-0">{i + 1}</span>
                      <span className={`flex h-6 w-6 items-center justify-center rounded-full border ${p.done ? "bg-emerald-600 border-emerald-600" : "border-gray-600"}`}>
                        {p.done && <Check className={`h-4 w-4 text-white ${transitions ? "check-draw" : ""}`} />}
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="block font-semibold text-sm">{p.name}</span>
                        <span className="block text-xs text-gray-400 truncate">{p.blurb}</span>
                      </span>
                      <ChevronRight className="h-4 w-4 text-gray-600" />
                    </Link>
                  ))}
                </div>

                <h3 className="text-sm font-bold uppercase tracking-widest text-gray-500 mt-5">Tool trials on the Path</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-2">
                  {path.trials.map((t) => (
                    <div key={t.pathDay} className={`rounded-xl border p-4 ${t.unlocked ? "border-red-900/60 bg-gray-900/60" : "border-gray-800 bg-gray-900/40 opacity-70"}`}>
                      <p className="text-xs text-gray-500">Path Day {t.pathDay}</p>
                      <p className="font-bold mt-0.5 flex items-center gap-2">
                        {t.unlocked ? t.tool : <><Lock className="h-4 w-4 text-gray-500" /> {t.tool}</>}
                      </p>
                      <p className="text-xs text-gray-400 mt-1">{t.lesson}</p>
                      {t.unlocked && (
                        <Link href={t.href} className="inline-flex items-center gap-1 text-sm text-red-400 font-semibold mt-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 rounded">
                          Open the tool <ChevronRight className="h-4 w-4" />
                        </Link>
                      )}
                    </div>
                  ))}
                </div>
              </RevealSection>
            )}

            {/* ── Today's Lessons: the tunnel's daily teaching ──── */}
            {lessons?.enabled && lessons.core && lessons.marketing && (
              <RevealSection variant="fade-rise" disabled={!transitions}>
                <h2 className="text-lg font-bold flex items-center gap-2">
                  <BookOpen className="h-5 w-5 text-red-500" /> Today's Lessons — Path Day {lessons.pathDay}
                </h2>
                <p className="text-sm text-gray-400 mt-1">
                  Two short videos a day, with a voice walking you through them. The core lesson
                  carries the <span className="text-gray-200 font-semibold">Word</span> and the{" "}
                  <span className="text-gray-200 font-semibold">Learn</span>. The marketing lesson
                  carries the <span className="text-gray-200 font-semibold">Move</span>. Watch the
                  whole lesson, then count it — 50 VEDD each, once a day.
                </p>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mt-4">
                  <DailyLessonCard
                    lesson={lessons.core}
                    pillarLine="The Word + Learn"
                    pending={lessonComplete.isPending}
                    onComplete={() => lessonComplete.mutate("core")}
                  />
                  <DailyLessonCard
                    lesson={lessons.marketing}
                    pillarLine="The Move"
                    pending={lessonComplete.isPending}
                    onComplete={() => lessonComplete.mutate("marketing")}
                  />
                </div>
              </RevealSection>
            )}

            {/* ── Today's Carousel: the daily Word + lesson deck ──── */}
            <TodaysCarouselCard />

            {/* ── Workforce Academy proof (Course 14) ──── */}
            <Link href="/workforce-academy" className="block rounded-xl border border-gray-800 bg-gray-900/60 p-4 hover:border-red-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500">
              <p className="font-bold flex items-center gap-2"><BookOpen className="h-5 w-5 text-red-500" /> Workforce Academy — free</p>
              <p className="text-xs text-gray-400 mt-1">{ACADEMY_PROOF_LINE}</p>
              <p className="text-xs text-gray-400 mt-1">{COURSE14_PROOF_LINE}</p>
            </Link>

            {/* ── Daily AI Engineer Training Drop ──── */}
            <TrainingDropCard />

            {/* ── Brain Monitor: road to real profits, timeframe up front ── */}
            <BrainRoadCard />

            {/* ── Cams Center: the Watch pillar's home ────────────── */}
            <CamsCenterCard />

            {/* ── Watch it work: paper + shadow ─────────────────── */}
            <div>
              <h2 className="text-lg font-bold flex items-center gap-2"><Eye className="h-5 w-5 text-red-500" /> Watch it work while you earn</h2>
              <p className="text-sm text-gray-400 mt-1">
                Paper trading and shadow mode are open from day one. Practice money, real mechanics —
                watch what the brain takes, what it passes on, and how it ends. Practice numbers show you
                how it works; they are not a promise of live results.
              </p>
              <RevealSection variant="stagger" disabled={!transitions} className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3">
                <Link href="/paper-trades" className="rounded-xl border border-gray-800 bg-gray-900/60 p-4 hover:border-red-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500">
                  <FlaskConical className="h-5 w-5 text-amber-400" />
                  <p className="font-bold mt-2">Paper Trading</p>
                  <p className="text-xs text-gray-400 mt-1">Trade with practice money. Learn by doing, lose nothing.</p>
                </Link>
                <Link href="/live-monitor" className="rounded-xl border border-gray-800 bg-gray-900/60 p-4 hover:border-red-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500">
                  <Radio className="h-5 w-5 text-amber-400" />
                  <p className="font-bold mt-2">Live Monitor</p>
                  <p className="text-xs text-gray-400 mt-1">Watch the signals fire in plain words as they happen.</p>
                </Link>
                <Link href="/kalshi" className="rounded-xl border border-gray-800 bg-gray-900/60 p-4 hover:border-red-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500">
                  <Eye className="h-5 w-5 text-amber-400" />
                  <p className="font-bold mt-2">Shadow Lanes</p>
                  <p className="text-xs text-gray-400 mt-1">The brain practices in shadow first. Follow a trade all the way through.</p>
                </Link>
              </RevealSection>
            </div>

            {/* ── Today's missions ──────────────────────────────── */}
            {missions && (
              <div>
                <h2 className="text-lg font-bold flex items-center gap-2"><Flame className="h-5 w-5 text-red-500" /> Today's missions</h2>
                <div className="grid grid-cols-2 gap-3 mt-3">
                  <div className="rounded-xl border border-gray-800 bg-gray-900/60 p-3">
                    <p className="text-xs text-gray-500 uppercase tracking-wider">Today</p>
                    <p className="text-sm font-bold mt-1">{fmt(missions.dailyEarned)} / {fmt(missions.dailyCap)} VEDD</p>
                    <div className="h-1.5 rounded-full bg-gray-800 mt-2 overflow-hidden">
                      <div className="h-full bg-amber-500 transition-all duration-700" style={{ width: `${Math.min(100, (missions.dailyEarned / missions.dailyCap) * 100)}%` }} />
                    </div>
                  </div>
                  <div className="rounded-xl border border-gray-800 bg-gray-900/60 p-3">
                    <p className="text-xs text-gray-500 uppercase tracking-wider">This week</p>
                    <p className="text-sm font-bold mt-1">{fmt(missions.weeklyEarned)} / {fmt(missions.weeklyCap)} VEDD</p>
                    <div className="h-1.5 rounded-full bg-gray-800 mt-2 overflow-hidden">
                      <div className="h-full bg-amber-500 transition-all duration-700" style={{ width: `${Math.min(100, (missions.weeklyEarned / missions.weeklyCap) * 100)}%` }} />
                    </div>
                  </div>
                </div>
                <RevealSection variant="stagger" disabled={!transitions} className="rounded-2xl border border-gray-800 bg-gray-900/60 mt-3 divide-y divide-gray-800">
                  {[...dailyTasks, ...weeklyTasks].map((t) => (
                    <Link key={t.actionType} href={MISSION_LINKS[t.actionType] || "/vault-home"} className="flex items-center gap-3 p-4 hover:bg-gray-800/40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-red-500">
                      <span className={`flex h-6 w-6 items-center justify-center rounded-full border ${t.completed ? "bg-emerald-600 border-emerald-600" : "border-gray-600"}`}>
                        {t.completed && <Check className={`h-4 w-4 text-white ${transitions ? "check-draw" : ""}`} />}
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="block font-semibold text-sm">{t.label} {t.category === "weekly" && <span className="text-[10px] uppercase tracking-wider text-gray-500">· weekly</span>}</span>
                        <span className="block text-xs text-gray-400 truncate">{t.description}</span>
                      </span>
                      <span className="text-amber-400 font-bold text-sm whitespace-nowrap">+{t.veddReward} VEDD</span>
                      <span className="text-xs text-gray-500 whitespace-nowrap">{t.completedCount}/{t.maxCount}</span>
                      <ChevronRight className="h-4 w-4 text-gray-600" />
                    </Link>
                  ))}
                </RevealSection>
              </div>
            )}
          </div>

          {/* ── Right rail: Your Circle + community ─────────────── */}
          <div className="space-y-6 min-w-0">
            {circle && circle.enabled && (
              <div ref={circleRef} className={transitions ? `vault-reveal vault-reveal-slide ${circleInView ? "is-in" : ""}` : ""}>
                <h2 className="text-lg font-bold flex items-center gap-2"><Users className="h-5 w-5 text-red-500" /> Your Circle</h2>
                <p className="text-sm text-gray-400 mt-1">
                  The people your link — and the agent team working it — brought in. Watch them
                  get started on the Path: that climb is the game.
                </p>
                <div className="grid grid-cols-4 gap-2 mt-3 text-center">
                  <div className="rounded-xl border border-gray-800 bg-gray-900/60 p-2">
                    <p className="text-lg font-extrabold">{circle.counts.leads}</p>
                    <p className="text-[10px] uppercase tracking-wider text-gray-500">In circle</p>
                  </div>
                  <div className="rounded-xl border border-gray-800 bg-gray-900/60 p-2">
                    <p className="text-lg font-extrabold">{circle.counts.started}</p>
                    <p className="text-[10px] uppercase tracking-wider text-gray-500">Started</p>
                  </div>
                  <div className="rounded-xl border border-gray-800 bg-gray-900/60 p-2">
                    <p className="text-lg font-extrabold">{circle.counts.onPath}</p>
                    <p className="text-[10px] uppercase tracking-wider text-gray-500">On Path</p>
                  </div>
                  <div className="rounded-xl border border-gray-800 bg-gray-900/60 p-2">
                    <p className="text-lg font-extrabold">{circle.counts.paid}</p>
                    <p className="text-[10px] uppercase tracking-wider text-gray-500">Paid</p>
                  </div>
                </div>
                <p className="text-sm text-gray-300 mt-3 flex items-center gap-1.5">
                  <Coins className="h-4 w-4 text-amber-400" />
                  Your circle earned <strong className="text-amber-400"><AnimatedNumber value={circle.weeklyTokens} active={circleInView} /> VEDD</strong> this week
                </p>

                {shareUrl ? (
                  <div className="rounded-xl border border-gray-800 bg-gray-900/60 p-3 mt-3">
                    <p className="text-xs text-gray-500 uppercase tracking-wider">Your invite link</p>
                    <div className="flex items-center gap-2 mt-1.5">
                      <span className="flex-1 min-w-0 truncate text-xs text-gray-300">{shareUrl}</span>
                      <button
                        onClick={copyShareUrl}
                        className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-red-800 px-3 py-1.5 text-xs font-bold text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                      >
                        {copied ? <><Check className="h-3.5 w-3.5" /> Copied</> : <><Copy className="h-3.5 w-3.5" /> Copy</>}
                      </button>
                    </div>
                    <p className="text-xs text-gray-500 mt-2">
                      New members land on the education side and open on Path Day 1 — and you earn
                      the standing referral prices when they sign up and subscribe.
                    </p>
                  </div>
                ) : (
                  <Link href="/referral-hub" className="inline-flex items-center gap-1 text-sm text-red-400 font-semibold mt-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 rounded">
                    Get your invite link in the Referral Hub <ChevronRight className="h-4 w-4" />
                  </Link>
                )}

                {circle.members.length > 0 ? (
                  <div className="rounded-2xl border border-gray-800 bg-gray-900/60 mt-3 divide-y divide-gray-800">
                    {circle.members.map((m) => (
                      <div key={m.key} className="flex items-center gap-3 p-3 px-4">
                        <span className="text-xs font-extrabold text-gray-500 w-5 shrink-0">#{m.rank}</span>
                        <span className="flex-1 min-w-0">
                          <span className="block font-semibold text-sm truncate">{m.name}</span>
                          <span className="block text-xs text-gray-500">
                            {m.pathDay > 0 ? <>Path Day <AnimatedNumber value={m.pathDay} active={circleInView} /></> : "Not started yet"}
                          </span>
                        </span>
                        <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${CHIP_STYLES[m.status] || CHIP_STYLES.new}`}>
                          {m.statusLabel}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-gray-500 mt-3">
                    Nobody in your circle yet. Share your link — when someone starts free, they show up here.
                  </p>
                )}
              </div>
            )}

            {/* ── Community + store ─────────────────────────────── */}
            <RevealSection variant="slide" disabled={!transitions} className="space-y-3">
              <Link href="/ambassador-prime" className="block rounded-xl border border-gray-800 bg-gray-900/60 p-4 hover:border-red-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500">
                <Sparkles className="h-5 w-5 text-amber-400" />
                <p className="font-bold mt-2">Today's Word + Lesson</p>
                <p className="text-xs text-gray-400 mt-1">The daily drop — one Word, one lesson, filed by number.</p>
              </Link>
              <Link href="/community" className="block rounded-xl border border-gray-800 bg-gray-900/60 p-4 hover:border-red-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500">
                <Users className="h-5 w-5 text-amber-400" />
                <p className="font-bold mt-2">Community</p>
                <p className="text-xs text-gray-400 mt-1">Latest posts, events, and people building with you.</p>
              </Link>
              <Link href="/vedd-clothing" className="block rounded-xl border border-gray-800 bg-gray-900/60 p-4 hover:border-red-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500">
                <Shirt className="h-5 w-5 text-amber-400" />
                <p className="font-bold mt-2">VEDD Clothing</p>
                <p className="text-xs text-gray-400 mt-1">Your merch tier is locked to your rank. Codes land when the store opens.</p>
              </Link>
            </RevealSection>
          </div>
        </div>

        {/* ── Free path milestones ────────────────────────────── */}
        <RevealSection variant="fade-rise" disabled={!transitions} defer className="mt-8">
          <h2 className="text-lg font-bold flex items-center gap-2"><BookOpen className="h-5 w-5 text-red-500" /> The free path</h2>
          <p className="text-sm text-gray-400 mt-1">
            Earned tokens turn into real access. Show up, learn, stack — this is the road from free to Pro.
          </p>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-3">
            {FREE_PATH_MILESTONES.map((m) => {
              const reached = home.lifetimeEarned >= m.tokens;
              return (
                <div key={m.tokens} className={`rounded-xl border p-3 ${reached ? "border-emerald-800 bg-emerald-950/30" : "border-gray-800 bg-gray-900/60"}`}>
                  <p className="text-xs text-gray-500">{fmt(m.tokens)} tokens</p>
                  <p className="font-bold text-sm mt-1">{m.reward}</p>
                  <p className={`text-xs mt-1 ${reached ? "text-emerald-400" : "text-gray-500"}`}>{reached ? "Reached" : `${fmt(m.tokens - home.lifetimeEarned)} to go`}</p>
                </div>
              );
            })}
          </div>
          <Link href="/ambassador/free-path" className="inline-flex items-center gap-1 text-sm text-red-400 font-semibold mt-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 rounded">
            Open the 44-day Free-to-Pro journey <ChevronRight className="h-4 w-4" />
          </Link>
        </RevealSection>

        {/* ── Perks ───────────────────────────────────────────── */}
        <RevealSection variant="slide" disabled={!transitions} defer className="mt-8">
          <h2 className="text-lg font-bold flex items-center gap-2"><Sparkles className="h-5 w-5 text-red-500" /> Your perks</h2>
          {redeemMsg && <p className="mt-3 rounded-xl border border-emerald-800 bg-emerald-950/40 p-3 text-sm text-emerald-300">{redeemMsg}</p>}
          {redeemErr && <p className="mt-3 rounded-xl border border-red-900 bg-red-950/40 p-3 text-sm text-red-300">{redeemErr}</p>}
          <div className="rounded-2xl border border-gray-800 bg-gray-900/60 mt-3 divide-y divide-gray-800">
            {unlockedPerks.map((perk) => {
              const redemption = perk.kind === "redeem"
                ? VAULT_REDEMPTIONS.find((r) => r.tokens === (perk as any).redemptionTokens)
                : undefined;
              const canAfford = redemption ? home.spendable >= redemption.tokens : false;
              return (
                <div key={perk.id} className="flex items-center gap-3 p-4">
                  <Check className="h-5 w-5 text-emerald-500 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-sm">{perk.title}</p>
                    <p className="text-xs text-gray-400">{perk.description}</p>
                  </div>
                  {perk.kind === "redeem" && redemption && (
                    <button
                      disabled={!canAfford || !home.redemptionsEnabled || redeem.isPending}
                      onClick={() => redeem.mutate(redemption.tokens)}
                      className={`shrink-0 rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white disabled:bg-gray-700 disabled:text-gray-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 ${canAfford && home.redemptionsEnabled && transitions ? "pulse-ready" : ""}`}
                    >
                      Claim · {fmt(redemption.tokens)}
                    </button>
                  )}
                  {perk.kind === "link" && PERK_LINKS[perk.id] && (
                    <Link href={PERK_LINKS[perk.id]} className="shrink-0 rounded-lg border border-red-800 px-4 py-2 text-sm font-bold text-red-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500">
                      Open
                    </Link>
                  )}
                </div>
              );
            })}
          </div>

          <h3 className="text-sm font-bold uppercase tracking-widest text-gray-500 mt-6 flex items-center gap-2">
            <Lock className="h-4 w-4" /> Locked perks
          </h3>
          <div className="rounded-2xl border border-gray-800 bg-gray-900/40 mt-2 divide-y divide-gray-800">
            {lockedPerks.map((perk) => {
              const need = VAULT_RANKS[perk.minRank];
              return (
                <div key={perk.id} className="flex items-center gap-3 p-4 opacity-70">
                  <span className="flex h-7 w-7 items-center justify-center rounded-md bg-gray-800 text-[10px] font-extrabold text-amber-500 shrink-0">
                    {need.short}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-sm">{perk.title}</p>
                    <p className="text-xs text-gray-500">{perk.description}</p>
                  </div>
                  <span className="text-xs text-gray-500 whitespace-nowrap">{need.name} · {fmt(need.minLifetime)} tokens</span>
                </div>
              );
            })}
          </div>
        </RevealSection>

        {/* ── Earn menu ───────────────────────────────────────── */}
        <RevealSection variant="fade-rise" disabled={!transitions} defer className="mt-8">
          <h2 className="text-lg font-bold flex items-center gap-2"><Coins className="h-5 w-5 text-red-500" /> Earn VEDD</h2>
          <div className="rounded-2xl border border-gray-800 bg-gray-900/60 mt-3 divide-y divide-gray-800">
            {Object.entries(TOKEN_REWARDS).map(([action, amount]) => (
              <div key={action} className="flex items-center justify-between p-3 px-4">
                <span className="text-sm text-gray-300">{EARN_LABELS[action] || action}</span>
                <span className="text-amber-400 font-bold text-sm">+{amount} VEDD</span>
              </div>
            ))}
          </div>
          <p className="text-xs text-gray-500 mt-2">
            Tokens are earned, never bought, and have no cash value. Daily cap 500, weekly cap 2,000 — consistency beats farming.
          </p>
        </RevealSection>

        <p className="text-xs text-gray-600 flex items-center gap-1 pb-4 mt-6">
          <CalendarDays className="h-3.5 w-3.5" /> Ranks run on lifetime earnings — spending tokens never knocks you down.
        </p>
      </PageTransition>

      {/* ── Token toast ─────────────────────────────────────── */}
      {toast && (
        <div key={toast.key} className="token-toast fixed bottom-24 lg:bottom-8 right-4 z-50 flex items-center gap-3 rounded-2xl border border-amber-700/60 bg-gray-900 px-4 py-3 shadow-2xl" role="status">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-amber-500/20">
            <Coins className="h-5 w-5 text-amber-400" />
          </span>
          <span>
            <span className="block font-extrabold text-amber-400">+{toast.amount} VEDD</span>
            <span className="block text-xs text-gray-300">{toast.label} — done</span>
          </span>
        </div>
      )}
    </div>
  );
}
