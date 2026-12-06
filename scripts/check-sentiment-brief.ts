/**
 * Daily Sentiment Brief — verification checks (2026-12-05).
 *
 * Run:  node --import tsx/esm scripts/check-sentiment-brief.ts
 *
 * No database and no network are touched: assembly runs on mocked parts,
 * the service runs on mocked sources + an in-memory store with a
 * controllable clock, the fail-open consult is the kill switch (which
 * returns before any source/store is touched), and the consumer wiring
 * is pinned by source checks — the FX engine calling the SHARED mood
 * counter (its inline copy is gone), the brief line + crash warning at
 * the scan surface, one brief line in each Kalshi prompt with the
 * byte-identical-when-absent pattern, and the sentiment stamps on both
 * shadow context INSERTs.
 *
 *   A. scoreHeadlineMood — parity with the engine's original inline count.
 *   B. assembleSentimentBrief — full mocked parts.
 *   C. Partial failure → unavailable fields, brief still serves.
 *   D. Crash-flag threshold edges (exactly at threshold = on).
 *   E. Cadence — 4h refresh, UTC-day rollover, stored-brief read path.
 *   F. Kill switch SENTIMENT_BRIEF=off.
 *   G. Stamps + formatting.
 *   H. Source pins — consumer wiring.
 */
import { readFileSync } from 'node:fs';
import {
  SENTIMENT_BRIEF_VERSION, SENTIMENT_BRIEF_REFRESH_MS,
  sentimentBriefOn, scoreHeadlineMood, computeCrashVerdict,
  assembleSentimentBrief, isSentimentBriefFresh, isTodayUtc,
  formatSentimentBriefLine, formatSentimentCrashWarning, sentimentStampOf,
  createSentimentBriefService, getSentimentBrief,
  type SentimentBrief, type SentimentBriefParts, type SentimentBriefSources, type SentimentBriefStore,
} from '../server/services/sentiment-brief';
import { buildJudgePrompt, type PerpJudgeCandidate } from '../server/services/kalshi-perp-ai-judge';
import { buildPerpWatchPlanPrompt, type PerpDeepStudyInput } from '../server/services/kalshi-perp-watch-plans';

let failures = 0;
function check(name: string, cond: boolean, detail = ''): void {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!cond) failures++;
}
const src = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

const T0 = Date.UTC(2026, 11, 5, 12, 0, 0); // Sat Dec 5, 2026, 12:00 UTC

// ── A. Mood parity with the ORIGINAL inline implementation ───────────────
// The pre-refactor fetchNewsContext counting, copied verbatim as the
// reference (operates on {headline} items, first 10).
function referenceMood(marketNews: Array<{ headline?: string }>): string {
  let bullish = 0, bearish = 0;
  for (const n of marketNews.slice(0, 10)) {
    const h = (n.headline || '').toLowerCase();
    if (h.includes('rally') || h.includes('surge') || h.includes('gain') || h.includes('rise') || h.includes('bullish') || h.includes('boost')) bullish++;
    if (h.includes('fall') || h.includes('drop') || h.includes('crash') || h.includes('bear') || h.includes('decline') || h.includes('slump')) bearish++;
  }
  return bullish > bearish + 1 ? 'bullish' : bearish > bullish + 1 ? 'bearish' : 'neutral';
}
const moodCases: string[][] = [
  [],
  ['Stocks rally to record', 'Bitcoin surge continues'],
  ['Markets fall hard', 'Crypto crash deepens', 'Stocks decline again'],
  ['Stocks rally', 'Markets fall'],                                  // 1–1 → neutral (margin)
  ['Stocks rally', 'Bonds gain', 'Markets fall'],                    // 2–1 → neutral (margin)
  ['Stocks rally', 'Bonds gain', 'Gold rises', 'Markets fall'],      // 3–1 → bullish
  ['Stocks fall then rally in wild session'],                        // both words → counts both sides
  Array.from({ length: 12 }, (_, i) => i < 10 ? 'Stocks fall' : 'Stocks rally rally rally'), // slice(0,10)
];
moodCases.forEach((headlines, idx) => {
  const items = headlines.map((headline) => ({ headline }));
  check(`A${idx + 1} mood parity case ${idx + 1}`, scoreHeadlineMood(headlines) === referenceMood(items),
    `shared=${scoreHeadlineMood(headlines)} ref=${referenceMood(items)}`);
});

