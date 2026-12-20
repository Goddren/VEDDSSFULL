import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import {
  buildBreakdownSteps, pickBreakdownVisual, pickStepVisual, seekFractionForStep,
  stepIndexForProgress, BREAKDOWN_VISUAL_LABELS,
  buildNarrationCues, buildNarrationChapters, cueIndexForProgress,
  chapterIndexForProgress, buildExplainerScene, activeScenePart, extractPercentSplit,
  type ExplainerScene,
  type BreakdownSection, type BreakdownStep, type BreakdownVisual,
  type NarrationSegment,
} from "@shared/lesson-breakdown";
import { ListenButton } from "@/components/listen-button";
import { fetchStreetAudio, type StreetRef } from "@/components/street-listen";
import { buildStreetSegments } from "@shared/street-narration";
import { SubjectImageDiagram } from "@/components/subject-image";
import { detectSubjectImage, planSubjectImages } from "@shared/subject-images";

/* Lesson-level animated breakdown (Chris, Dec 18, 2026) — Seminar
   Study style: EVERY concept gets its own mechanism visual, never
   one wheel repeated. Candles teach chart lessons, a network teaches
   duplication/commission, a meter teaches token caps, a shield
   teaches guarding, stairs teach the journey, and so on (see
   pickBreakdownVisual in @shared/lesson-breakdown). Steps light up
   in order, synced to the lesson's G-voice audio; tap any step/node
   and the audio seeks there. G-voice audio only — never robotic device speech. Steps come from the
   lesson's own sections/takeaways — never invented copy. */

const GOLD = "#f5b921", GREEN = "#2fbf71", RED = "#e5484d";
const DIM = "rgba(255,255,255,.28)", FAINT = "rgba(255,255,255,.55)";
const TRANS = { transition: "all .45s ease" } as const;

type VisualProps = {
  steps: BreakdownStep[];
  step: number;
  title: string;
  /** Current sentence subject — candle shape follows what is explained. */
  subjectText?: string;
  centerLabel?: string;
  onStep: (i: number) => void;
};

/** Node fill by progress: done = green, active = gold, ahead = dim. */
function nodeFill(i: number, step: number) {
  return i < step ? GREEN : i === step ? GOLD : "rgba(255,255,255,.06)";
}
function nodeStroke(i: number, step: number) {
  return i === step ? "#fff" : i < step ? GREEN : DIM;
}
function nodeText(i: number, step: number) {
  return i <= step ? "#111" : FAINT;
}
function short(s: string, n = 11) {
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
}

/* 1 — Candle map: candles print left to right, entry line, target
   zone up top, stop zone below. Chart lessons look like a chart. */
function CandleVisual({ steps, step, title, subjectText, onStep }: VisualProps) {
  const n = steps.length;
  // Subject shape: doji = tiny body/long wicks, hammer = long lower
  // wick, engulfing = small then big body, breakout = range then jump.
  const t = `${title} ${subjectText || ""}`.toLowerCase();
  const closes = /doji/.test(t) ? [132, 130, 133, 131, 132, 130]
    : /hammer|hanging/.test(t) ? [96, 92, 94, 90, 92, 88]
    : /engulfing/.test(t) ? [140, 132, 148, 112, 104, 92]
    : /breakout|flag|pennant|triangle|wedge/.test(t) ? [138, 140, 136, 138, 104, 82]
    : /double top|head and shoulders/.test(t) ? [104, 84, 112, 82, 118, 140]
    : /double bottom|cup/.test(t) ? [140, 152, 138, 150, 118, 96]
    : [150, 138, 146, 118, 104, 84];
  const wick = /doji/.test(t) ? 34 : /hammer|hanging/.test(t) ? 8 : 12;
  const wickDown = /hammer|hanging/.test(t) ? 52 : wick;
  return (
    <svg viewBox="0 0 320 210" className="w-full max-w-md mx-auto" role="img" aria-label="Candle map breakdown">
      <rect x="8" y="18" width="304" height="34" fill="rgba(47,191,113,.13)" />
      <text x="14" y="32" fill={GREEN} fontSize="9" fontWeight="800">TARGET ZONE</text>
      <rect x="8" y="162" width="304" height="30" fill="rgba(229,72,77,.13)" />
      <text x="14" y="176" fill={RED} fontSize="9" fontWeight="800">STOP ZONE</text>
      <line x1="8" y1="132" x2="312" y2="132" stroke={GOLD} strokeDasharray="5 4" strokeWidth="1.5" />
      <text x="268" y="126" fill={GOLD} fontSize="9" fontWeight="800">ENTRY</text>
      {steps.map((s, i) => {
        const x = 34 + i * (252 / Math.max(1, n - 1));
        const close = closes[Math.min(i, closes.length - 1)];
        const open = i === 0 ? 158 : closes[i - 1];
        const up = close < open;
        const lit = i <= step;
        const col = !lit ? DIM : up ? GREEN : RED;
        const top = Math.min(open, close), h = /doji/.test(t) ? 5 : Math.max(10, Math.abs(open - close));
        return (
          <g key={i} onClick={() => onStep(i)} className="cursor-pointer" style={TRANS} opacity={lit ? 1 : 0.45}>
            <line x1={x} y1={top - wick} x2={x} y2={top + h + wickDown} stroke={col} strokeWidth="2" style={TRANS} />
            <rect x={x - 11} y={top} width="22" height={h} rx="3" fill={i === step ? GOLD : col} stroke={i === step ? "#fff" : col} strokeWidth={i === step ? 2.5 : 1} style={TRANS} />
            <text x={x} y="206" textAnchor="middle" fontSize="8.5" fontWeight="700" fill={i === step ? GOLD : FAINT}>{short(s.label, 10)}</text>
          </g>
        );
      })}
    </svg>
  );
}

