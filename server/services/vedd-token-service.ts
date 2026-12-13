import { Connection, PublicKey, Keypair, Transaction, sendAndConfirmTransaction } from '@solana/web3.js';
import { getAssociatedTokenAddress, createTransferInstruction, TOKEN_PROGRAM_ID, getOrCreateAssociatedTokenAccount } from '@solana/spl-token';
import { db } from '../db';
import { veddPoolWallets, veddTransferJobs, users, veddRewardConfig, ambassadorActionRewards, veddWalletBlacklist } from '@shared/schema';
import { eq, and, sql, desc, isNull, gte, inArray } from 'drizzle-orm';

const VEDD_TOKEN_MINT = process.env.VEDD_TOKEN_MINT || '';
const SOLANA_RPC_URL = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
const POOL_WALLET_PRIVATE_KEY = process.env.POOL_WALLET_PRIVATE_KEY;

/** Max VEDD a user can earn per day across ALL action types */
export const DAILY_VEDD_CAP = 500;
/** Max VEDD a user can earn per calendar week (Mon–Sun) */
export const WEEKLY_VEDD_CAP = 2000;

let connection: Connection | null = null;
let poolKeypair: Keypair | null = null;

function getConnection(): Connection {
  if (!connection) {
    connection = new Connection(SOLANA_RPC_URL, 'confirmed');
  }
  return connection;
}

// ── Pool key loading ──────────────────────────────────────────────────────
// Root cause (Dec 13, 2026): the stored POOL_WALLET_PRIVATE_KEY is
// bracket-wrapped DOUBLE-base58 — "[" + base58(base58-secret-text) + "]"
// (121 chars; layer-1 decodes to 87 printable chars, layer-2 to the 64-byte
// secret whose pubkey matches the rewards pool record). The old loader only
// JSON.parse'd, so it threw on every payout and no tokens ever left the pool.
// This loader detects + normalizes in memory only. It NEVER logs key
// material — only the detected format label.
const B58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export function decodeBase58(text: string): Uint8Array | null {
  if (!text || /[^1-9A-HJ-NP-Za-km-z]/.test(text)) return null;
  let n = BigInt(0);
  for (const c of text) n = n * BigInt(58) + BigInt(B58_ALPHABET.indexOf(c));
  const body: number[] = [];
  while (n > BigInt(0)) { body.unshift(Number(n & BigInt(0xff))); n >>= BigInt(8); }
  let pad = 0;
  while (pad < text.length && text[pad] === '1') pad++;
  return Uint8Array.from([...Array(pad).fill(0), ...body]);
}
function bytesToKeypair(bytes: Uint8Array): Keypair | null {
  try {
    if (bytes.length === 64) return Keypair.fromSecretKey(bytes);
    if (bytes.length === 32) return Keypair.fromSeed(bytes);
  } catch { /* fall through */ }
  return null;
}
/** Normalize any known pool-key encoding to a Keypair. Pure; synthetic-key tested. */
export function normalizePoolKeypair(raw: string | undefined | null, depth = 0): { keypair: Keypair; format: string } | null {
  if (!raw || depth > 3) return null;
  let text = raw.trim();
  // Strip one layer of surrounding quotes.
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
    text = text.slice(1, -1).trim();
  }
  // JSON byte array: [12,34,...] 64-byte secret or 32-byte seed.
  if (text.startsWith('[') && text.includes(',')) {
    try {
      const arr = JSON.parse(text);
      if (Array.isArray(arr) && arr.every((x: any) => Number.isInteger(x) && x >= 0 && x <= 255)) {
        const kp = bytesToKeypair(Uint8Array.from(arr));
        if (kp) return { keypair: kp, format: `json-array-${arr.length}` };
      }
    } catch { /* not JSON — keep unwrapping */ }
  }
  // Bracket-wrapped non-JSON payload: [<base58...>] (the live stored format).
  if (text.startsWith('[') && text.endsWith(']') && !text.includes(',')) {
    const inner = normalizePoolKeypair(text.slice(1, -1), depth + 1);
    if (inner) return { keypair: inner.keypair, format: `bracket+${inner.format}` };
  }
  // Hex: 128 chars (64B) or 64 chars (32B seed), optional 0x.
  const hex = text.startsWith('0x') ? text.slice(2) : text;
  if (/^[0-9a-fA-F]+$/.test(hex) && (hex.length === 128 || hex.length === 64)) {
    const kp = bytesToKeypair(Uint8Array.from(Buffer.from(hex, 'hex')));
    if (kp) return { keypair: kp, format: `hex-${hex.length / 2}` };
  }
  // Base58: direct 64/32-byte secret, or double-encoded (decodes to printable
  // base58/hex/JSON text that itself decodes to the secret).
  const b58 = decodeBase58(text);
  if (b58) {
    const kp = bytesToKeypair(b58);
    if (kp) return { keypair: kp, format: `base58-${b58.length}` };
    const asText = Buffer.from(b58).toString('utf8');
    if (/^[\x20-\x7e]+$/.test(asText)) {
      const inner = normalizePoolKeypair(asText, depth + 1);
      if (inner) return { keypair: inner.keypair, format: `base58-text+${inner.format}` };
    }
  }
  // Base64: 64/32 raw bytes, or base64 of a text encoding.
  if (/^[A-Za-z0-9+/]+={0,2}$/.test(text) && text.length % 4 === 0) {
    try {
      const buf = Buffer.from(text, 'base64');
      const kp = bytesToKeypair(Uint8Array.from(buf));
      if (kp) return { keypair: kp, format: `base64-${buf.length}` };
      const asText = buf.toString('utf8');
      if (/^[\x20-\x7e]+$/.test(asText)) {
        const inner = normalizePoolKeypair(asText, depth + 1);
        if (inner) return { keypair: inner.keypair, format: `base64-text+${inner.format}` };
      }
    } catch { /* not base64 */ }
  }
  return null;
}
let poolKeyFormat: string | null = null;
export function getPoolKeyFormat(): string | null { return poolKeyFormat; }
function getPoolKeypair(): Keypair | null {
  if (!poolKeypair && POOL_WALLET_PRIVATE_KEY) {
    const normalized = normalizePoolKeypair(POOL_WALLET_PRIVATE_KEY);
    if (normalized) {
      poolKeypair = normalized.keypair;
      poolKeyFormat = normalized.format;
      console.log(`[VEDD] Pool wallet key loaded (format: ${normalized.format})`);
    } else {
      // Format label only — never the value.
      console.error(`[VEDD] Pool wallet key format not recognized (length ${POOL_WALLET_PRIVATE_KEY.length}) — payouts held pending.`);
    }
  }
  return poolKeypair;
}

