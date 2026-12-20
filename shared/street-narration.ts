/* Street-style G-voice narration for the full VEDD University
   (Chris, Dec 20, 2026): "add the street style audio to the G voice
   as well for better comprehension — full VEDD University, all."
   Same move as the AI Engineer Prep Street Version, but spoken:
   every Initiative / Ambassador / 44-day / Devotional lesson gets a
   second G-voice track that says the SAME lesson plain — real talk
   framing, fancy words decoded the first time they show up, traps
   named, lock-it-in close. Numbers, % splits and lesson facts are
   never altered; Scripture is read word for word, never rewritten.
   Deterministic builder shared by client (animation cues) and
   server (mp3 generation) so picture, description and voice match
   sentence for sentence, exactly like the plain track. */
import { splitSentences, type NarrationSegment } from "./lesson-breakdown";

/** Fancy word → plain decode, spoken once per lesson at first use.
 *  The term itself stays (users still learn the real word); the
 *  decode rides right behind it. */
export const STREET_GLOSSARY: Array<[RegExp, string]> = [
  [/\bcandlesticks?\b/i, "candlestick — one candle is just the open, high, low and close of a time slice, drawn as a body with wicks"],
  [/\bdoji\b/i, "doji — open and close land almost on top of each other, long wicks, nobody won that round"],
  [/\bengulfing\b/i, "engulfing — one candle swallows the whole body of the one before it, momentum just flipped"],
  [/\bhammer\b/i, "hammer — small body up top, long lower wick, buyers stepped in and pushed it back up"],
  [/\bstop loss\b/i, "stop loss — your exit door picked before you enter, so one bad trade can't clean you out"],
  [/\btake profit\b/i, "take profit — the price where you grab the bag and get out, picked before you enter"],
  [/\bsupport\b/i, "support — a floor price keeps bouncing off, buyers defend that level"],
  [/\bresistance\b/i, "resistance — a ceiling price keeps getting rejected at, sellers defend that level"],
  [/\bbreakout\b/i, "breakout — price finally punches through the ceiling or floor it was stuck under"],
  [/\bliquidity\b/i, "liquidity — how much money is actually sitting there to trade against, thin liquidity means your fill gets ugly"],
  [/\bvolatility\b/i, "volatility — how wild the price swings are, big swings mean size down or get shook out"],
  [/\bleverage\b/i, "leverage — borrowed size, it multiplies the win and the loss the same way"],
  [/\bdrawdown\b/i, "drawdown — how far your account fell from its highest point, the hole you gotta climb out of"],
  [/\bconfluence\b/i, "confluence — two or three separate signals all pointing the same way at the same time"],
  [/\bposition sizing\b/i, "position sizing — deciding how much money rides on one trade before you take it"],
  [/\brisk management\b/i, "risk management — protecting the bag first, so you still got money to trade tomorrow"],
  [/\bmargin\b/i, "margin — the deposit the broker holds while your trade is open"],
  [/\bspread\b/i, "spread — the gap between buy price and sell price, that's a cost you pay every entry"],
  [/\btrend\b/i, "trend — the direction price keeps leaning, up stairs or down stairs"],
  [/\breversal\b/i, "reversal — the move flips direction for real, not just a pause"],
  [/\bconsolidation\b/i, "consolidation — price going sideways in a box, building energy before the next move"],
  [/\bcommission\b/i, "commission — your cut of the sale, the percentage that lands in your pocket"],
  [/\bduplication\b/i, "duplication — your people teach their people the same play, so it multiplies without you"],
  [/\bconversion\b/i, "conversion — a looker turns into a buyer, that's the whole game"],
  [/\bretention\b/i, "retention — keeping people around month after month instead of them bouncing"],
  [/\bchurn\b/i, "churn — people canceling and leaving, the leak in the bucket"],
  [/\bfunnel\b/i, "funnel — the path from stranger to buyer, wide at the top, narrow at the money"],
  [/\bcall to action\b/i, "call to action — the one clear next step you tell them to take"],
  [/\bonboarding\b/i, "onboarding — walking a new person through their first steps so they don't get lost"],
  [/\btokenomics\b/i, "tokenomics — the rules for how the token is earned, capped and spent"],
  [/\bwallet\b/i, "wallet — your digital pocket, your keys, your money, nobody holds it for you"],
  [/\bblockchain\b/i, "blockchain — a public ledger everybody can check, nobody can quietly rewrite"],
  [/\bsmart contract\b/i, "smart contract — code that runs the deal by itself when the conditions hit"],
  [/\bstaking\b/i, "staking — locking coins up to earn a yield, like rent money on your crypto"],
  [/\bDeFi\b/, "DeFi — finance with no bank in the middle, code runs the lending and trading"],
  [/\bcredit score\b/i, "credit score — your money reputation number, lenders judge you off it"],
  [/\bcompound interest\b/i, "compound interest — your money earning money, then that money earning money too"],
  [/\bdiversification\b/i, "diversification — not putting the whole bag in one basket"],
  [/\bdebt\b/i, "debt — money you owe, it charges you rent every month till it's gone"],
  [/\bbudget\b/i, "budget — telling your money where to go before it wanders off"],
  [/\bretirement\b/i, "retirement — the season where your money works so you don't have to"],
  [/\bAI\b/, "AI — a computer that learns patterns from examples instead of following fixed rules"],
  [/\bmachine learning\b/i, "machine learning — show the computer enough examples and it learns the pattern itself"],
  [/\balgorithm\b/i, "algorithm — a step-by-step recipe the computer follows every single time"],
  [/\bdata\b/i, "data — the facts and numbers the computer learns from"],
  [/\bbias\b/i, "bias — the system leaning one way because of what it was fed"],
  [/\bautomation\b/i, "automation — the system does the repetitive work while you sleep"],
  [/\bcertification\b/i, "certification — proof on paper you can do the work, not just talk it"],
  [/\bcurriculum\b/i, "curriculum — the full lesson plan, what gets taught and in what order"],
  [/\bmentorship\b/i, "mentorship — somebody further down the road showing you the shortcuts and the traps"],
  [/\bstewardship\b/i, "stewardship — handling what you got like it matters, because it does"],
  [/\bdiscipline\b/i, "discipline — doing the right move even when you don't feel like it"],
  [/\bpatience\b/i, "patience — waiting for your setup instead of forcing a trade out of boredom"],
  [/\bjournal\b/i, "journal — writing every trade down so your losses teach you instead of repeating"],
  [/\bbacktest(?:ing)?\b/i, "backtesting — running your game plan on old charts to see if it would have survived"],
  [/\bpaper trading\b/i, "paper trading — practice money, real lessons, no real loss while you learn"],
  [/\bprop firm\b/i, "prop firm — a company that funds your trading account if you pass their rules"],
  [/\bconsistency\b/i, "consistency — same solid moves day after day, not one lucky swing"],
  [/\bRSI\b/, "RSI — a 0 to 100 energy meter, over 70 buyers getting tired, under 30 sellers getting tired"],
  [/\bMACD\b/, "MACD — two moving averages racing, when the fast one crosses the slow one momentum is shifting"],
  [/\bmoving average\b/i, "moving average — the average price over a window, it smooths the noise so you see the real direction"],
  [/\bmomentum\b/i, "momentum — how much push is behind the move, strong push keeps going, weak push stalls"],
  [/\bdivergence\b/i, "divergence — price says one thing, the indicator says another, that disagreement is the warning"],
  [/\boverbought\b/i, "overbought — buyers ran it up too far too fast, a pullback is due"],
  [/\boversold\b/i, "oversold — sellers beat it down too far too fast, a bounce is due"],
  [/\bindicator\b/i, "indicator — a tool that reads price and draws you a signal, it assists, it don't decide"],
  [/\bvolume\b/i, "volume — how much actually traded, big volume means real money showed up"],
  [/\btrendline\b/i, "trendline — a line connecting the highs or lows, price respects it till it breaks it"],
  [/\bFibonacci\b/i, "Fibonacci — retracement levels traders watch for price to bounce or stall"],
];