/* 2 — Pipeline: chevron blocks, work flows left to right. */
function PipelineVisual({ steps, step, onStep }: VisualProps) {
  const n = steps.length, w = 304 / n;
  return (
    <svg viewBox="0 0 320 190" className="w-full max-w-md mx-auto" role="img" aria-label="Pipeline breakdown">
      {steps.map((s, i) => {
        const x = 8 + i * w;
        return (
          <g key={i} onClick={() => onStep(i)} className="cursor-pointer">
            <path d={`M${x} 55 L${x + w - 12} 55 L${x + w} 95 L${x + w - 12} 135 L${x} 135 L${x + 12} 95 Z`}
              fill={nodeFill(i, step)} stroke={nodeStroke(i, step)} strokeWidth={i === step ? 2.5 : 1.5} style={TRANS} />
            <text x={x + w / 2 + 3} y="90" textAnchor="middle" fontSize="13" fontWeight="900" fill={nodeText(i, step)}>{i + 1}</text>
            <text x={x + w / 2 + 3} y="106" textAnchor="middle" fontSize="8" fontWeight="700" fill={nodeText(i, step)}>{short(s.label, 9)}</text>
            {i < step && <text x={x + w / 2 + 3} y="150" textAnchor="middle" fontSize="11" fill={GREEN}>✓</text>}
          </g>
        );
      })}
      <text x="160" y="178" textAnchor="middle" fontSize="9" fill={FAINT}>work flows this way →</text>
    </svg>
  );
}

/* 3 — Network: you in the middle, branches multiply outward. */
function NetworkVisual({ steps, step, title, centerLabel, onStep }: VisualProps) {
  const cx = 160, cy = 100;
  const ring = steps.slice(1);
  return (
    <svg viewBox="0 0 320 210" className="w-full max-w-md mx-auto" role="img" aria-label="Network breakdown">
      {ring.map((s, j) => {
        const i = j + 1;
        const a = (j / Math.max(1, ring.length)) * Math.PI * 2 - Math.PI / 2;
        const x = cx + Math.cos(a) * 112, y = cy + Math.sin(a) * 74;
        return (
          <g key={i}>
            <line x1={cx} y1={cy} x2={x} y2={y} stroke={i <= step ? GREEN : DIM} strokeWidth={i <= step ? 2.5 : 1.2} strokeDasharray={i <= step ? "" : "3 4"} style={TRANS} />
            {/* second-generation dots appear once the branch is lit */}
            {i <= step && [0.55, 0.8].map((t, k) => (
              <circle key={k} cx={cx + Math.cos(a + (k ? 0.35 : -0.35)) * 112 * t + Math.cos(a) * 26}
                cy={cy + Math.sin(a + (k ? 0.35 : -0.35)) * 74 * t + Math.sin(a) * 18}
                r="4" fill={GREEN} opacity="0.65" style={TRANS} />
            ))}
            <g onClick={() => onStep(i)} className="cursor-pointer">
              <circle cx={x} cy={y} r={i === step ? 25 : 21} fill={nodeFill(i, step)} stroke={nodeStroke(i, step)} strokeWidth={i === step ? 2.5 : 1.5} style={TRANS} />
              <text x={x} y={y + 3.5} textAnchor="middle" fontSize="8.5" fontWeight="700" fill={nodeText(i, step)}>{short(s.label, 10)}</text>
            </g>
          </g>
        );
      })}
      <g onClick={() => onStep(0)} className="cursor-pointer">
        <circle cx={cx} cy={cy} r="34" fill={step === 0 ? GOLD : "rgba(245,185,33,.16)"} stroke={GOLD} strokeWidth="2.5" style={TRANS} />
        <text x={cx} y={cy - 1} textAnchor="middle" fontSize="10" fontWeight="900" fill={step === 0 ? "#111" : GOLD}>
          {short((centerLabel || title).split(/\s+/).slice(0, 2).join(" ").toUpperCase(), 14)}
        </text>
        <text x={cx} y={cy + 13} textAnchor="middle" fontSize="8" fill={step === 0 ? "#111" : FAINT}>YOU START IT</text>
      </g>
    </svg>
  );
}

/* 4 — Meter/gauge: subject-specific. Confidence lessons render the
   lesson's OWN % zones (40-55 / 56-74 / 75-95) as a gauge; budget
   renders its split; token/cap lessons fill toward the cap. Never
   a generic template with the title swapped. */