// ── B. Assembly from full mocked parts ───────────────────────────────────
const fullParts: SentimentBriefParts = {
  fearGreed: { value: 25, label: 'Fear', prevValue: 30 },
  tape: { BTC: -3.2, ETH: -2.1, SOL: 1.4 },
  liquidations24hUsd: null,
  headlines: ['Stocks rally on jobs data', 'Bitcoin surge continues'],
  calendarEvents: [
    { currency: 'USD', country: 'US', event: 'CPI Inflation Rate', time: '2026-12-05 13:30:00', impact: 'high', forecast: '3.1%', previous: '3.2%' },
    { currency: 'EUR', country: 'EU', event: 'ECB Speech', time: '2026-12-05 09:00:00', impact: 'low' },
    { currency: 'USD', country: 'US', event: 'FOMC Minutes', time: '2026-12-06 19:00:00', impact: 'high' },
    { currency: 'GBP', country: 'GB', event: 'BoE Rate Decision', time: '2026-12-05', impact: 'medium' },
  ],
};
const briefB = assembleSentimentBrief(fullParts, T0);
check('B1 briefVersion stamped', briefB.briefVersion === SENTIMENT_BRIEF_VERSION);
check('B2 utcDay + computedAt from the clock', briefB.utcDay === '2026-12-05' && briefB.computedAt === new Date(T0).toISOString());
check('B3 fear & greed carried with 24h change', briefB.fearGreed?.value === 25 && briefB.fearGreed?.label === 'Fear' && briefB.fearGreed?.change24h === -5);
check('B4 tape carried per asset', briefB.tape?.BTC === -3.2 && briefB.tape?.ETH === -2.1 && briefB.tape?.SOL === 1.4);
check('B5 mood scored from headlines', briefB.headlineMood === 'bullish');
check('B6 only today’s high-impact events survive', briefB.highImpactEvents?.length === 1 && briefB.highImpactEvents[0].event === 'CPI Inflation Rate');
check('B7 event currency tag preserved for per-pair filtering', briefB.highImpactEvents?.[0].currency === 'USD');
check('B8 liquidations unavailable reads null, never a number', briefB.liquidations24hUsd === null);
check('B9 calm tape + mild fear = no crash', briefB.crashFlag === false && briefB.crashReasons.length === 0);
check('B10 bare HH:MM event time counts as today', isTodayUtc('13:30', T0) === true);
check('B11 tomorrow’s datetime is not today', isTodayUtc('2026-12-06 08:30:00', T0) === false);

// ── C. Partial failure → unavailable fields ──────────────────────────────
const briefC = assembleSentimentBrief({
  fearGreed: null, tape: { BTC: -15.2, ETH: null, SOL: null },
  liquidations24hUsd: null, headlines: null, calendarEvents: null,
}, T0);
check('C1 failed fear & greed source → field unavailable', briefC.fearGreed === null);
check('C2 failed headlines source → mood unavailable', briefC.headlineMood === null);
check('C3 failed calendar source → events unavailable (null, not [])', briefC.highImpactEvents === null);
check('C4 surviving tape still fires the crash flag', briefC.crashFlag === true && briefC.crashReasons[0].includes('BTC down 15.2%'));
const briefEmpty = assembleSentimentBrief({
  fearGreed: null, tape: null, liquidations24hUsd: null, headlines: null, calendarEvents: null,
}, T0);
check('C5 every source down → brief still serves, all fields unavailable, no crash',
  briefEmpty.fearGreed === null && briefEmpty.tape === null && briefEmpty.headlineMood === null
  && briefEmpty.highImpactEvents === null && briefEmpty.crashFlag === false);
check('C6 out-of-range fear & greed is rejected, not clamped', assembleSentimentBrief({ ...fullParts, fearGreed: { value: 140, label: 'X', prevValue: null } }, T0).fearGreed === null);
check('C7 absent tape legs stay absent (null never becomes 0%)', briefC.tape?.ETH === null && briefC.tape?.SOL === null && briefC.tape?.BTC === -15.2);

