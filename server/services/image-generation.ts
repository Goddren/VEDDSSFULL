/**
 * Shared on-brand image generation for VEDD content surfaces (blog posts,
 * devotionals, Ambassador Prime social content, Content Studio cards, etc).
 * ALL generation routes through OpenRouter FIRST (Chris, Dec 13, 2026:
 * "This should be going to open router" — same funded OPENROUTER_API_KEY
 * the working TTS/video paths use). Direct OpenAI and Replicate FLUX are
 * last-resort fallbacks only, never primary. A provider that answers 402
 * (out of credit) is benched (provider-credit.ts) and skipped until the
 * bench expires — Dec 13, 2026 every job hammered a credit-out Replicate.
 */
import { OpenAI } from 'openai';
import { isProviderBenched, recordProviderOutcome } from './provider-credit';
import { persistBuffer } from './content-asset-store';

/** OpenAI image model. dall-e-3 was retired for this account (live 400
 *  "model 'dall-e-3' does not exist", Dec 13, 2026) — gpt-image-1 is the
 *  current model and returns b64_json instead of a URL. Env-swappable. */
export const OPENAI_IMAGE_MODEL = process.env.OPENAI_IMAGE_MODEL || 'gpt-image-1';

// Appended to every generated-image prompt so content stays visually on-brand
// regardless of what the caller's own prompt describes. Palette pulled from
// client/src/index.css: dark navy/charcoal background (hsl(220,15%,8%)),
// vivid orange-red primary accent (hsl(10,100%,55%)).
export const BRAND_STYLE_SUFFIX = ', in the visual style of a modern fintech trading platform: deep navy and charcoal background, vivid orange-red accent highlights, clean sharp UI elements, professional dark-mode dashboard aesthetic, high contrast, no clutter';

// VEDD's Content Style Guide defines 3 carousel/post background templates.
// These describe TEXTURE AND MOOD ONLY — never ask the model to render the
// VEDD logo, wordmark, tagline, or any caption text: AI image models render
// legible text/logos unreliably, and the real logo/text gets baked on
// separately (client BrandedCard overlay, or slide-flattener.ts server-side).
export type ContentTemplate = 'dark-minimal' | 'bold-editorial' | 'scripture' | 'blog-cover';

const TEMPLATE_BACKGROUND_SUFFIX: Record<ContentTemplate, string> = {
  'dark-minimal': ', background only: near-black (#0A0A0B) with a subtle fine film-grain/noise texture, moody and minimal, no text, no logos, no words, no letters anywhere in the frame',
  'bold-editorial': ', background only: crumpled/textured paper in a warm red-coral tone (#E8604F to #E86B5A range), soft creases and folds catching light, bold and energetic, no text, no logos, no words, no letters anywhere in the frame',
  'scripture': ', background only: dark carbon-fiber woven texture with a subtle repeating dot pattern, near-black, calm and reflective mood, no text, no logos, no words, no letters anywhere in the frame',
  'blog-cover': ', a photographic scene with a soft dark gradient overlay suitable for a news/article cover, cinematic depth of field, no text, no logos, no words, no letters anywhere in the frame',
};

// VEDD's audience and representation direction: this platform speaks to
// inner-city communities building wealth through trading — the people shown
// should reflect that, not a generic stock-photo cast. Appended to every
// generated-image prompt alongside the brand suffix above.
export const HUMAN_STYLE_SUFFIX = '. If depicting people: they are Black, Brown, or Indigenous people of color with natural skin tones, styled in contemporary urban/hip-hop-inspired fashion (streetwear, fresh sneakers, gold chains, fitted caps), shown with smartphones and modern tech, in authentic inner-city settings — no generic stock-photo corporate look.';

export interface GeneratedImage {
  url: string;
  provider: 'openrouter-image' | 'openai-image' | 'replicate-flux-schnell';
}

/** OpenRouter image model (primary route). Env-swappable. */
export const OPENROUTER_IMAGE_MODEL = process.env.OPENROUTER_IMAGE_MODEL || 'google/gemini-2.5-flash-image';

// ── OpenRouter image generation (PRIMARY) ───────────────────────────────────
// Chat-completions image modality on the platform OPENROUTER_API_KEY —
// the same key/config path as OpenRouter video + ElevenLabs TTS.
async function generateOpenRouterImage(prompt: string): Promise<string | null> {
  const apiKey = process.env.OPENROUTER_API_KEY;
  if (!apiKey || isProviderBenched('openrouter')) return null;
  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://veddbuild.com',
        'X-Title': 'VEDDBuild',
      },
      body: JSON.stringify({
        model: OPENROUTER_IMAGE_MODEL,
        messages: [{ role: 'user', content: prompt }],
        modalities: ['image', 'text'],
      }),
      signal: AbortSignal.timeout(90000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      recordProviderOutcome('openrouter', { ok: false, status: res.status, message: body.slice(0, 300) });
      console.error('[image-generation] OpenRouter image error:', res.status, body.slice(0, 300));
      return null;
    }
    const data: any = await res.json();
    const msg = data?.choices?.[0]?.message;
    const imgUrl: string | undefined =
      msg?.images?.[0]?.image_url?.url || msg?.images?.[0]?.url ||
      (Array.isArray(msg?.content) ? msg.content.find((c: any) => c?.type === 'image_url')?.image_url?.url : undefined);
    if (!imgUrl) {
      console.error('[image-generation] OpenRouter image returned no image');
      return null;
    }
    recordProviderOutcome('openrouter', { ok: true });
    if (imgUrl.startsWith('data:')) {
      const m = imgUrl.match(/^data:([^;]+);base64,(.*)$/s);
      if (m) {
        const saved = await persistBuffer(Buffer.from(m[2], 'base64'), m[1]).catch(() => null);
        if (saved) return saved.url;
      }
    }
    return imgUrl;
  } catch (e: any) {
    recordProviderOutcome('openrouter', { ok: false, message: e?.message });
    console.error('[image-generation] OpenRouter image error:', e.message);
    return null;
  }
}

