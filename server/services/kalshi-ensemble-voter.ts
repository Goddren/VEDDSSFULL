// Kalshi perp ensemble voter (2027-01-01, Chris's ask): one shadow
// strategy that hears EVERY lane strategy's signal for a pair — TOP
// opt_momentum, momentum_15m, volume_profile(_15m), ORB, order_flow,
// breakout, funding_fade, structure, ICT/FX ports, composite — plus
// stamp legs (HTF direction, volume-profile position, sentiment/news
// brief when a feed read exists, else honest unknown = no vote), and
// picks the best option per pair/direction by weighted vote.
//
// Weights come from each strategy's GRADED record only: insufficient
// sample (<30 closes) = low weight, proven-losing = lowest, proven
// positive scales up. No invented edge: a strategy with no record
// whispers, it never shouts. Deterministic voter — zero AI calls, so
// the $3.50/day AI pool is untouched; the existing AI judge still
// scores shadow fail-open exactly as before.
//
// Own strategy key `ensemble_voter`, own record/cohorts graded vs TOP,
// floors cell 30 / arm 50, per pair + total. Entries flow through the
// lane's existing machinery/gates/clone dedupe. Shadow/paper only: no
// live switch, no gate loosening, 88/TOP/15m untouched, Polymarket
// stopped. Kill switch: KALSHI_ENSEMBLE_VOTER=off.

export const ENSEMBLE_STRATEGY = 'ensemble_voter';
export const ENSEMBLE_FLOORS = { cell: 30, arm: 50 } as const;
export const ensembleVoterEnabled = () => process.env.KALSHI_ENSEMBLE_VOTER !== 'off';

export function ensembleMaxPerStrategy(): number {
  const n = Number(process.env.KALSHI_ENSEMBLE_MAX_PER_STRATEGY ?? 10);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 10;
}

export interface VoterSignal { strategy: string; direction: 'long' | 'short'; score: number | null }
export interface StrategyRecord { closes: number; avgR: number | null; winRate: number | null }

/**
 * Vote weight from the graded record. Insufficient sample whispers
 * (0.25), cell-floor sample speaks (0.5), arm-floor sample is weighed
 * by proof: avgR <= -0.2 → 0.1 (proven losing, near-muted), avgR >=
 * +0.2 with >=40% wins → 1.5 (clears the live bar on paper), linear
 * between. Unknown record = insufficient. Pure.
 */
export function ensembleWeight(rec: StrategyRecord | undefined): number {
  if (!rec || rec.closes < ENSEMBLE_FLOORS.cell) return 0.25;
  if (rec.closes < ENSEMBLE_FLOORS.arm) return 0.5;
  const avgR = rec.avgR ?? 0;
  if (avgR <= -0.2) return 0.1;
  if (avgR >= 0.2 && (rec.winRate ?? 0) >= 0.4) return 1.5;
  // -0.2..+0.2 maps 0.3..1.0
  return Math.round((0.3 + ((avgR + 0.2) / 0.4) * 0.7) * 100) / 100;
}

export interface StampLeg { name: string; direction: 'long' | 'short' | null; weight: number }
export interface EnsembleVote {
  strategy: typeof ENSEMBLE_STRATEGY;
  direction: 'long' | 'short';
  /** 55..90, from weighted agreement share — capped so constituents
   *  with a stronger own score still claim slots first. */
  score: number;
  longWeight: number;
  shortWeight: number;
  voters: Array<{ strategy: string; direction: string; weight: number }>;
  stampLegs: StampLeg[];
  /** news/macro read: 'unknown_no_feed_read' when no brief — never invented */
  news: string;
}

/**
 * Weighted vote over one pair's signals. Fires only on real agreement:
 * >=3 distinct strategy voters on the winning side (composite excluded
 * — it is already a blend, counting it would double-count its inputs),
 * winning weighted share >= 60%, and winning weight >= 0.75 (three
 * whispering insufficient strategies alone cannot fire it without a
 * stamp leg agreeing). Stamp legs (HTF, VP position, sentiment) add
 * small weight either way; unknown stamps vote for nobody. Pure.
 */