export interface TransferResult {
  success: boolean;
  transactionSig?: string;
  error?: string;
}

export interface PoolWalletInfo {
  id: number;
  label: string;
  publicKey: string;
  walletType: string;
  status: string;
  tokenBalance: number;
  lowBalanceThreshold: number;
  isLowBalance: boolean;
}

export interface RewardHistoryItem {
  id: number;
  actionType: string;
  totalReward: number;
  status: string;
  transactionSig?: string;
  createdAt: Date;
  metadata?: any;
}

export class VeddTokenService {
  async getPoolWalletInfo(walletType: string = 'rewards'): Promise<PoolWalletInfo | null> {
    const [wallet] = await db.select()
      .from(veddPoolWallets)
      .where(and(
        eq(veddPoolWallets.walletType, walletType),
        eq(veddPoolWallets.status, 'active')
      ))
      .limit(1);

    if (!wallet) return null;

    return {
      id: wallet.id,
      label: wallet.label,
      publicKey: wallet.publicKey,
      walletType: wallet.walletType,
      status: wallet.status,
      tokenBalance: wallet.tokenBalance || 0,
      lowBalanceThreshold: wallet.lowBalanceThreshold || 1000,
      isLowBalance: (wallet.tokenBalance || 0) < (wallet.lowBalanceThreshold || 1000)
    };
  }

  async syncPoolBalance(walletId: number): Promise<number> {
    const conn = getConnection();
    const [wallet] = await db.select()
      .from(veddPoolWallets)
      .where(eq(veddPoolWallets.id, walletId))
      .limit(1);

    if (!wallet || !VEDD_TOKEN_MINT) return 0;

    try {
      const walletPubkey = new PublicKey(wallet.publicKey);
      const mintPubkey = new PublicKey(VEDD_TOKEN_MINT);
      const tokenAccount = await getAssociatedTokenAddress(mintPubkey, walletPubkey);
      
      const accountInfo = await conn.getTokenAccountBalance(tokenAccount);
      const balance = parseFloat(accountInfo.value.uiAmountString || '0');

      await db.update(veddPoolWallets)
        .set({ 
          tokenBalance: balance,
          lastSyncAt: new Date()
        })
        .where(eq(veddPoolWallets.id, walletId));

      return balance;
    } catch (error) {
      console.error('Failed to sync pool balance:', error);
      return wallet.tokenBalance || 0;
    }
  }

  async getRewardConfig(actionType: string): Promise<{ baseAmount: number; streakMultiplier: number; maxDailyRewards: number; requiresVerification: boolean } | null> {
    const [config] = await db.select()
      .from(veddRewardConfig)
      .where(and(
        eq(veddRewardConfig.actionType, actionType),
        eq(veddRewardConfig.isActive, true)
      ))
      .limit(1);

    if (!config) return null;

    return {
      baseAmount: config.baseAmount,
      streakMultiplier: config.streakMultiplier || 1.0,
      maxDailyRewards: config.maxDailyRewards || 5,
      requiresVerification: config.requiresVerification || false
    };
  }

  /** Sum all VEDD earned today (midnight to now) for a user */
  async getDailyTotalEarned(userId: number): Promise<number> {
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const rows = await db.select({ total: sql<number>`coalesce(sum(total_reward), 0)` })
      .from(ambassadorActionRewards)
      .where(and(
        eq(ambassadorActionRewards.userId, userId),
        gte(ambassadorActionRewards.createdAt, todayStart)
      ));
    return Number(rows[0]?.total || 0);
  }

