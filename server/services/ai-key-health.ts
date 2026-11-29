// ─────────────────────────────────────────────────────────────────────────────
// AI KEY HEALTH — circuit breaker + honest key status (2026-11-28).
//
// The live diagnosis that forced this build: Chris's saved OpenRouter key
// returned 401 "Missing Authentication header" and his saved OpenAI key
// returned 429 "no credits remaining" — 1,327 failed AI calls in 7 days —
// while the AI Provider Keys page showed both "Valid / Key configured".
// The badge was presence-only (a key row exists), the OpenRouter save-time
// test hit GET /api/v1/models (a PUBLIC endpoint that answers 200 for any
// key, dead or alive), and the failover chain in server/openai.ts retried
// the dead key first on every call, forever.
//
// THE FIX, in four parts:
//  1. HEALTH STATE — per (user, provider) record persisted in runtime_state
//     scope 'ai_key_health' (NOT the in-memory aiHealth telemetry in
//     openai.ts, which dies on restart). Every record is keyed to a
//     non-secret FINGERPRINT of the key it describes: re-saving a key
//     changes the fingerprint, which resets health to 'unchecked' and lifts
//     any bench — a new key is never punished for the old key's failures.
//  2. PROBES — provider-native FREE test calls (OpenRouter /auth/key,
//     OpenAI /models, models-list GETs for the rest). They run at key save
//     for every provider, lazily at most once per 24h per user+provider on
//     the keys status read path, and never touch the $2/day engine pool or
//     any engine budget metering — probes are provider-side free GETs made
//     outside the failover client entirely.
//  3. CIRCUIT BREAKER — a live call that fails 401 (auth), 402, or 429 with
//     credit/quota wording benches that (user, provider, fingerprint) for a
//     cooldown; the failover chain then SKIPS the client instead of burning
//     two doomed round-trips per call. Cooldowns: auth 6h, credits 6h,
//     rate-limit 15min (env-tunable). If EVERY provider is benched/absent
//     the chain throws an honest 503 exhaustion error — deliberately NOT
//     shaped like the typed budget refusal, so PR #122 degrade semantics
//     are untouched (auth exhaustion never masquerades as budget-blocked).
//  4. PLATFORM FALLBACK CAP — platform-key links in a user's chain are
//     capped per user per day (default 50, PLATFORM_FALLBACK_DAILY_CAP) so
//     a wave of dead user keys can't drain the platform credit. A platform
//     key that itself fails auth/credits is benched GLOBALLY (one record,
//     fingerprint-keyed) — one user's traffic must not keep hammering a
//     dead platform key for everyone.
//
// Master kill switch: AI_KEY_HEALTH=off restores pre-change behavior — no
// benching, no probes, no cap, badges presence-only. Consulted LIVE at each
// call site, like every other kill switch in this codebase.
// ─────────────────────────────────────────────────────────────────────────────

import { createHash } from 'node:crypto';
import { getRuntimeStateStrict, saveRuntimeState } from './runtime-state';

export type AiKeyHealthStatus = 'working' | 'auth_failed' | 'out_of_credits' | 'rate_limited' | 'unchecked';

/** Statuses that mean "this key is not serving calls right now". */
export type AiKeyBrokenStatus = 'auth_failed' | 'out_of_credits' | 'rate_limited';

export interface AiKeyHealthRecord {
  status: AiKeyHealthStatus;
  /** sha256 fingerprint (16 hex chars) of the key this record describes. */
  fingerprint: string;
  /** Last 4 chars of the key, for display only. */
  last4: string;
  /** ISO time of the last DEFINITIVE check (probe verdict or live call). */
  lastCheckedAt: string | null;
  /** ISO time of the last probe attempt (drives the 24h lazy-probe cache). */
  lastProbeAt: string | null;
  lastErrorStatus: number | null;
  /** Redacted, ≤220 chars — same redaction rule as logAiFailure. */
  lastErrorMessage: string | null;
  /** Epoch ms until which the failover chain skips this key. */
  benchedUntil: number | null;
  /** How the current status was learned. */
  source: 'probe' | 'live' | null;
}

export interface AiProbeOutcome {
  status: AiKeyHealthStatus;
  httpStatus: number | null;
  message: string | null;
}

