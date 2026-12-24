import { useState, useEffect, useRef } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { Link } from "wouter";
import { VenueSelector } from "@/components/venue-selector";
import { BrainMonitorPanel } from "@/components/brain-monitor-panel";
import { Badge } from "@/components/ui/badge";
import {
  ArrowLeft, Play, Square, RefreshCw, Settings, X,
  ChevronDown, ChevronUp, Wallet, ExternalLink,
  TrendingUp, TrendingDown, Activity, Zap, Clock,
  BarChart2, BarChart3, Info, Shield, Eye, EyeOff,
  AlertTriangle, KeyRound, Brain,
} from "lucide-react";

// ── Types ─────────────────────────────────────────────────────────────────────

interface BTC5MinPrediction {
  direction: "BUY" | "SELL" | "NEUTRAL";
  confidence: number;
  currentPrice: number;
  priceChange5m: number;
  priceChange1h: number;
  rsi: number;
  macdSignal: "bullish" | "bearish" | "neutral";
  macdHistogram: number;
  ema9: number;
  ema21: number;
  ema50: number;
  volumeTrend: "rising" | "falling" | "flat";
  supportLevel: number;
  resistanceLevel: number;
  reasons: string[];
  fetchedAt: string;
  fromCache: boolean;
  symbol: string;
  source?: string;          // 'binance' | 'coinbase'
  error?: string;
}

interface PolymarketMarket {
  id: string;
  question: string;
  yesProbability: number;
  noProbability: number;
  volume: number;
  endDate: string | null;
  direction: "bullish" | "bearish" | "neutral";
  livePrice?: boolean;
  msUntilEnd?: number | null;
}

interface PolymarketData {
  overallBullishScore: number;
  sentimentLabel: string;
  markets: PolymarketMarket[];
  fromCache: boolean;
  livePrices?: boolean;
  error?: string;
}

interface KalshiBracket {
  ticker: string;
  subtitle: string;
  strikeType: "greater" | "less" | "between";
  floorStrike: number | null;
  capStrike: number | null;
  yesProbability: number;
  noProb: number;
  hasLiquidity: boolean;
  volume: number;
  yesAsk: number;
  yesBid: number;
}

interface KalshiEvent {
  eventTicker: string | null;
  title: string;
  closeTime: string | null;
  msUntilClose: number;
  brackets: KalshiBracket[];
  nearestBracket: KalshiBracket | null;
  consensusBracket: KalshiBracket | null;
  totalVolume: number;
  hasActiveLiquidity: boolean;
  fetchedAt: string;
  fromCache: boolean;
  error?: string;
}


interface KalshiAccount {
  connected: boolean;
  memberId?: string;
  balance?: number;
  error?: string;
}


interface PolymarketPosition {
  id: string;
  market: { id: string; question: string; endDate: string | null };
  side: "YES" | "NO";
  direction: "BUY" | "SELL";
  entryProbability: number;
  currentProbability: number;
  stake: number;
  currentValue: number;
  unrealizedPnl: number;
  unrealizedPnlPct: number;
  openedAt: string;
  signal: { bullishScore: number; sentimentLabel: string; direction: string };
  status: "open" | "closed" | "resolved";
  closedAt?: string;
  closedProbability?: number;
  realizedPnl?: number;
}

interface EngineState {
  isRunning: boolean;
  lastScanAt: string | null;
  lastScanResult: string | null;
  openPositions: PolymarketPosition[];
  closedPositions: PolymarketPosition[];
  totalRealizedPnl: number;
  totalUnrealizedPnl: number;
  config: {
    minBullishScore: number;
    minBearishScore: number;
    stakePerTrade: number;
    maxOpenPositions: number;
    cooldownMinutes: number;
  };
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const fmt = (n: number, dec = 2) =>
  n.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec });

const fmtPrice = (n: number) =>
  n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 });

const pnlColor = (n: number) =>
  n > 0 ? "text-emerald-400" : n < 0 ? "text-red-400" : "text-gray-400";

const pnlBg = (n: number) =>
  n > 0 ? "bg-emerald-500/10 border-emerald-500/20"
        : n < 0 ? "bg-red-500/10 border-red-500/20"
        : "bg-gray-800/40 border-gray-700/40";

const timeAgo = (iso: string) => {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
};

function fmtTimeUntil(ms: number | null | undefined): string {
  if (ms == null || ms <= 0) return "soon";
  const totalMin = Math.floor(ms / 60000);
  if (totalMin < 60) return `${totalMin}m`;
  const h = Math.floor(totalMin / 60);
  if (h < 24) { const m = totalMin % 60; return m > 0 ? `${h}h ${m}m` : `${h}h`; }
  return `${Math.floor(h / 24)}d`;
}

function findNearestBracket(brackets: KalshiBracket[], btcPrice: number): KalshiBracket | null {
  if (!brackets.length) return null;
  return brackets.reduce((best, b) => {
    const mid = (b.floorStrike != null && b.capStrike != null)
      ? (b.floorStrike + b.capStrike) / 2
      : b.floorStrike ?? b.capStrike ?? 0;
    const bestMid = (best.floorStrike != null && best.capStrike != null)
      ? (best.floorStrike + best.capStrike) / 2
      : best.floorStrike ?? best.capStrike ?? 0;
    return Math.abs(mid - btcPrice) < Math.abs(bestMid - btcPrice) ? b : best;
  });
}

// ── AI Prediction Review panel — best options to WIN, ranked by the AI ─────────

// ── Component ─────────────────────────────────────────────────────────────────

