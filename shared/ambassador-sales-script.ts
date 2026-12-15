/* Ambassador sales script content — shared by the page and the
   G-voice narration endpoint so what you hear is exactly what you
   read (Dec 13, 2026). Academy counts come from ./academy-proof. */
import { ACADEMY_PROOF_LINE, COURSE14_PROOF_LINE } from './academy-proof';

export const hooks = [
  {
    label: 'Cold Call',
    text: `"Aye [Name], real talk — I'm reaching out 'cause I been putting people on to something that's been lowkey changing the game for traders. It's called VEDD AI and no cap, this thing does the whole chart analysis for you, drops the entry, the stop loss, the take profit — all of it — in like 30 seconds. Most people out here fumbling the bag 'cause they don't have the right tools. I think this could hit different for you. You got 5 minutes right now or nah?"`,
  },
  {
    label: 'Warm Lead / DM',
    text: `"Aye [Name] what's good! I saw you're into trading — bro/sis I had to put you on to VEDD AI. This thing is different, fr. AI does the chart breakdowns, runs live signals, builds EAs for your MT5, got a whole Solana scanner — it's giving full trading desk energy for one low monthly. No cap it's been a W for me and I think you'd vibe with it heavy. Let me show you real quick, you free for 10?"`,
  },
  {
    label: 'Referral',
    text: `"Hey [Name], [Referrer's Name] put me onto you — said you're the one I need to talk to! They been locked in with VEDD AI and told me you'd be the perfect fit. It's an AI trading platform — chart analysis, live signals, EA generator, Solana scanner, the whole bag. On God it's built for people who move serious in these markets. I don't wanna waste your time but I know once you see it you'll understand why [Referrer's Name] sent me. When can we connect for a quick 10?"`,
  },
  {
    label: 'Social Media / IG/TikTok DM',
    text: `"Hey [Name] 👋 I see you're out here in the trading space — I had to slide in your DMs because I feel like you're sleepin on something. It's called VEDD AI and it's lowkey the plug for traders rn. AI chart analysis, live trade signals, EA builder for MT5, Solana token scanner — all in one. Not gonna cap you, it's been bussin for me and I think you'd eat with this. Wanna see how it works? I can break it down no pressure 🔥"`,
  },
  {
    label: 'Community / In-Person',
    text: `"Aye real quick — you trade? I gotta put you on to something. There's this AI platform called VEDD, and bro it's not like them other things out here. This one actually analyzes your charts, drops full trade setups, runs a live engine 24/7, and builds EAs for MetaTrader. I been using it and it's been moving different. They got a free plan too so there's no risk. Let me send you the link and you can see for yourself — secure the bag, you feel me?"`,
  },
];

export const discoveryQuestions = [
  {
    q: 'Aye so what you trading out here — you in forex, crypto, stocks, or you doing a lil bit of everything?',
    tip: 'Listen for: what they trade, how deep they are, what tools or apps they\'re already using. This tells you which VEDD features to push hardest.',
  },
  {
    q: 'Real talk — how long you been at it and would you say you\'ve been eating good off it or is it still a struggle?',
    tip: 'This is where the bag pain comes out. If they\'re losing or inconsistent, that\'s your whole pitch right there. Let them vent — don\'t interrupt.',
  },
  {
    q: 'So how you moving right now — you doing your own analysis, following somebody\'s signals, or are you just out here winging it?',
    tip: 'If they\'re in a Telegram signal group or paying for another tool, VEDD replaces it at the same or lower cost with way more firepower. That\'s your angle.',
  },
  {
    q: 'What\'s the one thing in your trading right now that\'s holding you back from really securing the bag?',
    tip: 'The golden question — just be quiet and let them talk. Whatever they say becomes your entire VEDD pitch. Use their exact words back at them.',
  },
  {
    q: 'If you could fix one thing about how you trade in the next 30 days and level up for real — what would that look like for you?',
    tip: 'This gets them thinking about their future W. Connect that W directly to the VEDD feature that delivers it. Make it feel like it was made for their situation.',
  },
  {
    q: 'You ever heard of VEDD before or is this the first time you\'re seeing it?',
    tip: 'If they\'ve heard of it: "What\'s your impression so far?" If not: "Perfect — let me show you something different." Adjust your energy based on their familiarity.',
  },
];

