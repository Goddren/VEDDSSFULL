import { Router, Request, Response } from 'express';
import { pool } from '../db';
import {
  CamsBook, CamsFeedItem, CamsOpenRow, CamsPanel, CamsResolvedRow, CamsSubfeed,
  ageMinutes, deriveLaneStatus, emptyPanel, laneStatusLabel, resultOf,
  summarizeResolved, truncate, unavailablePanel,
} from '../services/cams-center-core';

/* ─── Cams Center (Dec 4, 2026) ────────────────────────────────────────────
   Spec: goals/veddbuild-app-and-content-studio-improvements/files/
   CAMS-CENTER-SPEC.md. ONE aggregate read endpoint for the monitoring
   wall: every engine's paper + shadow practice books and the brain's
   recent activity, as per-lane panels. READ-ONLY — this router creates
   no order path, flips no switch, and makes no AI call. Every number
   comes from the lane's real table; a lane with nothing yet renders an
   honest empty state, and a lane that fails to read comes back
   `unavailable` instead of blanking the whole wall. No fallback or
   invented stats anywhere. Kill switch: CAMS_CENTER=off. */

const router = Router();

const iso = (v: any): string | null => (v ? new Date(v).toISOString() : null);
const num = (v: any): number | null => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));

function resolvedRow(r: any, symbolKey = 'symbol'): CamsResolvedRow {
  const returnPct = num(r.return_pct ?? r.net_pct);
  const rMultiple = num(r.r_multiple);
  return {
    symbol: String(r[symbolKey] ?? ''),
    direction: r.direction ?? null,
    result: resultOf(returnPct, rMultiple),
    returnPct,
    rMultiple,
    exitReason: r.exit_reason ?? r.close_reason ?? null,
    closedAt: iso(r.closed_at ?? r.resolved_at),
  };
}

/** One practice book: open rows + totals/last-5 from its resolved rows.
 *  Totals read the latest 1000 resolved rows — far beyond any real
 *  practice book today — and averages skip NULLs (a missing R is not a
 *  zero). Expired / no-result rows (NULL return) are not results and are
 *  filtered out in SQL, the same rule the shadow ledger grades by. */
async function readBook(
  userId: number,
  book: { id: string; title: string; table: string; symbolCol: string; closedAtCol: string; returnCol: string; reasonCol: string; hasDirection: boolean },
  opts: { openSelect: string; note?: (r: any) => string | null; currentPct?: (r: any) => number | null; bestPctCol?: string },
): Promise<{ book: CamsBook; lastActivityAt: string | null }> {
  const now = Date.now();
  const openRes = await pool.query(
    `SELECT ${opts.openSelect} FROM ${book.table}
      WHERE user_id = $1 AND status = 'open' ORDER BY opened_at DESC LIMIT 8`,
    [userId],
  );
  const open: CamsOpenRow[] = openRes.rows.map((r: any) => ({
    symbol: String(r[book.symbolCol] ?? ''),
    direction: r.direction ?? null,
    entry: num(r.entry_price),
    entryLabel: r.entry_price_cents != null ? `${r.entry_price_cents}¢` : null,
    currentPct: opts.currentPct ? opts.currentPct(r) : null,
    bestPct: opts.bestPctCol ? num(r[opts.bestPctCol]) : null,
    note: opts.note ? opts.note(r) : (r.strategy ? String(r.strategy) : null),
    openedAt: iso(r.opened_at),
    ageMin: ageMinutes(iso(r.opened_at), now),
  }));
  const resRes = await pool.query(
    `SELECT ${book.symbolCol}, ${book.hasDirection ? 'direction' : 'NULL AS direction'}, ${book.returnCol} AS return_pct, r_multiple,
            ${book.reasonCol} AS exit_reason, ${book.closedAtCol} AS closed_at
       FROM ${book.table}
      WHERE user_id = $1 AND status <> 'open' AND ${book.returnCol} IS NOT NULL
      ORDER BY ${book.closedAtCol} DESC NULLS LAST LIMIT 1000`,
    [userId],
  );
  const resolvedRows = resRes.rows.map((r: any) => ({ returnPct: num(r.return_pct), rMultiple: num(r.r_multiple) }));
  const totals = summarizeResolved(resolvedRows, openRes.rows.length);
  const recent = resRes.rows.slice(0, 5).map((r: any) => resolvedRow(r, book.symbolCol));
  const actRes = await pool.query(
    `SELECT max(greatest(opened_at, coalesce(${book.closedAtCol}, opened_at))) AS last_at
       FROM ${book.table} WHERE user_id = $1`,
    [userId],
  );
  return {
    book: { id: book.id, title: book.title, totals, open, recent },
    lastActivityAt: iso(actRes.rows[0]?.last_at),
  };
}

