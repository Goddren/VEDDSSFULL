// ─────────────────────────────────────────────────────────────────────────────
// Kalshi LATE-WINDOW FAVORITE SHADOW lane (2026-11-28).
// Spec: research/spec approved by Chris 2026-11-28 — the disciplined,
// model-gated version of resolution sniping + the favorite–longshot fade.
//
// The play: buy the in-the-money side of a Kalshi event market ONLY in the
// last stretch before the event ends, and ONLY when an independent model
// says the true probability beats the price by a real margin after fees:
//   • SPORTS game-winner markets — the model is the de-vigged sharp-book
//     probability (OddsPapi Pinnacle primary, The Odds API fallback; keys
//     from env only), STRICT-matched to Kalshi games exactly like the
//     sports odds-benchmark lane (kalshi-sports-shadow.ts), whose pure
//     helpers this lane imports rather than copies.
//   • WEATHER high-temp brackets — the model is the GFS+ECMWF ensemble
//     probability from the weather ensemble lane (kalshi-weather-shadow.ts
//     / kalshi-weather.ts), bias guard included.
// Generic event markets are EXCLUDED: with no independent model there is
// no edge claim — price-only sniping is the version that loses to the
// spread. Positions hold to settlement and resolve only from Kalshi's
// posted market result.
//
// SHADOW ONLY, by construction: this module imports NO authenticated
// Kalshi client, NO credential store, NO order path. The only outbound
// calls are public Kalshi market reads and the two odds APIs (keyed by
// env). Positions live in kalshi_late_favorite_shadow_trades / _context
// and feed the shared shadow_ledger as source 'kalshi_late_favorite'.
// Zero AI calls. Fail-open everywhere. Kill switch:
// KALSHI_LATE_FAVORITE=off. Owner account only, mirroring the other lanes.
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';
import { loopTick } from '../crash-heartbeat';
import { ensureKalshiLateFavoriteShadowTables } from './ensure-kalshi-late-favorite-shadow-tables';
import { syncClosedKalshiEventOutcomes } from './kalshi-event-outcomes';
import { getKalshiCryptoEvent, getKalshiMarketStatus, type KalshiBTCBracket } from './kalshi';
import {
  recordKalshiPriceSnapshots, countKalshiPriceSnapshots, pruneKalshiPriceSnapshots,
  type KalshiPriceSnapshotInput,
} from './kalshi-price-snapshots';
import { accountReplay, accountSimEnabled, type KalshiAccountSimResult } from './kalshi-stock-shadow';
import {
  LEAGUES, devigTwoWay, matchKalshiGame, bookSideIndexFor, kalshiYesPriceCents,
  normalizeOddsApiPayload, extractOddsPapiMoneyline, configuredOddsSource,
  sportsFeePct, sportsSettlementReturnPct,
  type LeagueConfig, type KalshiGame, type KalshiGameSide, type BookGame,
} from './kalshi-sports-shadow';
import {
  WEATHER_CITIES, fetchEnsembleDailyMax, bucketProbFromMembers, type WeatherCity,
} from './kalshi-weather';
import { fetchEcmwfDailyMax, biasGuardBlocks, ALL_CITY_KEYS } from './kalshi-weather-shadow';

export const LANE = 'kalshi_late_favorite';
export const STRATEGY = 'late_window_favorite';

export const lateFavoriteShadowEnabled = () => process.env.KALSHI_LATE_FAVORITE !== 'off';
const num = (n: string, d: number) => { const v = Number(process.env[n]); return Number.isFinite(v) && v > 0 ? v : d; };
/** Late window: enter with at most this many minutes left before the
 *  event ends, and never inside the final minutes (books get unreliable). */
export const WINDOW_MAX_MIN = () => num('KALSHI_LATE_FAV_WINDOW_MIN', 60);
export const WINDOW_MIN_MIN = () => num('KALSHI_LATE_FAV_WINDOW_MIN_MIN', 2);
/** Favorite band: the YES ask must sit inside [85¢, 97¢]. Above 97¢ the
 *  fee math cannot clear; below 85¢ it is not this strategy. */
const MIN_ENTRY_CENTS = () => Math.floor(num('KALSHI_LATE_FAV_MIN_ENTRY_CENTS', 85));
const MAX_ENTRY_CENTS = () => Math.floor(num('KALSHI_LATE_FAV_MAX_ENTRY_CENTS', 97));
/** The model gate: model probability must beat the ask by at least this
 *  many points AFTER the lane fee model (see edgeAfterFeesPts). */
export const MIN_EDGE_PTS = () => num('KALSHI_LATE_FAV_MIN_EDGE_PTS', 3);
const SPREAD_MAX_CENTS = () => Math.floor(num('KALSHI_LATE_FAV_SPREAD_MAX_CENTS', 4));
const MIN_LIQUIDITY = () => num('KALSHI_LATE_FAV_MIN_LIQUIDITY', 100);
const MAX_OPEN = () => Math.floor(num('KALSHI_LATE_FAV_MAX_OPEN', 40));
const MAX_PER_CYCLE = () => Math.floor(num('KALSHI_LATE_FAV_MAX_PER_CYCLE', 10));
const ODDS_CALL_CAP = () => Math.floor(num('KALSHI_LATE_FAV_ODDS_CALL_CAP', 8));
const NOTIONAL_USD = () => num('KALSHI_LATE_FAV_NOTIONAL_USD', 100);
const EVERY_MS = () => num('KALSHI_LATE_FAV_EVERY_MIN', 5) * 60_000;

/** The promotion bar (spec): fee-net results only. Win rate is reported
 *  but is deliberately NOT a gate — this family is supposed to win ~90%+,
 *  and a 95% win rate at 97¢ still loses money. */
export const LATE_FAV_BAR = { minResolved: 50, maxDrawdownPct: 10 } as const;

// ── pure decision helpers (check-pinned) ────────────────────────────────────
/** Fee/settlement math is the binary-lane convention, shared with the
 *  sports lane — re-exported under this lane's names, never copied. */
export const lateFavFeePct = sportsFeePct;
export const lateFavSettlementReturnPct = sportsSettlementReturnPct;

/** Minutes from now until an event end timestamp. NaN on bad input. */
export function minutesToEnd(endMs: number, nowMs: number): number {
  if (!Number.isFinite(endMs) || !Number.isFinite(nowMs)) return NaN;
  return (endMs - nowMs) / 60_000;
}

/** Placeholder taker fee per contract, in cents: Kalshi's ≈ 0.07·P·(1−P)
 *  dollars ⇒ 7·P·(1−P) cents, P = ask/100. Consistent with lateFavFeePct
 *  (the same fee as a % of the ask stake). */
