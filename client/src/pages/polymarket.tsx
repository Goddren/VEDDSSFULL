import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { ArrowLeft, Brain, ExternalLink } from "lucide-react";
import { VenueSelector } from "@/components/venue-selector";
import { BrainMonitorPanel } from "@/components/brain-monitor-panel";

// Polymarket — full standalone page (Dec 14, Chris). Separate from Kalshi:
// own route (/polymarket), markets list up front (not hidden behind a
// toggle on the mixed BTC page), paper/shadow book, brain lane buckets,
// Win-Mind grades + Brain Monitor (lanes[].winMind from /api/brain-monitor,
// same source as Vault Home), venue choice links both ways.
// The old mixed page stays at /polymarket-engine for engine controls.

interface PolyMarket {
  id: string; question: string; yesProbability: number; noProbability: number;
  volume: number; endDate: string | null; direction: string; livePrice?: boolean;
}
interface PolyData { overallBullishScore: number; sentimentLabel: string; markets: PolyMarket[]; error?: string }
interface PaperBook {
  wired: boolean; note: string;
  loops?: { enabled: boolean; stopped: boolean; label: string };
  totals: { trades: number; wins: number; winRate: number | null; avgR: number | null; lastAt: string | null };
  outcomes: Array<{ id: number; strategy: string; market_ref: string | null; side: string | null; net_pct: number | null; r_multiple: number | null; paper: boolean; closed_at: string }>;
  blocks: Array<{ strategy: string; market_ref: string | null; reason: string; detail: string | null; created_at: string }>;
  buckets: Array<{ dim: string; value: string; n: number; medianNetPct: number; verdict: string }>;
}

const fmtR = (r: number | null | undefined) => (r == null ? "—" : `${r >= 0 ? "+" : ""}${Number(r).toFixed(2)}R`);

