import { useState } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { apiRequest, queryClient } from '@/lib/queryClient';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { useToast } from '@/hooks/use-toast';
import { Brain, TrendingUp, Calendar, Target, Check, ShoppingCart, RefreshCw, XCircle } from 'lucide-react';
import BrainVisualization3D from '@/components/brain-visualization-3d';

type SourceCategory = 'forex' | 'tradelocker' | 'kalshi' | 'options' | 'fx_models' | 'wizard_strategy' | 'kalshi_perp' | 'sol' | 'crypto' | 'fx';

const CATEGORY_LABEL: Record<SourceCategory, string> = { forex: 'Forex / MT5 Brain', tradelocker: 'TradeLocker Brain', kalshi: 'Kalshi Brain', options: 'Options Engine Brain', fx_models: 'FX Models (M1/M2)', wizard_strategy: 'Strategy Studio Strategy', kalshi_perp: 'Kalshi Perps Strategy Record', sol: 'Sol Strategy Record', crypto: 'Crypto Strategy Record', fx: 'FX Strategy Record' };

// FX Models bundles carry their scope as tokens inside symbolFilter
// ("MODEL:M1", "DAY:RANGE") next to plain pair symbols.
function formatScope(filter: string[] | null): string {
  if (!filter?.length) return 'All pairs';
  return filter.map((t) => {
    const u = t.toUpperCase();
    if (u === 'ENGINE:CRYPTO') return 'Crypto';
    if (u === 'MODEL:M1') return 'Model 1 · Range';
    if (u === 'MODEL:M2') return 'Model 2 · Trend';
    if (u.startsWith('DAY:')) return `${u.slice(4).charAt(0)}${u.slice(5).toLowerCase()} days`;
    return u;
  }).join(' / ');
}

interface PropSimSummary {
  endBalance: number;
  totalReturnPct: number;
  tradesTaken: number;
  blown: boolean;
}

interface MarketplaceProof {
  kind: 'fx_model' | 'strategy' | 'strategy_mastery';
  lane?: string;
  strategy?: string;
  proofType: 'shadow' | 'live';
  epoch?: number;
  legacy?: boolean;
  tradeCount: number;
  winRate: number | null;
  avgR: number | null;
  propSim?: Record<'M1' | 'M2', PropSimSummary>;
  strategyId?: number;
}

interface BrainListing {
  id: number;
  sellerId: number;
  sellerUsername: string;
  sourceCategory: SourceCategory;
  symbolFilter: string[] | null;
  includesManualTrades: boolean;
  title: string;
  description: string | null;
  priceVedd: number;
  priceVeddMonthly?: number | null;
  suggestedPriceVedd: number;
  tradeCount: number;
  distinctPairs: number;
  ageDays: number;
  winRate: number | null;
  purchaseCount: number;
  isActive?: boolean;
  alreadyPurchased: boolean;
  isOwnListing: boolean;
  hasActiveSubscription?: boolean;
  subscriptionStatus?: string | null;
  marketplaceProof?: MarketplaceProof | null;
}

interface MySubscription {
  id: number;
  listingId: number;
  listingTitle: string;
  sourceCategory: string;
  priceVeddMonthly: number;
  status: 'active' | 'past_due' | 'lapsed' | 'cancelled';
  nextChargeAt: string;
  paidThroughAt: string;
  accessActive: boolean;
}

interface SellerSubscriptionSummary {
  listingId: number;
  listingTitle: string;
  activeSubscribers: number;
  monthlyVedd: number;
}

interface MySubscriptionsResponse {
  subscriptionsEnabled: boolean;
  asBuyer: MySubscription[];
  asSeller: SellerSubscriptionSummary[];
}

const SUBSCRIPTION_STATUS_LABEL: Record<string, string> = {
  active: 'Active',
  past_due: 'Payment retrying',
  lapsed: 'Ended — payment failed',
  cancelled: 'Cancelled',
};

