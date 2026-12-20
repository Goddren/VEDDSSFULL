import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Brain, ChevronRight } from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter,
  DialogHeader, DialogTitle,
} from "@/components/ui/dialog";

// Brain Monitor board (brain-self-teaching.ts + brain-stage34.ts):
// every brain, every strategy, gamified like the Vault — % to LIVE,
// % to SELL, stage ladder Learning → Proving → Mastered → Live →
// Listed, pace ETA, and the "last things needed" checklist in plain
// words. Stages 3-4 are the owner's taps on this card: "Switch live"
// (confirm modal with the real record + lane sizing/blockers) and
// "List in Marketplace" (price modal). Nothing flips itself — the
// server re-verifies mastery fresh on every tap and refuses with the
// gaps when the bar is not met.

type GameStage = "learning" | "proving" | "mastered" | "live" | "listed";
interface Game {
  stage: GameStage; livePct: number; sellPct: number;
  recordComplete: boolean; listingReady: boolean;
  tradesPerDay: number | null; etaDays: number | null; etaLabel: string;
  needed: string[]; sellNeeded: string[];
}
interface StageFlag {
  liveEnabled: boolean; liveSince: string | null;
  listingId: number | null; listedAt: string | null;
}
interface StrategyProof {
  label: string; trialsLogged: number;
  forward: {
    status: "collecting" | "proven" | "failed"; frozenAt: string;
    n: number; targetN: number; avgR: number | null; winRate: number | null;
    tStat: number | null; zCrit: number; trialsAtFreeze: number;
    reasons: string[];
  } | null;
}
interface Mastery {
  strategy: string; trades: number; avgR: number | null; winRate: number | null;
  losingWeeks: number; maxDrawdownPct: number | null;
  stage: "learning" | "proving" | "mastered"; gaps: string[]; game: Game;
  stageFlag?: StageFlag | null;
  proof?: StrategyProof | null;
}
interface WinMindLane {
  lane: string; on: boolean; active: boolean;
  gradesToday: number; gradesTotal: number; blockedGrades: number;
  confluence: Array<{ tier: number; n: number; winRate: number | null; avgR: number | null }>;
  regime: Array<{ label: string; n: number; winRate: number | null; avgR: number | null }>;
  spread: Array<{ label: string; n: number; winRate: number | null; avgR: number | null }>;
  recent: Array<{ strategy: string; confluence: number | null; regime: string | null; verdict: string; at: string }>;
  summaryLine: string;
}
interface Lane {
  lane: string; label: string; grades24h: number; gradesTotal?: number; blocks24h: number;
  warns24h: number; explores24h: number; lastOpenAt: string | null;
  stalled: boolean; mastery: Mastery[];
  heartbeat?: { lane: string; alarm: boolean; detail: string } | null;
  sources?: Array<{ label: string; rows: number; note: string }>;
  wired?: boolean; sourceNote?: string;
  winMind?: WinMindLane | null;
  game: {
    livePct: number; sellPct: number; bestStrategy: string | null;
    etaLabel: string; counts: Record<GameStage, number>;
  };
}
interface PropDay {
  connectionId: number; connectionType: string; tradeDate: string;
  result: "WIN" | "LOSS" | "FLAT"; realizedPnl: number; provisional: boolean;
  cumulativePnl: number; drawdownFromPeak: number;
  dayShareOfProfitPct: number; dailyDrawdownUsedPct: number | null;
  guardStatus: "safe" | "warning" | "breached"; lesson: string;
}
interface PropDaily {
  on: boolean; source: string;
  summary: {
    days: number; winDays: number; lossDays: number; flatDays: number;
    dayWinRatePct: number | null; totalPnl: number;
    avgWinDay: number | null; avgLossDay: number | null;
    bestDay: { tradeDate: string; pnl: number } | null;
    worstDay: { tradeDate: string; pnl: number } | null;
    currentStreak: { result: string; days: number } | null;
    maxDrawdownFromPeak: number; currentDrawdownFromPeak: number;
    guardWarnings: number; guardBreaches: number; provisionalDays: number;
  };
  lessons: string[];
  days: PropDay[];
}
interface Monitor {
  on: boolean; generatedAt: string;
  switches: { explore: boolean; lessonDecay: boolean; autoPromote: boolean; liveSwitch?: boolean; winMindActive?: boolean; propPnlBrain?: boolean };
  tradesLearned?: { count: number; winRate: number | null; source: string };
  lanes: Lane[];
  experiments?: {
    trialCount: number; trialFloorNote: string;
    cohortsCollecting: number; cohortsProven: number; cohortsFailed: number;
    heartbeatAlarms: string[];
  } | null;
  propDaily?: PropDaily | null;
  promotions: Array<{ lane: string; strategy: string; detail: string; sharedN: number | null; deltaR: number | null; appliedAt: string; revertedAt: string | null }>;
  summary: string[];
}

