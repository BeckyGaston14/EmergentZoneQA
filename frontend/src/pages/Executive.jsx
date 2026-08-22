import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { PageHeader, StatCard, WrapTick, SrTable } from "../components/shared";
import { fmtPts, fmtScore, plural } from "../lib/format";
import { Button } from "../components/ui/button";
import { Target, Percent, Trophy, AlertTriangle, TrendingUp, FileDown, Loader2 } from "lucide-react";
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend, Cell, CartesianGrid } from "recharts";
import jsPDF from "jspdf";
import html2canvas from "html2canvas";
import { toast } from "sonner";

const MODEL_COLORS = { Bassett: "#f47b20", ChatGPT: "#10a37f", Claude: "#a855f7" };

export default function Executive() {
  const { data: d } = useQuery({ queryKey: ["executive"], queryFn: async () => (await api.get("/analytics/executive")).data });
  const reportRef = useRef(null);
  const [exporting, setExporting] = useState(false);

  const downloadPdf = async () => {
    setExporting(true);
    try {
      const canvas = await html2canvas(reportRef.current, { scale: 1.5, backgroundColor: "#faf9f7", useCORS: true });
      const img = canvas.toDataURL("image/jpeg", 0.85);
      const pdf = new jsPDF("p", "mm", "a4");
      const pw = 210, ph = 297;
      const h = (canvas.height * pw) / canvas.width;
      let pos = 0;
      pdf.addImage(img, "JPEG", 0, pos, pw, h);
      let remaining = h - ph;
      while (remaining > 0) { pos -= ph; pdf.addPage(); pdf.addImage(img, "JPEG", 0, pos, pw, h); remaining -= ph; }
      pdf.save(`Bassett-Executive-Summary-${new Date().toISOString().slice(0, 10)}.pdf`);
      toast.success("PDF downloaded — ready to share");
    } catch (e) {
      toast.error("PDF export failed — try again");
    } finally { setExporting(false); }
  };

  if (!d) return <div className="text-muted-foreground">Loading executive summary…</div>;
  const { kpis: k, trend, failure_modes, categories } = d;

  const strongest = categories[0];
  const weakest = categories[categories.length - 1];
  const edge = Math.round((k.bassett_avg - k.benchmark_avg) * 10) / 10;

  const takeaways = [
    edge >= 0
      ? `Bassett outscores the benchmark models by ${fmtPts(edge)} on average (${fmtScore(k.bassett_avg)} vs ${fmtScore(k.benchmark_avg)} / 10).`
      : `Bassett trails the benchmark models by ${fmtPts(edge)} on average (${fmtScore(k.bassett_avg)} vs ${fmtScore(k.benchmark_avg)} / 10).`,
    `Pass rate stands at ${k.pass_rate}% across ${plural(k.total_evaluated, "evaluated test")}.`,
    `Head-to-head: Bassett won ${plural(k.wins, "test")} outright against ChatGPT & Claude and lost ${k.losses}.`,
    strongest && weakest && strongest !== weakest
      ? `Strongest category: ${strongest.category} (${fmtScore(strongest.avg_score)}/10). Weakest: ${weakest.category} (${fmtScore(weakest.avg_score)}/10).`
      : null,
    k.open_critical > 0
      ? `${plural(k.open_critical, "open critical finding")} require${k.open_critical === 1 ? "s" : ""} resolution before the next release.`
      : `No open critical findings — quality risk is currently low.`,
    (d.stale_gold_tests || []).length > 0
      ? `Reverification required: ${plural(d.stale_gold_tests.length, "evaluated test relies", "evaluated tests rely")} on a Gold Standard whose supporting evidence is stale (${d.stale_gold_tests.map((t) => t.name).slice(0, 3).join("; ")}).`
      : null,
  ].filter(Boolean);

  return (
    <div ref={reportRef}>
      <PageHeader title="Executive Summary" subtitle={`${d.scope || ""} · Generated ${new Date().toLocaleDateString()}.`}>
        <Button data-html2canvas-ignore="true" data-testid="download-pdf-btn" onClick={downloadPdf} disabled={exporting} className="bg-[var(--navy)] hover:bg-[#232f73]">
          {exporting ? <Loader2 size={15} className="mr-1 animate-spin" /> : <FileDown size={15} className="mr-1" />}
          {exporting ? "Exporting…" : "Download PDF"}
        </Button>
      </PageHeader>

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
            <ResponsiveContainer width="100%" height={Math.max(280, failure_modes.length * 44)}>
              <BarChart data={failure_modes} layout="vertical" margin={{ left: 20 }}>
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="mode" width={170} tick={<WrapTick width={165} />} interval={0} />
                <Tooltip />
                <Bar dataKey="count" radius={[0, 6, 6, 0]} fill="#dc2626" />
              </BarChart>
            </ResponsiveContainer>
          )}
          {failure_modes.length > 0 && <SrTable caption="Top failure modes across findings" columns={["Failure mode", "Count"]} rows={failure_modes.map((f) => [f.mode, f.count])} />}
        </div>
      </div>

      <div className="bg-card border rounded-xl p-5 mt-4">
        <h3 className="font-semibold font-display text-[var(--navy)] mb-3">Bassett Category Performance</h3>
        <ResponsiveContainer width="100%" height={Math.max(200, categories.length * 44)}>
          <BarChart data={categories} layout="vertical" margin={{ left: 20 }}>
            <XAxis type="number" domain={[0, 10]} tick={{ fontSize: 11 }} />
            <YAxis type="category" dataKey="category" width={200} tick={<WrapTick width={195} />} interval={0} />
            <Tooltip formatter={(v) => [fmtScore(v), "Avg score"]} />
            <Bar dataKey="avg_score" radius={[0, 6, 6, 0]}>
              {categories.map((c, i) => <Cell key={i} fill={c.avg_score >= 7.5 ? "#16a34a" : c.avg_score >= 5 ? "#f59e0b" : "#dc2626"} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
        <SrTable caption="Bassett category performance" columns={["Category", "Average score"]} rows={categories.map((c) => [c.category, fmtScore(c.avg_score)])} />
      </div>
    </div>
  );
}