function formatDate(iso: string): string {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatPropSim(proof?: MarketplaceProof | null): string | null {
  if (!proof?.propSim) return null;
  const parts = (['M1', 'M2'] as const)
    .filter((m) => (proof.propSim?.[m]?.tradesTaken ?? 0) > 0)
    .map((m) => {
      const s = proof.propSim![m];
      return `${m} $${Math.round(s.endBalance).toLocaleString('en-US')} (${s.totalReturnPct >= 0 ? '+' : ''}${s.totalReturnPct.toFixed(1)}%)${s.blown ? ' · BLOWN' : ''}`;
    });
  return parts.length ? `Prop sim ($100k): ${parts.join(' · ')}` : null;
}

function ProofBlock({ listing }: { listing: BrainListing }) {
  const proof = listing.marketplaceProof;
  if (!proof) return null;
  const propSim = formatPropSim(proof);
  return (
    <div className="rounded-lg border border-purple-500/25 bg-purple-500/5 p-2.5 text-xs space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold text-purple-300">{proof.proofType === 'shadow' ? 'Proven in shadow' : 'Proven live'}</span>
        {proof.epoch != null && (
          <span className="text-muted-foreground">{proof.legacy ? 'Earlier record (history)' : `Current system record · epoch ${proof.epoch}`}</span>
        )}
      </div>
      <p className="text-muted-foreground">
        {proof.tradeCount} {proof.kind === 'fx_model' ? 'current-system ' : ''}trades
        {proof.winRate != null ? ` · ${(proof.winRate * 100).toFixed(0)}% wins` : ''}
        {proof.avgR != null ? ` · avg ${proof.avgR >= 0 ? '+' : ''}${proof.avgR.toFixed(2)}R` : ''}
      </p>
      {propSim && <p className="text-muted-foreground">{propSim}</p>}
      {proof.kind === 'strategy' && (
        <p className="text-muted-foreground">You get your own copy of this strategy — deploy it to Shadow or to your own accounts.</p>
      )}
      {proof.kind === 'strategy_mastery' && (
        <p className="text-muted-foreground">
          Mastered strategy record{proof.strategy ? <> — <span className="font-mono">{proof.strategy}</span></> : ''}.
          You get the frozen record, stage history, and lessons snapshot — not a deployable copy,
          and no trades merge into your brain. Past shadow results don't guarantee future results.
        </p>
      )}
      {proof.kind === 'fx_model' && proof.legacy && (
        <p className="text-amber-400">This listing predates the current system, so its record cannot qualify live trading.</p>
      )}
      {proof.kind === 'fx_model' && !proof.legacy && (
        <p className="text-muted-foreground">A proven purchased slice can qualify your own new trades — under your live switch, your daily limits, and every safety check.</p>
      )}
    </div>
  );
}

interface PreviewStats {
  eligible: boolean;
  tradeCount: number;
  minTradesRequired?: number;
  distinctPairs?: number;
  ageDays?: number;
  winRate?: number | null;
  suggestedPriceVedd?: number;
  avgR?: number;
  masteryLevel?: string;
  masteryScore?: number;
  reason?: string;
  epoch?: number;
  marketplaceProof?: MarketplaceProof | null;
}

export default function BrainDataMarketplacePage() {
  const { toast } = useToast();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [customPrice, setCustomPrice] = useState('');
  const [monthlyPrice, setMonthlyPrice] = useState('');
  const [symbolsInput, setSymbolsInput] = useState('');
  // Manually-logged (discretionary) trades live in a separate table from
  // AI-confirmed trades and are excluded by default — opt-in only, and only
  // meaningful for the forex/MT5 category (manual logging is MT5-side).
  const [includeManualTrades, setIncludeManualTrades] = useState(false);
  // Sellers can list two separate brains — one built only from MT5/EA-triggered
  // forex signals, one built only from TradeLocker-executed trades — rather
  // than one blended listing. Within a category, an optional pair scope
  // (symbolsInput) lets several distinct brains coexist (e.g. an EURUSD-only
  // brain and a USDJPY-only brain), and re-listing the same pair scope
  // updates that specific brain with a fresh snapshot instead of a new one.
  const [sellCategory, setSellCategory] = useState<SourceCategory>('forex');
  // FX Models bundle scope (optional): one model and/or one day type.
  const [fxModel, setFxModel] = useState<'' | 'M1' | 'M2'>('');
  const [fxDay, setFxDay] = useState<'' | 'range' | 'trend' | 'mixed'>('');
  const [fxEngine, setFxEngine] = useState<'fx' | 'crypto'>('fx');

  const pairSymbols = symbolsInput.split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
  const symbols = sellCategory === 'fx_models'
    ? [...pairSymbols, ...(fxEngine === 'crypto' ? ['ENGINE:CRYPTO'] : []), ...(fxModel ? [`MODEL:${fxModel}`] : []), ...(fxDay ? [`DAY:${fxDay.toUpperCase()}`] : [])]
    : pairSymbols;

  const { data: wallet } = useQuery<{ veddBalance: number }>({ queryKey: ['/api/wallet/balance'] });
  const { data: listings = [], isLoading } = useQuery<BrainListing[]>({ queryKey: ['/api/brain-marketplace'] });
  const { data: myListings = [] } = useQuery<BrainListing[]>({ queryKey: ['/api/brain-marketplace/my-listings'] });
  const { data: mySubscriptions } = useQuery<MySubscriptionsResponse>({ queryKey: ['/api/brain-marketplace/my-subscriptions'] });
  const manualOptInActive = includeManualTrades && sellCategory === 'forex';

  const { data: preview } = useQuery<PreviewStats>({
    queryKey: ['/api/brain-marketplace/my-listings/preview', sellCategory, symbols.join(','), manualOptInActive],
    queryFn: async () => {
      const res = await apiRequest('GET', `/api/brain-marketplace/my-listings/preview?sourceCategory=${sellCategory}&symbols=${encodeURIComponent(symbols.join(','))}&includeManualTrades=${manualOptInActive}`);
      return res.json();
    },
  });

  const myBalance = wallet?.veddBalance ?? 0;
  const myActiveListingsForCategory = myListings.filter(l => l.isActive && l.sourceCategory === sellCategory);
  const normSymbols = (s: string[] | null) => (s && s.length ? [...s].map(x => x.toUpperCase()).sort().join(',') : '');
  const editingExisting = myActiveListingsForCategory.find(l => normSymbols(l.symbolFilter) === normSymbols(symbols.length ? symbols : null));

  const listMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest('POST', '/api/brain-marketplace/list', {
        title,
        description: description || undefined,
        priceVedd: customPrice ? parseInt(customPrice, 10) : undefined,
        priceVeddMonthly: monthlyPrice ? parseInt(monthlyPrice, 10) : undefined,
        sourceCategory: sellCategory,
        symbols: symbols.length ? symbols : undefined,
        includeManualTrades: manualOptInActive,
      });
      return res.json();
    },
    onSuccess: () => {
      toast({ title: editingExisting ? 'Brain updated!' : 'Brain data listed!', description: 'Your trade history is now available in the marketplace.' });
      setTitle('');
      setDescription('');
      setCustomPrice('');
      setMonthlyPrice('');
      setSymbolsInput('');
      setFxModel('');
      setFxDay('');
      queryClient.invalidateQueries({ queryKey: ['/api/brain-marketplace'] });
      queryClient.invalidateQueries({ queryKey: ['/api/brain-marketplace/my-listings'] });
      queryClient.invalidateQueries({ queryKey: ['/api/brain-marketplace/my-listings/preview'] });
    },
    onError: (error: Error) => {
      toast({ title: 'Listing failed', description: error.message, variant: 'destructive' });
    },
  });

  const deactivateMutation = useMutation({
    mutationFn: async (listingId: number) => (await apiRequest('POST', `/api/brain-marketplace/${listingId}/deactivate`, {})).json(),
    onSuccess: () => {
      toast({ title: 'Listing retired' });
      queryClient.invalidateQueries({ queryKey: ['/api/brain-marketplace'] });
      queryClient.invalidateQueries({ queryKey: ['/api/brain-marketplace/my-listings'] });
    },
    onError: (error: Error) => {
      toast({ title: 'Could not retire listing', description: error.message, variant: 'destructive' });
    },
  });

  const buyMutation = useMutation({
    mutationFn: async (listingId: number) => {
      const res = await apiRequest('POST', `/api/brain-marketplace/${listingId}/buy`, {});
      return res.json();
    },
    onSuccess: (data: any) => {
      toast({
        title: 'Purchase complete',
        description: data.strategyClone
          ? `Your own copy of "${data.strategyClone.name}" is now in Strategy Studio — deploy it to Shadow or to your own accounts.`
          : `${data.tradesImported} trades merged into your brain.`,
      });
      queryClient.invalidateQueries({ queryKey: ['/api/brain-marketplace'] });
      queryClient.invalidateQueries({ queryKey: ['/api/brain-marketplace/my-purchases'] });
      queryClient.invalidateQueries({ queryKey: ['/api/wallet/balance'] });
    },
    onError: (error: Error) => {
      toast({ title: 'Purchase failed', description: error.message, variant: 'destructive' });
    },
  });

  const subscribeMutation = useMutation({
    mutationFn: async (listingId: number) => {
      const res = await apiRequest('POST', `/api/brain-marketplace/${listingId}/subscribe`, {});
      return res.json();
    },
    onSuccess: (data: any) => {
      toast({
        title: data.alreadyOwned ? 'Already owned' : data.resumed ? 'Subscription resumed' : 'Subscribed',
        description: data.alreadyOwned
          ? 'You already own this listing outright — no subscription needed.'
          : data.strategyClone
            ? `Your own copy of "${data.strategyClone.name}" is now in Strategy Studio — deploy it to Shadow or to your own accounts.`
            : data.resumed
              ? 'Renewals are back on. Your access continues without a gap.'
              : 'First month charged. It renews every 30 days until you cancel.',
      });
      queryClient.invalidateQueries({ queryKey: ['/api/brain-marketplace'] });
      queryClient.invalidateQueries({ queryKey: ['/api/brain-marketplace/my-subscriptions'] });
      queryClient.invalidateQueries({ queryKey: ['/api/brain-marketplace/my-purchases'] });
      queryClient.invalidateQueries({ queryKey: ['/api/wallet/balance'] });
    },
    onError: (error: Error) => {
      toast({ title: 'Subscription failed', description: error.message, variant: 'destructive' });
    },
  });

  const cancelSubscriptionMutation = useMutation({
    mutationFn: async (subscriptionId: number) => {
      const res = await apiRequest('POST', `/api/brain-marketplace/subscriptions/${subscriptionId}/cancel`, {});
      return res.json();
    },
    onSuccess: () => {
      toast({ title: 'Subscription cancelled', description: 'No more charges. Your access runs to the end of the period you already paid for.' });
      queryClient.invalidateQueries({ queryKey: ['/api/brain-marketplace'] });
      queryClient.invalidateQueries({ queryKey: ['/api/brain-marketplace/my-subscriptions'] });
    },
    onError: (error: Error) => {
      toast({ title: 'Could not cancel', description: error.message, variant: 'destructive' });
    },
  });

  return (
    <div className="min-h-screen bg-background p-4 md:p-8">
      <div className="max-w-6xl mx-auto space-y-8">
        <div>
          <h1 className="text-4xl font-bold flex items-center gap-3">
            <Brain className="w-8 h-8 text-purple-500" /> Brain Data Marketplace
          </h1>
          <p className="text-muted-foreground mt-2">
            Buy or sell trade history for VEDD tokens — a copy merges into your own AI learning brain. Your own data is never lost when you sell.
          </p>
        </div>

        {/* Live brain visualization — pulse speed/density scales with real
            marketplace activity (total trades + sales across listings), so
            it's a genuine (if loose) reflection of how much is flowing
            through the network right now, not just decoration. */}
        <Card className="overflow-hidden border-purple-500/20">
          <CardContent className="p-0 relative h-64 md:h-80">
            <BrainVisualization3D
              intensity={0.6 + Math.min(1.9, (listings.reduce((s, l) => s + l.tradeCount + l.purchaseCount * 5, 0)) / 400)}
            />
            <div className="absolute bottom-3 left-4 right-4 flex items-center justify-between pointer-events-none">
              <span className="text-xs font-semibold text-purple-200/80 bg-black/30 backdrop-blur-sm rounded-full px-3 py-1">
                Live neural activity — {listings.length} brain{listings.length === 1 ? '' : 's'} active
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Sell your data */}
        <Card>
          <CardHeader>
            <CardTitle>Sell Your Brain Data</CardTitle>
            <CardDescription>List a snapshot of your trade history. Buyers get a copy — you keep yours.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {(['forex', 'tradelocker', 'kalshi', 'options', 'fx_models'] as const).map(cat => (
                <button
                  key={cat}
                  onClick={() => setSellCategory(cat)}
                  className={`flex-1 basis-[calc(50%-0.25rem)] sm:basis-0 text-sm font-semibold rounded-lg px-3 py-2 border transition-colors ${
                    sellCategory === cat ? 'bg-purple-500/15 border-purple-500 text-purple-400' : 'border-border text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {CATEGORY_LABEL[cat]}
                </button>
              ))}
            </div>
            <Input
              placeholder="Pairs to include (optional, comma-separated — e.g. EURUSD, USDJPY). Leave blank for all pairs."
              value={symbolsInput}
              onChange={e => setSymbolsInput(e.target.value)}
            />
            <p className="text-xs text-muted-foreground -mt-2">
              Scoping to specific pairs lets you sell multiple, separate brains at once (e.g. an EURUSD-only brain and a USDJPY-only brain). Re-listing the same pair scope updates that brain with your latest trades instead of creating a duplicate.
            </p>

            {sellCategory === 'fx_models' && (
              <div className="rounded-lg border p-3 space-y-3">
                <p className="text-xs text-muted-foreground">
                  Sell what your Model 1 (range) and Model 2 (trend) have proven in the current system: resolved ideas with their outcome, day type, session and reasoning. Only scopes with at least 20 current-system ideas and a positive average R can be listed, and a higher mastery score raises the suggested price. Buyers' copies feed their own models and can't be resold — and a purchased slice that clears the same bar as your own can qualify the buyer's own new trades, under their live switch, their daily limits, and every safety check.
                </p>
                <div>
                  <p className="text-xs font-semibold mb-1.5">Engine</p>
                  <div className="flex flex-wrap gap-2">
                    {([['fx', 'FX models'], ['crypto', 'Crypto models']] as const).map(([v, label]) => (
                      <button key={v} onClick={() => setFxEngine(v)} className={`text-xs font-semibold rounded-lg px-3 py-1.5 border transition-colors ${fxEngine === v ? 'bg-purple-500/15 border-purple-500 text-purple-400' : 'border-border text-muted-foreground hover:text-foreground'}`}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-xs font-semibold mb-1.5">Model</p>
                  <div className="flex flex-wrap gap-2">
                    {([['', 'Both'], ['M1', 'Model 1 · Range'], ['M2', 'Model 2 · Trend']] as const).map(([v, label]) => (
                      <button key={v || 'both'} onClick={() => setFxModel(v)} className={`text-xs font-semibold rounded-lg px-3 py-1.5 border transition-colors ${fxModel === v ? 'bg-purple-500/15 border-purple-500 text-purple-400' : 'border-border text-muted-foreground hover:text-foreground'}`}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="text-xs font-semibold mb-1.5">Day type</p>
                  <div className="flex flex-wrap gap-2">
                    {([['', 'Any'], ['range', 'Range days'], ['trend', 'Trend days'], ['mixed', 'Mixed days']] as const).map(([v, label]) => (
                      <button key={v || 'any'} onClick={() => setFxDay(v)} className={`text-xs font-semibold rounded-lg px-3 py-1.5 border transition-colors ${fxDay === v ? 'bg-purple-500/15 border-purple-500 text-purple-400' : 'border-border text-muted-foreground hover:text-foreground'}`}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {sellCategory === 'forex' && (
              <div className="flex items-start gap-2 rounded-lg border p-3">
                <Checkbox
                  id="include-manual-trades"
                  checked={includeManualTrades}
                  onCheckedChange={c => setIncludeManualTrades(c === true)}
                  className="mt-0.5"
                />
                <label htmlFor="include-manual-trades" className="text-sm cursor-pointer">
                  <span className="font-semibold">Include my manually-logged trades</span>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Off by default — your discretionary (manually entered) trades live separately from AI-confirmed trades. Turning this on blends them into this brain, and buyers will see it's marked as including manual trades.
                  </p>
                </label>
              </div>
            )}

            {!preview?.eligible ? (
              sellCategory === 'fx_models' ? (
                <p className="text-sm text-muted-foreground">
                  {preview?.reason === 'no positive edge yet'
                    ? `This scope isn't profitable yet (avg ${(preview?.avgR ?? 0).toFixed(2)}R over ${preview?.tradeCount ?? 0} ideas, ${preview?.masteryLevel ?? 'Learning'}). Only models with a proven edge can be sold.`
                    : `You need at least ${preview?.minTradesRequired ?? 20} resolved model ideas in ${formatScope(symbols.length ? symbols : null)} to list (you have ${preview?.tradeCount ?? 0}).`}
                </p>
              ) : (
              <p className="text-sm text-muted-foreground">
                You need at least {preview?.minTradesRequired ?? 10} completed trades{symbols.length ? ` on ${symbols.join('/')}` : ''} to list this brain (you have {preview?.tradeCount ?? 0}).
              </p>
              )
            ) : (
              <>
                {sellCategory === 'fx_models' && preview.masteryLevel && (
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <Badge variant="outline" className="border-purple-500/40 text-purple-400">{preview.masteryLevel}</Badge>
                    <span className="text-muted-foreground">Mastery {preview.masteryScore}/100 · avg {(preview.avgR ?? 0) >= 0 ? '+' : ''}{(preview.avgR ?? 0).toFixed(2)}R per idea</span>
                    {preview.epoch != null && <span className="text-muted-foreground">· Current system record (epoch {preview.epoch})</span>}
                  </div>
                )}
                {sellCategory === 'fx_models' && formatPropSim(preview.marketplaceProof) && (
                  <p className="text-xs text-muted-foreground">{formatPropSim(preview.marketplaceProof)}</p>
                )}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                  <div className="bg-secondary/50 rounded p-2 text-center"><p className="text-muted-foreground">Trades</p><p className="font-bold">{preview.tradeCount}</p></div>
                  <div className="bg-secondary/50 rounded p-2 text-center"><p className="text-muted-foreground">Pairs</p><p className="font-bold">{preview.distinctPairs}</p></div>
                  <div className="bg-secondary/50 rounded p-2 text-center"><p className="text-muted-foreground">Age</p><p className="font-bold">{preview.ageDays}d</p></div>
                  <div className="bg-secondary/50 rounded p-2 text-center"><p className="text-muted-foreground">Suggested</p><p className="font-bold">{preview.suggestedPriceVedd} VEDD</p></div>
                </div>
                <Input placeholder="Listing title, e.g. 'EURUSD London-session swing setups'" value={title} onChange={e => setTitle(e.target.value)} />
                <Textarea placeholder="Description (optional)" value={description} onChange={e => setDescription(e.target.value)} />
                <Input
                  placeholder={`Price in VEDD (suggested: ${preview.suggestedPriceVedd})`}
                  type="number"
                  value={customPrice}
                  onChange={e => setCustomPrice(e.target.value)}
                />
                <div>
                  <Input
                    placeholder="Optional: monthly subscription price in VEDD (leave blank for one-time sales only)"
                    type="number"
                    value={monthlyPrice}
                    onChange={e => setMonthlyPrice(e.target.value)}
                  />
                  <p className="text-xs text-muted-foreground mt-1">
                    Subscribers pay this every 30 days and get the same copy a buyer gets. The full amount goes to you — the marketplace takes no cut. Changing the price later only affects new subscribers; existing subscribers keep the price they signed up at.
                  </p>
                </div>
                <Button onClick={() => listMutation.mutate()} disabled={!title || listMutation.isPending}>
                  {listMutation.isPending ? 'Saving…' : editingExisting ? 'Update This Brain' : 'List My Data'}
                </Button>
              </>
            )}

            {myActiveListingsForCategory.length > 0 && (
              <div className="pt-2 space-y-2">
                <p className="text-xs font-bold text-muted-foreground uppercase tracking-wide">Your Active Brains — {CATEGORY_LABEL[sellCategory]}</p>
                {myActiveListingsForCategory.map(l => (
                  <div key={l.id} className="rounded-lg border p-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-semibold text-sm truncate">{l.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {formatScope(l.symbolFilter)} · {l.tradeCount} {l.sourceCategory === 'fx_models' ? 'ideas' : 'trades'}{l.includesManualTrades ? ' (incl. manual)' : ''}{l.marketplaceProof ? ` · ${l.marketplaceProof.proofType === 'shadow' ? 'Proven in shadow' : 'Proven live'}` : ''} · {l.priceVedd} VEDD{l.priceVeddMonthly ? ` · or ${l.priceVeddMonthly} VEDD/month` : ''} · {l.purchaseCount} sold ({l.purchaseCount * l.priceVedd} VEDD earned)
                      </p>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => deactivateMutation.mutate(l.id)} disabled={deactivateMutation.isPending}>
                      Retire
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* My subscriptions */}
        {mySubscriptions && mySubscriptions.subscriptionsEnabled && (mySubscriptions.asBuyer.length > 0 || mySubscriptions.asSeller.length > 0) && (
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><RefreshCw className="w-5 h-5 text-purple-500" /> My Subscriptions</CardTitle>
              <CardDescription>
                Subscriptions charge your VEDD wallet every 30 days and pay the seller the full amount — the marketplace takes no cut.
                Cancel any time; your access runs to the end of the period you already paid for. If a payment fails, we retry daily for 3 days before the subscription ends.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {mySubscriptions.asBuyer.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-muted-foreground uppercase tracking-wide">You're subscribed to</p>
                  {mySubscriptions.asBuyer.map(s => (
                    <div key={s.id} className="rounded-lg border p-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-sm truncate">{s.listingTitle}</p>
                        <p className="text-xs text-muted-foreground">
                          {s.priceVeddMonthly} VEDD/month · {SUBSCRIPTION_STATUS_LABEL[s.status] ?? s.status}
                          {s.status === 'active' && <> · next charge {formatDate(s.nextChargeAt)}</>}
                          {s.status === 'past_due' && <> · retrying daily · access until {formatDate(s.paidThroughAt)}</>}
                          {s.status === 'cancelled' && <> · access until {formatDate(s.paidThroughAt)}</>}
                          {s.status === 'lapsed' && <> · ended {formatDate(s.paidThroughAt)}</>}
                        </p>
                      </div>
                      {(s.status === 'active' || s.status === 'past_due') && (
                        <Button size="sm" variant="outline" onClick={() => cancelSubscriptionMutation.mutate(s.id)} disabled={cancelSubscriptionMutation.isPending}>
                          <XCircle className="w-4 h-4 mr-1" /> Cancel
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {mySubscriptions.asSeller.length > 0 && (
                <div className="space-y-2">
                  <p className="text-xs font-bold text-muted-foreground uppercase tracking-wide">Subscribers to your listings</p>
                  {mySubscriptions.asSeller.map(s => (
                    <div key={s.listingId} className="rounded-lg border p-3 flex items-center justify-between gap-3">
                      <p className="font-semibold text-sm truncate">{s.listingTitle}</p>
                      <p className="text-sm text-muted-foreground whitespace-nowrap">
                        {s.activeSubscribers} subscriber{s.activeSubscribers === 1 ? '' : 's'} · {s.monthlyVedd} VEDD/month
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Browse */}
        <div>
          <h2 className="text-2xl font-bold mb-4">Browse Listings</h2>
          {isLoading ? (
            <p className="text-center text-muted-foreground py-8">Loading marketplace…</p>
          ) : listings.filter(l => !l.isOwnListing).length === 0 ? (
            <Card><CardContent className="pt-12 text-center"><p className="text-muted-foreground">No listings available yet</p></CardContent></Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {listings.filter(l => !l.isOwnListing).map(listing => (
                <Card key={listing.id} className="hover:shadow-lg transition-shadow">
                  <CardHeader>
                    <div className="flex flex-wrap gap-1 mb-1">
                      <Badge variant="outline" className="w-fit text-xs">{CATEGORY_LABEL[listing.sourceCategory] ?? 'Forex / MT5 Brain'}</Badge>
                      {listing.symbolFilter?.length ? (
                        <Badge variant="outline" className="w-fit text-xs border-purple-500/40 text-purple-400">{formatScope(listing.symbolFilter)}</Badge>
                      ) : null}
                      {listing.includesManualTrades && (
                        <Badge variant="outline" className="w-fit text-xs border-amber-500/40 text-amber-400">Includes manual trades</Badge>
                      )}
                    </div>
                    <CardTitle className="text-lg">{listing.title}</CardTitle>
                    <CardDescription>by {listing.sellerUsername}</CardDescription>
                    {listing.description && <p className="text-sm text-muted-foreground mt-2">{listing.description}</p>}
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <ProofBlock listing={listing} />
                    <div className="grid grid-cols-2 gap-3 text-sm">
                      <div className="bg-secondary/50 rounded p-2 flex items-center gap-2">
                        <TrendingUp className="w-4 h-4 text-amber-500" />
                        <div><p className="text-muted-foreground text-xs">Trades</p><p className="font-bold">{listing.tradeCount}</p></div>
                      </div>
                      <div className="bg-secondary/50 rounded p-2 flex items-center gap-2">
                        <Target className="w-4 h-4 text-blue-500" />
                        <div><p className="text-muted-foreground text-xs">Pairs</p><p className="font-bold">{listing.distinctPairs}</p></div>
                      </div>
                      <div className="bg-secondary/50 rounded p-2 flex items-center gap-2">
                        <Calendar className="w-4 h-4 text-green-500" />
                        <div><p className="text-muted-foreground text-xs">Age</p><p className="font-bold">{listing.ageDays}d</p></div>
                      </div>
                      <div className="bg-secondary/50 rounded p-2">
                        <p className="text-muted-foreground text-xs">Win Rate</p>
                        <p className="font-bold">{listing.winRate != null ? `${(listing.winRate * 100).toFixed(0)}%` : 'N/A'}</p>
                      </div>
                    </div>
                    <div className="flex items-center justify-between">
                      <Badge variant="secondary" className="text-base px-3 py-1">{listing.priceVedd} VEDD</Badge>
                      <span className="text-xs text-muted-foreground">{listing.purchaseCount} sold</span>
                    </div>
                    <Button
                      className="w-full"
                      onClick={() => buyMutation.mutate(listing.id)}
                      disabled={buyMutation.isPending || listing.alreadyPurchased || myBalance < listing.priceVedd}
                      title={myBalance < listing.priceVedd ? 'Insufficient VEDD balance' : undefined}
                    >
                      {listing.alreadyPurchased ? (
                        <><Check className="w-4 h-4 mr-2" /> Owned</>
                      ) : (
                        <><ShoppingCart className="w-4 h-4 mr-2" /> Buy for {listing.priceVedd} VEDD</>
                      )}
                    </Button>
                    {!!listing.priceVeddMonthly && listing.priceVeddMonthly > 0 && !listing.alreadyPurchased && (
                      listing.hasActiveSubscription ? (
                        <p className="text-xs text-center text-purple-300 flex items-center justify-center gap-1.5">
                          <RefreshCw className="w-3.5 h-3.5" /> Subscribed — {listing.priceVeddMonthly} VEDD/month
                        </p>
                      ) : (
                        <Button
                          className="w-full"
                          variant="outline"
                          onClick={() => subscribeMutation.mutate(listing.id)}
                          disabled={subscribeMutation.isPending || myBalance < listing.priceVeddMonthly}
                          title={myBalance < listing.priceVeddMonthly ? 'Insufficient VEDD balance' : undefined}
                        >
                          <RefreshCw className="w-4 h-4 mr-2" /> or {listing.priceVeddMonthly} VEDD/month — Subscribe
                        </Button>
                      )
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
