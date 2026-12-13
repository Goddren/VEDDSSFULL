import type { LessonVisual, LessonVisualItem, LessonVisualType } from "./academy-lesson-visuals";
import { resolveSlideImage, subjectImageById, type SubjectImage } from "./subject-images";

/* Make-a-carousel subject visuals (Dec 13, 2026) — Chris: "in 'make a
   carousel' I need the images of the subject to not just the words
   explaining the subject chosen for that section."

   Every generated carousel slide carries a subject-matched concept
   diagram (same LessonVisual payload the Academy/daily decks render),
   never a text-only card. The AI is prompted to supply visual
   type+labels per slide; anything missing/invalid is derived here
   from the slide's own subject by keyword mapping, with labels pulled
   from the slide copy itself — so no slide can ship text-only. */

export const CAROUSEL_VISUAL_TYPES: LessonVisualType[] = [
  "flow", "cycle", "contrast", "scale", "funnel", "timeline",
  "anatomy", "gauge", "dials", "guardrail", "chart", "split",
  "layers", "network",
];

export interface CarouselSlideLike {
  heading?: string;
  body?: string;
  visual?: unknown;
}

const clean = (s: unknown, max: number) =>
  String(s ?? "").replace(/\s+/g, " ").trim().slice(0, max);

function clauses(text: string): string[] {
  return text
    .split(/[.;:—–\n]+|,\s+(?=(?:and|then|so|but|while|before|after)\b)/i)
    .map((c) => c.trim())
    .filter((c) => c.length >= 8);
}

function shortLabel(text: string, max = 34): string {
  const words = clean(text, 80).split(" ").filter(Boolean);
  let out = "";
  for (const w of words) {
    if ((out ? `${out} ${w}` : w).length > max) break;
    out = out ? `${out} ${w}` : w;
  }
  return (out || words[0] || "The subject").replace(/[,.;:]$/, "");
}

/** Items derived from the slide's own words — subject-specific by
 *  construction, never generic filler labels. */
function itemsFromCopy(topic: string, heading: string, body: string, count: number): LessonVisualItem[] {
  const parts = [...clauses(body), ...clauses(heading)];
  const seeds = parts.length ? parts : [heading || topic, body || topic];
  const items: LessonVisualItem[] = [];
  for (let i = 0; i < count; i++) {
    const seed = seeds[i % seeds.length];
    items.push({
      label: shortLabel(seed),
      note: clean(seed, 90) || clean(topic, 90),
    });
  }
  // De-dupe identical labels by suffixing the subject step.
  const seen = new Set<string>();
  items.forEach((item, i) => {
    if (seen.has(item.label.toLowerCase())) item.label = `${shortLabel(topic, 22)} · ${i + 1}`;
    seen.add(item.label.toLowerCase());
  });
  return items;
}

const RULES: { type: LessonVisualType; count: number; re: RegExp }[] = [
  { type: "chart", count: 4, re: /\b(candlestick|candle|chart|support|resistance|breakout|trendline|price action|levels?)\b/i },
  { type: "gauge", count: 3, re: /\b(sentiment|fear|greed|credit score|score|gauge|mood)\b/i },
  { type: "dials", count: 3, re: /\b(position size|sizing|lot size|risk percent|stop distance)\b/i },
  { type: "split", count: 3, re: /\b(budget|allocation|50\/30\/20|split|percentages?|portfolio mix)\b/i },
  { type: "guardrail", count: 3, re: /\b(risk|stop loss|discipline|emotion|revenge|protect|guard|insurance|blown|drawdown)\b/i },
  { type: "contrast", count: 2, re: /\b(vs\.?|versus|compare|before|after|myth|instead|mistake|wrong way|right way)\b/i },
  { type: "cycle", count: 4, re: /\b(journal|review|loop|cycle|habit|pattern|repeat|feedback)\b/i },
  { type: "timeline", count: 3, re: /\b(timeline|history|compound|growth over|years|routine|schedule|stages?)\b/i },
  { type: "funnel", count: 4, re: /\b(funnel|leads?|qualify|filter|sales pipeline|conversion)\b/i },
  { type: "layers", count: 3, re: /\b(security|password|wallet|seed phrase|layers?|2fa|protection stack)\b/i },
  { type: "network", count: 4, re: /\b(network|community|team|ambassador|blockchain|nodes?|decentrali[sz]ed)\b/i },
  { type: "scale", count: 2, re: /\b(supply|demand|balance|bias|trade-?off|leverage)\b/i },
  { type: "anatomy", count: 4, re: /\b(anatomy|parts of|inside|breakdown|components?|what makes)\b/i },
  { type: "flow", count: 4, re: /\b(step|how to|setup|set up|connect|process|start|begin|plan|strategy|system)\b/i },
];

const ROTATION: { type: LessonVisualType; count: number }[] = [
  { type: "anatomy", count: 4 },
  { type: "flow", count: 4 },
  { type: "contrast", count: 2 },
  { type: "cycle", count: 4 },
];

