/**
 * ambassador-practice.ts — PRACTICE manifest for Ambassador Training.
 *
 * For every lesson: one hands-on ACTION (do the work, practice teaching
 * it — ambassadors learn in order to duplicate and teach others) and a
 * 3-question TEST-OUT quiz answerable from that lesson's own content.
 *
 * Rules baked in: phone-doable actions, trading practice is paper /
 * shadow / demo only (never live money), no profit promises or earnings
 * claims anywhere, plain language throughout.
 */

export interface PracticeQuizQuestion {
  q: string;
  choices: string[];
  answer: number;
  why: string;
}

export interface LessonPractice {
  actionTitle: string;
  actionSteps: string[];
  actionMinutes: number;
  quiz: PracticeQuizQuestion[];
}

export const AMBASSADOR_PRACTICE: Record<string, LessonPractice> = {
  "intro-1": {
    actionTitle: "Teach It Back: Your 60-Second VEDD Explainer",
    actionSteps: [
      "Open AI Trading Vault and find the chart analysis upload — know the exact taps before you teach anyone else.",
      "Record a 60-90 second voice or video note explaining what AI Trading Vault is, like you are teaching a brand-new member: a chart analysis platform with AI pattern recognition, EA generation, a marketplace, and social trading.",
      "In the same note, name the markets it serves (Forex, Stocks, Crypto, Futures, Indices) and the platforms it works with (MT5, TradingView, TradeLocker, NinjaTrader 8).",
      "Listen back once. If a total beginner would not get it, re-record it simpler — plain words win.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "What is AI Trading Vault at its core?",
        choices: [
          "A broker that holds your money and trades for you",
          "A social media app",
          "A crypto exchange",
          "A chart analysis platform with AI tools for technical market insights",
        ],
        answer: 3,
        why: "The lesson defines it as a cutting-edge chart analysis platform with intuitive tools for technical market insights.",
      },
      {
        q: "Which of these is a feature named in the lesson?",
        choices: [
          "Expert Advisor (EA) generation",
          "Tax preparation",
          "Sports betting picks",
          "Music streaming",
        ],
        answer: 0,
        why: "The lesson lists AI-powered chart analysis, EA generation, marketplace, and social trading as features.",
      },
      {
        q: "The Futures AI Live Feed posts live BUY/SELL signals for which instruments?",
        choices: [
          "Only EUR/USD",
          "Only Bitcoin",
          "NQ, ES, YM, GC, and CL",
          "Only company stocks",
        ],
        answer: 2,
        why: "The lesson says the scanner watches NQ, ES, YM, GC, CL every 2 minutes and posts signals with entry, SL, TP, and a confidence score.",
      },
    ],
  },
  "intro-2": {
    actionTitle: "The Lunch-Break Pitch",
    actionSteps: [
      "Write a 3-sentence pitch aimed at a part-time trader with a full-time job, built on the lesson's value props: hours of manual analysis done in seconds, and EA code generated with no coding.",
      "Open the app, upload any chart, and time how long the AI analysis takes — feel the time-savings claim yourself before you say it to anyone.",
      "Record a 60-second teach-back covering all three value props: time savings, no coding required, and the marketplace where members publish strategies for others to subscribe to.",
      "Check your pitch: it should sell time and tools, never income. Cut any line that sounds like a money promise.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "According to the lesson, how long does manual chart analysis usually take compared to the AI?",
        choices: [
          "About the same — a few seconds",
          "The lesson does not compare times",
          "5 minutes manually, versus an hour with the AI",
          "30-60 minutes manually, versus seconds with the AI",
        ],
        answer: 3,
        why: "The Time Savings key point says what used to take 30-60 minutes of manual analysis now happens in seconds.",
      },
      {
        q: "What does 'No Coding Required' mean in this lesson?",
        choices: [
          "The platform has no settings to learn",
          "You never need a computer",
          "You can generate professional MT5 Expert Advisors without writing a single line of code",
          "Charts are drawn for you by hand",
        ],
        answer: 2,
        why: "The lesson says you can generate professional MT5 Expert Advisors without writing code — the AI does the heavy lifting.",
      },
      {
        q: "In the lesson's example, how did the part-time trader fit the Vault around a full-time job?",
        choices: [
          "By quitting the job to trade",
          "By only trading on weekends",
          "By letting a friend trade the account",
          "By using AI analysis during lunch breaks to spot setups, then trading after work",
        ],
        answer: 3,
        why: "The example says the trader used AI analysis during lunch breaks and placed trades after work, saving 2+ hours daily.",
      },
    ],
  },
  "platforms-1": {
    actionTitle: "Platform Tour on Your Phone",
    actionSteps: [
      "Open TradingView free in your phone browser and pull up any price chart — no download, no cost.",
      "Take a screenshot of that chart and upload it to AI Trading Vault for analysis, so you have done the exact flow you will teach.",
      "Write the lesson's analogy in your own words: a trading platform is to markets what a banking app is to your money.",
      "Record a 60-second teach-back: what a trading platform does (view charts, place buy/sell orders, manage trades) and why the platform choice is not a big deal — they all show the same market data.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "What do trading platforms let you do?",
        choices: [
          "View price charts, place buy/sell orders, and manage your trades",
          "Print money when markets are closed",
          "Skip learning charts entirely",
          "Message other traders only",
        ],
        answer: 0,
        why: "The lesson says platforms connect you to financial markets so you can view charts, place orders, and manage trades.",
      },
      {
        q: "Do MT5, TradingView, and TradeLocker show different market data?",
        choices: [
          "Yes — each one invents its own prices",
          "The lesson says the data is delayed by a day",
          "Only TradingView shows real data",
          "No — each has unique features, but they all show the same market data",
        ],
        answer: 3,
        why: "The lesson says each platform has unique features, but they all show the same market data and charts look the same.",
      },
      {
        q: "What does the lesson say about the cost of getting started on these platforms?",
        choices: [
          "All of them require a paid plan",
          "Only one of them is free",
          "You must pay a broker first",
          "All three major platforms offer free versions, so you can start learning without any cost",
        ],
        answer: 3,
        why: "The Free to Start key point says all three major platforms offer free versions.",
      },
    ],
  },
  "platforms-2": {
    actionTitle: "Learn the MT5 Map — and the EA Safety Rule",
    actionSteps: [
      "If you have MT5, open it on a demo account only. If not, use the lesson plus a chart screenshot and walk the steps on paper.",
      "Find where Expert Advisors live and where you would see automated trading — note the exact taps like you will teach them.",
      "Record a 60-90 second teach-back with three facts: MT5 is by MetaQuotes, it is the most popular platform for Forex, and EAs can trade 24/7 on your rules.",
      "End your teach-back with the safety rule from the lesson's example: only use EAs from trusted sources, because an unknown EA once made unauthorized trades and drained an account.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "Who created MetaTrader 5?",
        choices: [
          "TradingView",
          "NinjaTrader",
          "Your broker",
          "MetaQuotes",
        ],
        answer: 3,
        why: "The lesson says MT5 was created by MetaQuotes and is used by millions of traders globally.",
      },
      {
        q: "What can Expert Advisors (EAs) do on MT5?",
        choices: [
          "Trade for you 24/7 based on your rules",
          "Guarantee your account grows",
          "Remove the need for a broker",
          "Predict news events",
        ],
        answer: 0,
        why: "The Automated Trading key point says EAs can trade for you 24/7 based on your rules, and AI Trading Vault generates them automatically.",
      },
      {
        q: "What is the lesson from the example about downloading an EA from an unknown source?",
        choices: [
          "Unknown EAs are always faster",
          "It worked out fine in the end",
          "The EA made unauthorized trades and depleted the account — always use trusted sources",
          "You should download more EAs to compare",
        ],
        answer: 2,
        why: "The example warns that an EA from an unknown source made unauthorized trades, so only use trusted sources with transparent, reviewable code.",
      },
    ],
  },
  "platforms-3": {
    actionTitle: "Community Learning Lap on TradingView",
    actionSteps: [
      "Open TradingView in your browser and find one public chart idea posted by an experienced trader.",
      "Write down one pattern or level they pointed out, in plain words.",
      "Screenshot the same chart and run it through AI Trading Vault analysis.",
      "Write two sentences comparing the community post with the AI read — where they agreed and where they differed — like you would explain it to a new member.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "How do you access TradingView?",
        choices: [
          "Only as desktop software you must install",
          "Only on iPhone",
          "Only through a broker's office",
          "Directly in your browser — no software download required",
        ],
        answer: 3,
        why: "The lesson says TradingView works directly in your browser with no download, on any device.",
      },
      {
        q: "What is TradingView's community like, per the lesson?",
        choices: [
          "About 1,000 users, mostly bots",
          "There is no community feature",
          "50+ million users sharing chart ideas, strategies, and market commentary",
          "Only professional firms can post",
        ],
        answer: 2,
        why: "The Community Learning key point says 50+ million users share ideas, strategies, and commentary.",
      },
      {
        q: "What does TradingView's pricing look like?",
        choices: [
          "Paid only, no free option",
          "You pay per chart you view",
          "Free forever with every feature",
          "Free tier with basic features, and paid plans for advanced tools",
        ],
        answer: 3,
        why: "The lesson says TradingView offers a free tier with basic features and paid plans for advanced tools.",
      },
    ],
  },
  "platforms-4": {
    actionTitle: "Teach-Back: Prop Firms and TradeLocker",
    actionSteps: [
      "Write down what a prop firm is in one plain sentence, using the lesson's tip: prop firms give traders capital to trade with.",
      "Record a 60-90 second teach-back: TradeLocker is a modern platform built for prop trading firms and funded traders, with a clean interface made for quick execution.",
      "In the same note, explain how AI Trading Vault signals reach TradeLocker — directly, via webhooks — and that TradingView charts are built in.",
      "Finish with the lesson's example: why a clean, fast interface matters during news events (catching a move vs missing it).",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "TradeLocker is designed mainly for whom?",
        choices: [
          "Prop trading firms and funded traders",
          "Day-one beginners only",
          "Banks and governments",
          "Crypto miners",
        ],
        answer: 0,
        why: "The lesson says TradeLocker is designed for prop trading firms and is popular with funded traders and prop firm participants.",
      },
      {
        q: "How does AI Trading Vault send trading signals to TradeLocker?",
        choices: [
          "By email once a day",
          "It cannot send signals",
          "By text message",
          "By webhook — signals are sent directly for automated entries and exits",
        ],
        answer: 3,
        why: "The Webhook Integration key point says AI Trading Vault sends signals directly to TradeLocker via webhooks.",
      },
      {
        q: "Which charting is integrated directly inside TradeLocker?",
        choices: [
          "Hand-drawn charts",
          "Only line charts from the broker",
          "No charts at all",
          "TradingView charts",
        ],
        answer: 3,
        why: "The lesson says TradeLocker offers integrated TradingView charts for advanced analysis.",
      },
    ],
  },
  "platforms-5": {
    actionTitle: "Run the Workflow Yourself",
    actionSteps: [
      "Take a screenshot of any chart from any platform — even a photo of a screen works.",
      "Upload it to AI Trading Vault and read the AI analysis: patterns, trends, and key levels.",
      "Find the Generate step and note the three output paths: MT5 EA code, NinjaScript for NinjaTrader 8, or webhooks for TradeLocker.",
      "Write the workflow from memory in order — Upload, Analyze, Generate, Stream/Connect, Trade — then record a 60-second teach-back of it. Practice only: applying insights on a live account is the member's own later decision, not part of this drill.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "What is the first step of the workflow?",
        choices: [
          "Connect a broker",
          "Place a trade",
          "Generate an EA",
          "Take a screenshot of your chart and upload it to AI Trading Vault",
        ],
        answer: 3,
        why: "The lesson's workflow starts with Upload: screenshot your chart from any platform and upload it.",
      },
      {
        q: "How does AI Trading Vault receive charts from these platforms?",
        choices: [
          "It requires special software installation",
          "It only works with one specific platform",
          "Users upload screenshots, or use the MT5 EA for live data",
          "Charts sync automatically with no user action",
        ],
        answer: 2,
        why: "Charts arrive by screenshot upload from any platform, or streamed live through the MT5 Chart Data EA.",
      },
      {
        q: "What is special about the Tradovate connection for futures traders?",
        choices: [
          "It only shows delayed prices",
          "It replaces the need for charts",
          "It works only on desktop",
          "You connect Tradovate directly — live balance, drawdown gauge, and trade execution without leaving VEDD",
        ],
        answer: 3,
        why: "The lesson says futures traders connect Tradovate directly for live balance, drawdown tracking, and execution inside VEDD.",
      },
    ],
  },
  "platforms-6": {
    actionTitle: "Match the Trader to the Platform",
    actionSteps: [
      "Write three mini-profiles: a Forex trader who wants automation, a learner who wants community and multi-market charts, and a futures prop firm trader.",
      "Match each profile to a platform from the lesson — MT5, TradingView, or Tradovate + NinjaTrader 8 — with a one-line reason for each.",
      "Add the lesson's combo move: TradingView for analysis plus MT5 or NinjaTrader for execution.",
      "Record a 60-second teach-back that ends with the reassurance from the tips: there is no wrong choice — start with what feels comfortable.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "Which platform is the best fit for a Forex trader who wants automated trading with EAs?",
        choices: [
          "TradingView",
          "TradeLocker",
          "MT5",
          "None of them support EAs",
        ],
        answer: 2,
        why: "The lesson says MT5 is best for Forex traders who want automated trading (EAs) and broker integration.",
      },
      {
        q: "Which platform is best for visual analysis, community learning, and multi-market coverage?",
        choices: [
          "TradingView",
          "MT5",
          "TradeLocker",
          "A spreadsheet",
        ],
        answer: 0,
        why: "The lesson names TradingView best for visual analysis, community learning, and multi-market coverage.",
      },
      {
        q: "Can a trader use more than one platform?",
        choices: [
          "No — you must pick one forever",
          "Only if you pay for all of them",
          "Yes — for example TradingView for analysis and MT5 or NinjaTrader for execution",
          "Only prop firm traders can",
        ],
        answer: 2,
        why: "The lesson says many traders use multiple platforms, like TradingView for analysis and MT5 or NinjaTrader for execution.",
      },
    ],
  },
  "features-1": {
    actionTitle: "Upload and Read a Real Analysis",
    actionSteps: [
      "Screenshot any chart and upload it to AI Trading Vault for analysis.",
      "In the result, find three things: the pattern identified, the entry/exit points with price levels, and the risk/reward calculation.",
      "Write down which timeframes the multi-timeframe analysis combines: M15, H1, H4, D1.",
      "Record a 60-second walkthrough of the result like you are showing a brand-new member — this is the demo you will repeat in your videos.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "How many chart patterns can the pattern recognition identify?",
        choices: [
          "About 5",
          "It does not identify patterns",
          "Only head and shoulders",
          "20+ chart patterns",
        ],
        answer: 3,
        why: "The lesson says pattern recognition identifies 20+ chart patterns.",
      },
      {
        q: "Which timeframes does multi-timeframe analysis combine?",
        choices: [
          "M1 and M5 only",
          "Weekly and monthly only",
          "M15, H1, H4, and D1",
          "Whatever the broker chooses",
        ],
        answer: 2,
        why: "The lesson says multi-timeframe analysis combines signals from M15, H1, H4, and D1.",
      },
      {
        q: "What does the analysis give you for trade planning?",
        choices: [
          "Entry/exit points with specific price levels and risk/reward calculations",
          "A promise that the trade will win",
          "Someone else's account balance",
          "Only a buy or sell word with no levels",
        ],
        answer: 0,
        why: "The lesson lists entry/exit points with specific price levels and risk/reward calculations for trade planning.",
      },
    ],
  },
  "features-1b": {
    actionTitle: "Confidence Check Drill",
    actionSteps: [
      "Run two chart analyses: one on a clean trending chart and one on a messy, sideways chart.",
      "Compare the two confidence percentages and write down which factors from the lesson likely drove each score — pattern confluence, indicator agreement, support/resistance alignment, volume confirmation, timeframe agreement.",
      "Check whether the timeframe rule applied: when 60%+ of timeframes agree on direction, the AI adds a +10% boost.",
      "Record a teach-back that says it plainly: confidence measures how much evidence lines up — it is NOT a prediction of profit, and risk management is still essential.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "What does the AI confidence percentage actually measure?",
        choices: [
          "The chance the trade is guaranteed to profit",
          "How popular the pair is",
          "How much money you will make",
          "How strongly the analysis supports the recommendation — signal quality, not a profit prediction",
        ],
        answer: 3,
        why: "The lesson's tips stress that confidence is NOT a prediction of profit — it measures signal quality and how many factors align.",
      },
      {
        q: "What happens when 60% or more of the analyzed timeframes agree on direction?",
        choices: [
          "The analysis is rejected",
          "Confidence is reduced by 10%",
          "The AI adds a +10% confidence boost",
          "Nothing changes",
        ],
        answer: 2,
        why: "The Timeframe Agreement key point says 60%+ agreement adds a 10% confidence boost; conflicting timeframes reduce the score.",
      },
      {
        q: "Which percentage range counts as High confidence?",
        choices: [
          "40-55%",
          "56-74%",
          "75-95%",
          "100% only",
        ],
        answer: 2,
        why: "The lesson converts the labels to percentages: Low 40-55%, Medium 56-74%, High 75-95%.",
      },
    ],
  },
  "features-1c": {
    actionTitle: "Place the Stop on Paper",
    actionSteps: [
      "Run a chart analysis (paper exercise only) and pick the pattern the AI found.",
      "Using the lesson's rules, mark where the stop loss belongs: for a Double Bottom, below the second low; for a Head and Shoulders, above the right shoulder.",
      "Mark the entry and stop on a screenshot, then check the plan against the take profit: the lesson wants at least a 1:2 risk-reward.",
      "Write the two rules you will teach every member: never trade without a stop loss, and never move a stop further away from entry.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "For a Double Bottom pattern, where does the stop loss go?",
        choices: [
          "Above the neckline",
          "There is no stop for this pattern",
          "Exactly at the entry price",
          "Below the second low",
        ],
        answer: 3,
        why: "The Pattern-Based SL key point says for a Double Bottom, the SL goes below the second low — the pattern's invalidation point.",
      },
      {
        q: "Why do longer timeframes (H4, D1) typically have wider stop losses?",
        choices: [
          "Because the AI makes mistakes on higher timeframes",
          "Because higher timeframes are more profitable",
          "To account for normal price fluctuation and avoid getting stopped out by noise",
          "Stop distance is always the same on every timeframe",
        ],
        answer: 2,
        why: "The lesson says H4/D1 stops are wider (50-150 pips) to account for normal price fluctuation, while M15/H1 stops are tighter.",
      },
      {
        q: "What may the AI suggest if a stop loss would be too wide to keep at least a 1:2 risk-reward?",
        choices: [
          "Removing the stop loss",
          "Doubling the position size",
          "Waiting for a better entry",
          "Moving the take profit closer no matter what",
        ],
        answer: 2,
        why: "The Risk-Reward Alignment key point says if the SL would be too wide, the AI may suggest waiting for better entry.",
      },
    ],
  },
  "features-2": {
    actionTitle: "Generate Your First EA (Look, Don't Launch)",
    actionSteps: [
      "Run any chart analysis, then use the one-click EA generation from that analysis.",
      "Open the generated code and find the risk management section — you are proving to yourself the code is real and reviewable, not a black box.",
      "Note the three supported outputs: MT5, TradingView Pine Script, and TradeLocker, plus the customizable parameters.",
      "Record a 60-second teach-back: no coding knowledge is required, and the flow is analysis first, code second. Stop at generating and reading — installing it on a live account is not part of this drill.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "EA code is generated from what?",
        choices: [
          "A blank template with no analysis",
          "Only from the marketplace",
          "A coding exam you must pass first",
          "Any chart analysis — one click from the analysis",
        ],
        answer: 3,
        why: "The lesson says there is one-click EA code generation from any analysis.",
      },
      {
        q: "Which platforms does EA generation support?",
        choices: [
          "MT5 only",
          "Excel spreadsheets",
          "Only a web browser",
          "MT5, TradingView Pine Script, and TradeLocker",
        ],
        answer: 3,
        why: "The lesson lists MT5, TradingView Pine Script, and TradeLocker as supported outputs.",
      },
      {
        q: "What does the generated code include?",
        choices: [
          "Proper risk management and customizable parameters for your trading style",
          "A guarantee the strategy will win",
          "Other traders' account logins",
          "Nothing — it is an empty file",
        ],
        answer: 0,
        why: "The lesson says the code includes proper risk management and customizable parameters.",
      },
    ],
  },
  "features-3": {
    actionTitle: "Map the Marketplace and Social Hub",
    actionSteps: [
      "Open the EA Marketplace and find one strategy listing — note what a buyer sees before subscribing.",
      "Open the Social Hub and find where you follow traders and share analyses.",
      "Find the referral program and one achievement in the achievement system.",
      "Draft a 3-line post inviting a friend to look at the Social Hub — features only, no income claims of any kind.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "What is the EA Marketplace for?",
        choices: [
          "Buying and selling strategies",
          "Booking flights",
          "Chatting with support only",
          "Storing chart screenshots",
        ],
        answer: 0,
        why: "The lesson lists an EA Marketplace for buying and selling strategies.",
      },
      {
        q: "What can you do in the Social Hub?",
        choices: [
          "Only read the news",
          "Watch movies",
          "File your taxes",
          "Follow traders and share analyses",
        ],
        answer: 3,
        why: "The lesson says the Social Hub is for following traders and sharing analyses.",
      },
      {
        q: "What does the referral program let members earn?",
        choices: [
          "Credits",
          "A company car",
          "Free broker licenses",
          "Nothing — it is just a link",
        ],
        answer: 0,
        why: "The lesson lists a referral program for earning credits, alongside an achievement system for gamified progress.",
      },
    ],
  },
  "features-4": {
    actionTitle: "Test a Webhook Safely",
    actionSteps: [
      "Get a free test endpoint (the lesson names webhook.site) so you can watch a test payload arrive.",
      "Set up a webhook in AI Trading Vault pointed at that test endpoint only — nothing live.",
      "Fire the test and confirm the payload lands; write down the trigger types from the lesson: chart analysis completion, multi-timeframe synthesis, MT5 trade signals, or manual.",
      "Record a teach-back on the MT5 Trade Copier — an EA that monitors your MT5 trades and relays them to other platforms — and note that one API token authenticates both features.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "Which of these is a webhook trigger named in the lesson?",
        choices: [
          "Chart analysis completion",
          "A follower liking your post",
          "Your phone battery getting low",
          "Market holidays",
        ],
        answer: 0,
        why: "The lesson lists triggers including chart analysis completion, multi-timeframe synthesis, MT5 trade signals, and manual triggers.",
      },
      {
        q: "What does the MT5 Trade Copier do?",
        choices: [
          "Copies your photos to MT5",
          "It backs up your computer",
          "It trades on its own with no rules",
          "An EA monitors your MT5 trades and relays them to other platforms",
        ],
        answer: 3,
        why: "The lesson says the MT5 Trade Copier EA monitors your MT5 trades and relays them to other platforms.",
      },
      {
        q: "How do the webhook system and the trade copier authenticate?",
        choices: [
          "With your email password",
          "No authentication at all",
          "API tokens — the same token works for both features",
          "A phone call to support",
        ],
        answer: 2,
        why: "The lesson says API tokens authenticate your EAs securely, and the same token works for both features.",
      },
    ],
  },
  "features-5": {
    actionTitle: "Walk the Chart Data EA Setup Page",
    actionSteps: [
      "Open the dedicated setup page at /mt5-chart-data and read the full setup guide there.",
      "Write the setup steps in order as you would teach them: visit the page, create a token, download the EA, configure it in MT5.",
      "Sort the settings into two lists: ANALYZE_* settings (which timeframes send data to the AI) and TRADE_ON_* settings (which chart timeframes can execute trades).",
      "Find the Connected Pairs display on the Dashboard and note what it shows: active connections with prices, hourly breakouts, and volume.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "What does the Chart Data EA send to AI Trading Vault?",
        choices: [
          "Only your account password",
          "Nothing — it only receives",
          "Screenshots once a week",
          "Live price data — OHLCV candles plus indicators like RSI, MACD, ATR, Bollinger Bands, and Moving Averages",
        ],
        answer: 3,
        why: "The lesson says the EA sends OHLCV candle data plus technical indicators from your broker's actual price feed.",
      },
      {
        q: "What do the ANALYZE_* settings control?",
        choices: [
          "Which timeframes send data to the AI for multi-timeframe analysis",
          "Which days the EA can trade",
          "Your account leverage",
          "The color of your charts",
        ],
        answer: 0,
        why: "The lesson says ANALYZE_* settings control which timeframes (M5, M15, H1, H4, D1, W1) send data to the AI.",
      },
      {
        q: "Where can you view all active MT5 connections with prices and hourly breakouts?",
        choices: [
          "In your email inbox",
          "On the marketplace page",
          "Only inside MT5 itself",
          "The Connected Pairs display on the Dashboard",
        ],
        answer: 3,
        why: "The lesson says the Connected Pairs Display on the Dashboard shows all active MT5 connections with prices, hourly breakouts, and volume.",
      },
    ],
  },
  "features-5b": {
    actionTitle: "Set a Session Schedule",
    actionSteps: [
      "On paper or in the EA settings (demo only), set a trading window of UTC 8-20 and say out loud what it covers: the London and New York sessions.",
      "Set the day toggles for a Forex week: trading days on, Sunday and Saturday off, per the lesson's tips.",
      "Write one sentence on why this helps: it avoids low-liquidity overnight sessions.",
      "Record a teach-back showing a session-based setup — for example, how an Asian-session trader's hours would differ from a London/New York trader's.",
    ],
    actionMinutes: 8,
    quiz: [
      {
        q: "What does the Trading Hours Filter control?",
        choices: [
          "Exactly when the EA is allowed to trade — start hour, end hour, and which days of the week",
          "When the markets are open worldwide",
          "Your broker's office hours",
          "When you receive emails",
        ],
        answer: 0,
        why: "The lesson says the filter lets you set Start Hour and End Hour in UTC and enable or disable each day of the week.",
      },
      {
        q: "The trading hours are set in which timezone?",
        choices: [
          "Your phone's local time",
          "The broker picks it",
          "New York time",
          "UTC",
        ],
        answer: 3,
        why: "The lesson is titled Trading Hours Filter (UTC) — you set Start Hour and End Hour in UTC, e.g. 8-20 for the London/NY overlap.",
      },
      {
        q: "What is the filter especially useful for avoiding?",
        choices: [
          "Weekends with family",
          "Chart analysis",
          "Winning trades",
          "Low-liquidity overnight sessions",
        ],
        answer: 3,
        why: "The lesson says the filter is useful for avoiding low-liquidity overnight sessions and perfect for session-based strategies.",
      },
    ],
  },
  "features-6": {
    actionTitle: "Set the News Shield",
    actionSteps: [
      "Open the EA news filter settings (or write the plan on paper) and find the four sub-categories: impact level, timing, sentiment, and event type.",
      "Set the lesson's default shield: Block on HIGH Impact News on, pause 30 minutes before news, resume 15 minutes after.",
      "List the event types you can block individually: NFP, FOMC/Fed decisions, CPI/inflation, GDP, interest rate decisions, employment data.",
      "Record a teach-back on the Close Open Trades Before News option — what it protects and why it is optional.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "What are the default timing settings around news?",
        choices: [
          "Pause 5 minutes before, resume immediately",
          "There are no timing settings",
          "Pause a full day before every event",
          "Pause 30 minutes before news, resume 15 minutes after",
        ],
        answer: 3,
        why: "The lesson's timing settings default to 30 minutes before news to pause trading and 15 minutes after to resume.",
      },
      {
        q: "Which events do the tips call out as the most important to block?",
        choices: [
          "NFP and FOMC",
          "Sports results",
          "Weather reports",
          "Company logo changes",
        ],
        answer: 0,
        why: "The tips emphasize NFP and FOMC as the most important to block, and Block on HIGH Impact News is on by default.",
      },
      {
        q: "What does the 'Min Absolute Score' sentiment setting do?",
        choices: [
          "Blocks every trade during news",
          "Picks the news channel to watch",
          "Measures your account balance",
          "Sets a 0-100 threshold that trades on both positive and negative sentiment extremes",
        ],
        answer: 3,
        why: "The lesson lists Min Absolute Score (0-100) for trading on +/- extremes, alongside Min News Score for bullish news.",
      },
    ],
  },
  "features-7": {
    actionTitle: "Build a Trade-Management Plan on Paper",
    actionSteps: [
      "Take one paper trade idea and write its management plan: entry, original stop, and which trailing stop mode you would use — Fixed pips, ATR-based, or Breakeven+Trail.",
      "Set the breakeven rule in your plan: once the profit target is reached, the stop moves to entry plus lock pips.",
      "Decide whether momentum exits are on, and write what triggers them: RSI overbought/oversold or a MACD reversal.",
      "Record a teach-back on why ATR-based trailing behaves differently in a volatile market versus a quiet one.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "How many trailing stop modes does the EA offer?",
        choices: [
          "One — fixed pips only",
          "Trailing stops are not supported",
          "Ten",
          "Three — Fixed pips, ATR-based, and Breakeven+Trail",
        ],
        answer: 3,
        why: "The lesson lists 3 trailing stop modes: Fixed pips, ATR-based (adapts to volatility), and Breakeven+Trail.",
      },
      {
        q: "What does the breakeven feature do?",
        choices: [
          "Closes the trade at market price",
          "Cancels the take profit",
          "Doubles the lot size",
          "Automatically moves the stop loss to entry plus lock pips once the profit target is reached",
        ],
        answer: 3,
        why: "The lesson says breakeven auto-moves the stop loss to entry + lock pips once the profit target is reached.",
      },
      {
        q: "What triggers a momentum exit?",
        choices: [
          "The time of day",
          "Your stop being hit",
          "A news headline about the company",
          "RSI hitting overbought/oversold or MACD reversing",
        ],
        answer: 3,
        why: "The lesson says momentum exits close trades when RSI hits overbought/oversold or MACD reverses.",
      },
    ],
  },
  "features-8": {
    actionTitle: "Read a Balance Panel Like a Pro",
    actionSteps: [
      "Open the account breakdown on the MT5 Chart Data page (or study the lesson's list) and find: Balance, Equity, Margin Used, and Free Margin.",
      "Write each one in your own words — Equity is balance plus unrealized profit/loss; Free Margin is what is available for new trades.",
      "Find the daily numbers: Daily P&L, Daily P&L Percentage, and Unrealized P&L, plus the position breakdown (open count, buy vs sell, total lots, pending orders).",
      "Record a teach-back including the margin level colors from the tips: green above 200%, yellow 100-200%, red below 100%.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "Equity is made of what?",
        choices: [
          "Balance plus unrealized profit/loss",
          "Only closed trade profits",
          "Your deposits minus fees",
          "Margin Used times leverage",
        ],
        answer: 0,
        why: "The lesson defines Equity as Balance + unrealized profit/loss.",
      },
      {
        q: "A margin level shown in red means what?",
        choices: [
          "Above 200% — plenty of room",
          "Between 100-200%",
          "Below 100%",
          "The account is closed",
        ],
        answer: 2,
        why: "The tips give the colors: green above 200%, yellow 100-200%, red below 100%.",
      },
      {
        q: "How often does the balance data refresh automatically?",
        choices: [
          "Once a day",
          "Once an hour",
          "Only when you press refresh",
          "Every 10 seconds",
        ],
        answer: 3,
        why: "The tips say to demo how the data refreshes every 10 seconds automatically.",
      },
    ],
  },
  "features-9": {
    actionTitle: "Install the App and Take the Gesture Tour",
    actionSteps: [
      "Install the PWA on your phone from the browser menu — Add to Home Screen — so you can show members the exact steps.",
      "Try each gesture once: pull-to-refresh (swipe down), swipe left/right to navigate, long-press a card for the quick action menu, and drag the floating action button (FAB) to a new spot.",
      "Open the push notification settings and toggle one alert type — trade alerts, analysis complete, EA signals, and news events each have their own control.",
      "Go offline for a moment and open the app again to see the cached data — that is the offline support you will tell members about.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "How do you install AI Trading Vault on your phone?",
        choices: [
          "Only from a paid app store listing",
          "A technician must install it",
          "You cannot use it on a phone",
          "From the browser menu — Add to Home Screen — as a Progressive Web App (PWA)",
        ],
        answer: 3,
        why: "The lesson says the Vault works as a PWA — install it on your home screen for a native app experience.",
      },
      {
        q: "What does pull-to-refresh do?",
        choices: [
          "Deletes your data",
          "Takes a screenshot",
          "Opens the settings page",
          "Swiping down on any page refreshes the data",
        ],
        answer: 3,
        why: "The gesture controls list Pull-to-Refresh: swipe down on any page to refresh data.",
      },
      {
        q: "How much control do you get over push notifications?",
        choices: [
          "All on or all off, no choices",
          "Notifications cannot be turned off",
          "Only support can change them",
          "You can enable or disable each notification type individually — trade alerts, analysis complete, EA signals, news events",
        ],
        answer: 3,
        why: "The lesson lists granular controls — enable/disable each notification type individually.",
      },
    ],
  },
  "features-10": {
    actionTitle: "Sentiment Score Drill",
    actionSteps: [
      "Write these five scores on paper: +85, -80, +10, -95, 0. Label each one bullish, bearish, or neutral/mixed, using the lesson's scale from -100 to +100.",
      "Now set the filter in your head: with Min Absolute Score at 80, circle which of the five scores would allow a trade — both directions count.",
      "Write the difference in one line each: Min News Score filters bullish news only; Min Absolute Score catches extremes in both directions.",
      "Record a teach-back that includes the tip's warning: spreads and slippage get wider during major news, so this is for experienced traders.",
    ],
    actionMinutes: 8,
    quiz: [
      {
        q: "What range do news sentiment scores use?",
        choices: [
          "0 to 10",
          "Percentages only",
          "1 to 5 stars",
          "-100 to +100 — near +100 is strongly bullish, near -100 strongly bearish, near 0 neutral",
        ],
        answer: 3,
        why: "The lesson says the AI assigns sentiment scores from -100 to +100, with extremes marking strongly bullish or bearish news.",
      },
      {
        q: "Setting Min Absolute Score to 80 allows trades when?",
        choices: [
          "Only bullish news above +80",
          "Only bearish news below -80",
          "Both bullish (+80) AND bearish (-80) extreme sentiment",
          "It blocks all trades during news",
        ],
        answer: 2,
        why: "The lesson's example: setting 80 allows trades when sentiment is +80 OR -80 — extremes in either direction.",
      },
      {
        q: "What does the 'Trade On Extreme News' setting do?",
        choices: [
          "Only opens trades when news sentiment is significant, combined with the Min Absolute Score",
          "Trades every headline no matter the score",
          "Turns off all other filters permanently",
          "Sends you a news summary email",
        ],
        answer: 0,
        why: "The lesson says Trade On Extreme News only opens trades when news sentiment is significant, and combines with Min Absolute Score.",
      },
    ],
  },
  "features-11": {
    actionTitle: "Map the Session Opens",
    actionSteps: [
      "Write the three session opens in UTC with their pre-session lookback lengths: Tokyo 12:00 AM (3 hours), London 7:00 AM (7 hours), New York 1:00 PM (6 hours).",
      "On any chart, mark a pre-session range: the highest high and lowest low of the lookback period.",
      "Walk the four detection steps out loud: find the range, watch the first 30 minutes of the open for a break of at least 10% beyond it, rate the strength (Strong, Moderate, Weak), and check volume confirmation at 1.2x average.",
      "Open the MT5 Chart Data page and find the Live Breakout Status section and a per-pair toggle — know where they live before you demo them.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "Which session has the longest pre-session lookback period?",
        choices: [
          "Tokyo (3 hours)",
          "New York (6 hours)",
          "London (7 hours)",
          "All sessions look back the same amount",
        ],
        answer: 2,
        why: "The lesson lists London scanning midnight to 7 AM — a 7-hour range, longer than New York's 6 and Tokyo's 3.",
      },
      {
        q: "Breakout detection checks for a break beyond the range within what window after the open?",
        choices: [
          "The first 30 minutes of the session open",
          "Any time that day",
          "The last 5 minutes before close",
          "Only at the exact open second",
        ],
        answer: 0,
        why: "Step 2 of the lesson: within the first 30 minutes of session open, it checks if price broke above or below the range by at least 10%.",
      },
      {
        q: "How many consensus votes is a Strong breakout worth, and what does volume confirmation add?",
        choices: [
          "Strong = +1, volume = +3",
          "Votes are not used",
          "Strong = +10, volume adds nothing",
          "Strong = +3 votes, volume confirmed adds a +1 bonus vote",
        ],
        answer: 3,
        why: "The lesson's voting weights: Strong +3, Moderate +2, Weak +1, and volume confirmed adds a +1 bonus vote.",
      },
    ],
  },
  "features-12": {
    actionTitle: "Kill the 429s: Set Up the Free Groq Key",
    actionSteps: [
      "Create a free key at console.groq.com — no credit card needed.",
      "Add it in the app: Profile, then AI Provider Keys, then Groq.",
      "Select Qwen 3 VL in the AI Agent model picker — that is the vision model for charts.",
      "Run a chart analysis to confirm it works, then write down the difference you must teach: Economy Mode controls ALL AI features, while the Model Selector controls chart analysis and second opinion only.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "A new user keeps getting 429 rate-limit errors on chart analysis. What is the fastest free fix?",
        choices: [
          "Wait 30-60 seconds and retry",
          "Switch to Economy Mode only",
          "Upgrade to the Premium subscription plan",
          "Add a free Groq key from console.groq.com and select Qwen 3 VL",
        ],
        answer: 3,
        why: "The lesson's budget route: a free Groq key gives the user dedicated capacity and eliminates the rate limits for their account.",
      },
      {
        q: "If your chosen provider is temporarily busy, what does VEDD do?",
        choices: [
          "Fails the analysis with no result",
          "Charges you extra",
          "Automatically falls back to GPT-4o Mini — you always get an answer",
          "Waits until tomorrow",
        ],
        answer: 2,
        why: "The Auto-Failover key point says if the chosen provider is busy, VEDD automatically falls back to GPT-4o Mini.",
      },
      {
        q: "What is the difference between Economy Mode and the Model Selector?",
        choices: [
          "They are the same setting with two names",
          "Economy Mode only changes chart colors",
          "The Model Selector controls all AI features",
          "Economy Mode controls ALL AI features; the Model Selector controls chart analysis and second opinion only — they are independent",
        ],
        answer: 3,
        why: "The lesson calls this out as the common confusion: Economy Mode covers everything, the Model Selector covers charts and second opinion, and both settings matter.",
      },
    ],
  },
  "ta-1a": {
    actionTitle: "Spot the Doji",
    actionSteps: [
      "Pull up any live chart and scan until you find a doji — open and close nearly equal, with wicks sticking out.",
      "Note where it sits: near a top, near a bottom, or in the middle of nowhere. Context is the whole lesson.",
      "Look at the candle that came after it and write down what the confirmation candle did.",
      "Record a 60-second teach-back: a doji shows indecision between buyers and sellers, and by itself it is NOT a trade signal.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "A doji forms when what happens?",
        choices: [
          "The open and close prices are nearly equal",
          "Price gaps up hard at the open",
          "Volume hits zero",
          "The candle has no wicks at all",
        ],
        answer: 0,
        why: "The lesson says a Doji forms when open and close prices are nearly equal, showing indecision.",
      },
      {
        q: "What does a doji tell you about buyers and sellers?",
        choices: [
          "Buyers have completely won",
          "Sellers have completely won",
          "Neither side won — it shows indecision, and long wicks show volatility with no clear winner",
          "The market is closed",
        ],
        answer: 2,
        why: "The lesson says the pattern shows indecision between buyers and sellers, and long wicks indicate volatility but no clear winner.",
      },
      {
        q: "Before trading a doji, what does the lesson say matters?",
        choices: [
          "Confirmation from the next candle — a doji alone is not a trade signal",
          "The color of the doji only",
          "Nothing — trade it immediately",
          "Waiting a full month",
        ],
        answer: 0,
        why: "The lesson stresses that confirmation from the next candle is important before trading, and the tip says a Doji alone is not a signal — context matters.",
      },
    ],
  },
  "ta-1b": {
    actionTitle: "Same Shape, Two Meanings",
    actionSteps: [
      "Find a hammer on a real chart: small body, long lower wick, sitting at the bottom of a downtrend.",
      "Measure it with your eye: is the lower wick at least 2x the body length? That is the rule from the lesson.",
      "Now describe where the exact same shape becomes a Hanging Man — at the top of an uptrend — and what changes: the meaning, not the shape.",
      "Record a teach-back that hammers home the tip: location determines whether it is a hammer or a hanging man; body color matters less than location.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "A hammer appears where, and signals what?",
        choices: [
          "At the top of an uptrend — bearish warning",
          "Only on weekly charts",
          "In the middle of a range — no meaning",
          "At the bottom of a downtrend — bullish reversal signal",
        ],
        answer: 3,
        why: "The lesson says the Hammer appears at the bottom of a downtrend and is a bullish reversal signal.",
      },
      {
        q: "The same candle shape at the top of an uptrend is called what?",
        choices: [
          "A hammer",
          "A doji",
          "A Hanging Man — a bearish warning",
          "An engulfing candle",
        ],
        answer: 2,
        why: "The lesson says the Hanging Man appears at the top of an uptrend as a bearish warning — location decides the name.",
      },
      {
        q: "How long should the lower wick be compared to the body?",
        choices: [
          "About the same size",
          "Wick length does not matter",
          "Shorter than the body",
          "At least 2x the body length",
        ],
        answer: 3,
        why: "The lesson defines the pattern as a small body with a long lower wick at least 2x the body length.",
      },
    ],
  },
  "ta-1c": {
    actionTitle: "Engulfing Hunt",
    actionSteps: [
      "Scan a chart for an engulfing pattern — a big candle whose body completely covers the previous candle's body.",
      "Call it correctly: green covering red is Bullish Engulfing; red covering green is Bearish Engulfing.",
      "Check the location: is it sitting at a key support or resistance level? The lesson says the pattern is more reliable there.",
      "Screenshot your find and record a side-by-side teach-back of bullish vs bearish, including the tip: the bigger the engulfing candle, the stronger the signal.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "In a Bullish Engulfing pattern, what happens?",
        choices: [
          "A large green candle completely covers the previous red candle",
          "A small green candle sits inside a red one",
          "Two red candles in a row",
          "Price stops moving",
        ],
        answer: 0,
        why: "The lesson defines Bullish Engulfing as a large green candle completely covering the previous red candle.",
      },
      {
        q: "What exactly must the second candle engulf?",
        choices: [
          "Only the wick of the first candle",
          "Three candles at once",
          "The whole day's range",
          "The entire body of the first candle",
        ],
        answer: 3,
        why: "The lesson says the second candle engulfs the entire body of the first, showing a strong momentum shift.",
      },
      {
        q: "Engulfing patterns are more reliable where?",
        choices: [
          "In the middle of a choppy range",
          "Location makes no difference",
          "Only on Mondays",
          "At key support/resistance levels",
        ],
        answer: 3,
        why: "The lesson says engulfing patterns are more reliable at key support/resistance levels.",
      },
    ],
  },
  "ta-1d": {
    actionTitle: "Three-Candle Walkthrough",
    actionSteps: [
      "Find a Morning Star or Evening Star on a chart — or sketch one from the lesson's recipe if the market is quiet.",
      "Label the three candles out loud: for a Morning Star — large red, small body, large green.",
      "Point at the middle candle and explain its job: it often gaps away from the first and shows exhaustion.",
      "Record a step-by-step teach-back of both patterns, ending with the rule: the third candle confirms the reversal direction.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "What is the candle sequence of a Morning Star?",
        choices: [
          "Large green, small body, large green",
          "Large red, large red, small body",
          "Three small candles in a row",
          "Large red, small body (any color), large green",
        ],
        answer: 3,
        why: "The lesson defines the Morning Star as a large red candle, then a small body, then a large green candle.",
      },
      {
        q: "An Evening Star is which pattern?",
        choices: [
          "The bullish version at a bottom",
          "Two dojis back to back",
          "A single candle with a long wick",
          "Large green, small body, large red — a reversal pattern at a trend extreme",
        ],
        answer: 3,
        why: "The lesson defines the Evening Star as large green, small body, large red — the mirror of the Morning Star at the top.",
      },
      {
        q: "What does the third candle do in these patterns?",
        choices: [
          "Nothing — the pattern is done at candle two",
          "It erases the pattern",
          "It always gaps down",
          "It confirms the reversal direction",
        ],
        answer: 3,
        why: "The lesson says the third candle confirms the reversal direction.",
      },
    ],
  },
  "ta-2a": {
    actionTitle: "Draw the Neckline",
    actionSteps: [
      "Pull up a chart with a Head and Shoulders — or run a Vault analysis and find one the AI flagged.",
      "Mark the three peaks and confirm the middle one (the head) is the highest, with the shoulders roughly equal.",
      "Draw the neckline connecting the lows between the peaks — draw it clearly, like the tip says.",
      "Record a teach-back: the pattern is only confirmed when price breaks below the neckline, and the inverse version (three troughs) is the bullish one.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "In a Head and Shoulders pattern, the middle peak is what?",
        choices: [
          "The lowest of the three",
          "Called the neckline",
          "Always the same height as the shoulders",
          "The head — the highest peak, with the shoulders roughly equal in height",
        ],
        answer: 3,
        why: "The lesson describes three peaks with the middle peak (head) highest and the left and right shoulders roughly equal.",
      },
      {
        q: "What confirms the Head and Shoulders pattern?",
        choices: [
          "The right shoulder forming",
          "The head touching a round number",
          "Volume dropping to zero",
          "A break below the neckline",
        ],
        answer: 3,
        why: "The lesson says a break below the neckline confirms the bearish reversal.",
      },
      {
        q: "What is the Inverse Head and Shoulders?",
        choices: [
          "The same pattern on a shorter timeframe",
          "A pattern with no neckline",
          "The bullish version — three troughs instead of three peaks",
          "A pattern that never confirms",
        ],
        answer: 2,
        why: "The lesson says Inverse Head and Shoulders is the bullish version, formed by three troughs.",
      },
    ],
  },
  "ta-2b": {
    actionTitle: "M or W? Call the Shape",
    actionSteps: [
      "Find a Double Top or Double Bottom on a real chart.",
      "Trace the shape with your finger: two touches of resistance making an M, or two touches of support making a W.",
      "Mark the middle swing point — the lesson's confirmation line — and note what price must break to confirm the pattern.",
      "Record a teach-back comparing the two shapes and where you would look for an entry: after confirmation, not on the second touch.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "A Double Top forms which shape and signals what?",
        choices: [
          "A W shape — bullish reversal",
          "A circle — indecision",
          "A V shape — continuation",
          "An M shape — price hit resistance twice, bearish reversal signal",
        ],
        answer: 3,
        why: "The lesson says a Double Top hits resistance twice, forms an M shape, and is a bearish reversal signal.",
      },
      {
        q: "A Double Bottom signals what?",
        choices: [
          "A bearish reversal after two resistance touches",
          "Nothing until a third bottom forms",
          "A guaranteed breakout",
          "A bullish reversal — price hit support twice and reverses up, forming a W",
        ],
        answer: 3,
        why: "The lesson says a Double Bottom hits support twice, forms a W shape, and is a bullish reversal signal.",
      },
      {
        q: "What confirms either pattern?",
        choices: [
          "The second touch of the level",
          "The pattern is confirmed the moment it starts",
          "One high-volume candle anywhere",
          "A break of the middle swing point",
        ],
        answer: 3,
        why: "The lesson says the break of the middle swing point confirms the pattern.",
      },
    ],
  },
  "ta-2c": {
    actionTitle: "Draw Both Trendlines",
    actionSteps: [
      "Find a triangle forming on a chart and draw both trendlines so the shape is obvious.",
      "Classify it out loud: flat resistance with rising support is Ascending; flat support with falling resistance is Descending; converging lines both ways is Symmetrical.",
      "Check the volume as the pattern forms — the lesson says it typically decreases during formation.",
      "Record a teach-back covering all three types and the tip that matters most: the breakout direction is what counts, and breakouts often come about 2/3 into the pattern.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "An Ascending Triangle has what structure and bias?",
        choices: [
          "Flat support with falling resistance — bearish bias",
          "No trendlines at all",
          "Two rising lines — no bias",
          "Flat resistance with rising support — bullish bias",
        ],
        answer: 3,
        why: "The lesson defines the Ascending Triangle as flat resistance with rising support and a bullish bias.",
      },
      {
        q: "In a Symmetrical Triangle, what do you know about the breakout?",
        choices: [
          "It will always break up",
          "It will always break down",
          "The breakout direction is uncertain until it happens",
          "It never breaks out",
        ],
        answer: 2,
        why: "The lesson says the Symmetrical Triangle has converging trendlines and an uncertain breakout direction.",
      },
      {
        q: "What typically happens to volume during a triangle's formation, and when does the breakout often come?",
        choices: [
          "Volume rises the whole time; breakout at the very tip",
          "Volume is not part of this pattern",
          "Volume disappears completely; breakout never comes",
          "Volume typically decreases during formation; breakout often occurs about 2/3 into the pattern",
        ],
        answer: 3,
        why: "The lesson says volume typically decreases during formation and the breakout often occurs 2/3 into the pattern.",
      },
    ],
  },
  "ta-2d": {
    actionTitle: "Find the Pole",
    actionSteps: [
      "Find a flag or pennant on a chart — start by spotting the pole: the strong move that came first.",
      "Name the consolidation shape: a rectangle against the trend is a Flag; a small symmetrical triangle is a Pennant.",
      "Mark where the breakout should go if the pattern plays out: continuing in the direction of the original move.",
      "Record a teach-back showing the pole plus flag/pennant structure, and say the key word: these are continuation patterns, not reversals.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "Flags and pennants are what kind of pattern?",
        choices: [
          "Reversal patterns at market tops",
          "Indecision patterns with no follow-through",
          "Patterns that only appear on daily charts",
          "Continuation patterns that form after strong moves",
        ],
        answer: 3,
        why: "The lesson says both are continuation patterns after strong moves.",
      },
      {
        q: "What is the 'pole' in a flag or pennant?",
        choices: [
          "The consolidation area",
          "The trendline you draw",
          "The breakout candle",
          "The initial strong move before the consolidation",
        ],
        answer: 3,
        why: "The lesson defines the pole as the initial strong move before consolidation.",
      },
      {
        q: "How do a flag and a pennant differ?",
        choices: [
          "A flag is rectangular consolidation against the trend; a pennant is a small symmetrical triangle after a strong move",
          "They are exactly the same shape",
          "A flag has no pole; a pennant does",
          "A pennant only appears in crypto",
        ],
        answer: 0,
        why: "The lesson: Flag = rectangular consolidation against the trend; Pennant = small symmetrical triangle after a strong move.",
      },
    ],
  },
  "ta-2e": {
    actionTitle: "Check the Cup Shape",
    actionSteps: [
      "Find a Cup and Handle on a chart — or sketch the ideal one from the lesson's rules.",
      "Run the reliability checks: the cup is U-shaped (rounded, not a sharp V), and the handle forms in the upper third of the cup.",
      "Mark the buy signal level: a breakout above the handle's resistance.",
      "Measure the target the lesson's way: height of the cup added to the breakout point — then record a teach-back calling it what it is, a bullish continuation pattern.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "For reliability, the cup should be what shape?",
        choices: [
          "V-shaped — the sharper the better",
          "Shape does not matter",
          "Flat like a table",
          "U-shaped — a rounded bottom, not a V",
        ],
        answer: 3,
        why: "The lesson says the cup should be U-shaped, not V-shaped, for reliability.",
      },
      {
        q: "Where does the handle form?",
        choices: [
          "At the very bottom of the cup",
          "Before the cup starts",
          "In the upper third of the cup, as a small pullback",
          "The handle is optional and can be anywhere",
        ],
        answer: 2,
        why: "The lesson says the handle is a small pullback that forms in the upper third of the cup.",
      },
      {
        q: "What is the buy signal, and how is the target set?",
        choices: [
          "Buying at the cup's low; target is random",
          "There is no defined signal",
          "Buying when the handle starts; target is the cup's low",
          "A breakout above handle resistance; target is the height of the cup added to the breakout point",
        ],
        answer: 3,
        why: "The lesson says the breakout above handle resistance is the buy signal, and the target is the cup's height added to the breakout point.",
      },
    ],
  },
  "ta-2f": {
    actionTitle: "Wedge vs Triangle",
    actionSteps: [
      "Find a wedge on a chart and draw both trendlines.",
      "Check the wedge tell: both lines slope the same direction (both up or both down) and converge — that is what separates it from a triangle.",
      "Call the bias out loud: Rising Wedge is bearish, Falling Wedge is bullish — the breakout typically goes opposite to the wedge's direction.",
      "Record a teach-back answering the lesson's puzzle: why is a rising wedge bearish even though price is going up?",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "A Rising Wedge — both trendlines sloping up but converging — is what?",
        choices: [
          "Bullish",
          "A continuation pattern only",
          "Neutral with no signal",
          "Bearish",
        ],
        answer: 3,
        why: "The lesson says a Rising Wedge has both trendlines sloping up but converging, and it is bearish.",
      },
      {
        q: "A Falling Wedge is what?",
        choices: [
          "Bearish",
          "A reversal pattern that never breaks out",
          "The same as a falling triangle",
          "Bullish",
        ],
        answer: 3,
        why: "The lesson says a Falling Wedge — both trendlines sloping down but converging — is bullish.",
      },
      {
        q: "How do wedges differ from triangles?",
        choices: [
          "Wedges have no trendlines",
          "There is no difference",
          "Triangles only appear on crypto charts",
          "Unlike triangles, wedges have both lines moving in the same direction, and the breakout typically goes opposite to the wedge direction",
        ],
        answer: 3,
        why: "The lesson contrasts wedges with triangles: both wedge lines move in the same direction, and breakouts typically go opposite to it.",
      },
    ],
  },
  "ta-3": {
    actionTitle: "Mark the Levels Yourself",
    actionSteps: [
      "On any real chart, mark one support and one resistance yourself — use previous highs/lows and round numbers, the lesson's key levels.",
      "Run the same chart through AI Trading Vault and compare your levels with the ones the AI identified.",
      "Find a past breakout on the chart and check for a retest: price coming back to the broken level to confirm it.",
      "Record a teach-back on why these levels matter beyond the chart: they are where stop-loss and take-profit decisions get made.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "Support is the price level where what happens?",
        choices: [
          "Selling pressure exceeds buying and price falls",
          "The market closes",
          "Volume goes to zero",
          "Buying pressure exceeds selling — price tends to bounce up from this level",
        ],
        answer: 3,
        why: "The lesson defines support as the level where buying pressure exceeds selling, so price tends to bounce up.",
      },
      {
        q: "What is a retest?",
        choices: [
          "Taking the same trade twice",
          "A second broker statement",
          "Re-running a backtest",
          "Price returning to a broken support/resistance level to confirm the breakout — a common entry point",
        ],
        answer: 3,
        why: "The lesson says a retest is price returning to the broken level to confirm the breakout, and it is a common entry point.",
      },
      {
        q: "Which levels often act as support and resistance?",
        choices: [
          "Random prices with no history",
          "Levels your broker emails you",
          "Only the day's opening price",
          "Round numbers, previous highs/lows, and psychological levels",
        ],
        answer: 3,
        why: "The lesson's Key Levels point names round numbers, previous highs/lows, and psychological levels.",
      },
    ],
  },
  "ta-4a": {
    actionTitle: "Read the RSI Live",
    actionSteps: [
      "Pull up a chart with RSI underneath and find a reading above 70 or below 30.",
      "Show the 70/30 levels clearly — point at them like you would in a video, the way the tip says.",
      "Check what price did after that reading, and whether the market was ranging or in a strong trend — the lesson says RSI works best in ranging markets.",
      "Record a teach-back that includes the honest warning: overbought does not always mean sell immediately.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "What does an RSI reading above 70 typically indicate?",
        choices: [
          "The market is oversold",
          "A strong buy signal",
          "The market is overbought — a potential sell signal",
          "No signal at all",
        ],
        answer: 2,
        why: "The lesson says RSI above 70 is considered overbought — a potential sell signal — on its 0 to 100 momentum scale.",
      },
      {
        q: "An RSI reading below 30 means what?",
        choices: [
          "Oversold — a potential buy signal",
          "Overbought",
          "The trend is guaranteed to continue",
          "The indicator is broken",
        ],
        answer: 0,
        why: "The lesson says below 30 is considered oversold — a potential buy signal.",
      },
      {
        q: "Divergence between price and RSI can signal what, and where does RSI work best?",
        choices: [
          "Nothing; it works everywhere equally",
          "Broker fees; only on daily charts",
          "Guaranteed breakouts; best in strong trends",
          "Reversals — and RSI works best in ranging markets, less reliably in strong trends",
        ],
        answer: 3,
        why: "The lesson says divergence between price and RSI can signal reversals, and RSI works best in ranging markets.",
      },
    ],
  },
  "ta-4b": {
    actionTitle: "Call the Crossover",
    actionSteps: [
      "Pull up a chart with MACD and find a crossover — the MACD line crossing the signal line.",
      "Call it out loud: cross above the signal line is bullish, cross below is bearish.",
      "Look at the histogram while you are there: it shows the difference between MACD and the signal line, and expansion shows trend strength.",
      "Record a teach-back using only the crossover rules — keep it simple, the way the tip says: crossovers first.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "How is the MACD line calculated?",
        choices: [
          "12-period EMA minus 26-period EMA",
          "Price divided by volume",
          "The average of the last 9 candles",
          "RSI plus Bollinger Bands",
        ],
        answer: 0,
        why: "The lesson defines MACD as the 12-period EMA minus the 26-period EMA, with the signal line as the 9-period EMA of MACD.",
      },
      {
        q: "What is the bullish MACD signal?",
        choices: [
          "MACD crosses below the signal line",
          "MACD reaches zero",
          "The histogram turns any color",
          "MACD crosses above the signal line",
        ],
        answer: 3,
        why: "The lesson says the bullish signal is MACD crossing above the Signal Line; crossing below is bearish.",
      },
      {
        q: "What does the histogram show?",
        choices: [
          "Trading volume",
          "Support and resistance levels",
          "The number of traders in the market",
          "The difference between the MACD line and the Signal Line",
        ],
        answer: 3,
        why: "The lesson says the histogram shows the difference between MACD and the Signal Line.",
      },
    ],
  },
  "ta-4c": {
    actionTitle: "Cross Watch",
    actionSteps: [
      "Put two moving averages on a chart — a short one and a long one (the lesson's common periods are 20, 50, 100, 200).",
      "State the basic read out loud: price above the MA is bullish, price below is bearish.",
      "Find or describe a Golden Cross (short MA crossing above long MA) and a Death Cross (short crossing below long) on a longer chart.",
      "Record a teach-back on the one difference that matters: an EMA gives more weight to recent prices than an SMA.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "How does an EMA differ from an SMA?",
        choices: [
          "An EMA gives more weight to recent prices; an SMA is a straight average of closing prices",
          "An EMA is only for crypto",
          "An SMA reacts faster than an EMA",
          "They are identical",
        ],
        answer: 0,
        why: "The lesson says the SMA is the average of closing prices, while the EMA gives more weight to recent prices.",
      },
      {
        q: "A Golden Cross is what?",
        choices: [
          "The short MA crossing below the long MA — bearish",
          "Two candles forming a cross shape",
          "Price crossing a round number",
          "The short MA crossing above the long MA — a bullish signal",
        ],
        answer: 3,
        why: "The lesson defines the Golden Cross as the short MA crossing above the long MA — bullish; the Death Cross is the bearish opposite.",
      },
      {
        q: "Price sitting above its moving average generally reads as what?",
        choices: [
          "Bearish",
          "The trend is over",
          "A guarantee of a breakout",
          "Bullish — and below the MA reads bearish",
        ],
        answer: 3,
        why: "The lesson's rule: price above MA = bullish, below = bearish.",
      },
    ],
  },
  "ta-4d": {
    actionTitle: "Find the Squeeze",
    actionSteps: [
      "Add Bollinger Bands to a chart and identify the three lines: middle (20-period SMA), upper (middle + 2 standard deviations), lower (middle - 2).",
      "Find a squeeze — where the bands pinch tight together in a quiet market.",
      "Follow the chart forward from the squeeze and note what happened next: the lesson says a breakout often follows.",
      "Record a teach-back on the breathing rule from the tips: bands expand in volatile markets and contract in quiet ones.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "What is the middle Bollinger Band?",
        choices: [
          "The 20-period SMA",
          "The day's average volume",
          "A 200-period EMA",
          "The midpoint of the day's range",
        ],
        answer: 0,
        why: "The lesson says the middle band is the 20-period SMA, with the upper and lower bands at plus and minus 2 standard deviations.",
      },
      {
        q: "Price touching the upper band may mean what?",
        choices: [
          "Price is definitely crashing",
          "Volume is too high",
          "The trend is guaranteed to reverse that candle",
          "Price may be overbought — and at the lower band, may be oversold",
        ],
        answer: 3,
        why: "The lesson says price at the upper band may be overbought and at the lower band may be oversold.",
      },
      {
        q: "What does a band squeeze indicate?",
        choices: [
          "Extreme volatility right now",
          "The indicator needs resetting",
          "The market is about to close",
          "Low volatility — and a breakout often follows",
        ],
        answer: 3,
        why: "The lesson says a band squeeze indicates low volatility, and a breakout often follows.",
      },
    ],
  },
  "ta-4e": {
    actionTitle: "Fuel Check on a Breakout",
    actionSteps: [
      "Find a breakout on a chart and look at the volume bars below it — was volume high or low on the break?",
      "Now find a pullback inside a trend and check its volume the same way.",
      "Write the two rules in your own words: high volume behind a move means strong conviction; a pullback on low volume suggests the trend remains intact.",
      "Record a teach-back using the tip's metaphor: volume is the fuel behind price moves — and always check it when judging a pattern.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "What does high volume behind a price move tell you?",
        choices: [
          "The move is probably fake",
          "Nothing — volume is decoration",
          "The market is about to reverse for sure",
          "Strong conviction — volume confirms price moves",
        ],
        answer: 3,
        why: "The lesson says volume confirms price moves — high volume means strong conviction.",
      },
      {
        q: "Breakouts on high volume are what?",
        choices: [
          "Less reliable than low-volume ones",
          "Only valid on Mondays",
          "Always false breakouts",
          "More reliable",
        ],
        answer: 3,
        why: "The lesson says breakouts with high volume are more reliable.",
      },
      {
        q: "A pullback on low volume suggests what?",
        choices: [
          "The trend is finished",
          "A reversal is guaranteed",
          "The trend remains intact",
          "You should double your size",
        ],
        answer: 2,
        why: "The lesson says pullbacks on low volume suggest the trend remains intact, while volume divergence can warn of reversals.",
      },
    ],
  },
  "ta-5": {
    actionTitle: "Name That Trend",
    actionSteps: [
      "Open three different charts and classify each one: uptrend, downtrend, or sideways range.",
      "Prove each call with the lesson's definitions: higher highs and higher lows for an uptrend; lower highs and lower lows for a downtrend; bouncing between support and resistance for a range.",
      "Draw one trendline connecting swing highs or lows and note how it acts as dynamic support/resistance.",
      "Record a teach-back with the classic line — the trend is your friend — plus the playbook: buy pullbacks in an uptrend, sell rallies in a downtrend, trade the range or wait for a breakout when sideways.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "An uptrend is a series of what?",
        choices: [
          "Lower highs and lower lows",
          "Random candles with no structure",
          "Flat highs and flat lows",
          "Higher highs and higher lows",
        ],
        answer: 3,
        why: "The lesson defines an uptrend as a series of higher highs and higher lows — look for buy opportunities on pullbacks.",
      },
      {
        q: "In a sideways/range market, the lesson says traders can do what?",
        choices: [
          "Only buy and never sell",
          "Use maximum size on every bounce",
          "Ignore support and resistance",
          "Trade the range or wait for a breakout",
        ],
        answer: 3,
        why: "The lesson says in a range, price bounces between support and resistance — trade the range or wait for a breakout.",
      },
      {
        q: "What do trendlines do?",
        choices: [
          "They connect swing highs or lows and act as dynamic support/resistance",
          "They predict exact future prices",
          "They replace stop losses",
          "They only work on daily charts",
        ],
        answer: 0,
        why: "The lesson says trendlines connect swing highs or lows and act as dynamic support/resistance.",
      },
    ],
  },
  "ta-6": {
    actionTitle: "Build a Paper Trade Plan",
    actionSteps: [
      "Take any AI analysis (paper exercise only — no live trade) and write its four parts: entry point, stop-loss, take-profit, and the risk-reward ratio.",
      "Check the math: is the plan at least 1:2 — risking 1 to make 2? If not, adjust the plan on paper until it is.",
      "Size it with the lesson's rule: on a pretend $1,000 account, 1-2% risk per trade means $10-$20 at risk — write the position size that keeps you inside that.",
      "Record a teach-back that leads with the tip: even the best analysis requires proper risk management.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "What is considered a good minimum risk-reward ratio?",
        choices: [
          "1:0.5 — risk more than you can gain",
          "1:1 — equal risk and reward",
          "1:2 or higher — gain more than you risk",
          "Risk-reward does not matter",
        ],
        answer: 2,
        why: "The lesson says a risk-reward ratio of 1:2 or higher is ideal.",
      },
      {
        q: "How much of your account should you typically risk per trade?",
        choices: [
          "1-2% of the account per trade",
          "25% per trade",
          "Everything on your best idea",
          "Whatever feels right that day",
        ],
        answer: 0,
        why: "The lesson's position sizing rule: typically 1-2% of the account per trade.",
      },
      {
        q: "What is a stop-loss?",
        choices: [
          "A target price to lock in gains",
          "The highest price of the day",
          "A fee your broker charges",
          "A predetermined exit point to limit losses",
        ],
        answer: 3,
        why: "The lesson defines the stop-loss as a predetermined exit point to limit losses — and the take-profit as the target to lock in gains.",
      },
    ],
  },
  "social-1": {
    actionTitle: "One Analysis, Two Platforms",
    actionSteps: [
      "Run one chart analysis and turn it into two drafts: an X post (short caption, analysis screenshot, real energy) and an Instagram carousel outline (before chart, after AI analysis, the result).",
      "Check your accounts: your referral link stays in your bio — confirm it is there on both platforms.",
      "Write the other three formats in one line each: a TikTok (30-60 seconds, hook in the first 2 seconds), a YouTube deep-dive (8-15 minutes), and a LinkedIn fintech-angle post.",
      "Pick your posting rhythm from the tip and lock it in: 3 days a week, using platform-native features like Reels, Stories, and Threads.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "Which Instagram format does the lesson say works?",
        choices: [
          "Text-only posts",
          "One photo per month",
          "Carousels — before chart, after AI analysis, and the result",
          "Only live streams",
        ],
        answer: 2,
        why: "The lesson says Instagram carousels work — show the before chart, the after AI analysis, and the result.",
      },
      {
        q: "On TikTok, when must the hook land?",
        choices: [
          "In the last 5 seconds",
          "Hooks do not matter on TikTok",
          "In the first 2 seconds, or viewers are gone",
          "After a 30-second intro",
        ],
        answer: 2,
        why: "The lesson says TikTok videos are 30-60 seconds showing the upload and AI read, and you hook in the first 2 seconds or they're gone.",
      },
      {
        q: "On Twitter/X, where does your referral link stay?",
        choices: [
          "In your bio",
          "Only in paid ads",
          "In every reply you write",
          "Nowhere — links are banned",
        ],
        answer: 0,
        why: "The lesson's X game plan: drop quick analysis screenshots and real energy — your referral link stays in bio.",
      },
    ],
  },
  "social-2": {
    actionTitle: "Produce One Format From the List",
    actionSteps: [
      "Pick one format from the lesson — 'AI caught what my eyes slept on' is the friendliest first rep: upload a chart and reveal the pattern the AI found.",
      "Actually produce it: capture the upload and the AI's read, then write the caption or record the clip.",
      "End it with a CTA the way the tips demand — 'Link in bio', 'Try it free' — every single post, no exceptions.",
      "Double-check the basics before posting: referral link in bio across ALL your platforms, and nothing in the post promises anyone money.",
    ],
    actionMinutes: 20,
    quiz: [
      {
        q: "What should every single post end with?",
        choices: [
          "A clear call-to-action — 'Link in bio', 'Try it free'",
          "An apology for posting",
          "A list of hashtags only",
          "Nothing — endings do not matter",
        ],
        answer: 0,
        why: "The tips say always end with a CTA — every single post.",
      },
      {
        q: "The 'AI caught what my eyes slept on' format is what?",
        choices: [
          "A nap schedule for traders",
          "A broker review",
          "Upload a chart and reveal the pattern the AI found — relatable to every trader",
          "A giveaway announcement",
        ],
        answer: 2,
        why: "The lesson describes it as uploading a chart and revealing the pattern it found.",
      },
      {
        q: "Where should your referral link live?",
        choices: [
          "In your bio across ALL platforms",
          "Only on one platform you rarely use",
          "Hidden in old posts",
          "Only in your email signature",
        ],
        answer: 0,
        why: "The tips say to put your referral link in bio across ALL platforms — don't fumble it.",
      },
    ],
  },
  "social-3": {
    actionTitle: "Build Your Three Hashtag Stacks",
    actionSteps: [
      "Write out your three stacks from the lesson: the Forex stack, the Crypto/Solana stack, and the Futures/Prop Firm stack.",
      "Create your own personal tag in the lesson's style — like #[YourName]Trades or #VEDDSquad — to build your brand.",
      "Before your next post, check TikTok or IG for trending tags in the trading niche and swap one stale tag for a live one.",
      "Save the stacks in your notes app so every post takes seconds: big tags for reach, niche tags for community.",
    ],
    actionMinutes: 8,
    quiz: [
      {
        q: "What should always be included in your social media posts?",
        choices: [
          "Your personal trading results only",
          "Criticism of other platforms",
          "A clear call-to-action with your referral link",
          "Guaranteed profit claims",
        ],
        answer: 2,
        why: "Every post should carry a clear CTA and your referral link — and guaranteed profit claims are never allowed.",
      },
      {
        q: "Why mix big hashtags with niche ones?",
        choices: [
          "Big tags bring reach; small niche tags build community",
          "More tags always means more sales",
          "Niche tags are against the rules",
          "There is no reason — it is random",
        ],
        answer: 0,
        why: "The tip says mix big hashtags (millions of posts) with niche ones: big = reach, small = community.",
      },
      {
        q: "Which tag shows up in every stack in the lesson?",
        choices: [
          "#DayTrading",
          "#Crypto",
          "#VEDDAI",
          "#Stocks",
        ],
        answer: 2,
        why: "Each of the lesson's stacks — Forex, Crypto/Solana, and Futures/Prop Firm — ends with #VEDDAI.",
      },
    ],
  },
  "video-1": {
    actionTitle: "The Four-Point Setup Check",
    actionSteps: [
      "Set your spot: face a window or set up a ring light — lighting matters more than the camera.",
      "Set your sound: wired earbuds mic or better, in a quiet room. Tell people in your space you are recording.",
      "Clear the background — a clean, uncluttered wall beats a messy room.",
      "Record a 20-second test clip (screen recording works too — OBS, Loom, or your phone's recorder), watch it back, and honestly answer the tip's question: would YOU watch this?",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "What matters more than camera quality?",
        choices: [
          "Lighting — natural window light or a $20 ring light is enough",
          "An expensive lens",
          "A studio backdrop",
          "Filming at night",
        ],
        answer: 0,
        why: "The lesson says lighting matters more than camera quality, and a phone camera is 100% enough to start.",
      },
      {
        q: "What is non-negotiable in a video setup?",
        choices: [
          "A green screen",
          "Background music",
          "Clear audio — nobody watches a video they can't hear clearly",
          "A second camera",
        ],
        answer: 2,
        why: "The lesson says audio is non-negotiable, and wired earbuds mic works fine to start.",
      },
      {
        q: "What should you do before recording for real?",
        choices: [
          "Buy new gear first",
          "Script every word for a week",
          "Test the whole setup and watch it back honestly",
          "Wait for the perfect day",
        ],
        answer: 2,
        why: "The tip says test your whole setup before recording and watch it back — would you watch this? Be honest.",
      },
    ],
  },
  "video-2": {
    actionTitle: "Storyboard a 90-Second Video",
    actionSteps: [
      "Pick one real VEDD feature and write the five beats with timestamps: HOOK (0-5s), PROBLEM (5-15s), SOLUTION (15-45s), DEMO (45-90s), CTA (last 10 seconds).",
      "Write your hook as the boldest true statement you have — no intro, no fluff, or you lose them.",
      "Plan the demo beat concretely: which chart you will upload and what the AI will show, in real time.",
      "Read the whole outline out loud twice and time it — if it runs past 90 seconds, cut before you record.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "What belongs in the first 0-5 seconds?",
        choices: [
          "A long channel intro",
          "The call-to-action",
          "The hook — the boldest statement or result first, no fluff",
          "Credits and thanks",
        ],
        answer: 2,
        why: "The lesson's structure starts with HOOK (0-5 sec): drop the boldest statement first — hook or lose them.",
      },
      {
        q: "What happens in the DEMO beat (45-90 sec)?",
        choices: [
          "You talk about the product in theory",
          "You read the comments",
          "You show it working — real-time, real charts, real results",
          "You pitch the price",
        ],
        answer: 2,
        why: "The lesson says the demo shows it working in real time — that proof is what builds trust.",
      },
      {
        q: "How long should Reels/TikTok stay, and how long should YouTube tutorials run?",
        choices: [
          "Reels under 90 seconds; YouTube tutorials 8-15 minutes",
          "Reels 10 minutes; YouTube 30 seconds",
          "Both should be exactly 5 minutes",
          "Length does not matter anywhere",
        ],
        answer: 0,
        why: "The tips say keep social Reels/TikTok under 90 seconds, while YouTube tutorials run 8-15 minutes for the full breakdown.",
      },
    ],
  },
  "video-3": {
    actionTitle: "Make the Script Yours",
    actionSteps: [
      "Take one hook line from the lesson and rewrite it in your own words and your own energy — same idea, your voice.",
      "Write your demo bridge line: the moment you say 'watch this' and upload a chart live in the video.",
      "Write your close using the lesson's pattern: link in bio, free to try, start with paper mode — honest and pressure-free.",
      "Record the full script once on your phone and listen back. If it sounds like someone else, rewrite until it sounds like you.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "How long should social media explainer videos be?",
        choices: [
          "Under 30 seconds",
          "5-10 minutes",
          "Under 90 seconds (2 min max)",
          "30+ minutes",
        ],
        answer: 2,
        why: "Short-form explainers stay under 90 seconds — longer and viewers are gone.",
      },
      {
        q: "What is the scripting rule from the tips?",
        choices: [
          "Copy the top creator's voice exactly",
          "Read in a flat, serious tone",
          "Speak YOUR way — your authentic energy is the whole point",
          "Memorize scripts word for word",
        ],
        answer: 2,
        why: "The tips say don't try to sound like someone else — your authentic energy is the point, and excitement is contagious.",
      },
      {
        q: "How does the lesson's example close end?",
        choices: [
          "'Buy now before it's gone forever'",
          "'Send me a DM with your bank details'",
          "'Link in bio — free to try. Start with paper mode if you're not ready to go live.'",
          "No close is needed",
        ],
        answer: 2,
        why: "The lesson's close offers a free try and paper mode — no risk, just experience.",
      },
    ],
  },
  "video-4": {
    actionTitle: "Edit for the Mute Watchers",
    actionSteps: [
      "Take any practice clip and make one jump cut: remove a pause, an 'um', or a dead second so the pace keeps moving.",
      "Add auto-captions in CapCut or TikTok — remember, a lot of people watch on mute.",
      "Add one text overlay with a key stat from the clip, and put the VEDD logo in the corner or on an outro slide for branding.",
      "Set background music low under your voice, and keep your style consistent — same intro, same colors, same energy builds a recognizable brand.",
    ],
    actionMinutes: 20,
    quiz: [
      {
        q: "Why are captions/subtitles essential?",
        choices: [
          "They make the file smaller",
          "Platforms require them for payment",
          "A lot of people watch on mute — captions keep them watching",
          "They hide bad audio completely",
        ],
        answer: 2,
        why: "The lesson says a LOT of people watch on mute, so add captions — CapCut and TikTok both auto-caption now.",
      },
      {
        q: "What are jump cuts for?",
        choices: [
          "Cutting out every pause, 'um', and dead second to keep the pace moving",
          "Skipping the demo section",
          "Making videos longer",
          "Removing your face from the video",
        ],
        answer: 0,
        why: "The lesson calls jump cuts your best friend — cut every pause and dead second.",
      },
      {
        q: "Consistency in your editing style builds what?",
        choices: [
          "Nothing — change it up every video",
          "Faster uploads only",
          "Brand identity — same intro, colors, and energy make your content recognizable",
          "More hashtags",
        ],
        answer: 2,
        why: "The tip says consistency in your style equals brand identity — people start to recognize YOUR content.",
      },
    ],
  },
  "live-1": {
    actionTitle: "Build Your Live-Ready Kit",
    actionSteps: [
      "Save 2-3 real sample charts with real setups, ready to upload — never wing a live with nothing prepared.",
      "Open VEDD and stay logged in ahead of time; test your internet (wired ethernet beats WiFi at home).",
      "Save your backup content where you can grab it in one tap: a screenshot of a finished analysis or a saved result, in case the tech glitches.",
      "Write short answers for the 5 questions your audience will most likely ask, then run one full practice demo alone so you know the flow cold.",
    ],
    actionMinutes: 20,
    quiz: [
      {
        q: "What should you have ready before you pull up live?",
        choices: [
          "Nothing — winging it is more authentic",
          "A script written by someone else",
          "2-3 sample charts with real setups, ready to upload",
          "Only your referral link",
        ],
        answer: 2,
        why: "The lesson says have 2-3 sample charts ready — real charts, real setups. Don't wing it with nothing ready.",
      },
      {
        q: "Why pre-load VEDD and stay logged in?",
        choices: [
          "It makes the stream longer",
          "Logging in live builds suspense",
          "Nothing kills the energy faster than watching someone type their password live",
          "It does not matter either way",
        ],
        answer: 2,
        why: "The lesson says to pre-load VEDD and stay logged in because watching a password being typed kills the energy.",
      },
      {
        q: "What is backup content for?",
        choices: [
          "Posting on days you feel lazy",
          "Replacing the demo entirely",
          "When something glitches live — a screenshot of an analysis or a saved result keeps you composed",
          "Sending to people who missed the live",
        ],
        answer: 2,
        why: "The lesson says to have backup content if something glitches — live tech fails sometimes, and staying composed is the point.",
      },
    ],
  },
  "live-2": {
    actionTitle: "Write Your Engagement Script",
    actionSteps: [
      "Write your opener as a question the audience can answer, in the lesson's style: 'Who in here is tired of spending hours on charts?'",
      "Write two poll questions that let the audience pick your demo — for example, 'Run the AI on XAUUSD or GBPUSD?'",
      "Write three name-callout lines you will actually say when comments come in — people who feel seen stay watching.",
      "Name your chat plan before you need it: a co-host or a homie who manages chat when it gets busy, because you cannot demo and moderate at the same time.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "What is a strong way to open a live demo?",
        choices: [
          "Silence while you set up",
          "Read the terms and conditions",
          "Open with a question and let the audience respond — get them talking",
          "Start with your life story",
        ],
        answer: 2,
        why: "The lesson says open with a question like 'Who in here is tired of spending hours on charts?' and let them respond.",
      },
      {
        q: "What do polls do for your live?",
        choices: [
          "Nothing — they slow it down",
          "They replace the demo",
          "Let the audience decide what you demo, so they're invested",
          "They are only for giveaways",
        ],
        answer: 2,
        why: "The lesson says polls let the audience choose the demo — they're invested now.",
      },
      {
        q: "When chat gets busy, what does the tip recommend?",
        choices: [
          "Ignore all comments",
          "End the live early",
          "Get a co-host or a homie to manage chat — you can't demo AND moderate at the same time",
          "Turn comments off",
        ],
        answer: 2,
        why: "The tip says to get help managing chat when it gets busy because you can't demo and moderate at once.",
      },
    ],
  },
  "live-3": {
    actionTitle: "Objection Reps: Say Them Out Loud",
    actionSteps: [
      "Write your answer to 'Does it guarantee profits?' in your own words, using the lesson's frame: nothing legit guarantees profits — VEDD gives better analysis for smarter decisions, and risk management is still on the trader.",
      "Write your answers to 'Is this a scam?' (walk them through it live — show, don't tell) and 'Why should I pay?' (focus on value: hours of chart analysis saved).",
      "Write your answers to 'Is my data safe?' and 'Can I try it free?' — the free answer points to paper mode: zero money, real market data, real AI signals.",
      "Record yourself answering all five out loud. Calm and clear is the goal — objections are just questions dressed up.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "How should you respond to profit guarantee questions during a live demo?",
        choices: [
          "Promise high returns to close the deal",
          "Ignore the question and keep demoing",
          "Never guarantee — focus on analysis quality and smarter decisions",
          "Show only past successful trade results",
        ],
        answer: 2,
        why: "The lesson's answer: nothing legit guarantees profits — VEDD gives better analysis so you make smarter decisions, and risk management is still on you.",
      },
      {
        q: "The 'Why should I pay for this?' answer focuses on what?",
        choices: [
          "Fear of missing out",
          "Other platforms being worse",
          "Value — what an hour of your time is worth, since VEDD saves 2+ hours of chart analysis every day",
          "A limited-time discount you invented",
        ],
        answer: 2,
        why: "The lesson answers with value: think about what an hour of your time is worth — VEDD saves you 2+ hours of analysis daily.",
      },
      {
        q: "What is the honest answer to 'Can I try it free?'",
        choices: [
          "No — payment comes first",
          "Only if you bring two friends",
          "Yes — start with paper mode: zero money, real market data, real AI signals",
          "Free trials are a scam",
        ],
        answer: 2,
        why: "The lesson says yes — paper mode lets them try it before committing, with real data and real signals at zero money.",
      },
    ],
  },
  "compliance-1": {
    actionTitle: "Rewrite Drill: Fix the Hype",
    actionSteps: [
      "Take this risky line — 'This AI can't lose' — and rewrite it into a true, modest claim about what the tool actually does.",
      "Take this one — 'You could make easy money every week with this' — and rewrite it with zero income language: features and process only.",
      "Take this one — 'Everybody who joins wins' — and rewrite it as an honest line about learning and analysis.",
      "Read your three rewrites out loud. This is your rule from the tips: when you are not sure if a claim is too far, pull back — modest and real beats bold and fake.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "Which claim is never allowed, in any form?",
        choices: [
          "Saying the tool saves time",
          "Showing a real chart",
          "Guaranteeing profits or returns — not even 'you could make X'",
          "Saying you use the platform yourself",
        ],
        answer: 2,
        why: "The lesson's first rule: NEVER guarantee profits or returns — not even 'you could make X'.",
      },
      {
        q: "What must you never claim about the AI?",
        choices: [
          "That it analyzes patterns",
          "That it gives recommendations",
          "That it is '100% accurate' or 'can't lose'",
          "That it works on charts",
        ],
        answer: 2,
        why: "The lesson says don't make false claims about the AI — never say it's 100% accurate or can't lose.",
      },
      {
        q: "Whose trading data must you never share without permission?",
        choices: [
          "Your own",
          "Public market prices",
          "Other people's personal trading data or results — that's their privacy",
          "The platform's feature list",
        ],
        answer: 2,
        why: "The lesson says never share other people's personal trading data or results without their permission.",
      },
    ],
  },
  "compliance-2": {
    actionTitle: "Give Before You Ask",
    actionSteps: [
      "Draft one free-value post — a real tip, a free analysis walkthrough, something that teaches — with NO signup ask in it. Value drops first; the CTA hits harder later.",
      "Write your honest one-liner for how the AI works and memorize it: 'It analyzes patterns and gives you a recommendation, not a guarantee.'",
      "Write one limitation you will say out loud without being asked — the lesson's example: it works best when you also understand the basics of trading.",
      "Add one genuine piece of your own story to the post — your early confusion or learning curve counts. Authenticity is what connects.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "What is the trust-building order the lesson teaches?",
        choices: [
          "Ask for the signup first, give value later",
          "Never give anything free",
          "Drop value BEFORE you ask for a signup — give first, then the CTA hits harder",
          "Only post prices and links",
        ],
        answer: 2,
        why: "The lesson says drop value before you ask for a signup — post a free tip, show a free analysis, teach something first.",
      },
      {
        q: "How should you honestly describe what the AI does?",
        choices: [
          "'It analyzes patterns and gives you a recommendation, not a guarantee'",
          "'It picks winners for you'",
          "'It trades so you never have to think'",
          "'It beats the market every week'",
        ],
        answer: 0,
        why: "The lesson's transparency line: say it analyzes patterns and gives you a recommendation, not a guarantee.",
      },
      {
        q: "What kind of referrals does the lesson say to build for?",
        choices: [
          "Quantity — sign up everyone, fast",
          "Only people with big accounts",
          "Quality over quantity — someone who truly gets value stays, subscribes, and tells their people",
          "Strangers over your own community",
        ],
        answer: 2,
        why: "The tip says quality referrals over quantity — one real relationship beats 100 people who signed up and left.",
      },
    ],
  },
  "compliance-3": {
    actionTitle: "The Disclosure Sweep",
    actionSteps: [
      "Open your last three promo posts or drafts, wherever you posted them.",
      "Check each one: does it clearly disclose that you earn from referrals? If not, edit or note the fix now.",
      "Add #ad or #sponsored wherever it is required, following the platform's own guidelines.",
      "Write your standard disclosure line — one sentence you will paste onto every promo post from now on — and save it in your notes.",
    ],
    actionMinutes: 8,
    quiz: [
      {
        q: "What must you always disclose in your promotions?",
        choices: [
          "Your personal trading results",
          "Your trading strategy",
          "Your affiliate/referral relationship",
          "Your real name",
        ],
        answer: 2,
        why: "The lesson says always disclose affiliate/referral relationships and be clear that you earn from referrals.",
      },
      {
        q: "Which tags does the lesson name for disclosure?",
        choices: [
          "#ad or #sponsored, when required",
          "#blessed and #grind",
          "#forex and #crypto",
          "No tags are ever needed",
        ],
        answer: 0,
        why: "The lesson says use #ad or #sponsored when required and follow platform-specific guidelines.",
      },
      {
        q: "Why disclose, beyond the rules?",
        choices: [
          "It makes posts longer",
          "It is a growth hack for the algorithm",
          "Transparency builds credibility — and you should check local regulations for financial promotions",
          "Sponsors demand bigger fonts",
        ],
        answer: 2,
        why: "The tips say transparency builds credibility, and to check local regulations for financial promotions.",
      },
    ],
  },
  "solana-1": {
    actionTitle: "Read a Signal Card Start to Finish",
    actionSteps: [
      "Open the Solana Token Scanner and pick one trending token — observation only, no buying in this drill.",
      "Read its whole card out loud: the signal (STRONG_BUY, BUY, HOLD, SELL, or STRONG_SELL), the confidence %, the risk level, entry price, target, stop-loss, and recommended hold duration.",
      "Write down where the data comes from (DexScreener: price, volume, liquidity) and which scores the AI calculates (sentiment, tokenomics, whale activity).",
      "Record a teach-back that leads with the risk level indicator — the tip calls it out for responsible trading.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "Where does the Solana Scanner get its real-time token data?",
        choices: [
          "DexScreener — price, volume, and liquidity",
          "A spreadsheet updated weekly",
          "Guesses from social media likes",
          "Only from the Phantom wallet",
        ],
        answer: 0,
        why: "The lesson says the scanner scans DexScreener for real-time token data including price, volume, and liquidity.",
      },
      {
        q: "Which scores does the AI calculate for each token?",
        choices: [
          "Only the price score",
          "Follower counts",
          "Sentiment, tokenomics, and whale activity scores",
          "The developer's age",
        ],
        answer: 2,
        why: "The lesson says the AI calculates sentiment, tokenomics, and whale activity scores for each token.",
      },
      {
        q: "Along with the signal and confidence %, what does each signal show?",
        choices: [
          "Recommended hold duration, risk level, entry price, target, and stop-loss",
          "A guaranteed exit price",
          "The token creator's phone number",
          "Nothing else",
        ],
        answer: 0,
        why: "The lesson says signals come with recommended hold duration, risk level, entry price, target, and stop-loss.",
      },
    ],
  },
  "solana-2": {
    actionTitle: "Walk the Phantom Connect — Hands Off the Seed Phrase",
    actionSteps: [
      "Walk the desktop path without rushing: install the Phantom browser extension, then click Connect Phantom on the scanner page.",
      "Walk the mobile path: the page must be opened inside the Phantom app's own browser — write that down, it is the step people miss.",
      "Note what changes once connected: your real SOL balance displays, one-click buying unlocks, and trades route through Jupiter DEX for the best swap rates.",
      "Write your teach-back with the golden rule in bold: NEVER share your seed phrase or private keys — no lesson, support agent, or ambassador ever needs them.",
    ],
    actionMinutes: 8,
    quiz: [
      {
        q: "On mobile, how do you connect Phantom to the scanner?",
        choices: [
          "From any browser — it just works",
          "By emailing your wallet address",
          "Open the page inside the Phantom app browser",
          "Mobile connection is not supported",
        ],
        answer: 2,
        why: "The lesson says on mobile you open the page inside the Phantom app browser; on desktop you use the Phantom extension and click Connect Phantom.",
      },
      {
        q: "Once your wallet is connected, what is displayed?",
        choices: [
          "Your real SOL balance",
          "Every token you have ever owned",
          "Other users' balances",
          "Nothing changes",
        ],
        answer: 0,
        why: "The lesson says once connected, your real SOL balance is displayed, enabling one-click buying from signal cards.",
      },
      {
        q: "Trades from the scanner execute through which DEX, and why?",
        choices: [
          "A single fixed exchange, for simplicity",
          "Whichever is slowest",
          "Jupiter DEX, for the best swap rates on Solana",
          "Trades execute by email",
        ],
        answer: 2,
        why: "The lesson says trades execute through Jupiter DEX for best swap rates on Solana.",
      },
    ],
  },
  "solana-3": {
    actionTitle: "Set the Guardrails on Paper",
    actionSteps: [
      "Write an auto-trade plan on paper — no live money in this drill: your trade amount in SOL, a take profit %, and a stop loss %.",
      "Set your rebalance rule: pick a threshold like -10% and write what auto-rebalance does when a token falls below it.",
      "Write what Pump/Dump Protection does in one line: it monitors for rapid price drops and auto-exits.",
      "Record a teach-back that follows the tips honestly: start with small trade amounts to test the system, and crypto is highly volatile, so risk management is not optional.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "What does Auto-Rebalance do when a token drops below your threshold?",
        choices: [
          "Sends you a notification only",
          "Doubles down on the position",
          "Automatically sells it and buys a better-performing token",
          "Pauses all trading",
        ],
        answer: 2,
        why: "The lesson says Auto-Rebalance sells losing tokens and replaces them with better performers, using a threshold you configure, like -10%.",
      },
      {
        q: "What does Pump/Dump Protection do?",
        choices: [
          "Buys every fast-rising token",
          "Blocks all new tokens",
          "Monitors for rapid price drops and auto-exits",
          "Raises your trade size automatically",
        ],
        answer: 2,
        why: "The lesson says Pump/Dump Protection monitors for rapid price drops and auto-exits.",
      },
      {
        q: "Where are the auto-trade settings customized?",
        choices: [
          "In the Settings tab — trade amount, take profit %, stop loss %, rebalance threshold",
          "By messaging support",
          "They cannot be changed",
          "In the Phantom wallet only",
        ],
        answer: 0,
        why: "The lesson says all settings are customizable in the Settings tab.",
      },
    ],
  },
  "solana-4": {
    actionTitle: "Tour the Wallet Monitor",
    actionSteps: [
      "Open the scanner's wallet view and find the color-coded BUY/SELL badges with confidence percentages sitting next to each token.",
      "Find the My Trades tab and open one trade: read the AI reasoning and look at the sparkline price chart.",
      "Write down the monitoring rhythm from the lesson: holdings are analyzed for sell signals every 60 seconds when enabled, and sell signals pulse red and animate so you can't miss them.",
      "Record a teach-back leading with the unique part: it monitors ALL tokens in the wallet — not just ones the AI bought.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "What does the Wallet Monitoring feature track?",
        choices: [
          "Only tokens purchased through the AI scanner",
          "Only Solana network activity",
          "ALL tokens in your Phantom wallet, watched for sell signals",
          "Only tokens above $100 in value",
        ],
        answer: 2,
        why: "The lesson says the scanner monitors ALL tokens in your Phantom wallet — not just AI-purchased ones.",
      },
      {
        q: "How often are your holdings analyzed for sell signals when monitoring is enabled?",
        choices: [
          "Once a day",
          "Only when you open the app",
          "Every 60 seconds",
          "Once a week",
        ],
        answer: 2,
        why: "The lesson says the AI analyzes each token for sell signals every 60 seconds when enabled.",
      },
      {
        q: "How do sell signals grab your attention?",
        choices: [
          "They pulse red and animate, and browser notifications alert you",
          "They quietly change a number in a menu",
          "You get a phone call",
          "They don't — you must check manually",
        ],
        answer: 0,
        why: "The lesson says sell signals pulse red and animate to draw your attention, and browser notifications alert you when they're detected.",
      },
    ],
  },
  "solana-5": {
    actionTitle: "Build a Share Card",
    actionSteps: [
      "Open a trade in the My Trades view — a paper or demo trade is perfect for this drill — and read its live P&L tracking and sparkline chart.",
      "Generate the branded share card and check what it carries: VEDD logo, entry price, current price, P&L, and the AI confidence score.",
      "Write a caption that shares the AI reasoning — sentiment, tokenomics, and whale scores — because the lesson says that transparency educates people on why signals happen.",
      "Share it to Twitter or copy the link — the lesson's point is that clean, branded cards build your trading reputation and social proof.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "What do the sparkline charts on each trade show?",
        choices: [
          "Price movement since purchase",
          "Your account's full history",
          "The whole Solana network",
          "Tomorrow's predicted price",
        ],
        answer: 0,
        why: "The lesson says sparkline charts visualize price movement since purchase, alongside live P&L tracking.",
      },
      {
        q: "What does a branded share card include?",
        choices: [
          "Only the VEDD logo",
          "Your wallet's private key",
          "Entry price, current price, P&L, and AI confidence scores — with VEDD branding",
          "Other traders' results",
        ],
        answer: 2,
        why: "The lesson says share cards include entry price, current price, P&L, and AI confidence scores.",
      },
      {
        q: "Why is the AI reasoning displayed on each trade?",
        choices: [
          "To fill space on the screen",
          "It is required by the wallet",
          "Transparency — it helps educate users on why signals are generated",
          "It hides the real numbers",
        ],
        answer: 2,
        why: "The tips say AI reasoning transparency helps educate users on why signals are generated.",
      },
    ],
  },
  "platform-1": {
    actionTitle: "MT5 Treasure Hunt (Demo Only)",
    actionSteps: [
      "In MT5 on a demo account, find the timeframe list and say it out loud: M1, M5, M15, M30, H1, H4, D1, W1, MN.",
      "Export a chart the lesson's way: right-click the chart and Save as Picture (or Print Screen).",
      "Walk the EA install path without installing anything live: File, Open Data Folder, MQL5, Experts — the .mq5 file goes there, then compiles in MetaEditor.",
      "Find the WebRequest switch and write its path: Tools, Options, Expert Advisors, Allow WebRequest for listed URLs — that is the setting your tutorials must show.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "To install an EA in MT5, where does the .mq5 file go?",
        choices: [
          "Your desktop",
          "The broker's website",
          "File → Open Data Folder → MQL5 → Experts, then compile in MetaEditor",
          "Your email drafts",
        ],
        answer: 2,
        why: "The lesson gives the install path: File → Open Data Folder → MQL5 → Experts → paste the .mq5 file → Compile in MetaEditor.",
      },
      {
        q: "How do you export a chart from MT5?",
        choices: [
          "Right-click the chart → Save as Picture, or use Print Screen",
          "Charts cannot be exported",
          "Only by photographing the monitor with another phone",
          "Through the marketplace",
        ],
        answer: 0,
        why: "The lesson says to export charts: right-click chart → Save as Picture, or use Print Screen.",
      },
      {
        q: "Where do you enable WebRequest in MT5?",
        choices: [
          "The chart's right-click menu",
          "Your broker's mobile app",
          "Tools → Options → Expert Advisors → Allow WebRequest for listed URLs",
          "It is always on and cannot be found",
        ],
        answer: 2,
        why: "The lesson's path: Tools → Options → Expert Advisors → Allow WebRequest for listed URLs.",
      },
    ],
  },
  "platform-2": {
    actionTitle: "Walk the TradeLocker Webhook Path",
    actionSteps: [
      "Write the webhook setup path from memory, then check it against the lesson: Settings, API, Create Webhook, Copy URL.",
      "Note how charts get out of TradeLocker: the built-in screenshot tool or a browser screenshot — that image is what goes into the Vault.",
      "Record a teach-back on the two selling points: no download required (it runs in any modern browser) and webhook integrations that receive signals from AI Trading Vault.",
      "Add the audience note from the tips: TradeLocker is growing with prop firms and modern brokers — that is who this content speaks to.",
    ],
    actionMinutes: 8,
    quiz: [
      {
        q: "How do you run TradeLocker?",
        choices: [
          "Desktop software you must install",
          "Only on a broker's terminal",
          "In any modern web browser — no download required",
          "Only on Windows",
        ],
        answer: 2,
        why: "The lesson says TradeLocker is web-based — no download required, it runs in any modern web browser.",
      },
      {
        q: "Where do you create a webhook in TradeLocker?",
        choices: [
          "Settings → API → Create Webhook → Copy URL",
          "The chart's right-click menu",
          "Your profile page",
          "Webhooks are not supported",
        ],
        answer: 0,
        why: "The lesson gives the setup path: Settings → API → Create Webhook → Copy URL.",
      },
      {
        q: "What can TradeLocker receive from AI Trading Vault?",
        choices: [
          "Only news headlines",
          "Your MT5 password",
          "Trading signals via webhooks",
          "Nothing — they don't connect",
        ],
        answer: 2,
        why: "The lesson says TradeLocker supports receiving signals via webhooks from AI Trading Vault.",
      },
    ],
  },
  "platform-3": {
    actionTitle: "Snapshot and Script on TradingView",
    actionSteps: [
      "Export a chart the fast way: click the camera icon at the top-right of the chart (or right-click, Take Snapshot).",
      "Find where Pine Script lives and say what it is in one line: TradingView's programming language for custom indicators and strategies.",
      "Set one TradingView alert and note that alerts can send webhooks when conditions are met.",
      "Record a teach-back using the tip's audience insight: TradingView users are active on social media — a great audience for your content.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "How do you export a chart from TradingView?",
        choices: [
          "Click the camera icon at the top-right of the chart, or right-click → Take Snapshot",
          "Charts cannot be exported",
          "Only with a paid developer account",
          "By copying the URL only",
        ],
        answer: 0,
        why: "The lesson says chart export is the camera icon at top-right, or right-click → Take Snapshot.",
      },
      {
        q: "Pine Script is used for what?",
        choices: [
          "Custom indicators and strategies on TradingView",
          "Sending emails",
          "Mining crypto",
          "Designing logos",
        ],
        answer: 0,
        why: "The lesson defines Pine Script as TradingView's programming language for custom indicators and strategies.",
      },
      {
        q: "How many traders use TradingView worldwide, per the lesson?",
        choices: [
          "About 100,000",
          "Only professionals — the number is secret",
          "Over 50 million",
          "Fewer than MT5",
        ],
        answer: 2,
        why: "The lesson says over 50 million traders use TradingView worldwide.",
      },
    ],
  },
  "platform-4": {
    actionTitle: "Build the Comparison Post",
    actionSteps: [
      "Draft a comparison post or short script with one honest line per platform: MT5 for automated trading with EAs (desktop software), TradeLocker for web-based trading and webhook integrations, TradingView for charting and social features.",
      "Add the cross-platform workflow the tips love: analyze on TradingView, trade on MT5.",
      "Close with the platform-agnostic point: AI Trading Vault supports all three for chart upload and EA code generation, and the MT5 Trade Copier can copy trades from MT5 to other platforms.",
      "Read it out loud once — if a beginner couldn't follow it, simplify it before it ever gets posted.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "Which platform is best known for its Pine Script programming language?",
        choices: [
          "MetaTrader 5",
          "TradeLocker",
          "TradingView",
          "All of the above",
        ],
        answer: 2,
        why: "Pine Script is TradingView's language for custom indicators and strategies.",
      },
      {
        q: "What is the MT5 Trade Copier?",
        choices: [
          "A photo backup tool",
          "A chart theme",
          "A unique feature to copy trades from MT5 to other platforms",
          "A type of account",
        ],
        answer: 2,
        why: "The lesson calls the MT5 Trade Copier a unique feature to copy trades from MT5 to other platforms.",
      },
      {
        q: "For chart upload and EA code generation, AI Trading Vault supports which platforms?",
        choices: [
          "Only MT5",
          "Only TradingView",
          "All three — MT5, TradeLocker, and TradingView",
          "None — you must pick a side first",
        ],
        answer: 2,
        why: "The lesson says AI Trading Vault supports ALL THREE platforms for chart upload and EA code generation — it is platform-agnostic.",
      },
    ],
  },
  "community-1": {
    actionTitle: "Write Your Safety-Net Posts",
    actionSteps: [
      "Write the post you would make in the community after your own losing day: honest about the struggle, no spiraling — the lesson says sharing your struggles normalizes the process for everyone.",
      "Now draft the reply you would give a member who says they are about to revenge trade: support first, talk it through, remind them the community is here before the impulsive decision.",
      "Save both drafts as your go-to templates in your notes.",
      "Add one line to your template bank for the member who wants to quit after a losing month: losses are part of the journey, and they are not alone in it.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "What does community give traders, per the lesson?",
        choices: [
          "Support, accountability, and shared learning",
          "Guaranteed winning trades",
          "A replacement for learning charts",
          "Only entertainment",
        ],
        answer: 0,
        why: "The lesson opens with it: trading can be isolating — community provides support, accountability, and shared learning.",
      },
      {
        q: "In the lesson's example, what did posting in the community first prevent?",
        choices: [
          "A member missing a webinar",
          "A revenge trade after a loss — the member was talked out of it and saved their account",
          "A member forgetting their password",
          "A double subscription charge",
        ],
        answer: 1,
        why: "The example says a trader about to revenge trade posted first, got support, and was talked out of it — community accountability can save accounts.",
      },
      {
        q: "What happens with members who feel connected to the community?",
        choices: [
          "They trade larger sizes",
          "They stay longer and refer more people",
          "They stop asking questions",
          "They need less support",
        ],
        answer: 1,
        why: "The lesson says community members who feel connected stay longer and refer more people.",
      },
    ],
  },
  "community-2": {
    actionTitle: "The VEDD Difference in 30 Seconds",
    actionSteps: [
      "Record a 30-second teach-back covering the online-university feel: courses, certifications, live classes, and a campus-style community.",
      "Name the four community values in it: Integrity, Continuous Learning, Generosity, and Excellence.",
      "Add the faith-and-finance blend in one honest line — trading education with biblical wisdom — since the lesson says it draws traders seeking purpose beyond profits.",
      "Close with the growth path you are proof of: member to ambassador to leader, with the Host Dashboard and EA Marketplace as the tools that power it.",
    ],
    actionMinutes: 8,
    quiz: [
      {
        q: "What makes the VEDD AI community different from other trading platforms?",
        choices: [
          "Just another trading signals group",
          "An Online University-style experience with faith-based principles and leader development",
          "It is only for professional traders",
          "There are no community features at all",
        ],
        answer: 1,
        why: "The lesson says VEDD is structured like an online university and uniquely blends trading education with biblical wisdom, while developing members into leaders.",
      },
      {
        q: "Which four values does the lesson name for the community?",
        choices: [
          "Speed, Hype, Volume, Luck",
          "Integrity, Continuous Learning, Generosity, and Excellence",
          "Profit, Fame, Power, Status",
          "The lesson names no values",
        ],
        answer: 1,
        why: "The lesson lists the community values: Integrity, Continuous Learning, Generosity, and Excellence.",
      },
      {
        q: "What does the Host Dashboard enable?",
        choices: [
          "Live events, training sessions, and community gatherings",
          "Broker account opening",
          "Tax filing",
          "Only private messaging",
        ],
        answer: 0,
        why: "The lesson says the Host Dashboard enables live events, training sessions, and community gatherings.",
      },
    ],
  },
  "community-3": {
    actionTitle: "Start Your Tribe List",
    actionSteps: [
      "List 5-10 real people from your existing network — friends, family, colleagues — who are interested in trading or investing. Start there, not with strangers.",
      "Pick your niche and write it down: crypto traders, forex folks, swing traders, or day traders.",
      "Create the WhatsApp or Telegram group and write the welcome message plus a simple onboarding flow for new members.",
      "Assign the first roles from the tips — chart analyzer, motivation poster, question answerer — and plan the weekly virtual meetup: charts, wins, and support through losses.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "Where do you start building your local VEDD tribe?",
        choices: [
          "Cold-calling strangers",
          "Your existing network — friends, family, and colleagues interested in trading or investing",
          "Buying followers",
          "Only other ambassadors",
        ],
        answer: 1,
        why: "The lesson says start with your existing network — friends, family, colleagues interested in trading or investing.",
      },
      {
        q: "How big should the starting group be?",
        choices: [
          "As big as possible on day one",
          "Begin with 5-10 committed members — quality over quantity builds a stronger foundation",
          "Exactly 500 people",
          "One person is enough forever",
        ],
        answer: 1,
        why: "The Start Small, Think Big key point says begin with 5-10 committed members; quality over quantity.",
      },
      {
        q: "What does partnering with other ambassadors do?",
        choices: [
          "Splits your earnings in half",
          "Cross-promotion and combined audiences grow faster together — like the two time zones creating 24/7 coverage",
          "It is against the rules",
          "Nothing changes",
        ],
        answer: 1,
        why: "The lesson's example: two ambassadors in different time zones partnered for 24/7 coverage and doubled engagement — collaboration beats competition.",
      },
    ],
  },
  "community-4": {
    actionTitle: "Plan Your First Event",
    actionSteps: [
      "Pick your event type from the lesson's list — Live Chart Analysis, Q&A Session, Strategy Deep-Dive, or Beginner Bootcamp — and schedule it at least 1 week out in the Host Dashboard.",
      "Generate or draft your slides with the AI presentation tool so you look professional without hours of prep, and test your audio/video.",
      "Write the promo post plus the two reminder messages: one for 24 hours before, one for 1 hour before.",
      "Write the follow-up before the event even happens: share the recording, answer leftover questions, invite everyone to the next one — that follow-up is what converts attendees into active members.",
    ],
    actionMinutes: 20,
    quiz: [
      {
        q: "How far ahead should events be scheduled?",
        choices: [
          "The same morning is fine",
          "At least 1 week ahead, with consistent promotion",
          "A year ahead",
          "Timing does not matter",
        ],
        answer: 1,
        why: "The Event Planning key point says schedule events at least 1 week ahead and promote consistently.",
      },
      {
        q: "When do the reminder messages go out?",
        choices: [
          "Only after the event ends",
          "24 hours before and 1 hour before",
          "Every hour for a week",
          "Reminders are not part of the plan",
        ],
        answer: 1,
        why: "The lesson says send reminders 24 hours and 1 hour before the event.",
      },
      {
        q: "What is the 'follow-up magic' after an event?",
        choices: [
          "Deleting the recording",
          "Post-event follow-up converts attendees to active members — share recordings, answer questions, invite to the next event",
          "Charging for the replay",
          "Never mentioning the event again",
        ],
        answer: 1,
        why: "The Follow-Up Magic key point says follow-up converts attendees to active members.",
      },
    ],
  },
  "community-5": {
    actionTitle: "Build a Member Spotlight",
    actionSteps: [
      "Build a simple spotlight template: member's name, what they did, what they learned, one quote from them.",
      "Ask one happy member for permission to share their story — permission first, always, before any post.",
      "Draft the spotlight celebrating the process, not just profits: a first analysis completed or a lesson finished counts as a win.",
      "Plan the encouragement loop: invite members to share their own VEDD experiences and tag VEDD, and reshare their content so they feel like stars.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "Before sharing a member's success story, you must do what?",
        choices: [
          "Ask their permission",
          "Improve the numbers a little",
          "Post it before they change their mind",
          "Tag their broker too",
        ],
        answer: 0,
        why: "The tips say always ask permission before sharing someone's story or results.",
      },
      {
        q: "Why spotlight a different member each week?",
        choices: [
          "To fill the content calendar only",
          "To make people feel valued — real member stories are your best marketing",
          "To rank members against each other",
          "It is required by the platform",
        ],
        answer: 1,
        why: "The lesson says spotlighting different members each week makes people feel valued, and real member stories are your best marketing.",
      },
      {
        q: "What should you celebrate besides profits?",
        choices: [
          "Nothing — only profits count",
          "The process — learning is a win too",
          "How many hours people spend online",
          "Only the biggest accounts",
        ],
        answer: 1,
        why: "The tip says celebrate the process, not just the profits — learning is a win too.",
      },
    ],
  },
  "community-6": {
    actionTitle: "Welcome Message and Milestone Map",
    actionSteps: [
      "Write your personal welcome DM for new members — a real message from you that asks about their trading goals, not an automated blast.",
      "Map the path on paper: New Member, Active Learner, Contributor, Ambassador — with one milestone you will recognize at each step (first chart analysis, first EA, 30-day streak, certification).",
      "Block 30 minutes a day in your calendar for community engagement and DMs, per the tip.",
      "Write your fast-response plan for problems: when a member has an issue, you respond quickly and work to solve it — complaints handled well turn critics into champions.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "What is the most effective way to retain new community members?",
        choices: [
          "Send automated emails only",
          "Wait for them to figure things out",
          "Send a personal welcome message and check in on their goals",
          "Ignore them until they complain",
        ],
        answer: 2,
        why: "The Personal Touch key point says a personal welcome message asking about their goals creates lasting loyalty.",
      },
      {
        q: "What is the member progression path in the lesson?",
        choices: [
          "New Member → Active Learner → Contributor → Ambassador",
          "Buyer → Seller → Broker → Owner",
          "Student → Teacher → Principal → Retired",
          "There is no path",
        ],
        answer: 0,
        why: "The lesson lays out the path: New Member → Active Learner → Contributor → Ambassador.",
      },
      {
        q: "When a member has a problem, what does the lesson say to do?",
        choices: [
          "Wait a week to see if it resolves itself",
          "Address it quickly — solve it fast, because unhappy members talk louder than happy ones",
          "Delete the complaint",
          "Tell them to read the FAQ only",
        ],
        answer: 1,
        why: "The Quick Response key point says solve problems fast — feedback handled well turns critics into champions.",
      },
    ],
  },
  "ai-tools-1": {
    actionTitle: "Backtest Before Anything",
    actionSteps: [
      "Open the SS AI Engine and find Backtest Mode — paper only, no live account connected for this drill.",
      "Run one HFT strategy against historical data and write down what the lesson says it shows: win rate, drawdown, profit factor, and total return.",
      "Find the Connected Account Switcher and note what loads per account: its own risk settings — lot size, weekly target, direction filter, max daily trades.",
      "Record a teach-back covering the machine honestly: 18 strategies running in parallel, weekly goal phases from warming_up to target_reached, and the Brain Enforcer pre-filtering every proposed trade. No results promised — the backtest is how you check before risking anything.",
    ],
    actionMinutes: 20,
    quiz: [
      {
        q: "How many HFT strategies does the SS AI Engine run simultaneously?",
        choices: [
          "3",
          "18 — scalping, momentum surfing, session breakout, sniper, and compound strategies in parallel",
          "1 at a time",
          "Over 200",
        ],
        answer: 1,
        why: "The lesson says the engine runs 18 HFT strategies simultaneously on pairs like XAUUSD, GBPUSD, and EURUSD via TradeLocker.",
      },
      {
        q: "What does the Brain Enforcer do?",
        choices: [
          "It writes the weekly newsletter",
          "It pre-filters every proposed trade using learned per-pair knowledge — a pair on a losing streak gets skipped automatically",
          "It sets your subscription price",
          "It only works after you go live",
        ],
        answer: 1,
        why: "The lesson says the Brain Enforcer is a pre-filter using learned per-pair knowledge — if a pair is on a losing streak, the engine skips it automatically.",
      },
      {
        q: "What is the order of the weekly goal phases?",
        choices: [
          "pushing → cruising → building → warming_up",
          "warming_up → building → accelerating → cruising → pushing → target_reached",
          "target_reached comes first, then warming_up",
          "There are only two phases",
        ],
        answer: 1,
        why: "The lesson lists the phases: warming_up, building, accelerating, cruising, pushing, target_reached — adjusting lot sizes as it goes.",
      },
    ],
  },
  "ai-tools-2": {
    actionTitle: "Explain the Brain to a Skeptic",
    actionSteps: [
      "Record a teach-back that starts per-pair: the brain tracks each pair separately — its win rates, preferred direction, best sessions, average ATR, and loss streaks.",
      "Explain the learning rhythm: after every 5 recorded trade results, the brain auto-retrains — nobody has to press anything.",
      "Use the lesson's own example: GBPUSD loses 4 trades in a row, so the Brain Enforcer blocks GBPUSD signals until the streak clears or the session changes.",
      "Close with what happens after a retrain: the brain generates its own autonomous signals from what it learned — entry zones, SL/TP, and confidence scores.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "How often does the VEDD Brain auto-retrain?",
        choices: [
          "Once a year",
          "After every 5 trade results are recorded",
          "Only when you pay for an upgrade",
          "It never retrains",
        ],
        answer: 1,
        why: "The lesson says after every 5 trade results are recorded, the brain auto-retrains — updating win rates, preferred direction, best sessions, average ATR, and loss tracking per pair.",
      },
      {
        q: "What does the Brain Enforcer do with a pair on a losing streak?",
        choices: [
          "Doubles its trade size to win it back",
          "Blocks its signals before they reach the AI — it is a hard pre-trade filter",
          "Deletes the pair forever",
          "Sends you an advertisement",
        ],
        answer: 1,
        why: "The lesson says the Enforcer is a hard pre-trade filter: a pair on a losing streak, in a bad session, or outside its ATR comfort zone gets blocked before the signal reaches the AI.",
      },
      {
        q: "What does the brain do right after each retrain?",
        choices: [
          "It auto-generates autonomous trade signals based purely on what it has learned",
          "It resets all knowledge to zero",
          "It emails your broker",
          "Nothing until the next month",
        ],
        answer: 0,
        why: "The lesson says after each retrain, the brain auto-generates autonomous trade signals from its learned knowledge — no new market scan needed.",
      },
    ],
  },
  "ai-tools-3": {
    actionTitle: "Paper Trade the Sol Engine",
    actionSteps: [
      "Open the Sol Engine in Paper Trading mode — no wallet required — and watch a signal form with its confidence score.",
      "Open one virtual position and confirm what the lesson promises: paper trades use real prices and real market behavior, just virtual capital.",
      "Set the four risk controls on paper: Direction Filter, Risk Per Trade %, Max Daily Trades, and the Stop-Order Price Level floor.",
      "Close the browser tab and note the lesson's key fact for your teach-back: server-side automation still closes paper positions at TP or SL while you are gone.",
    ],
    actionMinutes: 20,
    quiz: [
      {
        q: "What does Paper Trading mode in the Sol Engine use?",
        choices: [
          "Fake prices from last year",
          "Real market prices, real timing, real behavior — with virtual capital and no wallet required",
          "Real money, but smaller amounts",
          "Only demo tokens with no market data",
        ],
        answer: 1,
        why: "The lesson says paper mode opens virtual positions using real market prices and tracks P&L and win rate — perfect for risk-free testing.",
      },
      {
        q: "Which of these is NOT one of the Sol Engine's four risk controls?",
        choices: [
          "Direction Filter",
          "Risk Per Trade %",
          "Guaranteed Profit %",
          "Max Daily Trades",
        ],
        answer: 2,
        why: "The four controls are the Direction Filter, Risk Per Trade %, Max Daily Trades, and the Stop-Order Price Level — there is no profit guarantee setting.",
      },
      {
        q: "How do live Sol Engine trades execute?",
        choices: [
          "Through Jupiter swap, at the best available price across Solana liquidity pools",
          "By email to a broker",
          "Manually, one pool at a time",
          "They never execute",
        ],
        answer: 0,
        why: "The Jupiter Swap Execution key point says live trades execute at the best available price via Jupiter's smart routing.",
      },
    ],
  },
  "ai-tools-4": {
    actionTitle: "The Two-Step Check on a Real Chart",
    actionSteps: [
      "Upload a chart screenshot and read the full analysis: patterns, trend direction, key support/resistance, entry/exit/SL/TP, and the confidence score.",
      "Before you would act on it, run the same idea through AI Second Opinion.",
      "Count off the checklist factors you can find in the result — the lesson names trend alignment, news sentiment, volume confirmation, risk-reward ratio, session timing, and pattern quality among the 14 points.",
      "Write one sentence on what the news-awareness adds: the Second Opinion fetches live headlines and the economic calendar, so it can flag a major release sitting in front of your trade.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "How many points are in the AI Second Opinion's institutional checklist?",
        choices: [
          "3 points",
          "14 points",
          "50 points",
          "It has no checklist",
        ],
        answer: 1,
        why: "The lesson says the Second Opinion runs a 14-point institutional checklist including trend alignment, news sentiment, volume confirmation, risk-reward, and session timing.",
      },
      {
        q: "What does Chart Analysis identify from your screenshot?",
        choices: [
          "Patterns, trend direction, key support/resistance levels, momentum indicators, and entry/exit/SL/TP with a confidence score",
          "Only the pair name",
          "Your account balance",
          "Tomorrow's exact closing price",
        ],
        answer: 0,
        why: "The lesson lists exactly those outputs from GPT-4o Vision analysis of any chart screenshot.",
      },
      {
        q: "What makes the Second Opinion news-aware?",
        choices: [
          "It reads your email",
          "It fetches live news headlines and economic calendar events to inform the confirmation",
          "It waits for you to summarize the news",
          "It is not news-aware",
        ],
        answer: 1,
        why: "The lesson says the Second Opinion system fetches live news headlines and economic calendar events — not just technicals.",
      },
    ],
  },
  "ai-tools-5": {
    actionTitle: "Run a What-If Before You Judge a Trade",
    actionSteps: [
      "Open What-If Scenario Analysis and set up one trade idea two ways: original stop, and stop moved to breakeven.",
      "Read the modeled outcomes for both versions — best case, worst case, and most likely — and write down which the probabilities favor.",
      "Open this week's Weekly Strategy and name its parts: market direction, key pairs to watch, entry conditions, risk parameters, and the recommended HFT mode.",
      "Record a teach-back on the EA Generator's honest pitch: it turns your analysis into transparent, reviewable MT5 code in about 60 seconds — no programming, and you own the code.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "Which VEDD AI tool lets you test trading scenarios without risking real money?",
        choices: [
          "EA Generator",
          "What-If Scenario Analysis",
          "Weekly Strategy Generator",
          "AI Second Opinion",
        ],
        answer: 1,
        why: "What-If models different entry, SL, and TP combinations and gives probability-weighted outcomes before any money is risked.",
      },
      {
        q: "What does the Weekly Strategy Generator produce?",
        choices: [
          "A full weekly plan: market direction, key pairs to watch, entry conditions, risk parameters, and a recommended HFT mode",
          "Only a list of pairs",
          "Your tax documents",
          "A new broker account",
        ],
        answer: 0,
        why: "The lesson says the Weekly Strategy Generator produces a full trading plan every week with exactly those parts.",
      },
      {
        q: "What does the What-If analysis show you for each scenario?",
        choices: [
          "A single guaranteed outcome",
          "Best case, worst case, and most likely outcomes",
          "Other traders' private results",
          "Only the worst case",
        ],
        answer: 1,
        why: "The What-If key point in the example: the AI shows best case, worst case, and most likely outcomes, quantifying the probabilities.",
      },
    ],
  },
  "pm-1": {
    actionTitle: "Size a Trade With the Sizer",
    actionSteps: [
      "Write the 6 phases in order from memory, then check yourself: Seed, Sprout, Growth, Momentum, Acceleration, Peak.",
      "Open the Position Sizer and run a pretend example: a sample balance, an entry price, a stop-loss level, and your chosen risk % — paper numbers only.",
      "Record the exact lot size it outputs, and note that you did zero manual math.",
      "Find the Trade Log and list what it records for every entry: pair, direction, lot size, P&L, and which phase the trade was taken in.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "What does the Account Growth Plan's Position Sizer calculate automatically?",
        choices: [
          "Your broker's commission fees",
          "The exact lot size to risk a chosen % per trade, based on balance and stop distance",
          "Weekly profit guarantees",
          "Your account tier on the leaderboard",
        ],
        answer: 1,
        why: "The lesson says the Position Sizer calculates exact lot sizes from your phase, risk % per trade, and entry-to-stop distance — no manual math.",
      },
      {
        q: "What are the 6 growth phases, in order?",
        choices: [
          "Seed → Sprout → Growth → Momentum → Acceleration → Peak",
          "Peak → Acceleration → Momentum → Growth → Sprout → Seed",
          "Start → Middle → End, twice",
          "Bronze → Silver → Gold → Platinum",
        ],
        answer: 0,
        why: "The lesson defines the 6 phases: Seed → Sprout → Growth → Momentum → Acceleration → Peak, each with a balance threshold.",
      },
      {
        q: "What happens when your account balance crosses a phase threshold?",
        choices: [
          "Nothing until you email support",
          "The plan levels up automatically and adjusts recommended lot sizes and weekly targets",
          "Your account is locked for review",
          "Your Trade Log is erased",
        ],
        answer: 1,
        why: "The lesson says when your account crosses a threshold, the plan levels up automatically and adjusts recommended lot sizes and weekly targets.",
      },
    ],
  },
  "pm-2": {
    actionTitle: "Switch Accounts and Watch Settings Follow",
    actionSteps: [
      "Open the Connected Account Switcher and read the status of each connected account — green 'Live' for MT5 with active EA data, 'Connected' or 'Offline' for TradeLocker.",
      "Select an account and find its own saved settings: risk per trade, lot size, weekly target, direction filter.",
      "If you have a second account, switch to it and watch the balance and settings change; if not, walk the same steps on your one account and note what would differ.",
      "Record a teach-back on why this matters: a prop firm account and a personal account need different risk profiles, and the switcher loads the right one automatically — and it remembers your last account next session.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "Which accounts appear together in the Connected Account Switcher?",
        choices: [
          "Only MT5 accounts",
          "MT5 EA accounts AND TradeLocker connections, in one unified dropdown",
          "Only bank accounts",
          "Accounts from other brokers you have never connected",
        ],
        answer: 1,
        why: "The lesson says the switcher is a unified dropdown showing every connected account — MT5 EA accounts and TradeLocker connections in one place.",
      },
      {
        q: "When you select a different account, what happens?",
        choices: [
          "You must re-enter all your settings by hand",
          "The platform loads that account's live balance and its own saved settings automatically",
          "The engine stops working",
          "Only the balance changes, settings stay global",
        ],
        answer: 1,
        why: "The lesson says each account stores its own risk settings, and switching loads that account's settings and live balance automatically.",
      },
      {
        q: "What happens to your account selection when you come back tomorrow?",
        choices: [
          "It resets to the first account ever made",
          "The last selected account is remembered across sessions and auto-selected",
          "You must reconnect everything daily",
          "It picks a random account",
        ],
        answer: 1,
        why: "The lesson says the last selected account is remembered across sessions — come back and VEDD auto-selects where you left off.",
      },
    ],
  },
  "pm-3": {
    actionTitle: "Swipe, Save, Share",
    actionSteps: [
      "Open the Social Hub and swipe through the cards: Like one setup to save it to your watchlist, Skip one that doesn't fit you.",
      "Long-press a card to open the full detail view and read the complete analysis breakdown.",
      "Check what every card carries: pair, timeframe, direction, entry/TP/SL levels, a live SVG price chart, AI confidence score, and the analyst's reasoning.",
      "Use a share button to copy the formatted signal text into your notes — that one-tap share is the content shortcut you will teach ambassadors.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "In the Social Hub, what does swiping right (Like) do?",
        choices: [
          "Saves the setup to your watchlist",
          "Places a live trade",
          "Deletes the card forever",
          "Follows the analyst automatically",
        ],
        answer: 0,
        why: "The lesson says swipe right (Like) saves a setup to your watchlist, swipe left (Skip) dismisses it, and long-press opens the full detail view.",
      },
      {
        q: "What kind of price chart does every Social Hub card carry?",
        choices: [
          "A static image that can break",
          "A live SVG price chart generated from the trade data, showing entry, TP, and SL zones",
          "No chart — text only",
          "A hand-drawn sketch",
        ],
        answer: 1,
        why: "The SVG Price Charts key point says every card has a live-generated price chart — no static images, no broken links.",
      },
      {
        q: "What does the Social Hub's share feature allow you to do?",
        choices: [
          "Only save setups privately",
          "Share signal cards to Twitter/social media with trade details in one tap",
          "Automatically trade signals from other users",
          "Send direct messages to traders",
        ],
        answer: 1,
        why: "The lesson says share buttons on every card give one-tap sharing to Twitter, a copied formatted signal text, or the device share sheet.",
      },
    ],
  },
  "pm-4": {
    actionTitle: "Run a Pre-Trade Review With ABBA",
    actionSteps: [
      "Open ABBA from the floating chat button and run the lesson's pre-trade format on a paper setup: 'I'm about to enter XAUUSD long at 2340, SL 2310, TP 2400. What do you think?'",
      "Read the structured review it gives back and note what it checked in your logic.",
      "Ask ABBA one platform question next — for example, what phase your engine is in, or what your account growth plan says.",
      "Write down what made the answers platform-specific rather than generic: ABBA knows the features, your phase, and your engine settings.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "What is ABBA?",
        choices: [
          "A generic chatbot with no trading knowledge",
          "VEDD's conversational AI assistant, powered by GPT-4o and trained on trading, VEDD features, and market analysis",
          "A broker's support line",
          "A chart pattern",
        ],
        answer: 1,
        why: "The lesson says ABBA is VEDD's conversational AI assistant powered by GPT-4o, trained specifically on trading, VEDD features, and market analysis.",
      },
      {
        q: "What can you use ABBA for before entering a trade?",
        choices: [
          "A pre-trade checklist — describe your setup and ABBA reviews your logic, flags risks, and confirms or challenges your reasoning",
          "Placing the trade for you secretly",
          "Nothing — ABBA only answers after trades close",
          "Only password resets",
        ],
        answer: 0,
        why: "The lesson says to use ABBA for pre-trade checklists — it gives a structured review in seconds, in plain English.",
      },
      {
        q: "How do you reach ABBA, and when is it available?",
        choices: [
          "By appointment only",
          "From any page via the floating chat button — available 24/7",
          "Only inside MT5",
          "Only on weekdays",
        ],
        answer: 1,
        why: "The lesson says ABBA is accessible from any page via the floating chat button, available 24/7.",
      },
    ],
  },
  "pm-5": {
    actionTitle: "Plan a Stop-Order Breakout (Paper Plan)",
    actionSteps: [
      "Pick a session and mark its pre-session range on a chart, the way the Market Open Breakout detector does.",
      "Write the stop order plan on paper — no live orders in this drill: a buy-stop just above the range or a sell-stop just below it, with direction, lot size, TP, and SL.",
      "Find the stop orders management panel and note what it shows: all pending orders, current price vs trigger, and one-click modify or cancel.",
      "Record a teach-back on the honest benefit: the order is placed before the session, so the breakout can be taken without watching the charts — no alarm clocks, no FOMO.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "What is a stop order?",
        choices: [
          "An order to stop using the platform",
          "A pre-set trade that triggers automatically when price hits a specific level — buy-stop above, sell-stop below",
          "A market order you place by phone",
          "A fee for holding trades overnight",
        ],
        answer: 1,
        why: "The lesson says stop orders pre-set trades that trigger automatically when price hits a level — perfect for breakout trading without watching charts.",
      },
      {
        q: "What is the primary benefit of using Stop Orders with the Market Open Breakout detector?",
        choices: [
          "Guaranteeing profit on every trade",
          "Automating breakout entries so you don't need to watch every session open",
          "Reducing your broker's spread",
          "Getting exclusive signals not available elsewhere",
        ],
        answer: 1,
        why: "The lesson's pitch: set the order before the session opens and the system executes when price breaks out — no chart-watching required.",
      },
      {
        q: "Where do you manage pending stop orders?",
        choices: [
          "In a dedicated management panel — see all pending orders, current price vs trigger, modify or cancel anytime",
          "Only by emailing support",
          "Inside the Phantom wallet",
          "They cannot be changed once set",
        ],
        answer: 0,
        why: "The lesson says stop orders appear in a dedicated management panel where you can view, modify, or cancel them anytime.",
      },
    ],
  },
  "pm-6": {
    actionTitle: "Fire a Test Webhook",
    actionSteps: [
      "Walk the 3-step setup: Settings, Webhooks, Create Webhook — paste a test endpoint URL and pick one trigger event, like 'AI signal generated'.",
      "Use the built-in Test button to send a sample payload and verify it arrives — before any real trade ever triggers it.",
      "Write down two more trigger events from the lesson (for example: chart analysis completion, SS Engine trade opened/closed, weekly strategy published).",
      "Record a teach-back on the MT5 Trade Copier webhook: every MT5 trade — open, modify, close — mirrors to TradeLocker or any connected platform in real time.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "What is a webhook, in the lesson's words?",
        choices: [
          "An HTTP POST notification VEDD sends to any external URL when a trading event occurs",
          "A type of chart pattern",
          "A password manager",
          "A broker license",
        ],
        answer: 0,
        why: "The lesson defines webhooks as HTTP POST notifications VEDD sends to any external URL when a trading event occurs — connecting TradeLocker, Telegram, Discord, Zapier, or custom systems.",
      },
      {
        q: "What does the built-in Test button do?",
        choices: [
          "Places a small live trade",
          "Sends a sample payload to your endpoint so you can verify the connection without waiting for a real trade",
          "Tests your internet speed",
          "Deletes old webhooks",
        ],
        answer: 1,
        why: "The lesson says to test any webhook before going live using the built-in Test button — it fires a sample payload for verification.",
      },
      {
        q: "One API token works for what?",
        choices: [
          "Only webhooks",
          "Both the MT5 Chart Data EA and webhook authentication",
          "Only your email login",
          "Nothing — each feature needs five tokens",
        ],
        answer: 1,
        why: "The lesson says API tokens authenticate your webhooks and EAs securely — one token works for both the MT5 Chart Data EA and webhook authentication.",
      },
    ],
  },
  "btc-pred-1": {
    actionTitle: "Call It Before You Check",
    actionSteps: [
      "Look at a BTC chart first and write down your own direction call — buy, sell, or neutral — before opening the prediction page. Commit to it.",
      "Now open the 5-Minute BTC Prediction and compare: the engine's direction and its confidence percentage against your call.",
      "List the ingredients of its score from the lesson: RSI momentum, MACD histogram, the EMA stack (9/21/50), volume trend, and 1-hour trend alignment.",
      "Record a teach-back with the distinction you must always teach: confidence measures how many indicators agree — signal quality — never a promise of profit.",
    ],
    actionMinutes: 8,
    quiz: [
      {
        q: "How often does the 5-minute BTC prediction refresh?",
        choices: [
          "Every 30 seconds",
          "Once an hour",
          "Once a day",
          "Only when you pay",
        ],
        answer: 0,
        why: "The lesson says the signal refreshes every 30 seconds, pulling live BTC candles from public market data.",
      },
      {
        q: "Confidence in this tool measures what?",
        choices: [
          "A promise of profit",
          "Signal quality — how many indicators agree — not guaranteed returns",
          "The chance BTC hits an exact price",
          "How many users are watching",
        ],
        answer: 1,
        why: "The lesson is explicit: confidence is a measure of signal quality — how many indicators agree — not a promise of profit. Always teach this distinction.",
      },
      {
        q: "Why is the prediction tool US-legal, per the lesson?",
        choices: [
          "It uses a VPN",
          "It is display/analysis only — it does not place any trade on its own",
          "Bitcoin is unregulated",
          "It only runs in paper mode on Tuesdays",
        ],
        answer: 1,
        why: "The lesson says it is US-legal because it is display/analysis only and places no trades by itself — and it needs no exchange account or API key.",
      },
    ],
  },
  "btc-pred-2": {
    actionTitle: "Paper Mode Walkthrough on Kalshi",
    actionSteps: [
      "Open the Kalshi Auto-Trader with no credentials saved and confirm it runs in PAPER mode — simulated P&L, nothing real at stake.",
      "Find the four built-in risk controls and write them down: contracts per trade, max open trades, cooldown between trades, and minimum confidence threshold.",
      "Write the live connection steps without entering anything: the member gets an API Key (Key ID + private key) from kalshi.com/account/api — and this works even for Google sign-in accounts.",
      "Record a teach-back leading with compliance: Kalshi is CFTC-regulated in the US, and members start in paper, confirm they like the strategy, and only then go live.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "Why can US members legally auto-trade BTC through the Kalshi Auto-Trader?",
        choices: [
          "Because it uses a VPN",
          "Because Kalshi is a CFTC-regulated US exchange",
          "Because it only trades in paper mode",
          "Because Bitcoin is unregulated",
        ],
        answer: 1,
        why: "The lesson says Kalshi is a CFTC-regulated US exchange, so US members can legally auto-trade BTC contracts there.",
      },
      {
        q: "Without saved Kalshi credentials, how does the auto-trader run?",
        choices: [
          "It refuses to open",
          "In PAPER mode — members practice and watch simulated P&L before going live",
          "It trades with the ambassador's money",
          "It only shows news",
        ],
        answer: 1,
        why: "The lesson says without saved credentials it runs in paper mode, so members can practice risk-free first.",
      },
      {
        q: "On KXBTC hourly contracts, what does a BUY signal do?",
        choices: [
          "Buys YES on an 'above $X' bracket — a SELL signal targets a 'below $X' bracket",
          "Buys physical Bitcoin",
          "Sells all open contracts",
          "Waits for the next day",
        ],
        answer: 0,
        why: "The lesson says it trades KXBTC hourly price-range contracts: BUY buys YES on an above-bracket; SELL targets a below-bracket.",
      },
    ],
  },
  "btc-pred-3": {
    actionTitle: "Match the Strategy to the Market",
    actionSteps: [
      "Look at today's BTC chart and classify the conditions honestly: trending, or choppy and range-bound.",
      "Pick which of the three strategies fits those conditions and write one sentence why — Momentum for trends, Volume Profile for waiting on real breakouts, Markov for a statistical read.",
      "Find where the switch happens: Kalshi config, Auto-Trade Strategy, Save Config — and how you confirm it: the strategy badge on the Kalshi panel.",
      "Write your coaching line from the lesson: there is no single best strategy — paper-test all three for a week and pick what fits your style. No live contracts in this drill.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "The Momentum strategy is the default and shines when?",
        choices: [
          "In dead, sideways markets",
          "In trending conditions — it fires on the RSI/MACD/EMA signal and is the most active",
          "Only during news events",
          "It never fires",
        ],
        answer: 1,
        why: "The lesson says Momentum — the default — fires on the RSI/MACD/EMA signal, is the most active, and is best in trending conditions.",
      },
      {
        q: "What does the Volume Profile (VPVR) strategy trade?",
        choices: [
          "Every candle, up or down",
          "Breakouts above or below the Point of Control value area, confirmed by rising volume",
          "Only round-number prices",
          "Random entries to stay active",
        ],
        answer: 1,
        why: "The lesson says Volume Profile builds a volume-by-price map, finds the Point of Control and value area, and trades breakouts beyond it with volume confirmation.",
      },
      {
        q: "How does the Markov strategy decide?",
        choices: [
          "It copies the loudest trader online",
          "It classifies recent candles as up/down/flat and uses a transition-probability matrix to bet on the most likely next move",
          "It follows one moving average only",
          "It asks the ambassador",
        ],
        answer: 1,
        why: "The lesson says Markov classifies candles as up/down/flat and uses a transition-probability matrix for the most likely next move.",
      },
    ],
  },
  "fxbg-1": {
    actionTitle: "Read a Skip Log Line Like a Coach",
    actionSteps: [
      "Study the lesson's example line until you can decode it cold: 'Brain block ... + shadow 60%/5 -> blended 38%' — the pair is blocked in that session, shadows are winning 60% over 5 trades, and the blended rate is 38%.",
      "Write what the shadow engine is doing while blocked: paper-trading the skipped setups with a 1.5x ATR stop and a 2R target, scored against real 15-minute candles — no money risked.",
      "Write the unblock rule: shadow results count at half weight, and when the blended win rate rises above 40%, the block lifts automatically.",
      "Record a teach-back that includes the honest tip: never promise a block will lift — it lifts only if the shadow results earn it.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "When the FX Brain blocks a pair in one session, what happens in its other sessions?",
        choices: [
          "The pair is banned everywhere",
          "The pair still trades in its good sessions — the block is only for the losing session",
          "The whole engine stops",
          "The pair trades double size elsewhere",
        ],
        answer: 1,
        why: "The lesson says the brain learns per pair AND per session — a pair under 40% over 8+ trades in a session is blocked for new entries in that session only.",
      },
      {
        q: "At what weight do shadow results count next to real trades?",
        choices: [
          "Full weight",
          "Half weight",
          "Double weight",
          "They don't count at all",
        ],
        answer: 1,
        why: "The lesson says shadow results count at half weight next to real trades when computing the blended win rate.",
      },
      {
        q: "When does a session block lift?",
        choices: [
          "After 24 hours, no matter what",
          "Automatically, when the blended win rate rises above 40% — if shadows keep losing, the block stays",
          "When the member complains",
          "Never — blocks are permanent",
        ],
        answer: 1,
        why: "The lesson says if the blended win rate rises above 40%, the block lifts automatically; if shadows keep losing, the block stays with stronger evidence.",
      },
    ],
  },
  "fxbg-2": {
    actionTitle: "Do the R Math",
    actionSteps: [
      "Take a sample trade with a 50-pip stop and compute the R ladder on paper: 0.5R = +25 pips of profit, 1R = +50, 1.5R = +75, 2R = +100. R is the original risk — entry to first stop.",
      "Find the setting and say its name out loud: Engine settings, 'Let trades breathe' — one dropdown: Off, 0.5R, 1R (default), 1.5R, or 2R.",
      "Write the honest trade-off in your own words: with Stop Hold, a trade that goes slightly green then reverses takes the full original stop instead of closing near zero — and if a member sees more full stop-outs, the fix is 0.5R.",
      "Record a teach-back ending with the two protections that never change: stops are NEVER loosened, and daily loss limits plus the prop-firm drawdown limit still apply.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "What does 'R' mean in Stop Hold?",
        choices: [
          "The original risk — entry to the first stop",
          "Your account's return this month",
          "A rating the AI gives the pair",
          "The broker's spread",
        ],
        answer: 0,
        why: "The lesson defines R as the original risk (entry to first stop) — if your stop is 50 pips away, 1R is +50 pips of profit.",
      },
      {
        q: "With Stop Hold set to 1R, when may the AI tighten the stop?",
        choices: [
          "Immediately at entry",
          "Only once the trade is in profit by 1R — until then the original stop stays put",
          "Whenever it wants",
          "Never — stops can never move",
        ],
        answer: 1,
        why: "The lesson says Stop Hold stops the AI from tightening the stop until the trade is in profit by the chosen amount — 1R is the default.",
      },
      {
        q: "What is always true about stops under Stop Hold?",
        choices: [
          "Stops are never loosened, at any time — they only move in the protective direction",
          "Stops widen when the trade struggles",
          "Daily loss limits turn off",
          "The drawdown limit no longer applies",
        ],
        answer: 0,
        why: "The lesson says stops are NEVER loosened, and daily loss limits and the prop-firm drawdown limit still apply.",
      },
    ],
  },
  "fxbg-3": {
    actionTitle: "Read the Pace Board",
    actionSteps: [
      "Open the Goal Pacing view (or study the lesson's numbers) and find one FOCUS window and one AVOID window.",
      "Write the label rules from memory, then check: FOCUS = 5+ signals, 50%+ win rate, positive $/signal over the last 60 days; AVOID = 6+ signals, under 35%, losing — and AVOID windows need 85%+ confidence to trade.",
      "Read the weekly picture the agent shows: profit vs target, $/day needed, days left, and the consistency cap per day — and find what CAPPED means when the remaining goal is bigger than the cap allows.",
      "Record a teach-back on the golden rule: it catches up by picking BETTER windows, never by bigger size — lot size, risk per trade, daily loss limit, and the consistency rule are untouched.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "How does the Goal Pace Agent help a member catch up on a weekly goal?",
        choices: [
          "By doubling lot size when behind",
          "By choosing better pair/session windows while keeping risk and consistency rules fixed",
          "By turning off the daily loss limit",
          "By trading every pair in every session",
        ],
        answer: 1,
        why: "The golden rule: it catches up by picking better windows, never by bigger size — lot size, risk per trade, daily loss limit, and the consistency rule are untouched.",
      },
      {
        q: "What makes a window a FOCUS window?",
        choices: [
          "5+ signals, 50%+ win rate, and positive $/signal over the last 60 days of real trades",
          "Any window the member likes",
          "Windows with the biggest lot sizes",
          "Windows that trade the most often, win or lose",
        ],
        answer: 0,
        why: "The lesson defines FOCUS windows as 5+ signals, 50%+ win rate, positive $/signal — those are what the live engine is told to prefer.",
      },
      {
        q: "What does it mean when the agent shows CAPPED?",
        choices: [
          "The goal is already reached",
          "The remaining goal is bigger than the consistency rule allows per day, so the engine aims for the cap instead of forcing the full deficit",
          "The account is locked",
          "The week is over",
        ],
        answer: 1,
        why: "The lesson says when the remaining goal exceeds what the consistency rule allows per day, it shows CAPPED — protecting payout eligibility beats chasing a number in one day.",
      },
    ],
  },
  "fpo-1": {
    actionTitle: "Pick Three Features for One Prospect",
    actionSteps: [
      "Pick one trader type — a futures trader, an EA builder, or a crypto trader.",
      "From the catalog, choose only the 2-3 features that match that type. For a futures trader: the Futures AI Live Feed (NQ, ES, YM, GC, CL scanned every 2 minutes) plus the NinjaTrader 8 EA generator.",
      "Record a 60-second pitch using only those features — the tip is explicit: don't list all 135+ at once.",
      "If your type is an EA builder, do the live proof instead: upload a chart screenshot and watch the MQ5 code generate in seconds.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "Which VEDD feature scans NQ, ES, YM, GC, and CL every 2 minutes and posts live BUY/SELL signals?",
        choices: [
          "ABBA AI Assistant",
          "Futures AI Live Feed",
          "ORB Breakout Strategy",
          "EA Marketplace",
        ],
        answer: 1,
        why: "The catalog lists the Futures AI Live Feed as the 2-minute scanner across NQ, ES, YM, GC, CL with prop-firm circuit breakers.",
      },
      {
        q: "Multi-Timeframe Analysis synthesizes a consensus direction across which timeframes?",
        choices: [
          "M15, H1, H4, and D1",
          "Only the daily chart",
          "M1 and M5 only",
          "Weekly and monthly only",
        ],
        answer: 0,
        why: "The catalog says Multi-Timeframe Analysis analyzes a pair across M15, H1, H4, and D1 and synthesizes the consensus direction.",
      },
      {
        q: "Before the SS AI Brain Engine issues any signal, what must happen?",
        choices: [
          "A human approves it by phone",
          "Dual-agent consensus (quant + AI) with a 72%+ confidence floor",
          "The market must be closed",
          "Nothing — signals issue freely",
        ],
        answer: 1,
        why: "The catalog describes the SS AI Brain Engine as dual-agent consensus (quant + AI) with a 72%+ confidence floor before any signal issues.",
      },
    ],
  },
  "fpo-2": {
    actionTitle: "Run the Business Builder With a Sample Idea",
    actionSteps: [
      "Enter a sample business idea into the Business Builder and collect what it generates: name options, an entity recommendation (LLC, S-Corp, or C-Corp), formation provider links, banking partners, and a 90-day credit task plan.",
      "Open the Business Credit Builder and write its 6 phases in order: EIN, business banking, net-30 accounts, revolving credit lines, SBA pre-qualification, investor readiness.",
      "Open the Grants Hub and list three grant sources from the lesson: SBA, NSF, Department of Labor, CDFI Fund, EDA, JPMorgan Chase for Business, Google.org.",
      "Record a teach-back on the differentiator from the tips: an entrepreneur can launch their trading business using VEDD itself — most trading platforms never touch business formation at all.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "What does the VEDD Business Builder produce when you enter a business idea?",
        choices: [
          "A stock portfolio recommendation",
          "AI-generated business names, entity recommendations, formation links, and a 90-day credit plan",
          "An MT5 Expert Advisor file",
          "A Solana token launch",
        ],
        answer: 1,
        why: "The lesson says Biz Builder generates name options, entity recommendation, formation provider links, banking partners, and a 90-day credit task plan.",
      },
      {
        q: "How many phases does the Business Credit Builder guide you through?",
        choices: [
          "2 phases",
          "6 phases — from EIN and business banking through SBA pre-qualification and investor readiness",
          "12 phases",
          "It has no phases",
        ],
        answer: 1,
        why: "The lesson calls it a 6-phase guided program: EIN, business banking, net-30 accounts, revolving credit lines, SBA pre-qualification, and investor readiness.",
      },
      {
        q: "What does Funding Matches match your business profile to?",
        choices: [
          "SBA loans, CDFI grants, and investor leads",
          "Trading signals",
          "Other ambassadors",
          "Broker accounts",
        ],
        answer: 0,
        why: "The lesson says Funding Matches uses AI to match your business profile to SBA loans, CDFI grants, and investor leads.",
      },
    ],
  },
  "fpo-3": {
    actionTitle: "Map Your Earning Paths — Mechanics Only",
    actionSteps: [
      "Write the XP tier ladder in order: YG, Rising, Pro, Elite, OG — and one perk idea the lesson ties to climbing it (increasing perks at each level).",
      "List four ways the lesson says VEDD tokens are earned through activity: analysis activity, ambassador referrals, wear-to-earn clothing, EA marketplace sales, devotional streaks, challenge wins — pick any four.",
      "Find your own streak in the app and write how streaks work: complete at least one action each day, and longer streaks earn streak-bonus multipliers on token earnings.",
      "Explain wear-to-earn in one teach-back line: buy official VEDD clothing, tap the NFC chip on your phone, earn tokens daily. Keep every line about mechanics — how it works, never what anyone will make.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "What is the XP tier order in the lesson?",
        choices: [
          "YG → Rising → Pro → Elite → OG",
          "OG → Elite → Pro → Rising → YG",
          "Bronze → Silver → Gold → Diamond",
          "Seed → Sprout → Growth → Peak",
        ],
        answer: 0,
        why: "The lesson says tiers progress YG → Rising → Pro → Elite → OG with increasing perks at each level.",
      },
      {
        q: "What do daily streaks do?",
        choices: [
          "Nothing — they are just a counter",
          "Longer streaks earn streak-bonus multipliers on all VEDD token earnings",
          "They unlock broker leverage",
          "They replace the need to log in",
        ],
        answer: 1,
        why: "The lesson says you keep a streak by completing at least one action each day, and longer streaks earn streak-bonus multipliers on token earnings.",
      },
      {
        q: "How does NFC wear-to-earn work?",
        choices: [
          "You post a photo of your shirt weekly",
          "Buy official VEDD clothing, tap the NFC chip on your phone, and earn VEDD tokens daily",
          "The shirt trades for you",
          "You rent the clothing to other members",
        ],
        answer: 1,
        why: "The lesson describes wear-to-earn exactly that way: official clothing, tap the NFC chip, earn tokens daily.",
      },
    ],
  },
  "fpo-4": {
    actionTitle: "Two Tokens, Explained Clean",
    actionSteps: [
      "Write the allocation breakdown from memory, then check it against the lesson: 30% Community Rewards Pool, 20% Development, 20% Liquidity Pool, 15% Team, 10% Marketing, 5% Reserve.",
      "Record a teach-back separating the two systems in plain words: Earned VEDD is the platform reward token at a fixed rate (2,000 = $20 subscription credit); Market VEDD is the token bought on a DEX.",
      "Add the wallet piece: members can connect Phantom or Solflare to verify holdings and unlock gated subscription tiers, and holders vote on proposals with voting weight tied to balance.",
      "Keep the whole teach-back on mechanics — pools, rates, tiers, and wallets. No price predictions, no growth promises: that is what keeps you credible and compliant.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "What percentage of the total VEDD supply is allocated to the Community Rewards Pool?",
        choices: [
          "5%",
          "15%",
          "20%",
          "30%",
        ],
        answer: 3,
        why: "The lesson's allocation breakdown gives 30% to the Community Rewards Pool — funded at launch and actively distributing for ambassador activity, referrals, EA sales, devotional streaks, and challenges.",
      },
      {
        q: "What is the fixed rate for Earned VEDD?",
        choices: [
          "2,000 tokens = $20 subscription credit",
          "100 tokens = $100 cash",
          "There is no fixed rate for earned tokens",
          "1 token = 1 dollar, always",
        ],
        answer: 0,
        why: "The lesson defines Earned VEDD as platform reward tokens at a fixed rate: 2,000 = $20 subscription credit — separate from Market VEDD bought on a DEX.",
      },
      {
        q: "What does the Liquidity Pool (20%) provide?",
        choices: [
          "Loans to ambassadors",
          "DEX liquidity on Raydium, so anyone can buy/sell VEDD tokens on the open market at live prices",
          "The team's salaries",
          "Free subscriptions",
        ],
        answer: 1,
        why: "The lesson says the Liquidity Pool provides DEX liquidity on Raydium for open-market buying and selling.",
      },
    ],
  },
  "fpo-5": {
    actionTitle: "Tier Match Drill",
    actionSteps: [
      "Write three member needs: a beginner testing the waters, a serious trader who wants the full EA Generator, and a growth-minded user who wants the Business Builder and Live Trading Engine.",
      "Match each need to a plan from the lesson — Free, Starter ($49.95/mo), Premium ($149.99/mo) — with one feature-based reason each.",
      "Note the two alternate payment paths: holding enough VEDD tokens in a connected Solana wallet to unlock tiers, and ambassador credits (1 credit = $0.01 — Starter costs 4,995 credits, Premium 14,999).",
      "Record a teach-back that positions Starter as the serious-trader entry and Premium as the tier with the business tools — features and fit only, never income talk.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "How many chart analyses does the Free plan include per month?",
        choices: [
          "Unlimited",
          "3 chart analyses per month — plus pattern recognition, signals, community access, and token earning",
          "None at all",
          "50",
        ],
        answer: 1,
        why: "The lesson describes the Free plan as 3 chart analyses/month with AI pattern recognition, entry/exit signals, community access, achievements and XP, token earning, ambassador training, and more — a full demo, not a teaser.",
      },
      {
        q: "Which subscription plan includes the Business Builder, Grants Hub, and Business Credit Builder?",
        choices: [
          "Free",
          "Starter",
          "Premium",
          "Yearly only",
        ],
        answer: 2,
        why: "The lesson lists Business Credit Builder, Business Builder, and Grants Hub among Premium's features, along with the Live Trading Engine and unlimited analyses.",
      },
      {
        q: "What does BYOK let a member do?",
        choices: [
          "Bring Your Own AI Key — connect OpenAI, Anthropic, or Groq keys to power AI features at their own cost, unlocking Economy Mode",
          "Skip the subscription entirely forever",
          "Use another member's account",
          "Pay with a paper check",
        ],
        answer: 0,
        why: "The lesson says BYOK connects the member's own OpenAI, Anthropic, or Groq keys to power AI features at their own cost and unlocks Economy Mode for reduced spend.",
      },
    ],
  },
  "present-1": {
    actionTitle: "Present Mode Rehearsal",
    actionSteps: [
      "Open the Presentation Hub at /ambassador/present from your ambassador dashboard.",
      "Pick a pitch deck, tap Present for the fullscreen view, and walk the whole deck out loud once — on your own account, start to finish.",
      "Now open a Setup Walkthrough deck and follow one deep link straight into the live app, the way you would with a prospect watching.",
      "Record that walkthrough with the built-in screen recording — one solid session becomes reusable short-form content.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "What makes the Setup Walkthrough decks different from standard pitch decks?",
        choices: [
          "They are longer",
          "They deep-link straight into the live app to demo real setup flows",
          "They can only be viewed on desktop",
          "They contain no text",
        ],
        answer: 1,
        why: "The lesson says Setup Walkthrough decks deep-link into the app so you demo real setup flows — connect a broker, start the engine — instead of just talking about them.",
      },
      {
        q: "What does Present mode give you?",
        choices: [
          "A fullscreen, distraction-free view — perfect for handing your phone to someone or screen-sharing",
          "Automatic signups",
          "A printed handout",
          "A different deck each time",
        ],
        answer: 0,
        why: "The lesson says Present mode is a fullscreen, distraction-free view for live pitching.",
      },
      {
        q: "Why record your walkthrough?",
        choices: [
          "So support can review it",
          "To turn a single live demo into reusable short-form content",
          "It is required before presenting",
          "Recordings replace the deck",
        ],
        answer: 1,
        why: "The lesson says to record your walkthrough directly so one live demo becomes reusable content — one session, a week of content.",
      },
    ],
  },
  "present-2": {
    actionTitle: "Guardrails Pitch Reps",
    actionSteps: [
      "Write your three-sentence answer to 'Won't the AI blow my account?' using only the lesson's guardrails: concentration caps, per-symbol cooldowns, a correlated-basket cap, and an unrealized-drawdown halt on every engine.",
      "Add one line on the Options AI Engine's risk shape: defined-risk credit spreads — capped risk, known before you enter — instead of naked long options.",
      "Add the broker answer for prop-firm traders: DXtrade (Velotrade) is a second FX broker for the SS Engine, with per-trade risk sized as a % of the account.",
      "Close your reps by pointing a nervous beginner to FX Paper Trading: zero risk, trades auto-close on SL/TP, and it trains the FX brain.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "How does the Options AI Engine now limit risk on each trade?",
        choices: [
          "It buys naked long calls and puts",
          "It trades defined-risk credit spreads with loss capped up front",
          "It never uses a stop loss",
          "It only trades on paper",
        ],
        answer: 1,
        why: "The lesson says the Options AI Engine trades defined-risk credit spreads (bull-put / bear-call) instead of naked long options, with a graduated confidence score gating entries.",
      },
      {
        q: "Which of these guardrails runs on every engine?",
        choices: [
          "An unrealized-drawdown halt — alongside concentration caps, per-symbol cooldowns, and a correlated-basket cap",
          "Unlimited position sizes",
          "A promise to recover losses",
          "Manual approval of every trade by support",
        ],
        answer: 0,
        why: "The lesson lists the Engine Risk Guardrails — concentration caps, per-symbol cooldowns, correlated-basket cap, and unrealized-drawdown halt — running on every engine.",
      },
      {
        q: "What does FX Paper Trading mode do?",
        choices: [
          "Simulates signals with zero risk — trades auto-close on SL/TP and train the FX brain",
          "Uses small real amounts without telling you",
          "Only works for futures",
          "It is a video course",
        ],
        answer: 0,
        why: "The lesson calls FX Paper Trading the risk-free on-ramp: simulate signals with zero risk, trades auto-close on SL/TP, and it trains the FX brain.",
      },
    ],
  },
  "present-3": {
    actionTitle: "Flip the Objection, Batch a Reel",
    actionSteps: [
      "Write the profit-split answer for 'I can't justify a subscription yet' in your own words, using only the lesson's mechanics: no subscription — VEDD takes 30% of prop-firm net profit, the trader keeps 70%, and enrolled users get full AI access via the cost-cap unlock.",
      "Open Content Studio and plan a batch: two or three text-to-video hooks generated at Fast quality.",
      "Pick the best one and note the workflow from the tips: re-render your best at High quality before posting.",
      "Pair the pipeline the lesson teaches: Content Studio clips for reach, recorded Presentation Hub walkthroughs for proof — together they keep you posting consistently.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "Under the Ambassador Profit-Split Program, what does VEDD take instead of a subscription?",
        choices: [
          "A flat $99 setup fee",
          "30% of the user's prop-firm net profit — the trader keeps 70%",
          "100% of the first month's profit",
          "Nothing — it is fully free",
        ],
        answer: 1,
        why: "The lesson says Profit-Split replaces the subscription: VEDD takes 30% of prop-firm net profit, the trader keeps 70%, with full AI access via the cost-cap unlock.",
      },
      {
        q: "What can Content Studio generate?",
        choices: [
          "AI trading videos and reels — text-to-video or image-to-video, in Fast or High quality",
          "Broker accounts",
          "Legal contracts",
          "Only static images",
        ],
        answer: 0,
        why: "The lesson says Content Studio generates AI trading videos and reels — text-to-video or image-to-video, Fast or High quality.",
      },
      {
        q: "What is the recommended Content Studio workflow from the tips?",
        choices: [
          "Generate everything at High quality, always",
          "Batch-generate reels at Fast quality, then re-render your best one at High before posting",
          "Post unedited first drafts only",
          "Never reuse a walkthrough recording",
        ],
        answer: 1,
        why: "The tip says batch-generate at Fast, then re-render your best one at High before posting.",
      },
    ],
  },
  "what-shipped": {
    actionTitle: "Show the Receipts on Your Own Page",
    actionSteps: [
      "Open your own Weekly Strategy page and find the guard scoreboard — every time a protection acted: a stop kept tight, a size capped, a trade refused.",
      "Pick one entry in the skipped-trades feed and read its named reason for the pass.",
      "Find that blocked trade's would-be result — how the full plan scored against real prices later — and write one sentence: did this guard earn its keep or cost a win?",
      "Record a teach-back using the lesson's phrase 'would-be results' — it is the feature nobody else shows.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "What does the guard scoreboard record?",
        choices: [
          "Every time a protection acted — a stop kept tight, a size capped, a trade refused — counted and listed",
          "Only winning trades",
          "Members' subscription payments",
          "Nothing — it is decorative",
        ],
        answer: 0,
        why: "The lesson says the guard scoreboard records every time a protection acted, and the skipped-trades feed names the reason for every pass.",
      },
      {
        q: "What happens to a trade a guard blocks?",
        choices: [
          "It is forgotten immediately",
          "When the guard refused it with a full plan, the system scores that plan against real prices later — the would-be results",
          "It is traded anyway on another account",
          "It counts as a loss automatically",
        ],
        answer: 1,
        why: "The lesson says blocked trades are not memory-holed: the plan is scored against real prices later so users can prove whether each guard helps or hurts.",
      },
      {
        q: "How does a proven practice pattern become a real guard?",
        choices: [
          "Automatically, with no human involved",
          "By the user's own tap, after it clears the statistical bar in practice",
          "Support adds it on request",
          "It can never become a guard",
        ],
        answer: 1,
        why: "The lesson says proven lessons become rules — promoted by the user's own tap into real guards that refuse matching live trades.",
      },
    ],
  },
  "explain-in-30-seconds": {
    actionTitle: "The 30-Second Drill",
    actionSteps: [
      "Set a timer and deliver the pitch out loud in the lesson's order: VEDD practices first in shadow mode, proven losers can be promoted into guards, blocked trades still get scored, and the watchdog checks every engine every 30 minutes.",
      "Record it and listen back with the compliance ear: cut anything that sounds like a profit or win-rate promise — you are selling the process: practice, proof, promotion, receipts.",
      "Add the trail version in one breath: if a pair keeps giving back gains, tighten its trail; if trailing is working for a pair, lock that profile in.",
      "Repeat until it fits about 30 seconds and you could say it to a friend without notes.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "In the 30-second pitch, what does VEDD do before anything trades live?",
        choices: [
          "It practices first — every signal is rehearsed against real prices in shadow mode",
          "It asks social media for votes",
          "It waits for a news event",
          "It copies the biggest account",
        ],
        answer: 0,
        why: "The lesson's script opens with it: most bots just trade — VEDD practices first, rehearsing every signal against real prices in shadow mode.",
      },
      {
        q: "How often does the watchdog check every engine?",
        choices: [
          "Once a day",
          "Every 30 minutes",
          "Only when you open the app",
          "Once a week",
        ],
        answer: 1,
        why: "The lesson's close: a watchdog checks every engine every 30 minutes, counting FX silence in market hours only.",
      },
      {
        q: "When a prospect asks 'does it work?', what does the lesson tell you to do?",
        choices: [
          "Promise a win rate",
          "Show panels and would-be results, not adjectives — and never promise profits",
          "Change the subject",
          "Offer a discount",
        ],
        answer: 1,
        why: "The tips say never promise profits or win rates — sell the process, and show the guard panels and would-be results as evidence.",
      },
    ],
  },
  "trail-story": {
    actionTitle: "One Sentence, Then the DM Version",
    actionSteps: [
      "Write the one-sentence story from memory: 'VEDD fits the exit to the pair using its own trade history.' That repeatable sentence is the whole asset.",
      "Expand it into a 3-sentence DM for a prospect: the Trail study measures giveback — peak gain handed back before the close — per pair and per strategy.",
      "Add the formation rule: with 10 or more closed trades, a pattern can become a trail guard — Tighten for groups that round-trip their gains, Lock profile for groups where the current trail is provably right.",
      "Close the DM with the boundary that keeps it honest: trail guards touch exits only — never entries or sizing.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "What must a losing FX pattern prove before a user can promote it into a real guard?",
        choices: [
          "It lost three trades in a row",
          "50+ practice trades, average R at or below -0.2, win rate 40% or less, and no winning week in the last 30 days",
          "One very large loss",
          "Nothing — lessons become guards automatically",
        ],
        answer: 1,
        why: "That is the statistical bar from the engine lessons: 50+ practice trades, avg R at or below -0.2, 40% wins or less, no winning week in 30 days — and promotion is by the user's tap.",
      },
      {
        q: "What does the Trail study measure?",
        choices: [
          "Giveback — how much of each trade's peak gain was handed back before the close, per pair and per strategy",
          "How fast you can click",
          "Broker commission totals",
          "News sentiment",
        ],
        answer: 0,
        why: "The lesson says the Trail study measures giveback for every strategy and pair — crypto in R on live trades, Sol in percent on paper and shadow trades.",
      },
      {
        q: "Trail guards can change what?",
        choices: [
          "Entries and sizing",
          "Exits only — guards never touch entries or sizing",
          "The broker you use",
          "Your subscription tier",
        ],
        answer: 1,
        why: "The lesson is explicit: proven patterns become trail guards for exits only — guards never touch entries or sizing.",
      },
    ],
  },
  "the-loop": {
    actionTitle: "Walk the Loop With Your Own Idea",
    actionSteps: [
      "Take a strategy idea of your own — a breakout you swear by, a session you love, an indicator combo — and sketch how you'd build it in the Strategy Studio from blocks (for example, ORB plus a session filter). No code, and use a preset as a running start if you want.",
      "Write what the backtest must show you before anything else happens: the trades it would have taken, the win rate, and the drawdown over historical prices.",
      "Write the Shadow record you would demand: trade count, win rate, average R, and week-by-week consistency — on live prices with virtual money.",
      "End the plan with the two exits from the lesson: deploy the proven strategy live on your own broker account, or list it in the Brain Marketplace with the 'Proven in shadow' label. Planning only in this drill — no live deployment.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "What is the loop, in order?",
        choices: [
          "Build it → Backtest it → Prove it in Shadow → Trade it or sell it",
          "Trade it live → Hope → Backtest if it fails",
          "Sell it → Build it → Skip testing",
          "Backtest → Buy a course → Trade",
        ],
        answer: 0,
        why: "The lesson's one-liner: Build it, Backtest it, Prove it in Shadow, then Trade it or sell it.",
      },
      {
        q: "How does the lesson describe a backtest?",
        choices: [
          "A promise of future results",
          "A filter, not a promise — it earns the strategy a live-price test, nothing more",
          "Proof the strategy will profit",
          "A formality you can skip",
        ],
        answer: 1,
        why: "The lesson says a backtest is a filter, not a promise: it earns the strategy a live-price (Shadow) test, nothing more.",
      },
      {
        q: "What is Shadow mode?",
        choices: [
          "Trading with real money at night",
          "The strategy deploys virtually — live prices, virtual money, building a real record of its decisions with no broker orders",
          "A demo with fake prices from last year",
          "Watching other traders only",
        ],
        answer: 1,
        why: "The lesson says Shadow mode trades live prices with virtual money and builds a real record — no broker orders, no real money.",
      },
    ],
  },
  "explain-studio-shadow-30": {
    actionTitle: "Say It, Then Correct the Record",
    actionSteps: [
      "Deliver the 30-second Studio pitch out loud using the lesson's structure: build it yourself from serious blocks with no code, backtest it on history, then deploy it to Shadow mode.",
      "Now write the honest answer to 'So the Shadow numbers — is that real money people made?' in the lesson's own framing: no — Shadow is virtual money trading live prices; it is a real record of the strategy's decisions, and you will never call it earnings.",
      "Walk the worked example once: a New York opening range idea built with the ORB block and a session filter, backtested over a few months, then left to run in Shadow for a few weeks.",
      "Finish with the judgment call from the tips: if a prospect only wants signals, that is fine — the Studio pitch is for builders. Don't force it.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "How must Shadow results always be described?",
        choices: [
          "As earnings the strategy has already made",
          "As virtual money trading live prices — a real record of the strategy's decisions, never as earnings",
          "As guaranteed future live performance",
          "As demo results that don't count for anything",
        ],
        answer: 1,
        why: "The lesson's honesty close: Shadow is virtual money on live prices — proof of how the strategy behaves, never called earnings.",
      },
      {
        q: "In the worked example, the prospect's New York opening range idea is built with what?",
        choices: [
          "The ORB block and a session filter",
          "Hand-written code",
          "A copied signal subscription",
          "The AI building it for them",
        ],
        answer: 0,
        why: "The lesson walks it through: build the New York opening range idea in the Studio with the ORB block and a session filter, backtest it, then let Shadow produce the record.",
      },
      {
        q: "Who is the Studio pitch for?",
        choices: [
          "Everyone, whether they want it or not",
          "Builders — traders with their own idea to test; if a prospect only wants signals, don't force the Studio pitch",
          "Only professional coders",
          "Only prop firms",
        ],
        answer: 1,
        why: "The tip says the Studio pitch is for builders — if a prospect only wants signals, that is fine; do not force it.",
      },
    ],
  },
  "studio-shadow-objections": {
    actionTitle: "Build Your Three Objection Cards",
    actionSteps: [
      "Card one — 'Why not just trade it live and see?' Write the lesson's answer: live money is the most expensive backtest there is; Shadow gives the same live prices and record-keeping with virtual money.",
      "Card two — 'Can I actually sell a strategy I built?' Write the bar from memory, then check it: 30+ trades, average at least +0.2R, win rate at least 40%, no losing week in the last two — then it can be listed in the Brain Marketplace with the 'Proven in shadow' label at a price the seller sets.",
      "Card three — 'Is this the AI building strategies for me?' Write the correction: no — the Studio builder is the trader's own hands on the blocks; VEDD's AI elsewhere in the app is a separate thing.",
      "Read all three cards out loud once. Your frame, from the lesson: you are selling a workshop and a proving ground, not a result.",
    ],
    actionMinutes: 12,
    quiz: [
      {
        q: "How must Shadow mode results always be described to a prospect?",
        choices: [
          "As earnings the strategy has already made",
          "As virtual (paper) trades on live prices — a real record of the strategy's decisions, not live earnings",
          "As a preview of guaranteed live performance",
          "As demo results that do not count for anything",
        ],
        answer: 1,
        why: "The lesson's compliant frame: Shadow results are virtual trades on live prices — a real record of decisions, never live earnings.",
      },
      {
        q: "What record must a strategy build before it can be listed in the Brain Marketplace as 'Proven in shadow'?",
        choices: [
          "10 trades and one good week",
          "30+ trades, average at least +0.2R, win rate at least 40%, and no losing week in the last two",
          "A single viral post about it",
          "Nothing — anything can be listed",
        ],
        answer: 1,
        why: "The lesson gives the bar: 30+ trades, average at least +0.2R, win rate at least 40%, no losing week in the last two.",
      },
      {
        q: "Who builds the strategy in the Strategy Studio?",
        choices: [
          "The AI builds it for you",
          "The trader's own hands on the blocks — the Studio pitch is about the trader's own idea and their own proof",
          "VEDD support builds it on request",
          "The marketplace seller you bought it from",
        ],
        answer: 1,
        why: "The lesson says do not pitch it as AI-built: the Strategy Studio builder is the trader's own hands on the blocks.",
      },
    ],
  },
};
