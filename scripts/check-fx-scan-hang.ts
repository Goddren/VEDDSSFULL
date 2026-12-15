/**
 * FX scan-hang root-fix checks (Dec 14).
 * Run: node --import tsx/esm scripts/check-fx-scan-hang.ts
 * Static pins + a unit test of the bounded rate limiter. No DB, no orders,
 * no network: the limiter test uses a throwaway in-memory provider.
 *
 * Root causes pinned shut:
 *  1. Sequential 8 pairs + unconditional 8.5s sleep/pair (68s on cache hits)
 *  2. Twelve Data limiter hardcoded free-tier 8/min, waitForSlot unbounded
 *     (24 calls/scan on cache expiry = 3min+ queue)
 *  3. Provider fetch() with no timeout (hung socket hangs the scan)
 *  4. HTF settle + news fetch unbounded (68 + queue + news + 150s AI > 300s)
 *  5. Watchdog cleared currentlyScanning while the abandoned scan still ran
 *     -> overlapping scans; its finally could clear the next scan's flag
 *  6. Consistency alert re-posted identical text every scan
 */
import { readFileSync } from 'fs';
import { RateLimiter } from '../server/market-data/rate-limiter';

let pass = 0, fail = 0;
const ok = (n: string, c: boolean) => { if (c) pass++; else { fail++; console.error(`FAIL: ${n}`); } };
const src = (f: string) => readFileSync(f, 'utf8');

const engine = src('server/services/live-trading-engine.ts');
const provider = src('server/market-data/providers/twelve-data.ts');
const limiter = src('server/market-data/rate-limiter.ts');

// 1. No fixed per-pair sleep; parallel pool + per-pair timeout + kill switch
ok('no 8500ms pair sleep', !engine.includes('8500'));
// (The ORB autonomous scan keeps its own 3s pace between pairs — daytime
// window only, not part of this hang; pin only the main scan path.)
const scanSeg = engine.slice(engine.indexOf('async function scanMarkets'), engine.indexOf('INDUSTRY-STANDARD TRAIL'));
ok('no 3000ms cross-asset sleep in scanMarkets', !scanSeg.includes('setTimeout(r, 3000)'));
ok('parallel pair pool', engine.includes('scanOnePair') && engine.includes('runPairWorker'));
ok('bounded concurrency env', engine.includes('FX_SCAN_CONCURRENCY'));
ok('parallel kill switch', engine.includes("FX_SCAN_PARALLEL === 'off'"));
ok('per-pair timeout env', engine.includes('FX_PAIR_TIMEOUT_MS') && engine.includes("'timedOut'"));
ok('timed-out pair counted + honest feed', engine.includes('scanStats.timedOut++') && engine.includes('pair skipped this cycle'));

// 2. Rate limiter bounded + paid-plan RPM default
ok('waitForSlot bounded (deadline + throw)', limiter.includes('deadline') && limiter.includes('Rate limit wait exceeded'));
ok('wait cap env', limiter.includes('RATE_LIMIT_MAX_WAIT_MS'));
ok('no unbounded while-sleep queue', !limiter.includes('config.retryAfterMs));\n    }'));
ok('recordRequest semantics kept', limiter.includes('recordRequest(provider: string)') && provider.includes('rateLimiter.recordRequest(this.name)'));
ok('TWELVE_DATA_RPM env, default 30 (paid plan)', provider.includes('TWELVE_DATA_RPM') && provider.includes('|| 30'));
ok('free-tier 8/min hardcode gone', !provider.includes('maxRequests: 8'));

// 3. Provider fetch timeouts on OHLCV + ATR + price
ok('AbortSignal.timeout x3 (OHLCV/ATR/price)', (provider.match(/AbortSignal\.timeout/g) || []).length >= 3);
ok('fetch timeout env', provider.includes('TWELVE_DATA_FETCH_TIMEOUT_MS'));
ok('no bare fetch(url) left in provider', !/await fetch\(url\.toString\(\)\)/.test(provider) && !/fetch\((atr|price)Url\.toString\(\)\)/.test(provider));

// 4. HTF + news bounded
ok('HTF settle bounded', engine.includes('FX_HTF_TIMEOUT_MS') && engine.includes('htfSettled'));
ok('news bounded', engine.includes('FX_NEWS_TIMEOUT_MS'));
ok('news timeout fails closed on blackout', engine.includes('blackout status unknown, new entries held this cycle') && engine.includes('highImpactSoon: true'));

// 5. Generation token / overlap guard
ok('scan generation token', engine.includes('_scanGen') && engine.includes('clearScanningIfMine'));
ok('clearScanningIfMine actually clears (not recursive)', engine.includes('const clearScanningIfMine = () => { if (!isStaleScan()) state.currentlyScanning = false; };'));
ok('stale scan aborts before news/AI', engine.includes('isStaleScan()') && engine.includes('Abandoned scan superseded'));
ok('watchdog bumps generation, not bare clear', engine.includes('watchdogGen') && !engine.includes('if (st) st.currentlyScanning = false;'));

// 6. Honest feed + dedupe
ok('scan-complete duration + counts', engine.includes('Scan complete in') && engine.includes('scanStats.ok'));
ok('consistency alert deduped', engine.includes('_consistencyAlertKey') && engine.includes('3_600_000'));
ok('near-target alert deduped', engine.includes('_nearTargetAlertKey'));

// No live-trade surface touched by this fix (pins, not proof of behavior)
ok('watchdog cap kept', engine.includes('FX_SCAN_CAP_MS') && engine.includes('Scan watchdog'));

// ── Unit: bounded waitForSlot throws fast instead of queueing minutes ──────
async function unit() {
  const rl = new RateLimiter();
  rl.registerProvider('test', { maxRequests: 2, windowMs: 60_000, retryAfterMs: 8000 });
  await rl.waitForSlot('test', 1000); rl.recordRequest('test');
  await rl.waitForSlot('test', 1000); rl.recordRequest('test');
  ok('unit: slots granted under budget', rl.getRemainingRequests('test') === 0);
  const t0 = Date.now();
  let threw = '';
  try { await rl.waitForSlot('test', 300); } catch (e: any) { threw = e.message; }
  const waited = Date.now() - t0;
  ok('unit: full budget throws bounded-wait error', /Rate limit wait exceeded/.test(threw));
  ok(`unit: threw fast (${waited}ms, not minutes)`, waited >= 250 && waited < 3000);
  // Unknown provider never blocks (existing semantics)
  await rl.waitForSlot('nope', 10);
  ok('unit: unregistered provider passes through', true);
  // A slot that frees inside the cap is granted (short window)
  const rl2 = new RateLimiter();
  rl2.registerProvider('t2', { maxRequests: 1, windowMs: 400, retryAfterMs: 8000 });
  rl2.recordRequest('t2');
  const t1 = Date.now();
  await rl2.waitForSlot('t2', 5000);
  ok('unit: waits for freeing slot within cap', Date.now() - t1 >= 300);
}

unit().then(() => {
  console.log(`check-fx-scan-hang: ${pass} pass, ${fail} fail`);
  if (fail) process.exit(1);
}).catch((e) => { console.error(e); process.exit(1); });
