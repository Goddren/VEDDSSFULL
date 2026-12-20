// Polymarket brain parity (Dec 13, 2026, Chris): the Kalshi feature stack
// copied to Polymarket so the user can choose venue — brain gate
// avoid/favor buckets (generic dims warn-only, specific dims hard-block),
// lesson decay, explore quota, Win-Mind grading, mastery/monitor lane,
// live-switch gate. Shadow/paper learning; live orders additionally
// require mastery + owner's live tap (stage flag), default OFF.
// Kill switch: POLYMARKET_BRAIN=off (gate+grading off, engine unchanged).
import { pool } from '../db';
import { decayedVerdict, exploreSelected, exploreDailyCap } from './brain-self-teaching';
import { stampWinMind, confluenceScore } from './win-mind';

export const polymarketBrainOn = () => process.env.POLYMARKET_BRAIN !== 'off';
export const POLYMARKET_STRATEGY = 'polymarket_sentiment';

export interface PolyDims { [k: string]: string }
export function polymarketDims(input: {
  side: string; entryProb: number; score: number; nowMs?: number;
}): PolyDims {
  const prob = input.entryProb;
  const probBand = prob < 35 ? 'prob<35' : prob < 50 ? 'prob35-50' : prob < 65 ? 'prob50-65' : 'prob65+';
  const sc = Math.max(input.score, 100 - input.score);
  const scoreBand = sc < 70 ? 'score<70' : sc < 80 ? 'score70-80' : 'score80+';
  const et = new Date(new Date(input.nowMs ?? Date.now()).toLocaleString('en-US', { timeZone: 'America/New_York' })).getHours();
  const hourEt = et < 8 ? '00-08ET' : et < 12 ? '08-12ET' : et < 16 ? '12-16ET' : '16-24ET';
  return { side: input.side.toLowerCase(), prob_band: probBand, score_band: scoreBand, hourEt };
}
/** Generic dims match almost every trade — warn-only (Kalshi #163 lesson). */
export const POLY_GENERIC_DIMS = new Set(['side', 'prob_band']);

export interface PolyBucket { dim: string; value: string; n: number; medianNetPct: number; verdict: 'favor' | 'avoid' | 'learning' }
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };

/** Pure bucket aggregation: n>=15, median net% <-1 avoid, >+0.5 favor, decayed. */
export function aggregatePolymarketStats(
  rows: Array<{ dims: PolyDims; netPct: number; closedAtMs: number }>,
  nowMs: number = Date.now(),
): PolyBucket[] {
  const map = new Map<string, { dim: string; value: string; nets: number[]; lastConfirm: number | null }>();
  for (const r of rows) {
    for (const [dim, value] of Object.entries(r.dims || {})) {
      const k = `${dim}|${value}`;
      const b = map.get(k) ?? map.set(k, { dim, value, nets: [], lastConfirm: null }).get(k)!;
      b.nets.push(r.netPct);
    }
  }
  return Array.from(map.values()).map((b) => {
    const med = median(b.nets);
    let verdict: PolyBucket['verdict'] = b.nets.length >= 15 && med < -1 ? 'avoid'
      : b.nets.length >= 15 && med > 0.5 ? 'favor' : 'learning';
    if (verdict !== 'learning') {
      const confirming = rows.filter((r) => r.dims?.[b.dim] === b.value
        && (verdict === 'avoid' ? r.netPct < 0 : r.netPct > 0));
      b.lastConfirm = confirming.length ? Math.max(...confirming.map((r) => r.closedAtMs)) : null;
      verdict = decayedVerdict(verdict, b.lastConfirm, nowMs);
    }
    return { dim: b.dim, value: b.value, n: b.nets.length, medianNetPct: Math.round(med * 100) / 100, verdict };
  });
}