function MeterVisual({ steps, step, title, onStep }: VisualProps) {
  const n = steps.length;
  const text = [title, ...steps.map((x) => `${x.heading} ${x.body}`)].join(" ");
  const ranges = [...text.matchAll(/(\d{1,3})\s*[-–]\s*(\d{1,3})\s*%/g)]
    .map((m) => [Number(m[1]), Number(m[2])] as const)
    .filter(([a, b], i, arr) => b > a && arr.findIndex(([x, y]) => x === a && y === b) === i)
    .slice(0, 4);
  const isGauge = /confidence|gauge|sentiment|probability/i.test(title) || ranges.length >= 2;
  if (isGauge && ranges.length >= 2) {
    const zoneCols = [RED, "#f59e0b", GREEN, GOLD];
    const total = ranges.reduce((a, [lo, hi]) => a + (hi - lo), 0) || 1;
    let x = 16;
    const needle = 16 + ((step + 0.5) / n) * 288;
    return (
      <svg viewBox="0 0 320 190" className="w-full max-w-md mx-auto" role="img" aria-label="Confidence gauge breakdown">
        <text x="160" y="34" textAnchor="middle" fontSize="11" fontWeight="900" fill={GOLD}>
          {short(title.toUpperCase(), 34)}
        </text>
        <text x="160" y="50" textAnchor="middle" fontSize="9" fill={FAINT}>a gauge, not a promise — read where it sits</text>
        {ranges.map(([lo, hi], i) => {
          const w = ((hi - lo) / total) * 288; const zx = x; x += w;
          return (
            <g key={i}>
              <rect x={zx} y="72" width={Math.max(w - 4, 8)} height="40" rx="7" fill={zoneCols[i % 4]} opacity={0.88} style={TRANS} />
              <text x={zx + w / 2} y="96" textAnchor="middle" fontSize="10" fontWeight="900" fill="#111">{lo}–{hi}%</text>
            </g>
          );
        })}
        <path d={`M${needle} 62 L${needle - 7} 50 L${needle + 7} 50 Z`} fill="#fff" style={TRANS} />
        <line x1={needle} y1="62" x2={needle} y2="118" stroke="#fff" strokeWidth="2.5" style={TRANS} />
        {steps.map((st, i) => (
          <g key={i} onClick={() => onStep(i)} className="cursor-pointer">
            <circle cx={28 + i * (264 / Math.max(1, n - 1))} cy="140" r={i === step ? 13 : 10}
              fill={nodeFill(i, step)} stroke={nodeStroke(i, step)} strokeWidth={i === step ? 2.5 : 1.5} style={TRANS} />
            <text x={28 + i * (264 / Math.max(1, n - 1))} y="144" textAnchor="middle" fontSize="8" fontWeight="800" fill={nodeText(i, step)}>{i + 1}</text>
            <text x={28 + i * (264 / Math.max(1, n - 1))} y="166" textAnchor="middle" fontSize="7.5" fontWeight="700" fill={i === step ? GOLD : FAINT}>{short(st.label, 9)}</text>
          </g>
        ))}
      </svg>
    );
  }
  const w = 272 / n;
  // No invented %/CAP (Chris, Dec 20): show step progress only.
  const pct = null;
  return (
    <svg viewBox="0 0 320 190" className="w-full max-w-md mx-auto" role="img" aria-label="Meter breakdown">
      <text x="160" y="42" textAnchor="middle" fontSize="20" fontWeight="900" fill={GOLD}>Step {step + 1} of {n}</text>
      <text x="160" y="60" textAnchor="middle" fontSize="9" fill={FAINT}>{short(title.toUpperCase(), 36)}</text>
      {steps.map((st, i) => (
        <g key={i} onClick={() => onStep(i)} className="cursor-pointer">
          <rect x={16 + i * w} y="78" width={w - 6} height="42" rx="7"
            fill={nodeFill(i, step)} stroke={nodeStroke(i, step)} strokeWidth={i === step ? 2.5 : 1.5} style={TRANS} />
          <text x={16 + i * w + (w - 6) / 2} y="103" textAnchor="middle" fontSize="8" fontWeight="700" fill={nodeText(i, step)}>{short(st.label, 9)}</text>
        </g>
      ))}
      <text x="16" y="146" fontSize="9" fill={FAINT}>start</text>
      <text x="296" y="146" textAnchor="end" fontSize="9" fill={FAINT}>finish</text>
    </svg>
  );
}

/* 5 — Shield: layers stack up, bad arrows bounce off. */
function ShieldVisual({ steps, step, onStep }: VisualProps) {
  const cx = 160;
  return (
    <svg viewBox="0 0 320 210" className="w-full max-w-md mx-auto" role="img" aria-label="Shield breakdown">
      {steps.map((s, i) => {
        const inset = i * 13;
        const lit = i <= step;
        return (
          <path key={i} onClick={() => onStep(i)} className="cursor-pointer"
            d={`M${cx} ${22 + inset} L${252 - inset} ${52 + inset} L${252 - inset} ${112} Q${252 - inset} ${168 - inset} ${cx} ${196 - inset} Q${68 + inset} ${168 - inset} ${68 + inset} ${112} L${68 + inset} ${52 + inset} Z`}
            fill={i === step ? "rgba(245,185,33,.30)" : lit ? "rgba(47,191,113,.14)" : "rgba(255,255,255,.03)"}
            stroke={i === step ? GOLD : lit ? GREEN : DIM} strokeWidth={i === step ? 3 : 1.6} style={TRANS} />
        );
      })}
      {/* threat arrows bounce off once their layer is lit */}
      {[70, 160, 250].map((x, k) => (
        <g key={k} opacity={step >= k ? 0.35 : 1} style={TRANS}>
          <line x1={x} y1="4" x2={x + (k - 1) * -14} y2="34" stroke={RED} strokeWidth="2.5" />
          <path d={`M${x + (k - 1) * -14 - 5} 26 L${x + (k - 1) * -14} 38 L${x + (k - 1) * -14 + 5} 26`} fill="none" stroke={RED} strokeWidth="2.5" />
        </g>
      ))}
      <text x={cx} y="104" textAnchor="middle" fontSize="11" fontWeight="900" fill={GOLD}>{short(steps[step].label, 16).toUpperCase()}</text>
      <text x={cx} y="120" textAnchor="middle" fontSize="8.5" fill={FAINT}>layer {step + 1} of {steps.length}</text>
    </svg>
  );
}

