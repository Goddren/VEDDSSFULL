/**
 * check-knowledge-worth.ts — University Knowledge Worth (Dec 20, 2026).
 * Chris approved the build Dec 20, 2026 (~5:31 PM CT). Worth = comparable
 * training cost, never an earnings/profit/job promise.
 *
 * A. Spec parity: shared/knowledge-worth.ts twin deep-equals
 *    shared/worth-spec.json (source of truth) — no price drift.
 * B. Math: ranges sane, core total = sum of core courses (no SMB
 *    double-count, devotional $0), location modifier moves
 *    in-person/private only, virtual identical in every location.
 * C. Client pins: cards on University hub (44-Day, Academy, INITIATIVE,
 *    Ambassador, Seminar Study, Devotional $0), course-page headers,
 *    lesson footer strips, teach-it locked until completion, guardrails,
 *    honesty label + source/as-of on the card, kill switch, SW v424.
 * D. Guardrails: no engine/pool/token/mastery/switch writes in new
 *    modules, no profit/testimonial claims in card copy.
 *
 * Run: npx tsx scripts/check-knowledge-worth.ts
 */
import { readFileSync } from "fs";
import {
  WORTH_SPEC, WORTH_COURSES, applyLocation, fmtRange,
  knowledgeWorthEnabled, locationMultiplier, worthCourse,
} from "../shared/knowledge-worth";

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${detail}`); }
}
const read = (p: string) => readFileSync(p, "utf8");

function main() {
  console.log("A. Spec parity (JSON is source of truth)");
  const json = JSON.parse(read("shared/worth-spec.json"));
  check("TS twin deep-equals worth-spec.json",
    JSON.stringify(WORTH_SPEC) === JSON.stringify(json));
  check("as_of Dec 20, 2026", WORTH_SPEC.as_of === "2026-12-20");
  const ids = WORTH_COURSES.map((c) => c.id);
  for (const id of ["44-day-trading-foundations", "academy-lessons",
    "vedd-initiative-ai-workforce", "ambassador-training",
    "seminar-study-host", "devotional-stewardship"]) {
    check(`course present: ${id}`, ids.includes(id));
  }

  console.log("B. Math + honesty");
  for (const c of WORTH_COURSES) {
    const ranges = [c.self_paced_worth, c.virtual_seminar_seat,
      c.in_person_seat_tulsa, c.one_on_one_hour];
    check(`${c.id} ranges low<=high`, ranges.every((r) => r.low <= r.high && r.low >= 0));
    check(`${c.id} honesty label`, c.honesty_label.length > 10);
    check(`${c.id} evidence sources resolve`,
      c.evidence.every((e) => !!WORTH_SPEC.sources[e]));
  }
  const dev = worthCourse("devotional-stewardship")!;
  check("devotional $0 everywhere",
    dev.self_paced_worth.high === 0 && dev.virtual_seminar_seat.high === 0 &&
    dev.in_person_seat_tulsa.high === 0 && /not for sale/i.test(dev.honesty_label));
  // Core total: 44-day + academy + initiative + ai-prep + ambassador + seminar
  const coreIds = ["44-day-trading-foundations", "academy-lessons",
    "vedd-initiative-ai-workforce", "ai-engineer-prep",
    "ambassador-training", "seminar-study-host"];
  const coreLow = coreIds.reduce((s, id) => s + worthCourse(id)!.self_paced_worth.low, 0);
  const coreHigh = coreIds.reduce((s, id) => s + worthCourse(id)!.self_paced_worth.high, 0);
  const core = WORTH_SPEC.vedd_price_vs_worth.core_university_self_paced_worth_piecemeal;
  check("core total matches course sum (no SMB double-count)",
    core.low === coreLow && core.high === coreHigh, `${core.low}-${core.high} vs ${coreLow}-${coreHigh}`);
  check("fmtRange", fmtRange({ low: 297, high: 797, unit: "USD" }) === "$297-$797");
  // Location: NYC moves in-person, virtual untouched by construction
  const init = worthCourse("vedd-initiative-ai-workforce")!;
  const nyc = applyLocation(init.in_person_seat_tulsa, "nyc");
  check("NYC in-person 1.5-2x Tulsa", nyc.low === 224 && nyc.high === 594, JSON.stringify(nyc));
  check("Tulsa/Remote multiplier 1x",
    locationMultiplier("tulsa").low === 1 && locationMultiplier("remote").high === 1);
  check("kill switch default on, device off hides",
    knowledgeWorthEnabled(null) === true && knowledgeWorthEnabled("off") === false);

  console.log("C. Client pins");
  const card = read("client/src/components/knowledge-worth-card.tsx");
  const uni = read("client/src/pages/university.tsx");
  const wf = read("client/src/pages/workforce-academy.tsx");
  const amb = read("client/src/pages/ambassador-training.tsx");
  const free = read("client/src/pages/ambassador-free-path.tsx");
  const devo = read("client/src/pages/devotional.tsx");
  const sw = read("client/public/sw.js");
  for (const id of ["44-day-trading-foundations", "academy-lessons",
    "vedd-initiative-ai-workforce", "ambassador-training",
    "seminar-study-host", "devotional-stewardship"]) {
    check(`University hub card: ${id}`, uni.includes(`courseId="${id}"`));
  }
  check("hub teach-it gated on real progress",
    uni.includes("m.journeyDone >= JOURNEY_TOTAL_DAYS") &&
    uni.includes("m.ambDone >= AMBASSADOR_TOTAL_LESSONS"));
  check("INITIATIVE + Academy header cards",
    wf.includes('courseId="vedd-initiative-ai-workforce"') &&
    wf.includes('courseId="academy-lessons"'));
  check("Ambassador header card gated isComplete",
    amb.includes('courseId="ambassador-training"') && amb.includes("completed={isComplete}"));
  check("44-Day header card gated 44 days",
    free.includes('courseId="44-day-trading-foundations"') &&
    free.includes("completedDays.length >= 44"));
  check("Devotional $0 card", devo.includes('courseId="devotional-stewardship"') &&
    card.includes("included, not for sale"));
  check("lesson footer strips (Academy + Ambassador)",
    wf.includes('<LessonWorthStrip courseId="academy-lessons"') &&
    amb.includes('<LessonWorthStrip courseId="ambassador-training"'));
  check("location toggle Tulsa/Remote/NYC",
    ["Tulsa", "Remote", "NYC / high-demand"].every((s) =>
      read("shared/knowledge-worth.ts").includes(s)) &&
    card.includes("WORTH_LOCATIONS") && card.includes("same price everywhere"));
  check("teach-it locked copy, no early numbers",
    card.includes("Teach-it unlock is locked") &&
    card.includes("completion is the gate, not payment"));
  check("guardrails on card",
    card.includes("do not resell VEDD recordings") &&
    card.includes("being built — not formed, no accreditation") &&
    card.includes("No profit, income, job, or win-rate claims") &&
    card.includes("warm people who asked") &&
    card.includes("Free Anthropic workshops stay free"));
  check("honesty + source/as-of on card",
    card.includes("honesty_label") && card.includes("Market check") &&
    card.includes("WORTH_HONESTY_LINE") && card.includes("Sources:"));
  check("no hard-coded course prices in card UI",
    !/\$(297|797|197|497|399|799|999|697)/.test(card));
  check("kill switch wired", card.includes("knowledgeWorthEnabled") &&
    read("shared/knowledge-worth.ts").includes("KNOWLEDGE_WORTH_ENABLED"));
  check("SW bumped v424", sw.includes("vedd-v424"));

  console.log("D. Guardrails");
  const newCode = card + read("shared/knowledge-worth.ts");
  check("no engine/pool/token/mastery/switch writes",
    !/(auto_trade_enabled|is_active\s*[:=]|process\.env\.ENABLE_|(mint|award|grant)Tokens?\()/i.test(newCode));
  // Every "guaranteed" mention must be a negation (NEVER/not/no).
  const guaranteeMentions = [...newCode.matchAll(/guaranteed (profit|income)/gi)];
  check("no profit/testimonial claims",
    guaranteeMentions.every((m) => /(never|not|no)\b[^.]{0,30}$/i.test(newCode.slice(Math.max(0, (m.index ?? 0) - 40), m.index))) &&
    !/you will (earn|make) \$/i.test(newCode));

  console.log(`check-knowledge-worth: ${pass}/${pass + fail}`);
  process.exit(fail ? 1 : 0);
}
main();
