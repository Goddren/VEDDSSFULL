import crypto from 'crypto';
import { toEpochSeconds } from './utils/candleNormalize';
import { canonicalIndexSymbol, indexSymbolVariants, INDEX_SYMBOL_ALIASES } from './utils/symbolAliases';

const IV_LENGTH = 16;

// Default key used when TRADELOCKER_ENCRYPTION_KEY env var is not set.
// Override this in Render → Environment → TRADELOCKER_ENCRYPTION_KEY for production.
const DEFAULT_ENCRYPTION_KEY = 'vedd-tl-default-key-change-me-32chars!!';

function getEncryptionKey(): string {
  const key = process.env.TRADELOCKER_ENCRYPTION_KEY;
  if (!key) {
    console.warn('[TradeLocker] TRADELOCKER_ENCRYPTION_KEY not set — using default key. Set it in your Render environment variables.');
    return DEFAULT_ENCRYPTION_KEY;
  }
  if (key.length < 32) {
    console.warn('[TradeLocker] TRADELOCKER_ENCRYPTION_KEY is too short, padding to 32 chars.');
    return key.padEnd(32, '0');
  }
  return key;
}

interface TradeLockerAuthResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

interface TradeLockerAccountInfo {
  accountId: string;
  balance: number;
  equity: number;
  margin: number;
  freeMargin: number;
  currency: string;
}

interface TradeLockerOrderRequest {
  symbol: string;
  side: 'buy' | 'sell';
  type: 'market' | 'limit' | 'stop';
  quantity: number;
  price?: number;
  stopLoss?: number;
  takeProfit?: number;
}

interface TradeLockerOrderResponse {
  orderId: string;
  status: string;
  filledQuantity?: number;
  filledPrice?: number;
  message?: string;
}

const SALT_LENGTH = 16;

const INSTRUMENT_CACHE_TTL = 10 * 60 * 1000;
const instrumentCache = new Map<string, { tradableInstrumentId: number; routeId: number; infoRouteId?: number; cachedAt: number }>();

// Cache the full instruments LIST per account so polling many symbols (e.g. the
// ORB page's per-setup candle feed) doesn't fire a fresh /instruments request
// per symbol and trip the broker's rate limit (429).
const instrumentsListCache = new Map<string, { instruments: any[]; routes?: any[]; cachedAt: number }>();

// Keyed by connection id, or a composite account key for connections that
// don't have a DB row yet — `id || 0` collided all pending connections onto
// one cache slot, handing account B the authenticated service for account A.
const serviceCache = new Map<number | string, { service: TradeLockerService; createdAt: number }>();
const SERVICE_CACHE_TTL = 50 * 60 * 1000;

/**
 * Broker instrument-name variants for the candle-history lookup
 * (getCandlesticks). Kept at parity with the ORDER path's alias table in
 * placeOrderRaw: a symbol the engine can place orders on but cannot fetch
 * candles for is a symbol ORB can never see — the candle lookup used to
 * know fewer NAS100/US30 names than the order path (no NASDAQ100 / NQ100 /
 * DJI30 / WS30), so on brokers using those names the history call threw
 * "Instrument not found", the ORB candle fetch returned null, and index
 * ORB skipped silently every day.
 */
export const TL_CANDLE_SYMBOL_ALIASES: Record<string, string[]> = {
  'XAUUSD': ['GOLD', 'XAU/USD'],
  'NAS100': INDEX_SYMBOL_ALIASES.NAS100.filter(n => n !== 'NAS100'),
  'US30': INDEX_SYMBOL_ALIASES.US30.filter(n => n !== 'US30'),
  'US500': INDEX_SYMBOL_ALIASES.US500.filter(n => n !== 'US500'),
};

/**
 * Candle-lookup variants for ANY caller name: the table above is keyed by
 * canonical symbol, so a caller asking for 'SP500' (or 'SPX500', 'WS30',
 * 'USTEC') used to get NO variants at all — the broker's differently-named
 * instrument never matched, the history call threw "Instrument not found",
 * and ORB skipped silently. Resolve through the canonical symbol so every
 * name for the same index tries the full variant set.
 */
export function tlCandleVariants(symbol: string): string[] {
  const sym = String(symbol || '').toUpperCase();
  const canonical = canonicalIndexSymbol(sym);
  const fromTable = TL_CANDLE_SYMBOL_ALIASES[canonical] || TL_CANDLE_SYMBOL_ALIASES[sym] || [];
  const out: string[] = [];
  for (const name of [sym, canonical, ...fromTable]) {
    if (name && !out.includes(name)) out.push(name);
  }
  return out;
}

/** Price decimals by instrument class (TradeLocker CFD conventions). */
export function priceDecimals(symbol: string): number {
  const s = String(symbol || '').toUpperCase().split('.')[0].replace(/[^A-Z0-9]/g, '');
  if (/^XAU/.test(s)) return 2;
  if (/^XAG/.test(s)) return 3;
  if (/^(US30|DJ30|WS30|US100|NAS100|USTEC|US500|SPX500|GER40|DE40|UK100|JP225|AUS200|HK50|FRA40|EU50)/.test(s)) return 2;
  if (/^(BTC|ETH|SOL|LTC|XRP)/.test(s)) return 2;
  // Oil / natural gas trade on 2–3dp grids — they used to fall through to
  // the 5dp FX default, so SL/TP were sent off-grid (the documented cause
  // of TradeLocker "SL price is not valid" rejections).
  if (/^(USOIL|UKOIL|WTI|XTI|BRENT)/.test(s)) return 2;
  if (/^(NGAS|NATGAS|XNG)/.test(s)) return 3;
  if (/JPY/.test(s)) return 3;
  return 5;
}
export function roundToTick(symbol: string, v: number): number {
  if (!Number.isFinite(v)) return v;
  const d = priceDecimals(symbol);
  return Number(v.toFixed(d));
}

// After the broker REJECTS an order (bad SL, closed route, …) the same signal
// was resent on every new candle — 5 identical rejections in 2 minutes on one
// account. Pause that account+symbol+side instead.
const rejectPauseUntil = new Map<string, number>();
const REJECT_PAUSE_MS = Number(process.env.TL_REJECT_PAUSE_MINUTES ?? 15) * 60_000;

const RETRY_DELAYS = [1000, 2000];
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

/**
 * Thrown when a broker read could not be completed. Distinct from "the broker
 * answered and the answer was empty" — conflating the two is what let a single
 * 429 erase a connection's whole prop-firm ledger. Never convert this to [].
 */
export class TradeLockerReadError extends Error {
  readonly status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'TradeLockerReadError';
    this.status = status;
  }
}

// Per-connection login-rate-limit circuit breaker. authenticate()/refreshAccessToken()
// hit the broker's login endpoint directly (not through the generic retryable
// request() wrapper), so a 429 there previously threw immediately with no
// backoff — and every subsequent call to getOrCreateService for that SAME
// connection (the 20s background TL-sync loop, platform-monitors polls, a
// user repeatedly clicking "Connect") retried the exact same login instantly,
// re-triggering the broker's rate limit every cycle forever. That's why one
// specific account (whichever one actually got rate-limited, e.g. a stricter
// white-label broker) could get stuck failing indefinitely — including its
// balance, since every fetch first needs a service instance that never
// authenticates — while other, unaffected connections traded/synced fine.
const AUTH_429_COOLDOWN_MS = 5 * 60 * 1000;
const authCooldownUntil = new Map<string, number>();

// Keyed by string so both an existing connection (String(connId)) and a
// not-yet-created one (serverId:accountId, used by the initial "Connect"
// form which authenticates before any DB row exists) share the same breaker.
export function isOnAuth429Cooldown(key: string): number {
  const until = authCooldownUntil.get(key) || 0;
  return until > Date.now() ? until - Date.now() : 0;
}

export function noteAuthResult(key: string, err: unknown): void {
  const is429 = err instanceof Error && /(^|\D)429(\D|$)/.test(err.message);
  if (is429) {
    authCooldownUntil.set(key, Date.now() + AUTH_429_COOLDOWN_MS);
  } else {
    authCooldownUntil.delete(key);
  }
}

// ── Global login serializer ────────────────────────────────────────────────
// TradeLocker rate-limits its /auth endpoints per IP, so firing several logins
// at once — a user connecting 3 accounts, or the 20s sync loop refreshing many
// connections — trips a 429 that has nothing to do with any single account.
// Funnel EVERY login/refresh through one chain with a minimum gap so N accounts
// authenticate back-to-back instead of all at once. This makes "add as many
// accounts as you want" actually work.
let authChain: Promise<any> = Promise.resolve();
let lastAuthAt = 0;
const MIN_AUTH_GAP_MS = 1500;
async function serializeAuth<T>(label: string, fn: () => Promise<T>): Promise<T> {
  const run = authChain.then(async () => {
    const wait = MIN_AUTH_GAP_MS - (Date.now() - lastAuthAt);
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    try {
      return await fn();
    } finally {
      lastAuthAt = Date.now();
    }
  });
  // Keep the chain alive even if this link rejects, so one failure doesn't wedge the queue.
  authChain = run.then(() => {}, () => {});
  return run;
}

// One login attempt with 429 backoff — the broker occasionally 429s even a
// single serialized login under load; a short wait clears it.
async function loginFetchWith429Retry(url: string, body: any): Promise<Response> {
  const backoffs = [1500, 3500];
  for (let attempt = 0; ; attempt++) {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(12000),
    });
    if (resp.status !== 429 || attempt >= backoffs.length) return resp;
    await new Promise(r => setTimeout(r, backoffs[attempt]));
  }
}

