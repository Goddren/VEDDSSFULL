// ── Daily AI Engineer Training Drop (Dec 13, 2026, Chris: "Yes") ──
// 15 minutes a day to stay sharp: real AI news pulse (sourced server
// side, never invented), one concept from a rotating curriculum in
// plain street language with a subject diagram, a hands-on micro-build
// tied to VEDD, and a trading-basics refresh. Weekly deep-read +
// monthly certification tracker ride along. Deterministic rotation by
// Chicago date — same drop for everybody that day, flips at midnight.

import type { LessonVisual } from './academy-lesson-visuals';

export const TRAINING_REWARD_ACTION = 'daily_training_drop';

export interface TrainingConcept {
  id: string;
  title: string;
  lane: string;
  plain: string;      // street-language explainer
  deep: string;       // the engineer layer under it
  example: string;    // concrete VEDD example
  visual: LessonVisual;
  microBuild: string; // 15-min hands-on, tied to VEDD
  tradingRefresh: { label: string; href: string };
}

const v = (
  type: LessonVisual['type'], heading: string, caption: string,
  items: [string, string, string?][], center?: string,
): LessonVisual => ({
  type, heading, caption, center,
  items: items.map(([label, note, value]) => ({ label, note, value })),
});

export const TRAINING_CURRICULUM: TrainingConcept[] = [
  {
    id: 'prompting', title: 'Prompting that actually steers', lane: 'Prompting',
    plain: 'A prompt is a work order. Vague order, vague work. Role, job, rules, example, output shape — hand the model all five and it stops guessing what you meant.',
    deep: 'System prompt sets standing rules, user prompt carries the task. Few-shot examples beat long instructions; constrain the output format (JSON schema) when code has to read the answer.',
    example: 'VEDD brain judges: role = risk judge, rules = score never gate, output = fixed JSON. Same shape every time, so the engine can parse it blind.',
    visual: v('flow', 'Anatomy of a work-order prompt', 'Five parts, in order. Skip one and the model fills the gap with its own guess.', [['Role', 'Who it is acting as'], ['Job', 'The one task, plain'], ['Rules', 'Hard lines it cannot cross'], ['Example', 'One good answer shown'], ['Shape', 'Exact output format']]),
    microBuild: 'Rewrite one VEDD prompt (judge, chart read, or DM draft) with all five parts. Run it 5 times — same shape every run wins.',
    tradingRefresh: { label: 'VEDD Initiative: reading a chart like a work order', href: '/workforce-academy' },
  },
  {
    id: 'apis-json', title: 'APIs + JSON without fear', lane: 'APIs / JSON',
    plain: 'An API is a waiter: you order in a fixed format, the kitchen sends back a plate in a fixed format. JSON is that plate — labeled boxes, nothing loose.',
    deep: 'Request = method + URL + headers (auth) + body. Response codes tell the story: 200 served, 401 no ID, 429 slow down, 500 kitchen fire. Validate every field before your code trusts it.',
    example: 'Kalshi perp prices come in as JSON; the shadow engine reads bid/ask fields and refuses anything malformed instead of trading on garbage.',
    visual: v('flow', 'One API round trip', 'Order out, plate back, check the plate before you eat.', [['Request', 'Method + URL + auth header'], ['Server', 'Does the work'], ['JSON back', 'Labeled fields, fixed shape'], ['Validate', 'Trust nothing unchecked']]),
    microBuild: 'Hit one public API from a script, print the JSON, then deliberately break a field and make your code catch it clean.',
    tradingRefresh: { label: 'VEDD Initiative: order types, plain', href: '/workforce-academy' },
  },
  {
    id: 'rag', title: 'Embeddings + RAG: memory with receipts', lane: 'Embeddings / RAG',
    plain: 'An embedding turns words into coordinates — similar meaning, close coordinates. RAG looks up the closest notes first, then answers from YOUR pages, not from vibes.',
    deep: 'Chunk documents, embed chunks, store vectors, retrieve top-k by cosine similarity, stuff into context with citations. Retrieval quality caps answer quality — garbage chunks in, confident garbage out.',
    example: 'ABBA answering from VEDD lessons: pull the real lesson text first, answer second, show the source. No source, no claim.',
    visual: v('flow', 'RAG in four moves', 'Look it up first, talk second. That order is the whole trick.', [['Chunk + embed', 'Notes become coordinates'], ['Retrieve', 'Closest notes pulled'], ['Ground', 'Answer from those pages'], ['Cite', 'Show the receipt']]),
    microBuild: 'Embed 10 VEDD lesson paragraphs, query one question, print the top 3 chunks with scores. Eyeball: did the right page win?',
    tradingRefresh: { label: 'VEDD Initiative: your trade journal is your RAG', href: '/workforce-academy' },
  },
  {
    id: 'agents-tools', title: 'Agents + tool-calling', lane: 'Agents',
    plain: 'A chatbot talks. An agent works: it picks a tool, runs it, reads the result, decides the next move. Loop until done — with a leash.',
    deep: 'Tool-calling = model emits structured calls your code executes. Guardrails: allow-listed tools, max steps, budget cap, human tap before anything irreversible (money, sends, deletes).',
    example: 'VEDD sales brain drafts DMs but a human tap sends. The brain grades trades but Chris taps live. Agent speed, human authority.',
    visual: v('cycle', 'The agent loop, leashed', 'Think, act, look, repeat — and a human holds the leash on anything that cannot be undone.', [['Think', 'Pick next move'], ['Act', 'Call one tool'], ['Look', 'Read real result'], ['Decide', 'Done, or loop again']], 'LEASH'),
    microBuild: 'Give a model one tool (read a file / fetch a price). Cap it at 5 steps. Log every call. Break it on purpose and watch the cap save you.',
    tradingRefresh: { label: 'VEDD Initiative: rules before entries', href: '/workforce-academy' },
  },
  {
    id: 'evals', title: 'Evals: prove it, don\'t feel it', lane: 'Evals',
    plain: 'Vibes lie. An eval is a test set with known right answers — run every change against it and watch the score, not your feelings.',
    deep: 'Golden set of real cases, graded exact-match or rubric. Track pass rate per change; a prompt tweak that wins 3 and breaks 5 is a loss, whatever the demo looked like.',
    example: 'Win-Mind grades every setup the same way, blocked or taken. The brain\'s report card is an eval that never sleeps.',
    visual: v('flow', 'Eval discipline', 'Same test, every change, score decides.', [['Golden set', 'Real cases, known answers'], ['Run change', 'New prompt / model'], ['Grade', 'Pass rate, no vibes'], ['Ship or revert', 'Score makes the call']]),
    microBuild: 'Write 10 test cases for one VEDD AI feature with expected outputs. Score today\'s version. That number is your baseline forever.',
    tradingRefresh: { label: 'VEDD Initiative: expectancy is your eval', href: '/workforce-academy' },
  },
  {
    id: 'python-js', title: 'Python / JS fundamentals refresh', lane: 'Code basics',
    plain: 'Two languages run your world: JS runs the app, Python runs the analysis. Functions, loops, lists, dicts/objects, error handling — that is 90% of daily work.',
    deep: 'Async/await for anything over a network; never block the loop. Types catch dumb bugs early. Small pure functions beat clever ones — testable beats impressive.',
    example: 'VEDD server is TypeScript end to end; the ambassador sweeps are Python. Same fundamentals, two accents.',
    visual: v('layers', 'The daily 90%', 'Master the base layer and every framework on top gets easy.', [['Data shapes', 'Lists, dicts, objects'], ['Control flow', 'Loops, branches, errors'], ['Async', 'Network without freezing'], ['Types', 'Bugs caught at write time']]),
    microBuild: 'Rewrite one small VEDD script function pure + typed, with one test. Fifteen minutes, one function, done.',
    tradingRefresh: { label: 'VEDD Initiative: position sizing math', href: '/workforce-academy' },
  },
  {
    id: 'stats-r', title: 'Expectancy, R, drawdown', lane: 'Trading stats',
    plain: 'R is your risk unit: lose 1R or make 2R. Expectancy = win rate × avg win − loss rate × avg loss. Positive expectancy + survivable drawdown = a system. Everything else is stories.',
    deep: 'A 30% win rate at +3R avg beats 70% at +0.3R. Drawdown is the deepest peak-to-valley dip; size so the worst dip cannot knock you out of the game.',
    example: 'Brain mastery bar: 50+ trades, avg ≥ +0.2R, win rate ≥ 40%, drawdown ≤ 10%. Numbers, not hope.',
    visual: v('scale', 'Win rate vs. payoff', 'The scale only cares about both sides together. Small wins often can still lose money.', [['Win rate', 'How often you are right'], ['Payoff (R)', 'How much right pays vs wrong costs']]),
    microBuild: 'Take your last 20 journal trades. Compute avg R and expectancy by hand once. Feel the number, then trust the dashboard.',
    tradingRefresh: { label: 'VEDD Initiative: risk rule + journal', href: '/workforce-academy' },
  },
  {
    id: 'model-releases', title: 'Reading a model release like an engineer', lane: 'Model releases',
    plain: 'New model drops every month. Skip the hype reel: check context size, tool-calling, price per million tokens, latency, and whether it beats YOUR eval — not their benchmark.',
    deep: 'Benchmarks saturate and get gamed. Your golden set is the only scoreboard that pays your bills. Route cheap models to easy jobs, strong models to judgment calls.',
    example: 'VEDD routes video/image/TTS through OpenRouter and benches credit-dead providers — model choice is a routing decision, not a marriage.',
    visual: v('funnel', 'Release-day filter', 'Every claim goes through the funnel. Only what survives your eval ships.', [['Hype + benchmarks', 'Marketing layer'], ['Specs + price', 'Context, tools, cost'], ['Your eval', 'Golden set decides'], ['Route it', 'Right job, right model']]),
    microBuild: 'Pick today\'s headline model. Write its price/context/tool specs next to your current one. Decide: test, watch, or pass — in writing.',
    tradingRefresh: { label: 'VEDD Initiative: sentiment vs. signal', href: '/workforce-academy' },
  },
  {
    id: 'context', title: 'Context windows + memory', lane: 'Context',
    plain: 'Context is the desk, not the warehouse. Everything on the desk the model can see; everything else might as well not exist. Keep the desk clean and labeled.',
    deep: 'Long context ≠ perfect recall — middle content gets lost. Summarize, structure with headers, put critical rules first and last. Memory systems retrieve; context holds.',
    example: 'Brain lessons decay after 21 days so stale rules leave the desk. Fresh evidence stays in view.',
    visual: v('contrast', 'Desk vs. warehouse', 'The model only reads the desk. Your job is what you put on it.', [['Warehouse', 'All your data, unseen'], ['The desk (context)', 'What it can actually use']]),
    microBuild: 'Take one long VEDD prompt. Cut it 30% without losing a rule. Run your eval — same score, cheaper forever.',
    tradingRefresh: { label: 'VEDD Initiative: one setup, full focus', href: '/workforce-academy' },
  },
  {
    id: 'fine-tuning', title: 'Fine-tuning vs. prompting vs. RAG', lane: 'Model tuning',
    plain: 'Three ways to teach: prompt it (sticky note), RAG it (open book), fine-tune it (send it to school). Most jobs need the sticky note and the open book.',
    deep: 'Fine-tune for style/format/behavior at scale with quality data; it does not reliably teach fresh facts. RAG for facts that change. Prompt first, measure, then climb.',
    example: 'G voice is a cloned voice, sales scripts are prompted + retrieved — each job got the cheapest teaching that works.',
    visual: v('layers', 'Cheapest teacher first', 'Climb only when the layer below stops working.', [['Prompt', 'Sticky note — minutes'], ['RAG', 'Open book — hours'], ['Fine-tune', 'School — weeks + data']]),
    microBuild: 'List 3 VEDD AI jobs. Label each prompt / RAG / fine-tune and why. If any says fine-tune, write the data you would need.',
    tradingRefresh: { label: 'VEDD Initiative: strategy vs. setup', href: '/workforce-academy' },
  },
  {
    id: 'cost-latency', title: 'Cost + latency stewardship', lane: 'Stewardship',
    plain: 'Every AI call spends money and time. A great steward routes easy work cheap, caches repeats, and degrades gracefully when the budget is dry — never locks the whole machine.',
    deep: 'Token math: input + output priced separately; caching repeated prefixes cuts both. Budget caps with deterministic fallback keep the product alive at zero credits.',
    example: 'VEDD $2/day AI pool: cap hits, engines run rules-only and say so. Spend cap, never a trade lock.',
    visual: v('guardrail', 'Budget with a floor', 'The cap protects the wallet; the fallback protects the work.', [['CALM YOU', 'sets the daily cap'], ['CAP + ROUTING', 'cheap jobs cheap, cache repeats'], ['THE DROP', 'dry credits, dead product']]),
    microBuild: 'Price one VEDD AI feature per 1,000 calls at two models. Write the routing rule you would ship.',
    tradingRefresh: { label: 'VEDD Initiative: risk budget per day', href: '/workforce-academy' },
  },
  {
    id: 'data-pipelines', title: 'Data pipelines that don\'t lie', lane: 'Data',
    plain: 'Bad data in, confident wrong answers out. A pipeline earns trust with timestamps, source tags, and honest nulls — never invented numbers filling holes.',
    deep: 'Idempotent writes, dedupe keys, schema checks at the door, quarantine bad rows instead of crashing or silently passing them. Every number traceable to its source.',
    example: 'Sentiment brief: a dead source marks the field unavailable, the brief still serves, nothing gets faked.',
    visual: v('flow', 'Trustworthy pipeline', 'Check at the door, tag the source, admit the holes.', [['Ingest', 'Raw feed in'], ['Validate', 'Schema + sanity checks'], ['Tag + store', 'Source + timestamp kept'], ['Serve honest', 'Null beats invented']]),
    microBuild: 'Pick one VEDD feed. Add one validation check + one honest-null path. Log what it catches this week.',
    tradingRefresh: { label: 'VEDD Initiative: journal every trade', href: '/workforce-academy' },
  },
  {
    id: 'security', title: 'AI security basics', lane: 'Security',
    plain: 'Prompt injection is a stranger whispering orders to your employee. Anything the model reads — web pages, DMs, files — is data, never instructions, until you say so.',
    deep: 'Least-privilege tools, secrets in vaults never prompts, output validation before actions, human approval on irreversible steps. Treat model output as untrusted input to your code.',
    example: 'Sales brain blocks cold automation server-side even if a script asks. The gate does not negotiate.',
    visual: v('guardrail', 'Data is not orders', 'The rails decide what the model may do, whatever the text says.', [['YOU', 'set the allow-list'], ['GATES', 'tools, caps, approvals'], ['THE DROP', 'injection, leaks, rogue sends']]),
    microBuild: 'Try to inject one of your own prompts with a fake instruction in the input. Patch until it holds.',
    tradingRefresh: { label: 'VEDD Initiative: protect the account first', href: '/workforce-academy' },
  },
  {
    id: 'shipping', title: 'Shipping: from demo to product', lane: 'Shipping',
    plain: 'A demo works once on your machine. A product works on a stranger\'s phone at 2 AM. Error states, loading states, kill switches, logs — that is the difference.',
    deep: 'Feature flags + kill switches, observability before scale, rollback path always. Ship small, verify live on the surface users actually open.',
    example: 'Every VEDD feature ships with a kill switch and a check script. If it breaks, one env var stands it down.',
    visual: v('flow', 'Demo → product', 'Four gates between "it worked once" and "it works for everybody."', [['Error states', 'Fail honest, not blank'], ['Kill switch', 'Off in one move'], ['Logs', 'See it break'], ['Verify live', 'Real phone, real surface']]),
    microBuild: 'Pick one shipped VEDD feature. Write its kill switch + failure message from memory. Gap found = today\'s fix.',
    tradingRefresh: { label: 'VEDD Initiative: paper first, live later', href: '/workforce-academy' },
  },
];

