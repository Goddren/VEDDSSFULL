import { useState } from "react";
import { Maximize2, X } from "lucide-react";
import type { LessonVisual, LessonVisualItem } from "@shared/academy-lesson-visuals";
import { SubjectImageDiagram } from "./subject-image";
import { SubjectSceneDiagram } from "./subject-scene";
import {
  chartSeriesForSubject, detectLessonSubjectScene, resolveLessonImageIds,
  type SubjectSceneKind,
} from "@shared/lesson-subject-scene";

/* Lesson concept visual (Dec 13, 2026) — Chris: visuals must depict the
   EXACT subject of the lesson and thoroughly explain it. Native SVG/React
   diagrams in the locked carousel style (cream, heavy black, red accents),
   driven by shared/academy-lesson-visuals.ts. Tap to full screen. */

const RED = "#E63B32";
const GREEN = "#1F9D63";
const INK = "#111111";
const GRAY = "#55585c";
const CREAM = "#FFF9EF";
const CARD = "#FAFAF7";
const LINE = "#ECECE6";
const COLS = [GREEN, RED, INK, "#F08A4B"];

function ItemCard({ item, i, big }: { item: LessonVisualItem; i: number; big?: boolean }) {
  return (
    <div className="flex-1 rounded-xl border-2 px-3 py-3 text-center" style={{ borderColor: LINE, background: CARD }}>
      <p className={`font-black leading-tight ${big ? "text-lg" : "text-sm"}`} style={{ color: COLS[i % COLS.length] }}>
        {item.value ?? item.label}
      </p>
      {item.value && <p className="font-black text-xs mt-0.5" style={{ color: INK }}>{item.label}</p>}
      <p className="font-semibold text-[11px] leading-snug mt-1" style={{ color: GRAY }}>{item.note}</p>
    </div>
  );
}

function FlowDiagram({ visual }: { visual: LessonVisual }) {
  return (
    <div className="flex flex-col sm:flex-row items-stretch gap-2">
      {visual.items.map((item, i) => (
        <div key={i} className="flex sm:flex-1 items-center gap-2">
          <ItemCard item={item} i={i} />
          {i < visual.items.length - 1 && (
            <span aria-hidden className="font-black text-lg shrink-0 rotate-90 sm:rotate-0" style={{ color: RED }}>→</span>
          )}
        </div>
      ))}
    </div>
  );
}

