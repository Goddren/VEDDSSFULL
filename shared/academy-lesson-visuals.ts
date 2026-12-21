// ── Academy Lesson Concept Visuals (Dec 13, 2026) ─────────────────────────
// Chris: "visuals to better understand the subject in the lesson" + carousel
// rule — the image must depict/explain the EXACT subject, not decorate.
// Every Workforce Academy lesson (14 courses, 100 lessons) maps to one
// subject-matched concept diagram with lesson-specific labels derived from
// the lesson's own content. Drawn natively (SVG/React) — no AI images, no
// fabricated screens or numbers; chart levels are labeled example-only.

import { detectSubjectImage } from "./subject-images";

export type LessonVisualType =
  | "flow" | "cycle" | "contrast" | "scale" | "funnel" | "timeline"
  | "anatomy" | "gauge" | "dials" | "guardrail" | "chart" | "split"
  | "layers" | "network";

export interface LessonVisualItem { label: string; note: string; value?: string }
export interface LessonVisual {
  type: LessonVisualType;
  heading: string;   // what the picture teaches, in plain words
  caption: string;   // street-language "what to see"
  items: LessonVisualItem[];
  center?: string;   // cycle/network hub label
  /** Real subject picture (shared/subject-images.ts) — actual
   *  candlestick pattern / chart pattern / indicator drawing.
   *  When set, renderers draw THIS picture, not a generic diagram. */
  imageId?: string;
}

const v = (
  type: LessonVisualType, heading: string, caption: string,
  items: [string, string, string?][], center?: string,
): LessonVisual => ({
  type, heading, caption, center,
  // Exact subject picture derived from the heading (doji → real doji,
  // RSI → real RSI panel). Was never set — 0/219 lessons (Dec 20 trace).
  imageId: detectSubjectImage(heading)?.id,
  items: items.map(([label, note, value]) => ({ label, note, value })),
});

