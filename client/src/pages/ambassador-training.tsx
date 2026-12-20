import { useState, useEffect } from 'react';
import { useQuery, useMutation } from '@tanstack/react-query';
import { useAuth } from '@/hooks/use-auth';
import { apiRequest, queryClient } from '@/lib/queryClient';
import { useToast } from '@/hooks/use-toast';
import type { AmbassadorCertification, AmbassadorTrainingProgress } from '@shared/schema';
import { ambassadorCardsFor, ambassadorAudioFor } from '@shared/ambassador-visuals';
import { ListenButton } from '@/components/listen-button';
import { LessonBreakdown } from '@/components/lesson-breakdown';
import { subjectHeading } from '@shared/lesson-breakdown';
import { ShareButton } from '@/components/share-button';
import { lessonShareText, lessonShareUrl } from '@shared/share-links';
import { LessonPractice } from '@/components/lesson-practice';
import { AMBASSADOR_PRACTICE } from '@shared/ambassador-practice';
import { ZoomableCards } from '@/components/zoomable-cards';
import { ambassadorLessonVisualFor } from '@shared/ambassador-lesson-visuals';
import { LessonVisualBlock } from '@/components/lesson-visual';
import { KnowledgeWorthCard, LessonWorthStrip } from '@/components/knowledge-worth-card';

// Import module images
import socialMediaImg from '@assets/stock_images/social_media_marketi_1d2f1efd.jpg';
import videoCreationImg from '@assets/stock_images/professional_video_r_aada2fa4.jpg';
import liveStreamImg from '@assets/stock_images/live_streaming_video_1e9c8eed.jpg';
import chartAnalysisImg from '@assets/stock_images/trading_chart_analys_8f9ce15e.jpg';
import complianceImg from '@assets/stock_images/business_compliance__a162932c.jpg';
import platformsImg from '@assets/stock_images/trading_platforms_mu_e4e1343a.jpg';

// Import SVG diagram components for accurate pattern education
import {
  DojiDiagram,
  HammerDiagram,
  EngulfingDiagram,
  MorningStarDiagram,
  HeadShouldersDiagram,
  DoubleTopDiagram,
  TriangleDiagram,
  FlagPennantDiagram,
  CupHandleDiagram,
  WedgeDiagram,
  SupportResistanceDiagram,
  RSIDiagram,
  MACDDiagram,
  MovingAveragesDiagram,
  BollingerBandsDiagram,
  VolumeDiagram,
} from '@/components/candlestick-diagrams';
import {
  GraduationCap,
  Video,
  Share2,
  Award,
  DollarSign,
  CheckCircle2, 
  Circle,
  Play,
  Clock,
  Star,
  Users,
  TrendingUp,
  MessageSquare,
  Camera,
  Mic,
  Monitor,
  Target,
  Lightbulb,
  BookOpen,
  Sparkles,
  ChevronRight,
  ChevronLeft,
  Lock,
  Unlock,
  Trophy,
  Megaphone,
  Heart,
  Globe,
  Wallet,
  Coins,
  ExternalLink,
  Copy,
  Shield,
  ShieldCheck,
  Download,
  AlertCircle,
  Zap,
  ArrowRight,
  BarChart2,
  Calendar,
  Brain,
  Cpu,
  Bot,
  Twitter,
  Instagram,
  Linkedin,
  Youtube,
  Hash,
  Radio,
  Phone,
  Wrench
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle, CardFooter } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Separator } from '@/components/ui/separator';
import { Input } from '@/components/ui/input';
import { Link } from 'wouter';
import { motion, AnimatePresence } from 'framer-motion';

interface KeyPoint {
  title?: string;
  description?: string;
  text?: string; // some modules author key points as { text } — rendered as the heading
  icon?: typeof GraduationCap;
}

interface RealWorldExample {
  scenario: string;
  outcome: string;
  lesson: string;
  type: 'success' | 'warning' | 'insight';
}

interface TrainingModule {
  id: string;
  title: string;
  description: string;
  duration: string;
  icon: typeof GraduationCap;
  image?: string;
  lessons: {
    id: string;
    title: string;
    content: string[];
    tips: string[];
    image?: string;
    imageAlt?: string;
    DiagramComponent?: React.ComponentType;
    keyPoints?: KeyPoint[];
    realWorldExamples?: RealWorldExample[];
    guideLink?: {
      text: string;
      section: string;
    };
    quiz?: {
      question: string;
      options: string[];
      correct: number;
    };
  }[];
}

// Interactive Key Point Carousel Component
function KeyPointCarousel({ keyPoints }: { keyPoints: KeyPoint[] }) {
  const [currentIndex, setCurrentIndex] = useState(0);

  const nextPoint = () => setCurrentIndex((prev) => (prev + 1) % keyPoints.length);
  const prevPoint = () => setCurrentIndex((prev) => (prev - 1 + keyPoints.length) % keyPoints.length);

  if (!keyPoints || keyPoints.length === 0) return null;

  return (
    <div className="bg-gradient-to-br from-green-900/30 to-emerald-900/20 border border-green-500/30 rounded-xl p-5 relative overflow-hidden">
      <div className="flex items-center justify-between mb-4">
        <h4 className="font-semibold text-green-400 flex items-center gap-2">
          <Zap className="w-4 h-4" />
          Key Points ({currentIndex + 1}/{keyPoints.length})
        </h4>
        <div className="flex gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={prevPoint}
            className="h-8 w-8 p-0 text-green-400 hover:bg-green-500/20"
          >
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={nextPoint}
            className="h-8 w-8 p-0 text-green-400 hover:bg-green-500/20"
          >
            <ChevronRight className="w-4 h-4" />
          </Button>
        </div>
      </div>

      <div className="relative min-h-32" onTouchStart={(e)=>{(e.currentTarget as any)._x=e.touches[0].clientX}} onTouchEnd={(e)=>{const x=(e.currentTarget as any)._x; if(x==null) return; const dx=e.changedTouches[0].clientX-x; if(dx<-40) nextPoint(); if(dx>40) prevPoint();}}>
        <AnimatePresence mode="wait">
          <motion.div
            key={currentIndex}
            initial={{ opacity: 0, x: 50 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -50 }}
            transition={{ duration: 0.3 }}
            className="relative"
          >
            {(() => {
              const currentPoint = keyPoints[currentIndex];
              const IconComponent = currentPoint.icon || Target;
              return (
                <div className="flex items-start gap-4">
                  <div className="bg-green-500/20 p-3 rounded-lg shrink-0">
                    <IconComponent className="w-6 h-6 text-green-400" />
                  </div>
                  <div>
                    <h5 className="font-medium text-white mb-2">{currentPoint.title ?? currentPoint.text}</h5>
                    {currentPoint.description && <p className="text-gray-300 text-sm leading-relaxed">{currentPoint.description}</p>}
                  </div>
                </div>
              );
            })()}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Progress dots */}
      <div className="flex justify-center gap-2 mt-4" role="tablist" aria-label="Key points navigation">
        {keyPoints.map((point, idx) => (
          <button
            key={idx}
            role="tab"
            aria-selected={idx === currentIndex}
            aria-label={`Go to key point ${idx + 1}: ${point.title}`}
            onClick={() => setCurrentIndex(idx)}
            className={`h-6 min-w-6 px-1 rounded-full transition-all focus:outline-none focus:ring-2 focus:ring-green-500/50 ${
              idx === currentIndex ? 'bg-green-400 w-6' : 'bg-gray-600 hover:bg-gray-500'
            }`}
          />
        ))}
      </div>
    </div>
  );
}

// Real World Example Card Component
function RealWorldExampleCard({ example }: { example: RealWorldExample }) {
  const [isExpanded, setIsExpanded] = useState(false);
  
  const typeStyles = {
    success: {
      bg: 'from-emerald-900/40 to-green-900/20',
      border: 'border-emerald-500/40',
      icon: CheckCircle2,
      iconColor: 'text-emerald-400',
      badge: 'bg-emerald-500/20 text-emerald-300'
    },
    warning: {
      bg: 'from-amber-900/40 to-orange-900/20',
      border: 'border-amber-500/40',
      icon: AlertCircle,
      iconColor: 'text-amber-400',
      badge: 'bg-amber-500/20 text-amber-300'
    },
    insight: {
      bg: 'from-blue-900/40 to-indigo-900/20',
      border: 'border-blue-500/40',
      icon: Lightbulb,
      iconColor: 'text-blue-400',
      badge: 'bg-blue-500/20 text-blue-300'
    }
  };

  const style = typeStyles[example.type];
  const Icon = style.icon;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setIsExpanded(!isExpanded);
    }
  };

  return (
    <motion.div
      layout
      role="button"
      tabIndex={0}
      aria-expanded={isExpanded}
      aria-label={`${example.type === 'success' ? 'Success story' : example.type === 'warning' ? 'Common mistake' : 'Key insight'}: ${example.scenario}`}
      className={`bg-gradient-to-br ${style.bg} border ${style.border} rounded-xl overflow-hidden cursor-pointer focus:outline-none focus:ring-2 focus:ring-green-500/50`}
      onClick={() => setIsExpanded(!isExpanded)}
      onKeyDown={handleKeyDown}
    >
      <div className="p-4">
        <div className="flex items-start gap-3">
          <div className={`p-2 rounded-lg ${style.badge}`}>
            <Icon className={`w-5 h-5 ${style.iconColor}`} />
          </div>
          <div className="flex-1">
            <div className="flex items-center gap-2 mb-1">
              <Badge className={style.badge}>
                {example.type === 'success' ? 'Success Story' : example.type === 'warning' ? 'Common Mistake' : 'Key Insight'}
              </Badge>
            </div>
            <p className="text-white font-medium text-sm">{example.scenario}</p>
          </div>
          <motion.div
            animate={{ rotate: isExpanded ? 90 : 0 }}
            transition={{ duration: 0.2 }}
          >
            <ChevronRight className="w-5 h-5 text-gray-400" />
          </motion.div>
        </div>

        <AnimatePresence>
          {isExpanded && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.3 }}
              className="mt-4 space-y-3"
            >
              <div className="bg-black/30 rounded-lg p-3">
                <p className="text-xs text-gray-400 uppercase tracking-wide mb-1">What Happened</p>
                <p className="text-gray-200 text-sm">{example.outcome}</p>
              </div>
              <div className="bg-black/30 rounded-lg p-3">
                <p className="text-xs text-gray-400 uppercase tracking-wide mb-1">The Lesson</p>
                <p className="text-gray-200 text-sm flex items-start gap-2">
                  <ArrowRight className="w-4 h-4 text-green-400 shrink-0 mt-0.5" />
                  {example.lesson}
                </p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

// Weekly content schedule for ambassadors
const weeklySchedule = [
  { day: 'Monday', action: 'Drop a YouTube Tutorial 🎥', details: 'Deep dive content: "I let VEDD AI trade for me all week — here\'s the bag report" OR MT5 EA setup, Solana scanner walkthrough, prop firm drawdown guide. Make it educational AND entertaining. Show results. Real talk, no fluff.', icon: Video },
  { day: 'Tuesday', action: 'Quick Tip Reel 🔥', details: '30-60 sec banger — "Here\'s the one thing most traders don\'t know about [VEDD feature]." Street energy, fast cuts, text overlays. Show the AI doing something that looks impossible. Hook in the first 2 seconds or you lost \'em.', icon: Camera },
  { day: 'Wednesday', action: 'Go Live — Pull Up on \'Em 🎙️', details: 'Real-time chart analysis with the community OR live VEDD AI demo. Take requests from chat, analyze live charts, show signals dropping. This is where trust gets built. Be authentic, answer questions, keep it moving.', icon: Mic },
  { day: 'Thursday', action: 'Signal Drop + Proof Post 📊', details: 'Screen-record a live VEDD signal hitting — show entry, SL, TP, confidence score. If it won: celebrate it. If it missed: be transparent and show how risk was managed. The streets respect honesty more than fake flexing.', icon: TrendingUp },
  { day: 'Friday', action: 'EA Generator or Sol Scanner Demo 🤖', details: 'Generate an MT5 EA or run the Sol Scanner live on camera. Show the download, show it loading into MetaTrader or scanning tokens. "No coding, no cap." Short, punchy, straight to the W.', icon: Monitor },
  { day: 'Saturday', action: 'X/Twitter Space or Community Q&A 💬', details: 'Host a spaces or drop a thread answering the real questions from your community. Address objections, share features, hype the platform authentically. Pull in other ambassadors — collaboration > competition.', icon: MessageSquare },
  { day: 'Sunday', action: 'Weekly Bag Report + CTA 💰', details: 'Recap the week — what VEDD did, what the AI found, what your community said. Build FOMO naturally. End with the link and a clear CTA: "Free plan is still up — stop sleeping on it." Close the week strong.', icon: Megaphone }
];

// Success metrics for ambassadors
const successMetrics = [
  { metric: 'Subscriber Growth', description: 'Growth on YouTube and social platforms tied to chart analysis content', icon: TrendingUp },
  { metric: 'Engagement Rate', description: 'Increase in live attendance and tutorial views', icon: Heart },
  { metric: 'Conversions', description: 'Track sign-ups to AI Trading Vault linked to ambassador content', icon: Target },
  { metric: 'Community Building', description: 'Build a following of traders who rely on you for chart insights', icon: Users }
];

// Ideal candidate traits
const idealCandidateTraits = [
  'You can go live and break down a chart without flinching — real traders trust real energy, not a script',
  'You can make complex stuff hit simple — whether your audience is a beginner or a pro, they understand you',
  'You move authentic on camera — your community buys YOU first, then the platform',
  'You\'re actually in the markets — your credibility comes from living what you teach, not just talking about it',
  'You\'re consistent — one viral post is luck, showing up every week is a real ambassador brand',
  'You understand the community — you\'re from these streets financially, and you\'re paying it forward'
];

// Core responsibilities
const coreResponsibilities = [
  {
    title: 'Drop Real Content 🎥',
    items: [
      'Weekly YouTube tutorials — real platform walkthroughs, not scripted infomercials. Show results, show your face, show real trades. That\'s what the community respects.',
      'Short-form fire — TikTok and IG Reels that hook in 2 seconds. Tips, AI breakdowns, "POV" content, chart analysis reveals. Make people stop scrolling.'
    ]
  },
  {
    title: 'Show Up Live 🎙️',
    items: [
      'Pull up on YouTube Live, IG Live, or X Spaces and analyze charts in real time with your community. The comments will tell you what they need to see — deliver it.',
      'Be the resource. When people in your community have trading questions, you\'re the one they think of first. That\'s how you build real loyalty.'
    ]
  },
  {
    title: 'Build the Community 🤝',
    items: [
      'Shine light on wins from your community members — when one of your people gets a W, put them on. That builds ride-or-die loyalty that no ad can buy.',
      'Stay active in comments, DMs, groups, Discord servers. People invest in platforms when they feel seen and heard. Be that person for VEDD.'
    ]
  },
  {
    title: 'Represent the Brand Right 💎',
    items: [
      'VEDD is for everyone the financial industry slept on. That\'s the energy you bring — accessible, real, and built for communities that deserve better tools.',
      'Stay aligned with what\'s dropping on the platform — new features, campaigns, market moments. Your content should feel current, not outdated.'
    ]
  },
  {
    title: 'Grow the Bag — Yours and Theirs 💰',
    items: [
      'Every piece of content has a purpose — educate, entertain, and convert. End every video with a clear CTA. Your referral link should be everywhere.',
      'Track what\'s working. Which content gets people clicking? What questions lead to signups? Data tells you where to put your energy next.'
    ]
  }
];

// Compensation structure
const compensationInfo = {
  base: 'Monthly stipend (negotiable based on experience and reach)',
  incentives: 'Bonuses tied to sign-ups, conversions, and engagement metrics',
  perks: ['Early access to new features', 'Branded gear', 'Opportunities to co-create educational campaigns']
};

