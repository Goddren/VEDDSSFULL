import type { ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Send } from "lucide-react";

// Telegram Gold panel (Dec 21, 2026). The grading lane was server-only and
// invisible — no page, no status light. This makes it visible on the FX
// Paper Trading tab: connected or not, signals processed, graded record.
// Street plain-words copy; honest zeros pre-login, never demo data.

interface TelegramGoldStatus {
  wired: boolean;
  ownerLane: boolean;
  connected: boolean;
  state: string;
  reason: string | null;
  chats: string[];
  gradingLaneOn: boolean;
  killSwitchOff: boolean;
  hasSession: boolean;
  lastPollOkAt: string | null;
  lastError: string | null;
  lastSignalAt: string | null;
  signals: { processed: number; byStatus: Record<string, number> };
  trades: {
    open: number; closed: number; wins: number; losses: number; flat: number;
    winRate: number | null; totalR: number | null; avgR: number | null;
    totalPnl: number;
  };
  openPositions: any[];
  recentSignals: any[];
  note: string;
}

const STATUS_LABELS: Record<string, string> = {
  grading_opened: "graded",
  unparsed: "not a signal",
  incoherent: "levels backwards",
  no_stop_loss: "no stop loss",
  stale_signal: "too old",
  paper_off: "paper was off",
  duplicate_signal: "duplicate",
  concentration_cap: "3 already open",
  parsed: "parsed",
};

