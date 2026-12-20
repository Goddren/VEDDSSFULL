/* Lesson-level animated breakdowns (Chris, Dec 18, 2026): every
   University lesson — Workforce Academy, Ambassador Training, 44-day
   journey, Daily Devotional — gets the Seminar Study treatment: an
   animated wheel breakdown explaining the concept step by step, synced
   to the lesson's G-voice audio (tap a step, audio seeks there).
   Steps are built from the lesson's OWN content (sections, key points,
   takeaways) — never invented copy. Pure module so checks can prove
   the step math without a browser. */

export type BreakdownSection = { heading: string; body: string };
export type BreakdownStep = {
  /** Short wheel-node label (1-2 words). */
  label: string;
  heading: string;
  body: string;
  kind: "concept" | "section" | "rule";
};

export const BREAKDOWN_MAX_STEPS = 6;

function clean(s: string): string {
  return (s || "").replace(/\s+/g, " ").trim();
}

/** First 1-2 sentences, capped — the big readable step text. */
export function firstSentences(text: string, maxChars = 220): string {
  const t = clean(text);
  if (!t) return "";
  const parts = t.match(/[^.!?]+[.!?]+["')\]]*\s*/g) || [t];
  let out = "";
  for (const p of parts) {
    if (out && (out + p).length > maxChars) break;
    out += p;
    if (out.length >= 90) break;
  }
  out = out.trim();
  if (out.length > maxChars) out = out.slice(0, maxChars - 1).trimEnd() + "…";
  return out;
}

/** Wheel label: first 1-2 meaningful words of a heading. */
export function wheelLabel(heading: string): string {
  const words = clean(heading).replace(/[^A-Za-z0-9 /&-]/g, "").split(/\s+/).filter(Boolean);
  if (!words.length) return "Step";
  const label = words.slice(0, 2).join(" ");
  return label.length > 14 ? words[0].slice(0, 14) : label;
}

/**
 * Build breakdown steps from a lesson's real content:
 * concept (title) -> up to 4 section steps -> rule (takeaways).
 * Always at least 2 steps when any content exists; empty content = [].
 */
export function buildBreakdownSteps(input: {
  title: string;
  concept?: string;
  sections?: BreakdownSection[];
  takeaways?: string[];
}): BreakdownStep[] {
  const title = clean(input.title);
  const sections = (input.sections || []).filter((s) => clean(s.heading) || clean(s.body));
  const takeaways = (input.takeaways || []).map(clean).filter(Boolean);
  if (!title && !sections.length && !takeaways.length) return [];

  const steps: BreakdownStep[] = [];
  steps.push({
    label: wheelLabel(title || "Concept"),
    heading: title || "The concept",
    body: firstSentences(input.concept || sections[0]?.body || takeaways[0] || title),
    kind: "concept",
  });

  const sectionBudget = BREAKDOWN_MAX_STEPS - 1 - (takeaways.length ? 1 : 0);
  // Evenly sample sections when a lesson has more than the wheel holds,
  // so the breakdown still walks the whole lesson start to finish.
  const picked: BreakdownSection[] = [];
  if (sections.length <= sectionBudget) picked.push(...sections);
  else {
    for (let i = 0; i < sectionBudget; i++) {
      picked.push(sections[Math.round((i * (sections.length - 1)) / (sectionBudget - 1))]);
    }
  }
  for (const s of picked) {
    steps.push({
      label: wheelLabel(s.heading || s.body),
      heading: clean(s.heading) || title,
      body: firstSentences(s.body),
      kind: "section",
    });
  }

  if (takeaways.length) {
    steps.push({
      label: "Lock it in",
      heading: "Lock it in",
      body: firstSentences(takeaways.slice(0, 2).join(" ")),
      kind: "rule",
    });
  }
  return steps.slice(0, BREAKDOWN_MAX_STEPS);
}

/** Which step the audio playhead is on (steps split the track evenly). */
export function stepIndexForProgress(progress: number, stepCount: number): number {
  if (stepCount <= 0) return 0;
  const p = Math.min(0.999999, Math.max(0, progress || 0));
  return Math.floor(p * stepCount);
}

/** Where in the track a step starts (tap-step seek target). */
export function seekFractionForStep(step: number, stepCount: number): number {
  if (stepCount <= 0) return 0;
  return Math.min(stepCount - 1, Math.max(0, step)) / stepCount;
}

/* ---- Varied visual mechanisms (Chris correction, Dec 18, 2026) ----
   Seminar Study never repeats one diagram: duplication = network,
   candlesticks = candle map, token cap = meter, guard = shield.
   Same rule here: the lesson's own concept picks the mechanism that
   SHOWS how it works, so the picture teaches before the words do.
   The wheel survives only for true cycle/routine lessons. */

export type BreakdownVisual =
  | "candle" | "pipeline" | "network" | "meter" | "shield"
  | "stairs" | "target" | "book" | "balance" | "timeline"
  | "cycle" | "compare";

export const BREAKDOWN_VISUAL_LABELS: Record<BreakdownVisual, string> = {
  candle: "Candle map",
  pipeline: "Pipeline",
  network: "Network",
  meter: "Meter",
  shield: "Shield",
  stairs: "Staircase",
  target: "Target",
  book: "Open book",
  balance: "Balance scale",
  timeline: "Timeline",
  cycle: "Cycle wheel",
  compare: "Before / after",
};

/* Keyword scoring: title hits weigh 3x section hits, so a lesson
   ABOUT candles gets the candle map even if it mentions risk once. */
const VISUAL_KEYWORDS: Record<Exclude<BreakdownVisual, "compare">, string[]> = {
  candle: ["candlestick", "candle", "chart", "support", "resistance", "entry", "exit", "trend", "breakout", "price level", "forex", "trading plan", "stop loss", "take profit", "pattern"],
  pipeline: ["pipeline", "funnel", "process", "workflow", "onboard", "hiring", "new hire", "system", "steps to", "how to build", "setup", "getting started", "action plan", "facilitator", "teaching"],
  network: ["network", "referral", "duplicate", "duplication", "team", "ambassador", "commission", "split", "share", "community", "circle", "recruit", "downline", "30%"],
  meter: ["confidence", "gauge", "percent", "%", "sentiment", "token", "earn", "cap", "credit score", "budget", "50/30/20", "debt", "savings", "staking", "liquidity pool", "percentage", "ratio", "probability", "statistics", "score", "limit", "balance tracking", "xp"],
  shield: ["protect", "guard", "security", "password", "scam", "safety", "insurance", "risk management", "preservation", "privacy", "consent", "wallet security", "revenge"],
  stairs: ["rank", "level up", "growth", "journey", "day ", "build wealth", "retirement", "long-term", "scale", "climb", "mastery", "career", "future"],
  target: ["niche", "audience", "focus", "goal", "target", "who you serve", "ideal", "market structure"],
  book: ["scripture", "devotional", "faith", "prayer", "wisdom", "knowledge", "understanding", "literacy", "study", "journal", "learn", "education", "word of"],
  balance: ["equality", "balance", "fair", "bias", "discriminate", "responsible", "accessibility", "inclusion", "mindset", "scarcity", "abundance"],
  timeline: ["schedule", "calendar", "week", "timeline", "90-minute", "session", "routine plan", "history", "when"],
  cycle: ["daily", "routine", "habit", "cycle", "loop", "review", "repeat", "every day", "discipline", "consistency"],
};

/* No keyword signal = pipeline (walk the process in order).
   NEVER a hash-random diagram (Chris, Dec 20, 2026: explainers must
   show what is being explained, not random charts). */

/**
 * Pick the animated mechanism for a lesson from its own words.
 * "vs / versus / before-after" lessons get the compare visual;
 * otherwise the strongest keyword family wins; no signal at all
 * walks the process (pipeline) — never a random diagram.
 */
/* Semantic title priority (Chris screenshot, Dec 18, 2026): the
   lesson TITLE names the concept — "AI Confidence %" is a gauge even
   though its body mentions entry/trend/timeframe. Strong title
   concepts win outright; body keywords can never outvote the title. */
const TITLE_RULES: Array<[RegExp, BreakdownVisual]> = [
  [/\bvs\.?\b|versus|before and after|before\/after|comparison|choosing the right/, "compare"],
  [/confidence|gauge|probability|sentiment/, "meter"],
  [/risk management|protect|security|password|scam|safety|insurance|compliance|disclosure|what not to do|wallet security|preservation/, "shield"],
  [/commission|referral|duplicat|community|network|team|tribe|split|downline|recruit/, "network"],
  [/percent|%|credit score|budget|token|\bearn|cap\b|limit|debt|savings|balance tracking|xp\b|score/, "meter"],
  [/candlestick|doji|hammer|engulfing|morning.*star|evening star|head and shoulders|double top|double bottom|triangle|flag|pennant|cup and handle|wedge|support|resistance|stop loss|take profit|breakout|rsi|macd|moving average|bollinger|volume analysis|trend analysis|chart/, "candle"],
  [/scripture|devotional|faith|prayer|wisdom|journal|literacy/, "book"],
  [/schedule|calendar|timeline|trading hours|weekly|90-minute|history/, "timeline"],
  [/niche|audience|who you serve|ideal customer/, "target"],
  [/rank|journey|level up|growth plan|scaling|long-term|retirement|climb|mastery|tiers/, "stairs"],
  [/equality|balance scale|fair|bias|scarcity|abundance/, "balance"],
  [/daily routine|habit|cycle|the loop|discipline|consistency/, "cycle"],
];

export function pickBreakdownVisual(input: {
  title: string;
  concept?: string;
  sections?: BreakdownSection[];
  takeaways?: string[];
}): BreakdownVisual {
  const title = clean(input.title).toLowerCase();
  const body = [
    input.concept || "",
    ...(input.sections || []).map((s) => `${s.heading} ${s.body}`),
    ...(input.takeaways || []),
  ].join(" ").toLowerCase();

  for (const [re, visual] of TITLE_RULES) if (re.test(title)) return visual;

  let best: BreakdownVisual | null = null;
  let bestScore = 0;
  (Object.keys(VISUAL_KEYWORDS) as Array<keyof typeof VISUAL_KEYWORDS>).forEach((visual) => {
    let titleScore = 0, bodyScore = 0;
    for (const kw of VISUAL_KEYWORDS[visual]) {
      // Word-boundary match: "earn" must not fire inside "learning",
      // "cap" inside "capital", "when" inside other words.
      const re = new RegExp(`\\b${kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);
      if (re.test(title)) titleScore += 6;
      else if (re.test(body)) bodyScore += 1;
    }
    // Body evidence is capped: generic words (entry/trend/chart) in
    // the body can support a title signal, never outvote it.
    const score = titleScore + Math.min(bodyScore, 3);
    if (score > bestScore) { bestScore = score; best = visual; }
  });
  if (best && bestScore >= 2) return best;
  return "pipeline";
}

/** Per-step visual: the picture changes as the concept changes, so a
    lesson is never one diagram on loop. Strong semantic signal in
    the step's own heading/body wins; otherwise the lesson visual. */
/* Explicit mechanism phrases: the step is ABOUT this mechanism, not
   merely mentioning a chart/trend/entry in passing (Chris, Dec 20:
   ambassador explainers showed random charts). Generic words never
   flip the picture mid-lesson. */
const STEP_MECHANISM_RULES: Array<[RegExp, BreakdownVisual]> = [
  [/commission|referral (link|split|team)|duplicat|downline|30% split|team (grows|building)/, "network"],
  [/confidence (score|percent|%|gauge)|sentiment (gauge|reading)|token cap|credit score/, "meter"],
  [/candlestick|doji|hammer candle|engulfing|support (and|&) resistance|stop loss|take profit|breakout (candle|close)|rsi|macd|bollinger/, "candle"],
  [/password|scam|protect (your|the) (account|wallet)|wallet security|compliance|disclosure/, "shield"],
  [/scripture|devotional|prayer/, "book"],
];
export function pickStepVisual(
  step: { heading: string; body: string },
  lessonVisual: BreakdownVisual,
): BreakdownVisual {
  const heading = step.heading.toLowerCase();
  // Generic headings ("Key point 2", "Tips") carry no subject signal.
  if (!/^(key point|tips?|real-world example|lock it in|section)\b/.test(heading)) {
    for (const [re, visual] of TITLE_RULES) if (re.test(heading)) return visual;
  }
  const body = step.body.toLowerCase();
  for (const [re, visual] of STEP_MECHANISM_RULES) if (re.test(body)) return visual;
  return lessonVisual;
}

/* ---- Narration-matched cues (Chris, Dec 19, 2026) ----
   The animation + description must match what the audio is SAYING
   right now. Old math split the track evenly across 6 sampled,
   truncated section steps — a long section and a one-line takeaway
   got the same slice, so picture/text drifted off the voice.
   Fix: cues are the narration transcript itself, sentence by
   sentence, in spoken order; each cue's slice of the track is
   weighted by its word count (speech time ~ words). Chapters
   group contiguous cues into <=6 animation steps balanced by
   words, so the visual advances when the voice reaches that part. */

export type NarrationSegment = { heading: string; text: string };
export type NarrationCue = {
  heading: string;
  /** Exact spoken sentence — the on-screen description. */
  text: string;
  words: number;
  /** Fraction of the track where this sentence starts/ends. */
  start: number;
  end: number;
};
export type NarrationChapter = BreakdownStep & {
  start: number;
  end: number;
  cueStart: number;
  cueEnd: number; // exclusive
};

export function splitSentences(text: string): string[] {
  // Protect decimals/abbreviations ("1.5R", "U.S.") — splitting there
  // made fake cues the voice never pauses at.
  const t = clean(text).replace(/•/g, " ")
    .replace(/(\d)\.(\d)/g, "$1\u0001$2")
    .replace(/\b(e\.g|i\.e|etc|vs|Mr|Dr|St)\./gi, "$1\u0001");
  if (!t) return [];
  const parts = t.match(/[^.!?]+[.!?]+["')\]]*\s*/g) || [t];
  return parts.map((p) => p.replace(/\u0001/g, ".").trim()).filter(Boolean);
}

function wordCount(s: string): number {
  return s.split(/\s+/).filter(Boolean).length;
}

/* Spoken-time weight, calibrated on real G-voice lesson mp3s
   (Dec 19 audit, silencedetect): sentence pauses run ~0.5s, commas
   ~0.25s, speech ~3.5 syllables/sec — so a sentence pause costs
   ~1.8 syllables, a comma ~0.9. Word-count-only timing ignored
   pauses entirely, so short-sentence stretches ran ahead of the
   voice and long ones lagged. Numbers/symbols expand when spoken
   ("$50" = "fifty dollars", "75%" = "seventy-five percent"). */
export function spokenWeight(sentence: string, segmentStart = false): number {
  let w = segmentStart ? 1.2 : 0; // heading/section breath
  for (const tok of sentence.split(/\s+/).filter(Boolean)) {
    const t = tok.toLowerCase();
    if (/\d/.test(t)) {
      const digits = t.replace(/[^0-9]/g, "").length;
      w += 1 + digits * 0.9; // "398,806" speaks long
      if (t.includes("$")) w += 1.6;
      if (t.includes("%")) w += 1.4;
      if (/\d\.\d/.test(t)) w += 1.2; // "point five"
      continue;
    }
    const letters = t.replace(/[^a-z]/g, "");
    if (!letters) continue;
    if (letters.length <= 3) { w += 1; continue; }
    const syll = (letters.replace(/e$/, "").match(/[aeiouy]+/g) || []).length;
    w += Math.max(1, syll);
    if (/[,;:—–-]$/.test(tok)) w += 0.9; // comma pause
  }
  if (/[.!?]["')\]]*$/.test(sentence.trim())) w += 1.8; // sentence pause
  return Math.max(1, w);
}

/** Sentence cues from the exact narration segments, in spoken order. */
export function buildNarrationCues(segments: NarrationSegment[]): NarrationCue[] {
  const raw: Array<{ heading: string; text: string; words: number }> = [];
  for (const seg of segments || []) {
    splitSentences(seg.text).forEach((sentence, i) => {
      raw.push({ heading: clean(seg.heading), text: sentence, words: spokenWeight(sentence, i === 0) });
    });
  }
  const total = raw.reduce((a, c) => a + c.words, 0) || 1;
  let acc = 0;
  return raw.map((c) => {
    const start = acc / total;
    acc += c.words;
    return { ...c, start, end: acc / total };
  });
}

/** Which spoken sentence the playhead is on. */
export function cueIndexForProgress(progress: number, cues: NarrationCue[]): number {
  if (!cues.length) return 0;
  const p = Math.min(0.999999, Math.max(0, progress || 0));
  let idx = 0;
  for (let i = 0; i < cues.length; i++) if (p >= cues[i].start) idx = i;
  return idx;
}

/**
 * Group cues into <=6 contiguous animation chapters balanced by
 * spoken words. Chapter body = its first spoken sentence (exact),
 * label/heading from the segment the voice is in at chapter start.
 */
export function buildNarrationChapters(
  cues: NarrationCue[],
  maxChapters = BREAKDOWN_MAX_STEPS,
): NarrationChapter[] {
  if (!cues.length) return [];
  const totalWords = cues.reduce((a, c) => a + c.words, 0);
  const count = Math.max(1, Math.min(maxChapters, cues.length));
  const target = totalWords / count;
  const chapters: NarrationChapter[] = [];
  let start = 0, acc = 0;
  for (let i = 0; i < cues.length; i++) {
    acc += cues[i].words;
    const last = i === cues.length - 1;
    const chaptersLeft = count - chapters.length - 1;
    const cuesLeft = cues.length - i - 1;
    // Guarantee count chapters: force a break when remaining cues
    // equal remaining chapters (old math could collapse to 1 chapter
    // and the whole breakdown vanished — Chris, Dec 20).
    const force = chaptersLeft > 0 && cuesLeft === chaptersLeft;
    if (last || force || (acc >= target && chaptersLeft > 0 && cuesLeft > chaptersLeft)) {
      const first = cues[start];
      chapters.push({
        label: wheelLabel(first.heading || first.text),
        heading: first.heading || "Listen",
        body: first.text,
        kind: chapters.length === 0 ? "concept" : "section",
        start: first.start,
        end: cues[i].end,
        cueStart: start,
        cueEnd: i + 1,
      });
      start = i + 1;
      acc = 0;
    }
  }
  return chapters;
}

/** Chapter the playhead is in (by spoken-word timing, not even split). */
export function chapterIndexForProgress(progress: number, chapters: NarrationChapter[]): number {
  if (!chapters.length) return 0;
  const p = Math.min(0.999999, Math.max(0, progress || 0));
  let idx = 0;
  for (let i = 0; i < chapters.length; i++) if (p >= chapters[i].start) idx = i;
  return idx;
}

/** Subject heading from a lesson point's own first clause — replaces
    generic "Key point 2" so the explainer names what it is showing
    (Chris, Dec 20, 2026). Display-only; narration text unchanged. */
export function subjectHeading(text: string, fallback = "Key point"): string {
  const t = clean(text).replace(/^[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]+\s*/gu, "");
  if (!t) return fallback;
  const clause = t.split(/[:;—–]|\s-\s|\.\s/)[0].trim();
  const words = clause.split(/\s+/).filter(Boolean);
  const head = words.slice(0, 6).join(" ").replace(/[,]+$/, "");
  return head.length >= 3 ? head : fallback;
}

/* ---- Subject scene (Chris, Dec 20, 2026) ----
   The diagram's parts must be the SUBJECT's parts with its real
   numbers — not narration chapters in a keyword costume. Curated
   lesson visuals (hand-mapped per lesson) are the source of truth;
   extractors only pull numbers already in the lesson text. */
export type ScenePart = { label: string; note: string; value?: string };
export type ExplainerScene = {
  kind: string; heading: string; caption: string; parts: ScenePart[]; center?: string;
};
export function buildExplainerScene(
  visual: { type: string; heading: string; caption: string; items: ScenePart[]; center?: string } | null | undefined,
): ExplainerScene | null {
  if (!visual || !visual.items?.length) return null;
  return {
    kind: visual.type, heading: visual.heading, caption: visual.caption,
    center: visual.center,
    parts: visual.items.filter((i) => i.label).map((i) => ({ label: i.label, note: i.note || "", value: i.value })),
  };
}
/** Which scene part the current spoken sentence is about. */
export function activeScenePart(scene: ExplainerScene, spoken: string, step: number, stepCount: number): number {
  const t = ` ${spoken.toLowerCase()} `;
  let best = -1, bestScore = 0;
  scene.parts.forEach((part, i) => {
    let score = 0;
    for (const w of part.label.toLowerCase().split(/[^a-z0-9%$/]+/).filter((x) => x.length > 2))
      if (t.includes(w)) score += 2;
    if (part.value && t.includes(part.value.toLowerCase())) score += 3;
    if (score > bestScore) { bestScore = score; best = i; }
  });
  if (best >= 0) return best;
  return Math.min(scene.parts.length - 1, Math.floor((step / Math.max(1, stepCount)) * scene.parts.length));
}
/** Percent split already in the text (50/30/20) — never invented. */
export function extractPercentSplit(text: string): number[] | null {
  const m = text.match(/\b(\d{1,3})\/(\d{1,3})\/(\d{1,3})\b/);
  if (!m) return null;
  const parts = [Number(m[1]), Number(m[2]), Number(m[3])];
  return parts.reduce((a, b) => a + b, 0) === 100 ? parts : null;
}

/* ---- Workforce depth layer (Chris, Dec 20, 2026) ----
   Lessons averaged ~282 words. This derives a deeper study layer
   from the lesson's OWN sections/takeaways: objectives, vocabulary,
   worked example (real numbers), common mistake, and the rule.
   Display-only — narration/audio text is untouched. */
export type LessonDepth = {
  objectives: string[]; vocabulary: string[];
  workedExample: string | null; commonMistake: string | null; rule: string | null;
};
export function buildLessonDepth(input: {
  title: string;
  sections?: Array<{ heading: string; body: string; isExample?: boolean; isWarning?: boolean }>;
  takeaways?: string[];
}): LessonDepth {
  const sections = (input.sections || []).filter((s) => clean(s.body));
  const takeaways = (input.takeaways || []).map(clean).filter(Boolean);
  const objectives = sections.slice(0, 4).map((s) => `Explain ${clean(s.heading).replace(/^(the|a|an)\s+/i, "").toLowerCase()} in your own words`);
  const vocab = new Set<string>();
  for (const s of sections) {
    for (const m of `${s.heading} ${s.body}`.matchAll(/\b([A-Z]{2,6}|[A-Z][a-z]+(?:\s[A-Z][a-z]+){1,2})\b/g)) {
      const term = m[1].trim();
      if (!/^(The|This|That|When|What|How|Why|Your|You|Lesson|Key|Example|Warning)$/.test(term)) vocab.add(term);
      if (vocab.size >= 8) break;
    }
    if (vocab.size >= 8) break;
  }
  const exampleSec = sections.find((s) => s.isExample) || sections.find((s) => /\$[\d,]+|\d+\s*%|\d+\s*:\s*\d+/.test(s.body));
  const warnSec = sections.find((s) => s.isWarning) || sections.find((s) => /mistake|avoid|never|don't|do not|trap|warning/i.test(`${s.heading} ${s.body}`));
  return {
    objectives,
    vocabulary: [...vocab].slice(0, 8),
    workedExample: exampleSec ? firstSentences(exampleSec.body, 340) : null,
    commonMistake: warnSec ? firstSentences(warnSec.body, 300) : null,
    rule: takeaways[0] || null,
  };
}
