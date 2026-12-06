// check-kalshi-ed25519.ts — Kalshi now issues Ed25519 keys BY DEFAULT at
// creation (docs.kalshi.com/getting_started/api_keys, Dec 2026); VEDD's
// signer only knew RSA-PSS, so a fresh Kalshi key failed the save-time
// test with Node's "Unsupported crypto operation", surfaced to the user
// as "Kalshi rejected the key". The signer must match the key type:
// Ed25519 signs the pre-sign text directly; RSA keeps RSA-PSS/SHA-256.
// Run: npx tsx scripts/check-kalshi-ed25519.ts
import * as fs from 'fs';
import * as crypto from 'crypto';
import { signKalshiRequest } from '../server/services/kalshi-trading';

let pass = 0, fail = 0;
function check(name: string, ok: boolean, extra = '') {
  if (ok) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.log(`  ✗ ${name} ${extra}`); }
}

const trading = fs.readFileSync('server/services/kalshi-trading.ts', 'utf8');
const routes = fs.readFileSync('server/routes.ts', 'utf8');

console.log('A. Source — dual-scheme signer');
check('A1 signer inspects the parsed key type', trading.includes("keyObject.asymmetricKeyType === 'ed25519'"));
check('A2 Ed25519 branch signs directly (no pre-hash)', trading.includes('crypto.sign(null, Buffer.from(message'));
check('A3 RSA-PSS path preserved', trading.includes('RSA_PKCS1_PSS_PADDING') && trading.includes('RSA_PSS_SALTLEN_DIGEST'));
check('A4 PEM validation message no longer says "valid RSA PEM"', !trading.includes('not a valid RSA PEM'));
check('A5 route maps unsupported-operation to plain words', routes.includes("That key can't sign Kalshi requests"));

console.log('B. Behavior — signatures verify against the public keys');
const TS = 1764900000000;
const MSG = `${TS}GET/trade-api/v2/portfolio/balance`;

const ed = crypto.generateKeyPairSync('ed25519');
const edPem = ed.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
let edSig = '';
try { edSig = signKalshiRequest(edPem, TS, 'GET', '/portfolio/balance'); } catch { /* counted below */ }
check('B1 Ed25519 key signs without throwing', edSig.length > 0);
check('B2 Ed25519 signature verifies', edSig.length > 0 && crypto.verify(null, Buffer.from(MSG), ed.publicKey, Buffer.from(edSig, 'base64')));
check('B3 Ed25519 signature is 64 bytes', edSig.length > 0 && Buffer.from(edSig, 'base64').length === 64);

const rsa = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const rsaPem = rsa.privateKey.export({ type: 'pkcs1', format: 'pem' }).toString();
let rsaSig = '';
try { rsaSig = signKalshiRequest(rsaPem, TS, 'GET', '/portfolio/balance'); } catch { /* counted below */ }
check('B4 RSA key still signs', rsaSig.length > 0);
check('B5 RSA-PSS signature verifies', rsaSig.length > 0 && crypto.verify('sha256', Buffer.from(MSG), { key: rsa.publicKey, padding: crypto.constants.RSA_PKCS1_PSS_PADDING, saltLength: crypto.constants.RSA_PSS_SALTLEN_DIGEST }, Buffer.from(rsaSig, 'base64')));

console.log('C. The original failure mode is gone');
let edThrew = false;
try { signKalshiRequest(edPem, TS, 'GET', '/portfolio/balance'); } catch (e: any) { edThrew = /unsupported crypto operation/i.test(e.message); }
check('C1 no "Unsupported crypto operation" for Ed25519 keys', !edThrew);

console.log(`\ncheck-kalshi-ed25519: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
