// ─────────────────────────────────────────────────────────────────────────────
// VWAP BAND EXHAUSTION SHADOW PACK (2026-12-25, Chris's tap, after #267).
// Ruler (@poxisfx): VWAP rallies run out of steam at the outer bands.
// Session VWAP + 1/2/3 SD bands; a wick into the 3SD band + footprint
// buyer/seller failure (proxy-labeled where footprint is unavailable) +
// the next candle failing to make a higher high / lower low = fade,
// stop BEYOND the wick, target the POC (reused from #267's POC stamps —
// NOT the VWAP). Trend days ride the bands on expanding volume: that is
// a stay-out cohort, measured beside the fade cohort, never faded.
// Shadow/stamp-only, data-quality order: Kalshi perp FIRST (real exchange
// volume), crypto/DeFi next (real traded volume), FX proxy-labeled (OTC
// tick volume is a proxy, never real volume), Sol last with DEX wash/thin
// caution. Session VWAP/SD, wick extremes, next-candle failure and
// footprint failure were never stored on shadow closes, so band /
// exhaustion / trend-day read 'unknown' until candidate stamps land —
// never invented, SD never derived from ATR. POC is reused from #267
// (kalshi vp_poc context, FX context volumeProfile.poc); no POC work is
// duplicated here. NEVER moves a gate/threshold/live/auto/sizing flag;
// rescue 88 untouched; Polymarket stopped untouched.
// Kill switch: VWAP_BAND=off.
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';
import { aggregateCells, dedupeRulerRows, type Cell, type RulerRow } from './ruler-audit';
import { registerTrial } from './experiment-registry';
import { pocStamp, vpLaneQuality } from './volume-profile-exhaustion';

export const vwapBandOn = (): boolean => process.env.VWAP_BAND !== 'off';
export const VWAP_MIN_CELL = 30;
export const VWAP_MIN_ARM = 50; // fade cohort verdict floor (50-close screen)
export const VWAP_STRATEGY = 'vwap_band_fade';
/** Volume-quality label per lane — same honesty stamp as #267. */
export const VWAP_LANE_QUALITY: Record<string, string> = {
  kalshi_perp: 'real_exchange_volume',
  crypto: 'real_traded_volume_delta_proxy',
  fx: 'proxy-volume', // OTC tick volume, not traded volume
  sol: 'dex_wash_thin_caution',
};
export const vwapLaneQuality = (lane: string): string =>
  VWAP_LANE_QUALITY[lane] ?? vpLaneQuality(lane);
/** Session anchor per lane — the VWAP reset point, labeled on every stamp.
 *  FX anchors at the London open (its first liquid session) on proxy tick
 *  volume; Kalshi perp anchors at the US cash open; 24h lanes anchor at
 *  the UTC day open. An anchor is a definition, not a stored value: until
 *  a writer stamps session VWAP/SD from that anchor, bands read unknown. */
export const VWAP_LANE_ANCHOR: Record<string, string> = {
  kalshi_perp: 'us_session_open_0930_et',
  crypto: 'utc_day_open_0000',
  fx: 'london_open_0700_utc_proxy_tick',
  sol: 'utc_day_open_0000_dex_caution',
};
export const vwapLaneAnchor = (lane: string): string => VWAP_LANE_ANCHOR[lane] ?? 'unknown';

const num = (v: any): number | null => {
  const n = Number(v);
  return v != null && Number.isFinite(n) && n > 0 ? n : null;
};
const r3 = (v: number) => Math.round(v * 1000) / 1000;

export interface SessionVwap { vwap: number; sd: number; volume: number }
/** Session VWAP + volume-weighted SD of typical price from session bars.
 *  No usable volume = null (never invented, never price-only dressed up
 *  as VWAP). Caller supplies bars from the lane's session anchor. */
export function computeSessionVwap(
  bars: Array<{ h?: number | null; l?: number | null; c?: number | null; v?: number | null }> | null | undefined,
): SessionVwap | null {
  let pv = 0, vol = 0;
  const tps: Array<{ tp: number; v: number }> = [];
  for (const b of bars || []) {
    const h = num(b?.h), l = num(b?.l), c = num(b?.c), v = num(b?.v);
    if (h == null || l == null || c == null || v == null) continue;
    const tp = (h + l + c) / 3;
    tps.push({ tp, v }); pv += tp * v; vol += v;
  }
  if (!tps.length || vol <= 0) return null;
  const vwap = pv / vol;
  let varSum = 0;
  for (const { tp, v } of tps) varSum += v * (tp - vwap) ** 2;
  return { vwap: r3(vwap), sd: r3(Math.sqrt(varSum / vol)), volume: vol };
}

