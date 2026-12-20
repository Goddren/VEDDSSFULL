import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";

/* Agent Center Dashboard (Dec 5, 2026). Types mirror the server view
   (server/services/agent-center-core.ts) — the page renders the published
   snapshot verbatim; attainment percentages arrive computed server-side
   so the page can never drift from the emailed report. A metric value of
   null means the report logged no data for it: the page prints
   "no data logged", never an estimate. */

export type AgentCenterMetricView = {
  value: number | null;
  goal: number | null;
  attainmentPct: number | null;
};

export type AgentCenterReportView = {
  reportDate: string;
  publishedAt: string;
  metrics: {
    prospects: AgentCenterMetricView;
    touches: AgentCenterMetricView;
    qualifiedConversations: AgentCenterMetricView;
    freeSignups: AgentCenterMetricView;
    paidSignups: AgentCenterMetricView;
    ambassadorsRecruited: AgentCenterMetricView;
  };
  quality: {
    responseRatePct: number | null;
    qaScore: number | null;
    qaGoal: number | null;
    followUpsDue: number | null;
    followUpsSent: number | null;
    optOuts: number | null;
  };
  funnel: {
    found: number | null;
    engaged: number | null;
    warm: number | null;
    dm: number | null;
    reply: number | null;
    free: number | null;
    paidAmbassador: number | null;
  };
  agents: { name: string; line: string }[];
  sprint: {
    activePaying: number | null;
    targetSubs: number | null;
    paidToday: number | null;
    rampTargetToday: number | null;
    churnPct: number | null;
    progressPct: number | null;
  };
  lesson: {
    word: string;
    number: number | null;
    principle: string;
    verse: string;
    quote: string;
  } | null;
  pulse: { headline: string; note: string | null }[];
  notes: string;
};

export type AgentCenterHistoryDay = {
  date: string;
  paid: number | null;
  ambassadors: number | null;
};

export type AgentCenterData = {
  enabled: boolean;
  today: string;
  requestedDate: string | null;
  requestedFound: boolean;
  isToday: boolean;
  report: AgentCenterReportView | null;
  history: AgentCenterHistoryDay[];
  live: { leadsToday: number; signupsToday: number } | null;
};

export type AgentCenterAccess = { enabled: boolean; allowed: boolean };

/** Nav gate: the Agent Center link renders only when the server says
 *  this member may see it (admin, or Gold / Platinum ambassador). */
export function useAgentCenterAccess() {
  return useQuery<AgentCenterAccess>({
    queryKey: ["/api/agent-center/access"],
    queryFn: () => apiRequest("GET", "/api/agent-center/access").then((r) => r.json()),
    staleTime: 5 * 60_000,
    retry: false,
  });
}

export function useAgentCenterReport(date: string | null) {
  const url = date ? `/api/agent-center/report?date=${date}` : "/api/agent-center/report";
  return useQuery<AgentCenterData>({
    queryKey: [url],
    queryFn: () => apiRequest("GET", url).then((r) => r.json()),
    retry: false,
  });
}

/* Campaign Captain funnel (Dec 20, 2026) — admin-only live counts from
   /api/agent-center/campaigns. A 403 (Gold/Platinum ambassador) resolves
   to null so the card simply does not render for non-admins. */
export type CampaignStatRow = {
  campaign: string;
  source: string | null;
  medium: string | null;
  views: number;
  signups: number;
  firstLesson: number | null;
  paid: number;
  viewToSignupPct: number | null;
  signupToLessonPct: number | null;
};

export type CampaignStatsData = {
  enabled: boolean;
  days: number;
  generatedAt: string;
  totals: {
    views: number;
    signups: number;
    attributedSignups: number;
    firstLesson: number | null;
    paid: number;
    usersWithLastLogin: number;
  };
  campaigns: CampaignStatRow[];
  topPaths: { path: string; views: number }[];
  definitions: string[];
  links: { label: string; path: string }[];
};

export function useCampaignStats(days: number) {
  const url = `/api/agent-center/campaigns?days=${days}`;
  return useQuery<CampaignStatsData | null>({
    queryKey: [url],
    queryFn: async () => {
      const res = await fetch(url, { credentials: "include" });
      if (res.status === 403) return null; // non-admin: card does not render
      if (!res.ok) throw new Error(`campaigns ${res.status}`);
      return res.json();
    },
    retry: false,
  });
}

/* VEDD Beginner Night registrations (Dec 20, 2026) — admin-only seat +
   waitlist counts from /api/agent-center/seminar. A 403 (Gold/Platinum
   ambassador) resolves to null so the card simply does not render. */
export type SeminarStatsData = {
  enabled: boolean;
  seminarKey: string;
  cap: number;
  registered: number;
  waitlisted: number;
  total: number;
  spotsLeft: number;
  byCampaign: { campaign: string; registered: number; waitlisted: number }[];
  generatedAt: string;
};

export function useSeminarStats() {
  const url = "/api/agent-center/seminar";
  return useQuery<SeminarStatsData | null>({
    queryKey: [url],
    queryFn: async () => {
      const res = await fetch(url, { credentials: "include" });
      if (res.status === 403) return null; // non-admin: card does not render
      if (!res.ok) throw new Error(`seminar ${res.status}`);
      return res.json();
    },
    retry: false,
  });
}
