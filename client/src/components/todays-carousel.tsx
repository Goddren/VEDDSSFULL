import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Layers, X } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import VeddLogo from "@/components/ui/vedd-logo";
import { ShareButton } from "@/components/share-button";
import { LessonDiagram } from "@/components/lesson-visual";
import { carouselShareText, carouselShareUrl } from "@shared/share-links";

/* Today's Carousel (Dec 12, 2026) — the daily deck on Vault Home.
   Chris's locked rules: the Word + Supreme Mathematics lesson +
   Scripture, concept diagrams teaching the exact subject, real
   current events, the daily sentiment + shadow/paper signals, one
   example chart with support/resistance + a risk line labeled
   not-a-signal — in the locked style: white/cream, heavy black type,
   red underline/script, the real logo, numbered slides, kickers, a
   disclaimer footer on every slide, street language, no profit
   promises. Slides render natively from the structured deck the API
   serves (daily_carousels) — no PNG dependency. Kill switch
   TODAYS_CAROUSEL=off 404s the API and this card hides itself. */

type CarouselSlide = {
  type: string;
  kicker: string;
  title: string;
  body: string;
  payload: Record<string, any>;
};
export type CarouselDeck = {
  id: number;
  date: string;
  lessonNumber: number;
  word: string;
  principle: string;
  scripture: string;
  hook: string;
  sentiment: Record<string, any>;
  signals: Record<string, any>;
  slides: CarouselSlide[];
  status: string;
  disclaimer: string;
};
type CarouselReward = { action: string; amount: number; earnedToday: number; completed: boolean };
type TodayData = { enabled: boolean; today: string; isToday: boolean; deck: CarouselDeck; reward?: CarouselReward };
type ArchiveData = { enabled: boolean; decks: CarouselDeck[] };

const RED = "#E63B32";
const GREEN = "#1F9D63";
const INK = "#111111";
const GRAY = "#55585c";

function fmtDate(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  return d.toLocaleDateString("en-US", {
    weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
  });
}

/** Red hand-drawn underline under the highlighted word (cover style). */
function Underlined({ text }: { text: string }) {
  return (
    <span className="relative whitespace-nowrap">
      {text}
      <svg viewBox="0 0 100 14" preserveAspectRatio="none" aria-hidden
        className="absolute left-[-2%] bottom-[-0.12em] w-[104%] h-[0.16em] overflow-visible">
        <path d="M2 9 C 28 4, 62 12, 98 6" stroke={RED} strokeWidth="6" fill="none" strokeLinecap="round" />
      </svg>
    </span>
  );
}

function TitleWith({ title, mark, script }: { title: string; mark?: string; script?: boolean }) {
  if (!mark || !title.includes(mark)) return <>{title}</>;
  const [before, after] = title.split(mark);
  return (
    <>
      {before}
      {script
        ? <span className="italic" style={{ color: RED }}>{mark}</span>
        : <Underlined text={mark} />}
      {after}
    </>
  );
}

/* ── Concept diagram: the guardrail (the line you set while calm) ── */
function GuardrailDiagram({ labels }: { labels: Record<string, any> }) {
  const G = 340;
  const figure = (cx: number, col: string) => (
    <g stroke={col} strokeLinecap="round">
      <circle cx={cx} cy={G - 118} r="24" fill={col} stroke="none" />
      <line x1={cx} y1={G - 92} x2={cx} y2={G - 38} strokeWidth="13" />
      <line x1={cx} y1={G - 38} x2={cx - 26} y2={G} strokeWidth="12" />
      <line x1={cx} y1={G - 38} x2={cx + 28} y2={G} strokeWidth="12" />
      <line x1={cx} y1={G - 80} x2={cx + 44} y2={G - 58} strokeWidth="11" />
    </g>
  );
  const txt = (x: number, y: number, t: string, size: number, col: string,
    anchor: "start" | "middle" | "end" = "start", weight = 900) => (
    <text x={x} y={y} textAnchor={anchor} fontWeight={weight} fontSize={size} fill={col}>{t}</text>
  );
  return (
    <svg viewBox="0 0 880 500" className="w-full h-auto" role="img"
      aria-label="Diagram: calm you sets a guardrail — your risk line — before the cliff, so scared you cannot drive the account off the drop.">
      <rect x="610" y={G} width="270" height={500 - G} fill={RED} opacity="0.10" />
      <path d={`M0 ${G} H610 V500 H0 Z`} fill="#EFEFE9" />
      <line x1="0" y1={G} x2="610" y2={G} stroke={INK} strokeWidth="6" />
      <line x1="610" y1={G} x2="610" y2="500" stroke={INK} strokeWidth="6" />
      {[478, 540, 600].map((px) => (
        <rect key={px} x={px - 7} y={G - 128} width="14" height="128" rx="6" fill={INK} />
      ))}
      <rect x="462" y={G - 140} width="152" height="26" rx="13" fill={RED} />
      <rect x="462" y={G - 88} width="152" height="18" rx="9" fill={RED} opacity="0.65" />
      {txt(614, G - 246, labels.railNote ?? "the guardrail", 24, GRAY, "end", 600)}
      {txt(614, G - 216, labels.rail ?? "YOUR RISK LINE", 30, RED, "end")}
      {figure(140, GREEN)}
      {txt(140, G - 216, labels.calm ?? "CALM YOU", 30, GREEN, "middle")}
      {txt(140, G - 186, labels.calmNote ?? "sets the line", 24, GRAY, "middle", 600)}
      {figure(318, INK)}
      {txt(318, G - 176, labels.scared ?? "SCARED YOU", 30, INK, "middle")}
      {txt(318, G - 146, labels.scaredNote ?? "honors it", 24, GRAY, "middle", 600)}
      <path d={`M366 ${G - 58} H458`} stroke={RED} strokeWidth="6" strokeLinecap="round" />
      {txt(745, G + 64, labels.drop ?? "THE DROP", 32, RED, "middle")}
      {(labels.dropNotes ?? ["revenge trades", "blown account"]).map((n: string, i: number) => (
        <text key={n} x="745" y={G + 102 + i * 32} textAnchor="middle" fontWeight="600" fontSize="24" fill={GRAY}>{n}</text>
      ))}
      {txt(20, 476, labels.ground ?? "solid ground: your plan", 24, GRAY, "start", 600)}
    </svg>
  );
}

