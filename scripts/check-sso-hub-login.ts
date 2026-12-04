/**
 * check-sso-hub-login.ts — VEDD SSO handoff for the Strategy Hub.
 *
 * A. Allowlist: only client "strategy-hub" + the exact hub callback URI pass;
 *    suffix-domain tricks, trailing slashes and http downgrades all fail.
 * B. Param validation: complete PKCE S256 params pass; missing state, a
 *    "plain" challenge method, or a non-code response_type all fail.
 * C. PKCE: base64url(sha256(verifier)) round-trips; a wrong verifier fails.
 * D. Code lifecycle: a code consumes exactly once, carries the right user +
 *    challenge, and is worthless after its 120s TTL or when unknown.
 * E. Kill switch: SSO_HUB_LOGIN=off disables; unset / anything else enables.
 * F. Exchange throttle: an IP is cut off after 30 attempts in a minute.
 * G. Source pins: both endpoints registered in auth.ts behind the kill
 *    switch; authorize validates before it ever redirects and stashes for
 *    the post-login bounce; exchange consumes the code and returns exactly
 *    {id, username, email} — no password material anywhere; the login page
 *    bounces sso=1 users back to authorize; sw vedd-v308.
 *
 * Run: npx tsx scripts/check-sso-hub-login.ts  (no DATABASE_URL needed)
 */
import { readFileSync } from 'fs';
import path from 'path';

