import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { BookOpen, CheckCircle2, ExternalLink, Flame, GraduationCap, Hammer, Newspaper, Sparkles } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { LessonVisualBlock } from "@/components/lesson-visual";
import { ListenButton } from "@/components/listen-button";
import type { TrainingConcept, TrainingNewsItem } from "@shared/training-drop";

/* Daily AI Engineer Training Drop (Dec 13, 2026, Chris) — 15 minutes:
   real sourced AI news pulse, concept of the day + subject diagram,
   VEDD micro-build, trading refresh, weekly deep read, monthly cert
   tracker. G-voice Listen for the full drop (never robotic).
   Completion = streak + 20 VEDD once per Chicago day. */

type DropData = {
  enabled: boolean;
  date: string;
  concept: TrainingConcept;
  news: TrainingNewsItem[];
  deepRead: { title: string; href: string; why: string };
  certs: { id: string; name: string; note: string }[];
  completedToday: boolean;
  streak: number;
  totalCompleted: number;
  reward: { amount: number };
  minutes: number;
};

export function useTrainingDrop() {
  return useQuery<DropData>({
    queryKey: ["/api/training-drop/today"],
    retry: false,
  });
}

/** Vault Home card — hides itself when the kill switch is off. */
export function TrainingDropCard() {
  const { data } = useTrainingDrop();
  if (!data?.enabled) return null;
  return (
    <Link href="/training-drop" className="block rounded-2xl border border-gray-800 bg-gray-900/60 p-4 hover:border-red-800 transition-colors">
      <div className="flex items-center justify-between gap-3">
        <p className="font-bold flex items-center gap-2">
          <GraduationCap className="h-5 w-5 text-red-500" /> AI Engineer Training Drop
        </p>
        <span className="text-xs font-bold text-amber-400 flex items-center gap-1">
          <Flame className="h-4 w-4" /> {data.streak}-day streak
        </span>
      </div>
      <p className="text-sm text-gray-300 mt-1">
        15 minutes: AI news pulse + <span className="font-bold text-white">{data.concept.title}</span> + a VEDD micro-build.
      </p>
      <p className="text-xs text-gray-500 mt-1">
        {data.completedToday ? "Done today — streak protected. Next drop at Chicago midnight." : `Finish it for +${data.reward.amount} VEDD. Listen in G's voice.`}
      </p>
    </Link>
  );
}

