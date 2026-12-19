import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import {
  buildBreakdownSteps, seekFractionForStep, stepIndexForProgress,
  type BreakdownSection,
} from "@shared/lesson-breakdown";
import { ListenButton } from "@/components/listen-button";

/* Lesson-level animated breakdown (Chris, Dec 18, 2026) — the Seminar
   Study screenshot style on every University lesson: gold ANIMATED
   BREAKDOWN header, concept wheel lighting up step by step, progress
   bar, big step text, prev/next + dots. When the lesson has recorded
   G-voice audio, the wheel syncs to the playhead and tapping a step
   seeks the audio there. No recorded audio (44-day): steps auto-walk
   and the Listen button reads the lesson. Steps come from the lesson's
   own sections/takeaways via @shared/lesson-breakdown. */

export function LessonBreakdown({
  title, concept, sections, takeaways, audioUrl, listenText, centerLabel,
}: {
  title: string;
  concept?: string;
  sections?: BreakdownSection[];
  takeaways?: string[];
  audioUrl?: string;
  listenText?: string;
  centerLabel?: string;
}) {
  const steps = useMemo(
    () => buildBreakdownSteps({ title, concept, sections, takeaways }),
    [title, concept, sections, takeaways],
  );
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [audioError, setAudioError] = useState(false);
  const [manual, setManual] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => { setStep(0); setPlaying(false); setManual(false); audioRef.current?.pause(); }, [title]);

  // Auto-walk when audio ain't driving (no recorded track, or paused
  // before first play) — stops the moment the user takes the wheel.
  useEffect(() => {
    if (playing || manual || steps.length < 2) return;
    const t = setInterval(() => setStep((s) => (s + 1) % steps.length), 3500);
    return () => clearInterval(t);
  }, [playing, manual, steps.length]);

  if (steps.length < 2) return null;
  const current = steps[Math.min(step, steps.length - 1)];
  const hasAudio = !!audioUrl && !audioError;

  const seekStep = (i: number) => {
    setManual(true);
    setStep(i);
    const a = audioRef.current;
    if (a && hasAudio && a.duration > 0) a.currentTime = seekFractionForStep(i, steps.length) * a.duration;
  };

  const toggleAudio = () => {
    const a = audioRef.current;
    if (!a) return;
    if (playing) { a.pause(); setPlaying(false); }
    else { setManual(false); a.play().then(() => setPlaying(true)).catch(() => setAudioError(true)); }
  };

  const gold = "#f5b921", green = "#2fbf71", dim = "rgba(255,255,255,.28)";
  const cx = 160, cy = 118, rx = 108, ry = 82;

  return (
    <div className="mb-6 rounded-2xl bg-black border border-white/10 p-4 sm:p-5" data-testid="lesson-breakdown">
      <div className="flex items-center justify-between mb-1">
        <p className="text-xs sm:text-sm font-extrabold tracking-[0.18em]" style={{ color: gold }}>
          ANIMATED BREAKDOWN
        </p>
        <span className="text-xs text-white/60 font-semibold">Step {step + 1}/{steps.length}</span>
      </div>

      <svg viewBox="0 0 320 236" className="w-full max-w-md mx-auto" role="img" aria-label={`${title} breakdown wheel`}>
        <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="none" stroke="rgba(255,255,255,.25)" strokeDasharray="4 5" />
        <circle cx={cx} cy={cy} r="46" fill="rgba(245,185,33,.14)" stroke={gold} strokeWidth="2.5" />
        <text x={cx} y={cy - 2} textAnchor="middle" fill={gold} fontSize="11" fontWeight="800">
          {(centerLabel || title).split(/\s+/).slice(0, 2).join(" ").toUpperCase().slice(0, 18)}
        </text>
        <text x={cx} y={cy + 14} textAnchor="middle" fill="rgba(255,255,255,.75)" fontSize="9">
          {(centerLabel || title).split(/\s+/).slice(2, 5).join(" ").slice(0, 22)}
        </text>
        {steps.map((s, i) => {
          const a = (i / steps.length) * Math.PI * 2 - Math.PI / 2;
          const x = cx + Math.cos(a) * rx, y = cy + Math.sin(a) * ry;
          const done = i < step, active = i === step;
          return (
            <g key={i} onClick={() => seekStep(i)} className="cursor-pointer">
              <circle cx={x} cy={y} r={active ? 27 : 23}
                fill={done ? green : active ? gold : "rgba(255,255,255,.06)"}
                stroke={active ? "#fff" : done ? green : dim} strokeWidth={active ? 2.5 : 1.5}
                style={{ transition: "all .45s ease" }} />
              <text x={x} y={y + 3.5} textAnchor="middle" fontSize="9.5" fontWeight="700"
                fill={done || active ? "#111" : "rgba(255,255,255,.55)"}>
                {s.label}
              </text>
            </g>
          );
        })}
      </svg>

      <div className="h-1.5 rounded-full bg-white/15 overflow-hidden mb-4">
        <div className="h-full rounded-full transition-all duration-500"
          style={{ width: `${((step + 1) / steps.length) * 100}%`, background: gold }} />
      </div>

      <p className="text-lg sm:text-xl font-bold text-white leading-snug">
        {current.heading}
        {current.body && <span className="font-semibold text-white/90"> — {current.body}</span>}
      </p>

      <div className="flex items-center gap-3 mt-4 flex-wrap">
        {hasAudio ? (
          <button onClick={toggleAudio} data-testid="breakdown-audio-toggle"
            className="flex items-center gap-2 rounded-full bg-[#e5484d] hover:bg-[#d63a3f] text-white font-bold px-5 py-2.5 text-sm">
            {playing ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            {playing ? "Pause" : "Listen"}
          </button>
        ) : listenText ? (
          <ListenButton text={listenText} />
        ) : null}
        <div className="flex items-center gap-1 ml-auto">
          <button aria-label="Previous step" onClick={() => seekStep(Math.max(0, step - 1))}
            className="p-2 rounded-full border border-white/20 text-white/80 hover:bg-white/10">
            <ChevronLeft className="w-4 h-4" />
          </button>
          {steps.map((_, i) => (
            <button key={i} aria-label={`Step ${i + 1}`} onClick={() => seekStep(i)}
              className="w-2.5 h-2.5 rounded-full mx-0.5"
              style={{ background: i === step ? gold : "rgba(255,255,255,.3)" }} />
          ))}
          <button aria-label="Next step" onClick={() => seekStep(Math.min(steps.length - 1, step + 1))}
            className="p-2 rounded-full border border-white/20 text-white/80 hover:bg-white/10">
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>
      <p className="text-xs text-white/45 mt-3">
        {hasAudio
          ? "G voice synced to the wheel — tap any step and the audio jumps there."
          : "Tap any step to walk the concept."}
      </p>
      {hasAudio && (
        <audio ref={audioRef} src={audioUrl} preload="none"
          onTimeUpdate={(e) => {
            const a = e.currentTarget;
            if (a.duration > 0) setStep(stepIndexForProgress(a.currentTime / a.duration, steps.length));
          }}
          onEnded={() => setPlaying(false)} onError={() => setAudioError(true)} />
      )}
    </div>
  );
}