function CycleDiagram({ visual }: { visual: LessonVisual }) {
  const n = visual.items.length;
  const R = 150, cx = 260, cy = 190;
  return (
    <svg viewBox="0 0 520 380" className="w-full h-auto" role="img" aria-label={visual.heading}>
      <circle cx={cx} cy={cy} r={R} fill="none" stroke={LINE} strokeWidth="10" />
      <circle cx={cx} cy={cy} r="62" fill={INK} />
      <text x={cx} y={cy + 6} textAnchor="middle" fontWeight="900" fontSize="19" fill="#fff">
        {visual.center ?? "LOOP"}
      </text>
      {visual.items.map((item, i) => {
        const a = (i / n) * Math.PI * 2 - Math.PI / 2;
        const x = cx + R * Math.cos(a), y = cy + R * Math.sin(a);
        return (
          <g key={i}>
            <circle cx={x} cy={y} r="34" fill={COLS[i % COLS.length]} />
            <text x={x} y={y + 7} textAnchor="middle" fontWeight="900" fontSize="22" fill="#fff">{i + 1}</text>
            <text x={x} y={y + (y > cy ? 58 : -48)} textAnchor="middle" fontWeight="900" fontSize="19" fill={INK}>
              {item.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function ContrastDiagram({ visual }: { visual: LessonVisual }) {
  const [a, b] = visual.items;
  return (
    <div className="grid grid-cols-2 gap-3">
      {[a, b].map((item, i) => item && (
        <div key={i} className="rounded-xl border-2 px-4 py-5 text-center"
          style={{ borderColor: i === 0 ? RED : GREEN, background: i === 0 ? "#FDF0EF" : "#EDF7F1" }}>
          <p className="font-black text-2xl" style={{ color: i === 0 ? RED : GREEN }}>{i === 0 ? "✕" : "✓"}</p>
          <p className="font-black text-sm mt-1" style={{ color: INK }}>{item.label}</p>
          <p className="font-semibold text-[11px] leading-snug mt-1" style={{ color: GRAY }}>{item.note}</p>
        </div>
      ))}
    </div>
  );
}

function ScaleDiagram({ visual }: { visual: LessonVisual }) {
  const [a, b] = visual.items;
  return (
    <svg viewBox="0 0 640 330" className="w-full h-auto" role="img" aria-label={visual.heading}>
      <line x1="320" y1="60" x2="320" y2="270" stroke={INK} strokeWidth="10" strokeLinecap="round" />
      <line x1="110" y1="92" x2="530" y2="42" stroke={INK} strokeWidth="9" strokeLinecap="round" />
      <circle cx="320" cy="60" r="16" fill={RED} />
      <path d="M110 92 L60 190 M110 92 L160 190" stroke={GRAY} strokeWidth="5" />
      <path d="M40 190 A70 34 0 0 0 180 190 Z" fill={RED} />
      <path d="M530 42 L480 140 M530 42 L580 140" stroke={GRAY} strokeWidth="5" />
      <path d="M460 140 A70 34 0 0 0 600 140 Z" fill={GREEN} />
      <rect x="240" y="270" width="160" height="18" rx="9" fill={INK} />
      {a && <text x="110" y="252" textAnchor="middle" fontWeight="900" fontSize="21" fill={RED}>{a.label}</text>}
      {a && <text x="110" y="280" textAnchor="middle" fontWeight="600" fontSize="17" fill={GRAY}>{a.note}</text>}
      {b && <text x="530" y="202" textAnchor="middle" fontWeight="900" fontSize="21" fill={GREEN}>{b.label}</text>}
      {b && <text x="530" y="230" textAnchor="middle" fontWeight="600" fontSize="17" fill={GRAY}>{b.note}</text>}
    </svg>
  );
}

function FunnelDiagram({ visual }: { visual: LessonVisual }) {
  const n = visual.items.length;
  return (
    <div className="flex flex-col items-center gap-1.5">
      {visual.items.map((item, i) => (
        <div key={i} className="rounded-lg px-4 py-2.5 text-center"
          style={{ width: `${100 - i * (52 / Math.max(1, n - 1))}%`, background: COLS[i % COLS.length] }}>
          <p className="font-black text-sm text-white leading-tight">{item.label}</p>
          <p className="font-semibold text-[11px] text-white/85 leading-snug">{item.note}</p>
        </div>
      ))}
    </div>
  );
}

function TimelineDiagram({ visual }: { visual: LessonVisual }) {
  return (
    <div>
      <div className="relative mx-2 mt-6 mb-2 h-2 rounded-full" style={{ background: LINE }}>
        <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: "100%", background: `linear-gradient(90deg, ${GREEN}, ${RED})` }} />
        {visual.items.map((_, i) => (
          <span key={i} className="absolute -top-[7px] w-[22px] h-[22px] rounded-full border-4 border-white"
            style={{ left: `calc(${(i / Math.max(1, visual.items.length - 1)) * 100}% - 11px)`, background: COLS[i % COLS.length] }} />
        ))}
      </div>
      <div className="flex gap-2 mt-4">
        {visual.items.map((item, i) => <ItemCard key={i} item={item} i={i} />)}
      </div>
    </div>
  );
}

function AnatomyDiagram({ visual }: { visual: LessonVisual }) {
  return (
    <div className="flex flex-col gap-2">
      {visual.items.map((item, i) => (
        <div key={i} className="flex items-center gap-3 rounded-xl border-2 px-4 py-3"
          style={{ borderColor: LINE, background: CARD, marginLeft: `${i * 14}px` }}>
          <span className="font-black text-lg shrink-0 w-7 h-7 rounded-full text-white flex items-center justify-center"
            style={{ background: COLS[i % COLS.length] }}>{i + 1}</span>
          <div>
            <p className="font-black text-sm leading-tight" style={{ color: INK }}>{item.label}</p>
            <p className="font-semibold text-[11px] leading-snug" style={{ color: GRAY }}>{item.note}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

function GaugeDiagram({ visual }: { visual: LessonVisual }) {
  const segs = [RED, "#F08A4B", "#F2C94C", "#7BC47F", GREEN];
  return (
    <div>
      <div className="flex h-6 rounded-full overflow-hidden">
        {segs.map((c) => <div key={c} className="flex-1" style={{ background: c }} />)}
      </div>
      <div className="flex gap-2 mt-3">
        {visual.items.map((item, i) => <ItemCard key={i} item={item} i={i} />)}
      </div>
    </div>
  );
}

function DialsDiagram({ visual }: { visual: LessonVisual }) {
  return (
    <div className="flex gap-2">
      {visual.items.map((item, i) => {
        const deg = 35 + i * 55;
        const a = ((180 - deg) * Math.PI) / 180;
        const nx = 110 + 62 * Math.cos(a), ny = 108 - 62 * Math.sin(a);
        return (
          <div key={i} className="flex-1 rounded-xl border-2 px-2 py-3 text-center" style={{ borderColor: LINE, background: CARD }}>
            <svg viewBox="0 0 220 128" className="w-full h-auto" aria-hidden>
              <path d="M22 108 A88 88 0 0 1 198 108" fill="none" stroke="#E1E1E5" strokeWidth="20" strokeLinecap="round" />
              <line x1="110" y1="108" x2={nx} y2={ny} stroke={INK} strokeWidth="9" strokeLinecap="round" />
              <circle cx="110" cy="108" r="13" fill={COLS[i % COLS.length]} />
            </svg>
            <p className="font-black text-xs" style={{ color: INK }}>{item.label}</p>
            <p className="font-black text-sm" style={{ color: RED }}>{item.value}</p>
            <p className="font-semibold text-[11px] leading-snug" style={{ color: GRAY }}>{item.note}</p>
          </div>
        );
      })}
    </div>
  );
}

function GuardrailDiagram({ visual }: { visual: LessonVisual }) {
  const [calm, rail, drop] = visual.items;
  const G = 250;
  const figure = (cx: number, col: string) => (
    <g stroke={col} strokeLinecap="round">
      <circle cx={cx} cy={G - 96} r="20" fill={col} stroke="none" />
      <line x1={cx} y1={G - 74} x2={cx} y2={G - 30} strokeWidth="11" />
      <line x1={cx} y1={G - 30} x2={cx - 22} y2={G} strokeWidth="10" />
      <line x1={cx} y1={G - 30} x2={cx + 24} y2={G} strokeWidth="10" />
      <line x1={cx} y1={G - 64} x2={cx + 38} y2={G - 46} strokeWidth="9" />
    </g>
  );
  return (
    <svg viewBox="0 0 880 380" className="w-full h-auto" role="img" aria-label={visual.heading}>
      <rect x="610" y={G} width="270" height={380 - G} fill={RED} opacity="0.10" />
      <path d={`M0 ${G} H610 V380 H0 Z`} fill="#EFEFE9" />
      <line x1="0" y1={G} x2="610" y2={G} stroke={INK} strokeWidth="6" />
      <line x1="610" y1={G} x2="610" y2="380" stroke={INK} strokeWidth="6" />
      {[478, 540, 600].map((px) => <rect key={px} x={px - 7} y={G - 108} width="14" height="108" rx="6" fill={INK} />)}
      <rect x="462" y={G - 120} width="152" height="24" rx="12" fill={RED} />
      <rect x="462" y={G - 74} width="152" height="17" rx="8" fill={RED} opacity="0.65" />
      {figure(150, GREEN)}
      {calm && <text x="150" y={G - 176} textAnchor="middle" fontWeight="900" fontSize="29" fill={GREEN}>{calm.label}</text>}
      {calm && <text x="150" y={G - 146} textAnchor="middle" fontWeight="600" fontSize="23" fill={GRAY}>{calm.note}</text>}
      {rail && <text x="614" y={G - 176} textAnchor="end" fontWeight="900" fontSize="29" fill={RED}>{rail.label}</text>}
      {rail && <text x="614" y={G - 146} textAnchor="end" fontWeight="600" fontSize="23" fill={GRAY}>{rail.note}</text>}
      {drop && <text x="745" y={G + 56} textAnchor="middle" fontWeight="900" fontSize="30" fill={RED}>{drop.label}</text>}
      {drop && <text x="745" y={G + 92} textAnchor="middle" fontWeight="600" fontSize="22" fill={GRAY}>{drop.note}</text>}
    </svg>
  );
}

function ChartDiagram({ visual, lessonTitle }: { visual: LessonVisual; lessonTitle?: string }) {
  // Per-subject candles (Chris, Dec 20, 2026): an order block returns
  // to the block, a session breakout ranges then breaks, stop orders
  // sit flat between triggers — never one hardcoded series for all.
  const series = chartSeriesForSubject(
    `${lessonTitle || ""} ${visual.heading} ${visual.caption} ${visual.items.map((i) => i.label).join(" ")}`);
  const closes = series.closes;
  const W = 880, H = 400, top = 90, bottom = 34;
  const y = (p: number) => ((top - p) / (top - bottom)) * H;
  const cw = W / closes.length;
  const [res, price, sup, risk] = visual.items;
  const level = (p: number, col: string, item?: LessonVisualItem, ly?: number) => item && (
    <g>
      <line x1="0" y1={y(p)} x2={W} y2={y(p)} stroke={col} strokeWidth="4" strokeDasharray="10 8" />
      <text x="8" y={ly ?? y(p) - 14} fontWeight="900" fontSize="28" fill={col}>
        {item.label} — {item.note}
      </text>
    </g>
  );
  const last = closes[closes.length - 1];
  return (
    <div data-chart-variant={series.variant}>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img"
        aria-label="Example chart for this lesson's subject, with its own levels. Approximate example, not a live signal.">
        {series.zone && (
          <rect x="0" y={y(series.zone[1])} width={W} height={Math.max(y(series.zone[0]) - y(series.zone[1]), 8)} fill="#F2C94C" opacity="0.20" />
        )}
        <rect x="0" y={y(80)} width={W} height={y(74) - y(80)} fill={RED} opacity="0.08" />
        <rect x="0" y={y(54)} width={W} height={y(46) - y(54)} fill={GREEN} opacity="0.10" />
        {closes.map((c, i) => {
          const o = i === 0 ? c - 3 : closes[i - 1];
          const x = i * cw + cw / 2;
          const col = c >= o ? GREEN : RED;
          const hi = Math.max(o, c) + 3 + (series.wickUp?.[i] ?? 0);
          const lo = Math.min(o, c) - 3 - (series.wickDown?.[i] ?? 0);
          return (
            <g key={i}>
              <line x1={x} y1={y(hi)} x2={x} y2={y(lo)} stroke={col} strokeWidth="4" />
              <rect x={x - cw * 0.29} y={y(Math.max(o, c))} width={cw * 0.58}
                height={Math.max(6, Math.abs(y(o) - y(c)))} fill={col} rx="3" />
            </g>
          );
        })}
        {level(77, RED, res)}
        {level(50, GREEN, sup, y(50) + 42)}
        {level(43, INK, risk, y(43) + 42)}
        <circle cx={W - 30} cy={y(last)} r="11" fill={INK} />
        {price && <text x={W - 30} y={y(last) - 24} textAnchor="end" fontWeight="900" fontSize="27" fill={INK}>{price.label}</text>}
      </svg>
      <p className="font-semibold text-[11px] mt-1" style={{ color: GRAY }}>
        Example illustration of this subject, approximate levels — not a live signal.
      </p>
    </div>
  );
}

function SplitDiagram({ visual }: { visual: LessonVisual }) {
  return (
    <div>
      <div className="flex h-12 rounded-xl overflow-hidden">
        {visual.items.map((item, i) => (
          <div key={i} className="flex items-center justify-center font-black text-white text-sm"
            style={{ width: `${Number(item.value ?? 0)}%`, background: COLS[i % COLS.length] }}>
            {item.value}%
          </div>
        ))}
      </div>
      <div className="flex gap-2 mt-3">
        {visual.items.map((item, i) => <ItemCard key={i} item={item} i={i} />)}
      </div>
    </div>
  );
}

function LayersDiagram({ visual }: { visual: LessonVisual }) {
  return (
    <div className="flex flex-col items-center gap-1.5">
      {visual.items.map((item, i) => (
        <div key={i} className="rounded-lg px-4 py-3 text-center border-2"
          style={{
            width: `${72 + i * (28 / Math.max(1, visual.items.length - 1))}%`,
            borderColor: COLS[i % COLS.length],
            background: i === visual.items.length - 1 ? INK : CARD,
          }}>
          <p className="font-black text-sm leading-tight" style={{ color: i === visual.items.length - 1 ? "#fff" : INK }}>{item.label}</p>
          <p className="font-semibold text-[11px] leading-snug" style={{ color: i === visual.items.length - 1 ? "#c9ccd1" : GRAY }}>{item.note}</p>
        </div>
      ))}
    </div>
  );
}

function NetworkDiagram({ visual }: { visual: LessonVisual }) {
  const n = visual.items.length;
  const cx = 300, cy = 190, R = 145;
  return (
    <svg viewBox="0 0 600 380" className="w-full h-auto" role="img" aria-label={visual.heading}>
      {visual.items.map((_, i) => {
        const a = (i / n) * Math.PI * 2 - Math.PI / 2;
        return <line key={i} x1={cx} y1={cy} x2={cx + R * Math.cos(a)} y2={cy + R * Math.sin(a)} stroke={LINE} strokeWidth="6" />;
      })}
      <circle cx={cx} cy={cy} r="58" fill={INK} />
      <text x={cx} y={cy + 6} textAnchor="middle" fontWeight="900" fontSize="18" fill="#fff">{visual.center ?? "HUB"}</text>
      {visual.items.map((item, i) => {
        const a = (i / n) * Math.PI * 2 - Math.PI / 2;
        const x = cx + R * Math.cos(a), y = cy + R * Math.sin(a);
        return (
          <g key={i}>
            <circle cx={x} cy={y} r="40" fill={COLS[i % COLS.length]} />
            <text x={x} y={y + 6} textAnchor="middle" fontWeight="900" fontSize="16" fill="#fff">{item.label}</text>
            <text x={x} y={y + (y > cy ? 62 : -52)} textAnchor="middle" fontWeight="600" fontSize="16" fill={GRAY}>{item.note}</text>
          </g>
        );
      })}
    </svg>
  );
}

/* Subject scenes that override the generic diagram type: the same
   guardrail figure used to serve privacy, the 1% rule, insurance,
   ethics, wallet, news and compliance (Dec 20 trace). Each subject
   now draws itself. Plain type mechanisms (flow, cycle, funnel…)
   keep their existing diagrams — those already show how it works. */
const SUBJECT_OVERRIDES = new Set<SubjectSceneKind>([
  "position-size", "tilt-meter", "journal-page", "profit-split-close",
  "invite-network", "risk-one-percent", "privacy-lock",
  "insurance-umbrella", "ethics-redlines", "wallet-vault",
  "news-filter", "guardrail-shield", "gauge",
]);

export function LessonDiagram({ visual, lessonTitle }: { visual: LessonVisual; lessonTitle?: string }) {
  // Real subject picture wins: actual candlestick pattern / chart
  // pattern / indicator drawing, never the generic diagram. imageId
  // was never set in the data (0/219) — derive it from the lesson
  // title + heading so chart lessons draw the real pattern.
  const imageIds = resolveLessonImageIds(lessonTitle, visual);
  if (imageIds.length >= 2) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-image-id={imageIds.join("+")}>
        {imageIds.slice(0, 2).map((id) => <SubjectImageDiagram key={id} imageId={id} />)}
      </div>
    );
  }
  if (imageIds.length === 1) {
    return <div data-image-id={imageIds[0]}><SubjectImageDiagram imageId={imageIds[0]} /></div>;
  }
  const routed = detectLessonSubjectScene({
    title: lessonTitle, heading: visual.heading, caption: visual.caption,
    type: visual.type, items: visual.items,
  });
  if (SUBJECT_OVERRIDES.has(routed.scene)) {
    return (
      <SubjectSceneDiagram scene={routed.scene} items={visual.items}
        heading={visual.heading} center={visual.center} variant="light" />
    );
  }
  switch (visual.type) {
    case "flow": return <FlowDiagram visual={visual} />;
    case "cycle": return <CycleDiagram visual={visual} />;
    case "contrast": return <ContrastDiagram visual={visual} />;
    case "scale": return <ScaleDiagram visual={visual} />;
    case "funnel": return <FunnelDiagram visual={visual} />;
    case "timeline": return <TimelineDiagram visual={visual} />;
    case "anatomy": return <AnatomyDiagram visual={visual} />;
    case "gauge": return <GaugeDiagram visual={visual} />;
    case "dials": return <DialsDiagram visual={visual} />;
    case "guardrail": return <GuardrailDiagram visual={visual} />;
    case "chart": return <ChartDiagram visual={visual} lessonTitle={lessonTitle} />;
    case "split": return <SplitDiagram visual={visual} />;
    case "layers": return <LayersDiagram visual={visual} />;
    case "network": return <NetworkDiagram visual={visual} />;
  }
}

function VisualCard({ visual, lessonTitle }: { visual: LessonVisual; lessonTitle: string }) {
  return (
    <div className="rounded-2xl border-2 px-4 py-4 sm:px-6 sm:py-5" style={{ background: CREAM, borderColor: LINE }}>
      <p className="font-black uppercase tracking-widest text-[10px]" style={{ color: RED }}>
        See it — {lessonTitle}
      </p>
      <h3 className="font-black text-lg leading-tight mt-1" style={{ color: INK }}>{visual.heading}</h3>
      <div className="mt-4"><LessonDiagram visual={visual} lessonTitle={lessonTitle} /></div>
      <p className="font-semibold text-sm leading-relaxed mt-4" style={{ color: "#33373b" }}>{visual.caption}</p>
    </div>
  );
}

export function LessonVisualBlock({ visual, lessonTitle }: { visual: LessonVisual; lessonTitle: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="mb-6">
      <button type="button" onClick={() => setOpen(true)} className="block w-full text-left relative"
        aria-label={`Open concept visual full screen: ${visual.heading}`}>
        <VisualCard visual={visual} lessonTitle={lessonTitle} />
        <span className="absolute top-3 right-3 rounded-full bg-black/70 text-white p-1.5">
          <Maximize2 className="w-3.5 h-3.5" />
        </span>
      </button>
      <p className="text-xs text-gray-500 mt-2">
        The subject in one picture — tap it to see it full screen, then read the cards and sections under it.
      </p>
      {open && (
        <div className="fixed inset-0 z-[100] bg-black/90 flex items-center justify-center p-4 overflow-y-auto"
          onClick={() => setOpen(false)} role="dialog" aria-modal="true" aria-label={visual.heading}>
          <button type="button" onClick={() => setOpen(false)} aria-label="Close"
            className="absolute top-4 right-4 rounded-full bg-white/10 text-white p-2">
            <X className="w-5 h-5" />
          </button>
          <div className="w-full max-w-3xl" onClick={(e) => e.stopPropagation()}>
            <VisualCard visual={visual} lessonTitle={lessonTitle} />
          </div>
        </div>
      )}
    </div>
  );
}
