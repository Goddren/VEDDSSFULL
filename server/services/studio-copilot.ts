/**
 * Studio co-pilot — ABBA watching a Strategy Studio draft.
 *
 * Two layers, one rule: ADVISORY ONLY.
 *   (a) The deterministic Strategy Health findings are computed on the
 *       client (client/src/lib/strategy-health.ts) and shown instantly.
 *   (b) "Ask ABBA about this draft" (POST /api/strategy-studio/copilot)
 *       sends the spec + those findings — and, when a backtest has run,
 *       its real trades — through the same AI plumbing ABBA chat uses
 *       and returns short suggestions. The backtest is ALSO read
 *       deterministically here (diagnoseBacktest: loss cohorts by side,
 *       session, exit reason and hold, exact counts, no AI), so ABBA's
 *       hints name what actually lost, fast, even if the AI is resting.
 *       A suggestion may
 *       carry ONE machine action from the small allowlist below; the
 *       action is applied to a copy, re-validated with the Studio's
 *       own validator, and only survives if the resulting spec is
 *       valid AND actually changed. Applying it in the Studio is the
 *       user's click, client-side — this module never saves, never
 *       deploys, never reaches a broker path.
 *
 * Kill switch: STUDIO_COPILOT=off hides the panel (status route) and
 * 404s the review route; the Studio then behaves exactly as before.
 */
import {
  validateStrategySpec, INDICATOR_CATALOG,
  type StrategySpec, type IndicatorKind, type IndicatorConfig,
} from './strategy-spec';
import { describeStrategySpec } from './abba-strategy-create';

export function studioCopilotEnabled(): boolean {
  return process.env.STUDIO_COPILOT !== 'off';
}

// ── The action allowlist ─────────────────────────────────────────────
// Every edit ABBA may ever propose in the Studio. Deliberately small
// and boring: risk numbers, one indicator, one filter. Nothing here
// can create a strategy, change a symbol/timeframe, or touch an
// account. The client mirrors applyCopilotAction exactly (pinned by
// scripts/check-strategy-builder-hub.ts).

/** The Dec 25–26 FX-engine logic, as one-tap Studio packs. Each pack
 *  adds its blocks AND one mechanically-true gate condition per side
 *  (AND groups only — a pack never rewrites OR logic, never creates an
 *  entry side that was empty, and refuses past the 6-condition cap).
 *  These are starting gates to backtest and tweak, shadow-style: adding
 *  one proves nothing until the re-run + forward record say so. Where
 *  the spec language cannot express the full engine sequence (delta
 *  footprint, AMD manipulation leg, London-macro sweep state, gold
 *  A+ checklist), the pack is the honest mechanical proxy and the
 *  panel/brief labels it that way — never sold as the full logic. */
export type LogicPack =
  | 'volume_profile_poc'      // #267 POC / value area side gate
  | 'delta_absorption'        // #272 delta-node absorption (proxy: POC + VWAP side)
  | 'vwap_band'               // #268 VWAP control-side gate
  | 'smc_sequence'            // #269 sweep→BOS/CHoCH→FVG/OB blocks + imbalance gate
  | 'amd'                     // accumulation range → distribution break (proxy)
  | 'london_macro'            // #266 Asia range + London window (proxy)
  | 'gold_aplus'
  | 'direction_entry';             // Dec 27 HTF direction / LTF entry roles (proxy)             // #265 gold A+ blocks (XAUUSD checklist proxy)

export const LOGIC_PACKS: LogicPack[] = [
  'volume_profile_poc', 'delta_absorption', 'vwap_band', 'smc_sequence',
  'amd', 'london_macro', 'gold_aplus', 'direction_entry',
];

export type CopilotAction =
  | { kind: 'set_stop_loss_pips'; pips: number }
  | { kind: 'set_take_profit_pips'; pips: number }
  | { kind: 'set_stop_loss_atr'; mult: number }
  | { kind: 'add_indicator'; indicator: IndicatorKind }
  | { kind: 'add_session_filter' }
  | { kind: 'add_trend_filter' }
  | { kind: 'set_breakeven'; triggerPips: number }
  | { kind: 'set_max_trades_per_day'; count: number }
  | { kind: 'add_logic_pack'; pack: LogicPack };

export const COPILOT_ACTION_KINDS = [
  'set_stop_loss_pips', 'set_take_profit_pips', 'set_stop_loss_atr',
  'add_indicator', 'add_session_filter', 'add_trend_filter',
  'set_breakeven', 'set_max_trades_per_day', 'add_logic_pack',
] as const;

const TF_ORDER: StrategySpec['timeframe'][] = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1'];