// ── OpenAI image generation (last-resort fallback) ─────────────────────────────────────────────────
async function generateOpenAiImage(prompt: string): Promise<string | null> {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey || isProviderBenched('openai')) return null;
  try {
    const openai = new OpenAI({ apiKey, maxRetries: 2, timeout: 60000 });
    const res: any = await openai.images.generate({
      model: OPENAI_IMAGE_MODEL,
      prompt,
      n: 1,
      size: '1024x1024',
      ...(OPENAI_IMAGE_MODEL.startsWith('gpt-image') ? {} : { quality: 'standard' as const }),
    } as any);
    const item = res.data?.[0];
    recordProviderOutcome('openai', { ok: true });
    if (item?.url) return item.url;
    if (item?.b64_json) {
      // gpt-image-* returns base64, not a URL — persist into the asset
      // store so callers keep getting a fetchable app URL.
      const saved = await persistBuffer(Buffer.from(item.b64_json, 'base64'), 'image/png').catch(() => null);
      if (saved) return saved.url;
      return `data:image/png;base64,${item.b64_json}`;
    }
    return null;
  } catch (e: any) {
    const status = e?.status ?? e?.statusCode;
    recordProviderOutcome('openai', { ok: false, status, message: e?.message });
    console.error('[image-generation] OpenAI image error:', status ?? '', e.message);
    return null;
  }
}

// ── Replicate (FLUX.1-schnell) image generation — cheaper fallback for DALL-E ──
// FLUX.1-schnell is fast (usually <1s) but the synchronous `Prefer: wait`
// response can still come back as "starting"/"processing" (202) rather than
// a finished result, especially for longer prompts — so we poll the
// prediction's own status URL until it settles instead of assuming the first
// response is final.
async function generateFluxImage(prompt: string, retriesLeft = 2): Promise<string | null> {
  const apiKey = process.env.REPLICATE_API_TOKEN;
  if (!apiKey || isProviderBenched('replicate')) return null;
  try {
    const res = await fetch('https://api.replicate.com/v1/models/black-forest-labs/flux-schnell/predictions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Prefer: 'wait',
      },
      body: JSON.stringify({ input: { prompt, aspect_ratio: '1:1', output_format: 'png' } }),
      // Replicate's own `Prefer: wait` window can run right up to ~60s
      // (observed 60.7s in testing) before it gives up and returns 202
      // "starting" instead of a finished result — a 60000ms client-side
      // abort loses that race and throws "aborted due to timeout" instead
      // of falling through to the poll loop below. Give it headroom.
      signal: AbortSignal.timeout(75000),
    });
    if (res.status === 429 && retriesLeft > 0) {
      // Low-credit Replicate accounts get throttled to a handful of
      // requests/minute with a burst of 1 — real when generating several
      // images back to back (e.g. one per carousel slide). Replicate tells
      // us how long to wait in the error body.
      const body = await res.text().catch(() => '');
      let retryAfterSeconds = 10;
      try { retryAfterSeconds = JSON.parse(body)?.retry_after ?? retryAfterSeconds; } catch { /* use default */ }
      console.warn(`[image-generation] Replicate FLUX rate-limited, retrying in ${retryAfterSeconds}s (${retriesLeft} retries left)`);
      await new Promise((resolve) => setTimeout(resolve, (retryAfterSeconds + 1) * 1000));
      return generateFluxImage(prompt, retriesLeft - 1);
    }
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      recordProviderOutcome('replicate', { ok: false, status: res.status, message: body.slice(0, 300) });
      console.error('[image-generation] Replicate FLUX error:', res.status, body.slice(0, 300));
      return null;
    }
    let data = await res.json() as any;

    const getUrl = data?.urls?.get;
    for (let i = 0; i < 20 && getUrl && (data.status === 'starting' || data.status === 'processing'); i++) {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      const poll = await fetch(getUrl, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(15000),
      });
      if (!poll.ok) break;
      data = await poll.json();
    }

    if (data.status !== 'succeeded') {
      console.error('[image-generation] Replicate FLUX did not complete in time:', data.status, data.error ?? '');
      return null;
    }
    const output = data?.output;
    const url = Array.isArray(output) ? output[0] : output;
    if (url) recordProviderOutcome('replicate', { ok: true });
    return url ?? null;
  } catch (e: any) {
    console.error('[image-generation] Replicate FLUX error:', e.message);
    return null;
  }
}

/**
 * Generate an on-brand image: OpenRouter primary, direct OpenAI then
 * Replicate FLUX as last-resort fallbacks. Benched (credit-out) providers are
 * skipped. Returns null (never throws) if both fail or neither API key is
 * configured — callers should treat a missing image as non-fatal.
 */
export async function generateContentImage(prompt: string, template?: ContentTemplate): Promise<GeneratedImage | null> {
  const styleSuffix = template ? TEMPLATE_BACKGROUND_SUFFIX[template] : BRAND_STYLE_SUFFIX;
  const brandedPrompt = `${prompt}${styleSuffix}${HUMAN_STYLE_SUFFIX}`;

  const orUrl = await generateOpenRouterImage(brandedPrompt);
  if (orUrl) return { url: orUrl, provider: 'openrouter-image' };

  const openAiUrl = await generateOpenAiImage(brandedPrompt);
  if (openAiUrl) return { url: openAiUrl, provider: 'openai-image' };

  const fluxUrl = await generateFluxImage(brandedPrompt);
  if (fluxUrl) return { url: fluxUrl, provider: 'replicate-flux-schnell' };

  return null;
}
