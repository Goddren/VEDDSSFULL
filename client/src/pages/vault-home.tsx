import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  Coins, Trophy, Lock, Check, ChevronRight, Eye, FlaskConical,
  Radio, BookOpen, Flame, Shirt, Sparkles, Users, CalendarDays,
} from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import CamsCenterCard from "@/components/cams-center-card";
import {
  TOKEN_REWARDS, VAULT_RANKS, VAULT_PERKS, VAULT_REDEMPTIONS, FREE_PATH_MILESTONES,
} from "@shared/token-rewards";

/* Vault Home — the YG → OG member rewards dashboard (Dec 4, 2026).
   Spec: goals/veddbuild-app-and-content-studio-improvements/files/
   VAULT-HOME-SPEC.md. All numbers come from @shared/token-rewards (the
   single source of truth) and the /api/vedd endpoints — nothing is
   priced or promised locally. */

type VaultHomeData = {
  username: string | null;
  lifetimeEarned: number;
  pending: number;
  verified: number;
  redeemedTokens: number;
  spendable: number;
  rank: (typeof VAULT_RANKS)[number];
  nextRank: (typeof VAULT_RANKS)[number] | null;
  subscription: { planId: number | null; status: string; currentPeriodEnd: string | null };
  redemptionsEnabled: boolean;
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
};

type MissionsData = {
  dailyEarned: number; weeklyEarned: number; dailyCap: number; weeklyCap: number;
  devotionalDaysThisWeek: number; tasks: MissionTask[];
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
};

const PERK_LINKS: Record<string, string> = {
  paper_shadow: "/paper-trades",
  merch_tier_1: "/vedd-clothing",
  merch_tier_2: "/vedd-clothing",
  merch_tier_3: "/vedd-clothing",
  strategy_reviews: "/weekly-strategy",
};

function fmt(n: number): string {
  return Math.floor(n).toLocaleString("en-US");
}

