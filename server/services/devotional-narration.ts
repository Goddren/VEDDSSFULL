// ── Devotional narration in G's voice (Dec 13, 2026) ─────────────────
// Chris: devotional Listen must be G's voice, not robotic. The staged
// mp3 was often missing and ListenButton silently fell back to browser
// speechSynthesis. Now narration generates server-side through the
// direct ElevenLabs path ABBA TTS uses first, with G's voice
// (Yusuf Hakeem Kiser, urban_male preset) and canonical voice
// settings. OpenRouter speech is NOT used here: it cannot carry
// voice_settings and Chris heard a different speaker from that
// path (Dec 29, 2026) — wrong voice is worse than captions only.
// Cached at
// /lesson-media/audio/devotional/{date}.mp3. Generated on first Listen
// request and when the daily devotional is created. Kill switch:
// DEVOTIONAL_NARRATION=off. No robotic fallback anywhere in this path.
import { promises as fs } from 'fs';
import path from 'path';

/** G's voice — Yusuf Hakeem Kiser (urban_male preset, same as ABBA). */
export const G_VOICE_ID = 'nJvj5shg2xu1GKGxqfkE';
export const G_VOICE_MODEL = 'eleven_turbo_v2_5';
export const G_VOICE_SETTINGS = {
  stability: 0.32, similarity_boost: 0.8, style: 0.4, use_speaker_boost: true,
} as const;
/** Bump when voice/provider/settings change: busts wrong-voice cache. */
export const G_VOICE_CACHE_VERSION = 'gvoice-v2-direct-el';

export function devotionalNarrationPath(date: string): string {
  const dir = process.env.LESSON_MEDIA_DIR || '/opt/vedd-media';
  return path.join(dir, 'audio', 'devotional', `${date}.mp3`);
}

