import { Link, useLocation } from 'wouter';
import {
  Home, TrendingUp, Zap, Users, Grid3X3, ChevronLeft, LogOut, Flame,
  Settings, History, CreditCard, Award, Newspaper, Clock,
  Briefcase, HelpCircle, BookOpen, GraduationCap, Lightbulb,
  Coins, Webhook, Wallet, DollarSign, Globe, Search, BarChart3,
  LineChart, Scan, Brain, Radio, Rocket, Heart, X,
  FlaskConical, Shield, BarChart2, Lock, Building2, Shirt, MapPin, TrendingDown,
  PowerOff, AlertTriangle, Video, Layers, Cable, Code2, Activity, Trophy,
  Gauge,
} from 'lucide-react';
import { useAgentCenterAccess } from '@/components/agent-center-hooks';
import { useState, useRef, useCallback, useEffect } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { apiRequest } from '@/lib/queryClient';
import { useAuth } from '@/hooks/use-auth';
import { TradePerformanceCompact } from '@/components/trade-performance-card';
import { AiGasMeterCompact } from '@/components/ai/ai-gas-meter';

/* ─── Nav item definitions ────────────────────────── */
const tradingItems = [
  { name: 'Player HUD',       path: '/vault',             icon: Rocket,     color: '#f5c451' },
  { name: 'ORB Breakout',     path: '/orb-breakout',      icon: Radio,      color: '#22c55e' },
  { name: 'Prop Firm',        path: '/prop-firm-challenge', icon: Shield,   color: '#7c3aed' },
  { name: 'Weekly Strategy',  path: '/weekly-strategy',   icon: TrendingUp, color: '#ef4444' },
  { name: 'Multi-TF EA',      path: '/multi-timeframe',   icon: Clock,      color: '#f59e0b' },
  { name: 'My EAs',           path: '/my-eas',            icon: Briefcase,  color: '#f59e0b' },
  { name: 'Marketplace',      path: '/ea-marketplace',    icon: Zap,        color: '#ef4444' },
  { name: 'Historical',       path: '/historical',        icon: History,    color: '#8b5cf6' },
  { name: 'What If',          path: '/what-if',           icon: Lightbulb,  color: '#06b6d4' },
  { name: 'MT5 Charts',       path: '/mt5-chart-data',    icon: BarChart3,  color: '#06b6d4' },
  { name: 'Futures Engine',   path: '/futures-engine',       icon: Cable,    color: '#f97316' },
  { name: 'Futures EA Gen',   path: '/futures-ea-generator', icon: Code2,    color: '#f97316' },
];

const aiToolItems = [
  { name: 'Abba AI',     path: '/abba',                       icon: Brain,        color: '#a855f7' },
  { name: 'SOL Scanner', path: '/solana-scanner',             icon: Scan,         color: '#06b6d4' },
  { name: 'Kalshi P&L',  path: '/polymarket-engine#kalshi', icon: DollarSign, color: '#6366f1' },
  { name: 'Tokenomics',  path: '/vedd-tokenomics',            icon: Coins,        color: '#f59e0b' },
  { name: 'Analysis',    path: '/analysis',                   icon: LineChart,    color: '#ef4444' },
  { name: 'AI Models',   path: '/ai-trading-models',          icon: Brain,        color: '#8b5cf6' },
  { name: 'Brain Market',path: '/brain-marketplace',          icon: Brain,        color: '#a855f7' },
  { name: 'Paper Trades',path: '/paper-trades',               icon: BookOpen,     color: '#34d399' },
  { name: 'Webhooks',    path: '/webhooks',                   icon: Webhook,      color: '#3b82f6' },
  { name: 'Live Monitor',path: '/live-monitor',               icon: Radio,        color: '#22c55e' },
];

const communityItems = [
  { name: 'Activity Hub', path: '/activity',                              icon: Flame,       color: '#ef4444' },
  { name: 'Community',    path: '/community',                             icon: Users,       color: '#8b5cf6' },
  { name: 'Vault Home',   path: '/vault-home',                            icon: Trophy,      color: '#dc2626' },
  { name: 'Trader Feed',  path: '/trader-feed',                           icon: TrendingUp,  color: '#dc2626' },
  { name: 'Cams Center',  path: '/cams-center',                           icon: Video,       color: '#dc2626' },
  { name: 'Free to Pro',  path: '/ambassador/free-path',                  icon: Rocket,      color: '#22c55e' },
  { name: "Today's Posts", path: '/ambassador/agent',                     icon: Rocket,      color: '#22c55e' },
  { name: 'Training',     path: '/ambassador-training',                   icon: GraduationCap, color: '#f59e0b' },
  { name: 'Recruit',      path: '/ambassador/recruitment',                icon: Users,       color: '#ef4444' },
  { name: 'Lead Page',    path: '/ambassador/recruitment?tab=leadpages',  icon: Globe,       color: '#3b82f6' },
  { name: 'Soc Scanner',  path: '/ambassador/recruitment?tab=social',     icon: Search,      color: '#ec4899' },
  { name: 'Host Dash',    path: '/host-dashboard',                        icon: Award,       color: '#f59e0b' },
  { name: 'Event Kit',    path: '/event-kit',                             icon: BookOpen,    color: '#e0912a' },
  { name: 'Blog',         path: '/blog',                                  icon: Newspaper,   color: '#22c55e' },
  { name: 'Devotional',   path: '/devotional',                            icon: Heart,       color: '#ef4444' },
  { name: 'Content Studio', path: '/ambassador/content-studio',           icon: Zap,         color: '#a855f7' },
  { name: 'AI Video',       path: '/ambassador/content-studio?view=ai-video', icon: Video,   color: '#c084fc' },
  { name: 'Slides',         path: '/ambassador/content-studio?view=slide-carousel', icon: Layers, color: '#38bdf8' },
  { name: 'Amb. Portal',  path: 'https://veddbuild-portal.onrender.com/ambassadors', icon: DollarSign, color: '#18C87A' },
];

