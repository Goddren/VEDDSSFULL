import { Link, useSearch } from "wouter";
import {
  Gauge, Users, MessageSquare, Handshake, UserPlus, Crown,
  Filter, ListChecks, Target, BookOpen, Radio, StickyNote, Zap, ChevronRight,
} from "lucide-react";
import { RevealSection } from "@/components/vault-motion";
import {
  useAgentCenterReport,
  type AgentCenterMetricView,
  type AgentCenterReportView,
} from "@/components/agent-center-hooks";

/* Agent Center Dashboard (Dec 5, 2026).
   Spec: workspace/vedd-ambassador-sales-team/AGENT-CENTER-DASHBOARD-SPEC.md.
   The daily Agent Center report as a living page: wallboard, quality
   strip, funnel, per-agent scorecard, and the Road to $10K — for admins
   and Gold / Platinum ambassadors only (the server gates the API; this
   page renders nothing it wasn't given). Every number is the published
   snapshot's own number, printed verbatim — attainment percentages are
   computed server-side. A metric the report didn't log prints
   "no data logged". Nothing is estimated, ever. */

const NO_DATA = "no data logged";

function fmtDate(isoDate: string): string {
  const d = new Date(`${isoDate}T12:00:00`);
  return d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" });
}
function fmtPublished(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}
function num(n: number | null): string {
  return n == null ? NO_DATA : n.toLocaleString("en-US");
}

const WALLBOARD: { key: keyof AgentCenterReportView["metrics"]; label: string; icon: typeof Users }[] = [
  { key: "prospects", label: "Prospects found", icon: Users },
  { key: "touches", label: "Touches", icon: MessageSquare },
  { key: "qualifiedConversations", label: "Qualified conversations", icon: Handshake },
  { key: "freeSignups", label: "Free signups", icon: UserPlus },
  { key: "paidSignups", label: "Paid signups", icon: Crown },
  { key: "ambassadorsRecruited", label: "Ambassadors recruited", icon: Target },
];

function MetricCard({ label, icon: Icon, m }: { label: string; icon: typeof Users; m: AgentCenterMetricView }) {
  const pct = m.attainmentPct;
  return (
    <RevealSection variant="stagger" className="h-full">
      <div className="rounded-2xl border border-red-900/50 bg-gray-900/60 p-4 h-full">
        <div className="flex items-center gap-2 text-gray-400">
          <Icon className="h-4 w-4 text-red-400" />
          <p className="text-xs font-semibold uppercase tracking-wide">{label}</p>
        </div>
        <p className="mt-2 text-3xl font-extrabold leading-none">
          {m.value == null ? <span className="text-base font-semibold text-gray-400">{NO_DATA}</span> : m.value.toLocaleString("en-US")}
        </p>
        <div className="mt-3 h-2 rounded-full bg-gray-800 overflow-hidden">
          <div
            className={`h-full rounded-full ${pct != null && pct >= 100 ? "bg-emerald-500" : "bg-red-500"}`}
            style={{ width: `${pct == null ? 0 : Math.min(pct, 100)}%` }}
          />
        </div>
        <p className="mt-2 text-xs text-gray-400">
          {m.goal == null ? "No goal logged" : `Goal ${m.goal.toLocaleString("en-US")}`}
          {pct != null && <span className="text-gray-200 font-semibold"> · {pct}% of goal</span>}
        </p>
      </div>
    </RevealSection>
  );
}

function QualityCell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-gray-800 bg-gray-900/60 p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">{label}</p>
      <p className="mt-1.5 text-lg font-bold leading-snug">{children}</p>
    </div>
  );
}

const FUNNEL_STAGES: { key: keyof AgentCenterReportView["funnel"]; label: string }[] = [
  { key: "found", label: "Found" },
  { key: "engaged", label: "Engaged" },
  { key: "warm", label: "Warm" },
  { key: "dm", label: "DM conversation" },
  { key: "reply", label: "Reply" },
  { key: "free", label: "Free signup" },
  { key: "paidAmbassador", label: "Paid / Ambassador" },
];