export interface VwapBandStamp {
  side: string;        // above_vwap | below_vwap | at_vwap | unknown
  sdDistance: number | null; // signed (price-vwap)/sd
  band: string;        // inside_1sd | band_2sd | band_3sd | beyond_3sd | unknown
  outerStretch: boolean | null; // |z| >= 2, null when unknown
}
/** VWAP band stamp for one candidate. Missing VWAP or SD = unknown —
 *  SD is never derived from ATR or range. Band edges: exactly 1SD is
 *  still inside_1sd; reaching 3SD is band_3sd; past it beyond_3sd. */
export function vwapBandStamp(input: {
  price?: number | null; vwap?: number | null; sd?: number | null;
}): VwapBandStamp {
  const price = num(input.price), vwap = num(input.vwap), sd = num(input.sd);
  if (price == null || vwap == null) {
    return { side: 'unknown', sdDistance: null, band: 'unknown', outerStretch: null };
  }
  const side = price > vwap ? 'above_vwap' : price < vwap ? 'below_vwap' : 'at_vwap';
  if (sd == null) return { side, sdDistance: null, band: 'unknown', outerStretch: null };
  const z = r3((price - vwap) / sd);
  const az = Math.abs(z);
  const band = az <= 1 ? 'inside_1sd' : az <= 2 ? 'band_2sd' : az <= 3 ? 'band_3sd' : 'beyond_3sd';
  return { side, sdDistance: z, band, outerStretch: az >= 2 };
}

export interface VwapExhaustionStamp { exhaustion: string; flowLabel: string }
/** Exhaustion trigger: wick INTO the 3SD band (|wick z| >= 3) + footprint
 *  buyer/seller failure + next candle fails higher/lower = fade setup.
 *  Flow failure is footprint only when supplied as such; delta-proxy /
 *  buy-share / volume-ratio inputs are labeled proxy, never footprint.
 *  Any missing leg = unknown (or its own named cohort), never guessed. */
export function vwapExhaustionStamp(input: {
  side?: string | null; // 'up' (rally into +3SD) | 'down' (selloff into -3SD)
  wickSdDistance?: number | null; // signed z of the wick extreme
  nextCandleFailed?: boolean | null; // failed higher high (up) / lower low (down)
  flowFailed?: boolean | null; // footprint buyer (up) / seller (down) failure
  flowIsFootprint?: boolean | null;
  deltaProxy?: number | null; // signed -1..1 proxy (e.g. 2*buyShare-1)
  volumeRatio?: number | null; // trigger-candle volume vs session average
}): VwapExhaustionStamp {
  const flowLabel = input.flowIsFootprint === true && input.flowFailed != null
    ? 'footprint'
    : (input.flowFailed != null || input.deltaProxy != null || input.volumeRatio != null)
      ? 'flow_proxy' : 'flow_unknown';
  const side = String(input.side || '').toLowerCase();
  if (side !== 'up' && side !== 'down') return { exhaustion: 'unknown', flowLabel };
  const z = input.wickSdDistance != null && Number.isFinite(Number(input.wickSdDistance))
    ? Number(input.wickSdDistance) : null;
  if (z == null) return { exhaustion: 'unknown', flowLabel };
  const intoOuter = side === 'up' ? z >= 3 : z <= -3;
  if (!intoOuter) {
    const stretched = side === 'up' ? z >= 2 : z <= -2;
    return { exhaustion: stretched ? 'outer_stretch_no_3sd_wick' : 'no_outer_wick', flowLabel };
  }
  if (input.nextCandleFailed == null) return { exhaustion: 'wick_3sd_next_candle_unknown', flowLabel };
  if (input.nextCandleFailed !== true) {
    return { exhaustion: side === 'up' ? 'wick_3sd_made_higher_high' : 'wick_3sd_made_lower_low', flowLabel };
  }
  // Flow leg: explicit failure flag wins; else derive from labeled proxies.
  let flowFailed = input.flowFailed ?? null;
  if (flowFailed == null && input.deltaProxy != null && Number.isFinite(Number(input.deltaProxy))) {
    const d = Number(input.deltaProxy);
    flowFailed = side === 'up' ? d <= 0 : d >= 0; // buyers/sellers no longer pressing
  }
  if (flowFailed == null && input.volumeRatio != null && Number.isFinite(Number(input.volumeRatio))) {
    flowFailed = Number(input.volumeRatio) < 1; // push volume drying up
  }
  if (flowFailed == null) return { exhaustion: 'wick_3sd_failed_next_flow_unknown', flowLabel };
  if (!flowFailed) return { exhaustion: 'wick_3sd_flow_still_pressing', flowLabel };
  return { exhaustion: side === 'up' ? 'vwap_fade_short_setup' : 'vwap_fade_long_setup', flowLabel };
}