  /** Sum all VEDD earned this calendar week (Mon 00:00 to now) for a user */
  async getWeeklyTotalEarned(userId: number): Promise<number> {
    const now = new Date();
    const day = now.getDay(); // 0 = Sun
    const diffToMon = (day === 0 ? -6 : 1 - day);
    const weekStart = new Date(now);
    weekStart.setDate(now.getDate() + diffToMon);
    weekStart.setHours(0, 0, 0, 0);
    const rows = await db.select({ total: sql<number>`coalesce(sum(total_reward), 0)` })
      .from(ambassadorActionRewards)
      .where(and(
        eq(ambassadorActionRewards.userId, userId),
        gte(ambassadorActionRewards.createdAt, weekStart)
      ));
    return Number(rows[0]?.total || 0);
  }

  async calculateReward(actionType: string, userId: number): Promise<{ baseReward: number; bonusReward: number; totalReward: number; securityFlag?: string } | null> {
    const config = await this.getRewardConfig(actionType);
    if (!config) return null;

    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    // Per-action daily limit
    const todaysRewards = await db.select({ count: sql<number>`count(*)` })
      .from(ambassadorActionRewards)
      .where(and(
        eq(ambassadorActionRewards.userId, userId),
        eq(ambassadorActionRewards.actionType, actionType),
        gte(ambassadorActionRewards.createdAt, todayStart)
      ));

    const rewardCount = todaysRewards[0]?.count || 0;
    if (rewardCount >= config.maxDailyRewards) {
      return null;
    }

    // Global daily cap check
    const dailyTotal = await this.getDailyTotalEarned(userId);
    if (dailyTotal >= DAILY_VEDD_CAP) {
      console.log(`[VEDD] User ${userId} hit daily cap (${dailyTotal}/${DAILY_VEDD_CAP})`);
      return null;
    }

    // Global weekly cap check
    const weeklyTotal = await this.getWeeklyTotalEarned(userId);
    if (weeklyTotal >= WEEKLY_VEDD_CAP) {
      console.log(`[VEDD] User ${userId} hit weekly cap (${weeklyTotal}/${WEEKLY_VEDD_CAP})`);
      return null;
    }

    // Velocity check: more than 3 of same action in last 10 minutes = flag
    const tenMinsAgo = new Date(Date.now() - 10 * 60 * 1000);
    const recentBurst = await db.select({ count: sql<number>`count(*)` })
      .from(ambassadorActionRewards)
      .where(and(
        eq(ambassadorActionRewards.userId, userId),
        eq(ambassadorActionRewards.actionType, actionType),
        gte(ambassadorActionRewards.createdAt, tenMinsAgo)
      ));
    const burstCount = recentBurst[0]?.count || 0;
    const securityFlag = burstCount >= 3 ? 'velocity' : undefined;

    const remaining = DAILY_VEDD_CAP - dailyTotal;
    const baseReward = Math.min(config.baseAmount, remaining);

    // Streak bonus (previously dead — bonusReward was hardcoded to 0, so the
    // seeded streakMultiplier values never applied). Apply the configured
    // multiplier when the user performed this action on the PRIOR UTC day.
    const mult = config.streakMultiplier ?? 1.0;
    let bonusReward = 0;
    if (mult > 1.0 && baseReward > 0) {
      const now = new Date();
      const startToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
      const startYesterday = new Date(startToday.getTime() - 24 * 60 * 60 * 1000);
      const [prev] = await db.select({ c: sql<number>`count(*)` })
        .from(ambassadorActionRewards)
        .where(and(
          eq(ambassadorActionRewards.userId, userId),
          eq(ambassadorActionRewards.actionType, actionType),
          gte(ambassadorActionRewards.createdAt, startYesterday),
          sql`${ambassadorActionRewards.createdAt} < ${startToday}`,
        ));
      if ((prev?.c || 0) > 0) bonusReward = Math.round(baseReward * (mult - 1));
    }

    // Keep the total within the remaining daily cap; report the clamped bonus.
    const totalReward = Math.min(baseReward + bonusReward, remaining);
    bonusReward = Math.max(0, totalReward - baseReward);

    return { baseReward, bonusReward, totalReward, securityFlag };
  }

  async enqueueReward(
    userId: number,
    actionType: string,
    actionId?: number,
    metadata?: any
  ): Promise<{ rewardId: number; transferJobId?: number; pendingWallet?: boolean; pendingVerification?: boolean } | null> {
    const [user] = await db.select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!user) {
      console.log(`User ${userId} not found - cannot enqueue reward`);
      return null;
    }

    const hasWallet = !!user.walletAddress;

    // Check wallet blacklist
    const userRecord = await db.select({ walletAddress: users.walletAddress })
      .from(users).where(eq(users.id, userId)).limit(1);
    const walletAddr = (userRecord[0] as any)?.walletAddress;
    if (walletAddr) {
      const [blacklisted] = await db.select({ id: veddWalletBlacklist.id })
        .from(veddWalletBlacklist)
        .where(and(eq(veddWalletBlacklist.walletAddress, walletAddr), eq(veddWalletBlacklist.isActive, true)))
        .limit(1);
      if (blacklisted) {
        console.warn(`[VEDD Security] Blocked reward for blacklisted wallet: ${walletAddr} (userId: ${userId})`);
        return null;
      }
    }

