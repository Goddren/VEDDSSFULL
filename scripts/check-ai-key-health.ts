/**
 * AI KEY HEALTH — verification checks (2026-11-28).
 *
 * Run:  node --import tsx/esm scripts/check-ai-key-health.ts
 * (Run with DATABASE_URL unset: runtime_state writes fail silently and the
 * in-process caches are what these checks exercise, same as
 * check-ai-budget-degrade / check-ai-budget-reserve.)
 *
 * The bug under test (live diagnosis, 2026-11-28): a saved OpenRouter key
 * returning 401 "Missing Authentication header" and a saved OpenAI key
 * returning 429 "no credits remaining" both showed "Valid / Key
 * configured" — the badge was presence-only, the OpenRouter save test hit
 * a PUBLIC models endpoint, and the failover chain retried dead keys
 * first on every call (1,327 failed calls in 7 days).
 *
 *   A. Kill switch + error classification (pure).
 *   B. Probe outcome derivation (fake fetch, provider-native endpoints).
 *   C. Health records: failure benches, fingerprint change resets.
 *   D. Cooldown expiry re-admits.
 *   E. Chain skip predicate composition (bench skips, order preserved).
 *   F. Platform fallback cap + global platform bench.
 *   G. Kill switch off → no bench, no cap, presence-only views.
 *   H. Exhaustion error is NOT budget-shaped (PR #122 stays exact).
 *   I. "Current AI Source" derivation — never ElevenLabs.
 *   J. Wiring pins (openai.ts breaker, routes probes, client badges).
 *   K. Scope pins (probes never touch engine budget; diff scope).
 *   L. Service worker pin.
 */
import { readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import * as kh from '../server/services/ai-key-health';
import { isBudgetRefusalError } from '../server/services/ai-budget-degrade';

let failures = 0;
let total = 0;
function check(name: string, cond: boolean, detail = ''): void {
  total++;
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!cond) failures++;
}
const src = (p: string) => readFileSync(p, 'utf8');

const KEY_A = 'sk-or-v1-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const KEY_B = 'sk-or-v1-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
const OA_KEY = 'sk-proj-cccccccccccccccccccccccccccccccc';
const PLAT_KEY = 'sk-or-v1-platformplatformplatformplat';

function fakeFetch(responder: (url: string) => { status: number; body?: any }) {
  const calls: string[] = [];
  const fn = async (url: string) => {
    calls.push(url);
    const r = responder(url);
    const text = typeof r.body === 'string' ? r.body : JSON.stringify(r.body ?? {});
    return {
      ok: r.status >= 200 && r.status < 300,
      status: r.status,
      text: async () => text,
      json: async () => (typeof r.body === 'object' ? r.body : {}),
    };
  };
  return { fn: fn as any, calls };
}

