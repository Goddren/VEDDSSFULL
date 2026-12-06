/**
 * check-vault-leads.ts — Vault Home v3 (Dec 4, 2026): leads & affiliates
 * land in Vault Home, the responsive web layout, unique transitions,
 * and the gamified surface. Spec: goals/veddbuild-app-and-content-
 * studio-improvements/files/VAULT-HOME-LEADS-TRANSITIONS-SPEC.md.
 *
 * A. Intake helpers (functional): contact validation + normalization,
 *    source whitelist, honeypot spam flag, dedupe key stability,
 *    referral-code cleanup.
 * B. Circle status (functional): derived from real account state —
 *    Stripe-active = Paid, trial unlocked = Trial, ≥1 Path day =
 *    On the Path, else Started free; chip labels are the spec's words.
 * C. Server pins: vedd_leads ensure DDL (all spec columns + dedupe
 *    unique index), POST /leads with kill switch + honeypot + rate
 *    limit + attribution by referral code + dedupe, the owner-only
 *    unassigned pool, GET /circle deriving from vedded_path_days +
 *    ambassador_action_rewards, the VEDD wallet balance on the
 *    vault-home payload, recentDays on /path.
 * D. Client pins: /join landing (ref preserved into /auth, 'page' lead
 *    capture, honeypot field), referred signups landing on Vault Home,
 *    Your Circle on the page, PageTransition + per-section reveals,
 *    token toast, streak strip, CSS kill-switch + reduced-motion
 *    handling, sw vedd-v314.
 * E. Diff scope vs 5de68763 (main, incl. PRs #138/#139/#140): no
 *    engine/brain/service file touched, shared/ untouched, token
 *    prices unchanged. (Base moved forward when the pop-pass branch
 *    stacked on the merged PRs; the one name-match exception is the
 *    new client-side brain-mark.tsx — an SVG icon component, not a
 *    brain service.)
 * F. /join interactive v2 (CAMS-CENTER-POP-SPEC.md §C): the "ARE YOU
 *    VEDDED?" 3-tap check, a reveal that maps answers to a starting
 *    pillar (never a score), the start-flow CTAs, the email capture in
 *    the reveal, the ref persisting through the flow, and the "Why
 *    starting matters" value blocks with their lesson chips.
 *
 * Run: npx tsx scripts/check-vault-leads.ts
 */