// Strategy display names (Dec 14): shadow-book keys like prop_confirm
// are not strategy names — show the actual strategy, keep the raw key
// visible small so nothing is hidden.
const STRATEGY_LABELS: Record<string, string> = {
  prop_confirm: "MT5 Composite — prop-confirm (unattributed record)",
  "prop_confirm:orb_breakout": "ORB Breakout — MT5 prop-confirm",
  "prop_confirm:volume_profile": "Volume Profile — MT5 prop-confirm",
  "prop_confirm:breakout": "Breakout — MT5 prop-confirm",
  "prop_confirm:trend_momentum": "Trend / Momentum — MT5 prop-confirm",
  "prop_confirm:mean_reversion": "Mean Reversion — MT5 prop-confirm",
  "prop_confirm:mt5_composite": "MT5 Composite — prop-confirm",
  fx_rules: "FX Rules lane (decision shadow)",
  fx_ai: "FX AI lane (decision shadow)",
  fx_live_outcomes: "FX Live Outcomes",
};
export const strategyLabel = (k: string) => STRATEGY_LABELS[k] ?? k;

const LADDER: Array<{ key: GameStage; label: string }> = [
  { key: "learning", label: "📚 Learning" },
  { key: "proving", label: "🔥 Proving" },
  { key: "mastered", label: "👑 Mastered" },
  { key: "live", label: "💸 Live" },
  { key: "listed", label: "🏪 Listed" },
];

// What actually happens per lane when the live tap lands — said plain
// before the confirm, never dressed up.
const LANE_LIVE_NOTE: Record<string, string> = {
  kalshi_perp:
    "This arms the strategy on the existing Kalshi live lane. That lane re-checks the bar + margin every cycle before any order, and sizes small-account / survival style. If margin is off, it arms but won't trade — the result will tell you straight.",
  crypto:
    "This flips the strategy's live toggle for the DeFi hot wallet (its own go-live bar has to pass too). Heads up: the engine auto-execution switches stay OFF by your order — this switch never flips them. Strategy armed, engine won't execute until you flip those in engine settings yourself.",
  sol:
    "This arms the strategy on the Sol per-strategy live gate: live entries for it pass the gate (mastery re-checked at entry), everything else stays blocked. Sol Live Trade + wallet in engine settings still govern execution — this switch never flips those. Kill switch on this card stops it instantly.",
  fx:
    "This arms the strategy on the FX per-strategy live gate inside the MT5/TradeLocker/DXtrade signal path (mastery re-checked at entry). Paper mode still intercepts everything while it's on, and MT5 needs a fresh balance. Kill switch on this card stops it instantly.",
};