/** Chat providers in failover priority order (mirrors PROVIDER_PRIORITY in
 *  server/openai.ts). ElevenLabs is TTS, NOT a chat provider — it is
 *  deliberately absent so the "Current AI Source" label can never name it. */
export const CHAT_PROVIDER_PRIORITY = ['openrouter', 'openai', 'groq', 'anthropic', 'google', 'mistral'] as const;

/** Providers with a probe + health tracking. Includes groq + elevenlabs so
 *  every key a user can save carries a health record. */
export const KEY_HEALTH_PROVIDERS = [...CHAT_PROVIDER_PRIORITY, 'elevenlabs'] as const;

const SCOPE = 'ai_key_health';
/** runtime_state key for the shared platform-key health records. */
const PLATFORM_STORE_KEY = 'platform';
/** Pseudo user id for the platform records inside this module. */
export const PLATFORM_HEALTH_USER_ID = 0;

const DAY_MS = 24 * 60 * 60_000;

// ── Kill switch + tunables ───────────────────────────────────────────────────

export function aiKeyHealthEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.AI_KEY_HEALTH !== 'off';
}

function envMs(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const n = Number(env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Bench duration per broken status (env-tunable, ms). */
export function keyHealthCooldownMs(status: AiKeyBrokenStatus, env: NodeJS.ProcessEnv = process.env): number {
  if (status === 'auth_failed') return envMs(env, 'AI_KEY_HEALTH_AUTH_COOLDOWN_MS', 6 * 60 * 60_000);
  if (status === 'out_of_credits') return envMs(env, 'AI_KEY_HEALTH_CREDITS_COOLDOWN_MS', 6 * 60 * 60_000);
  return envMs(env, 'AI_KEY_HEALTH_RATE_COOLDOWN_MS', 15 * 60_000);
}

/** Per-user daily cap on platform-key failover calls. */
export function platformFallbackDailyCap(env: NodeJS.ProcessEnv = process.env): number {
  const n = Number(env.PLATFORM_FALLBACK_DAILY_CAP);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 50;
}

// ── Fingerprints + redaction ─────────────────────────────────────────────────

/** Non-secret fingerprint of an API key: first 16 hex of its sha256. Two
 *  different keys (practically) never share one; the key itself is never
 *  stored anywhere in this module. */
export function keyFingerprint(apiKey: string): string {
  return createHash('sha256').update(String(apiKey)).digest('hex').slice(0, 16);
}

export function keyLast4(apiKey: string): string {
  const k = String(apiKey || '');
  return k.length >= 4 ? k.slice(-4) : '';
}

/** Same redaction rule as logAiFailure in server/openai.ts (sk- tokens),
 *  plus Bearer tokens, capped at 220 chars. */
export function redactKeyMaterial(message: unknown): string {
  return String((message as any)?.error?.message || (message as any)?.message || message || '')
    .replace(/sk-[A-Za-z0-9_-]+/g, '[key]')
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [key]')
    .slice(0, 220);
}

// ── Error classification (pure) ──────────────────────────────────────────────

const CREDIT_WORDS = /insufficient credits|no credits remaining|insufficient_quota|insufficient funds|credit balance|payment required|billing|exceeded your current quota|quota exceeded/i;
const AUTH_WORDS = /missing authentication|invalid api key|invalid_api_key|incorrect api key|unauthorized|authentication|invalid token|api key not valid/i;
const RATE_WORDS = /rate.?limit|too many requests|too many concurrent/i;

/**
 * Classify a provider failure into a bench-worthy health status, or null
 * when the failure says nothing about the key (5xx, network, parse) — those
 * never bench. Credit/quota wording wins over the generic 429 bucket: an
 * OpenAI 429 "insufficient_quota" is a dead-wallet key, not a busy one.
 */
export function classifyAiError(status: number | null | undefined, message: unknown): AiKeyBrokenStatus | null {
  const msg = String((message as any)?.error?.message || (message as any)?.message || message || '');
  if (status === 402 || CREDIT_WORDS.test(msg)) return 'out_of_credits';
  if (status === 401) return 'auth_failed';
  if ((status === 403 || status == null) && AUTH_WORDS.test(msg)) return 'auth_failed';
  if (status === 429) return 'rate_limited';
  if (RATE_WORDS.test(msg)) return 'rate_limited';
  if (AUTH_WORDS.test(msg) && status != null && status >= 400 && status < 500) return 'auth_failed';
  return null;
}

export function isBrokenHealthStatus(s: AiKeyHealthStatus | null | undefined): s is AiKeyBrokenStatus {
  return s === 'auth_failed' || s === 'out_of_credits' || s === 'rate_limited';
}

// ── Persisted store (runtime_state blob per user + in-process cache) ────────

interface UserHealthBlob {
  providers: Record<string, AiKeyHealthRecord>;
}

const healthCache = new Map<number, UserHealthBlob>();
const healthLoaded = new Set<number>();
const healthLoading = new Map<number, Promise<void>>();
const persistTimers = new Map<number, ReturnType<typeof setTimeout>>();

function storeKeyFor(userId: number): string {
  return userId === PLATFORM_HEALTH_USER_ID ? PLATFORM_STORE_KEY : String(userId);
}

async function loadUserHealth(userId: number): Promise<void> {
  if (healthLoaded.has(userId)) return;
  const existing = healthLoading.get(userId);
  if (existing) return existing;
  const p = (async () => {
    let blob: UserHealthBlob = { providers: {} };
    try {
      const saved: any = await getRuntimeStateStrict(SCOPE, storeKeyFor(userId));
      if (saved && typeof saved === 'object' && saved.providers && typeof saved.providers === 'object') {
        blob = { providers: saved.providers };
      }
    } catch { /* DB down/unset — in-memory only, exactly the legacy fallback */ }
    if (!healthCache.has(userId)) healthCache.set(userId, blob);
    healthLoaded.add(userId);
    healthLoading.delete(userId);
  })();
  healthLoading.set(userId, p);
  return p;
}

/** Fire-and-forget load trigger for sync call sites (failover chain). */
export function warmKeyHealth(userId: number): void {
  if (!healthLoaded.has(userId)) void loadUserHealth(userId);
}

function persistUserHealth(userId: number): void {
  const prev = persistTimers.get(userId);
  if (prev) clearTimeout(prev);
  persistTimers.set(userId, setTimeout(() => {
    persistTimers.delete(userId);
    const blob = healthCache.get(userId);
    if (blob) saveRuntimeState(SCOPE, storeKeyFor(userId), blob);
  }, 400));
}

function blobFor(userId: number): UserHealthBlob {
  let b = healthCache.get(userId);
  if (!b) { b = { providers: {} }; healthCache.set(userId, b); }
  return b;
}

/**
 * The health record that applies to THIS key. A record whose fingerprint
 * doesn't match the key in hand describes an OLD key — it is treated as no
 * record at all (health 'unchecked', no bench). That single rule is what
 * makes re-saving a key self-healing.
 */
export function effectiveKeyHealth(userId: number, provider: string, fingerprint: string): AiKeyHealthRecord | null {
  const rec = healthCache.get(userId)?.providers?.[provider];
  if (!rec) return null;
  if (rec.fingerprint !== fingerprint) return null;
  return rec;
}

/** Sync bench predicate for the failover chain. Cache-only: an unloaded
 *  user is never benched (fail-open to pre-change behavior) and a load is
 *  kicked off for next time. */
export function isKeyBenched(userId: number, provider: string, fingerprint: string, now = Date.now()): boolean {
  if (!aiKeyHealthEnabled()) return false;
  warmKeyHealth(userId);
  const rec = effectiveKeyHealth(userId, provider, fingerprint);
  if (!rec) return false;
  return typeof rec.benchedUntil === 'number' && rec.benchedUntil > now;
}

/** Platform keys bench GLOBALLY: one dead platform key is an admin problem,
 *  and no user's traffic should keep hammering it. */
export function isPlatformKeyBenched(provider: string, fingerprint: string, now = Date.now()): boolean {
  return isKeyBenched(PLATFORM_HEALTH_USER_ID, provider, fingerprint, now);
}

function upsertRecord(userId: number, provider: string, fingerprint: string, last4: string, patch: Partial<AiKeyHealthRecord>): AiKeyHealthRecord {
  const blob = blobFor(userId);
  const prev = blob.providers[provider];
  const base: AiKeyHealthRecord = prev && prev.fingerprint === fingerprint ? prev : {
    status: 'unchecked', fingerprint, last4,
    lastCheckedAt: null, lastProbeAt: null,
    lastErrorStatus: null, lastErrorMessage: null,
    benchedUntil: null, source: null,
  };
  const next = { ...base, ...patch, fingerprint, last4: last4 || base.last4 };
  blob.providers[provider] = next;
  persistUserHealth(userId);
  return next;
}

// ── Recording outcomes ───────────────────────────────────────────────────────

/** Record a live-call failure. Only bench-worthy classifications (auth /
 *  credits / rate) change state; anything else is ignored. */
export function noteKeyFailure(userId: number, provider: string, apiKey: string, error: any, now = Date.now()): AiKeyBrokenStatus | null {
  if (!aiKeyHealthEnabled() || !apiKey) return null;
  const status = (error?.status ?? error?.statusCode ?? error?.response?.status ?? null) as number | null;
  const broken = classifyAiError(status, error);
  if (!broken) return null;
  upsertRecord(userId, provider, keyFingerprint(apiKey), keyLast4(apiKey), {
    status: broken,
    lastCheckedAt: new Date(now).toISOString(),
    lastErrorStatus: typeof status === 'number' ? status : null,
    lastErrorMessage: redactKeyMaterial(error),
    benchedUntil: now + keyHealthCooldownMs(broken),
    source: 'live',
  });
  return broken;
}

export function notePlatformKeyFailure(provider: string, apiKey: string, error: any, now = Date.now()): AiKeyBrokenStatus | null {
  return noteKeyFailure(PLATFORM_HEALTH_USER_ID, provider, apiKey, error, now);
}

/** Record a live-call success: this exact key just served a call, so it is
 *  working — clear its bench. Only ever touches THIS provider's record; a
 *  success elsewhere never clears another provider's bench. */
export function noteKeySuccess(userId: number, provider: string, apiKey: string, now = Date.now()): void {
  if (!aiKeyHealthEnabled() || !apiKey) return;
  const fp = keyFingerprint(apiKey);
  const rec = effectiveKeyHealth(userId, provider, fp);
  if (rec && rec.status === 'working' && !rec.benchedUntil) return; // already known-good
  upsertRecord(userId, provider, fp, keyLast4(apiKey), {
    status: 'working',
    lastCheckedAt: new Date(now).toISOString(),
    lastErrorStatus: null,
    lastErrorMessage: null,
    benchedUntil: null,
    source: 'live',
  });
}

export function notePlatformKeySuccess(provider: string, apiKey: string, now = Date.now()): void {
  noteKeySuccess(PLATFORM_HEALTH_USER_ID, provider, apiKey, now);
}

/** Record a probe verdict. A definitive verdict sets status + bench; an
 *  'unchecked' outcome (probe itself unreachable) only stamps the attempt
 *  time so the 24h lazy-probe cache still holds. */
export function noteProbeResult(userId: number, provider: string, apiKey: string, outcome: AiProbeOutcome, now = Date.now()): AiKeyHealthRecord {
  const fp = keyFingerprint(apiKey);
  const patch: Partial<AiKeyHealthRecord> = { lastProbeAt: new Date(now).toISOString() };
  if (outcome.status !== 'unchecked') {
    patch.status = outcome.status;
    patch.lastCheckedAt = new Date(now).toISOString();
    patch.source = 'probe';
    patch.lastErrorStatus = outcome.httpStatus;
    patch.lastErrorMessage = outcome.status === 'working' ? null : redactKeyMaterial(outcome.message || '');
    patch.benchedUntil = isBrokenHealthStatus(outcome.status) ? now + keyHealthCooldownMs(outcome.status) : null;
  }
  return upsertRecord(userId, provider, fp, keyLast4(apiKey), patch);
}

// ── Platform fallback daily cap ──────────────────────────────────────────────

interface PlatformUsageBlob { day: string; count: number }

const platformUsageCache = new Map<number, PlatformUsageBlob>();
const platformUsageLoaded = new Set<number>();
const platformUsageTimers = new Map<number, ReturnType<typeof setTimeout>>();

function utcDay(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

async function loadPlatformUsage(userId: number): Promise<void> {
  if (platformUsageLoaded.has(userId)) return;
  let blob: PlatformUsageBlob = { day: utcDay(), count: 0 };
  try {
    const saved: any = await getRuntimeStateStrict(SCOPE, `platform-usage:${userId}`);
    if (saved && typeof saved.day === 'string' && typeof saved.count === 'number') blob = saved;
  } catch { /* in-memory only */ }
  if (!platformUsageCache.has(userId)) platformUsageCache.set(userId, blob);
  platformUsageLoaded.add(userId);
}

export function warmPlatformUsage(userId: number): void {
  if (!platformUsageLoaded.has(userId)) void loadPlatformUsage(userId);
}

function persistPlatformUsage(userId: number): void {
  const prev = platformUsageTimers.get(userId);
  if (prev) clearTimeout(prev);
  platformUsageTimers.set(userId, setTimeout(() => {
    platformUsageTimers.delete(userId);
    const blob = platformUsageCache.get(userId);
    if (blob) saveRuntimeState(SCOPE, `platform-usage:${userId}`, blob);
  }, 400));
}

export function platformFallbackUsedToday(userId: number, now = Date.now()): number {
  warmPlatformUsage(userId);
  const blob = platformUsageCache.get(userId);
  if (!blob || blob.day !== utcDay(now)) return 0;
  return blob.count;
}

/**
 * Try to spend one platform-fallback call for this user today. Returns
 * false when the daily cap is already reached (the chain then skips
 * platform links like benched ones). Counted at attempt time — a platform
 * link the chain never reaches is never charged.
 */
export function tryConsumePlatformFallback(userId: number, now = Date.now()): boolean {
  if (!aiKeyHealthEnabled()) return true;
  warmPlatformUsage(userId);
  let blob = platformUsageCache.get(userId);
  if (!blob || blob.day !== utcDay(now)) {
    blob = { day: utcDay(now), count: 0 };
    platformUsageCache.set(userId, blob);
  }
  if (blob.count >= platformFallbackDailyCap()) return false;
  blob.count += 1;
  persistPlatformUsage(userId);
  return true;
}

// ── Probes (provider-native FREE test calls) ─────────────────────────────────
// These run OUTSIDE the failover client: no engine budget gate, no engine
// metering, no $2/day pool involvement of any kind — just a provider-side
// free GET with the user's own key, at save time or ≤1×/24h lazily.

type FetchFn = (url: string, init?: any) => Promise<{ ok: boolean; status: number; text: () => Promise<string>; json: () => Promise<any> }>;

function outcomeFromHttp(provider: string, httpStatus: number, bodyText: string): AiProbeOutcome {
  if (httpStatus >= 200 && httpStatus < 300) return { status: 'working', httpStatus, message: null };
  const broken = classifyAiError(httpStatus, bodyText);
  if (broken) return { status: broken, httpStatus, message: redactKeyMaterial(bodyText) || null };
  if (httpStatus === 401 || httpStatus === 403) return { status: 'auth_failed', httpStatus, message: redactKeyMaterial(bodyText) || null };
  // 5xx / other provider trouble says nothing about the key itself.
  return { status: 'unchecked', httpStatus, message: redactKeyMaterial(bodyText) || null };
}

export async function probeProviderKey(provider: string, apiKey: string, fetchFn: FetchFn = fetch as any): Promise<AiProbeOutcome> {
  const timeout = { signal: AbortSignal.timeout(8000) } as any;
  const bearer = { Authorization: `Bearer ${apiKey}` };
  try {
    switch (provider) {
      case 'openrouter': {
        // /auth/key is the authenticated key-info endpoint. (The old save
        // test used GET /api/v1/models — a PUBLIC list that returns 200
        // for ANY key, which is how a dead key showed "Valid".)
        const r = await fetchFn('https://openrouter.ai/api/v1/auth/key', { headers: bearer, ...timeout });
        if (r.ok) {
          try {
            const j: any = await r.json();
            const d = j?.data;
            if (d && typeof d.usage === 'number' && typeof d.limit === 'number' && d.limit > 0 && d.usage >= d.limit) {
              return { status: 'out_of_credits', httpStatus: r.status, message: 'OpenRouter key credit limit reached' };
            }
          } catch { /* body shape is informational only */ }
          return { status: 'working', httpStatus: r.status, message: null };
        }
        return outcomeFromHttp(provider, r.status, await r.text().catch(() => ''));
      }
      case 'openai': {
        const r = await fetchFn('https://api.openai.com/v1/models', { headers: bearer, ...timeout });
        return r.ok ? { status: 'working', httpStatus: r.status, message: null } : outcomeFromHttp(provider, r.status, await r.text().catch(() => ''));
      }
      case 'anthropic': {
        const r = await fetchFn('https://api.anthropic.com/v1/models', { headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }, ...timeout });
        return r.ok ? { status: 'working', httpStatus: r.status, message: null } : outcomeFromHttp(provider, r.status, await r.text().catch(() => ''));
      }
      case 'google': {
        const r = await fetchFn(`https://generativelanguage.googleapis.com/v1/models?key=${encodeURIComponent(apiKey)}`, { ...timeout });
        if (r.ok) return { status: 'working', httpStatus: r.status, message: null };
        const body = await r.text().catch(() => '');
        // Google answers a bad key with 400 API_KEY_INVALID / 403 — auth.
        if ((r.status === 400 && /API_KEY_INVALID|api key not valid/i.test(body)) || r.status === 403) {
          return { status: 'auth_failed', httpStatus: r.status, message: redactKeyMaterial(body) || null };
        }
        return outcomeFromHttp(provider, r.status, body);
      }
      case 'mistral': {
        const r = await fetchFn('https://api.mistral.ai/v1/models', { headers: bearer, ...timeout });
        return r.ok ? { status: 'working', httpStatus: r.status, message: null } : outcomeFromHttp(provider, r.status, await r.text().catch(() => ''));
      }
      case 'groq': {
        const r = await fetchFn('https://api.groq.com/openai/v1/models', { headers: bearer, ...timeout });
        return r.ok ? { status: 'working', httpStatus: r.status, message: null } : outcomeFromHttp(provider, r.status, await r.text().catch(() => ''));
      }
      case 'elevenlabs': {
        const r = await fetchFn('https://api.elevenlabs.io/v1/models', { headers: { 'xi-api-key': apiKey }, ...timeout });
        if (r.ok) return { status: 'working', httpStatus: r.status, message: null };
        if (r.status !== 401 && r.status !== 403) {
          // Non-auth error (plan tier, provider 5xx) — fall back to voices,
          // same as the legacy save test did.
          const r2 = await fetchFn('https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': apiKey }, ...timeout });
          if (r2.ok) return { status: 'working', httpStatus: r2.status, message: null };
          return outcomeFromHttp(provider, r2.status, await r2.text().catch(() => ''));
        }
        return outcomeFromHttp(provider, r.status, await r.text().catch(() => ''));
      }
      default:
        return { status: 'unchecked', httpStatus: null, message: `No probe for provider ${provider}` };
    }
  } catch (e: any) {
    // The probe itself couldn't reach the provider — says nothing about
    // the key. Never bench on a probe transport failure.
    return { status: 'unchecked', httpStatus: null, message: redactKeyMaterial(e) || null };
  }
}

