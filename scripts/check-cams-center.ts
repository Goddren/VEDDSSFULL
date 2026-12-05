/**
 * check-cams-center.ts — Cams Center: the paper + shadow monitoring wall
 * (Dec 4, 2026). Spec: goals/veddbuild-app-and-content-studio-improvements/
 * files/CAMS-CENTER-SPEC.md (+ the Vault Home hook / share-to-recruit
 * addition from Chris the same evening).
 *
 * A. Core math: lane status is DERIVED from real last-activity timestamps
 *    (never hard-coded); totals come from resolved rows only, averages
 *    skip NULLs; empty/unavailable panels are honest states.
 * B. Endpoint pins: GET /api/cams-center is auth-gated, honors the
 *    CAMS_CENTER=off kill switch, reads each lane's REAL table, isolates
 *    per-panel failures, and contains no invented stats (no Math.random).
 * C. Client pins: the wall polls the one endpoint, shows a last-updated
 *    stamp, labels status in words, carries the pre-approved share copy
 *    with the member's /join?ref=CODE link, and has NO trade controls.
 * D. Vault Home hook: the Cams card renders from the same payload, hides
 *    when the kill switch is off, and the Path's Watch pillar points at
 *    /cams-center.
 * E. Diff scope: no engine/brain/AI service file is modified; the only
 *    shared change is token-rewards.ts (the Watch pillar href).
 * F. Service worker bumped to vedd-v316 (v315 is the Cams Center's).
 * G. Pop pass (Dec 4, 2026, CAMS-CENTER-POP-SPEC.md): per-lane accents,
 *    power-on entrances, ping + sweep on scanning panels, count-up and
 *    tick-on-change numbers, an activity pulse built ONLY from payload
 *    timestamps, the working-brain mark whose tempo follows the brain
 *    panel's real status, the brain share button, off-tab pause,
 *    reduced-motion flattening, and the /join OG card injection.
 *
 * Run: npx tsx scripts/check-cams-center.ts
 */
