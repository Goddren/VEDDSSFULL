/**
 * AI video clip generation for Ambassador content — a genuinely new
 * capability, not a fix. Every "reel" component in this app
 * (vedd-reel-player.tsx, vedd-edu-reels.tsx, etc.) is a pre-scripted canvas
 * animation with no AI video generation behind it; this service is the
 * first real text-to-video path in the codebase.
 *
 * PROVIDER ORDER (changed 2026-11-11): OpenRouter is the DEFAULT primary —
 * all of the owner's video credit sits on OpenRouter while Replicate and
 * fal have none, so leading with either of them was a dead end that ate
 * the job's time before the chain reached the funded provider. Default
 * chain: OpenRouter -> Replicate -> fal. VIDEO_PROVIDER=replicate or
 * =fal still promotes that provider to primary (the others keep their
 * relative order as fallbacks); VIDEO_PROVIDER=openrouter is now the
 * same as the default. A provider that isn't configured is skipped
 * wherever it sits in the chain.
 *
 * Video generation is much slower (30s-2min+) and pricier than image
 * generation, so this is an explicit opt-in action — never auto-triggered
 * by a background job the way image generation is.
 */

import { generateFalVideo, falConfigured } from './fal-video';
import { isProviderBenched, recordProviderOutcome, type MediaProvider } from './provider-credit';
import { generateOpenRouterVideo, openrouterConfigured } from './openrouter-video';

export type VideoQuality = 'fast' | 'high';

export interface GeneratedVideo {
  url: string;
  provider: string; // e.g. 'replicate:wan-video/wan-2.2-t2v-fast'
  quality: VideoQuality;
}

// VEDD's signature "REBIRTH" cinematic look — the master style lock from the
// campaign bible. Kept COMPACT and placed right after the user's scene so the
// scene the user typed stays primary. The old build appended a ~350-char
// representation directive LAST; on a small/fast video model the trailing block
// dominated attention and pulled every clip toward the same generic image
// regardless of the description. Order + brevity are the fix.
const VEDD_STYLE_LOCK = '. Shot as a grainy 35mm cinematic film still: heavy analog film grain, desaturated moody color grade with one warm gold light source, shallow depth of field, photorealistic. Slow, subtle ambient motion only — no fast or shaky camera movement.';

// AI video models frequently render garbled, nonsensical on-screen text when
// a prompt implies signage, captions, or UI overlays — since none of that
// text is ever legible or brand-correct, suppress it outright rather than
// let the model guess at words. Any captions/hooks are added separately as
// a real text overlay in post, not baked into the generated clip itself.
const NO_TEXT_SUFFIX = ' No on-screen text, captions, subtitles, signage, logos or readable words anywhere in the frame — pure visual scene only.';

// Brand representation note — deliberately short and conditional so it guides
// casting WITHOUT overriding the user's actual scene. (Was a long imperative
// block that dominated the model; trimmed to a single clause.)
const HUMAN_STYLE_SUFFIX = ' If people appear: young Black people, natural skin tones, contemporary streetwear, authentic inner-city/urban setting.';

// Fast tier — cheap/quick, the default. High tier — a real quality bump:
// defaults to the SAME Wan model at 720p (which the model already supports, so
// it works out of the box with zero risk), but can be pointed at a premium
// Replicate text-to-video model (e.g. a Kling model) via VIDEO_HIGH_MODEL
// without a redeploy. Kling-style slugs get a Kling input schema automatically.
const FAST_MODEL = 'wan-video/wan-2.2-t2v-fast';
const HIGH_MODEL = process.env.VIDEO_HIGH_MODEL || 'wan-video/wan-2.2-t2v-fast';
// Image-to-video variants — used when the caller supplies a start image (e.g.
// the VEDD character reference still) so the clip animates FROM that image,
// keeping the character/scene consistent. Same env-swap upgrade path.
const FAST_I2V_MODEL = process.env.VIDEO_FAST_I2V_MODEL || 'wan-video/wan-2.2-i2v-fast';
const HIGH_I2V_MODEL = process.env.VIDEO_HIGH_I2V_MODEL || 'wan-video/wan-2.2-i2v-fast';
const DEFAULT_FPS = 16;
const MIN_NUM_FRAMES = 81; // hard floor enforced by the model's own API (~5s at 16fps)
const MAX_DURATION_SECONDS = 6; // keep clips short — cost and generation time both scale with length
const POLL_INTERVAL_MS = 5000;
const MAX_POLLS = 60; // 60 x 5s = 5 minutes max wait

