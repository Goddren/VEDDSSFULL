/* Lesson subject scenes (Chris, Dec 20, 2026): "All the lessons show
   the same exact image just a different color — I need the image to
   match the lesson to explain."

   Root cause was twofold: the Breakdown's SceneVisual drew one
   identical card grid for every lesson (scene.kind was only a printed
   label), and the See-it visual never set imageId, so chart lessons
   fell back to generic diagram templates with swapped labels.

   This module is the single subject router both surfaces share:
   lesson title + curated visual heading/caption/items in, a DISTINCT
   subject scene out. Exact chart subjects (doji, RSI, head and
   shoulders…) resolve to the real pattern picture in
   shared/subject-images.ts; non-chart subjects resolve to their own
   mechanism (position-size formula, tilt meter, journal page,
   profit-split handshake, privacy lock, insurance umbrella…).
   No lesson resolves to a generic card grid. Pure module so the
   guard script can prove the mapping without a browser. */
import { detectSubjectImage } from "./subject-images";

export type SubjectSceneKind =
  | "exact-chart"        // real candlestick / chart pattern / indicator picture
  | "candle-pair"        // two exact pictures side by side (hammer vs hanging man)
  | "position-size"      // account × risk% ÷ stop distance = size formula
  | "dials"              // real dials with the lesson's own values
  | "tilt-meter"         // calm → tilted → revenge meter
  | "journal-page"       // open journal page with logged rows
  | "split-bar"          // real % split bar (50/30/20, token allocation…)
  | "profit-split-close" // 70/30 split bar + handshake close
  | "invite-network"     // you → invite → they join → they invite
  | "risk-one-percent"   // 1% slice protected, 99% safe
  | "privacy-lock"       // lock + shield over your data
  | "insurance-umbrella" // umbrella over the plan, storm outside
  | "ethics-redlines"    // red lines you never cross
  | "wallet-vault"       // vault / seed phrase layers
  | "news-filter"        // headline spike blocked at the gate
  | "guardrail-shield"   // shield layers + barrier at the drop
  | "gauge"              // gauge with the lesson's own zones/values
  | "chart-levels"       // per-subject candles + labeled levels
  | "pipeline-flow"      // chevron pipeline, work flows through
  | "funnel"             // wide top filters to the shortlist
  | "cycle-loop"         // loop with center hub
  | "contrast-vs"        // old way ✕ vs new way ✓
  | "scale-balance"      // balance scale, two pans
  | "timeline-road"      // milestones along the road
  | "anatomy-parts"      // labeled parts with leader lines
  | "layers-stack"       // stacked layers, foundation at bottom
  | "network-hub";       // hub with branches multiplying out

export interface SubjectSceneItem { label: string; note?: string; value?: string }

export interface SubjectSceneResolution {
  scene: SubjectSceneKind;
  /** Exact subject picture id(s) when the lesson IS a chart subject. */
  imageIds: string[];
  /** Street-language name of the picture, for headers/labels. */
  label: string;
  /** Distinctness key: image id(s) or scene kind. Two lessons about
      different subjects must not share a key by accident. */
  subjectKey: string;
}

const LABELS: Record<SubjectSceneKind, string> = {
  "exact-chart": "Exact pattern picture",
  "candle-pair": "Both patterns, side by side",
  "position-size": "Position size formula",
  dials: "Set the dials",
  "tilt-meter": "Tilt meter",
  "journal-page": "Trade journal page",
  "split-bar": "The split, to scale",
  "profit-split-close": "Profit split + close",
  "invite-network": "Invite → join → invite",
  "risk-one-percent": "The 1% guardrail",
  "privacy-lock": "Privacy lock",
  "insurance-umbrella": "Insurance umbrella",
  "ethics-redlines": "Red lines",
  "wallet-vault": "Wallet vault",
  "news-filter": "News filter gate",
  "guardrail-shield": "Guardrail shield",
  gauge: "Read the gauge",
  "chart-levels": "Chart with your levels",
  "pipeline-flow": "How it flows",
  funnel: "The funnel",
  "cycle-loop": "The loop",
  "contrast-vs": "Old way vs new way",
  "scale-balance": "Weigh both sides",
  "timeline-road": "The road, stage by stage",
  "anatomy-parts": "Parts of the subject",
  "layers-stack": "Layers that protect",
  "network-hub": "The network",
};

function res(scene: SubjectSceneKind, imageIds: string[] = []): SubjectSceneResolution {
  return {
    scene,
    imageIds,
    label: LABELS[scene],
    subjectKey: imageIds.length ? imageIds.join("+") : scene,
  };
}