/* ── Concept diagram: the three dials the rule locks ── */
function DialSvg({ needleDeg, col }: { needleDeg: number; col: string }) {
  const cx = 110, cy = 108, r = 88;
  const a = ((180 - needleDeg) * Math.PI) / 180;
  const nx = cx + (r - 26) * Math.cos(a);
  const ny = cy - (r - 26) * Math.sin(a);
  return (
    <svg viewBox="0 0 220 128" className="w-full h-auto" aria-hidden>
      <path d={`M${cx - r} ${cy} A${r} ${r} 0 0 1 ${cx + r} ${cy}`} fill="none" stroke="#E1E1E5" strokeWidth="20" strokeLinecap="round" />
      <path d={`M${cx - r} ${cy} A${r} ${r} 0 0 1 ${cx} ${cy - r}`} fill="none" stroke={col} strokeWidth="20" strokeLinecap="round" opacity="0.9" />
      <line x1={cx} y1={cy} x2={nx} y2={ny} stroke={INK} strokeWidth="9" strokeLinecap="round" />
      <circle cx={cx} cy={cy} r="13" fill={INK} />
    </svg>
  );
}

function DialsDiagram({ payload }: { payload: Record<string, any> }) {
  const cols = [GREEN, RED, INK];
  const dials: any[] = Array.isArray(payload.dials) ? payload.dials : [];
  return (
    <div>
      <div className="flex gap-[2cqw] mt-[4cqw]">
        {dials.map((d, i) => (
          <div key={d.step ?? i} className="flex-1 rounded-[3cqw] border-2 border-[#ECECE6] bg-[#FAFAF7] px-[2.5cqw] py-[3cqw] text-center">
            <DialSvg needleDeg={Number(d.needleDeg ?? 90)} col={cols[i % cols.length]} />
            <p className="font-black text-[3.4cqw] mt-[1cqw]">{d.step}</p>
            <p className="font-black text-[3.8cqw] leading-tight mt-[0.8cqw]" style={{ color: RED }}>{d.value}</p>
            <p className="font-semibold text-[2.7cqw] leading-snug mt-[1cqw]" style={{ color: GRAY }}>{d.note}</p>
          </div>
        ))}
      </div>
      {payload.lockTitle && (
        <div className="mt-[3cqw] rounded-[2.5cqw] bg-[#111] text-white px-[4cqw] py-[3cqw] flex items-center gap-[3cqw]">
          <svg viewBox="0 0 46 46" className="w-[6cqw] h-[6cqw] shrink-0" aria-hidden>
            <rect x="8" y="20" width="30" height="22" rx="5" fill={RED} />
            <path d="M15 20 v-5 a8 8 0 0 1 16 0 v5" fill="none" stroke={RED} strokeWidth="5" />
            <circle cx="23" cy="31" r="4" fill="#fff" />
          </svg>
          <div>
            <p className="font-black text-[3.6cqw] leading-tight">{payload.lockTitle}</p>
            <p className="font-semibold text-[2.8cqw] text-[#c9ccd1] leading-snug">{payload.lockBody}</p>
          </div>
        </div>
      )}
      {payload.closing && (
        <p className="font-medium text-[3.6cqw] leading-relaxed mt-[4cqw] text-[#33373b]">{payload.closing}</p>
      )}
    </div>
  );
}