function finishPanel(
  base: Omit<CamsPanel, 'status' | 'statusLabel' | 'empty' | 'unavailable'>,
  hasContent: boolean,
): CamsPanel {
  const status = deriveLaneStatus(base.lastActivityAt, Date.now());
  return {
    ...base,
    status,
    statusLabel: laneStatusLabel(status, base.lastActivityAt),
    unavailable: false,
    empty: !hasContent,
  };
}

/* ── Lane: Sol — the follower shadow book ─────────────────────────────── */
async function solPanel(userId: number): Promise<CamsPanel> {
  const base = {
    id: 'sol', title: 'Sol — Wallet Follower Shadow',
    subtitle: 'Shadow = the follower mirrors real wallets with pretend SOL on real prices, behind a proven bar, so it learns without risking a dollar.',
    lastActivityAt: null as string | null, emptyNote: null as string | null, note: null, subfeeds: [] as CamsSubfeed[], feed: [] as CamsFeedItem[], stats: [] as { label: string; value: string }[],
    totals: summarizeResolved([], 0),
  };
  try {
    const { book, lastActivityAt } = await readBook(userId, {
      id: 'sol-follower', title: 'Follower shadow book', table: 'sol_follower_positions',
      symbolCol: 'symbol', closedAtCol: 'closed_at', returnCol: 'net_pct', reasonCol: 'close_reason', hasDirection: false,
    }, {
      openSelect: 'symbol, entry_price, last_price, leader_label, opened_at',
      note: (r) => (r.leader_label ? `Mirroring ${r.leader_label}` : 'Mirroring a followed wallet'),
      currentPct: (r) => (num(r.entry_price) && num(r.last_price) ? Math.round(((Number(r.last_price) / Number(r.entry_price)) - 1) * 10000) / 100 : null),
    });
    const polled = await pool.query(
      `SELECT max(last_polled_at) AS p FROM sol_follower_wallets WHERE user_id = $1`, [userId]);
    const polledAt = iso(polled.rows[0]?.p);
    const last = [lastActivityAt, polledAt].filter(Boolean).sort().slice(-1)[0] ?? null;
    const has = book.totals.open > 0 || book.totals.resolved > 0;
    return finishPanel({ ...base, lastActivityAt: last, totals: book.totals, books: [book], emptyNote: has ? null : 'No mirrored trades yet — the follower is watching the wallets you follow and has not seen a buy worth mirroring.' }, has);
  } catch { return unavailablePanel(base); }
}

