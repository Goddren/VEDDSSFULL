import { Router, Request, Response, NextFunction } from 'express';
import { veddTokenService, DAILY_VEDD_CAP, WEEKLY_VEDD_CAP } from '../services/vedd-token-service';
import { db } from '../db';
import { users, veddPoolWallets, veddRewardConfig, ambassadorActionRewards, veddTransferJobs, referrals, veddWalletBlacklist, subscriptionPlans, subscriptionTokenPayments } from '@shared/schema';
import { TOKEN_REWARDS, resolveVaultRank, nextVaultRank, VAULT_REDEMPTIONS, PATH_PILLARS, PATH_TRIALS } from '@shared/token-rewards';
import { CORE_LESSONS, MARKETING_LESSONS, lessonForPathDay } from '@shared/lesson-videos';
import { validateLeadInput, deriveCircleStatus, circleStatusLabel } from '../vault-leads';
import { eq, desc, sql, and } from 'drizzle-orm';

const router = Router();

async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.isAuthenticated()) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  
  const userId = (req.user as any).id;
  const [user] = await db.select({ isAdmin: users.isAdmin })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  
  if (!user?.isAdmin) {
    return res.status(403).json({ error: 'Admin access required' });
  }
  
  next();
}

router.get('/rewards/history', async (req: Request, res: Response) => {
  try {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    const userId = (req.user as any).id;
    const limit = parseInt(req.query.limit as string) || 50;
    
    const history = await veddTokenService.getUserRewardHistory(userId, limit);
    res.json(history);
  } catch (error: any) {
    console.error('Error fetching reward history:', error);
    res.status(500).json({ error: 'Failed to fetch reward history' });
  }
});

router.get('/rewards/summary', async (req: Request, res: Response) => {
  try {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    const userId = (req.user as any).id;
    
    const earnings = await veddTokenService.getUserTotalEarnings(userId);
    res.json(earnings);
  } catch (error: any) {
    console.error('Error fetching reward summary:', error);
    res.status(500).json({ error: 'Failed to fetch reward summary' });
  }
});

/* ─── Daily Missions ─────────────────────────────────────────────────────── */
router.get('/daily-missions', async (req: Request, res: Response) => {
  try {
    if (!req.isAuthenticated()) return res.status(401).json({ error: 'Not authenticated' });
    const userId = (req.user as any).id;

    const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
    const now = new Date();
    const day = now.getDay();
    const diffToMon = (day === 0 ? -6 : 1 - day);
    const weekStart = new Date(now);
    weekStart.setDate(now.getDate() + diffToMon);
    weekStart.setHours(0, 0, 0, 0);

    // Today's rewards grouped by action type
    const rawToday = await db.execute(sql`
      SELECT action_type, COUNT(*) as count, COALESCE(SUM(total_reward),0) as earned
      FROM ambassador_action_rewards
      WHERE user_id = ${userId} AND created_at >= ${todayStart.toISOString()}
      GROUP BY action_type
    `);
    const todayRows: any[] = Array.isArray(rawToday) ? rawToday : (rawToday as any).rows || [];
    const todayMap: Record<string, { count: number; earned: number }> = {};
    for (const r of todayRows) todayMap[r.action_type] = { count: Number(r.count), earned: Number(r.earned) };

    // Weekly rewards grouped by action type
    const rawWeek = await db.execute(sql`
      SELECT action_type, COUNT(*) as count, COALESCE(SUM(total_reward),0) as earned
      FROM ambassador_action_rewards
      WHERE user_id = ${userId} AND created_at >= ${weekStart.toISOString()}
      GROUP BY action_type
    `);
    const weekRows: any[] = Array.isArray(rawWeek) ? rawWeek : (rawWeek as any).rows || [];
    const weekMap: Record<string, { count: number; earned: number }> = {};
    for (const r of weekRows) weekMap[r.action_type] = { count: Number(r.count), earned: Number(r.earned) };

    const dailyTotal  = await veddTokenService.getDailyTotalEarned(userId);
    const weeklyTotal = await veddTokenService.getWeeklyTotalEarned(userId);

    // Master task list — daily tasks use todayMap; weekly tasks use weekMap
    const tasks = [
      // ── Daily ──
      { actionType: 'devotional_solo',   label: 'Daily Devotional (Solo)',          veddReward: 73,  maxCount: 1, category: 'daily',  icon: 'heart',    description: 'Complete today\'s devotional (5+ min)' },
      { actionType: 'devotional_group',  label: 'Group Devotional w/ Ambassadors',  veddReward: 148, maxCount: 1, category: 'daily',  icon: 'users',    description: 'Join a group devotional session for 2× reward' },
      { actionType: 'strategy_review',   label: 'Review Weekly Strategy',           veddReward: 15,  maxCount: 1, category: 'daily',  icon: 'trending', description: 'Check your weekly trading strategy page' },
      { actionType: 'analysis_view',     label: 'View AI Chart Analysis',           veddReward: 10,  maxCount: 1, category: 'daily',  icon: 'chart',    description: 'Open an AI analysis on the analysis page' },
      { actionType: 'live_monitor_check',label: 'Check Live Trading Monitor',       veddReward: 5,   maxCount: 1, category: 'daily',  icon: 'radio',    description: 'Visit the live monitor to check signals' },
      { actionType: 'blog_share',        label: 'Share a Blog Article',             veddReward: 20,  maxCount: 1, category: 'daily',  icon: 'share',    description: 'Share any blog article with your affiliate link' },
      { actionType: 'daily_carousel',    label: 'Complete Today\'s Carousel',       veddReward: 20,  maxCount: 1, category: 'daily',  icon: 'layers',   description: 'Swipe through today\'s Word + lesson deck on Vault Home' },
      { actionType: 'daily_comment',     label: 'Community Engagement',             veddReward: 5,   maxCount: 3, category: 'daily',  icon: 'chat',     description: 'Comment or engage in the community (up to 3×)' },
      // ── Weekly ──
      { actionType: 'grant_apply',       label: 'Apply for a Grant',                veddReward: 25,  maxCount: 1, category: 'weekly', icon: 'dollar',   description: 'Start or submit a grant application' },
      { actionType: 'training_module',   label: 'Complete Training Module',         veddReward: 50,  maxCount: 3, category: 'weekly', icon: 'book',     description: 'Finish an ambassador training module (up to 3/week)' },
      { actionType: 'daily_post',        label: 'Post VEDD Content',                veddReward: 10,  maxCount: 1, category: 'daily',  icon: 'star',     description: 'Share VEDD branded content on social media' },
      { actionType: 'event_hosting',     label: 'Host a Community Event',           veddReward: 100, maxCount: 1, category: 'weekly', icon: 'trophy',   description: 'Host a live community or ambassador event' },
      { actionType: 'event_attendance',  label: 'Attend Community Event',           veddReward: 15,  maxCount: 2, category: 'weekly', icon: 'calendar', description: 'Join a community or host event (up to 2/week)' },
      { actionType: 'devotional_streak_bonus', label: '5-Day Devotional Streak Bonus', veddReward: 200, maxCount: 1, category: 'weekly', icon: 'fire', description: 'Complete 5 devotionals in a week for a bonus' },
      { actionType: 'journey_day_complete', label: 'Free Path to Pro — Daily Step', veddReward: 10, maxCount: 1, category: 'daily',  icon: 'rocket',   description: 'Complete a day in the 44-day ambassador journey' },
    ].map(t => {
      const map = t.category === 'daily' ? todayMap : weekMap;
      const done = map[t.actionType]?.count || 0;
      const earned = map[t.actionType]?.earned || 0;
      // Display the amount from the single source of truth so the catalog can
      // never again advertise a number the payout config doesn't honor.
      const veddReward = (TOKEN_REWARDS as Record<string, number>)[t.actionType] ?? t.veddReward;
      return { ...t, veddReward, completedCount: done, earnedVedd: earned, completed: done >= t.maxCount };
    });

    // Weekly devotional streak check (how many unique days this week had a devotional)
    const rawDevDays = await db.execute(sql`
      SELECT COUNT(DISTINCT DATE(created_at)) as days
      FROM ambassador_action_rewards
      WHERE user_id = ${userId}
        AND action_type IN ('devotional_solo','devotional_group')
        AND created_at >= ${weekStart.toISOString()}
    `);
    const devDaysRows: any[] = Array.isArray(rawDevDays) ? rawDevDays : (rawDevDays as any).rows || [];
    const devotionalDaysThisWeek = Number(devDaysRows[0]?.days || 0);

    res.json({
      dailyEarned: dailyTotal,
      weeklyEarned: weeklyTotal,
      dailyCap: DAILY_VEDD_CAP,
      weeklyCap: WEEKLY_VEDD_CAP,
      devotionalDaysThisWeek,
      tasks,
    });
  } catch (err: any) {
    console.error('[daily-missions]', err);
    res.status(500).json({ error: 'Failed to load daily missions' });
  }
});

