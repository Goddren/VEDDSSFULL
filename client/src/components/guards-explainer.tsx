import { useEffect, useMemo, useRef, useState } from "react";
import { Play, Pause, RotateCcw, ChevronDown, Volume2, Check, X } from "lucide-react";
import type { GuardExplainer } from "@shared/guards-explainers";

// Animated explainer player (Dec 29, 2026): each section teaches its own
// way — scene visual changes per sentence, caption highlighted in sync
// with G-voice narration (generated/cached server-side on first play,
// same route pattern as Street School). No robotic fallback: if audio
// fails, label it and captions still play on a timer. Play/pause,
// progress, replay, transcript toggle, 1-question check.

const VISUAL_GLYPH: Record<string, string> = {
  stamp: "▣", ticket: "🎫", scales: "⚖", zero: "0", bar: "▰", moon: "☾",
  pairs: "⇄", shadow: "◐", clock: "◷", dog: "🐕", split: "⑂", thin: "≋",
  ruler: "📏", mood: "〜", grades: "A›C", checklist: "☑", sweep: "↩", flip: "⇅",
  levels: "═", volume: "▥", poc: "◎", sponge: "▦", proxy: "≈", shelf: "─",
  "shelf-thick": "━", unknown: "?", stack: "▤", average: "—", bands: "≋",
  snap: "↩", trend: "↗", structure: "⌁", steps: "①②③", ladder: "🪜",
  pullback: "↙", chip: "▣", pair: "⚭", proof: "✓", chat: "💬", flag: "⚑", lock: "🔒",
};