export function ensembleVote(
  signals: VoterSignal[],
  records: Map<string, StrategyRecord>,
  stampLegs: StampLeg[] = [],
  news = 'unknown_no_feed_read',
): EnsembleVote | null {
  const voters = signals
    .filter((s) => s.strategy !== 'composite_autonomous' && s.strategy !== ENSEMBLE_STRATEGY)
    .map((s) => ({
      strategy: s.strategy,
      direction: s.direction,
      // score confidence scales the vote 0.7..1.0; unscored = 0.85
      weight: Math.round(ensembleWeight(records.get(s.strategy)) *
        (s.score == null ? 0.85 : 0.7 + 0.3 * Math.min(1, Math.max(0, (s.score - 50) / 50))) * 1000) / 1000,
    }));
  let longW = 0, shortW = 0, longN = 0, shortN = 0;
  for (const v of voters) {
    if (v.direction === 'long') { longW += v.weight; longN++; } else { shortW += v.weight; shortN++; }
  }
  for (const leg of stampLegs) {
    if (leg.direction === 'long') longW += leg.weight;
    else if (leg.direction === 'short') shortW += leg.weight;
  }
  const total = longW + shortW;
  if (!(total > 0)) return null;
  const direction = longW > shortW ? 'long' : shortW > longW ? 'short' : null;
  if (!direction) return null;
  const winW = direction === 'long' ? longW : shortW;
  const winN = direction === 'long' ? longN : shortN;
  const share = winW / total;
  if (winN < 3 || share < 0.6 || winW < 0.75) return null;
  const score = Math.round(Math.max(55, Math.min(90, 55 + (share - 0.6) * 87.5)));
  return {
    strategy: ENSEMBLE_STRATEGY, direction, score,
    longWeight: Math.round(longW * 1000) / 1000,
    shortWeight: Math.round(shortW * 1000) / 1000,
    voters, stampLegs, news,
  };
}

export interface ClosedEnsembleRow { strategy: string; ticker: string; rMultiple: number | null; returnPct: number | null }
export interface EnsembleGrade {
  pair: string; closes: number; avgR: number | null; winRate: number | null;
  toCell: number; toArm: number; rShortOfBar: number | null;
  /** avgR minus TOP (opt_momentum) avgR on the same rows; null until both have closes */
  deltaVsTop: number | null;
}

function grade(pair: string, rows: ClosedEnsembleRow[], topAvgR: number | null): EnsembleGrade {
  const rs = rows.map((r) => r.rMultiple).filter((r): r is number => r != null && Number.isFinite(r));
  const avgR = rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null;
  return {
    pair, closes: rows.length, avgR,
    winRate: rows.length ? rows.filter((r) => (r.returnPct ?? 0) > 0).length / rows.length : null,
    toCell: Math.max(0, ENSEMBLE_FLOORS.cell - rows.length),
    toArm: Math.max(0, ENSEMBLE_FLOORS.arm - rows.length),
    rShortOfBar: avgR == null ? null : Math.max(0, 0.2 - avgR),
    deltaVsTop: avgR == null || topAvgR == null ? null : Math.round((avgR - topAvgR) * 1000) / 1000,
  };
}

/** Per-pair + total grading for the voter, delta vs TOP. Pure. */
export function summarizeEnsemble(rows: ClosedEnsembleRow[]): { total: EnsembleGrade; perPair: EnsembleGrade[] } {
  const topRs = rows.filter((r) => r.strategy === 'opt_momentum')
    .map((r) => r.rMultiple).filter((r): r is number => r != null && Number.isFinite(r));
  const topAvgR = topRs.length ? topRs.reduce((a, b) => a + b, 0) / topRs.length : null;
  const mine = rows.filter((r) => r.strategy === ENSEMBLE_STRATEGY);
  const byPair = new Map<string, ClosedEnsembleRow[]>();
  for (const r of mine) (byPair.get(r.ticker) ?? byPair.set(r.ticker, []).get(r.ticker)!).push(r);
  return {
    total: grade('ALL', mine, topAvgR),
    perPair: Array.from(byPair.entries()).map(([p, rs]) => grade(p, rs, topAvgR))
      .sort((a, b) => b.closes - a.closes),
  };
}

export function ensembleHealth() {
  return {
    enabled: ensembleVoterEnabled(),
    strategy: ENSEMBLE_STRATEGY,
    hears: 'every lane strategy signal per pair (TOP, 15m lanes, VP, ORB, order flow, breakout, funding, structure, ICT/FX ports) + HTF/VP/sentiment stamp legs; news unknown when no brief read',
    vote: 'weighted by graded record (insufficient 0.25, cell 0.5, proven-losing 0.1, bar-clearing 1.5); fires on >=3 voters, >=60% weighted share, win weight >=0.75',
    maxPerStrategy: ensembleMaxPerStrategy(),
    floors: { ...ENSEMBLE_FLOORS },
    note: 'Deterministic voter, zero AI calls (pool untouched). Shadow/paper only, same guards/clone dedupe, no live switch, 88/TOP/15m untouched, Polymarket stopped. Kill: KALSHI_ENSEMBLE_VOTER=off.',
  };
}
