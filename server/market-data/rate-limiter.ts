import { RateLimitConfig } from './types';

export class RateLimiter {
  private requests: Map<string, number[]> = new Map();
  private configs: Map<string, RateLimitConfig> = new Map();
  
  registerProvider(provider: string, config: RateLimitConfig): void {
    this.configs.set(provider, config);
    this.requests.set(provider, []);
  }
  
  async checkLimit(provider: string): Promise<boolean> {
    const config = this.configs.get(provider);
    if (!config) return true;
    
    const timestamps = this.requests.get(provider) || [];
    const now = Date.now();
    
    const validTimestamps = timestamps.filter(t => now - t < config.windowMs);
    this.requests.set(provider, validTimestamps);
    
    return validTimestamps.length < config.maxRequests;
  }
  
  recordRequest(provider: string): void {
    const timestamps = this.requests.get(provider) || [];
    timestamps.push(Date.now());
    this.requests.set(provider, timestamps);
  }
  
  /**
   * Bounded wait (Dec 14 scan-hang fix): the old unbounded while-loop queued
   * callers for MINUTES when a scan needed more calls than the per-minute
   * budget (24 calls vs free-tier 8/min = 3min+ inside one scan, blowing the
   * 300s scan watchdog). Now a caller that cannot get a slot within
   * maxWaitMs (env RATE_LIMIT_MAX_WAIT_MS, default 20s) throws fast so the
   * pair is skipped honestly this cycle and retried next scan, instead of
   * silently stalling every pair behind it. recordRequest semantics are
   * unchanged — callers still record only when they actually fire.
   */
  async waitForSlot(provider: string, maxWaitMs?: number): Promise<void> {
    const config = this.configs.get(provider);
    if (!config) return;
    const cap = maxWaitMs ?? (Number(process.env.RATE_LIMIT_MAX_WAIT_MS) || 20_000);
    const deadline = Date.now() + cap;
    while (!(await this.checkLimit(provider))) {
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new Error(`Rate limit wait exceeded for ${provider}: no slot within ${cap}ms (${config.maxRequests}/${Math.round(config.windowMs / 1000)}s budget full) — skipping this cycle`);
      }
      await new Promise(resolve => setTimeout(resolve, Math.min(250, remaining)));
    }
  }
  
  getRemainingRequests(provider: string): number {
    const config = this.configs.get(provider);
    if (!config) return Infinity;
    
    const timestamps = this.requests.get(provider) || [];
    const now = Date.now();
    const validTimestamps = timestamps.filter(t => now - t < config.windowMs);
    
    return Math.max(0, config.maxRequests - validTimestamps.length);
  }
}

export const rateLimiter = new RateLimiter();
