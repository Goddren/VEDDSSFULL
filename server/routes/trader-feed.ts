import { Router, Request, Response } from 'express';
import { pool } from '../db';

const router = Router();

/* ─── Trader Feed (Dec 4, 2026) ────────────────────────────────────────────
   Spec: goals/veddbuild-app-and-content-studio-improvements/files/
   TRADER-FEED-SPEC.md. One feed of trade cards from three REAL sources:
   followed Sol wallets (sol-follower shadow book), copy-trade logs (FX
   traders the user copies), and Kalshi perp shadow trades from the user
   and every trader they follow (follows table). Likes + comments key on a
   stable item_key (sol:<id> / copy:<id> / perp:<id>). Real numbers only —
   nothing here invents a stat. Mimic stays shadow: this router creates
   NO order path. Kill switch: TRADER_FEED=off blocks mutations. */

let ensured = false;
async function ensureFeedTables(): Promise<void> {
  if (ensured) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS trade_feed_likes (
      user_id int NOT NULL,
      item_key text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, item_key)
    )`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS trade_feed_comments (
      id serial PRIMARY KEY,
      user_id int NOT NULL,
      item_key text NOT NULL,
      body text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )`);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS trade_feed_comments_item
    ON trade_feed_comments (item_key, created_at)`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS trade_feed_shares (
      id serial PRIMARY KEY,
      user_id int NOT NULL,
      item_key text NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now()
    )`);
  ensured = true;
}

const ITEM_KEY_RE = /^(sol|copy|perp):\d+$/;

type FeedItem = {
  key: string;
  lane: 'crypto' | 'perps' | 'fx';
  source: string;
  sourceUserId: number | null;
  mine: boolean;
  wallet: string | null;
  symbol: string;
  side: string;
  status: string;
  entryPrice: number | null;
  exitPrice: number | null;
  resultPct: number | null;
  resultUsd: number | null;
  note: string | null;
  at: string;
  likeCount: number;
  commentCount: number;
  shareCount: number;
  likedByMe: boolean;
  record?: any;
  mimicking?: boolean;
};

function rowsOf(result: any): any[] {
  return Array.isArray(result) ? result : (result?.rows ?? []);
}