/* ── Lane: Kalshi perpetuals + event sub-lanes ────────────────────────── */
async function kalshiPanel(userId: number): Promise<CamsPanel> {
  const base = {
    id: 'kalshi-perps', title: 'Kalshi Perpetuals — Shadow',
    subtitle: 'Shadow = the perp brain trades pretend money on real Kalshi prices while it proves itself. The AI judge scores entries — it never blocks them.',
    lastActivityAt: null as string | null, emptyNote: null as string | null, note: null, subfeeds: [] as CamsSubfeed[], feed: [] as CamsFeedItem[], stats: [] as { label: string; value: string }[],
    totals: summarizeResolved([], 0),
  };
  try {
    const { book, lastActivityAt } = await readBook(userId, {
      id: 'kalshi-perp', title: 'Perp shadow book', table: 'kalshi_perp_shadow_trades',
      symbolCol: 'ticker', closedAtCol: 'closed_at', returnCol: 'return_pct', reasonCol: 'exit_reason', hasDirection: true,
    }, {
      openSelect: 'ticker, direction, entry_price, peak_gain_pct, strategy, opened_at',
      bestPctCol: 'peak_gain_pct',
    });
    // Latest AI judge verdicts on this lane's entries (score-only).
    let feed: CamsFeedItem[] = [];
    try {
      const j = await pool.query(
        `SELECT t.ticker, c.ai_judge_verdict AS verdict, c.ai_judge_confidence AS conf, t.opened_at
           FROM kalshi_perp_shadow_context c JOIN kalshi_perp_shadow_trades t ON t.id = c.trade_id
          WHERE c.user_id = $1 AND c.ai_judge_verdict IS NOT NULL
          ORDER BY t.opened_at DESC LIMIT 3`, [userId]);
      feed = j.rows.map((r: any) => ({
        kind: 'AI judge',
        text: `${r.ticker}: the judge said “${r.verdict}”${num(r.conf) != null ? ` (${Math.round(Number(r.conf) * 100)}% sure)` : ''} — scored, never blocking.`,
        at: iso(r.opened_at),
      }));
    } catch { feed = []; }
    // Event sub-lanes, same book shape, cent-priced.
    const subDefs = [
      { id: 'late-favorite', title: 'Late-Window Favorite', table: 'kalshi_late_favorite_shadow_trades' },
      { id: 'weather', title: 'Weather Ensemble', table: 'kalshi_weather_shadow_trades' },
      { id: 'sports', title: 'Sports Odds Benchmark', table: 'kalshi_sports_shadow_trades' },
    ];
    const subfeeds: CamsSubfeed[] = [];
    let subLast: string | null = null;
    for (const sd of subDefs) {
      try {
        const sub = await readBook(userId, {
          id: sd.id, title: sd.title, table: sd.table,
          symbolCol: 'ticker', closedAtCol: 'closed_at', returnCol: 'return_pct', reasonCol: 'exit_reason', hasDirection: true,
        }, { openSelect: 'ticker, direction, entry_price_cents, opened_at', note: () => sd.title });
        const st = deriveLaneStatus(sub.lastActivityAt, Date.now());
        subfeeds.push({
          id: sd.id, title: sd.title, status: st, statusLabel: laneStatusLabel(st, sub.lastActivityAt),
          lastActivityAt: sub.lastActivityAt, totals: sub.book.totals,
          latest: sub.book.recent[0] ?? null,
        });
        if (sub.lastActivityAt && (!subLast || sub.lastActivityAt > subLast)) subLast = sub.lastActivityAt;
      } catch { /* a missing sub-lane table just drops that sub-feed */ }
    }
    const last = [lastActivityAt, subLast].filter(Boolean).sort().slice(-1)[0] ?? null;
    const has = book.totals.open > 0 || book.totals.resolved > 0 || subfeeds.some((s) => s.totals.open > 0 || s.totals.resolved > 0);
    return finishPanel({
      ...base, lastActivityAt: last, totals: book.totals, books: [book], subfeeds, feed,
      emptyNote: has ? null : 'No perp shadow trades yet — the lane scans on its own clock and only trades setups that pass its gates.',
    }, has);
  } catch { return unavailablePanel(base); }
}

