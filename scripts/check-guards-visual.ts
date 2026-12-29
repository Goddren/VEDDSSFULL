// Visual Guards setup check (Dec 28, 2026): presentation-only primitives
// wired into every Guards & Trails panel, raw rows behind See details,
// honest unknown/choking/protecting status, SW bumped. No gate logic.
import { readFileSync } from "node:fs";

const visual = readFileSync("client/src/components/guards-visual.tsx", "utf8");
const panel = readFileSync("client/src/components/engine-safeguards-panel.tsx", "utf8");
const page = readFileSync("client/src/pages/guards-trails.tsx", "utf8");
const sw = readFileSync("client/public/sw.js", "utf8");

let pass = 0, fail = 0;
const check = (name: string, ok: boolean) => { ok ? pass++ : (fail++, console.log("FAIL", name)); };

for (const s of ["Protecting", "Unknown yet", "Choking or failing", "What this mean", "What happen next", "See details", "motion-reduce", "progressbar"]) {
  check(`visual has ${s}`, visual.includes(s));
}
check("status known=0 unknown", visual.includes("opts.known <= 0"));
check("status choking avgR>=0.1", visual.includes("opts.avgR >= 0.1"));
check("status protecting avgR<=-0.1", visual.includes("opts.avgR <= -0.1"));
for (const c of ["VisualSummary", "ProgressBar", "KnownBar", "WouldBeBar", "FireBar", "GradeSepMeter", "SeeDetails", "CellBars"]) {
  check(`panel uses ${c}`, panel.includes(c));
}
check("panel summaries >=10", (panel.match(/<VisualSummary/g) || []).length >= 10);
check("panel SeeDetails >=10", (panel.match(/<SeeDetails>/g) || []).length >= 10);
check("Hy floor 200", panel.includes("floor={200}"));
check("grade sep bar 0.2R", visual.includes("barR = 0.2"));
check("page legend", page.includes("guards-legend") && page.includes("How to read this page"));
check("SW v453", sw.includes("vedd-v453"));
check("no gate constants touched in visual", !/88|auto_trade|ENABLE_/.test(visual));

console.log(`guards-visual ${pass}/${pass + fail}`);
if (fail) process.exit(1);
