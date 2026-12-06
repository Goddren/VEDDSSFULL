/**
 * check-agent-center-dash.ts — Agent Center Dashboard (Dec 5, 2026).
 * Spec: workspace/vedd-ambassador-sales-team/AGENT-CENTER-DASHBOARD-SPEC.md.
 *
 * A. Access matrix (core): admin ✓, Gold ✓, Platinum ✓, Bronze ✗,
 *    Silver ✗, no tier ✗ — decided by decideAgentCenterAccess against
 *    the ONE named constant AGENT_CENTER_TIERS.
 * B. Ingest token: valid ✓, wrong ✗, missing ✗, and DISABLED when the
 *    env token is unset (nothing accepted, not even an empty header).
 * C. Snapshot validation: the fixture validates; bad dates and negative
 *    numbers are rejected; a missing metric normalizes to null/null
 *    ("no data logged") — numbers are never filled in.
 * D. Verbatim rendering: the server view of the fixture carries the
 *    fixture's own numbers; attainment is computed once, server-side
 *    (8/10 → 80%), and is null when value or goal is missing.
 * E. Empty-state pick: latest-only rows → that day, labeled not-today;
 *    today's row → isToday; a ?date= with no snapshot → report null +
 *    requestedFound false (the page says so, never swaps days silently);
 *    no rows at all → report null.
 * F. History summaries: date + paid + ambassadors from the snapshot's
 *    own metrics, nulls preserved.
 * G. Endpoint pins (route file): ensure DDL for agent_center_reports,
 *    upsert ON CONFLICT (report_date), admin check sourced from
 *    users.isAdmin, tier sourced from the referrals record +
 *    resolveAmbassadorTier, AGENT_CENTER_INGEST_TOKEN + the token
 *    header, kill switch AGENT_CENTER_DASH, 401/403 gates, and NO
 *    writes to any other table.
 * H. Client pins: /agent-center route registered, nav link gated on the
 *    server access answer in BOTH navs, "no data logged" copy, the
 *    8 PM CT empty-state copy, ?date= history links, the live tile's
 *    separate label, and no client-side attainment math.
 * I. Service worker bumped to vedd-v319 for this branch.
 *
 * Run: npx tsx scripts/check-agent-center-dash.ts
 */
