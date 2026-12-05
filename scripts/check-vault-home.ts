/**
 * check-vault-home.ts — Vault Home (Dec 4, 2026): the YG → OG member
 * rewards dashboard. Spec: goals/veddbuild-app-and-content-studio-
 * improvements/files/VAULT-HOME-SPEC.md.
 *
 * A. Rank ladder: boundaries resolve correctly (0/99/100/500/1,000/
 *    2,000/3,500/8,000 and above the top), next-rank walks to null at OG,
 *    ranks are monotonic in lifetime earnings.
 * B. Redemption integrity: VAULT_REDEMPTIONS prices match the existing
 *    FREE_PATH_MILESTONES / EARNED_VEDD_PER_MONTH rate (500→7d week,
 *    2,000→30d month) — no second exchange rate is introduced.
 * C. Perks: every perk's minRank is a real rung; redeem perks point at a
 *    real VAULT_REDEMPTIONS entry.
 * D. Source pins: the read endpoint computes rank from the shared module;
 *    the redeem endpoint honors the VAULT_HOME kill switch, refuses a
 *    live Stripe subscription, checks spendable (lifetime − redeemed),
 *    records into subscription_token_payments, and extends
 *    subscriptionCurrentPeriodEnd; the page consumes the shared module
 *    (no local prices); route + nav registered; sw vedd-v309.
 * E. Diff scope vs f8b8cdb8: no engine/brain/AI-pool file is touched —
 *    Vault Home is a member page + two endpoints.
 *
 * Run: npx tsx scripts/check-vault-home.ts
 */
import { readFileSync } from 'fs';
import { execSync } from 'child_process';
import {
  VAULT_RANKS, VAULT_PERKS, VAULT_REDEMPTIONS, FREE_PATH_MILESTONES,
  EARNED_VEDD_PER_MONTH, resolveVaultRank, nextVaultRank,
} from '../shared/token-rewards';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${detail}`); }
}

function main() {
  console.log('A. Rank ladder');
  check('A1 0 tokens is Young Gun', resolveVaultRank(0).name === 'Young Gun');
  check('A2 99 still Young Gun', resolveVaultRank(99).rank === 0);
  check('A3 100 is Runner', resolveVaultRank(100).name === 'Runner');
  check('A4 500 is Hustler', resolveVaultRank(500).name === 'Hustler');
  check('A5 1,000 is Playmaker', resolveVaultRank(1000).name === 'Playmaker');
  check('A6 2,000 is Shot Caller', resolveVaultRank(2000).name === 'Shot Caller');
  check('A7 3,500 is Boss', resolveVaultRank(3500).name === 'Boss');
  check('A8 8,000 is OG', resolveVaultRank(8000).name === 'OG');
  check('A9 above the top stays OG', resolveVaultRank(999999).name === 'OG');
  check('A10 next after 0 is Runner', nextVaultRank(0)?.name === 'Runner');
  check('A11 next after 7,999 is OG', nextVaultRank(7999)?.name === 'OG');
  check('A12 next after OG is null', nextVaultRank(8000) === null);
  {
    let mono = true;
    for (let t = 0; t <= 9000; t += 37) {
      if (resolveVaultRank(t + 37).rank < resolveVaultRank(t).rank) mono = false;
    }
    check('A13 ranks never go down as lifetime grows', mono);
  }
  check('A14 ladder anchors are strictly increasing',
    VAULT_RANKS.every((r, i) => i === 0 || r.minLifetime > VAULT_RANKS[i - 1].minLifetime));

  console.log('B. Redemption integrity');
  const week = VAULT_REDEMPTIONS.find(r => r.tokens === 500);
  const month = VAULT_REDEMPTIONS.find(r => r.tokens === 2000);
  check('B1 500 tokens buys 7 days', !!week && week.days === 7);
  check('B2 2,000 tokens buys 30 days', !!month && month.days === 30);
  check('B3 month price equals EARNED_VEDD_PER_MONTH', !!month && month.tokens === EARNED_VEDD_PER_MONTH);
  check('B4 milestones still carry the same prices',
    FREE_PATH_MILESTONES.some(m => m.tokens === 500) && FREE_PATH_MILESTONES.some(m => m.tokens === 2000));

  console.log('C. Perks');
  check('C1 every perk minRank is a real rung',
    VAULT_PERKS.every(p => VAULT_RANKS.some(r => r.rank === p.minRank)));
  check('C2 redeem perks point at real redemptions',
    VAULT_PERKS.filter(p => p.kind === 'redeem').every(p =>
      VAULT_REDEMPTIONS.some(r => r.tokens === (p as any).redemptionTokens)));
  check('C3 paper + shadow watch is open from rank 0',
    VAULT_PERKS.some(p => p.id === 'paper_shadow' && p.minRank === 0));

  console.log('D. Source pins');
  const route = readFileSync('server/routes/vedd-token.ts', 'utf8');
  const page = readFileSync('client/src/pages/vault-home.tsx', 'utf8');
  const app = readFileSync('client/src/App.tsx', 'utf8');
  const nav = readFileSync('client/src/components/mobile-bottom-nav.tsx', 'utf8');
  const sw = readFileSync('client/public/sw.js', 'utf8');
  check('D1 read endpoint exists', route.includes("router.get('/vault-home'"));
  check('D2 redeem endpoint exists', route.includes("router.post('/redeem'"));
  check('D3 rank computed from the shared module', route.includes('resolveVaultRank(earnings.total)'));
  check('D4 kill switch VAULT_HOME=off honored', route.includes("process.env.VAULT_HOME === 'off'"));
  check('D5 live Stripe subscription refused', route.includes('stripeSubscriptionId') && route.includes("subscriptionStatus === 'active'"));
  check('D6 spendable = lifetime − redeemed', route.includes('earnings.total - redeemedTokens'));
  check('D7 redemption recorded in subscription_token_payments', route.includes('subscriptionTokenPayments'));
  check('D8 grant extends subscriptionCurrentPeriodEnd', route.includes('subscriptionCurrentPeriodEnd: periodEnd'));
  check('D9 page imports the shared module (no local prices)', page.includes('from "@shared/token-rewards"'));
  check('D10 page has no hardcoded token prices', !/tokens:\s*(500|2000),\s*days/.test(page));
  check('D11 route registered', app.includes('path="/vault-home"'));
  check('D12 nav entry present', nav.includes("'/vault-home'"));
  check('D13 sw at vedd-v309 or later', (() => { const m = sw.match(/vedd-v(\d+)/); return !!m && Number(m[1]) >= 309; })());

  console.log('E. Diff scope vs f8b8cdb8');
  {
    let changed: string[] = [];
    try {
      changed = execSync('git diff --name-only f8b8cdb8 -- server/services shared', { encoding: 'utf8' }).split('\n').filter(Boolean);
    } catch { check('E0 git diff available', false, 'could not run git diff'); }
    check('E1 server/services untouched', changed.filter(f => f.startsWith('server/services')).length === 0, changed.join(','));
    check('E2 shared changes are token-rewards.ts only',
      changed.filter(f => f.startsWith('shared/')).every(f => f === 'shared/token-rewards.ts'), changed.join(','));
  }

  console.log(`\ncheck-vault-home: ${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
}

main();
