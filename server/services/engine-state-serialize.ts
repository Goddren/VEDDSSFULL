/**
 * JSON-safe copy of FX engine state for API responses.
 *
 * EngineState carries internal-only fields (keys starting with "_": caches,
 * generations, and — before Dec 15, 2026 — a setInterval Timeout) plus Sets.
 * Spreading raw state into res.json threw "Converting circular structure to
 * JSON", the /api/vedd-live-engine/status response hung, and the dashboard
 * never flipped from "Ignite Engine" to "ENGINE ACTIVE" even though the
 * engine was running. Strip internals, convert Sets/Maps, drop
 * timers/functions/non-plain objects, break cycles.
 */
export function serializeEngineState(state: any): Record<string, any> | null {
  if (!state) return null;
  const seen = new WeakSet<object>();
  const clean = (v: any): any => {
    if (v === null || v === undefined) return v;
    if (typeof v === 'function') return undefined;
    if (typeof v !== 'object') return v;
    if (v instanceof Date) return v.toISOString();
    if (v instanceof Set) return Array.from(v).map(clean);
    if (v instanceof Map) return Object.fromEntries(Array.from(v.entries()).map(([k, val]) => [k, clean(val)]));
    // Timer handles and other non-plain objects are internal machinery.
    const proto = Object.getPrototypeOf(v);
    if (!Array.isArray(v) && proto !== Object.prototype && proto !== null) return undefined;
    if (seen.has(v)) return undefined;
    seen.add(v);
    if (Array.isArray(v)) return v.map(clean);
    const out: Record<string, any> = {};
    for (const [k, val] of Object.entries(v)) {
      if (k.startsWith('_')) continue;
      const c = clean(val);
      if (c !== undefined) out[k] = c;
    }
    return out;
  };
  return clean(state);
}