const trainingModules: TrainingModule[] = [
  {
    id: 'intro',
    title: 'Introduction to AI Trading Vault',
    description: 'Learn what makes AI Trading Vault unique and how it helps traders',
    duration: '15 min',
    icon: BookOpen,
    image: chartAnalysisImg,
    lessons: [
      {
        id: 'intro-1',
        title: 'What is AI Trading Vault?',
        content: [
          'AI Trading Vault is a cutting-edge chart analysis platform designed to empower traders and analysts with intuitive tools for technical market insights',
          'Our mission is to make professional-grade charting accessible, educational, and community-driven',
          'Features include AI-powered chart analysis, EA generation, marketplace, and social trading',
          'Phase 1 Futures trading is now live — connect Tradovate, trade NQ/ES/YM/GC with real-time prop firm drawdown tracking',
          'Available for Forex, Stocks, Crypto, Futures, and Indices traders on MT5, TradingView, TradeLocker, and NinjaTrader 8'
        ],
        keyPoints: [
          { title: 'AI-Powered Analysis', description: 'Upload any chart screenshot and get instant pattern recognition, trend analysis, and trading recommendations powered by GPT-4o.', icon: Sparkles },
          { title: 'Expert Advisor Generation', description: 'Turn your chart analysis into automated trading strategies - no coding required. Generate MT5 EA code with one click.', icon: Target },
          { title: 'Marketplace & Community', description: 'Share your strategies, subscribe to top performers, and earn passive income from your trading expertise.', icon: Users },
          { title: 'Futures AI Live Feed', description: 'A continuous AI scanner watches NQ, ES, YM, GC, CL every 2 minutes — posting live BUY/SELL signals with entry, SL, TP, and confidence score. Auto-halts when prop firm daily loss limit is hit.', icon: TrendingUp },
          { title: 'NinjaTrader 8 EA Generator', description: 'Generate production-ready NinjaScript C# strategies with daily loss circuit breakers and prop firm rules baked in — zero coding required.', icon: Bot }
        ],
        realWorldExamples: [
          { scenario: 'A beginner trader uploaded their first EUR/USD chart', outcome: 'The AI identified a hidden Head & Shoulders pattern they would have missed, saving them from a losing trade', lesson: 'AI analysis catches patterns that human eyes often overlook, especially for newer traders', type: 'success' },
          { scenario: 'Trying to analyze charts manually during high volatility', outcome: 'Traders often make emotional decisions when markets move fast, leading to costly mistakes', lesson: 'AI provides objective analysis without emotional bias, helping you stay disciplined', type: 'insight' }
        ],
        tips: [
          'Emphasize that AI Trading Vault makes professional-grade charting accessible to everyone',
          'Highlight the educational and community-driven aspects of the platform'
        ]
      },
      {
        id: 'intro-2',
        title: 'Key Value Propositions',
        content: [
          'Save hours of manual chart analysis with AI automation',
          'Generate professional EA code without programming knowledge',
          'Earn passive income by sharing strategies in the marketplace',
          'Join a community of like-minded traders',
          'Access intuitive tools for technical market insights'
        ],
        keyPoints: [
          { title: 'Time Savings', description: 'What used to take 30-60 minutes of manual analysis now happens in seconds. Upload your chart, get instant insights.', icon: Clock },
          { title: 'No Coding Required', description: 'Generate professional MT5 Expert Advisors without writing a single line of code. AI does the heavy lifting.', icon: Zap },
          { title: 'Passive Income', description: 'Publish your successful strategies in the marketplace. Earn recurring income when other traders subscribe.', icon: Coins }
        ],
        realWorldExamples: [
          { scenario: 'A part-time trader with a full-time job', outcome: 'Used AI analysis during lunch breaks to identify setups, then placed trades after work. Saved 2+ hours daily.', lesson: 'AI Trading Vault fits around your schedule - analyze charts anytime, anywhere', type: 'success' },
          { scenario: 'Trader paid $500 for a custom EA that didn\'t work', outcome: 'Many traders waste money on EAs that don\'t match their strategy', lesson: 'With AI Trading Vault, you generate EAs based on YOUR analysis - no wasted money on generic solutions', type: 'warning' },
          { scenario: 'Prop firm trader passed a Topstep $50K challenge', outcome: 'Used VEDD\'s Tradovate connection and drawdown gauge to monitor their trailing drawdown limit in real time — never got caught off-guard by a breach', lesson: 'Real-time prop firm drawdown tracking means you trade with confidence, not guesswork', type: 'success' },
          { scenario: 'NinjaTrader trader spent 3 days trying to code a stop-loss strategy', outcome: 'Gave up and found VEDD Futures EA Generator — downloaded a NQ strategy with ATR stops and daily loss circuit breaker in under 2 minutes', lesson: 'You don\'t need to know C# to automate futures trading. VEDD generates NinjaScript for you.', type: 'insight' }
        ],
        tips: [
          'Focus on time-saving benefits for busy traders',
          'Mention the earning potential through the marketplace'
        ],
        quiz: {
          question: 'What is the main benefit of AI Trading Vault for traders?',
          options: [
            'Free trading signals',
            'AI-powered chart analysis that saves time',
            'Guaranteed profits',
            'Free trading platform'
          ],
          correct: 1
        }
      }
    ]
  },
  {
    id: 'platforms-intro',
    title: 'Trading Platforms Explained',
    description: 'Introduction to MT5, TradingView, TradeLocker, Tradovate, and NinjaTrader 8 for first-time traders',
    duration: '20 min',
    icon: Monitor,
    image: platformsImg,
    lessons: [
      {
        id: 'platforms-1',
        title: 'What are Trading Platforms?',
        content: [
          'Trading platforms are software applications that connect you to financial markets',
          'They let you view price charts, place buy/sell orders, and manage your trades',
          'Think of them like apps for trading - similar to how banking apps let you manage money',
          'AI Trading Vault works with charts from any of these platforms for analysis',
          'Each platform has unique features, but they all show the same market data'
        ],
        keyPoints: [
          { title: 'Your Window to Markets', description: 'Trading platforms show you real-time prices, charts, and allow you to execute trades - like a stock market dashboard.', icon: Monitor },
          { title: 'Charts Are Universal', description: 'Whether you use MT5, TradingView, or TradeLocker - price charts look the same. AI Trading Vault analyzes them all.', icon: TrendingUp },
          { title: 'Free to Start', description: 'All three major platforms offer free versions. You can start learning without any cost.', icon: Coins }
        ],
        realWorldExamples: [
          { scenario: 'First-time trader confused by platform choice', outcome: 'Spent weeks researching instead of trading, felt paralyzed by options', lesson: 'Any platform works! Start with TradingView (browser-based) and upgrade later if needed', type: 'warning' }
        ],
        tips: [
          'Use simple analogies like "trading app" or "market viewer"',
          'Emphasize that AI Trading Vault accepts screenshots from any platform'
        ]
      },
      {
        id: 'platforms-2',
        title: 'MetaTrader 5 (MT5)',
        content: [
          'MT5 is one of the most popular trading platforms worldwide, especially for Forex',
          'Created by MetaQuotes and used by millions of traders globally',
          'Offers advanced charting, multiple timeframes, and automated trading (Expert Advisors)',
          'Available as desktop software (Windows/Mac) and mobile apps (iOS/Android)',
          'Most Forex brokers provide free MT5 access when you open an account',
          'AI Trading Vault can generate MT5 Expert Advisor (EA) code from your chart analysis'
        ],
        keyPoints: [
          { title: 'Industry Standard', description: 'MT5 is used by 80%+ of Forex brokers worldwide. Learning it opens doors to almost any broker.', icon: Globe },
          { title: 'Automated Trading', description: 'Expert Advisors (EAs) can trade for you 24/7 based on your rules. AI Trading Vault generates these automatically.', icon: Zap },
          { title: 'Live Data Streaming', description: 'Our MT5 Chart Data EA streams real-time prices directly to AI Trading Vault for continuous analysis.', icon: TrendingUp }
        ],
        realWorldExamples: [
          { scenario: 'Trader wanted automated trading but couldn\'t code', outcome: 'Used AI Trading Vault to generate MT5 EA from chart analysis - trading within hours instead of weeks', lesson: 'You don\'t need programming skills to automate your trading with MT5 + AI Trading Vault', type: 'success' },
          { scenario: 'Downloaded MT5 EA from unknown source', outcome: 'The EA made unauthorized trades and depleted the account', lesson: 'Always use trusted sources for EAs. AI Trading Vault generates transparent, reviewable code', type: 'warning' }
        ],
        tips: [
          'Mention that MT5 is free to download and use',
          'Explain that our MT5 Chart Data EA can stream live data to AI Trading Vault'
        ],
        quiz: {
          question: 'What is MetaTrader 5 (MT5) primarily used for?',
          options: [
            'Social media posting',
            'Trading Forex and other financial markets',
            'Video editing',
            'Email management'
          ],
          correct: 1
        }
      },
      {
        id: 'platforms-3',
        title: 'TradingView',
        content: [
          'TradingView is a web-based charting platform with powerful analysis tools',
          'Known for its beautiful charts, social features, and huge community of traders',
          'Works directly in your browser - no software download required',
          'Offers free tier with basic features, and paid plans for advanced tools',
          'Great for sharing chart ideas and learning from other traders',
          'Supports stocks, crypto, Forex, futures, and more from many exchanges'
        ],
        keyPoints: [
          { title: 'No Download Needed', description: 'Access from any device with a browser - phone, tablet, laptop, or work computer.', icon: Globe },
          { title: 'Community Learning', description: '50+ million users share chart ideas, strategies, and market commentary. Learn from the crowd.', icon: Users },
          { title: 'Beautiful Charts', description: 'Intuitive interface with 100+ indicators. Screenshots work perfectly with AI Trading Vault analysis.', icon: Camera }
        ],
        realWorldExamples: [
          { scenario: 'Beginner learned chart patterns by following experienced traders', outcome: 'Absorbed years of knowledge in months by studying public TradingView ideas', lesson: 'TradingView\'s social features accelerate your learning curve significantly', type: 'success' },
          { scenario: 'Trader analyzed charts on work computer without installing software', outcome: 'Could check setups during lunch break without IT restrictions', lesson: 'Browser-based access means you can trade-ready analysis from anywhere', type: 'insight' }
        ],
        tips: [
          'Highlight that TradingView works on any device with a browser',
          'Mention the active community where traders share analysis'
        ]
      },
      {
        id: 'platforms-4',
        title: 'TradeLocker',
        content: [
          'TradeLocker is a modern trading platform designed for prop trading firms',
          'Features a clean, intuitive interface optimized for quick execution',
          'Popular with funded traders and prop firm participants',
          'Offers integrated TradingView charts for advanced analysis',
          'AI Trading Vault can send trading signals directly to TradeLocker via webhooks',
          'Great choice for traders who want a streamlined, professional experience'
        ],
        keyPoints: [
          { title: 'Prop Firm Ready', description: 'Designed specifically for funded traders. Many prop firms use TradeLocker as their execution platform.', icon: Award },
          { title: 'Webhook Integration', description: 'AI Trading Vault sends signals directly to TradeLocker - automate your entries and exits.', icon: Zap },
          { title: 'TradingView Built-In', description: 'Get TradingView charts integrated directly in TradeLocker for seamless analysis + execution.', icon: TrendingUp }
        ],
        realWorldExamples: [
          { scenario: 'Prop trader needed fast execution during news events', outcome: 'TradeLocker\'s clean interface allowed rapid order placement without clutter', lesson: 'A streamlined platform can mean the difference between catching a move and missing it', type: 'success' },
          { scenario: 'Trader passed prop firm challenge using AI Trading Vault + TradeLocker webhooks', outcome: 'Automated signal delivery ensured consistent execution of the strategy', lesson: 'Webhook integration removes emotion and delay from trade execution', type: 'insight' }
        ],
        tips: [
          'Explain that prop firms give traders capital to trade with',
          'Mention our webhook integration for automated signal delivery'
        ]
      },
      {
        id: 'platforms-5',
        title: 'How AI Trading Vault Works With These Platforms',
        content: [
          'Upload: Take a screenshot of your chart from any platform and upload to AI Trading Vault',
          'Analyze: Our AI examines patterns, trends, and key levels automatically',
          'Generate: Create Expert Advisor code for MT5, NinjaScript for NinjaTrader 8, or set up webhooks for TradeLocker',
          'Stream: Use our MT5 EA to send live chart data for real-time AI analysis',
          'Futures: Connect Tradovate directly — live account balance, drawdown gauge, and trade execution without leaving VEDD',
          'Trade: Apply the AI insights on your preferred platform'
        ],
        keyPoints: [
          { title: 'Universal Compatibility', description: 'Any chart screenshot works. MT5, TradingView, TradeLocker, NinjaTrader, or even a phone photo of your screen.', icon: Camera },
          { title: '5-Step Workflow', description: 'Upload → Analyze → Generate → Connect → Trade. The same simple process works across all platforms.', icon: Target },
          { title: 'Futures Native Integration', description: 'For futures traders: connect Tradovate directly. Execute NQ/ES/YM/GC trades and track prop firm drawdown rules in real time.', icon: TrendingUp }
        ],
        realWorldExamples: [
          { scenario: 'Trader switched from MT5 to TradingView mid-strategy', outcome: 'AI Trading Vault analyzed both platforms\' charts seamlessly - no learning curve', lesson: 'Platform-agnostic analysis means you can switch tools without retraining', type: 'success' }
        ],
        tips: [
          'Walk through the simple upload process step by step',
          'Show how analysis works regardless of which platform they use'
        ],
        quiz: {
          question: 'How does AI Trading Vault receive charts from these platforms?',
          options: [
            'It requires special software installation',
            'Users upload screenshots or use our MT5 EA for live data',
            'It only works with one specific platform',
            'Charts are automatically synced without user action'
          ],
          correct: 1
        }
      },
      {
        id: 'platforms-6',
        title: 'Choosing the Right Platform',
        content: [
          'MT5: Best for Forex traders who want automated trading (EAs) and broker integration',
          'TradingView: Best for visual analysis, community learning, and multi-market coverage',
          'TradeLocker: Best for Forex/indices prop traders wanting modern, streamlined execution',
          'Tradovate + NinjaTrader 8: Best for futures traders (NQ, ES, YM, GC, CL) — especially prop firm challenges',
          'Many traders use multiple platforms - e.g., TradingView for analysis, MT5 or NinjaTrader for execution',
          'AI Trading Vault supports all of them, so start with what feels comfortable'
        ],
        keyPoints: [
          { title: 'MT5 = Forex Automation', description: 'Choose MT5 if you want Expert Advisors to trade Forex automatically, or if your broker requires it.', icon: Zap },
          { title: 'TradingView = Learning', description: 'Choose TradingView if you\'re learning, want community insights, or trade multiple markets.', icon: Users },
          { title: 'TradeLocker = Forex Prop Trading', description: 'Choose TradeLocker if you\'re trading Forex with a prop firm or want webhook-based signal execution.', icon: Award },
          { title: 'Tradovate + NT8 = Futures Prop', description: 'Choose Tradovate + NinjaTrader 8 if you trade US futures — VEDD manages your drawdown and generates your NinjaScript strategy.', icon: TrendingUp }
        ],
        realWorldExamples: [
          { scenario: 'Trader uses TradingView for analysis + MT5 for execution', outcome: 'Gets best of both worlds: social learning + automated trading', lesson: 'Many successful traders use multiple platforms for different purposes', type: 'insight' },
          { scenario: 'Futures prop firm trader was manually calculating trailing drawdown on a spreadsheet', outcome: 'Switched to VEDD Tradovate integration — drawdown gauge updates every refresh automatically', lesson: 'The right tools eliminate the mental load of rule-tracking so you can focus on trading', type: 'success' }
        ],
        tips: [
          'Reassure beginners that there is no wrong choice',
          'Suggest starting with TradingView for learning since it\'s browser-based',
          'For futures/prop firm audience: lead with Tradovate + NinjaTrader 8 — this is a strong differentiator vs other AI trading tools'
        ]
      }
    ]
  },
  {
    id: 'features',
    title: 'Core Features Deep Dive',
    description: 'Master all features to explain them confidently',
    duration: '45 min',
    icon: Target,
    image: chartAnalysisImg,
    lessons: [
      {
        id: 'features-1',
        title: 'Chart Analysis Features',
        content: [
          'Upload any chart screenshot for instant AI analysis',
          'Multi-timeframe analysis combines signals from M15, H1, H4, D1',
          'Pattern recognition identifies 20+ chart patterns',
          'Entry/exit points with specific price levels',
          'Risk/reward calculations for trade planning'
        ],
        tips: [
          'Demo the upload process in your videos',
          'Show real examples of analysis results'
        ],
        guideLink: {
          text: 'See User Guide: Chart Analysis',
          section: 'chart-analysis'
        }
      },
      {
        id: 'features-1b',
        title: 'The Science Behind AI Confidence %',
        content: [
          'The AI confidence percentage reflects how strongly the analysis supports the trade recommendation',
          'GPT-4o evaluates multiple technical factors and assigns Low, Medium, or High confidence',
          'These labels are converted to percentages: Low (40-55%), Medium (56-74%), High (75-95%)',
          'Multi-timeframe analysis can boost or reduce the final score based on timeframe agreement',
          'Higher confidence = more technical factors aligning in the same direction'
        ],
        keyPoints: [
          { title: 'Pattern Confluence', description: 'When multiple patterns appear together (e.g., double bottom + bullish engulfing), confidence increases. One pattern alone = lower confidence.', icon: TrendingUp },
          { title: 'Indicator Agreement', description: 'RSI, MACD, and moving averages all pointing the same direction? Higher confidence. Mixed signals = lower confidence.', icon: Target },
          { title: 'Support/Resistance Alignment', description: 'Entry points near strong support/resistance levels with good risk-reward ratios increase confidence. Random entry levels = lower.', icon: Shield },
          { title: 'Volume Confirmation', description: 'Breakouts with high volume are more reliable. Price moves on low volume get lower confidence scores.', icon: TrendingUp },
          { title: 'Timeframe Agreement (+10% Boost)', description: 'When 60%+ of analyzed timeframes agree on direction, AI adds a 10% confidence boost. Conflicting timeframes reduce the score.', icon: Zap }
        ],
        realWorldExamples: [
          { scenario: 'EUR/USD shows Head & Shoulders on H4 with RSI divergence and MACD crossover', outcome: 'AI assigns 85% confidence - multiple strong signals align for a bearish reversal', lesson: 'Pattern + indicator confluence = high confidence. The more factors agree, the higher the score', type: 'success' },
          { scenario: 'GBP/JPY has a hammer candle but RSI is neutral and no clear trend', outcome: 'AI assigns 52% confidence - one bullish signal but nothing else confirms', lesson: 'Single patterns without confirmation get low confidence. Wait for more alignment', type: 'warning' },
          { scenario: 'Multi-timeframe analysis: M15 bullish, H1 bullish, H4 bullish, D1 neutral', outcome: '3 of 4 timeframes agree (75%) - AI adds +10% confidence boost to base score', lesson: 'Multi-timeframe alignment is powerful. When most timeframes agree, the trade has higher probability', type: 'insight' }
        ],
        tips: [
          'Explain that confidence is NOT a prediction of profit - it measures signal quality',
          'Higher confidence = more evidence, but risk management is still essential',
          'Use the 70%+ threshold as a starting point for quality trade setups',
          'Show how multi-timeframe analysis increases confidence when timeframes align'
        ],
        quiz: {
          question: 'What happens to AI confidence when 60%+ of timeframes agree on direction?',
          options: [
            'Confidence stays the same',
            'Confidence gets a +10% boost',
            'Confidence is reduced by 10%',
            'The analysis is rejected'
          ],
          correct: 1
        }
      },
      {
        id: 'features-1c',
        title: 'How Stop Loss (SL) Is Determined',
        content: [
          'The AI analyzes the chart to suggest Stop Loss levels based on visible technical structure',
          'SL placement considers: recent swing highs/lows, support/resistance levels, and pattern boundaries',
          'For multi-timeframe analysis, the dominant timeframe (highest confidence) influences SL distance',
          'Longer timeframes (H4, D1) typically have wider SLs to account for normal price fluctuation',
          'Shorter timeframes (M15, H1) have tighter SLs for scalping and intraday trades'
        ],
        keyPoints: [
          { title: 'Pattern-Based SL', description: 'For a Head & Shoulders, SL goes above the right shoulder. For Double Bottom, SL goes below the second low. Pattern structure defines logical invalidation points.', icon: TrendingUp },
          { title: 'Timeframe-Appropriate', description: 'H4/D1 signals have wider stops (50-150 pips) to avoid noise. M15/H1 signals have tighter stops (20-50 pips) for faster trades.', icon: Clock },
          { title: 'Support/Resistance Placement', description: 'AI places SL just beyond key S/R levels - a few pips past support for longs, past resistance for shorts. This protects against false breakouts.', icon: Shield },
          { title: 'ATR Consideration', description: 'When ATR (Average True Range) data is available from live MT5 feed, the AI factors in current volatility to avoid stops that are too tight.', icon: BarChart2 },
          { title: 'Risk-Reward Alignment', description: 'SL is balanced against Take Profit to maintain at least 1:2 risk-reward ratio. If SL would be too wide, the AI may suggest waiting for better entry.', icon: Target }
        ],
        realWorldExamples: [
          { scenario: 'H4 EUR/USD bullish signal during high volatility week', outcome: 'AI suggests 80-pip SL below recent swing low, wider than usual due to increased ATR', lesson: 'Volatile markets need wider stops. Tight SLs get stopped out by normal price noise.', type: 'insight' },
          { scenario: 'M15 scalp trade with 15-pip stop loss', outcome: 'Trade stopped out by a brief spike before reversing in the expected direction', lesson: 'Very tight SLs on short timeframes are risky. Consider the timeframe\'s typical range before trading.', type: 'warning' },
          { scenario: 'Multi-timeframe analysis with H1 as dominant bullish signal', outcome: 'SL placed 35 pips below H1 support, matching the H1 timeframe\'s average range', lesson: 'The dominant timeframe determines SL distance. This ensures the SL matches the signal\'s expected holding period.', type: 'success' }
        ],
        tips: [
          'Explain that SL is AI-suggested, not guaranteed - always verify with your own analysis',
          'Show how dominant timeframe affects SL distance in multi-timeframe analysis',
          'Remind users that wider SLs need smaller position sizes to maintain proper risk',
          'Emphasize: never trade without a stop loss, and never move it further away from entry'
        ],
        quiz: {
          question: 'Why do longer timeframes (H4, D1) typically have wider stop losses?',
          options: [
            'Because the AI makes mistakes on higher timeframes',
            'To account for normal price fluctuation and avoid getting stopped out by noise',
            'Because higher timeframes are more profitable',
            'Stop loss distance is always the same regardless of timeframe'
          ],
          correct: 1
        }
      },
      {
        id: 'features-2',
        title: 'EA Generation',
        content: [
          'One-click EA code generation from any analysis',
          'Supports MT5, TradingView Pine Script, and TradeLocker',
          'Code includes proper risk management',
          'Customizable parameters for your trading style'
        ],
        tips: [
          'Explain that no coding knowledge is required',
          'Show how easy it is to download and use the code'
        ],
        guideLink: {
          text: 'See User Guide: EA Code Generation',
          section: 'ea-generation'
        }
      },
      {
        id: 'features-3',
        title: 'Marketplace & Social',
        content: [
          'EA Marketplace for buying and selling strategies',
          'Social Hub for following traders and sharing analyses',
          'Referral program for earning credits',
          'Achievement system for gamified progress'
        ],
        tips: [
          'Highlight the passive income opportunity',
          'Explain the social proof from community engagement'
        ],
        guideLink: {
          text: 'See User Guide: EA Marketplace',
          section: 'marketplace'
        },
        quiz: {
          question: 'How many platforms can AI Trading Vault generate EA code for?',
          options: ['1', '2', '3', '5'],
          correct: 2
        }
      },
      {
        id: 'features-4',
        title: 'Webhook Signal System & MT5 Trade Copier',
        content: [
          'Webhook Signal System: Send trading signals to TradeLocker, TradingView, or custom endpoints',
          'Triggers include: chart analysis completion, multi-timeframe synthesis, MT5 trade signals, or manual',
          'MT5 Trade Copier: Download EA that monitors your MT5 trades and relays them to other platforms',
          'EA AI Live Refresh: EAs can request fresh AI analysis using real-time market data',
          'API tokens authenticate your EAs securely - same token works for both features',
          'Test webhooks before going live with services like webhook.site'
        ],
        tips: [
          'Show how easy it is to set up trade copying from MT5 to TradeLocker',
          'Demonstrate the webhook testing feature in your tutorials',
          'Explain how automation saves time and reduces missed opportunities'
        ]
      },
      {
        id: 'features-5',
        title: 'MT5 Chart Data EA for Live AI Refresh',
        content: [
          'Chart Data EA (v3.60) sends live price data directly from MT5 to AI Trading Vault',
          'Dedicated page at /mt5-chart-data with full setup guide, token generation, and EA download',
          'Multi-Timeframe Analysis: ANALYZE_* settings control which timeframes send data to AI (M5, M15, H1, H4, D1, W1)',
          'Allowed Chart Timeframes: TRADE_ON_* settings control which chart timeframes can execute trades',
          'Connected Pairs Display: View all active MT5 connections on Dashboard with prices, hourly breakouts, and volume',
          'Sends OHLCV candle data plus technical indicators (RSI, MACD, ATR, Bollinger Bands, Moving Averages)',
          'Uses your broker\'s actual price feed for more accurate AI analysis',
          'When 60%+ of timeframes align with the signal, AI confidence gets a +10% boost!',
          'Auto-Trading capability (disabled by default) with risk management and daily loss limits',
          'Same API token used for MT5 Trade Copier works for Chart Data EA'
        ],
        tips: [
          'Direct viewers to /mt5-chart-data for the complete setup experience',
          'Highlight the Multi-Timeframe Analysis feature as a key differentiator',
          'Demo the setup process: visit page, create token, download EA, configure in MT5',
          'Show how timeframe alignment boosts confidence for stronger signals',
          'Explain M5 is great for scalpers, W1 is ideal for swing traders',
          'Show the Connected Pairs display on Dashboard - great for monitoring multiple pairs'
        ]
      },
      {
        id: 'features-5b',
        title: 'Trading Hours Filter (UTC)',
        content: [
          'NEW: Control exactly when the EA is allowed to trade',
          'Set Start Hour and End Hour in UTC (e.g., 8-20 for London/NY overlap)',
          'Enable/Disable trading for each day of the week (Sunday through Saturday)',
          'Useful for avoiding low-liquidity overnight sessions',
          'Perfect for session-based strategies (Asian, London, New York)'
        ],
        tips: [
          'Explain that UTC 8-20 covers both London and New York sessions',
          'Show how to disable Sunday/Saturday for Forex trading',
          'Demonstrate different session setups for various strategies'
        ]
      },
      {
        id: 'features-6',
        title: 'News-Aware Smart Trading (Expanded)',
        content: [
          'NEW v3.60: Expanded News Filter with 4 sub-categories:',
          '',
          '📊 IMPACT LEVEL FILTERS:',
          '  • Block on HIGH Impact News (NFP, FOMC - default ON)',
          '  • Block on MEDIUM Impact News',
          '  • Block on LOW Impact News',
          '',
          '⏰ TIMING SETTINGS:',
          '  • Minutes BEFORE News to pause trading (default: 30)',
          '  • Minutes AFTER News to resume trading (default: 15)',
          '  • Close open trades before news (optional)',
          '',
          '📈 SENTIMENT SETTINGS:',
          '  • Block on Conflicting Sentiment',
          '  • Require Aligned News (only trade when news confirms)',
          '  • Min News Score threshold (0-100 for bullish news)',
          '  • Min Absolute Score (0-100, trades on +/- extremes)',
          '  • Trade On Extreme News (only trade on significant sentiment)',
          '',
          '📅 EVENT TYPE FILTERS:',
          '  • Block on NFP (Non-Farm Payrolls)',
          '  • Block on FOMC/Fed Decisions',
          '  • Block on CPI/Inflation Data',
          '  • Block on GDP Releases',
          '  • Block on Interest Rate Decisions',
          '  • Block on Employment Data'
        ],
        tips: [
          'Show viewers the 4 categories in MT5 EA inputs',
          'Emphasize NFP and FOMC as the most important to block',
          'Explain the timing settings - 30 min before, 15 min after is a good default',
          'Demo how the Close Trades Before News feature protects open positions'
        ]
      },
      {
        id: 'features-7',
        title: 'Active Trade Management (v3.60)',
        content: [
          'EA actively manages open trades based on momentum, volume, and trailing stops',
          'TRAILING STOP: 3 modes available - Fixed pips, ATR-based (adapts to volatility), or Breakeven+Trail',
          'BREAKEVEN: Auto-moves stop loss to entry + lock pips once profit target is reached',
          'MOMENTUM EXITS: Closes trades when RSI hits overbought/oversold or MACD reverses',
          'VOLUME MANAGEMENT: Optionally close trades when market volume drops significantly',
          'All settings fully configurable - traders can enable/disable each feature individually'
        ],
        tips: [
          'Highlight how trailing stops automatically lock in profits as trades move favorably',
          'Explain ATR-based trailing adapts to market volatility - wider stops in volatile markets',
          'Show momentum exits help avoid giving back profits when markets reverse',
          'Emphasize this is like having a professional trade manager watching 24/7'
        ]
      },
      {
        id: 'features-8',
        title: 'Live Account Balance Tracking',
        content: [
          'NEW: Real-time account balance and performance metrics streamed from MT5',
          'View your complete account breakdown without switching to MT5 terminal:',
          '',
          '💰 BALANCE METRICS:',
          '  • Account Balance - Current account balance',
          '  • Equity - Balance + unrealized profit/loss',
          '  • Margin Used - Amount reserved for open positions',
          '  • Free Margin - Available margin for new trades',
          '',
          '📊 DAILY PERFORMANCE:',
          '  • Daily P&L - Profit/loss for the current trading day',
          '  • Daily P&L Percentage - Performance as a percentage of balance',
          '  • Unrealized P&L - Floating profit/loss on open positions',
          '',
          '📈 POSITION BREAKDOWN:',
          '  • Open Positions Count - Total number of active trades',
          '  • Buy vs Sell Breakdown - Positions by direction',
          '  • Total Lots - Combined lot size for buy and sell trades',
          '  • Pending Orders - Orders waiting to execute',
          '',
          '🏦 ACCOUNT INFO:',
          '  • Account Number and Name',
          '  • Broker and Server details',
          '  • Leverage ratio',
          '  • Margin Level percentage'
        ],
        tips: [
          'Show the account breakdown section on the MT5 Chart Data page',
          'Emphasize traders can monitor their account without going back to MT5',
          'Highlight the Daily P&L feature for tracking daily performance',
          'Demo how the data refreshes every 10 seconds automatically',
          'Explain margin level colors: green (>200%), yellow (100-200%), red (<100%)'
        ]
      },
      {
        id: 'features-9',
        title: 'Mobile App Features',
        content: [
          'AI Trading Vault works as a Progressive Web App (PWA) on mobile devices',
          'Install on your home screen for a native app experience',
          '',
          '👆 GESTURE CONTROLS:',
          '  • Pull-to-Refresh - Swipe down on any page to refresh data',
          '  • Swipe Navigation - Swipe left/right to navigate between pages',
          '  • Long-Press Actions - Hold on cards for quick action menus',
          '  • Haptic Feedback - Tactile feedback for touch interactions',
          '',
          '🔔 PUSH NOTIFICATIONS:',
          '  • Trade Alerts - Get notified when AI identifies trading opportunities',
          '  • Analysis Complete - Notifications when chart analysis finishes',
          '  • EA Signals - Alerts when your EAs generate signals',
          '  • News Events - High-impact economic event reminders',
          '  • Granular Controls - Enable/disable each notification type individually',
          '',
          '📱 MOBILE-OPTIMIZED UI:',
          '  • Touch-friendly chart viewer',
          '  • Floating Action Button (FAB) for quick access to common actions',
          '  • Drag-to-reposition FAB anywhere on screen',
          '  • Responsive design adapts to any screen size',
          '  • Offline support - access cached data without internet'
        ],
        tips: [
          'Show how to install the PWA from the browser menu (Add to Home Screen)',
          'Demo the pull-to-refresh gesture in your mobile tutorials',
          'Highlight the notification settings page for customizing alerts',
          'Emphasize the app works offline for viewing saved analyses',
          'Show the draggable FAB feature for accessing actions quickly'
        ]
      },
      {
        id: 'features-10',
        title: 'Extreme News Sentiment Trading',
        content: [
          'Trade on extreme news sentiment in BOTH directions - bullish AND bearish',
          'Perfect for traders who want to capitalize on significant market-moving news',
          '',
          '📊 HOW IT WORKS:',
          '  • AI analyzes financial news and assigns sentiment scores from -100 to +100',
          '  • Scores near +100 indicate strongly bullish news',
          '  • Scores near -100 indicate strongly bearish news',
          '  • Scores near 0 are neutral or mixed sentiment',
          '',
          '⚙️ KEY SETTINGS:',
          '  • Min Absolute Score (0-100): Filter for extreme sentiment in either direction',
          '    Example: Setting 80 allows trades when sentiment is +80 OR -80',
          '  • Trade On Extreme News: Only open trades when news sentiment is significant',
          '    Combines with Min Absolute Score for news-based trading strategies',
          '',
          '💡 USE CASES:',
          '  • NFP Trading: Catch big moves on Non-Farm Payrolls in either direction',
          '  • FOMC Decisions: Trade rate decision surprises (hawkish or dovish)',
          '  • Earnings Releases: React to better/worse than expected company results',
          '  • Economic Data: GDP, CPI, employment data surprises'
        ],
        tips: [
          'Explain the difference between Min News Score (bullish only) and Min Absolute Score (both directions)',
          'Show that a Min Absolute Score of 80 catches both +80 and -80 sentiment',
          'Demo the Trade On Extreme News toggle in the EA settings',
          'Emphasize this is for experienced traders who understand news volatility',
          'Warn about wider spreads and slippage during major news events'
        ],
        quiz: {
          question: 'What does setting Min Absolute Score to 80 allow?',
          options: [
            'Only bullish news with score above 80',
            'Only bearish news with score below -80',
            'Both bullish (+80) AND bearish (-80) extreme sentiment',
            'Blocks all trades during news'
          ],
          correct: 2
        }
      },
      {
        id: 'features-11',
        title: 'Market Open Breakout Strategy',
        content: [
          'Automatically detect institutional breakouts at the 3 major market session opens',
          'This strategy looks for price breaking above or below the prior session range within the first 30 minutes of each open',
          '',
          '🌍 SESSION OPEN TIMES (UTC):',
          '  • London: 7:00 AM UTC (scans midnight to 7 AM range = 7 hours)',
          '  • New York: 1:00 PM UTC (scans 7 AM to 1 PM range = 6 hours)',
          '  • Tokyo: 12:00 AM UTC (scans 9 PM to midnight range = 3 hours)',
          '',
          '📊 HOW BREAKOUT DETECTION WORKS:',
          '  • Step 1: The system finds the highest high and lowest low from the pre-session period',
          '  • Step 2: Within the first 30 minutes of session open, it checks if price has broken above or below the range by at least 10%',
          '  • Step 3: Breakout strength is rated Strong, Moderate, or Weak based on distance moved beyond the range',
          '  • Step 4: Volume confirmation checks if current volume is 1.2x above average',
          '',
          '⚡ CONSENSUS VOTING WEIGHTS:',
          '  • Strong breakout = +3 votes',
          '  • Moderate breakout = +2 votes',
          '  • Weak breakout = +1 vote',
          '  • Volume confirmed = +1 bonus vote',
          '  • The AI uses a 15-point institutional checklist including breakout analysis (point 15)',
          '',
          '🔧 LIVE STATUS & PER-PAIR TOGGLES:',
          '  • Live Breakout Status section on the MT5 Chart Data page shows real-time window status',
          '  • Shows which session window is active, time remaining, and next session countdown',
          '  • Per-pair toggle switches let you enable/disable breakout detection for each connected pair',
          '  • When disabled for a pair, breakout analysis runs but does not influence trade decisions',
          '  • Detection results show direction (Bullish/Bearish), strength, range levels, and volume confirmation'
        ],
        keyPoints: [
          { title: 'Session-Based Detection', description: 'Breakouts are detected at the 3 major market opens where institutional order flow is highest - London, New York, and Tokyo.', icon: Clock },
          { title: 'Volume Confirmation', description: 'Breakouts with volume 1.2x above average are marked as confirmed - these get the highest weight in trade decisions.', icon: BarChart2 },
          { title: 'Per-Pair Control', description: 'Each connected pair has its own breakout toggle. Turn it off for pairs where you prefer pure technical analysis without session breakout influence.', icon: Target }
        ],
        tips: [
          'Explain that London and New York opens have the highest volume and strongest breakouts',
          'Show the Live Breakout Status section on the MT5 Chart Data page',
          'Demo the per-pair toggle switch to show how users can customize per instrument',
          'Emphasize that Strong + Volume Confirmed breakouts are the highest probability setups',
          'Mention the AI factors this into its 15-point checklist automatically'
        ],
        quiz: {
          question: 'Which session has the longest pre-session lookback period?',
          options: [
            'Tokyo (3 hours)',
            'New York (6 hours)',
            'London (7 hours)',
            'All sessions look back the same amount'
          ],
          correct: 2
        }
      },
      {
        id: 'features-12',
        title: 'AI Provider Setup — Budget vs Premium',
        content: [
          'Every chart analysis on VEDD runs through an AI model — and users can control WHICH model is used',
          'By default everyone shares the platform\'s built-in GPT-4o Mini key. Under heavy load this triggers 429 rate-limit errors.',
          'Adding a personal key gives the user dedicated capacity and eliminates rate limits for their account',
          '',
          '💚 BUDGET ROUTE (Free — Groq + Qwen 3 VL):',
          '  1. Create a free key at console.groq.com (no credit card)',
          '  2. Add it on Profile → AI Provider Keys → Groq ⚡',
          '  3. Select "Qwen 3 VL" in the AI Agent model picker',
          '  → Chart analysis routes to their personal Groq key first',
          '  → If Groq is busy, the platform auto-falls back to GPT-4o Mini — they always get an answer',
          '',
          '🌟 PREMIUM ROUTE (Best Accuracy — OpenAI GPT-4o):',
          '  1. Add billing to platform.openai.com',
          '  2. Generate an API key at platform.openai.com/api-keys',
          '  3. Add it on Profile → AI Provider Keys → OpenAI 🤖',
          '  4. Select "GPT-4o" in the AI Agent model picker',
          '  → Highest accuracy vision model, full personal rate limits',
          '  → Typical cost: fractions of a cent per analysis',
          '',
          '🔵 NO KEY (Platform Shared):',
          '  → Works fine for light use; rate-limited during heavy traffic',
          '  → Recommend users add at minimum a free Groq key',
          '',
          'ECONOMY MODE vs MODEL SELECTOR (common confusion — know this):',
          '  • Economy Mode toggle = controls ALL AI features (news, EA gen, everything)',
          '  • Model Selector = controls chart analysis & second opinion only',
          '  • They are independent — both settings matter',
          '  • Best budget combo: Economy Mode ON + Groq key added + Qwen 3 VL selected'
        ],
        tips: [
          'Lead with the free Groq route — zero barrier to entry, eliminates the #1 user complaint (rate limit errors)',
          'Show the 3-step Groq setup live during onboarding: console.groq.com → copy key → paste into VEDD',
          'Clarify: Groq models in the text AI list (GPT-OSS 120B, Qwen 3.6 27B, GPT-OSS 20B) are text-only — Qwen 3 VL is the vision model for charts',
          'Emphasize the automatic failover: if their Groq key is busy, VEDD silently falls back — no action needed',
          'For advanced users wanting max accuracy: OpenAI GPT-4o is the premium option and worth it for serious traders'
        ],
        keyPoints: [
          {
            title: 'Free Groq Key = No More Rate Limits',
            description: 'A free Groq key from console.groq.com gives the user personal capacity. The 429 "all providers rate limited" error goes away immediately.',
            icon: Zap
          },
          {
            title: 'Auto-Failover Always Delivers Results',
            description: 'If the user\'s chosen provider is temporarily busy, VEDD automatically falls back to GPT-4o Mini. The user always gets their chart analysis.',
            icon: Shield
          },
          {
            title: 'Economy Mode Saves Across Everything',
            description: 'Economy Mode routes ALL platform AI to free Groq models — not just charts. Combined with a personal Groq key, it eliminates AI costs entirely.',
            icon: DollarSign
          }
        ],
        guideLink: {
          text: 'See User Guide: AI Provider Setup',
          section: 'ai-provider-setup'
        },
        quiz: {
          question: 'A new user is getting 429 rate-limit errors on chart analysis. What is the fastest free fix?',
          options: [
            'Wait 30–60 seconds and retry',
            'Add a free Groq key at console.groq.com and select Qwen 3 VL',
            'Upgrade to the Premium subscription plan',
            'Switch to Economy Mode only'
          ],
          correct: 1
        }
      }
    ]
  },
  {
    id: 'technical-analysis',
    title: 'Chart Patterns & Technical Analysis',
    description: 'Understand common patterns AI Trading Vault identifies and what they mean',
    duration: '40 min',
    icon: TrendingUp,
    image: chartAnalysisImg,
    lessons: [
      {
        id: 'ta-1a',
        title: 'Doji Candlestick Pattern',
        content: [
          'A Doji forms when open and close prices are nearly equal',
          'The pattern shows indecision between buyers and sellers',
          'Long wicks indicate volatility but no clear winner',
          'Often signals potential trend reversal when appearing at tops or bottoms',
          'Confirmation from next candle is important before trading'
        ],
        tips: [
          'Explain that a Doji alone is not a trade signal - context matters',
          'Show examples of Doji at market tops and bottoms'
        ],
        DiagramComponent: DojiDiagram,
        imageAlt: 'Doji candlestick pattern showing market indecision'
      },
      {
        id: 'ta-1b',
        title: 'Hammer & Hanging Man',
        content: [
          'Small body with long lower wick (shadow) - at least 2x the body length',
          'Hammer appears at the bottom of a downtrend - bullish reversal signal',
          'Hanging Man appears at the top of an uptrend - bearish warning',
          'The long lower wick shows buyers stepping in (for hammer) or selling pressure building',
          'Color of the body is less important than the pattern location'
        ],
        tips: [
          'Emphasize that location determines if its a hammer or hanging man',
          'Show real chart examples from AI Trading Vault'
        ],
        DiagramComponent: HammerDiagram,
        imageAlt: 'Hammer candlestick pattern at market bottom'
      },
      {
        id: 'ta-1c',
        title: 'Engulfing Patterns',
        content: [
          'Bullish Engulfing: Large green candle completely covers previous red candle',
          'Bearish Engulfing: Large red candle completely covers previous green candle',
          'The second candle "engulfs" the entire body of the first',
          'Shows strong momentum shift from one side to the other',
          'More reliable at key support/resistance levels'
        ],
        tips: [
          'Use side-by-side comparison of bullish vs bearish engulfing',
          'Explain that the bigger the engulfing candle, the stronger the signal'
        ],
        DiagramComponent: EngulfingDiagram,
        imageAlt: 'Bullish and bearish engulfing candlestick patterns'
      },
      {
        id: 'ta-1d',
        title: 'Morning & Evening Star',
        content: [
          'Three-candle reversal patterns at trend extremes',
          'Morning Star: Large red candle → small body (any color) → large green candle',
          'Evening Star: Large green candle → small body (any color) → large red candle',
          'The middle candle often gaps away from the first (shows exhaustion)',
          'Third candle confirms the reversal direction'
        ],
        tips: [
          'Walk through each candle in the pattern step by step',
          'Show how AI Trading Vault highlights these automatically'
        ],
        DiagramComponent: MorningStarDiagram,
        imageAlt: 'Morning Star and Evening Star reversal patterns'
      },
      {
        id: 'ta-2a',
        title: 'Head and Shoulders Pattern',
        content: [
          'Three peaks with the middle peak (head) being the highest',
          'Left and right peaks (shoulders) are roughly equal height',
          'Neckline connects the lows between the peaks',
          'Break below neckline confirms the bearish reversal',
          'Inverse Head and Shoulders is the bullish version (three troughs)'
        ],
        tips: [
          'Draw the neckline clearly when explaining',
          'Mention that AI Trading Vault auto-detects this pattern'
        ],
        DiagramComponent: HeadShouldersDiagram,
        imageAlt: 'Head and Shoulders reversal pattern',
        quiz: {
          question: 'What does a Head and Shoulders pattern typically signal?',
          options: [
            'Strong bullish continuation',
            'Market indecision',
            'Trend reversal from bullish to bearish',
            'Sideways movement'
          ],
          correct: 2
        }
      },
      {
        id: 'ta-2b',
        title: 'Double Top & Double Bottom',
        content: [
          'Double Top: Price hits resistance twice then reverses down',
          'Forms an "M" shape - bearish reversal signal',
          'Double Bottom: Price hits support twice then reverses up',
          'Forms a "W" shape - bullish reversal signal',
          'Break of the middle swing point confirms the pattern'
        ],
        tips: [
          'Compare the M and W shapes for easy recognition',
          'Show entry points after confirmation'
        ],
        DiagramComponent: DoubleTopDiagram,
        imageAlt: 'Double Top and Double Bottom patterns'
      },
      {
        id: 'ta-2c',
        title: 'Triangle Patterns',
        content: [
          'Ascending Triangle: Flat resistance with rising support - bullish bias',
          'Descending Triangle: Flat support with falling resistance - bearish bias',
          'Symmetrical Triangle: Converging trendlines - breakout direction uncertain',
          'Volume typically decreases during formation',
          'Breakout often occurs 2/3 into the pattern'
        ],
        tips: [
          'Draw both trendlines to show the triangle formation',
          'Explain that breakout direction matters most'
        ],
        DiagramComponent: TriangleDiagram,
        imageAlt: 'Triangle chart patterns'
      },
      {
        id: 'ta-2d',
        title: 'Flag & Pennant Patterns',
        content: [
          'Both are continuation patterns after strong moves',
          'Flag: Rectangular consolidation against the trend',
          'Pennant: Small symmetrical triangle after a strong move',
          'The "pole" is the initial strong move before consolidation',
          'Breakout continues in the direction of the original move'
        ],
        tips: [
          'Show the pole + flag/pennant structure',
          'Explain these are short-term consolidation patterns'
        ],
        DiagramComponent: FlagPennantDiagram,
        imageAlt: 'Flag and Pennant continuation patterns'
      },
      {
        id: 'ta-2e',
        title: 'Cup and Handle Pattern',
        content: [
          'Rounded bottom (cup) followed by small pullback (handle)',
          'Cup should be U-shaped, not V-shaped for reliability',
          'Handle forms in the upper third of the cup',
          'Breakout above handle resistance is the buy signal',
          'Target: Height of cup added to breakout point'
        ],
        tips: [
          'Emphasize the rounded nature of the cup',
          'Show how this is a bullish continuation pattern'
        ],
        DiagramComponent: CupHandleDiagram,
        imageAlt: 'Cup and Handle bullish pattern'
      },
      {
        id: 'ta-2f',
        title: 'Wedge Patterns',
        content: [
          'Rising Wedge: Both trendlines slope up but converge - bearish',
          'Falling Wedge: Both trendlines slope down but converge - bullish',
          'Unlike triangles, wedges have both lines moving in same direction',
          'Breakout typically goes opposite to the wedge direction',
          'Often appear as continuation patterns in trends'
        ],
        tips: [
          'Compare wedges to triangles to show the difference',
          'Explain why rising wedge is bearish despite going up'
        ],
        DiagramComponent: WedgeDiagram,
        imageAlt: 'Rising and Falling Wedge patterns'
      },
      {
        id: 'ta-3',
        title: 'Support & Resistance',
        content: [
          'Support: Price level where buying pressure exceeds selling - price tends to bounce up from this level',
          'Resistance: Price level where selling pressure exceeds buying - price tends to fall from this level',
          'Breakout: When price moves through support/resistance with strong momentum - often leads to significant moves',
          'Retest: Price returns to broken level to confirm the breakout - common entry point for traders',
          'Key Levels: Round numbers, previous highs/lows, and psychological levels often act as S/R'
        ],
        tips: [
          'Show how AI Trading Vault identifies these levels automatically',
          'Explain why these levels matter for setting stop-loss and take-profit'
        ],
        DiagramComponent: SupportResistanceDiagram,
        imageAlt: 'Support and Resistance levels example'
      },
      {
        id: 'ta-4a',
        title: 'RSI Indicator',
        content: [
          'RSI measures momentum on a scale of 0 to 100',
          'Above 70 is considered overbought - potential sell signal',
          'Below 30 is considered oversold - potential buy signal',
          'Divergence between price and RSI can signal reversals',
          'Works best in ranging markets, less reliable in strong trends'
        ],
        tips: [
          'Show the 70/30 levels clearly on the indicator',
          'Explain that overbought doesnt always mean sell immediately'
        ],
        DiagramComponent: RSIDiagram,
        imageAlt: 'RSI indicator with overbought and oversold zones',
        quiz: {
          question: 'What does an RSI reading above 70 typically indicate?',
          options: [
            'Strong buy signal',
            'Market is oversold',
            'Market is overbought (potential sell)',
            'No trading signal'
          ],
          correct: 2
        }
      },
      {
        id: 'ta-4b',
        title: 'MACD Indicator',
        content: [
          'MACD = 12-period EMA minus 26-period EMA',
          'Signal Line = 9-period EMA of MACD',
          'Histogram shows the difference between MACD and Signal Line',
          'Bullish signal: MACD crosses above Signal Line',
          'Bearish signal: MACD crosses below Signal Line'
        ],
        tips: [
          'Focus on the crossover signals for simplicity',
          'Show histogram expansion as trend strength indicator'
        ],
        DiagramComponent: MACDDiagram,
        imageAlt: 'MACD indicator with signal line crossovers'
      },
      {
        id: 'ta-4c',
        title: 'Moving Averages',
        content: [
          'SMA (Simple Moving Average): Average of closing prices over period',
          'EMA (Exponential Moving Average): Gives more weight to recent prices',
          'Price above MA = bullish, below = bearish',
          'Golden Cross: Short MA crosses above long MA - bullish signal',
          'Death Cross: Short MA crosses below long MA - bearish signal'
        ],
        tips: [
          'Common periods: 20, 50, 100, 200 days',
          'Show golden cross and death cross examples'
        ],
        DiagramComponent: MovingAveragesDiagram,
        imageAlt: 'Moving Averages with crossover signals'
      },
      {
        id: 'ta-4d',
        title: 'Bollinger Bands',
        content: [
          'Middle band = 20-period SMA',
          'Upper band = Middle + 2 standard deviations',
          'Lower band = Middle - 2 standard deviations',
          'Price at upper band may be overbought, at lower may be oversold',
          'Band squeeze indicates low volatility - breakout often follows'
        ],
        tips: [
          'Explain bands expand in volatile markets, contract in quiet markets',
          'Show the squeeze pattern before breakouts'
        ],
        DiagramComponent: BollingerBandsDiagram,
        imageAlt: 'Bollinger Bands indicator with squeeze pattern'
      },
      {
        id: 'ta-4e',
        title: 'Volume Analysis',
        content: [
          'Volume confirms price moves - high volume = strong conviction',
          'Breakouts with high volume are more reliable',
          'Pullbacks on low volume suggest the trend remains intact',
          'Volume divergence can warn of potential reversals',
          'Always check volume when evaluating chart patterns'
        ],
        tips: [
          'Show volume bars below price chart',
          'Explain volume as the fuel behind price moves'
        ],
        DiagramComponent: VolumeDiagram,
        imageAlt: 'Volume indicator confirming price breakouts'
      },
      {
        id: 'ta-5',
        title: 'Trend Analysis',
        content: [
          'Uptrend: Series of higher highs and higher lows - look for buy opportunities on pullbacks',
          'Downtrend: Series of lower highs and lower lows - look for sell opportunities on rallies',
          'Sideways/Range: Price bounces between support and resistance - trade the range or wait for breakout',
          'Trendlines: Lines connecting swing highs or lows - act as dynamic support/resistance',
          'Trend Strength: Strong trends have steep angles, weak trends are shallow - AI Trading Vault confidence reflects this'
        ],
        tips: [
          'Always mention "the trend is your friend" concept',
          'Show how AI Trading Vault identifies trend direction automatically'
        ]
      },
      {
        id: 'ta-6',
        title: 'Risk Management Basics',
        content: [
          'Stop-Loss: Predetermined exit point to limit losses - AI Trading Vault suggests these based on analysis',
          'Take-Profit: Target price to lock in gains - based on support/resistance and risk-reward',
          'Risk-Reward Ratio: Comparison of potential profit to potential loss - 1:2 or higher is ideal',
          'Position Sizing: Amount to risk per trade - typically 1-2% of account per trade',
          'Entry Point: Optimal price to enter a trade - AI Trading Vault provides specific levels'
        ],
        tips: [
          'Emphasize that even the best analysis requires proper risk management',
          'Show how AI Trading Vault calculates risk-reward automatically'
        ],
        quiz: {
          question: 'What is considered a good minimum risk-reward ratio?',
          options: [
            '1:0.5 (risk more than you gain)',
            '1:1 (equal risk and reward)',
            '1:2 or higher (gain more than you risk)',
            'Risk-reward doesn\'t matter'
          ],
          correct: 2
        }
      }
    ]
  },
  {
    id: 'social-media',
    title: 'Social Media Promotion',
    description: 'Strategies for promoting AI Trading Vault on social platforms',
    duration: '25 min',
    icon: Share2,
    image: socialMediaImg,
    lessons: [
      {
        id: 'social-1',
        title: 'Platform-Specific Game Plan 🔥',
        content: [
          'Twitter/X: Drop quick analysis screenshots, bag updates, and AI receipts. Short captions, real energy. Your referral link stays in bio.',
          'Instagram: Carousel posts work — show the before chart, after AI analysis, and the result. Story polls and Reel hooks hit different for reach.',
          'TikTok: 30-60 sec videos showing the upload and AI reading the chart — hook in the first 2 seconds or they\'re gone. Fast cuts, text overlays, real results.',
          'YouTube: Deep-dive tutorials, bag reports, tool walkthroughs. 8-15 min videos where you show everything — no cap, no fluff.',
          'LinkedIn: Hit the professional crowd — fintech angle, technology breakdown, career/business value. Keep it credible but don\'t be stiff about it.'
        ],
        tips: [
          'Use platform-native features — Reels, Stories, Threads. The algorithm rewards native content, real talk.',
          'Post consistently — your audience needs to see you showing up. Pick 3 days a week and lock in.'
        ]
      },
      {
        id: 'social-2',
        title: 'Content Ideas That Actually Hit 💡',
        content: [
          '"I let VEDD AI trade for me" — bag report format, before/after. The most viral format in this niche.',
          '"AI caught what my eyes slept on" — upload a chart, reveal the pattern it found. Relatable to every trader.',
          '"Day in my life using VEDD" — walk through your actual workflow. Authenticity builds trust, facts.',
          'Weekly market analysis drops — use the AI for real setups, show the confidence scores and SL/TP.',
          '"I built an EA in 60 seconds" — tutorial format, no coding. The shock factor gets clicks.',
          'Live trading sessions using AI signals — pull up, go live, let people watch in real time. That\'s community.'
        ],
        tips: [
          'Always end with a CTA — "Link in bio", "Try it free", "Let\'s get this bag." Every. Single. Post.',
          'Put your referral link in bio across ALL platforms. That\'s your income stream, don\'t fumble it.'
        ]
      },
      {
        id: 'social-3',
        title: 'Hashtags & Search Game 🔍',
        content: [
          'Forex stack: #Forex #ForexTrading #XAUUSD #GBPUSD #MT5 #TradingBot #AlgoTrading #VEDDAI',
          'Crypto/Solana stack: #Solana #SOL #DeFi #CryptoTrading #SolanaGems #Web3 #VEDDAI',
          'Futures/Prop Firm stack: #FuturesTrading #NQ #PropFirm #Topstep #NinjaTrader #VEDDAI',
          'Vibe tags that get engagement: #SecureTheBag #LevelUp #NoCapTrading #TradingLife',
          'Create your own: something like #[YourName]Trades or #VEDDSquad to build your personal brand'
        ],
        tips: [
          'Research trending hashtags in the trading niche before you post — TikTok and IG both show trending tags.',
          'Mix big hashtags (#Forex = millions of posts) with niche ones (#VEDDAITrading). Big = reach, small = community.'
        ],
        quiz: {
          question: 'What should always be included in your social media posts?',
          options: [
            'Your personal trading results only',
            'A clear call-to-action with your referral link',
            'Criticism of other platforms',
            'Guaranteed profit claims'
          ],
          correct: 1
        }
      }
    ]
  },
  {
    id: 'video-creation',
    title: 'Creating Explainer Videos',
    description: 'Learn to create compelling video content',
    duration: '35 min',
    icon: Video,
    image: videoCreationImg,
    lessons: [
      {
        id: 'video-1',
        title: 'Your Setup — Keep It Real, Not Perfect 📱',
        content: [
          'Phone camera is 100% enough to start — don\'t wait on gear to show up. Pull up now.',
          'Lighting matters more than camera quality. Natural light from a window or a $20 ring light is all you need.',
          'Audio is non-negotiable — nobody\'s watching a video they can\'t hear clearly. Wired earbuds mic works fine to start.',
          'Background: clean, not cluttered. Doesn\'t have to be fancy — a blank wall with good lighting hits better than a messy room.',
          'Screen recording for demos: OBS (free, fire), Loom (easy, fast), or just record your screen on iPhone/Android — works perfectly.'
        ],
        tips: [
          'Test your whole setup before recording. Watch it back. Would you watch this? Be honest.',
          'Quiet environment = professional energy. Tell people in your space you\'re recording. No interruptions mid-flow.'
        ]
      },
      {
        id: 'video-2',
        title: 'Video Structure That Gets Views 🎬',
        content: [
          'HOOK (0-5 sec): Drop the boldest statement or result first. "I let AI trade my account" or "I was about to lose $500 and the AI saved me." No intro, no fluff — hook or lose \'em.',
          'PROBLEM (5-15 sec): Call out the pain. "Most traders spend hours analyzing charts and still get it wrong." Make them feel seen.',
          'SOLUTION (15-45 sec): Here\'s where VEDD comes in. Keep it tight — what it does, why it\'s different, one sentence each.',
          'DEMO (45-90 sec): Show it working. Real-time, real charts, real results. This is the proof that builds trust.',
          'CTA (last 10 sec): "Link in bio — free to try, start with paper mode, zero risk." Direct and clean.'
        ],
        tips: [
          'Social media Reels/TikTok: keep it under 90 seconds. If it\'s longer, they\'re gone.',
          'YouTube tutorials: 8-15 minutes. Go deep — people watching YouTube tutorials want the full breakdown.'
        ]
      },
      {
        id: 'video-3',
        title: 'Scripting With Street Energy 🎙️',
        content: [
          'Hook option 1: "Bro I was about to fumble this trade — then the AI caught what my eyes slept on 👀"',
          'Hook option 2: "Real talk — I gave this AI my charts for a week. Here\'s the bag report."',
          'Transition: "What if you had a second set of expert eyes on every chart — powered by GPT-4o? No cap, that\'s what VEDD does."',
          'Demo bridge: "Let me put you on — watch this. I\'m uploading my chart right now..."',
          'Benefits line: "This lowkey saves me 2 hours every week. I just upload and the AI tells me what to do."',
          'Close: "Link in bio — free to try. Start with paper mode if you\'re not ready to go live. No risk, just experience."'
        ],
        tips: [
          'Speak YOUR way — don\'t try to sound like someone else. Your authentic energy is the whole point.',
          'Energy sells. If you\'re excited about VEDD, that excitement is contagious. Show it.'
        ],
        quiz: {
          question: 'How long should social media explainer videos be?',
          options: [
            'Under 30 seconds',
            'Under 90 seconds (2 min max)',
            '5-10 minutes',
            '30+ minutes'
          ],
          correct: 1
        }
      },
      {
        id: 'video-4',
        title: 'Editing to Keep Them Watching ✂️',
        content: [
          'Jump cuts are your best friend — cut out every pause, every "um", every dead second. Keep the pace moving.',
          'Text overlays for key stats: "18 strategies running", "+23% paper trade", "84% confidence". Grab the skimmers.',
          'VEDD branding: add the logo in corner or the outro slide. Builds recognition across your content.',
          'Background music: low volume, energy matches the vibe. Use CapCut built-in tracks or Epidemic Sound.',
          'Captions/subtitles: a LOT of people watch on mute. Add them. CapCut and TikTok both auto-caption now.'
        ],
        tips: [
          'Free editing apps that are fire: CapCut (easiest, mobile-first), DaVinci Resolve (desktop, pro), iMovie (Mac/iPhone simple).',
          'Consistency in your style = brand identity. Same intro, same colors, same energy. People start to recognize YOUR content.'
        ]
      }
    ]
  },
  {
    id: 'live-demos',
    title: 'Live Demonstration Skills',
    description: 'Master live presentations and demos',
    duration: '20 min',
    icon: Monitor,
    image: liveStreamImg,
    lessons: [
      {
        id: 'live-1',
        title: 'Prep Before You Pull Up Live 🎙️',
        content: [
          'Have 2-3 sample charts ready to upload — real charts, real setups. Don\'t wing it with nothing ready.',
          'Pre-load VEDD and stay logged in. Nothing kills the energy faster than watching someone type their password live.',
          'Test your internet connection. Wired ethernet > WiFi if you\'re at home. Buffering on a live stream fumbles trust.',
          'Know your talking points for each feature you\'re showing — you don\'t need a script, just know the story you\'re telling.',
          'Have backup content if something glitches — a screenshot of an analysis, a saved result, a testimonial. Live tech fails sometimes, it\'s fine. Stay composed.'
        ],
        tips: [
          'Run a practice demo by yourself before going live. Know the flow cold. Confidence shows.',
          'Think through the 5 most common questions your audience will ask. Have short, clear answers ready.'
        ]
      },
      {
        id: 'live-2',
        title: 'Keep the Energy Up — Pull the Community In 🔥',
        content: [
          'Open with a question: "Who in here is tired of spending hours on charts?" Let them respond. Get them talking.',
          'Read and respond to comments while you\'re live — call people by name, acknowledge their questions. "Aye [name], good question—"',
          'Use polls: "Y\'all want me to run the AI on XAUUSD or GBPUSD?" Let the audience decide what you demo. They\'re invested now.',
          'Share YOUR personal experience and results — what you actually use, what you actually saw. Realness over perfection every time.',
          'Create natural urgency — "I\'m dropping my referral link in the chat now — grab free access while you\'re here."'
        ],
        tips: [
          'Get a co-host or a homie to manage chat when it gets busy. You can\'t demo AND moderate at the same time.',
          'Acknowledge viewers by name when they comment — builds loyalty fast. They feel seen, they stay watching.'
        ]
      },
      {
        id: 'live-3',
        title: 'Handle the Hard Questions With Confidence 💬',
        content: [
          '"Is this a scam?" — "Real talk, I understand the skepticism. Here\'s what the platform actually does..." Walk them through it live. Show don\'t tell.',
          '"Does it guarantee profits?" — "Nah, and nothing legit ever does. What VEDD does is give you better analysis so you make smarter decisions. Risk management is still on you." Never promise returns.',
          '"Why should I pay for this?" — "Think about what an hour of your time is worth. VEDD saves you 2+ hours of chart analysis every day. The math hits different." Focus on value.',
          '"Is my data safe?" — "VEDD uses industry-standard security. Your chart screenshots are analyzed and not stored permanently. No brokerage access unless you explicitly connect one."',
          '"Can I try it free?" — "Yes — start with paper mode. Zero money, real market data, real AI signals. Try it before you commit. That\'s real."'
        ],
        tips: [
          'Stay calm when people push back — it\'s normal. Your composure is what builds trust, not getting defensive.',
          'Objections are just questions dressed up. Answer them clearly and move forward. Don\'t dwell.'
        ],
        quiz: {
          question: 'How should you respond to profit guarantee questions during a live demo?',
          options: [
            'Promise high returns to close the deal',
            'Never guarantee — focus on analysis quality and smarter decisions',
            'Ignore the question and keep demoing',
            'Show only past successful trade results'
          ],
          correct: 1
        }
      }
    ]
  },
  {
    id: 'compliance',
    title: 'Compliance & Best Practices',
    description: 'Stay compliant and build trust',
    duration: '15 min',
    icon: Award,
    image: complianceImg,
    lessons: [
      {
        id: 'compliance-1',
        title: 'What NOT to Do — Protect the Brand 🛡️',
        content: [
          'NEVER guarantee profits or returns. Not even "you could make X". No cap means no fake promises either.',
          'Don\'t make false claims about the AI. Don\'t say it\'s "100% accurate" or "can\'t lose." That\'s not real and it will blow up on you.',
          'Don\'t show fake testimonials or make up results. Your real experience, even if it\'s "I\'m learning," is more valuable than fake screenshots.',
          'Don\'t pressure people aggressively. Pushing hard sells makes people feel manipulated — that\'s how you lose the community, not build it.',
          'Never share other people\'s personal trading data or results without their permission. That\'s their bag, their privacy. Respect it.'
        ],
        tips: [
          'When you\'re not sure if a claim is too far — pull back. Keep it modest and honest. Modest and real beats bold and fake every time.',
          'Focus on what the tool actually does, not what people "could" make. Features sell. Fake hype gets people hurt.'
        ]
      },
      {
        id: 'compliance-2',
        title: 'Build Real Trust — That\'s Your Long Game 🤝',
        content: [
          'Be transparent about how the AI actually works — people respect honesty. Say "it analyzes patterns and gives you a recommendation, not a guarantee."',
          'Share YOUR genuine experience — including the early confusion, the learning curve. That authenticity is what connects you to people.',
          'Acknowledge limitations straight up. "It works best when you also understand the basics of trading." Honesty builds credibility.',
          'Drop value BEFORE you ask for a signup. Post a free tip, show a free analysis, teach something. Give first. Then the CTA hits harder.',
          'Respond to questions and comments fast. Someone asking "does this actually work?" is one good reply away from becoming your next referral.'
        ],
        tips: [
          'Trust is the whole business. One real relationship beats 100 people who signed up and left. Build for the long run.',
          'Quality referrals over quantity. Someone who truly gets value stays, subscribes, and tells their people. That\'s the real compound effect.'
        ]
      },
      {
        id: 'compliance-3',
        title: 'Disclosure Requirements',
        content: [
          'Always disclose affiliate/referral relationships',
          'Use #ad or #sponsored when required',
          'Be clear that you earn from referrals',
          'Follow platform-specific guidelines'
        ],
        tips: [
          'Transparency builds credibility',
          'Check local regulations for financial promotions'
        ],
        quiz: {
          question: 'What must you always disclose in your promotions?',
          options: [
            'Your personal trading results',
            'Your affiliate/referral relationship',
            'Your trading strategy',
            'Your real name'
          ],
          correct: 1
        }
      }
    ]
  },
  {
    id: 'solana-scanner',
    title: 'Solana Token Scanner',
    description: 'How to use the AI-powered Solana token scanner for crypto trading signals',
    duration: '30 min',
    icon: Wallet,
    image: platformsImg,
    lessons: [
      {
        id: 'solana-1',
        title: 'Understanding the Solana Scanner',
        content: [
          'The Solana Token Scanner uses AI to analyze trending tokens on the Solana blockchain',
          'It scans DexScreener for real-time token data including price, volume, and liquidity',
          'AI calculates sentiment, tokenomics, and whale activity scores for each token',
          'Generates signals: STRONG_BUY, BUY, HOLD, SELL, or STRONG_SELL with confidence %',
          'Shows recommended hold duration, risk level, entry price, target, and stop-loss',
          'Perfect for traders who want to catch trending Solana memecoins and tokens'
        ],
        tips: [
          'Emphasize the AI-powered analysis - this is unique in the crypto space',
          'Show how the scanner updates with fresh trending tokens',
          'Highlight the risk level indicator for responsible trading'
        ]
      },
      {
        id: 'solana-2',
        title: 'Connecting Your Phantom Wallet',
        content: [
          'The scanner integrates with Phantom wallet for live trading',
          'On desktop: Install the Phantom browser extension and click Connect Phantom',
          'On mobile: Open the page inside the Phantom app browser',
          'Once connected, your real SOL balance is displayed',
          'This enables one-click buying of tokens directly from signal cards',
          'Trades execute through Jupiter DEX for best swap rates on Solana'
        ],
        tips: [
          'Walk users through Phantom wallet installation step-by-step',
          'Remind them to never share seed phrases or private keys',
          'Mobile users need to use the Phantom in-app browser'
        ]
      },
      {
        id: 'solana-3',
        title: 'Auto-Trading & Rebalancing',
        content: [
          'Auto-Trade mode automatically buys tokens with strong buy signals',
          'Set trade amount in SOL, take profit %, and stop loss % thresholds',
          'Auto-Rebalance sells losing tokens and replaces with better performers',
          'Configure rebalance threshold (e.g., -10%) to limit losses',
          'Pump/Dump Protection monitors for rapid price drops and auto-exits',
          'All settings are customizable in the Settings tab'
        ],
        tips: [
          'Start with small trade amounts to test the system',
          'Explain that crypto is highly volatile - use risk management',
          'Auto-rebalance helps recover from bad trades automatically'
        ],
        quiz: {
          question: 'What does Auto-Rebalance do when a token drops below the threshold?',
          options: [
            'Sends you a notification only',
            'Automatically sells it and buys a better-performing token',
            'Doubles down on the position',
            'Pauses all trading'
          ],
          correct: 1
        }
      },
      {
        id: 'solana-4',
        title: 'Wallet Monitoring & Sell Signals',
        content: [
          'The scanner monitors ALL tokens in your Phantom wallet - not just AI-purchased ones',
          'AI analyzes each token for sell signals every 60 seconds when enabled',
          'Color-coded badges show BUY/SELL signals with confidence percentages next to each token',
          'Sell signals pulse red and animate to draw your attention immediately',
          'Browser notifications alert you when sell signals are detected for your holdings',
          'The "My Trades" tab shows AI reasoning behind each trade with sparkline price charts'
        ],
        tips: [
          'This is a powerful unique feature - users can monitor their entire portfolio',
          'Show how the brain icon animates while analysis is running',
          'Explain the sell signal notifications can help prevent significant losses'
        ]
      },
      {
        id: 'solana-5',
        title: 'Trade Performance & Sharing',
        content: [
          'Each trade shows live P&L tracking with percentage gains/losses',
          'Sparkline charts visualize price movement since purchase',
          'AI reasoning is displayed for each trade - sentiment, tokenomics, whale scores',
          'Generate branded share cards with VEDD logo for social media',
          'Share trade performance on Twitter or copy links to build your trading reputation',
          'Share cards include entry price, current price, P&L, and AI confidence scores'
        ],
        tips: [
          'Sharing successful trades builds social proof and attracts new users',
          'The branded share cards make content look professional and trustworthy',
          'AI reasoning transparency helps educate users on why signals are generated'
        ],
        quiz: {
          question: 'What does the Wallet Monitoring feature track?',
          options: [
            'Only tokens purchased through the AI scanner',
            'Only Solana network activity',
            'ALL tokens in your Phantom wallet for sell signals',
            'Only tokens above $100 value'
          ],
          correct: 2
        }
      }
    ]
  },
  {
    id: 'platform-essentials',
    title: 'Platform Essentials',
    description: 'What you need to know about MT5, TradeLocker, and TradingView',
    duration: '30 min',
    icon: Monitor,
    image: platformsImg,
    lessons: [
      {
        id: 'platform-1',
        title: 'MetaTrader 5 (MT5) Essentials',
        content: [
          'MT5 is the industry-standard platform for Forex and CFD trading worldwide',
          'Key features: Advanced charting, Expert Advisors (EAs), multi-asset trading, built-in strategy tester',
          'Chart timeframes: M1, M5, M15, M30, H1, H4, D1, W1, MN (month)',
          'To export charts: Right-click chart → Save as Picture, or use Print Screen',
          'EA installation: File → Open Data Folder → MQL5 → Experts → paste .mq5 file → Compile in MetaEditor',
          'Enable WebRequest: Tools → Options → Expert Advisors → Allow WebRequest for listed URLs',
          'Common brokers using MT5: IC Markets, Pepperstone, OANDA, XM, FXCM'
        ],
        tips: [
          'Many traders are familiar with MT5 - focus on how AI Trading Vault enhances their workflow',
          'Emphasize the EA download and one-click installation process',
          'Show how to enable WebRequest for webhooks in your tutorials'
        ],
        guideLink: {
          text: 'See User Guide: EA Code Generation',
          section: 'ea-generation'
        }
      },
      {
        id: 'platform-2',
        title: 'TradeLocker Essentials',
        content: [
          'TradeLocker is a modern, web-based trading platform with sleek UI and powerful features',
          'Key features: Clean interface, one-click trading, advanced order types, webhook integrations',
          'No download required - runs in any modern web browser',
          'Chart export: Use the screenshot tool or browser screenshot',
          'Webhook setup: Settings → API → Create Webhook → Copy URL',
          'TradeLocker supports receiving signals via webhooks from AI Trading Vault',
          'Growing platform popular with prop firms and modern brokers'
        ],
        tips: [
          'Highlight TradeLocker\'s modern design and ease of use',
          'Show the webhook setup process for trade copying',
          'Mention that AI Trading Vault generates TradeLocker-compatible code'
        ],
        guideLink: {
          text: 'See User Guide: Chart Analysis',
          section: 'chart-analysis'
        }
      },
      {
        id: 'platform-3',
        title: 'TradingView Essentials',
        content: [
          'TradingView is the most popular charting platform with a massive community',
          'Key features: Cloud-based, social features, Pine Script, extensive indicators, real-time data',
          'Over 50 million traders use TradingView worldwide',
          'Chart export: Click camera icon at top-right of chart, or right-click → Take Snapshot',
          'Pine Script: TradingView\'s programming language for custom indicators and strategies',
          'Alerts: TradingView can send webhook alerts when conditions are met',
          'Free tier available with paid plans for more features'
        ],
        tips: [
          'TradingView users are often active on social media - great audience for content',
          'Show how to export high-quality chart screenshots',
          'Explain that AI Trading Vault generates Pine Script code they can paste directly'
        ],
        guideLink: {
          text: 'See User Guide: EA Code Generation',
          section: 'ea-generation'
        }
      },
      {
        id: 'platform-4',
        title: 'Platform Comparison for Your Content',
        content: [
          'MT5: Best for automated trading with Expert Advisors, requires desktop software',
          'TradeLocker: Best for web-based trading and webhook integrations, modern interface',
          'TradingView: Best for charting and social features, great for analysis sharing',
          'AI Trading Vault supports ALL THREE platforms for chart upload and EA code generation',
          'Webhook Signal System can relay signals to any platform with webhook support',
          'MT5 Trade Copier: Unique feature to copy trades from MT5 to other platforms'
        ],
        tips: [
          'Create comparison content to help traders choose the right platform',
          'Emphasize that AI Trading Vault is platform-agnostic - works with their preferred tool',
          'Show cross-platform workflows (analyze on TradingView, trade on MT5, etc.)'
        ],
        guideLink: {
          text: 'See User Guide: Getting Started',
          section: 'getting-started'
        },
        quiz: {
          question: 'Which platform is best known for its Pine Script programming language?',
          options: [
            'MetaTrader 5',
            'TradeLocker',
            'TradingView',
            'All of the above'
          ],
          correct: 2
        }
      }
    ]
  },
  {
    id: 'community-building',
    title: 'Building Your VEDD Community',
    description: 'Learn how to build, grow, and nurture a thriving trading community around VEDD AI',
    duration: '35 min',
    icon: Users,
    image: socialMediaImg,
    lessons: [
      {
        id: 'community-1',
        title: 'The Power of Community in Trading',
        content: [
          'Trading can be isolating - community provides support, accountability, and shared learning',
          'VEDD AI is more than a tool - it\'s an Online University-style community experience',
          'Successful traders often credit their community for helping them stay disciplined and motivated',
          'Your role as an ambassador is to foster this sense of belonging and mutual growth',
          'Community members who feel connected stay longer and refer more people'
        ],
        keyPoints: [
          { title: 'Shared Learning', description: 'When one trader learns something new, the whole community benefits. Share insights, strategies, and lessons learned - especially from losses.', icon: BookOpen },
          { title: 'Accountability Partners', description: 'Trading buddies help you stick to your rules. Encourage members to partner up and check in with each other on trading discipline.', icon: Target },
          { title: 'Emotional Support', description: 'Drawdowns hit different when you have people who understand. Create space for traders to share struggles without judgment.', icon: Heart }
        ],
        realWorldExamples: [
          { scenario: 'A new trader was about to revenge trade after a loss', outcome: 'Posted in the community first, received support and talked out of it, saved their account', lesson: 'Community accountability can literally save accounts. Encourage posting before impulsive decisions.', type: 'success' },
          { scenario: 'Trader felt alone and about to quit after a losing month', outcome: 'Saw others sharing similar struggles in the community chat, realized losses are part of the journey', lesson: 'Knowing you\'re not alone keeps traders in the game. Normalize the struggle while encouraging persistence.', type: 'insight' }
        ],
        tips: [
          'Emphasize that VEDD is building a supportive trading family, not just users',
          'Share your own trading struggles to normalize the learning process',
          'Create welcoming spaces where beginners feel safe to ask "dumb" questions'
        ]
      },
      {
        id: 'community-2',
        title: 'What Makes VEDD Community Special',
        content: [
          'VEDD AI combines cutting-edge AI technology with faith-based principles',
          'Our community values: Integrity, Continuous Learning, Generosity, and Excellence',
          'Host Dashboard enables live events, training sessions, and community gatherings',
          'EA Marketplace allows members to share and monetize their strategies',
          'Ambassador program creates leaders who mentor the next generation',
          'Token rewards and gamification keep engagement high and progress visible'
        ],
        keyPoints: [
          { title: 'Online University Experience', description: 'VEDD is structured like an online university with courses, certifications, live classes, and a campus community feel.', icon: GraduationCap },
          { title: 'Faith & Finance', description: 'We uniquely blend trading education with biblical wisdom. This attracts traders seeking purpose beyond profits.', icon: Star },
          { title: 'Leader Development', description: 'VEDD doesn\'t just create users - we develop ambassadors and leaders who can host their own events and train others.', icon: Award }
        ],
        realWorldExamples: [
          { scenario: 'Ambassador hosted their first live trading session', outcome: 'Had 25 attendees, generated 8 new sign-ups, earned bonus tokens', lesson: 'The Host Dashboard empowers members to become leaders. Encourage aspiring ambassadors to use these tools.', type: 'success' }
        ],
        tips: [
          'Highlight the unique faith-based aspect when talking to spiritually-minded traders',
          'Show how the platform creates multiple income opportunities',
          'Emphasize the path from member to ambassador to leader'
        ],
        quiz: {
          question: 'What makes VEDD AI community different from other trading platforms?',
          options: [
            'Just another trading signals group',
            'Online University-style experience with faith-based principles and leader development',
            'Only for professional traders',
            'No community features at all'
          ],
          correct: 1
        }
      },
      {
        id: 'community-3',
        title: 'Growing Your Local VEDD Tribe',
        content: [
          'Start with your existing network - friends, family, colleagues interested in trading or investing',
          'Create a WhatsApp or Telegram group for your local VEDD members',
          'Host weekly virtual meetups to discuss charts, share wins, and support through losses',
          'Find your niche: crypto traders, forex folks, swing traders, or day traders',
          'Partner with other ambassadors to cross-promote and grow faster together'
        ],
        keyPoints: [
          { title: 'Start Small, Think Big', description: 'Begin with 5-10 committed members. Quality over quantity builds a stronger foundation for growth.', icon: Target },
          { title: 'Consistent Touchpoints', description: 'Weekly check-ins, daily chart shares, and monthly celebrations keep your tribe engaged and growing.', icon: Calendar },
          { title: 'Collaborative Growth', description: 'Partner with other ambassadors for joint events. Two audiences coming together creates explosive growth.', icon: Users }
        ],
        realWorldExamples: [
          { scenario: 'Ambassador started with just 5 friends learning VEDD together', outcome: 'Each friend referred 3 more people, group grew to 50+ within 3 months', lesson: 'Small focused groups become referral machines. Quality members refer quality members.', type: 'success' },
          { scenario: 'Two ambassadors in different time zones partnered up', outcome: 'Created 24/7 coverage for their combined community, doubled engagement', lesson: 'Collaboration beats competition. Find partner ambassadors to grow together.', type: 'insight' }
        ],
        tips: [
          'Create a simple onboarding process for new members in your group',
          'Assign roles: chart analyzer, motivation poster, question answerer',
          'Celebrate every win, no matter how small - this builds momentum'
        ]
      },
      {
        id: 'community-4',
        title: 'Hosting Engaging Community Events',
        content: [
          'Use VEDD\'s Host Dashboard to create and manage live events',
          'Event types: Live Chart Analysis, Q&A Sessions, Strategy Deep-Dives, Beginner Bootcamps',
          'AI-powered presentation slides help you look professional without hours of prep',
          'Record events for replay - content that keeps working while you sleep',
          'Promote events across social media, email, and community groups'
        ],
        keyPoints: [
          { title: 'Event Planning', description: 'Schedule events at least 1 week ahead. Promote consistently. Send reminders 24 hours and 1 hour before.', icon: Calendar },
          { title: 'Professional Delivery', description: 'Use the AI presentation generator to create branded slides. Practice your talking points. Test your audio/video.', icon: Monitor },
          { title: 'Follow-Up Magic', description: 'Post-event follow-up converts attendees to active members. Share recordings, answer questions, invite to next event.', icon: MessageSquare }
        ],
        realWorldExamples: [
          { scenario: 'Ambassador hosted weekly "Chart Review Friday" sessions', outcome: 'Built a loyal audience of 100+ regular attendees, became known as the go-to chart expert in their niche', lesson: 'Consistency creates authority. Pick a regular time slot and stick to it.', type: 'success' }
        ],
        tips: [
          'Start with biweekly events and increase frequency as you get comfortable',
          'Always have a clear call-to-action: sign up, try a feature, refer a friend',
          'Engage with chat during live events - make people feel seen'
        ],
        guideLink: {
          text: 'See User Guide: Host Dashboard',
          section: 'host-dashboard'
        }
      },
      {
        id: 'community-5',
        title: 'Creating Community Content',
        content: [
          'Share member success stories (with permission) - testimonials build trust',
          'Create "Day in the Life" content showing VEDD community activities',
          'Spotlight different members each week to make people feel valued',
          'Document community events, wins, and milestones',
          'Encourage user-generated content - members sharing their VEDD experiences'
        ],
        keyPoints: [
          { title: 'Testimonial Power', description: 'Real member stories are your best marketing. Ask happy members if they\'ll share their experience on video or text.', icon: Star },
          { title: 'Behind-the-Scenes', description: 'Show the community vibe: screenshots of helpful chats, clips from live events, celebration posts. Make people want to be part of it.', icon: Camera },
          { title: 'User-Generated Content', description: 'Encourage members to share their own wins and tag VEDD. Reshare their content to make them feel like stars.', icon: Share2 }
        ],
        tips: [
          'Create a simple template for member spotlights',
          'Always ask permission before sharing someone\'s story or results',
          'Celebrate the process, not just the profits - learning is a win too'
        ]
      },
      {
        id: 'community-6',
        title: 'Nurturing and Retaining Members',
        content: [
          'Welcome new members personally - a simple DM goes a long way',
          'Create a clear path: New Member → Active Learner → Contributor → Ambassador',
          'Recognize milestones: first chart analysis, first EA, 30-day streak, certification',
          'Address issues quickly - unhappy members talk louder than happy ones',
          'Create exclusive perks for long-term members to reward loyalty'
        ],
        keyPoints: [
          { title: 'Personal Touch', description: 'Send a personal welcome message to every new member. Ask about their trading goals. This simple act creates lasting loyalty.', icon: Heart },
          { title: 'Clear Progression', description: 'Show members the path from beginner to ambassador. People stay when they see a journey ahead, not just a destination.', icon: TrendingUp },
          { title: 'Quick Response', description: 'When someone has a problem, solve it fast. Turn complaints into opportunities to show you care.', icon: Zap }
        ],
        realWorldExamples: [
          { scenario: 'New member felt lost and was about to cancel', outcome: 'Ambassador reached out, offered a 1-on-1 walkthrough, member became one of the most active contributors', lesson: 'Personal attention saves members. That 15-minute call can create a lifelong advocate.', type: 'success' },
          { scenario: 'Member complained publicly about a feature', outcome: 'Ambassador responded quickly, escalated the issue, and the feature was improved', lesson: 'Feedback is a gift. Handle complaints well and critics become champions.', type: 'insight' }
        ],
        tips: [
          'Set aside 30 minutes daily for community engagement and DMs',
          'Create a recognition program for top contributors',
          'Ask for feedback regularly - people feel valued when you ask their opinion'
        ],
        quiz: {
          question: 'What is the most effective way to retain new community members?',
          options: [
            'Send automated emails only',
            'Wait for them to figure things out',
            'Send a personal welcome message and check in on their goals',
            'Ignore them until they complain'
          ],
          correct: 2
        }
      }
    ]
  },
  {
    id: 'ai-tools-mastery',
    title: 'AI Tools Mastery Guide',
    description: 'Master every AI tool in the platform — understand what each one does and how to promote it',
    duration: '30 min',
    icon: Sparkles,
    image: chartAnalysisImg,
    lessons: [
      {
        id: 'ai-tools-1',
        title: 'SS AI Engine — Autonomous Forex Trader',
        content: [
          'The SS AI Engine is VEDD\'s flagship autonomous trading system. It runs 18 HFT strategies simultaneously on pairs like XAUUSD, GBPUSD, and EURUSD via TradeLocker',
          'Every scan cycle, the engine fetches live market data, computes 12+ advanced indicators, checks news sentiment, evaluates volume conditions, and queries GPT-4o for a final trade decision',
          'Weekly profit goals keep the engine goal-oriented — it phases through warming_up → building → accelerating → cruising → pushing → target_reached, adjusting lot sizes accordingly',
          'Trail stop methods (Parabolic SAR, Fixed Pip, Profit Lock %, Stepped Fixed, None) protect open positions server-side, no MT5 connection required',
          'The Brain Enforcer pre-filters every proposed trade using learned per-pair knowledge — if a pair is losing streak, the engine skips it automatically',
          'Connected Account Switcher: select any MT5 EA or TradeLocker account directly inside the engine. Each account stores its own risk settings (lot size, weekly target, direction filter, max daily trades) — switch accounts and settings load automatically',
          'Backtest Mode: run any HFT strategy against historical data before going live. See win rate, drawdown, profit factor, and total return — no real capital required'
        ],
        keyPoints: [
          { title: '18 HFT Strategies', description: 'Scalping, momentum surfing, session breakout, sniper, and compound strategies running in parallel — the engine picks the highest confluence setup.', icon: Zap },
          { title: 'Auto-Compounding', description: 'Win streaks trigger 1.25x–2x lot multipliers. Loss streaks reduce lot size to 0.5x–0.75x. Built-in capital protection.', icon: TrendingUp },
          { title: 'Goal-Based Trading', description: 'Set a weekly profit target. The engine\'s strategy intensity automatically scales based on how close it is to the goal.', icon: Target },
          { title: 'Connected Account Switcher', description: 'Pick any MT5 or TradeLocker account from a unified dropdown. The engine reads the live balance and loads that account\'s saved settings automatically.', icon: Monitor },
          { title: 'Backtest Before You Risk', description: 'Run historical simulations on any strategy to validate it before connecting a live account. See real performance metrics — no guessing.', icon: BarChart2 }
        ],
        realWorldExamples: [
          { scenario: 'Trader sets a $500 weekly goal and starts the SS Engine on Monday', outcome: 'Engine runs warming_up phase with conservative lots, then scales to accelerating phase mid-week as profits build, hitting target by Thursday', lesson: 'The phase system prevents the common mistake of over-trading early in the week, then revenge-trading when targets feel out of reach', type: 'success' },
          { scenario: 'Trader asks: does the engine trade 24/7?', outcome: 'The engine scans continuously but only enters trades during high-volume session windows (London/NY overlap is prioritized)', lesson: 'Quality over quantity — the engine skips low-volume periods to avoid being caught in whipsaws', type: 'insight' },
          { scenario: 'Trader has two accounts — a $10K MT5 account and a $3K TradeLocker prop account', outcome: 'Switches to the TradeLocker account in the picker, engine loads its separate conservative risk settings, runs the strategy without touching the MT5 settings', lesson: 'Per-account settings mean you can run different risk profiles on different accounts without manually resetting everything each time', type: 'success' }
        ],
        tips: [
          'Ambassador pitch: "Set your weekly goal, turn it on, and let VEDD\'s AI trade for you — 18 strategies, 24/5 market coverage"',
          'Emphasize that paper mode lets users test the engine before connecting a live TradeLocker account',
          'New pitch angle: "Run the backtest first — see the strategy\'s actual win rate before you risk a dollar"',
          'Per-account settings sell point: "Two accounts? Two risk profiles. VEDD remembers your settings for each one automatically"',
          'Common question: "Is it safe?" — explain that the Brain Enforcer, trail stops, and loss protection built-in keep risk managed automatically'
        ]
      },
      {
        id: 'ai-tools-2',
        title: 'VEDD Self-Learning Brain — Memory That Trades Smarter',
        content: [
          'The VEDD Brain is a self-learning system that analyzes every completed trade and builds per-pair knowledge over time',
          'After every 5 trade results are recorded, the brain auto-retrains — updating win rates, preferred direction (buy vs sell), best trading sessions, average ATR, and consecutive loss tracking for each pair',
          'The Brain Enforcer is a hard pre-trade filter that runs before every proposed trade. If a pair is on a losing streak, in a bad session, or outside its ATR comfort zone, the signal is blocked before it reaches the AI',
          'After each retrain, the brain also auto-generates autonomous trade signals based purely on what it has learned — no new market scan needed',
          'The longer you use the platform, the smarter the brain gets — it truly personalizes to your trading style and market conditions'
        ],
        keyPoints: [
          { title: 'Per-Pair Learning', description: 'The brain tracks XAUUSD, GBPUSD, EURUSD, and all active pairs separately. It knows each pair\'s personality — when it wins, when it loses, which sessions it prefers.', icon: Brain },
          { title: 'Auto-Retrain Cycle', description: 'Every 5 trades, the brain rebuilds its knowledge model. No manual action required — it learns passively in the background.', icon: Cpu },
          { title: 'Autonomous Signal Generation', description: 'Post-retrain, the brain generates proactive signals with entry zones, SL/TP, and confidence scores — feeding the engine with learned intelligence.', icon: Sparkles }
        ],
        realWorldExamples: [
          { scenario: 'After 30 trades, the brain has solid data on XAUUSD', outcome: 'Brain shows 78% win rate on XAUUSD during London session with BUY direction — engine now prioritizes this setup automatically', lesson: 'The Brain turns raw trade history into actionable systematic edge — something manual traders spend years developing', type: 'success' },
          { scenario: 'GBPUSD has been losing 4 trades in a row this week', outcome: 'Brain Enforcer automatically blocks all GBPUSD signals until the losing streak clears or the session changes', lesson: 'Built-in streak protection prevents the classic mistake of "averaging down" into a broken trade thesis', type: 'insight' }
        ],
        tips: [
          'Ambassador pitch: "This is the engine that gets smarter every trade. Your bot learns your market, your sessions, your winning patterns"',
          'Highlight that most retail traders never build systematic edge — VEDD Brain does it automatically from real trade data',
          'Key selling point: after 50+ trades, the brain\'s signals often outperform generic AI prompts because they\'re personalized to YOUR history'
        ]
      },
      {
        id: 'ai-tools-3',
        title: 'Sol Engine — AI-Powered Solana Token Trader',
        content: [
          'The Sol Engine is VEDD\'s Solana-focused trading AI. It scans trending tokens across Raydium, Orca, Meteora, PumpFun, and Jupiter in real-time using DexScreener data',
          'For each token it analyzes: social sentiment, tokenomics quality, whale wallet activity, volume trends, and price momentum — then produces a BUY/SELL/HOLD signal with confidence score',
          'Paper Trading mode opens virtual positions using real market prices, tracks P&L, win rate, and compounding — no wallet required. Perfect for risk-free strategy testing',
          'Live Trading mode queues pending buy signals that the frontend auto-executes via Jupiter swap when Phantom wallet is connected',
          'Autonomous server-side sell automation closes paper positions at TP or SL without any user action — including when the browser is closed',
          '⚙️ RISK CONTROLS (4 new settings in the Sol Engine):',
          '  • Direction Filter: trade BUY-only signals, SELL-only signals, or both directions — default is "both"',
          '  • Risk Per Trade %: cap the SOL amount used per trade as a percentage of your portfolio value (e.g., 5% per trade)',
          '  • Max Daily Trades: hard limit on how many positions the engine can open per 24-hour window to prevent over-trading',
          '  • Stop-Order Price Levels: set a floor price below which the engine will not open new positions — acts as a portfolio-wide circuit breaker'
        ],
        keyPoints: [
          { title: 'Multi-DEX Intelligence', description: 'Aggregates data across 5 major Solana DEXes simultaneously. Token signals are cross-validated across all sources before a trade is proposed.', icon: Zap },
          { title: 'Paper Mode First', description: 'Try the full system with zero risk. Paper trades use real prices, real timing, and real market behavior — just virtual capital.', icon: Shield },
          { title: 'Jupiter Swap Execution', description: 'Live trades execute at best available price via Jupiter\'s smart routing across all Solana liquidity pools.', icon: ArrowRight },
          { title: 'Direction Filter', description: 'Lock the engine to buy-only, sell-only, or both. Great for bull markets (buy-only) or when you want to catch dumping tokens (sell-only).', icon: Target },
          { title: '4-Layer Risk Controls', description: 'Direction filter + risk % per trade + max daily trades + stop-order price floor — four independent safeguards that compound to protect your capital.', icon: Shield }
        ],
        realWorldExamples: [
          { scenario: 'New user wants to try Solana AI trading but is nervous about risk', outcome: 'Starts with paper mode — within a week has 12 paper trades, 67% win rate, and enough confidence to try live mode with a small amount', lesson: 'Paper mode removes the #1 barrier to entry — fear of losing money while learning a new system', type: 'success' },
          { scenario: 'User asks: what happens to my paper positions when I close the browser?', outcome: 'Server-side position monitoring continues running. TP/SL triggers server-side and the position is closed in the background automatically', lesson: 'Set it and forget it — the engine monitors 24/7 even when you\'re offline', type: 'insight' },
          { scenario: 'User in a Solana bull market wants to only ride pumping tokens, not short-sellers', outcome: 'Sets Direction Filter to "buy_only" — engine ignores all SELL signals and only enters BUY positions. No manual filtering needed.', lesson: 'The direction filter lets you align the AI with your market thesis in one click. Trade with the trend.', type: 'success' },
          { scenario: 'User over-traded last week and had 20+ positions open simultaneously', outcome: 'Sets Max Daily Trades to 5 — engine hard-stops after 5 opens per day regardless of signal quality, keeping portfolio manageable', lesson: 'Max daily trades is your circuit breaker against FOMO. The AI will want to trade everything — you decide the cap.', type: 'insight' }
        ],
        tips: [
          'Ambassador pitch: "AI scans Solana\'s hottest tokens in real-time — paper trade first, go live when you\'re confident"',
          'New risk controls pitch: "4 safeguards that give you full control — direction, size, frequency, and a price floor. Trade on your terms."',
          'Great content angle: screen-record the sol engine finding a token, show the confidence score, then show the paper trade opening in real-time',
          'Crypto audience hook: "No more manually scanning DexScreener — VEDD AI does it and tells you exactly when to buy"',
          'Risk controls content idea: show the settings panel side-by-side before/after configuring them — very visual, good for short-form'
        ]
      },
      {
        id: 'ai-tools-4',
        title: 'Chart Analysis + AI Second Opinion',
        content: [
          'Chart Analysis is the core original feature: upload any chart screenshot from MT4, MT5, TradingView, or TradeLocker and GPT-4o Vision analyzes it in seconds',
          'The AI identifies: chart patterns (head & shoulders, double tops, flags, wedges), trend direction, key support/resistance levels, momentum indicators, and produces entry/exit/SL/TP recommendations with confidence score',
          'AI Second Opinion is a companion confirmation tool — before entering any trade, run it through the 14-point institutional checklist that includes trend alignment, news sentiment, volume confirmation, risk-reward ratio, and session timing',
          'The Second Opinion system fetches live news headlines and economic calendar events to make the confirmation news-aware — not just technical',
          'Both tools work across any asset: Forex pairs, Gold, crypto, indices, stocks'
        ],
        keyPoints: [
          { title: 'GPT-4o Vision Analysis', description: 'Powered by the most capable vision AI available. Reads your chart the same way a professional technical analyst would — then writes it up in plain English.', icon: Sparkles },
          { title: '14-Point Institutional Checklist', description: 'The Second Opinion checks: trend, momentum, volume, news, session, risk-reward, pattern quality, and 7 more factors before giving a thumbs up or down.', icon: CheckCircle2 },
          { title: 'Multi-Platform Support', description: 'Screenshot from ANY charting platform — the AI works regardless of the chart style, color scheme, or timeframe.', icon: Monitor }
        ],
        realWorldExamples: [
          { scenario: 'Trader spots what looks like a breakout but isn\'t sure', outcome: 'Uploads screenshot to VEDD AI — it identifies a bull flag pattern, confirms volume expansion, gives 82% confidence BUY with specific entry, SL, and 3 TP levels', lesson: 'AI removes the ambiguity that causes hesitation. When you can see a clear institutional-grade assessment, execution becomes easier', type: 'success' },
          { scenario: 'Trader about to enter right before a major news event', outcome: 'AI Second Opinion flags a high-impact NFP release in 45 minutes and gives a "Hold — wait for news reaction" verdict', lesson: 'The news-aware confirmation catches the timing mistakes that kill otherwise good setups', type: 'warning' }
        ],
        tips: [
          'Ambassador pitch: "Upload your chart, get an institutional-grade analysis in 10 seconds — then confirm with the AI Second Opinion checklist"',
          'Great demo content: side-by-side of your manual analysis vs AI analysis — show where AI spotted things you missed',
          'Key hook for beginners: "You don\'t need to know what a Head & Shoulders pattern is — the AI explains every pattern it finds in plain English"'
        ]
      },
      {
        id: 'ai-tools-5',
        title: 'Weekly Strategy + EA Generator + What-If Analysis',
        content: [
          'The Weekly Strategy Generator produces a full trading plan every week: market direction, key pairs to watch, specific entry conditions, risk parameters, and recommended HFT mode (scalping, momentum, session breakout, sniper, or aggressive compound)',
          'EA Generator turns your chart analysis or strategy into fully functional MT5 Expert Advisor code — no programming knowledge needed. The generated code is transparent and reviewable',
          'The EA Marketplace lets you publish your successful strategies for other traders to subscribe to — earning recurring income passively',
          'What-If Scenario Analysis lets you explore "what would happen if I entered here instead?" — the AI models different entry, SL, and TP combinations and gives probability-weighted outcomes',
          'News & Economic Events panel delivers real-time Finnhub headlines with AI sentiment scores (bullish/bearish/neutral) plus an upcoming high-impact event calendar'
        ],
        keyPoints: [
          { title: 'EA Without Coding', description: 'The average custom EA costs $200–$500 from a developer. VEDD generates it in 60 seconds from your own analysis. You own the code.', icon: Zap },
          { title: 'Marketplace Income', description: 'Publish your best-performing EAs and strategies. When other traders subscribe, you earn recurring revenue without doing more work.', icon: Coins },
          { title: 'What-If Scenarios', description: 'Test alternate trade ideas against AI probability models before risking real money. The AI shows you best case, worst case, and most likely outcomes.', icon: Lightbulb }
        ],
        realWorldExamples: [
          { scenario: 'Trader has a strategy that has been profitable for 3 months', outcome: 'Generates an EA from the strategy, backtests it, publishes to marketplace — earns $340 in first month from 12 subscribers', lesson: 'The marketplace turns your trading edge into a scalable income stream without requiring you to manage other people\'s trades', type: 'success' },
          { scenario: 'Trader uncertain whether to move SL to breakeven or let trade run', outcome: 'What-If analysis shows: leaving SL at original gives 65% chance of full TP, moving to BE gives 89% chance of keeping partial profit', lesson: 'What-If removes the emotional component from trade management decisions by quantifying probabilities', type: 'insight' }
        ],
        tips: [
          'Ambassador pitch for EA Generator: "Turn your trading strategy into a 24/7 robot — no coding, no developer fees, your rules"',
          'Ambassador pitch for Marketplace: "Your strategy is worth more than just your own account — earn passive income by sharing it"',
          'What-If is great for beginners who overthink trade management — show them a live demo of running different SL scenarios'
        ],
        quiz: {
          question: 'Which VEDD AI tool lets you test trading scenarios without risking real money?',
          options: [
            'EA Generator',
            'What-If Scenario Analysis',
            'Weekly Strategy Generator',
            'AI Second Opinion'
          ],
          correct: 1
        }
      }
    ]
  },
  {
    id: 'platform-mastery',
    title: 'Platform Mastery — Own Every Feature',
    description: 'Deep-dive into VEDD\'s most powerful platform features: Account Growth Plan, multi-account switching, Social Hub, ABBA AI, Stop Orders, and Webhooks',
    duration: '50 min',
    icon: Cpu,
    image: platformsImg,
    lessons: [
      {
        id: 'pm-1',
        title: 'Account Growth Plan — 6-Phase Capital Scaling',
        content: [
          'The Account Growth Plan is a structured capital-building system that takes your account through 6 defined phases: Seed → Sprout → Growth → Momentum → Acceleration → Peak',
          'Each phase has a balance threshold. When your account crosses the threshold, the plan levels up automatically and adjusts recommended lot sizes and weekly targets',
          'Built-in Position Sizer calculates exact lot sizes based on your current phase, risk % per trade, and entry-to-stop distance — no manual math',
          'Trade Log tracks every entry: pair, direction, lot size, P&L, and which phase it was taken in — gives you a permanent record of your growth journey',
          'The plan is personalised to your starting balance. Start with $500 or $50,000 — the phase thresholds and lot calculations scale accordingly',
          'Link your MT5 or TradeLocker account via the Connected Account Picker and the plan reads your live balance to always know which phase you\'re in'
        ],
        keyPoints: [
          { title: '6 Growth Phases', description: 'Seed → Sprout → Growth → Momentum → Acceleration → Peak. Each phase unlocks progressively larger lot sizes as your balance grows.', icon: TrendingUp },
          { title: 'Auto Position Sizer', description: 'Enter your entry price and stop-loss level — the calculator instantly outputs the exact lot size to risk your chosen % per trade. No spreadsheet needed.', icon: Target },
          { title: 'Live Balance Sync', description: 'Connect your MT5 or TradeLocker account and the Growth Plan reads your actual live balance to always show your current phase accurately.', icon: Wallet }
        ],
        realWorldExamples: [
          { scenario: 'Trader starts with $1,000 and manually guesses lot sizes each trade', outcome: 'Over-sizes on some trades, under-sizes on winners — inconsistent results and emotional decisions', lesson: 'The Growth Plan removes guesswork. The position sizer calculates exactly what to trade based on your actual balance and risk tolerance', type: 'warning' },
          { scenario: 'Trader in Sprout phase ($2,000 balance) hits the Growth phase threshold ($5,000)', outcome: 'Plan auto-advances to Growth phase, recommended lot sizes increase, weekly target updates automatically', lesson: 'The plan grows with you. Each milestone is a celebration moment — great content for your social media', type: 'success' }
        ],
        tips: [
          'Ambassador pitch: "It\'s like a business plan for your trading account — 6 phases from seed money to peak performance"',
          'Great content angle: film your own phase progression — "I just hit Phase 3!" posts get strong engagement',
          'Show the position sizer live on camera — "watch me calculate my exact lot size in 5 seconds" is a great hook',
          'Highlight that the Growth Plan + live balance sync means zero manual balance tracking'
        ],
        quiz: {
          question: 'What does the Account Growth Plan\'s Position Sizer calculate automatically?',
          options: [
            'Your broker\'s commission fees',
            'The exact lot size to risk a chosen % per trade based on balance and stop distance',
            'Weekly profit guarantees',
            'Your account tier on the leaderboard'
          ],
          correct: 1
        }
      },
      {
        id: 'pm-2',
        title: 'Connected Account Switcher — All Accounts, One View',
        content: [
          'The Connected Account Switcher is a unified dropdown that shows every account connected to VEDD — MT5 EA accounts AND TradeLocker connections — in one place',
          'Select any account and the platform instantly loads its live balance and equity (TradeLocker fetches live from the server, MT5 uses real-time EA push data)',
          'Each account has its own saved settings. Switch from your $10K MT5 account to your $2K TradeLocker prop account and the engine, growth plan, and SOL scanner all load that account\'s specific risk parameters',
          'The last selected account is remembered across sessions — come back tomorrow and VEDD auto-selects where you left off',
          'Connection status shows in real time: green "Live" for MT5 accounts with active EA data, "Connected" or "Offline" for TradeLocker',
          'Available throughout the platform: SS AI Engine, Account Growth Plan, and SOL Scanner all use the same picker so you only select once'
        ],
        keyPoints: [
          { title: 'Unified Multi-Account View', description: 'MT5 and TradeLocker accounts in one dropdown. No more jumping between platforms to check balances.', icon: Monitor },
          { title: 'Per-Account Settings', description: 'Risk per trade, lot size, weekly target, direction filter — each account stores its own complete settings profile. Switch accounts, settings follow.', icon: Shield },
          { title: 'Live Balance Sync', description: 'MT5 balance updates from the EA\'s push data in near-real-time. TradeLocker fetches the current balance live when you select it.', icon: Wallet }
        ],
        realWorldExamples: [
          { scenario: 'Trader runs a conservative $5K MT5 account and an aggressive $1K TradeLocker demo', outcome: 'Switches between accounts in 1 click — each account\'s risk settings load automatically, no manual reconfiguration', lesson: 'The switcher is the missing piece for multi-account traders. Your settings travel with your account.', type: 'success' },
          { scenario: 'Trader forgets to update balance manually in the Growth Plan every week', outcome: 'Connects TradeLocker account to the plan — balance updates automatically on each visit, phase always stays accurate', lesson: 'Manual balance entry is a thing of the past. Connect the account and let VEDD track it.', type: 'insight' }
        ],
        tips: [
          'Ambassador pitch: "All your trading accounts — MT5 and TradeLocker — in one place with live balances and per-account settings"',
          'Great demo content: show switching between two accounts live — the balance change and settings swap is very visual',
          'Sell the per-account settings story: "prop firm account needs different risk than your personal account — VEDD handles that automatically"',
          'Highlight the offline indicator for MT5 accounts — easy to see when the EA is disconnected'
        ]
      },
      {
        id: 'pm-3',
        title: 'Social Hub — Trade Ideas, Tinder-Style',
        content: [
          'The Social Hub is VEDD\'s community trading feed — a Tinder-card style interface where AI-generated trade setups and community analyses appear as swipeable cards',
          'Each card shows: pair, timeframe, direction, entry/TP/SL levels, a live SVG price chart generated from the trade data, AI confidence score, and the analyst\'s reasoning',
          'Swipe right (Like) to save a setup to your watchlist. Swipe left (Skip) to dismiss. Long-press to open the full detail view with complete analysis breakdown',
          'Your Feed tab shows analyses from traders you follow, filtered by your preferred assets and timeframes',
          'Share buttons on every card: one-tap share to Twitter, copy a formatted signal text, or use the native device share sheet — great for building your ambassador content',
          'Follow traders whose setups consistently perform — the platform tracks and surfaces the best-performing analysts automatically'
        ],
        keyPoints: [
          { title: 'Swipe-to-Trade Discovery', description: 'Find quality setups in seconds instead of hours. Like what looks good, skip what doesn\'t — the feed learns your preferences over time.', icon: Heart },
          { title: 'SVG Price Charts', description: 'Every card has a live-generated price chart showing entry, TP, and SL zones — no static images, no broken links. Always renders correctly.', icon: BarChart2 },
          { title: 'One-Tap Sharing', description: 'Share any signal card to Twitter, Instagram Stories, or copy to clipboard in one tap. Pre-formatted with all trade details and VEDD branding.', icon: Share2 }
        ],
        realWorldExamples: [
          { scenario: 'Ambassador wants content ideas but doesn\'t have time to analyze charts every day', outcome: 'Opens Social Hub, swipes through signals, likes a high-confidence XAUUSD setup, shares it with their audience in 30 seconds', lesson: 'The Social Hub is a content machine for ambassadors. Find, review, and share quality signals faster than manual research', type: 'success' },
          { scenario: 'Community member looking for validation on a trade idea', outcome: 'Posts their analysis to the Social Hub — receives likes, comments, and the AI adds a Second Opinion score to their card', lesson: 'Community validation + AI confirmation in one place builds trading confidence for beginners', type: 'insight' }
        ],
        tips: [
          'Ambassador pitch: "Trade ideas, community analysis, and AI signals — all in a swipe-friendly feed. Social media meets trading."',
          'Content angle: film yourself swiping through cards in real-time — "let me see what VEDD\'s community is trading today"',
          'Highlight the share buttons — ambassadors can populate their social media directly from the Hub without screenshots or editing',
          'Show the SVG chart feature: "every card has a real price chart — no broken images, no static screenshots"'
        ],
        quiz: {
          question: 'What does the Social Hub\'s share feature allow you to do?',
          options: [
            'Only save setups privately',
            'Share signal cards to Twitter/social media with trade details in one tap',
            'Automatically trade signals from other users',
            'Send direct messages to traders'
          ],
          correct: 1
        }
      },
      {
        id: 'pm-4',
        title: 'ABBA AI Assistant — Your Trading Co-Pilot',
        content: [
          'ABBA is VEDD\'s conversational AI assistant — powered by GPT-4o and trained specifically on trading, VEDD features, and market analysis',
          'Ask ABBA anything: "Review my weekly strategy", "What does my account growth plan say I should trade?", "Explain this candle pattern", "What is the risk on this setup?"',
          'ABBA has context about the VEDD platform — it knows the features, can guide you through setup steps, and can pull in your current engine state to give personalised advice',
          'Use ABBA for pre-trade checklists: "I\'m about to enter XAUUSD long at 2340, SL 2310, TP 2400. What do you think?" — it gives a structured review in seconds',
          'Weekly plan review: paste your Week N strategy output into ABBA and ask it to stress-test the logic, check for overexposure, or suggest pairs to watch',
          'Accessible from any page via the floating chat button — available 24/7 with full market knowledge'
        ],
        keyPoints: [
          { title: 'Platform-Aware Context', description: 'ABBA knows VEDD\'s features, your current phase, engine settings, and platform layout. It gives answers specific to what you\'re actually using — not generic trading advice.', icon: Bot },
          { title: 'Pre-Trade Review', description: 'Describe any setup to ABBA before you enter. It checks your logic, flags risks, and confirms (or challenges) your reasoning in plain English.', icon: CheckCircle2 },
          { title: '24/7 Trading Education', description: 'Ask about any chart pattern, indicator, risk concept, or strategy at any time. ABBA is a trading tutor that never sleeps.', icon: BookOpen }
        ],
        realWorldExamples: [
          { scenario: 'Trader unsure whether to hold a position over a news event', outcome: 'Asks ABBA: "Should I hold my EURUSD long over the FOMC decision tomorrow?" — ABBA checks upcoming events and gives a risk-adjusted recommendation', lesson: 'ABBA as a real-time sounding board reduces impulsive decisions. Having to articulate a trade to ABBA often reveals its weaknesses', type: 'success' },
          { scenario: 'New trader doesn\'t understand the SS Engine phases', outcome: 'Asks ABBA: "What phase is my engine in and what does that mean?" — ABBA explains the phase system in plain terms and recommends next steps', lesson: 'ABBA bridges the gap between complex features and user understanding. Less support tickets, more confident users.', type: 'insight' }
        ],
        tips: [
          'Ambassador pitch: "It\'s like having a professional trading mentor on call 24/7 — ask anything, get instant answers specific to your account"',
          'Content idea: film a live ABBA session reviewing a trade setup — great for building trust and showing the AI\'s depth',
          'Emphasize ABBA knows VEDD specifically — it\'s not just a generic ChatGPT wrapper',
          'Weekly strategy review use case resonates with serious traders: "review my plan before I commit to it this week"'
        ]
      },
      {
        id: 'pm-5',
        title: 'Stop Orders & Breakout Automation',
        content: [
          'Stop Orders allow you to pre-set trades that trigger automatically when price hits a specific level — perfect for breakout trading without watching the charts',
          'Create stop orders for any pair: set a trigger price, direction (buy-stop above / sell-stop below), lot size, TP, and SL — the engine monitors price 24/5 and fires the order when conditions are met',
          'Combines powerfully with the Market Open Breakout Strategy: identify the session range, set stop orders just above/below it, and let the system auto-execute the breakout trade',
          'Stop Orders appear in a dedicated management panel: see all pending orders, current price vs trigger, modify or cancel anytime',
          'When combined with the MT5 EA or TradeLocker connection, stop orders can be forwarded directly to your broker for native execution',
          'Stop Order levels from the Sol Engine risk controls also use this system — set a price floor and the engine pauses new entries below it'
        ],
        keyPoints: [
          { title: 'Set & Forget Breakouts', description: 'Place your stop order before the session opens, walk away, and the system executes when price breaks out. No alarm clocks, no chart-watching.', icon: Zap },
          { title: 'Session Range Automation', description: 'The Market Open Breakout detector identifies London/NY/Tokyo session ranges automatically. Combine with stop orders for a fully automated breakout strategy.', icon: Clock },
          { title: 'Full Order Management', description: 'View all pending stops, distance to trigger, estimated fill price. Modify or cancel with one click from the orders panel.', icon: Target }
        ],
        realWorldExamples: [
          { scenario: 'Trader knows London open is at 8 AM UTC but can\'t watch the charts', outcome: 'Uses Breakout Detector to find the pre-London range, sets a buy-stop 15 pips above it the night before — wakes up to a filled trade', lesson: 'Stop orders make session breakout trading accessible regardless of your schedule. No FOMO, no alarm clocks.', type: 'success' },
          { scenario: 'Sol Engine trader worried about entering tokens during a market crash', outcome: 'Sets a stop-order floor price — engine auto-pauses all new entries if SOL price drops below the threshold', lesson: 'Stop-order price levels are your emergency brake. Define your risk tolerance in advance, not in the panic of the moment.', type: 'insight' }
        ],
        tips: [
          'Ambassador pitch: "Place your trade before you go to sleep and wake up to it filled — stop orders do the work while you rest"',
          'Show the session range + stop order combo: identify range before open, set stop above/below, watch it fire — great demo video content',
          'Sell the "no alarm clocks" angle to busy traders who miss breakouts because they can\'t watch every session open',
          'Explain the Sol Engine stop-order floor as "a circuit breaker for your crypto portfolio — it stops trading when things go south"'
        ],
        quiz: {
          question: 'What is the primary benefit of using Stop Orders with the Market Open Breakout detector?',
          options: [
            'Guaranteeing profit on every trade',
            'Automating breakout entries so you don\'t need to watch every session open',
            'Reducing your broker\'s spread',
            'Getting exclusive signals not available elsewhere'
          ],
          correct: 1
        }
      },
      {
        id: 'pm-6',
        title: 'Webhooks & Automation — Connect Everything',
        content: [
          'Webhooks are HTTP POST notifications that VEDD sends to any external URL when a trading event occurs — connecting VEDD to TradeLocker, Telegram bots, Discord, Zapier, or any custom system',
          'Webhook trigger events include: chart analysis completion, AI signal generated, MT5 trade copied, SS Engine trade opened/closed, weekly strategy published',
          'Setup in 3 steps: Settings → Webhooks → Create Webhook → paste your endpoint URL → select trigger events → Activate',
          'Test any webhook before going live using the built-in Test button — sends a sample payload to your endpoint so you can verify the connection without waiting for a real trade',
          'The MT5 Trade Copier webhook relays every MT5 trade (open/modify/close) to TradeLocker or any connected platform in real-time — true cross-platform trade copying',
          'API tokens authenticate your webhooks and EAs securely. One token works for both the MT5 Chart Data EA and webhook authentication'
        ],
        keyPoints: [
          { title: 'Connect Any Platform', description: 'Send VEDD signals to TradeLocker, Telegram, Discord, Slack, Zapier, or a custom server. If it accepts a POST request, VEDD can notify it.', icon: Globe },
          { title: 'MT5 Trade Copier', description: 'Every MT5 trade mirrors to TradeLocker (or any webhook endpoint) in real-time. Same entry, same SL/TP — fully automated cross-platform copying.', icon: ArrowRight },
          { title: 'Test Before Live', description: 'The built-in webhook test fires a sample payload to your endpoint. Verify the connection before a real trade is ever triggered.', icon: CheckCircle2 }
        ],
        realWorldExamples: [
          { scenario: 'Trader wants to receive VEDD signals in their Telegram group', outcome: 'Creates a Telegram bot, pastes the bot\'s webhook URL into VEDD, selects "AI Signal Generated" trigger — group receives formatted signal messages automatically', lesson: 'Webhooks turn VEDD into a signal broadcaster. Ambassadors can use this to deliver live signals to their community groups.', type: 'success' },
          { scenario: 'Prop trader runs their main analysis on MT5 but executes on TradeLocker', outcome: 'MT5 Trade Copier webhook copies every MT5 trade to TradeLocker in real-time — same positions on both platforms without manual entry', lesson: 'Cross-platform trade copying means you always trade where you\'re comfortable and never miss a position on your prop account', type: 'insight' }
        ],
        tips: [
          'Ambassador pitch: "Connect VEDD to Telegram, TradeLocker, Discord — any platform that accepts a signal. Fully automated."',
          'Great ambassador use case: set up a Telegram webhook and share signals with your community automatically — no copy-pasting, no delays',
          'MT5 Trade Copier is a massive differentiator: "Run your strategy on MT5, automatically copy every trade to TradeLocker — two accounts, one action"',
          'Show the 3-step webhook setup live on camera — it takes under 2 minutes and the visual impact is strong for content'
        ]
      }
    ]
  },
  {
    id: 'btc-prediction-kalshi',
    title: '5-Min BTC Prediction & Kalshi Auto-Trader',
    description: 'Teach members the live BTC prediction signal and the CFTC-regulated Kalshi auto-trader with three strategies',
    duration: '20 min',
    icon: TrendingUp,
    lessons: [
      {
        id: 'btc-pred-1',
        title: 'The 5-Minute BTC Prediction',
        content: [
          'VEDD runs a live 5-minute Bitcoin prediction engine that scores short-term direction (BUY / SELL / NEUTRAL) with a confidence percentage.',
          'It pulls live BTC candles from public market data (Binance, with an automatic Coinbase fallback so US-hosted users always get data) — no exchange account or API key needed.',
          'The signal blends classic technical analysis: RSI momentum, MACD histogram, EMA stack (9/21/50), volume trend, and 1-hour trend alignment.',
          'Confidence is a measure of signal QUALITY — how many indicators agree — not a promise of profit. Always teach this distinction.',
          'It refreshes every 30 seconds and is US-legal because it is display/analysis only — it does not place any trade on its own.'
        ],
        keyPoints: [
          { title: 'Live & Keyless', description: 'Real-time BTC direction + confidence from public market data. No account or API key required to view the signal.', icon: Zap },
          { title: 'Multi-Indicator Score', description: 'RSI, MACD, EMA stack, volume and 1h trend are combined into one BUY/SELL/NEUTRAL call with a confidence %.', icon: BarChart2 },
          { title: 'Confidence ≠ Profit', description: 'Confidence reflects how strongly the indicators agree, not guaranteed returns. Coach members to treat it as signal quality.', icon: Brain }
        ],
        realWorldExamples: [
          { scenario: 'A member wanted a quick read on BTC before placing a trade', outcome: 'Opened the 5-Min Prediction, saw BUY at 72% with EMA stack bullish, and used it to confirm their own analysis', lesson: 'The prediction is a fast, objective second opinion — perfect for confirming or questioning a setup', type: 'success' },
          { scenario: 'A member assumed 90% confidence meant a 90% win', outcome: 'Ambassador clarified that confidence measures indicator agreement, not win rate', lesson: 'Always explain confidence correctly — it protects members and builds trust', type: 'warning' }
        ],
        tips: [
          'Pitch line: "A live BTC read every 30 seconds, no account needed — it tells you direction AND how strong the signal is."',
          'Demo it on camera next to a chart — the BUY/SELL flip with the confidence score is visually compelling content'
        ]
      },
      {
        id: 'btc-pred-2',
        title: 'Kalshi Auto-Trader (CFTC-Regulated, US-Legal)',
        content: [
          'The Kalshi Auto-Trader takes the BTC signal and places REAL contracts on Kalshi — a CFTC-regulated US exchange, so US members can legally auto-trade.',
          'Members connect their Kalshi account with an API Key (Key ID + private key from kalshi.com/account/api) — this works even with Google sign-in accounts.',
          'It trades KXBTC hourly price-range contracts: a BUY signal buys YES on an "above $X" bracket; a SELL signal targets a "below $X" bracket.',
          'Without saved credentials it runs in PAPER mode — members can practice and watch simulated P&L before going live.',
          'Risk controls are built in: contracts per trade, max open trades, cooldown between trades, and a minimum confidence threshold.'
        ],
        keyPoints: [
          { title: 'US-Legal Auto-Trading', description: 'Kalshi is CFTC-regulated, so US members can legally automate BTC contract trades — a rare, major selling point.', icon: Shield },
          { title: 'Paper or Live', description: 'Runs in paper mode until a Kalshi API key is added, so members can practice risk-free, then flip to live.', icon: Bot },
          { title: 'Built-in Risk Limits', description: 'Contracts per trade, max open trades, cooldown, and minimum confidence keep the engine disciplined.', icon: Target }
        ],
        realWorldExamples: [
          { scenario: 'A US member wanted automated crypto exposure but most platforms are geo-blocked', outcome: 'Connected Kalshi with an API key and let the engine auto-trade BTC brackets in paper mode first, then live', lesson: 'Kalshi is the compliant answer for US members who want real automated BTC trades', type: 'success' },
          { scenario: 'A member signed up to Kalshi with Google and had no password', outcome: 'Used the API Key method (Key ID + private key) instead of email/password — connected successfully', lesson: 'Always point Google-only Kalshi users to the API Key flow at kalshi.com/account/api', type: 'insight' }
        ],
        tips: [
          'Lead with compliance: "Real automated BTC trading that is actually legal in the US because Kalshi is CFTC-regulated."',
          'Tell members to start in PAPER mode, confirm they like the strategy, then add their API key to go live',
          'Find the Kalshi P&L shortcut in the nav — it jumps straight to the auto-trader and its profit/loss'
        ]
      },
      {
        id: 'btc-pred-3',
        title: 'Choosing a Strategy: Momentum, Volume Profile, Markov',
        content: [
          'The Kalshi Auto-Trader offers three selectable strategies so members can match the engine to their style and market conditions.',
          'Momentum — the default — fires on the RSI/MACD/EMA signal. It is the most active and best in trending conditions.',
          'Volume Profile (VPVR) — builds a volume-by-price map, finds the Point of Control and value area, and trades breakouts above/below that area with volume confirmation. Great for catching genuine breakouts.',
          'Markov — classifies recent candles as up/down/flat and uses a transition-probability matrix to bet on the most likely next move. Useful for statistically-driven members.',
          'All three respect the same confidence threshold and risk limits, and the active strategy is shown as a badge on the Kalshi panel.'
        ],
        keyPoints: [
          { title: 'Momentum', description: 'RSI/MACD/EMA signal — most active, shines in trending markets. The default strategy.', icon: TrendingUp },
          { title: 'Volume Profile', description: 'Trades breakouts beyond the Point-of-Control value area, confirmed by rising volume. Patient and selective.', icon: BarChart2 },
          { title: 'Markov', description: 'Next-state probability from a candle transition matrix — a statistical edge for quant-minded members.', icon: Cpu }
        ],
        realWorldExamples: [
          { scenario: 'Choppy, range-bound BTC market', outcome: 'Momentum kept flipping; the member switched to Volume Profile, which stayed NEUTRAL until a real breakout', lesson: 'Match the strategy to conditions — Volume Profile and Markov wait for an edge instead of forcing trades', type: 'insight' },
          { scenario: 'A member asked which strategy is "best"', outcome: 'Ambassador explained each has a use case and suggested paper-testing all three for a week', lesson: 'There is no single best strategy — coach members to test and pick what fits their style', type: 'success' }
        ],
        tips: [
          'Switch strategy in the Kalshi config → Auto-Trade Strategy → Save Config; the header badge confirms the active one',
          'Encourage members to paper-test all three strategies before committing real contracts',
          'Content idea: a side-by-side of the three strategies firing (or staying neutral) on the same BTC move'
        ],
        quiz: {
          question: 'Why can US members legally auto-trade BTC through the Kalshi Auto-Trader?',
          options: [
            'Because it uses a VPN',
            'Because Kalshi is a CFTC-regulated US exchange',
            'Because it only trades in paper mode',
            'Because Bitcoin is unregulated'
          ],
          correct: 1
        }
      }
    ]
  },
  {
    id: 'fx-brain-guards',
    title: 'FX Engine Brain: Shadows, Stop Hold & Goal Pace',
    description: 'Become the expert on how the SS AI FX engine learns, protects trades and paces the weekly goal without breaking prop-firm rules',
    duration: '20 min',
    icon: Brain,
    lessons: [
      {
        id: 'fxbg-1',
        title: 'Brain Session Blocks & Shadow Learning',
        content: [
          'The FX Brain learns per pair AND per session (Asian, London, New York, Late NY). A pair that wins under 40% of 8+ trades in a session is blocked for new entries in that session only.',
          'Problem it solves: a blocked session never trades, so it never gets new data and could stay blocked forever — even after conditions improve.',
          'Brain Shadow Learning fixes this: while blocked, the engine paper-trades the skipped setup (1.5× ATR stop, 2R target) and scores it against real 15-minute candles. No money is risked.',
          'Shadow results count at HALF weight next to real trades. If the blended win rate rises above 40%, the block lifts automatically; if shadows keep losing, the block stays with even stronger evidence.',
          'Members can switch it off any time in Engine settings → Brain shadow learning.'
        ],
        keyPoints: [
          { title: 'Session-Smart Brain', description: 'Blocks only the losing session for a pair — the pair still trades in its good sessions.', icon: Brain },
          { title: 'Learns Without Risk', description: 'Skipped setups are paper-tracked against real prices, so the Brain keeps learning while protected.', icon: Shield },
          { title: 'Self-Healing Blocks', description: 'Blocks lift on their own when shadow results prove the session has turned profitable.', icon: TrendingUp }
        ],
        realWorldExamples: [
          { scenario: 'GBPUSD was blocked in the Asian session at 33% over 12 trades', outcome: 'Shadow trades kept tracking the skipped setups; the skip log showed the blended win rate each scan', lesson: 'Members can SEE why a pair is blocked and what it needs to unblock — transparency builds trust', type: 'insight' },
          { scenario: "A member asked \"why didn't the engine take that trade?\"", outcome: 'Ambassador opened the skip log: "Brain block … + shadow 60%/5 → blended 38%" — two more shadow wins would lift it', lesson: 'The skip log answers "why no trade" with numbers, not guesses', type: 'success' }
        ],
        tips: [
          "Pitch line: \"The engine keeps learning even when it's protecting you — blocked sessions are paper-traded until they prove themselves.\"",
          'Never promise a block will lift — it lifts only if the shadow results earn it'
        ]
      },
      {
        id: 'fxbg-2',
        title: 'Let Trades Breathe: Stop Hold',
        content: [
          'A common way good trades die: the stop is pulled up to breakeven too early, a normal pullback taps it, then price runs to target without you.',
          'Stop Hold stops that: the AI may not tighten the stop until the trade is in profit by a chosen amount — Off, 0.5R, 1R (default), 1.5R or 2R. "R" is the original risk (entry to first stop).',
          'Stops are NEVER loosened, at any time. Daily loss limits and the prop-firm drawdown limit still apply.',
          'Trade-off to explain honestly: a trade that goes slightly green then reverses now takes the full original stop instead of closing near zero. If a member sees more full stop-outs, set it to 0.5R.'
        ],
        keyPoints: [
          { title: 'Room to Breathe', description: 'The original stop stays put until the trade reaches the chosen profit in R.', icon: Target },
          { title: 'Never Loosens', description: 'Stops can only ever move in the protective direction.', icon: Shield },
          { title: 'Member-Controlled', description: 'Engine settings → Let trades breathe. One dropdown, applies instantly.', icon: Zap }
        ],
        realWorldExamples: [
          { scenario: 'A GBPJPY buy was stopped out minutes after the AI tightened the stop while the trade was still slightly negative', outcome: 'With Stop Hold at 1R the stop stays at its original level until the trade is +1R', lesson: 'Early stop tightening turns normal noise into losses — give the trade its planned room', type: 'warning' }
        ],
        tips: [
          'Explain R simply: "If your stop is 50 pips away, 1R is +50 pips of profit."',
          '1R is the recommended default for prop-firm members'
        ]
      },
      {
        id: 'fxbg-3',
        title: 'Goal Pace Agent: Catch Up the Smart Way',
        content: [
          'The Goal Pace Agent ranks every pair × session × direction from the last 60 days of real trades (counted once per signal, not per account).',
          'FOCUS windows (5+ signals, 50%+ win rate, positive $/signal) are what the live engine is told to prefer. AVOID windows (6+ signals, under 35%, losing) need 85%+ confidence to trade.',
          'It shows the weekly picture: profit vs target, $/day needed, days left, and the consistency cap per day.',
          'Golden rule: it catches up by picking BETTER windows, never by bigger size. Lot size, risk per trade, daily loss limit and the consistency rule are untouched.',
          'If the remaining goal is bigger than the consistency rule allows per day it shows CAPPED — the engine aims for the cap instead of forcing the full deficit and risking the payout.'
        ],
        keyPoints: [
          { title: 'Where & When', description: "Per-session FOCUS / AVOID map built from the member's own results.", icon: BarChart2 },
          { title: 'Rules First', description: 'Never raises risk; respects daily loss, drawdown and the consistency rule.', icon: Shield },
          { title: 'Connected to the Engine', description: 'The same plan steers the live engine (toggle in Engine settings).', icon: Target }
        ],
        realWorldExamples: [
          { scenario: 'A member was behind on a $12,000 weekly goal with a 30% consistency rule', outcome: 'The agent showed CAPPED: at most ~$3,600 in a day — the engine paced toward that instead of oversizing', lesson: 'Protecting payout eligibility beats chasing a number in one day', type: 'insight' },
          { scenario: 'A member kept trading a pair in a session where it historically lost', outcome: 'The AVOID chip made the pattern obvious; the engine now needs 85%+ there', lesson: 'Show members their own data — it changes behaviour faster than advice', type: 'success' }
        ],
        tips: [
          'Demo the Goal Pacing tab on camera: the session chips are a clear visual of "when my pairs pay"',
          'Remind members: results depend on market conditions; the agent improves selection, it does not guarantee the goal'
        ],
        quiz: {
          question: 'How does the Goal Pace Agent help a member catch up on a weekly goal?',
          options: [
            'By doubling lot size when behind',
            'By choosing better pair/session windows while keeping risk and consistency rules fixed',
            'By turning off the daily loss limit',
            'By trading every pair in every session'
          ],
          correct: 1
        }
      }
    ]
  },
  {
    id: 'full-platform-overview',
    title: 'Full Platform Features & Tokenomics',
    description: 'Every tool in the VEDD ecosystem — trading, business, AI, community, and token rewards',
    duration: '35 min',
    icon: Sparkles,
    image: socialMediaImg,
    lessons: [
      {
        id: 'fpo-1',
        title: 'AI Trading Suite — Complete Feature Catalog',
        content: [
          'Chart Analysis: Upload any chart → instant AI pattern recognition, entry/exit points, SL/TP, and confidence score',
          'Multi-Timeframe Analysis: Analyze a pair across M15, H1, H4, and D1 — AI synthesizes the consensus direction',
          'VEDD SS AI Brain Engine: Dual-agent consensus (quant + AI) with 72%+ confidence floor before any signal issues',
          'Expert Advisor Generator: One-click production code for MT5, TradingView (Pine Script), TradeLocker, and NinjaTrader 8',
          'EA Marketplace: Publish strategies and earn passive VEDD token income when others subscribe',
          'ABBA AI Assistant: Conversational AI for trading plans, strategy development, and journal coaching',
          'Live Trading Engine: Automated forex execution with Trailing Stop AI across 9 dynamic methods',
          'Futures AI Live Feed: 2-minute scanner across NQ, ES, YM, GC, CL with prop-firm circuit breakers',
          'Copy Trading: Mirror MT5 positions to TradeLocker with lot multipliers — trade once, replicate everywhere',
          'ORB Breakout Strategy: AI-confirmed Opening Range Breakout signals at London, New York, and Tokyo opens',
          'Solana Token Scanner + Sol Engine: Real-time Solana launch detection with paper and live auto-trading',
          'Polymarket Prediction Engine: Algorithmic BTC/ETH prediction market trading on CFTC-regulated Kalshi exchange',
          'What-If Scenario Modeling: Test price targets, stop distances, and market conditions before risking capital',
          'Market Mood & Sentiment: Aggregated market bias from news, social, and technical sources',
        ],
        tips: [
          'Lead with 2–3 features that match your prospect\'s trading style — don\'t list all 135+ at once',
          'Futures traders love the NQ/ES live feed + NinjaTrader 8 generator — most competitors don\'t touch futures at all',
          'Show the EA generator output live: upload a chart screenshot → watch professional MQ5 code generate in seconds',
        ],
        keyPoints: [
          { text: '135+ features spanning trading, AI, community, and business tools', icon: TrendingUp },
          { text: 'Platform supports MT5, TradingView, TradeLocker, Tradovate, NinjaTrader 8', icon: Monitor },
          { text: 'Free plan includes 3 full AI analyses — a genuine demo, not a crippled trial', icon: Star },
        ],
        quiz: {
          question: 'Which VEDD feature scans NQ, ES, YM, GC, and CL every 2 minutes and posts live BUY/SELL signals?',
          options: [
            'ABBA AI Assistant',
            'Futures AI Live Feed',
            'ORB Breakout Strategy',
            'EA Marketplace',
          ],
          correct: 1,
        },
      },
      {
        id: 'fpo-2',
        title: 'Business Builder, Credit & Grants Hub',
        content: [
          'Business Builder (Biz Builder): Enter a business idea → AI generates name options, entity recommendation (LLC/S-Corp/C-Corp), formation provider links, banking partners, and a 90-day credit task plan',
          'Business Credit Builder: 6-phase guided program — EIN, business banking, net-30 accounts, revolving credit lines, SBA pre-qualification, and investor readiness',
          'Funding Matches: AI matches your business profile to SBA loans, CDFI grants, and investor leads',
          'Grants Hub: Browse and apply for 7+ grant programs — SBA, NSF, Department of Labor, CDFI Fund, EDA, JPMorgan Chase for Business, Google.org — with AI-generated proposal drafts',
          'Account Growth Plan: 6-phase trading account scaling system from micro ($250) to institutional ($100K+)',
          'Micro Account Growth: Specialized rules for sub-$1K accounts — position sizing, compounding, and drawdown management',
          'Community Impact Dashboard: Track how platform activity contributes to financial education and inclusion metrics',
        ],
        tips: [
          'Business Builder is a huge differentiator — most trading platforms never touch business formation at all',
          'Entrepreneurs can literally launch their trading business using VEDD itself — from name to EIN to business credit',
          'Grants Hub resonates with faith-based communities and underserved founders — emphasize JPMorgan and Google.org grants',
        ],
        keyPoints: [
          { text: 'Biz Builder: idea → entity → banking → credit → funding in a single 6-step wizard', icon: Target },
          { text: 'Grants Hub covers $100K+ in grant opportunities with AI-written proposals ready to submit', icon: Coins },
          { text: 'Credit Builder walks users from EIN registration to investor-ready financials in 6 phases', icon: Award },
        ],
        quiz: {
          question: 'What does the VEDD Business Builder produce when you enter a business idea?',
          options: [
            'A stock portfolio recommendation',
            'AI-generated business names, entity recommendations, formation links, and a 90-day credit plan',
            'An MT5 Expert Advisor file',
            'A Solana token launch',
          ],
          correct: 1,
        },
      },
      {
        id: 'fpo-3',
        title: 'Gamification, XP Tiers & VEDD Token Rewards',
        content: [
          'XP Tier System: Every user earns XP through platform activity — tiers progress YG → Rising → Pro → Elite → OG with increasing perks at each level',
          'Achievements: Unlock badges for completing analyses, maintaining streaks, hitting win-rate milestones, and contributing to the community',
          'Daily Streaks: Log in and complete at least one action each day — longer streaks earn streak-bonus multipliers on all VEDD token earnings',
          'Leaderboards: Compete by trade grade and win rate — Popular Traders board rewards top performers with bonus VEDD tokens each month',
          'Community Challenges: Weekly and monthly platform-wide challenges with VEDD token prize pools for top finishers',
          'Market Trend Game: Daily gamified market prediction — guess the next candle direction and earn XP when correct',
          'VEDD Token Earning: Earn through analysis activity, ambassador referrals, wear-to-earn clothing, EA marketplace sales, devotional streaks, and challenge wins',
          'NFC Wear-to-Earn: Buy official VEDD clothing → tap the NFC chip on your phone → earn VEDD tokens daily as a passive reward',
          'Referral Credits: Each successful referral earns ambassador credits (1 credit = $0.01) redeemable for free subscription months',
          'Ambassador Certification NFT: Complete all training modules → claim a digital certificate and mint a Solana NFT as on-chain proof',
        ],
        tips: [
          'Gamification turns daily trading work into a progress game — great for accountability groups and coaching clients',
          'Wear-to-earn is a viral mechanic — every VEDD shirt worn in public is a walking ad AND rewards the wearer',
          'Show prospects their potential monthly VEDD earnings from referrals using the earnings calculator on this page',
        ],
        keyPoints: [
          { text: 'YG → Rising → Pro → Elite → OG — tier tracked by XP earned through all platform actions', icon: TrendingUp },
          { text: '2,000 earned VEDD = 1 free subscription month at fixed platform rate', icon: Coins },
          { text: 'NFC wear-to-earn: official VEDD clothing pays you daily just for wearing it', icon: Award },
        ],
        quiz: {
          question: 'How many VEDD tokens must a user earn through platform activity to redeem 1 free subscription month?',
          options: [
            '500 tokens',
            '1,000 tokens',
            '2,000 tokens',
            '5,000 tokens',
          ],
          correct: 2,
        },
      },
      {
        id: 'fpo-4',
        title: 'VEDD Token Pools, Wallets & Economics',
        content: [
          'Token Allocation Breakdown: 30% Community Rewards Pool • 20% Development • 20% Liquidity Pool • 15% Team • 10% Marketing • 5% Reserve',
          'Community Rewards Pool (30%) — ACTIVE NOW: Funded at launch and actively distributing tokens for ambassador activity, referrals, EA sales, devotional streaks, and challenge completions',
          'Liquidity Pool (20%): Provides DEX liquidity on Raydium — allows anyone to buy/sell VEDD tokens on the open market at live prices',
          'Two Token Systems: (1) Earned VEDD — platform reward tokens at fixed rate 2,000 = $20 subscription credit; (2) Market VEDD — purchased on DEX, grows in value as the platform and community scales',
          'Token Tiers: Holder (1,000+) → Silver (10,000+, 10% fee discount) → Gold (50,000+, 25% discount + early features) → Diamond (100,000+, 50% discount + private channels + direct team access)',
          'Solana Wallet Integration: Connect Phantom or Solflare to verify holdings and auto-unlock gated subscription tiers without paying USD',
          'NFT Ambassador Certification: Completing training mints a unique Solana NFT — verifiable on-chain proof of certification',
          'Governance: VEDD token holders vote on platform proposals — token balance = voting weight in ecosystem decisions',
          'Staking: Stake VEDD tokens to earn yield and boost earning multipliers across all platform activities',
          'Price Roadmap: Month 1–3 bonding curve → Month 4 Raydium pool opens → Month 6 Jupiter aggregator listing → Month 9–12 CEX listings begin',
        ],
        tips: [
          'Always clarify the two-token distinction: earned VEDD (activity rewards at fixed rate) vs market VEDD (investment growing with the platform)',
          'The Community Rewards Pool is already funded and live — emphasize this is real distribution happening now, not a future promise',
          'Diamond holders (100K VEDD) get 50% fee discounts — at scale, the tokens pay for themselves through reduced subscription costs',
        ],
        keyPoints: [
          { text: '30% Community Rewards Pool — funded at launch, actively distributing to ambassadors and active users right now', icon: Coins },
          { text: 'Two parallel economies: earned tokens (fixed platform rate) + market tokens (DEX price appreciation)', icon: TrendingUp },
          { text: 'Diamond tier (100K+ VEDD): 50% fee discount, private channels, direct team access', icon: Award },
        ],
        quiz: {
          question: 'What percentage of the total VEDD supply is allocated to the Community Rewards Pool?',
          options: [
            '5%',
            '15%',
            '20%',
            '30%',
          ],
          correct: 3,
        },
      },
      {
        id: 'fpo-5',
        title: 'Subscription Plans — What Each Tier Unlocks',
        content: [
          'Free Plan: 3 chart analyses/month, AI pattern recognition, entry/exit signals, community access, achievements & XP, VEDD token earning, ambassador training, referral hub, devotional streaks — a full demo, not a teaser',
          'Starter ($49.95/mo): Free + ABBA AI Assistant, 50 analyses, multi-timeframe, full EA Generator (MT5/TV/TL/NT8), Futures EA Generator, webhooks, SS AI Brain Engine, what-if modeling, 25 social shares',
          'Premium ($149.99/mo): Starter + Live Trading Engine, Trailing Stop AI (9 methods), Copy Trading, ORB Breakout, Futures AI Live Feed, Solana Scanner + Auto-Trade, Polymarket Engine, Business Credit Builder, Business Builder, Grants Hub, Community Impact Dashboard, unlimited analyses',
          'Yearly ($999.99/yr): Premium + Innovation Lab, early beta access, all future updates, priority support, NFC wear-to-earn rewards, transferable membership — saves $800 vs monthly Premium over 12 months',
          'Pay with VEDD Tokens: Hold sufficient VEDD tokens in a connected Solana wallet to auto-unlock subscription tiers — zero USD payment',
          'Pay with Ambassador Credits: Referral credits (1 = $0.01) — Starter costs 4,995 credits, Premium costs 14,999 credits — refer enough traders and your sub is free',
          'Bring Your Own AI Key (BYOK): Connect OpenAI, Anthropic, or Groq keys to power AI features at your own cost — unlocks Economy Mode for reduced spend',
        ],
        tips: [
          'Position Starter as the "serious trader" entry — the EA generator alone is worth $50/month to most active traders',
          'Premium is your conversion target — 19+ exclusive features and the Business Builder make it an easy upsell for growth-minded users',
          'Remind VEDD token holders they may already have free access based on wallet balance — this creates urgency to accumulate tokens',
        ],
        keyPoints: [
          { text: 'Free plan is a real, useful product — 3 full AI analyses is enough to demonstrate value before asking for money', icon: Star },
          { text: 'Premium unlocks 19+ exclusive features including Business Builder, Biz Credit, Grants Hub, and Copy Trading', icon: Sparkles },
          { text: 'Three ways to pay: USD (Stripe/Beacons), VEDD tokens (wallet-gated), or ambassador credits (referrals)', icon: Coins },
        ],
        quiz: {
          question: 'Which subscription plan includes the Business Builder, Grants Hub, and Business Credit Builder?',
          options: [
            'Free',
            'Starter',
            'Premium',
            'Yearly only',
          ],
          correct: 2,
        },
      },
    ],
  },
  {
    id: 'presentation-hub',
    title: 'Presentation Hub & Live Pitching',
    description: 'Pitch VEDD with ready-made decks, guided setup walkthroughs, mobile Present mode, and screen recording',
    duration: '20 min',
    icon: Megaphone,
    image: liveStreamImg,
    lessons: [
      {
        id: 'present-1',
        title: 'The Presentation Hub (/ambassador/present)',
        content: [
          'The Presentation Hub is your one-stop pitching toolkit — open it at /ambassador/present from your ambassador dashboard',
          'Ready-to-present pitch decks: professionally built slide decks that walk a prospect through what VEDD is and why it matters — no design work required',
          'Setup Walkthrough decks: step-by-step decks that deep-link straight into the app, so you can demo real setup flows (connect a broker, start the engine) instead of just talking about them',
          'Present mode: tap Present for a fullscreen, distraction-free view — perfect for handing your phone to someone or screen-sharing on a call',
          'Screen recording: record your walkthrough directly so you can turn a single live demo into reusable short-form content',
        ],
        tips: [
          'Run a Setup Walkthrough deck live on your own account — prospects trust a real demo far more than slides alone',
          'Use Present mode on your phone at meetups and in person — fullscreen looks clean and keeps you focused on the story',
          'Record one solid walkthrough, then clip it into Reels and a YouTube tutorial — one session, a week of content',
        ],
        keyPoints: [
          { title: 'Ready-Made Decks', description: 'Grab a polished pitch deck and present it as-is — zero prep, always on-brand.', icon: Monitor },
          { title: 'Deep-Linked Walkthroughs', description: 'Setup Walkthrough decks jump straight into the live app so you demo real flows, not screenshots.', icon: ArrowRight },
          { title: 'Present + Record', description: 'Fullscreen Present mode for live pitching, plus built-in screen recording to reuse the demo as content.', icon: Video },
        ],
        realWorldExamples: [
          { scenario: 'An ambassador cold-pitched VEDD from memory and lost the room', outcome: 'Switched to a ready-made deck in Present mode and closed two signups the next session', lesson: 'A structured deck keeps the pitch tight — you never fumble the story', type: 'success' },
          { scenario: 'A prospect asked "but how do I actually set it up?"', outcome: 'The ambassador ran a Setup Walkthrough deck that deep-linked into the connect flow and set it up live', lesson: 'Showing the real setup removes the biggest objection — "it looks complicated"', type: 'insight' },
        ],
        quiz: {
          question: 'What makes the Setup Walkthrough decks different from standard pitch decks?',
          options: [
            'They are longer',
            'They deep-link straight into the live app to demo real setup flows',
            'They can only be viewed on desktop',
            'They contain no text',
          ],
          correct: 1,
        },
      },
      {
        id: 'present-2',
        title: 'New Engines & Features to Pitch',
        content: [
          'DXtrade (Velotrade): a second FX broker for the SS AI Engine — connect, live auto-trade routing, and per-trade risk sized as a % of the account. Great for traders whose prop firm or broker uses DXtrade instead of MT5/TradeLocker',
          'Options AI Engine: now trades defined-risk credit spreads (bull-put / bear-call) instead of naked long options, with a graduated confidence score gating entries — pitch it as "capped risk, known before you enter"',
          'Crypto AI Engine: a self-learning crypto engine with full parity to the FX & Futures engines — on-chain DeFi token swaps (spot, long-only) from a self-custody hot wallet plus CeFi wallet connections (Coinbase, Kraken, Gemini, and Crypto.com perps long & short)',
          'Engine Risk Guardrails: concentration caps, per-symbol cooldowns, a correlated-basket cap, and an unrealized-drawdown halt run on every engine — the safety story that separates VEDD from reckless bots',
          'A brain for every engine: FX, Options, Futures, and Crypto each have their own self-learning brain, and any of them can be bought or sold in the Brain Marketplace',
          'FX Paper Trading mode: simulate signals with zero risk — trades auto-close on SL/TP and train the FX brain — the perfect risk-free on-ramp for a nervous prospect',
        ],
        tips: [
          'Lead with the guardrails when someone fears "AI blowing my account" — concentration caps, cooldowns and the drawdown halt are your trust-builders',
          'For prop-firm traders, DXtrade support + per-trade % risk sizing is a direct answer to "will it work with my broker and rules?"',
          'Point beginners to FX Paper Trading first — no money at risk, and it still trains their brain',
        ],
        keyPoints: [
          { title: 'DXtrade / Velotrade', description: 'Second FX broker for the SS AI Engine with live routing and %-of-account risk sizing.', icon: TrendingUp },
          { title: 'Defined-Risk Options', description: 'Credit spreads with capped, known-in-advance loss — not naked long options.', icon: Shield },
          { title: 'Guardrails on Every Engine', description: 'Concentration cap, cooldown, correlated-basket cap, and unrealized-drawdown halt built in.', icon: Cpu },
        ],
        quiz: {
          question: 'How does the Options AI Engine now limit risk on each trade?',
          options: [
            'It buys naked long calls and puts',
            'It trades defined-risk credit spreads with loss capped up front',
            'It never uses a stop loss',
            'It only trades on paper',
          ],
          correct: 1,
        },
      },
      {
        id: 'present-3',
        title: 'Profit-Split & Content Studio',
        content: [
          'Ambassador Profit-Split Program: instead of a subscription, VEDD takes 30% of a user\'s prop-firm net profit and the trader keeps 70% — enrolled users get full AI access via the cost-cap unlock',
          'Profit-Split is a powerful close for funded traders who resist a monthly fee: "pay nothing up front, only share when you\'re net profitable"',
          'A ledger tracks each user\'s profit and the 30% share; collection is handled manually',
          'Content Studio: generate AI trading videos and reels — text-to-video or image-to-video, in Fast or High quality — so ambassadors can produce short-form content without a camera crew',
          'Use Content Studio to spin up demo clips, hooks, and reels; use the Presentation Hub to record real walkthroughs — together they keep your content pipeline full',
        ],
        tips: [
          'Offer Profit-Split to prospects who say "I can\'t justify a subscription yet" — it flips the objection into an easy yes',
          'Batch-generate reels in Content Studio at Fast quality, then re-render your best one at High before posting',
        ],
        keyPoints: [
          { title: 'No-Subscription On-Ramp', description: 'Profit-Split: VEDD takes 30% of prop-firm net profit, trader keeps 70%, full access unlocked.', icon: DollarSign },
          { title: 'AI Content Engine', description: 'Content Studio generates trading videos and reels — text- or image-to-video, Fast or High.', icon: Video },
          { title: 'Full Content Pipeline', description: 'Content Studio clips + recorded Presentation Hub walkthroughs keep you posting consistently.', icon: Sparkles },
        ],
        quiz: {
          question: 'Under the Ambassador Profit-Split Program, what does VEDD take instead of a subscription?',
          options: [
            'A flat $99 setup fee',
            '30% of the user\'s prop-firm net profit',
            '100% of the first month\'s profit',
            'Nothing — it is fully free',
          ],
          correct: 1,
        },
      },
    ],
  },
  {
    id: 'self-learning-engine',
    title: 'Selling the Self-Learning Engine',
    description: 'How to explain VEDD\'s newest edge: engines that practice in shadow mode, prove their lessons with hard numbers, and let users turn those lessons into real guards and trail rules.',
    duration: '15 min',
    icon: Brain,
    lessons: [
      {
        id: 'what-shipped',
        title: 'What Shipped: Engines That Keep Receipts',
        content: [
          'Every VEDD engine now shows its work on the Weekly Strategy page. The guard scoreboard records every time a protection acted — a stop kept tight, a size capped, a trade refused — and the skipped-trades feed names the reason for every pass.',
          'Blocked trades are not memory-holed: when a guard refuses a trade with a full plan, the system scores that plan against real prices later. Those would-be results tell the user whether each guard is earning its keep or costing them wins.',
          'Practice results become lessons, and proven lessons become rules. An FX pattern that lost across 50+ practice trades (avg R at or below \u22120.2, 40% wins or less, no winning week in 30 days) can be promoted — by the user\'s own tap — into a real guard that refuses matching live trades.',
          'The Trail study does the same for exits: it measures how much of each trade\'s peak gain was given back, per pair and per strategy, and proven patterns become trail guards — a tighter trail for pairs that round-trip, or a locked-in profile for pairs where trailing works.',
          'A watchdog checks every engine every 30 minutes, and a settings-vs-standard panel shows exactly what a user changed from the built-in defaults. Nothing about the learning is hidden or hand-waved.',
        ],
        tips: [
          'Your strongest demo is your own Weekly Strategy page: open the guard panels and let the receipts talk',
          'Learn the phrase "would-be results" — it is the feature nobody else shows',
        ],
        keyPoints: [
          { title: 'Guard Scoreboard', description: 'Every protection that acted, counted and listed — the engine keeps receipts for its own decisions.', icon: ShieldCheck },
          { title: 'Would-Be Results', description: 'Blocked trades are scored against real prices later, so users can prove whether a guard helps or hurts.', icon: Target },
          { title: 'Lessons \u2192 Guards', description: 'Proven practice patterns (50+ trades, hard statistical bar) become real entry guards and trail guards — only by the user\'s tap.', icon: Brain },
          { title: 'Fitted Trails', description: 'The Trail study fits exit rules per pair and per strategy from measured giveback, not one-size-fits-all.', icon: TrendingUp },
        ],
        guideLink: { text: 'Read the full guide: How Your Engines Learn', section: 'engine-learning' },
      },
      {
        id: 'explain-in-30-seconds',
        title: 'Explain It in 30 Seconds',
        content: [
          'Say it like this: "Most trading bots just trade. VEDD practices first — every signal is rehearsed against real prices in shadow mode. When a pattern proves itself a loser across fifty or more practice trades, you can promote it into a guard that blocks it live. And when a guard blocks a trade, VEDD still scores what that trade would have done, so you can see whether the guard deserved to fire."',
          'Then the trail version: "It also studies your exits. If a pair keeps giving back its gains, you tighten its trail. If trailing is printing for a pair, you lock that profile in. The exits get fitted to the pair, not guessed."',
          'Close with the watchdog: "And the app watches itself — every 30 minutes it checks each engine is alive, counting FX silence in market hours only, so you are never guessing whether it is running."',
        ],
        tips: [
          'Never promise profits or win rates — sell the process: practice, proof, promotion, receipts',
          'If a prospect asks "does it work?", show panels and would-be results, not adjectives',
          'Guards reduce repeated mistakes; they do not remove risk. Saying so plainly builds trust',
        ],
        realWorldExamples: [
          {
            scenario: 'A prospect says: "Every AI trader claims it learns. What is different here?"',
            outcome: 'You open your own Weekly Strategy page and show the guard scoreboard plus a blocked trade with its would-be result — evidence on screen, not a pitch.',
            lesson: 'Proof beats adjectives. The product demonstrates its learning; your job is to point at it.',
            type: 'insight',
          },
        ],
      },
      {
        id: 'trail-story',
        title: 'The Trail Story: Fitting the Exit to the Pair',
        content: [
          'Entries get the glory, but exits decide the account. Two traders can take the same entry and finish in different postcodes purely on how the exit was managed.',
          'VEDD\'s Trail study measures giveback — peak gain handed back before the close — for every strategy and pair. Crypto is measured in R on live trades; Sol in percent on paper and shadow trades.',
          'With 10 or more closed trades, a pattern can become a trail guard: Tighten for groups that round-trip their gains, Lock profile for groups where the current trail is provably right. Exits only — guards never touch entries or sizing.',
          'That is a story a prospect can repeat to a friend in one sentence: "VEDD fits the exit to the pair using its own trade history." Repeatable stories are what grow your downline.',
        ],
        tips: [
          'Use the one-sentence version in posts and DMs; save the full mechanics for people who ask',
          'Point prospects to the guide section "How Your Engines Learn" for the self-serve deep dive',
        ],
        quiz: {
          question: 'What must a losing FX pattern prove before a user can promote it into a real guard?',
          options: [
            'It lost three trades in a row',
            '50+ practice trades, average R at or below \u22120.2, win rate 40% or less, and no winning week in the last 30 days',
            'One very large loss',
            'Nothing — lessons become guards automatically',
          ],
          correct: 1,
        },
      },
    ],
  },
  {
    id: 'strategy-studio-shadow',
    title: 'Selling the Strategy Studio & Shadow Mode',
    description: 'How to pitch the build-your-own loop: traders design their own strategy in the Strategy Studio, backtest it, prove it in Shadow (virtual) mode on live prices, then trade it live or sell it in the Brain Marketplace.',
    duration: '15 min',
    icon: Wrench,
    lessons: [
      {
        id: 'the-loop',
        title: 'The Loop: Build It, Backtest It, Prove It, Trade It or Sell It',
        content: [
          'Plenty of traders have their own idea — a breakout they swear by, a session they love, an indicator combo they trust. Until now their options were: learn to code, pay someone to code it, or risk real money finding out if it works. The Strategy Studio removes all three barriers.',
          'In the Strategy Studio builder, a trader assembles a strategy from advanced blocks — volume profile, ICT concepts, opening range breakout (ORB), VWAP, ADX, CCI, Ichimoku, Supertrend, Donchian channels — plus higher-timeframe and session filters and breakeven exit rules. Thirteen presets give them a running start, and no code is ever written.',
          'Step two is the backtest: the strategy replays over historical prices so the trader sees the trades it would have taken, the win rate, and the drawdown — before a single dollar is at risk. A backtest is a filter, not a promise: it earns the strategy a live-price test, nothing more.',
          'Step three is Shadow mode. The strategy deploys virtually — it trades live prices with virtual money and builds a real record of its decisions. No broker orders, no real money, no way to fool yourself with two lucky trades: the record is trade count, win rate, average R, and week-by-week consistency.',
          'Then the trader chooses. Deploy the proven strategy live on their own broker account — or list it in the Brain Marketplace, where shadow-proven strategies carry the "Proven in shadow" label. Sellers set a one-time price or a monthly subscription, and buyers deploy the strategy exactly the same way: Shadow first, or live on their own account.',
        ],
        tips: [
          'Memorize the one-liner: "Build it \u2192 Backtest it \u2192 Prove it in Shadow \u2192 Trade it or sell it"',
          'The strongest prospects for this pitch are traders who already have a system or an idea they cannot test — ask "what would you build if testing it cost you nothing?"',
        ],
        keyPoints: [
          { title: 'Strategy Studio Builder', description: 'Build a custom strategy from advanced blocks — volume profile, ICT, ORB, VWAP, Ichimoku and more — with 13 presets and zero code.', icon: Wrench },
          { title: 'Backtest First', description: 'Replay the idea over history and read the trades, win rate, and drawdown before any money is involved.', icon: BarChart2 },
          { title: 'Shadow Proof', description: 'Deploy virtually on live prices with virtual money and build a real record — the honest way to prove a strategy.', icon: ShieldCheck },
          { title: 'Trade It or Sell It', description: 'Go live on your own broker account, or list it in the Brain Marketplace ("Proven in shadow") at a one-time or monthly subscription price.', icon: DollarSign },
        ],
        guideLink: { text: 'Read the full guide: Strategy Studio & Shadow Mode', section: 'strategy-studio-shadow' },
      },
      {
        id: 'explain-studio-shadow-30',
        title: 'Explain It in 30 Seconds',
        content: [
          'Say it like this: "Got a strategy idea of your own? In VEDD\'s Strategy Studio you build it yourself — volume profile, ICT, ORB, VWAP, the serious blocks, no code. Backtest it on history. Then deploy it to Shadow mode: it trades live prices with virtual money and builds a real record. If the record holds up, trade it live on your own broker — or sell it in the Marketplace to traders who deploy it the same way."',
          'Worked example — walk a prospect through it: "Say your thing is the New York opening range. You\'d build that in the Studio with the ORB block and a session filter, backtest it over the last few months, then let it run in Shadow for a few weeks. You\'re not asking whether I believe in your idea — you\'re looking at its record. If it proves itself, that record is exactly what a Marketplace buyer wants to see."',
          'Close on the honesty: "Shadow is virtual money on live prices. I\'ll never call it earnings — it\'s proof of how the strategy behaves. That\'s worth more than a screenshot of somebody\'s best week."',
        ],
        tips: [
          'Never describe shadow results as earnings or live results — always "virtual trades on live prices"',
          'Never promise a strategy will profit, in Shadow or live. Sell the testing path, not an outcome',
          'If a prospect only wants signals, that is fine — the Studio pitch is for builders. Do not force it',
        ],
        realWorldExamples: [
          {
            scenario: 'A prospect says: "I already have my own strategy — I don\'t need another signal service."',
            outcome: 'You agree with him, then show the loop: build his exact idea in the Strategy Studio, backtest it, and let Shadow mode produce the record. The pitch lands because you stopped selling signals and started offering proof for HIS system.',
            lesson: 'For system traders, the product is the test-before-live path — Studio, backtest, Shadow — not VEDD\'s strategies.',
            type: 'insight',
          },
          {
            scenario: 'A prospect asks: "So the Shadow numbers — is that real money people made?"',
            outcome: 'You answer plainly: "No — Shadow is virtual money trading live prices. It is a real record of the strategy\'s decisions, and that honesty is the point: nobody has to risk a dollar to find out whether an idea holds together."',
            lesson: 'Correcting the record yourself, before they catch it, is what makes the rest of your pitch believable.',
            type: 'warning',
          },
        ],
      },
      {
        id: 'studio-shadow-objections',
        title: 'Objections & the Honest Frame',
        content: [
          '"Why not just trade it live and see?" — Because live money is the most expensive backtest there is. Shadow gives the same live prices and the same record-keeping with virtual money; the only thing removed is the tuition traders pay the market for untested ideas.',
          '"Can I actually sell a strategy I built?" — Yes. Once a strategy builds a proven shadow record (30+ trades, average at least +0.2R, win rate at least 40%, no losing week in the last two), it can be listed in the Brain Marketplace with the "Proven in shadow" label, at a one-time price or a monthly subscription the seller sets.',
          '"Is this the AI building strategies for me?" — No, and do not pitch it that way. The Strategy Studio builder is the trader\'s own hands on the blocks. What VEDD\'s AI does elsewhere in the app is separate — keep the Studio pitch about the trader\'s own idea and their own proof.',
          'The frame that keeps you compliant and credible: you are selling a workshop and a proving ground, not a result. Traders who hear "test it before you risk money" trust you more, stay longer, and bring you other builders.',
        ],
        tips: [
          'Use the prospect\'s own strategy idea in the walkthrough — generic feature lists do not close builders',
          'Point prospects to the User Guide section "Strategy Studio & Shadow Mode" for the self-serve walkthrough',
        ],
        quiz: {
          question: 'How must Shadow mode results always be described to a prospect?',
          options: [
            'As earnings the strategy has already made',
            'As virtual (paper) trades on live prices — a real record of the strategy\'s decisions, not live earnings',
            'As a preview of guaranteed live performance',
            'As demo results that do not count for anything',
          ],
          correct: 1,
        },
      },
    ],
  }
];

