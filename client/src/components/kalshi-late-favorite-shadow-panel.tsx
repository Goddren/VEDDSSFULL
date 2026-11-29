import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { InfoExplainer } from "@/components/info-explainer";
import { Hourglass, CheckCircle2, XCircle } from "lucide-react";

type Report = {
  enabled: boolean;
  strategy: string;
  gates: { windowMaxMin: number; windowMinMin: number; minEdgePts: number; minEntryCents: number; maxEntryCents: number; spreadMaxCents: number };
  activation: { oddspapiKeyConfigured: boolean; oddsApiKeyConfigured: boolean; activeSource: "oddspapi" | "oddsapi" | null };
  summary: {
    openCount: number; closedCount: number; wins: number; winRate: number | null;
    avgReturnPct: number | null; avgR: number | null; estNetPnlUsd: number;
    snapshots: number; lastOpenedAt: string | null; lastClosedAt: string | null;
  };
  accountSim?: {
    startBalance: number; endBalance: number; totalReturnPct: number; trades: number;
    maxDrawdownPct: number; worstTradePct: number | null; bestTradePct: number | null;
  };
  readiness: {
    windowDays: number; resolvedCount: number; minResolved: number;
    avgNetPct: number | null; noLosingWeek: boolean;
    currentWeekLosing: boolean; priorWeekLosing: boolean;
    replayDrawdownPct: number | null; maxDrawdownPct: number;
    ready: boolean;
  };
  takerMaker: { closedCount: number; takerNetPnlUsd: number; makerNetPnlUsd: number };
  byCategory: Array<{ category: string; trades: number; wins: number; win_rate: number | null; avg_return_pct: number | null; est_net_pnl_usd: number }>;
  openPositions: Array<{
    id: number; category: string; subject: string; opponent: string | null; ticker: string; subtitle: string | null;
    entry_price_cents: number; model_prob_pct: number; edge_cents: number; model_source: string;
    minutes_to_close_at_entry: number | null; notional_usd: number; opened_at: string; event_end_time: string | null;
  }>;
  recentCloses: Array<{
    id: number; category: string; subject: string; opponent: string | null; ticker: string; subtitle: string | null;
    entry_price_cents: number; result: string; return_pct: number; exit_reason: string | null;
    closed_at: string; model_prob_pct: number; edge_cents: number; maker_return_pct: number | null;
  }>;
  lastCycle: { opened: number; resolved: number; evaluated: number; matched: number; reasons: string[]; at: string } | null;
};

const DAY_OPTIONS = [7, 30, 90];

