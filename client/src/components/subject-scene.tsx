import type { SubjectSceneKind, SubjectSceneItem } from "@shared/lesson-subject-scene";
import { chartSeriesForSubject } from "@shared/lesson-subject-scene";
import { SubjectImageDiagram } from "@/components/subject-image";

/* Subject scene renderer (Chris, Dec 20, 2026): every lesson draws
   ITS subject — dials are real dials with values, the journal is a
   journal page, tilt is a tilt meter, the profit split closes with
   a handshake. Replaces the one identical card grid that used to
   render for every Breakdown lesson. Routing lives in
   shared/lesson-subject-scene.ts; this file only draws. */

type Variant = "dark" | "light";
type P = {
  scene: SubjectSceneKind;
  imageIds?: string[];
  items: SubjectSceneItem[];
  heading: string;
  center?: string;
  /** Part the voice is on (Breakdown); -1 = all lit (See-it). */
  active?: number;
  variant?: Variant;
};

const COLS = ["#2fbf71", "#f5b921", "#38bdf8", "#f472b6", "#a78bfa", "#fb923c"];
const LIGHT_COLS = ["#1F9D63", "#E63B32", "#111111", "#F08A4B", "#7c5cd6", "#0e7fa8"];

function pal(variant: Variant) {
  return variant === "dark"
    ? { ink: "#ffffff", dim: "rgba(255,255,255,.55)", faint: "rgba(255,255,255,.16)", gold: "#f5b921", green: "#2fbf71", red: "#e5484d", cols: COLS, card: "rgba(255,255,255,.05)" }
    : { ink: "#111111", dim: "#55585c", faint: "#ECECE6", gold: "#E63B32", green: "#1F9D63", red: "#E63B32", cols: LIGHT_COLS, card: "#FAFAF7" };
}
type Pal = ReturnType<typeof pal>;

const short = (s: string, n = 16) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const TRANS = { transition: "all .45s ease" } as const;