export function devotionalNarrationText(d: Record<string, any>): string {
  const prayer = Array.isArray(d.prayer_points) ? d.prayer_points : [];
  return [d.title, d.scripture_text, d.scripture, d.reflection, ...prayer, d.affirmation, d.trading_tie_in]
    .filter(Boolean).join('. ')
    .replace(/https?:\/\/\S+/g, '').replace(/[*_~`#>]/g, '').replace(/\s+/g, ' ').trim()
    .slice(0, 6000);
}

/** Sentence chunks under the speech endpoint's comfortable size. */
export function chunkNarration(text: string, max = 900): string[] {
  const sentences = text.match(/[^.!?]+[.!?]+["']?|\S[^.!?]*$/g) || [text];
  const chunks: string[] = [];
  let cur = '';
  for (const s of sentences) {
    const piece = s.trim();
    if (!piece) continue;
    if ((cur + ' ' + piece).trim().length > max && cur) { chunks.push(cur.trim()); cur = piece; }
    else cur = (cur + ' ' + piece).trim();
  }
  if (cur) chunks.push(cur);
  return chunks;
}

const inFlight = new Map<string, Promise<string>>();

/** Speakable cleanup shared by every G-voice narration. */
export function gVoiceText(raw: string): string {
  return String(raw || '')
    .replace(/\[YOUR REFERRAL LINK\]/gi, 'your referral link')
    .replace(/\[Referrer's Name\]/gi, 'your referrer')
    .replace(/\[Name\]/gi, 'friend')
    .replace(/\[Your Name\]/gi, 'your ambassador')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[\u2600-\u27BF\u2190-\u21FF\uFE0F]|\uD83C[\uDF00-\uDFFF]|\uD83D[\uDC00-\uDE4F\uDE80-\uDEFF]|\uD83E[\uDD00-\uDDFF]/g, ' ')
    .replace(/[*_~`#>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Ensure a cached G-voice mp3 for arbitrary canonical text exists
 *  (devotional, ambassador sales script sections). Cache key is a
 *  safe slug; text hash in the filename busts stale script edits. */
export async function ensureGVoiceNarration(
  cacheKey: string, rawText: string, apiKey?: string | string[],
): Promise<string> {
  if (!/^[a-z0-9][a-z0-9-]{0,60}$/.test(cacheKey)) throw new Error('bad cache key');
  const { createHash } = await import('crypto');
  const text = gVoiceText(rawText).slice(0, 40000);
  const hash = createHash('sha256').update(`${G_VOICE_CACHE_VERSION}|${G_VOICE_ID}|${G_VOICE_MODEL}|${JSON.stringify(G_VOICE_SETTINGS)}|${text}`).digest('hex').slice(0, 10);
  const dir = process.env.LESSON_MEDIA_DIR || '/opt/vedd-media';
  const file = path.join(dir, 'audio', 'g-voice', `${cacheKey}-${hash}.mp3`);
  return ensureNarrationFile(cacheKey, file, text, apiKey);
}

/** Ensure the cached G-voice mp3 exists; generate it if missing.
 *  Returns the file path. Throws with an honest reason on failure —
 *  callers surface it, never substitute a robotic voice. */
export async function ensureDevotionalNarration(
  date: string, devotional: Record<string, any>,
): Promise<string> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('bad date');
  return ensureNarrationFile(date, devotionalNarrationPath(date), devotionalNarrationText(devotional));
}

async function ensureNarrationFile(
  key: string, file: string, text: string, apiKey?: string | string[],
): Promise<string> {
  try {
    const st = await fs.stat(file);
    if (st.size > 1000) return file;
  } catch { /* generate below */ }
  const existing = inFlight.get(key);
  if (existing) return existing;
  const job = (async () => {
    if (process.env.DEVOTIONAL_NARRATION === 'off') throw new Error('narration disabled');
    // Try every distinct direct key (signed-in user's stored key first,
    // then platform env). A stale/revoked stored key must not block a
    // working env key — that was the Dec 30 silent-explainer bug shape.
    const elKeys = [...new Set([...(Array.isArray(apiKey) ? apiKey : [apiKey]), process.env.ELEVENLABS_API_KEY]
      .map((k) => (k || '').trim()).filter(Boolean))];
    if (!elKeys.length) throw new Error('no_key: no direct ElevenLabs key configured for G-voice narration — captions only, no substitute voice');
    if (!text) throw new Error('no speakable text');
    const chunks = chunkNarration(text);
    let parts: Buffer[] = [];
    let lastError = '';
    for (const elKey of elKeys) {
      parts = [];
      try {
        for (const chunk of chunks) {
          const ctrl = new AbortController();
          const timer = setTimeout(() => ctrl.abort(), 60000);
          let res: Response;
          try {
            res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${G_VOICE_ID}`, {
              method: 'POST', signal: ctrl.signal,
              headers: { 'xi-api-key': elKey, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
              body: JSON.stringify({ text: chunk, model_id: G_VOICE_MODEL, voice_settings: G_VOICE_SETTINGS }),
            });
          } finally { clearTimeout(timer); }
          if (!res.ok) {
            const detail = (await res.text().catch(() => '')).replace(/sk_[A-Za-z0-9_-]+/g, '[redacted]').slice(0, 160);
            throw new Error(`provider_${res.status}: G-voice narration failed (${res.status}) ${detail}`);
          }
          const buf = Buffer.from(await res.arrayBuffer());
          if (buf.length < 100) throw new Error('provider_empty: G-voice narration returned no audio');
          parts.push(buf);
        }
        lastError = '';
        break;
      } catch (e: any) {
        lastError = e?.message || 'provider_error';
        console.warn(`[g-voice-narration] ${key} direct key attempt failed:`, lastError);
      }
    }
    if (lastError || !parts.length) throw new Error(lastError || 'provider_empty: G-voice narration returned no audio');
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp-${process.pid}`;
    await fs.writeFile(tmp, Buffer.concat(parts));
    await fs.rename(tmp, file);
    console.log(`[g-voice-narration] ${key} mp3 cached (${parts.length} chunk(s))`);
    return file;
  })();
  inFlight.set(key, job);
  try { return await job; } finally { inFlight.delete(key); }
}
