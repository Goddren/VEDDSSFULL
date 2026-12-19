// ─────────────────────────────────────────────────────────────────────────────
// Kalshi stock-perp SHADOW lane tables (Phase 1, 2026-11-08).
// Modeled line-for-line on crypto_shadow_trades / crypto_shadow_context
// (crypto-shadow.ts) with the perp-specific additions the recon called for:
// touch prices at entry, contracts + cost model stamping, cumulative funding,
// a funding watermark, and an exclude_from_stats flag for corporate-action
// closes (a return booked across a split/dividend is fiction, not evidence).
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';

let _ensured: Promise<void> | null = null;
export function ensureKalshiPerpShadowTables(): Promise<void> {
  if (!_ensured) {
    _ensured = pool.query(`CREATE TABLE IF NOT EXISTS kalshi_perp_shadow_trades (
      id serial PRIMARY KEY, user_id int NOT NULL, strategy text NOT NULL, ticker text NOT NULL, underlying text NOT NULL,
      direction text NOT NULL,
      entry_price double precision NOT NULL, entry_bid double precision, entry_ask double precision,
      stop_loss double precision NOT NULL, take_profit double precision NOT NULL,
      sl_pct double precision NOT NULL, contracts double precision NOT NULL, notional_usd double precision NOT NULL,
      cost_bps double precision NOT NULL, cost_model text NOT NULL DEFAULT 'placeholder',
      funding_accrued_usd double precision NOT NULL DEFAULT 0, funding_through_ms bigint NOT NULL DEFAULT 0,
      score real, max_hours double precision NOT NULL, status text NOT NULL DEFAULT 'open',
      exit_price double precision, exit_reason text, gross_return_pct double precision, return_pct double precision,
      r_multiple double precision, peak_gain_pct double precision, exclude_from_stats boolean NOT NULL DEFAULT false,
      opened_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz)`)
      .then(() => pool.query(`CREATE INDEX IF NOT EXISTS kalshi_perp_shadow_trades_user_status ON kalshi_perp_shadow_trades (user_id, status)`))
      .then(() => pool.query(`CREATE TABLE IF NOT EXISTS kalshi_perp_shadow_context (
      trade_id int PRIMARY KEY, user_id int NOT NULL, strategy text NOT NULL, ticker text NOT NULL, direction text NOT NULL,
      spread_bps double precision, volume_24h_usd double precision, open_interest double precision,
      atr_pct double precision, h1_trend text, h4_trend text, htf_aligned boolean,
      funding_rate_at_entry double precision, session_et text, hour_utc int, hour_et int, day_of_week int,
      earnings_within_48h boolean, corporate_action_pending boolean, live_gate_blocked boolean,
      leverage_estimate double precision, tags text[], advice_at_entry text,
      closed_at timestamptz, exit_reason text, hold_minutes double precision, net_pct double precision, funding_paid_usd double precision)`))
      // Perp-brain build (2026-11-12): entry-time volume-profile context on
      // each trade (POC / value-area high / value-area low / price position),
      // so the bucket stats can learn VP-specific lessons from here forward.
      // Rows written before this build simply carry NULLs and contribute no
      // 'vp' bucket — no backfill is possible or attempted.
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_context ADD COLUMN IF NOT EXISTS vp_poc double precision`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_context ADD COLUMN IF NOT EXISTS vp_vah double precision`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_context ADD COLUMN IF NOT EXISTS vp_val double precision`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_context ADD COLUMN IF NOT EXISTS vp_position text`))
      // AI judge build (2026-11-22, kalshi-perp-ai-judge.ts): the AI
      // judge's verdict on each opened candidate, stamped at entry and
      // scored against the outcome by the panel scoreboard. The judge
      // NEVER gates — these columns are a record, not a decision. Rows
      // opened before this build (or with the judge off) carry NULLs.
      // ai_judge_failure: 'budget' | 'timeout' | 'provider' | 'bad_json'
      // when the verdict is 'no_verdict'. ai_judge_metered: the candidate
      // consumed an answered engine-marked AI call (metered once by the
      // shared failover client against the daily engine pool).
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_context ADD COLUMN IF NOT EXISTS ai_judge_verdict text`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_context ADD COLUMN IF NOT EXISTS ai_judge_confidence double precision`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_context ADD COLUMN IF NOT EXISTS ai_judge_reason text`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_context ADD COLUMN IF NOT EXISTS ai_judge_model text`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_context ADD COLUMN IF NOT EXISTS ai_judge_failure text`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_context ADD COLUMN IF NOT EXISTS ai_judge_metered boolean`))
      // Exact-cost build (2026-11-16, kalshi-perp-costs.ts): funding
      // provenance + the in-window estimate carried on each trade.
      // funding_model: 'legacy' for every row opened before this build or
      // under the legacy cost model (the column default — history is
      // never rewritten), 'exact_v1' while an exact-era trade is open,
      // then 'actual' (all booked funding reconciled to Kalshi's prints)
      // or 'estimate' (the historical read failed across a print and the
      // close booked the in-progress estimate — visible, never silent).
      // funding_estimate_usd is the CURRENT window's estimated funding
      // P&L for an open exact-era trade, refreshed by the resolver; it is
      // display-only and zeroed at close — realized funding lives in
      // funding_accrued_usd alone.
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_trades ADD COLUMN IF NOT EXISTS funding_model text NOT NULL DEFAULT 'legacy'`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_trades ADD COLUMN IF NOT EXISTS funding_estimate_usd double precision NOT NULL DEFAULT 0`))
      // Stats blow-up fix (2026-11-16): closes whose computed values are
      // physically impossible for this lane (|return_pct| beyond the
      // ±100 bound — corrupt price inputs) are stamped excluded with the
      // reason here ('entry_price' | 'exit_price' | 'gross_return' |
      // 'funding' | 'net_return'), so the quarantine is auditable row by
      // row instead of a silent drop. NULL on every valid close.
      // Reasons: 'entry_price' | 'notional' | 'exit_price' |
      // 'gross_return' | 'funding' | 'net_return'.
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_trades ADD COLUMN IF NOT EXISTS stats_invalid_reason text`))
      // Small-account brain (2026-11-26, kalshi-perp-small-account.ts):
      // the entry-time small-account stamps on the CONTEXT row (the
      // established place for entry stamps — VP, judge): the virtual
      // wallet equity the mirror sized against and the ladder mode in
      // force. NULL on every row opened with the kill switch off or
      // before this build — no backfill is possible or attempted.
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_context ADD COLUMN IF NOT EXISTS sa_virtual_equity_usd double precision`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_context ADD COLUMN IF NOT EXISTS sa_mode text`))
      // Win-Side Brain (2026-12-01, win-side-brain.ts): complete the
      // excursion record on the TRADES row — peak_gain_pct has been
      // recorded since the lane opened but its adverse mirror never
      // was. peak_loss_pct is the max adverse excursion (a positive
      // magnitude, same convention as peak_gain_pct); the *_at_min
      // columns say when (minutes after open) each peak printed;
      // path_r is a JSONB object keyed by minute mark ("15","30","60",
      // "120","240","close") holding the trade's R multiple at that
      // mark — the ordered path exit recipes are graded against.
      // Updated by the same candle walk that maintains peak_gain_pct;
      // no new market-data calls. Rows opened before this build carry
      // NULLs and are excluded from recipe grading — no backfill is
      // possible or attempted.
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_trades ADD COLUMN IF NOT EXISTS peak_loss_pct double precision`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_trades ADD COLUMN IF NOT EXISTS peak_gain_at_min double precision`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_trades ADD COLUMN IF NOT EXISTS peak_loss_at_min double precision`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_trades ADD COLUMN IF NOT EXISTS path_r jsonb`))
      // Entry Variants (2026-12-08, entry-variants.ts): the variant
      // that opened this trade ('V1'..'V4', 'A1'.., or 'PARENT' for a
      // default-delayed parent entry — parent rows carry NULL). Variant
      // rows also carry exclude_from_stats=true, so the parent's own
      // stats and promotion counts include V0 entries only. NULL on
      // every row opened before this build.
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_trades ADD COLUMN IF NOT EXISTS variant_id text`))
      // Win-Side Brain setup grading: the grade stamped on the CONTEXT
      // row at entry (the established place for entry stamps) plus the
      // three legs that produced it, so any grade can be audited back
      // to its evidence. NULL on every row opened with the master
      // switch off or before this build.
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_context ADD COLUMN IF NOT EXISTS setup_grade text`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_context ADD COLUMN IF NOT EXISTS grade_favor boolean`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_context ADD COLUMN IF NOT EXISTS grade_judge boolean`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_context ADD COLUMN IF NOT EXISTS grade_plan boolean`))
      // Dec 14 loss-cap audit: gross R beside net R (r_multiple) so the
      // fee drag is visible per trade, not inferred.
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_trades ADD COLUMN IF NOT EXISTS gross_r_multiple double precision`))
      // Dec 14 exit/HTF upgrade (kalshi-perp-upgrade.ts): partial-bank
      // state on the TRADES row. exit_model is stamped at entry
      // ('partial_bank_v1' | 'legacy', default legacy so every pre-build
      // and variant row keeps the old exit); partial_bank_* record the
      // banked leg when it fills; legacy_same_exit_* is the same-exit
      // comparison booked at close. Recalibrated grade columns live on
      // the CONTEXT row beside the legacy setup_grade (untouched — it
      // still feeds live sizing; grade_v2 is shadow proof only).
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_trades ADD COLUMN IF NOT EXISTS exit_model text NOT NULL DEFAULT 'legacy'`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_trades ADD COLUMN IF NOT EXISTS partial_banked_at timestamptz`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_trades ADD COLUMN IF NOT EXISTS partial_bank_price double precision`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_trades ADD COLUMN IF NOT EXISTS partial_bank_frac double precision`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_trades ADD COLUMN IF NOT EXISTS partial_bank_gross_pct double precision`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_trades ADD COLUMN IF NOT EXISTS legacy_same_exit_r double precision`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_trades ADD COLUMN IF NOT EXISTS legacy_same_exit_pct double precision`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_context ADD COLUMN IF NOT EXISTS grade_v2 text`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_context ADD COLUMN IF NOT EXISTS grade_score_v2 double precision`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_context ADD COLUMN IF NOT EXISTS grade_version text`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_context ADD COLUMN IF NOT EXISTS grade_v2_legs jsonb`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_context ADD COLUMN IF NOT EXISTS htf_state text`))
      // Dec 18 exit A/B + lane split (kalshi-perp-upgrade.ts §4):
      // exit_arm is the A/B arm stamped at entry ('control_partial_bank'
      // | 'tight_bank75' | 'target_1r'; NULL on pre-build, variant, AES
      // and experiment-off rows); entry_lane is the lane stamp
      // ('crypto_aligned' | 'standard' | '*_explore'). Both live on the
      // TRADES row beside exit_model so arm/lane readouts need no join
      // and the resolver reads the same row it already walks.
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_trades ADD COLUMN IF NOT EXISTS exit_arm text`))
      .then(() => pool.query(`ALTER TABLE kalshi_perp_shadow_trades ADD COLUMN IF NOT EXISTS entry_lane text`))
      .then(() => undefined)
      .catch((e) => { _ensured = null; throw e; });
  }
  return _ensured;
}