export function GuardExplainerCard({ explainer }: { explainer: GuardExplainer }) {
  const [open, setOpen] = useState(false);
  const [scene, setScene] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [audioState, setAudioState] = useState<"idle" | "loading" | "ready" | "unavailable">("idle");
  const [showTranscript, setShowTranscript] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const timerRef = useRef<number | null>(null);

  const weights = useMemo(() => explainer.scenes.map((s) => Math.max(1, s.caption.length)), [explainer]);
  const totalWeight = weights.reduce((a, b) => a + b, 0);
  const sceneAt = (frac: number) => {
    let acc = 0;
    for (let i = 0; i < weights.length; i++) {
      acc += weights[i] / totalWeight;
      if (frac <= acc) return i;
    }
    return weights.length - 1;
  };

  const stopTimer = () => { if (timerRef.current) { window.clearInterval(timerRef.current); timerRef.current = null; } };
  useEffect(() => () => { stopTimer(); audioRef.current?.pause(); }, []);

  const startTimerFallback = (fromFrac: number) => {
    stopTimer();
    const started = Date.now() - fromFrac * 30000;
    timerRef.current = window.setInterval(() => {
      const frac = Math.min(1, (Date.now() - started) / 30000);
      setProgress(frac);
      setScene(sceneAt(frac));
      if (frac >= 1) { stopTimer(); setPlaying(false); }
    }, 200);
  };

  const togglePlay = () => {
    if (playing) {
      audioRef.current?.pause();
      stopTimer();
      setPlaying(false);
      return;
    }
    setPlaying(true);
    if (progress >= 1) { setProgress(0); setScene(0); }
    if (!audioRef.current) {
      const a = new Audio(`/api/guards/explainer/${explainer.id}/narration`);
      audioRef.current = a;
      setAudioState("loading");
      a.addEventListener("canplay", () => setAudioState("ready"));
      a.addEventListener("timeupdate", () => {
        if (a.duration > 0) {
          const frac = a.currentTime / a.duration;
          setProgress(frac);
          setScene(sceneAt(frac));
        }
      });
      a.addEventListener("ended", () => { setPlaying(false); setProgress(1); setScene(explainer.scenes.length - 1); });
      a.addEventListener("error", () => {
        setAudioState("unavailable");
        startTimerFallback(progress >= 1 ? 0 : progress);
      });
    }
    const a = audioRef.current;
    if (audioState === "unavailable") {
      startTimerFallback(progress >= 1 ? 0 : progress);
      return;
    }
    if (progress >= 1) a.currentTime = 0;
    a.play().catch(() => {
      setAudioState("unavailable");
      startTimerFallback(progress >= 1 ? 0 : progress);
    });
  };

  const replay = () => {
    stopTimer();
    setProgress(0);
    setScene(0);
    if (audioRef.current && audioState !== "unavailable") audioRef.current.currentTime = 0;
    setPlaying(false);
    window.setTimeout(togglePlay, 50);
  };

  const cur = explainer.scenes[scene];
  return (
    <div className="rounded-2xl border border-white/10 bg-black/25 px-3 py-2.5" data-testid={`guard-explainer-${explainer.id}`}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
        className="flex w-full items-center gap-2 text-left">
        <span className="text-[13px] font-bold text-gray-100 flex-1 min-w-0 break-words">▶ {explainer.title} — explainer</span>
        <ChevronDown className={`w-4 h-4 shrink-0 text-gray-400 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open ? (
        <div className="mt-2">
          <div className="relative overflow-hidden rounded-xl bg-gradient-to-br from-slate-800 to-black border border-white/10 h-36 flex items-center justify-center" aria-label={`${explainer.title} scene ${scene + 1}`}>
            <span key={scene} className="text-6xl text-emerald-300 motion-safe:animate-pulse select-none" aria-hidden="true">
              {VISUAL_GLYPH[cur.visual] || "▣"}
            </span>
            <span className="absolute top-2 right-2 text-[10px] text-gray-400 tabular-nums">{scene + 1}/{explainer.scenes.length}</span>
            <p className="absolute bottom-0 inset-x-0 bg-black/70 px-3 py-2 text-center text-[13px] font-semibold text-white leading-snug">
              {cur.caption}
            </p>
          </div>
          <div className="flex items-center gap-2 mt-2">
            <button type="button" onClick={togglePlay} aria-label={playing ? "Pause explainer" : "Play explainer with G voice"}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[11px] font-bold">
              {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {playing ? "Pause" : "Play · G voice"}
            </button>
            <button type="button" onClick={replay} aria-label="Replay explainer"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-white/5 border border-white/15 text-gray-200 text-[11px] font-semibold">
              <RotateCcw className="w-3.5 h-3.5" /> Replay
            </button>
            <button type="button" onClick={() => setShowTranscript((s) => !s)} aria-expanded={showTranscript}
              className="px-2.5 py-1.5 rounded-full bg-white/5 border border-white/15 text-gray-200 text-[11px] font-semibold">
              Transcript
            </button>
            <span className="ml-auto inline-flex items-center gap-1 text-[10px] text-gray-400">
              <Volume2 className="w-3.5 h-3.5" aria-hidden="true" />
              {audioState === "loading" ? "G voice warming up…" : audioState === "unavailable" ? "Audio unavailable — captions playing" : "G voice"}
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-white/10 overflow-hidden mt-2" role="progressbar"
            aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="Explainer progress">
            <div className="h-full bg-emerald-400 transition-[width] duration-200 motion-reduce:transition-none" style={{ width: `${progress * 100}%` }} />
          </div>
          <div className="flex gap-1 mt-1.5" aria-hidden="true">
            {explainer.scenes.map((s, i) => (
              <span key={i} className={`h-1 flex-1 rounded-full ${i <= scene ? "bg-emerald-400" : "bg-white/15"}`} />
            ))}
          </div>
          {showTranscript ? (
            <ol className="mt-2 space-y-1 text-[11px] leading-snug text-gray-300 list-decimal pl-4">
              {explainer.scenes.map((s, i) => (
                <li key={i} className={i === scene ? "text-white font-semibold" : ""}>{s.caption}</li>
              ))}
            </ol>
          ) : null}
          <div className="mt-3 rounded-xl bg-white/5 border border-white/10 px-3 py-2">
            <p className="text-[11px] font-bold text-gray-100">Check understanding: {explainer.quiz.question}</p>
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {explainer.quiz.choices.map((c, i) => (
                <button key={i} type="button" onClick={() => setPicked(i)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[11px] font-semibold ${
                    picked == null ? "bg-white/5 border-white/15 text-gray-200"
                    : i === explainer.quiz.answer ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-200"
                    : i === picked ? "bg-rose-500/20 border-rose-400/50 text-rose-200"
                    : "bg-white/5 border-white/10 text-gray-500"}`}>
                  {picked != null && i === explainer.quiz.answer ? <Check className="w-3 h-3" /> : null}
                  {picked === i && i !== explainer.quiz.answer ? <X className="w-3 h-3" /> : null}
                  {c}
                </button>
              ))}
            </div>
            {picked != null ? <p className="text-[11px] text-gray-300 mt-1.5">{explainer.quiz.why}</p> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