/* ─── Trigger a trackable action reward ─────────────────────────────────── */
/* ─── Vault Home (YG → OG member rewards dashboard, Dec 4, 2026) ──────────
   Spec: goals/veddbuild-app-and-content-studio-improvements/files/
   VAULT-HOME-SPEC.md. Ranks key on LIFETIME earned tokens (shared/
   token-rewards.ts is the single source of truth). Redemption spends
   against lifetime earnings minus prior applied redemptions, recorded in
   the existing subscription_token_payments table. Kill switch:
   VAULT_HOME=off disables redemption (the read endpoint stays up so the
   page can explain itself). */

async function getRedeemedTokens(userId: number): Promise<number> {
  const [row] = await db.select({
    total: sql<number>`COALESCE(SUM(${subscriptionTokenPayments.tokenAmount}),0)`,
  })
    .from(subscriptionTokenPayments)
    .where(and(
      eq(subscriptionTokenPayments.userId, userId),
      eq(subscriptionTokenPayments.status, 'applied'),
    ));
  return Number(row?.total || 0);
}

router.get('/vault-home', async (req: Request, res: Response) => {
  try {
    if (!req.isAuthenticated()) return res.status(401).json({ error: 'Not authenticated' });
    const userId = (req.user as any).id;

    const earnings = await veddTokenService.getUserTotalEarnings(userId);
    const redeemedTokens = await getRedeemedTokens(userId);
    const spendable = Math.max(0, earnings.total - redeemedTokens);

    const [user] = await db.select({
      username: users.username,
      subscriptionPlanId: users.subscriptionPlanId,
      subscriptionStatus: users.subscriptionStatus,
      subscriptionCurrentPeriodEnd: users.subscriptionCurrentPeriodEnd,
      referralCode: users.referralCode,
      veddTokenBalance: users.veddTokenBalance,
    }).from(users).where(eq(users.id, userId)).limit(1);

    res.json({
      username: user?.username ?? null,
      lifetimeEarned: earnings.total,
      pending: earnings.pending,
      verified: earnings.completed,
      redeemedTokens,
      spendable,
      /* The earn currency IS the VEDD token (Solana mint
         Ch7WbPBy5XjL1UULwWYwh75DsVdXhFUVXtiNvNGopump — see the
         tokenomics page). lifetimeEarned above is VEDD earned in the
         reward ledger (ambassador_action_rewards); veddTokenBalance is
         the VEDD actually delivered to the member's connected wallet by
         completed transfer jobs (users.vedd_token_balance). Both are
         real ledgers — the page shows both, never a blended number. */
      veddTokenBalance: Number(user?.veddTokenBalance || 0),
      // Earned vs delivered, labeled separately until they reconcile:
      // delivered = completed on-chain payouts; pendingDelivery = verified
      // earnings not yet delivered to the wallet.
      deliveredVedd: Number(user?.veddTokenBalance || 0),
      pendingDelivery: Math.max(0, earnings.completed - Number(user?.veddTokenBalance || 0)),
      referralCode: user?.referralCode ?? null,
      rank: resolveVaultRank(earnings.total),
      nextRank: nextVaultRank(earnings.total),
      subscription: {
        planId: user?.subscriptionPlanId ?? null,
        status: user?.subscriptionStatus ?? 'none',
        currentPeriodEnd: user?.subscriptionCurrentPeriodEnd ?? null,
      },
      redemptionsEnabled: process.env.VAULT_HOME !== 'off',
      leadsEnabled: process.env.VAULT_HOME_LEADS !== 'off',
      transitionsEnabled: process.env.VAULT_TRANSITIONS !== 'off',
    });
  } catch (err: any) {
    console.error('[vault-home]', err);
    res.status(500).json({ error: 'Failed to load Vault Home' });
  }
});

