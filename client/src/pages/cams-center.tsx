import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Video, RefreshCw, Brain, Eye } from "lucide-react";
import { useCamsCenter, type CamsCenterData } from "@/components/cams-center-card";
import CamsShareButton from "@/components/cams-share-button";
import BrainMark from "@/components/brain-mark";
import { useCountUp } from "@/components/vault-motion";

/* Cams Center — the monitoring wall (Dec 4, 2026).
   Spec: goals/veddbuild-app-and-content-studio-improvements/files/
   CAMS-CENTER-SPEC.md. One screen where Chris watches every engine
   practice-trade (paper + shadow) and what the brain is doing. READ-ONLY:
   no trade controls, no arming switches, no settings — flipping switches
   stays where it lives today. Every number comes from the lane's real
   table via GET /api/cams-center; a lane with nothing yet says so in
   plain words instead of dressing up fake zeros. Auto-refreshes every
   45 seconds while the tab is visible.
   Pop pass (Dec 4, 2026): the wall powers on panel by panel, each lane
   carries its own accent tint, scanning panels ping + sweep, numbers
   count up and tick when the payload actually changes, the activity
   pulse strip beats only on real event timestamps, and the Brain panel
   wears the working-brain mark whose tempo follows real brain
   activity. Motion dresses the data — it never invents any. */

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

/* Per-lane accent tints (pop pass, Dec 4, 2026) — low saturation over the
   cream/black/red DNA: Sol amber, Kalshi red, Crypto green (DeFi emerald,
   perps teal), FX blue, Brain purple. The accent drives the panel's
   border tint + glow, its ping ring, its sweep, and its dots on the
   activity pulse strip. Color follows the LANE, never the numbers. */
type Accent = { hex: string; soft: string };
const ACCENTS: Record<string, Accent> = {
  sol: { hex: "#f59e0b", soft: "rgba(245, 158, 11, 0.16)" },
  "kalshi-perps": { hex: "#f87171", soft: "rgba(248, 113, 113, 0.16)" },
  "crypto-defi": { hex: "#34d399", soft: "rgba(52, 211, 153, 0.16)" },
  "crypto-perps": { hex: "#2dd4bf", soft: "rgba(45, 212, 191, 0.16)" },
  fx: { hex: "#38bdf8", soft: "rgba(56, 189, 248, 0.16)" },
  brain: { hex: "#a78bfa", soft: "rgba(167, 139, 250, 0.16)" },
};
const ACCENT_DEFAULT: Accent = { hex: "#9ca3af", soft: "rgba(156, 163, 175, 0.14)" };
const accentOf = (id: string): Accent => ACCENTS[id] ?? ACCENT_DEFAULT;

/** Count-up counter — eases to the new value when the payload changes
 *  (vault-motion's hook jumps straight there under reduced motion). */
function CNum({ value }: { value: number }) {
  const n = useCountUp(value, true, 700);
  return <>{Math.round(n)}</>;
}

/** A live % that pops once when its value actually changed between
 *  refreshes — the tick is data (the number moved), never decoration. */
function TickPct({ value }: { value: number | null }) {
  const prev = useRef<number | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (prev.current != null && value != null && prev.current !== value) setTick((t) => t + 1);
    prev.current = value;
  }, [value]);
  if (value == null) return null;
  return (
    <span key={tick} className={`text-xs font-bold ${tick > 0 ? "cams-tick" : ""} ${value >= 0 ? "text-emerald-400" : "text-red-400"}`}>
      {fmtPct(value)} now
    </span>
  );
}

/** Keys (symbol|closedAt) that appeared since this section first
 *  rendered — those rows slide in; rows from the first paint don't. */
function useNewKeys(keys: string[]): Set<string> {
  const seen = useRef<Set<string> | null>(null);
  if (seen.current === null) {
    seen.current = new Set(keys);
    return new Set();
  }
  const fresh = new Set<string>();
  for (const k of keys) {
    if (!seen.current.has(k)) {
      fresh.add(k);
      seen.current.add(k);
    }
  }
  return fresh;
}

/** The activity pulse: one dot per REAL event in the last hour, placed
 *  by its payload timestamp and colored by its lane. Zero events → the
 *  strip idles with one slow dim sweep and says the wall is quiet —
 *  it never invents beats. */
