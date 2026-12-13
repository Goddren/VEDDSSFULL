// Idempotent boot-time migration for Today's Carousel (Dec 12, 2026).
// Same CREATE TABLE IF NOT EXISTS pattern used by every other
// ensure-*.ts file. One row per deck date; the ordered slides, the
// daily sentiment read, and the shadow/paper signals ride as jsonb so
// the deck renders natively from structured data. The Dec 12 seed
// deck (Lesson 2 Wisdom / risk rule, new-rules 9 slides) is UPSERTED
// on boot: inserted if absent, and refreshed in place when the stored
// row differs from the seed — so members never keep seeing a stale
// pre-rules deck after a deploy (Chris, Dec 12, 2026). Only the seed
// date is touched; every other published deck is left alone.

import { pool } from '../db';
import { SEED_CAROUSEL_DEC12 } from './daily-carousel-core';

const DDL = `
CREATE TABLE IF NOT EXISTS "daily_carousels" (
  "id" serial PRIMARY KEY NOT NULL,
  "carousel_date" date NOT NULL UNIQUE,
  "lesson_number" integer NOT NULL,
  "word" text NOT NULL,
  "principle" text NOT NULL,
  "scripture" text NOT NULL,
  "hook" text NOT NULL,
  "sentiment" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "signals" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "slides" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "status" text NOT NULL DEFAULT 'published',
  "published_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "daily_carousels_status_date_idx"
  ON "daily_carousels" ("status", "carousel_date" DESC);
`;

let ensured = false;

export async function ensureDailyCarouselsTable(): Promise<void> {
  if (ensured) return;
  try {
    await pool.query(DDL);
    const seed = SEED_CAROUSEL_DEC12;
    await pool.query(
      `INSERT INTO daily_carousels
         (carousel_date, lesson_number, word, principle, scripture, hook,
          sentiment, signals, slides, status, published_at)
       VALUES ($1::date, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb, $10, now())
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
         published_at = COALESCE(daily_carousels.published_at, now()),
         updated_at = now()
       WHERE daily_carousels.lesson_number IS DISTINCT FROM EXCLUDED.lesson_number
          OR daily_carousels.word IS DISTINCT FROM EXCLUDED.word
          OR daily_carousels.principle IS DISTINCT FROM EXCLUDED.principle
          OR daily_carousels.scripture IS DISTINCT FROM EXCLUDED.scripture
          OR daily_carousels.hook IS DISTINCT FROM EXCLUDED.hook
          OR daily_carousels.sentiment IS DISTINCT FROM EXCLUDED.sentiment
          OR daily_carousels.signals IS DISTINCT FROM EXCLUDED.signals
          OR daily_carousels.slides IS DISTINCT FROM EXCLUDED.slides
          OR daily_carousels.status IS DISTINCT FROM EXCLUDED.status`, 
      [
        seed.date, seed.lessonNumber, seed.word, seed.principle, seed.scripture,
        seed.hook, JSON.stringify(seed.sentiment), JSON.stringify(seed.signals),
        JSON.stringify(seed.slides), seed.status,
      ],
    );
    ensured = true;
    console.log('[startup] Daily carousels table ensured (daily_carousels) — Today\'s Carousel seed deck in place.');
  } catch (err: any) {
    console.error('[startup] ensureDailyCarouselsTable failed (non-fatal):', err?.message ?? err);
  }
}
