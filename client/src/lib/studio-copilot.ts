/**
 * Studio co-pilot actions — client mirror of the server allowlist
 * (server/services/studio-copilot.ts). The server vets every action
 * ABBA proposes against the real draft; this mirror is what the Apply
 * button runs, on the user's click only, to edit the LOCAL draft.
 * ABBA never calls this itself: no auto-edit, no save, no deploy.
 * Parity between the two implementations is pinned by
 * scripts/check-strategy-builder-hub.ts.
 */
import type { StrategySpec, IndicatorKind, IndicatorConfig } from './strategy-spec';
import { INDICATOR_DEFAULTS } from './strategy-spec';
import { BLOCK_EDUCATION } from './block-education';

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

const TF_ORDER: StrategySpec['timeframe'][] = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1'];

function uniqueIndicatorId(spec: StrategySpec, kind: IndicatorKind): string {
  let n = 1;
  let id = `${kind.toLowerCase()}${n}`;
  while (spec.indicators.some((i) => i.id === id)) { n++; id = `${kind.toLowerCase()}${n}`; }
  return id;
}

function withIndicator(spec: StrategySpec, kind: IndicatorKind, extra?: Partial<IndicatorConfig>): IndicatorConfig {
  return { id: uniqueIndicatorId(spec, kind), kind, ...INDICATOR_DEFAULTS[kind], ...extra };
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

/** Apply one allowlisted action to a copy of the draft. Returns the new
 *  spec, or null when the action changes nothing / cannot apply. */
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

/** The Apply button's label — exactly what will change, in plain words. */
export function describeCopilotAction(action: CopilotAction): string {
  switch (action.kind) {
    case 'set_stop_loss_pips': return `Set stop loss to ${action.pips} pips`;
    case 'set_take_profit_pips': return `Set take profit to ${action.pips} pips`;
    case 'set_stop_loss_atr': return `Size the stop at ${action.mult}× ATR`;
    case 'add_indicator': return `Add ${BLOCK_EDUCATION[action.indicator]?.plainName ?? action.indicator}`;
    case 'add_session_filter': return 'Add session filter (07:00–21:00 UTC, Mon–Fri)';
    case 'add_trend_filter': return 'Add a higher-timeframe trend filter';
    case 'set_breakeven': return `Move stop to breakeven after +${action.triggerPips} pips`;
    case 'set_max_trades_per_day': return `Cap at ${action.count} trades per day`;
    case 'add_logic_pack': return LOGIC_PACK_LABELS[action.pack];
    default: return 'Apply suggestion';
  }
}

export const LOGIC_PACK_LABELS: Record<LogicPack, string> = {
  volume_profile_poc: 'Add Volume Profile POC gate',
  delta_absorption: 'Add Delta Absorption gate (POC + VWAP proxy)',
  vwap_band: 'Add VWAP control-side gate',
  smc_sequence: 'Add SMC sequence pack (swing/FVG/order block)',
  amd: 'Add AMD pack (accumulation range break, proxy)',
  london_macro: 'Add London Macro pack (Asia range + London window, proxy)',
  gold_aplus: 'Add Gold A+ pack (bias + FVG/OB/swing, proxy)',
  direction_entry: 'Add Direction/Entry pack (HTF bias + LTF trigger blocks, proxy)',
};

export const LOGIC_PACK_BLURBS: Record<LogicPack, string> = {
  volume_profile_poc: 'Longs only above the POC, shorts only below — where volume actually traded. FX volume is tick-volume (proxy).',
  delta_absorption: 'POC side + VWAP side. No footprint in the builder, so this is the honest absorption proxy.',
  vwap_band: 'Trade only on the VWAP control side, liquid session only.',
  smc_sequence: 'Swing + FVG + order-block blocks with an imbalance gate — sequence sweep → BOS/CHoCH → retest in the builder.',
  amd: 'Accumulation = first London hour range, distribution = range break. Manipulation leg is a proxy, not sequenced.',
  london_macro: 'Asia range side + London window. Sweep→NY-bias state stays engine-side; this is the mechanical proxy.',
  gold_aplus: 'EMA bias gate + FVG/order-block/swing blocks for the A+ sequence. Full 10-item scorer stays engine-side.',
  direction_entry: 'Big timeframe picks direction (EMA bias gate), small timeframe picks entry (FVG/order-block/swing trigger blocks). Pair ladder D1->H1/H4->M15/H1->M5/M15->M1 and ordered sequence stamp stay engine-side; countertrend bounce is pullback timing, not a reversal.',
};

/** Proof monitor — guards, stamp packs, backtest grade, and the exact
 *  trades/ETA left until the live bar. Deterministic, client-side, from
 *  the draft + its real backtest only. The bar is the house proof gate:
 *  50-close screen (avg ≥ +0.2R, wins ≥ 40%) then 50 fresh forward
 *  closes, then the owner's tap. Backtest grade is a label for THIS
 *  replay, never Win-Mind and never proof of edge. */
export interface ProofMonitor {
  guards: Array<{ label: string; present: boolean }>;
  stamps: Array<{ label: string; present: boolean }>;
  grade: string;
  gradeWhy: string;
  trades: number;
  screenRemaining: number;
  forwardRemaining: number;
  totalTradesUntilLive: number;
  avgR: number | null;
  winRate: number | null;
  etaDays: number | null;
  nextBar: string;
}

export function proofMonitor(spec: StrategySpec, backtest?: any | null): ProofMonitor {
  const has = (k: IndicatorKind) => spec.indicators.some((i) => i.kind === k);
  const guards = [
    { label: 'Stop loss', present: spec.risk.stopLossPips != null || spec.risk.stopLossAtrMult != null },
    { label: 'Take profit', present: spec.risk.takeProfitPips != null || spec.risk.takeProfitAtrMult != null },
    { label: 'Session filter', present: !!spec.sessionFilter },
    { label: 'HTF trend gate', present: !!spec.trendFilter },
    { label: 'Breakeven lock', present: spec.risk.breakevenTriggerPips != null },
    { label: 'Max trades/day cap', present: spec.risk.maxTradesPerDay != null },
  ];
  const stamps = [
    { label: 'Volume Profile POC', present: has('VOLUME_PROFILE') },
    { label: 'Delta absorption (proxy)', present: has('VOLUME_PROFILE') && has('VWAP') },
    { label: 'VWAP band', present: has('VWAP') },
    { label: 'SMC sequence blocks', present: has('SWINGS') && has('FVG') && has('ORDER_BLOCK') },
    { label: 'AMD / London range', present: has('ORB') },
    { label: 'Gold A+ blocks', present: has('EMA') && has('FVG') && has('ORDER_BLOCK') },
  ];

  const tradesArr: any[] = Array.isArray(backtest?.trades) ? backtest.trades : [];
  const n = Number(backtest?.stats?.totalTrades ?? tradesArr.length) || 0;
  const winRate = backtest?.stats?.winRate != null ? Number(backtest.stats.winRate) : null;
  const netPips = backtest?.stats?.netPips != null ? Number(backtest.stats.netPips)
    : tradesArr.reduce((s, t) => s + (Number(t.pips) || 0), 0);
  const stop = spec.risk.stopLossPips ?? null;
  const avgR = n > 0 && stop ? Math.round(((netPips / n) / stop) * 1000) / 1000 : null;
  const pf = backtest?.stats?.profitFactor != null ? Number(backtest.stats.profitFactor) : null;
  const dd = backtest?.stats?.maxDrawdownPct != null ? Number(backtest.stats.maxDrawdownPct) : null;

  const screenRemaining = Math.max(0, 50 - n);
  const forwardRemaining = 50;
  const totalTradesUntilLive = screenRemaining + forwardRemaining;

  let grade = '—';
  let gradeWhy = 'Run a backtest — grade, trades-until-live and ETA read from its real trades.';
  if (backtest && n > 0) {
    const checks = [
      n >= 50,
      netPips > 0,
      pf != null && pf >= 1.2,
      winRate != null && winRate >= 40,
      dd != null && dd < 15,
      avgR != null && avgR >= 0.2,
    ];
    const score = checks.filter(Boolean).length;
    grade = score >= 5 ? 'A' : score === 4 ? 'B' : score === 3 ? 'C' : score === 2 ? 'D' : 'F';
    gradeWhy = `Backtest grade only (${score}/6: sample, net+, PF≥1.2, wins≥40%, DD<15%, avgR≥+0.2). Forward record decides live.`;
  } else if (backtest) {
    grade = 'F';
    gradeWhy = 'Backtest fired zero trades — nothing to grade yet.';
  }

  let etaDays: number | null = null;
  if (tradesArr.length >= 5) {
    const times = tradesArr.map((t) => Number(t.entryTime)).filter(Number.isFinite);
    if (times.length >= 5) {
      const spanDays = Math.max(1, (Math.max(...times) - Math.min(...times)) / 86400000);
      const rate = times.length / spanDays;
      if (rate > 0) etaDays = Math.ceil(totalTradesUntilLive / rate);
    }
  }

  const nextBar = !backtest || n === 0
    ? 'Next bar: fire trades in backtest, then 50-close screen.'
    : screenRemaining > 0
      ? `Next bar: ${screenRemaining} more closes to the 50 screen (avg ≥ +0.2R, wins ≥ 40%), then 50 fresh forward closes, then your live tap.`
      : 'Screen sample reached in backtest — next bar is 50 fresh forward (shadow) closes at the same floors, then your live tap.';

  return {
    guards, stamps, grade, gradeWhy, trades: n,
    screenRemaining, forwardRemaining, totalTradesUntilLive,
    avgR, winRate, etaDays, nextBar,
  };
}