function pct(v: number | null | undefined, digits = 1) {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${v > 0 ? "+" : ""}${v.toFixed(digits)}%`;
}
function usd(v: number) { return `${v < 0 ? "−" : "+"}$${Math.abs(v).toFixed(2)}`; }
function when(iso: string | null) { return iso ? new Date(iso).toLocaleString() : "—"; }
function subjectLabel(p: { subject: string; opponent: string | null; subtitle: string | null }) {
  return p.opponent ? `${p.subject} vs ${p.opponent}` : (p.subtitle ? `${p.subject} — ${p.subtitle}` : p.subject);
}

function ReadinessRow({ ok, label, detail }: { ok: boolean; label: string; detail: string }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      {ok ? <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" /> : <XCircle className="h-4 w-4 text-muted-foreground shrink-0" />}
      <span className="font-medium">{label}</span>
      <span className="text-muted-foreground">{detail}</span>
    </div>
  );
}

export function KalshiLateFavoriteShadowPanel({ className = "" }: { className?: string }) {
  const [days, setDays] = useState(30);
  const { data, isLoading, isError } = useQuery<Report>({
    queryKey: [`/api/kalshi-late-favorite-shadow?days=${days}`],
    queryFn: async () => (await apiRequest("GET", `/api/kalshi-late-favorite-shadow?days=${days}`)).json(),
    refetchInterval: 120_000,
    staleTime: 60_000,
  });

  return (
    <Card data-testid="kalshi-late-favorite-shadow-panel" className={`border-dashed ${className}`}>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Hourglass className="h-5 w-5 text-amber-500" />
          <CardTitle className="text-lg">Kalshi Late-Window Favorites — Shadow</CardTitle>
          <Badge variant="secondary">SHADOW / SIMULATED</Badge>
          <InfoExplainer label="About the late-window favorite shadow lane" testId="kalshi-late-favorite-shadow-info">
            <p>
              In the last stretch of a game or a weather day, the winner is mostly known — but the market price
              doesn't always catch up. This lane waits for the final {data?.gates.windowMaxMin ?? 60} minutes before
              an event ends, then compares Kalshi's price against an outside model: for sports, the sharp
              sportsbooks' odds with their built-in cut removed; for weather, the same weather-model blend the
              weather lane uses.
            </p>
            <p>
              A pretend buy only happens when the model says the true chance beats the price by at least{" "}
              {data?.gates.minEdgePts ?? 3} points <em>after</em> Kalshi's fee, the price is between{" "}
              {data?.gates.minEntryCents ?? 85}¢ and {data?.gates.maxEntryCents ?? 97}¢, and the market is liquid.
              Positions are $100 of pretend money, held until Kalshi posts the official result, and graded on the
              real result. No real orders are ever placed.
            </p>
            <p>
              Buying late favorites wins often but small — one surprise loss can erase many small wins. That's why
              the grade bar below cares about the average result after fees, not the win rate. The win rate is
              shown for information — it is <strong>not</strong> one of the gates.
            </p>
            <p>
              The "maker" line shows what the same picks would have earned if the buy had rested at the bid price
              instead of paying the ask — it tells us whether this lane should ever post its own price rather than
              take what's offered.
            </p>
          </InfoExplainer>
          {data && !data.enabled && <Badge variant="destructive">LANE OFF</Badge>}
          {data?.readiness.ready && <Badge className="bg-emerald-600">CLEARS THE BAR</Badge>}
        </div>
        <CardDescription>
          Pretend buys on Kalshi event markets in the last {data?.gates.windowMaxMin ?? 60} minutes before the event
          ends — only when an outside model beats the price after fees. Real results, pretend money, no orders.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Window:</span>
          {DAY_OPTIONS.map((d) => (
            <button
              key={d}
              onClick={() => setDays(d)}
              className={`rounded-full border px-3 py-1 text-xs ${days === d ? "bg-primary text-primary-foreground" : "bg-transparent"}`}
            >
              {d}d
            </button>
          ))}
        </div>

        {isLoading && <p className="text-sm text-muted-foreground">Loading late-window shadow record…</p>}
        {isError && <p className="text-sm text-destructive">Could not load the late-window shadow report.</p>}

        {data && (
          <>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              <StatCard label="Open now" value={String(data.summary.openCount)} />
              <StatCard label="Finished" value={String(data.summary.closedCount)} />
              <StatCard label="Win rate" value={data.summary.winRate == null ? "—" : `${(data.summary.winRate * 100).toFixed(0)}%`} hint="info only — not a gate" />
              <StatCard label="Avg result" value={pct(data.summary.avgReturnPct)} hint="after fees" />
              <StatCard label="Est. net P&L" value={usd(data.summary.estNetPnlUsd)} hint="on $100 pretend stakes" />
              <StatCard label="Price snapshots" value={String(data.summary.snapshots)} hint="recorded for grading" />
            </div>

            {data.accountSim && (
              <div className="rounded-md border p-3 text-sm">
                <span className="font-medium">$100 account check: </span>
                {data.accountSim.trades > 0 ? (
                  <>
                    $100 of pretend money became <span className="font-medium">${data.accountSim.endBalance.toFixed(2)}</span>{" "}
                    ({data.accountSim.totalReturnPct > 0 ? "+" : ""}{data.accountSim.totalReturnPct.toFixed(1)}%) across{" "}
                    {data.accountSim.trades} finished picks, staking the full pretend balance each time. Worst dip along
                    the way: {data.accountSim.maxDrawdownPct.toFixed(1)}%.
                  </>
                ) : (
                  <>No finished picks in this window yet, so the pretend account is still at $100.</>
                )}
              </div>
            )}

            <div>
              <SectionTitle>Ready for a real-money talk?</SectionTitle>
              <div className="grid gap-2 md:grid-cols-2">
                <ReadinessRow
                  ok={data.readiness.resolvedCount >= data.readiness.minResolved}
                  label="Enough finished picks"
                  detail={`${data.readiness.resolvedCount}/${data.readiness.minResolved} graded (last ${data.readiness.windowDays} days)`}
                />
                <ReadinessRow
                  ok={data.readiness.avgNetPct != null && data.readiness.avgNetPct > 0}
                  label="Ahead after fees"
                  detail={`average ${pct(data.readiness.avgNetPct)} per pick`}
                />
                <ReadinessRow
                  ok={data.readiness.noLosingWeek}
                  label="No losing week lately"
                  detail={data.readiness.currentWeekLosing ? "this week is down" : data.readiness.priorWeekLosing ? "last week was down" : "this week and last week are clean"}
                />
                <ReadinessRow
                  ok={data.readiness.replayDrawdownPct != null && data.readiness.replayDrawdownPct <= data.readiness.maxDrawdownPct}
                  label="Worst dip stays small"
                  detail={`${data.readiness.replayDrawdownPct == null ? "—" : data.readiness.replayDrawdownPct.toFixed(1) + "%"} vs ${data.readiness.maxDrawdownPct}% limit on the $100 replay`}
                />
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                All four must pass before this lane is even discussed for real money — and real money still needs
                your explicit go-ahead. The win rate is not one of the gates.
              </p>
            </div>

            <div>
              <SectionTitle>Pay the ask, or post your own price?</SectionTitle>
              {data.takerMaker.closedCount > 0 ? (
                <p className="text-sm text-muted-foreground">
                  On {data.takerMaker.closedCount} finished picks with a bid on record: paying the ask netted{" "}
                  <span className="font-medium text-foreground">{usd(data.takerMaker.takerNetPnlUsd)}</span>. Resting
                  at the bid instead would have netted{" "}
                  <span className="font-medium text-foreground">{usd(data.takerMaker.makerNetPnlUsd)}</span> on the
                  same results. (The resting version assumes the order would have filled — real fills aren't
                  guaranteed.)
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">No finished picks with a bid on record yet — the comparison starts once picks settle.</p>
              )}
            </div>

            {data.byCategory.length > 0 && (
              <div>
                <SectionTitle>Record by category</SectionTitle>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-muted-foreground">
                        <th className="py-1 pr-3 font-medium">Category</th>
                        <th className="py-1 pr-3 font-medium">Picks</th>
                        <th className="py-1 pr-3 font-medium">Win rate</th>
                        <th className="py-1 pr-3 font-medium">Avg result</th>
                        <th className="py-1 font-medium">Est. net</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.byCategory.map((r) => (
                        <tr key={r.category} className="border-t">
                          <td className="py-1.5 pr-3 font-medium">{r.category}</td>
                          <td className="py-1.5 pr-3">{r.trades}</td>
                          <td className="py-1.5 pr-3">{r.win_rate == null ? "—" : `${(r.win_rate * 100).toFixed(0)}%`}</td>
                          <td className="py-1.5 pr-3">{pct(r.avg_return_pct)}</td>
                          <td className="py-1.5">{usd(r.est_net_pnl_usd)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {data.openPositions.length > 0 && (
              <div>
                <SectionTitle>Open right now</SectionTitle>
                <ul className="space-y-1.5 text-sm">
                  {data.openPositions.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-medium">{subjectLabel(p)}</span>
                      <Badge variant="outline">{p.category}</Badge>
                      <span className="text-muted-foreground">
                        in at {p.entry_price_cents}¢ · model said {p.model_prob_pct.toFixed(0)}% · edge +{p.edge_cents.toFixed(1)} pts
                        {p.minutes_to_close_at_entry != null ? ` · entered ${Math.round(p.minutes_to_close_at_entry)} min before the end` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {data.recentCloses.length > 0 && (
              <div>
                <SectionTitle>Latest finished picks</SectionTitle>
                <ul className="space-y-1.5 text-sm">
                  {data.recentCloses.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="font-medium">{subjectLabel(c)}</span>
                      <Badge variant={c.result === "yes" ? "default" : "secondary"}>{c.result === "yes" ? "called it" : "missed"}</Badge>
                      <span className={c.return_pct >= 0 ? "text-emerald-600" : "text-red-500"}>{pct(c.return_pct)}</span>
                      <span className="text-muted-foreground">
                        in at {c.entry_price_cents}¢ · model {c.model_prob_pct.toFixed(0)}%
                        {c.maker_return_pct != null ? ` · resting at the bid would have been ${pct(c.maker_return_pct)}` : ""}
                        {" · "}{when(c.closed_at)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {data.summary.closedCount === 0 && data.summary.openCount === 0 && (
              <p className="text-sm text-muted-foreground">
                No picks yet. The lane only acts in the last {data.gates.windowMaxMin} minutes before an event ends,
                and only when the model beats the price after fees — quiet stretches are normal.
                {!data.activation.activeSource && " The sports side is also waiting on an odds key; the weather side runs without one."}
              </p>
            )}

            {data.lastCycle && (
              <p className="text-xs text-muted-foreground">
                Last check {when(data.lastCycle.at)}: looked at {data.lastCycle.evaluated} in-window market(s), matched{" "}
                {data.lastCycle.matched}, opened {data.lastCycle.opened}, settled {data.lastCycle.resolved}.
                {data.lastCycle.reasons.length > 0 ? ` Notes: ${data.lastCycle.reasons.slice(0, 3).join(" · ")}` : ""}
              </p>
            )}
            <p className="text-xs text-muted-foreground">
              Last opened {when(data.summary.lastOpenedAt)} · last settled {when(data.summary.lastClosedAt)} · strategy{" "}
              {data.strategy}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function StatCard({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-md border p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 text-lg font-semibold leading-none">{value}</div>
      {hint && <div className="mt-1 text-[11px] text-muted-foreground">{hint}</div>}
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h3 className="mb-2 text-sm font-semibold">{children}</h3>;
}
