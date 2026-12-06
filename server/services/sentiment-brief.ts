// ─────────────────────────────────────────────────────────────────────────────
// Daily Sentiment Brief — ONE structured read of the market's mood, shared
// by every VEDD engine (SENTIMENT-BRIEF-SPEC.md, Dec 5, 2026 — Chris's ask:
// "is the crypto crash / market sentiment added to the AI brain before
// trading daily, for each pair, for better accuracy?").
//
// Before this module the only sentiment the engines shared was the live
// engine's per-scan headline word-count. There was no numeric Fear & Greed,
// no market tape, no crash flag, and no record of whether trading WITH the
// day's sentiment actually paid. The brief fixes the first three and stamps
// shadow decisions with the fourth so the learning loop can grade it later.
//
// Discipline (spec guardrails):
//   • Deterministic assembly, ZERO new AI calls — this is data, not AI, so
//     it also stamps decisions in rules-only degraded mode.
//   • CONTEXT + STAMPS ONLY in v1: no gate, sizing, blackout or judge
//     behavior reads the brief. Consumers fall back to today's behavior
//     exactly when it is off or unavailable.
//   • FAIL-OPEN everywhere: a source failure marks that field unavailable
//     (null); the brief still serves; a missing brief NEVER blocks a trade.
//   • Kill switch: SENTIMENT_BRIEF=off → getSentimentBrief() returns null
//     and every consumer is byte-identical to the pre-build behavior.
//   • Liquidations: repo-wide search (Dec 5, 2026) found NO market-wide
//     liquidation-totals source in this codebase — only per-position
//     liquidation prices. The field therefore ships UNAVAILABLE (null)
//     with the source seam in place; the crash-flag leg that would read
//     it is implemented and check-covered for the day a source lands.
//     The number is never invented and never scraped from a paywall.
// ─────────────────────────────────────────────────────────────────────────────

import { newsService } from '../news-service';
import { saveRuntimeState, getRuntimeStateStrict } from './runtime-state';

export const SENTIMENT_BRIEF_VERSION = 1;
export const SENTIMENT_BRIEF_REFRESH_MS = 4 * 60 * 60 * 1000;
const BRIEF_SCOPE = 'sentiment_brief';
const BRIEF_KEY = 'current';

/** Crash-flag thresholds — one named block, tune here only. A leg fires AT
 *  the threshold (exactly −10% BTC is a crash day). */
export const SENTIMENT_CRASH_THRESHOLDS = {
  btc24hPct: -10,               // BTC 24h move at or below this → crash
  eth24hPct: -12,               // ETH 24h move at or below this → crash
  liquidations24hUsd: 1_000_000_000, // 24h liquidations at or above $1B → crash
  fearGreedValue: 10,           // Fear & Greed at or below this …
  fearGreedDrop24h: -5,         // … AND down at least 5 points in 24h → crash
} as const;

export function sentimentBriefOn(): boolean {
  return process.env.SENTIMENT_BRIEF !== 'off';
}

// ── Shape ────────────────────────────────────────────────────────────────────
export interface SentimentBriefEvent {
  currency: string;
  country: string;
  event: string;
  /** Raw feed time string (Finnhub full datetime, UTC) — kept raw so the
   *  FX engine's per-pair currency filtering keeps working off the tag. */
  time: string;
  impact: 'high';
  forecast?: string | null;
  previous?: string | null;
}

export interface SentimentBrief {
  briefVersion: number;
  computedAt: string; // ISO
  utcDay: string;     // YYYY-MM-DD (UTC) the brief was computed on
  fearGreed: { value: number; label: string; prevValue: number | null; change24h: number | null } | null;
  tape: { BTC: number | null; ETH: number | null; SOL: number | null } | null;
  /** UNAVAILABLE in v1 — no in-repo source (see header). Null, never faked. */
  liquidations24hUsd: number | null;
  headlineMood: 'bullish' | 'bearish' | 'neutral' | null;
  /** null = calendar unavailable; [] = calendar read, nothing high-impact today. */
  highImpactEvents: SentimentBriefEvent[] | null;
  crashFlag: boolean;
  crashReasons: string[];
}