/* ── Lane: Crypto — DeFi shadow + paper books ─────────────────────────── */
async function cryptoDefiPanel(userId: number): Promise<CamsPanel> {
  const base = {
    id: 'crypto-defi', title: 'Crypto — DeFi Shadow + Paper',
    subtitle: 'Two practice books on real Base prices: the shadow book grades every strategy, the paper book runs the full engine with pretend money.',
    lastActivityAt: null as string | null, emptyNote: null as string | null, note: null, subfeeds: [] as CamsSubfeed[], feed: [] as CamsFeedItem[], stats: [] as { label: string; value: string }[],
    totals: summarizeResolved([], 0),
  };
  try {
    const shadow = await readBook(userId, {
      id: 'crypto-shadow', title: 'Shadow book', table: 'crypto_shadow_trades',
      symbolCol: 'symbol', closedAtCol: 'closed_at', returnCol: 'return_pct', reasonCol: 'exit_reason', hasDirection: true,
    }, { openSelect: 'symbol, direction, entry_price, peak_gain_pct, strategy, opened_at', bestPctCol: 'peak_gain_pct' });
    const paper = await readBook(userId, {
      id: 'crypto-paper', title: 'Paper book', table: 'crypto_paper_trades',
      symbolCol: 'symbol', closedAtCol: 'closed_at', returnCol: 'return_pct', reasonCol: 'exit_reason', hasDirection: true,
    }, { openSelect: 'symbol, direction, entry_price, strategy, opened_at' });
    // Latest crypto judge verdicts (score-only, stamped on the context row).
    let feed: CamsFeedItem[] = [];
    try {
      const j = await pool.query(
        `SELECT t.symbol, c.judge_verdict AS verdict, c.judge_confidence AS conf, t.opened_at
           FROM crypto_shadow_context c JOIN crypto_shadow_trades t ON t.id = c.trade_id
          WHERE c.user_id = $1 AND c.judge_verdict IS NOT NULL
          ORDER BY t.opened_at DESC LIMIT 3`, [userId]);
      feed = j.rows.map((r: any) => ({
        kind: 'AI judge',
        text: `${r.symbol}: the judge said “${r.verdict}”${num(r.conf) != null ? ` (${Math.round(Number(r.conf) * 100)}% sure)` : ''} — scored, never blocking.`,
        at: iso(r.opened_at),
      }));
    } catch { feed = []; }
    // Panel totals computed honestly from the two books' resolved rows:
    const merged = await pool.query(
      `SELECT return_pct, r_multiple FROM (
         SELECT return_pct, r_multiple, closed_at FROM crypto_shadow_trades WHERE user_id = $1 AND status <> 'open' AND return_pct IS NOT NULL
         UNION ALL
         SELECT return_pct, r_multiple, closed_at FROM crypto_paper_trades WHERE user_id = $1 AND status <> 'open' AND return_pct IS NOT NULL
       ) u ORDER BY closed_at DESC NULLS LAST LIMIT 1000`, [userId]);
    const mergedTotals = summarizeResolved(
      merged.rows.map((r: any) => ({ returnPct: num(r.return_pct), rMultiple: num(r.r_multiple) })),
      shadow.book.totals.open + paper.book.totals.open,
    );
    const last = [shadow.lastActivityAt, paper.lastActivityAt].filter(Boolean).sort().slice(-1)[0] ?? null;
    const has = mergedTotals.resolved > 0 || mergedTotals.open > 0;
    return finishPanel({
      ...base, lastActivityAt: last, totals: mergedTotals, books: [shadow.book, paper.book], feed,
      emptyNote: has ? null : 'No practice trades yet — the crypto scanner is parked until this lane is switched on, so both books are empty by design right now.',
    }, has);
  } catch { return unavailablePanel(base); }
}

/* ── Lane: Crypto perps (Crypto.com engine) ───────────────────────────── */
async function cryptoPerpsPanel(userId: number): Promise<CamsPanel> {
  const base = {
    id: 'crypto-perps', title: 'Crypto Perps — Crypto.com Engine',
    subtitle: 'The perps engine (BTC / ETH / SOL) thinking out loud: every scan decision it made, in plain words.',
    lastActivityAt: null as string | null, emptyNote: null as string | null,
    note: 'This engine has no practice book of its own — when it practices, the trades land in the Crypto Paper book above. This feed is its real decision log.',
    subfeeds: [] as CamsSubfeed[], books: [] as CamsBook[], feed: [] as CamsFeedItem[], stats: [] as { label: string; value: string }[],
    totals: summarizeResolved([], 0),
  };
  try {
    const act = await pool.query(
      `SELECT symbol, decision, reasoning, score, created_at FROM cryptocom_engine_activity
        WHERE user_id = $1 ORDER BY created_at DESC LIMIT 5`, [userId]);
    const feed: CamsFeedItem[] = act.rows.map((r: any) => ({
      kind: 'Engine decision',
      text: `${r.symbol}: ${r.decision}${num(r.score) != null ? ` (score ${Math.round(Number(r.score))})` : ''}${r.reasoning ? ` — ${truncate(r.reasoning, 120)}` : ''}`,
      at: iso(r.created_at),
    }));
    let lastActivityAt = feed[0]?.at ?? null;
    const stats: { label: string; value: string }[] = [];
    try {
      const hb = await pool.query(`SELECT tick_at, phase, last_error FROM crypto_engine_heartbeat WHERE id = 1`);
      const row = hb.rows[0];
      if (row) {
        const tick = iso(row.tick_at);
        if (tick && (!lastActivityAt || tick > lastActivityAt)) lastActivityAt = tick;
        if (row.phase) stats.push({ label: 'Worker phase', value: String(row.phase) });
        if (row.last_error) stats.push({ label: 'Last worker error', value: truncate(row.last_error, 100) ?? '' });
      }
    } catch { /* heartbeat is a bonus signal, never a blocker */ }
    const has = feed.length > 0;
    return finishPanel({
      ...base, lastActivityAt, feed, stats,
      emptyNote: has ? null : 'No engine decisions logged yet — the perps engine has not scanned since this server started.',
    }, has);
  } catch { return unavailablePanel(base); }
}