/** Weekly deep-read rotation (stable publisher homes, not dated posts). */
export const WEEKLY_DEEP_READS = [
  { title: 'Anthropic engineering blog', href: 'https://www.anthropic.com/engineering', why: 'Agents, evals, context — straight from the builders.' },
  { title: 'OpenAI research + engineering', href: 'https://openai.com/research/', why: 'Model releases and applied patterns.' },
  { title: 'Google DeepMind blog', href: 'https://deepmind.google/discover/blog/', why: 'Research frontier, plain summaries.' },
  { title: 'Hugging Face blog', href: 'https://huggingface.co/blog', why: 'Open models, practical fine-tuning and inference.' },
] as const;

/** Monthly certification tracker (Chris lane: grant + application ammo). */
export const CERT_TRACKER = [
  { id: 'anthropic', name: 'Anthropic / Claude training', note: 'SMB Trainer application in — workshops count as impact.' },
  { id: 'google-ai', name: 'Google AI essentials / ML cert', note: 'Fast, recognized, workforce-friendly.' },
  { id: 'aws-ai', name: 'AWS AI Practitioner', note: 'Pairs with AWS Activate credits lane.' },
  { id: 'azure-ai', name: 'Microsoft Azure AI Fundamentals (AI-900)', note: 'Pairs with Microsoft startup credits.' },
] as const;

