import { useQuery } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Loader2, AlertCircle } from "lucide-react";

/**
 * ORB formation chart — opened by tapping an ORB AUTO SIGNAL card in the
 * AI Strategy Feed. Draws today's M5 candles with the opening-range box,
 * the breakout/retest, and the signal's entry / stop / target levels, plus
 * a plain-words explainer of the formation. Read-only; polls while open so
 * the setup updates live. Kill switch (server): ORB_SIGNAL_CHART=off.
 */

export interface OrbSignalLevels {
  symbol: string;
  direction: "BUY" | "SELL";
  entry: number;
  orbHigh: number;
  orbLow: number;
  sl: number;
  tp1: number;
  aiScore?: number;
}

interface OrbCandle { t: number; o: number; h: number; l: number; c: number; v: number }
interface OrbChartResponse {
  symbol: string;
  candles: OrbCandle[];
  state: {
    orbHigh: number; orbLow: number; range: number;
    breakoutDir: "BUY" | "SELL" | null; retestActive: boolean;
    phase: "no_range" | "awaiting_breakout" | "breakout" | "retest";
    currentPrice: number;
  };
  fetchedAt: string;
}

/** Parse levels out of an ORB AUTO SIGNAL feed message (pre-details cards). */
export function parseOrbSignalMessage(message: string): OrbSignalLevels | null {
  const m = message.match(
    /ORB AUTO SIGNAL \[(\w+)\]: (BUY|SELL) — retest at ([\d.]+) \| ORB ([\d.]+)–([\d.]+) \| SS AI (\d+)\/100 \| SL ([\d.]+) TP1 ([\d.]+)/
  );
  if (!m) return null;
  return {
    symbol: m[1],
    direction: m[2] as "BUY" | "SELL",
    entry: parseFloat(m[3]),
    orbLow: parseFloat(m[4]),
    orbHigh: parseFloat(m[5]),
    aiScore: parseInt(m[6], 10),
    sl: parseFloat(m[7]),
    tp1: parseFloat(m[8]),
  };
}

const PHASE_LABEL: Record<OrbChartResponse["state"]["phase"], string> = {
  no_range: "Range not set yet",
  awaiting_breakout: "Inside the box — waiting for the break",
  breakout: "Broke out — watching for the retest",
  retest: "Retest — the setup is live",
};

function fmt(price: number): string {
  return price >= 100 ? price.toFixed(2) : price.toFixed(5).replace(/0$/, "");
}

function nyTimeLabel(epochSec: number): string {
  return new Date(epochSec * 1000).toLocaleTimeString("en-US", {
    timeZone: "America/New_York", hour: "numeric", minute: "2-digit", hour12: false,
  });
}

