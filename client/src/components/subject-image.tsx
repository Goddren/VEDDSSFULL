import {
  subjectImageById, type SubjectImage, type SubjectLabel,
} from "@shared/subject-images";

/* Real subject picture (Dec 13, 2026) — actual candlestick pattern /
   chart pattern / indicator drawing from shared/subject-images.ts,
   same specs the canvas exporter draws. Locked style. */

const RED = "#E63B32";
const GREEN = "#1F9D63";
const INK = "#111111";
const GRAY = "#55585c";
const LINE = "#ECECE6";
const ORANGE = "#F08A4B";

const W = 880, H = 460, PADX = 56, TOP = 64, BOT = 56;
const Y = (p: number) => TOP + ((100 - p) / 100) * (H - TOP - BOT);

function Label({ l, x, y, anchor = "middle" }: { l: SubjectLabel; x: number; y: number; anchor?: string }) {
  return (
    <text x={x} y={y} textAnchor={anchor as any} fontWeight="800" fontSize="23" fill={INK}>
      {l.text}
    </text>
  );
}

function Candlesticks({ img, progress = 1 }: { img: Extract<SubjectImage, { kind: "candlestick" }>; progress?: number }) {
  const n = img.candles.length;
  const slot = (W - PADX * 2) / Math.max(n, 3);
  const bw = Math.min(92, slot * 0.52);
  const cx = (i: number) => PADX + slot * (i + 0.5) + (n < 3 ? slot * (3 - n) / 2 : 0);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`${img.name} candlestick pattern`}>
      {img.candles.map(([o, h, l, c], i) => {
        const hot = img.highlight.includes(i);
        const col = c >= o ? GREEN : RED;
        const x = cx(i);
        return (
          <g key={i} opacity={(i + 1) / n <= progress + 0.001 ? (hot ? 1 : 0.45) : 0.08} style={{ transition: 'opacity .5s ease' }}>
            {hot && (
              <rect x={x - slot / 2 + 6} y={TOP - 26} width={slot - 12} height={H - TOP - BOT + 52}
                rx="18" fill={col} opacity="0.08" stroke={col} strokeWidth="3" strokeDasharray="8 7" />
            )}
            <line x1={x} y1={Y(h)} x2={x} y2={Y(l)} stroke={col} strokeWidth={hot ? 7 : 5} />
            <rect x={x - bw / 2} y={Y(Math.max(o, c))} width={bw}
              height={Math.max(7, Math.abs(Y(o) - Y(c)))} fill={col} rx="4" />
          </g>
        );
      })}
      {img.labels.map((l, i) => {
        const [o, h, lo, c] = img.candles[l.at] ?? img.candles[0];
        const price = l.anchor === "high" ? h : l.anchor === "low" ? lo : l.anchor === "open" ? o : c;
        const above = l.anchor === "high" || l.anchor === "close";
        const x = Math.min(W - 190, Math.max(190, cx(l.at)));
        return (
          <g key={i}>
            <line x1={cx(l.at)} y1={Y(price)} x2={x} y2={Y(price) + (above ? -34 : 40)}
              stroke={GRAY} strokeWidth="2.5" strokeDasharray="4 5" />
            <Label l={l} x={x} y={Y(price) + (above ? -44 : 66)} />
          </g>
        );
      })}
    </svg>
  );
}

