import { useState } from "react";
import { Check } from "lucide-react";
import BrainMark from "@/components/brain-mark";

/* Share the Cams Center to recruit (Dec 4, 2026). Pre-approved copy ONLY —
   no profit claims, no invented numbers: the words below are the whole
   pitch, and the link is the member's own referral link (/join?ref=CODE)
   when signed in so new signups attribute to the sharer through the
   existing referral flow. Falls back to the plain /join link when no
   code is known. Uses the platform share sheet where it exists, with a
   copy-link fallback.
   Pop pass (Dec 4, 2026): the button IS the working brain — the animated
   BrainMark + a soft breathing ring — so the share reads as the product
   (the brain, learning in the open), not a generic share icon. The link
   it sends lands on /join, whose OG card ("Are you VEDDed?") is what the
   recipient sees before they ever tap. */
export const CAMS_SHARE_TEXT =
  "I'm watching AI trading engines practice-trade live — real prices, pretend money, the brain learning in the open. Start free and watch with me:";

export function camsShareUrl(referralCode: string | null | undefined): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "https://veddbuild.xyz";
  return referralCode ? `${origin}/join?ref=${referralCode}` : `${origin}/join`;
}

export default function CamsShareButton({
  referralCode,
  className = "",
  label = "Share the Brain",
}: {
  referralCode: string | null | undefined;
  className?: string;
  label?: string;
}) {
  const [copied, setCopied] = useState(false);
  const url = camsShareUrl(referralCode);
  const text = `${CAMS_SHARE_TEXT} ${url}`;

  async function onShare() {
    try {
      if (navigator.share) {
        await navigator.share({ text });
        return;
      }
      throw new Error("no share sheet");
    } catch {
      try {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      } catch {
        /* clipboard unavailable — the link is visible on the page itself */
      }
    }
  }

  return (
    <button
      type="button"
      onClick={onShare}
      className={`brain-breathe inline-flex items-center gap-1.5 rounded-lg border border-purple-900/70 bg-gray-800/60 px-3 py-2 text-sm font-semibold text-gray-200 hover:border-purple-700 hover:text-white transition-colors ${className}`}
    >
      {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <BrainMark size={18} className="text-purple-300" />}
      {copied ? "Copied — paste it anywhere" : label}
    </button>
  );
}