router.post('/redeem', async (req: Request, res: Response) => {
  try {
    if (process.env.VAULT_HOME === 'off') {
      return res.status(403).json({ error: 'Redemption is turned off right now.' });
    }
    if (!req.isAuthenticated()) return res.status(401).json({ error: 'Not authenticated' });
    const userId = (req.user as any).id;

    const tokens = Number(req.body?.tokens);
    const redemption = VAULT_REDEMPTIONS.find(r => r.tokens === tokens);
    if (!redemption) return res.status(400).json({ error: 'That is not a redemption option.' });

    const [user] = await db.select({
      stripeSubscriptionId: users.stripeSubscriptionId,
      subscriptionStatus: users.subscriptionStatus,
      subscriptionCurrentPeriodEnd: users.subscriptionCurrentPeriodEnd,
    }).from(users).where(eq(users.id, userId)).limit(1);
    if (!user) return res.status(404).json({ error: 'User not found' });

    // A live paid subscription already covers the member — token time is
    // for members without one (a Stripe webhook would fight the grant).
    if (user.stripeSubscriptionId && user.subscriptionStatus === 'active') {
      return res.status(409).json({ error: 'You already have a paid plan running. Token time is for when you don\'t.' });
    }

    const earnings = await veddTokenService.getUserTotalEarnings(userId);
    const redeemedTokens = await getRedeemedTokens(userId);
    const spendable = Math.max(0, earnings.total - redeemedTokens);
    if (spendable < redemption.tokens) {
      return res.status(400).json({ error: `Not enough tokens yet — you have ${Math.floor(spendable)} spendable and this takes ${redemption.tokens}.`, spendable });
    }

    const [premium] = await db.select().from(subscriptionPlans)
      .where(eq(subscriptionPlans.name, 'Premium')).limit(1);
    if (!premium) return res.status(500).json({ error: 'Premium plan not found' });

    const now = new Date();
    const existingEnd = user.subscriptionCurrentPeriodEnd ? new Date(user.subscriptionCurrentPeriodEnd) : null;
    const periodStart = existingEnd && existingEnd > now ? existingEnd : now;
    const periodEnd = new Date(periodStart.getTime() + redemption.days * 24 * 60 * 60 * 1000);
    const usdEquivalent = Math.round((premium.price / 100) * (redemption.days / 30) * 100) / 100;
    const exchangeRate = usdEquivalent > 0 ? redemption.tokens / usdEquivalent : 0;

    await db.insert(subscriptionTokenPayments).values({
      userId,
      subscriptionPlanId: premium.id,
      tokenAmount: redemption.tokens,
      usdEquivalent,
      exchangeRate,
      periodStart,
      periodEnd,
      status: 'applied',
    });
    await db.update(users).set({
      subscriptionPlanId: premium.id,
      subscriptionStatus: 'active',
      subscriptionCurrentPeriodEnd: periodEnd,
    }).where(eq(users.id, userId));

    res.json({
      ok: true,
      planName: premium.name,
      days: redemption.days,
      periodEnd,
      spendable: spendable - redemption.tokens,
    });
  } catch (err: any) {
    console.error('[vault-home redeem]', err);
    res.status(500).json({ error: 'Redemption failed' });
  }
});

/* ─── The VEDDED Path (Vault Home v2, Dec 4, 2026) ────────────────────────
   Spec: goals/veddbuild-app-and-content-studio-improvements/files/
   VEDDED-PATH-SPEC.md. The daily calendar that tests whether a member is
   VEDDED: five pillars a day (Word / Learn / Watch / Move / Prove), each
   derived from the SAME ambassador_action_rewards the missions board
   reads — no second economy, no second count. A day with all five is a
   VEDDED day. Path Day N = the Nth day with at least one pillar done;
   tool trials unlock on Path Days (PATH_TRIALS). Day rows persist in
   vedded_path_days so streaks survive. */

