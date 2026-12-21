/**
 * check-lesson-subject-images.ts — lesson images match the lesson
 * (Chris, Dec 20, 2026: "All the lessons show the same exact image
 * just a different color — I need the image to match the lesson").
 *
 * Proves:
 *  - sampled lessons across subjects (doji, position sizing, risk 1%,
 *    tilt, journal, 50/30/20, profit-split close, RSI, ambassador
 *    invite) map to DISTINCT subject scenes / exact pictures;
 *  - all 219 Academy + Ambassador + Vault visuals resolve to a real
 *    subject scene — none falls back to a generic card grid;
 *  - exact chart pictures actually fire now (imageId was 0/219);
 *  - guardrail-type lessons split into distinct subject scenes
 *    (privacy ≠ insurance ≠ ethics ≠ wallet ≠ news ≠ 1% rule);
 *  - chart lessons draw per-subject candle series, not one hardcoded
 *    series (order block ≠ breakout ≠ stop orders ≠ support);
 *  - Breakdown SceneVisual renders SubjectSceneDiagram (no card grid
 *    as the only picture), See-it derives imageId from the title,
 *    ChartDiagram uses chartSeriesForSubject; SW vedd-v424.
 *
 * Run: npx tsx scripts/check-lesson-subject-images.ts
 */