export function encryptPassword(password: string): string {
  const iv = crypto.randomBytes(IV_LENGTH);
  const salt = crypto.randomBytes(SALT_LENGTH);
  const encryptionKey = getEncryptionKey();
  const key = crypto.scryptSync(encryptionKey, salt, 32);
  const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
  let encrypted = cipher.update(password, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  return salt.toString('hex') + ':' + iv.toString('hex') + ':' + encrypted;
}

export function decryptPassword(encryptedPassword: string): string {
  const parts = encryptedPassword.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted password format');
  }
  const salt = Buffer.from(parts[0], 'hex');
  const iv = Buffer.from(parts[1], 'hex');
  const encrypted = parts[2];
  const encryptionKey = getEncryptionKey();
  const key = crypto.scryptSync(encryptionKey, salt, 32);
  const decipher = crypto.createDecipheriv('aes-256-cbc', key, iv);
  let decrypted = decipher.update(encrypted, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  return decrypted;
}

// ── USD/JPY rate book ────────────────────────────────────────────────────────
// Converting a JPY-quoted P&L to USD requires USD/JPY — never the traded pair's
// own rate (that was the GBPJPY bug). Sources, in order of preference:
//   1. the live rate the engine publishes from its market feed
//   2. USD/JPY fills observed on the account itself, matched nearest-in-time to
//      the trade being converted (self-consistent, needs no extra API call, and
//      historically accurate for old closes rather than using today's rate)
//   3. a conservative constant, only so a missing rate never yields NaN
const USDJPY_FALLBACK = 150;
let _usdJpyLive: { rate: number; at: number } | null = null;
const _usdJpyObserved: Array<{ at: number; rate: number }> = [];

/** Publish the live USD/JPY rate (called by the engine's market scan). */
export function setUsdJpyRate(rate: number): void {
  const r = Number(rate);
  if (isFinite(r) && r > 50 && r < 500) _usdJpyLive = { rate: r, at: Date.now() };
}

/** Record a USD/JPY price seen at a point in time (from observed fills). */
function noteUsdJpyObservation(atMs: number, rate: number): void {
  const r = Number(rate);
  if (!isFinite(r) || r <= 50 || r >= 500 || !isFinite(atMs)) return;
  _usdJpyObserved.push({ at: atMs, rate: r });
  if (_usdJpyObserved.length > 2000) _usdJpyObserved.splice(0, _usdJpyObserved.length - 2000);
}

/** Best-known USD/JPY for a given moment. */
function usdJpyAt(atMs: number): number {
  let best: { at: number; rate: number } | null = null;
  for (const o of _usdJpyObserved) {
    if (!best || Math.abs(o.at - atMs) < Math.abs(best.at - atMs)) best = o;
  }
  // Prefer an observation within 7 days of the trade; it beats today's live rate
  // for a close that happened weeks ago.
  if (best && Math.abs(best.at - atMs) < 7 * 24 * 3600 * 1000) return best.rate;
  if (_usdJpyLive && Date.now() - _usdJpyLive.at < 24 * 3600 * 1000) return _usdJpyLive.rate;
  if (best) return best.rate;
  console.warn(`[TradeLocker] no USD/JPY rate available for ${new Date(atMs).toISOString()} — using ${USDJPY_FALLBACK}; JPY P&L may be off by a few percent.`);
  return USDJPY_FALLBACK;
}

// ── Shared read cache + global rate-limit back-off ─────────────────────────
// The position monitor, the sync and the risk guard each polled /positions and
// /state for every account; on 2026-10-19 TradeLocker answered with 429 /
// Cloudflare 1015 bans and three valid GBPJPY orders were refused. Now:
//  1. polling reads share one result per account for TL_READ_CACHE_MS (12s);
//  2. any 429/1015 sets a global ban (TL_BAN_MS, 120s) — 1015 is IP-wide —
//     during which polling reads get the last value (<5 min) or fail fast
//     without touching the broker;
//  3. fresh reads (order paths) wait out an active ban, up to 60s, then read.
const TL_READ_CACHE_MS = Number(process.env.TL_READ_CACHE_MS ?? 12_000);
const TL_BAN_MS = Number(process.env.TL_BAN_MS ?? 120_000);
const TL_STALE_OK_MS = 5 * 60_000;
const TL_FRESH_WAIT_MAX_MS = Number(process.env.TL_FRESH_WAIT_MAX_MS ?? 130_000); // > TL_BAN_MS so an order can outlast a fresh ban
let tlBannedUntil = 0;
const _tlIsRateLimit = (e: any) => /\b(429|1015)\b|rate.?limit|too many requests/i.test(String(e?.message || e).slice(0, 400));
export function tlRateLimitStatus() { return { bannedUntil: tlBannedUntil, bannedForMs: Math.max(0, tlBannedUntil - Date.now()) }; }
const tlReadCache = new Map<string, { at: number; value: any }>();
const tlInflight = new Map<string, Promise<any>>();
async function tlSharedRead<T>(key: string, fn: () => Promise<T>, fresh: boolean): Promise<T> {
  const hit = tlReadCache.get(key);
  if (!fresh && hit && Date.now() - hit.at < TL_READ_CACHE_MS) return hit.value as T;
  if (Date.now() < tlBannedUntil) {
    if (!fresh) {
      if (hit && Date.now() - hit.at < TL_STALE_OK_MS) return hit.value as T;
      throw new Error(`TradeLocker rate-limited cooldown (${Math.ceil((tlBannedUntil - Date.now()) / 1000)}s left)`);
    }
    const wait = tlBannedUntil - Date.now();
    if (wait > TL_FRESH_WAIT_MAX_MS) throw new Error(`TradeLocker rate-limited cooldown (${Math.ceil(wait / 1000)}s left)`);
    console.warn(`[TL] fresh read ${key} waiting ${Math.ceil(wait / 1000)}s for rate-limit ban to clear`);
    await new Promise((r) => setTimeout(r, wait + 250));
  }
  if (!fresh && tlInflight.has(key)) return tlInflight.get(key)! as Promise<T>;
  const p = (async () => {
    try {
      const value = await fn();
      tlReadCache.set(key, { at: Date.now(), value });
      return value;
    } catch (e) {
      if (_tlIsRateLimit(e)) {
        tlBannedUntil = Math.max(tlBannedUntil, Date.now() + TL_BAN_MS);
        console.warn(`[TL] rate limited on ${key} — backing off all TradeLocker reads for ${TL_BAN_MS / 1000}s`);
      }
      throw e;
    } finally { tlInflight.delete(key); }
  })();
  if (!fresh) tlInflight.set(key, p);
  return p;
}

// Per-position stop-write queue + the last stop this process set (see modifyPosition).
const modifyChain = new Map<string, Promise<void>>();
const TL_STOP_DEDUPE_MS = Number(process.env.TL_STOP_DEDUPE_MS ?? 30 * 60_000);
const lastStopSet = new Map<string, { sl: number; tp?: number; at: number; by: string }>();
/** ~1.5 pips/points, inferred from the price's magnitude. */
function stopTolerance(price: number): number {
  const pip = price >= 10_000 ? 1 : price >= 500 ? 0.1 : price >= 20 ? 0.01 : 0.0001;
  return pip * 1.5;
}

export class TradeLockerService {
  private baseUrl: string;
  private accessToken: string | null = null;
  private refreshToken: string | null = null;
  private tokenExpiresAt: Date | null = null;
  private accountId: string;
  private serverId: string;
  private accNum: string = '0';
  private accNumResolved: boolean = false;
  private connectionId: number | null = null;
  private accountDetailsConfig: any[] | null = null; // cached column spec from /trade/config
  onTokenRefresh: ((accessToken: string, refreshToken: string, expiresIn: number) => void) | null = null;
  onReauthenticate: (() => Promise<void>) | null = null;
  // Fired when resolveAccNum() corrects a mismatched accountId (see there) —
  // wired up by getOrCreateService() to persist the correction to the DB.
  onAccountIdCorrected: ((accountId: string) => void) | null = null;

  constructor(accountType: 'demo' | 'live', accountId: string, serverId: string, cachedAccNum?: string) {
    this.baseUrl = accountType === 'demo' 
      ? 'https://demo.tradelocker.com/backend-api'
      : 'https://live.tradelocker.com/backend-api';
    // Strip any leading # character — it breaks URL path construction in Node.js
    // e.g. "#1991352" → "1991352" so URL becomes /trade/accounts/1991352/... not /trade/accounts/#...
    this.accountId = accountId.replace(/^#/, '').trim();
    if (this.accountId !== accountId) {
      console.log('[TradeLocker] Stripped # prefix from accountId:', accountId, '→', this.accountId);
    }
    this.serverId = serverId;
    if (cachedAccNum && cachedAccNum !== '0') {
      this.accNum = cachedAccNum;
      this.accNumResolved = true;
      console.log('[TradeLocker] Using cached accNum:', cachedAccNum);
    }
  }

  getResolvedAccNum(): string {
    return this.accNum;
  }

  // The accountId TradeLocker's own /instruments, /state, /orders endpoints
  // actually need — may differ from what was originally passed to the
  // constructor if resolveAccNum() had to correct a mismatched ID (see there).
  getResolvedAccountId(): string {
    return this.accountId;
  }
  
  // Bypasses the accNumResolved short-circuit below — needed because the
  // constructor marks accNumResolved=true whenever a cached accNum from a
  // prior (possibly wrong) resolution exists, so a normal resolveAccNum()
  // call would never re-run and never reach the accountId-correction logic.
  async forceResolveAccNum(): Promise<string> {
    this.accNumResolved = false;
    return this.resolveAccNum();
  }

  async resolveAccNum(): Promise<string> {
    if (this.accNumResolved && this.accNum !== '0') {
      return this.accNum;
    }

    await this.ensureAuthenticated();

    try {
      const response = await fetch(`${this.baseUrl}/auth/jwt/all-accounts`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(8000),
      });

      if (response.ok) {
        const data = await response.json();
        console.log('[TradeLocker] All accounts raw response:', JSON.stringify(data));

        const accounts = Array.isArray(data) ? data : (data.accounts || data.d?.accounts || []);

        if (accounts.length > 0) {
          const account = accounts.find((acc: any) =>
            acc.id?.toString() === this.accountId ||
            acc.accountId?.toString() === this.accountId
          );

          if (account && account.accNum !== undefined) {
            this.accNum = account.accNum.toString();
            this.accNumResolved = true;
            console.log('[TradeLocker] Found matching account, using accNum:', this.accNum);
            return this.accNum;
          } else {
            // No account matched the accountId we were given (e.g. the user
            // entered a prop-firm-portal reference like "D2322519" instead of
            // TradeLocker's own numeric account ID) — accNum still resolves
            // fine here, but every URL-path call (/instruments, /state,
            // /orders) uses this.accountId directly, so it would 404 forever
            // unless we also correct accountId to the real matched account's
            // own numeric ID.
            const fallback = accounts[0];
            this.accNum = fallback.accNum?.toString() ?? '1';
            this.accNumResolved = true;
            const realAccountId = fallback.id?.toString() ?? fallback.accountId?.toString();
            if (realAccountId && realAccountId !== this.accountId) {
              console.log('[TradeLocker] accountId', this.accountId, 'did not match any account — correcting to real account ID:', realAccountId);
              this.accountId = realAccountId;
              this.onAccountIdCorrected?.(realAccountId);
            }
            console.log('[TradeLocker] Using first account accNum:', this.accNum);
            return this.accNum;
          }
        }
      }
    } catch (error) {
      console.log('[TradeLocker] All-accounts endpoint failed:', error);
    }

    // Probe only 2 accNums to avoid slow timeout chains
    console.log('[TradeLocker] All-accounts returned empty, probing accNum values...');
    for (const testNum of ['1', '2']) {
      try {
        const testResponse = await fetch(`${this.baseUrl}/trade/accounts/${this.accountId}/instruments`, {
          method: 'GET',
          headers: {
            'Authorization': `Bearer ${this.accessToken}`,
            'Content-Type': 'application/json',
            'accNum': testNum,
          },
          signal: AbortSignal.timeout(5000),
        });

        if (testResponse.ok) {
          this.accNum = testNum;
          this.accNumResolved = true;
          console.log('[TradeLocker] Probing found valid accNum:', testNum);
          return this.accNum;
        }
        console.log(`[TradeLocker] accNum ${testNum} failed: ${testResponse.status}`);
      } catch (err) {
        console.log(`[TradeLocker] accNum ${testNum} probe error`);
      }
    }

    this.accNum = '1';
    this.accNumResolved = true; // mark resolved so we never probe again for this service instance
    console.log('[TradeLocker] Could not resolve accNum, defaulting to 1');
    return this.accNum;
  }

  async authenticate(email: string, password: string): Promise<TradeLockerAuthResponse> {
    console.log('[TradeLocker Auth] Attempting authentication:', {
      baseUrl: this.baseUrl,
      email: email,
      serverId: this.serverId,
      accountId: this.accountId
    });
    
    try {
      const response = await serializeAuth(`login:${this.serverId}:${email}`, () =>
        loginFetchWith429Retry(`${this.baseUrl}/auth/jwt/token`, {
          email,
          password,
          server: this.serverId,
        }));

      console.log('[TradeLocker Auth] Response status:', response.status);
      
      if (!response.ok) {
        const errorText = await response.text();
        console.log('[TradeLocker Auth] Error response:', errorText);
        throw new Error(`Authentication failed: ${response.status} - ${errorText}`);
      }

      const data = await response.json();
      
      this.accessToken = data.accessToken;
      this.refreshToken = data.refreshToken;
      this.tokenExpiresAt = new Date(Date.now() + (data.expiresIn || 3600) * 1000);
      
      // Resolve accNum after authentication
      await this.resolveAccNum();

      return {
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
        expiresIn: data.expiresIn || 3600,
      };
    } catch (error) {
      console.error('TradeLocker authentication error:', error);
      throw error;
    }
  }

  async refreshAccessToken(refreshToken: string): Promise<TradeLockerAuthResponse> {
    try {
      const response = await serializeAuth(`refresh:${this.serverId}`, () =>
        loginFetchWith429Retry(`${this.baseUrl}/auth/jwt/refresh`, { refreshToken }));

      if (!response.ok) {
        throw new Error(`Token refresh failed: ${response.status}`);
      }

      const data = await response.json();
      
      this.accessToken = data.accessToken;
      this.refreshToken = data.refreshToken;
      this.tokenExpiresAt = new Date(Date.now() + (data.expiresIn || 3600) * 1000);

      return {
        accessToken: data.accessToken,
        refreshToken: data.refreshToken,
        expiresIn: data.expiresIn || 3600,
      };
    } catch (error) {
      console.error('TradeLocker token refresh error:', error);
      throw error;
    }
  }

  setTokens(accessToken: string, refreshToken: string, expiresAt?: Date) {
    this.accessToken = accessToken;
    this.refreshToken = refreshToken;
    this.tokenExpiresAt = expiresAt || null;
  }

  private async ensureAuthenticated(): Promise<void> {
    if (!this.accessToken) {
      throw new Error('Not authenticated. Call authenticate() first.');
    }

    const TOKEN_BUFFER = 60 * 1000;
    if (this.tokenExpiresAt && (new Date().getTime() + TOKEN_BUFFER) >= this.tokenExpiresAt.getTime() && this.refreshToken) {
      const result = await this.refreshAccessToken(this.refreshToken);
      if (this.onTokenRefresh) {
        this.onTokenRefresh(result.accessToken, result.refreshToken, result.expiresIn);
      }
    }
  }

  /**
   * Loads & caches the accountDetailsConfig column spec from /trade/config.
   * The /state endpoint returns accountDetailsData as a flat array whose
   * positions map to these columns (by `id`), so we need this to read balance.
   */
  private async loadAccountDetailsConfig(accNum: string): Promise<any[]> {
    if (this.accountDetailsConfig) return this.accountDetailsConfig;
    const res = await fetch(`${this.baseUrl}/trade/config`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
        'accNum': accNum,
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`config ${res.status}`);
    const json = await res.json();
    // accountDetailsConfig is a wrapper object ({id, title, columns: [...]}),
    // not a bare array — reading it directly as `cols` produced a non-array
    // object, silently breaking pickStateValue's array-index column lookup
    // and making every live balance read as unmapped (falling through to a
    // fallback endpoint that doesn't carry balance data for some accounts).
    const cfg = json?.d?.accountDetailsConfig ?? json?.accountDetailsConfig ?? [];
    const cols = Array.isArray(cfg) ? cfg : (cfg?.columns ?? []);
    this.accountDetailsConfig = cols;
    return cols;
  }

  // Full /trade/config response, cached — used to resolve column order for
  // any array-format response section (ordersHistoryConfig, positionsConfig,
  // etc). TradeLocker returns rows as plain arrays whose column order is
  // defined here, not as named-field objects — code that skipped this and
  // read `row.symbol`/`row.profit` directly always got undefined/blank.
  private tradeConfigCache: any = null;
  private async loadTradeConfig(): Promise<any> {
    if (this.tradeConfigCache) return this.tradeConfigCache;
    const res = await fetch(`${this.baseUrl}/trade/config`, {
      method: 'GET',
      headers: { 'Authorization': `Bearer ${this.accessToken}`, 'Content-Type': 'application/json', 'accNum': this.accNum },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`trade/config ${res.status}`);
    const json = await res.json();
    this.tradeConfigCache = json?.d ?? json ?? {};
    return this.tradeConfigCache;
  }

  private async resolveColumns(configKey: string): Promise<string[]> {
    try {
      await this.ensureAuthenticated();
      const cfg = await this.loadTradeConfig();
      const cols = cfg?.[configKey]?.columns ?? [];
      return cols.map((c: any) => String(c.id || c.name || '').toLowerCase());
    } catch {
      return [];
    }
  }

  /** Normalize a label for fuzzy matching: lowercase, strip all non-alphanumerics */
  private normLabel(s: any): string {
    return (s ?? '').toString().toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  /** Finds the value in a flat state-data array for a column matching any candidate id/title.
   *  Matching is normalized (case/space/punctuation-insensitive) with exact-first then substring. */
  private pickStateValue(cols: any[], data: any[], candidates: string[]): number | null {
    const normCands = candidates.map(c => this.normLabel(c));
    // Pass 1: exact normalized match on id or title
    for (const cand of normCands) {
      const idx = cols.findIndex((c: any) =>
        this.normLabel(c?.id) === cand || this.normLabel(c?.title) === cand
      );
      if (idx >= 0 && data[idx] != null) {
        const n = parseFloat(data[idx]);
        if (!isNaN(n)) return n;
      }
    }
    // Pass 2: substring match (e.g. title "Account Balance" contains "balance")
    for (const cand of normCands) {
      const idx = cols.findIndex((c: any) => {
        const id = this.normLabel(c?.id), title = this.normLabel(c?.title);
        return (id && (id === cand || id.includes(cand))) || (title && (title === cand || title.includes(cand)));
      });
      if (idx >= 0 && data[idx] != null) {
        const n = parseFloat(data[idx]);
        if (!isNaN(n)) return n;
      }
    }
    return null;
  }

  /** Finds a value in an object-form state payload by normalized key match. */
  private pickObjValue(obj: Record<string, any>, candidates: string[]): number | null {
    const keys = Object.keys(obj);
    const normCands = candidates.map(c => this.normLabel(c));
    for (const cand of normCands) {
      // exact first, then substring
      let k = keys.find(key => this.normLabel(key) === cand);
      if (!k) k = keys.find(key => this.normLabel(key).includes(cand));
      if (k && obj[k] != null) {
        const n = parseFloat(obj[k]);
        if (!isNaN(n)) return n;
      }
    }
    return null;
  }

  async getAccountInfo(opts?: { fresh?: boolean }): Promise<TradeLockerAccountInfo> {
    return tlSharedRead(`acct:${this.baseUrl}:${this.accountId}`, () => this._getAccountInfoRaw(), !!opts?.fresh);
  }

  private async _getAccountInfoRaw(): Promise<TradeLockerAccountInfo> {
    await this.ensureAuthenticated();

    // Use the cached accNum resolved during authenticate() — resolve lazily if needed
    if (!this.accNumResolved || this.accNum === '0') {
      await this.resolveAccNum();
    }
    const accNum = this.accNum;
    console.log('[TradeLocker] getAccountInfo using accNum:', accNum, 'for accountId:', this.accountId);

    // ── Primary: /state endpoint mapped via /config columns (live balance/equity) ──
    // Config failure must NOT kill the state fetch — catch it independently.
    try {
      const [cols, stateRes] = await Promise.all([
        this.loadAccountDetailsConfig(accNum).catch((e) => {
          console.log('[TradeLocker] /config columns failed:', e instanceof Error ? e.message : e);
          return [] as any[];
        }),
        fetch(`${this.baseUrl}/trade/accounts/${this.accountId}/state`, {
          method: 'GET',
          headers: {
            'Authorization': `Bearer ${this.accessToken}`,
            'Content-Type': 'application/json',
            'accNum': accNum,
          },
          signal: AbortSignal.timeout(8000),
        }),
      ]);

      if (stateRes.ok) {
        const stateJson = await stateRes.json();
        const raw = stateJson?.d?.accountDetailsData ?? stateJson?.accountDetailsData;

        let balance: number | null = null, equity: number | null = null;
        let usedMargin: number | null = null, freeMargin: number | null = null;

        if (Array.isArray(raw) && raw.length && Array.isArray(cols) && cols.length) {
          // Flat array mapped via column spec
          balance    = this.pickStateValue(cols, raw, ['balance', 'accountbalance']);
          equity     = this.pickStateValue(cols, raw, ['equity', 'projectedbalance']);
          usedMargin = this.pickStateValue(cols, raw, ['marginused', 'usedmargin', 'blockedbalance', 'margin']);
          freeMargin = this.pickStateValue(cols, raw, ['availablefunds', 'marginavailable', 'freemargin']);
        } else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
          // Object keyed by column id (some TL server versions return this shape)
          balance    = this.pickObjValue(raw, ['balance', 'accountbalance']);
          equity     = this.pickObjValue(raw, ['equity', 'projectedbalance']);
          usedMargin = this.pickObjValue(raw, ['marginused', 'usedmargin', 'blockedbalance', 'margin']);
          freeMargin = this.pickObjValue(raw, ['availablefunds', 'marginavailable', 'freemargin']);
        } else {
          console.log('[TradeLocker] /state shape unexpected — cols:', Array.isArray(cols) ? cols.length : typeof cols, 'data:', Array.isArray(raw) ? `array[${raw.length}]` : typeof raw);
        }

        if (balance != null) {
          console.log('[TradeLocker] getAccountInfo via /state — balance:', balance, 'equity:', equity);
          return {
            accountId:  this.accountId,
            balance,
            equity:     equity ?? balance,
            margin:     usedMargin ?? 0,
            freeMargin: freeMargin ?? equity ?? balance,
            currency:   'USD',
          };
        }
        console.log('[TradeLocker] /state returned but could not map balance; falling back to /accounts list');
      } else {
        console.log('[TradeLocker] /state endpoint status:', stateRes.status, '— falling back to /accounts list');
      }
    } catch (stateErr) {
      console.log('[TradeLocker] /state path failed, falling back to /accounts list:', stateErr instanceof Error ? stateErr.message : stateErr);
    }

    // ── Fallback: /trade/accounts list (unwrap d.accounts, match by accountId) ──
    try {
      const response = await fetch(`${this.baseUrl}/trade/accounts`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json',
          'accNum': accNum,
        },
        signal: AbortSignal.timeout(8000),
      });

      if (!response.ok) {
        const errorText = await response.text();
        console.log('[TradeLocker] Account details error:', errorText);
        throw new Error(`Failed to get account info: ${response.status} - ${errorText}`);
      }

      const data = await response.json();
      console.log('[TradeLocker] Account details (list):', JSON.stringify(data));

      // Unwrap every observed response shape: a bare array, { accounts: [...] },
      // { d: { accounts: [...] } }, AND { s: "ok", d: [...] } (TradeLocker's
      // current live-account shape — "d" IS the array, not a nested object
      // with an "accounts" key). Missing this last shape meant `accounts`
      // silently resolved to [], accountData fell through to the raw {s,d}
      // wrapper object (truthy, so the "no accounts" guard never fired), and
      // every balance/equity field read undefined off it — parsed as a
      // "successful" $0 instead of the real, non-zero balance.
      const accounts = Array.isArray(data) ? data
        : Array.isArray(data?.d) ? data.d
        : (data.accounts || data.d?.accounts || []);
      const accountData = accounts.find((a: any) =>
        a.id?.toString() === this.accountId || a.accountId?.toString() === this.accountId
      ) || accounts[0];

      // No matching account in the response — the account was likely
      // reset/expired by the broker (common for demo accounts), or the
      // response shape wasn't recognized above. Throw instead of silently
      // returning a fabricated $0 balance, so the caller can surface a real
      // "reconnect required" state.
      if (!accountData || (accountData.balance == null && accountData.accountBalance == null && accountData.projectedBalance == null)) {
        throw new Error('TradeLocker returned no usable account data — the account may have been reset/expired by the broker, or the response shape changed. Reconnect required.');
      }

      // TradeLocker list rows expose balance under a few possible keys
      const balance = parseFloat(
        accountData?.accountBalance ?? accountData?.balance ?? accountData?.projectedBalance ?? 0
      ) || 0;

      return {
        accountId:  accountData?.id?.toString() || this.accountId,
        balance,
        equity:     parseFloat(accountData?.projectedBalance ?? accountData?.equity ?? balance) || balance,
        margin:     parseFloat(accountData?.usedMargin ?? accountData?.margin ?? 0) || 0,
        freeMargin: parseFloat(accountData?.availableFunds ?? accountData?.freeMargin ?? balance) || balance,
        currency:   accountData?.currency || 'USD',
      };
    } catch (error) {
      console.error('TradeLocker get account info error:', error);
      throw error;
    }
  }

  /** Diagnostic: returns the raw shapes of /config, /state and /accounts for debugging balance issues. */
  async debugAccountState(): Promise<any> {
    await this.ensureAuthenticated();
    if (!this.accNumResolved || this.accNum === '0') await this.resolveAccNum();
    const accNum = this.accNum;
    const hdrs = {
      'Authorization': `Bearer ${this.accessToken}`,
      'Content-Type': 'application/json',
      'accNum': accNum,
    };
    const out: any = { accountId: this.accountId, accNum, baseUrl: this.baseUrl };

    try {
      const r = await fetch(`${this.baseUrl}/trade/config`, { method: 'GET', headers: hdrs, signal: AbortSignal.timeout(8000) });
      out.configStatus = r.status;
      if (r.ok) {
        const j = await r.json();
        const cols = j?.d?.accountDetailsConfig ?? j?.accountDetailsConfig ?? [];
        out.configColumns = Array.isArray(cols) ? cols.map((c: any) => ({ id: c?.id, title: c?.title })) : cols;
      }
    } catch (e: any) { out.configError = e?.message ?? String(e); }

    try {
      const r = await fetch(`${this.baseUrl}/trade/accounts/${this.accountId}/state`, { method: 'GET', headers: hdrs, signal: AbortSignal.timeout(8000) });
      out.stateStatus = r.status;
      if (r.ok) {
        const j = await r.json();
        out.stateData = j?.d?.accountDetailsData ?? j?.accountDetailsData ?? null;
        out.stateDataType = Array.isArray(out.stateData) ? `array[${out.stateData.length}]` : typeof out.stateData;
      } else {
        out.stateBody = (await r.text()).slice(0, 300);
      }
    } catch (e: any) { out.stateError = e?.message ?? String(e); }

    try {
      const r = await fetch(`${this.baseUrl}/trade/accounts`, { method: 'GET', headers: hdrs, signal: AbortSignal.timeout(8000) });
      out.accountsStatus = r.status;
      if (r.ok) {
        const j = await r.json();
        const accts = Array.isArray(j) ? j : (j.accounts || j.d?.accounts || []);
        out.accountsSample = Array.isArray(accts) ? accts.slice(0, 3) : accts;
      }
    } catch (e: any) { out.accountsError = e?.message ?? String(e); }

    return out;
  }

  // Shared, cached, rate-limit-aware instruments fetch. One network call per
  // account per TTL serves EVERY symbol lookup (order placement, getInstruments,
  // candle feed) so a burst of signals doesn't fire one /instruments request per
  // symbol and hammer the broker into a 429. On 429/5xx it backs off and retries
  // (RETRY_DELAYS) instead of throwing on the first rate-limit response — which
  // is exactly what was aborting every auto-trade with
  // "Failed to get instruments: 429 - <Cloudflare block page>".
  private async fetchInstrumentsPayload(forceRefresh = false): Promise<{ instruments: any[]; routes: any[] }> {
    await this.ensureAuthenticated();
    const listKey = `${this.baseUrl}:${this.accountId}`;
    if (!forceRefresh) {
      const cached = instrumentsListCache.get(listKey);
      if (cached && Date.now() - cached.cachedAt < INSTRUMENT_CACHE_TTL) {
        return { instruments: cached.instruments, routes: cached.routes ?? [] };
      }
    }
    const doFetch = () => fetch(`${this.baseUrl}/trade/accounts/${this.accountId}/instruments`, {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
        'accNum': this.accNum,
      },
      signal: AbortSignal.timeout(10000),
    });

    let response = await doFetch();

    // 404 → stale accountId; re-resolve once and retry.
    if (response.status === 404) {
      console.log('[TradeLocker] Instruments 404 for accountId', this.accountId, '— forcing accNum/accountId re-resolution');
      await this.forceResolveAccNum();
      response = await doFetch();
    }

    // 429 / 5xx → exponential backoff instead of failing the trade immediately.
    for (let i = 0; i < RETRY_DELAYS.length && RETRYABLE_STATUSES.has(response.status); i++) {
      const delay = RETRY_DELAYS[i];
      console.warn(`[TradeLocker] instruments ${response.status} — backing off ${delay}ms (retry ${i + 1}/${RETRY_DELAYS.length})`);
      await new Promise(r => setTimeout(r, delay));
      response = await doFetch();
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`Failed to get instruments: ${response.status}${errText ? ' - ' + errText.slice(0, 120) : ''}`);
    }

    const data = await response.json();
    // TradeLocker wraps this in {s, d: {instruments: [...], routes: [...]}}.
    const instruments = data?.d?.instruments ?? data?.instruments ?? (Array.isArray(data) ? data : []);
    const routes = data?.d?.routes ?? data?.routes ?? [];
    instrumentsListCache.set(listKey, { instruments, routes, cachedAt: Date.now() });
    return { instruments, routes };
  }

  async getInstruments(): Promise<any[]> {
    try {
      return (await this.fetchInstrumentsPayload()).instruments;
    } catch (error) {
      console.error('TradeLocker get instruments error:', error);
      throw error;
    }
  }

  /**
   * Every order the app sends is written to tradelocker_trade_logs as
   * action='ORDER' with the calling code path. Some callers (flip trade,
   * copy-trade mirror) never logged their opens, so on 2026-10-19 a GBPUSD
   * position on account 30 could not be traced. 'ORDER' (not 'OPEN') keeps
   * the callers' own OPEN rows from being double-counted. Never throws.
   */
  async placeOrder(order: TradeLockerOrderRequest): Promise<TradeLockerOrderResponse> {
    const caller = (new Error().stack || '').split('\n').slice(2, 4)
      .map((l) => l.trim().replace(/^at\s+/, '').replace(/\s*\(.*\)$/, '').replace(/^async\s+/, '')).filter(Boolean).join(' <- ') || 'unknown';
    const write = (status: string, detail: string) => void (async () => {
      try {
        const c = this.logConn;
        const userId = Number(c?.userId);
        if (!(userId > 0) || !(Number(c?.id) > 0)) return;
        const { pool } = await import('./db');
        await pool.query(
          `INSERT INTO tradelocker_trade_logs (user_id, connection_id, action, symbol, direction, volume, stop_loss, take_profit, status, error_message, created_at)
           VALUES ($1, $2, 'ORDER', $3, $4, $5, $6, $7, $8, $9, now())`,
          [userId, c!.id, order.symbol, String(order.side || '').toUpperCase(), Number(order.quantity) || 0,
           Number(order.stopLoss) > 0 ? order.stopLoss : null, Number(order.takeProfit) > 0 ? order.takeProfit : null,
           status, `ORDER ${order.type} by ${caller} | ${detail}`.slice(0, 1000)],
        );
      } catch (e: any) {
        console.error('[TradeLocker] order log write failed (non-fatal):', e?.message || e);
      }
    })();
    // Rate-limit ban: wait it out (up to TL_FRESH_WAIT_MAX_MS) before sending,
    // and if the order itself draws a 429/1015, wait out the ban and send it
    // once more. A 429 is answered by Cloudflare before the broker sees the
    // request, so the retry cannot double a fill (2026-10-20 USDJPY: account
    // 30's order got a 429 and the trade was missed).
    const waitOutBan = async (): Promise<boolean> => {
      const wait = tlBannedUntil - Date.now();
      if (wait <= 0) return true;
      if (wait > TL_FRESH_WAIT_MAX_MS) return false;
      console.warn(`[TL] order ${order.symbol} waiting ${Math.ceil(wait / 1000)}s for rate-limit ban to clear`);
      await new Promise((r) => setTimeout(r, wait + 250));
      return true;
    };
    try {
      await waitOutBan();
      let res: TradeLockerOrderResponse;
      try {
        res = await this.placeOrderRaw(order);
      } catch (e: any) {
        if (!_tlIsRateLimit(e)) throw e;
        tlBannedUntil = Math.max(tlBannedUntil, Date.now() + TL_BAN_MS);
        write('failed', `RATE LIMITED, retrying after ban: ${String(e?.message || e).slice(0, 120)}`);
        if (!(await waitOutBan())) throw e;
        res = await this.placeOrderRaw(order);
      }
      write(res.status === 'rejected' ? 'failed' : 'executed', `order ${res.orderId || '-'}${res.status === 'rejected' ? ` | REJECTED: ${String(res.message || '').slice(0, 200)}` : ''}`);
      return res;
    } catch (e: any) {
      write('failed', `ERROR: ${String(e?.message || e).slice(0, 200)}`);
      throw e;
    }
  }

  private async placeOrderRaw(order: TradeLockerOrderRequest): Promise<TradeLockerOrderResponse> {
    // ── LAST-LINE DEFENSE: never place an entry order without a stop loss ─────
    // executeMT5SignalOnTradeLocker already blocks this, but guard here too so no
    // future direct caller can send a stopless order to the broker (see the
    // 2026-08-18 NaN-ATR incident). Entry orders only — closes go elsewhere.
    {
      const _sl = Number(order.stopLoss);
      if (!Number.isFinite(_sl) || _sl <= 0) {
        console.error(`[TradeLocker] 🚫 NO-SL BLOCK (placeOrder): ${order.symbol} ${order.side} rejected — invalid stop loss (SL=${order.stopLoss}). Unprotected entry never allowed.`);
        return { orderId: '', status: 'rejected', message: `Blocked: no valid stop loss (SL=${order.stopLoss})` } as TradeLockerOrderResponse;
      }
    }

    await this.ensureAuthenticated();

    // Resolve accNum only if not yet done (avoids redundant round-trips on every order)
    if (!this.accNumResolved || this.accNum === '0') {
      await this.resolveAccNum();
    }

    try {
      console.log('[TradeLocker] Placing order with accNum:', this.accNum, '(type:', typeof this.accNum, ') accountId:', this.accountId);
      console.log('[TradeLocker] Order details:', order);
      
      let tradableInstrumentId: number | null = null;
      let routeId: number | null = null;

      const instCacheKey = `${this.baseUrl}:${this.accountId}:${order.symbol.toUpperCase()}`;
      const cachedInst = instrumentCache.get(instCacheKey);
      if (cachedInst && Date.now() - cachedInst.cachedAt < INSTRUMENT_CACHE_TTL) {
        tradableInstrumentId = cachedInst.tradableInstrumentId;
        routeId = cachedInst.routeId;
        console.log('[TradeLocker] Instrument cache HIT:', order.symbol, '→ id:', tradableInstrumentId, 'route:', routeId);
      } else {
        console.log('[TradeLocker] Instrument cache MISS — fetching instruments (shared cache + 429 backoff)...');
        // Shared cached fetch: one /instruments call per account per TTL, with
        // 429/5xx backoff — so a burst of auto-trade signals can't self-inflict
        // the rate-limit that was failing every order.
        const { instruments, routes } = await this.fetchInstrumentsPayload();

        if (Array.isArray(instruments)) {
          const sym = order.symbol.toUpperCase();
          const symVariants: string[] = [sym];

          const suffixes = ['.pro', 'm', '.m', '.z', '.a', '.b', '.c', '.r', '_raw', '.ecn', '.stp', '.pro+', 'PRO'];
          for (const sfx of suffixes) {
            symVariants.push(sym + sfx.toUpperCase());
            symVariants.push(sym + sfx);
          }

          const strippedSym = sym.replace(/[._]?(PRO|ECN|STP|RAW|M|Z|A|B|C|R)\+?$/i, '');
          if (strippedSym !== sym) symVariants.push(strippedSym);

          const ALIASES: Record<string, string[]> = {
            'XAUUSD': ['GOLD', 'XAU/USD', 'GOLD/USD', 'XAUUSD.PRO', 'XAUUSDPRO'],
            'GOLD':   ['XAUUSD', 'XAU/USD'],
            'XAGUSD': ['SILVER', 'XAG/USD'],
            'SILVER': ['XAGUSD', 'XAG/USD'],
            'USOIL':  ['WTI', 'CRUDE', 'OIL', 'USOUSD'],
            'UKOIL':  ['BRENT', 'BRENTOIL'],
            'NAS100': ['USTEC', 'NDX100', 'NASDAQ100', 'US100', 'NQ100', 'NQ'],
            'US500':  ['SPX500', 'SP500', 'US500', 'SPX'],
            'US30':   ['DJ30', 'WALLST30', 'DJI30', 'WS30'],
            'GER40':  ['DAX40', 'DE40', 'GER30', 'GER'],
            'UK100':  ['FTSE100', 'UKX'],
            'JP225':  ['JPN225', 'NIKKEI', 'N225'],
          };
          // The table is keyed by canonical name — a caller asking for the
          // S&P as 'SP500' or 'SPX500' (or the Dow as 'WS30') used to match
          // NO row and try only its own name + suffixes, so the order died
          // on brokers naming the instrument differently. Resolve through
          // the canonical symbol and try the full shared variant set.
          const knownAliases = ALIASES[canonicalIndexSymbol(sym)] || ALIASES[sym] || [];
          for (const alias of knownAliases) {
            symVariants.push(alias);
            symVariants.push(alias.replace('/', ''));
          }
          for (const alias of indexSymbolVariants(sym)) {
            if (!knownAliases.includes(alias)) symVariants.push(alias);
          }

          const seen = new Set<string>();
          const uniqueVariants = symVariants.filter(v => { if (seen.has(v)) return false; seen.add(v); return true; });

          console.log('[TradeLocker] Trying symbol variants:', uniqueVariants.slice(0, 10));

          let matchedInstrument: any = null;
          for (const variant of uniqueVariants) {
            const found = instruments.find((inst: any) => {
              const instName = (inst.name || inst.symbol || '').toUpperCase().replace(/\s/g, '');
              const instDesc = (inst.description || inst.fullName || '').toUpperCase().replace(/\s/g, '');
              const v = variant.toUpperCase().replace(/\s/g, '');
              return instName === v || instDesc === v;
            });
            if (found) {
              matchedInstrument = found;
              console.log('[TradeLocker] Matched symbol variant:', variant, '→', found.name, 'tradableInstrumentId:', found.tradableInstrumentId || found.id);
              break;
            }
          }

          if (matchedInstrument) {
            tradableInstrumentId = matchedInstrument.tradableInstrumentId || matchedInstrument.id;

            const instRoutes: any[] = Array.isArray(matchedInstrument.routes) ? matchedInstrument.routes : [];
            console.log('[TradeLocker] Instrument routes:', JSON.stringify(instRoutes));
            if (instRoutes.length > 0) {
              const tradeRoute = instRoutes.find((r: any) => r.type === 'TRADE' || r.name === 'TRADE')
                ?? instRoutes[0];
              routeId = tradeRoute.id;
              console.log('[TradeLocker] Using routeId', routeId, 'from instrument routes');
            }
          }

          if (Array.isArray(instruments) && instruments.length > 0) {
            const sample = instruments.find((i: any) => (i.name || i.symbol || '').toUpperCase().includes(order.symbol.toUpperCase().slice(0, 3))) || instruments[0];
            console.log('[TradeLocker] Sample instrument structure:', JSON.stringify(sample));
          }
        }

        if (!routeId && Array.isArray(routes) && routes.length > 0) {
          const tradeRoute = routes.find((r: any) => r.name === 'TRADE' || r.type === 'TRADE') ?? routes[0];
          routeId = tradeRoute.id;
          console.log('[TradeLocker] Using routeId', routeId, 'from global routes fallback');
        }

        if (!tradableInstrumentId) {
          const availableNames = Array.isArray(instruments)
            ? instruments.slice(0, 30).map((i: any) => i.name || i.symbol).filter(Boolean).join(', ')
            : 'none';
          throw new Error(
            `Instrument not found: ${order.symbol}. Available symbols (first 30): ${availableNames}. ` +
            `Check the Instruments button on your TradeLocker connection to see exact names.`
          );
        }

        if (!routeId) {
          routeId = 1;
          console.warn('[TradeLocker] WARNING: Could not find routeId from instrument or global routes. Defaulting to 1 — may cause "route forbidden".');
        }

        instrumentCache.set(instCacheKey, { tradableInstrumentId, routeId, cachedAt: Date.now() });
        console.log('[TradeLocker] Instrument cached:', order.symbol, '→ id:', tradableInstrumentId, 'route:', routeId);
      }
      
      // Build the order payload per TradeLocker API spec
      // Note: routeId should be numeric from the routes array, but we also try "TRADE" string as fallback
      const orderPayload: any = {
        tradableInstrumentId,
        routeId: routeId || "TRADE",  // Use numeric routeId or string "TRADE" as fallback
        qty: order.quantity,
        side: order.side,
        type: order.type,
        validity: order.type === 'market' ? 'IOC' : 'GTC',
        price: 0,  // Required field - 0 for market orders
      };
      
      // Absolute prices must sit on the instrument's tick grid. Sending the raw
      // plan levels (1.3242466, 1.334682) got "SL price is not valid for the
      // order." on GBPUSD/EURUSD.
      const px = (v: number) => roundToTick(order.symbol, v);

      // Add price for limit and stop orders (override the 0)
      if ((order.type === 'limit' || order.type === 'stop') && order.price) {
        orderPayload.price = px(order.price);
      }

      // Add stop loss if provided
      if (order.stopLoss) {
        orderPayload.stopLoss = px(order.stopLoss);
        orderPayload.stopLossType = 'absolute';
      }

      // Add take profit if provided
      if (order.takeProfit) {
        orderPayload.takeProfit = px(order.takeProfit);
        orderPayload.takeProfitType = 'absolute';
      }
      
      console.log('[TradeLocker] Order payload:', JSON.stringify(orderPayload));
      
      let response: Response | null = null;
      let responseText = '';
      let lastError: Error | null = null;

      // ── Duplicate-order guard ────────────────────────────────────────────
      // A 5xx or a dropped connection does NOT mean the order was refused: the
      // broker may have filled it and only the reply was lost. Blindly resending
      // the same payload (there is no client order id to dedupe on) would open a
      // SECOND live position. So: snapshot the open positions now, and on an
      // ambiguous failure look for a new position before deciding anything.
      // 429 and 401 are rejected before execution and stay safe to retry.
      let preIds: Set<string> | null = null;
      if (order.type === 'market') {
        try { preIds = new Set((await this.getPositionsNormalized()).map(p => p.id)); } catch { preIds = null; }
      }
      const symKey = order.symbol.toUpperCase().replace(/[^A-Z0-9]/g, '');
      const resolveAmbiguous = async (why: string): Promise<any> => {
        if (preIds) {
          try {
            const now = await this.getPositionsNormalized();
            const landed = now.find(p => !preIds!.has(p.id)
              && p.side === order.side
              && (p.symbol.toUpperCase().replace(/[^A-Z0-9]/g, '').startsWith(symKey) || p.symbol === String(tradableInstrumentId)));
            if (landed) {
              console.warn(`[TradeLocker] ${why} — but a new ${order.symbol} ${order.side} position ${landed.id} appeared, so the order DID fill. Not resending.`);
              return { orderId: landed.id, status: 'submitted', filledQuantity: landed.qty, filledPrice: landed.avgPrice, message: `Order filled (confirmed from positions after ${why}; id is the position id)` };
            }
            return null; // verified: nothing landed, a retry is safe
          } catch { /* fall through to "unknown" */ }
        }
        console.error(`[TradeLocker] ${why} — could not verify whether ${order.symbol} filled. NOT retrying, to avoid a duplicate position. Check the account.`);
        return { orderId: '', status: 'rejected', message: `Outcome unknown after ${why} — not retried to avoid a duplicate order. Check the account for an open ${order.symbol} position.` };
      };

      for (let attempt = 0; attempt <= RETRY_DELAYS.length; attempt++) {
        try {
          response = await fetch(`${this.baseUrl}/trade/accounts/${this.accountId}/orders`, {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${this.accessToken}`,
              'Content-Type': 'application/json',
              'accNum': this.accNum,
            },
            body: JSON.stringify(orderPayload),
          });

          responseText = await response.text();
          console.log(`[TradeLocker] Order response (attempt ${attempt + 1}): status=${response.status} body=${responseText.substring(0, 300)}`);

          if (response.ok) break;

          if (response.status === 401 && attempt < RETRY_DELAYS.length) {
            console.log('[TradeLocker] 401 on order — forcing full re-auth before retry...');
            try {
              if (this.onReauthenticate) {
                await this.onReauthenticate();
              } else if (this.refreshToken) {
                const result = await this.refreshAccessToken(this.refreshToken);
                if (this.onTokenRefresh) {
                  this.onTokenRefresh(result.accessToken, result.refreshToken, result.expiresIn);
                }
              }
            } catch (authErr) {
              console.log('[TradeLocker] Re-auth failed during 401 retry:', (authErr as Error).message);
            }
            await new Promise(r => setTimeout(r, RETRY_DELAYS[attempt]));
            continue;
          }

          if (RETRYABLE_STATUSES.has(response.status) && attempt < RETRY_DELAYS.length) {
            console.log(`[TradeLocker] Retryable status ${response.status} — waiting ${RETRY_DELAYS[attempt]}ms before retry ${attempt + 2}...`);
            await new Promise(r => setTimeout(r, RETRY_DELAYS[attempt]));
            if (response.status !== 429) {
              const settled = await resolveAmbiguous(`HTTP ${response.status}`);
              if (settled) return settled;
            }
            continue;
          }

          throw new Error(`Order placement failed: ${response.status} - ${responseText}`);
        } catch (err) {
          lastError = err as Error;
          if (attempt < RETRY_DELAYS.length && !responseText) {
            console.log(`[TradeLocker] Network error on attempt ${attempt + 1}: ${lastError.message} — retrying in ${RETRY_DELAYS[attempt]}ms...`);
            await new Promise(r => setTimeout(r, RETRY_DELAYS[attempt]));
            const settled = await resolveAmbiguous(`network error (${lastError.message})`);
            if (settled) return settled;
            continue;
          }
          throw lastError;
        }
      }

      if (!response || !response.ok) {
        throw lastError || new Error('Order placement failed after retries');
      }

      const data = JSON.parse(responseText);
      
      // Check if TradeLocker returned an error in the structured response
      if (data.s !== 'ok') {
        // Capture as much error detail as possible - TradeLocker uses 'errmsg' field
        const errorDetails = [];
        if (data.errmsg) errorDetails.push(data.errmsg);
        if (data.d?.errmsg) errorDetails.push(data.d.errmsg);
        if (data.d?.message) errorDetails.push(data.d.message);
        if (data.d?.messages && Array.isArray(data.d.messages)) errorDetails.push(...data.d.messages);
        if (data.d?.error) errorDetails.push(data.d.error);
        if (data.d?.errorCode) errorDetails.push(`Code: ${data.d.errorCode}`);
        if (data.message) errorDetails.push(data.message);
        if (data.error) errorDetails.push(data.error);
        
        // If still no error details, include the raw response
        const errorMsg = errorDetails.length > 0 
          ? errorDetails.join(' | ') 
          : `Rejected (status: ${data.s}, raw: ${responseText.substring(0, 200)})`;
        
        console.log('[TradeLocker] Order rejected - Full response:', responseText);
        console.log('[TradeLocker] Parsed error:', errorMsg);
        return {
          orderId: '',
          status: 'rejected',
          message: errorMsg,
        };
      }
      
      // Verify we actually got an orderId back
      const orderId = data.d?.orderId || data.d?.id || data.orderId || data.id;
      if (!orderId) {
        console.log('[TradeLocker] No orderId in response:', data);
        return {
          orderId: '',
          status: 'rejected',
          message: 'No order ID returned - order may not have been placed',
        };
      }
      
      console.log('[TradeLocker] Order successfully placed with orderId:', orderId);
      return {
        orderId: orderId.toString(),
        status: 'submitted',
        filledQuantity: data.d?.filledQty || data.filledQuantity,
        filledPrice: data.d?.avgPrice || data.filledPrice,
        message: 'Order placed successfully',
      };
    } catch (error) {
      console.error('TradeLocker place order error:', error);
      throw error;
    }
  }

  /**
   * Fetch OHLCV candlestick bars for a symbol from TradeLocker.
   * Returns candles in ascending time order (oldest first), same shape as MT5 cache:
   * { t, o, h, l, c, v }
   */
  async getCandlesticks(symbol: string, resolutionMinutes: number = 5, fromTs?: number, toTs?: number): Promise<any[]> {
    await this.ensureAuthenticated();
    await this.resolveAccNum();

    // Resolve tradableInstrumentId + INFO route via instrument lookup.
    // The candle-history endpoint needs the INFO route (barchart feed), NOT the
    // TRADE route used for placing orders — and its params are routeId +
    // tradableInstrumentId + resolution ("5m") + from/to in MILLISECONDS.
    const instCacheKey = `${this.baseUrl}:${this.accountId}:${symbol.toUpperCase()}`;
    let tradableInstrumentId: number | null = null;
    let infoRouteId: number | null = null;
    const cached = instrumentCache.get(instCacheKey);
    if (cached && cached.infoRouteId != null && Date.now() - cached.cachedAt < INSTRUMENT_CACHE_TTL) {
      tradableInstrumentId = cached.tradableInstrumentId;
      infoRouteId = cached.infoRouteId;
    } else {
      // Shared instruments-list cache + 429 backoff — one fetch serves every
      // symbol, so polling many ORB symbols doesn't hammer /instruments into a 429.
      const { instruments } = await this.fetchInstrumentsPayload();
      const sym = symbol.toUpperCase();
      const variants = tlCandleVariants(sym);
      let matched: any = null;
      for (const v of variants) {
        matched = instruments.find((i: any) => (i.name || i.symbol || '').toUpperCase().replace(/\s/g, '') === v.replace(/\s/g, ''));
        if (matched) break;
      }
      if (!matched) throw new Error(`Instrument not found in TradeLocker: ${symbol}`);
      tradableInstrumentId = matched.tradableInstrumentId || matched.id;
      const routes: any[] = Array.isArray(matched.routes) ? matched.routes : [];
      const tradeRouteId = (routes.find((r: any) => r.type === 'TRADE' || r.name === 'TRADE') ?? routes[0])?.id ?? 1;
      infoRouteId = (routes.find((r: any) => r.type === 'INFO' || r.name === 'INFO') ?? routes[0])?.id ?? tradeRouteId;
      instrumentCache.set(instCacheKey, { tradableInstrumentId: tradableInstrumentId!, routeId: tradeRouteId, infoRouteId: infoRouteId!, cachedAt: Date.now() });
    }

    // TL resolution: "1m","5m","15m","30m","1h","4h","1D"
    const resolution = resolutionMinutes >= 1440 ? '1D'
      : resolutionMinutes >= 60 ? String(resolutionMinutes / 60) + 'h'
      : String(resolutionMinutes) + 'm';
    const nowMs = Date.now();
    const fromMs = fromTs != null ? fromTs * 1000 : (nowMs - 86400_000); // fromTs is in seconds; default last 24h
    const toMs = toTs != null ? toTs * 1000 : nowMs;

    const url = `${this.baseUrl}/trade/history` +
      `?routeId=${infoRouteId}&tradableInstrumentId=${tradableInstrumentId}&resolution=${resolution}&from=${fromMs}&to=${toMs}`;

    // Retry on 429 — the ORB page polls several symbols, so bursts can trip the
    // broker's per-request rate limit; a short backoff clears it.
    let histResp: Response | null = null;
    const backoffs = [400, 900];
    for (let attempt = 0; ; attempt++) {
      histResp = await fetch(url, {
        headers: { 'Authorization': `Bearer ${this.accessToken}`, 'Content-Type': 'application/json', 'accNum': this.accNum },
      });
      if (histResp.status !== 429 || attempt >= backoffs.length) break;
      await new Promise(r => setTimeout(r, backoffs[attempt]));
    }
    if (!histResp.ok) {
      const txt = await histResp.text();
      throw new Error(`TradeLocker history error: ${histResp.status} — ${txt}`);
    }
    const histData = await histResp.json();

    // TradeLocker returns { d: { barDetails: [{ t, o, h, l, c, v }] } } (ms timestamps, ascending).
    // CONTRACT: returned bars carry `t` in epoch SECONDS — the unit every
    // consumer in this codebase assumes (the MT5 EA cache, the ORB state
    // builder's `getNYTime(c.t * 1000)`, the ORB page). TradeLocker's raw
    // `t` is milliseconds; passing it through untouched put every bar in
    // the year ~57000, so day-matching consumers (ORB above all) silently
    // saw "no candles today" and index ORB never fired on TradeLocker-fed
    // accounts. toEpochSeconds converts by magnitude, so this stays right
    // even if the broker ever changes units.
    const bars: any[] = histData.d?.barDetails || histData.d?.bars || histData.barDetails || histData.bars || [];
    return bars.map((b: any) => ({
      t: toEpochSeconds(b.t ?? b.time ?? b.timestamp ?? 0),
      o: b.o ?? b.open  ?? 0,
      h: b.h ?? b.high  ?? 0,
      l: b.l ?? b.low   ?? 0,
      c: b.c ?? b.close ?? 0,
      v: b.v ?? b.volume ?? 0,
    })).sort((a, b) => a.t - b.t);
  }

  async closePosition(positionId: string): Promise<TradeLockerOrderResponse> {
    await this.ensureAuthenticated();

    try {
      const response = await fetch(`${this.baseUrl}/trade/accounts/${this.accountId}/positions/${positionId}/close`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json',
          'accNum': this.accNum,
        },
      });

      if (!response.ok) {
        const errorText = await response.text();
        throw new Error(`Position close failed: ${response.status} - ${errorText}`);
      }

      // TradeLocker returns HTTP 200 with { s: 'error', errmsg } for logical
      // rejections — same as placeOrder, a body check is required or a
      // broker-rejected close gets reported back as a successful close.
      const data = await response.json();
      if (data.s && data.s !== 'ok') {
        throw new Error(`Position close rejected by broker: ${data.errmsg || JSON.stringify(data)}`);
      }
      return {
        orderId: data.orderId || positionId,
        status: 'closed',
        message: data.message,
      };
    } catch (error) {
      console.error('TradeLocker close position error:', error);
      throw error;
    }
  }

  // Approximate $ value per unit of price movement per 1.0 qty — TradeLocker's
  // order/position endpoints report raw price levels, not realized $ P&L, so
  // this is needed to convert (exit - entry) * qty into an actual dollar
  // figure. Not exact (real pip/point values vary by broker/instrument
  // spec), but far closer than treating a JPY-pair price difference or a
  // 0.00001-precision FX price as if it were already in dollars.
  /**
   * Strip broker decoration so symbol tests actually match. White-labels ship
   * the same instrument as `EURUSD`, `EUR/USD`, `EURUSD.PRO`, `EURUSD-ECN`,
   * `EURUSD_raw` … Previously an undecorated-only comparison meant `XAUUSD.PRO`
   * missed the gold branch and fell through to multiplier 1 (100x understated,
   * audited 2026-09-18: 4 live rows booked at $7.07 instead of ~$707).
   */
  static normalizeSymbol(symbol: string): string {
    return String(symbol ?? '')
      .toUpperCase()
      .split('.')[0]                 // drop .PRO / .RAW / .ECN suffixes
      .replace(/[^A-Z0-9]/g, '');    // drop / _ - and spaces
  }

  /**
   * Contract size: units of the BASE asset per 1.0 of reported qty. This is the
   * `(exit - entry) * qty * size` term only — it yields a figure in the QUOTE
   * currency, which `quoteToUsd` then converts. Keeping the two concerns apart
   * is deliberate: the old single "multiplier" tried to do both at once and got
   * both wrong for non-USD-quoted instruments.
   *
   * Previous bug (fixed 2026-09-19): the crypto/index line read
   *   `if (s.includes('BTC') || s.includes('ETH') || /^[A-Z]{2,5}USD$/.test(s) === false) return 1;`
   * which returned BEFORE the 6-char FX line for every pair NOT ending in USD.
   * EURGBP/AUDCAD/GBPCHF etc. were therefore booked at multiplier 1 — i.e. a
   * ~100,000x understatement. Confirmed live: 7 AUDCAD rows booked at
   * -$0.0008 total, which the sync then dropped as "zero P&L = not closed",
   * leaving them PENDING forever.
   */
  static contractSize(symbol: string): number {
    const s = TradeLockerService.normalizeSymbol(symbol);
    if (s.startsWith('XAU') || s === 'GOLD') return 100;    // gold: 100 oz/lot
    if (s.startsWith('XAG') || s === 'SILVER') return 5000; // silver: 5000 oz/lot
    if (s.startsWith('XPT') || s.startsWith('XPD')) return 100;
    // Crypto: quoted per coin, qty is already in coins.
    if (/^(BTC|ETH|LTC|XRP|BCH|ADA|SOL|DOGE|DOT|ETC|LINK)/.test(s)) return 1;
    // Standard FX: exactly 6 alpha chars (majors, minors AND crosses).
    if (/^[A-Z]{6}$/.test(s)) return 100000;
    return 1; // indices, CFDs, unknown/unmapped instrument ids
  }

  /**
   * Fetch filled/closed orders from TradeLocker's actual order-history
   * endpoint. TradeLocker returns rows as plain arrays whose column order is
   * defined by /trade/config's ordersHistoryConfig — NOT named-field
   * objects — so column order is resolved dynamically (same pattern
   * getPositionsNormalized already uses for /positions) rather than reading
   * row.symbol/row.profit directly, which always returned undefined/blank.
   * Returns normalised array: { id, symbol, side, qty, avgPrice, status, createdDate, positionId }
   */
  async getFilledOrders(fromTs?: number): Promise<any[]> {
    await this.ensureAuthenticated();
    try {
      const columns = await this.resolveColumns('ordersHistoryConfig');
      const idx = (name: string) => columns.indexOf(name.toLowerCase());
      const iId = idx('id'), iInst = idx('tradableInstrumentId'), iSide = idx('side'),
        iQty = idx('qty'), iAvg = idx('avgPrice'), iStatus = idx('status'),
        iCreated = idx('createdDate'), iPosId = idx('positionId');

      // Pass an explicit from/to window so the broker returns the full range
      // instead of its (small) default page — without this, closed trades older
      // than the default window were permanently unreachable. TradeLocker expects
      // epoch milliseconds. Default to a 90-day lookback when no fromTs is given.
      const toMs = Date.now();
      const fromMs = fromTs ? fromTs * 1000 : toMs - 90 * 24 * 60 * 60 * 1000;
      const histUrl = `${this.baseUrl}/trade/accounts/${this.accountId}/ordersHistory?from=${fromMs}&to=${toMs}`;
      // Retry transient failures like every other method in this file, then FAIL
      // LOUDLY. This used to be a bare `if (!response.ok) return [];` — no retry,
      // no signal — so a single 429 was indistinguishable from "this account has
      // no closed trades". That falsy result flowed into
      // rebuildDailyLedgerFromClosedTrades, which DELETEs before it inserts, and
      // erased a connection's entire prop-firm history (happened for real on
      // 2026-09-18, conn 31, 13 days wiped). "I could not read" must never be
      // returned as "there is nothing here".
      let response: Response | null = null;
      for (let attempt = 0; attempt <= RETRY_DELAYS.length; attempt++) {
        response = await fetch(histUrl, {
          method: 'GET',
          headers: { 'Authorization': `Bearer ${this.accessToken}`, 'Content-Type': 'application/json', 'accNum': this.accNum },
        });
        if (response.ok) break;
        if (!RETRYABLE_STATUSES.has(response.status) || attempt === RETRY_DELAYS.length) break;
        console.warn(`[TradeLocker] ordersHistory ${response.status} — retry ${attempt + 1}/${RETRY_DELAYS.length}`);
        await new Promise(r => setTimeout(r, RETRY_DELAYS[attempt]));
      }
      if (!response || !response.ok) {
        throw new TradeLockerReadError(
          `ordersHistory read failed (${response?.status ?? 'no response'}) — refusing to report an empty fill history`,
          response?.status,
        );
      }
      const data = await response.json();
      const rows: any[] = data?.d?.ordersHistory || data?.ordersHistory || [];

      const instruments = await this.getInstruments().catch(() => [] as any[]);
      const instMap = new Map<string, string>();
      for (const inst of instruments) {
        const id = String((inst as any).tradableInstrumentId ?? (inst as any).id ?? '');
        if (id) instMap.set(id, (inst as any).name || (inst as any).symbol || id);
      }

      return rows
        .map((row: any[]) => {
          const instId = iInst >= 0 ? String(row[iInst]) : '';
          const createdMs = iCreated >= 0 ? Number(row[iCreated]) : 0;
          return {
            id: iId >= 0 ? String(row[iId]) : '',
            symbol: instMap.get(instId) || instId,
            side: iSide >= 0 ? String(row[iSide]).toLowerCase() : '',
            qty: iQty >= 0 ? parseFloat(row[iQty]) || 0 : 0,
            avgPrice: iAvg >= 0 ? parseFloat(row[iAvg]) || 0 : 0,
            status: iStatus >= 0 ? String(row[iStatus]) : '',
            closeTime: createdMs ? new Date(createdMs).toISOString() : null,
            positionId: iPosId >= 0 ? String(row[iPosId]) : '',
          };
        })
        // Case-insensitive: white-label brokers report 'filled'/'FILLED'/'Executed'
        .filter((o: any) => /^(filled|executed)$/i.test(o.status))
        .filter((o: any) => {
          if (!fromTs || !o.closeTime) return true;
          return new Date(o.closeTime).getTime() >= fromTs * 1000;
        });
    } catch (err) {
      // A failed READ must propagate — returning [] here would once again make
      // "could not reach the broker" look identical to "no trades exist", which
      // is the exact conflation that wiped a ledger.
      if (err instanceof TradeLockerReadError) throw err;
      console.error('[TradeLocker] getFilledOrders error:', (err as Error).message);
      return [];
    }
  }

  /**
   * Pairs each position's entry and exit fills (matched by positionId) to
   * compute realized P&L per closed trade — TradeLocker's order/position
   * data reports price levels, not a ready-made "profit" field, so this
   * does the pairing + $ conversion that server/routes.ts's outcome-sync
   * previously assumed already existed on each row (it never did — every
   * synced "trade" silently had profit=0 and got skipped).
   * Returns: { id, symbol, side, qty, profit, openPrice, closePrice, closeTime }[]
   * — one entry per CLOSED position (positions with only one fill, i.e.
   * still open, are excluded).
   */
  /** Position ids currently OPEN at the broker, or null when the open book
   *  could not be read. Null is meaningful: callers must NOT treat "couldn't
   *  read" as "nothing is open", or every position would look closed. */
  private async getOpenPositionIds(): Promise<Set<string> | null> {
    // Retry on transient failures (TradeLocker 429s this endpoint readily). This
    // matters: a null result silently degrades close-detection back to the old
    // broken time guard, so it's worth a couple of retries before giving up.
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const raw = await this.getPositions();
        if (!Array.isArray(raw)) return null;
        const ids = new Set<string>();
        for (const p of raw) {
          const id = Array.isArray(p) ? p[0] : (p?.id ?? p?.positionId);
          if (id != null && String(id).length > 0) ids.add(String(id));
        }
        return ids;
      } catch (e: any) {
        const transient = /429|rate.?limit|timeout|ECONN|502|503|504/i.test(e?.message || '');
        if (!transient || attempt === 2) {
          console.warn(`[TradeLocker] open-book read failed (${e?.message}) — close detection falls back to the conservative time guard for this pass.`);
          return null;
        }
        await new Promise(r => setTimeout(r, 1000 * (attempt + 1)));
      }
    }
    return null;
  }

  async getClosedTradesWithPnl(fromTs?: number): Promise<any[]> {
    // Whether a position is closed is decided by the broker's OPEN BOOK, not by
    // timestamps (see the guard below for why).
    const openIds = await this.getOpenPositionIds();
    const fills = await this.getFilledOrders(fromTs ? fromTs - 30 * 24 * 3600 : undefined); // widen so entry legs older than fromTs still pair correctly
    const byPosition = new Map<string, any[]>();
    for (const f of fills) {
      // Harvest USD/JPY prices as we go — these are the rates used to convert
      // any JPY-cross P&L below, matched nearest-in-time to each close.
      if (TradeLockerService.normalizeSymbol(f.symbol) === 'USDJPY' && Number(f.avgPrice) > 0) {
        noteUsdJpyObservation(new Date(f.closeTime).getTime(), Number(f.avgPrice));
      }
      if (!f.positionId) continue;
      if (!byPosition.has(f.positionId)) byPosition.set(f.positionId, []);
      byPosition.get(f.positionId)!.push(f);
    }
    const closed: any[] = [];
    for (const [positionId, legs] of Array.from(byPosition)) {
      if (legs.length < 2) continue; // only one fill recorded = still open
      legs.sort((a: any, b: any) => new Date(a.closeTime).getTime() - new Date(b.closeTime).getTime());

      // A position is only CLOSED when its fills OFFSET — i.e. there are both buy
      // AND sell fills that net the size back toward flat. Previously ANY position
      // with ≥2 fills was treated as closed and legs[0] vs legs[last] were paired
      // regardless of side, so two same-side PARTIAL ENTRY fills (or entry+modify)
      // were mis-read as an open+close → a still-open position got booked as a
      // (usually tiny) LOSS. Require genuine offset before booking a close.
      const buys = legs.filter((l: any) => String(l.side).toLowerCase() === 'buy');
      const sells = legs.filter((l: any) => String(l.side).toLowerCase() === 'sell');
      if (buys.length === 0 || sells.length === 0) continue; // one-directional = still open
      const sumQty = (arr: any[]) => arr.reduce((s, l) => s + (Number(l.qty) || 0), 0);
      const wAvg = (arr: any[]) => { const q = sumQty(arr); return q > 0 ? arr.reduce((s, l) => s + Number(l.avgPrice) * (Number(l.qty) || 0), 0) / q : 0; };
      const buyQty = sumQty(buys), sellQty = sumQty(sells);
      const closedQty = Math.min(buyQty, sellQty);
      if (!(closedQty > 0)) continue;

      const direction = String(legs[0].side).toLowerCase(); // opening side = earliest fill
      const buyAvg = wAvg(buys), sellAvg = wAvg(sells);
      const openAvg = direction === 'buy' ? buyAvg : sellAvg;
      const exitAvg = direction === 'buy' ? sellAvg : buyAvg;
      const priceDiff = direction === 'buy' ? (exitAvg - openAvg) : (openAvg - exitAvg);
      const closingLegs = direction === 'buy' ? sells : buys;
      const closeTime = closingLegs[closingLegs.length - 1]?.closeTime || legs[legs.length - 1].closeTime;
      // GUARD — is this position actually closed?
      //
      // The problem being solved: when a position opens, TradeLocker records its
      // protective SL/TP under the SAME positionId, so a still-OPEN trade shows a
      // buy+sell pair that the offset check alone reads as closed (the phantom
      // close). The original fix skipped any "close" landing within 60s of the
      // open, on the assumption that timestamp proximity means artifact.
      //
      // That assumption is WRONG on these accounts: TradeLocker stamps these fills
      // with the ORDER PLACEMENT time, not the execution time, so a trade that ran
      // for hours still reports entry and exit ~0.01–0.7s apart (the gap is even
      // constant per account: 0.01s, 0.19s, 0.45s). The guard therefore discarded
      // GENUINE closes — audited 2026-09-18: 63 real closed positions worth
      // -$1,785.62 were silently dropped, left PENDING forever, never recorded,
      // never fed to the brain, never in the consistency ledger.
      //
      // Correct test: a position is closed iff the broker's OPEN BOOK no longer
      // lists it. That's immune to timestamp quirks and still rejects the phantom
      // (an open position with resting SL/TP IS in the open book, so it's skipped).
      // Fail-safe: if the open book couldn't be read (openIds === null) we fall
      // back to the old conservative time guard rather than risk booking phantom
      // closes for every position at once.
      const openMs = new Date(legs[0].closeTime).getTime();
      const closeMs = new Date(closeTime).getTime();
      if (openIds) {
        if (openIds.has(String(positionId))) continue; // still open at the broker
      } else if (isFinite(openMs) && isFinite(closeMs) && (closeMs - openMs) < 60_000) {
        continue; // open book unavailable — stay conservative
      }
      if (fromTs && closeMs < fromTs * 1000) continue;

      // P&L = price move x qty x contract size, expressed in the QUOTE currency,
      // then converted to USD.
      //
      // Previous bug (fixed 2026-09-19): the JPY branch divided by `exitAvg`, the
      // traded pair's OWN rate. That is only correct for USDJPY, where exitAvg IS
      // USD/JPY. For a JPY CROSS it divides by the wrong number entirely — GBPJPY
      // (~190) instead of USD/JPY (~147) understated every GBPJPY result by ~23%.
      // Audited 2026-09-19: 286 GBPJPY rows booked -$13,310 against a true
      // ~-$17,204. The correct divisor is always USD/JPY.
      const _symN = TradeLockerService.normalizeSymbol(legs[0].symbol);
      const _quote = /^[A-Z]{6}$/.test(_symN) ? _symN.slice(3) : 'USD';
      let _quoteToUsd = 1;
      if (_quote === 'JPY') {
        const _usdJpy = _symN === 'USDJPY' && exitAvg > 0
          ? exitAvg                               // the pair's own rate IS USD/JPY
          : usdJpyAt(new Date(closeTime).getTime());
        _quoteToUsd = _usdJpy > 0 ? 1 / _usdJpy : 0;
      } else if (_quote !== 'USD' && /^[A-Z]{6}$/.test(_symN)) {
        // Non-USD, non-JPY quote (EURGBP, AUDCAD, GBPCHF...). We have no rate for
        // these, and guessing silently is what produced the multiplier-1 bug.
        // Mark the row so callers can see the figure is unconverted rather than
        // publishing a confidently wrong number.
        _quoteToUsd = 1;
      }
      const profit = priceDiff * closedQty * TradeLockerService.contractSize(legs[0].symbol) * _quoteToUsd;
      const _fxConverted = _quote === 'USD' || _quote === 'JPY' ? true : !/^[A-Z]{6}$/.test(_symN);
      closed.push({
        id: legs[legs.length - 1].id, positionId, symbol: legs[0].symbol, side: direction,
        qty: closedQty, profit, openPrice: openAvg, closePrice: exitAvg,
        openTime: legs[0].closeTime, closeTime,
        quoteCurrency: _quote,
        // false => `profit` is in quoteCurrency, NOT USD (no rate available).
        usdConverted: _fxConverted,
      });
    }
    return closed;
  }

  /**
   * Fetch CLOSED positions (realized P&L) — now backed by the same
   * ordersHistory + position-pairing logic as getClosedTradesWithPnl,
   * shaped to match this method's original consumer expectations.
   */
  async getClosedPositions(fromTs?: number): Promise<any[]> {
    const closed = await this.getClosedTradesWithPnl(fromTs);
    // openPrice/closePrice were dropped here even though getClosedTradesWithPnl
    // computes both. The sync layer therefore had no exit price to record, which
    // is why every tradelocker_auto row has exit_price NULL — and with
    // TradeLocker P&L being RECONSTRUCTED from fills rather than given by the
    // broker, no exit price means a booked profit cannot be audited afterwards.
    return closed.map(c => ({ id: c.id, positionId: c.positionId, symbol: c.symbol, side: c.side, profit: c.profit, closeTime: c.closeTime, qty: c.qty, openPrice: c.openPrice, closePrice: c.closePrice }));
  }

  /**
   * Working (unfilled) orders on this account. Rows are arrays ordered by
   * /trade/config ordersConfig; falls back to the layout seen live on
   * 2026-10-30: [id, instId, routeId, qty, side, type, status, …, createdDate@13].
   */
  async getPendingOrders(): Promise<Array<{ id: string; side: string; type: string; status: string; qty: number; createdMs: number }>> {
    await this.ensureAuthenticated();
    const cols = await this.resolveColumns('ordersConfig');
    const at = (name: string, fb: number) => { const i = cols.indexOf(name); return i >= 0 ? i : fb; };
    const iId = at('id', 0), iQty = at('qty', 3), iSide = at('side', 4), iType = at('type', 5), iStatus = at('status', 6), iCreated = at('createddate', 13);
    const r = await fetch(`${this.baseUrl}/trade/accounts/${this.accountId}/orders`, {
      headers: { 'Authorization': `Bearer ${this.accessToken}`, 'accNum': this.accNum },
    });
    if (!r.ok) throw new Error(`Failed to get orders: ${r.status}`);
    const j: any = await r.json();
    const rows: any[] = j?.d?.orders || j?.orders || [];
    return rows.map((row: any[]) => ({
      id: String(row[iId]), side: String(row[iSide] || '').toLowerCase(), type: String(row[iType] || '').toLowerCase(),
      status: String(row[iStatus] || ''), qty: parseFloat(row[iQty]) || 0, createdMs: Number(row[iCreated]) || 0,
    }));
  }

  /** Cancel a working order (DELETE /trade/orders/{id}). Verified live 2026-10-30. */
  async cancelOrder(orderId: string): Promise<{ success: boolean; error?: string }> {
    await this.ensureAuthenticated();
    const r = await fetch(`${this.baseUrl}/trade/orders/${encodeURIComponent(orderId)}`, {
      method: 'DELETE', headers: { 'Authorization': `Bearer ${this.accessToken}`, 'accNum': this.accNum },
    });
    const body = await r.text().catch(() => '');
    this.invalidateReadCache();
    return r.ok ? { success: true } : { success: false, error: `${r.status} ${body.slice(0, 200)}` };
  }

  async getPositions(opts?: { fresh?: boolean }): Promise<any[]> {
    return tlSharedRead(`pos:${this.baseUrl}:${this.accountId}`, () => this._getPositionsRaw(), !!opts?.fresh);
  }

  /** Drop this account's cached positions/balance (after an order or close). */
  invalidateReadCache() {
    tlReadCache.delete(`pos:${this.baseUrl}:${this.accountId}`);
    tlReadCache.delete(`acct:${this.baseUrl}:${this.accountId}`);
  }

  private async _getPositionsRaw(): Promise<any[]> {
    await this.ensureAuthenticated();

    try {
      const response = await fetch(`${this.baseUrl}/trade/accounts/${this.accountId}/positions`, {
        method: 'GET',
        headers: {
          'Authorization': `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json',
          'accNum': this.accNum,
        },
      });

      if (!response.ok) {
        throw new Error(`Failed to get positions: ${response.status}`);
      }

      const data = await response.json();
      return Array.isArray(data) ? data : (data?.d?.positions || data?.positions || []);
    } catch (error) {
      console.error('TradeLocker get positions error:', error);
      throw error;
    }
  }

  // Normalized open positions — handles BOTH response shapes TradeLocker uses:
  // object rows (named fields) and column-array rows (order defined by
  // /trade/config's positionsConfig). Also maps tradableInstrumentId → symbol
  // via the instruments list so the UI can show real pair names.
  async getPositionsNormalized(opts?: { fresh?: boolean }): Promise<Array<{
    id: string; symbol: string; instrumentId?: string; side: string; qty: number;
    avgPrice: number; unrealizedPl: number; openDate?: string;
    stopLoss?: number; takeProfit?: number;
  }>> {
    const raw = await this.getPositions(opts);
    if (!raw || raw.length === 0) return [];

    // Build instrument id → name map (cached instruments fetch)
    let instMap = new Map<string, string>();
    try {
      const instruments = await this.getInstruments();
      for (const inst of instruments) {
        const id = String(inst.tradableInstrumentId ?? inst.id ?? '');
        if (id) instMap.set(id, inst.name || inst.symbol || id);
      }
    } catch { /* symbol names degrade to instrument ids */ }

    const norm = (v: any) => parseFloat(v) || 0;
    // TradeLocker sends openDate as epoch-ms, often as a numeric STRING.
    // new Date("1728659220000") is Invalid Date, which silently disabled every
    // open-time check downstream (the XAUUSD minimum hold among them).
    const toIsoDate = (v: any): string | undefined => {
      if (v == null || v === '') return undefined;
      const n = typeof v === 'number' ? v : (/^\d+(\.\d+)?$/.test(String(v).trim()) ? Number(v) : NaN);
      const ms = Number.isFinite(n) ? (n < 1e12 ? n * 1000 : n) : new Date(String(v)).getTime();
      return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : undefined;
    };
    /**
     * A stop/target must be within a plausible distance of the entry. Returns
     * undefined for anything that clearly is not a price, so a bad read shows up
     * as "no stop recorded" rather than as a stop that can never be hit.
     */
    const sanePrice = (v: number, ref: number): number | undefined => {
      if (!(v > 0)) return undefined;
      if (!(ref > 0)) return v < 1e7 ? v : undefined;
      const ratio = v / ref;
      return (ratio > 0.2 && ratio < 5) ? v : undefined;
    };

    if (!Array.isArray(raw[0])) {
      // Object rows
      return raw.map((p: any) => ({
        id: String(p.id ?? p.positionId ?? ''),
        symbol: p.s || p.symbol || instMap.get(String(p.tradableInstrumentId ?? '')) || String(p.tradableInstrumentId ?? ''),
        instrumentId: p.tradableInstrumentId != null ? String(p.tradableInstrumentId) : undefined,
        side: (p.side || '').toString().toLowerCase(),
        qty: norm(p.qty),
        avgPrice: norm(p.avgPrice ?? p.openPrice ?? p.price),
        unrealizedPl: norm(p.unrealizedPl ?? p.unrealizedPnL ?? p.uPnL ?? p.pl),
        openDate: toIsoDate(p.openDate || p.createdDate),
        stopLoss: sanePrice(norm(p.stopLoss ?? p.sl ?? p.stopLossPrice), norm(p.avgPrice ?? p.openPrice ?? p.price)),
        takeProfit: sanePrice(norm(p.takeProfit ?? p.tp ?? p.takeProfitPrice), norm(p.avgPrice ?? p.openPrice ?? p.price)),
      }));
    }

    // Column-array rows — resolve column order from /trade/config positionsConfig
    let columns: string[] = [];
    try {
      await this.ensureAuthenticated();
      const cfgRes = await fetch(`${this.baseUrl}/trade/config`, {
        method: 'GET',
        headers: { 'Authorization': `Bearer ${this.accessToken}`, 'Content-Type': 'application/json', 'accNum': this.accNum },
        signal: AbortSignal.timeout(10000),
      });
      if (cfgRes.ok) {
        const cfg = await cfgRes.json();
        const cols = cfg?.d?.positionsConfig?.columns || cfg?.positionsConfig?.columns || [];
        columns = cols.map((c: any) => String(c.id || c.name || '').toLowerCase());
      }
    } catch { /* fall through to positional defaults below */ }

    // Prefer an EXACT column-name match before falling back to substring —
    // "id"/"pl" are short enough to false-positive-match unrelated columns
    // (e.g. "tradableInstrumentId" contains "id"; some brokers' schemas have
    // a "templateId"/"replacedById"-style field containing "pl"), which was
    // silently mis-mapping unrealizedPl to a position/order ID value instead
    // of the actual P&L figure.
    const idx = (candidates: string[]) => {
      for (const k of candidates) {
        const exact = columns.indexOf(k);
        if (exact >= 0) return exact;
      }
      return columns.findIndex(c => candidates.some(k => c.includes(k)));
    };
    const iId = idx(['id']);
    const iInst = idx(['tradableinstrumentid', 'tradableinstrument']);
    const iSide = idx(['side']);
    const iQty = idx(['qty', 'quantity']);
    const iAvg = idx(['avgprice', 'openprice', 'price']);
    const iPl = idx(['unrealizedpl', 'unrealizedpnl', 'pnl', 'pl']);
    const iDate = idx(['opendate', 'date']);
    // Never match an *Id column. TradeLocker's positions schema carries
    // `stopLossId`/`takeProfitId` — the IDs of the protective ORDERS — alongside
    // (or instead of) the price columns, and the substring fallback matched
    // those first. The result was a recorded stop of 288230376151711744 on a
    // pair trading at 1.34: three constants, one per account, on 100% of
    // tradelocker_auto rows since 2026-07-13. Anything reading stop_loss —
    // risk sizing, R-multiples, the position monitor — was reading an order id.
    const idxPrice = (candidates: string[]) => {
      for (const k of candidates) {
        const exact = columns.indexOf(k);
        if (exact >= 0) return exact;
      }
      return columns.findIndex(c => !c.endsWith('id') && candidates.some(k => c.includes(k)));
    };
    const iSl = idxPrice(['stoploss', 'stoplossprice', 'sl']);
    const iTp = idxPrice(['takeprofit', 'takeprofitprice', 'tp']);

    return raw.map((row: any[]) => {
      const instId = iInst >= 0 ? String(row[iInst]) : '';
      return {
        id: iId >= 0 ? String(row[iId]) : '',
        symbol: instMap.get(instId) || instId,
        instrumentId: instId || undefined,
        side: iSide >= 0 ? String(row[iSide]).toLowerCase() : '',
        qty: iQty >= 0 ? norm(row[iQty]) : 0,
        avgPrice: iAvg >= 0 ? norm(row[iAvg]) : 0,
        unrealizedPl: iPl >= 0 ? norm(row[iPl]) : 0,
        openDate: iDate >= 0 ? toIsoDate(row[iDate]) : undefined,
        // Second line of defence, independent of column naming: a protective
        // level sits near the entry. Anything orders of magnitude away is an id
        // or a sentinel, not a price, and must not be recorded as protection.
        stopLoss: sanePrice(iSl >= 0 ? norm(row[iSl]) : 0, iAvg >= 0 ? norm(row[iAvg]) : 0),
        takeProfit: sanePrice(iTp >= 0 ? norm(row[iTp]) : 0, iAvg >= 0 ? norm(row[iAvg]) : 0),
      };
    });
  }

  /** Connection this service belongs to (set by getOrCreateService) — used to log modifies. */
  logConn?: { id?: number; userId?: number } | null;

  /**
   * Every stop/target change the server makes is persisted (action='MODIFY'),
   * so a broker close at a moved stop can be explained afterwards. The caller
   * is taken from the stack, so trail, profit lock, re-anchor, AI management
   * and copy-trade changes are all captured without touching each call site.
   */
  async modifyPosition(
    positionId: string,
    stopLoss?: number,
    takeProfit?: number
  ): Promise<{ success: boolean; error?: string }> {
    const caller = (new Error().stack || '').split('\n').slice(2, 4)
      .map((l) => l.trim().replace(/^at\s+/, '').replace(/\s*\(.*\)$/, '').replace(/^async\s+/, '')).filter(Boolean).join(' <- ') || 'unknown';
    // One stop change per position at a time. On 2026-10-20 two stop managers
    // wrote the same GBPUSD stop ~200ms apart (1.33139 then 1.33137); the
    // second write drew a 429 every time. Writes for a position now queue, and
    // a stop within ~1.5 pips of the one we set in the last 60s (same TP) is
    // skipped as a no-op instead of sent.
    const prev = modifyChain.get(positionId) || Promise.resolve();
    let release!: () => void;
    const mine = new Promise<void>((r) => { release = r; });
    const chained = prev.then(() => mine);
    modifyChain.set(positionId, chained);
    await prev;
    try {
      const last = lastStopSet.get(positionId);
      const sl = Number(stopLoss);
      // 30 min, not 60s: on 2026-10-20 the breakeven stop on an AUDUSD sell
      // was re-sent unchanged to 3 accounts every 4–5 min (39 writes in 50
      // min, 10 drew 429s). Only successful writes are remembered, so a stop
      // that failed to set is always retried.
      if (last && sl > 0 && last.sl > 0 && Date.now() - last.at < TL_STOP_DEDUPE_MS
          && (takeProfit == null || takeProfit === last.tp)
          && Math.abs(sl - last.sl) <= stopTolerance(sl)) {
        console.log(`[TradeLocker] modify ${positionId} SL ${sl} skipped — within tolerance of ${last.sl} set ${Math.round((Date.now() - last.at) / 1000)}s ago by ${last.by}`);
        return { success: true };
      }
      const r = await this.modifyPositionInner(positionId, stopLoss, takeProfit, caller);
      if (r.success && sl > 0) lastStopSet.set(positionId, { sl, tp: takeProfit, at: Date.now(), by: caller });
      return r;
    } finally {
      release();
      if (modifyChain.get(positionId) === chained) modifyChain.delete(positionId);
    }
  }

  private async modifyPositionInner(positionId: string, stopLoss: number | undefined, takeProfit: number | undefined, caller: string): Promise<{ success: boolean; error?: string }> {
    const res = await this.modifyPositionRaw(positionId, stopLoss, takeProfit);
    void (async () => {
      try {
        const c = this.logConn;
        const userId = Number(c?.userId);
        if (!(userId > 0) || !(Number(c?.id) > 0)) return; // connection_id is NOT NULL
        const { pool } = await import('./db');
        const msg = `MODIFY by ${caller} | position ${positionId} | SL ${stopLoss ?? '-'} TP ${takeProfit ?? '-'}${res.success ? '' : ` | FAILED: ${String(res.error || '').slice(0, 200)}`}`;
        await pool.query(
          `INSERT INTO tradelocker_trade_logs (user_id, connection_id, action, symbol, direction, volume, stop_loss, take_profit, status, error_message, created_at)
           VALUES ($1, $2, 'MODIFY', '', '', 0, $3, $4, $5, $6, now())`,
          [userId, c?.id ?? null, Number(stopLoss) > 0 ? stopLoss : null, Number(takeProfit) > 0 ? takeProfit : null, res.success ? 'executed' : 'failed', msg.slice(0, 1000)],
        );
      } catch (e: any) {
        console.error('[TradeLocker] modify log write failed (non-fatal):', e?.message || e);
      }
    })();
    return res;
  }

  private async modifyPositionRaw(
    positionId: string,
    stopLoss?: number,
    takeProfit?: number
  ): Promise<{ success: boolean; error?: string }> {
    await this.ensureAuthenticated();

    const body: Record<string, number> = {};
    if (typeof stopLoss === 'number' && stopLoss > 0) body.stopLoss = stopLoss;
    if (typeof takeProfit === 'number' && takeProfit > 0) body.takeProfit = takeProfit;

    if (Object.keys(body).length === 0) {
      return { success: false, error: 'No SL or TP provided to modify' };
    }

    // TradeLocker modify endpoint is PATCH /trade/positions/{id} — NOT nested under
    // /accounts/{accountId} (that path 404s and was the cause of MODIFY failures).
    // Ref: https://public-api.tradelocker.com/reference/modifyposition
    const url = `${this.baseUrl}/trade/positions/${positionId}`;
    console.log(`[TradeLocker Modify] PATCH ${url} | SL=${stopLoss} TP=${takeProfit} accNum=${this.accNum}`);

    // TradeLocker answers some rejections as HTTP 200 with an error BODY
    // (s !== 'ok') — placeOrderRaw and closePosition both parse it for
    // exactly that reason ("a body check is required or a broker-rejected
    // close gets reported back as a successful close"). This method used
    // to trust the HTTP status alone, so a rejected stop move reported
    // success — and modifyPosition then wrote it to lastStopSet, whose
    // 30-min dedupe suppressed the corrective re-send while the position
    // kept its old (or no) stop.
    const checkBody = async (resp: Response, verb: string): Promise<{ success: boolean; error?: string }> => {
      const text = await resp.text().catch(() => '');
      let data: any = null;
      try { data = text ? JSON.parse(text) : null; } catch { /* non-JSON body */ }
      if (data && data.s !== undefined && data.s !== 'ok') {
        const details: string[] = [];
        if (data.errmsg) details.push(String(data.errmsg));
        if (data.d?.errmsg) details.push(String(data.d.errmsg));
        if (data.d?.message) details.push(String(data.d.message));
        if (Array.isArray(data.d?.messages)) details.push(...data.d.messages.map(String));
        if (data.message) details.push(String(data.message));
        const msg = details.length ? details.join(' | ') : `Rejected (status: ${data.s}, raw: ${text.slice(0, 200)})`;
        console.log(`[TradeLocker Modify] ${verb} rejected in body: ${msg}`);
        return { success: false, error: `Modify rejected: ${msg}` };
      }
      console.log(`[TradeLocker Modify] ${verb} success`);
      return { success: true };
    };

    try {
      const response = await fetch(url, {
        method: 'PATCH',
        headers: {
          'Authorization': `Bearer ${this.accessToken}`,
          'Content-Type': 'application/json',
          'accNum': this.accNum,
        },
        body: JSON.stringify(body),
      });

      if (response.status === 405) {
        console.log('[TradeLocker Modify] PATCH not supported, trying PUT');
        const putResponse = await fetch(url, {
          method: 'PUT',
          headers: {
            'Authorization': `Bearer ${this.accessToken}`,
            'Content-Type': 'application/json',
            'accNum': this.accNum,
          },
          body: JSON.stringify(body),
        });
        if (!putResponse.ok) {
          const errText = await putResponse.text();
          console.log(`[TradeLocker Modify] PUT failed: ${putResponse.status} - ${errText}`);
          return { success: false, error: `Modify failed: ${putResponse.status} - ${errText}` };
        }
        return await checkBody(putResponse, 'PUT');
      }

      if (!response.ok) {
        const errText = await response.text();
        console.log(`[TradeLocker Modify] PATCH failed: ${response.status} - ${errText}`);
        return { success: false, error: `Modify failed: ${response.status} - ${errText}` };
      }

      return await checkBody(response, 'PATCH');
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unknown error';
      console.error('[TradeLocker Modify] Exception:', msg);
      return { success: false, error: msg };
    }
  }
}

