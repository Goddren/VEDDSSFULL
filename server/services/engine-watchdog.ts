// ─────────────────────────────────────────────────────────────────────────────
// Engine watchdog (2026-11-06) — recommendation #2 of the Nov 6 engine report.
//
// The Oct 30 – Nov 2, 2026 FX silence (no closes for 3 days, engine most
// likely emergency-stopped, which by design does NOT auto-resume) was only
// noticed when the owner asked. This watchdog checks every 30 minutes and
// classifies each engine's pulse from durable DB signals:
//
//   FX  ok           — a brain outcome landed in the last 24h
//       gated        — no closes ≥24h, but guard events and/or shadow-model
//                      AI decisions kept firing: the engine is ALIVE, the
//                      guards are blocking everything
//       silent       — no closes, no guard events, no AI decisions for
//                      ≥24 market-open hours: likely stopped /
//                      emergency-stopped / leader down
//       market_closed — stale, but the FX market is closed right now
//                      (Fri 21:00 – Sun 21:00 UTC): no alert until reopen
//
// FX staleness is measured in MARKET-OPEN hours, not wall-clock hours — a
// Friday-evening close is not "24h stale" until the market has actually
// been open for 24 more hours, so weekends never false-alarm.
//   Sol ok / stale   — no position (live/paper/shadow) closed in 48h
//
// Alerts go to the owner by email (first configured channel from
// messaging.ts) — at most 3 per silence episode, ≥24h apart — and the latest
// status is kept in runtime_state and surfaced on /api/health as
// `engineWatchdog`. The watchdog only observes and reports; it never starts,
// stops, or reconfigures an engine.
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';
import { loopTick } from '../crash-heartbeat';
import { getWatchdogSplit, emptyWatchdogSplit, type WatchdogSplit } from './watchdog-split';
import { holidayFenceState, type HolidayFenceState } from './holiday-fence';

const TICK_MS = 30 * 60 * 1000;
const FX_STALE_HOURS = 24;
const SOL_STALE_HOURS = 48;
const MAX_ALERTS_PER_EPISODE = 3;
const REALERT_MS = 24 * 3_600_000;
const REPORT_EMAIL = process.env.REPORT_EMAIL || 'donchismkos@gmail.com';

// FX market hours — the same window the app's own market_closed_skip guard
// uses: the market is closed Friday 21:00 UTC → Sunday 21:00 UTC.
/** Exported for the per-user ABBA engine room (Phase B): the SAME market-
 *  hours semantics as the platform watchdog, reused as a helper only — the
 *  watchdog's platform-wide status data is never presented as a user's. */
export function isFxMarketOpenAt(d: Date): boolean {
  const day = d.getUTCDay();
  const hour = d.getUTCHours();
  if (day === 6) return false;               // Saturday
  if (day === 5 && hour >= 21) return false; // Friday after the 21:00 UTC close
  if (day === 0 && hour < 21) return false;  // Sunday before the 21:00 UTC reopen
  return true;
}

/** Hours between two instants counting only FX market-open time. */
export function fxMarketHoursBetween(from: Date, to: Date): number {
  if (to.getTime() <= from.getTime()) return 0;
  const STEP_MS = 5 * 60 * 1000;
  let openMs = 0;
  for (let t = from.getTime(); t < to.getTime(); t += STEP_MS) {
    if (isFxMarketOpenAt(new Date(t))) openMs += Math.min(STEP_MS, to.getTime() - t);
  }
  return Math.round((openMs / 36e5) * 10) / 10;
}

export interface EngineWatchdogStatus {
  checkedAt: string;
  fx: {
    state: 'ok' | 'gated' | 'silent' | 'market_closed' | 'no_data';
    /** Real last close (ai_trade_results observed close). */
    lastCloseAt: string | null;
    /** Last fx_brain_outcomes row stamp — writer lag is visible when
     *  this trails lastCloseAt (Dec 15: brain Dec 11, real close Dec 14). */
    lastBrainRowAt: string | null;
    brainWriterLagging: boolean;
    hoursSinceLastClose: number | null;
    marketHoursSinceLastClose: number | null;
    marketOpen: boolean;
    guardEvents24h: number;
    /** Entry-block vs warn/info split + verdict distribution (Dec 23).
     *  WATCHDOG_SPLIT=off → enabled:false, honest zeros, legacy message. */
    split: WatchdogSplit;
    /** Holiday fence (Dec 23): no new FX entries Dec 24–25, 2026 +
     *  Dec 31, 2026–Jan 1, 2027 (America/Chicago). Default OFF since Dec 23, 2026; HOLIDAY_FENCE=on re-arms. */
    holidayFence: HolidayFenceState;
    aiDecisions24h: number;
    message: string;
  };
  sol: {
    state: 'ok' | 'stale' | 'no_data';
    lastCloseAt: string | null;
    hoursSinceLastClose: number | null;
    message: string;
  };
  crypto: {
    state: 'ok' | 'stale' | 'never';
    lastActivityAt: string | null;
    ageMinutes: number | null;
    message: string;
  };
}

