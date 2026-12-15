/**
 * check-course14-proof-surfaces.ts — every surface rendering Course 14 /
 * Academy proof reads the same facts (Dec 14, 2026).
 *
 * Proves: shared/academy-proof.ts carries the verified facts (14 courses,
 * 100 lessons; Course 14 flagship 90m + 3-session series, 4 narrated videos,
 * 25 cards, 7-question assessment at 80%, certificate; org VEDDBUILD,
 * portfolio veddbuild.xyz); Academy catalog lesson counts sum to 100 with
 * course 14 at 4; no audited surface carries stale counts (12 courses,
 * 19 videos), fabricated outcome numbers (1,247 / 384 / 1,895), the dead
 * veddbuild.com domain, or invented testimonial quotes; testimonial and
 * outcome slots render honest empty states; cert verify reads the DB row
 * before the legacy flat file; SW is vedd-v371.
 *
 * Run: npx tsx scripts/check-course14-proof-surfaces.ts
 */
import * as fs from 'fs';
import {
  ACADEMY_COURSES, ACADEMY_LESSONS, COURSE14, ORG_NAME, PORTFOLIO_HOST,
  ACADEMY_PROOF_LINE, COURSE14_PROOF_LINE, TESTIMONIAL_EMPTY_STATE, OUTCOMES_EMPTY_STATE,
} from '../shared/academy-proof';
import { BUSINESS_LESSONS } from '../shared/lesson-videos';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`); }
}
const read = (p: string) => fs.readFileSync(p, 'utf8');

console.log('── source of truth ──');
check('org is VEDDBUILD (no .com)', ORG_NAME === 'VEDDBUILD');
check('portfolio is veddbuild.xyz', PORTFOLIO_HOST === 'veddbuild.xyz');
check('academy 14 courses / 100 lessons', ACADEMY_COURSES === 14 && ACADEMY_LESSONS === 100);
check('course14 flagship 90m + title', COURSE14.flagshipMinutes === 90 && COURSE14.flagshipTitle === 'Your First Employee Who Never Sleeps');
check('course14 series', COURSE14.series.join('|') === 'Money/Paperwork|Customers/Growth|Team/Systems');
check('course14 4 videos / 25 cards / 7q / 80% / cert',
  COURSE14.narratedVideos === 4 && COURSE14.explainerCards === 25 &&
  COURSE14.assessmentQuestions === 7 && COURSE14.passingScore === 80 && COURSE14.certificate);
check('business manifest backs 5 lessons / 25 cards',
  BUSINESS_LESSONS.length === 5 && BUSINESS_LESSONS.reduce((n, l) => n + l.cards.length, 0) === 25);
check('proof lines carry counts', ACADEMY_PROOF_LINE.includes('14 courses, 100 lessons') && COURSE14_PROOF_LINE.includes('90-minute'));
check('empty states are honest', TESTIMONIAL_EMPTY_STATE.includes('No testimonials yet') && OUTCOMES_EMPTY_STATE.includes('not reported yet'));

console.log('── academy catalog ──');
const academy = read('client/src/pages/workforce-academy.tsx');
const catalog = [...academy.matchAll(/\{ id: (\d+), title: "[^"]+".*?lessons: (\d+), enrolled: 0 \}/g)];
check('catalog has 14 courses', catalog.length === 14, `found ${catalog.length}`);
check('catalog lessons sum to 100', catalog.reduce((n, m) => n + Number(m[2]), 0) === 100);
check('course 14 catalog proof', academy.includes('90-minute flagship') && academy.includes('3-session series (Money/Paperwork, Customers/Growth, Team/Systems)'));
check('course 14 accreditation entry', academy.includes('14: { code: "AIB"'));
check('academy reads proof constants', academy.includes('@shared/academy-proof') && academy.includes('COURSE14_PROOF_LINE'));
check('academy testimonial empty state', academy.includes('TESTIMONIAL_EMPTY_STATE'));
check('cert verify link is xyz', academy.includes('https://veddbuild.xyz/verify/'));

console.log('── surfaces: no stale/fabricated proof ──');
const surfaces: Record<string, string> = {
  'academy': 'client/src/pages/workforce-academy.tsx',
  'vault-home/today': 'client/src/pages/vault-home.tsx',
  'landing': 'client/src/pages/landing.tsx',
  'about': 'client/src/pages/about.tsx',
  'sales-script': 'shared/ambassador-sales-script.ts',
  'sales-brain': 'shared/sales-brain.ts',
  'event-kit': 'client/src/pages/event-kit-content.html',
  'impact': 'client/src/pages/impact-dashboard.tsx',
  'ecosystem': 'client/src/pages/vedd-ecosystem.tsx',
  'grants-preview': 'client/src/components/grants/proposal-preview.tsx',
  'ambassador-training': 'client/src/pages/ambassador-training.tsx',
};
const stale: [string, RegExp][] = [
  ['12 courses', /\b12 (free |full )?courses\b/],
  ['19 videos', /\b19 (lesson )?videos\b/],
  ['fabricated 1,247/384/1,895', /1,247|1,895|certificates: 384|\+ 384/],
  ['dead veddbuild.com', /veddbuild\.com/],
  ['org with .com', /VEDDBUILD\.COM/],
  ['VEDD Technologies org', /VEDD Technologies/],
];
for (const [name, path] of Object.entries(surfaces)) {
  const text = read(path);
  for (const [label, re] of stale) check(`${name}: no ${label}`, !re.test(text));
}
check('vault-home renders academy proof', read(surfaces['vault-home/today']).includes('ACADEMY_PROOF_LINE'));
check('about renders course14 proof + empty state',
  read(surfaces['about']).includes('COURSE14_PROOF_LINE') && read(surfaces['about']).includes('TESTIMONIAL_EMPTY_STATE'));
check('landing states 14/100 + course 14', /14 courses, 100 lessons/.test(read(surfaces['landing'])) && read(surfaces['landing']).includes('AI for Business Owners'));
check('sales script reads proof constants', read(surfaces['sales-script']).includes("from './academy-proof'"));
check('impact export is honest proof summary', read(surfaces['impact']).includes('OUTCOMES_EMPTY_STATE') && read(surfaces['impact']).includes('VEDDBUILD_Academy_Proof_Summary'));
check('ecosystem brief reads proof constants', read(surfaces['ecosystem']).includes('COURSE14_PROOF_LINE'));

console.log('── server ──');
const routes = read('server/routes.ts');
check('modules total from catalog constant', routes.includes('saved.length + ACADEMY_COURSES'));
check('cert verify DB before legacy file',
  routes.indexOf('getWorkforceCertificateByCertId(req.params.certId)') < routes.indexOf('data", "certificates.json"') &&
  routes.indexOf('getWorkforceCertificateByCertId(req.params.certId)') > 0);
check('impact API honest nulls', routes.includes('participants: null') && routes.includes('OUTCOMES_EMPTY_STATE'));
check('no invented testimonial quotes', !routes.includes("Things people have said after trying VEDD") && !routes.includes('Got my first referral commission'));
check('share origin xyz', read('shared/share-links.ts').includes("SHARE_ORIGIN = 'https://veddbuild.xyz'"));

console.log('── sw ──');
check('sw vedd-v371', read('client/public/sw.js').includes("const CACHE_VERSION = 'vedd-v371';"));

console.log(`\ncheck-course14-proof-surfaces: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
