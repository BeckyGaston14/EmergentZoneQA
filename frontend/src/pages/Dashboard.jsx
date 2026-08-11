import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useNavigate } from "react-router-dom";
import { StatCard, PageHeader, Section } from "../components/shared";
import {
  FolderKanban, CheckCircle2, XCircle, AlertTriangle, Flag, Wrench, RefreshCw, Star,
  ClipboardCheck, Clock, FileClock, Activity as ActIcon,
} from "lucide-react";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from "recharts";

export default function Dashboard() {
  const nav = useNavigate();
  const { data: s } = useQuery({ queryKey: ["stats"], queryFn: async () => (await api.get("/dashboard/stats")).data });
  const { data: perf } = useQuery({ queryKey: ["perf"], queryFn: async () => (await api.get("/analytics/performance")).data });
  const { data: acts } = useQuery({ queryKey: ["acts"], queryFn: async () => (await api.get("/activities")).data });

  if (!s) return <div className="text-muted-foreground">Loading dashboard…</div>;

  const cards = [
    { label: "Active Projects", value: s.active_projects, icon: FolderKanban, accent: "#16215a", to: "/projects" },
    { label: "Bassett Passed", value: s.bassett_passed, icon: CheckCircle2, accent: "#16a34a", to: "/testcases" },
    { label: "Bassett Failed", value: s.bassett_failed, icon: XCircle, accent: "#dc2626", to: "/testcases" },
    { label: "Bassett Accuracy", value: s.bassett_accuracy, sub: "avg score / 10", icon: ActIcon, accent: "#f47b20", to: "/performance" },
    { label: "Critical Findings", value: s.critical_findings, icon: AlertTriangle, accent: "#dc2626", to: "/findings" },
    { label: "Open Findings", value: s.open_findings, icon: Flag, accent: "#f97316", to: "/findings" },
    { label: "Awaiting Fix", value: s.awaiting_fix, icon: Wrench, accent: "#2f3f96", to: "/findings" },
    { label: "Ready for Retest", value: s.ready_for_retest, icon: RefreshCw, accent: "#0ea5e9", to: "/regression" },
    { label: "Regression Failures", value: s.regression_failures, icon: FileClock, accent: "#dc2626", to: "/regression" },
    { label: "Demo Approved", value: s.demo_approved, icon: Star, accent: "#f59e0b", to: "/demos" },
    { label: "Tests In Progress", value: s.tests_in_progress, icon: Clock, accent: "#64748b", to: "/testcases" },
    { label: "Total Tests", value: s.total_tests, icon: ClipboardCheck, accent: "#16215a", to: "/testcases" },
  ];

  const modelData = (perf?.model_summary || []).map((m) => ({ name: m.model, score: m.avg_score }));

  return (
    <div>
      <PageHeader title="QA Dashboard" subtitle="Bassett quality health at a glance — every number traces to underlying test records." />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        {cards.map((c) => <StatCard key={c.label} {...c} testid={`stat-${c.label.toLowerCase().replace(/\s+/g, "-")}`} onClick={() => nav(c.to)} />)}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2">
          <Section title="Bassett vs. Benchmark Models — Average Score">
            <ResponsiveContainer width="100%" height={260}>
              <BarChart data={modelData}>
                <XAxis dataKey="name" tick={{ fontSize: 13 }} />
                <YAxis domain={[0, 10]} tick={{ fontSize: 12 }} />
                <Tooltip />
                <Bar dataKey="score" radius={[6, 6, 0, 0]}>
                  {modelData.map((d, i) => <Cell key={i} fill={d.name === "Bassett" ? "#f47b20" : "#2f3f96"} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
            <div className="flex gap-4 mt-3 text-xs text-muted-foreground">
              <span className="flex items-center gap-2"><i className="h-3 w-3 rounded" style={{ background: "#f47b20" }} />Bassett (evaluated)</span>
              <span className="flex items-center gap-2"><i className="h-3 w-3 rounded" style={{ background: "#2f3f96" }} />Benchmarks</span>
            </div>
          </Section>
        </div>
        <Section title="Recent Activity">
          <div className="space-y-3 max-h-[300px] overflow-y-auto">
            {(acts || []).slice(0, 12).map((a) => (
              <div key={a.id} className="flex gap-3 text-sm">
                <div className="mt-1 h-1.5 w-1.5 rounded-full bg-[var(--orange)] shrink-0" />
                <div>
                  <div className="text-[var(--ink)]">{a.action} <span className="text-muted-foreground">· {a.detail}</span></div>
                  <div className="text-[11px] text-muted-foreground">{a.user} · {new Date(a.created_at).toLocaleString()}</div>
                </div>
              </div>
            ))}
          </div>
        </Section>
      </div>
    </div>
  );
}