function uniqueIndicatorId(spec: StrategySpec, kind: IndicatorKind): string {
  let n = 1;
  let id = `${kind.toLowerCase()}${n}`;
  while (spec.indicators.some((i) => i.id === id)) { n++; id = `${kind.toLowerCase()}${n}`; }
  return id;
}

function withIndicator(spec: StrategySpec, kind: IndicatorKind, extra?: Partial<IndicatorConfig>): IndicatorConfig {
  const defaults = INDICATOR_CATALOG.find((c) => c.kind === kind)?.defaults ?? {};
  return { id: uniqueIndicatorId(spec, kind), kind, ...defaults, ...extra };
}

type GateCond = {
  indicatorId: string; field: any; operator: 'above' | 'below';
  compare: { kind: 'indicator'; indicatorId: string; field: any };
};
const gateCond = (indicatorId: string, field: string, operator: 'above' | 'below'): GateCond => ({
  indicatorId: 'price', field: 'price', operator,
  compare: { kind: 'indicator', indicatorId, field },
});

/** Ensure an indicator of `kind` exists; returns its id or null when the
 *  10-indicator cap blocks adding it. Mutates the working copy. */
function ensureIndicator(s: StrategySpec, kind: IndicatorKind, extra?: Partial<IndicatorConfig>): string | null {
  const existing = s.indicators.find((i) => i.kind === kind);
  if (existing) return existing.id;
  if (s.indicators.length >= 10) return null;
  const ind = withIndicator(s, kind, extra);
  s.indicators = [...s.indicators, ind];
  return ind.id;
}

/** Append one gate condition per side. Refuses (null) unless BOTH entry
 *  groups are non-empty AND groups with room — a pack must never turn
 *  an empty side into a live entry or change OR-group meaning. A gate
 *  already present (same compare indicator+field) is a no-op refuse. */
function appendGate(s: StrategySpec, long: GateCond, short: GateCond): boolean {
  for (const [group, cond] of [[s.entryLong, long], [s.entryShort, short]] as const) {
    if (group.logic !== 'AND' || group.conditions.length === 0 || group.conditions.length >= 6) return false;
    const dup = group.conditions.some((c: any) =>
      c.compare?.kind === 'indicator'
      && c.compare.indicatorId === cond.compare.indicatorId
      && c.compare.field === cond.compare.field
      && c.operator === cond.operator);
    if (dup) return false;
  }
  s.entryLong = { ...s.entryLong, conditions: [...s.entryLong.conditions, long as any] };
  s.entryShort = { ...s.entryShort, conditions: [...s.entryShort.conditions, short as any] };
  return true;
}

/** Apply one Dec 25–26 logic pack to the working copy. Pure gate adds;
 *  session windows only set when the draft has none (never overwrite
 *  the trader's own filter). Returns false when it cannot apply. */