export default function TrainingDropPage() {
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useTrainingDrop();
  const complete = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/training-drop/today/complete")).json(),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/training-drop/today"] }),
  });

  if (isLoading) return <div className="p-6 text-gray-400">Loading today's drop…</div>;
  if (error || !data?.enabled) {
    return <div className="p-6 text-gray-300">Training drop is warming up — check back in a minute.</div>;
  }
  const c = data.concept;
  const result: any = complete.data;

  return (
    <div className="mx-auto max-w-3xl p-4 space-y-4 pb-24">
      <header>
        <p className="text-xs font-black tracking-widest text-red-500">DAILY · 15 MINUTES · {data.date}</p>
        <h1 className="text-3xl font-black mt-1">AI Engineer Training Drop</h1>
        <p className="text-sm text-gray-400 mt-1 flex items-center gap-2">
          <Flame className="h-4 w-4 text-amber-400" /> {data.streak}-day streak · {data.totalCompleted} drops done
          {data.completedToday ? " · today complete" : ` · +${data.reward.amount} VEDD on completion`}
        </p>
        <div className="mt-3">
          <ListenButton text="" audioUrl="/api/training-drop/today/narration" requireRecordedVoice />
        </div>
      </header>

      <section className="rounded-2xl border border-gray-800 bg-gray-900/60 p-4">
        <h2 className="font-black flex items-center gap-2"><Newspaper className="h-5 w-5 text-red-500" /> AI news pulse</h2>
        {data.news.length ? (
          <ul className="mt-2 space-y-2">
            {data.news.map((n, i) => (
              <li key={i}>
                <a href={n.url} target="_blank" rel="noreferrer" className="text-sm font-semibold text-white hover:text-red-400">
                  {n.headline} <ExternalLink className="inline h-3 w-3" />
                </a>
                <p className="text-xs text-gray-500">{n.source}{n.publishedAt ? ` · ${new Date(n.publishedAt).toLocaleString()}` : ""}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-gray-400 mt-2">No verified headlines pulled yet today — we don't invent news. The hourly cycle will fill this in.</p>
        )}
      </section>

      <section className="rounded-2xl border border-gray-800 bg-gray-900/60 p-4">
        <p className="text-xs font-black tracking-widest text-red-500">CONCEPT OF THE DAY · {c.lane.toUpperCase()}</p>
        <h2 className="text-2xl font-black mt-1">{c.title}</h2>
        <p className="text-sm text-gray-200 mt-2">{c.plain}</p>
        <div className="mt-3"><LessonVisualBlock visual={c.visual} lessonTitle={c.title} /></div>
        <p className="text-sm text-gray-300 mt-3"><span className="font-bold text-white">Engineer layer:</span> {c.deep}</p>
        <p className="text-sm text-gray-300 mt-2"><span className="font-bold text-white">How VEDD uses it:</span> {c.example}</p>
      </section>

      <section className="rounded-2xl border border-gray-800 bg-gray-900/60 p-4">
        <h2 className="font-black flex items-center gap-2"><Hammer className="h-5 w-5 text-amber-400" /> Micro-build (hands on)</h2>
        <p className="text-sm text-gray-200 mt-2">{c.microBuild}</p>
      </section>

      <section className="rounded-2xl border border-gray-800 bg-gray-900/60 p-4">
        <h2 className="font-black flex items-center gap-2"><Sparkles className="h-5 w-5 text-red-500" /> Trading refresh</h2>
        <Link href={c.tradingRefresh.href} className="text-sm font-semibold text-white hover:text-red-400 mt-2 block">
          {c.tradingRefresh.label} →
        </Link>
        <p className="text-xs text-gray-500 mt-1">Paper and shadow first. Education, not a profit promise — trading can lose money.</p>
      </section>

      <section className="rounded-2xl border border-gray-800 bg-gray-900/60 p-4">
        <h2 className="font-black flex items-center gap-2"><BookOpen className="h-5 w-5 text-amber-400" /> Weekly deep read</h2>
        <a href={data.deepRead.href} target="_blank" rel="noreferrer" className="text-sm font-semibold text-white hover:text-red-400 mt-2 block">
          {data.deepRead.title} <ExternalLink className="inline h-3 w-3" />
        </a>
        <p className="text-sm text-gray-400">{data.deepRead.why}</p>
        <h3 className="font-black mt-4">Monthly certification tracker</h3>
        <ul className="mt-1 space-y-1">
          {data.certs.map((cert) => (
            <li key={cert.id} className="text-sm text-gray-300">
              <span className="font-bold text-white">{cert.name}</span> — {cert.note}
            </li>
          ))}
        </ul>
      </section>

      {data.completedToday ? (
        <p className="flex items-center gap-2 font-bold text-green-400">
          <CheckCircle2 className="h-5 w-5" /> Drop complete — streak protected. Next drop at Chicago midnight.
        </p>
      ) : (
        <button
          onClick={() => complete.mutate()}
          disabled={complete.isPending}
          className="w-full rounded-xl bg-red-600 py-3 font-black text-white disabled:opacity-50"
        >
          {complete.isPending ? "Recording…" : `I did the work — complete drop (+${data.reward.amount} VEDD)`}
        </button>
      )}
      {result?.message && <p className="text-sm text-gray-300">{result.message}</p>}
      {result?.rewarded && <p className="text-sm font-bold text-green-400">+{result.amount} VEDD earned. Streak: {result.streak} days.</p>}
    </div>
  );
}
