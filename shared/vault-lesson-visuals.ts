// ── Vault Daily Lesson Concept Visuals (Dec 13, 2026) ────────────────────
// Same system as Academy (#170) + Ambassador: every Vault daily lesson
// (10 core Word lessons + 9 marketing lessons) maps to one subject-matched
// concept diagram. Core lessons carry the Word + Supreme Mathematics +
// Scripture backing; Scripture backs the principle, never a profit promise.
import type { LessonVisual, LessonVisualType } from "./academy-lesson-visuals";
import { detectSubjectImage } from "./subject-images";

const v = (
  type: LessonVisualType, heading: string, caption: string,
  items: [string, string, string?][], center?: string,
): LessonVisual => ({
  type, heading, caption, center,
  // Exact subject picture derived from the heading (doji → real doji,
  // RSI → real RSI panel). Was never set — 0/219 lessons (Dec 20 trace).
  imageId: detectSubjectImage(heading)?.id,
  items: items.map(([label, note, value]) => ({ label, note, value })),
});

/** Key: Vault lesson id (core-1..core-0, marketing-1..9) — all 19. */
export const VAULT_LESSON_VISUALS: Record<string, LessonVisual> = {
  // ── Core track: the 10 Words ──
  "core-1": v("anatomy", "1 Knowledge — Chart: read the fight", "Hosea 4:6. A chart is price fighting over time; each candle is one round. Knowledge first — read before you risk.", [["High", "Buyers' best push"], ["Close", "Who won the round"], ["Open", "Where it started"], ["Low", "Sellers' best drag"]]),
  "core-2": v("guardrail", "2 Wisdom — Risk rule: the line before the drop", "Proverbs 4:7. Calm you sets the risk line before entry; scared you honors it. Wisdom is deciding before the drop.", [["CALM YOU", "sets the line first"], ["RISK RULE", "max loss, pre-decided"], ["THE DROP", "panic, revenge trades"]]),
  "core-3": v("flow", "3 Understanding — Trade journal loop", "Proverbs 16:22. Log it, tag it, review it, adjust — understanding is what the journal teaches after the trade.", [["Log", "Every trade, even losses"], ["Tag", "Name the setup"], ["Review", "Weekly, honest"], ["Adjust", "Cut what bleeds"]]),
  "core-4": v("timeline", "4 Culture/Freedom — Routine sets you free", "John 8:32. Same wake-up, same prep, same review — routine is the culture that makes freedom repeatable.", [["Prep", "Levels + plan first"], ["Execute", "Only planned setups"], ["Review", "Grade the day"], ["Rest", "No revenge hours"]]),
  "core-5": v("dials", "5 Power/Refinement — Position size dials", "Luke 14:28. Count the cost: account, stop distance, risk percent — power is size you can survive being wrong with.", [["1 · ACCOUNT", "what you can lose from", "balance"], ["2 · STOP", "where you're wrong", "distance"], ["3 · RISK %", "the slice you risk", "0.5–1%"]]),
  "core-6": v("contrast", "6 Equality — Revenge trade vs. equal mind", "Proverbs 11:1. A just weight: same size after a loss as after a win. Revenge doubles down; equality stays level.", [["Revenge trade", "Bigger, angry, unplanned"], ["Equal mind", "Same rules, next setup"]]),
  "core-7": v("scale", "7 God — Self-mastery is the scale", "Psalm 82:6. You are the god of your account — weigh impulse against plan before every click, plan must win.", [["Impulse", "FOMO, fear, greed"], ["Plan", "Written rules, calm mind"]]),
  "core-8": v("guardrail", "8 Build/Destroy — Guard what you build", "Ecclesiastes 3:3. A time to build, a time to guard: stops, limits and kill switches protect the account you built.", [["CALM YOU", "arms the guards"], ["GUARD", "stops · limits · kill switch"], ["THE DROP", "one day destroys months"]]),
  "core-9": v("flow", "9 Born — Strategy is born from proof", "Proverbs 21:5. Diligent plans: build the rules, backtest, prove in shadow — a strategy is born, not guessed.", [["Build rules", "Exact, written"], ["Backtest", "History replay"], ["Prove", "Shadow record"], ["Born", "Earned trust, sized small"]]),
  "core-0": v("cycle", "0 Cipher — Review closes the circle", "Ecclesiastes 4:9. Two are better than one: review with the community, complete the cipher, start the next loop wiser.", [["Trade", "Execute the plan"], ["Review", "Journal + community"], ["Learn", "One fix per loop"], ["Repeat", "Cipher complete"]], "THE CIPHER"),
  // ── Marketing track ──
  "marketing-1": v("flow", "Drop Real Content", "Knowledge — Hosea 4:6. Real charts, real lessons, real journey: content that teaches is content that converts.", [["Real chart", "Today's actual setup"], ["Teach it", "One concept, plain words"], ["Post it", "Native format, daily"], ["Invite", "Link in bio / DM"]]),
  "marketing-2": v("timeline", "Show Up Live", "Wisdom — Proverbs 4:7. Prep, open with a question, teach live, close with the invite — presence builds trust.", [["Prep", "Charts + login ready"], ["Open", "Question to the room"], ["Teach live", "Real analysis, real time"], ["Invite", "Free start, no pressure"]]),
  "marketing-3": v("network", "Build the Community", "Cipher — Ecclesiastes 4:9. Members teach members; the circle grows through people, not ads.", [["You", "Feed the center"], ["Members", "Learn + share wins"], ["New faces", "Brought by members"]], "THE CIRCLE"),
  "marketing-4": v("guardrail", "Represent the Brand Right", "Equality — Proverbs 11:1. Honest weights: no profit promises, no fake proof — the brand is your word kept.", [["CALM YOU", "knows the red lines"], ["BRAND RAILS", "honest, disclosed, real"], ["THE DROP", "hype that kills trust"]]),
  "marketing-5": v("funnel", "Grow the Bag — yours and theirs", "Born — Proverbs 21:5. Free members in, some upgrade, splits and tokens flow — diligence over hype.", [["Free signups", "Top of funnel"], ["Active members", "Learning + earning"], ["Paid upgrades", "Some convert"], ["Your split", "Earned, tracked"]]),
  "marketing-6": v("funnel", "Know Your Niche", "Guerrilla rule 1: everything is aimed, nothing generic. AI trading for everyday first-time traders — speak to them.", [["Everybody", "Generic = invisible"], ["Your niche", "First-time traders"], ["Your voice", "Street, plain, honest"]]),
  "marketing-7": v("flow", "Ride the Current Event", "Guerrilla rule 2: today's content hooks to something alive today — news, numbers, sentiment, then the lesson.", [["Today's event", "Real numbers, real hook"], ["The lesson", "Word of the day"], ["The invite", "Learn it free"]]),
  "marketing-8": v("contrast", "Teach, Don't Sell", "Guerrilla rule 3: the education is the marketing. Value first earns the right to invite; pressure burns it.", [["Sell first", "Pressure, blocked, forgotten"], ["Teach first", "Value, trust, invite earned"]]),
  "marketing-9": v("flow", "Warm Outreach Tactics", "Guerrilla rule 4: raised hands first, never cold blasts. Engage publicly, DM only the warm, opt-out stops it.", [["Public engage", "Comment, help, be seen"], ["Hand raises", "They ask / react"], ["Warm DM", "Pre-approved copy"], ["Opt-out stops", "Respect ends it"]]),
};

export function vaultLessonVisualFor(lessonId: string): LessonVisual | undefined {
  return VAULT_LESSON_VISUALS[lessonId];
}