router.get('/feed', async (req: Request, res: Response) => {
  try {
    if (!req.isAuthenticated()) return res.status(401).json({ error: 'Not authenticated' });
    const userId = (req.user as any).id;
    await ensureFeedTables();
    const items: FeedItem[] = [];

    // 1) Followed Sol wallets — the wallet follower's shadow book.
    try {
      const { getSolFollowerReport } = await import('../services/sol-follower');
      const report = await getSolFollowerReport(userId);
      for (const p of report.open || []) {
        items.push({
          key: `sol:${p.id}`, lane: 'crypto',
          source: p.leader_label || 'Followed wallet', sourceUserId: null, mine: false,
          wallet: p.leader_wallet, symbol: p.symbol || 'SOL token',
          side: 'Follow buy', status: 'open',
          entryPrice: p.entry_price != null ? Number(p.entry_price) : null,
          exitPrice: null, resultPct: null, resultUsd: null,
          note: 'Shadow follow — practice book, no real orders.',
          at: new Date(p.opened_at).toISOString(),
          likeCount: 0, commentCount: 0, shareCount: 0, likedByMe: false,
        });
      }
      for (const p of report.recentClosed || []) {
        items.push({
          key: `sol:${p.id}`, lane: 'crypto',
          source: p.leader_label || 'Followed wallet', sourceUserId: null, mine: false,
          wallet: p.leader_wallet, symbol: p.symbol || 'SOL token',
          side: 'Follow buy', status: 'closed',
          entryPrice: p.entry_price != null ? Number(p.entry_price) : null,
          exitPrice: null,
          resultPct: p.net_pct != null ? Number(p.net_pct) : null,
          resultUsd: null,
          note: p.close_reason ? `Closed: ${p.close_reason}. Shadow follow — practice book.` : 'Shadow follow — practice book.',
          at: new Date(p.closed_at || p.opened_at).toISOString(),
          likeCount: 0, commentCount: 0, shareCount: 0, likedByMe: false,
        });
      }
    } catch (e) {
      console.error('[trader-feed] sol source failed:', (e as any)?.message ?? e);
    }

    // 2) Copy trades — FX traders this user copies (copy_trade_logs).
    try {
      const result: any = await pool.query(
        `SELECT ctl.id, ctl.pair, ctl.direction, ctl.entry_price, ctl.exit_price,
                ctl.pnl, ctl.status, ctl.opened_at, ctl.closed_at,
                u.username AS source_username
           FROM copy_trade_logs ctl
           JOIN users u ON u.id = ctl.source_user_id
          WHERE ctl.copier_id = $1
          ORDER BY ctl.opened_at DESC LIMIT 50`, [userId]);
      for (const r of rowsOf(result)) {
        items.push({
          key: `copy:${r.id}`, lane: 'fx',
          source: r.source_username || 'Trader', sourceUserId: null, mine: false, wallet: null,
          symbol: r.pair, side: r.direction, status: r.status,
          entryPrice: r.entry_price != null ? Number(r.entry_price) : null,
          exitPrice: r.exit_price != null ? Number(r.exit_price) : null,
          resultPct: null,
          resultUsd: r.pnl != null ? Number(r.pnl) : null,
          note: 'Your copied trade — mirrored from this trader.',
          at: new Date(r.closed_at || r.opened_at).toISOString(),
          likeCount: 0, commentCount: 0, shareCount: 0, likedByMe: false,
        });
      }
    } catch (e) {
      console.error('[trader-feed] copy source failed:', (e as any)?.message ?? e);
    }

    // 3) Kalshi perp shadow trades — mine + traders I follow.
    try {
      const followed: any = await pool.query(
        `SELECT following_id FROM follows WHERE follower_id = $1`, [userId]);
      const ids = [userId, ...rowsOf(followed).map((r: any) => Number(r.following_id))];
      const result: any = await pool.query(
        `SELECT t.id, t.user_id, t.strategy, t.ticker, t.direction, t.entry_price,
                t.exit_price, t.return_pct, t.r_multiple, t.status, t.exit_reason,
                t.opened_at, t.closed_at, u.username
           FROM kalshi_perp_shadow_trades t
           JOIN users u ON u.id = t.user_id
          WHERE t.user_id = ANY($1::int[])
          ORDER BY t.opened_at DESC LIMIT 50`, [ids]);
      for (const r of rowsOf(result)) {
        const mine = Number(r.user_id) === userId;
        items.push({
          key: `perp:${r.id}`, lane: 'perps',
          source: mine ? 'Your perp book' : (r.username || 'Trader'),
          sourceUserId: Number(r.user_id), mine, wallet: null,
          symbol: r.ticker, side: r.direction, status: r.status,
          entryPrice: r.entry_price != null ? Number(r.entry_price) : null,
          exitPrice: r.exit_price != null ? Number(r.exit_price) : null,
          resultPct: r.return_pct != null ? Number(r.return_pct) : null,
          resultUsd: null,
          note: `Strategy: ${r.strategy}. Shadow book — practice trades, not live orders.${r.exit_reason ? ` Exit: ${r.exit_reason}.` : ''}`,
          at: new Date(r.closed_at || r.opened_at).toISOString(),
          likeCount: 0, commentCount: 0, shareCount: 0, likedByMe: false,
        });
      }
    } catch (e) {
      console.error('[trader-feed] perp source failed:', (e as any)?.message ?? e);
    }

    // Attach wallet records (score before you mimic) + mimic state.
    try {
      const { getSolFollowerReport } = await import('../services/sol-follower');
      const report = await getSolFollowerReport(userId);
      const byWallet = new Map((report.wallets || []).map((w: any) => [w.wallet, w.score]));
      for (const item of items) {
        if (item.lane === 'crypto' && item.wallet && byWallet.has(item.wallet)) {
          const s: any = byWallet.get(item.wallet);
          item.record = {
            trades: s.trades, wins: s.wins,
            winRate: s.trades ? Math.round((s.wins / s.trades) * 100) : null,
            avgPct: s.avgNetPct, avgR: s.avgR, verdictLine: s.verdictLine,
          };
        }
      }
    } catch { /* records are an enhancement — the feed still stands without them */ }
    try {
      const { getMimickedSourceIds } = await import('../services/perp-mimic');
      const mimicking = new Set(await getMimickedSourceIds(userId));
      for (const item of items) {
        if (item.lane === 'perps' && item.sourceUserId) item.mimicking = mimicking.has(item.sourceUserId);
      }
    } catch { /* same — enhancement only */ }

    items.sort((a, b) => (a.at < b.at ? 1 : -1));
    const top = items.slice(0, 60);

    // Enrich with likes/comments.
    if (top.length) {
      const keys = top.map((i) => i.key);
      const likeCounts: any = await pool.query(
        `SELECT item_key, COUNT(*)::int AS c FROM trade_feed_likes WHERE item_key = ANY($1::text[]) GROUP BY item_key`, [keys]);
      const myLikes: any = await pool.query(
        `SELECT item_key FROM trade_feed_likes WHERE user_id = $1 AND item_key = ANY($2::text[])`, [userId, keys]);
      const commentCounts: any = await pool.query(
        `SELECT item_key, COUNT(*)::int AS c FROM trade_feed_comments WHERE item_key = ANY($1::text[]) GROUP BY item_key`, [keys]);
      const shareCounts: any = await pool.query(
        `SELECT item_key, COUNT(*)::int AS c FROM trade_feed_shares WHERE item_key = ANY($1::text[]) GROUP BY item_key`, [keys]);
      const lc = new Map(rowsOf(likeCounts).map((r: any) => [r.item_key, Number(r.c)]));
      const cc = new Map(rowsOf(commentCounts).map((r: any) => [r.item_key, Number(r.c)]));
      const sc = new Map(rowsOf(shareCounts).map((r: any) => [r.item_key, Number(r.c)]));
      const mine = new Set(rowsOf(myLikes).map((r: any) => r.item_key));
      for (const item of top) {
        item.likeCount = lc.get(item.key) || 0;
        item.commentCount = cc.get(item.key) || 0;
        item.shareCount = sc.get(item.key) || 0;
        item.likedByMe = mine.has(item.key);
      }
    }

    res.json({ items: top });
  } catch (err: any) {
    console.error('[trader-feed feed]', err);
    res.status(500).json({ error: 'Failed to load the trader feed' });
  }
});

