/**
 * check-seminar-registration.ts — VEDD Beginner Night /seminar (Dec 20, 2026).
 * Free 90-minute virtual Beginner Night, date TBD (announced soon — no
 * proposed date printed as fact). Teach first, pitch last, no profit or
 * testimonial claims, practice/shadow/paper labeled, VEDD Initiative
 * nonprofit being built / not formed.
 *
 * A. Pure core: validation (name/email required, mobile/consent/experience
 *    optional), email normalization (dedupe key), mobile normalization,
 *    experience allow-list, consent only on explicit true, UTM default
 *    campaign vedd_seminar_virtual + landing /seminar, visitor UTMs kept,
 *    cap parsing (default 100, garbage -> default), cap/waitlist decision.
 * B. Server pins: seminar_registrations DDL + UNIQUE(seminar_key, email),
 *    dedupe returns existing status without overwrite, advisory-lock cap
 *    transaction, ON CONFLICT DO NOTHING, kill switch
 *    SEMINAR_REGISTRATION=off, cap env SEMINAR_REGISTRATION_CAP, no IP/UA
 *    stored, no email/text sending in the module.
 * C. Route pins: public status (no counts leak) + register (bot skip,
 *    rate cap, honeypot, field-pick, 503 when off), router mounted at
 *    /api/seminar, boot ensure, Agent Center seminar read admin-only.
 * D. Client pins: /seminar route, date-announced-soon copy with no locked
 *    date, teach-first blocks before the form, pitch-last University link,
 *    risk disclaimer, Initiative being-built copy, waitlist/already
 *    states, Agent Center seat + waitlist card (403 -> no card).
 * E. Guardrails: no engine/pool/token/mastery/switch writes in the new
 *    modules, no profit/testimonial claims on the page, SW vedd-v421.
 *
 * Run: npx tsx scripts/check-seminar-registration.ts
 */
