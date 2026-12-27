import { STREET_COURSES, streetNarration } from "../shared/claude-street-school";
import { readFileSync } from "fs";
let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { c ? pass++ : fail++; if (!c) console.log("FAIL", m); };
ok(STREET_COURSES.length === 2, "2 courses");
const [c101, flu] = STREET_COURSES;
ok(c101.lessons.length === 10, "claude101 orientation+9");
ok(flu.lessons.length === 14, "fluency 14");
for (const c of STREET_COURSES) {
  ok(c.quiz.length === 8, `${c.id} quiz 8`);
  ok(c.officialUrl.startsWith("https://academy.claude.com/"), `${c.id} official link`);
  const ids = new Set<string>();
  for (const l of c.lessons) {
    ok(!ids.has(l.id), `unique ${l.id}`); ids.add(l.id);
    ok(l.street.length > 120 && l.pass.length === 3, `${l.id} street+pass`);
    ok(!!l.incident && !!l.example && !!l.reason, `${l.id} incident/example/reason`);
    ok(l.check.options.length === 3 && l.check.correct >= 0 && l.check.correct < 3, `${l.id} check`);
    ok((streetNarration(c.id, l.id) || "").includes(l.street.slice(0, 40)), `${l.id} narration`);
  }
  for (const q of c.quiz) ok(q.options.length === 3 && q.correct >= 0 && q.correct < 3, `${c.id} quiz q`);
}
ok(streetNarration("nope", "nope") === undefined, "unknown lesson undefined");
const page = readFileSync("client/src/pages/workforce-academy.tsx", "utf8");
ok(page.includes("ClaudeStreetSchool") && page.includes("street-school"), "initiative tab wired");
const comp = readFileSync("client/src/components/claude-street-school.tsx", "utf8");
ok(comp.includes("requireRecordedVoice") && comp.includes("ANIMATED EXPLAINER"), "G voice + explainer");
const routes = readFileSync("server/routes.ts", "utf8");
ok(routes.includes("/api/academy/street-school/:course/:lesson/narration"), "narration endpoint");
ok(readFileSync("client/public/sw.js", "utf8").includes("vedd-v446"), "SW v446");
console.log(`check-claude-street-school: ${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