function applyLogicPack(s: StrategySpec, pack: LogicPack): boolean {
  switch (pack) {
    case 'volume_profile_poc': {
      const vp = ensureIndicator(s, 'VOLUME_PROFILE', { lookbackBars: 100, valueAreaPct: 70 });
      return !!vp && appendGate(s, gateCond(vp, 'poc', 'above'), gateCond(vp, 'poc', 'below'));
    }
    case 'delta_absorption': {
      // No footprint/delta series exists in the spec language: the proxy
      // is POC side (where volume sits) + VWAP side (who controls today).
      const vp = ensureIndicator(s, 'VOLUME_PROFILE', { lookbackBars: 100, valueAreaPct: 70 });
      const vw = ensureIndicator(s, 'VWAP');
      if (!vp || !vw) return false;
      if (!appendGate(s, gateCond(vp, 'poc', 'above'), gateCond(vp, 'poc', 'below'))) return false;
      // Second gate only when both sides still have room; POC gate alone
      // is still the pack's core, so a full group is not a failure here.
      appendGate(s, gateCond(vw, 'value', 'above'), gateCond(vw, 'value', 'below'));
      return true;
    }
    case 'vwap_band': {
      const vw = ensureIndicator(s, 'VWAP');
      if (!vw) return false;
      if (!s.sessionFilter) s.sessionFilter = { startHourUtc: 7, endHourUtc: 21, daysUtc: [1, 2, 3, 4, 5] };
      return appendGate(s, gateCond(vw, 'value', 'above'), gateCond(vw, 'value', 'below'));
    }
    case 'smc_sequence': {
      const sw = ensureIndicator(s, 'SWINGS', { pivotLeft: 3, pivotRight: 3 });
      const fvg = ensureIndicator(s, 'FVG', { lookbackBars: 100 });
      const ob = ensureIndicator(s, 'ORDER_BLOCK', { lookbackBars: 100, pivotLeft: 5 });
      if (!sw || !fvg || !ob) return false;
      // Imbalance gate: longs only while price holds above the bullish
      // FVG floor, shorts only below the bearish FVG ceiling. The swing
      // + order-block blocks ride along for the trader to sequence
      // (sweep → BOS/CHoCH → retest) in the builder.
      return appendGate(s, gateCond(fvg, 'bull_low', 'above'), gateCond(fvg, 'bear_high', 'below'));
    }
    case 'amd': {
      // Accumulation = first London hour range; distribution = break of
      // that range. The manipulation sweep leg is not mechanically
      // sequenced in the spec language — proxy, labelled as such.
      const orb = ensureIndicator(s, 'ORB', { sessionStartHourUtc: 8, sessionStartMinuteUtc: 0, rangeMinutes: 60 });
      const sw = ensureIndicator(s, 'SWINGS', { pivotLeft: 3, pivotRight: 3 });
      if (!orb || !sw) return false;
      if (!s.sessionFilter) s.sessionFilter = { startHourUtc: 8, endHourUtc: 17, daysUtc: [1, 2, 3, 4, 5] };
      return appendGate(s, gateCond(orb, 'or_high', 'above'), gateCond(orb, 'or_low', 'below'));
    }
    case 'london_macro': {
      // Asia range (00:00–08:00 UTC accumulation) + London window. The
      // sweep→NY-bias state machine lives in the engine pack; here the
      // mechanical proxy is range-side + session, labelled as such.
      const orb = ensureIndicator(s, 'ORB', { sessionStartHourUtc: 0, sessionStartMinuteUtc: 0, rangeMinutes: 480 });
      if (!orb) return false;
      if (!s.sessionFilter) s.sessionFilter = { startHourUtc: 7, endHourUtc: 16, daysUtc: [1, 2, 3, 4, 5] };
      return appendGate(s, gateCond(orb, 'or_high', 'above'), gateCond(orb, 'or_low', 'below'));
    }
    case 'gold_aplus': {
      // A+ checklist proxy: HTF EMA bias gate + FVG/OB/SWINGS blocks for
      // the sweep→shift→IFVG sequence. Full 10-item scorer stays engine-side.
      const ema = ensureIndicator(s, 'EMA', { period: 50 });
      const fvg = ensureIndicator(s, 'FVG', { lookbackBars: 100 });
      const ob = ensureIndicator(s, 'ORDER_BLOCK', { lookbackBars: 100, pivotLeft: 5 });
      const sw = ensureIndicator(s, 'SWINGS', { pivotLeft: 3, pivotRight: 3 });
      if (!ema || !fvg || !ob || !sw) return false;
      return appendGate(s, gateCond(ema, 'value', 'above'), gateCond(ema, 'value', 'below'));
    }
    case 'direction_entry': {
      // Direction/Entry roles proxy: EMA-50 bias gate = big-timeframe
      // direction boss; FVG/order-block/swing blocks = small-timeframe
      // trigger tools (CHoCH -> OB retest sequenced in the builder).
      // Pair ladder + ordered sequence stamp stay engine-side.
      const ema = ensureIndicator(s, 'EMA', { period: 50 });
      const fvg = ensureIndicator(s, 'FVG', { lookbackBars: 100 });
      const ob = ensureIndicator(s, 'ORDER_BLOCK', { lookbackBars: 100, pivotLeft: 5 });
      const sw = ensureIndicator(s, 'SWINGS', { pivotLeft: 3, pivotRight: 3 });
      if (!ema || !fvg || !ob || !sw) return false;
      return appendGate(s, gateCond(ema, 'value', 'above'), gateCond(ema, 'value', 'below'));
    }
    default:
      return false;
  }
}

/** Apply one allowlisted action to a copy of the spec. Returns the new
 *  spec, or null when the action changes nothing / cannot apply (the
 *  suggestion then degrades to advice-only text). Pure. */