/* ── Concept diagram: chase vs. rule, two drawn paths ── */
function ContrastPathsDiagram({ labels }: { labels: Record<string, any> }) {
  const txt = (x: number, y: number, t: string, size: number, col: string,
    anchor: "start" | "middle" | "end" = "start", weight = 900, italic = false) => (
    <text x={x} y={y} textAnchor={anchor} fontWeight={weight} fontSize={size} fill={col}
      fontStyle={italic ? "italic" : undefined}>{t}</text>
  );
  return (
    <svg viewBox="0 0 880 560" className="w-full h-auto" role="img"
      aria-label="Diagram: the chase buys the bounce with no line and ends praying; the rule stops at the risk line with a small loss, still in the game.">
      {txt(8, 44, labels.chase ?? "THE CHASE — no line", 30, RED)}
      <path d="M20 190 C 220 120, 420 84, 600 96 C 720 104, 800 190, 838 300"
        fill="none" stroke={RED} strokeWidth="7" strokeDasharray="14 10" strokeLinecap="round" />
      <circle cx="300" cy="112" r="12" fill={RED} />
      {txt(300, 78, labels.chaseNote ?? "FOMO buys the bounce", 24, GRAY, "middle", 600)}
      <path d="M812 292 L852 332 M852 292 L812 332" stroke={RED} strokeWidth="9" strokeLinecap="round" />
      {txt(832, 382, labels.chaseEnd ?? "praying", 26, RED, "middle", 800, true)}
      <line x1="0" y1="408" x2="880" y2="408" stroke="#E1E1E5" strokeWidth="3" />
      {txt(8, 456, labels.rule ?? "THE RULE — line holds", 30, GREEN)}
      <rect x="612" y="452" width="16" height="92" rx="6" fill={INK} />
      {txt(620, 440, labels.rail ?? "RISK LINE", 24, INK, "middle")}
      <path d="M20 540 C 220 500, 420 486, 560 512 L604 522" fill="none" stroke={GREEN} strokeWidth="7" strokeLinecap="round" />
      <circle cx="604" cy="522" r="12" fill={GREEN} />
      {(labels.ruleEnd ?? ["small loss,", "still in the game"]).map((n: string, i: number) => (
        <text key={n} x="656" y={500 + i * 34} fontWeight="800" fontSize="26" fill={INK}>{n}</text>
      ))}
    </svg>
  );
}

/* ── The one chart: candles + support/resistance + the risk line ── */
function ChartLevels({ payload }: { payload: Record<string, any> }) {
  const W = 880, H = 520;
  const closes: number[] = Array.isArray(payload.closes) ? payload.closes.map(Number) : [];
  const top = Number(payload.top ?? Math.max(...closes));
  const bottom = Number(payload.bottom ?? Math.min(...closes));
  const y = (p: number) => ((top - p) / (top - bottom)) * H;
  const opens = closes.length ? [closes[0] + 150, ...closes.slice(0, -1)] : [];
  const cw = closes.length ? W / closes.length : W;
  const bw = cw * 0.58;
  const fmt = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
  const level = (p: number, col: string, label: string, opts: { dash?: string; ly?: number; anchor?: "start" | "end"; lx?: number } = {}) => (
    <g key={label}>
      <line x1="0" y1={y(p)} x2={W} y2={y(p)} stroke={col} strokeWidth="4" strokeDasharray={opts.dash ?? "10 8"} />
      <text x={opts.lx ?? 8} y={opts.ly ?? y(p) - 14} textAnchor={opts.anchor ?? "start"}
        fontWeight="900" fontSize="30" fill={col}>{label}</text>
    </g>
  );
  const price = Number(payload.price ?? closes[closes.length - 1] ?? 0);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img"
      aria-label={`Example ${payload.symbol ?? ""} chart with resistance, support, and your risk line under support. Approximate levels, not a live signal.`}>
      {payload.resistance != null && (
        <rect x="0" y={y(Number(payload.resistance) + 200)} width={W}
          height={Math.max(0, y(Number(payload.resistance) - 200) - y(Number(payload.resistance) + 200))}
          fill={RED} opacity="0.08" />
      )}
      {payload.support != null && (
        <rect x="0" y={y(Number(payload.support) + 300)} width={W}
          height={Math.max(0, y(Number(payload.support) - 300) - y(Number(payload.support) + 300))}
          fill={GREEN} opacity="0.10" />
      )}
      {closes.map((c, i) => {
        const o = opens[i];
        const x = i * cw + cw / 2;
        const col = c >= o ? GREEN : RED;
        return (
          <g key={i}>
            <line x1={x} y1={y(Math.max(o, c) + 90)} x2={x} y2={y(Math.min(o, c) - 90)} stroke={col} strokeWidth="4" />
            <rect x={x - bw / 2} y={y(Math.max(o, c))} width={bw}
              height={Math.max(6, Math.abs(y(o) - y(c)))} fill={col} rx="3" />
          </g>
        );
      })}
      {payload.resistance != null && level(Number(payload.resistance), RED,
        `RESISTANCE ~${fmt(Number(payload.resistance))}`, { lx: W - 8, anchor: "end" })}
      {payload.support != null && level(Number(payload.support), GREEN,
        `SUPPORT ~${fmt(Number(payload.support))}`, { ly: y(Number(payload.support)) + 44 })}
      <circle cx={W - 30} cy={y(price)} r="11" fill={INK} />
      <text x={W - 30} y={y(price) - 52} textAnchor="end" fontWeight="900" fontSize="32" fill={INK}>
        {payload.priceLabel ?? fmt(price)}
      </text>
      {payload.priceNote && (
        <text x={W - 30} y={y(price) - 20} textAnchor="end" fontWeight="600" fontSize="23" fill={GRAY}>
          {payload.priceNote}
        </text>
      )}
      {payload.riskLine != null && level(Number(payload.riskLine), INK,
        `YOUR RISK LINE (STOP) ~${fmt(Number(payload.riskLine))}`,
        { dash: "2 10", ly: y(Number(payload.riskLine)) + 44 })}
      {payload.scriptNote && payload.riskLine != null && (
        <text x={W - 8} y={y(Number(payload.riskLine)) - 16} textAnchor="end"
          fontWeight="800" fontStyle="italic" fontSize="28" fill={RED}>{payload.scriptNote}</text>
      )}
    </svg>
  );
}

