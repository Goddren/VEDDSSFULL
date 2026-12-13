import { Link } from "wouter";

// Venue choice: same brain stack on Kalshi and Polymarket — user picks.
export function VenueSelector({ current }: { current: "kalshi" | "polymarket" }) {
  const base = "flex-1 rounded-lg px-3 py-2 text-center text-sm font-bold border transition-colors";
  const on = "bg-emerald-500/20 text-emerald-300 border-emerald-500/50";
  const off = "bg-white/5 text-white/60 border-white/10 hover:text-white";
  return (
    <div className="mb-4">
      <p className="mb-2 text-[11px] uppercase tracking-wide text-white/50">
        Pick your venue — same brain, your choice
      </p>
      <div className="flex gap-2">
        <Link href="/kalshi" className={`${base} ${current === "kalshi" ? on : off}`}>
          Kalshi
        </Link>
        <Link href="/polymarket-engine" className={`${base} ${current === "polymarket" ? on : off}`}>
          Polymarket
        </Link>
      </div>
      <p className="mt-2 text-[11px] text-white/50">
        Both run paper/shadow first. Real money only after a strategy masters
        and you tap it live on the Brain Monitor.
      </p>
    </div>
  );
}
