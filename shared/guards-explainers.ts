// Guards & Trails explainer scripts (Dec 29, 2026, Chris request).
// One canonical source: client captions/animation AND server G-voice
// narration read these exact scenes, so what user sees is what G says.
// Street plain, hard words defined where they sit, zero explained,
// proof defined. Education only — no gate/stamp/live logic here.

export type GuardEngine = "fx" | "kalshi_perp" | "sol" | "crypto";
export type GuardReading = "protecting" | "unknown" | "choking";

export interface GuardExplainerScene { caption: string; visual: string }
export interface GuardExplainer {
  id: string;
  title: string;
  engines: GuardEngine[];
  reading: GuardReading;
  scenes: GuardExplainerScene[];
}

const ALL: GuardEngine[] = ["fx", "kalshi_perp", "sol", "crypto"];

export const GUARD_EXPLAINERS: GuardExplainer[] = [
  {
    id: "candidate-stamps", title: "Candidate Stamps", engines: ALL, reading: "unknown",
    scenes: [
      { caption: "Every trade idea gets stamped at birth, before the bouncer decides.", visual: "stamp" },
      { caption: "The stamp writes the pair, direction, session, and whether timeframes agree.", visual: "ticket" },
      { caption: "Entered and blocked both get graded later, so no side hides.", visual: "scales" },
      { caption: "Zero known means tape just started, not that the section is dead.", visual: "zero" },
      { caption: "Proof is fifty graded closes, plus zero point two R average, forty percent wins.", visual: "bar" },
    ],
  },
  {
    id: "blueprint", title: "Lesson 9 Blueprint", engines: ALL, reading: "unknown",
    scenes: [
      { caption: "Born on paper first. No paper, no trade. That is the blueprint rule.", visual: "blueprint" },
      { caption: "Every candidate writes market, timeframe, and the exact trigger before any click.", visual: "ticket" },
      { caption: "Entry, stop, and target written down, small same size, cost counted up front.", visual: "checklist" },
      { caption: "Shadow tape logs every try, entered and blocked, so feelings can't hide.", visual: "stamp" },
      { caption: "Complete blueprints grade against incomplete ones. Proof is thirty graded per cell, fifty per arm.", visual: "scales" },
    ],
  },
  {
    id: "smc-mtf-ab", title: "SMC + MTF A/B Grader", engines: ["fx"], reading: "choking",
    scenes: [
      { caption: "Two bouncers stack on FX: SMC structure veto and MTF timeframe disagreement.", visual: "split" },
      { caption: "Same candidates grade four ways: current gates, each bouncer stamp-only, both stamp-only.", visual: "scales" },
      { caption: "Stamp-only means bouncer watches and writes, never turns the trade away in that arm.", visual: "stamp" },
      { caption: "Freed trades show winners stolen or losers stopped, by score, timeframe, and SMC read.", visual: "ticket" },
      { caption: "Proof is fifty graded per arm, thirty per cell. No gate loosens on this panel alone.", visual: "bar" },
    ],
  },
  {
    id: "asian-shadow", title: "Asian Shadow", engines: ["fx"], reading: "unknown",
    scenes: [
      { caption: "Asian session runs six at night to one in the morning, Central time.", visual: "moon" },
      { caption: "Only yen, Aussie dollar, and gold get studied. Euro and pound sit out.", visual: "pairs" },
      { caption: "Shadow means practice tape. No real money, no live prop trade.", visual: "shadow" },
      { caption: "Zero in daytime is normal. The window ain't open yet.", visual: "clock" },
      { caption: "Fifty graded closes decide if Asian earns a real look.", visual: "bar" },
    ],
  },
  {
    id: "watchdog", title: "Watchdog Split", engines: ["fx"], reading: "choking",
    scenes: [
      { caption: "Watchdog splits real blocks from warnings that never stopped nothing.", visual: "dog" },
      { caption: "A block turns a trade away. A warning just writes a note.", visual: "split" },
      { caption: "Thin data means not enough info, so the brain refuses to guess.", visual: "thin" },
      { caption: "Zero clean confirms means the AI never fully blessed a trade yet.", visual: "zero" },
      { caption: "Proof is blocks stopping losers, not choking winners.", visual: "scales" },
    ],
  },
  {
    id: "ruler", title: "Ruler Audit", engines: ["fx", "kalshi_perp"], reading: "unknown",
    scenes: [
      { caption: "Ruler measures the brain against outside logic, like a report card.", visual: "ruler" },
      { caption: "Regime means market mood: trending, ranging, or wild.", visual: "mood" },
      { caption: "Grade separation asks: do A trades really beat C trades?", visual: "grades" },
      { caption: "Cells under thirty trades are thin. Thin means don't trust it yet.", visual: "thin" },
      { caption: "Proof is A beating C by zero point two R or more.", visual: "bar" },
    ],
  },
  {
    id: "gold-aplus", title: "Gold A+ Checklist", engines: ["fx"], reading: "unknown",
    scenes: [
      { caption: "Gold only trades A plus when ten checklist items line up in order.", visual: "checklist" },
      { caption: "Sweep means price grabs stops past a level, then snaps back.", visual: "sweep" },
      { caption: "Shift means small timeframe flips direction after the grab.", visual: "flip" },
      { caption: "Zero A plus means no gold setup passed every item yet.", visual: "zero" },
      { caption: "Proof is A plus closes beating the rest over fifty trades.", visual: "bar" },
    ],
  },
  {
    id: "london-macro", title: "London Macro", engines: ["fx"], reading: "unknown",
    scenes: [
      { caption: "London Macro watches set clock windows when big money moves.", visual: "clock" },
      { caption: "Asia high and low mark the overnight ceiling and floor.", visual: "levels" },
      { caption: "Sweep of that ceiling or floor can set New York bias. Bias means lean.", visual: "sweep" },
      { caption: "Zero means no sweep stamped in the window yet.", visual: "zero" },
      { caption: "Proof is sweep days beating no-sweep days over fifty closes.", visual: "scales" },
    ],
  },
  {
    id: "volume-delta", title: "Volume + Delta", engines: ALL, reading: "unknown",
    scenes: [
      { caption: "Volume tells where trading happened. Delta tells who pushed harder.", visual: "volume" },
      { caption: "Point of control is the price where most trading piled up.", visual: "poc" },
      { caption: "Absorption means big orders soak up pushes and price stops moving.", visual: "sponge" },
      { caption: "FX volume is a proxy, an estimate, labeled that way. Zero known means nothing stamped yet.", visual: "proxy" },
      { caption: "Proof is absorption spots holding over fifty graded closes.", visual: "bar" },
    ],
  },
  {
    id: "lvn-gamma-tpo", title: "LVN / Gamma / TPO", engines: ALL, reading: "unknown",
    scenes: [
      { caption: "Low volume node is a thin shelf price slides through fast.", visual: "shelf" },
      { caption: "High volume node is a thick shelf price respects and stalls.", visual: "shelf-thick" },
      { caption: "Gamma reads unknown. No dealer feed, so we never invent it.", visual: "unknown" },
      { caption: "TPO counts time at price. Stacked zone means where, who, time agree.", visual: "stack" },
      { caption: "Proof is stacked zones beating single reads over fifty closes.", visual: "bar" },
    ],
  },
  {
    id: "vwap", title: "VWAP Band Fade", engines: ALL, reading: "unknown",
    scenes: [
      { caption: "VWAP is the average price weighted by volume, the day's fair price.", visual: "average" },
      { caption: "Bands stretch above and below like a rubber band.", visual: "bands" },
      { caption: "Fade means betting price snaps back toward fair price.", visual: "snap" },
      { caption: "Trend days stay out, and zero fades there is correct. Rubber bands break when the move is real.", visual: "trend" },
      { caption: "Proof is fades winning over fifty closes, trend days excluded.", visual: "bar" },
    ],
  },
  {
    id: "smc", title: "SMC Confluence", engines: ALL, reading: "unknown",
    scenes: [
      { caption: "SMC reads structure: sweeps, breaks, gaps, and order blocks.", visual: "structure" },
      { caption: "Confluence means several reads point the same way at once.", visual: "stack" },
      { caption: "Sequence scores the order: sweep first, then shift, then entry zone.", visual: "steps" },
      { caption: "Zero sequence means pieces showed up, but never in order.", visual: "zero" },
      { caption: "Proof is high sequence scores beating low ones over fifty closes.", visual: "scales" },
    ],
  },
  {
    id: "direction-entry", title: "Direction / Entry", engines: ALL, reading: "unknown",
    scenes: [
      { caption: "Big timeframe picks direction. Small timeframe picks the entry.", visual: "ladder" },
      { caption: "Pairs run daily to hourly, four hour to fifteen minute, and down.", visual: "pairs" },
      { caption: "Pullback against direction is timing, not a reversal call.", visual: "pullback" },
      { caption: "Zero means the full sequence never stamped in order yet.", visual: "zero" },
      { caption: "Proof is each pair graded separate over fifty closes.", visual: "bar" },
    ],
  },
  {
    id: "hy41", title: "Hy4.1 Flash Shadow", engines: ["fx", "kalshi_perp", "crypto"], reading: "unknown",
    scenes: [
      { caption: "Hy4.1 is a cheaper AI model being tested in shadow only.", visual: "chip" },
      { caption: "Paired means it judges the same setups as the current model.", visual: "pair" },
      { caption: "Agreement and clean JSON, that is readable answers, both get scored.", visual: "checklist" },
      { caption: "Under two hundred paired, the bar ain't cleared. No switch yet.", visual: "bar" },
      { caption: "Proof is two hundred paired, ninety-nine percent clean, no invented levels.", visual: "proof" },
    ],
  },
  {
    id: "volume-profile-shapes", title: "Volume Profile Shapes", engines: ALL, reading: "unknown",
    scenes: [
      { caption: "The profile shape tells where the crowd lives: middle, top, bottom, two homes, or nowhere.", visual: "shape" },
      { caption: "D shape balanced: fade the edges toward the middle, never enter in the middle.", visual: "d-shape" },
      { caption: "P shape buyers live on top, B shape sellers live on bottom. The thin stem means move over.", visual: "stem" },
      { caption: "Double distribution has two bellies and a thin gap. Trade toward the far zone, never inside the gap.", visual: "gap" },
      { caption: "Thin profile is a trend day. Never bet against it. Zero known means no profile stamped yet, proof is fifty graded closes per shape.", visual: "trend" },
    ],
  },
  {
    id: "swing-vp", title: "Swing-Anchored Volume Profile", engines: ALL, reading: "unknown",
    scenes: [
      { caption: "Anchor the profile to the swing leg, low to high, not just the session clock.", visual: "shape" },
      { caption: "POC is the busiest price in that leg. LVN is the thin price almost nobody traded.", visual: "ticket" },
      { caption: "Trend pulls back into the anchored POC or LVN. Rejection means wick in, close back out with the trend.", visual: "stem" },
      { caption: "Slice straight through the node means no rejection. That cohort stays out, graded separate.", visual: "gap" },
      { caption: "Continuation needs two to one to the swing extreme. Proof is thirty graded per cell, fifty per arm.", visual: "bar" },
    ],
  },
  {
    id: "auction-orderflow", title: "Auction + Order Flow", engines: ALL, reading: "unknown",
    scenes: [
      { caption: "First read the auction: balance rotating inside value, or moving and leaving value.", visual: "scales" },
      { caption: "Balance means fade the edges toward the middle. Never chase the middle.", visual: "shape" },
      { caption: "Moving means go with the move. Buy pullbacks up, sell rallies down, never fade it.", visual: "trend" },
      { caption: "Location is volume where and delta who. Confirmation is big trades, absorption, exhaustion, trapped traders.", visual: "ticket" },
      { caption: "Complete trade needs context, location, and confirmation agreeing. Proof is thirty graded per cell, fifty per arm.", visual: "bar" },
    ],
  },
  {
    id: "zone-shelf", title: "Zone Shelf", engines: ALL, reading: "unknown",
    scenes: [
      { caption: "Six shelves get marked before the session: sell shelves above price, buy shelves below.", visual: "shape" },
      { caption: "Shelves come from big-chart swings, supply and demand, prior high and low, and the busiest prices.", visual: "ticket" },
      { caption: "Price between shelves is mid-zone. No chasing there. That pass gets graded too.", visual: "gap" },
      { caption: "At a shelf, wait for reaction: sweep and reclaim, engulfing, or absorption. Slice through means stay out.", visual: "stem" },
      { caption: "Target is the next shelf, stop through the shelf. Under two to one passes. Proof is fifty graded taken and fifty passed.", visual: "bar" },
    ],
  },
  {
    id: "abba-shadow", title: "ABBA Shadow Studies", engines: ALL, reading: "unknown",
    scenes: [
      { caption: "Ask ABBA an idea, or share content, and it writes the rules card.", visual: "chat" },
      { caption: "Marketing claims with no record get flagged, not believed.", visual: "flag" },
      { caption: "Start shadow study stamps the idea on real tape, practice only.", visual: "stamp" },
      { caption: "Zero of fifty means study started and tape is still coming.", visual: "zero" },
      { caption: "Promote stays locked: screen pass, fifty forward, owner tap.", visual: "lock" },
    ],
  },
];

export function guardExplainer(id: string): GuardExplainer | undefined {
  return GUARD_EXPLAINERS.find((e) => e.id === id);
}

export function guardExplainerNarration(id: string): string | undefined {
  const e = guardExplainer(id);
  if (!e) return undefined;
  return `${e.title}. ${e.scenes.map((s) => s.caption).join(" ")}`;
}