export const painSolutions = [
  {
    pain: 'Taking L\'s / no consistent system',
    solution: '"Real talk — that\'s exactly what VEDD fixes. Most people out here are guessing. VEDD uses GPT-4o to analyze your chart in seconds and gives you the full breakdown — signal direction, entry point, stop loss, take profit, confidence score. No cap. No more vibing on bad setups and watching your bag shrink. Every trade you take is backed by AI, not feelings."',
  },
  {
    pain: 'Spending too much time on analysis / staring at charts',
    solution: '"Bro you don\'t have to be glued to your screen no more. Upload any chart — or connect your MT5 — and VEDD\'s engine hits 12+ indicators simultaneously: RSI, MACD, Bollinger Bands, VWAP, volume, all of it — under 30 seconds and you get the full read. You could be doing other things and still be locked in. That\'s moving different."',
  },
  {
    pain: 'Trading emotional / getting FOMO / no discipline',
    solution: '"That\'s the real bag killer right there — emotions. VEDD\'s Live Trading Engine runs 24/7 completely autonomous. It takes the trades, manages the positions, no hesitation, no FOMO, no panic selling. The AI doesn\'t have feelings. It just executes. That\'s the difference between retail traders and people who are actually eating off this."',
  },
  {
    pain: 'Paying for too many separate tools / overspending',
    solution: '"You\'re out here subsidizing 5 different subscriptions when VEDD does all of it in one spot. TradingView, signal Telegram, EA builder, copy trade service, news sentiment tool — that\'s $200-300/month easy. VEDD starts at $49.95. Same features, one platform. That\'s not just a W — that\'s just facts."',
  },
  {
    pain: 'No coding knowledge / can\'t build EAs',
    solution: '"You don\'t need to know how to code, period. VEDD\'s EA Generator has 18 built-in strategies — scalping, breakout, momentum, sniper. One click and it builds the full Expert Advisor for MT4 or MT5. Download it, drag it in, it runs. The coding barrier was the only thing keeping most people out. VEDD just unlocked the door."',
  },
  {
    pain: 'In a signal group that\'s not hitting / bad signals',
    solution: '"On God — those Telegram signal groups are one person\'s opinion. Some random dude thinking he knows what the market\'s doing. VEDD runs 12+ indicators PLUS GPT-4o AI analysis PLUS live news sentiment all at the same time. It\'s not a comparison. Level up and stop paying for someone\'s guesses."',
  },
  {
    pain: 'Got my own strategy idea but can\'t code it / scared to test it with real money',
    solution: '"That\'s literally what the Strategy Studio was built for. You build your idea yourself — volume profile, ICT, ORB, VWAP, session filters, breakeven rules — no code at all. Backtest it on history in minutes. Then run it in Shadow mode: live prices, virtual money, and it builds a real record of every decision. You find out if your idea is real BEFORE your money does. And if it proves out in Shadow, you can even list it in the Brain Marketplace and let other traders subscribe to it. Your idea stops being a theory and becomes a product."',
  },
  {
    pain: 'Want to get into crypto / Solana but don\'t know where to start',
    solution: '"VEDD has a whole Solana token scanner that AI scans trending tokens, scores them on sentiment, tokenomics, whale activity — and you can paper trade first before putting real money in. It\'s literally built for people who want to move smart in crypto without getting rugged. No cap."',
  },
];

