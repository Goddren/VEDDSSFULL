import * as fs from "fs";
// VEDD INITIATIVE rename (Dec 20, 2026): Workforce Academy -> VEDD Initiative,
// the nonprofit sector of VEDD — being built, NOT formed yet. Display only:
// route /workforce-academy, /api/workforce/* and DB names are untouched.
// Spoken lesson body + orientation transcript keep the old name until the
// G-voice audio is re-recorded, so description stays synced to the voice.
let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { cond ? pass++ : fail++; console.log(`${cond ? "✓" : "✗"} ${name}`); };
const read = (p: string) => fs.readFileSync(p, "utf8");

const proof = read("shared/academy-proof.ts");
ok("initiative name + honest line constants", proof.includes("INITIATIVE_NAME = 'VEDD Initiative'") && proof.includes("INITIATIVE_HONEST_LINE"));
ok("honest: nonprofit not formed yet", proof.includes("the nonprofit is not formed yet") && proof.includes("do not claim accreditation or tax-exempt status"));
ok("proof line renamed + honest", proof.includes("The free VEDD Initiative") && proof.includes("nonprofit sector, being built now (nonprofit not formed yet)"));

const page = read("client/src/pages/workforce-academy.tsx");
ok("hero H1 VEDD INITIATIVE", page.includes(">VEDD INITIATIVE</h1>"));
ok("hero nonprofit-sector eyebrow + honest line", page.includes("NONPROFIT SECTOR — BEING BUILT") && page.includes("{INITIATIVE_HONEST_LINE}"));
ok("cert title/standard renamed", page.includes("VEDD Initiative Certified") && page.includes("VEDD Initiative Standard"));
ok("route/API untouched", page.includes("/api/workforce/course-progress") && page.includes("/api/workforce/certificates"));

const uni = read("client/src/pages/university.tsx");
ok("university tracks renamed", (uni.match(/name: "VEDD Initiative"/g) || []).length >= 2 && !uni.includes('name: "Workforce Academy"'));
ok("university honest not-formed framing", uni.includes("nonprofit is not formed yet"));

const header = read("client/src/components/layout/header.tsx");
ok("nav renamed, route kept", header.includes("name: 'VEDD Initiative', path: '/workforce-academy'"));

const routes = read("server/routes.ts");
ok("cert issuer/title renamed", routes.includes("— VEDD Initiative`") && routes.includes("'VEDD Initiative Certificate'"));

// No user-facing surface may still display the old name (spoken lesson body in
// workforce-academy.tsx + orientation transcript are the documented exceptions).
const surfaces = [
  "client/src/pages/about.tsx", "client/src/pages/certifications.tsx",
  "client/src/pages/dashboard.tsx", "client/src/pages/landing.tsx",
  "client/src/pages/vault-home.tsx", "client/src/pages/vedd-ecosystem.tsx",
  "client/src/pages/university.tsx", "client/src/pages/impact-dashboard.tsx",
  "client/src/pages/event-kit-content.html", "client/src/pages/public-carousel.tsx",
  "shared/ambassador-sales-script.ts", "shared/sales-brain.ts",
  "server/services/daily-carousel-auto-core.ts", "server/services/share-seo.ts",
];
for (const s of surfaces) ok(`no old name on ${s}`, !read(s).includes("Workforce Academy"));

const sw = read("client/public/sw.js");
ok("SW v415", sw.includes("vedd-v415"));
console.log(`\n${pass}/${pass + fail} passed`);
if (fail) process.exit(1);
