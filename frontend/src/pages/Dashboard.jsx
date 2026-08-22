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
  const { data: m } = useQuery({ queryKey: ["metrics"], queryFn: async () => (await api.get("/metrics/summary")).data });
  const { data: perf } = useQuery({ queryKey: ["perf"], queryFn: async () => (await api.get("/analytics/performance")).data });
  const { data: acts } = useQuery({ queryKey: ["acts"], queryFn: async () => (await api.get("/activities")).data });

  if (!s || !m) return <div className="text-muted-foreground">Loading dashboard…</div>;

  const bc = m.bassett_current, ame = m.all_model_evaluations, fnd = m.findings;
  const cards = [
    { label: `Bassett Pass Rate (${m.active_version || "current"})`, value: bc.pass_rate != null ? `${bc.pass_rate}%` : "—", sub: `${bc.label} · latest eval per test`, title: bc.definition, icon: CheckCircle2, accent: "#16a34a", to: "/testcases" },
    { label: "Bassett Failed", value: bc.failed, sub: `of ${bc.evaluated} evaluated tests (${m.active_version})`, title: bc.definition, icon: XCircle, accent: "#dc2626", to: "/testcases" },
    { label: "Bassett Avg Score", value: m.bassett_avg_score.value ?? "—", sub: m.bassett_avg_score.unit, title: m.bassett_avg_score.definition, icon: ActIcon, accent: "#f47b20", to: "/performance" },
    { label: "All Model Evaluations", value: ame.label, sub: "Bassett + ChatGPT + Claude mixed", title: ame.definition, icon: ClipboardCheck, accent: "#2f3f96", to: "/comparison" },
    { label: "Open Findings", value: fnd.open, sub: `${fnd.open_critical} critical (C4-C5)`, title: fnd.definition, icon: Flag, accent: "#f97316", to: "/findings" },
    { label: "Awaiting Fix", value: fnd.awaiting_fix, sub: "open findings in dev", title: fnd.definition, icon: Wrench, accent: "#2f3f96", to: "/findings" },
    { label: "Ready for Retest", value: fnd.ready_for_retest, sub: "findings awaiting retest", title: fnd.definition, icon: RefreshCw, accent: "#0ea5e9", to: "/findings" },
    { label: "Regression (latest run)", value: m.regression_current ? `${m.regression_current.passed}/${m.regression_current.passed + m.regression_current.failed}` : "—", sub: m.regression_current ? `${m.regression_current.label.split(":")[1].trim()} · ${m.regression_current.suite}` : "no run for this version", title: m.regression_current?.definition, icon: FileClock, accent: "#dc2626", to: "/regression" },
    { label: "Total Test Cases", value: m.test_cases.total, sub: `${bc.evaluated} evaluated on ${m.active_version} · ${m.test_cases.total - bc.evaluated} not yet`, title: m.test_cases.definition, icon: ClipboardCheck, accent: "#16215a", to: "/testcases" },
    { label: "Active Projects", value: s.active_projects, sub: "testing projects", icon: FolderKanban, accent: "#16215a", to: "/projects" },
    { label: "Retest Executions", value: m.retests.total, sub: `${m.retests.completed} completed`, icon: Clock, accent: "#64748b", to: "/testcases" },
    { label: "Demo Approved", value: s.demo_approved, sub: "demo library", icon: Star, accent: "#f59e0b", to: "/demos" },
  ];

  const modelData = (perf?.model_summary || []).map((m) => ({ name: m.model, score: m.avg_score }));

  return (
    <div>
      <PageHeader title="QA Dashboard" subtitle={`Every metric states its unit and denominator — hover any card for the exact definition. Active version: ${m.active_version || "—"}.`} />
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
                  <div className="text-[var(--ink)]">{a.action}{a.detail ? <span className="text-muted-foreground"> · {a.detail}</span> : null}</div>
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