type TLConnection = {
  email: string;
  encryptedPassword: string;
  serverId: string;
  accountId: string;
  accountType: string;
  accNum?: string | null;
  accessToken?: string | null;
  refreshToken?: string | null;
  tokenExpiresAt?: Date | null;
  id?: number;
};

export async function getOrCreateService(connection: TLConnection): Promise<TradeLockerService> {
  const connId: number | string = connection.id
    || `pending_${connection.accountType}_${connection.accountId}_${connection.accNum || ''}`;
  const cached = serviceCache.get(connId);
  if (cached && Date.now() - cached.createdAt < SERVICE_CACHE_TTL) {
    console.log('[TradeLocker] Reusing cached service for connection', connId);
    cached.service.logConn = { id: connection.id, userId: (connection as any).userId };
    return cached.service;
  }

  const service = new TradeLockerService(
    connection.accountType as 'demo' | 'live',
    connection.accountId,
    connection.serverId,
    connection.accNum || undefined
  );
  service.logConn = { id: connection.id, userId: (connection as any).userId };

  if (typeof connId === 'number') {
    service.onAccountIdCorrected = (accountId) => {
      persistAccountIdCorrection(connId, accountId).catch(() => {});
    };
  }

  const TOKEN_BUFFER = 60 * 1000;
  const hasValidToken = connection.accessToken &&
    connection.tokenExpiresAt &&
    new Date(connection.tokenExpiresAt).getTime() - TOKEN_BUFFER > Date.now();

  if (hasValidToken) {
    console.log('[TradeLocker] Using cached JWT tokens (expires:', connection.tokenExpiresAt, ')');
    service.setTokens(
      connection.accessToken!,
      connection.refreshToken || '',
      new Date(connection.tokenExpiresAt!)
    );
    // accNum resolved by constructor when connection.accNum is set in DB — no extra network call needed.
    // Methods that need accNum (placeOrder, getAccountInfo) call resolveAccNum() lazily if still unresolved.
  } else if (connection.refreshToken && connection.accessToken) {
    console.log('[TradeLocker] Token expired — attempting refresh...');
    try {
      service.setTokens(connection.accessToken, connection.refreshToken);
      const refreshed = await service.refreshAccessToken(connection.refreshToken);
      noteAuthResult(String(connId), null);
      await persistTokens(connection, refreshed.accessToken, refreshed.refreshToken, refreshed.expiresIn, service.getResolvedAccNum());
    } catch (refreshErr) {
      console.log('[TradeLocker] Token refresh failed — falling back to full auth');
      const cooldownMs = isOnAuth429Cooldown(String(connId));
      if (cooldownMs > 0) {
        throw new Error(`TradeLocker login is rate-limited (429) for this account — cooling down for another ${Math.ceil(cooldownMs / 1000)}s before retrying, to avoid making the rate limit worse.`);
      }
      try {
        const password = decryptPassword(connection.encryptedPassword);
        const authResult = await service.authenticate(connection.email, password);
        noteAuthResult(String(connId), null);
        await persistTokens(connection, authResult.accessToken, authResult.refreshToken, authResult.expiresIn, service.getResolvedAccNum());
      } catch (authErr) {
        noteAuthResult(String(connId), authErr);
        throw authErr;
      }
    }
  } else {
    const cooldownMs = isOnAuth429Cooldown(String(connId));
    if (cooldownMs > 0) {
      throw new Error(`TradeLocker login is rate-limited (429) for this account — cooling down for another ${Math.ceil(cooldownMs / 1000)}s before retrying, to avoid making the rate limit worse.`);
    }
    console.log('[TradeLocker] No cached tokens — performing full auth');
    try {
      const password = decryptPassword(connection.encryptedPassword);
      const authResult = await service.authenticate(connection.email, password);
      noteAuthResult(String(connId), null);
      await persistTokens(connection, authResult.accessToken, authResult.refreshToken, authResult.expiresIn, service.getResolvedAccNum());
    } catch (authErr) {
      noteAuthResult(String(connId), authErr);
      throw authErr;
    }
  }

  // After lazy resolveAccNum completes (e.g. on first placeOrder/getAccountInfo), persist the accNum so
  // future constructor calls skip network resolution entirely.
  if (!connection.accNum && connId) {
    const origResolve = service.resolveAccNum.bind(service);
    service.resolveAccNum = async () => {
      const result = await origResolve();
      if (result && result !== '0' && !connection.accNum) {
        persistTokens(connection, connection.accessToken || '', connection.refreshToken || '', 3600, result).catch(() => {});
      }
      return result;
    };
  }

  service.onTokenRefresh = (accessToken, refreshToken, expiresIn) => {
    persistTokens(connection, accessToken, refreshToken, expiresIn, service.getResolvedAccNum()).catch(() => {});
  };

  service.onReauthenticate = async () => {
    const cooldownMs = isOnAuth429Cooldown(String(connId));
    if (cooldownMs > 0) {
      throw new Error(`TradeLocker login is rate-limited (429) for this account — cooling down for another ${Math.ceil(cooldownMs / 1000)}s before retrying.`);
    }
    console.log('[TradeLocker] Full re-authentication triggered via callback');
    try {
      const password = decryptPassword(connection.encryptedPassword);
      const authResult = await service.authenticate(connection.email, password);
      noteAuthResult(String(connId), null);
      await persistTokens(connection, authResult.accessToken, authResult.refreshToken, authResult.expiresIn, service.getResolvedAccNum());
    } catch (authErr) {
      noteAuthResult(String(connId), authErr);
      throw authErr;
    }
  };

  serviceCache.set(connId, { service, createdAt: Date.now() });
  return service;
}