/**
 * Generate a short AI video clip for the given prompt. Returns null (never
 * throws) if no provider is configured, every configured provider fails,
 * or generation doesn't complete within the poll budget — callers should
 * treat this as non-fatal.
 */
// Build the model-specific input body. Wan family and Kling family expect
// different parameter names; anything else gets a best-effort minimal body.
function buildModelInput(
  model: string,
  quality: VideoQuality,
  styledPrompt: string,
  numFrames: number,
  durationSeconds: number,
  image?: string, // optional start image (data URI or public URL) for image-to-video
  aspect: '9:16' | '16:9' = '9:16',
): Record<string, any> {
  if (model.includes('kling')) {
    return {
      prompt: styledPrompt,
      negative_prompt: 'blurry, low quality, distorted, deformed, extra limbs, watermark, text, on-screen text, subtitles',
      ...(image ? { start_image: image } : { aspect_ratio: aspect }),
      duration: durationSeconds <= 5 ? 5 : 10, // Kling only offers 5s or 10s
      cfg_scale: 0.5,
    };
  }
  if (model.includes('wan')) {
    return {
      prompt: styledPrompt,
      resolution: quality === 'high' ? '720p' : '480p', // 720p is the real quality bump the model already supports
      num_frames: numFrames,
      frames_per_second: DEFAULT_FPS,
      // Wan i2v derives aspect ratio from the start image; only set it for t2v.
      ...(image ? { image } : { aspect_ratio: aspect }),
    };
  }
  // Unknown premium model — pass the essentials and let Replicate apply defaults.
  return { prompt: styledPrompt, ...(image ? { image } : { aspect_ratio: aspect }) };
}

export async function generateContentVideo(
  prompt: string,
  // aspect: what the model renders. Square/4:5 social sizes are cropped from
  // 9:16 afterwards (video-branding.ts); models only offer 9:16 and 16:9.
  opts?: { duration?: number; quality?: VideoQuality; image?: string; aspect?: '9:16' | '16:9' }
): Promise<GeneratedVideo | null> {
  const quality: VideoQuality = opts?.quality === 'high' ? 'high' : 'fast';
  const image = opts?.image && opts.image.trim() ? opts.image.trim() : undefined;
  const durationSeconds = Math.min(Math.max(opts?.duration ?? 5, 1), MAX_DURATION_SECONDS);
  const numFrames = Math.max(MIN_NUM_FRAMES, Math.round(durationSeconds * DEFAULT_FPS));
  // User's scene FIRST (primary), then a compact style/representation tail.
  const styledPrompt = `${prompt.trim()}${VEDD_STYLE_LOCK}${NO_TEXT_SUFFIX}${HUMAN_STYLE_SUFFIX}`;
  const aspect: '9:16' | '16:9' = opts?.aspect === '16:9' ? '16:9' : '9:16';
  const shared = { quality, image, durationSeconds, numFrames, aspect };

  // Provider order: OpenRouter primary BY DEFAULT (see the file header —
  // it's the funded provider), then Replicate, then fal. VIDEO_PROVIDER
  // promotes the named provider to primary; the others keep their relative
  // order as fallbacks. Either way, a failure falls back to the next
  // configured provider — a provider outage, an out-of-credit account, or
  // a retired model (Replicate's Veo 404s, 2026-10-31) no longer takes
  // clip/reel generation down with it.
  //
  // IMPORTANT (bug fixed here): providers that aren't configured are now
  // skipped wherever they sit in the chain, INCLUDING position 0. The old
  // loop always ran position 0 — harmless while Replicate led, but with
  // an env-promoted unconfigured provider first it burned that provider's
  // full failure path (e.g. Replicate's 429 retry ladder, ~90 seconds)
  // before the chain ever reached a working provider.
  const pref = (process.env.VIDEO_PROVIDER || '').toLowerCase();
  const attempts: Array<{ name: string; configured: () => boolean; run: () => Promise<GeneratedVideo | null> }> = [
    { name: 'openrouter', configured: openrouterConfigured, run: () => generateOpenRouterVideo(styledPrompt, { ...shared, fps: DEFAULT_FPS }) },
    { name: 'replicate', configured: () => !!process.env.REPLICATE_API_TOKEN, run: () => generateViaReplicate(styledPrompt, shared) },
    { name: 'fal', configured: falConfigured, run: () => generateFalVideo(styledPrompt, { ...shared, fps: DEFAULT_FPS }) },
  ];
  const primaryIdx = attempts.findIndex((a) => a.name === pref);
  if (primaryIdx > 0) attempts.unshift(attempts.splice(primaryIdx, 1)[0]);

  let anyConfigured = false;
  for (let i = 0; i < attempts.length; i++) {
    const attempt = attempts[i];
    if (!attempt.configured()) {
      console.log(`[video-generation] ${attempt.name} not configured — skipping`);
      continue;
    }
    if (isProviderBenched(attempt.name as MediaProvider)) {
      console.log(`[video-generation] ${attempt.name} benched (out of credit) — skipping, top-up needed`);
      continue;
    }
    anyConfigured = true;
    const video = await attempt.run();
    if (video) return video;
    if (i < attempts.length - 1) console.log(`[video-generation] ${attempt.name} failed — falling back to the next provider`);
  }
  if (!anyConfigured) console.error('[video-generation] NO video provider is configured (OPENROUTER_API_KEY / REPLICATE_API_TOKEN / FAL_AI_API all unset)');
  return null;
}

