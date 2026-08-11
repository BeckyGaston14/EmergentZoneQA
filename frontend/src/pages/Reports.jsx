import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { PageHeader } from "../components/shared";
import { Button } from "../components/ui/button";
import { FileDown, FileText } from "lucide-react";
import { toast } from "sonner";

const REPORTS = [
  { key: "qa_summary", title: "Bassett QA Summary", desc: "Overall pass/fail, accuracy and open findings." },
  { key: "release", title: "Release Readiness Report", desc: "Regression + critical findings for a Bassett version." },
  { key: "regression", title: "Regression Test Report", desc: "Historical regression runs across versions." },
  { key: "comparison", title: "Model Comparison Report", desc: "Bassett vs. ChatGPT vs. Claude by category." },
  { key: "critical", title: "Critical Findings Report", desc: "All criticality 4–5 findings and status." },
  { key: "municipality", title: "Municipality Testing Report", desc: "Coverage & results per jurisdiction." },
];

export default function Reports() {
  const { data: s } = useQuery({ queryKey: ["stats"], queryFn: async () => (await api.get("/dashboard/stats")).data });

  const exportData = async (kind) => {
    const [tcs, findings, evals] = await Promise.all([
      api.get("/list/testcases-enriched"), api.get("/findings"), api.get("/evaluations"),
    ]);
    const payload = { generated: new Date().toISOString(), report: kind, stats: s, testcases: tcs.data, findings: findings.data, evaluations: evals.data };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = `zoneqa-${kind}.json`; a.click();
    toast.success("Report exported (JSON)");
  };

  const exportCSV = async () => {
    const { data } = await api.get("/list/testcases-enriched");
    const cols = ["name", "project_name", "municipality_name", "category", "criticality", "status", "bassett_result"];
    const rows = [cols.join(","), ...data.map((r) => cols.map((c) => `"${(r[c] ?? "").toString().replace(/"/g, '""')}"`).join(","))];
    const blob = new Blob([rows.join("\n")], { type: "text/csv" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "zoneqa-testcases.csv"; a.click();
    toast.success("Test cases exported (CSV)");
  };

  return (
    <div>
      <PageHeader title="Reports & Exports" subtitle="Generated from persisted QA records — never static.">
        <Button variant="outline" onClick={exportCSV}><FileDown size={15} className="mr-1" /> Export Test Cases CSV</Button>
      </PageHeader>
      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
        {REPORTS.map((r) => (
          <div key={r.key} className="bg-card border rounded-xl p-5 card-hover">
            <div className="flex items-center gap-2 mb-2"><div className="rounded-lg p-2 bg-[var(--navy)]/10"><FileText size={18} className="text-[var(--navy)]" /></div><h3 className="font-semibold font-display text-[var(--navy)]">{r.title}</h3></div>
            <p className="text-sm text-muted-foreground mb-3">{r.desc}</p>
            <Button size="sm" variant="outline" onClick={() => exportData(r.key)} data-testid={`report-${r.key}`}><FileDown size={14} className="mr-1" /> Generate</Button>
          </div>
        ))}
      </div>
    </div>
  );
}
