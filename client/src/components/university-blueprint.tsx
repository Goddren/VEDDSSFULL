import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { ChevronLeft, ChevronRight, Pause, Play, Volume2 } from "lucide-react";

/* VEDD University — Seminar Study blueprint (Chris, Dec 17, 2026).
   Same playbook as the Seminar Study dashboard: day blocks, animated
   image breakdowns that teach the exact mechanism step by step, G-voice
   audio synced to the steps (tap a step, audio seeks there), notes, and
   real progress passed in from the University page. Routes, tokens, and
   progress records are untouched — this is a study surface on top. */

export type BlueprintTrack = {
  id: string;
  block: string;
  name: string;
  blurb: string;
  href: string;
  done: number;
  total: number;
  unit: string;
  audioUrl?: string;
  audioLabel: string;
  visual: "candle" | "network" | "stairs" | "book" | "coins" | "teach";
  steps: { title: string; body: string }[];
};

function Visual({ kind, step }: { kind: BlueprintTrack["visual"]; step: number }) {
  const gold = "#f5cf6b", dim = "rgba(255,255,255,.25)", red = "#e5484d", green = "#30a46c";
  const on = (i: number) => (step >= i ? gold : dim);
  if (kind === "candle") return (
    <svg viewBox="0 0 320 150" className="w-full" role="img" aria-label="Candlestick entry exit trail breakdown">
      <line x1="20" y1="45" x2="300" y2="45" stroke={red} strokeDasharray="5 4" />
      <text x="24" y="38" fill={red} fontSize="11">RESISTANCE</text>
      {[[60, 95, 70], [110, 80, 52], [160, 62, 34], [215, 48, 22]].map(([x, y, top], i) => (
        <g key={i} opacity={step >= Math.min(i, 3) ? 1 : 0.3}>
          <line x1={x + 11} y1={top - 8} x2={x + 11} y2={y + 22} stroke={on(i)} />
          <rect x={x} y={top} width="22" height={y - top + 14} rx="3" fill={i === 3 ? green : on(i)} />
        </g>
      ))}
      <text x="52" y="140" fill="#fff" fontSize="11">ENTRY close above</text>
      <text x="150" y="140" fill="#fff" fontSize="11">STOP below swing</text>
      <text x="248" y="20" fill={green} fontSize="11">TARGET</text>
    </svg>
  );
  if (kind === "network") return (
    <svg viewBox="0 0 320 150" className="w-full" role="img" aria-label="Ambassador duplication network">
      {[[160, 70], [70, 35], [250, 35], [70, 115], [250, 115]].map(([x, y], i) => (
        <g key={i}>
          {i > 0 && <line x1="160" y1="70" x2={x} y2={y} stroke={on(i - 1)} strokeWidth="2" />}
          <circle cx={x} cy={y} r={i === 0 ? 24 : 17} fill={i === 0 ? gold : "none"} stroke={on(Math.max(0, i - 1))} strokeWidth="2" />
          <text x={x} y={y + 4} textAnchor="middle" fontSize="11" fill={i === 0 ? "#000" : "#fff"}>{i === 0 ? "YOU" : "30%"}</text>
        </g>
      ))}
    </svg>
  );
  if (kind === "stairs") return (
    <svg viewBox="0 0 320 150" className="w-full" role="img" aria-label="44 day staircase to free month">
      {[0, 1, 2, 3].map((i) => (
        <g key={i}>
          <rect x={30 + i * 70} y={110 - i * 26} width="62" height={26 + i * 0} rx="4" fill={step >= i ? gold : dim} opacity={step >= i ? 1 : 0.35} />
          <text x={61 + i * 70} y={128 - i * 26} textAnchor="middle" fontSize="11" fill={step >= i ? "#000" : "#fff"}>{["DAY 1", "DAY 14", "DAY 30", "DAY 44"][i]}</text>
        </g>
      ))}
      <text x="238" y="24" fill={gold} fontSize="12">2,000 = FREE MONTH</text>
    </svg>
  );
  if (kind === "book") return (
    <svg viewBox="0 0 320 150" className="w-full" role="img" aria-label="Open book devotional breakdown">
      <circle cx="160" cy="34" r="16" fill={on(0)} />
      <path d="M160 62 C120 45 80 48 45 60 L45 125 C80 113 120 110 160 127 C200 110 240 113 275 125 L275 60 C240 48 200 45 160 62 Z" fill="none" stroke={on(1)} strokeWidth="3" />
      <line x1="160" y1="62" x2="160" y2="127" stroke={on(2)} strokeWidth="2" />
      {[78, 94, 110].map((y, i) => <line key={y} x1="62" y1={y} x2="142" y2={y - 6} stroke={on(i)} strokeWidth="3" />)}
      {[78, 94, 110].map((y, i) => <line key={y} x1="178" y1={y - 6} x2="258" y2={y} stroke={on(i)} strokeWidth="3" />)}
    </svg>
  );
  if (kind === "coins") return (
    <svg viewBox="0 0 320 150" className="w-full" role="img" aria-label="Token earn cap meter">
      {[500, 2000].map((v, i) => (
        <g key={v}>
          <circle cx={95 + i * 130} cy="62" r="38" fill={step > i ? gold : "none"} stroke={on(i)} strokeWidth="3" />
          <text x={95 + i * 130} y="58" textAnchor="middle" fontSize="15" fontWeight="bold" fill={step > i ? "#000" : "#fff"}>{v.toLocaleString()}</text>
          <text x={95 + i * 130} y="76" textAnchor="middle" fontSize="10" fill={step > i ? "#000" : "#fff"}>{i === 0 ? "FREE WEEK" : "FREE MONTH"}</text>
        </g>
      ))}
      <rect x="40" y="122" width="240" height="10" rx="5" fill={dim} />
      <rect x="40" y="122" width={60 * (step + 1)} height="10" rx="5" fill={gold} />
      <text x="40" y="146" fill="#fff" fontSize="11">CAP 500/DAY · 2,000/WEEK — honest grind</text>
    </svg>
  );
  return (
    <svg viewBox="0 0 320 150" className="w-full" role="img" aria-label="Learn practice teach certify circle">
      {["LEARN", "PRACTICE", "TEACH", "CERTIFY"].map((t, i) => {
        const a = (i / 4) * Math.PI * 2 - Math.PI / 2;
        const x = 160 + Math.cos(a) * 95, y = 75 + Math.sin(a) * 48;
        return (
          <g key={t}>
            <circle cx={x} cy={y} r="27" fill={step >= i ? gold : "none"} stroke={on(i)} strokeWidth="2" />
            <text x={x} y={y + 4} textAnchor="middle" fontSize="10" fontWeight="bold" fill={step >= i ? "#000" : "#fff"}>{t}</text>
          </g>
        );
      })}
    </svg>
  );
}

