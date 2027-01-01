import { useState, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck, GraduationCap, Receipt, Route, Ban, Activity, Power, Brain } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { InfoExplainer } from "@/components/info-explainer";
import { ShadowLiveToggleRow, type ShadowBarItem } from "@/components/shadow-live-toggle";
import { countGuardActions, countAiFailures, countStoodDown, isAiHealthKind } from "@/lib/guard-kinds";
import { stripProcTags } from "@/lib/crypto-display";
import { VisualSummary, ProgressBar, KnownBar, WouldBeBar, FireBar, GradeSepMeter, SeeDetails, CellBars, statusFromEvidence } from "@/components/guards-visual";

// Aggregate CONSECUTIVE identical log entries (same kind + symbol + detail)
// into one row with a ×N count. The guard log used to repeat the identical
// "Thin-data brain block skipped" line dozens of times, burying everything
// else; the newest occurrence's timestamp is the one shown.
type GuardEventT = { id: number; kind: string; symbol: string | null; detail: string; created_at: string };
function aggregateEvents<T extends GuardEventT>(events: T[]): Array<T & { aggCount: number }> {
  const out: Array<T & { aggCount: number }> = [];
  for (const e of events) {
    const prev = out[out.length - 1];
    if (prev && prev.kind === e.kind && prev.symbol === e.symbol && prev.detail === e.detail) {
      prev.aggCount += 1;
    } else {
      out.push({ ...e, aggCount: 1 });
    }
  }
  return out;
}

// The most common summary string in a list, when at least 2 entries share
// it — used to print a repeated trail config ONCE per panel instead of on
// every group row (identical "arms at 15%, trails 6%…" × 11).
function sharedSummaryOf(values: string[]): { text: string; count: number } | null {
  const counts = new Map<string, number>();
  for (const v of values) counts.set(v, (counts.get(v) || 0) + 1);
  let bestText: string | null = null;
  let bestCount = 0;
  counts.forEach((count, text) => { if (count > bestCount) { bestCount = count; bestText = text; } });
  return bestText !== null && bestCount >= 2 ? { text: bestText, count: bestCount } : null;
}

// Shared panel chrome (Nov 8, 2026 polish pass): one header treatment for
// every engine panel — a tinted icon square, title with a subtitle line
// under it, and the section's info button aligned at the right. Subtitles
// live UNDER the title (never in a right-hand slot), and flex children
// carry min-w-0 / wrap classes, so nothing can push past the card border
// on a phone-width screen.
//
// The header root is flex-WRAP and the explainer is rendered as a direct
// child (no wrapper element): InfoExplainer returns a fragment — its
// button joins this row, and its expandable block (order-last,
// basis-full) wraps onto its own full-width line directly beneath the
// row, expanding inline inside the panel card.
function PanelHeader({ icon, tint, title, subtitle, explainer, compact = false }: {
  icon: ReactNode;
  tint: string;
  title: string;
  subtitle?: string;
  explainer?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-start gap-x-2.5 mb-2">
      <span className={`shrink-0 inline-flex items-center justify-center rounded-lg ${compact ? "w-6 h-6" : "w-7 h-7"} ${tint}`} aria-hidden="true">{icon}</span>
      <div className="min-w-0 flex-1">
        <div className={`${compact ? "text-[11px]" : "text-sm"} font-bold text-gray-100 leading-tight`}>{title}</div>
        {subtitle ? <div className="text-[10px] leading-snug text-gray-500 mt-0.5">{subtitle}</div> : null}
      </div>
      {explainer ?? null}
    </div>
  );
}

// ── Lane separation (Dec 29, 2026, Chris) ───────────────────────────────
// Every Guards panel under an engine tab fetches ONLY that engine's lane
// (?lane=fx|kalshi_perp|sol|crypto) and says so on the card. No all-lane
// aggregate counts under a tab; a pack with no source in a lane reads
// honest not-applicable instead of borrowing another engine's numbers.
export type GuardLane = "fx" | "kalshi_perp" | "sol" | "crypto";
export function laneLabel(lane?: string): string {
  return lane === "fx" ? "FX" : lane === "kalshi_perp" ? "Kalshi Perps" : lane === "sol" ? "Sol" : lane === "crypto" ? "Crypto" : "All engines";
}
function LaneTag({ lane, note }: { lane?: string; note?: string }) {
  if (!lane) return null;
  return (
    <div className="mb-2" data-testid="guards-lane-tag">
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-sky-400/40 bg-sky-500/10 text-sky-200 text-[10px] font-bold">
        {laneLabel(lane)} only
      </span>
      <span className="text-[10px] text-gray-500 ml-1.5">{note ?? `Counts below are ${laneLabel(lane)} lane only — nothing mixed in from other engines.`}</span>
    </div>
  );
}
function LaneNotApplicable({ lane, what }: { lane?: string; what: string }) {
  return (
    <div className="text-[11px] text-gray-400 rounded-lg bg-black/20 px-2.5 py-2" data-testid="guards-lane-na">
      <b className="text-gray-200">Not applicable to {laneLabel(lane)}.</b> {what} Honest zero here — no other engine's numbers borrowed.
    </div>
  );
}
function laneCount(counts: { fx?: number; kalshiPerp?: number; crypto?: number; sol?: number }, lane?: string): number {
  if (lane === "fx") return counts.fx ?? 0;
  if (lane === "kalshi_perp") return counts.kalshiPerp ?? 0;
  if (lane === "crypto") return counts.crypto ?? 0;
  if (lane === "sol") return counts.sol ?? 0;
  return (counts.fx ?? 0) + (counts.kalshiPerp ?? 0) + (counts.crypto ?? 0) + (counts.sol ?? 0);
}

// Shows what the engine's safeguards (2026-10-19 bug-scan fixes) actually did:
// stops it refused to loosen, sizes it capped, partial closes refused, thin-data
// brain blocks skipped, flatten retries. Display only.

const LABEL: Record<string, string> = {
  stop_loosen_refused: "Stop loosen refused",
  stop_through_price_refused: "Stop through price refused",
  size_cap: "Size capped",
  sl_widen_lot_cut: "Lot cut for wider stop",
  partial_close_refused: "Partial close refused",
  brain_block_thin_data: "Thin-data brain block skipped",
  flatten_retry: "Flatten retried",
  ai_call_failed: "AI call failed",
  stop_hold_breathe: "Stop held — letting the trade breathe (under 1R)",
  pending_order_expired: "Unfilled pending order cancelled",
  ai_reply_truncated: "AI reply cut off (too long)",
  stale_entry_skip: "Stale plan skipped",
  holiday_fence_skip: "🎄 Holiday fence — no new entries (thin tape)",
  early_breakeven_refused: "Early breakeven refused (under 1R)",
  breakeven_reanchored: "Breakeven set from this account's fill",
  consistency_block: "Consistency block",
  h4_filter_skip: "Against H4 structure / Wyckoff",
  market_closed_skip: "Market closed (weekend)",
  late_session_skip: "Late session (21:00–24:00 UTC)",
  promoted_rule_block: "Promoted lesson guard",
  mtf_skip: "H1 and H4 don't both agree",
  range_day_skip: "Range day (no trend)",
  chase_skip: "No chasing (stretched market)",
};

// Plain-English explainer for each skip reason, shown under the event.
const SKIP_HELP: Record<string, string> = {
  stale_entry_skip: "The AI's planned entry was too far from the live price (or its stop was on the wrong side of price), so the order would have been refused or filled with almost no stop. The engine waits for a fresh plan at the current price.",
  consistency_block: "This prop account hit its consistency rule — one day can't be more than a set share of total profit — so it sat out the rest of the day. Other accounts were unaffected.",
};
SKIP_HELP.h4_filter_skip = "The 4-hour chart's market structure (a break of structure) or its Wyckoff phase pointed the opposite way. In past trades, entries against these lost money (41% win rate against Wyckoff), so the engine waits for a setup that agrees with the bigger picture.";
SKIP_HELP.market_closed_skip = "The FX market is closed from Friday 21:00 to Sunday 21:00 UTC. The engine doesn't open forex, gold or index trades then — the broker would refuse them, and a Friday plan could fill at Sunday's reopen gap. Crypto (BTCUSD) still trades.";
SKIP_HELP.late_session_skip = "From 21:00 to 24:00 UTC liquidity is thin and spreads are wide (including Sunday's reopen). Past entries in this window won 38% of the time and lost money, so the engine waits for the Asian session. Crypto still trades.";
SKIP_HELP.h4_filter_skip = "The 4-hour chart either pointed the other way (structure break or Wyckoff phase) or showed no clear structure at all. In past trades, both lost money, so the engine waits for a setup that agrees with the bigger picture.";
SKIP_HELP.mtf_skip = "The engine only enters when both the 1-hour and 4-hour trends point the same way as the trade. Trades with both agreeing won 64% of the time in the replay; the rest barely broke even.";
SKIP_HELP.range_day_skip = "The market is ranging, not trending. Trend entries on range days lost $12.5k over 90 days, so the engine sits them out (range-model trades are separate).";
SKIP_HELP.chase_skip = "The market had already run too far (RSI over 70 for a buy, under 30 for a sell). Entering then usually means buying the top, so the engine waits for a pullback.";
const SKIP_KINDS = Object.keys(SKIP_HELP);

/** Why the engine skipped a trade it otherwise wanted — durable reasons, not the in-memory feed. */
export function SkippedTradesPanel({ className = "", lane }: { className?: string; lane?: GuardLane }) {
  const { data } = useQuery<{ events: Array<{ id: number; kind: string; symbol: string | null; detail: string; created_at: string }> }>({
    queryKey: [`/api/engine/guard-events?limit=20&kinds=${SKIP_KINDS.join(",")}${lane ? `&engine=${lane}` : ""}`],
    refetchInterval: 60000,
  });
  const events = aggregateEvents(data?.events || []);
  return (
    <div className={`rounded-2xl p-4 overflow-hidden ${className}`} style={{ background: "rgba(17,24,39,0.5)", border: "1.5px solid rgba(75,85,99,0.5)" }} data-testid="skipped-trades-panel">
      <PanelHeader
        icon={<Ban className="w-4 h-4" />}
        tint="bg-amber-500/15 text-amber-300"
        title="Why trades were skipped"
        subtitle="Trades the guards turned away — and what they would have done."
        explainer={<InfoExplainer title="Why trades were skipped" accent="border-l-amber-300/60">
          <p>These are signals the engine <b>wanted</b> to trade but deliberately passed on — a guard or quality check said no. Each row names the reason: chasing a moved price, fighting the higher-timeframe trend, a range-bound day, a stale entry, and so on.</p>
          <p>Skips are the system working as designed, not missed chances by default. If one guard seems to skip everything, check its would-be results in Guard fire rates — blocked trades are scored later against real prices.</p>
        </InfoExplainer>}
      />
      <LaneTag lane={lane} />
      <VisualSummary
        status={events.length ? "protecting" : "unknown"}
        headline={events.length ? `Bouncer turned away ${events.reduce((s, e) => s + e.aggCount, 0)} trade${events.reduce((s, e) => s + e.aggCount, 0) === 1 ? "" : "s"} lately` : "No trades turned away lately"}
        mean="These are trades the engine wanted, but a guard said hold on — chasing a moved price, fighting the bigger trend, a range day. A skip is the system working, not a missed bag by default."
        next="Check Guard fire rates below — blocked trades get scored later, so u can see if each bouncer is protecting u or choking winners."
      />
      {!events.length ? (
        <p className="text-[11px] text-gray-500 py-2">No skipped trades recently.</p>
      ) : (
        <SeeDetails>
        <div className="space-y-1.5 max-h-64 overflow-y-auto overflow-x-hidden pr-1">
          {events.map((e) => (
            <div key={e.id} className="text-[10px] rounded-lg bg-black/20 px-2 py-1.5 break-words">
              <span className="text-amber-300 font-semibold">{LABEL[e.kind] || e.kind}</span>
              {e.aggCount > 1 ? <span className="ml-1 px-1 rounded bg-amber-500/20 text-amber-200 font-bold tabular-nums">×{e.aggCount}</span> : null}
              {e.symbol ? <span className="text-gray-300"> · {e.symbol}</span> : null}
              <span className="text-gray-400"> — {e.detail}</span>
              {SKIP_HELP[e.kind] && <span className="block text-gray-500 mt-0.5">{SKIP_HELP[e.kind]}</span>}
              <span className="block text-gray-600">{new Date(e.created_at).toLocaleString()}</span>
            </div>
          ))}
        </div>
        </SeeDetails>
      )}
    </div>
  );
}

/** Per-guard fire rates (engine report rec #3): which protections fire most,
 *  this week vs last — a guard that fires constantly is a recalibration
 *  candidate; one that never fires is dead weight. */
export function GuardFireRatesPanel({ className = "", lane }: { className?: string; lane?: GuardLane }) {
  const { data } = useQuery<{ days: number; rates: Array<{ engine: string; kind: string; fires: number; prev_fires: number; last_fired: string; top_symbol: string | null }> }>({
    queryKey: [`/api/engine/guard-events?view=rates&days=7${lane ? `&engine=${lane}` : ""}`],
    refetchInterval: 60000,
  });
  const { data: cf } = useQuery<{ days: number; guards: Array<{ kind: string; resolved: number; would_win: number; would_lose: number; expired: number; pending: number; avg_r: number | null }> }>({
    queryKey: [`/api/engine/guard-events?view=counterfactuals&days=30${lane ? `&engine=${lane}` : ""}`],
    refetchInterval: 60000,
  });
  // Same event-store summary the Engine safeguards panel reads (shared
  // react-query key → one fetch), split by the ONE counting definition in
  // lib/guard-kinds.ts: guard actions vs AI-call failures vs stood-down
  // checks are three different series and are never summed together.
  const { data: sumData } = useQuery<{ summary: Array<{ kind: string; n: number; last: string }> }>({
    queryKey: [`/api/engine/guard-events?limit=40${lane ? `&engine=${lane}` : ""}`],
    refetchInterval: 60000,
  });
  const summaryMap = Object.fromEntries((sumData?.summary || []).map((s) => [s.kind, s.n]));
  const guardActions = countGuardActions(summaryMap);
  const aiFails = countAiFailures(summaryMap);
  const stoodDown = countStoodDown(summaryMap);
  const rates = (data?.rates || []).filter((r) => r.fires > 0 || r.prev_fires > 0);
  const cfByKind = new Map((cf?.guards || []).map((g) => [g.kind, g]));
  const cfOnly = (cf?.guards || []).filter((g) => g.resolved > 0 && !rates.some((r) => r.kind === g.kind));
  const verdict = (avgR: number | null) => avgR == null ? "" : avgR <= -0.1 ? " — earning its keep" : avgR >= 0.1 ? " — mostly stops winners; loosening candidate" : " — mixed results";
  const cfLine = (kind: string) => {
    const g = cfByKind.get(kind);
    if (!g || g.resolved === 0) return null;
    return (
      <div className="text-[10px] text-gray-400 pl-2 pb-1 tabular-nums break-words">
        Would-be results (30d): <span className="text-emerald-300">{g.would_win} won</span> · <span className="text-red-300">{g.would_lose} lost</span>
        {g.expired > 0 ? <span> · {g.expired} expired flat</span> : null}
        {g.avg_r != null ? <span> · avg {g.avg_r >= 0 ? "+" : ""}{g.avg_r.toFixed(2)}R</span> : null}
        <span className="text-gray-500">{verdict(g.avg_r)}</span>
        {g.pending > 0 ? <span className="text-gray-600"> · {g.pending} still open</span> : null}
      </div>
    );
  };
  return (
    <div className={`rounded-2xl p-4 overflow-hidden ${className}`} style={{ background: "rgba(17,24,39,0.5)", border: "1.5px solid rgba(75,85,99,0.5)" }} data-testid="guard-fire-rates-panel">
      <PanelHeader
        icon={<Activity className="w-4 h-4" />}
        tint="bg-sky-500/15 text-sky-300"
        title="Guard fire rates"
        subtitle="How often each protection had to step in — last 7 days vs the 7 before. The ones at the top are shaping your results most."
        explainer={<InfoExplainer title="Guard fire rates & would-be results">
          <p>This counts how often each protection fired in the last 7 days versus the 7 before, so you can see which guards are shaping your results most.</p>
          <p><b>Would-be results</b> are the important part: when a guard blocks a trade that had a full plan (entry, stop, target), the system keeps watching that plan against real prices and scores it later — win or loss — exactly as if the trade had been taken. That turns "the guard blocked me" into evidence:</p>
          <p>• Blocked trades losing on average → the guard is <b>earning its keep</b>.<br/>• Blocked trades winning on average → that guard may be <b>too tight</b> and worth loosening.<br/>• Near zero → mixed; leave it alone.</p>
        </InfoExplainer>}
      />
      <LaneTag lane={lane} />
      <VisualSummary
        status={statusFromEvidence({ failing: aiFails > 0 && aiFails >= Math.max(guardActions, 1), resolved: (cf?.guards || []).reduce((s, g) => s + g.resolved, 0), avgR: (() => { const gs = (cf?.guards || []).filter((g) => g.avg_r != null && g.resolved >= 10); return gs.length ? Math.max(...gs.map((g) => g.avg_r as number)) : null; })() })}
        headline={`Guards stepped in ${guardActions.toLocaleString()} times last 7 days`}
        mean={`Thin-data stood down ${stoodDown.toLocaleString()} checks — brain saying "not enough info, I ain't guessing." ${aiFails > 0 ? `${aiFails.toLocaleString()} AI calls failed — that's AI health, not a guard.` : "No AI-call failures in this count."} Bars below: how often each bouncer fired, and what the trades they blocked would have done.`}
        next="Green would-be bar = guard protecting u. Blocked trades winning (+0.10R or more) = guard may be choking money — proof first, then loosen. Near zero = leave it."
      />
      <div className="space-y-2 mb-2">
        {[...rates].sort((a, b) => b.fires - a.fires).slice(0, 5).map((r) => (
          <FireBar key={`fire:${r.engine}:${r.kind}`} label={`${LABEL[r.kind] || r.kind} · ${r.engine}`} fires={r.fires} max={Math.max(...rates.map((x) => x.fires), 1)} delta={r.fires - r.prev_fires} />
        ))}
        {(cf?.guards || []).filter((g) => g.resolved > 0).sort((a, b) => b.resolved - a.resolved).slice(0, 5).map((g) => (
          <WouldBeBar key={`wb:${g.kind}`} label={LABEL[g.kind] || g.kind} won={g.would_win} lost={g.would_lose} expired={g.expired} avgR={g.avg_r} />
        ))}
      </div>
      {(guardActions > 0 || aiFails > 0 || stoodDown > 0) && (
        <p className="text-[10px] text-gray-400 mb-2 tabular-nums">
          Last 7 days: <span className="text-gray-200 font-semibold">{guardActions} guard actions</span>
          {aiFails > 0 ? <> · <span className="text-red-300">{aiFails} AI calls failed</span> <span className="text-gray-500">(AI health — not guard actions)</span></> : null}
          {stoodDown > 0 ? <> · {stoodDown} checks stood down (thin data)</> : null}
        </p>
      )}
      {!rates.length ? (
        <p className="text-[11px] text-gray-500 py-2">No guard actions in the last two weeks.{aiFails > 0 ? " AI-call failures are counted separately in the line above." : ""}</p>
      ) : (
        <SeeDetails>
        <div className="space-y-1 max-h-64 overflow-y-auto overflow-x-hidden pr-1">
          {rates.map((r) => {
            const delta = r.fires - r.prev_fires;
            return (
              <div key={`${r.engine}:${r.kind}`} className="rounded-lg bg-black/20 px-2 py-1.5">
                <div className="text-[10px] flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="min-w-0 break-words text-gray-200 font-semibold">{LABEL[r.kind] || r.kind}</span>
                  {isAiHealthKind(r.kind) ? <span className="text-red-300/80">AI health — not a guard action</span> : null}
                  <span className="text-gray-500">{r.engine}</span>
                  <span className="ml-auto text-gray-300 font-semibold tabular-nums">{r.fires}×</span>
                  <span className={`tabular-nums ${delta > 0 ? "text-amber-300" : delta < 0 ? "text-emerald-300" : "text-gray-500"}`}>
                    {delta > 0 ? `▲ +${delta}` : delta < 0 ? `▼ ${delta}` : "— 0"} vs prior
                  </span>
                  {r.top_symbol ? <span className="text-gray-500">mostly {r.top_symbol}</span> : null}
                  <span className="text-gray-600 tabular-nums">{new Date(r.last_fired).toLocaleDateString()}</span>
                </div>
                {cfLine(r.kind)}
              </div>
            );
          })}
          {cfOnly.map((g) => (
            <div key={`cf:${g.kind}`} className="rounded-lg bg-black/20 px-2 py-1.5">
              <div className="text-[10px] flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                <span className="min-w-0 break-words text-gray-200 font-semibold">{LABEL[g.kind] || g.kind}</span>
                <span className="text-gray-500">fx</span>
              </div>
              {cfLine(g.kind)}
            </div>
          ))}
        </div>
        </SeeDetails>
      )}
    </div>
  );
}

// Promoted rules (Nov 8, 2026): shadow lessons that cleared the proof bar
// (50+ practice trades, avg R ≤ −0.2, ≤40% wins, no winning week) can be
// promoted — one at a time — into real entry guards, and retired any time.
export function PromotedRulesPanel({ className = "" }: { className?: string }) {
  const qc = useQueryClient();
  const { data } = useQuery<{ lessons: Array<{ source: string; dimension: string; key: string; trades: number; winRate: number; avgR: number; verdict: string; text: string; eligibility: { eligible: boolean; reasons: string[] } }>; rules: Array<{ id: string; dimension: string; key: string; trades: number; avgR: number; winRate: number; promotedAt: string; active: boolean }> }>({
    queryKey: ["/api/engine/promoted-rules"],
    refetchInterval: 60000,
  });
  const invalidate = () => qc.invalidateQueries({ queryKey: ["/api/engine/promoted-rules"] });
  const promote = useMutation({
    mutationFn: async (l: { source: string; dimension: string; key: string }) => apiRequest("POST", "/api/engine/promoted-rules", l),
    onSuccess: invalidate,
  });
  const retire = useMutation({
    mutationFn: async (id: string) => apiRequest("POST", "/api/engine/promoted-rules/retire", { id }),
    onSuccess: invalidate,
  });
  const lessons = data?.lessons || [];
  const eligible = lessons.filter((l) => l.eligibility?.eligible);
  const active = (data?.rules || []).filter((r) => r.active);
  const retiredCount = (data?.rules || []).filter((r) => !r.active).length;
  if (!lessons.length && !active.length) return null;
  return (
    <div className={`rounded-md border border-white/10 bg-white/[0.03] p-2 overflow-hidden ${className}`}>
      <PanelHeader
        compact
        icon={<GraduationCap className="w-3.5 h-3.5" />}
        tint="bg-violet-500/15 text-violet-300"
        title="Proven lessons → real guards"
        subtitle="Lessons from practice trading that you can turn into real guards. The proof bar: 50+ practice trades, losing 0.2R or more on average, winning 40% or less, and no winning week."
        explainer={<InfoExplainer title="Proven lessons → real guards" accent="border-l-violet-300/60">
          <p>Your engines practice constantly in shadow mode — every signal is scored against real prices without risking money. Patterns in those results become <b>lessons</b>.</p>
          <p>Most lessons stay advice. But a pattern that has proven itself a loser — 50 or more practice trades, losing at least 0.2R on average, winning 40% or less, and not one winning week in the last 30 days — can be promoted into a <b>real guard</b>: the FX engine will refuse live trades matching it.</p>
          <p>Promotion is always your tap, one guard at a time, and the server re-checks the evidence when you tap. Retire a guard anytime and matching trades flow again. Promoted guards' blocks are also scored as would-be results, so you can see whether each guard keeps earning its place.</p>
        </InfoExplainer>}
      />
      <LaneTag lane="fx" note="Promoted lessons are FX-only in v1 — no other engine lessons listed here." />
      {active.length > 0 && (
        <div className="space-y-1 mb-2">
          {active.map((r) => (
            <div key={r.id} className="text-[10px] flex flex-wrap items-center gap-x-2 gap-y-1 rounded bg-violet-500/10 border border-violet-400/20 px-2 py-1.5">
              <span className="min-w-0 break-words text-violet-200 font-semibold">GUARD: {r.dimension} — {r.key}</span>
              <span className="text-gray-400 tabular-nums">{r.trades} trades · {Math.round(r.winRate * 100)}% wins · {r.avgR.toFixed(2)}R avg</span>
              <button
                className="ml-auto shrink-0 text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-gray-200 hover:bg-white/20 disabled:opacity-50"
                disabled={retire.isPending}
                onClick={() => { if (window.confirm(`Retire this guard? The engine will stop blocking on "${r.key}" right away.`)) retire.mutate(r.id); }}
              >Retire</button>
            </div>
          ))}
        </div>
      )}
      {eligible.length > 0 ? (
        <div className="space-y-1">
          {eligible.map((l) => (
            <div key={`${l.dimension}:${l.key}`} className="text-[10px] flex flex-wrap items-center gap-x-2 gap-y-1 rounded bg-black/20 px-2 py-1.5">
              <span className="min-w-0 flex-1 break-words text-gray-300">{l.text}</span>
              <button
                className="ml-auto shrink-0 text-[10px] px-2 py-0.5 rounded-full bg-violet-500/30 text-violet-100 hover:bg-violet-500/50 disabled:opacity-50"
                disabled={promote.isPending}
                onClick={() => { if (window.confirm(`Make this a real guard?\n\n${l.text}\n\nThe FX engine will hard-block matching live entries until you retire the guard. This changes live trading behavior.`)) promote.mutate({ source: l.source, dimension: l.dimension, key: l.key }); }}
              >Make it a guard</button>
            </div>
          ))}
        </div>
      ) : (
        <div className="text-[10px] text-gray-500">
          No lesson has cleared the proof bar yet — {lessons.length} FX lesson{lessons.length === 1 ? "" : "s"} still gathering evidence. Lessons appear here when one proves itself.
          {retiredCount > 0 ? ` (${retiredCount} retired guard${retiredCount === 1 ? "" : "s"} on record.)` : ""}
        </div>
      )}
      {(promote.isError || retire.isError) && (
        <div className="text-[10px] text-red-300 mt-1">That didn't go through — the lesson may no longer be eligible. The list refreshes automatically.</div>
      )}
    </div>
  );
}

// Crypto shadow promotions (Nov 15, 2026): the crypto shadow lane's proven
// losing buckets (15+ shadow closes, median net worse than −1% over the
// rolling 60 days — the lane's own 'avoid' bar) can be promoted, one tap at
// a time, into guards on the LIVE DeFi hot wallet. Nothing auto-promotes;
// the server re-checks the evidence at tap time; retire any time.
type CryptoCandidateT = { strategy: string; dim: string; bucket: string; n: number; medianNet: number; winRate: number; verdict: string; alreadyGuarded: boolean };
type CryptoPromotionT = { id: string; strategy: string; dim: string; bucket: string; n: number; medianNet: number; winRate: number; promotedAt: string; active: boolean };
type CryptoBulkResultT = { promoted: CryptoPromotionT[]; skipped: Array<{ strategy: string; dim: string; bucket: string; reason: string }>; promotedCount: number; skippedCount: number };
export function CryptoShadowPromotionsPanel({ className = "" }: { className?: string }) {
  const qc = useQueryClient();
  const { data } = useQuery<{ candidates: CryptoCandidateT[]; promotions: CryptoPromotionT[] }>({
    queryKey: ["/api/engine/crypto-shadow-promotions"],
    refetchInterval: 60000,
  });
  const invalidate = () => qc.invalidateQueries({ queryKey: ["/api/engine/crypto-shadow-promotions"] });
  const promote = useMutation({
    mutationFn: async (c: CryptoCandidateT) => apiRequest("POST", "/api/engine/crypto-shadow-promotions", { strategy: c.strategy, dim: c.dim, bucket: c.bucket }),
    onSuccess: invalidate,
  });
  // Bulk tap (Nov 15, 2026): every current candidate in one action. The
  // server runs each through the same promote path (fresh re-check per
  // bucket) and reports promoted/skipped exactly — rendered verbatim
  // below, never summarized into a fake clean success.
  const [bulkResult, setBulkResult] = useState<CryptoBulkResultT | null>(null);
  const promoteAll = useMutation({
    mutationFn: async (): Promise<CryptoBulkResultT> => {
      const r = await apiRequest("POST", "/api/engine/crypto-shadow-promotions/promote-all", {});
      return r.json();
    },
    onSuccess: (d) => { setBulkResult(d); invalidate(); },
  });
  const retire = useMutation({
    mutationFn: async (id: string) => apiRequest("POST", "/api/engine/crypto-shadow-promotions/retire", { id }),
    onSuccess: invalidate,
  });
  const candidates = (data?.candidates || []).filter((c) => !c.alreadyGuarded);
  const active = (data?.promotions || []).filter((p) => p.active);
  const retiredCount = (data?.promotions || []).filter((p) => !p.active).length;
  if (!candidates.length && !active.length) return null;
  const label = (c: { strategy: string; dim: string; bucket: string }) => c.dim === "all" ? `${c.strategy} — the whole strategy` : `${c.strategy} · ${c.dim}: ${c.bucket}`;
  return (
    <div className={`rounded-md border border-white/10 bg-white/[0.03] p-2 overflow-hidden ${className}`}>
      <PanelHeader
        compact
        icon={<Ban className="w-3.5 h-3.5" />}
        tint="bg-amber-500/15 text-amber-300"
        title="Crypto shadow lessons → hot-wallet guards"
        subtitle="Setups your crypto shadow trading already proved losing (15+ shadow trades, median result worse than −1%) can become real guards on the live DeFi hot wallet."
        explainer={<InfoExplainer title="Crypto shadow lessons → hot-wallet guards" accent="border-l-amber-300/60">
          <p>Every crypto strategy also trades in <b>shadow mode</b> — virtual trades on the same DeFi tokens, scored net of costs. Grouped by strategy and situation (liquidity, market cap, token age, order flow and more), a group with 15 or more closed shadow trades and a median result worse than −1% is a proven loser — the shadow lane already refuses those trades itself.</p>
          <p>Promoting one makes it a <b>real guard</b>: the live DeFi hot wallet will skip matching entries before any swap is sized or signed. Promotion is always your tap — one at a time, or every current candidate at once with the "Make all into guards" button — and the server re-checks the evidence on every single one when you tap (a bucket that recovered is skipped, and the panel tells you). Paper trading is never blocked — it keeps gathering evidence. Retire a guard any time and matching entries flow again.</p>
          <p>Guards cover the DeFi hot wallet only — the shadow evidence comes from DeFi tokens, so it does not gate the perps, Hyperliquid or exchange-spot arms.</p>
        </InfoExplainer>}
      />
      {active.length > 0 && (
        <div className="space-y-1 mb-2">
          {active.map((p) => (
            <div key={p.id} className="text-[10px] flex flex-wrap items-center gap-x-2 gap-y-1 rounded bg-amber-500/10 border border-amber-400/20 px-2 py-1.5">
              <span className="min-w-0 break-words text-amber-200 font-semibold">GUARD: {label(p)}</span>
              <span className="text-gray-400 tabular-nums">{p.n} shadow trades · median {p.medianNet.toFixed(1)}% · {Math.round(p.winRate * 100)}% wins</span>
              <button
                className="ml-auto shrink-0 text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-gray-200 hover:bg-white/20 disabled:opacity-50"
                disabled={retire.isPending}
                onClick={() => { if (window.confirm(`Retire this guard? The hot wallet will stop blocking "${label(p)}" right away.`)) retire.mutate(p.id); }}
              >Retire</button>
            </div>
          ))}
        </div>
      )}
      {candidates.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-1.5">
          <button
            className="shrink-0 text-[10px] px-2.5 py-1 rounded-full bg-amber-500/40 text-amber-50 font-semibold hover:bg-amber-500/60 disabled:opacity-50"
            disabled={promoteAll.isPending || promote.isPending}
            onClick={() => { if (window.confirm(candidates.length === 1 ? `Make this proven loser into a guard?\n\nIt is re-checked by the server first. The live DeFi hot wallet will skip matching entries until you retire the guard. This changes live trading behavior.` : `Make ALL ${candidates.length} proven losers into guards?\n\nEvery one is re-checked by the server first — any that no longer qualify are skipped and reported to you here. The live DeFi hot wallet will skip matching entries until you retire each guard. This changes live trading behavior.`)) promoteAll.mutate(); }}
          >{candidates.length === 1 ? "Make this 1 into a guard" : `Make all ${candidates.length} into guards`}</button>
          <span className="text-[9px] text-gray-500">One tap for the whole list — same per-bucket server re-check as one-by-one. DeFi hot wallet only.</span>
        </div>
      )}
      {candidates.length > 0 ? (
        <div className="space-y-1">
          {candidates.map((c) => (
            <div key={`${c.strategy}:${c.dim}:${c.bucket}`} className="text-[10px] flex flex-wrap items-center gap-x-2 gap-y-1 rounded bg-black/20 px-2 py-1.5">
              <span className="min-w-0 flex-1 break-words text-gray-300">
                <b className="text-gray-100">{label(c)}</b> — {c.n} shadow trades, median {c.medianNet.toFixed(1)}% net, {Math.round(c.winRate * 100)}% wins (rolling 60 days).
              </span>
              <button
                className="ml-auto shrink-0 text-[10px] px-2 py-0.5 rounded-full bg-amber-500/30 text-amber-100 hover:bg-amber-500/50 disabled:opacity-50"
                disabled={promote.isPending}
                onClick={() => { if (window.confirm(`Make this a real guard?\n\n${label(c)} lost a median ${c.medianNet.toFixed(1)}% across ${c.n} shadow trades.\n\nThe live DeFi hot wallet will skip matching entries until you retire the guard. This changes live trading behavior.`)) promote.mutate(c); }}
              >Make it a guard</button>
            </div>
          ))}
        </div>
      ) : (
        <div className="text-[10px] text-gray-500">
          No new shadow bucket has cleared the bar right now.{retiredCount > 0 ? ` (${retiredCount} retired guard${retiredCount === 1 ? "" : "s"} on record.)` : ""}
        </div>
      )}
      {bulkResult && (
        <div className="text-[10px] mt-1.5 rounded bg-white/[0.04] border border-white/10 px-2 py-1.5 space-y-0.5">
          <div className="text-gray-100 font-semibold">Bulk result: {bulkResult.promotedCount} guard{bulkResult.promotedCount === 1 ? "" : "s"} made{bulkResult.skippedCount > 0 ? ` · ${bulkResult.skippedCount} skipped` : ""}</div>
          {bulkResult.promoted.map((p) => (
            <div key={p.id} className="text-gray-400 break-words">✓ Guard made: {label(p)}</div>
          ))}
          {bulkResult.skipped.map((s) => (
            <div key={`${s.strategy}:${s.dim}:${s.bucket}`} className="text-gray-500 break-words">Skipped: {label(s)} — {stripProcTags(s.reason)}</div>
          ))}
        </div>
      )}
      {(promote.isError || retire.isError) && (
        <div className="text-[10px] text-red-300 mt-1">That didn't go through — the bucket may no longer qualify. The list refreshes automatically.</div>
      )}
      {promoteAll.isError && (
        <div className="text-[10px] text-red-300 mt-1">Bulk promotion didn't go through — nothing was promoted in that tap. The list refreshes automatically.</div>
      )}
    </div>
  );
}

