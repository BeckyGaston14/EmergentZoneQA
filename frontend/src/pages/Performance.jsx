import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { PageHeader, StatCard } from "../components/shared";
import { Trophy, TrendingDown, AlertOctagon, Target } from "lucide-react";
import { RadarChart, PolarGrid, PolarAngleAxis, Radar, ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Cell } from "recharts";

const DIM_LABELS = { accuracy: "Accuracy", current_code: "Current Code", interpretation: "Interpretation", calculation: "Calculation", context: "Context", missing_info: "Missing Info", followup: "Follow-Up", citation_accuracy: "Citation", source_quality: "Source Qual.", guidance: "Guidance", completeness: "Completeness", usefulness: "Usefulness" };

export default function Performance() {
  const { data: s } = useQuery({ queryKey: ["stats"], queryFn: async () => (await api.get("/dashboard/stats")).data });
  const { data: perf } = useQuery({ queryKey: ["perf"], queryFn: async () => (await api.get("/analytics/performance")).data });
  if (!s || !perf) return <div className="text-muted-foreground">Loading…</div>;

  const RADAR_SHORT = { accuracy: "Accuracy", citation_accuracy: "Citation", interpretation: "Interpret.", calculation: "Calc.", context: "Context", completeness: "Complete.", usefulness: "Useful.", current_code: "Current Code", missing_info: "Missing Info", followup: "Follow-Up", source_quality: "Source Qual.", guidance: "Guidance" };
  const radar = Object.entries(perf.dimension_averages || {}).map(([k, v]) => ({ dim: RADAR_SHORT[k] || (DIM_LABELS[k] || k).slice(0, 12), full: DIM_LABELS[k] || k, score: v }));
  const trunc = (s, n = 20) => (s && s.length > n ? s.slice(0, n - 1) + "…" : s);
  const cat = [...(perf.by_category || [])].sort((a, b) => b.avg_score - a.avg_score);

  return (
    <div>
      <PageHeader title="Bassett Performance & Reward" subtitle="Scope: latest evaluation per test case per model · all Bassett versions · retests excluded · Pass includes 'Pass with Minor Issues'." />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <StatCard label="Overall Bassett Score" value={s.bassett_accuracy} sub="/ 10 avg" accent="#f47b20" icon={Target} />
        <StatCard label="Bassett Wins" value={perf.wins} sub="beat both benchmarks" accent="#16a34a" icon={Trophy} />
        <StatCard label="Bassett Losses" value={perf.losses} sub="benchmark outperformed" accent="#dc2626" icon={TrendingDown} />
        <StatCard label="Shared Failures" value={perf.shared_failures} sub="all models failed" accent="#64748b" icon={AlertOctagon} />
      </div>

      <div className="grid lg:grid-cols-2 gap-4 mb-4">
        <div className="bg-card border rounded-xl p-5">
          <h3 className="font-semibold font-display text-[var(--navy)] mb-3">Bassett Evaluation Dimensions</h3>
          <ResponsiveContainer width="100%" height={300}>
            <RadarChart data={radar}>
              <PolarGrid /><PolarAngleAxis dataKey="dim" tick={{ fontSize: 10 }} />
              <Tooltip formatter={(v) => [v, "Score"]} labelFormatter={(l, p) => p?.[0]?.payload?.full || l} />
              <Radar dataKey="score" stroke="#f47b20" fill="#f47b20" fillOpacity={0.4} />
            </RadarChart>
          </ResponsiveContainer>
        </div>
        <div className="bg-card border rounded-xl p-5">
          <h3 className="font-semibold font-display text-[var(--navy)] mb-3">Bassett Performance by Category</h3>
          <ResponsiveContainer width="100%" height={300}>
            <BarChart data={cat} layout="vertical" margin={{ left: 10 }}>
              <XAxis type="number" domain={[0, 10]} tick={{ fontSize: 11 }} />
              <YAxis type="category" dataKey="category" width={150} tick={{ fontSize: 10 }} tickFormatter={(v) => trunc(v, 22)} interval={0} />
              <Tooltip />
              <Bar dataKey="avg_score" radius={[0, 6, 6, 0]}>
                {cat.map((d, i) => <Cell key={i} fill={d.avg_score >= 7.5 ? "#16a34a" : d.avg_score >= 5 ? "#f59e0b" : "#dc2626"} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="bg-card border rounded-xl p-5">
        <h3 className="font-semibold font-display text-[var(--navy)] mb-3">Model Summary</h3>
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase text-muted-foreground"><tr><th className="py-2">Model</th><th>Avg Score</th><th>Passed</th><th>Failed</th></tr></thead>
          <tbody>{(perf.model_summary || []).map((m) => (
            <tr key={m.model} className="border-t"><td className="py-2 font-semibold" style={{ color: m.model === "Bassett" ? "#f47b20" : "#2f3f96" }}>{m.model}</td><td>{m.avg_score}</td><td className="text-green-700">{m.passed}</td><td className="text-red-600">{m.failed}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}