export function feeCentsPerContract(askCents: number): number {
  if (!Number.isFinite(askCents) || askCents <= 0 || askCents >= 100) return 0;
  const p = askCents / 100;
  return 7 * p * (1 - p);
}

/** Model edge in probability points AFTER fees: the fee is part of the
 *  true cost of the contract, so the model must beat ask + fee, not ask. */
export function edgeAfterFeesPts(modelProbPct: number, askCents: number): number {
  return modelProbPct - askCents - feeCentsPerContract(askCents);
}

/** The lane's full entry gate — every condition must hold. */
export function lateFavEntryQualifies(args: {
  minutesToEnd: number; askCents: number; spreadCents: number;
  edgeAfterFeesPts: number; liquidity: number;
  maxWindowMin: number; minWindowMin: number;
  minEntryCents: number; maxEntryCents: number; minEdgePts: number;
  spreadMaxCents: number; minLiquidity: number;
}): boolean {
  const a = args;
  if (![a.minutesToEnd, a.askCents, a.spreadCents, a.edgeAfterFeesPts, a.liquidity].every(Number.isFinite)) return false;
  return a.minutesToEnd <= a.maxWindowMin && a.minutesToEnd >= a.minWindowMin
    && a.askCents >= a.minEntryCents && a.askCents <= a.maxEntryCents
    && a.edgeAfterFeesPts >= a.minEdgePts
    && a.spreadCents <= a.spreadMaxCents
    && a.liquidity >= a.minLiquidity;
}

/** Maker counterfactual: what settling the SAME result would have paid
 *  if the fill had rested at the entry bid instead of taking the ask —
 *  same fee convention at the bid price. null when there was no usable
 *  bid to rest at. Recorded for reporting; never graded on. */
export function makerCounterfactualReturnPct(bidCents: number, resultYes: boolean): number | null {
  if (!Number.isFinite(bidCents) || bidCents <= 0 || bidCents >= 100) return null;
  return sportsSettlementReturnPct(bidCents, resultYes, sportsFeePct(bidCents / 100));
}

/** One excursion step for an open YES position: signed % move of the
 *  current price vs entry, folded into the running max favorable /
 *  max adverse. Pure — the resolver applies it from price snapshots. */
export function excursionStep(
  prev: { maxFavorablePct: number | null; maxAdversePct: number | null },
  entryCents: number, currentCents: number,
): { maxFavorablePct: number; maxAdversePct: number } {
  const movePct = ((currentCents - entryCents) / entryCents) * 100;
  return {
    maxFavorablePct: Math.max(prev.maxFavorablePct ?? 0, movePct, 0),
    maxAdversePct: Math.min(prev.maxAdversePct ?? 0, movePct, 0),
  };
}

/** Monday 00:00 UTC of the week containing ms. */
export function mondayStartUtcMs(ms: number): number {
  const d = new Date(ms);
  const midnight = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const dow = new Date(midnight).getUTCDay(); // 0=Sun..6=Sat
  return midnight - ((dow + 6) % 7) * 24 * 3600_000;
}

export interface WeeklyLosingFlags {
  currentWeekTrades: number; priorWeekTrades: number;
  currentWeekPnlUsd: number; priorWeekPnlUsd: number;
  currentWeekLosing: boolean; priorWeekLosing: boolean; noLosingWeek: boolean;
}
/** "No losing week in the last two calendar weeks" (the bar's wording):
 *  the current Monday-start UTC week and the one before it. A week with
 *  no closes is not losing; a week whose closes net negative IS. */
export function weeklyLosingFlags(
  closes: Array<{ closedAtMs: number; pnlUsd: number }>, nowMs: number,
): WeeklyLosingFlags {
  const curStart = mondayStartUtcMs(nowMs);
  const priorStart = curStart - 7 * 24 * 3600_000;
  let ct = 0, cp = 0, pt = 0, pp = 0;
  for (const c of closes) {
    if (!Number.isFinite(c.closedAtMs) || !Number.isFinite(c.pnlUsd)) continue;
    if (c.closedAtMs >= curStart) { ct++; cp += c.pnlUsd; }
    else if (c.closedAtMs >= priorStart) { pt++; pp += c.pnlUsd; }
  }
  const currentWeekLosing = ct > 0 && cp < 0;
  const priorWeekLosing = pt > 0 && pp < 0;
  return {
    currentWeekTrades: ct, priorWeekTrades: pt,
    currentWeekPnlUsd: cp, priorWeekPnlUsd: pp,
    currentWeekLosing, priorWeekLosing,
    noLosingWeek: !currentWeekLosing && !priorWeekLosing,
  };
}

export interface LateFavReadiness {
  ready: boolean;
  checks: { enoughResolved: boolean; avgNetPositive: boolean; noLosingWeek: boolean; drawdownOk: boolean };
}
/** The promotion bar, evaluated on fee-net results. Win rate is NOT an
 *  input — by design (see LATE_FAV_BAR). */
export function lateFavReadiness(args: {
  resolvedCount: number; avgNetPct: number | null;
  noLosingWeek: boolean; replayDrawdownPct: number | null;
}): LateFavReadiness {
  const checks = {
    enoughResolved: args.resolvedCount >= LATE_FAV_BAR.minResolved,
    avgNetPositive: args.avgNetPct != null && Number.isFinite(args.avgNetPct) && args.avgNetPct > 0,
    noLosingWeek: args.noLosingWeek === true,
    drawdownOk: args.replayDrawdownPct != null && Number.isFinite(args.replayDrawdownPct)
      && args.replayDrawdownPct <= LATE_FAV_BAR.maxDrawdownPct,
  };
  return { ready: Object.values(checks).every(Boolean), checks };
}