export const demoPoints = [
  { step: '1. Chart Analysis — The Main Plug', detail: '"Aight watch this — take any chart you\'re looking at right now, upload it or type in the pair, and VEDD\'s AI gives you the full breakdown in like 30 seconds. Trend direction, entry zone, stop loss, take profit, confidence score — everything. This is what a professional analyst would charge you for, and the AI does it instantly. That\'s the whole bag right there."' },
  { step: '2. Multi-Timeframe Analysis — See the Full Picture', detail: '"This is the one that hits different. You run your pair across 5 timeframes at once — 1H, 4H, Daily, Weekly, whatever — and VEDD shows you where all of them agree. When the daily, the 4-hour, and the 1-hour are all saying the same thing? That\'s a high-confluence setup. That\'s how the smart money moves. Retail traders don\'t have access to this — you do."' },
  { step: '3. Live Trading Engine — Set It and Secure the Bag', detail: '"The Live Engine is on another level, fr. It monitors 20+ pairs 24/7 — while you sleep, while you\'re at work, while you\'re living your life. It computes indicators, pulls live news sentiment, and executes trades automatically via TradeLocker. Also syncs signals straight to your MT5 via a free EA. You don\'t have to be locked to a screen. The AI stays on go for you."' },
  { step: '4. EA Generator — No Code, No Cap', detail: '"This one is slept on. VEDD has 18 built-in trading strategies — scalping, breakout, momentum, sniper mode. You pick the one that fits your style, click generate, and it builds a full Expert Advisor for MT4 or MT5. Download it, drop it in MetaTrader, and it runs. No coding, no technical knowledge needed. Most people pay hundreds for custom EAs — VEDD does it with one click."' },
  { step: '5. Solana Scanner — Crypto Bag Alert', detail: '"For my crypto people — VEDD has an AI scanner that goes through trending Solana tokens and scores them. Sentiment, tokenomics, whale activity, on-chain data — all analyzed. You can paper trade first before putting any real money in. It\'s built so you can move smart in crypto without getting caught in a rug pull. IYKYK."' },
  { step: '6. Workforce Academy — Level Up Your Knowledge', detail: '"VEDD isn\'t just a tool — it\'s a whole education ecosystem. The Workforce Academy has 14 full courses and 100 lessons: AI trading, Web3, financial literacy, credit building, entrepreneurship — including Course 14, AI for Business Owners. You complete courses, earn certificates that stack for grant eligibility, and level up your knowledge while you level up your bag. It\'s built for communities that been slept on."' },
  { step: '7. VEDD Token Rewards — Earn While You Learn', detail: '"Every analysis you run, every EA you build, every trade that executes — you\'re earning VEDD tokens. Those tokens are redeemable for subscription credits, exclusive features, and governance votes in the ecosystem. You\'re not just using a platform — you\'re building equity in it. That\'s the difference."' },
  { step: '8. Strategy Studio & Shadow Mode — Build Your Own, Test It First', detail: '"Now this one is for the traders who got their OWN ideas. The Strategy Studio lets you build your own strategy — volume profile, ICT, opening range breakout, VWAP, Ichimoku, Supertrend, the serious blocks — no code, and there\'s 13 presets to start from. You backtest it on history first. Then you deploy it to Shadow mode: it trades live prices with VIRTUAL money and builds a real record — no real dollars at risk while you find out if your idea actually holds up. If the record proves out, you deploy it live on your own broker account — or you list it in the Brain Marketplace with the \'Proven in shadow\' label and charge a one-time price or a monthly subscription, and other traders deploy it the same way. Build it, backtest it, prove it in Shadow, then trade it or sell it. And I\'ma keep it real — Shadow is virtual money, so nobody\'s calling that earnings. It\'s proof of how the strategy behaves, and that proof is the whole point."' },
];

export const pricingScripts = [
  {
    plan: 'Free Plan — The Starter W',
    price: '$0 — No credit card',
    script: `"First off — there's a free plan. Zero dollars. No credit card. You can get in right now and see everything with your own eyes. Chart analysis, EA generator, the full platform. Most people who start on the free plan upgrade within the first week 'cause once you see what it does, it's lowkey hard to go back. Start there. I'll send you the link right now."`,
  },
  {
    plan: 'Starter — $49.95/mo',
    price: '$49.95/mo',
    script: `"The Starter plan is $49.95 a month — and real talk, you probably spending more than that right now on tools that ain't moving the needle. Most people in Telegram signal groups are paying $50 just for someone's opinion. VEDD gives you AI chart analysis, the EA generator, live signals, multi-timeframe analysis, AND the Solana scanner for the same price. That's not 5 tools — that's one. Do the math on that."`,
  },
  {
    plan: 'Premium — $149.99/mo',
    price: '$149.99/mo',
    script: `"Premium is where it gets real — $149.99 a month. You get the full Live Trading Engine running 24/7, priority AI models, unlimited analyses, everything unlocked. Break it down: that's less than $5 a day for a full AI trading system working for you around the clock while you're sleep, at work, living your life. If you're trying to make trading a real income stream — not a hobby — this is the move. And lowkey it pays for itself fast."`,
  },
  {
    plan: 'Yearly — $999.99',
    price: '$999.99 — Best value',
    script: `"The yearly deal is $999.99 — one time, and you're locked in. No monthly fees ever again. Compare that to $149.99 times 12 — that's $1,800 a year on monthly. You're saving $800, basically getting 5 months free. If you're serious about this and you're not just kicking tires, the yearly is the bag move. Most people who are committed to their trading grab this one. Real ones know."`,
  },
];