export function applyCopilotAction(spec: StrategySpec, action: CopilotAction): StrategySpec | null {
  const s: StrategySpec = JSON.parse(JSON.stringify(spec));
  switch (action.kind) {
    case 'set_stop_loss_pips':
      if (s.risk.stopLossPips === action.pips) return null;
      s.risk = { ...s.risk, stopLossPips: action.pips };
      return s;
    case 'set_take_profit_pips':
      if (s.risk.takeProfitPips === action.pips) return null;
      s.risk = { ...s.risk, takeProfitPips: action.pips };
      return s;
    case 'set_stop_loss_atr': {
      const hadAtr = s.indicators.some((i) => i.kind === 'ATR');
      if (hadAtr && s.risk.stopLossAtrMult === action.mult) return null;
      if (!hadAtr) {
        if (s.indicators.length >= 10) return null;
        s.indicators = [...s.indicators, withIndicator(s, 'ATR', { period: 14 })];
      }
      s.risk = { ...s.risk, stopLossAtrMult: action.mult };
      return s;
    }
    case 'add_indicator': {
      if (s.indicators.some((i) => i.kind === action.indicator)) return null;
      if (s.indicators.length >= 10) return null;
      s.indicators = [...s.indicators, withIndicator(s, action.indicator)];
      return s;
    }
    case 'add_session_filter':
      if (s.sessionFilter) return null;
      s.sessionFilter = { startHourUtc: 7, endHourUtc: 21, daysUtc: [1, 2, 3, 4, 5] };
      return s;
    case 'add_trend_filter': {
      if (s.trendFilter) return null;
      const idx = TF_ORDER.indexOf(s.timeframe);
      if (idx < 0 || idx >= TF_ORDER.length - 1) return null;
      let ema = s.indicators.find((i) => i.kind === 'EMA');
      if (!ema) {
        if (s.indicators.length >= 10) return null;
        ema = withIndicator(s, 'EMA', { period: 50 });
        s.indicators = [...s.indicators, ema];
      }
      const gate = (operator: 'above' | 'below') => ({
        logic: 'AND' as const,
        conditions: [{
          indicatorId: 'price', field: 'price' as const, operator,
          compare: { kind: 'indicator' as const, indicatorId: ema!.id, field: 'value' as const },
        }],
      });
      s.trendFilter = { timeframe: TF_ORDER[idx + 1], longGroup: gate('above'), shortGroup: gate('below') };
      return s;
    }
    case 'set_breakeven':
      if (s.risk.breakevenTriggerPips === action.triggerPips) return null;
      s.risk = {
        ...s.risk,
        breakevenTriggerPips: action.triggerPips,
        breakevenOffsetPips: s.risk.breakevenOffsetPips ?? 0,
      };
      return s;
    case 'set_max_trades_per_day':
      if (s.risk.maxTradesPerDay === action.count) return null;
      s.risk = { ...s.risk, maxTradesPerDay: action.count };
      return s;
    case 'add_logic_pack':
      return applyLogicPack(s, action.pack) ? s : null;
    default:
      return null;
  }
}

const inRange = (x: any, min: number, max: number): number | null =>
  typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max ? x : null;

/** Structural validation of one AI-proposed action. Anything outside
 *  the allowlist, or with numbers outside the sane ranges, is dropped. */
export function sanitizeCopilotAction(raw: any): CopilotAction | null {
  if (!raw || typeof raw !== 'object') return null;
  switch (raw.kind) {
    case 'set_stop_loss_pips': {
      const pips = inRange(raw.pips, 1, 2000);
      return pips == null ? null : { kind: 'set_stop_loss_pips', pips: Math.round(pips) };
    }
    case 'set_take_profit_pips': {
      const pips = inRange(raw.pips, 1, 5000);
      return pips == null ? null : { kind: 'set_take_profit_pips', pips: Math.round(pips) };
    }
    case 'set_stop_loss_atr': {
      const mult = inRange(raw.mult, 0.25, 10);
      return mult == null ? null : { kind: 'set_stop_loss_atr', mult: Math.round(mult * 100) / 100 };
    }
    case 'add_indicator': {
      const ok = INDICATOR_CATALOG.some((c) => c.kind === raw.indicator);
      return ok ? { kind: 'add_indicator', indicator: raw.indicator as IndicatorKind } : null;
    }
    case 'add_session_filter':
      return { kind: 'add_session_filter' };
    case 'add_trend_filter':
      return { kind: 'add_trend_filter' };
    case 'set_breakeven': {
      const t = inRange(raw.triggerPips, 1, 2000);
      return t == null ? null : { kind: 'set_breakeven', triggerPips: Math.round(t) };
    }
    case 'set_max_trades_per_day': {
      const n = inRange(raw.count, 1, 100);
      return n == null ? null : { kind: 'set_max_trades_per_day', count: Math.round(n) };
    }
    case 'add_logic_pack':
      return LOGIC_PACKS.includes(raw.pack) ? { kind: 'add_logic_pack', pack: raw.pack } : null;
    default:
      return null;
  }
}

export interface CopilotSuggestion {
  text: string;
  /** Present only when the edit is concrete, applicable, and leaves a
   *  Studio-valid spec. The client renders an Apply button for it;
   *  without an action the suggestion is advice-only. */
  action?: CopilotAction;
}