// ── Shared account-value resolver for proportional / risk-% lot sizing ────────
// Returns the TL account's balance AND equity, using a short-TTL cache so trade
// sizing always has a real value (live-fetches if the cache is empty/stale).
// This is the single source of truth both the chart-data path (routes.ts) and
// the live engine (live-trading-engine.ts) use to size copied trades.
const TL_VALUE_TTL = 60 * 1000; // 60s — fresh enough for sizing, light on the API
export async function getTLAccountValue(
  userId: number,
  conn: TLConnection,
): Promise<{ balance: number; equity: number }> {
  const g = global as any;
  g.tlAccountBalances = g.tlAccountBalances || {};
  g.tlAccountBalances[userId] = g.tlAccountBalances[userId] || {};
  g.tlAccountEquity = g.tlAccountEquity || {};
  g.tlAccountEquity[userId] = g.tlAccountEquity[userId] || {};
  g.tlAccountValueAt = g.tlAccountValueAt || {};
  g.tlAccountValueAt[userId] = g.tlAccountValueAt[userId] || {};

  const acctId = conn.accountId;
  const cachedBal = g.tlAccountBalances[userId][acctId];
  const cachedEq  = g.tlAccountEquity[userId][acctId];
  const fetchedAt = g.tlAccountValueAt[userId][acctId] || 0;
  const fresh = Date.now() - fetchedAt < TL_VALUE_TTL;

  if (fresh && typeof cachedBal === 'number' && cachedBal > 0) {
    return { balance: cachedBal, equity: (typeof cachedEq === 'number' && cachedEq > 0) ? cachedEq : cachedBal };
  }

  try {
    const svc = await getOrCreateService(conn);
    const info = await svc.getAccountInfo();
    const bal = info.balance || 0;
    const eq  = info.equity || bal;
    if (bal > 0) {
      g.tlAccountBalances[userId][acctId] = bal;
      g.tlAccountEquity[userId][acctId]   = eq;
      g.tlAccountValueAt[userId][acctId]  = Date.now();
      console.log(`[TL value] ${acctId}: balance=$${bal} equity=$${eq} (live-fetched for sizing)`);
      return { balance: bal, equity: eq };
    }
  } catch (e: any) {
    console.warn(`[TL value] live-fetch failed for ${acctId}:`, e?.message ?? e);
  }
  // Fall back to any stale cache we have. The cache is in-memory and empty
  // after every deploy, so next use the balance the sync last saved to the DB
  // (≤ 3 days old). 2026-10-25 21:40 (Sunday reopen, just after a deploy):
  // both HeroFX reads failed with no cache → 0.01-lot fallback, while
  // account 30 got its full 3.36 lots on the same signal.
  if (!(typeof cachedBal === 'number' && cachedBal > 0)) {
    const _lb = Number((conn as any).lastBalance) || 0;
    const _lbAt = new Date((conn as any).lastBalanceAt ?? 0).getTime();
    if (_lb > 0 && Date.now() - _lbAt < 3 * 86_400_000) {
      console.warn(`[TL value] ${acctId}: live read failed — sizing from last saved balance $${_lb} (${Math.round((Date.now() - _lbAt) / 60000)} min old)`);
      return { balance: _lb, equity: _lb };
    }
  }
  return {
    balance: typeof cachedBal === 'number' ? cachedBal : 0,
    equity:  typeof cachedEq === 'number' ? cachedEq : (typeof cachedBal === 'number' ? cachedBal : 0),
  };
}