import { readFileSync } from 'fs';
import {
  AGENT_CENTER_TIERS,
  AgentCenterSnapshot,
  attainmentPct,
  chicagoToday,
  decideAgentCenterAccess,
  ingestTokenAccepted,
  isReportDate,
  pickDisplayReport,
  summarizeHistory,
  toReportView,
  validateSnapshotInput,
} from '../server/services/agent-center-core';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${detail}`); }
}

const FIXTURE = {
  reportDate: '2026-12-05',
  publishedAt: '2026-12-06T02:01:00.000Z',
  metrics: {
    prospects: { value: 8, goal: 10 },
    touches: { value: 0, goal: 20 },
    qualifiedConversations: { value: 0, goal: 5 },
    freeSignups: { value: 0, goal: 5 },
    paidSignups: { value: 0, goal: 1 },
    ambassadorsRecruited: { value: 0, goal: 2 },
  },
  quality: { responseRatePct: null, qaScore: null, qaGoal: 8, followUpsDue: 0, followUpsSent: 0, optOuts: 0 },
  funnel: { found: 8, engaged: 0, warm: 0, dm: 0, reply: 0, free: 0, paidAmbassador: 0 },
  agents: [
    { name: 'Finder', line: '8 prospects found from reel comments.' },
    { name: 'Outreach', line: '0 touches — no warm triggers today.' },
  ],
  sprint: { activePaying: 0, targetSubs: 170, paidToday: 0, rampTargetToday: 1, churnPct: null },
  lesson: { word: 'Position size', number: 5, principle: 'Power / Refinement', verse: 'Luke 14:28', quote: 'count the cost' },
  pulse: [{ headline: 'BTC crash — fear & greed at 9', note: 'hooked into Lesson 5' }],
  notes: 'Blocker: Page posts pack awaiting consent tap.',
};

function main() {
  console.log('A. Access matrix — admins + AGENT_CENTER_TIERS only');
  check('A1 tier constant is exactly Gold + Platinum', JSON.stringify(AGENT_CENTER_TIERS) === JSON.stringify(['Gold', 'Platinum']));
  check('A2 admin allowed', decideAgentCenterAccess({ isAdmin: true, tierName: null }) === true);
  check('A3 Gold allowed', decideAgentCenterAccess({ isAdmin: false, tierName: 'Gold' }) === true);
  check('A4 Platinum allowed', decideAgentCenterAccess({ isAdmin: false, tierName: 'Platinum' }) === true);
  check('A5 Bronze denied', decideAgentCenterAccess({ isAdmin: false, tierName: 'Bronze' }) === false);
  check('A6 Silver denied', decideAgentCenterAccess({ isAdmin: false, tierName: 'Silver' }) === false);
  check('A7 no tier denied', decideAgentCenterAccess({ isAdmin: false, tierName: null }) === false);
  check('A8 unknown tier denied', decideAgentCenterAccess({ isAdmin: false, tierName: 'Diamond' }) === false);

  console.log('B. Ingest token — constant-time, disabled when env unset');
  check('B1 valid token accepted', ingestTokenAccepted('s3cret-token', 's3cret-token') === true);
  check('B2 wrong token rejected', ingestTokenAccepted('s3cret-tokex', 's3cret-token') === false);
  check('B3 short token rejected', ingestTokenAccepted('s3cret', 's3cret-token') === false);
  check('B4 missing token rejected', ingestTokenAccepted(null, 's3cret-token') === false);
  check('B5 env unset disables token ingest', ingestTokenAccepted('s3cret-token', undefined) === false);
  check('B6 env unset + empty header still disabled', ingestTokenAccepted('', undefined) === false);
  check('B7 env empty disables token ingest', ingestTokenAccepted('x', '') === false);

  console.log('C. Snapshot validation — strict shape, missing = no data');
  const parsed = validateSnapshotInput(FIXTURE);
  check('C1 fixture validates', parsed.ok === true, parsed.ok ? '' : (parsed as any).error);
  const snap = (parsed as { ok: true; snapshot: AgentCenterSnapshot }).snapshot;
  check('C2 fixture date kept', snap.reportDate === '2026-12-05');
  check('C3 bad date rejected', validateSnapshotInput({ ...FIXTURE, reportDate: 'Dec 5' }).ok === false);
  check('C4 impossible date rejected', validateSnapshotInput({ ...FIXTURE, reportDate: '2026-02-30' }).ok === false);
  check('C5 negative metric rejected',
    validateSnapshotInput({ ...FIXTURE, metrics: { prospects: { value: -1, goal: 10 } } }).ok === false);
  const sparse = validateSnapshotInput({ reportDate: '2026-12-05' });
  check('C6 sparse body validates (a nothing-logged day is a real day)', sparse.ok === true);
  if (sparse.ok) {
    check('C7 missing metric → null value + null goal, never invented',
      sparse.snapshot.metrics.prospects.value === null && sparse.snapshot.metrics.prospects.goal === null);
    check('C8 missing quality → nulls', sparse.snapshot.quality.qaScore === null && sparse.snapshot.quality.responseRatePct === null);
    check('C9 missing lesson → null', sparse.snapshot.lesson === null);
  }
  check('C10 isReportDate guards format', isReportDate('2026-12-05') && !isReportDate('12/05/2026') && !isReportDate(20261205));

  console.log('D. Verbatim view — fixture numbers in, fixture numbers out');
  const view = toReportView(snap);
  check('D1 prospects render verbatim (8 of 10)', view.metrics.prospects.value === 8 && view.metrics.prospects.goal === 10);
  check('D2 attainment computed server-side (8/10 → 80%)', view.metrics.prospects.attainmentPct === 80);
  check('D3 zero is a real published number (0 touches, 0%)',
    view.metrics.touches.value === 0 && view.metrics.touches.attainmentPct === 0);
  check('D4 null value → null attainment', attainmentPct({ value: null, goal: 10 }) === null);
  check('D5 null goal → null attainment', attainmentPct({ value: 5, goal: null }) === null);
  check('D6 sprint progress (0 of 170 → 0%)', view.sprint.progressPct === 0);
  check('D7 funnel renders verbatim (found 8)', view.funnel.found === 8);
  check('D8 lesson renders verbatim (Lesson 5)', view.lesson?.number === 5 && view.lesson?.verse === 'Luke 14:28');

  console.log('E. Empty-state pick — honest labels, no silent day swaps');
  const today = '2026-12-05';
  const ySnap = { ...snap, reportDate: '2026-12-04' };
  const pickLatest = pickDisplayReport([ySnap], today, null);
  check('E1 only a prior day exists → shown, labeled not-today', pickLatest.report?.reportDate === '2026-12-04' && pickLatest.isToday === false);
  const pickToday = pickDisplayReport([snap, ySnap], today, null);
  check('E2 today exists → today shown as today', pickToday.report?.reportDate === today && pickToday.isToday === true);
  const pickMissing = pickDisplayReport([snap], today, '2026-12-01');
  check('E3 ?date= with no snapshot → null + requestedFound false', pickMissing.report === null && pickMissing.requestedFound === false);
  const pickNone = pickDisplayReport([], today, null);
  check('E4 no snapshots at all → null report', pickNone.report === null);
  const pickReq = pickDisplayReport([snap, ySnap], today, '2026-12-04');
  check('E5 ?date= hit → that day, labeled not-today', pickReq.report?.reportDate === '2026-12-04' && pickReq.isToday === false && pickReq.requestedFound === true);
  check('E6 chicagoToday formats a CT day', /^\d{4}-\d{2}-\d{2}$/.test(chicagoToday(new Date('2026-12-06T02:00:00Z'))));

  console.log('F. History summaries — the snapshot\'s own numbers');
  const hist = summarizeHistory([snap, ySnap]);
  check('F1 history carries date + paid + ambassadors',
    hist[0].date === '2026-12-05' && hist[0].paid === 0 && hist[0].ambassadors === 0);
  if (sparse.ok) {
    const h2 = summarizeHistory([sparse.snapshot]);
    check('F2 no-data day keeps nulls (not zeros)', h2[0].paid === null && h2[0].ambassadors === null);
  }

  console.log('G. Endpoint pins — route file');
  const route = readFileSync('server/routes/agent-center.ts', 'utf8');
  check('G1 ensure DDL creates agent_center_reports', route.includes('CREATE TABLE IF NOT EXISTS agent_center_reports'));
  check('G2 upsert by date', route.includes('ON CONFLICT (report_date) DO UPDATE'));
  check('G3 kill switch AGENT_CENTER_DASH', route.includes('agentCenterEnabled') && route.includes("env.AGENT_CENTER_DASH !== 'off'") === false && readFileSync('server/services/agent-center-core.ts', 'utf8').includes("AGENT_CENTER_DASH !== 'off'"));
  check('G4 admin check sourced from users.isAdmin (leads-pool check)', route.includes('users.isAdmin'));
  check('G5 tier from the real referral record', route.includes("status IN ('completed', 'credited')") && route.includes('resolveAmbassadorTier'));
  check('G6 ingest token env + header', route.includes('AGENT_CENTER_INGEST_TOKEN') && route.includes('x-agent-center-token'));
  check('G7 constant-time compare in core', readFileSync('server/services/agent-center-core.ts', 'utf8').includes('timingSafeEqual'));
  check('G8 401 + 403 gates present', route.includes("status(401)") && route.includes("status(403)"));
  check('G9 mounted at /api/agent-center', readFileSync('server/routes.ts', 'utf8').includes("app.use('/api/agent-center', agentCenterRouter)"));
  const writes = route.match(/(INSERT INTO|UPDATE|DELETE FROM)\s+([a-z_]+)/g) || [];
  check('G10 the only table written is agent_center_reports',
    writes.length > 0 && writes.every((w) => w.includes('agent_center_reports')), writes.join(','));

  console.log('H. Client pins — page + navs');
  const page = readFileSync('client/src/pages/agent-center.tsx', 'utf8');
  const hooks = readFileSync('client/src/components/agent-center-hooks.ts', 'utf8');
  const header = readFileSync('client/src/components/layout/header.tsx', 'utf8');
  const mobileNav = readFileSync('client/src/components/mobile-bottom-nav.tsx', 'utf8');
  const app = readFileSync('client/src/App.tsx', 'utf8');
  check('H1 route registered', app.includes('path="/agent-center"'));
  check('H2 header nav gated on the server access answer', header.includes('useAgentCenterAccess') && header.includes('href="/agent-center"'));
  check('H3 mobile nav gated on the server access answer', mobileNav.includes('useAgentCenterAccess') && mobileNav.includes("path: '/agent-center'"));
  check('H4 "no data logged" is the missing-metric copy', page.includes('no data logged'));
  check('H5 empty-state names the 8 PM CT publish time', page.includes("hasn't published yet") && page.includes('8 PM CT'));
  check('H6 history links carry ?date=', page.includes('/agent-center?date=${h.date}'));
  check('H7 live tile labeled separate from the report', page.includes('Live from the app') && page.includes('separate from the published report'));
  check('H8 no client-side attainment math (server computes %)', !page.includes('attainmentPct =') && !/value\s*\/\s*.*goal/.test(page));
  check('H9 page reads the one report endpoint', hooks.includes('/api/agent-center/report') && hooks.includes('/api/agent-center/access'));

  console.log('I. Service worker');
  const sw = readFileSync('client/public/sw.js', 'utf8');
  check('I1 sw bumped to vedd-v319', sw.includes("CACHE_VERSION = 'vedd-v319'"));

  console.log(`\n${pass} pass, ${fail} fail`);
  if (fail > 0) process.exit(1);
}

main();