export default function VaultHomePage() {
  const [redeemMsg, setRedeemMsg] = useState<string | null>(null);
  const [redeemErr, setRedeemErr] = useState<string | null>(null);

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

  if (isLoading || !home) {
    return (
      <div className="container mx-auto px-4 py-10 max-w-3xl">
        <p className="text-gray-400">Loading your Vault Home…</p>
      </div>
    );
  }

  const rank = home.rank;
  const next = home.nextRank;
  const progress = next
    ? Math.min(1, Math.max(0, (home.lifetimeEarned - rank.minLifetime) / (next.minLifetime - rank.minLifetime)))
    : 1;
  const toGo = next ? Math.max(0, next.minLifetime - home.lifetimeEarned) : 0;
  const RING_C = 2 * Math.PI * 52;

  const unlockedPerks = VAULT_PERKS.filter((p) => rank.rank >= p.minRank);
  const lockedPerks = VAULT_PERKS.filter((p) => rank.rank < p.minRank);
  const dailyTasks = (missions?.tasks || []).filter((t) => t.category === "daily");
  const weeklyTasks = (missions?.tasks || []).filter((t) => t.category === "weekly");

  return (
    <div className="container mx-auto px-4 py-6 max-w-3xl space-y-6">
      {/* ── Welcome ─────────────────────────────────────────── */}
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight">
          Welcome back{home.username ? `, ${home.username}` : ""}
        </h1>
        <p className="text-gray-400 mt-1">
          Your home base. Learn, earn, and unlock more of the Vault — one day at a time.
        </p>
      </div>

      {/* ── Rank card ───────────────────────────────────────── */}
      <div className="rounded-2xl border border-gray-800 bg-gray-900/60 p-5 flex items-center gap-5">
        <div className="relative shrink-0">
          <svg width="120" height="120" viewBox="0 0 120 120">
            <circle cx="60" cy="60" r="52" fill="none" stroke="#26292f" strokeWidth="8" />
            <circle
              cx="60" cy="60" r="52" fill="none" stroke="#dc2626" strokeWidth="8"
              strokeLinecap="round" strokeDasharray={RING_C}
              strokeDashoffset={RING_C * (1 - progress)}
              transform="rotate(-90 60 60)"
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
          <p className="text-amber-400 font-bold flex items-center gap-1 mt-1">
            <Coins className="h-4 w-4" /> {fmt(home.lifetimeEarned)} lifetime tokens
          </p>
          <p className="text-sm text-gray-400">
            {fmt(home.spendable)} spendable · {fmt(home.pending)} still being verified
          </p>
          <p className="text-sm text-gray-500 mt-2">{rank.blurb}</p>
        </div>
      </div>

      {/* ── Next rank ───────────────────────────────────────── */}
      {next ? (
        <div className="rounded-2xl border border-red-900/50 bg-gray-900/60 p-5">
          <p className="text-xs uppercase tracking-widest text-gray-500">Next rank</p>
          <div className="flex items-center justify-between mt-1">
            <p className="text-xl font-bold">{next.name}</p>
            <p className="text-sm text-gray-400">{fmt(toGo)} tokens to go</p>
          </div>
          <div className="h-2 rounded-full bg-gray-800 mt-3 overflow-hidden">
            <div className="h-full bg-red-600 rounded-full" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
          <p className="text-sm text-gray-500 mt-2">{next.blurb}</p>
        </div>
      ) : (
        <div className="rounded-2xl border border-amber-700/50 bg-gray-900/60 p-5 flex items-center gap-3">
          <Trophy className="h-6 w-6 text-amber-400 shrink-0" />
          <p className="text-sm text-gray-300">Top of the ladder. OG status — every perk on this page is yours.</p>
        </div>
      )}

      {/* ── The VEDDED Path: today's calendar ───────────────── */}
      {path && (
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2">
            <Flame className="h-5 w-5 text-red-500" /> The VEDDED Path — today
          </h2>
          <p className="text-sm text-gray-400 mt-1">
            Five beats a day. Finish all five and the day counts as VEDDED. This calendar is the
            road to the free year at the Path price — 12,000 tokens, half the straight rate.
          </p>
          <div className="flex gap-4 mt-3 text-sm">
            <span className="text-gray-300"><span className="font-extrabold text-amber-400">{path.streak}</span> day streak</span>
            <span className="text-gray-300"><span className="font-extrabold text-amber-400">{path.veddedDays}</span> VEDDED days</span>
            <span className="text-gray-300">Path Day <span className="font-extrabold text-amber-400">{path.pathDayCount + (path.pillarsDone > 0 ? 0 : 1)}</span></span>
            <span className={`ml-auto font-bold ${path.complete ? "text-emerald-400" : "text-gray-400"}`}>
              {path.complete ? "Today is VEDDED ✓" : `${path.pillarsDone} of 5 done`}
            </span>
          </div>
          <div className="rounded-2xl border border-gray-800 bg-gray-900/60 mt-3 divide-y divide-gray-800">
            {path.pillars.map((p, i) => (
              <Link key={p.id} href={p.href} className="flex items-center gap-3 p-4 hover:bg-gray-800/40 transition-colors">
                <span className="flex h-7 w-7 items-center justify-center rounded-md bg-gray-800 text-[11px] font-extrabold text-red-400 shrink-0">{i + 1}</span>
                <span className={`flex h-6 w-6 items-center justify-center rounded-full border ${p.done ? "bg-emerald-600 border-emerald-600" : "border-gray-600"}`}>
                  {p.done && <Check className="h-4 w-4 text-white" />}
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
                  <Link href={t.href} className="inline-flex items-center gap-1 text-sm text-red-400 font-semibold mt-2">
                    Open the tool <ChevronRight className="h-4 w-4" />
                  </Link>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Cams Center: the Watch pillar's home ────────────── */}
      <CamsCenterCard />

      {/* ── Watch it work: paper + shadow ───────────────────── */}
      <div>
        <h2 className="text-lg font-bold flex items-center gap-2"><Eye className="h-5 w-5 text-red-500" /> Watch it work while you earn</h2>
        <p className="text-sm text-gray-400 mt-1">
          Paper trading and shadow mode are open from day one. Practice money, real mechanics —
          watch what the brain takes, what it passes on, and how it ends. Practice numbers show you
          how it works; they are not a promise of live results.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3">
          <Link href="/paper-trades" className="rounded-xl border border-gray-800 bg-gray-900/60 p-4 hover:border-red-800 transition-colors">
            <FlaskConical className="h-5 w-5 text-amber-400" />
            <p className="font-bold mt-2">Paper Trading</p>
            <p className="text-xs text-gray-400 mt-1">Trade with practice money. Learn by doing, lose nothing.</p>
          </Link>
          <Link href="/live-monitor" className="rounded-xl border border-gray-800 bg-gray-900/60 p-4 hover:border-red-800 transition-colors">
            <Radio className="h-5 w-5 text-amber-400" />
            <p className="font-bold mt-2">Live Monitor</p>
            <p className="text-xs text-gray-400 mt-1">Watch the signals fire in plain words as they happen.</p>
          </Link>
          <Link href="/kalshi" className="rounded-xl border border-gray-800 bg-gray-900/60 p-4 hover:border-red-800 transition-colors">
            <Eye className="h-5 w-5 text-amber-400" />
            <p className="font-bold mt-2">Shadow Lanes</p>
            <p className="text-xs text-gray-400 mt-1">The brain practices in shadow first. Follow a trade all the way through.</p>
          </Link>
        </div>
      </div>

      {/* ── Today's missions ────────────────────────────────── */}
      {missions && (
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2"><Flame className="h-5 w-5 text-red-500" /> Today's missions</h2>
          <div className="grid grid-cols-2 gap-3 mt-3">
            <div className="rounded-xl border border-gray-800 bg-gray-900/60 p-3">
              <p className="text-xs text-gray-500 uppercase tracking-wider">Today</p>
              <p className="text-sm font-bold mt-1">{fmt(missions.dailyEarned)} / {fmt(missions.dailyCap)} tokens</p>
              <div className="h-1.5 rounded-full bg-gray-800 mt-2 overflow-hidden">
                <div className="h-full bg-amber-500" style={{ width: `${Math.min(100, (missions.dailyEarned / missions.dailyCap) * 100)}%` }} />
              </div>
            </div>
            <div className="rounded-xl border border-gray-800 bg-gray-900/60 p-3">
              <p className="text-xs text-gray-500 uppercase tracking-wider">This week</p>
              <p className="text-sm font-bold mt-1">{fmt(missions.weeklyEarned)} / {fmt(missions.weeklyCap)} tokens</p>
              <div className="h-1.5 rounded-full bg-gray-800 mt-2 overflow-hidden">
                <div className="h-full bg-amber-500" style={{ width: `${Math.min(100, (missions.weeklyEarned / missions.weeklyCap) * 100)}%` }} />
              </div>
            </div>
          </div>
          <div className="rounded-2xl border border-gray-800 bg-gray-900/60 mt-3 divide-y divide-gray-800">
            {[...dailyTasks, ...weeklyTasks].map((t) => (
              <Link key={t.actionType} href={MISSION_LINKS[t.actionType] || "/vault-home"} className="flex items-center gap-3 p-4 hover:bg-gray-800/40 transition-colors">
                <span className={`flex h-6 w-6 items-center justify-center rounded-full border ${t.completed ? "bg-emerald-600 border-emerald-600" : "border-gray-600"}`}>
                  {t.completed && <Check className="h-4 w-4 text-white" />}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block font-semibold text-sm">{t.label} {t.category === "weekly" && <span className="text-[10px] uppercase tracking-wider text-gray-500">· weekly</span>}</span>
                  <span className="block text-xs text-gray-400 truncate">{t.description}</span>
                </span>
                <span className="text-amber-400 font-bold text-sm whitespace-nowrap">+{t.veddReward}</span>
                <span className="text-xs text-gray-500 whitespace-nowrap">{t.completedCount}/{t.maxCount}</span>
                <ChevronRight className="h-4 w-4 text-gray-600" />
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* ── Perks ───────────────────────────────────────────── */}
      <div>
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
                    className="shrink-0 rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white disabled:bg-gray-700 disabled:text-gray-400"
                  >
                    Claim · {fmt(redemption.tokens)}
                  </button>
                )}
                {perk.kind === "link" && PERK_LINKS[perk.id] && (
                  <Link href={PERK_LINKS[perk.id]} className="shrink-0 rounded-lg border border-red-800 px-4 py-2 text-sm font-bold text-red-400">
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
      </div>

      {/* ── Free path milestones ────────────────────────────── */}
      <div>
        <h2 className="text-lg font-bold flex items-center gap-2"><BookOpen className="h-5 w-5 text-red-500" /> The free path</h2>
        <p className="text-sm text-gray-400 mt-1">
          Earned tokens turn into real access. Show up, learn, stack — this is the road from free to Pro.
        </p>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-3">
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
        <Link href="/ambassador/free-path" className="inline-flex items-center gap-1 text-sm text-red-400 font-semibold mt-3">
          Open the 44-day Free-to-Pro journey <ChevronRight className="h-4 w-4" />
        </Link>
      </div>

      {/* ── Earn menu ───────────────────────────────────────── */}
      <div>
        <h2 className="text-lg font-bold flex items-center gap-2"><Coins className="h-5 w-5 text-red-500" /> Earn tokens</h2>
        <div className="rounded-2xl border border-gray-800 bg-gray-900/60 mt-3 divide-y divide-gray-800">
          {Object.entries(TOKEN_REWARDS).map(([action, amount]) => (
            <div key={action} className="flex items-center justify-between p-3 px-4">
              <span className="text-sm text-gray-300">{EARN_LABELS[action] || action}</span>
              <span className="text-amber-400 font-bold text-sm">+{amount} pts</span>
            </div>
          ))}
        </div>
        <p className="text-xs text-gray-500 mt-2">
          Tokens are earned, never bought, and have no cash value. Daily cap 500, weekly cap 2,000 — consistency beats farming.
        </p>
      </div>

      {/* ── Community + store ───────────────────────────────── */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Link href="/ambassador-prime" className="rounded-xl border border-gray-800 bg-gray-900/60 p-4 hover:border-red-800 transition-colors">
          <Sparkles className="h-5 w-5 text-amber-400" />
          <p className="font-bold mt-2">Today's Word + Lesson</p>
          <p className="text-xs text-gray-400 mt-1">The daily drop — one Word, one lesson, filed by number.</p>
        </Link>
        <Link href="/community" className="rounded-xl border border-gray-800 bg-gray-900/60 p-4 hover:border-red-800 transition-colors">
          <Users className="h-5 w-5 text-amber-400" />
          <p className="font-bold mt-2">Community</p>
          <p className="text-xs text-gray-400 mt-1">Latest posts, events, and people building with you.</p>
        </Link>
        <Link href="/vedd-clothing" className="rounded-xl border border-gray-800 bg-gray-900/60 p-4 hover:border-red-800 transition-colors">
          <Shirt className="h-5 w-5 text-amber-400" />
          <p className="font-bold mt-2">VEDD Clothing</p>
          <p className="text-xs text-gray-400 mt-1">Your merch tier is locked to your rank. Codes land when the store opens.</p>
        </Link>
      </div>

      <p className="text-xs text-gray-600 flex items-center gap-1 pb-4">
        <CalendarDays className="h-3.5 w-3.5" /> Ranks run on lifetime earnings — spending tokens never knocks you down.
      </p>
    </div>
  );
}
