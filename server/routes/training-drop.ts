import { Router, Request, Response } from 'express';
import { pool } from '../db';
import { carouselToday, chicagoDayStart } from '../services/daily-carousel-core';
import {
  ensureTodaysTrainingDrop, ensureTrainingTables, trainingDropOn,
} from '../services/daily-training-drop';
import { veddTokenService } from '../services/vedd-token-service';
import { TOKEN_REWARDS } from '@shared/token-rewards';
import {
  TRAINING_REWARD_ACTION, trainingNarrationText, trainingStreak,
} from '@shared/training-drop';

/* ─── Daily AI Engineer Training Drop (Dec 13, 2026, Chris) ─────────
   15-min daily: real sourced AI news pulse, concept of the day with
   subject diagram, VEDD micro-build, trading refresh, weekly deep
   read, monthly cert tracker. G-voice Listen for the full drop
   (canonical server text, cached mp3, never robotic). Completion
   pays like the daily carousel (20 VEDD, once per Chicago day, same
   caps/ledger) and feeds the streak. Kill switch DAILY_TRAINING_DROP=off. */

const router = Router();
const disabled = () => !trainingDropOn();

async function userState(userId: number, today: string) {
  await ensureTrainingTables();
  const r = await pool.query(
    `SELECT drop_date FROM daily_training_completions
      WHERE user_id = $1 ORDER BY drop_date DESC LIMIT 120`, [userId],
  ).catch(() => ({ rows: [] as any[] }));
  const dates = r.rows.map((x: any) => x.drop_date instanceof Date
    ? x.drop_date.toISOString().slice(0, 10) : String(x.drop_date).slice(0, 10));
  return {
    completedToday: dates.includes(today),
    streak: trainingStreak(dates, today),
    totalCompleted: dates.length,
  };
}

router.get('/today', async (req: Request, res: Response) => {
  try {
    if (disabled()) return res.status(404).json({ enabled: false, error: 'Training drop is turned off right now.' });
    if (!req.isAuthenticated()) return res.status(401).json({ error: 'Not authenticated' });
    const drop = await ensureTodaysTrainingDrop();
    if (!drop) return res.status(404).json({ enabled: false, error: 'Training drop is turned off right now.' });
    const state = await userState((req.user as any).id, drop.date);
    res.json({
      enabled: true, ...drop, ...state,
      reward: { action: TRAINING_REWARD_ACTION, amount: TOKEN_REWARDS.daily_training_drop },
      minutes: 15,
    });
  } catch (err: any) {
    console.error('[training-drop today]', err);
    res.status(500).json({ error: 'Failed to load today\'s training drop' });
  }
});

/* Complete today's drop → streak + 20 VEDD once per Chicago day.
   Completion row is the idempotency guard (unique user+date); the
   reward service re-enforces max_daily_rewards=1 + global caps. */
router.post('/today/complete', async (req: Request, res: Response) => {
  try {
    if (disabled()) return res.status(404).json({ enabled: false, error: 'Training drop is turned off right now.' });
    if (!req.isAuthenticated()) return res.status(401).json({ error: 'Not authenticated' });
    const userId = (req.user as any).id;
    const today = carouselToday();
    await ensureTrainingTables();
    const inserted = await pool.query(
      `INSERT INTO daily_training_completions (user_id, drop_date)
       VALUES ($1, $2::date) ON CONFLICT (user_id, drop_date) DO NOTHING RETURNING id`,
      [userId, today],
    );
    const state = await userState(userId, today);
    if (!inserted.rows.length) {
      return res.json({ rewarded: false, alreadyCompleted: true, amount: 0, ...state, message: 'Already done today — streak protected. Next drop at Chicago midnight.' });
    }
    const earned = await pool.query(
      `SELECT COALESCE(SUM(total_reward),0) AS total FROM ambassador_action_rewards
        WHERE user_id = $1 AND action_type = $2 AND created_at >= $3`,
      [userId, TRAINING_REWARD_ACTION, chicagoDayStart().toISOString()],
    ).catch(() => ({ rows: [{ total: 0 }] }));
    if (Number(earned.rows[0]?.total || 0) > 0) {
      return res.json({ rewarded: false, alreadyCompleted: false, amount: 0, ...state, message: 'Drop counted — today\'s tokens already earned.' });
    }
    const result = await veddTokenService.enqueueReward(userId, TRAINING_REWARD_ACTION, Number(inserted.rows[0].id));
    if (!result) {
      return res.json({ rewarded: false, alreadyCompleted: false, amount: 0, ...state, message: 'Drop counted — token cap reached for now, tokens resume when the cap resets.' });
    }
    return res.json({ rewarded: true, alreadyCompleted: false, amount: TOKEN_REWARDS.daily_training_drop, rewardId: result.rewardId, ...state });
  } catch (err: any) {
    console.error('[training-drop complete]', err);
    res.status(500).json({ error: 'Failed to record training completion' });
  }
});

/* G-voice narration of the full drop — canonical text built from
   today's stored drop, cached mp3, auth required, never robotic. */
router.get('/today/narration', async (req: Request, res: Response) => {
  try {
    if (disabled()) return res.status(404).json({ enabled: false, error: 'Training drop is turned off right now.' });
    if (!req.isAuthenticated()) return res.status(401).json({ error: 'Not authenticated' });
    const drop = await ensureTodaysTrainingDrop();
    if (!drop) return res.status(404).json({ enabled: false, error: 'Training drop is turned off right now.' });
    const { ensureGVoiceNarration } = await import('../services/devotional-narration');
    const file = await ensureGVoiceNarration(
      `training-drop-${drop.date}`, trainingNarrationText(drop.date, drop.news),
    );
    res.set({ 'Content-Type': 'audio/mpeg', 'Cache-Control': 'private, max-age=86400' });
    const { createReadStream } = await import('fs');
    createReadStream(file).pipe(res);
  } catch (err: any) {
    console.warn('[training-drop-narration] failed:', err?.message);
    res.status(503).json({ error: "G's voice is warming up — try Listen again in a minute." });
  }
});

export default router;
