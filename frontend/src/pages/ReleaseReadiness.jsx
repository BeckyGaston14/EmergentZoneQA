import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useCollection } from "../lib/hooks";
import { PageHeader, StatCard, CritBadge, ResultBadge } from "../components/shared";
import { ListSelect } from "../components/forms";
import { Button } from "../components/ui/button";
import { Textarea } from "../components/ui/textarea";
import { toast } from "sonner";
import { Rocket, ShieldAlert, ShieldCheck, AlertTriangle, Percent, Gauge, Flag, TrendingDown, FlaskConical } from "lucide-react";

function DecisionPanel({ version, recommendation, blockers = [], onSaved }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const [riskAccepted, setRiskAccepted] = useState(false);
  const [followUp, setFollowUp] = useState("");
  if (!user || !["admin", "qa_manager"].includes(user.role)) return null;
  const record = async (decision) => {
    const isOverride = decision !== recommendation && !(decision === "CONDITIONAL" && recommendation === "CONDITIONAL");
    if (isOverride) {
      if (notes.trim().length < 20) return toast.error("Overriding the system recommendation requires a structured rationale (min 20 characters).");
      if (!riskAccepted) return toast.error("You must explicitly accept the risk to override the system recommendation.");
      if (!window.confirm(`OVERRIDE CONFIRMATION\n\nSystem recommends ${recommendation} with ${blockers.length} open blocker(s).\nYou are recording ${decision} as ${user.name} (${user.role}).\n\nProceed?`)) return;
    }
    try {
      await api.post("/release-readiness/decision", { version, decision, notes, override: isOverride, risk_accepted: riskAccepted, follow_up: followUp, blockers_at_decision: blockers.map((b) => b.label) });
      toast.success(`Final decision recorded: ${decision}${isOverride ? " (override)" : ""}`);
      setOpen(false); setNotes(""); setRiskAccepted(false); setFollowUp(""); onSaved();
    } catch (e) { toast.error(e.response?.data?.detail || "Failed to record decision"); }
  };
  return (
    <div className="shrink-0">
      {!open ? (
        <Button size="sm" variant="outline" className="bg-white/70" onClick={() => setOpen(true)} data-testid="record-decision-btn">Record Final Decision</Button>
      ) : (
        <div className="bg-white border rounded-xl p-3 w-80 space-y-2 shadow-lg">
          <Textarea rows={2} placeholder="Structured rationale — why this decision is safe given the blockers…" value={notes} onChange={(e) => setNotes(e.target.value)} data-testid="decision-notes" />
          <Textarea rows={1} placeholder="Follow-up actions / conditions (optional)" value={followUp} onChange={(e) => setFollowUp(e.target.value)} data-testid="decision-followup" />
          <label className="flex items-start gap-2 text-xs cursor-pointer" data-testid="decision-risk-accept">
            <input type="checkbox" checked={riskAccepted} onChange={(e) => setRiskAccepted(e.target.checked)} className="mt-0.5" />
            I accept responsibility for releasing against the listed blockers (required for overrides)
          </label>
          <div className="flex gap-1.5">
            <Button size="sm" className="bg-green-600 hover:bg-green-700 flex-1" onClick={() => record("GO")} data-testid="decision-go">GO</Button>
            <Button size="sm" className="bg-amber-500 hover:bg-amber-600 flex-1" onClick={() => record("CONDITIONAL")}>COND.</Button>
            <Button size="sm" className="bg-red-600 hover:bg-red-700 flex-1" onClick={() => record("NO-GO")}>NO-GO</Button>
          </div>
          <button className="text-xs text-muted-foreground hover:underline" onClick={() => setOpen(false)}>Cancel</button>
        </div>
      )}
    </div>
  );
}

const REC_STYLE = {
  "GO": { bg: "#dcfce7", border: "#16a34a", color: "#166534", icon: ShieldCheck, label: "GO" },
  "CONDITIONAL": { bg: "#fef3c7", border: "#f59e0b", color: "#92400e", icon: AlertTriangle, label: "CONDITIONAL GO" },
  "NO-GO": { bg: "#fee2e2", border: "#dc2626", color: "#991b1b", icon: ShieldAlert, label: "NO-GO" },
};

export default function ReleaseReadiness() {
  const { data: versions = [] } = useCollection("versions");
  const [version, setVersion] = useState("");
  const qcRef = useQueryClient();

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
          {r.decision && (
            <div className={`rounded-xl border-2 p-4 mb-4 ${r.decision.decision === "GO" && r.decision.decision === r.recommendation ? "border-green-600 bg-green-50" : r.decision.decision === "NO-GO" ? "border-red-600 bg-red-50" : "border-amber-500 bg-amber-50"}`} data-testid="reviewer-decision-banner">
              <div className="text-xs font-bold uppercase text-muted-foreground">Authorized Reviewer Final Decision</div>
              <div className="font-display font-extrabold text-xl text-[var(--navy)]">
                {r.decision.decision === "CONDITIONAL" ? "CONDITIONAL GO" : r.decision.decision}
                {r.decision.decision !== r.recommendation && <span className="ml-2 text-sm font-bold text-red-700 bg-red-100 border border-red-300 rounded-full px-2 py-0.5 align-middle" data-testid="override-flag">OVERRIDE — system said {r.recommendation}</span>}
              </div>
              <div className="text-xs text-muted-foreground">{r.decision.decided_by} · {new Date(r.decision.decided_at).toLocaleString()}{r.decision.notes ? ` — ${r.decision.notes}` : ""}</div>
              {r.decision.follow_up && <div className="text-xs text-muted-foreground mt-0.5">Follow-up: {r.decision.follow_up}</div>}
              {r.decision.override && <div className="text-xs text-red-700 mt-0.5">Risk explicitly accepted against {(r.decision.blockers_at_decision || []).length} blocker(s) at decision time.</div>}
            </div>
          )}
          <div className="rounded-xl border-2 p-6 mb-6 flex items-center gap-5" style={{ background: style.bg, borderColor: style.border }} data-testid="readiness-banner">
            <style.icon size={44} style={{ color: style.border }} />
            <div className="flex-1">
              <div className="text-[10px] font-bold uppercase tracking-wide" style={{ color: style.color }}>System Recommendation — final decision belongs to an authorized reviewer</div>
              <div className="font-display font-extrabold text-3xl" style={{ color: style.color }} data-testid="readiness-recommendation">{style.label}</div>
              <div className="text-sm mt-1" style={{ color: style.color }}>{r.reason}</div>
              <div className="text-xs mt-1 opacity-70" style={{ color: style.color }}>{r.version} · {r.evaluated} evaluated Bassett tests (latest evaluation per test case for this version; Pass includes "Pass with Minor Issues")</div>
            </div>
            <DecisionPanel version={version} recommendation={r.recommendation} blockers={r.blockers} onSaved={() => qcRef.invalidateQueries({ queryKey: ["readiness", version] })} />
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