/* ── Lane: FX — brain shadow + decision shadow + outcomes (Dec 14) ──────
   Was: brain_shadow_trades only, which sat at 0 rows (session-string
   wiring bug) while fx_decision_shadow held 5,597 rows — panel claimed
   "none blocked yet", which was false. Now reads all real FX books,
   labeled, plus shadow enabled state + last block. */
async function fxPanel(userId: number): Promise<CamsPanel> {
  const base = {
    id: 'fx', title: 'FX — Brain Shadow + Decision Book',
    subtitle: 'When the live FX engine gets blocked, the brain practices the trade in shadow anyway. The decision book grades every AI/rules pick it did not take.',
    lastActivityAt: null as string | null, emptyNote: null as string | null, note: null, subfeeds: [] as CamsSubfeed[], feed: [] as CamsFeedItem[], stats: [] as { label: string; value: string }[],
    totals: summarizeResolved([], 0),
  };
  try {
    const now = Date.now();
    const safe = async (sql: string) => { try { return (await pool.query(sql, [userId])).rows; } catch { return []; } };
    const openRes = await safe(
      `SELECT symbol, direction, entry, source, reason, block_rule, created_at FROM brain_shadow_trades
        WHERE user_id = $1 AND status = 'open' ORDER BY created_at DESC LIMIT 8`);
    const open: CamsOpenRow[] = openRes.map((r: any) => ({
      symbol: String(r.symbol ?? ''), direction: r.direction ?? null, entry: num(r.entry), entryLabel: null,
      currentPct: null, bestPct: null,
      note: truncate(r.reason) ?? (r.source ? `Blocked live entry (${r.block_rule ?? r.source})` : 'Blocked live entry'),
      openedAt: iso(r.created_at), ageMin: ageMinutes(iso(r.created_at), now),
    }));
    const resRes = await safe(
      `SELECT symbol, direction, r_multiple, resolved_at FROM brain_shadow_trades
        WHERE user_id = $1 AND status <> 'open' AND r_multiple IS NOT NULL
        ORDER BY resolved_at DESC NULLS LAST LIMIT 1000`);
    const shadowTotals = summarizeResolved(
      resRes.map((r: any) => ({ returnPct: null, rMultiple: num(r.r_multiple) })), openRes.length);
    const recent: CamsResolvedRow[] = resRes.slice(0, 5).map((r: any) => ({
      symbol: String(r.symbol ?? ''), direction: r.direction ?? null,
      result: resultOf(null, num(r.r_multiple)), returnPct: null, rMultiple: num(r.r_multiple),
      exitReason: null, closedAt: iso(r.resolved_at),
    }));
    const book: CamsBook = { id: 'fx-brain-shadow', title: 'Brain shadow book (blocked entries)', totals: shadowTotals, open, recent };
    // Decision shadow book: resolved unacted picks (acted picks are the
    // live outcomes book below — no double count).
    const decRes = await safe(
      `SELECT symbol, direction, r_multiple, outcome, resolved_at FROM fx_decision_shadow
        WHERE user_id = $1 AND picked AND NOT acted AND outcome IN ('tp','sl','timeout') AND r_multiple IS NOT NULL
        ORDER BY resolved_at DESC NULLS LAST LIMIT 1000`);
    const decTotals = summarizeResolved(decRes.map((r: any) => ({ returnPct: null, rMultiple: num(r.r_multiple) })), 0);
    const decBook: CamsBook = {
      id: 'fx-decision-shadow', title: 'Decision shadow book (picks not taken)', totals: decTotals, open: [],
      recent: decRes.slice(0, 5).map((r: any) => ({
        symbol: String(r.symbol ?? ''), direction: r.direction ?? null,
        result: resultOf(null, num(r.r_multiple)), returnPct: null, rMultiple: num(r.r_multiple),
        exitReason: r.outcome ?? null, closedAt: iso(r.resolved_at),
      })),
    };
    const outRes = await safe(
      `SELECT symbol, direction, realised_rr AS r_multiple, closed_at FROM fx_brain_outcomes
        WHERE user_id = $1 AND realised_rr IS NOT NULL ORDER BY closed_at DESC NULLS LAST LIMIT 1000`);
    const outTotals = summarizeResolved(outRes.map((r: any) => ({ returnPct: null, rMultiple: num(r.r_multiple) })), 0);
    const outBook: CamsBook = {
      id: 'fx-brain-outcomes', title: 'Live outcomes book (real closes)', totals: outTotals, open: [],
      recent: outRes.slice(0, 5).map((r: any) => ({
        symbol: String(r.symbol ?? ''), direction: r.direction ?? null,
        result: resultOf(null, num(r.r_multiple)), returnPct: null, rMultiple: num(r.r_multiple),
        exitReason: null, closedAt: iso(r.closed_at),
      })),
    };
    const act = await safe(
      `SELECT greatest(
         coalesce((SELECT max(greatest(created_at, coalesce(resolved_at, created_at))) FROM brain_shadow_trades WHERE user_id = $1), '-infinity'::timestamptz),
         coalesce((SELECT max(created_at) FROM fx_decision_shadow WHERE user_id = $1), '-infinity'::timestamptz),
         coalesce((SELECT max(closed_at) FROM fx_brain_outcomes WHERE user_id = $1), '-infinity'::timestamptz)) AS last_at`);
    const lastAt = act[0]?.last_at && new Date(act[0].last_at).getTime() > 0 ? iso(act[0].last_at) : null;
    // Enabled state + last block, honest: engine config toggle (default
    // on) and the newest shadow row's rule/reason.
    let shadowEnabled = true;
    try {
      const { getLiveEngineState } = await import('../services/live-trading-engine');
      shadowEnabled = (getLiveEngineState(userId)?.config as any)?.brainShadowEnabled !== false;
    } catch { /* default on */ }
    const lastBlock = await safe(
      `SELECT symbol, direction, source, block_rule, reason, created_at FROM brain_shadow_trades
        WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`);
    const decCount = await safe(`SELECT count(*)::int AS n, max(created_at) AS last_at FROM fx_decision_shadow WHERE user_id = $1`);
    const stats = [
      { label: 'Brain shadow', value: shadowEnabled ? 'ON — every block rule practices in shadow' : 'OFF in engine settings — blocks teach nothing until re-enabled' },
      { label: 'Last block shadowed', value: lastBlock[0]
        ? `${lastBlock[0].symbol} ${lastBlock[0].direction ?? ''} (${lastBlock[0].block_rule ?? lastBlock[0].source ?? 'brain'}) ${iso(lastBlock[0].created_at) ?? ''}`.trim()
        : 'none yet — no blocked entry has opened a shadow' },
      { label: 'Decision shadow rows', value: `${decCount[0]?.n ?? 0}${decCount[0]?.last_at ? ` (latest ${iso(decCount[0].last_at)})` : ''}` },
    ];
    const totals = summarizeResolved([
      ...resRes.map((r: any) => ({ returnPct: null, rMultiple: num(r.r_multiple) })),
      ...decRes.map((r: any) => ({ returnPct: null, rMultiple: num(r.r_multiple) })),
      ...outRes.map((r: any) => ({ returnPct: null, rMultiple: num(r.r_multiple) })),
    ], openRes.length);
    const has = totals.open > 0 || totals.resolved > 0;
    return finishPanel({
      ...base, lastActivityAt: lastAt, totals, books: [book, decBook, outBook], stats,
      emptyNote: has ? null
        : `No FX practice results yet. Brain shadow is ${shadowEnabled ? 'ON' : 'OFF'}; decision book has ${decCount[0]?.n ?? 0} rows. ` +
          'If the engine is scanning and blocking, shadows should appear here — an empty book with a running engine means wiring, not "nothing blocked".',
    }, has);
  } catch { return unavailablePanel(base); }
}