function Bar({ label, pct, tone }: { label: string; pct: number; tone: string }) {
  return (
    <div className="min-w-0 flex-1">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</span>
        <span className="text-sm font-bold tabular-nums">{pct}%</span>
      </div>
      <div className="mt-0.5 h-2.5 overflow-hidden rounded-full bg-muted">
        <div className={`h-full rounded-full transition-all ${tone}`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
      </div>
    </div>
  );
}

function Ladder({ stage }: { stage: GameStage }) {
  const at = LADDER.findIndex((s) => s.key === stage);
  return (
    <div className="flex flex-wrap gap-1">
      {LADDER.map((s, i) => (
        <span
          key={s.key}
          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
            i === at
              ? "bg-amber-400/90 text-black"
              : i < at
                ? "bg-emerald-500/20 text-emerald-300"
                : "bg-muted text-muted-foreground opacity-60"
          }`}
        >
          {s.label}
        </span>
      ))}
    </div>
  );
}

function recordLine(m: Mastery): string {
  return `${m.trades} shadow trades · ${m.avgR == null ? "—" : `${m.avgR >= 0 ? "+" : ""}${m.avgR.toFixed(2)}R avg`} · ${
    m.winRate == null ? "—" : `${Math.round(m.winRate * 100)}% wins`
  }${m.maxDrawdownPct != null ? ` · DD ${m.maxDrawdownPct}%` : ""} · ${m.losingWeeks} losing week${m.losingWeeks === 1 ? "" : "s"} in last 4`;
}

/** apiRequest throws "422: {json}" — pull the server's plain words out. */
function serverError(e: any): string {
  const raw = String(e?.message ?? e);
  const jsonStart = raw.indexOf("{");
  if (jsonStart >= 0) {
    try {
      const body = JSON.parse(raw.slice(jsonStart));
      const parts = [body.error, ...(body.gaps ?? []), ...(body.checklist ?? [])].filter(Boolean);
      if (parts.length) return parts.join(" · ");
    } catch { /* fall through */ }
  }
  return raw;
}

function StrategyCard({ lane, laneLabel, m, liveSwitchOn }: {
  lane: string; laneLabel: string; m: Mastery; liveSwitchOn: boolean;
}) {
  const g = m.game;
  const { toast } = useToast();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [price, setPrice] = useState("100");
  const [monthly, setMonthly] = useState("");
  const live = m.stageFlag?.liveEnabled === true;
  const listed = m.stageFlag?.listingId != null;
  const mastered = m.stage === "mastered";

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["/api/brain-monitor"] });
  const onErr = (e: any) => toast({ title: "Not flipped", description: serverError(e), variant: "destructive" });

  const liveMut = useMutation({
    mutationFn: async (on: boolean) =>
      (await apiRequest("POST", "/api/brain-monitor/live-switch", {
        lane, strategy: m.strategy, on, ...(on ? { confirm: true } : {}),
      })).json(),
    onSuccess: (r: any) => {
      setConfirmOpen(false);
      refresh();
      toast({
        title: r.on ? (r.intentOnly ? "Intent recorded" : "Switched live") : "Kill switch hit — off",
        description: (r.blockers ?? []).join(" ") || (r.on ? "Live. Kill switch is right on this card." : "Off, effective now."),
      });
    },
    onError: onErr,
  });
  const listMut = useMutation({
    mutationFn: async () =>
      (await apiRequest("POST", "/api/brain-monitor/list-strategy", {
        lane, strategy: m.strategy,
        priceVedd: Number(price) || undefined,
        priceVeddMonthly: monthly ? Number(monthly) : null,
      })).json(),
    onSuccess: (r: any) => {
      setListOpen(false);
      refresh();
      toast({
        title: "Listed in the Marketplace 🏪",
        description: `${r.listing?.title ?? m.strategy} — ${r.listing?.priceVedd} VEDD${r.listing?.priceVeddMonthly ? ` or ${r.listing.priceVeddMonthly} VEDD/month` : ""}. Unlist anytime from this card.`,
      });
    },
    onError: onErr,
  });
  const unlistMut = useMutation({
    mutationFn: async () =>
      (await apiRequest("POST", "/api/brain-monitor/unlist-strategy", { lane, strategy: m.strategy })).json(),
    onSuccess: () => { refresh(); toast({ title: "Unlisted", description: "Off the Marketplace shelf." }); },
    onError: onErr,
  });
  const busy = liveMut.isPending || listMut.isPending || unlistMut.isPending;

  return (
    <li className="rounded-lg border border-border/60 bg-background/40 p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="text-sm font-semibold">{strategyLabel(m.strategy)} <span className="break-all font-mono text-[11px] font-normal text-muted-foreground">({m.strategy})</span></span>
        <span className="text-xs text-muted-foreground">{recordLine(m)}</span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <Ladder stage={g.stage} />
        {live && <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">💸 LIVE — gate armed</span>}
        {listed && <span className="rounded-full bg-amber-400/20 px-2 py-0.5 text-[11px] font-semibold text-amber-300">🏪 Listed in Marketplace</span>}
      </div>
      <div className="mt-2 flex gap-3">
        <Bar label="To live" pct={g.livePct} tone="bg-emerald-400" />
        <Bar label="To sell" pct={g.sellPct} tone="bg-amber-400" />
      </div>
      <p className="mt-2 text-xs text-muted-foreground">⏱ {g.etaLabel}</p>
      {m.proof && (
        <p className="mt-1.5 text-xs">
          <span className={`rounded-full px-2 py-0.5 font-semibold ${
            m.proof.label === "proven (forward)"
              ? "bg-emerald-500/20 text-emerald-300"
              : m.proof.label.startsWith("screen pass")
                ? "bg-sky-500/20 text-sky-300"
                : m.proof.label.startsWith("forward failed")
                  ? "bg-red-500/20 text-red-300"
                  : "bg-muted text-muted-foreground"
          }`}>
            🧪 {m.proof.label}
          </span>{" "}
          <span className="text-muted-foreground">
            {m.proof.forward
              ? `forward ${m.proof.forward.n}/${m.proof.forward.targetN} closes since freeze`
                + (m.proof.forward.avgR != null ? ` · ${m.proof.forward.avgR >= 0 ? "+" : ""}${m.proof.forward.avgR.toFixed(2)}R` : "")
                + ` · significance bar t≥${m.proof.forward.zCrit.toFixed(2)} (deflated for ${m.proof.forward.trialsAtFreeze} trials searched)`
              : `${m.proof.trialsLogged} trials logged registry-wide — mastered is a screen pass, forward closes after a freeze are the proof`}
          </span>
        </p>
      )}
      {g.needed.length > 0 && (
        <div className="mt-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Last things needed to go live</p>
          <div className="mt-1 flex flex-wrap gap-1">
            {g.needed.map((n) => (
              <span key={n} className="rounded-full border border-border px-2 py-0.5 text-[11px]">☐ {n}</span>
            ))}
          </div>
        </div>
      )}
      {g.sellNeeded.length > 0 && (
        <div className="mt-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">To sell it</p>
          <div className="mt-1 flex flex-wrap gap-1">
            {g.sellNeeded.map((n) => (
              <span key={n} className="rounded-full border border-amber-400/40 px-2 py-0.5 text-[11px]">☐ {n}</span>
            ))}
          </div>
        </div>
      )}

      {/* Stage 3-4 taps. Locked buttons stay visible with the checklist
          above saying why — no mystery grey. */}
      <div className="mt-3 flex flex-wrap gap-2">
        {live ? (
          <Button size="sm" variant="destructive" disabled={busy} onClick={() => liveMut.mutate(false)}>
            🛑 Kill switch — turn live OFF
          </Button>
        ) : (
          <Button
            size="sm"
            disabled={busy || !mastered || !liveSwitchOn || (m.proof != null && m.proof.label !== "proven (forward)")}
            title={!liveSwitchOn ? "Live switch is off (BRAIN_LIVE_SWITCH=off)" : !mastered ? "Master the bar first — checklist above" : m.proof != null && m.proof.label !== "proven (forward)" ? `Screen pass, not proven yet — ${m.proof.label}` : undefined}
            onClick={() => setConfirmOpen(true)}
          >
            💸 Switch live
          </Button>
        )}
        {listed ? (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => unlistMut.mutate()}>
            Unlist from Marketplace
          </Button>
        ) : (
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !g.listingReady || (m.proof != null && m.proof.label !== "proven (forward)")}
            title={!g.listingReady ? "Needs mastered + a full 4-week record — checklist above" : m.proof != null && m.proof.label !== "proven (forward)" ? `Screen pass, not proven yet — ${m.proof.label}` : undefined}
            onClick={() => setListOpen(true)}
          >
            🏪 List in Marketplace
          </Button>
        )}
      </div>
      {!liveSwitchOn && !live && (
        <p className="mt-1.5 text-[11px] text-muted-foreground">Live switch is off right now (BRAIN_LIVE_SWITCH=off) — going live is locked, the kill switch never is.</p>
      )}

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Switch {strategyLabel(m.strategy)} live?</DialogTitle>
            <DialogDescription>
              {laneLabel} lane · the real record: {recordLine(m)}. It cleared the mastery bar —
              50+ trades over a 7+ day record, +0.2R avg, 40%+ wins, no losing week in the last 4, drawdown under 10%.
              Past shadow results don't guarantee future results; live money can lose.
            </DialogDescription>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">{LANE_LIVE_NOTE[lane] ?? LANE_LIVE_NOTE.fx}</p>
          <p className="text-sm">Nothing flips until you tap confirm. The kill switch lives on this card and works instantly, anytime.</p>
          <DialogFooter className="gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setConfirmOpen(false)}>Not yet</Button>
            <Button disabled={busy} onClick={() => liveMut.mutate(true)}>
              {liveMut.isPending ? "Flipping…" : "Confirm — switch it live"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={listOpen} onOpenChange={setListOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>List {strategyLabel(m.strategy)} in the Marketplace?</DialogTitle>
            <DialogDescription>
              {laneLabel} lane · {recordLine(m)}. Buyers get the frozen record, stage history, and
              lessons snapshot — not a deployable copy, no trades merged into their brain, and no
              profit promise in the listing. Listing is separate from going live.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <label className="block text-sm">
              <span className="mb-1 block font-medium">Price (VEDD, 5–500)</span>
              <Input inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/[^0-9]/g, ""))} />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium">Monthly subscription (VEDD/month, optional)</span>
              <Input inputMode="numeric" placeholder="Leave blank for one-time only" value={monthly} onChange={(e) => setMonthly(e.target.value.replace(/[^0-9]/g, ""))} />
            </label>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setListOpen(false)}>Not yet</Button>
            <Button disabled={busy || !price} onClick={() => listMut.mutate()}>
              {listMut.isPending ? "Publishing…" : "Publish listing"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </li>
  );
}

const fmtR = (r: number | null) => (r == null ? "—" : `${r >= 0 ? "+" : ""}${r.toFixed(2)}R`);
const fmtWr = (w: number | null) => (w == null ? "—" : `${Math.round(w * 100)}% wins`);

/** Per-lane Win-Mind grading (Dec 14): confluence/regime/spread proof in
 *  street words. Same lanes[].winMind source Vault Home summarizes. */
function WinMindSection({ wm }: { wm: WinMindLane }) {
  return (
    <div className="mt-2 rounded-lg border border-violet-400/30 bg-violet-500/5 p-2.5">
      <p className="text-xs font-semibold">
        🧠 Win-Mind {wm.active ? "active in shadow — spread cap, weather skip, size by stacked confirmation" : "grading entries"}
        <span className="font-normal text-muted-foreground"> · {wm.gradesToday} grades today / {wm.gradesTotal} total{wm.blockedGrades ? ` · ${wm.blockedGrades} blocked graded for proof` : ""}</span>
      </p>
      <p className="mt-0.5 text-xs text-muted-foreground">{wm.summaryLine}</p>
      {wm.confluence.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {wm.confluence.map((t) => (
            <span key={t.tier} className="rounded-full border border-border px-2 py-0.5 text-[11px]">
              {t.tier}/4 stacked · {t.n} graded · {fmtR(t.avgR)} avg · {fmtWr(t.winRate)}
            </span>
          ))}
        </div>
      )}
      {(wm.regime.length > 0 || wm.spread.length > 0) && (
        <div className="mt-1 flex flex-wrap gap-1">
          {[...wm.regime, ...wm.spread].map((x) => (
            <span key={x.label} className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
              {x.label} · {x.n} · {fmtR(x.avgR)}
            </span>
          ))}
        </div>
      )}
      {wm.recent.length > 0 && (
        <ul className="mt-1.5 space-y-0.5 text-[11px] text-muted-foreground">
          {wm.recent.slice(0, 3).map((r, i) => (
            <li key={i}><span className="font-mono">{r.strategy}</span> {r.confluence != null ? `${r.confluence}/4` : ""}{r.regime ? ` · ${r.regime}` : ""} — {r.verdict}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

const dayMoney = (n: number) =>
  `${n < 0 ? "-" : "+"}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/**
 * Prop-account day journal: every prop_firm_daily_pnl day graded by
 * the brain (source prop_daily) — green/red day, running total,
 * drawdown-from-peak, guard pressure, and the day lessons. A separate
 * bucket on purpose: days are not trades and never count toward
 * trade stats or mastery above.
 */
function PropDailySection({ propDaily }: { propDaily?: PropDaily | null }) {
  const [showAll, setShowAll] = useState(false);
  if (!propDaily || propDaily.summary.days === 0) return null;
  const sm = propDaily.summary;
  const shown = showAll ? propDaily.days : propDaily.days.slice(0, 14);
  return (
    <div className="mt-3 rounded-lg border border-border/60 p-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
        <span className="text-base font-bold">🏦 Prop account days — graded by the brain</span>
        <span className="font-semibold text-emerald-300">{sm.winDays} green</span>
        <span className="font-semibold text-red-400">{sm.lossDays} red</span>
        {sm.flatDays > 0 && <span className="text-muted-foreground">{sm.flatDays} flat</span>}
        <span className="text-muted-foreground">
          {sm.days} days{sm.dayWinRatePct != null ? ` · ${sm.dayWinRatePct}% green days` : ""} · net {dayMoney(sm.totalPnl)}
        </span>
        {sm.currentStreak && sm.currentStreak.days >= 2 && (
          <span className="text-muted-foreground">
            streak: {sm.currentStreak.days} {sm.currentStreak.result === "WIN" ? "green" : sm.currentStreak.result === "LOSS" ? "red" : "flat"} days
          </span>
        )}
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Whole days from your prop ledger, graded as days — win/loss day, drawdown from the running peak,
        and how close each day came to the daily-drawdown / consistency guard lines. Separate bucket
        (prop_daily): a day is not a trade, so these never inflate trade stats or mastery.
        {propDaily.on ? " New days grade themselves as they land." : " Grading is paused (PROP_PNL_BRAIN=off) — history below is what's already graded."}
      </p>
      <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
        {sm.avgWinDay != null && <span className="rounded-full border border-border px-2 py-0.5">avg green day {dayMoney(sm.avgWinDay)}</span>}
        {sm.avgLossDay != null && <span className="rounded-full border border-border px-2 py-0.5">avg red day {dayMoney(sm.avgLossDay)}</span>}
        {sm.bestDay && <span className="rounded-full border border-emerald-500/40 px-2 py-0.5">best {sm.bestDay.tradeDate} {dayMoney(sm.bestDay.pnl)}</span>}
        {sm.worstDay && <span className="rounded-full border border-red-500/40 px-2 py-0.5">worst {sm.worstDay.tradeDate} {dayMoney(sm.worstDay.pnl)}</span>}
        {sm.maxDrawdownFromPeak > 0 && (
          <span className="rounded-full border border-border px-2 py-0.5">
            deepest give-back ${sm.maxDrawdownFromPeak.toFixed(2)}
            {sm.currentDrawdownFromPeak > 0 ? ` · still $${sm.currentDrawdownFromPeak.toFixed(2)} under peak` : " · back at peak"}
          </span>
        )}
        {(sm.guardBreaches > 0 || sm.guardWarnings > 0) && (
          <span className="rounded-full border border-amber-400/40 px-2 py-0.5">
            guard pressure: {sm.guardBreaches} breached · {sm.guardWarnings} close
          </span>
        )}
      </div>
      {propDaily.lessons.length > 0 && (
        <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
          {propDaily.lessons.map((l, i) => <li key={i}>🧠 {l}</li>)}
        </ul>
      )}
      <ul className="mt-2 space-y-1">
        {shown.map((d) => (
          <li
            key={`${d.connectionId}-${d.connectionType}-${d.tradeDate}`}
            className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded-md bg-background/40 px-2 py-1.5 text-xs"
          >
            <span className="font-mono font-semibold">{d.tradeDate}</span>
            <span className="text-muted-foreground">{d.connectionType} #{d.connectionId}</span>
            <span className={d.result === "WIN" ? "font-bold text-emerald-300" : d.result === "LOSS" ? "font-bold text-red-400" : "font-bold text-muted-foreground"}>
              {d.result === "WIN" ? "🟢" : d.result === "LOSS" ? "🔴" : "⚪"} {dayMoney(d.realizedPnl)}
            </span>
            <span className="text-muted-foreground">running {dayMoney(d.cumulativePnl)}</span>
            {d.drawdownFromPeak > 0 && <span className="text-muted-foreground">${d.drawdownFromPeak.toFixed(2)} under peak</span>}
            {d.guardStatus !== "safe" && (
              <span className={d.guardStatus === "breached" ? "font-semibold text-red-400" : "font-semibold text-amber-300"}>
                {d.guardStatus === "breached" ? "⛔ guard breached" : "⚠️ near guard line"}
                {d.dailyDrawdownUsedPct != null && d.result === "LOSS" ? ` (${d.dailyDrawdownUsedPct}% of daily allowance)` : ""}
              </span>
            )}
            {d.provisional && <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px]">today · still grading</span>}
            <span className="w-full text-muted-foreground">{d.lesson}</span>
          </li>
        ))}
      </ul>
      {propDaily.days.length > 14 && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="mt-2 text-xs font-semibold text-red-400 hover:underline"
        >
          {showAll ? "Show fewer days" : `Show all ${propDaily.days.length} graded days`}
        </button>
      )}
    </div>
  );
}

/**
 * Vault Home card — "Your brain's road to real profits" (Dec 13, 2026,
 * Chris: the timeframe to ready must be front and center, not buried
 * on the Kalshi page). Compact per-engine read: % to live, stage,
 * pace timeframe in plain words, top thing still needed. Tap opens
 * the full monitor on the Brain page. Estimate, never a promise.
 */
export function BrainRoadCard({ className = "" }: { className?: string }) {
  const { data } = useQuery<Monitor>({ queryKey: ["/api/brain-monitor"] });
  if (!data?.on || data.lanes.length === 0) return null;
  const closest = [...data.lanes].sort((a, b) => b.game.livePct - a.game.livePct)[0];
  return (
    <Link
      href="/kalshi-brain#brain-monitor"
      className={`block rounded-2xl border border-gray-800 bg-gray-900/60 p-4 hover:border-red-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500 ${className}`}
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold flex items-center gap-2">
          <Brain className="h-5 w-5 text-red-500" /> Your brain's road to real profits
        </h2>
        <ChevronRight className="h-5 w-5 shrink-0 text-gray-500" />
      </div>
      <p className="text-sm text-gray-300 mt-1">
        Closest engine: <span className="font-bold text-emerald-300">{closest.label} — {closest.game.livePct}% to live</span>.
        {" "}⏱ {closest.game.etaLabel}
      </p>
      <p className="text-xs text-gray-500 mt-0.5">
        Timeframe is an estimate from the brain's real pace — not a promise. Real money only
        starts after a strategy masters the bar and you tap it live yourself.
      </p>
      <div className="mt-3 space-y-3">
        {data.lanes.map((l) => {
          const best =
            l.mastery.find((m) => m.strategy === l.game.bestStrategy) ?? l.mastery[0] ?? null;
          const stage = best ? LADDER.find((s) => s.key === best.game.stage) : null;
          const topNeeded = best?.game.needed[0] ?? null;
          return (
            <div key={l.lane}>
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-sm">
                <span className="font-bold">{l.label}</span>
                {stage && (
                  <span className="rounded-full bg-amber-400/90 px-2 py-0.5 text-[11px] font-medium text-black">
                    {stage.label}
                  </span>
                )}
                <span className="font-semibold text-emerald-300">{l.game.livePct}% to live</span>
                {l.stalled && <span className="text-xs font-medium text-red-400">⚠️ stalled</span>}
              </div>
              <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-gray-800">
                <div
                  className="h-full rounded-full bg-emerald-400 transition-all"
                  style={{ width: `${Math.max(0, Math.min(100, l.game.livePct))}%` }}
                />
              </div>
              <p className="mt-1 text-xs text-gray-400">
                ⏱ {l.game.etaLabel}
                {topNeeded ? <> · Next up: <span className="text-gray-200">{topNeeded}</span></> : null}
              </p>
              {l.winMind && <p className="mt-0.5 text-xs text-violet-300">🧠 {l.winMind.summaryLine}</p>}
              {l.wired === false && <p className="mt-0.5 text-xs text-amber-300">{l.sourceNote}</p>}
            </div>
          );
        })}
      </div>
      {data.propDaily && data.propDaily.summary.days > 0 && (
        <p className="mt-2 text-xs text-gray-400">
          🏦 Prop days graded: {data.propDaily.summary.winDays} green / {data.propDaily.summary.lossDays} red
          over {data.propDaily.summary.days} days, net {dayMoney(data.propDaily.summary.totalPnl)} — day lessons in the monitor.
        </p>
      )}
      <p className="mt-3 text-sm font-semibold text-red-400">See the full monitor — every strategy, every checklist →</p>
    </Link>
  );
}


// All-engine strategies matrix: every canonical strategy × every engine.
// E = that engine already had the runner · N = new shadow-first runner.
// Counts come from each engine's own shadow book — nothing here is live.
interface MatrixCell {
  engine: string; strategy: string; status: "existing" | "new_shadow";
  adaptation: string; open: number; closed: number; wins: number;
  winRate: number | null; avgR: number | null;
}
interface StrategyMatrix {
  on: boolean; generatedAt: string;
  engines: Array<{ id: string; label: string }>;
  strategies: Array<{ id: string; label: string; family: string }>;
  cells: MatrixCell[]; note: string;
}
function StrategyMatrixSection() {
  const { data } = useQuery<StrategyMatrix>({ queryKey: ["/api/brain-monitor/strategy-matrix"] });
  const [showAll, setShowAll] = useState(false);
  if (!data) return null;
  const cellOf = (engine: string, strategy: string) =>
    data.cells.find((c) => c.engine === engine && c.strategy === strategy);
  const rows = showAll ? data.strategies : data.strategies.slice(0, 10);
  return (
    <div className="mt-3 rounded-lg border border-border/60 p-3">
      <p className="text-sm font-bold">🧭 Every strategy × every engine {data.on ? "" : "(kill switch OFF)"}</p>
      <p className="mt-0.5 text-[11px] text-muted-foreground">{data.note}</p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[560px] text-left text-[11px]">
          <thead>
            <tr className="text-muted-foreground">
              <th className="py-1 pr-2 font-semibold">Strategy</th>
              {data.engines.map((e) => <th key={e.id} className="px-1 py-1 text-center font-semibold">{e.label}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.id} className="border-t border-border/40">
                <td className="py-1 pr-2 font-mono">{s.id}</td>
                {data.engines.map((e) => {
                  const c = cellOf(e.id, s.id);
                  if (!c) return <td key={e.id} className="px-1 py-1 text-center">—</td>;
                  const n = c.open + c.closed;
                  return (
                    <td key={e.id} className="px-1 py-1 text-center" title={`${c.adaptation}${c.closed ? ` · ${c.closed} closed, ${c.winRate == null ? "—" : Math.round(c.winRate * 100) + "% wins"}, ${c.avgR == null ? "—" : c.avgR.toFixed(2) + "R avg"}` : ""}`}>
                      <span className={c.status === "existing" ? "font-semibold text-emerald-300" : "font-semibold text-sky-300"}>
                        {c.status === "existing" ? "E" : "N"}
                      </span>
                      {n > 0 && <span className="text-muted-foreground"> {n}</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" onClick={() => setShowAll(!showAll)} className="mt-1 text-[11px] font-semibold text-sky-300">
        {showAll ? "Show fewer strategies" : `Show all ${data.strategies.length} strategies`}
      </button>
      <p className="mt-1 text-[11px] text-muted-foreground">
        Number = shadow rows in that engine's book (open + closed). Event engines run the same
        plays on the contract's traded-price series — hover a cell for what the name honestly
        means on that venue. New (N) lanes are shadow-only until mastery + your tap.
      </p>
    </div>
  );
}

export function BrainMonitorPanel({ className = "" }: { className?: string }) {
  const { data } = useQuery<Monitor>({ queryKey: ["/api/brain-monitor"] });
  if (!data?.on) return null;
  const liveSwitchOn = data.switches.liveSwitch !== false;
  return (
    <section id="brain-monitor" className={`rounded-xl border border-border bg-card p-4 ${className}`}>
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <Brain className="h-5 w-5" /> Brain Monitor — your brain's road to real profits
      </h2>
      <p className="mt-1 text-sm">
        How long till it's ready for real money? Each engine below shows its % to live and its
        timeframe at the brain's current pace — an honest estimate, never a promise. Nothing
        trades real money until a strategy masters the bar and you tap it live.
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        {data.tradesLearned ? <>Trades learned: <span className="font-semibold text-foreground">{data.tradesLearned.count}</span>{data.tradesLearned.winRate != null ? ` (${data.tradesLearned.winRate}% wins)` : ""} <span>({data.tradesLearned.source})</span> · </> : null}
        Win-Mind {data.switches.winMindActive ? "active in shadow" : "grading only"} ·
        Self-teaching {data.switches.explore ? "on (explore tests running)" : "explore off"} ·
        lessons fade without fresh proof {data.switches.lessonDecay ? "on" : "off"} ·
        proven recipes promote themselves in shadow {data.switches.autoPromote ? "on" : "off"}.
        Mastered = screen pass (50+ trades over a 7+ day record, +0.2R avg, 40%+ wins, no losing week in the last 4, drawdown under 10%) — forward closes after the freeze are the proof.
        Sellable = mastered + a full 4-week record + listing ready. ETAs are pace estimates, not promises.
        Going live and listing are your taps on each card — nothing flips itself, and the kill switch is always instant.
      </p>
      <div className="mt-3 space-y-3">
        {data.lanes.map((l) => (
          <div key={l.lane} className="rounded-lg border border-border/60 p-3">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
              <span className="text-base font-bold">{l.label}</span>
              <span className="font-semibold text-emerald-300">{l.game.livePct}% to live</span>
              <span className="font-semibold text-amber-300">{l.game.sellPct}% to sell</span>
              <span className="text-muted-foreground">{l.grades24h} grades today / {l.gradesTotal ?? l.grades24h} total</span>
              {l.lane === "kalshi_perp" && (
                <span className="text-muted-foreground">
                  {l.blocks24h} blocked · {l.warns24h} warned-through · {l.explores24h} explore tests
                </span>
              )}
              {l.stalled && <span className="font-medium text-red-400">⚠️ Stalled — no opens in 48h while blocking</span>}
              {l.heartbeat?.alarm && <span className="font-medium text-red-400">{l.heartbeat.detail}</span>}
            </div>
            <div className="mt-2 flex gap-3">
              <Bar label="Engine to live" pct={l.game.livePct} tone="bg-emerald-400" />
              <Bar label="Engine to sell" pct={l.game.sellPct} tone="bg-amber-400" />
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">
              {l.game.bestStrategy
                ? <>Closest to the bag: <span className="font-mono">{l.game.bestStrategy}</span> · ⏱ {l.game.etaLabel}</>
                : "No closed shadow record yet — still gathering reps."}
              {" · "}
              {LADDER.map((s) => `${s.label} ${l.game.counts[s.key]}`).join(" · ")}
            </p>
            {l.sources && l.sources.length > 0 && (
              <p className="mt-1 text-[11px] text-muted-foreground">
                Books feeding this lane: {l.sources.map((x) => `${x.label} (${x.rows})`).join(" · ")}
                {l.sourceNote ? <> — {l.sourceNote}</> : null}
              </p>
            )}
            {l.wired === false && (
              <p className="mt-1 text-xs font-medium text-amber-300">Not wired yet — {l.sourceNote}</p>
            )}
            {l.winMind && <WinMindSection wm={l.winMind} />}
            {l.mastery.length > 0 && (
              <ul className="mt-2 space-y-2">
                {l.mastery.slice(0, 6).map((m) => (
                  <StrategyCard key={m.strategy} lane={l.lane} laneLabel={l.label} m={m} liveSwitchOn={liveSwitchOn} />
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
      {data.experiments && (
        <div className="mt-3 rounded-lg border border-sky-400/30 bg-sky-500/5 p-3">
          <p className="text-sm font-bold">🧪 Experiment registry — proof, not just screens</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {data.experiments.trialCount} trials logged ({data.experiments.trialFloorNote}).
            Every variant searched counts, so a winner has to clear a significance bar deflated
            for the search — best-of-hundreds noise don't get crowned. Mastered = screen pass:
            the strategy freezes, then {50} fresh forward closes decide proven or failed.
            Live and listing taps stay locked until forward-proven.
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px]">
            <span className="rounded-full border border-border px-2 py-0.5">forward collecting: {data.experiments.cohortsCollecting}</span>
            <span className="rounded-full border border-emerald-500/40 px-2 py-0.5">proven: {data.experiments.cohortsProven}</span>
            <span className="rounded-full border border-red-500/40 px-2 py-0.5">failed: {data.experiments.cohortsFailed}</span>
            {data.experiments.heartbeatAlarms.map((a) => (
              <span key={a} className="rounded-full border border-red-500/40 px-2 py-0.5 text-red-300">{a}</span>
            ))}
          </div>
        </div>
      )}
      <StrategyMatrixSection />
      <PropDailySection propDaily={data.propDaily} />
      {data.promotions.length > 0 && (
        <div className="mt-3 text-xs text-muted-foreground">
          <span className="font-medium text-foreground">Auto-promoted in shadow: </span>
          {data.promotions.slice(0, 5).map((p, i) => (
            <span key={i}>
              {i > 0 ? " · " : ""}{p.strategy} → {p.detail}
              {p.deltaR != null ? ` (+${p.deltaR.toFixed(2)}R, ${p.sharedN ?? "?"} shared)` : ""}
              {p.revertedAt ? " (reverted)" : ""}
            </span>
          ))}
        </div>
      )}
    </section>
  );
}