import { readFileSync } from "fs";
import {
  SEMINAR_DEFAULT_CAMPAIGN,
  SEMINAR_DEFAULT_CAP,
  decideSeminarStatus,
  normalizeMobile,
  seminarAttribution,
  seminarCapFromEnv,
  validateSeminarRegistration,
} from "../shared/seminar";

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${detail}`); }
}
const read = (p: string) => readFileSync(p, "utf8");

function main() {
  console.log("A. Pure core");
  const good = validateSeminarRegistration({
    name: "  Jane  Doe ",
    email: " Jane.Doe@Example.COM ",
    mobile: "(918) 555-0100",
    consent: true,
    experience: "brand_new",
    isAdmin: true,
  } as any);
  check("valid payload ok", good.ok);
  if (good.ok) {
    check("name collapsed/trimmed", good.value.name === "Jane Doe");
    check("email normalized lowercase (dedupe key)", good.value.email === "jane.doe@example.com");
    check("mobile normalized digits", good.value.mobile === "9185550100");
    check("consent true kept", good.value.consent === true);
    check("experience kept", good.value.experience === "brand_new");
    check("unknown keys dropped", !("isAdmin" in good.value));
    check("default campaign vedd_seminar_virtual", good.value.attribution.utmCampaign === SEMINAR_DEFAULT_CAMPAIGN);
    check("default landing /seminar", good.value.attribution.landingPath === "/seminar");
  }

  const minimal = validateSeminarRegistration({ name: "Jo", email: "jo@example.com" });
  check("mobile/consent/experience optional", minimal.ok);
  if (minimal.ok) {
    check("mobile null when omitted", minimal.value.mobile === null);
    check("consent false when omitted", minimal.value.consent === false);
    check("experience null when omitted", minimal.value.experience === null);
  }
  const consentString = validateSeminarRegistration({ name: "Jo", email: "jo@example.com", consent: "yes" });
  check("consent only on explicit boolean true", consentString.ok && consentString.value.consent === false);

  check("missing name rejected", !validateSeminarRegistration({ email: "a@b.co" }).ok);
  check("one-char name rejected", !validateSeminarRegistration({ name: "J", email: "a@b.co" }).ok);
  check("missing email rejected", !validateSeminarRegistration({ name: "Jo" }).ok);
  check("garbage email rejected", !validateSeminarRegistration({ name: "Jo", email: "not-an-email" }).ok);
  check("bad mobile rejected", !validateSeminarRegistration({ name: "Jo", email: "a@b.co", mobile: "call me" }).ok);
  check("short mobile rejected", !validateSeminarRegistration({ name: "Jo", email: "a@b.co", mobile: "123" }).ok);
  check("unknown experience rejected", !validateSeminarRegistration({ name: "Jo", email: "a@b.co", experience: "guru" }).ok);
  check("null payload rejected, no throw", !validateSeminarRegistration(null).ok);
  check("mobile +country kept", normalizeMobile("+1 918 555 0100") === "+19185550100");
  check("blank mobile -> null", normalizeMobile("  ") === null);

  const withUtm = seminarAttribution({ utm_source: "Instagram", utm_campaign: "My_Campaign" });
  check("visitor UTMs kept (sanitized)", withUtm.utmSource === "instagram" && withUtm.utmCampaign === "my_campaign");
  check("default campaign only fills the gap", seminarAttribution({}).utmCampaign === "vedd_seminar_virtual");

  check("cap default 100", SEMINAR_DEFAULT_CAP === 100 && seminarCapFromEnv(undefined) === 100);
  check("cap env parsed", seminarCapFromEnv("250") === 250);
  check("cap garbage -> default", seminarCapFromEnv("abc") === 100 && seminarCapFromEnv("0") === 100 && seminarCapFromEnv("-5") === 100);
  check("under cap -> registered", decideSeminarStatus(99, 100) === "registered");
  check("at cap -> waitlisted", decideSeminarStatus(100, 100) === "waitlisted");
  check("over cap -> waitlisted", decideSeminarStatus(150, 100) === "waitlisted");

  console.log("B. Server service pins");
  const svc = read("server/services/seminar-registration.ts");
  check("seminar_registrations DDL", svc.includes("CREATE TABLE IF NOT EXISTS seminar_registrations"));
  check("unique dedupe index (seminar_key, email)", svc.includes("UNIQUE INDEX IF NOT EXISTS idx_seminar_registrations_key_email"));
  check("dedupe returns existing, alreadyRegistered", svc.includes("alreadyRegistered: true"));
  check("advisory-lock cap transaction", svc.includes("pg_advisory_xact_lock") && svc.includes("BEGIN") && svc.includes("COMMIT"));
  check("insert ON CONFLICT DO NOTHING", svc.includes("ON CONFLICT (seminar_key, email) DO NOTHING"));
  check("kill switch SEMINAR_REGISTRATION=off", svc.includes('env.SEMINAR_REGISTRATION !== "off"'));
  check("cap env SEMINAR_REGISTRATION_CAP", svc.includes("SEMINAR_REGISTRATION_CAP"));
  check("no IP/UA stored", !/visitor_ip|user_agent|ip_address/.test(svc));
  check("no email/text sending in service", !/sendMail|sendSms|twilio|sendgrid|resend/i.test(svc));
  check("ensure failure not cached", svc.includes("ensurePromise = null"));
  const schema = read("shared/schema.ts");
  check("drizzle schema mirrors table", schema.includes('pgTable("seminar_registrations"') && schema.includes("uniqueSeminarEmail"));

  console.log("C. Route pins");
  const route = read("server/routes/seminar.ts");
  check("status + register routes", route.includes('router.get("/status"') && route.includes('router.post("/register"'));
  check("status leaks no counts", !route.includes("registered:") || route.includes("alreadyRegistered"));
  check("kill switch 503, no write", route.includes("status(503)") && route.includes("seminarRegistrationEnabled()"));
  check("bot skip + rate cap + honeypot", route.includes("BOT_RE") && route.includes("RATE_MAX") && route.includes("website"));
  check("field-pick, no body spread", route.includes("name: req.body?.name") && !route.includes("...req.body"));
  check("server validation", route.includes("validateSeminarRegistration"));
  const routes = read("server/routes.ts");
  check("seminar router mounted", routes.includes("app.use('/api/seminar', seminarRouter)"));
  const index = read("server/index.ts");
  check("boot ensure seminar table", index.includes("ensureSeminarTables") && index.includes("seminar registrations table ready"));
  const ac = read("server/routes/agent-center.ts");
  check("agent-center seminar endpoint", ac.includes("router.get('/seminar'"));
  check("seminar numbers admin-only", ac.includes("Seminar numbers are admin-only") && ac.includes("access?.isAdmin"));

  console.log("D. Client pins");
  const app = read("client/src/App.tsx");
  check("/seminar route", app.includes('<Route path="/seminar" component={SeminarPage} />'));
  const page = read("client/src/pages/seminar.tsx");
  check("date announced soon, join the list", page.includes("Date announced soon — join the list"));
  check("no locked/proposed date printed", !/jan(uary)?\s*21|2027/i.test(page));
  check("90-minute free virtual", page.includes("90-minute") && page.includes("Virtual"));
  check("teach blocks before form", page.indexOf("What you walk away knowing") < page.indexOf('id="register"'));
  check("pitch last (University link after form)", page.indexOf("/university") > page.indexOf('id="register"'));
  check("risk disclaimer", page.includes("Risk disclaimer") && page.includes("not financial"));
  check("practice/shadow/paper labeled", /shadow and paper/i.test(page) && page.includes("labeled"));
  check("Initiative being built, not formed", page.includes("being built") && page.includes("not formed yet"));
  check("no accreditation/tax-exempt claim", page.includes("No accreditation or tax-exempt claim"));
  check("waitlist + already-registered states", page.includes("waitlist") && page.includes("already on the list"));
  check("closed state (kill switch)", page.includes("Registration is closed right now"));
  check("name/email required, rest optional", page.includes("Your name *") && page.includes("(optional)"));
  check("attribution rides the submit", page.includes("attribution: seminarAttribution()"));
  const acPage = read("client/src/pages/agent-center.tsx");
  check("Agent Center seminar card", acPage.includes("SeminarSection") && acPage.includes("Beginner Night — seminar seats"));
  check("card shows registered + waitlist + cap", acPage.includes('"Registered"') && acPage.includes('"Waitlist"') && acPage.includes('"Seat cap"'));
  const hooks = read("client/src/components/agent-center-hooks.ts");
  check("seminar hook 403 -> null (non-admin no card)", hooks.includes("useSeminarStats") && hooks.includes("res.status === 403"));

  console.log("E. Guardrails");
  const newModules = svc + route + read("shared/seminar.ts");
  check("no engine/pool/token/mastery/switch writes in new modules",
    !/ENABLE_KALSHI|ENABLE_POLYMARKET|auto_trade|veddTokenService|enqueueReferralReward|mastery|live.?switch/i.test(newModules));
  check("no spend/publish/send calls in new modules",
    !/createCampaign|publishPost|sendDm|graph\.facebook/i.test(newModules));
  check("no profit/testimonial claims on page",
    !/guaranteed profit|make \$|earn \$|testimonial|students made|win rate/i.test(page));
  check("SW bumped v421", read("client/public/sw.js").includes("vedd-v421"));

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) process.exit(1);
}

main();