/* 6 — Staircase: climb one step at a time to the top. */
function StairsVisual({ steps, step, onStep }: VisualProps) {
  const n = steps.length, w = 288 / n, base = 172, rise = 128 / n;
  return (
    <svg viewBox="0 0 320 205" className="w-full max-w-md mx-auto" role="img" aria-label="Staircase breakdown">
      {steps.map((s, i) => {
        const x = 16 + i * w, top = base - (i + 1) * rise;
        return (
          <g key={i} onClick={() => onStep(i)} className="cursor-pointer">
            <rect x={x} y={top} width={w - 4} height={base - top} rx="4"
              fill={nodeFill(i, step)} stroke={nodeStroke(i, step)} strokeWidth={i === step ? 2.5 : 1.5} style={TRANS} />
            <text x={x + (w - 4) / 2} y={base + 16} textAnchor="middle" fontSize="8" fontWeight="700" fill={i === step ? GOLD : FAINT}>{short(s.label, 9)}</text>
          </g>
        );
      })}
      <circle cx={16 + step * w + (w - 4) / 2} cy={base - (step + 1) * rise - 14} r="9" fill={GOLD} stroke="#fff" strokeWidth="2" style={TRANS} />
      <text x="304" y="30" textAnchor="end" fontSize="12" fill={GOLD}>★</text>
      <text x="16" y="24" fontSize="9" fill={FAINT}>one step at a time — no skipping</text>
    </svg>
  );
}

/* 7 — Target: rings close in on the bullseye. */
function TargetVisual({ steps, step, onStep }: VisualProps) {
  const cx = 130, cy = 100, n = steps.length;
  return (
    <svg viewBox="0 0 320 205" className="w-full max-w-md mx-auto" role="img" aria-label="Target breakdown">
      {steps.map((s, i) => {
        const r = 88 - i * (72 / Math.max(1, n - 1 || 1));
        const lit = i <= step;
        return (
          <circle key={i} onClick={() => onStep(i)} className="cursor-pointer"
            cx={cx} cy={cy} r={Math.max(14, r)}
            fill={i === step ? "rgba(245,185,33,.35)" : lit ? "rgba(47,191,113,.16)" : "rgba(255,255,255,.03)"}
            stroke={i === step ? GOLD : lit ? GREEN : DIM} strokeWidth={i === step ? 3 : 1.6} style={TRANS} />
        );
      })}
      <circle cx={cx} cy={cy} r="7" fill={step === n - 1 ? GOLD : DIM} style={TRANS} />
      <line x1="300" y1="34" x2={cx + 26} y2={cy - 20} stroke={GOLD} strokeWidth="2.5" opacity={step >= n - 2 ? 1 : 0.35} style={TRANS} />
      <path d={`M${cx + 40} ${cy - 30} L${cx + 24} ${cy - 18} L${cx + 42} ${cy - 12}`} fill="none" stroke={GOLD} strokeWidth="2.5" opacity={step >= n - 2 ? 1 : 0.35} style={TRANS} />
      {steps.map((s, i) => (
        <text key={i} x="238" y={52 + i * 24} fontSize="9.5" fontWeight="700"
          fill={i === step ? GOLD : i < step ? GREEN : FAINT} onClick={() => onStep(i)} className="cursor-pointer">
          {i < step ? "✓ " : i === step ? "▸ " : "· "}{short(s.label, 12)}
        </text>
      ))}
    </svg>
  );
}

/* 8 — Open book: pages/lines light as you read through. */
function BookVisual({ steps, step, title, onStep }: VisualProps) {
  const n = steps.length;
  return (
    <svg viewBox="0 0 320 200" className="w-full max-w-md mx-auto" role="img" aria-label="Open book breakdown">
      <path d="M160 34 Q110 18 52 30 L52 158 Q110 146 160 162 Q210 146 268 158 L268 30 Q210 18 160 34 Z"
        fill="rgba(245,185,33,.08)" stroke={GOLD} strokeWidth="2.5" />
      <line x1="160" y1="34" x2="160" y2="162" stroke={GOLD} strokeWidth="1.6" />
      <text x="106" y="52" textAnchor="middle" fontSize="9" fontWeight="900" fill={GOLD}>{short(title.toUpperCase(), 18)}</text>
      {steps.map((s, i) => {
        const left = i % 2 === 0;
        const row = Math.floor(i / 2);
        const x = left ? 66 : 176, y = 72 + row * 30;
        const lit = i <= step;
        return (
          <g key={i} onClick={() => onStep(i)} className="cursor-pointer">
            <rect x={x} y={y - 11} width="80" height="18" rx="5"
              fill={i === step ? GOLD : lit ? "rgba(47,191,113,.35)" : "rgba(255,255,255,.06)"}
              stroke={i === step ? "#fff" : DIM} strokeWidth={i === step ? 2 : 1} style={TRANS} />
            <text x={x + 40} y={y + 2} textAnchor="middle" fontSize="8.5" fontWeight="700" fill={nodeText(i, step)}>{short(s.label, 13)}</text>
          </g>
        );
      })}
      <text x="160" y="188" textAnchor="middle" fontSize="9" fill={FAINT}>read it, live it, teach it — {step + 1}/{n}</text>
    </svg>
  );
}