/** Pair lessons teach BOTH sides — one exact picture would lie. */
const PAIRS: Array<{ re: RegExp; ids: string[] }> = [
  { re: /hammer[\s\S]{0,60}hanging man|hanging man[\s\S]{0,60}hammer/, ids: ["hammer", "hanging-man"] },
  { re: /double top[\s\S]{0,60}double bottom|double bottom[\s\S]{0,60}double top/, ids: ["double-top", "double-bottom"] },
  { re: /bullish engulfing[\s\S]{0,80}bearish engulfing|bearish engulfing[\s\S]{0,80}bullish engulfing/, ids: ["bullish-engulfing", "bearish-engulfing"] },
  { re: /ascending[\s\S]{0,80}descending|descending[\s\S]{0,80}ascending|triangles? squeeze/, ids: ["ascending-triangle", "descending-triangle"] },
  { re: /rising wedge[\s\S]{0,80}falling wedge|falling wedge[\s\S]{0,80}rising wedge|wedges? lean/, ids: ["rising-wedge", "falling-wedge"] },
];

/**
 * Route a lesson to its subject scene. Title + curated heading carry
 * the subject; caption/items only break ties for mechanism lessons.
 * Specific subjects always beat the generic diagram type.
 */
export function detectLessonSubjectScene(input: {
  title?: string;
  heading?: string;
  caption?: string;
  type?: string;
  items?: SubjectSceneItem[];
}): SubjectSceneResolution {
  const title = (input.title || "").toLowerCase();
  const heading = (input.heading || "").toLowerCase();
  const head = `${title} ${heading}`;
  const caption = (input.caption || "").toLowerCase();
  const itemText = (input.items || []).map((i) => `${i.label} ${i.note || ""} ${i.value || ""}`).join(" ").toLowerCase();
  const all = `${head} ${caption} ${itemText}`;
  const type = (input.type || "").toLowerCase();

  // 1 — Pair lessons: both exact pictures, never just one side.
  for (const pair of PAIRS) if (pair.re.test(head) || pair.re.test(`${head} ${caption}`)) return res("candle-pair", pair.ids);
  if (/^engulfing\b|engulfing: one candle/.test(head)) return res("candle-pair", ["bullish-engulfing", "bearish-engulfing"]);

  // 2 — Exact chart subject named in the title/heading (doji, RSI,
  //     head and shoulders, support/resistance, candle anatomy…).
  const exact = detectSubjectImage(head);
  if (exact) return res("exact-chart", [exact.id]);
  // Candle-anatomy by parts: High / Close / Open / Low items ARE a candle.
  const labels = (input.items || []).map((i) => i.label.toLowerCase());
  if (["high", "low", "open", "close"].every((k) => labels.some((l) => l.includes(k))) && /candle|chart/.test(all)) {
    return res("exact-chart", ["candle-anatomy"]);
  }

  // 3 — Named non-chart subjects: each gets its own mechanism.
  if (/profit[- ]split|split.{0,20}close|close.{0,20}split|handshake/.test(head)) return res("profit-split-close");
  if (/50\s*\/\s*30\s*\/\s*20/.test(all)) return res("split-bar");
  if (/position siz|position-size|sizing dials|size dials|count the cost/.test(head)) return res("position-size");
  if (/tilt|revenge|equal mind|pressure:/.test(head)) return res("tilt-meter");
  if (/journal/.test(head)) return res("journal-page");
  if (/warm outreach|invite|referral link|ambassador invite|raised hands/.test(head)) return res("invite-network");
  if (/1\s*%\s*rule|risk 1\s*%|one percent/.test(head)) return res("risk-one-percent");
  if (/privacy|data grab|your rights vs|consent, transparency/.test(head)) return res("privacy-lock");
  if (/insurance/.test(head)) return res("insurance-umbrella");
  if (/disclosure/.test(head)) return res("ethics-redlines");
  if (/ethics|red lines|brand right|protect the brand|compliance/.test(head)) return res("ethics-redlines");
  if (/wallet|seed phrase|self-custody|crypto is self/.test(head)) return res("wallet-vault");
  if (/news filter|news spike|red-folder/.test(head)) return res("news-filter");
  if (/guardrail|risk rule|guard what you build|stop hold|build\/destroy/.test(head)) return res("guardrail-shield");
  if (/confidence|gauge|probability|credit score|sentiment|prediction gauge|goal pace|consistency gauge|balance, no terminal|measuring community|business credit builds|money apps at a glance/.test(head)) return res("gauge");
  if (type === "dials" || /three dials|auto-trade dials|risk basics/.test(head)) return res("dials");
  if (/order block|stop loss|breakout|stop orders|session high|market open|reading a chart|support floor|resistance ceiling/.test(head)) return res("chart-levels");

  // 4 — Split with real % values that sum to 100 draws to scale.
  const pcts = (input.items || []).map((i) => Number(String(i.value ?? "").replace(/[^0-9.]/g, "")));
  if (pcts.length >= 2 && pcts.every((n) => n > 0) && Math.abs(pcts.reduce((a, b) => a + b, 0) - 100) < 0.01) {
    return res("split-bar");
  }

  // 5 — Fall back to the curated diagram type's own mechanism —
  //     still a real picture of how it works, never a card grid.
  switch (type) {
    case "flow": return res("pipeline-flow");
    case "cycle": return res("cycle-loop");
    case "contrast": return res("contrast-vs");
    case "scale": return res("scale-balance");
    case "funnel": return res("funnel");
    case "timeline": return res("timeline-road");
    case "anatomy": return res("anatomy-parts");
    case "gauge": return res("gauge");
    case "dials": return res("dials");
    case "guardrail": return res("guardrail-shield");
    case "chart": return res("chart-levels");
    case "split": return res("split-bar");
    case "layers": return res("layers-stack");
    case "network": return res("network-hub");
  }
  // No type at all (title-only callers): keyword mechanism, else flow.
  if (/network|community|team|referral|duplicate/.test(head)) return res("network-hub");
  if (/protect|security|password|scam|safety/.test(head)) return res("guardrail-shield");
  if (/budget|percent|%|token|earn|cap\b|limit|debt|savings/.test(head)) return res("gauge");
  return res("pipeline-flow");
}