/** Probe is due when this key was never probed or the last probe attempt
 *  is more than 24h old. A fingerprint mismatch means the record describes
 *  an old key — the current key has effectively never been probed. */
export function probeDue(userId: number, provider: string, apiKey: string, now = Date.now()): boolean {
  const rec = effectiveKeyHealth(userId, provider, keyFingerprint(apiKey));
  if (!rec || !rec.lastProbeAt) return true;
  return now - Date.parse(rec.lastProbeAt) > DAY_MS;
}

const probesInFlight = new Set<string>();

/**
 * Lazy probe pass for the keys status read path: probes each active key
 * that is due (≤1×/24h per user+provider), in parallel, and records the
 * verdicts. No-op when the kill switch is off.
 */
export async function maybeProbeUserKeys(userId: number, keys: Array<{ provider: string; apiKey: string; isActive?: boolean }>): Promise<void> {
  if (!aiKeyHealthEnabled() || !userId) return;
  await loadUserHealth(userId);
  const due = keys.filter(k => k && k.apiKey && (k.isActive === undefined || k.isActive) && (KEY_HEALTH_PROVIDERS as readonly string[]).includes(k.provider) && probeDue(userId, k.provider, k.apiKey));
  await Promise.all(due.map(async (k) => {
    const flightKey = `${userId}|${k.provider}|${keyFingerprint(k.apiKey)}`;
    if (probesInFlight.has(flightKey)) return;
    probesInFlight.add(flightKey);
    try {
      const outcome = await probeProviderKey(k.provider, k.apiKey);
      noteProbeResult(userId, k.provider, k.apiKey, outcome);
    } catch { /* probe failures never break the status read */ }
    finally { probesInFlight.delete(flightKey); }
  }));
}