import { readFileSync } from 'fs';
import { execSync } from 'child_process';
import {
  normalizeContact, looksLikeContact, cleanReferralCode, leadDedupeKey,
  validateLeadInput, deriveCircleStatus, circleStatusLabel,
  LEAD_SOURCES, LEAD_STATUSES,
} from '../server/vault-leads';
import { TOKEN_REWARDS } from '../shared/token-rewards';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${detail}`); }
}

function main() {
  console.log('A. Intake helpers');
  check('A1 email normalizes to lowercase', normalizeContact('  Person@Example.COM ') === 'person@example.com');
  check('A2 phone normalizes to digits', normalizeContact('+1 (555) 123-4567') === '15551234567');
  check('A3 handle normalizes without spaces', normalizeContact('@Some Trader') === '@sometrader');
  check('A4 email looks like a contact', looksLikeContact('person@example.com'));
  check('A5 phone looks like a contact', looksLikeContact('15551234567'));
  check('A6 garbage is not a contact', !looksLikeContact('!!!') && !looksLikeContact(''));
  {
    const good = validateLeadInput({ contact: 'Lead@Example.com', source: 'finder', referralCode: ' ABC123 ' });
    check('A7 a good lead validates', good.ok === true);
    check('A8 attribution code is trimmed, contact normalized',
      good.ok === true && good.value.referralCode === 'ABC123' && good.value.contactNorm === 'lead@example.com');
    const dflt = validateLeadInput({ contact: 'a@b.co' });
    check('A9 source defaults to manual', dflt.ok === true && dflt.value.source === 'manual');
    const badSource = validateLeadInput({ contact: 'a@b.co', source: 'carrier-pigeon' });
    check('A10 an unknown source is refused', badSource.ok === false);
    const noContact = validateLeadInput({ source: 'page' });
    check('A11 a missing contact is refused', noContact.ok === false);
    const spam = validateLeadInput({ contact: 'a@b.co', website: 'http://spam.example' });
    check('A12 a filled honeypot is flagged spam', spam.ok === false && (spam as any).spam === true);
  }
  check('A13 dedupe key is contact + source',
    leadDedupeKey('a@b.co', 'page') === 'page:a@b.co' &&
    leadDedupeKey('a@b.co', 'page') !== leadDedupeKey('a@b.co', 'finder'));
  check('A14 sources are the spec four', JSON.stringify(LEAD_SOURCES) === JSON.stringify(['finder', 'outreach', 'page', 'manual']));
  check('A15 empty referral code cleans to null', cleanReferralCode('   ') === null && cleanReferralCode(42) === null);

  console.log('B. Circle status derivation');
  check('B1 pipeline order is the spec order',
    JSON.stringify(LEAD_STATUSES) === JSON.stringify(['new', 'invited', 'signed_up', 'on_path', 'trial', 'paid']));
  check('B2 a live Stripe sub is Paid',
    deriveCircleStatus({ stripeActive: true, pathDayCount: 9, trialTool: 'Content Studio' }) === 'paid');
  check('B3 an unlocked trial beats plain on-path',
    deriveCircleStatus({ stripeActive: false, pathDayCount: 3, trialTool: 'Content Studio' }) === 'trial');
  check('B4 one Path day is On the Path',
    deriveCircleStatus({ stripeActive: false, pathDayCount: 1, trialTool: null }) === 'on_path');
  check('B5 no Path days yet is Started free',
    deriveCircleStatus({ stripeActive: false, pathDayCount: 0, trialTool: null }) === 'signed_up');
  check('B6 chips use the spec words',
    circleStatusLabel('invited') === 'Invited' &&
    circleStatusLabel('signed_up') === 'Started free' &&
    circleStatusLabel('on_path', 4) === 'On the Path — Day 4' &&
    circleStatusLabel('trial', 3, 'Trader Feed') === 'Trial unlocked: Trader Feed' &&
    circleStatusLabel('paid') === 'Paid');

  console.log('C. Server pins');
  const route = readFileSync('server/routes/vedd-token.ts', 'utf8');
  check('C1 vedd_leads ensure DDL exists', route.includes('CREATE TABLE IF NOT EXISTS vedd_leads'));
  check('C2 the DDL carries every spec column',
    ['contact_norm', 'source', 'referral_code', 'referrer_user_id', 'status', 'path_day', 'linked_user_id', 'notes']
      .every(c => route.includes(c)));
  check('C3 dedupe unique index on contact + source', route.includes('vedd_leads_dedupe_idx') && route.includes('(contact_norm, source)'));
  check('C4 POST /leads exists', route.includes("router.post('/leads'"));
  check('C5 kill switch VAULT_HOME_LEADS=off honored', route.includes("process.env.VAULT_HOME_LEADS === 'off'"));
  check('C6 honeypot spam gets a quiet 202', route.includes('spam') && route.includes('status(202)'));
  check('C7 rate limit present', route.includes('leadRateLimited'));
  check('C8 attribution looks the code up on users', route.includes('eq(users.referralCode, lead.referralCode)'));
  check('C9 dedupe is checked before insert', route.includes('deduped: true') && route.indexOf('deduped: true') < route.indexOf('INSERT INTO vedd_leads'));
  check('C10 intake returns the lead id only', route.includes('res.status(201).json({ id:'));
  check('C11 unassigned pool exists', route.includes("router.get('/leads/unassigned', requireAdmin"));
  check('C12 GET /circle exists', route.includes("router.get('/circle'"));
  check('C13 circle derives Path days from vedded_path_days', route.includes('FROM vedded_path_days'));
  check('C14 circle weekly VEDD comes from real reward rows', route.includes('FROM ambassador_action_rewards') && route.includes('weeklyTokens'));
  check('C15 circle status uses the shared derivation', route.includes('deriveCircleStatus') && route.includes('circleStatusLabel'));
  check('C16 vault-home payload carries the wallet VEDD balance', route.includes('veddTokenBalance'));
  check('C17 vault-home payload carries the member referral code + both kill-switch flags',
    route.includes('referralCode: user?.referralCode') && route.includes('leadsEnabled') && route.includes('transitionsEnabled'));
  check('C18 /path serves recentDays for the streak strip', route.includes('recentDays'));
  check('C19 referral rewards stay the existing prices (no second economy)',
    TOKEN_REWARDS.referral_signup === 50 && TOKEN_REWARDS.referral_subscription === 200);

  console.log('D. Client pins');
  const page = readFileSync('client/src/pages/vault-home.tsx', 'utf8');
  const join = readFileSync('client/src/pages/join.tsx', 'utf8');
  const auth = readFileSync('client/src/pages/auth-page.tsx', 'utf8');
  const app = readFileSync('client/src/App.tsx', 'utf8');
  const css = readFileSync('client/src/index.css', 'utf8');
  const motion = readFileSync('client/src/components/vault-motion.tsx', 'utf8');
  const sw = readFileSync('client/public/sw.js', 'utf8');
  check('D1 /join route registered', app.includes('path="/join"'));
  check('D2 /join preserves the ref into /auth', join.includes('/auth?ref='));
  check('D3 /join email capture posts a page lead', join.includes('/api/vedd/leads') && join.includes('source: "page"'));
  check('D4 /join carries the honeypot field', join.includes('name="website"'));
  check('D5 /join opens on the education side (Path Day 1 copy)', join.includes('Day 1 of the') && join.includes('VEDDED Path'));
  check('D6 referred signups land on Vault Home', auth.includes('veddRefLanding') && auth.includes('to="/vault-home"'));
  check('D7 Your Circle renders from the endpoint', page.includes('Your Circle') && page.includes('/api/vedd/circle'));
  check('D8 circle shows counts, weekly VEDD and status chips',
    page.includes('counts.started') && page.includes('weeklyTokens') && page.includes('statusLabel'));
  check('D9 the invite link points at /join?ref=', page.includes('/join?ref='));
  check('D10 PageTransition wraps Vault Home and /join', page.includes('<PageTransition') && join.includes('<PageTransition'));
  check('D11 per-section reveals are distinct variants',
    ['fade-rise', 'slide', 'stagger', 'pop'].every(v => page.includes(`variant="${v}"`)));
  check('D12 rank ring draws itself', page.includes('rank-ring-progress') && page.includes('ringInView'));
  check('D13 token toast on mission complete', page.includes('token-toast') && page.includes('prevCompleted'));
  check('D14 streak strip renders recentDays', page.includes('recentDays') && page.includes('flame-flicker'));
  check('D15 counters animate through the shared hook', page.includes('AnimatedNumber') && motion.includes('useCountUp'));
  check('D16 desktop multi-column layout', page.includes('lg:grid-cols-[300px_minmax(0,1fr)_330px]'));
  check('D17 balance is labeled VEDD with the wallet line', page.includes('lifetime VEDD earned') && page.includes('VEDD in your wallet'));
  check('D18 CSS: page transition + reveal variants + stagger',
    css.includes('.page-transition') && css.includes('.vault-reveal-stagger') && css.includes('.rank-ring-progress'));
  check('D19 CSS: reduced motion honored', css.includes('prefers-reduced-motion: reduce'));
  check('D20 CSS: VAULT_TRANSITIONS=off flattens motion', css.includes('[data-transitions="off"]'));
  check('D21 page root carries the transitions flag', page.includes('data-transitions={transitions ? "on" : "off"}'));
  check('D22 sw at vedd-v314 or later', (() => { const m = sw.match(/vedd-v(\d+)/); return !!m && Number(m[1]) >= 314; })());

  console.log('E. Diff scope vs 5de68763');
  {
    let changed: string[] = [];
    try {
      changed = execSync('git diff --name-only 5de68763', { encoding: 'utf8' }).split('\n').filter(Boolean);
    } catch { check('E0 git diff available', false, 'could not run git diff'); }
    check('E1 no engine/brain/service file touched',
      changed.filter(f => (f.startsWith('server/services/') || f.includes('engine') || f.includes('brain')) && f !== 'client/src/components/brain-mark.tsx').length === 0,
      changed.join(','));
    check('E2 shared/ untouched (no second economy, no price changes)',
      changed.filter(f => f.startsWith('shared/')).length === 0, changed.join(','));
    check('E3 no AI-call files touched',
      changed.filter(f => f.includes('openai')).length === 0, changed.join(','));
  }

  console.log('F. /join interactive v2 — "Are you VEDDed?"');
  check('F1 the hook headline + 3-tap subline',
    join.includes('ARE YOU VEDDED?') && join.includes("Let's find out — 3 quick taps"));
  check('F2 all three questions render',
    ['Have you ever traded with real money?', "When a trade goes against you, what's the move?", "Who's watching your risk while you sleep?"]
      .every(q => join.includes(q)));
  check('F3 the reveal maps to a starting pillar, never a score',
    join.includes('resultFor') && join.includes('Your starting pillar') && join.includes("didn't score you") &&
    !/your score|you scored|% match/i.test(join));
  check('F4 primary CTA is the start flow', join.includes('Start free — Day 1') && join.includes('authHref'));
  check('F5 watch-first CTA present, honest about the login wall',
    join.includes('Watch the Cams first') && join.includes('needs you signed in first'));
  check('F6 email capture lives in the reveal, Day 1 label', join.includes('Send me my Day 1 start'));
  check('F7 the four value blocks', join.includes('Why starting matters') &&
    ['Free means free', 'Learn the words', 'A leash on every trade', 'Your people earn with you'].every(t => join.includes(t)));
  check('F8 lesson chips carry Mathematics + verse',
    ['Lesson 4 — Freedom · John 8:32', 'Lesson 1 — Knowledge · Hosea 4:6',
     'Lesson 5 — Power / Refinement · Luke 14:28', 'Lesson 0 — Cipher · Ecclesiastes 4:9'].every(c => join.includes(c)));
  check('F9 the 30% is stated with no income promise',
    join.includes('30% of their plan') && join.includes('nobody here will promise you a number'));

  console.log(`\ncheck-vault-leads: ${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
}

main();