async function persistTokens(
  connection: TLConnection,
  accessToken: string,
  refreshToken: string,
  expiresIn: number,
  accNum: string
): Promise<void> {
  if (!connection.id) return;
  try {
    const { storage } = await import('./storage');
    await storage.updateTradelockerConnection(connection.id, {
      accessToken,
      refreshToken,
      tokenExpiresAt: new Date(Date.now() + expiresIn * 1000),
      accNum: accNum !== '0' ? accNum : undefined,
    } as any);
    console.log('[TradeLocker] Persisted tokens to DB for connection', connection.id);
  } catch (e) {
    console.log('[TradeLocker] Could not persist tokens to DB');
  }
}

// Persists an accountId correction from resolveAccNum() (see there) without
// touching tokens — kept separate from persistTokens so a correction fired
// mid-request (e.g. triggered by a 404 retry well after getOrCreateService
// already ran) can never clobber a token that was refreshed more recently.
async function persistAccountIdCorrection(connectionId: number, accountId: string): Promise<void> {
  try {
    const { storage } = await import('./storage');
    await storage.updateTradelockerConnection(connectionId, { accountId } as any);
    console.log('[TradeLocker] Persisted corrected accountId to DB for connection', connectionId, ':', accountId);
  } catch (e) {
    console.log('[TradeLocker] Could not persist accountId correction to DB');
  }
}

