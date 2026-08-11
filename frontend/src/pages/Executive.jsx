import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { PageHeader, StatCard } from "../components/shared";
import { Target, Percent, Trophy, AlertTriangle, TrendingUp } from "lucide-react";
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend, Cell, CartesianGrid } from "recharts";

const MODEL_COLORS = { Bassett: "#f47b20", ChatGPT: "#10a37f", Claude: "#a855f7" };

export default function Executive() {
  const { data: d } = useQuery({ queryKey: ["executive"], queryFn: async () => (await api.get("/analytics/executive")).data });
  if (!d) return <div className="text-muted-foreground">Loading executive summary…</div>;
  const { kpis: k, trend, failure_modes, categories } = d;

  const strongest = categories[0];
  const weakest = categories[categories.length - 1];
  const edge = Math.round((k.bassett_avg - k.benchmark_avg) * 10) / 10;

  const takeaways = [
    edge >= 0
      ? `Bassett outscores the benchmark models by ${edge} points on average (${k.bassett_avg} vs ${k.benchmark_avg} / 10).`
      : `Bassett trails the benchmark models by ${Math.abs(edge)} points on average (${k.bassett_avg} vs ${k.benchmark_avg} / 10).`,
    `Pass rate stands at ${k.pass_rate}% across ${k.total_evaluated} evaluated tests.`,
    `Head-to-head: Bassett won ${k.wins} test${k.wins === 1 ? "" : "s"} outright against ChatGPT & Claude and lost ${k.losses}.`,
    strongest && weakest && strongest !== weakest
      ? `Strongest category: ${strongest.category} (${strongest.avg_score}/10). Weakest: ${weakest.category} (${weakest.avg_score}/10).`
      : null,
    k.open_critical > 0
      ? `${k.open_critical} open critical finding${k.open_critical === 1 ? "" : "s"} require${k.open_critical === 1 ? "s" : ""} resolution before the next release.`
      : `No open critical findings — quality risk is currently low.`,
  ].filter(Boolean);

  return (
    <div>
      <PageHeader title="Executive Summary" subtitle="One-page leadership view — Bassett accuracy trends versus ChatGPT and Claude." />

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
        <StatCard label="Bassett Accuracy" value={k.bassett_avg} sub={`benchmarks avg ${k.benchmark_avg}`} accent="#f47b20" icon={Target} testid="exec-bassett-avg" />
        <StatCard label="Pass Rate" value={`${k.pass_rate}%`} sub={`${k.total_evaluated} evaluated`} accent={k.pass_rate >= 85 ? "#16a34a" : "#f59e0b"} icon={Percent} />
        <StatCard label="Benchmark Wins" value={k.wins} sub={`${k.losses} losses`} accent="#16a34a" icon={Trophy} />
        <StatCard label="Open Critical" value={k.open_critical} sub="findings crit 4-5" accent={k.open_critical ? "#dc2626" : "#16a34a"} icon={AlertTriangle} />
        <StatCard label="Competitive Edge" value={edge >= 0 ? `+${edge}` : edge} sub="pts vs benchmarks" accent={edge >= 0 ? "#16a34a" : "#dc2626"} icon={TrendingUp} />
      </div>

      <div className="bg-[var(--navy)] text-white rounded-xl p-5 mb-6" data-testid="exec-takeaways">
        <h3 className="font-semibold font-display mb-3 text-[var(--orange)]">Executive Takeaways</h3>
        <ul className="space-y-1.5">
          {takeaways.map((t, i) => (
            <li key={i} className="flex gap-2.5 text-sm text-white/90"><span className="text-[var(--orange)] font-bold shrink-0">›</span>{t}</li>
          ))}
        </ul>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <div className="bg-card border rounded-xl p-5" data-testid="exec-trend-chart">
          <h3 className="font-semibold font-display text-[var(--navy)] mb-3">Quarterly Accuracy Trend — Bassett vs Benchmarks</h3>
          <ResponsiveContainer width="100%" height={280}>
            <LineChart data={trend} margin={{ top: 8, right: 16 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
              <XAxis dataKey="quarter" tick={{ fontSize: 12 }} />
              <YAxis domain={[0, 10]} tick={{ fontSize: 12 }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              {Object.entries(MODEL_COLORS).map(([m, c]) => (
                <Line key={m} type="monotone" dataKey={m} stroke={c} strokeWidth={2.5} dot={{ r: 5, fill: c }} connectNulls />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>

        <div className="bg-card border rounded-xl p-5">
          <h3 className="font-semibold font-display text-[var(--navy)] mb-3">Top Failure Modes (all findings)</h3>
          {failure_modes.length === 0 ? <p className="text-sm text-muted-foreground">No failure modes recorded yet.</p> : (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={failure_modes} layout="vertical" margin={{ left: 20 }}>
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="mode" width={150} tick={{ fontSize: 10 }} />
                <Tooltip />
                <Bar dataKey="count" radius={[0, 6, 6, 0]} fill="#dc2626" />
              </BarChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>

      <div className="bg-card border rounded-xl p-5 mt-4">
        <h3 className="font-semibold font-display text-[var(--navy)] mb-3">Bassett Category Performance</h3>
        <ResponsiveContainer width="100%" height={Math.max(180, categories.length * 34)}>
          <BarChart data={categories} layout="vertical" margin={{ left: 20 }}>
            <XAxis type="number" domain={[0, 10]} tick={{ fontSize: 11 }} />
            <YAxis type="category" dataKey="category" width={200} tick={{ fontSize: 10 }} />
            <Tooltip />
            <Bar dataKey="avg_score" radius={[0, 6, 6, 0]}>
              {categories.map((c, i) => <Cell key={i} fill={c.avg_score >= 7.5 ? "#16a34a" : c.avg_score >= 5 ? "#f59e0b" : "#dc2626"} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
