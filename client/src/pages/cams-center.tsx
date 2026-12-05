import { Video, RefreshCw, Brain, Eye } from "lucide-react";
import { useCamsCenter, type CamsCenterData } from "@/components/cams-center-card";
import CamsShareButton from "@/components/cams-share-button";

/* Cams Center — the monitoring wall (Dec 4, 2026).
   Spec: goals/veddbuild-app-and-content-studio-improvements/files/
   CAMS-CENTER-SPEC.md. One screen where Chris watches every engine
   practice-trade (paper + shadow) and what the brain is doing. READ-ONLY:
   no trade controls, no arming switches, no settings — flipping switches
   stays where it lives today. Every number comes from the lane's real
   table via GET /api/cams-center; a lane with nothing yet says so in
   plain words instead of dressing up fake zeros. Auto-refreshes every
   45 seconds while the tab is visible. */

type Panel = CamsCenterData["panels"][number];
type Book = Panel["books"][number];

function fmtPrice(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "—";
  if (n >= 1000) return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (n >= 100) return n.toFixed(2);
  if (n >= 1) return n.toFixed(4).replace(/0+$/, "").replace(/\.$/, "");
  return n.toPrecision(3);
}
function fmtPct(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return `${n > 0 ? "+" : ""}${n.toFixed(1)}%`;
}
function fmtR(n: number | null): string {
  if (n == null || !Number.isFinite(n)) return "—";
  return `${n > 0 ? "+" : ""}${n.toFixed(2)}R`;
}
function fmtAge(ageMin: number | null): string {
  if (ageMin == null) return "";
  if (ageMin < 60) return `${ageMin}m old`;
  if (ageMin < 60 * 24) return `${Math.floor(ageMin / 60)}h ${ageMin % 60}m old`;
  return `${Math.floor(ageMin / (60 * 24))}d old`;
}
function fmtAgo(isoStr: string | null): string {
  if (!isoStr) return "never";
  const ms = Date.now() - Date.parse(isoStr);
  if (!Number.isFinite(ms)) return "never";
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "just now";
  if (min < 60) return `${min}m ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

const STATUS_DOT: Record<Panel["status"], string> = {
  scanning: "bg-emerald-400 motion-safe:animate-pulse",
  idle: "bg-amber-400",
  off: "bg-gray-500",
};
const RESULT_STYLE: Record<string, string> = {
  win: "text-emerald-400",
  loss: "text-red-400",
  flat: "text-gray-400",
};

function TotalsStrip({ totals }: { totals: Panel["totals"] }) {
  if (totals.resolved === 0 && totals.open === 0) return null;
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-400 mt-3">
      <span><span className="text-gray-200 font-bold">{totals.open}</span> open</span>
      <span><span className="text-gray-200 font-bold">{totals.resolved}</span> finished</span>
      {totals.winRatePct != null && (
        <span><span className="text-gray-200 font-bold">{totals.winRatePct}%</span> wins</span>
      )}
      {totals.avgR != null && (
        <span>avg <span className="text-gray-200 font-bold">{fmtR(totals.avgR)}</span></span>
      )}
      {totals.avgPct != null && (
        <span>avg <span className="text-gray-200 font-bold">{fmtPct(totals.avgPct)}</span></span>
      )}
    </div>
  );
}

function BookSection({ book }: { book: Book }) {
  if (book.totals.open === 0 && book.totals.resolved === 0) return null;
  return (
    <div className="mt-4">
      <p className="text-xs font-bold uppercase tracking-widest text-gray-500">{book.title}</p>
      <TotalsStrip totals={book.totals} />
      {book.open.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {book.open.map((t, i) => (
            <li key={i} className="flex items-baseline gap-2 text-sm">
              <span className="font-bold text-gray-100">{t.symbol}</span>
              {t.direction && <span className="text-xs text-gray-400">{t.direction}</span>}
              <span className="text-xs text-gray-500">@ {t.entryLabel ?? fmtPrice(t.entry)}</span>
              {t.currentPct != null && (
                <span className={`text-xs font-bold ${t.currentPct >= 0 ? "text-emerald-400" : "text-red-400"}`}>{fmtPct(t.currentPct)} now</span>
              )}
              {t.bestPct != null && <span className="text-xs text-gray-500">best {fmtPct(t.bestPct)}</span>}
              <span className="text-xs text-gray-600 ml-auto">{fmtAge(t.ageMin)}</span>
              {t.note && <span className="basis-full text-xs text-gray-500">{t.note}</span>}
            </li>
          ))}
        </ul>
      )}
      {book.recent.length > 0 && (
        <ul className="mt-2 space-y-1 border-t border-gray-800 pt-2">
          {book.recent.map((t, i) => (
            <li key={i} className="flex items-baseline gap-2 text-xs text-gray-400">
              <span className="font-semibold text-gray-300">{t.symbol}</span>
              {t.direction && <span>{t.direction}</span>}
              <span className={`font-bold ${RESULT_STYLE[t.result]}`}>
                {t.rMultiple != null ? fmtR(t.rMultiple) : fmtPct(t.returnPct)}
              </span>
              {t.exitReason && <span className="truncate">{t.exitReason}</span>}
              <span className="ml-auto text-gray-600">{fmtAgo(t.closedAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PanelCard({ panel }: { panel: Panel }) {
  return (
    <section className="rounded-2xl border border-gray-800 bg-gray-900/60 p-5 flex flex-col">
      <div className="flex items-start justify-between gap-3">
        <h2 className="font-extrabold leading-tight">{panel.title}</h2>
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-gray-300 shrink-0">
          <span className={`inline-block h-2 w-2 rounded-full ${STATUS_DOT[panel.status]}`} />
          {panel.statusLabel}
        </span>
      </div>
      <p className="text-xs text-gray-400 mt-1">{panel.subtitle}</p>
      <p className="text-[11px] text-gray-600 mt-1">Last activity: {fmtAgo(panel.lastActivityAt)}</p>

      <TotalsStrip totals={panel.totals} />

      {panel.empty ? (
        <p className="text-sm text-gray-400 mt-4 rounded-xl border border-gray-800 bg-gray-900/40 p-3">
          {panel.emptyNote ?? "No trades yet."}
        </p>
      ) : (
        <>
          {panel.books.map((b) => <BookSection key={b.id} book={b} />)}
          {panel.subfeeds.length > 0 && (
            <div className="mt-4 space-y-2">
              {panel.subfeeds.map((s) => (
                <div key={s.id} className="rounded-xl border border-gray-800 bg-gray-900/40 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold">{s.title}</p>
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-gray-300">
                      <span className={`inline-block h-2 w-2 rounded-full ${STATUS_DOT[s.status]}`} />
                      {s.statusLabel}
                    </span>
                  </div>
                  <TotalsStrip totals={s.totals} />
                  {s.latest ? (
                    <p className="text-xs text-gray-400 mt-1.5">
                      Latest: <span className="text-gray-200 font-semibold">{s.latest.symbol}</span>{" "}
                      <span className={`font-bold ${RESULT_STYLE[s.latest.result]}`}>
                        {s.latest.rMultiple != null ? fmtR(s.latest.rMultiple) : fmtPct(s.latest.returnPct)}
                      </span>
                      {s.latest.exitReason ? ` — ${s.latest.exitReason}` : ""} · {fmtAgo(s.latest.closedAt)}
                    </p>
                  ) : (
                    <p className="text-xs text-gray-500 mt-1.5">No finished trades yet in this lane.</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {panel.feed.length > 0 && (
        <div className="mt-4 border-t border-gray-800 pt-3">
          <p className="text-xs font-bold uppercase tracking-widest text-gray-500 flex items-center gap-1.5">
            <Brain className="h-3.5 w-3.5 text-purple-400" /> Brain on this lane
          </p>
          <ul className="mt-2 space-y-1.5">
            {panel.feed.map((f, i) => (
              <li key={i} className="text-xs text-gray-400">
                <span className="text-gray-500 font-semibold">{f.kind}:</span> {f.text}{" "}
                <span className="text-gray-600">· {fmtAgo(f.at)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {panel.stats.length > 0 && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3">
          {panel.stats.map((s) => (
            <span key={s.label} className="text-xs text-gray-400">
              {s.label}: <span className="text-gray-100 font-bold">{s.value}</span>
            </span>
          ))}
        </div>
      )}

      {panel.note && <p className="text-[11px] text-gray-500 mt-3">{panel.note}</p>}
    </section>
  );
}

export default function CamsCenterPage() {
  const { data, isLoading, isError, refetch, dataUpdatedAt } = useCamsCenter();

  if (isLoading) {
    return (
      <div className="container mx-auto px-4 py-10 max-w-3xl">
        <p className="text-gray-400">Loading the Cams Center…</p>
      </div>
    );
  }
  if (isError || !data) {
    return (
      <div className="container mx-auto px-4 py-10 max-w-3xl">
        <p className="text-gray-300 font-bold">The wall could not be loaded.</p>
        <p className="text-gray-400 text-sm mt-1">Give it a few seconds and try again — nothing here trades real money, so nothing is at risk.</p>
        <button type="button" onClick={() => refetch()} className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-gray-700 bg-gray-800/60 px-3 py-2 text-sm font-semibold">
          <RefreshCw className="h-4 w-4" /> Try again
        </button>
      </div>
    );
  }

  return (
    <div className="container mx-auto px-4 py-6 max-w-7xl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight flex items-center gap-2">
            <Video className="h-8 w-8 text-red-500" /> Cams Center
          </h1>
          <p className="text-gray-400 mt-1 max-w-2xl">
            Every engine practice-trading in one place — shadow and paper books on real prices,
            pretend money, plus what the brain blocked, scored, and learned. Watching only:
            this page changes nothing.
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <CamsShareButton referralCode={data.referralCode} />
          <p className="text-xs text-gray-500 flex items-center gap-1.5">
            <Eye className="h-3.5 w-3.5" />
            {data.enabled
              ? `Last updated ${dataUpdatedAt ? fmtAgo(new Date(dataUpdatedAt).toISOString()) : "just now"} · refreshes every ${data.refreshSec}s`
              : "Switched off"}
          </p>
        </div>
      </div>

      {!data.enabled ? (
        <div className="rounded-2xl border border-gray-800 bg-gray-900/60 p-6 mt-6">
          <p className="font-bold">The Cams Center is switched off right now.</p>
          <p className="text-sm text-gray-400 mt-1">The engines keep practicing either way — this wall is just the window, and the window is closed.</p>
        </div>
      ) : (
        <>
          <p className="text-sm text-gray-400 mt-4">
            <span className="text-gray-100 font-bold">{data.lanesScanning}</span> of {data.panels.length} lanes scanning now ·{" "}
            <span className="text-gray-100 font-bold">{data.totalOpen}</span> practice trades open across the wall
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 mt-4">
            {data.panels.map((p) => <PanelCard key={p.id} panel={p} />)}
          </div>
        </>
      )}
    </div>
  );
}
