import { useQuery } from "@tanstack/react-query";
import { useParams } from "wouter";
import { BookOpen, Heart, Star } from "lucide-react";
import { ListenButton } from "@/components/listen-button";
import { ShareButton } from "@/components/share-button";
import {
  SHARE_RISK_LINE,
  devotionalAudioPath,
  devotionalShareText,
  devotionalShareUrl,
} from "@shared/share-links";

/* Public devotional landing (Dec 13, 2026) — the social-share link
   /devotional/:date. No login: Scripture, reflection, trading tie-in,
   and the existing Listen narration. OG meta injected server-side
   (server/services/share-seo.ts). Token pay stays in the app. */

interface PublicDevotional {
  date: string;
  title: string;
  theme: string;
  scripture: string;
  scripture_text: string;
  reflection: string;
  prayer_points: string[];
  affirmation: string;
  trading_tie_in: string;
  hero_image?: string | null;
}

export default function PublicDevotionalPage() {
  const params = useParams<{ date: string }>();
  const date = params.date ?? "today";

  const { data: devotional, isError, isLoading } = useQuery<PublicDevotional>({
    queryKey: [`/api/devotionals/public/${date}`],
    queryFn: async () => {
      const res = await fetch(`/api/devotionals/public/${date}`);
      if (!res.ok) throw new Error("not found");
      return res.json();
    },
    retry: false,
  });

  if (isLoading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center text-gray-300">
        Loading today&apos;s devotional…
      </div>
    );
  }
  if (isError || !devotional) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 px-6 text-center">
        <h1 className="text-2xl font-extrabold text-white">No devotional for that date</h1>
        <p className="text-gray-400 max-w-md">
          The daily devotional — Scripture, reflection, and trading wisdom — lives free in VEDD.
        </p>
        <a href="/devotional" className="rounded-lg bg-red-600 px-4 py-2.5 text-sm font-bold text-white">
          Read today&apos;s devotional free
        </a>
      </div>
    );
  }

  const shareText = devotionalShareText({
    date: devotional.date,
    title: devotional.title,
    scripture: devotional.scripture,
    scriptureText: devotional.scripture_text,
    tradingTieIn: devotional.trading_tie_in,
  });

  return (
    <div className="max-w-2xl mx-auto px-4 py-8 space-y-6">
      {devotional.hero_image && (
        <img src={devotional.hero_image} alt="" className="w-full rounded-xl border border-gray-800" />
      )}
      <div>
        <p className="text-xs uppercase tracking-wider text-red-400 font-semibold">
          VEDD Daily Devotional · {devotional.theme}
        </p>
        <h1 className="text-2xl md:text-3xl font-extrabold text-white mt-1">{devotional.title}</h1>
        <p className="text-gray-500 text-xs mt-1">
          {new Date(devotional.date + "T12:00:00").toLocaleDateString("en-US", {
            weekday: "long", month: "long", day: "numeric", year: "numeric",
          })}
        </p>
      </div>

      <div className="flex items-center gap-3 flex-wrap">
        <ListenButton
          text={[devotional.title, devotional.scripture_text, devotional.scripture, devotional.reflection,
            ...(devotional.prayer_points || []), devotional.affirmation, devotional.trading_tie_in]
            .filter(Boolean).join(". ")}
          audioUrl={`/api/devotionals/${devotional.date}/narration`} requireRecordedVoice
        />
        <ShareButton
          label="Share devotional"
          title={`${devotional.title} — ${devotional.scripture}`}
          text={shareText}
          url={devotionalShareUrl(devotional.date)}
        />
      </div>

      <div className="bg-gray-900/60 border border-gray-700/50 rounded-lg p-4">
        <p className="text-xs text-red-400 font-semibold uppercase tracking-wider flex items-center gap-1.5 mb-2">
          <BookOpen className="h-3.5 w-3.5" /> Scripture
        </p>
        <blockquote className="text-gray-200 italic text-lg leading-relaxed">
          &quot;{devotional.scripture_text}&quot;
        </blockquote>
        <cite className="text-red-400 text-sm font-semibold mt-2 block">— {devotional.scripture}</cite>
      </div>

      <div>
        <p className="text-xs text-gray-500 font-semibold uppercase tracking-wider mb-3">Reflection</p>
        <div className="text-gray-300 leading-relaxed whitespace-pre-line text-sm md:text-base">
          {devotional.reflection}
        </div>
      </div>

      {devotional.trading_tie_in && (
        <div>
          <p className="text-xs text-gray-500 font-semibold uppercase tracking-wider mb-3">Trading wisdom</p>
          <p className="text-gray-300 leading-relaxed text-sm md:text-base">{devotional.trading_tie_in}</p>
        </div>
      )}

      {(devotional.prayer_points || []).length > 0 && (
        <div className="border border-gray-800 rounded-lg p-4 space-y-2">
          <p className="text-sm font-semibold text-white flex items-center gap-2">
            <Heart className="h-4 w-4 text-pink-400" /> Prayer Points
          </p>
          {devotional.prayer_points.map((point, i) => (
            <p key={i} className="text-sm text-gray-300">🙏 {point}</p>
          ))}
        </div>
      )}

      {devotional.affirmation && (
        <div className="border border-gray-800 rounded-lg p-4">
          <p className="text-sm font-semibold text-white flex items-center gap-2 mb-2">
            <Star className="h-4 w-4 text-yellow-400" /> Daily Affirmation
          </p>
          <p className="text-sm text-gray-300">{devotional.affirmation}</p>
        </div>
      )}

      <div className="text-center space-y-3 pt-2">
        <a href="/workforce-academy" className="inline-block rounded-lg bg-red-600 px-5 py-3 text-sm font-bold text-white">
          Start free at veddbuild.xyz
        </a>
        <p className="text-[11px] text-gray-500">{SHARE_RISK_LINE}</p>
      </div>
    </div>
  );
}