function OrbChartSvg({ data, levels }: { data: OrbChartResponse; levels: OrbSignalLevels }) {
  const candles = data.candles;
  const W = 720, H = 420, padL = 6, padR = 96, padT = 14, padB = 30;
  const plotW = W - padL - padR, plotH = H - padT - padB;

  const prices = [
    ...candles.flatMap(c => [c.h, c.l]),
    levels.orbHigh, levels.orbLow, levels.entry, levels.sl, levels.tp1,
    data.state.currentPrice,
  ].filter(p => p > 0);
  let min = Math.min(...prices), max = Math.max(...prices);
  const pad = (max - min) * 0.07 || max * 0.001;
  min -= pad; max += pad;
  const y = (p: number) => padT + (1 - (p - min) / (max - min)) * plotH;
  const slot = plotW / Math.max(candles.length, 1);
  const x = (i: number) => padL + slot * (i + 0.5);
  const bodyW = Math.max(2, slot * 0.62);

  // Opening-range window: today's 9:30–9:45 AM New York candles.
  const orbIdx = candles
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => {
      const label = nyTimeLabel(c.t);
      const [h, m] = label.split(":").map(Number);
      return h === 9 && m >= 30 && m < 45;
    })
    .map(({ i }) => i);
  const bandX1 = orbIdx.length ? x(orbIdx[0]) - slot / 2 : null;
  const bandX2 = orbIdx.length ? x(orbIdx[orbIdx.length - 1]) + slot / 2 : null;

  const levelLine = (price: number, color: string, label: string, dash = "6 4") => (
    <g key={label}>
      <line x1={padL} x2={padL + plotW} y1={y(price)} y2={y(price)}
        stroke={color} strokeWidth={1.4} strokeDasharray={dash} opacity={0.9} />
      <text x={padL + plotW + 6} y={y(price) + 4} fill={color} fontSize={13} fontFamily="monospace">
        {label}
      </text>
      <text x={padL + plotW + 6} y={y(price) + 19} fill={color} fontSize={12} fontFamily="monospace" opacity={0.75}>
        {fmt(price)}
      </text>
    </g>
  );

  const timeTicks = candles
    .map((c, i) => ({ c, i }))
    .filter(({ i }) => i % 12 === 0);

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto rounded-xl bg-gray-950/80 border border-gray-800" role="img"
      aria-label={`${levels.symbol} opening range breakout chart`}>
      {/* ORB box */}
      {bandX1 !== null && bandX2 !== null && (
        <rect x={bandX1} y={y(levels.orbHigh)} width={bandX2 - bandX1}
          height={Math.max(2, y(levels.orbLow) - y(levels.orbHigh))}
          fill="#a855f7" opacity={0.16} />
      )}
      {bandX1 !== null && (
        <text x={bandX1 + 2} y={y(levels.orbHigh) - 5} fill="#c084fc" fontSize={12}>
          9:30–9:45 AM box
        </text>
      )}

      {/* Candles */}
      {candles.map((c, i) => {
        const up = c.c >= c.o;
        const color = up ? "#10b981" : "#f43f5e";
        const top = y(Math.max(c.o, c.c)), bottom = y(Math.min(c.o, c.c));
        return (
          <g key={c.t}>
            <line x1={x(i)} x2={x(i)} y1={y(c.h)} y2={y(c.l)} stroke={color} strokeWidth={1.2} />
            <rect x={x(i) - bodyW / 2} y={top} width={bodyW}
              height={Math.max(1.5, bottom - top)} fill={color} rx={0.5} />
          </g>
        );
      })}

      {/* Levels */}
      {levelLine(levels.tp1, "#34d399", "TARGET")}
      {levelLine(levels.orbHigh, "#c084fc", "ORB HIGH")}
      {levelLine(levels.entry, "#22d3ee", "ENTRY")}
      {levelLine(levels.orbLow, "#c084fc", "ORB LOW")}
      {levelLine(levels.sl, "#fb7185", "STOP")}

      {/* Current price */}
      {data.state.currentPrice > 0 && (
        <g>
          <line x1={padL} x2={padL + plotW} y1={y(data.state.currentPrice)} y2={y(data.state.currentPrice)}
            stroke="#f8fafc" strokeWidth={1} strokeDasharray="2 3" opacity={0.65} />
          <text x={padL + plotW + 6} y={y(data.state.currentPrice) + 4} fill="#f8fafc" fontSize={12} fontFamily="monospace">
            NOW {fmt(data.state.currentPrice)}
          </text>
        </g>
      )}

      {/* Time axis (New York) */}
      {timeTicks.map(({ c, i }) => (
        <text key={c.t} x={x(i)} y={H - 8} fill="#64748b" fontSize={12} textAnchor="middle" fontFamily="monospace">
          {nyTimeLabel(c.t)}
        </text>
      ))}
    </svg>
  );
}