function ActivityPulse({ panels }: { panels: Panel[] }) {
  const now = Date.now();
  const events: { at: number; accent: string; lane: string }[] = [];
  const push = (isoStr: string | null | undefined, accent: string, lane: string) => {
    if (!isoStr) return;
    const t = Date.parse(isoStr);
    if (Number.isFinite(t) && t <= now && now - t <= 3_600_000) events.push({ at: t, accent, lane });
  };
  for (const p of panels) {
    const accent = accentOf(p.id).hex;
    for (const b of p.books) {
      for (const r of b.recent) push(r.closedAt, accent, p.title);
      for (const o of b.open) push(o.openedAt, accent, p.title);
    }
    for (const s of p.subfeeds) push(s.latest?.closedAt, accent, p.title);
    for (const f of p.feed) push(f.at, accent, p.title);
  }
  events.sort((a, b) => a.at - b.at);
  const shown = events.slice(-40);
  return (
    <div className="mt-4 rounded-2xl border border-gray-800 bg-gray-900/60 px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-xs font-bold uppercase tracking-widest text-gray-500">Activity pulse — last hour</p>
        <p className="text-xs text-gray-400">
          {events.length > 0
            ? `${events.length} real event${events.length === 1 ? "" : "s"} across the wall`
            : "No events in the last hour — the wall is quiet right now"}
        </p>
      </div>
      <div className="relative h-6 mt-2 overflow-hidden rounded bg-gray-900/70">
        {events.length === 0 ? (
          <div className="cams-idle-sweep" />
        ) : (
          shown.map((e, i) => (
            <span
              key={i}
              title={`${e.lane} · ${fmtAgo(new Date(e.at).toISOString())}`}
              className="cams-pulse-dot absolute top-1/2 h-2 w-2 rounded-full"
              style={{
                left: `calc(${(((e.at - (now - 3_600_000)) / 3_600_000) * 100).toFixed(2)}% - 4px)`,
                marginTop: -4,
                backgroundColor: e.accent,
                animationDelay: `${(i % 5) * 0.3}s`,
              }}
            />
          ))
        )}
      </div>
      <div className="flex justify-between text-[10px] text-gray-600 mt-1">
        <span>60 min ago</span>
        <span>now</span>
      </div>
    </div>
  );
}
const RESULT_STYLE: Record<string, string> = {
  win: "text-emerald-400",
  loss: "text-red-400",
  flat: "text-gray-400",
};

function TotalsStrip({ totals }: { totals: Panel["totals"] }) {
  if (totals.resolved === 0 && totals.open === 0) return null;
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-400 mt-3">
      <span><span className="text-gray-200 font-bold num-slot"><CNum value={totals.open} /></span> open</span>
      <span><span className="text-gray-200 font-bold num-slot"><CNum value={totals.resolved} /></span> finished</span>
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

function BookSection({ book, accent }: { book: Book; accent: Accent }) {
  const fresh = useNewKeys(book.recent.map((t) => `${t.symbol}|${t.closedAt}`));
  if (book.totals.open === 0 && book.totals.resolved === 0) return null;
  return (
    <div className="mt-4">
      <p className="text-xs font-bold uppercase tracking-widest" style={{ color: accent.hex }}>{book.title}</p>
      <TotalsStrip totals={book.totals} />
      {book.open.length > 0 && (
        <ul className="mt-2 space-y-1.5">
          {book.open.map((t, i) => (
            <li key={i} className="flex items-baseline gap-2 text-sm">
              <span className="font-bold text-gray-100">{t.symbol}</span>
              {t.direction && <span className="text-xs text-gray-400">{t.direction}</span>}
              <span className="text-xs text-gray-500">@ {t.entryLabel ?? fmtPrice(t.entry)}</span>
              <TickPct value={t.currentPct} />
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
            <li key={i} className={`flex items-baseline gap-2 text-xs text-gray-400 ${fresh.has(`${t.symbol}|${t.closedAt}`) ? "cams-row-in" : ""}`}>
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

function PanelCard({ panel, index }: { panel: Panel; index: number }) {
  const accent = accentOf(panel.id);
  const panelStyle = {
    "--cams-accent": accent.hex,
    "--cams-accent-soft": accent.soft,
    animationDelay: `${index * 90}ms`,
    borderColor: accent.soft,
    boxShadow: `0 14px 44px -22px ${accent.hex}`,
  } as CSSProperties;
  return (
    <section
      style={panelStyle}
      className={`cams-panel-enter relative rounded-2xl border bg-gray-900/60 p-5 flex flex-col ${panel.status === "scanning" ? "cams-sweep" : ""}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {panel.id === "brain" && (
            <BrainMark size={38} tempo={panel.status === "scanning" ? "fast" : "idle"} className="text-purple-300" />
          )}
          <h2 className="font-extrabold leading-tight">{panel.title}</h2>
        </div>
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-gray-300 shrink-0">
          <span className={`inline-block h-2 w-2 rounded-full ${STATUS_DOT[panel.status]} ${panel.status === "scanning" ? "cams-ping" : ""}`} />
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
          {panel.books.map((b) => <BookSection key={b.id} book={b} accent={accent} />)}
          {panel.subfeeds.length > 0 && (
            <div className="mt-4 space-y-2">
              {panel.subfeeds.map((s) => (
                <div key={s.id} className="rounded-xl border border-gray-800 bg-gray-900/40 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold">{s.title}</p>
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-gray-300">
                      <span className={`inline-block h-2 w-2 rounded-full ${STATUS_DOT[s.status]} ${s.status === "scanning" ? "cams-ping" : ""}`} />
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
  /* Animations hold still while the tab is hidden — the poll already
     pauses off-tab (refetchIntervalInBackground: false); this extends
     the same visibility check to the CSS motion via data-paused. */
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    const onVis = () => setPaused(document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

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
    <div className="cams-root container mx-auto px-4 py-6 max-w-7xl" data-paused={paused}>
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
            <span className="text-gray-100 font-bold num-slot"><CNum value={data.lanesScanning} /></span> of {data.panels.length} lanes scanning now ·{" "}
            <span className="text-gray-100 font-bold num-slot"><CNum value={data.totalOpen} /></span> practice trades open across the wall
          </p>
          <ActivityPulse panels={data.panels} />
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 mt-4">
            {data.panels.map((p, i) => <PanelCard key={p.id} panel={p} index={i} />)}
          </div>
        </>
      )}
    </div>
  );
}
