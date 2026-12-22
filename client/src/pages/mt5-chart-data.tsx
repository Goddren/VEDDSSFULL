import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch, FeatureToggle } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { 
  ArrowLeft,
  Activity,
  AlertCircle,
  AlertTriangle,
  RefreshCw,
  Copy,
  Download,
  Key,
  Zap,
  CheckCircle,
  XCircle,
  Clock,
  Plus,
  Trash2,
  TrendingUp,
  BarChart3,
  Layers,
  Target,
  Shield,
  BookOpen,
  Brain,
  Lightbulb,
  Calendar,
  Search,
  Power,
  ChevronRight,
  Newspaper,
  Radio,
  ChevronDown,
} from "lucide-react";
import { motion } from "framer-motion";
import { ConnectedPairs } from "@/components/mt5/connected-pairs";
import { NewsAlerts } from "@/components/mt5/news-alerts";


type ReversalAlert = {
  tradeId: number;
  symbol: string;
  tradeDirection: string;
  newSignal: string;
  confidence: number;
  reversalStrength: string;
  timeframe: string;
  analysisTime: string;
  message: string;
};

type ReversalData = {
  reversals: ReversalAlert[];
  totalReversals: number;
  openTradesCount: number;
  message: string;
};

type TradeHistoryAnalysis = {
  symbol: string;
  totalTrades: number;
  completedTrades: number;
  wins: number;
  losses: number;
  winRate: number;
  patterns: Array<{ type: string; description: string; severity: string }>;
  worstHour: { hour: number; losses: number } | null;
  worstDay: { day: string; losses: number } | null;
  directionStats: { BUY: number; SELL: number };
  maxLossStreak: number;
  message?: string;
};

type PropFirmSettings = {
  enabled: boolean;
  dailyDrawdownLimit: number;
  maxDrawdownLimit: number;
  dailyLossLimit: number;
  maxLotSize: number;
  maxOpenTrades: number;
  noTradingDuringNews: boolean;
  stopLossRequired: boolean;
  minRiskRewardRatio: number;
  notes: string;
};

type EASettings = {
  symbol: string;
  directionBias: 'BOTH' | 'BUY_ONLY' | 'SELL_ONLY';
  hoursToAvoid: number[];
  daysToAvoid: string[];
  recommendedTimeframes: string[];
  tradeOnNewCandle: boolean;
  maxTradesPerDay: number;
  minConfidenceLevel: number;
  notes: string;
  propFirmSettings?: PropFirmSettings;
};

type StrategyImprovement = {
  symbol: string;
  winRate: number;
  totalTrades: number;
  recommendations: string[];
  eaSettings?: EASettings;
  rawAnalysis?: string;
};

type EALearningRec = {
  symbol: string;
  totalTrades: number;
  winRate: number;
  avgWinPL: number;
  avgLossPL: number;
  directionBias: number;
  directionBiasLabel: string;
  avoidHours: number[];
  avoidDays: string[];
  suggestedSettings: Record<string, any>;
};

type EALearningData = {
  hasData: boolean;
  message?: string;
  analyzedTrades?: number;
  lastUpdated?: string;
  recommendations?: Record<string, EALearningRec>;
  closedTradesCount?: number;
};

function useSectionToggle(pageKey: string, key: string, defaultOpen = true) {
  const [open, setOpen] = useState<boolean>(() => {
    const saved = localStorage.getItem(`${pageKey}_section_${key}`);
    return saved !== null ? saved === 'true' : defaultOpen;
  });
  const toggle = () => setOpen(prev => {
    localStorage.setItem(`${pageKey}_section_${key}`, String(!prev));
    return !prev;
  });
  return [open, toggle] as const;
}

