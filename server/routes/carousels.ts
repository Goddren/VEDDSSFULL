import { Router, Request, Response, NextFunction } from 'express';
import { pool } from '../db';
import { ensureDailyCarouselsTable } from '../services/ensure-daily-carousels-table';
import {
  CAROUSEL_DISCLAIMER, CAROUSEL_REWARD_ACTION, carouselToday,
  chicagoDayStart, validateCarouselInput,
} from '../services/daily-carousel-core';
import { veddTokenService } from '../services/vedd-token-service';
import { TOKEN_REWARDS } from '@shared/token-rewards';

/* ─── Today's Carousel (Dec 12, 2026) ────────────────────────────────────
   The daily deck on Vault Home: the Word + Supreme Mathematics lesson
   + Scripture, concept diagrams teaching the exact subject, real
   current events, the daily sentiment + shadow/paper signals, and one
   example chart with support/resistance + a risk line (labeled
   not-a-signal). Decks are structured data (daily_carousels, one row
   per date) rendered natively by the client — no PNG dependency.
   Reads are member-authenticated; publishing is owner-only (the
   users.is_admin gate, same as the vedd-token router). Kill switch:
   TODAYS_CAROUSEL=off 404s the whole surface and the Vault Home card
   hides itself. Completing today's deck pays 20 VEDD once per
   Chicago day (Chris, Dec 12, 2026) through the same reward service
   as every other earn action — caps and ledger included. No engine
   or brain path is touched. */

const router = Router();

const disabled = () => process.env.TODAYS_CAROUSEL === 'off';

async function requireOwner(req: Request, res: Response, next: NextFunction) {
  if (!req.isAuthenticated()) return res.status(401).json({ error: 'Not authenticated' });
  try {
    const userId = (req.user as any).id;
    const r = await pool.query(`SELECT is_admin FROM users WHERE id = $1 LIMIT 1`, [userId]);
    if (!r.rows[0]?.is_admin) return res.status(403).json({ error: 'Owner access required' });
    next();
  } catch (err: any) {
    console.error('[carousels owner gate]', err);
    res.status(500).json({ error: 'Failed to verify owner access' });
  }
}

function deckOf(row: any) {
  const date = row.carousel_date instanceof Date
    ? row.carousel_date.toISOString().slice(0, 10)
    : String(row.carousel_date).slice(0, 10);
  return {
    id: Number(row.id),
    date,
    lessonNumber: Number(row.lesson_number),
    word: row.word,
    principle: row.principle,
    scripture: row.scripture,
    hook: row.hook,
    sentiment: row.sentiment ?? {},
    signals: row.signals ?? {},
    slides: Array.isArray(row.slides) ? row.slides : [],
    status: row.status,
    publishedAt: row.published_at ? new Date(row.published_at).toISOString() : null,
    disclaimer: CAROUSEL_DISCLAIMER,
  };
}

const DECK_COLS = `id, carousel_date, lesson_number, word, principle, scripture,
  hook, sentiment, signals, slides, status, published_at`;

/* Today's deck: the newest published deck dated today or earlier
   (America/Chicago deck dates) — a missed morning still shows the
   latest lesson instead of a blank card, labeled with its real date. */