/* 9 — Balance scale: pans level out as steps land. */
function BalanceVisual({ steps, step, onStep }: VisualProps) {
  const n = steps.length;
  const tilt = (1 - (step + 1) / n) * 14; // levels to 0 at the end
  const left = steps.filter((_, i) => i % 2 === 0);
  const right = steps.filter((_, i) => i % 2 === 1);
  const pan = (items: BreakdownStep[], cx: number, dy: number, offset: number) => (
    <g style={{ transform: `translateY(${dy}px)`, ...TRANS }}>
      <line x1={cx} y1="58" x2={cx - 34} y2="104" stroke={DIM} strokeWidth="1.6" />
      <line x1={cx} y1="58" x2={cx + 34} y2="104" stroke={DIM} strokeWidth="1.6" />
      <path d={`M${cx - 42} 104 Q${cx} 128 ${cx + 42} 104`} fill="rgba(245,185,33,.16)" stroke={GOLD} strokeWidth="2.5" />
      {items.map((s, j) => {
        const i = j * 2 + offset;
        return (
          <g key={i} onClick={() => onStep(i)} className="cursor-pointer">
            <circle cx={cx - 22 + j * 22} cy={96 - (j % 2) * 12} r="12"
              fill={nodeFill(i, step)} stroke={nodeStroke(i, step)} strokeWidth={i === step ? 2.5 : 1.5} style={TRANS} />
            <text x={cx - 22 + j * 22} y={100 - (j % 2) * 12} textAnchor="middle" fontSize="8" fontWeight="900" fill={nodeText(i, step)}>{i + 1}</text>
          </g>
        );
      })}
    </g>
  );
  return (
    <svg viewBox="0 0 320 195" className="w-full max-w-md mx-auto" role="img" aria-label="Balance scale breakdown">
      <line x1="160" y1="40" x2="160" y2="158" stroke={GOLD} strokeWidth="3" />
      <circle cx="160" cy="36" r="8" fill={GOLD} />
      <g style={{ transform: `rotate(${tilt}deg)`, transformOrigin: "160px 52px", ...TRANS }}>
        <line x1="66" y1="52" x2="254" y2="52" stroke={GOLD} strokeWidth="3" />
      </g>
      {pan(left, 66, tilt * 0.9, 0)}
      {pan(right, 254, -tilt * 0.9, 1)}
      <rect x="118" y="158" width="84" height="9" rx="4" fill={GOLD} />
      <text x="160" y="188" textAnchor="middle" fontSize="9.5" fontWeight="700" fill={step === n - 1 ? GREEN : FAINT}>
        {step === n - 1 ? "balanced — that's the rule" : "weigh both sides before you move"}
      </text>
    </svg>
  );
}

/* 10 — Timeline: milestones along the road. */
function TimelineVisual({ steps, step, onStep }: VisualProps) {
  const n = steps.length;
  return (
    <svg viewBox="0 0 320 185" className="w-full max-w-md mx-auto" role="img" aria-label="Timeline breakdown">
      <line x1="18" y1="96" x2="302" y2="96" stroke={DIM} strokeWidth="3" strokeLinecap="round" />
      <line x1="18" y1="96" x2={18 + (step / Math.max(1, n - 1)) * 284} y2="96" stroke={GREEN} strokeWidth="3" strokeLinecap="round" style={TRANS} />
      {steps.map((s, i) => {
        const x = 18 + (i / Math.max(1, n - 1)) * 284;
        const above = i % 2 === 0;
        return (
          <g key={i} onClick={() => onStep(i)} className="cursor-pointer">
            <line x1={x} y1="96" x2={x} y2={above ? 62 : 130} stroke={i <= step ? GREEN : DIM} strokeWidth="1.6" style={TRANS} />
            <circle cx={x} cy="96" r={i === step ? 15 : 12} fill={nodeFill(i, step)} stroke={nodeStroke(i, step)} strokeWidth={i === step ? 2.5 : 1.5} style={TRANS} />
            <text x={x} y="100" textAnchor="middle" fontSize="9" fontWeight="900" fill={nodeText(i, step)}>{i + 1}</text>
            <text x={x} y={above ? 52 : 148} textAnchor="middle" fontSize="8.5" fontWeight="700" fill={i === step ? GOLD : FAINT}>{short(s.label, 11)}</text>
          </g>
        );
      })}
      <text x="302" y="80" textAnchor="end" fontSize="10" fill={GOLD}>🏁</text>
    </svg>
  );
}

/* 11 — Cycle wheel: ONLY for true routine/loop lessons. */
function CycleVisual({ steps, step, title, centerLabel, onStep }: VisualProps) {
  const cx = 160, cy = 104, rx = 108, ry = 76;
  return (
    <svg viewBox="0 0 320 212" className="w-full max-w-md mx-auto" role="img" aria-label="Cycle breakdown">
      <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="none" stroke="rgba(255,255,255,.25)" strokeDasharray="4 5" />
      <circle cx={cx} cy={cy} r="42" fill="rgba(245,185,33,.14)" stroke={GOLD} strokeWidth="2.5" />
      <text x={cx} y={cy - 1} textAnchor="middle" fill={GOLD} fontSize="10.5" fontWeight="900">
        {short((centerLabel || title).split(/\s+/).slice(0, 2).join(" ").toUpperCase(), 16)}
      </text>
      <text x={cx} y={cy + 14} textAnchor="middle" fill={FAINT} fontSize="8.5">↻ every day</text>
      {steps.map((s, i) => {
        const a = (i / steps.length) * Math.PI * 2 - Math.PI / 2;
        const x = cx + Math.cos(a) * rx, y = cy + Math.sin(a) * ry;
        return (
          <g key={i} onClick={() => onStep(i)} className="cursor-pointer">
            <circle cx={x} cy={y} r={i === step ? 26 : 22} fill={nodeFill(i, step)} stroke={nodeStroke(i, step)} strokeWidth={i === step ? 2.5 : 1.5} style={TRANS} />
            <text x={x} y={y + 3.5} textAnchor="middle" fontSize="9" fontWeight="700" fill={nodeText(i, step)}>{short(s.label, 11)}</text>
          </g>
        );
      })}
    </svg>
  );
}

