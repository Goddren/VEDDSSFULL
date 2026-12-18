// ── Daily AI Engineer Training Drop — server (Dec 13, 2026) ──
// Boot + hourly check (America/Chicago date, like daily carousel):
// builds today's drop once — real AI/tech headlines via the existing
// Finnhub news service (fallback filler filtered out, never invented)
// + rotating concept from shared/training-drop.ts — and stores it so
// every member sees the same drop and G-voice narration is canonical.
// Kill switch DAILY_TRAINING_DROP=off. No engine/brain path touched.

import { pool } from '../db';
import { carouselToday } from './daily-carousel-core';
import { newsService } from '../news-service';
import {
  CERT_TRACKER, conceptForDate, deepReadForDate, filterRealNews, trainingNarrationText,
  type TrainingNewsItem,
} from '@shared/training-drop';

export function trainingDropOn(): boolean {
  return process.env.DAILY_TRAINING_DROP !== 'off';
}

export async function ensureTrainingTables(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS daily_training_drops (
      id SERIAL PRIMARY KEY,
      drop_date DATE NOT NULL UNIQUE,
      concept_id TEXT NOT NULL,
      news JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMP NOT NULL DEFAULT now()
    )`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS daily_training_completions (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL,
      drop_date DATE NOT NULL,
      completed_at TIMESTAMP NOT NULL DEFAULT now(),
      UNIQUE (user_id, drop_date)
    )`);
}

async function gatherNews(): Promise<TrainingNewsItem[]> {
  try {
    const tech = await newsService.fetchMarketNews('technology').catch(() => []);
    let real = filterRealNews(tech as any[]);
    if (real.length < 3) {
      const general = await newsService.fetchMarketNews('general').catch(() => []);
      real = filterRealNews([...(tech as any[]), ...(general as any[])]);
    }
    return real;
  } catch {
    return [];
  }
}

export interface TrainingDrop {
  date: string;
  concept: ReturnType<typeof conceptForDate>;
  news: TrainingNewsItem[];
  deepRead: ReturnType<typeof deepReadForDate>;
  certs: typeof CERT_TRACKER;
}

/** Today's drop, created on first need (advisory lock + ON CONFLICT
 *  DO NOTHING = idempotent across restarts/instances). If the news
 *  pull came back empty, a later hourly pass refreshes the news leg
 *  only — concept and date never change mid-day. */
export async function ensureTodaysTrainingDrop(now = new Date()): Promise<TrainingDrop | null> {
  if (!trainingDropOn()) return null;
  const date = carouselToday(now);
  const concept = conceptForDate(date);
  await ensureTrainingTables();
  let client: any = null;
  try {
    client = await pool.connect();
    await client.query(`SELECT pg_advisory_lock(hashtext($1))`, ['daily-training-drop']);
    const existing = await client.query(
      `SELECT news FROM daily_training_drops WHERE drop_date = $1::date LIMIT 1`, [date],
    );
    let news: TrainingNewsItem[] = existing.rows[0]?.news ?? [];
    if (!existing.rows.length || !Array.isArray(news) || news.length === 0) {
      const fresh = await gatherNews();
      if (!existing.rows.length) {
        await client.query(
          `INSERT INTO daily_training_drops (drop_date, concept_id, news)
           VALUES ($1::date, $2, $3::jsonb) ON CONFLICT (drop_date) DO NOTHING`,
          [date, concept.id, JSON.stringify(fresh)],
        );
        const row = await client.query(
          `SELECT news FROM daily_training_drops WHERE drop_date = $1::date LIMIT 1`, [date],
        );
        news = row.rows[0]?.news ?? fresh;
      } else if (fresh.length) {
        await client.query(
          `UPDATE daily_training_drops SET news = $2::jsonb WHERE drop_date = $1::date`,
          [date, JSON.stringify(fresh)],
        );
        news = fresh;
      }
    }
    return { date, concept, news: Array.isArray(news) ? news : [], deepRead: deepReadForDate(date), certs: CERT_TRACKER };
  } finally {
    if (client) {
      await client.query(`SELECT pg_advisory_unlock(hashtext($1))`, ['daily-training-drop']).catch(() => {});
      client.release();
    }
  }
}

let timer: NodeJS.Timeout | null = null;
export function startDailyTrainingDrop(): void {
  if (!trainingDropOn() || timer) return;
  const run = () => {
    ensureTodaysTrainingDrop().then(async (drop) => {
      // Dec 17, 2026: pre-warm G narration so first Listen tap doesn't
      // wait on TTS. Only with real news (empty-news text would rehash).
      if (!drop || !drop.news.length) return;
      const { ensureGVoiceNarration } = await import('./devotional-narration');
      await ensureGVoiceNarration(`training-drop-${drop.date}`, trainingNarrationText(drop.date, drop.news));
    }).catch(() => {});
  };
  run();
  timer = setInterval(run, 60 * 60 * 1000);
  if (typeof (timer as any)?.unref === 'function') (timer as any).unref();
  console.log('[training-drop] in-app daily drop on (boot + hourly, DAILY_TRAINING_DROP=off to disable)');
}