/** Parse + vet the model's suggestions against the real draft. */
export function sanitizeCopilotSuggestions(raw: any, spec: StrategySpec): CopilotSuggestion[] {
  const list = Array.isArray(raw) ? raw : Array.isArray(raw?.suggestions) ? raw.suggestions : [];
  const out: CopilotSuggestion[] = [];
  for (const item of list) {
    if (out.length >= 4) break;
    const text = String(item?.text ?? '').trim().slice(0, 300);
    if (!text) continue;
    let action: CopilotAction | undefined;
    if (item?.action != null) {
      const clean = sanitizeCopilotAction(item.action);
      if (clean) {
        const applied = applyCopilotAction(spec, clean);
        if (applied && validateStrategySpec(applied).ok) action = clean;
      }
    }
    out.push(action ? { text, action } : { text });
  }
  return out;
}

export const COPILOT_ACTIONS_BRIEF = `You may attach AT MOST ONE action per suggestion, and only from this list (anything else is discarded):
- {"kind":"set_stop_loss_pips","pips":<1-2000>} — set the stop loss in pips.
- {"kind":"set_take_profit_pips","pips":<1-5000>} — set the take profit in pips.
- {"kind":"set_stop_loss_atr","mult":<0.25-10>} — size the stop as a multiple of ATR (adds an ATR indicator if the draft has none).
- {"kind":"add_indicator","indicator":"<one of the Studio indicator kinds>"} — add an indicator the draft lacks, with standard settings.
- {"kind":"add_session_filter"} — restrict entries to 07:00–21:00 UTC, Mon–Fri.
- {"kind":"add_trend_filter"} — add a higher-timeframe gate: price must be above the EMA on the next timeframe up for longs, below for shorts.
- {"kind":"set_breakeven","triggerPips":<1-2000>} — move the stop to entry after this many pips of profit.
- {"kind":"set_max_trades_per_day","count":<1-100>} — cap daily trades.
- {"kind":"add_logic_pack","pack":"<volume_profile_poc|delta_absorption|vwap_band|smc_sequence|amd|london_macro|gold_aplus|direction_entry>"} — add a Dec 25–26 FX-engine logic pack as a gate: volume_profile_poc (price on the right side of the POC), delta_absorption (POC + VWAP side; footprint proxy, FX volume is tick-volume), vwap_band (VWAP control side + session), smc_sequence (swing/FVG/order-block blocks + imbalance gate), amd (accumulation range break; manipulation leg is a proxy), london_macro (Asia range side + London window; sweep state is a proxy), gold_aplus (EMA bias gate + FVG/OB/swing blocks; checklist proxy, gold only), direction_entry (HTF EMA bias gate + LTF FVG/OB/swing trigger blocks; pair-ladder proxy).
Attach an action ONLY when your suggestion is exactly that edit. Otherwise give the advice as text with no action. When backtest cohorts are provided, ground every suggestion in the exact cohort numbers, name the main loss driver first, and prefer ONE tweak at a time so the re-run proves what changed.`;

// ── Backtest loss diagnosis (deterministic, exact, no AI) ───────────
// ABBA reads the REAL backtest trades the Studio just produced and
// names where the money leaked: side, session (UTC entry hour), exit
// reason, hold length. Counts are exact; cohorts under n=5 are shown
// but never drive a hint, and under 30 trades total the headline says
// the sample is too small to trust any tweak. Hints carry the same
// allowlisted actions, vetted against the draft like AI suggestions.

export interface BacktestTradeInput {
  side: 'long' | 'short';
  entryTime: number; exitTime?: number;
  entryIndex?: number; exitIndex?: number;
  pips: number; pnl: number;
  exitReason: 'take_profit' | 'stop_loss' | 'exit_signal' | 'end';
}

export interface BacktestInput {
  stats: Record<string, number | null>;
  trades: BacktestTradeInput[];
}

const EXIT_REASONS = ['take_profit', 'stop_loss', 'exit_signal', 'end'];

/** Structural validation of a client-sent backtest. Anything malformed
 *  is dropped; trades cap at the 200 the backtest route returns. */
