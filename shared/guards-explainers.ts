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
  quiz: { question: string; choices: string[]; answer: number; why: string };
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
    quiz: { question: "Stamp panel shows 0 known. What that mean?", choices: ["Section broken", "Tape just started, nothing stamped yet", "Strategy proven"], answer: 1, why: "Old trades never stored these details. Known counts move as new candidates stamp." },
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
    quiz: { question: "Asian Shadow zero at noon means?", choices: ["Window closed, normal", "Engine dead", "Asian proven bad"], answer: 0, why: "Asian window is 6 PM to 1 AM CT. Outside it, zero is honest." },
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
    quiz: { question: "Warning versus block — which stops a trade?", choices: ["Warning", "Block", "Both"], answer: 1, why: "Warnings record. Blocks turn the entry away." },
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
    quiz: { question: "A grade barely beats C. Grade is?", choices: ["A filter", "A label, not a filter yet", "Proof to go live"], answer: 1, why: "Separation under 0.2R means the grade ain't earning trust yet." },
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
    quiz: { question: "Gold closes exist but A+ band is 0. Claim?", choices: ["A+ proven", "No A+ claim yet", "Gold dead"], answer: 1, why: "No setup cleared all ten items, so nothing to grade yet." },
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
    quiz: { question: "Bias means what here?", choices: ["Guaranteed direction", "A lean, not a promise", "A live order"], answer: 1, why: "Bias is a lean the tape still has to prove." },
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
    quiz: { question: "Delta tells you what?", choices: ["Where", "Who pushed harder", "When"], answer: 1, why: "Volume is where. Delta is who. Time is the third leg." },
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
    quiz: { question: "Gamma unknown means?", choices: ["Gamma is zero", "No feed, honestly not measured", "Sell signal"], answer: 1, why: "Unknown stays unknown until a real feed is wired." },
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
    quiz: { question: "VWAP fade on a strong trend day?", choices: ["Best setup", "Stay out, band can break", "Double size"], answer: 1, why: "Trend days are the stay-out rule for this pack." },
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
    quiz: { question: "Confluence means?", choices: ["One strong signal", "Several reads agreeing", "A guarantee"], answer: 1, why: "Agreement across reads, graded — never a guarantee." },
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
    quiz: { question: "Small timeframe dip against big direction is?", choices: ["Reversal proven", "Pullback timing", "Ignore everything"], answer: 1, why: "Direction stays big-picture; the dip is entry timing." },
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
    quiz: { question: "Hy4.1 at 57 of 200 paired means?", choices: ["Switch models now", "Promising, unproven", "Model failed"], answer: 1, why: "Bar is 200 paired decisive before any live trust." },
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
    quiz: { question: "D shape, price in the middle. Reel rule?", choices: ["Best entry", "Never enter the middle", "Double size"], answer: 1, why: "D shape pays at the edges toward middle. Middle entry has no edge." },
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
    quiz: { question: "Shared reel claims 90% wins. ABBA does what?", choices: ["Believes it", "Flags no-record, shadows it", "Trades it live"], answer: 1, why: "Claims get measured on tape before any trust." },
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