import * as fs from "fs";
import { ACADEMY_LESSON_VISUALS, academyLessonVisualFor, type LessonVisual } from "../shared/academy-lesson-visuals";
import { AMBASSADOR_LESSON_VISUALS, ambassadorLessonVisualFor } from "../shared/ambassador-lesson-visuals";
import { VAULT_LESSON_VISUALS, vaultLessonVisualFor } from "../shared/vault-lesson-visuals";
import {
  chartSeriesForSubject, detectLessonSubjectScene, resolveLessonImageIds,
} from "../shared/lesson-subject-scene";

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`); }
}
const read = (p: string) => fs.readFileSync(p, "utf8");
const route = (title: string, visual: LessonVisual) => detectLessonSubjectScene({
  title, heading: visual.heading, caption: visual.caption, type: visual.type, items: visual.items,
});

console.log("── sampled lessons across subjects → distinct scenes ──");
const samples: Array<{ name: string; title: string; visual: LessonVisual; expectScene: string; expectImage?: string }> = [
  { name: "doji", title: "Doji", visual: ambassadorLessonVisualFor("ta-1a")!, expectScene: "exact-chart", expectImage: "doji" },
  { name: "position sizing", title: "Position sizing", visual: academyLessonVisualFor(3, 6)!, expectScene: "position-size" },
  { name: "risk 1%", title: "The 1% rule", visual: academyLessonVisualFor(3, 4)!, expectScene: "risk-one-percent" },
  { name: "tilt", title: "Tilt vs plan", visual: academyLessonVisualFor(9, 7)!, expectScene: "tilt-meter" },
  { name: "journal", title: "Trade journal", visual: academyLessonVisualFor(6, 4)!, expectScene: "journal-page" },
  { name: "50/30/20", title: "Budgeting 50/30/20", visual: academyLessonVisualFor(4, 2)!, expectScene: "split-bar" },
  { name: "profit-split close", title: "Profit-split close", visual: ambassadorLessonVisualFor("present-3")!, expectScene: "profit-split-close" },
  { name: "RSI", title: "RSI", visual: ambassadorLessonVisualFor("ta-4a")!, expectScene: "exact-chart", expectImage: "rsi" },
  { name: "ambassador invite", title: "Ambassador invite", visual: vaultLessonVisualFor("marketing-9")!, expectScene: "invite-network" },
];
const sampleKeys = new Set<string>();
for (const s of samples) {
  const r = route(s.title, s.visual);
  sampleKeys.add(r.subjectKey);
  console.log(`  · ${s.name.padEnd(20)} → ${r.scene}${r.imageIds.length ? ` [${r.imageIds.join("+")}]` : ""} (${s.visual.heading})`);
  check(`${s.name} → ${s.expectScene}`, r.scene === s.expectScene, `got ${r.scene}`);
  if (s.expectImage) check(`${s.name} exact picture ${s.expectImage}`, r.imageIds.includes(s.expectImage), r.imageIds.join(","));
}
check("all 9 samples distinct subject keys", sampleKeys.size === samples.length, `${sampleKeys.size}/${samples.length}`);

console.log("── every lesson resolves to a subject scene (219) ──");
const all: Array<[string, LessonVisual]> = [
  ...Object.entries(ACADEMY_LESSON_VISUALS).map(([k, v]) => [`academy ${k}`, v] as [string, LessonVisual]),
  ...Object.entries(AMBASSADOR_LESSON_VISUALS).map(([k, v]) => [`ambassador ${k}`, v] as [string, LessonVisual]),
  ...Object.entries(VAULT_LESSON_VISUALS).map(([k, v]) => [`vault ${k}`, v] as [string, LessonVisual]),
];
check("219 lesson visuals", all.length === 219, String(all.length));
const sceneCounts: Record<string, number> = {};
let exactCount = 0, imageIdCount = 0;
for (const [key, visual] of all) {
  const r = route("", visual);
  sceneCounts[r.scene] = (sceneCounts[r.scene] ?? 0) + 1;
  if (r.imageIds.length) exactCount++;
  if (visual.imageId) imageIdCount++;
  check(`${key} resolves (${visual.heading})`, !!r.scene && r.scene !== ("generic-grid" as never), r.scene);
}
console.log("  scene distribution:", JSON.stringify(sceneCounts));
check("at least 15 distinct scenes in use", Object.keys(sceneCounts).length >= 15, String(Object.keys(sceneCounts).length));
check("exact chart pictures fire (>10 lessons)", exactCount > 10, String(exactCount));
check("imageId populated by data builders (>5)", imageIdCount > 5, String(imageIdCount));
check("no scene is a generic grid", !("generic-grid" in sceneCounts));

console.log("── guardrail lessons are not one recycled figure ──");
const guardrailScenes = new Map<string, string>();
for (const [key, visual] of all) {
  if (visual.type !== "guardrail") continue;
  guardrailScenes.set(key, route("", visual).scene);
}
console.log("  guardrail →", JSON.stringify(Object.fromEntries(guardrailScenes)));
check("guardrail lessons split into ≥5 distinct scenes",
  new Set(guardrailScenes.values()).size >= 5, [...new Set(guardrailScenes.values())].join(","));

console.log("── chart lessons draw per-subject candles ──");
const chartLessons = all.filter(([, v]) => v.type === "chart");
const variants = chartLessons.map(([key, v]) => {
  const s = chartSeriesForSubject(`${v.heading} ${v.caption} ${v.items.map((i) => i.label).join(" ")}`);
  console.log(`  · ${key.padEnd(22)} ${v.heading} → ${s.variant} [${s.closes.join(",")}]`);
  return s;
});
check("chart lessons exist", chartLessons.length >= 5, String(chartLessons.length));
check("chart series are not one hardcoded series",
  new Set(variants.map((s) => s.closes.join(","))).size >= 4,
  `${new Set(variants.map((s) => s.closes.join(","))).size} distinct of ${variants.length}`);
const orderBlock = chartSeriesForSubject("Order block: where big orders sat");
const breakout = chartSeriesForSubject("Market open breakout session high");
const stopOrders = chartSeriesForSubject("Stop orders wait at the level buy-stop sell-stop");
check("order-block ≠ breakout ≠ stop-orders series",
  orderBlock.closes.join() !== breakout.closes.join() &&
  breakout.closes.join() !== stopOrders.closes.join() &&
  orderBlock.closes.join() !== stopOrders.closes.join());

console.log("── See-it imageId derivation ──");
check("doji title derives doji picture",
  resolveLessonImageIds("Anatomy of a doji", ambassadorLessonVisualFor("ta-1a")!).includes("doji"));
check("RSI title derives RSI picture",
  resolveLessonImageIds("RSI momentum", ambassadorLessonVisualFor("ta-4a")!).includes("rsi"));
check("hammer vs hanging man derives BOTH pictures",
  resolveLessonImageIds("Hammer vs hanging man", ambassadorLessonVisualFor("ta-1b")!).join("+") === "hammer+hanging-man");
check("non-chart lesson derives no chart picture",
  resolveLessonImageIds("The 50/30/20 split", academyLessonVisualFor(4, 2)!).length === 0);

console.log("── wiring ──");
const breakdown = read("client/src/components/lesson-breakdown.tsx");
check("Breakdown SceneVisual renders SubjectSceneDiagram", breakdown.includes("<SubjectSceneDiagram"));
check("Breakdown card grid gone", !breakdown.includes("grid gap-2"));
check("Breakdown header names the subject scene", breakdown.includes("sceneRouted.label"));
const lessonVisual = read("client/src/components/lesson-visual.tsx");
check("See-it derives imageId from title", lessonVisual.includes("resolveLessonImageIds(lessonTitle, visual)"));
check("See-it passes lessonTitle into diagram", lessonVisual.includes("<LessonDiagram visual={visual} lessonTitle={lessonTitle} />"));
check("ChartDiagram uses per-subject series", lessonVisual.includes("chartSeriesForSubject("));
check("hardcoded chart series gone", !lessonVisual.includes("const closes = [62, 58, 64"));
const scene = read("client/src/components/subject-scene.tsx");
for (const kind of ["position-size", "tilt-meter", "journal-page", "profit-split-close", "invite-network", "risk-one-percent", "privacy-lock", "insurance-umbrella", "news-filter"]) {
  check(`renderer draws ${kind}`, scene.includes(`"${kind}"`));
}
check("SW bumped to vedd-v424", read("client/public/sw.js").includes("vedd-v424"));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
