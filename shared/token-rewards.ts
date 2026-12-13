// ── Single source of truth for the VEDD reward economy ──────────────────────
// Every award amount, subscription price, and ambassador tier lives HERE.
// Seed config, schema defaults, route handlers, and UI catalogs must import
// from this module instead of hardcoding their own numbers. This file exists to
// end the drift found in the 2026-08 audit, where the SAME action paid
// DIFFERENT amounts in different places (challenge 15 vs 25, event 50 vs 100,
// referral profit-share told users 25 but paid 5, etc.).

/** VEDD tokens / points awarded per user action. Keyed by actionType. */
export const TOKEN_REWARDS = {
  daily_post: 10,
  daily_comment: 5,
  referral_signup: 50,
  referral_subscription: 200,
  challenge_completion: 25,
  event_hosting: 100,
  event_attendance: 15,
  journey_day_complete: 10,
  journey_streak_bonus: 100,        // awarded at each 7-day streak milestone
  journey_completion_bonus: 960,    // raised so a full 44-day journey reaches JOURNEY_FREE_MONTH_TOKENS
  referral_profit_share: 5,
  wear_to_earn: 50,
  // Daily-missions catalog actions (were advertised in the UI but had no config,
  // so they paid 0). Now real, at their advertised amounts.
  devotional_solo: 73,
  devotional_group: 148,
  strategy_review: 15,
  analysis_view: 10,
  live_monitor_check: 5,
  blog_share: 20,
  grant_apply: 25,
  training_module: 50,
  devotional_streak_bonus: 200,
  // Vault daily lesson videos (Dec 5, 2026): priced at the training-module
  // rate — a watched lesson IS a completed module. Once per day each,
  // enforced by the vedd_reward_config rows (max_daily_rewards = 1).
  lesson_video_core: 50,
  lesson_video_marketing: 50,
  // Today's Carousel (Dec 12, 2026): Chris picked 20 — same as blog_share,
  // a daily learning habit. Once per Chicago day, enforced by the
  // vedd_reward_config row (max_daily_rewards = 1) + the complete
  // endpoint's Chicago-day idempotency check.
  daily_carousel: 20,
  // Daily AI Engineer Training Drop (Dec 13, 2026): same 20 as the
  // daily carousel — a daily learning habit, once per Chicago day.
  daily_training_drop: 20,
} as const;

export type TokenRewardAction = keyof typeof TOKEN_REWARDS;

// Free-to-Pro journey math (must reconcile with storage.updateJourneyProgress):
//   44 days × 10  = 440
//   6 streak milestones × 100 = 600   (days 7/14/21/28/35/42)
//   completion bonus          = 960
//   ────────────────────────────────
//   total on a completed run  = 2000  ← the advertised "1 free month" threshold
export const JOURNEY_FREE_MONTH_TOKENS = 2000;

// Free-to-Pro redemption: a FLAT 2,000 earned VEDD per subscription month (the
// rate used by the redeem flow, tokenomics page, and user guide). The Free Path
// milestone ladder must follow this rate — previously "5,000 = 3 months" broke
// it (3 months = 6,000 at 2,000/month), effectively giving a month away.
export const EARNED_VEDD_PER_MONTH = 2000;
export const FREE_PATH_MILESTONES = [
  { tokens: 500,  reward: '1 Free Week' },   // ~2,000/4 weeks
  { tokens: 2000, reward: '1 Free Month' },
  { tokens: 4000, reward: '2 Free Months' },
  { tokens: 6000, reward: '3 Free Months' },
] as const;

// Earning caps for the gamified internal-wallet paths (NFC tap, activation,
// daily check-in, wear-to-earn). Prevents farming free reward tokens. Owed
// payouts (copy-trade profit share, marketplace sale proceeds) are NOT capped.
export const DAILY_VEDD_CAP = 500;   // per UTC day
export const WEEKLY_VEDD_CAP = 2000; // rolling 7 days

/** Subscription prices in CREDITS (= cents; 100 credits = $1). */
export const SUBSCRIPTION_PRICE_CENTS = {
  starter: 4995,   // $49.95 / mo
  premium: 14999,  // $149.99 / mo
  yearly: 99999,   // $999.99 / yr
} as const;

/** Ambassador tiers — the canonical (training-page) set. monthlyCredits in credits. */
export const AMBASSADOR_TIERS = [
  { name: 'Bronze',   minReferrals: 10,  monthlyCredits: 5000,  commissionPct: 0 },
  { name: 'Silver',   minReferrals: 30,  monthlyCredits: 15000, commissionPct: 5 },
  { name: 'Gold',     minReferrals: 60,  monthlyCredits: 30000, commissionPct: 10 },
  { name: 'Platinum', minReferrals: 100, monthlyCredits: 50000, commissionPct: 15 },
] as const;

export type AmbassadorTier = (typeof AMBASSADOR_TIERS)[number];