export function sanitizeBacktestInput(raw: any): BacktestInput | null {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.trades)) return null;
  const trades: BacktestTradeInput[] = [];
  for (const t of raw.trades.slice(0, 200)) {
    if (!t || (t.side !== 'long' && t.side !== 'short')) continue;
    if (!EXIT_REASONS.includes(t.exitReason)) continue;
    const entryTime = Number(t.entryTime), pips = Number(t.pips), pnl = Number(t.pnl);
    if (![entryTime, pips, pnl].every(Number.isFinite)) continue;
    trades.push({
      side: t.side, entryTime, pips, pnl, exitReason: t.exitReason,
      exitTime: Number.isFinite(Number(t.exitTime)) ? Number(t.exitTime) : undefined,
      entryIndex: Number.isFinite(Number(t.entryIndex)) ? Number(t.entryIndex) : undefined,
      exitIndex: Number.isFinite(Number(t.exitIndex)) ? Number(t.exitIndex) : undefined,
    });
  }
  const stats: Record<string, number | null> = {};
  if (raw.stats && typeof raw.stats === 'object') {
    for (const k of ['totalTrades', 'wins', 'losses', 'winRate', 'netPnl', 'netPips',
      'profitFactor', 'maxDrawdownPct', 'avgWin', 'avgLoss', 'barsUsed']) {
      const n = Number(raw.stats[k]);
      stats[k] = raw.stats[k] == null || !Number.isFinite(n) ? null : n;
    }
  }
  return { stats, trades };
}

export interface LossCohort {
  label: string; n: number; wins: number; winRate: number;
  netPips: number; avgPips: number;
}

export interface BacktestDiagnosis {
  headline: string;
  sampleNote: string;
  cohorts: LossCohort[];
  hints: CopilotSuggestion[];
}

const cohortOf = (label: string, ts: BacktestTradeInput[]): LossCohort => {
  const wins = ts.filter((t) => t.pnl > 0).length;
  const netPips = ts.reduce((s, t) => s + t.pips, 0);
  return {
    label, n: ts.length, wins,
    winRate: ts.length ? Math.round((wins / ts.length) * 1000) / 10 : 0,
    netPips: Math.round(netPips * 10) / 10,
    avgPips: ts.length ? Math.round((netPips / ts.length) * 10) / 10 : 0,
  };
};

const sessionOf = (entryTime: number): string => {
  const h = new Date(entryTime).getUTCHours();
  return h < 7 ? 'Asia (00–07 UTC)' : h < 13 ? 'London (07–13 UTC)'
    : h < 21 ? 'New York (13–21 UTC)' : 'Overnight (21–24 UTC)';
};