router.post('/like', async (req: Request, res: Response) => {
  try {
    if (process.env.TRADER_FEED === 'off') return res.status(403).json({ error: 'Trader Feed is turned off right now.' });
    if (!req.isAuthenticated()) return res.status(401).json({ error: 'Not authenticated' });
    const userId = (req.user as any).id;
    const itemKey = String(req.body?.itemKey || '');
    if (!ITEM_KEY_RE.test(itemKey)) return res.status(400).json({ error: 'Bad trade reference.' });
    await ensureFeedTables();
    const existing: any = await pool.query(
      `SELECT 1 FROM trade_feed_likes WHERE user_id = $1 AND item_key = $2`, [userId, itemKey]);
    let liked: boolean;
    if (rowsOf(existing).length) {
      await pool.query(`DELETE FROM trade_feed_likes WHERE user_id = $1 AND item_key = $2`, [userId, itemKey]);
      liked = false;
    } else {
      await pool.query(`INSERT INTO trade_feed_likes (user_id, item_key) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [userId, itemKey]);
      liked = true;
    }
    const count: any = await pool.query(
      `SELECT COUNT(*)::int AS c FROM trade_feed_likes WHERE item_key = $1`, [itemKey]);
    res.json({ liked, likeCount: Number(rowsOf(count)[0]?.c || 0) });
  } catch (err: any) {
    console.error('[trader-feed like]', err);
    res.status(500).json({ error: 'Like failed' });
  }
});

router.get('/comments', async (req: Request, res: Response) => {
  try {
    if (!req.isAuthenticated()) return res.status(401).json({ error: 'Not authenticated' });
    const itemKey = String(req.query.itemKey || '');
    if (!ITEM_KEY_RE.test(itemKey)) return res.status(400).json({ error: 'Bad trade reference.' });
    await ensureFeedTables();
    const result: any = await pool.query(
      `SELECT c.id, c.body, c.created_at, u.username
         FROM trade_feed_comments c
         JOIN users u ON u.id = c.user_id
        WHERE c.item_key = $1
        ORDER BY c.created_at ASC LIMIT 100`, [itemKey]);
    res.json({ comments: rowsOf(result) });
  } catch (err: any) {
    console.error('[trader-feed comments]', err);
    res.status(500).json({ error: 'Failed to load comments' });
  }
});

router.post('/comment', async (req: Request, res: Response) => {
  try {
    if (process.env.TRADER_FEED === 'off') return res.status(403).json({ error: 'Trader Feed is turned off right now.' });
    if (!req.isAuthenticated()) return res.status(401).json({ error: 'Not authenticated' });
    const userId = (req.user as any).id;
    const itemKey = String(req.body?.itemKey || '');
    const body = String(req.body?.body || '').trim();
    if (!ITEM_KEY_RE.test(itemKey)) return res.status(400).json({ error: 'Bad trade reference.' });
    if (!body || body.length > 500) return res.status(400).json({ error: 'Comment must be 1–500 characters.' });
    await ensureFeedTables();
    const result: any = await pool.query(
      `INSERT INTO trade_feed_comments (user_id, item_key, body) VALUES ($1, $2, $3)
       RETURNING id, body, created_at`, [userId, itemKey, body]);
    const row = rowsOf(result)[0];
    const me: any = await pool.query(`SELECT username FROM users WHERE id = $1`, [userId]);
    res.json({ comment: { ...row, username: rowsOf(me)[0]?.username ?? 'You' } });
  } catch (err: any) {
    console.error('[trader-feed comment]', err);
    res.status(500).json({ error: 'Comment failed' });
  }
});

/* ─── Records + discovery + perp mimic (Trader Feed v2, Dec 4, 2026) ─────
   Chris's rule: nobody mimics blind — the trader's past results show
   BEFORE the mimic button means anything. All aggregates are computed
   from the real shadow book; mimic mirrors never count in a trader's
   record (exclude_from_stats + strategy <> 'mimic' on the source side
   is enforced by the mimic engine itself). */

const RECORD_SQL = `
  SELECT
    (COUNT(*) FILTER (WHERE status='closed' AND exclude_from_stats IS NOT TRUE))::int AS trades,
    (COUNT(*) FILTER (WHERE status='closed' AND exclude_from_stats IS NOT TRUE AND return_pct > 0))::int AS wins,
    AVG(return_pct) FILTER (WHERE status='closed' AND exclude_from_stats IS NOT TRUE) AS avg_pct,
    AVG(r_multiple) FILTER (WHERE status='closed' AND exclude_from_stats IS NOT TRUE) AS avg_r,
    SUM(return_pct) FILTER (WHERE status='closed' AND exclude_from_stats IS NOT TRUE) AS net_pct,
    (COUNT(*) FILTER (WHERE status='open'))::int AS open_count
  FROM kalshi_perp_shadow_trades WHERE user_id = $1`;

function shapeRecord(r: any) {
  const trades = Number(r?.trades || 0);
  const wins = Number(r?.wins || 0);
  return {
    trades,
    wins,
    winRate: trades ? Math.round((wins / trades) * 100) : null,
    avgPct: r?.avg_pct != null ? Number(r.avg_pct) : null,
    avgR: r?.avg_r != null ? Number(r.avg_r) : null,
    netPct: r?.net_pct != null ? Number(r.net_pct) : null,
    openCount: Number(r?.open_count || 0),
  };
}

router.get('/record/user/:id', async (req: Request, res: Response) => {
  try {
    if (!req.isAuthenticated()) return res.status(401).json({ error: 'Not authenticated' });
    const targetId = Number(req.params.id);
    if (!Number.isFinite(targetId)) return res.status(400).json({ error: 'Bad trader reference.' });
    const rec: any = await pool.query(RECORD_SQL, [targetId]);
    const user: any = await pool.query(`SELECT username FROM users WHERE id = $1`, [targetId]);
    res.json({ username: rowsOf(user)[0]?.username ?? 'Trader', record: shapeRecord(rowsOf(rec)[0]) });
  } catch (err: any) {
    console.error('[trader-feed record]', err);
    res.status(500).json({ error: 'Failed to load the record' });
  }
});

router.get('/discover', async (req: Request, res: Response) => {
  try {
    if (!req.isAuthenticated()) return res.status(401).json({ error: 'Not authenticated' });
    const userId = (req.user as any).id;

    const { getMimickedSourceIds } = await import('../services/perp-mimic');
    const mimicking = new Set(await getMimickedSourceIds(userId));
    const followedRes: any = await pool.query(
      `SELECT following_id FROM follows WHERE follower_id = $1`, [userId]);
    const following = new Set(rowsOf(followedRes).map((r: any) => Number(r.following_id)));

    const tradersRes: any = await pool.query(
      `SELECT t.user_id, u.username,
              (COUNT(*) FILTER (WHERE t.status='closed' AND t.exclude_from_stats IS NOT TRUE))::int AS trades,
              (COUNT(*) FILTER (WHERE t.status='closed' AND t.exclude_from_stats IS NOT TRUE AND t.return_pct > 0))::int AS wins,
              AVG(t.return_pct) FILTER (WHERE t.status='closed' AND t.exclude_from_stats IS NOT TRUE) AS avg_pct,
              AVG(t.r_multiple) FILTER (WHERE t.status='closed' AND t.exclude_from_stats IS NOT TRUE) AS avg_r,
              SUM(t.return_pct) FILTER (WHERE t.status='closed' AND t.exclude_from_stats IS NOT TRUE) AS net_pct,
              (COUNT(*) FILTER (WHERE t.status='open'))::int AS open_count
         FROM kalshi_perp_shadow_trades t
         JOIN users u ON u.id = t.user_id
        WHERE t.user_id <> $1
        GROUP BY t.user_id, u.username
        ORDER BY trades DESC LIMIT 20`, [userId]);
    const traders = rowsOf(tradersRes).map((r: any) => ({
      userId: Number(r.user_id),
      username: r.username,
      record: shapeRecord(r),
      following: following.has(Number(r.user_id)),
      mimicking: mimicking.has(Number(r.user_id)),
    }));

    let wallets: any[] = [];
    try {
      const { getSolFollowerReport } = await import('../services/sol-follower');
      const report = await getSolFollowerReport(userId);
      wallets = (report.wallets || []).map((w: any) => ({
        wallet: w.wallet,
        label: w.label,
        record: w.score ? {
          trades: w.score.trades, wins: w.score.wins,
          winRate: w.score.trades ? Math.round((w.score.wins / w.score.trades) * 100) : null,
          avgPct: w.score.avgNetPct, avgR: w.score.avgR,
          verdict: w.score.verdict, verdictLine: w.score.verdictLine,
          openCount: w.score.openCount,
        } : null,
      }));
    } catch (e) {
      console.error('[trader-feed discover] sol source failed:', (e as any)?.message ?? e);
    }

    res.json({ traders, wallets });
  } catch (err: any) {
    console.error('[trader-feed discover]', err);
    res.status(500).json({ error: 'Failed to load discovery' });
  }
});

router.post('/mimic-perp', async (req: Request, res: Response) => {
  try {
    if (process.env.TRADER_FEED === 'off' || process.env.PERP_MIMIC === 'off') {
      return res.status(403).json({ error: 'Perp mimic is turned off right now.' });
    }
    if (!req.isAuthenticated()) return res.status(401).json({ error: 'Not authenticated' });
    const userId = (req.user as any).id;
    const sourceUserId = Number(req.body?.sourceUserId);
    const active = req.body?.active !== false;
    if (!Number.isFinite(sourceUserId)) return res.status(400).json({ error: 'Bad trader reference.' });
    if (sourceUserId === userId) return res.status(400).json({ error: 'You cannot mimic yourself.' });
    const { setPerpMimic } = await import('../services/perp-mimic');
    await setPerpMimic(userId, sourceUserId, active);
    res.json({ ok: true, mimicking: active });
  } catch (err: any) {
    console.error('[trader-feed mimic-perp]', err);
    res.status(500).json({ error: 'Mimic change failed' });
  }
});

router.post('/share', async (req: Request, res: Response) => {
  try {
    if (process.env.TRADER_FEED === 'off') return res.status(403).json({ error: 'Trader Feed is turned off right now.' });
    if (!req.isAuthenticated()) return res.status(401).json({ error: 'Not authenticated' });
    const userId = (req.user as any).id;
    const itemKey = String(req.body?.itemKey || '');
    if (!ITEM_KEY_RE.test(itemKey)) return res.status(400).json({ error: 'Bad trade reference.' });
    await ensureFeedTables();
    await pool.query(
      `INSERT INTO trade_feed_shares (user_id, item_key) VALUES ($1, $2)`, [userId, itemKey]);
    const count: any = await pool.query(
      `SELECT COUNT(*)::int AS c FROM trade_feed_shares WHERE item_key = $1`, [itemKey]);
    res.json({ shareCount: Number(rowsOf(count)[0]?.c || 0) });
  } catch (err: any) {
    console.error('[trader-feed share]', err);
    res.status(500).json({ error: 'Share failed' });
  }
});

export default router;