/* ── Daily sentiment gauge + the shadow/paper signals ── */
function SentimentGauge({ payload }: { payload: Record<string, any> }) {
  const needle = Math.min(98, Math.max(2, Number(payload.needlePct ?? 50)));
  const segs = [RED, "#F08A4B", "#F2C94C", "#7BC47F", GREEN];
  const labels = ["Extreme fear", "Fear", "Neutral", "Greed", "Extreme greed"];
  const signals: any[] = Array.isArray(payload.signals) ? payload.signals : [];
  return (
    <div>
      <div className="mt-[5cqw] rounded-[3cqw] border-2 border-[#ECECE6] bg-[#FAFAF7] px-[4cqw] pt-[7cqw] pb-[4cqw]">
        <div className="relative">
          <span className="absolute -top-[5.5cqw] -translate-x-1/2 whitespace-nowrap font-black text-[3.2cqw]"
            style={{ left: `${needle}%`, color: RED }}>▼ WE ARE HERE</span>
          <div className="flex h-[5cqw] rounded-full overflow-hidden">
            {segs.map((c) => <div key={c} className="flex-1" style={{ background: c }} />)}
          </div>
        </div>
        <div className="grid grid-cols-5 mt-[1.5cqw]">
          {labels.map((l) => (
            <span key={l} className="text-center font-bold uppercase tracking-wide text-[2.2cqw] text-[#8b8e93] leading-tight">{l}</span>
          ))}
        </div>
      </div>
      {signals.length > 0 && (
        <div className="flex gap-[2.5cqw] mt-[4cqw]">
          {signals.map((s, i) => (
            <div key={i} className="flex-1 rounded-[3cqw] bg-[#F1F1F3] px-[3.5cqw] py-[3.5cqw]">
              <p className="font-black text-[4.6cqw] leading-tight">{s.value}</p>
              <p className="font-semibold text-[2.8cqw] leading-snug mt-[1cqw]" style={{ color: GRAY }}>{s.label}</p>
            </div>
          ))}
        </div>
      )}
      {payload.caption && (
        <p className="font-semibold text-[2.8cqw] leading-relaxed mt-[3.5cqw] text-[#8b8e93]">{payload.caption}</p>
      )}
    </div>
  );
}

function SlideCard({ cardTitle, cardBody }: { cardTitle?: string; cardBody?: string }) {
  if (!cardTitle) return null;
  return (
    <div className="rounded-[3cqw] bg-[#F1F1F3] px-[5cqw] py-[4.5cqw] mt-[5cqw]">
      <p className="font-extrabold text-[4.4cqw] leading-snug">{cardTitle}</p>
      {cardBody && <p className="font-medium text-[3.2cqw] leading-relaxed mt-[1.5cqw]" style={{ color: GRAY }}>{cardBody}</p>}
    </div>
  );
}