// ── D. Crash-flag threshold edges (exactly at threshold = ON) ────────────
const calm: Parameters<typeof computeCrashVerdict>[0] = { btc24hPct: 0, eth24hPct: 0, fearGreed: 50, fearGreedChange24h: 0, liquidations24hUsd: null };
check('D1 BTC exactly −10% → crash', computeCrashVerdict({ ...calm, btc24hPct: -10 }).crash === true);
check('D2 BTC −9.99% → no crash', computeCrashVerdict({ ...calm, btc24hPct: -9.99 }).crash === false);
check('D3 ETH exactly −12% → crash', computeCrashVerdict({ ...calm, eth24hPct: -12 }).crash === true);
check('D4 ETH −11.99% → no crash', computeCrashVerdict({ ...calm, eth24hPct: -11.99 }).crash === false);
check('D5 liquidations exactly $1B → crash', computeCrashVerdict({ ...calm, liquidations24hUsd: 1_000_000_000 }).crash === true);
check('D6 liquidations $999,999,999 → no crash', computeCrashVerdict({ ...calm, liquidations24hUsd: 999_999_999 }).crash === false);
check('D7 F&G exactly 10 with exactly −5 change → crash', computeCrashVerdict({ ...calm, fearGreed: 10, fearGreedChange24h: -5 }).crash === true);
check('D8 F&G 10 with only −4 change → no crash', computeCrashVerdict({ ...calm, fearGreed: 10, fearGreedChange24h: -4 }).crash === false);
check('D9 F&G 9 with no prior reading (change unknown) → no crash', computeCrashVerdict({ ...calm, fearGreed: 9, fearGreedChange24h: null }).crash === false);
check('D10 F&G 11 in freefall → no crash (value leg must also hold)', computeCrashVerdict({ ...calm, fearGreed: 11, fearGreedChange24h: -30 }).crash === false);
check('D11 all inputs unknown → no crash, no reasons', (() => { const v = computeCrashVerdict({ btc24hPct: null, eth24hPct: null, fearGreed: null, fearGreedChange24h: null, liquidations24hUsd: null }); return v.crash === false && v.reasons.length === 0; })());

// ── E. Cadence — mocked sources, in-memory store, controllable clock ────
function mockWorld() {
  const counts = { fearGreed: 0, tape: 0, liquidations: 0, headlines: 0, calendar: 0 };
  const sources: SentimentBriefSources = {
    fetchFearGreed: async () => { counts.fearGreed++; return { value: 25, label: 'Fear', prevValue: 30 }; },
    fetchTape: async () => { counts.tape++; return { BTC: -3.2, ETH: -2.1, SOL: 1.4 }; },
    fetchLiquidations: async () => { counts.liquidations++; return null; },
    fetchHeadlines: async () => { counts.headlines++; return ['Stocks rally on jobs data', 'Bitcoin surge continues']; },
    fetchCalendarEvents: async () => { counts.calendar++; return fullParts.calendarEvents; },
  };
  let stored: SentimentBrief | null = null;
  const store: SentimentBriefStore = {
    read: async () => stored,
    write: (b) => { stored = b; },
  };
  return { counts, sources, store, getStored: () => stored, setStored: (b: SentimentBrief | null) => { stored = b; } };
}
{
  const w = mockWorld();
  let nowMs = T0;
  const svc = createSentimentBriefService({ sources: w.sources, store: w.store, now: () => nowMs });
  const first = await svc.getBrief();
  check('E1 first need computes the brief', first?.utcDay === '2026-12-05' && w.counts.tape === 1);
  check('E2 computed brief is written to the store', w.getStored()?.computedAt === first?.computedAt);
  nowMs = T0 + 60 * 60 * 1000;
  const second = await svc.getBrief();
  check('E3 inside 4h → no recompute', second?.computedAt === first?.computedAt && w.counts.tape === 1);
  nowMs = T0 + SENTIMENT_BRIEF_REFRESH_MS + 60 * 1000;
  const third = await svc.getBrief();
  check('E4 past 4h → recompute', third?.computedAt !== first?.computedAt && w.counts.tape === 2);
}
{
  // A fresh stored brief is READ, not recomputed — a second service
  // instance (another engine/process) must not re-buy the sources.
  const w = mockWorld();
  w.setStored(assembleSentimentBrief(fullParts, T0 - 30 * 60 * 1000));
  const svc = createSentimentBriefService({ sources: w.sources, store: w.store, now: () => T0 });
  const read = await svc.getBrief();
  check('E5 fresh stored brief served without touching sources', read?.computedAt === w.getStored()?.computedAt && w.counts.tape === 0);
}
{
  // Day rollover: 90 minutes old but YESTERDAY's brief → recompute.
  const w = mockWorld();
  const lateYesterday = Date.UTC(2026, 11, 4, 23, 30, 0);
  w.setStored(assembleSentimentBrief(fullParts, lateYesterday));
  const svc = createSentimentBriefService({ sources: w.sources, store: w.store, now: () => Date.UTC(2026, 11, 5, 1, 0, 0) });
  const read = await svc.getBrief();
  check('E6 yesterday’s brief is never fresh, even inside 4h', read?.utcDay === '2026-12-05' && w.counts.tape === 1);
}
check('E7 freshness edge: exactly 4h old is stale', isSentimentBriefFresh(assembleSentimentBrief(fullParts, T0), T0 + SENTIMENT_BRIEF_REFRESH_MS) === false);
check('E8 freshness edge: 3h59m old is fresh', isSentimentBriefFresh(assembleSentimentBrief(fullParts, T0), T0 + SENTIMENT_BRIEF_REFRESH_MS - 60 * 1000) === true);
{
  // A throwing source degrades its field; the brief still assembles.
  const w = mockWorld();
  w.sources.fetchTape = async () => { throw new Error('coingecko down'); };
  const svc = createSentimentBriefService({ sources: w.sources, store: w.store, now: () => T0 });
  const b = await svc.getBrief();
  check('E9 throwing tape source → tape unavailable, brief still serves', b !== null && b.tape === null && b.fearGreed?.value === 25);
}

