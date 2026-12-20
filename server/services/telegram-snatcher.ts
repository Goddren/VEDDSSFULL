// ── Telegram Signal Snatcher (Dec 11, 2026, Chris's direction) ─────────────
// Watches Telegram signal chats (default: t.me/goldtradermo — gold signals)
// with Chris's own Telegram account session, parses each signal, and opens a
// matching FX paper-book trade (source='telegram') so outside signals get
// graded on the same record as VEDD's own engine and the brain learns from
// closes. TELEGRAM-ONLY GRADING LANE (Dec 19, 2026): grading does NOT depend
// on the FX paper toggle — Chris keeps paper OFF while the prop trades, and
// that must not burn telegram signals ungraded (status='paper_off' trap).
// The lane is grading-only: it never touches the paper account balance,
// never flips paper on, and has no live-order path. Kill switch
// TELEGRAM_GRADING_LANE=off restores the old paper-toggle gate.
//
// PAPER ONLY. This module has no live-order path of any kind.
// Kill switch: TELEGRAM_SNATCHER=off.
// Config (env): TELEGRAM_API_ID, TELEGRAM_API_HASH, TELEGRAM_SESSION
//   (same credentials telegram-sentiment.ts already uses),
//   TELEGRAM_CHATS (comma-separated usernames, default "goldtradermo"),
//   TELEGRAM_PAPER_USER_ID (default 1), TELEGRAM_PAPER_LOT (default 0.01).
// Without credentials it logs once and stays off — never blocks boot.

import { TelegramClient } from 'telegram';
import { StringSession } from 'telegram/sessions/index.js';
import { db } from '../db';
import { sql } from 'drizzle-orm';

export interface ParsedSignal {
  pair: string;
  direction: 'BUY' | 'SELL';
  entry: number;
  stopLoss: number | null;
  takeProfit: number | null; // first target
  targets: number[];
}

const PRICE = String.raw`(\d{3,5}(?:\.\d{1,2})?)`;

/**
 * Parse a gold signal message. Handles the common formats:
 *   "XAUUSD BUY 2650 SL 2640 TP 2660"
 *   "BUY GOLD @ 2650-2652  SL: 2645  TP1: 2655 TP2: 2665"
 *   "Sell XAU/USD entry 2650, stop loss 2660, take profit 2630"
 * Returns null when direction or a sane entry price can't be found.
 */
export function parseGoldSignal(raw: string): ParsedSignal | null {
  if (!raw) return null;
  const text = raw.replace(/,/g, ' ').replace(/\s+/g, ' ');
  const upper = text.toUpperCase();

  // Must look like a gold signal (or come from a gold-only chat — caller
  // passes gold chats only; still require a direction + prices below).
  const dirMatch = upper.match(/\b(BUY|SELL|LONG|SHORT)\b/);
  if (!dirMatch) return null;
  const direction: 'BUY' | 'SELL' =
    dirMatch[1] === 'BUY' || dirMatch[1] === 'LONG' ? 'BUY' : 'SELL';

  const num = (re: RegExp): number | null => {
    const m = upper.match(re);
    return m ? parseFloat(m[1]) : null;
  };

  const stopLoss =
    num(new RegExp(String.raw`\b(?:SL|STOP\s*LOSS|STOPLOSS)\b[:\s@]*${PRICE}`)) ??
    num(new RegExp(String.raw`\bSTOP\b[:\s@]*${PRICE}`));

  const targets: number[] = [];
  for (const m of upper.matchAll(new RegExp(String.raw`\bTP\s*\d?\b[:\s@]*${PRICE}`, 'g'))) {
    targets.push(parseFloat(m[1]));
  }
  if (targets.length === 0) {
    const tp = num(new RegExp(String.raw`\b(?:TAKE\s*PROFIT|TARGET)\b[:\s@]*${PRICE}`));
    if (tp) targets.push(tp);
  }

  // Entry: explicit "@ price", "entry price", price right after direction,
  // or a range "2650-2652" (take the first). Never reuse SL/TP values.
  let entry =
    num(new RegExp(String.raw`@\s*${PRICE}`)) ??
    num(new RegExp(String.raw`\bENTRY\b[:\s@]*${PRICE}`)) ??
    num(new RegExp(String.raw`\b(?:BUY|SELL|LONG|SHORT)\b[^0-9]{0,20}${PRICE}`));
  if (entry !== null && (entry === stopLoss || targets.includes(entry))) entry = null;
  if (entry === null) {
    // Last resort: first sane gold price in the message that isn't SL/TP.
    for (const m of upper.matchAll(new RegExp(PRICE, 'g'))) {
      const v = parseFloat(m[1]);
      if (v > 1000 && v < 8000 && v !== stopLoss && !targets.includes(v)) { entry = v; break; }
    }
  }
  if (entry === null || entry < 1000 || entry > 8000) return null;

  const sane = (v: number | null) => (v !== null && Math.abs(v - entry!) <= 300 ? v : null);
  return {
    pair: 'XAUUSD',
    direction,
    entry,
    stopLoss: sane(stopLoss),
    takeProfit: sane(targets[0] ?? null),
    targets: targets.filter((t) => Math.abs(t - entry!) <= 300),
  };
}