const NOTES_KEY = "vedd-university-blueprint-notes";

export function UniversityBlueprint({ tracks, signedIn }: { tracks: BlueprintTrack[]; signedIn: boolean }) {
  const [sel, setSel] = useState(0);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [audioError, setAudioError] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>(() => {
    try { return JSON.parse(localStorage.getItem(NOTES_KEY) || "{}"); } catch { return {}; }
  });
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const track = tracks[sel];

  useEffect(() => { setStep(0); setPlaying(false); setAudioError(false); audioRef.current?.pause(); }, [sel]);
  useEffect(() => {
    try { localStorage.setItem(NOTES_KEY, JSON.stringify(notes)); } catch { /* private mode */ }
  }, [notes]);
  // Auto-step the breakdown when audio ain't driving it.
  useEffect(() => {
    if (playing) return;
    const t = setInterval(() => setStep((s) => (s + 1) % track.steps.length), 3500);
    return () => clearInterval(t);
  }, [playing, track.steps.length, sel]);

  const seekStep = (i: number) => {
    setStep(i);
    const a = audioRef.current;
    if (a && a.duration && isFinite(a.duration)) a.currentTime = (i / track.steps.length) * a.duration;
  };
  const toggleAudio = () => {
    const a = audioRef.current;
    if (!a) return;
    if (playing) { a.pause(); setPlaying(false); }
    else { a.play().then(() => setPlaying(true)).catch(() => setAudioError(true)); }
  };

  const blocks = [...new Set(tracks.map((t) => t.block))];
  return (
    <section className="rounded-3xl border border-amber-400/25 bg-white/[0.03] p-5 mb-6" data-testid="university-blueprint">
      <h2 className="text-lg font-bold">Study blueprint — see it, hear it, own it</h2>
      <p className="text-white/60 text-xs mb-4">
        Same playbook as Seminar Study: blocks, animated breakdowns, G-voice audio synced
        step by step. Tap a step and the audio jumps there.
      </p>
      {blocks.map((b) => (
        <div key={b} className="mb-3">
          <div className="text-[11px] font-bold tracking-widest text-amber-300 mb-1.5">{b}</div>
          <div className="flex flex-wrap gap-2">
            {tracks.map((t, i) => t.block === b && (
              <button key={t.id} onClick={() => setSel(i)}
                className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ${i === sel ? "bg-amber-400 text-black" : "bg-white/10 text-white/80"}`}>
                {t.name}
              </button>
            ))}
          </div>
        </div>
      ))}

      <div className="rounded-2xl bg-black/30 border border-white/10 p-4 mt-2">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-bold">{track.name}</h3>
          <span className="text-xs text-amber-200 font-semibold">
            {signedIn ? `${Math.floor(track.done)} of ${track.total} ${track.unit} · ${Math.round((track.done / track.total) * 100)}%` : `${track.total} ${track.unit} · start free`}
          </span>
        </div>
        <p className="text-white/65 text-sm mb-3">{track.blurb}</p>
        <Visual kind={track.visual} step={step} />
        <div className="mt-3 min-h-[64px]">
          <div className="font-bold text-amber-200 text-sm">{step + 1}. {track.steps[step].title}</div>
          <p className="text-white/70 text-sm">{track.steps[step].body}</p>
        </div>
        <div className="flex items-center gap-2 mt-2">
          <button aria-label="Previous step" onClick={() => seekStep((step + track.steps.length - 1) % track.steps.length)}
            className="rounded-full bg-white/10 p-2"><ChevronLeft className="h-4 w-4" /></button>
          <div className="flex gap-1.5 flex-1 justify-center">
            {track.steps.map((s, i) => (
              <button key={s.title} aria-label={`Step ${i + 1}: ${s.title}`} onClick={() => seekStep(i)}
                className={`h-2.5 rounded-full transition-all ${i === step ? "w-7 bg-amber-400" : "w-2.5 bg-white/25"}`} />
            ))}
          </div>
          <button aria-label="Next step" onClick={() => seekStep((step + 1) % track.steps.length)}
            className="rounded-full bg-white/10 p-2"><ChevronRight className="h-4 w-4" /></button>
        </div>
        {track.audioUrl && !audioError ? (
          <div className="flex items-center gap-3 mt-4">
            <button onClick={toggleAudio} data-testid="blueprint-audio-toggle"
              className="inline-flex items-center gap-2 rounded-full bg-amber-400 text-black text-sm font-bold px-4 py-2">
              {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              {playing ? "Pause" : "Listen — G voice"}
            </button>
            <span className="text-xs text-white/55 flex items-center gap-1"><Volume2 className="h-3.5 w-3.5" />{track.audioLabel}</span>
            <audio ref={audioRef} src={track.audioUrl} preload="none"
              onTimeUpdate={(e) => {
                const a = e.currentTarget;
                if (a.duration && isFinite(a.duration))
                  setStep(Math.min(track.steps.length - 1, Math.floor((a.currentTime / a.duration) * track.steps.length)));
              }}
              onEnded={() => setPlaying(false)} onError={() => setAudioError(true)} />
          </div>
        ) : (
          <p className="text-xs text-white/55 mt-4">{track.audioLabel}</p>
        )}
        <textarea value={notes[track.id] ?? ""} rows={2}
          onChange={(e) => setNotes((n) => ({ ...n, [track.id]: e.target.value }))}
          placeholder="Your notes on this track — saved on this device…"
          className="w-full mt-4 rounded-xl bg-black/40 border border-white/15 px-3 py-2 text-sm placeholder:text-white/35" />
        <Link href={track.href} className="mt-3 inline-flex items-center gap-1 rounded-xl bg-white/10 text-sm font-semibold px-4 py-2.5">
          Open {track.name} <ChevronRight className="h-4 w-4" />
        </Link>
      </div>
    </section>
  );
}