function fmtDateTime(v: string | null | undefined): string {
  if (!v) return "—";
  const d = new Date(v);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
function fmtR(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "—";
  return `${v > 0 ? "+" : ""}${v.toFixed(2)}R`;
}
function pnlClass(v: number | null | undefined): string {
  if (v == null || v === 0) return "text-gray-300";
  return v > 0 ? "text-emerald-300" : "text-rose-300";
}

function StatCard({ label, value, detail, valueClass = "text-gray-100" }: {
  label: string; value: ReactNode; detail: string; valueClass?: string;
}) {
  return (
    <div className="min-w-0 rounded-lg bg-black/20 px-2 py-1.5">
      <div className="text-[9px] font-bold uppercase tracking-wider text-gray-500">{label}</div>
      <div className={`mt-0.5 truncate text-sm font-bold tabular-nums ${valueClass}`}>{value}</div>
      <div className="mt-0.5 break-words text-[9px] leading-snug text-gray-500">{detail}</div>
    </div>
  );
}

export function TelegramGoldPanel({ className = "" }: { className?: string }) {
  const { data, isLoading, isError } = useQuery<TelegramGoldStatus>({
    queryKey: ["/api/telegram-gold/status"],
    refetchInterval: 60_000,
  });

  const trades = data?.trades;
  const byStatus = data?.signals?.byStatus ?? {};
  const skipped = Object.entries(byStatus)
    .filter(([status]) => status !== "grading_opened")
    .sort((a, b) => b[1] - a[1]);

  return (
    <section
      className={`overflow-hidden rounded-2xl border border-gray-800 bg-[#0D1117] p-5 ${className}`}
      data-testid="telegram-gold-panel"
    >
      <div className="flex flex-wrap items-start gap-x-3">
        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-300" aria-hidden="true">
          <Send className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="text-base font-bold leading-tight text-white">Telegram Gold — Signal Grading</h3>
            <span className="rounded-full border border-amber-400/30 bg-amber-500/15 px-1.5 py-px text-[8.5px] font-bold tracking-wide text-amber-300">
              SHADOW / SIMULATED
            </span>
            {data ? (
              <span className={`rounded-full px-1.5 py-px text-[8.5px] font-bold tracking-wide ${
                data.connected
                  ? "bg-emerald-500/15 text-emerald-300"
                  : "bg-white/5 text-gray-400"
              }`}>
                {data.connected ? "CONNECTED" : data.state.toUpperCase()}
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-xs leading-snug text-gray-500">
            Watches @{data?.chats?.[0] ?? "goldtradermo"} and grades every gold signal
            paper-only — entry, stop, target checked like our own trades. Real talk:
            it stays off until the Telegram login lands on the server. The FX paper
            toggle and the prop account stay untouched either way.
          </p>
          {data?.note ? (
            <p className={`mt-1 text-xs leading-snug ${data.connected ? "text-emerald-300/80" : "text-amber-300/90"}`}>
              {data.note}
              {!data.connected && data.reason ? ` (${data.reason})` : ""}
            </p>
          ) : null}
        </div>
      </div>

      {isLoading ? (
        <p className="mt-4 text-sm text-gray-500">Loading Telegram gold status…</p>
      ) : isError || !data ? (
        <p className="mt-4 text-sm text-rose-300">
          Couldn't load Telegram gold status — the lane itself is unaffected.
        </p>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <StatCard
              label="Signals processed"
              value={data.signals.processed}
              detail={data.lastSignalAt ? `last ${fmtDateTime(data.lastSignalAt)}` : "none recorded yet"}
            />
            <StatCard
              label="Graded record"
              value={trades ? `${trades.wins}W / ${trades.losses}L` : "—"}
              detail={trades
                ? `${trades.closed} closed${trades.winRate != null ? ` · ${Math.round(trades.winRate * 100)}% wins` : ""}`
                : "no graded trades"}
            />
            <StatCard
              label="Total R"
              value={fmtR(trades?.totalR)}
              detail={trades?.avgR != null ? `avg ${fmtR(trades.avgR)} a trade` : "R = profit vs stop risk"}
              valueClass={pnlClass(trades?.totalR)}
            />
            <StatCard
              label="Open grading"
              value={trades?.open ?? 0}
              detail={data.lastPollOkAt ? `last check ${fmtDateTime(data.lastPollOkAt)}` : "not checking yet"}
            />
          </div>

          {skipped.length > 0 ? (
            <p className="mt-3 text-[11px] leading-snug text-gray-500">
              Skipped on purpose:{" "}
              {skipped.map(([status, n]) => `${STATUS_LABELS[status] ?? status} ×${n}`).join(" · ")}
              {" "}— a signal only grades with a real stop loss, sane levels, and fresh timing.
            </p>
          ) : null}

          {data.openPositions.length > 0 ? (
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-gray-800 text-gray-500">
                    <th className="px-2 py-1.5 text-left">Open</th>
                    <th className="px-2 py-1.5 text-left">Dir</th>
                    <th className="px-2 py-1.5 text-right">Entry</th>
                    <th className="px-2 py-1.5 text-right">SL</th>
                    <th className="px-2 py-1.5 text-right">TP</th>
                    <th className="px-2 py-1.5 text-right">Opened</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-800/50">
                  {data.openPositions.map((t: any) => (
                    <tr key={t.id}>
                      <td className="px-2 py-1.5 font-mono font-bold text-white">{t.pair}</td>
                      <td className={`px-2 py-1.5 font-bold ${t.direction === "BUY" ? "text-emerald-400" : "text-red-400"}`}>{t.direction}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums text-gray-300">{t.entry_price?.toFixed(2)}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums text-red-400">{t.stop_loss?.toFixed(2) ?? "—"}</td>
                      <td className="px-2 py-1.5 text-right tabular-nums text-emerald-400">{t.take_profit?.toFixed(2) ?? "—"}</td>
                      <td className="px-2 py-1.5 text-right text-gray-500">{fmtDateTime(t.opened_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {data.recentSignals.length > 0 ? (
            <div className="mt-3 overflow-x-auto">
              <div className="mb-1 text-[10px] font-bold uppercase tracking-wider text-gray-400">
                Last signals processed
              </div>
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-gray-800 text-gray-500">
                    <th className="px-2 py-1.5 text-left">When</th>
                    <th className="px-2 py-1.5 text-left">Signal</th>
                    <th className="px-2 py-1.5 text-left">What happened</th>
                    <th className="px-2 py-1.5 text-right">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-800/50">
                  {data.recentSignals.map((s: any) => (
                    <tr key={s.id}>
                      <td className="px-2 py-1.5 text-gray-500">{fmtDateTime(s.created_at)}</td>
                      <td className="px-2 py-1.5 tabular-nums text-gray-300">
                        {s.direction
                          ? `${s.direction} ${s.pair ?? "XAUUSD"} @ ${s.entry_price?.toFixed(2) ?? "—"}`
                          : "—"}
                      </td>
                      <td className="px-2 py-1.5 text-gray-400">
                        {STATUS_LABELS[s.status] ?? s.status}
                        {s.trade_status === "open" ? " · still open" : ""}
                      </td>
                      <td className={`px-2 py-1.5 text-right font-bold tabular-nums ${pnlClass(s.r)}`}>
                        {s.trade_status === "closed" ? fmtR(s.r) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mt-3 text-xs text-gray-600">
              No signals processed yet — that's the honest zero until login lands.
              First graded signal is the proof it's alive.
            </p>
          )}
        </>
      )}
    </section>
  );
}