/* 12 — Compare: old way bars shrink, new way bars grow. */
function CompareVisual({ steps, step, onStep }: VisualProps) {
  const n = steps.length;
  const progress = (step + 1) / n;
  return (
    <svg viewBox="0 0 320 200" className="w-full max-w-md mx-auto" role="img" aria-label="Before after breakdown">
      <text x="80" y="30" textAnchor="middle" fontSize="10" fontWeight="900" fill={RED}>OLD WAY</text>
      <text x="240" y="30" textAnchor="middle" fontSize="10" fontWeight="900" fill={GREEN}>NEW WAY</text>
      <line x1="160" y1="40" x2="160" y2="152" stroke={DIM} strokeDasharray="4 4" />
      {steps.map((s, i) => {
        const y = 48 + i * (100 / n);
        const lit = i <= step;
        return (
          <g key={i} onClick={() => onStep(i)} className="cursor-pointer">
            <rect x={140 - (lit ? 34 : 92)} y={y} width={lit ? 34 : 92} height="13" rx="4"
              fill={lit ? "rgba(229,72,77,.35)" : RED} opacity={lit ? 0.6 : 0.9} style={TRANS} />
            <rect x="180" y={y} width={lit ? 34 + progress * 58 : 26} height="13" rx="4"
              fill={i === step ? GOLD : lit ? GREEN : "rgba(255,255,255,.12)"} style={TRANS} />
            <text x="160" y={y + 11} textAnchor="middle" fontSize="8" fontWeight="700" fill={i === step ? GOLD : FAINT}>{i + 1}</text>
          </g>
        );
      })}
      <text x="160" y="182" textAnchor="middle" fontSize="9.5" fontWeight="700" fill={FAINT}>
        {short(steps[step].label, 24)} — watch the old way shrink
      </text>
    </svg>
  );
}


/* Subject scene: the lesson's OWN curated parts/numbers, lighting
   up as the voice reaches each part. Split bars use real % widths;
   other kinds walk labeled part cards with notes — the picture
   answers "what are the parts, what are the numbers, what's the rule". */
function SceneVisual({ scene, active, spoken }: { scene: ExplainerScene; active: number; spoken: string }) {
  const split = extractPercentSplit(`${scene.heading} ${scene.caption} ${scene.parts.map((x) => `${x.label} ${x.value || ""}`).join(" ")} ${spoken}`);
  const cols = [GREEN, GOLD, "#38bdf8", "#f472b6", "#a78bfa", "#fb923c"];
  return (
    <div className="py-2" data-testid="explainer-scene" data-scene-kind={scene.kind}>
      <p className="text-center text-sm font-extrabold text-white">{scene.heading}</p>
      <p className="text-center text-xs text-white/60 mt-1 mb-3 leading-snug">{scene.caption}</p>
      {split && scene.parts.length >= 3 ? (
        <div className="flex rounded-xl overflow-hidden border border-white/15 mb-3" role="img" aria-label={scene.heading}>
          {split.map((pct, i) => (
            <div key={i} style={{ width: `${pct}%`, background: cols[i % cols.length], transition: "all .5s ease", opacity: i === active ? 1 : 0.55 }}
              className="py-3 px-1 text-center">
              <div className="text-black font-black text-base leading-none">{pct}%</div>
              <div className="text-black/80 font-bold text-[10px] mt-1 leading-tight">{scene.parts[i]?.label}</div>
            </div>
          ))}
        </div>
      ) : null}
      <div className={`grid gap-2 ${scene.parts.length > 3 ? "grid-cols-2" : "grid-cols-1 sm:grid-cols-3"}`}>
        {scene.parts.map((part, i) => (
          <div key={i} style={{ transition: "all .45s ease" }}
            className={`rounded-xl border p-3 ${i === active ? "border-[#f5b921] bg-[#f5b921]/15 scale-[1.02]" : i < active ? "border-[#2fbf71]/50 bg-[#2fbf71]/10" : "border-white/10 bg-white/[0.03] opacity-70"}`}>
            <div className="flex items-center justify-between gap-2">
              <span className="font-extrabold text-white text-sm leading-tight">{i < active ? "✓ " : i === active ? "▸ " : ""}{part.label}</span>
              {part.value && <span className="font-black text-[#f5b921] text-sm shrink-0">{part.value}</span>}
            </div>
            {part.note && <p className="text-xs text-white/65 mt-1 leading-snug">{part.note}</p>}
          </div>
        ))}
      </div>
      {scene.center && <p className="text-center text-xs font-bold text-[#f5b921] mt-2">Center: {scene.center}</p>}
    </div>
  );
}

const VISUALS: Record<BreakdownVisual, (p: VisualProps) => ReactElement> = {
  candle: CandleVisual,
  pipeline: PipelineVisual,
  network: NetworkVisual,
  meter: MeterVisual,
  shield: ShieldVisual,
  stairs: StairsVisual,
  target: TargetVisual,
  book: BookVisual,
  balance: BalanceVisual,
  timeline: TimelineVisual,
  cycle: CycleVisual,
  compare: CompareVisual,
};

