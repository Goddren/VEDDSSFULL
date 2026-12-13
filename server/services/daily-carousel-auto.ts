// ── In-app daily carousel auto-generation — service (Dec 13, 2026) ──
// Chris: "This should be full updated in the app not a scheduled task."
// vedd-web generates + publishes today's deck ITSELF: a check on boot
// and then hourly (America/Chicago deck date). If no deck exists for
// today, the next lesson in rotation is built from live data (sentiment
// brief tape + Fear & Greed, Win-Mind grades today, paper/shadow open
// counts) and published. Idempotent: advisory lock + INSERT ... ON
// CONFLICT DO NOTHING, so restarts, double instances, and hourly
// re-checks can never duplicate or overwrite a deck — an owner manual
// publish for the date always wins. Kill switch DAILY_CAROUSEL_AUTO=off.
// Archive and the +20 completion pay are untouched.

import { pool } from '../db';
import { carouselToday, chicagoDayStart, validateCarouselInput } from './daily-carousel-core';
import { buildAutoDeck, nextCarouselLesson, type CarouselLiveData } from './daily-carousel-auto-core';
import { ensureDailyCarouselsTable } from './ensure-daily-carousels-table';
import { getSentimentBrief } from './sentiment-brief';

export function dailyCarouselAutoOn(): boolean {
  return process.env.DAILY_CAROUSEL_AUTO !== 'off' && process.env.TODAYS_CAROUSEL !== 'off';
}

async function gatherLiveData(): Promise<CarouselLiveData> {
  const brief = await getSentimentBrief().catch(() => null);
  const dayStart = chicagoDayStart();
  const one = async (sql: string, params: any[] = []) => {
    try { return (await pool.query(sql, params)).rows; } catch { return null; }
  };
  const [gradeRows, kalshiOpen, cryptoOpen, fxOpen] = await Promise.all([
    one(`SELECT lane, count(*)::int AS n FROM win_mind_grades WHERE created_at >= $1 GROUP BY lane`, [dayStart]),
    one(`SELECT count(*)::int AS n FROM kalshi_perp_shadow_trades WHERE status='open'`),
    one(`SELECT count(*)::int AS n FROM crypto_paper_trades WHERE status='open'`),
    one(`SELECT count(*)::int AS n FROM fx_paper_trades WHERE status='open'`),
  ]);
  const grades = gradeRows
    ? {
        kalshi: gradeRows.find((r: any) => r.lane === 'kalshi_perp')?.n ?? 0,
        sol: gradeRows.find((r: any) => r.lane === 'sol')?.n ?? 0,
        fx: gradeRows.find((r: any) => r.lane === 'fx')?.n ?? 0,
        crypto: gradeRows.find((r: any) => r.lane === 'crypto')?.n ?? 0,
        total: gradeRows.reduce((a: number, r: any) => a + (Number(r.n) || 0), 0),
      }
    : null;
  const openCounts = kalshiOpen && cryptoOpen && fxOpen
    ? {
        kalshiShadow: Number(kalshiOpen[0]?.n) || 0,
        cryptoPaper: Number(cryptoOpen[0]?.n) || 0,
        fxPaper: Number(fxOpen[0]?.n) || 0,
      }
    : null;
  return {
    fearGreed: brief?.fearGreed ? { value: brief.fearGreed.value, label: brief.fearGreed.label } : null,
    tape: {
      BTC: brief?.tape?.BTC ?? null,
      ETH: brief?.tape?.ETH ?? null,
      SOL: brief?.tape?.SOL ?? null,
    },
    headlineMood: brief?.headlineMood ?? null,
    highImpactEvents: brief?.highImpactEvents
      ? brief.highImpactEvents.map((e) => `${e.currency} ${e.event}`)
      : null,
    crashFlag: brief?.crashFlag ?? false,
    gradesToday: grades,
    openCounts,
    gatheredAt: new Date().toISOString(),
  };
}

export type AutoCarouselResult =
  | { action: 'off' }
  | { action: 'exists'; date: string }
  | { action: 'published'; date: string; lessonNumber: number; word: string }
  | { action: 'error'; date: string; error: string };

/** Generate + publish today's deck if none exists. Safe to call any
 *  time: advisory lock serializes instances, ON CONFLICT DO NOTHING
 *  makes the insert itself the idempotency guard, and an existing row
 *  (owner-published or auto) is never overwritten. */
export async function ensureTodaysCarousel(now = new Date()): Promise<AutoCarouselResult> {
  const date = carouselToday(now);
  if (!dailyCarouselAutoOn()) return { action: 'off' };
  let client: any = null;
  try {
    await ensureDailyCarouselsTable();
    client = await pool.connect();
    await client.query(`SELECT pg_advisory_lock(hashtext($1))`, ['daily-carousel-auto']);
    const existing = await client.query(
      `SELECT id FROM daily_carousels WHERE carousel_date = $1::date LIMIT 1`, [date],
    );
    if (existing.rows.length) return { action: 'exists', date };

    const prev = await client.query(
      `SELECT lesson_number FROM daily_carousels
        WHERE carousel_date < $1::date AND status = 'published'
        ORDER BY carousel_date DESC LIMIT 1`, [date],
    );
    const lesson = nextCarouselLesson(prev.rows[0]?.lesson_number ?? null);
    const live = await gatherLiveData();
    const deck = buildAutoDeck(date, lesson, live);
    const valid = validateCarouselInput(deck);
    if (!valid.ok) return { action: 'error', date, error: `generated deck invalid: ${valid.error}` };

    const inserted = await client.query(
      `INSERT INTO daily_carousels
         (carousel_date, lesson_number, word, principle, scripture, hook,
          sentiment, signals, slides, status, published_at)
       VALUES ($1::date, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb, 'published', now())
       ON CONFLICT (carousel_date) DO NOTHING
       RETURNING id`,
      [deck.date, deck.lessonNumber, deck.word, deck.principle, deck.scripture, deck.hook,
       JSON.stringify(deck.sentiment), JSON.stringify(deck.signals), JSON.stringify(deck.slides)],
    );
    if (!inserted.rows.length) return { action: 'exists', date };
    console.log(`[daily-carousel] auto-published ${date} — Lesson ${deck.lessonNumber} ${deck.principle} / ${deck.word}`);
    return { action: 'published', date, lessonNumber: deck.lessonNumber, word: deck.word };
  } catch (err: any) {
    console.error('[daily-carousel] auto-generation failed (non-fatal):', err?.message ?? err);
    return { action: 'error', date, error: String(err?.message ?? err) };
  } finally {
    if (client) {
      await client.query(`SELECT pg_advisory_unlock(hashtext($1))`, ['daily-carousel-auto']).catch(() => {});
      client.release();
    }
  }
}

let timer: ReturnType<typeof setInterval> | null = null;

/** Boot hook: check now, then hourly. The hourly cadence is what
 *  flips the deck at Chicago midnight without any external task —
 *  the first check after midnight publishes the new day's lesson. */
export function startDailyCarouselAuto(): void {
  if (!dailyCarouselAutoOn() || timer) return;
  const run = () => { ensureTodaysCarousel().catch(() => {}); };
  run();
  timer = setInterval(run, 60 * 60 * 1000);
  if (typeof (timer as any)?.unref === 'function') (timer as any).unref();
  console.log('[daily-carousel] in-app auto-generation on (boot + hourly, DAILY_CAROUSEL_AUTO=off to disable)');
}
