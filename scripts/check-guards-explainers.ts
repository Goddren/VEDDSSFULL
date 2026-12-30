// Guards explainers + engine tabs check (Dec 29, 2026): every section
// explainer with scenes, G-voice narration route, per-engine tabs,
// traffic filter, interactive bars. Presentation/education only.
import { readFileSync } from "node:fs";
import { GUARD_EXPLAINERS, guardExplainerNarration } from "../shared/guards-explainers";

let pass = 0, fail = 0;
const check = (name: string, ok: boolean) => { ok ? pass++ : (fail++, console.log("FAIL", name)); };

const page = readFileSync("client/src/pages/guards-trails.tsx", "utf8");
const player = readFileSync("client/src/components/guards-explainer.tsx", "utf8");
const visual = readFileSync("client/src/components/guards-visual.tsx", "utf8");
const routes = readFileSync("server/routes.ts", "utf8");
const sw = readFileSync("client/public/sw.js", "utf8");

const required = ["candidate-stamps", "asian-shadow", "watchdog", "ruler", "gold-aplus",
  "london-macro", "volume-delta", "lvn-gamma-tpo", "vwap", "smc", "direction-entry", "hy41", "abba-shadow"];
for (const id of required) {
  const e = GUARD_EXPLAINERS.find((x) => x.id === id);
  check(`explainer ${id}`, !!e && e.scenes.length >= 5);
  check(`narration ${id}`, (guardExplainerNarration(id) || "").length > 100);
  check(`zero/proof scene ${id}`, !!e && e.scenes.some((s) => /zero|under|thin|window/i.test(s.caption))
    && e.scenes.some((s) => /proof|fifty|two hundred/i.test(s.caption)));
}
for (const eng of ["fx", "kalshi_perp", "sol", "crypto"]) {
  check(`engine ${eng} has sections`, GUARD_EXPLAINERS.some((e) => e.engines.includes(eng as any)));
}
check("asian fx only", GUARD_EXPLAINERS.find((e) => e.id === "asian-shadow")!.engines.join() === "fx");
for (const s of ["guards-engine-tabs", "Kalshi Perps", "Polymarket", "STOPPED", "guards-status-filter",
  "Protecting", "Unknown yet", "Choking or failing", "GuardExplainerCard"]) {
  check(`page has ${s}`, page.includes(s));
}
for (const s of ["Play · G voice", "Pause", "Replay", "Transcript",
  "Audio unavailable", "progressbar", "/narration"]) {
  check(`player has ${s}`, player.includes(s));
}
check("no quiz UI in player", !player.includes("Check understanding") && !player.includes(".quiz"));
check("no quiz data", !readFileSync("shared/guards-explainers.ts", "utf8").includes("quiz"));
check("no robotic fallback in player", !player.includes("speechSynthesis"));
const narrationSvc = readFileSync("server/services/devotional-narration.ts", "utf8");
check("canonical G voice id", narrationSvc.includes("nJvj5shg2xu1GKGxqfkE"));
check("direct ElevenLabs canonical settings", narrationSvc.includes("api.elevenlabs.io/v1/text-to-speech") && narrationSvc.includes("stability: 0.32") && narrationSvc.includes("similarity_boost: 0.8") && narrationSvc.includes("style: 0.4"));
check("no OpenRouter substitute voice", !narrationSvc.includes("openrouter.ai/api/v1/audio/speech"));
check("wrong-voice cache bust", narrationSvc.includes("gvoice-v2-direct-el") && player.includes("narration?v=gvoice-v2"));
check("narration route", routes.includes("/api/guards/explainer/:id/narration") && routes.includes("ensureGVoiceNarration"));
check("proof bar tap explain", visual.includes("tap to explain the proof floor"));
check("would-be tap detail", visual.includes("Counterfactual only"));
check("see details stays", visual.includes("See details"));
check("SW v462", sw.includes("vedd-v462"));
check("no gate constants in explainers", !/auto_trade|ENABLE_|88/.test(readFileSync("shared/guards-explainers.ts", "utf8")));

check("voice retry recreates audio", player.includes("attempt=") && player.includes('audioState === "unavailable"'));
check("stored key cannot block env key", narrationSvc.includes("elKeys") && narrationSvc.includes("process.env.ELEVENLABS_API_KEY"));
check("honest narration reason", routes.includes("Audio unavailable — captions playing. Tap Replay to retry G voice."));
console.log(`guards-explainers ${pass}/${pass + fail}`);
if (fail) process.exit(1);