function litFill(c: Pal, i: number, active: number) {
  if (active < 0) return c.cols[i % c.cols.length];
  return i === active ? c.gold : i < active ? c.green : c.faint;
}
function litText(c: Pal, i: number, active: number) {
  if (active < 0) return "#fff";
  return i <= active ? "#111" : c.dim;
}
function pctOf(item: SubjectSceneItem): number | null {
  const n = Number(String(item.value ?? "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
}

/* Dials / position-size: real gauges, needle set by the part's own
   value when it has one, formula strip underneath for sizing. */
function Dials({ items, active, c, formula }: { items: SubjectSceneItem[]; active: number; c: Pal; formula?: boolean }) {
  const n = Math.max(items.length, 1);
  const slot = 600 / n;
  return (
    <svg viewBox="0 0 640 330" className="w-full max-w-lg mx-auto" role="img" aria-label="Dials">
      {items.map((item, i) => {
        const cx = 20 + slot * (i + 0.5), cy = 150, r = Math.min(82, slot / 2 - 14);
        const val = pctOf(item);
        const frac = val != null && val <= 100 ? Math.max(0.06, Math.min(0.94, val / 100)) : 0.3 + i * 0.22;
        const a = Math.PI * (1 - frac);
        const nx = cx + Math.cos(a) * (r - 16), ny = cy - Math.sin(a) * (r - 16);
        return (
          <g key={i} style={TRANS} opacity={active < 0 || i <= active ? 1 : 0.45}>
            <path d={`M${cx - r} ${cy} A${r} ${r} 0 0 1 ${cx + r} ${cy}`} fill="none" stroke={c.faint} strokeWidth="17" strokeLinecap="round" />
            <path d={`M${cx - r} ${cy} A${r} ${r} 0 0 1 ${cx + Math.cos(a) * r} ${cy - Math.sin(a) * r}`} fill="none"
              stroke={litFill(c, i, active)} strokeWidth="17" strokeLinecap="round" style={TRANS} />
            <line x1={cx} y1={cy} x2={nx} y2={ny} stroke={c.ink} strokeWidth="6" strokeLinecap="round" style={TRANS} />
            <circle cx={cx} cy={cy} r="10" fill={litFill(c, i, active)} stroke={c.ink} strokeWidth="2" />
            <text x={cx} y={cy + 42} textAnchor="middle" fontSize="15" fontWeight="900" fill={c.ink}>{short(item.label, 18)}</text>
            {item.value && <text x={cx} y={cy + 66} textAnchor="middle" fontSize="17" fontWeight="900" fill={c.gold}>{item.value}</text>}
            <text x={cx} y={cy + 88} textAnchor="middle" fontSize="12" fontWeight="600" fill={c.dim}>{short(item.note || "", 24)}</text>
          </g>
        );
      })}
      {formula && (
        <g>
          <rect x="70" y="272" width="500" height="44" rx="12" fill={c.card} stroke={c.gold} strokeWidth="2" />
          <text x="320" y="301" textAnchor="middle" fontSize="17" fontWeight="900" fill={c.ink}>
            SIZE = (ACCOUNT × RISK %) ÷ STOP DISTANCE
          </text>
        </g>
      )}
    </svg>
  );
}

/* Shield family: barrier + drop, but the emblem is the subject —
   lock for privacy, umbrella for insurance, vault for wallet,
   headline gate for news, red lines for ethics. */
function ShieldFamily({ scene, items, active, c }: { scene: SubjectSceneKind; items: SubjectSceneItem[]; active: number; c: Pal }) {
  const cx = 320;
  const emblem = () => {
    switch (scene) {
      case "privacy-lock":
        return (<g><rect x={cx - 34} y="128" width="68" height="54" rx="10" fill={c.gold} />
          <path d={`M${cx - 22} 128 v-16 a22 22 0 0 1 44 0 v16`} fill="none" stroke={c.gold} strokeWidth="9" />
          <circle cx={cx} cy="150" r="8" fill="#111" /><rect x={cx - 3.5} y="150" width="7" height="18" fill="#111" /></g>);
      case "insurance-umbrella":
        return (<g><path d={`M${cx - 78} 150 A78 58 0 0 1 ${cx + 78} 150 Q${cx + 52} 132 ${cx + 26} 150 Q${cx} 132 ${cx - 26} 150 Q${cx - 52} 132 ${cx - 78} 150 Z`} fill={c.green} />
          <line x1={cx} y1="96" x2={cx} y2="196" stroke={c.ink} strokeWidth="7" strokeLinecap="round" />
          <path d={`M${cx} 196 q0 22 -22 18`} fill="none" stroke={c.ink} strokeWidth="7" strokeLinecap="round" />
          {[cx - 110, cx + 104, cx - 86, cx + 128].map((x, i) => (
            <line key={i} x1={x} y1={92 + (i % 2) * 26} x2={x - 10} y2={124 + (i % 2) * 26} stroke={c.red} strokeWidth="5" strokeLinecap="round" />))}</g>);
      case "wallet-vault":
        return (<g><rect x={cx - 56} y="104" width="112" height="96" rx="14" fill="none" stroke={c.gold} strokeWidth="8" />
          <circle cx={cx} cy="152" r="27" fill="none" stroke={c.gold} strokeWidth="7" />
          {[0, 60, 120].map((deg) => { const a = (deg * Math.PI) / 180; return (
            <line key={deg} x1={cx - Math.cos(a) * 27} y1={152 - Math.sin(a) * 27} x2={cx + Math.cos(a) * 27} y2={152 + Math.sin(a) * 27} stroke={c.gold} strokeWidth="6" />); })}
          <circle cx={cx} cy="152" r="7" fill={c.gold} /></g>);
      case "news-filter":
        return (<g><rect x={cx - 88} y="96" width="176" height="52" rx="10" fill={c.red} />
          <text x={cx} y="130" textAnchor="middle" fontSize="24" fontWeight="900" fill="#fff">BREAKING NEWS</text>
          <path d={`M${cx - 16} 156 L${cx + 16} 156 L${cx} 186 Z`} fill={c.red} />
          <line x1={cx - 70} y1="206" x2={cx + 70} y2="206" stroke={c.gold} strokeWidth="9" strokeLinecap="round" />
          <text x={cx} y="234" textAnchor="middle" fontSize="14" fontWeight="900" fill={c.gold}>FILTER: STAND DOWN</text></g>);
      case "ethics-redlines":
        return (<g>{[118, 152, 186].map((y, i) => (
          <g key={y}><line x1={cx - 96} y1={y} x2={cx + 96} y2={y} stroke={c.red} strokeWidth="8" strokeLinecap="round" />
            <text x={cx} y={y - 12} textAnchor="middle" fontSize="14" fontWeight="900" fill={c.ink}>
              {["NEVER PROMISE PROFITS", "NEVER FAKE PROOF", "ALWAYS DISCLOSE"][i]}</text></g>))}</g>);
      default:
        return (<g><path d={`M${cx} 92 L${cx + 58} 114 V158 Q${cx + 58} 204 ${cx} 224 Q${cx - 58} 204 ${cx - 58} 158 V114 Z`}
          fill={c.green} opacity="0.28" stroke={c.green} strokeWidth="6" />
          <path d={`M${cx - 26} 156 l18 18 l36 -40`} fill="none" stroke={c.green} strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" /></g>);
    }
  };
  return (
    <svg viewBox="0 0 640 330" className="w-full max-w-lg mx-auto" role="img" aria-label="Guardrail">
      <path d="M20 268 H452 V330 H20 Z" fill={c.faint} opacity="0.55" />
      <rect x="452" y="268" width="188" height="62" fill={c.red} opacity="0.14" />
      <line x1="20" y1="268" x2="452" y2="268" stroke={c.ink} strokeWidth="4" />
      <line x1="452" y1="268" x2="452" y2="330" stroke={c.ink} strokeWidth="4" />
      {[392, 428, 452].map((x) => <rect key={x} x={x - 5} y="196" width="10" height="72" rx="4" fill={c.ink} />)}
      <rect x="380" y="188" width="84" height="15" rx="7" fill={c.red} />
      <rect x="380" y="218" width="84" height="11" rx="5" fill={c.red} opacity="0.65" />
      {emblem()}
      {items.slice(0, 3).map((item, i) => {
        const x = [120, 320, 545][i];
        return (
          <g key={i} style={TRANS} opacity={active < 0 || i <= active ? 1 : 0.45}>
            <text x={x} y={i === 2 ? 298 : 52} textAnchor="middle" fontSize="16" fontWeight="900"
              fill={i === active ? c.gold : i === 2 ? c.red : c.ink}>{short(item.label, 18)}</text>
            <text x={x} y={i === 2 ? 320 : 74} textAnchor="middle" fontSize="12" fontWeight="600" fill={c.dim}>{short(item.note || "", 26)}</text>
          </g>
        );
      })}
    </svg>
  );
}

/* Split bar to scale; profit-split adds the handshake close. */
function SplitBar({ items, active, c, handshake }: { items: SubjectSceneItem[]; active: number; c: Pal; handshake?: boolean }) {
  const pcts = items.map(pctOf);
  const total = pcts.reduce<number>((a, n) => a + (n ?? 0), 0);
  const widths = pcts.map((n) => (total > 0 ? ((n ?? 0) / total) * 100 : 100 / items.length));
  let x = 20;
  return (
    <svg viewBox="0 0 640 330" className="w-full max-w-lg mx-auto" role="img" aria-label="Split">
      {items.map((item, i) => {
        const w = (widths[i] / 100) * 600; const bx = x; x += w;
        const pct = pcts[i];
        return (
          <g key={i} style={TRANS} opacity={active < 0 || i === active ? 1 : 0.55}>
            <rect x={bx} y="86" width={Math.max(w - 4, 8)} height="92" rx="12" fill={c.cols[i % c.cols.length]} />
            <text x={bx + w / 2} y="128" textAnchor="middle" fontSize={w > 90 ? 30 : 20} fontWeight="900" fill="#fff">
              {pct != null ? `${pct}%` : item.value || ""}
            </text>
            <text x={bx + w / 2} y="156" textAnchor="middle" fontSize="13" fontWeight="800" fill="#fff">{short(item.label, 16)}</text>
            <text x={Math.min(600, Math.max(40, bx + w / 2))} y="206" textAnchor="middle" fontSize="12" fontWeight="600" fill={c.dim}>{short(item.note || "", 22)}</text>
          </g>
        );
      })}
      {handshake ? (
        <g>
          <path d="M196 268 L292 238 L348 238 L444 268 L404 306 L320 282 L236 306 Z" fill={c.gold} opacity="0.9" />
          <path d="M292 238 L320 282 L348 238" fill="none" stroke="#111" strokeWidth="5" strokeLinejoin="round" />
          <text x="320" y="326" textAnchor="middle" fontSize="14" fontWeight="900" fill={c.ink}>SHAKE ON IT — LEDGER TRACKS EVERY DOLLAR</text>
        </g>
      ) : (
        <text x="320" y="262" textAnchor="middle" fontSize="14" fontWeight="800" fill={c.dim}>
          every slice has a job — see where the leak is
        </text>
      )}
    </svg>
  );
}

/* 1% rule: one small slice at risk, the rest protected. */
function RiskOnePercent({ items, active, c }: { items: SubjectSceneItem[]; active: number; c: Pal }) {
  return (
    <svg viewBox="0 0 640 330" className="w-full max-w-lg mx-auto" role="img" aria-label="1 percent rule">
      <rect x="20" y="92" width="600" height="86" rx="14" fill={c.green} opacity="0.85" />
      <rect x="20" y="92" width="26" height="86" rx="12" fill={c.red} />
      <text x="33" y="142" textAnchor="middle" fontSize="15" fontWeight="900" fill="#fff">1%</text>
      <text x="340" y="130" textAnchor="middle" fontSize="24" fontWeight="900" fill="#fff">99% STAYS SAFE</text>
      <text x="340" y="158" textAnchor="middle" fontSize="13" fontWeight="700" fill="#fff">ten losses in a row and you're still in the game</text>
      <line x1="46" y1="92" x2="46" y2="58" stroke={c.red} strokeWidth="4" />
      <text x="46" y="46" textAnchor="middle" fontSize="14" fontWeight="900" fill={c.red}>AT RISK</text>
      {items.map((item, i) => (
        <g key={i} style={TRANS} opacity={active < 0 || i <= active ? 1 : 0.45}>
          <text x={110 + i * 210} y="232" textAnchor="middle" fontSize="15" fontWeight="900" fill={i === active ? c.gold : c.ink}>{short(item.label, 18)}</text>
          <text x={110 + i * 210} y="256" textAnchor="middle" fontSize="12" fontWeight="600" fill={c.dim}>{short(item.note || "", 26)}</text>
        </g>
      ))}
    </svg>
  );
}

/* Tilt meter: needle in the red, plan pulls it back to calm. */
function TiltMeter({ items, active, c }: { items: SubjectSceneItem[]; active: number; c: Pal }) {
  const frac = active < 0 ? 0.5 : active === 0 ? 0.88 : 0.22; // tilted first, plan calms it
  const a = Math.PI * (1 - frac);
  const cx = 320, cy = 228, r = 168;
  return (
    <svg viewBox="0 0 640 330" className="w-full max-w-lg mx-auto" role="img" aria-label="Tilt meter">
      <path d={`M${cx - r} ${cy} A${r} ${r} 0 0 1 ${cx - r * 0.34} ${cy - r * 0.94}`} fill="none" stroke={c.green} strokeWidth="30" />
      <path d={`M${cx - r * 0.34} ${cy - r * 0.94} A${r} ${r} 0 0 1 ${cx + r * 0.42} ${cy - r * 0.91}`} fill="none" stroke={c.gold} strokeWidth="30" />
      <path d={`M${cx + r * 0.42} ${cy - r * 0.91} A${r} ${r} 0 0 1 ${cx + r} ${cy}`} fill="none" stroke={c.red} strokeWidth="30" />
      <text x={cx - r + 6} y={cy + 34} fontSize="15" fontWeight="900" fill={c.green}>CALM · PLAN</text>
      <text x={cx + r - 6} y={cy + 34} textAnchor="end" fontSize="15" fontWeight="900" fill={c.red}>TILT · REVENGE</text>
      <line x1={cx} y1={cy} x2={cx + Math.cos(a) * (r - 34)} y2={cy - Math.sin(a) * (r - 34)}
        stroke={c.ink} strokeWidth="8" strokeLinecap="round" style={TRANS} />
      <circle cx={cx} cy={cy} r="14" fill={c.ink} />
      <text x={cx} y="52" textAnchor="middle" fontSize="17" fontWeight="900" fill={c.ink}>
        {active < 0 ? "same loss, two traders — the plan wins" : active === 0 ? "same loss — don't size up angry" : "plan says: size down, wait for the setup"}
      </text>
      {items.map((item, i) => (
        <g key={i} style={TRANS} opacity={active < 0 || i === active ? 1 : 0.5}>
          <text x={160 + i * 320} y="302" textAnchor="middle" fontSize="15" fontWeight="900" fill={i === active ? c.gold : c.ink}>{short(item.label, 20)}</text>
          <text x={160 + i * 320} y="324" textAnchor="middle" fontSize="12" fontWeight="600" fill={c.dim}>{short(item.note || "", 30)}</text>
        </g>
      ))}
    </svg>
  );
}

/* Journal page: ruled rows get logged, tagged, reviewed. */
function JournalPage({ items, active, c }: { items: SubjectSceneItem[]; active: number; c: Pal }) {
  return (
    <svg viewBox="0 0 640 330" className="w-full max-w-lg mx-auto" role="img" aria-label="Journal page">
      <rect x="150" y="24" width="340" height="286" rx="14" fill={c.card} stroke={c.gold} strokeWidth="3" />
      <line x1="196" y1="24" x2="196" y2="310" stroke={c.red} strokeWidth="3" opacity="0.6" />
      {[58, 104, 150, 196, 242, 288].map((y) => (
        <line key={y} x1="166" y1={y} x2="474" y2={y} stroke={c.faint} strokeWidth="2" />
      ))}
      <text x="320" y="50" textAnchor="middle" fontSize="16" fontWeight="900" fill={c.ink}>TRADE JOURNAL</text>
      {items.map((item, i) => {
        const y = 92 + i * 46;
        const done = active < 0 || i < active;
        return (
          <g key={i} style={TRANS} opacity={active < 0 || i <= active ? 1 : 0.4}>
            <rect x="210" y={y - 17} width="20" height="20" rx="5" fill={done ? c.green : "none"} stroke={c.green} strokeWidth="3" />
            {done && <path d={`M214 ${y - 7} l5 5 l8 -10`} fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" />}
            <text x="244" y={y} fontSize="16" fontWeight="900" fill={i === active ? c.gold : c.ink}>{short(item.label, 22)}</text>
            <text x="244" y={y + 20} fontSize="12" fontWeight="600" fill={c.dim}>{short(item.note || "", 36)}</text>
          </g>
        );
      })}
      <text x="86" y="170" textAnchor="middle" fontSize="13" fontWeight="800" fill={c.dim}>log it</text>
      <text x="556" y="170" textAnchor="middle" fontSize="13" fontWeight="800" fill={c.dim}>patterns confess</text>
    </svg>
  );
}

/* Invite: you → raised hand → join → they invite the next. */
function InviteNetwork({ items, active, c }: { items: SubjectSceneItem[]; active: number; c: Pal }) {
  const nodes = items.length >= 3 ? items : [...items, { label: "They invite", note: "the circle grows" }];
  const n = nodes.length;
  return (
    <svg viewBox="0 0 640 330" className="w-full max-w-lg mx-auto" role="img" aria-label="Invite flow">
      {nodes.map((item, i) => {
        const x = 84 + i * (472 / Math.max(1, n - 1));
        const y = i % 2 === 0 ? 128 : 196;
        const next = i < n - 1 ? { x: 84 + (i + 1) * (472 / Math.max(1, n - 1)), y: (i + 1) % 2 === 0 ? 128 : 196 } : null;
        return (
          <g key={i} style={TRANS} opacity={active < 0 || i <= active ? 1 : 0.45}>
            {next && <line x1={x + 40} y1={y} x2={next.x - 44} y2={next.y} stroke={i < active || active < 0 ? c.green : c.faint} strokeWidth="5" strokeDasharray="2 9" strokeLinecap="round" />}
            <circle cx={x} cy={y} r={i === 0 ? 46 : 40} fill={litFill(c, i, active)} stroke={i === active ? "#fff" : "none"} strokeWidth="3" />
            <text x={x} y={y - 2} textAnchor="middle" fontSize="13" fontWeight="900" fill={litText(c, i, active)}>{i === 0 ? "YOU" : short(item.label, 11)}</text>
            <text x={x} y={y + 16} textAnchor="middle" fontSize="10" fontWeight="800" fill={litText(c, i, active)}>{i === 0 ? short(item.label, 11) : item.value || "✋ raised hand"}</text>
            <text x={x} y={y + 66} textAnchor="middle" fontSize="12" fontWeight="700" fill={c.dim}>{short(item.note || "", 20)}</text>
          </g>
        );
      })}
      <text x="320" y="312" textAnchor="middle" fontSize="14" fontWeight="800" fill={c.dim}>warm hands first — never cold blasts, opt-out stops it</text>
    </svg>
  );
}

/* Gauge with the lesson's own zones (confidence %, RSI-style, credit). */
function Gauge({ items, active, c }: { items: SubjectSceneItem[]; active: number; c: Pal }) {
  const n = Math.max(items.length, 1);
  const w = 600 / n;
  const needle = 20 + (active < 0 ? 0.5 : (active + 0.5) / n) * 600;
  return (
    <svg viewBox="0 0 640 300" className="w-full max-w-lg mx-auto" role="img" aria-label="Gauge">
      {items.map((item, i) => (
        <g key={i} style={TRANS} opacity={active < 0 || i === active ? 1 : 0.6}>
          <rect x={20 + i * w + 3} y="96" width={w - 6} height="66" rx="12" fill={c.cols[i % c.cols.length]} />
          <text x={20 + i * w + w / 2} y="126" textAnchor="middle" fontSize="17" fontWeight="900" fill="#fff">{item.value || short(item.label, 12)}</text>
          <text x={20 + i * w + w / 2} y="148" textAnchor="middle" fontSize="12" fontWeight="800" fill="#fff">{item.value ? short(item.label, 14) : ""}</text>
          <text x={20 + i * w + w / 2} y="192" textAnchor="middle" fontSize="12" fontWeight="600" fill={c.dim}>{short(item.note || "", 24)}</text>
        </g>
      ))}
      <path d={`M${needle} 84 L${needle - 11} 60 L${needle + 11} 60 Z`} fill={c.ink} style={TRANS} />
      <line x1={needle} y1="84" x2={needle} y2="168" stroke={c.ink} strokeWidth="4" style={TRANS} />
      <text x="320" y="244" textAnchor="middle" fontSize="14" fontWeight="800" fill={c.dim}>a gauge, not a promise — read where it sits</text>
    </svg>
  );
}

/* Chart levels: per-subject candle series + the lesson's level labels. */
function ChartLevels({ items, heading, c }: { items: SubjectSceneItem[]; heading: string; c: Pal }) {
  const series = chartSeriesForSubject(`${heading} ${items.map((i) => i.label).join(" ")}`);
  const W = 640, H = 330, top = 46, bot = 40;
  const y = (p: number) => top + ((90 - p) / 60) * (H - top - bot);
  const cw = 600 / series.closes.length;
  const levelPrices = [78, 66, 52, 42];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full max-w-lg mx-auto" role="img" aria-label="Chart levels" data-chart-variant={series.variant}>
      {series.zone && (
        <rect x="20" y={y(series.zone[1])} width="600" height={Math.max(y(series.zone[0]) - y(series.zone[1]), 8)} fill={c.gold} opacity="0.16" />
      )}
      {series.closes.map((close, i) => {
        const open = i === 0 ? close - 3 : series.closes[i - 1];
        const x = 20 + i * cw + cw / 2;
        const col = close >= open ? c.green : c.red;
        const hi = Math.max(open, close) + 2.5 + (series.wickUp?.[i] ?? 0);
        const lo = Math.min(open, close) - 2.5 - (series.wickDown?.[i] ?? 0);
        return (
          <g key={i}>
            <line x1={x} y1={y(hi)} x2={x} y2={y(lo)} stroke={col} strokeWidth="3.5" />
            <rect x={x - cw * 0.3} y={y(Math.max(open, close))} width={cw * 0.6}
              height={Math.max(6, Math.abs(y(open) - y(close)))} fill={col} rx="3" />
          </g>
        );
      })}
      {items.slice(0, 4).map((item, i) => {
        const p = levelPrices[i];
        return (
          <g key={i}>
            <line x1="20" y1={y(p)} x2="620" y2={y(p)} stroke={c.cols[i % c.cols.length]} strokeWidth="3" strokeDasharray="9 7" />
            <text x="26" y={y(p) - 8} fontSize="14" fontWeight="900" fill={c.cols[i % c.cols.length]}>
              {short(item.label, 22)}{item.note ? ` — ${short(item.note, 26)}` : ""}
            </text>
          </g>
        );
      })}
      <text x="620" y="322" textAnchor="end" fontSize="11" fontWeight="600" fill={c.dim}>example illustration — not a live signal</text>
    </svg>
  );
}

/* Generic mechanisms, each drawn as itself (never a card grid). */
function Mechanism({ scene, items, center, active, c }: { scene: SubjectSceneKind; items: SubjectSceneItem[]; center?: string; active: number; c: Pal }) {
  const n = Math.max(items.length, 1);
  if (scene === "pipeline-flow") {
    const w = 600 / n;
    return (
      <svg viewBox="0 0 640 300" className="w-full max-w-lg mx-auto" role="img" aria-label="Pipeline">
        {items.map((item, i) => {
          const x = 20 + i * w;
          return (
            <g key={i} style={TRANS} opacity={active < 0 || i <= active ? 1 : 0.45}>
              <path d={`M${x} 78 L${x + w - 20} 78 L${x + w - 2} 138 L${x + w - 20} 198 L${x} 198 L${x + 18} 138 Z`}
                fill={litFill(c, i, active)} stroke={i === active ? "#fff" : "none"} strokeWidth="3" />
              <text x={x + w / 2 + 4} y="128" textAnchor="middle" fontSize="19" fontWeight="900" fill={litText(c, i, active)}>{i + 1}</text>
              <text x={x + w / 2 + 4} y="152" textAnchor="middle" fontSize="12" fontWeight="800" fill={litText(c, i, active)}>{short(item.label, 13)}</text>
              <text x={x + w / 2} y="228" textAnchor="middle" fontSize="11.5" fontWeight="600" fill={c.dim}>{short(item.note || "", 20)}</text>
            </g>
          );
        })}
        <text x="320" y="272" textAnchor="middle" fontSize="13" fontWeight="800" fill={c.dim}>work flows this way →</text>
      </svg>
    );
  }
  if (scene === "funnel") {
    return (
      <svg viewBox="0 0 640 330" className="w-full max-w-lg mx-auto" role="img" aria-label="Funnel">
        {items.map((item, i) => {
          const w = 560 - i * (380 / Math.max(1, n - 1));
          const y = 34 + i * (250 / n);
          return (
            <g key={i} style={TRANS} opacity={active < 0 || i <= active ? 1 : 0.45}>
              <path d={`M${320 - w / 2} ${y} H${320 + w / 2} L${320 + w / 2 - 26} ${y + 250 / n - 8} H${320 - w / 2 + 26} Z`}
                fill={litFill(c, i, active)} />
              <text x="320" y={y + 250 / n / 2 + 2} textAnchor="middle" fontSize="15" fontWeight="900" fill={litText(c, i, active)}>
                {short(item.label, 26)}{item.value ? ` · ${item.value}` : ""}
              </text>
            </g>
          );
        })}
      </svg>
    );
  }
  if (scene === "cycle-loop" || scene === "network-hub") {
    const cx = 320, cy = 164, rx = 218, ry = 102;
    return (
      <svg viewBox="0 0 640 330" className="w-full max-w-lg mx-auto" role="img" aria-label={scene === "cycle-loop" ? "Loop" : "Network"}>
        {scene === "cycle-loop"
          ? <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="none" stroke={c.faint} strokeWidth="5" strokeDasharray="4 8" />
          : items.map((_, i) => { const a = (i / n) * Math.PI * 2 - Math.PI / 2; return (
              <line key={i} x1={cx} y1={cy} x2={cx + Math.cos(a) * rx} y2={cy + Math.sin(a) * ry}
                stroke={active < 0 || i <= active ? c.green : c.faint} strokeWidth="4" style={TRANS} />); })}
        <circle cx={cx} cy={cy} r="56" fill={c.gold} />
        <text x={cx} y={cy + 5} textAnchor="middle" fontSize="14" fontWeight="900" fill="#111">{short(center || (scene === "cycle-loop" ? "↻ LOOP" : "YOU"), 16)}</text>
        {items.map((item, i) => {
          const a = (i / n) * Math.PI * 2 - Math.PI / 2;
          const x = cx + Math.cos(a) * rx, y = cy + Math.sin(a) * ry;
          return (
            <g key={i} style={TRANS} opacity={active < 0 || i <= active ? 1 : 0.45}>
              <circle cx={x} cy={y} r="42" fill={litFill(c, i, active)} stroke={i === active ? "#fff" : "none"} strokeWidth="3" />
              <text x={x} y={y + 4} textAnchor="middle" fontSize="12" fontWeight="900" fill={litText(c, i, active)}>{short(item.label, 12)}</text>
              <text x={x} y={y + (y > cy ? 62 : -54)} textAnchor="middle" fontSize="11.5" fontWeight="600" fill={c.dim}>{short(item.note || "", 20)}</text>
            </g>
          );
        })}
      </svg>
    );
  }
  if (scene === "contrast-vs") {
    const [a, b] = items;
    const side = (item: SubjectSceneItem | undefined, x: number, good: boolean) => item && (
      <g style={TRANS}>
        <rect x={x} y="52" width="272" height="196" rx="18" fill={good ? c.green : c.red} opacity="0.16" stroke={good ? c.green : c.red} strokeWidth="3.5" />
        <text x={x + 136} y="116" textAnchor="middle" fontSize="42" fontWeight="900" fill={good ? c.green : c.red}>{good ? "✓" : "✕"}</text>
        <text x={x + 136} y="160" textAnchor="middle" fontSize="17" fontWeight="900" fill={c.ink}>{short(item.label, 24)}</text>
        <text x={x + 136} y="192" textAnchor="middle" fontSize="13" fontWeight="600" fill={c.dim}>{short(item.note || "", 34)}</text>
      </g>
    );
    return (
      <svg viewBox="0 0 640 300" className="w-full max-w-lg mx-auto" role="img" aria-label="Contrast">
        {side(a, 20, false)}{side(b, 348, true)}
        <circle cx="320" cy="150" r="26" fill={c.gold} />
        <text x="320" y="157" textAnchor="middle" fontSize="15" fontWeight="900" fill="#111">VS</text>
      </svg>
    );
  }
  if (scene === "scale-balance") {
    const [a, b] = items;
    const tiltDeg = active <= 0 ? -7 : 5;
    return (
      <svg viewBox="0 0 640 330" className="w-full max-w-lg mx-auto" role="img" aria-label="Balance scale">
        <line x1="320" y1="56" x2="320" y2="268" stroke={c.ink} strokeWidth="8" strokeLinecap="round" />
        <circle cx="320" cy="50" r="13" fill={c.red} />
        <g style={{ transform: `rotate(${tiltDeg}deg)`, transformOrigin: "320px 74px", ...TRANS }}>
          <line x1="96" y1="74" x2="544" y2="74" stroke={c.ink} strokeWidth="8" strokeLinecap="round" />
        </g>
        {[{ item: a, x: 96, col: c.red, dy: tiltDeg * -2.2 }, { item: b, x: 544, col: c.green, dy: tiltDeg * 2.2 }].map(({ item, x, col, dy }, i) => item && (
          <g key={i} style={{ transform: `translateY(${dy}px)`, ...TRANS }}>
            <path d={`M${x} 74 L${x - 52} 168 M${x} 74 L${x + 52} 168`} stroke={c.dim} strokeWidth="4" />
            <path d={`M${x - 66} 168 A66 32 0 0 0 ${x + 66} 168 Z`} fill={col} />
            <text x={x} y="232" textAnchor="middle" fontSize="16" fontWeight="900" fill={col}>{short(item.label, 22)}</text>
            <text x={x} y="256" textAnchor="middle" fontSize="12.5" fontWeight="600" fill={c.dim}>{short(item.note || "", 28)}</text>
          </g>
        ))}
        <rect x="238" y="268" width="164" height="16" rx="8" fill={c.ink} />
      </svg>
    );
  }
  if (scene === "timeline-road") {
    return (
      <svg viewBox="0 0 640 300" className="w-full max-w-lg mx-auto" role="img" aria-label="Timeline">
        <line x1="36" y1="150" x2="604" y2="150" stroke={c.faint} strokeWidth="8" strokeLinecap="round" />
        <line x1="36" y1="150" x2={36 + ((Math.max(active, 0)) / Math.max(1, n - 1)) * 568} y2="150" stroke={c.green} strokeWidth="8" strokeLinecap="round" style={TRANS} />
        {items.map((item, i) => {
          const x = 36 + (i / Math.max(1, n - 1)) * 568;
          const above = i % 2 === 0;
          return (
            <g key={i} style={TRANS} opacity={active < 0 || i <= active ? 1 : 0.45}>
              <line x1={x} y1="150" x2={x} y2={above ? 96 : 204} stroke={i <= active || active < 0 ? c.green : c.faint} strokeWidth="3.5" />
              <circle cx={x} cy="150" r={i === active ? 24 : 19} fill={litFill(c, i, active)} stroke={i === active ? "#fff" : "none"} strokeWidth="3" />
              <text x={x} y="156" textAnchor="middle" fontSize="15" fontWeight="900" fill={litText(c, i, active)}>{i + 1}</text>
              <text x={Math.min(588, Math.max(52, x))} y={above ? 82 : 232} textAnchor="middle" fontSize="13.5" fontWeight="900" fill={i === active ? c.gold : c.ink}>{short(item.label, 16)}</text>
              <text x={Math.min(588, Math.max(52, x))} y={above ? 62 : 254} textAnchor="middle" fontSize="11.5" fontWeight="600" fill={c.dim}>{short(item.value || item.note || "", 20)}</text>
            </g>
          );
        })}
      </svg>
    );
  }
  if (scene === "layers-stack") {
    return (
      <svg viewBox="0 0 640 330" className="w-full max-w-lg mx-auto" role="img" aria-label="Layers">
        {items.map((item, i) => {
          const w = 380 + i * (200 / Math.max(1, n - 1));
          const y = 36 + i * (252 / n);
          const last = i === n - 1;
          return (
            <g key={i} style={TRANS} opacity={active < 0 || i <= active ? 1 : 0.45}>
              <rect x={320 - w / 2} y={y} width={w} height={252 / n - 10} rx="12"
                fill={last ? c.ink : c.card} stroke={c.cols[i % c.cols.length]} strokeWidth="3.5" />
              <text x="320" y={y + 252 / n / 2 - 2} textAnchor="middle" fontSize="16" fontWeight="900" fill={last ? "#fff" : c.ink}>{short(item.label, 30)}</text>
              <text x="320" y={y + 252 / n / 2 + 20} textAnchor="middle" fontSize="12" fontWeight="600" fill={last ? "#c9ccd1" : c.dim}>{short(item.note || "", 40)}</text>
            </g>
          );
        })}
      </svg>
    );
  }
  // anatomy-parts: labeled parts with leader lines into the subject.
  return (
    <svg viewBox="0 0 640 330" className="w-full max-w-lg mx-auto" role="img" aria-label="Parts">
      <rect x="252" y="42" width="136" height="246" rx="20" fill={c.card} stroke={c.gold} strokeWidth="3.5" />
      <text x="320" y="158" textAnchor="middle" fontSize="15" fontWeight="900" fill={c.ink}>{short(center || "THE SUBJECT", 14)}</text>
      <text x="320" y="182" textAnchor="middle" fontSize="11.5" fontWeight="700" fill={c.dim}>part by part</text>
      {items.map((item, i) => {
        const left = i % 2 === 0;
        const row = Math.floor(i / 2);
        const y = 78 + row * 84;
        const x = left ? 128 : 512;
        return (
          <g key={i} style={TRANS} opacity={active < 0 || i <= active ? 1 : 0.45}>
            <line x1={left ? 196 : 444} y1={y} x2={left ? 252 : 388} y2={84 + i * (180 / Math.max(1, n - 1))} stroke={c.cols[i % c.cols.length]} strokeWidth="3.5" />
            <circle cx={left ? 252 : 388} cy={84 + i * (180 / Math.max(1, n - 1))} r="7" fill={c.cols[i % c.cols.length]} />
            <circle cx={x} cy={y - 6} r="17" fill={litFill(c, i, active)} />
            <text x={x} y={y} textAnchor="middle" fontSize="14" fontWeight="900" fill={litText(c, i, active)}>{i + 1}</text>
            <text x={x} y={y + 26} textAnchor="middle" fontSize="14" fontWeight="900" fill={i === active ? c.gold : c.ink}>{short(item.label, 18)}</text>
            <text x={x} y={y + 46} textAnchor="middle" fontSize="11.5" fontWeight="600" fill={c.dim}>{short(item.note || "", 24)}</text>
          </g>
        );
      })}
    </svg>
  );
}

export function SubjectSceneDiagram({ scene, imageIds = [], items, heading, center, active = -1, variant = "dark" }: P) {
  const c = pal(variant);
  if (scene === "exact-chart" && imageIds.length) {
    return (
      <div className={variant === "dark" ? "rounded-xl bg-[#f7f3e8] p-3" : ""} data-subject-scene={scene} data-image-id={imageIds[0]}>
        <SubjectImageDiagram imageId={imageIds[0]} />
      </div>
    );
  }
  if (scene === "candle-pair" && imageIds.length >= 2) {
    return (
      <div className={`grid grid-cols-1 sm:grid-cols-2 gap-3 ${variant === "dark" ? "rounded-xl bg-[#f7f3e8] p-3" : ""}`}
        data-subject-scene={scene} data-image-id={imageIds.join("+")}>
        {imageIds.slice(0, 2).map((id) => <SubjectImageDiagram key={id} imageId={id} />)}
      </div>
    );
  }
  const body = (() => {
    switch (scene) {
      case "position-size": return <Dials items={items} active={active} c={c} formula />;
      case "dials": return <Dials items={items} active={active} c={c} />;
      case "privacy-lock": case "insurance-umbrella": case "ethics-redlines":
      case "wallet-vault": case "news-filter": case "guardrail-shield":
        return <ShieldFamily scene={scene} items={items} active={active} c={c} />;
      case "split-bar": return <SplitBar items={items} active={active} c={c} />;
      case "profit-split-close": return <SplitBar items={items} active={active} c={c} handshake />;
      case "risk-one-percent": return <RiskOnePercent items={items} active={active} c={c} />;
      case "tilt-meter": return <TiltMeter items={items} active={active} c={c} />;
      case "journal-page": return <JournalPage items={items} active={active} c={c} />;
      case "invite-network": return <InviteNetwork items={items} active={active} c={c} />;
      case "gauge": return <Gauge items={items} active={active} c={c} />;
      case "chart-levels": return <ChartLevels items={items} heading={heading} c={c} />;
      default: return <Mechanism scene={scene} items={items} center={center} active={active} c={c} />;
    }
  })();
  return <div data-subject-scene={scene}>{body}</div>;
}