function TradeHistoryLearning() {
  const { toast } = useToast();
  const [symbol, setSymbol] = useState('');
  const [searchedSymbol, setSearchedSymbol] = useState('');
  const [showTradeHistory, toggleTradeHistory] = useSectionToggle("mt5data", "trade_history", true);

  // Fetch EA-synced learning recommendations from MT5
  const { data: eaLearning } = useQuery<EALearningData>({
    queryKey: ['/api/mt5/learning-recommendations'],
    refetchInterval: 30000,
  });
  
  const { data: analysis, isLoading: analysisLoading, refetch: refetchAnalysis } = useQuery<TradeHistoryAnalysis>({
    queryKey: ['/api/trade-history-learning', searchedSymbol],
    queryFn: async () => {
      const res = await fetch(`/api/trade-history-learning/${searchedSymbol}`, { credentials: 'include' });
      if (!res.ok) throw new Error('Failed to fetch analysis');
      return res.json();
    },
    enabled: !!searchedSymbol,
  });
  
  const improveMutation = useMutation({
    mutationFn: async (sym: string) => {
      const res = await apiRequest('POST', `/api/trade-history-learning/${sym}/improve`);
      return res.json() as Promise<StrategyImprovement>;
    },
    onError: (error: Error) => {
      toast({
        title: "Analysis Failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const clearLearningMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest('DELETE', '/api/mt5/learning-recommendations');
      return res.json();
    },
    onSuccess: () => {
      toast({
        title: "Learning Data Cleared",
        description: "Trade history learning data has been reset. Waiting for new trades.",
      });
      setSearchedSymbol('');
      queryClient.invalidateQueries({ queryKey: ['/api/mt5/learning-recommendations'] });
      queryClient.invalidateQueries({ queryKey: ['/api/trade-history-learning'] });
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to Clear",
        description: error.message,
        variant: "destructive",
      });
    },
  });
  
  const handleSearch = () => {
    if (symbol.trim()) {
      setSearchedSymbol(symbol.trim().toUpperCase());
    }
  };
  
  const getSeverityColor = (severity: string) => {
    switch (severity) {
      case 'CRITICAL': return 'bg-red-900/50 text-red-400 border-red-500';
      case 'HIGH': return 'bg-orange-900/50 text-orange-400 border-orange-500';
      case 'MEDIUM': return 'bg-yellow-900/50 text-yellow-400 border-yellow-500';
      default: return 'bg-gray-800 text-gray-400 border-gray-600';
    }
  };
  
  return (
    <Card className="bg-gray-900/50 border-gold/20">
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="flex items-center gap-2 text-gold">
            <Brain className="w-5 h-5" />
            Trade History Learning
          </CardTitle>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="border-gray-600 text-gray-400 hover:text-white hover:border-gray-500"
              onClick={() => clearLearningMutation.mutate()}
              disabled={clearLearningMutation.isPending}
            >
              {clearLearningMutation.isPending ? (
                <RefreshCw className="w-4 h-4 animate-spin mr-1" />
              ) : (
                <Trash2 className="w-4 h-4 mr-1" />
              )}
              Clear Data
            </Button>
            <button onClick={toggleTradeHistory} className="text-gray-500 hover:text-white transition-colors">
              <ChevronDown className={`h-4 w-4 transition-transform ${showTradeHistory ? '' : '-rotate-90'}`} />
            </button>
          </div>
        </div>
        <CardDescription>
          Analyze your past trades by pair to identify patterns and generate AI strategy improvements
        </CardDescription>
      </CardHeader>
      {showTradeHistory && <CardContent className="space-y-4">
        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
            <Input
              placeholder="Enter symbol (e.g. XAUUSD, BTCUSD)"
              value={symbol}
              onChange={(e) => setSymbol(e.target.value.toUpperCase())}
              onKeyDown={(e) => e.key === 'Enter' && handleSearch()}
              className="pl-10 bg-gray-800/50 border-gray-700 text-white"
            />
          </div>
          <Button onClick={handleSearch} disabled={!symbol.trim() || analysisLoading}>
            {analysisLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : 'Analyze'}
          </Button>
        </div>
        
        {analysis && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-4"
          >
            {analysis.message ? (
              <div className="text-center py-6 text-gray-400">
                <AlertCircle className="w-8 h-8 mx-auto mb-2 text-yellow-500/50" />
                <p>{analysis.message}</p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="bg-gray-800/50 rounded-lg p-3 text-center">
                    <div className="text-2xl font-bold text-white">{analysis.completedTrades}</div>
                    <div className="text-xs text-gray-500">Total Trades</div>
                  </div>
                  <div className="bg-gray-800/50 rounded-lg p-3 text-center">
                    <div className={`text-2xl font-bold ${analysis.winRate >= 50 ? 'text-green-400' : 'text-red-400'}`}>
                      {analysis.winRate}%
                    </div>
                    <div className="text-xs text-gray-500">Win Rate</div>
                  </div>
                  <div className="bg-green-900/30 rounded-lg p-3 text-center">
                    <div className="text-2xl font-bold text-green-400">{analysis.wins}</div>
                    <div className="text-xs text-gray-500">Wins</div>
                  </div>
                  <div className="bg-red-900/30 rounded-lg p-3 text-center">
                    <div className="text-2xl font-bold text-red-400">{analysis.losses}</div>
                    <div className="text-xs text-gray-500">Losses</div>
                  </div>
                </div>
                
                {analysis.patterns.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-sm font-medium text-white flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-yellow-500" />
                      Loss Patterns Detected
                    </h4>
                    <div className="space-y-2">
                      {analysis.patterns.map((pattern, i) => (
                        <div key={i} className={`p-3 rounded-lg border ${getSeverityColor(pattern.severity)}`}>
                          <div className="flex items-center justify-between">
                            <span className="text-sm">{pattern.description}</span>
                            <Badge className={getSeverityColor(pattern.severity)}>
                              {pattern.severity}
                            </Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                
                <div className="grid grid-cols-2 gap-3">
                  {analysis.worstHour && (
                    <div className="bg-gray-800/50 rounded-lg p-3">
                      <div className="flex items-center gap-2 mb-1">
                        <Clock className="w-4 h-4 text-yellow-500" />
                        <span className="text-xs text-gray-400">Worst Trading Hour</span>
                      </div>
                      <div className="text-lg font-bold text-white">{analysis.worstHour.hour}:00</div>
                      <div className="text-xs text-red-400">{analysis.worstHour.losses} losses</div>
                    </div>
                  )}
                  {analysis.worstDay && (
                    <div className="bg-gray-800/50 rounded-lg p-3">
                      <div className="flex items-center gap-2 mb-1">
                        <Calendar className="w-4 h-4 text-yellow-500" />
                        <span className="text-xs text-gray-400">Worst Day</span>
                      </div>
                      <div className="text-lg font-bold text-white">{analysis.worstDay.day}</div>
                      <div className="text-xs text-red-400">{analysis.worstDay.losses} losses</div>
                    </div>
                  )}
                </div>
                
                {analysis.maxLossStreak > 0 && (
                  <div className="bg-red-900/20 border border-red-500/30 rounded-lg p-3">
                    <div className="text-sm text-red-400">
                      Max Losing Streak: <span className="font-bold">{analysis.maxLossStreak} trades</span>
                    </div>
                  </div>
                )}
                
                <Button
                  className="w-full bg-gold hover:bg-gold/90 text-black"
                  onClick={() => improveMutation.mutate(analysis.symbol)}
                  disabled={improveMutation.isPending}
                >
                  {improveMutation.isPending ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin mr-2" />
                      Generating AI Strategy...
                    </>
                  ) : (
                    <>
                      <Lightbulb className="w-4 h-4 mr-2" />
                      Generate AI Strategy Improvements
                    </>
                  )}
                </Button>
                
                {improveMutation.data && (
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="bg-gradient-to-br from-gold/10 to-gold/5 border border-gold/30 rounded-lg p-4"
                  >
                    <h4 className="text-sm font-medium text-gold flex items-center gap-2 mb-3">
                      <Lightbulb className="w-4 h-4" />
                      AI Strategy Recommendations for {improveMutation.data.symbol}
                    </h4>
                    <div className="space-y-2">
                      {improveMutation.data.recommendations.map((rec, i) => (
                        <div key={i} className="flex items-start gap-2 text-sm text-gray-300">
                          <CheckCircle className="w-4 h-4 text-green-500 mt-0.5 flex-shrink-0" />
                          <span>{rec}</span>
                        </div>
                      ))}
                    </div>
                    
                    {improveMutation.data.eaSettings && (
                      <div className="mt-4 pt-4 border-t border-gold/20">
                        <h4 className="text-sm font-medium text-white flex items-center gap-2 mb-3">
                          <Target className="w-4 h-4 text-amber-400" />
                          Recommended EA Settings for {improveMutation.data.symbol}
                        </h4>
                        <div className="grid grid-cols-2 gap-3 text-sm">
                          <div className="bg-gray-800/50 rounded p-2">
                            <div className="text-gray-500 text-xs">Direction Bias</div>
                            <div className={`font-medium ${
                              improveMutation.data.eaSettings.directionBias === 'BUY_ONLY' ? 'text-green-400' :
                              improveMutation.data.eaSettings.directionBias === 'SELL_ONLY' ? 'text-red-400' : 'text-white'
                            }`}>
                              {improveMutation.data.eaSettings.directionBias.replace('_', ' ')}
                            </div>
                          </div>
                          <div className="bg-gray-800/50 rounded p-2">
                            <div className="text-gray-500 text-xs">Min Confidence</div>
                            <div className="font-medium text-white">{improveMutation.data.eaSettings.minConfidenceLevel}%</div>
                          </div>
                          <div className="bg-gray-800/50 rounded p-2">
                            <div className="text-gray-500 text-xs">Max Trades/Day</div>
                            <div className="font-medium text-white">{improveMutation.data.eaSettings.maxTradesPerDay}</div>
                          </div>
                          <div className="bg-gray-800/50 rounded p-2">
                            <div className="text-gray-500 text-xs">Trade on New Candle</div>
                            <div className="font-medium text-green-400">
                              {improveMutation.data.eaSettings.tradeOnNewCandle ? 'Yes' : 'No'}
                            </div>
                          </div>
                        </div>
                        
                        {improveMutation.data.eaSettings.hoursToAvoid.length > 0 && (
                          <div className="mt-3 bg-red-900/20 border border-red-500/30 rounded p-2">
                            <div className="text-xs text-red-400 flex items-center gap-1 mb-1">
                              <AlertCircle className="w-3 h-3" />
                              Avoid Trading at These Hours
                            </div>
                            <div className="text-white text-sm font-medium">
                              {improveMutation.data.eaSettings.hoursToAvoid.map(h => `${h}:00`).join(', ')}
                            </div>
                          </div>
                        )}
                        
                        {improveMutation.data.eaSettings.daysToAvoid.length > 0 && (
                          <div className="mt-2 bg-orange-900/20 border border-orange-500/30 rounded p-2">
                            <div className="text-xs text-orange-400 flex items-center gap-1 mb-1">
                              <Calendar className="w-3 h-3" />
                              Avoid Trading on These Days
                            </div>
                            <div className="text-white text-sm font-medium">
                              {improveMutation.data.eaSettings.daysToAvoid.join(', ')}
                            </div>
                          </div>
                        )}
                        
                        <Button
                          size="sm"
                          variant="outline"
                          className="w-full mt-3 border-gold/50 text-gold hover:bg-gold/10"
                          onClick={() => {
                            const settings = improveMutation.data?.eaSettings;
                            if (!settings) return;
                            const dayMap: { [key: string]: number } = { 'Sun': 0, 'Mon': 1, 'Tue': 2, 'Wed': 3, 'Thu': 4, 'Fri': 5, 'Sat': 6 };
                            const daysNumeric = settings.daysToAvoid.map(d => dayMap[d] ?? d).join(', ');
                            const propFirm = settings.propFirmSettings;
                            const text = `VEDD AI Recommended EA Settings for ${settings.symbol}
================================================
Generated from ${improveMutation.data?.totalTrades} trades (${improveMutation.data?.winRate}% win rate)

DIRECTION FILTER:
${settings.directionBias === 'BUY_ONLY' ? '✓ Only take BUY signals (avoid SELL - too many losses)' : 
  settings.directionBias === 'SELL_ONLY' ? '✓ Only take SELL signals (avoid BUY - too many losses)' : 
  '✓ Trade both directions'}

TIME FILTERS:
${settings.hoursToAvoid.length > 0 ? `✗ Avoid trading at hours: ${settings.hoursToAvoid.map(h => h + ':00').join(', ')}` : '✓ No specific hours to avoid'}
${settings.daysToAvoid.length > 0 ? `✗ Avoid trading on: ${settings.daysToAvoid.join(', ')} (Day indices: ${daysNumeric})` : '✓ No specific days to avoid'}

RISK SETTINGS:
• Minimum AI Confidence: ${settings.minConfidenceLevel}%
• Maximum Trades Per Day: ${settings.maxTradesPerDay}
• Trade on New Candle: ${settings.tradeOnNewCandle ? 'Yes (recommended)' : 'No'}

${propFirm ? `PROP FIRM COMPLIANCE:
• Daily Drawdown Limit: ${propFirm.dailyDrawdownLimit}%
• Max Total Drawdown: ${propFirm.maxDrawdownLimit}%
• Daily Loss Limit: ${propFirm.dailyLossLimit}%
• Max Lot Size: ${propFirm.maxLotSize}
• Max Open Trades: ${propFirm.maxOpenTrades}
• Avoid News Trading: ${propFirm.noTradingDuringNews ? 'Yes' : 'No'}
• Stop Loss Required: ${propFirm.stopLossRequired ? 'Yes' : 'No'}
• Min Risk:Reward: 1:${propFirm.minRiskRewardRatio}` : ''}

APPLY THESE SETTINGS:
1. Open your MT5 Chart Data EA settings
2. Set direction filter based on recommendation above
3. Avoid trading during the hours/days listed
4. Set minimum confidence to ${settings.minConfidenceLevel}%
5. Limit daily trades to ${settings.maxTradesPerDay}
${propFirm ? '6. Enable prop firm mode and set drawdown limits' : ''}

${settings.notes}`;
                            navigator.clipboard.writeText(text);
                            toast({
                              title: "EA Settings Copied!",
                              description: "Settings summary copied. Apply these to your EA configuration.",
                            });
                          }}
                        >
                          <Copy className="w-4 h-4 mr-2" />
                          Copy EA Settings Summary
                        </Button>
                        
                        {improveMutation.data.eaSettings.propFirmSettings && (
                          <div className="mt-4 pt-4 border-t border-blue-500/30">
                            <h4 className="text-sm font-medium text-blue-400 flex items-center gap-2 mb-3">
                              <Shield className="w-4 h-4" />
                              Prop Firm Compliance Settings
                            </h4>
                            <p className="text-xs text-gray-400 mb-3">
                              Conservative settings designed for FTMO, MyForexFunds, and similar prop firm challenges.
                            </p>
                            <div className="grid grid-cols-2 gap-2 text-sm">
                              <div className="bg-blue-900/20 border border-blue-500/20 rounded p-2">
                                <div className="text-gray-500 text-xs">Daily Drawdown Limit</div>
                                <div className="font-medium text-blue-400">
                                  {improveMutation.data.eaSettings.propFirmSettings.dailyDrawdownLimit}%
                                </div>
                              </div>
                              <div className="bg-blue-900/20 border border-blue-500/20 rounded p-2">
                                <div className="text-gray-500 text-xs">Max Total Drawdown</div>
                                <div className="font-medium text-blue-400">
                                  {improveMutation.data.eaSettings.propFirmSettings.maxDrawdownLimit}%
                                </div>
                              </div>
                              <div className="bg-blue-900/20 border border-blue-500/20 rounded p-2">
                                <div className="text-gray-500 text-xs">Daily Loss Limit</div>
                                <div className="font-medium text-orange-400">
                                  {improveMutation.data.eaSettings.propFirmSettings.dailyLossLimit}%
                                </div>
                              </div>
                              <div className="bg-blue-900/20 border border-blue-500/20 rounded p-2">
                                <div className="text-gray-500 text-xs">Max Lot Size</div>
                                <div className="font-medium text-white">
                                  {improveMutation.data.eaSettings.propFirmSettings.maxLotSize}
                                </div>
                              </div>
                              <div className="bg-blue-900/20 border border-blue-500/20 rounded p-2">
                                <div className="text-gray-500 text-xs">Max Open Trades</div>
                                <div className="font-medium text-white">
                                  {improveMutation.data.eaSettings.propFirmSettings.maxOpenTrades}
                                </div>
                              </div>
                              <div className="bg-blue-900/20 border border-blue-500/20 rounded p-2">
                                <div className="text-gray-500 text-xs">Min Risk:Reward</div>
                                <div className="font-medium text-green-400">
                                  1:{improveMutation.data.eaSettings.propFirmSettings.minRiskRewardRatio}
                                </div>
                              </div>
                            </div>
                            <div className="mt-2 flex gap-2">
                              <div className={`flex-1 text-center py-1.5 rounded text-xs ${
                                improveMutation.data.eaSettings.propFirmSettings.noTradingDuringNews 
                                  ? 'bg-green-900/30 border border-green-500/30 text-green-400' 
                                  : 'bg-gray-800/50 text-gray-500'
                              }`}>
                                {improveMutation.data.eaSettings.propFirmSettings.noTradingDuringNews ? '✓' : '✗'} No News Trading
                              </div>
                              <div className={`flex-1 text-center py-1.5 rounded text-xs ${
                                improveMutation.data.eaSettings.propFirmSettings.stopLossRequired 
                                  ? 'bg-green-900/30 border border-green-500/30 text-green-400' 
                                  : 'bg-gray-800/50 text-gray-500'
                              }`}>
                                {improveMutation.data.eaSettings.propFirmSettings.stopLossRequired ? '✓' : '✗'} Stop Loss Required
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </motion.div>
                )}
              </>
            )}
          </motion.div>
        )}
        
        {!analysis && !analysisLoading && (
          <div className="text-center py-8 text-gray-500">
            <Brain className="w-12 h-12 mx-auto mb-3 opacity-50" />
            <p className="text-sm">Enter a trading pair to analyze your trade history</p>
            <p className="text-xs mt-1">Example: XAUUSD, BTCUSD, EURUSD</p>
          </div>
        )}
        
        {/* EA-Synced Learning Recommendations */}
        {eaLearning?.hasData && eaLearning.recommendations && Object.keys(eaLearning.recommendations).length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="mt-6 pt-6 border-t border-gold/20"
          >
            <h4 className="text-sm font-medium text-gold flex items-center gap-2 mb-4">
              <Zap className="w-4 h-4" />
              MT5 Trade History - Live EA Settings Recommendations
              <Badge className="bg-green-500/20 text-green-400 text-xs ml-2">
                {eaLearning.closedTradesCount} trades synced
              </Badge>
            </h4>
            <p className="text-xs text-gray-400 mb-4">
              Based on your closed MT5 trades. Apply these settings directly to your EA inputs.
            </p>
            
            <div className="grid gap-4">
              {Object.values(eaLearning.recommendations).map((rec: EALearningRec) => (
                <div key={rec.symbol} className="bg-gray-800/50 border border-gray-700 rounded-lg p-4">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-white text-lg">{rec.symbol}</span>
                      <Badge className={rec.winRate >= 50 ? 'bg-green-500/20 text-green-400' : 'bg-red-500/20 text-red-400'}>
                        {rec.winRate}% Win Rate
                      </Badge>
                    </div>
                    <span className="text-xs text-gray-500">{rec.totalTrades} trades analyzed</span>
                  </div>
                  
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2 mb-3">
                    <div className="bg-gray-900/50 rounded p-2 text-center">
                      <div className="text-xs text-gray-500">Direction Bias</div>
                      <div className={`font-medium ${
                        rec.directionBias === 1 ? 'text-green-400' : 
                        rec.directionBias === 2 ? 'text-red-400' : 'text-white'
                      }`}>
                        {rec.directionBiasLabel}
                      </div>
                    </div>
                    <div className="bg-gray-900/50 rounded p-2 text-center">
                      <div className="text-xs text-gray-500">Avg Win</div>
                      <div className="font-medium text-green-400">${rec.avgWinPL.toFixed(2)}</div>
                    </div>
                    <div className="bg-gray-900/50 rounded p-2 text-center">
                      <div className="text-xs text-gray-500">Avg Loss</div>
                      <div className="font-medium text-red-400">-${rec.avgLossPL.toFixed(2)}</div>
                    </div>
                    <div className="bg-gray-900/50 rounded p-2 text-center">
                      <div className="text-xs text-gray-500">EA Setting</div>
                      <code className="font-mono text-gold text-xs">DIRECTION_BIAS={rec.directionBias}</code>
                    </div>
                  </div>
                  
                  {rec.avoidHours.length > 0 && (
                    <div className="bg-red-900/20 border border-red-500/30 rounded p-2 mb-2">
                      <div className="text-xs text-red-400 mb-1">Avoid Hours (high loss rate):</div>
                      <div className="flex flex-wrap gap-1">
                        {rec.avoidHours.map(h => (
                          <span key={h} className="bg-red-900/50 text-red-300 px-2 py-0.5 rounded text-xs">
                            {h}:00 → <code className="font-mono">AVOID_HOUR_{h}=true</code>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  
                  {rec.avoidDays.length > 0 && (
                    <div className="bg-orange-900/20 border border-orange-500/30 rounded p-2 mb-2">
                      <div className="text-xs text-orange-400 mb-1">Avoid Days:</div>
                      <div className="flex flex-wrap gap-1">
                        {rec.avoidDays.map(d => (
                          <span key={d} className="bg-orange-900/50 text-orange-300 px-2 py-0.5 rounded text-xs">
                            {d} → <code className="font-mono">AVOID_{d.toUpperCase()}=true</code>
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  
                  <Button
                    size="sm"
                    variant="outline"
                    className="w-full mt-2 border-gold/50 text-gold hover:bg-gold/10"
                    onClick={() => {
                      const settings = `EA Settings for ${rec.symbol}:
DIRECTION_BIAS = ${rec.directionBias} // ${rec.directionBiasLabel}
${rec.avoidHours.map(h => `AVOID_HOUR_${h} = true`).join('\n')}
${rec.avoidDays.map(d => `AVOID_${d.toUpperCase()} = true`).join('\n')}

Win Rate: ${rec.winRate}% from ${rec.totalTrades} trades`;
                      navigator.clipboard.writeText(settings);
                      toast({
                        title: "EA Settings Copied!",
                        description: `Settings for ${rec.symbol} copied to clipboard.`,
                      });
                    }}
                  >
                    <Copy className="w-4 h-4 mr-2" />
                    Copy {rec.symbol} EA Settings
                  </Button>
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </CardContent>}
    </Card>
  );
}

function ReversalAlertPanel() {
  const { toast } = useToast();
  const [clearedAlerts, setClearedAlerts] = useState<Set<number>>(new Set());
  const [lastRefresh, setLastRefresh] = useState<Date>(new Date());
  const [showReversalDetect, toggleReversalDetect] = useSectionToggle("mt5data", "reversal_detect", true);
  
  const { data: reversalData, isLoading, refetch } = useQuery<ReversalData>({
    queryKey: ['/api/reversal-alerts'],
    refetchInterval: 30000,
  });
  
  // Auto-refresh and clear old alerts after 15 minutes
  useEffect(() => {
    const interval = setInterval(() => {
      const now = new Date();
      const timeSinceRefresh = now.getTime() - lastRefresh.getTime();
      if (timeSinceRefresh >= 15 * 60 * 1000) {
        setClearedAlerts(new Set());
        setLastRefresh(now);
        refetch();
      }
    }, 60000);
    return () => clearInterval(interval);
  }, [lastRefresh, refetch]);
  
  // Filter out cleared alerts
  const visibleReversals = reversalData?.reversals?.filter(r => !clearedAlerts.has(r.tradeId)) || [];
  
  const handleClearAll = () => {
    if (reversalData?.reversals) {
      const ids = new Set(reversalData.reversals.map(r => r.tradeId));
      setClearedAlerts(ids);
      toast({ title: "Alerts Cleared", description: "All reversal alerts dismissed until next refresh" });
    }
  };
  
  const handleRefresh = () => {
    setClearedAlerts(new Set());
    setLastRefresh(new Date());
    refetch();
  };
  
  const getTimeSince = (isoTime: string) => {
    const mins = Math.floor((Date.now() - new Date(isoTime).getTime()) / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m ago`;
    return `${Math.floor(mins / 60)}h ${mins % 60}m ago`;
  };

  const flipTradeMutation = useMutation({
    mutationFn: async (data: { tradeId: number; symbol: string; currentDirection: string; newDirection: string }) => {
      const res = await apiRequest('POST', '/api/flip-trade', data);
      return res.json();
    },
    onSuccess: (data) => {
      toast({
        title: "Flip Trade Executed!",
        description: data.message,
      });
      refetch();
      queryClient.invalidateQueries({ queryKey: ['/api/ai-trade-accuracy'] });
      queryClient.invalidateQueries({ queryKey: ['/api/ai-trade-results'] });
    },
    onError: (error: Error) => {
      toast({
        title: "Flip Trade Failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const dismissAlertMutation = useMutation({
    mutationFn: async (tradeId: number) => {
      const res = await apiRequest('DELETE', `/api/ai-trade-results/${tradeId}`);
      return res.json();
    },
    onSuccess: () => {
      toast({
        title: "Alert Dismissed",
        description: "Trade removed from monitoring. Waiting for better signal.",
      });
      refetch();
      queryClient.invalidateQueries({ queryKey: ['/api/ai-trade-accuracy'] });
      queryClient.invalidateQueries({ queryKey: ['/api/ai-trade-results'] });
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to Dismiss",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const getStrengthColor = (strength: string) => {
    switch (strength) {
      case 'CRITICAL': return 'text-red-400 bg-red-900/30 border-red-500/50';
      case 'HIGH': return 'text-orange-400 bg-orange-900/30 border-orange-500/50';
      case 'MEDIUM': return 'text-yellow-400 bg-yellow-900/30 border-yellow-500/50';
      default: return 'text-blue-400 bg-blue-900/30 border-blue-500/50';
    }
  };

  const getStrengthIcon = (strength: string) => {
    switch (strength) {
      case 'CRITICAL': return <AlertCircle className="w-5 h-5 text-red-400 animate-pulse" />;
      case 'HIGH': return <AlertCircle className="w-5 h-5 text-orange-400" />;
      case 'MEDIUM': return <TrendingUp className="w-5 h-5 text-yellow-400" />;
      default: return <Activity className="w-5 h-5 text-blue-400" />;
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.2 }}
    >
      <Card className={`border-2 ${visibleReversals.length ? 'bg-gradient-to-br from-red-900/20 to-orange-900/20 border-red-500/40' : 'bg-gray-800/50 border-gray-700'}`}>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <CardTitle className="text-white flex items-center gap-2">
              <Zap className={`w-5 h-5 ${visibleReversals.length ? 'text-red-400 animate-pulse' : 'text-gray-400'}`} />
              Reversal Detection
              {visibleReversals.length ? (
                <Badge className="bg-red-500/20 text-red-400 border-red-500/30 animate-pulse">
                  {visibleReversals.length} Alert{visibleReversals.length > 1 ? 's' : ''}
                </Badge>
              ) : null}
              {reversalData?.totalReversals && reversalData.totalReversals > 7 && (
                <Badge className="bg-yellow-500/20 text-yellow-400 border-yellow-500/30 text-xs">
                  +{reversalData.totalReversals - 7} more
                </Badge>
              )}
            </CardTitle>
            <div className="flex items-center gap-1">
              {visibleReversals.length > 0 && (
                <Button variant="ghost" size="sm" onClick={handleClearAll} className="text-gray-400 hover:text-red-400">
                  <Trash2 className="w-4 h-4" />
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={handleRefresh}>
                <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
              </Button>
              <button onClick={toggleReversalDetect} className="text-gray-500 hover:text-white transition-colors">
                <ChevronDown className={`h-4 w-4 transition-transform ${showReversalDetect ? '' : '-rotate-90'}`} />
              </button>
            </div>
          </div>
          <CardDescription>
            Monitors for AI signal flips (auto-clears after 15 min)
          </CardDescription>
        </CardHeader>
        {showReversalDetect && <CardContent>
          {isLoading ? (
            <div className="flex items-center justify-center py-6">
              <RefreshCw className="w-6 h-6 animate-spin text-gray-400" />
            </div>
          ) : visibleReversals.length ? (
            <div className="space-y-3">
              {visibleReversals.map((alert, index) => (
                <motion.div
                  key={alert.tradeId}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: index * 0.1 }}
                  className={`p-4 rounded-lg border ${getStrengthColor(alert.reversalStrength)}`}
                >
                  <div className="flex items-start justify-between">
                    <div className="flex items-start gap-3">
                      {getStrengthIcon(alert.reversalStrength)}
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <span className="font-bold text-white">{alert.symbol}</span>
                          <Badge className="bg-gray-800 text-gray-300 text-xs">
                            {alert.timeframe}
                          </Badge>
                        </div>
                        <p className="text-sm text-gray-300 mb-2">{alert.message}</p>
                        <div className="flex items-center gap-4 text-xs">
                          <span className="text-gray-500">
                            Your Trade: <span className={alert.tradeDirection === 'BUY' ? 'text-green-400' : 'text-red-400'}>{alert.tradeDirection}</span>
                          </span>
                          <span className="text-gray-500">→</span>
                          <span className="text-gray-500">
                            AI Signal: <span className={alert.newSignal === 'BUY' ? 'text-green-400' : 'text-red-400'}>{alert.newSignal}</span>
                          </span>
                        </div>
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-2xl font-bold text-white">{alert.confidence}%</div>
                      <div className="text-xs text-gray-500 uppercase tracking-wide">AI Confidence</div>
                      <Badge className={`mt-1 text-xs ${getStrengthColor(alert.reversalStrength)}`}>
                        {alert.reversalStrength} REVERSAL
                      </Badge>
                    </div>
                  </div>
                  <div className="mt-3 pt-3 border-t border-gray-700/50 flex items-center justify-between">
                    <div className="text-xs text-gray-500">
                      <p>Flip to catch reversal & recover losses</p>
                      <p className="text-gray-600 flex items-center gap-1 mt-1">
                        <Clock className="w-3 h-3" /> Detected {getTimeSince(alert.analysisTime)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        className="border-gray-600 text-gray-400 hover:text-white hover:border-gray-500"
                        onClick={() => dismissAlertMutation.mutate(alert.tradeId)}
                        disabled={dismissAlertMutation.isPending}
                      >
                        {dismissAlertMutation.isPending ? (
                          <RefreshCw className="w-4 h-4 animate-spin" />
                        ) : (
                          <XCircle className="w-4 h-4" />
                        )}
                        <span className="ml-1 hidden sm:inline">Dismiss</span>
                      </Button>
                      <Button
                        size="sm"
                        className={`${alert.newSignal === 'BUY' ? 'bg-green-600 hover:bg-green-700' : 'bg-red-600 hover:bg-red-700'}`}
                        onClick={() => flipTradeMutation.mutate({
                          tradeId: alert.tradeId,
                          symbol: alert.symbol,
                          currentDirection: alert.tradeDirection,
                          newDirection: alert.newSignal
                        })}
                        disabled={flipTradeMutation.isPending}
                      >
                        {flipTradeMutation.isPending ? (
                          <RefreshCw className="w-4 h-4 animate-spin mr-1" />
                        ) : (
                          <Zap className="w-4 h-4 mr-1" />
                        )}
                        Flip to {alert.newSignal}
                      </Button>
                    </div>
                  </div>
                </motion.div>
              ))}
            </div>
          ) : (
            <div className="text-center py-6">
              <CheckCircle className="w-12 h-12 text-green-500/50 mx-auto mb-3" />
              <p className="text-green-400 font-medium">All Clear</p>
              <p className="text-gray-500 text-sm mt-1">
                {reversalData?.openTradesCount 
                  ? `Monitoring ${reversalData.openTradesCount} open trade(s) - no reversals detected`
                  : 'No open trades to monitor for reversals'
                }
              </p>
            </div>
          )}
        </CardContent>}
      </Card>
    </motion.div>
  );
}

type Mt5ApiToken = {
  id: number;
  userId: number;
  token: string;
  name: string;
  isActive: boolean;
  lastUsedAt: string | null;
  signalCount: number;
  createdAt: string;
};

type ConnectionStatus = {
  connected: boolean;
  lastSeen?: string;
  secondsAgo?: number;
  symbol?: string;
  timeframe?: string;
  broker?: string;
  candleCount?: number;
  message?: string;
};

type BrokerAccount = {
  connected: boolean;
  lastUpdated?: string;
  secondsAgo?: number;
  broker?: string;
  balance: number;
  equity: number;
  margin: number;
  freeMargin: number;
  profit: number;
  credit: number;
  currency: string;
  accountNumber: number;
  accountName: string;
  server: string;
  leverage: number;
  marginLevel: number;
  dailyPnL: number;
  dailyPnLPercent: number;
  openPositions: number;
  pendingOrders: number;
  buyPositions: number;
  sellPositions: number;
  totalBuyLots: number;
  totalSellLots: number;
  unrealizedProfit: number;
};

type AccountData = BrokerAccount & {
  accounts?: BrokerAccount[];
  totalAccounts?: number;
  message?: string;
};

function BreakoutLiveStatus() {
  const { toast } = useToast();
  const { data: globalBreakout } = useQuery<{ enabled: boolean }>({
    queryKey: ['/api/mt5/breakout-global'],
  });

  const toggleGlobalBreakout = useMutation({
    mutationFn: async (enabled: boolean) => {
      const res = await apiRequest('POST', '/api/mt5/breakout-global', { enabled });
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['/api/mt5/breakout-global'] });
      queryClient.invalidateQueries({ queryKey: ['/api/mt5/breakout-status'] });
      toast({
        title: data.enabled ? "Breakout Strategy ON" : "Breakout Strategy OFF",
        description: data.message,
      });
    },
  });

  const { data, isLoading } = useQuery<{
    serverTime: string;
    serverTimeUTC: string;
    isWeekend: boolean;
    currentWindow: {
      session: string;
      minutesSinceOpen: number;
      minutesRemaining: number;
      openTime: string;
      preSessionRange: string;
      preSessionHours: number;
    } | null;
    nextSession: {
      session: string;
      minutesUntilOpen: number;
      openTime: string;
      preSessionRange: string;
      preSessionHours: number;
    } | null;
    pairStatuses: Array<{
      symbol: string;
      timeframe: string;
      updatedAt: string | null;
      ageSeconds: number | null;
      isBreakoutWindow: boolean;
      session: string;
      minutesSinceOpen: number;
      breakoutDetected: boolean;
      breakoutDirection: string;
      breakoutStrength: string;
      priceVsRange: string;
      breakoutDistance: number;
      volumeConfirmed: boolean;
      signal: string;
      preSessionRange: { high: number; low: number; range: number };
      breakoutEnabled: boolean;
    }>;
  }>({
    queryKey: ['/api/mt5/breakout-status'],
    refetchInterval: 15000,
  });

  const toggleMutation = useMutation({
    mutationFn: async ({ symbol, enabled }: { symbol: string; enabled: boolean }) => {
      await apiRequest('POST', '/api/mt5/breakout-settings', { symbol, enabled });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/mt5/breakout-status'] });
    },
  });

  if (isLoading) {
    return (
      <Card className="bg-gradient-to-br from-amber-900/20 to-yellow-900/20 border-amber-500/20">
        <CardContent className="p-5">
          <div className="flex items-center gap-2 text-gray-400">
            <RefreshCw className="w-4 h-4 animate-spin" />
            <span className="text-sm">Loading breakout status...</span>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (!data) return null;

  const sessionColor = (name: string) => {
    if (name === 'LONDON') return 'blue';
    if (name === 'NEW_YORK') return 'green';
    return 'purple';
  };

  const strengthColor = (s: string) => {
    if (s === 'STRONG') return 'text-green-400';
    if (s === 'MODERATE') return 'text-yellow-400';
    if (s === 'WEAK') return 'text-orange-400';
    return 'text-gray-400';
  };

  const strengthBg = (s: string) => {
    if (s === 'STRONG') return 'bg-green-500/20 border-green-500/30';
    if (s === 'MODERATE') return 'bg-yellow-500/20 border-yellow-500/30';
    if (s === 'WEAK') return 'bg-orange-500/20 border-orange-500/30';
    return 'bg-gray-500/20 border-gray-500/30';
  };

  const formatMinutes = (m: number) => {
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    const mins = m % 60;
    return mins > 0 ? `${h}h ${mins}m` : `${h}h`;
  };

  const isGlobalOn = globalBreakout?.enabled !== false;

  return (
    <Card className={`bg-gradient-to-br border transition-all duration-300 ${
      isGlobalOn 
        ? 'from-amber-900/20 to-yellow-900/20 border-amber-500/20' 
        : 'from-gray-900/20 to-gray-800/20 border-gray-700/30 opacity-75'
    }`}>
      <CardContent className="p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className="relative">
              <Activity className={`w-5 h-5 ${isGlobalOn ? 'text-amber-400' : 'text-gray-500'}`} />
              {isGlobalOn && (
                <div className={`absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full ${data.currentWindow ? 'bg-green-400 animate-pulse' : 'bg-gray-500'}`} />
              )}
            </div>
            <div>
              <h3 className={`font-semibold ${isGlobalOn ? 'text-white' : 'text-gray-500'}`}>Breakout Strategy</h3>
              <p className="text-[10px] text-gray-500">{isGlobalOn ? 'Detecting session open breakouts' : 'Strategy paused'}</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <Clock className="w-3.5 h-3.5 text-gray-500" />
              <span className="text-xs text-gray-500">{data.serverTimeUTC}</span>
            </div>
            <FeatureToggle
              checked={isGlobalOn}
              onCheckedChange={(checked) => toggleGlobalBreakout.mutate(checked)}
              activeColor="amber"
              size="md"
              showLabel
              activeLabel="ON"
              inactiveLabel="OFF"
              disabled={toggleGlobalBreakout.isPending}
            />
          </div>
        </div>

        {!isGlobalOn ? (
          <div className="rounded-lg bg-gray-800/40 border border-gray-700/30 p-4 text-center">
            <Activity className="w-8 h-8 text-gray-600 mx-auto mb-2" />
            <p className="text-sm text-gray-400">Breakout strategy is turned off</p>
            <p className="text-xs text-gray-600 mt-1">Toggle the switch above to enable session breakout detection</p>
          </div>
        ) : data.isWeekend ? (
          <div className="rounded-lg bg-gray-800/60 border border-gray-700/50 p-4 text-center">
            <Calendar className="w-8 h-8 text-gray-600 mx-auto mb-2" />
            <p className="text-sm text-gray-400">Markets are closed for the weekend</p>
            <p className="text-xs text-gray-600 mt-1">Breakout detection resumes on Monday</p>
          </div>
        ) : (
          <>
            {data.currentWindow ? (
              <div className="rounded-lg bg-amber-900/30 border border-amber-500/30 p-3 mb-3">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <div className={`w-2.5 h-2.5 rounded-full animate-pulse ${sessionColor(data.currentWindow.session) === 'blue' ? 'bg-blue-400' : sessionColor(data.currentWindow.session) === 'green' ? 'bg-green-400' : 'bg-purple-400'}`} />
                    <span className="text-sm font-medium text-white">{data.currentWindow.session} Breakout Window</span>
                    <Badge className="bg-green-500/20 text-green-400 text-[10px]">LIVE</Badge>
                  </div>
                  <span className="text-xs text-amber-400 font-medium">{data.currentWindow.minutesRemaining}m left</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div className="p-1.5 rounded bg-gray-900/50 text-center">
                    <p className="text-[10px] text-gray-500">Opened</p>
                    <p className="text-xs text-gray-300">{data.currentWindow.openTime}</p>
                  </div>
                  <div className="p-1.5 rounded bg-gray-900/50 text-center">
                    <p className="text-[10px] text-gray-500">Elapsed</p>
                    <p className="text-xs text-gray-300">{data.currentWindow.minutesSinceOpen}m ago</p>
                  </div>
                  <div className="p-1.5 rounded bg-gray-900/50 text-center">
                    <p className="text-[10px] text-gray-500">Pre-Range</p>
                    <p className="text-xs text-gray-300">{data.currentWindow.preSessionHours}h</p>
                  </div>
                </div>
              </div>
            ) : data.nextSession ? (
              <div className="rounded-lg bg-gray-800/60 border border-gray-700/50 p-3 mb-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Clock className="w-4 h-4 text-gray-500" />
                    <span className="text-sm text-gray-400">Next breakout window</span>
                  </div>
                  <Badge variant="outline" className="text-gray-400 border-gray-600 text-[10px]">
                    {data.nextSession.session} in {formatMinutes(data.nextSession.minutesUntilOpen)}
                  </Badge>
                </div>
                <p className="text-xs text-gray-600 mt-1.5 ml-6">Opens at {data.nextSession.openTime} (pre-session: {data.nextSession.preSessionRange})</p>
              </div>
            ) : null}

            {data.pairStatuses.length > 0 ? (
              <div className="space-y-2">
                <p className="text-xs text-gray-500 uppercase tracking-wider font-medium">Breakout Detection Per Pair</p>
                {data.pairStatuses.map((pair) => (
                  <div key={`${pair.symbol}-${pair.timeframe}`} className={`rounded-lg border p-3 ${!pair.breakoutEnabled ? 'bg-gray-800/20 border-gray-700/20 opacity-60' : pair.breakoutDetected ? strengthBg(pair.breakoutStrength) : 'bg-gray-800/40 border-gray-700/40'}`}>
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-white">{pair.symbol}</span>
                        {pair.timeframe !== 'N/A' && (
                          <Badge variant="outline" className="text-gray-400 border-gray-600 text-[10px]">{pair.timeframe}</Badge>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        {pair.breakoutEnabled && pair.breakoutDetected ? (
                          <div className="flex items-center gap-1.5">
                            <Badge className={`text-[10px] ${pair.breakoutDirection === 'BULLISH' ? 'bg-green-500/20 text-green-400' : 'bg-red-500/20 text-red-400'}`}>
                              {pair.breakoutDirection}
                            </Badge>
                            <Badge className={`text-[10px] ${strengthBg(pair.breakoutStrength)}`}>
                              <span className={strengthColor(pair.breakoutStrength)}>{pair.breakoutStrength}</span>
                            </Badge>
                            {pair.volumeConfirmed && (
                              <Badge className="bg-cyan-500/20 text-cyan-400 text-[10px]">VOL</Badge>
                            )}
                          </div>
                        ) : pair.breakoutEnabled ? (
                          <span className="text-xs text-gray-500">{pair.isBreakoutWindow ? 'No breakout' : pair.updatedAt ? 'Outside window' : 'Awaiting data'}</span>
                        ) : (
                          <span className="text-xs text-gray-600">Disabled</span>
                        )}
                        <Switch
                          checked={pair.breakoutEnabled}
                          onCheckedChange={(checked) => toggleMutation.mutate({ symbol: pair.symbol, enabled: checked })}
                          className="scale-75"
                        />
                      </div>
                    </div>
                    {pair.breakoutEnabled && pair.breakoutDetected && (
                      <div className="grid grid-cols-3 gap-2 mt-2">
                        <div className="p-1.5 rounded bg-gray-900/60 text-center">
                          <p className="text-[10px] text-gray-500">Range H</p>
                          <p className="text-xs text-gray-300">{pair.preSessionRange.high.toFixed(5)}</p>
                        </div>
                        <div className="p-1.5 rounded bg-gray-900/60 text-center">
                          <p className="text-[10px] text-gray-500">Range L</p>
                          <p className="text-xs text-gray-300">{pair.preSessionRange.low.toFixed(5)}</p>
                        </div>
                        <div className="p-1.5 rounded bg-gray-900/60 text-center">
                          <p className="text-[10px] text-gray-500">Distance</p>
                          <p className="text-xs text-gray-300">{pair.breakoutDistance.toFixed(5)}</p>
                        </div>
                      </div>
                    )}
                    <p className="text-[11px] text-gray-500 mt-1.5">{pair.priceVsRange}</p>
                    {pair.ageSeconds != null && <p className="text-[10px] text-gray-600 mt-0.5">{pair.ageSeconds}s ago</p>}
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-lg bg-gray-800/40 border border-gray-700/30 p-3 text-center">
                <Zap className="w-5 h-5 text-gray-600 mx-auto mb-1" />
                <p className="text-xs text-gray-500">No active pair data yet</p>
                <p className="text-[11px] text-gray-600 mt-0.5">Connect your MT5 EA to see live breakout detection</p>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

// ── MT5 Connected Terminals card ─────────────────────────────────────────────
interface MT5Account {
  alias: string;
  label: string;
  accountNumber: string;
  lastSeen: number;
  receiveSignals: boolean;
  online?: boolean;
}

function MT5AccountsCard() {
  const { toast } = useToast();

  const { data, isLoading, refetch } = useQuery<{ accounts: MT5Account[] }>({
    queryKey: ["/api/mt5-accounts"],
    refetchInterval: 30000,
  });

  const toggleMutation = useMutation({
    mutationFn: async ({ alias, receiveSignals }: { alias: string; receiveSignals: boolean }) => {
      const res = await apiRequest("PATCH", `/api/mt5-accounts/${encodeURIComponent(alias)}`, { receiveSignals });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/mt5-accounts"] });
    },
    onError: () => toast({ title: "Failed to update account", variant: "destructive" }),
  });

  const accounts = data?.accounts || [];

  return (
    <Card className="bg-gradient-to-r from-gray-900/60 to-gray-800/40 border-gray-700/50">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-white text-xl flex items-center gap-3">
              <Radio className="w-6 h-6 text-blue-400" />
              Connected MT5 Terminals
            </CardTitle>
            <CardDescription>Each terminal running the Combined EA appears here automatically</CardDescription>
          </div>
          <Button variant="outline" size="sm" className="border-gray-600 text-gray-300 hover:bg-gray-800" onClick={() => refetch()}>
            <RefreshCw className="w-4 h-4 mr-1" />
            Refresh
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <div className="text-center py-8 text-gray-500">Loading terminals…</div>
        ) : accounts.length === 0 ? (
          <div className="rounded-xl bg-gray-900/50 border border-gray-700/30 p-8 text-center">
            <Radio className="w-8 h-8 text-gray-600 mx-auto mb-3" />
            <p className="text-gray-400 font-medium">No MT5 terminals connected yet</p>
            <p className="text-gray-500 text-sm mt-1">Install the Combined EA and it will appear here within 30 seconds</p>
          </div>
        ) : (
          <div className="space-y-3">
            {accounts.map((acc) => (
              <div
                key={acc.alias}
                className="flex items-center justify-between p-4 rounded-xl bg-gray-900/50 border border-gray-700/30 hover:border-gray-600/50 transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className={`w-2.5 h-2.5 rounded-full ${acc.online ? "bg-green-400 shadow-[0_0_6px_rgba(74,222,128,0.6)]" : "bg-gray-600"}`} />
                  <div>
                    <p className="text-white font-semibold text-sm">{acc.label || acc.alias}</p>
                    <p className="text-gray-500 text-xs">
                      Alias: <code className="text-gray-400">{acc.alias}</code>
                      {acc.accountNumber ? ` · Account #${acc.accountNumber}` : ""}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <div className="text-right">
                    <p className="text-xs text-gray-500">
                      {acc.online
                        ? <span className="text-green-400">● Online</span>
                        : <span className="text-gray-500">Last seen {new Date(acc.lastSeen).toLocaleTimeString()}</span>
                      }
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-gray-400">Receive Signals</span>
                    <Switch
                      checked={acc.receiveSignals}
                      onCheckedChange={(val) => toggleMutation.mutate({ alias: acc.alias, receiveSignals: val })}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export default function MT5ChartDataPage() {
  const { toast } = useToast();
  const [newTokenName, setNewTokenName] = useState("");
  const [newlyCreatedToken, setNewlyCreatedToken] = useState<Mt5ApiToken | null>(null);

  const [showAiFeed, toggleAiFeed] = useSectionToggle("mt5data", "ai_feed", true);
  const [showAccountBalance, toggleAccountBalance] = useSectionToggle("mt5data", "account_balance", true);
  const [showSetupStep1, toggleSetupStep1] = useSectionToggle("mt5data", "setup_step1", false);
  const [showMultiTf, toggleMultiTf] = useSectionToggle("mt5data", "multi_tf", false);

  const copyToClipboard = (text: string, label = "Copied!") => {
    navigator.clipboard.writeText(text);
    toast({ title: label, description: "Copied to clipboard" });
  };

  const { data: mt5Tokens = [], isLoading: tokensLoading } = useQuery<Mt5ApiToken[]>({
    queryKey: ['/api/mt5-tokens'],
  });

  const { data: mt5ConnectionStatus, refetch: refetchConnectionStatus } = useQuery<ConnectionStatus>({
    queryKey: ['/api/mt5/connection-status'],
    refetchInterval: 30000,
  });

  const { data: accountData, refetch: refetchAccountData } = useQuery<AccountData>({
    queryKey: ['/api/mt5/account-data'],
    refetchInterval: 10000,
  });

  const { data: aiConfirmationSetting } = useQuery<{ enabled: boolean; aiMinConfidence: number }>({
    queryKey: ['/api/ai-vision-confirmation'],
  });

  const { data: ictStrategySetting } = useQuery<{ enabled: boolean }>({
    queryKey: ['/api/ict-strategy-setting'],
    enabled: aiConfirmationSetting?.enabled || false,
  });

  const { data: smcStrategySetting } = useQuery<{ enabled: boolean }>({
    queryKey: ['/api/smc-strategy-setting'],
    enabled: aiConfirmationSetting?.enabled || false,
  });

  const { data: propFirmModeSetting } = useQuery<{ enabled: boolean }>({
    queryKey: ['/api/prop-firm-mode'],
    enabled: aiConfirmationSetting?.enabled || false,
  });

  const { data: breakoutModeSetting } = useQuery<{ enabled: boolean }>({
    queryKey: ['/api/breakout-mode'],
    enabled: aiConfirmationSetting?.enabled || false,
  });

  const { data: trailingStopSetting } = useQuery<{ enabled: boolean }>({
    queryKey: ['/api/trailing-stop-setting'],
    enabled: aiConfirmationSetting?.enabled || false,
  });

  const { data: adaptiveRegimeSetting } = useQuery<{ enabled: boolean }>({
    queryKey: ['/api/adaptive-regime-setting'],
    enabled: aiConfirmationSetting?.enabled || false,
  });

  const adaptiveRegimeMutation = useMutation({
    mutationFn: async (enabled: boolean) => {
      const res = await apiRequest('POST', '/api/adaptive-regime-setting', { enabled });
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/adaptive-regime-setting'] });
    },
  });

  const { data: connectedPairsData } = useQuery<{ activePairs: Array<{ symbol: string }> }>({
    queryKey: ['/api/mt5/connected-pairs'],
    refetchInterval: 30000,
  });
  const firstActiveSymbol = connectedPairsData?.activePairs?.[0]?.symbol;

  const { data: eaEnabledData } = useQuery<{ enabled: boolean }>({
    queryKey: ['/api/mt5/ea-enabled'],
  });

  const toggleEaMutation = useMutation({
    mutationFn: async (enabled: boolean) => {
      const res = await apiRequest('POST', '/api/mt5/ea-enabled', { enabled });
      return res.json();
    },
    onSuccess: (data: { enabled: boolean }) => {
      queryClient.invalidateQueries({ queryKey: ['/api/mt5/ea-enabled'] });
      toast({
        title: data.enabled ? 'EA Enabled' : 'EA Disabled',
        description: data.enabled 
          ? 'Your EA will resume sending data and receiving signals' 
          : 'Your EA is now paused — no trades will be processed',
      });
    },
  });

  interface AiConfirmationLog {
    id: number;
    timestamp: string;
    symbol: string;
    timeframe: string;
    proposedSignal: string;
    proposedConfidence: number;
    proposedEntry?: number;
    proposedSL?: number;
    proposedTP?: number;
    aiDecision: 'APPROVED' | 'REJECTED' | 'ADJUSTED' | 'AI_OVERRIDE' | 'ERROR' | 'ADVISORY_OVERRIDE';
    aiDirection: string;
    aiConfidence: number;
    reasoning: string;
    adjustedEntry?: number;
    adjustedSL?: number;
    adjustedTP?: number;
    modelUsed: string;
    newsSentiment?: string;
    newsScore?: number;
    newsHeadlines?: string[];
    upcomingEvents?: Array<{ event: string; impact: string; time: string }>;
    newsConflict?: boolean;
    veddSSAIActive?: boolean;
    veddSSAIPlanMatch?: {
      direction: string;
      session: string;
      confidence: number;
      lotSize: number;
      entryCondition: string;
    } | null;
    breakoutActive?: boolean;
    breakoutDetected?: boolean;
    breakoutDirection?: string;
    breakoutStrength?: string;
    trailRecommendation?: 'TIGHT' | 'STANDARD' | 'WIDE' | 'AGGRESSIVE' | 'NONE';
    recommendedTrailPips?: number | null;
    ictMacroValid?: boolean;
    ictMacroReason?: string;
    ictAutoModified?: boolean;
    smcVerdict?: 'CONFIRM' | 'REQUIRE_BETTER_PRICE' | 'PASS' | null;
    smcQuality?: 'HIGH' | 'MEDIUM' | 'LOW' | null;
    smcReason?: string;
    propFirmVerdict?: 'SAFE' | 'WARNING' | 'BLOCK';
    propFirmReason?: string;
    newsBlocked?: boolean;
  }

  const { data: aiConfirmationLogs = [] } = useQuery<AiConfirmationLog[]>({
    queryKey: ['/api/ai-confirmation-logs'],
    refetchInterval: 15000,
    enabled: aiConfirmationSetting?.enabled || false,
  });

  const toggleAiConfirmationMutation = useMutation({
    mutationFn: async (enabled: boolean) => {
      const res = await apiRequest('POST', '/api/ai-vision-confirmation', { enabled });
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['/api/ai-vision-confirmation'] });
      toast({ 
        title: data.enabled ? "AI Confirmation Enabled" : "AI Confirmation Disabled", 
        description: data.enabled 
          ? "AI will review trade signals before execution for a second opinion." 
          : "Trades will execute based on indicator analysis only."
      });
    },
  });

  const toggleICTStrategyMutation = useMutation({
    mutationFn: async (enabled: boolean) => {
      const res = await apiRequest('POST', '/api/ict-strategy-setting', { enabled });
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['/api/ict-strategy-setting'] });
      toast({
        title: data.enabled ? 'ICT Framework Enabled' : 'ICT Framework Disabled',
        description: data.enabled
          ? 'AI will validate trades against ICT macro windows, PD zones, stop hunts, and CRT patterns.'
          : 'ICT framework checks disabled.',
      });
    },
  });

  const toggleSMCStrategyMutation = useMutation({
    mutationFn: async (enabled: boolean) => {
      const res = await apiRequest('POST', '/api/smc-strategy-setting', { enabled });
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['/api/smc-strategy-setting'] });
      toast({
        title: data.enabled ? 'SMC Analysis Enabled' : 'SMC Analysis Disabled',
        description: data.enabled
          ? 'AI will evaluate BOS/CHOCH structure, Fair Value Gaps, Order Blocks, liquidity pools, and Wyckoff phases.'
          : 'Smart Money Concepts analysis disabled.',
      });
    },
  });

  const togglePropFirmModeMutation = useMutation({
    mutationFn: async (enabled: boolean) => {
      const res = await apiRequest('POST', '/api/prop-firm-mode', { enabled });
      return res.json();
    },
    onSuccess: (data: { enabled: boolean }) => {
      queryClient.invalidateQueries({ queryKey: ['/api/prop-firm-mode'] });
      toast({
        title: data.enabled ? 'Prop Firm Mode Enabled' : 'Prop Firm Mode Disabled',
        description: data.enabled
          ? 'AI will now apply strict prop firm rules: news blocks, drawdown guards, and R:R enforcement.'
          : 'Prop firm mode off — standard confirmation rules apply.',
      });
    },
  });

  const toggleBreakoutModeMutation = useMutation({
    mutationFn: async (enabled: boolean) => {
      const res = await apiRequest('POST', '/api/breakout-mode', { enabled });
      return res.json();
    },
    onSuccess: (data: { breakoutMode: boolean; ict: boolean; smc: boolean; trailingStop: boolean }) => {
      queryClient.invalidateQueries({ queryKey: ['/api/breakout-mode'] });
      queryClient.invalidateQueries({ queryKey: ['/api/ict-strategy-setting'] });
      queryClient.invalidateQueries({ queryKey: ['/api/smc-strategy-setting'] });
      queryClient.invalidateQueries({ queryKey: ['/api/trailing-stop-setting'] });
      toast({
        title: data.breakoutMode ? 'Breakout Master Mode Activated' : 'Breakout Master Mode Deactivated',
        description: data.breakoutMode
          ? 'Breakout engine now active — 7 strategies running. ICT, SMC & trailing stop auto-paused.'
          : 'Standard AI confirmation restored. Previous ICT/SMC/trailing stop settings recovered.',
      });
    },
  });

  const toggleTrailingStopMutation = useMutation({
    mutationFn: async (enabled: boolean) => {
      const res = await apiRequest('POST', '/api/trailing-stop-setting', { enabled });
      return res.json();
    },
    onSuccess: (data: { enabled: boolean }) => {
      queryClient.invalidateQueries({ queryKey: ['/api/trailing-stop-setting'] });
      toast({
        title: data.enabled ? 'Trailing Stop Enabled' : 'Trailing Stop Disabled',
        description: data.enabled
          ? 'AI will apply dynamic trailing stops to all confirmed trades.'
          : 'Fixed TP only — no trailing stop will be applied.',
      });
    },
  });

  const updateAiMinConfidenceMutation = useMutation({
    mutationFn: async (aiMinConfidence: number) => {
      const res = await apiRequest('POST', '/api/ai-vision-confirmation', { 
        enabled: aiConfirmationSetting?.enabled ?? false,
        aiMinConfidence 
      });
      return res.json();
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['/api/ai-vision-confirmation'] });
      toast({ 
        title: "AI Confidence Threshold Updated", 
        description: `AI must be at least ${data.aiMinConfidence}% confident for trades to execute.`
      });
    },
  });

  const createTokenMutation = useMutation({
    mutationFn: async (name: string) => {
      const res = await apiRequest('POST', '/api/mt5-tokens', { name });
      return res.json();
    },
    onSuccess: (data) => {
      setNewlyCreatedToken(data);
      setNewTokenName("");
      queryClient.invalidateQueries({ queryKey: ['/api/mt5-tokens'] });
      toast({ title: "Token Created!", description: "Copy this token now - it won't be shown again!" });
    },
    onError: (error: Error) => {
      toast({ title: "Error", description: error.message, variant: "destructive" });
    },
  });

  const deleteTokenMutation = useMutation({
    mutationFn: async (id: number) => {
      await apiRequest('DELETE', `/api/mt5-tokens/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/mt5-tokens'] });
      toast({ title: "Token Deleted" });
    },
  });

  const apiUrl = `${window.location.origin}/api/mt5/chart-data`;
  const baseUrl = window.location.origin;

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-900 via-gray-800 to-gray-900 p-6">
      <div className="max-w-6xl mx-auto space-y-8">
        <div className="flex items-center gap-4">
          <Link href="/webhooks">
            <Button variant="ghost" size="sm">
              <ArrowLeft className="w-4 h-4 mr-2" />
              Back to Webhooks
            </Button>
          </Link>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="text-center space-y-4"
        >
          <div className="inline-flex items-center gap-3 px-6 py-3 rounded-full bg-gradient-to-r from-green-500/20 to-teal-500/20 border border-green-500/30">
            <BarChart3 className="w-8 h-8 text-green-400" />
            <h1 className="text-3xl font-bold text-white">MT5 Chart Data EA</h1>
            <Badge className="bg-green-500/20 text-green-400">v3.71</Badge>
          </div>
          <p className="text-gray-400 text-lg max-w-2xl mx-auto">
            Stream live chart data from MetaTrader 5 to VEDD AI for real-time analysis with multi-timeframe support
          </p>
        </motion.div>

        <Card className={`border-2 ${mt5ConnectionStatus?.connected ? 'border-green-500/50 bg-green-900/20' : 'border-gray-700 bg-gray-800/50'}`}>
          <CardContent className="p-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <div className={`w-4 h-4 rounded-full ${mt5ConnectionStatus?.connected ? 'bg-green-500 animate-pulse' : 'bg-gray-500'}`} />
                <div>
                  <h3 className={`text-xl font-bold ${mt5ConnectionStatus?.connected ? 'text-green-400' : 'text-gray-400'}`}>
                    {mt5ConnectionStatus?.connected ? 'MT5 Connected' : 'MT5 Not Connected'}
                  </h3>
                  <p className="text-gray-400">
                    {mt5ConnectionStatus?.connected 
                      ? `${mt5ConnectionStatus.symbol} ${mt5ConnectionStatus.timeframe} from ${mt5ConnectionStatus.broker}`
                      : 'Start the Chart Data EA on your MT5 terminal to connect'
                    }
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                {mt5ConnectionStatus?.connected && mt5ConnectionStatus.secondsAgo !== undefined && (
                  <Badge className="bg-green-500/20 text-green-400 border-green-500/30">
                    <Activity className="w-3 h-3 mr-1" />
                    {mt5ConnectionStatus.secondsAgo < 60 
                      ? `${mt5ConnectionStatus.secondsAgo}s ago`
                      : `${Math.floor(mt5ConnectionStatus.secondsAgo / 60)}m ago`
                    }
                  </Badge>
                )}
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-gray-800/80 border border-gray-700">
                  <span className={`text-xs font-medium ${eaEnabledData?.enabled !== false ? 'text-green-400' : 'text-red-400'}`}>
                    EA {eaEnabledData?.enabled !== false ? 'ON' : 'OFF'}
                  </span>
                  <Switch
                    checked={eaEnabledData?.enabled !== false}
                    onCheckedChange={(checked) => toggleEaMutation.mutate(checked)}
                    disabled={toggleEaMutation.isPending}
                  />
                </div>
                <Button variant="outline" size="sm" onClick={() => refetchConnectionStatus()}>
                  <RefreshCw className="w-4 h-4" />
                </Button>
              </div>
            </div>
            {eaEnabledData?.enabled === false && (
              <div className="mt-4 pt-4 border-t border-red-700/50">
                <p className="text-sm text-red-400 font-medium flex items-center gap-2">
                  <Power className="w-4 h-4" />
                  EA is turned OFF — no trades will be processed. Toggle the switch above to resume.
                </p>
              </div>
            )}
            {mt5ConnectionStatus?.connected && eaEnabledData?.enabled !== false && (
              <div className="mt-4 pt-4 border-t border-gray-700/50">
                <p className="text-sm text-green-300">
                  Hey G, VEDD AI is receiving live data from your chart! Analysis updates appear in your MT5 Experts tab.
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        {/* VEDD SS AI Link */}
        <Link href="/weekly-strategy">
          <Card className="border border-amber-500/30 bg-gradient-to-r from-amber-900/20 to-orange-900/20 hover:border-amber-500/50 transition-all cursor-pointer">
            <CardContent className="p-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Target className="w-6 h-6 text-amber-400" />
                <div>
                  <h3 className="text-white font-semibold">VEDD SS AI</h3>
                  <p className="text-gray-400 text-xs">Set a profit goal — AI builds a plan using your trade history & confidence grades</p>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-amber-400" />
            </CardContent>
          </Card>
        </Link>

        {/* Connected Pairs Display */}
        <ConnectedPairs />

        {/* News & Economic Events Alerts */}
        <NewsAlerts symbol={firstActiveSymbol} />

        {/* Live Breakout Status */}
        <BreakoutLiveStatus />

        {/* Market Open Breakout Strategy */}
        <Card className="bg-gradient-to-br from-amber-900/30 to-orange-900/30 border-amber-500/30">
          <CardContent className="p-5">
            <div className="flex items-start gap-3 mb-4">
              <div className="p-2 rounded-lg bg-amber-500/20 mt-0.5">
                <TrendingUp className="w-5 h-5 text-amber-400" />
              </div>
              <div className="flex-1">
                <h3 className="font-semibold text-white flex items-center gap-2">
                  Market Open Breakout Strategy
                  <Badge className="bg-green-500/20 text-green-400 text-xs">Active</Badge>
                </h3>
                <p className="text-gray-400 text-sm mt-1">
                  Automatically detects breakouts at London, New York, and Tokyo session opens. When price breaks above or below the prior session's range within the first 30 minutes, the AI factors this into its trade decision with extra weight.
                </p>
              </div>
            </div>

            <div className="space-y-3">
              {[
                {
                  session: 'London',
                  openTime: '7:00 AM UTC',
                  preSession: 'Midnight – 7:00 AM UTC',
                  preHours: '7 hours',
                  color: 'blue',
                  desc: 'Scans the overnight range before the London session opens',
                },
                {
                  session: 'New York',
                  openTime: '1:00 PM UTC',
                  preSession: '7:00 AM – 1:00 PM UTC',
                  preHours: '6 hours',
                  color: 'green',
                  desc: 'Scans the London session range before New York opens',
                },
                {
                  session: 'Tokyo',
                  openTime: '12:00 AM UTC',
                  preSession: '9:00 PM – Midnight UTC',
                  preHours: '3 hours',
                  color: 'purple',
                  desc: 'Scans the late NY range before Tokyo opens',
                },
              ].map((s) => (
                <div key={s.session} className="rounded-lg bg-gray-900/60 border border-gray-700/50 p-3">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <div className={`w-2.5 h-2.5 rounded-full ${s.color === 'blue' ? 'bg-blue-400' : s.color === 'green' ? 'bg-green-400' : 'bg-purple-400'}`} />
                      <span className="font-medium text-white text-sm">{s.session} Session</span>
                    </div>
                    <Badge variant="outline" className="text-amber-400 border-amber-500/40 text-[10px]">
                      Opens {s.openTime}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-2 gap-2 mb-1.5">
                    <div className="p-2 rounded bg-gray-800/60 border border-gray-700/30">
                      <p className="text-[10px] text-gray-500 uppercase tracking-wider">Pre-Session Range</p>
                      <p className="text-xs font-medium text-gray-300 mt-0.5">{s.preSession}</p>
                    </div>
                    <div className="p-2 rounded bg-gray-800/60 border border-gray-700/30">
                      <p className="text-[10px] text-gray-500 uppercase tracking-wider">Lookback Period</p>
                      <p className="text-xs font-medium text-amber-400 mt-0.5">{s.preHours}</p>
                    </div>
                  </div>
                  <p className="text-[11px] text-gray-500">{s.desc}</p>
                </div>
              ))}
            </div>

            <div className="mt-4 rounded-lg bg-gray-900/60 border border-gray-700/50 p-3">
              <h4 className="text-xs font-semibold text-amber-400 uppercase tracking-wider mb-2">How It Works</h4>
              <div className="space-y-2">
                <div className="flex items-start gap-2">
                  <div className="w-5 h-5 rounded-full bg-amber-500/20 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <span className="text-[10px] font-bold text-amber-400">1</span>
                  </div>
                  <p className="text-xs text-gray-400">The system finds the <span className="text-gray-200">highest high</span> and <span className="text-gray-200">lowest low</span> from the pre-session period to form the range</p>
                </div>
                <div className="flex items-start gap-2">
                  <div className="w-5 h-5 rounded-full bg-amber-500/20 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <span className="text-[10px] font-bold text-amber-400">2</span>
                  </div>
                  <p className="text-xs text-gray-400">Within the first <span className="text-gray-200">30 minutes</span> of session open, it checks if price has broken above or below the range by at least <span className="text-gray-200">10%</span> of the range size</p>
                </div>
                <div className="flex items-start gap-2">
                  <div className="w-5 h-5 rounded-full bg-amber-500/20 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <span className="text-[10px] font-bold text-amber-400">3</span>
                  </div>
                  <p className="text-xs text-gray-400">Breakout strength is rated <span className="text-green-400">Strong</span>, <span className="text-yellow-400">Moderate</span>, or <span className="text-orange-400">Weak</span> based on how far price has moved beyond the range</p>
                </div>
                <div className="flex items-start gap-2">
                  <div className="w-5 h-5 rounded-full bg-amber-500/20 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <span className="text-[10px] font-bold text-amber-400">4</span>
                  </div>
                  <p className="text-xs text-gray-400">Volume confirmation checks if current volume is <span className="text-gray-200">1.2x above average</span> — confirmed breakouts get the highest weight in trade decisions</p>
                </div>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-3 gap-2">
              <div className="p-2 rounded bg-green-900/20 border border-green-700/30 text-center">
                <p className="text-[10px] text-gray-500 uppercase">Strong</p>
                <p className="text-xs font-medium text-green-400">+3 votes</p>
              </div>
              <div className="p-2 rounded bg-yellow-900/20 border border-yellow-700/30 text-center">
                <p className="text-[10px] text-gray-500 uppercase">Moderate</p>
                <p className="text-xs font-medium text-yellow-400">+2 votes</p>
              </div>
              <div className="p-2 rounded bg-orange-900/20 border border-orange-700/30 text-center">
                <p className="text-[10px] text-gray-500 uppercase">Weak</p>
                <p className="text-xs font-medium text-orange-400">+1 vote</p>
              </div>
            </div>

            <p className="text-gray-500 text-xs mt-3">
              The number of candles used adjusts automatically based on your chart timeframe. The AI uses a 15-point institutional checklist including breakout analysis (point 15).
            </p>
          </CardContent>
        </Card>

        {/* AI Vision Confirmation Toggle */}
        <Card className="bg-gradient-to-br from-purple-900/30 to-indigo-900/30 border-purple-500/30">
          <CardContent className="p-5 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3 flex-1">
                <div className="p-2 rounded-lg bg-purple-500/20 mt-0.5">
                  <Brain className="w-5 h-5 text-purple-400" />
                </div>
                <div>
                  <h3 className="font-semibold text-white flex items-center gap-2">
                    AI Second Opinion
                    <Badge variant="outline" className="text-purple-400 border-purple-500/40 text-[10px]">
                      Optional
                    </Badge>
                  </h3>
                  <p className="text-sm text-gray-400 mt-1">
                    When enabled, AI reviews the indicator-based trade signal before execution. Both EA (80%+) and AI must meet their confidence thresholds for trades to execute.
                  </p>
                  {aiConfirmationSetting?.enabled && (
                    <p className="text-xs text-purple-300 mt-2 flex items-center gap-1">
                      <CheckCircle className="w-3 h-3" />
                      AI {aiConfirmationSetting.aiMinConfidence}%+ required — can override low EA
                    </p>
                  )}
                </div>
              </div>
              <Switch 
                checked={aiConfirmationSetting?.enabled || false}
                onCheckedChange={(checked) => toggleAiConfirmationMutation.mutate(checked)}
                disabled={toggleAiConfirmationMutation.isPending}
              />
            </div>

            {aiConfirmationSetting?.enabled && (
              <div className="ml-12 p-4 rounded-lg bg-purple-900/20 border border-purple-500/20 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-white">Minimum AI Confidence</p>
                    <p className="text-xs text-gray-400">AI must be at least this confident to allow the trade</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 w-8 p-0 border-purple-500/40 text-purple-300 hover:bg-purple-500/20"
                      onClick={() => {
                        const current = aiConfirmationSetting.aiMinConfidence ?? 70;
                        if (current > 10) updateAiMinConfidenceMutation.mutate(current - 5);
                      }}
                      disabled={updateAiMinConfidenceMutation.isPending || (aiConfirmationSetting.aiMinConfidence ?? 70) <= 10}
                    >
                      -
                    </Button>
                    <span className="text-xl font-bold text-purple-300 w-14 text-center">
                      {aiConfirmationSetting.aiMinConfidence ?? 70}%
                    </span>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 w-8 p-0 border-purple-500/40 text-purple-300 hover:bg-purple-500/20"
                      onClick={() => {
                        const current = aiConfirmationSetting.aiMinConfidence ?? 70;
                        if (current < 100) updateAiMinConfidenceMutation.mutate(current + 5);
                      }}
                      disabled={updateAiMinConfidenceMutation.isPending || (aiConfirmationSetting.aiMinConfidence ?? 70) >= 100}
                    >
                      +
                    </Button>
                  </div>
                </div>
                <div className="flex gap-2 flex-wrap">
                  {[50, 60, 70, 80, 90].map((val) => (
                    <Button
                      key={val}
                      variant="outline"
                      size="sm"
                      className={`text-xs h-7 px-3 ${
                        (aiConfirmationSetting.aiMinConfidence ?? 70) === val
                          ? 'bg-purple-500/30 text-purple-200 border-purple-400'
                          : 'border-gray-600 text-gray-400 hover:bg-purple-500/10'
                      }`}
                      onClick={() => updateAiMinConfidenceMutation.mutate(val)}
                      disabled={updateAiMinConfidenceMutation.isPending}
                    >
                      {val}%
                    </Button>
                  ))}
                </div>

                {/* ICT Macro & CRT Framework Toggle */}
                <div className="border-t border-purple-500/20 pt-3 flex items-start justify-between gap-4">
                  <div className="flex items-start gap-2 flex-1">
                    <div className="p-1.5 rounded bg-amber-500/10 mt-0.5">
                      <Clock className="w-3.5 h-3.5 text-amber-400" />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-white">ICT — Inner Circle Trader Framework</p>
                      <p className="text-xs text-gray-400 mt-0.5">
                        Validates every trade against ICT's "One Setup For Life" rules — NY-time macro windows (9 kill zones), Premium/Discount PD array zones, liquidity stop hunts, and CRT (Candle Range Theory) pattern stages. Trades outside macro windows or at price equilibrium with no prior sweep are flagged as high fake-out risk.
                      </p>
                      {ictStrategySetting?.enabled && (
                        <p className="text-[11px] text-amber-300 mt-1 flex items-center gap-1">
                          <CheckCircle className="w-3 h-3" />
                          Macro windows · PD zones · Stop hunt detection · CRT stages
                        </p>
                      )}
                    </div>
                  </div>
                  <Switch
                    checked={ictStrategySetting?.enabled ?? true}
                    onCheckedChange={(checked) => toggleICTStrategyMutation.mutate(checked)}
                    disabled={toggleICTStrategyMutation.isPending}
                  />
                </div>

                {/* SMC — Smart Money Concepts Toggle */}
                <div className="border-t border-purple-500/20 pt-3 flex items-start justify-between gap-4">
                  <div className="flex items-start gap-2 flex-1">
                    <div className="p-1.5 rounded bg-blue-500/10 mt-0.5">
                      <TrendingUp className="w-3.5 h-3.5 text-blue-400" />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-white">SMC — Smart Money Concepts</p>
                      <p className="text-xs text-gray-400 mt-0.5">
                        Layers full institutional order flow analysis onto every confirmation — Break of Structure (BOS) and Change of Character (CHOCH) for trend direction, Fair Value Gaps (imbalance zones), Order Blocks and Breaker Blocks (institutional origin candles), Equal Highs/Lows (liquidity pools), and Wyckoff accumulation/distribution phases (Spring, Upthrust, Markup, Markdown).
                      </p>
                      {smcStrategySetting?.enabled && (
                        <p className="text-[11px] text-blue-300 mt-1 flex items-center gap-1">
                          <CheckCircle className="w-3 h-3" />
                          BOS/CHOCH · FVG · Order Blocks · Liquidity Pools · Wyckoff
                        </p>
                      )}
                    </div>
                  </div>
                  <Switch
                    checked={smcStrategySetting?.enabled ?? true}
                    onCheckedChange={(checked) => toggleSMCStrategyMutation.mutate(checked)}
                    disabled={toggleSMCStrategyMutation.isPending}
                  />
                </div>

                {/* Prop Firm Mode Toggle */}
                <div className="border-t border-purple-500/20 pt-3 flex items-start justify-between gap-4">
                  <div className="flex items-start gap-2 flex-1">
                    <div className="p-1.5 rounded bg-yellow-500/10 mt-0.5">
                      <Shield className="w-3.5 h-3.5 text-yellow-400" />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-white">Prop Firm Mode</p>
                      <p className="text-xs text-gray-400 mt-0.5">
                        Applies strict prop firm rules to every confirmation — blocks trades within 15 minutes of high-impact news (NFP, CPI, FOMC), hard stops when daily drawdown buffer is critical, risk % per trade enforcement, and Friday PM / rollover warnings. Compatible with FTMO, TFT, Funded Next, Apex, and True Forex Funds.
                      </p>
                      {propFirmModeSetting?.enabled && (
                        <p className="text-[11px] text-yellow-300 mt-1 flex items-center gap-1">
                          <CheckCircle className="w-3 h-3" />
                          News block · Drawdown guard · Risk % cap · Weekend alerts
                        </p>
                      )}
                    </div>
                  </div>
                  <Switch
                    checked={propFirmModeSetting?.enabled ?? false}
                    onCheckedChange={(checked) => togglePropFirmModeMutation.mutate(checked)}
                    disabled={togglePropFirmModeMutation.isPending}
                  />
                </div>

                {/* Trailing Stop Toggle */}
                <div className="border-t border-purple-500/20 pt-3 flex items-start justify-between gap-4">
                  <div className="flex items-start gap-2 flex-1">
                    <div className="p-1.5 rounded bg-cyan-500/10 mt-0.5">
                      <TrendingUp className="w-3.5 h-3.5 text-cyan-400" />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-white">Trailing Stop</p>
                      <p className="text-xs text-gray-400 mt-0.5">
                        When enabled, AI applies a dynamic trailing stop to lock in profits as price moves in your favour. Disable for fixed TP-only exits — useful in high-volatility breakout conditions or prop firm challenges where trailing stops may trigger false exits.
                      </p>
                      {(trailingStopSetting?.enabled ?? true) && (
                        <p className="text-[11px] text-cyan-300 mt-1 flex items-center gap-1">
                          <CheckCircle className="w-3 h-3" />
                          Dynamic trail · AI-adjusted per volatility
                        </p>
                      )}
                    </div>
                  </div>
                  <Switch
                    checked={trailingStopSetting?.enabled ?? true}
                    onCheckedChange={(checked) => toggleTrailingStopMutation.mutate(checked)}
                    disabled={toggleTrailingStopMutation.isPending || breakoutModeSetting?.enabled}
                  />
                </div>

                {/* Adaptive Market-Regime Filter Toggle */}
                <div className={`border-t pt-3 flex items-start justify-between gap-4 ${adaptiveRegimeSetting?.enabled ? 'border-emerald-500/40 bg-emerald-500/5 rounded-lg px-3 pb-3' : 'border-purple-500/20'}`}>
                  <div className="flex items-start gap-2 flex-1">
                    <div className={`p-1.5 rounded mt-0.5 ${adaptiveRegimeSetting?.enabled ? 'bg-emerald-500/20 shadow-[0_0_8px_rgba(16,185,129,0.5)]' : 'bg-emerald-500/10'}`}>
                      <BarChart3 className={`w-3.5 h-3.5 ${adaptiveRegimeSetting?.enabled ? 'text-emerald-300' : 'text-emerald-400'}`} />
                    </div>
                    <div>
                      <p className={`text-sm font-semibold ${adaptiveRegimeSetting?.enabled ? 'text-emerald-300' : 'text-white'}`}>
                        Adaptive Regime Filter
                        {adaptiveRegimeSetting?.enabled && <span className="ml-2 text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-1.5 py-0.5 rounded-full">ACTIVE</span>}
                      </p>
                      <p className="text-xs text-gray-400 mt-0.5">
                        The sniper reads the chart's regime (ADX) and adapts its rules: in <span className="text-emerald-300">trending</span> markets it requires a Break of Structure; in <span className="text-emerald-300">ranging</span> markets it switches to range-reversal confluence (edge + order block/FVG + sweep) instead of rejecting for "no BOS/CHOCH." Builds consistency-day frequency without lowering quality.
                      </p>
                      {adaptiveRegimeSetting?.enabled && (
                        <p className="text-[11px] text-emerald-300 mt-1 flex items-center gap-1">
                          <CheckCircle className="w-3 h-3" />
                          Trades both breakouts and ranges · regime-aware sniper
                        </p>
                      )}
                    </div>
                  </div>
                  <Switch
                    checked={adaptiveRegimeSetting?.enabled ?? false}
                    onCheckedChange={(checked) => adaptiveRegimeMutation.mutate(checked)}
                    disabled={adaptiveRegimeMutation.isPending}
                  />
                </div>

                {/* Breakout Master Mode Toggle */}
                <div className={`border-t pt-3 flex items-start justify-between gap-4 ${breakoutModeSetting?.enabled ? 'border-amber-500/40 bg-amber-500/5 rounded-lg px-3 pb-3' : 'border-purple-500/20'}`}>
                  <div className="flex items-start gap-2 flex-1">
                    <div className={`p-1.5 rounded mt-0.5 ${breakoutModeSetting?.enabled ? 'bg-amber-500/20 shadow-[0_0_8px_rgba(245,158,11,0.5)]' : 'bg-amber-500/10'}`}>
                      <Zap className={`w-3.5 h-3.5 ${breakoutModeSetting?.enabled ? 'text-amber-300' : 'text-amber-400'}`} />
                    </div>
                    <div>
                      <p className={`text-sm font-semibold ${breakoutModeSetting?.enabled ? 'text-amber-300' : 'text-white'}`}>
                        Breakout Master Mode
                        {breakoutModeSetting?.enabled && <span className="ml-2 text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/40 px-1.5 py-0.5 rounded-full">ACTIVE</span>}
                      </p>
                      <p className="text-xs text-gray-400 mt-0.5">
                        Replaces standard AI confirmation with a 7-strategy breakout engine — ARB, ORB, Donchian breakout, Bollinger Squeeze, Supply/Demand zone break, ICT BOS+FVG, and VWAP Volume Surge. Grade A (≥70%) or B (≥50%) required to confirm. ICT, SMC, and trailing stop are auto-paused while active.
                      </p>
                      {breakoutModeSetting?.enabled && (
                        <p className="text-[11px] text-amber-300 mt-1 flex items-center gap-1">
                          <CheckCircle className="w-3 h-3" />
                          ARB · ORB · Donchian · BB Squeeze · S/D Break · ICT BOS · VWAP Surge
                        </p>
                      )}
                    </div>
                  </div>
                  <Switch
                    checked={breakoutModeSetting?.enabled ?? false}
                    onCheckedChange={(checked) => toggleBreakoutModeMutation.mutate(checked)}
                    disabled={toggleBreakoutModeMutation.isPending}
                    className={breakoutModeSetting?.enabled ? '[&>span]:bg-amber-500' : ''}
                  />
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* AI Strategy Action Feed */}
        {aiConfirmationSetting?.enabled && aiConfirmationLogs.length > 0 && (
          <Card className="bg-gradient-to-br from-gray-800/80 to-gray-900/80 border-purple-500/30">
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between">
                <CardTitle className="text-white flex items-center gap-2 text-lg">
                  <Brain className="w-5 h-5 text-purple-400" />
                  AI Strategy Action Feed
                  <Badge variant="outline" className="text-purple-400 border-purple-500/40 text-[10px]">
                    Last {aiConfirmationLogs.length}
                  </Badge>
                </CardTitle>
                <button onClick={toggleAiFeed} className="text-gray-500 hover:text-white transition-colors">
                  <ChevronDown className={`h-4 w-4 transition-transform ${showAiFeed ? '' : '-rotate-90'}`} />
                </button>
              </div>
              <CardDescription>
                Live feed of how the AI is thinking — news awareness, strategy alignment, and trade decisions in real-time.
              </CardDescription>
            </CardHeader>
            {showAiFeed && <CardContent className="space-y-3 max-h-[600px] overflow-y-auto">
              {aiConfirmationLogs.map((log) => (
                <motion.div
                  key={log.id}
                  initial={{ opacity: 0, x: -10 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.3 }}
                  className={`rounded-lg border p-3 space-y-2.5 ${
                    log.aiDecision === 'APPROVED' ? 'border-green-500/30 bg-green-500/5' :
                    log.aiDecision === 'AI_OVERRIDE' ? 'border-blue-500/30 bg-blue-500/5' :
                    log.aiDecision === 'ADVISORY_OVERRIDE' ? 'border-purple-500/30 bg-purple-500/5' :
                    log.aiDecision === 'ADJUSTED' ? 'border-amber-500/30 bg-amber-500/5' :
                    log.aiDecision === 'REJECTED' ? 'border-red-500/30 bg-red-500/5' :
                    'border-gray-500/30 bg-gray-500/5'
                  }`}
                >
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <div className="flex items-center gap-2">
                      <Badge className={`text-xs ${
                        log.aiDecision === 'APPROVED' ? 'bg-green-500/20 text-green-400 border-green-500/30' :
                        log.aiDecision === 'AI_OVERRIDE' ? 'bg-blue-500/20 text-blue-400 border-blue-500/30' :
                        log.aiDecision === 'ADVISORY_OVERRIDE' ? 'bg-purple-500/20 text-purple-400 border-purple-500/30' :
                        log.aiDecision === 'ADJUSTED' ? 'bg-amber-500/20 text-amber-400 border-amber-500/30' :
                        log.aiDecision === 'REJECTED' ? 'bg-red-500/20 text-red-400 border-red-500/30' :
                        'bg-gray-500/20 text-gray-400 border-gray-500/30'
                      }`}>
                        {log.aiDecision === 'APPROVED' && <CheckCircle className="w-3 h-3 mr-1" />}
                        {log.aiDecision === 'AI_OVERRIDE' && <CheckCircle className="w-3 h-3 mr-1" />}
                        {log.aiDecision === 'ADVISORY_OVERRIDE' && <CheckCircle className="w-3 h-3 mr-1" />}
                        {log.aiDecision === 'ADJUSTED' && <Target className="w-3 h-3 mr-1" />}
                        {log.aiDecision === 'REJECTED' && <XCircle className="w-3 h-3 mr-1" />}
                        {log.aiDecision === 'ERROR' && <AlertCircle className="w-3 h-3 mr-1" />}
                        {log.aiDecision === 'AI_OVERRIDE' ? 'AI OVERRIDE' : log.aiDecision === 'ADVISORY_OVERRIDE' ? 'ADVISORY OVERRIDE' : log.aiDecision}
                      </Badge>
                      <span className="font-semibold text-white text-sm">{log.symbol}</span>
                      <Badge variant="outline" className="text-[10px] text-gray-400">{log.timeframe}</Badge>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-gray-500">
                      <span>{log.modelUsed}</span>
                      <span>{new Date(log.timestamp).toLocaleTimeString()}</span>
                    </div>
                  </div>

                  {/* Strategy Context Badges */}
                  <div className="flex flex-wrap gap-1.5">
                    {log.veddSSAIActive && (
                      <Badge className={`text-[10px] ${log.veddSSAIPlanMatch ? 'bg-green-500/15 text-green-400 border-green-500/30' : 'bg-gray-500/15 text-gray-400 border-gray-600'}`}>
                        <Radio className="w-2.5 h-2.5 mr-1" />
                        VEDD SS AI {log.veddSSAIPlanMatch ? 'ALIGNED' : 'Active'}
                      </Badge>
                    )}
                    {log.newsSentiment && (
                      <Badge className={`text-[10px] ${
                        log.newsConflict ? 'bg-red-500/15 text-red-400 border-red-500/30' :
                        log.newsSentiment === 'bullish' ? 'bg-green-500/15 text-green-400 border-green-500/30' :
                        log.newsSentiment === 'bearish' ? 'bg-red-500/15 text-red-400 border-red-500/30' :
                        'bg-gray-500/15 text-gray-400 border-gray-600'
                      }`}>
                        <Newspaper className="w-2.5 h-2.5 mr-1" />
                        News: {log.newsSentiment}{log.newsScore ? ` (${log.newsScore > 0 ? '+' : ''}${log.newsScore.toFixed(1)})` : ''}
                        {log.newsConflict ? ' CONFLICT' : ''}
                      </Badge>
                    )}
                    {log.breakoutActive && (
                      <Badge className={`text-[10px] ${log.breakoutDetected ? 'bg-amber-500/15 text-amber-400 border-amber-500/30' : 'bg-gray-500/15 text-gray-400 border-gray-600'}`}>
                        <Activity className="w-2.5 h-2.5 mr-1" />
                        Breakout {log.breakoutDetected ? `${log.breakoutDirection} (${log.breakoutStrength})` : 'Window'}
                      </Badge>
                    )}
                    {log.ictMacroValid === true && (
                      <Badge className="text-[10px] bg-green-500/15 text-green-400 border-green-500/30" title={log.ictMacroReason || 'ICT framework fully aligned'}>
                        <Clock className="w-2.5 h-2.5 mr-1" />
                        ICT ✓
                      </Badge>
                    )}
                    {log.ictMacroValid === false && (
                      <Badge className="text-[10px] bg-amber-500/15 text-amber-400 border-amber-500/30" title={log.ictMacroReason || 'ICT conditions not fully met'}>
                        <Clock className="w-2.5 h-2.5 mr-1" />
                        ICT ⚠
                      </Badge>
                    )}
                    {log.ictAutoModified && (
                      <Badge className="text-[10px] bg-primary/20 text-primary border-primary/30">
                        ↕ SL/TP Auto-Modified
                      </Badge>
                    )}
                    {log.smcVerdict === 'CONFIRM' && (
                      <Badge className={`text-[10px] ${log.smcQuality === 'HIGH' ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30' : log.smcQuality === 'MEDIUM' ? 'bg-blue-500/15 text-blue-400 border-blue-500/30' : 'bg-gray-500/15 text-gray-400 border-gray-600'}`} title={log.smcReason || 'SMC institutional analysis'}>
                        SMC {log.smcQuality === 'HIGH' ? '★★★' : log.smcQuality === 'MEDIUM' ? '★★' : '★'}
                      </Badge>
                    )}
                    {log.smcVerdict === 'REQUIRE_BETTER_PRICE' && (
                      <Badge className="text-[10px] bg-yellow-500/15 text-yellow-400 border-yellow-500/30" title={log.smcReason || 'Wait for better entry'}>
                        SMC ⏳ Better Price
                      </Badge>
                    )}
                    {log.smcVerdict === 'PASS' && (
                      <Badge className="text-[10px] bg-red-500/15 text-red-400 border-red-500/30" title={log.smcReason || 'SMC signals avoid'}>
                        SMC ✗ Pass
                      </Badge>
                    )}
                    {log.newsBlocked && (
                      <Badge className="text-[10px] bg-orange-500/15 text-orange-400 border-orange-500/30" title="Trade blocked due to high-impact news proximity">
                        <Shield className="w-2.5 h-2.5 mr-1" />
                        NEWS BLOCKED
                      </Badge>
                    )}
                    {!log.newsBlocked && log.propFirmVerdict === 'BLOCK' && (
                      <Badge className="text-[10px] bg-red-500/20 text-red-400 border-red-500/40" title={log.propFirmReason || 'Prop firm rule violation'}>
                        <Shield className="w-2.5 h-2.5 mr-1" />
                        PF BLOCK
                      </Badge>
                    )}
                    {log.propFirmVerdict === 'WARNING' && (
                      <Badge className="text-[10px] bg-yellow-500/15 text-yellow-400 border-yellow-500/30" title={log.propFirmReason || 'Prop firm caution'}>
                        <Shield className="w-2.5 h-2.5 mr-1" />
                        PF WARN
                      </Badge>
                    )}
                    {log.propFirmVerdict === 'SAFE' && (
                      <Badge className="text-[10px] bg-green-500/10 text-green-400 border-green-500/20" title={log.propFirmReason || 'All prop firm rules passed'}>
                        <Shield className="w-2.5 h-2.5 mr-1" />
                        PF SAFE
                      </Badge>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="space-y-1">
                      <p className="text-gray-500 font-medium">EA Proposed</p>
                      <p className="text-white">
                        <Badge variant="outline" className={`text-[10px] mr-1 ${log.proposedSignal === 'BUY' ? 'text-green-400 border-green-500/40' : 'text-red-400 border-red-500/40'}`}>
                          {log.proposedSignal}
                        </Badge>
                        {log.proposedConfidence}% confidence
                      </p>
                      {log.proposedEntry && <p className="text-gray-400">Entry: {log.proposedEntry}</p>}
                      {log.proposedSL && <p className="text-gray-400">SL: {log.proposedSL}</p>}
                      {log.proposedTP && <p className="text-gray-400">TP: {log.proposedTP}</p>}
                    </div>
                    <div className="space-y-1">
                      <p className="text-gray-500 font-medium">AI Assessment</p>
                      <p className="text-white">
                        <Badge variant="outline" className={`text-[10px] mr-1 ${log.aiDirection === 'BUY' ? 'text-green-400 border-green-500/40' : log.aiDirection === 'SELL' ? 'text-red-400 border-red-500/40' : 'text-gray-400 border-gray-500/40'}`}>
                          {log.aiDirection}
                        </Badge>
                        <span className={log.aiConfidence < 30 ? 'text-amber-400 font-semibold' : ''}>{log.aiConfidence}% confidence</span>
                      </p>
                      {log.modelUsed && <p className="text-gray-500 text-[11px]">via {log.modelUsed}</p>}
                      {log.aiConfidence < 30 && (
                        <p className="text-amber-400/80 text-[11px] leading-tight">⚠ Low AI conviction — see reasoning below (a chart-blind model or missing key shows here).</p>
                      )}
                      {log.adjustedEntry && <p className="text-amber-400">Entry: {log.adjustedEntry} (adjusted)</p>}
                      {log.adjustedSL && <p className="text-amber-400">SL: {log.adjustedSL} (adjusted)</p>}
                      {log.adjustedTP && <p className="text-amber-400">TP: {log.adjustedTP} (adjusted)</p>}
                      {log.trailRecommendation && (
                        <p className={`flex items-center gap-1 text-[11px] mt-1 ${
                          log.trailRecommendation === 'NONE' ? 'text-gray-500' :
                          log.trailRecommendation === 'WIDE' || log.trailRecommendation === 'AGGRESSIVE' ? 'text-emerald-400' :
                          log.trailRecommendation === 'TIGHT' ? 'text-amber-400' : 'text-blue-400'
                        }`}>
                          <span>Trail:</span>
                          <Badge variant="outline" className={`text-[10px] px-1 py-0 ${
                            log.trailRecommendation === 'NONE' ? 'border-gray-600 text-gray-500' :
                            log.trailRecommendation === 'WIDE' || log.trailRecommendation === 'AGGRESSIVE' ? 'border-emerald-500/40 text-emerald-400' :
                            log.trailRecommendation === 'TIGHT' ? 'border-amber-500/40 text-amber-400' : 'border-blue-500/40 text-blue-400'
                          }`}>
                            {log.trailRecommendation}
                          </Badge>
                          {log.trailRecommendation === 'NONE'
                            ? '— fixed TP only'
                            : log.recommendedTrailPips ? `${log.recommendedTrailPips} pips` : ''}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* VEDD SS AI Plan Match Detail */}
                  {log.veddSSAIPlanMatch && (
                    <div className="rounded bg-green-900/20 border border-green-500/20 p-2 text-xs">
                      <p className="text-green-400 font-medium flex items-center gap-1 mb-1">
                        <Power className="w-3 h-3" /> VEDD SS AI Plan Match
                      </p>
                      <div className="grid grid-cols-3 gap-2 text-gray-400">
                        <span>Direction: <span className="text-white">{log.veddSSAIPlanMatch.direction}</span></span>
                        <span>Session: <span className="text-white">{log.veddSSAIPlanMatch.session}</span></span>
                        <span>Lot: <span className="text-white">{log.veddSSAIPlanMatch.lotSize}</span></span>
                      </div>
                      <p className="text-gray-500 mt-1">Entry: {log.veddSSAIPlanMatch.entryCondition}</p>
                    </div>
                  )}

                  {/* News Headlines */}
                  {log.newsHeadlines && log.newsHeadlines.length > 0 && (
                    <div className="rounded bg-gray-900/40 border border-gray-700/30 p-2 text-xs">
                      <p className="text-gray-500 font-medium flex items-center gap-1 mb-1">
                        <Newspaper className="w-3 h-3" /> News Context
                      </p>
                      {log.newsHeadlines.map((headline, i) => (
                        <p key={i} className="text-gray-400 truncate">• {headline}</p>
                      ))}
                      {log.upcomingEvents && log.upcomingEvents.length > 0 && (
                        <div className="mt-1 pt-1 border-t border-gray-700/30">
                          {log.upcomingEvents.map((evt, i) => (
                            <p key={i} className={`text-[11px] ${evt.impact === 'high' ? 'text-red-400' : evt.impact === 'medium' ? 'text-amber-400' : 'text-gray-500'}`}>
                              <Calendar className="w-2.5 h-2.5 inline mr-1" />
                              {evt.event} ({evt.impact} impact) {evt.time}
                            </p>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* AI Reasoning */}
                  <div className="bg-black/30 rounded p-2 space-y-1.5">
                    <p className="text-xs text-gray-400 flex items-start gap-1.5">
                      <Lightbulb className="w-3.5 h-3.5 text-purple-400 mt-0.5 flex-shrink-0" />
                      <span className="italic">{log.reasoning}</span>
                    </p>
                    {log.ictMacroReason && (
                      <p className={`text-[11px] flex items-start gap-1.5 italic ${log.ictMacroValid ? 'text-green-400/70' : 'text-amber-400/70'}`}>
                        <Clock className="w-3 h-3 mt-0.5 flex-shrink-0" />
                        <span>ICT: {log.ictMacroReason}</span>
                      </p>
                    )}
                    {log.smcReason && (
                      <p className={`text-[11px] flex items-start gap-1.5 italic ${log.smcVerdict === 'CONFIRM' ? 'text-emerald-400/70' : log.smcVerdict === 'PASS' ? 'text-red-400/70' : 'text-yellow-400/70'}`}>
                        <TrendingUp className="w-3 h-3 mt-0.5 flex-shrink-0" />
                        <span>SMC: {log.smcReason}</span>
                      </p>
                    )}
                    {log.propFirmReason && (
                      <p className={`text-[11px] flex items-start gap-1.5 italic ${log.propFirmVerdict === 'BLOCK' ? 'text-red-400/70' : log.propFirmVerdict === 'WARNING' ? 'text-yellow-400/70' : 'text-green-400/70'}`}>
                        <Shield className="w-3 h-3 mt-0.5 flex-shrink-0" />
                        <span>Prop Firm: {log.propFirmReason}</span>
                      </p>
                    )}
                  </div>
                </motion.div>
              ))}
            </CardContent>}
          </Card>
        )}

        {aiConfirmationSetting?.enabled && aiConfirmationLogs.length === 0 && (
          <Card className="bg-gradient-to-br from-gray-800/80 to-gray-900/80 border-purple-500/20">
            <CardContent className="p-5">
              <div className="flex items-center gap-3 text-gray-400">
                <Brain className="w-5 h-5 text-purple-400/50" />
                <div>
                  <p className="text-sm font-medium text-white/70">AI Strategy Action Feed</p>
                  <p className="text-xs text-gray-500">No activity yet. The feed will appear here when the EA sends a trade signal for AI review — showing news context, strategy alignment, and reasoning.</p>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Account Balance Breakdown — Multi-Broker Support */}
        {(accountData?.connected || (accountData?.accounts && accountData.accounts.length > 0)) && (() => {
          const allAccounts: BrokerAccount[] = (accountData.accounts && accountData.accounts.length > 0)
            ? accountData.accounts
            : [accountData];
          const connectedAccounts = allAccounts.filter(a => a.connected);

          return (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
              className="space-y-4"
            >
              {allAccounts.length > 1 && (
                <div className="flex items-center gap-3">
                  <TrendingUp className="w-5 h-5 text-amber-400" />
                  <h2 className="text-lg font-semibold text-white">Account Balance Breakdown</h2>
                  <Badge className="bg-blue-500/20 text-blue-400 border-blue-500/30 ml-auto">
                    {connectedAccounts.length} Broker{connectedAccounts.length !== 1 ? 's' : ''} Connected
                  </Badge>
                  <Button variant="ghost" size="sm" onClick={() => refetchAccountData()}>
                    <RefreshCw className="w-4 h-4" />
                  </Button>
                  <button onClick={toggleAccountBalance} className="text-gray-500 hover:text-white transition-colors">
                    <ChevronDown className={`h-4 w-4 transition-transform ${showAccountBalance ? '' : '-rotate-90'}`} />
                  </button>
                </div>
              )}

              {showAccountBalance && <div className={allAccounts.length > 1 ? "grid grid-cols-1 md:grid-cols-2 gap-4" : ""}>
              {allAccounts.map((acct, acctIdx) => (
                <Card key={`${acct.accountNumber}_${acct.broker}_${acctIdx}`} className={`bg-gradient-to-br from-gray-800/80 to-gray-900/80 ${acct.connected ? 'border-amber-500/30' : 'border-gray-600/30 opacity-60'}`}>
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-white flex items-center gap-2">
                        {allAccounts.length <= 1 && <TrendingUp className="w-5 h-5 text-amber-400" />}
                        {allAccounts.length > 1 ? (
                          <span className="text-base">{acct.broker}</span>
                        ) : (
                          <span>Account Balance Breakdown</span>
                        )}
                        <div className={`w-2 h-2 rounded-full ${acct.connected ? 'bg-green-500 animate-pulse' : 'bg-gray-500'}`} />
                      </CardTitle>
                      <div className="flex items-center gap-2">
                        <Badge className="bg-amber-500/20 text-amber-400 border-amber-500/30">
                          {acct.broker}
                        </Badge>
                        {allAccounts.length <= 1 && (
                          <Button variant="ghost" size="sm" onClick={() => refetchAccountData()}>
                            <RefreshCw className="w-4 h-4" />
                          </Button>
                        )}
                        {allAccounts.length <= 1 && acctIdx === 0 && (
                          <button onClick={toggleAccountBalance} className="text-gray-500 hover:text-white transition-colors">
                            <ChevronDown className={`h-4 w-4 transition-transform ${showAccountBalance ? '' : '-rotate-90'}`} />
                          </button>
                        )}
                      </div>
                    </div>
                    <CardDescription>
                      Account #{acct.accountNumber} • {acct.server} • 1:{acct.leverage} Leverage
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    {/* When the EA feed is stale (>10min silent) the numbers below are
                        the last-known snapshot, NOT live — say so plainly so a frozen
                        balance can't be misread as current. */}
                    {!acct.connected && (
                      <div className="flex items-center gap-2 p-2.5 bg-amber-500/10 border border-amber-500/30 rounded-lg">
                        <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0" />
                        <p className="text-xs text-amber-300">
                          Feed paused — showing last-known values from {acct.secondsAgo !== undefined ? (acct.secondsAgo < 3600 ? `${Math.floor(acct.secondsAgo / 60)}m` : `${Math.floor(acct.secondsAgo / 3600)}h`) : 'a while'} ago. Restart your EA to resume live updates.
                        </p>
                      </div>
                    )}
                    <div className={`grid grid-cols-2 ${allAccounts.length <= 1 ? 'md:grid-cols-4' : ''} gap-3`}>
                      <div className="p-3 bg-gray-900/50 rounded-lg border border-gray-700">
                        <div className="flex items-center gap-1.5">
                          <p className="text-gray-400 text-xs">Balance</p>
                          {!acct.connected && <span className="text-[9px] font-bold text-amber-400 bg-amber-500/15 px-1 rounded uppercase tracking-wide">Last known</span>}
                        </div>
                        <p className={`${allAccounts.length > 1 ? 'text-lg' : 'text-2xl'} font-bold ${acct.connected ? 'text-white' : 'text-gray-400'}`}>
                          {acct.currency} {acct.balance.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </p>
                      </div>
                      <div className="p-3 bg-gray-900/50 rounded-lg border border-gray-700">
                        <p className="text-gray-400 text-xs">Equity</p>
                        <p className={`${allAccounts.length > 1 ? 'text-lg' : 'text-2xl'} font-bold ${acct.equity >= acct.balance ? 'text-green-400' : 'text-red-400'}`}>
                          {acct.currency} {acct.equity.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </p>
                      </div>
                      <div className="p-3 bg-gray-900/50 rounded-lg border border-gray-700">
                        <p className="text-gray-400 text-xs">Daily P&L</p>
                        <p className={`${allAccounts.length > 1 ? 'text-lg' : 'text-2xl'} font-bold ${acct.dailyPnL >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                          {acct.dailyPnL >= 0 ? '+' : ''}{acct.currency} {acct.dailyPnL.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </p>
                        <p className={`text-xs ${acct.dailyPnLPercent >= 0 ? 'text-green-500' : 'text-red-500'}`}>
                          {acct.dailyPnLPercent >= 0 ? '+' : ''}{acct.dailyPnLPercent.toFixed(2)}%
                        </p>
                      </div>
                      <div className="p-3 bg-gray-900/50 rounded-lg border border-gray-700">
                        <p className="text-gray-400 text-xs">Unrealized P&L</p>
                        <p className={`${allAccounts.length > 1 ? 'text-lg' : 'text-2xl'} font-bold ${acct.unrealizedProfit >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                          {acct.unrealizedProfit >= 0 ? '+' : ''}{acct.currency} {acct.unrealizedProfit.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </p>
                      </div>
                    </div>

                    <div className={`grid grid-cols-2 ${allAccounts.length <= 1 ? 'md:grid-cols-4' : ''} gap-3`}>
                      <div className="p-2 bg-gray-900/30 rounded-lg">
                        <p className="text-gray-500 text-xs">Margin Used</p>
                        <p className="text-sm font-semibold text-white">
                          {acct.currency} {acct.margin.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </p>
                      </div>
                      <div className="p-2 bg-gray-900/30 rounded-lg">
                        <p className="text-gray-500 text-xs">Free Margin</p>
                        <p className="text-sm font-semibold text-green-400">
                          {acct.currency} {acct.freeMargin.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </p>
                      </div>
                      <div className="p-2 bg-gray-900/30 rounded-lg">
                        <p className="text-gray-500 text-xs">Margin Level</p>
                        <p className={`text-sm font-semibold ${acct.marginLevel > 200 ? 'text-green-400' : acct.marginLevel > 100 ? 'text-yellow-400' : 'text-red-400'}`}>
                          {acct.marginLevel > 0 ? `${acct.marginLevel.toFixed(1)}%` : 'N/A'}
                        </p>
                      </div>
                      <div className="p-2 bg-gray-900/30 rounded-lg">
                        <p className="text-gray-500 text-xs">Credit</p>
                        <p className="text-sm font-semibold text-gray-400">
                          {acct.currency} {acct.credit.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </p>
                      </div>
                    </div>

                    <div className="p-4 bg-gray-900/50 rounded-lg border border-gray-700">
                      <div className="flex items-center justify-between mb-3">
                        <p className="text-gray-400 font-medium">Open Positions</p>
                        <Badge className="bg-blue-500/20 text-blue-400">
                          {acct.openPositions} positions • {acct.pendingOrders} pending
                        </Badge>
                      </div>
                      <div className="grid grid-cols-2 gap-4">
                        <div className="flex items-center justify-between p-3 bg-green-900/20 rounded border border-green-700/30">
                          <div>
                            <p className="text-green-400 font-medium">BUY Positions</p>
                            <p className="text-gray-400 text-sm">{acct.buyPositions} trades</p>
                          </div>
                          <div className="text-right">
                            <p className="text-green-400 font-bold">{acct.totalBuyLots.toFixed(2)}</p>
                            <p className="text-gray-500 text-xs">total lots</p>
                          </div>
                        </div>
                        <div className="flex items-center justify-between p-3 bg-red-900/20 rounded border border-red-700/30">
                          <div>
                            <p className="text-red-400 font-medium">SELL Positions</p>
                            <p className="text-gray-400 text-sm">{acct.sellPositions} trades</p>
                          </div>
                          <div className="text-right">
                            <p className="text-red-400 font-bold">{acct.totalSellLots.toFixed(2)}</p>
                            <p className="text-gray-500 text-xs">total lots</p>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-xs text-gray-500">
                      <span>Account: {acct.accountName}</span>
                      <span>
                        Last updated: {acct.secondsAgo !== undefined && acct.secondsAgo < 60 
                          ? `${acct.secondsAgo}s ago`
                          : acct.secondsAgo !== undefined 
                            ? `${Math.floor(acct.secondsAgo / 60)}m ago`
                            : 'Unknown'
                        }
                      </span>
                    </div>
                  </CardContent>
                </Card>
              ))}
              </div>}
            </motion.div>
          );
        })()}

        {/* No Account Data Message */}
        {!accountData?.connected && !(accountData?.accounts && accountData.accounts.length > 0) && mt5ConnectionStatus?.connected && (
          <Card className="bg-gray-800/50 border-gray-700">
            <CardContent className="p-6 text-center">
              <AlertCircle className="w-12 h-12 text-amber-400 mx-auto mb-3" />
              <h3 className="text-lg font-semibold text-white mb-2">Account Data Not Available</h3>
              <p className="text-gray-400">
                Download the latest version of the MT5 Chart Data EA to view your account balance breakdown here.
              </p>
            </CardContent>
          </Card>
        )}

        {/* Reversal Detection Panel */}
        <ReversalAlertPanel />

        {/* Trade History Learning */}
        <TradeHistoryLearning />

        <div className="grid lg:grid-cols-2 gap-6">
          <Card className="bg-gray-800/50 border-gray-700">
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="text-white flex items-center gap-2">
                  <Key className="w-5 h-5 text-amber-400" />
                  Step 1: Create API Token
                </CardTitle>
                <button onClick={toggleSetupStep1} className="text-gray-500 hover:text-white transition-colors">
                  <ChevronDown className={`h-4 w-4 transition-transform ${showSetupStep1 ? '' : '-rotate-90'}`} />
                </button>
              </div>
              <CardDescription>Generate a unique token for your MT5 EA</CardDescription>
            </CardHeader>
            {showSetupStep1 && <CardContent className="space-y-4">
              <div className="flex gap-2">
                <Input
                  placeholder="Token name (e.g., My MT5 Account)"
                  value={newTokenName}
                  onChange={(e) => setNewTokenName(e.target.value)}
                  className="bg-gray-900 border-gray-700 flex-1"
                />
                <Button
                  onClick={() => createTokenMutation.mutate(newTokenName)}
                  disabled={!newTokenName || createTokenMutation.isPending}
                >
                  {createTokenMutation.isPending ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                </Button>
              </div>

              {newlyCreatedToken && (
                <motion.div 
                  initial={{ opacity: 0, y: -10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="p-4 bg-green-900/30 border border-green-600/50 rounded-lg"
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-green-400 font-semibold flex items-center gap-2">
                      <CheckCircle className="w-4 h-4" />
                      Your New API Token - Copy This!
                    </span>
                    <Button variant="ghost" size="sm" onClick={() => setNewlyCreatedToken(null)}>
                      <XCircle className="w-4 h-4" />
                    </Button>
                  </div>
                  <p className="text-yellow-400 text-sm mb-2">Copy this token now! It won't be shown again.</p>
                  <div className="flex items-center gap-2 bg-gray-900 p-2 rounded font-mono text-sm">
                    <code className="flex-1 text-green-400 break-all">{newlyCreatedToken.token}</code>
                    <Button variant="ghost" size="sm" onClick={() => copyToClipboard(newlyCreatedToken.token, "Token copied!")}>
                      <Copy className="w-4 h-4" />
                    </Button>
                  </div>
                </motion.div>
              )}

              {mt5Tokens.length > 0 && !newlyCreatedToken && (
                <div className="space-y-2">
                  <Label className="text-gray-400 text-sm">Your existing tokens:</Label>
                  {/* Hard-won footgun fix: users kept copying the masked preview
                      below and pasting it into the EA → permanent 401. Make it
                      unmistakable that these are masked and NOT the real key. */}
                  <div className="flex items-start gap-2 p-2.5 rounded border border-amber-500/40 bg-amber-500/10">
                    <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
                    <p className="text-[11px] text-amber-300 leading-snug">
                      These are <span className="font-bold">masked previews</span> — <span className="font-bold">not</span> your real key. The full token is shown <span className="font-bold">only once, when you create it</span>. To connect your EA, <span className="font-bold">create a new token above</span> and copy the green box. Copying the masked value below will always fail with a 401.
                    </p>
                  </div>
                  {mt5Tokens.map(token => (
                    <div key={token.id} className="flex items-center justify-between p-3 bg-gray-900/50 rounded border border-gray-700">
                      <div className="flex items-center gap-3">
                        <span className="text-white font-medium">{token.name}</span>
                        <Badge className={token.isActive ? "bg-green-500/20 text-green-400" : "bg-gray-500/20 text-gray-400"}>
                          {token.isActive ? 'Active' : 'Inactive'}
                        </Badge>
                        <div className="flex items-center gap-1.5">
                          <span className="text-[9px] uppercase font-bold text-gray-600 bg-gray-800 px-1 rounded">masked</span>
                          <code className="text-gray-500 text-xs font-mono select-none" title="Masked preview only. The full token is shown once at creation. Create a new token to get a usable key for your EA.">
                            {token.token}
                          </code>
                        </div>
                      </div>
                      <Button variant="ghost" size="sm" onClick={() => deleteTokenMutation.mutate(token.id)} className="text-red-400 hover:text-red-300">
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>}
          </Card>

          <Card className="bg-gray-800/50 border-gray-700">
            <CardHeader>
              <CardTitle className="text-white flex items-center gap-2">
                <Zap className="w-5 h-5 text-green-400" />
                Step 2: Copy API URL
              </CardTitle>
              <CardDescription>This is the endpoint your EA will send data to</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <Label className="text-gray-400 text-sm mb-2 block">API URL (paste into EA's API_URL field):</Label>
                <div className="flex items-center gap-2 bg-gray-900 p-3 rounded-lg border border-green-700/50">
                  <code className="flex-1 text-green-400 text-sm break-all">{apiUrl}</code>
                  <Button variant="outline" size="sm" onClick={() => copyToClipboard(apiUrl, "URL copied!")}>
                    <Copy className="w-4 h-4 mr-2" />
                    Copy
                  </Button>
                </div>
              </div>
              
              <div>
                <Label className="text-gray-400 text-sm mb-2 block">Base URL (for MT5 WebRequest whitelist):</Label>
                <div className="flex items-center gap-2 bg-gray-900 p-3 rounded-lg border border-gray-700">
                  <code className="flex-1 text-amber-400 text-sm break-all">{baseUrl}</code>
                  <Button variant="outline" size="sm" onClick={() => copyToClipboard(baseUrl, "Base URL copied!")}>
                    <Copy className="w-4 h-4 mr-2" />
                    Copy
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* ── Combined EA Download ── */}
        <Card className="bg-gradient-to-r from-green-900/30 to-teal-900/30 border-green-700/50">
          <CardHeader>
            <div>
              <CardTitle className="text-white text-xl flex items-center gap-3">
                <Download className="w-6 h-6 text-green-400" />
                Step 3: Download &amp; Install the Combined EA
              </CardTitle>
              <CardDescription>One single EA replaces all three legacy EAs — Chart Data + Signal Receiver + Trade Copier</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="space-y-6">
            {/* Combined EA hero card */}
            <div className="p-5 bg-gray-900/60 rounded-xl border border-green-600/50">
              <div className="flex items-start gap-4 mb-4">
                <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-green-600 to-teal-600 flex items-center justify-center flex-shrink-0">
                  <Zap className="w-6 h-6 text-white" />
                </div>
                <div>
                  <h4 className="text-white font-bold text-lg">VEDD Combined EA</h4>
                  <p className="text-gray-400 text-sm mt-0.5">All-in-one: chart data • AI signal execution • trade copying • account heartbeat</p>
                  <div className="flex flex-wrap gap-2 mt-2">
                    <Badge className="bg-green-900/50 text-green-300 border-green-700/50 text-xs">Chart Data</Badge>
                    <Badge className="bg-blue-900/50 text-blue-300 border-blue-700/50 text-xs">Signal Receiver</Badge>
                    <Badge className="bg-purple-900/50 text-purple-300 border-purple-700/50 text-xs">Trade Copier</Badge>
                    <Badge className="bg-amber-900/50 text-amber-300 border-amber-700/50 text-xs">Multi-Account</Badge>
                  </div>
                </div>
              </div>
              <div className="flex flex-col sm:flex-row gap-3">
                <a href="/downloads/VEDD_Combined_EA.mq5" download className="inline-flex flex-1">
                  <Button className="w-full bg-gradient-to-r from-green-600 to-teal-600 hover:from-green-500 hover:to-teal-500 text-base py-5">
                    <Download className="w-5 h-5 mr-2" />
                    MT5 — .mq5
                  </Button>
                </a>
                <a href="/downloads/VEDD_Combined_EA.mq4" download className="inline-flex flex-1">
                  <Button className="w-full bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-base py-5">
                    <Download className="w-5 h-5 mr-2" />
                    MT4 — .mq4
                  </Button>
                </a>
              </div>
              <p className="text-xs text-gray-500 mt-2 text-center">
                Drag onto <strong className="text-gray-300">one chart</strong> — set Server URL, API Key &amp; Account Alias in EA settings.
              </p>
              <p className="text-xs text-amber-400/90 mt-2 text-center px-2">
                ⚠️ Important: set <span className="font-mono text-amber-300">SYMBOLS_LIST</span> to a comma-separated list of <strong>every pair you trade</strong> (e.g. <span className="font-mono">EURUSD,GBPJPY,USDJPY,US30</span>). One chart attachment covers all of them — but only pairs in this list get reported to VEDD. Anything left out gets no live data and won't auto-copy to TradeLocker.
              </p>
            </div>

            {/* Legacy EAs (collapsed) */}
            <Accordion type="single" collapsible>
              <AccordionItem value="legacy" className="border-gray-700/50">
                <AccordionTrigger className="text-gray-400 text-sm hover:text-gray-300">
                  Legacy individual EAs (for advanced users only)
                </AccordionTrigger>
                <AccordionContent>
                  <div className="grid md:grid-cols-2 gap-4 pt-2">
                    <div className="p-4 bg-gray-900/40 rounded-lg border border-gray-700/40">
                      <h5 className="text-gray-300 font-semibold text-sm mb-2 flex items-center gap-2">
                        <span className="text-green-400">EA 1</span> Chart Data EA
                      </h5>
                      <a href="/downloads/VEDD_ChartData_EA.mq5" download className="inline-flex w-full">
                        <Button variant="outline" size="sm" className="w-full border-gray-600 text-gray-300 hover:bg-gray-800">
                          <Download className="w-3 h-3 mr-2" />
                          VEDD_ChartData_EA.mq5
                        </Button>
                      </a>
                    </div>
                    <div className="p-4 bg-gray-900/40 rounded-lg border border-gray-700/40">
                      <h5 className="text-gray-300 font-semibold text-sm mb-2 flex items-center gap-2">
                        <span className="text-blue-400">EA 2</span> Signal Receiver EA
                      </h5>
                      <a href="/downloads/VEDD_Signal_Receiver_EA.mq5" download className="inline-flex w-full">
                        <Button variant="outline" size="sm" className="w-full border-gray-600 text-gray-300 hover:bg-gray-800">
                          <Download className="w-3 h-3 mr-2" />
                          VEDD_Signal_Receiver_EA.mq5 (v2.02)
                        </Button>
                      </a>
                    </div>
                  </div>
                </AccordionContent>
              </AccordionItem>
            </Accordion>

            {/* Installation + WebRequest */}
            <p className="text-xs text-gray-500 mb-4">
              New to MT5? You'll need the MetaTrader 5 desktop app installed with a demo or live account from your broker first —
              it's free from <a href="https://www.metatrader5.com/en/download" target="_blank" rel="noopener noreferrer" className="text-green-400 underline">metatrader5.com</a> or directly from your broker.
            </p>
            <div className="grid md:grid-cols-2 gap-6">
              <div>
                <h4 className="text-white font-semibold mb-3 flex items-center gap-2">
                  <Target className="w-4 h-4 text-green-400" />
                  Installation Steps
                </h4>
                <ol className="text-sm text-gray-400 space-y-2 list-decimal list-inside">
                  <li>Download the Combined EA file above</li>
                  <li>In MT5, go to <strong className="text-gray-300">File → Open Data Folder</strong> (opens a Windows folder — this is where MT5 keeps its scripts)</li>
                  <li>Navigate to <strong className="text-gray-300">MQL5 → Experts</strong></li>
                  <li>Copy <code className="text-green-400 bg-gray-900 px-1 rounded">VEDD_Combined_EA.mq5</code> into that folder</li>
                  <li>Restart MT5 or right-click <strong className="text-gray-300">Navigator</strong> (the panel on the left showing your indicators/EAs) → Refresh</li>
                  <li>Drag the EA from Navigator onto any chart</li>
                  <li>Enter your <strong className="text-green-400">Server URL</strong>, <strong className="text-green-400">API Key</strong>, and a unique <strong className="text-amber-400">Account Alias</strong></li>
                </ol>
              </div>
              <div>
                <h4 className="text-white font-semibold mb-3 flex items-center gap-2">
                  <Shield className="w-4 h-4 text-amber-400" />
                  Enable WebRequest (required)
                </h4>
                <p className="text-xs text-gray-500 mb-2">
                  This is a one-time MT5 security setting — it whitelists our server so the EA is allowed to send your chart data to VEDD's AI. Without this, MT5 blocks the connection silently.
                </p>
                <ol className="text-sm text-gray-400 space-y-2 list-decimal list-inside">
                  <li>In MT5, go to <strong className="text-gray-300">Tools → Options → Expert Advisors</strong></li>
                  <li>Check <em>"Allow WebRequest for listed URL"</em></li>
                  <li>Click "Add" and paste: <code className="text-green-400 bg-gray-900 px-1 rounded">{baseUrl}</code></li>
                  <li>Click OK to save settings</li>
                  <li>Ensure "Allow Algo Trading" is enabled (green play button in toolbar — lets the EA actually run)</li>
                </ol>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* ── MT5 Connected Terminals ── */}
        <MT5AccountsCard />

        <Card className="bg-gray-800/50 border-gray-700">
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle className="text-white flex items-center gap-2">
                <Layers className="w-5 h-5 text-purple-400" />
                Multi-Timeframe Analysis
              </CardTitle>
              <button onClick={toggleMultiTf} className="text-gray-500 hover:text-white transition-colors">
                <ChevronDown className={`h-4 w-4 transition-transform ${showMultiTf ? '' : '-rotate-90'}`} />
              </button>
            </div>
            <CardDescription>The EA can analyze multiple timeframes for stronger signals</CardDescription>
          </CardHeader>
          {showMultiTf && <CardContent>
            <div className="grid md:grid-cols-3 gap-4">
              <div className="p-4 bg-gray-900/50 rounded-lg border border-purple-700/30">
                <h4 className="text-purple-400 font-semibold mb-2">Scalping (Fast)</h4>
                <p className="text-sm text-gray-400 mb-2">Enable M5 for quick entries</p>
                <Badge className="bg-purple-500/20 text-purple-400">M5, M15</Badge>
              </div>
              <div className="p-4 bg-gray-900/50 rounded-lg border border-blue-700/30">
                <h4 className="text-blue-400 font-semibold mb-2">Day Trading (Default)</h4>
                <p className="text-sm text-gray-400 mb-2">Best for intraday analysis</p>
                <Badge className="bg-blue-500/20 text-blue-400">M15, H1, H4</Badge>
              </div>
              <div className="p-4 bg-gray-900/50 rounded-lg border border-teal-700/30">
                <h4 className="text-teal-400 font-semibold mb-2">Swing Trading</h4>
                <p className="text-sm text-gray-400 mb-2">Enable D1 and W1 for bigger moves</p>
                <Badge className="bg-teal-500/20 text-teal-400">H4, D1, W1</Badge>
              </div>
            </div>
            <div className="mt-4 p-4 bg-green-900/20 border border-green-700/30 rounded-lg">
              <p className="text-green-300 text-sm flex items-start gap-2">
                <TrendingUp className="w-4 h-4 mt-0.5 shrink-0" />
                <span><strong>Pro Tip:</strong> When 60%+ of your selected timeframes align with the signal direction, AI confidence gets a +10% boost. The more timeframes agree, the stronger the signal!</span>
              </p>
            </div>
          </CardContent>}
        </Card>

        <Card className="bg-gray-800/50 border-gray-700">
          <CardHeader>
            <CardTitle className="text-white flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-amber-400" />
              EA Settings Reference
            </CardTitle>
          </CardHeader>
          <CardContent>
            <Accordion type="single" collapsible className="space-y-2">
              <AccordionItem value="connection" className="bg-gray-900/50 rounded-lg border border-gray-700 px-4">
                <AccordionTrigger className="text-white hover:no-underline">
                  <span className="flex items-center gap-2">
                    <Zap className="w-4 h-4 text-yellow-400" />
                    Connection Settings
                  </span>
                </AccordionTrigger>
                <AccordionContent className="text-gray-400">
                  <div className="space-y-3 pt-2">
                    <div className="flex justify-between items-center">
                      <span className="text-green-400 font-mono">API_URL</span>
                      <span>Your AI Trading Vault endpoint URL</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-green-400 font-mono">API_TOKEN</span>
                      <span>Your unique authentication token</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-amber-400 font-mono">CANDLES_TO_SEND</span>
                      <span>Number of candles to send (default: 50)</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-amber-400 font-mono">SEND_INTERVAL_SECONDS</span>
                      <span>How often to send data (default: 300 = 5 min)</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-amber-400 font-mono">INCLUDE_INDICATORS</span>
                      <span>Send RSI, MACD, etc. (default: true)</span>
                    </div>
                  </div>
                </AccordionContent>
              </AccordionItem>

              <AccordionItem value="multitf" className="bg-gray-900/50 rounded-lg border border-gray-700 px-4">
                <AccordionTrigger className="text-white hover:no-underline">
                  <span className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-purple-400" />
                    Multi-Timeframe Settings
                  </span>
                </AccordionTrigger>
                <AccordionContent className="text-gray-400">
                  <div className="space-y-3 pt-2">
                    <div className="flex justify-between items-center">
                      <span className="text-green-400 font-mono">ENABLE_MULTI_TIMEFRAME</span>
                      <span>Enable multi-TF analysis (default: true)</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-purple-400 font-mono">INCLUDE_M5</span>
                      <span>Include 5-minute data (scalping)</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-purple-400 font-mono">INCLUDE_M15</span>
                      <span>Include 15-minute data (default: true)</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-purple-400 font-mono">INCLUDE_H1</span>
                      <span>Include 1-hour data (default: true)</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-purple-400 font-mono">INCLUDE_H4</span>
                      <span>Include 4-hour data (default: true)</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-purple-400 font-mono">INCLUDE_D1</span>
                      <span>Include daily data</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-purple-400 font-mono">INCLUDE_W1</span>
                      <span>Include weekly data (swing trading)</span>
                    </div>
                  </div>
                </AccordionContent>
              </AccordionItem>

              <AccordionItem value="autotrading" className="bg-gray-900/50 rounded-lg border border-gray-700 px-4">
                <AccordionTrigger className="text-white hover:no-underline">
                  <span className="flex items-center gap-2">
                    <Target className="w-4 h-4 text-red-400" />
                    Auto-Trading Settings (Advanced)
                  </span>
                </AccordionTrigger>
                <AccordionContent className="text-gray-400">
                  <div className="p-3 mb-3 bg-red-900/30 border border-red-600/50 rounded-lg">
                    <p className="text-red-300 text-sm flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                      <span><strong>Warning:</strong> Auto-trading is disabled by default. Enable at your own risk. Start with a demo account!</span>
                    </p>
                  </div>
                  <div className="space-y-3">
                    <div className="flex justify-between items-center">
                      <span className="text-red-400 font-mono">ENABLE_AUTO_TRADING</span>
                      <span>Enable automatic trade execution (default: false)</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-amber-400 font-mono">LOT_SIZE</span>
                      <span>Fixed lot size for trades (default: 0.01)</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-amber-400 font-mono">MIN_CONFIDENCE</span>
                      <span>Minimum AI confidence to trade (default: 70)</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-amber-400 font-mono">MAX_OPEN_TRADES</span>
                      <span>Maximum open trades per symbol (default: 1)</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-amber-400 font-mono">DAILY_LOSS_LIMIT</span>
                      <span>Max daily loss in account currency (default: 100)</span>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-amber-400 font-mono">COOLDOWN_SECONDS</span>
                      <span>Wait time between trades (default: 300)</span>
                    </div>
                  </div>
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          </CardContent>
        </Card>

        <Card className="bg-teal-900/20 border-teal-600/30">
          <CardHeader>
            <CardTitle className="text-teal-400 flex items-center gap-2">
              <Activity className="w-5 h-5" />
              What Data Gets Sent
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid md:grid-cols-2 gap-6">
              <div>
                <h4 className="text-white font-semibold mb-3">Candle Data (OHLCV)</h4>
                <ul className="text-sm text-gray-400 space-y-1">
                  <li>• Open, High, Low, Close prices</li>
                  <li>• Volume for each candle</li>
                  <li>• Timestamp for each bar</li>
                  <li>• Symbol and timeframe identifier</li>
                </ul>
              </div>
              <div>
                <h4 className="text-white font-semibold mb-3">Technical Indicators</h4>
                <ul className="text-sm text-gray-400 space-y-1">
                  <li>• RSI (14-period)</li>
                  <li>• MACD (12, 26, 9)</li>
                  <li>• ATR (14-period)</li>
                  <li>• EMA 20, EMA 50, SMA 200</li>
                  <li>• Bollinger Bands (20, 2)</li>
                  <li>• Current Bid/Ask spread</li>
                </ul>
              </div>
            </div>
          </CardContent>
        </Card>

        <div className="text-center">
          <Link href="/user-guide">
            <Button variant="outline" className="mr-4">
              <BookOpen className="w-4 h-4 mr-2" />
              Read Full User Guide
            </Button>
          </Link>
          <Link href="/webhooks">
            <Button variant="outline">
              <Zap className="w-4 h-4 mr-2" />
              Webhook Settings
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