function AmbassadorEarningsCalculator() {
  const [referrals, setReferrals] = useState(10);
  const starterPct = 0.6; // assume 60% sign up Starter, 40% Premium
  const premiumPct = 0.4;
  const starterPrice = 49.95;
  const premiumPrice = 149.99;

  const tier = referrals >= 100 ? 'Platinum' : referrals >= 60 ? 'Gold' : referrals >= 30 ? 'Silver' : referrals >= 10 ? 'Bronze' : 'None';
  const commissionRate = tier === 'Platinum' ? 0.15 : tier === 'Gold' ? 0.10 : tier === 'Silver' ? 0.05 : 0;
  const monthlyEarnings = Math.round(
    (referrals * starterPct * starterPrice * commissionRate) +
    (referrals * premiumPct * premiumPrice * commissionRate)
  );
  const credits = referrals * 500; // 500 credits per referral — 30 referrals = 15,000 = Pro monthly

  return (
    <div className="rounded-xl bg-gray-800/50 border border-gray-700 p-5">
      <p className="font-semibold text-white mb-4 text-sm flex items-center gap-2">
        <span>📊</span> Earnings Calculator
      </p>
      <div className="mb-4">
        <label className="text-xs text-gray-400 block mb-2">Referrals per month: <span className="text-white font-bold">{referrals}</span></label>
        <input
          type="range" min={1} max={150} value={referrals}
          onChange={e => setReferrals(Number(e.target.value))}
          className="w-full accent-amber-500"
        />
        <div className="flex justify-between text-xs text-gray-500 mt-1"><span>1</span><span>150</span></div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-center">
        <div className="bg-gray-700/50 rounded-lg p-3">
          <p className="text-lg font-bold text-amber-400">{tier}</p>
          <p className="text-xs text-gray-400">Your Tier</p>
        </div>
        <div className="bg-gray-700/50 rounded-lg p-3">
          <p className="text-lg font-bold text-green-400">${monthlyEarnings.toLocaleString()}</p>
          <p className="text-xs text-gray-400">Est. Monthly</p>
        </div>
        <div className="bg-gray-700/50 rounded-lg p-3">
          <p className="text-lg font-bold text-blue-400">{credits.toLocaleString()}</p>
          <p className="text-xs text-gray-400">Credits Earned</p>
        </div>
      </div>
      {tier === 'None' && <p className="text-xs text-gray-500 mt-3 text-center">Reach 10 referrals to unlock Bronze tier — 5,000 credits covers your Starter plan</p>}
      {tier !== 'None' && <p className="text-xs text-gray-400 mt-3 text-center">Estimate based on {Math.round(commissionRate*100)}% commission on mixed Starter/Premium subscriptions</p>}
    </div>
  );
}