export function diagnoseBacktest(spec: StrategySpec, bt: BacktestInput): BacktestDiagnosis {
  const trades = bt.trades;
  const n = trades.length;
  const wins = trades.filter((t) => t.pnl > 0);
  const losses = trades.filter((t) => t.pnl <= 0);
  const netPips = trades.reduce((s, t) => s + t.pips, 0);
  const avgWinPips = wins.length ? wins.reduce((s, t) => s + t.pips, 0) / wins.length : 0;
  const avgLossPips = losses.length ? Math.abs(losses.reduce((s, t) => s + t.pips, 0) / losses.length) : 0;

  const cohorts: LossCohort[] = [];
  const add = (label: string, ts: BacktestTradeInput[]) => { if (ts.length) cohorts.push(cohortOf(label, ts)); };
  add('Longs', trades.filter((t) => t.side === 'long'));
  add('Shorts', trades.filter((t) => t.side === 'short'));
  for (const s of ['Asia (00–07 UTC)', 'London (07–13 UTC)', 'New York (13–21 UTC)', 'Overnight (21–24 UTC)']) {
    add(s, trades.filter((t) => sessionOf(t.entryTime) === s));
  }
  for (const r of EXIT_REASONS) add(`Exit: ${r.replace('_', ' ')}`, trades.filter((t) => t.exitReason === r));
  const hold = (t: BacktestTradeInput) =>
    t.entryIndex != null && t.exitIndex != null ? t.exitIndex - t.entryIndex : null;
  add('Held ≤2 bars', trades.filter((t) => { const h = hold(t); return h != null && h <= 2; }));
  add('Held >10 bars', trades.filter((t) => { const h = hold(t); return h != null && h > 10; }));

  const sampleNote = n === 0 ? 'No trades fired — the rules never triggered on these bars. Loosen one condition or widen the window before judging anything.'
    : n < 30 ? `Only ${n} trades — too small to trust a tweak. Treat every hint below as a question for a bigger sample, not a verdict.`
    : n < 50 ? `${n} trades — readable, not proven. The proof bar is 50 closes, then 50 fresh forward closes.`
    : `${n} trades — past the 50-close screen sample. Still backtest, not forward proof.`;

  const worst = cohorts.filter((c) => c.n >= 5).sort((a, b) => a.netPips - b.netPips)[0];
  const headline = n === 0 ? 'Backtest fired zero trades.'
    : `Net ${netPips >= 0 ? '+' : ''}${netPips.toFixed(1)} pips over ${n} trades (${wins.length}W/${losses.length}L, avg win +${avgWinPips.toFixed(1)} vs avg loss −${avgLossPips.toFixed(1)} pips).`
      + (worst && worst.netPips < 0 ? ` Biggest leak: ${worst.label} — ${worst.n} trades, ${worst.winRate}% wins, ${worst.netPips.toFixed(1)} pips.` : ' No cohort of 5+ trades is net negative.');

  const rawHints: CopilotSuggestion[] = [];
  const slExits = trades.filter((t) => t.exitReason === 'stop_loss');
  const tpExits = trades.filter((t) => t.exitReason === 'take_profit');
  const has = (k: IndicatorKind) => spec.indicators.some((i) => i.kind === k);

  if (n >= 10 && losses.length && slExits.length / losses.length >= 0.6) {
    rawHints.push({
      text: `${slExits.length} of ${losses.length} losses died at the stop — entries are getting run over or the stop sits inside normal noise. Try an ATR-sized stop (breathes with volatility), re-run, and compare the same cohort.`,
      action: { kind: 'set_stop_loss_atr', mult: 1.5 },
    });
  }
  if (n >= 10 && avgLossPips > 0 && avgWinPips > 0 && avgLossPips >= avgWinPips * 1.5) {
    const sl = spec.risk.stopLossPips;
    rawHints.push({
      text: `Average loss (−${avgLossPips.toFixed(1)} pips) is ${(avgLossPips / avgWinPips).toFixed(1)}× the average win (+${avgWinPips.toFixed(1)}). At this win rate the math cannot pay — widen the target toward 2× the stop or bank breakeven earlier, one change at a time.`,
      action: sl ? { kind: 'set_take_profit_pips', pips: Math.round(sl * 2) } : { kind: 'set_breakeven', triggerPips: 25 },
    });
  }
  for (const side of ['long', 'short'] as const) {
    const c = cohortOf(side, trades.filter((t) => t.side === side));
    if (c.n >= 10 && c.netPips < 0 && c.winRate < 35) {
      rawHints.push({
        text: `${side === 'long' ? 'Longs' : 'Shorts'} are the leak: ${c.n} trades, ${c.winRate}% wins, ${c.netPips.toFixed(1)} pips. That side is fighting the bigger move — a higher-timeframe trend gate is the first test.`,
        action: spec.trendFilter ? { kind: 'add_logic_pack', pack: 'volume_profile_poc' } : { kind: 'add_trend_filter' },
      });
      break;
    }
  }
  const grossLossPips = Math.abs(losses.reduce((s, t) => s + Math.min(t.pips, 0), 0));
  const worstSession = cohorts
    .filter((c) => /UTC\)$/.test(c.label) && c.n >= 10 && c.netPips < 0)
    .sort((a, b) => a.netPips - b.netPips)[0];
  if (worstSession && grossLossPips > 0 && Math.abs(worstSession.netPips) >= grossLossPips * 0.5 && !spec.sessionFilter) {
    rawHints.push({
      text: `${worstSession.label} entries lost ${worstSession.netPips.toFixed(1)} pips over ${worstSession.n} trades — over half the damage in one session. Restrict entries to the liquid window and re-run.`,
      action: { kind: 'add_session_filter' },
    });
  }
  if (n >= 10 && tpExits.length === 0 && wins.length > 0) {
    rawHints.push({
      text: `No trade ever reached take-profit (${wins.length} wins all exited another way) — the target may sit beyond what this market gives. A breakeven lock protects the wins that do run.`,
      action: { kind: 'set_breakeven', triggerPips: 25 },
    });
  }
  const dd = bt.stats.maxDrawdownPct;
  if (dd != null && dd >= 15 && (spec.risk.maxTradesPerDay == null || spec.risk.maxTradesPerDay > 2)) {
    rawHints.push({
      text: `Max drawdown hit ${dd.toFixed(1)}% — the strategy can bleed in clusters. Cap it at 2 trades a day while you test, so one bad session cannot stack losses.`,
      action: { kind: 'set_max_trades_per_day', count: 2 },
    });
  }
  // Missing Dec 25–26 logic — only when the draft truly lacks it.
  if (!has('VOLUME_PROFILE')) {
    rawHints.push({
      text: 'No volume-profile logic in this draft: entries fire with no read on where volume actually traded (POC/value area). Add the POC side gate and re-run — FX volume is tick-volume, a proxy, so judge it by the cohort change, not the label.',
      action: { kind: 'add_logic_pack', pack: 'volume_profile_poc' },
    });
  } else if (!has('VWAP')) {
    rawHints.push({
      text: 'Volume profile is in, VWAP is not: no read on who controls today. Add the VWAP control-side gate (delta-absorption proxy with the POC) and compare.',
      action: { kind: 'add_logic_pack', pack: 'delta_absorption' },
    });
  }
  if (!has('FVG') && !has('ORDER_BLOCK')) {
    rawHints.push({
      text: 'No SMC sequence blocks (swing / FVG / order block): entries have no sweep→structure→retest context. Add the SMC pack, then sequence the blocks in the builder.',
      action: { kind: 'add_logic_pack', pack: 'smc_sequence' },
    });
  }
  if (/XAU|GOLD/i.test(spec.symbol) && !has('FVG')) {
    rawHints.push({
      text: 'Gold draft without the A+ sequence blocks. Add the gold A+ proxy pack (EMA bias + FVG/OB/swing) — the full 10-item scorer stays in the engine, this is the backtestable starting gate.',
      action: { kind: 'add_logic_pack', pack: 'gold_aplus' },
    });
  }

  // Vet every hint action against the real draft, same as AI output.
  const hints = sanitizeCopilotSuggestions(rawHints, spec);
  return { headline, sampleNote, cohorts, hints };
}

