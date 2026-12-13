/**
 * Provider credit bench for media generation (video/image).
 *
 * Live failure Dec 13, 2026: Replicate ran out of credit (402 Insufficient
 * credit) and every video/image job kept hammering it scene after scene,
 * job after job, dying with a generic error — even though OpenRouter (the
 * funded provider) sits first in the chain. A 402 is not transient: the
 * account needs a human top-up, so the provider is BENCHED for a cooldown
 * (same idea as ai-key-health.ts for LLM keys) and every chain skips it
 * until the bench expires or a success clears it. The bench state is also
 * surfaced in job meta / friendly errors so the UI can say "top-up needed"
 * instead of spinning.
 *
 * In-memory by design: a restart re-probes once, gets a fresh 402, and
 * re-benches — cheap and self-healing after Chris tops up + restarts, or
 * after the cooldown lapses.
 */

export type MediaProvider = 'replicate' | 'openrouter' | 'openai' | 'fal';

export const CREDIT_BENCH_MS = Number(process.env.MEDIA_CREDIT_BENCH_MS || 6 * 60 * 60 * 1000);

interface BenchRecord { until: number; reason: string; at: number }
const benches = new Map<MediaProvider, BenchRecord>();

/** True when an HTTP status / error message means "out of credit/quota"
 *  (a human top-up problem), as opposed to a transient failure. */
export function isCreditOut(status: number | undefined, message: string | undefined): boolean {
  if (status === 402) return true;
  const m = String(message || '');
  return /insufficient (credit|credits|quota|balance|funds)|out of credit|payment required|billing.*(hard limit|quota)/i.test(m);
}

/** Bench a provider after a credit-out failure. Returns the record. */
export function benchProvider(provider: MediaProvider, reason: string, now = Date.now()): BenchRecord {
  const rec = { until: now + CREDIT_BENCH_MS, reason: String(reason).slice(0, 200), at: now };
  benches.set(provider, rec);
  console.warn(`[provider-credit] ${provider} benched until ${new Date(rec.until).toISOString()} — ${rec.reason}`);
  return rec;
}

/** Record a provider outcome: credit-out benches it, success clears it. */
export function recordProviderOutcome(
  provider: MediaProvider,
  outcome: { ok: boolean; status?: number; message?: string },
  now = Date.now(),
): void {
  if (outcome.ok) { benches.delete(provider); return; }
  if (isCreditOut(outcome.status, outcome.message)) {
    benchProvider(provider, outcome.message || `${provider} ${outcome.status} insufficient credit`, now);
  }
}

export function isProviderBenched(provider: MediaProvider, now = Date.now()): boolean {
  const rec = benches.get(provider);
  if (!rec) return false;
  if (rec.until <= now) { benches.delete(provider); return false; }
  return true;
}

/** Snapshot for job meta / UI: which providers need a top-up right now. */
export function creditBenchSnapshot(now = Date.now()): Array<{ provider: MediaProvider; until: string; reason: string }> {
  const out: Array<{ provider: MediaProvider; until: string; reason: string }> = [];
  for (const [provider, rec] of Array.from(benches.entries())) {
    if (rec.until <= now) { benches.delete(provider); continue; }
    out.push({ provider, until: new Date(rec.until).toISOString(), reason: rec.reason });
  }
  return out;
}

/** Friendly top-up line for a benched provider, or null when not benched. */
export function topUpMessage(provider: MediaProvider, now = Date.now()): string | null {
  if (!isProviderBenched(provider, now)) return null;
  const name = provider === 'replicate' ? 'Replicate' : provider === 'openrouter' ? 'OpenRouter' : provider === 'openai' ? 'OpenAI' : 'fal';
  return `${name} is out of credit — top-up needed before it can generate again.`;
}

/** Test hook. */
export function clearProviderBenches(): void { benches.clear(); }