export default function AmbassadorTrainingPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [activeModule, setActiveModule] = useState<string>(trainingModules[0].id);
  const [completedLessons, setCompletedLessons] = useState<Set<string>>(new Set());
  const [expandedLesson, setExpandedLesson] = useState<string | null>(null);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [showCertificate, setShowCertificate] = useState(false);
  const [walletAddress, setWalletAddress] = useState('');
  const [showNFTSection, setShowNFTSection] = useState(false);
  const [socialTab, setSocialTab] = useState<'twitter' | 'instagram' | 'youtube' | 'linkedin'>('twitter');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text).then(() => {
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    });
  };

  // Handle URL parameters for deep linking from training calendar
  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const moduleParam = urlParams.get('module');
    if (moduleParam) {
      const moduleExists = trainingModules.find(m => m.id === moduleParam);
      if (moduleExists) {
        setActiveModule(moduleParam);
      }
    }
    // Share deep link (/lesson/ambassador/:lessonId lands here):
    // open the lesson's module and expand it so Listen is one tap away.
    const lessonParam = urlParams.get('lesson');
    if (lessonParam) {
      const owner = trainingModules.find(m => m.lessons.some(l => l.id === lessonParam));
      if (owner) {
        setActiveModule(owner.id);
        setExpandedLesson(lessonParam);
      }
    }
  }, []);

  const totalLessons = trainingModules.reduce((acc, m) => acc + m.lessons.length, 0);
  const progress = (completedLessons.size / totalLessons) * 100;
  const isComplete = completedLessons.size === totalLessons;

  // Fetch training progress
  const { data: trainingProgress, refetch: refetchProgress } = useQuery<AmbassadorTrainingProgress | null>({
    queryKey: ['/api/ambassador/training/progress'],
    enabled: !!user,
  });

  // Initialize local state from saved progress
  useEffect(() => {
    if (trainingProgress) {
      const completedLessonsArr = trainingProgress.completedLessons as string[] | undefined;
      if (completedLessonsArr && completedLessonsArr.length > 0) {
        setCompletedLessons(new Set(completedLessonsArr));
      }
      if (trainingProgress.quizScores) {
        setQuizAnswers(trainingProgress.quizScores as Record<string, number>);
      }
    }
  }, [trainingProgress]);

  // Fetch certification data
  const { data: certification, refetch: refetchCertification } = useQuery<AmbassadorCertification | null>({
    queryKey: ['/api/ambassador/certification'],
    enabled: !!user,
  });

  // Fetch 44-Day Content Flow stats and lessons
  const { data: contentFlowStats } = useQuery<{
    currentDay: number;
    completedDays: number;
    totalTokensEarned: number;
    currentStreak: number;
  }>({
    queryKey: ['/api/ambassador/content-flow/stats'],
    enabled: !!user,
  });

  const { data: contentFlowLessons } = useQuery<Array<{
    dayNumber: number;
    title: string;
    tradingTopic: string;
    scriptureReference: string;
    tokenReward: number;
    weekNumber: number;
  }>>({
    queryKey: ['/api/ambassador/content-flow/lessons'],
    enabled: !!user,
  });

  // Get today's lesson from the content flow
  const todaysLesson = contentFlowLessons?.find(
    lesson => lesson.dayNumber === (contentFlowStats?.currentDay || 1)
  );

  // Save progress mutation
  const saveProgressMutation = useMutation({
    mutationFn: async (data: { completedLessons: string[]; quizScores: Record<string, number> }) => {
      const res = await apiRequest('POST', '/api/ambassador/training/progress', data);
      return res.json();
    },
    onSuccess: () => {
      refetchProgress();
    },
    onError: (err: Error) => {
      toast({
        title: 'Error saving progress',
        description: err.message,
        variant: 'destructive'
      });
    }
  });

  // Issue certification mutation
  const issueCertificationMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest('POST', '/api/ambassador/certification/issue');
      return res.json();
    },
    onSuccess: () => {
      refetchCertification();
      toast({
        title: 'Certification Issued!',
        description: 'You are now a certified AI Trading Vault Ambassador!'
      });
    },
    onError: (err: Error) => {
      toast({
        title: 'Error',
        description: err.message,
        variant: 'destructive'
      });
    }
  });

  // Connect wallet mutation
  const connectWalletMutation = useMutation({
    mutationFn: async (address: string) => {
      const res = await apiRequest('POST', '/api/ambassador/certification/connect-wallet', { walletAddress: address });
      return res.json();
    },
    onSuccess: () => {
      refetchCertification();
      toast({
        title: 'Wallet Connected!',
        description: 'Your Solana wallet has been linked to your certification.'
      });
    },
    onError: (err: Error) => {
      toast({
        title: 'Error',
        description: err.message,
        variant: 'destructive'
      });
    }
  });

  // Claim tokens mutation
  const claimTokensMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest('POST', '/api/ambassador/certification/claim-tokens');
      return res.json();
    },
    onSuccess: (data) => {
      refetchCertification();
      toast({
        title: 'Tokens Claimed!',
        description: data.message
      });
    },
    onError: (err: Error) => {
      toast({
        title: 'Error',
        description: err.message,
        variant: 'destructive'
      });
    }
  });

  const markLessonComplete = (lessonId: string) => {
    const newCompleted = new Set(Array.from(completedLessons).concat(lessonId));
    setCompletedLessons(newCompleted);
    
    // Save to backend
    saveProgressMutation.mutate({
      completedLessons: Array.from(newCompleted),
      quizScores: quizAnswers
    });
    
    toast({
      title: 'Lesson Complete!',
      description: 'Keep going to earn your Ambassador certificate.'
    });
  };

  const handleQuizAnswer = (lessonId: string, answerIndex: number, correctIndex: number) => {
    const isCorrect = answerIndex === correctIndex;
    // Store 100 for correct, 0 for incorrect (for percentage calculation)
    const newQuizAnswers = { ...quizAnswers, [lessonId]: isCorrect ? 100 : 0 };
    setQuizAnswers(newQuizAnswers);
    
    // Always save quiz result to backend
    saveProgressMutation.mutate({
      completedLessons: Array.from(completedLessons),
      quizScores: newQuizAnswers
    });
    
    if (isCorrect) {
      toast({
        title: 'Correct!',
        description: 'Great job! You can now mark this lesson complete.'
      });
    } else {
      toast({
        title: 'Not quite right',
        description: 'Review the content and try again.',
        variant: 'destructive'
      });
    }
  };

  const handleClaimCertification = async () => {
    if (!isComplete) {
      toast({
        title: 'Training Incomplete',
        description: 'Complete all lessons to claim your certification.',
        variant: 'destructive'
      });
      return;
    }
    issueCertificationMutation.mutate();
  };

  const handleConnectWallet = () => {
    if (!walletAddress || walletAddress.length < 32) {
      toast({
        title: 'Invalid Wallet',
        description: 'Please enter a valid Solana wallet address.',
        variant: 'destructive'
      });
      return;
    }
    connectWalletMutation.mutate(walletAddress);
  };

  const copyVerificationLink = () => {
    if (certification) {
      navigator.clipboard.writeText(`https://veddbuild.xyz/verify/${certification.certificateNumber}`);
      toast({
        title: 'Copied!',
        description: 'Verification link copied to clipboard.'
      });
    }
  };

  const currentModule = trainingModules.find(m => m.id === activeModule);

  return (
    <div className="min-h-screen bg-gradient-to-b from-background to-gray-950 py-8 px-4">
      <div className="container mx-auto max-w-6xl">
        <div className="text-center mb-12">
          <Badge className="mb-4 bg-amber-500/20 text-amber-400 border-amber-500/30">
            Ambassador Program
          </Badge>
          <h1 className="text-4xl md:text-5xl font-bold mb-4" data-testid="text-training-title">
            AI Trading Vault Ambassador Training
          </h1>
          <p className="text-gray-400 text-lg max-w-2xl mx-auto">
            Complete this training to become a certified AI Trading Vault Ambassador. 
            Serve as the public educator and promoter of AI Trading Vault's chart analysis capabilities through live social presence and clear video tutorials.
          </p>

          {/* Quick Access Shortcuts */}
          <div className="flex flex-wrap justify-center gap-3 mt-6">
            <a href="#training-modules" onClick={(e) => { e.preventDefault(); document.getElementById('training-modules')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
              <Button className="bg-gradient-to-r from-purple-500 to-amber-500 hover:from-purple-600 hover:to-amber-600 text-white font-bold">
                <GraduationCap className="w-4 h-4 mr-2" />
                Ambassador Training ↓ Full Section
              </Button>
            </a>
            <Link href="/training-calendar">
              <Button className="bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white">
                <Calendar className="w-4 h-4 mr-2" />
                Training Calendar
              </Button>
            </Link>
            <Link href="/ambassador/content-flow">
              <Button variant="outline" className="border-amber-500/50 text-amber-400 hover:bg-amber-500/10">
                <Calendar className="w-4 h-4 mr-2" />
                44-Day Content Journey
              </Button>
            </Link>
            <Link href="/ambassador/sales-script">
              <Button variant="outline" className="border-primary/50 text-primary hover:bg-primary/10">
                <Phone className="w-4 h-4 mr-2" />
                Sales Call Script
              </Button>
            </Link>
            <Link href="/host-dashboard">
              <Button variant="outline" className="border-green-500/50 text-green-400 hover:bg-green-500/10">
                <Users className="w-4 h-4 mr-2" />
                Host Dashboard
              </Button>
            </Link>
            <Link href="/user-guide">
              <Button variant="outline" className="border-blue-500/50 text-blue-400 hover:bg-blue-500/10">
                <BookOpen className="w-4 h-4 mr-2" />
                User Guide
              </Button>
            </Link>
          </div>
        </div>

        <div className="max-w-3xl mx-auto mb-8">
          <KnowledgeWorthCard courseId="ambassador-training" completed={isComplete} completionLabel={`${completedLessons.size} of ${totalLessons} lessons done`} />
        </div>

        <Separator className="my-8" />
        
        <h2 id="training-modules" className="scroll-mt-24 text-2xl font-bold mb-6 flex items-center gap-3">
          <GraduationCap className="w-7 h-7 text-amber-400" />
          Training Modules
        </h2>

        <div className="grid lg:grid-cols-4 gap-6 mb-8">
          <Card className="lg:col-span-1 bg-gray-900/50 border-gray-800">
            <CardHeader>
              <CardTitle className="text-lg flex items-center gap-2">
                <GraduationCap className="w-5 h-5 text-amber-400" />
                Your Progress
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-4">
                <div>
                  <div className="flex justify-between text-sm mb-2">
                    <span className="text-gray-400">Overall Progress</span>
                    <span className="text-amber-400">{Math.round(progress)}%</span>
                  </div>
                  <Progress value={progress} className="h-2" />
                </div>
                <div className="text-sm text-gray-400">
                  {completedLessons.size} of {totalLessons} lessons completed
                </div>
                {isComplete && (
                  <Button 
                    onClick={() => setShowCertificate(true)}
                    className="w-full bg-amber-600 hover:bg-amber-700"
                    data-testid="button-view-certificate"
                  >
                    <Trophy className="w-4 h-4 mr-2" />
                    View Certificate
                  </Button>
                )}
              </div>
              <Separator className="my-4" />
              <div className="space-y-2">
                {trainingModules.map((module) => {
                  const moduleLessons = module.lessons.length;
                  const moduleCompleted = module.lessons.filter(l => completedLessons.has(l.id)).length;
                  const isModuleComplete = moduleCompleted === moduleLessons;
                  
                  return (
                    <button
                      key={module.id}
                      onClick={() => setActiveModule(module.id)}
                      className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors flex items-center gap-2 ${
                        activeModule === module.id 
                          ? 'bg-amber-500/20 text-amber-400' 
                          : 'text-gray-400 hover:text-white hover:bg-gray-800'
                      }`}
                      data-testid={`nav-module-${module.id}`}
                    >
                      {isModuleComplete ? (
                        <CheckCircle2 className="w-4 h-4 text-green-400" />
                      ) : (
                        <Circle className="w-4 h-4" />
                      )}
                      <span className="flex-1 truncate">{module.title}</span>
                      <span className="text-xs opacity-60">{moduleCompleted}/{moduleLessons}</span>
                    </button>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          <div className="lg:col-span-3">
            {currentModule && (
              <Card className="bg-gray-900/50 border-gray-800">
                {currentModule.image && (
                  <div className="relative h-48 overflow-hidden rounded-t-lg">
                    <img 
                      src={currentModule.image} 
                      alt={currentModule.title}
                      className="w-full h-full object-cover"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-gray-900/90 to-transparent" />
                  </div>
                )}
                <CardHeader className={currentModule.image ? '-mt-16 relative z-10' : ''}>
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-xl bg-amber-500/20 flex items-center justify-center backdrop-blur-sm">
                      <currentModule.icon className="w-6 h-6 text-amber-400" />
                    </div>
                    <div>
                      <CardTitle className="text-xl" data-testid={`text-module-${currentModule.id}`}>
                        {currentModule.title}
                      </CardTitle>
                      <CardDescription className="flex items-center gap-2">
                        <Clock className="w-4 h-4" />
                        {currentModule.duration}
                      </CardDescription>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  {currentModule.lessons.map((lesson, idx) => {
                    const isLessonComplete = completedLessons.has(lesson.id);
                    const isExpanded = expandedLesson === lesson.id;
                    const lessonCards = ambassadorCardsFor(lesson.id);
                    const lessonListenText = [
                      lesson.title,
                      ...lesson.content,
                      ...(lesson.keyPoints || []).flatMap(k => [k.title || '', k.description || k.text || '']),
                      ...(lesson.tips || []),
                      ...(lesson.realWorldExamples || []).flatMap(e => [e.scenario, e.outcome, e.lesson]),
                    ].filter(Boolean).join('. ');
                    const hasQuiz = !!lesson.quiz;
                    const quizPassed = hasQuiz && quizAnswers[lesson.id] === 100; // stored 100/0, correct is index

                    return (
                      <Card 
                        key={lesson.id}
                        className={`border transition-colors ${
                          isLessonComplete 
                            ? 'bg-green-500/10 border-green-500/30' 
                            : 'bg-gray-800/50 border-gray-700'
                        }`}
                      >
                        <CardHeader 
                          className="cursor-pointer"
                          onClick={() => setExpandedLesson(isExpanded ? null : lesson.id)}
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-3">
                              {isLessonComplete ? (
                                <CheckCircle2 className="w-5 h-5 text-green-400" />
                              ) : (
                                <div className="w-5 h-5 rounded-full border-2 border-gray-600 flex items-center justify-center text-xs">
                                  {idx + 1}
                                </div>
                              )}
                              <CardTitle className="text-base">{lesson.title}</CardTitle>
                            </div>
                            <ChevronRight className={`w-5 h-5 transition-transform ${isExpanded ? 'rotate-90' : ''}`} />
                          </div>
                        </CardHeader>
                        {isExpanded && (
                          <CardContent className="pt-0">
                            <div className="space-y-4">
                              <div className="flex items-center gap-2">
                                <ListenButton text={lessonListenText} audioUrl={ambassadorAudioFor(lesson.id)} requireRecordedVoice />
                                <ShareButton title={lesson.title}
                                  text={lessonShareText(lesson.title, 'Ambassador Training — read it or listen in G\'s voice.')}
                                  url={lessonShareUrl('ambassador', lesson.id)} />
                                <span className="text-xs text-gray-500">Listen to this lesson instead of reading</span>
                              </div>
                              <LessonBreakdown
                                title={lesson.title}
                                sections={[
                                  ...lesson.content.filter((pt: string) => pt && pt.trim()).map((point: string) => ({ heading: subjectHeading(point), body: point })),
                                  ...(lesson.keyPoints || []).map((k: any) => ({ heading: k.title || 'Key point', body: k.description || k.text || '' })),
                                ]}
                                takeaways={lesson.tips || []}
                                audioUrl={ambassadorAudioFor(lesson.id)}
                                listenText={lessonListenText}
                                sceneVisual={ambassadorLessonVisualFor(lesson.id)}
                                narration={[
                                  { heading: lesson.title, text: lesson.title },
                                  ...lesson.content.filter((pt: string) => pt && pt.trim()).map((point: string) => ({ heading: subjectHeading(point), text: point })),
                                  ...(lesson.keyPoints || []).map((k: any) => ({ heading: k.title || 'Key point', text: `${k.title || ''}. ${k.description || k.text || ''}` })),
                                  ...(lesson.tips?.length ? [{ heading: 'Tips', text: lesson.tips.join('. ') }] : []),
                                  ...(lesson.realWorldExamples || []).map((e: any) => ({ heading: 'Real-world example', text: [e.scenario, e.outcome, e.lesson].filter(Boolean).join('. ') })),
                                ]}
                              />
                              <LessonWorthStrip courseId="ambassador-training" />
                              {ambassadorLessonVisualFor(lesson.id) && (
                                <LessonVisualBlock
                                  visual={ambassadorLessonVisualFor(lesson.id)!}
                                  lessonTitle={lesson.title}
                                />
                              )}
                              {lessonCards && (
                                <div>
                                  <ZoomableCards cards={lessonCards} altPrefix={lesson.title} imgClassName="w-full rounded-lg border border-gray-700" />
                                  <p className="text-xs text-gray-500 mt-2">The lesson in pictures: the concept, a real example, and the rule to remember. Tap any card to see it full screen.</p>
                                </div>
                              )}
                              <div>
                                <h4 className="font-medium mb-2 text-gray-300">Key Points:</h4>
                                <ul className="space-y-2">
                                  {lesson.content.filter((pt: string) => pt && pt.trim()).map((point, pIdx) => (
                                    <li key={pIdx} className="flex items-start gap-2 text-gray-400">
                                      <ChevronRight className="w-4 h-4 mt-0.5 text-amber-400 flex-shrink-0" />
                                      {point}
                                    </li>
                                  ))}
                                </ul>
                              </div>

                              <KeyPointCarousel keyPoints={(lesson.keyPoints && lesson.keyPoints.length > 0)
                                ? lesson.keyPoints
                                : lesson.content.filter((pt: string) => pt && pt.trim()).slice(0, 6).map((pt: string) => ({ title: subjectHeading(pt), description: pt }))} />

                              {lesson.realWorldExamples && lesson.realWorldExamples.length > 0 && (
                                <div className="space-y-3">
                                  <h4 className="font-medium text-gray-300 flex items-center gap-2">
                                    <Globe className="w-4 h-4 text-blue-400" />
                                    Real-World Examples
                                  </h4>
                                  {lesson.realWorldExamples.map((example, eIdx) => (
                                    <RealWorldExampleCard key={eIdx} example={example} />
                                  ))}
                                </div>
                              )}

                              {(lesson.DiagramComponent || lesson.image) && (
                                <div className="bg-gray-900/50 border border-gray-700 rounded-lg p-4">
                                  <h4 className="font-medium mb-3 text-gray-300 flex items-center gap-2">
                                    <Camera className="w-4 h-4 text-green-400" />
                                    Pattern Example
                                  </h4>
                                  {lesson.DiagramComponent ? (
                                    <div className="w-full rounded-lg border border-gray-600 shadow-lg overflow-hidden">
                                      <lesson.DiagramComponent />
                                    </div>
                                  ) : lesson.image ? (
                                    <img 
                                      src={lesson.image} 
                                      alt={lesson.imageAlt || 'Chart pattern example'} 
                                      className="w-full rounded-lg border border-gray-600 shadow-lg"
                                    />
                                  ) : null}
                                  {lesson.imageAlt && (
                                    <p className="text-sm text-gray-500 mt-2 text-center italic">{lesson.imageAlt}</p>
                                  )}
                                </div>
                              )}

                              <div className="bg-amber-500/10 border border-amber-500/30 rounded-lg p-4">
                                <h4 className="font-medium mb-2 text-amber-400 flex items-center gap-2">
                                  <Lightbulb className="w-4 h-4" />
                                  Ambassador Tips
                                </h4>
                                <ul className="space-y-1">
                                  {lesson.tips.map((tip, tIdx) => (
                                    <li key={tIdx} className="text-sm text-amber-200/80">
                                      • {tip}
                                    </li>
                                  ))}
                                </ul>
                              </div>

                              {lesson.guideLink && (
                                <Link href={`/user-guide#${lesson.guideLink.section}`}>
                                  <div className="bg-blue-600/20 border border-blue-500/40 rounded-lg p-3 flex items-center gap-3 hover:bg-blue-600/30 transition-colors cursor-pointer">
                                    <BookOpen className="w-5 h-5 text-blue-400" />
                                    <span className="text-blue-300 font-medium">{lesson.guideLink.text}</span>
                                    <ChevronRight className="w-4 h-4 text-blue-400 ml-auto" />
                                  </div>
                                </Link>
                              )}

                              {lesson.quiz && (
                                <div className="bg-blue-500/10 border border-blue-500/30 rounded-lg p-4">
                                  <h4 className="font-medium mb-3 text-blue-400 flex items-center gap-2">
                                    <Award className="w-4 h-4" />
                                    Quick Quiz
                                  </h4>
                                  <p className="text-gray-300 mb-3">{lesson.quiz.question}</p>
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                    {lesson.quiz.options.map((option, oIdx) => {
                                      const isSelected = quizAnswers[lesson.id] === oIdx;
                                      const isCorrect = oIdx === lesson.quiz?.correct;
                                      const showResult = quizAnswers[lesson.id] !== undefined;

                                      return (
                                        <Button
                                          key={oIdx}
                                          variant="outline"
                                          onClick={() => handleQuizAnswer(lesson.id, oIdx, lesson.quiz!.correct)}
                                          disabled={showResult}
                                          className={`justify-start ${
                                            showResult && isCorrect 
                                              ? 'border-green-500 bg-green-500/20 text-green-400' 
                                              : showResult && isSelected && !isCorrect
                                                ? 'border-red-500 bg-red-500/20 text-red-400'
                                                : ''
                                          }`}
                                          data-testid={`quiz-option-${lesson.id}-${oIdx}`}
                                        >
                                          {option}
                                        </Button>
                                      );
                                    })}
                                  </div>
                                </div>
                              )}

                              {AMBASSADOR_PRACTICE[lesson.id] && (
                                <LessonPractice
                                  surface="ambassador"
                                  practiceKey={lesson.id}
                                  practice={AMBASSADOR_PRACTICE[lesson.id]}
                                  masteredLabel="Teach-ready"
                                />
                              )}

                              {!isLessonComplete && (!hasQuiz || quizPassed) && (
                                <Button
                                  onClick={() => markLessonComplete(lesson.id)}
                                  className="w-full bg-green-600 hover:bg-green-700"
                                  data-testid={`button-complete-${lesson.id}`}
                                >
                                  <CheckCircle2 className="w-4 h-4 mr-2" />
                                  Mark as Complete
                                </Button>
                              )}

                              {!isLessonComplete && hasQuiz && !quizPassed && (
                                <p className="text-sm text-gray-400 text-center">
                                  Complete the quiz above to mark this lesson as done
                                </p>
                              )}
                            </div>
                          </CardContent>
                        )}
                      </Card>
                    );
                  })}
                </CardContent>
              </Card>
            )}
          </div>
        </div>

        <div className="grid md:grid-cols-3 gap-6 mb-8">
          <Card className="bg-gray-900/50 border-gray-800">
            <CardHeader>
              <div className="w-12 h-12 rounded-xl bg-blue-500/20 flex items-center justify-center mb-2">
                <Share2 className="w-6 h-6 text-blue-400" />
              </div>
              <CardTitle>Social Media Assets</CardTitle>
              <CardDescription>Ready-to-use promotional materials</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2 text-sm text-gray-400">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-green-400" />
                  Branded graphics & templates
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-green-400" />
                  Caption templates
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-green-400" />
                  Hashtag lists
                </li>
              </ul>
            </CardContent>
            <CardFooter>
              <Button variant="outline" className="w-full" disabled={!isComplete}>
                {isComplete ? 'Access Assets' : 'Complete Training First'}
              </Button>
            </CardFooter>
          </Card>

          {/* Tier System + Earnings Card */}
          <Card className="bg-gray-900/50 border-amber-500/30 col-span-1 md:col-span-2 lg:col-span-3">
            <CardHeader>
              <div className="flex items-center gap-3 mb-2">
                <div className="w-12 h-12 rounded-xl bg-amber-500/20 flex items-center justify-center">
                  <TrendingUp className="w-6 h-6 text-amber-400" />
                </div>
                <div>
                  <CardTitle className="text-lg">Ambassador Tiers & Earnings</CardTitle>
                  <CardDescription>Refer more traders, unlock higher commissions & free subscriptions</CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-6">
              {/* Tier Grid */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {[
                  { tier: "Bronze", icon: "🥉", req: "10 referrals", credits: "5,000 credits/mo", commission: "—", perk: "Covers Starter plan (4,995 credits)", color: "border-amber-700/50 bg-amber-900/20", badge: "text-amber-600" },
                  { tier: "Silver", icon: "🥈", req: "30 referrals", credits: "15,000 credits/mo", commission: "5% recurring", perk: "Covers Pro plan (14,999 credits) + cash", color: "border-gray-400/40 bg-gray-700/20", badge: "text-gray-300" },
                  { tier: "Gold", icon: "🥇", req: "60 referrals", credits: "30,000 credits/mo", commission: "10% recurring", perk: "2× Pro covered + ~$150/mo passive", color: "border-yellow-500/40 bg-yellow-900/20", badge: "text-yellow-400" },
                  { tier: "Platinum", icon: "💎", req: "100+ referrals", credits: "50,000+ credits/mo", commission: "15% + revenue share", perk: "Yearly covered + ~$450/mo passive", color: "border-cyan-500/40 bg-cyan-900/20", badge: "text-cyan-400" },
                ].map((t) => (
                  <div key={t.tier} className={`rounded-xl p-4 border ${t.color}`}>
                    <div className="text-2xl mb-1">{t.icon}</div>
                    <p className={`font-bold text-base mb-0.5 ${t.badge}`}>{t.tier}</p>
                    <p className="text-xs text-gray-400 mb-2">{t.req}</p>
                    <div className="space-y-1">
                      <p className="text-xs text-green-400 font-medium">{t.credits}</p>
                      {t.commission !== "—" && <p className="text-xs text-blue-400">{t.commission}</p>}
                      <p className="text-xs text-gray-300 italic">{t.perk}</p>
                    </div>
                  </div>
                ))}
              </div>

              {/* Earnings Calculator */}
              <AmbassadorEarningsCalculator />

              {/* Pay with Credits CTA */}
              <div className="rounded-xl bg-gradient-to-r from-amber-900/30 to-yellow-900/20 border border-amber-500/30 p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div>
                  <p className="font-semibold text-white text-sm mb-0.5">Complete your journey — pay for Pro with credits</p>
                  <p className="text-xs text-gray-400">Complete the full ambassador & content training, then use referral credits to cover your monthly Pro plan. 30 referrals = 15,000 credits = Pro covered.</p>
                </div>
                <Link href="/subscription">
                  <Button size="sm" className="bg-amber-500 hover:bg-amber-400 text-black font-semibold whitespace-nowrap">
                    Pay with Credits
                  </Button>
                </Link>
              </div>

              {/* Payout Info */}
              <div className="bg-gray-800/60 rounded-xl p-4 border border-gray-700/50">
                <p className="font-semibold text-white text-sm mb-3">How credits & payouts work</p>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs text-gray-400">
                  <div className="flex gap-2"><span className="text-green-400 font-bold">1.</span><span>Complete the full ambassador training & social content journey to unlock your referral link and start earning 500 credits per sign-up.</span></div>
                  <div className="flex gap-2"><span className="text-green-400 font-bold">2.</span><span>Build your referrals to 30/month (Silver tier) and your credits cover your Pro subscription every month — free membership for sharing VEDD.</span></div>
                  <div className="flex gap-2"><span className="text-green-400 font-bold">3.</span><span>Surplus credits convert to cash: request a USDC payout once you reach 10,000 credits (~$100). Higher tiers earn recurring commissions too.</span></div>
                </div>
              </div>
            </CardContent>
            <CardFooter>
              <Link href="/social-hub" className="w-full">
                <Button variant="outline" className="w-full border-amber-500/40 text-amber-400 hover:bg-amber-500/10">
                  View My Referral Dashboard
                </Button>
              </Link>
            </CardFooter>
          </Card>

          <Card className="bg-gray-900/50 border-gray-800">
            <CardHeader>
              <div className="w-12 h-12 rounded-xl bg-purple-500/20 flex items-center justify-center mb-2">
                <Globe className="w-6 h-6 text-purple-400" />
              </div>
              <CardTitle>Community Support</CardTitle>
              <CardDescription>Connect with other ambassadors</CardDescription>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2 text-sm text-gray-400">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-green-400" />
                  Private ambassador group
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-green-400" />
                  Monthly strategy calls
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-green-400" />
                  Direct support channel
                </li>
              </ul>
            </CardContent>
            <CardFooter>
              <Link href="/community" className="w-full">
                <Button variant="outline" className="w-full" disabled={!isComplete}>
                  {isComplete ? 'Join Community' : 'Complete Training First'}
                </Button>
              </Link>
            </CardFooter>
          </Card>
        </div>

        {/* Position Overview Section */}
        <Card className="mb-8 bg-gradient-to-r from-amber-900/30 to-gray-900 border-amber-500/30">
          <CardHeader>
            <CardTitle className="text-2xl flex items-center gap-3">
              <Target className="w-7 h-7 text-amber-400" />
              Position Overview
            </CardTitle>
            <CardDescription className="text-base">
              We are seeking a dynamic Ambassador to represent AI Trading Vault across social platforms
            </CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-gray-300 mb-6">
              This individual will serve as the face and voice of the platform, educating users through tutorials, live sessions, and community engagement. The Ambassador will simplify complex charting concepts, showcase platform features, and inspire traders to adopt AI Trading Vault as their go-to analysis tool.
            </p>
            <div className="grid md:grid-cols-2 gap-4">
              <div className="flex items-center gap-3 text-gray-400">
                <Video className="w-5 h-5 text-amber-400" />
                <span>YouTube tutorials & educational content</span>
              </div>
              <div className="flex items-center gap-3 text-gray-400">
                <Mic className="w-5 h-5 text-amber-400" />
                <span>Live sessions on YouTube, Instagram, Twitter/X</span>
              </div>
              <div className="flex items-center gap-3 text-gray-400">
                <Camera className="w-5 h-5 text-amber-400" />
                <span>Short-form content (TikTok/Instagram Reels)</span>
              </div>
              <div className="flex items-center gap-3 text-gray-400">
                <Users className="w-5 h-5 text-amber-400" />
                <span>Community building & engagement</span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Core Responsibilities Section */}
        <Card className="mb-8 bg-gray-900/50 border-gray-800">
          <CardHeader>
            <CardTitle className="text-xl flex items-center gap-3">
              <Megaphone className="w-6 h-6 text-blue-400" />
              Core Responsibilities
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
              {coreResponsibilities.map((resp, idx) => (
                <Card key={idx} className="bg-gray-800/50 border-gray-700">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base text-amber-400">{resp.title}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <ul className="space-y-2">
                      {resp.items.map((item, itemIdx) => (
                        <li key={itemIdx} className="flex items-start gap-2 text-sm text-gray-400">
                          <ChevronRight className="w-4 h-4 mt-0.5 text-amber-400 flex-shrink-0" />
                          {item}
                        </li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* ABBA Tip for Ambassadors */}
        <div className="mb-6 rounded-2xl overflow-hidden" style={{ background: 'linear-gradient(135deg, #0a0a14 0%, #130a0a 100%)', border: '1px solid rgba(220,38,38,0.3)' }}>
          <div className="px-4 py-3 flex items-start gap-3">
            {/* Mini arc reactor */}
            <div className="relative w-8 h-8 flex-shrink-0 mt-0.5">
              <div className="absolute inset-0 rounded-full" style={{ background: 'linear-gradient(135deg, #1a0a0a 0%, #0d0d1a 100%)', border: '1.5px solid rgba(220,38,38,0.5)' }} />
              <div className="absolute rounded-full" style={{ inset: 3, border: '1px solid rgba(220,38,38,0.7)' }} />
              <div className="absolute rounded-full" style={{ inset: 10, background: 'radial-gradient(circle, #dc2626 0%, #7c3aed 100%)' }} />
            </div>
            <div className="flex-1">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-sm font-black tracking-widest" style={{ background: 'linear-gradient(90deg, #ef4444, #a855f7)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>ABBA TIP</span>
                <span className="text-[9px] bg-red-500/20 text-red-400 border border-red-500/30 px-1.5 py-0.5 rounded font-bold uppercase tracking-wider">AI ASSISTANT</span>
              </div>
              <p className="text-sm text-gray-400">
                Use ABBA to help with your ambassador training! Ask: <span className="text-red-400 font-medium">"Create a weekly trading plan for my followers"</span> or <span className="text-red-400 font-medium">"What content should I post this week?"</span> — tap the arc reactor icon at the bottom-right of your screen anytime.
              </p>
            </div>
          </div>
        </div>

        {/* Weekly Schedule Section */}
        <Card className="mb-8 bg-gray-900/50 border-gray-800">
          <CardHeader>
            <CardTitle className="text-xl flex items-center gap-3">
              <Clock className="w-6 h-6 text-green-400" />
              Suggested Weekly Content Flow
            </CardTitle>
            <CardDescription>
              Follow this schedule to maintain consistent engagement with your audience
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
              {weeklySchedule.map((day, idx) => (
                <Card key={idx} className="bg-gray-800/50 border-gray-700 text-center">
                  <CardContent className="p-4">
                    <div className="w-10 h-10 mx-auto mb-2 rounded-full bg-green-500/20 flex items-center justify-center">
                      <day.icon className="w-5 h-5 text-green-400" />
                    </div>
                    <h4 className="font-semibold text-sm text-gray-200">{day.day}</h4>
                    <p className="text-xs text-amber-400 font-medium mt-1">{day.action}</p>
                    <p className="text-xs text-gray-500 mt-1">{day.details}</p>
                  </CardContent>
                </Card>
              ))}
            </div>

            {/* Training Program Progress */}
            <div className="mt-6 p-5 bg-gradient-to-r from-purple-900/40 via-indigo-900/30 to-gray-900/50 border border-purple-500/30 rounded-xl mb-4">
              <div className="flex items-center gap-2 mb-4">
                <GraduationCap className="w-5 h-5 text-purple-400" />
                <h3 className="font-semibold text-white">Ambassador Training Program</h3>
                <Badge className={`ml-auto ${isComplete ? 'bg-green-500/20 text-green-400 border-green-500/30' : 'bg-purple-500/20 text-purple-400 border-purple-500/30'}`}>
                  {isComplete ? 'Completed' : `${Math.round(progress)}% Complete`}
                </Badge>
              </div>

              {/* Training Progress Stats */}
              <div className="grid grid-cols-3 gap-3 mb-4">
                <div className="text-center p-2 bg-gray-800/50 rounded-lg">
                  <p className="text-lg font-bold text-purple-400">{completedLessons.size}</p>
                  <p className="text-xs text-gray-400">Lessons Done</p>
                </div>
                <div className="text-center p-2 bg-gray-800/50 rounded-lg">
                  <p className="text-lg font-bold text-indigo-400">{totalLessons}</p>
                  <p className="text-xs text-gray-400">Total Lessons</p>
                </div>
                <div className="text-center p-2 bg-gray-800/50 rounded-lg">
                  <p className="text-lg font-bold text-green-400">{trainingModules.length}</p>
                  <p className="text-xs text-gray-400">Modules</p>
                </div>
              </div>

              {/* Progress Bar */}
              <div className="mb-4">
                <Progress value={progress} className="h-2 bg-gray-800" />
              </div>

              {/* Current Module Card */}
              {(() => {
                const currentModuleData = trainingModules.find(m => 
                  m.lessons.some(l => !completedLessons.has(l.id))
                ) || trainingModules[trainingModules.length - 1];
                const nextLesson = currentModuleData?.lessons.find(l => !completedLessons.has(l.id));
                
                return currentModuleData && nextLesson ? (
                  <Card className="bg-gray-800/70 border-purple-500/20 mb-4">
                    <CardContent className="p-4">
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex-1">
                          <div className="flex items-center gap-2 mb-2">
                            <Badge variant="outline" className="text-purple-400 border-purple-500/30 text-xs">
                              Module {trainingModules.indexOf(currentModuleData) + 1}
                            </Badge>
                            <Badge className="bg-indigo-500/20 text-indigo-400 border-indigo-500/30 text-xs">
                              {currentModuleData.title}
                            </Badge>
                          </div>
                          <h4 className="font-semibold text-white mb-1">{nextLesson.title}</h4>
                          <p className="text-sm text-gray-400">{nextLesson.content?.[0] || 'Continue your training'}</p>
                        </div>
                        <Button 
                          size="sm" 
                          className="bg-gradient-to-r from-purple-500 to-indigo-500 hover:from-purple-600 hover:to-indigo-600"
                          onClick={() => {
                            setActiveModule(currentModuleData.id);
                            setExpandedLesson(nextLesson.id);
                            setTimeout(() => {
                              document.getElementById('training-modules')?.scrollIntoView({ behavior: 'smooth' });
                            }, 100);
                          }}
                        >
                          <Play className="w-4 h-4 mr-1" />
                          Continue
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ) : isComplete ? (
                  <Card className="bg-gray-800/70 border-green-500/20 mb-4">
                    <CardContent className="p-4 text-center">
                      <Trophy className="w-8 h-8 text-green-400 mx-auto mb-2" />
                      <p className="text-green-400 font-semibold">Training Complete!</p>
                      <p className="text-sm text-gray-400">You've finished all modules</p>
                    </CardContent>
                  </Card>
                ) : null;
              })()}

              <div className="flex items-center justify-between">
                <p className="text-sm text-gray-400">
                  19 comprehensive modules with quizzes & certification
                </p>
                <Button 
                  variant="outline" 
                  size="sm" 
                  className="border-purple-500/30 text-purple-400 hover:bg-purple-500/10"
                  onClick={() => document.getElementById('training-modules')?.scrollIntoView({ behavior: 'smooth' })}
                >
                  View Modules
                  <ArrowRight className="w-4 h-4 ml-1" />
                </Button>
              </div>
            </div>

            {/* 44-Day Content Journey - Today's Lesson */}
            <div className="p-5 bg-gradient-to-r from-amber-900/40 via-orange-900/30 to-gray-900/50 border border-amber-500/30 rounded-xl">
              <div className="flex items-center gap-2 mb-4">
                <Calendar className="w-5 h-5 text-amber-400" />
                <h3 className="font-semibold text-white">44-Day Content Journey</h3>
                {contentFlowStats && (
                  <Badge className="bg-green-500/20 text-green-400 border-green-500/30 ml-auto">
                    Day {contentFlowStats.currentDay} of 44
                  </Badge>
                )}
              </div>

              {/* Progress Stats */}
              {contentFlowStats && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
                  <div className="text-center p-2 bg-gray-800/50 rounded-lg">
                    <p className="text-lg font-bold text-amber-400">{contentFlowStats.completedDays}</p>
                    <p className="text-xs text-gray-400">Completed</p>
                  </div>
                  <div className="text-center p-2 bg-gray-800/50 rounded-lg">
                    <p className="text-lg font-bold text-green-400">{contentFlowStats.totalTokensEarned}</p>
                    <p className="text-xs text-gray-400">Tokens</p>
                  </div>
                  <div className="text-center p-2 bg-gray-800/50 rounded-lg">
                    <p className="text-lg font-bold text-orange-400">{contentFlowStats.currentStreak}</p>
                    <p className="text-xs text-gray-400">Streak</p>
                  </div>
                  <div className="text-center p-2 bg-gray-800/50 rounded-lg">
                    <p className="text-lg font-bold text-purple-400">{Math.round((contentFlowStats.completedDays / 44) * 100)}%</p>
                    <p className="text-xs text-gray-400">Progress</p>
                  </div>
                </div>
              )}

              {/* Today's Lesson Card */}
              {todaysLesson ? (
                <Card className="bg-gray-800/70 border-amber-500/20 mb-4">
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1">
                        <div className="flex items-center gap-2 mb-2">
                          <Badge variant="outline" className="text-amber-400 border-amber-500/30 text-xs">
                            Day {todaysLesson.dayNumber}
                          </Badge>
                          <Badge className="bg-green-500/20 text-green-400 border-green-500/30 text-xs">
                            +{todaysLesson.tokenReward} tokens
                          </Badge>
                        </div>
                        <h4 className="font-semibold text-white mb-1">{todaysLesson.title}</h4>
                        <p className="text-sm text-gray-400 mb-2">{todaysLesson.tradingTopic}</p>
                        <p className="text-xs text-amber-400/80 italic">{todaysLesson.scriptureReference}</p>
                      </div>
                      <Link href={`/ambassador/content-flow/day/${todaysLesson.dayNumber}`}>
                        <Button size="sm" className="bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600">
                          <Sparkles className="w-4 h-4 mr-1" />
                          Start
                        </Button>
                      </Link>
                    </div>
                  </CardContent>
                </Card>
              ) : (
                <Card className="bg-gray-800/70 border-gray-700 mb-4">
                  <CardContent className="p-4 text-center">
                    <p className="text-gray-400">Loading today's lesson...</p>
                  </CardContent>
                </Card>
              )}

              <div className="flex items-center justify-between">
                <p className="text-sm text-gray-400">
                  AI-generated social content with trading + biblical wisdom
                </p>
                <Link href="/ambassador/content-flow">
                  <Button variant="outline" size="sm" className="border-amber-500/30 text-amber-400 hover:bg-amber-500/10">
                    View Full Calendar
                    <ArrowRight className="w-4 h-4 ml-1" />
                  </Button>
                </Link>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Success Metrics & Ideal Candidate */}
        <div className="grid md:grid-cols-2 gap-6 mb-8">
          <Card className="bg-gray-900/50 border-gray-800">
            <CardHeader>
              <CardTitle className="text-xl flex items-center gap-3">
                <TrendingUp className="w-6 h-6 text-purple-400" />
                Success Metrics
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {successMetrics.map((item, idx) => (
                <div key={idx} className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-purple-500/20 flex items-center justify-center flex-shrink-0">
                    <item.icon className="w-4 h-4 text-purple-400" />
                  </div>
                  <div>
                    <h4 className="font-medium text-gray-200">{item.metric}</h4>
                    <p className="text-sm text-gray-400">{item.description}</p>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card className="bg-gray-900/50 border-gray-800">
            <CardHeader>
              <CardTitle className="text-xl flex items-center gap-3">
                <Star className="w-6 h-6 text-yellow-400" />
                Ideal Candidate Profile
              </CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-3">
                {idealCandidateTraits.map((trait, idx) => (
                  <li key={idx} className="flex items-start gap-2 text-gray-400">
                    <CheckCircle2 className="w-5 h-5 text-green-400 mt-0.5 flex-shrink-0" />
                    {trait}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </div>

        {/* ─── Social Content Hub ─────────────────────────────────────── */}
        <Card className="mb-8 bg-gradient-to-br from-gray-900 via-gray-900 to-gray-800 border-gray-700 shadow-2xl overflow-hidden">
          <CardHeader className="border-b border-gray-800">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-pink-600 to-rose-700 flex items-center justify-center shadow-lg">
                <Share2 className="h-5 w-5 text-white" />
              </div>
              <div>
                <CardTitle className="text-white text-xl">Social Content Hub</CardTitle>
                <CardDescription className="text-gray-400 text-sm">Step 3 of your ambassador journey — post content, earn credits, cover your Pro plan</CardDescription>
              </div>
            </div>

            {/* Journey directions banner */}
            <div className="mt-4 rounded-xl bg-gradient-to-r from-rose-900/40 to-pink-900/20 border border-rose-500/30 p-4">
              <p className="text-white text-sm font-semibold mb-1">How social content pays for your Pro subscription</p>
              <ol className="text-xs text-gray-300 space-y-1 list-none">
                <li><span className="text-rose-400 font-bold mr-2">1.</span>Complete the full ambassador training modules above (steps 1 &amp; 2).</li>
                <li><span className="text-rose-400 font-bold mr-2">2.</span>Post the content below on your platforms — always include your referral link in bio/caption.</li>
                <li><span className="text-rose-400 font-bold mr-2">3.</span>Each sign-up through your link = 500 credits. Reach 30 referrals/month (Silver tier) and your credits fully cover the Pro plan (14,999 credits) every month.</li>
                <li><span className="text-rose-400 font-bold mr-2">4.</span>Surplus credits convert to cash — request a USDC payout at 10,000 credits (~$100).</li>
              </ol>
            </div>

            <div className="flex gap-2 flex-wrap mt-4">
              {([
                { id: 'twitter', label: 'Twitter / X', icon: Twitter, color: 'blue' },
                { id: 'instagram', label: 'Instagram / TikTok', icon: Instagram, color: 'pink' },
                { id: 'youtube', label: 'YouTube', icon: Youtube, color: 'red' },
                { id: 'linkedin', label: 'LinkedIn', icon: Linkedin, color: 'sky' },
              ] as const).map(tab => (
                <button
                  key={tab.id}
                  onClick={() => setSocialTab(tab.id)}
                  className={`flex items-center gap-2 px-4 py-2 rounded-full text-sm font-medium transition-all ${
                    socialTab === tab.id
                      ? 'bg-rose-600 text-white shadow-lg'
                      : 'bg-gray-800 text-gray-400 hover:text-white hover:bg-gray-700'
                  }`}
                >
                  <tab.icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="pt-6">

            {/* Twitter / X Content */}
            {socialTab === 'twitter' && (
              <div className="space-y-4">
                <p className="text-gray-400 text-sm mb-4">Copy-paste posts optimized for Twitter / X. Swap in your real numbers before posting — no cap.</p>
                {[
                  {
                    id: 'tw-1', tool: 'SS AI Engine', color: 'emerald',
                    text: 'Bro the VEDD SS AI Engine just ran 18 strategies across XAUUSD and GBPUSD, picked the highest-confluence setup, and auto-entered at market open — all while I was asleep 😴💰\n\nThis what AI-powered HFT actually looks like. No cap.\n\n#VEDDAI #AlgoTrading #Forex #TradingBot #SecureTheBag',
                  },
                  {
                    id: 'tw-2', tool: 'VEDD Brain', color: 'violet',
                    text: 'Real talk — VEDD\'s self-learning brain just analyzed 47 of my trades and updated its EUR/USD win-rate model ON ITS OWN 🧠\n\nEvery trade makes it smarter. This ain\'t your average bot — it\'s literally leveling up with you.\n\n#VEDDAI #MachineLearning #Trading #AlgoTrading #LevelUp',
                  },
                  {
                    id: 'tw-3', tool: 'Sol Engine', color: 'blue',
                    text: 'On God — tested VEDD Sol Engine paper trade mode on a trending Solana token and hit a virtual +23% in 4 hours. Zero risk. Real market data. Real prices. ⚡\n\nConsidering going live fr fr.\n\n#VEDDAI #Solana #Crypto #DeFi #SolanaTrading #Bussin',
                  },
                  {
                    id: 'tw-4', tool: 'Chart Analysis', color: 'amber',
                    text: 'Lowkey this AI just saved me from a bag fumble 😤\n\nUploaded my TradingView chart to VEDD — it spotted a Head & Shoulders I completely slept on. GPT-4o vision + technical analysis = second set of expert eyes, on God 🎯\n\n#VEDDAI #ChartAnalysis #Trading #TradingView #DontFumble',
                  },
                  {
                    id: 'tw-5', tool: 'AI Second Opinion', color: 'rose',
                    text: 'Before I enter ANY trade I run VEDD\'s AI Second Opinion. 14-point institutional checklist + live news sentiment.\n\nIf it don\'t pass, I don\'t enter. Period. ✅\n\nDiscipline is the real edge. Not the signal — the discipline.\n\n#VEDDAI #RiskManagement #Trading #TradingDiscipline #Facts',
                  },
                  {
                    id: 'tw-6', tool: 'EA Generator', color: 'cyan',
                    text: 'Built a full MT5 Expert Advisor from my chart analysis in under 60 seconds 💻\n\nNo coding. No outsourcing. No $500 developer fee. Just VEDD AI + my strategy = trading robot, lowkey fire.\n\nWho else was sleeping on this??\n\n#VEDDAI #MT5 #ExpertAdvisor #AlgoTrading #NoCode #Slept',
                  },
                  {
                    id: 'tw-8', tool: 'Futures Connect', color: 'purple',
                    text: 'Just connected my Tradovate to VEDD AI — live NQ futures balance, open P&L, and trailing drawdown all in one dashboard 📊\n\nNo cap it hits different when you can see your prop firm rules in real time. No more jumpin between 3 apps.\n\n#VEDDAI #FuturesTrading #NQ #PropFirm #Topstep #HitsDifferent',
                  },
                  {
                    id: 'tw-9', tool: 'NinjaScript Generator', color: 'indigo',
                    text: 'Bro I generated a complete NinjaTrader 8 strategy in under 60 seconds 🤖\n\nNo C#. No developer. Just selected NQ, set my R:R, downloaded the .cs file. Daily loss circuit breaker baked right in — prop firm safe, no cap.\n\n#VEDDAI #NinjaTrader #NinjaScript #FuturesTrading #AlgoTrading #Topstep',
                  },
                  {
                    id: 'tw-10', tool: 'Prop Firm Gauge', color: 'emerald',
                    text: 'Real talk — VEDD shows your prop firm drawdown gauge in REAL TIME 🟢\n\nTrailing drawdown buffer. Daily loss budget. Profit target. All three bars in one view.\n\nHit red? System blocks new trades automatically. No more guessing if you\'re near your limit fam.\n\n#VEDDAI #PropFirm #Topstep #ApexFunding #FuturesTrading #SecureTheBag',
                  },
                  {
                    id: 'tw-7', tool: 'Hashtag Packs', color: 'gray',
                    text: 'FOREX PACK:\n#Forex #ForexTrading #ForexSignals #XAUUSD #GBPUSD #MT5 #TradingBot #AlgoTrading #VEDDAI #SecureTheBag\n\nCRYPTO PACK:\n#Solana #SOL #Crypto #DeFi #SolanaTrading #CryptoTrading #Web3 #VEDDAI #OnGod\n\nFUTURES PACK:\n#FuturesTrading #NQ #ES #GoldFutures #NinjaTrader #PropFirm #Topstep #ApexFunding #VEDDAI\n\nGENERAL TRADING:\n#Trading #TradingSignals #TradingStrategy #SmartMoney #VEDDAI #LevelUp #NoCapTrading',
                  },
                ].map(post => (
                  <Card key={post.id} className="bg-gray-800/60 border-gray-700 hover:border-gray-600 transition-all">
                    <CardContent className="p-4">
                      <div className="flex items-start justify-between gap-3 mb-3">
                        <Badge className={`text-xs shrink-0 ${{
                          blue: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
                          purple: 'bg-purple-500/20 text-purple-400 border-purple-500/30',
                          emerald: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
                          green: 'bg-green-500/20 text-green-400 border-green-500/30',
                          amber: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
                          red: 'bg-red-500/20 text-red-400 border-red-500/30',
                          cyan: 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30',
                          pink: 'bg-pink-500/20 text-pink-400 border-pink-500/30',
                          gray: 'bg-gray-500/20 text-gray-400 border-gray-500/30',
                        }[post.color] || 'bg-gray-500/20 text-gray-400 border-gray-500/30'}`}>{post.tool}</Badge>
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-gray-600 text-gray-400 hover:text-white hover:border-gray-500 text-xs gap-1 shrink-0"
                          onClick={() => copyToClipboard(post.text, post.id)}
                        >
                          {copiedId === post.id ? <CheckCircle2 className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                          {copiedId === post.id ? 'Copied!' : 'Copy'}
                        </Button>
                      </div>
                      <p className="text-gray-300 text-sm whitespace-pre-line leading-relaxed">{post.text}</p>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}

            {/* Instagram / TikTok Content */}
            {socialTab === 'instagram' && (
              <div className="space-y-4">
                <p className="text-gray-400 text-sm mb-4">Hook → Demo → CTA scripts for Reels and TikTok. Each one built for 30–60 seconds. Hook gotta hit in the first 2 seconds or you already lost 'em.</p>
                {[
                  {
                    id: 'ig-1', tool: 'SS AI Engine', duration: '45 sec Reel',
                    hook: '⚡ HOOK (0–5s): "I gave an AI my forex account for a whole week — bro this is what happened 😳"',
                    demo: '📱 DEMO (5–45s):\n→ Show VEDD dashboard with SS Engine running, vibes up\n→ Zoom in on live activity feed (trades firing back to back)\n→ Show weekly P&L tracker updating in real time\n→ Pull back to show profit goal progress bar moving\n→ Text overlay: "18 strategies running 24/5 — I didn\'t place a single trade manually"',
                    cta: '🔗 CTA (45–50s): "Link in bio — VEDD AI is free to try. Start with paper mode, zero risk, no cap."',
                    caption: 'I handed my forex account to an AI for a week 😳 Here\'s what happened fr... 📈\n\nVEDD SS AI Engine runs 18 strategies at the same time — scalping, momentum, session breakout. It picks the best setup in real-time, no cap.\n\nStarted with paper mode (zero risk). Results spoke for themselves.\n\nLink in bio to try for free 👆\n\n#VEDDAI #ForexTrading #TradingBot #AlgoTrading #SecureTheBag #Forex #TradingTips #NoCapTrading',
                  },
                  {
                    id: 'ig-2', tool: 'Sol Engine', duration: '30 sec Reel',
                    hook: '⚡ HOOK (0–5s): "This AI scanned 200+ Solana tokens in 10 seconds and found 3 buy signals — on God 👀"',
                    demo: '📱 DEMO (5–30s):\n→ Show Sol Engine scanning (activity feed scrolling fast)\n→ Zoom to a token result with confidence score\n→ Show paper trade opening automatically\n→ Time-lapse: position going from entry to +18%\n→ Text: "Paper mode = real prices, ZERO risk — no bag lost"',
                    cta: '🔗 CTA (30–35s): "Try VEDD Sol Engine — link in bio. Paper mode is 100% free, real talk."',
                    caption: 'POV: AI finds the Solana gem before you do 🤖⚡\n\nVEDD Sol Engine is bussin — scans Raydium, Orca, Jupiter, and more all at once.\n\nPaper trading mode = REAL market data, ZERO risk. Perfect to test before you go live fr.\n\nWho else tired of manually grinding DexScreener? 😅\n\nLink in bio 👆\n\n#Solana #SOL #DeFi #CryptoTrading #VEDDAI #SolanaGems #CryptoBot #OnGod',
                  },
                  {
                    id: 'ig-3', tool: 'VEDD Brain', duration: '30 sec Reel',
                    hook: '⚡ HOOK (0–5s): "Real talk — the longer you trade with this AI, the smarter it gets. Watch 👇"',
                    demo: '📱 DEMO (5–30s):\n→ Show Brain status panel: "47 trades analyzed, 8 pairs learned"\n→ Zoom to per-pair win rate breakdown, lowkey impressive\n→ Show Brain Enforcer BLOCKING a losing signal\n→ Text: "It blocked this GBPUSD trade — pair was on a 3-loss streak fr"\n→ Show autonomous signal being generated straight from the brain data',
                    cta: '🔗 CTA (30–35s): "Your AI that learns YOUR market — link in bio. This hits different."',
                    caption: 'Most trading bots are mid. This one actually learns. 🧠\n\nVEDD Self-Learning Brain analyzes every trade and builds a model of YOUR market — which pairs you win on, which sessions, which direction.\n\nThe more you use it, the more it levels up with you.\n\nThis ain\'t a generic signal service. This is YOUR AI. Real talk.\n\n#VEDDAI #TradingBot #MachineLearning #AI #Forex #SmartTrading #LevelUp',
                  },
                  {
                    id: 'ig-5', tool: 'Futures Connect', duration: '45 sec Reel',
                    hook: '⚡ HOOK (0–5s): "Bro I connected my Tradovate prop firm account to this AI — it now tells me when I\'m about to fumble my drawdown 😤"',
                    demo: '📱 DEMO (5–45s):\n→ Show VEDD Futures Connect page loading clean\n→ Zoom in on the drawdown gauge: 3 bars (trailing DD, daily loss, profit target)\n→ Show gauge green = SAFE, vibes\n→ Simulate closing a losing trade — daily loss bar moves to DANGER (red)\n→ Text overlay: "System blocked new trades automatically — prop firm rules enforced, no cap"\n→ Show contract calculator: "2 contracts = $450 risk on NQ"\n→ Text: "No more mentally calculating tick values mid-trade fr"',
                    cta: '🔗 CTA (45–50s): "Futures traders — link in bio. VEDD supports Topstep, Apex, Bulenox and more. Secure the bag."',
                    caption: 'The prop firm drawdown check I WISH I had earlier 😤\n\nVEDD connects to Tradovate and shows you:\n✅ Trailing drawdown buffer\n✅ Daily loss budget used\n✅ Profit target progress\n\nAll in real time fr. If any limit is close, it BLOCKS new trades before you breach. No fumbling the bag.\n\nCurrently supports Topstep, Apex, Bulenox, Earn2Trade, Take Profit Trader.\n\nLink in bio 👆\n\n#FuturesTrading #PropFirm #Topstep #ApexFunding #VEDDAI #NQ #ES #TradingBot #SecureTheBag',
                  },
                  {
                    id: 'ig-6', tool: 'NinjaScript Generator', duration: '30 sec Reel',
                    hook: '⚡ HOOK (0–5s): "I generated a NinjaTrader 8 strategy in 60 seconds — no C# coding, on God 💻"',
                    demo: '📱 DEMO (5–30s):\n→ Show VEDD Futures EA Generator page loading fast\n→ Select NQ, Day Trading strategy type\n→ Set contracts, ATR multiplier, R:R ratio\n→ Select Topstep preset — daily loss limit auto-fills lowkey perfect\n→ Click Download — .cs file downloads instantly\n→ Paste into NinjaTrader 8 editor, press F5\n→ Strategy compiles clean first try\n→ Text: "Daily loss circuit breaker built in — prop firm safe, no cap"',
                    cta: '🔗 CTA (30–35s): "NinjaTrader traders — VEDD generates your strategy, facts. Link in bio."',
                    caption: 'No C#. No developer. No cap — just download and trade. 💻\n\nVEDD Futures EA Generator → pick your instrument (NQ, ES, YM, GC, CL) → configure your risk → download the .cs file → paste into NinjaTrader 8.\n\nStrategy comes with:\n🛡️ Daily loss circuit breaker (prop firm safe)\n📊 RSI, EMA 20/50, ATR, ADX built in\n🔄 Trailing stop option\n✅ Session close exit (Topstep compliant)\n\nThis is fire fr. Link in bio 👆\n\n#NinjaTrader #NinjaScript #FuturesTrading #VEDDAI #AlgoTrading #PropFirm #NQ #Bussin',
                  },
                  {
                    id: 'ig-4', tool: 'Chart Analysis', duration: '30 sec Reel',
                    hook: '⚡ HOOK (0–5s): "I was about to BUY this chart — AI said SELL. AI was right. 😮"',
                    demo: '📱 DEMO (5–30s):\n→ Show uploading a TradingView screenshot to VEDD\n→ Show AI analysis loading (progress animation looking clean)\n→ Reveal: Head & Shoulders pattern highlighted — lowkey obvious now\n→ Show full analysis: entry, SL, TP, confidence 84%\n→ Text: "I woulda fumbled this bag. AI saved me fr."',
                    cta: '🔗 CTA (30–35s): "Free chart analysis — link in bio. Any chart, any platform, no cap."',
                    caption: 'The AI caught what my eyes slept on 👀\n\nUploaded my XAUUSD chart to VEDD AI → it spotted a Head & Shoulders forming → gave me a SELL signal at 84% confidence.\n\nI was literally about to BUY 😅 Would\'ve fumbled the whole bag.\n\nGPT-4o vision + technical analysis = your trading second opinion. Real talk.\n\nFree to try — link in bio 👆\n\n#ChartAnalysis #VEDDAI #ForexTrading #TechnicalAnalysis #Trading #GoldTrading #DontFumble',
                  },
                ].map(script => (
                  <Card key={script.id} className="bg-gray-800/60 border-gray-700">
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Badge className="bg-pink-500/20 text-pink-400 border-pink-500/30 text-xs">{script.tool}</Badge>
                          <span className="text-gray-500 text-xs">{script.duration}</span>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div className="bg-gray-900/60 rounded-lg p-3 border border-gray-700/50">
                        <p className="text-xs text-gray-300 whitespace-pre-line leading-relaxed">{script.hook}</p>
                      </div>
                      <div className="bg-gray-900/60 rounded-lg p-3 border border-gray-700/50">
                        <p className="text-xs text-gray-300 whitespace-pre-line leading-relaxed">{script.demo}</p>
                      </div>
                      <div className="bg-gray-900/60 rounded-lg p-3 border border-gray-700/50">
                        <p className="text-xs text-gray-300 whitespace-pre-line leading-relaxed">{script.cta}</p>
                      </div>
                      <div className="border-t border-gray-700 pt-3">
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-xs text-gray-500 flex items-center gap-1"><Hash className="h-3 w-3" /> Caption + Hashtags</span>
                          <Button size="sm" variant="outline" className="border-gray-600 text-gray-400 hover:text-white text-xs gap-1 h-7" onClick={() => copyToClipboard(script.caption, script.id)}>
                            {copiedId === script.id ? <CheckCircle2 className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                            {copiedId === script.id ? 'Copied!' : 'Copy Caption'}
                          </Button>
                        </div>
                        <p className="text-xs text-gray-400 whitespace-pre-line leading-relaxed">{script.caption}</p>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}

            {/* YouTube Content */}
            {socialTab === 'youtube' && (
              <div className="space-y-4">
                <p className="text-gray-400 text-sm mb-4">Title templates and description frameworks built to get clicks. Swap [RESULT] for your real numbers — no faking it. Keep it authentic, keep it real.</p>
                {[
                  {
                    id: 'yt-1', tool: 'SS AI Engine', category: 'Viral Hook',
                    titles: [
                      'I Let AI Trade My Forex Account For 7 Days — Here\'s The Real Bag Report [RESULT]',
                      'VEDD AI Running 18 Strategies At Once — I Just Watched The Money Move (Full Demo)',
                      'This AI Bot Secured [X]% In One Week No Cap (Forex Algo Trading Breakdown)',
                    ],
                    description: 'Real talk — in this video I show you exactly how VEDD\'s SS AI Engine works. 18 HFT strategies running on XAUUSD, GBPUSD, and EURUSD simultaneously. I did not place a single trade manually. Whole thing is fire.\n\n⏱️ TIMESTAMPS:\n0:00 — What is VEDD SS AI Engine? (real intro, no fluff)\n2:00 — Setting weekly profit goals\n4:00 — Live demo: watching trades fire in real time\n8:00 — Full bag report breakdown\n12:00 — How to get started free (paper mode first, no risk)\n\n🔗 Try VEDD AI free — start with paper mode: [YOUR LINK]\n\n#VEDDAI #ForexBot #AlgoTrading #TradingBot #SecureTheBag #NoCapTrading',
                  },
                  {
                    id: 'yt-2', tool: 'Chart Analysis', category: 'Educational',
                    titles: [
                      'VEDD AI Spotted The Pattern I Slept On — Full Chart Analysis Breakdown',
                      'I Uploaded 10 Real Charts to AI — Here\'s What It Found (GPT-4o Trading)',
                      'AI vs My Eyes: Which One Read the Chart Better? (Real Test, No Cap)',
                    ],
                    description: 'On God — I tested VEDD\'s GPT-4o chart analysis on 10 of my real trades and it caught patterns I completely slept on. Here\'s the full breakdown, no filter.\n\n⏱️ TIMESTAMPS:\n0:00 — How VEDD chart analysis works (quick intro)\n1:30 — Upload #1: XAUUSD — what the AI found that I missed\n4:00 — Upload #2: GBPUSD — the pattern that woulda fumbled my bag\n7:00 — Full breakdown: AI accuracy rate, real talk\n10:00 — How to add this to your daily trading routine\n\n🔗 Free chart analysis — try it right now: [YOUR LINK]\n\n#ChartAnalysis #VEDDAI #TradingAI #GPT4 #TechnicalAnalysis #DontFumble',
                  },
                  {
                    id: 'yt-3', tool: 'Sol Engine', category: 'Crypto',
                    titles: [
                      'Solana AI Bot Paper Mode — From Zero to +$[X] in 72 Hours (No Risk Whatsoever)',
                      'I Let VEDD AI Pick Solana Tokens For 3 Days Straight — Here\'s The Bag Report',
                      'Best Solana Bot 2025? I Ran VEDD Sol Engine For Real (Honest Review)',
                    ],
                    description: 'Real talk — I ran VEDD\'s Sol Engine in paper trading mode for 72 hours. It was scanning Raydium, Orca, Meteora, PumpFun, and Jupiter all at once. I just watched the W\'s stack up.\n\n⏱️ TIMESTAMPS:\n0:00 — What is VEDD Sol Engine? (no cap intro)\n2:00 — Setting up paper trading mode — literally 2 minutes\n5:00 — Watching the first signals fire (lowkey wild)\n9:00 — 72-hour bag report: wins, losses, P&L breakdown\n13:00 — Should you go live? My honest take, no fluff\n\n🔗 Try paper trading free — zero risk: [YOUR LINK]\n\n#Solana #VEDDAI #SolanaBot #CryptoTrading #DeFi #SecureTheBag #OnGod',
                  },
                  {
                    id: 'yt-4', tool: 'EA Generator', category: 'Tutorial',
                    titles: [
                      'I Built a Forex EA in 60 Seconds — No Coding, No Developer, No Cap (VEDD AI)',
                      'How to Create a MT5 Expert Advisor Without Coding in 2025 (Step by Step)',
                      'Turn Your Trading Strategy Into an Automated Robot for Free — This is Bussin',
                    ],
                    description: 'No cap — this is the tutorial I wish I had. How to turn your chart analysis into a fully working MT5 Expert Advisor using VEDD AI. Zero programming required, real talk.\n\n⏱️ TIMESTAMPS:\n0:00 — Why most traders fumble automation (common mistakes)\n2:00 — VEDD EA Generator: how it works, quick overview\n4:00 — Live demo: generating an EA from scratch, watch it happen\n7:00 — Installing the EA on MT5 (step by step, lowkey easy)\n10:00 — Backtesting the generated EA — do your due diligence\n13:00 — How to upload to the marketplace and earn passive\n\n🔗 Generate your first EA free — link in bio: [YOUR LINK]\n\n#MT5 #ExpertAdvisor #ForexBot #VEDDAI #TradingAutomation #SecureTheBag',
                  },
                  {
                    id: 'yt-5', tool: 'Futures Connect', category: 'Prop Firm',
                    titles: [
                      'VEDD AI + Tradovate: The Prop Firm Drawdown Tracker You Need Right Now (2025)',
                      'How I Track My Topstep Drawdown in Real Time — No More Guessing (VEDD Futures)',
                      'Futures Prop Firm Setup — Topstep, Apex, Bulenox Rules on Autopilot, No Cap',
                    ],
                    description: 'Real talk — this walkthrough shows you how to connect your Tradovate account to VEDD AI and use the prop firm drawdown gauge so you NEVER fumble your funded account again.\n\n⏱️ TIMESTAMPS:\n0:00 — Why prop firm traders keep getting caught lacking (real talk)\n2:00 — Connecting Tradovate to VEDD (demo + live, lowkey easy)\n5:00 — Selecting your prop firm preset (Topstep, Apex, Bulenox etc.)\n8:00 — Reading the drawdown gauge: 3 bars explained\n11:00 — What happens when you hit DANGER / BREACHED — system blocks it\n14:00 — Contract size calculator: tick values broken down simply\n17:00 — Executing a futures trade straight through VEDD\n\n🔗 Try VEDD Futures free — link in bio: [YOUR LINK]\n\n#PropFirm #Topstep #FuturesTrading #Tradovate #VEDDAI #DrawdownTracker #SecureTheBag',
                  },
                  {
                    id: 'yt-6', tool: 'NinjaScript Generator', category: 'Tutorial',
                    titles: [
                      'Generate a NinjaTrader 8 Strategy in 60 Seconds — No C# No Cap (VEDD AI)',
                      'NinjaScript EA Generator: NQ Strategy With Prop Firm Rules Baked In (Fire)',
                      'I Built a Topstep-Safe NinjaTrader Bot in Under a Minute — Full Setup 2025',
                    ],
                    description: 'On God — this is the most useful thing I\'ve done for my futures trading setup. Full tutorial: use VEDD AI to generate a NinjaTrader 8 NinjaScript strategy (.cs file) with daily loss circuit breaker, ATR stops, and prop firm compliance built right in.\n\n⏱️ TIMESTAMPS:\n0:00 — Why NinjaTrader traders need this (real talk, no fluff)\n2:00 — VEDD Futures EA Generator overview (quick but thorough)\n4:00 — Selecting your instrument: NQ, ES, GC, YM\n6:00 — Strategy type: day trading vs scalping (I\'ll break it down)\n8:00 — Prop firm settings: Topstep daily limits auto-fill — lowkey fire\n10:00 — Downloading the .cs file\n12:00 — Installing in NinjaTrader 8 (step by step, real easy)\n16:00 — Attaching to a chart and watching it run live\n19:00 — How the daily loss circuit breaker actually works\n\n🔗 Generate your NinjaScript free — link in bio: [YOUR LINK]\n\n#NinjaTrader #NinjaScript #FuturesTrading #VEDDAI #PropFirm #AlgoTrading #NQ #Bussin',
                  },
                ].map(item => (
                  <Card key={item.id} className="bg-gray-800/60 border-gray-700">
                    <CardHeader className="pb-3">
                      <div className="flex items-center gap-2">
                        <Badge className="bg-red-500/20 text-red-400 border-red-500/30 text-xs">{item.tool}</Badge>
                        <Badge variant="outline" className="text-gray-400 border-gray-600 text-xs">{item.category}</Badge>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <div>
                        <p className="text-xs text-gray-500 mb-2 uppercase tracking-wide">Title Options (pick one)</p>
                        <div className="space-y-2">
                          {item.titles.map((title, i) => (
                            <div key={i} className="flex items-start justify-between gap-2 bg-gray-900/60 rounded-lg p-2.5 border border-gray-700/50">
                              <p className="text-sm text-white leading-tight">{title}</p>
                              <Button size="sm" variant="ghost" className="text-gray-500 hover:text-white h-6 px-2 shrink-0" onClick={() => copyToClipboard(title, `${item.id}-t${i}`)}>
                                {copiedId === `${item.id}-t${i}` ? <CheckCircle2 className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                              </Button>
                            </div>
                          ))}
                        </div>
                      </div>
                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <p className="text-xs text-gray-500 uppercase tracking-wide">Description Template</p>
                          <Button size="sm" variant="outline" className="border-gray-600 text-gray-400 hover:text-white text-xs gap-1 h-7" onClick={() => copyToClipboard(item.description, item.id)}>
                            {copiedId === item.id ? <CheckCircle2 className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                            {copiedId === item.id ? 'Copied!' : 'Copy'}
                          </Button>
                        </div>
                        <div className="bg-gray-900/60 rounded-lg p-3 border border-gray-700/50">
                          <p className="text-xs text-gray-400 whitespace-pre-line leading-relaxed">{item.description}</p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}

            {/* LinkedIn Content */}
            {socialTab === 'linkedin' && (
              <div className="space-y-4">
                <p className="text-gray-400 text-sm mb-4">LinkedIn posts with edge — still professional, but real. These connect with the corporate crowd AND the hustlers building something. Drop your authentic experience.</p>
                {[
                  {
                    id: 'li-1', tool: 'Platform Overview', category: 'Thought Leadership',
                    text: 'The future of retail trading is autonomous AI — and it\'s already here. Real talk.\n\nI\'ve been using VEDD AI Trading Platform this past month. Here\'s what genuinely surprised me:\n\n1. Chart Analysis: Upload any screenshot. GPT-4o identifies patterns, trend direction, entry/exit levels, and a confidence score — in seconds. The kind of analysis that used to take 30+ minutes.\n\n2. SS AI Engine: 18 HFT strategies run simultaneously on your behalf. The system picks the highest-confluence setup, enters the trade, and manages the trail stop automatically — while you\'re doing other things.\n\n3. Self-Learning Brain: Every completed trade updates a per-pair knowledge model. Win rates, preferred sessions, directional bias — all learned from YOUR actual history.\n\nThis isn\'t a signal service. It\'s an AI system that levels up the more you use it. And it\'s built for people who want to stop leaving money on the table.\n\nIf you\'re in fintech, trading, or just serious about AI applications in finance — worth your time to explore.\n\n🔗 [YOUR LINK]\n\n#FinTech #AI #Trading #MachineLearning #AlgorithmicTrading #Forex #LevelUp',
                  },
                  {
                    id: 'li-2', tool: 'VEDD Brain', category: 'Technology Deep-Dive',
                    text: 'Most trading systems use static rules. VEDD\'s Self-Learning Brain doesn\'t — and that\'s the real differentiator.\n\nHere\'s how it works under the hood:\n\nEvery 5 completed trades, the system auto-retrains. It builds per-pair models that track:\n• Win rate by pair (XAUUSD, GBPUSD, EURUSD, and more)\n• Preferred direction (buy vs sell performance per pair)\n• Session performance — London, New York, Tokyo separately\n• ATR-relative risk tolerance based on real volatility\n• Consecutive loss streak tracking (the stuff that causes traders to fumble)\n\nThe Brain Enforcer then uses this model as a hard filter. If a pair is on a losing streak in the current session, the proposed trade gets blocked before it even reaches the AI engine.\n\nThis is how institutional desks manage risk at scale. VEDD makes it accessible to individual traders who are serious about their bag.\n\nPattern recognition: GPT-4o. Memory layer: the Brain. Together, they compound in value every single trade.\n\n#AI #MachineLearning #AlgorithmicTrading #RiskManagement #FinTech #Innovation #SecureTheBag',
                  },
                  {
                    id: 'li-3', tool: 'Risk Management', category: 'Educational',
                    text: 'Institutional traders have one advantage most retail traders never get: systematic risk management that doesn\'t rely on emotion.\n\nHere\'s how VEDD AI approaches this — and why it matters:\n\nBefore any trade enters the market:\n✅ Brain Enforcer checks pair win rate history\n✅ Volume filter confirms above-average market participation\n✅ News sentiment scans for high-impact events (NFP, FOMC, CPI)\n✅ Session alignment check — London/NY overlap prioritized\n✅ ATR-relative lot sizing prevents oversizing on volatile pairs\n\nWhile a trade is open:\n✅ Multiple trail stop methods (Parabolic SAR, Fixed Pip, Profit Lock %, Stepped Fixed)\n✅ Auto-compounding on win streaks\n✅ Automatic lot reduction on consecutive losses\n\nAfter every 5 trades:\n✅ Brain retrains with new performance data\n✅ Losing pairs get flagged for temporary avoidance\n\nThis is a 14+ point risk framework running on autopilot. The same logic powers the 14-point AI Second Opinion for manual traders.\n\nSystematic edge, not luck. That\'s how you secure the bag long-term.\n\n🔗 [YOUR LINK]\n\n#RiskManagement #Trading #AlgorithmicTrading #FinTech #AI #Investing #SecureTheBag',
                  },
                ].map(post => (
                  <Card key={post.id} className="bg-gray-800/60 border-gray-700">
                    <CardHeader className="pb-3">
                      <div className="flex items-center gap-2">
                        <Badge className="bg-sky-500/20 text-sky-400 border-sky-500/30 text-xs">{post.tool}</Badge>
                        <Badge variant="outline" className="text-gray-400 border-gray-600 text-xs">{post.category}</Badge>
                        <Button size="sm" variant="outline" className="border-gray-600 text-gray-400 hover:text-white text-xs gap-1 h-7 ml-auto" onClick={() => copyToClipboard(post.text, post.id)}>
                          {copiedId === post.id ? <CheckCircle2 className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                          {copiedId === post.id ? 'Copied!' : 'Copy Post'}
                        </Button>
                      </div>
                    </CardHeader>
                    <CardContent>
                      <div className="bg-gray-900/60 rounded-lg p-4 border border-gray-700/50">
                        <p className="text-sm text-gray-300 whitespace-pre-line leading-relaxed">{post.text}</p>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Compensation Section */}
        <Card className="mb-8 bg-gradient-to-r from-green-900/30 to-gray-900 border-green-500/30">
          <CardHeader>
            <CardTitle className="text-xl flex items-center gap-3">
              <Award className="w-6 h-6 text-green-400" />
              Compensation & Perks
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid md:grid-cols-3 gap-6">
              <div className="text-center p-4 bg-gray-800/50 rounded-lg">
                <div className="w-12 h-12 mx-auto mb-3 rounded-full bg-green-500/20 flex items-center justify-center">
                  <TrendingUp className="w-6 h-6 text-green-400" />
                </div>
                <h4 className="font-semibold text-gray-200 mb-1">Base Compensation</h4>
                <p className="text-sm text-gray-400">{compensationInfo.base}</p>
              </div>
              <div className="text-center p-4 bg-gray-800/50 rounded-lg">
                <div className="w-12 h-12 mx-auto mb-3 rounded-full bg-amber-500/20 flex items-center justify-center">
                  <Target className="w-6 h-6 text-amber-400" />
                </div>
                <h4 className="font-semibold text-gray-200 mb-1">Performance Incentives</h4>
                <p className="text-sm text-gray-400">{compensationInfo.incentives}</p>
              </div>
              <div className="text-center p-4 bg-gray-800/50 rounded-lg">
                <div className="w-12 h-12 mx-auto mb-3 rounded-full bg-purple-500/20 flex items-center justify-center">
                  <Sparkles className="w-6 h-6 text-purple-400" />
                </div>
                <h4 className="font-semibold text-gray-200 mb-1">Additional Perks</h4>
                <ul className="text-sm text-gray-400">
                  {compensationInfo.perks.map((perk, idx) => (
                    <li key={idx}>• {perk}</li>
                  ))}
                </ul>
              </div>
            </div>
          </CardContent>
        </Card>

        {showCertificate && (
          <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-4 overflow-y-auto">
            <Card className="max-w-3xl w-full bg-gradient-to-br from-amber-900/50 to-gray-900 border-amber-500/50 my-8">
              <CardContent className="p-8">
                <div className="text-center mb-6">
                  <div className="w-20 h-20 mx-auto mb-4 rounded-full bg-amber-500/20 flex items-center justify-center">
                    <Trophy className="w-10 h-10 text-amber-400" />
                  </div>
                  <Badge className="mb-4 bg-amber-500/20 text-amber-400 border-amber-500/30">
                    Certificate of Completion
                  </Badge>
                  <h2 className="text-3xl font-bold mb-2">Congratulations!</h2>
                  <p className="text-xl text-gray-300 mb-2">{user?.fullName || user?.username || 'Trader'}</p>
                  <p className="text-sm italic text-amber-400/80">Vous Etes Des Dieux</p>
                </div>

                {certification ? (
                  <>
                    <div className="bg-gray-800/50 rounded-lg p-4 mb-6">
                      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-center">
                        <div>
                          <div className="text-2xl font-bold text-amber-400">{certification.modulesCompleted}</div>
                          <div className="text-xs text-gray-400">Modules</div>
                        </div>
                        <div>
                          <div className="text-2xl font-bold text-amber-400">{certification.finalScore}%</div>
                          <div className="text-xs text-gray-400">Score</div>
                        </div>
                        <div>
                          <div className="text-2xl font-bold text-amber-400">{certification.veddTokenBalance}</div>
                          <div className="text-xs text-gray-400">VEDD Tokens</div>
                        </div>
                        <div>
                          <div className="text-2xl font-bold text-green-400">
                            <Shield className="w-6 h-6 inline" />
                          </div>
                          <div className="text-xs text-gray-400">Verified</div>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-4 mb-6">
                      <div className="flex items-center justify-between bg-gray-800/30 rounded-lg p-3">
                        <div>
                          <div className="text-sm text-gray-400">Certificate Number</div>
                          <div className="font-mono text-amber-400">{certification.certificateNumber}</div>
                        </div>
                        <Button 
                          variant="outline" 
                          size="sm"
                          onClick={copyVerificationLink}
                          className="gap-2"
                        >
                          <Copy className="w-4 h-4" />
                          Copy Link
                        </Button>
                      </div>

                      {certification.certificateImageUrl && (
                        <div className="text-center">
                          <img 
                            src={certification.certificateImageUrl} 
                            alt="Certificate" 
                            className="max-w-full rounded-lg border border-amber-500/30 mx-auto"
                            style={{ maxHeight: '200px' }}
                          />
                          <Button
                            variant="outline"
                            size="sm"
                            className="mt-2 gap-2"
                            onClick={() => {
                              const link = document.createElement('a');
                              link.href = certification.certificateImageUrl!;
                              link.download = `VEDD-Ambassador-${certification.certificateNumber}.png`;
                              link.click();
                            }}
                          >
                            <Download className="w-4 h-4" />
                            Download Certificate
                          </Button>
                        </div>
                      )}
                    </div>

                    <Separator className="my-6" />

                    <div className="space-y-4">
                      <h3 className="text-lg font-semibold flex items-center gap-2">
                        <Wallet className="w-5 h-5 text-purple-400" />
                        NFT & Token Rewards
                      </h3>

                      {!certification.solanaWalletAddress ? (
                        <div className="bg-purple-900/20 rounded-lg p-4 border border-purple-500/30">
                          <p className="text-sm text-gray-400 mb-3">
                            Connect your Solana wallet to receive your Ambassador NFT and claim your VEDD tokens.
                          </p>
                          <div className="flex gap-2">
                            <Input
                              placeholder="Enter Solana wallet address..."
                              value={walletAddress}
                              onChange={(e) => setWalletAddress(e.target.value)}
                              className="flex-1"
                            />
                            <Button 
                              onClick={handleConnectWallet}
                              disabled={connectWalletMutation.isPending}
                              className="bg-purple-600 hover:bg-purple-700"
                            >
                              {connectWalletMutation.isPending ? 'Connecting...' : 'Connect'}
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          <div className="flex items-center justify-between bg-green-900/20 rounded-lg p-3 border border-green-500/30">
                            <div>
                              <div className="text-sm text-gray-400">Connected Wallet</div>
                              <div className="font-mono text-sm text-green-400 truncate max-w-xs">
                                {certification.solanaWalletAddress}
                              </div>
                            </div>
                            <CheckCircle2 className="w-5 h-5 text-green-400" />
                          </div>

                          <div className="grid grid-cols-2 gap-3">
                            <Card className="bg-gray-800/50 border-gray-700">
                              <CardContent className="p-4">
                                <div className="flex items-center gap-2 mb-2">
                                  <Coins className="w-5 h-5 text-amber-400" />
                                  <span className="font-semibold">VEDD Tokens</span>
                                </div>
                                <div className="text-2xl font-bold text-amber-400 mb-2">
                                  {certification.veddTokenBalance}
                                </div>
                                {certification.veddTokenClaimed ? (
                                  <Badge variant="outline" className="text-green-400 border-green-500/30">
                                    Claimed
                                  </Badge>
                                ) : (
                                  <Button
                                    size="sm"
                                    onClick={() => claimTokensMutation.mutate()}
                                    disabled={claimTokensMutation.isPending}
                                    className="w-full bg-amber-600 hover:bg-amber-700"
                                  >
                                    {claimTokensMutation.isPending ? 'Claiming...' : 'Claim Tokens'}
                                  </Button>
                                )}
                              </CardContent>
                            </Card>

                            <Card className="bg-gray-800/50 border-gray-700">
                              <CardContent className="p-4">
                                <div className="flex items-center gap-2 mb-2">
                                  <Sparkles className="w-5 h-5 text-purple-400" />
                                  <span className="font-semibold">NFT Certificate</span>
                                </div>
                                {certification.nftMintAddress ? (
                                  <>
                                    <div className="text-sm text-gray-400 mb-2">Minted</div>
                                    <a
                                      href={`https://solscan.io/token/${certification.nftMintAddress}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-purple-400 hover:text-purple-300 text-sm flex items-center gap-1"
                                    >
                                      View on Solscan
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  </>
                                ) : (
                                  <>
                                    <div className="text-sm text-gray-400 mb-2">Coming Soon</div>
                                    <Badge variant="outline" className="text-gray-400 border-gray-500/30">
                                      Pending Mint
                                    </Badge>
                                  </>
                                )}
                              </CardContent>
                            </Card>
                          </div>
                        </div>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="text-center">
                    <p className="text-gray-400 mb-6">
                      You have completed all training modules! Claim your digital certificate and NFT now.
                    </p>
                    <Button
                      onClick={handleClaimCertification}
                      disabled={issueCertificationMutation.isPending || !isComplete}
                      className="bg-amber-600 hover:bg-amber-700 gap-2"
                    >
                      {issueCertificationMutation.isPending ? (
                        'Issuing Certificate...'
                      ) : (
                        <>
                          <Award className="w-5 h-5" />
                          Claim Ambassador Certification
                        </>
                      )}
                    </Button>
                  </div>
                )}

                <div className="flex gap-4 justify-center mt-6">
                  <Button 
                    variant="outline" 
                    onClick={() => setShowCertificate(false)}
                    data-testid="button-close-certificate"
                  >
                    Close
                  </Button>
                  <Link href="/social-hub">
                    <Button className="bg-amber-600 hover:bg-amber-700">
                      Start Promoting
                    </Button>
                  </Link>
                </div>
              </CardContent>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
