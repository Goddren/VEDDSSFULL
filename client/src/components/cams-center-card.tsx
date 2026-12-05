import type { CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Video, ChevronRight } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import CamsShareButton from "@/components/cams-share-button";

/* Cams Center card on Vault Home (Dec 4, 2026). Visible from a member's
   Day 1 — it is the Watch pillar's home: the place the Path sends you to
   watch the brain work. Live mini-status comes from the same
   /api/cams-center payload the wall itself reads (one query, shared
   cache). Respects the CAMS_CENTER kill switch: when the endpoint says
   enabled=false, or it cannot be read, the card simply does not render. */

export type CamsCenterData = {
  enabled: boolean;
  generatedAt: string;
  refreshSec: number;
  referralCode: string | null;
  lanesScanning: number;
  totalOpen: number;
  panels: {
    id: string; title: string; subtitle: string;
    status: "scanning" | "idle" | "off"; statusLabel: string;
    lastActivityAt: string | null;
    unavailable: boolean; empty: boolean; emptyNote: string | null; note: string | null;
    totals: { open: number; resolved: number; wins: number; winRatePct: number | null; avgR: number | null; avgPct: number | null };
    books: {
      id: string; title: string;
      totals: { open: number; resolved: number; wins: number; winRatePct: number | null; avgR: number | null; avgPct: number | null };
      open: { symbol: string; direction: string | null; entry: number | null; entryLabel: string | null; currentPct: number | null; bestPct: number | null; note: string | null; openedAt: string | null; ageMin: number | null }[];
      recent: { symbol: string; direction: string | null; result: "win" | "loss" | "flat"; returnPct: number | null; rMultiple: number | null; exitReason: string | null; closedAt: string | null }[];
    }[];
    subfeeds: {
      id: string; title: string; status: "scanning" | "idle" | "off"; statusLabel: string; lastActivityAt: string | null;
      totals: { open: number; resolved: number; wins: number; winRatePct: number | null; avgR: number | null; avgPct: number | null };
      latest: { symbol: string; direction: string | null; result: "win" | "loss" | "flat"; returnPct: number | null; rMultiple: number | null; exitReason: string | null; closedAt: string | null } | null;
    }[];
    feed: { kind: string; text: string; at: string | null }[];
    stats: { label: string; value: string }[];
  }[];
};

export function useCamsCenter() {
  return useQuery<CamsCenterData>({
    queryKey: ["/api/cams-center"],
    queryFn: () => apiRequest("GET", "/api/cams-center").then((r) => r.json()),
    refetchInterval: 45_000,
    refetchIntervalInBackground: false,
  });
}

export default function CamsCenterCard() {
  const { data } = useCamsCenter();
  if (!data || !data.enabled) return null;

  return (
    <div className="rounded-2xl border border-red-900/50 bg-gray-900/60 p-5">
      <div className="flex items-start gap-4">
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-red-950/60 shrink-0">
          <Video className="h-6 w-6 text-red-400" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-extrabold text-lg leading-tight">Cams Center</p>
          <p className="text-sm text-gray-400 mt-0.5">
            Watch every engine practice-trade, live — no real money, just the brain learning.
          </p>
          <p className="text-sm mt-2 flex items-center gap-2">
            <span
              style={{ "--cams-accent": "#34d399" } as CSSProperties}
              className={`inline-block h-2 w-2 rounded-full ${data.lanesScanning > 0 ? "bg-emerald-400 motion-safe:animate-pulse cams-ping" : "bg-gray-500"}`}
            />
            <span className="text-gray-300">
              {data.lanesScanning} of {data.panels.length} lanes scanning now · {data.totalOpen} practice trades open
            </span>
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 mt-4">
        <Link
          href="/cams-center"
          className="inline-flex items-center gap-1 rounded-lg bg-red-600 px-3 py-2 text-sm font-bold text-white hover:bg-red-500 transition-colors"
        >
          Open the Cams Center <ChevronRight className="h-4 w-4" />
        </Link>
        <CamsShareButton referralCode={data.referralCode} />
      </div>
    </div>
  );
}
