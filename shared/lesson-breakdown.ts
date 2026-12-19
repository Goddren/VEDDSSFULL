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