export const objections = [
  {
    objection: "It's too expensive / I'm on a budget.",
    response: `"Facts, I hear you — and I respect that. But real talk, what are you paying right now? Signal groups, charting tools, EAs, all that? Most traders out here are dropping $150–$300 a month spread across different stuff that still ain't consistent. VEDD puts all of that in one spot starting at $49.95. And there's a free plan with zero credit card — so there's literally no risk to getting in and seeing it with your own eyes first. Stop fumbling the bag on separate tools."`,
  },
  {
    objection: "I need to think about it / let me think on it.",
    response: `"That's valid — and I'm not here to pressure you. But can I ask real quick: what specifically do you need to think through? Is it the price, whether it fits your style, something else? I just want to make sure I give you the right info so you're not going back and forth on something that has a free trial. Most people who say 'let me think' are really just one question away from understanding it. What's the thing that's making you hesitate?"`,
  },
  {
    objection: "I already got signals / I got a broker.",
    response: `"On God — VEDD doesn't replace your broker, it works with it. It connects straight to MT5 and can push signals directly to your account. And your signal group? Lowkey respect the hustle, but that's one person's read on the market. VEDD runs 12+ indicators simultaneously PLUS GPT-4o AI analysis PLUS live news sentiment all at the same time and cross-references all of it. That's not the same thing. That's not even close to the same thing."`,
  },
  {
    objection: "I'm new to trading / I don't know enough yet.",
    response: `"Bro/sis that's literally the best time to get on VEDD — no cap. The AI does the heavy lifting for you. It tells you the direction, the entry, the stop loss, the take profit, AND explains the reasoning behind it in plain language. VEDD even has a whole Workforce Academy built in — 14 courses, 100 lessons on trading, AI, financial literacy, crypto, and running a business with AI. You're not just getting a tool, you're getting an education. Start where you are and let VEDD level you up."`,
  },
  {
    objection: "I've been burned by trading platforms before.",
    response: `"I respect that 100% — there's a lot of garbage out here, and I get why you're skeptical. VEDD moves different though. It's not promising you a guaranteed bag or some crazy return — it's a tool. Like having a professional analyst on call who explains their thinking every single time. And there's a free plan so you can test the whole thing before spending a dime. Give it a real test run. If it ain't for you after that, we cool. But don't let something that wasn't right before stop you from seeing something that actually is."`,
  },
  {
    objection: "I don't have time to learn a new platform.",
    response: `"Nah that's what I'm saying — VEDD is built so you DON'T have to spend time. You upload a chart, you get the analysis in 30 seconds. Or you connect your MT5 and the Live Engine just runs on its own 24/7. You don't have to be locked to a screen. If anything, VEDD gives you TIME BACK that you'd be spending staring at candles. That's the whole point — the AI does the work, you live your life."`,
  },
  {
    objection: "Can I actually make real money with this?",
    response: `"Real talk — VEDD is a tool, not a magic button. What I can tell you is it gives you better information, faster, than what most retail traders have access to. Hedge funds and institutions have been running AI and algorithmic trading tools for years while regular people been out here guessing. VEDD puts those same capabilities in your hands for under $50 a month. The results depend on how you use it — but the edge is real. A lot of people use it to refine their entries and exits and that alone changes the game."`,
  },
  {
    objection: "What if it doesn't work for me?",
    response: `"That's why the free plan exists — literally zero risk. Get in, run a few chart analyses on pairs you're already watching, see how the signals line up with what happens in the market. You don't have to spend anything to know if it works for you. Most people who actually try it find it hits immediately. But if after a real test it genuinely ain't for you, no pressure. Just don't count it out before you try it — that's leaving a W on the table."`,
  },
  {
    objection: "I'm not technical / I'm not a tech person.",
    response: `"You don't have to be — on God. The whole interface is built for people who are NOT technical. You type in a pair, or upload a chart screenshot, and the AI handles everything else. There's no code to write, no settings to configure, nothing complicated to set up. If you can use Instagram or TikTok, you can use VEDD. It's literally built to be that simple."`,
  },
  {
    objection: "I'll check the website later.",
    response: `"For sure — I'll send you the link right now so you got it. But while I got you, can I show you one thing real quick? Takes 60 seconds and I think once you see the AI analyze a chart it'll all make sense when you visit the site. Most people who see it go from 'I'll check it later' to 'aight how do I get started' in under a minute. You got 60 seconds?"`,
  },
  {
    objection: "I want to trade my own strategy, not follow somebody else's signals.",
    response: `"Say less — that's exactly who the Strategy Studio is for. You build YOUR strategy in the builder: volume profile, ICT, ORB, VWAP, higher-timeframe and session filters, breakeven rules — your rules, no code. Backtest it on history, then deploy it to Shadow mode so it trades live prices with virtual money and builds a real record. When the record proves your idea works, you deploy it live on your own broker account. And here's the part nobody else is doing: a strategy with a proven shadow record can be listed in the Brain Marketplace — labeled 'Proven in shadow' — at a one-time price or a monthly subscription YOU set. You're not following anybody. You're building something other traders pay to deploy."`,
  },
  {
    objection: "I don't trust AI for trading.",
    response: `"That's a fair perspective — and the truth is VEDD isn't asking you to hand over control. The AI gives you the analysis and the recommendation, but YOU make the final call. Think of it like having a really smart analyst explain exactly what they see on the chart and why — then you decide. It's AI-assisted trading, not AI-controlled. The smart money has been using algorithmic tools for years. VEDD just makes that same firepower available to everyone."`,
  },
];