export async function warmTradeLockerConnection(connection: TLConnection): Promise<{ success: boolean; error?: string }> {
  try {
    console.log('[TradeLocker Warm] Pre-warming connection for account', connection.accountId);
    await getOrCreateService(connection);
    console.log('[TradeLocker Warm] Connection pre-warmed successfully');
    return { success: true };
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Unknown error';
    console.error('[TradeLocker Warm] Pre-warm failed:', msg);
    return { success: false, error: msg };
  }
}

/**
 * Returns a block reason, or null if the order may go. Three checks:
 *  1. Daily loss: equity vs the first equity seen this UTC day for the account
 *     (persisted in runtime_state). Down ≥ TL_DAILY_LOSS_PCT (default 2%) → no
 *     new entries until 00:00 UTC.
 *  2. One position per pair per account: broker open positions AND the app's
 *     own PENDING result rows. Either showing one → block.
 *  3. Open-lot cap: total open lots on the account + this order must stay
 *     ≤ TL_MAX_OPEN_LOTS (default 6).
 * Set TL_RISK_GUARD_DISABLED=true to bypass (not recommended).
 */
async function tlAccountRiskGuard(service: any, connection: TLConnection, signal: { symbol: string; volume: number }): Promise<{ block?: string; maxVolume?: number; positionIds?: string[] }> {
  if (process.env.TL_RISK_GUARD_DISABLED === 'true') return {};
  const connKey = String((connection as any).id ?? connection.accountId);
  const norm = (s: any) => String(s || '').toUpperCase().split('.')[0].replace(/[^A-Z0-9]/g, '');
  const want = norm(signal.symbol);

  // 1. Daily loss
  let equity: number;
  try {
    const info: any = await guardRead(`acct:${connKey}`, () => service.getAccountInfo({ fresh: true }));
    equity = Number(info?.equity) > 0 ? Number(info.equity) : Number(info?.balance);
    if (!(equity > 0)) return { block: 'account equity unreadable — not trading this account (fail closed)' };
  } catch (e: any) {
    return { block: `account equity unreadable (${e?.message || e}) — not trading this account (fail closed)` };
  }
  const lossPct = Number(process.env.TL_DAILY_LOSS_PCT ?? 2);
  if (lossPct > 0) {
    const day = new Date().toISOString().slice(0, 10);
    const key = `${connKey}:${day}`;
    let start = tlDayStartEquity.get(key);
    if (start == null) {
      // Read THIS key only and fail closed on a read error: treating a failed
      // read as "no baseline" used to overwrite the real day-start with the
      // current (already lower) equity. Insert-if-absent so concurrent first
      // calls can't overwrite each other.
      try {
        const { getRuntimeStateStrict, insertRuntimeStateIfAbsent } = await import('./services/runtime-state');
        const existing = await getRuntimeStateStrict('tl_day_start', key);
        if (Number(existing?.equity) > 0) start = Number(existing.equity);
        else start = Number((await insertRuntimeStateIfAbsent('tl_day_start', key, { equity }))?.equity) || equity;
      } catch (e: any) {
        return { block: `daily-loss baseline unreadable (${e?.message || e}) — not trading this account (fail closed)` };
      }
      tlDayStartEquity.set(key, start!);
    }
    const ddPct = start > 0 ? ((start - equity) / start) * 100 : 0;
    if (ddPct >= lossPct) {
      return { block: `daily loss ${ddPct.toFixed(2)}% ≥ ${lossPct}% (equity $${equity.toFixed(0)} vs day start $${start.toFixed(0)}) — no new trades on this account until 00:00 UTC` };
    }
  }

  // 2 + 3. Open positions
  let positions: any[];
  try {
    // Positions are always read fresh (only the equity read is cached): a
    // cached "flat" list let a second order through after a timed-out fill.
    positions = await guardRead(`pos:${connKey}`, () => service.getPositionsNormalized({ fresh: true }), 0);
  } catch (e: any) {
    return { block: `open positions unreadable (${e?.message || e}) — not trading this account (fail closed)` };
  }
  if (positions.some((p: any) => /^\d+$/.test(String(p.symbol || '')))) {
    return { block: 'open positions show unresolved instrument ids — cannot confirm the pair is flat (fail closed)' };
  }
  if (!want) return { block: 'order has no symbol' };
  const held = positions.find((p: any) => { const s = norm(p.symbol); return s === want || s.startsWith(want) || (s.length >= 6 && want.startsWith(s)); });
  if (held) return { block: `already holding ${held.symbol} ${String(held.side || '').toUpperCase()} ${held.qty} on this account (one position per pair)` };
  try {
    const { pool } = await import('./db');
    const { rows } = await pool.query(
      // TradeLocker rows only (DXtrade rows reuse connection_id numbers), and
      // only recent ones: a PENDING row whose close never synced (an XAUUSD
      // row on account 31 since 2026-09-23) used to block that pair forever.
      `SELECT 1 FROM ai_trade_results WHERE connection_id = $1 AND result = 'PENDING'
         AND coalesce(source, '') NOT ILIKE 'dx%' AND created_at > now() - interval '3 days'
         AND upper(regexp_replace(split_part(symbol, '.', 1), '[^A-Za-z0-9]', '', 'g')) = $2 LIMIT 1`,
      [(connection as any).id ?? -1, want],
    );
    if (rows.length) return { block: `an open ${want} trade is recorded for this account (one position per pair)` };
  } catch (e: any) {
    return { block: `could not check recorded open trades (${e?.message || e}) — fail closed` };
  }
  // Lot caps scale with account size (the flat 5/6-lot caps meant nothing on
  // a $500 account). Per 100k of equity: TL_MAX_LOT_PER_100K per order (10)
  // and TL_MAX_OPEN_LOTS_PER_100K open in total (12); the flat caps
  // TL_MAX_LOT_PER_ORDER (5) and TL_MAX_OPEN_LOTS (6) still apply on top.
  const scale = equity / 100_000;
  const perOrder = Math.min(Number(process.env.TL_MAX_LOT_PER_ORDER ?? 5) || Infinity, (Number(process.env.TL_MAX_LOT_PER_100K ?? 10) || Infinity) * scale);
  const openCap = Math.min(Number(process.env.TL_MAX_OPEN_LOTS ?? 6) || Infinity, (Number(process.env.TL_MAX_OPEN_LOTS_PER_100K ?? 12) || Infinity) * scale);
  const openLots = positions.reduce((s: number, p: any) => s + (Number(p.qty) || 0), 0);
  const room = Math.floor(Math.min(perOrder, openCap - openLots) * 100) / 100;
  if (!(room >= 0.01)) {
    return { block: `open lots ${openLots.toFixed(2)} already at the ${openCap.toFixed(2)}-lot cap for this account size` };
  }
  return { maxVolume: room, positionIds: positions.map((p: any) => String(p.id)) };
}
const tlDayStartEquity = new Map<string, number>();
const UNKNOWN_OUTCOME_PAUSE_MS = Number(process.env.TL_UNKNOWN_OUTCOME_PAUSE_SEC ?? 120) * 1000;