async function generateViaReplicate(
  styledPrompt: string,
  opts: { quality: VideoQuality; image?: string; durationSeconds: number; numFrames: number; aspect: '9:16' | '16:9' },
): Promise<GeneratedVideo | null> {
  const apiKey = process.env.REPLICATE_API_TOKEN;
  if (!apiKey) {
    console.error('[video-generation] REPLICATE_API_TOKEN not set — cannot generate video');
    return null;
  }

  const { quality, image, durationSeconds, numFrames, aspect } = opts;
  // Image-to-video when a start image is supplied, otherwise text-to-video.
  const model = image
    ? (quality === 'high' ? HIGH_I2V_MODEL : FAST_I2V_MODEL)
    : (quality === 'high' ? HIGH_MODEL : FAST_MODEL);
  const input = buildModelInput(model, quality, styledPrompt, numFrames, durationSeconds, image, aspect);

  try {
    console.log(`[video-generation] quality=${quality} model=${model} mode=${image ? 'image-to-video' : 'text-to-video'}`);
    const create = () => fetch(`https://api.replicate.com/v1/models/${model}/predictions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Prefer: 'wait',
      },
      body: JSON.stringify({ input }),
      // Replicate's own `Prefer: wait` window can run right up to ~60s
      // before it gives up and returns 202 "starting" instead of a
      // finished result — a 60000ms client-side abort loses that race and
      // throws "aborted due to timeout" instead of falling through to the
      // poll loop below. Give it headroom.
      signal: AbortSignal.timeout(75000),
    });
    // 429 = rate limited (Replicate says how long to wait): retry instead of
    // failing — same pattern as explainer-video.ts. This account's burst
    // limit is 1, so an unretried create made 429 the most common failure
    // for clip and reel generation.
    let res = await create();
    for (let attempt = 0; res.status === 429 && attempt < 8; attempt++) {
      const body: any = await res.json().catch(() => ({}));
      await new Promise((r) => setTimeout(r, (Number(body?.retry_after) || 10) * 1000 + 1000));
      res = await create();
    }

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      recordProviderOutcome('replicate', { ok: false, status: res.status, message: body.slice(0, 300) });
      console.error('[video-generation] Replicate error:', res.status, body.slice(0, 300));
      return null;
    }

    let data = await res.json() as any;
    const getUrl = data?.urls?.get;
    for (let i = 0; i < MAX_POLLS && getUrl && (data.status === 'starting' || data.status === 'processing'); i++) {
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
      const poll = await fetch(getUrl, {
        headers: { Authorization: `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(15000),
      });
      if (!poll.ok) break;
      data = await poll.json();
    }

    if (data.status !== 'succeeded') {
      console.error('[video-generation] Replicate video did not complete in time:', data.status, data.error ?? '');
      return null;
    }

    const output = data?.output;
    const url = Array.isArray(output) ? output[0] : output;
    if (!url) return null;
    recordProviderOutcome('replicate', { ok: true });
    return { url, provider: `replicate:${model}`, quality };
  } catch (e: any) {
    console.error('[video-generation] Replicate error:', e.message);
    return null;
  }
}
