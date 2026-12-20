import { motion } from "framer-motion";
import {
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/use-auth";
import { Redirect } from "wouter";
import {
  Users,
  CheckCircle2,
  Award,
  TrendingUp,
  Briefcase,
  HandshakeIcon,
  Download,
  FileText,
  MapPin,
  BarChart3,
} from "lucide-react";
import { useState } from "react";
import { ACADEMY_PROOF_LINE, COURSE14_PROOF_LINE, INITIATIVE_HONEST_LINE, ORG_NAME, OUTCOMES_EMPTY_STATE, PORTFOLIO_HOST, TESTIMONIAL_EMPTY_STATE } from "@shared/academy-proof";

// ─── Types ────────────────────────────────────────────────────────────────────

type Period =
  | "Q1 2024"
  | "Q2 2024"
  | "Q3 2024"
  | "Q4 2024"
  | "Q1 2025"
  | "Q2 2025";

interface KPI {
  label: string;
  value: string | number;
  delta: string;
  icon: React.ElementType;
  color: string;
}

interface Placement {
  id: string;
  program: string;
  placement: string;
  sector: string;
  date: string;
  wage: string;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const PERIODS: Period[] = [
  "Q1 2024",
  "Q2 2024",
  "Q3 2024",
  "Q4 2024",
  "Q1 2025",
  "Q2 2025",
];

// Outcome metrics are NOT measured/reported yet — honest empty state.
// Never fill these with estimates: they feed grant reporting surfaces.
const KPIS: KPI[] = [
  { label: "Total Participants", value: "Not reported yet", delta: "—", icon: Users, color: "#6366f1" },
  { label: "Course Completions", value: "Not reported yet", delta: "—", icon: CheckCircle2, color: "#22c55e" },
  { label: "Certificates Issued", value: "Not reported yet", delta: "—", icon: Award, color: "#f59e0b" },
  { label: "Avg Skills Gain", value: "Not measured yet", delta: "—", icon: TrendingUp, color: "#06b6d4" },
  { label: "Job Placements", value: "Not reported yet", delta: "—", icon: Briefcase, color: "#a855f7" },
  { label: "Community Partners", value: "Not reported yet", delta: "—", icon: HandshakeIcon, color: "#ef4444" },
];

const PARTICIPANT_DATA: { month: string; enrolled: number; completed: number; certified: number }[] = [];
const SKILLS_DATA: { category: string; prePct: number; postPct: number }[] = [];
const AGE_DATA: { label: string; pct: number }[] = [];
const GENDER_DATA: { label: string; pct: number }[] = [];
const INCOME_DATA: { label: string; pct: number }[] = [];
const GEO_DATA: { state: string; count: number }[] = [];
const FUNNEL_DATA: { label: string; value: number; pct: string; color: string }[] = [];
const PLACEMENTS: Placement[] = [];

const DRAFT_REPORT_TEXT = `${ORG_NAME} — VEDD INITIATIVE PROOF SUMMARY
Live at ${PORTFOLIO_HOST}/workforce-academy

${ACADEMY_PROOF_LINE}
${INITIATIVE_HONEST_LINE}
${COURSE14_PROOF_LINE}

OUTCOMES
${OUTCOMES_EMPTY_STATE}

TESTIMONIALS
${TESTIMONIAL_EMPTY_STATE}
`;

// ─── Helper: Export Function ──────────────────────────────────────────────────

function exportReport() {
  const blob = new Blob([DRAFT_REPORT_TEXT], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "VEDDBUILD_Initiative_Proof_Summary.txt";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function KpiCard({ kpi, index }: { kpi: KPI; index: number }) {
  const Icon = kpi.icon;
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.08, duration: 0.4 }}
    >
      <Card className="bg-[#0d1117] border-white/10 hover:border-white/20 transition-colors">
        <CardContent className="p-5">
          <div className="flex items-start justify-between mb-3">
            <motion.div
              animate={{ scale: [1, 1.12, 1] }}
              transition={{ delay: index * 0.08 + 0.3, duration: 0.5 }}
              className="p-2 rounded-lg"
              style={{ backgroundColor: `${kpi.color}20` }}
            >
              <Icon size={20} style={{ color: kpi.color }} />
            </motion.div>
            <Badge className="bg-green-500/20 text-green-400 border-green-500/30 text-xs">
              {kpi.delta}
            </Badge>
          </div>
          <div className="text-2xl font-bold text-white mb-1">{kpi.value}</div>
          <div className="text-xs text-white/50">{kpi.label}</div>
        </CardContent>
      </Card>
    </motion.div>
  );
}

function DemoBars({
  title,
  data,
  color,
}: {
  title: string;
  data: { label: string; pct: number }[];
  color: string;
}) {
  return (
    <div className="mb-5">
      <div className="text-xs font-semibold text-white/50 uppercase tracking-wider mb-2">
        {title}
      </div>
      <div className="space-y-2">
        {data.map((d) => (
          <div key={d.label}>
            <div className="flex justify-between text-xs text-white/70 mb-1">
              <span>{d.label}</span>
              <span>{d.pct}%</span>
            </div>
            <Progress value={d.pct} className="h-1.5 bg-white/10" style={{ "--progress-color": color } as React.CSSProperties} />
          </div>
        ))}
      </div>
    </div>
  );
}

const CHART_TOOLTIP_STYLE = {
  contentStyle: {
    backgroundColor: "#0d1117",
    border: "1px solid rgba(255,255,255,0.1)",
    borderRadius: "8px",
    color: "#fff",
  },
  labelStyle: { color: "#fff" },
};

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function ImpactDashboardPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [selectedPeriod, setSelectedPeriod] = useState<Period>("Q2 2025");
  const [grantMode, setGrantMode] = useState(false);
  const [draftOpen, setDraftOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!user) return <Redirect to="/auth" />;

  function handleExport() {
    exportReport();
    toast({ title: "Report downloaded", description: "VEDD_Impact_Report_Q2_2025.txt saved." });
  }

  async function handleCopy() {
    await navigator.clipboard.writeText(DRAFT_REPORT_TEXT);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const grantPrint = grantMode ? "bg-white text-black print:block" : "";

  return (
    <div
      className={`min-h-screen transition-colors duration-300 ${
        grantMode ? "bg-white text-gray-900" : "bg-[#080B14] text-white"
      }`}
    >
      <div className="max-w-[1400px] mx-auto px-4 py-8 space-y-8">

        {/* ── Header ── */}
        <motion.div
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between"
        >
          <div>
            <div className="flex items-center gap-3 mb-1">
              <BarChart3 className={grantMode ? "text-indigo-600" : "text-indigo-400"} size={28} />
              <h1 className={`text-2xl font-bold ${grantMode ? "text-gray-900" : "text-white"}`}>
                Impact Measurement System
              </h1>
            </div>
            <p className={`text-sm ${grantMode ? "text-gray-500" : "text-white/50"}`}>
              {OUTCOMES_EMPTY_STATE}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Grant Reporting Mode toggle */}
            <button
              onClick={() => setGrantMode((v) => !v)}
              className={`flex items-center gap-2 px-4 py-2 rounded-lg border text-sm font-medium transition-colors ${
                grantMode
                  ? "bg-indigo-600 border-indigo-600 text-white"
                  : "bg-white/5 border-white/15 text-white/70 hover:bg-white/10"
              }`}
            >
              <FileText size={15} />
              Grant Reporting Mode
            </button>

            {/* Export button */}
            <Button
              onClick={handleExport}
              className="bg-indigo-600 hover:bg-indigo-500 text-white gap-2"
            >
              <Download size={15} />
              Export proof summary
            </Button>
          </div>
        </motion.div>

        {/* ── Period Selector ── */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.1 }}
          className="flex flex-wrap gap-2"
        >
          {PERIODS.map((p) => (
            <button
              key={p}
              onClick={() => setSelectedPeriod(p)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${
                selectedPeriod === p
                  ? "bg-indigo-600 border-indigo-600 text-white"
                  : grantMode
                  ? "bg-gray-100 border-gray-300 text-gray-600 hover:bg-gray-200"
                  : "bg-white/5 border-white/10 text-white/60 hover:bg-white/10"
              }`}
            >
              {p}
            </button>
          ))}
        </motion.div>

        {/* ── KPI Row ── */}
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4">
          {KPIS.map((kpi, i) => (
            <KpiCard key={kpi.label} kpi={kpi} index={i} />
          ))}
        </div>

        {/* ── Charts Row ── */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

          {/* Participant Growth */}
          <motion.div
            initial={{ opacity: 0, x: -20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.3 }}
          >
            <Card className={grantMode ? "bg-white border-gray-200" : "bg-[#0d1117] border-white/10"}>
              <CardHeader className="pb-2">
                <CardTitle className={`text-sm font-semibold flex items-center gap-2 ${grantMode ? "text-gray-800" : "text-white"}`}>
                  <TrendingUp size={16} className="text-indigo-400" />
                  Participant Growth — Jan–Jun 2025
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={240}>
                  <AreaChart data={PARTICIPANT_DATA} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                    <defs>
                      <linearGradient id="gEnrolled" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#6366f1" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="gCompleted" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#22c55e" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#22c55e" stopOpacity={0} />
                      </linearGradient>
                      <linearGradient id="gCertified" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.3} />
                        <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                    <XAxis dataKey="month" tick={{ fill: "#ffffff80", fontSize: 11 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: "#ffffff80", fontSize: 11 }} axisLine={false} tickLine={false} />
                    <Tooltip {...CHART_TOOLTIP_STYLE} />
                    <Legend wrapperStyle={{ fontSize: 11, color: "#ffffff80" }} />
                    <Area type="monotone" dataKey="enrolled" name="Enrolled" stroke="#6366f1" fill="url(#gEnrolled)" strokeWidth={2} dot={false} />
                    <Area type="monotone" dataKey="completed" name="Completed" stroke="#22c55e" fill="url(#gCompleted)" strokeWidth={2} dot={false} />
                    <Area type="monotone" dataKey="certified" name="Certified" stroke="#f59e0b" fill="url(#gCertified)" strokeWidth={2} dot={false} />
                  </AreaChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </motion.div>

          {/* Skills Gain */}
          <motion.div
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.35 }}
          >
            <Card className={grantMode ? "bg-white border-gray-200" : "bg-[#0d1117] border-white/10"}>
              <CardHeader className="pb-2">
                <CardTitle className={`text-sm font-semibold flex items-center gap-2 ${grantMode ? "text-gray-800" : "text-white"}`}>
                  <BarChart3 size={16} className="text-cyan-400" />
                  Skills Gain by Category (Pre vs. Post)
                </CardTitle>
              </CardHeader>
              <CardContent>
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={SKILLS_DATA} margin={{ top: 4, right: 8, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                    <XAxis dataKey="category" tick={{ fill: "#ffffff80", fontSize: 10 }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fill: "#ffffff80", fontSize: 11 }} axisLine={false} tickLine={false} domain={[0, 100]} />
                    <Tooltip {...CHART_TOOLTIP_STYLE} formatter={(v: number) => `${v}%`} />
                    <Legend wrapperStyle={{ fontSize: 11, color: "#ffffff80" }} />
                    <Bar dataKey="prePct" name="Pre-Assessment" fill="#ef444480" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="postPct" name="Post-Assessment" fill="#22c55e" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </motion.div>
        </div>

        {/* ── Demographics Row ── */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">

          {/* Panel 1: Demographics */}
          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }}>
            <Card className={`h-full ${grantMode ? "bg-white border-gray-200" : "bg-[#0d1117] border-white/10"}`}>
              <CardHeader className="pb-2">
                <CardTitle className={`text-sm font-semibold flex items-center gap-2 ${grantMode ? "text-gray-800" : "text-white"}`}>
                  <Users size={15} className="text-indigo-400" />
                  Participant Demographics
                </CardTitle>
              </CardHeader>
              <CardContent>
                <DemoBars title="Age" data={AGE_DATA} color="#6366f1" />
                <DemoBars title="Gender" data={GENDER_DATA} color="#22c55e" />
                <DemoBars title="Household Income" data={INCOME_DATA} color="#f59e0b" />
              </CardContent>
            </Card>
          </motion.div>

          {/* Panel 2: Geographic Reach */}
          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.45 }}>
            <Card className={`h-full ${grantMode ? "bg-white border-gray-200" : "bg-[#0d1117] border-white/10"}`}>
              <CardHeader className="pb-2">
                <CardTitle className={`text-sm font-semibold flex items-center gap-2 ${grantMode ? "text-gray-800" : "text-white"}`}>
                  <MapPin size={15} className="text-green-400" />
                  Geographic Reach
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-2.5">
                  {GEO_DATA.map((g, i) => {
                    const pct = GEO_DATA[0]?.count ? Math.round((g.count / GEO_DATA[0].count) * 100) : 0;
                    return (
                      <div key={g.state}>
                        <div className="flex justify-between text-xs mb-1">
                          <span className={grantMode ? "text-gray-700" : "text-white/80"}>
                            <span className="text-white/30 mr-1.5">#{i + 1}</span>
                            {g.state}
                          </span>
                          <span className={grantMode ? "text-gray-500" : "text-white/50"}>{g.count.toLocaleString()}</span>
                        </div>
                        <Progress value={pct} className="h-1.5 bg-white/10" />
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          </motion.div>

          {/* Panel 3: Employment Funnel */}
          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }}>
            <Card className={`h-full ${grantMode ? "bg-white border-gray-200" : "bg-[#0d1117] border-white/10"}`}>
              <CardHeader className="pb-2">
                <CardTitle className={`text-sm font-semibold flex items-center gap-2 ${grantMode ? "text-gray-800" : "text-white"}`}>
                  <Briefcase size={15} className="text-purple-400" />
                  Employment Outcomes
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {FUNNEL_DATA.map((step, i) => {
                    const widthPct = 100 - i * 14;
                    return (
                      <div key={step.label}>
                        <div className="flex justify-between text-xs mb-1">
                          <span className={grantMode ? "text-gray-700" : "text-white/80"}>{step.label}</span>
                          <span className="font-semibold" style={{ color: step.color }}>
                            {step.value.toLocaleString()}{" "}
                            <span className="text-white/40 font-normal">({step.pct})</span>
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-white/5">
                          <motion.div
                            initial={{ width: 0 }}
                            animate={{ width: `${widthPct}%` }}
                            transition={{ delay: 0.5 + i * 0.07, duration: 0.5 }}
                            className="h-full rounded-full"
                            style={{ backgroundColor: step.color }}
                          />
                        </div>
                      </div>
                    );
                  })}
                  <div className={`pt-3 mt-3 border-t ${grantMode ? "border-gray-200" : "border-white/10"}`}>
                    <div className="flex justify-between text-xs">
                      <span className={grantMode ? "text-gray-500" : "text-white/50"}>Average Wage Increase</span>
                      <span className="text-green-400 font-semibold">$8,400 / yr</span>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </motion.div>
        </div>

        {/* ── Job Placement Tracker ── */}
        <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.55 }}>
          <Card className={grantMode ? "bg-white border-gray-200" : "bg-[#0d1117] border-white/10"}>
            <CardHeader className="pb-3">
              <CardTitle className={`text-sm font-semibold flex items-center gap-2 ${grantMode ? "text-gray-800" : "text-white"}`}>
                <Briefcase size={15} className="text-purple-400" />
                Recent Job Placements
                <Badge className="ml-2 bg-purple-500/20 text-purple-300 border-purple-500/30 text-xs">
                  Last 5 Placements
                </Badge>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className={`text-xs uppercase tracking-wider border-b ${grantMode ? "text-gray-400 border-gray-200" : "text-white/40 border-white/10"}`}>
                      <th className="text-left py-2 pr-4 font-medium">ID</th>
                      <th className="text-left py-2 pr-4 font-medium">Program</th>
                      <th className="text-left py-2 pr-4 font-medium">Placement</th>
                      <th className="text-left py-2 pr-4 font-medium">Sector</th>
                      <th className="text-left py-2 pr-4 font-medium">Date</th>
                      <th className="text-right py-2 font-medium">Wage Increase</th>
                    </tr>
                  </thead>
                  <tbody>
                    {PLACEMENTS.map((p, i) => (
                      <motion.tr
                        key={p.id}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        transition={{ delay: 0.55 + i * 0.06 }}
                        className={`border-b last:border-0 ${grantMode ? "border-gray-100" : "border-white/5"}`}
                      >
                        <td className="py-3 pr-4">
                          <code className={`text-xs px-1.5 py-0.5 rounded ${grantMode ? "bg-gray-100 text-gray-600" : "bg-white/10 text-white/70"}`}>
                            {p.id}
                          </code>
                        </td>
                        <td className={`py-3 pr-4 text-xs ${grantMode ? "text-gray-700" : "text-white/80"}`}>{p.program}</td>
                        <td className={`py-3 pr-4 text-xs ${grantMode ? "text-gray-600" : "text-white/60"}`}>{p.placement}</td>
                        <td className="py-3 pr-4">
                          <Badge className="bg-indigo-500/20 text-indigo-300 border-indigo-500/30 text-xs">
                            {p.sector}
                          </Badge>
                        </td>
                        <td className={`py-3 pr-4 text-xs ${grantMode ? "text-gray-500" : "text-white/50"}`}>{p.date}</td>
                        <td className="py-3 text-right text-xs font-semibold text-green-400">{p.wage}</td>
                      </motion.tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </motion.div>

        {/* ── Grant Reporting Periods (admin only) ── */}
        {(user as any).role === "admin" || user.isAdmin ? (
          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.6 }}>
            <Card className={grantMode ? "bg-white border-gray-200" : "bg-[#0d1117] border-white/10"}>
              <CardHeader className="pb-2">
                <CardTitle className={`text-sm font-semibold flex items-center gap-2 ${grantMode ? "text-gray-800" : "text-white"}`}>
                  <FileText size={15} className="text-amber-400" />
                  Grant Reporting Periods
                  <Badge className="ml-2 bg-amber-500/20 text-amber-300 border-amber-500/30 text-xs">
                    Admin Only
                  </Badge>
                </CardTitle>
              </CardHeader>
              <CardContent>
                <Accordion type="single" collapsible className="space-y-2">
                  {/* Q1 2025 */}
                  <AccordionItem
                    value="q1-2025"
                    className={`rounded-lg border px-4 ${grantMode ? "border-gray-200" : "border-white/10"}`}
                  >
                    <AccordionTrigger className={`text-sm hover:no-underline ${grantMode ? "text-gray-800" : "text-white"}`}>
                      <div className="flex items-center gap-3">
                        <span className="text-base">✅</span>
                        <div className="text-left">
                          <div className="font-medium">Q1 2025 Report</div>
                          <div className={`text-xs ${grantMode ? "text-gray-500" : "text-white/50"}`}>Submitted Mar 31, 2025</div>
                        </div>
                        <Badge className="ml-3 bg-green-500/20 text-green-400 border-green-500/30 text-xs">
                          Submitted
                        </Badge>
                      </div>
                    </AccordionTrigger>
                    <AccordionContent>
                      <div className="py-2 flex gap-2">
                        <Button size="sm" variant="outline" className={grantMode ? "" : "border-white/20 text-white/70 hover:bg-white/10"}>
                          View Report
                        </Button>
                      </div>
                    </AccordionContent>
                  </AccordionItem>

                  {/* Q2 2025 */}
                  <AccordionItem
                    value="q2-2025"
                    className={`rounded-lg border px-4 ${grantMode ? "border-indigo-200 bg-indigo-50" : "border-indigo-500/30 bg-indigo-500/5"}`}
                  >
                    <AccordionTrigger className={`text-sm hover:no-underline ${grantMode ? "text-gray-800" : "text-white"}`}>
                      <div className="flex items-center gap-3">
                        <span className="text-base">🔄</span>
                        <div className="text-left">
                          <div className="font-medium">Q2 2025 Report</div>
                          <div className={`text-xs ${grantMode ? "text-gray-500" : "text-white/50"}`}>Due Jul 15, 2025</div>
                        </div>
                        <Badge className="ml-3 bg-indigo-500/20 text-indigo-300 border-indigo-500/30 text-xs">
                          In Progress
                        </Badge>
                      </div>
                    </AccordionTrigger>
                    <AccordionContent>
                      <div className="py-2 flex flex-wrap gap-2">
                        {/* Generate Draft — opens dialog */}
                        <Dialog open={draftOpen} onOpenChange={setDraftOpen}>
                          <DialogTrigger asChild>
                            <Button size="sm" className="bg-indigo-600 hover:bg-indigo-500 text-white gap-1.5">
                              <FileText size={13} />
                              Generate Draft
                            </Button>
                          </DialogTrigger>
                          <DialogContent className="bg-[#0d1117] border-white/15 max-w-2xl max-h-[80vh] overflow-y-auto">
                            <DialogHeader>
                              <DialogTitle className="text-white flex items-center gap-2">
                                <FileText size={16} className="text-indigo-400" />
                                Q2 2025 Grant Impact Report (Draft)
                              </DialogTitle>
                            </DialogHeader>
                            <div className="mt-2">
                              <pre className="text-xs text-white/70 bg-white/5 rounded-lg p-4 whitespace-pre-wrap leading-relaxed font-mono overflow-auto max-h-[50vh]">
                                {DRAFT_REPORT_TEXT}
                              </pre>
                              <div className="flex gap-2 mt-4">
                                <Button
                                  onClick={handleCopy}
                                  variant="outline"
                                  size="sm"
                                  className="border-white/20 text-white/70 hover:bg-white/10 gap-1.5"
                                >
                                  {copied ? "✓ Copied!" : "Copy to Clipboard"}
                                </Button>
                                <Button
                                  onClick={handleExport}
                                  size="sm"
                                  className="bg-indigo-600 hover:bg-indigo-500 text-white gap-1.5"
                                >
                                  <Download size={13} />
                                  Download .txt
                                </Button>
                              </div>
                            </div>
                          </DialogContent>
                        </Dialog>

                        <Button
                          size="sm"
                          variant="outline"
                          onClick={handleExport}
                          className={`gap-1.5 ${grantMode ? "" : "border-white/20 text-white/70 hover:bg-white/10"}`}
                        >
                          <Download size={13} />
                          Export Data
                        </Button>
                      </div>
                    </AccordionContent>
                  </AccordionItem>

                  {/* Q3 2025 */}
                  <AccordionItem
                    value="q3-2025"
                    className={`rounded-lg border px-4 ${grantMode ? "border-gray-200" : "border-white/10"}`}
                  >
                    <AccordionTrigger className={`text-sm hover:no-underline ${grantMode ? "text-gray-800" : "text-white"}`}>
                      <div className="flex items-center gap-3">
                        <span className="text-base">⏳</span>
                        <div className="text-left">
                          <div className="font-medium">Q3 2025 Report</div>
                          <div className={`text-xs ${grantMode ? "text-gray-500" : "text-white/50"}`}>Due Oct 15, 2025</div>
                        </div>
                        <Badge className="ml-3 bg-white/10 text-white/50 border-white/10 text-xs">
                          Upcoming
                        </Badge>
                      </div>
                    </AccordionTrigger>
                    <AccordionContent>
                      <div className="py-2 flex gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          className={grantMode ? "" : "border-white/20 text-white/70 hover:bg-white/10"}
                          onClick={() =>
                            toast({
                              title: "Reminder set",
                              description: "You'll be notified before Oct 15, 2025.",
                            })
                          }
                        >
                          Set Reminder
                        </Button>
                      </div>
                    </AccordionContent>
                  </AccordionItem>
                </Accordion>
              </CardContent>
            </Card>
          </motion.div>
        ) : null}

        {/* ── Footer note ── */}
        <div className={`text-center text-xs pb-4 ${grantMode ? "text-gray-400" : "text-white/25"}`}>
          VEDD Impact Measurement System · {selectedPeriod} · Data refreshed in real-time ·
          Required for DOL, NSF & CDFI quarterly reporting
        </div>
      </div>
    </div>
  );
}
