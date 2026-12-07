/**
 * vault-practice.ts — PRACTICE manifest for the Vault Home daily lessons.
 *
 * For every daily lesson (10 core + 9 marketing): one hands-on ACTION
 * (apply the day's word / produce the real thing) and a 3-question
 * TEST-OUT quiz answerable from that lesson's own teaching — the same
 * practice system as Ambassador Training and the Workforce Academy.
 *
 * Rules baked in: phone-doable actions, trading practice is paper /
 * shadow only (never live money), the verse backs the principle and
 * never a profit promise, marketing follows the brand guardrails (no
 * fabricated testimonials, no profit claims, warm outreach only,
 * education first), plain language throughout.
 */

import type { LessonPractice } from "./ambassador-practice";

export const VAULT_PRACTICE: Record<string, LessonPractice> = {
  // ── Core track ──────────────────────────────────────────────────────
  "core-1": {
    actionTitle: "Read the Fight: Chart Check in Practice",
    actionSteps: [
      "Open the app in practice (paper / shadow) mode and pull up any chart — no real money today.",
      "Pick three candles in a row and say out loud, for each one: buyers pushed it up, or sellers pushed it down.",
      "Write in your trade journal which side is winning the fight right now, and one line on why you read it that way.",
      "Close it there. Knowledge before money — today the win is reading the chart, not taking the trade.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "In this lesson, what is a chart?",
        choices: [
          "A scoreboard for your account balance",
          "A guarantee of where price goes next",
          "A list of trades other people took",
          "A picture of price fighting over time",
        ],
        answer: 3,
        why: "The lesson defines a chart as a picture of price fighting over time — buyers push it up, sellers push it down.",
      },
      {
        q: "What does each candle on the chart stand for?",
        choices: [
          "A fee the broker charges",
          "One round of the fight between buyers and sellers",
          "One full day in your journal",
          "One lesson in the Path",
        ],
        answer: 1,
        why: "The lesson says every candle on the chart is one round of the fight.",
      },
      {
        q: "If you can't read the chart yet, what does the lesson say?",
        choices: [
          "Risk a small amount so you learn faster",
          "Ask the group chat what to buy",
          "Don't risk a dollar yet — learn in practice first",
          "Copy the biggest trader you can find",
        ],
        answer: 2,
        why: "Knowledge before money, always — VEDD starts you in paper trades and shadow watching until the knowledge is really yours.",
      },
    ],
  },
  "core-2": {
    actionTitle: "Set Your Line While You're Calm",
    actionSteps: [
      "Before any trade, write your risk rule in your journal in one sentence: where the stop goes and how big you will trade — written while you are calm.",
      "Open practice mode and set up one practice trade with the stop and the size decided BEFORE you enter.",
      "Let it play out without moving the line. If your feelings get loud, write that in the journal instead of touching the trade.",
      "When it closes, review one thing: did you keep the line you set while calm?",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "What is a risk rule?",
        choices: [
          "A hot tip you get from another trader",
          "A line you set while you're calm that protects you when you're not",
          "A rule your broker sets for you",
          "A limit on how often you can open the app",
        ],
        answer: 1,
        why: "The lesson defines a risk rule as a line you set while calm that protects you when you are not.",
      },
      {
        q: "When do you draw the risk rule?",
        choices: [
          "Before the trade, so the heat of the moment can't move it",
          "Right after a loss, while it still stings",
          "Only after a winning trade",
          "Whenever your feelings are loudest",
        ],
        answer: 0,
        why: "You draw it before the trade, so the heat of the moment can't move it.",
      },
      {
        q: "Wisdom, in this lesson, is…",
        choices: [
          "Knowing more facts than everybody else",
          "Never taking a trade at all",
          "Knowledge in action — doing the right thing with what you know, even when your feelings are loud",
          "Memorizing the most verses",
        ],
        answer: 2,
        why: "The lesson says knowing the chart is step one — wisdom is doing the right thing with what you know, even when feelings are loud.",
      },
    ],
  },
  "core-3": {
    actionTitle: "Write Your Receipts: Journal Your Last Three",
    actionSteps: [
      "Open your trade journal (or notes app) and write up your last three practice trades — one entry each.",
      "For each trade write the three receipts: what you did, why you did it, and how it ended.",
      "Read all three back slowly. You are not grading the market — you are looking for YOUR pattern.",
      "Write down one pattern you see in yourself — a win habit or a mistake habit — in a single sentence.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "What is a trade journal?",
        choices: [
          "A news feed about the market",
          "A chat where traders share picks",
          "Your receipts — every trade written down: what you did, why you did it, and how it ended",
          "A list of stocks to watch tomorrow",
        ],
        answer: 2,
        why: "The lesson calls the journal your receipts — what you did, why you did it, and how it ended, all written down.",
      },
      {
        q: "Understanding means seeing whose pattern clearly?",
        choices: [
          "The broker's pattern",
          "The market's pattern",
          "The pattern of the trader with the most followers",
          "Your own — your wins, your mistakes, your habits",
        ],
        answer: 3,
        why: "The lesson is plain: not the market's pattern — yours, right there in your own handwriting.",
      },
      {
        q: "Why write every trade down?",
        choices: [
          "So you can show off your wins",
          "Because the app requires it before you can log in",
          "So somebody else can trade for you",
          "What you wrote down, you can actually learn from",
        ],
        answer: 3,
        why: "The lesson says what you wrote down, you can actually learn from.",
      },
    ],
  },
  "core-4": {
    actionTitle: "Run Today's Five Pillars",
    actionSteps: [
      "Do today's five checks in order: Word, Learn, Watch, Move, Prove — the same routine the Path runs every day.",
      "Pick the same time tomorrow for these checks and put it in your phone calendar as a repeating daily slot.",
      "Write in your journal: what time is my routine, and which pillar is easiest for me to skip? That is the one to protect.",
      "Show up tomorrow at that same time. Freedom is built by the routine, not by one big day.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "What is a routine, in this lesson?",
        choices: [
          "The same checks, at the same time, every day",
          "Trading whenever the mood feels right",
          "Checking the app once a month",
          "A new plan every single morning",
        ],
        answer: 0,
        why: "The lesson defines a routine as the same checks, at the same time, every day — no mood deciding for you.",
      },
      {
        q: "Freedom is built by what?",
        choices: [
          "One lucky trade",
          "Routine, not luck",
          "Waiting for the perfect moment",
          "Trading bigger when you feel it",
        ],
        answer: 1,
        why: "The lesson says luck comes and goes — a routine stays, and freedom is built by routine.",
      },
      {
        q: "What are the Path's five pillars a day?",
        choices: [
          "Buy, Sell, Hold, Watch, Hope",
          "Word, Learn, Watch, Move, Prove",
          "Read, Post, Share, Like, Comment",
          "Plan, Guess, Enter, Exit, Pray",
        ],
        answer: 1,
        why: "The Path runs five pillars a day — the Word, learning, watching, moving, and proving.",
      },
    ],
  },
  "core-5": {
    actionTitle: "Count the Cost on a Practice Trade",
    actionSteps: [
      "Take your practice account size and do the math on paper first: half of one percent (0.5%) of it is the most one trade may risk. Write the number down.",
      "Find a practice setup and set the position size from that number — the size follows the rule, never the feeling.",
      "Write in your journal, before entering: the cost I counted is ___ and my size is ___ because the rule says so.",
      "Take the practice trade at that size only. No single trade gets the power to break you — that is the whole drill.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "What is position size?",
        choices: [
          "How long you hold a trade",
          "How much you put on one trade",
          "How many charts you have open",
          "The size of your whole account",
        ],
        answer: 1,
        why: "The lesson defines position size as how much you put on one trade — a measured piece, never the whole account on one idea.",
      },
      {
        q: "Real power, in this lesson, is…",
        choices: [
          "Swinging as big as you can",
          "Winning every trade",
          "Control — counting the cost before you build, so no single trade can break you",
          "Trading more often than everyone else",
        ],
        answer: 2,
        why: "The lesson says power is refinement: real power isn't swinging big, it's control — counting the cost before you build.",
      },
      {
        q: "What flat risk rule does VEDD run?",
        choices: [
          "The whole account when the setup looks perfect",
          "Five percent on your best idea",
          "Ten percent when you feel sure",
          "Half of one percent (0.5%) risk on a trade",
        ],
        answer: 3,
        why: "VEDD runs a flat rule — risk half of one percent on a trade, the same measured risk every time.",
      },
    ],
  },
  "core-6": {
    actionTitle: "Same Rules After a Loss: The No-Chase Drill",
    actionSteps: [
      "In practice mode, find or take a losing practice trade and sit with it a minute — notice the pull to win it back. That pull is the revenge trade knocking.",
      "Write in your journal what a revenge trade would look like right now: bigger size, no checks, chasing. Name it so you can see it.",
      "Set up the next practice trade with the exact same size and the exact same checks as any other trade — feelings don't get a vote.",
      "Write one line when you are done: same rules after a loss. Then close the app and let the trade stand on its own.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "The trade after a loss gets what, in this lesson?",
        choices: [
          "Double size, to get even fast",
          "A free pass on the checks",
          "The same size, the same checks, the same respect as any other trade",
          "Skipped — you should always stop for the week",
        ],
        answer: 2,
        why: "The rules treat every trade equal — the trade after a loss gets the same size, the same checks, the same respect.",
      },
      {
        q: "What is a revenge trade?",
        choices: [
          "A trade you take to win back a loss — trading your feelings, not the chart",
          "A trade your rival took against you",
          "Any trade that loses money",
          "A trade taken first thing in the morning",
        ],
        answer: 0,
        why: "The lesson defines a revenge trade as a trade taken to win back a loss — you're trading your feelings, and feelings make expensive decisions.",
      },
      {
        q: "After a loss, what does VEDD's system do?",
        choices: [
          "Doubles down until the account gets even",
          "Chases the same setup harder",
          "Lets your feelings resize the next trade",
          "It doesn't chase and doesn't double down to get even — every trade stands on its own",
        ],
        answer: 3,
        why: "VEDD keeps size and rules the same after a loss as after a win — the system doesn't chase, and every trade stands on its own.",
      },
    ],
  },
  "core-7": {
    actionTitle: "You're the Governor: Audit Your Controls",
    actionSteps: [
      "Open the app and find your guards and settings — the rules and limits that answer to you.",
      "Find the stop control: the one tap that stops everything. Know exactly where it is before you ever need it.",
      "Write down one rule YOU are setting for the brain this week — your call, in your words, in your journal.",
      "Say the lesson out loud once: the brain is the tool, I am the governor. Every setting answers to you.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "Self-mastery means what, in this lesson?",
        choices: [
          "The AI brain runs your account for you",
          "You are the governor of your account",
          "You never use any tools",
          "You win every argument in the group chat",
        ],
        answer: 1,
        why: "The lesson says self-mastery means you are the governor of your account.",
      },
      {
        q: "The AI brain is…",
        choices: [
          "A powerful tool in your hand — but not your master",
          "The one in charge of your money",
          "Always right, so never question it",
          "A replacement for your own rules",
        ],
        answer: 0,
        why: "The lesson is plain: the brain is a powerful tool in your hand — the tool doesn't run you, you run the tool.",
      },
      {
        q: "In VEDD, who sets the rules, arms the engines, and can stop everything?",
        choices: [
          "The loudest voice on social media",
          "Nobody — it runs itself",
          "You — and you can stop everything with one tap",
          "Only the support team",
        ],
        answer: 2,
        why: "VEDD is built with you in charge: you set the rules, you arm the engines, and one tap stops everything.",
      },
    ],
  },
  "core-8": {
    actionTitle: "Name One Pattern to Guard",
    actionSteps: [
      "Open your trade journal and scan your practice trades for a setup that lost more than once. Same setup, same result — that is a pattern, not bad luck.",
      "Write the pattern down in one clear sentence: the setup, and what happened each time it ran.",
      "Write the guard you are putting on it: what gets stopped at the door from now on, before it can take money again.",
      "Under it, write the build side: the setup that HAS worked, the one you will build up instead.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "What is a guard?",
        choices: [
          "A bigger position size for safety",
          "A lock on your phone",
          "A person who watches your account",
          "A rule that destroys a proven losing setup before it can take your money again",
        ],
        answer: 3,
        why: "The lesson defines a guard as a rule that destroys a proven losing setup before it can take your money again.",
      },
      {
        q: "A setup that keeps losing is…",
        choices: [
          "Just bad luck — keep running it",
          "A sign to double its size",
          "Not bad luck — a pattern, and patterns get guarded, not repeated",
          "Proof the market is rigged",
        ],
        answer: 2,
        why: "The lesson says a setup that keeps losing isn't bad luck — it's a pattern, and patterns get guarded, not repeated.",
      },
      {
        q: "When a setup proves it loses, what does VEDD's brain do?",
        choices: [
          "Runs it one more time to be sure",
          "Writes a guard against it — that pattern gets stopped at the door",
          "Hides it from your journal",
          "Trades it on a different account",
        ],
        answer: 1,
        why: "When a setup proves it loses, the brain writes a guard against it, so your account can build instead of bleed.",
      },
    ],
  },
  "core-9": {
    actionTitle: "Born on Paper: Write Your Three-Part Plan",
    actionSteps: [
      "On paper or in your notes, write a strategy with all three parts: the entry (what has to happen before you get in), the exit (where you get out), and the risk size.",
      "Read it back. If any of the three parts is missing, it is a hunch, not a strategy — finish the plan before anything else.",
      "Build or set up that plan in Strategy Studio, block by block, the way you wrote it.",
      "Run it in shadow — real market, play money — and let its record start building. No live money until the record says it is ready.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "A strategy goes live in what order, in this lesson?",
        choices: [
          "Real money first, plan later",
          "Whenever a hunch feels strong",
          "Born on paper first — written down and tested before real money ever moves",
          "After one winning practice trade",
        ],
        answer: 2,
        why: "The lesson says a real strategy is born on paper first: write the plan, test the plan, and only then does it earn real money.",
      },
      {
        q: "What are the three parts of a strategy?",
        choices: [
          "An entry, an exit, and a risk size",
          "A tip, a feeling, and a hope",
          "A chart, a chat room, and a broker",
          "A win, a loss, and a break-even",
        ],
        answer: 0,
        why: "The lesson defines a strategy as a plan with three parts: an entry, an exit, and a risk size.",
      },
      {
        q: "In VEDD, how do you test a strategy before it goes live?",
        choices: [
          "On your friends' accounts",
          "In shadow — real market, play money — until its record says it's ready",
          "You don't — you trust the plan",
          "With your rent money, carefully",
        ],
        answer: 1,
        why: "Strategy Studio tests in shadow mode — real market, play money — until the record says the strategy is ready to be born live.",
      },
    ],
  },
  "core-0": {
    actionTitle: "Run Your Weekly Review",
    actionSteps: [
      "Pull up the whole week in one place: your journal, your numbers, and the lessons you completed.",
      "Go trade by trade and lesson by lesson. No skipping the ugly ones — the review is where the learning is.",
      "Write down the week's biggest lesson in one sentence, and one thing you will do different next cycle.",
      "If you can, say your biggest lesson out loud to one person in your circle — the circle reviews together, because two are better than one.",
    ],
    actionMinutes: 20,
    quiz: [
      {
        q: "What is a review, in this lesson?",
        choices: [
          "Checking your balance once",
          "Looking back at the whole week — every trade, every lesson — and closing the loop",
          "Reading tomorrow's market news",
          "Rating other traders in the community",
        ],
        answer: 1,
        why: "The lesson defines a review as looking back at the whole week — every trade, every lesson — and closing the loop.",
      },
      {
        q: "The cipher is…",
        choices: [
          "A secret code for picking trades",
          "The last lesson, and then you are done learning",
          "The full circle — every lesson comes back around, and you start the next cycle wiser than the last",
          "A type of chart pattern",
        ],
        answer: 2,
        why: "The cipher is the full circle: the lessons come back around, and you start the next cycle wiser than the last.",
      },
      {
        q: "\"Two are better than one\" points at what, in this lesson?",
        choices: [
          "Always trading with two accounts",
          "The circle isn't just you — it's the people building with you, and the circle reviews together",
          "Taking two trades at the same time",
          "Reading every lesson twice",
        ],
        answer: 1,
        why: "The lesson says the circle isn't just you — it's the people building with you, and in the community the circle reviews together.",
      },
    ],
  },

  // ── Marketing track ─────────────────────────────────────────────────
  "marketing-1": {
    actionTitle: "Film One Real Walkthrough",
    actionSteps: [
      "Open the app and pick ONE screen or feature you actually used today — real screens only, nothing staged.",
      "In Content Studio, build today's post around one clear idea: one tip or one chart breakdown, in your own words, showing your face or your voice.",
      "Cut anything extra. If a second idea is fighting to get in, save it for tomorrow's post.",
      "Post it (or save the finished draft) and check off today's Move. Real over polished, every time.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "Real content means what, in this lesson?",
        choices: [
          "Real walkthroughs — open the app, show the actual screens, show your face",
          "A scripted ad read word for word",
          "Reposting somebody else's video",
          "The most polished edit you can make",
        ],
        answer: 0,
        why: "The lesson says real content means real walkthroughs — scripted ads smell fake from a mile away; real is what people respect.",
      },
      {
        q: "Short form has one job. What is it?",
        choices: [
          "Fit five ideas into one video",
          "Stop the scroll in two seconds — one tip, one chart breakdown, one clear idea per post",
          "Be the longest video on the feed",
          "Sell something in the first second",
        ],
        answer: 1,
        why: "The lesson gives short form one job: stop the scroll in two seconds, with one clear idea per post — never five ideas fighting in one video.",
      },
      {
        q: "Where do you make the day's content in VEDD?",
        choices: [
          "In a group chat",
          "In Content Studio — your daily Move mission hands you the day's content task",
          "On the broker's website",
          "You wait for someone to send it to you",
        ],
        answer: 1,
        why: "The lesson calls Content Studio your workshop — the daily Move mission hands you the day's content task; you make it there and post it.",
      },
    ],
  },
  "marketing-2": {
    actionTitle: "Plan Your First Live",
    actionSteps: [
      "Write a simple live plan: one chart you will read in real time, and the exact time you will show up. Showing up before you feel ready is the assignment.",
      "List three questions you CAN answer honestly, and write your line for the ones you can't: what you know, what you're watching, and that you won't fake a call.",
      "Tell your people when the live is — a post or story naming the day and time.",
      "When the time comes, go live and work in the open: read the chart out loud and take questions as they come.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "On a live, what do you actually do?",
        choices: [
          "Read a script until time runs out",
          "Only take questions you already know the answer to",
          "Work in the open — read a chart in real time and take questions as they come",
          "Play your old videos and watch the comments",
        ],
        answer: 2,
        why: "The lesson says go live and work in the open — your community learns your voice by hearing you think out loud.",
      },
      {
        q: "When you don't have an answer on a live, the lesson says…",
        choices: [
          "Say what you know, say what you're watching, and never fake a call",
          "Make your best guess sound certain",
          "End the live early",
          "Change the subject fast",
        ],
        answer: 0,
        why: "The lesson is plain: you won't have every answer, and that's fine — never fake a call; trust is the whole currency.",
      },
      {
        q: "What makes your people loyal to your lives?",
        choices: [
          "Having every answer, every time",
          "Going live only when the market is exciting",
          "Buying ads for the live",
          "Being the resource — the first name they think of with a trading question, earned one live at a time",
        ],
        answer: 3,
        why: "The lesson says be the resource — that loyalty can't be bought; it's earned, one live at a time.",
      },
    ],
  },
  "marketing-3": {
    actionTitle: "Work the Circle: Replies, Conversations, One Invite",
    actionSteps: [
      "Reply to every unanswered comment and DM on your recent posts. Nobody in your circle gets left on read.",
      "Start three real conversations today — ask a genuine question about where somebody is in their trading journey. No pitch, no link. Just real talk.",
      "Pick one person and invite them to start their own Path free — then show them the daily rhythm: Word, Learn, Watch, Move, Prove.",
      "If one of your people had a real win this week, shine the light on them in your next post — with their okay, and only what's true.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "When one of your people gets a win, what does the lesson say?",
        choices: [
          "Keep the spotlight on your own results",
          "Put them on — shine the light on your community, not just yourself",
          "Wait until you have a bigger win to post",
          "Turn it into an ad for yourself",
        ],
        answer: 1,
        why: "The lesson says shine the light on your community, not just yourself — people stay where they feel seen.",
      },
      {
        q: "Ten real conversations beat what, every single time?",
        choices: [
          "Ten posts",
          "A thousand followers",
          "A thousand cold blasts",
          "One viral video",
        ],
        answer: 2,
        why: "The lesson says stay in the comments and answer the DMs — ten real conversations beat a thousand cold blasts, every single time.",
      },
      {
        q: "How does your Vault Home circle grow?",
        choices: [
          "By keeping the Path to yourself",
          "By buying ads every week",
          "By posting more than everyone else",
          "As your people join and start their own Path — teach them the daily rhythm and the circle starts building itself",
        ],
        answer: 3,
        why: "The lesson says your circle grows as your people join and start their own Path — teach them the daily rhythm.",
      },
    ],
  },
  "marketing-4": {
    actionTitle: "The Just-Weight Check on Your Last Post",
    actionSteps: [
      "Pull up your most recent post or draft and read it like a stranger would.",
      "Hunt for the three violations: any promise of profit, any testimonial that isn't real and yours to share, any number you can't stand behind. Mark every one you find.",
      "Rewrite each marked line in plain words a first-time trader understands the first time they hear it — honest measure only.",
      "Check the date on your claims: if the content sounds like last season, update it to what's current before it goes out.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "Which of these is NEVER allowed when you represent the brand?",
        choices: [
          "Plain words",
          "Showing the real app screens",
          "Promising profit or faking a testimonial",
          "Posting about today's market",
        ],
        answer: 2,
        why: "The lesson is absolute: never promise profit, never fake a testimonial, never post a number you can't stand behind.",
      },
      {
        q: "The whole rule of representing the brand right is…",
        choices: [
          "Honest measure — a just weight",
          "Post more than the competition",
          "Sound like a bank",
          "Never show your face",
        ],
        answer: 0,
        why: "The backing is Equality — a just weight is His delight; honest measure is the whole rule.",
      },
      {
        q: "VEDD's words should be…",
        choices: [
          "Full of jargon, to sound expert",
          "Plain words a first-time trader understands the first time they hear them",
          "Written for professional traders only",
          "Copied from the financial industry",
        ],
        answer: 1,
        why: "The lesson says VEDD is accessible and real — plain words a first-time trader understands the first time they hear them.",
      },
    ],
  },
  "marketing-5": {
    actionTitle: "Purpose, Link, Numbers: Fix One Post",
    actionSteps: [
      "Take a draft post and name its purpose out loud: educate, entertain, or convert. If it does none of the three, cut it — it's noise.",
      "Rewrite the ending: a clear call to action and your referral link, not buried and not shy.",
      "Post it, then open your Vault Home numbers and find your last post: which one got the clicks, which question led toward a signup?",
      "Write one line in your notes: the data points at ___, so my energy goes there next.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "After you post, what does the lesson tell you to do?",
        choices: [
          "Never look at the numbers — just post more",
          "Delete anything that didn't blow up",
          "Track what worked — which post got the clicks, which question led to a signup — and put your energy where the data points",
          "Copy whatever a bigger account posted",
        ],
        answer: 2,
        why: "The lesson says track what worked in your Vault Home numbers and put your energy where the data points.",
      },
      {
        q: "Every piece of content has a purpose. What are the three?",
        choices: [
          "Educate, entertain, convert — if a post does none of the three, it's just noise",
          "Post, pray, repeat",
          "Sell, sell, sell",
          "Copy, paste, boost",
        ],
        answer: 0,
        why: "The lesson gives every post a purpose — educate, entertain, convert — and says cut anything that does none of the three.",
      },
      {
        q: "How should a post end?",
        choices: [
          "With the link hidden in the comments, maybe",
          "With no ending — let them wonder",
          "With an apology for posting",
          "With a clear call to action and your referral link — not buried, not shy",
        ],
        answer: 3,
        why: "The lesson says people can't join what they can't find — end with a clear call to action and your referral link.",
      },
    ],
  },
  "marketing-6": {
    actionTitle: "Name Your Person, Write Their Opener",
    actionSteps: [
      "Pick ONE of the four people for your next post: the burned manual trader, the AI-curious beginner scared of jargon, the event trader, or the hustler who'd rather promote the vault.",
      "Write their exact pain in one sentence, in the words they would use themselves.",
      "Draft the post's opening line speaking straight to that pain — risk rules for the burned trader, plain words for the beginner, the day's event for the event trader, the opportunity to promote for the hustler.",
      "Read it back. If it could be talking to anybody, it's aimed at nobody — rewrite until it names your person.",
    ],
    actionMinutes: 10,
    quiz: [
      {
        q: "Guerrilla rule number one is…",
        choices: [
          "Post as much as possible",
          "Everything is aimed — nothing generic",
          "Follow every trend",
          "Copy what worked last year",
        ],
        answer: 1,
        why: "The lesson states guerrilla rule one plainly: everything is aimed, nothing generic — generic content reaches nobody in particular.",
      },
      {
        q: "Which of these is one of VEDD's four kinds of people?",
        choices: [
          "Day traders in general",
          "Professional fund managers",
          "Anyone with a phone",
          "The burned manual trader who blew an account",
        ],
        answer: 3,
        why: "The lesson names the burned manual trader first among VEDD's people — alongside the AI-curious beginner, the event trader, and the hustlers.",
      },
      {
        q: "The burned trader needs which message most?",
        choices: [
          "Plain-words basics for total beginners",
          "A promise that this time is different",
          "Risk rules — match the message to the person",
          "The day's big event",
        ],
        answer: 2,
        why: "The lesson matches the message to the person: the burned trader needs risk rules; the beginner needs plain words.",
      },
    ],
  },
  "marketing-7": {
    actionTitle: "Today's Pulse, One Hook",
    actionSteps: [
      "Run this morning's pulse: check the day's live items — Fed decisions, jobs data, big earnings, sharp crypto moves, the Kalshi markets everybody is arguing about.",
      "Pick ONE live item. Not two. Write one line tying today's lesson to it: the event gets the attention, the lesson earns the trust.",
      "Build the post in Content Studio with the lesson carrying the teaching and your soft call to action last.",
      "Dry day — nothing alive worth hooking to? Skip the hook and let the education drop carry the day on its own. Never force a stale take.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "On a dry day with no live event, the lesson says…",
        choices: [
          "Force yesterday's news into a post anyway",
          "Don't post for a week",
          "Let the education drop carry the day on its own — never force a stale take just to post something",
          "Invent a market story",
        ],
        answer: 2,
        why: "The lesson says a dry day is no problem — the education drop carries the day; never force a stale take.",
      },
      {
        q: "Guerrilla rule number two is…",
        choices: [
          "Today's content hooks to something alive today",
          "Post the same content every day",
          "Only post on weekends",
          "Yesterday's news is good enough",
        ],
        answer: 0,
        why: "Guerrilla rule two: today's content hooks to something alive today — yesterday's news is not a hook.",
      },
      {
        q: "What order matters when you ride a current event?",
        choices: [
          "The pitch first, the lesson if there's room",
          "The event gets the attention — the lesson earns the trust",
          "The lesson first, and skip the event",
          "Attention is all that matters",
        ],
        answer: 1,
        why: "The lesson fixes the order: pick one live item and tie the day's lesson to it — the event gets attention, the lesson earns trust.",
      },
    ],
  },
  "marketing-8": {
    actionTitle: "Drop One Teaching, Filed by Number",
    actionSteps: [
      "Take today's word — the trading word backed by the Word and the number of the day — and write your teaching post around that one word only.",
      "Structure it the VEDD way: teach first, value first, and put the soft call to action last, with your link.",
      "File it by number in your notes (for example: the five lesson, the two lesson) so your people can reference it back later.",
      "Drop the teaching where the people already are: a trading group, the replies under today's big niche post, and your own page.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "Every drop teaches what?",
        choices: [
          "Five words at once, so nobody misses one",
          "One word, backed by the Word and the number of the day — filed by number, so your people can reference it back",
          "Whatever is trending, word or not",
          "A sales pitch with a verse on top",
        ],
        answer: 1,
        why: "The lesson says every drop teaches one word, backed by the Word and the number of the day, filed by number for reference.",
      },
      {
        q: "Why do people end up buying from the teacher?",
        choices: [
          "Because the teacher posts the most ads",
          "Because the teacher promises the most",
          "People buy from whoever taught them — when they're ready to start, they come to the teacher",
          "Because the teacher has the lowest price",
        ],
        answer: 2,
        why: "The lesson says people buy from whoever taught them — when they're ready, they come to the teacher, and the teacher's link is right there.",
      },
      {
        q: "The VEDD way of marketing is…",
        choices: [
          "The education IS the marketing — value first, soft call to action last",
          "Sell first, teach if they ask",
          "Hard pitch in every post",
          "Never teach for free",
        ],
        answer: 0,
        why: "The lesson states the VEDD way plainly: the education is the marketing — value first, soft call to action last.",
      },
    ],
  },
  "marketing-9": {
    actionTitle: "Set the Keyword Funnel",
    actionSteps: [
      "Draft a post that teaches one thing and ends by asking people to comment a specific word to get the lesson or the link — they raise their hand first.",
      "Write the first message you will send the people who comment: warm, value first, the thing they asked for — no cold pitch, because they asked YOU.",
      "Add one story poll tied to today's pulse so your people can tap an answer and start a warm conversation.",
      "Make the no-list before you post: no cold DMs, no blasting strangers, no link-dropping in groups uninvited. Warm hands, raised first — that's the only list.",
    ],
    actionMinutes: 15,
    quiz: [
      {
        q: "Which of these is a warm tactic from the lesson?",
        choices: [
          "Cold DMing fifty strangers a day",
          "Buying a list of phone numbers",
          "Story polls tied to today's pulse",
          "Dropping your link in random groups uninvited",
        ],
        answer: 2,
        why: "The lesson names story polls tied to today's pulse as a warm tactic — alongside the keyword funnel, ambassador chain reposts, and the Friday leaderboard.",
      },
      {
        q: "The keyword funnel works because…",
        choices: [
          "It lets you skip teaching anything",
          "It messages people before they ever see your post",
          "It hides that a message is coming",
          "The people who comment the word raised their hand — that's warm",
        ],
        answer: 3,
        why: "The lesson says the people who comment the word raised their hand — they get the first message, and that's what makes it warm.",
      },
      {
        q: "The golden rule of outreach is…",
        choices: [
          "Volume beats everything",
          "Warm only — cold blasting strangers gets accounts banned and brands burned",
          "Message first, teach later",
          "If they didn't answer, message them daily",
        ],
        answer: 1,
        why: "The lesson's golden rule: warm only — cold blasting strangers gets accounts banned and brands burned; we don't do it.",
      },
    ],
  },
};
