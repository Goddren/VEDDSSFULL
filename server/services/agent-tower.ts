// ─────────────────────────────────────────────────────────────────────────────
// The VEDD AGENT TOWER — one read-only roll-up of the whole building
// (2026-11-29, Chris's tower design).
//
// Five floors + the Prop Desk, each fed ONLY by an existing source:
//   Floor 1 THE FLOOR     — live engine states (FX + Sol) + the shared
//                           shadow ledger's per-lane record.
//   Floor 2 THE DOOR      — guard-events fire rates + the FX engine's
//                           shield / halt state.
//   Floor 3 THE MANAGERS  — the FX engine's in-trade management state
//                           (open positions, trails riding, trades managed).
//   Floor 4 THE VAULT     — shadow-ledger totals + best slice on file +
//                           the Kalshi perp brain's blocked setups.
//   Floor 5 THE PENTHOUSE — the improvement loop's latest grade: who is
//                           improving, who is slipping, who is paused.
//   PROP DESK             — TradeLocker connections + the live account
//                           cache behind the webhooks page. The challenge
//                           agent is NOT built yet — the desk says so.
//
// READ-ONLY by construction: this module runs no writes of any kind and
// makes ZERO AI calls. Every figure traces to a source above; a source
// that errors or has nothing returns null and its floor shows
// "no read yet" — a number is never invented. Owner-scoped: the route
// passes the signed-in user's id and every source is read for that user.
// Kill switch: AGENT_TOWER=off → lights-off payload, no source is read.
// ─────────────────────────────────────────────────────────────────────────────

export interface TowerChip { label: string; value: string }
export type TowerFloorStatus = 'working' | 'quiet' | 'noread' | 'off';
export interface TowerFloor {
  status: TowerFloorStatus;
  statusLine: string;
  chips: TowerChip[];
}
export interface AgentTowerReport {
  ok: true;
  lightsOff: boolean;
  generatedAt: string;
  floors: {
    floor1: TowerFloor;
    floor2: TowerFloor;
    floor3: TowerFloor;
    floor4: TowerFloor;
    floor5: TowerFloor;
    propDesk: TowerFloor;
  };
}

export const agentTowerEnabled = () => process.env.AGENT_TOWER !== 'off';

/** The Prop Desk's honest standing line — the challenge-pacing agent is a
 *  later build; v1 is the desk + live account watch only. */
export const PROP_DESK_TRAINING_LINE = 'Agent in training — desk is watching, challenge pacing comes next';

