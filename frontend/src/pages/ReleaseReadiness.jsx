import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useCollection } from "../lib/hooks";
import { PageHeader, StatCard, CritBadge, ResultBadge } from "../components/shared";
import { ListSelect } from "../components/forms";
import { Rocket, ShieldAlert, ShieldCheck, AlertTriangle, Percent, Gauge, Flag, TrendingDown, FlaskConical } from "lucide-react";

const REC_STYLE = {
  "GO": { bg: "#dcfce7", border: "#16a34a", color: "#166534", icon: ShieldCheck, label: "GO" },
  "CONDITIONAL": { bg: "#fef3c7", border: "#f59e0b", color: "#92400e", icon: AlertTriangle, label: "CONDITIONAL GO" },
  "NO-GO": { bg: "#fee2e2", border: "#dc2626", color: "#991b1b", icon: ShieldAlert, label: "NO-GO" },
};

export default function ReleaseReadiness() {
  const { data: versions = [] } = useCollection("versions");
  const [version, setVersion] = useState("");

  useEffect(() => {
    if (!version && versions.length) {
      const active = versions.find((v) => v.active);
      setVersion(active ? active.name : versions[versions.length - 1].name);
    }
  }, [versions, version]);

  const { data: r, isLoading } = useQuery({
    queryKey: ["readiness", version],
    queryFn: async () => (await api.get(`/release-readiness?version=${encodeURIComponent(version)}`)).data,
    enabled: !!version,
  });

  const style = r ? REC_STYLE[r.recommendation] : null;

  return (
    <div>
      <PageHeader title="Release Readiness" subtitle="Per-version go/no-go view for leadership — pass rates, regressions and critical blockers.">
        <div className="w-56">
          <ListSelect options={versions.map((v) => v.name)} value={version} onChange={setVersion} placeholder="Bassett version" testid="readiness-version-select" />
        </div>
      </PageHeader>

      {isLoading && <div className="text-muted-foreground">Computing readiness…</div>}
      {r && style && (
        <>
          <div className="rounded-xl border-2 p-6 mb-6 flex items-center gap-5" style={{ background: style.bg, borderColor: style.border }} data-testid="readiness-banner">
            <style.icon size={44} style={{ color: style.border }} />
            <div>
              <div className="font-display font-extrabold text-3xl" style={{ color: style.color }} data-testid="readiness-recommendation">{style.label}</div>
              <div className="text-sm mt-1" style={{ color: style.color }}>{r.reason}</div>
              <div className="text-xs mt-1 opacity-70" style={{ color: style.color }}>{r.version} · {r.evaluated} evaluated Bassett tests</div>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-6">
            <StatCard label="Pass Rate" value={`${r.pass_rate}%`} accent={r.pass_rate >= 85 ? "#16a34a" : r.pass_rate >= 70 ? "#f59e0b" : "#dc2626"} icon={Percent} testid="stat-pass-rate" />
            <StatCard label="Avg Score" value={r.avg_score} accent="#2f3f96" icon={Gauge} />
            <StatCard label="Failed Tests" value={r.failed} accent="#dc2626" icon={FlaskConical} />
            <StatCard label="Open Findings" value={r.open_findings} sub={`${r.open_crit5} critical-5 · ${r.open_crit4} crit-4`} accent="#f47b20" icon={Flag} />
            <StatCard label="New Regressions" value={r.newly_failing} accent={r.newly_failing ? "#dc2626" : "#16a34a"} icon={TrendingDown} />
          </div>

          <div className="grid lg:grid-cols-2 gap-4">
            <div className="bg-card border rounded-xl p-5" data-testid="blockers-panel">
              <h3 className="font-semibold font-display text-[var(--navy)] mb-3 flex items-center gap-2"><ShieldAlert size={16} className="text-red-600" /> Release Blockers ({r.blockers.length})</h3>
              {r.blockers.length === 0 && <p className="text-sm text-green-700 font-medium">No blockers — clear for release.</p>}
              <div className="space-y-2">
                {r.blockers.map((b, i) => (
                  <div key={i} className="border rounded-lg p-3 bg-red-50/50">
                    <div className="text-[10px] font-bold uppercase text-red-600">{b.type}</div>
                    {b.link_type === "finding" ? (
                      <Link to={`/findings?id=${b.link_id}`} className="text-sm font-semibold text-[var(--navy)] hover:underline">{b.label}</Link>
                    ) : b.link_type === "testcase" ? (
                      <Link to={`/testcases/${b.link_id}`} className="text-sm font-semibold text-[var(--navy)] hover:underline">{b.label}</Link>
                    ) : (
                      <span className="text-sm font-semibold text-[var(--navy)]">{b.label}</span>
                    )}
                    <div className="text-xs text-muted-foreground mt-0.5">{b.detail}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-4">
              <div className="bg-card border rounded-xl p-5">
                <h3 className="font-semibold font-display text-[var(--navy)] mb-3">Failed Tests · {r.version}</h3>
                {r.failed_tests.length === 0 && <p className="text-sm text-muted-foreground">No failed evaluations for this version.</p>}
                <div className="space-y-1.5">
                  {r.failed_tests.map((t) => (
                    <Link key={t.testcase_id} to={`/testcases/${t.testcase_id}`} className="flex items-center justify-between py-1.5 px-2 rounded-lg hover:bg-[var(--paper)] text-sm">
                      <span className="flex items-center gap-2"><CritBadge value={t.criticality} /><span className="font-medium text-[var(--navy)]">{t.name}</span></span>
                      <ResultBadge value={t.result} />
                    </Link>
                  ))}
                </div>
              </div>

              {r.regression && (
                <div className="bg-card border rounded-xl p-5">
                  <h3 className="font-semibold font-display text-[var(--navy)] mb-2">Regression Run · {r.regression.suite_name}</h3>
                  <div className="flex gap-5 text-sm">
                    <span className="text-green-700 font-semibold">{r.regression.passed} passed</span>
                    <span className="text-red-600 font-semibold">{r.regression.failed} failed</span>
                    <span>{r.regression.improved} improved</span>
                    <span className="text-orange-600 font-semibold">{r.regression.newly_failing} newly failing</span>
                  </div>
                </div>
              )}

              <div className="bg-card border rounded-xl p-5">
                <h3 className="font-semibold font-display text-[var(--navy)] mb-3">Top Open Findings</h3>
                {r.open_finding_list.length === 0 && <p className="text-sm text-muted-foreground">No open findings.</p>}
                <div className="space-y-1.5">
                  {r.open_finding_list.map((f) => (
                    <Link key={f.id} to={`/findings?id=${f.id}`} className="flex items-center justify-between py-1.5 px-2 rounded-lg hover:bg-[var(--paper)] text-sm">
                      <span className="flex items-center gap-2"><CritBadge value={f.criticality} /><span className="font-medium text-[var(--navy)]">{f.title}</span></span>
                      <span className="text-xs text-muted-foreground">{f.developer_status}</span>
                    </Link>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