let pathEnsured = false;
async function ensurePathTable(): Promise<void> {
  if (pathEnsured) return;
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS vedded_path_days (
      user_id int NOT NULL,
      day date NOT NULL,
      pillars_done int NOT NULL DEFAULT 0,
      complete boolean NOT NULL DEFAULT false,
      updated_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (user_id, day)
    )`);
  pathEnsured = true;
}

router.get('/path', async (req: Request, res: Response) => {
  try {
    if (!req.isAuthenticated()) return res.status(401).json({ error: 'Not authenticated' });
    const userId = (req.user as any).id;
    await ensurePathTable();

    const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
    const rawToday = await db.execute(sql`
      SELECT action_type, COUNT(*) as count
      FROM ambassador_action_rewards
      WHERE user_id = ${userId} AND created_at >= ${todayStart.toISOString()}
      GROUP BY action_type
    `);
    const todayRows: any[] = Array.isArray(rawToday) ? rawToday : (rawToday as any).rows || [];
    const todayMap: Record<string, number> = {};
    for (const r of todayRows) todayMap[r.action_type] = Number(r.count);

    const pillars = PATH_PILLARS.map(p => ({
      id: p.id, name: p.name, blurb: p.blurb, href: p.href,
      done: (p.actions as readonly string[]).some(a => (todayMap[a] || 0) > 0),
    }));
    const pillarsDone = pillars.filter(p => p.done).length;
    const complete = pillarsDone === PATH_PILLARS.length;

    const dayStr = todayStart.toISOString().slice(0, 10);
    if (pillarsDone > 0 || complete) {
      await db.execute(sql`
        INSERT INTO vedded_path_days (user_id, day, pillars_done, complete, updated_at)
        VALUES (${userId}, ${dayStr}::date, ${pillarsDone}, ${complete}, now())
        ON CONFLICT (user_id, day) DO UPDATE
          SET pillars_done = EXCLUDED.pillars_done, complete = EXCLUDED.complete, updated_at = now()
      `);
    }

    const rawDays = await db.execute(sql`
      SELECT day::text as day, pillars_done, complete
      FROM vedded_path_days WHERE user_id = ${userId}
      ORDER BY day DESC LIMIT 400
    `);
    const dayRows: any[] = Array.isArray(rawDays) ? rawDays : (rawDays as any).rows || [];
    const pathDayCount = dayRows.filter(d => Number(d.pillars_done) >= 1).length;
    const veddedDays = dayRows.filter(d => d.complete).length;

    // Streak: consecutive complete days ending today, or ending yesterday
    // (today still in progress does not break a streak).
    const completeSet = new Set(dayRows.filter(d => d.complete).map(d => String(d.day).slice(0, 10)));
    let streak = 0;
    const cursor = new Date(todayStart);
    if (!completeSet.has(dayStr)) cursor.setDate(cursor.getDate() - 1);
    while (completeSet.has(cursor.toISOString().slice(0, 10))) {
      streak++;
      cursor.setDate(cursor.getDate() - 1);
    }

    const trials = PATH_TRIALS.map(t => ({
      pathDay: t.pathDay, tool: t.tool, href: t.href, lesson: t.lesson,
      unlocked: pathDayCount >= t.pathDay,
    }));

    // The last 7 calendar days, oldest first, gaps filled with zeros —
    // the streak strip on Vault Home renders straight from this.
    const byDay = new Map(dayRows.map(d => [String(d.day).slice(0, 10), d]));
    const recentDays: { day: string; pillarsDone: number; complete: boolean }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(todayStart);
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      const row = byDay.get(key);
      recentDays.push({ day: key, pillarsDone: Number(row?.pillars_done || 0), complete: !!row?.complete });
    }

    res.json({ date: dayStr, pillars, pillarsDone, complete, streak, veddedDays, pathDayCount, trials, recentDays });
  } catch (err: any) {
    console.error('[vedded-path]', err);
    res.status(500).json({ error: 'Failed to load the Path' });
  }
});

/* ─── Vault Daily Lessons (Dec 5, 2026) ──────────────────────────────────
   The narrated lesson videos inside the VEDDED Path. Rotation is by Path
   Day (shared/lesson-videos.ts): the core track serves the Word + Learn
   pillars, the marketing track serves Move. Completion pays through the
   SAME reward service as every other action (lesson_video_core /
   lesson_video_marketing, 50 each, once a day each via vedd_reward_config)
   — no second economy. Kill switch: VAULT_LESSONS=off. */

router.get('/daily-lessons', async (req: Request, res: Response) => {
  try {
    if (!req.isAuthenticated()) return res.status(401).json({ error: 'Not authenticated' });
    const userId = (req.user as any).id;
    if (process.env.VAULT_LESSONS === 'off') return res.json({ enabled: false, pathDay: 1, core: null, marketing: null });
    await ensurePathTable();

    const todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
    const rawToday = await db.execute(sql`
      SELECT action_type, COUNT(*) as count
      FROM ambassador_action_rewards
      WHERE user_id = ${userId} AND created_at >= ${todayStart.toISOString()}
      GROUP BY action_type
    `);
    const todayRows: any[] = Array.isArray(rawToday) ? rawToday : (rawToday as any).rows || [];
    const todayMap: Record<string, number> = {};
    for (const r of todayRows) todayMap[r.action_type] = Number(r.count);

    const pillarsDone = PATH_PILLARS.filter(p =>
      (p.actions as readonly string[]).some(a => (todayMap[a] || 0) > 0)).length;
    const dayStr = todayStart.toISOString().slice(0, 10);
    if (pillarsDone > 0) {
      await db.execute(sql`
        INSERT INTO vedded_path_days (user_id, day, pillars_done, complete, updated_at)
        VALUES (${userId}, ${dayStr}::date, ${pillarsDone}, ${pillarsDone === PATH_PILLARS.length}, now())
        ON CONFLICT (user_id, day) DO UPDATE
          SET pillars_done = EXCLUDED.pillars_done, complete = EXCLUDED.complete, updated_at = now()
      `);
    }
    const rawDays = await db.execute(sql`
      SELECT COUNT(*) as count FROM vedded_path_days
      WHERE user_id = ${userId} AND pillars_done >= 1
    `);
    const dayRows: any[] = Array.isArray(rawDays) ? rawDays : (rawDays as any).rows || [];
    const pathDayCount = Number(dayRows[0]?.count || 0);
    const pathDay = pathDayCount + (pillarsDone > 0 ? 0 : 1);

    res.json({
      enabled: true,
      pathDay,
      core: { ...lessonForPathDay(CORE_LESSONS, pathDay), completed: (todayMap['lesson_video_core'] || 0) > 0, reward: TOKEN_REWARDS.lesson_video_core },
      marketing: { ...lessonForPathDay(MARKETING_LESSONS, pathDay), completed: (todayMap['lesson_video_marketing'] || 0) > 0, reward: TOKEN_REWARDS.lesson_video_marketing },
    });
  } catch (err: any) {
    console.error('[daily-lessons]', err);
    res.status(500).json({ error: 'Failed to load today\'s lessons' });
  }
});

router.post('/lesson-complete', async (req: Request, res: Response) => {
  try {
    if (process.env.VAULT_LESSONS === 'off') {
      return res.status(403).json({ error: 'Lessons are turned off right now.' });
    }
    if (!req.isAuthenticated()) return res.status(401).json({ error: 'Not authenticated' });
    const userId = (req.user as any).id;
    const track = req.body?.track;
    const actionType = track === 'core' ? 'lesson_video_core'
      : track === 'marketing' ? 'lesson_video_marketing' : null;
    if (!actionType) return res.status(400).json({ error: 'track must be core or marketing' });
    const result = await veddTokenService.enqueueReward(userId, actionType);
    if (!result) return res.json({ rewarded: false, message: 'Already counted for today, or the daily limit is reached.' });
    res.json({ rewarded: true, rewardId: result.rewardId, amount: TOKEN_REWARDS[actionType] });
  } catch (err: any) {
    console.error('[lesson-complete]', err);
    res.status(500).json({ error: 'Failed to record the lesson' });
  }
});

/* ─── Vault Home v3: lead intake + Your Circle (Dec 4, 2026) ─────────────
   Spec: goals/veddbuild-app-and-content-studio-improvements/files/
   VAULT-HOME-LEADS-TRANSITIONS-SPEC.md. The AI agent team and the
   landing CTAs write leads to vedd_leads; a lead carrying a member's
   referral code is attributed to that member and shows up in their
   Vault Home "Your Circle" next to their real referred members, with
   status derived live from account + Path state — no second count.
   Kill switch: VAULT_HOME_LEADS=off closes intake and empties Circle. */

let leadsEnsured = false;
async function ensureLeadsTable(): Promise<void> {
  if (leadsEnsured) return;
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS vedd_leads (
      id serial PRIMARY KEY,
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      name text,
      contact text NOT NULL,
      contact_norm text NOT NULL,
      source text NOT NULL DEFAULT 'manual',
      referral_code text,
      referrer_user_id int,
      status text NOT NULL DEFAULT 'new',
      path_day int NOT NULL DEFAULT 0,
      linked_user_id int,
      notes text
    )`);
  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS vedd_leads_dedupe_idx
      ON vedd_leads (contact_norm, source)`);
  await db.execute(sql`
    CREATE INDEX IF NOT EXISTS vedd_leads_referrer_idx
      ON vedd_leads (referrer_user_id)`);
  leadsEnsured = true;
}

function rowsOf(raw: any): any[] {
  return Array.isArray(raw) ? raw : (raw as any)?.rows || [];
}

/* Basic per-IP intake throttle: 20 leads an hour is generous for a
   landing form and useless for a spam farm. In-memory by design — a
   restart resetting the window is an acceptable trade at this scale. */
const leadHits = new Map<string, number[]>();
function leadRateLimited(ip: string): boolean {
  const now = Date.now();
  const windowStart = now - 60 * 60 * 1000;
  const hits = (leadHits.get(ip) || []).filter(t => t > windowStart);
  hits.push(now);
  leadHits.set(ip, hits);
  return hits.length > 20;
}

router.post('/leads', async (req: Request, res: Response) => {
  try {
    if (process.env.VAULT_HOME_LEADS === 'off') {
      return res.status(403).json({ error: 'Lead intake is turned off right now.' });
    }
    const parsed = validateLeadInput(req.body || {});
    if (!parsed.ok) {
      // Honeypot hit: answer like a success, store nothing.
      if ((parsed as any).spam) return res.status(202).json({ ok: true });
      return res.status(400).json({ error: (parsed as any).error });
    }
    if (leadRateLimited(req.ip || 'unknown')) {
      return res.status(429).json({ error: 'Too many leads from here in the last hour — try again later.' });
    }
    await ensureLeadsTable();
    const lead = parsed.value;

    // Attribution: a referral code that matches a member attributes the
    // lead to them. An unknown code is kept on the row (it may be a
    // typo'd real code) but attributes nobody — the lead sits in the
    // unassigned pool until then.
    let referrerUserId: number | null = null;
    if (lead.referralCode) {
      const [referrer] = await db.select({ id: users.id })
        .from(users)
        .where(eq(users.referralCode, lead.referralCode))
        .limit(1);
      referrerUserId = referrer?.id ?? null;
    }

    // Dedupe on contact + source: the same person from the same source
    // is one lead, however many times it is sent.
    const existing = rowsOf(await db.execute(sql`
      SELECT id FROM vedd_leads
      WHERE contact_norm = ${lead.contactNorm} AND source = ${lead.source}
      LIMIT 1
    `));
    if (existing.length > 0) {
      return res.json({ id: Number(existing[0].id), deduped: true });
    }

    // A lead whose email already belongs to a member is already started.
    let linkedUserId: number | null = null;
    let status = 'new';
    if (lead.contactNorm.includes('@')) {
      const [member] = await db.select({ id: users.id })
        .from(users)
        .where(sql`lower(${users.email}) = ${lead.contactNorm}`)
        .limit(1);
      if (member) { linkedUserId = member.id; status = 'signed_up'; }
    }

    const inserted = rowsOf(await db.execute(sql`
      INSERT INTO vedd_leads (name, contact, contact_norm, source, referral_code, referrer_user_id, status, linked_user_id, notes)
      VALUES (${lead.name}, ${lead.contact}, ${lead.contactNorm}, ${lead.source}, ${lead.referralCode}, ${referrerUserId}, ${status}, ${linkedUserId}, ${lead.notes})
      RETURNING id
    `));
    res.status(201).json({ id: Number(inserted[0]?.id) });
  } catch (err: any) {
    console.error('[vault-leads intake]', err);
    res.status(500).json({ error: 'Failed to save the lead' });
  }
});

/* The unassigned pool — leads with no member to attribute them to.
   Owner account only (the router's admin gate): nobody else should be
   browsing unclaimed people's contact details. */
router.get('/leads/unassigned', requireAdmin, async (req: Request, res: Response) => {
  try {
    if (process.env.VAULT_HOME_LEADS === 'off') {
      return res.status(403).json({ error: 'Lead intake is turned off right now.' });
    }
    await ensureLeadsTable();
    const pool = rowsOf(await db.execute(sql`
      SELECT id, created_at, name, contact, source, referral_code, status, notes
      FROM vedd_leads
      WHERE referrer_user_id IS NULL
      ORDER BY created_at DESC
      LIMIT 200
    `));
    res.json({
      leads: pool.map(l => ({
        id: Number(l.id),
        createdAt: l.created_at,
        name: l.name ?? null,
        contact: l.contact,
        source: l.source,
        referralCode: l.referral_code ?? null,
        status: l.status,
        notes: l.notes ?? null,
      })),
    });
  } catch (err: any) {
    console.error('[vault-leads pool]', err);
    res.status(500).json({ error: 'Failed to load the lead pool' });
  }
});

router.get('/circle', async (req: Request, res: Response) => {
  try {
    if (!req.isAuthenticated()) return res.status(401).json({ error: 'Not authenticated' });
    const userId = (req.user as any).id;

    const [me] = await db.select({ referralCode: users.referralCode })
      .from(users).where(eq(users.id, userId)).limit(1);

    if (process.env.VAULT_HOME_LEADS === 'off') {
      return res.json({
        enabled: false,
        referralCode: me?.referralCode ?? null,
        counts: { leads: 0, started: 0, onPath: 0, paid: 0 },
        weeklyTokens: 0,
        members: [],
      });
    }
    await ensureLeadsTable();
    await ensurePathTable();

    // My real referred members (the referrals table is the record).
    const referred = await db.select({
      id: users.id,
      username: users.username,
      subscriptionStatus: users.subscriptionStatus,
      stripeSubscriptionId: users.stripeSubscriptionId,
      joinedAt: referrals.createdAt,
    })
      .from(referrals)
      .innerJoin(users, eq(referrals.referredId, users.id))
      .where(eq(referrals.referrerId, userId));

    // My attributed leads.
    const myLeads = rowsOf(await db.execute(sql`
      SELECT id, created_at, name, contact, source, status, path_day, linked_user_id
      FROM vedd_leads
      WHERE referrer_user_id = ${userId}
      ORDER BY created_at DESC
      LIMIT 100
    `));

    // Path day counts for every real user in the circle, one query —
    // the same count /api/vedd/path reports (days with ≥1 pillar done).
    const memberIds = new Set<number>(referred.map(r => r.id));
    for (const l of myLeads) if (l.linked_user_id) memberIds.add(Number(l.linked_user_id));
    const pathDayByUser = new Map<number, number>();
    if (memberIds.size > 0) {
      const idList = Array.from(memberIds);
      const rawPath = rowsOf(await db.execute(sql`
        SELECT user_id, COUNT(*) AS path_days
        FROM vedded_path_days
        WHERE user_id IN (${sql.join(idList.map(id => sql`${id}`), sql`, `)}) AND pillars_done >= 1
        GROUP BY user_id
      `));
      for (const r of rawPath) pathDayByUser.set(Number(r.user_id), Number(r.path_days));
    }

    const trialFor = (pathDayCount: number): string | null => {
      let tool: string | null = null;
      for (const t of PATH_TRIALS) if (pathDayCount >= t.pathDay) tool = t.tool;
      return tool;
    };

    type CircleMember = {
      key: string;
      kind: 'member' | 'lead';
      name: string;
      status: string;
      statusLabel: string;
      pathDay: number;
      joinedAt: any;
    };
    const members: CircleMember[] = [];
    const seenUserIds = new Set<number>();

    for (const r of referred) {
      seenUserIds.add(r.id);
      const pathDay = pathDayByUser.get(r.id) || 0;
      const trialTool = trialFor(pathDay);
      const status = deriveCircleStatus({
        stripeActive: !!r.stripeSubscriptionId && r.subscriptionStatus === 'active',
        pathDayCount: pathDay,
        trialTool,
      });
      members.push({
        key: `member-${r.id}`,
        kind: 'member',
        name: r.username,
        status,
        statusLabel: circleStatusLabel(status, pathDay, trialTool),
        pathDay,
        joinedAt: r.joinedAt,
      });
    }

    for (const l of myLeads) {
      const linkedId = l.linked_user_id ? Number(l.linked_user_id) : null;
      if (linkedId && seenUserIds.has(linkedId)) continue; // already shown as a member
      if (linkedId) {
        // A lead that matched a member's email but came outside the
        // referral flow — show their real Path state, not the stored one.
        const pathDay = pathDayByUser.get(linkedId) || 0;
        const trialTool = trialFor(pathDay);
        const status = deriveCircleStatus({ stripeActive: false, pathDayCount: pathDay, trialTool });
        members.push({
          key: `lead-${l.id}`,
          kind: 'lead',
          name: l.name || l.contact,
          status,
          statusLabel: circleStatusLabel(status, pathDay, trialTool),
          pathDay,
          joinedAt: l.created_at,
        });
      } else {
        const status = (l.status as string) || 'new';
        members.push({
          key: `lead-${l.id}`,
          kind: 'lead',
          name: l.name || l.contact,
          status,
          statusLabel: circleStatusLabel(status as any, Number(l.path_day || 0), null),
          pathDay: Number(l.path_day || 0),
          joinedAt: l.created_at,
        });
      }
    }

    // The mini-leaderboard: furthest along the Path first.
    members.sort((a, b) => b.pathDay - a.pathDay);

    const counts = {
      leads: members.length,
      started: members.filter(m => ['signed_up', 'on_path', 'trial', 'paid'].includes(m.status)).length,
      onPath: members.filter(m => m.status === 'on_path' || m.status === 'trial').length,
      paid: members.filter(m => m.status === 'paid').length,
    };

    // "Your circle earned X VEDD this week" — summed from the same real
    // reward rows the missions board reads, this week (Mon-start, the
    // same week boundary as /daily-missions).
    let weeklyTokens = 0;
    if (memberIds.size > 0) {
      const now = new Date();
      const day = now.getDay();
      const weekStart = new Date(now);
      weekStart.setDate(now.getDate() + (day === 0 ? -6 : 1 - day));
      weekStart.setHours(0, 0, 0, 0);
      const idList = Array.from(memberIds);
      const rawWeek = rowsOf(await db.execute(sql`
        SELECT COALESCE(SUM(total_reward), 0) AS total
        FROM ambassador_action_rewards
        WHERE user_id IN (${sql.join(idList.map(id => sql`${id}`), sql`, `)})
          AND created_at >= ${weekStart.toISOString()}
      `));
      weeklyTokens = Number(rawWeek[0]?.total || 0);
    }

    res.json({
      enabled: true,
      referralCode: me?.referralCode ?? null,
      counts,
      weeklyTokens,
      members: members.map((m, i) => ({ ...m, rank: i + 1 })),
    });
  } catch (err: any) {
    console.error('[vault-circle]', err);
    res.status(500).json({ error: 'Failed to load your circle' });
  }
});

router.post('/track', async (req: Request, res: Response) => {
  try {
    if (!req.isAuthenticated()) return res.status(401).json({ error: 'Not authenticated' });
    const userId = (req.user as any).id;
    const { actionType, actionId } = req.body;
    if (!actionType) return res.status(400).json({ error: 'actionType required' });
    const result = await veddTokenService.enqueueReward(userId, actionType, actionId);
    if (!result) return res.json({ rewarded: false, message: 'Daily limit reached or already earned' });
    res.json({ rewarded: true, rewardId: result.rewardId });
  } catch (err: any) {
    console.error('[track]', err);
    res.status(500).json({ error: 'Failed to track action' });
  }
});

router.get('/config', async (req: Request, res: Response) => {
  try {
    const configs = await db.select()
      .from(veddRewardConfig)
      .where(eq(veddRewardConfig.isActive, true));
    
    res.json(configs.map(c => ({
      actionType: c.actionType,
      baseAmount: c.baseAmount,
      description: c.description
    })));
  } catch (error: any) {
    console.error('Error fetching reward config:', error);
    res.status(500).json({ error: 'Failed to fetch reward configuration' });
  }
});

router.post('/wallet-connected', async (req: Request, res: Response) => {
  try {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    const userId = (req.user as any).id;
    const { walletAddress } = req.body;
    
    if (!walletAddress) {
      return res.status(400).json({ error: 'walletAddress is required' });
    }
    
    const result = await veddTokenService.processWalletConnectedRewards(userId, walletAddress);
    res.json({ 
      success: true, 
      processed: result.processed,
      message: result.processed > 0 
        ? `Processing ${result.processed} pending reward(s) for transfer`
        : 'No pending rewards to process',
      errors: result.errors.length > 0 ? result.errors : undefined
    });
  } catch (error: any) {
    console.error('Error processing wallet connected rewards:', error);
    res.status(500).json({ error: 'Failed to process pending rewards' });
  }
});

router.get('/admin/overview', requireAdmin, async (req: Request, res: Response) => {
  try {
    const overview = await veddTokenService.getPoolOverview();
    res.json(overview);
  } catch (error: any) {
    console.error('Error fetching pool overview:', error);
    res.status(500).json({ error: 'Failed to fetch pool overview' });
  }
});

router.post('/admin/pool/initialize', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { label, publicKey, walletType = 'rewards' } = req.body;

    if (!label || !publicKey) {
      return res.status(400).json({ error: 'Label and publicKey are required' });
    }

    // Validate Solana address format before hitting DB
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(publicKey.trim())) {
      return res.status(400).json({ error: 'Invalid Solana wallet address format. Make sure you copied the full address from Phantom.' });
    }

    const walletId = await veddTokenService.initializePoolWallet(label, publicKey.trim(), walletType);
    res.json({ success: true, walletId });
  } catch (error: any) {
    console.error('Error initializing pool wallet:', error);
    // Return the actual error message so admin can diagnose
    const msg = error?.message || 'Unknown error';
    if (msg.includes('unique') || msg.includes('duplicate') || msg.includes('already exists')) {
      return res.status(400).json({ error: 'This wallet address is already registered. Go to the pool list to sync it.' });
    }
    res.status(500).json({ error: `Failed to initialize pool wallet: ${msg}` });
  }
});

router.post('/admin/pool/:walletId/sync', requireAdmin, async (req: Request, res: Response) => {
  try {
    const walletId = parseInt(req.params.walletId);
    if (isNaN(walletId)) return res.status(400).json({ error: 'Invalid wallet ID' });
    const balance = await veddTokenService.syncPoolBalance(walletId);
    res.json({ success: true, balance });
  } catch (error: any) {
    console.error('Error syncing pool balance:', error);
    res.status(500).json({ error: 'Failed to sync pool balance' });
  }
});

router.get('/admin/pending-rewards', requireAdmin, async (req: Request, res: Response) => {
  try {
    const pendingRewards = await db.select()
      .from(ambassadorActionRewards)
      .where(eq(ambassadorActionRewards.verificationStatus, 'pending'))
      .orderBy(desc(ambassadorActionRewards.createdAt))
      .limit(100);
    
    res.json(pendingRewards);
  } catch (error: any) {
    console.error('Error fetching pending rewards:', error);
    res.status(500).json({ error: 'Failed to fetch pending rewards' });
  }
});

router.post('/admin/rewards/:rewardId/verify', requireAdmin, async (req: Request, res: Response) => {
  try {
    const userId = (req.user as any).id;
    const rewardId = parseInt(req.params.rewardId);
    const { approved, notes } = req.body;
    
    if (typeof approved !== 'boolean') {
      return res.status(400).json({ error: 'approved (boolean) is required' });
    }
    
    const success = await veddTokenService.verifyReward(rewardId, userId, approved, notes);
    
    if (!success) {
      return res.status(400).json({ error: 'Failed to verify reward - may already be processed' });
    }
    
    res.json({ success: true });
  } catch (error: any) {
    console.error('Error verifying reward:', error);
    res.status(500).json({ error: 'Failed to verify reward' });
  }
});

router.get('/admin/transfers', requireAdmin, async (req: Request, res: Response) => {
  try {
    const status = req.query.status as string;
    const limit = parseInt(req.query.limit as string) || 50;
    
    let query = db.select()
      .from(veddTransferJobs)
      .orderBy(desc(veddTransferJobs.createdAt))
      .limit(limit);
    
    if (status) {
      query = query.where(eq(veddTransferJobs.status, status)) as any;
    }
    
    const transfers = await query;
    res.json(transfers);
  } catch (error: any) {
    console.error('Error fetching transfers:', error);
    res.status(500).json({ error: 'Failed to fetch transfers' });
  }
});

router.post('/admin/transfers/:jobId/retry', requireAdmin, async (req: Request, res: Response) => {
  try {
    const jobId = parseInt(req.params.jobId);
    
    await db.update(veddTransferJobs)
      .set({ status: 'pending', retryCount: 0 })
      .where(eq(veddTransferJobs.id, jobId));
    
    const result = await veddTokenService.processTransfer(jobId);
    res.json(result);
  } catch (error: any) {
    console.error('Error retrying transfer:', error);
    res.status(500).json({ error: 'Failed to retry transfer' });
  }
});

router.post('/admin/config/:actionType', requireAdmin, async (req: Request, res: Response) => {
  try {
    const { actionType } = req.params;
    const { baseAmount, streakMultiplier, maxDailyRewards, requiresVerification, description, isActive } = req.body;
    
    await db.update(veddRewardConfig)
      .set({
        ...(baseAmount !== undefined && { baseAmount }),
        ...(streakMultiplier !== undefined && { streakMultiplier }),
        ...(maxDailyRewards !== undefined && { maxDailyRewards }),
        ...(requiresVerification !== undefined && { requiresVerification }),
        ...(description !== undefined && { description }),
        ...(isActive !== undefined && { isActive }),
        updatedAt: new Date()
      })
      .where(eq(veddRewardConfig.actionType, actionType));
    
    res.json({ success: true });
  } catch (error: any) {
    console.error('Error updating reward config:', error);
    res.status(500).json({ error: 'Failed to update reward configuration' });
  }
});

// GET /api/vedd/admin/blacklist — list blacklisted wallets
router.get('/admin/blacklist', requireAdmin, async (req: Request, res: Response) => {
  try {
    const list = await db.select().from(veddWalletBlacklist)
      .orderBy(desc(veddWalletBlacklist.createdAt)).limit(200);
    res.json(list);
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to fetch blacklist' });
  }
});

// POST /api/vedd/admin/blacklist — add wallet to blacklist
router.post('/admin/blacklist', requireAdmin, async (req: Request, res: Response) => {
  try {
    const adminId = (req.user as any).id;
    const { walletAddress, reason, notes } = req.body;
    if (!walletAddress || !reason) return res.status(400).json({ error: 'walletAddress and reason required' });
    // Validate Solana base58 address format
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(walletAddress)) {
      return res.status(400).json({ error: 'Invalid Solana wallet address format' });
    }
    await db.insert(veddWalletBlacklist).values({ walletAddress, reason, notes, addedBy: adminId }).onConflictDoUpdate({
      target: veddWalletBlacklist.walletAddress,
      set: { reason, notes, isActive: true, addedBy: adminId }
    });
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to add to blacklist' });
  }
});

// DELETE /api/vedd/admin/blacklist/:address — remove wallet from blacklist
router.delete('/admin/blacklist/:address', requireAdmin, async (req: Request, res: Response) => {
  try {
    await db.update(veddWalletBlacklist)
      .set({ isActive: false })
      .where(eq(veddWalletBlacklist.walletAddress, req.params.address));
    res.json({ success: true });
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to remove from blacklist' });
  }
});

// GET /api/vedd/admin/security-alerts — flagged/velocity rewards needing review
router.get('/admin/security-alerts', requireAdmin, async (req: Request, res: Response) => {
  try {
    const flagged = await db.select().from(ambassadorActionRewards)
      .where(sql`${ambassadorActionRewards.securityFlag} IS NOT NULL`)
      .orderBy(desc(ambassadorActionRewards.createdAt))
      .limit(100);
    res.json(flagged);
  } catch (error: any) {
    res.status(500).json({ error: 'Failed to fetch security alerts' });
  }
});

router.post('/referral/trade-profit', async (req: Request, res: Response) => {
  try {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    const traderId = (req.user as any).id;
    const { profitAmount, tokenSymbol, tradeType } = req.body;
    
    if (typeof profitAmount !== 'number' || profitAmount <= 0) {
      return res.status(400).json({ error: 'Valid positive profitAmount required' });
    }
    
    const [referral] = await db.select()
      .from(referrals)
      .where(eq(referrals.referredId, traderId))
      .limit(1);
    
    if (!referral) {
      return res.json({ success: false, message: 'No referrer found for this user' });
    }
    
    const referrerId = referral.referrerId;
    
    if (referrerId === traderId) {
      return res.status(400).json({ error: 'Self-referral not allowed' });
    }
    
    // Flat VEDD reward per qualifying referral trade — NOT a percentage of profits
    // (percentage-of-profits structure resembles an investment return; flat bonus is a platform reward)
    const referralReward = TOKEN_REWARDS.referral_profit_share; // single source of truth — matches what enqueueReward actually pays
    
    const result = await veddTokenService.enqueueReward(
      referrerId,
      'referral_profit_share',
      undefined,
      { traderId, profitAmount, tokenSymbol, tradeType, referralReward }
    );
    
    if (result) {
      res.json({ 
        success: true, 
        message: `Referral bonus of ${referralReward} VEDD queued for referrer`,
        rewardId: result.rewardId,
        referrerId
      });
    } else {
      res.json({ success: false, message: 'No referral reward available - config may be missing' });
    }
  } catch (error: any) {
    console.error('Error processing referral trade profit:', error);
    res.status(500).json({ error: 'Failed to process referral profit share' });
  }
});

router.post('/referral/signup', async (req: Request, res: Response) => {
  try {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    const newUserId = (req.user as any).id;
    
    const [referral] = await db.select()
      .from(referrals)
      .where(eq(referrals.referredId, newUserId))
      .limit(1);
    
    if (!referral) {
      return res.json({ success: false, message: 'No referrer found for this user' });
    }
    
    const referrerId = referral.referrerId;
    
    if (referrerId === newUserId) {
      return res.status(400).json({ error: 'Self-referral not allowed' });
    }
    
    const result = await veddTokenService.enqueueReward(
      referrerId, 
      'referral_signup',
      newUserId,
      { referredUserId: newUserId, action: 'new_user_signup' }
    );
    
    if (result) {
      res.json({ 
        success: true, 
        message: 'Referral signup reward queued for referrer',
        rewardId: result.rewardId,
        referrerId
      });
    } else {
      res.json({ success: false, message: 'No referral signup reward available - config may be missing' });
    }
  } catch (error: any) {
    console.error('Error processing referral signup:', error);
    res.status(500).json({ error: 'Failed to process referral signup reward' });
  }
});

router.get('/referral/stats', async (req: Request, res: Response) => {
  try {
    if (!req.isAuthenticated()) {
      return res.status(401).json({ error: 'Not authenticated' });
    }
    const userId = (req.user as any).id;
    
    const referralRewards = await db.select()
      .from(ambassadorActionRewards)
      .where(eq(ambassadorActionRewards.userId, userId));
    
    const referralTypes = ['referral_signup', 'referral_profit_share', 'referral_first_trade', 'referral_ambassador'];
    const referralOnlyRewards = referralRewards.filter((r: any) => referralTypes.includes(r.actionType));
    
    const totalReferrals = referralOnlyRewards.filter((r: any) => r.actionType === 'referral_signup').length;
    const totalEarnings = referralOnlyRewards.reduce((sum: number, r: any) => sum + (r.totalReward || 0), 0);
    const pendingEarnings = referralOnlyRewards.filter((r: any) => r.verificationStatus === 'pending').reduce((sum: number, r: any) => sum + (r.totalReward || 0), 0);
    const claimedEarnings = referralOnlyRewards.filter((r: any) => r.verificationStatus === 'verified').reduce((sum: number, r: any) => sum + (r.totalReward || 0), 0);
    
    res.json({
      totalReferrals,
      totalEarnings,
      pendingEarnings,
      claimedEarnings,
      recentRewards: referralOnlyRewards.slice(0, 10)
    });
  } catch (error: any) {
    console.error('Error fetching referral stats:', error);
    res.status(500).json({ error: 'Failed to fetch referral statistics' });
  }
});

// GET /api/vedd/live-price — server-side DexScreener proxy (avoids browser CORS)
const VEDD_MINT = 'Ch7WbPBy5XjL1UULwWYwh75DsVdXhFUVXtiNvNGopump';
let priceCache: { data: any; ts: number } | null = null;

router.get('/live-price', async (_req: Request, res: Response) => {
  try {
    // Cache for 60 seconds to avoid hammering DexScreener
    if (priceCache && Date.now() - priceCache.ts < 60_000) {
      return res.json(priceCache.data);
    }
    const response = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${VEDD_MINT}`);
    if (!response.ok) throw new Error(`DexScreener ${response.status}`);
    const data = await response.json();
    priceCache = { data, ts: Date.now() };
    res.json(data);
  } catch (err: any) {
    // Return fallback so the page never crashes
    res.json({ pairs: null, error: err.message });
  }
});

export default router;
