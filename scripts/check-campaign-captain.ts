/**
 * check-campaign-captain.ts — Campaign Captain measurement (Dec 20, 2026).
 * Plan: workspace/vedd-marketing-campaign-agent/PLAN.md (measurement first,
 * organic first; no spend, no publish, no engine/pool/token changes).
 *
 * A. Pure core: UTM/ref parse + slug sanitizing (markup/space/oversize
 *    stripped, ref keeps case), path sanitizing (query/hash dropped,
 *    protocol-relative rejected), first-touch merge (stored wins), campaign
 *    URL building, Earn-Your-Way presets all land on /university with the
 *    earn_your_way_7day campaign, conversion math (0 denominator -> null).
 * B. Server pins: page_views DDL + users signup-utm + last_login_at columns,
 *    first-touch WHERE signup_attributed_at IS NULL, paid = active/trialing
 *    WITH a Stripe/LS subscription id (earned free Premium excluded),
 *    first-lesson sources guarded by to_regclass, kill switch
 *    CAMPAIGN_TRACKING=off, no IP/UA columns stored.
 * C. Route pins: public page-view ingest (bot skip, rate cap, always 200),
 *    campaigns read is admin-only inside Agent Center, days allow-list.
 * D. Auth pins: register field-pick (no body spread into createUser),
 *    attribution + last_login on register, last_login on login, wallet
 *    signup attribution.
 * E. Client pins: first-touch localStorage capture, page view per route,
 *    attribution rides register payload centrally, University Start-free
 *    challenge CTA for signed-out, auth challenge banner, Agent Center
 *    Campaign Captain section with copyable tracked links.
 * F. Guardrails: no engine/pool/token/mastery files touched by name in the
 *    new modules, SW bumped to vedd-v420.
 *
 * Run: npx tsx scripts/check-campaign-captain.ts
 */
