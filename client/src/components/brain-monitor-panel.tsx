import { useQuery } from "@tanstack/react-query";
import { Brain } from "lucide-react";

// Brain Monitor board (brain-self-teaching.ts): every brain, every
// strategy, gamified like the Vault — % to LIVE, % to SELL, stage
// ladder Learning → Proving → Mastered → Live → Listed, pace ETA, and
// the "last things needed" checklist in plain words. Display only:
// the live switch and the Marketplace listing stay Chris's taps.

type GameStage = "learning" | "proving" | "mastered" | "live" | "listed";
interface Game {
  stage: GameStage; livePct: number; sellPct: number;
  recordComplete: boolean; listingReady: boolean;
  tradesPerDay: number | null; etaDays: number | null; etaLabel: string;
  needed: string[]; sellNeeded: string[];
}
interface Mastery {
  strategy: string; trades: number; avgR: number | null; winRate: number | null;
  losingWeeks: number; maxDrawdownPct: number | null;
  stage: "learning" | "proving" | "mastered"; gaps: string[]; game: Game;
}
interface Lane {
  lane: string; label: string; grades24h: number; blocks24h: number;
  warns24h: number; explores24h: number; lastOpenAt: string | null;
  stalled: boolean; mastery: Mastery[];
  game: {
    livePct: number; sellPct: number; bestStrategy: string | null;
    etaLabel: string; counts: Record<GameStage, number>;
  };
}
interface Monitor {
  on: boolean; generatedAt: string;
  switches: { explore: boolean; lessonDecay: boolean; autoPromote: boolean };
  lanes: Lane[];
  promotions: Array<{ lane: string; strategy: string; detail: string; sharedN: number | null; deltaR: number | null; appliedAt: string; revertedAt: string | null }>;
  summary: string[];
}

const LADDER: Array<{ key: GameStage; label: string }> = [
  { key: "learning", label: "📚 Learning" },
  { key: "proving", label: "🔥 Proving" },
  { key: "mastered", label: "👑 Mastered" },
  { key: "live", label: "💸 Live" },
  { key: "listed", label: "🏪 Listed" },
];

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

function StrategyCard({ m }: { m: Mastery }) {
  const g = m.game;
  return (
    <li className="rounded-lg border border-border/60 bg-background/40 p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="break-all font-mono text-sm font-semibold">{m.strategy}</span>
        <span className="text-xs text-muted-foreground">
          {m.trades} trades · {m.avgR == null ? "—" : `${m.avgR >= 0 ? "+" : ""}${m.avgR.toFixed(2)}R`} ·{" "}
          {m.winRate == null ? "—" : `${Math.round(m.winRate * 100)}% wins`}
          {m.maxDrawdownPct != null ? ` · DD ${m.maxDrawdownPct}%` : ""}
        </span>
      </div>
      <div className="mt-2">
        <Ladder stage={g.stage} />
      </div>
      <div className="mt-2 flex gap-3">
        <Bar label="To live" pct={g.livePct} tone="bg-emerald-400" />
        <Bar label="To sell" pct={g.sellPct} tone="bg-amber-400" />
      </div>
      <p className="mt-2 text-xs text-muted-foreground">⏱ {g.etaLabel}</p>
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
    </li>
  );
}

export function BrainMonitorPanel({ className = "" }: { className?: string }) {
  const { data } = useQuery<Monitor>({ queryKey: ["/api/brain-monitor"] });
  if (!data?.on) return null;
  return (
    <section className={`rounded-xl border border-border bg-card p-4 ${className}`}>
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <Brain className="h-5 w-5" /> Brain Monitor — road to live, road to sold
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Self-teaching {data.switches.explore ? "on (explore tests running)" : "explore off"} ·
        lessons fade without fresh proof {data.switches.lessonDecay ? "on" : "off"} ·
        proven recipes promote themselves in shadow {data.switches.autoPromote ? "on" : "off"}.
        Mastered = 50+ trades, +0.2R avg, 40%+ wins, no losing week in the last 4, drawdown under 10%.
        Sellable = mastered + a full 4-week record + listing ready. ETAs are pace estimates, not promises.
        Live switch and listing stay your taps — this board only keeps score.
      </p>
      <div className="mt-3 space-y-3">
        {data.lanes.map((l) => (
          <div key={l.lane} className="rounded-lg border border-border/60 p-3">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
              <span className="text-base font-bold">{l.label}</span>
              <span className="font-semibold text-emerald-300">{l.game.livePct}% to live</span>
              <span className="font-semibold text-amber-300">{l.game.sellPct}% to sell</span>
              <span className="text-muted-foreground">{l.grades24h} grades/24h</span>
              {l.lane === "kalshi_perp" && (
                <span className="text-muted-foreground">
                  {l.blocks24h} blocked · {l.warns24h} warned-through · {l.explores24h} explore tests
                </span>
              )}
              {l.stalled && <span className="font-medium text-red-400">⚠️ Stalled — no opens in 48h while blocking</span>}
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
            {l.mastery.length > 0 && (
              <ul className="mt-2 space-y-2">
                {l.mastery.slice(0, 6).map((m) => (
                  <StrategyCard key={m.strategy} m={m} />
                ))}
              </ul>
            )}
          </div>
        ))}
      </div>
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
