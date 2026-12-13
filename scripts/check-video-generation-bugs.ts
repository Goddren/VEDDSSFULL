/**
 * check-video-generation-bugs.ts — Dec 13, 2026 live failures: all 5
 * content_video_jobs failed. Root causes pinned here:
 * A. ESM: no bare __dirname/__filename in server (app-screens crash).
 * B. Image model: gpt-image-1 default (dall-e-3 retired), b64 handled.
 * C. Credit bench: 402 benches provider, chains skip it, success clears.
 * D. Filtered scenes: classify + sanitize + retry/alt-model chain.
 * E. Job resilience: per-scene retry/backoff, sceneErrors in meta,
 *    specific friendly errors, watchdog stuck-job recovery present.
 * Run: npx tsx scripts/check-video-generation-bugs.ts
 */
import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

let pass = 0, fail = 0;
const ok = (name: string, cond: boolean) => { if (cond) { pass++; } else { fail++; console.error('FAIL:', name); } };
const read = (p: string) => readFileSync(p, 'utf8');

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : p.endsWith('.ts') ? [p] : [];
  });
}

// A. ESM
const serverFiles = walk('server');
const bareDirname = serverFiles.filter((f) => /(^|[^.\w])__dirname\b/.test(read(f).replace(/\/\/.*$/gm, '')));
ok('A1 no bare __dirname in server ESM', bareDirname.length === 0);
ok('A2 app-screens uses fileURLToPath', read('server/services/app-screens.ts').includes('fileURLToPath(import.meta.url)'));

// B. Image model
const img = read('server/services/image-generation.ts');
ok('B1 gpt-image-1 default', img.includes("process.env.OPENAI_IMAGE_MODEL || 'gpt-image-1'"));
ok('B2 no dall-e-3 model call', !img.includes("model: 'dall-e-3'"));
ok('B3 b64_json persisted', img.includes('b64_json') && img.includes('persistBuffer'));
ok('B4 bench skip both providers', img.includes("isProviderBenched('openai')") && img.includes("isProviderBenched('replicate')"));
ok('B5 OpenRouter image primary', img.includes('OPENROUTER_IMAGE_MODEL') && img.indexOf('generateOpenRouterImage(brandedPrompt)') < img.indexOf('generateOpenAiImage(brandedPrompt)'));
ok('B6 OpenRouter key path', img.includes("process.env.OPENROUTER_API_KEY") && img.includes("modalities: ['image', 'text']"));

// C. Credit bench behavior (import pure module)
const pc = await import('../server/services/provider-credit');
pc.clearProviderBenches();
ok('C1 402 is credit-out', pc.isCreditOut(402, ''));
ok('C2 insufficient credit text', pc.isCreditOut(undefined, 'Insufficient credit'));
ok('C3 429 not credit-out', !pc.isCreditOut(429, 'rate limited'));
pc.recordProviderOutcome('replicate', { ok: false, status: 402, message: 'Insufficient credit' });
ok('C4 benched after 402', pc.isProviderBenched('replicate'));
ok('C5 snapshot + top-up msg', pc.creditBenchSnapshot().length === 1 && !!pc.topUpMessage('replicate'));
pc.recordProviderOutcome('replicate', { ok: true });
ok('C6 success clears bench', !pc.isProviderBenched('replicate'));

// D. Filtered chain
const orv = read('server/services/openrouter-video.ts');
ok('D1 classify filtered', orv.includes('classifyVideoFailure') && orv.includes("'filtered'"));
ok('D2 sanitize retry', orv.includes('sanitizeScenePrompt(args.prompt)'));
ok('D3 alt model', orv.includes('EXPLAINER_VIDEO_ALT_MODEL'));
const { classifyVideoFailure, sanitizeScenePrompt } = await import('../server/services/openrouter-video');
ok('D4 filtered classify live text', classifyVideoFailure('completed', 'completed with no output (content may have been filtered)').kind === 'filtered');
ok('D5 sanitize drops quoted narration', !sanitizeScenePrompt('He says: "buy now" gold chain').includes('buy now'));

// E. Job resilience
const ex = read('server/services/explainer-video.ts');
ok('E1 per-scene retry loop', ex.includes('attempt < 3'));
ok('E2 sceneErrors meta', ex.includes('sceneErrors'));
ok('E3 replicate bench dead-end avoided', ex.includes("isProviderBenched('replicate')"));
ok('E4 specific friendly errors', ex.includes('top-up needed') && ex.includes('content filter'));
ok('E5 watchdog recovery', ex.includes('resumeStaleJobs') && ex.includes('MAX_RESUME_ATTEMPTS'));
const vg = read('server/services/video-generation.ts');
ok('E6 clip chain skips benched', vg.includes('isProviderBenched(attempt.name'));
ok('E7 SW bumped v343', read('client/public/sw.js').includes('vedd-v343'));

console.log(`check-video-generation-bugs: ${pass}/${pass + fail}`);
if (fail) process.exit(1);