// ── Headline mood — the live engine's word-count, shared ────────────────────
// MOVED here from fetchNewsContext in live-trading-engine.ts (Dec 5, 2026)
// so every engine reads the same mood from the same code. The counting is
// byte-for-byte the original: first 10 headlines, a headline can count for
// BOTH sides, and a side needs a 2-headline margin to win.
const MOOD_BULLISH_WORDS = ['rally', 'surge', 'gain', 'rise', 'bullish', 'boost'];
const MOOD_BEARISH_WORDS = ['fall', 'drop', 'crash', 'bear', 'decline', 'slump'];

export function scoreHeadlineMood(headlines: string[]): 'bullish' | 'bearish' | 'neutral' {
  let bullish = 0, bearish = 0;
  for (const raw of (headlines || []).slice(0, 10)) {
    const h = String(raw || '').toLowerCase();
    if (MOOD_BULLISH_WORDS.some((w) => h.includes(w))) bullish++;
    if (MOOD_BEARISH_WORDS.some((w) => h.includes(w))) bearish++;
  }
  return bullish > bearish + 1 ? 'bullish' : bearish > bullish + 1 ? 'bearish' : 'neutral';
}

// ── Crash flag (pure) ────────────────────────────────────────────────────────
export interface CrashVerdictInput {
  btc24hPct: number | null;
  eth24hPct: number | null;
  fearGreed: number | null;
  fearGreedChange24h: number | null;
  liquidations24hUsd: number | null;
}

export function computeCrashVerdict(i: CrashVerdictInput): { crash: boolean; reasons: string[] } {
  const T = SENTIMENT_CRASH_THRESHOLDS;
  const reasons: string[] = [];
  if (i.btc24hPct != null && i.btc24hPct <= T.btc24hPct) {
    reasons.push(`BTC down ${Math.abs(i.btc24hPct).toFixed(1)}% in 24h`);
  }
  if (i.eth24hPct != null && i.eth24hPct <= T.eth24hPct) {
    reasons.push(`ETH down ${Math.abs(i.eth24hPct).toFixed(1)}% in 24h`);
  }
  if (i.liquidations24hUsd != null && i.liquidations24hUsd >= T.liquidations24hUsd) {
    reasons.push(`liquidations $${(i.liquidations24hUsd / 1e9).toFixed(1)}B in 24h`);
  }
  if (i.fearGreed != null && i.fearGreed <= T.fearGreedValue
    && i.fearGreedChange24h != null && i.fearGreedChange24h <= T.fearGreedDrop24h) {
    reasons.push(`Fear & Greed at ${i.fearGreed} after a ${Math.abs(i.fearGreedChange24h)}-point drop in 24h`);
  }
  return { crash: reasons.length > 0, reasons };
}

// ── Assembly (pure) ──────────────────────────────────────────────────────────
export interface SentimentBriefParts {
  fearGreed: { value: number; label: string; prevValue: number | null } | null;
  tape: { BTC: number | null; ETH: number | null; SOL: number | null } | null;
  liquidations24hUsd: number | null;
  headlines: string[] | null;
  calendarEvents: Array<{
    currency?: string; country?: string; event?: string; time?: string;
    impact?: string; forecast?: string; previous?: string;
  }> | null;
}

function utcDayOf(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

function numOrNull(x: unknown): number | null {
  // Number(null) is 0 — an absent reading must stay absent, never become
  // a real-looking zero (a 0% tape leg or $0 liquidations would be lies).
  if (x == null) return null;
  const v = Number(x);
  return Number.isFinite(v) ? v : null;
}

/** Is this calendar time "today" (UTC)? Finnhub stamps full datetimes
 *  ("2026-12-05 08:30:00", UTC); a bare "HH:MM" is pinned to today, the
 *  same convention as parseNewsEventTime in the live engine. Anything
 *  else is not provably today and is left out. */
export function isTodayUtc(time: unknown, nowMs: number): boolean {
  const s = String(time ?? '').trim();
  if (!s) return false;
  const d = s.match(/^(\d{4}-\d{2}-\d{2})/);
  if (d) return d[1] === utcDayOf(nowMs);
  if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(s)) return true;
  return false;
}