const wearItems = [
  { name: 'VEDD Clothing', path: '/vedd-clothing',   icon: Shirt,    color: '#f59e0b' },
  { name: 'Earn Events',   path: '/activity',         icon: Flame,    color: '#ef4444' },
  { name: 'My Location',   path: '/vedd-clothing',    icon: MapPin,   color: '#22c55e' },
];

const ecosystemItems = [
  { name: 'Ecosystem Hub',   path: '/vedd-ecosystem',    icon: Building2,    color: '#6366f1' },
  { name: 'Workforce Acad.', path: '/workforce-academy', icon: GraduationCap, color: '#06b6d4' },
  { name: 'Community Impact',path: '/community-impact',  icon: Users,        color: '#22c55e' },
  { name: 'Impact Dashboard',path: '/impact-dashboard',  icon: BarChart2,    color: '#f59e0b' },
  { name: 'AI Governance',   path: '/ai-governance',     icon: Shield,       color: '#ef4444' },
  { name: 'Innovation Lab',  path: '/innovation-lab',    icon: FlaskConical, color: '#a855f7' },
  { name: 'Compliance',      path: '/compliance',        icon: Lock,         color: '#06b6d4' },
  { name: 'Admin Portal',    path: 'https://veddbuild-portal.onrender.com/admin', icon: Settings, color: '#7C6FE0' },
];

const financeItems = [
  { name: 'Micro Growth',   path: '/micro-growth',       icon: TrendingUp, color: '#10b981' },
  { name: 'Investments',    path: '/token-investments',  icon: Coins,      color: '#f59e0b' },
  { name: 'VEDD Wallet',    path: '/vedd-wallet',        icon: Wallet,     color: '#8b5cf6' },
  { name: 'Referral Hub',   path: '/referral',           icon: DollarSign, color: '#22c55e' },
  { name: 'Grants',         path: '/grants',             icon: DollarSign, color: '#22c55e' },
  { name: 'Credit Builder', path: '/credit-builder',     icon: Award,      color: '#06b6d4' },
  { name: 'Achievements',   path: '/achievements',       icon: Award,      color: '#f59e0b' },
  { name: 'Pricing',        path: '/subscription',       icon: CreditCard, color: '#ef4444' },
];

/* ─── Tile button ─────────────────────────────────── */
function NavTile({
  name,
  path,
  icon: Icon,
  color,
  isActive,
  onClose,
}: {
  name: string;
  path: string;
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  color: string;
  isActive: boolean;
  onClose: () => void;
}) {
  const inner = (
    <button
      onClick={onClose}
      className="nav-tile-btn flex flex-col items-center gap-1.5 w-full py-2.5 px-1.5 rounded-2xl transition-all active:scale-[0.88] duration-100"
      style={{
        background: isActive ? `${color}1a` : 'rgba(255,255,255,0.035)',
        border: `1.5px solid ${isActive ? color + '55' : 'rgba(255,255,255,0.07)'}`,
        minHeight: 72,
      }}
    >
      <span
        className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0 transition-transform"
        style={{
          background: `${color}20`,
          boxShadow: isActive ? `0 0 14px ${color}44` : 'none',
        }}
      >
        <Icon className="h-[18px] w-[18px]" style={{ color }} />
      </span>
      <span
        className="text-[9px] font-semibold leading-tight text-center line-clamp-2 px-0.5"
        style={{ color: isActive ? color : 'rgba(255,255,255,0.6)' }}
      >
        {name}
      </span>
    </button>
  );

  // Use native <a> for hash links and external URLs
  if (path.includes('#') || path.startsWith('http')) {
    return <a href={path} target={path.startsWith('http') ? '_blank' : undefined} rel="noopener noreferrer">{inner}</a>;
  }

  return <Link href={path}>{inner}</Link>;
}

/* ─── Section header ──────────────────────────────── */
function SectionLabel({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2 px-1 pt-3 pb-1">
      <span className="text-[10px] font-bold uppercase tracking-widest text-gray-500">{label}</span>
      <div className="flex-1 h-px bg-gray-800" />
    </div>
  );
}

/* ─── Helpers ─────────────────────────────────────── */
const fmtUsd = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pnlCls = (n: number) => n > 0 ? '#4ade80' : n < 0 ? '#f87171' : '#9ca3af';