/** Direction sanity: BUY needs SL below / TP above entry (when present). */
export function signalIsCoherent(s: ParsedSignal): boolean {
  if (s.direction === 'BUY') {
    if (s.stopLoss !== null && s.stopLoss >= s.entry) return false;
    if (s.takeProfit !== null && s.takeProfit <= s.entry) return false;
  } else {
    if (s.stopLoss !== null && s.stopLoss <= s.entry) return false;
    if (s.takeProfit !== null && s.takeProfit >= s.entry) return false;
  }
  return true;
}


export const TELEGRAM_MAX_SIGNAL_AGE_MS = 15 * 60 * 1000;

export type TelegramSignalVerdict =
  | { ok: true; status: 'ok' }
  | { ok: false; status: 'incoherent' | 'no_stop_loss' | 'stale_signal' };

/**
 * Grading-lane admission for a parsed signal. A signal only grades when it
 * is coherent, carries a real stop loss (R math is meaningless without one),
 * and is fresh — a signal read late (restart backlog, poll gap) must not
 * open a grading trade at a price the market already left.
 */
export function evaluateTelegramSignal(
  s: ParsedSignal,
  messageDateMs: number | null,
  nowMs: number = Date.now(),
  maxAgeMs: number = TELEGRAM_MAX_SIGNAL_AGE_MS,
): TelegramSignalVerdict {
  if (!signalIsCoherent(s)) return { ok: false, status: 'incoherent' };
  if (s.stopLoss === null || Math.abs(s.entry - s.stopLoss) < 0.5) {
    return { ok: false, status: 'no_stop_loss' };
  }
  if (messageDateMs !== null && nowMs - messageDateMs > maxAgeMs) {
    return { ok: false, status: 'stale_signal' };
  }
  return { ok: true, status: 'ok' };
}

export function telegramGradingLaneOn(): boolean {
  return process.env.TELEGRAM_GRADING_LANE !== 'off';
}

let started = false;
let client: TelegramClient | null = null;

