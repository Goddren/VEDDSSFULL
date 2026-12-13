/**
 * Token wallet delivery fix (Dec 13, 2026) — verification.
 * Run: NODE_ENV=test node --import tsx/esm scripts/check-token-wallet-delivery.ts
 * Synthetic keys only. No payout, no DB writes, no network.
 * Root cause pinned: stored pool key is bracket-wrapped double-base58;
 * the old JSON-only loader threw on every payout.
 */
import { readFileSync } from 'fs';
import { Keypair } from '@solana/web3.js';
import { normalizePoolKeypair, decodeBase58 } from '../server/services/vedd-token-service';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => {
  if (cond) { pass++; } else { fail++; console.error(`FAIL: ${name}`); }
};

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function encodeBase58(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let out = '';
  while (n > 0n) { out = B58[Number(n % 58n)] + out; n /= 58n; }
  for (const b of bytes) { if (b === 0) out = '1' + out; else break; }
  return out;
}

const kp = Keypair.generate();
const pub = kp.publicKey.toBase58();
const secret = kp.secretKey; // 64 bytes
const seed = secret.slice(0, 32);
const b58Secret = encodeBase58(secret);

// ── Every known encoding resolves to the same keypair ─────────────────────
const cases: Array<[string, string]> = [
  ['json-array-64', JSON.stringify(Array.from(secret))],
  ['json-array-32 seed', JSON.stringify(Array.from(seed))],
  ['base58-64', b58Secret],
  ['base58-32 seed', encodeBase58(seed)],
  ['hex-64', Buffer.from(secret).toString('hex')],
  ['hex 0x seed', '0x' + Buffer.from(seed).toString('hex')],
  ['base64-64', Buffer.from(secret).toString('base64')],
  ['quoted base58', `"${b58Secret}"`],
  // THE live stored format: bracket-wrapped double-base58
  ['bracket+double-base58 (live format)', `[${encodeBase58(Buffer.from(b58Secret, 'utf8'))}]`],
  ['double-base58 no bracket', encodeBase58(Buffer.from(b58Secret, 'utf8'))],
  ['base64 of base58 text', Buffer.from(b58Secret, 'utf8').toString('base64')],
];
for (const [name, raw] of cases) {
  const r = normalizePoolKeypair(raw);
  ok(`${name} loads`, !!r);
  ok(`${name} same pubkey`, r?.keypair.publicKey.toBase58() === pub);
}
ok('live format label named', normalizePoolKeypair(cases[8][1])?.format.startsWith('bracket+') === true);

// ── Garbage never loads ────────────────────────────────────────────────────
for (const bad of ['', '   ', 'not-a-key!!!', '[1,2,3]', '[]', 'zzzz', null, undefined]) {
  ok(`rejects ${JSON.stringify(bad)}`, normalizePoolKeypair(bad as any) === null);
}
ok('decodeBase58 rejects 0OIl', decodeBase58('0OIl') === null);
ok('decodeBase58 roundtrip', Buffer.from(decodeBase58(b58Secret)!).equals(Buffer.from(secret)));

// ── Source pins: idempotency, honesty, worker, labels ─────────────────────
const svc = readFileSync(new URL('../server/services/vedd-token-service.ts', import.meta.url), 'utf8');
ok('atomic claim pending/failed only', svc.includes("inArray(veddTransferJobs.status, ['pending', 'failed'])"));
ok('recorded sig reconciles, never re-sends', svc.includes('NEVER re-send') && svc.includes('getSignatureStatus'));
ok('pool pubkey match enforced', svc.includes('does not match the rewards pool wallet on record'));
ok('SOL fee hold pending', svc.includes('needs SOL for network fees'));
ok('solvency syncs chain before hold', svc.includes('syncPoolBalance(poolWallet.id)'));
ok('decimals from mint', svc.includes('parsed?.info?.decimals'));
ok('payout worker + kill switch', svc.includes('processPendingTransfers') && svc.includes("TOKEN_PAYOUT_WORKER === 'off'"));
ok('key material never logged', !svc.split('\n').some(l => /console\.(log|error)/.test(l) && l.includes('POOL_WALLET_PRIVATE_KEY') && !l.includes('.length') && !l.includes('not configured')));
ok('format label logged only', svc.includes('format: ${normalized.format}'));

const routes = readFileSync(new URL('../server/routes/vedd-token.ts', import.meta.url), 'utf8');
ok('API delivered + pendingDelivery', routes.includes('deliveredVedd') && routes.includes('pendingDelivery'));

const vault = readFileSync(new URL('../client/src/pages/vault-home.tsx', import.meta.url), 'utf8');
ok('Vault earned label', vault.includes('lifetime VEDD earned'));
ok('Vault delivered label', vault.includes('VEDD delivered to your wallet'));
ok('Vault delivery pending label', vault.includes('earned, delivery pending'));
ok('footer no-cash-value exact', vault.includes('Tokens are earned, never bought, and have no cash value.'));

console.log(`check-token-wallet-delivery: ${pass}/${pass + fail}`);
if (fail) process.exit(1);