import { readFileSync, existsSync } from 'fs';
import { execSync } from 'child_process';
import {
  deriveLaneStatus, laneStatusLabel, summarizeResolved, resultOf, emptyPanel, unavailablePanel,
  SCANNING_WINDOW_MS, IDLE_WINDOW_MS,
} from '../server/services/cams-center-core';
import { PATH_PILLARS } from '../shared/token-rewards';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${detail}`); }
}

function main() {
  const now = Date.now();
  const minsAgo = (m: number) => new Date(now - m * 60_000).toISOString();

  console.log('A. Core math — status derivation + honest totals');
  check('A1 no activity ever → off', deriveLaneStatus(null, now) === 'off');
  check('A2 fresh activity → scanning', deriveLaneStatus(minsAgo(5), now) === 'scanning');
  check('A3 scanning window edge is scanning', deriveLaneStatus(new Date(now - SCANNING_WINDOW_MS).toISOString(), now) === 'scanning');
  check('A4 same-day activity → idle', deriveLaneStatus(minsAgo(60 * 3), now) === 'idle');
  check('A5 idle window edge is idle', deriveLaneStatus(new Date(now - IDLE_WINDOW_MS).toISOString(), now) === 'idle');
  check('A6 two-day-old activity → off', deriveLaneStatus(minsAgo(60 * 48), now) === 'off');
  check('A7 garbage timestamp → off', deriveLaneStatus('not-a-date', now) === 'off');
  check('A8 every status has a words label', ['scanning', 'idle', 'off'].every((s) =>
    laneStatusLabel(s as any, minsAgo(1)).length > 3));
  check('A9 off-with-nothing says "No activity yet"', laneStatusLabel('off', null) === 'No activity yet');
  const t = summarizeResolved([
    { returnPct: 10, rMultiple: 2 }, { returnPct: -5, rMultiple: -1 },
    { returnPct: null, rMultiple: 0.5 }, { returnPct: 3, rMultiple: null },
  ], 2);
  check('A10 totals count resolved + open', t.resolved === 4 && t.open === 2);
  check('A11 wins counted by R first, then %', t.wins === 3, `wins=${t.wins}`);
  check('A12 win rate from real rows', t.winRatePct === 75);
  check('A13 avgR skips NULL R (not a zero)', t.avgR === 0.5, `avgR=${t.avgR}`);
  check('A14 avgPct skips NULL % (not a zero)', t.avgPct !== null && Math.abs(t.avgPct - 8 / 3) < 0.01, `avgPct=${t.avgPct}`);
  const t0 = summarizeResolved([], 0);
  check('A15 empty book → null rates, never fake zeros', t0.winRatePct === null && t0.avgR === null && t0.avgPct === null);
  check('A16 resultOf: flat on zero/missing', resultOf(0, null) === 'flat' && resultOf(null, null) === 'flat' && resultOf(-1, 2) === 'win');
  const ep = emptyPanel({ id: 'x', title: 'X', subtitle: 's', lastActivityAt: null, emptyNote: 'nothing yet' });
  check('A17 empty panel is honest + labelled', ep.empty === true && ep.status === 'off' && ep.statusLabel === 'No activity yet' && ep.totals.resolved === 0);
  const up = unavailablePanel({ id: 'x', title: 'X', subtitle: 's' });
  check('A18 unavailable panel says it could not be read', up.unavailable === true && up.statusLabel === 'Could not be read' && (up.emptyNote ?? '').includes('could not be read'));

  console.log('B. Endpoint pins');
  const route = readFileSync('server/routes/cams-center.ts', 'utf8');
  const core = readFileSync('server/services/cams-center-core.ts', 'utf8');
  check('B1 endpoint exists', route.includes("router.get('/'"));
  check('B2 auth-gated', route.includes('req.isAuthenticated()'));
  check('B3 kill switch CAMS_CENTER=off', route.includes("process.env.CAMS_CENTER === 'off'") && route.includes('enabled: false'));
  const tables = [
    'sol_follower_positions', 'sol_follower_wallets', 'kalshi_perp_shadow_trades',
    'kalshi_perp_shadow_context', 'kalshi_late_favorite_shadow_trades',
    'kalshi_weather_shadow_trades', 'kalshi_sports_shadow_trades',
    'crypto_shadow_trades', 'crypto_paper_trades', 'crypto_shadow_context',
    'cryptocom_engine_activity', 'crypto_engine_heartbeat',
    'brain_shadow_trades', 'shadow_lesson_blocks',
  ];
  check('B4 every lane reads its real table', tables.every((tb) => route.includes(tb)),
    tables.filter((tb) => !route.includes(tb)).join(','));
  check('B5 panel order is Chris\u2019s order', (() => {
    const order = ['solPanel', 'kalshiPanel', 'cryptoDefiPanel', 'cryptoPerpsPanel', 'fxPanel', 'brainPanel'];
    const idx = order.map((f) => route.indexOf(`${f}(userId)`));
    return idx.every((v, i) => v >= 0 && (i === 0 || v > idx[i - 1]));
  })());
  check('B6 per-panel failure isolation', route.includes('unavailablePanel') && (route.match(/catch/g) ?? []).length >= 6);
  check('B7 no invented stats anywhere', !/Math\.random/.test(route) && !/Math\.random/.test(core));
  check('B8 referral code read from the users table', route.includes('SELECT referral_code FROM users'));
  check('B9 no order path / no writes', !/INSERT INTO|UPDATE |DELETE FROM/.test(route) && !route.includes('executeSignal'));
  check('B10 status derived via the core helper', route.includes('deriveLaneStatus') && core.includes('SCANNING_WINDOW_MS'));
  const routesTs = readFileSync('server/routes.ts', 'utf8');
  check('B11 router mounted at /api/cams-center', routesTs.includes("app.use('/api/cams-center', camsCenterRouter)"));

  console.log('C. Client pins');
  const page = readFileSync('client/src/pages/cams-center.tsx', 'utf8');
  const card = readFileSync('client/src/components/cams-center-card.tsx', 'utf8');
  const share = readFileSync('client/src/components/cams-share-button.tsx', 'utf8');
  check('C1 page reads the one endpoint', page.includes('useCamsCenter') && card.includes('"/api/cams-center"'));
  check('C2 auto-refresh 45s, paused off-tab', card.includes('refetchInterval: 45_000') && card.includes('refetchIntervalInBackground: false'));
  check('C3 last-updated stamp shown', page.includes('Last updated') && page.includes('dataUpdatedAt'));
  check('C4 status always in words', page.includes('panel.statusLabel') && page.includes('STATUS_DOT'));
  check('C5 honest empty state rendered', page.includes('panel.emptyNote') && page.includes('panel.empty'));
  check('C6 read-only: no mutations on the page', !page.includes('apiRequest("POST"') && !page.includes('useMutation') && !card.includes('useMutation'));
  check('C7 share copy is the pre-approved line', share.includes('practice-trade live — real prices, pretend money, the brain learning in the open'));
  check('C8 share link is the member\u2019s /join?ref=CODE', share.includes('/join?ref=${referralCode}') && share.includes('`${origin}/join`'));
  check('C9 share sheet + copy fallback', share.includes('navigator.share') && share.includes('navigator.clipboard.writeText'));
  check('C10 share respects the kill switch via the payload', card.includes('if (!data || !data.enabled) return null'));
  check('C11 reduced motion honored on the pulse', page.includes('motion-safe:animate-pulse') && card.includes('motion-safe:animate-pulse'));

  console.log('D. Vault Home hook');
  const vault = readFileSync('client/src/pages/vault-home.tsx', 'utf8');
  check('D1 Vault Home renders the Cams card', vault.includes('CamsCenterCard'));
  check('D2 card carries Chris\u2019s plain-words line', card.includes('Watch every engine practice-trade, live — no real money, just the brain learning'));
  check('D3 card shows the live lanes-scanning count', card.includes('data.lanesScanning') && card.includes('lanes scanning now'));
  check('D4 card taps into /cams-center', card.includes('href="/cams-center"'));
  check('D5 card has the share action too', card.includes('CamsShareButton'));
  const watch = PATH_PILLARS.find((p) => p.id === 'watch');
  check('D6 the Watch pillar\u2019s home is the Cams Center', !!watch && watch.href === '/cams-center');
  check('D7 Watch pillar actions unchanged', !!watch && ['live_monitor_check', 'analysis_view', 'strategy_review'].every((a) => (watch.actions as readonly string[]).includes(a)));

  console.log('E. Diff scope');
  {
    let status = '';
    try { status = execSync('git status --porcelain', { encoding: 'utf8' }); } catch { check('E0 git status available', false); }
    const changed = status.split('\n').filter(Boolean).map((l) => l.slice(3).trim());
    const svcModified = changed.filter((f) => f.startsWith('server/services/') && !f.endsWith('cams-center-core.ts'));
    check('E1 no existing server/services file modified', svcModified.length === 0, svcModified.join(','));
    const sharedChanged = changed.filter((f) => f.startsWith('shared/') && f !== 'shared/token-rewards.ts');
    check('E2 shared changes are token-rewards.ts only', sharedChanged.length === 0, sharedChanged.join(','));
    const engineTouched = changed.filter((f) => /live-trading-engine|cryptocom-scanner|defi-executor|kalshi-perp-live|sol-engine/.test(f));
    check('E3 no engine file touched', engineTouched.length === 0, engineTouched.join(','));
  }

  console.log('F. Service worker');
  const sw = readFileSync('client/public/sw.js', 'utf8');
  check('F1 sw bumped to vedd-v316', sw.includes('vedd-v316'));

  console.log('G. Pop pass — color + motion on real data only');
  const css = readFileSync('client/src/index.css', 'utf8');
  const brain = readFileSync('client/src/components/brain-mark.tsx', 'utf8');
  const viteTs = readFileSync('server/vite.ts', 'utf8');
  check('G1 per-lane accents defined (amber/red/green/blue/purple)',
    page.includes('ACCENTS') && ['#f59e0b', '#f87171', '#34d399', '#38bdf8', '#a78bfa'].every((h) => page.includes(h)));
  check('G2 panels power on in sequence with a bloom',
    page.includes('cams-panel-enter') && page.includes('animationDelay') &&
    css.includes('@keyframes cams-power-on') && css.includes('@keyframes cams-bloom'));
  check('G3 scanning panels ping + sweep in their accent',
    page.includes('cams-ping') && page.includes('cams-sweep') &&
    css.includes('@keyframes cams-ping-ring') && css.includes('@keyframes cams-sweep-move'));
  check('G4 counters count up through the shared hook', page.includes('useCountUp') && page.includes('CNum'));
  check('G5 value ticks only when the value changed',
    page.includes('TickPct') && page.includes('prev.current !== value') && css.includes('@keyframes cams-tick-pop'));
  check('G6 resolved rows new since last refresh slide in', page.includes('useNewKeys') && page.includes('cams-row-in'));
  check('G7 activity pulse is built from payload timestamps only',
    page.includes('ActivityPulse') && page.includes('3_600_000') && page.includes('b.recent') && page.includes('p.feed'));
  check('G8 a quiet hour idles honestly — no fake beats',
    page.includes('No events in the last hour') && page.includes('cams-idle-sweep'));
  check('G9 working brain mark: nodes + tempo classes in CSS',
    brain.includes('brain-node') && brain.includes('brain-tempo-') &&
    css.includes('@keyframes brain-node-glow') && css.includes('.brain-tempo-fast .brain-node'));
  check('G10 brain tempo follows the brain panel\u2019s real status',
    page.includes('tempo={panel.status === "scanning" ? "fast" : "idle"}'));
  check('G11 the share button is the brain button',
    share.includes('BrainMark') && share.includes('Share the Brain') && share.includes('brain-breathe') &&
    css.includes('@keyframes brain-breathe-ring'));
  check('G12 animations pause when the tab hides',
    page.includes('data-paused') && page.includes('visibilitychange') && css.includes('.cams-root[data-paused="true"]'));
  check('G13 reduced motion flattens the whole pop pass',
    css.includes('.cams-panel-enter, .cams-panel-enter::after') && css.includes('.brain-node, .brain-link, .brain-breathe'));
  check('G14 /join OG card injected server-side (bots never run the SPA)',
    viteTs.includes('injectJoinSeoMeta') && viteTs.includes("Are you VEDDed? Let's find out.") && viteTs.includes('og-join.png'));
  check('G15 the OG image is a real public asset', existsSync('client/public/og-join.png'));

  console.log(`\ncheck-cams-center: ${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
}

main();