function shapeItems(type: LessonVisualType, items: LessonVisualItem[], topic: string, heading: string, body: string): LessonVisualItem[] {
  if (type === "chart") {
    const labels = ["RESISTANCE", "PRICE", "SUPPORT", "RISK LINE"];
    const notes = ["Ceiling sellers defend", shortLabel(heading || topic, 40), "Floor buyers defend", "Your stop under the floor"];
    return labels.map((label, i) => ({ label, note: items[i]?.note || notes[i] }));
  }
  if (type === "split") {
    const nums = items.map((it) => Number(String(it.value ?? "").replace(/[^0-9.]/g, "")));
    const valid = nums.every((n) => Number.isFinite(n) && n > 0);
    const values = valid ? nums : items.length === 2 ? [70, 30] : [50, 30, 20].slice(0, items.length);
    const total = values.reduce((a, b) => a + b, 0) || 100;
    return items.map((it, i) => ({ ...it, value: String(Math.max(1, Math.round((values[i] / total) * 100))) }));
  }
  if (type === "guardrail" && items.length >= 3) {
    // Guardrail renderers read calm / rail / drop positions.
    return [
      { label: items[0].label || "CALM YOU", note: items[0].note },
      { label: items[1].label || "YOUR LINE", note: items[1].note },
      { label: items[2].label || "THE DROP", note: items[2].note },
    ];
  }
  return items;
}

/** Keyword-mapped visual for one slide, labels from its own copy. */
export function fallbackSlideVisual(
  topic: string, heading: string, body: string, index = 0,
): LessonVisual {
  const hay = `${topic} ${heading} ${body}`;
  const rule = RULES.find((r) => r.re.test(hay)) ?? ROTATION[index % ROTATION.length];
  const items = shapeItems(rule.type, itemsFromCopy(topic, heading, body, rule.count), topic, heading, body);
  return {
    type: rule.type,
    heading: `See it: ${shortLabel(heading || topic, 48)}`,
    caption: clean(body, 180) || `The picture is the subject: ${clean(topic, 120)}.`,
    items,
    center: rule.type === "cycle" || rule.type === "network" ? shortLabel(topic, 18).toUpperCase() : undefined,
  };
}

/** Attach the REAL subject picture. Router wins over the AI's pick
 *  whenever the typed topic / slide section names a library subject
 *  (actual doji candles for a doji slide — never a generic chart);
 *  a valid AI-picked library id is honored for unknown topics. */
function withSubjectImage(
  visual: LessonVisual, topic: string, heading: string, body: string,
  index: number, total: number, aiImageId?: unknown,
): LessonVisual {
  const img: SubjectImage | null =
    resolveSlideImage(topic, heading, body, index, total) ?? subjectImageById(aiImageId);
  if (!img) return visual;
  const ownSection = resolveSlideImage("", heading, body, 0, 1)?.id === img.id;
  return {
    ...visual,
    imageId: img.id,
    // Family-plan slides teach the dealt pattern by name; a slide
    // already about that subject keeps its own heading.
    heading: ownSection ? visual.heading : `${img.name} — what it actually looks like`,
    caption: img.signal,
    items: img.labels.slice(0, 4).map((l) => ({ label: l.text, note: img.signal })),
  };
}

/** Validate/normalize an AI-supplied visual; fall back when unusable. */
export function normalizeSlideVisual(
  raw: unknown, topic: string, heading: string, body: string, index = 0, total = 1,
): LessonVisual {
  const v = (raw ?? {}) as Partial<LessonVisual>;
  const type = CAROUSEL_VISUAL_TYPES.includes(v.type as LessonVisualType)
    ? (v.type as LessonVisualType) : null;
  const rawItems = Array.isArray(v.items) ? v.items : [];
  const items: LessonVisualItem[] = rawItems
    .map((it: any) => ({
      label: clean(it?.label, 40),
      note: clean(it?.note, 100),
      value: it?.value != null ? clean(it.value, 16) : undefined,
    }))
    .filter((it) => it.label && it.note)
    .slice(0, 5);
  const base: LessonVisual = (!type || items.length < 2)
    ? fallbackSlideVisual(topic, heading, body, index)
    : {
        type,
        heading: clean(v.heading, 80) || `See it: ${shortLabel(heading || topic, 48)}`,
        caption: clean(v.caption, 200) || clean(body, 180),
        items: shapeItems(type, items, topic, heading, body),
        center: v.center ? clean(v.center, 24) : undefined,
      };
  return withSubjectImage(base, topic, heading, body, index, total, v.imageId);
}

/** Guarantee: every slide leaves with a subject visual — and when
 *  the typed topic is a real library subject, the actual picture. */
export function ensureSlideVisual<T extends CarouselSlideLike>(
  slide: T, topic: string, index = 0, total = 1,
): T & { visual: LessonVisual } {
  return {
    ...slide,
    visual: normalizeSlideVisual(slide.visual, topic, slide.heading ?? "", slide.body ?? "", index, total),
  };
}

export function isValidSlideVisual(v: unknown): v is LessonVisual {
  const vis = v as LessonVisual;
  return !!vis && CAROUSEL_VISUAL_TYPES.includes(vis.type)
    && Array.isArray(vis.items) && vis.items.length >= 2
    && vis.items.every((it) => !!it.label && !!it.note)
    && !!vis.heading && !!vis.caption;
}
