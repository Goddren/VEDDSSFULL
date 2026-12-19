/* Checks: lesson-level University breakdowns (Dec 18, 2026).
   Step building from real lesson content, audio-sync math, and wiring
   on all four lesson surfaces. Run: npx tsx scripts/check-lesson-breakdown.ts */
import { readFileSync } from "fs";
import {
  buildBreakdownSteps, firstSentences, wheelLabel,
  stepIndexForProgress, seekFractionForStep, BREAKDOWN_MAX_STEPS,
} from "../shared/lesson-breakdown";

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}`); }
};

const sections = Array.from({ length: 9 }, (_, i) => ({
  heading: `Section ${i + 1} heading here`,
  body: `Body sentence one for section ${i + 1}. Second sentence follows with more detail to read. Third sentence.`,
}));
const steps = buildBreakdownSteps({
  title: "Principles, Not Products",
  sections,
  takeaways: ["Practice free where mistakes don't cost.", "Reward the learning."],
});
ok("steps capped at wheel size", steps.length === BREAKDOWN_MAX_STEPS);
ok("concept step first", steps[0].kind === "concept" && steps[0].heading.includes("Principles"));
ok("rule step last from takeaways", steps[steps.length - 1].kind === "rule");
ok("sections sampled start-to-finish", steps[1].heading.includes("Section 1") && steps[steps.length - 2].heading.includes("Section 9"));
ok("every step has label+body", steps.every((s) => s.label && s.body));

const small = buildBreakdownSteps({ title: "Gold", sections: [{ heading: "Scripture", body: "Text." }] });
ok("small lesson still 2+ steps", small.length >= 2);
ok("empty content = no breakdown", buildBreakdownSteps({ title: "" }).length === 0);
ok("no takeaways = no rule step", !small.some((s) => s.kind === "rule"));

ok("firstSentences caps length", firstSentences("A. ".repeat(200)).length <= 221);
ok("wheelLabel short", wheelLabel("Practice and Reward Systems").length <= 14);

ok("progress 0 = step 0", stepIndexForProgress(0, 6) === 0);
ok("progress .5 = step 3 of 6", stepIndexForProgress(0.5, 6) === 3);
ok("progress 1 clamps to last", stepIndexForProgress(1, 6) === 5);
ok("seek fraction step 3/6 = .5", seekFractionForStep(3, 6) === 0.5);
ok("seek clamps", seekFractionForStep(99, 6) === 5 / 6);

const read = (p: string) => readFileSync(p, "utf8");
ok("workforce lesson wired", read("client/src/pages/workforce-academy.tsx").includes("<LessonBreakdown"));
ok("ambassador lesson wired", read("client/src/pages/ambassador-training.tsx").includes("<LessonBreakdown"));
ok("44-day lesson wired", read("client/src/pages/content-flow-day.tsx").includes("<LessonBreakdown"));
ok("devotional wired", read("client/src/pages/devotional.tsx").includes("<LessonBreakdown"));
const comp = read("client/src/components/lesson-breakdown.tsx");
ok("component syncs audio playhead", comp.includes("onTimeUpdate") && comp.includes("stepIndexForProgress"));
ok("component tap-step seeks audio", comp.includes("seekFractionForStep"));
ok("SW v400", read("client/public/sw.js").includes("vedd-v400"));

console.log(`\nlesson-breakdown checks: ${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