/** Trend-day guard: price RIDING the outer band (>= 3 consecutive closes
 *  beyond 2SD on the same side) on expanding volume = trend day, stay
 *  out — fading it is the trap. Missing legs = unknown, never guessed. */
export function trendDayStamp(input: {
  closesSdDistance?: Array<number | null | undefined> | null; // signed z per close
  volumeExpanding?: boolean | null;
  volumeRatioTrend?: number | null; // recent vs prior volume, >1 expanding
}): string {
  const zs = (input.closesSdDistance || []).slice(-3);
  if (zs.length < 3 || zs.some((z) => z == null || !Number.isFinite(Number(z)))) return 'unknown';
  const [a, b, c] = zs.map((z) => Number(z));
  const ridingUp = a >= 2 && b >= 2 && c >= 2;
  const ridingDown = a <= -2 && b <= -2 && c <= -2;
  if (!ridingUp && !ridingDown) return 'not_riding_band';
  const expanding = input.volumeExpanding
    ?? (input.volumeRatioTrend != null && Number.isFinite(Number(input.volumeRatioTrend))
      ? Number(input.volumeRatioTrend) > 1 : null);
  if (expanding == null) return 'riding_band_volume_unknown';
  if (!expanding) return 'riding_band_volume_not_expanding';
  return ridingUp ? 'trend_day_ride_up_stay_out' : 'trend_day_ride_down_stay_out';
}

/** Fade vs stay-out cohort. Trend-day ride wins over any fade read —
 *  that is the guard. Unknown stays unknown. */
export function vwapFadeCohort(exhaustion: string, trendDay: string): string {
  if (trendDay === 'trend_day_ride_up_stay_out' || trendDay === 'trend_day_ride_down_stay_out') {
    return 'trend_day_stay_out';
  }
  if (exhaustion === 'vwap_fade_short_setup') return 'vwap_fade_short';
  if (exhaustion === 'vwap_fade_long_setup') return 'vwap_fade_long';
  if (exhaustion === 'wick_3sd_made_higher_high' || exhaustion === 'wick_3sd_made_lower_low'
    || exhaustion === 'wick_3sd_flow_still_pressing') return 'continuation_no_fade';
  if (exhaustion === 'outer_stretch_no_3sd_wick') return 'outer_stretch_watch';
  if (exhaustion === 'unknown' || trendDay === 'unknown'
    || exhaustion.includes('unknown')) return 'unknown';
  return 'no_setup';
}

/** Shadow plan geometry: fade entry (next-candle close), stop BEYOND the
 *  wick extreme (0.25 ATR past it when ATR known, else the wick itself),
 *  target the POC from #267 — NOT the VWAP. A POC on the wrong side of
 *  entry is no target (null), never flipped. Measurement only. */
export function vwapFadePlan(input: {
  side?: string | null; // 'short' (fade up-wick) | 'long' (fade down-wick)
  entry?: number | null; wickExtreme?: number | null;
  poc?: number | null; atr?: number | null;
}): { entry: number | null; stop: number | null; target: number | null; targetKind: string } {
  const side = String(input.side || '').toLowerCase();
  const entry = num(input.entry), wick = num(input.wickExtreme);
  const poc = num(input.poc), atr = num(input.atr);
  if ((side !== 'short' && side !== 'long') || entry == null) {
    return { entry: null, stop: null, target: null, targetKind: 'poc' };
  }
  const buffer = atr != null ? 0.25 * atr : 0;
  const stop = wick == null ? null : r3(side === 'short' ? wick + buffer : wick - buffer);
  const target = poc == null ? null
    : (side === 'short' && poc < entry) || (side === 'long' && poc > entry) ? poc : null;
  return { entry, stop, target, targetKind: 'poc' };
}

