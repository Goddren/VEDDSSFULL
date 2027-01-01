import { useState, type ReactNode } from "react";
import { ShieldCheck } from "lucide-react";
import { InfoExplainer } from "@/components/info-explainer";
import { GuardExplainerCard } from "@/components/guards-explainer";
import { GUARD_EXPLAINERS, type GuardEngine, type GuardReading } from "@shared/guards-explainers";
import {
  CryptoLiveTogglesPanel,
  CryptoShadowAiJudgePanel,
  CryptoWatchPlansPanel,
  CryptoShadowPromotionsPanel,
  EngineSafeguardsPanel,
  GateCalibrationPanel,
  GuardFireRatesPanel,
  PromotedRulesPanel,
  SkippedTradesPanel,
  TrailStudyPanel,
  RulerAuditPanel,
  GoldAplusPanel,
  LondonMacroPanel,
  VolumeProfilePanel,
  LvnGammaFlowPanel,
  VwapBandPanel,
  SmcConfluencePanel,
  DirectionEntryPanel,
  Hy41ShadowPanel,
  WatchdogSplitPanel,
  CandidateStampsPanel,
  AsianShadowPanel,
  VolumeProfileShapesPanel,
  SwingVpPanel,
  AuctionOrderflowPanel,
  ZoneShelfPanel,
  BlueprintPanel,
  SmcMtfAbPanel,
  TrailBrainPanel,
} from "@/components/engine-safeguards-panel";

// Guards & Trails (Dec 29, 2026 upgrade, Chris request): separated
// completely by engine — FX / Kalshi Perps / Sol / Crypto tabs, each tab
// only that engine's panels, no mixed repeats. Every section carries an
// animated explainer with G-voice audio + captions. Lesson 9 Blueprint sits second on every engine tab.
// Traffic-light filter narrows sections by current reading. Polymarket
// stays labeled STOPPED. Presentation/education only.

type EngineTab = GuardEngine | "polymarket";
const TABS: { id: EngineTab; label: string; note: string }[] = [
  { id: "fx", label: "FX", note: "Prop lane. London + New York, Asian shadow only." },
  { id: "kalshi_perp", label: "Kalshi Perps", note: "Shadow prove-it lane. Real exchange volume." },
  { id: "sol", label: "Sol", note: "Live OFF. Shadow grading only, DEX caution." },
  { id: "crypto", label: "Crypto", note: "Auto OFF. Shadow lessons before any hot-wallet guard." },
  { id: "polymarket", label: "Polymarket", note: "STOPPED at owner call. Data kept, loops off." },
];

const FILTERS: { id: GuardReading | "all"; label: string; dot: string }[] = [
  { id: "all", label: "All sections", dot: "bg-gray-400" },
  { id: "protecting", label: "Protecting", dot: "bg-emerald-400" },
  { id: "unknown", label: "Unknown yet", dot: "bg-amber-400" },
  { id: "choking", label: "Choking or failing", dot: "bg-rose-400" },
];

// Section -> live panel. Explainer metadata (engines/reading) lives in
// shared/guards-explainers.ts so captions, audio and tabs stay in sync.
// Dec 29 lane separation: EVERY panel receives the selected engine lane
// and fetches lane-filtered counts — no all-lane aggregate under a tab.
const PANELS: Record<string, (lane: GuardEngine) => ReactNode> = {
  "candidate-stamps": (lane) => <CandidateStampsPanel lane={lane} />,
  blueprint: (lane) => <BlueprintPanel lane={lane} />,
  "smc-mtf-ab": () => <SmcMtfAbPanel />,
  "asian-shadow": () => <AsianShadowPanel />,
  watchdog: (lane) => <WatchdogSplitPanel lane={lane} />,
  ruler: (lane) => <RulerAuditPanel lane={lane} />,
  "gold-aplus": (lane) => <GoldAplusPanel lane={lane} />,
  "london-macro": (lane) => <LondonMacroPanel lane={lane} />,
  "volume-delta": (lane) => <VolumeProfilePanel lane={lane} />,
  "volume-profile-shapes": (lane) => <VolumeProfileShapesPanel lane={lane} />,
  "swing-vp": (lane) => <SwingVpPanel lane={lane} />,
  "auction-orderflow": (lane) => <AuctionOrderflowPanel lane={lane} />,
  "zone-shelf": (lane) => <ZoneShelfPanel lane={lane} />,
  "lvn-gamma-tpo": (lane) => <LvnGammaFlowPanel lane={lane} />,
  vwap: (lane) => <VwapBandPanel lane={lane} />,
  smc: (lane) => <SmcConfluencePanel lane={lane} />,
  "direction-entry": (lane) => <DirectionEntryPanel lane={lane} />,
  hy41: (lane) => <Hy41ShadowPanel lane={lane} />,
  "abba-shadow": () => (
    <div className="rounded-2xl px-3 py-2.5 text-[11px] text-gray-300" style={{ background: "rgba(17,24,39,0.5)", border: "1.5px solid rgba(75,85,99,0.5)" }}>
      <b className="text-gray-100">ABBA Shadow Studies</b> live in the ABBA tab → Ask ABBA → Shadow Study.
      Ask an idea or share content, confirm the rules card, tap Start shadow study — board grades to 50, promote locked.
    </div>
  ),
};