router.get('/today', async (req: Request, res: Response) => {
  try {
    if (disabled()) return res.status(404).json({ enabled: false, error: 'Today\'s Carousel is turned off right now.' });
    if (!req.isAuthenticated()) return res.status(401).json({ error: 'Not authenticated' });
    await ensureDailyCarouselsTable();
    const today = carouselToday();
    const r = await pool.query(
      `SELECT ${DECK_COLS} FROM daily_carousels
        WHERE status = 'published' AND carousel_date <= $1::date
        ORDER BY carousel_date DESC LIMIT 1`,
      [today],
    );
    if (!r.rows[0]) return res.status(404).json({ enabled: true, error: 'No carousel published yet.' });
    const deck = deckOf(r.rows[0]);
    const userId = (req.user as any).id;
    const earned = await pool.query(
      `SELECT COALESCE(SUM(total_reward),0) AS total FROM ambassador_action_rewards
        WHERE user_id = $1 AND action_type = $2 AND created_at >= $3`,
      [userId, CAROUSEL_REWARD_ACTION, chicagoDayStart().toISOString()],
    ).catch(() => ({ rows: [{ total: 0 }] }));
    const earnedToday = Number(earned.rows[0]?.total || 0);
    res.json({
      enabled: true, today, isToday: deck.date === today, deck,
      reward: { action: CAROUSEL_REWARD_ACTION, amount: TOKEN_REWARDS.daily_carousel, earnedToday, completed: earnedToday > 0 },
    });
  } catch (err: any) {
    console.error('[carousels today]', err);
    res.status(500).json({ error: 'Failed to load today\'s carousel' });
  }
});

/* Complete today's deck → +20 VEDD, once per user per Chicago day.
   Idempotent: the Chicago-day ledger check runs under a per-user
   advisory lock so a double-tap / replay can't double-pay, and the
   reward service re-enforces max_daily_rewards=1 plus the global
   500/day + 2,000/week caps. Archive decks don't pay — only the
   current deck (newest published on/before today). Kill switch
   TODAYS_CAROUSEL=off stops pay with the rest of the surface. */
router.post('/today/complete', async (req: Request, res: Response) => {
  const client = await pool.connect().catch(() => null);
  try {
    if (disabled()) return res.status(404).json({ enabled: false, error: 'Today\'s Carousel is turned off right now.' });
    if (!req.isAuthenticated()) return res.status(401).json({ error: 'Not authenticated' });
    const userId = (req.user as any).id;
    await ensureDailyCarouselsTable();
    const today = carouselToday();
    const r = await pool.query(
      `SELECT id, carousel_date FROM daily_carousels
        WHERE status = 'published' AND carousel_date <= $1::date
        ORDER BY carousel_date DESC LIMIT 1`,
      [today],
    );
    if (!r.rows[0]) return res.status(404).json({ enabled: true, error: 'No carousel published yet.' });
    const deckId = Number(r.rows[0].id);

    // Serialize completions per user so check-then-pay is atomic.
    if (client) await client.query(`SELECT pg_advisory_lock(hashtext($1))`, [`carousel-complete-${userId}`]);
    try {
      const already = await pool.query(
        `SELECT COALESCE(SUM(total_reward),0) AS total FROM ambassador_action_rewards
          WHERE user_id = $1 AND action_type = $2 AND created_at >= $3`,
        [userId, CAROUSEL_REWARD_ACTION, chicagoDayStart().toISOString()],
      );
      const earnedToday = Number(already.rows[0]?.total || 0);
      if (earnedToday > 0) {
        return res.json({ rewarded: false, alreadyEarned: true, amount: 0, earnedToday, message: 'Already earned today — come back tomorrow for the next deck.' });
      }
      const result = await veddTokenService.enqueueReward(userId, CAROUSEL_REWARD_ACTION, deckId);
      if (!result) {
        return res.json({ rewarded: false, alreadyEarned: false, amount: 0, earnedToday: 0, message: 'Token cap reached for now — deck still counts, tokens resume when the cap resets.' });
      }
      return res.json({ rewarded: true, alreadyEarned: false, amount: TOKEN_REWARDS.daily_carousel, earnedToday: TOKEN_REWARDS.daily_carousel, rewardId: result.rewardId });
    } finally {
      if (client) await client.query(`SELECT pg_advisory_unlock(hashtext($1))`, [`carousel-complete-${userId}`]).catch(() => {});
    }
  } catch (err: any) {
    console.error('[carousels complete]', err);
    res.status(500).json({ error: 'Failed to record carousel completion' });
  } finally {
    client?.release();
  }
});