// ── formatting (plain numbers, no jargon) ────────────────────────────────────
export const fmtInt = (n: number) => Math.round(n).toLocaleString('en-US');
export const fmtUsd = (n: number) => `${n < 0 ? '−' : ''}$${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
export const fmtSignedR = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(1)}R`;
export function timeAgo(iso: string | null | undefined, nowMs: number): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const mins = Math.max(0, Math.round((nowMs - t) / 60_000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

// ── floor status derivation ──────────────────────────────────────────────────
/** working = something moved in the last 36h; quiet = the floor has a read
 *  but nothing fresh; noread = no source could be read / nothing on file. */
export function floorStatus(lastActivityMs: number | null, hasData: boolean, nowMs: number): TowerFloorStatus {
  if (!hasData) return 'noread';
  if (lastActivityMs != null && Number.isFinite(lastActivityMs) && nowMs - lastActivityMs <= 36 * 3_600_000) return 'working';
  return 'quiet';
}

const STATUS_LINES: Record<Exclude<TowerFloorStatus, 'off'>, string> = {
  working: 'On the clock — moving now.',
  quiet: 'Clocked in — quiet right now.',
  noread: 'No read yet — this floor has not reported in.',
};

export function blockFrom(status: TowerFloorStatus, chips: TowerChip[], statusLine?: string): TowerFloor {
  if (status === 'off') return { status, statusLine: 'Tower lights off.', chips: [] };
  return { status, statusLine: statusLine ?? STATUS_LINES[status as Exclude<TowerFloorStatus, 'off'>], chips };
}

export function noReadFloor(): TowerFloor {
  return blockFrom('noread', []);
}

export function lightsOffReport(nowMs: number): AgentTowerReport {
  const off = (): TowerFloor => ({ status: 'off', statusLine: 'Tower lights off.', chips: [] });
  return {
    ok: true, lightsOff: true, generatedAt: new Date(nowMs).toISOString(),
    floors: { floor1: off(), floor2: off(), floor3: off(), floor4: off(), floor5: off(), propDesk: off() },
  };
}

// ── per-floor builders (pure — raw source data in, floor block out) ──────────
export interface FxEngineRead {
  status: string; scanCount: number; tradesExecuted: number;
  openPositionCount: number; positionsManaged: number; trailsRiding: number;
  drawdownShieldActive: boolean; dailyLossHalted: boolean; lastScanAt: string | null;
}
export interface SolEngineRead { running: boolean }
export interface ShadowRead {
  lanesReporting: number; trades: number; wins: number; losses: number;
  bestSlice: { strategy: string; symbol: string; avgR: number } | null;
}
export interface GuardRead { fires7d: number; topGuard: string | null; lastFiredAt: string | null }
export interface PerpBrainRead { blocked30d: number }
export interface LoopRead {
  lastEvaluationAt: string | null; pausedForUser: number;
  improving: number; degrading: number;
}
export interface PropDeskRead {
  accounts: Array<{ name: string; balance: number | null; equity: number | null; connected: boolean; lastError: string | null }>;
}

export function floor1Block(fx: FxEngineRead | null, sol: SolEngineRead | null, shadow: ShadowRead | null, nowMs: number): TowerFloor {
  const chips: TowerChip[] = [];
  if (fx) {
    chips.push({ label: 'FX engine', value: fx.status === 'running' ? 'Running' : fx.status === 'paused' ? 'Paused' : 'Stopped' });
    chips.push({ label: 'Scans this run', value: fmtInt(fx.scanCount) });
    chips.push({ label: 'Trades put on this run', value: fmtInt(fx.tradesExecuted) });
  }
  if (sol) chips.push({ label: 'Sol engine', value: sol.running ? 'Running' : 'Stopped' });
  if (shadow && shadow.trades > 0) {
    chips.push({ label: 'Shadow lanes on the clock', value: fmtInt(shadow.lanesReporting) });
    chips.push({ label: 'Shadow trades graded (30 days)', value: fmtInt(shadow.trades) });
    chips.push({ label: 'Shadow record (30 days)', value: `${fmtInt(shadow.wins)}W – ${fmtInt(shadow.losses)}L` });
  }
  const lastMs = fx?.lastScanAt ? Date.parse(fx.lastScanAt) : null;
  const anyRunning = fx?.status === 'running' || sol?.running === true;
  const hasData = chips.length > 0;
  const status: TowerFloorStatus = !hasData ? 'noread' : anyRunning || (lastMs != null && nowMs - lastMs <= 36 * 3_600_000) ? 'working' : 'quiet';
  return blockFrom(status, chips);
}

export function floor2Block(guards: GuardRead | null, fx: FxEngineRead | null, nowMs: number): TowerFloor {
  const chips: TowerChip[] = [];
  if (guards) {
    chips.push({ label: 'Guard moves (7 days)', value: fmtInt(guards.fires7d) });
    if (guards.topGuard) chips.push({ label: 'Busiest guard', value: guards.topGuard });
    const ago = timeAgo(guards.lastFiredAt, nowMs);
    if (ago) chips.push({ label: 'Last guard move', value: ago });
  }
  if (fx) {
    chips.push({ label: 'Drawdown shield', value: fx.drawdownShieldActive ? 'Up — protecting the account' : 'Down — room to trade' });
    chips.push({ label: 'Daily loss halt', value: fx.dailyLossHalted ? 'Hit — done for the day' : 'Not hit' });
  }
  const lastMs = guards?.lastFiredAt ? Date.parse(guards.lastFiredAt) : null;
  return blockFrom(floorStatus(lastMs, chips.length > 0, nowMs), chips);
}

export function floor3Block(fx: FxEngineRead | null, nowMs: number): TowerFloor {
  if (!fx) return noReadFloor();
  const chips: TowerChip[] = [
    { label: 'Open trades being ridden', value: fmtInt(fx.openPositionCount) },
    { label: 'Trails riding right now', value: fmtInt(fx.trailsRiding) },
    { label: 'Trades managed this run', value: fmtInt(fx.positionsManaged) },
  ];
  const status: TowerFloorStatus = fx.openPositionCount > 0 || fx.status === 'running' ? 'working' : 'quiet';
  return blockFrom(status, chips);
}

export function floor4Block(shadow: ShadowRead | null, perpBrain: PerpBrainRead | null, loop: LoopRead | null, nowMs: number): TowerFloor {
  const chips: TowerChip[] = [];
  if (shadow && shadow.trades > 0) {
    chips.push({ label: 'Lessons on file (graded trades, 30 days)', value: fmtInt(shadow.trades) });
    if (shadow.bestSlice) {
      chips.push({ label: 'Best slice on file', value: `${shadow.bestSlice.strategy} · ${shadow.bestSlice.symbol} (${fmtSignedR(shadow.bestSlice.avgR)} avg)` });
    }
  }
  if (perpBrain) chips.push({ label: 'Losing setups the Kalshi brain blocked (30 days)', value: fmtInt(perpBrain.blocked30d) });
  const gradedAgo = timeAgo(loop?.lastEvaluationAt, nowMs);
  if (gradedAgo) chips.push({ label: 'Last tower-wide grade', value: gradedAgo });
  const lastMs = loop?.lastEvaluationAt ? Date.parse(loop.lastEvaluationAt) : null;
  return blockFrom(floorStatus(lastMs, chips.length > 0, nowMs), chips);
}

export function floor5Block(loop: LoopRead | null, nowMs: number): TowerFloor {
  if (!loop) return noReadFloor();
  const chips: TowerChip[] = [
    { label: 'Paused for slipping (your lanes)', value: fmtInt(loop.pausedForUser) },
    { label: 'Strategies getting better', value: fmtInt(loop.improving) },
    { label: 'Strategies slipping', value: fmtInt(loop.degrading) },
  ];
  const gradedAgo = timeAgo(loop.lastEvaluationAt, nowMs);
  if (gradedAgo) chips.push({ label: 'Last grade', value: gradedAgo });
  const lastMs = loop.lastEvaluationAt ? Date.parse(loop.lastEvaluationAt) : null;
  return blockFrom(floorStatus(lastMs, true, nowMs), chips);
}

export function propDeskBlock(desk: PropDeskRead | null, nowMs: number): TowerFloor {
  if (!desk || desk.accounts.length === 0) return noReadFloor();
  const chips: TowerChip[] = [{ label: 'Challenge agent', value: 'In training — watching only' }];
  for (const a of desk.accounts.slice(0, 4)) {
    chips.push({
      label: a.name,
      value: a.balance != null ? `${fmtUsd(a.balance)}${a.equity != null ? ` · equity ${fmtUsd(a.equity)}` : ''}` : 'No balance read yet',
    });
  }
  const snag = desk.accounts.find((a) => a.lastError);
  if (snag) chips.push({ label: 'Last snag', value: `${snag.name} — ${String(snag.lastError).slice(0, 80)}` });
  const anyConnected = desk.accounts.some((a) => a.connected);
  return blockFrom(anyConnected ? 'working' : 'quiet', chips, PROP_DESK_TRAINING_LINE);
}

// ── source gathering (each source fail-soft → null → "no read yet") ─────────
async function readFx(userId: number): Promise<FxEngineRead | null> {
  try {
    const { getLiveEngineState } = await import('./live-trading-engine');
    const s: any = getLiveEngineState(userId);
    if (!s) return null;
    return {
      status: String(s.status ?? 'stopped'),
      scanCount: Number(s.scanCount) || 0,
      tradesExecuted: Number(s.tradesExecuted) || 0,
      openPositionCount: Number(s.openPositionCount) || 0,
      positionsManaged: Number(s.positionsManaged) || 0,
      trailsRiding: s.positionTrailState ? Object.keys(s.positionTrailState).length : 0,
      drawdownShieldActive: s.drawdownShieldActive === true,
      dailyLossHalted: s.dailyLossHalted === true,
      lastScanAt: s.lastScanAt ?? null,
    };
  } catch { return null; }
}

async function readSol(userId: number): Promise<SolEngineRead | null> {
  try {
    const { getSolEngineStatus } = await import('./sol-engine');
    const s: any = getSolEngineStatus(userId);
    if (!s) return null;
    return { running: s.running === true };
  } catch { return null; }
}

async function readShadow(userId: number): Promise<ShadowRead | null> {
  try {
    const { shadowLedgerSummary } = await import('./shadow-ledger');
    const sum: any = await shadowLedgerSummary(userId, 30);
    const bySource: any[] = Array.isArray(sum?.bySource) ? sum.bySource : [];
    let trades = 0, wins = 0, lanes = 0;
    for (const r of bySource) {
      const t = Number(r.trades) || 0;
      if (t > 0) lanes++;
      trades += t; wins += Number(r.wins) || 0;
    }
    const best = Array.isArray(sum?.best) && sum.best.length ? sum.best[0] : null;
    return {
      lanesReporting: lanes, trades, wins, losses: Math.max(0, trades - wins),
      bestSlice: best ? { strategy: String(best.strategy ?? ''), symbol: String(best.symbol ?? ''), avgR: Number(best.avg_r) || 0 } : null,
    };
  } catch { return null; }
}

async function readGuards(userId: number): Promise<GuardRead | null> {
  try {
    const { guardFireRates } = await import('./guard-events');
    const { rates } = await guardFireRates(userId, 7);
    if (!Array.isArray(rates)) return null;
    let fires = 0; let last: string | null = null;
    for (const r of rates) {
      fires += Number(r.fires) || 0;
      if (r.last_fired && (!last || String(r.last_fired) > last)) last = String(r.last_fired);
    }
    const top = rates.length ? rates[0] : null;
    return {
      fires7d: fires,
      topGuard: top ? `${String(top.kind)} (${String(top.engine)})` : null,
      lastFiredAt: last,
    };
  } catch { return null; }
}

async function readPerpBrain(userId: number): Promise<PerpBrainRead | null> {
  try {
    const { getPerpBrainBlockSummary } = await import('./kalshi-perp-brain');
    const s = await getPerpBrainBlockSummary(userId, 30);
    return { blocked30d: Number(s?.brainBlocks) || 0 };
  } catch { return null; }
}

async function readLoop(userId: number): Promise<LoopRead | null> {
  try {
    const { getImprovementLoopHealth } = await import('./improvement-loop');
    const h = await getImprovementLoopHealth();
    let improving = 0, degrading = 0;
    for (const e of Object.values(h.engines ?? {})) { improving += e.improving || 0; degrading += e.degrading || 0; }
    return {
      lastEvaluationAt: h.lastEvaluationAt ?? null,
      pausedForUser: (h.throttled ?? []).filter((t) => t.userId === userId).length,
      improving, degrading,
    };
  } catch { return null; }
}

async function readPropDesk(userId: number): Promise<PropDeskRead | null> {
  try {
    const { storage } = await import('../storage');
    const { getTlAccountData } = await import('./tradelocker-sync');
    const conns: any[] = await storage.getUserTradelockerConnections(userId).catch(() => []);
    const active = (conns ?? []).filter((c) => c.isActive !== false);
    if (!active.length) return { accounts: [] };
    const data = getTlAccountData(userId);
    const byConn = new Map<number, any>((data?.accounts ?? []).map((a: any) => [Number(a.connectionId), a]));
    return {
      accounts: active.map((c) => {
        const live = byConn.get(Number(c.id));
        return {
          name: String(c.brokerName || c.propFirmName || `Account ${c.accountId}`),
          balance: live ? Number(live.balance) : (c.lastBalance != null ? Number(c.lastBalance) : null),
          equity: live ? Number(live.equity) : null,
          connected: live ? live.isConnected === true : false,
          lastError: c.lastError ? String(c.lastError) : (live?.error ? String(live.error) : null),
        };
      }),
    };
  } catch { return null; }
}

/** The tower roll-up for one owner. Read-only; zero AI calls. */
export async function getAgentTowerReport(userId: number, nowMs: number = Date.now()): Promise<AgentTowerReport> {
  if (!agentTowerEnabled()) return lightsOffReport(nowMs);
  const [fx, sol, shadow, guards, perpBrain, loop, desk] = await Promise.all([
    readFx(userId), readSol(userId), readShadow(userId), readGuards(userId),
    readPerpBrain(userId), readLoop(userId), readPropDesk(userId),
  ]);
  return {
    ok: true, lightsOff: false, generatedAt: new Date(nowMs).toISOString(),
    floors: {
      floor1: floor1Block(fx, sol, shadow, nowMs),
      floor2: floor2Block(guards, fx, nowMs),
      floor3: floor3Block(fx, nowMs),
      floor4: floor4Block(shadow, perpBrain, loop, nowMs),
      floor5: floor5Block(loop, nowMs),
      propDesk: propDeskBlock(desk, nowMs),
    },
  };
}
