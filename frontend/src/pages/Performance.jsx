import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useCollection, useConfig } from "../lib/hooks";
import { PageHeader, StatCard, WrapTick, SrTable } from "../components/shared";
import { fmtScore } from "../lib/format";
import { Trophy, TrendingDown, AlertOctagon, Target, FilterX } from "lucide-react";
import { RadarChart, PolarGrid, PolarAngleAxis, Radar, ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, Cell } from "recharts";

const DIM_LABELS = { accuracy: "Accuracy", current_code: "Current Code", interpretation: "Interpretation", calculation: "Calculation", context: "Context", missing_info: "Missing Info", followup: "Follow-Up", citation_accuracy: "Citation", source_quality: "Source Quality", guidance: "Guidance", completeness: "Completeness", usefulness: "Usefulness" };
const ALL = "";

export default function Performance() {
  const { data: config } = useConfig();
  const { data: versions = [] } = useCollection("versions");
  const { data: projects = [] } = useCollection("projects");
  const { data: munis = [] } = useCollection("municipalities");
  const [flt, setFlt] = useState({ version: ALL, environment: ALL, project_id: ALL, municipality_id: ALL, category: ALL, criticality: ALL, include_variants: "true", date_from: ALL, date_to: ALL });

  const qs = Object.entries(flt).filter(([, v]) => v !== ALL && v !== "").map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  const { data: perf } = useQuery({ queryKey: ["perf", qs], queryFn: async () => (await api.get(`/analytics/performance${qs ? `?${qs}` : ""}`)).data });
  if (!perf) return <div className="text-muted-foreground">Loading…</div>;

  const bassett = (perf.model_summary || []).find((m) => m.model === "Bassett");
  const RADAR_SHORT = { accuracy: "Accuracy", citation_accuracy: "Citation", interpretation: "Interpret.", calculation: "Calc.", context: "Context", completeness: "Complete.", usefulness: "Useful.", current_code: "Current Code", missing_info: "Missing Info", followup: "Follow-Up", source_quality: "Source Qual.", guidance: "Guidance" };
  const radar = Object.entries(perf.dimension_averages || {}).map(([k, v]) => ({ dim: RADAR_SHORT[k] || (DIM_LABELS[k] || k).slice(0, 12), full: DIM_LABELS[k] || k, score: v }));
  const cat = [...(perf.by_category || [])].sort((a, b) => b.avg_score - a.avg_score);
  const hasFilters = qs.length > 0;

  const sel = (key, opts, label, testid) => (
    <select key={key} value={flt[key]} onChange={(e) => setFlt({ ...flt, [key]: e.target.value })} data-testid={testid}
      className="h-8 text-xs border rounded-lg px-2 bg-card text-[var(--navy)] max-w-[170px]">
      <option value={ALL}>{label}</option>
      {opts.map((o) => <option key={o.value ?? o} value={o.value ?? o}>{o.label ?? o}</option>)}
    </select>
  );

  return (
    <div>
      <PageHeader title="Bassett Performance & Reward" subtitle={`Scope: ${perf.scope}`} />
      <div className="flex items-center gap-2 mb-4 flex-wrap" data-testid="perf-filter-bar">
        {sel("version", versions.map((v) => v.name), "All Bassett versions", "perf-filter-version")}
        {sel("environment", ["Production", "Staging", "Development"], "All environments", "perf-filter-environment")}
        {sel("project_id", projects.map((p) => ({ value: p.id, label: p.name })), "All projects", "perf-filter-project")}
        {sel("municipality_id", munis.map((m) => ({ value: m.id, label: `${m.name}, ${m.state}` })), "All municipalities", "perf-filter-municipality")}
        {sel("category", config?.categories || [], "All categories", "perf-filter-category")}
        {sel("criticality", ["1", "2", "3", "4", "5"].map((c) => ({ value: c, label: `Criticality ${c}` })), "All criticality", "perf-filter-criticality")}
        {sel("include_variants", [{ value: "true", label: "Variants included" }, { value: "false", label: "Variants excluded" }], "Variants included (default)", "perf-filter-variants")}
        <input type="date" value={flt.date_from} onChange={(e) => setFlt({ ...flt, date_from: e.target.value })} className="h-8 text-xs border rounded-lg px-2 bg-card" data-testid="perf-filter-from" title="Evaluated from date" />
        <input type="date" value={flt.date_to} onChange={(e) => setFlt({ ...flt, date_to: e.target.value })} className="h-8 text-xs border rounded-lg px-2 bg-card" data-testid="perf-filter-to" title="Evaluated to date" />
        {hasFilters && (
          <button className="h-8 text-xs px-2 rounded-lg border text-[var(--orange)] border-[var(--orange)]/40 hover:bg-orange-50 flex items-center gap-1" data-testid="perf-clear-filters"
            onClick={() => setFlt({ version: ALL, environment: ALL, project_id: ALL, municipality_id: ALL, category: ALL, criticality: ALL, include_variants: "true", date_from: ALL, date_to: ALL })}>
            <FilterX size={12} /> Clear
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <StatCard label="Overall Bassett Score" value={bassett ? fmtScore(bassett.avg_score) : "—"} sub={`/ 10 avg · same record set as Model Summary`} accent="#f47b20" icon={Target} testid="perf-overall-score" title="Mean of the latest non-retest Bassett evaluation per test case within the active scope — identical to the Model Summary row below." />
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
          <SrTable caption="Bassett evaluation dimension averages" columns={["Dimension", "Average score"]} rows={radar.map((r) => [r.full, fmtScore(r.score)])} />
        </div>
        <div className="bg-card border rounded-xl p-5">
          <h3 className="font-semibold font-display text-[var(--navy)] mb-3">Bassett Performance by Category</h3>
          <ResponsiveContainer width="100%" height={Math.max(220, cat.length * 44)}>
            <BarChart data={cat} layout="vertical" margin={{ left: 10 }}>
              <XAxis type="number" domain={[0, 10]} tick={{ fontSize: 11 }} />
              <YAxis type="category" dataKey="category" width={170} tick={<WrapTick width={165} />} interval={0} />
              <Tooltip formatter={(v) => [fmtScore(v), "Avg score"]} />
              <Bar dataKey="avg_score" radius={[0, 6, 6, 0]}>
                {cat.map((d, i) => <Cell key={i} fill={d.avg_score >= 7.5 ? "#16a34a" : d.avg_score >= 5 ? "#f59e0b" : "#dc2626"} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
          <SrTable caption="Bassett performance by category" columns={["Category", "Average score", "Tests"]} rows={cat.map((c) => [c.category, fmtScore(c.avg_score), c.count])} />
        </div>
      </div>

      <div className="bg-card border rounded-xl p-5">
        <h3 className="font-semibold font-display text-[var(--navy)] mb-3">Model Summary</h3>
        <table className="w-full text-sm">
          <thead className="text-left text-xs uppercase text-muted-foreground"><tr><th className="py-2">Model</th><th>Avg Score</th><th>Passed</th><th>Failed</th></tr></thead>
          <tbody>{(perf.model_summary || []).map((m) => (
            <tr key={m.model} className="border-t" data-testid={`model-summary-${m.model.toLowerCase()}`}><td className="py-2 font-semibold" style={{ color: m.model === "Bassett" ? "#f47b20" : "#2f3f96" }}>{m.model}</td><td>{fmtScore(m.avg_score)}</td><td className="text-green-700">{m.passed}</td><td className="text-red-600">{m.failed}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}