export default function PolymarketPage() {
  const { data: poly } = useQuery<PolyData>({ queryKey: ["/api/polymarket/btc-live"] });
  const { data: book } = useQuery<PaperBook>({ queryKey: ["/api/polymarket/paper-book"] });
  const { data: monitor } = useQuery<any>({ queryKey: ["/api/brain-monitor"] });
  const lane = monitor?.lanes?.find((l: any) => l.lane === "polymarket");
  const wm = lane?.winMind;

  return (
    <div className="min-h-screen bg-gray-950 pb-24 text-white">
      <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-gray-800 bg-gray-900/80 px-4 py-3 backdrop-blur">
        <Link href="/kalshi"><button className="rounded-lg p-1.5 hover:bg-gray-800" aria-label="Back to Kalshi"><ArrowLeft className="h-4 w-4 text-gray-400" /></button></Link>
        <div>
          <h1 className="text-base font-bold leading-none">Polymarket</h1>
          <p className="mt-0.5 text-[11px] text-gray-500">Its own house — markets, paper book, brain lane, Win-Mind grades. Paper/shadow first; real money only after mastery + your tap.</p>
        </div>
        <Link href="/polymarket-engine" className="ml-auto flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-white/70 hover:text-white">
          Engine controls <ExternalLink className="h-3 w-3" />
        </Link>
      </div>

      <div className="mx-auto max-w-3xl space-y-4 px-4 pt-4">
        <VenueSelector current="polymarket" />

        {book?.loops?.stopped && (
          <section className="rounded-xl border border-amber-400/40 bg-amber-500/10 p-4">
            <p className="text-sm font-bold text-amber-200">⏸ Polymarket loops STOPPED</p>
            <p className="mt-1 text-xs text-amber-100/80">{book.loops.label}</p>
          </section>
        )}

        {/* Brain lane + Win-Mind summary (same source as Brain Monitor / Vault Home) */}
        <section className="rounded-xl border border-violet-400/30 bg-violet-500/5 p-4">
          <h2 className="flex items-center gap-2 text-sm font-bold"><Brain className="h-4 w-4 text-violet-300" /> Polymarket brain lane</h2>
          {lane ? (
            <>
              <p className="mt-1 text-sm">
                <span className="font-bold text-emerald-300">{lane.game.livePct}% to live</span>
                <span className="text-gray-400"> · {lane.grades24h} Win-Mind grades today / {lane.gradesTotal ?? 0} total · {lane.blocks24h} blocked · {lane.warns24h} warned · {lane.explores24h} explore tests</span>
              </p>
              <p className="mt-0.5 text-xs text-gray-400">⏱ {lane.game.etaLabel}</p>
              {lane.sources?.length > 0 && (
                <p className="mt-1 text-[11px] text-gray-500">Books: {lane.sources.map((x: any) => `${x.label} (${x.rows})`).join(" · ")} — {lane.sourceNote}</p>
              )}
              {lane.wired === false && <p className="mt-1 text-xs font-medium text-amber-300">Not wired yet — no outcomes recorded. The 0% here is source wiring, not the brain failing; Kalshi perps showing real % proves the monitor works.</p>}
              {wm && <p className="mt-1 text-xs text-violet-200">🧠 {wm.summaryLine}</p>}
              {wm?.recent?.length > 0 && (
                <ul className="mt-1 space-y-0.5 text-[11px] text-gray-400">
                  {wm.recent.slice(0, 3).map((r: any, i: number) => (
                    <li key={i}><span className="font-mono">{r.strategy}</span> {r.confluence != null ? `${r.confluence}/4 stacked` : ""} — {r.verdict}</li>
                  ))}
                </ul>
              )}
            </>
          ) : <p className="mt-1 text-sm text-gray-400">Loading brain lane…</p>}
        </section>

        {/* Markets list */}
        <section className="rounded-xl border border-gray-800 bg-gray-900/60 p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-bold">Markets</h2>
            {poly && <span className="text-xs text-gray-400">Sentiment {Math.round(poly.overallBullishScore)} — {poly.sentimentLabel}</span>}
          </div>
          {!poly ? <p className="mt-2 text-sm text-gray-400">Loading markets…</p>
            : poly.error ? <p className="mt-2 text-sm text-amber-300">Markets feed unavailable right now ({poly.error}) — paper book and brain below still read real.</p>
            : poly.markets.length === 0 ? <p className="mt-2 text-sm text-gray-400">No near-term markets returned right now.</p>
            : (
              <ul className="mt-2 divide-y divide-gray-800">
                {poly.markets.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-3 py-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm">{m.question}</p>
                      <p className="text-[11px] text-gray-500">
                        {m.endDate ? `ends ${new Date(m.endDate).toLocaleString()}` : "no end date"} · vol {Math.round(m.volume).toLocaleString()}{m.livePrice ? " · live price" : ""}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className={`text-sm font-bold ${m.yesProbability >= 50 ? "text-emerald-300" : "text-red-300"}`}>YES {Math.round(m.yesProbability)}¢</p>
                      <p className="text-[11px] text-gray-500">NO {Math.round(m.noProbability)}¢</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
        </section>

        {/* Paper / shadow book */}
        <section className="rounded-xl border border-gray-800 bg-gray-900/60 p-4">
          <h2 className="text-sm font-bold">Paper / shadow book</h2>
          {!book ? <p className="mt-2 text-sm text-gray-400">Loading book…</p> : (
            <>
              <p className={`mt-1 text-xs ${book.wired ? "text-gray-400" : "font-medium text-amber-300"}`}>{book.note}</p>
              <p className="mt-2 text-sm">
                {book.totals.trades} closed · {book.totals.winRate == null ? "—" : `${Math.round(book.totals.winRate * 100)}% wins`} · {fmtR(book.totals.avgR)} avg
                {book.totals.lastAt ? <span className="text-gray-500"> · last close {new Date(book.totals.lastAt).toLocaleString()}</span> : null}
              </p>
              {book.outcomes.length > 0 && (
                <ul className="mt-2 divide-y divide-gray-800">
                  {book.outcomes.slice(0, 10).map((o) => (
                    <li key={o.id} className="flex items-center justify-between gap-3 py-1.5 text-sm">
                      <span className="min-w-0 truncate"><span className="font-mono text-xs">{o.strategy}</span> {o.side ?? ""} {o.market_ref ?? ""} {o.paper ? <span className="rounded bg-amber-500/20 px-1 text-[10px] text-amber-300">PAPER</span> : null}</span>
                      <span className={`shrink-0 font-bold ${(o.r_multiple ?? 0) >= 0 ? "text-emerald-300" : "text-red-300"}`}>{fmtR(o.r_multiple)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {book.buckets.length > 0 && (
                <div className="mt-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Brain buckets — what it favors / avoids</p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {book.buckets.map((b) => (
                      <span key={`${b.dim}|${b.value}`} className={`rounded-full px-2 py-0.5 text-[11px] ${b.verdict === "avoid" ? "bg-red-500/20 text-red-300" : b.verdict === "favor" ? "bg-emerald-500/20 text-emerald-300" : "bg-gray-800 text-gray-400"}`}>
                        {b.dim}={b.value} · n={b.n} · {b.verdict}
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {book.blocks.length > 0 && (
                <div className="mt-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Recent brain blocks / warns / explores</p>
                  <ul className="mt-1 space-y-0.5 text-[11px] text-gray-400">
                    {book.blocks.slice(0, 5).map((b, i) => (
                      <li key={i}>{b.reason} · <span className="font-mono">{b.strategy}</span>{b.detail ? ` — ${b.detail}` : ""}</li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          )}
        </section>

        <BrainMonitorPanel />

        <p className="text-center text-xs text-gray-500">
          Same brain stack as <Link href="/kalshi" className="text-emerald-300 underline">Kalshi</Link> — pick your venue.
          Engine start/stop and keys live on <Link href="/polymarket-engine" className="text-emerald-300 underline">engine controls</Link>.
        </p>
      </div>
    </div>
  );
}