// ── Views for the API / client ───────────────────────────────────────────────

/** Plain-language line per status — no jargon, matches the client badges. */
export const KEY_HEALTH_PLAIN_MESSAGE: Record<AiKeyHealthStatus, string> = {
  working: 'Working',
  auth_failed: 'This key is being rejected by the provider. Re-save a working key.',
  out_of_credits: 'Out of credits at the provider — the AI is skipping this key.',
  rate_limited: 'Rate limited — the AI is giving this key a short rest.',
  unchecked: 'Not checked yet',
};

export interface AiKeyHealthView {
  status: AiKeyHealthStatus;
  lastCheckedAt: string | null;
  lastErrorStatus: number | null;
  message: string;
  benched: boolean;
}

/** The status-endpoint view of one key's health. With the kill switch off
 *  (or no record / stale fingerprint) this is null and the client falls
 *  back to its presence-only badges — pre-change behavior. */
export function keyHealthView(userId: number, provider: string, apiKey: string, now = Date.now()): AiKeyHealthView | null {
  if (!aiKeyHealthEnabled() || !apiKey) return null;
  warmKeyHealth(userId);
  const rec = effectiveKeyHealth(userId, provider, keyFingerprint(apiKey));
  if (!rec) return { status: 'unchecked', lastCheckedAt: null, lastErrorStatus: null, message: KEY_HEALTH_PLAIN_MESSAGE.unchecked, benched: false };
  return {
    status: rec.status,
    lastCheckedAt: rec.lastCheckedAt,
    lastErrorStatus: rec.lastErrorStatus,
    message: KEY_HEALTH_PLAIN_MESSAGE[rec.status],
    benched: typeof rec.benchedUntil === 'number' && rec.benchedUntil > now,
  };
}