export function LessonBreakdown({
  title, concept, sections, takeaways, audioUrl, listenText, centerLabel, narration, sceneVisual, street,
}: {
  title: string;
  concept?: string;
  sections?: BreakdownSection[];
  takeaways?: string[];
  audioUrl?: string;
  listenText?: string;
  centerLabel?: string;
  /** Exact spoken segments in audio order — when given, the
      animation chapters + on-screen description are timed to the
      narration transcript (word-weighted), not an even split. */
  narration?: NarrationSegment[];
  /** Curated subject visual — its parts/numbers drive the scene. */
  sceneVisual?: { type: string; heading: string; caption: string; items: Array<{ label: string; note: string; value?: string }>; center?: string } | null;
  /** Street-style G-voice track (Chris, Dec 20, 2026): same lesson
      said plain. Toggle swaps voice + description together; cues
      come from the identical shared builder the server speaks. */
  street?: StreetRef;
}) {
  const [mode, setMode] = useState<"plain" | "street">("plain");
  const [streetUrl, setStreetUrl] = useState<string | null>(null);
  const [streetLoading, setStreetLoading] = useState(false);
  const streetSegments = useMemo(
    () => (street && narration?.length ? buildStreetSegments(title, narration) : []),
    [street, narration, title],
  );
  const activeNarration = mode === "street" && streetSegments.length ? streetSegments : narration;
  const cues = useMemo(() => buildNarrationCues(activeNarration || []), [activeNarration]);
  const chapters = useMemo(() => buildNarrationChapters(cues), [cues]);
  const steps = useMemo(
    () => (chapters.length >= 2 ? chapters : buildBreakdownSteps({ title, concept, sections, takeaways })),
    [chapters, title, concept, sections, takeaways],
  );
  const lessonVisual = useMemo(
    () => pickBreakdownVisual({ title, concept, sections, takeaways }),
    [title, concept, sections, takeaways],
  );
  const [step, setStep] = useState(0);
  const [cue, setCue] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [audioError, setAudioError] = useState(false);
  const [manual, setManual] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => { setStep(0); setCue(0); setPlaying(false); setManual(false); setStreetUrl(null); setAudioError(false); audioRef.current?.pause(); }, [title]);

  // Frame-accurate playhead: onTimeUpdate only fires ~4x/sec, which
  // left the description up to a quarter-second behind the voice.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const a = audioRef.current;
      if (a && a.duration > 0 && !a.paused) {
        const p = a.currentTime / a.duration;
        if (chapters.length >= 2) {
          setStep(chapterIndexForProgress(p, chapters));
          setCue(cueIndexForProgress(p, cues));
        } else setStep(stepIndexForProgress(p, steps.length));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, chapters, cues, steps.length]);

  // Auto-walk when audio ain't driving (no recorded track, or paused
  // before first play) — stops the moment the user takes the wheel.
  useEffect(() => {
    if (playing || manual || steps.length < 2) return; // animate on open, paused too
    const t = setInterval(() => setStep((s) => (s + 1) % steps.length), 3500);
    return () => clearInterval(t);
  }, [playing, manual, steps.length]);

  if (steps.length < 2) return null;
  const current = steps[Math.min(step, steps.length - 1)];
  const currentCue = cues.length ? cues[Math.min(cue, cues.length - 1)] : null;
  const activeAudioUrl = mode === "street" ? (streetUrl || undefined) : audioUrl;
  const hasAudio = !!activeAudioUrl && !audioError;
  // Picture follows the step's concept, not one diagram on loop.
  const visual = pickStepVisual(currentCue ? { heading: currentCue.heading, body: currentCue.text } : current, lessonVisual);
  const Visual = VISUALS[visual];
  const scene = buildExplainerScene(sceneVisual);
  // Exact candlestick/pattern picture (doji = real doji OHLC shape,
  // never random candles): current spoken subject wins, else the
  // lesson topic's family plan deals a different real type per step.
  const subjectImg = detectSubjectImage(`${currentCue?.heading || current.heading} ${currentCue?.text || current.body}`)
    || detectSubjectImage(`${title} ${concept || ""}`)
    || planSubjectImages(`${title} ${concept || ""}`, steps.length)[step]
    || null;

  const seekStep = (i: number) => {
    setManual(true);
    setStep(i);
    const a = audioRef.current;
    // Seek to where the voice actually starts this chapter
    // (spoken-word timing), falling back to even split only when
    // no narration transcript was supplied.
    const frac = chapters.length >= 2 && chapters[i]
      ? chapters[i].start
      : seekFractionForStep(i, steps.length);
    if (chapters.length >= 2 && chapters[i]) {
      setCue(chapters[i].cueStart);
    }
    if (a && hasAudio && a.duration > 0) a.currentTime = frac * a.duration;
  };

  const switchMode = (next: "plain" | "street") => {
    if (next === mode) return;
    audioRef.current?.pause();
    setPlaying(false);
    setAudioError(false);
    setStep(0);
    setCue(0);
    setManual(false);
    setMode(next);
  };

  const toggleAudio = async () => {
    // Street track generates+caches on first play (G voice mp3);
    // honest loading/error, never robotic fallback.
    if (mode === "street" && !streetUrl && street && narration?.length) {
      if (streetLoading) return;
      setStreetLoading(true);
      setAudioError(false);
      try {
        const url = await fetchStreetAudio(street, title, narration);
        setStreetUrl(url);
        setManual(false);
        // Play once the element picks up the new src.
        setTimeout(() => {
          audioRef.current?.play().then(() => setPlaying(true)).catch(() => setAudioError(true));
        }, 50);
      } catch {
        setAudioError(true);
      } finally {
        setStreetLoading(false);
      }
      return;
    }
    const a = audioRef.current;
    if (!a) return;
    if (playing) { a.pause(); setPlaying(false); }
    else { setManual(false); a.play().then(() => setPlaying(true)).catch(() => setAudioError(true)); }
  };

  return (
    <div className="mb-6 rounded-2xl bg-black border border-white/10 p-4 sm:p-5" data-testid="lesson-breakdown" data-visual={visual}>
      <div className="flex items-center justify-between mb-1">
        <p className="text-xs sm:text-sm font-extrabold tracking-[0.18em]" style={{ color: GOLD }}>
          ANIMATED BREAKDOWN · {(scene ? scene.kind.replace(/-/g, ' ') : BREAKDOWN_VISUAL_LABELS[visual]).toUpperCase()}
          <span className="block text-[11px] tracking-normal normal-case text-white/60 font-semibold mt-0.5">
            Showing: {(currentCue?.heading || current.heading)}
          </span>
        </p>
        <span className="text-xs text-white/60 font-semibold">Step {step + 1}/{steps.length}</span>
      </div>
      {street && streetSegments.length > 0 && (
        <div className="flex items-center gap-2 mb-3" data-testid="breakdown-voice-toggle">
          <button type="button" onClick={() => switchMode("plain")} aria-pressed={mode === "plain"}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors ${mode === "plain" ? "bg-white text-black border-white" : "bg-white/5 text-white/70 border-white/20 hover:bg-white/10"}`}>
            G voice
          </button>
          <button type="button" onClick={() => switchMode("street")} aria-pressed={mode === "street"}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border transition-colors ${mode === "street" ? "bg-[#f5b921] text-black border-[#f5b921]" : "bg-[#f5b921]/10 text-[#f5b921] border-[#f5b921]/50 hover:bg-[#f5b921]/20"}`}>
            Street version
          </button>
          <span className="text-[11px] text-white/45 font-semibold">
            {mode === "street" ? "Same lesson, said plain in G's voice" : "Tap Street version to hear it plain"}
          </span>
        </div>
      )}

      {subjectImg ? (
        <div className="rounded-xl bg-[#f7f3e8] p-3 mb-2" data-testid="exact-subject-image" data-image-id={subjectImg.id}>
          <SubjectImageDiagram imageId={subjectImg.id} progress={(step + 1) / steps.length} />
        </div>
      ) : scene ? (
        <SceneVisual scene={scene} spoken={`${currentCue?.heading || current.heading} ${currentCue?.text || current.body}`}
          active={activeScenePart(scene, `${currentCue?.heading || current.heading} ${currentCue?.text || current.body}`, step, steps.length)} />
      ) : (
        <Visual steps={steps} step={step} title={title} subjectText={`${currentCue?.heading || current.heading} ${currentCue?.text || current.body}`} centerLabel={centerLabel} onStep={seekStep} />
      )}

      <div className="h-1.5 rounded-full bg-white/15 overflow-hidden mb-4">
        <div className="h-full rounded-full transition-all duration-500"
          style={{ width: `${((step + 1) / steps.length) * 100}%`, background: GOLD }} />
      </div>

      <p className="text-lg sm:text-xl font-bold text-white leading-snug">
        {currentCue ? (
          <>
            {currentCue.heading && <span>{currentCue.heading} — </span>}
            <span className="font-semibold text-white/90">{currentCue.text}</span>
          </>
        ) : (
          <>
            {current.heading}
            {current.body && <span className="font-semibold text-white/90"> — {current.body}</span>}
          </>
        )}
      </p>
      {currentCue && cues[cue + 1] && (
        <p className="text-sm text-white/40 mt-2 leading-snug">{cues[cue + 1].text}</p>
      )}

      <div className="flex items-center gap-3 mt-4 flex-wrap">
        {(audioUrl || (mode === "street" && street)) ? (
          <button onClick={() => { if (audioError) { setAudioError(false); audioRef.current?.load(); } toggleAudio(); }} data-testid="breakdown-audio-toggle"
            className={`flex items-center gap-2 rounded-full text-white font-bold px-5 py-2.5 text-sm ${mode === "street" ? "bg-[#b8860b] hover:bg-[#a0760a]" : "bg-[#e5484d] hover:bg-[#d63a3f]"}`}>
            {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            {playing ? "Pause" : streetLoading ? "Cooking street version…" : audioError ? "G's voice warming up — retry" : mode === "street" ? "Street Listen" : "Listen"}
          </button>
        ) : listenText ? (
          <ListenButton text={listenText} requireRecordedVoice />
        ) : null}
        <div className="flex items-center gap-1 ml-auto">
          <button aria-label="Previous step" onClick={() => seekStep((step - 1 + steps.length) % steps.length)}
            className="p-2 rounded-full border border-white/20 text-white/80 hover:bg-white/10">
            <ChevronLeft className="w-4 h-4" />
          </button>
          {steps.map((_, i) => (
            <button key={i} aria-label={`Step ${i + 1}`} onClick={() => seekStep(i)}
              className="w-2.5 h-2.5 rounded-full mx-0.5"
              style={{ background: i === step ? GOLD : "rgba(255,255,255,.3)" }} />
          ))}
          <button aria-label="Next step" onClick={() => seekStep((step + 1) % steps.length)}
            className="p-2 rounded-full border border-white/20 text-white/80 hover:bg-white/10">
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
      <p className="text-xs text-white/45 mt-3">
        {mode === "street"
          ? "Street version: words on screen match G's street voice — tap any step and the audio jumps to that part."
          : hasAudio
            ? "Words on screen match G's voice — tap any step and the audio jumps to that part."
            : "Tap any step to walk the concept."}
      </p>
      {(audioUrl || street) && (
        <audio ref={audioRef} src={activeAudioUrl} preload="metadata"
          onTimeUpdate={(e) => {
            const a = e.currentTarget;
            if (a.duration > 0) {
              const p = a.currentTime / a.duration;
              if (chapters.length >= 2) {
                setStep(chapterIndexForProgress(p, chapters));
                setCue(cueIndexForProgress(p, cues));
              } else {
                setStep(stepIndexForProgress(p, steps.length));
              }
            }
          }}
          onEnded={() => setPlaying(false)} onError={() => setAudioError(true)} />
      )}
    </div>
  );
}