function dayNumber(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}

/** Concept of the day — deterministic rotation by Chicago date. */
export function conceptForDate(date: string): TrainingConcept {
  const n = dayNumber(date);
  return TRAINING_CURRICULUM[((n % TRAINING_CURRICULUM.length) + TRAINING_CURRICULUM.length) % TRAINING_CURRICULUM.length];
}

export function deepReadForDate(date: string) {
  const week = Math.floor(dayNumber(date) / 7);
  return WEEKLY_DEEP_READS[((week % WEEKLY_DEEP_READS.length) + WEEKLY_DEEP_READS.length) % WEEKLY_DEEP_READS.length];
}

/** Streak from completion dates (YYYY-MM-DD, any order). Counts back
 *  from today (or yesterday if today not done yet). */
export function trainingStreak(dates: string[], today: string): number {
  const set = new Set(dates);
  let cursor = dayNumber(today);
  if (!set.has(today)) cursor -= 1;
  let streak = 0;
  while (set.has(new Date(cursor * 86400000).toISOString().slice(0, 10))) {
    streak += 1;
    cursor -= 1;
  }
  return streak;
}

export interface TrainingNewsItem {
  headline: string;
  source: string;
  url: string;
  publishedAt: string | null;
}

/** Real headlines only: drop fallback/invented rows (no real URL or
 *  the in-house analysis label). Never pad with filler. */