let _lastStatus: EngineWatchdogStatus | null = null;
let _lastStatusAt = 0;

async function computeStatus(): Promise<EngineWatchdogStatus> {
  const { checkFxBrainHealth } = await import('./fx-brain');
  const fxHealth = await checkFxBrainHealth(24).catch(() => null);

  let guardEvents24h = 0;
  let aiDecisions24h = 0;
  const split = await getWatchdogSplit(null).catch(() => emptyWatchdogSplit(false));
  try {
    const { rows } = await pool.query(
      `SELECT count(*)::int AS n FROM engine_guard_events WHERE engine='fx' AND created_at > now() - interval '24 hours'`);
    guardEvents24h = rows[0]?.n ?? 0;
  } catch { /* table may not exist yet — treated as no activity */ }
  try {
    const { rows } = await pool.query(
      `SELECT count(*)::int AS n FROM fx_model_decisions WHERE created_at > now() - interval '24 hours'`);
    aiDecisions24h = rows[0]?.n ?? 0;
  } catch { /* same */ }

  // Real last close drives staleness; the brain row stamp only names
  // writer lag. Reading the brain stamp as "last close" reported a
  // live engine stale for days (Dec 15 audit).
  const fxLast = fxHealth?.lastRealCloseAt ?? fxHealth?.lastBrainRowAt ?? null;
  const fxHours = fxHealth?.hoursSinceLastRealClose ?? fxHealth?.hoursSinceLastBrainRow ?? null;
  const fxBrainLast = fxHealth?.lastBrainRowAt ?? null;
  const brainWriterLagging = !!fxHealth?.stalled;
  const marketOpen = isFxMarketOpenAt(new Date());
  const holidayFence = holidayFenceState();
  const fxMarketHours = fxLast ? fxMarketHoursBetween(new Date(fxLast), new Date()) : null;

  let fxState: EngineWatchdogStatus['fx']['state'];
  let fxMessage: string;
  if (!fxLast || fxHours == null || fxMarketHours == null) {
    fxState = 'no_data';
    fxMessage = 'FX: no brain outcomes on record — nothing to watch yet.';
  } else if (fxMarketHours < FX_STALE_HOURS) {
    fxState = 'ok';
    fxMessage = `FX OK — last close ${fxHours}h ago (${fxMarketHours} market-open hours).${brainWriterLagging ? ` Brain writer is lagging the real closes (last brain row ${fxBrainLast ?? 'never'}) — the backfill sweep should reconcile it.` : ''}`;
  } else if (!marketOpen) {
    fxState = 'market_closed';
    fxMessage = `FX: no close for ${fxMarketHours} market-open hours, and the market is closed right now (Fri 21:00 – Sun 21:00 UTC) — no alert; the watchdog rechecks when the market reopens.`;
  } else if (guardEvents24h + aiDecisions24h > 0) {
    fxState = 'gated';
    fxMessage = split.enabled
      ? `FX RUNNING BUT GATED — no close in ${fxMarketHours} market-open hours. Last 24h: ${split.entryBlocks} entry block(s) vs ${split.warnInfo} warn/info guard event(s) (${guardEvents24h} total), ${aiDecisions24h} AI analysis decision(s), verdicts ${split.verdicts.cleanConfirms} clean confirm(s) / ${split.verdicts.cleanRejects} clean reject(s)${split.verdicts.verdictFeedFix ? ` (+${split.verdicts.aiOverride} AI override, +${split.verdicts.advisoryOverride} advisory override, +${split.verdicts.rulesOnlyBudget} rules-only budget, +${split.verdicts.eaOnly} EA-only, ${split.verdicts.rejectedNoModel} no-model reject(s))` : ''}, SMC aligned ${split.verdicts.aligned} / opposed ${split.verdicts.opposed} / neutral ${split.verdicts.neutral} / null ${split.verdicts.null}${split.verdicts.verdictFeedFix ? ` (no-model ${split.verdicts.nullNoModel} / model-null ${split.verdicts.nullModel})` : ''}. Top entry block: ${split.topEntryBlockKinds[0] ? `${split.topEntryBlockKinds[0].kind} ×${split.topEntryBlockKinds[0].n}` : 'none recorded'}.`
      : `FX RUNNING BUT FULLY GATED — no close in ${fxMarketHours} market-open hours, yet ${guardEvents24h} guard firing(s) and ${aiDecisions24h} AI analysis decision(s) in the last 24h. The engine is alive; the guards are blocking everything. See the guard fire-rate view for which ones.`;
  } else {
    fxState = 'silent';
    fxMessage = `FX SILENT — no close in ${fxMarketHours} market-open hours and no guard or AI activity in the last 24h. Likely stopped or emergency-stopped (an emergency stop does not auto-resume). Check the FX engine page and press Start if it shows Stopped.`;
  }

  let solLast: string | null = null;
  try {
    const { rows } = await pool.query(
      `SELECT max(NULLIF(closed_at, '')::timestamptz) AS last_at FROM sol_engine_positions WHERE status='closed'`);
    solLast = rows[0]?.last_at ? new Date(rows[0].last_at).toISOString() : null;
  } catch { /* table may not exist yet */ }
  const solHours = solLast ? Math.round((Date.now() - new Date(solLast).getTime()) / 36e5 * 10) / 10 : null;
  let solState: EngineWatchdogStatus['sol']['state'];
  let solMessage: string;
  if (!solLast || solHours == null) {
    solState = 'no_data';
    solMessage = 'Sol: no closed positions on record — nothing to watch yet.';
  } else if (solHours < SOL_STALE_HOURS) {
    solState = 'ok';
    solMessage = `Sol OK — last position closed ${solHours}h ago.`;
  } else {
    solState = 'stale';
    solMessage = `Sol STALE — no position (live, paper or shadow) has closed in ${solHours}h. If the Sol engine should be running, check its page.`;
  }

  // Crypto runs as an external cron — its pulse is the cron heartbeat plus
  // crypto DB artifacts (see crypto-health.ts). A stopped timer must not be
  // a silent failure, so the watchdog classifies and alerts on it too.
  let cryptoState: EngineWatchdogStatus['crypto']['state'] = 'never';
  let cryptoLast: string | null = null;
  let cryptoAge: number | null = null;
  let cryptoMessage = 'Crypto: health check unavailable.';
  try {
    const { getCryptoEngineHealth } = await import('./crypto-health');
    const ch = await getCryptoEngineHealth();
    cryptoState = ch.status;
    cryptoLast = ch.lastActivityAt;
    cryptoAge = ch.ageMinutes;
    cryptoMessage = ch.message;
  } catch { /* keep defaults */ }

  return {
    checkedAt: new Date().toISOString(),
    fx: { state: fxState, lastCloseAt: fxLast, lastBrainRowAt: fxBrainLast, brainWriterLagging, hoursSinceLastClose: fxHours, marketHoursSinceLastClose: fxMarketHours, marketOpen, guardEvents24h, split, holidayFence, aiDecisions24h, message: holidayFence.fenced ? `${holidayFence.label} ${fxMessage}` : fxMessage },
    sol: { state: solState, lastCloseAt: solLast, hoursSinceLastClose: solHours, message: solMessage },
    crypto: { state: cryptoState, lastActivityAt: cryptoLast, ageMinutes: cryptoAge, message: cryptoMessage },
  };
}

