import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

// Visual Guards setup (Dec 28, 2026): presentation-only primitives so the
// Guards & Trails page reads at a glance on a phone — traffic-light status,
// street headline, "what this mean / what happen next", progress bars to
// the proof floors, would-be stacked bars, known-vs-unknown bars. Raw rows
// live behind See details (closed by default). No gate, stamp, sizing, AI
// pool or live logic lives here; every number comes from the panel data.

export type GuardStatus = "protecting" | "unknown" | "choking";

const STATUS_META: Record<GuardStatus, { label: string; dot: string; chip: string }> = {
  protecting: { label: "Protecting", dot: "bg-emerald-400", chip: "bg-emerald-500/15 text-emerald-200 border-emerald-400/40" },
  unknown: { label: "Unknown yet", dot: "bg-amber-400", chip: "bg-amber-500/15 text-amber-200 border-amber-400/40" },
  choking: { label: "Choking or failing", dot: "bg-rose-400", chip: "bg-rose-500/15 text-rose-200 border-rose-400/40" },
};

export function StatusChip({ status }: { status: GuardStatus }) {
  const m = STATUS_META[status];
  return (
    <span className={`inline-flex items-center gap-1.5 shrink-0 px-2 py-0.5 rounded-full border text-[10px] font-bold ${m.chip}`} data-testid="guard-status-chip">
      <span className={`w-2 h-2 rounded-full ${m.dot} motion-safe:animate-pulse`} aria-hidden="true" />
      {m.label}
    </span>
  );
}

// Honest status from existing data only:
// - known = 0 (nothing stamped yet) -> unknown, never dressed as proof
// - would-be avgR >= +0.1 with resolved evidence -> mostly stops winners,
//   choking candidate; avgR <= -0.1 -> protecting (blocked trades lost)
// - otherwise unknown/mixed
export function statusFromEvidence(opts: {
  known?: number;
  resolved?: number;
  avgR?: number | null;
  failing?: boolean;
}): GuardStatus {
  if (opts.failing) return "choking";
  if (opts.known != null && opts.known <= 0) return "unknown";
  if (opts.avgR != null && (opts.resolved ?? 0) >= 10) {
    if (opts.avgR >= 0.1) return "choking";
    if (opts.avgR <= -0.1) return "protecting";
  }
  return "unknown";
}

export function VisualSummary({ status, headline, mean, next, icon }: {
  status: GuardStatus;
  headline: string;
  mean: string;
  next: string;
  icon?: ReactNode;
}) {
  return (
    <div className="rounded-xl bg-black/25 border border-white/10 px-3 py-2.5 mb-2" data-testid="guard-visual-summary">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {icon ? <span className="shrink-0 inline-flex motion-safe:animate-bounce" aria-hidden="true">{icon}</span> : null}
        <span className="min-w-0 flex-1 text-[13px] font-bold text-gray-100 leading-snug break-words">{headline}</span>
        <StatusChip status={status} />
      </div>
      <p className="text-[11px] leading-snug text-gray-300 mt-1.5 break-words"><b className="text-gray-100">What this mean:</b> {mean}</p>
      <p className="text-[11px] leading-snug text-gray-400 mt-0.5 break-words"><b className="text-gray-200">What happen next:</b> {next}</p>
    </div>
  );
}