let _ensured: Promise<void> | null = null;
export function ensureVwapBandTables(): Promise<void> {
  if (!_ensured) {
    _ensured = pool.query(`CREATE TABLE IF NOT EXISTS vwap_band_stamps (
      id serial PRIMARY KEY, lane text NOT NULL, symbol text, direction text,
      price double precision, vwap double precision, sd double precision,
      sd_distance double precision, band text, side text, anchor text,
      wick_sd_distance double precision, exhaustion text, trend_day text,
      cohort text, poc double precision, flow_label text, volume_quality text,
      stamped_at timestamptz NOT NULL DEFAULT now())`)
      .then(() => pool.query(`CREATE INDEX IF NOT EXISTS vwap_band_stamps_at ON vwap_band_stamps (stamped_at DESC)`))
      .then(() => undefined)
      .catch((e) => { _ensured = null; throw e; });
  }
  return _ensured;
}
/** Warn-only stamp writer for future candidates. NOT wired into any entry
 *  path (same as prior packs) — a caller must stamp session VWAP/SD from
 *  the lane anchor, the wick extreme, next-candle failure and flow failure
 *  explicitly before band/exhaustion/trend-day can read anything but
 *  unknown. Never throws, never gates. */
export function stampVwapBand(input: {
  lane: string; symbol?: string | null; direction?: string | null;
  price?: number | null; vwap?: number | null; sd?: number | null;
  anchor?: string | null; poc?: number | null;
  pushSide?: string | null; wickSdDistance?: number | null;
  nextCandleFailed?: boolean | null; flowFailed?: boolean | null;
  flowIsFootprint?: boolean | null; deltaProxy?: number | null;
  volumeRatio?: number | null;
  closesSdDistance?: Array<number | null> | null;
  volumeExpanding?: boolean | null; volumeRatioTrend?: number | null;
}): Promise<void> {
  if (!vwapBandOn()) return Promise.resolve();
  const band = vwapBandStamp(input);
  const { exhaustion, flowLabel } = vwapExhaustionStamp({
    side: input.pushSide, wickSdDistance: input.wickSdDistance,
    nextCandleFailed: input.nextCandleFailed, flowFailed: input.flowFailed,
    flowIsFootprint: input.flowIsFootprint, deltaProxy: input.deltaProxy,
    volumeRatio: input.volumeRatio,
  });
  const trendDay = trendDayStamp(input);
  return ensureVwapBandTables()
    .then(() => pool.query(
      `INSERT INTO vwap_band_stamps
         (lane, symbol, direction, price, vwap, sd, sd_distance, band, side,
          anchor, wick_sd_distance, exhaustion, trend_day, cohort, poc,
          flow_label, volume_quality)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
      [input.lane, input.symbol ?? null, input.direction ?? null,
       input.price ?? null, input.vwap ?? null, input.sd ?? null,
       band.sdDistance, band.band, band.side,
       input.anchor ?? vwapLaneAnchor(input.lane),
       input.wickSdDistance ?? null, exhaustion, trendDay,
       vwapFadeCohort(exhaustion, trendDay), input.poc ?? null,
       flowLabel, vwapLaneQuality(input.lane)]))
    .then(() => undefined).catch(() => {});
}

interface VwapRow extends Omit<RulerRow, 'lane'> {
  lane: string; band: VwapBandStamp; exhaustion: string; trendDay: string;
  cohort: string; flowLabel: string; pocKnown: boolean;
}

/** Guards lane separation: optional lane filter for per-engine panels.
 *  lane undefined/null/'' = legacy aggregate across all lanes (unchanged
 *  for other callers/health). A valid lane (fx|kalshi_perp|sol|crypto)
 *  reads ONLY that lane's source rows — kalshi_perp_shadow_trades =
 *  kalshi_perp, fx_model_decisions/fx_brain_outcomes = fx, and
 *  crypto_shadow_trades split by chain (chain ~ /sol/i = sol, else
 *  crypto), so sol has a real source here and laneApplicable is true.
 *  vwap_band_stamps carries a lane column but this report does
 *  not read it, so there are no stamp counts to filter or exclude.
 *  Invalid lane = honest zero + laneApplicable:false, NEVER an aggregate
 *  fallback (that would leak mixed-lane counts under an engine tab). */
const GUARD_LANES = new Set(['fx', 'kalshi_perp', 'sol', 'crypto']);
const normalizeGuardLane = (lane?: string | null):
  { lane: string | null; laneApplicable: boolean; invalid: boolean } => {
  if (lane == null || String(lane).trim() === '')
    return { lane: null, laneApplicable: true, invalid: false };
  const normalized = String(lane).trim().toLowerCase();
  return GUARD_LANES.has(normalized)
    ? { lane: normalized, laneApplicable: true, invalid: false }
    : { lane: normalized, laneApplicable: false, invalid: true };
};

export interface VwapBandReport {
  enabled: boolean; windowDays: number; strategy: string;
  lane: string | null; laneApplicable: boolean;
  floors: { cell: number; arm: number };
  laneQuality: Record<string, string>; laneAnchor: Record<string, string>;
  counts: {
    kalshiPerp: number; crypto: number; fx: number; sol: number;
    fxCandidates: number; vwapKnown: number; bandKnown: number;
    pocKnown: number; exhaustionKnown: number; trendKnown: number;
  };
  band: Cell[]; side: Cell[]; exhaustion: Cell[]; trendDay: Cell[];
  fade: Cell[]; baseline: Cell[];
  verdict: string; note: string;
}
const emptyReport = (days: number, lane: string | null = null,
  laneApplicable = true): VwapBandReport => ({
  enabled: vwapBandOn(), windowDays: days, strategy: VWAP_STRATEGY,
  lane, laneApplicable,
  floors: { cell: VWAP_MIN_CELL, arm: VWAP_MIN_ARM },
  laneQuality: VWAP_LANE_QUALITY, laneAnchor: VWAP_LANE_ANCHOR,
  counts: {
    kalshiPerp: 0, crypto: 0, fx: 0, sol: 0, fxCandidates: 0,
    vwapKnown: 0, bandKnown: 0, pocKnown: 0, exhaustionKnown: 0, trendKnown: 0,
  },
  band: [], side: [], exhaustion: [], trendDay: [], fade: [], baseline: [],
  verdict: 'No closes in window — honest zero, nothing claimed.',
  note: 'shadow only: session VWAP + 1/2/3 SD bands per lane anchor, wick into 3SD + flow failure (proxy labeled) + next-candle failure fade to POC (stop beyond wick), trend-day band-ride stay-out cohort; Kalshi real volume first, FX proxy-volume, Sol DEX caution; unknown stays unknown; VWAP_BAND=off kills',
});
const BASELINE_STRATEGIES = new Set([
  'vwap_mean_reversion', 'vwap_reversion', 'volume_profile',
  'opt_volume_profile', 'order_flow', 'opt_order_flow',
  'opt_momentum', // TOP reference lane, measured beside, never relabeled
]);
const ctxNum = (c: Record<string, any>, ...keys: string[]): number | null => {
  for (const k of keys) { const n = num(c[k]); if (n != null) return n; }
  return null;
};

/** Per-user read. Never throws; missing tables = honest zeros. */
export async function getVwapBand(userId: number, days = 90,
  lane?: string | null): Promise<VwapBandReport> {
  const d = Math.max(1, Math.min(180, days));
  const laneScope = normalizeGuardLane(lane);
  const laneFilter = laneScope.invalid ? null : laneScope.lane;
  const out = emptyReport(d, laneScope.lane, laneScope.laneApplicable);
  if (laneScope.invalid) {
    out.verdict = `Invalid lane '${laneScope.lane}' — honest zero, no aggregate fallback.`;
    return out;
  }
  if (!out.enabled) return out;
  const rows: VwapRow[] = [];
  const mkRow = (p: {
    lane: string; strategy: string; symbol: string; direction: string;
    day: string; r: number; price?: number | null; vwap?: number | null;
    sd?: number | null; poc?: number | null; vah?: number | null;
    val?: number | null; atr?: number | null;
  }): VwapRow => {
    // POC position reuses #267's stamp; exhaustion/trend legs were never
    // stored on closes, so they stay unknown until stampVwapBand lands.
    const poc = pocStamp(p);
    return {
      lane: p.lane, strategy: p.strategy, symbol: p.symbol,
      direction: p.direction, day: p.day, r: p.r, regime: 'unknown',
      session: 'unknown', grade: null, entryArm: 'control',
      macroAlign: 'unknown', trap: null,
      band: vwapBandStamp(p), exhaustion: 'unknown', trendDay: 'unknown',
      cohort: 'unknown', flowLabel: 'flow_unknown',
      pocKnown: poc.position !== 'unknown' || num(p.poc) != null,
    };
  };

  // 1) Kalshi perp FIRST: real exchange volume; POC reused from #267's
  //    vp_poc/vp_vah/vp_val context stamps. Session VWAP/SD never stored.
  try {
    const { rows: kp } = await pool.query(
      `SELECT t.strategy, t.ticker AS symbol, t.direction, t.r_multiple AS r,
              t.entry_price, c.vp_poc, c.vp_vah, c.vp_val, c.atr_pct,
              (t.closed_at AT TIME ZONE 'UTC')::date::text AS day
         FROM kalshi_perp_shadow_trades t
         LEFT JOIN kalshi_perp_shadow_context c ON c.trade_id = t.id
        WHERE t.user_id=$1 AND t.status='closed' AND t.r_multiple IS NOT NULL
          AND coalesce(t.stats_invalid_reason,'') = ''
          AND t.closed_at > now() - ($2 || ' days')::interval
          AND ($3::text IS NULL OR $3::text = 'kalshi_perp')
        ORDER BY t.closed_at ASC`, [userId, String(d), laneFilter]);
    for (const x of kp) {
      const price = num(x.entry_price);
      const atr = price != null && num(x.atr_pct) != null
        ? price * Number(x.atr_pct) / 100 : null;
      rows.push(mkRow({
        lane: 'kalshi_perp', strategy: String(x.strategy),
        symbol: String(x.symbol), direction: String(x.direction),
        day: String(x.day), r: Number(x.r), price,
        poc: num(x.vp_poc), vah: num(x.vp_vah), val: num(x.vp_val), atr,
      }));
    }
  } catch { /* honest zero */ }

  // 2) Crypto/DeFi + Sol: real traded volume, buy-share delta PROXY, but
  //    no session VWAP/SD or POC stored — band/target unknown, never
  //    invented. Sol split by chain, last, DEX wash/thin caution.
  try {
    const { rows: cr } = await pool.query(
      `SELECT t.strategy, t.symbol, t.direction, t.r_multiple AS r, t.chain,
              t.entry_price, c.atr_pct, c.buy_share_h1,
              (t.closed_at AT TIME ZONE 'UTC')::date::text AS day
         FROM crypto_shadow_trades t
         LEFT JOIN crypto_shadow_context c ON c.trade_id = t.id
        WHERE t.user_id=$1 AND t.status='closed' AND t.r_multiple IS NOT NULL
          AND t.closed_at > now() - ($2 || ' days')::interval
          AND ($3::text IS NULL
            OR ($3::text = 'sol' AND coalesce(t.chain, '') ILIKE '%sol%')
            OR ($3::text = 'crypto' AND coalesce(t.chain, '') NOT ILIKE '%sol%'))
        ORDER BY t.closed_at ASC`, [userId, String(d), laneFilter]);
    for (const x of cr) {
      const lane = /sol/i.test(String(x.chain || '')) ? 'sol' : 'crypto';
      const price = num(x.entry_price);
      const atr = price != null && num(x.atr_pct) != null
        ? price * Number(x.atr_pct) / 100 : null;
      rows.push(mkRow({
        lane, strategy: String(x.strategy), symbol: String(x.symbol),
        direction: String(x.direction), day: String(x.day), r: Number(x.r),
        price, atr,
      }));
    }
  } catch { /* honest zero */ }

  // 3) FX: session anchor London open, proxy tick volume labeled. POC
  //    reused from decision-context volumeProfile (#267); a VWAP value is
  //    read only where a context actually stored one (vwap/sessionVwap),
  //    SD only where stored — neither is derived. Live closes: unknown.
  try {
    const { rows: dec } = await pool.query(
      `SELECT symbol, direction, r_multiple AS r, context, entry_price,
              coalesce(model,'fx_shadow') AS strategy,
              (created_at AT TIME ZONE 'UTC')::date::text AS day
         FROM fx_model_decisions
        WHERE user_id=$1 AND created_at > now() - ($2 || ' days')::interval
          AND ($3::text IS NULL OR $3::text = 'fx')
        ORDER BY created_at ASC`, [userId, String(d), laneFilter]);
    out.counts.fxCandidates = dec.length;
    for (const x of dec) {
      if (x.r == null) continue;
      const ctx = (x.context && typeof x.context === 'object') ? x.context : {};
      const vp = (ctx.volumeProfile && typeof ctx.volumeProfile === 'object')
        ? ctx.volumeProfile : {};
      const vw = (ctx.vwap && typeof ctx.vwap === 'object') ? ctx.vwap : {};
      rows.push(mkRow({
        lane: 'fx', strategy: String(x.strategy), symbol: String(x.symbol),
        direction: String(x.direction || ''), day: String(x.day),
        r: Number(x.r),
        price: ctxNum(ctx, 'price', 'entry_price') ?? num(x.entry_price),
        vwap: ctxNum(vw, 'value', 'vwap') ?? ctxNum(ctx, 'sessionVwap', 'vwapValue', 'vwap'),
        sd: ctxNum(vw, 'sd', 'stdDev') ?? ctxNum(ctx, 'vwapSd', 'vwap_sd', 'sessionVwapSd'),
        poc: ctxNum(vp, 'poc') ?? ctxNum(ctx, 'vp_poc', 'poc'),
        vah: ctxNum(vp, 'vah') ?? ctxNum(ctx, 'vp_vah', 'vah'),
        val: ctxNum(vp, 'val') ?? ctxNum(ctx, 'vp_val', 'val'),
        atr: ctxNum(ctx, 'atr'),
      }));
    }
  } catch { /* honest zero */ }
  try {
    const { rows: fx } = await pool.query(
      `SELECT symbol, direction, realised_rr AS r, entry_price,
              coalesce(strategy_mode,'fx_live') AS strategy,
              (closed_at AT TIME ZONE 'UTC')::date::text AS day
         FROM fx_brain_outcomes
        WHERE user_id=$1 AND closed_at > now() - ($2 || ' days')::interval
          AND realised_rr IS NOT NULL
          AND ($3::text IS NULL OR $3::text = 'fx')
        ORDER BY closed_at ASC`, [userId, String(d), laneFilter]);
    for (const x of fx) rows.push(mkRow({
      lane: 'fx', strategy: String(x.strategy), symbol: String(x.symbol),
      direction: String(x.direction), day: String(x.day), r: Number(x.r),
      price: num(x.entry_price),
    }));
  } catch { /* honest zero */ }

  const deduped = dedupeRulerRows(rows as unknown as RulerRow[]) as unknown as VwapRow[];
  out.counts.kalshiPerp = deduped.filter((r) => r.lane === 'kalshi_perp').length;
  out.counts.crypto = deduped.filter((r) => r.lane === 'crypto').length;
  out.counts.fx = deduped.filter((r) => r.lane === 'fx').length;
  out.counts.sol = deduped.filter((r) => r.lane === 'sol').length;
  out.counts.vwapKnown = deduped.filter((r) => r.band.side !== 'unknown').length;
  out.counts.bandKnown = deduped.filter((r) => r.band.band !== 'unknown').length;
  out.counts.pocKnown = deduped.filter((r) => r.pocKnown).length;
  out.counts.exhaustionKnown = deduped.filter((r) => r.exhaustion !== 'unknown').length;
  out.counts.trendKnown = deduped.filter((r) => r.trendDay !== 'unknown').length;
  const asRows = deduped as unknown as RulerRow[];
  out.band = aggregateCells(asRows, (r) => `${(r as unknown as VwapRow).lane}:${(r as unknown as VwapRow).band.band}`, VWAP_MIN_CELL);
  out.side = aggregateCells(asRows, (r) => `${(r as unknown as VwapRow).lane}:${(r as unknown as VwapRow).band.side}`, VWAP_MIN_CELL);
  out.exhaustion = aggregateCells(asRows, (r) => `${(r as unknown as VwapRow).lane}:${(r as unknown as VwapRow).exhaustion}`, VWAP_MIN_CELL);
  out.trendDay = aggregateCells(asRows, (r) => `${(r as unknown as VwapRow).lane}:${(r as unknown as VwapRow).trendDay}`, VWAP_MIN_CELL);
  out.fade = aggregateCells(asRows, (r) => `${(r as unknown as VwapRow).lane}:${(r as unknown as VwapRow).cohort}`, VWAP_MIN_ARM);
  out.baseline = aggregateCells(
    deduped.filter((r) => BASELINE_STRATEGIES.has(r.strategy)) as unknown as RulerRow[],
    (r) => `${(r as unknown as VwapRow).lane}:${r.strategy}`, VWAP_MIN_CELL);

  // Registered VWAP-band fade trials, one per lane, 50-close screen each.
  for (const lane of (laneFilter ? [laneFilter] : ['kalshi_perp', 'crypto', 'fx', 'sol'])) {
    try {
      await registerTrial({
        userId, lane, strategy: VWAP_STRATEGY, kind: 'vwap_band_exhaustion',
        variantKey: `vwap_band:${lane}:fade_to_poc`,
        hypothesis: `${lane} (${vwapLaneQuality(lane)}, anchor ${vwapLaneAnchor(lane)}): wick into 3SD session VWAP band + flow failure (proxy labeled) + next candle failing higher/lower, faded with stop beyond the wick and target POC (not VWAP), beats trend-day band-riding continuation which stays out, in shadow`,
        sampleTarget: VWAP_MIN_ARM,
        stopRule: 'forward shadow only; no gate/sizing/live/auto use without 50 fresh closes + owner tap',
        params: { lane, volumeQuality: vwapLaneQuality(lane), anchor: vwapLaneAnchor(lane), cellFloor: VWAP_MIN_CELL, target: 'poc' },
      });
    } catch { /* feeder never breaks the read */ }
  }

  const fade = out.fade.filter((c) => c.key.includes(':vwap_fade_'));
  const fadeN = fade.reduce((s, c) => s + c.n, 0);
  out.verdict = !deduped.length
    ? laneFilter
      ? `No ${laneFilter} closes in window — honest zero for this lane, nothing claimed.`
      : 'No closes in window — honest zero, nothing claimed.'
    : out.counts.bandKnown === 0 && out.counts.exhaustionKnown === 0
      ? laneFilter
        ? `Deduped ${laneFilter} closes ${deduped.length}; VWAP side known on ${out.counts.vwapKnown}, POC known on ${out.counts.pocKnown} (reused from #267). Band/exhaustion/trend-day known on 0 — session VWAP/SD, wick extremes and next-candle failure were never stored, so the fade reads unknown until candidate stamps land. Nothing proven either way.`
        : `Deduped closes Kalshi ${out.counts.kalshiPerp} / crypto ${out.counts.crypto} / FX ${out.counts.fx} (proxy-volume) / Sol ${out.counts.sol}; VWAP side known on ${out.counts.vwapKnown}, POC known on ${out.counts.pocKnown} (reused from #267). Band/exhaustion/trend-day known on 0 — session VWAP/SD, wick extremes and next-candle failure were never stored, so the fade reads unknown until candidate stamps land. Nothing proven either way.`
      : fade.some((c) => c.meetsFloor)
        ? `VWAP fade cohort floored in ${laneFilter ?? 'a lane'} (n=${fadeN} total) — shadow evidence only, forward cohort + owner tap before any live talk. Trend-day ride stays its own stay-out cohort.`
        : `VWAP fade cohort n=${fadeN} below ${VWAP_MIN_ARM} floor per lane — no claim yet. Trend-day ride stays its own stay-out cohort.`;
  if (laneFilter) out.note = `${out.note}; lane filter: ${laneFilter} only`;
  return out;
}

export function vwapBandHealth(): {
  enabled: boolean; strategy: string;
  floors: VwapBandReport['floors']; laneQuality: Record<string, string>;
  laneAnchor: Record<string, string>; note: string;
} {
  return {
    enabled: vwapBandOn(), strategy: VWAP_STRATEGY,
    floors: { cell: VWAP_MIN_CELL, arm: VWAP_MIN_ARM },
    laneQuality: VWAP_LANE_QUALITY, laneAnchor: VWAP_LANE_ANCHOR,
    note: 'VWAP band exhaustion shadow: session VWAP + 1/2/3 SD bands per lane anchor, wick into 3SD + flow failure (proxy labeled) + next-candle failure fade to POC (stop beyond wick, target POC not VWAP), trend-day band-ride stay-out — Kalshi real volume first, FX proxy-volume, Sol DEX caution, read-only, VWAP_BAND=off kills',
  };
}