export const closingScripts = [
  {
    title: 'Assumptive Close — You Already Know',
    text: `"Aight, it sounds like you're ready to lock in — let me send you the link right now and you'll be set up in under 5 minutes. Start on the free plan if you want zero risk, or go straight to Starter if you're serious. Either way I got you — I'll drop my number too so you can hit me directly once you're in if you have any questions. Let's get you in there."`,
  },
  {
    title: 'Urgency Close — Don\'t Sleep On It',
    text: `"Real talk — the pricing VEDD is at right now is not gonna stay here forever. This platform is scaling, they're adding features, and rates are going up. People who get in now are locking in the current price. If this is something you\'re gonna do eventually — and I think you know it is — doing it now is just the smarter move. Don't fumble the bag on timing."`,
  },
  {
    title: 'Summary Close — Here\'s the Full Bag',
    text: `"Aight let me break it down one more time — AI chart analysis, live trading engine running 24/7, EA generator with 18 strategies, Solana scanner, multi-timeframe analysis, Workforce Academy with 14 courses and 100 lessons, VEDD token rewards — all of that for $49.95/month or free to start. You told me [their specific pain point] is the thing holding you back. VEDD directly solves that. So the real question is — are you gonna keep dealing with that, or are you ready to level up today?"`,
  },
  {
    title: 'Soft Close — No Pressure, Just Facts',
    text: `"Aye I'm not here to pressure you — I genuinely think this could be a W for you based on everything you told me. Here's what I'd say: start on the free plan, spend a week with it, run some analyses on charts you're already watching. See how it moves. If it's for you, upgrade. If not, no hard feelings. There's zero risk to that. Can I just send you the link right now and get you in the door?"`,
  },
  {
    title: 'Community Close — Built for Us',
    text: `"I\'ma keep it a buck with you — VEDD was built for communities that have been slept on by traditional finance. People who don't have a hedge fund behind them. People trying to build generational wealth from nothing. The tools that used to be only for the rich? VEDD made them accessible. This is the plug. Are you gonna be one of the ones who got on early, or are you gonna watch from the sideline?"`,
  },
];

