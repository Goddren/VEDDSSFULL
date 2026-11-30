// sso-login.ts — "Sign in with your VEDD account" handoff for the Strategy Hub.
//
// The Strategy Hub (vedd-strategy-hub.lovable.app) is a separate app on a
// separate domain, so it cannot read veddbuild.com's session cookie. Instead
// the main app runs a minimal OAuth-style authorization-code flow with PKCE:
//
//   1. The hub sends the browser to GET /api/sso/authorize with a PKCE
//      challenge. If the user is signed in here, we mint a one-time code and
//      redirect back to the hub's callback with it. If not, the params are
//      stashed in the session and the user is sent to the normal login page;
//      after login the page bounces back here and the stash is redeemed.
//   2. The hub's callback page POSTs the code + its PKCE verifier to
//      /api/sso/exchange, which verifies and returns the user's identity.
//
// Security properties:
//   - Codes are 256-bit random, single-use, and live 120 seconds.
//   - A code is consumed by the first exchange attempt that finds it, even if
//     the PKCE check then fails — verifiers cannot be brute-forced.
//   - The redirect URI is an exact-match allowlist (one client, one URI), so
//     the authorize endpoint can never become an open redirect.
//   - Exchange failures are uniform ({error:"invalid_grant"}) so a caller
//     cannot learn which check failed.
//   - Codes live in memory: a server restart simply means an in-flight login
//     (a 2-minute window) has to be retried by the user.
//
// Kill switch: SSO_HUB_LOGIN=off disables both endpoints (404).

import { createHash, randomBytes, timingSafeEqual } from "crypto";

export const SSO_CLIENT_ID = "strategy-hub";
export const SSO_REDIRECT_URI =
  "https://vedd-strategy-hub.lovable.app/auth/callback";
export const SSO_HUB_ORIGIN = "https://vedd-strategy-hub.lovable.app";
export const SSO_CODE_TTL_MS = 120_000;

const EXCHANGE_WINDOW_MS = 60_000;
const EXCHANGE_MAX_PER_WINDOW = 30;

export function ssoHubLoginEnabled(): boolean {
  return process.env.SSO_HUB_LOGIN !== "off";
}

/** Exact-match allowlist: the only client and redirect URI we will ever honor. */
export function isAllowedSsoRequest(
  clientId: string,
  redirectUri: string,
): boolean {
  return clientId === SSO_CLIENT_ID && redirectUri === SSO_REDIRECT_URI;
}

export function base64UrlSha256(input: string): string {
  return createHash("sha256").update(input).digest("base64url");
}

/** PKCE S256: base64url(sha256(verifier)) must equal the stored challenge. */
export function verifyPkceS256(verifier: string, challenge: string): boolean {
  if (!verifier || !challenge) return false;
  const computed = base64UrlSha256(verifier);
  if (computed.length !== challenge.length) return false;
  return timingSafeEqual(Buffer.from(computed), Buffer.from(challenge));
}

export interface SsoAuthorizeParams {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}

export function validateSsoParams(p: {
  clientId?: string;
  redirectUri?: string;
  state?: string;
  codeChallenge?: string;
  codeChallengeMethod?: string;
  responseType?: string;
}): SsoAuthorizeParams | null {
  if (!p.clientId || !p.redirectUri || !p.state || !p.codeChallenge) {
    return null;
  }
  if (p.codeChallengeMethod !== "S256") return null;
  if (p.responseType && p.responseType !== "code") return null;
  if (!isAllowedSsoRequest(p.clientId, p.redirectUri)) return null;
  return {
    clientId: p.clientId,
    redirectUri: p.redirectUri,
    state: p.state,
    codeChallenge: p.codeChallenge,
  };
}

interface SsoCodeRecord {
  userId: number;
  codeChallenge: string;
  expiresAt: number;
}

const codeStore = new Map<string, SsoCodeRecord>();

function sweepExpired(now: number) {
  if (codeStore.size < 64) return;
  codeStore.forEach((rec, code) => {
    if (rec.expiresAt <= now) codeStore.delete(code);
  });
}

export function createSsoCode(
  userId: number,
  codeChallenge: string,
  now: number = Date.now(),
): string {
  sweepExpired(now);
  const code = randomBytes(32).toString("base64url");
  codeStore.set(code, {
    userId,
    codeChallenge,
    expiresAt: now + SSO_CODE_TTL_MS,
  });
  return code;
}

/**
 * Consume a code. Returns the record only when the code exists and has not
 * expired. The code is deleted on ANY lookup that finds it — an exchange
 * attempt burns the code whether it ultimately succeeds or not.
 */
export function consumeSsoCode(
  code: string,
  now: number = Date.now(),
): SsoCodeRecord | null {
  const rec = codeStore.get(code);
  if (!rec) return null;
  codeStore.delete(code);
  if (rec.expiresAt <= now) return null;
  return rec;
}

// ── Exchange throttle (per IP, in-memory) ────────────────────────────────────

const exchangeHits = new Map<string, { count: number; windowStart: number }>();

export function ssoExchangeThrottled(
  ip: string,
  now: number = Date.now(),
): boolean {
  const rec = exchangeHits.get(ip);
  if (!rec || now - rec.windowStart >= EXCHANGE_WINDOW_MS) {
    exchangeHits.set(ip, { count: 1, windowStart: now });
    return false;
  }
  rec.count += 1;
  return rec.count > EXCHANGE_MAX_PER_WINDOW;
}
