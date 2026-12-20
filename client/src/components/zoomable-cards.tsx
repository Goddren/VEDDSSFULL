import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X, ChevronLeft, ChevronRight, Maximize2 } from "lucide-react";

/**
 * ZoomableCards — a strip of explainer cards the user can tap to see
 * full screen (Dec 6, 2026, Chris's direction: tapping a card image in
 * lessons/trainings must open it fully).
 *
 * Renders the thumbnail grid plus a full-screen lightbox: the tapped
 * card fills the screen (contain-fit), with close on backdrop tap or
 * the X, and prev/next arrows to move through the set without closing.
 * Body scroll locks while the lightbox is open.
 *
 * Mobile fix (Dec 11, 2026, Chris's report: tapping a card zoomed to a
 * black screen and the larger image never showed): the lightbox now
 * portals to document.body so no transformed/scrolling ancestor can
 * misplace the fixed overlay on iOS, sizes against dvh/vw instead of
 * percentage-of-parent, and sets touch-action manipulation so the
 * browser's double-tap zoom can't hijack the tap.
 */
export function ZoomableCards({
  cards,
  altPrefix,
  imgClassName = "w-full rounded-lg border border-white/10",
}: {
  cards: string[];
  altPrefix: string;
  imgClassName?: string;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const [failed, setFailed] = useState<Record<number, boolean>>({});

  const close = useCallback(() => setOpen(null), []);
  const step = useCallback(
    (dir: 1 | -1) => setOpen((cur) => (cur === null ? cur : (cur + dir + cards.length) % cards.length)),
    [cards.length],
  );

  useEffect(() => {
    if (open === null) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, close, step]);

  return (
    <>
      <div className={`grid gap-2 ${cards.length > 3 ? "grid-cols-5" : "grid-cols-3"}`}>
        {cards.map((src, i) => (
          <button
            key={src}
            type="button"
            onClick={() => setOpen(i)}
            aria-label={`${altPrefix} card ${i + 1} — tap to view full screen`}
            className="relative block cursor-pointer overflow-hidden rounded-lg [touch-action:manipulation] focus:outline-none focus:ring-2 focus:ring-red-500/70"
          >
            {failed[i] ? <span className="flex aspect-[9/16] items-center justify-center bg-white/[0.04] text-[11px] text-gray-400 p-2 text-center">Card warming up — tap Listen, the animation above teaches this lesson</span> : <img src={src} alt={`${altPrefix} card ${i + 1}`} loading="lazy" onError={() => setFailed((f) => ({ ...f, [i]: true }))} className={`${imgClassName} aspect-[9/16] object-cover`} />}
            <span className="absolute bottom-1 right-1 flex items-center justify-center w-5 h-5 rounded-full bg-black/60 text-white">
              <Maximize2 className="w-3 h-3" />
            </span>
          </button>
        ))}
      </div>
      {open !== null && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${altPrefix} full screen viewer`}
          className="fixed inset-0 z-[90] h-[100dvh] w-screen bg-black/95 flex items-center justify-center [touch-action:manipulation]"
          onClick={close}
        >
          <button
            type="button"
            onClick={close}
            aria-label="Close full screen view"
            className="absolute top-4 right-4 z-10 flex items-center justify-center w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white"
          >
            <X className="w-5 h-5" />
          </button>
          {cards.length > 1 && (
            <>
              <button
                type="button"
                aria-label="Previous card"
                onClick={(e) => { e.stopPropagation(); step(-1); }}
                className="absolute left-2 top-1/2 -translate-y-1/2 z-10 flex items-center justify-center w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
              <button
                type="button"
                aria-label="Next card"
                onClick={(e) => { e.stopPropagation(); step(1); }}
                className="absolute right-2 top-1/2 -translate-y-1/2 z-10 flex items-center justify-center w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 text-white"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            </>
          )}
          <img
            src={cards[open]}
            alt={`${altPrefix} card ${open + 1} full screen`}
            className="block h-auto w-auto min-w-0 max-h-[100dvh] max-w-[100vw] object-contain p-2" onError={() => setFailed((f) => ({ ...f, [open]: true }))}
            onClick={(e) => e.stopPropagation()}
          />
          <span className="absolute bottom-4 left-1/2 -translate-x-1/2 text-xs text-gray-400">
            {open + 1} of {cards.length} — tap outside the card to close
          </span>
        </div>,
        document.body,
      )}
    </>
  );
}