// Crypto shadow AI judge (Nov 22, 2026): every shadow entry that gets
// recorded is also scored by the crypto AI confirmation — the same second
// opinion the live engine uses — and the verdict is stamped on the trade.
// The judge NEVER blocks, skips or sizes an entry; this panel is the
// scoreboard that shows whether the trades it confirmed actually did
// better than the ones it didn't. Longs and hypothetical shorts (Base
// spot can't short) are always shown apart. Data rides the promotions
// panel payload (aiJudge), rolling 60 days.
type AiJudgeStatT = { side: "long" | "short"; verdict: "confirmed" | "not_confirmed" | "no_verdict"; n: number; winRate: number; medianNet: number; avgR: number | null };
const JUDGE_VERDICT_LABEL: Record<AiJudgeStatT["verdict"], string> = {
  confirmed: "AI confirmed",
  not_confirmed: "AI didn't confirm",
  no_verdict: "No verdict (AI unavailable)",
};
export function CryptoShadowAiJudgePanel({ className = "" }: { className?: string }) {
  const { data } = useQuery<{ aiJudge?: AiJudgeStatT[] }>({
    queryKey: ["/api/engine/crypto-shadow-promotions"],
    refetchInterval: 60000,
  });
  // Counts can arrive as strings from the API — coerce before summing,
  // and only rows with actual scored trades count: the "collecting
  // evidence" line must never sit next to real rows (fix pack UX).
  const stats = (data?.aiJudge || []).filter((s) => (Number(s.n) || 0) > 0);
  const total = stats.reduce((a, s) => a + (Number(s.n) || 0), 0);
  return (
    <div className={`rounded-md border border-white/10 bg-white/[0.03] p-2 overflow-hidden ${className}`}>
      <PanelHeader
        compact
        icon={<Brain className="w-3.5 h-3.5" />}
        tint="bg-sky-500/15 text-sky-300"
        title="Crypto shadow AI judge — scoreboard"
        subtitle="Every recorded shadow entry is scored by the AI second opinion. This is the record of whether its picks actually did better."
        explainer={<InfoExplainer title="Crypto shadow AI judge" accent="border-l-sky-300/60">
          <p>When a crypto shadow trade is recorded, the <b>AI confirmation</b> — the same crypto-native second opinion the live engine asks — also scores the setup, and its verdict (confirmed / didn't confirm / no verdict when the AI was unavailable) is stamped on the trade.</p>
          <p><b>The judge never blocks an entry.</b> Every trade on this scoreboard was recorded regardless of its verdict — the point is evidence: if the trades the AI confirmed keep beating the ones it didn't, that is the case for letting it gate entries later. Until the numbers say so, it only watches.</p>
          <p>Longs and hypothetical shorts are scored apart — Base spot can't short, so short rows are paper evidence only. Rolling 60 days, net of costs, the lane's own conventions.</p>
        </InfoExplainer>}
      />
      {total === 0 ? (
        <div className="text-[10px] text-gray-500">
          The judge is collecting evidence — no scored shadow trades have closed yet. Verdicts are stamped as new shadow entries open, and land here once those trades close.
        </div>
      ) : (
        <div className="space-y-1">
          {stats.map((s) => (
            <div key={`${s.side}:${s.verdict}`} className="text-[10px] flex flex-wrap items-center gap-x-2 gap-y-1 rounded bg-black/20 px-2 py-1.5">
              <span className="min-w-0 flex-1 break-words text-gray-300">
                <b className="text-gray-100">{s.side === "long" ? "Longs" : "Hypothetical shorts"} · {JUDGE_VERDICT_LABEL[s.verdict]}</b>
                {" "}— {s.n} closed shadow trade{s.n === 1 ? "" : "s"}, median {s.medianNet >= 0 ? "+" : ""}{s.medianNet.toFixed(2)}% net, {Math.round(s.winRate * 100)}% wins{s.avgR != null ? `, avg ${s.avgR >= 0 ? "+" : ""}${s.avgR.toFixed(2)}R` : ""}
              </span>
            </div>
          ))}
          <div className="text-[9px] text-gray-500 pt-0.5">The judge scores entries — it does not block them. Every trade above was recorded whatever its verdict said.</div>
        </div>
      )}
    </div>
  );
}

// Crypto shadow AI watch plans (Nov 24, 2026): a deep AI study writes a
// watch plan for a symbol + strategy — the pattern it is waiting for and
// the exact hourly candle that confirms it. Watching is free; a shadow
// entry now opens only when the strategy's own signal fires AND its
// plan's trigger has formed. Signals without a triggered plan are
// skipped on purpose. Data rides the promotions panel payload
// (aiWatchPlans), counters for today (UTC).
type CryptoWatchPlansT = { enabled: boolean; activePlans: number; created: number; triggered: number; expired: number; invalidated: number; structureBreaks: number; deepCalls: number; planSkips: number; fallbacks: number; entriesViaPlan: number };
export function CryptoWatchPlansPanel({ className = "" }: { className?: string }) {
  const { data } = useQuery<{ aiWatchPlans?: CryptoWatchPlansT }>({
    queryKey: ["/api/engine/crypto-shadow-promotions"],
    refetchInterval: 60000,
  });
  const wp = data?.aiWatchPlans;
  if (!wp) return null;
  return (
    <div className={`rounded-md border border-white/10 bg-white/[0.03] p-2 overflow-hidden ${className}`}>
      <PanelHeader
        compact
        icon={<Brain className="w-3.5 h-3.5" />}
        tint="bg-violet-500/15 text-violet-300"
        title="Crypto shadow AI watch plans"
        subtitle={wp.enabled ? "Entries now wait for an AI plan trigger — the strategy's signal alone no longer opens a shadow trade." : "Switched off — entries open on the mechanical signals alone, exactly as before."}
        explainer={<InfoExplainer title="Crypto shadow AI watch plans" accent="border-l-violet-300/60">
          <p>When a strategy flags a pair and passes every existing gate, one <b>deep AI study</b> — weighing this lane's own record for the pair and the strategy — writes a <b>watch plan</b>: the pattern worth waiting for, the exact hourly candle that confirms it, and the price that proves the idea wrong.</p>
          <p><b>Watching is free.</b> The engine checks the plan against hourly candles it already has — no AI calls while it waits. A shadow entry opens only when the strategy's own signal fires <b>and</b> its plan's trigger has formed. Signals without a triggered plan are skipped on purpose, and a fresh study is only bought when a plan expires, breaks, or a new candidate passes the gates.</p>
          <p>If the plan layer ever fails, entries fall back to the mechanical behavior rather than stopping — the fallback count below shows if that has happened today.</p>
        </InfoExplainer>}
      />
      {wp.enabled ? (
        <div className="text-[10px] leading-snug tabular-nums text-gray-400">
          <span className="font-semibold text-gray-200">{wp.activePlans} plans live</span>
          {" · "}{wp.entriesViaPlan} entries via plan today
          {" · "}{wp.planSkips} signals skipped (no trigger)
          {" · "}{wp.deepCalls} studies bought
          {" · "}{wp.created} plans created
          {" · "}{wp.triggered} triggered
          {" · "}{wp.expired} expired
          {" · "}{wp.invalidated} invalidated
          {wp.fallbacks > 0 ? <>{" · "}{wp.fallbacks} plan failures fell back to mechanical entries</> : null}
        </div>
      ) : (
        <div className="text-[10px] text-gray-500">Watch plans are off right now, so entries open on the mechanical signals alone, exactly as before. The lane's own gates and the AI judge still work as usual.</div>
      )}
    </div>
  );
}

// Crypto go-live toggles (Nov 15, 2026): each crypto strategy practices in
// shadow mode; when its record clears the proof bar, its toggle here flips
// it live on the DeFi hot wallet — instantly, no deploy. The server
// re-verifies the bar at flip time and refuses with the missing pieces;
// the bar progress under each toggle shows exactly where it stands.
type CryptoBarT = { trades: number; meanNetPct: number | null; avgR: number | null; winRate: number | null; maxDrawdownPct: number; losingWeek: boolean; meetsBar: boolean; missing: string[] };
type CryptoToggleStrategyT = { strategy: string; on: boolean; updatedAt: string | null; bar: CryptoBarT };
const CRYPTO_STRATEGY_LABEL: Record<string, string> = {
  trend_following: "Trend following", momentum: "Momentum", order_flow: "Order flow",
  volume_profile: "Volume profile", breakout: "Breakout", structure: "Structure",
  divergence: "Divergence", composite_autonomous: "Composite — strategies agree",
};
export function CryptoLiveTogglesPanel({ className = "" }: { className?: string }) {
  const qc = useQueryClient();
  const { data } = useQuery<{ enabled: boolean; strategies: CryptoToggleStrategyT[] }>({
    queryKey: ["/api/engine/crypto-live-toggles"],
    refetchInterval: 60000,
  });
  const [flipError, setFlipError] = useState<{ strategy: string; message: string } | null>(null);
  const flip = useMutation({
    mutationFn: async (v: { strategy: string; on: boolean }) => apiRequest("POST", "/api/engine/crypto-live-toggles", v),
    onSuccess: () => { setFlipError(null); qc.invalidateQueries({ queryKey: ["/api/engine/crypto-live-toggles"] }); },
    onError: (err: any, v) => {
      // apiRequest throws "422: {json}" — surface the server's own words,
      // which name the missing bar pieces.
      let message = "That flip didn't go through. The list refreshes automatically.";
      try {
        const body = JSON.parse(String(err?.message ?? "").replace(/^\d+: /, ""));
        if (body?.error) message = body.error;
      } catch { /* keep the generic line */ }
      setFlipError({ strategy: v.strategy, message });
      qc.invalidateQueries({ queryKey: ["/api/engine/crypto-live-toggles"] });
    },
  });
  const barItems = (bar: CryptoBarT): ShadowBarItem[] => [
    { label: "Trades", display: `${bar.trades}/50`, met: bar.trades >= 50 },
    { label: "Avg net", display: bar.meanNetPct == null ? "—" : `${bar.meanNetPct >= 0 ? "+" : ""}${bar.meanNetPct.toFixed(2)}%`, met: bar.meanNetPct != null && bar.meanNetPct > 0 },
    { label: "Win rate", display: bar.winRate == null ? "—" : `${Math.round(bar.winRate * 100)}%`, met: bar.winRate != null && bar.winRate >= 0.4 },
    { label: "Last 2 weeks", display: bar.losingWeek ? "a losing week" : "no losing week", met: !bar.losingWeek },
    { label: "Drawdown", display: `${bar.maxDrawdownPct.toFixed(1)}%`, met: bar.maxDrawdownPct <= 10 },
  ];
  return (
    <div className={`rounded-md border border-white/10 bg-white/[0.03] p-2 overflow-hidden ${className}`} data-testid="crypto-live-toggles-panel">
      <PanelHeader
        compact
        icon={<Power className="w-3.5 h-3.5" />}
        tint="bg-emerald-500/15 text-emerald-300"
        title="Crypto strategies — go live"
        subtitle="Every strategy practices in shadow mode first. When one clears the proof bar, flip its toggle and it trades real money on the DeFi hot wallet — right away, no update needed. A strategy trades live on the hot wallet ONLY while its toggle is on."
        explainer={<InfoExplainer title="Crypto strategies — go live" accent="border-l-emerald-300/60">
          <p>Each crypto strategy also runs in <b>shadow mode</b>: virtual trades on the same DeFi tokens, scored net of costs. That record is the proof. The <b>go-live bar</b>: 50 or more closed shadow trades in the last 90 days, a positive average result, at least 40% wins, no losing week in the last two weeks, and a worst dip (drawdown) of 10% or less.</p>
          <p>Flipping a toggle on is instant — and the server <b>re-checks the record at the moment you tap</b>. If the bar isn't met, the flip is refused and the missing pieces are listed under the toggle (they're already shown as ✗ marks). Flipping off is instant and unconditional.</p>
          <p><b>What changed:</b> before these toggles, the hot wallet traded every strategy the engine picked. Now a strategy needs its toggle on. The shadow lesson gates and any promoted guards above still apply to a live strategy — the toggle makes it eligible, it doesn't exempt it.</p>
          <p><b>Scope:</b> the DeFi hot wallet only — that's the arm the shadow record comes from. The perps, Hyperliquid and exchange-spot arms are not covered by these toggles. Paper trading is never blocked; it keeps building the record.</p>
        </InfoExplainer>}
      />
      {!data ? (
        <p className="text-[11px] text-gray-500 py-2">Reading the shadow records…</p>
      ) : (
        <>
          {!data.enabled && (
            <div className="text-[10px] text-amber-300 rounded bg-amber-500/10 border border-amber-400/20 px-2 py-1.5 mb-1.5 break-words">
              Go-live toggles are switched off right now (kill switch CRYPTO_LIVE_TOGGLE=off). The toggles below are disabled and the DeFi hot wallet is running on its existing engine switches, as it did before.
            </div>
          )}
          <div className="space-y-1">
            {data.strategies.map((s) => (
              <div key={s.strategy}>
                <ShadowLiveToggleRow
                  name={CRYPTO_STRATEGY_LABEL[s.strategy] || s.strategy}
                  nameDetail={s.strategy}
                  on={s.on}
                  onText="LIVE"
                  offText="SHADOW ONLY"
                  disabled={!data.enabled}
                  flipping={flip.isPending && flip.variables?.strategy === s.strategy}
                  barItems={barItems(s.bar)}
                  note={s.on
                    ? `Live on the DeFi hot wallet${s.updatedAt ? ` since ${new Date(s.updatedAt).toLocaleDateString()}` : ""}. Lesson gates and promoted guards still apply.`
                    : s.bar.meetsBar
                      ? "Cleared the proof bar — flip it on to trade it live."
                      : `Still proving itself: ${s.bar.missing.join(" · ")}.`}
                  onFlip={(next) => {
                    if (next) {
                      const msg = `Turn ${CRYPTO_STRATEGY_LABEL[s.strategy] || s.strategy} LIVE on the DeFi hot wallet?\n\nIt cleared the proof bar: ${s.bar.trades} shadow trades, average net ${s.bar.meanNetPct != null ? `${s.bar.meanNetPct >= 0 ? "+" : ""}${s.bar.meanNetPct.toFixed(2)}%` : "—"}, ${s.bar.winRate != null ? Math.round(s.bar.winRate * 100) : "—"}% wins, drawdown ${s.bar.maxDrawdownPct.toFixed(1)}%.\n\nIts signals will trade REAL money on the hot wallet (long-only swaps, your usual size and safety gates). The server re-checks the bar when you tap. Flip it off here any time to stop.`;
                      if (!window.confirm(msg)) return;
                    }
                    flip.mutate({ strategy: s.strategy, on: next });
                  }}
                />
                {flipError?.strategy === s.strategy && (
                  <div className="text-[10px] text-red-300 mt-1 break-words">{flipError.message}</div>
                )}
              </div>
            ))}
          </div>
          <div className="text-[9px] text-gray-600 mt-1.5 break-words">
            Bar, per strategy over the last 90 days of shadow trading: 50+ closed trades · average net above 0% · 40%+ wins · no losing week in the last two · drawdown ≤ 10%. Records keep updating, so a strategy that clears the bar today shows it here within the hour.
          </div>
        </>
      )}
    </div>
  );
}

