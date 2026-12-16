import { pool } from '../db';

/* ─── Perp Mimic (Dec 4, 2026) ─────────────────────────────────────────────
   Automatic shadow mimicry for Kalshi perps, built for the Trader Feed
   (spec: TRADER-FEED-SPEC v1, §V2). When a trader a user mimics opens a
   perp shadow trade, a mirror opens in the mimicker's OWN perp shadow
   book on the same terms (ticker, direction, stop, target) — fresh
   signals only (opened within FRESH_WINDOW_MIN), so the entry price is
   still honest. When the source trade closes, any mirror still open is
   closed on the source's exit terms. Mirrors are rows in
   kalshi_perp_shadow_trades with strategy 'mimic' — the lane's own
   resolver also walks them (same stop/target), and they are stamped so
   they never count in any strategy's stats or promotion numbers
   (exclude_from_stats). SHADOW ONLY: this module has no order path.
   Kill switches: PERP_MIMIC=off or TRADER_FEED=off. */

export const PERP_MIMIC_FRESH_WINDOW_MIN = 15;
const TICK_MS = 60_000;

let ensured = false;
export async function ensurePerpMimicTables(): Promise<void> {
  if (ensured) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS perp_mimic_links (
      id serial PRIMARY KEY,
      mimicker_user_id int NOT NULL,
      source_user_id int NOT NULL,
      active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now(),
      UNIQUE (mimicker_user_id, source_user_id)
    )`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS perp_mimic_positions (
      id serial PRIMARY KEY,
      link_id int NOT NULL,
      source_trade_id int NOT NULL UNIQUE,
      mimic_trade_id int NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )`);
  ensured = true;
}

export async function setPerpMimic(mimickerUserId: number, sourceUserId: number, active: boolean): Promise<void> {
  await ensurePerpMimicTables();
  await pool.query(
    `INSERT INTO perp_mimic_links (mimicker_user_id, source_user_id, active)
     VALUES ($1, $2, $3)
     ON CONFLICT (mimicker_user_id, source_user_id)
     DO UPDATE SET active = EXCLUDED.active`,
    [mimickerUserId, sourceUserId, active]);
  if (active) {
    // Mimicking implies following — the source's book belongs in the feed.
    await pool.query(
      `INSERT INTO follows (follower_id, following_id) VALUES ($1, $2)
       ON CONFLICT DO NOTHING`,
      [mimickerUserId, sourceUserId]);
  }
}

export async function getMimickedSourceIds(mimickerUserId: number): Promise<number[]> {
  await ensurePerpMimicTables();
  const { rows } = await pool.query(
    `SELECT source_user_id FROM perp_mimic_links WHERE mimicker_user_id = $1 AND active`,
    [mimickerUserId]);
  return rows.map((r: any) => Number(r.source_user_id));
}

async function mimicTick(): Promise<void> {
  await ensurePerpMimicTables();
  const { rows: links } = await pool.query(
    `SELECT id, mimicker_user_id, source_user_id FROM perp_mimic_links WHERE active`);
  for (const link of links) {
    // 1) Mirror fresh opens from the source's shadow book.
    const { rows: fresh } = await pool.query(
      `SELECT t.* FROM kalshi_perp_shadow_trades t
        WHERE t.user_id = $1 AND t.status = 'open'
          AND t.strategy <> 'mimic'
          AND t.opened_at >= now() - ($2::int * interval '1 minute')
          AND NOT EXISTS (SELECT 1 FROM perp_mimic_positions p WHERE p.source_trade_id = t.id)
        ORDER BY t.opened_at ASC LIMIT 10`,
      [link.source_user_id, PERP_MIMIC_FRESH_WINDOW_MIN]);
    for (const t of fresh) {
      const inserted: any = await pool.query(
        `INSERT INTO kalshi_perp_shadow_trades
           (user_id, strategy, ticker, underlying, direction, entry_price,
            entry_bid, entry_ask, stop_loss, take_profit, sl_pct, contracts,
            notional_usd, cost_bps, cost_model, score, max_hours,
            exclude_from_stats, exit_model)
         VALUES ($1, 'mimic', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, true, $17)
         RETURNING id`,
        [link.mimicker_user_id, t.ticker, t.underlying, t.direction, t.entry_price,
         t.entry_bid, t.entry_ask, t.stop_loss, t.take_profit, t.sl_pct, t.contracts,
         t.notional_usd, t.cost_bps, t.cost_model, t.score, t.max_hours, t.exit_model ?? 'legacy']);
      const mimicId = inserted.rows?.[0]?.id;
      if (mimicId) {
        await pool.query(
          `INSERT INTO perp_mimic_positions (link_id, source_trade_id, mimic_trade_id)
           VALUES ($1, $2, $3) ON CONFLICT (source_trade_id) DO NOTHING`,
          [link.id, t.id, mimicId]);
      }
    }

    // 2) Mirror exits: source closed, mirror still open → close on the
    //    source's exit terms (identical entry/levels ⇒ identical result).
    const { rows: exits } = await pool.query(
      `SELECT s.exit_price, s.exit_reason, s.gross_return_pct, s.return_pct,
              s.r_multiple, m.id AS mimic_id
         FROM perp_mimic_positions p
         JOIN kalshi_perp_shadow_trades s ON s.id = p.source_trade_id
         JOIN kalshi_perp_shadow_trades m ON m.id = p.mimic_trade_id
        WHERE p.link_id = $1 AND s.status = 'closed' AND m.status = 'open'`,
      [link.id]);
    for (const e of exits) {
      await pool.query(
        `UPDATE kalshi_perp_shadow_trades
            SET status = 'closed', exit_price = $2,
                exit_reason = $3, gross_return_pct = $4, return_pct = $5,
                r_multiple = $6, closed_at = now()
          WHERE id = $1 AND status = 'open'`,
        [e.mimic_id, e.exit_price,
         e.exit_reason ? `mimic: ${e.exit_reason}` : 'mimic: source closed',
         e.gross_return_pct, e.return_pct, e.r_multiple]);
    }
  }
}

let started = false;
export function startPerpMimicLoop(): void {
  if (started) return;
  if (process.env.PERP_MIMIC === 'off' || process.env.TRADER_FEED === 'off') {
    console.log('[perp-mimic] disabled by kill switch');
    return;
  }
  started = true;
  setInterval(() => {
    mimicTick().catch((e) => console.error('[perp-mimic] tick failed:', e?.message ?? e));
  }, TICK_MS).unref?.();
  console.log('[perp-mimic] started — SHADOW mimicry for Kalshi perps (no credentials, no orders).');
}
