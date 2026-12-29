// ABBA ask-to-shadow + shared content import panel (2026-12-28).
// Ask a question or paste shared content -> ABBA extracts rules, flags
// marketing/no-record, maps brain vs gaps -> user confirms -> shadow-only
// study board graded on candidate-stamps tape. Promote locked, never live.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { FlaskConical, Link2, Pause, Play, Trash2, AlertTriangle, Lock } from "lucide-react";
import { ProgressBar, VisualSummary } from "@/components/guards-visual";

type Draft = any;

export function ShadowStudyPanel() {
  const [mode, setMode] = useState<"ask" | "shared">("ask");
  const [text, setText] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");

  const { data } = useQuery<any>({ queryKey: ["/api/abba/shadow-studies"] });
  const studies = data?.studies || [];

  const parse = async () => {
    setBusy("parse"); setErr(""); setDraft(null);
    try {
      const r = await apiRequest("POST", "/api/abba/shadow-study/parse", { text, sourceType: mode });
      const d = await r.json();
      if (d.error) throw new Error(d.error);
      setDraft(d.draft);
    } catch (e: any) { setErr(e.message || "ABBA couldn't read that — try plain words."); }
    setBusy("");
  };

  const start = async () => {
    setBusy("start"); setErr("");
    try {
      const r = await apiRequest("POST", "/api/abba/shadow-study/start", { draft, text, confirm: true });
      const d = await r.json();
      if (d.error) throw new Error(d.error);
      setDraft(null); setText("");
      queryClient.invalidateQueries({ queryKey: ["/api/abba/shadow-studies"] });
    } catch (e: any) { setErr(e.message || "Couldn't start the study."); }
    setBusy("");
  };

  const setStatus = async (id: number, status: string) => {
    await apiRequest("PATCH", `/api/abba/shadow-studies/${id}`, { status }).catch(() => {});
    queryClient.invalidateQueries({ queryKey: ["/api/abba/shadow-studies"] });
  };

  return (
    <div className="rounded-2xl border border-cyan-800/40 bg-cyan-950/20 overflow-hidden">
      <div className="px-4 py-2 border-b border-gray-800 flex items-center gap-2">
        <FlaskConical className="w-4 h-4 text-cyan-300" />
        <span className="text-sm font-bold text-cyan-200">Ask ABBA → Shadow Study</span>
      </div>
      <div className="p-3 space-y-3">
        <VisualSummary
          status="unknown"
          headline="Got an idea? ABBA puts it on tape before money."
          mean="Ask a question or drop shared content. ABBA pulls the rules out, flags hype, u confirm, then shadow grades it."
          next="50 graded closes is the floor. No live switch here, ever."
        />
        <div className="grid grid-cols-2 gap-2">
          <button onClick={() => setMode("ask")}
            className={`text-xs font-bold rounded-lg py-2 border ${mode === "ask" ? "bg-cyan-600/40 border-cyan-400/60 text-cyan-100" : "bg-gray-800 border-gray-700 text-gray-400"}`}>
            Ask ABBA
          </button>
          <button onClick={() => setMode("shared")}
            className={`text-xs font-bold rounded-lg py-2 border flex items-center justify-center gap-1 ${mode === "shared" ? "bg-cyan-600/40 border-cyan-400/60 text-cyan-100" : "bg-gray-800 border-gray-700 text-gray-400"}`}>
            <Link2 className="w-3.5 h-3.5" /> Shared content
          </button>
        </div>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3}
          placeholder={mode === "ask"
            ? 'e.g. "Should we trade Asian session on USDJPY and gold?"'
            : "Paste the reel link + caption, or describe the screenshot strategy in ur words…"}
          className="w-full bg-gray-800 border border-gray-700 rounded-xl px-3 py-2 text-[12px] text-white outline-none focus:border-cyan-500 resize-none" />
        <button onClick={parse} disabled={busy !== "" || text.trim().length < 8}
          className="w-full bg-cyan-600/30 hover:bg-cyan-600/50 border border-cyan-500/40 text-cyan-100 text-xs font-bold rounded-lg py-2.5 disabled:opacity-50">
          {busy === "parse" ? "ABBA reading it…" : "ABBA, pull the rules out"}
        </button>
        {err && <p className="text-[11px] text-red-400">{err}</p>}

        {draft && (
          <div className="rounded-xl border border-cyan-500/40 bg-gray-900/60 p-3 text-[12px] text-gray-200 space-y-2">
            <div className="font-bold text-cyan-200">{draft.title}</div>
            <div>{draft.summary}</div>
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-lg bg-gray-800/70 p-2">
                <div className="text-[10px] text-gray-500">Pairs / session</div>
                <div className="font-bold">{(draft.rules.pairs || []).join(", ") || "to confirm"}</div>
                <div className="text-gray-400">{(draft.rules.sessions || []).join("/") || "session to confirm"} · {draft.rules.direction}</div>
              </div>
              <div className="rounded-lg bg-gray-800/70 p-2">
                <div className="text-[10px] text-gray-500">Entry / exit / risk</div>
                <div>{[...(draft.rules.entry || []), ...(draft.rules.exit || []), ...(draft.rules.risk || [])].slice(0, 3).join(" · ")}</div>
              </div>
            </div>
            {(draft.flags || []).length > 0 && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2 space-y-1">
                {draft.flags.map((f: string, i: number) => (
                  <div key={i} className="flex gap-1.5 text-amber-200"><AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />{f}</div>
                ))}
              </div>
            )}
            <div className="text-gray-400">
              <span className="text-emerald-300 font-bold">Already in brain:</span>{" "}
              {(draft.brainMap?.alreadyInBrain || []).join("; ") || "none matched yet"}
            </div>
            {(draft.brainMap?.gaps || []).length > 0 && (
              <div className="text-gray-400">
                <span className="text-amber-300 font-bold">Gaps:</span> {draft.brainMap.gaps.join("; ")}
              </div>
            )}
            <button onClick={start} disabled={busy !== ""}
              className="w-full bg-emerald-600/40 hover:bg-emerald-600/60 border border-emerald-400/50 text-emerald-100 text-xs font-bold rounded-lg py-2.5 disabled:opacity-50">
              {busy === "start" ? "Starting…" : "Rules look right — Start shadow study"}
            </button>
            <div className="text-[10px] text-gray-500 flex items-center gap-1">
              <Lock className="w-3 h-3" /> Shadow only. Promote locked: screen + 50 forward + ur tap.
            </div>
          </div>
        )}

        {studies.map((st: any) => (
          <div key={st.id} className="rounded-xl border border-gray-700 bg-gray-900/60 p-3 text-[12px] text-gray-200 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="font-bold">{st.title} <span className="text-[10px] text-cyan-300 uppercase">{st.status}</span></div>
              <div className="flex gap-1">
                {st.status === "shadow"
                  ? <button onClick={() => setStatus(st.id, "paused")} className="p-1.5 rounded bg-gray-800 text-gray-300" aria-label="Pause study"><Pause className="w-3.5 h-3.5" /></button>
                  : <button onClick={() => setStatus(st.id, "shadow")} className="p-1.5 rounded bg-gray-800 text-gray-300" aria-label="Resume study"><Play className="w-3.5 h-3.5" /></button>}
                <button onClick={() => setStatus(st.id, "retired")} className="p-1.5 rounded bg-gray-800 text-gray-300" aria-label="Retire study"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            </div>
            <div className="text-gray-400">{st.summary}</div>
            <ProgressBar label="Graded closes toward proof floor" value={st.board.known} floor={st.board.floor} suffix="graded" />
            <div className="grid grid-cols-4 gap-2 text-center">
              <div className="rounded-lg bg-gray-800/70 p-2"><div className="text-[10px] text-gray-500">Candidates</div><div className="font-bold">{st.board.candidates}</div></div>
              <div className="rounded-lg bg-gray-800/70 p-2"><div className="text-[10px] text-gray-500">Entered/Blocked</div><div className="font-bold">{st.board.entered}/{st.board.blocked}</div></div>
              <div className="rounded-lg bg-gray-800/70 p-2"><div className="text-[10px] text-gray-500">Win %</div><div className="font-bold">{st.board.winRate == null ? "—" : `${st.board.winRate}%`}</div></div>
              <div className="rounded-lg bg-gray-800/70 p-2"><div className="text-[10px] text-gray-500">Avg R</div><div className="font-bold">{st.board.avgR == null ? "—" : `${st.board.avgR > 0 ? "+" : ""}${st.board.avgR}R`}</div></div>
            </div>
            <div className="text-gray-400">
              {st.board.verdict}
              {st.board.etaDays != null && st.board.proofDistance > 0 ? ` ETA ~${st.board.etaDays} days at current tape rate.` : ""}
            </div>
            <div className="text-[10px] text-gray-500 flex items-center gap-1"><Lock className="w-3 h-3" />{st.promoteNote}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