// Practice cost check (Nov 8, 2026): what practice trades actually get
// charged vs what the cost model assumes — the evidence base for tuning
// the model. Live fills carry their costs inside execution prices (no
// stored fee series), so this reports the practice side exactly and says
// so.
export function PracticeCostPanel({ className = "" }: { className?: string }) {
  const { data } = useQuery<{ days: number; constants: { cryptoFeeBps: number; cryptoFeeDeepBps: number; cryptoFloorMult: number; solSlippagePct: number; solFeePumpfunPct: number; solFeeDefaultPct: number; solImpactFallbackPct: number }; cryptoPaper: { n: number; avg_bps: number | null; median_bps: number | null; avg_cost_usd: number | null; avg_cost_pct: number | null; avg_drag_pct: number | null; flipped: number } | null; bands: Array<{ band: string; n: number; avg_bps: number | null; avg_drag_pct: number | null }> }>({
    queryKey: ["/api/engine/guard-events?view=costs&days=90"],
    refetchInterval: 60000,
  });
  if (!data) return null;
  const cp = data.cryptoPaper;
  const c = data.constants;
  const pct = (v: number | null | undefined, dp = 2) => v == null ? "—" : `${(v * 100).toFixed(dp)}%`;
  return (
    <div className={`rounded-md border border-white/10 bg-white/[0.03] p-2 overflow-hidden ${className}`}>
      <PanelHeader
        compact
        icon={<Receipt className="w-3.5 h-3.5" />}
        tint="bg-emerald-500/15 text-emerald-300"
        title="Practice cost check"
        subtitle={`Last ${data.days} days · crypto paper trades.`}
        explainer={<InfoExplainer title="Practice cost check" accent="border-l-emerald-300/60">
          <p>Practice trades are charged simulated fees and slippage so their results stay honest. This panel measures what those charges actually were: the average charge in basis points (100 bps = 1%), what a typical trade paid, and how much return the costs ate.</p>
          <p><b>Flipped trades</b> are the warning sign — trades that would have won before costs but lost after. A lot of flips in thin pools usually means the cost model is doing its job of warning you off bad fills, not that it is too harsh.</p>
          <p>Live fills carry their costs inside the execution price, so there is no separate live cost series to compare against — this panel is the practice side, measured exactly.</p>
        </InfoExplainer>}
      />
      {cp && cp.n > 0 ? (
        <>
          <div className="text-[10px] text-gray-300 rounded bg-black/20 px-2 py-1.5 mb-1 tabular-nums break-words">
            {cp.n} closed practice trades · average charge <span className="text-gray-100 font-semibold">{cp.avg_bps != null ? `${Math.round(cp.avg_bps)} bps` : "—"}</span>
            {cp.median_bps != null ? <span className="text-gray-500"> (typical {Math.round(cp.median_bps)} bps)</span> : null}
            {cp.avg_cost_pct != null ? <span> · {pct(cp.avg_cost_pct)} of the trade size</span> : null}
            {cp.avg_drag_pct != null ? <span> · costs ate <span className="text-amber-300">{cp.avg_drag_pct.toFixed(2)}%</span> of return on average</span> : null}
            {cp.flipped > 0 ? <span> · <span className="text-red-300">{cp.flipped} trade{cp.flipped === 1 ? "" : "s"} would have won before costs</span></span> : null}
          </div>
          <div className="space-y-0.5">
            {data.bands.map((b) => (
              <div key={b.band} className="text-[10px] flex flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded bg-black/20 px-2 py-1 tabular-nums">
                <span className="min-w-0 break-words text-gray-400">Pool {b.band}</span>
                <span className="ml-auto text-gray-500">{b.n} trades</span>
                <span className="text-gray-300">{b.avg_bps != null ? `${Math.round(b.avg_bps)} bps avg` : "—"}</span>
                {b.avg_drag_pct != null ? <span className="text-gray-500">drag {b.avg_drag_pct.toFixed(2)}%</span> : null}
              </div>
            ))}
          </div>
        </>
      ) : (
        <div className="text-[10px] text-gray-500">No closed crypto practice trades in the last {data.days} days yet — the check fills in as practice trades close.</div>
      )}
      <div className="text-[9px] text-gray-600 mt-1.5 break-words">
        The model assumes: crypto fee {c.cryptoFeeBps} bps ({c.cryptoFeeDeepBps} bps in deep pools), cost floor ×{c.cryptoFloorMult}; Sol slippage {c.solSlippagePct}%/side, pump.fun fee {c.solFeePumpfunPct}%, other DEX fees {c.solFeeDefaultPct}%, thin-pool impact fallback {c.solImpactFallbackPct}%. Real fills carry costs inside their execution prices, so there is no stored "real cost" series to compare against — this panel is the practice side, measured exactly.
      </div>
    </div>
  );
}

type TrailGroupT = { key: string; trades: number; winRate: number | null; avgFinal: number | null; avgPeak: number | null; avgGiveback: number | null; trailExitShare: number | null; verdict: string | null };

// Plain-words takeaway for a trail-study block, derived ONLY from the same
// group numbers rendered below it: among groups with a verdict-grade sample
// (8+ trades, the study's own bar), the one whose winners gave back the
// least is where the trail fits best; the one that gave back the most is
// the round-trip problem. Returns null when there isn't enough scored data
// to say either honestly — the block then shows nothing extra.
function trailTakeaway(groups: TrailGroupT[], unit: string): string | null {
  const scored = groups.filter((g) => g.trades >= 8 && g.avgGiveback != null);
  if (scored.length < 2) return null;
  const sorted = [...scored].sort((a, b) => (a.avgGiveback as number) - (b.avgGiveback as number));
  const best = sorted[0];
  const worst = sorted[sorted.length - 1];
  if (best.key === worst.key || best.avgGiveback === worst.avgGiveback) return null;
  return `Trails fit best: ${best.key} (winners gave back only ${best.avgGiveback}${unit} on average). Biggest giveback: ${worst.key} (${worst.avgGiveback}${unit} handed back on average).`;
}

function TrailGroupRows({ groups, unit }: { groups: TrailGroupT[]; unit: string }) {
  if (!groups.length) return null;
  return (
    <div className="space-y-0.5">
      {groups.map((g) => (
        <div key={g.key} className="rounded bg-black/20 px-2 py-1.5">
          <div className="text-[10px] flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-gray-200 font-medium">{g.key}</span>
            <span className="shrink-0 text-gray-500 tabular-nums">{g.trades} trades</span>
          </div>
          <div className="text-[10px] flex flex-wrap gap-x-2.5 gap-y-0.5 mt-0.5 tabular-nums">
            <span className="text-gray-300">{g.avgFinal != null ? `${g.avgFinal > 0 ? "+" : ""}${g.avgFinal}${unit} avg close` : "—"}</span>
            {g.avgPeak != null ? <span className="text-gray-500">peak {g.avgPeak}{unit}</span> : null}
            {g.avgGiveback != null ? <span className="text-amber-300/90">gave back {g.avgGiveback}{unit}</span> : null}
            {g.trailExitShare != null ? <span className="text-gray-500">{Math.round(g.trailExitShare * 100)}% trail exits</span> : null}
          </div>
          {g.verdict ? <div className="text-[9px] text-sky-300/80 mt-0.5 break-words">{g.verdict}</div> : null}
        </div>
      ))}
    </div>
  );
}