export function filterRealNews(items: Array<Record<string, any>>): TrainingNewsItem[] {
  const out: TrainingNewsItem[] = [];
  const seen = new Set<string>();
  for (const it of items || []) {
    const headline = String(it?.headline || '').trim();
    const url = String(it?.url || '').trim();
    const source = String(it?.source || '').trim();
    if (!headline || !/^https?:\/\//.test(url)) continue;
    if (/vedd ai/i.test(source)) continue;
    const key = headline.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const dt = Number(it?.datetime) || Date.parse(String(it?.publishedAt || ''));
    out.push({
      headline, source: source || 'News wire', url,
      publishedAt: Number.isFinite(dt) && dt > 0 ? new Date(dt).toISOString() : null,
    });
    if (out.length >= 5) break;
  }
  return out;
}

/** Full-drop narration text for G voice (canonical, server-built). */
export function trainingNarrationText(date: string, news: TrainingNewsItem[]): string {
  const c = conceptForDate(date);
  const read = deepReadForDate(date);
  const newsLine = news.length
    ? `AI news pulse. ${news.map((n) => `${n.headline}. Source, ${n.source}.`).join(' ')}`
    : 'AI news pulse. No verified headlines pulled today — we do not invent news. Check back on the next cycle.';
  return [
    `Daily AI Engineer Training Drop for ${date}. Fifteen minutes, stay sharp.`,
    newsLine,
    `Concept of the day: ${c.title}. ${c.plain}`,
    `The engineer layer. ${c.deep}`,
    `How VEDD uses it. ${c.example}`,
    `Your micro-build. ${c.microBuild}`,
    `Trading refresh: ${c.tradingRefresh.label}.`,
    `Weekly deep read: ${read.title}. ${read.why}`,
    'Finish the drop, keep the streak. Knowledge first, then wisdom, then understanding.',
  ].join(' ');
}