export function ProgressBar({ label, value, floor, suffix }: {
  label: string;
  value: number;
  floor: number;
  suffix?: string;
}) {
  const pct = floor > 0 ? Math.min(100, Math.max(0, (value / floor) * 100)) : 0;
  const done = value >= floor && floor > 0;
  const [explain, setExplain] = useState(false);
  return (
    <div className="min-w-0" data-testid="guard-progress-bar">
      <button type="button" onClick={() => setExplain((e) => !e)} aria-expanded={explain}
        className="block w-full text-left" aria-label={`${label}: tap to explain the proof floor`}>
      <div className="flex flex-wrap items-baseline gap-x-2 text-[10px] tabular-nums">
        <span className="text-gray-400 break-words">{label}</span>
        <span className={`ml-auto font-bold ${done ? "text-emerald-300" : "text-gray-200"}`}>
          {value.toLocaleString()}/{floor.toLocaleString()}{suffix ? ` ${suffix}` : ""}
        </span>
      </div>
      <div className="h-2 rounded-full bg-white/10 overflow-hidden mt-0.5" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
        <div
          className={`h-full rounded-full transition-[width] duration-700 motion-reduce:transition-none ${done ? "bg-emerald-400" : "bg-amber-400"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      </button>
      {explain ? (
        <p className="text-[9px] text-sky-200 mt-0.5">
          Floor {floor.toLocaleString()} is the minimum graded sample before any claim.
          {done ? " Floor cleared — average and win rate decide next." : ` ${Math.max(0, floor - value).toLocaleString()} more graded needed. Under the floor, numbers are a label, not proof.`}
        </p>
      ) : null}
    </div>
  );
}

// Known vs unknown split — unknown stays visibly unknown, never hidden.
export function KnownBar({ label, known, total }: { label: string; known: number; total: number }) {
  const unknown = Math.max(0, total - known);
  const knownPct = total > 0 ? (known / total) * 100 : 0;
  return (
    <div className="min-w-0" data-testid="guard-known-bar">
      <div className="flex flex-wrap items-baseline gap-x-2 text-[10px] tabular-nums">
        <span className="text-gray-400 break-words">{label}</span>
        <span className="ml-auto text-gray-200 font-semibold">{known.toLocaleString()} known · {unknown.toLocaleString()} unknown</span>
      </div>
      <div className="flex h-2 rounded-full overflow-hidden bg-white/10 mt-0.5" aria-label={`${label}: ${known} known, ${unknown} unknown`}>
        <div className="bg-emerald-400 transition-[width] duration-700 motion-reduce:transition-none" style={{ width: `${knownPct}%` }} />
        <div className="bg-gray-600/70 flex-1" />
      </div>
    </div>
  );
}

// Would-be results of blocked trades: won / lost / expired stacked bar + avgR big.
export function WouldBeBar({ label, won, lost, expired, avgR }: {
  label: string;
  won: number;
  lost: number;
  expired: number;
  avgR: number | null;
}) {
  const total = won + lost + expired;
  const [detail, setDetail] = useState(false);
  if (total <= 0) return null;
  const seg = (n: number) => `${(n / total) * 100}%`;
  return (
    <div className="min-w-0" data-testid="guard-wouldbe-bar">
      <button type="button" onClick={() => setDetail((d) => !d)} aria-expanded={detail}
        className="block w-full text-left" aria-label={`${label} would-be chart: tap for details`}>
      <div className="flex flex-wrap items-baseline gap-x-2 text-[10px] tabular-nums">
        <span className="text-gray-300 font-semibold break-words">{label}</span>
        <span className="text-emerald-300">{won} won</span>
        <span className="text-rose-300">{lost} lost</span>
        {expired > 0 ? <span className="text-gray-400">{expired} expired flat</span> : null}
        {avgR != null ? (
          <span className={`ml-auto text-[13px] font-bold ${avgR >= 0.1 ? "text-rose-300" : avgR <= -0.1 ? "text-emerald-300" : "text-gray-200"}`}>
            {avgR >= 0 ? "+" : ""}{avgR.toFixed(2)}R
          </span>
        ) : null}
      </div>
      <div className="flex h-2.5 rounded-full overflow-hidden bg-white/10 mt-0.5" aria-label={`${label} would-be: ${won} won, ${lost} lost, ${expired} expired`}>
        <div className="bg-emerald-400 transition-[width] duration-700 motion-reduce:transition-none" style={{ width: seg(won) }} />
        <div className="bg-rose-400 transition-[width] duration-700 motion-reduce:transition-none" style={{ width: seg(lost) }} />
        <div className="bg-gray-500 transition-[width] duration-700 motion-reduce:transition-none" style={{ width: seg(expired) }} />
      </div>
      <div className="text-[9px] text-gray-500 mt-0.5">
        {avgR == null ? "Would-be average not scored yet."
          : avgR >= 0.1 ? "Blocked trades mostly would have won — this guard may be choking money. Proof first, then loosen."
          : avgR <= -0.1 ? "Blocked trades mostly would have lost — this guard is protecting the account."
          : "Mixed would-be results — leave this guard alone for now."}
      </div>
      </button>
      {detail ? (
        <p className="text-[9px] text-sky-200 mt-0.5">
          Tap read: {total.toLocaleString()} blocked trades scored against real prices after the block —
          {won} would have won, {lost} lost{expired ? `, ${expired} expired flat` : ""}.
          {avgR == null ? " Average R not scored yet." : ` Average ${avgR >= 0 ? "+" : ""}${avgR.toFixed(2)}R per blocked trade.`}
          {" "}Counterfactual only — no money moved on blocked trades.
        </p>
      ) : null}
    </div>
  );
}

// Relative fire-count bar (top guard = full width).
export function FireBar({ label, fires, max, delta }: { label: string; fires: number; max: number; delta?: number }) {
  const pct = max > 0 ? Math.max(2, (fires / max) * 100) : 0;
  return (
    <div className="min-w-0" data-testid="guard-fire-bar">
      <div className="flex flex-wrap items-baseline gap-x-2 text-[10px] tabular-nums">
        <span className="text-gray-300 break-words min-w-0">{label}</span>
        <span className="ml-auto font-bold text-gray-100">{fires.toLocaleString()}×</span>
        {delta != null ? (
          <span className={delta > 0 ? "text-amber-300" : delta < 0 ? "text-emerald-300" : "text-gray-500"}>
            {delta > 0 ? `▲ +${delta}` : delta < 0 ? `▼ ${delta}` : "— 0"} vs prior
          </span>
        ) : null}
      </div>
      <div className="h-1.5 rounded-full bg-white/10 overflow-hidden mt-0.5" aria-hidden="true">
        <div className="h-full bg-sky-400 rounded-full transition-[width] duration-700 motion-reduce:transition-none" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

// Grade separation meter: A-vs-C gap against the 0.2R bar.
export function GradeSepMeter({ gapR, barR = 0.2, working }: { gapR: number | null; barR?: number; working: boolean }) {
  if (gapR == null) return null;
  const pct = Math.min(100, Math.max(0, (Math.abs(gapR) / barR) * 100));
  return (
    <div className="min-w-0" data-testid="guard-grade-sep-meter">
      <div className="flex flex-wrap items-baseline gap-x-2 text-[10px] tabular-nums">
        <span className="text-gray-400">Grade separation (A vs C gap, bar {barR.toFixed(2)}R)</span>
        <span className={`ml-auto font-bold ${working ? "text-emerald-300" : "text-amber-200"}`}>{gapR >= 0 ? "+" : ""}{gapR.toFixed(3)}R</span>
      </div>
      <div className="relative h-2 rounded-full bg-white/10 overflow-hidden mt-0.5" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100} aria-label="Grade separation">
        <div className={`h-full rounded-full transition-[width] duration-700 motion-reduce:transition-none ${working ? "bg-emerald-400" : "bg-amber-400"}`} style={{ width: `${pct}%` }} />
      </div>
      <div className="text-[9px] text-gray-500 mt-0.5">{working ? "A grades clearly beat C — the grade is earning trust." : "A barely beats C — the grade is a label right now, not a filter."}</div>
    </div>
  );
}

export function SeeDetails({ children, label = "See details" }: { children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-300 px-2 py-1 rounded-full bg-white/5 border border-white/15"
        data-testid="guard-see-details"
      >
        {open ? "Hide details" : label}
        <ChevronDown className={`w-3.5 h-3.5 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open ? <div className="mt-2">{children}</div> : null}
    </div>
  );
}

export type ShadowCell = { key: string; n: number; winRate: number | null; avgR: number | null; meetsFloor: boolean };

// Top cells as mini bars to the floor, exact n + avgR kept on the row.
export function CellBars({ title, cells, floor, empty }: { title: string; cells: ShadowCell[]; floor: number; empty: string }) {
  const top = [...cells].sort((a, b) => b.n - a.n).slice(0, 4);
  return (
    <div className="min-w-0">
      <div className="text-[10px] font-semibold text-gray-300">{title} <span className="text-gray-500 font-normal">(floor {floor})</span></div>
      {!top.length ? (
        <div className="text-[10px] text-gray-500">{empty}</div>
      ) : (
        <div className="space-y-1.5 mt-1">
          {top.map((c) => (
            <div key={c.key}>
              <ProgressBar
                label={`${c.key} · avg ${c.avgR == null ? "—" : `${c.avgR >= 0 ? "+" : ""}${c.avgR.toFixed(2)}R`}${c.meetsFloor ? "" : " (thin)"}`}
                value={c.n}
                floor={floor}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
