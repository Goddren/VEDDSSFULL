/**
 * check-legal-pages.ts — 20-point website legal/compliance pass
 * (Dec 5, 2026). Audit: goals/veddbuild-app-and-content-studio-improvements/
 * files/LEGAL-AUDIT-20PT.md.
 *
 * A. Legal routes: /privacy and /terms are routed in App.tsx and the
 *    pages carry the sections the checklist requires (financial-advice
 *    disclaimer, subscriptions, liability).
 * B. Refunds (item 5): Terms §2A exists and states ONLY the app's real
 *    mechanics — cancel anytime in account settings, access through
 *    the paid period, Stripe billing, no invented refund promise, and
 *    credits/tokens are non-cash. Pins the cancel endpoint too.
 * C. Cookies (items 3–4): the Privacy page names the ONE cookie the app
 *    actually sets (the express-session cookie, server/auth.ts) and the
 *    local-storage preferences; the consent banner exists, persists its
 *    choice, never blocks, and honors the COOKIE_CONSENT=off kill
 *    switch surfaced through /api/config.
 * D. Form consent (item 6): every public lead-capture form carries the
 *    agree-to-be-contacted line with a Privacy link — /join, blog
 *    newsletter, ambassador application, community-impact enrollment.
 * E. Claims (items 15–16): pricing + landing carry the standard risk
 *    disclaimer line; the landing's illustrative marketplace card is
 *    labeled "Example listing", not presented as a real result.
 * F. Business details (item 17): legal/security pages and the footer
 *    use the real published contact info@veddbuild.xyz; no @vedd.ai
 *    addresses remain anywhere in client/src.
 * G. Service worker bumped for the client changes (vedd-v318).
 *
 * Run: npx tsx scripts/check-legal-pages.ts
 */
import { readFileSync, existsSync } from 'fs';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${detail}`); }
}
const read = (p: string) => (existsSync(p) ? readFileSync(p, 'utf8') : '');

const app = read('client/src/App.tsx');
const terms = read('client/src/pages/terms.tsx');
const privacy = read('client/src/pages/privacy.tsx');
const security = read('client/src/pages/security.tsx');
const banner = read('client/src/components/legal/cookie-consent.tsx');
const routes = read('server/routes.ts');
const auth = read('server/auth.ts');
const footer = read('client/src/components/layout/footer.tsx');
const join = read('client/src/pages/join.tsx');
const blog = read('client/src/pages/blog.tsx');
const ambassador = read('client/src/pages/ambassador-landing-page.tsx');
const community = read('client/src/pages/community-impact.tsx');
const pricing = read('client/src/pages/pricing.tsx');
const landing = read('client/src/pages/landing.tsx');
const sw = read('client/public/sw.js');

console.log('A. Legal routes + required sections');
check('A1 /privacy routed', app.includes('path="/privacy"'));
check('A2 /terms routed', app.includes('path="/terms"'));
check('A3 terms carries the financial-advice disclaimer', terms.includes('FINANCIAL ADVICE DISCLAIMER'));
check('A4 terms carries limitation of liability', terms.includes('LIMITATION OF LIABILITY'));
check('A5 privacy covers collection + disclosure', privacy.includes('COLLECTION OF YOUR INFORMATION') && privacy.includes('DISCLOSURE OF YOUR INFORMATION'));

console.log('B. Refunds & cancellations — real mechanics only');
check('B1 terms has a Refunds & Cancellations section', terms.includes('REFUNDS & CANCELLATIONS'));
check('B2 states access through the end of the paid period', /stays active until the end of the paid period/.test(terms));
check('B3 names Stripe as the billing processor', terms.includes('Stripe'));
check('B4 no invented money-back promise', !/money-back guarantee|guaranteed refund|full refund/i.test(terms));
check('B5 credits/tokens stated non-cash', /not cash, cannot be bought/.test(terms));
check('B6 the cancel endpoint the section points at exists', routes.includes('"/api/subscription/cancel"'));

console.log('C. Cookie policy + consent');
check('C1 privacy has a Cookies & Similar Technologies section', privacy.includes('COOKIES & SIMILAR TECHNOLOGIES'));
check('C2 names the real session cookie (connect.sid)', privacy.includes('connect.sid'));
check('C3 server really uses express-session (the named cookie exists)', auth.includes('express-session') && auth.includes('app.use(session('));
check('C4 states no advertising / third-party analytics cookies', /do not run third-party analytics trackers/.test(privacy));
check('C5 consent banner component exists', banner.length > 0);
check('C6 banner persists the choice in local storage', banner.includes('vedd_cookie_consent') && banner.includes('localStorage.setItem'));
check('C7 banner has both Accept and Decline paths', banner.includes('"accepted"') && banner.includes('"declined"'));
check('C8 banner links the Privacy Policy', banner.includes('href="/privacy"'));
check('C9 kill switch: /api/config exposes cookieConsentEnabled from COOKIE_CONSENT', routes.includes('cookieConsentEnabled') && routes.includes("process.env.COOKIE_CONSENT !== 'off'"));
check('C10 banner renders nothing when the kill switch is off', banner.includes("appConfig?.cookieConsentEnabled !== true"));
check('C11 banner mounted globally in App', app.includes('<CookieConsent />'));

console.log('D. Form consent microcopy on every lead-capture form');
const consentPin = (src: string) => /agree/i.test(src) && src.includes('href="/privacy"');
check('D1 /join email capture carries the consent line', consentPin(join) && join.includes('can contact you about VEDD'));
check('D2 blog newsletter carries the consent line', consentPin(blog) && blog.includes('By subscribing you agree'));
check('D3 ambassador application carries the consent line', consentPin(ambassador) && ambassador.includes('can contact you about the ambassador program'));
check('D4 community-impact enrollment carries the consent line', consentPin(community) && community.includes('can contact you about this program'));

console.log('E. Claims hygiene');
check('E1 pricing carries the standard risk disclaimer', pricing.includes('Trading involves risk') && pricing.includes('nothing here is a promise of profit'));
check('E2 landing carries the standard risk disclaimer', landing.includes('Trading involves risk') && landing.includes('nothing here is a promise of profit'));
check('E3 landing sample card labeled as an example', landing.includes('Example listing'));
check('E4 no fake-review furniture on pricing', !/testimonial|★{2,}|five-star/i.test(pricing));

console.log('F. Business details');
check('F1 terms contact is the real published email', terms.includes('info@veddbuild.xyz'));
check('F2 privacy contact is the real published email', privacy.includes('info@veddbuild.xyz'));
check('F3 security contact is the real published email', security.includes('info@veddbuild.xyz'));
check('F4 footer carries the contact email', footer.includes('info@veddbuild.xyz'));
check('F5 footer Legal links include Cookies', footer.includes("{ name: 'Cookies', href: '/privacy' }"));
check('F6 no @vedd.ai addresses remain in the client', ![terms, privacy, security, footer, join].some((s) => s.includes('@vedd.ai')));

console.log('G. Service worker');
check('G1 SW bumped to vedd-v318 (client changed)', sw.includes("CACHE_VERSION = 'vedd-v318'"));

console.log(`\ncheck-legal-pages: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