let pass = 0, fail = 0;
function check(name: string, cond: boolean, detail = '') {
  if (cond) { pass++; console.log(`  PASS ${name}`); }
  else { fail++; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`); }
}
const read = (p: string) => readFileSync(path.join(process.cwd(), p), 'utf8');

async function main() {
  delete process.env.SSO_HUB_LOGIN;

  const sso = await import('../server/services/sso-login');
  const {
    SSO_CLIENT_ID, SSO_REDIRECT_URI, SSO_CODE_TTL_MS,
    ssoHubLoginEnabled, isAllowedSsoRequest, validateSsoParams,
    base64UrlSha256, verifyPkceS256, createSsoCode, consumeSsoCode,
    ssoExchangeThrottled,
  } = sso;

  console.log('A. Allowlist');
  check('A1 exact client + redirect passes', isAllowedSsoRequest(SSO_CLIENT_ID, SSO_REDIRECT_URI));
  check('A2 wrong client fails', !isAllowedSsoRequest('other-app', SSO_REDIRECT_URI));
  check('A3 wrong redirect fails', !isAllowedSsoRequest(SSO_CLIENT_ID, 'https://veddbuild.com/auth/callback'));
  check('A4 suffix-domain trick fails', !isAllowedSsoRequest(SSO_CLIENT_ID, 'https://vedd-strategy-hub.lovable.app.evil.com/auth/callback'));
  check('A5 trailing slash fails', !isAllowedSsoRequest(SSO_CLIENT_ID, SSO_REDIRECT_URI + '/'));
  check('A6 http downgrade fails', !isAllowedSsoRequest(SSO_CLIENT_ID, SSO_REDIRECT_URI.replace('https://', 'http://')));

  console.log('B. Param validation');
  const challenge = base64UrlSha256('test-verifier-1234567890');
  const good = {
    clientId: SSO_CLIENT_ID, redirectUri: SSO_REDIRECT_URI, state: 'opaque-state-1',
    codeChallenge: challenge, codeChallengeMethod: 'S256', responseType: 'code',
  };
  check('B1 complete valid params pass', validateSsoParams(good)?.state === 'opaque-state-1');
  check('B2 missing state fails', validateSsoParams({ ...good, state: '' }) === null);
  check('B3 missing challenge fails', validateSsoParams({ ...good, codeChallenge: '' }) === null);
  check('B4 plain method fails', validateSsoParams({ ...good, codeChallengeMethod: 'plain' }) === null);
  check('B5 absent method fails', validateSsoParams({ ...good, codeChallengeMethod: undefined }) === null);
  check('B6 token response_type fails', validateSsoParams({ ...good, responseType: 'token' }) === null);
  check('B7 absent response_type passes', validateSsoParams({ ...good, responseType: undefined }) !== null);

  console.log('C. PKCE');
  check('C1 verifier matches its challenge', verifyPkceS256('test-verifier-1234567890', challenge));
  check('C2 wrong verifier fails', !verifyPkceS256('some-other-verifier', challenge));
  check('C3 empty verifier fails', !verifyPkceS256('', challenge));
  check('C4 empty challenge fails', !verifyPkceS256('test-verifier-1234567890', ''));

  console.log('D. Code lifecycle');
  const t0 = 1_700_000_000_000;
  const code = createSsoCode(42, challenge, t0);
  check('D1 code is a long opaque string', typeof code === 'string' && code.length >= 40);
  const rec = consumeSsoCode(code, t0 + 1_000);
  check('D2 first consume returns the record', rec?.userId === 42 && rec?.codeChallenge === challenge);
  check('D3 second consume returns null (single-use)', consumeSsoCode(code, t0 + 1_000) === null);
  const code2 = createSsoCode(7, challenge, t0);
  check('D4 expired code returns null', consumeSsoCode(code2, t0 + SSO_CODE_TTL_MS + 1) === null);
  check('D5 unknown code returns null', consumeSsoCode('not-a-real-code', t0) === null);
  const code3 = createSsoCode(9, challenge, t0);
  check('D6 code inside TTL still valid', consumeSsoCode(code3, t0 + SSO_CODE_TTL_MS - 1)?.userId === 9);

  console.log('E. Kill switch');
  delete process.env.SSO_HUB_LOGIN;
  check('E1 unset env enables', ssoHubLoginEnabled() === true);
  process.env.SSO_HUB_LOGIN = 'off';
  check('E2 off disables', ssoHubLoginEnabled() === false);
  process.env.SSO_HUB_LOGIN = 'on';
  check('E3 any other value enables', ssoHubLoginEnabled() === true);
  delete process.env.SSO_HUB_LOGIN;

  console.log('F. Exchange throttle');
  const ip = '203.0.113.99';
  let throttledEarly = false;
  for (let i = 0; i < 30; i++) { if (ssoExchangeThrottled(ip, t0)) throttledEarly = true; }
  check('F1 first 30 attempts allowed', !throttledEarly);
  check('F2 31st attempt throttled', ssoExchangeThrottled(ip, t0) === true);
  check('F3 other IP unaffected', ssoExchangeThrottled('198.51.100.7', t0) === false);
  check('F4 window resets after a minute', ssoExchangeThrottled(ip, t0 + 61_000) === false);

  console.log('G. Source pins');
  const authTs = read('server/auth.ts');
  const ssoTs = read('server/services/sso-login.ts');
  const authPage = read('client/src/pages/auth-page.tsx');
  const sw = read('client/public/sw.js');
  check('G1 authorize endpoint registered', authTs.includes('app.get("/api/sso/authorize"'));
  check('G2 exchange endpoint registered', authTs.includes('app.post("/api/sso/exchange"'));
  check('G3 authorize sits behind the kill switch', authTs.includes('ssoHubLoginEnabled()'));
  check('G4 authorize validates params', authTs.includes('validateSsoParams('));
  check('G5 unauthenticated authorize stashes + sends to login', authTs.includes('ssoAuthorize') && authTs.includes('/auth?sso=1'));
  check('G6 authorize requires authentication before minting', authTs.includes('req.isAuthenticated()') && authTs.includes('createSsoCode('));
  check('G7 exchange consumes the code', authTs.includes('consumeSsoCode(code)'));
  check('G8 exchange verifies PKCE', authTs.includes('verifyPkceS256(verifier, record.codeChallenge)'));
  check('G9 exchange returns exactly id/username/email', /user: \{ id: user\.id, username: user\.username, email: user\.email \}/.test(authTs));
  check('G10 exchange failure is uniform invalid_grant', authTs.includes('error: "invalid_grant"'));
  check('G11 no password material in the SSO service', !/password/i.test(ssoTs));
  check('G12 login page bounces sso=1 back to authorize', authPage.includes('get("sso") === "1"') && authPage.includes('window.location.replace("/api/sso/authorize")'));
  check('G13 sw bumped to vedd-v308', sw.includes('vedd-v308'));

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail > 0) process.exit(1);
}

main().catch((e) => { console.error(e); process.exit(1); });
