// ─────────────────────────────────────────────────────────────────────────────
// Kalshi LATE-WINDOW FAVORITE SHADOW lane tables (2026-11-28).
// Modeled on ensure-kalshi-sports-shadow-tables.ts (trades + context pair).
//
// Binary shape: a shadow position is a YES buy at an ask in cents on one
// event market (sports game-winner or weather high-temp bracket), opened
// only in the last stretch before the event ends; it resolves once, at
// Kalshi settlement, to 100 (YES) or 0 (NO). return_pct is NET of the
// stamped placeholder Kalshi taker-fee estimate; r_multiple =
// return_pct / 100 (whole stake = 1R). The context row carries the model
// evidence (probability + source, edge after fees, minutes-to-close at
// entry), the maker counterfactual (rest-at-bid fill, graded at close),
// and the max favorable/adverse excursion seen while the position was open.
// ─────────────────────────────────────────────────────────────────────────────
import { pool } from '../db';

let _ensured: Promise<void> | null = null;
export function ensureKalshiLateFavoriteShadowTables(): Promise<void> {
  if (!_ensured) {
    _ensured = pool.query(`CREATE TABLE IF NOT EXISTS kalshi_late_favorite_shadow_trades (
      id serial PRIMARY KEY, user_id int NOT NULL, strategy text NOT NULL DEFAULT 'late_window_favorite',
      category text NOT NULL, subject text NOT NULL, opponent text,
      league text, city_code text, city_name text,
      series_ticker text NOT NULL, event_ticker text NOT NULL, ticker text NOT NULL,
      subtitle text, target_date text,
      direction text NOT NULL DEFAULT 'LONG',
      entry_price_cents int NOT NULL, entry_bid_cents int, entry_ask_cents int,
      model_prob_pct double precision NOT NULL, edge_cents double precision NOT NULL,
      model_source text, minutes_to_close_at_entry double precision,
      liquidity double precision, event_end_time timestamptz,
      contracts double precision NOT NULL, notional_usd double precision NOT NULL,
      fee_pct double precision NOT NULL DEFAULT 0, cost_model text NOT NULL DEFAULT 'placeholder',
      status text NOT NULL DEFAULT 'open',
      result text, exit_price_cents int, exit_reason text,
      gross_return_pct double precision, return_pct double precision, r_multiple double precision,
      exclude_from_stats boolean NOT NULL DEFAULT false,
      opened_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz)`)
      .then(() => pool.query(`CREATE INDEX IF NOT EXISTS kalshi_late_favorite_shadow_trades_user_status ON kalshi_late_favorite_shadow_trades (user_id, status)`))
      .then(() => pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS kalshi_late_favorite_shadow_trades_open_uniq ON kalshi_late_favorite_shadow_trades (user_id, ticker) WHERE status='open'`))
      .then(() => pool.query(`CREATE TABLE IF NOT EXISTS kalshi_late_favorite_shadow_context (
      trade_id int PRIMARY KEY, user_id int NOT NULL, strategy text NOT NULL DEFAULT 'late_window_favorite',
      category text NOT NULL, ticker text NOT NULL,
      model_prob_pct double precision, model_source text,
      market_ask_cents int, market_bid_cents int,
      edge_after_fees_pts double precision, spread_cents int,
      liquidity double precision, minutes_to_close double precision, hour_utc int,
      book_home_price_dec double precision, book_away_price_dec double precision,
      ensemble_members int, ensemble_median_f double precision,
      maker_entry_cents int, maker_return_pct double precision,
      max_favorable_pct double precision, max_adverse_pct double precision,
      closed_at timestamptz, exit_reason text, hold_minutes double precision, net_pct double precision)`))
      .then(() => undefined)
      .catch((e) => { _ensured = null; throw e; });
  }
  return _ensured;
}
