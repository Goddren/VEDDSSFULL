/**
 * check-vedded-path.ts — The VEDDED Path (Vault Home v2, Dec 4, 2026).
 * Spec: goals/veddbuild-app-and-content-studio-improvements/files/
 * VEDDED-PATH-SPEC.md.
 *
 * A. Path data: exactly five pillars (Word/Learn/Watch/Move/Prove);
 *    every pillar action is a real TOKEN_REWARDS key (no invented
 *    prices); trials unlock on ascending Path Days 3/7/14/21/30.
 * B. The discount: the free year is 12,000 tokens for 365 days — exactly
 *    half the straight rate (12 × EARNED_VEDD_PER_MONTH) — and the OG
 *    free_year perk points at that redemption.
 * C. Server pins: GET /api/vedd/path derives pillars from the same
 *    ambassador_action_rewards table the missions board reads (no second
 *    count), persists day rows in vedded_path_days, computes streaks.
 * D. Client pins: Vault Home renders the Path from the endpoint, shows
 *    streak + VEDDED days, trials render locked/unlocked; sw vedd-v312.
 * E. Diff scope vs 9f8acd20: no engine/brain/AI-pool service file is
 *    touched; shared changes are token-rewards.ts only.
 *
 * Run: npx tsx scripts/check-vedded-path.ts
 */
import { readFileSync } from 'fs';
import { execSync } from 'child_process';
import {
  TOKEN_REWARDS, PATH_PILLARS, PATH_TRIALS, VAULT_REDEMPTIONS, VAULT_PERKS,
  EARNED_VEDD_PER_MONTH,
} from '../shared/token-rewards';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${detail}`); }
}

function main() {
  console.log('A. Path data');
  check('A1 exactly five pillars', PATH_PILLARS.length === 5);
  check('A2 pillar ids are word/learn/watch/move/prove',
    ['word', 'learn', 'watch', 'move', 'prove'].every(id => PATH_PILLARS.some(p => p.id === id)));
  check('A3 every pillar action is a real TOKEN_REWARDS key',
    PATH_PILLARS.every(p => (p.actions as readonly string[]).every(a => a in TOKEN_REWARDS)));
  check('A4 trials land on Path Days 3/7/14/21/30',
    JSON.stringify(PATH_TRIALS.map(t => t.pathDay)) === JSON.stringify([3, 7, 14, 21, 30]));
  check('A5 every trial has a real destination', PATH_TRIALS.every(t => t.href.startsWith('/')));

  console.log('B. The discount');
  const year = VAULT_REDEMPTIONS.find(r => r.days === 365);
  check('B1 a 365-day redemption exists', !!year);
  check('B2 the year costs 12,000 tokens', !!year && year.tokens === 12000);
  check('B3 12,000 is exactly half the straight yearly rate',
    !!year && year.tokens * 2 === 12 * EARNED_VEDD_PER_MONTH);
  check('B4 the free_year perk points at the 12,000 redemption',
    VAULT_PERKS.some(p => p.id === 'free_year' && (p as any).redemptionTokens === 12000));
  check('B5 week/month prices unchanged',
    VAULT_REDEMPTIONS.some(r => r.tokens === 500 && r.days === 7) &&
    VAULT_REDEMPTIONS.some(r => r.tokens === 2000 && r.days === 30));

  console.log('C. Server pins');
  const route = readFileSync('server/routes/vedd-token.ts', 'utf8');
  check('C1 path endpoint exists', route.includes("router.get('/path'"));
  check('C2 pillars derived from ambassador_action_rewards', route.includes('FROM ambassador_action_rewards'));
  check('C3 pillar state comes from PATH_PILLARS (shared)', route.includes('PATH_PILLARS.map'));
  check('C4 day rows persist in vedded_path_days', route.includes('vedded_path_days'));
  check('C5 trials served from PATH_TRIALS', route.includes('PATH_TRIALS.map'));
  check('C6 streak computed server-side', route.includes('completeSet'));

  console.log('D. Client pins');
  const page = readFileSync('client/src/pages/vault-home.tsx', 'utf8');
  const sw = readFileSync('client/public/sw.js', 'utf8');
  check('D1 page consumes the path endpoint', page.includes('/api/vedd/path'));
  check('D2 Path section rendered', page.includes('The VEDDED Path'));
  check('D3 streak + VEDDED days shown', page.includes('day streak') && page.includes('VEDDED days'));
  check('D4 trials render locked and unlocked', page.includes('t.unlocked'));
  check('D5 sw at vedd-v312 or later', (() => { const m = sw.match(/vedd-v(\d+)/); return !!m && Number(m[1]) >= 312; })());

  console.log('E. Diff scope vs 9f8acd20');
  {
    let changed: string[] = [];
    try {
      changed = execSync('git diff --name-only 9f8acd20 -- server/services shared', { encoding: 'utf8' }).split('\n').filter(Boolean);
    } catch { check('E0 git diff available', false, 'could not run git diff'); }
    check('E1 server/services untouched', changed.filter(f => f.startsWith('server/services')).length === 0, changed.join(','));
    check('E2 shared changes are token-rewards.ts only',
      changed.filter(f => f.startsWith('shared/')).every(f => f === 'shared/token-rewards.ts'), changed.join(','));
  }

  console.log(`\ncheck-vedded-path: ${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
}

main();