// ── market data (public, fail-soft) ─────────────────────────────────────────
export type JsonFetcher = (url: string) => Promise<any>;
const defaultFetcher: JsonFetcher = async (url: string) => {
  const res = await fetch(url, { headers: { 'User-Agent': 'VEDD-Trading-AI/1.0', Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`fetch ${res.status} for ${url.split('?')[0]}`);
  return res.json();
};
const KALSHI_BASE = 'https://api.elections.kalshi.com/trade-api/v2';
const dollarsToCents = (v: any): number => { const n = parseFloat(String(v ?? '')); return Number.isFinite(n) ? Math.round(n * 100) : 0; };

export interface LateFavGameSide extends KalshiGameSide { openInterest: number }
export interface LateFavGame extends KalshiGame {
  sides: [LateFavGameSide, LateFavGameSide];
  /** expected_expiration_time when Kalshi publishes it, else close_time —
   *  the "event end" the late window is measured against. */
  expectedEndTime: string;
}

/** Open Kalshi game-winner markets for one series, grouped into 2-sided
 *  games — the sports lane's fetchKalshiGames shape, extended with the two
 *  public fields this lane needs (open interest, expected expiration). */
export async function fetchLateFavGames(league: LeagueConfig, fetcher: JsonFetcher = defaultFetcher): Promise<LateFavGame[]> {
  const data = await fetcher(`${KALSHI_BASE}/markets?series_ticker=${league.kalshiSeries}&status=open&limit=1000`);
  const markets = Array.isArray(data?.markets) ? data.markets : [];
  const byEvent = new Map<string, any[]>();
  for (const m of markets) {
    if (m?.status !== 'active' && m?.status !== 'open') continue;
    const ev = String(m?.event_ticker ?? '');
    if (!ev) continue;
    (byEvent.get(ev) ?? byEvent.set(ev, []).get(ev)!).push(m);
  }
  const games: LateFavGame[] = [];
  for (const [eventTicker, ms] of Array.from(byEvent.entries())) {
    if (ms.length !== 2) continue;
    const side = (m: any): LateFavGameSide => {
      const bid = dollarsToCents(m.yes_bid_dollars), ask = dollarsToCents(m.yes_ask_dollars), last = dollarsToCents(m.last_price_dollars);
      return {
        ticker: String(m.ticker), teamLabel: String(m.yes_sub_title ?? ''),
        yesBid: bid, yesAsk: ask, lastPrice: last, volume: parseFloat(m.volume_fp ?? '0') || 0,
        openInterest: parseFloat(m.open_interest_fp ?? '0') || 0,
      };
    };
    const sides = ms.map(side) as [LateFavGameSide, LateFavGameSide];
    if (!sides[0].teamLabel || !sides[1].teamLabel) continue;
    games.push({
      eventTicker, seriesTicker: league.kalshiSeries, league: league.key, sides,
      closeTime: String(ms[0].close_time ?? ms[1].close_time ?? ''),
      expectedEndTime: String(ms[0].expected_expiration_time ?? ms[0].close_time ?? ms[1].expected_expiration_time ?? ms[1].close_time ?? ''),
    });
  }
  return games;
}

// ── odds sources (self-contained mirror of the sports lane's fetchers;
//    the pure normalizers are imported from it, never copied) ───────────────
async function fetchOddsApiGames(league: LeagueConfig, fetcher: JsonFetcher): Promise<BookGame[]> {
  const key = process.env.ODDS_API_KEY as string;
  const url = `https://api.the-odds-api.com/v4/sports/${league.oddsApiSportKey}/odds/?apiKey=${encodeURIComponent(key)}&regions=us&markets=h2h&oddsFormat=decimal`;
  return normalizeOddsApiPayload(await fetcher(url), league.key);
}

const _papiSportsCache = { at: 0, map: new Map<string, number>() };
async function oddspapiSportId(league: LeagueConfig, fetcher: JsonFetcher): Promise<number | null> {
  if (Date.now() - _papiSportsCache.at > 24 * 3600_000) {
    const key = process.env.ODDSPAPI_KEY as string;
    const sports = await fetcher(`https://api.oddspapi.io/v4/sports?apiKey=${encodeURIComponent(key)}`);
    const list = Array.isArray(sports) ? sports : sports?.data ?? [];
    const map = new Map<string, number>();
    for (const s of list) {
      const slug = String(s?.slug ?? s?.name ?? '').toLowerCase();
      const id = Number(s?.id ?? s?.sportId);
      if (slug && Number.isFinite(id)) map.set(slug, id);
    }
    _papiSportsCache.map = map; _papiSportsCache.at = Date.now();
  }
  for (const [slug, id] of Array.from(_papiSportsCache.map.entries())) if (slug.includes(league.oddspapiSportSlug)) return id;
  return null;
}

const _papiCatalogCache = new Map<string, Map<string, string>>();
async function fetchOddsPapiGames(league: LeagueConfig, fetcher: JsonFetcher, oddsCallBudget: { left: number }): Promise<BookGame[]> {
  const key = process.env.ODDSPAPI_KEY as string;
  const sportId = await oddspapiSportId(league, fetcher);
  if (sportId == null) return [];
  const from = new Date(Date.now() - 12 * 3600_000).toISOString();
  const to = new Date(Date.now() + 4 * 24 * 3600_000).toISOString();
  const fx = await fetcher(`https://api.oddspapi.io/v4/fixtures?sportId=${sportId}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&apiKey=${encodeURIComponent(key)}`);
  const fixtures = (Array.isArray(fx) ? fx : fx?.data ?? []).filter((f: any) => f?.hasOdds !== false);
  const catKey = `cat:${sportId}`;
  let names = _papiCatalogCache.get(catKey);
  if (!names) {
    names = new Map<string, string>();
    try {
      const cat = await fetcher(`https://api.oddspapi.io/v4/markets?sportId=${sportId}&apiKey=${encodeURIComponent(key)}`);
      const list = Array.isArray(cat) ? cat : cat?.data ?? cat?.markets ?? [];
      for (const m of list) { const id = String(m?.id ?? m?.marketId ?? ''); if (id) names.set(id, String(m?.name ?? '')); }
    } catch { /* catalog optional — extractor falls back to named outcomes */ }
    _papiCatalogCache.set(catKey, names);
  }
  const out: BookGame[] = [];
  for (const f of fixtures) {
    if (oddsCallBudget.left <= 0) break;
    const fixtureId = String(f?.fixtureId ?? f?.id ?? '');
    if (!fixtureId) continue;
    oddsCallBudget.left--;
    try {
      const odds = await fetcher(`https://api.oddspapi.io/v4/odds?fixtureId=${encodeURIComponent(fixtureId)}&apiKey=${encodeURIComponent(key)}`);
      const ml = extractOddsPapiMoneyline(f, odds?.data ?? odds, names);
      if (!ml) continue;
      out.push({
        source: 'oddspapi', league: league.key, bookmaker: ml.bookmaker,
        commenceTime: String(f?.startTime ?? f?.commenceTime ?? ''), sides: ml.sides,
      });
    } catch { /* one bad fixture never blocks the league */ }
  }
  return out;
}

// ── weather model (the weather lane's ensemble, reused via its exports) ────
function localDateInTz(ms: number, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}
function medianOf(vals: number[]): number {
  const s = [...vals].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
}
export interface WeatherMembers { members: number[]; gfsCount: number; ecmwfCount: number; medianF: number }
/** GFS + ECMWF ensemble member pool for a city's target date — the same
 *  pools the weather lane grades on (both fetchers are cached upstream,
 *  so this lane's 5-minute cadence does not multiply model calls). */
export async function fetchWeatherMembers(city: WeatherCity, targetLocalDate: string): Promise<WeatherMembers> {
  let gfs: number[] = [];
  try { gfs = await fetchEnsembleDailyMax(city, targetLocalDate); } catch { /* pool alone never blocks */ }
  let ecmwf: number[] = [];
  try { ecmwf = await fetchEcmwfDailyMax(city, targetLocalDate); } catch { /* GFS-only cycle */ }
  const members = [...gfs, ...ecmwf];
  return { members, gfsCount: gfs.length, ecmwfCount: ecmwf.length, medianF: medianOf(members) };
}

// ── cycle ───────────────────────────────────────────────────────────────────
export interface LateFavoriteShadowCycleResult {
  opened: number; resolved: number; snapshots: number; evaluated: number; matched: number;
  reasons: string[]; at: string;
}
let _lastCycle: LateFavoriteShadowCycleResult | null = null;
export function lastLateFavoriteShadowCycle(): LateFavoriteShadowCycleResult | null { return _lastCycle; }

export async function runKalshiLateFavoriteShadowCycle(userId: number): Promise<LateFavoriteShadowCycleResult> {
  const result: LateFavoriteShadowCycleResult = {
    opened: 0, resolved: 0, snapshots: 0, evaluated: 0, matched: 0, reasons: [], at: new Date().toISOString(),
  };
  if (!lateFavoriteShadowEnabled()) { result.reasons.push('disabled (KALSHI_LATE_FAVORITE=off)'); _lastCycle = result; return result; }
  await ensureKalshiLateFavoriteShadowTables();

  result.resolved = await resolveLateFavoriteShadowTrades(userId).catch(() => 0);
  // Event outcome grading (Dec 14): closed shadow trades write
  // kalshi_brain_outcomes idempotently; expired rows get their
  // late-settlement re-check inside the sync. Shadow record only.
  await syncClosedKalshiEventOutcomes(userId).catch(() => 0);
  await pruneKalshiPriceSnapshots().catch(() => -1);

  const { rows: openCountRows } = await pool.query(
    `SELECT count(*)::int AS n FROM kalshi_late_favorite_shadow_trades WHERE user_id=$1 AND status='open'`, [userId]);
  let openTotal = Number(openCountRows[0]?.n ?? 0);
  const now = Date.now();
  const oddsBudget = { left: ODDS_CALL_CAP() };

  const tryOpen = async (ins: () => Promise<number | null>): Promise<boolean> => {
    if (result.opened >= MAX_PER_CYCLE() || openTotal >= MAX_OPEN()) return false;
    const id = await ins().catch(() => null);
    if (!id) return false;
    openTotal++; result.opened++;
    return true;
  };

  // ── SPORTS: in-window game-winner markets vs the de-vigged book ──────
  const source = configuredOddsSource();
  if (!source) {
    result.reasons.push('sports: idle — no odds API key configured (ODDSPAPI_KEY / ODDS_API_KEY); the weather half still runs');
  } else {
    for (const league of LEAGUES) {
      try {
        const games = await fetchLateFavGames(league).catch((e: any) => {
          result.reasons.push(`${league.key}: Kalshi markets unavailable (${e.message})`);
          return [] as LateFavGame[];
        });
        // Window first, odds second: only games ending inside the late
        // window justify spending odds-API calls at all.
        const inWindow = games.filter((g) => {
          const m = minutesToEnd(new Date(g.expectedEndTime).getTime(), now);
          return Number.isFinite(m) && m >= WINDOW_MIN_MIN() && m <= WINDOW_MAX_MIN();
        });
        if (!inWindow.length) continue;
        const bookGames = source === 'oddspapi'
          ? await fetchOddsPapiGames(league, defaultFetcher, oddsBudget).catch(() => [] as BookGame[])
          : await fetchOddsApiGames(league, defaultFetcher).catch(() => [] as BookGame[]);
        if (!bookGames.length) { result.reasons.push(`${league.key}: ${inWindow.length} in-window game(s) but no book games returned (${source})`); continue; }

        for (const game of inWindow) {
          result.evaluated++;
          const bg = matchKalshiGame(game, bookGames);
          if (!bg) continue;   // unmatched or ambiguous — skip, never guess
          result.matched++;
          const probs = devigTwoWay(bg.sides[0].priceDec, bg.sides[1].priceDec);
          if (!probs) continue;
          const startMs = new Date(bg.commenceTime).getTime();
          // Sanity: the book game must have started (or be about to) — a
          // far-future start next to a near Kalshi end is bad data, skip.
          if (!Number.isFinite(startMs) || startMs > now + 15 * 60_000) continue;
          const mins = minutesToEnd(new Date(game.expectedEndTime).getTime(), now);

          const snapRows: KalshiPriceSnapshotInput[] = [];
          const openedTickers = new Set<string>();
          for (const sideIdx of [0, 1] as const) {
            const side = game.sides[sideIdx];
            const bi = bookSideIndexFor(game, sideIdx, bg);
            if (bi < 0) continue;
            const modelProbPct = probs[bi] * 100;
            const ask = side.yesAsk > 0 ? side.yesAsk : kalshiYesPriceCents(side);
            const spread = side.yesBid > 0 ? ask - side.yesBid : SPREAD_MAX_CENTS() + 1;
            const liquidity = Math.max(side.openInterest || 0, side.volume || 0);
            const edge = edgeAfterFeesPts(modelProbPct, ask);
            snapRows.push({
              lane: LANE, userId, marketTicker: side.ticker, eventTicker: game.eventTicker, seriesTicker: game.seriesTicker,
              yesBidCents: side.yesBid, yesAskCents: side.yesAsk, lastPriceCents: side.lastPrice, volume: side.volume, kind: 'interval',
            });
            if (!lateFavEntryQualifies({
              minutesToEnd: mins, askCents: ask, spreadCents: spread, edgeAfterFeesPts: edge, liquidity,
              maxWindowMin: WINDOW_MAX_MIN(), minWindowMin: WINDOW_MIN_MIN(),
              minEntryCents: MIN_ENTRY_CENTS(), maxEntryCents: MAX_ENTRY_CENTS(), minEdgePts: MIN_EDGE_PTS(),
              spreadMaxCents: SPREAD_MAX_CENTS(), minLiquidity: MIN_LIQUIDITY(),
            })) continue;
            const { rows: dup } = await pool.query(
              `SELECT id FROM kalshi_late_favorite_shadow_trades WHERE user_id=$1 AND ticker=$2 AND status='open'`, [userId, side.ticker]);
            if (dup.length) continue;
            const feePct = lateFavFeePct(ask / 100);
            const notional = NOTIONAL_USD();
            const category = `sports:${league.key}`;
            const modelSource = `${bg.source}:${bg.bookmaker}`;
            const opened = await tryOpen(async () => {
              const ins = await pool.query(
                `INSERT INTO kalshi_late_favorite_shadow_trades
                   (user_id, strategy, category, subject, opponent, league, series_ticker, event_ticker, ticker,
                    entry_price_cents, entry_bid_cents, entry_ask_cents, model_prob_pct, edge_cents, model_source,
                    minutes_to_close_at_entry, liquidity, event_end_time, contracts, notional_usd, fee_pct, cost_model)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,'placeholder')
                 ON CONFLICT (user_id, ticker) WHERE status='open' DO NOTHING RETURNING id`,
                [userId, STRATEGY, category, bg.sides[bi].team, bg.sides[bi === 0 ? 1 : 0].team, league.key,
                 game.seriesTicker, game.eventTicker, side.ticker, ask, side.yesBid || null, side.yesAsk || null,
                 modelProbPct, edge, modelSource, mins, liquidity, game.expectedEndTime || null,
                 notional / (ask / 100), notional, feePct]).catch(() => ({ rows: [] as any[] }));
              const tradeId = ins.rows[0]?.id;
              if (!tradeId) return null;
              await pool.query(
                `INSERT INTO kalshi_late_favorite_shadow_context
                   (trade_id, user_id, strategy, category, ticker, model_prob_pct, model_source,
                    market_ask_cents, market_bid_cents, edge_after_fees_pts, spread_cents, liquidity,
                    minutes_to_close, hour_utc, book_home_price_dec, book_away_price_dec, maker_entry_cents)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) ON CONFLICT (trade_id) DO NOTHING`,
                [tradeId, userId, STRATEGY, category, side.ticker, modelProbPct, modelSource, ask,
                 side.yesBid || null, edge, spread, liquidity, mins, new Date().getUTCHours(),
                 bg.sides[0].priceDec, bg.sides[1].priceDec, side.yesBid || null]).catch(() => {});
              return tradeId as number;
            });
            if (opened) openedTickers.add(side.ticker);
          }
          for (const s of snapRows) if (openedTickers.has(s.marketTicker)) s.kind = 'decision';
          result.snapshots += await recordKalshiPriceSnapshots(snapRows);
        }
      } catch (err: any) {
        result.reasons.push(`${league.key}: ${err.message}`);
      }
    }
  }

  // ── WEATHER: in-window high-temp brackets vs the ensemble model ──────
  for (const key of ALL_CITY_KEYS) {
    const city = WEATHER_CITIES[key];
    try {
      const event = await getKalshiCryptoEvent(city.series).catch(() => null);
      if (!event || !event.brackets.length) continue;
      const mins = minutesToEnd(new Date(event.closeTime).getTime(), now);
      if (!Number.isFinite(mins) || mins < WINDOW_MIN_MIN() || mins > WINDOW_MAX_MIN()) continue; // the weather lane owns the rest of the day
      result.evaluated++;
      const targetDate = localDateInTz(new Date(event.closeTime).getTime() - 6 * 3600_000, city.tz);
      const pool2 = await fetchWeatherMembers(city, targetDate);
      if (!pool2.members.length) { result.reasons.push(`${city.name}: in window but no ensemble members — no entries`); continue; }
      const guard = biasGuardBlocks(pool2.medianF, event.brackets, num('KALSHI_WEATHER_SHADOW_MAX_BIAS_DEGREES', 3));
      if (guard.blocked) {
        result.reasons.push(`${city.name}: SKIP entries — ensemble median ${pool2.medianF.toFixed(1)}°F vs market favorite mid ${guard.favoriteMid?.toFixed(1)}°F (station-bias guard); snapshots recorded`);
      }
      const snapRows: KalshiPriceSnapshotInput[] = event.brackets.map((b) => ({
        lane: LANE, userId, marketTicker: b.ticker, eventTicker: event.eventTicker, seriesTicker: city.series,
        yesBidCents: b.yesBid, yesAskCents: b.yesAsk, lastPriceCents: b.yesProbability, volume: b.volume, kind: 'interval' as const,
      }));
      const openedTickers = new Set<string>();
      if (!guard.blocked) {
        for (const b of event.brackets) {
          if (!b.hasLiquidity) continue;
          const ask = b.yesAsk > 0 ? b.yesAsk : b.yesProbability;
          const spread = b.yesBid > 0 ? ask - b.yesBid : SPREAD_MAX_CENTS() + 1;
          const modelProbPct = Math.round(bucketProbFromMembers(pool2.members, b) * 1000) / 10;
          const edge = edgeAfterFeesPts(modelProbPct, ask);
          const liquidity = b.volume || 0;
          if (!lateFavEntryQualifies({
            minutesToEnd: mins, askCents: ask, spreadCents: spread, edgeAfterFeesPts: edge, liquidity,
            maxWindowMin: WINDOW_MAX_MIN(), minWindowMin: WINDOW_MIN_MIN(),
            minEntryCents: MIN_ENTRY_CENTS(), maxEntryCents: MAX_ENTRY_CENTS(), minEdgePts: MIN_EDGE_PTS(),
            spreadMaxCents: SPREAD_MAX_CENTS(), minLiquidity: MIN_LIQUIDITY(),
          })) continue;
          const { rows: dup } = await pool.query(
            `SELECT id FROM kalshi_late_favorite_shadow_trades WHERE user_id=$1 AND ticker=$2 AND status='open'`, [userId, b.ticker]);
          if (dup.length) continue;
          const feePct = lateFavFeePct(ask / 100);
          const notional = NOTIONAL_USD();
          const category = `weather:${city.code}`;
          const opened = await tryOpen(async () => {
            const ins = await pool.query(
              `INSERT INTO kalshi_late_favorite_shadow_trades
                 (user_id, strategy, category, subject, city_code, city_name, series_ticker, event_ticker, ticker,
                  subtitle, target_date, entry_price_cents, entry_bid_cents, entry_ask_cents, model_prob_pct,
                  edge_cents, model_source, minutes_to_close_at_entry, liquidity, event_end_time,
                  contracts, notional_usd, fee_pct, cost_model)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,'placeholder')
               ON CONFLICT (user_id, ticker) WHERE status='open' DO NOTHING RETURNING id`,
              [userId, STRATEGY, category, city.code, city.code, city.name, city.series, event.eventTicker, b.ticker,
               b.subtitle, targetDate, ask, b.yesBid || null, b.yesAsk || null, modelProbPct, edge,
               'weather_ensemble', mins, liquidity, event.closeTime || null,
               notional / (ask / 100), notional, feePct]).catch(() => ({ rows: [] as any[] }));
            const tradeId = ins.rows[0]?.id;
            if (!tradeId) return null;
            await pool.query(
              `INSERT INTO kalshi_late_favorite_shadow_context
                 (trade_id, user_id, strategy, category, ticker, model_prob_pct, model_source,
                  market_ask_cents, market_bid_cents, edge_after_fees_pts, spread_cents, liquidity,
                  minutes_to_close, hour_utc, ensemble_members, ensemble_median_f, maker_entry_cents)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) ON CONFLICT (trade_id) DO NOTHING`,
              [tradeId, userId, STRATEGY, category, b.ticker, modelProbPct, 'weather_ensemble', ask,
               b.yesBid || null, edge, spread, liquidity, mins, new Date().getUTCHours(),
               pool2.members.length, pool2.medianF, b.yesBid || null]).catch(() => {});
            return tradeId as number;
          });
          if (opened) openedTickers.add(b.ticker);
        }
      }
      for (const s of snapRows) if (openedTickers.has(s.marketTicker)) s.kind = 'decision';
      result.snapshots += await recordKalshiPriceSnapshots(snapRows);
    } catch (err: any) {
      result.reasons.push(`${city.name}: ${err.message}`);
    }
  }

  _lastCycle = result;
  return result;
}

// ── resolver ────────────────────────────────────────────────────────────────
/** Close open shadow positions from Kalshi's posted result; while a
 *  position is still open, fold the latest price into its excursion
 *  record. A market closed without a result 72h+ after entry expires
 *  excluded from stats. */
export async function resolveLateFavoriteShadowTrades(userId: number): Promise<number> {
  await ensureKalshiLateFavoriteShadowTables();
  const { rows } = await pool.query(
    `SELECT t.id, t.ticker, t.event_ticker, t.series_ticker, t.entry_price_cents, t.entry_bid_cents, t.fee_pct, t.opened_at,
            c.max_favorable_pct, c.max_adverse_pct
       FROM kalshi_late_favorite_shadow_trades t
       LEFT JOIN kalshi_late_favorite_shadow_context c ON c.trade_id = t.id
      WHERE t.user_id=$1 AND t.status='open'`, [userId]);
  let closed = 0;
  for (const t of rows) {
    try {
      const st = await getKalshiMarketStatus(String(t.ticker));
      if (!st) continue;
      if (st.result === 'yes' || st.result === 'no') {
        const yes = st.result === 'yes';
        const ret = lateFavSettlementReturnPct(Number(t.entry_price_cents), yes, Number(t.fee_pct) || 0);
        const gross = yes ? ((100 - Number(t.entry_price_cents)) / Number(t.entry_price_cents)) * 100 : -100;
        const makerRet = makerCounterfactualReturnPct(Number(t.entry_bid_cents), yes);
        await pool.query(
          `UPDATE kalshi_late_favorite_shadow_trades
              SET status='closed', result=$2, exit_price_cents=$3, exit_reason='settlement',
                  gross_return_pct=$4, return_pct=$5, r_multiple=$6, closed_at=now()
            WHERE id=$1 AND status='open'`,
          [t.id, st.result, yes ? 100 : 0, gross, ret, ret / 100]);
        await pool.query(
          `UPDATE kalshi_late_favorite_shadow_context
              SET closed_at=now(), exit_reason='settlement',
                  hold_minutes=extract(epoch from (now() - $2::timestamptz)) / 60, net_pct=$3, maker_return_pct=$4
            WHERE trade_id=$1`,
          [t.id, t.opened_at, ret, makerRet]).catch(() => {});
        await recordKalshiPriceSnapshots([{
          lane: LANE, userId, marketTicker: String(t.ticker), eventTicker: t.event_ticker, seriesTicker: t.series_ticker,
          yesBidCents: st.yesBid, yesAskCents: st.yesAsk, lastPriceCents: st.lastPrice, kind: 'settlement',
        }]);
        closed++;
      } else if ((st.status === 'closed' || st.status === 'finalized')
        && Date.now() - new Date(t.opened_at).getTime() > 72 * 3600_000) {
        await pool.query(
          `UPDATE kalshi_late_favorite_shadow_trades
              SET status='expired', exit_reason='no_result_72h', exclude_from_stats=true, closed_at=now()
            WHERE id=$1 AND status='open'`, [t.id]);
        closed++;
      } else {
        // Still open: track how far the price ran for/against the entry.
        const cur = st.lastPrice > 0 ? st.lastPrice
          : (st.yesBid > 0 && st.yesAsk > 0 ? Math.round((st.yesBid + st.yesAsk) / 2) : 0);
        if (cur > 0) {
          const step = excursionStep(
            { maxFavorablePct: t.max_favorable_pct == null ? null : Number(t.max_favorable_pct),
              maxAdversePct: t.max_adverse_pct == null ? null : Number(t.max_adverse_pct) },
            Number(t.entry_price_cents), cur);
          await pool.query(
            `UPDATE kalshi_late_favorite_shadow_context SET max_favorable_pct=$2, max_adverse_pct=$3 WHERE trade_id=$1`,
            [t.id, step.maxFavorablePct, step.maxAdversePct]).catch(() => {});
        }
      }
    } catch { /* fail-soft per position */ }
  }
  return closed;
}

// ── bucket stats ────────────────────────────────────────────────────────────
export interface LateFavBucketStat { strategy: string; dim: string; bucket: string; n: number; medianNet: number; winRate: number; verdict: 'favor' | 'avoid' | 'learning' }
export function lateFavBucketsOf(c: {
  category?: string | null; edge_after_fees_pts?: number | null; model_prob_pct?: number | null;
  minutes_to_close?: number | null; model_source?: string | null;
}): Record<string, string> {
  const b: Record<string, string> = {};
  if (c.category) b.category = c.category;
  if (c.edge_after_fees_pts != null) b.edge = c.edge_after_fees_pts < 5 ? '3-5pts' : c.edge_after_fees_pts < 8 ? '5-8pts' : '8pts+';
  if (c.model_prob_pct != null) b.prob = c.model_prob_pct < 90 ? '85-90%' : c.model_prob_pct < 95 ? '90-95%' : '95%+';
  if (c.minutes_to_close != null) b.window = c.minutes_to_close < 15 ? '0-15m' : c.minutes_to_close < 30 ? '15-30m' : '30-60m';
  if (c.model_source) b.source = c.model_source.split(':')[0];
  return b;
}
function quantile(s: number[], q: number) { if (!s.length) return 0; const p = (s.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p); return s[lo] + (s[hi] - s[lo]) * (p - lo); }
export function aggregateLateFavStats(rows: any[]): LateFavBucketStat[] {
  const g = new Map<string, number[]>();
  for (const r of rows) {
    const v = Number(r.net_pct); if (!Number.isFinite(v)) continue;
    for (const [dim, bucket] of Object.entries({ ...lateFavBucketsOf(r), all: 'all' })) {
      const k = `${STRATEGY}|${dim}|${bucket}`; (g.get(k) ?? g.set(k, []).get(k)!).push(v);
    }
  }
  return Array.from(g.entries()).map(([k, v]) => {
    const [strategy, dim, bucket] = k.split('|'); const s = v.slice().sort((a, b) => a - b); const med = quantile(s, 0.5);
    const verdict: LateFavBucketStat['verdict'] = s.length >= 15 ? (med > 0.5 ? 'favor' : med < -1 ? 'avoid' : 'learning') : 'learning';
    return { strategy, dim, bucket, n: s.length, medianNet: med, winRate: s.filter((x) => x > 0).length / s.length, verdict };
  });
}

// ── report (panel) ──────────────────────────────────────────────────────────
export interface KalshiLateFavoriteShadowReport {
  enabled: boolean;
  strategy: string;
  gates: { windowMaxMin: number; windowMinMin: number; minEdgePts: number; minEntryCents: number; maxEntryCents: number; spreadMaxCents: number };
  activation: { oddspapiKeyConfigured: boolean; oddsApiKeyConfigured: boolean; activeSource: 'oddspapi' | 'oddsapi' | null };
  summary: {
    openCount: number; closedCount: number; wins: number; winRate: number | null;
    avgReturnPct: number | null; avgR: number | null; estNetPnlUsd: number;
    snapshots: number; lastOpenedAt: string | null; lastClosedAt: string | null;
  };
  accountSim?: KalshiAccountSimResult;
  readiness: {
    windowDays: number; resolvedCount: number; minResolved: number;
    avgNetPct: number | null; noLosingWeek: boolean;
    currentWeekLosing: boolean; priorWeekLosing: boolean;
    replayDrawdownPct: number | null; maxDrawdownPct: number;
    ready: boolean; checks: LateFavReadiness['checks'];
  };
  takerMaker: { closedCount: number; takerNetPnlUsd: number; makerNetPnlUsd: number };
  byCategory: Array<{ category: string; trades: number; wins: number; win_rate: number | null; avg_return_pct: number | null; est_net_pnl_usd: number }>;
  openPositions: any[];
  recentCloses: any[];
  bucketStats: LateFavBucketStat[];
  lastCycle: LateFavoriteShadowCycleResult | null;
}

export async function getKalshiLateFavoriteShadowReport(userId: number, days = 30): Promise<KalshiLateFavoriteShadowReport> {
  const windowDays = Number.isFinite(days) ? Math.max(1, Math.min(365, Math.floor(days))) : 30;
  await ensureKalshiLateFavoriteShadowTables();
  const validWhere = `user_id=$1 AND status='closed' AND exclude_from_stats IS NOT TRUE
    AND return_pct IS NOT NULL AND closed_at >= now() - ($2::int * interval '1 day')`;
  const simOn = accountSimEnabled();
  const [summaryRes, byCategoryRes, openRes, recentRes, statsRows, snapshots, closesRes, takerMakerRes, readinessRes] = await Promise.all([
    pool.query(
      `SELECT (SELECT count(*)::int FROM kalshi_late_favorite_shadow_trades WHERE user_id=$1 AND status='open') AS open_count,
         count(*)::int AS closed_count,
         (count(*) FILTER (WHERE return_pct > 0))::int AS wins,
         CASE WHEN count(*) > 0 THEN (count(*) FILTER (WHERE return_pct > 0))::float / count(*)::float END AS win_rate,
         avg(return_pct)::float AS avg_return_pct, avg(r_multiple)::float AS avg_r,
         COALESCE(sum(notional_usd * return_pct / 100), 0)::float AS est_net_pnl_usd,
         (SELECT max(opened_at) FROM kalshi_late_favorite_shadow_trades WHERE user_id=$1) AS last_opened_at,
         max(closed_at) AS last_closed_at
       FROM kalshi_late_favorite_shadow_trades WHERE ${validWhere}`, [userId, windowDays]),
    pool.query(
      `SELECT category, count(*)::int AS trades,
         (count(*) FILTER (WHERE return_pct > 0))::int AS wins,
         ((count(*) FILTER (WHERE return_pct > 0))::float / count(*)::float) AS win_rate,
         avg(return_pct)::float AS avg_return_pct,
         COALESCE(sum(notional_usd * return_pct / 100), 0)::float AS est_net_pnl_usd
       FROM kalshi_late_favorite_shadow_trades WHERE ${validWhere} GROUP BY category ORDER BY trades DESC`,
      [userId, windowDays]),
    pool.query(
      `SELECT t.id, t.category, t.subject, t.opponent, t.ticker, t.subtitle, t.entry_price_cents,
         t.model_prob_pct, t.edge_cents, t.model_source, t.minutes_to_close_at_entry,
         t.contracts, t.notional_usd, t.opened_at, t.event_end_time
       FROM kalshi_late_favorite_shadow_trades t
       WHERE t.user_id=$1 AND t.status='open' ORDER BY t.opened_at DESC LIMIT 30`, [userId]),
    pool.query(
      `SELECT t.id, t.category, t.subject, t.opponent, t.ticker, t.subtitle, t.entry_price_cents,
         t.result, t.return_pct, t.r_multiple, t.exit_reason, t.closed_at, t.model_prob_pct, t.edge_cents,
         c.maker_return_pct
       FROM kalshi_late_favorite_shadow_trades t
       LEFT JOIN kalshi_late_favorite_shadow_context c ON c.trade_id = t.id
       WHERE t.user_id=$1 AND t.status='closed' AND t.exclude_from_stats IS NOT TRUE AND t.return_pct IS NOT NULL
         AND t.closed_at >= now() - ($2::int * interval '1 day')
       ORDER BY t.closed_at DESC LIMIT 10`, [userId, windowDays]),
    pool.query(
      `SELECT c.category, c.edge_after_fees_pts, c.model_prob_pct, c.minutes_to_close, c.model_source, c.net_pct
       FROM kalshi_late_favorite_shadow_context c JOIN kalshi_late_favorite_shadow_trades t ON t.id = c.trade_id
       WHERE c.user_id=$1 AND c.closed_at IS NOT NULL AND c.net_pct IS NOT NULL AND t.exclude_from_stats IS NOT TRUE
         AND c.closed_at >= now() - interval '60 days'`, [userId]),
    countKalshiPriceSnapshots(LANE, userId),
    simOn
      ? pool.query(
        `SELECT return_pct::float AS return_pct
         FROM kalshi_late_favorite_shadow_trades
         WHERE ${validWhere}
         ORDER BY closed_at ASC, id ASC`, [userId, windowDays])
      : Promise.resolve(null),
    pool.query(
      `SELECT count(*)::int AS n,
         COALESCE(sum(t.notional_usd * t.return_pct / 100), 0)::float AS taker_net,
         COALESCE(sum(t.notional_usd * c.maker_return_pct / 100), 0)::float AS maker_net
       FROM kalshi_late_favorite_shadow_trades t
       JOIN kalshi_late_favorite_shadow_context c ON c.trade_id = t.id
       WHERE t.user_id=$1 AND t.status='closed' AND t.exclude_from_stats IS NOT TRUE
         AND t.return_pct IS NOT NULL AND c.maker_return_pct IS NOT NULL
         AND t.closed_at >= now() - ($2::int * interval '1 day')`, [userId, windowDays]),
    // Readiness is graded on a fixed 90-day lookback, independent of the
    // panel's display window — the bar does not move with the toggle.
    pool.query(
      `SELECT return_pct::float AS return_pct, notional_usd::float AS notional_usd, closed_at
       FROM kalshi_late_favorite_shadow_trades
       WHERE user_id=$1 AND status='closed' AND exclude_from_stats IS NOT TRUE AND return_pct IS NOT NULL
         AND closed_at >= now() - interval '90 days'
       ORDER BY closed_at ASC, id ASC`, [userId]),
  ]);
  const s = summaryRes.rows[0] || {};
  const accountSim = simOn
    ? accountReplay((((closesRes as any)?.rows || []) as any[]).map((r: any) => Number(r.return_pct)))
    : undefined;

  const rRows = (readinessRes.rows || []) as any[];
  const rPcts = rRows.map((r) => Number(r.return_pct)).filter(Number.isFinite);
  const rAvg = rPcts.length ? rPcts.reduce((a, b) => a + b, 0) / rPcts.length : null;
  const rReplay = accountReplay(rPcts);
  const flags = weeklyLosingFlags(
    rRows.map((r) => ({ closedAtMs: new Date(r.closed_at).getTime(), pnlUsd: Number(r.notional_usd) * Number(r.return_pct) / 100 })),
    Date.now());
  const readinessEval = lateFavReadiness({
    resolvedCount: rPcts.length, avgNetPct: rAvg,
    noLosingWeek: flags.noLosingWeek, replayDrawdownPct: rReplay.maxDrawdownPct,
  });

  const tm = takerMakerRes.rows[0] || {};
  return {
    enabled: lateFavoriteShadowEnabled(),
    strategy: STRATEGY,
    gates: {
      windowMaxMin: WINDOW_MAX_MIN(), windowMinMin: WINDOW_MIN_MIN(), minEdgePts: MIN_EDGE_PTS(),
      minEntryCents: MIN_ENTRY_CENTS(), maxEntryCents: MAX_ENTRY_CENTS(), spreadMaxCents: SPREAD_MAX_CENTS(),
    },
    activation: {
      oddspapiKeyConfigured: !!process.env.ODDSPAPI_KEY,
      oddsApiKeyConfigured: !!process.env.ODDS_API_KEY,
      activeSource: configuredOddsSource(),
    },
    ...(accountSim ? { accountSim } : {}),
    summary: {
      openCount: Number(s.open_count ?? 0), closedCount: Number(s.closed_count ?? 0),
      wins: Number(s.wins ?? 0), winRate: s.win_rate == null ? null : Number(s.win_rate),
      avgReturnPct: s.avg_return_pct == null ? null : Number(s.avg_return_pct),
      avgR: s.avg_r == null ? null : Number(s.avg_r),
      estNetPnlUsd: Number(s.est_net_pnl_usd ?? 0),
      snapshots, lastOpenedAt: s.last_opened_at ?? null, lastClosedAt: s.last_closed_at ?? null,
    },
    readiness: {
      windowDays: 90, resolvedCount: rPcts.length, minResolved: LATE_FAV_BAR.minResolved,
      avgNetPct: rAvg, noLosingWeek: flags.noLosingWeek,
      currentWeekLosing: flags.currentWeekLosing, priorWeekLosing: flags.priorWeekLosing,
      replayDrawdownPct: rReplay.maxDrawdownPct, maxDrawdownPct: LATE_FAV_BAR.maxDrawdownPct,
      ready: readinessEval.ready, checks: readinessEval.checks,
    },
    takerMaker: {
      closedCount: Number(tm.n ?? 0),
      takerNetPnlUsd: Number(tm.taker_net ?? 0),
      makerNetPnlUsd: Number(tm.maker_net ?? 0),
    },
    byCategory: byCategoryRes.rows.map((r: any) => ({
      category: r.category, trades: Number(r.trades), wins: Number(r.wins),
      win_rate: r.win_rate == null ? null : Number(r.win_rate),
      avg_return_pct: r.avg_return_pct == null ? null : Number(r.avg_return_pct),
      est_net_pnl_usd: Number(r.est_net_pnl_usd ?? 0),
    })),
    openPositions: openRes.rows,
    recentCloses: recentRes.rows,
    bucketStats: aggregateLateFavStats(statsRows.rows),
    lastCycle: _lastCycle,
  };
}

// ── boot wiring (mirrors the other Kalshi shadow lanes) ─────────────────────
let _ownerId: number | null = null;
async function resolveOwnerUserId(): Promise<number | null> {
  if (_ownerId) return _ownerId;
  const env = Number(process.env.KALSHI_LATE_FAVORITE_USER_ID);
  if (Number.isFinite(env) && env > 0) { _ownerId = env; return _ownerId; }
  try {
    const { rows } = await pool.query(`SELECT id FROM users WHERE is_admin = true ORDER BY id LIMIT 1`);
    _ownerId = rows[0]?.id ?? 1;
  } catch { _ownerId = 1; }
  return _ownerId;
}

let _started = false;
let _idleLogged = false;
/** Start the lane tick (every 5 min by default — the late window is
 *  short). Idempotent; never throws. With no odds key the SPORTS half
 *  idles (one log line) while the weather half runs keyless. */
export function startKalshiLateFavoriteShadow(): void {
  if (_started) return;
  _started = true;
  if (!lateFavoriteShadowEnabled()) { console.log('[kalshi-late-favorite] disabled (KALSHI_LATE_FAVORITE=off).'); return; }
  if (!configuredOddsSource() && !_idleLogged) {
    _idleLogged = true;
    console.log('[kalshi-late-favorite] sports half idle — no odds API key configured (ODDSPAPI_KEY / ODDS_API_KEY). Weather half is keyless and active.');
  }
  const tick = async () => {
    try {
      const uid = await resolveOwnerUserId();
      if (uid) await runKalshiLateFavoriteShadowCycle(uid);
      loopTick('kalshi-late-favorite');
    } catch (e: any) { console.error('[kalshi-late-favorite] tick failed (non-fatal):', e?.message ?? e); }
  };
  setTimeout(tick, 6 * 60_000).unref?.();
  setInterval(tick, EVERY_MS()).unref?.();
  console.log('[kalshi-late-favorite] started — SHADOW lane on late-window favorites vs book/ensemble models (no Kalshi credentials, no orders).');
}