function ChartPattern({ img }: { img: Extract<SubjectImage, { kind: "chart-pattern" }> }) {
  const X = (f: number) => PADX + f * (W - PADX * 2);
  const pts = img.points.map(([f, p]) => `${X(f)},${Y(p)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`${img.name} chart pattern`}>
      {img.neckline != null && (
        <g>
          <line x1={PADX} y1={Y(img.neckline)} x2={W - PADX} y2={Y(img.neckline)}
            stroke={RED} strokeWidth="4" strokeDasharray="12 9" />
          <text x={W - PADX} y={Y(img.neckline) - 14} textAnchor="end" fontWeight="900" fontSize="24" fill={RED}>
            NECKLINE
          </text>
        </g>
      )}
      <polyline points={pts} fill="none" stroke={INK} strokeWidth="8" strokeLinejoin="round" strokeLinecap="round" />
      {img.points.map(([f, p], i) => (
        <circle key={i} cx={X(f)} cy={Y(p)} r="9" fill={i % 2 ? RED : GREEN} stroke="#fff" strokeWidth="3" />
      ))}
      {img.labels.map((l, i) => (
        <Label key={i} l={l} x={Math.min(W - 200, Math.max(200, X(l.at)))}
          y={Y(l.y ?? 50) + ((l.y ?? 50) >= 55 ? -34 : 52)} />
      ))}
    </svg>
  );
}

function poly(values: number[], x0: number, w: number, yTop: number, yBot: number, lo: number, hi: number) {
  return values.map((v, i) =>
    `${x0 + (i / Math.max(1, values.length - 1)) * w},${yTop + ((hi - v) / (hi - lo)) * (yBot - yTop)}`).join(" ");
}

function Indicator({ img }: { img: Extract<SubjectImage, { kind: "indicator" }> }) {
  const hasPanel = !!img.panel;
  const priceBot = hasPanel ? 268 : H - BOT;
  const all = [...img.price, ...(img.overlays ?? []).flatMap((o) => o.values),
    ...(img.levels ?? []).map((l) => l.y)];
  const lo = Math.min(...all) - 6, hi = Math.max(...all) + 6;
  const cols = [ORANGE, RED, INK];
  const X = (f: number) => PADX + f * (W - PADX * 2);
  const PY = (p: number) => TOP + ((hi - p) / (hi - lo)) * (priceBot - TOP);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={`${img.name} indicator`}>
      {(img.levels ?? []).map((l, i) => (
        <g key={i}>
          <line x1={PADX} y1={PY(l.y)} x2={W - PADX} y2={PY(l.y)} stroke={i === 3 ? RED : GRAY}
            strokeWidth="3" strokeDasharray="10 8" />
          <text x={W - PADX} y={PY(l.y) - 8} textAnchor="end" fontWeight="800" fontSize="22"
            fill={i === 3 ? RED : GRAY}>{l.label}</text>
        </g>
      ))}
      {(img.overlays ?? []).map((o, i) => (
        <g key={o.name}>
          <polyline points={poly(o.values, PADX, W - PADX * 2, TOP, priceBot, lo, hi)}
            fill="none" stroke={cols[i % 3]} strokeWidth="5" strokeDasharray={o.dashed ? "12 8" : undefined} />
          <text x={PADX + 6} y={TOP + 6 + i * 30} fontWeight="900" fontSize="22" fill={cols[i % 3]}>
            {o.name.toUpperCase()}
          </text>
        </g>
      ))}
      <polyline points={poly(img.price, PADX, W - PADX * 2, TOP, priceBot, lo, hi)}
        fill="none" stroke={INK} strokeWidth="7" strokeLinejoin="round" strokeLinecap="round" />
      {img.panel && (() => {
        const pTop = 308, pBot = H - 44;
        const vals = img.panel.values;
        const pLo = img.panel.zero ? -Math.max(...vals.map(Math.abs)) - 6
          : img.panel.guides ? 0 : 0;
        const pHi = img.panel.guides ? 100 : Math.max(...vals) + 8;
        const YY = (v: number) => pTop + ((pHi - v) / (pHi - pLo)) * (pBot - pTop);
        return (
          <g>
            <line x1={PADX} y1={pTop - 14} x2={W - PADX} y2={pTop - 14} stroke={LINE} strokeWidth="4" />
            <text x={PADX + 6} y={pTop + 16} fontWeight="900" fontSize="22" fill={GRAY}>{img.panel.name}</text>
            {(img.panel.guides ?? []).map(([g, label]) => (
              <g key={label}>
                <line x1={PADX} y1={YY(g)} x2={W - PADX} y2={YY(g)} stroke={RED} strokeWidth="3" strokeDasharray="10 8" />
                <text x={W - PADX} y={YY(g) - 8} textAnchor="end" fontWeight="800" fontSize="21" fill={RED}>{label}</text>
              </g>
            ))}
            {img.panel.zero && (
              <line x1={PADX} y1={YY(0)} x2={W - PADX} y2={YY(0)} stroke={GRAY} strokeWidth="3" />
            )}
            {img.panel.bars
              ? vals.map((v, i) => {
                  const bw = (W - PADX * 2) / vals.length;
                  const base = img.panel!.zero ? YY(0) : pBot;
                  return <rect key={i} x={PADX + i * bw + bw * 0.18} y={Math.min(YY(v), base)}
                    width={bw * 0.64} height={Math.max(4, Math.abs(base - YY(v)))}
                    fill={v >= 0 ? GREEN : RED} rx="3" />;
                })
              : <polyline points={poly(vals, PADX, W - PADX * 2, pTop, pBot, pLo, pHi)}
                  fill="none" stroke={RED} strokeWidth="6" strokeLinejoin="round" />}
          </g>
        );
      })()}
      {img.labels.map((l, i) => (
        <Label key={i} l={l} x={Math.min(W - 230, Math.max(230, X(l.at)))}
          y={(l.y ?? 50) <= 30 && hasPanel ? H - 14 : Math.max(34, PY(Math.min(hi, (l.y ?? 60) + 14)))} />
      ))}
    </svg>
  );
}

function Lines({ img }: { img: Extract<SubjectImage, { kind: "lines" }> }) {
  const X = (f: number) => PADX + f * (W - PADX * 2);
  const cols = [GREEN, RED, INK];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label={img.name}>
      <line x1={PADX} y1={TOP - 20} x2={PADX} y2={H - BOT} stroke={GRAY} strokeWidth="4" />
      <line x1={PADX} y1={H - BOT} x2={W - PADX} y2={H - BOT} stroke={GRAY} strokeWidth="4" />
      <text x={PADX + 10} y={TOP - 34} fontWeight="800" fontSize="22" fill={GRAY}>{img.yLabel}</text>
      <text x={W - PADX} y={H - 16} textAnchor="end" fontWeight="800" fontSize="22" fill={GRAY}>{img.xLabel}</text>
      {img.series.map((s, i) => (
        <g key={s.name}>
          <polyline points={s.points.map(([f, p]) => `${X(f)},${Y(p)}`).join(" ")}
            fill="none" stroke={cols[i % 3]} strokeWidth="8" strokeLinejoin="round"
            strokeDasharray={s.dashed ? "14 9" : undefined} />
          <text x={X(s.points[s.points.length - 1][0]) - 8} y={Y(s.points[s.points.length - 1][1]) - 18}
            textAnchor="end" fontWeight="900" fontSize="25" fill={cols[i % 3]}>{s.name}</text>
        </g>
      ))}
      {img.labels.map((l, i) => (
        <Label key={i} l={l} x={Math.min(W - 240, Math.max(240, X(l.at)))} y={Y(l.y ?? 50)} />
      ))}
    </svg>
  );
}

export function SubjectImageDiagram({ imageId, progress = 1 }: { imageId: string; progress?: number }) {
  const img = subjectImageById(imageId);
  if (!img) return null;
  return (
    <div>
      <p className="font-black text-center text-base" style={{ color: INK }}>
        {img.name}
        {img.kind === "candlestick" && (
          <span style={{ color: img.bias === "bullish" ? GREEN : img.bias === "bearish" ? RED : GRAY }}>
            {" "}· {img.bias}
          </span>
        )}
      </p>
      {img.kind === "candlestick" && <Candlesticks img={img} progress={progress} />}
      {img.kind === "chart-pattern" && <ChartPattern img={img} />}
      {img.kind === "indicator" && <Indicator img={img} />}
      {img.kind === "lines" && <Lines img={img} />}
      {"signal" in img && img.signal && <p className="font-bold text-xs text-center text-white/85 px-2">{img.signal}</p>}
      <p className="font-semibold text-[11px] text-center" style={{ color: GRAY }}>
        Example illustration of the pattern — not a live signal.
      </p>
    </div>
  );
}
