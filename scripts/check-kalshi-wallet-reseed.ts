/** Kalshi shadow wallet reseed + sizing stamp (Dec 18 audit) — dead
 *  $0 practice wallet silently killed every passing setup.
 *  Run: node --import tsx/esm scripts/check-kalshi-wallet-reseed.ts */
import { readFileSync } from 'node:fs';
import {
  maybeReseedShadowWallet, shadowWalletReseedTargetUsd, shadowWalletCloseDeltaUsd,
  shadowWalletReseedEnabled, SA_RESEED_FLOOR_USD, type PerpShadowWallet,
} from '../server/services/kalshi-perp-small-account';
let failures = 0, total = 0;
const check = (n: string, c: boolean) => { total++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}`); if (!c) failures++; };
const src = (p: string) => readFileSync(p, 'utf8');
const dead: PerpShadowWallet = { equityUsd: 0, seededFromUsd: 44, seedSource: 'margin_balance', updatedAt: '2026-12-15T00:00:00Z', reseedCount: 0 };
const alive: PerpShadowWallet = { ...dead, equityUsd: 44 };

// A — reseed decision
const r1 = maybeReseedShadowWallet(dead, null, '2026-12-18T13:34:00Z');
check('A1 dead $0 wallet reseeds', r1.reseeded && r1.wallet.equityUsd === 44);
check('A2 reseed stamped count/from/to/at', r1.wallet.reseedCount === 1 && r1.wallet.lastReseedFromUsd === 0 && r1.wallet.lastReseedToUsd === 44 && r1.wallet.lastReseedAt === '2026-12-18T13:34:00Z');
check('A3 alive wallet untouched', !maybeReseedShadowWallet(alive).reseeded && maybeReseedShadowWallet(alive).wallet.equityUsd === 44);
check('A4 floor edge: at floor no reseed, below reseeds',
  !maybeReseedShadowWallet({ ...dead, equityUsd: SA_RESEED_FLOOR_USD() }).reseeded &&
  maybeReseedShadowWallet({ ...dead, equityUsd: SA_RESEED_FLOOR_USD() - 0.01 }).reseeded);
check('A5 target uses larger real equity', shadowWalletReseedTargetUsd(dead, 120) === 120);
check('A6 target never below seed default/floor', shadowWalletReseedTargetUsd({ ...dead, seededFromUsd: 0 }, null) >= 25);
process.env.KALSHI_SHADOW_WALLET_RESEED = 'off';
check('A7 kill switch off = no reseed', !shadowWalletReseedEnabled() && !maybeReseedShadowWallet(dead).reseeded);
delete process.env.KALSHI_SHADOW_WALLET_RESEED;
check('A8 kill switch default on', shadowWalletReseedEnabled());

// B — fixed-notional close cap
// $44 wallet, survival risk 2% = $0.88, sl 1.5% → ladder notional $58.67.
// Legacy $250 close at -1.5% must compound -$0.88, not -$3.75.
const capped = shadowWalletCloseDeltaUsd({ notionalUsd: 250, netPct: -1.5, slPct: 1.5, walletEquityUsd: 44 });
check('B1 fixed-$250 close capped to ladder risk', Math.abs(capped - -0.88) < 0.01);
const ladder = shadowWalletCloseDeltaUsd({ notionalUsd: 58.67, netPct: -1.5, slPct: 1.5, walletEquityUsd: 44 });
check('B2 ladder-sized close unchanged', Math.abs(ladder - -0.88) < 0.01);
const win = shadowWalletCloseDeltaUsd({ notionalUsd: 250, netPct: 3, slPct: 1.5, walletEquityUsd: 44 });
check('B3 fixed-$250 win also capped (no fake growth)', Math.abs(win - 1.76) < 0.01);
const wipe = shadowWalletCloseDeltaUsd({ notionalUsd: 250, netPct: -100, slPct: 0.8, walletEquityUsd: 44 });
check('B4 one close cannot take more than the wallet', wipe >= -44);
const standard = shadowWalletCloseDeltaUsd({ notionalUsd: 250, netPct: -1.5, slPct: 1.5, walletEquityUsd: 5000 });
check('B5 standard mode legacy compounding', Math.abs(standard - -3.75) < 0.01);
check('B6 junk inputs zero', shadowWalletCloseDeltaUsd({ notionalUsd: 0, netPct: -1, slPct: 1, walletEquityUsd: 44 }) === 0);

// C — wiring
const sa = src('server/services/kalshi-perp-small-account.ts');
const shadow = src('server/services/kalshi-stock-shadow.ts');
const brain = src('server/services/kalshi-perp-brain.ts');
check('C1 getOrSeed reseeds existing dead wallet', sa.includes('maybeReseedShadowWallet(existing, realEquityUsd)'));
check('C2 adjust compounds capped delta + reseeds after close', sa.includes('shadowWalletCloseDeltaUsd({ ...close') && sa.includes('maybeReseedShadowWallet(compounded)'));
check('C3 close passes geometry', shadow.includes('notionalUsd: Number(t.notional_usd), netPct: net, slPct: Number(t.sl_pct)'));
check('C4 sizing_kill stamped not silent', shadow.includes("reason: 'sizing_kill'") && shadow.includes('sizingKillStamped'));
check('C5 sizing_kill reason in brain union', brain.includes("'sizing_kill'"));
check('C6 no bare silent sizing continue left', !shadow.includes('if (sized.contracts < SA_MIN_INCREMENT()) continue;'));
check('C7 live lane untouched by reseed', !src('server/services/kalshi-perp-live.ts').includes('maybeReseedShadowWallet'));
check('C8 SW v397', src('client/public/sw.js').includes('vedd-v397'));
console.log(`\n${total - failures}/${total} passed`);
if (failures) process.exit(1);
