/* VEDD University wiring check — route, crest, menu shortcuts, real
   progress sources, honest nonprofit/locations framing. */
import { readFileSync } from "fs";

const read = (p: string) => readFileSync(p, "utf8");
let pass = 0, fail = 0;
const check = (name: string, ok: boolean) => {
  if (ok) { pass++; } else { fail++; console.log(`FAIL: ${name}`); }
};

const app = read("client/src/App.tsx");
const header = read("client/src/components/layout/header.tsx");
const page = read("client/src/pages/university.tsx");
const crest = read("client/src/components/university-crest.tsx");
const sw = read("client/public/sw.js");

check("route /university", app.includes('path="/university"'));
check("existing routes preserved", ["/workforce-academy", "/ambassador-training", "/devotional", "/ambassador/free-path", "/vault-home"].every((r) => app.includes(`path="${r}"`)));
check("crest family-crest artwork", crest.includes("/university-crest.png"));
check("crest shield icon + banner text", crest.includes("/university-crest-shield.png") && crest.includes("VOUS ETES") && crest.includes("DIEUX"));
check("menu shortcut desktop button", header.includes('data-testid="button-university"'));
check("menu shortcut dropdown", header.includes("VEDD University") && header.includes("UniversityCrestIcon"));
check("menu shortcut mobile", header.includes('data-testid="mobile-nav-university"'));
check("real progress sources", ["/api/workforce/course-progress", "/api/ambassador/training/progress", "/api/ambassador/journey", "/api/devotionals/my-stats", "/api/vedd/path", "/api/vedd/daily-lessons"].every((e) => page.includes(e)));
check("tracks linked", ["/workforce-academy", "/ambassador-training", "/ambassador/free-path", "/devotional", "/vault-home"].every((r) => page.includes(`href: "${r}"`) || page.includes(`href="${r}"`)));
check("reminder opt-in local", page.includes("vedd-university-reminder") && page.includes("no spam"));
check("no fake push claim", !/push notification/i.test(page));
check("certification pathway", ["Learn", "Practice", "Teach back", "Certify"].every((s) => page.includes(s)));
check("honest nonprofit framing", page.includes("don't claim accreditation we don't have yet"));
check("honest future locations", page.includes("aren't announced yet"));
check("earn path surfaced", page.includes("Free login. Learn. Earn") && page.includes("500 VEDD = 1 free Premium week") && page.includes("30%"));
check("real token balance wired", page.includes("/api/vedd/vault-home") && page.includes("@shared/token-rewards"));
check("disclaimer", page.includes("Not financial advice"));
check("SW bumped past v377", !sw.includes("vedd-v377"));

const orientation = read("client/src/components/university-orientation.tsx");
check("clean family crest badge: cream shield/2 lions", crest.includes("cream") && crest.includes("TWO gold lions"));
check("orientation popup first-visit + replay", page.includes("ORIENTATION_SEEN_KEY") && page.includes("button-watch-orientation"));
check("orientation video + chapters", orientation.includes("/university-orientation.mp4") && orientation.includes("ORIENTATION_CHAPTERS") && orientation.includes("Register free") && orientation.includes("Climb & teach"));
check("orientation transcript + disclaimer", orientation.includes("TRANSCRIPT") && orientation.includes("Not financial advice"));

const bp = read("client/src/components/university-blueprint.tsx");
check("blueprint blocks", ["BLOCK 1", "BLOCK 2", "BLOCK 3", "BLOCK 4"].every((b) => page.includes(b)));
check("blueprint animated breakdowns", ["candle", "network", "stairs", "book", "coins", "teach"].every((v) => bp.includes(v)) && bp.includes("Auto-step"));
check("blueprint audio sync + seek", bp.includes("onTimeUpdate") && bp.includes("currentTime") && bp.includes("Listen — G voice"));
check("blueprint real audio sources", page.includes("/api/devotionals/") && page.includes("narration") && page.includes("/lesson-media/audio/academy/") && page.includes("/lesson-media/audio/ambassador/") && page.includes("/api/training-drop/today/narration"));
check("blueprint notes saved", bp.includes("vedd-university-blueprint-notes"));
check("blueprint honest earn framing", page.includes("Tokens have no cash value") && page.includes("500 = free week"));
check("crest kept on page", page.includes("UniversityCrest"));
check("SW v395", sw.includes("vedd-v395"));

console.log(`check-university: ${pass}/${pass + fail}`);
process.exit(fail ? 1 : 0);