/** One explicit, user-tapped review of a draft. Same AI client ABBA
 *  chat uses (getUniversalAIClientForUser via the route). Never called
 *  on draft changes — only from the Ask button. When a backtest is
 *  supplied, the deterministic diagnosis rides along and grounds the
 *  AI prompt in the exact loss cohorts. */
export async function reviewStrategyDraft(
  ai: { client: any; model: string },
  spec: StrategySpec,
  findings: string[],
  backtest?: BacktestInput | null,
): Promise<{ suggestions: CopilotSuggestion[]; diagnosis: BacktestDiagnosis | null }> {
  const summary = describeStrategySpec(spec);
  const lines = [
    `Strategy: ${summary.name} — ${summary.market}`,
    ...summary.entryLong.map((l) => `Long entry: ${l}`),
    ...summary.entryShort.map((l) => `Short entry: ${l}`),
    ...summary.exitLines.map((l) => `Exit: ${l}`),
    ...summary.risk.map((l) => `Risk: ${l}`),
    ...summary.filters.map((l) => `Filter: ${l}`),
  ];
  const eduNotes = spec.indicators
    .map((i) => INDICATOR_CATALOG.find((c) => c.kind === i.kind)?.education)
    .filter(Boolean)
    .map((e) => `${e!.plainName}: known weakness — ${e!.whyItFails}`)
    .join('\n');
  const diagnosis = backtest ? diagnoseBacktest(spec, backtest) : null;
  const btLines = diagnosis
    ? `\n\nBACKTEST LOSS DIAGNOSIS (deterministic, exact):\n${diagnosis.headline}\n${diagnosis.sampleNote}\n`
      + diagnosis.cohorts.map((c) => `${c.label}: n=${c.n}, wins ${c.winRate}%, net ${c.netPips} pips, avg ${c.avgPips} pips`).join('\n')
      + `\nDeterministic hints already shown to the trader (do not repeat them; add what they miss):\n`
      + (diagnosis.hints.map((h) => `- ${h.text}`).join('\n') || '(none)')
    : '';
  const r = await ai.client.chat.completions.create({
    model: ai.model, temperature: 0.2, max_tokens: 1200,
    messages: [
      {
        role: 'system',
        content: `You are ABBA, the trading co-pilot inside the Strategy Builder Hub, reviewing a draft strategy the trader is building. Give AT MOST 4 short, concrete suggestions (one or two sentences each) that would make THIS draft better built — tighter risk, a missing filter, a contradiction fixed, a block that pairs well. Ground every suggestion in the draft and the deterministic health findings provided. Refer to blocks by their plain names. NEVER promise or imply the strategy will make money, never quote win rates or expected returns, and never tell the trader to deploy or trade it live — the backtest and the Shadow record are the proof, say so when relevant. Reply with JSON only: {"suggestions":[{"text":"...","action":{...} | null}]}.
${COPILOT_ACTIONS_BRIEF}`,
      },
      {
        role: 'user',
        content: `THE DRAFT:\n${lines.join('\n')}\n\nDETERMINISTIC HEALTH FINDINGS:\n${findings.length ? findings.join('\n') : '(none)'}${btLines}\n\nWHAT EACH BLOCK IS KNOWN TO DO WRONG:\n${eduNotes || '(no indicators)'}`,
      },
    ],
  });
  const raw = String(r.choices[0]?.message?.content || '');
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) return { suggestions: [], diagnosis };
  try {
    return { suggestions: sanitizeCopilotSuggestions(JSON.parse(m[0]), spec), diagnosis };
  } catch {
    return { suggestions: [], diagnosis };
  }
}
