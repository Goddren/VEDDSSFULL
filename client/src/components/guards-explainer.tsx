import { useEffect, useMemo, useRef, useState } from "react";
import { Play, Pause, RotateCcw, ChevronDown, Volume2 } from "lucide-react";
import type { GuardExplainer } from "@shared/guards-explainers";

// Animated explainer player (Dec 29, 2026): each section teaches its own
// way — scene visual changes per sentence, caption highlighted in sync
// with G-voice narration (generated/cached server-side on first play,
// same route pattern as Street School). No robotic fallback: if audio
// fails, label it and captions still play on a timer. Play/pause,
// progress, replay, transcript toggle.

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
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const attemptRef = useRef(0);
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
    if (!audioRef.current || audioState === "unavailable") {
      // A failed first load must not lock the player into captions
      // forever: Replay / Play again builds a fresh audio element and
      // re-requests narration (Dec 30 voice-not-working fix).
      audioRef.current?.pause();
      attemptRef.current += 1;
      const a = new Audio(`/api/guards/explainer/${explainer.id}/narration?v=gvoice-v2&attempt=${attemptRef.current}`);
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
    if (audioState === "unavailable") { audioRef.current = null; setAudioState("idle"); }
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
              {audioState === "loading" ? "G voice warming up…" : audioState === "unavailable" ? "Audio unavailable — captions playing, tap Replay to retry" : "G voice"}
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
        </div>
      ) : null}
    </div>
  );
}