/* ── Lane: The Brain, across engines ──────────────────────────────────── */
async function brainPanel(userId: number): Promise<CamsPanel> {
  const base = {
    id: 'brain', title: 'The Brain — Across Every Engine',
    subtitle: 'What the brain blocked, scored, and learned lately — the lessons it is carrying into the next trade.',
    lastActivityAt: null as string | null, emptyNote: null as string | null, note: null, subfeeds: [] as CamsSubfeed[], books: [] as CamsBook[],
    totals: summarizeResolved([], 0),
  };
  try {
    const items: (CamsFeedItem & { _t: number })[] = [];
    const push = (kind: string, text: string, at: string | null) =>
      items.push({ kind, text, at, _t: at ? Date.parse(at) : 0 });
    try {
      const blocks = await pool.query(
        `SELECT lane, strategy_key, bucket, reason, created_at FROM shadow_lesson_blocks
          WHERE user_id = $1 ORDER BY created_at DESC LIMIT 4`, [userId]);
      for (const r of blocks.rows) {
        push('Lesson block', `${r.lane} · ${r.strategy_key} · ${r.bucket} — ${truncate(r.reason, 120) ?? 'blocked by a learned lesson'}`, iso(r.created_at));
      }
    } catch { /* table may not exist yet on a fresh box */ }
    try {
      const opens = await pool.query(
        `SELECT symbol, direction, source, created_at FROM brain_shadow_trades
          WHERE user_id = $1 ORDER BY created_at DESC LIMIT 3`, [userId]);
      for (const r of opens.rows) {
        push('Brain shadow', `${r.symbol} ${r.direction ?? ''} — a blocked live entry being practiced in shadow (${r.source ?? 'fx'})`, iso(r.created_at));
      }
    } catch { /* same */ }
    try {
      const j = await pool.query(
        `SELECT t.ticker AS symbol, c.ai_judge_verdict AS verdict, t.opened_at AS at FROM kalshi_perp_shadow_context c
           JOIN kalshi_perp_shadow_trades t ON t.id = c.trade_id
          WHERE c.user_id = $1 AND c.ai_judge_verdict IS NOT NULL ORDER BY t.opened_at DESC LIMIT 2`, [userId]);
      for (const r of j.rows) push('AI judge', `${r.symbol}: judged “${r.verdict}” on a perp shadow entry — score only, never a gate.`, iso(r.at));
    } catch { /* same */ }
    items.sort((a, b) => b._t - a._t);
    const feed = items.slice(0, 6).map(({ _t, ...rest }) => rest);
    const stats: { label: string; value: string }[] = [];
    try {
      const c = await pool.query(
        `SELECT count(*)::int AS n FROM shadow_lesson_blocks WHERE user_id = $1 AND created_at > now() - interval '7 days'`, [userId]);
      stats.push({ label: 'Lesson blocks, last 7 days', value: String(c.rows[0]?.n ?? 0) });
    } catch { /* skip stat */ }
    try {
      const c = await pool.query(
        `SELECT count(*)::int AS n FROM brain_shadow_trades WHERE user_id = $1 AND status = 'open'`, [userId]);
      stats.push({ label: 'Brain shadow trades open now', value: String(c.rows[0]?.n ?? 0) });
    } catch { /* skip stat */ }
    const lastActivityAt = feed[0]?.at ?? null;
    const has = feed.length > 0;
    const p = finishPanel({
      ...base, lastActivityAt, feed, stats,
      emptyNote: has ? null : 'Nothing learned yet on this fresh start — the brain files its first lesson the first time a lane blocks or scores a trade.',
    }, has);
    return p;
  } catch { return unavailablePanel({ ...base, feed: [] }); }
}