/* Public deck by date (no auth) — the social-share landing
   /carousel/:date reads this. Published decks only; kill switch
   still 404s. Token pay stays behind auth on /today/complete. */
router.get('/public/:date', async (req: Request, res: Response) => {
  try {
    if (disabled()) return res.status(404).json({ enabled: false, error: 'Today\'s Carousel is turned off right now.' });
    const date = String(req.params.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: 'date must be YYYY-MM-DD.' });
    await ensureDailyCarouselsTable();
    const r = await pool.query(
      `SELECT ${DECK_COLS} FROM daily_carousels
        WHERE status = 'published' AND carousel_date = $1::date LIMIT 1`,
      [date],
    );
    if (!r.rows[0]) return res.status(404).json({ enabled: true, error: 'No carousel published for that date.' });
    res.set('Cache-Control', 'public, max-age=300');
    res.json({ enabled: true, deck: deckOf(r.rows[0]) });
  } catch (err: any) {
    console.error('[carousels public]', err);
    res.status(500).json({ error: 'Failed to load the carousel' });
  }
});

/* The archive: every published deck, newest first, full slide data so
   the viewer can open any past lesson without a second round trip. */
router.get('/', async (req: Request, res: Response) => {
  try {
    if (disabled()) return res.status(404).json({ enabled: false, error: 'Today\'s Carousel is turned off right now.' });
    if (!req.isAuthenticated()) return res.status(401).json({ error: 'Not authenticated' });
    await ensureDailyCarouselsTable();
    const r = await pool.query(
      `SELECT ${DECK_COLS} FROM daily_carousels
        WHERE status = 'published'
        ORDER BY carousel_date DESC LIMIT 60`,
    );
    res.json({ enabled: true, decks: r.rows.map(deckOf) });
  } catch (err: any) {
    console.error('[carousels archive]', err);
    res.status(500).json({ error: 'Failed to load the carousel archive' });
  }
});

/* Publish (owner only): upsert by deck date, so correcting today's
   deck is the same call as publishing it. Shape is validated against
   the locked deck contract before anything is stored. */
router.post('/', requireOwner, async (req: Request, res: Response) => {
  try {
    if (disabled()) return res.status(404).json({ enabled: false, error: 'Today\'s Carousel is turned off right now.' });
    const parsed = validateCarouselInput(req.body || {});
    if (!parsed.ok) return res.status(400).json({ error: parsed.error });
    await ensureDailyCarouselsTable();
    const d = parsed.value;
    const r = await pool.query(
      `INSERT INTO daily_carousels
         (carousel_date, lesson_number, word, principle, scripture, hook,
          sentiment, signals, slides, status, published_at, updated_at)
       VALUES ($1::date, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb, $10,
               CASE WHEN $10 = 'published' THEN now() ELSE NULL END, now())
       ON CONFLICT (carousel_date) DO UPDATE SET
         lesson_number = EXCLUDED.lesson_number,
         word = EXCLUDED.word,
         principle = EXCLUDED.principle,
         scripture = EXCLUDED.scripture,
         hook = EXCLUDED.hook,
         sentiment = EXCLUDED.sentiment,
         signals = EXCLUDED.signals,
         slides = EXCLUDED.slides,
         status = EXCLUDED.status,
         published_at = CASE WHEN EXCLUDED.status = 'published' THEN now()
                             ELSE daily_carousels.published_at END,
         updated_at = now()
       RETURNING ${DECK_COLS}`,
      [
        d.date, d.lessonNumber, d.word, d.principle, d.scripture, d.hook,
        JSON.stringify(d.sentiment), JSON.stringify(d.signals),
        JSON.stringify(d.slides), d.status,
      ],
    );
    res.status(201).json({ enabled: true, deck: deckOf(r.rows[0]) });
  } catch (err: any) {
    console.error('[carousels publish]', err);
    res.status(500).json({ error: 'Failed to publish the carousel' });
  }
});

export default router;
