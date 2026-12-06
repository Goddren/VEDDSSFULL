/**
 * check-trader-feed.ts — Trader Feed (Dec 4, 2026): follow traders and
 * wallets, watch their trades, like/comment/share, mimic in shadow.
 * Spec: goals/veddbuild-app-and-content-studio-improvements/files/
 * TRADER-FEED-SPEC.md.
 *
 * A. Server pins: router merges all three real sources (sol-follower
 *    report, copy_trade_logs, kalshi_perp_shadow_trades + follows),
 *    likes/comments/shares tables ensured, item keys validated, the
 *    TRADER_FEED kill switch guards every mutation, and NO order path
 *    exists in the router (no order/execute/place calls).
 * B. Honesty pins: the router never fabricates a stat (no Math.random),
 *    shadow/practice labeling is present in item notes, and the page
 *    carries the practice disclaimer.
 * C. Client pins: page consumes /api/trader-feed/feed, mimic for wallets
 *    goes through the existing sol-follower endpoint, follow goes through
 *    the existing social follow endpoint, share uses the native share
 *    sheet, route + both navs registered, sw vedd-v311.
 * D. Diff scope vs 9f8acd20: no engine/brain/AI-pool service file is
 *    touched (server/services untouched; routes.ts only mounts).
 *
 * Run: npx tsx scripts/check-trader-feed.ts
 */
import { readFileSync } from 'fs';
import { execSync } from 'child_process';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${detail}`); }
}

function main() {
  const router = readFileSync('server/routes/trader-feed.ts', 'utf8');
  const routes = readFileSync('server/routes.ts', 'utf8');
  const page = readFileSync('client/src/pages/trader-feed.tsx', 'utf8');
  const app = readFileSync('client/src/App.tsx', 'utf8');
  const nav = readFileSync('client/src/components/mobile-bottom-nav.tsx', 'utf8');
  const header = readFileSync('client/src/components/layout/header.tsx', 'utf8');
  const sw = readFileSync('client/public/sw.js', 'utf8');

  console.log('A. Server pins');
  check('A1 feed endpoint exists', router.includes("router.get('/feed'"));
  check('A2 sol source wired', router.includes('getSolFollowerReport'));
  check('A3 copy source wired', router.includes('copy_trade_logs'));
  check('A4 perp source wired', router.includes('kalshi_perp_shadow_trades'));
  check('A5 perp source follows the follow graph', router.includes('FROM follows'));
  check('A6 likes table ensured', router.includes('trade_feed_likes'));
  check('A7 comments table ensured', router.includes('trade_feed_comments'));
  check('A8 shares table ensured', router.includes('trade_feed_shares'));
  check('A9 item keys validated', router.includes('ITEM_KEY_RE'));
  check('A10 kill switch guards mutations',
    (router.match(/process\.env\.TRADER_FEED === 'off'/g) || []).length >= 3);
  check('A11 like endpoint toggles', router.includes("router.post('/like'") && router.includes('DELETE FROM trade_feed_likes'));
  check('A12 comment endpoint validates length', router.includes("router.post('/comment'") && router.includes('body.length > 500'));
  check('A13 router mounted', routes.includes("app.use('/api/trader-feed', traderFeedRouter)"));
  check('A14 NO order path in the router', !/placeOrder|executeTrade|submitOrder|createOrder/i.test(router));

  console.log('B. Honesty pins');
  check('B1 no fabricated stats in the router', !router.includes('Math.random'));
  check('B2 no fabricated stats on the page', !page.includes('Math.random'));
  check('B3 shadow labeling on sol items', router.includes('Shadow follow — practice book'));
  check('B4 shadow labeling on perp items', router.includes('Shadow book — practice trades'));
  check('B5 page carries the practice disclaimer', page.includes('not a promise of live results'));

  console.log('C. Client pins');
  check('C1 page consumes the feed endpoint', page.includes('/api/trader-feed/feed'));
  check('C2 wallet mimic uses the existing follower endpoint', page.includes('/api/sol-follower/wallets'));
  check('C3 trader follow uses the existing social endpoint', page.includes('/api/social/follow'));
  check('C4 share uses the native share sheet', page.includes('navigator.share'));
  check('C5 share is recorded in VEDD', page.includes('/api/trader-feed/share'));
  check('C6 follow button hidden on own trades', page.includes('!item.mine'));
  check('C7 route registered', app.includes('path="/trader-feed"'));
  check('C8 mobile nav entry present', nav.includes("'/trader-feed'"));
  check('C9 desktop header entry present', header.includes('href="/trader-feed"'));
  check('C10 sw at vedd-v311 or later', (() => { const m = sw.match(/vedd-v(\d+)/); return !!m && Number(m[1]) >= 311; })());

  console.log('C2. V2 — records + perp auto-mimic');
  const mimic = readFileSync('server/services/perp-mimic.ts', 'utf8');
  const index = readFileSync('server/index.ts', 'utf8');
  check('V1 record endpoint exists', router.includes("router.get('/record/user/:id'"));
  check('V2 discover endpoint exists', router.includes("router.get('/discover'"));
  check('V3 records computed from the real shadow book', router.includes('kalshi_perp_shadow_trades') && router.includes('winRate'));
  check('V4 mimic-perp endpoint exists', router.includes("router.post('/mimic-perp'"));
  check('V5 self-mimic refused', router.includes('You cannot mimic yourself'));
  check('V6 mimic engine mirrors fresh opens only', mimic.includes('PERP_MIMIC_FRESH_WINDOW_MIN') && mimic.includes("interval '1 minute'"));
  check('V7 mirrors never count in stats', mimic.includes('exclude_from_stats') && mimic.includes("strategy <> 'mimic'"));
  check('V8 mirrors exit on source terms', mimic.includes("mimic: ") && mimic.includes("s.status = 'closed'"));
  check('V9 mimic loop has no order path', !/placeOrder|executeTrade|submitOrder|createOrder/i.test(mimic));
  check('V10 mimic kill switches present', mimic.includes("PERP_MIMIC === 'off'") && mimic.includes("TRADER_FEED === 'off'"));
  check('V11 mimic loop started at boot', index.includes('startPerpMimicLoop()'));
  check('V12 mimicking implies following', mimic.includes('INSERT INTO follows'));
  check('V13 page shows records before mimic', page.includes('RecordLine') && page.includes('records first'));
  check('V14 page wires mimic-perp', page.includes('/api/trader-feed/mimic-perp'));
  check('V15 page wires discover', page.includes('/api/trader-feed/discover'));

  console.log('D. Diff scope vs ea82983 (current main)');
  {
    let changed: string[] = [];
    try {
      changed = execSync('git diff --name-only ea82983 -- server/services shared', { encoding: 'utf8' }).split('\n').filter(Boolean);
    } catch { check('D0 git diff available', false, 'could not run git diff'); }
    check('D1 server/services: only the new perp-mimic.ts',
      changed.filter(f => f.startsWith('server/services')).every(f => f === 'server/services/perp-mimic.ts'), changed.join(','));
    check('D2 shared/ untouched', changed.filter(f => f.startsWith('shared/')).length === 0, changed.join(','));
  }

  console.log(`\ncheck-trader-feed: ${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
}

main();
