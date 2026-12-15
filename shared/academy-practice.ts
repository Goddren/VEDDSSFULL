// ── Academy Practice Manifest (Dec 6, 2026) ───────────────────────────────
// Per-lesson hands-on PRACTICE for the Workforce Academy: every lesson gets
// one real ACTION (a mini-project or applied task the learner actually
// does) and a 3-question TEST-OUT quiz, so learners prove they understood
// the lesson instead of only reading or listening to it.
// Keys are `${courseId}:${lessonNumber}` covering courses 1–14 (99
// lessons). Actions and quiz answers are grounded in each lesson's own
// sections and key takeaways — no invented facts, no profit promises.
// Trading practice is paper/shadow only, never live money.
// (LessonPractice is defined locally; ambassador-practice.ts does not
// exist yet — the parent reconciles the shared type.)

export interface LessonQuizQuestion {
  q: string;
  choices: string[];
  answer: number; // index of the correct choice
  why: string;
}

export interface LessonPractice {
  actionTitle: string;
  actionSteps: string[];
  actionMinutes: number;
  quiz: LessonQuizQuestion[];
}

export const ACADEMY_PRACTICE: Record<string, LessonPractice> = {
  // ── Course 1: AI Literacy 101 ──
  "1:1": {
    actionTitle: "Spot the AI in Your Day",
    actionSteps: [
      "Open your phone and list 5 apps or features you used today (recommendations, spam filter, maps, photo search, voice assistant).",
      "Next to each one, write whether it follows fixed rules or learned from examples — and what data it learned from.",
      "Pick one and write 2 sentences: what examples would you show it to teach it something new?",
      "Label each item supervised, unsupervised, or reinforcement learning using the lesson's three types.",
    ],
    actionMinutes: 15,
    quiz: [
      { q: "How is AI different from traditional software?", choices: ["It never makes mistakes", "It learns rules from examples instead of following only hard-coded rules", "It only works on phones", "It runs on faster computers"], answer: 1, why: "The lesson defines AI as a system that learns from data to make decisions, while traditional software follows hard-coded IF/THEN rules." },
      { q: "A spam filter trained on emails labeled 'spam' or 'not spam' is an example of which type of learning?", choices: ["Manual programming", "Unsupervised learning", "Supervised learning", "Reinforcement learning"], answer: 2, why: "Supervised learning learns from labeled examples, and the lesson names spam filters as a supervised example." },
      { q: "Why does Netflix's recommendation engine work without a rule like 'if action movie, recommend action'?", choices: ["It predicts what you will enjoy from your own viewing data points", "It shows the same list to everyone", "It only recommends new releases", "It asks you to rate every movie"], answer: 0, why: "The lesson explains Netflix uses your 10,000+ data points to predict what you will enjoy." },
    ],
  },
  "1:2": {
    actionTitle: "Interrogate a Model's Training",
    actionSteps: [
      "Pick any AI tool you use and write down: its inputs, what its 'hidden layers' have to figure out, and its output.",
      "List 3 kinds of training data that tool probably learned from, and rate each: clean or questionable.",
      "Write one question you would ask to test for overfitting — whether it was tested on data it never saw.",
      "Run one real request through the tool and note its confidence signals: does it hedge, cite, or just sound sure?",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What does 'Garbage In, Garbage Out' mean for AI models?", choices: ["Models delete bad data automatically", "More data always fixes every problem", "Training data does not affect outputs", "A model is only as good as its training data — biased or bad data produces bad results"], answer: 3, why: "The lesson says an AI model is only as good as its training data: biased data makes a biased model." },
      { q: "What is overfitting?", choices: ["When two models give the same answer", "Training a model for too many hours", "When a model memorizes training data but fails on new data", "A model that is too large for a phone"], answer: 2, why: "Overfitting is memorizing the training data instead of learning patterns that generalize to new data." },
      { q: "In VEDD's chart analysis, what does the confidence score tell you?", choices: ["How long the trade will last", "How sure the model is about its output", "Which broker to use", "How much money you will make"], answer: 1, why: "The lesson says the confidence score tells you how sure the model is — and warns never to trade a sub-60% signal blindly." },
    ],
  },
  "1:3": {
    actionTitle: "Run the Bias Checklist on a Real Tool",
    actionSteps: [
      "Pick one AI system that affects people's lives (hiring, lending, policing, or one you use).",
      "Answer the lesson's 5 spot-the-bias questions for it in writing: who built it, what data, who was included or excluded, outcome testing across groups, human oversight.",
      "Write one sentence on where its training data could have baked in unfairness.",
      "Write one safeguard you would require before trusting it with a high-stakes decision.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "Where does AI bias usually come from?", choices: ["Programmers deliberately coding unfairness in most cases", "Computers having opinions", "Using too much data", "Biased training data or how the problem was framed"], answer: 3, why: "The lesson says bias is usually not intentional — it is baked into the training data or the framing of the problem." },
      { q: "What happened with Amazon's hiring AI?", choices: ["It penalized resumes containing the word 'women's' because past hires were mostly men", "It hired too many people", "It was never used", "It learned to favor robots"], answer: 0, why: "Trained on 10 years of male-dominated hiring data, the tool downgraded resumes with the word 'women's' and Amazon scrapped it in 2018." },
      { q: "What did MIT Media Lab research find about facial recognition error rates?", choices: ["No errors were found", "Equal errors for everyone", "0.8% for light-skinned males but 34.7% for dark-skinned females", "Errors only on old photos"], answer: 2, why: "The lesson cites the 2018 MIT Media Lab finding of a 0.8% error rate for light-skinned males versus 34.7% for dark-skinned females." },
    ],
  },
  "1:4": {
    actionTitle: "Audit Your Own Data Footprint",
    actionSteps: [
      "Pick 3 apps you use and find each one's privacy settings or policy on your phone.",
      "For each, write what data it collects and whether you can delete your data or opt out of data sale.",
      "Turn off one data-sharing or ad-personalization setting you do not need.",
      "Write the three pillars of responsible AI from memory, then check them against the lesson.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What are the three pillars of responsible AI?", choices: ["Speed, scale, and profit", "Data, models, and servers", "Free, fast, and automatic", "Privacy, transparency, and accountability"], answer: 3, why: "The lesson names privacy, transparency, and accountability as the three pillars of responsible AI." },
      { q: "What is the 'black box' problem?", choices: ["A model that only works at night", "AI models produce outputs without explaining why", "Software sold in a black package", "Screens that are too dark"], answer: 1, why: "A black box model produces outputs without explaining why, which is a problem when a decision like a loan denial must be explained." },
      { q: "A signal shows 75% confidence. What does the lesson say that means for your decision?", choices: ["There is still a 25% chance it is wrong — manage your risk accordingly", "The trade cannot lose", "You should risk more than usual", "Confidence does not matter"], answer: 0, why: "The lesson stresses AI is a decision support tool: a 75% confidence signal still means a 25% chance it is wrong." },
    ],
  },
  "1:5": {
    actionTitle: "Build Your AI Financial Toolkit",
    actionSteps: [
      "Write down the 3 money jobs you spend the most time on (tracking spending, watching markets, business writing).",
      "Match each job to one tool category from the lesson (personal finance, trading/markets, or business building) and pick one specific tool to try.",
      "Set up the free tier of one tool and complete its first basic task (categorize one week of spending, or draft one business message).",
      "Write the lesson's scam red flags on a note you will see before you ever pay for an AI finance tool.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What is the lesson's warning about AI trading bots claiming guaranteed returns?", choices: ["They only work for institutions", "No AI can guarantee returns — treat the claim as a scam signal", "Guarantees are required by law", "They are the best tools available"], answer: 1, why: "The lesson warns to be extremely cautious: no AI can guarantee returns, and guaranteed-return claims mark scams." },
      { q: "What should a trustworthy AI finance tool be able to show you?", choices: ["Nothing — you just trust it", "Only a profit chart", "The reasoning behind its output — the pattern detected and why", "A celebrity endorsement"], answer: 2, why: "The lesson contrasts scams with VEDD's approach: show the chart, the pattern detected, and the reasoning." },
      { q: "According to the lesson, what have AI tools done to financial services?", choices: ["Democratized services that used to cost thousands per month", "Made them available only to banks", "Replaced all human advisors", "Made them more expensive"], answer: 0, why: "The lesson's key takeaway is that AI tools have democratized financial services previously reserved for institutions." },
    ],
  },
  "1:6": {
    actionTitle: "Map Your Job's Tasks Against AI",
    actionSteps: [
      "List the main tasks in your current job (or the job you want) — at least 6.",
      "Mark each task: high automation risk (routine, rules-based) or low risk (emotional intelligence, creativity, hands-on skill) using the lesson's lists.",
      "Pick one high-risk task and write how you would direct an AI tool to help with it instead of being replaced by it.",
      "Choose one of the 5 AI-proof skills from the lesson and write your first concrete step to build it this month.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What does the McKinsey finding in the lesson actually say about AI and jobs?", choices: ["30% of workers will be unemployed by 2030", "Only tech jobs will change", "AI changes nothing before 2030", "AI could automate 30% of work hours — tasks within jobs, not 30% of jobs"], answer: 3, why: "The lesson clarifies: 30% of TASKS within jobs could be automated, which is not the same as 30% unemployment." },
      { q: "Which of these is listed as LOW automation risk?", choices: ["Basic financial reporting", "Data entry", "Roles requiring emotional intelligence", "Routine customer service"], answer: 2, why: "The lesson lists roles requiring emotional intelligence among the low automation risk jobs." },
      { q: "Which skill set does the lesson say makes you 'AI-proof'?", choices: ["Avoiding all technology", "AI literacy, critical thinking, financial intelligence, and communication", "Working faster than a computer", "Memorizing more facts than the AI"], answer: 1, why: "The lesson names AI literacy, critical thinking, financial intelligence, communication, and trading/investing as the skills that make you AI-proof." },
    ],
  },
  "1:7": {
    actionTitle: "Draft One Real Document With AI — Safely",
    actionSteps: [
      "Pick one real low-judgment task: a donor thank-you letter, a newsletter draft, or a summary of a long document you actually have.",
      "Feed the AI only non-sensitive material — no donor or client names, emails, or personal details.",
      "Generate the draft, then edit it yourself until it sounds like your organization and every fact checks out.",
      "Write down the 3 guardrails from the lesson where you will see them before your next AI task.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "Where does AI save small nonprofit teams the most time?", choices: ["Replacing relationship work with donors", "Making final decisions", "Handling money", "Drafting, summarizing, and first-pass content"], answer: 3, why: "The lesson says AI is most valuable for drafting, summarizing, and first-pass content — freeing time for relationship work." },
      { q: "What must never go into a public AI tool without an enterprise privacy agreement?", choices: ["Donor or client personally identifiable information (PII)", "Your program's public event dates", "A blank template", "Your organization's mission statement"], answer: 0, why: "The guardrails say never input donor or client PII into a public AI tool unless it has a business/enterprise privacy agreement." },
      { q: "Before an AI-generated statistic goes into an official grant report, what must happen?", choices: ["It gets rounded up", "Nothing — AI statistics are reliable", "A human must verify it", "It gets posted immediately"], answer: 2, why: "The lesson says AI can accelerate impact reporting but a human must verify any statistics before they go into official reports." },
    ],
  },
  "1:8": {
    actionTitle: "Rehearse Your Own 30-Minute AI Session",
    actionSteps: [
      "Pick your audience (family, coworkers, a community group) and ask the lesson's calibration question in your head: what is their starting point?",
      "Write your session outline on the lesson's 30-minute structure: hook demo, core concept, hands-on phone prompt, wrap-up.",
      "Choose the hands-on prompt your audience will actually try (the lesson's grocery-list prompt or one matched to their life).",
      "Prepare one live hallucination demo: a very specific, obscure question you can ask an AI to show it can be confidently wrong.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What should you do at the start of every AI literacy session?", choices: ["Assume everyone is a beginner", "Assume everyone is an expert", "Skip introductions", "Ask a show-of-hands question to calibrate to the audience's starting point"], answer: 3, why: "The lesson says to start by asking who has used an AI chatbot before, to calibrate pacing instead of assuming a baseline." },
      { q: "Why does the 30-minute outline include a live hallucination demo?", choices: ["To fill time", "To build both capability and healthy skepticism", "To prove AI is useless", "To embarrass the AI tool"], answer: 1, why: "The lesson says the hands-on structure with a live hallucination demo builds both capability and healthy skepticism." },
      { q: "How should you handle the misconception 'AI will take my job'?", choices: ["Reframe it: AI changes tasks within jobs more than it eliminates whole jobs", "Agree and move on", "Ignore it", "Promise it can never happen"], answer: 0, why: "The lesson's reframe is that AI changes tasks within jobs more than it eliminates whole jobs, and adapters benefit most." },
    ],
  },
  // ── Course 2: Digital Literacy & Online Skills ──
  "2:1": {
    actionTitle: "Lock Down Your Passwords and 2FA",
    actionSteps: [
      "Install a password manager from the lesson's list (Bitwarden, 1Password, or Dashlane) on your phone.",
      "Change your email account password to a unique 16+ character password and store it in the manager — email is the master key.",
      "Turn on two-factor authentication for your email and one financial account, using an authenticator app if offered.",
      "Find one old reused password still in use and replace it with a unique generated one.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What makes a password strong under the lesson's rules?", choices: ["The same password on every site so you remember it", "At least 16 characters, mixed character types, and unique to every site", "A single dictionary word", "Your name plus your birth year"], answer: 1, why: "The lesson requires 16+ characters with uppercase, lowercase, numbers, and symbols — unique to every single site." },
      { q: "Which 2FA method does the lesson rank as best?", choices: ["Security questions", "SMS text code", "Authenticator app", "Email code"], answer: 2, why: "The lesson ranks authenticator apps best, noting SMS codes can be SIM-swapped." },
      { q: "Which is a phishing red flag from the lesson?", choices: ["Urgency like 'your account will be closed in 24 hours'", "An email addressed to you by name from the real domain", "A receipt for something you bought", "A newsletter you subscribed to"], answer: 0, why: "Creating urgency is one of the lesson's listed phishing red flags, along with mismatched sender domains and generic greetings." },
    ],
  },
  "2:2": {
    actionTitle: "Build a Working Finance Sheet",
    actionSteps: [
      "Open Google Sheets (or Excel) and create a simple expense or trading tracker with headers in row 1.",
      "Enter at least 5 rows of your own real data — one piece of information per cell.",
      "Use =SUM on a range, =AVERAGE on a range, and one =IF formula that labels a row (for example Profitable / Loss).",
      "Create the folder structure from the lesson in Drive or OneDrive and move the sheet into the right folder.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What does =SUM(A1:A10) do?", choices: ["Averages the range", "Counts the cells", "Sorts the range", "Adds the numbers in the range"], answer: 3, why: "The lesson defines =SUM(A1:A10) as adding a range of numbers." },
      { q: "What is the lesson's file organization rule for important documents?", choices: ["Name files with random numbers", "Keep paper originals only", "Scan and upload every important paper document into a consistent folder structure", "Store everything on your desktop"], answer: 2, why: "The lesson's best practice is a consistent folder structure and scanning/uploading every important paper document, since physical documents get lost." },
      { q: "Which formula from the lesson applies conditional logic?", choices: ["=AVERAGE", "=IF", "=VLOOKUP", "=SUM"], answer: 1, why: "The lesson lists =IF(C1>100, 'Profitable', 'Loss') as the conditional logic formula." },
    ],
  },
  "2:3": {
    actionTitle: "Set Up Your Money App Stack",
    actionSteps: [
      "Decide your style honestly: passive tracking or active assignment — then pick the matching budgeting app approach from the lesson.",
      "Install or open your chosen budgeting app and connect or enter one account so real numbers show up.",
      "Check your credit free: look at your score on Credit Karma or Experian and note the top factor hurting it.",
      "If you use Phantom, confirm your seed phrase exists on paper in a safe place — never take a photo of it or type it anywhere.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What is YNAB's budgeting philosophy?", choices: ["Track spending after it happens", "Spend first, save what's left", "Only budget once a year", "Zero-based budgeting — every dollar gets a job before you spend it"], answer: 3, why: "The lesson describes YNAB as zero-based budgeting that forces intentional spending." },
      { q: "Where do you get your free full credit report from all three bureaus?", choices: ["AnnualCreditReport.com", "Any random credit website", "Credit Karma only", "Your bank's marketing page"], answer: 0, why: "The lesson points to AnnualCreditReport.com for a free full report from all 3 bureaus annually." },
      { q: "How must a Phantom seed phrase be stored?", choices: ["In cloud notes", "In a phone photo", "Written on paper and stored safely offline — never digital", "In an email to yourself"], answer: 2, why: "The lesson is explicit: write the seed phrase on paper and store it offline — never digital, never cloud." },
    ],
  },
  "2:4": {
    actionTitle: "Build Your Trading Journal Sheet",
    actionSteps: [
      "Create a sheet with the lesson's journal columns: Date, Pair, Direction, Entry, Stop, Target, Result, Notes — headers in row 1.",
      "Enter 3 practice (paper) trades or past trades you remember, one piece of data per cell.",
      "Add the lesson's formulas: a percentage return column and a running total with =SUM($B$2:B2)-style anchoring.",
      "Make a line chart of the running total so you can see performance at a glance.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What is the lesson's first rule of clean data?", choices: ["Merge cells to save space", "Put several facts in one cell", "Type dates as free text", "One piece of information per cell, headers in row 1"], answer: 3, why: "The lesson's best practices: one piece of information per cell, headers in row 1, dates in date format, no merged cells." },
      { q: "Which formula counts your wins in the lesson?", choices: ["=VLOOKUP", "=COUNTIF(C:C, 'Win')", "=AVERAGE", "=SUM(A1:A10)"], answer: 1, why: "The lesson lists =COUNTIF(C:C, 'Win') for counting wins and uses it to compute win rate." },
      { q: "Which chart does the lesson recommend for running P&L over time?", choices: ["Line chart", "Pie chart", "Scatter plot", "Bar chart of categories"], answer: 0, why: "The lesson says a line chart of running P&L over time immediately shows whether your system is working." },
    ],
  },
  "2:5": {
    actionTitle: "Write One Professional Email That Gets a Reply",
    actionSteps: [
      "Pick a real email you need to send this week (an inquiry, a follow-up, an introduction).",
      "Write a specific, actionable subject line — not 'Hello'.",
      "Draft the body with one purpose, your reason in sentence 1, and exactly one clear call to action.",
      "Add a proper closing and signature (name, title), then file or label one folder in your inbox (Clients, Finance, or Follow-Up) and process 10 old emails: delete, archive, reply, or task.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What should a professional email body contain?", choices: ["No greeting", "One purpose, stated in the first sentence, with one clear call to action", "Only emojis and short texts", "Several unrelated requests"], answer: 1, why: "The lesson's structure: one purpose per email, why you're writing in sentence 1, and one clear ask." },
      { q: "What is the Inbox Zero approach from the lesson?", choices: ["Let the inbox grow until the weekend", "Check email constantly all day", "Process email twice daily; each email gets deleted, archived, answered fast, or turned into a task", "Never delete anything"], answer: 2, why: "The lesson prescribes batching email twice daily and giving every message a delete/archive/reply/task decision." },
      { q: "Which email address does the lesson say to avoid professionally?", choices: ["bigmoneytrader99@hotmail.com", "c.chism@gmail.com", "christopher@myveddconsulting.com", "A name-based address on your own domain"], answer: 0, why: "The lesson contrasts professional addresses with ones like bigmoneytrader99@hotmail.com, which hurt your first impression." },
    ],
  },
  "2:6": {
    actionTitle: "Make One Piece of Content Accessible",
    actionSteps: [
      "Take a post, flyer, or document you have already made (or make a simple one now).",
      "Add one-sentence alt text to every image in it, describing what the image shows.",
      "Check the color contrast: switch any low-contrast or red/green-only signals to a clearer combination.",
      "If it includes a video, turn on captions (YouTube auto-captions or your editor); if not, save a printable PDF version alongside the digital one.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "Why is accessibility often not optional for community programs?", choices: ["It looks nicer", "It is a social media trend", "It makes files smaller", "Many grant funders explicitly require accessible program delivery"], answer: 3, why: "The lesson notes funders like DOL and CDFI explicitly require accessible program delivery as a funding condition." },
      { q: "What does alt text do?", choices: ["Translates the image", "Makes images load faster", "Describes what an image shows in one sentence so screen readers can read it", "Adds a watermark"], answer: 2, why: "The lesson's accessibility basics include adding alt text to every image — one sentence describing what it shows." },
      { q: "How should community programs handle the digital divide?", choices: ["Only use the newest apps", "Offer materials as printable PDFs and choose platforms that work on older phones and slower connections", "Require home broadband", "Assume everyone has a new smartphone"], answer: 1, why: "The lesson says to offer printable PDFs, use platforms that work on older phones and slow connections, and partner with libraries for free internet." },
    ],
  },
  "2:7": {
    actionTitle: "Vet a Remote Job Like a Pro",
    actionSteps: [
      "Find one real remote or freelance listing on a curated board from the lesson (FlexJobs, We Work Remotely, Remote.co, Upwork, or Fiverr).",
      "Run the lesson's red-flag check on it: any request to pay for training or buy equipment upfront fails the listing.",
      "Classify the pay: W-2 or 1099 — and write what that changes about taxes.",
      "If it is 1099, calculate your set-aside on a sample $1,000 payment using the lesson's 25–30% rule and note where you would park it.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What is a red flag for a 'remote job' listing?", choices: ["A written job description", "A video interview", "A listing on FlexJobs", "Being asked to pay for training or buy equipment upfront"], answer: 3, why: "The lesson's red-flag check: legitimate remote employers never ask you to pay for training or buy equipment upfront." },
      { q: "What is different about 1099 income?", choices: ["You owe self-employment tax and must set aside money for quarterly estimated taxes yourself", "Taxes are withheld automatically", "It is tax-free", "Your employer pays both halves of Social Security/Medicare"], answer: 0, why: "With 1099 work nothing is withheld; you owe both halves of Social Security/Medicare (~15.3%) and must self-withhold about 25–30%." },
      { q: "Why does the lesson treat remote-work skill as core to employability?", choices: ["Only tech workers work remotely", "Remote work is a temporary fad", "Distributed work is now permanent and opens opportunity for people facing transportation or geographic barriers", "Office jobs no longer exist"], answer: 2, why: "The lesson says remote and hybrid work are permanent fixtures, and distributed work opens opportunity for people with transportation or geographic constraints." },
    ],
  },
  // ── Course 3: Trading Fundamentals (paper/shadow practice only) ──
  "3:1": {
    actionTitle: "Do the Pip and Lot Math on Paper",
    actionSteps: [
      "Write out EUR/USD = 1.0875 in your own words: which currency is the base, which is the quote, and what the price means.",
      "On paper, calculate: EUR/USD moves from 1.0875 to 1.0925 — how many pips is that?",
      "Using the lesson's lot table, write what 1 pip is worth on a micro, mini, and standard lot.",
      "Note today's time in UTC and mark which sessions are open and when the London–New York overlap falls.",
    ],
    actionMinutes: 15,
    quiz: [
      { q: "In EUR/USD, which currency is the base and which is the quote?", choices: ["USD is base, EUR is quote", "Both are the base", "It changes every hour", "EUR is base, USD is quote"], answer: 3, why: "The first currency in the pair is the base and the second is the quote; EUR/USD = 1.0875 means 1 Euro buys $1.0875." },
      { q: "EUR/USD moves from 1.0875 to 1.0876. How big is the move?", choices: ["100 pips", "1 pip", "0.1 pips", "10 pips"], answer: 1, why: "For most pairs a pip is the 4th decimal place, so 1.0875 to 1.0876 is a 1 pip movement." },
      { q: "When are trading conditions best for most pairs, per the lesson?", choices: ["The London–New York overlap (1 PM – 5 PM UTC)", "The Sydney session", "Weekends", "Only at midnight UTC"], answer: 0, why: "The lesson calls the London–New York overlap the best time to trade for most pairs, with the highest volume and volatility." },
    ],
  },
  "3:2": {
    actionTitle: "Read Real Candles on a Paper Chart",
    actionSteps: [
      "Open any free chart (TradingView) on a pair you follow — paper analysis only, no orders.",
      "Find one green and one red candle and label open, close, high, low, body, and wicks on a screenshot or sketch.",
      "Hunt for one bullish or bearish engulfing pattern near a level price already bounced from, and write why it qualifies.",
      "Write one sentence on what the longest wick you can find is telling you about rejection.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "A green (bullish) candle means what?", choices: ["Volume was high", "Price closed higher than it opened — buyers won", "The market was closed", "Price closed lower than it opened"], answer: 1, why: "The lesson: green candle = close above open, buyers won; red = close below open, sellers won." },
      { q: "What is a bullish engulfing pattern?", choices: ["A candle with no body", "Two small red candles in a row", "A red candle followed by a larger green candle that completely engulfs it", "Any long wick"], answer: 2, why: "The lesson defines bullish engulfing as a red candle followed by a larger green candle that completely engulfs it — a strong reversal signal at support." },
      { q: "A long lower wick at support tells you what?", choices: ["Price tried to go lower but buyers stepped in and rejected it", "Sellers are in full control", "Nothing at all", "The candle is broken"], answer: 0, why: "The lesson says a long lower wick means price dipped and buyers slammed it back up — rejection at that level." },
    ],
  },
  "3:3": {
    actionTitle: "Mark Levels Before Anything Else",
    actionSteps: [
      "Open a Daily chart of one pair — paper analysis only.",
      "Mark the two strongest levels you can find: one support (floor) and one resistance (ceiling), using wick clusters, prior highs/lows, and round numbers.",
      "Find one spot where old resistance became new support (role reversal) and label it.",
      "Mark one bullish and one bearish order block: the last opposite candle before a strong move.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What is support?", choices: ["A ceiling where sellers push price down", "A type of order", "The daily open price", "A floor where buying pressure has historically bounced price upward"], answer: 3, why: "The lesson defines support as a floor where buying pressure historically overcame selling pressure." },
      { q: "What happens when price breaks through old resistance?", choices: ["Volume stops mattering", "The level disappears forever", "That level becomes support — role reversal", "Price always reverses instantly"], answer: 2, why: "The lesson calls role reversal one of the most reliable setups: broken resistance becomes new support." },
      { q: "What is a bullish order block?", choices: ["The first candle of the day", "The last red candle before a strong bullish breakout", "A block of buy orders at a round number", "Any green candle"], answer: 1, why: "The lesson defines a bullish OB as the last red (opposite) candle before a strong bullish move, where banks placed their bulk orders." },
    ],
  },
  "3:4": {
    actionTitle: "Run the 1% Rule on Your Own Numbers",
    actionSteps: [
      "Write your real (or practice) account size and calculate your 1% max risk per trade in dollars.",
      "Take the lesson's math challenge: at 1:3 risk:reward and a 40% win rate over 10 trades risking $50, calculate the net result by hand.",
      "On a paper chart setup, place the stop where the idea is proven wrong (beyond the structure), then use the position size formula to size the trade to your 1%.",
      "Write the 5 worst beginner risk mistakes from the lesson and check any you have done before.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "On a $5,000 account, what is the max risk per trade under the 1% rule?", choices: ["$500", "$250", "$5", "$50"], answer: 3, why: "The lesson's examples: 1% of $5,000 is $50 — never risk more than 1% of the account on a single trade." },
      { q: "At 1:3 R:R with a 40% win rate over 10 trades risking $50, what is the net?", choices: ["+$300", "−$300", "$0", "+$600"], answer: 0, why: "The lesson works it out: 4 wins × $150 = $600, 6 losses × $50 = $300, net +$300 — R:R matters more than win rate." },
      { q: "Where does your stop loss go first?", choices: ["You don't need one if you watch the trade", "Where the dollar loss feels comfortable", "Where the trade idea is proven wrong — based on chart structure", "Exactly 10 pips away every time"], answer: 2, why: "The lesson: set the stop based on structure (beyond the order block or level), then calculate position size to fit the 1% rule — never the reverse." },
    ],
  },
  "3:5": {
    actionTitle: "Trace a Liquidity Sweep on a Real Chart",
    actionSteps: [
      "Open an H1 chart of a pair you follow — paper analysis only.",
      "Find a recent Asian-session range and mark its high and low (the Accumulation box).",
      "Look for a spike through one edge of that range that quickly reversed — label it Manipulation (the liquidity grab) and the move that followed as Distribution.",
      "Mark one fair value gap on the chart: the 3-candle imbalance zone price may return to fill.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "Why do institutions engineer price through obvious levels before reversing?", choices: ["To confuse chart software", "To increase volatility for fun", "Because retail traders ask them to", "To collect the stop-loss orders (liquidity) sitting beyond those levels"], answer: 3, why: "The lesson explains institutions hunt the liquidity pooled in retail stop losses above highs and below lows, then reverse." },
      { q: "What is a Fair Value Gap?", choices: ["The spread charged by a broker", "A 3-candle imbalance where price moved so fast a range was never properly traded", "A gap in your journal", "A weekend price gap"], answer: 1, why: "An FVG is a 3-candle pattern where rapid institutional movement left an imbalance price often returns to fill." },
      { q: "What does AMD stand for in ICT?", choices: ["Accumulation, Manipulation, Distribution", "Average, Median, Deviation", "Entry, Management, Done", "Asia, Madrid, Denver"], answer: 0, why: "The lesson's real trade example walks through AMD: Accumulation (range), Manipulation (liquidity grab), Distribution (the real move)." },
    ],
  },
  "3:6": {
    actionTitle: "Feel the Drawdown Math",
    actionSteps: [
      "By hand, fill in the recovery table: what gain is needed to recover from a 10%, 25%, 50%, and 75% loss?",
      "Using a $10,000 paper account, 1% risk, and a 20-pip stop, work the lesson's position sizing formula start to finish.",
      "Write your personal max risk per trade (1% or 2%) and what 10 straight losses would cost you at that size.",
      "Write one sentence: why is position size derived from the stop — never picked first?",
    ],
    actionMinutes: 15,
    quiz: [
      { q: "You lose 50% of your account. What gain do you need just to break even?", choices: ["75%", "100%", "25%", "50%"], answer: 1, why: "The lesson's drawdown math: a 50% loss requires a 100% gain to recover — losses compound against you." },
      { q: "What determines your position size?", choices: ["How the last trade went", "How confident you feel", "Your stop distance and account size — never pick a size first", "The pair you trade"], answer: 2, why: "The lesson: the stop distance and account size determine position size — never pick a position size first and figure out the stop later." },
      { q: "Why risk only 1–2% per trade?", choices: ["So 10 consecutive losses cost 10–20% of the account, not a wipeout", "It guarantees profits", "Brokers require it", "It makes every trade win"], answer: 0, why: "The lesson says 1–2% risk means a rare 10-loss streak costs 10–20% instead of ending the account — staying in the game is the goal." },
    ],
  },
  "3:7": {
    actionTitle: "Write Your First Trading Plan",
    actionSteps: [
      "Write your plan's markets and timeframes: pick 1–2 instruments to specialize in and your analysis + entry timeframes.",
      "Write specific setup criteria — the exact conditions that must be true before a paper entry, not 'looks good'.",
      "Write your risk rules: risk per trade, max daily and weekly loss limits that stop you, and your position sizing rule.",
      "Add your testing path from the lesson: backtest the criteria, then paper trade 30–50 trades, then review weekly and refine one variable at a time.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "Why must a trading plan be written down?", choices: ["Brokers require it", "It looks professional", "It guarantees the plan works", "A written plan removes in-the-moment emotional decision-making"], answer: 3, why: "The lesson says a written plan referenced before every session removes emotional decision-making in the moment." },
      { q: "Which is NOT a core component the lesson requires in a plan?", choices: ["A journal requirement", "Specific setup criteria", "A prediction of next month's prices", "Risk per trade and daily/weekly loss limits"], answer: 2, why: "The lesson's components are markets, timeframes, setup criteria, risk limits, position sizing, and journaling — price predictions are not a plan component." },
      { q: "Before risking real capital, what does the lesson require?", choices: ["A mentor's permission", "Backtest the criteria and paper trade the plan for at least 30–50 trades", "Nothing — start small and live", "One winning week"], answer: 1, why: "The lesson's testing path: backtest against historical charts, paper trade 30–50 trades, review the journal weekly, refine one variable at a time." },
    ],
  },
  // ── Course 4: Personal Finance Foundations ──
  "4:1": {
    actionTitle: "Name Your Money Pattern",
    actionSteps: [
      "Read the lesson's scarcity signs list and honestly check every one that matches you right now.",
      "Write about a recent money decision you made from fear, and what the same decision looks like from opportunity instead.",
      "Write one abundance-based action you can take this week (learn a skill, track your money, ask a question) — small and real.",
      "Write one sentence naming the generational pattern you are choosing to break.",
    ],
    actionMinutes: 15,
    quiz: [
      { q: "Why does this course start with mindset instead of budgets?", choices: ["Budgets don't matter", "Mindset is easier to teach", "Credit scores come later in life", "The numbers don't change until the thinking does — mindset determines behavior first"], answer: 3, why: "The lesson opens with the principle that mindset determines financial behavior before numbers ever matter." },
      { q: "Which is a sign of scarcity thinking from the lesson?", choices: ["Avoiding looking at bank balances", "Tracking your balances weekly", "Building an emergency fund", "Asking for a raise"], answer: 0, why: "Avoiding looking at bank balances is one of the lesson's listed signs of scarcity thinking." },
      { q: "What does the abundance mindset say about money?", choices: ["Only lucky people get money", "Money is fixed and someone must lose for you to gain", "Money is a tool and follows value creation", "Spend freely and ignore reality"], answer: 2, why: "The lesson defines abundance thinking as money being a tool that follows value creation — decisions made from opportunity rather than fear." },
    ],
  },
  "4:2": {
    actionTitle: "Build Your Real Budget",
    actionSteps: [
      "Write your actual monthly take-home income at the top of a page or sheet.",
      "Sort last month's spending into Needs, Wants, and Savings/Debt, then calculate your real 50/30/20 percentages.",
      "Rebuild it zero-based: assign every dollar a job until income minus assignments equals $0.",
      "Set your first emergency-fund move: open or choose a high-yield savings account and schedule your first transfer toward the $1,000 starter fund.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "In the 50/30/20 framework, what does the 20% cover?", choices: ["Wants like dining out", "Needs like rent", "Taxes", "Savings and debt payoff"], answer: 3, why: "The lesson assigns 50% needs, 30% wants, and 20% to savings and debt payoff — a framework to adapt, not a law." },
      { q: "What makes a budget 'zero-based'?", choices: ["You have zero savings", "Every dollar is assigned a purpose before the month starts, so income minus assignments equals $0", "You only budget in January", "You spend $0 all month"], answer: 1, why: "Zero-based budgeting assigns every dollar a job before the month starts — the lesson's $3,200 example assigns all $3,200." },
      { q: "What comes before investing or extra debt payoff, per the lesson?", choices: ["A $1,000 starter emergency fund", "A new credit card", "A brokerage account", "A car upgrade"], answer: 0, why: "The lesson calls the emergency fund non-negotiable: build the $1,000 starter fund first so a setback doesn't become debt." },
    ],
  },
  "4:3": {
    actionTitle: "Read Your Own Credit Picture",
    actionSteps: [
      "Pull your free credit score (Credit Karma or Experian) and write it down with today's date.",
      "Calculate your credit utilization: total card balances divided by total limits — write the percentage.",
      "Set up autopay for at least the minimum on every card you hold, so a 30-day late can never happen by accident.",
      "Check the age of your oldest account and write a note to your future self: do not close it.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What is the single biggest FICO factor, and its weight?", choices: ["Length of history, 15%", "Payment history, 35%", "New credit, 10%", "Credit mix, 10%"], answer: 1, why: "The lesson: payment history is 35% of your score — one 30-day late payment can drop it 100 points." },
      { q: "Your limit is $5,000 and your balance is $4,500. What is your utilization and what should you do?", choices: ["Utilization doesn't affect scores", "10% — you're fine", "90% — pay it down toward under 30%, ideally under 10%", "45% — open another card"], answer: 2, why: "$4,500 of $5,000 is 90% utilization; the lesson says keep it under 30% (ideal under 10%) and shows paying down to $500 can lift a score 50–80 points in 30 days." },
      { q: "Why shouldn't you close your oldest credit card?", choices: ["Length of credit history counts toward your score", "Stores dislike it", "Old cards have lower fees", "It is illegal"], answer: 0, why: "Length of credit history is 15% of the FICO score, so the lesson advises keeping old accounts open." },
    ],
  },
  "4:4": {
    actionTitle: "Build Your Debt Attack List",
    actionSteps: [
      "List every debt you owe: balance, interest rate, and minimum payment — no judgment, just the numbers.",
      "Label each one good debt or bad debt using the lesson's test (builds an asset vs. depreciating, high-interest).",
      "Order the bad debts twice: once snowball (smallest balance first) and once avalanche (highest rate first).",
      "Pick the method that fits your motivation, write your extra-payment target for debt #1, and script the 2-minute call to ask that creditor for a lower APR.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What is the difference between the snowball and avalanche methods?", choices: ["Snowball pays highest rate first; avalanche pays smallest balance first", "They are the same method", "Snowball ignores minimum payments", "Snowball pays smallest balance first for quick wins; avalanche pays highest rate first to minimize total interest"], answer: 3, why: "The lesson: snowball = smallest balance first (psychology and momentum); avalanche = highest interest rate first (math — least total interest)." },
      { q: "Which is 'bad debt' by the lesson's definition?", choices: ["Federal student loans for a degree that raises earning power", "A mortgage on an appreciating home", "A high-interest credit card financing consumer goods", "A business loan generating revenue"], answer: 2, why: "Bad debt finances depreciating purchases or carries a high rate with no asset behind it — credit cards and payday loans are the lesson's examples." },
      { q: "What can a short call to a creditor sometimes achieve?", choices: ["A higher credit limit only", "A lower APR or a hardship program with reduced rates or paused payments", "Nothing — creditors never negotiate", "Automatic debt forgiveness"], answer: 1, why: "The lesson says creditors would rather get paid something than nothing: hardship programs exist, and a 2-minute call asking for a lower rate sometimes cuts it in half." },
    ],
  },
  "4:5": {
    actionTitle: "Run Your Retirement Order of Operations",
    actionSteps: [
      "If you have a 401(k), check your contribution percentage and whether you are capturing the FULL employer match — write the gap if there is one.",
      "List any debts above ~7–8% interest — per the lesson's order, those come before extra investing.",
      "Write your emergency fund status (starter $1,000 / full 3–6 months) and which step of the order you are actually on.",
      "Do the lesson's math on your age: write what $200/month at 8% becomes by 65 starting now versus starting 10 years later (use the lesson's figures as your guide).",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What is step 1 of the lesson's order of operations?", choices: ["Max out a Roth IRA", "Open a taxable brokerage account", "Pay off your mortgage", "Contribute to your 401(k) up to the full employer match"], answer: 3, why: "The order starts with capturing the full employer match — the lesson calls it free money." },
      { q: "What does the lesson's example show about starting at 25 vs 35?", choices: ["$200/month at 8% grows to roughly $622,000 from age 25 but only about $272,000 from 35 — time beats timing", "Starting later is better because you earn more", "The difference is a few thousand dollars", "Age doesn't matter, only the amount"], answer: 0, why: "The lesson's compound-growth example shows a 10-year delay costs over half the ending value — starting early beats picking the perfect investment." },
      { q: "What is the lesson's default investment recommendation for most people?", choices: ["Keeping cash under the mattress", "Picking individual hot stocks", "A low-cost S&P 500 index fund", "Day trading"], answer: 2, why: "The lesson calls a low-cost index fund the highest-probability path, noting even most professional managers underperform simple index funds over 10+ years." },
    ],
  },
  "4:6": {
    actionTitle: "Do Your Coverage Checklist",
    actionSteps: [
      "Go through the lesson's essential checklist against your real life: health, auto liability, renters/homeowners — mark covered, under-covered, or missing.",
      "For each coverage you have, find the actual limit or deductible and write it down (auto liability vs. your state minimum, for example).",
      "List anything you are paying for that the lesson says to skip (extended warranties, credit insurance add-ons) and what self-insuring that risk would look like.",
      "If you have dependents, price the idea, not the product: how much term life coverage would your family actually need for a year?",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What is insurance, by the lesson's definition?", choices: ["An investment that should make you money", "A legal requirement with no other purpose", "A savings account", "Risk transfer — protection so one bad event doesn't wipe out what you've built"], answer: 3, why: "The lesson: insurance transfers catastrophic, low-probability risk to a company that pools it — it is not designed to make you money." },
      { q: "What is the test for whether you need a type of coverage?", choices: ["Whether it is on sale", "Could this event bankrupt me or derail my goals if it happened tomorrow?", "Whether the premium is under $20", "Whether your friends have it"], answer: 1, why: "The lesson's test: if the event could bankrupt you, insure it; if it's a minor cost, self-insure by saving instead." },
      { q: "Which coverage approach does the lesson recommend for protecting dependents on a budget?", choices: ["Term life — buy cheap term and invest the difference", "Whole life insurance", "No life insurance at all", "Credit-card life insurance"], answer: 0, why: "The lesson lists whole life under 'what to skip' for most people and calls term life the efficient way to protect dependents on a budget." },
    ],
  },
  // ── Course 5: Blockchain & Web3 Essentials ──
  "5:1": {
    actionTitle: "Trace a Block by Hand",
    actionSteps: [
      "On paper, walk one pretend transaction through the lesson's 6 steps: initiated, broadcast, validated, grouped into a block, linked to the chain, updated on every node.",
      "Write one sentence: what would it take to alter an old block, and why does the chain design make that impractical?",
      "Make a two-column comparison of Proof of Work vs Proof of Stake using the lesson (who validates, energy, speed).",
      "Write why VEDD chose Solana, in the lesson's own three reasons.",
    ],
    actionMinutes: 15,
    quiz: [
      { q: "What problem does blockchain solve?", choices: ["It makes banks faster", "It removes the need for trusted intermediaries by keeping a decentralized ledger maintained by thousands of computers", "It hides all transactions", "Slow internet"], answer: 1, why: "The lesson: blockchain is a decentralized ledger maintained simultaneously by thousands of computers — no single entity controls it." },
      { q: "How does Proof of Stake differ from Proof of Work?", choices: ["They are identical", "PoS uses more electricity", "PoS validators stake crypto as collateral instead of solving math problems — more efficient and faster", "PoS has no validators"], answer: 2, why: "The lesson contrasts Bitcoin's energy-heavy mining with staking on Ethereum and Solana, which is dramatically more energy efficient and faster." },
      { q: "Why does VEDD operate on Solana, per the lesson?", choices: ["Fees are fractions of a cent, confirmations are under a second, and it supports smart contracts for automated trading", "It is the oldest chain", "It never has outages", "It is owned by VEDD"], answer: 0, why: "The lesson lists Solana's fraction-of-a-cent fees, sub-second confirmations, and smart contract capability as VEDD's reasons." },
    ],
  },
  "5:2": {
    actionTitle: "Set Up (or Audit) Your Wallet Safely",
    actionSteps: [
      "If you don't have Phantom: install it only from phantom.app, create a wallet, and write the 12-word seed phrase on paper — never type it into anything else.",
      "If you already have a wallet: audit it against the lesson's mistake list (seed stored digitally? one wallet for everything? unlimited approvals?).",
      "Decide your split: which wallet is your hot trading wallet and where would cold storage live — write the plan down.",
      "Write the rule on your paper backup: who should NEVER be given the seed phrase, including anyone claiming to be support.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What does a crypto wallet actually store?", choices: ["Your coins, inside the app", "Your bank login", "Copies of every transaction ever made", "The keys that prove you own crypto on the blockchain"], answer: 3, why: "The lesson: a wallet stores keys, not crypto — your crypto always lives on the blockchain; the seed phrase can regenerate your private key." },
      { q: "What is the lesson's security principle for wallet types?", choices: ["Share one wallet with family", "Keep everything in one exchange account", "Hot wallet for daily transactions, cold wallet for savings", "Paper wallets for daily spending"], answer: 2, why: "The lesson's principle: hot wallets for daily transactions, cold (offline) wallets like Ledger or Trezor for savings." },
      { q: "Which is a common wallet security mistake from the lesson?", choices: ["Verifying the recipient address before sending", "Storing your seed phrase in a text file, email, or photo", "Using a dedicated trading wallet", "Setting a device password"], answer: 1, why: "The lesson lists storing the seed phrase digitally as a top mistake — seed phrases belong on paper, offline." },
    ],
  },
  "5:3": {
    actionTitle: "Map a DeFi Swap Before You'd Ever Make One",
    actionSteps: [
      "On paper, trace a SOL → USDC swap through Jupiter: what does the aggregator check, and what do you receive?",
      "List the 4 core DeFi products from the lesson and write one plain-language sentence on what each does.",
      "For each of the lesson's DeFi risks (smart contract, liquidation, impermanent loss, rug pull), write the situation where it would bite.",
      "Write the question you would ask before using any DeFi protocol: what code risk and exit risk am I accepting?",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What is a smart contract?", choices: ["A lawyer-written PDF", "A chat support agent", "A type of wallet", "Self-executing code on the blockchain that enforces an agreement without human intermediaries"], answer: 3, why: "The lesson defines DeFi as financial services run by smart contracts — self-executing code — instead of banks." },
      { q: "How does Jupiter get you a good swap price?", choices: ["It queries all Solana DEXs simultaneously and routes your trade at the best price in a single transaction", "It owns all the tokens", "It waits a day for prices to settle", "It sets prices itself"], answer: 0, why: "The lesson explains Jupiter aggregates Solana DEXs, finds the best route (including multi-hop), and executes in one transaction — the infrastructure VEDD's engine uses." },
      { q: "Which is NOT a DeFi risk named in the lesson?", choices: ["Rug pulls", "Smart contract bugs draining funds", "FDIC insurance expiring", "Liquidation when collateral drops"], answer: 2, why: "The lesson's risk list is smart contract risk, liquidation risk, impermanent loss, and rug pulls — DeFi has no FDIC insurance." },
    ],
  },
  "5:4": {
    actionTitle: "Verify a Real Trade on Solscan",
    actionSteps: [
      "Open Solscan.io and find any recent Solana transaction (a trending or sample one is fine — no wallet needed).",
      "Identify and write down: the signature, the fee paid in SOL, the accounts involved, and the instruction type (swap, transfer).",
      "Compare the fee you found with the lesson's average Solana transaction cost of about $0.00025.",
      "Write the 5 layers of VEDD's Solana architecture from the lesson and match the explorer evidence to the layer it proves (execution is publicly verifiable).",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What makes Solana suited to active trading, per the lesson?", choices: ["~15 TPS like Ethereum", "It charges $5–50 per transaction", "It only processes trades during market hours", "Around 65,000 TPS theoretical max, ~400ms block times, and fees around $0.00025"], answer: 3, why: "The lesson cites ~65,000 TPS, sub-second confirmation, and fraction-of-a-cent average cost — versus Ethereum's ~15 TPS and $5–50 fees." },
      { q: "What does a Solana transaction record on an explorer show?", choices: ["The owner's name and address", "Signature, timestamp, fee, accounts involved, instructions, and pre/post balances", "Nothing — Solana is private", "Only the amount"], answer: 1, why: "The lesson lists exactly those fields on Solscan or the official explorer — which is how every VEDD trade can be verified." },
      { q: "Which pair does VEDD primarily trade, per the lesson?", choices: ["SOL/USDC — the most liquid Solana pairs", "DOGE/USDT", "Random new tokens", "NFT pairs"], answer: 0, why: "The lesson says VEDD trades primarily SOL/USDC pairs, the most liquid on Solana, with USDC and USDT as the ecosystem's stablecoins." },
    ],
  },
  "5:5": {
    actionTitle: "Score a Token Like an Analyst",
    actionSteps: [
      "Pick any token you have heard of (research only — do not buy anything).",
      "Fill the lesson's economics checklist for it: total supply, circulating supply, market cap (price × circulating supply), utility, distribution, emission schedule.",
      "Write which scam pattern from the lesson (rug pull, honeypot, pump and dump, fake airdrop, copycat) its marketing most resembles — or 'none' with your evidence.",
      "Write one sentence: is it fungible or non-fungible, and what proves it?",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What makes a token 'fungible'?", choices: ["It has a picture attached", "Every unit is identical and interchangeable — 1 SOL = 1 SOL", "Only one exists", "It is brand new"], answer: 1, why: "The lesson: fungible tokens are interchangeable like dollars; NFTs are each unique." },
      { q: "How is market cap calculated?", choices: ["Supply ÷ price", "Price × total supply ever", "Price × circulating supply", "Price + trading volume"], answer: 2, why: "The lesson's token economics list defines market cap as price × circulating supply." },
      { q: "What is a honeypot token?", choices: ["A token that can be bought but not sold, coded into the contract", "A token with high staking rewards", "A savings product", "A token backed by honey"], answer: 0, why: "The lesson lists honeypots among common scams: the token can be bought but not sold." },
    ],
  },
  "5:6": {
    actionTitle: "Start Your 30-Day Web3 Checklist",
    actionSteps: [
      "Write out the lesson's Week 1 setup list as your own checklist with dates: install Phantom from the official site, seed phrase on paper, connect account, small test amount only if you choose to fund at all.",
      "Complete the lesson's security checklist line by line and mark anything unfinished as a blocker — no real funds until it is complete.",
      "Do the Week 2 explorer task now: look up any transaction on Solscan and read its fields.",
      "Write your paper trading commitment from the lesson: at least 50 paper trades with documented results before ever activating live trading.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What is the first item on the lesson's security checklist mindset?", choices: ["Fund the wallet heavily", "Share your address publicly for airdrops", "Skip 2FA for convenience", "Seed phrase stored on paper, offline, in a secure location — no shortcuts on security"], answer: 3, why: "The lesson's checklist starts with the seed phrase on paper offline and warns: no shortcuts on security — one mistake can be permanent." },
      { q: "How many paper trades does the lesson recommend before live trading?", choices: ["None — paper trading is optional", "5", "At least 50, with documented results", "10"], answer: 2, why: "The lesson recommends completing at least 50 paper trades with documented results before activating live trading." },
      { q: "What does VEDD's paper trading let you do?", choices: ["Skip learning the workflow", "Execute simulated trades against real live prices and track win rate, average R, and drawdown with zero capital risk", "Guarantee live results", "Trade with real money safely"], answer: 1, why: "The lesson describes paper trading as simulated trades against real prices — the full workflow with zero real capital at risk." },
    ],
  },
  "5:7": {
    actionTitle: "Work the Impermanent Loss Example",
    actionSteps: [
      "On paper, set up the lesson's pool: you deposit equal value of two tokens (for example $500 SOL + $500 USDC).",
      "Now move one token's price up 50% in your scenario and write what happens to your pool position's balance mix versus simply holding both tokens.",
      "Write the definition of impermanent loss in your own words and when it becomes a real, locked-in loss.",
      "Write the lesson's borrowing warning as your own rule: what happens to collateral in a price drop, and what 'never over-borrow' means in numbers for the lesson's $1,000 example.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What is impermanent loss?", choices: ["A fee charged by the pool", "Losing your seed phrase", "A temporary website outage", "Ending up with less total value than if you had simply held both tokens, when their price ratio shifts after you deposit"], answer: 3, why: "The lesson defines impermanent loss as the pool position underperforming simply holding, when the price ratio between the two tokens shifts." },
      { q: "In the lesson's lending example, what happens if your collateral's price drops too far?", choices: ["The protocol automatically liquidates your collateral to protect lenders", "The protocol warns you for a month", "Your loan is forgiven", "Nothing changes"], answer: 0, why: "The lesson's Aave/Compound example: deposit $1,000 of ETH, borrow ~70–80% against it, and a sharp drop triggers automatic liquidation." },
      { q: "What is staking, per the lesson?", choices: ["A type of loan", "Gambling on price direction", "Locking up tokens to help validate transactions and earning yield for providing network security", "Selling tokens slowly"], answer: 2, why: "The lesson: staking locks tokens to validate transactions on chains like Solana or Ethereum — the yield pays for a real service, network security." },
    ],
  },
  "5:8": {
    actionTitle: "Audit an NFT Listing Like a Skeptic",
    actionSteps: [
      "Find any NFT listing or mint page (research only — do not connect a wallet or sign anything).",
      "Write what the token actually proves and where the underlying file lives (on-chain vs. off-chain like IPFS).",
      "Write one sentence: does buying it transfer copyright? Use the lesson to answer, not the project's marketing.",
      "Run the lesson's scam checks on the project: is the link from the verified official account, is the team anonymous with unrealistic promises, does anything push you to sign urgently?",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "Buying an NFT usually transfers what?", choices: ["Copyright to the artwork", "The artist's other works", "A share of the company", "A token proving you own that specific instance on the blockchain"], answer: 3, why: "The lesson: buying an NFT transfers the token proving ownership of that instance — it does not automatically transfer copyright." },
      { q: "Which is a real NFT use case from the lesson beyond art?", choices: ["Replacing bank accounts", "Counterfeit-proof event tickets and membership/access passes", "Avoiding all fees", "Printing money"], answer: 1, why: "The lesson lists tickets that can't be counterfeited, proof of ownership, and membership/access passes as real use cases." },
      { q: "What is a 'wallet drainer'?", choices: ["A malicious link disguised as a free mint or airdrop that, once you connect and sign, authorizes draining your wallet", "A battery-heavy app", "A hardware wallet brand", "A gas fee"], answer: 0, why: "The lesson warns wallet drainers disguise themselves as free mints or airdrops — never connect or sign from an unverified link." },
    ],
  },
  // ── Course 6: Math & Data for Trading (paper practice only) ──
  "6:1": {
    actionTitle: "Do the Trading Math by Hand",
    actionSteps: [
      "Calculate the percentage change: SOL from $100 to $115, then your account from $500 to $450. Show the formula both times.",
      "Work the lesson's trade: entry $100, stop $95, target $115 — write the risk, the reward, and the R:R.",
      "Size it: $1,000 account, 1% risk, $5 stop distance — calculate the position size using the lesson's formula.",
      "Write the breakeven win rate for a 3:1 strategy and check it against the lesson's numbers.",
    ],
    actionMinutes: 15,
    quiz: [
      { q: "What is the percentage change formula?", choices: ["New ÷ Old", "(New − Old) ÷ Old × 100", "New − Old", "(Old − New) ÷ New × 100"], answer: 1, why: "The lesson's formula: percentage change = (New Value − Old Value) ÷ Old Value × 100." },
      { q: "Entry $100, stop $95, take profit $115. What is the R:R?", choices: ["5:1", "1:1", "3:1", "2:1"], answer: 2, why: "Risk is $5 and reward is $15, so R:R = 15/5 = 3:1 — the lesson's worked example." },
      { q: "With a $1,000 account, 1% risk, and a $5 stop distance, what is the position size?", choices: ["2 coins", "20 coins", "10 coins", "0.5 coins"], answer: 0, why: "Position size = (Account × Risk%) ÷ Stop Distance = $10 ÷ $5 = 2 coins — if it loses, you lose exactly $10 (1%)." },
    ],
  },
  "6:2": {
    actionTitle: "Annotate a Chart Like Data",
    actionSteps: [
      "Open a paper chart and pick 3 candles: label each one's open, high, low, close, and who won (buyers or sellers).",
      "Draw one support and one resistance level where price bounced or rejected at least twice.",
      "Find a spot where a broken level flipped roles — support became resistance or the reverse — and label it.",
      "Check volume on the biggest move you can see: did high or low volume confirm it, per the lesson's rule?",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What do a candle's wicks show?", choices: ["The trading volume", "The next day's prices", "Broker fees", "Rejected extremes — where one side pushed price but lost"], answer: 3, why: "The lesson: the body shows open vs close; wicks show rejection zones where one side pushed but lost." },
      { q: "What happens to support and resistance once broken?", choices: ["They only work once", "They vanish", "They flip roles — support becomes resistance and resistance becomes support", "They double in strength"], answer: 2, why: "The lesson's key concept: once broken, support becomes resistance and resistance becomes support." },
      { q: "What does the lesson say about breakouts on low volume?", choices: ["Volume doesn't matter", "Never trade a breakout without confirming volume — low-volume breakouts fail", "Low volume means institutions are buying", "They are the strongest"], answer: 1, why: "The lesson's rule: price tells you what happened, volume tells you how convincing it was — never trust a low-volume breakout." },
    ],
  },
  "6:3": {
    actionTitle: "Calculate a Strategy's Expected Value",
    actionSteps: [
      "Work the lesson's EV example by hand: 45% win rate, $150 average win, 55% loss rate, $50 average loss.",
      "Invent a second paper strategy with a win rate under 50% but bigger wins, and calculate whether its EV is positive.",
      "Calculate the probability of 5 straight losses for a strategy with a 40% loss rate, showing the multiplication.",
      "Write your stats system columns from the lesson (date, pair, entry, stop, target, exit, R, session, setup type) as the header row of a new sheet.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What is the EV of the lesson's example strategy (45% win rate, $150 avg win, 55% loss rate, $50 avg loss)?", choices: ["−$40 per trade", "$0", "+$95 per trade", "+$40 per trade"], answer: 3, why: "EV = (0.45 × $150) − (0.55 × $50) = $67.50 − $27.50 = +$40 per trade — it loses more often than it wins yet is profitable." },
      { q: "Why do professionals focus on R:R instead of win rate?", choices: ["A strategy can lose more often than it wins and still be profitable if wins are bigger", "Win rate is impossible to measure", "R:R is easier to say", "Win rate never matters at all"], answer: 0, why: "The lesson's core point: expected value over many trades — not single outcomes or raw win rate — decides profitability." },
      { q: "After how many trades does the lesson say to calculate your per-setup stats?", choices: ["Never — trust your memory", "After 5 trades", "After 50 trades", "After every single trade"], answer: 2, why: "The lesson: after 50 trades, calculate win rate per setup type, average R per session, max drawdown, and consistency." },
    ],
  },
  "6:4": {
    actionTitle: "Start Your Real Journal Today",
    actionSteps: [
      "Build the lesson's journal in Google Sheets with all columns: Date, Pair, Direction, Entry, Stop, Target, Exit, Result ($), Result (R), Setup Type, Session, Emotion (1–5), Notes.",
      "Enter one paper trade (real or practice) and calculate its R with the lesson's formula: (Exit − Entry) ÷ (Entry − Stop).",
      "Write the full notes entry for it: why you entered, the structure, whether you followed your rules, your emotional state, what you'd do differently.",
      "Put a recurring 30-minute Sunday review on your calendar and write the 5 review steps from the lesson as its agenda.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "Entered at $100, stop $95, exited at $112. What is the result in R?", choices: ["+1.2R", "+12R", "−2.4R", "+2.4R"], answer: 3, why: "R = (Exit − Entry) ÷ (Entry − Stop) = (112−100) ÷ (100−95) = 12 ÷ 5 = +2.4R." },
      { q: "Why does the journal have an Emotion column and a detailed Notes column?", choices: ["Brokers require it", "The notes capture why you entered and your emotional state — patterns in your mistakes are where the real growth happens", "To make the sheet look full", "For entertainment"], answer: 1, why: "The lesson: the notes column is where real growth happens — mistake patterns like entering too early at the London open only show up there." },
      { q: "In the weekly review, what is a 'good loss' versus a 'bad loss'?", choices: ["A bad loss came from breaking your rules; a good loss came from a valid setup that simply didn't work", "Good losses are small in dollars", "All losses are bad", "Good losses happen on weekends"], answer: 0, why: "The lesson's review step: separate losses from valid setups that didn't work from losses caused by breaking your own rules." },
    ],
  },
  "6:5": {
    actionTitle: "Automate One Piece of Your Journal",
    actionSteps: [
      "In your journal sheet, add the lesson's formulas: =IF to label Win/Loss, =COUNTIF to count wins, and the win-rate formula.",
      "Add =SUMIF and =AVERAGEIF so the sheet totals profit from winning trades and your average win automatically.",
      "Read the lesson's Python example (yfinance download of SOL-USD) and write, in plain words, what each line does — no computer needed.",
      "Write one sentence for each VEDD API from the lesson (Jupiter, Helius, OpenAI): what job it does.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What does =SUMIF(G:G,'Win',F:F) do in the lesson?", choices: ["Averages every result", "Totals profit from winning trades only", "Sorts the journal", "Counts all trades"], answer: 1, why: "The lesson lists =SUMIF(G:G,'Win',F:F) as totaling profit from winning trades only — formulas are your first code." },
      { q: "What is Python's role in finance, per the lesson?", choices: ["It is a type of chart", "It is only for building websites", "It is the dominant language for financial analysis, backtesting, and AI/ML", "It replaces spreadsheets entirely"], answer: 2, why: "The lesson calls Python the standard language for financial analysis and backtesting, with free learning resources like Automate the Boring Stuff." },
      { q: "What is an API?", choices: ["A way for programs to talk to each other — send a request, receive data back", "A trading strategy", "A password manager", "A chart pattern"], answer: 0, why: "The lesson: an API lets programs talk to each other — VEDD uses the Jupiter API for swaps, Helius for Solana data, and OpenAI for analysis." },
    ],
  },
  "6:6": {
    actionTitle: "Catch the Gambler's Fallacy in Yourself",
    actionSteps: [
      "Work the lesson's EV example: 40% win rate, $150 average win, 60% loss rate, $50 average loss — is it profitable long-term?",
      "Flip a coin 20 times, record the streaks, and note the longest run of the same result — did the coin 'owe' you the other side?",
      "Write the Gambler's Fallacy in your own words and one trading situation where it could trick you.",
      "Write your sample-size rule from the lesson: how many trades before you trust a win rate, and why 7-out-of-10 proves nothing.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "A strategy wins 40% for $150 average and loses 60% for $50 average. What is its EV?", choices: ["−$30 per trade", "$0", "+$90 per trade", "+$30 per trade"], answer: 3, why: "EV = (0.40 × $150) − (0.60 × $50) = $60 − $30 = +$30 per trade — profitable long-term even though it loses more often than it wins." },
      { q: "You've flipped tails 5 times in a row. What is the chance the next flip is heads?", choices: ["100%", "Higher than 50% — heads is due", "Still 50/50 — the coin has no memory", "Lower than 50%"], answer: 2, why: "That belief is the Gambler's Fallacy from the lesson: independent past outcomes do not affect the next independent outcome." },
      { q: "Why can't you trust a 70% win rate over 10 trades?", choices: ["Win rates change daily", "10 trades is far too small a sample — chance alone can produce it; professionals want at least ~100 data points", "Only losses count", "70% is too low"], answer: 1, why: "The lesson's sample-size rule: small samples produce misleading win rates purely by chance; ~100 trades are needed before trusting the number." },
    ],
  },
  "6:7": {
    actionTitle: "Draft Your Fintech Portfolio Plan",
    actionSteps: [
      "Pick one fintech role from the lesson (quantitative analyst, data engineer, backend developer, product manager) and write what it actually does day to day.",
      "Map the lesson's entry skills (SQL, Python, statistics, domain knowledge) against yourself: strong, some, or none yet.",
      "Choose one free resource from the lesson (Khan Academy, freeCodeCamp, Kaggle) and write the first course or exercise you'll do.",
      "Sketch one portfolio project from the lesson's ideas — a spreadsheet backtester or a public-dataset analysis with 3 insights — and write its one-paragraph plan.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What are the real entry skills for fintech, per the lesson?", choices: ["A finance degree only", "Memorized ticker symbols", "Sales experience", "SQL, Python, and statistics — plus domain knowledge of how markets actually work"], answer: 3, why: "The lesson: fintech careers don't require a finance degree — SQL, Python, statistics, and market domain knowledge are the in-demand entry skills." },
      { q: "What do fintech employers care about most, per the lesson?", choices: ["Demonstrated projects — a small portfolio of documented work on GitHub often matters more than credentials alone", "Only prestigious credentials", "Years of experience only", "A perfect GPA"], answer: 0, why: "The lesson says employers care more about demonstrated projects than credentials alone, and a documented GitHub portfolio often matters more." },
      { q: "Which is a portfolio project idea from the lesson?", choices: ["Listing courses you plan to take", "Copying someone else's trades", "Building a spreadsheet backtester for a simple strategy and documenting your findings", "Buying a certificate template"], answer: 2, why: "The lesson suggests exactly that: a spreadsheet backtester with documented findings, or a public-dataset analysis written up with 3 insights." },
    ],
  },
  // ── Course 7: AI Ethics & Responsible Finance ──
  "7:1": {
    actionTitle: "Hunt for the Proxy Variable",
    actionSteps: [
      "Pick one financial decision an algorithm makes about people (loan approval, credit limit, insurance premium, fraud flag).",
      "Write 3 data points that system probably uses, and circle any that could act as a proxy for race, gender, or income (ZIP code, school, social network).",
      "Write how bias could enter through each of the lesson's paths: training data, proxy variables, feedback loops.",
      "Write your 3-part response plan from the lesson: recognize it, know how to challenge it, and what you'd require from a system you build.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What is proxy variable bias?", choices: ["A variable that is openly racist", "A slow database", "A backup variable", "An AI that avoids race but uses correlates like ZIP code or school that produce the same discriminatory result"], answer: 3, why: "The lesson: an AI told not to use race can still discriminate through proxies like ZIP code that correlate strongly with race." },
      { q: "What did the Apple Card case show, per the lesson?", choices: ["It proved algorithms are always fair", "Its algorithm offered significantly lower credit limits to women than men with similar financial profiles", "It was about phone prices", "Apple Card had no algorithm"], answer: 1, why: "The lesson cites the 2019 Apple Card investigation as a documented example of financial AI bias." },
      { q: "Why does the lesson say AI bias in finance is not a victimless glitch?", choices: ["It determines loans, rates, limits, premiums, and which opportunities you even see", "It only affects banks", "It changes app colors", "It slows down approvals"], answer: 0, why: "The lesson lists what biased AI decides in finance: whether you get a loan, your rate, your limit, your premium, and which investment opportunities you see." },
    ],
  },
  "7:2": {
    actionTitle: "Write Your Credit-Denial Action Plan",
    actionSteps: [
      "Write the 4 types of fairness from the lesson and one plain sentence on what each one demands.",
      "Write why all four can't always be satisfied at once when base rates differ — in your own words.",
      "Draft your rights checklist for a credit denial: request the adverse action notice (ECOA), dispute data errors (FCRA), complain to the CFPB.",
      "Write the 3 transparency features VEDD commits to (transparent signals, explainability, backtesting shared) as the standard you'll hold any tool to.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What does the ECOA require when you're denied credit?", choices: ["A free credit card", "The lender must tell you WHY you were denied and cannot use prohibited factors", "A phone call within a year", "Nothing"], answer: 1, why: "The lesson: the Equal Credit Opportunity Act requires lenders to explain denials and bars factors like race, sex, religion, and national origin." },
      { q: "Why can't an AI system satisfy all four fairness definitions at once?", choices: ["Regulators forbid it", "Computers are too slow", "Mathematically they conflict when base rates differ between groups — every solution involves policy tradeoffs", "Fairness is not measurable"], answer: 2, why: "The lesson explains group, individual, counterfactual fairness and calibration cannot all hold simultaneously when base rates differ." },
      { q: "Under the FCRA, what can you do about the data behind a decision?", choices: ["Dispute errors in the data used", "Nothing", "Delete the lender's records", "Change your score directly"], answer: 0, why: "The lesson lists the Fair Credit Reporting Act right to dispute errors in the data used in decisions." },
    ],
  },
  "7:3": {
    actionTitle: "Ask the 5 Questions of a Real AI Tool",
    actionSteps: [
      "Pick one AI financial tool or feature you use or are considering.",
      "Write out the lesson's 5 evaluation questions and answer each for your tool as honestly as you can (explainability, data used, bias audit, mistake accountability, human review).",
      "Score it: any question you cannot answer is a red flag — write what you would need to see to trust it.",
      "Write one sentence explaining SHAP or LIME in plain words, as if teaching a friend.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What is the black box problem in finance?", choices: ["Dark-mode screens", "Models that are too accurate", "Slow customer service", "Models that can't explain their decisions, so fairness can't be verified and customers can't contest outcomes"], answer: 3, why: "The lesson: black-box models output predictions even their creators can't fully explain — regulators can't verify fairness and errors are hard to diagnose." },
      { q: "What do SHAP values do?", choices: ["Set interest rates", "Speed up the model", "Assign a contribution score to each input feature for a specific prediction, in human terms", "Hide the model's reasoning"], answer: 2, why: "The lesson's example: SHAP can show a denial was driven by ZIP code (−35), employment type (−20), and utilization (+15)." },
      { q: "How does the EU AI Act treat credit scoring AI?", choices: ["Banned entirely", "Classified 'high-risk' — with transparency, human oversight, right-to-explanation, and bias-testing requirements", "Tax-exempt", "Unregulated"], answer: 1, why: "The lesson: the EU AI Act (2024) classifies credit scoring as high-risk with strict explainability and oversight requirements, and US regulation is following." },
    ],
  },
  "7:4": {
    actionTitle: "Do Your Financial Data Privacy Pass",
    actionSteps: [
      "List the apps that touch your money and, for each, open its permission settings on your phone.",
      "Remove one permission a financial app doesn't need (the lesson's example: microphone access).",
      "Find one app's privacy settings and opt out of data sharing or sale where the option exists.",
      "Write the GDPR/CCPA rights you actually have — access, delete, portability, object to automated decisions — as a note you can act on later.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "Which surprising data types does the lesson say financial AI uses?", choices: ["Only your account balance", "Only your name", "Your favorite color", "Transaction history, location, device fingerprints, and even typing speed and phone angle (behavioral biometrics)"], answer: 3, why: "The lesson lists transaction history, location data, social connections, device fingerprints, typing speed, phone angle, and voice patterns." },
      { q: "What is 'price discrimination' by AI, per the lesson?", choices: ["Showing you higher prices if your data signals you're willing to pay more", "Charging everyone the lowest price", "A discount program", "A type of fraud detection"], answer: 0, why: "The lesson names price discrimination among the ways financial companies use AI on your data beyond credit scoring." },
      { q: "Which is a protective step from the lesson?", choices: ["Ignore privacy policies completely", "Give every app every permission", "Regularly review app permissions and opt out of data sharing where available", "Use one email and password everywhere"], answer: 2, why: "The lesson's practical steps include reviewing app permissions, opting out of data sharing, and using unique email addresses for financial services." },
    ],
  },
  "7:5": {
    actionTitle: "Write Your Ambassador AI Commitments",
    actionSteps: [
      "Write the lesson's human-in-the-loop list for your own work: which decisions you will never fully automate (anything high-stakes for another person).",
      "Write your 4 ambassador responsibilities from the lesson as personal commitments (no guarantees, educate before investing, report biased behavior, stay current on regulation).",
      "Check VEDD against its own standards from the lesson: find where a signal shows its pattern, where trades are auditable, and where your risk parameters live.",
      "Write the sentence you will say to a community member who asks if an AI signal is a sure thing.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "When is human-in-the-loop oversight required, per the lesson?", choices: ["Never — automation is always better", "Only for password resets", "Only in Europe", "For high-stakes decisions like large loan denials, account freezes, retirement recommendations, and insurance denials"], answer: 3, why: "The lesson lists high-stakes financial decisions that require human review, with a way for customers to challenge outcomes." },
      { q: "What is VEDD's approach to AI and user control?", choices: ["Users get no settings", "The AI signals opportunities; users set their own risk parameters and the AI executes within those limits", "The AI guarantees outcomes", "The AI decides everything"], answer: 1, why: "The lesson's VEDD standards: transparent signals, auditable on-chain execution, user-set risk parameters, and paper trading first." },
      { q: "What must an ambassador never do with AI signals?", choices: ["Present them as guarantees — they are probabilistic", "Explain them", "Mention risk", "Teach how they work"], answer: 0, why: "The lesson's ambassador responsibilities start with: don't present AI signals as guarantees — they're probabilistic." },
    ],
  },
  "7:6": {
    actionTitle: "Compare the Two Landmark Cases",
    actionSteps: [
      "Write a two-column comparison of the Apple Card and COMPAS cases: what the algorithm decided, what the disparity was, and what data trained it.",
      "Write the shared pattern from the lesson in one paragraph, in your own words.",
      "For one case, name the proxy: which neutral-looking input likely carried the bias?",
      "Write the 3 safeguards from the lesson (transparency, bias audits, human override) and one sentence on how each would have helped.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What did ProPublica's 2016 investigation find about COMPAS?", choices: ["It was never used in courts", "It falsely flagged Black defendants as high-risk at nearly twice the rate of white defendants with similar histories", "It only scored traffic cases", "It was perfectly calibrated"], answer: 1, why: "The lesson cites COMPAS as the widely known example of training data encoding historical policing and sentencing bias." },
      { q: "What pattern do the Apple Card and COMPAS cases share?", choices: ["Both were small pilot programs", "Both used gender/race as direct inputs", "Both show an algorithm can reproduce and amplify historical bias while appearing neutral, without using protected characteristics directly", "Both were banned worldwide"], answer: 2, why: "The lesson's shared pattern: correlated proxies let an algorithm discriminate while looking neutral, amplifying the bias in its historical data." },
      { q: "What are the core safeguards against algorithmic harm, per the lesson?", choices: ["Transparency, regular bias audits, and human override ability", "Faster computers", "More data of the same kind", "Keeping algorithms secret"], answer: 0, why: "The lesson names transparency (showing what factors drove a decision), regular bias audits across groups, and human override as the core safeguards." },
    ],
  },
  "7:7": {
    actionTitle: "Draft Your Organization's AI Use Policy",
    actionSteps: [
      "Take the lesson's template and fill every bracket for your own program, business, or ambassador work — real purpose, real reviewer role, real sensitive category.",
      "Add the remaining core elements from the lesson: data handling rules and your bias-monitoring commitment.",
      "Write your disclosure line: how people will know when AI helped produce something they receive.",
      "Save the draft where a funder or partner could be shown it, and note the date you'll review it next.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "Why does every organization using AI need a written policy, per the lesson?", choices: ["It is a marketing trick", "It replaces all other policies", "Only large companies need one", "It protects the people you serve and satisfies grant funder due-diligence requirements that increasingly ask about responsible AI use"], answer: 3, why: "The lesson: any use of AI tools should be governed by a written policy — for protection and because funders increasingly require it." },
      { q: "Which is a core element of an AI use policy?", choices: ["Stock prices", "A list of AI jokes", "Purpose statement, human oversight requirement, data handling, bias monitoring, and disclosure", "The CEO's biography"], answer: 2, why: "The lesson's core elements: what AI is and is not used for, a named human reviewer, data handling, bias monitoring, and disclosure." },
      { q: "What does the lesson's template promise individuals?", choices: ["Free AI tools", "They may request human review of any AI-assisted decision that affects them", "Nothing", "A discount"], answer: 1, why: "The template includes: 'Individuals may request human review of any AI-assisted decision that affects them.'" },
    ],
  },
  // ── Course 8: Career Development & Job Readiness ──
  "8:1": {
    actionTitle: "Rewrite Three Resume Bullets",
    actionSteps: [
      "Take 3 real bullets from your current resume (or draft 3 from your work history if you don't have one).",
      "Rewrite each with the lesson's formula: Action Verb + What You Did + Quantified Result — add a real number (people helped, %, time, money).",
      "Add a Skills section with 8–12 keywords matched to one real job posting you want.",
      "Add your VEDD certifications (or the ones you're earning) to a Certifications section in the lesson's format.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "Why must a modern resume be built for ATS first?", choices: ["Recruiters love robots", "ATS writes the resume for you", "Humans no longer hire", "Resumes are scanned by Applicant Tracking Systems before any human reads them — keywords and clean formatting get you past the scan"], answer: 3, why: "The lesson: your resume must pass the ATS scan, then impress a recruiter in about 6 seconds, then tell a story of impact." },
      { q: "Which bullet is written the lesson's way?", choices: ["Grew Instagram following by 340% in 6 months by implementing a data-driven posting strategy", "Responsible for managing social media", "Helped customers with questions", "Used various computer programs"], answer: 0, why: "The lesson's formula is Action Verb + What You Did + Quantified Result — only that bullet quantifies the result." },
      { q: "How should VEDD certifications appear on a resume?", choices: ["Only if the employer asks", "Hidden in the summary", "In a Certifications section as verifiable fintech credentials with the course name and issuer", "They shouldn't be listed"], answer: 2, why: "The lesson shows VEDD certificates listed in the Certifications section as verifiable credentials signaling technical competency." },
    ],
  },
  "8:2": {
    actionTitle: "Optimize Your LinkedIn in One Pass",
    actionSteps: [
      "Rewrite your headline using the lesson's rule: specialty and searchable keywords, not just a job title.",
      "Draft your About section's first 3 sentences: your story, your skills, what you're seeking — in first person.",
      "List your skills section gaps against the lesson's 7 sections that matter and fill the two weakest today.",
      "Write one educational post from the lesson's content types (a 3-step explainer, a milestone, or a market observation) and schedule or post it.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What should your LinkedIn headline be?", choices: ["Just your current job title", "Your life motto", "Your employer's name only", "Your specialty packed with searchable keywords — what you DO, not only your title"], answer: 3, why: "The lesson: headline = your specialty, not just job title — it's how recruiter searches find you." },
      { q: "What is the lesson's networking rule after meeting someone professionally?", choices: ["Send a generic request to everyone at once", "Connect within 24 hours with a personalized request", "Never connect first", "Wait a month"], answer: 1, why: "The lesson: connect with every person you meet professionally within 24 hours, and personalize the request." },
      { q: "How often does the lesson suggest posting content?", choices: ["2–3 times per week — certifications, financial tips, community work", "Once a year", "Only when job hunting", "Every hour"], answer: 0, why: "The lesson's content strategy for ambassadors is posting 2–3 times per week with educational, milestone, and community content." },
    ],
  },
  "8:3": {
    actionTitle: "Set Up Your Freelance Foundation",
    actionSteps: [
      "Write the lesson's 5-step foundation as your checklist with dates: LLC, separate business checking, EIN from IRS.gov, income/expense tracking, tax set-aside.",
      "Pick the tracking tool you'll actually use (a simple spreadsheet or Wave) and create it now, even if it's empty.",
      "Write your tax rule on the tracker: the percentage of every payment that moves to a separate tax bucket the day it lands.",
      "Draft your standard client terms from the lesson: written agreement before work, Net 15 invoice terms, and your late-payment policy.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What must happen before you take your first client dollar, per the lesson?", choices: ["Hire an employee", "Form an LLC and open a separate business checking account — never mix personal and business money", "Rent an office", "Buy advertising"], answer: 1, why: "The lesson's foundation: LLC, separate business account, EIN, tracking, and tax set-aside come before client income." },
      { q: "How much of every freelance payment should be set aside for taxes?", choices: ["Whatever is left over", "Nothing — taxes come out automatically", "25–30%, immediately", "5%"], answer: 2, why: "The lesson: set aside 25–30% of every payment for taxes immediately — self-employment tax is real and nothing is withheld for you." },
      { q: "What must VEDD ambassadors never do, per the lesson?", choices: ["Promise investment returns — ambassadors educate, they do not provide investment advice", "Charge for workshops", "Use contracts", "Invoice clients"], answer: 0, why: "The lesson's boundary: never promise investment returns; VEDD ambassadors educate and do not provide investment advice." },
    ],
  },
  "8:4": {
    actionTitle: "Build Your Minimum Viable Portfolio",
    actionSteps: [
      "Choose your platform from the lesson (Carrd, Notion, or LinkedIn) and create the one-page portfolio today.",
      "Add the minimum set: your bio and photo, your certifications, and one piece of real work (a workshop outline, an educational post, or journal evidence).",
      "If you include trading results, follow the lesson's honesty rules: 90-day paper results with win rate, average R, and max drawdown — labeled paper or live, never cherry-picked wins.",
      "Write your 3-sentence transformation story: where you started, what you learned, what you do now.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What is the difference between a resume and a portfolio, per the lesson?", choices: ["There is none", "Portfolios are only for artists", "Resumes include photos", "A resume tells employers what you did; a portfolio SHOWS them"], answer: 3, why: "The lesson: 'A resume tells employers what you did. A portfolio SHOWS them' — certifications, results, and workshop work are the evidence." },
      { q: "How must trading results be presented in a portfolio?", choices: ["Only if they're impressive", "Best trades only", "Honestly — with win rate, drawdown, and whether it was paper or live trading", "Without any numbers"], answer: 2, why: "The lesson's do/don't list: show full context including win rate, average R, and max drawdown; never cherry-picked winning trades." },
      { q: "What is the minimum viable portfolio from the lesson?", choices: ["A printed book", "A one-page Carrd or Notion site with your bio, photo, and list of work", "Just a resume PDF", "A 20-page website"], answer: 1, why: "The lesson defines the minimum as a one-page site with bio and photo plus your documented work." },
    ],
  },
  "8:5": {
    actionTitle: "Rehearse STAR Answers Out Loud",
    actionSteps: [
      "Write 2 behavioral answers using STAR (Situation, Task, Action, Result) — one about learning something complex quickly, one about a hard problem you solved.",
      "Record yourself answering them on your phone and watch it back once, noting where the Result lacks a measurable outcome.",
      "Prepare spoken answers to 2 finance technical questions from the lesson (explain risk:reward to a beginner; what is blockchain and why it matters).",
      "Research the salary range for one target role on Glassdoor or LinkedIn Salary and write your walk-away prep line from the lesson: ask for 24 hours before accepting.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What does STAR stand for?", choices: ["Skills, Training, Ability, Results", "Start, Try, Adjust, Repeat", "Story, Theme, Answer, Review", "Situation, Task, Action, Result"], answer: 3, why: "The lesson's behavioral framework: Situation (context), Task (your responsibility), Action (your steps), Result (measurable outcome)." },
      { q: "What is the biggest interview preparation mistake, per the lesson?", choices: ["Preparing only for technical questions or only for behavioral ones — interviews test both, plus cultural fit", "Preparing at all", "Dressing professionally", "Asking questions"], answer: 0, why: "The lesson: finance interviews test technical knowledge, behavioral fit, and cultural alignment — preparing for only one side is the classic failure." },
      { q: "When an interviewer names a salary number, what does the lesson advise?", choices: ["Walk out", "Accept immediately", "Ask for time — 'Could I have 24 hours to review the offer?'", "Name a lower number"], answer: 2, why: "The lesson: never give a number first, research ranges beforehand, and when they name a number, ask for 24 hours to review." },
    ],
  },
  "8:6": {
    actionTitle: "Draft Your 90-Day Ambassador Launch Plan",
    actionSteps: [
      "Write your Days 1–30 foundation list from the lesson with real dates: courses to finish, profiles and portfolio to set up, paper trades to execute and document, community organizations to join.",
      "Write Days 31–60: your first free workshop (topic, venue idea, even 5 people counts), your LinkedIn connection target, and one grant to apply for.",
      "List the ambassador income streams from the lesson and circle the two you'll build first.",
      "Write your long-term habits from the lesson as commitments: document everything, keep learning, build community relationships beyond any single platform.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What is the correct order in the lesson's 90-day launch summary?", choices: ["LLC first, courses later", "Referrals before any training", "Grants before workshops", "Complete courses → host workshop → first referral → formalize LLC"], answer: 3, why: "The lesson's launch path: foundation (courses, profiles, paper trades) in days 1–30, first workshop and engagements in days 31–60, then formalizing." },
      { q: "What do the ambassadors who succeed long-term share, per the lesson?", choices: ["They focus only on referrals", "They treat it as a business, document everything, invest in their own education, and build community-first relationships", "They avoid workshops", "They treat VEDD as an occasional side app"], answer: 1, why: "The lesson's long-term habits: treat VEDD as a business, document everything, keep learning, and build relationships not dependent on any single platform." },
      { q: "Which is an ambassador income stream from the lesson?", choices: ["Referral commissions, workshop facilitation fees, coaching, and grant writing", "Selling investment advice", "Charging for guaranteed returns", "Managing other people's money"], answer: 0, why: "The lesson lists referrals, workshops, 1-on-1 financial education coaching (not investment advice), grants, and corporate programs as the streams." },
    ],
  },
  "8:7": {
    actionTitle: "Build Your Interview Question Kit",
    actionSteps: [
      "Write 5–6 STAR story titles covering the lesson's set: leadership, conflict, failure, success — one line each on the measurable result.",
      "Write the 3 questions you'll ask every interviewer from the lesson (success at 90 days, biggest team challenge, how performance is evaluated).",
      "Research one real role's market rate on Glassdoor, Levels.fyi, or Payscale and write your target number and your counter script from the lesson.",
      "Write what you'd negotiate beyond base salary if the number is fixed (from the lesson's approach: flexibility exists beyond base).",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "How many STAR stories should you prepare before an interview?", choices: ["None — improvise", "5–6, covering leadership, conflict, failure, and success", "Twenty", "One perfect story"], answer: 1, why: "The lesson's key takeaway: prepare 5–6 STAR-structured stories before any interview covering leadership, conflict, failure, and success." },
      { q: "Which question should you ask your interviewer, per the lesson?", choices: ["No questions — it looks weak", "'How much vacation do I get?' as your only question", "'What does success look like in this role after 90 days?'", "'Can I work from home every day?' first"], answer: 2, why: "The lesson's questions signal genuine interest: success at 90 days, the team's biggest challenge, and how performance is evaluated." },
      { q: "What is the lesson's rule on the first salary offer?", choices: ["Never accept the first offer without at least one counter — most employers build in room to negotiate", "Always accept it gratefully", "Counter at double", "Refuse to discuss money ever"], answer: 0, why: "The lesson: always counter the first offer, research your market rate first, and negotiate beyond just base salary." },
    ],
  },
  "8:8": {
    actionTitle: "Align Your Brand Across Platforms",
    actionSteps: [
      "Write your core identity in one line: who you help and how — this stays the same everywhere.",
      "Update your LinkedIn headline to state what you DO (the lesson's example style: role + ambassador + facilitator), not just a job title.",
      "Rewrite your About section's opening in first person as your story, not a resume copy-paste.",
      "Check your name, photo, and headline on every public platform you use and fix the one that's most out of line; note one recommendation to request from someone you've actually worked with.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "Why does personal branding matter, per the lesson?", choices: ["Vanity", "Algorithms require it", "It replaces your resume", "Employers, clients, and grant partners research you online first — your digital footprint is your first impression"], answer: 3, why: "The lesson: your digital footprint often forms someone's first impression before you ever say a word." },
      { q: "What should your LinkedIn headline state?", choices: ["Your graduation year", "Only your job title", "What you DO — for example 'Financial Literacy Educator | VEDD Ambassador | Community Workshop Facilitator'", "Your favorite quote"], answer: 2, why: "The lesson's checklist: a headline that states what you do, an About in first person telling your story, and real projects with measurable results." },
      { q: "What does consistency across platforms actually mean?", choices: ["Using the same password", "Your core identity — who you help and how — stays recognizable on every platform", "Posting at the same time daily", "Posting identical content everywhere"], answer: 1, why: "The lesson: not identical content, but a consistent core identity — and for ambassadors that consistency builds the trust that drives referrals." },
    ],
  },
  // ── Course 9: Advanced AI Trading (paper/shadow practice only) ──
  "9:1": {
    actionTitle: "Grade Real Order Blocks on a Paper Chart",
    actionSteps: [
      "On a 4H or Daily paper chart, find 3 order blocks and label each bullish or bearish (the last opposing candle before the move).",
      "Grade each against the lesson's validity checklist: strong displacement, nearby FVG, at a structural level, fresh (not yet tapped).",
      "Mark one OB that is already invalidated and write which invalidation rule killed it.",
      "Write your entry process for the best one: HTF bias first, mark the OB, then wait for price to return (mitigation) — no live orders.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What is an order block?", choices: ["A broker's order form", "A blocked trade", "A candlestick with no wick", "The last opposing candle before a significant institutional price move"], answer: 3, why: "The lesson: an OB is the last opposing candle before a significant institutional move — a zone of unfilled institutional interest price often returns to." },
      { q: "Which is NOT a validity characteristic of an order block?", choices: ["It has been tapped 3+ times already", "Strong displacement away from it", "A nearby fair value gap", "It sits at a key structural level"], answer: 0, why: "Valid OBs are fresh — not previously tapped; the lesson lists displacement, nearby FVG, and structural location as the marks of a valid OB." },
      { q: "When is an order block invalidated?", choices: ["When volume drops", "When a wick touches it", "When price closes through the entire OB body with a strong candle", "After one day passes"], answer: 2, why: "The lesson: a wick doesn't kill it — a full close through the OB body with conviction does; tapped 2+ times also weakens it." },
    ],
  },
  "9:2": {
    actionTitle: "Label an AMD Cycle on a Real Chart",
    actionSteps: [
      "Open a paper chart and find a completed move; mark the range that came before it as Accumulation.",
      "Find the false spike through the range's edge that reversed — label it Manipulation (the liquidity sweep) and list whose stops sat beyond that level.",
      "Label the real directional move that followed as Distribution.",
      "Write where the liquidity pools were (above which swing high, below which swing low) before the sweep happened.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "Where does liquidity concentrate, per the lesson?", choices: ["In the middle of ranges", "Only at round numbers", "In low-volume hours only", "Above swing highs and below swing lows — breakout stops and stop losses pool there"], answer: 3, why: "The lesson: orders concentrate above swing highs (buy stops, short stops) and below swing lows (sell stops, long stops) — institutions target them to fill orders." },
      { q: "What are the three AMD phases in order?", choices: ["Asia, Manipulation, Daily", "Accumulation (range) → Manipulation (false sweep) → Distribution (real move)", "Analysis, Money, Discipline", "Entry, Management, Exit"], answer: 1, why: "The lesson's AMD model: institutions accumulate in a range, manipulate with a liquidity sweep, then distribute in the real direction." },
      { q: "In the sweep pattern, what happens right after price spikes through the obvious level?", choices: ["Institutions collect the liquidity and price quickly reverses — the false breakout", "Price always continues forever", "Trading halts", "The level becomes meaningless permanently"], answer: 0, why: "The lesson's classic sweep: price spikes through, triggers retail stops, institutions collect that liquidity, and price quickly reverses." },
    ],
  },
  "9:3": {
    actionTitle: "Run a Full Top-Down Analysis",
    actionSteps: [
      "Pick one pair and start Monthly: write the macro trend and the major levels (paper analysis only).",
      "Drop to Weekly: confirm or challenge the trend, mark swing highs/lows and any unmitigated weekly FVGs or OBs.",
      "Drop to Daily, then 4H: write today's bias and the zones you'd watch.",
      "Score the alignment: how many timeframes agree on direction? Write whether this is a 'stacked' setup or a mixed one, and what the kill-zone timing adds.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What is each timeframe band for, in the top-down framework?", choices: ["All timeframes do the same job", "Monthly/Weekly for macro bias, Daily/4H for zones, 1H/15M for entry zones, 5M/1M for the trigger", "Only the Daily matters", "Monthly/Weekly for entry timing; 5M for macro trend"], answer: 1, why: "The lesson's framework assigns macro trend to Monthly/Weekly, intermediate zones to Daily/4H, entry zones to 1H/15M, and triggers to 5M/1M." },
      { q: "What makes a setup 'stacked'?", choices: ["It has three indicators", "It has the biggest position size", "All timeframes align — weekly trend, daily pullback to an OB, 4H displacement, 15M FVG return all pointing the same way", "It appears in a kill zone only"], answer: 2, why: "The lesson: HTF/LTF alignment is the highest probability — when all four timeframes agree, the setup is stacked." },
      { q: "Which kill zones does the lesson rate highest quality?", choices: ["NY Open (8:30–11 AM EST) and London Open (2–5 AM EST)", "Asian session only", "Weekends", "The last hour of the month"], answer: 0, why: "The lesson names the New York Open and London Open kill zones as producing the highest-quality setups." },
    ],
  },
  "9:4": {
    actionTitle: "Paper-Trade Signals Without Skipping",
    actionSteps: [
      "Write the fields of a VEDD signal from the lesson (type, pair, strength, entry zone, stop, targets, HTF context) as your paper log's columns.",
      "Commit to the lesson's test-lab rule in writing: execute every qualifying signal on paper for 30 days — no skipping ones you don't 'feel'.",
      "Take one current or recent signal and grade your hypothetical execution: did price reach the zone, where would the stop belong (outside the OB, not inside it)?",
      "List the lesson's common execution mistakes and put a check next to the one you are most likely to make.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What makes a VEDD signal highest quality, per the lesson?", choices: ["It arrives during lunch", "It has the biggest target", "It agrees with social media", "Confluence — OB + FVG + kill zone timing together"], answer: 3, why: "The lesson: signals are scored by confluence, and OB + FVG + kill zone timing is the highest-quality combination." },
      { q: "What is the paper trading rule for testing signals honestly?", choices: ["Stop after 3 losses", "Take only the ones that feel right", "Execute every signal for 30 days with documented rationale — skipping distorts your stats", "Skip bearish signals"], answer: 2, why: "The lesson's test lab: take all qualifying signals, track which types perform best for you, and measure execution quality — before any live capital." },
      { q: "Which is a common execution mistake from the lesson?", choices: ["Checking HTF context", "Entering too late and chasing after price blew through the zone", "Journaling the trade", "Placing the stop below the order block"], answer: 1, why: "The lesson lists FOMO early entries, chasing late entries, stops placed inside the OB, and ignoring HTF context as the common mistakes." },
    ],
  },
  "9:5": {
    actionTitle: "Backtest 10 Trades by Hand",
    actionSteps: [
      "Pick one pair and one timeframe (start with 1H) in TradingView and scroll back 6 months — paper work only.",
      "Move forward candle by candle and record the first 10 times your written entry rules would have triggered: date, entry, stop, target, actual outcome, R.",
      "Calculate your mini-sample's win rate and average R using the lesson's formulas.",
      "Write the honest caveat from the lesson: 10 trades is a start, not proof — the bar is 50+ before judging, and what your walk-forward (paper trading) step will be.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "How does manual backtesting work in the lesson?", choices: ["Let software guess", "Read old news articles", "Ask the AI for past results", "Scroll back 6+ months, move candle by candle, apply your rules, and record 50+ trades in your journal"], answer: 3, why: "The lesson's ICT way: chart set to your timeframe, scroll back 6+ months, advance candle by candle, record date, signal, entry, stop, target, outcome, and R." },
      { q: "What result profile makes a strategy worth trading live, per the lesson?", choices: ["Positive EV, profit factor above 1.5, and an acceptable max drawdown", "Any positive week", "100% win rate", "The most trades"], answer: 0, why: "The lesson's bar: positive expected value + profit factor >1.5 (>2.0 excellent) + acceptable drawdown after 50+ trades." },
      { q: "What is walk-forward testing?", choices: ["A broker feature", "Testing on the same data you optimized on", "Testing on out-of-sample data you deliberately excluded — VEDD paper trading is your walk-forward test", "Walking while you trade"], answer: 2, why: "The lesson: if the strategy holds up on the recent 30–60 days you excluded, it's likely a real edge; if it collapses, it was overfit." },
    ],
  },
  "9:6": {
    actionTitle: "Find Your Phase and Size a Trade",
    actionSteps: [
      "Using your real or practice account balance, find your VEDD phase in the lesson's table and write your risk %.",
      "Work the lesson's Phase 3 example by hand: $10,000 account, SOL entry $150, stop $147 — position size in SOL.",
      "Re-run the same trade at Phase 1 terms (0.5%) and write how the size changes and why that protects a beginner.",
      "Write the phase-system mindset rule for your current phase (tuition vs. income building) where you'll see it before trading.",
    ],
    actionMinutes: 15,
    quiz: [
      { q: "Phase 3 example: $10,000 account at 1% risk, entry $150, stop $147. What is the position size?", choices: ["3.33 SOL", "100 SOL", "10 SOL", "33.33 SOL"], answer: 3, why: "Risk amount = $10,000 × 1% = $100; stop distance = $3; $100 ÷ $3 = 33.33 SOL — the lesson's worked example." },
      { q: "How does risk % scale across the Phase System?", choices: ["It decreases as you grow", "From 0.5% in Phase 1 (Seedling, $0–$999) up to 2% by Phase 6 as the account proves consistent profitability", "It's random per trade", "It stays 2% for everyone"], answer: 1, why: "The lesson's 6 phases scale risk from 0.5% (Phase 1) through 1.0% (Phase 3) to 2% (Phase 6) as the account demonstrates profitability." },
      { q: "How should Phases 1–2 be treated mentally?", choices: ["Education phases — you're paying tuition to the market, so keep losses small", "Income phases — size up fast", "Skippable phases", "Phases for borrowing money"], answer: 0, why: "The lesson: Phases 1 and 2 are tuition — small losses teach more than lectures; Phase 3+ is where income builds." },
    ],
  },
  "9:7": {
    actionTitle: "Write Your Pre-Market Routine and Tilt Plan",
    actionSteps: [
      "Write your pre-market routine using the lesson's 5 steps with your own times: HTF bias review, mark levels, pick 1–2 setups of interest, set your off-condition, mental prep.",
      "Write your personal off-condition in numbers (for example: stop at 2R loss or 3 trades — from the lesson's example).",
      "Go through the tilt warning-signs list and check the ones you have actually felt; write what each one will trigger you to DO (walk away, close the platform).",
      "Write the lesson's mindset rules 1 and 2 where you'll see them during a session.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "A loss from a valid setup is what, per the lesson?", choices: ["A reason to double size", "A correct decision — judge the process over 50+ trades, not single outcomes", "Proof the market is rigged", "A failure of the strategy"], answer: 1, why: "The lesson's mindset rules: one trade's outcome is irrelevant, and a loss from a valid setup is a correct decision, not a failure." },
      { q: "Which is a tilt warning sign from the lesson?", choices: ["Setting an off-condition", "Reviewing your journal on Sunday", "Checking the chart every 30 seconds after entry and considering moving your stop 'to give it more room'", "Marking levels before the session"], answer: 2, why: "The lesson's tilt signs include constant chart-checking, moving-stop thoughts, 'just this once' rule-breaking, and trading immediately after a loss." },
      { q: "What belongs in a pre-market routine, per the lesson?", choices: ["HTF bias review, marking today's key levels, identifying 1–2 setups, and setting your stop condition before the kill zone", "Checking social media predictions", "Placing orders immediately", "Reviewing only yesterday's wins"], answer: 0, why: "The lesson's routine starts 30 minutes before the kill zone: bias review, levels, setups of interest, an off-condition (like 2R loss or 3 trades), and mental preparation." },
    ],
  },
  "9:8": {
    actionTitle: "Do a 3-Timeframe Confluence Check",
    actionSteps: [
      "Pick one pair and open the 4H or Daily: write the overall trend and the major support/resistance zones (paper only).",
      "Drop to 1H and write the trend structure inside that higher-timeframe context.",
      "Drop to 15M and find where an entry would be timed IF the higher timeframes agree — write the confluence verdict: aligned or fighting the higher timeframe.",
      "Write the lesson's mistake you just avoided (a clean-looking low-timeframe signal running into higher-timeframe structure) and your rule: timeframes picked before entry, no mid-trade flip-flopping.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What does each timeframe level provide in MTF analysis?", choices: ["Higher timeframes provide entry timing; lower provide context", "All provide the same thing", "Only the 5M matters", "Higher timeframes provide context; lower timeframes provide entry timing"], answer: 3, why: "The lesson: never skip the higher-timeframe check — a perfect 5M setup can be trading straight into 4H resistance." },
      { q: "When do the highest-probability trades occur, per the lesson?", choices: ["When volume is lowest", "When one timeframe looks clean", "When 3+ timeframes show confluence in the same direction", "During the Asian session only"], answer: 2, why: "The lesson: the highest-probability trades occur when 3+ timeframes point the same direction — that's confluence." },
      { q: "What is a common MTF mistake from the lesson?", choices: ["Writing a plan", "Constantly flipping timeframes mid-trade and second-guessing a valid entry", "Using three timeframes", "Checking the Daily chart"], answer: 1, why: "The lesson: pick your timeframes before entering and stick to the plan — mid-trade timeframe flipping is a listed mistake." },
    ],
  },
  "9:9": {
    actionTitle: "Build a Composite Score in a Sheet",
    actionSteps: [
      "In a spreadsheet, build the lesson's composite trend score for one instrument: RSI above 50 (+1/−1), price above 50 EMA (+1/−1), ADX above 25 (+1/0).",
      "Score today's chart (paper research only) and write what the total tells you: strong trend, mixed signals, or sit out.",
      "Write the exact entry/exit rules you would test for this indicator before ever trusting it.",
      "Write the lesson's validation path with your dates: backtest at least 100 historical setups, check win rate/average R:R/max drawdown, then paper trade — live money only after positive expected value.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "Why build a custom indicator, per the lesson?", choices: ["Off-the-shelf indicators are banned", "It guarantees wins", "It impresses brokers", "It encodes YOUR specific edge — the exact condition you've noticed works for your strategy — instead of a generic tool"], answer: 3, why: "The lesson: RSI/MACD are generic; a custom indicator, even a simple composite score, encodes your specific edge." },
      { q: "In the lesson's composite, a score near 0 means what?", choices: ["Mixed signals — sit out", "Strongest buy signal", "Time to size up", "The data is broken"], answer: 0, why: "The lesson's example: +3 means all three conditions confirm a strong trend; a score near 0 means mixed signals — sit out." },
      { q: "Before risking real capital on a new indicator, what does the lesson require?", choices: ["Nothing — test it live small", "One good day", "Backtest at least 100 historical setups and paper trade — only proceed if the backtest shows positive expected value", "A friend's approval"], answer: 2, why: "The lesson's rule: define exact rules, apply them to 100+ historical setups, calculate win rate, average R:R, and max drawdown, then paper trade in VEDD's paper mode." },
    ],
  },
  // ── Course 10: Community Finance & Cooperative Economics ──
  "10:1": {
    actionTitle: "Outline Your First 60-Minute Workshop",
    actionSteps: [
      "Pick ONE topic for your first workshop (budget basics, credit repair, or emergency fund) — one behavior change, not three.",
      "Fill the lesson's 60-minute framework with your content: opening story (10), core content (20), interactive exercise (15), and closing commitments.",
      "Choose your exercise: a budget worksheet, a credit report review, or a 'where does my money go' activity — and list what materials it needs.",
      "Write the closing step: the written 48-hour commitment each attendee will leave with, word for word.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What should a workshop be designed around, per the lesson?", choices: ["Covering every finance topic", "Selling products", "The longest slide deck", "ONE behavior change, not information overload"], answer: 3, why: "The lesson's design principle: adults learn when content is immediately relevant and actionable — design for action, one topic deeply." },
      { q: "How does every workshop end, per the lesson?", choices: ["With a test", "With a written 48-hour commitment from each attendee", "Whenever people drift out", "With a sales pitch"], answer: 1, why: "The lesson: end every workshop with a written 48-hour commitment from each attendee." },
      { q: "Which venues does the lesson call most accessible and free?", choices: ["Libraries, churches, and employer lunch-and-learns", "Hotels and conference centers", "Private clubs", "Arenas"], answer: 0, why: "The lesson lists libraries (free, trusted), churches and community centers, and employer lunch-and-learns as the best venues." },
    ],
  },
  "10:2": {
    actionTitle: "Design a Lending Circle on Paper",
    actionSteps: [
      "Write your circle's design from the lesson: 8–12 members, a monthly contribution everyone can truly afford, and the payout rotation until every member has received the pool once.",
      "Do the pool math for your numbers (members × contribution = monthly pool) and write what one member could do with their payout month.",
      "Write the trust rules: how members join, what happens if someone can't pay a month, and how it's recorded.",
      "Write one sentence each on how a CDFI and an investment club differ from your circle, using the lesson.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "How does a lending circle work?", choices: ["Members invest in stocks together", "8–12 members each contribute monthly (for example $100); each month one member receives the full pool, rotating until everyone has received it — no interest, no fees", "One member keeps the pool", "A bank lends to the group at interest"], answer: 1, why: "The lesson: lending circles are the simplest starting point — trust-based, no regulatory burden, and they build savings and credit history." },
      { q: "What is a CDFI?", choices: ["A crypto exchange", "A type of credit card", "A mission-driven financial institution providing credit and services to underserved markets, often with flexible criteria and free training", "A government tax"], answer: 2, why: "The lesson positions CDFIs as key partners: small business loans with flexible criteria and a funding source for VEDD community programs." },
      { q: "What is the basic structure of an investment club, per the lesson?", choices: ["5–15 members contributing $25–100/month, meeting monthly to research and vote, usually as a partnership or LLC", "One expert decides everything", "A bank-managed fund", "Members lend to strangers"], answer: 0, why: "The lesson's structure: 5–15 members, monthly contributions and meetings, education first, then collective investing." },
    ],
  },
  "10:3": {
    actionTitle: "Start Your Referral Pipeline Sheet",
    actionSteps: [
      "Create the lesson's pipeline sheet with columns: Name, Organization, Last Contact, Interest Level (1–5), Next Action, Date.",
      "Add 5 real organizations from the lesson's network types (a school, a church or community center, an employer, a CDFI or credit union, another ambassador).",
      "Draft your 1-page partnership proposal skeleton: who you are, what you offer (free workshops), what you need (venue, audience, co-promotion), what they get, and the specific ask.",
      "Write your first next action and date for the warmest contact on the list.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What does a partnership proposal offer in exchange for access, per the lesson?", choices: ["Cash payments", "Equity in your business", "Nothing; you just ask", "Value first — free financial literacy workshops — in exchange for venue, audience access, and co-promotion"], answer: 3, why: "The lesson's proposal structure: who you are, what you offer, what you need, what they get, and a specific ask like a 60-minute workshop." },
      { q: "What are the pipeline stages in the lesson?", choices: ["Post, like, share", "Cold, colder, closed", "Awareness → Education → Interest → (engagement and referral)", "Email, call, invoice"], answer: 2, why: "The lesson's simple pipeline moves contacts from awareness, to education, to interest — tracked in a sheet with interest level and next action." },
      { q: "How should ambassadors view each other, per the lesson?", choices: ["As rivals to avoid", "As collaborators — co-hosting creates better events, and the market of people needing financial literacy is enormous", "As irrelevant", "As competition for a fixed pie"], answer: 1, why: "The lesson calls competition thinking a scarcity mindset: co-hosting splits the work and reciprocal referrals build everyone's pipeline." },
    ],
  },
  "10:4": {
    actionTitle: "Draft a Grant Proposal Skeleton",
    actionSteps: [
      "Pick one real program you run or want to run and answer the lesson's 6 core questions in short paragraphs: Who are you, What's the problem (with a local data point), What's your solution, What outcomes (measurable), How much, Why you.",
      "Write your outcomes the lesson's way: people served and a measurable change (for example % improving financial literacy scores).",
      "Open VEDD's Grants & Funding module (or your notes) and note which of the 3 AI writer modes (Auto, Guided, Template) you'd use for this proposal and why.",
      "Create your pipeline tracker row: grant name, funder, amount, deadline, status, and a follow-up date 30 days after your planned submission.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What core questions does every grant proposal answer?", choices: ["Only 'how much money?'", "Your life story in full", "The funder's history", "Who are you, what's the problem, what's your solution, what outcomes, how much it costs, and why you"], answer: 3, why: "The lesson: every proposal answers Who, Problem, Solution, Outcomes, Budget, Why you — with measurable outcomes." },
      { q: "What are the 3 modes of VEDD's AI grant writer?", choices: ["Auto (complete proposal), Guided (section-by-section prompts), Template (brand-aligned templates)", "Fast, Slow, Pro", "Free, Paid, Enterprise", "Draft, Final, Send"], answer: 0, why: "The lesson describes Auto Mode (1500–2000 word proposal), Guided Mode (prompts per section), and Template Mode (Ambassador, Community Development, Fintech templates)." },
      { q: "Why build a grant pipeline instead of applying once?", choices: ["Deadlines don't matter", "Funders prefer spam", "Winners track status and follow up — most funders accept one status inquiry 30 days after submission, and reviewer feedback improves the next application", "It guarantees an award"], answer: 2, why: "The lesson contrasts one-and-forget applicants with winners who track draft → submitted → under review → awarded/rejected and follow up." },
    ],
  },
  "10:5": {
    actionTitle: "Build Your 5-Question Pre/Post Assessment",
    actionSteps: [
      "Write your pre/post assessment using the lesson's 5 questions (budget? emergency fund? know your credit score? satisfaction 1–5? #1 financial stress) — worded for your audience.",
      "Decide when you'll collect each: pre at registration or start, post at the end or 90 days later — write the plan.",
      "List your program's outputs (workshops delivered, people served, hours) and outcomes (% opening savings, credit score change, % with a first budget) in two columns.",
      "Draft one impact story in the lesson's format with brackets for the real details you'll fill after your next workshop.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What is the difference between outputs and outcomes in the lesson?", choices: ["There is none", "Outcomes are guesses", "Outputs require surveys", "Outputs are easy counts (workshops, people served); outcomes are the changes that matter (savings opened, credit scores improved)"], answer: 3, why: "The lesson: track both from day one — outputs are countable activities, outcomes are measurable life changes." },
      { q: "Why use a 5-question pre/post assessment?", choices: ["It replaces teaching", "It creates measurable impact data with minimal participant burden — 1 minute to complete", "It is legally required everywhere", "It impresses funders with length"], answer: 1, why: "The lesson's design: 5 questions, 1-minute completion, collected pre and post to prove change." },
      { q: "What makes an impact story work, per the lesson?", choices: ["Combining real numbers with a personal story — data convinces minds, stories change hearts", "Numbers alone", "Stories alone", "Celebrity endorsements"], answer: 0, why: "The lesson's format pairs the data (account opened, score from X to Y in 90 days) with a named person's story and goal." },
    ],
  },
  "10:6": {
    actionTitle: "Decide: Fiscal Sponsorship or Your Own 501(c)(3)?",
    actionSteps: [
      "Write your honest case for each path from the lesson: what a fiscal sponsor gives you now (grant-eligible immediately, 5–10% admin fee) vs. what forming your own entity costs and unlocks.",
      "Check your projected numbers against the 1023-EZ test: under $50,000/year gross receipts for 3 years and under $250,000 in assets?",
      "Write the formation steps from the lesson as a checklist with your state's name filled in (name check, board of 3+ unrelated members, Articles of Incorporation, bylaws).",
      "Write the ongoing compliance list (annual Form 990, minutes, records, state registration) so the decision includes the upkeep, not just the filing.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What is fiscal sponsorship?", choices: ["A government grant", "Partnering with an existing nonprofit that accepts donations and grants on your program's behalf for a small admin fee (typically 5–10%)", "A tax penalty", "A loan from a nonprofit"], answer: 1, why: "The lesson: fiscal sponsorship makes you grant-eligible immediately without the cost and delay of forming your own entity." },
      { q: "Who qualifies for Form 1023-EZ?", choices: ["Organizations over $1M", "Any organization", "Those projecting under $50,000 in annual gross receipts for the next 3 years and under $250,000 in assets", "Only churches"], answer: 2, why: "The lesson: 1023-EZ ($275) fits most small community programs under those thresholds; the full 1023 ($600) is for larger organizations." },
      { q: "What happens if a 501(c)(3) skips its annual Form 990 for 3 years?", choices: ["Automatic revocation of tax-exempt status", "Nothing", "A small fine only", "An extension is automatic"], answer: 0, why: "The lesson's compliance warning: 501(c)(3) status requires annual 990 filing — missing 3 years causes automatic revocation." },
    ],
  },
  "10:7": {
    actionTitle: "Write a Board-Ready Decision Record",
    actionSteps: [
      "Write the three fiduciary duties from memory, then check them against the lesson (care, loyalty, obedience).",
      "Draft a sample board minute for a decision your program might make: who attended, what was reviewed, the vote, and any conflict disclosed and recused.",
      "Sketch your ideal working board using the lesson's mix: who covers financial review, legal/compliance awareness, and community connection — plus term limits.",
      "Write the founder-control failure in your own words and one structural guard against it for your board.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What are the three fiduciary duties of board members?", choices: ["Speed, growth, and profit", "Hiring, firing, and fundraising", "Privacy, security, and marketing", "Care, loyalty, and obedience"], answer: 3, why: "The lesson: duty of care (informed decisions), duty of loyalty (organization before personal interest, disclose conflicts), and duty of obedience (mission, bylaws, law)." },
      { q: "What makes a board 'working' rather than a name on paper, per the lesson?", choices: ["The most members possible", "Meeting once a year", "A treasurer who actually reviews financials monthly, a mix of financial/legal/community skills, and term limits", "Having the founder's friends"], answer: 2, why: "The lesson's effective board: real monthly financial review, mixed expertise, and term limits (for example 3-year terms, renewable twice) to stay fresh." },
      { q: "Why do undocumented board decisions carry no weight?", choices: ["Minutes are optional paperwork", "If it's not written down, it didn't happen for legal and audit purposes", "Funders never check", "Boards don't need records"], answer: 1, why: "The lesson's governance failures list starts with no documented meeting minutes — undocumented decisions have no legal weight in an audit or dispute." },
    ],
  },
  "10:8": {
    actionTitle: "Map Your Funding Mix",
    actionSteps: [
      "List every funding source your program has or plans (grants, donors, sponsorships, earned revenue) with rough percentages of the total.",
      "Flag any single source over the lesson's 30–40% danger line and write one concrete step to shrink it.",
      "Write your first recurring-giving ask: the monthly amount, who you'll ask, and the specific impact line from the lesson's approach.",
      "Write one earned-revenue idea that fits the lesson's rules (paid corporate workshops while community workshops stay free, or curriculum licensing) and how it supports the mission.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What is the lesson's rule for funding concentration?", choices: ["One big grant is safest", "Donors should be 100%", "Earned revenue is forbidden", "No single funding source should exceed 30–40% of your total budget"], answer: 3, why: "The lesson: grant-only funding creates a funding cliff when the cycle ends — diversification protects the program's survival." },
      { q: "Which source provides the largest and most stable share of nonprofit revenue nationally, per the lesson?", choices: ["Individual donors — especially recurring monthly givers", "Corporate sponsorships", "Government grants", "Merchandise"], answer: 0, why: "The lesson: individual donors provide the largest share of US charitable giving, and recurring monthly giving adds predictable, renewable revenue." },
      { q: "Can a nonprofit charge fees without losing tax-exempt status?", choices: ["Only in December", "Never", "Yes — program-related earned revenue (like paid corporate workshops) is legal as long as it supports the mission", "Only for merchandise"], answer: 2, why: "The lesson: nonprofits can legally earn program-related revenue — charging employers for workshops while keeping community workshops free is the example." },
    ],
  },
  // ── Course 11: Cybersecurity & Privacy Protection ──
  "11:1": {
    actionTitle: "File a Real Privacy Request",
    actionSteps: [
      "Pick one company that holds your data (a bank app, a social platform, a store) and find its privacy policy's rights section ('Data Subject Rights', 'Privacy Request', or 'Do Not Sell My Data').",
      "Write down which rights apply to you from the lesson (know, access, delete, opt out of sale, non-discrimination).",
      "Submit one real request — an access/download of your data or an opt-out of data sale — and note the response deadline (GDPR 30 days, CCPA 45 days).",
      "Write where you would escalate if they ignore you (Data Protection Authority or FTC) so the path is ready before you need it.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "Which right is part of GDPR's set, per the lesson?", choices: ["Right to a free account", "Right to set prices", "Right to anonymity from your own bank", "Right to erasure — request deletion of your data ('right to be forgotten')"], answer: 3, why: "The lesson lists GDPR rights: access, erasure, portability, and objection to automated decision-making." },
      { q: "What does CCPA give California residents?", choices: ["Free internet", "The right to know what's collected, opt out of the sale of their data, delete data, and not be discriminated against for exercising those rights", "Immunity from taxes", "A state credit card"], answer: 1, why: "The lesson's CCPA summary — and it notes many companies apply these rights nationally." },
      { q: "How fast must companies respond to a verified privacy request?", choices: ["GDPR: 30 days; CCPA: 45 days", "24 hours", "One year", "Whenever they like"], answer: 0, why: "The lesson gives the response times: 30 days under GDPR and 45 days under CCPA." },
    ],
  },
  "11:2": {
    actionTitle: "Run the Red-Flag Check on a Real Message",
    actionSteps: [
      "Find one suspicious email or text in your spam/junk folder (do NOT click any link in it).",
      "Score it against the lesson's red-flag checklist: urgency/threat, mismatched sender domain, link mismatch, generic greeting, credential request, unexpected attachment, emotional manipulation.",
      "Write which type it is from the lesson (email phishing, spear phishing, smishing, vishing, whaling).",
      "Write your first-hour response plan from the lesson as if you HAD clicked: disconnect, change the password from a different device, enable 2FA, scan.",
    ],
    actionMinutes: 15,
    quiz: [
      { q: "What makes spear phishing more dangerous than ordinary phishing?", choices: ["It only arrives by mail", "It uses your real personal details — name, employer — to seem legitimate; oversharing on social media increases your attack surface", "It is easier to spot", "It uses bigger fonts"], answer: 1, why: "The lesson: spear phishing is targeted with your personal details, which is why social media oversharing increases your risk." },
      { q: "A message claims to be your bank and demands action. What is the lesson's verification move?", choices: ["Forward it to friends", "Click quickly before it expires", "Verify out-of-band — call the number on your card, not a number in the message", "Reply asking if it's real"], answer: 2, why: "The lesson: verify suspicious requests out-of-band using a number you trust, never one supplied by the suspicious message." },
      { q: "You clicked a phishing link. What are the lesson's first moves?", choices: ["Disconnect from the internet, don't enter credentials, change the targeted password from a different device, enable 2FA", "Keep browsing and hope", "Post about it online first", "Delete the email and forget it"], answer: 0, why: "The lesson's response: disconnect within minutes, then within the hour change the password from a different device, enable 2FA, and check for unauthorized activity." },
    ],
  },
  "11:3": {
    actionTitle: "Audit Your Financial Accounts Today",
    actionSteps: [
      "Go through the lesson's audit for your bank, one brokerage/exchange, and your VEDD account: password 16+ and unique in a manager? 2FA on — authenticator app, not just SMS? Recognized trusted devices? Login alerts on?",
      "Fix the single weakest item you find before you finish this lesson.",
      "Turn on transaction alerts (the lesson says set them at $0 to catch test charges) on your main account.",
      "Check your email on HaveIBeenPwned.com and write which breaches it appears in and what you'll change because of it.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What is a SIM-swap attack?", choices: ["Trading phones with a friend", "A cracked screen problem", "A carrier upgrade", "An attacker convinces your carrier to transfer your number to their SIM, so your SMS codes go to them"], answer: 3, why: "The lesson: SIM-swapping has stolen millions from crypto holders — defenses include a carrier port freeze and switching to authenticator apps." },
      { q: "What is the lesson's defense you request from your carrier?", choices: ["Call forwarding", "A new number monthly", "A port freeze / SIM lock — no number transfers without in-person verification", "Cheaper billing"], answer: 2, why: "The lesson's defense: request a port freeze so your number can't be transferred without in-person verification at a store." },
      { q: "Why set transaction alerts at $0, per the lesson?", choices: ["Banks require it", "So you catch even test charges — the small probes attackers run before a big theft", "It raises your credit score", "To get more notifications"], answer: 1, why: "The lesson: alerts above $0 (yes, $0) catch test charges, and monitoring with tools like HIBP and Credit Karma detects unauthorized access early." },
    ],
  },
  "11:4": {
    actionTitle: "Set Up Your Password Manager and Authenticator",
    actionSteps: [
      "Create your Bitwarden account (or your chosen manager) using your most secure email.",
      "Set your master password as a 5–6 word passphrase, then write it on paper and store it securely offline — no digital copy.",
      "Install the browser extension and mobile app, and import or add your 5 most important logins.",
      "Set up an authenticator app on your primary email account first (the lesson's priority order), and print the backup codes to store with your master password.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What does 'zero-knowledge architecture' mean for a password manager?", choices: ["The provider knows nothing about passwords but stores them in plain text", "You need zero passwords", "The app works without an account", "Your data is encrypted locally with your master password (AES-256) before syncing — even the provider can't read it"], answer: 3, why: "The lesson: even if the provider's servers are hacked, attackers get encrypted gibberish without your master password." },
      { q: "What should a master password look like, per the lesson?", choices: ["A 5–6 random-word passphrase, written on paper and stored securely offline", "Your pet's name and a year", "The same as your email password", "Stored in a phone note"], answer: 0, why: "The lesson's Bitwarden setup: passphrase of 5–6 random words, written on paper, stored securely offline — no digital copy ever." },
      { q: "What is the 2FA priority order from the lesson?", choices: ["Order doesn't matter", "Games, then social, then email", "Email account first (it's the master key), then bank, then crypto, then everything else", "Crypto first, email last"], answer: 2, why: "The lesson's ecosystem: password manager, 2FA on primary email first, authenticator app, hardware key for highest-value accounts, port freeze, monitoring." },
    ],
  },
  "11:5": {
    actionTitle: "Build Your Hot/Cold Wallet Plan",
    actionSteps: [
      "Write your wallet split using the lesson's model: what percentage belongs in cold storage (90%+), what stays hot for active trading (10% or less), and which wallet serves which role.",
      "Write the lesson's transaction verification habits as your personal pre-send checklist (verify address character by character, $1 test transaction first, check contract on an explorer, read approvals, hardware wallet over $500).",
      "Review one wallet you use for unlimited token approvals you'd want to revoke — note it for action, don't rush it.",
      "Write the attack vectors from the lesson (fake site, malicious extension, clipboard hijacking, drainer contracts) and the defense for each.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "How is crypto security fundamentally different from bank security?", choices: ["It isn't", "Banks are always safer in every way", "Crypto has better customer service", "Crypto transactions are irreversible — no fraud department, no insurance, no recovery if your key is compromised"], answer: 3, why: "The lesson contrasts FDIC-insured, reversible bank transactions with crypto's permanence: prevention is the only real protection." },
      { q: "What is the lesson's hot/cold model?", choices: ["Cold wallet for spending, hot for savings", "Cold hardware wallet holds 90%+ of holdings offline; hot wallet holds 10% or less for active trading and DeFi", "Exchanges count as cold storage", "Everything in one hot wallet"], answer: 1, why: "The lesson's model assumes the hot wallet may be compromised someday, so the bulk of holdings stays cold." },
      { q: "What is clipboard hijacking?", choices: ["Malware that replaces a copied wallet address with the attacker's address before you paste — so you verify character by character and send a test first", "A sticky keyboard", "A screen brightness bug", "A type of phishing email"], answer: 0, why: "The lesson lists clipboard hijacking among common attack vectors, with character-by-character verification and a $1 test transaction as the habits that defeat it." },
    ],
  },
  "11:6": {
    actionTitle: "Write Your First-Hour Incident Plan",
    actionSteps: [
      "Write your first-hour checklist from the lesson in order, personalized with your real accounts: change the password from a different trusted device, change it everywhere it was reused, re-verify 2FA, review sessions and log out strangers.",
      "Add the financial layer: your bank's fraud number (from your card, written down), the 3 bureaus for a credit freeze, and IdentityTheft.gov.",
      "Create your incident documentation folder (phone or cloud) and note what goes in it: screenshots, dates/times, agent names, confirmation numbers.",
      "Write the crypto reality from the lesson at the top of the plan so future-you doesn't waste the first hour hoping for a reversal.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What is the first move when you suspect a compromise?", choices: ["Wait a day to see", "Change the compromised account's password from a different, trusted device — speed limits the damage", "Log in repeatedly to check", "Post a warning online"], answer: 1, why: "The lesson's first hour: change the password from a trusted device, change reused passwords everywhere, enable or re-verify 2FA, and check for unfamiliar sessions." },
      { q: "If financial accounts are involved, what does the lesson add?", choices: ["Only change your email", "Hope the bank notices", "Call the issuer to freeze and dispute, place a fraud alert or credit freeze with all three bureaus, and file at IdentityTheft.gov", "Close all accounts forever"], answer: 2, why: "The lesson: the Fair Credit Billing Act limits liability when reported quickly, bureau freezes block new accounts in your name, and IdentityTheft.gov creates the official record." },
      { q: "Why document the incident as you respond?", choices: ["The records are essential for disputing charges, filing a police report, or proving downstream fraud later", "For social media content", "It is busywork", "Support agents require a diary"], answer: 0, why: "The lesson: screenshots, timestamps, agent names, and confirmation numbers are essential evidence for disputes and reports." },
    ],
  },
  "11:7": {
    actionTitle: "Set Your Small-Business Data Rules",
    actionSteps: [
      "List the personal data your business or workshops actually collect (names, emails, phones) and cross out anything you don't truly need.",
      "Move your contact list into one reputable home (restricted-sharing sheet or a CRM free tier) instead of scattered notes, per the lesson.",
      "Write your consent line for sign-in sheets: how attendees explicitly agree (or don't) to join your email list — a sign-in sheet alone is not consent.",
      "Set up your separation: a dedicated business email (and browser profile if you can) so business and personal risk don't share a blast radius.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "When does protecting data become YOUR responsibility, per the lesson?", choices: ["Only when you hire employees", "Only after a breach", "Never for small programs", "The moment you collect any customer, client, or workshop-attendee data — names, emails, phone numbers"], answer: 3, why: "The lesson: collecting personal data creates responsibility and legal exposure — it applies to ambassadors running workshops, not just big businesses." },
      { q: "What is the lesson's data collection rule?", choices: ["Buy contact lists", "Collect everything, just in case", "Collect only the data you actually need — don't ask for a Social Security Number to register for a free workshop", "Ask for more data to look professional"], answer: 2, why: "The lesson's practical practices start with collecting only what's needed and storing lists in a reputable, restricted platform." },
      { q: "Why separate business and personal accounts and devices?", choices: ["It doubles your storage", "It limits the blast radius if either side is compromised and keeps records clean for tax and grant reporting", "Banks require two phones", "It looks impressive"], answer: 1, why: "The lesson: separation limits compromise damage and makes professional boundaries and accurate records easier." },
    ],
  },
  // ── Course 12: Entrepreneurship & Business Building ──
  "12:1": {
    actionTitle: "Start Your LLC Formation Checklist",
    actionSteps: [
      "Write your formation sequence from the lesson as a checklist: choose your state (where you primarily do business), check your business name's availability, file Articles of Organization, then EIN, operating agreement, business checking.",
      "Look up your state's actual Articles filing fee (the lesson's range is $50–150) and write your real first-year cost estimate including annual report and registered agent if you need one.",
      "Write the 'after formation' profile list from the lesson (business email, Google Voice number, simple website, updated LinkedIn) with a target date for each.",
      "Write one sentence: which personal asset are you protecting by separating yourself from the business?",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What is the correct formation order, per the lesson?", choices: ["EIN → name → checking → Articles", "Business checking → Articles → name", "Website → EIN → Articles", "Articles of Organization → EIN → Operating Agreement → Business checking"], answer: 3, why: "The lesson's key takeaway gives the sequence: Articles of Organization → EIN → Operating Agreement → Business checking." },
      { q: "Why form an LLC instead of staying a sole proprietor?", choices: ["It separates you from the business, protecting personal assets (home, car, bank account) if the business is sued", "It eliminates all taxes", "It guarantees customers", "It is free everywhere"], answer: 0, why: "The lesson: sole proprietors risk personal assets in a lawsuit; an LLC separates you from the business, with tax flexibility as an added benefit." },
      { q: "What must happen immediately after formation, per the lesson?", choices: ["Rent office space", "Hire employees", "Open a business checking account — never mix personal and business money", "Buy a vehicle"], answer: 2, why: "The lesson calls the business checking account an immediate step: never mix personal and business money." },
    ],
  },
  "12:2": {
    actionTitle: "Lay Your Business Credit Foundation",
    actionSteps: [
      "Write your Phase 1 foundation from the lesson with dates: LLC + EIN done?, business checking open?, free DUNS number requested at dnb.com?",
      "Pick your first 3 Net-30 vendor accounts from the lesson's starters (Uline, Quill, Grainger) and note what small first order each would be for your business.",
      "Write your payment rule from the lesson on the plan: pay vendor invoices EARLY, not just on time — and why PAYDEX rewards it.",
      "Write the Phase 2 targets (secured business card, then bank card via Nav guidance) as month 3–9 goals, not this week's tasks.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What are the first business credit steps, per the lesson?", choices: ["Apply for the biggest loan available", "Use personal cards for everything", "Wait a year doing nothing", "Get a DUNS number and open 3–5 Net-30 vendor accounts that report to Dun & Bradstreet"], answer: 3, why: "The lesson's sequence: foundation (LLC, EIN, checking, DUNS), then Net-30 vendors like Uline and Quill that report to D&B without a personal credit check." },
      { q: "How does PAYDEX reward you?", choices: ["For ordering more", "For paying vendor invoices BEFORE the due date, not just on time", "For having a logo", "For paying exactly on the due date"], answer: 1, why: "The lesson: pay early — the PAYDEX score rewards payment before the due date." },
      { q: "What does a strong profile (PAYDEX 80+, 6+ trade lines, 1+ year) unlock?", choices: ["Business credit cards with $5,000–50,000 limits, SBA microloans up to $50,000, CDFI financing, and more", "Nothing new", "Personal loan forgiveness", "Free rent"], answer: 0, why: "The lesson's funding list: business cards, SBA Microloans, SBA 7(a) for established businesses, and CDFI loans with flexible criteria." },
    ],
  },
  "12:3": {
    actionTitle: "Price Your First Workshop",
    actionSteps: [
      "List the lesson's revenue streams and mark which ones you can realistically start in the next 90 days.",
      "Price your workshop using the lesson's tiers: what your community version costs (free/donation, reputation), what a corporate lunch-and-learn version costs ($500–1,500), and what a school program might pay.",
      "Write your Month 1 plan from the lesson's 90-day model with your real targets (2 free workshops, 5 referrals, reputation phase).",
      "Write the CAN / CANNOT list from the lesson where you'll see it before any client conversation — especially the line between education and investment advice.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "How many revenue streams does the lesson's model name?", choices: ["Three", "Seven: referrals, workshops, coaching, corporate programs, grants, content, and trading income", "Unlimited, undefined", "One — referrals only"], answer: 1, why: "The lesson's key takeaway counts 7 streams — sustainable ambassador businesses don't rely on referrals alone." },
      { q: "What is the lesson's pricing logic?", choices: ["Only charge schools", "Charge everyone the maximum", "Free for community (build reputation and referrals), paid for corporate — organizations with budgets pay for your expertise", "Never charge anyone"], answer: 2, why: "The lesson's tiers: community workshops free or donation, corporate lunch-and-learns $500–1,500, school programs often grant-funded or honorarium." },
      { q: "What can ambassadors NOT do, per the lesson's boundaries?", choices: ["Give specific investment advice or manage others' money — ambassadors educate", "Teach budgeting", "Share their own results with disclosure", "Explain how the platform works"], answer: 0, why: "The lesson's legal/ethical boundary: ambassadors teach financial literacy and can share their own results with full disclosure, but never give investment advice." },
    ],
  },
  "12:4": {
    actionTitle: "Build Your 12-Month Projection",
    actionSteps: [
      "Build the lesson's simple P&L projection for your business: revenue lines (workshops × price, coaching clients × sessions × rate, referrals × commission, grant ÷ 12) with your real assumptions.",
      "List your monthly expenses from the lesson's categories (LLC fee ÷ 12, software, marketing) and calculate your break-even point.",
      "Add the cash-flow reality check: mark when money actually lands (Net-30 corporate invoices, quarterly grants, quarterly tax dates) against when expenses hit.",
      "Write one SMART goal from the lesson's framework — specific, measurable, achievable, relevant, time-bound — for the next 6 months.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What do financial projections force you to clarify, per the lesson?", choices: ["Your logo design", "Your competitors' secrets", "Nothing; they're just for banks", "How many clients, at what price, and what it costs to deliver — plus your break-even point"], answer: 3, why: "The lesson: a projection is a thinking tool that forces real revenue assumptions, break-even, and cash-flow planning — and every grant proposal requires a budget." },
      { q: "Why is cash flow different from profit?", choices: ["Profit arrives first, always", "It isn't", "P&L shows profit; cash flow shows when money is actually in your account — grants pay quarterly and corporate clients may pay Net-30 while expenses are monthly", "Cash flow ignores expenses"], answer: 2, why: "The lesson's cash-flow traps: grant payments come quarterly or annually, workshops may pay 30 days after invoice, and taxes are quarterly." },
      { q: "Which goal is written the SMART way?", choices: ["'Make more money soon'", "'Onboard 5 corporate workshop clients by Q2'", "'Be successful'", "'Grow my business'"], answer: 1, why: "The lesson's SMART example is specific and measurable with a deadline — 'onboard 5 corporate workshop clients by Q2' — versus vague wishes." },
    ],
  },
  "12:5": {
    actionTitle: "Build Your Grant Application Portfolio",
    actionSteps: [
      "Write which grant categories you qualify for from the lesson (CDFI/DOL community finance, targeted SBA/private grants, workforce development) and why, in one line each.",
      "Pick 3 real grant sources from the lesson's federal and foundation lists to research first, and write what program each would fund.",
      "Set up your cycle calendar from the lesson: mark each deadline 60 days out and plan a portfolio of 3–7 active applications, not one.",
      "Open VEDD's Grants & Funding page in the app and note the 4 tools it gives you (scanner, grant cards, proposal generator, tracker) and which one you'll use first.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "Which grant sources does the lesson name for ambassadors?", choices: ["Only lottery winnings", "Only crypto grants", "Personal loans", "CDFI, DOL, NSF, SBA, and private foundation grants"], answer: 3, why: "The lesson: ambassadors qualify for CDFI, DOL (WIOA), NSF STEM, SBA programs, and foundations like JPMorgan Chase and Bank of America." },
      { q: "Why maintain 3–7 active applications at once?", choices: ["Most grants have 5–20% approval rates — it's a numbers game, and different grants fund different program elements", "Funders reward volume with automatic awards", "It looks busy", "Deadlines are flexible"], answer: 0, why: "The lesson's cycle management: layering multiple applications funds more of the program, and successful first applications can lead to multi-year renewals." },
      { q: "What does VEDD's Grants module provide, per the lesson?", choices: ["Only a calendar", "A loan officer", "An AI grant scanner, grant cards with deadlines and relevance scores, an AI proposal generator, and an application tracker", "Free money with no application"], answer: 2, why: "The lesson lists the module's four parts: scanner, grant cards (title, funder, amount, deadline, eligibility, relevance), proposal generator in 3 modes, and the pipeline tracker." },
    ],
  },
  "12:6": {
    actionTitle: "Document One System So It Runs Without You",
    actionSteps: [
      "Pick one process you repeat (client onboarding, workshop delivery, or the attendee follow-up sequence) and document it step by step from the lesson's systems list.",
      "Write the follow-up sequence concretely: the 3 emails over 30 days after a workshop, what each one says, and where the referral invitation lives.",
      "List the tasks a virtual assistant could take from the lesson (scheduling, inbox, social scheduling, invoices, research) and estimate your hours/week they would free.",
      "Write your mission metrics next to your revenue metrics from the lesson: families improved, young people reached, grant funding secured for the community.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "How do businesses scale, per the lesson?", choices: ["On the founder's personal heroics", "By working longer hours forever", "By raising prices only", "On documented systems — processes written step by step so they deliver consistently without your personal presence"], answer: 3, why: "The lesson's progression: solo practitioner → productized services → digital products, all built on documented systems like onboarding and workshop delivery." },
      { q: "Who should your first hire be, per the lesson?", choices: ["A co-founder", "A virtual assistant for admin (scheduling, inbox, social, invoices, research) — freeing your time for workshops, relationships, and strategy", "Nobody, ever", "A salesperson"], answer: 1, why: "The lesson: a VA at $15–25/hour for 10 hours/month (~$200) frees time that can generate far more in high-value work only you can do." },
      { q: "How do the most successful ambassadors measure success, per the lesson?", choices: ["Both revenue AND community impact — families improved, access created, young people educated", "Revenue only", "Follower counts", "Hours worked"], answer: 0, why: "The lesson's VEDD mission metric counts families' financial improvement and grant funding secured alongside income — financial democratization, not just revenue." },
    ],
  },
  "12:7": {
    actionTitle: "Plan a Month of 80/20 Content",
    actionSteps: [
      "List the free channels from the lesson you'll actually use (local Facebook groups, NextDoor, a partner cross-promotion, your email list, local press) and pick your top 2.",
      "Draft 4 pieces of genuinely useful content (a budgeting tip, a credit myth debunked, a real community story) — that's your 80%.",
      "Draft 1 direct promotion piece for your workshop or referral link — that's your 20%.",
      "Create one UTM-tagged link with Google's Campaign URL Builder for your next post and add a 'How did you hear about us?' field to your registration process.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What is the lesson's 80/20 content rule?", choices: ["80% video, 20% text", "80% genuinely useful content with no ask; only 20% direct promotion", "Post 80 times, rest 20 days", "80% promotion, 20% useful"], answer: 1, why: "The lesson: leading with value builds trust with an audience often targeted by predatory financial marketing — the ask comes after trust." },
      { q: "Which channel does the lesson call the highest-ROI one you own outright?", choices: ["A billboard", "A social platform's algorithm", "Your email list", "Paid ads"], answer: 2, why: "The lesson: the email list is the highest-ROI channel you own, unlike social algorithms that change constantly." },
      { q: "How do you track what works without paid tools, per the lesson?", choices: ["UTM-tagged links on every post plus a 'How did you hear about us?' field on registrations (and free Google Analytics)", "Guess", "Buy enterprise software", "Count likes only"], answer: 0, why: "The lesson: simple, consistent free tracking beats enterprise software for a bootstrap operation." },
    ],
  },
  "12:8": {
    actionTitle: "Name Your Ceiling and Your Next Hire",
    actionSteps: [
      "Write which of the lesson's three ceilings you're closest to (time, knowledge, trust) and the evidence from your last month.",
      "Write your gradual hiring order from the lesson with your trigger for each: VA first (5–10 hrs/week), then a co-facilitator trained on your exact curriculum, then a community manager — each hired only on proven revenue.",
      "Design one recurring-revenue element from the lesson (quarterly employer retainer, paid monthly community membership, or a multi-year grant-funded program) and write who it's for.",
      "Write your blend in one line: free impact work + one-time paid engagements + recurring revenue.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What are the three growth ceilings for solo operators?", choices: ["Money, luck, and location", "Price, product, and place", "Hiring, firing, and training", "Time, knowledge, and trust — each requires a different solution"], answer: 3, why: "The lesson: systematize to break the time ceiling, partner or specialize for the knowledge ceiling, and expand networks for the trust ceiling." },
      { q: "What is the lesson's hiring rule?", choices: ["Never delegate", "Hire ahead of projected revenue", "Never hire based on projected future revenue — hire based on revenue you already have, VA first", "Hire a full team on day one"], answer: 2, why: "The lesson's sequence is gradual and revenue-backed: VA, then co-facilitator, then community manager." },
      { q: "What creates long-term stability in the revenue model?", choices: ["A single big client", "Recurring revenue — retainers, memberships, multi-year grant programs — blended with free impact work and one-time engagements", "Raising prices every month", "One-time workshops only"], answer: 1, why: "The lesson: one-time workshops create one-time income; recurring revenue creates stability, and the sustainable model blends all three." },
    ],
  },
  // ── Course 13: VEDD Platform Mastery (paper/shadow practice only) ──
  "13:1": {
    actionTitle: "Read Your Own Auto-Synced Record",
    actionSteps: [
      "Open your Trade Performance card in the app and look at your last 5 trades (or the paper equivalent if you have none yet).",
      "For each, note how it got recorded — 'Auto-Synced' from a connected account or 'Auto (MT5)' from the EA — using the lesson's tags.",
      "Check one closed trade against your broker's own record: does the profit/loss match what the broker shows?",
      "Write one sentence: which trades would a manual journal most likely have skipped, and what lesson would that gap have taught wrong?",
    ],
    actionMinutes: 15,
    quiz: [
      { q: "How does VEDD log trades automatically?", choices: ["You type them in after each session", "A weekly email import", "Screenshots you upload", "It checks connected accounts every 20 seconds; new positions are recorded as they appear and outcomes are pulled from the broker when they close"], answer: 3, why: "The lesson: connect TradeLocker or MT5 once — positions are recorded the moment they appear and the real P&L comes straight from your broker." },
      { q: "What is the Paper Trade AI Journal?", choices: ["A parallel journal recording what the AI's confirmed calls would have produced, resolved at the 1-hour, 4-hour, and 24-hour marks as WIN, LOSS, or BREAKEVEN", "Your personal diary", "A paper notebook the AI mails you", "A list of stocks"], answer: 0, why: "The lesson: every AI-confirmed trade is recorded as a paper trade and auto-resolved against live prices — and the AI reads its own accuracy back into future decisions." },
      { q: "Why does automatic logging matter for the learning brain?", choices: ["It impresses other traders", "It makes the app faster", "The brain learns from ALL your trades — not just the ones you remembered to write down after a good week", "It deletes losing trades"], answer: 2, why: "The lesson: complete history lets the brain find your real winning patterns — which sessions, confluence grades, and directions actually win for you." },
    ],
  },
  "13:2": {
    actionTitle: "Price a Brain Listing on Paper",
    actionSteps: [
      "Write the cold-start problem in your own words: why does a brand-new trader's AI start at a disadvantage?",
      "Take the lesson's example listing (85 trades, 6 pairs, 120 days old, 63% win rate, 74 VEDD) and check it against the guardrails: does it clear the 10-trade minimum?",
      "Using the 4 pricing factors from the lesson (age, distinct pairs, trade count, win rate), write which factor you'd improve in your own history before listing it.",
      "Write the guardrail that protects buyers from recycled data: why can't purchased data be re-sold or counted toward your own listing?",
    ],
    actionMinutes: 15,
    quiz: [
      { q: "What is the cold-start problem?", choices: ["Servers are slow in winter", "Wallets take time to sync", "Charts load slowly", "A new trader has zero history, so their AI has zero learned patterns to work from"], answer: 3, why: "The lesson: VEDD's AI gets smarter about YOUR trading as your history grows — a newcomer starts with a blank slate." },
      { q: "How are marketplace prices set?", choices: ["A flat 100 VEDD for all", "Computed from age, distinct pairs, trade count, and win rate — clamped between 5 and 500 VEDD, with the suggested price shown before listing", "By auction", "Sellers pick any price"], answer: 1, why: "The lesson's pricing: formula-driven from those four factors, clamped 5–500 VEDD; sellers may set their own price within the range." },
      { q: "Why can sellers sell the same listing to unlimited buyers?", choices: ["Sales are non-exclusive — data isn't a physical good; the seller keeps their data and earns from every buyer", "It's a glitch", "Buyers share accounts", "The data expires after one sale"], answer: 0, why: "The lesson's key design: the sale is non-exclusive — the seller keeps their own data while copies merge into each buyer's brain, tagged 'purchased_brain'." },
    ],
  },
  "13:3": {
    actionTitle: "Set Your Copy Trading Guardrails (Paper First)",
    actionSteps: [
      "Open the copy trading leaderboard in the app and study one trader's real record: win rate and history — no copying yet.",
      "Write your paper-mode evaluation plan from the lesson: mirror them in Paper mode for a few weeks and what you'll measure before ever considering Real mode.",
      "Write your personal hard limits as if for Real mode: your Max Lot Size cap and the daily-loss backstop you'd set.",
      "Work the lesson's skipped-copy example: explain in writing why the trade was skipped at 180% margin and why that protects you.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What does copy trading mirror, and at whose size?", choices: ["Only their winning trades", "Another trader's positions onto your account automatically — at YOUR lot size, never theirs", "Their account balance", "The leader's positions at the leader's lot size"], answer: 1, why: "The lesson: you pick a trader from the leaderboard, set your risk limits, and their trades mirror to you at your size." },
      { q: "Why start in Paper mode?", choices: ["Real mode is being discontinued", "It's cheaper to subscribe", "Copied trades mirror into your simulated account so you can evaluate a trader for weeks with no real money at risk", "Leaders prefer it"], answer: 2, why: "The lesson calls paper mode the professional way to evaluate a trader — your paper balance moves with real prices while no real money is at risk." },
      { q: "In Real mode, what happens when a copied trade fails a safety gate?", choices: ["It is SKIPPED and the reason is recorded on your copy log — the gates cannot be overridden", "It executes anyway", "Your account is closed", "The leader is fined"], answer: 0, why: "The lesson: Real mode's hard gates (fresh data, margin above the 200% floor, Max Lot cap, daily-loss backstop) skip the trade and log the reason — protecting the account over following the leader." },
    ],
  },
  "13:4": {
    actionTitle: "Judge a Trade Like the Veteran",
    actionSteps: [
      "Take one recent paper signal or setup and write the Bull Case: the strongest honest argument FOR taking it.",
      "Write the Bear Case against it: hunt every structural risk (HTF conflict, news timing, divergence) the way the lesson's second pass does.",
      "Now judge it with the Veteran's traits from the lesson — capital preservation first, far more likely to skip, zero ego — and write the verdict with your reasoning.",
      "Write when YOU would toggle Deep Reasoning Mode on (live accounts, prop challenges, larger sizes) versus staying on the fast path (high-frequency paper scanning).",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "How does Deep Reasoning Mode decide?", choices: ["One fast AI pass", "A coin flip between two models", "The user votes", "A structured debate: one pass argues the Bull Case, a second argues the Bear Case, and a Veteran Judge reasoning model makes the final call"], answer: 3, why: "The lesson: the single pass tends to be agreeable, so Deep Reasoning replaces it with a bull/bear debate modeled on elite trading desks." },
      { q: "What defines the Veteran Judge's style?", choices: ["Optimizes for trade count", "Maximum aggression", "Capital preservation over profit, far more likely to skip a setup than take it, zero ego, never widens risk to chase", "Always sides with the bull case"], answer: 2, why: "The lesson lists the judge's deliberate traits — if the bear case is stronger, the answer is no." },
      { q: "In the lesson's audited example, why was a 74%-confidence EURUSD buy rejected?", choices: ["The confidence was too high", "High-impact USD news in 40 minutes plus H4 RSI divergence — the news risk violated capital preservation", "The pair was wrong", "The chart was unclear"], answer: 1, why: "The lesson's example: the bull case was real, but the judge rejected on news risk and saved the full reasoning trail with the decision." },
    ],
  },
  "13:5": {
    actionTitle: "Set Up Your Consistency Toolkit (On Paper)",
    actionSteps: [
      "Write a sample firm's rules as your test case: a 5% daily drawdown limit and a profit target — then calculate VEDD's 80% buffer stop (4%) and why the buffer exists (floating P&L, spread, slippage).",
      "Write the two consistency rule types from the lesson and which firm style each matches (profitable-days quota vs. max single-day profit).",
      "In the app, open a connected account's detail page and find the Consistency Monitor card — note where the per-account switch and cap % live (just look; change nothing on a live account without a plan).",
      "Work the near-target example: at $6,500 of an $8,000 target, write why risk trims to half and what you'd protect.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "Why does the engine stop at 80% of the daily drawdown limit?", choices: ["To finish early", "Firms require 80%", "It increases profits", "Floating P&L, spread widening, and slippage can push you past a limit you thought you hadn't hit — experienced passers never ride the wall"], answer: 3, why: "The lesson: with a 5% firm limit, VEDD halts at 4% — the buffer absorbs the slippage between what you see and what the firm measures." },
      { q: "Why is the max-single-day-profit rule a per-account switch?", choices: ["Not every firm enforces that rule — forcing it on an account that doesn't need it costs trading opportunity, and each firm has its own cap %", "To save storage", "It's a display preference", "All firms share one cap"], answer: 0, why: "The lesson: the rule lives on the account itself (durable, survives restarts) with its own on/off switch and cap, because firms differ." },
      { q: "What does the Consistency Monitor always show?", choices: ["Advertisements", "Only your balance", "WHY size is being tapered or trades are blocked, in plain English — plus your live ratio and today's P&L vs. total profit", "Other traders' accounts"], answer: 2, why: "The lesson: the card shows the live ratio, today's P&L against total profit, and a plain-English explanation of any taper or block." },
    ],
  },
  // ── Course 14: AI for Business Owners ──
  "14:1": {
    actionTitle: "Write Your One-Page Business Profile",
    actionSteps: [
      "Write your Business Profile using the lesson's contents: what you sell and what it costs, who your customers are, hours, location, how people reach you, how you talk, and what makes you different from the place down the street.",
      "Save it where you can paste it in one move (a note on your phone) — this is the training you reuse every conversation.",
      "Give the AI one weak order first ('write a post about my sale') and read the generic result.",
      "Re-run it as a trained order with all three parts — the JOB, the BACKGROUND (paste your profile + the facts), and what DONE looks like — and compare the two outputs line by line.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "Why does AI underperform for most owners on the first try?", choices: ["The tool is broken", "AI only works for big companies", "It needs a subscription to think", "They use it like a search engine — it performs like a new hire only after it's trained on your business"], answer: 3, why: "The lesson's frame: a search engine gives the internet's answer; a new hire gives YOUR answer once trained — on day one the AI knows nothing about your shop." },
      { q: "What is the Business Profile?", choices: ["A tax document", "One page about your business — what you sell and its prices, your customers, hours, location, your voice, and what makes you different — pasted in at the start of every conversation", "A list of competitors", "A social media bio"], answer: 1, why: "The lesson calls it the single highest-value page in the course: write it once, use it every time." },
      { q: "What are the three parts of a trained order?", choices: ["The JOB (what to make), the BACKGROUND (profile + facts), and what DONE looks like", "Please, thank you, and hurry", "Short, shorter, shortest", "Price, photo, and posting time"], answer: 0, why: "The lesson's order structure: job, background, and the definition of done — every time." },
    ],
  },
  "14:2": {
    actionTitle: "Clear a Real Message Pile With Drafts",
    actionSteps: [
      "Load your Business Profile and take 3 real waiting messages (a customer question, a review, an unchased follow-up) — draft each reply with the AI in your voice.",
      "Read every draft like the boss: fix any fact, price, or promise before anything sends. You approve; nothing auto-sends.",
      "Write your #1 Question draft — the question you answer fifty times — perfectly, once, and save it as a reusable reply.",
      "Time the whole pile and write down how long it took versus your usual hour.",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "How much time does the message pile take, and what do drafted replies do to it?", choices: ["It only exists for big businesses", "One to two hours a day in fragments; with your profile loaded, AI drafts each reply from a few words and the pile takes minutes", "Drafts make it slower", "10 minutes a day; no change"], answer: 1, why: "The lesson: the phone pile eats 1–2 hours daily; you read, tap approve, send — an hour's pile takes about ten minutes." },
      { q: "Which three drafts cover most of the pile?", choices: ["Menus, maps, and hours", "Ads, logos, and slogans", "Review replies, follow-ups, and your #1 most-asked question", "Invoices, taxes, and payroll"], answer: 2, why: "The lesson's three reusable drafts: every review answered calmly, follow-ups that recover forgotten money, and the question you always get, drafted once perfectly." },
      { q: "What is the rule that keeps marketing yours?", choices: ["AI drafts, the owner approves — nothing posts itself and nothing goes out without your approval", "Post everything immediately", "Let the AI run the account", "Copy competitors' posts"], answer: 0, why: "The lesson's rule for the one-sitting marketing batch: AI drafts, you approve — a month of posts built in one sitting, never auto-posted." },
    ],
  },
  "14:3": {
    actionTitle: "Turn Bullet Points Into a Real Quote",
    actionSteps: [
      "Take a real upcoming job and write only the bullet points: the work, the materials, the total — the part you already know.",
      "With your profile loaded, have the AI format it into a clean quote or invoice in your business's name, then check every number before it could ever send.",
      "Do one line-by-line check the lesson's way: match a recent vendor bill against what you actually ordered or received, and flag any mismatch.",
      "Write your weekly price-check routine: which vendor prices you'll compare, and the lesson's benchmark (hours of checking down to 15–20 minutes).",
    ],
    actionMinutes: 25,
    quiz: [
      { q: "What is your part versus the AI's part in quotes and invoices?", choices: ["The AI invents the prices", "You type, the AI guesses", "The AI sends it without review", "You supply the bullets (the work, materials, total); the AI does the typing and formatting"], answer: 3, why: "The lesson: you already do the hard part — knowing the job and the price; the slow typing is what the AI takes." },
      { q: "What did the Arkansas gift-wrap founders catch, per the published example?", choices: ["A cheaper building", "A bad review", "Mismatches between purchase orders and shipping records that exposed vendor billing errors — disputed charges and avoided chargebacks", "A new product line"], answer: 2, why: "The lesson's OpenWorks example: matching orders to bills line by line exposed errors worth real money — the habit matters more than the software." },
      { q: "What happened to the Fargo sign shop's weekly price checks?", choices: ["They were outsourced", "Work that took hours every week dropped to 15–20 minutes with AI doing the checking — saving 2–5 hours a week", "Nothing changed", "They doubled"], answer: 1, why: "The lesson's second published example: the production specialist's inventory and price-check work fell from hours to about twenty minutes." },
    ],
  },
  "14:4": {
    actionTitle: "Write Your 30-Day Starter Plan",
    actionSteps: [
      "Pick your THREE tasks from the lesson: one message task, one marketing task, one paperwork task — write them with the week each belongs to (Week 1 profile + messages, Week 2 marketing sitting, Week 3 paperwork).",
      "Write your aim task: list 5 specific businesses or customer types that actually buy what you sell (the grower's lesson: the right doors, not random doors) and draft one outreach in your voice.",
      "Write the 3 guardrails from the lesson on the plan itself: no private data in, every number checked before it sends, a human (you) stands behind it.",
      "Put the Week 4 measurement on your calendar now: count the hours you got back, keep what worked, drop what didn't.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What does growth with AI actually consist of, per the lesson?", choices: ["Tricks and hacks", "Buying followers", "Posting more often at random", "Aim (the right customers) plus speed (answers when they ask)"], answer: 3, why: "The lesson: growth is aim + speed — the Charleston grower's targeted outreach lifted his response rate from 20% to 75% in the published example." },
      { q: "Which is one of the lesson's 3 guardrails?", choices: ["Never paste private customer information, passwords, or bank details into the AI", "Paste customer data freely", "Let the AI promise anything to close a sale", "Never check the AI's numbers"], answer: 0, why: "The guardrails: no private data in, always check prices/dates/numbers/promises before anything sends, and be straight with customers that a human stands behind it." },
      { q: "How does the 30-day plan work?", choices: ["Hire an agency", "Change everything at once", "Pick three tasks — one message, one marketing, one paperwork — one per week, then in week 4 count the hours you got back and keep what worked", "Wait 30 days before starting"], answer: 2, why: "The lesson's starter plan: Week 1 profile + messages, Week 2 one marketing sitting, Week 3 one paperwork task, Week 4 measure the hours." },
    ],
  },
  "14:5": {
    actionTitle: "Set Your AI Credit Budget + Reserves",
    actionSteps: [
      "Write your daily AI cap in dollars — the most the meter can spend in a day, no exceptions. A cap is a spend limit, never a stop sign on the work itself.",
      "Name your money hours (your London and New York — the times AI help actually makes or saves money) and reserve part of the cap for each. Everything else only spends what is left over.",
      "Write your degrade rule: when credits run dry, what still runs on plain rules/templates with no AI, and what honestly waits until tomorrow? Label it — never fake an AI answer.",
      "Pick your cost-per-outcome number: credits spent this week divided by outcomes that mattered (replies sent, quotes out, hours saved). Write where you will check it weekly, and who/what watches the pool before your money hours — your watchdog.",
    ],
    actionMinutes: 20,
    quiz: [
      { q: "What is a budget cap in AI credit stewardship?", choices: ["A target to spend up to every day", "A hard daily spend limit — when it is hit, work degrades to rules-only instead of the meter running free", "A suggestion the AI can ignore", "Only for big companies"], answer: 1, why: "The lesson: the cap is a spend limit, never a trade/work lock. VEDD's $3.50/day pool degrades to deterministic rules when dry, honestly labeled." },
      { q: "Why reserve credits by session, like $2.00 London + $1.50 New York?", choices: ["To spend more overall", "So low-value overnight jobs cannot eat the budget before the money hours arrive", "Reserves are just accounting decoration", "To make the bill bigger"], answer: 1, why: "The lesson's incident: the whole pool drained before London opened. Session reserves protect the hours that pay; other work spends only released surplus." },
      { q: "What does cost per outcome tell you that total spend does not?", choices: ["Nothing, spend is spend", "Whether each dollar bought a result — replies, quotes, hours saved — or just bought activity", "The AI's favorite color", "How to avoid budgets"], answer: 1, why: "The lesson: stewardship grades the bag by outcomes per dollar, and a watchdog projects the balance before your money hours so a drain gets flagged, not discovered." },
    ],
  },
};
