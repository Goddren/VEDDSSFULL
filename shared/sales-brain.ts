// ── Sales Brain (Dec 13, 2026) ────────────────────────────────────────
// Chris: a brain that trains how to sell and gets better — DM marketing
// automation, voice agents learning from what is not working, and a
// simple post that raises lead touches.
//
// HARD COMPLIANCE (protects @veddbuild / @don_ism from Meta bans):
// automation is WARM-TRIGGER ONLY. No automated cold DMs. No automated
// commenting on other people's posts. The only automated paths are
// replies to people who raised their hand: keyword comments on OUR OWN
// posts (comment-to-DM), inbound DMs asking, story replies, engaged
// followers, ambassador intros. Pre-approved scripts only, 20 new
// touches/day/account cap, opt-out stops instantly. Where a platform
// requires a human send, the queue drafts and the owner tap-sends —
// nothing here sends externally by itself.

export const SALES_DAILY_CAP = 20;
export const LEAD_KEYWORD = 'VEDD';

export type WarmTrigger =
  | 'own_post_keyword'   // commented VEDD on our own post → comment-to-DM
  | 'inbound_dm'         // they DM'd us asking
  | 'story_reply'        // replied to our story / poll
  | 'engaged_follower'   // engaged with our content, then signaled interest
  | 'ambassador_intro';  // a person introduced them

export const WARM_TRIGGERS: WarmTrigger[] = [
  'own_post_keyword', 'inbound_dm', 'story_reply', 'engaged_follower', 'ambassador_intro',
];

/** Anything not on the warm list (cold list, scraped profile, someone
 *  else's comment section) is never automation-eligible. */
export function isWarmTrigger(t: unknown): t is WarmTrigger {
  return typeof t === 'string' && (WARM_TRIGGERS as string[]).includes(t);
}