import { readFileSync } from "fs";
import {
  DIRECT_CAMPAIGN_LABEL,
  EARN_YOUR_WAY_CAMPAIGN,
  EARN_YOUR_WAY_LINKS,
  buildCampaignUrl,
  conversionPct,
  hasCampaignSignal,
  mergeFirstTouch,
  parseAttributionFromSearch,
  sanitizeAttribution,
  sanitizePath,
} from "../shared/campaign-tracking";

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = "") {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${detail}`); }
}
const read = (p: string) => readFileSync(p, "utf8");

function main() {
  console.log("A. Pure core");
  const a = parseAttributionFromSearch(
    "?utm_source=Instagram&utm_medium=Organic Social&utm_campaign=Earn_Your_Way_7Day&utm_content=Carousel Day 1&utm_term=Doji&ref=AbC123",
    "/university",
  );
  check("utm_source slug-lowered", a.utmSource === "instagram");
  check("utm_medium space -> underscore", a.utmMedium === "organic_social");
  check("utm_campaign parsed", a.utmCampaign === "earn_your_way_7day");
  check("utm_content parsed", a.utmContent === "carousel_day_1");
  check("utm_term parsed", a.utmTerm === "doji");
  check("ref keeps case", a.ref === "AbC123");
  check("landing path kept", a.landingPath === "/university");
  check("has signal", hasCampaignSignal(a));

  const evil = sanitizeAttribution({
    utmSource: '<script>alert(1)</script>',
    utmCampaign: "x".repeat(500),
    ref: "a b;c=d",
    landingPath: "/university?ref=secret#frag",
    isAdmin: true,
  } as any);
  check("markup stripped from source", !!evil.utmSource && !/[<>]/.test(evil.utmSource));
  check("oversize campaign capped at 80", (evil.utmCampaign ?? "").length === 80);
  check("ref charset capped", evil.ref === "abcd");
  check("landing query/hash dropped", evil.landingPath === "/university");
  check("unknown keys dropped", !("isAdmin" in evil));

  check("protocol-relative path rejected", sanitizePath("//evil.com/x") === null);
  check("relative path rejected", sanitizePath("university") === null);
  check("root path ok", sanitizePath("/") === "/");
  check("empty attribution has no signal", !hasCampaignSignal(sanitizeAttribution({})));
  check("direct label honest", DIRECT_CAMPAIGN_LABEL === "(direct / none)");

  const first = parseAttributionFromSearch("?utm_source=instagram&utm_campaign=earn_your_way_7day", "/university");
  const second = parseAttributionFromSearch("?utm_source=facebook&utm_campaign=other", "/university");
  check("first touch wins over later click", mergeFirstTouch(first, second) === first);
  check("empty stored takes incoming", mergeFirstTouch(null, second) === second);
  check("no-signal incoming keeps stored", mergeFirstTouch(first, sanitizeAttribution({})).utmSource === "instagram");

  check("buildCampaignUrl", buildCampaignUrl("/university", { utmSource: "IG", utmCampaign: "x y" }) === "/university?utm_source=ig&utm_campaign=x_y");
  check("Earn-Your-Way presets >= 4 platforms", EARN_YOUR_WAY_LINKS.length >= 4);
  check("all presets land on /university", EARN_YOUR_WAY_LINKS.every((l) => l.path.startsWith("/university?")));
  check("all presets carry the campaign", EARN_YOUR_WAY_LINKS.every((l) => l.path.includes(`utm_campaign=${EARN_YOUR_WAY_CAMPAIGN}`)));
  check("preset contents distinct", new Set(EARN_YOUR_WAY_LINKS.map((l) => l.path)).size === EARN_YOUR_WAY_LINKS.length);

  check("conversion 3/40 = 7.5", conversionPct(3, 40) === 7.5);
  check("conversion 0 denominator = null (no measurement)", conversionPct(0, 0) === null);
  check("conversion 0/10 = 0", conversionPct(0, 10) === 0);

  console.log("B. Server service pins");
  const svc = read("server/services/campaign-tracking.ts");
  check("page_views table DDL", svc.includes("CREATE TABLE IF NOT EXISTS page_views"));
  for (const col of ["signup_utm_source", "signup_utm_medium", "signup_utm_campaign", "signup_utm_content", "signup_utm_term", "signup_ref", "signup_landing_path", "signup_attributed_at", "last_login_at"]) {
    check(`users.${col} column`, svc.includes(col));
  }
  check("first-touch write-once guard", svc.includes("signup_attributed_at IS NULL"));
  check("paid requires payment subscription id", svc.includes("stripe_subscription_id IS NOT NULL") && svc.includes("ls_subscription_id IS NOT NULL"));
  check("paid status active/trialing", svc.includes("subscription_status IN ('active', 'trialing')"));
  check("first-lesson tables to_regclass-guarded", svc.includes("to_regclass('public.ambassador_training_progress')") && svc.includes("to_regclass('public.workforce_course_progress')") && svc.includes("to_regclass('public.ambassador_journey')"));
  check("kill switch CAMPAIGN_TRACKING=off", svc.includes('env.CAMPAIGN_TRACKING !== "off"'));
  check("no IP/UA stored", !/visitor_ip|user_agent|ip_address/.test(svc));
  check("api paths never recorded as views", svc.includes('path.startsWith("/api/")'));
  check("ensure failure not cached", svc.includes("ensurePromise = null"));

  console.log("C. Route pins");
  const ingest = read("server/routes/campaign-tracking.ts");
  check("page-view ingest route", ingest.includes('router.post("/page-view"'));
  check("bot skip", ingest.includes("BOT_RE") && ingest.includes('skipped: "bot"'));
  check("rate cap", ingest.includes("RATE_MAX") && ingest.includes('skipped: "rate"'));
  check("kill switch answers enabled:false", ingest.includes("enabled: false"));
  const ac = read("server/routes/agent-center.ts");
  check("campaigns endpoint in Agent Center", ac.includes("router.get('/campaigns'"));
  check("campaigns admin-only", ac.includes("Campaign numbers are admin-only") && ac.includes("access?.isAdmin"));
  check("days allow-list 7/30/90", ac.includes("[7, 30, 90].includes(daysRaw)"));
  check("links served with stats", ac.includes("EARN_YOUR_WAY_LINKS"));
  const routes = read("server/routes.ts");
  check("track router mounted", routes.includes("app.use('/api/track', campaignTrackingRouter)"));
  check("wallet signup attribution", routes.includes("recordSignupAttribution(user!.id, req.body?.attribution)"));

  console.log("D. Auth pins");
  const auth = read("server/auth.ts");
  check("register field-pick, no body spread", auth.includes("username: req.body.username") && !auth.includes("...req.body,"));
  check("register stamps attribution", auth.includes("recordSignupAttribution(user.id, attribution)"));
  check("register + login stamp last_login", (auth.match(/touchLastLogin\(user\.id\)/g) ?? []).length >= 2);
  check("attribution fail-open", auth.includes("recordSignupAttribution(user.id, attribution).catch"));
  const index = read("server/index.ts");
  check("boot ensure campaign tables", index.includes("ensureCampaignTables") && index.includes("campaign tracking tables ready"));

  console.log("E. Client pins");
  const clientLib = read("client/src/lib/campaign-tracking.ts");
  check("first-touch localStorage", clientLib.includes("vedd_attribution_v1") && clientLib.includes("mergeFirstTouch"));
  check("90-day attribution expiry", clientLib.includes("90 * 24 * 60 * 60 * 1000"));
  check("page-view beacon endpoint", clientLib.includes("/api/track/page-view"));
  check("view dedupe window", clientLib.includes("lastViewPath"));
  const app = read("client/src/App.tsx");
  check("page view per route change", app.includes("trackPageView(location)"));
  const useAuth = read("client/src/hooks/use-auth.tsx");
  check("attribution rides register centrally", useAuth.includes("getStoredAttribution()") && useAuth.includes("attribution"));
  const walletBtn = read("client/src/components/wallet/wallet-login-button.tsx");
  check("wallet login carries attribution", walletBtn.includes("attribution: getStoredAttribution()"));
  const uni = read("client/src/pages/university.tsx");
  check("University Start-free challenge CTA", uni.includes("Start free — Earn-Your-Way 7-Day Challenge"));
  check("no profit promise in CTA copy", uni.includes("no profit promises") && uni.includes("tokens have no cash value"));
  const authPage = read("client/src/pages/auth-page.tsx");
  check("auth challenge banner", authPage.includes("Earn-Your-Way 7-Day Challenge") && authPage.includes("EARN_YOUR_WAY_CAMPAIGN"));
  check("campaign arrival opens register tab", authPage.includes('if (camp) { setCampaign(camp); setActiveTab("register"); }'));
  const acPage = read("client/src/pages/agent-center.tsx");
  check("Campaign Captain section", acPage.includes("CampaignCaptainSection") && acPage.includes("Campaign Captain — views to paid"));
  check("copyable tracked links", acPage.includes("tracked links to post") && acPage.includes("navigator.clipboard"));
  check("honest empty state", acPage.includes("Nothing is backfilled"));
  const hooks = read("client/src/components/agent-center-hooks.ts");
  check("campaigns hook 403 -> null (non-admin no card)", hooks.includes("res.status === 403"));

  console.log("F. Guardrails");
  const newModules = svc + ingest + clientLib + read("shared/campaign-tracking.ts");
  check("no engine/pool/token/mastery writes in new modules",
    !/ENABLE_KALSHI|ENABLE_POLYMARKET|auto_trade|veddTokenService|enqueueReferralReward|mastery|live.?switch/i.test(newModules));
  check("no spend/publish calls in new modules",
    !/createCampaign|ads\.|publishPost|sendDm|graph\.facebook/i.test(newModules));
  check("SW bumped v420", read("client/public/sw.js").includes("vedd-v420"));

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) process.exit(1);
}

main();