export interface PolyGateResult { blocked: boolean; warned: boolean; explore: boolean; reasons: string[] }
/** Pure gate: specific-dim avoid hard-blocks; generic avoid warns through. */
export function evaluatePolymarketGate(dims: PolyDims, buckets: PolyBucket[]): Omit<PolyGateResult, 'explore'> {
  const reasons: string[] = []; let blocked = false; let warned = false;
  for (const b of buckets) {
    if (b.verdict !== 'avoid' || dims[b.dim] !== b.value) continue;
    if (POLY_GENERIC_DIMS.has(b.dim)) { warned = true; reasons.push(`warn ${b.dim}=${b.value} (n=${b.n}, median ${b.medianNetPct}%)`); }
    else { blocked = true; reasons.push(`avoid ${b.dim}=${b.value} (n=${b.n}, median ${b.medianNetPct}%)`); }
  }
  return { blocked, warned, reasons };
}

/** Plan-starvation analogue: no open in 48h → relax score bar 10pts, capped by max positions. */
export function polyStarvationRelax(lastOpenMs: number | null, nowMs: number): number {
  return lastOpenMs == null || nowMs - lastOpenMs > 48 * 3_600_000 ? 10 : 0;
}

let _ensured: Promise<void> | null = null;
export function ensurePolymarketBrainTables(): Promise<void> {
  if (!_ensured) {
    _ensured = pool.query(`
      CREATE TABLE IF NOT EXISTS polymarket_brain_outcomes (
        id serial PRIMARY KEY, user_id int NOT NULL, strategy text NOT NULL,
        market_ref text, side text, dims jsonb, net_pct double precision,
        r_multiple double precision, paper boolean NOT NULL DEFAULT true,
        opened_at timestamptz, closed_at timestamptz NOT NULL DEFAULT now());
      CREATE TABLE IF NOT EXISTS polymarket_brain_blocks (
        id serial PRIMARY KEY, user_id int NOT NULL, strategy text NOT NULL,
        market_ref text, reason text NOT NULL, detail text,
        created_at timestamptz NOT NULL DEFAULT now());
      CREATE INDEX IF NOT EXISTS polymarket_brain_outcomes_user_idx ON polymarket_brain_outcomes(user_id, closed_at);
      CREATE INDEX IF NOT EXISTS polymarket_brain_blocks_user_idx ON polymarket_brain_blocks(user_id, created_at);
    `).then(() => pool.query(`
      -- Shadow lane dedupe (Dec 19): one brain outcome per shadow close,
      -- DB-enforced. Paper/live outcome rows keep shadow_trade_id NULL
      -- (partial index, so NULLs never collide).
      ALTER TABLE polymarket_brain_outcomes ADD COLUMN IF NOT EXISTS shadow_trade_id int;
      CREATE UNIQUE INDEX IF NOT EXISTS polymarket_brain_outcomes_shadow_uniq
        ON polymarket_brain_outcomes (shadow_trade_id) WHERE shadow_trade_id IS NOT NULL;
    `)).then(() => undefined).catch((e) => { _ensured = null; throw e; });
  }
  return _ensured;
}

async function logBlock(userId: number, strategy: string, marketRef: string, reason: string, detail: string) {
  try {
    await ensurePolymarketBrainTables();
    await pool.query(`INSERT INTO polymarket_brain_blocks (user_id,strategy,market_ref,reason,detail) VALUES ($1,$2,$3,$4,$5)`,
      [userId, strategy, marketRef, reason, detail.slice(0, 500)]);
  } catch { /* never throw into entry */ }
}

export async function polymarketBuckets(userId: number): Promise<PolyBucket[]> {
  try {
    await ensurePolymarketBrainTables();
    const { rows } = await pool.query(
      `SELECT dims, net_pct, closed_at FROM polymarket_brain_outcomes
        WHERE user_id=$1 AND net_pct IS NOT NULL AND closed_at >= now() - interval '60 days' LIMIT 5000`, [userId]);
    return aggregatePolymarketStats(rows.map((r: any) => ({
      dims: r.dims || {}, netPct: Number(r.net_pct), closedAtMs: new Date(r.closed_at).getTime(),
    })));
  } catch { return []; }
}

async function exploresTodayPoly(userId: number): Promise<number> {
  try {
    await ensurePolymarketBrainTables();
    const { rows } = await pool.query(
      `SELECT count(*)::int n FROM polymarket_brain_blocks WHERE user_id=$1 AND reason='brain_explore'
        AND created_at >= date_trunc('day', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`, [userId]);
    return Number(rows[0]?.n ?? 0);
  } catch { return exploreDailyCap(); }
}

