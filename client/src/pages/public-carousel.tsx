import { useQuery } from "@tanstack/react-query";
import { useLocation, useParams, useSearch } from "wouter";
import { CarouselViewer, type CarouselDeck } from "@/components/todays-carousel";
import { ShareButton } from "@/components/share-button";
import { carouselShareText, carouselShareUrl } from "@shared/share-links";

/* Public carousel landing (Dec 12, 2026) — the social-share link
   /carousel/:date. No login: anyone with the link swipes the full
   deck read-only (token pay stays behind auth in the app), with the
   same share buttons so the deck keeps traveling. OG meta for the
   unfurl is injected server-side (server/services/share-seo.ts). */

export default function PublicCarouselPage() {
  const params = useParams<{ date: string }>();
  const search = useSearch();
  const [, navigate] = useLocation();
  const date = params.date ?? "";
  const slideParam = Number(new URLSearchParams(search).get("slide"));
  const initialIndex = Number.isFinite(slideParam) && slideParam >= 1 ? slideParam - 1 : 0;

  const { data, isError, isLoading } = useQuery<{ enabled: boolean; deck: CarouselDeck }>({
    queryKey: [`/api/carousels/public/${date}`],
    queryFn: async () => {
      const res = await fetch(`/api/carousels/public/${date}`);
      if (!res.ok) throw new Error("not found");
      return res.json();
    },
    retry: false,
  });

  if (isLoading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center text-gray-300">
        Loading today&apos;s carousel…
      </div>
    );
  }
  if (isError || !data?.deck) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 px-6 text-center">
        <h1 className="text-2xl font-extrabold text-white">No carousel for that date</h1>
        <p className="text-gray-400 max-w-md">
          The daily Word + lesson deck lives free in the VEDD Workforce Academy.
        </p>
        <a href="/workforce-academy" className="rounded-lg bg-red-600 px-4 py-2.5 text-sm font-bold text-white">
          Start free at veddbuild.xyz
        </a>
      </div>
    );
  }

  const deck = data.deck;
  return (
    <>
      <CarouselViewer
        initialDeck={deck}
        startInArchive={false}
        publicMode
        initialIndex={initialIndex}
        onEarned={() => {}}
        onClose={() => navigate("/workforce-academy")}
      />
      <div className="fixed bottom-24 right-4 z-[60]">
        <ShareButton dark label="Share this deck"
          title={`Lesson ${deck.lessonNumber} — ${deck.principle}: ${deck.word}`}
          text={carouselShareText(deck)} url={carouselShareUrl(deck.date)} />
      </div>
    </>
  );
}
