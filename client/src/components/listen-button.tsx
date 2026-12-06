import { useEffect, useRef, useState } from "react";
import { Volume2, Pause, Play, Square } from "lucide-react";

/**
 * ListenButton — a universal "listen instead of read" option for lessons,
 * trainings, and devotionals (Dec 6, 2026, Chris's direction: an audio
 * option for ALL users).
 *
 * Uses the browser's built-in speech synthesis: no audio files to produce
 * or host, no AI cost, works on every text surface the day it ships, and
 * covers future content automatically. Renders nothing on browsers with
 * no speech synthesis. Only one Listen plays at a time across the app —
 * starting one stops any other.
 */

let activeListenId: string | null = null;
const LISTEN_START_EVENT = "vedd-listen-start";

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

export function ListenButton({ text, className = "" }: { text: string; className?: string }) {
  const supported = typeof window !== "undefined" && "speechSynthesis" in window;
  const [state, setState] = useState<"idle" | "playing" | "paused">("idle");
  const idRef = useRef<string>(`listen-${Math.random().toString(36).slice(2, 9)}`);
  const chunksRef = useRef<string[]>([]);

  useEffect(() => {
    if (!supported) return;
    const onOtherStart = (e: Event) => {
      const starter = (e as CustomEvent<string>).detail;
      if (starter !== idRef.current && activeListenId !== idRef.current) {
        setState((s) => (s === "idle" ? s : "idle"));
      }
    };
    window.addEventListener(LISTEN_START_EVENT, onOtherStart);
    return () => {
      window.removeEventListener(LISTEN_START_EVENT, onOtherStart);
      if (activeListenId === idRef.current) {
        window.speechSynthesis.cancel();
        activeListenId = null;
      }
    };
  }, [supported]);

  if (!supported) return null;

  const stop = () => {
    window.speechSynthesis.cancel();
    if (activeListenId === idRef.current) activeListenId = null;
    setState("idle");
  };

  const start = () => {
    const chunks = chunkText(text);
    if (chunks.length === 0) return;
    window.speechSynthesis.cancel();
    activeListenId = idRef.current;
    window.dispatchEvent(new CustomEvent(LISTEN_START_EVENT, { detail: idRef.current }));
    chunksRef.current = chunks;
    chunks.forEach((chunk, i) => {
      const u = new SpeechSynthesisUtterance(chunk);
      u.rate = 1;
      if (i === chunks.length - 1) {
        u.onend = () => {
          if (activeListenId === idRef.current) {
            activeListenId = null;
            setState("idle");
          }
        };
        u.onerror = u.onend;
      }
      window.speechSynthesis.speak(u);
    });
    setState("playing");
  };

  const togglePause = () => {
    if (state === "playing") {
      window.speechSynthesis.pause();
      setState("paused");
    } else if (state === "paused") {
      window.speechSynthesis.resume();
      setState("playing");
    }
  };

  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      {state === "idle" ? (
        <button
          type="button"
          onClick={start}
          aria-label="Listen to this lesson read aloud"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-gray-200 transition-colors"
        >
          <Volume2 className="w-3.5 h-3.5" /> Listen
        </button>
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