export function OrbSignalChartDialog({
  levels, open, onClose,
}: {
  levels: OrbSignalLevels | null;
  open: boolean;
  onClose: () => void;
}) {
  const { data, isLoading, isError } = useQuery<OrbChartResponse>({
    queryKey: [`/api/orb/chart?symbol=${levels?.symbol ?? ""}`],
    enabled: open && !!levels,
    refetchInterval: open ? 15000 : false,
  });

  if (!levels) return null;
  const buy = levels.direction === "BUY";
  const rr = Math.abs(levels.entry - levels.sl) > 0
    ? (Math.abs(levels.tp1 - levels.entry) / Math.abs(levels.entry - levels.sl)).toFixed(1)
    : "—";

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-2xl max-h-[92vh] overflow-y-auto bg-gray-900 border-purple-500/30">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 flex-wrap text-white">
            <span className="font-mono">{levels.symbol}</span>
            <Badge className={buy ? "bg-emerald-500/20 text-emerald-400" : "bg-red-500/20 text-red-400"}>
              {levels.direction}
            </Badge>
            <span className="text-sm text-purple-300">Opening Range Breakout</span>
            {levels.aiScore != null && (
              <span className="text-yellow-400 text-xs font-bold">SS AI {levels.aiScore}/100</span>
            )}
          </DialogTitle>
          <DialogDescription className="text-gray-400">
            The formation behind the signal, on the chart. Updates every 15 seconds while open.
          </DialogDescription>
        </DialogHeader>

        {isLoading && (
          <div className="py-16 text-center text-gray-500">
            <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-purple-400" />
            <p className="text-sm">Loading the chart…</p>
          </div>
        )}
        {isError && (
          <div className="py-12 text-center text-gray-400">
            <AlertCircle className="w-6 h-6 mx-auto mb-2 text-red-400" />
            <p className="text-sm">Couldn't load candle data for {levels.symbol} right now. The levels below are still the ones the engine flagged.</p>
          </div>
        )}
        {data && (
          <>
            <div className="flex items-center gap-2 flex-wrap">
              <Badge variant="outline" className="border-purple-500/40 text-purple-300">
                {PHASE_LABEL[data.state.phase]}
              </Badge>
              <span className="text-[11px] text-gray-500">Times are New York. 5-minute candles.</span>
            </div>
            <OrbChartSvg data={data} levels={levels} />
            {data.state.phase === "no_range" && (
              <p className="text-xs text-amber-300/90">
                Today's opening range hasn't set yet — the box forms 9:30–9:45 AM New York time. The lines on the chart are the levels from the signal you tapped.
              </p>
            )}
          </>
        )}

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
          {[
            { label: "Entry (retest)", value: fmt(levels.entry), cls: "text-cyan-300" },
            { label: "Stop", value: fmt(levels.sl), cls: "text-rose-300" },
            { label: "Target", value: fmt(levels.tp1), cls: "text-emerald-300" },
            { label: "Reward : risk", value: `${rr} : 1`, cls: "text-white" },
          ].map((cell) => (
            <div key={cell.label} className="rounded-xl bg-gray-800/50 border border-gray-700/40 px-2 py-2.5">
              <p className="text-[10px] uppercase tracking-wide text-gray-500">{cell.label}</p>
              <p className={`font-mono font-bold text-sm ${cell.cls}`}>{cell.value}</p>
            </div>
          ))}
        </div>

        <div className="space-y-2 text-sm leading-relaxed text-gray-300">
          <p>
            <span className="text-purple-300 font-semibold">What you're looking at:</span>{" "}
            ORB means Opening Range Breakout. The first 15 minutes after New York opens
            (9:30–9:45 AM ET) draw a box — that's the purple band. The play is simple:
            price breaks out of the box, then comes back to retest the edge it broke.
            If that edge holds, the move usually keeps going.
          </p>
          <p>
            <span className="text-purple-300 font-semibold">This setup:</span>{" "}
            {levels.symbol} broke {buy ? "above the top" : "below the bottom"} of the box
            ({fmt(levels.orbLow)}–{fmt(levels.orbHigh)}), then pulled back to retest it at{" "}
            {fmt(levels.entry)}. That's the moment the engine flagged
            {levels.aiScore != null ? `, and the SS AI scored it ${levels.aiScore}/100` : ""}.
          </p>
          <p>
            <span className="text-purple-300 font-semibold">The levels:</span>{" "}
            the stop at {fmt(levels.sl)} sits just {buy ? "under" : "over"} the box — if price
            falls back through it, the idea is wrong and you're out. The target at{" "}
            {fmt(levels.tp1)} pays about {rr}× the risk.
          </p>
          <p className="text-xs text-gray-500">
            A setup is not a promise. Price can fake the breakout and run the other way —
            that's exactly what the stop is for. Trading can lose money; the controls exist
            so one wrong idea doesn't take the account with it.
          </p>
        </div>
      </DialogContent>
    </Dialog>
  );
}
