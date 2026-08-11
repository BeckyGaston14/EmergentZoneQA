import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { PageHeader, StatCard } from "../components/shared";
import { CheckCircle2, XCircle, TrendingUp, TrendingDown } from "lucide-react";

export default function Regression() {
  const { data: runs = [] } = useQuery({ queryKey: ["regression_runs"], queryFn: async () => (await api.get("/regression_runs")).data });
  const { data: suites = [] } = useQuery({ queryKey: ["regression_suites"], queryFn: async () => (await api.get("/regression_suites")).data });
  const latest = runs[runs.length - 1];

  return (
    <div>
      <PageHeader title="Regression Testing" subtitle="Reusable suites rerun on each Bassett release — historical runs preserved." />
      {latest && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
          <StatCard label="Passed" value={latest.passed} accent="#16a34a" icon={CheckCircle2} />
          <StatCard label="Failed" value={latest.failed} accent="#dc2626" icon={XCircle} />
          <StatCard label="Improved" value={latest.improved} accent="#2f3f96" icon={TrendingUp} />
          <StatCard label="New Regressions" value={latest.newly_failing} accent="#f47b20" icon={TrendingDown} />
        </div>
      )}
      {suites.map((s) => (
        <div key={s.id} className="bg-card border rounded-xl p-5 mb-4">
          <h3 className="font-semibold font-display text-[var(--navy)]">{s.name}</h3>
          <p className="text-sm text-muted-foreground">{s.description} · {(s.testcase_ids || []).length} tests</p>
        </div>
      ))}
      <div className="bg-card border rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-[var(--paper)] text-left"><tr>{["Bassett Version", "Run Date", "Total", "Passed", "Failed", "Improved", "Worsened", "New Regressions"].map((h) => <th key={h} className="px-4 py-3 text-xs uppercase text-muted-foreground">{h}</th>)}</tr></thead>
          <tbody>
            {[...runs].reverse().map((r) => (
              <tr key={r.id} className="border-t">
                <td className="px-4 py-3 font-semibold text-[var(--navy)]">{r.bassett_version}</td>
                <td className="px-4 py-3">{r.run_date}</td>
                <td className="px-4 py-3">{r.total}</td>
                <td className="px-4 py-3 text-green-700 font-semibold">{r.passed}</td>
                <td className="px-4 py-3 text-red-600 font-semibold">{r.failed}</td>
                <td className="px-4 py-3">{r.improved}</td>
                <td className="px-4 py-3">{r.worsened}</td>
                <td className="px-4 py-3 text-orange-600 font-semibold">{r.newly_failing}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