export default function AgentCenterPage() {
  const search = useSearch();
  const dateParam = new URLSearchParams(search).get("date");
  const { data, isLoading, isError } = useAgentCenterReport(dateParam);

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-6 space-y-6">
      <header>
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-red-950/60 shrink-0">
            <Gauge className="h-6 w-6 text-red-400" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold leading-tight">VEDD AI Agent Center</h1>
            <p className="text-sm text-gray-400">
              The daily report, on a page — the wallboard, the funnel, and the road to $10K.
            </p>
            <Link href="/sales-brain" className="text-sm font-semibold text-red-400 underline">
              Open the Sales Brain — DM queue, voice agents, lead-touch post →
            </Link>
          </div>
        </div>
      </header>

      {isLoading && <p className="text-gray-400">Loading the report…</p>}

      {isError && (
        <div className="rounded-2xl border border-gray-800 bg-gray-900/60 p-6">
          <p className="font-bold">This page is for admins and high-status ambassadors.</p>
          <p className="text-sm text-gray-400 mt-1">
            The Agent Center opens to admin accounts and to ambassadors at Gold or Platinum status.
          </p>
        </div>
      )}

      {data && !data.enabled && (
        <div className="rounded-2xl border border-gray-800 bg-gray-900/60 p-6">
          <p className="font-bold">The Agent Center is turned off right now.</p>
        </div>
      )}

      {data && data.enabled && (
        <>
          {data.requestedDate && !data.requestedFound && (
            <div className="rounded-2xl border border-amber-900/60 bg-amber-950/30 p-4">
              <p className="text-sm">
                No report was published for {fmtDate(data.requestedDate)}.{" "}
                <Link href="/agent-center" className="font-semibold text-red-400 underline">
                  See the latest report
                </Link>
              </p>
            </div>
          )}

          {!data.report && !data.requestedDate && (
            <div className="rounded-2xl border border-gray-800 bg-gray-900/60 p-6">
              <p className="font-bold">No reports published yet.</p>
              <p className="text-sm text-gray-400 mt-1">
                The daily report lands at 8 PM CT — the first published report will show up here.
              </p>
            </div>
          )}

          {data.report && (
            <>
              {!data.isToday && !data.requestedDate && (
                <div className="rounded-2xl border border-amber-900/60 bg-amber-950/30 p-4">
                  <p className="text-sm">
                    Today's report hasn't published yet — it lands at 8 PM CT. Showing the most recent
                    report, from {fmtDate(data.report.reportDate)}.
                  </p>
                </div>
              )}
              {data.requestedDate && data.requestedFound && (
                <p className="text-sm text-gray-400">
                  Viewing the report for {fmtDate(data.report.reportDate)}.{" "}
                  <Link href="/agent-center" className="font-semibold text-red-400 underline">
                    Back to the latest
                  </Link>
                </p>
              )}

              <p className="text-sm text-gray-400 -mb-2">
                Report for <span className="text-gray-100 font-semibold">{fmtDate(data.report.reportDate)}</span>
                {data.report.publishedAt && <> · published {fmtPublished(data.report.publishedAt)}</>}
              </p>

              {/* ── Wallboard ─────────────────────────────────────────── */}
              <section>
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                  {WALLBOARD.map((w) => (
                    <MetricCard key={w.key} label={w.label} icon={w.icon} m={data.report!.metrics[w.key]} />
                  ))}
                </div>
              </section>

              {/* ── Quality strip ─────────────────────────────────────── */}
              <section>
                <h2 className="flex items-center gap-2 font-extrabold mb-3">
                  <ListChecks className="h-5 w-5 text-red-400" /> Quality
                </h2>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <QualityCell label="Response rate">
                    {data.report.quality.responseRatePct == null ? NO_DATA : `${data.report.quality.responseRatePct}%`}
                  </QualityCell>
                  <QualityCell label="QA score">
                    {data.report.quality.qaScore == null
                      ? NO_DATA
                      : `${data.report.quality.qaScore}${data.report.quality.qaGoal != null ? ` / ${data.report.quality.qaGoal}` : ""}`}
                  </QualityCell>
                  <QualityCell label="Follow-ups sent / due">
                    {data.report.quality.followUpsDue == null && data.report.quality.followUpsSent == null
                      ? NO_DATA
                      : `${num(data.report.quality.followUpsSent)} of ${num(data.report.quality.followUpsDue)}`}
                  </QualityCell>
                  <QualityCell label="Opt-outs / complaints">
                    {num(data.report.quality.optOuts)}
                  </QualityCell>
                </div>
              </section>

              {/* ── Funnel board ──────────────────────────────────────── */}
              <section>
                <h2 className="flex items-center gap-2 font-extrabold mb-3">
                  <Filter className="h-5 w-5 text-red-400" /> Funnel today
                </h2>
                <div className="rounded-2xl border border-gray-800 bg-gray-900/60 p-4">
                  <div className="flex flex-wrap items-center gap-y-3">
                    {FUNNEL_STAGES.map((s, i) => (
                      <div key={s.key} className="flex items-center">
                        <div className="text-center px-1">
                          <p className="text-xl font-extrabold leading-none">
                            {data.report!.funnel[s.key] == null ? "—" : data.report!.funnel[s.key]!.toLocaleString("en-US")}
                          </p>
                          <p className="text-[11px] text-gray-400 mt-1">{s.label}</p>
                          {data.report!.funnel[s.key] == null && <p className="text-[11px] text-gray-500">{NO_DATA}</p>}
                        </div>
                        {i < FUNNEL_STAGES.length - 1 && <ChevronRight className="h-4 w-4 text-gray-600 mx-1 shrink-0" />}
                      </div>
                    ))}
                  </div>
                </div>
              </section>

              {/* ── Road to $10K ──────────────────────────────────────── */}
              <section>
                <h2 className="flex items-center gap-2 font-extrabold mb-3">
                  <Target className="h-5 w-5 text-red-400" /> Road to $10K
                </h2>
                <div className="rounded-2xl border border-red-900/50 bg-gray-900/60 p-5">
                  <p className="text-sm text-gray-300">
                    Active paying members:{" "}
                    <span className="font-extrabold text-lg text-white">{num(data.report.sprint.activePaying)}</span>
                    {data.report.sprint.targetSubs != null && (
                      <> of <span className="font-bold">{data.report.sprint.targetSubs.toLocaleString("en-US")}</span></>
                    )}
                    {data.report.sprint.progressPct != null && (
                      <span className="text-gray-400"> · {data.report.sprint.progressPct}% there</span>
                    )}
                  </p>
                  <div className="mt-3 h-3 rounded-full bg-gray-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-red-500"
                      style={{ width: `${data.report.sprint.progressPct == null ? 0 : Math.min(data.report.sprint.progressPct, 100)}%` }}
                    />
                  </div>
                  <p className="mt-3 text-sm text-gray-400">
                    Paid today: <span className="text-gray-100 font-semibold">{num(data.report.sprint.paidToday)}</span>
                    {data.report.sprint.rampTargetToday != null && (
                      <> · today's ramp target: <span className="text-gray-100 font-semibold">{data.report.sprint.rampTargetToday}</span></>
                    )}
                    {data.report.sprint.churnPct != null && (
                      <> · churn: <span className="text-gray-100 font-semibold">{data.report.sprint.churnPct}%</span></>
                    )}
                  </p>
                </div>
              </section>

              {/* ── Per-agent scorecard ───────────────────────────────── */}
              <section>
                <h2 className="flex items-center gap-2 font-extrabold mb-3">
                  <Users className="h-5 w-5 text-red-400" /> What each agent completed
                </h2>
                <div className="rounded-2xl border border-gray-800 bg-gray-900/60 p-5 space-y-2.5">
                  {data.report.agents.length === 0 && <p className="text-sm text-gray-400">{NO_DATA}</p>}
                  {data.report.agents.map((a) => (
                    <p key={a.name} className="text-sm">
                      <span className="font-bold text-gray-100">{a.name}:</span>{" "}
                      <span className="text-gray-300">{a.line}</span>
                    </p>
                  ))}
                </div>
              </section>

              {/* ── Today's drop + pulse ──────────────────────────────── */}
              <section className="grid md:grid-cols-2 gap-3">
                <div className="rounded-2xl border border-gray-800 bg-gray-900/60 p-5">
                  <h2 className="flex items-center gap-2 font-extrabold mb-3">
                    <BookOpen className="h-5 w-5 text-red-400" /> Today's drop — the Word
                  </h2>
                  {data.report.lesson ? (
                    <div className="text-sm space-y-1.5">
                      <p>
                        <span className="text-gray-400">Word:</span>{" "}
                        <span className="font-semibold text-gray-100">{data.report.lesson.word || NO_DATA}</span>
                      </p>
                      <p>
                        <span className="text-gray-400">Lesson:</span>{" "}
                        <span className="font-semibold text-gray-100">
                          {data.report.lesson.number != null ? `${data.report.lesson.number} — ` : ""}
                          {data.report.lesson.principle || NO_DATA}
                        </span>
                      </p>
                      {data.report.lesson.verse && (
                        <p className="text-gray-300">
                          {data.report.lesson.verse}
                          {data.report.lesson.quote && <> — “{data.report.lesson.quote}”</>}
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="text-sm text-gray-400">{NO_DATA}</p>
                  )}
                </div>
                <div className="rounded-2xl border border-gray-800 bg-gray-900/60 p-5">
                  <h2 className="flex items-center gap-2 font-extrabold mb-3">
                    <Radio className="h-5 w-5 text-red-400" /> Niche pulse acted on
                  </h2>
                  {data.report.pulse.length === 0 ? (
                    <p className="text-sm text-gray-400">{NO_DATA}</p>
                  ) : (
                    <ul className="text-sm space-y-2 list-disc pl-5 text-gray-300">
                      {data.report.pulse.map((p, i) => (
                        <li key={i}>
                          {p.headline}
                          {p.note && <span className="text-gray-400"> — {p.note}</span>}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>

              {/* ── Blockers & carry-overs ────────────────────────────── */}
              <section>
                <h2 className="flex items-center gap-2 font-extrabold mb-3">
                  <StickyNote className="h-5 w-5 text-red-400" /> Blockers &amp; carry-overs
                </h2>
                <div className="rounded-2xl border border-gray-800 bg-gray-900/60 p-5">
                  {data.report.notes ? (
                    <p className="text-sm text-gray-200 whitespace-pre-line">{data.report.notes}</p>
                  ) : (
                    <p className="text-sm text-gray-400">Nothing logged.</p>
                  )}
                </div>
              </section>

              {/* ── Live from the app (separate from the report) ──────── */}
              {data.live && (
                <section>
                  <div className="rounded-2xl border border-emerald-900/60 bg-emerald-950/20 p-5">
                    <h2 className="flex items-center gap-2 font-extrabold mb-1">
                      <Zap className="h-5 w-5 text-emerald-400" /> Live from the app
                    </h2>
                    <p className="text-xs text-gray-400 mb-3">
                      Counted by the app itself, right now — separate from the published report above.
                    </p>
                    <p className="text-sm text-gray-200">
                      Leads in today: <span className="font-bold">{data.live.leadsToday.toLocaleString("en-US")}</span>
                      {" · "}
                      New accounts today: <span className="font-bold">{data.live.signupsToday.toLocaleString("en-US")}</span>
                    </p>
                  </div>
                </section>
              )}

              {/* ── History strip ─────────────────────────────────────── */}
              {data.history.length > 0 && (
                <section>
                  <h2 className="font-extrabold mb-3">Previous days</h2>
                  <div className="flex flex-wrap gap-2">
                    {data.history.map((h) => (
                      <Link
                        key={h.date}
                        href={`/agent-center?date=${h.date}`}
                        className="rounded-xl border border-gray-800 bg-gray-900/60 px-3 py-2 text-xs hover:border-red-900/60"
                      >
                        <span className="font-bold text-gray-100">{h.date}</span>
                        <span className="text-gray-400">
                          {" "}· Paid: {h.paid == null ? NO_DATA : h.paid} · Ambassadors: {h.ambassadors == null ? NO_DATA : h.ambassadors}
                        </span>
                      </Link>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