export const followUps = [
  {
    title: 'Text / WhatsApp — Same Day (After Call)',
    text: `Aye [Name]! Good linking with you today fr 🤝 Here's the VEDD link I was telling you about: [YOUR REFERRAL LINK]

Start on the free plan — no credit card needed. Just upload any chart you're looking at and see what the AI drops. It's giving full analyst energy lol

Hit me whenever if you got questions — I got you 🚀`,
  },
  {
    title: 'IG/TikTok DM — After Initial Conversation',
    text: `Aye [Name] 👋 real good connecting! Here's that VEDD link — [YOUR REFERRAL LINK]

Jump on the free plan and run one chart analysis. You'll see exactly what I was talking about no cap 🔥

Lmk what you think when you try it — I'm right here if anything doesn't make sense 💪`,
  },
  {
    title: 'WhatsApp / Text — 3 Day Follow-Up',
    text: `Hey [Name] 👋 just checking in — did you get a chance to pull up VEDD yet? Even just running one chart analysis is enough to see what it's really doing.

If you haven't jumped in yet no worries — I can walk you through it on a quick screen share anytime, literally 10 minutes. Just lmk 📲

Don't sleep on it tho — you already know what it is 😎`,
  },
  {
    title: 'Email Follow-Up — Professional + Street',
    text: `Subject: VEDD AI — Let's Get Your Access Set Up 🔥

Hey [Name],

Just following up after our conversation — hope you've been able to check out VEDD!

Here's where to start when you're ready:
1. Run a chart analysis on any pair you're currently watching
2. Try the Multi-Timeframe Analysis on your go-to pair
3. Generate an EA — takes 1 click and you'll see what I mean

Your link: [YOUR REFERRAL LINK]

Real talk — most people who actually get in say the chart analysis alone was worth it in the first session.

If you want to jump on a quick call or screen share, just reply and we'll set it up. I got time for you.

Let's secure the bag 💪

[Your Name]
VEDD Ambassador`,
  },
  {
    title: 'Re-engagement — 1 Week Later (They Went Quiet)',
    text: `Hey [Name] — no pressure at all, just wanted to swing back around 👋

VEDD just dropped [mention a new feature or update] and I thought about you when I saw it because you mentioned [their specific pain point].

If the timing wasn't right before, it might be the move now. And if you got questions that were holding you back, I'm here — real talk no sales pressure.

[YOUR REFERRAL LINK] — still got the free plan if you wanna just see it 🎯`,
  },
  {
    title: 'Community Group Message (Facebook/Discord/Group Chat)',
    text: `Aye fam 👋 — I keep getting asked about the AI trading platform I've been using so let me just put y'all on.

It's called VEDD AI and it's lowkey different from everything else out here. AI chart analysis, live trade signals, EA builder for MT5, Solana scanner, financial literacy courses — all in one spot. They got a free plan so you can try it with zero risk.

Not here to spam — just putting the plug on the table for whoever's ready to level up their trading game 🔥

My link: [YOUR REFERRAL LINK]

Drop a 🙋‍♂️ if you want me to walk you through it`,
  },
];

export interface SalesScriptSection { id: string; title: string; text: string }

const join = (parts: string[]) => parts.filter(Boolean).join('\n\n');

/** One narration section per script step + the full script. */
export const SALES_SCRIPT_SECTIONS: SalesScriptSection[] = [
  { id: 'opening', title: 'Opening Hook', text: join(hooks.map((h) => `${h.label}. ${h.text}`)) },
  { id: 'discovery', title: 'Discovery', text: join(discoveryQuestions.map((d) => `${d.q} ${d.tip}`)) },
  { id: 'pain-solution', title: 'Pain to Solution', text: join(painSolutions.map((p) => `${p.pain}. ${p.solution}`)) },
  { id: 'demo', title: 'Platform Demo', text: join(demoPoints.map((d) => `${d.step}. ${d.detail}`)) },
  { id: 'pricing', title: 'Pricing', text: join(pricingScripts.map((p) => `${p.plan}. ${p.script}`)) },
  { id: 'objections', title: 'Objections', text: join(objections.map((o) => `${o.objection} ${o.response}`)) },
  { id: 'closing', title: 'Closing', text: join(closingScripts.map((c) => `${c.title}. ${c.text}`)) },
  { id: 'follow-up', title: 'Follow-Up', text: join(followUps.map((f) => `${f.title}. ${f.text}`)) },
];
SALES_SCRIPT_SECTIONS.push({
  id: 'full', title: 'Full Sales Script',
  text: join(SALES_SCRIPT_SECTIONS.map((s) => `${s.title}. ${s.text}`)),
});

export function salesScriptSection(id: string): SalesScriptSection | null {
  return SALES_SCRIPT_SECTIONS.find((s) => s.id === id) ?? null;
}

/* ── Feature Finder (Dec 13, 2026, Chris) ─────────────────────────
   Full VEDD features, section-based on finding what the user is
   most interested in and scaling them in that feature:
   discovery question → pain → feature proof (real, no profit
   promises) → scale ladder Free → Starter → Premium/ambassador →
   close + objection handle. */
export interface SalesFeatureSection {
  id: string; title: string;
  discovery: string; pain: string; proof: string;
  ladder: string; close: string; objection: string;
}