async function ensureTable(): Promise<void> {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS telegram_signals (
      id serial PRIMARY KEY,
      chat text NOT NULL,
      message_id bigint NOT NULL,
      raw_text text NOT NULL,
      pair text,
      direction text,
      entry_price real,
      stop_loss real,
      take_profit real,
      paper_trade_id integer,
      status text NOT NULL DEFAULT 'seen',
      created_at timestamp NOT NULL DEFAULT now(),
      UNIQUE (chat, message_id)
    )`);
}

async function handleMessage(chat: string, messageId: number, text: string, messageDateMs: number | null = null): Promise<void> {
  const parsed = parseGoldSignal(text);
  // Record every message we process once (dedupe across restarts).
  const rows: any = await db.execute(sql`
    INSERT INTO telegram_signals (chat, message_id, raw_text, pair, direction, entry_price, stop_loss, take_profit, status)
    VALUES (${chat}, ${messageId}, ${text.slice(0, 2000)},
      ${parsed?.pair ?? null}, ${parsed?.direction ?? null},
      ${parsed?.entry ?? null}, ${parsed?.stopLoss ?? null}, ${parsed?.takeProfit ?? null},
      ${parsed ? 'parsed' : 'unparsed'})
    ON CONFLICT (chat, message_id) DO NOTHING
    RETURNING id`);
  const row = (Array.isArray(rows) ? rows[0] : rows?.rows?.[0]);
  if (!row) return; // already processed
  if (!parsed) return;

  const verdict = evaluateTelegramSignal(parsed, messageDateMs);
  if (!verdict.ok) {
    await db.execute(sql`UPDATE telegram_signals SET status=${verdict.status} WHERE id=${row.id}`);
    console.log(`[tg-snatcher] ${verdict.status} signal skipped (${chat} #${messageId})`);
    return;
  }

  const userId = parseInt(process.env.TELEGRAM_PAPER_USER_ID || '1', 10);
  const lot = parseFloat(process.env.TELEGRAM_PAPER_LOT || '0.01');

  // Grading lane: telegram signals grade regardless of the FX paper toggle
  // (paper stays OFF while prop trades — Chris's call, never flipped here).
  // Only with the lane killed does the old paper-toggle gate apply.
  if (!telegramGradingLaneOn()) {
    const acctRows: any = await db.execute(
      sql`SELECT is_enabled FROM fx_paper_accounts WHERE user_id=${userId} LIMIT 1`);
    const acct = (Array.isArray(acctRows) ? acctRows[0] : acctRows?.rows?.[0]);
    if (!acct?.is_enabled) {
      await db.execute(sql`UPDATE telegram_signals SET status='paper_off' WHERE id=${row.id}`);
      console.log('[tg-snatcher] grading lane off + FX paper off — no trade');
      return;
    }
  }

  // Concentration cap inside the telegram lane only — engine paper trades
  // (or their absence) must not starve or flood signal grading.
  const openRows: any = await db.execute(sql`
    SELECT COUNT(*)::int AS c,
      COUNT(*) FILTER (WHERE direction=${parsed.direction}
        AND abs(entry_price - ${parsed.entry}) <= 2)::int AS dup
    FROM fx_paper_trades
    WHERE user_id=${userId} AND pair=${parsed.pair} AND status='open'
      AND source='telegram'`);
  const openRow = (Array.isArray(openRows) ? openRows[0] : openRows?.rows?.[0]);
  const openCount = Number(openRow?.c ?? 0);
  if (Number(openRow?.dup ?? 0) > 0) {
    await db.execute(sql`UPDATE telegram_signals SET status='duplicate_signal' WHERE id=${row.id}`);
    console.log(`[tg-snatcher] duplicate ${parsed.direction} ${parsed.pair} @ ${parsed.entry} already grading — skipped`);
    return;
  }
  if (openCount >= 3) {
    await db.execute(sql`UPDATE telegram_signals SET status='concentration_cap' WHERE id=${row.id}`);
    console.log(`[tg-snatcher] ${parsed.pair} concentration cap (${openCount} open) — skipped`);
    return;
  }

  const tradeRows: any = await db.execute(sql`
    INSERT INTO fx_paper_trades (user_id, pair, direction, entry_price, stop_loss, take_profit, lot_size, confidence, source, status, opened_at)
    VALUES (${userId}, ${parsed.pair}, ${parsed.direction}, ${parsed.entry},
      ${parsed.stopLoss}, ${parsed.takeProfit}, ${lot}, ${null}, 'telegram', 'open', now())
    RETURNING id`);
  const tradeId = (Array.isArray(tradeRows) ? tradeRows[0] : tradeRows?.rows?.[0])?.id;
  await db.execute(sql`
    UPDATE telegram_signals SET status='grading_opened', paper_trade_id=${tradeId ?? null} WHERE id=${row.id}`);
  console.log(
    `[tg-snatcher] GRADING ${parsed.direction} ${parsed.pair} @ ${parsed.entry}` +
    ` SL ${parsed.stopLoss ?? '—'} TP ${parsed.takeProfit ?? '—'} (from ${chat} #${messageId}, trade ${tradeId})`);
}

export async function startTelegramSnatcher(): Promise<void> {
  if (started) return;
  started = true;
  if (process.env.TELEGRAM_SNATCHER === 'off') {
    console.log('[tg-snatcher] disabled via TELEGRAM_SNATCHER=off');
    return;
  }
  const apiId = parseInt(process.env.TELEGRAM_API_ID || '0', 10);
  const apiHash = process.env.TELEGRAM_API_HASH || '';
  const session = process.env.TELEGRAM_SESSION || '';
  if (!apiId || !apiHash || !session) {
    console.log('[tg-snatcher] Telegram credentials/session not configured — snatcher off');
    return;
  }
  const chats = (process.env.TELEGRAM_CHATS || 'goldtradermo')
    .split(',').map((c) => c.trim().replace(/^@/, '')).filter(Boolean);

  try {
    await ensureTable();
    client = new TelegramClient(new StringSession(session), apiId, apiHash, {
      connectionRetries: 5,
    });
    await client.connect();
    console.log(`[tg-snatcher] connected — watching ${chats.join(', ')} (grading lane, paper toggle untouched)`);

    // Seed: mark current history as seen without trading it, so a restart
    // never paper-trades stale signals. Only messages after boot count.
    const lastSeen = new Map<string, number>();
    for (const chat of chats) {
      const msgs = await client.getMessages(chat, { limit: 1 });
      lastSeen.set(chat, msgs[0]?.id ?? 0);
    }

    const poll = async () => {
      for (const chat of chats) {
        try {
          const msgs = await client!.getMessages(chat, { limit: 20 });
          const fresh = msgs
            .filter((m) => m.id > (lastSeen.get(chat) ?? 0) && m.message?.trim())
            .sort((a, b) => a.id - b.id);
          for (const m of fresh) {
            await handleMessage(chat, m.id, m.message, m.date ? m.date * 1000 : null);
            lastSeen.set(chat, Math.max(lastSeen.get(chat) ?? 0, m.id));
          }
        } catch (err: any) {
          console.error(`[tg-snatcher] poll error (${chat}):`, err?.message ?? err);
        }
      }
    };
    setInterval(poll, 30_000);
  } catch (err: any) {
    console.error('[tg-snatcher] startup failed (non-fatal):', err?.message ?? err);
  }
}