// ── F. Kill switch ────────────────────────────────────────────────────────
{
  const prev = process.env.SENTIMENT_BRIEF;
  process.env.SENTIMENT_BRIEF = 'off';
  try {
    check('F1 sentimentBriefOn() false when off', sentimentBriefOn() === false);
    const w = mockWorld();
    const svc = createSentimentBriefService({ sources: w.sources, store: w.store, now: () => T0 });
    check('F2 service returns null when off, sources untouched', (await svc.getBrief()) === null && w.counts.tape === 0);
    check('F3 shared getSentimentBrief() returns null when off', (await getSentimentBrief()) === null);
  } finally {
    if (prev === undefined) delete process.env.SENTIMENT_BRIEF; else process.env.SENTIMENT_BRIEF = prev;
  }
  check('F4 kill switch restores after env cleared', sentimentBriefOn() === true);
}

// ── G. Stamps + formatting ────────────────────────────────────────────────
{
  const stamp = sentimentStampOf(briefC);
  check('G1 stamp carries fear/greed, crash flag, BTC 24h', stamp.fearGreed === null && stamp.crashFlag === true && stamp.btc24h === -15.2);
  const stampFg = sentimentStampOf(briefB);
  check('G2 stamp reads the brief’s values', stampFg.fearGreed === 25 && stampFg.crashFlag === false && stampFg.btc24h === -3.2);
  const stampNull = sentimentStampOf(null);
  check('G3 no brief → all-NULL stamp (lane unchanged)', stampNull.fearGreed === null && stampNull.crashFlag === null && stampNull.btc24h === null);
  const line = formatSentimentBriefLine(briefB);
  check('G4 prompt line carries F&G, tape, mood, events', !!line && line.includes('Fear & Greed 25') && line.includes('BTC -3.2%') && line.includes('Headline mood: bullish') && line.includes('[USD] CPI Inflation Rate'));
  check('G5 all-unavailable brief formats to NO line (prompt untouched)', formatSentimentBriefLine(briefEmpty) === null);
  const warn = formatSentimentCrashWarning(briefC);
  check('G6 crash day → plain-words warning', !!warn && warn.startsWith('Crash conditions:') && warn.includes('never blocks a trade'));
  check('G7 calm day → no warning', formatSentimentCrashWarning(briefB) === null);
  const crashLine = formatSentimentBriefLine(briefC);
  check('G8 crash line names the flag + reason', !!crashLine && crashLine.includes('CRASH FLAG ON') && crashLine.includes('BTC down 15.2%'));
}

