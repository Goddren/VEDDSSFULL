import { useState } from "react";
import { Link, useSearch } from "wouter";
import {
  Gauge, Users, MessageSquare, Handshake, UserPlus, Crown,
  Filter, ListChecks, Target, BookOpen, Radio, StickyNote, Zap, ChevronRight, Megaphone, Copy, Check,
} from "lucide-react";
import { RevealSection } from "@/components/vault-motion";
import {
  useAgentCenterReport,
  useCampaignStats,
  useSeminarStats,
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


/* ── Campaign Captain board (Dec 20, 2026) ────────────────────────────────
   Live per-campaign funnel counted by the app itself: views -> signups ->
   first lesson -> paid. Admin-only on the server; non-admins get a 403 and
   this section renders nothing. Numbers are never blended into the
   published daily report above. */
function CampaignCaptainSection() {
  const [days, setDays] = useState(30);
  const [copied, setCopied] = useState<string | null>(null);
  const { data, isLoading, isError } = useCampaignStats(days);
  if (isLoading) return null;
  if (isError || !data) return null; // non-admin (403) or read failed: no card, no fake zeros

  const copyLink = (label: string, path: string) => {
    const url = `${window.location.origin}${path}`;
    navigator.clipboard?.writeText(url).then(() => {
      setCopied(label);
      setTimeout(() => setCopied(null), 2000);
    }).catch(() => {});
  };
  const pct = (v: number | null) => (v == null ? "—" : `${v}%`);

  return (
    <section>
      <h2 className="flex items-center gap-2 font-extrabold mb-3">
        <Megaphone className="h-5 w-5 text-amber-400" /> Campaign Captain — views to paid
      </h2>
      <div className="rounded-2xl border border-amber-900/60 bg-gray-900/60 p-5 space-y-4">
        {!data.enabled ? (
          <p className="text-sm text-gray-300">Campaign tracking is turned off (CAMPAIGN_TRACKING=off). No views or signup sources are being recorded.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {[7, 30, 90].map((d) => (
                <button
                  key={d}
                  onClick={() => setDays(d)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold ${days === d ? "bg-amber-400 text-black" : "bg-gray-800 text-gray-300"}`}
                >
                  {d} days
                </button>
              ))}
              <span className="text-xs text-gray-500 ml-auto">Counted live by the app · separate from the published report</span>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-center">
              {[
                { label: "Page views", value: data.totals.views },
                { label: "Signups", value: data.totals.signups },
                { label: "From a campaign", value: data.totals.attributedSignups },
                { label: "First lesson", value: data.totals.firstLesson },
                { label: "Paid", value: data.totals.paid },
              ].map((t) => (
                <div key={t.label} className="rounded-xl bg-black/30 border border-gray-800 p-3">
                  <p className="text-2xl font-extrabold">{t.value == null ? "—" : t.value.toLocaleString("en-US")}</p>
                  <p className="text-[11px] text-gray-400 mt-0.5">{t.label}</p>
                </div>
              ))}
            </div>

            {data.campaigns.length === 0 ? (
              <p className="text-sm text-gray-400">
                No page views or signups recorded in this window yet. Tracking starts when this ships —
                post a tracked link below and the first views land here. Nothing is backfilled.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm min-w-[560px]">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wide text-gray-500 border-b border-gray-800">
                      <th className="py-2 pr-3">Campaign</th>
                      <th className="py-2 pr-3">Views</th>
                      <th className="py-2 pr-3">Signups</th>
                      <th className="py-2 pr-3">View→Signup</th>
                      <th className="py-2 pr-3">First lesson</th>
                      <th className="py-2">Paid</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.campaigns.map((c) => (
                      <tr key={`${c.campaign}|${c.source ?? ""}|${c.medium ?? ""}`} className="border-b border-gray-800/60">
                        <td className="py-2 pr-3">
                          <span className="font-bold text-gray-100">{c.campaign}</span>
                          {(c.source || c.medium) && (
                            <span className="block text-xs text-gray-500">{[c.source, c.medium].filter(Boolean).join(" / ")}</span>
                          )}
                        </td>
                        <td className="py-2 pr-3">{c.views.toLocaleString("en-US")}</td>
                        <td className="py-2 pr-3 font-bold">{c.signups.toLocaleString("en-US")}</td>
                        <td className="py-2 pr-3">{pct(c.viewToSignupPct)}</td>
                        <td className="py-2 pr-3">
                          {c.firstLesson == null ? "—" : c.firstLesson.toLocaleString("en-US")}
                          {c.signupToLessonPct != null && <span className="text-xs text-gray-500"> ({pct(c.signupToLessonPct)})</span>}
                        </td>
                        <td className="py-2 font-bold text-emerald-300">{c.paid.toLocaleString("en-US")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {data.topPaths.length > 0 && (
              <p className="text-xs text-gray-400">
                Top pages: {data.topPaths.map((t) => `${t.path} (${t.views.toLocaleString("en-US")})`).join(" · ")}
              </p>
            )}

            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-gray-400 mb-2">
                Earn-Your-Way 7-Day Challenge — tracked links to post
              </p>
              <div className="space-y-1.5">
                {data.links.map((l) => (
                  <div key={l.label} className="flex items-center gap-2 text-sm">
                    <button
                      onClick={() => copyLink(l.label, l.path)}
                      className="flex items-center gap-1.5 rounded-lg bg-gray-800 hover:bg-gray-700 px-2.5 py-1.5 text-xs font-bold shrink-0"
                    >
                      {copied === l.label ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                      {copied === l.label ? "Copied" : "Copy"}
                    </button>
                    <span className="font-semibold text-gray-200 shrink-0">{l.label}</span>
                    <span className="text-xs text-gray-500 truncate">{l.path}</span>
                  </div>
                ))}
              </div>
            </div>

            <ul className="text-[11px] text-gray-500 space-y-1 list-disc pl-4">
              {data.definitions.map((d) => <li key={d}>{d}</li>)}
            </ul>
          </>
        )}
      </div>
    </section>
  );
}

/* ── VEDD Beginner Night board (Dec 20, 2026) ─────────────────────────────
   Live seat + waitlist counts for /seminar from seminar_registrations.
   Admin-only on the server; non-admins get a 403 and this section renders
   nothing. Date is TBD — the board says so, never a proposed date. */
function SeminarSection() {
  const { data, isLoading, isError } = useSeminarStats();
  if (isLoading) return null;
  if (isError || !data) return null; // non-admin (403) or read failed: no card, no fake zeros

  return (
    <section>
      <h2 className="flex items-center gap-2 font-extrabold mb-3">
        <Users className="h-5 w-5 text-amber-400" /> Beginner Night — seminar seats
      </h2>
      <div className="rounded-2xl border border-amber-900/60 bg-gray-900/60 p-5 space-y-4">
        <p className="text-sm text-gray-300">
          Free 90-minute virtual Beginner Night · date announced soon (not locked yet) ·{" "}
          <Link href="/seminar" className="font-semibold text-amber-300 underline">/seminar</Link>
        </p>
        {!data.enabled && (
          <p className="text-sm text-amber-200">
            Registration is turned off (SEMINAR_REGISTRATION=off). The list below is who already signed up.
          </p>
        )}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-center">
          {[
            { label: "Registered", value: data.registered },
            { label: "Waitlist", value: data.waitlisted },
            { label: "Seat cap", value: data.cap },
            { label: "Spots left", value: data.spotsLeft },
          ].map((t) => (
            <div key={t.label} className="rounded-xl bg-black/30 border border-gray-800 p-3">
              <p className="text-2xl font-extrabold">{t.value.toLocaleString("en-US")}</p>
              <p className="text-[11px] text-gray-400 mt-0.5">{t.label}</p>
            </div>
          ))}
        </div>
        {data.total === 0 ? (
          <p className="text-sm text-gray-400">
            Nobody on the list yet. Post the tracked link — /seminar?utm_source=instagram&amp;utm_medium=organic_social&amp;utm_campaign=vedd_seminar_virtual
            — and the first signups land here. Nothing is backfilled.
          </p>
        ) : data.byCampaign.length > 0 && (
          <p className="text-xs text-gray-400">
            By campaign:{" "}
            {data.byCampaign
              .map((c) => `${c.campaign} (${c.registered} in${c.waitlisted ? `, ${c.waitlisted} waitlisted` : ""})`)
              .join(" · ")}
          </p>
        )}
        <p className="text-[11px] text-gray-500">
          One signup per email. Past the cap, new signups waitlist in order. Counts only on this card — no names or emails here.
        </p>
      </div>
    </section>
  );
}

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

          <CampaignCaptainSection />
          <SeminarSection />
        </>
      )}
    </div>
  );
}
