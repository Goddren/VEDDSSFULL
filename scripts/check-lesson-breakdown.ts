/* Checks: lesson-level University breakdowns (Dec 18, 2026).
   Step building from real lesson content, audio-sync math, and wiring
   on all four lesson surfaces. Run: npx tsx scripts/check-lesson-breakdown.ts */
import { readFileSync } from "fs";
import { CANDLESTICK_PATTERNS, detectSubjectImage } from "../shared/subject-images";
import {
  buildBreakdownSteps, firstSentences, wheelLabel,
  stepIndexForProgress, seekFractionForStep, BREAKDOWN_MAX_STEPS,
  pickBreakdownVisual, pickStepVisual, BREAKDOWN_VISUAL_LABELS,
  buildNarrationCues, buildNarrationChapters, cueIndexForProgress, chapterIndexForProgress, spokenWeight, splitSentences, subjectHeading, buildLessonDepth, extractPercentSplit, activeScenePart, buildExplainerScene,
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
ok("component syncs audio playhead", comp.includes("onTimeUpdate") && comp.includes("cueIndexForProgress"));
ok("component tap-step seeks audio", comp.includes("chapters[i].start"));
ok("SW v413", read("client/public/sw.js").includes("vedd-v413"));

/* Varied mechanisms (Chris correction): concept picks the visual. */
const pick = (title: string, body = "") =>
  pickBreakdownVisual({ title, sections: body ? [{ heading: "Core", body }] : [] });
ok("candles -> candle map", pick("Reading Candlestick Charts: Patterns That Pay") === "candle");
ok("support/resistance -> candle map", pick("Support, Resistance & Key Price Levels") === "candle");
ok("risk guard -> shield", pick("Risk Management: The 1% Rule That Protects Your Capital") === "shield");
ok("password security -> shield", pick("Internet Safety & Password Security") === "shield");
ok("commission split -> network", pick("The 30% Commission Split", "referral team duplicate") === "network");
ok("token cap -> meter", pick("Earn Tokens: Caps and Limits") === "meter");
ok("budget rule -> meter", pick("Budgeting: The 50/30/20 Rule and Beyond") === "meter");
ok("credit score -> meter", pick("Credit Scores: How They Work & How to Build Yours") === "meter");
ok("journey -> stairs", pick("Your 44-Day Journey: Rank Up") === "stairs");
ok("niche -> target", pick("Find Your Niche Audience") === "target");
ok("devotional -> book", pick("Daily Devotional: Wisdom from Scripture") === "book");
ok("journal -> book", pick("Building Your Trading Journal") === "book");
ok("equality -> balance", pick("Equality: Weigh Every Trade Fair") === "balance");
ok("scarcity vs abundance -> compare", pick("The Money Mindset: Scarcity vs. Abundance") === "compare");
ok("daily routine -> cycle", pick("Your Daily Routine and Discipline") === "cycle");
ok("getting started -> pipeline", pick("Getting Started: Your Web3 Action Plan") === "pipeline");
ok("weekly schedule -> timeline", pick("Your Weekly Schedule") === "timeline");

/* Real lesson titles must NOT all land on one visual. */
const realTitles = [
  "What Is Artificial Intelligence?", "Reading Candlestick Charts: Patterns That Pay",
  "Risk Management: Position Sizing & Capital Preservation", "Budgeting: The 50/30/20 Rule and Beyond",
  "Credit Scores: How They Work & How to Build Yours", "Insurance & Protecting What You Build",
  "Building Your Trading Journal", "The Money Mindset: Scarcity vs. Abundance",
  "Crypto Wallets: Types, Setup & Security", "Retirement & Long-Term Wealth Building",
  "Teaching AI Literacy to Others: A Facilitator's Guide", "Daily Devotional: Wisdom from Scripture",
];
const variety = new Set(realTitles.map((t) => pick(t)));
ok("real titles use 7+ different visuals", variety.size >= 7);
ok("wheel is not the default", [...variety].filter((v) => v === "cycle").length === 0);
ok("every visual has a label", Object.keys(BREAKDOWN_VISUAL_LABELS).length === 12);

/* Component renders every mechanism, not just the wheel. */
for (const name of ["CandleVisual","PipelineVisual","NetworkVisual","MeterVisual","ShieldVisual",
  "StairsVisual","TargetVisual","BookVisual","BalanceVisual","TimelineVisual","CycleVisual","CompareVisual"]) {
  ok(`component has ${name}`, comp.includes(`function ${name}`));
}
ok("component picks visual from concept", comp.includes("pickBreakdownVisual"));
ok("header names the mechanism", comp.includes("BREAKDOWN_VISUAL_LABELS[visual]"));

/* Chris screenshot Dec 18: confidence % is a gauge, body words
   (entry/trend/timeframe) must never outvote the title. */
ok("AI confidence % -> meter not candle", pick("The Science Behind AI Confidence %", "entry exit trend chart timeframe indicator support resistance breakout pattern") === "meter");
ok("sentiment -> meter", pick("Extreme News Sentiment Trading", "chart entry trend") === "meter");
ok("stop loss -> candle", pick("How Stop Loss (SL) Is Determined", "risk protect guard") === "candle");
ok("doji -> candle", pick("Doji Candlestick Pattern") === "candle");
ok("rsi -> candle", pick("RSI Indicator", "score percentage") === "candle");
ok("compliance -> shield", pick("What NOT to Do — Protect the Brand") === "shield");
ok("community -> network", pick("Growing Your Local VEDD Tribe") === "network");
ok("trading hours -> timeline", pick("Trading Hours Filter (UTC)") === "timeline");
ok("platform comparison -> compare", pick("Platform Comparison for Your Content") === "compare");
ok("balance tracking -> meter", pick("Live Account Balance Tracking") === "meter");
ok("step visual follows step concept", pickStepVisual({ heading: "Key point", body: "Labels convert to percentages, a confidence gauge." }, "candle") === "meter");
ok("step visual falls back to lesson", pickStepVisual({ heading: "Key point", body: "Plain words here." }, "network") === "network");
ok("component per-step visual", comp.includes("pickStepVisual"));
ok("meter gauge uses lesson % zones", comp.includes("Confidence gauge") && comp.includes("a gauge, not a promise"));
ok("candle shapes subject-specific", comp.includes("doji") && comp.includes("hammer") && comp.includes("engulfing"));


/* Narration-matched cues (Chris Dec 19): description = exact spoken
   sentence, timing weighted by words, never even split. */
const cues = buildNarrationCues([
  { heading: "Intro", text: "Short intro here." },
  { heading: "Deep section", text: Array(30).fill("This long section keeps talking about the concept in detail.").join(" ") },
  { heading: "Lock it in", text: "One rule." },
]);
ok("cues keep spoken order + exact text", cues[0].text === "Short intro here." && cues[cues.length-1].text === "One rule.");
ok("cue timing word-weighted not even", cues[0].end < 0.05 && cues[1].start < 0.05);
ok("playhead in long section shows its sentence", cueIndexForProgress(0.5, cues) > 1 && cues[cueIndexForProgress(0.5, cues)].heading === "Deep section");
const chapters = buildNarrationChapters(cues);
ok("chapters <=6 contiguous", chapters.length <= 6 && chapters[0].cueStart === 0 && chapters[chapters.length-1].cueEnd === cues.length);
ok("chapter starts at spoken fraction", chapters[1].start > 0 && chapters[1].start < 0.5);
ok("chapter for progress follows voice", chapterIndexForProgress(0.5, chapters) >= 1);
for (const f of ["workforce-academy","ambassador-training","content-flow-day","devotional"]) {
  ok(`${f} passes narration transcript`, read(`client/src/pages/${f}.tsx`).includes("narration="));
}
ok("component shows exact spoken sentence", comp.includes("currentCue.text"));
/* 44-day G voice + no robotic anywhere in University (Dec 20). */
ok("breakdown has NO robotic speech", !comp.includes("speechSynthesis"));
ok("44-day G narration endpoint wired", read("client/src/pages/content-flow-day.tsx").includes("/narration") && read("server/routes.ts").includes("journey44-day-"));
ok("44-day canonical shared narration", read("client/src/pages/content-flow-day.tsx").includes("journeyNarrationSegments") && read("server/routes.ts").includes("journeyNarrationText"));
ok("ambassador Listen G-only", read("client/src/pages/ambassador-training.tsx").includes("ambassadorAudioFor(lesson.id)} requireRecordedVoice"));
ok("workforce Listen G-only", read("client/src/pages/workforce-academy.tsx").includes("requireRecordedVoice />"));
/* Explainers show the subject, not random charts (Dec 20). */
ok("no-signal lesson = pipeline not random", pick("Zebra Quantum Banana") === "pipeline");
ok("commission lesson beats chart mention", pick("Earn Commission Sharing Charts") === "network");
ok("incidental chart word no step flip", pickStepVisual({ heading: "Key point 2", body: "Share the chart with your team and follow up." }, "network") === "network");
ok("explicit stop loss step = candle", pickStepVisual({ heading: "Key point 2", body: "Place your stop loss below the swing low." }, "network") === "candle");
ok("subject heading from own clause", subjectHeading("Build trust first: teach before you pitch anyone.") === "Build trust first");
ok("ambassador headings subject-derived", read("client/src/pages/ambassador-training.tsx").includes("subjectHeading(point)"));
ok("explainer names subject shown", comp.includes("Showing:"));

/* Spoken-time calibration (Dec 19 audit): pauses + numbers cost time. */
ok("short sentence pause weighs", spokenWeight("Go.") > 2.5);
ok("comma adds pause", spokenWeight("Wait, then go now please.") > spokenWeight("Wait then go now please."));
ok("money speaks long", spokenWeight("It costs $398,806 total.") > spokenWeight("It costs a lot total."));
ok("percent speaks long", spokenWeight("That is 75% done.") > spokenWeight("That is mostly done."));
ok("decimal not a sentence split", splitSentences("Risk 1.5R max. Then stop.").length === 2);
ok("rAF playhead sync", comp.includes("requestAnimationFrame"));
const shortCues = buildNarrationCues([{heading:"A",text:"Go. Stop. Wait. ".repeat(10)},{heading:"B",text:"This one long sentence carries the same word count as all those short ones combined together here today friend."}]);
ok("short-sentence stretch gets pause time", shortCues[29].end > 0.55);


/* Dec 20 depth/scene/carousel fixes. */
const collapsed = buildNarrationChapters(buildNarrationCues([{heading:"A",text:"One very long opening sentence that carries most of the spoken weight in this whole lesson narration today. Short. Tiny. Brief. Small. Quick. Done."}]));
ok("chapters guaranteed not collapsed", collapsed.length >= 5);
const scene = buildExplainerScene({type:"split",heading:"50/30/20 budget",caption:"Split it",items:[{label:"Needs",note:"rent food",value:"50%"},{label:"Wants",note:"fun",value:"30%"},{label:"Save",note:"debt",value:"20%"}]});
ok("scene parts real", !!scene && scene.parts.length===3 && scene.parts[0].value==="50%");
ok("scene active by spoken part", !!scene && activeScenePart(scene,"your wants spending",0,6)===1);
ok("percent split extracted", JSON.stringify(extractPercentSplit("use 50/30/20 rule"))==="[50,30,20]");
ok("no invented split", extractPercentSplit("no numbers here")===null);
const depth = buildLessonDepth({title:"Position Sizing",sections:[{heading:"The formula",body:"Account $10,000 risk 1% equals $100. Divide by stop."},{heading:"Watch out",body:"Never risk rent money. That trap ends accounts.",isWarning:true}],takeaways:["Size from the stop, every time."]});
ok("depth objectives+example+mistake+rule", depth.objectives.length>0 && !!depth.workedExample?.includes("$10,000") && !!depth.commonMistake && !!depth.rule);
ok("scene wired ambassador+workforce", read("client/src/pages/ambassador-training.tsx").includes("sceneVisual={ambassadorLessonVisualFor") && read("client/src/pages/workforce-academy.tsx").includes("sceneVisual={academyLessonVisualFor"));
ok("workforce depth panel", read("client/src/pages/workforce-academy.tsx").includes("GO DEEPER"));
ok("quiz completion reachable", read("client/src/pages/ambassador-training.tsx").includes("quizAnswers[lesson.id] === 100"));
ok("carousel derived all lessons", read("client/src/pages/ambassador-training.tsx").includes("subjectHeading(pt)"));
ok("cards media fallback", read("client/src/components/zoomable-cards.tsx").includes("onError"));
ok("no fake meter cap", !comp.includes(">CAP<"));
ok("auto-walk paused", comp.includes("animate on open, paused too"));


/* Exact candlestick shapes verified from OHLC specs (Dec 20). */
const pat = (id: string) => CANDLESTICK_PATTERNS.find((x) => x.id === id)!;
const hot = (id: string) => pat(id).highlight.map((i) => pat(id).candles[i]);
ok("doji body tiny open~close", Math.abs(hot("doji")[0][3] - hot("doji")[0][0]) <= 1 && hot("doji")[0][1] - hot("doji")[0][2] >= 25);
ok("dragonfly long lower tail only", hot("dragonfly-doji")[0][1] - Math.max(hot("dragonfly-doji")[0][0], hot("dragonfly-doji")[0][3]) <= 3 && Math.min(hot("dragonfly-doji")[0][0], hot("dragonfly-doji")[0][3]) - hot("dragonfly-doji")[0][2] >= 25);
ok("gravestone long upper wick only", hot("gravestone-doji")[0][1] - Math.max(hot("gravestone-doji")[0][0], hot("gravestone-doji")[0][3]) >= 25 && Math.min(hot("gravestone-doji")[0][0], hot("gravestone-doji")[0][3]) - hot("gravestone-doji")[0][2] <= 3);
ok("hammer long lower wick small body", Math.min(hot("hammer")[0][0], hot("hammer")[0][3]) - hot("hammer")[0][2] >= 20 && Math.abs(hot("hammer")[0][3] - hot("hammer")[0][0]) <= 4);
ok("bullish engulfing body swallows prior", hot("bullish-engulfing")[1][0] < hot("bullish-engulfing")[0][3] && hot("bullish-engulfing")[1][3] > hot("bullish-engulfing")[0][0]);
ok("marubozu no wicks", hot("marubozu")[0][1] === hot("marubozu")[0][3] && hot("marubozu")[0][2] === hot("marubozu")[0][0]);
ok("tweezer same low", hot("tweezer-bottom")[0][2] === hot("tweezer-bottom")[1][2]);
ok("doji detected exact", detectSubjectImage("Today: the doji candle")?.id === "doji");
ok("44-day exact subject wired", comp.includes("exact-subject-image") && comp.includes("planSubjectImages"));

console.log(`\nnarration-sync checks included above`);
console.log(`\nlesson-breakdown checks: ${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