export default function PolymarketEnginePage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [showConfig, setShowConfig] = useState(false);
  const [showPolymarkets, setShowPolymarkets] = useState(false);
  const [secondsAge, setSecondsAge] = useState(0);

  const [cfgBullish, setCfgBullish]   = useState("");
  const [cfgBearish, setCfgBearish]   = useState("");
  const [cfgStake, setCfgStake]       = useState("");
  const [cfgMaxPos, setCfgMaxPos]     = useState("");
  const [cfgCooldown, setCfgCooldown] = useState("");

  // Kalshi credential state
  const [showKalshiSetup, setShowKalshiSetup] = useState(false);
  const [kalshiAuthMode, setKalshiAuthMode]   = useState<"password" | "apikey">("apikey");
  const [kalshiEmail, setKalshiEmail]         = useState("");
  const [kalshiPassword, setKalshiPassword]   = useState("");
  const [showKalshiPw, setShowKalshiPw]       = useState(false);
  const [kalshiKeyId, setKalshiKeyId]         = useState("");
  const [kalshiPrivateKey, setKalshiPrivateKey] = useState("");
  const [gisReady, setGisReady]               = useState(false);
  const [googleEmailPrefilled, setGoogleEmailPrefilled] = useState(false);
  const googleBtnRef                          = useRef<HTMLDivElement>(null);

  // Polymarket live key state
  const [showPolyKeySetup, setShowPolyKeySetup] = useState(false);
  const [polyPrivateKey, setPolyPrivateKey]     = useState("");
  const [showPolyKey, setShowPolyKey]           = useState(false);


  // ── Public app config (Google Client ID, etc.) ───────────────────────────
  const { data: appConfig } = useQuery<{ googleClientId: string | null }>({
    queryKey: ["/api/config"],
    staleTime: Infinity,
  });

  // Load Google Identity Services when setup panel is open and client ID is configured
  useEffect(() => {
    const clientId = appConfig?.googleClientId;
    if (!clientId || !showKalshiSetup) return;
    if ((window as any).google?.accounts?.id) { initGIS(clientId); return; }
    const script = document.createElement('script');
    script.id = 'gis-script';
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => initGIS(clientId);
    document.head.appendChild(script);
  }, [appConfig?.googleClientId, showKalshiSetup]);

  function initGIS(clientId: string) {
    (window as any).google?.accounts.id.initialize({
      client_id: clientId,
      callback: (resp: { credential: string }) => {
        try {
          const payload = JSON.parse(atob(resp.credential.split('.')[1]));
          if (payload.email) {
            setKalshiEmail(payload.email);
            setGoogleEmailPrefilled(true);
          }
        } catch { /* ignore decode errors */ }
      },
      cancel_on_tap_outside: true,
    });
    setGisReady(true);
  }

  // Render the native Google Sign-In button into the ref'd div
  useEffect(() => {
    if (!gisReady || !googleBtnRef.current) return;
    (window as any).google?.accounts.id.renderButton(googleBtnRef.current, {
      theme: 'filled_black',
      size: 'large',
      text: 'signin_with',
      width: googleBtnRef.current.offsetWidth || 320,
    });
  }, [gisReady, showKalshiSetup]);

  // Scroll to the Kalshi panel when arriving via the "Kalshi P&L" nav (#kalshi)
  useEffect(() => {
    if (typeof window === "undefined" || window.location.hash !== "#kalshi") return;
    const t = setTimeout(() => {
      document.getElementById("kalshi")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 400);
    return () => clearTimeout(t);
  }, []);

  // ── 5-min BTC prediction — Binance feed, US-legal ─────────────────────────
  const {
    data: btcPred,
    isLoading: btcLoading,
    isError: btcError,
    dataUpdatedAt,
    refetch: refetchBTC,
  } = useQuery<BTC5MinPrediction>({
    queryKey: ["/api/btc/5min-prediction"],
    refetchInterval: 30_000,
    staleTime: 0,
    retry: 2,
    enabled: !!user,
  });

  // ── Kalshi CFTC-regulated BTC markets ────────────────────────────────────
  const { data: kalshiData } = useQuery<KalshiEvent>({
    queryKey: ["/api/kalshi/btc"],
    refetchInterval: 120_000,
    staleTime: 60_000,
    retry: 1,
    enabled: !!user,
  });

  // ── Polymarket near-term BTC markets (supplemental context) ───────────────
  const { data: polyData } = useQuery<PolymarketData>({
    queryKey: ["/api/polymarket/btc-live"],
    refetchInterval: 60_000,
    staleTime: 0,
    retry: 1,
    enabled: !!user,
  });

  // ── Engine status ─────────────────────────────────────────────────────────
  const { data: state } = useQuery<EngineState>({
    queryKey: ["/api/polymarket-engine/status"],
    refetchInterval: 8000,
    enabled: !!user,
  });

  const { data: savedWallet } = useQuery<{ address: string } | null>({
    queryKey: ["/api/user/polymarket-wallet"],
    enabled: !!user,
  });



  const { data: kalshiAccount, refetch: refetchKalshiAccount } = useQuery<KalshiAccount>({
    queryKey: ["/api/kalshi/account"],
    staleTime: 30_000,
    enabled: !!user,
  });

  const { data: polyKeyStatus, refetch: refetchPolyKeyStatus } = useQuery<{ saved: boolean; maskedKey: string | null }>({
    queryKey: ["/api/user/polymarket-private-key"],
    enabled: !!user,
  });

  // Live age counter
  useEffect(() => {
    const id = setInterval(() => {
      setSecondsAge(Math.floor((Date.now() - (dataUpdatedAt ?? Date.now())) / 1000));
    }, 1000);
    return () => clearInterval(id);
  }, [dataUpdatedAt]);

  // ── Mutations ──────────────────────────────────────────────────────────────
  const startMutation = useMutation({
    mutationFn: () => apiRequest("POST", "/api/polymarket-engine/start").then(r => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/polymarket-engine/status"] });
      toast({ title: "Engine started" });
    },
  });
  const stopMutation = useMutation({
    mutationFn: () => apiRequest("POST", "/api/polymarket-engine/stop").then(r => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/polymarket-engine/status"] });
      toast({ title: "Engine stopped" });
    },
  });
  const scanMutation = useMutation({
    mutationFn: () => apiRequest("POST", "/api/polymarket-engine/scan").then(r => r.json()),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/polymarket-engine/status"] });
      toast({ title: data.fired ? "Position opened!" : "Scan complete — no trade", description: data.reason });
    },
  });
  const configMutation = useMutation({
    mutationFn: (cfg: any) => apiRequest("PUT", "/api/polymarket-engine/config", cfg).then(r => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/polymarket-engine/status"] });
      setShowConfig(false);
      toast({ title: "Config saved" });
    },
  });
  const closePosMutation = useMutation({
    mutationFn: (id: string) => apiRequest("POST", `/api/polymarket-engine/positions/${id}/close`).then(r => r.json()),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/polymarket-engine/status"] }),
  });
  const closeAllMutation = useMutation({
    mutationFn: () => apiRequest("POST", "/api/polymarket-engine/positions/close-all").then(r => r.json()),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ["/api/polymarket-engine/status"] });
      toast({ title: `Closed ${data.closed} position(s)` });
    },
  });

  // Kalshi mutations
  const saveKalshiCredsMutation = useMutation({
    mutationFn: (body: { email: string; password: string }) =>
      apiRequest("POST", "/api/kalshi/credentials", body).then(r => r.json()),
    onSuccess: (data) => {
      if (data.error) { toast({ title: "Kalshi login failed", description: data.error, variant: "destructive" }); return; }
      queryClient.invalidateQueries({ queryKey: ["/api/kalshi/account"] });
      queryClient.invalidateQueries({ queryKey: ["/api/kalshi/engine/status"] });
      setShowKalshiSetup(false);
      setKalshiPassword("");
      toast({ title: "Kalshi connected!", description: `Balance: ${data.balance ?? 0}¢` });
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const saveKalshiApiKeyMutation = useMutation({
    mutationFn: (body: { keyId: string; privateKeyPem: string }) =>
      apiRequest("POST", "/api/kalshi/apikey", body).then(r => r.json()),
    onSuccess: (data) => {
      if (data.error) { toast({ title: "API Key failed", description: data.error, variant: "destructive" }); return; }
      queryClient.invalidateQueries({ queryKey: ["/api/kalshi/account"] });
      queryClient.invalidateQueries({ queryKey: ["/api/kalshi/engine/status"] });
      setShowKalshiSetup(false);
      setKalshiKeyId(""); setKalshiPrivateKey("");
      toast({ title: "Kalshi connected via API Key!", description: `Balance: $${((data.balance ?? 0) / 100).toFixed(2)}` });
    },
    onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const disconnectKalshiMutation = useMutation({
    mutationFn: () => apiRequest("DELETE", "/api/kalshi/credentials").then(r => r.json()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/kalshi/account"] });
      queryClient.invalidateQueries({ queryKey: ["/api/kalshi/engine/status"] });
      toast({ title: "Kalshi disconnected" });
    },
  });


  // Polymarket private key + live mode mutations
  const savePolyKeyMutation = useMutation({
    mutationFn: (privateKey: string) => apiRequest("POST", "/api/user/polymarket-private-key", { privateKey }).then(r => r.json()),
    onSuccess: (data) => {
      if (data.error) { toast({ title: "Error", description: data.error, variant: "destructive" }); return; }
      refetchPolyKeyStatus();
      setShowPolyKeySetup(false);
      setPolyPrivateKey("");
      toast({ title: "Private key saved" });
    },
  });
  const deletePolyKeyMutation = useMutation({
    mutationFn: () => apiRequest("DELETE", "/api/user/polymarket-private-key").then(r => r.json()),
    onSuccess: () => { refetchPolyKeyStatus(); toast({ title: "Private key removed" }); },
  });
  const toggleLiveModeMutation = useMutation({
    mutationFn: (enabled: boolean) => apiRequest("POST", "/api/polymarket-engine/live-mode", { enabled }).then(r => r.json()),
    onSuccess: (data) => {
      if (data.error) { toast({ title: "Error", description: data.error, variant: "destructive" }); return; }
      queryClient.invalidateQueries({ queryKey: ["/api/polymarket-engine/status"] });
      toast({ title: data.liveMode ? "Live mode ON — real CLOB orders" : "Live mode OFF — paper trading" });
    },
  });



  const saveConfig = () => {
    const patch: any = {};
    if (cfgBullish)  patch.minBullishScore  = Number(cfgBullish);
    if (cfgBearish)  patch.minBearishScore  = Number(cfgBearish);
    if (cfgStake)    patch.stakePerTrade    = Number(cfgStake);
    if (cfgMaxPos)   patch.maxOpenPositions = Number(cfgMaxPos);
    if (cfgCooldown) patch.cooldownMinutes  = Number(cfgCooldown);
    if (!Object.keys(patch).length) return;
    configMutation.mutate(patch);
  };
  const openConfigPanel = () => {
    if (state) {
      setCfgBullish(String(state.config.minBullishScore));
      setCfgBearish(String(state.config.minBearishScore));
      setCfgStake(String(state.config.stakePerTrade));
      setCfgMaxPos(String(state.config.maxOpenPositions));
      setCfgCooldown(String(state.config.cooldownMinutes));
    }
    setShowConfig(v => !v);
  };

  // ── Derived ────────────────────────────────────────────────────────────────
  const isRunning   = state?.isRunning ?? false;
  const openCount   = state?.openPositions.length ?? 0;
  const closedCount = state?.closedPositions.length ?? 0;
  const totalPnl    = (state?.totalRealizedPnl ?? 0) + (state?.totalUnrealizedPnl ?? 0);

  const dir        = btcPred?.direction ?? "NEUTRAL";
  const confidence = btcPred?.confidence ?? 50;

  const dirColor =
    dir === "BUY"  ? "text-emerald-400" :
    dir === "SELL" ? "text-red-400"     : "text-gray-400";

  const dirBg =
    dir === "BUY"  ? "from-emerald-900/40 to-emerald-800/20 border-emerald-700/40" :
    dir === "SELL" ? "from-red-900/40 to-red-800/20 border-red-700/40"             :
    "from-gray-800/40 to-gray-900/20 border-gray-700/40";

  const dirIcon =
    dir === "BUY"  ? <TrendingUp  className="w-5 h-5 text-emerald-400" /> :
    dir === "SELL" ? <TrendingDown className="w-5 h-5 text-red-400" />    :
    <Activity className="w-5 h-5 text-gray-400" />;

  // ── Polymarket US (no-VPN) connection ──────────────────────────────────────
  const [pmUsKeyId, setPmUsKeyId] = useState("");
  const [pmUsSecret, setPmUsSecret] = useState("");
  const [pmUsShowForm, setPmUsShowForm] = useState(false);
  const { data: pmUsStatus, refetch: refetchPmUs } = useQuery<{ configured: boolean; connected?: boolean; status?: number; detail?: any }>({
    queryKey: ["/api/polymarket-us/status"],
    refetchInterval: 60000,
    enabled: !!user,
  });
  const savePmUsMutation = useMutation({
    mutationFn: () => apiRequest("POST", "/api/polymarket-us/credentials", { keyId: pmUsKeyId, secretKey: pmUsSecret }).then(r => r.json()),
    onSuccess: (data: any) => {
      toast({ title: data.connected ? "Polymarket US connected ✅" : "Saved — connection check", description: data.message });
      setPmUsSecret(""); setPmUsKeyId(""); setPmUsShowForm(false);
      refetchPmUs();
    },
    onError: (e: any) => toast({ title: "Failed", description: e.message, variant: "destructive" }),
  });

  // ── Polymarket US ENGINE (same strategies as Kalshi) ───────────────────────
  const { data: pmUsEngine } = useQuery<any>({
    queryKey: ["/api/polymarket-us-engine/status"], refetchInterval: 8000, enabled: !!user,
  });
  const [pmUsEngStrat, setPmUsEngStrat] = useState<string>("");
  const pmUsEngAct = (action: "start" | "stop" | "scan") =>
    apiRequest("POST", `/api/polymarket-us-engine/${action}`).then(() => queryClient.invalidateQueries({ queryKey: ["/api/polymarket-us-engine/status"] }));
  const pmUsEngSaveStrat = (strategy: string) => {
    setPmUsEngStrat(strategy);
    apiRequest("PUT", "/api/polymarket-us-engine/config", { strategy }).then(() => queryClient.invalidateQueries({ queryKey: ["/api/polymarket-us-engine/status"] }));
  };

  // ── Sports Predictions ────────────────────────────────────────────────────
  const [sportFilter, setSportFilter] = useState<string>("all");
  const [showSports, setShowSports] = useState(true);
  const [showSportsConfig, setShowSportsConfig] = useState(false);
  const [sportsMinEdge, setSportsMinEdge] = useState("");
  const [sportsStake, setSportsStake] = useState("");
  const [sportsMaxPos, setSportsMaxPos] = useState("");
  const [sportsMinConf, setSportsMinConf] = useState<"high"|"medium">("high");

  const { data: sportsPredictions, isFetching: sportsLoading } = useQuery<any[]>({
    queryKey: ["/api/sports/predictions"],
    refetchInterval: 15 * 60 * 1000,
    staleTime: 14 * 60 * 1000,
    enabled: !!user,
  });
  const { data: sportsEngine, refetch: refetchSportsEngine } = useQuery<any>({
    queryKey: ["/api/sports-engine/status"],
    refetchInterval: 10000,
    enabled: !!user,
  });
  const refreshSportsMutation = useMutation({
    mutationFn: () => apiRequest("POST", "/api/sports/refresh").then(r => r.json()),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["/api/sports/predictions"] }); toast({ title: "Sports predictions refreshed" }); },
  });
  const startSportsEngineMutation = useMutation({
    mutationFn: () => apiRequest("POST", "/api/sports-engine/start").then(r => r.json()),
    onSuccess: () => { refetchSportsEngine(); toast({ title: "Sports engine started" }); },
  });
  const stopSportsEngineMutation = useMutation({
    mutationFn: () => apiRequest("POST", "/api/sports-engine/stop").then(r => r.json()),
    onSuccess: () => { refetchSportsEngine(); toast({ title: "Sports engine stopped" }); },
  });
  const scanSportsMutation = useMutation({
    mutationFn: () => apiRequest("POST", "/api/sports-engine/scan").then(r => r.json()),
    onSuccess: (d: any) => { refetchSportsEngine(); toast({ title: d.fired > 0 ? `${d.fired} trade(s) opened!` : "Scan complete — no trades", description: d.reason }); },
  });
  const saveSportsConfigMutation = useMutation({
    mutationFn: (cfg: any) => apiRequest("PUT", "/api/sports-engine/config", cfg).then(r => r.json()),
    onSuccess: () => { refetchSportsEngine(); setShowSportsConfig(false); toast({ title: "Sports engine config saved" }); },
  });
  const closeSportsTradeMutation = useMutation({
    mutationFn: (id: string) => apiRequest("POST", `/api/sports-engine/trades/${id}/close`).then(r => r.json()),
    onSuccess: () => refetchSportsEngine(),
  });

  return (
    <div className="min-h-screen bg-gray-950 text-white pb-24">

      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <div className="bg-gray-900/80 border-b border-gray-800 px-4 py-3 flex items-center gap-3 sticky top-0 z-10 backdrop-blur">
        <Link href="/weekly-strategy">
          <button className="p-1.5 rounded-lg hover:bg-gray-800 transition-colors">
            <ArrowLeft className="w-4 h-4 text-gray-400" />
          </button>
        </Link>
        <div className="flex items-center gap-2">
          <span className="text-lg">📊</span>
          <div>
            <h1 className="text-sm font-bold text-white leading-none">BTC 5-Min Prediction</h1>
            <p className="text-[10px] text-gray-500 mt-0.5">Binance live feed · US-accessible · 30 s refresh</p>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <span className="flex items-center gap-1 text-[10px]">
            <span className={`w-2 h-2 rounded-full ${secondsAge < 35 ? "bg-emerald-400 animate-pulse" : "bg-amber-400"}`} />
            <span className={secondsAge < 35 ? "text-emerald-400" : "text-amber-400"}>
              {secondsAge < 35 ? "LIVE" : `${secondsAge}s`}
            </span>
          </span>
          {isRunning ? (
            <span className="flex items-center gap-1 text-[10px] bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded-full">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />ACTIVE
            </span>
          ) : (
            <span className="text-[10px] bg-gray-800 text-gray-500 px-2 py-0.5 rounded-full">STOPPED</span>
          )}
        </div>
      </div>

      <div className="max-w-lg mx-auto px-4 pt-4 space-y-4">
        <VenueSelector current="polymarket" />

        {(pmUsEngine?.loops?.stopped ?? (state as any)?.loops?.stopped) && (
          <div className="rounded-xl border border-amber-400/40 bg-amber-500/10 p-4">
            <p className="text-sm font-bold text-amber-200">⏸ Polymarket loops STOPPED</p>
            <p className="mt-1 text-xs text-amber-100/80">{pmUsEngine?.loops?.label ?? (state as any)?.loops?.label}</p>
          </div>
        )}
        <BrainMonitorPanel />

        {/* ── Polymarket US (CFTC-regulated, NO VPN) connection ──────────────── */}
        <div className="rounded-xl p-4" style={{ background: "rgba(16,185,129,0.07)", border: "1.5px solid rgba(16,185,129,0.3)" }}>
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <span className="text-base">🇺🇸</span>
              <h2 className="text-sm font-bold text-emerald-300">Polymarket US — No VPN</h2>
              {pmUsStatus?.configured && (
                <span className={`text-[9px] px-1.5 py-0.5 rounded ${pmUsStatus.connected ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/20 text-amber-300"}`}>
                  {pmUsStatus.connected ? "CONNECTED" : `CHECK (HTTP ${pmUsStatus.status ?? "?"})`}
                </span>
              )}
            </div>
            <button onClick={() => setPmUsShowForm(v => !v)} className="text-[10px] text-emerald-300 bg-emerald-500/10 border border-emerald-500/25 rounded px-2 py-1">
              {pmUsStatus?.configured ? "Update key" : "Connect"}
            </button>
          </div>
          <p className="text-[10px] text-gray-400 mb-2">
            Connect the regulated <span className="text-emerald-300">api.polymarket.us</span> exchange with your API key — works from the US with no VPN. Read-only is safe; trading runs through your own key.
          </p>
          {pmUsShowForm && (
            <div className="space-y-2 bg-black/25 rounded-lg p-2.5">
              <p className="text-[9px] text-gray-500">Get these in the Polymarket US app/site → Settings → API. Your secret is encrypted on the server.</p>
              <input value={pmUsKeyId} onChange={e => setPmUsKeyId(e.target.value)} placeholder="Key ID"
                className="w-full bg-gray-800 border border-gray-700 rounded-lg text-xs text-white px-2 py-1.5" />
              <input value={pmUsSecret} onChange={e => setPmUsSecret(e.target.value)} placeholder="Secret Key" type="password" autoComplete="off"
                className="w-full bg-gray-800 border border-gray-700 rounded-lg text-xs text-white px-2 py-1.5" />
              <button onClick={() => savePmUsMutation.mutate()} disabled={savePmUsMutation.isPending || !pmUsKeyId.trim() || !pmUsSecret.trim()}
                className="w-full bg-emerald-600/30 hover:bg-emerald-600/50 border border-emerald-500/40 text-emerald-200 text-xs font-bold rounded-lg py-2 disabled:opacity-50">
                {savePmUsMutation.isPending ? "Connecting…" : "Save & Test Connection"}
              </button>
            </div>
          )}
        </div>

        {/* ── Polymarket US Auto-Trade Engine (same strategies as Kalshi) ────── */}
        <div className={`rounded-xl p-4 ${pmUsEngine?.isRunning ? "border-emerald-600/60" : "border-emerald-800/40"}`} style={{ background: "rgba(16,185,129,0.05)", border: "1.5px solid rgba(16,185,129,0.25)" }}>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 flex-wrap">
              <Activity className="w-4 h-4 text-emerald-400" />
              <h2 className="text-sm font-bold text-white">Polymarket US Engine</h2>
              <span className="text-[9px] text-emerald-300 bg-emerald-500/15 border border-emerald-500/30 px-1.5 py-0.5 rounded">No VPN</span>
              {pmUsEngine && (
                <span className={`text-[9px] px-1.5 py-0.5 rounded ${pmUsEngine.isPaperMode ? "bg-amber-500/20 text-amber-300" : "bg-emerald-500/20 text-emerald-300"}`}>
                  {pmUsEngine.isPaperMode ? "PAPER" : "LIVE"}
                </span>
              )}
              {pmUsEngine?.isRunning && <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">● RUNNING</span>}
            </div>
          </div>

          {/* Strategy selector — same options as Kalshi */}
          <label className="text-[9px] text-gray-400 block mb-1">Strategy (shared with Kalshi)</label>
          <div className="grid grid-cols-3 gap-1.5 mb-3">
            {(["auto", "ensemble", "momentum", "volume_profile", "markov", "order_flow"] as const).map(k => {
              const active = (pmUsEngStrat || pmUsEngine?.config?.strategy || "ensemble") === k;
              const lbl = k === "auto" ? "🤖 Auto" : k === "volume_profile" ? "Vol Profile" : k === "order_flow" ? "Order Flow" : k === "ensemble" ? "AI Ensemble ★" : k.charAt(0).toUpperCase() + k.slice(1);
              return (
                <button key={k} onClick={() => pmUsEngSaveStrat(k)}
                  className={`rounded-lg px-1.5 py-1.5 text-[10px] font-bold border ${active ? "bg-emerald-600/40 border-emerald-500/50 text-emerald-100" : "bg-gray-800/60 border-gray-700/60 text-gray-400"}`}>
                  {lbl}
                </button>
              );
            })}
          </div>

          {/* Controls */}
          <div className="flex gap-2 mb-2">
            {pmUsEngine?.isRunning ? (
              <button onClick={() => pmUsEngAct("stop")} className="flex-1 flex items-center justify-center gap-1.5 bg-red-500/20 border border-red-500/30 text-red-400 text-xs font-bold rounded-lg py-2.5">
                <Square className="w-3.5 h-3.5" />Stop
              </button>
            ) : (
              <button onClick={() => pmUsEngAct("start")} className="flex-1 flex items-center justify-center gap-1.5 bg-emerald-500/20 border border-emerald-500/30 text-emerald-300 text-xs font-bold rounded-lg py-2.5">
                <Play className="w-3.5 h-3.5" />Start Engine
              </button>
            )}
            <button onClick={() => pmUsEngAct("scan")} className="flex items-center gap-1.5 bg-purple-500/20 border border-purple-500/30 text-purple-300 text-xs font-semibold rounded-lg px-3 py-2.5">
              <RefreshCw className="w-3.5 h-3.5" />Scan
            </button>
          </div>

          {pmUsEngine?.lastScanResult && (
            <p className="text-[10px] text-gray-400 bg-black/20 rounded-lg px-2 py-1.5">{pmUsEngine.lastScanResult}</p>
          )}

          {(pmUsEngine?.openTrades?.length ?? 0) > 0 && (
            <div className="mt-2 space-y-1">
              {pmUsEngine.openTrades.map((t: any) => (
                <div key={t.id} className="flex items-center justify-between text-[10px] bg-black/25 rounded px-2 py-1">
                  <span className="text-gray-200 truncate max-w-[55%]">{t.title}</span>
                  <span className={`font-bold ${t.side === "yes" ? "text-emerald-400" : "text-red-400"}`}>{t.side.toUpperCase()} {t.entryPriceCents}¢</span>
                  <span className={`font-bold ${t.unrealizedPnl >= 0 ? "text-emerald-400" : "text-red-400"}`}>{t.unrealizedPnl >= 0 ? "+" : ""}${t.unrealizedPnl?.toFixed(2)}</span>
                </div>
              ))}
            </div>
          )}
          <p className="text-[8px] text-gray-600 mt-2">Runs the exact Kalshi strategies on the regulated Polymarket US exchange. Auto-trades crypto markets when available; idle (live) if none are listed yet. {pmUsEngine?.isPaperMode && "PAPER until your API key connects above."}</p>
        </div>

        {/* ── Polymarket Engine positions — per-trade P&L ──────────────────── */}
        {((state?.openPositions?.length ?? 0) > 0 || (state?.closedPositions?.length ?? 0) > 0) && (
          <div className="bg-gray-900/60 border border-gray-800 rounded-xl p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <BarChart2 className="w-4 h-4 text-purple-400" />
                <h2 className="text-sm font-bold text-white">Polymarket Engine Positions</h2>
              </div>
              <span className={`text-xs font-bold ${pnlColor(totalPnl)}`}>{totalPnl >= 0 ? "+" : ""}${fmt(totalPnl)}</span>
            </div>

            {(state?.openPositions?.length ?? 0) > 0 && (
              <div className="mb-3">
                <div className="text-[9px] font-bold text-gray-500 uppercase tracking-wider mb-1">Open ({openCount})</div>
                <div className="space-y-1">
                  {state!.openPositions.map(p => (
                    <div key={p.id} className={`flex items-center justify-between gap-2 text-[10px] rounded-lg px-2.5 py-1.5 border ${pnlBg(p.unrealizedPnl)}`}>
                      <span className="text-gray-200 truncate max-w-[45%]">{p.market.question}</span>
                      <span className={`font-bold flex-shrink-0 ${p.side === "YES" ? "text-emerald-400" : "text-red-400"}`}>{p.side} {p.direction}</span>
                      <span className={`font-bold flex-shrink-0 ${pnlColor(p.unrealizedPnl)}`}>{p.unrealizedPnl >= 0 ? "+" : ""}${Math.abs(p.unrealizedPnl).toFixed(2)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {(state?.closedPositions?.length ?? 0) > 0 && (
              <div>
                <div className="text-[9px] font-bold text-gray-500 uppercase tracking-wider mb-1">Closed ({closedCount})</div>
                <div className="space-y-1">
                  {state!.closedPositions.slice(0, 10).map(p => {
                    const rp = p.realizedPnl ?? 0;
                    return (
                      <div key={p.id} className={`flex items-center justify-between gap-2 text-[10px] rounded-lg px-2.5 py-1.5 border ${pnlBg(rp)}`}>
                        <span className="text-gray-200 truncate max-w-[45%]">{p.market.question}</span>
                        <span className={`font-bold flex-shrink-0 ${p.side === "YES" ? "text-emerald-400" : "text-red-400"}`}>{p.side} {p.direction}</span>
                        <span className={`font-bold flex-shrink-0 ${pnlColor(rp)}`}>{rp >= 0 ? "+" : ""}${Math.abs(rp).toFixed(2)}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── US-legal notice ──────────────────────────────────────────────── */}
        <div className="bg-blue-500/10 border border-blue-500/30 rounded-xl px-4 py-2.5 flex items-center gap-3">
          <span className="text-base">🇺🇸</span>
          <p className="text-[10px] text-blue-200/80">
            <span className="font-bold text-blue-300">US-accessible.</span>{' '}
            Price predictions use the Binance public API — no geo-restriction, no account required.
            Polymarket sentiment below is shadow-graded vs the real BTC move — it feeds the brain now, not just the screen.
          </p>
        </div>

        {/* ── PRIMARY: 5-Min BTC Prediction ───────────────────────────────── */}
        <div className={`bg-gradient-to-br ${dirBg} border rounded-xl p-4`}>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-cyan-400" />
              <h2 className="text-sm font-bold text-white">5-Min BTC Prediction</h2>
              <span className="text-[9px] text-violet-300 bg-violet-500/15 border border-violet-500/30 px-1.5 py-0.5 rounded">🧠 graded vs outcome</span>
              <span className="text-[9px] text-gray-500 bg-gray-800/60 px-1.5 py-0.5 rounded">
                {btcPred?.source === "coinbase" ? "Coinbase BTC-USD" : "Binance BTCUSDT"}
              </span>
            </div>
            <button
              onClick={() => refetchBTC()}
              disabled={btcLoading}
              className="p-1 rounded hover:bg-gray-800/60 transition-colors"
              title="Refresh now"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-gray-400 ${btcLoading ? "animate-spin" : ""}`} />
            </button>
          </div>

          {btcLoading && !btcPred ? (
            <div className="flex items-center justify-center py-8 gap-2 text-gray-500">
              <RefreshCw className="w-4 h-4 animate-spin" />
              <span className="text-xs">Fetching live BTC data…</span>
            </div>
          ) : btcError || btcPred?.error ? (
            <div className="flex flex-col items-center gap-2 py-6 text-center">
              <p className="text-red-300 text-xs">Could not reach price feed (Binance + Coinbase) — check connection</p>
              <button onClick={() => refetchBTC()} className="text-[10px] text-gray-400 underline">Retry</button>
            </div>
          ) : btcPred ? (
            <>
              {/* Direction + price row */}
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-3">
                  <div className={`w-14 h-14 rounded-xl flex items-center justify-center bg-gray-900/60 border ${
                    dir === "BUY" ? "border-emerald-500/40" : dir === "SELL" ? "border-red-500/40" : "border-gray-700/40"
                  }`}>
                    {dirIcon}
                    <span className={`text-xs font-black ml-0.5 ${dirColor}`}>{dir}</span>
                  </div>
                  <div>
                    <p className="text-[9px] text-gray-400">Confidence</p>
                    <p className={`text-2xl font-black ${dirColor}`}>{confidence}%</p>
                    <div className="w-24 h-1.5 bg-gray-800 rounded-full mt-1 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-700 ${
                          dir === "BUY" ? "bg-emerald-500" : dir === "SELL" ? "bg-red-500" : "bg-gray-500"
                        }`}
                        style={{ width: `${confidence}%` }}
                      />
                    </div>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-[9px] text-gray-400 mb-0.5">BTC Price</p>
                  <p className="text-xl font-black text-white">${fmtPrice(btcPred.currentPrice)}</p>
                  <p className={`text-[10px] font-bold ${btcPred.priceChange5m >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                    {btcPred.priceChange5m >= 0 ? "▲" : "▼"} {Math.abs(btcPred.priceChange5m).toFixed(3)}% (5m)
                  </p>
                  <p className={`text-[9px] ${btcPred.priceChange1h >= 0 ? "text-emerald-400/70" : "text-red-400/70"}`}>
                    {btcPred.priceChange1h >= 0 ? "+" : ""}{btcPred.priceChange1h.toFixed(2)}% (1h)
                  </p>
                </div>
              </div>

              {/* Technical signals grid */}
              <div className="grid grid-cols-3 gap-2 mb-3">
                {/* RSI */}
                <div className="bg-black/30 rounded-lg p-2 text-center">
                  <p className="text-[8px] text-gray-500 mb-0.5">RSI(14)</p>
                  <p className={`text-sm font-bold ${
                    btcPred.rsi >= 70 ? "text-red-400" : btcPred.rsi <= 30 ? "text-emerald-400" :
                    btcPred.rsi >= 55 ? "text-emerald-300" : "text-orange-300"
                  }`}>{btcPred.rsi}</p>
                  <p className="text-[8px] text-gray-600">
                    {btcPred.rsi >= 70 ? "Overbought" : btcPred.rsi <= 30 ? "Oversold" : btcPred.rsi >= 50 ? "Bullish" : "Bearish"}
                  </p>
                </div>

                {/* MACD */}
                <div className="bg-black/30 rounded-lg p-2 text-center">
                  <p className="text-[8px] text-gray-500 mb-0.5">MACD</p>
                  <p className={`text-sm font-bold ${btcPred.macdSignal === "bullish" ? "text-emerald-400" : "text-red-400"}`}>
                    {btcPred.macdSignal === "bullish" ? "▲" : "▼"}{Math.abs(btcPred.macdHistogram).toFixed(0)}
                  </p>
                  <p className="text-[8px] text-gray-600 capitalize">{btcPred.macdSignal}</p>
                </div>

                {/* Volume */}
                <div className="bg-black/30 rounded-lg p-2 text-center">
                  <p className="text-[8px] text-gray-500 mb-0.5">Volume</p>
                  <p className={`text-sm font-bold ${
                    btcPred.volumeTrend === "rising" ? "text-emerald-400" :
                    btcPred.volumeTrend === "falling" ? "text-red-400" : "text-gray-400"
                  }`}>
                    {btcPred.volumeTrend === "rising" ? "↑" : btcPred.volumeTrend === "falling" ? "↓" : "→"}
                  </p>
                  <p className="text-[8px] text-gray-600 capitalize">{btcPred.volumeTrend}</p>
                </div>
              </div>

              {/* EMA levels */}
              <div className="flex items-center gap-2 mb-3 bg-black/20 rounded-lg px-3 py-2">
                <BarChart2 className="w-3 h-3 text-gray-500 shrink-0" />
                <div className="flex items-center gap-3 text-[10px]">
                  <span className={btcPred.currentPrice > btcPred.ema9 ? "text-emerald-400" : "text-red-400"}>
                    EMA9 <span className="font-bold">${fmtPrice(btcPred.ema9)}</span>
                  </span>
                  <span className={btcPred.currentPrice > btcPred.ema21 ? "text-emerald-400" : "text-red-400"}>
                    EMA21 <span className="font-bold">${fmtPrice(btcPred.ema21)}</span>
                  </span>
                  <span className={btcPred.currentPrice > btcPred.ema50 ? "text-emerald-400" : "text-red-400"}>
                    EMA50 <span className="font-bold">${fmtPrice(btcPred.ema50)}</span>
                  </span>
                </div>
              </div>

              {/* S/R levels */}
              <div className="flex items-center gap-3 mb-3 text-[10px]">
                <div className="flex-1 bg-emerald-900/20 border border-emerald-700/30 rounded-lg px-3 py-1.5 text-center">
                  <p className="text-[8px] text-gray-500">Support (20-bar)</p>
                  <p className="font-bold text-emerald-400">${fmtPrice(btcPred.supportLevel)}</p>
                </div>
                <div className="flex-1 bg-red-900/20 border border-red-700/30 rounded-lg px-3 py-1.5 text-center">
                  <p className="text-[8px] text-gray-500">Resistance (20-bar)</p>
                  <p className="font-bold text-red-400">${fmtPrice(btcPred.resistanceLevel)}</p>
                </div>
              </div>

              {/* Signal reasons */}
              <div className="space-y-1">
                {btcPred.reasons.map((r, i) => (
                  <div key={i} className="flex items-center gap-2 bg-black/20 rounded-lg px-2.5 py-1.5">
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dir === "BUY" ? "bg-emerald-400" : dir === "SELL" ? "bg-red-400" : "bg-gray-500"}`} />
                    <p className="text-[10px] text-gray-300">{r}</p>
                  </div>
                ))}
              </div>

              <p className="text-[9px] text-gray-600 text-center mt-2">
                Updated {timeAgo(btcPred.fetchedAt)} · {btcPred.source === "coinbase" ? "Coinbase BTC-USD" : "Binance BTCUSDT"} 5m · {btcPred.fromCache ? "cached" : "live"}
              </p>
            </>
          ) : null}
        </div>

        {/* ── Kalshi CFTC-regulated BTC Markets ───────────────────────────── */}
        {kalshiData && !kalshiData.error && kalshiData.eventTicker ? (() => {
          const nearestBracket = btcPred?.currentPrice
            ? findNearestBracket(kalshiData.brackets, btcPred.currentPrice)
            : kalshiData.nearestBracket;
          const consensus = kalshiData.consensusBracket;
          const topBrackets = kalshiData.brackets.slice(0, 5);
          return (
            <div className="bg-indigo-950/40 border border-indigo-700/30 rounded-xl p-4">
              {/* Header */}
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <BarChart2 className="w-4 h-4 text-indigo-400" />
                  <h2 className="text-sm font-bold text-white">Kalshi BTC Markets</h2>
                  <span className="text-[9px] text-violet-300 bg-violet-500/15 border border-violet-500/30 px-1.5 py-0.5 rounded">🧠 bracket = grade context</span>
                  <span className="text-[9px] text-indigo-300 bg-indigo-500/20 border border-indigo-500/30 px-1.5 py-0.5 rounded">
                    CFTC-Regulated · US-Legal
                  </span>
                </div>
                {kalshiData.msUntilClose > 0 && (
                  <span className="text-[9px] text-gray-400 flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    closes {fmtTimeUntil(kalshiData.msUntilClose)}
                  </span>
                )}
              </div>

              <p className="text-[10px] text-indigo-200/60 mb-3 leading-snug">{kalshiData.title}</p>

              {/* Liquidity warning */}
              {!kalshiData.hasActiveLiquidity && (
                <div className="bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2 mb-3">
                  <p className="text-[9px] text-amber-300/80">
                    Market opened — AMM placeholder prices only. Probabilities reflect no real trading yet.
                    Values will update as traders participate.
                  </p>
                </div>
              )}

              {/* Nearest bracket to current BTC price */}
              {nearestBracket && btcPred?.currentPrice && (
                <div className="bg-indigo-900/30 border border-indigo-600/30 rounded-lg px-3 py-2 mb-3">
                  <p className="text-[8px] text-indigo-400/70 mb-1">Bracket nearest to current BTC price (${fmtPrice(btcPred.currentPrice)})</p>
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] text-indigo-200 font-semibold">{nearestBracket.subtitle}</p>
                    <span className={`text-xs font-black ${
                      nearestBracket.yesProbability >= 50 ? "text-indigo-300" : "text-gray-400"
                    }`}>{nearestBracket.yesProbability}%</span>
                  </div>
                  {/* Mini probability bar */}
                  <div className="w-full h-1 bg-gray-800 rounded-full mt-1.5 overflow-hidden">
                    <div className="h-full bg-indigo-500 rounded-full" style={{ width: `${nearestBracket.yesProbability}%` }} />
                  </div>
                </div>
              )}

              {/* Top probability brackets */}
              {topBrackets.length > 0 && (
                <div className="space-y-1">
                  {topBrackets.map((b, i) => (
                    <div key={b.ticker} className="flex items-center gap-2 bg-black/20 rounded-lg px-2.5 py-1.5">
                      <span className="text-[8px] text-gray-600 w-4">{i + 1}</span>
                      <p className="text-[9px] text-gray-300 flex-1 truncate">{b.subtitle}</p>
                      <div className="flex items-center gap-2">
                        <div className="w-12 h-1 bg-gray-800 rounded-full overflow-hidden">
                          <div className="h-full bg-indigo-500/70 rounded-full" style={{ width: `${b.yesProbability}%` }} />
                        </div>
                        <span className={`text-[10px] font-bold w-7 text-right ${
                          b.yesProbability >= 50 ? "text-indigo-300" : "text-gray-500"
                        }`}>{b.yesProbability}%</span>
                        {b.hasLiquidity && (
                          <span className="text-[8px] text-emerald-400/60">●</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <p className="text-[9px] text-gray-600 text-center mt-2">
                {kalshiData.hasActiveLiquidity
                  ? `Vol: ${kalshiData.totalVolume.toLocaleString()} contracts`
                  : "No trading volume yet"
                } · {timeAgo(kalshiData.fetchedAt)} · {kalshiData.fromCache ? "cached" : "live"}
              </p>
            </div>
          );
        })() : kalshiData?.error ? (
          <div className="bg-gray-900/40 border border-gray-800/60 rounded-xl px-4 py-3">
            <p className="text-[10px] text-gray-500 text-center">Kalshi unavailable: {kalshiData.error}</p>
          </div>
        ) : null}

        {/* ── Kalshi account (credentials only) ─────────────────────────────
            The Kalshi engine surface (stats, value picks, strategy win
            rates, engine controls, config, open trades) used to be
            duplicated here AND on the Kalshi Command Center. /kalshi is
            the single canonical home now — this section keeps ONLY the
            credential management (which exists nowhere else) + the link. */}
        <div id="kalshi" className="scroll-mt-20 bg-indigo-950/50 border border-indigo-800/40 rounded-xl p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 flex-wrap">
              <Shield className="w-4 h-4 text-indigo-400" />
              <h2 className="text-sm font-bold text-white">Kalshi Account</h2>
              <span className="text-[9px] text-indigo-300 bg-indigo-500/20 border border-indigo-500/30 px-1.5 py-0.5 rounded">CFTC · US-Legal</span>
            </div>
            <Link href="/kalshi" className="shrink-0 text-[10px] font-bold text-indigo-300 bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-500/30 px-2.5 py-1.5 rounded-lg">
              Open Kalshi Command Center →
            </Link>
          </div>
          <p className="text-[10px] text-gray-400 mb-3">Engine status, strategy win rates, value picks, stock-perp shadow + live, weather and sports lanes all live on the Kalshi Command Center. This section is only for connecting the account itself.</p>
          {/* Credential setup */}
          {!kalshiAccount?.connected ? (
            <div>
              {kalshiAccount?.error && !showKalshiSetup ? (
                // Credentials ARE saved but the check failed — a network blip,
                // rate limit, or Kalshi outage looks identical at the API layer
                // to bad credentials. Previously this collapsed into the same
                // "Connect Kalshi Account" onboarding screen as never-having-
                // connected at all, discarding the real error and making a
                // fully-connected user think their account was disconnected.
                // Show the actual error with a retry instead of implying they
                // need to re-enter keys.
                <div className="bg-amber-950/30 border border-amber-700/40 rounded-xl p-3 space-y-2">
                  <p className="text-[10px] font-bold text-amber-300 flex items-center gap-1.5">
                    <KeyRound className="w-3 h-3" /> Kalshi check failed — account may still be connected
                  </p>
                  <p className="text-[9px] text-amber-400/80 leading-relaxed break-words">{kalshiAccount.error}</p>
                  <div className="flex gap-2">
                    <button onClick={() => refetchKalshiAccount()} className="flex-1 bg-amber-600/30 hover:bg-amber-600/50 border border-amber-500/40 text-amber-200 text-xs font-bold rounded-lg py-2">
                      Retry check
                    </button>
                    <button onClick={() => setShowKalshiSetup(true)} className="text-xs text-gray-500 px-3">Re-enter key instead</button>
                  </div>
                </div>
              ) : !showKalshiSetup ? (
                <button
                  onClick={() => setShowKalshiSetup(true)}
                  className="w-full flex items-center gap-2 bg-indigo-600/20 hover:bg-indigo-600/30 border border-dashed border-indigo-600/40 text-indigo-300 text-xs rounded-xl px-4 py-3"
                >
                  <KeyRound className="w-4 h-4 shrink-0" />
                  <div className="text-left">
                    <p className="font-bold">Connect Kalshi Account</p>
                    <p className="text-[9px] text-indigo-400/70">Required for live trading — CFTC-regulated, US-legal</p>
                  </div>
                </button>
              ) : (
                <div className="space-y-2 bg-black/20 rounded-xl p-3">
                  {/* Kalshi discontinued email/password API login — API Key is the only supported method */}
                  <p className="text-[10px] font-bold text-indigo-300 flex items-center gap-1.5">
                    <KeyRound className="w-3 h-3" /> Connect with Kalshi API Key
                  </p>
                  <div className="bg-indigo-950/40 border border-indigo-800/40 rounded-lg px-3 py-2 text-[9px] text-indigo-300/80 leading-relaxed space-y-1">
                    <p>Kalshi only supports API-key access (works with Google sign-in too). One-time setup:</p>
                    <ol className="list-decimal list-inside space-y-0.5 text-indigo-300/70">
                      <li>Open{" "}
                        <a href="https://kalshi.com/account/api" target="_blank" rel="noopener noreferrer" className="text-indigo-400 underline font-bold">kalshi.com/account/api</a>
                        {" "}and sign in (Google is fine)
                      </li>
                      <li>Click <span className="text-indigo-200 font-semibold">Create API Key</span> — Kalshi shows a <span className="text-indigo-200 font-semibold">Key ID</span> and downloads a <span className="text-indigo-200 font-semibold">private key</span> file</li>
                      <li>Paste both below (open the .key/.pem file in any text editor for the private key)</li>
                    </ol>
                  </div>
                  <input
                    type="text"
                    placeholder="Key ID (UUID from Kalshi dashboard)"
                    value={kalshiKeyId}
                    onChange={e => setKalshiKeyId(e.target.value)}
                    className="w-full bg-gray-900 border border-gray-700 rounded-lg text-xs text-white px-3 py-2 focus:outline-none focus:border-indigo-500 font-mono"
                  />
                  <textarea
                    placeholder={"-----BEGIN RSA PRIVATE KEY-----\n...\n-----END RSA PRIVATE KEY-----"}
                    value={kalshiPrivateKey}
                    onChange={e => setKalshiPrivateKey(e.target.value)}
                    rows={4}
                    className="w-full bg-gray-900 border border-gray-700 rounded-lg text-[10px] text-white px-3 py-2 focus:outline-none focus:border-indigo-500 font-mono resize-none"
                  />
                  <div className="flex gap-2">
                    <button
                      onClick={() => saveKalshiApiKeyMutation.mutate({ keyId: kalshiKeyId, privateKeyPem: kalshiPrivateKey })}
                      disabled={saveKalshiApiKeyMutation.isPending || !kalshiKeyId || !kalshiPrivateKey}
                      className="flex-1 bg-indigo-600/40 hover:bg-indigo-600/60 border border-indigo-500/40 text-indigo-300 text-xs font-bold rounded-lg py-2 disabled:opacity-50"
                    >
                      {saveKalshiApiKeyMutation.isPending ? "Verifying…" : "Connect with API Key"}
                    </button>
                    <button onClick={() => { setShowKalshiSetup(false); setKalshiKeyId(""); setKalshiPrivateKey(""); }} className="text-xs text-gray-500 px-3">Cancel</button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {/* Account summary */}
              <div className="flex items-center justify-between bg-indigo-900/20 border border-indigo-700/30 rounded-xl px-3 py-2">
                <div>
                  <p className="text-[9px] text-indigo-400/70">Kalshi Account</p>
                  <p className="text-xs font-bold text-indigo-200">{kalshiAccount.memberId ?? "Connected"}</p>
                </div>
                <div className="text-right">
                  <p className="text-[9px] text-gray-500">Balance</p>
                  <p className="text-xs font-bold text-white">{kalshiAccount.balance != null ? `$${(kalshiAccount.balance / 100).toFixed(2)}` : "—"}</p>
                </div>
                <button onClick={() => disconnectKalshiMutation.mutate()} className="text-[9px] text-red-400/70 hover:text-red-400 ml-2">Disconnect</button>
              </div>
              {(kalshiAccount as any)?.balanceNote && (
                <p className="text-[10px] font-medium text-amber-300 bg-amber-500/10 border border-amber-500/25 rounded-lg px-3 py-2">
                  ⚠️ {(kalshiAccount as any).balanceNote}
                </p>
              )}
            </div>
          )}
        </div>


        {/* ── Polymarket near-term markets (supplemental, collapsible) ──────── */}
        <div className="bg-gray-900/40 border border-gray-800/60 rounded-xl overflow-hidden">
          <button
            onClick={() => setShowPolymarkets(v => !v)}
            className="w-full flex items-center justify-between px-4 py-3 hover:bg-gray-800/30 transition-colors"
          >
            <div className="flex items-center gap-2">
              <Info className="w-4 h-4 text-gray-500" />
              <span className="text-xs font-bold text-gray-400">Polymarket BTC Markets (supplemental)</span>
              <span className="text-[9px] text-violet-300 bg-violet-500/15 border border-violet-500/30 px-1.5 py-0.5 rounded">🧠 sentiment graded</span>
              <span className="text-[9px] text-amber-400/80 bg-amber-500/10 border border-amber-500/20 px-1.5 py-0.5 rounded">Not US-accessible</span>
            </div>
            {showPolymarkets ? <ChevronUp className="w-4 h-4 text-gray-500" /> : <ChevronDown className="w-4 h-4 text-gray-500" />}
          </button>

          {showPolymarkets && (
            <div className="px-4 pb-4 space-y-2">
              <p className="text-[9px] text-gray-500 pb-1">
                Near-term BTC price markets (≤30 days). Polymarket is not available to US residents.
                Sentiment is shadow-graded against the 1-hour BTC move — the brain learns whether to trust it.
              </p>
              {!polyData || polyData.markets.length === 0 ? (
                <p className="text-[10px] text-gray-600 text-center py-3">
                  {polyData?.error ? "Polymarket unavailable" : "No near-term BTC markets found"}
                </p>
              ) : (
                polyData.markets.slice(0, 5).map((m, i) => (
                  <div key={m.id || i} className="bg-black/30 border border-gray-800/60 rounded-lg p-3">
                    <p className="text-[10px] text-gray-300 mb-2 leading-snug">{m.question}</p>
                    <div className="flex items-center gap-3">
                      <span className={`text-[10px] font-bold ${m.yesProbability >= 60 ? "text-emerald-400" : m.yesProbability <= 40 ? "text-red-400" : "text-gray-300"}`}>
                        YES {m.yesProbability}%
                      </span>
                      <span className="text-[10px] text-gray-500">·</span>
                      <span className="text-[10px] text-gray-400">NO {m.noProbability}%</span>
                      <span className="text-[10px] text-gray-500">·</span>
                      <span className={`text-[9px] ${m.direction === "bullish" ? "text-emerald-500" : "text-red-500"}`}>
                        {m.direction === "bullish" ? "↑ bull" : "↓ bear"}
                      </span>
                      {m.msUntilEnd != null && (
                        <>
                          <span className="text-[10px] text-gray-500">·</span>
                          <span className="text-[9px] text-gray-500 flex items-center gap-0.5">
                            <Clock className="w-2.5 h-2.5" />{fmtTimeUntil(m.msUntilEnd)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>

        {/* ── Sports Prediction Engine ──────────────────────────────────────── */}
        <div className="rounded-xl overflow-hidden" style={{ background: "rgba(168,85,247,0.07)", border: "1.5px solid rgba(168,85,247,0.3)" }}>
          <button
            className="w-full flex items-center justify-between px-4 py-3"
            onClick={() => setShowSports(v => !v)}
          >
            <div className="flex items-center gap-2">
              <span className="text-base">🏆</span>
              <div className="text-left">
                <h2 className="text-sm font-bold text-purple-300">Sports Prediction Agent</h2>
                <p className="text-[10px] text-gray-500">ELO · Kelly · Injury · Form · News · Polymarket Edge</p>
              </div>
              {sportsPredictions && sportsPredictions.length > 0 && (
                <span className="ml-2 text-[9px] bg-purple-500/20 text-purple-300 border border-purple-500/30 px-1.5 py-0.5 rounded-full">
                  {sportsPredictions.filter((g: any) => (g.edgePct ?? 0) >= 3).length} edge picks
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={e => { e.stopPropagation(); refreshSportsMutation.mutate(); }}
                disabled={refreshSportsMutation.isPending || sportsLoading}
                className="p-1 rounded hover:bg-purple-500/20 transition-colors disabled:opacity-40"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-purple-400 ${refreshSportsMutation.isPending || sportsLoading ? "animate-spin" : ""}`} />
              </button>
              {showSports ? <ChevronUp className="w-4 h-4 text-gray-500" /> : <ChevronDown className="w-4 h-4 text-gray-500" />}
            </div>
          </button>

          {showSports && (
            <div className="px-4 pb-4 space-y-3">
              {/* Sport filter tabs */}
              <div className="flex gap-1.5 flex-wrap">
                {(["all","nba","nfl","mlb","nhl"] as const).map(s => (
                  <button key={s} onClick={() => setSportFilter(s)}
                    className={`text-[10px] font-bold px-2.5 py-1 rounded-full border transition-colors ${
                      sportFilter === s
                        ? "bg-purple-500/30 border-purple-500/60 text-purple-200"
                        : "bg-gray-800/60 border-gray-700 text-gray-500 hover:text-gray-300"
                    }`}>
                    {s === "all" ? "All Sports" : s.toUpperCase()}
                  </button>
                ))}
              </div>

              {/* Legend */}
              <div className="flex items-center gap-3 text-[9px] text-gray-500 flex-wrap">
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-emerald-500" />Edge ≥ 3% — bet YES</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-red-500" />Edge ≤ -3% — bet NO</span>
                <span className="flex items-center gap-1"><span className="w-2 h-2 rounded-full bg-gray-600" />No edge / no market</span>
              </div>

              {/* ── Auto-Trade Engine Controls ─────────────────────────────── */}
              <div className="rounded-xl p-3 space-y-2" style={{ background: "rgba(0,0,0,0.3)", border: "1px solid rgba(168,85,247,0.25)" }}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className={`w-2 h-2 rounded-full ${sportsEngine?.isRunning ? "bg-emerald-400 animate-pulse" : "bg-gray-600"}`} />
                    <span className="text-[11px] font-bold text-gray-300">
                      Auto-Trade Engine — {sportsEngine?.isRunning ? (sportsEngine?.config?.paperMode ? "PAPER" : "LIVE") : "STOPPED"}
                    </span>
                    {sportsEngine?.isRunning && (
                      <span className={`text-[9px] px-1.5 py-0.5 rounded-full ${sportsEngine?.config?.paperMode ? "bg-amber-500/20 text-amber-300" : "bg-emerald-500/20 text-emerald-300"}`}>
                        {sportsEngine?.config?.paperMode ? "Paper" : "Live"}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button onClick={() => setShowSportsConfig(v => !v)} className="text-[9px] text-gray-500 hover:text-gray-300 border border-gray-700 rounded px-1.5 py-0.5">
                      <Settings className="w-2.5 h-2.5 inline mr-0.5" />Config
                    </button>
                    {sportsEngine?.isRunning ? (
                      <button onClick={() => stopSportsEngineMutation.mutate()} disabled={stopSportsEngineMutation.isPending}
                        className="text-[10px] bg-red-500/20 border border-red-500/40 text-red-300 px-2 py-1 rounded-lg font-bold disabled:opacity-50">
                        <Square className="w-2.5 h-2.5 inline mr-0.5" />Stop
                      </button>
                    ) : (
                      <button onClick={() => startSportsEngineMutation.mutate()} disabled={startSportsEngineMutation.isPending}
                        className="text-[10px] bg-purple-500/20 border border-purple-500/40 text-purple-300 px-2 py-1 rounded-lg font-bold disabled:opacity-50">
                        <Play className="w-2.5 h-2.5 inline mr-0.5" />Start
                      </button>
                    )}
                    <button onClick={() => scanSportsMutation.mutate()} disabled={scanSportsMutation.isPending}
                      className="text-[10px] bg-gray-700/50 border border-gray-600 text-gray-300 px-2 py-1 rounded-lg disabled:opacity-50">
                      {scanSportsMutation.isPending ? <RefreshCw className="w-2.5 h-2.5 inline animate-spin" /> : "Scan Now"}
                    </button>
                  </div>
                </div>

                {sportsEngine?.shadowNote && (
                  <p className="text-[10px] text-purple-200/80 bg-purple-500/10 border border-purple-500/25 rounded-lg px-3 py-2">
                    🧠 {sportsEngine.shadowNote}
                    {sportsEngine.shadowLearning ? ` Shadow record: ${sportsEngine.shadowLearning.resolved} resolved, ${sportsEngine.shadowLearning.winRate == null ? "—" : Math.round(sportsEngine.shadowLearning.winRate * 100) + "% wins"}, ${sportsEngine.shadowLearning.avgR == null ? "—" : (sportsEngine.shadowLearning.avgR >= 0 ? "+" : "") + sportsEngine.shadowLearning.avgR.toFixed(2) + "R avg"}.` : " No shadow picks resolved yet."}
                  </p>
                )}
                {/* Config values summary */}
                {sportsEngine?.config && !showSportsConfig && (
                  <div className="flex gap-3 text-[9px] text-gray-500">
                    <span>Edge ≥ {sportsEngine.config.minEdgePct}%</span>
                    <span>·</span>
                    <span>Conf: {sportsEngine.config.minConfidence}</span>
                    <span>·</span>
                    <span>${sportsEngine.config.stakePerGame}/game</span>
                    <span>·</span>
                    <span>Max {sportsEngine.config.maxOpenTrades} open</span>
                    <span>·</span>
                    <span>Every {sportsEngine.config.cooldownMinutes}m</span>
                  </div>
                )}

                {/* Config panel */}
                {showSportsConfig && (
                  <div className="space-y-2 pt-1 border-t border-gray-800">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="text-[9px] text-gray-500">Min Edge %</label>
                        <input value={sportsMinEdge} onChange={e => setSportsMinEdge(e.target.value)}
                          placeholder={String(sportsEngine?.config?.minEdgePct ?? 4)}
                          className="w-full mt-0.5 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-[11px] text-white" />
                      </div>
                      <div>
                        <label className="text-[9px] text-gray-500">Stake / Game ($)</label>
                        <input value={sportsStake} onChange={e => setSportsStake(e.target.value)}
                          placeholder={String(sportsEngine?.config?.stakePerGame ?? 10)}
                          className="w-full mt-0.5 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-[11px] text-white" />
                      </div>
                      <div>
                        <label className="text-[9px] text-gray-500">Max Open Positions</label>
                        <input value={sportsMaxPos} onChange={e => setSportsMaxPos(e.target.value)}
                          placeholder={String(sportsEngine?.config?.maxOpenTrades ?? 5)}
                          className="w-full mt-0.5 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-[11px] text-white" />
                      </div>
                      <div>
                        <label className="text-[9px] text-gray-500">Min Confidence</label>
                        <select value={sportsMinConf} onChange={e => setSportsMinConf(e.target.value as any)}
                          className="w-full mt-0.5 bg-gray-800 border border-gray-700 rounded px-2 py-1 text-[11px] text-white">
                          <option value="high">High only</option>
                          <option value="medium">Medium + High</option>
                        </select>
                      </div>
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <label className="text-[9px] text-gray-400 flex items-center gap-1.5">
                        <input type="checkbox" checked={sportsEngine?.config?.paperMode ?? true}
                          onChange={e => saveSportsConfigMutation.mutate({ paperMode: e.target.checked })}
                          className="w-3 h-3 accent-purple-500" />
                        Paper mode (simulate only)
                      </label>
                      <button onClick={() => saveSportsConfigMutation.mutate({
                        minEdgePct: sportsMinEdge ? parseFloat(sportsMinEdge) : undefined,
                        stakePerGame: sportsStake ? parseFloat(sportsStake) : undefined,
                        maxOpenTrades: sportsMaxPos ? parseInt(sportsMaxPos) : undefined,
                        minConfidence: sportsMinConf,
                      })} disabled={saveSportsConfigMutation.isPending}
                        className="text-[10px] bg-purple-600/30 border border-purple-500/40 text-purple-200 px-3 py-1 rounded-lg font-bold disabled:opacity-50">
                        Save
                      </button>
                    </div>
                  </div>
                )}

                {/* Last scan result */}
                {sportsEngine?.lastScanResult && (
                  <p className="text-[9px] text-gray-500 border-t border-gray-800 pt-1.5">
                    Last: {sportsEngine.lastScanResult}
                  </p>
                )}

                {/* P&L summary */}
                {(sportsEngine?.openTrades?.length > 0 || sportsEngine?.totalRealizedPnl !== 0) && (
                  <div className="flex gap-4 pt-1 border-t border-gray-800">
                    <div>
                      <div className="text-[9px] text-gray-500">Unrealized P&L</div>
                      <div className={`text-[12px] font-bold ${(sportsEngine?.totalUnrealizedPnl ?? 0) >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                        {(sportsEngine?.totalUnrealizedPnl ?? 0) >= 0 ? "+" : ""}${(sportsEngine?.totalUnrealizedPnl ?? 0).toFixed(2)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[9px] text-gray-500">Realized P&L</div>
                      <div className={`text-[12px] font-bold ${(sportsEngine?.totalRealizedPnl ?? 0) >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                        {(sportsEngine?.totalRealizedPnl ?? 0) >= 0 ? "+" : ""}${(sportsEngine?.totalRealizedPnl ?? 0).toFixed(2)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[9px] text-gray-500">Open</div>
                      <div className="text-[12px] font-bold text-purple-300">{sportsEngine?.openTrades?.length ?? 0}</div>
                    </div>
                  </div>
                )}

                {/* Open positions */}
                {sportsEngine?.openTrades?.length > 0 && (
                  <div className="space-y-1.5 pt-1 border-t border-gray-800">
                    <div className="text-[9px] font-bold text-gray-500 uppercase tracking-wider">Open Positions</div>
                    {sportsEngine.openTrades.map((t: any) => (
                      <div key={t.id} className="flex items-center justify-between bg-black/30 rounded-lg px-2.5 py-2">
                        <div className="flex-1 min-w-0">
                          <div className="text-[10px] font-bold text-white truncate">{t.predictedTeam} wins</div>
                          <div className="text-[9px] text-gray-500">{t.sport.toUpperCase()} · {t.side.toUpperCase()} · ${t.stake} stake · Edge {t.entryEdgePct.toFixed(1)}%</div>
                        </div>
                        <div className="flex items-center gap-2 ml-2">
                          <div className={`text-[11px] font-bold ${t.unrealizedPnl >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                            {t.unrealizedPnl >= 0 ? "+" : ""}${t.unrealizedPnl.toFixed(2)}
                          </div>
                          <button onClick={() => closeSportsTradeMutation.mutate(t.id)}
                            className="text-[9px] text-red-400 border border-red-500/30 rounded px-1.5 py-0.5 hover:bg-red-500/10">
                            Close
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Game cards */}
              {sportsLoading && !sportsPredictions ? (
                <div className="text-center py-8 text-gray-500 text-[11px]">
                  <div className="animate-spin w-5 h-5 border-2 border-purple-500 border-t-transparent rounded-full mx-auto mb-2" />
                  Gathering player stats, injuries, ELO ratings, and Polymarket markets…
                </div>
              ) : !sportsPredictions || sportsPredictions.length === 0 ? (
                <div className="text-center py-6 text-gray-600 text-[11px]">
                  No upcoming games found. Hit ↻ to refresh.
                </div>
              ) : (
                sportsPredictions
                  .filter((g: any) => sportFilter === "all" || g.sport === sportFilter)
                  .sort((a: any, b: any) => Math.abs(b.edgePct ?? 0) - Math.abs(a.edgePct ?? 0))
                  .map((game: any) => {
                    const edge = game.edgePct ?? 0;
                    const kelly = game.kellySizePct ?? 0;
                    const hasMarket = !!game.polymarketMarketId;
                    const edgeColor = edge >= 3 ? "#10b981" : edge <= -3 ? "#ef4444" : "#6b7280";
                    const edgeBg = edge >= 3 ? "rgba(16,185,129,0.1)" : edge <= -3 ? "rgba(239,68,68,0.1)" : "rgba(0,0,0,0.2)";
                    const edgeBorder = edge >= 3 ? "rgba(16,185,129,0.3)" : edge <= -3 ? "rgba(239,68,68,0.3)" : "rgba(55,65,81,0.5)";
                    const sportEmoji: Record<string, string> = { nba:"🏀", nfl:"🏈", mlb:"⚾", nhl:"🏒" };

                    return (
                      <div key={game.gameId} className="rounded-xl p-3 space-y-2.5" style={{ background: edgeBg, border: `1.5px solid ${edgeBorder}` }}>
                        {/* Header row */}
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-1.5">
                            <span className="text-sm">{sportEmoji[game.sport] ?? "🏆"}</span>
                            <span className="text-[9px] font-bold text-gray-500 uppercase tracking-wider">{game.sport}</span>
                            <span className={`text-[9px] px-1 py-0.5 rounded ${
                              game.confidence === "high" ? "bg-emerald-500/20 text-emerald-400" :
                              game.confidence === "medium" ? "bg-amber-500/20 text-amber-400" :
                              "bg-gray-700 text-gray-500"
                            }`}>{game.confidence} confidence</span>
                          </div>
                          <span className="text-[9px] text-gray-600">
                            {game.gameTime ? new Date(game.gameTime).toLocaleString("en-US", { weekday:"short", month:"short", day:"numeric", hour:"numeric", minute:"2-digit" }) : "TBD"}
                          </span>
                        </div>

                        {/* Teams + probabilities */}
                        <div className="flex items-center gap-2">
                          <div className="flex-1 text-center">
                            <div className="text-[11px] font-bold text-white">{game.awayTeam}</div>
                            {game.awayRecord && <div className="text-[9px] text-gray-500">{game.awayRecord}</div>}
                            <div className="text-lg font-black mt-0.5" style={{ color: game.modelProbAway >= 50 ? "#10b981" : "#9ca3af" }}>
                              {game.modelProbAway}%
                            </div>
                          </div>
                          <div className="text-xs font-black text-gray-600">@</div>
                          <div className="flex-1 text-center">
                            <div className="text-[11px] font-bold text-white">{game.homeTeam}</div>
                            {game.homeRecord && <div className="text-[9px] text-gray-500">{game.homeRecord}</div>}
                            <div className="text-lg font-black mt-0.5" style={{ color: game.modelProbHome >= 50 ? "#10b981" : "#9ca3af" }}>
                              {game.modelProbHome}%
                            </div>
                          </div>
                        </div>

                        {/* Probability bar */}
                        <div className="h-1.5 rounded-full bg-gray-800 overflow-hidden">
                          <div className="h-full rounded-full" style={{
                            width: `${game.modelProbHome}%`,
                            background: "linear-gradient(90deg, #10b981, #6ee7b7)"
                          }} />
                        </div>

                        {/* Market + edge row */}
                        {hasMarket && (
                          <div className="flex items-center justify-between bg-black/30 rounded-lg px-2.5 py-2">
                            <div>
                              <div className="text-[9px] text-gray-500 mb-0.5">Polymarket Price (Home YES)</div>
                              <div className="text-[11px] font-bold text-white">{game.polymarketHomePrice?.toFixed(1)}%</div>
                            </div>
                            <div className="text-center">
                              <div className="text-[9px] text-gray-500 mb-0.5">Edge</div>
                              <div className="text-[13px] font-black" style={{ color: edgeColor }}>
                                {edge >= 0 ? "+" : ""}{edge.toFixed(1)}%
                              </div>
                            </div>
                            <div className="text-center">
                              <div className="text-[9px] text-gray-500 mb-0.5">Kelly Size</div>
                              <div className="text-[11px] font-bold text-purple-300">{kelly.toFixed(1)}%</div>
                            </div>
                            {game.polymarketUrl && (
                              <a href={game.polymarketUrl} target="_blank" rel="noopener noreferrer"
                                className="text-[9px] bg-purple-500/20 border border-purple-500/40 text-purple-300 px-2 py-1 rounded-lg flex items-center gap-1 hover:bg-purple-500/30 transition-colors">
                                Trade <ExternalLink className="w-2.5 h-2.5" />
                              </a>
                            )}
                          </div>
                        )}
                        {!hasMarket && (
                          <div className="text-[9px] text-gray-600 text-center py-1">No Polymarket market found for this game</div>
                        )}

                        {/* AI reasoning */}
                        {game.reasons && game.reasons.length > 0 && (
                          <div className="space-y-0.5">
                            {game.reasons.slice(0, 4).map((r: string, i: number) => (
                              <div key={i} className="text-[9px] text-gray-400 flex items-start gap-1">
                                <span className="text-purple-500 mt-0.5 flex-shrink-0">•</span>
                                <span>{r}</span>
                              </div>
                            ))}
                          </div>
                        )}

                        {/* Injuries */}
                        {((game.homeInjuries?.length > 0) || (game.awayInjuries?.length > 0)) && (
                          <div className="flex gap-3 text-[9px]">
                            {game.awayInjuries?.length > 0 && (
                              <div className="flex-1">
                                <span className="text-amber-400 font-bold">{game.awayTeam} OUT: </span>
                                <span className="text-gray-400">{game.awayInjuries.slice(0,3).join(", ")}</span>
                              </div>
                            )}
                            {game.homeInjuries?.length > 0 && (
                              <div className="flex-1">
                                <span className="text-amber-400 font-bold">{game.homeTeam} OUT: </span>
                                <span className="text-gray-400">{game.homeInjuries.slice(0,3).join(", ")}</span>
                              </div>
                            )}
                          </div>
                        )}

                        {/* News headlines */}
                        {game.newsHeadlines?.length > 0 && (
                          <div className="text-[9px] text-gray-500 italic border-t border-gray-800 pt-1.5">
                            📰 {game.newsHeadlines[0]}
                          </div>
                        )}
                      </div>
                    );
                  })
              )}

              <p className="text-[9px] text-gray-600 text-center pt-1">
                AI model: ELO (40%) · Win % (25%) · Rest (10%) · Injuries (15%) · H2H (10%) · Kelly position sizing · Not financial advice
              </p>
            </div>
          )}
        </div>

      </div>
    </div>
  );
}
