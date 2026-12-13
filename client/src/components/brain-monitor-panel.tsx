import { useQuery } from "@tanstack/react-query";
import { Brain } from "lucide-react";

// Brain Monitor board (brain-self-teaching.ts): every brain, every
// strategy, what stage it's in — learning → proving → mastered.
// Live switch + Marketplace listing are the next stage build; this
// board is the proof tracker that feeds them. Plain words on purpose.

interface Mastery {
  strategy: string; trades: number; avgR: number | null; winRate: number | null;
  losingWeeks: number; maxDrawdownPct: number | null;
  stage: "learning" | "proving" | "mastered"; gaps: string[];
}
interface Lane {
  lane: string; label: string; grades24h: number; blocks24h: number;
  warns24h: number; explores24h: number; lastOpenAt: string | null;
  stalled: boolean; mastery: Mastery[];
}
interface Monitor {
  on: boolean; generatedAt: string;
  switches: { explore: boolean; lessonDecay: boolean; autoPromote: boolean };
  lanes: Lane[];
  promotions: Array<{ lane: string; strategy: string; detail: string; sharedN: number | null; deltaR: number | null; appliedAt: string; revertedAt: string | null }>;
  summary: string[];
}

const STAGE_LABEL: Record<Mastery["stage"], string> = {
  learning: "📚 Learning", proving: "🔥 Proving", mastered: "👑 Mastered",
};

export function BrainMonitorPanel({ className = "" }: { className?: string }) {
  const { data } = useQuery<Monitor>({ queryKey: ["/api/brain-monitor"] });
  if (!data?.on) return null;
  return (
    <section className={`rounded-xl border border-border bg-card p-4 ${className}`}>
      <h2 className="flex items-center gap-2 text-base font-semibold">
        <Brain className="h-5 w-5" /> Brain Monitor — every engine, every stage
      </h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Self-teaching {data.switches.explore ? "on (explore tests running)" : "explore off"} ·
        lessons fade without fresh proof {data.switches.lessonDecay ? "on" : "off"} ·
        proven recipes promote themselves in shadow {data.switches.autoPromote ? "on" : "off"}.
        Mastered = 50+ trades, +0.2R avg, 40%+ wins, no losing week, drawdown under 10%.
        Live switch stays your tap.
      </p>
      <div className="mt-3 space-y-3">
        {data.lanes.map((l) => (
          <div key={l.lane} className="rounded-lg border border-border/60 p-3">
            <div className="flex flex-wrap items-baseline gap-x-3 text-sm">
              <span className="font-semibold">{l.label}</span>
              <span className="text-muted-foreground">{l.grades24h} grades/24h</span>
              {l.lane === "kalshi_perp" && (
                <span className="text-muted-foreground">
                  {l.blocks24h} blocked · {l.warns24h} warned-through · {l.explores24h} explore tests
                </span>
              )}
              {l.stalled && <span className="font-medium text-red-400">⚠️ Stalled — no opens in 48h while blocking</span>}
            </div>
            {l.mastery.length === 0 ? (
              <p className="mt-1 text-xs text-muted-foreground">No closed shadow record yet — still gathering reps.</p>
            ) : (
              <ul className="mt-2 space-y-1 text-xs">
                {l.mastery.slice(0, 6).map((m) => (
                  <li key={m.strategy} className="flex flex-wrap gap-x-2">
                    <span>{STAGE_LABEL[m.stage]}</span>
                    <span className="font-mono">{m.strategy}</span>
                    <span className="text-muted-foreground">
                      {m.trades} trades · {m.avgR == null ? "—" : `${m.avgR >= 0 ? "+" : ""}${m.avgR.toFixed(2)}R`} ·{" "}
                      {m.winRate == null ? "—" : `${Math.round(m.winRate * 100)}% wins`}
                      {m.gaps.length ? ` · ${m.gaps[0]}` : " · ready for your live tap"}
                    </span>
                  </li>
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