async function main(): Promise<void> {
  const openai = src('server/openai.ts');
  const routes = src('server/routes.ts');
  const client = src('client/src/pages/ai-api-keys.tsx');
  const khSrc = src('server/services/ai-key-health.ts');
  const sw = src('client/public/sw.js');

  // ── A. kill switch + classification ──────────────────────────────────
  {
    check('A1 kill switch: AI_KEY_HEALTH unset/other → enabled; =off → disabled',
      kh.aiKeyHealthEnabled({}) === true &&
      kh.aiKeyHealthEnabled({ AI_KEY_HEALTH: 'on' }) === true &&
      kh.aiKeyHealthEnabled({ AI_KEY_HEALTH: 'off' }) === false);
    check('A2 401 Missing Authentication → auth_failed',
      kh.classifyAiError(401, 'Missing Authentication header') === 'auth_failed');
    check('A3 403 with invalid-key wording → auth_failed',
      kh.classifyAiError(403, 'Invalid API key provided') === 'auth_failed');
    check('A4 402 → out_of_credits',
      kh.classifyAiError(402, 'Insufficient credits') === 'out_of_credits');
    check('A5 429 "no credits remaining" → out_of_credits (credit wording beats the 429 bucket)',
      kh.classifyAiError(429, 'You have no credits remaining') === 'out_of_credits');
    check('A6 429 insufficient_quota → out_of_credits',
      kh.classifyAiError(429, 'insufficient_quota: exceeded your current quota') === 'out_of_credits');
    check('A7 plain 429 rate limit → rate_limited',
      kh.classifyAiError(429, 'Rate limit exceeded, slow down') === 'rate_limited');
    check('A8 500 / network / parse failures classify to null (never bench)',
      kh.classifyAiError(500, 'Internal Server Error') === null &&
      kh.classifyAiError(null, 'fetch failed') === null &&
      kh.classifyAiError(200, '') === null);
    check('A9 cooldowns: auth 6h, credits 6h, rate 15min; env-tunable',
      kh.keyHealthCooldownMs('auth_failed', {}) === 6 * 3600_000 &&
      kh.keyHealthCooldownMs('out_of_credits', {}) === 6 * 3600_000 &&
      kh.keyHealthCooldownMs('rate_limited', {}) === 15 * 60_000 &&
      kh.keyHealthCooldownMs('auth_failed', { AI_KEY_HEALTH_AUTH_COOLDOWN_MS: '1000' }) === 1000);
    check('A10 platform cap default 50, env-tunable, 0 allowed',
      kh.platformFallbackDailyCap({}) === 50 &&
      kh.platformFallbackDailyCap({ PLATFORM_FALLBACK_DAILY_CAP: '7' }) === 7 &&
      kh.platformFallbackDailyCap({ PLATFORM_FALLBACK_DAILY_CAP: '0' }) === 0 &&
      kh.platformFallbackDailyCap({ PLATFORM_FALLBACK_DAILY_CAP: 'junk' }) === 50);
    check('A11 fingerprint: stable per key, differs across keys, never contains the key',
      kh.keyFingerprint(KEY_A) === kh.keyFingerprint(KEY_A) &&
      kh.keyFingerprint(KEY_A) !== kh.keyFingerprint(KEY_B) &&
      !kh.keyFingerprint(KEY_A).includes(KEY_A.slice(0, 8)) &&
      kh.keyLast4(KEY_A) === KEY_A.slice(-4));
    check('A12 redaction strips key material from stored error text',
      !kh.redactKeyMaterial(`401 bad key ${KEY_A} Bearer ${KEY_A}`).includes('sk-or-v1-aaaa'));
  }

  // ── B. probe outcome derivation ──────────────────────────────────────
  {
    const ok = fakeFetch(() => ({ status: 200, body: { data: { usage: 1, limit: 100 } } }));
    const o1 = await kh.probeProviderKey('openrouter', KEY_A, ok.fn);
    check('B1 OpenRouter probe 200 → working, via /auth/key (NOT the public /models list)',
      o1.status === 'working' && ok.calls[0].includes('/api/v1/auth/key') && !ok.calls[0].includes('/api/v1/models'));

    const or401 = fakeFetch(() => ({ status: 401, body: 'Missing Authentication header' }));
    check('B2 OpenRouter probe 401 → auth_failed',
      (await kh.probeProviderKey('openrouter', KEY_A, or401.fn)).status === 'auth_failed');

    const orCapped = fakeFetch(() => ({ status: 200, body: { data: { usage: 100, limit: 100 } } }));
    check('B3 OpenRouter probe 200 but usage ≥ limit → out_of_credits',
      (await kh.probeProviderKey('openrouter', KEY_A, orCapped.fn)).status === 'out_of_credits');

    const oa = fakeFetch(() => ({ status: 200, body: {} }));
    const o4 = await kh.probeProviderKey('openai', OA_KEY, oa.fn);
    check('B4 OpenAI probe → GET /v1/models, 200 → working',
      o4.status === 'working' && oa.calls[0].includes('api.openai.com/v1/models'));

    const oa429 = fakeFetch(() => ({ status: 429, body: 'insufficient_quota' }));
    check('B5 OpenAI probe 429 insufficient_quota → out_of_credits',
      (await kh.probeProviderKey('openai', OA_KEY, oa429.fn)).status === 'out_of_credits');

    const rate = fakeFetch(() => ({ status: 429, body: 'rate limit' }));
    check('B6 Mistral probe plain 429 → rate_limited',
      (await kh.probeProviderKey('mistral', 'mk-1234567890', rate.fn)).status === 'rate_limited');

    const anth = fakeFetch(() => ({ status: 401, body: 'authentication_error' }));
    const o7 = await kh.probeProviderKey('anthropic', 'sk-ant-1234567890', anth.fn);
    check('B7 Anthropic probe is a models-list GET (no paid messages call), 401 → auth_failed',
      o7.status === 'auth_failed' && anth.calls[0].includes('/v1/models') && !anth.calls[0].includes('/v1/messages'));

    const gBad = fakeFetch(() => ({ status: 400, body: 'API_KEY_INVALID' }));
    check('B8 Google probe 400 API_KEY_INVALID → auth_failed',
      (await kh.probeProviderKey('google', 'AIza-1234567890', gBad.fn)).status === 'auth_failed');

    const down = async () => { throw new Error('ECONNREFUSED'); };
    const o9 = await kh.probeProviderKey('openai', OA_KEY, down as any);
    check('B9 probe transport failure → unchecked (never benches on a probe blip)',
      o9.status === 'unchecked' && o9.httpStatus === null);
  }

  // ── C. health records: failure benches, fingerprint reset ────────────
  {
    kh._resetKeyHealthForTests();
    const U = 501;
    const err401: any = new Error('Missing Authentication header'); err401.status = 401;
    const noted = kh.noteKeyFailure(U, 'openrouter', KEY_A, err401);
    check('C1 live 401 notes auth_failed and benches the key',
      noted === 'auth_failed' && kh.isKeyBenched(U, 'openrouter', kh.keyFingerprint(KEY_A)) === true);
    const view = kh.keyHealthView(U, 'openrouter', KEY_A);
    check('C2 status view shows auth_failed + benched + plain message',
      !!view && view.status === 'auth_failed' && view.benched === true && /rejected/.test(view.message));
    check('C3 fingerprint change (re-saved key) resets health + lifts the bench',
      kh.isKeyBenched(U, 'openrouter', kh.keyFingerprint(KEY_B)) === false &&
      kh.keyHealthView(U, 'openrouter', KEY_B)?.status === 'unchecked');
    kh.noteKeySuccess(U, 'openrouter', KEY_A);
    check('C4 a live success on the same key clears its bench',
      kh.isKeyBenched(U, 'openrouter', kh.keyFingerprint(KEY_A)) === false &&
      kh.keyHealthView(U, 'openrouter', KEY_A)?.status === 'working');
    const err500: any = new Error('Internal Server Error'); err500.status = 500;
    check('C5 a 500 notes nothing (no bench, no status change)',
      kh.noteKeyFailure(U, 'openai', OA_KEY, err500) === null &&
      kh.keyHealthView(U, 'openai', OA_KEY)?.status === 'unchecked');
    const rec = kh.noteProbeResult(U, 'openai', OA_KEY, { status: 'out_of_credits', httpStatus: 429, message: 'no credits' });
    check('C6 probe verdict out_of_credits records + benches with the credits cooldown',
      rec.status === 'out_of_credits' && kh.isKeyBenched(U, 'openai', kh.keyFingerprint(OA_KEY)) === true &&
      typeof rec.benchedUntil === 'number' && rec.benchedUntil > Date.now());
    kh.noteProbeResult(U, 'openai', OA_KEY, { status: 'working', httpStatus: 200, message: null });
    check('C7 a working probe verdict lifts the bench',
      kh.isKeyBenched(U, 'openai', kh.keyFingerprint(OA_KEY)) === false);
  }

  // ── D. cooldown expiry re-admits ─────────────────────────────────────
  {
    kh._resetKeyHealthForTests();
    const U = 502;
    const fp = kh.keyFingerprint(KEY_A);
    const base = {
      status: 'auth_failed' as const, fingerprint: fp, last4: kh.keyLast4(KEY_A),
      lastCheckedAt: new Date(Date.now() - 7 * 3600_000).toISOString(), lastProbeAt: null,
      lastErrorStatus: 401, lastErrorMessage: 'Missing Authentication header', source: 'live' as const,
    };
    kh._seedKeyHealthForTests(U, 'openrouter', { ...base, benchedUntil: Date.now() - 1000 });
    check('D1 expired cooldown re-admits the key', kh.isKeyBenched(U, 'openrouter', fp) === false);
    kh._seedKeyHealthForTests(U, 'openrouter', { ...base, benchedUntil: Date.now() + 3600_000 });
    check('D2 live cooldown keeps the key benched', kh.isKeyBenched(U, 'openrouter', fp) === true);
    check('D3 a success on provider B does not clear provider A\'s bench',
      (() => { kh.noteKeySuccess(U, 'openai', OA_KEY); return kh.isKeyBenched(U, 'openrouter', fp) === true; })());
  }

  // ── E. chain skip predicate composition ──────────────────────────────
  {
    kh._resetKeyHealthForTests();
    const U = 503;
    const err401: any = new Error('Missing Authentication header'); err401.status = 401;
    kh.noteKeyFailure(U, 'openrouter', KEY_A, err401); // bench the user's openrouter key
    // Simulate the makeFailoverClient skip decision with the real predicates:
    // chain = [openrouter(user, benched), openai(user, ok), openai(platform, ok)]
    const chain = [
      { provider: 'openrouter', usedPlatformKey: false, fp: kh.keyFingerprint(KEY_A) },
      { provider: 'openai', usedPlatformKey: false, fp: kh.keyFingerprint(OA_KEY) },
      { provider: 'openai', usedPlatformKey: true, fp: kh.keyFingerprint(PLAT_KEY) },
    ];
    const runnable = chain.filter(c => c.usedPlatformKey
      ? !kh.isPlatformKeyBenched(c.provider, c.fp)
      : !kh.isKeyBenched(U, c.provider, c.fp));
    check('E1 benched head of chain is skipped; surviving order preserved',
      runnable.length === 2 && runnable[0].provider === 'openai' && runnable[0].usedPlatformKey === false && runnable[1].usedPlatformKey === true);
    check('E2 openai.ts wiring pins: skip-before-call, platform bench + cap, exhaustion throw',
      openai.includes('isKeyBenched(userId, healthProviderFor(c), cFp)') &&
      openai.includes('isPlatformKeyBenched(healthProviderFor(c), cFp)') &&
      openai.includes('tryConsumePlatformFallback(userId)') &&
      openai.includes('keyHealthExhaustedError()') &&
      openai.includes('noteKeyFailure(userId, healthProviderFor(c), raw, e)') &&
      openai.includes('notePlatformKeyFailure(healthProviderFor(c), raw, e)'));
    check('E3 budget gate still runs before the chain (untouched ordering)',
      openai.indexOf('engineAiBudgetGate(userId!') > -1 &&
      openai.indexOf('engineAiBudgetGate(userId!') < openai.indexOf('isKeyBenched(userId, healthProviderFor(c), cFp)'));
  }

  // ── F. platform cap + global platform bench ──────────────────────────
  {
    kh._resetKeyHealthForTests();
    const U = 504;
    kh._seedPlatformUsageForTests(U, { day: new Date().toISOString().slice(0, 10), count: kh.platformFallbackDailyCap({}) });
    check('F1 at the daily cap, platform fallback is refused',
      kh.tryConsumePlatformFallback(U) === false && kh.platformFallbackUsedToday(U) === kh.platformFallbackDailyCap({}));
    const U2 = 505;
    kh._seedPlatformUsageForTests(U2, { day: new Date().toISOString().slice(0, 10), count: 0 });
    check('F2 below the cap, platform fallback is consumed and counted',
      kh.tryConsumePlatformFallback(U2) === true && kh.platformFallbackUsedToday(U2) === 1);
    kh._seedPlatformUsageForTests(U2, { day: '2000-01-01', count: 9999 });
    check('F3 a stale day resets the count',
      kh.platformFallbackUsedToday(U2) === 0 && kh.tryConsumePlatformFallback(U2) === true);
    const err402: any = new Error('Insufficient credits'); err402.status = 402;
    kh.notePlatformKeyFailure('openrouter', PLAT_KEY, err402);
    check('F4 a platform 402 benches the platform key GLOBALLY (any user context)',
      kh.isPlatformKeyBenched('openrouter', kh.keyFingerprint(PLAT_KEY)) === true);
    check('F5 the global bench is fingerprint-scoped: a different platform key is unaffected',
      kh.isPlatformKeyBenched('openrouter', kh.keyFingerprint(KEY_B)) === false);
    check('F6 cap skip is logged via logGuard as ai_call_failed with the cap note',
      openai.includes('platform fallback cap reached') && openai.includes("logGuard(userId, 'ai_call_failed'"));
  }

  // ── G. kill switch off ───────────────────────────────────────────────
  {
    kh._resetKeyHealthForTests();
    process.env.AI_KEY_HEALTH = 'off';
    try {
      const U = 506;
      const err401: any = new Error('Missing Authentication header'); err401.status = 401;
      const fp = kh.keyFingerprint(KEY_A);
      kh._seedKeyHealthForTests(U, 'openrouter', {
        status: 'auth_failed', fingerprint: fp, last4: 'aaaa',
        lastCheckedAt: null, lastProbeAt: null, lastErrorStatus: 401,
        lastErrorMessage: 'x', benchedUntil: Date.now() + 3600_000, source: 'live',
      });
      check('G1 kill switch off: seeded bench does not skip',
        kh.isKeyBenched(U, 'openrouter', fp) === false && kh.isPlatformKeyBenched('openrouter', fp) === false);
      check('G2 kill switch off: failures note nothing, platform cap never refuses',
        kh.noteKeyFailure(U, 'openrouter', KEY_A, err401) === null && kh.tryConsumePlatformFallback(U) === true);
      check('G3 kill switch off: health view is null (badges presence-only)',
        kh.keyHealthView(U, 'openrouter', KEY_A) === null);
    } finally {
      delete process.env.AI_KEY_HEALTH;
    }
  }

  // ── H. exhaustion error shape ────────────────────────────────────────
  {
    const err: any = kh.keyHealthExhaustedError();
    check('H1 exhaustion error: 503 + key-health marker',
      err.status === 503 && err.aiKeyHealthExhausted === true);
    check('H2 exhaustion error is NOT a budget refusal (PR #122 detector says no)',
      isBudgetRefusalError(err) === false && err.budgetBlocked === undefined && err.aiErrorStatus === undefined);
    check('H3 the real budget error still reads as a budget refusal (detector intact)',
      (() => { const b: any = new Error('x'); b.budgetBlocked = true; return isBudgetRefusalError(b) === true; })());
  }

  // ── I. active-source derivation ──────────────────────────────────────
  {
    check('I1 ElevenLabs alone can never be the AI source',
      kh.pickActiveSourceProvider([{ provider: 'elevenlabs', isActive: true, hasKey: true, isValid: true }]) === null);
    check('I2 ElevenLabs valid + OpenRouter broken → null (not ElevenLabs)',
      kh.pickActiveSourceProvider([
        { provider: 'elevenlabs', isActive: true, hasKey: true, isValid: true },
        { provider: 'openrouter', isActive: true, hasKey: true, isValid: true, healthStatus: 'auth_failed' },
      ]) === null);
    check('I3 highest-priority WORKING chat provider wins',
      kh.pickActiveSourceProvider([
        { provider: 'elevenlabs', isActive: true, hasKey: true, isValid: true },
        { provider: 'google', isActive: true, hasKey: true, isValid: true, healthStatus: 'working' },
        { provider: 'openrouter', isActive: true, hasKey: true, isValid: true, healthStatus: 'working' },
      ]) === 'openrouter');
    check('I4 broken head falls through to the next working provider',
      kh.pickActiveSourceProvider([
        { provider: 'openrouter', isActive: true, hasKey: true, isValid: true, healthStatus: 'out_of_credits' },
        { provider: 'openai', isActive: true, hasKey: true, isValid: true, healthStatus: 'working' },
      ]) === 'openai');
    check('I5 invalid / inactive keys are skipped',
      kh.pickActiveSourceProvider([
        { provider: 'openrouter', isActive: true, hasKey: true, isValid: false },
        { provider: 'openai', isActive: false, hasKey: true, isValid: true },
        { provider: 'mistral', isActive: true, hasKey: true, isValid: true },
      ]) === 'mistral');
    check('I6 routes wiring: active-source uses the derivation + honest none state',
      routes.includes('pickActiveSourceProvider') && routes.includes("source: 'none'"));
    check('I7 CHAT_PROVIDER_PRIORITY contains no elevenlabs',
      !(kh.CHAT_PROVIDER_PRIORITY as readonly string[]).includes('elevenlabs'));
  }

  // ── J. routes + client wiring pins ───────────────────────────────────
  {
    check('J1 save-time probe wired for the saved key (all providers via the one probe)',
      routes.includes('probeProviderKey(provider, trimmedKey)') && routes.includes('noteProbeResult(req.user!.id, provider, trimmedKey, outcome)'));
    check('J2 manual validate runs the same probe and records it',
      routes.includes('probeProviderKey(provider, decryptedKey)') && routes.includes('noteProbeResult(req.user!.id, provider, decryptedKey, outcome)'));
    check('J3 keys status read lazily probes due keys and attaches health',
      routes.includes('maybeProbeUserKeys(req.user!.id') && routes.includes('health: aiKeyHealthEnabled() ? keyHealthView(req.user!.id, k.provider, k.apiKey) : null'));
    check('J4 probe module uses OpenRouter /auth/key and never the public /models endpoint for it',
      khSrc.includes('/api/v1/auth/key') && !khSrc.includes('openrouter.ai/api/v1/models'));
    check('J5 client badges: Working / Auth failed / Out of credits / Rate limited',
      client.includes('Working') && client.includes('Auth failed') && client.includes('Out of credits') && client.includes('Rate limited'));
    check('J6 client banner in plain voice + honest none-working source card',
      client.includes('key stopped working — the AI is skipping it. Re-save a working key to bring it back.') &&
      client.includes('None of your keys working'));
    check('J7 legacy badge path preserved for health-off (Valid / Invalid / Not Validated still rendered)',
      client.includes('Not Validated') && client.includes("key.health.status !== 'unchecked'"));
  }

  // ── K. scope pins ────────────────────────────────────────────────────
  {
    check('K1 probes never touch the engine budget (no budget imports/calls in the health module)',
      !khSrc.includes('ai-engine-budget') && !khSrc.includes('meterEngineAiConfirmation') && !khSrc.includes('engineAiBudgetGate') && !khSrc.includes('ai-budget-guard'));
    check('K2 health state persists via runtime_state (not the in-memory aiHealth telemetry)',
      khSrc.includes("from './runtime-state'") && khSrc.includes("const SCOPE = 'ai_key_health'"));
    let diffFiles: string[] = [];
    try {
      diffFiles = execSync('git diff --name-only aa157f01', { encoding: 'utf8' }).split('\n').filter(Boolean);
    } catch { /* git unavailable — scope check below reports what it found */ }
    const forbidden = ['server/services/live-trading-engine.ts', 'server/services/ai-engine-budget.ts', 'server/services/ai-budget-degrade.ts', 'server/cryptocom.ts', 'server/services/tradelocker-fanout.ts'];
    check('K3 diff scope: no trading-engine / budget / degrade / key-storage files touched',
      diffFiles.length > 0 && forbidden.every(f => !diffFiles.includes(f)),
      diffFiles.length ? `${diffFiles.length} files in diff` : 'git diff empty/unavailable');
    check('K4 expected files ARE in the diff (service, chain, routes, client, sw)',
      ['server/services/ai-key-health.ts', 'server/openai.ts', 'server/routes.ts', 'client/src/pages/ai-api-keys.tsx', 'client/public/sw.js'].every(f => diffFiles.includes(f)));
  }

  // ── L. service worker ────────────────────────────────────────────────
  check('L1 sw bumped to vedd-v308', sw.includes("CACHE_VERSION = 'vedd-v308'"));

  console.log(`\n${total - failures}/${total} checks passed${failures ? ` — ${failures} FAILED` : ''}`);
  process.exit(failures ? 1 : 0);
}

main().catch(e => { console.error('check crashed:', e); process.exit(1); });
