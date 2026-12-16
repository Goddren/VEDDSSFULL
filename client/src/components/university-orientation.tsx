import { useEffect, useRef, useState } from "react";
import { Play, X } from "lucide-react";

/* VEDD University orientation (Chris, Dec 15, 2026) — full explainer video
   popup: real mobile app screens, G-voice narration, animated chapters.
   Register free -> University -> first course -> first token -> daily
   actions -> share first post -> free week/month -> ambassador rankings.
   First visit opens it; dismissing remembers on device; replay anytime
   from the Watch Orientation button. Video is a produced file served
   from /university-orientation.mp4 (720x1280, phone-first). */

export const ORIENTATION_SEEN_KEY = "vedd-university-orientation-seen";

export const ORIENTATION_CHAPTERS = [
  { start: 0, title: "Register free", line: "No card, no pressure. Create your free account and the whole school opens up." },
  { start: 9.76, title: "Open University", line: "Tap University in the menu — the gold crest is home base for every training." },
  { start: 21.44, title: "Your first course", line: "Workforce Academy: 14 courses, 100 lessons, plain words. Start lesson one." },
  { start: 31.88, title: "Collect your first token", line: "Training lesson pays +50 VEDD. Daily carousel pays +20. Learning pays you." },
  { start: 42.84, title: "Daily actions", line: "Devotional, today's lesson, today's carousel. Small actions every day." },
  { start: 52.68, title: "Share your first post", line: "Share the lesson, bring somebody with you. Teaching it locks it in." },
  { start: 61.16, title: "Free week, free month", line: "500 VEDD = free Premium week. 2,000 = free Premium month. The 44-day journey pays 2,000." },
  { start: 72.08, title: "Climb & teach", line: "Ambassador Bronze to Platinum, 30% split. Learn it, live it, teach it, certify." },
] as const;

const TRANSCRIPT =
  "Welcome to VEDD University. Step one is simple: register free. No card, no pressure. " +
  "Step two, tap University in the menu — that gold crest is your home base. Courses, devotional, " +
  "ambassador training, and the 44-day journey, all in one house. Step three, pick your first course " +
  "in the Workforce Academy. Watch the lesson, do the work, test out — a training lesson pays 50 VEDD, " +
  "your first token collected just for learning, and the daily carousel pays 20 more. Every day run the " +
  "play: devotional first, today's lesson, today's carousel. Share your first post and bring somebody " +
  "with you. Stack your VEDD: 500 earns a free Premium week, 2,000 earns a free Premium month, and " +
  "finishing the 44-day journey pays 2,000. Bring others and climb the ambassador rankings, Bronze to " +
  "Platinum, with a 30% split as your circle grows. Learn it, live it, teach it, certify, and lead your " +
  "own class. Not financial advice. Trading involves risk. Paper first, always.";

export function UniversityOrientation({ open, onClose }: { open: boolean; onClose: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(89.16);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const active = ORIENTATION_CHAPTERS.reduce(
    (acc, c, i) => (time >= c.start ? i : acc), 0,
  );
  const seek = (start: number) => {
    const v = videoRef.current;
    if (v) { v.currentTime = start; void v.play().catch(() => {}); }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/85 p-0 sm:p-4"
      role="dialog" aria-modal="true" aria-label="VEDD University orientation video"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[94vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-amber-400/30 bg-[#0d0a05] text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 p-4 pb-2">
          <div>
            <h2 className="font-black text-amber-200">VEDD University Orientation</h2>
            <p className="text-xs text-white/60">Free start to ambassador rankings — about 90 seconds, real app screens.</p>
          </div>
          <button onClick={onClose} aria-label="Close orientation" className="ml-auto rounded-full bg-white/10 p-2">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="grid sm:grid-cols-[minmax(0,340px)_1fr] gap-4 p-4 pt-2">
          <video
            ref={videoRef}
            src="/university-orientation.mp4"
            poster="/university-orientation-poster.png"
            controls
            playsInline
            preload="metadata"
            className="w-full max-h-[62vh] rounded-2xl bg-black object-contain"
            onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 89.16)}
          />
          <div>
            <div className="h-1.5 rounded-full bg-white/10 overflow-hidden mb-3" aria-hidden="true">
              <div className="h-full bg-amber-400 transition-all" style={{ width: `${Math.min(100, (time / duration) * 100)}%` }} />
            </div>
            <ol className="space-y-1.5">
              {ORIENTATION_CHAPTERS.map((c, i) => (
                <li key={c.title}>
                  <button
                    onClick={() => seek(c.start)}
                    className={`w-full text-left rounded-xl px-3 py-2 transition-all duration-300 ${
                      i === active
                        ? "bg-amber-400/15 border border-amber-400/50 scale-[1.01]"
                        : "bg-white/[0.03] border border-white/10 hover:border-amber-400/30"
                    }`}
                  >
                    <span className="flex items-center gap-2 text-sm font-bold">
                      <Play className={`h-3.5 w-3.5 ${i === active ? "text-amber-300" : "text-white/40"}`} />
                      {i + 1}. {c.title}
                      <span className="ml-auto text-[11px] font-normal text-white/50">
                        {Math.floor(c.start / 60)}:{String(Math.floor(c.start % 60)).padStart(2, "0")}
                      </span>
                    </span>
                    <span className="block text-xs text-white/65 mt-0.5 pl-6">{c.line}</span>
                  </button>
                </li>
              ))}
            </ol>
            <details className="mt-3 text-xs text-white/60">
              <summary className="cursor-pointer font-semibold text-white/75">Captions / transcript</summary>
              <p className="mt-2 leading-relaxed">{TRANSCRIPT}</p>
            </details>
            <p className="mt-3 text-[11px] text-white/45">
              Not financial advice. Trading involves risk — paper and shadow first.
              Tokens have no cash value.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
