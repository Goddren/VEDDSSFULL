// ── Academy / Course 14 proof — single source of truth ─────────────────────
// Every surface that states Academy or Course 14 proof (Academy page,
// Vault Home/Today, landing, about, ambassador sales script, Sales Brain,
// event kit, share/export, grant/impact surfaces) reads these facts.
// Update HERE when the catalog changes; scripts/check-course14-proof-surfaces.ts
// fails if a surface drifts back to stale counts, the dead .com domain in
// org/portfolio contexts, or invented testimonial/outcome proof.
//
// Facts (verified Dec 14, 2026): Course 14 "AI for Business Owners" is live —
// 90-minute flagship "Your First Employee Who Never Sleeps" + 3-session
// series (Money/Paperwork, Customers/Growth, Team/Systems); 4 narrated
// videos, 25 explainer cards, 7-question assessment at 80%, certificate.
// Lesson 5 (AI credit stewardship, Dec 14 2026) carries G-voice audio + cards, no video.
// Academy: 14 courses, 100 lessons with visuals/audio. Org is written
// VEDDBUILD (no .com in org contexts); portfolio/proof link is veddbuild.xyz.
// Testimonial slot is EMPTY — no invented testimonials or profit claims.

export const ORG_NAME = 'VEDDBUILD';
export const PORTFOLIO_ORIGIN = 'https://veddbuild.xyz';
export const PORTFOLIO_HOST = 'veddbuild.xyz';

export const ACADEMY_COURSES = 14;
export const ACADEMY_LESSONS = 100;

export const COURSE14 = {
  id: 14,
  title: 'AI for Business Owners',
  flagshipTitle: 'Your First Employee Who Never Sleeps',
  flagshipMinutes: 90,
  series: ['Money/Paperwork', 'Customers/Growth', 'Team/Systems'],
  lessons: 5,
  narratedVideos: 4,
  explainerCards: 25,
  assessmentQuestions: 7,
  passingScore: 80,
  certificate: true,
} as const;

/** Display name of the education arm (renamed from Workforce Academy, Dec 20, 2026).
 *  Route/API/DB names stay /workforce-academy + /api/workforce/* — display only. */
export const INITIATIVE_NAME = 'VEDD Initiative';

/** Honest nonprofit framing — sector is being built, entity NOT formed yet.
 *  Never claim 501(c)(3) status, accreditation, or grant eligibility we don't have. */
export const INITIATIVE_HONEST_LINE =
  'The VEDD Initiative is the nonprofit sector of VEDD, being built now — straight talk, the nonprofit is not formed yet. Courses and certificates today are real records of your work and carry into the Initiative as it formalizes; we do not claim accreditation or tax-exempt status we do not have yet.';

/** One-line Initiative proof, safe to quote on any surface. */
export const ACADEMY_PROOF_LINE =
  `The free VEDD Initiative — VEDD's nonprofit sector, being built now (nonprofit not formed yet) — is ${ACADEMY_COURSES} courses, ${ACADEMY_LESSONS} lessons with visuals and G-voice audio, practice, test-outs, and certificates.`;

/** One-line Course 14 proof, safe to quote on any surface. */
export const COURSE14_PROOF_LINE =
  `Course 14, "${COURSE14.title}," is live: the ${COURSE14.flagshipMinutes}-minute flagship "${COURSE14.flagshipTitle}" plus a 3-session series (${COURSE14.series.join(', ')}), with ${COURSE14.narratedVideos} narrated videos, ${COURSE14.explainerCards} explainer cards, a ${COURSE14.assessmentQuestions}-question assessment at ${COURSE14.passingScore}%, and a certificate.`;

/** Honest empty state for the testimonial slot — never invent proof. */
export const TESTIMONIAL_EMPTY_STATE =
  'No testimonials yet. This slot stays empty until a real learner or owner gives real words we can quote with permission — we do not invent proof.';

/** Honest empty state for outcome metrics not yet measured/reported. */
export const OUTCOMES_EMPTY_STATE =
  'Outcome numbers are not reported yet. They stay empty until they come from real enrollments, completions, and certificates — never estimated for a grant or a pitch.';