/** Flat in-app credits to a referrer when their referral subscribes (before tier commission). */
export const REFERRAL_SUBSCRIPTION_BASE_CREDITS = 200;

// ── Vault Home ranks (YG → OG) ─────────────────────────────────────────────
// Chris's direction (Dec 4, 2026): the member rewards dashboard ("Vault
// Home") does not mirror the old reward presentation — it UPDATES it with
// a rank ladder in VEDD's voice, Young Gun (YG) up to OG. Ranks key on
// LIFETIME earned tokens, so spending tokens never demotes anyone. The
// anchors keep the existing milestone prices (500 = 1 free week,
// 2,000 = 1 free month) so nothing already promised to users changes.
export const VAULT_RANKS = [
  { rank: 0, name: 'Young Gun',   short: 'YG',          minLifetime: 0,    blurb: 'You are in. Paper trading and shadow watch are open — learn how it works while you earn.' },
  { rank: 1, name: 'Runner',      short: 'Runner',      minLifetime: 100,  blurb: 'First steps done. Monthly draw entry and community posting unlocked.' },
  { rank: 2, name: 'Hustler',     short: 'Hustler',     minLifetime: 500,  blurb: 'Consistency is paying. Your first free week is claimable.' },
  { rank: 3, name: 'Playmaker',   short: 'Playmaker',   minLifetime: 1000, blurb: 'You make plays now. Merch Tier 1 and strategy reviews unlocked.' },
  { rank: 4, name: 'Shot Caller', short: 'Shot Caller', minLifetime: 2000, blurb: 'A full free month is claimable. Merch Tier 2 and early access unlocked.' },
  { rank: 5, name: 'Boss',        short: 'Boss',        minLifetime: 3500, blurb: 'Boss level. Bigger merch credit and priority community access.' },
  { rank: 6, name: 'OG',          short: 'OG',          minLifetime: 8000, blurb: 'Top of the ladder. Top merch tier and featured-member eligibility.' },
] as const;

export type VaultRank = (typeof VAULT_RANKS)[number];

/** The rank a lifetime-earned total has reached (highest rung at or below it). */
export function resolveVaultRank(lifetimeEarned: number): VaultRank {
  let current: VaultRank = VAULT_RANKS[0];
  for (const r of VAULT_RANKS) if (lifetimeEarned >= r.minLifetime) current = r;
  return current;
}

/** The next rank above the lifetime total, or null at the top of the ladder. */
export function nextVaultRank(lifetimeEarned: number): VaultRank | null {
  for (const r of VAULT_RANKS) if (lifetimeEarned < r.minLifetime) return r;
  return null;
}

/** Token-for-time redemptions (the Vault Home claim buttons). Prices follow
 *  FREE_PATH_MILESTONES / EARNED_VEDD_PER_MONTH — never a second rate. */
export const VAULT_REDEMPTIONS = [
  { tokens: 500,  days: 7,  label: '1 Free Week' },
  { tokens: 2000, days: 30, label: '1 Free Month' },
  /* The VEDDED Path price (Chris's call, Dec 4, 2026: "Discount") — the
     free year costs HALF the straight rate (12 × 2,000 = 24,000) because
     it is earned by working the daily calendar, not just stacking. */
  { tokens: 12000, days: 365, label: '1 Free Year — VEDDED Path price' },
] as const;

/** Vault Home perks, keyed to the rank that unlocks them. `kind` tells the
 *  page how the perk is claimed: 'redeem' posts to the redeem endpoint,
 *  'link' navigates, 'info' is a standing entitlement shown with a check. */
export const VAULT_PERKS = [
  { id: 'paper_shadow',    minRank: 0, kind: 'link',   title: 'Paper Trading + Shadow Watch', description: 'Trade with practice money and watch the brain\'s shadow lanes work live. No real money at risk while you learn.' },
  { id: 'daily_missions',  minRank: 0, kind: 'info',   title: 'Daily Missions Board',         description: 'A short list every day — lessons, devotionals, and watching the brain — each one pays tokens.' },
  { id: 'monthly_draw',    minRank: 1, kind: 'info',   title: 'Monthly Draw Entry',           description: 'Runners and up are in the monthly draw automatically.' },
  { id: 'free_week',       minRank: 2, kind: 'redeem', title: 'Claim: 1 Free Week',           description: 'Trade 500 earned tokens for a free week of Premium access.', redemptionTokens: 500 },
  { id: 'merch_tier_1',    minRank: 3, kind: 'link',   title: 'Merch Tier 1',                 description: 'Your first clothing tier. Store codes land when the VEDD store opens — your tier stays locked in.' },
  { id: 'strategy_reviews',minRank: 3, kind: 'info',   title: 'Strategy Reviews',             description: 'Review the weekly strategy with the community and earn for it.' },
  { id: 'free_month',      minRank: 4, kind: 'redeem', title: 'Claim: 1 Free Month',          description: 'Trade 2,000 earned tokens for a free month of Premium access.', redemptionTokens: 2000 },
  { id: 'merch_tier_2',    minRank: 4, kind: 'link',   title: 'Merch Tier 2',                 description: 'Bigger clothing credit tier, plus early access to drops and new features.' },
  { id: 'priority',        minRank: 5, kind: 'info',   title: 'Priority Community Access',    description: 'Bosses get priority in community sessions and event seats.' },
  { id: 'merch_tier_3',    minRank: 6, kind: 'link',   title: 'Merch Tier 3 — OG Gear',       description: 'The top clothing tier. OG-only gear when the store opens.' },
  { id: 'featured',        minRank: 6, kind: 'info',   title: 'Featured Member Eligibility',  description: 'OGs can be picked for the Vault Home featured-member spotlight.' },
  { id: 'free_year',       minRank: 6, kind: 'redeem', title: 'Claim: 1 Free Year (Path price)', description: 'The VEDDED Path discount — 12,000 earned tokens for a full free year of Premium. Half the straight rate, earned on the calendar.', redemptionTokens: 12000 },
] as const;