/** One slide, rendered natively from its structured object. */
function CarouselSlideView({ slide, index, total, disclaimer }: {
  slide: CarouselSlide; index: number; total: number; disclaimer: string;
}) {
  const p = slide.payload ?? {};
  const footer = (
    <div className="flex items-baseline justify-between mt-auto pt-[3cqw]">
      <span className="font-medium text-[2.6cqw] text-[#8b8e93]">{disclaimer}</span>
      <span className="font-semibold text-[2.6cqw] tracking-[0.14em] text-[#8b8e93]">
        {String(index + 1).padStart(2, "0")} / {String(total).padStart(2, "0")}
      </span>
    </div>
  );
  // The wrapper is the container so the shell's own cqw padding scales
  // with the slide width (container units resolve against an ancestor).
  const shell = "relative flex h-full w-full flex-col overflow-hidden bg-[#FFFDF7] text-[#111] px-[7cqw] pt-[6cqw] pb-[5cqw]";

  if (slide.type === "cover" || slide.type === "scripture-cta") {
    return (
      <div className="h-full w-full [container-type:inline-size]">
      <div className={`${shell} items-center text-center`}>
        <p className="font-bold uppercase tracking-[0.34em] text-[2.8cqw]">{slide.kicker}</p>
        {slide.type === "cover" ? (
          <>
            <h3 className="font-black tracking-tight leading-[1.05] text-[11cqw] mt-[10cqw]">
              <TitleWith title={slide.title} mark={p.highlight} />
            </h3>
            <p className="font-medium text-[4cqw] leading-relaxed text-[#3a3d40] mt-[6cqw] max-w-[92%]">{slide.body}</p>
            <div className="flex-1" />
            <VeddLogo height={undefined} className="w-[42cqw] h-auto mb-[6cqw]" />
          </>
        ) : (
          <>
            <p className="font-extrabold tracking-tight leading-snug text-[6.2cqw] mt-[12cqw]">{slide.title}</p>
            {p.reference && (
              <p className="font-extrabold uppercase tracking-[0.18em] text-[3.4cqw] mt-[4cqw]" style={{ color: RED }}>
                {p.reference}
              </p>
            )}
            <p className="font-medium text-[4cqw] leading-relaxed text-[#3a3d40] mt-[6cqw] max-w-[92%]">{slide.body}</p>
            <div className="flex-1" />
            <VeddLogo height={undefined} className="w-[42cqw] h-auto mb-[4cqw]" />
            {p.cta && (
              <a href={typeof p.href === "string" ? p.href : "/ambassador-training"}
                className="relative z-10 inline-block rounded-full bg-[#111] text-white font-bold tracking-wide text-[3.4cqw] px-[6cqw] py-[3.2cqw] mb-[4cqw]">
                {p.cta}
              </a>
            )}
          </>
        )}
        <div className="w-full">{footer}</div>
      </div>
      </div>
    );
  }

  return (
    <div className="h-full w-full [container-type:inline-size]">
    <div className={shell}>
      <div className="flex items-center justify-between gap-[3cqw]">
        <VeddLogo height={undefined} className="w-[17cqw] h-auto shrink-0" />
        <p className="font-bold uppercase tracking-[0.3em] text-[2.3cqw] text-right">{slide.kicker}</p>
      </div>
      <h3 className="font-black tracking-tight leading-[1.04] text-[8.6cqw] mt-[6cqw]">
        <TitleWith title={slide.title} mark={p.scriptWord} script />
      </h3>
      {slide.type === "word" && (
        <>
          <p className="font-medium text-[3.9cqw] leading-relaxed text-[#33373b] mt-[5cqw]">{slide.body}</p>
          <svg viewBox="0 0 34 46" className="w-[4cqw] h-auto mt-[5cqw] ml-[1cqw]" aria-hidden>
            <path d="M17 3 V38 M6 28 L17 41 L28 28" stroke={RED} strokeWidth="5.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <SlideCard cardTitle={p.cardTitle} cardBody={p.cardBody} />
        </>
      )}
      {slide.type === "concept-diagram" && (
        <>
          {p.variant === "dials" ? (
            <>
              <p className="font-medium text-[3.9cqw] leading-relaxed text-[#33373b] mt-[4cqw]">{slide.body}</p>
              <DialsDiagram payload={p} />
            </>
          ) : (
            <>
              <div className="rounded-[3cqw] border-2 border-[#ECECE6] bg-[#FAFAF7] px-[3.5cqw] pt-[4cqw] pb-[3cqw] mt-[5cqw]">
                {p.variant === "lesson-visual" && p.visual
                  ? <LessonDiagram visual={p.visual} />
                  : p.variant === "guardrail"
                    ? <GuardrailDiagram labels={p.labels ?? {}} />
                    : <ContrastPathsDiagram labels={p.labels ?? {}} />}
                {p.caption && (
                  <p className="font-semibold text-[2.8cqw] leading-relaxed mt-[2.5cqw] text-[#8b8e93]">{p.caption}</p>
                )}
              </div>
              {slide.body && (
                <p className="font-medium text-[3.9cqw] leading-relaxed text-[#33373b] mt-[4.5cqw]">{slide.body}</p>
              )}
              {p.lockTitle && (
                <div className="mt-[3cqw] rounded-[2.5cqw] bg-[#111] text-white px-[4cqw] py-[3cqw]">
                  <p className="font-black text-[3.6cqw] leading-tight">{p.lockTitle}</p>
                  <p className="font-semibold text-[2.8cqw] text-[#c9ccd1] leading-snug">{p.lockBody}</p>
                </div>
              )}
              {p.closing && (
                <p className="font-medium text-[3.6cqw] leading-relaxed mt-[3.5cqw] text-[#33373b]">{p.closing}</p>
              )}
              <SlideCard cardTitle={p.cardTitle} cardBody={p.cardBody} />
            </>
          )}
        </>
      )}
      {slide.type === "stat-cards" && (
        <>
          <p className="font-medium text-[3.9cqw] leading-relaxed text-[#33373b] mt-[5cqw]">{slide.body}</p>
          <div className="flex gap-[2.5cqw] mt-[5cqw]">
            {(Array.isArray(p.stats) ? p.stats : []).map((s: any, i: number) => (
              <div key={i} className="flex-1 rounded-[3cqw] bg-[#F1F1F3] px-[4cqw] py-[4.5cqw]">
                <p className="font-black tracking-tight text-[6.4cqw] leading-none">{s.value}</p>
                <p className="font-semibold text-[2.9cqw] leading-snug mt-[1.5cqw]" style={{ color: GRAY }}>{s.label}</p>
              </div>
            ))}
          </div>
          <SlideCard cardTitle={p.cardTitle} cardBody={p.cardBody} />
        </>
      )}
      {slide.type === "sentiment-gauge" && (
        <>
          <SentimentGauge payload={p} />
          <p className="font-medium text-[3.9cqw] leading-relaxed text-[#33373b] mt-[4.5cqw]">{slide.body}</p>
        </>
      )}
      {slide.type === "chart-levels" && (
        <>
          <div className="rounded-[3cqw] border-2 border-[#ECECE6] bg-[#FAFAF7] px-[3.5cqw] pt-[4cqw] pb-[3cqw] mt-[5cqw]">
            <ChartLevels payload={p} />
            {p.caption && (
              <p className="font-semibold text-[2.8cqw] leading-relaxed mt-[2.5cqw] text-[#8b8e93]">{p.caption}</p>
            )}
          </div>
          <p className="font-medium text-[3.9cqw] leading-relaxed text-[#33373b] mt-[4.5cqw]">{slide.body}</p>
        </>
      )}
      {footer}
    </div>
    </div>
  );
}