export const SALES_FEATURE_SECTIONS: SalesFeatureSection[] = [
  {
    id: 'feature-engines', title: 'AI Trading Engines — FX, Kalshi, Crypto, Sol',
    discovery: '"Real talk, which market got your attention right now — forex, Kalshi, crypto, or Solana? And are you trading live money or still watching from the sideline?"',
    pain: '"Most people jump straight to live money and pay tuition to the market. That\'s backwards."',
    proof: '"VEDD runs engines for FX, Kalshi, crypto, and Sol — and every one starts paper or shadow first. Live prices, virtual money, real record. You watch how it actually behaves before a real dollar is on the line. No profit promises — proof first, that\'s the whole design."',
    ladder: '"Scale path: Free — watch the engines work on paper and learn the screens. Starter at $49.95 — deeper analysis and more engine access as you build your record. Premium at $149.99 — the full engine suite and priority models once your paper record says you\'re ready. You scale when the record says so, not when hype says so."',
    close: '"Start free, pick your market, and let the paper record talk. Which one we turning on first — FX, Kalshi, crypto, or Sol?"',
    objection: '"If they say \'paper ain\'t real\': paper at live prices with a graded record is how professionals test. The only thing fake about it is the money — and that\'s exactly the part you want fake while you learn."',
  },
  {
    id: 'feature-brain', title: 'The Brain — Self-Teaching, Win-Mind, Road to Profits',
    discovery: '"You ever wish your system actually learned from every trade instead of making the same mistake on repeat?"',
    pain: '"Most tools forget yesterday. Same bad entries, same blown weeks, no lesson kept."',
    proof: '"VEDD\'s brain grades every setup it sees — Win-Mind scoring on regime, confluence, and expectancy — learns which setups earn and which ones to avoid, and the Brain Monitor shows your road to real profits: percent to live, timeframe at its real pace, and the last things needed before live money. A strategy only goes live after it masters on its real record and YOU tap. Then it can even be listed in the Brain Marketplace. No guarantees — a record you can read."',
    ladder: '"Free — watch the brain grade setups and read the monitor. Starter — deeper brain access as your strategies build records. Premium — full brain suite, and when a strategy masters, your live tap and Marketplace listing path. Ambassador — teach others to read their road to profits and earn on your team."',
    close: '"Get in free and look at the Brain Monitor with your own eyes. When you see the percent-to-live bar, you\'ll get it."',
    objection: '"If they say \'AI trading sounds like a scam\': that\'s why ours shows its homework — graded setups, shadow record, mastery bar, your tap before live. Judge the record, not the pitch."',
  },
  {
    id: 'feature-chart-ai', title: 'Chart Analysis AI',
    discovery: '"When you look at a chart right now, how long before you actually know your entry, your stop, and your target?"',
    pain: '"Staring at candles guessing is how accounts bleed slow. Feelings in, money out."',
    proof: '"Upload a chart or pick a pair and Chart AI breaks it down in about 30 seconds — trend, entry zone, stop, target, confidence, and the reasoning in plain language. Forex, Kalshi, crypto. It teaches while it analyzes, so your eye gets sharper every time."',
    ladder: '"Free — run analyses and see the breakdown quality yourself. Starter — more analyses and multi-timeframe confluence. Premium — priority models and unlimited analysis for daily traders. Ambassador — demo it live to prospects; it sells itself in 30 seconds."',
    close: '"Pull up a chart you\'re watching right now and let\'s run it free. Thirty seconds, you\'ll see."',
    objection: '"If they say \'I do my own analysis\': perfect — this is your second set of eyes. Run yours, run the AI\'s, compare. Where they agree is where conviction lives."',
  },
  {
    id: 'feature-academy', title: 'Workforce Academy — Lessons + Certification Path',
    discovery: '"Be honest — is it the tools holding you back, or is it that nobody ever actually taught you this game right?"',
    pain: '"YouTube University leaves gaps, and the market charges full price for every gap."',
    proof: `"${ACADEMY_PROOF_LINE} ${COURSE14_PROOF_LINE} Finish courses, stack certificates, build a real record of skills. Education backed by the Word and Supreme Mathematics, in language that sounds like us."`,
    ladder: '"Free — start learning today, earn tokens as you complete lessons. Starter — full academy access with your trading tools in one home. Premium — everything unlocked plus the engines your lessons teach you to run. Ambassador — your students become your team; teach, certify, earn."',
    close: '"Start free with Lesson 1 today. By the weekend you\'ll know more than most people paying for signal groups."',
    objection: '"If they say \'I don\'t have time for courses\': lessons are phone-sized with Listen audio — learn on the drive, on break, wherever. Ten minutes a day compounds."',
  },
  {
    id: 'feature-vault', title: 'Vault Home — Token Earning & Ranks',
    discovery: '"What if showing up every day to learn actually paid you back instead of just costing you time?"',
    pain: '"Most platforms only take — subscription out, nothing back. Motivation dies by week two."',
    proof: '"Vault Home is your home base: daily carousel lesson, devotional, and VEDD tokens you EARN for learning — daily posts, lessons, training modules. Tokens are earned only, never bought, no cash value — they redeem toward free Premium time. Ranks climb Young Gun to OG as your lifetime earning grows. Consistency becomes visible."',
    ladder: '"Free — earn from day one and climb the ranks. Starter — earn faster with full training access. Premium — redeem earned tokens toward free months. Ambassador — your team earning under you builds your rank and your income together."',
    close: '"Get in free, do today\'s carousel, earn your first tokens. That\'s the habit that builds everything else."',
    objection: '"If they ask \'can I cash tokens out\': straight answer — no. Tokens have no cash value; they redeem for Premium time inside VEDD. Anybody promising cash for clicks is selling you something."',
  },
  {
    id: 'feature-trader-feed', title: 'Trader Feed & Cams Center',
    discovery: '"You learn better watching real people move, or reading theory by yourself?"',
    pain: '"Trading alone in the dark is lonely and slow. You never see how disciplined traders actually operate."',
    proof: '"Trader Feed shows real past records before any mimic button — and mimic runs shadow-only until you arm it, so you learn from proven traders without copying blind. Cams Center is your monitoring wall: engines, accounts, and activity in one view. See everything, guess nothing."',
    ladder: '"Free — watch the feed and learn what a real record looks like. Starter — shadow-mimic proven traders and build your own record. Premium — full monitoring wall across your engines. Ambassador — become the record others watch."',
    close: '"Start free and just watch the feed for a week. You\'ll learn more than a month of guessing."',
    objection: '"If they say \'copy trading burned me\': that\'s exactly why mimic is shadow-first with the record shown up front. Proof before money, every time."',
  },
  {
    id: 'feature-ambassador', title: 'Ambassador Income — 30% Split',
    discovery: '"You already put people on to things for free every day. What if that actually paid you?"',
    pain: '"Your influence is real, but right now everybody eats off it except you."',
    proof: '"Ambassadors earn a 30% profit split on the members they bring in, with training, scripts in G\'s voice, a sales team system, and a leaderboard. You\'re not selling hype — you\'re putting people on to education and tools with paper-first proof. Real product, real split, tracked automatically through your link."',
    ladder: '"Free — get your link and start sharing. Starter — use the platform yourself so your pitch is your own record. Premium — full access makes you the example. Ambassador — scale your team, train your people, and let the 30% compound as they grow."',
    close: '"Grab your free link today and put one person on this week. That\'s how every big team started — one."',
    objection: '"If they say \'I\'m not a salesperson\': you don\'t sell, you share what you use. The script, the training, and the free plan do the heavy lifting."',
  },
  {
    id: 'feature-strategy-builder', title: 'Strategy Builder & Backtest',
    discovery: '"You got your own strategy idea in your head that you\'ve never been able to test properly?"',
    pain: '"Ideas die untested, or worse — tested with live money first. Both cost you."',
    proof: '"Strategy Builder turns your rules into a real strategy, no code — then backtest it on history, run it in shadow at live prices, and let the Brain Monitor grade its road to live. Proven strategies can list in the Brain Marketplace at your price. Your idea becomes a product with a record."',
    ladder: '"Free — build and backtest your first strategy. Starter — shadow-run it and build the record. Premium — mastery path, live tap, Marketplace listing. Ambassador — teach your team to build theirs and earn on the whole tree."',
    close: '"Build your idea free today and backtest it before dinner. Let the numbers argue with you."',
    objection: '"If they say \'backtests lie\': agreed, that\'s why backtest is step one, shadow at live prices is step two, and live money only comes after mastery. Three gates, not one promise."',
  },
];

for (const f of SALES_FEATURE_SECTIONS) {
  SALES_SCRIPT_SECTIONS.splice(SALES_SCRIPT_SECTIONS.length - 1, 0, {
    id: f.id,
    title: f.title,
    text: join([
      `Discovery. ${f.discovery}`, `The pain. ${f.pain}`, `The proof. ${f.proof}`,
      `Scale path. ${f.ladder}`, `The close. ${f.close}`, `Objection handle. ${f.objection}`,
    ]),
  });
}
// Rebuild the full script so it carries the feature sections too.
SALES_SCRIPT_SECTIONS[SALES_SCRIPT_SECTIONS.length - 1].text =
  join(SALES_SCRIPT_SECTIONS.slice(0, -1).map((s) => `${s.title}. ${s.text}`));
