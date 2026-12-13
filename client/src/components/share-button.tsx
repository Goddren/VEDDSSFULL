import { useState } from "react";
import { Share2, Check, Link2 } from "lucide-react";

/* ShareButton (Dec 12, 2026) — one-tap social share for today's
   carousel and every lesson/teaching. Web Share API first (the phone
   share sheet: IG, X, Messages…), copy-link fallback everywhere else.
   Copy is pre-approved by the callers (shared/share-links.ts): lesson,
   Word, Scripture, veddbuild.xyz, risk line, no profit promises. */

export async function shareOrCopy(title: string, text: string, url: string): Promise<"shared" | "copied" | "failed"> {
  const nav = navigator as Navigator & { share?: (d: { title: string; text: string; url: string }) => Promise<void> };
  if (typeof nav.share === "function") {
    try {
      await nav.share({ title, text, url });
      return "shared";
    } catch (err: any) {
      if (err?.name === "AbortError") return "shared"; // user closed the sheet — not a failure
      // fall through to copy
    }
  }
  try {
    await navigator.clipboard.writeText(`${text}\n${url}`);
    return "copied";
  } catch {
    return "failed";
  }
}

export function ShareButton({ title, text, url, label = "Share", className = "", dark = false }: {
  title: string;
  text: string;
  url: string;
  label?: string;
  className?: string;
  dark?: boolean;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const onClick = async () => {
    const result = await shareOrCopy(title, text, url);
    if (result === "copied") {
      setState("copied");
      setTimeout(() => setState("idle"), 2200);
    } else if (result === "failed") {
      setState("failed");
      setTimeout(() => setState("idle"), 2200);
    }
  };
  const base = dark
    ? "bg-white/10 text-white hover:bg-white/20"
    : "border border-white/15 bg-white/5 hover:bg-white/10 text-gray-200";
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${label}: ${title}`}
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 ${base} ${className}`}
    >
      {state === "copied" ? <Check className="w-3.5 h-3.5" /> : state === "failed" ? <Link2 className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
      {state === "copied" ? "Link copied" : state === "failed" ? "Copy failed" : label}
    </button>
  );
}