/** Full-screen swipeable deck viewer: swipe, tap the sides, arrows,
 *  progress dots, slide numbers, and the archive by lesson/date. */
export function CarouselViewer({ initialDeck, startInArchive, reward, onEarned, onClose, publicMode = false, initialIndex = 0 }: {
  initialDeck: CarouselDeck;
  startInArchive: boolean;
  reward?: CarouselReward;
  onEarned: () => void;
  onClose: () => void;
  /** Public share landing: read-only, no token pay, no archive fetch. */
  publicMode?: boolean;
  initialIndex?: number;
}) {
  const [deck, setDeck] = useState(initialDeck);
  const [index, setIndex] = useState(() =>
    Math.min(Math.max(0, initialIndex), Math.max(0, initialDeck.slides.length - 1)));
  const [archiveOpen, setArchiveOpen] = useState(startInArchive);
  const [payState, setPayState] = useState<"idle" | "paying" | "earned" | "already" | "capped">(
    reward?.completed ? "already" : "idle");
  const payFired = useRef(false);
  const touchX = useRef<number | null>(null);
  const total = deck.slides.length;
  const isCurrentDeck = deck.id === initialDeck.id;

  /* Reaching the last slide of the current deck completes it:
     +20 VEDD once per Chicago day (server enforces idempotency +
     caps; archive decks never pay). */
  useEffect(() => {
    if (publicMode || !isCurrentDeck || archiveOpen || index < total - 1 || payFired.current) return;
    if (reward?.completed) { setPayState("already"); return; }
    payFired.current = true;
    setPayState("paying");
    apiRequest("POST", "/api/carousels/today/complete")
      .then((r) => r.json())
      .then((d) => {
        if (d?.rewarded) { setPayState("earned"); onEarned(); }
        else if (d?.alreadyEarned) { setPayState("already"); onEarned(); }
        else setPayState("capped");
      })
      .catch(() => setPayState("idle"));
  }, [index, total, isCurrentDeck, archiveOpen, reward?.completed, onEarned, publicMode]);

  const { data: archive } = useQuery<ArchiveData>({
    queryKey: ["/api/carousels"],
    queryFn: () => apiRequest("GET", "/api/carousels").then((r) => r.json()),
    enabled: archiveOpen && !publicMode,
  });

  const go = useCallback((dir: number) => {
    setIndex((i) => Math.min(total - 1, Math.max(0, i + dir)));
  }, [total]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, onClose]);

  const openDeck = (d: CarouselDeck) => {
    setDeck(d);
    setIndex(0);
    setArchiveOpen(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black/90" role="dialog" aria-modal="true"
      aria-label={`Today's Carousel — Lesson ${deck.lessonNumber} ${deck.principle}: ${deck.word}`}>
      <div className="flex items-center justify-between gap-3 px-4 py-3 text-white">
        <div className="min-w-0">
          <p className="font-extrabold leading-tight truncate">
            Lesson {deck.lessonNumber} — {deck.principle}: {deck.word}
          </p>
          <p className="text-xs text-gray-300">{fmtDate(deck.date)} · slide {index + 1} of {total}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <ShareButton dark label="Share deck"
            title={`Lesson ${deck.lessonNumber} — ${deck.principle}: ${deck.word}`}
            text={carouselShareText(deck)} url={carouselShareUrl(deck.date)} />
          <ShareButton dark label="Share slide"
            title={deck.slides[index]?.title ?? deck.word}
            text={carouselShareText(deck, index)} url={carouselShareUrl(deck.date, index)} />
          {!publicMode && (
          <button type="button" onClick={() => setArchiveOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-sm font-bold hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400">
            <Layers className="h-4 w-4" /> Archive
          </button>
          )}
          <button type="button" onClick={onClose} aria-label="Close carousel"
            className="rounded-lg bg-white/10 p-2 hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400">
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div className="h-1 bg-white/15 mx-4 rounded-full overflow-hidden" aria-hidden>
        <div className="h-full bg-red-500 transition-all duration-300"
          style={{ width: `${total ? ((index + 1) / total) * 100 : 0}%` }} />
      </div>

      {archiveOpen ? (
        <div className="flex-1 overflow-y-auto px-4 py-4">
          <p className="text-white font-extrabold text-lg">Carousel archive</p>
          <p className="text-sm text-gray-300 mt-0.5">Every daily deck, filed by lesson and date. Tap one to open it.</p>
          <div className="mt-4 space-y-2 max-w-xl mx-auto w-full">
            {(archive?.decks ?? []).map((d) => (
              <button key={d.id} type="button" onClick={() => openDeck(d)}
                className={`w-full text-left rounded-2xl px-4 py-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 ${
                  d.id === deck.id ? "bg-[#FFFDF7] text-[#111]" : "bg-white/10 text-white hover:bg-white/20"}`}>
                <span className="flex items-baseline justify-between gap-3">
                  <span className="font-extrabold">Lesson {d.lessonNumber} — {d.principle}: {d.word}</span>
                  <span className={`text-xs font-semibold shrink-0 ${d.id === deck.id ? "text-gray-500" : "text-gray-300"}`}>
                    {fmtDate(d.date)}
                  </span>
                </span>
                <span className={`block text-sm mt-1 leading-snug ${d.id === deck.id ? "text-gray-600" : "text-gray-300"}`}>
                  {d.hook}
                </span>
                <span className="block text-xs font-semibold mt-1.5" style={{ color: RED }}>
                  {d.scripture} · {d.slides.length} slides
                </span>
              </button>
            ))}
            {archive && archive.decks.length === 0 && (
              <p className="text-gray-300 text-sm">No decks in the archive yet.</p>
            )}
            {!archive && <p className="text-gray-300 text-sm">Loading the archive…</p>}
          </div>
        </div>
      ) : (
        <>
          <div className="flex-1 flex items-center justify-center px-3 py-3 min-h-0">
            <div
              className="relative aspect-[4/5] rounded-[24px] overflow-hidden shadow-2xl bg-[#FFFDF7]"
              style={{ width: "min(94vw, 520px, calc((100dvh - 190px) * 0.8))" }}
              onTouchStart={(e) => { touchX.current = e.touches[0].clientX; }}
              onTouchEnd={(e) => {
                if (touchX.current == null) return;
                const dx = e.changedTouches[0].clientX - touchX.current;
                touchX.current = null;
                if (dx <= -40) go(1);
                else if (dx >= 40) go(-1);
              }}
            >
              {deck.slides[index] && (
                <CarouselSlideView slide={deck.slides[index]} index={index} total={total}
                  disclaimer={deck.disclaimer} />
              )}
              <button type="button" aria-label="Previous slide" onClick={() => go(-1)}
                className="absolute inset-y-0 left-0 w-[18%] cursor-w-resize focus-visible:outline-none" />
              <button type="button" aria-label="Next slide" onClick={() => go(1)}
                className="absolute inset-y-0 right-0 w-[18%] cursor-e-resize focus-visible:outline-none" />
            </div>
          </div>
          {isCurrentDeck && index >= total - 1 && payState !== "idle" && (
            <div className="mx-4 mb-3 rounded-2xl bg-[#FFFDF7] text-[#111] px-4 py-3 text-center shadow-lg" role="status">
              {payState === "paying" && <p className="font-extrabold">Deck complete — locking in your tokens…</p>}
              {payState === "earned" && (
                <p className="font-extrabold">✓ Deck complete — <span style={{ color: RED }}>+{reward?.amount ?? 20} VEDD earned</span></p>
              )}
              {payState === "already" && (
                <p className="font-extrabold">✓ Already earned today — come back tomorrow for the next deck.</p>
              )}
              {payState === "capped" && (
                <p className="font-extrabold">Deck complete — token cap reached for now, tokens resume when it resets.</p>
              )}
            </div>
          )}
          <div className="flex items-center justify-center gap-4 px-4 pb-5">
            <button type="button" onClick={() => go(-1)} disabled={index === 0} aria-label="Previous slide"
              className="rounded-full bg-white/10 p-2.5 text-white hover:bg-white/20 disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400">
              <ChevronLeft className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-1.5" aria-label={`Slide ${index + 1} of ${total}`}>
              {deck.slides.map((s, i) => (
                <button key={i} type="button" onClick={() => setIndex(i)}
                  aria-label={`Go to slide ${i + 1}: ${s.title}`}
                  className={`h-2 rounded-full transition-all ${i === index ? "w-6 bg-red-500" : "w-2 bg-white/40 hover:bg-white/70"}`} />
              ))}
            </div>
            <button type="button" onClick={() => go(1)} disabled={index >= total - 1} aria-label="Next slide"
              className="rounded-full bg-white/10 p-2.5 text-white hover:bg-white/20 disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400">
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>
        </>
      )}
    </div>
  );
}

/** The Vault Home card. Hides itself when the kill switch is off
 *  (the API 404s) or no deck is published yet. */
export default function TodaysCarouselCard() {
  const [viewer, setViewer] = useState<null | { archive: boolean }>(null);
  const queryClient = useQueryClient();
  const { data, isError } = useQuery<TodayData>({
    queryKey: ["/api/carousels/today"],
    queryFn: () => apiRequest("GET", "/api/carousels/today").then((r) => r.json()),
    retry: false,
  });
  if (isError || !data || !data.enabled || !data.deck) return null;
  const deck = data.deck;
  const sentimentLabel = typeof deck.sentiment?.label === "string" ? deck.sentiment.label : null;
  const graded = Number(deck.signals?.graded);
  const open = Number(deck.signals?.open);

  return (
    <div className="rounded-2xl bg-[#FFFDF7] text-[#111] p-5 shadow-lg [container-type:inline-size]">
      <div className="flex items-start justify-between gap-3">
        <p className="font-bold uppercase tracking-[0.3em] text-[11px]">
          VEDD / Lesson {deck.lessonNumber} — {deck.principle}
        </p>
        <VeddLogo height={undefined} className="w-16 h-auto shrink-0" />
      </div>
      <h2 className="font-black tracking-tight leading-[1.05] text-3xl mt-3">
        Today&apos;s Carousel: <Underlined text={deck.word.toLowerCase()} />
      </h2>
      <p className="font-medium text-[15px] leading-relaxed text-[#3a3d40] mt-2">{deck.hook}</p>
      <p className="text-sm font-semibold mt-2" style={{ color: RED }}>{deck.scripture}</p>
      <div className="flex flex-wrap gap-2 mt-3">
        <span className="rounded-full bg-[#F1F1F3] px-3 py-1 text-xs font-bold">
          {data.isToday ? "Today" : fmtDate(deck.date)} · {deck.slides.length} slides
        </span>
        {sentimentLabel && (
          <span className="rounded-full bg-[#F1F1F3] px-3 py-1 text-xs font-bold">
            Sentiment: {sentimentLabel.toLowerCase()}
          </span>
        )}
        {Number.isFinite(graded) && (
          <span className="rounded-full bg-[#F1F1F3] px-3 py-1 text-xs font-bold">
            {graded} setups graded · {Number.isFinite(open) ? open : 0} open (shadow/paper)
          </span>
        )}
        {data.reward && (
          <span className="rounded-full px-3 py-1 text-xs font-bold text-white"
            style={{ background: data.reward.completed ? GREEN : RED }}>
            {data.reward.completed
              ? `✓ ${data.reward.earnedToday} VEDD earned today`
              : `Finish the deck: +${data.reward.amount} VEDD`}
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2 mt-4">
        <button type="button" onClick={() => setViewer({ archive: false })}
          className="inline-flex items-center gap-1 rounded-lg bg-[#111] px-4 py-2.5 text-sm font-bold text-white hover:bg-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500">
          Swipe today&apos;s deck <ChevronRight className="h-4 w-4" />
        </button>
        <ShareButton label="Share"
          title={`Lesson ${deck.lessonNumber} — ${deck.principle}: ${deck.word}`}
          text={carouselShareText(deck)} url={carouselShareUrl(deck.date)}
          className="!border-2 !border-[#111] !text-[#111] !bg-transparent hover:!bg-[#F1F1F3] !px-4 !py-2 !text-sm !rounded-lg" />
        <button type="button" onClick={() => setViewer({ archive: true })}
          className="inline-flex items-center gap-1.5 rounded-lg border-2 border-[#111] px-4 py-2 text-sm font-bold hover:bg-[#F1F1F3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500">
          <Layers className="h-4 w-4" /> Archive
        </button>
      </div>
      <p className="text-[11px] font-medium text-[#8b8e93] mt-3">{deck.disclaimer}</p>
      {viewer && (
        <CarouselViewer initialDeck={deck} startInArchive={viewer.archive}
          reward={data.reward}
          onEarned={() => queryClient.invalidateQueries({ queryKey: ["/api/carousels/today"] })}
          onClose={() => setViewer(null)} />
      )}
    </div>
  );
}
