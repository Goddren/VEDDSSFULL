import { useEffect, useRef, useState } from "react";
import { Volume2, Pause, Play, Square, Loader2 } from "lucide-react";

/**
 * ListenButton — a universal "listen instead of read" option for lessons,
 * trainings, and devotionals (Dec 6, 2026, Chris's direction: an audio
 * option for ALL users).
 *
 * Two playback modes:
 *  • G-VOICE AUDIO (preferred): when `audioUrl` is given, the lesson's
 *    pre-recorded narration in G's own voice plays (an <audio> element).
 *    Static lessons/trainings ship with recorded files; the daily
 *    devotional's file is generated each morning. If the file is missing
 *    or fails to load, playback falls back to device speech below.
 *  • DEVICE SPEECH (fallback): the browser's built-in speech synthesis
 *    reads the text. Renders nothing when neither mode is available.
 *
 * Only one Listen plays at a time across the app — starting one stops
 * any other, in either mode.
 */

let activeListenId: string | null = null;
export const LISTEN_START_EVENT = "vedd-listen-start";

/** Shared with StreetListenButton so plain + street never overlap. */
export function claimActiveListen(id: string) {
  claimActive(id);
}

function claimActive(id: string) {
  activeListenId = id;
  window.dispatchEvent(new CustomEvent(LISTEN_START_EVENT, { detail: id }));
}

/** Strip emoji / symbols / markdown noise so the voice reads words, not icons. */
export function speakableText(raw: string): string {
  return raw
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2190}-\u{21FF}\u{2B00}-\u{2BFF}\u{FE0F}]/gu, " ")
    .replace(/[#*_`>]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Split into sentence-sized chunks (long single utterances stall some browsers). */
function chunkText(text: string): string[] {
  const clean = speakableText(text);
  if (!clean) return [];
  const sentences = clean.match(/[^.!?]+[.!?]+["']?|\S[^.!?]*$/g) || [clean];
  const chunks: string[] = [];
  let current = "";
  for (const s of sentences) {
    const piece = s.trim();
    if (!piece) continue;
    if ((current + " " + piece).trim().length > 280 && current) {
      chunks.push(current.trim());
      current = piece;
    } else {
      current = (current + " " + piece).trim();
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

export function ListenButton({ text, audioUrl, className = "", requireRecordedVoice = false }:
  { text: string; audioUrl?: string; className?: string; requireRecordedVoice?: boolean }) {
  // requireRecordedVoice (devotional): G's recorded voice ONLY — never
  // the robotic browser speechSynthesis fallback. Missing/failed audio
  // shows an honest loading/error state instead.
  const synthSupported = !requireRecordedVoice && typeof window !== "undefined" && "speechSynthesis" in window;
  const [state, setState] = useState<"idle" | "loading" | "playing" | "paused" | "error">("idle");
  const [audioBroken, setAudioBroken] = useState(false);
  const idRef = useRef<string>(`listen-${Math.random().toString(36).slice(2, 9)}`);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const useAudio = !!audioUrl && !audioBroken;

  useEffect(() => {
    const onOtherStart = (e: Event) => {
      const starter = (e as CustomEvent<string>).detail;
      if (starter !== idRef.current) {
        if (audioRef.current && !audioRef.current.paused) {
          audioRef.current.pause();
          audioRef.current.currentTime = 0;
        }
        if (activeListenId !== idRef.current) setState((s) => (s === "idle" ? s : "idle"));
      }
    };
    window.addEventListener(LISTEN_START_EVENT, onOtherStart);
    return () => {
      window.removeEventListener(LISTEN_START_EVENT, onOtherStart);
      if (activeListenId === idRef.current) {
        if (synthSupported) window.speechSynthesis.cancel();
        if (audioRef.current) { audioRef.current.pause(); audioRef.current.currentTime = 0; }
        activeListenId = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!useAudio && !synthSupported) return null;

  const stopSynth = () => {
    if (synthSupported) window.speechSynthesis.cancel();
    if (activeListenId === idRef.current) activeListenId = null;
    setState("idle");
  };

  const startSynth = () => {
    const chunks = chunkText(text);
    if (chunks.length === 0) return;
    window.speechSynthesis.cancel();
    claimActive(idRef.current);
    chunks.forEach((chunk, i) => {
      const u = new SpeechSynthesisUtterance(chunk);
      u.rate = 1;
      if (i === chunks.length - 1) {
        u.onend = () => { if (activeListenId === idRef.current) { activeListenId = null; setState("idle"); } };
        u.onerror = u.onend;
      }
      window.speechSynthesis.speak(u);
    });
    setState("playing");
  };

  const startAudio = () => {
    if (!audioRef.current) {
      const el = new Audio(audioUrl);
      el.preload = "auto";
      el.onended = () => { if (activeListenId === idRef.current) { activeListenId = null; setState("idle"); } };
      el.onerror = () => {
        if (activeListenId === idRef.current) activeListenId = null;
        if (requireRecordedVoice) { audioRef.current = null; setState("error"); return; }
        // Recorded file missing/unreadable — fall back to the device voice.
        setAudioBroken(true);
        if (synthSupported) startSynth(); else setState("idle");
      };
      audioRef.current = el;
    }
    if (synthSupported) window.speechSynthesis.cancel();
    claimActive(idRef.current);
    audioRef.current.currentTime = 0;
    if (requireRecordedVoice) setState("loading");
    audioRef.current.play().then(() => setState("playing")).catch(() => {
      if (requireRecordedVoice) { audioRef.current = null; setState("error"); return; }
      setAudioBroken(true);
      if (synthSupported) startSynth();
    });
  };

  const start = () => { if (useAudio) startAudio(); else startSynth(); };

  const stop = () => {
    if (audioRef.current && useAudio) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      if (activeListenId === idRef.current) activeListenId = null;
      setState("idle");
    } else {
      stopSynth();
    }
  };

  const togglePause = () => {
    if (useAudio && audioRef.current) {
      if (state === "playing") { audioRef.current.pause(); setState("paused"); }
      else if (state === "paused") { audioRef.current.play().then(() => setState("playing")).catch(() => setState("idle")); }
      return;
    }
    if (state === "playing") { window.speechSynthesis.pause(); setState("paused"); }
    else if (state === "paused") { window.speechSynthesis.resume(); setState("playing"); }
  };

  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      {state === "idle" || state === "error" ? (
        <button
          type="button"
          onClick={start}
          aria-label="Listen in G's voice"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-gray-200 transition-colors"
        >
          <Volume2 className="w-3.5 h-3.5" /> {state === "error" ? "G's voice warming up — tap to retry" : "Listen"}
        </button>
      ) : state === "loading" ? (
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-white/15 bg-white/5 text-xs font-semibold text-gray-300">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading G's voice…
        </span>
      ) : (
        <>
          <button
            type="button"
            onClick={togglePause}
            aria-label={state === "playing" ? "Pause listening" : "Resume listening"}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-white/15 bg-white/10 text-xs font-semibold text-white transition-colors"
          >
            {state === "playing" ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {state === "playing" ? "Pause" : "Resume"}
          </button>
          <button
            type="button"
            onClick={stop}
            aria-label="Stop listening"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-gray-300 transition-colors"
          >
            <Square className="w-3.5 h-3.5" /> Stop
          </button>
        </>
      )}
    </span>
  );
}