/** imageId fallback for See-it: derive from title/heading when the
 *  data file never set one (0/219 lessons set it — Dec 20 trace). */
export function resolveLessonImageIds(
  lessonTitle: string | undefined,
  visual: { heading: string; caption?: string; type?: string; items?: SubjectSceneItem[]; imageId?: string },
): string[] {
  const routed = detectLessonSubjectScene({
    title: lessonTitle, heading: visual.heading, caption: visual.caption,
    type: visual.type, items: visual.items,
  });
  if (routed.imageIds.length) return routed.imageIds;
  if (visual.imageId) return [visual.imageId];
  return [];
}

/* ── Per-subject candle series for chart-levels lessons ─────────────
   ChartDiagram used ONE hardcoded candle series for every chart
   lesson. Each subject now prints its own shape: an order block
   drops then returns to the block, a session breakout ranges then
   breaks, stop orders sit in a flat range between the triggers… */
export interface ChartSeries {
  variant: string;
  /** closes, price space ~35..85 */
  closes: number[];
  /** extra wick reach per candle index (spikes / hunts) */
  wickUp?: Record<number, number>;
  wickDown?: Record<number, number>;
  /** highlighted zone [lowPrice, highPrice] (order block / range) */
  zone?: [number, number];
}

export function chartSeriesForSubject(text: string): ChartSeries {
  const t = (text || "").toLowerCase();
  if (/order block/.test(t)) {
    // Strong up-move leaves the block, price returns to retest it.
    return { variant: "order-block", closes: [52, 49, 46, 58, 68, 76, 72, 66, 60, 55, 58, 66], zone: [44, 52] };
  }
  if (/market open|session high|session low|session range/.test(t)) {
    // Quiet session range, then the breakout candle through the high.
    return { variant: "session-breakout", closes: [58, 60, 57, 61, 59, 62, 60, 63, 72, 80, 78, 84], zone: [55, 64] };
  }
  if (/stop orders|buy-stop|sell-stop/.test(t)) {
    // Flat range consolidating between buy-stop above / sell-stop below.
    return { variant: "stop-orders-range", closes: [58, 61, 57, 60, 62, 58, 61, 59, 62, 60, 58, 61], zone: [55, 65] };
  }
  if (/stop loss|where the idea dies|swing/.test(t)) {
    // Entry, push up, pullback that respects the floor above the stop.
    return { variant: "stop-loss-floor", closes: [56, 62, 68, 64, 70, 66, 60, 57, 63, 71, 76, 74], wickDown: { 7: 9 } };
  }
  if (/reading a chart|map/.test(t)) {
    // Higher highs, higher lows — the uptrend map.
    return { variant: "chart-map-uptrend", closes: [42, 52, 47, 58, 53, 64, 59, 70, 65, 76, 72, 82] };
  }
  if (/support|resistance|floor|ceiling/.test(t)) {
    // Bouncing between the defended floor and ceiling, then breaking.
    return { variant: "support-resistance-bounce", closes: [58, 74, 60, 44, 62, 76, 60, 45, 63, 78, 84, 82] };
  }
  // Generic levels lesson: range with a rejection wick at the ceiling.
  return { variant: "levels-range", closes: [55, 63, 58, 68, 61, 70, 64, 59, 66, 72, 67, 74], wickUp: { 5: 8, 9: 7 } };
}
