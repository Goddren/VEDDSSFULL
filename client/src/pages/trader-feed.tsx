import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Link } from "wouter";
import {
  Heart, MessageCircle, Share2, Users, Wallet, TrendingUp,
  Repeat, Check, Send,
} from "lucide-react";
import { apiRequest, queryClient } from "@/lib/queryClient";

/* Trader Feed — follow traders and wallets, watch their trades, like,
   comment, share, and mimic in shadow (Dec 4, 2026).
   Spec: goals/veddbuild-app-and-content-studio-improvements/files/
   TRADER-FEED-SPEC.md. Every number on this page comes from a real book —
   shadow and practice trades are labeled as exactly that. */

type RecordSummary = {
  trades: number; wins: number; winRate: number | null;
  avgPct: number | null; avgR: number | null; netPct?: number | null;
  verdictLine?: string; openCount?: number;
};

type FeedItem = {
  key: string;
  lane: "crypto" | "perps" | "fx";
  source: string;
  sourceUserId: number | null;
  mine: boolean;
  record?: RecordSummary | null;
  mimicking?: boolean;
  wallet: string | null;
  symbol: string;
  side: string;
  status: string;
  entryPrice: number | null;
  exitPrice: number | null;
  resultPct: number | null;
  resultUsd: number | null;
  note: string | null;
  at: string;
  likeCount: number;
  commentCount: number;
  shareCount: number;
  likedByMe: boolean;
};

type FeedComment = { id: number; body: string; created_at: string; username: string };

const LANE_LABELS: Record<FeedItem["lane"], string> = {
  crypto: "Crypto wallet",
  perps: "Kalshi perps",
  fx: "Copied trade",
};

function resultLine(item: FeedItem): { text: string; cls: string } {
  if (item.status === "open") return { text: "Still open", cls: "text-sky-400" };
  if (item.resultPct != null) {
    const won = item.resultPct > 0;
    return {
      text: `${won ? "Won" : item.resultPct < 0 ? "Lost" : "Flat"} ${item.resultPct > 0 ? "+" : ""}${item.resultPct.toFixed(1)}%`,
      cls: won ? "text-emerald-400" : item.resultPct < 0 ? "text-red-400" : "text-gray-400",
    };
  }
  if (item.resultUsd != null) {
    const won = item.resultUsd > 0;
    return {
      text: `${won ? "Won" : item.resultUsd < 0 ? "Lost" : "Flat"} $${Math.abs(item.resultUsd).toFixed(2)}`,
      cls: won ? "text-emerald-400" : item.resultUsd < 0 ? "text-red-400" : "text-gray-400",
    };
  }
  return { text: "Closed", cls: "text-gray-400" };
}

function RecordLine({ record }: { record: RecordSummary }) {
  if (!record || record.trades === 0) {
    return <p className="text-xs text-gray-500 mt-1">Record: no closed trades yet — nothing proven either way.</p>;
  }
  return (
    <p className="text-xs text-gray-400 mt-1">
      Record: {record.trades} closed · {record.winRate ?? "—"}% wins
      {record.avgPct != null && <> · avg {record.avgPct >= 0 ? "+" : ""}{record.avgPct.toFixed(1)}%</>}
      {record.avgR != null && <> · avg {record.avgR >= 0 ? "+" : ""}{record.avgR.toFixed(2)}R</>}
      {record.verdictLine && <> — {record.verdictLine}</>}
    </p>
  );
}

function shareCaption(item: FeedItem): string {
  const r = resultLine(item);
  return `${item.source} — ${item.symbol} ${item.side}: ${r.text.toLowerCase()} on VEDD (${LANE_LABELS[item.lane]}). ${item.note?.includes("Shadow") || item.note?.includes("practice") ? "Practice book — watch how it works before any real money. " : ""}See it on VEDD: https://veddbuild.xyz/trader-feed`;
}