export function TrailStudyPanel({ className = "", lane }: { className?: string; lane?: "crypto" | "sol" }) {
  const { data } = useQuery<{
    days: number;
    crypto: { settings: { method: string; activationR: number; fixedR: number; stepR: number; profitLockPct: number; sarInitialAf: number; sarMaxAf: number; breakevenBufferR: number } | null; overall: TrailGroupT | null; byStrategy: TrailGroupT[]; bySymbol: TrailGroupT[]; note: string };
    sol: { settings: { learnedRulesOn: boolean; breakevenAtPct: number; partialAtPct: number; partialFraction: number; trailDistPct: number; stagedTrail: string }; overall: TrailGroupT | null; byStrategy: TrailGroupT[]; bySymbol: TrailGroupT[]; note: string };
  }>({
    queryKey: [`/api/engine/guard-events?view=trails&days=90${lane ? `&lane=${lane}` : ""}`],
    refetchInterval: 60000,
  });
  if (!data) return null;
  const cs = data.crypto.settings;
  const ss = data.sol.settings;
  return (
    <div className={`rounded-md border border-white/10 bg-white/[0.03] p-2 overflow-hidden ${className}`}>
      <PanelHeader
        compact
        icon={<Route className="w-3.5 h-3.5" />}
        tint="bg-sky-500/15 text-sky-300"
        title={`Trail study — ${laneLabel(lane)} only`}
        subtitle={`Which trailing-stop style fits which pair and strategy, measured by how much of a winner's peak was given back before it closed. Last ${data.days} days.`}
        explainer={<InfoExplainer title="Trail study & trail guards">
          <p>A trailing stop follows a winning trade's peak and locks in a floor behind it. The key number in this study is <b>giveback</b>: how much of the peak gain a trade handed back before it closed. Small giveback with frequent trail exits means the trail fits; large giveback means winners are round-tripping.</p>
          <p>Crypto is measured in <b>R</b> (multiples of the trade's planned risk) on live trades; Sol is measured in <b>%</b> on paper and shadow trades. Results are grouped by strategy and by pair/token so you can see which trail fits where.</p>
          <p>Groups with a proven pattern can become <b>trail guards</b> below: <b>Tighten</b> for groups that give back too much, <b>Lock profile in</b> for groups where trailing provably works. Guards change exit management only — never entries or sizing — and can be retired anytime.</p>
        </InfoExplainer>}
      />

      {lane !== "sol" ? (<>
      <div className="text-[10px] font-semibold text-gray-300 mt-1 mb-1 break-words">Crypto engine {cs ? <span className="text-gray-500 font-normal">— your trail now: {cs.method}, arms at {cs.activationR}R, fixed {cs.fixedR}R / step {cs.stepR}R / locks {cs.profitLockPct}%</span> : <span className="text-gray-500 font-normal">— no saved trail settings</span>}</div>
      {data.crypto.overall ? (
        <>
          {(() => { const t = trailTakeaway([...data.crypto.byStrategy, ...data.crypto.bySymbol], "R"); return t ? <div className="text-[10px] text-gray-300 rounded bg-sky-500/5 border border-sky-500/15 px-2 py-1 mb-1.5 break-words">{t}</div> : null; })()}
          <div className="text-[10px] text-gray-400 mb-1">By strategy</div>
          <TrailGroupRows groups={data.crypto.byStrategy} unit="R" />
          <div className="text-[10px] text-gray-400 mt-1.5 mb-1">By pair</div>
          <TrailGroupRows groups={data.crypto.bySymbol} unit="R" />
        </>
      ) : (
        <div className="text-[10px] text-gray-500">No closed live crypto trades in the last {data.days} days yet — the study fills in as trades close.</div>
      )}
      <div className="text-[9px] text-gray-600 mt-1">{data.crypto.note}</div>
      </>) : null}

      {lane !== "crypto" ? (<>
      <div className="text-[10px] font-semibold text-gray-300 mt-2.5 mb-1 break-words">Sol engine <span className="text-gray-500 font-normal">— learned rules {ss.learnedRulesOn ? "on" : "off"}: breakeven at +{ss.breakevenAtPct}%, half off at +{ss.partialAtPct}%, trail {ss.trailDistPct}% under the peak. {ss.stagedTrail}</span></div>
      {data.sol.overall ? (
        <>
          {(() => { const t = trailTakeaway([...data.sol.byStrategy, ...data.sol.bySymbol], "%"); return t ? <div className="text-[10px] text-gray-300 rounded bg-sky-500/5 border border-sky-500/15 px-2 py-1 mb-1.5 break-words">{t}</div> : null; })()}
          <div className="text-[10px] text-gray-400 mb-1">By strategy</div>
          <TrailGroupRows groups={data.sol.byStrategy} unit="%" />
          <div className="text-[10px] text-gray-400 mt-1.5 mb-1">By token</div>
          <TrailGroupRows groups={data.sol.bySymbol} unit="%" />
        </>
      ) : (
        <div className="text-[10px] text-gray-500">No closed Sol paper/shadow trades in the last {data.days} days yet.</div>
      )}
      <div className="text-[9px] text-gray-600 mt-1">{data.sol.note}</div>
      </>) : null}
      <TrailGuardsSection lane={lane} />
      <TrailBrainSection lane={lane} />
    </div>
  );
}

type TrailBrainGroupT = {
  key: string; engine: "crypto" | "fx" | "sol" | "kalshi"; strategy: string; condition: string; unit: "R" | "pct";
  params: { activation: number; trailDist: number; giveBackCap: number; lockSteps: Array<{ atPeak: number; lock: number }> };
  paramsSummary: string; version: number; status: "active" | "dormant";
  evidence: { brainTrades: number; brainAvgFinal: number | null; brainAvgGiveback: number | null; baseTrades: number; baseAvgFinal: number | null; baseAvgGiveback: number | null; updatedAt: string } | null;
  lastAdjustment: { at: string; action: string; reason: string } | null;
};
type TrailBrainEngineT = { engine: "crypto" | "fx" | "sol" | "kalshi"; envOn: boolean; userOn: boolean; on: boolean };
type TrailBrainDecisionT = { at: string; engine: string; groupKey: string; version: number; text: string };

// Trail Brain (Nov 16, 2026): the shared learning layer over every
// engine's exits. Parameters per group (engine × strategy × pair) are
// learned from the closes the brain itself governed, re-scored every
// 30 minutes, and applied on the next tick. This section is the
// owner's window + off switches: what each group has learned, the
// evidence behind it, and the brain's recent decisions in plain words.
// It never promises profit — it shows settings and measured give-back.
function TrailBrainSection({ lane }: { lane?: GuardLane }) {
  const qc = useQueryClient();
  const { data } = useQuery<{ engines: TrailBrainEngineT[]; groups: TrailBrainGroupT[]; decisions: TrailBrainDecisionT[] }>({
    queryKey: ["/api/engine/trail-brain"],
    refetchInterval: 60000,
  });
  const engineToggle = useMutation({
    mutationFn: (v: { engine: string; on: boolean }) => apiRequest("POST", "/api/engine/trail-brain/engine", v),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["/api/engine/trail-brain"] }); },
  });
  const resetGroup = useMutation({
    mutationFn: (groupKey: string) => apiRequest("POST", "/api/engine/trail-brain/reset", { groupKey }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["/api/engine/trail-brain"] }); },
  });
  if (!data) return null;
  const engName = (e: string) => (e === "crypto" ? "Crypto" : e === "fx" ? "FX" : e === "sol" ? "Sol" : "Kalshi perps");
  const unit = (u: "R" | "pct") => (u === "R" ? "R" : "%");
  const fmtN = (v: number | null | undefined, u: "R" | "pct") => (v == null ? "—" : `${v > 0 ? "+" : ""}${v}${unit(u)}`);
  // Most groups sit on the same (default) trail settings — print that config
  // ONCE as a shared block; a group's row repeats it only where it differs.
  const brainEngine = lane === "kalshi_perp" ? "kalshi" : lane;
  const brainEngines = data.engines.filter((e) => !brainEngine || e.engine === brainEngine);
  const brainGroups = data.groups.filter((g) => !brainEngine || g.engine === brainEngine);
  const brainDecisions = data.decisions.filter((d) => !brainEngine || d.engine === brainEngine);
  const sharedBrain = sharedSummaryOf(brainGroups.map((g) => g.paramsSummary));
  return (
    <div className="mt-2.5 border-t border-white/10 pt-2">
      <div className="flex items-start gap-2 mb-1">
        <div className="rounded bg-violet-500/15 text-violet-300 p-1 shrink-0"><Brain className="w-3.5 h-3.5" /></div>
        <div className="min-w-0 flex-1">
          <div className="text-[10px] font-semibold text-gray-200">Trail Brain — {laneLabel(lane)} exits only</div>
          <div className="text-[9px] text-gray-500 break-words">Learns each group's best trailing-stop settings from the closes it governed, re-scores every 30 minutes, and applies them on the next trade tick. Exit-only: it never opens a trade, never changes a size, and never moves a stop wider than the trade's original stop. Where a trail guard above governs a group, the guard wins and the brain only watches.</div>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 mb-1.5">
        {brainEngines.map((e) => (
          <button
            key={e.engine}
            disabled={!e.envOn || engineToggle.isPending}
            onClick={() => engineToggle.mutate({ engine: e.engine, on: !e.userOn })}
            className={`text-[10px] rounded px-2 py-1 border ${e.on ? "bg-violet-500/15 border-violet-500/30 text-violet-200" : "bg-black/20 border-white/10 text-gray-400"} disabled:opacity-50`}
          >
            {engName(e.engine)}: {!e.envOn ? "off (server switch)" : e.userOn ? "on" : "off"}
          </button>
        ))}
      </div>

      {sharedBrain ? (
        <div className="text-[10px] text-gray-400 rounded bg-black/20 px-2 py-1.5 mb-1 break-words">
          Standard trail settings for {sharedBrain.count} of {brainGroups.length} groups: <span className="text-gray-200">{sharedBrain.text}</span>
          <span className="text-gray-500"> — a group below repeats its settings only where they differ from this.</span>
        </div>
      ) : null}
      {brainGroups.length ? (
        <div className="space-y-0.5">
          {brainGroups.map((g) => (
            <div key={g.key} className="rounded bg-black/20 px-2 py-1.5">
              <div className="text-[10px] flex items-baseline gap-2">
                <span className="min-w-0 flex-1 truncate text-gray-200 font-medium">{engName(g.engine)} · {g.strategy}{g.condition !== "all" ? ` · ${g.condition}` : ""}</span>
                <span className="shrink-0 text-gray-500 tabular-nums">v{g.version}</span>
                {g.status === "dormant" ? <span className="shrink-0 text-amber-300">stood down</span> : null}
              </div>
              {(!sharedBrain || g.paramsSummary !== sharedBrain.text) ? <div className="text-[10px] text-gray-300 mt-0.5 break-words">{g.paramsSummary}</div> : null}
              {g.evidence ? (
                <div className="text-[10px] flex flex-wrap gap-x-2.5 gap-y-0.5 mt-0.5 tabular-nums">
                  <span className="text-gray-400">{g.evidence.brainTrades} brain-guided closes</span>
                  <span className="text-gray-300">close {fmtN(g.evidence.brainAvgFinal, g.unit)}</span>
                  {g.evidence.brainAvgGiveback != null ? <span className="text-amber-300/90">gave back {g.evidence.brainAvgGiveback}{unit(g.unit)}</span> : null}
                  {g.evidence.baseAvgGiveback != null ? <span className="text-gray-500">vs {g.evidence.baseAvgGiveback}{unit(g.unit)} without the brain ({g.evidence.baseTrades} closes)</span> : null}
                </div>
              ) : (
                <div className="text-[10px] text-gray-500 mt-0.5">No brain-guided closes yet — learning starts with the first ones.</div>
              )}
              {g.lastAdjustment ? <div className="text-[9px] text-sky-300/80 mt-0.5 break-words">Last change: {g.lastAdjustment.reason}</div> : null}
              {g.status === "dormant" ? (
                <button
                  disabled={resetGroup.isPending}
                  onClick={() => { if (window.confirm("Reset this group? The brain restarts it at the standard settings and learns again from new closes.")) resetGroup.mutate(g.key); }}
                  className="text-[10px] rounded px-2 py-0.5 mt-1 border border-white/15 text-gray-300 disabled:opacity-50"
                >
                  Reset this group
                </button>
              ) : null}
            </div>
          ))}
        </div>
      ) : (
        <div className="text-[10px] text-gray-500">No groups yet — a group appears the first time the brain evaluates a position for it, and its settings start at the standard trail.</div>
      )}

      {brainDecisions.length ? (
        <div className="mt-1.5">
          <div className="text-[10px] text-gray-400 mb-1">Recent decisions</div>
          <div className="space-y-0.5">
            {brainDecisions.slice(0, 8).map((d, i) => (
              <div key={i} className="text-[10px] text-gray-400 rounded bg-black/20 px-2 py-1 break-words">
                <span className="text-gray-500">{new Date(d.at).toLocaleString()} · </span>{d.text}
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

type TrailCandidateT = { engine: "crypto" | "sol"; dimension: "strategy" | "symbol"; key: string; action: "tighten" | "lock_profile"; trades: number; reason: string; alreadyGuarded: boolean };
type TrailGuardT = { id: string; engine: "crypto" | "sol"; dimension: "strategy" | "symbol"; key: string; action: "tighten" | "lock_profile"; trades: number; profileSummary: string; active: boolean; retiredAt?: string; retiredBy?: "user" | "lessons"; retireReason?: string };
type TrailGuardEvalT = { guardId: string; verdict: "helping" | "hurting" | "unproven"; reason: string; guardedTrades: number; minTrades: number; guardedAvgFinal: number | null; guardedAvgGiveback: number | null; baselineAvgFinal: number | null; baselineAvgGiveback: number | null; evaluatedAt: string };
type TrailBulkResultT = { promoted: TrailGuardT[]; skipped: Array<{ engine: "crypto" | "sol"; dimension: "strategy" | "symbol"; key: string; action: "tighten" | "lock_profile"; reason: string }>; promotedCount: number; skippedCount: number };

function TrailGuardsSection({ lane }: { lane?: "crypto" | "sol" }) {
  const qc = useQueryClient();
  const { data } = useQuery<{ candidates: TrailCandidateT[]; guards: TrailGuardT[]; evaluations?: Record<string, TrailGuardEvalT> }>({
    queryKey: ["/api/engine/trail-guards"],
    refetchInterval: 60000,
  });
  const promote = useMutation({
    mutationFn: (c: TrailCandidateT) => apiRequest("POST", "/api/engine/trail-guards", { engine: c.engine, dimension: c.dimension, key: c.key, action: c.action }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["/api/engine/trail-guards"] }); },
  });
  const retire = useMutation({
    mutationFn: (id: string) => apiRequest("POST", "/api/engine/trail-guards/retire", { id }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["/api/engine/trail-guards"] }); },
  });
  // Bulk tap (Nov 15, 2026): every current candidate in one action. The
  // server runs each through the same promote path (evidence re-verified
  // per candidate) and reports promoted/skipped exactly — rendered
  // verbatim below.
  const [bulkResult, setBulkResult] = useState<TrailBulkResultT | null>(null);
  const promoteAll = useMutation({
    mutationFn: async (): Promise<TrailBulkResultT> => {
      const r = await apiRequest("POST", "/api/engine/trail-guards/promote-all", {});
      return r.json();
    },
    onSuccess: (d) => { setBulkResult(d); qc.invalidateQueries({ queryKey: ["/api/engine/trail-guards"] }); },
  });
  // Downsized (Nov 11, 2026, user request): the candidate list rendered one
  // card + "Make it a guard" button per proven lesson and could dominate the
  // panel. Candidates now sit behind a one-line summary toggle (counts only);
  // active guards — the live rules — stay visible. State is per mount; the
  // section is small by default every time the panel loads.
  const [showCandidates, setShowCandidates] = useState(false);
  if (!data) return null;
  const fresh = data.candidates.filter((c) => !c.alreadyGuarded && (!lane || c.engine === lane));
  const active = data.guards.filter((g) => g.active && (!lane || g.engine === lane));
  // Guards on the same trail profile share one config block (below) instead
  // of repeating the identical profile text on every guard row.
  const sharedGuardProfile = sharedSummaryOf(active.map((g) => g.profileSummary));
  const retiredByLessons = data.guards.filter((g) => !g.active && g.retiredBy === "lessons" && (!lane || g.engine === lane));
  if (!fresh.length && !active.length && !retiredByLessons.length) return null;
  const eng = (e: string) => (e === "crypto" ? "Crypto" : "Sol");
  const unit = (e: string) => (e === "crypto" ? "R" : "%");
  const fmtN = (v: number | null | undefined, e: string) => (v == null ? "—" : `${v.toFixed(2)}${unit(e)}`);
  return (
    <div className="mt-2.5 border-t border-white/10 pt-2">
      <div className="flex items-baseline gap-2 mb-1">
        <div className="text-[10px] font-semibold text-gray-300">Proven trail lessons → real trail guards</div>
        {fresh.length > 0 && (
          <button
            className="ml-auto shrink-0 text-[10px] text-sky-300 underline decoration-sky-500/40 underline-offset-2"
            onClick={() => setShowCandidates((v) => !v)}
          >{showCandidates ? "Hide" : `Review ${fresh.length} candidate${fresh.length === 1 ? "" : "s"}`}</button>
        )}
      </div>
      <div className="text-[9px] text-gray-500 mb-1">When a trail pattern has proven itself in the study above, you can freeze it in or tighten it as a standing rule here — it only changes how trades exit, never whether they open.</div>
      {fresh.length > 0 && !lane && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-1">
          <button
            className="shrink-0 text-[10px] px-2.5 py-1 rounded-full bg-sky-500/25 text-sky-100 font-semibold border border-sky-500/40 hover:bg-sky-500/40 disabled:opacity-50"
            disabled={promoteAll.isPending || promote.isPending}
            onClick={() => { if (window.confirm(fresh.length === 1 ? `Make this proven trail lesson into a guard?\n\nIt is re-checked by the server first. Guards change exit management only — never entries or sizing. You can retire it anytime.` : `Make ALL ${fresh.length} proven trail lessons into guards?\n\nEvery one is re-checked by the server first — any that no longer qualify are skipped and reported to you here. Guards change exit management only — never entries or sizing. You can retire each one anytime.`)) promoteAll.mutate(); }}
          >{fresh.length === 1 ? "Make this 1 into a guard" : `Make all ${fresh.length} into guards`}</button>
          <span className="text-[9px] text-gray-500">One tap for the whole list — same per-lesson server re-check as one-by-one.</span>
        </div>
      )}
      {!showCandidates && fresh.length > 0 && (
        <div className="text-[9px] text-gray-500 mb-1">{fresh.length} proven lesson{fresh.length === 1 ? "" : "s"} can become a guard — tap Review to see them.{active.length > 0 ? ` ${active.length} guard${active.length === 1 ? "" : "s"} active below.` : ""}</div>
      )}
      {showCandidates && (
      <div className="max-h-44 overflow-y-auto overflow-x-hidden pr-1">
      {fresh.map((c) => (
        <div key={`${c.engine}:${c.dimension}:${c.key}:${c.action}`} className="rounded bg-black/20 px-2 py-1 mb-0.5">
          <div className="text-[10px] flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="min-w-0 break-words text-gray-200 font-medium">{eng(c.engine)} · {c.dimension} · {c.key}</span>
            <span className={`shrink-0 px-1.5 py-px rounded-full ${c.action === "tighten" ? "bg-amber-500/15 text-amber-300" : "bg-emerald-500/15 text-emerald-300"}`}>{c.action === "tighten" ? "Tighten trail" : "Lock this profile in"}</span>
            <button
              className="ml-auto shrink-0 text-[10px] px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-200 border border-sky-500/40 disabled:opacity-50"
              disabled={promote.isPending}
              onClick={() => {
                const msg = c.action === "tighten"
                  ? `Make this a trail guard? Future ${eng(c.engine)} exits for ${c.dimension} "${c.key}" will use a TIGHTER trail profile (earlier arm, closer floor). Entries and sizing do not change. You can retire it anytime.`
                  : `Make this a trail guard? The trail profile that works for ${eng(c.engine)} ${c.dimension} "${c.key}" gets frozen for this group, so later global changes can't loosen it. You can retire it anytime.`;
                if (window.confirm(msg)) promote.mutate(c);
              }}
            >Make it a guard</button>
          </div>
          <div className="text-[9px] text-gray-500 mt-0.5 break-words">{c.reason}</div>
        </div>
      ))}
      </div>
      )}
      {sharedGuardProfile ? (
        <div className="text-[9px] text-gray-400 rounded bg-black/20 px-2 py-1 mb-1 break-words">
          Standard guard profile for {sharedGuardProfile.count} of {active.length} guards: <span className="text-gray-200">{sharedGuardProfile.text}</span>
          <span className="text-gray-500"> — a guard below repeats its profile only where it differs.</span>
        </div>
      ) : null}
      {active.map((g) => {
        const ev = data.evaluations?.[g.id];
        return (
        <div key={g.id} className="rounded bg-sky-500/10 border border-sky-500/25 px-2 py-1.5 mb-0.5">
          <div className="text-[10px] flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="min-w-0 break-words text-sky-200 font-medium">🛡️ {eng(g.engine)} · {g.dimension} · {g.key}</span>
            <span className="min-w-0 break-words text-gray-400">{g.action === "tighten" ? "tightened" : "profile locked"}{(!sharedGuardProfile || g.profileSummary !== sharedGuardProfile.text) ? `: ${g.profileSummary}` : ""}</span>
            <button
              className="ml-auto shrink-0 text-[10px] px-2 py-0.5 rounded-full bg-white/5 text-gray-300 border border-white/15 disabled:opacity-50"
              disabled={retire.isPending}
              onClick={() => { if (window.confirm(`Retire this trail guard for ${eng(g.engine)} ${g.dimension} "${g.key}"? Exits for this group go back to the global trail settings.`)) retire.mutate(g.id); }}
            >Retire</button>
          </div>
          {ev && (
            <div className="text-[9px] text-gray-400 mt-0.5 break-words">
              {ev.verdict === "helping"
                ? <>Self-check: {ev.guardedTrades} trades under this guard · giveback {fmtN(ev.guardedAvgGiveback, g.engine)} vs {fmtN(ev.baselineAvgGiveback, g.engine)} before · <span className="text-emerald-300">helping</span></>
                : ev.guardedTrades < ev.minTrades
                  ? <>Self-check: watching ({ev.guardedTrades}/{ev.minTrades} trades under this guard)</>
                  : <>Self-check: {ev.reason}</>}
            </div>
          )}
        </div>
        );
      })}
      {bulkResult && (
        <div className="text-[10px] mt-1 mb-1 rounded bg-white/[0.04] border border-white/10 px-2 py-1.5 space-y-0.5">
          <div className="text-gray-100 font-semibold">Bulk result: {bulkResult.promotedCount} guard{bulkResult.promotedCount === 1 ? "" : "s"} made{bulkResult.skippedCount > 0 ? ` · ${bulkResult.skippedCount} skipped` : ""}</div>
          {bulkResult.promoted.map((g) => (
            <div key={g.id} className="text-gray-400 break-words">✓ Guard made: {eng(g.engine)} · {g.dimension} · {g.key} ({g.action === "tighten" ? "tightened" : "profile locked"})</div>
          ))}
          {bulkResult.skipped.map((s) => (
            <div key={`${s.engine}:${s.dimension}:${s.key}:${s.action}`} className="text-gray-500 break-words">Skipped: {eng(s.engine)} · {s.dimension} · {s.key} — {s.reason}</div>
          ))}
        </div>
      )}
      {promoteAll.isError && (
        <div className="text-[10px] text-red-300 mt-1">Bulk promotion didn't go through — nothing was promoted in that tap. The list refreshes automatically.</div>
      )}
      {retiredByLessons.length > 0 && (
        <div className="mt-1">
          <div className="text-[9px] font-semibold text-gray-400">Retired by their own record</div>
          {retiredByLessons.map((g) => (
            <div key={g.id} className="text-[9px] text-gray-500 break-words">
              {eng(g.engine)} · {g.dimension} · {g.key} — retired{g.retiredAt ? ` ${new Date(g.retiredAt).toLocaleDateString()}` : ""}{g.retireReason ? `: ${g.retireReason}` : ""}
            </div>
          ))}
        </div>
      )}
      <div className="text-[9px] text-gray-600 mt-1">Guards change exit management only — never entries or sizing. Evidence bar: 10+ closed trades with a clear giveback problem (tighten) or a proven trail record (lock in). Guards also judge themselves against their own record — one that proves harmful retires itself and is listed above.</div>
    </div>
  );
}

export function EngineSafeguardsPanel({ className = "", lane }: { className?: string; lane?: GuardLane }) {
  const { data } = useQuery<{ events: Array<{ id: number; kind: string; symbol: string | null; detail: string; created_at: string }>; summary: Array<{ kind: string; n: number; last: string }> }>({
    queryKey: [`/api/engine/guard-events?limit=40${lane ? `&engine=${lane}` : ""}`],
    refetchInterval: 60000,
  });
  const events = aggregateEvents(data?.events || []);
  return (
    <div className={`rounded-2xl p-4 overflow-hidden ${className}`} style={{ background: "rgba(17,24,39,0.5)", border: "1.5px solid rgba(75,85,99,0.5)" }} data-testid="engine-safeguards-panel">
      <PanelHeader
        icon={<ShieldCheck className="w-4 h-4" />}
        tint="bg-emerald-500/15 text-emerald-300"
        title="Engine safeguards"
        subtitle="What the protections did — stops kept tight, sizes kept inside your caps, risky closes refused. Last 7 days."
        explainer={<InfoExplainer title="Engine safeguards" accent="border-l-emerald-300/60">
          <p>This is the receipt feed for your engines' safety systems. Every time a protection steps in — refusing to loosen a stop, capping a position size to your limits, refusing a risky close, retrying a flatten — it is written here.</p>
          <p>Nothing here is an error. A busy feed on a wild day means the guards were doing their job while the market moved.</p>
          <p>Per-kind counts live in <b>Guard fire rates</b> — this panel is the event feed itself. Runs of identical events are folded into one row with a ×N count.</p>
        </InfoExplainer>}
      />
      <LaneTag lane={lane} />
      <VisualSummary
        status={events.length ? "protecting" : "unknown"}
        headline={events.length ? `Protections acted ${events.reduce((s, e) => s + e.aggCount, 0).toLocaleString()} times in this feed` : "No protection had to act yet"}
        mean="Receipts, not errors: stops kept tight, sizes kept inside ur caps, risky closes refused. Busy feed on a wild day = guards working while market moved."
        next="Counts per guard live in Guard fire rates. Tap See details for the newest receipts."
      />
      {!events.length ? (
        <p className="text-[11px] text-gray-500 py-2">No safeguard has had to act yet.</p>
      ) : (
        <SeeDetails>
        <div className="space-y-1 max-h-56 overflow-y-auto overflow-x-hidden pr-1">
          {events.map((e) => (
            <div key={e.id} className="text-[10px] rounded-lg bg-black/20 px-2 py-1.5 break-words">
              <span className="text-gray-300 font-semibold">{LABEL[e.kind] || e.kind}</span>
              {e.aggCount > 1 ? <span className="ml-1 px-1 rounded bg-emerald-500/20 text-emerald-200 font-bold tabular-nums">×{e.aggCount}</span> : null}
              {e.symbol ? <span className="text-gray-400"> · {e.symbol}</span> : null}
              <span className="text-gray-500"> — {e.detail}</span>
              <span className="block text-gray-600">{new Date(e.created_at).toLocaleString()}</span>
            </div>
          ))}
        </div>
        </SeeDetails>
      )}
    </div>
  );
}

export function TrailBrainPanel({ className = "", lane }: { className?: string; lane?: GuardLane }) {
  return (
    <div className={`rounded-2xl p-4 overflow-hidden ${className}`} style={{ background: "rgba(17,24,39,0.5)", border: "1.5px solid rgba(75,85,99,0.5)" }} data-testid="trail-brain-panel">
      <LaneTag lane={lane} note={`Trail Brain groups, switches and decisions below are ${laneLabel(lane)} only.`} />
      <TrailBrainSection lane={lane} />
    </div>
  );
}

// ── Gate calibration (feat/gate-calibration) ────────────────────────────────
// Measures what the FX engine's confidence floor and the R:R gate's
// high-confidence exception SHOULD be per pair × session, from the user's
// own taken trades (fx_brain_outcomes) and the scored would-be results of
// blocked trades. Nothing applies itself: each recommendation carries an
// Apply button, applied slices show ACTIVE with a Revert. Rendered ONLY on
// the Guards & Trails page.
type GcBandT = { band: string; n: number; winRate: number | null; avgR: number | null };
type GcRecT = { confidenceFloor: number | null; rrHighConfThreshold: number | null; reasons: string[] };
type GcSliceT = {
  key: string; symbol: string; session: string | null;
  takenN: number; takenWinRate: number | null; takenAvgR: number | null;
  blockedN: number; bands: GcBandT[]; rrSub12N: number; rrSub12SumR: number;
  recommendation: GcRecT | null;
};
type GcOverrideT = { confidenceFloor: number | null; rrHighConfThreshold: number | null; appliedAt: string };
type GcPayloadT = {
  enabled: boolean; computedAt: string | null; windowDays: number;
  slices: GcSliceT[]; thinSlices: number; overrides: Record<string, GcOverrideT>;
};

export function GateCalibrationPanel({ className = "" }: { className?: string }) {
  const qc = useQueryClient();
  const { data } = useQuery<GcPayloadT>({ queryKey: ["/api/engine/gate-calibration"], refetchInterval: 300000 });
  const apply = useMutation({
    mutationFn: (s: GcSliceT) => apiRequest("POST", "/api/engine/gate-calibration/apply", { symbol: s.symbol, session: s.session }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["/api/engine/gate-calibration"] }); },
  });
  const revert = useMutation({
    mutationFn: (s: GcSliceT) => apiRequest("POST", "/api/engine/gate-calibration/revert", { symbol: s.symbol, session: s.session }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["/api/engine/gate-calibration"] }); },
  });
  if (!data) return null;
  const fmtR = (v: number | null | undefined) => (v == null ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}R`);
  const floorLabel = (v: number | null) => (v == null ? "default" : `${v}%`);
  const dominantBand = (s: GcSliceT) => s.bands.filter((b) => b.n > 0).sort((a, b) => b.n - a.n)[0];
  return (
    <div className={`rounded-2xl p-4 overflow-hidden ${className}`} style={{ background: "rgba(17,24,39,0.5)", border: "1.5px solid rgba(75,85,99,0.5)" }} data-testid="gate-calibration-panel">
      <PanelHeader
        icon={<Activity className="w-4 h-4" />}
        tint="bg-violet-500/15 text-violet-300"
        title="Gate calibration"
        subtitle="What your confidence floor and R:R exception should be, per pair and session — measured from your own trades and from what the blocked trades would have done. Nothing changes until you tap Apply."
        explainer={<InfoExplainer title="Gate calibration" accent="border-l-violet-300/60">
          <p>Two of the engine's gates use one-size-fits-all numbers: a trade needs at least ~74% confidence, and a trade paying less than 1:2 needs 88%+. This panel checks those numbers against your real record, pair by pair and session by session.</p>
          <p><b>How a recommendation earns its place:</b> a slice needs at least 30 taken trades and 30 blocked trades that were scored later against real prices. The floor recommendation is the lowest confidence band that actually wins half its trades with positive expectancy. The sub-1:2 recommendation comes from what the turned-away sub-1:2 trades would have done at each confidence level.</p>
          <p><b>Applying is per slice and reversible.</b> An applied value replaces the global default for that pair (and session) only. The hard safety limits — daily-loss halt, drawdown breakers, risk caps, news blackout — are never touched by this.</p>
        </InfoExplainer>}
      />
      <LaneTag lane="fx" note="Gate calibration measures FX pair/session slices only." />
      {!data.enabled ? (
        <div className="text-[10px] text-gray-500">Gate calibration is switched off right now — the engine is running on the standard gate numbers.</div>
      ) : data.slices.length === 0 ? (
        <div className="text-[10px] text-gray-500">No slices have enough scored trades yet — this fills in as trades close and blocked trades get scored.</div>
      ) : (
        <div>
          {data.slices.map((s) => {
            const ovr = data.overrides[s.key];
            const band = dominantBand(s);
            const label = `${s.symbol} · ${s.session ?? "all sessions"}`;
            return (
              <div key={s.key} className={`rounded px-2 py-1.5 mb-0.5 ${ovr ? "bg-violet-500/10 border border-violet-500/25" : "bg-black/20"}`}>
                <div className="text-[10px] flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="min-w-0 break-words text-gray-200 font-medium">{label}</span>
                  {ovr ? (
                    <>
                      <span className="shrink-0 px-1.5 py-px rounded-full bg-violet-500/15 text-violet-300">ACTIVE · floor {floorLabel(ovr.confidenceFloor)} · sub-1:2 needs {floorLabel(ovr.rrHighConfThreshold)}</span>
                      <button
                        className="ml-auto shrink-0 text-[10px] px-2 py-0.5 rounded-full bg-white/5 text-gray-300 border border-white/15 disabled:opacity-50"
                        disabled={revert.isPending}
                        onClick={() => { if (window.confirm(`Revert ${label} to the standard gate numbers?`)) revert.mutate(s); }}
                      >Revert</button>
                    </>
                  ) : s.recommendation ? (
                    <button
                      className="ml-auto shrink-0 text-[10px] px-2 py-0.5 rounded-full bg-violet-500/20 text-violet-200 border border-violet-500/40 disabled:opacity-50"
                      disabled={apply.isPending}
                      onClick={() => {
                        const msg = `Apply the calibrated gates for ${label}? Confidence floor becomes ${floorLabel(s.recommendation!.confidenceFloor)} and sub-1:2 trades need ${floorLabel(s.recommendation!.rrHighConfThreshold)} — for this pair${s.session ? ` in the ${s.session} session` : ""} only. Every other pair keeps the standard numbers, the hard safety limits do not change, and you can revert anytime.`;
                        if (window.confirm(msg)) apply.mutate(s);
                      }}
                    >Apply</button>
                  ) : null}
                </div>
                <div className="text-[9px] text-gray-400 mt-0.5 break-words">
                  {band ? <>At {band.band}% confidence it actually wins {band.winRate != null ? `${Math.round(band.winRate * 100)}%` : "—"} (n={band.n}, avg {fmtR(band.avgR)} per trade). </> : null}
                  Taken: {s.takenN} trades, {s.takenWinRate != null ? `${Math.round(s.takenWinRate * 100)}%` : "—"} wins, avg {fmtR(s.takenAvgR)}.
                  {s.rrSub12N > 0 ? <> Blocked sub-1:2 trades would have netted {fmtR(s.rrSub12SumR)} (n={s.rrSub12N}).</> : null}
                </div>
                {s.recommendation ? (
                  <div className="text-[9px] text-violet-200/90 mt-0.5 break-words">
                    Recommendation: floor {floorLabel(s.recommendation.confidenceFloor)} · sub-1:2 needs {floorLabel(s.recommendation.rrHighConfThreshold)}.
                    {s.recommendation.reasons.length ? <span className="text-gray-400"> {s.recommendation.reasons[0]}</span> : null}
                  </div>
                ) : !ovr ? (
                  <div className="text-[9px] text-gray-500 mt-0.5 break-words">
                    Not enough scored evidence yet — a recommendation needs 30 taken + 30 blocked-and-scored trades in this slice (has {s.takenN} + {s.blockedN}).
                  </div>
                ) : null}
              </div>
            );
          })}
          {data.thinSlices > 0 && (
            <div className="text-[9px] text-gray-600 mt-1">{data.thinSlices} more pair/session slice{data.thinSlices === 1 ? " is" : "s are"} still collecting evidence (under 10 taken and 10 blocked trades).</div>
          )}
          {data.computedAt && (
            <div className="text-[9px] text-gray-600 mt-1">Measured over the last {data.windowDays} days · updated {new Date(data.computedAt).toLocaleString()} · refreshes about every 6 hours.</div>
          )}
        </div>
      )}
    </div>
  );
}

// ── Watchdog split + shadow gate calibration (Dec 23, 2026) ────────────────
// The watchdog used to count every guard event (warnings, info, unblocks,
// AI failures) as a "guard firing" and call the engine fully gated. This
// panel shows the honest split — real entry blocks vs warn/info — plus the
// 24h verdict distribution and deduped shadow calibration per binding
// gate × confidence band. Read-only: no threshold moves from here.
type WsKindT = { kind: string; n: number };
type WsPayloadT = {
  holidayFence?: { enabled: boolean; fenced: boolean; ctDate: string; label: string };
  split: {
    lane?: string | null; laneApplicable?: boolean;
    enabled: boolean; guardEventsTotal: number; entryBlocks: number; warnInfo: number;
    topEntryBlockKinds: WsKindT[]; topWarnInfoKinds: WsKindT[];
    verdicts: {
      total: number; aligned: number; opposed: number; neutral: number; null: number;
      nullNoModel?: number; nullModel?: number;
      cleanConfirms: number; cleanRejects: number;
      rejected?: number; rejectedNoModel?: number;
      approved?: number; adjusted?: number; aiOverride?: number; advisoryOverride?: number;
      rulesOnlyBudget?: number; eaOnly?: number; breakoutConfirmed?: number;
      htfAligned?: number; htfNotAligned?: number; htfNull?: number;
      verdictFeedFix?: boolean;
    };
  };
  calibration: {
    enabled: boolean; windowDays: number; dedupe: string;
    takenDeduped: number; takenWins: number; takenAvgR: number | null;
    floors: { minTaken: number; minBlocked: number; minBand: number };
    gates: Array<{
      gate: string; blockedRecorded: number; blockedResolved: number; blockedWins: number;
      blockedAvgR: number | null; eligible: boolean; recommendation: string | null;
      bands: Array<{ band: string; n: number; winRate: number | null; avgR: number | null; meetsBandFloor: boolean }>;
    }>;
  };
};


// ── TOP strategy per engine (Dec 23, 2026) ─────────────────────────────────
// Health used to publish improving/degrading COUNTS with names stripped, so
// nobody could say WHICH lane was improving. TOP = first improving strategy
// per engine by |delta|; null = none improving, said plain.
type TopStratT = { strategy: string; delta: number | null; metric: string | null; curTrades: number; curAvgR: number | null; curWinRate: number | null };
type HealthTopT = { improvementLoop?: { topStrategies?: Record<string, TopStratT | null> | null; strategyNames?: Record<string, Record<string, TopStratT[]>> | null } };
function TopStrategiesSection({ lane }: { lane?: GuardLane }) {
  const { data } = useQuery<HealthTopT>({ queryKey: ["/api/health"], refetchInterval: 300000 });
  const top = data?.improvementLoop?.topStrategies;
  const names = data?.improvementLoop?.strategyNames;
  if (top === undefined && names === undefined) return null;
  const fmtR = (v: number | null | undefined) => (v == null ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}R`);
  const engines = Array.from(new Set([...Object.keys(top ?? {}), ...Object.keys(names ?? {})])).filter((e) => !lane || e === lane).sort();
  return (
    <div className="border-t border-white/10 pt-2" data-testid="top-strategies">
      <div className="text-[10px] text-gray-400 break-words">
        <span className="text-gray-200 font-semibold">{lane === "kalshi_perp" ? "TOP Kalshi perp strategy" : `${laneLabel(lane)} strategies`}</span>
        <span className="text-gray-500"> — {laneLabel(lane)} lane only (14d vs prior 14d); trend, not proof of mastery.</span>
      </div>
      {top === null ? (
        <div className="text-[10px] text-gray-500 mt-1">Strategy names switched off (HEALTH_STRATEGY_NAMES=off).</div>
      ) : !engines.length ? (
        <div className="text-[10px] text-gray-500 mt-1">No improvement snapshot yet — honest zero.</div>
      ) : (
        <div className="space-y-1 mt-1">
          {engines.map((engine) => {
            const t = top?.[engine];
            const groups = names?.[engine];
            const line = (label: string, list?: TopStratT[]) => list?.length ? `${label}: ${list.map((x) => x.strategy).join(", ")}` : null;
            const rest = groups ? [line("degrading", groups.degrading), line("flat", groups.flat), line("insufficient", groups.insufficient)].filter(Boolean).join(" · ") : "";
            return (
              <div key={engine} className="rounded bg-black/20 px-2 py-1.5">
                <div className="text-[10px] text-gray-200 tabular-nums break-words">
                  <span className="font-semibold">{engine}</span>
                  {engine === "kalshi_perp" && t ? (
                    <span className="text-gray-400"> — <span className="text-emerald-300 font-bold">TOP: {t.strategy}</span> (n={t.curTrades}, avg {fmtR(t.curAvgR)}, delta {t.delta == null ? "—" : `${t.delta >= 0 ? "+" : ""}${t.delta.toFixed(2)}${t.metric === "pct" ? "%" : "R"}`}{t.curWinRate != null ? `, ${Math.round(t.curWinRate * 100)}% wins` : ""})</span>
                  ) : engine === "kalshi_perp" ? (
                    <span className="text-gray-500"> — TOP: none improving yet</span>
                  ) : groups?.improving.length ? (
                    <span className="text-gray-400"> — improving: {groups.improving.map((x) => x.strategy).join(", ")}</span>
                  ) : (
                    <span className="text-gray-500"> — none improving yet</span>
                  )}
                </div>
                {rest ? <div className="text-[9px] text-gray-500 break-words">{rest}</div> : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function WatchdogSplitPanel({ className = "", lane }: { className?: string; lane?: GuardLane }) {
  const { data } = useQuery<WsPayloadT>({
    queryKey: [`/api/engine/guard-events?view=watchdog-split&days=90${lane ? `&lane=${lane}` : ""}`],
    refetchInterval: 300000,
  });
  if (!data) return null;
  const { split, calibration: cal, holidayFence } = data;
  const fmtR = (v: number | null | undefined) => (v == null ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}R`);
  const kindLine = (kinds: WsKindT[]) => kinds.length
    ? kinds.map((k) => `${LABEL[k.kind] || k.kind} ×${k.n}`).join(" · ")
    : "none recorded";
  return (
    <div className={`rounded-2xl p-4 overflow-hidden ${className}`} style={{ background: "rgba(17,24,39,0.5)", border: "1.5px solid rgba(75,85,99,0.5)" }} data-testid="watchdog-split-panel">
      <PanelHeader
        icon={<Activity className="w-4 h-4" />}
        tint="bg-rose-500/15 text-rose-300"
        title="Watchdog split — real blocks vs warnings"
        subtitle="Last 24 hours: how many entries the guards actually turned away, separate from warnings and info that never blocked anything."
        explainer={<InfoExplainer title="Watchdog split & shadow calibration" accent="border-l-rose-300/60">
          <p>The old watchdog counted <b>every</b> guard event — warnings that proceeded, thin-data stand-downs, unblocks, AI-call failures — as a "guard firing", then called the engine fully gated. Thousands of firings said nothing about blocked entries.</p>
          <p><b>Entry blocks</b> are guards that actually turned a trade away. <b>Warn/info</b> never blocked an entry. The verdict line shows the AI/SMC reads behind them: aligned, opposed (the SMC PASS veto), neutral, and missing — missing is never counted as a pass.</p>
          <p><b>Shadow calibration</b> scores what each gate's blocked trades would have done, deduped to one per symbol/direction/day so the same move can't be counted over and over. A gate only earns a recommendation with 30+ taken, 30+ resolved blocked, and 10+ in a confidence band. Read-only — nothing here moves a live threshold.</p>
        </InfoExplainer>}
      />
      <LaneTag lane={lane} />
      {split.laneApplicable === false ? <LaneNotApplicable lane={lane} what="This pack has no WatchdogSplit source in this lane yet." /> : null}
      {holidayFence ? (
        <div className={`text-[11px] rounded px-2 py-1.5 mb-2 break-words ${holidayFence.fenced ? "bg-amber-500/15 text-amber-200 border border-amber-400/40" : "bg-black/20 text-gray-400"}`} data-testid="holiday-fence-label">
          {holidayFence.label}
        </div>
      ) : null}
      {!split.enabled ? (
        <div className="text-[10px] text-gray-500">Watchdog split is switched off (WATCHDOG_SPLIT=off) — health is back to the legacy combined guard count.</div>
      ) : (
        <div className="space-y-2">
          <VisualSummary
            status={split.verdicts.cleanConfirms === 0 && split.verdicts.total > 0 ? "choking" : "unknown"}
            headline={`${split.entryBlocks.toLocaleString()} real blocks vs ${split.warnInfo.toLocaleString()} warnings last 24h`}
            mean={`Only blocks turned a trade away — warnings never stopped anything. Verdicts: ${split.verdicts.cleanConfirms} clean confirms, ${split.verdicts.cleanRejects} clean rejects out of ${split.verdicts.total}. Clean confirm = AI actually read the chart and said yes with no veto.`}
            next={split.verdicts.cleanConfirms === 0 ? "Zero clean confirms is the watch item — door is rescue 88+ only until AI verdicts land clean." : "Watch clean confirms hold and would-be bars below — blocked winners mean a gate may be too tight."}
          />
          <KnownBar label="Entry blocks (rose share of all guard events)" known={split.entryBlocks} total={Math.max(split.guardEventsTotal, 1)} />
          <div className="space-y-2">
            {cal.gates.filter((g) => g.blockedResolved > 0).slice(0, 5).map((g) => (
              <WouldBeBar key={`ws-wb:${g.gate}`} label={LABEL[g.gate] || g.gate} won={g.blockedWins} lost={Math.max(0, g.blockedResolved - g.blockedWins)} expired={0} avgR={g.blockedAvgR} />
            ))}
          </div>
          <div className="text-[11px] text-gray-300 tabular-nums break-words">
            <span className="text-rose-300 font-bold">{split.entryBlocks} entry blocks</span>
            {" vs "}<span className="text-gray-100 font-semibold">{split.warnInfo} warn/info</span>
            <span className="text-gray-500"> ({split.guardEventsTotal} guard events total, 24h)</span>
          </div>
          <div className="text-[10px] text-gray-400 break-words"><span className="text-gray-500">Top entry blocks:</span> {kindLine(split.topEntryBlockKinds)}</div>
          <div className="text-[10px] text-gray-400 break-words"><span className="text-gray-500">Top warn/info:</span> {kindLine(split.topWarnInfoKinds)}</div>
          <div className="text-[10px] text-gray-400 tabular-nums break-words">
            <span className="text-gray-500">Verdicts (24h, n={split.verdicts.total}):</span>{" "}
            {split.verdicts.cleanConfirms} clean confirms · {split.verdicts.cleanRejects} clean rejects
            {split.verdicts.verdictFeedFix ? (
              <> · overrides AI {split.verdicts.aiOverride ?? 0} / advisory {split.verdicts.advisoryOverride ?? 0} · rules-only budget {split.verdicts.rulesOnlyBudget ?? 0} · EA-only {split.verdicts.eaOnly ?? 0} · no-model rejects {split.verdicts.rejectedNoModel ?? 0}</>
            ) : null}
            {" "}· SMC aligned {split.verdicts.aligned} / opposed {split.verdicts.opposed} / neutral {split.verdicts.neutral} / null {split.verdicts.null}
            {split.verdicts.verdictFeedFix ? (
              <> (no-model {split.verdicts.nullNoModel ?? 0} / model-null {split.verdicts.nullModel ?? 0}) · HTF aligned {split.verdicts.htfAligned ?? 0} / not {split.verdicts.htfNotAligned ?? 0} / unknown {split.verdicts.htfNull ?? 0}</>
            ) : null}
          </div>
          {split.verdicts.verdictFeedFix ? (
            <div className="text-[9px] text-gray-500 break-words">
              Clean = model actually bought and approved/adjusted with no SMC PASS veto (rejects: model asked, said no). No-model = gray-zone, breakout engine-only, below-grade/news/no-key/error, budget or EA-only rows that never bought an SMC verdict; model-null = model answered without one.
            </div>
          ) : null}
          <div className="border-t border-white/10 pt-2">
            <div className="text-[10px] text-gray-400 break-words">
              <span className="text-gray-200 font-semibold">Shadow calibration</span> ({cal.windowDays}d, deduped {cal.dedupe}):{" "}
              {cal.takenDeduped} taken ({cal.takenWins} wins, avg {fmtR(cal.takenAvgR)}).
              Floors: {cal.floors.minTaken} taken / {cal.floors.minBlocked} blocked per gate / {cal.floors.minBand} per band.
            </div>
            {!cal.gates.length ? (
              <div className="text-[10px] text-gray-500 mt-1">No blocked-trade counterfactuals recorded yet — honest zero, this fills as guards turn trades away.</div>
            ) : (
              <div className="space-y-1 mt-1 max-h-72 overflow-y-auto overflow-x-hidden pr-1">
                {cal.gates.map((g) => (
                  <div key={g.gate} className="rounded bg-black/20 px-2 py-1.5">
                    <div className="text-[10px] text-gray-200 tabular-nums break-words">
                      <span className="font-semibold">{LABEL[g.gate] || g.gate}</span>
                      <span className="text-gray-400"> — {g.blockedResolved} resolved deduped ({g.blockedRecorded} recorded), {g.blockedWins} would-win, avg {fmtR(g.blockedAvgR)}</span>
                    </div>
                    <div className="text-[9px] text-gray-500 tabular-nums break-words">
                      {g.bands.filter((b) => b.n > 0).map((b) => `${b.band}%: n=${b.n}${b.meetsBandFloor ? "" : " (thin)"} avg ${fmtR(b.avgR)}`).join(" · ") || "no scored bands yet"}
                    </div>
                    <div className="text-[9px] mt-0.5 break-words">
                      {g.recommendation
                        ? <span className="text-rose-200/90">{g.recommendation}</span>
                        : <span className="text-gray-500">Not enough deduped evidence for a recommendation yet — needs {cal.floors.minTaken} taken + {cal.floors.minBlocked} resolved blocked for this gate + {cal.floors.minBand} in a band.</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          <TopStrategiesSection lane={lane} />
        </div>
      )}
    </div>
  );
}

// Ruler shadow audit pack (Dec 25): 7 rulers, FX + Kalshi, read-only.
type RulerCellT = { key: string; n: number; winRate: number | null; avgR: number | null; meetsFloor: boolean };
type RulerPayloadT = { ruler: {
  lane?: string | null; laneApplicable?: boolean; enabled: boolean; windowDays: number;
  counts: { fx: number; kalshiPerp: number; blockedCounterfactuals: number };
  regimeSessionMatrix: RulerCellT[]; entryArms: RulerCellT[];
  macro: { cells: RulerCellT[]; note: string }; failedSetups: RulerCellT[];
  asianOvernight: RulerCellT[];
  gradeSeparation: { working: boolean; verdict: string };
  hypotheses: { candidates: Array<{ key: string; n: number; avgR: number }>; registered: number; trialsSearched: number; deflatedZcrit: number | null };
} };
export function RulerAuditPanel({ className = "", lane }: { className?: string; lane?: GuardLane }) {
  const { data } = useQuery<RulerPayloadT>({
    queryKey: [`/api/engine/guard-events?view=ruler-audit&days=90${lane ? `&lane=${lane}` : ""}`],
    refetchInterval: 300000,
  });
  if (!data?.ruler) return null;
  const r = data.ruler;
  const fmtR = (v: number | null) => (v == null ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}R`);
  const line = (cells: RulerCellT[], empty: string) => cells.length
    ? cells.slice(0, 8).map((c) => `${c.key} n=${c.n}${c.meetsFloor ? "" : " (thin)"} avg ${fmtR(c.avgR)}`).join(" · ")
    : empty;
  return (
    <div className={`rounded-2xl p-4 overflow-hidden ${className}`} style={{ background: "rgba(17,24,39,0.5)", border: "1.5px solid rgba(75,85,99,0.5)" }} data-testid="ruler-audit-panel">
      <PanelHeader
        icon={<Activity className="w-4 h-4" />}
        tint="bg-amber-500/15 text-amber-300"
        title={`Ruler audit — ${laneLabel(lane)} shadow proof`}
        subtitle="Seven rulers: regime/session, grade separation, entry arms, DXY warn, failed setups, hypothesis feeder, Asian/overnight. Read-only — nothing here moves a gate."
        explainer={<InfoExplainer title="Ruler shadow audit pack" accent="border-l-amber-300/60">
          <p>Every close is stamped by regime and session so we learn <b>when</b> a strategy works, not just whether. Cells need 30+ deduped closes before they can claim anything; entry arms need 50.</p>
          <p>Grades only earn trust when A clearly beats C. DXY alignment is warn-only. Floored cells become registered hypotheses, so searching more ideas raises the proof bar instead of faking a winner.</p>
        </InfoExplainer>}
      />
      <LaneTag lane={lane} />
      {r.laneApplicable === false ? <LaneNotApplicable lane={lane} what="This pack has no RulerAudit source in this lane yet." /> : null}
      {!r.enabled ? (
        <div className="text-[10px] text-gray-500">Ruler audit is switched off (RULER_AUDIT=off).</div>
      ) : (
        <>
        <VisualSummary
          status={r.gradeSeparation.working ? "protecting" : "unknown"}
          headline={r.gradeSeparation.working ? "Grades are separating winners from losers" : "Grade is a label right now, not a filter"}
          mean={`Shadow only — measuring, blocking nothing. ${lane === "kalshi_perp" ? r.counts.kalshiPerp : r.counts.fx} ${laneLabel(lane)} deduped closes graded by regime (market mood) and session. Cells need 30 closes, entry arms 50, before any claim.`}
          next="Stamp wiring fills the unknown cells. Until A clearly beats C by 0.20R, nobody trades off the grade."
        />
        <GradeSepMeter gapR={(() => { const m = r.gradeSeparation.verdict.match(/([+-]?\d+\.\d+)\s*R/); return m ? parseFloat(m[1]) : null; })()} working={r.gradeSeparation.working} />
        <div className="grid gap-2 mt-2">
          <CellBars title="Regime × session" cells={r.regimeSessionMatrix} floor={30} empty="No closes yet — honest zero." />
          <CellBars title="Entry arms" cells={r.entryArms} floor={50} empty="No arm data yet — unknown until stamps land." />
        </div>
        <SeeDetails>
        <div className="space-y-1.5 text-[10px] text-gray-400 break-words tabular-nums">
          <div><span className="text-gray-200 font-semibold">{r.windowDays}d deduped ({laneLabel(lane)} only):</span> {lane === "kalshi_perp" ? r.counts.kalshiPerp : r.counts.fx} closes · blocked counterfactuals {r.counts.blockedCounterfactuals}</div>
          <div><span className="text-gray-500">Regime × session:</span> {line(r.regimeSessionMatrix, "no closes yet — honest zero")}</div>
          <div><span className={r.gradeSeparation.working ? "text-emerald-300" : "text-amber-200"}>{r.gradeSeparation.verdict}</span></div>
          <div><span className="text-gray-500">Entry arms (50/arm floor):</span> {line(r.entryArms, "no arm data yet")}</div>
          <div><span className="text-gray-500">DXY/macro warn-only:</span> {line(r.macro.cells, "unknown — no macro stamps yet")}</div>
          <div><span className="text-gray-500">Failed setups:</span> {line(r.failedSetups, "no blocked counterfactuals yet")}</div>
          <div><span className="text-gray-500">Asian/overnight:</span> {line(r.asianOvernight, "no Asian/overnight closes yet")}</div>
          <div><span className="text-gray-500">Hypotheses:</span> {r.hypotheses.candidates.length} floored candidate(s), {r.hypotheses.registered} newly registered, {r.hypotheses.trialsSearched} trials searched, deflated z-bar {r.hypotheses.deflatedZcrit ?? "—"}</div>
        </div>
        </SeeDetails>
        </>
      )}
    </div>
  );
}

// Gold A+ checklist shadow pack (Dec 25): 10-item XAUUSD scorer, read-only.
type GoldCellT = { key: string; n: number; winRate: number | null; avgR: number | null; meetsFloor: boolean };
type GoldPayloadT = { gold: {
  lane?: string | null; laneApplicable?: boolean; enabled: boolean; windowDays: number; verdict: string;
  counts: { goldCloses: number; goldCandidates: number; telegramSignals: number; telegramGraded: number };
  bands: GoldCellT[]; sequence: GoldCellT[]; smt: GoldCellT[]; entryArms: GoldCellT[];
  telegram: { byStatus: Record<string, number>; bands: Record<string, number>; note: string };
} };
export function GoldAplusPanel({ className = "", lane }: { className?: string; lane?: GuardLane }) {
  const { data } = useQuery<GoldPayloadT>({
    queryKey: [`/api/engine/guard-events?view=gold-aplus&days=90${lane ? `&lane=${lane}` : ""}`],
    refetchInterval: 300000,
  });
  if (!data?.gold) return null;
  const g = data.gold;
  const fmtR = (v: number | null) => (v == null ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}R`);
  const line = (cells: GoldCellT[], empty: string) => cells.length
    ? cells.slice(0, 8).map((c) => `${c.key} n=${c.n}${c.meetsFloor ? "" : " (thin)"} avg ${fmtR(c.avgR)}`).join(" · ")
    : empty;
  return (
    <div className={`rounded-2xl p-4 overflow-hidden ${className}`} style={{ background: "rgba(17,24,39,0.5)", border: "1.5px solid rgba(75,85,99,0.5)" }} data-testid="gold-aplus-panel">
      <PanelHeader
        icon={<Activity className="w-4 h-4" />}
        tint="bg-yellow-500/15 text-yellow-300"
        title="Gold A+ checklist — shadow proof"
        subtitle="10 items in order: HTF bias, 15m flow, key level, sweep, 1m shift, second hunt/SMT, LTF level, IFVG, stop, 1:2. Read-only — nothing here moves a gate."
        explainer={<InfoExplainer title="Gold A+ checklist shadow pack" accent="border-l-yellow-300/60">
          <p>Every gold close is scored against the 10-item A+ sequence so we learn whether 8+/10 actually wins more. Items never stored read unknown — unknown is a gap to stamp, not proof.</p>
          <p>The sweep → 1m shift → second hunt → IFVG sequence runs as shadow strategy gold_continuation with a 50-close screen. SMT divergence is warn-only. Telegram signals get checklist-graded; first graded signal is proof.</p>
        </InfoExplainer>}
      />
      <LaneTag lane={lane} />
      {g.laneApplicable === false ? <LaneNotApplicable lane={lane} what="This pack has no GoldAplus source in this lane yet." /> : null}
      {!g.enabled ? (
        <div className="text-[10px] text-gray-500">Gold A+ pack is switched off (GOLD_APLUS=off).</div>
      ) : (
        <>
        <VisualSummary
          status="unknown"
          headline={`${g.counts.goldCloses} gold closes scored, A+ proof not there yet`}
          mean={`Shadow checklist — 10 items in order, blocking nothing. Telegram: ${g.counts.telegramSignals} signals, ${g.counts.telegramGraded} graded. Items never stored read unknown — that's a stamp gap, not a setup.`}
          next="Score bands need 30, sequence 50. First graded Telegram signal is proof that lane woke up."
        />
        <div className="grid gap-2">
          <ProgressBar label="Telegram signals graded" value={g.counts.telegramGraded} floor={Math.max(g.counts.telegramSignals, 1)} />
          <CellBars title="Score bands" cells={g.bands} floor={30} empty="No gold closes yet — honest zero." />
          <CellBars title="Sweep → shift → hunt → IFVG sequence" cells={g.sequence} floor={50} empty="No sequence data yet — unknown until stamps land." />
        </div>
        <SeeDetails>
        <div className="space-y-1.5 text-[10px] text-gray-400 break-words tabular-nums">
          <div><span className="text-gray-200 font-semibold">{g.windowDays}d gold:</span> {g.counts.goldCloses} deduped closes · {g.counts.goldCandidates} candidates · Telegram {g.counts.telegramSignals} signals / {g.counts.telegramGraded} graded</div>
          <div className="text-amber-200">{g.verdict}</div>
          <div><span className="text-gray-500">Score bands (30 floor):</span> {line(g.bands, "no gold closes yet — honest zero")}</div>
          <div><span className="text-gray-500">Sequence (50 floor):</span> {line(g.sequence, "no sequence data yet")}</div>
          <div><span className="text-gray-500">SMT warn-only:</span> {line(g.smt, "unknown — no SMT stamps yet")}</div>
          <div><span className="text-gray-500">Entry arms (50/arm):</span> {line(g.entryArms, "no arm data yet")}</div>
          <div><span className="text-gray-500">Telegram bands:</span> {Object.entries(g.telegram.bands).map(([k, v]) => `${k} ${v}`).join(" · ") || "none yet — login + first graded signal is proof"}</div>
        </div>
        </SeeDetails>
        </>
      )}
    </div>
  );
}

// London Macro shadow pack (Dec 25): ICT 2:33 ET window, Asia sweep → NY bias.
type MacroCellT = { key: string; n: number; winRate: number | null; avgR: number | null; meetsFloor: boolean };
type MacroPayloadT = { macro: {
  lane?: string | null; laneApplicable?: boolean; enabled: boolean; windowDays: number; verdict: string;
  counts: { fxCloses: number; fxCandidates: number; kalshiStampOnly: number; levelsKnown: number };
  windows: MacroCellT[]; sweepBias: MacroCellT[]; noSweep: MacroCellT[];
  premiumDiscount: MacroCellT[]; nyFollowThrough: MacroCellT[]; kalshiWindows: MacroCellT[];
} };
export function LondonMacroPanel({ className = "", lane }: { className?: string; lane?: GuardLane }) {
  const { data } = useQuery<MacroPayloadT>({
    queryKey: [`/api/engine/guard-events?view=london-macro&days=90${lane ? `&lane=${lane}` : ""}`],
    refetchInterval: 300000,
  });
  if (!data?.macro) return null;
  const m = data.macro;
  const fmtR = (v: number | null) => (v == null ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(2)}R`);
  const line = (cells: MacroCellT[], empty: string) => cells.length
    ? cells.slice(0, 8).map((c) => `${c.key} n=${c.n}${c.meetsFloor ? "" : " (thin)"} avg ${fmtR(c.avgR)}`).join(" · ")
    : empty;
  return (
    <div className={`rounded-2xl p-4 overflow-hidden ${className}`} style={{ background: "rgba(17,24,39,0.5)", border: "1.5px solid rgba(75,85,99,0.5)" }} data-testid="london-macro-panel">
      <PanelHeader
        icon={<Activity className="w-4 h-4" />}
        tint="bg-sky-500/15 text-sky-300"
        title="London Macro — Asia sweep shadow proof"
        subtitle="2:33–3:00 AM ET window, Asia high/low + midnight open, sweep side sets NY bias, no sweep = no trade. Read-only — nothing here moves a gate."
        explainer={<InfoExplainer title="London Macro shadow pack" accent="border-l-sky-300/60">
          <p>Every FX close is stamped by macro window. When Asia/midnight levels are known, a sweep of Asia low below midnight reads low-of-day → NY bias long, mirror for high. No sweep by 3:00 ET is its own cohort.</p>
          <p>Levels never stored read unknown — unknown is a gap to stamp, not a no-sweep claim. This is an FX-only pack — Kalshi timing transfer is measured on the Kalshi tab stamps, never assumed here. Bias cohorts need 50 closes before any claim.</p>
        </InfoExplainer>}
      />
      <LaneTag lane={lane} />
      {m.laneApplicable === false ? <LaneNotApplicable lane={lane} what="This pack has no LondonMacro source in this lane yet." /> : null}
      {!m.enabled ? (
        <div className="text-[10px] text-gray-500">London Macro pack is switched off (LONDON_MACRO=off).</div>
      ) : (
        <>
        <VisualSummary
          status={statusFromEvidence({ known: m.counts.levelsKnown })}
          headline={m.counts.levelsKnown > 0 ? `Asia levels known on ${m.counts.levelsKnown} closes` : "Asia levels unknown — stamp gap, not a no-sweep claim"}
          mean="Shadow timing ruler: Asia high/low + midnight open, sweep side sets NY bias, no sweep = no trade. Blocking nothing. Unknown means levels were never stored."
          next="Bias cohorts need 50 closes. Stamp wiring is what turns unknown into graded proof."
        />
        <div className="grid gap-2">
          <KnownBar label="Asia/midnight levels" known={m.counts.levelsKnown} total={Math.max(m.counts.fxCloses, m.counts.levelsKnown)} />
          <CellBars title="Sweep → NY bias" cells={m.sweepBias} floor={50} empty="Unknown — no Asia/midnight stamps yet." />
          <CellBars title="Macro windows" cells={m.windows} floor={30} empty="No FX closes yet — honest zero." />
        </div>
        <SeeDetails>
        <div className="space-y-1.5 text-[10px] text-gray-400 break-words tabular-nums">
          <div><span className="text-gray-200 font-semibold">{m.windowDays}d macro:</span> FX {m.counts.fxCloses} deduped closes · {m.counts.fxCandidates} candidates · levels known {m.counts.levelsKnown}{lane ? "" : ` · Kalshi stamp-only ${m.counts.kalshiStampOnly}`}</div>
          <div className="text-amber-200">{m.verdict}</div>
          <div><span className="text-gray-500">Macro windows (30 floor):</span> {line(m.windows, "no FX closes yet — honest zero")}</div>
          <div><span className="text-gray-500">Sweep → NY bias (50 floor):</span> {line(m.sweepBias, "unknown — no Asia/midnight stamps yet")}</div>
          <div><span className="text-gray-500">No-sweep cohort (50 floor):</span> {line(m.noSweep, "unknown — levels not stamped yet")}</div>
          <div><span className="text-gray-500">Premium/discount vs midnight:</span> {line(m.premiumDiscount, "unknown — no midnight stamps yet")}</div>
          <div><span className="text-gray-500">NY follow-through (50 floor):</span> {line(m.nyFollowThrough, "no NY-session closes with bias yet")}</div>
          {lane ? null : <div><span className="text-gray-500">Kalshi windows (stamp-only):</span> {line(m.kalshiWindows, "no Kalshi closes yet")}</div>}
        </div>
        </SeeDetails>
        </>
      )}
    </div>
  );
}

// Volume Profile exhaustion/absorption shadow pack (Dec 25): POC hold ruler.
type VpCellT = { key: string; n: number; winRate: number | null; avgR: number | null; meetsFloor: boolean };
type VpPayloadT = { volumeProfile: {
  lane?: string | null; laneApplicable?: boolean; enabled: boolean; windowDays: number; verdict: string;
  counts: { kalshiPerp: number; crypto: number; fx: number; sol: number; fxCandidates: number; pocKnown: number; exhaustionKnown: number; absorptionKnown: number; deltaKnown: number };
  position: VpCellT[]; rubberBand: VpCellT[]; exhaustion: VpCellT[];
  absorption: VpCellT[]; pocHold: VpCellT[]; baseline: VpCellT[];
  deltaNode: VpCellT[]; deltaCohort: VpCellT[];
} };
export function VolumeProfilePanel({ className = "", lane }: { className?: string; lane?: GuardLane }) {
  const { data } = useQuery<VpPayloadT>({
    queryKey: [`/api/engine/guard-events?view=volume-profile&days=90${lane ? `&lane=${lane}` : ""}`],
    refetchInterval: 300000,
  });
  if (!data?.volumeProfile) return null;
  const v = data.volumeProfile;
  const fmtR = (n: number | null) => (n == null ? "—" : `${n >= 0 ? "+" : ""}${n.toFixed(2)}R`);
  const line = (cells: VpCellT[], empty: string) => cells.length
    ? cells.slice(0, 8).map((c) => `${c.key} n=${c.n}${c.meetsFloor ? "" : " (thin)"} avg ${fmtR(c.avgR)}`).join(" · ")
    : empty;
  return (
    <div className={`rounded-2xl p-4 overflow-hidden ${className}`} style={{ background: "rgba(17,24,39,0.5)", border: "1.5px solid rgba(75,85,99,0.5)" }} data-testid="volume-profile-panel">
      <PanelHeader
        icon={<Activity className="w-4 h-4" />}
        tint="bg-violet-500/15 text-violet-300"
        title="Volume + Delta Profile — exhaustion / absorption shadow proof"
        subtitle="Volume gave the level, delta gave the side. Deep red into a big node, no lower low = sellers absorbed. Deep green, no higher high = buyers absorbed. Push away = confirmation. Read-only — nothing here moves a gate."
        explainer={<InfoExplainer title="Volume profile shadow pack" accent="border-l-violet-300/60">
          <p>Kalshi perps first — real exchange volume, POC/VAH/VAL already stamped. Crypto next (delta is a buy-share proxy, labeled). FX volume is tick proxy-volume, labeled proxy. Sol last — DEX volume can be wash/thin.</p>
          <p>Push-by-push volumes and heavy-at-POC were never stored, so exhaustion/absorption read unknown until candidate stamps land — unknown is a gap, not a setup. POC-hold cohorts need 50 closes per lane before any claim.</p>
        </InfoExplainer>}
      />
      <LaneTag lane={lane} />
      {v.laneApplicable === false ? <LaneNotApplicable lane={lane} what="This pack has no VolumeProfile source in this lane yet." /> : null}
      {!v.enabled ? (
        <div className="text-[10px] text-gray-500">Volume Profile pack is switched off (VOLUME_PROFILE=off).</div>
      ) : (
        <>
        <VisualSummary
          status={statusFromEvidence({ known: v.counts.pocKnown + v.counts.absorptionKnown + (v.counts.deltaKnown ?? 0) })}
          headline="Volume = where, delta = who — absorption still mostly unknown"
          mean={`Shadow floor/ceiling ruler, blocking nothing. POC (price where most traded) known ${v.counts.pocKnown}, absorption known ${v.counts.absorptionKnown}, delta known ${v.counts.deltaKnown ?? 0}. FX volume is proxy-volume, labeled — not real exchange volume.`}
          next="POC-hold cohorts need 50 closes per lane. Stamp wiring fills exhaustion/absorption unknowns."
        />
        <div className="grid gap-2">
          <KnownBar label="POC known" known={v.counts.pocKnown} total={Math.max(v.counts.kalshiPerp + v.counts.crypto + v.counts.fx + v.counts.sol, v.counts.pocKnown)} />
          <KnownBar label="Absorption known" known={v.counts.absorptionKnown} total={Math.max(v.counts.kalshiPerp + v.counts.crypto + v.counts.fx + v.counts.sol, v.counts.absorptionKnown)} />
          <CellBars title="POC-hold cohort" cells={v.pocHold} floor={50} empty="Unknown — no sequence stamps yet." />
          <CellBars title="Value position" cells={v.position} floor={30} empty="No closes yet — honest zero." />
        </div>
        <SeeDetails>
        <div className="space-y-1.5 text-[10px] text-gray-400 break-words tabular-nums">
          <div><span className="text-gray-200 font-semibold">{v.windowDays}d deduped:</span> {laneLabel(lane)} closes {laneCount(v.counts, lane)} · POC known {v.counts.pocKnown} · exhaustion known {v.counts.exhaustionKnown} · absorption known {v.counts.absorptionKnown} · delta known {v.counts.deltaKnown ?? 0}</div>
          <div className="text-amber-200">{v.verdict}</div>
          <div><span className="text-gray-500">Value position (30 floor):</span> {line(v.position, "no closes yet — honest zero")}</div>
          <div><span className="text-gray-500">Rubber-band stretch vs POC:</span> {line(v.rubberBand, "unknown — no POC/ATR stamps yet")}</div>
          <div><span className="text-gray-500">Exhaustion (3 pushes):</span> {line(v.exhaustion, "unknown — push volumes not stamped yet")}</div>
          <div><span className="text-gray-500">Absorption at POC:</span> {line(v.absorption, "unknown — heavy-at-POC not stamped yet")}</div>
          <div><span className="text-gray-500">POC-hold cohort (50/lane floor):</span> {line(v.pocHold, "unknown — no sequence stamps yet")}</div>
          <div><span className="text-gray-500">Delta at node (footprint vs proxy):</span> {line(v.deltaNode ?? [], "unknown — per-bin delta not stamped yet")}</div>
          <div><span className="text-gray-500">Delta-node cohort (50/lane):</span> {line(v.deltaCohort ?? [], "unknown — no delta stamps yet")}</div>
          <div><span className="text-gray-500">VP/order-flow baselines:</span> {line(v.baseline, "no baseline closes yet")}</div>
        </div>
        </SeeDetails>
        </>
      )}
    </div>
  );
}

// LVN/gamma/CVD-flow + TPO stacked-zone shadow pack (Dec 27, @flowread0 +
// @cabatrades): same LVN entry, opposite outcome — absorption + gamma decide.
type LgfCellT = { key: string; n: number; winRate: number | null; avgR: number | null; meetsFloor: boolean };
type LgfPayloadT = { lvnGammaFlow: {
  lane?: string | null; laneApplicable?: boolean; enabled: boolean; windowDays: number; verdict: string; gammaNote: string;
  counts: { kalshiPerp: number; crypto: number; fx: number; sol: number; fxCandidates: number; nodeKnown: number; gammaKnown: number; cvdKnown: number; tpoKnown: number; stackedKnown: number };
  nodeType: LgfCellT[]; gamma: LgfCellT[]; cvd: LgfCellT[]; cohort: LgfCellT[];
  interaction: LgfCellT[]; tpo: LgfCellT[]; stacked: LgfCellT[]; returnZone: LgfCellT[];
  baseline: LgfCellT[];
} };
export function LvnGammaFlowPanel({ className = "", lane }: { className?: string; lane?: GuardLane }) {
  const { data } = useQuery<LgfPayloadT>({
    queryKey: [`/api/engine/guard-events?view=lvn-gamma-flow&days=90${lane ? `&lane=${lane}` : ""}`],
    refetchInterval: 300000,
  });
  if (!data?.lvnGammaFlow) return null;
  const v = data.lvnGammaFlow;
  const fmtR = (n: number | null) => (n == null ? "—" : `${n >= 0 ? "+" : ""}${n.toFixed(2)}R`);
  const line = (cells: LgfCellT[], empty: string) => cells.length
    ? cells.slice(0, 8).map((c) => `${c.key} n=${c.n}${c.meetsFloor ? "" : " (thin)"} avg ${fmtR(c.avgR)}`).join(" · ")
    : empty;
  return (
    <div className={`rounded-2xl p-4 overflow-hidden ${className}`} style={{ background: "rgba(17,24,39,0.5)", border: "1.5px solid rgba(75,85,99,0.5)" }} data-testid="lvn-gamma-flow-panel">
      <PanelHeader
        icon={<Activity className="w-4 h-4" />}
        tint="bg-fuchsia-500/15 text-fuchsia-300"
        title="LVN + Gamma + Flow / TPO Stack — hold vs break-through shadow proof"
        subtitle="HVN = agreement, everybody traded there. LVN = almost nobody traded — price rejects fast or breaks straight to the next HVN. Sellers hammer it, CVD makes a new low, price holds = absorbed, bounce. No absorption = through. Check node, gamma, absorption, next HVN before you click. Read-only — nothing here moves a gate."
        explainer={<InfoExplainer title="LVN/gamma/flow + TPO shadow pack" accent="border-l-fuchsia-300/60">
          <p>Gamma decides the push: positive gamma dealers buy dips and sell rips, so levels hold; negative gamma dealers sell drops and buy rallies, so levels break. Real talk: there is no dealer-gamma feed in FX, Kalshi perps, crypto or Sol yet, so gamma reads unknown — never made up from price. A proxy, if one is ever wired, gets labeled proxy.</p>
          <p>Three profiles, same session: volume = where, delta = who was aggressive, TPO = how long price stayed. Single prints mean price blew through fast; heavy volume with little time means size pushed through. Delta outlier + LVN + single prints stacked at one price on the prior session = one zone — wait for price to return, watch the push get absorbed in the wick.</p>
          <p>Profile bins, gamma, CVD extremes and time-at-price were never stored on closes, so these cohorts read unknown until candidate stamps land — unknown is a gap to stamp, not a setup. Cohorts need 50 closes per lane before any claim.</p>
        </InfoExplainer>}
      />
      <LaneTag lane={lane} />
      {v.laneApplicable === false ? <LaneNotApplicable lane={lane} what="This pack has no LvnGammaFlow source in this lane yet." /> : null}
      {!v.enabled ? (
        <div className="text-[10px] text-gray-500">LVN/Gamma/Flow pack is switched off (LVN_GAMMA_FLOW=off).</div>
      ) : (
        <>
        <VisualSummary
          status={statusFromEvidence({ known: v.counts.nodeKnown + v.counts.cvdKnown + v.counts.tpoKnown })}
          headline="Thin spots reject fast or break through — gamma unknown, no feed"
          mean={`Shadow only, blocking nothing. Node known ${v.counts.nodeKnown}, CVD known ${v.counts.cvdKnown}, TPO known ${v.counts.tpoKnown}, stacked known ${v.counts.stackedKnown}. Gamma known ${v.counts.gammaKnown} — no dealer-gamma feed in any lane, never invented.`}
          next="Hold vs break-through cohorts need 50 closes per lane. Stamp wiring fills node/CVD/TPO unknowns."
        />
        <div className="grid gap-2">
          <KnownBar label="Node known" known={v.counts.nodeKnown} total={Math.max(v.counts.kalshiPerp + v.counts.crypto + v.counts.fx + v.counts.sol, v.counts.nodeKnown)} />
          <KnownBar label="Gamma known (no feed = unknown)" known={v.counts.gammaKnown} total={Math.max(v.counts.kalshiPerp + v.counts.crypto + v.counts.fx + v.counts.sol, v.counts.gammaKnown)} />
          <CellBars title="LVN hold vs break-through" cells={v.cohort} floor={50} empty="Unknown — no node/flow stamps yet." />
          <CellBars title="Stacked zone" cells={v.stacked} floor={50} empty="Unknown — no stacked-zone stamps yet." />
        </div>
        <SeeDetails>
        <div className="space-y-1.5 text-[10px] text-gray-400 break-words tabular-nums">
          <div><span className="text-gray-200 font-semibold">{v.windowDays}d deduped:</span> {laneLabel(lane)} closes {laneCount(v.counts, lane)} · node known {v.counts.nodeKnown} · gamma known {v.counts.gammaKnown} · CVD known {v.counts.cvdKnown} · TPO known {v.counts.tpoKnown} · stacked known {v.counts.stackedKnown}</div>
          <div className="text-amber-200">{v.verdict}</div>
          <div><span className="text-gray-500">Gamma:</span> {v.gammaNote}</div>
          <div><span className="text-gray-500">Node type + session (30 floor):</span> {line(v.nodeType, "unknown — profile bins not stamped yet")}</div>
          <div><span className="text-gray-500">Gamma regime:</span> {line(v.gamma, "unknown — no dealer-gamma feed in any lane")}</div>
          <div><span className="text-gray-500">CVD extreme vs price:</span> {line(v.cvd, "unknown — CVD extremes not stamped yet")}</div>
          <div><span className="text-gray-500">LVN hold vs break-through (50/lane):</span> {line(v.cohort, "unknown — no node/flow stamps yet")}</div>
          <div><span className="text-gray-500">Gamma x node x flow:</span> {line(v.interaction, "unknown — gamma unknown until a dealer feed lands")}</div>
          <div><span className="text-gray-500">TPO time + volume/time:</span> {line(v.tpo, "unknown — time-at-price not stamped yet")}</div>
          <div><span className="text-gray-500">Stacked zone (50/lane):</span> {line(v.stacked, "unknown — no stacked-zone stamps yet")}</div>
          <div><span className="text-gray-500">Return to zone + wick (50/lane):</span> {line(v.returnZone, "unknown — no return/wick stamps yet")}</div>
          <div><span className="text-gray-500">VP/order-flow baselines:</span> {line(v.baseline, "no baseline closes yet")}</div>
        </div>
        </SeeDetails>
        </>
      )}
    </div>
  );
}

// VWAP band exhaustion shadow pack (Dec 25, after #267): fade the 3SD wick to POC.
type VwapCellT = { key: string; n: number; winRate: number | null; avgR: number | null; meetsFloor: boolean };
type VwapPayloadT = { vwapBand: {
  lane?: string | null; laneApplicable?: boolean; enabled: boolean; windowDays: number; verdict: string;
  laneAnchor: Record<string, string>;
  counts: { kalshiPerp: number; crypto: number; fx: number; sol: number; fxCandidates: number; vwapKnown: number; bandKnown: number; pocKnown: number; exhaustionKnown: number; trendKnown: number };
  band: VwapCellT[]; side: VwapCellT[]; exhaustion: VwapCellT[];
  trendDay: VwapCellT[]; fade: VwapCellT[]; baseline: VwapCellT[];
} };
export function VwapBandPanel({ className = "", lane }: { className?: string; lane?: GuardLane }) {
  const { data } = useQuery<VwapPayloadT>({
    queryKey: [`/api/engine/guard-events?view=vwap-band&days=90${lane ? `&lane=${lane}` : ""}`],
    refetchInterval: 300000,
  });
  if (!data?.vwapBand) return null;
  const v = data.vwapBand;
  const fmtR = (n: number | null) => (n == null ? "—" : `${n >= 0 ? "+" : ""}${n.toFixed(2)}R`);
  const line = (cells: VwapCellT[], empty: string) => cells.length
    ? cells.slice(0, 8).map((c) => `${c.key} n=${c.n}${c.meetsFloor ? "" : " (thin)"} avg ${fmtR(c.avgR)}`).join(" · ")
    : empty;
  return (
    <div className={`rounded-2xl p-4 overflow-hidden ${className}`} style={{ background: "rgba(17,24,39,0.5)", border: "1.5px solid rgba(75,85,99,0.5)" }} data-testid="vwap-band-panel">
      <PanelHeader
        icon={<Activity className="w-4 h-4" />}
        tint="bg-cyan-500/15 text-cyan-300"
        title="VWAP Bands — exhaustion fade shadow proof"
        subtitle="Rallies run out at the outer bands: wick into 3SD + buyers failing + next candle can't go higher = fade, stop beyond the wick, target POC — not VWAP. Trend days ride the band: stay out. Read-only — nothing here moves a gate."
        explainer={<InfoExplainer title="VWAP band shadow pack" accent="border-l-cyan-300/60">
          <p>Session VWAP + 1/2/3 SD bands, anchored per lane: Kalshi US open (real volume first), crypto/Sol UTC day, FX London open on proxy tick volume (labeled proxy-volume). Sol last — DEX volume can be wash/thin. POC target reuses the volume-profile stamps.</p>
          <p>Session VWAP/SD, wick extremes and next-candle failure were never stored, so band/exhaustion/trend-day read unknown until candidate stamps land — unknown is a gap, not a setup. Flow failure is a labeled proxy where footprint is unavailable. Fade cohorts need 50 closes per lane before any claim.</p>
        </InfoExplainer>}
      />
      <LaneTag lane={lane} />
      {v.laneApplicable === false ? <LaneNotApplicable lane={lane} what="This pack has no VwapBand source in this lane yet." /> : null}
      {!v.enabled ? (
        <div className="text-[10px] text-gray-500">VWAP Band pack is switched off (VWAP_BAND=off).</div>
      ) : (
        <>
        <VisualSummary
          status={statusFromEvidence({ known: v.counts.vwapKnown + v.counts.bandKnown })}
          headline="Outer-band fade is shadow — band stamps still landing"
          mean={`VWAP = session average price weighted by volume; bands show stretched. Known: VWAP ${v.counts.vwapKnown}, band ${v.counts.bandKnown}, exhaustion ${v.counts.exhaustionKnown}. Blocking nothing, FX proxy-volume labeled.`}
          next="Fade cohorts need 50 closes per lane. Trend days ride the band — stay out rule stays shadow until proven."
        />
        <div className="grid gap-2">
          <KnownBar label="VWAP known" known={v.counts.vwapKnown} total={Math.max(v.counts.kalshiPerp + v.counts.crypto + v.counts.fx + v.counts.sol, v.counts.vwapKnown)} />
          <CellBars title="Fade cohort" cells={v.fade} floor={50} empty="Unknown — no trigger stamps yet." />
          <CellBars title="SD band" cells={v.band} floor={30} empty="Unknown — no session VWAP/SD stamps yet." />
        </div>
        <SeeDetails>
        <div className="space-y-1.5 text-[10px] text-gray-400 break-words tabular-nums">
          <div><span className="text-gray-200 font-semibold">{v.windowDays}d deduped:</span> {laneLabel(lane)} closes {laneCount(v.counts, lane)} · VWAP known {v.counts.vwapKnown} · band known {v.counts.bandKnown} · POC known {v.counts.pocKnown} · exhaustion known {v.counts.exhaustionKnown} · trend-day known {v.counts.trendKnown}</div>
          <div className="text-amber-200">{v.verdict}</div>
          <div><span className="text-gray-500">Anchors:</span> Kalshi {v.laneAnchor.kalshi_perp} · crypto {v.laneAnchor.crypto} · FX {v.laneAnchor.fx} · Sol {v.laneAnchor.sol}</div>
          <div><span className="text-gray-500">SD band (30 floor):</span> {line(v.band, "unknown — no session VWAP/SD stamps yet")}</div>
          <div><span className="text-gray-500">Above/below VWAP:</span> {line(v.side, "unknown — no session VWAP stamps yet")}</div>
          <div><span className="text-gray-500">Exhaustion trigger (3SD wick):</span> {line(v.exhaustion, "unknown — wick/next-candle/flow not stamped yet")}</div>
          <div><span className="text-gray-500">Trend-day band ride (stay out):</span> {line(v.trendDay, "unknown — band-ride closes not stamped yet")}</div>
          <div><span className="text-gray-500">Fade cohort (50/lane floor):</span> {line(v.fade, "unknown — no trigger stamps yet")}</div>
          <div><span className="text-gray-500">VWAP/VP baselines:</span> {line(v.baseline, "no baseline closes yet")}</div>
        </div>
        </SeeDetails>
        </>
      )}
    </div>
  );
}

// SMC confluence shadow pack (Dec 25, after #267 + VWAP): gaps only —
// the 4 concepts already run in every lane; this grades the sequence.
type SmcCellT = { key: string; n: number; winRate: number | null; avgR: number | null; meetsFloor: boolean };
type SmcPayloadT = { smcConfluence: {
  lane?: string | null; laneApplicable?: boolean; enabled: boolean; windowDays: number; verdict: string; fillClaim: string;
  counts: { kalshiPerp: number; crypto: number; fx: number; sol: number; fxCandidates: number; labelKnown: number; sweepKnown: number; fillMeasured: number; fillFully: number; sequenceKnown: number };
  structureLabel: SmcCellT[]; sweepQuality: SmcCellT[]; fvgFill: SmcCellT[];
  sequence: SmcCellT[]; baseline: SmcCellT[];
} };
export function SmcConfluencePanel({ className = "", lane }: { className?: string; lane?: GuardLane }) {
  const { data } = useQuery<SmcPayloadT>({
    queryKey: [`/api/engine/guard-events?view=smc-confluence&days=90${lane ? `&lane=${lane}` : ""}`],
    refetchInterval: 300000,
  });
  if (!data?.smcConfluence) return null;
  const v = data.smcConfluence;
  const fmtR = (n: number | null) => (n == null ? "—" : `${n >= 0 ? "+" : ""}${n.toFixed(2)}R`);
  const line = (cells: SmcCellT[], empty: string) => cells.length
    ? cells.slice(0, 8).map((c) => `${c.key} n=${c.n}${c.meetsFloor ? "" : " (thin)"} avg ${fmtR(c.avgR)}`).join(" · ")
    : empty;
  return (
    <div className={`rounded-2xl p-4 overflow-hidden ${className}`} style={{ background: "rgba(17,24,39,0.5)", border: "1.5px solid rgba(75,85,99,0.5)" }} data-testid="smc-confluence-panel">
      <PanelHeader
        icon={<Activity className="w-4 h-4" />}
        tint="bg-emerald-500/15 text-emerald-300"
        title="SMC Confluence — sequence shadow proof"
        subtitle="FVG, liquidity sweep, BOS/CHoCH and order blocks already run in every lane. This pack grades what was missing: sweep → structure break → FVG/OB retest scored 0–4, CHoCH reversal vs BOS continuation, long-wick sweep quality, and the FVG 90%-fill claim measured instead of repeated. Read-only — nothing here moves a gate."
        explainer={<InfoExplainer title="SMC confluence shadow pack" accent="border-l-emerald-300/60">
          <p>The 4 Smart Money Concepts already run in every lane (ict_fvg / ict_liquidity_sweep / ict_bos / ict_order_blocks) — baselines below are those live shadow closes, nothing rebuilt.</p>
          <p>Sequence legs, prior trend, gap fills and sweep wicks were never stored together, so confluence reads unknown until candidate stamps land — unknown is a gap, not a setup. Sequence cohorts need 50 closes per lane before any claim.</p>
        </InfoExplainer>}
      />
      <LaneTag lane={lane} />
      {v.laneApplicable === false ? <LaneNotApplicable lane={lane} what="This pack has no SmcConfluence source in this lane yet." /> : null}
      {!v.enabled ? (
        <div className="text-[10px] text-gray-500">SMC Confluence pack is switched off (SMC_CONFLUENCE=off).</div>
      ) : (
        <>
        <VisualSummary
          status={statusFromEvidence({ known: v.counts.sequenceKnown })}
          headline="Smart-money sequence scored 0–4 — legs still mostly unknown"
          mean={`FVG, sweep, BOS/CHoCH, order blocks already run in every lane. This grades the order they fired in. Sequence known ${v.counts.sequenceKnown}, label known ${v.counts.labelKnown}, gaps measured ${v.counts.fillMeasured} (${v.counts.fillFully} fully filled). Blocking nothing.`}
          next="Sequence cohorts need 50 closes per lane. The 90%-fill claim gets measured, not repeated."
        />
        <div className="grid gap-2">
          <KnownBar label="Sequence known" known={v.counts.sequenceKnown} total={Math.max(v.counts.kalshiPerp + v.counts.crypto + v.counts.fx + v.counts.sol, v.counts.sequenceKnown)} />
          <CellBars title="Sequence score 0–4" cells={v.sequence} floor={50} empty="Unknown — legs not stamped together yet." />
          <CellBars title="CHoCH vs BOS label" cells={v.structureLabel} floor={30} empty="Unknown — prior trend not stamped yet." />
        </div>
        <SeeDetails>
        <div className="space-y-1.5 text-[10px] text-gray-400 break-words tabular-nums">
          <div><span className="text-gray-200 font-semibold">{v.windowDays}d deduped:</span> {laneLabel(lane)} closes {laneCount(v.counts, lane)} · label known {v.counts.labelKnown} · sweep known {v.counts.sweepKnown} · sequence known {v.counts.sequenceKnown}</div>
          <div className="text-amber-200">{v.verdict}</div>
          <div className="text-amber-200">{v.fillClaim} (measured {v.counts.fillMeasured}, fully filled {v.counts.fillFully})</div>
          <div><span className="text-gray-500">Sequence score 0–4 (50/lane floor):</span> {line(v.sequence, "unknown — legs not stamped together yet")}</div>
          <div><span className="text-gray-500">CHoCH vs BOS label (30 floor):</span> {line(v.structureLabel, "unknown — prior trend not stamped yet")}</div>
          <div><span className="text-gray-500">Long-wick sweep quality:</span> {line(v.sweepQuality, "unknown — sweep candles not stamped yet")}</div>
          <div><span className="text-gray-500">FVG fill:</span> {line(v.fvgFill, "unknown — no measured gaps yet")}</div>
          <div><span className="text-gray-500">SMC baselines (already in brain):</span> {line(v.baseline, "no baseline closes yet")}</div>
        </div>
        </SeeDetails>
        </>
      )}
    </div>
  );
}

// Direction/Entry timeframe shadow pack (Dec 27, @skylinetradersclub
// logic studied, native build): big timeframe direction boss, small
// timeframe entry trigger. MTF gate + SMC already run — gaps only.
type DeCellT = { key: string; n: number; winRate: number | null; avgR: number | null; meetsFloor: boolean };
type DePayloadT = { directionEntry: {
  lane?: string | null; laneApplicable?: boolean; enabled: boolean; windowDays: number; verdict: string;
  pairs: { pair: string; htf: string; ltf: string }[];
  counts: { kalshiPerp: number; crypto: number; fx: number; sol: number; fxCandidates: number; pairKnown: number; roleKnown: number; sequenceKnown: number; fullSequence: number; stamps: number };
  byPair: DeCellT[]; byRole: DeCellT[]; byStep: DeCellT[]; byTarget: DeCellT[];
  bySession: DeCellT[]; byMtf: DeCellT[]; baseline: DeCellT[];
} };
export function DirectionEntryPanel({ className = "", lane }: { className?: string; lane?: GuardLane }) {
  const { data } = useQuery<DePayloadT>({
    queryKey: [`/api/engine/guard-events?view=direction-entry&days=90${lane ? `&lane=${lane}` : ""}`],
    refetchInterval: 300000,
  });
  if (!data?.directionEntry) return null;
  const v = data.directionEntry;
  const fmtR = (n: number | null) => (n == null ? "—" : `${n >= 0 ? "+" : ""}${n.toFixed(2)}R`);
  const line = (cells: DeCellT[], empty: string) => cells.length
    ? cells.slice(0, 8).map((c) => `${c.key} n=${c.n}${c.meetsFloor ? "" : " (thin)"} avg ${fmtR(c.avgR)}`).join(" · ")
    : empty;
  return (
    <div className={`rounded-2xl p-4 overflow-hidden ${className}`} style={{ background: "rgba(17,24,39,0.5)", border: "1.5px solid rgba(75,85,99,0.5)" }} data-testid="direction-entry-panel">
      <PanelHeader
        icon={<Activity className="w-4 h-4" />}
        tint="bg-sky-500/15 text-sky-300"
        title="Direction / Entry — big chart boss, small chart trigger shadow proof"
        subtitle="15m say sell, 1m bounce say buy — watch only the 1m and u keep buying into the drop. Big timeframe picks direction, small timeframe picks entry: D1→H1, H4→M15, H1→M5, M15→M1 graded separate. Countertrend bounce is pullback timing, not a reversal. Read-only — nothing here moves a gate."
        explainer={<InfoExplainer title="Direction/Entry timeframe shadow pack" accent="border-l-sky-300/60">
          <p>MTF H1+H4 agreement already hard-gates FX and SMC FVG/order-block/CHoCH already run in every lane — baselines below are those closes, nothing rebuilt, bouncer untouched.</p>
          <p>Ordered trigger: HTF direction → HTF FVG/liquidity target marked → LTF CHoCH in HTF direction → order-block retest. Target from the big chart, stop beyond invalidation, R:R computed before entry. Pair/step/target were never stored together, so cohorts read unknown until candidate stamps land. Full-sequence cohorts need 50 closes per lane before any claim.</p>
        </InfoExplainer>}
      />
      <LaneTag lane={lane} />
      {v.laneApplicable === false ? <LaneNotApplicable lane={lane} what="This pack has no DirectionEntry source in this lane yet." /> : null}
      {!v.enabled ? (
        <div className="text-[10px] text-gray-500">Direction/Entry pack is switched off (DIRECTION_ENTRY=off).</div>
      ) : (
        <>
        <VisualSummary
          status={statusFromEvidence({ known: v.counts.sequenceKnown })}
          headline="Big chart boss, small chart trigger — sequence still proving"
          mean={`D1→H1, H4→M15, H1→M5, M15→M1 graded separate. Pair known ${v.counts.pairKnown}, sequence known ${v.counts.sequenceKnown}, full sequence ${v.counts.fullSequence}, stamps ${v.counts.stamps}. Countertrend bounce = pullback timing, not reversal. Blocking nothing.`}
          next="Full-sequence cohorts need 50 closes per lane. Stamp wiring tags every candidate pair/step/MTF."
        />
        <div className="grid gap-2">
          <ProgressBar label="Full sequence closes" value={v.counts.fullSequence} floor={50} />
          <CellBars title="Pair ladder" cells={v.byPair} floor={50} empty="Unknown — pair not stamped yet." />
          <CellBars title="Sequence step reached" cells={v.byStep} floor={50} empty="Unknown — trigger legs not stamped together yet." />
        </div>
        <SeeDetails>
        <div className="space-y-1.5 text-[10px] text-gray-400 break-words tabular-nums">
          <div><span className="text-gray-200 font-semibold">{v.windowDays}d deduped:</span> {laneLabel(lane)} closes {laneCount(v.counts, lane)} · pair known {v.counts.pairKnown} · role known {v.counts.roleKnown} · sequence known {v.counts.sequenceKnown} · full sequence {v.counts.fullSequence} · stamps {v.counts.stamps}</div>
          <div className="text-amber-200">{v.verdict}</div>
          <div><span className="text-gray-500">Pair ladder (50/lane floor):</span> {line(v.byPair, "unknown — pair not stamped yet (D1->H1 · H4->M15 · H1->M5 · M15->M1)")}</div>
          <div><span className="text-gray-500">Sequence step reached (50/lane):</span> {line(v.byStep, "unknown — trigger legs not stamped together yet")}</div>
          <div><span className="text-gray-500">Role — aligned vs pullback timing (30 floor):</span> {line(v.byRole, "unknown — HTF/LTF reads not stamped yet")}</div>
          <div><span className="text-gray-500">MTF aligned / disagreed / missing:</span> {line(v.byMtf, "unknown — MTF tag not stamped yet")}</div>
          <div><span className="text-gray-500">Target type + pre-entry R:R:</span> {line(v.byTarget, "unknown — HTF target/stop not stamped yet")}</div>
          <div><span className="text-gray-500">Session:</span> {line(v.bySession, "unknown — session not stamped yet")}</div>
          <div><span className="text-gray-500">SMC baselines (already in brain):</span> {line(v.baseline, "no baseline closes yet")}</div>
        </div>
        </SeeDetails>
        </>
      )}
    </div>
  );
}

// Hy4.1 flash shadow test pack (Dec 25): cheap model, shadow only —
// replay + capped parallel pairs, no surface switched.
type Hy41SurfaceT = { surface: string; mode: string; paired: number; decisive: number; jsonValidPct: number | null; agreementPct: number | null; confirmInflationPp: number | null; invented: number; p95Ms: number | null; costCentsTotal: number; verdict: string };
type Hy41PayloadT = { hy41: {
  lane?: string | null; laneApplicable?: boolean; enabled: boolean; windowDays: number; model: string; capCentsPerDay: number;
  spentTodayCents: number; savingsPromoPct: number; savingsListPct: number;
  verdict: string; bySurface: Hy41SurfaceT[]; globalExcluded?: number;
  drift: { surface: string; status: string; alerts: string[] }[];
  surfaces: { surface: string; risk: string; wired: boolean; sampleFloor: number }[];
} };
export function Hy41ShadowPanel({ className = "", lane }: { className?: string; lane?: GuardLane }) {
  const { data } = useQuery<Hy41PayloadT>({
    queryKey: [`/api/engine/guard-events?view=hy41-shadow&days=90${lane ? `&lane=${lane}` : ""}`],
    refetchInterval: 300000,
  });
  if (!data?.hy41) return null;
  const v = data.hy41;
  return (
    <div className={`rounded-2xl p-4 overflow-hidden ${className}`} style={{ background: "rgba(17,24,39,0.5)", border: "1.5px solid rgba(75,85,99,0.5)" }} data-testid="hy41-shadow-panel">
      <PanelHeader
        icon={<Activity className="w-4 h-4" />}
        tint="bg-violet-500/15 text-violet-300"
        title="Hy4.1 Flash — cheap-model shadow test"
        subtitle="Tencent Hy4.1 flash costs ~77% less per call than gpt-4o-mini, but a model that confirms looser changes fills, not just cost. Offline replay + capped parallel shadow grade it schema-locked — nothing here gates, rescues, or switches any surface."
        explainer={<InfoExplainer title="Hy4.1 shadow test pack" accent="border-l-violet-300/60">
          <p>Parallel shadow duplicates only candidates the live path already bought (FX vision wired first), same prompt, temperature 0, reasoning off, hard daily cap inside the pool. Replay re-asks stored outcomes with reconstructed prompts, labeled as such.</p>
          <p>Pass bar per surface: 200 paired decisive verdicts, JSON-valid ≥99%, p95 inside the stale guard, no confirm inflation, no invented levels. Chart/content/ABBA surfaces also need a human quality read. Owner tap before any switch.</p>
        </InfoExplainer>}
      />
      <LaneTag lane={lane} />
      {v.laneApplicable === false ? <LaneNotApplicable lane={lane} what="This pack has no Hy41Shadow source in this lane yet." /> : null}
      {!v.enabled ? (
        <div className="text-[10px] text-gray-500">Hy4.1 shadow pack is switched off (HY41_SHADOW=off).</div>
      ) : (
        <>
        <VisualSummary
          status="unknown"
          headline={`Cheap model test: ${v.bySurface.reduce((s, x) => s + x.paired, 0)} paired verdicts, spent ${v.spentTodayCents}¢ today`}
          mean={`Shadow only — Hy4.1 answers beside the live model, gates nothing, switches nothing. Surfaces + spend above are ${laneLabel(lane)} only; the ${v.capCentsPerDay}¢/day cap itself is app-wide (global). ${lane && v.globalExcluded ? `${v.globalExcluded} global/app verdicts excluded from this tab. ` : ""}Promo savings ${v.savingsPromoPct}% vs mini.`}
          next="Pass bar per surface: 200 paired decisive, JSON-valid 99%+, no confirm inflation, no invented levels. Ur tap before any switch."
        />
        <div className="grid gap-2">
          {v.bySurface.length ? v.bySurface.slice(0, 4).map((s) => (
            <ProgressBar key={`hy:${s.surface}:${s.mode}`} label={`${s.surface}/${s.mode} decisive · agree ${s.agreementPct ?? "—"}% · json ${s.jsonValidPct ?? "—"}% · invented ${s.invented}`} value={s.decisive} floor={200} />
          )) : <ProgressBar label="Paired decisive verdicts" value={0} floor={200} />}
          <ProgressBar label="Spent today vs daily cap" value={Math.round(v.spentTodayCents)} floor={v.capCentsPerDay} suffix="¢" />
        </div>
        <SeeDetails>
        <div className="space-y-1.5 text-[10px] text-gray-400 break-words tabular-nums">
          <div><span className="text-gray-200 font-semibold">{v.model}</span> · cap {v.capCentsPerDay}¢/day · spent today {v.spentTodayCents}¢ · promo savings {v.savingsPromoPct}% vs mini (list {v.savingsListPct}%)</div>
          <div className="text-amber-200">{v.verdict}</div>
          <div><span className="text-gray-500">Paired arms:</span> {v.bySurface.length ? v.bySurface.map((s) => `${s.surface}/${s.mode} paired=${s.paired} decisive=${s.decisive} json=${s.jsonValidPct ?? "—"}% agree=${s.agreementPct ?? "—"}% inflation=${s.confirmInflationPp ?? "—"}pp invented=${s.invented} p95=${s.p95Ms ?? "—"}ms cost=${s.costCentsTotal}¢`).join(" · ") : "none yet — honest zero"}</div>
          <div><span className="text-gray-500">Cost/quality drift watch (7d vs prior):</span> {v.drift?.length ? v.drift.map((x) => `${x.surface}: ${x.status}${x.alerts.length ? " — " + x.alerts.join("; ") : ""}`).join(" · ") : "insufficient paired rows yet"}</div>
          <div><span className="text-gray-500">Surfaces registered:</span> {v.surfaces.map((s) => `${s.surface} (${s.risk}${s.wired ? ", wired" : ""}, floor ${s.sampleFloor})`).join(" · ")}</div>
        </div>
        </SeeDetails>
        </>
      )}
    </div>
  );
}

// Pre-gate candidate stamps (Dec 28): stamp at candidate birth, entered
// + blocked both sides. Known-progress per pack toward arm floor.
type CsPayloadT = { candidateStamps: {
  lane?: string | null; laneApplicable?: boolean; enabled: boolean; windowDays: number; verdict: string;
  floors: { cell: number; arm: number };
  totals: { stamps: number; entered: number; blocked: number; warn: number; graded: number };
  byLane: Array<{ lane: string; stamps: number; entered: number; blocked: number }>;
  byGate: Array<{ gate: string; n: number; graded: number; avgR: number | null }>;
  byMtf: Array<{ mtf: string; n: number; graded: number; avgR: number | null }>;
  packs: Array<{ pack: string; known: number; floor: number; progressPct: number }>;
  enteredVsBlocked: Array<{ disposition: string; n: number; graded: number; winRate: number | null; avgR: number | null }>;
} };
export function CandidateStampsPanel({ className = "", lane }: { className?: string; lane?: string }) {
  const { data } = useQuery<CsPayloadT>({
    queryKey: [`/api/engine/guard-events?view=candidate-stamps&days=90${lane ? `&lane=${lane}` : ""}`],
    refetchInterval: 300000,
  });
  if (!data?.candidateStamps) return null;
  const v = data.candidateStamps;
  const fmtR = (n: number | null) => (n == null ? "—" : `${n >= 0 ? "+" : ""}${n.toFixed(2)}R`);
  return (
    <div className={`rounded-2xl p-4 overflow-hidden ${className}`} style={{ background: "rgba(17,24,39,0.5)", border: "1.5px solid rgba(75,85,99,0.5)" }} data-testid="candidate-stamps-panel">
      <PanelHeader
        icon={<Activity className="w-4 h-4" />}
        tint="bg-amber-500/15 text-amber-300"
        title="Candidate Stamps — pre-gate wiring, entered + blocked both sides"
        subtitle="Every candidate get stamped at birth before the bouncer decide: lane, pair, direction, session, MTF aligned/disagreed/missing, rescue score, verdict, every shadow pack. Blocked ones count too — that's how we learn if a guard protecting or choking. Read-only — nothing here moves a gate."
        explainer={<InfoExplainer title="Pre-gate candidate stamps" accent="border-l-amber-300/60">
          <p>Stamping only survivors hides whether a gate protects or chokes, so blocked and warn candidates stamp too, deduped symbol/direction/day so guard spam can't inflate cohorts.</p>
          <p>Unknown stays unknown — a field the engine didn't supply stamps unknown, gamma stays unknown (no dealer feed). Cohorts claim nothing until cell 30 / arm 50 floors fill, then forward proof + owner tap before any live talk.</p>
        </InfoExplainer>}
      />
      <LaneTag lane={lane} />
      {v.laneApplicable === false ? <LaneNotApplicable lane={lane} what="This pack has no CandidateStamps source in this lane yet." /> : null}
      {!v.enabled ? (
        <div className="text-[10px] text-gray-500">Candidate stamps switched off (CANDIDATE_STAMPS=off).</div>
      ) : (
        <div className="space-y-2 text-[10px] text-gray-400 break-words tabular-nums">
          <div><span className="text-gray-200 font-semibold">{v.windowDays}d stamps:</span> {v.totals.stamps} deduped · entered {v.totals.entered} · blocked {v.totals.blocked} · warn {v.totals.warn} · graded {v.totals.graded}</div>
          <div className="text-amber-200">{v.verdict}</div>
          <div className="space-y-1">
            {v.packs.map((p) => (
              <div key={p.pack} className="flex items-center gap-2">
                <span className="w-28 shrink-0 text-gray-500">{p.pack}</span>
                <span className="flex-1 h-2 rounded bg-gray-800 overflow-hidden"><span className="block h-full bg-amber-400/70" style={{ width: `${p.progressPct}%` }} /></span>
                <span className="w-16 shrink-0 text-right">known {p.known}/{p.floor}</span>
              </div>
            ))}
          </div>
          <div><span className="text-gray-500">{lane ? `${laneLabel(lane)} lane:` : "By lane:"}</span> {(lane ? v.byLane.filter((l) => l.lane === lane) : v.byLane).length ? (lane ? v.byLane.filter((l) => l.lane === lane) : v.byLane).map((l) => `${l.lane} ${l.stamps} (entered ${l.entered} / blocked ${l.blocked})`).join(" · ") : "none yet — honest zero"}</div>
          <div><span className="text-gray-500">Binding gates (blocked):</span> {v.byGate.length ? v.byGate.map((g) => `${g.gate} n=${g.n} graded=${g.graded} avg ${fmtR(g.avgR)}`).join(" · ") : "none yet"}</div>
          <div><span className="text-gray-500">MTF aligned / disagreed / missing:</span> {v.byMtf.length ? v.byMtf.map((m) => `${m.mtf} n=${m.n} graded=${m.graded} avg ${fmtR(m.avgR)}`).join(" · ") : "none yet"}</div>
          <div><span className="text-gray-500">Entered vs blocked graded:</span> {v.enteredVsBlocked.length ? v.enteredVsBlocked.map((e) => `${e.disposition} n=${e.n} graded=${e.graded} win=${e.winRate == null ? "—" : Math.round(e.winRate * 100) + "%"} avg ${fmtR(e.avgR)}`).join(" · ") : "none yet"}</div>
        </div>
      )}
    </div>
  );
}

// Asian shadow lane (Dec 28): JPY/AUD/gold candidates 00:00-07:00 UTC
// (6PM-1AM CST), entered-shadow + blocked both sides, stamp/shadow only.
// EUR/GBP/CHF excluded Asian (live Gate 4 unchanged), zero AI spend.
type AsianPayloadT = { asianShadow: {
  enabled: boolean; windowDays: number; pairs: string[]; excluded: string[];
  windowUtc: string; sessionMap: string; aiSpend: string; verdict: string; note: string;
  floors: { cell: number; arm: number };
  proofBar: { closes: number; avgR: number; winRate: number };
  totals: { candidates: number; enteredShadow: number; blocked: number; warn: number; graded: number };
  enteredVsBlocked: Array<{ disposition: string; n: number; graded: number; winRate: number | null; avgR: number | null }>;
  byPair: Array<{ pair: string; n: number; enteredShadow: number; blocked: number; graded: number; winRate: number | null; avgR: number | null }>;
  thinData: { thin: number; ok: number; unknown: number; known: number; thinRate: number | null };
  known: { spread: number; liquidity: number; mtf: number; total: number };
  proof: { gradedEnteredShadow: number; closesToGo: number; avgR: number | null; avgRToGo: number | null; winRate: number | null; winRateToGo: number | null; met: boolean };
  recent: Array<Record<string, any>>;
} };
export function AsianShadowPanel({ className = "" }: { className?: string }) {
  const { data } = useQuery<AsianPayloadT>({
    queryKey: ["/api/engine/guard-events?view=asian-shadow&days=90"],
    refetchInterval: 300000,
  });
  if (!data?.asianShadow) return null;
  const v = data.asianShadow;
  const fmtR = (n: number | null) => (n == null ? "—" : `${n >= 0 ? "+" : ""}${n.toFixed(2)}R`);
  const fmtPct = (n: number | null) => (n == null ? "—" : `${Math.round(n * 100)}%`);
  const entered = v.enteredVsBlocked.find((e) => e.disposition === "entered-shadow");
  const blocked = v.enteredVsBlocked.find((e) => e.disposition === "blocked");
  const status = statusFromEvidence({
    known: v.totals.candidates,
    resolved: blocked?.graded ?? 0,
    avgR: blocked?.avgR ?? null,
  });
  return (
    <div className={`rounded-2xl p-4 overflow-hidden ${className}`} style={{ background: "rgba(17,24,39,0.5)", border: "1.5px solid rgba(75,85,99,0.5)" }} data-testid="asian-shadow-panel">
      <PanelHeader
        icon={<Activity className="w-4 h-4" />}
        tint="bg-indigo-500/15 text-indigo-300"
        title="Asian Shadow — JPY / AUD / gold, 6PM–1AM CST"
        subtitle="Night shift measuring, not trading: USDJPY, AUDUSD, AUDJPY, XAUUSD candidates stamped pre-gate 00:00–07:00 UTC, entered-shadow + blocked both sides. EUR/GBP/CHF stay out Asian (Gate 4 unchanged). Zero AI spend — London/NY pools untouched."
        explainer={<InfoExplainer title="Asian shadow lane" accent="border-l-indigo-300/60">
          <p>Scanner runs Asian hours but AI confirmation is session-blocked pre-London and thin-data runs heavy, so nobody has proof yet that real Asian trades get missed. This lane stamps the candidates that are liquid in Asia and grades both sides against real outcomes.</p>
          <p>Proof bar before any live talk: 50 graded entered-shadow closes at +0.2R average and 40% wins, then owner tap. Entered-shadow is a shadow-book take, not a live fill. Unknown spread/liquidity/thin-data stays unknown.</p>
        </InfoExplainer>}
      />
      <LaneTag lane="fx" note="Asian shadow is an FX-only lane (JPY/AUD/gold) — it does not run on Kalshi, Sol or Crypto." />
      {!v.enabled ? (
        <div className="text-[10px] text-gray-500">Asian shadow lane switched off (ASIAN_SHADOW=off).</div>
      ) : (
        <>
          <VisualSummary
            status={status}
            headline={`Asian night shift: ${v.totals.candidates} candidates stamped — ${v.totals.enteredShadow} entered-shadow, ${v.totals.blocked} blocked, ${v.totals.graded} graded`}
            mean={`Shadow only, no live Asian prop money. Entered-shadow graded ${entered?.graded ?? 0} at ${fmtR(entered?.avgR ?? null)} / ${fmtPct(entered?.winRate ?? null)} wins; blocked graded ${blocked?.graded ?? 0} at ${fmtR(blocked?.avgR ?? null)} / ${fmtPct(blocked?.winRate ?? null)} wins — blocked side tells us if the night guards protect or choke.`}
            next={`Proof bar ${v.proofBar.closes} graded entered-shadow closes at +${v.proofBar.avgR}R / ${Math.round(v.proofBar.winRate * 100)}%: ${v.proof.gradedEnteredShadow}/${v.proofBar.closes} closes, ${v.proof.closesToGo} to go${v.proof.avgRToGo != null ? `, avgR ${v.proof.avgRToGo.toFixed(2)}R short` : ""}${v.proof.winRateToGo != null ? `, win rate ${Math.round(v.proof.winRateToGo * 100)}pts short` : ""}. No live talk until proof + ur tap.`}
          />
          <div className="grid gap-2">
            <ProgressBar label="Known bar — graded entered-shadow closes to proof" value={v.proof.gradedEnteredShadow} floor={v.proofBar.closes} suffix="closes" />
            <ProgressBar label="Candidates stamped to arm floor" value={v.totals.candidates} floor={v.floors.arm} />
            <KnownBar label="Thin-data known (thin vs ok, rest unknown)" known={v.thinData.known} total={v.totals.candidates} />
            <KnownBar label="Spread known" known={v.known.spread} total={v.known.total} />
            <KnownBar label="Liquidity (relVol) known" known={v.known.liquidity} total={v.known.total} />
            <KnownBar label="MTF aligned/disagreed known" known={v.known.mtf} total={v.known.total} />
          </div>
          <div className="text-[10px] text-gray-400 mt-2 break-words tabular-nums">
            Thin-data rate: <span className="text-gray-200 font-semibold">{fmtPct(v.thinData.thinRate)}</span>
            {" "}({v.thinData.thin} thin / {v.thinData.ok} ok / {v.thinData.unknown} unknown) · {v.windowDays}d window · {v.windowUtc}
          </div>
          <div className="grid gap-2 mt-2">
            {v.byPair.map((p) => (
              <ProgressBar
                key={p.pair}
                label={`${p.pair} · entered-shadow ${p.enteredShadow} / blocked ${p.blocked} · graded ${p.graded} · win ${fmtPct(p.winRate)} · avg ${fmtR(p.avgR)}`}
                value={p.n}
                floor={v.floors.cell}
              />
            ))}
          </div>
          <SeeDetails>
            <div className="space-y-1.5 text-[10px] text-gray-400 break-words tabular-nums">
              <div className="text-amber-200">{v.verdict}</div>
              <div><span className="text-gray-500">Session map:</span> {v.sessionMap}</div>
              <div><span className="text-gray-500">AI spend:</span> {v.aiSpend}</div>
              <div><span className="text-gray-500">Entered-shadow vs blocked:</span> {v.enteredVsBlocked.length ? v.enteredVsBlocked.map((e) => `${e.disposition} n=${e.n} graded=${e.graded} win=${fmtPct(e.winRate)} avg ${fmtR(e.avgR)}`).join(" · ") : "none yet — honest zero"}</div>
              <div><span className="text-gray-500">Recent stamps:</span> {v.recent.length ? v.recent.map((r) => `${r.day} ${r.symbol} ${r.direction} ${r.disposition}/${r.bindingGate} mtf=${r.mtf} score=${r.score ?? "—"} outcome=${r.outcomeR == null ? "ungraded" : fmtR(Number(r.outcomeR))} thin=${r.asianPack?.thinData ?? "unknown"} spread=${r.asianPack?.spread ?? "unknown"} relVol=${r.asianPack?.liquidityRelVol ?? "unknown"}`).join(" · ") : "none yet — honest zero"}</div>
              <div>{v.note}</div>
            </div>
          </SeeDetails>
        </>
      )}
    </div>
  );
}

// ── Volume Profile Shapes D/P/B/double/thin (Dec 29, 2026) ──────────────
type VpShapesPayloadT = { volumeProfileShapes: {
  enabled: boolean; windowDays: number;
  floors: { cell: number; arm: number };
  totals: { stamps: number; known: number; graded: number; neverEnter: number; thinCountertrend: number };
  byShapeAlignment: Array<{ shape: string; alignment: string; n: number; graded: number; winRate: number | null; avgR: number | null; floorMet: boolean }>;
  byLane: Array<{ lane: string; n: number; known: number; graded: number }>;
  byLocation: Array<{ location: string; n: number; graded: number; avgR: number | null }>;
  recent: Array<Record<string, any>>;
  verdict: string; note: string;
} };
export function VolumeProfileShapesPanel({ className = "", lane }: { className?: string; lane?: string }) {
  const { data } = useQuery<VpShapesPayloadT>({
    queryKey: [`/api/engine/guard-events?view=volume-profile-shapes&days=90${lane ? `&lane=${lane}` : ""}`],
    refetchInterval: 300000,
  });
  if (!data?.volumeProfileShapes) return null;
  const v = data.volumeProfileShapes;
  const fmtR = (n: number | null) => (n == null ? "—" : `${n >= 0 ? "+" : ""}${n.toFixed(2)}R`);
  const fmtPct = (n: number | null) => (n == null ? "—" : `${Math.round(n * 100)}%`);
  const aligned = v.byShapeAlignment.filter((c) => c.alignment === "aligned");
  const alignedGraded = aligned.reduce((a, c) => a + c.graded, 0);
  const status = statusFromEvidence({ known: v.totals.known, resolved: alignedGraded, avgR: null });
  const shapeLabel: Record<string, string> = {
    d_shape: "D balanced", p_shape: "P buyers top", b_shape: "B sellers bottom",
    double_distribution: "Double distribution", thin: "Thin trend", unknown: "Unknown",
  };
  return (
    <div className={`rounded-2xl p-4 overflow-hidden ${className}`} style={{ background: "rgba(17,24,39,0.5)", border: "1.5px solid rgba(75,85,99,0.5)" }} data-testid="volume-profile-shapes-panel">
      <PanelHeader
        icon={<Activity className="w-4 h-4" />}
        tint="bg-teal-500/15 text-teal-300"
        title="Volume Profile Shapes — D / P / B / double / thin"
        subtitle="Where the crowd lives decides the play: D fade edges never enter middle, P buy pullbacks top belly, B sell rallies bottom belly, double trade toward far zone never inside gap, thin trend never bet against. Stamped pre-gate, shadow only."
        explainer={<InfoExplainer title="Volume profile shapes" accent="border-l-teal-300/60">
          <p>Shape comes from the real profile bins when the candidate carried them; POC-in-value-area reads are labeled proxy, missing profile stays unknown. FX volume is a proxy estimate, Sol carries DEX caution.</p>
          <p>Alignment grades the reel rule against direction: aligned, opposed, or never-enter spot. Nothing here blocks a trade — cohorts claim nothing under 30 graded per cell / 50 per arm.</p>
        </InfoExplainer>}
      />
      <LaneTag lane={lane} />
      {!v.enabled ? (
        <div className="text-[10px] text-gray-500">Volume profile shapes switched off (VOLUME_PROFILE_SHAPES=off).</div>
      ) : (
        <>
          <VisualSummary
            status={status}
            headline={`Shapes known on ${v.totals.known} of ${v.totals.stamps} candidates — ${v.totals.graded} graded, ${v.totals.neverEnter} never-enter spots, ${v.totals.thinCountertrend} thin countertrend flags`}
            mean={`Shape tells where home base is. Location tells if price sits at edge, middle, stem, gap, or far zone. Alignment tells if the trade direction agrees with the reel rule or fights it.`}
            next={`Proof floor ${v.floors.cell} graded per shape×alignment cell, ${v.floors.arm} per arm. Under floor = label, not proof. No gate moves on this panel.`}
          />
          <div className="grid gap-2">
            <KnownBar label="Shape known (rest unknown, no profile carried)" known={v.totals.known} total={v.totals.stamps} />
            <ProgressBar label="Shape-known stamps to arm floor" value={v.totals.known} floor={v.floors.arm} />
            {v.byShapeAlignment.filter((c) => c.shape !== "unknown").slice(0, 10).map((c) => (
              <ProgressBar
                key={`${c.shape}-${c.alignment}`}
                label={`${shapeLabel[c.shape] ?? c.shape} · ${c.alignment.replace("_", "-")} · n=${c.n} graded=${c.graded} win ${fmtPct(c.winRate)} avg ${fmtR(c.avgR)}${c.floorMet ? " · floor met" : ""}`}
                value={c.graded}
                floor={v.floors.cell}
                suffix="graded"
              />
            ))}
          </div>
          <div className="text-[10px] text-gray-400 mt-2 break-words tabular-nums">
            Locations: {v.byLocation.length ? v.byLocation.map((l) => `${l.location.replace(/_/g, " ")} n=${l.n} graded=${l.graded} avg ${fmtR(l.avgR)}`).join(" · ") : "none yet — honest zero"}
            {" · "}{v.windowDays}d window{lane ? ` · lane ${lane}` : ""}
          </div>
          <SeeDetails>
            <div className="space-y-1.5 text-[10px] text-gray-400 break-words tabular-nums">
              <div className="text-amber-200">{v.verdict}</div>
              <div><span className="text-gray-500">By lane:</span> {v.byLane.length ? v.byLane.map((l) => `${l.lane} n=${l.n} known=${l.known} graded=${l.graded}`).join(" · ") : "none yet — honest zero"}</div>
              <div><span className="text-gray-500">Recent shape stamps:</span> {v.recent.length ? v.recent.map((r) => `${r.day} ${r.lane} ${r.symbol} ${r.direction} ${r.shapePack?.shape ?? "unknown"}/${r.shapePack?.location ?? "unknown"}/${r.shapePack?.alignment ?? "unknown"} (${r.shapePack?.shapeSource ?? "unknown"}) outcome=${r.outcomeR == null ? "ungraded" : fmtR(Number(r.outcomeR))}`).join(" · ") : "none yet — honest zero"}</div>
              <div>{v.note}</div>
            </div>
          </SeeDetails>
        </>
      )}
    </div>
  );
}


// ── Swing-anchored VP POC/LVN rejection continuation (Dec 31, 2026) ───
type SwingVpPayloadT = { swingVp: {
  enabled: boolean; windowDays: number;
  floors: { cell: number; arm: number };
  totals: { stamps: number; known: number; graded: number; continuation: number; sliceThrough: number; rrOk: number };
  byCohort: Array<{ cohort: string; n: number; graded: number; winRate: number | null; avgR: number | null; floorMet: boolean }>;
  byNode: Array<{ nodeType: string; n: number; graded: number; avgR: number | null }>;
  byLane: Array<{ lane: string; n: number; known: number; graded: number }>;
  recent: Array<Record<string, any>>;
  verdict: string; note: string;
} };
export function SwingVpPanel({ className = "", lane }: { className?: string; lane?: string }) {
  const { data } = useQuery<SwingVpPayloadT>({
    queryKey: [`/api/engine/guard-events?view=swing-vp&days=90${lane ? `&lane=${lane}` : ""}`],
    refetchInterval: 300000,
  });
  if (!data?.swingVp) return null;
  const v = data.swingVp;
  const fmtR = (n: number | null) => (n == null ? "—" : `${n >= 0 ? "+" : ""}${n.toFixed(2)}R`);
  const fmtPct = (n: number | null) => (n == null ? "—" : `${Math.round(n * 100)}%`);
  const status = statusFromEvidence({ known: v.totals.known, resolved: v.totals.graded, avgR: null });
  return (
    <div className={`rounded-2xl p-4 overflow-hidden ${className}`} style={{ background: "rgba(17,24,39,0.5)", border: "1.5px solid rgba(75,85,99,0.5)" }} data-testid="swing-vp-panel">
      <PanelHeader
        icon={<Activity className="w-4 h-4" />}
        tint="bg-amber-500/15 text-amber-300"
        title="Swing-Anchored Volume Profile — POC / LVN rejection continuation"
        subtitle="Profile anchored to the swing leg, not the session. Trend pulls back into the anchored POC (busiest price) or an LVN (thin price), rejection or absorption there rides continuation to the swing extreme at 2:1+. Slice-through stays out. Stamped pre-gate, shadow only."
        explainer={<InfoExplainer title="Swing-anchored volume profile" accent="border-l-amber-300/60">
          <p>Anchored profile builds only from candles the candidate carried, or explicit swing + POC/LVN levels — labeled either way, missing stays unknown. FX volume is a proxy estimate, Sol carries DEX caution.</p>
          <p>Nothing here blocks a trade — cohorts claim nothing under 30 graded per cell / 50 per arm.</p>
        </InfoExplainer>}
      />
      <LaneTag lane={lane} />
      {!v.enabled ? (
        <div className="text-[10px] text-gray-500">Swing-anchored VP switched off (SWIFT_SWING_VP=off).</div>
      ) : (
        <>
          <VisualSummary
            status={status}
            headline={`Swing VP known on ${v.totals.known} of ${v.totals.stamps} candidates — ${v.totals.graded} graded, ${v.totals.continuation} rejection-continuation setups at 2:1+, ${v.totals.sliceThrough} slice-through stay-outs`}
            mean={`Anchor tells which leg the crowd traded. Node tells if price pulled back to the busy POC or a thin LVN. Rejection tells if the trend defended it or sliced through.`}
            next={`Proof floor ${v.floors.cell} graded per cohort cell, ${v.floors.arm} per arm. Under floor = label, not proof. No gate moves on this panel.`}
          />
          <div className="grid gap-2">
            <KnownBar label="Swing VP known (rest unknown, no candles/swing carried)" known={v.totals.known} total={v.totals.stamps} />
            <ProgressBar label="Swing-VP-known stamps to arm floor" value={v.totals.known} floor={v.floors.arm} />
            {v.byCohort.filter((c) => c.cohort !== "unknown").slice(0, 10).map((c) => (
              <ProgressBar
                key={c.cohort}
                label={`${c.cohort.replace(/_/g, " ")} · n=${c.n} graded=${c.graded} win ${fmtPct(c.winRate)} avg ${fmtR(c.avgR)}${c.floorMet ? " · floor met" : ""}`}
                value={c.graded}
                floor={v.floors.cell}
                suffix="graded"
              />
            ))}
          </div>
          <div className="text-[10px] text-gray-400 mt-2 break-words tabular-nums">
            Nodes: {v.byNode.length ? v.byNode.map((n) => `${n.nodeType} n=${n.n} graded=${n.graded} avg ${fmtR(n.avgR)}`).join(" · ") : "none yet — honest zero"}
            {" · "}{v.windowDays}d window{lane ? ` · lane ${lane}` : ""}
          </div>
          <SeeDetails>
            <div className="space-y-1.5 text-[10px] text-gray-400 break-words tabular-nums">
              <div className="text-amber-200">{v.verdict}</div>
              <div><span className="text-gray-500">By lane:</span> {v.byLane.length ? v.byLane.map((l) => `${l.lane} n=${l.n} known=${l.known} graded=${l.graded}`).join(" · ") : "none yet — honest zero"}</div>
              <div><span className="text-gray-500">Recent swing stamps:</span> {v.recent.length ? v.recent.map((r) => `${r.day} ${r.lane} ${r.symbol} ${r.direction} ${r.swingPack?.cohort ?? "unknown"} node=${r.swingPack?.nodeType ?? "unknown"}@${r.swingPack?.nodePrice ?? "—"} rr=${r.swingPack?.planRr ?? "—"} (${r.swingPack?.profileSource ?? "unknown"}) outcome=${r.outcomeR == null ? "ungraded" : fmtR(Number(r.outcomeR))}`).join(" · ") : "none yet — honest zero"}</div>
              <div>{v.note}</div>
            </div>
          </SeeDetails>
        </>
      )}
    </div>
  );
}


// ── Auction context + order flow complete trade (Dec 31, 2026) ────────
type AuctionPayloadT = { auctionOrderflow: {
  enabled: boolean; windowDays: number;
  floors: { cell: number; arm: number };
  totals: { stamps: number; known: number; graded: number; complete: number; balance: number; moving: number };
  byCohort: Array<{ cohort: string; n: number; graded: number; winRate: number | null; avgR: number | null; floorMet: boolean }>;
  byContext: Array<{ context: string; n: number; graded: number; avgR: number | null }>;
  byLane: Array<{ lane: string; n: number; known: number; graded: number }>;
  recent: Array<Record<string, any>>;
  verdict: string; note: string;
} };
export function AuctionOrderflowPanel({ className = "", lane }: { className?: string; lane?: string }) {
  const { data } = useQuery<AuctionPayloadT>({
    queryKey: [`/api/engine/guard-events?view=auction-orderflow&days=90${lane ? `&lane=${lane}` : ""}`],
    refetchInterval: 300000,
  });
  if (!data?.auctionOrderflow) return null;
  const v = data.auctionOrderflow;
  const fmtR = (n: number | null) => (n == null ? "—" : `${n >= 0 ? "+" : ""}${n.toFixed(2)}R`);
  const fmtPct = (n: number | null) => (n == null ? "—" : `${Math.round(n * 100)}%`);
  const status = statusFromEvidence({ known: v.totals.known, resolved: v.totals.graded, avgR: null });
  return (
    <div className={`rounded-2xl p-4 overflow-hidden ${className}`} style={{ background: "rgba(17,24,39,0.5)", border: "1.5px solid rgba(75,85,99,0.5)" }} data-testid="auction-orderflow-panel">
      <PanelHeader
        icon={<Activity className="w-4 h-4" />}
        tint="bg-violet-500/15 text-violet-300"
        title="Auction + Order Flow — complete trade stamp"
        subtitle="Balance rotating inside value: fade edges, never chase middle. Moving leaving value: go with the move, never fade it. Location = volume where + delta who. Confirmation = big trades, absorption, exhaustion, trapped. Complete = all three legs agree. Shadow only."
        explainer={<InfoExplainer title="Auction + order flow" accent="border-l-violet-300/60">
          <p>No lane carries a true footprint feed, so big trades and trapped read unknown unless sourced facts arrive — never invented. FX volume is a proxy estimate, Sol carries DEX caution.</p>
          <p>Nothing here blocks a trade — cohorts claim nothing under 30 graded per cell / 50 per arm.</p>
        </InfoExplainer>}
      />
      <LaneTag lane={lane} />
      {!v.enabled ? (
        <div className="text-[10px] text-gray-500">Auction/order-flow switched off (AUCTION_ORDERFLOW=off).</div>
      ) : (
        <>
          <VisualSummary
            status={status}
            headline={`Auction known on ${v.totals.known} of ${v.totals.stamps} candidates — ${v.totals.balance} balance / ${v.totals.moving} moving, ${v.totals.complete} complete trades, ${v.totals.graded} graded`}
            mean={`Context tells direction rules. Location tells if price sits at the right level. Confirmation tells if flow agrees right now. Missing leg = incomplete cohort, graded separate.`}
            next={`Proof floor ${v.floors.cell} graded per cohort cell, ${v.floors.arm} per arm. Under floor = label, not proof. No gate moves on this panel.`}
          />
          <div className="grid gap-2">
            <KnownBar label="Auction known (rest unknown, no value-area/flow carried)" known={v.totals.known} total={v.totals.stamps} />
            <ProgressBar label="Auction-known stamps to arm floor" value={v.totals.known} floor={v.floors.arm} />
            {v.byCohort.filter((c) => c.cohort !== "unknown").slice(0, 10).map((c) => (
              <ProgressBar
                key={c.cohort}
                label={`${c.cohort.replace(/_/g, " ")} · n=${c.n} graded=${c.graded} win ${fmtPct(c.winRate)} avg ${fmtR(c.avgR)}${c.floorMet ? " · floor met" : ""}`}
                value={c.graded}
                floor={v.floors.cell}
                suffix="graded"
              />
            ))}
          </div>
          <div className="text-[10px] text-gray-400 mt-2 break-words tabular-nums">
            Contexts: {v.byContext.length ? v.byContext.map((c) => `${c.context.replace(/_/g, " ")} n=${c.n} graded=${c.graded} avg ${fmtR(c.avgR)}`).join(" · ") : "none yet — honest zero"}
            {" · "}{v.windowDays}d window{lane ? ` · lane ${lane}` : ""}
          </div>
          <SeeDetails>
            <div className="space-y-1.5 text-[10px] text-gray-400 break-words tabular-nums">
              <div className="text-amber-200">{v.verdict}</div>
              <div><span className="text-gray-500">By lane:</span> {v.byLane.length ? v.byLane.map((l) => `${l.lane} n=${l.n} known=${l.known} graded=${l.graded}`).join(" · ") : "none yet — honest zero"}</div>
              <div><span className="text-gray-500">Recent auction stamps:</span> {v.recent.length ? v.recent.map((r) => `${r.day} ${r.lane} ${r.symbol} ${r.direction} ${r.auctionPack?.cohort ?? "unknown"} ctx=${r.auctionPack?.context ?? "unknown"} loc=${r.auctionPack?.location ?? "unknown"} conf=${r.auctionPack?.confirmation ?? "unknown"} legs=${r.auctionPack?.legsPresent ?? 0}/3 outcome=${r.outcomeR == null ? "ungraded" : fmtR(Number(r.outcomeR))}`).join(" · ") : "none yet — honest zero"}</div>
              <div>{v.note}</div>
            </div>
          </SeeDetails>
        </>
      )}
    </div>
  );
}

// ── Zone Shelf 6-zone ladder (Dec 31, 2026) ────────────────────────────
type ZoneShelfPayloadT = { zoneShelf: {
  enabled: boolean; windowDays: number;
  floors: { cell: number; arm: number };
  totals: { stamps: number; known: number; graded: number; taken: number; passed: number; rrOk: number };
  byArm: Array<{ arm: string; n: number; graded: number; winRate: number | null; avgR: number | null; floorMet: boolean }>;
  byCohort: Array<{ cohort: string; n: number; graded: number; winRate: number | null; avgR: number | null; floorMet: boolean }>;
  byReaction: Array<{ reaction: string; n: number; graded: number; avgR: number | null }>;
  byLane: Array<{ lane: string; n: number; known: number; graded: number }>;
  recent: Array<Record<string, any>>;
  verdict: string; note: string;
} };
export function ZoneShelfPanel({ className = "", lane }: { className?: string; lane?: string }) {
  const { data } = useQuery<ZoneShelfPayloadT>({
    queryKey: [`/api/engine/guard-events?view=zone-shelf&days=90${lane ? `&lane=${lane}` : ""}`],
    refetchInterval: 300000,
  });
  if (!data?.zoneShelf) return null;
  const v = data.zoneShelf;
  const fmtR = (n: number | null) => (n == null ? "—" : `${n >= 0 ? "+" : ""}${n.toFixed(2)}R`);
  const fmtPct = (n: number | null) => (n == null ? "—" : `${Math.round(n * 100)}%`);
  const status = statusFromEvidence({ known: v.totals.known, resolved: v.totals.graded, avgR: null });
  return (
    <div className={`rounded-2xl p-4 overflow-hidden ${className}`} style={{ background: "rgba(17,24,39,0.5)", border: "1.5px solid rgba(75,85,99,0.5)" }} data-testid="zone-shelf-panel">
      <PanelHeader
        icon={<Activity className="w-4 h-4" />}
        tint="bg-teal-500/15 text-teal-300"
        title="Zone Shelf — 6-zone ladder, reaction only"
        subtitle="Six shelves marked before the session from H1/H4 swings, supply/demand, prior high/low, POC/HVN. Sell shelves above, buy shelves below. No chasing mid-zone. Reaction at a shelf only: sweep + reclaim, engulfing, absorption. Target next shelf, stop through the shelf, under 2:1 passes. Taken vs passed graded separate, paper only."
        explainer={<InfoExplainer title="Zone Shelf" accent="border-l-teal-300/60">
          <p>Ladder builds only from candles or shelf levels the candidate carried — labeled either way, missing stays unknown. FX POC is a proxy estimate, Sol carries DEX caution.</p>
          <p>Nothing here places or blocks a trade — taken/passed arms claim nothing under 50 graded per arm / 30 per cohort cell.</p>
        </InfoExplainer>}
      />
      <LaneTag lane={lane} />
      {!v.enabled ? (
        <div className="text-[10px] text-gray-500">Zone Shelf switched off (ZONE_SHELF=off).</div>
      ) : (
        <>
          <VisualSummary
            status={status}
            headline={`Zone Shelf known on ${v.totals.known} of ${v.totals.stamps} candidates — ${v.totals.taken} taken vs ${v.totals.passed} passed on paper, ${v.totals.graded} graded`}
            mean={`Shelf tells where price should react. Reaction tells if buyers or sellers actually defended it. Next shelf tells if the walk pays 2:1 or better.`}
            next={`Proof floor ${v.floors.arm} graded per taken/passed arm, ${v.floors.cell} per cohort cell. Under floor = label, not proof. No gate moves on this panel.`}
          />
          <div className="grid gap-2">
            <KnownBar label="Zone Shelf known (rest unknown, no candles/shelf levels carried)" known={v.totals.known} total={v.totals.stamps} />
            {v.byArm.map((a) => (
              <ProgressBar
                key={a.arm}
                label={`${a.arm} arm · n=${a.n} graded=${a.graded} win ${fmtPct(a.winRate)} avg ${fmtR(a.avgR)}${a.floorMet ? " · floor met" : ""}`}
                value={a.graded}
                floor={v.floors.arm}
                suffix="graded"
              />
            ))}
            {v.byCohort.filter((c) => c.cohort !== "unknown").slice(0, 10).map((c) => (
              <ProgressBar
                key={c.cohort}
                label={`${c.cohort.replace(/_/g, " ")} · n=${c.n} graded=${c.graded} win ${fmtPct(c.winRate)} avg ${fmtR(c.avgR)}${c.floorMet ? " · floor met" : ""}`}
                value={c.graded}
                floor={v.floors.cell}
                suffix="graded"
              />
            ))}
          </div>
          <div className="text-[10px] text-gray-400 mt-2 break-words tabular-nums">
            Reactions: {v.byReaction.length ? v.byReaction.map((r) => `${r.reaction.replace(/_/g, " ")} n=${r.n} graded=${r.graded} avg ${fmtR(r.avgR)}`).join(" · ") : "none yet — honest zero"}
            {" · "}{v.windowDays}d window{lane ? ` · lane ${lane}` : ""}
          </div>
          <SeeDetails>
            <div className="space-y-1.5 text-[10px] text-gray-400 break-words tabular-nums">
              <div className="text-amber-200">{v.verdict}</div>
              <div><span className="text-gray-500">By lane:</span> {v.byLane.length ? v.byLane.map((l) => `${l.lane} n=${l.n} known=${l.known} graded=${l.graded}`).join(" · ") : "none yet — honest zero"}</div>
              <div><span className="text-gray-500">Recent Zone Shelf stamps:</span> {v.recent.length ? v.recent.map((r) => `${r.day} ${r.lane} ${r.symbol} ${r.direction} ${r.zonePack?.arm ?? "unknown"}/${r.zonePack?.cohort ?? "unknown"} shelf=${r.zonePack?.nearestShelf ?? "—"} (${r.zonePack?.shelfSources ?? "unknown"}) reaction=${r.zonePack?.reaction ?? "unknown"} rr=${r.zonePack?.planRr ?? "—"} outcome=${r.outcomeR == null ? "ungraded" : fmtR(Number(r.outcomeR))}`).join(" · ") : "none yet — honest zero"}</div>
              <div>{v.note}</div>
            </div>
          </SeeDetails>
        </>
      )}
    </div>
  );
}

// ── Lesson 9 Blueprint completeness (Dec 29, 2026) ──────────────────────
type BlueprintPayloadT = { blueprint: {
  enabled: boolean; windowDays: number;
  floors: { cell: number; arm: number };
  fields: string[];
  totals: { stamps: number; complete: number; incomplete: number; graded: number };
  cohorts: Array<{ cohort: string; n: number; graded: number; winRate: number | null; avgR: number | null; floorMet: boolean }>;
  byLane: Array<{ lane: string; n: number; complete: number; graded: number }>;
  missingFields: Array<{ field: string; n: number }>;
  recent: Array<Record<string, any>>;
  verdict: string; note: string;
} };
export function BlueprintPanel({ className = "", lane }: { className?: string; lane?: string }) {
  const { data } = useQuery<BlueprintPayloadT>({
    queryKey: [`/api/engine/guard-events?view=blueprint&days=90${lane ? `&lane=${lane}` : ""}`],
    refetchInterval: 300000,
  });
  if (!data?.blueprint) return null;
  const v = data.blueprint;
  const fmtR = (n: number | null) => (n == null ? "—" : `${n >= 0 ? "+" : ""}${n.toFixed(2)}R`);
  const fmtPct = (n: number | null) => (n == null ? "—" : `${Math.round(n * 100)}%`);
  const status = statusFromEvidence({ known: v.totals.complete, resolved: v.totals.graded, avgR: null });
  const FIELD_PLAIN: Record<string, string> = { market: "market (what coin/pair)", timeframe: "timeframe (chart clock)", trigger: "exact trigger (why now)", entry: "entry price", stop: "stop (exit if wrong)", target: "target (exit if right)", size: "size (same small bet)", cost: "cost counted (spread/fees)", shadowLogged: "shadow-logged (practice tape)" };
  return (
    <div className={`rounded-2xl p-4 overflow-hidden ${className}`} style={{ background: "rgba(17,24,39,0.5)", border: "1.5px solid rgba(75,85,99,0.5)" }} data-testid="blueprint-panel">
      <PanelHeader
        icon={<Activity className="w-4 h-4" />}
        tint="bg-sky-500/15 text-sky-300"
        title="Lesson 9 Blueprint — born on paper first"
        subtitle="Every candidate checked against the blueprint: market + timeframe, exact trigger, entry/stop/target written, small same size, cost counted, shadow-logged. Complete vs incomplete graded. Stamp only — incomplete never blocks here."
        explainer={<InfoExplainer title="Lesson 9 blueprint" accent="border-l-sky-300/60">
          <p>No paper, no trade — that is the lesson. This panel measures whether the engine itself follows it on every new and shadow strategy, lane by lane.</p>
          <p>Missing lines stay missing, never invented. Cohorts claim nothing under 30 graded per cell / 50 per arm.</p>
        </InfoExplainer>}
      />
      <LaneTag lane={lane} />
      {!v.enabled ? (
        <div className="text-[10px] text-gray-500">Blueprint stamp switched off (BLUEPRINT_STAMP=off).</div>
      ) : (
        <>
          <VisualSummary
            status={status}
            headline={`${v.totals.complete} complete ✅ vs ${v.totals.incomplete} incomplete ⚠️ — ${v.totals.graded} graded so far`}
            mean={`Written down, or just feelings? Complete means all ${v.fields.length} lines present before the click. Incomplete names the exact missing line.`}
            next={`Proof floor ${v.floors.cell} graded per cohort cell, ${v.floors.arm} per arm. Under floor = label, not proof. No gate moves on this panel.`}
          />
          <div className="grid gap-2">
            <KnownBar label="Complete blueprints (rest missing a line)" known={v.totals.complete} total={v.totals.stamps} />
            {v.cohorts.map((c) => (
              <ProgressBar
                key={c.cohort}
                label={`${c.cohort === "complete" ? "✅ Complete blueprint" : c.cohort === "incomplete" ? "⚠️ Incomplete — missing a line" : c.cohort} · ${c.n} stamped, ${c.graded} graded, win ${fmtPct(c.winRate)}, avg ${fmtR(c.avgR)}${c.floorMet ? " · floor met" : ""}`}
                value={c.graded}
                floor={v.floors.cell}
                suffix="graded"
              />
            ))}
          </div>
          <div className="text-[12px] leading-relaxed text-gray-200 mt-2.5 break-words" data-testid="blueprint-missing-lines">
            <b>Missing lines:</b> {v.missingFields.length ? v.missingFields.map((m) => `${FIELD_PLAIN[m.field] ?? m.field} ×${m.n}`).join(" · ") : "none yet — honest zero, tape just started"}
            <span className="text-gray-500"> · {v.windowDays}-day window{lane ? ` · this engine only` : ""}</span>
          </div>
          <SeeDetails>
            <div className="space-y-1.5 text-[10px] text-gray-400 break-words tabular-nums">
              <div className="text-amber-200">{v.verdict}</div>
              <div><span className="text-gray-500">By lane:</span> {v.byLane.length ? v.byLane.map((l) => `${l.lane} n=${l.n} complete=${l.complete} graded=${l.graded}`).join(" · ") : "none yet — honest zero"}</div>
              <div><span className="text-gray-500">Recent:</span> {v.recent.length ? v.recent.map((r) => `${r.day} ${r.lane} ${r.symbol} ${r.direction} ${r.blueprintPack?.status ?? "unknown"} ${r.blueprintPack?.presentCount ?? "?"}/${r.blueprintPack?.totalFields ?? "?"} missing=${(r.blueprintPack?.missing ?? []).join(",") || "none"} outcome=${r.outcomeR == null ? "ungraded" : fmtR(Number(r.outcomeR))}`).join(" · ") : "none yet — honest zero"}</div>
              <div>{v.note}</div>
            </div>
          </SeeDetails>
        </>
      )}
    </div>
  );
}

// ── SMC + MTF shadow A/B grader (Dec 29, 2026) ──────────────────────────
type SmcMtfAbPayloadT = { smcMtfAb: {
  enabled: boolean; windowDays: number; population: number;
  floors: { cell: number; arm: number };
  arms: Array<{ arm: string; n: number; graded: number; winRate: number | null; avgR: number | null; floorMet: boolean;
    freed: { n: number; graded: number; winRate: number | null; avgR: number | null } }>;
  byScore: Array<Record<string, any>>; byHtf: Array<Record<string, any>>; bySmc: Array<Record<string, any>>;
  verdict: string; note: string;
} };
export function SmcMtfAbPanel({ className = "" }: { className?: string }) {
  const { data } = useQuery<SmcMtfAbPayloadT>({
    queryKey: ["/api/engine/guard-events?view=smc-mtf-ab&days=90"],
    refetchInterval: 300000,
  });
  if (!data?.smcMtfAb) return null;
  const v = data.smcMtfAb;
  const fmtR = (n: number | null) => (n == null ? "—" : `${n >= 0 ? "+" : ""}${n.toFixed(2)}R`);
  const fmtPct = (n: number | null) => (n == null ? "—" : `${Math.round(n * 100)}%`);
  const ARM: Record<string, string> = {
    current: "Current gates (both bouncers on)",
    smc_stamp: "SMC stamp-only (MTF still blocks)",
    mtf_stamp: "MTF stamp-only (SMC still blocks)",
    both_stamp: "Both stamp-only (watching, not blocking)",
  };
  const both = v.arms.find((a) => a.arm === "both_stamp");
  const status = statusFromEvidence({ known: v.population, resolved: both?.freed.graded ?? 0, avgR: both?.freed.avgR ?? null });
  const splitLine = (rows: Array<Record<string, any>>) => rows.length
    ? rows.map((r) => `${r.cell} n=${r.n} graded=${r.graded} win=${fmtPct(r.winRate)} avg=${fmtR(r.avgR)}`).join(" · ")
    : "none yet — honest zero";
  return (
    <div className={`rounded-2xl p-4 overflow-hidden ${className}`} style={{ background: "rgba(17,24,39,0.5)", border: "1.5px solid rgba(75,85,99,0.5)" }} data-testid="smc-mtf-ab-panel">
      <PanelHeader
        icon={<Ban className="w-4 h-4" />}
        tint="bg-rose-500/15 text-rose-300"
        title="SMC + MTF A/B Grader — which bouncer stealing winners?"
        subtitle="FX only. Same candidates four ways, deduped, would-be R graded. Shadow only — no gate loosens here."
        explainer={<InfoExplainer title="SMC + MTF A/B" accent="border-l-rose-300/60">
          <p>SMC PASS veto and MTF disagreement stack. This grades each bouncer on vs stamp-only on the same tape.</p>
          <p>Freed cohort = blocked trades that arm would let through. Positive freed avgR = winners stolen. Negative = bouncer protecting.</p>
        </InfoExplainer>}
      />
      {!v.enabled ? (
        <div className="text-[10px] text-gray-500">A/B grader switched off (SMC_MTF_AB=off).</div>
      ) : (
        <>
          <VisualSummary
            status={status}
            headline={`${v.population} deduped FX candidates · both-stamp frees ${both?.freed.n ?? 0} (${both?.freed.graded ?? 0} graded, avg ${fmtR(both?.freed.avgR ?? null)})`}
            mean="Clean confirms stay zero while doors stack. This panel names the exact door costing winners, with numbers."
            next={`Proof floor ${v.floors.arm} graded per arm, ${v.floors.cell} per score/HTF/SMC cell. Under floor = watch, not loosen.`}
          />
          <div className="grid gap-2">
            {v.arms.map((a) => (
              <ProgressBar
                key={a.arm}
                label={`${ARM[a.arm] ?? a.arm} · admitted ${a.n}, graded ${a.graded}, win ${fmtPct(a.winRate)}, avg ${fmtR(a.avgR)}${a.arm !== "current" ? ` · freed ${a.freed.n} avg ${fmtR(a.freed.avgR)}` : ""}${a.floorMet ? " · floor met" : ""}`}
                value={a.graded}
                floor={v.floors.arm}
                suffix="graded"
              />
            ))}
          </div>
          <SeeDetails>
            <div className="space-y-1.5 text-[10px] text-gray-400 break-words tabular-nums">
              <div className="text-amber-200">{v.verdict}</div>
              <div><span className="text-gray-500">By score:</span> {splitLine(v.byScore)}</div>
              <div><span className="text-gray-500">By HTF:</span> {splitLine(v.byHtf)}</div>
              <div><span className="text-gray-500">By SMC:</span> {splitLine(v.bySmc)}</div>
              <div>{v.note} · {v.windowDays}-day window · FX only</div>
            </div>
          </SeeDetails>
        </>
      )}
    </div>
  );
}
