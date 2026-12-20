import { useEffect, useRef, useState } from "react";
import { Flame, Loader2, Pause, Play, Square } from "lucide-react";
import { LISTEN_START_EVENT, claimActiveListen } from "@/components/listen-button";
import type { NarrationSegment } from "@shared/lesson-breakdown";

/* Street Listen (Chris, Dec 20, 2026): second G-voice track for
   every VEDD University lesson — same lesson said plain, street
   style, for better comprehension. The street script is built by
   the shared builder on the server from the lesson's own plain
   segments and cached as an mp3 on first tap; the breakdown uses
   the identical builder for its cues, so animation + description
   track the street voice sentence for sentence. G voice only —
   never robotic device speech; failure is an honest retry. */

export type StreetSurface = "initiative" | "ambassador" | "journey44" | "devotional";
export type StreetRef = { surface: StreetSurface; lessonKey: string };

const streetAudioCache = new Map<string, Promise<string>>();

/** Fetch (once per lesson) the street mp3 as an object URL. */
export function fetchStreetAudio(
  ref: StreetRef, title: string, segments: NarrationSegment[],
): Promise<string> {
  const key = `${ref.surface}:${ref.lessonKey}`;
  const hit = streetAudioCache.get(key);
  if (hit) return hit;
  const job = (async () => {
    const res = await fetch("/api/university/street-narration", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ surface: ref.surface, lessonKey: ref.lessonKey, title, segments }),
    });
    if (!res.ok) throw new Error(`street narration ${res.status}`);
    const blob = await res.blob();
    if (!blob.size) throw new Error("street narration empty");
    return URL.createObjectURL(blob);
  })();
  streetAudioCache.set(key, job);
  job.catch(() => streetAudioCache.delete(key)); // retry stays possible
  return job;
}

export function StreetListenButton({ street, title, segments, className = "" }: {
  street: StreetRef;
  title: string;
  segments: NarrationSegment[];
  className?: string;
}) {
  const [state, setState] = useState<"idle" | "loading" | "playing" | "paused" | "error">("idle");
  const idRef = useRef<string>(`street-${Math.random().toString(36).slice(2, 9)}`);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const onOtherStart = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== idRef.current) {
        if (audioRef.current && !audioRef.current.paused) {
          audioRef.current.pause();
          audioRef.current.currentTime = 0;
        }
        setState((s) => (s === "idle" ? s : "idle"));
      }
    };
    window.addEventListener(LISTEN_START_EVENT, onOtherStart);
    return () => {
      window.removeEventListener(LISTEN_START_EVENT, onOtherStart);
      if (audioRef.current) { audioRef.current.pause(); audioRef.current.currentTime = 0; }
    };
  }, []);

  const start = async () => {
    setState("loading");
    try {
      const url = await fetchStreetAudio(street, title, segments);
      if (!audioRef.current) {
        const el = new Audio(url);
        el.preload = "auto";
        el.onended = () => setState("idle");
        el.onerror = () => setState("error");
        audioRef.current = el;
      }
      claimActiveListen(idRef.current);
      audioRef.current.currentTime = 0;
      await audioRef.current.play();
      setState("playing");
    } catch {
      setState("error");
    }
  };

  const togglePause = () => {
    if (!audioRef.current) return;
    if (state === "playing") { audioRef.current.pause(); setState("paused"); }
    else if (state === "paused") { audioRef.current.play().then(() => setState("playing")).catch(() => setState("error")); }
  };

  const stop = () => {
    if (audioRef.current) { audioRef.current.pause(); audioRef.current.currentTime = 0; }
    setState("idle");
  };

  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      {state === "idle" || state === "error" ? (
        <button
          type="button"
          onClick={start}
          aria-label="Listen to the street version in G's voice"
          data-testid="street-listen-button"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#f5b921]/50 bg-[#f5b921]/10 hover:bg-[#f5b921]/20 text-xs font-bold text-[#f5b921] transition-colors"
        >
          <Flame className="w-3.5 h-3.5" /> {state === "error" ? "Street voice warming up — tap to retry" : "Street Listen"}
        </button>
      ) : state === "loading" ? (
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#f5b921]/40 bg-[#f5b921]/10 text-xs font-bold text-[#f5b921]">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Cooking street version…
        </span>
      ) : (
        <>
          <button
            type="button"
            onClick={togglePause}
            aria-label={state === "playing" ? "Pause street version" : "Resume street version"}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#f5b921]/60 bg-[#f5b921]/20 text-xs font-bold text-white transition-colors"
          >
            {state === "playing" ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            {state === "playing" ? "Pause" : "Resume"}
          </button>
          <button
            type="button"
            onClick={stop}
            aria-label="Stop street version"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-gray-300 transition-colors"
          >
            <Square className="w-3.5 h-3.5" /> Stop
          </button>
        </>
      )}
    </span>
  );
}