function TradeCard({ item }: { item: FeedItem }) {
  const [showComments, setShowComments] = useState(false);
  const [draft, setDraft] = useState("");
  const [shared, setShared] = useState(false);
  const [mimicked, setMimicked] = useState(false);

  const { data: commentsData } = useQuery<{ comments: FeedComment[] }>({
    queryKey: [`/api/trader-feed/comments?itemKey=${encodeURIComponent(item.key)}`],
    queryFn: () =>
      apiRequest("GET", `/api/trader-feed/comments?itemKey=${encodeURIComponent(item.key)}`).then((r) => r.json()),
    enabled: showComments,
  });

  const like = useMutation({
    mutationFn: () => apiRequest("POST", "/api/trader-feed/like", { itemKey: item.key }).then((r) => r.json()),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/trader-feed/feed"] }),
  });
  const comment = useMutation({
    mutationFn: (body: string) =>
      apiRequest("POST", "/api/trader-feed/comment", { itemKey: item.key, body }).then((r) => r.json()),
    onSuccess: () => {
      setDraft("");
      queryClient.invalidateQueries({ queryKey: [`/api/trader-feed/comments?itemKey=${encodeURIComponent(item.key)}`] });
      queryClient.invalidateQueries({ queryKey: ["/api/trader-feed/feed"] });
    },
  });
  const shareRecord = useMutation({
    mutationFn: () => apiRequest("POST", "/api/trader-feed/share", { itemKey: item.key }).then((r) => r.json()),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/trader-feed/feed"] }),
  });
  const mimicWallet = useMutation({
    mutationFn: () =>
      apiRequest("POST", "/api/sol-follower/wallets", { wallet: item.wallet, label: item.source }).then((r) => r.json()),
    onSuccess: () => setMimicked(true),
  });
  const followTrader = useMutation({
    mutationFn: () =>
      apiRequest("POST", "/api/social/follow", { followingId: item.sourceUserId }).then((r) => r.json()),
    onSuccess: () => setMimicked(true),
  });
  const mimicPerp = useMutation({
    mutationFn: (active: boolean) =>
      apiRequest("POST", "/api/trader-feed/mimic-perp", { sourceUserId: item.sourceUserId, active }).then((r) => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/trader-feed/feed"] });
      queryClient.invalidateQueries({ queryKey: ["/api/trader-feed/discover"] });
    },
  });

  const onShare = async () => {
    const caption = shareCaption(item);
    shareRecord.mutate();
    try {
      if (navigator.share) {
        await navigator.share({ text: caption });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(caption);
      }
      setShared(true);
    } catch {
      /* user closed the share sheet — the in-VEDD record still counts */
      setShared(true);
    }
  };

  const r = resultLine(item);
  const canMimicWallet = item.lane === "crypto" && !!item.wallet;
  const canFollowTrader = item.lane === "perps" && !!item.sourceUserId && !item.mine;

  return (
    <div className="rounded-2xl border border-gray-800 bg-gray-900/60 p-4">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="font-bold text-sm">{item.source}</span>
        <span className="text-[10px] uppercase tracking-wider rounded-full border border-gray-700 px-2 py-0.5 text-gray-400">
          {LANE_LABELS[item.lane]}
        </span>
        <span className="text-xs text-gray-500 ml-auto">
          {new Date(item.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
        </span>
      </div>

      <div className="flex items-baseline gap-3 mt-2 flex-wrap">
        <span className="text-lg font-extrabold">{item.symbol}</span>
        <span className="text-sm text-gray-300 capitalize">{item.side}</span>
        <span className={`text-sm font-bold ${r.cls}`}>{r.text}</span>
      </div>
      <p className="text-xs text-gray-500 mt-1">
        {item.entryPrice != null && <>In at {item.entryPrice}</>}
        {item.exitPrice != null && <> · out at {item.exitPrice}</>}
        {item.note && <> · {item.note}</>}
      </p>
      {item.record && <RecordLine record={item.record} />}

      <div className="flex items-center gap-2 mt-3 flex-wrap">
        <button
          onClick={() => like.mutate()}
          disabled={like.isPending}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold border ${item.likedByMe ? "border-red-800 bg-red-950/50 text-red-400" : "border-gray-700 text-gray-300"}`}
        >
          <Heart className={`h-4 w-4 ${item.likedByMe ? "fill-red-500 text-red-500" : ""}`} /> {item.likeCount}
        </button>
        <button
          onClick={() => setShowComments((s) => !s)}
          className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold border border-gray-700 text-gray-300"
        >
          <MessageCircle className="h-4 w-4" /> {item.commentCount}
        </button>
        <button
          onClick={onShare}
          className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold border border-gray-700 text-gray-300"
        >
          {shared ? <Check className="h-4 w-4 text-emerald-400" /> : <Share2 className="h-4 w-4" />} {item.shareCount} Share
        </button>
        {canMimicWallet && (
          <button
            onClick={() => mimicWallet.mutate()}
            disabled={mimicWallet.isPending || mimicked}
            className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-bold bg-red-600 text-white disabled:bg-gray-700 disabled:text-gray-400 ml-auto"
          >
            <Repeat className="h-4 w-4" /> {mimicked ? "Mimicking in shadow" : "Mimic in shadow"}
          </button>
        )}
        {canFollowTrader && (
          <>
            <button
              onClick={() => followTrader.mutate()}
              disabled={followTrader.isPending || mimicked}
              className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-semibold border border-gray-700 text-gray-300 disabled:text-gray-500 ml-auto"
            >
              <Users className="h-4 w-4" /> {mimicked ? "Following" : "Follow"}
            </button>
            <button
              onClick={() => mimicPerp.mutate(!item.mimicking)}
              disabled={mimicPerp.isPending}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-bold ${item.mimicking ? "bg-gray-700 text-gray-300" : "bg-red-600 text-white"}`}
            >
              <Repeat className="h-4 w-4" /> {item.mimicking ? "Mimicking · Stop" : "Mimic trades"}
            </button>
          </>
        )}
      </div>

      {showComments && (
        <div className="mt-3 border-t border-gray-800 pt-3 space-y-2">
          {(commentsData?.comments || []).map((c) => (
            <div key={c.id} className="text-sm">
              <span className="font-semibold text-gray-200">{c.username}</span>{" "}
              <span className="text-gray-400">{c.body}</span>
              <span className="block text-[11px] text-gray-600">
                {new Date(c.created_at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
              </span>
            </div>
          ))}
          {(commentsData?.comments || []).length === 0 && (
            <p className="text-xs text-gray-500">No comments yet — say something real about this trade.</p>
          )}
          <div className="flex gap-2">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={500}
              placeholder="Comment on this trade…"
              className="flex-1 rounded-lg bg-gray-800 border border-gray-700 px-3 py-2 text-sm text-gray-100 placeholder:text-gray-500 outline-none focus:border-red-800"
            />
            <button
              onClick={() => draft.trim() && comment.mutate(draft.trim())}
              disabled={comment.isPending || !draft.trim()}
              className="rounded-lg bg-red-600 px-3 py-2 text-white disabled:bg-gray-700"
              aria-label="Post comment"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

type DiscoverTrader = {
  userId: number; username: string; record: RecordSummary;
  following: boolean; mimicking: boolean;
};
type DiscoverWallet = {
  wallet: string; label: string | null;
  record: (RecordSummary & { verdict?: string }) | null;
};

function DiscoverSection() {
  const { data } = useQuery<{ traders: DiscoverTrader[]; wallets: DiscoverWallet[] }>({
    queryKey: ["/api/trader-feed/discover"],
    queryFn: () => apiRequest("GET", "/api/trader-feed/discover").then((r) => r.json()),
  });
  const mimicPerp = useMutation({
    mutationFn: (args: { sourceUserId: number; active: boolean }) =>
      apiRequest("POST", "/api/trader-feed/mimic-perp", args).then((r) => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/trader-feed/discover"] });
      queryClient.invalidateQueries({ queryKey: ["/api/trader-feed/feed"] });
    },
  });

  const traders = data?.traders || [];
  const wallets = data?.wallets || [];
  if (!traders.length && !wallets.length) return null;

  return (
    <div>
      <h2 className="text-lg font-bold">Traders & wallets — records first</h2>
      <p className="text-sm text-gray-400 mt-1">
        Past results before anybody mimics anybody. Mimicking a perp trader mirrors their fresh
        shadow trades into your own shadow book automatically — same entries, same stops, same targets.
      </p>
      <div className="space-y-3 mt-3">
        {traders.map((t) => (
          <div key={t.userId} className="rounded-2xl border border-gray-800 bg-gray-900/60 p-4">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-sm">{t.username}</span>
              <span className="text-[10px] uppercase tracking-wider rounded-full border border-gray-700 px-2 py-0.5 text-gray-400">Kalshi perps · shadow</span>
              {t.record.openCount ? <span className="text-xs text-sky-400">{t.record.openCount} open now</span> : null}
              <button
                onClick={() => mimicPerp.mutate({ sourceUserId: t.userId, active: !t.mimicking })}
                disabled={mimicPerp.isPending}
                className={`ml-auto inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-bold ${t.mimicking ? "bg-gray-700 text-gray-300" : "bg-red-600 text-white"}`}
              >
                <Repeat className="h-4 w-4" /> {t.mimicking ? "Mimicking · Stop" : "Mimic trades"}
              </button>
            </div>
            <RecordLine record={t.record} />
          </div>
        ))}
        {wallets.map((w) => (
          <div key={w.wallet} className="rounded-2xl border border-gray-800 bg-gray-900/60 p-4">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-sm">{w.label || "Followed wallet"}</span>
              <span className="text-[10px] uppercase tracking-wider rounded-full border border-gray-700 px-2 py-0.5 text-gray-400">Sol wallet · shadow follow</span>
              <span className="text-xs text-emerald-400 ml-auto">Auto-mimic on (shadow)</span>
            </div>
            {w.record ? <RecordLine record={w.record} /> : (
              <p className="text-xs text-gray-500 mt-1">Record: no closed mirrors yet.</p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export default function TraderFeedPage() {
  const [filter, setFilter] = useState<"all" | FeedItem["lane"]>("all");
  const { data, isLoading } = useQuery<{ items: FeedItem[] }>({
    queryKey: ["/api/trader-feed/feed"],
    queryFn: () => apiRequest("GET", "/api/trader-feed/feed").then((r) => r.json()),
    refetchInterval: 30000,
  });

  const items = (data?.items || []).filter((i) => filter === "all" || i.lane === filter);

  return (
    <div className="container mx-auto px-4 py-6 max-w-3xl space-y-5">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight flex items-center gap-2">
          <TrendingUp className="h-7 w-7 text-red-500" /> Trader Feed
        </h1>
        <p className="text-gray-400 mt-1">
          Follow traders and wallets, watch their trades as they happen, talk about them, share them.
          Mimic runs in shadow first — practice money, real mechanics — until you arm anything live.
        </p>
      </div>

      <div className="flex gap-2 flex-wrap">
        {([
          ["all", "All trades"],
          ["crypto", "Crypto wallets"],
          ["perps", "Kalshi perps"],
          ["fx", "Copied trades"],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setFilter(key)}
            className={`rounded-full px-4 py-1.5 text-sm font-semibold border ${filter === key ? "bg-red-600 border-red-600 text-white" : "border-gray-700 text-gray-300"}`}
          >
            {label}
          </button>
        ))}
      </div>

      <DiscoverSection />

      {isLoading && <p className="text-gray-400">Loading the feed…</p>}

      {!isLoading && items.length === 0 && (
        <div className="rounded-2xl border border-gray-800 bg-gray-900/60 p-5 space-y-3">
          <p className="font-bold flex items-center gap-2"><Wallet className="h-5 w-5 text-amber-400" /> Nothing in your feed yet</p>
          <p className="text-sm text-gray-400">
            Your feed fills up from three places: wallets you follow on the crypto side, traders you
            copy, and the Kalshi perp shadow book — yours and the traders you follow. Add a wallet to
            follow and its trades land here.
          </p>
          <div className="flex gap-2 flex-wrap">
            <Link href="/copy-trading" className="rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white">Open Copy Trading</Link>
            <Link href="/kalshi" className="rounded-lg border border-red-800 px-4 py-2 text-sm font-bold text-red-400">Watch the perp book</Link>
          </div>
        </div>
      )}

      <div className="space-y-3">
        {items.map((item) => (
          <TradeCard key={item.key} item={item} />
        ))}
      </div>

      <p className="text-xs text-gray-600 pb-4">
        Every card is a real trade from a real book. Shadow and practice trades say so on the card —
        they show how it works, they are not a promise of live results.
      </p>
    </div>
  );
}