// Guard reads are cached briefly and retried once on a rate limit. Every guard
// call used to hit /state and /positions fresh, and on 2026-10-15 TradeLocker
// answered with 429 / Cloudflare 1015 bans, so three valid orders were refused.
// A successful order clears that account's position cache.
const GUARD_CACHE_MS = Number(process.env.TL_GUARD_CACHE_MS ?? 5000);
const guardCache = new Map<string, { at: number; value: any }>();
const _isRateLimit = (e: any) => /\b(429|1015)\b|rate.?limit|too many requests/i.test(String(e?.message || e).slice(0, 400));
async function guardRead<T>(key: string, fn: () => Promise<T>, ttlMs = GUARD_CACHE_MS): Promise<T> {
  const hit = guardCache.get(key);
  if (ttlMs > 0 && hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  let value: T;
  try {
    value = await fn();
  } catch (e) {
    if (!_isRateLimit(e)) throw e;
    await new Promise((r) => setTimeout(r, 1500));
    value = await fn();
  }
  guardCache.set(key, { at: Date.now(), value });
  return value;
}
function clearGuardPositions(connKey: string) { guardCache.delete(`pos:${connKey}`); }

/**
 * Persist every server-initiated TradeLocker close with its reason. Closes used
 * to exist only in the in-memory activity feed, so after a restart nobody could
 * tell whether a trade was closed by AI management, a reversal exit, a flatten
 * or the broker stop. Stored as action='CLOSE'; the reason (and the floating
 * P&L at close, when the caller knows it) goes in error_message. Never throws.
 */
export async function logTlClose(
  connection: { id?: number; userId?: number; user_id?: number } | any,
  info: { symbol?: string; direction?: string; positionId?: string | null; reason: string; pnl?: number | null; volume?: number; ok: boolean; error?: string },
): Promise<void> {
  try {
    const userId = Number(connection?.userId ?? connection?.user_id);
    if (!(userId > 0) || !(Number(connection?.id) > 0)) return; // connection_id is NOT NULL
    const { pool } = await import('./db');
    const pnl = Number.isFinite(Number(info.pnl)) && info.pnl != null ? ` | floating P&L at close ${Number(info.pnl).toFixed(2)}` : '';
    const msg = `CLOSE reason: ${info.reason}${pnl}${info.positionId ? ` | position ${info.positionId}` : ''}${info.ok ? '' : ` | FAILED: ${String(info.error || '').slice(0, 200)}`}`;
    await pool.query(
      `INSERT INTO tradelocker_trade_logs (user_id, connection_id, action, symbol, direction, volume, status, error_message, created_at)
       VALUES ($1, $2, 'CLOSE', $3, $4, $5, $6, $7, now())`,
      [userId, connection?.id ?? null, String(info.symbol || ''), String(info.direction || '').toUpperCase(), Number(info.volume) || 0, info.ok ? 'executed' : 'failed', msg.slice(0, 1000)],
    );
  } catch (e: any) {
    console.error('[TradeLocker] close log write failed (non-fatal):', e?.message || e);
  }
}

export async function executeMT5SignalOnTradeLocker(
  connection: TLConnection,
  signal: {
    action: string;
    symbol: string;
    direction: string;
    volume: number;
    entryPrice?: number;
    stopLoss?: number | null;
    takeProfit?: number | null;
    positionId?: string | null;
    /** CLOSE only: why the server is closing (persisted to the trade log). */
    closeReason?: string;
    /** CLOSE only: floating P&L of the position when the close was decided. */
    closePnl?: number | null;
    /** 'market' = immediate fill | 'stop_entry' = BUY/SELL STOP at entryPrice | 'limit_entry' = BUY/SELL LIMIT at entryPrice */
    orderType?: 'market' | 'stop_entry' | 'limit_entry';
  }
): Promise<{ success: boolean; orderId?: string; error?: string; message?: string; volume?: number; filledQuantity?: number; filledPrice?: number }> {
  console.log('[TradeLocker Execute] Starting trade execution:', {
    accountType: connection.accountType,
    accountId: connection.accountId,
    serverId: connection.serverId,
    signal: { action: signal.action, symbol: signal.symbol, direction: signal.direction, volume: signal.volume }
  });
  
  try {
    const service = await getOrCreateService(connection);

    if (signal.action === 'OPEN' || signal.action.toUpperCase() === 'OPEN') {
      // Resolve TL order type from signal's orderType field
      const tlOrderType: 'market' | 'limit' | 'stop' =
        signal.orderType === 'limit_entry' ? 'limit' :
        signal.orderType === 'stop_entry'  ? 'stop'  : 'market';

      // stop/limit orders require a price — if missing fall back to market
      const usePrice = (tlOrderType !== 'market') && signal.entryPrice && signal.entryPrice > 0
        ? signal.entryPrice : undefined;
      const resolvedType = usePrice ? tlOrderType : 'market';

      // ── HARD BLOCK: no valid stop loss = unprotected trade, never allowed ────
      // Root cause of the 2026-08-18 -$8.1k day: when ATR came back NaN the
      // confirmation path produced a null/NaN stopLoss that flowed straight
      // through to the broker, so orders were opened with NO stop and each loser
      // ran unbounded ($2k+ hits). Reject categorically here — this is the one
      // choke point every OPEN path (confirmation, SS engine, copy-trade,
      // futures) passes through. A trade with undefined downside risk is a bug.
      const _slNum = Number(signal.stopLoss);
      if (!Number.isFinite(_slNum) || _slNum <= 0) {
        console.error(`[TradeLocker Execute] 🚫 NO-SL BLOCK: ${signal.symbol} ${signal.direction} rejected — no valid stop loss (SL=${signal.stopLoss}). Unprotected trades are never allowed (likely NaN ATR upstream).`);
        return { success: false, error: `Blocked: no valid stop loss (SL=${signal.stopLoss}) — unprotected trade rejected` };
      }

      // ── Minimum stop distance (FX pairs) ────────────────────────────────
      // Position size is risk ÷ stop distance, so a 3-pip stop turned into a
      // 17.6-lot GBPUSD order on 2026-10-13 07:00 (−$3,330 across two accounts)
      // and 6.8-pip USDJPY stops into 12-lot orders. Refuse stops that tight.
      // Gold, indices and crypto are left to their own rules.
      {
        const _sym = String(signal.symbol || '').toUpperCase();
        const _isFx = /^[A-Z]{6}/.test(_sym) && !/^(XAU|XAG|BTC|ETH|SOL|US30|NAS|SPX|GER|UK1|JP2)/.test(_sym);
        const _ref = Number(signal.entryPrice);
        const _minPips = Number(process.env.TL_MIN_SL_PIPS ?? 10);
        if (_isFx && _minPips > 0 && Number.isFinite(_ref) && _ref > 0) {
          const _pip = /JPY/.test(_sym) ? 0.01 : 0.0001;
          const _slPips = Math.abs(_ref - _slNum) / _pip;
          if (_slPips < _minPips) {
            console.error(`[TradeLocker Execute] 🚫 TIGHT-SL BLOCK: ${_sym} ${signal.direction} stop ${_slPips.toFixed(1)} pips < ${_minPips} — rejected (would inflate the lot size).`);
            return { success: false, error: `Blocked: stop ${_slPips.toFixed(1)} pips is tighter than the ${_minPips}-pip minimum (prevents oversized lots)` };
          }
        }
      }
      // ── Hard lot cap per order ───────────────────────────────────────────
      // Normal engine orders are ~2.5–3.6 lots on these accounts; the tight-stop
      // orders above were 10–17.6. Clamp anything larger (never increases size).
      // (now applied inside the risk guard below, scaled to account size)

      // Positions open on this account before the order (for the re-anchor).
      let _preOrderIds: Set<string> | null = null;
      // ── Per-account risk guard (every OPEN path) ─────────────────────────
      // 2026-10-13: oversized GBPUSD/USDJPY entries kept stacking on the same
      // accounts for five hours after a −$3,300 hit; FTUK was suspended for a
      // daily-loss breach. Each check below can only BLOCK, and any read
      // failure blocks (fail closed).
      {
        // Only the FX leader may open positions: a server that lost the lock
        // mid-scan must not keep sending orders (the 2026-10-08 doubles).
        try {
          const { isFxLeader } = await import('./services/live-trading-engine');
          if (!isFxLeader()) return { success: false, error: 'NOT LEADER: this server does not hold the FX lock — order not sent' };
        } catch { return { success: false, error: 'NOT LEADER: leadership could not be confirmed — order not sent' }; }
        const _guard = await tlAccountRiskGuard(service, connection, signal);
        _preOrderIds = _guard.positionIds ? new Set(_guard.positionIds) : null;
        if (_guard.block) {
          console.error(`[TradeLocker Execute] 🚫 RISK GUARD ${connection.accountId} ${signal.symbol} ${signal.direction}: ${_guard.block}`);
          return { success: false, error: `RISK GUARD: ${_guard.block}` };
        }
        if (_guard.maxVolume != null && Number(signal.volume) > _guard.maxVolume) {
          console.warn(`[TradeLocker Execute] lot ${signal.volume} on ${signal.symbol} clamped to ${_guard.maxVolume} (account-size lot cap)`);
          signal = { ...signal, volume: _guard.maxVolume };
        }
      }

      const _pauseKey = `${connection.id ?? connection.accountId}|${String(signal.symbol).toUpperCase().split('.')[0]}|${signal.direction.toUpperCase()}`;
      const _pausedUntil = rejectPauseUntil.get(_pauseKey) || 0;
      if (Date.now() < _pausedUntil) {
        const mins = Math.ceil((_pausedUntil - Date.now()) / 60_000);
        return { success: false, error: `REJECT PAUSE: broker rejected this ${signal.symbol} ${signal.direction} on this account recently — not resending for ${mins} more min` };
      }
      // Pause only on a real broker REJECTION. Rate limits, 5xx, timeouts and
      // "outcome unknown" are transient and must not cost 15 minutes.
      const _isTransient = (msg: string) =>
        /\b(429|5\d\d|1015)\b|rate.?limit|too many requests|timeout|timed out|network|ECONN|outcome unknown|<!doctype|<html/i.test(msg);
      const _isBrokerReject = (msg: string) => {
        const m = String(msg || '').slice(0, 300);
        return !_isTransient(m) && /not valid|route is not active|instrument not found|forbidden|insufficient|market is closed|invalid/i.test(m);
      };

      console.log('[TradeLocker Execute] Placing order:', {
        symbol: signal.symbol,
        side: signal.direction.toLowerCase(),
        type: resolvedType,
        price: usePrice,
        quantity: signal.volume,
      });
      let orderResult: Awaited<ReturnType<typeof service.placeOrder>>;
      try {
        orderResult = await service.placeOrder({
          symbol: signal.symbol,
          side: signal.direction.toLowerCase() as 'buy' | 'sell',
          type: resolvedType,
          quantity: signal.volume,
          price: usePrice,
          stopLoss: signal.stopLoss || undefined,
          takeProfit: signal.takeProfit || undefined,
        });
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (_isBrokerReject(msg)) rejectPauseUntil.set(_pauseKey, Date.now() + REJECT_PAUSE_MS);
        // A timeout / unknown outcome may still have filled: drop any cached
        // read and hold this pair+side briefly so a retry can't double it.
        { clearGuardPositions(String((connection as any).id ?? connection.accountId)); service.invalidateReadCache(); }
        if (/timeout|timed out|outcome unknown|ECONN|socket|network|\b5\d\d\b/i.test(msg)) {
          rejectPauseUntil.set(_pauseKey, Math.max(rejectPauseUntil.get(_pauseKey) || 0, Date.now() + UNKNOWN_OUTCOME_PAUSE_MS));
        }
        throw e;
      }
      console.log('[TradeLocker Execute] Order result:', orderResult);
      if (orderResult.status === 'rejected' && _isBrokerReject(String(orderResult.message || 'rejected'))) {
        rejectPauseUntil.set(_pauseKey, Date.now() + REJECT_PAUSE_MS);
      }
      if (orderResult.status !== 'rejected') { clearGuardPositions(String((connection as any).id ?? connection.accountId)); service.invalidateReadCache(); }

      // ── Re-anchor SL/TP to the real fill ────────────────────────────────
      // 2026-10-15 GBPJPY: planned entry 209.75, filled 209.28, stop left at
      // 210.25 — a 97-pip stop instead of 50, about double the planned risk.
      // For market fills that land away from the planned entry, move SL and TP
      // by the same offset so the planned distances (and risk) are kept.
      if (orderResult.status !== 'rejected' && resolvedType === 'market' && process.env.TL_REANCHOR_DISABLED !== 'true') {
        try {
          const _plan = Number(signal.entryPrice), _sl = Number(signal.stopLoss), _tp = Number(signal.takeProfit);
          const _slDist = Math.abs(_plan - _sl);
          if (_plan > 0 && _sl > 0 && _slDist > 0) {
            const _nrm = (x: any) => String(x || '').toUpperCase().split('.')[0].replace(/[^A-Z0-9]/g, '');
            const _w = _nrm(signal.symbol);
            const _isBuy = signal.direction.toUpperCase() === 'BUY';
            // Only the position THIS order created: same pair (exact, after
            // suffix normalisation) and side, and not open before the order.
            // Ambiguous (0 or 2+ candidates) → leave every stop alone.
            let _pos: any = null, _cands = 0;
            for (let i = 0; i < 3 && !_pos; i++) {
              await new Promise((r) => setTimeout(r, 1000));
              let ps: any[] = [];
              try { ps = await guardRead(`pos:${String((connection as any).id ?? connection.accountId)}`, () => service.getPositionsNormalized({ fresh: true }), 0); } catch { ps = []; }
              const c = ps.filter((x: any) => _nrm(x.symbol) === _w
                && String(x.side || '').toUpperCase() === (_isBuy ? 'BUY' : 'SELL')
                && !(_preOrderIds && _preOrderIds.has(String(x.id))));
              _cands = c.length;
              if (c.length === 1) _pos = c[0];
              else if (c.length > 1) break;
            }
            if (!_pos) console.warn(`[TradeLocker Execute] re-anchor skipped for ${_w} on ${connection.accountId}: ${_cands > 1 ? `${_cands} new positions match — ambiguous` : 'new position not found'}`);
            const _fill = Number(_pos?.avgPrice);
            const _off = _fill - _plan;
            // Only when the gap is a meaningful share of the stop (>15%).
            // FX pairs + gold only (silver/crypto ticks differ → broker reject).
            const _dec = /^XAU/.test(_w) ? 2 : /^(XAG|BTC|ETH|LTC|XRP|SOL|ADA|DOGE)/.test(_w) ? -1 : /JPY/.test(_w) ? 3 : /^[A-Z]{6}$/.test(_w) ? 5 : -1;
            if (_dec >= 0 && _pos && _fill > 0 && Math.abs(_off) > _slDist * 0.15) {
              const _r = (x: number) => Number(x.toFixed(_dec));
              const newSl = _r(_sl + _off);
              const newTp = _tp > 0 ? _r(_tp + _off) : undefined;
              const mod = await service.modifyPosition(String(_pos.id), newSl, newTp);
              console.warn(`[TradeLocker Execute] RE-ANCHOR ${_w} ${signal.direction} on ${connection.accountId}: fill ${_fill} vs plan ${_plan} → SL ${_sl}→${newSl}, TP ${_tp}→${newTp} (${mod.success ? 'ok' : 'FAILED: ' + mod.error})`);
            }
          }
        } catch (e: any) {
          console.error(`[TradeLocker Execute] re-anchor failed (position keeps its original SL/TP): ${e?.message || e}`);
        }
      }

      return {
        success: orderResult.status !== 'rejected',
        orderId: orderResult.orderId,
        error: orderResult.status === 'rejected' ? orderResult.message : undefined,
        volume: signal.volume, // size ACTUALLY sent (after caps) — log this, not the request
        // Broker-reported fill (Dec 17 size stamp): intended 4.16 lots
        // filled qty 0.79 and nothing recorded the broker number.
        filledQuantity: Number(orderResult.filledQuantity) > 0 ? Number(orderResult.filledQuantity) : undefined,
        filledPrice: Number(orderResult.filledPrice) > 0 ? Number(orderResult.filledPrice) : undefined,
      };
    } else if (signal.action === 'CLOSE' || signal.action.toUpperCase() === 'CLOSE') {
      console.log('[TradeLocker Execute] Closing position:', signal.positionId);
      if (!signal.positionId) {
        return { success: false, error: 'Position ID required for close action' };
      }
      let closeResult: any;
      try {
        closeResult = await service.closePosition(signal.positionId);
      } catch (e: any) {
        await logTlClose(connection, { symbol: signal.symbol, direction: signal.direction, positionId: signal.positionId, reason: signal.closeReason || 'unspecified caller', pnl: signal.closePnl, volume: signal.volume, ok: false, error: e?.message || String(e) });
        throw e;
      }
      await logTlClose(connection, { symbol: signal.symbol, direction: signal.direction, positionId: signal.positionId, reason: signal.closeReason || 'unspecified caller', pnl: signal.closePnl, volume: signal.volume, ok: true });
      { clearGuardPositions(String((connection as any).id ?? connection.accountId)); service.invalidateReadCache(); }
      return {
        success: true,
        orderId: closeResult.orderId,
      };
    } else if (signal.action === 'MODIFY' || signal.action.toUpperCase() === 'MODIFY') {
      if (!signal.positionId) {
        return { success: false, error: 'Position ID required for modify action' };
      }
      console.log('[TradeLocker Execute] Modifying position:', {
        positionId: signal.positionId,
        stopLoss: signal.stopLoss,
        takeProfit: signal.takeProfit,
      });
      const modifyResult = await service.modifyPosition(
        signal.positionId,
        signal.stopLoss != null ? signal.stopLoss : undefined,
        signal.takeProfit != null ? signal.takeProfit : undefined,
      );
      console.log('[TradeLocker Execute] Modify result:', modifyResult);
      return {
        success: modifyResult.success,
        error: modifyResult.error,
      };
    }

    console.log('[TradeLocker Execute] Unknown action type:', signal.action);
    return { success: false, error: `Unknown action type: ${signal.action}` };
  } catch (error) {
    console.error('[TradeLocker Execute] Error:', error);
    if (connection.id) serviceCache.delete(connection.id);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}