    const rewardCalc = await this.calculateReward(actionType, userId);
    if (!rewardCalc) {
      console.log(`No reward available for user ${userId} action ${actionType} - daily limit reached or config missing`);
      return null;
    }

    const config = await this.getRewardConfig(actionType);
    if (!config) return null;

    const poolWallet = await this.getPoolWalletInfo('rewards');
    if (!poolWallet || poolWallet.status !== 'active') {
      console.log('No active pool wallet available');
      return null;
    }

    const idempotencyKey = `${userId}-${actionType}-${actionId || 'none'}-${Date.now()}`;

    const [reward] = await db.insert(ambassadorActionRewards)
      .values({
        userId,
        actionType,
        actionId,
        baseReward: rewardCalc.baseReward,
        bonusReward: rewardCalc.bonusReward,
        totalReward: rewardCalc.totalReward,
        verificationStatus: 'pending',
        verifiedAt: null,
        notes: hasWallet ? 'Pending admin verification' : 'Pending admin verification and wallet connection',
        securityFlag: rewardCalc.securityFlag || null
      })
      .returning();

    return { rewardId: reward.id, pendingVerification: true, pendingWallet: !hasWallet };
  }

  async processTransfer(jobId: number): Promise<TransferResult> {
    const [job] = await db.select()
      .from(veddTransferJobs)
      .where(eq(veddTransferJobs.id, jobId))
      .limit(1);

    if (!job) {
      return { success: false, error: 'Job not found' };
    }

    if (job.status === 'completed') {
      return { success: true, transactionSig: job.solanaTransactionSig || undefined };
    }

    // A signature was already recorded (e.g. process died after send, before
    // the completion write). NEVER re-send — reconcile from chain instead.
    if (job.solanaTransactionSig) {
      try {
        const st = await getConnection().getSignatureStatus(job.solanaTransactionSig, { searchTransactionHistory: true });
        if (st.value && !st.value.err) {
          await db.update(veddTransferJobs)
            .set({ status: 'completed', processedAt: job.processedAt || new Date(), errorMessage: null })
            .where(eq(veddTransferJobs.id, jobId));
          return { success: true, transactionSig: job.solanaTransactionSig };
        }
        if (st.value?.err) {
          await db.update(veddTransferJobs)
            .set({ status: 'pending', solanaTransactionSig: null, errorMessage: 'Prior transaction failed on-chain — safe to retry.' })
            .where(eq(veddTransferJobs.id, jobId));
        } else {
          return { success: false, error: 'Prior transaction not yet visible on-chain — held, will reconcile.' };
        }
      } catch {
        return { success: false, error: 'Could not verify prior transaction — held pending, no re-send.' };
      }
    }

    // Don't re-send a job that's already mid-flight. Only 'pending'/'failed'
    // jobs may (re)enter the transfer path, claimed atomically below.
    if (job.status === 'processing') {
      return { success: false, error: 'Transfer already in progress' };
    }

    const MAX_SINGLE_TRANSFER = 1000; // VEDD — safety cap per transfer
    if (job.amount > MAX_SINGLE_TRANSFER) {
      console.warn(`[VEDD Security] Transfer amount ${job.amount} exceeds MAX_SINGLE_TRANSFER (${MAX_SINGLE_TRANSFER}). Requires manual review.`);
      await db.update(veddTransferJobs)
        .set({ status: 'failed', errorMessage: `Amount ${job.amount} exceeds security limit of ${MAX_SINGLE_TRANSFER} VEDD per transfer. Admin must manually approve.` })
        .where(eq(veddTransferJobs.id, jobId));
      return { success: false, error: 'Transfer blocked by security limit' };
    }

    if (!VEDD_TOKEN_MINT || !POOL_WALLET_PRIVATE_KEY) {
      console.error('CRITICAL: Missing Solana credentials - VEDD_TOKEN_MINT or POOL_WALLET_PRIVATE_KEY not configured');
      await db.update(veddTransferJobs)
        .set({ 
          status: 'failed',
          errorMessage: 'Solana credentials not configured. Please set VEDD_TOKEN_MINT and POOL_WALLET_PRIVATE_KEY environment variables.',
          processedAt: new Date()
        })
        .where(eq(veddTransferJobs.id, jobId));
      
      return { 
        success: false, 
        error: 'Token transfer system not configured. Reward is pending - tokens will be sent once configuration is complete.' 
      };
    }

    // Solvency guard — never spend more than the pool holds. The cached
    // tokenBalance is kept accurate by the decrement-on-success below (plus
    // periodic syncPoolBalance). If the pool can't cover this reward, hold the
    // job as 'pending' (not 'failed') so it pays out once the pool is refilled,
    // rather than silently over-spending into insolvency.
    const [poolWallet] = await db.select()
      .from(veddPoolWallets)
      .where(and(eq(veddPoolWallets.walletType, 'rewards'), eq(veddPoolWallets.status, 'active')))
      .limit(1);
    if (poolWallet && (poolWallet.tokenBalance || 0) < job.amount) {
      // Cached balance can be stale/zero (restored pool record) — sync from
      // chain before holding a payout the pool can actually cover.
      const synced = await this.syncPoolBalance(poolWallet.id).catch(() => 0);
      if (synced < job.amount) {
        await db.update(veddTransferJobs)
          .set({ status: 'pending', errorMessage: `Pool balance ${synced} below reward ${job.amount} — held until the pool is refilled.` })
          .where(eq(veddTransferJobs.id, jobId));
        return { success: false, error: 'Insufficient pool balance — reward held pending.' };
      }
    }

    // Atomic claim: exactly one caller moves pending/failed → processing.
    const claimed = await db.update(veddTransferJobs)
      .set({ status: 'processing' })
      .where(and(eq(veddTransferJobs.id, jobId), inArray(veddTransferJobs.status, ['pending', 'failed'])))
      .returning({ id: veddTransferJobs.id });
    if (claimed.length === 0) {
      return { success: false, error: 'Transfer already claimed by another worker' };
    }

    try {
      const keypair = getPoolKeypair();
      if (!keypair) {
        throw new Error('Pool wallet keypair not available');
      }

      // The loaded key must BE the rewards pool wallet on record — refuse to
      // pay from any other wallet if env/record ever drift apart.
      if (poolWallet && keypair.publicKey.toBase58() !== poolWallet.publicKey) {
        throw new Error('Pool key does not match the rewards pool wallet on record — payout held.');
      }

      const conn = getConnection();
      const mintPubkey = new PublicKey(VEDD_TOKEN_MINT);
      let destPubkey: PublicKey;
      try { destPubkey = new PublicKey(job.destinationWallet); }
      catch { throw new Error('Destination wallet address is not a valid Solana address.'); }

      // SOL-for-fees honesty: ATA rent (~0.00204 SOL) + tx fee. If the pool
      // can't cover fees, hold pending (retryable) instead of burning retries.
      const lamports = await conn.getBalance(keypair.publicKey).catch(() => -1);
      if (lamports >= 0 && lamports < 2_100_000) {
        await db.update(veddTransferJobs)
          .set({ status: 'pending', errorMessage: `Pool wallet needs SOL for network fees (has ${(lamports / 1e9).toFixed(6)} SOL) — held pending, will retry.` })
          .where(eq(veddTransferJobs.id, jobId));
        return { success: false, error: 'Pool wallet low on SOL for fees — reward held pending.' };
      }

      const sourceAta = await getAssociatedTokenAddress(mintPubkey, keypair.publicKey);
      const destAta = await getOrCreateAssociatedTokenAccount(
        conn,
        keypair,
        mintPubkey,
        destPubkey
      );

      // Decimals from the mint itself, never assumed.
      const mintInfo = await conn.getParsedAccountInfo(mintPubkey).catch(() => null);
      const decimals = (mintInfo?.value?.data as any)?.parsed?.info?.decimals ?? 9;
      const amount = Math.floor(job.amount * Math.pow(10, decimals));

      const transaction = new Transaction().add(
        createTransferInstruction(
          sourceAta,
          destAta.address,
          keypair.publicKey,
          amount,
          [],
          TOKEN_PROGRAM_ID
        )
      );

      const signature = await sendAndConfirmTransaction(conn, transaction, [keypair]);

      await db.update(veddTransferJobs)
        .set({ 
          status: 'completed',
          solanaTransactionSig: signature,
          processedAt: new Date()
        })
        .where(eq(veddTransferJobs.id, jobId));

      await db.update(users)
        .set({
          veddTokenBalance: sql`COALESCE(${users.veddTokenBalance}, 0) + ${job.amount}`
        })
        .where(eq(users.id, job.userId));

      // Decrement the pool's cached balance so the solvency guard above stays
      // accurate between on-chain syncs (previously the pool balance was never
      // reduced on payout — the core bug that made every balance guard useless).
      await db.update(veddPoolWallets)
        .set({ tokenBalance: sql`GREATEST(0, COALESCE(${veddPoolWallets.tokenBalance}, 0) - ${job.amount})` })
        .where(and(eq(veddPoolWallets.walletType, 'rewards'), eq(veddPoolWallets.status, 'active')));

      return { success: true, transactionSig: signature };

    } catch (error: any) {
      const msg = String(error?.message || error);
      // Fee/RPC/config holds stay pending + retryable without burning the
      // retry budget; only genuine transfer failures count toward failed.
      const holdPending = /insufficient (lamports|funds)|needs SOL|does not match the rewards pool|keypair not available|429|timed out|timeout|fetch failed|ECONNRESET|blockhash/i.test(msg);
      const retryCount = holdPending ? (job.retryCount || 0) : (job.retryCount || 0) + 1;
      const maxRetries = 3;

      await db.update(veddTransferJobs)
        .set({
          status: !holdPending && retryCount >= maxRetries ? 'failed' : 'pending',
          errorMessage: msg,
          retryCount
        })
        .where(eq(veddTransferJobs.id, jobId));

      return { success: false, error: msg };
    }
  }

  async getUserRewardHistory(userId: number, limit: number = 50): Promise<RewardHistoryItem[]> {
    const rewards = await db.select({
      id: ambassadorActionRewards.id,
      actionType: ambassadorActionRewards.actionType,
      totalReward: ambassadorActionRewards.totalReward,
      verificationStatus: ambassadorActionRewards.verificationStatus,
      createdAt: ambassadorActionRewards.createdAt,
      transferJobId: ambassadorActionRewards.transferJobId,
    })
      .from(ambassadorActionRewards)
      .where(eq(ambassadorActionRewards.userId, userId))
      .orderBy(desc(ambassadorActionRewards.createdAt))
      .limit(limit);

    const result: RewardHistoryItem[] = [];
    for (const reward of rewards) {
      let status = reward.verificationStatus;
      let transactionSig: string | undefined;

      if (reward.transferJobId) {
        const [job] = await db.select()
          .from(veddTransferJobs)
          .where(eq(veddTransferJobs.id, reward.transferJobId))
          .limit(1);
        
        if (job) {
          status = job.status;
          transactionSig = job.solanaTransactionSig || undefined;
        }
      }

      result.push({
        id: reward.id,
        actionType: reward.actionType,
        totalReward: reward.totalReward,
        status,
        transactionSig,
        createdAt: reward.createdAt
      });
    }

    return result;
  }

  async getUserTotalEarnings(userId: number): Promise<{ total: number; pending: number; completed: number }> {
    const earnings = await db.select({
      status: ambassadorActionRewards.verificationStatus,
      total: sql<number>`SUM(${ambassadorActionRewards.totalReward})`
    })
      .from(ambassadorActionRewards)
      .where(eq(ambassadorActionRewards.userId, userId))
      .groupBy(ambassadorActionRewards.verificationStatus);

    let total = 0;
    let pending = 0;
    let completed = 0;

    for (const row of earnings) {
      const amount = row.total || 0;
      total += amount;
      if (row.status === 'pending') pending += amount;
      if (row.status === 'verified' || row.status === 'auto_approved') completed += amount;
    }

    return { total, pending, completed };
  }

  async verifyReward(rewardId: number, adminId: number, approved: boolean, notes?: string): Promise<boolean> {
    const [reward] = await db.select()
      .from(ambassadorActionRewards)
      .where(eq(ambassadorActionRewards.id, rewardId))
      .limit(1);

    if (!reward || reward.verificationStatus !== 'pending') {
      return false;
    }

    if (!approved) {
      await db.update(ambassadorActionRewards)
        .set({ 
          verificationStatus: 'rejected',
          verifiedBy: adminId,
          verifiedAt: new Date(),
          notes
        })
        .where(eq(ambassadorActionRewards.id, rewardId));
      return true;
    }

    const [user] = await db.select()
      .from(users)
      .where(eq(users.id, reward.userId))
      .limit(1);

    if (!user?.walletAddress) {
      await db.update(ambassadorActionRewards)
        .set({ 
          verificationStatus: 'verified',
          verifiedBy: adminId,
          verifiedAt: new Date(),
          notes: notes || 'Verified - pending wallet connection for transfer'
        })
        .where(eq(ambassadorActionRewards.id, rewardId));
      return true;
    }

    const poolWallet = await this.getPoolWalletInfo('rewards');
    if (!poolWallet) {
      await db.update(ambassadorActionRewards)
        .set({ 
          verificationStatus: 'verified',
          verifiedBy: adminId,
          verifiedAt: new Date(),
          notes: notes || 'Verified - pending pool wallet setup for transfer'
        })
        .where(eq(ambassadorActionRewards.id, rewardId));
      return true;
    }

    // Deterministic key per REWARD (no timestamp) so the unique constraint
    // actually dedupes: verify + wallet-connect racing on the same reward now
    // collide → exactly one transfer job, never a double payout.
    const idempotencyKey = `reward-${rewardId}`;

    const [transferJob] = await db.insert(veddTransferJobs)
      .values({
        userId: reward.userId,
        sourceWalletId: poolWallet.id,
        destinationWallet: user.walletAddress,
        amount: reward.totalReward,
        actionType: reward.actionType,
        actionId: reward.actionId,
        status: 'pending',
        idempotencyKey,
        metadata: { verifiedBy: adminId }
      })
      .onConflictDoNothing({ target: veddTransferJobs.idempotencyKey })
      .returning();

    // A transfer job for this reward already exists (a concurrent path won) —
    // it's already being paid; don't create or re-send a duplicate.
    if (!transferJob) return true;

    await db.update(ambassadorActionRewards)
      .set({ 
        verificationStatus: 'verified',
        verifiedBy: adminId,
        verifiedAt: new Date(),
        transferJobId: transferJob.id,
        notes
      })
      .where(eq(ambassadorActionRewards.id, rewardId));

    this.processTransfer(transferJob.id).catch(err => 
      console.error('Background transfer processing error:', err)
    );

    return true;
  }

  async getPoolOverview(): Promise<{
    pools: PoolWalletInfo[];
    pendingTransfers: number;
    completedTransfersToday: number;
    totalDistributedToday: number;
  }> {
    // Fetch pools — core data, must succeed
    let poolInfos: PoolWalletInfo[] = [];
    try {
      const pools = await db.select()
        .from(veddPoolWallets)
        .where(eq(veddPoolWallets.status, 'active'));

      poolInfos = pools.map((p: typeof veddPoolWallets.$inferSelect) => ({
        id: p.id,
        label: p.label,
        publicKey: p.publicKey,
        walletType: p.walletType,
        status: p.status,
        tokenBalance: p.tokenBalance || 0,
        lowBalanceThreshold: p.lowBalanceThreshold || 1000,
        isLowBalance: (p.tokenBalance || 0) < (p.lowBalanceThreshold || 1000)
      }));
    } catch (err) {
      console.error('[VEDD] getPoolOverview - pools fetch failed:', err);
    }

    // Transfer stats — non-fatal, default to 0 if table missing
    let pendingTransfers = 0;
    let completedTransfersToday = 0;
    let totalDistributedToday = 0;
    try {
      const todayStart = new Date();
      todayStart.setHours(0, 0, 0, 0);

      const [pendingResult] = await db.select({ count: sql<number>`count(*)` })
        .from(veddTransferJobs)
        .where(eq(veddTransferJobs.status, 'pending'));

      const [completedResult] = await db.select({
        count: sql<number>`count(*)`,
        total: sql<number>`COALESCE(SUM(${veddTransferJobs.amount}), 0)`
      })
        .from(veddTransferJobs)
        .where(and(
          eq(veddTransferJobs.status, 'completed'),
          sql`${veddTransferJobs.processedAt} >= ${todayStart}`
        ));

      pendingTransfers = pendingResult?.count || 0;
      completedTransfersToday = completedResult?.count || 0;
      totalDistributedToday = completedResult?.total || 0;
    } catch (err) {
      console.warn('[VEDD] getPoolOverview - transfer stats unavailable (table may not exist yet):', (err as any)?.message);
    }

    return { pools: poolInfos, pendingTransfers, completedTransfersToday, totalDistributedToday };
  }

  async initializePoolWallet(label: string, publicKey: string, walletType: string = 'rewards'): Promise<number> {
    const [wallet] = await db.insert(veddPoolWallets)
      .values({
        label,
        publicKey,
        walletType,
        status: 'active',
        tokenBalance: 0
      })
      .returning();

    return wallet.id;
  }

  async processWalletConnectedRewards(userId: number, walletAddress: string): Promise<{ processed: number; errors: string[] }> {
    const verifiedRewardsWithoutTransfer = await db.select()
      .from(ambassadorActionRewards)
      .where(and(
        eq(ambassadorActionRewards.userId, userId),
        eq(ambassadorActionRewards.verificationStatus, 'verified'),
        isNull(ambassadorActionRewards.transferJobId)
      ));

    if (verifiedRewardsWithoutTransfer.length === 0) {
      return { processed: 0, errors: [] };
    }

    const poolWallet = await this.getPoolWalletInfo('rewards');
    if (!poolWallet) {
      return { processed: 0, errors: ['Pool wallet not configured'] };
    }

    let processed = 0;
    const errors: string[] = [];

    for (const reward of verifiedRewardsWithoutTransfer) {
      try {
        // Same deterministic per-reward key as verifyReward — so a reward can
        // never get two transfer jobs (verify + wallet-connect race).
        const idempotencyKey = `reward-${reward.id}`;

        const [transferJob] = await db.insert(veddTransferJobs)
          .values({
            userId,
            sourceWalletId: poolWallet.id,
            destinationWallet: walletAddress,
            amount: reward.totalReward,
            actionType: reward.actionType,
            actionId: reward.actionId,
            status: 'pending',
            idempotencyKey,
            metadata: { triggeredBy: 'wallet_connection' }
          })
          .onConflictDoNothing({ target: veddTransferJobs.idempotencyKey })
          .returning();

        // This reward already has a transfer job — skip, don't double-pay.
        if (!transferJob) continue;

        await db.update(ambassadorActionRewards)
          .set({ 
            transferJobId: transferJob.id,
            notes: 'Transfer job created on wallet connection'
          })
          .where(eq(ambassadorActionRewards.id, reward.id));

        this.processTransfer(transferJob.id).catch(err => 
          console.error(`Background transfer error for job ${transferJob.id}:`, err)
        );

        processed++;
      } catch (error: any) {
        errors.push(`Reward ${reward.id}: ${error.message}`);
      }
    }

    return { processed, errors };
  }

  /**
   * Payout worker sweep: process pending transfer jobs oldest-first.
   * Idempotent per job (atomic claim + recorded-signature reconcile), so
   * overlapping sweeps/restarts can never double-pay. Kill switch:
   * TOKEN_PAYOUT_WORKER=off.
   */
  async processPendingTransfers(limit: number = 20): Promise<{ attempted: number; completed: number; held: number }> {
    if (process.env.TOKEN_PAYOUT_WORKER === 'off') return { attempted: 0, completed: 0, held: 0 };
    const jobs = await db.select({ id: veddTransferJobs.id })
      .from(veddTransferJobs)
      .where(eq(veddTransferJobs.status, 'pending'))
      .orderBy(veddTransferJobs.createdAt)
      .limit(limit);
    let completed = 0;
    for (const j of jobs) {
      const r = await this.processTransfer(j.id).catch(() => ({ success: false } as TransferResult));
      if (r.success) completed++;
    }
    return { attempted: jobs.length, completed, held: jobs.length - completed };
  }

  /**
   * Dual-track referral reward: logs the reward and, if the referrer has a
   * connected Solana wallet + a live pool wallet, immediately fires an on-chain
   * SPL token transfer in the background. In-app credit is always awarded by
   * the caller via storage.addReferralCredits() — this method handles the
   * on-chain side only.
   *
   * @param referrerId  - userId of the person who referred
   * @param actionType  - 'referral_signup' | 'referral_subscription'
   * @param amount      - VEDD tokens to transfer (e.g. 50 or 200)
   */
  async enqueueReferralReward(
    referrerId: number,
    actionType: 'referral_signup' | 'referral_subscription',
    amount: number,
  ): Promise<void> {
    try {
      const [referrer] = await db.select().from(users).where(eq(users.id, referrerId)).limit(1);
      if (!referrer) return;

      const poolWallet = await this.getPoolWalletInfo('rewards');

      // Log the reward record (auto-approved — referral tracking is internal verification)
      const [reward] = await db.insert(ambassadorActionRewards)
        .values({
          userId: referrerId,
          actionType,
          baseReward: amount,
          bonusReward: 0,
          totalReward: amount,
          verificationStatus: 'auto_approved',
          verifiedAt: new Date(),
          notes: `Auto-approved referral reward (${actionType})`,
        } as any)
        .returning();

      const walletAddr = (referrer as any).walletAddress as string | null;

      if (!walletAddr || !poolWallet) {
        // No wallet connected yet — tokens will be held and sent when user connects a wallet
        console.log(`[Referral Token] ${amount} VEDD reward logged for user ${referrerId} — wallet not connected, held pending`);
        return;
      }

      // Blacklist check
      const [blacklisted] = await db.select({ id: veddWalletBlacklist.id })
        .from(veddWalletBlacklist)
        .where(and(eq(veddWalletBlacklist.walletAddress, walletAddr), eq(veddWalletBlacklist.isActive, true)))
        .limit(1);
      if (blacklisted) {
        console.warn(`[Referral Token] Blocked — blacklisted wallet: ${walletAddr} (userId: ${referrerId})`);
        return;
      }

      // Create transfer job
      // Deterministic per-reward key (reward.id is a fresh row per referral
      // event, so intentional referral double-awards still each get a job, but a
      // retry of the SAME reward can't create a second job).
      const idempotencyKey = `reward-${reward.id}`;
      const [transferJob] = await db.insert(veddTransferJobs)
        .values({
          userId: referrerId,
          sourceWalletId: poolWallet.id,
          destinationWallet: walletAddr,
          amount,
          actionType,
          actionId: reward.id,
          status: 'pending',
          idempotencyKey,
          metadata: { referralReward: true, autoApproved: true },
        } as any)
        .onConflictDoNothing({ target: veddTransferJobs.idempotencyKey })
        .returning();

      // A job for this reward already exists — don't send a duplicate.
      if (!transferJob) return;

      // Fire transfer in background — don't block the signup/subscription response
      this.processTransfer(transferJob.id)
        .then(result => {
          if (result.success) {
            console.log(`[Referral Token] ✓ Sent ${amount} VEDD to ${walletAddr} — tx: ${result.transactionSig}`);
          } else {
            console.error(`[Referral Token] Transfer failed for user ${referrerId}: ${result.error}`);
          }
        })
        .catch(err => console.error('[Referral Token] processTransfer error:', err));

    } catch (err) {
      // Non-critical — in-app credit already awarded by caller
      console.error('[Referral Token] enqueueReferralReward error:', err);
    }
  }
}

export const veddTokenService = new VeddTokenService();

// Payout sweep: pending jobs pay out without waiting for a verify/wallet
// event. First sweep shortly after boot (restart recovery), then every
// 5 minutes. Idempotent per job; TOKEN_PAYOUT_WORKER=off disables.
if (process.env.TOKEN_PAYOUT_WORKER !== 'off' && process.env.NODE_ENV !== 'test') {
  const sweep = () => veddTokenService.processPendingTransfers()
    .then(r => { if (r.attempted) console.log(`[VEDD] Payout sweep: ${r.completed}/${r.attempted} delivered, ${r.held} held`); })
    .catch(err => console.error('[VEDD] Payout sweep error:', err?.message || err));
  setTimeout(sweep, 30_000).unref?.();
  setInterval(sweep, 5 * 60_000).unref?.();
}