/** ─── The VEDDED Path (Vault Home v2, Dec 4, 2026) ────────────────────────
 *  The daily calendar that tests whether a member is VEDDED. Five pillars
 *  a day, each mapped to actions that ALREADY exist and ALREADY pay the
 *  TOKEN_REWARDS prices above — the Path organizes them, it does not
 *  invent a second economy. All five pillars done in a day = a VEDDED
 *  day. Spec: VEDDED-PATH-SPEC.md. */
export const PATH_PILLARS = [
  { id: 'word',  name: 'The Word', blurb: 'The daily devotional — one Word, one lesson, filed by number.', href: '/devotional',            actions: ['devotional_solo', 'devotional_group', 'lesson_video_core'] },
  { id: 'learn', name: 'Learn',    blurb: 'The day\'s education module — how the tools actually work.',   href: '/ambassador-training',   actions: ['training_module', 'lesson_video_core'] },
  { id: 'watch', name: 'Watch',    blurb: 'Watch the brain work — the Cams Center wall, analysis, or strategy review.', href: '/cams-center',         actions: ['live_monitor_check', 'analysis_view', 'strategy_review'] },
  { id: 'move',  name: 'Move',     blurb: 'The call to action — a marketing lesson done in VEDD\'s own tools, pre-approved copy only.', href: '/ambassador/content-studio', actions: ['daily_post', 'blog_share', 'daily_comment', 'lesson_video_marketing'] },
  { id: 'prove', name: 'Prove',    blurb: 'Complete the day\'s Free-to-Pro journey step. Finish the day.', href: '/ambassador/free-path', actions: ['journey_day_complete'] },
] as const;

export type PathPillar = (typeof PATH_PILLARS)[number];

/** Tool trials unlocked by showing up — Path Day N = the Nth day the
 *  member completes at least one pillar. Each trial lands WITH its lesson
 *  (the Learn pillar of that day teaches the tool). V1 trials are guided
 *  unlocks: the app gates pages by login today, not by tier — the unlock
 *  is recorded and presented, hard tier enforcement is a separate build. */
export const PATH_TRIALS = [
  { pathDay: 3,  tool: 'Content Studio',     href: '/ambassador/content-studio', lesson: 'Make your first post with the Studio — your Move pillar gets easier from here.' },
  { pathDay: 7,  tool: 'Strategy Studio',    href: '/strategy-studio',           lesson: 'Build your first strategy and read its health like the brain does.' },
  { pathDay: 14, tool: 'Trader Feed',        href: '/trader-feed',               lesson: 'Follow a trader, read their record first, then watch their trades land.' },
  { pathDay: 21, tool: 'Brain Marketplace',  href: '/brain-marketplace',         lesson: 'Browse real brain listings and what their proof actually says.' },
  { pathDay: 30, tool: 'Kalshi Perp Shadow Book', href: '/kalshi',               lesson: 'Watch the perp lane practice for a week — entries, exits, and the why.' },
] as const;

export type VaultPerk = (typeof VAULT_PERKS)[number];

/** Highest tier reached for a completed-referral count, or null if below Bronze. */
export function resolveAmbassadorTier(referralCount: number): AmbassadorTier | null {
  let current: AmbassadorTier | null = null;
  for (const t of AMBASSADOR_TIERS) if (referralCount >= t.minReferrals) current = t;
  return current;
}

/** Commission (in credits) a referrer earns when a referral subscribes, from the
 *  referrer's tier and the plan price (in cents/credits). 0 below Silver. */
export function tierCommissionCredits(referralCount: number, planPriceCents: number): number {
  const tier = resolveAmbassadorTier(referralCount);
  if (!tier || !tier.commissionPct) return 0;
  return Math.round(planPriceCents * (tier.commissionPct / 100));
}