// Engine-only panels with no explainer script of their own, kept on
// their own engine tab so nothing repeats across tabs.
const ENGINE_EXTRA: Partial<Record<GuardEngine, () => ReactNode>> = {
  fx: () => (<>
    <EngineSafeguardsPanel lane="fx" />
    <GuardFireRatesPanel lane="fx" />
    <SkippedTradesPanel lane="fx" />
    <PromotedRulesPanel />
    <GateCalibrationPanel />
    <TrailBrainPanel lane="fx" />
  </>),
  kalshi_perp: () => (<>
    <TrailBrainPanel lane="kalshi_perp" />
  </>),
  sol: () => (<>
    <TrailStudyPanel lane="sol" />
  </>),
  crypto: () => (<>
    <CryptoLiveTogglesPanel />
    <CryptoShadowPromotionsPanel />
    <CryptoShadowAiJudgePanel />
    <CryptoWatchPlansPanel />
    <TrailStudyPanel lane="crypto" />
  </>),
};

export default function GuardsTrailsPage() {
  const [tab, setTab] = useState<EngineTab>("fx");
  const [filter, setFilter] = useState<GuardReading | "all">("all");
  const active = TABS.find((t) => t.id === tab)!;
  const sections = tab === "polymarket" ? [] : GUARD_EXPLAINERS.filter(
    (e) => e.engines.includes(tab) && (filter === "all" || e.reading === filter),
  );

  return (
    <div className="mx-auto max-w-5xl px-3 py-4 sm:px-4 space-y-3" data-testid="guards-trails-page">
      <div className="flex flex-wrap items-start gap-x-2.5 px-1">
        <span className="shrink-0 inline-flex items-center justify-center rounded-lg w-8 h-8 bg-emerald-500/15 text-emerald-300" aria-hidden="true">
          <ShieldCheck className="w-5 h-5" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-bold text-gray-100 leading-tight">Engine Guards &amp; Trails</h1>
          <p className="text-[11px] leading-snug text-gray-400 mt-1">
            Pick your engine. Each tab shows <b className="text-gray-200">only that engine</b> — its guards, stamps and proof bars, counts filtered to that lane, nothing mixed in from other engines.
            Every section has a <b className="text-gray-200">▶ explainer</b> with G voice and captions. <b className="text-sky-200">Lesson 9 Blueprint is section 2</b> on every engine tab.
            Tap a proof bar or would-be chart for the plain read. Raw rows stay behind See details.
          </p>
        </div>
        <InfoExplainer title="Engine Guards & Trails" accent="border-l-emerald-300/60">
          <p>Nothing on this page is an error report. Zero usually means tape just started, window closed, or none qualified yet — each explainer says which.</p>
          <p><b>Proof floor:</b> 50 graded closes, average at least +0.2R, wins at least 40% before any claim. Under the floor, numbers are a label, not proof.</p>
          <p><b>Shadow</b> means practice tape. Nothing here flips live, loosens a gate, or moves money.</p>
        </InfoExplainer>
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Engine" data-testid="guards-engine-tabs">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`shrink-0 px-3 py-1.5 rounded-full border text-[11px] font-bold ${
              tab === t.id ? "bg-emerald-500/20 border-emerald-400/50 text-emerald-200" : "bg-white/5 border-white/15 text-gray-300"}`}>
            {t.label}{t.id === "polymarket" ? " · STOPPED" : ""}
          </button>
        ))}
      </div>
      <p className="text-[11px] text-gray-400 px-1" data-testid="guards-engine-note"><b className="text-gray-200">{active.label}:</b> {active.note}</p>
      {tab !== "polymarket" && (
        <button type="button" data-testid="guards-blueprint-jump"
          onClick={() => { setFilter("all"); requestAnimationFrame(() => document.getElementById("guards-section-blueprint")?.scrollIntoView({ behavior: "smooth", block: "start" })); }}
          className="w-full text-left rounded-2xl px-3 py-2.5 border border-sky-400/40 bg-sky-500/10 text-[12px] font-bold text-sky-100">
          📐 Lesson 9 Blueprint — born on paper first <span className="font-semibold text-sky-300">· section 2 below, tap to jump ↓</span>
        </button>
      )}

      {tab === "polymarket" ? (
        <div className="rounded-2xl px-3 py-3 text-[12px] text-gray-300" style={{ background: "rgba(17,24,39,0.5)", border: "1.5px solid rgba(75,85,99,0.5)" }} data-testid="guards-polymarket-stopped">
          <b className="text-rose-300">STOPPED.</b> Polymarket loops are off at owner call, data kept.
          No panels run here until the owner re-enables it. Nothing on this tab trades.
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-1.5" data-testid="guards-status-filter" aria-label="Filter sections by reading">
            <span className="text-[11px] font-bold text-gray-200 mr-1" data-testid="guards-legend">How to read this page — show:</span>
            {FILTERS.map((f) => (
              <button key={f.id} type="button" onClick={() => setFilter(f.id)} aria-pressed={filter === f.id}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-semibold ${
                  filter === f.id ? "bg-sky-500/20 border-sky-400/50 text-sky-200" : "bg-white/5 border-white/15 text-gray-300"}`}>
                <span className={`w-2 h-2 rounded-full ${f.dot}`} aria-hidden="true" />{f.label}
              </button>
            ))}
            <span className="text-[10px] text-gray-500">Reading = section's current honest class; counts inside each panel decide.</span>
          </div>

          {sections.length === 0 ? (
            <p className="text-[11px] text-gray-400 px-1">No {active.label} sections reading that way right now. Tap All sections.</p>
          ) : sections.map((e) => (
            <div key={e.id} id={`guards-section-${e.id}`} className="space-y-2 scroll-mt-3" data-testid={`guards-section-${e.id}`}>
              <GuardExplainerCard explainer={e} />
              {PANELS[e.id] ? PANELS[e.id](tab as GuardEngine) : null}
            </div>
          ))}

          {filter === "all" && ENGINE_EXTRA[tab as GuardEngine] ? ENGINE_EXTRA[tab as GuardEngine]!() : null}
        </>
      )}
    </div>
  );
}