// ── H. Kalshi prompts: line present when given, byte-identical when not ──
{
  const candidate: PerpJudgeCandidate = {
    userId: 1, strategy: 'momentum', ticker: 'KXBTCPERP', underlying: 'BTC', direction: 'long',
    entryPrice: 100, score: 80, sessionEt: 'NY', spreadBps: 5, atrPct: 1.2,
    fundingRateAtEntry: null, htfAligned: true, h1Trend: 'BULLISH', h4Trend: 'BULLISH',
    vpPosition: null, adviceAtEntry: null, recentCloses: [100, 101], earningsWithin48h: null,
    tickerHistory: null, strategyRecord: null, bucketEvidence: null, accountContext: null,
  } as PerpJudgeCandidate;
  const baseJudge = buildJudgePrompt(candidate).user;
  const withBrief = buildJudgePrompt({ ...candidate, sentimentBriefLine: 'Fear & Greed 9 (Extreme Fear)' }).user;
  check('H1 judge prompt without the brief is the pre-build prompt', !baseJudge.includes('SENTIMENT BRIEF'));
  check('H2 judge prompt carries the brief line when given', withBrief.includes('MARKET SENTIMENT BRIEF (context only') && withBrief.includes('Fear & Greed 9 (Extreme Fear)'));
  const study: PerpDeepStudyInput = {
    userId: 1, ticker: 'KXBTCPERP', underlying: 'BTC', strategy: 'momentum',
    signalDirection: 'long', signalScore: 80, entryPrice: 100, slPct: 2,
    atrPct: 1.2, fundingRate: null, h1Trend: 'BULLISH', h4Trend: 'BULLISH',
    vpPosition: null, earningsWithin48h: null, recentCloses: [100, 101],
    tickerHistory: null, strategyRecord: null, bucketEvidence: null, accountContext: null,
  } as PerpDeepStudyInput;
  const basePlan = buildPerpWatchPlanPrompt(study).user;
  const planWithBrief = buildPerpWatchPlanPrompt({ ...study, sentimentBriefLine: 'Fear & Greed 9 (Extreme Fear)' }).user;
  check('H3 watch-plan prompt without the brief is the pre-build prompt', !basePlan.includes('SENTIMENT BRIEF'));
  check('H4 watch-plan prompt carries the brief line when given', planWithBrief.includes('MARKET SENTIMENT BRIEF (context only)') && planWithBrief.includes('Fear & Greed 9 (Extreme Fear)'));
}

// ── I. Source pins — consumer wiring ──────────────────────────────────────
{
  const lte = src('../server/services/live-trading-engine.ts');
  check('I1 FX engine calls the SHARED mood counter', lte.includes("scoreHeadlineMood(marketNews.map((n: any) => n.headline || ''))"));
  check('I2 the inline word-count is GONE from the FX engine', !lte.includes('bullish > bearish + 1'));
  check('I3 brief line rides the news context into the AI prompt', lte.includes('newsContext.sentimentBriefLine = formatSentimentBriefLine(sentimentBrief)') && lte.includes('DAILY SENTIMENT BRIEF'));
  check('I4 crash warning posts on the activity surface', lte.includes('formatSentimentCrashWarning(sentimentBrief)'));
  const kss = src('../server/services/kalshi-stock-shadow.ts');
  check('I5 Kalshi cycle passes ONE brief line to BOTH AI layers', (kss.match(/sentimentBriefLine: sbLine/g) || []).length === 2 && kss.includes('formatSentimentBriefLine(sbBrief)'));
  const cs = src('../server/services/crypto-shadow.ts');
  check('I6 crypto shadow context carries the stamp columns + INSERT values',
    cs.includes('ADD COLUMN IF NOT EXISTS sentiment_fear_greed') && cs.includes('sentiment_fear_greed, sentiment_crash_flag, sentiment_btc_24h')
    && cs.includes('sStamp.fearGreed, sStamp.crashFlag, sStamp.btc24h'));
  const sol = src('../server/services/sol-shadow-stats.ts');
  check('I7 sol shadow context carries the stamp columns + INSERT values',
    sol.includes('ADD COLUMN IF NOT EXISTS sentiment_fear_greed') && sol.includes('sStamp.fearGreed, sStamp.crashFlag, sStamp.btc24h'));
  const sb = src('../server/services/sentiment-brief.ts');
  check('I8 brief persists via runtime_state (ensure-DDL store)', sb.includes("BRIEF_SCOPE = 'sentiment_brief'") && sb.includes('saveRuntimeState') && sb.includes('getRuntimeStateStrict'));
  check('I9 liquidations source is the honest unavailable seam', sb.includes('fetchLiquidations: async () => null'));
}

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
