import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { PageHeader, StatCard } from "../components/shared";
import { ShieldCheck, ShieldAlert, AlertTriangle, Info } from "lucide-react";

const SEV = {
  high: { label: "HIGH", cls: "bg-red-100 text-red-800 border-red-300" },
  medium: { label: "MEDIUM", cls: "bg-amber-100 text-amber-800 border-amber-300" },
  low: { label: "LOW", cls: "bg-sky-100 text-sky-800 border-sky-300" },
};

export default function DataIntegrity() {
  const { user } = useAuth();
  const allowed = user && ["admin", "qa_manager"].includes(user.role);
  const { data: d, error } = useQuery({
    queryKey: ["integrity"],
    queryFn: async () => (await api.get("/admin/integrity")).data,
    enabled: allowed,
  });

  if (!allowed) return <div className="bg-card border rounded-xl p-8 text-center text-muted-foreground" data-testid="integrity-forbidden">Data Integrity is restricted to Administrators and QA Managers.</div>;
  if (error) return <div className="text-red-600 text-sm">Failed to run integrity checks.</div>;
  if (!d) return <div className="text-muted-foreground">Running integrity validation…</div>;

  return (
    <div>
      <PageHeader title="Data Integrity" subtitle="Automated validation of relational consistency, historical snapshots and metric reconciliation. Issues are flagged for human review — nothing is auto-repaired." />
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
        <StatCard label="High Severity" value={d.counts.high} accent="#dc2626" icon={ShieldAlert} testid="integrity-high" />
        <StatCard label="Medium Severity" value={d.counts.medium} accent="#f59e0b" icon={AlertTriangle} testid="integrity-medium" />
        <StatCard label="Low / Informational" value={d.counts.low} accent="#0ea5e9" icon={Info} testid="integrity-low" />
        <StatCard label="Checks Status" value={d.issues.length === 0 ? "CLEAN" : `${d.issues.length} issues`} accent={d.issues.length === 0 ? "#16a34a" : "#f47b20"} icon={ShieldCheck} />
      </div>

      {d.issues.length === 0 ? (
        <div className="bg-green-50 border border-green-300 rounded-xl p-8 text-center text-green-800 font-semibold" data-testid="integrity-clean">All integrity checks passed — no inconsistencies detected.</div>
      ) : (
        <div className="bg-card border rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-[var(--paper)] text-left"><tr>
              {["Severity", "Entity", "Record", "Problem", "Recommended Repair"].map((h) => <th key={h} className="px-4 py-3 text-xs uppercase text-muted-foreground">{h}</th>)}
            </tr></thead>
            <tbody>
              {d.issues.map((i, idx) => (
                <tr key={idx} className="border-t align-top" data-testid="integrity-issue-row">
                  <td className="px-4 py-3"><span className={`text-[10px] font-bold border rounded-full px-2 py-0.5 ${SEV[i.severity]?.cls || ""}`}>{SEV[i.severity]?.label || i.severity}</span></td>
                  <td className="px-4 py-3 text-xs text-muted-foreground capitalize">{i.entity_type}<div className="text-[10px] font-mono opacity-60">{String(i.entity_id).slice(0, 8)}</div></td>
                  <td className="px-4 py-3 font-semibold text-[var(--navy)]">
                    {i.link ? <Link to={i.link} className="hover:underline">{i.name}</Link> : i.name}
                  </td>
                  <td className="px-4 py-3">{i.problem}</td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">{i.repair}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted-foreground mt-3">Last checked: {new Date(d.checked_at).toLocaleString()}</p>
    </div>
  );
}