/** Formal phrasing → plain street phrasing. Domain terms are never
 *  replaced (they get decoded instead); digits/%/$ are untouched. */
const PLAIN_SWAPS: Array<[RegExp, string]> = [
  [/\bdue to the fact that\b/gi, "because"],
  [/\bin order to\b/gi, "to"],
  [/\bin the event that\b/gi, "if"],
  [/\ba large number of\b/gi, "a lot of"],
  [/\bit is important to\b/gi, "you gotta"],
  [/\bit is essential to\b/gi, "you gotta"],
  [/\bmake sure to\b/gi, "make sure you"],
  [/\bin this (?:lesson|section|module|course),? we (?:will|'ll|are going to)\b/gi, "we about to"],
  [/\bin today's lesson,? we (?:will|'ll)\b/gi, "we about to"],
  [/\blet's explore\b/gi, "let's peep"],
  [/\blet us explore\b/gi, "let's peep"],
  [/\butilize\b/gi, "use"],
  [/\butilizing\b/gi, "using"],
  [/\bapproximately\b/gi, "about"],
  [/\bprior to\b/gi, "before"],
  [/\bsubsequent to\b/gi, "after"],
  [/\bdemonstrate\b/gi, "show"],
  [/\bdemonstrates\b/gi, "shows"],
  [/\bpurchase\b/gi, "buy"],
  [/\bobtain\b/gi, "get"],
  [/\brequire\b/gi, "need"],
  [/\brequires\b/gi, "needs"],
  [/\bsufficient\b/gi, "enough"],
  [/\bnumerous\b/gi, "plenty of"],
  [/\bindividuals\b/gi, "people"],
  [/\bassist\b/gi, "help"],
  [/\battempt\b/gi, "try"],
  [/\bcommence\b/gi, "start"],
  [/\bregarding\b/gi, "about"],
  [/\bfurthermore\b/gi, "plus"],
  [/\badditionally\b/gi, "plus"],
  [/\bconsequently\b/gi, "so"],
  [/\bnevertheless\b/gi, "still"],
  [/\bessentially\b/gi, "basically"],
  [/\btypically\b/gi, "usually"],
  [/\bgenerally\b/gi, "most times"],
  [/\bspecifically\b/gi, "exactly"],
  [/\bparticularly\b/gi, "especially"],
  [/\bsignificantly\b/gi, "a lot"],
  [/\bultimately\b/gi, "in the end"],
  [/\bensure\b/gi, "make sure"],
  [/\bmaintain\b/gi, "keep"],
  [/\bestablish\b/gi, "set up"],
  [/\bimplement\b/gi, "put in place"],
  [/\bdo not\b/gi, "don't"],
  [/\bcannot\b/gi, "can't"],
  [/\bwill not\b/gi, "won't"],
  [/\bit is\b/gi, "it's"],
  [/\bthat is\b/gi, "that's"],
  [/\byou are\b/gi, "you're"],
  [/\bwe are\b/gi, "we're"],
  [/\bthey are\b/gi, "they're"],
  [/\bthere is\b/gi, "there's"],
  [/\bwhat is\b/gi, "what's"],
  [/\bhere is\b/gi, "here's"],
];

function capFirst(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

/** Plainify one sentence, preserving its opening capital. */
export function streetifySentence(sentence: string): string {
  let out = sentence.trim();
  const wasCap = /^[A-Z]/.test(out);
  for (const [re, rep] of PLAIN_SWAPS) out = out.replace(re, rep);
  out = out.replace(/\s+/g, " ").replace(/\s+([,.!?;:])/g, "$1").trim();
  return wasCap ? capFirst(out) : out;
}

const isScripture = (heading: string) => /scripture/i.test(heading);
const isPrayer = (heading: string) => /prayer/i.test(heading);

/** Segment opener in street voice, picked by what the segment IS —
 *  trap segments get named as traps, examples as real life, the
 *  Word gets read straight. Never a random template rotation. */
function streetOpener(heading: string, index: number): string {
  const h = heading.toLowerCase();
  if (isScripture(h)) return "Now hear the Word itself, word for word.";
  if (isPrayer(h)) return "Let's pray it plain.";
  if (/affirmation/.test(h)) return "Say it like you mean it.";
  if (/warning|trap|mistake|risk|danger|avoid|pitfall/.test(h)) return "Watch the trap right here.";
  if (/example|real[- ]world|story|scenario/.test(h)) return "Peep how this looks in real life.";
  if (/takeaway|key point|lock|rule|remember|tips?\b/.test(h)) return "Lock it in.";
  if (/create today|your move|action|assignment|practice/.test(h)) return "Now your move.";
  if (/trading (lesson|tie)|tie[- ]in/.test(h)) return "Here's how it hits your trading.";
  if (/reflection|devotional|sit with/.test(h)) return "Sit with this a second.";
  if (/definition|what is|simple/.test(h)) return "Plain and simple first.";
  if (/how|step|process|play/.test(h)) return "Here's the play.";
  if (/why/.test(h)) return "Here's why it matters.";
  return index === 0 ? "" : "Check this part.";
}

/**
 * Build the street segments for a lesson from its plain narration
 * segments. Same count, same headings, same order — so the
 * animation chapters line up 1:1 with the plain track and only
 * the voice + on-screen description change.
 */
export function buildStreetSegments(
  title: string,
  segments: NarrationSegment[],
): NarrationSegment[] {
  const decoded = new Set<number>();
  const cleanTitle = (title || "").trim();
  return (segments || [])
    .filter((s) => s && s.text && s.text.trim())
    .map((seg, idx) => {
      const heading = (seg.heading || "").trim();
      // Scripture: frame it, read it verbatim, land it. Never rewrite.
      if (isScripture(heading)) {
        const verbatim = seg.text.trim().replace(/\s+/g, " ").replace(/\.\.+/g, ".");
        const landed = /[.!?]["')\]]*$/.test(verbatim) ? verbatim : `${verbatim}.`;
        return {
          heading,
          text: `${streetOpener(heading, idx)} ${landed} That's the foundation. Everything else today sits on that.`,
        };
      }
      let sentences = splitSentences(seg.text);
      // First segment often just repeats the title — swap the repeat
      // for the street hook instead of saying the title twice.
      const parts: string[] = [];
      if (idx === 0) {
        parts.push(`Real talk, let's break down ${cleanTitle || heading} plain, no fancy talk.`);
        sentences = sentences.filter(
          (s) => s.replace(/[.!?]+$/, "").trim().toLowerCase() !== cleanTitle.toLowerCase()
            && s.replace(/[.!?]+$/, "").trim().toLowerCase() !== heading.toLowerCase(),
        );
      } else {
        const opener = streetOpener(heading, idx);
        if (opener) parts.push(opener);
      }
      for (const raw of sentences) {
        // Heading echoed as its own sentence ("Key takeaways.") —
        // the opener already named it; don't say it twice.
        if (raw.replace(/[.!?]+$/, "").trim().toLowerCase() === heading.toLowerCase()) continue;
        const plain = streetifySentence(raw);
        parts.push(/[.!?]["')\]]*$/.test(plain) ? plain : `${plain}.`);
        // Decode fancy words the first time they show up, right
        // after the sentence that used them.
        // Never break inside a quote — decode waits for a clean sentence.
        const inQuote = ((raw.match(/'/g) || []).length % 2) === 1;
        let decodedHere = inQuote ? 2 : 0;
        STREET_GLOSSARY.forEach(([re, decode], gi) => {
          if (decodedHere >= 2) return; // never stack a dictionary on one sentence
          if (!decoded.has(gi) && re.test(raw)) {
            decoded.add(gi);
            decodedHere++;
            parts.push(`Plain talk: ${decode}.`);
          }
        });
      }
      return { heading, text: parts.join(" ").replace(/\s+/g, " ").trim() };
    })
    .filter((s) => s.text);
}

/** Full street script text for G-voice generation (server + client
 *  build it identically, so cues always match the mp3). */
export function streetNarrationText(title: string, segments: NarrationSegment[]): string {
  return buildStreetSegments(title, segments).map((s) => s.text).join(" ");
}