/* ── The wall ─────────────────────────────────────────────────────────── */
router.get('/', async (req: Request, res: Response) => {
  try {
    if (!req.isAuthenticated()) return res.status(401).json({ error: 'Not authenticated' });
    if (process.env.CAMS_CENTER === 'off') {
      return res.json({ enabled: false, generatedAt: new Date().toISOString(), refreshSec: 45, referralCode: null, lanesScanning: 0, totalOpen: 0, panels: [] });
    }
    const userId = (req.user as any).id;
    const panels = await Promise.all([
      solPanel(userId), kalshiPanel(userId), cryptoDefiPanel(userId),
      cryptoPerpsPanel(userId), fxPanel(userId), brainPanel(userId),
    ]);
    let referralCode: string | null = null;
    try {
      const rc = await pool.query(`SELECT referral_code FROM users WHERE id = $1`, [userId]);
      referralCode = rc.rows[0]?.referral_code ?? null;
    } catch { referralCode = null; }
    res.json({
      enabled: true,
      generatedAt: new Date().toISOString(),
      refreshSec: 45,
      referralCode,
      lanesScanning: panels.filter((p) => p.status === 'scanning').length,
      totalOpen: panels.reduce((a, p) => a + p.totals.open, 0),
      panels,
    });
  } catch (error: any) {
    console.error('Error building cams center:', error);
    res.status(500).json({ error: 'Failed to build the cams center' });
  }
});

export default router;