/* ─── Main component ──────────────────────────────── */
export function MobileBottomNav() {
  const [location] = useLocation();
  const [open, setOpen] = useState(false);
  const [killConfirm, setKillConfirm] = useState(false);
  const { user, logoutMutation } = useAuth();

  /* Agent Center tile appears ONLY for members the server clears for it
     (admins + Gold/Platinum ambassadors) — everyone else never sees it. */
  const { data: agentCenterAccess } = useAgentCenterAccess();
  const camsIdx = communityItems.findIndex(i => i.path === '/cams-center');
  const insertAt = camsIdx >= 0 ? camsIdx + 1 : communityItems.length;
  const communityNavItems = agentCenterAccess?.enabled && agentCenterAccess?.allowed
    ? [
        ...communityItems.slice(0, insertAt),
        { name: 'Agent Center', path: '/agent-center', icon: Gauge, color: '#dc2626' },
        ...communityItems.slice(insertAt),
      ]
    : communityItems;

  // ── Engine status ──────────────────────────────────
  const { data: engineStatus } = useQuery<any>({
    queryKey: ['/api/vedd-live-engine/status'],
    refetchInterval: 15000,
    enabled: !!user,
  });

  // ── Live MT5 EA push data (real account balance from EA) ────────────────
  const { data: mt5LiveData } = useQuery<any>({
    queryKey: ['/api/mt5/account-data'],
    refetchInterval: open ? 15000 : false,
    enabled: !!user && open,
  });

  const { data: polyStatus } = useQuery<any>({
    queryKey: ['/api/polymarket-engine/status'],
    refetchInterval: 20000,
    enabled: !!user,
  });

  const { data: pmUsStatus } = useQuery<any>({
    queryKey: ['/api/polymarket-us-engine/status'],
    refetchInterval: open ? 8000 : false,
    enabled: !!user && open,
  });

  const { data: kalshiStatus } = useQuery<any>({
    queryKey: ['/api/kalshi/engine/status'],
    refetchInterval: open ? 8000 : false,
    enabled: !!user && open,
  });

  // ── TL connections ──────────────────────────────────
  const { data: tlConns = [] } = useQuery<any[]>({
    queryKey: ['/api/tradelocker/connections'],
    refetchInterval: open ? 30000 : false,
    enabled: !!user && open,
  });
  const activeTL = tlConns.filter((c: any) => c.isActive);

  const [tlBals, setTlBals] = useState<Record<number, { balance: number; currency: string; loading: boolean }>>({});

  const fetchTLBals = useCallback(async () => {
    // Single call to the background-sync cache (live like MT5) — no per-account round-trips
    setTlBals(prev => {
      const next = { ...prev };
      for (const conn of activeTL) next[conn.id] = { balance: prev[conn.id]?.balance ?? 0, currency: 'USD', loading: true };
      return next;
    });
    try {
      const res = await fetch('/api/tradelocker/account-data', { credentials: 'include' });
      if (res.ok) {
        const d = await res.json();
        const byConnId: Record<number, any> = {};
        for (const a of d?.accounts ?? []) byConnId[a.connectionId] = a;
        setTlBals(prev => {
          const next = { ...prev };
          for (const conn of activeTL) {
            const live = byConnId[conn.id];
            next[conn.id] = { balance: live?.balance ?? 0, currency: live?.currency ?? 'USD', loading: false };
          }
          return next;
        });
        return;
      }
    } catch { /* fall through */ }
    setTlBals(prev => {
      const next = { ...prev };
      for (const conn of activeTL) next[conn.id] = { balance: 0, currency: 'USD', loading: false };
      return next;
    });
  }, [activeTL.length]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (open && activeTL.length > 0) fetchTLBals();
  }, [open, activeTL.length]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Kill switch ────────────────────────────────────
  const killAllMutation = useMutation({
    mutationFn: () => apiRequest('POST', '/api/trading/kill-all').then(r => r.json()),
    onSuccess: () => setKillConfirm(false),
  });

  const forexActive    = engineStatus?.isRunning  ?? false;
  const polyActive     = (polyStatus?.isRunning   ?? false)
                      || (pmUsStatus?.isRunning   ?? false)
                      || (kalshiStatus?.isRunning  ?? false);
  const anyTradeActive = forexActive || polyActive;

  // ── Derived MT5 values — prefer live EA-push balance over static config ───
  const mt5LiveAccount = mt5LiveData?.accounts?.[0];
  const mt5LiveBalance = mt5LiveAccount?.connected ? (mt5LiveAccount.balance ?? 0) : 0;
  const mt5Balance     = mt5LiveBalance > 0 ? mt5LiveBalance : (engineStatus?.config?.accountBalance ?? 0);
  const mt5Equity      = mt5LiveAccount?.connected ? (mt5LiveAccount.equity ?? mt5Balance) : mt5Balance;
  const mt5Currency    = mt5LiveAccount?.currency ?? 'USD';
  const mt5Pnl         = mt5LiveAccount?.connected
    ? (mt5LiveAccount.dailyPnL ?? mt5LiveAccount.profit ?? 0)
    : (engineStatus?.goalTracker?.currentProfit ?? engineStatus?.weeklyProgress?.currentProfit ?? 0);
  const mt5PnlPct     = mt5Balance > 0 ? (mt5Pnl / mt5Balance) * 100 : 0;
  const mt5Goal       = engineStatus?.goalTracker?.weeklyTarget ?? 0;
  const mt5Progress   = engineStatus?.goalTracker?.progressPercent ?? 0;

  // ── Derived Polymarket values (aggregate all 3 engines) ───────────────────
  const polyOpen   = (polyStatus?.openPositions?.length   ?? 0)
                   + (pmUsStatus?.openTrades?.length       ?? 0)
                   + (kalshiStatus?.openTrades?.length     ?? 0);
  const polyUnreal = (polyStatus?.totalUnrealizedPnl       ?? 0)
                   + (pmUsStatus?.totalUnrealizedPnl        ?? 0)
                   + (kalshiStatus?.totalUnrealizedPnl      ?? 0);
  const polyRealized = (polyStatus?.totalRealizedPnl       ?? 0)
                     + (pmUsStatus?.totalRealizedPnl        ?? 0)
                     + (kalshiStatus?.totalRealizedPnl      ?? 0);

  // ── Derived Kalshi values ──────────────────────────
  const kalshiActive   = kalshiStatus?.isRunning ?? false;
  const kalshiOpen     = kalshiStatus?.openTrades?.length ?? 0;
  const kalshiUnreal   = kalshiStatus?.totalUnrealizedPnl ?? 0;
  const kalshiRealized = kalshiStatus?.totalRealizedPnl ?? 0;
  const kalshiPaper    = kalshiStatus?.isPaperMode ?? true;

  /* Touch-swipe to open/close */
  const touchStartX = useRef(0);
  const touchStartY = useRef(0);
  const panelRef = useRef<HTMLDivElement>(null);

  /* Open with right-edge swipe (swipe LEFT from right side) */
  useEffect(() => {
    const onTouchStart = (e: TouchEvent) => {
      touchStartX.current = e.touches[0].clientX;
      touchStartY.current = e.touches[0].clientY;
    };
    const onTouchEnd = (e: TouchEvent) => {
      const dx = e.changedTouches[0].clientX - touchStartX.current;
      const dy = Math.abs(e.changedTouches[0].clientY - touchStartY.current);
      const fromRightEdge = touchStartX.current > window.innerWidth - 32;
      // Swipe left from right edge → open
      if (!open && fromRightEdge && dx < -40 && dy < 60) {
        setOpen(true);
      }
      // Swipe right while panel open → close
      if (open && dx > 60 && dy < 80) {
        setOpen(false);
      }
    };
    document.addEventListener('touchstart', onTouchStart, { passive: true });
    document.addEventListener('touchend', onTouchEnd, { passive: true });
    return () => {
      document.removeEventListener('touchstart', onTouchStart);
      document.removeEventListener('touchend', onTouchEnd);
    };
  }, [open]);

  /* Lock body scroll when open */
  useEffect(() => {
    document.body.style.overflow = open ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [open]);

  const authPages = ['/', '/login', '/register', '/forgot-password'];
  if (authPages.includes(location) || !user) return null;

  const isActive = (path: string) =>
    location === path || location.startsWith(path.split('?')[0]);

  const close = () => setOpen(false);

  const tabs = [
    { name: 'Home',    path: '/dashboard',                  Icon: Home,          liveKey: null, color: '#6366f1' },
    { name: 'Trade',   path: '/weekly-strategy',            Icon: TrendingUp,    liveKey: 'ss', color: '#ef4444' },
    { name: 'Crypto',  path: '/crypto-engine',              Icon: Coins,         liveKey: null, color: '#f59e0b' },
    { name: 'ORB',     path: '/orb-breakout',               Icon: Radio,         liveKey: null, color: '#22c55e' },
    { name: 'Studio',  path: '/ambassador/content-studio',  Icon: Video,         liveKey: null, color: '#a855f7' },
    { name: 'Today',   path: '/ambassador/agent',           Icon: Flame,         liveKey: null, color: '#f97316' },
    { name: 'Train',   path: '/ambassador-training',        Icon: GraduationCap, liveKey: null, color: '#38bdf8' },
  ];

  const ssLive   = engineStatus?.status === 'running' || forexActive;
  const polyLive = polyStatus?.isRunning ?? false;

  return (
    <>
      {/* ── Backdrop ── */}
      {open && (
        <div
          onClick={close}
          className="fixed inset-0 z-40 md:hidden"
          style={{ background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(3px)' }}
        />
      )}

      {/* ── Side Panel ── */}
      <div
        ref={panelRef}
        className="fixed top-0 right-0 h-full z-50 md:hidden flex flex-col"
        style={{
          width: '78vw',
          maxWidth: 320,
          background: '#080B14',
          borderLeft: '1px solid rgba(255,255,255,0.08)',
          transform: open ? 'translateX(0)' : 'translateX(100%)',
          transition: 'transform 0.28s cubic-bezier(0.32,0.72,0,1)',
          willChange: 'transform',
          boxShadow: open ? '-12px 0 48px rgba(0,0,0,0.7)' : 'none',
        }}
      >
        {/* Panel header */}
        <div
          className="flex items-center justify-between px-4 pt-10 pb-3 flex-shrink-0"
          style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}
        >
          <div>
            <p className="text-white font-bold text-base tracking-tight">Quick Nav</p>
            <p className="text-[10px] text-gray-500 mt-0.5">Flick right to close</p>
          </div>
          <button
            onClick={close}
            className="w-8 h-8 rounded-full flex items-center justify-center active:scale-90 transition-transform"
            style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.1)' }}
          >
            <X className="w-4 h-4 text-gray-300" />
          </button>
        </div>

        {/* ── Quick-access shortcut strip ── */}
        <div className="px-3 pt-3 pb-1 flex gap-2 flex-shrink-0">
          {[
            { label: 'Player HUD', path: '/vault',          color: '#f5c451', Icon: Rocket      },
            { label: 'Dashboard', path: '/dashboard',       color: '#6366f1', Icon: Home        },
            { label: 'Strategy',  path: '/weekly-strategy', color: '#ef4444', Icon: TrendingUp  },
            { label: 'ORB',       path: '/orb-breakout',    color: '#22c55e', Icon: Radio       },
            { label: 'Activity',  path: '/activity',        color: '#f59e0b', Icon: Flame       },
          ].map(({ label, path, color, Icon }) => (
            <Link key={path} href={path}>
              <button
                onClick={() => {
                  close();
                  // Already on this page → jump straight to the top
                  if (location === path) window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="flex flex-col items-center gap-1 flex-1 px-2 py-2 rounded-xl active:scale-90 transition-transform"
                style={{ background: `${color}14`, border: `1px solid ${color}30`, minWidth: 58 }}
              >
                <span className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: `${color}22` }}>
                  <Icon className="w-4 h-4" style={{ color }} />
                </span>
                <span className="text-[9px] font-bold" style={{ color }}>{label}</span>
              </button>
            </Link>
          ))}
        </div>

        {/* Scrollable content — everything scrolls */}
        <div
          className="flex-1 overflow-y-auto px-3"
          style={{ paddingBottom: 130, overscrollBehavior: 'contain' }}
        >

          {/* ═══════════════════════════════════════════════
              KILL SWITCH — big, unmissable, top of panel
          ═══════════════════════════════════════════════ */}
          <div className="pt-3 pb-2">
            {!killConfirm ? (
              <button
                onClick={() => setKillConfirm(true)}
                className="w-full flex items-center gap-4 px-5 py-5 rounded-2xl transition-all active:scale-[0.97]"
                style={{
                  background: anyTradeActive
                    ? 'linear-gradient(135deg,rgba(239,68,68,0.22) 0%,rgba(185,28,28,0.18) 100%)'
                    : 'linear-gradient(135deg,rgba(34,197,94,0.12) 0%,rgba(16,185,129,0.08) 100%)',
                  border: `2px solid ${anyTradeActive ? 'rgba(239,68,68,0.6)' : 'rgba(34,197,94,0.35)'}`,
                  boxShadow: anyTradeActive ? '0 0 20px rgba(239,68,68,0.15)' : 'none',
                }}
              >
                <span
                  className="w-14 h-14 rounded-2xl flex items-center justify-center flex-shrink-0"
                  style={{
                    background: anyTradeActive ? 'rgba(239,68,68,0.28)' : 'rgba(34,197,94,0.20)',
                    boxShadow: anyTradeActive ? '0 0 16px rgba(239,68,68,0.4)' : '0 0 10px rgba(34,197,94,0.3)',
                  }}
                >
                  <PowerOff className="w-7 h-7" style={{ color: anyTradeActive ? '#ef4444' : '#22c55e' }} />
                </span>
                <div className="flex-1 text-left">
                  <p className="text-base font-black tracking-tight" style={{ color: anyTradeActive ? '#fca5a5' : '#86efac' }}>
                    {anyTradeActive ? '⚡ TRADING ACTIVE' : '✓ FOREX EA + POLYMARKET OFF'}
                  </p>
                  <p className="text-xs mt-1" style={{ color: anyTradeActive ? 'rgba(252,165,165,0.75)' : 'rgba(134,239,172,0.65)' }}>
                    {anyTradeActive
                      ? `${forexActive ? 'SS AI Engine' : ''}${forexActive && polyActive ? ' + ' : ''}${polyActive ? 'Polymarket' : ''} running — tap to stop them`
                      : 'This switch covers the SS AI Forex engine + Polymarket only — Kalshi, Sol and Crypto have their own switches'}
                  </p>
                </div>
                {anyTradeActive && (
                  <span className="w-3 h-3 rounded-full bg-red-400 animate-pulse flex-shrink-0" />
                )}
              </button>
            ) : (
              <div
                className="w-full rounded-2xl p-4"
                style={{ background: 'rgba(239,68,68,0.18)', border: '2px solid rgba(239,68,68,0.65)' }}
              >
                <div className="flex items-center gap-2 mb-2">
                  <AlertTriangle className="w-5 h-5 text-red-400 flex-shrink-0" />
                  <p className="text-sm font-black text-red-300">Stop Forex EA + Polymarket?</p>
                </div>
                <p className="text-[10px] text-red-300/70 mb-3 leading-relaxed">
                  Forex EA + Polymarket engine both stop. MT5 receives CLOSE_ALL on next poll.
                </p>
                <div className="flex gap-2">
                  <button
                    onClick={() => killAllMutation.mutate()}
                    disabled={killAllMutation.isPending}
                    className="flex-1 py-3 rounded-xl text-sm font-black text-white transition-all active:scale-95"
                    style={{ background: 'rgba(239,68,68,0.8)', border: '1px solid rgba(239,68,68,1.0)' }}
                  >
                    {killAllMutation.isPending ? 'Stopping…' : '🔴 STOP ALL'}
                  </button>
                  <button
                    onClick={() => setKillConfirm(false)}
                    className="flex-1 py-3 rounded-xl text-sm font-semibold text-gray-300 transition-all active:scale-95"
                    style={{ background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.14)' }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* ═══════════════════════════════════════════════
              LIVE ACCOUNTS — SS AI Forex · TradeLocker · Kalshi
          ═══════════════════════════════════════════════ */}
          <SectionLabel label="Live Accounts" />

          {/* Unified trade performance story (MT5 + TradeLocker) */}
          {open && <AiGasMeterCompact />}
          {open && <TradePerformanceCompact />}

          {/* SS AI Forex Engine card */}
          <Link href="/weekly-strategy">
            <button
              onClick={close}
              className="w-full text-left px-4 py-3 rounded-2xl mb-2 transition-all active:scale-[0.97]"
              style={{ background: 'rgba(99,102,241,0.12)', border: '1.5px solid rgba(99,102,241,0.30)' }}
            >
              <div className="flex items-center justify-between mb-1.5">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg flex items-center justify-center" style={{ background: 'rgba(99,102,241,0.25)' }}>
                    <BarChart3 className="w-3.5 h-3.5" style={{ color: '#818cf8' }} />
                  </span>
                  <span className="text-xs font-bold text-indigo-300">SS AI Forex Engine</span>
                </div>
                <span className="text-[9px] font-semibold px-2 py-0.5 rounded-full"
                  style={{ background: forexActive ? 'rgba(239,68,68,0.2)' : 'rgba(100,116,139,0.2)', color: forexActive ? '#fca5a5' : '#94a3b8' }}>
                  {forexActive ? 'LIVE' : 'OFF'}
                </span>
              </div>
              <div className="flex items-end justify-between">
                <div>
                  <p className="text-[10px] text-gray-500 flex items-center gap-1">
                    {mt5LiveAccount?.connected && <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block" />}
                    {mt5LiveAccount?.connected ? 'Live Balance' : 'Ref. Balance'}
                  </p>
                  <p className="text-sm font-bold text-white">{mt5Currency} {fmtUsd(mt5Balance)}</p>
                  {mt5LiveAccount?.connected && mt5Equity !== mt5Balance && (
                    <p className="text-[10px] text-gray-500">Equity: {fmtUsd(mt5Equity)}</p>
                  )}
                </div>
                <div className="text-right">
                  <p className="text-[10px] text-gray-500">{mt5LiveAccount?.connected ? 'Daily P&L' : 'Weekly P&L'}</p>
                  <p className="text-sm font-bold" style={{ color: pnlCls(mt5Pnl) }}>
                    {mt5Pnl >= 0 ? '+' : ''}${fmtUsd(mt5Pnl)}
                    <span className="text-[9px] ml-1" style={{ color: pnlCls(mt5PnlPct) }}>({mt5PnlPct >= 0 ? '+' : ''}{mt5PnlPct.toFixed(1)}%)</span>
                  </p>
                </div>
              </div>
              {mt5Goal > 0 && (
                <div className="mt-2">
                  <div className="flex justify-between mb-1">
                    <span className="text-[9px] text-gray-500">Goal progress</span>
                    <span className="text-[9px] text-gray-400">{mt5Progress.toFixed(0)}%</span>
                  </div>
                  <div className="w-full h-1 rounded-full" style={{ background: 'rgba(255,255,255,0.08)' }}>
                    <div className="h-1 rounded-full" style={{ width: `${Math.min(mt5Progress, 100)}%`, background: 'linear-gradient(90deg,#818cf8,#6366f1)' }} />
                  </div>
                </div>
              )}
            </button>
          </Link>

          {/* TradeLocker card(s) */}
          {activeTL.length === 0 ? (
            <Link href="/webhooks#tradelocker">
              <button
                onClick={close}
                className="w-full text-left px-4 py-3 rounded-2xl mb-2 transition-all active:scale-[0.97]"
                style={{ background: 'rgba(16,185,129,0.08)', border: '1.5px solid rgba(16,185,129,0.22)' }}
              >
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg flex items-center justify-center" style={{ background: 'rgba(16,185,129,0.20)' }}>
                    <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
                  </span>
                  <div>
                    <p className="text-xs font-bold text-emerald-300">TradeLocker</p>
                    <p className="text-[9px] text-gray-500">No active connections — tap to connect</p>
                  </div>
                </div>
              </button>
            </Link>
          ) : (
            activeTL.map((conn: any) => {
              const bal = tlBals[conn.id];
              return (
                <Link href="/webhooks#tradelocker" key={conn.id}>
                  <button
                    onClick={close}
                    className="w-full text-left px-4 py-3 rounded-2xl mb-2 transition-all active:scale-[0.97]"
                    style={{ background: 'rgba(16,185,129,0.10)', border: '1.5px solid rgba(16,185,129,0.28)' }}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="flex items-center gap-2">
                        <span className="w-6 h-6 rounded-lg flex items-center justify-center" style={{ background: 'rgba(16,185,129,0.22)' }}>
                          <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
                        </span>
                        <span className="text-xs font-bold text-emerald-300">TradeLocker{conn.brokerName ? ` · ${conn.brokerName}` : ''}</span>
                      </div>
                      <span className="text-[9px] font-semibold px-2 py-0.5 rounded-full" style={{ background: 'rgba(16,185,129,0.2)', color: '#6ee7b7' }}>
                        {(conn.accountType ?? conn.environment ?? 'live').toUpperCase()}
                      </span>
                    </div>
                    <div className="flex items-end justify-between">
                      <div>
                        <p className="text-[9px] text-gray-500 truncate max-w-[110px]">{conn.email}</p>
                        {conn.accountId ? <p className="text-[9px] text-gray-400">Acct {conn.accountId}</p> : null}
                        <p className="text-[10px] text-gray-400">{conn.accountName ?? 'Account'}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] text-gray-500">Balance</p>
                        {bal?.loading ? (
                          <p className="text-xs text-gray-500">Loading…</p>
                        ) : (
                          <p className="text-sm font-bold text-white">{bal ? `${bal.currency} ${fmtUsd(bal.balance)}` : '—'}</p>
                        )}
                      </div>
                    </div>
                  </button>
                </Link>
              );
            })
          )}

          {/* Kalshi Engine card — links to the Kalshi Command Center (/kalshi),
              the canonical home for Kalshi stats + engine controls */}
          <Link href="/kalshi">
            <button
              onClick={close}
              className="w-full text-left px-4 py-3 rounded-2xl mb-2 transition-all active:scale-[0.97]"
              style={{ background: 'rgba(99,102,241,0.10)', border: '1.5px solid rgba(99,102,241,0.28)' }}
            >
              <div className="flex items-center justify-between mb-1.5">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg flex items-center justify-center" style={{ background: 'rgba(99,102,241,0.22)' }}>
                    <DollarSign className="w-3.5 h-3.5" style={{ color: '#818cf8' }} />
                  </span>
                  <span className="text-xs font-bold" style={{ color: '#c7d2fe' }}>Kalshi Engine</span>
                  <span className="text-[8px] font-semibold px-1.5 py-0.5 rounded-full"
                    style={{ background: kalshiPaper ? 'rgba(245,158,11,0.2)' : 'rgba(16,185,129,0.2)', color: kalshiPaper ? '#fcd34d' : '#6ee7b7' }}>
                    {kalshiPaper ? 'PAPER' : 'LIVE'}
                  </span>
                </div>
                <span className="text-[9px] font-semibold px-2 py-0.5 rounded-full"
                  style={{ background: kalshiActive ? 'rgba(99,102,241,0.25)' : 'rgba(100,116,139,0.2)', color: kalshiActive ? '#c7d2fe' : '#94a3b8' }}>
                  {kalshiActive ? 'RUNNING' : 'OFF'}
                </span>
              </div>
              <div className="flex items-end justify-between">
                <div>
                  <p className="text-[10px] text-gray-500">Open Trades</p>
                  <p className="text-sm font-bold text-white">{kalshiOpen}</p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] text-gray-500">Unrealized P&L</p>
                  <p className="text-sm font-bold" style={{ color: pnlCls(kalshiUnreal) }}>
                    {kalshiUnreal >= 0 ? '+' : ''}${fmtUsd(kalshiUnreal)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] text-gray-500">Realized P&L</p>
                  <p className="text-sm font-bold" style={{ color: pnlCls(kalshiRealized) }}>
                    {kalshiRealized >= 0 ? '+' : ''}${fmtUsd(kalshiRealized)}
                  </p>
                </div>
              </div>
            </button>
          </Link>

          {/* Polymarket Engine card */}
          <Link href="/polymarket-engine">
            <button
              onClick={close}
              className="w-full text-left px-4 py-3 rounded-2xl mb-2 transition-all active:scale-[0.97]"
              style={{ background: 'rgba(168,85,247,0.10)', border: '1.5px solid rgba(168,85,247,0.28)' }}
            >
              <div className="flex items-center justify-between mb-1.5">
                <div className="flex items-center gap-2">
                  <span className="w-6 h-6 rounded-lg flex items-center justify-center" style={{ background: 'rgba(168,85,247,0.22)' }}>
                    <TrendingUp className="w-3.5 h-3.5" style={{ color: '#c084fc' }} />
                  </span>
                  <span className="text-xs font-bold" style={{ color: '#e9d5ff' }}>Polymarket Engine</span>
                </div>
                <span className="text-[9px] font-semibold px-2 py-0.5 rounded-full"
                  style={{ background: polyActive ? 'rgba(168,85,247,0.25)' : 'rgba(100,116,139,0.2)', color: polyActive ? '#e9d5ff' : '#94a3b8' }}>
                  {polyActive ? 'RUNNING' : 'OFF'}
                </span>
              </div>
              <div className="flex items-end justify-between">
                <div>
                  <p className="text-[10px] text-gray-500">Open Positions</p>
                  <p className="text-sm font-bold text-white">{polyOpen}</p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] text-gray-500">Unrealized P&L</p>
                  <p className="text-sm font-bold" style={{ color: pnlCls(polyUnreal) }}>
                    {polyUnreal >= 0 ? '+' : ''}${fmtUsd(polyUnreal)}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] text-gray-500">Realized P&L</p>
                  <p className="text-sm font-bold" style={{ color: pnlCls(polyRealized) }}>
                    {polyRealized >= 0 ? '+' : ''}${fmtUsd(polyRealized)}
                  </p>
                </div>
              </div>
            </button>
          </Link>

          {/* ── NAV TILES ────────────────────────────────── */}
          <SectionLabel label="Trading" />
          <div className="grid grid-cols-3 gap-2">
            {tradingItems.map(item => (
              <NavTile key={item.path} {...item} isActive={isActive(item.path)} onClose={close} />
            ))}
          </div>

          <SectionLabel label="AI Tools" />
          <div className="grid grid-cols-3 gap-2">
            {aiToolItems.map(item => (
              <NavTile key={item.path} {...item} isActive={isActive(item.path)} onClose={close} />
            ))}
          </div>

          <SectionLabel label="Wear & Earn" />
          {/* VEDD Clothing hero tile — full width */}
          <Link href="/vedd-clothing">
            <button
              onClick={close}
              className="flex items-center gap-3 w-full px-4 py-3 rounded-2xl mb-2 transition-all active:scale-95"
              style={{
                background: isActive('/vedd-clothing')
                  ? 'rgba(245,158,11,0.18)'
                  : 'linear-gradient(135deg,rgba(245,158,11,0.14) 0%,rgba(239,68,68,0.10) 100%)',
                border: `1.5px solid ${isActive('/vedd-clothing') ? 'rgba(245,158,11,0.6)' : 'rgba(245,158,11,0.28)'}`,
              }}
            >
              <span
                className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
                style={{ background: 'rgba(245,158,11,0.22)', boxShadow: '0 0 14px rgba(245,158,11,0.35)' }}
              >
                <Shirt className="w-5 h-5" style={{ color: '#f59e0b' }} />
              </span>
              <div className="flex-1 text-left">
                <p className="text-sm font-bold text-white leading-tight">VEDD Clothing</p>
                <p className="text-[10px] text-amber-400/80 mt-0.5">NFC Tap · GPS Rewards · $VEDD Earn</p>
              </div>
              <span
                className="text-[9px] font-bold px-2 py-0.5 rounded-full"
                style={{ background: 'rgba(245,158,11,0.25)', color: '#f59e0b', border: '1px solid rgba(245,158,11,0.4)' }}
              >
                LIVE
              </span>
            </button>
          </Link>

          <SectionLabel label="Community" />

          {/* Ambassador Portal hero button */}
          <a href="https://veddbuild-portal.onrender.com/ambassadors" target="_blank" rel="noopener noreferrer">
            <button
              onClick={close}
              className="flex items-center gap-3 w-full px-4 py-3 rounded-2xl mb-2 transition-all active:scale-95"
              style={{
                background: 'linear-gradient(135deg,rgba(24,200,122,0.16) 0%,rgba(124,111,224,0.12) 100%)',
                border: '1.5px solid rgba(24,200,122,0.35)',
              }}
            >
              <span
                className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
                style={{ background: 'rgba(24,200,122,0.22)', boxShadow: '0 0 14px rgba(24,200,122,0.3)' }}
              >
                <DollarSign className="w-5 h-5" style={{ color: '#18C87A' }} />
              </span>
              <div className="flex-1 text-left">
                <p className="text-sm font-bold text-white leading-tight">Ambassador Portal</p>
                <p className="text-[10px] mt-0.5" style={{ color: 'rgba(24,200,122,0.8)' }}>Track referrals · Earn commission · View playbook</p>
              </div>
              <span
                className="text-[9px] font-bold px-2 py-0.5 rounded-full"
                style={{ background: 'rgba(24,200,122,0.2)', color: '#18C87A', border: '1px solid rgba(24,200,122,0.4)' }}
              >
                LIVE
              </span>
            </button>
          </a>

          <div className="grid grid-cols-3 gap-2">
            {communityNavItems.map(item => (
              <NavTile key={item.path} {...item} isActive={isActive(item.path)} onClose={close} />
            ))}
          </div>

          <SectionLabel label="Finance" />
          <div className="grid grid-cols-3 gap-2">
            {financeItems.map(item => (
              <NavTile key={item.path} {...item} isActive={isActive(item.path)} onClose={close} />
            ))}
          </div>

          <SectionLabel label="Grant Ecosystem" />
          <div className="grid grid-cols-3 gap-2">
            {ecosystemItems.map(item => (
              <NavTile key={item.path} {...item} isActive={isActive(item.path)} onClose={close} />
            ))}
          </div>

          {/* Settings + Logout row */}
          <div className="mt-3 space-y-2">
            <Link href="/profile">
              <button
                onClick={close}
                className="flex items-center gap-3 w-full px-4 py-3 rounded-2xl transition-all active:scale-95"
                style={{ background: 'rgba(59,130,246,0.1)', border: '1.5px solid rgba(59,130,246,0.25)' }}
              >
                <span className="w-8 h-8 rounded-xl flex items-center justify-center" style={{ background: 'rgba(59,130,246,0.2)' }}>
                  <Settings className="w-4 h-4 text-blue-400" />
                </span>
                <span className="text-sm font-semibold text-white">Settings / Profile</span>
              </button>
            </Link>

            {/* Admin shortcuts — only shown to admin users */}
            {(user as any)?.isAdmin && (
              <>
                <div className="flex items-center gap-2 px-1 pt-1 pb-0.5">
                  <span className="text-[10px] font-bold uppercase tracking-widest text-amber-600">Admin</span>
                  <div className="flex-1 h-px bg-amber-900/40" />
                </div>
                <Link href="/admin">
                  <button
                    onClick={close}
                    className="flex items-center gap-2 w-full px-3 py-2.5 rounded-2xl transition-all active:scale-95"
                    style={{ background: 'rgba(245,158,11,0.10)', border: '1.5px solid rgba(245,158,11,0.30)' }}
                  >
                    <span className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: 'rgba(245,158,11,0.20)' }}>
                      <Shield className="w-3.5 h-3.5 text-amber-400" />
                    </span>
                    <span className="text-xs font-semibold text-amber-300 leading-tight">Admin Command Center</span>
                  </button>
                </Link>
              </>
            )}

            <button
              onClick={() => { logoutMutation.mutate(); close(); }}
              className="flex items-center gap-3 w-full px-4 py-3 rounded-2xl transition-all active:scale-95"
              style={{ background: 'rgba(239,68,68,0.08)', border: '1.5px solid rgba(239,68,68,0.25)' }}
            >
              <span className="w-8 h-8 rounded-xl flex items-center justify-center" style={{ background: 'rgba(239,68,68,0.2)' }}>
                <LogOut className="w-4 h-4 text-red-400" />
              </span>
              <span className="text-sm font-semibold text-red-400">Log Out</span>
            </button>
          </div>
        </div>
      </div>

      {/* ── Pull tab (always visible on right edge when panel closed) ── */}
      {!open && (
        <button
          onClick={() => setOpen(true)}
          className="fixed z-40 md:hidden flex flex-col items-center justify-center gap-0.5"
          style={{
            right: 0,
            top: '50%',
            transform: 'translateY(-50%)',
            width: 22,
            height: 64,
            background: 'linear-gradient(180deg,#ef4444 0%,#8b5cf6 100%)',
            borderRadius: '10px 0 0 10px',
            boxShadow: '-4px 0 16px rgba(139,92,246,0.4)',
          }}
          aria-label="Open navigation"
        >
          <ChevronLeft className="w-3 h-3 text-white opacity-90" />
          <div className="w-0.5 h-4 rounded-full bg-white/30" />
        </button>
      )}

      {/* ── Tab Bar ── */}
      <nav className="tab-bar md:hidden">
        {tabs.map(({ name, path, Icon, liveKey, color }) => {
          const active = location === path.split('?')[0] || (path === '/dashboard' && location === '/');
          const isLive = liveKey === 'ss' ? ssLive : liveKey === 'poly' ? polyLive : false;
          return (
            <Link key={path} href={path}>
              <button
                className={`tab-item ${active ? 'active' : ''}`}
                style={{ ['--tab-c' as any]: color }}
                onClick={() => {
                  // Already on this page → jump straight to the top
                  if (active) window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
              >
                <span className="tab-icon-wrap">
                  <Icon className="h-[18px] w-[18px]" />
                  {isLive && <span className="tab-live-dot" />}
                </span>
                <span className="tab-lbl">{name}</span>
              </button>
            </Link>
          );
        })}

        {/* More → opens side panel */}
        <button
          onClick={() => setOpen(true)}
          className={`tab-item ${open ? 'active' : ''}`}
        >
          <span className="tab-icon-wrap"><Grid3X3 className="h-[18px] w-[18px]" /></span>
          <span className="tab-lbl">More</span>
        </button>
      </nav>
    </>
  );
}