export function assembleSentimentBrief(parts: SentimentBriefParts, nowMs: number): SentimentBrief {
  let fearGreed: SentimentBrief['fearGreed'] = null;
  if (parts.fearGreed) {
    const value = numOrNull(parts.fearGreed.value);
    if (value != null && value >= 0 && value <= 100) {
      const prevValue = numOrNull(parts.fearGreed.prevValue);
      fearGreed = {
        value,
        label: String(parts.fearGreed.label || ''),
        prevValue,
        change24h: prevValue != null ? value - prevValue : null,
      };
    }
  }

  const tape = parts.tape
    ? { BTC: numOrNull(parts.tape.BTC), ETH: numOrNull(parts.tape.ETH), SOL: numOrNull(parts.tape.SOL) }
    : null;

  const headlineMood = parts.headlines ? scoreHeadlineMood(parts.headlines) : null;

  let highImpactEvents: SentimentBriefEvent[] | null = null;
  if (parts.calendarEvents) {
    highImpactEvents = parts.calendarEvents
      .filter((e) => String(e.impact || '').toLowerCase() === 'high' && isTodayUtc(e.time, nowMs))
      .slice(0, 8)
      .map((e) => ({
        currency: String(e.currency || '').toUpperCase(),
        country: String(e.country || ''),
        event: String(e.event || ''),
        time: String(e.time || ''),
        impact: 'high' as const,
        forecast: e.forecast ?? null,
        previous: e.previous ?? null,
      }));
  }

  const verdict = computeCrashVerdict({
    btc24hPct: tape?.BTC ?? null,
    eth24hPct: tape?.ETH ?? null,
    fearGreed: fearGreed?.value ?? null,
    fearGreedChange24h: fearGreed?.change24h ?? null,
    liquidations24hUsd: numOrNull(parts.liquidations24hUsd),
  });

  return {
    briefVersion: SENTIMENT_BRIEF_VERSION,
    computedAt: new Date(nowMs).toISOString(),
    utcDay: utcDayOf(nowMs),
    fearGreed,
    tape,
    liquidations24hUsd: numOrNull(parts.liquidations24hUsd),
    headlineMood,
    highImpactEvents,
    crashFlag: verdict.crash,
    crashReasons: verdict.reasons,
  };
}

/** Fresh = same UTC day AND computed less than the refresh window ago.
 *  A brief from yesterday is never fresh, even inside 4 hours. */
export function isSentimentBriefFresh(brief: SentimentBrief | null | undefined, nowMs: number): boolean {
  if (!brief) return false;
  if (brief.utcDay !== utcDayOf(nowMs)) return false;
  const computedMs = Date.parse(brief.computedAt);
  if (!Number.isFinite(computedMs)) return false;
  return nowMs - computedMs < SENTIMENT_BRIEF_REFRESH_MS;
}