/** Key: `${courseId}:${lessonNumber}` — all 99 Academy lessons. */
export const ACADEMY_LESSON_VISUALS: Record<string, LessonVisual> = {
  // ── Course 1: AI Literacy 101 ──
  "1:1": v("contrast", "Rules written vs. rules learned", "Old software follows a rulebook somebody typed. AI studies examples until it spots the pattern itself — that's the whole difference.", [["Traditional software", "IF this, THEN that — every rule hand-written"], ["AI", "Learns the rules from thousands of examples"]]),
  "1:2": v("flow", "How a model learns", "Feed it examples, it guesses, you grade the guess, it adjusts. Run that loop a million times and the guesses get sharp.", [["Examples in", "Labeled data goes in"], ["Model guesses", "Neural net makes a prediction"], ["Graded", "Wrong answers get measured"], ["Adjusts", "Weights shift, next guess improves"]]),
  "1:3": v("scale", "Biased data, biased decisions", "The scale only balances what you put on it. Feed it lopsided history and it will hand back lopsided answers — fast.", [["Skewed training data", "Past discrimination baked in"], ["AI decision", "Same bias, automated at scale"]]),
  "1:4": v("guardrail", "Privacy, consent, transparency", "Three rails keep AI honest: your data stays yours, you say yes first, and the system shows its work.", [["CALM YOU", "sets the rules first"], ["YOUR RAILS", "privacy · consent · transparency"], ["THE DROP", "data misuse, secret decisions"]]),
  "1:5": v("funnel", "AI tools for your money", "Plenty of tools shout at you. Filter by the job — budget, credit, investing — and keep only what serves your plan.", [["Every AI money app", "The whole noisy shelf"], ["Filtered by your goal", "Budget / credit / invest"], ["Your short stack", "Tools you actually open"]]),
  "1:6": v("timeline", "Jobs change in stages", "Work doesn't vanish overnight — tasks automate first, roles shift next, new roles grow last. Prepare for the stage you're in.", [["Tasks automate", "Repetitive pieces go first"], ["Roles shift", "Humans supervise + decide"], ["New roles grow", "AI-adjacent work expands"]]),
  "1:7": v("flow", "AI in a community program", "Intake, outreach, grants, reports — AI drafts the paperwork so staff can do the people work.", [["Intake", "Forms sorted + summarized"], ["Outreach", "Messages drafted in your voice"], ["Grants + reports", "First drafts in minutes"], ["Humans review", "Nothing sends unchecked"]]),
  "1:8": v("cycle", "Teaching AI literacy", "Teach it, watch where people get stuck, fix the lesson, teach again. Every loop makes the next class stronger.", [["Teach", "Plain words, real examples"], ["Observe", "Where do eyes glaze?"], ["Adjust", "Swap examples, slow down"], ["Teach again", "Stronger every round"]], "YOUR CLASS"),

  // ── Course 2: Digital Skills Foundations ──
  "2:1": v("layers", "Layers of account protection", "One password is one lock. Stack unique passwords, 2FA, and a manager — a thief has to beat every layer, not just one.", [["Password manager", "Unique 16+ chars everywhere"], ["Two-factor (2FA)", "Second lock on money + email"], ["You", "The account worth protecting"]]),
  "2:2": v("anatomy", "Anatomy of a productive setup", "Docs, sheets, calendar, files — each tool has one job. Know which drawer holds what and the day runs itself.", [["Docs", "Write + share"], ["Sheets", "Numbers + lists"], ["Calendar", "Time, blocked honestly"], ["Cloud files", "One home, findable"]]),
  "2:3": v("gauge", "Your money apps at a glance", "Budgeting apps are gauges, not drivers. They show speed and fuel — you still steer.", [["Spending", "Where it leaked"], ["Savings", "Fuel building up"], ["Bills due", "What's coming at you"]]),
  "2:4": v("flow", "From raw numbers to a decision", "A spreadsheet turns a pile of numbers into a picture you can act on: clean it, sort it, chart it, decide.", [["Raw data", "Messy rows in"], ["Clean + sort", "Fix blanks, group it"], ["Chart it", "See the pattern"], ["Decide", "Act on what you see"]]),
  "2:5": v("anatomy", "Anatomy of a professional email", "Subject says the job, first line says the point, last line says the next step. Busy people read exactly that much.", [["Subject", "The job in 5 words"], ["First line", "The point, up front"], ["Body", "Only what they need"], ["Next step", "Who does what by when"]]),
  "2:6": v("contrast", "Locked out vs. let in", "Accessibility is the ramp next to the stairs — same building, everybody gets in. Captions, contrast, keyboard paths.", [["No access design", "Stairs only — people shut out"], ["Accessible design", "Ramp + stairs — everybody in"]]),
  "2:7": v("funnel", "The gig funnel", "Platforms take a cut at every stage. Know the funnel and you price your work so what's left is worth it.", [["Client pays", "The full amount"], ["Platform cut", "Fees come off the top"], ["Taxes + costs", "Your share of overhead"], ["You keep", "Price so this works"]]),

  // ── Course 3: Trading Fundamentals ──
  "3:1": v("contrast", "A currency pair is a tug-of-war", "EUR/USD is two economies pulling one rope. Price moves toward whichever side is stronger right now.", [["Base currency", "The one you're buying"], ["Quote currency", "The one you're paying with"]]),
  "3:2": v("anatomy", "Anatomy of a candlestick", "One candle tells the whole fight: where price opened, how high buyers pushed, how low sellers dragged it, where it closed.", [["High", "Buyers' best push"], ["Close", "Who won the period"], ["Open", "Where it started"], ["Low", "Sellers' best drag"]]),
  "3:3": v("chart", "Support floor, resistance ceiling", "Price bounces off the floor buyers defend and stalls at the ceiling sellers defend. Example levels only — not a signal.", [["RESISTANCE", "Ceiling sellers defend"], ["PRICE", "Bouncing between the lines"], ["SUPPORT", "Floor buyers defend"], ["RISK LINE", "Your stop under the floor"]]),
  "3:4": v("guardrail", "The 1% rule is your guardrail", "Risk 1% a trade and ten losses in a row still leaves you in the game. The line you set calm protects you scared.", [["CALM YOU", "sets 1% before entry"], ["1% RULE", "max loss per trade"], ["THE DROP", "blown account, revenge trades"]]),
  "3:5": v("flow", "How institutional money moves price", "Big money can't hide: it grabs liquidity, displaces price, then leaves the imbalance retail chases. Learn the footprints.", [["Liquidity grab", "Stops get hunted first"], ["Displacement", "Fast, one-way move"], ["Imbalance", "Gap price revisits"], ["Retail chase", "Late money fuels exit"]]),
  "3:6": v("dials", "Position size: three dials", "Account, stop distance, risk percent — set all three before entry and size is math, not feelings.", [["1 · ACCOUNT", "what you can lose from", "balance"], ["2 · STOP", "where you're wrong", "distance"], ["3 · RISK %", "the slice you risk", "0.5–1%"]]),
  "3:7": v("flow", "A trading plan, end to end", "Setup, entry, stop, target, review — written before the session, followed during it, graded after it.", [["Setup", "What qualifies"], ["Entry + stop", "Decided in advance"], ["Target", "Where you get paid"], ["Review", "Grade the execution"]]),

  // ── Course 4: Financial Planning & Literacy ──
  "4:1": v("contrast", "Scarcity vs. abundance mindset", "Scarcity hoards and fears every dollar out. Abundance invests, gives, and builds — same income, different operating system.", [["Scarcity", "Fear runs the budget"], ["Abundance", "Plan runs the budget"]]),
  "4:2": v("split", "The 50/30/20 split", "Half needs, a third wants, a fifth future-you. See the split and you see where the leak is.", [["Needs", "Rent, food, bills", "50"], ["Wants", "Life you enjoy", "30"], ["Save + debt", "Future you gets paid", "20"]]),
  "4:3": v("gauge", "What moves your credit score", "Pay on time, keep balances low, age your accounts. The needle follows those habits, not luck.", [["Payment history", "Biggest weight"], ["Utilization", "Keep it low"], ["Age + mix", "Time does this part"]]),
  "4:4": v("funnel", "Debt elimination order", "Minimums on everything, every extra dollar at one target. Smallest balance first for momentum, or highest rate first for math.", [["All debts", "Minimums covered"], ["One target", "Extra dollars concentrate"], ["Debt-free", "Roll payments forward"]]),
  "4:5": v("timeline", "Compounding needs time", "Early dollars do the heavy lifting. The curve stays flat, then bends — starting is the whole trick.", [["Start now", "Small, consistent"], ["Years pass", "Growth on growth"], ["The bend", "Curve takes off"]]),
  "4:6": v("guardrail", "Insurance is the guardrail", "You don't buy it to profit — you buy it so one catastrophe can't drive the whole plan off the cliff.", [["CALM YOU", "buys cover before trouble"], ["INSURANCE", "catastrophe protection"], ["THE DROP", "one event wipes you out"]]),

  // ── Course 5: Web3 & Blockchain Basics ──
  "5:1": v("network", "No center to knock out", "A blockchain is copies of the same ledger on thousands of machines. No single office to hack, bribe, or shut down.", [["Node", "Holds a copy"], ["Node", "Checks the others"], ["Node", "Stays in sync"], ["Node", "No boss node"]], "ONE LEDGER"),
  "5:2": v("layers", "Wallet security layers", "Seed phrase offline, hardware for savings, hot wallet for spending money only. Layers match the amount at risk.", [["Seed phrase", "Offline, never typed"], ["Hardware wallet", "Savings stay cold"], ["Hot wallet", "Spending money only"]]),
  "5:3": v("flow", "How DeFi lending works", "Deposit collateral, borrow against it, code enforces the rules — no loan officer, but liquidation is automatic too.", [["Deposit", "Collateral locked"], ["Borrow", "Against your deposit"], ["Health check", "Code watches the ratio"], ["Repay or liquidate", "No extensions, no mercy"]]),
  "5:4": v("network", "Solana + VEDD together", "Fast chain, cheap fees — VEDD plugs its token and tools into that rail so members can actually use them.", [["Solana", "Speed + low fees"], ["VEDD token", "Rewards on-chain"], ["Members", "Earn + redeem"], ["Tools", "Brain + marketplace"]], "VEDD RAIL"),
  "5:5": v("scale", "Token value: supply vs. demand", "Price is just the scale tipping. Fixed supply plus real demand tips it up; printing more with no buyers tips it down.", [["Supply", "How many exist"], ["Demand", "How many want in"]]),
  "5:6": v("timeline", "Your Web3 action plan", "Wallet first, tiny test transaction second, learn before size. Order matters — skipping steps is how people get drained.", [["Set up wallet", "Seed stored offline"], ["Test small", "Prove the path works"], ["Learn + grow", "Size follows knowledge"]]),
  "5:7": v("cycle", "The liquidity pool cycle", "You deposit a pair, traders swap against it, fees flow back to you — and impermanent loss rides along. Know both sides.", [["Deposit pair", "Two tokens in"], ["Traders swap", "Pool sets the price"], ["Fees earned", "Your cut of swaps"], ["Withdraw", "Plus or minus drift"]], "THE POOL"),
  "5:8": v("contrast", "Owning vs. renting digital", "A platform license can vanish with your account. An NFT in your wallet is a deed you hold — for better or worse.", [["Platform item", "They can revoke it"], ["NFT in your wallet", "You hold the deed"]]),

  // ── Course 6: STEM for Young Traders ──
  "6:1": v("split", "Percentages are slices", "Every percent is a slice of the whole pie. Risk 1% and the other 99 slices stay safe no matter what.", [["At risk", "This trade's slice", "1"], ["Protected", "Stays out of the fight", "99"]]),
  "6:2": v("chart", "Reading a chart like a map", "Highs, lows, and the lines price respects — a chart is just a map of where buyers and sellers fought. Example only.", [["RESISTANCE", "Ceiling on the map"], ["PRICE", "Where we are now"], ["SUPPORT", "Floor on the map"], ["RISK LINE", "Where you're wrong"]]),
  "6:3": v("gauge", "Probability is a dial, not a promise", "70% win rate still loses 3 of 10. The dial tells you how to size, never what happens next trade.", [["Win rate", "How often"], ["Avg win/loss", "How much"], ["Expectancy", "The real number"]]),
  "6:4": v("flow", "Journal loop that makes you better", "Log it, tag the setup, review weekly, cut what bleeds. The journal is where patterns confess.", [["Log the trade", "Every one, even losses"], ["Tag setup", "Name the pattern"], ["Review", "Weekly, honest"], ["Cut + keep", "Kill losers, feed winners"]]),
  "6:5": v("flow", "Automate the boring parts", "Code watches, alerts, and logs so you don't have to stare. You keep the decisions; the script keeps the hours.", [["Script watches", "24/7, no blinking"], ["Alert fires", "Setup spotted"], ["You decide", "Human pulls trigger"], ["Auto-log", "Journal fills itself"]]),
  "6:6": v("scale", "Expectancy: the scale that matters", "Win rate alone lies. Weigh average win against average loss and the scale tells you if the strategy pays.", [["Avg win × rate", "What wins bring"], ["Avg loss × rate", "What losses take"]]),
  "6:7": v("timeline", "Fintech career path", "Skills stack in order: math and code first, portfolio next, internship, then the role. Each stage unlocks the next.", [["Learn", "Math + code basics"], ["Build", "Portfolio projects"], ["Intern", "Real team, real reps"], ["Role", "Fintech seat earned"]]),

  // ── Course 7: AI Ethics in Finance ──
  "7:1": v("scale", "Bias in, bias out", "Train on yesterday's unfair decisions and the model repeats them at machine speed. The scale shows what fed it.", [["Historical data", "Yesterday's unfairness"], ["AI decisions", "Same tilt, faster"]]),
  "7:2": v("contrast", "Fair lending vs. redlining by algorithm", "Same applicant, two outcomes — the difference is which data the model is allowed to use. Fairness is a design choice.", [["Proxy data allowed", "ZIP code decides"], ["Fairness tested", "Ability to repay decides"]]),
  "7:3": v("anatomy", "Anatomy of an explainable decision", "A decision you can open up: which factors counted, how much each weighed, what would change the answer.", [["Top factors", "What drove it"], ["Weights", "How much each counted"], ["What changes it", "The path to yes"], ["Appeal path", "Human review exists"]]),
  "7:4": v("layers", "Privacy layers in finance AI", "Encrypt it, limit who sees it, collect only what's needed. Each layer shrinks the blast radius of a breach.", [["Collect less", "Only what's needed"], ["Encrypt", "Useless if stolen"], ["Access control", "Few eyes, logged"]]),
  "7:5": v("flow", "Responsible deployment path", "Test for bias, pilot small, monitor live, keep a human override. Skipping steps is how harm ships.", [["Bias test", "Before anyone's affected"], ["Pilot", "Small group, watched"], ["Monitor", "Drift gets caught"], ["Override", "Human can stop it"]]),
  "7:6": v("timeline", "How bias cases unfold", "Launch, quiet harm, someone measures it, headlines, fix. The lesson: measure before the headlines do.", [["Launch", "Looks fine on paper"], ["Quiet harm", "One group loses"], ["Measured", "Data exposes it"], ["Fix", "Retrain + guardrails"]]),
  "7:7": v("guardrail", "An ethics policy is a guardrail", "Written before the pressure hits: what we never do, who can stop a launch, how harm gets reported.", [["CALM ORG", "writes the policy"], ["POLICY", "red lines + owner"], ["THE DROP", "scandal, lost trust"]]),

  // ── Course 8: Job Readiness & Portfolio ──
  "8:1": v("anatomy", "Anatomy of a resume that gets read", "Top third sells you: title, proof numbers, skills. Recruiters scan in seconds — put the receipts where eyes land.", [["Headline", "Role you want"], ["Proof numbers", "Results, quantified"], ["Skills", "Keywords that match"], ["History", "Short, relevant"]]),
  "8:2": v("funnel", "LinkedIn profile funnel", "Search finds you, headline hooks them, profile proves it, message starts it. Weak top, empty bottom.", [["Search", "Keywords surface you"], ["Headline", "Hook in one line"], ["Profile proof", "Work + results"], ["Message", "Conversation starts"]]),
  "8:3": v("flow", "Freelance money flow", "Scope it, deposit first, deliver, invoice, get paid. Deposit before work is the step that protects you.", [["Scope", "Written, priced"], ["Deposit", "Money before work"], ["Deliver", "Milestones shown"], ["Paid", "Invoice closes it"]]),
  "8:4": v("layers", "Portfolio layers", "Best work on top, process in the middle, story underneath. Show the finished thing, then how you think.", [["Best work", "First impression"], ["Process", "How you got there"], ["Story", "Why you, why this"]]),
  "8:5": v("flow", "STAR: answer with a story", "Situation, Task, Action, Result — four beats that turn 'I'm good at…' into proof they can picture.", [["Situation", "Set the scene"], ["Task", "Your responsibility"], ["Action", "What YOU did"], ["Result", "Measurable ending"]]),
  "8:6": v("timeline", "The ambassador career path", "Learn, paper-trade, teach one workshop, grow the network. Income follows proof, stage by stage.", [["Learn", "Academy complete"], ["Prove", "50 paper trades logged"], ["Teach", "First workshop"], ["Grow", "Network + income"]]),
  "8:7": v("scale", "Negotiation is a scale", "Their budget on one side, your proof on the other. Add proof — results, options, market data — and the scale moves.", [["Their offer", "First number anchors"], ["Your proof", "Results + alternatives"]]),
  "8:8": v("network", "Your brand is what connects", "Posts, proof, people, platform — your name sits in the middle of everything you publish and everyone you help.", [["Content", "What you teach"], ["Proof", "Results shown"], ["People", "Who vouches"], ["Platform", "Where it lives"]], "YOUR NAME"),

  // ── Course 9: Advanced AI Trading Strategies ──
  "9:1": v("chart", "Order block: where big orders sat", "The last down-candle before a strong up-move marks where institutions loaded. Price often returns to retest it. Example only.", [["RESISTANCE", "Supply above"], ["PRICE", "Returning to the block"], ["ORDER BLOCK", "Institutional footprint"], ["RISK LINE", "Invalidation below"]]),
  "9:2": v("flow", "The stop hunt sequence", "Price runs the obvious stops, grabs the liquidity, then reverses the way smart money wanted all along.", [["Stops pile up", "Obvious level forms"], ["Hunt", "Wick through the level"], ["Grab", "Liquidity collected"], ["Reverse", "Real move starts"]]),
  "9:3": v("layers", "Multi-timeframe stack", "Daily sets direction, H1 sets the zone, M15 pulls the trigger. Each layer answers a different question.", [["Daily", "Which way?"], ["H1", "Where's the zone?"], ["M15", "When exactly?"]]),
  "9:4": v("flow", "Signal to execution", "VEDD scores it, the plan validates it, risk sizes it, you execute it. No step skipped, no signal chased raw.", [["Signal", "AI scores setup"], ["Plan check", "Trigger + invalidation"], ["Risk size", "0.5% rule applies"], ["Execute", "Or pass cleanly"]]),
  "9:5": v("cycle", "Backtest, forward-test, refine", "Test on history, prove it forward on paper, refine one variable, repeat. Edge is built in loops, not found.", [["Backtest", "History replay"], ["Forward test", "Paper, live prices"], ["Refine", "One variable at a time"], ["Re-test", "Prove it again"]], "YOUR EDGE"),
  "9:6": v("timeline", "Position sizing phases", "Survival size first, growth size after proof, full size only with a track record. Phases protect the account while you learn.", [["Survival", "Tiny, learning"], ["Growth", "Proof building"], ["Full size", "Record earned it"]]),
  "9:7": v("contrast", "Pressure: tilt vs. plan", "Same drawdown, two traders. One revenge-trades it bigger; one follows the plan smaller. The plan is the difference.", [["Tilt", "Size up, chase it back"], ["Plan", "Size down, wait for setup"]]),
  "9:8": v("funnel", "Confluence funnel", "Every timeframe and signal that agrees narrows the funnel. Trade only what survives all the filters.", [["All setups", "Everything you see"], ["HTF agrees", "Direction matches"], ["Zone + trigger", "Location + timing"], ["A+ only", "What you trade"]]),
  "9:9": v("flow", "Build, test, trust an indicator", "Code the rule, backtest it honestly, forward-test it, then — and only then — let it near real size.", [["Code rule", "Exact, no wiggle"], ["Backtest", "History, costs in"], ["Forward test", "Paper proof"], ["Trust", "Earned, not assumed"]]),

  // ── Course 10: Community Finance Leadership ──
  "10:1": v("flow", "A workshop that lands", "Hook with their pain, teach one skill, practice it live, send them home with a next step. Four beats, every time.", [["Hook", "Their real problem"], ["Teach", "One skill, plain words"], ["Practice", "Hands on, in room"], ["Next step", "Homework that sticks"]]),
  "10:2": v("cycle", "The lending circle cycle", "Everyone contributes, one member receives the pool, rotate until all have had their turn. Trust is the collateral.", [["Contribute", "Same amount, monthly"], ["Pool pays out", "One member's turn"], ["Rotate", "Next member up"], ["Complete", "Everyone served"]], "THE CIRCLE"),
  "10:3": v("network", "Ambassador network shape", "You teach ten, they teach ten — the network grows through people, not ads. Your job is feeding the center.", [["Ambassador", "Teaches + recruits"], ["Ambassador", "Runs workshops"], ["Member", "Learns + earns"], ["Member", "Brings family"]], "YOU"),
  "10:4": v("funnel", "Grant writing funnel", "Many funders, fewer fits, fewer still funded. Match first, write second — fit beats volume.", [["Funders", "Everyone with money"], ["Real fits", "Mission matches"], ["Strong apps", "Proof + budget"], ["Funded", "Report + renew"]]),
  "10:5": v("gauge", "Measuring community impact", "Count what changed, not just who showed up: savings started, debts cut, scores raised. Gauges over applause.", [["Attendance", "Who came"], ["Behavior", "What changed"], ["Outcomes", "Money moved"]]),
  "10:6": v("timeline", "Forming a 501(c)(3)", "Incorporate, EIN, bylaws, board, then the IRS application. Order matters; shortcuts cost months.", [["Incorporate", "State filing"], ["EIN + bylaws", "Rules on paper"], ["Board seated", "Real governance"], ["IRS approval", "Exempt status"]]),
  "10:7": v("layers", "Board governance layers", "Board sets direction, officers execute, committees dig in. Fiduciary duty means the mission's money is never yours.", [["Board", "Direction + duty"], ["Officers", "Day-to-day calls"], ["Committees", "Deep work"]]),
  "10:8": v("split", "Funding beyond grants", "Grants, fees, donations, products — no single slice should be able to starve the mission if it disappears.", [["Grants", "Foundation money", "40"], ["Fees", "Programs that charge", "30"], ["Donations", "Community gives", "20"], ["Products", "Guides + courses", "10"]]),

  // ── Course 11: Data Privacy & Cybersecurity ──
  "11:1": v("contrast", "Your rights vs. their data grab", "GDPR/CCPA flip the default: your data, your say. Know the rights and the delete button works for you.", [["Default grab", "Collect everything"], ["Your rights", "Access, delete, opt out"]]),
  "11:2": v("anatomy", "Anatomy of a phishing message", "Urgency, a lookalike sender, a link that isn't what it claims. Spot the three parts and the trap fails.", [["Urgency", "'Act now or lose it'"], ["Lookalike sender", "One letter off"], ["Fake link", "Hover before clicking"], ["The ask", "Password or payment"]]),
  "11:3": v("layers", "Securing financial accounts", "Unique passwords, 2FA, alerts on every move. Layers mean one leak doesn't empty the account.", [["Unique passwords", "No reuse, ever"], ["2FA on", "Second lock"], ["Alerts", "See moves instantly"]]),
  "11:4": v("flow", "Password manager + MFA flow", "Manager remembers the impossible passwords; MFA proves it's you. Together they kill the two easiest attacks.", [["Manager generates", "Long + unique"], ["Autofill checks site", "Fake sites get nothing"], ["MFA confirms", "It's really you"], ["You're in", "Attacker isn't"]]),
  "11:5": v("guardrail", "Protecting crypto is self-custody", "No bank to call, no reset button. The guardrail — seed offline, verify addresses — is the only protection there is.", [["CALM YOU", "secures the seed"], ["YOUR RAILS", "offline seed, verify sends"], ["THE DROP", "drained wallet, no undo"]]),
  "11:6": v("timeline", "Incident response order", "Contain first, assess second, notify third, rebuild last. Panic does it backwards and makes it worse.", [["Contain", "Stop the bleeding"], ["Assess", "What was touched"], ["Notify", "People + banks"], ["Rebuild", "Stronger than before"]]),
  "11:7": v("layers", "Small business security stack", "Updates, backups, access limits, staff training — boring layers that stop expensive days.", [["Updates", "Patch the holes"], ["Backups", "Tested restores"], ["Access limits", "Need-to-know only"], ["Training", "Humans spot phish"]]),

  // ── Course 12: Entrepreneurship & VEDD Business Launch ──
  "12:1": v("timeline", "LLC formation steps", "Name, articles, EIN, operating agreement, bank account — in that order, each unlocks the next.", [["Name + articles", "State filing"], ["EIN", "Tax identity"], ["Agreement", "Rules in writing"], ["Bank account", "Money separated"]]),
  "12:2": v("gauge", "Business credit builds in stages", "Vendor accounts first, then cards, then lines. The needle moves when payments report — patience is the strategy.", [["Vendor credit", "Net-30 accounts"], ["Business cards", "Reported payments"], ["Credit lines", "Bigger trust"]]),
  "12:3": v("funnel", "Ambassador revenue model", "Free members in, some upgrade, you earn on the split. Volume at the top decides income at the bottom.", [["Free signups", "Top of funnel"], ["Paid members", "Some convert"], ["Your split", "30% of profit share"]]),
  "12:4": v("flow", "Financial projections flow", "Assumptions in, revenue and costs modeled, cash checked month by month. A projection is a story with numbers.", [["Assumptions", "Honest inputs"], ["Revenue model", "Who pays, how much"], ["Costs", "Fixed + variable"], ["Cash check", "Survive the slow months"]]),
  "12:5": v("funnel", "Grants for your business", "Eligibility first, fit second, application third. Most rejections are fit problems wearing paperwork clothes.", [["Grants exist", "The whole landscape"], ["You're eligible", "Rules allow you"], ["Strong fit", "Mission matches"], ["Awarded", "Deliver + report"]]),
  "12:6": v("timeline", "Scaling stages", "Solo, productized, digital, team — each stage trades your hours for systems. Skip a stage, break the business.", [["Solo", "Your hours = income"], ["Productized", "Packages, not hours"], ["Digital", "Earn while sleeping"], ["Team", "Others deliver"]]),
  "12:7": v("split", "Bootstrap marketing split", "Content, community, partnerships, tiny ad tests — time-heavy where money is light. Example split, adjust to your street.", [["Content", "Teach in public", "40"], ["Community", "Show up + help", "30"], ["Partners", "Borrow audiences", "20"], ["Ad tests", "Small, measured", "10"]]),
  "12:8": v("contrast", "Solo hustle vs. sustainable business", "Solo sells your hours until you burn out. Sustainable sells systems that run when you rest.", [["Solo hustle", "Income stops when you do"], ["Sustainable", "Systems carry the load"]]),

  // ── Course 13: VEDD Platform Power Features ──
  "13:1": v("flow", "Auto-logging loop", "Trade closes, journal writes itself, brain grades it, lessons feed back. No manual logging, no skipped losses.", [["Trade closes", "Real or paper"], ["Auto-log", "Journal writes itself"], ["Brain grades", "Win-Mind scores it"], ["Lesson feeds back", "Next trade smarter"]]),
  "13:2": v("network", "Brain Data Marketplace", "Proven records list, buyers subscribe, sellers earn. The record is the product — no record, no listing.", [["Seller brain", "Proven record"], ["Listing", "Stats shown honestly"], ["Buyer", "Subscribes + copies"], ["Platform", "Gates + payments"]], "MARKETPLACE"),
  "13:3": v("contrast", "Paper copy vs. real copy", "Same signals, different stakes. Paper proves the copy works before real money ever touches it.", [["Paper mode", "Prove it free"], ["Real mode", "Safety gates armed"]]),
  "13:4": v("scale", "The Veteran Judge weighs in", "Deep Reasoning mode puts every setup on the scale — evidence for, evidence against — before size is decided.", [["Evidence for", "Confluence, regime"], ["Evidence against", "Spread, avoid buckets"]]),
  "13:5": v("gauge", "Prop firm consistency gauge", "Challenges fail on one huge day, not slow progress. Keep daily profit inside the consistency band and pass steady.", [["Daily profit", "Inside the band"], ["Drawdown", "Under the limit"], ["Consistency", "Steady beats spiky"]]),

  // ── Course 14: AI for Business Owners ──
  "14:1": v("flow", "AI is a new hire", "Train it on your business, give it clear jobs, review its work. Onboard AI like staff, not magic.", [["Train", "Your docs + voice"], ["Assign", "Clear, small jobs"], ["Review", "You approve output"], ["Trust grows", "Bigger jobs follow"]]),
  "14:2": v("funnel", "Clearing the message pile", "AI sorts, drafts, and batches — you approve in minutes what used to eat the morning. Marketing rides the same sitting.", [["Pile in", "Inbox + DMs + reviews"], ["AI drafts", "Sorted + answered"], ["You approve", "Minutes, not hours"]]),
  "14:3": v("flow", "Money & paperwork flow", "Receipts in, categories sorted, invoices drafted, books reconciled. Paperwork becomes a flow, not a pile.", [["Receipts in", "Snap + send"], ["AI categorizes", "Books stay current"], ["Invoices out", "Drafted for you"], ["Reconciled", "Month-end in minutes"]]),
  "14:5": v("split", "Steward the AI credit bag", "Split the daily AI budget by the hours that make money — reserves first, leftovers last. VEDD runs $2.00 London + $1.50 New York = $3.50/day; your shop splits its own bag the same way.", [["London reserve", "Money hours protected — $2.00", "57"], ["New York reserve", "Second session protected — $1.50", "43"], ["Everything else", "Released surplus only", "0"]]),
  "14:4": v("timeline", "Your 30-day plan", "Week one aim, week two speed, week three measure. Three tasks, one per week — growth with guardrails.", [["Week 1", "Aim: right customers"], ["Week 2", "Speed: faster answers"], ["Week 3", "Measure: hours saved"]]),
};

export function academyLessonVisualFor(courseId: number, lessonNumber: number): LessonVisual | undefined {
  return ACADEMY_LESSON_VISUALS[`${courseId}:${lessonNumber}`];
}