/** Gate + explore + Win-Mind grade (blocked candidates graded too). */
export async function checkPolymarketEntry(input: {
  userId: number; strategy: string; marketRef: string; side: string;
  entryProb: number; score: number; paper: boolean;
}): Promise<PolyGateResult> {
  const dims = polymarketDims(input);
  if (!polymarketBrainOn()) return { blocked: false, warned: false, explore: false, reasons: [] };
  const gate = evaluatePolymarketGate(dims, await polymarketBuckets(input.userId));
  let explore = false;
  if (gate.blocked && input.paper
    && exploreSelected({ userId: input.userId, lane: 'polymarket', strategy: input.strategy, ticker: input.marketRef, direction: input.side })
    && (await exploresTodayPoly(input.userId)) < exploreDailyCap()) {
    explore = true;
  }
  const blocked = gate.blocked && !explore;
  if (blocked) void logBlock(input.userId, input.strategy, input.marketRef, 'brain_avoid', gate.reasons.join('; '));
  else if (explore) void logBlock(input.userId, input.strategy, input.marketRef, 'brain_explore', gate.reasons.join('; '));
  else if (gate.warned) void logBlock(input.userId, input.strategy, input.marketRef, 'brain_warn', gate.reasons.join('; '));
  const conf = confluenceScore({ viaPlan: null, htfAligned: input.score >= 70 || input.score <= 30, direction: input.side, fundingRate: null });
  stampWinMind({
    lane: 'polymarket', userId: input.userId,
    tradeRef: blocked ? `blocked:${input.marketRef}:${Date.now()}` : `${input.marketRef}:${Date.now()}`,
    strategy: input.strategy, family: 'other', confluence: conf.score, confluenceLegs: conf.legs,
    expectancyBucket: `${dims.score_band}|${dims.prob_band}`,
  });
  return { blocked, warned: gate.warned, explore, reasons: gate.reasons };
}

/** Record closed outcome — brain buckets + mastery record (R = pnl/stake). */
export function recordPolymarketOutcome(input: {
  userId: number; strategy: string; marketRef: string; side: string;
  entryProb: number; score: number; stake: number; realizedPnl: number;
  paper: boolean; openedAt?: string | null;
}): void {
  if (!polymarketBrainOn() || !(input.stake > 0)) return;
  const dims = polymarketDims(input);
  const r = input.realizedPnl / input.stake;
  ensurePolymarketBrainTables()
    .then(() => pool.query(
      `INSERT INTO polymarket_brain_outcomes (user_id,strategy,market_ref,side,dims,net_pct,r_multiple,paper,opened_at)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9) RETURNING id`,
      [input.userId, input.strategy, input.marketRef, input.side, JSON.stringify(dims),
       r * 100, r, input.paper, input.openedAt ?? null]))
    .then((res: any) => {
      // Win-Mind stamp on the closed paper/shadow outcome too (Dec 14) —
      // entry stamps alone left the lane at 0 grades when entry path
      // didn't run; outcome stamp guarantees grades flow with the book.
      const id = res?.rows?.[0]?.id;
      if (id != null) {
        const conf = confluenceScore({ viaPlan: null, htfAligned: input.score >= 70 || input.score <= 30, direction: input.side, fundingRate: null });
        stampWinMind({
          lane: 'polymarket', userId: input.userId, tradeRef: `polyoutcome:${id}`,
          strategy: input.strategy, family: 'other', confluence: conf.score,
          confluenceLegs: conf.legs, expectancyBucket: `${dims.score_band}|${dims.prob_band}`,
        });
      }
    })
    .catch(() => {});
}

/** Live gate: mastery + owner tap flag, default OFF. Fail-closed. */
export async function polymarketLiveAllowed(userId: number, strategy: string): Promise<boolean> {
  try {
    const { rows } = await pool.query(
      `SELECT live_enabled FROM brain_strategy_stage_flags WHERE user_id=$1 AND lane='polymarket' AND strategy=$2`,
      [userId, strategy]);
    return rows[0]?.live_enabled === true;
  } catch { return false; }
}