const OPT_OUT_RE = /\b(stop|unsubscribe|opt ?out|leave me alone|don'?t (message|dm|contact) me|no thanks?|not interested|remove me)\b/i;
export function isOptOut(text: unknown): boolean {
  return typeof text === 'string' && OPT_OUT_RE.test(text);
}

export interface AutoSendDecision { allowed: boolean; mode: 'auto_queue' | 'owner_send' | 'blocked'; reason: string }

/** The compliance gate every automated touch passes. Auto-queue means
 *  the approved script is drafted and cleared to send through the
 *  connected channel; owner_send means a human tap sends it (platform
 *  requires it, or cap/opt-out says slow down). Blocked never sends. */
export function decideAutoSend(input: {
  trigger: unknown;
  optedOut?: boolean;
  sentToday?: number;
  scriptApproved?: boolean;
  channelSupportsAuto?: boolean;
}): AutoSendDecision {
  if (!isWarmTrigger(input.trigger)) {
    return { allowed: false, mode: 'blocked', reason: 'Not a warm trigger — cold DMs and commenting on other posts are never automated (account protection).' };
  }
  if (input.optedOut) {
    return { allowed: false, mode: 'blocked', reason: 'Opted out — stopped instantly, no last word.' };
  }
  if (!input.scriptApproved) {
    return { allowed: false, mode: 'owner_send', reason: 'Off-script — owner reviews and sends by hand.' };
  }
  if ((input.sentToday ?? 0) >= SALES_DAILY_CAP) {
    return { allowed: false, mode: 'owner_send', reason: `Daily cap reached (${SALES_DAILY_CAP}/day/account) — queued for tomorrow or owner-send.` };
  }
  if (!input.channelSupportsAuto) {
    return { allowed: true, mode: 'owner_send', reason: 'Warm trigger + approved script — drafted, owner tap-sends (no auto channel connected).' };
  }
  return { allowed: true, mode: 'auto_queue', reason: 'Warm trigger + approved script + under cap — cleared for comment-to-DM automation.' };
}

// ── Interest sections (discovery → feature → scale) ──────────────────
export interface InterestSection {
  id: string;
  label: string;
  discovery: string;      // the question that finds this interest
  dmScript: string;       // pre-approved warm DM (keyword reply)
  voiceScript: string;    // voice-agent opener + pitch (gender voice derives separately)
  followUps: { day: 1 | 3 | 7; text: string }[];
  scalePath: string;      // Free → Starter → Premium / ambassador ladder
  lesson: string;         // Word + Mathematics + Scripture backing
}

const L = 'https://veddbuild.xyz';
export const INTEREST_SECTIONS: InterestSection[] = [
  {
    id: 'ai-trading', label: 'AI Trading Engines',
    discovery: 'You trading already, or you want the AI watching charts so you don\'t have to stare all day?',
    dmScript: `Appreciate you tapping in. Real talk: VEDD's AI reads charts and the engine watches FX, Kalshi, crypto and Sol around the clock — with hard risk controls, because trading can lose money and controls beat promises. Start free, paper-watch it first, no card: ${L} — want the 2-minute walkthrough?`,
    voiceScript: 'Quick question before anything: are you trading already, or starting from zero? Either way, the move is the same — start free, watch the AI read a chart in plain words, paper first. No card, no pressure. The controls are the point: hard stops, size limits, a brain that grades itself.',
    followUps: [
      { day: 1, text: `One thing to watch on the free side: open a chart read and see how the AI explains entry, stop and size in plain words. That's the whole game — ${L}` },
      { day: 3, text: 'Lesson 2 — Wisdom: the risk rule. A line you set while calm, for the moment you won\'t be. Proverbs 4:7 backs it. It\'s free in the VEDD Initiative whenever you\'re ready.' },
      { day: 7, text: 'Door stays open. When you want the engine watching while you live your life, start free and paper-watch first. No rush, no guilt.' },
    ],
    scalePath: 'Free paper-watch → Starter $49.95 (live engines) → Premium $149.99 (everything + brain marketplace access).',
    lesson: 'Lesson 2 — Wisdom / Risk rule · Proverbs 4:7',
  },
  {
    id: 'brain', label: 'The Brain (self-teaching AI)',
    discovery: 'What matters more to you — a tool that trades, or a brain that keeps getting smarter from every trade?',
    dmScript: `You picked the heart of it. The VEDD brain grades every setup, learns what wins, and shows you its road to real profits — percent to live, timeframe, last things needed. Nothing goes live until it masters on paper and YOU tap. See it free: ${L}`,
    voiceScript: 'Here\'s what makes VEDD different: the brain practices on paper, grades itself honestly, and only earns the right to trade real money after it proves it. You watch the scoreboard — how close, how long, what\'s left. Your tap is the only switch.',
    followUps: [
      { day: 1, text: 'Check the Brain Monitor on Vault Home — every engine shows percent-to-live and its timeframe. That honesty is the product.' },
      { day: 3, text: 'Lesson 3 — Understanding: the trade journal. Feelings blur, receipts don\'t. The brain journals every trade so you don\'t have to repeat yours.' },
      { day: 7, text: 'When a strategy masters, it can even be listed in the Brain Marketplace with its full real record. Start free and watch one climb.' },
    ],
    scalePath: 'Free monitor + paper → Starter (brain grading on your lanes) → Premium (live-switch + marketplace).',
    lesson: 'Lesson 3 — Understanding / Trade journal · Proverbs 16:22',
  },
  {
    id: 'chart-analysis', label: 'Chart Analysis AI',
    discovery: 'When you look at a chart, what trips you up — where to get in, where you\'re wrong, or how much to risk?',
    dmScript: `That's exactly what Chart AI is for: drop a chart, get entry, stop and size explained in street-plain words — support, resistance, the risk line. Free to try, and the VEDD Initiative teaches you to read it yourself too: ${L}`,
    voiceScript: 'Send the chart, get the read: where buyers defended, where sellers defended, where your line sits if you\'re wrong. Plain words, no guru talk. And every read teaches you one thing, so you get sharper while the AI works.',
    followUps: [
      { day: 1, text: 'Try one chart read free today — look for the three dials: entry, stop, size. If you can name all three, you have a trade. If not, you have a hope.' },
      { day: 3, text: 'Lesson 1 — Knowledge: chart anatomy. Body, wick, open, close — knowledge before money. Hosea 4:6. Free in the VEDD Initiative.' },
      { day: 7, text: 'Still here when you want a second set of eyes on your charts. Start free, bring one chart.' },
    ],
    scalePath: 'Free chart reads → Starter (unlimited reads + engines) → Premium (brain-graded reads + marketplace).',
    lesson: 'Lesson 1 — Knowledge / Chart · Hosea 4:6',
  },
  {
    id: 'academy', label: 'VEDD Initiative + Certification',
    discovery: 'You trying to learn a skill you can get paid for, or level up the trading side first?',
    dmScript: `Respect — that's the builder lane. The VEDD Initiative is free: 14 courses, 100 lessons with visuals, G-voice audio, practice and test-outs, all the way to certification-ready skills — including Course 14, AI for Business Owners. Learn first, earn while you learn: ${L}`,
    voiceScript: 'The VEDD Initiative is free and it\'s built like a real school: lessons with pictures that teach the exact subject, listen in my voice, do the work, test out. Finish courses, build the record, get certification-ready — that paper opens doors.',
    followUps: [
      { day: 1, text: 'Start with Course 1, lesson 1 — ten minutes. Every lesson pays VEDD tokens when you complete it, too.' },
      { day: 3, text: 'Lesson 4 — Culture/Freedom: routine. Freedom is a schedule you keep. John 8:32. The VEDD Initiative builds the routine with you.' },
      { day: 7, text: 'Your pace, your certificate path. The door\'s open — start free and stack one lesson a day.' },
    ],
    scalePath: 'Free VEDD Initiative → Premium (certification track + AI-for-business course) → Ambassador (teach + earn).',
    lesson: 'Lesson 4 — Culture/Freedom / Routine · John 8:32',
  },
  {
    id: 'vault-tokens', label: 'Vault Home + Token Earning',
    discovery: 'You like earning while you learn — tokens for lessons, posts and showing up daily?',
    dmScript: `Then Vault Home is your spot: earn VEDD tokens for lessons, the daily carousel, training and showing up — rank up Young Gun to OG, and 2,000 tokens covers a free Premium month. Earned only, never bought. Start free: ${L}`,
    voiceScript: 'Every day you show up, you stack: lesson done, carousel done, training done — tokens land in your wallet and your rank climbs. Two thousand covers a free month of Premium. It rewards the habit that makes traders.',
    followUps: [
      { day: 1, text: 'Do today\'s carousel in the app — that\'s +20 tokens and one real lesson. Small stacks, daily.' },
      { day: 3, text: 'Lesson 0 — Cipher: review. We build in a circle, nobody learns alone. Ecclesiastes 4:9. Your rank shows the circle you\'re in.' },
      { day: 7, text: 'Your tokens and rank are waiting on Vault Home. One lesson today keeps the streak alive.' },
    ],
    scalePath: 'Free earning → token-covered Premium month → Ambassador ranks + profit split.',
    lesson: 'Lesson 0 — Cipher / Review · Ecclesiastes 4:9',
  },
  {
    id: 'ambassador', label: 'Ambassador Income',
    discovery: 'You already know people who trade or want a side income — you want to get paid for plugging them in?',
    dmScript: `That's the ambassador lane: 30% profit split on people you bring in, your own link, scripts and coaching so you're never guessing what to say. Sign up free, start with your circle: ${L} — want the playbook walkthrough?`,
    voiceScript: 'You bring the people, VEDD brings the product, the scripts and the training. Thirty percent profit split, tiers as you grow, and a sales brain that learns which words actually convert — so you get better every week.',
    followUps: [
      { day: 1, text: 'Your first move as ambassador: post the Comment-VEDD carousel, let the keyword bring warm leads to you. No cold DMing, ever.' },
      { day: 3, text: 'Lesson 8 — Build/Destroy: the guard. Build the list, destroy the spam habits. Ecclesiastes 3:3. Warm touches only — that\'s how accounts survive.' },
      { day: 7, text: 'Your link and playbook are ready when you are. Start free, plug in one person, learn the loop.' },
    ],
    scalePath: 'Free ambassador → Bronze→Platinum tiers → 30% split + team overrides as you scale.',
    lesson: 'Lesson 8 — Build/Destroy / Guard · Ecclesiastes 3:3',
  },
  {
    id: 'strategy-builder', label: 'Strategy Builder + Backtest',
    discovery: 'You got your own strategy idea you want to test before real money touches it?',
    dmScript: `Build it in the Strategy Studio, backtest it on real history, then let the brain paper-trade it and grade it. If it masters, your tap takes it live — and it can be listed in the Marketplace. Start free: ${L}`,
    voiceScript: 'Your idea, tested honestly: build the rules, run the backtest, watch it paper-trade with grades. No hype — the record says if it\'s ready. That\'s how a strategy earns real money.',
    followUps: [
      { day: 1, text: 'Build one simple strategy today and hit Run Backtest — entry, stop, size. Ten minutes to your first honest record.' },
      { day: 3, text: 'Lesson 9 — Born: strategy. A plan born on paper before it\'s born in the market. Proverbs 21:5.' },
      { day: 7, text: 'Your strategy\'s record is waiting to be built. Start free and test the idea properly.' },
    ],
    scalePath: 'Free builder + backtest → Starter (paper lanes) → Premium (live-switch + marketplace listing).',
    lesson: 'Lesson 9 — Born / Strategy · Proverbs 21:5',
  },
];

export function sectionById(id: unknown): InterestSection | null {
  return INTEREST_SECTIONS.find((s) => s.id === id) ?? null;
}

/** Route a lead's own words to the section they care about. */
export function detectInterest(text: unknown): string {
  const t = String(text ?? '').toLowerCase();
  if (/(ambassador|referral|commission|side income|earn.*(bring|recruit)|profit split)/.test(t)) return 'ambassador';
  if (/(certificate|certification|course|academy|learn.*skill|job skill|workforce)/.test(t)) return 'academy';
  if (/(token|vault|rank|earn.*lesson|daily.*earn)/.test(t)) return 'vault-tokens';
  if (/(backtest|my strategy|build.*strategy|strategy builder)/.test(t)) return 'strategy-builder';
  if (/(chart|support|resistance|candlestick|read.*chart|technical)/.test(t)) return 'chart-analysis';
  if (/(brain|learns|self.teach|marketplace|master)/.test(t)) return 'brain';
  return 'ai-trading';
}

// ── Objection library (grows from real calls; seed = approved) ───────
export interface ObjectionHandle { id: string; objection: string; handle: string; source: 'approved' | 'learned' }
export const OBJECTION_LIBRARY: ObjectionHandle[] = [
  { id: 'scam', objection: 'Is this a scam?', source: 'approved', handle: 'Fair question — that\'s why it starts free. No card. Watch the AI read charts and see the risk controls yourself before you decide anything.' },
  { id: 'lose-money', objection: 'Will I lose money?', source: 'approved', handle: 'Trading always has risk — anybody who tells you different is lying. VEDD\'s whole thing is controls: hard stops, size limits, paper first. Controls, not guarantees.' },
  { id: 'dont-know', objection: 'I don\'t know how to trade.', source: 'approved', handle: 'That\'s who it\'s built for. The AI reads charts in plain words and the free VEDD Initiative teaches you as you go — knowledge before money.' },
  { id: 'price', objection: 'How much is it?', source: 'approved', handle: 'Free to start. Starter $49.95/mo, Premium $149.99/mo or $999.99/yr when you want everything. Start free first — earn tokens toward a free Premium month.' },
  { id: 'no-time', objection: 'I don\'t have time.', source: 'approved', handle: 'That\'s the point of the engine and the brain — they watch while you live your life. Ten minutes a day for the lesson keeps you in the loop.' },
  { id: 'think-about-it', objection: 'Let me think about it.', source: 'approved', handle: 'Take your time — no pressure here. The free side will be there when you\'re ready, and I\'ll check in once. What part do you want to sit with?' },
];

// ── Outcome learning ─────────────────────────────────────────────────
export type TouchOutcome = 'sent' | 'replied' | 'objection' | 'signup' | 'paid' | 'no' | 'opt_out' | 'no_reply';
export interface TouchRecord {
  sectionId: string;
  outcome: TouchOutcome;
  objectionId?: string | null;
  openerVariant?: string | null; // voice A/B
  channel?: 'dm' | 'voice' | 'post' | null;
}

export interface SectionScore {
  sectionId: string; touches: number; replies: number; signups: number; paid: number;
  replyRate: number; conversionRate: number; verdict: 'winning' | 'learning' | 'not_working' | 'not_enough_data';
}

export function scoreSections(touches: TouchRecord[]): SectionScore[] {
  return INTEREST_SECTIONS.map((s) => {
    const rows = touches.filter((t) => t.sectionId === s.id);
    const replies = rows.filter((t) => ['replied', 'objection', 'signup', 'paid'].includes(t.outcome)).length;
    const signups = rows.filter((t) => t.outcome === 'signup' || t.outcome === 'paid').length;
    const paid = rows.filter((t) => t.outcome === 'paid').length;
    const replyRate = rows.length ? replies / rows.length : 0;
    const conversionRate = rows.length ? signups / rows.length : 0;
    const verdict: SectionScore['verdict'] =
      rows.length < 10 ? 'not_enough_data'
      : conversionRate >= 0.1 || replyRate >= 0.35 ? 'winning'
      : replyRate < 0.1 ? 'not_working'
      : 'learning';
    return { sectionId: s.id, touches: rows.length, replies, signups, paid, replyRate, conversionRate, verdict };
  });
}

export interface ScriptSuggestion {
  id: string; sectionId: string; kind: 'opener' | 'follow_up' | 'objection' | 'scale';
  finding: string; suggestion: string; status: 'pending_approval';
}

/** What's not working → suggested tweaks. Suggestions are PROPOSALS:
 *  live scripts never auto-rewrite; Chris approves every change. */
export function suggestTweaks(touches: TouchRecord[]): ScriptSuggestion[] {
  const out: ScriptSuggestion[] = [];
  for (const score of scoreSections(touches)) {
    const s = sectionById(score.sectionId)!;
    if (score.verdict === 'not_working') {
      out.push({
        id: `sug-${s.id}-opener`, sectionId: s.id, kind: 'opener', status: 'pending_approval',
        finding: `${s.label}: ${score.touches} touches, ${Math.round(score.replyRate * 100)}% reply rate — the opener is not landing.`,
        suggestion: `Lead with the discovery question first ("${s.discovery}") and teach one Word before any link. Test for 20 touches.`,
      });
    }
    if (score.touches >= 10 && score.replies > 0 && score.signups === 0) {
      out.push({
        id: `sug-${s.id}-scale`, sectionId: s.id, kind: 'scale', status: 'pending_approval',
        finding: `${s.label}: people reply but nobody signs up — the next step is unclear.`,
        suggestion: `Make the free first step the whole close: "${s.scalePath.split('→')[0].trim()}" — one step, link, space.`,
      });
    }
  }
  // Objections heard often with no conversion after them.
  const byObjection = new Map<string, { n: number; converted: number }>();
  for (const t of touches) {
    if (!t.objectionId) continue;
    const cur = byObjection.get(t.objectionId) ?? { n: 0, converted: 0 };
    cur.n++; if (t.outcome === 'signup' || t.outcome === 'paid') cur.converted++;
    byObjection.set(t.objectionId, cur);
  }
  for (const [id, v] of Array.from(byObjection.entries())) {
    if (v.n >= 5 && v.converted === 0) {
      out.push({
        id: `sug-obj-${id}`, sectionId: 'ai-trading', kind: 'objection', status: 'pending_approval',
        finding: `Objection "${id}" heard ${v.n} times, zero conversions after the current handle.`,
        suggestion: 'Acknowledge first, teach the matching Word/lesson, offer the free look — then stop talking. Draft a new handle for approval.',
      });
    }
  }
  return out;
}

/** Voice opener A/B: which opener variant earns replies/signups. */
export function scoreOpeners(touches: TouchRecord[]): { variant: string; n: number; replyRate: number; conversionRate: number }[] {
  const map = new Map<string, TouchRecord[]>();
  for (const t of touches) {
    if (!t.openerVariant) continue;
    map.set(t.openerVariant, [...(map.get(t.openerVariant) ?? []), t]);
  }
  return Array.from(map.entries()).map(([variant, rows]: [string, TouchRecord[]]) => ({
    variant, n: rows.length,
    replyRate: rows.filter((t) => ['replied', 'objection', 'signup', 'paid'].includes(t.outcome)).length / rows.length,
    conversionRate: rows.filter((t) => t.outcome === 'signup' || t.outcome === 'paid').length / rows.length,
  })).sort((a, b) => b.conversionRate - a.conversionRate || b.replyRate - a.replyRate);
}

/** Coach notes from real outcomes — plain words, no invented numbers. */
export function coachNotes(touches: TouchRecord[]): string[] {
  const notes: string[] = [];
  const scores = scoreSections(touches);
  const winning = scores.filter((s) => s.verdict === 'winning');
  const dead = scores.filter((s) => s.verdict === 'not_working');
  if (!touches.length) return ['No touches logged yet — log every DM and voice outcome and the brain starts learning which words convert.'];
  if (winning.length) notes.push(`Lean into: ${winning.map((s) => sectionById(s.sectionId)?.label).join(', ')} — those sections earn replies. Post and pitch there first.`);
  if (dead.length) notes.push(`Fix or rest: ${dead.map((s) => sectionById(s.sectionId)?.label).join(', ')} — openers are not landing. Suggestions are waiting for approval.`);
  const openers = scoreOpeners(touches).filter((o) => o.n >= 5);
  if (openers.length >= 2) notes.push(`Voice opener "${openers[0].variant}" is beating "${openers[openers.length - 1].variant}" — lead with the winner, keep testing one new variant at a time.`);
  const optOuts = touches.filter((t) => t.outcome === 'opt_out').length;
  if (optOuts) notes.push(`${optOuts} opt-out(s) honored instantly. Respecting the no protects the account and the brand.`);
  return notes;
}

// ── Lead scoring + cadence ───────────────────────────────────────────
export function leadScore(input: { trigger: unknown; interestText?: string; replied?: boolean; clicked?: boolean }): number {
  let score = 0;
  if (input.trigger === 'own_post_keyword') score += 40;
  else if (input.trigger === 'inbound_dm') score += 45;
  else if (input.trigger === 'story_reply') score += 30;
  else if (input.trigger === 'ambassador_intro') score += 35;
  else if (input.trigger === 'engaged_follower') score += 20;
  if (input.interestText && input.interestText.trim().length > 10) score += 15;
  if (input.replied) score += 25;
  if (input.clicked) score += 20;
  return Math.min(100, score);
}

/** Day 1/3/7 value touches due for a lead (never after opt-out/signup). */
export function dueFollowUps(input: { firstTouchAt: string; now: string; status: string; sentDays: number[] }): (1 | 3 | 7)[] {
  if (['opted_out', 'signup', 'paid', 'closed'].includes(input.status)) return [];
  const days = Math.floor((Date.parse(input.now) - Date.parse(input.firstTouchAt)) / 86400000);
  return ([1, 3, 7] as const).filter((d) => days >= d && !input.sentDays.includes(d));
}

// ── Lead-touch post pack ─────────────────────────────────────────────
export const LEAD_TOUCH_POST = {
  keyword: LEAD_KEYWORD,
  title: 'Comment VEDD — start free',
  slides: [
    { kicker: 'VEDD / START FREE', heading: 'The brain that trades while you sleep.', body: 'AI chart reads. A self-teaching brain. Risk controls, not promises.', visual: 'brain-monitor' },
    { kicker: 'LESSON 1 — KNOWLEDGE', heading: 'Knowledge before money.', body: 'Free VEDD Initiative: lessons with visuals, G-voice audio, practice and test-outs.', visual: 'candlestick-anatomy' },
    { kicker: 'LESSON 2 — WISDOM', heading: 'No line, no trade.', body: 'Entry, stop, size — set while calm, honored when it\'s loud. Paper first, always.', visual: 'guardrail-dials' },
    { kicker: 'EARN WHILE YOU LEARN', heading: 'Show up. Stack tokens. Rank up.', body: 'Lessons and the daily carousel pay VEDD tokens. 2,000 covers a free Premium month.', visual: 'rank-ladder' },
    { kicker: 'YOUR MOVE', heading: `Comment ${LEAD_KEYWORD} 👇`, body: 'We\'ll DM you the free start link. No card. Paper first. Trading can lose money — controls, not guarantees.', visual: 'comment-keyword' },
  ],
  caption: `The brain that trades while you sleep 🧠\n\nAI chart reads in plain words. A brain that grades itself on paper before real money ever moves. The free VEDD Initiative that teaches you while you earn tokens for showing up.\n\nComment ${LEAD_KEYWORD} and we'll DM you the free start link 👇\nNo card. Paper first. Controls, not guarantees.\n\n"Wisdom is the principal thing; therefore get wisdom." — Proverbs 4:7\n\n${L}\n\n#VEDD #TradingEducation #LearnToTrade #PaperTrading #FaithAndFinance #SupremeMathematics\n\nEducation only, not financial advice. Trading involves risk.`,
  commentReply: `Got you — check your DMs 📩 Start free, paper first: ${L}`,
  dmScript: `Appreciate you commenting ${LEAD_KEYWORD}. Quick question so I send the right thing: you here for the AI trading, the brain, chart reads, the free VEDD Initiative/certification, earning tokens, or ambassador income? Start free either way, no card: ${L}`,
};