/** Latest watchdog status (cached ~30 min; computed on demand if never run). */
export async function getEngineWatchdogStatus(): Promise<EngineWatchdogStatus> {
  if (_lastStatus && Date.now() - _lastStatusAt < TICK_MS) return _lastStatus;
  const status = await computeStatus();
  _lastStatus = status;
  _lastStatusAt = Date.now();
  return status;
}

interface Episode { key: string; sent: number; lastAt: number }

async function maybeAlert(status: EngineWatchdogStatus): Promise<void> {
  const alerts: string[] = [];
  // Holiday-fenced silence is intentional (Chris tap) — no gated alert.
  if ((status.fx.state === 'gated' && !status.fx.holidayFence?.fenced) || status.fx.state === 'silent') alerts.push(status.fx.message);
  if (status.sol.state === 'stale') alerts.push(status.sol.message);
  if (status.crypto.state === 'stale') alerts.push(status.crypto.message);
  if (!alerts.length) return;

  console.warn(`[engine-watchdog] ${alerts.join(' | ')}`);

  // Episode bookkeeping in runtime_state: an episode is keyed by the last
  // close timestamp, so a fresh close resets the counter automatically.
  let episodes: Record<string, Episode> = {};
  try {
    const { getRuntimeStateStrict, saveRuntimeState } = await import('./runtime-state');
    const stored = await getRuntimeStateStrict('engine_watchdog', 'episodes').catch(() => null);
    if (stored && typeof stored === 'object') episodes = stored as Record<string, Episode>;
    saveRuntimeState('engine_watchdog', 'status', status);
  } catch { /* state is best-effort; alerting still proceeds in-memory-safe below */ }

  const due: string[] = [];
  const check = (engine: string, key: string | null, text: string | null) => {
    if (!text || !key) return;
    const ep = episodes[engine];
    if (!ep || ep.key !== key) episodes[engine] = { key, sent: 0, lastAt: 0 };
    const e = episodes[engine];
    if (e.sent < MAX_ALERTS_PER_EPISODE && Date.now() - e.lastAt >= REALERT_MS) {
      e.sent++;
      e.lastAt = Date.now();
      due.push(text);
    }
  };
  check('fx', status.fx.lastCloseAt, ((status.fx.state === 'gated' && !status.fx.holidayFence?.fenced) || status.fx.state === 'silent') ? status.fx.message : null);
  check('sol', status.sol.lastCloseAt, status.sol.state === 'stale' ? status.sol.message : null);
  check('crypto', status.crypto.lastActivityAt, status.crypto.state === 'stale' ? status.crypto.message : null);

  try {
    const { saveRuntimeState } = await import('./runtime-state');
    saveRuntimeState('engine_watchdog', 'episodes', episodes);
  } catch { /* best-effort */ }

  if (!due.length) return;

  // Email the owner via the first configured channel (resend → sendgrid →
  // gmail). If no channel is configured the alert still lives in the server
  // log, runtime_state and /api/health — it just cannot leave the box.
  try {
    const { sendMessage, getChannelStatus } = await import('../messaging');
    const configured = getChannelStatus();
    const channel = (['resend', 'sendgrid', 'gmail'] as const).find((c) => configured[c]?.configured);
    if (!channel) {
      console.warn('[engine-watchdog] alert due but no email channel is configured — alert recorded in health/runtime_state only.');
      return;
    }
    const result = await sendMessage({
      channel,
      email: REPORT_EMAIL,
      subject: '⚠️ VEDD engine watchdog: an engine has gone silent',
      message: `Engine watchdog alert (${status.checkedAt})\n\n${due.join('\n\n')}\n\nThe watchdog only observes — it never starts or reconfigures an engine. If the stop was intentional, ignore this; alerts repeat at most ${MAX_ALERTS_PER_EPISODE} times per silence episode.`,
    });
    if (!result.success) console.warn(`[engine-watchdog] alert email failed via ${channel}: ${result.error || 'unknown error'}`);
  } catch (e: any) {
    console.warn('[engine-watchdog] alert email threw (non-fatal):', e?.message || e);
  }
}

let _started = false;
/** Start the 30-minute watchdog tick. Idempotent; never throws. */
export function startEngineWatchdog(): void {
  if (_started) return;
  _started = true;
  const tick = async () => {
    try {
      const status = await computeStatus();
      loopTick('engine-watchdog');
      _lastStatus = status;
      _lastStatusAt = Date.now();
      const { saveRuntimeState } = await import('./runtime-state');
      saveRuntimeState('engine_watchdog', 'status', status);
      await maybeAlert(status);
    } catch (e: any) {
      console.error('[engine-watchdog] tick failed (non-fatal):', e?.message || e);
    }
  };
  setTimeout(tick, 5 * 60 * 1000).unref?.();
  setInterval(tick, TICK_MS).unref?.();
  console.log('[engine-watchdog] started — FX 24h / Sol 48h silence checks every 30 min.');
}