// ── "Current AI Source" derivation (pure) ────────────────────────────────────

export interface ActiveSourceKey {
  provider: string;
  isActive?: boolean;
  hasKey?: boolean;
  /** Legacy save-time validation flag (null = never validated). */
  isValid?: boolean | null;
  healthStatus?: AiKeyHealthStatus | null;
}

/**
 * The highest-priority WORKING chat provider among a user's keys — the
 * only honest answer to "whose key is the AI running on". Walks
 * CHAT_PROVIDER_PRIORITY (ElevenLabs can never be returned: it is TTS, not
 * a chat provider), skipping inactive keys, keys the save-time validation
 * marked invalid, and keys whose live health is broken. Returns null when
 * no chat key qualifies.
 */
export function pickActiveSourceProvider(keys: ActiveSourceKey[]): string | null {
  for (const provider of CHAT_PROVIDER_PRIORITY) {
    const k = keys.find(x => x.provider === provider);
    if (!k) continue;
    if (k.isActive === false) continue;
    if (k.hasKey === false) continue;
    if (k.isValid === false) continue;
    if (isBrokenHealthStatus(k.healthStatus ?? null)) continue;
    return provider;
  }
  return null;
}

/** Thrown by the failover chain when every link is benched or capped out.
 *  Deliberately NOT budget-shaped: no budgetBlocked flag, no 'budget'
 *  aiErrorStatus — PR #122's typed-refusal detection must never read auth
 *  exhaustion as a budget refusal. */
export function keyHealthExhaustedError(): Error & { status: number; aiKeyHealthExhausted: boolean } {
  const err = new Error('AI unavailable — every saved AI key is benched or the platform fallback is used up for today. Check AI Provider Keys.') as Error & { status: number; aiKeyHealthExhausted: boolean };
  err.status = 503;
  err.aiKeyHealthExhausted = true;
  return err;
}

// ── Test hooks (check scripts only) ──────────────────────────────────────────

export function _resetKeyHealthForTests(): void {
  healthCache.clear();
  healthLoaded.clear();
  healthLoading.clear();
  platformUsageCache.clear();
  platformUsageLoaded.clear();
  probesInFlight.clear();
}

export function _seedKeyHealthForTests(userId: number, provider: string, rec: AiKeyHealthRecord): void {
  blobFor(userId).providers[provider] = rec;
  healthLoaded.add(userId);
}

export function _seedPlatformUsageForTests(userId: number, blob: PlatformUsageBlob): void {
  platformUsageCache.set(userId, blob);
  platformUsageLoaded.add(userId);
}