// ── Formatting (pure) — the prompt line + the plain-words warning ───────────
function fmtPct(n: number): string {
  return `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;
}

function timeOnly(time: string): string {
  const m = String(time || '').match(/(\d{1,2}:\d{2})/);
  return m ? `${m[1]} UTC` : String(time || 'TBD');
}

/** One-line brief for AI prompts. Null when the brief carries nothing
 *  usable — consumers then add NOTHING (prompt stays byte-identical). */
export function formatSentimentBriefLine(brief: SentimentBrief | null | undefined): string | null {
  if (!brief) return null;
  const parts: string[] = [];
  if (brief.fearGreed) {
    const fg = brief.fearGreed;
    parts.push(`Fear & Greed ${fg.value}${fg.label ? ` (${fg.label})` : ''}${fg.change24h != null ? `, ${fg.change24h >= 0 ? '+' : ''}${fg.change24h} in 24h` : ''}`);
  }
  if (brief.tape) {
    const seg: string[] = [];
    if (brief.tape.BTC != null) seg.push(`BTC ${fmtPct(brief.tape.BTC)}`);
    if (brief.tape.ETH != null) seg.push(`ETH ${fmtPct(brief.tape.ETH)}`);
    if (brief.tape.SOL != null) seg.push(`SOL ${fmtPct(brief.tape.SOL)}`);
    if (seg.length) parts.push(`24h tape: ${seg.join(' · ')}`);
  }
  if (brief.headlineMood) parts.push(`Headline mood: ${brief.headlineMood}`);
  if (brief.crashFlag) parts.push(`CRASH FLAG ON — ${brief.crashReasons.join('; ')}`);
  if (brief.highImpactEvents && brief.highImpactEvents.length) {
    parts.push(`High-impact events today: ${brief.highImpactEvents.map((e) => `[${e.currency || e.country || '?'}] ${e.event} (${timeOnly(e.time)})`).join('; ')}`);
  }
  return parts.length ? parts.join(' · ') : null;
}

/** Plain-words activity-feed warning for crash days (the FX engine posts
 *  it next to the existing trading-window warning). Null on calm days. */
export function formatSentimentCrashWarning(brief: SentimentBrief | null | undefined): string | null {
  if (!brief || !brief.crashFlag) return null;
  return `Crash conditions: ${brief.crashReasons.join('; ')} — the market is selling off hard today. Heads-up from the daily sentiment brief: it is context for the brain and never blocks a trade by itself.`;
}

/** The shadow-stamp snapshot: what the learning loop will grade later. */
export function sentimentStampOf(brief: SentimentBrief | null | undefined): {
  fearGreed: number | null; crashFlag: boolean | null; btc24h: number | null;
} {
  if (!brief) return { fearGreed: null, crashFlag: null, btc24h: null };
  return {
    fearGreed: brief.fearGreed?.value ?? null,
    crashFlag: brief.crashFlag,
    btc24h: brief.tape?.BTC ?? null,
  };
}

// ── Sources (real) ───────────────────────────────────────────────────────────
export interface SentimentBriefSources {
  fetchFearGreed: () => Promise<SentimentBriefParts['fearGreed']>;
  fetchTape: () => Promise<SentimentBriefParts['tape']>;
  fetchLiquidations: () => Promise<number | null>;
  fetchHeadlines: () => Promise<string[] | null>;
  fetchCalendarEvents: () => Promise<SentimentBriefParts['calendarEvents']>;
}

async function fetchFearGreedReal(): Promise<SentimentBriefParts['fearGreed']> {
  const res = await fetch('https://api.alternative.me/fng/?limit=2&format=json', {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) return null;
  const data: any = await res.json();
  const rows = Array.isArray(data?.data) ? data.data : [];
  if (!rows.length) return null;
  const value = parseInt(String(rows[0]?.value ?? ''), 10);
  if (!Number.isFinite(value)) return null;
  const prev = rows.length > 1 ? parseInt(String(rows[1]?.value ?? ''), 10) : NaN;
  return {
    value,
    label: String(rows[0]?.value_classification || ''),
    prevValue: Number.isFinite(prev) ? prev : null,
  };
}

function cgHeaders(): Record<string, string> {
  const h: Record<string, string> = { accept: 'application/json' };
  const key = (process.env.COINGECKO_API_KEY ?? '').trim();
  if (key) h['x-cg-demo-api-key'] = key;
  return h;
}

async function fetchTapeReal(): Promise<SentimentBriefParts['tape']> {
  const res = await fetch(
    'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana&vs_currencies=usd&include_24hr_change=true',
    { headers: cgHeaders(), signal: AbortSignal.timeout(8000) },
  );
  if (!res.ok) return null;
  const data: any = await res.json();
  const tape = {
    BTC: numOrNull(data?.bitcoin?.usd_24h_change),
    ETH: numOrNull(data?.ethereum?.usd_24h_change),
    SOL: numOrNull(data?.solana?.usd_24h_change),
  };
  return tape.BTC == null && tape.ETH == null && tape.SOL == null ? null : tape;
}

function ensureNewsService(): boolean {
  if (!newsService.isInitialized()) newsService.initialize();
  // Without a Finnhub key the news/calendar services return FABRICATED
  // fallback content — scoring it would put invented mood/events into
  // every engine's brief. Honest unavailable beats a made-up read.
  return newsService.hasFinnhubKey();
}

async function fetchHeadlinesReal(): Promise<string[] | null> {
  if (!ensureNewsService()) return null;
  const items = await newsService.fetchMarketNews('forex');
  return (items || []).map((n: any) => String(n?.headline || '')).filter(Boolean);
}

async function fetchCalendarReal(): Promise<SentimentBriefParts['calendarEvents']> {
  if (!ensureNewsService()) return null;
  const events = await newsService.fetchEconomicCalendar(1);
  return (events || []) as SentimentBriefParts['calendarEvents'];
}

const defaultSources: SentimentBriefSources = {
  fetchFearGreed: fetchFearGreedReal,
  fetchTape: fetchTapeReal,
  // No market-wide liquidation-totals source exists in this repo (verified
  // Dec 5, 2026) — unavailable until one is connected. Never invented.
  fetchLiquidations: async () => null,
  fetchHeadlines: fetchHeadlinesReal,
  fetchCalendarEvents: fetchCalendarReal,
};

// ── Store (runtime_state — the repo's ensure-DDL key/value home) ────────────
export interface SentimentBriefStore {
  read: () => Promise<SentimentBrief | null>;
  write: (brief: SentimentBrief) => void;
}

function isBriefShape(v: any): v is SentimentBrief {
  return !!v && typeof v === 'object'
    && typeof v.computedAt === 'string' && typeof v.utcDay === 'string'
    && typeof v.crashFlag === 'boolean';
}

const runtimeStateStore: SentimentBriefStore = {
  read: async () => {
    try {
      const v = await getRuntimeStateStrict(BRIEF_SCOPE, BRIEF_KEY);
      return isBriefShape(v) ? v : null;
    } catch { return null; }
  },
  // saveRuntimeState is already fire-and-forget and never throws.
  write: (brief) => { saveRuntimeState(BRIEF_SCOPE, BRIEF_KEY, brief); },
};

// ── Service: stored-brief reader with the 4h cadence ────────────────────────
export interface SentimentBriefServiceDeps {
  sources?: SentimentBriefSources;
  store?: SentimentBriefStore;
  now?: () => number;
}

export function createSentimentBriefService(deps: SentimentBriefServiceDeps = {}): {
  getBrief: () => Promise<SentimentBrief | null>;
} {
  const sources = deps.sources ?? defaultSources;
  const store = deps.store ?? runtimeStateStore;
  const now = deps.now ?? (() => Date.now());
  let cache: SentimentBrief | null = null;
  let inflight: Promise<SentimentBrief | null> | null = null;

  async function assembleFromSources(nowMs: number): Promise<SentimentBrief> {
    const settle = async <T,>(fn: () => Promise<T>): Promise<T | null> => {
      try { return await fn(); } catch { return null; }
    };
    const [fearGreed, tape, liquidations24hUsd, headlines, calendarEvents] = await Promise.all([
      settle(() => sources.fetchFearGreed()),
      settle(() => sources.fetchTape()),
      settle(() => sources.fetchLiquidations()),
      settle(() => sources.fetchHeadlines()),
      settle(() => sources.fetchCalendarEvents()),
    ]);
    return assembleSentimentBrief({ fearGreed, tape, liquidations24hUsd, headlines, calendarEvents }, nowMs);
  }

  async function getBrief(): Promise<SentimentBrief | null> {
    if (!sentimentBriefOn()) return null;
    if (cache && isSentimentBriefFresh(cache, now())) return cache;
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        const stored = await store.read().catch(() => null);
        if (stored && isSentimentBriefFresh(stored, now())) {
          cache = stored;
          return stored;
        }
        const brief = await assembleFromSources(now());
        cache = brief;
        try { store.write(brief); } catch { /* fire-and-forget */ }
        return brief;
      } catch {
        // Fail-open: serve the last known brief (possibly stale) or null.
        return cache;
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  }

  return { getBrief };
}

let _defaultService: { getBrief: () => Promise<SentimentBrief | null> } | null = null;

/** The shared brief for every consumer. Null ONLY when the kill switch is
 *  off — source failures degrade fields inside the brief, never the brief
 *  itself. Never throws. */
export async function getSentimentBrief(): Promise<SentimentBrief | null> {
  if (!sentimentBriefOn()) return null;
  if (!_defaultService) _defaultService = createSentimentBriefService();
  return _defaultService.getBrief().catch(() => null);
}
