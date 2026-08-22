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

function DecisionPanel({ version, recommendation, blockers = [], onSaved, openSignal }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const [riskAccepted, setRiskAccepted] = useState(false);
  const [followUp, setFollowUp] = useState("");
  useEffect(() => { if (openSignal) setOpen(true); }, [openSignal]);
  if (!user || !["admin", "qa_manager"].includes(user.role)) return null;
  const record = async (decision) => {
    const isOverride = decision !== recommendation && !(decision === "CONDITIONAL" && recommendation === "CONDITIONAL");
    if (isOverride) {
      if (notes.trim().length < 20) return toast.error("Overriding the system recommendation requires a structured rationale (min 20 characters).");
      if (!riskAccepted) return toast.error("You must explicitly accept the risk to override the system recommendation.");
      if (!window.confirm(`OVERRIDE CONFIRMATION — BLOCKER SNAPSHOT\n\nSystem recommends ${recommendation} with ${blockers.length} open blocker(s):\n${blockers.map((b) => `• [${b.type}] ${b.label}`).join("\n") || "(none)"}\n\nThis snapshot will be stored immutably with your decision.\nYou are recording ${decision} as ${user.name} (${user.role}).\n\nProceed?`)) return;
    }
    try {
      await api.post("/release-readiness/decision", { version, decision, notes, risk_accepted: riskAccepted, follow_up: followUp });
      toast.success(`Final decision recorded: ${decision}${isOverride ? " (override — blocker snapshot stored)" : ""}`);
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
            <Button size="sm" className="bg-amber-500 hover:bg-amber-600 flex-1" onClick={() => record("CONDITIONAL")} data-testid="decision-cond">COND.</Button>
            <Button size="sm" className="bg-red-600 hover:bg-red-700 flex-1" onClick={() => record("NO-GO")} data-testid="decision-no-go">NO-GO</Button>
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
  const [reevalSignal, setReevalSignal] = useState(0);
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
          {r.decision && (() => {
            const dec = r.decision, snap = dec.snapshot || {};
            const isOverride = dec.override;
            const panelCls = isOverride ? "border-amber-500 bg-amber-50" : dec.decision === "GO" ? "border-green-600 bg-green-50" : dec.decision === "NO-GO" ? "border-red-600 bg-red-50" : "border-amber-500 bg-amber-50";
            return (
              <div className={`rounded-xl border-2 p-4 mb-4 ${panelCls}`} data-testid="reviewer-decision-banner">
                {dec.state_changed && (
                  <div className="flex items-center justify-between gap-3 bg-red-100 border border-red-300 text-red-800 rounded-lg px-3 py-2 mb-3 text-sm flex-wrap" data-testid="decision-state-changed">
                    <span><b>Decision based on an earlier snapshot. Current release state has changed.</b>{dec.state_changed_detail ? ` (${dec.state_changed_detail})` : ""}</span>
                    <Button size="sm" className="bg-red-600 hover:bg-red-700 shrink-0" onClick={() => setReevalSignal((s) => s + 1)} data-testid="reevaluate-decision-btn">Re-evaluate Final Decision</Button>
                  </div>
                )}
                <div className="flex items-center gap-3 flex-wrap mb-2">
                  <div className="text-xs font-bold uppercase text-muted-foreground">Authorized Reviewer Final Decision</div>
                  {isOverride && dec.decision === "GO"
                    ? <span className="text-sm font-extrabold font-display text-amber-900 bg-amber-200 border-2 border-amber-500 rounded-full px-3 py-1" data-testid="override-flag">GO WITH RISK ACCEPTANCE</span>
                    : <span className={`text-sm font-extrabold font-display rounded-full px-3 py-1 border-2 ${dec.decision === "GO" ? "text-green-800 bg-green-100 border-green-500" : dec.decision === "NO-GO" ? "text-red-800 bg-red-100 border-red-500" : "text-amber-900 bg-amber-100 border-amber-500"}`}>{dec.decision === "CONDITIONAL" ? "CONDITIONAL GO" : dec.decision}</span>}
                </div>
                <dl className="grid sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-1.5 text-sm" data-testid="decision-structured-fields">
                  <div><dt className="text-[10px] font-bold uppercase text-muted-foreground">Final Decision</dt><dd className="font-semibold text-[var(--navy)]">{dec.decision}</dd></div>
                  <div><dt className="text-[10px] font-bold uppercase text-muted-foreground">Decision Type</dt><dd className={`font-semibold ${isOverride ? "text-amber-800" : "text-[var(--navy)]"}`}>{isOverride ? "Override" : "Aligned with system"}</dd></div>
                  <div><dt className="text-[10px] font-bold uppercase text-muted-foreground">System Recommendation at Decision</dt><dd className="font-semibold text-[var(--navy)]">{dec.system_recommendation_at_decision}</dd></div>
                  <div><dt className="text-[10px] font-bold uppercase text-muted-foreground">Risk Accepted</dt><dd className="font-semibold text-[var(--navy)]">{dec.risk_accepted ? "Yes" : "No"}</dd></div>
                  <div className="sm:col-span-2"><dt className="text-[10px] font-bold uppercase text-muted-foreground">Override Rationale</dt><dd>{dec.notes || "—"}</dd></div>
                  <div><dt className="text-[10px] font-bold uppercase text-muted-foreground">Decision Maker</dt><dd>{dec.decided_by}</dd></div>
                  <div><dt className="text-[10px] font-bold uppercase text-muted-foreground">Decision Date</dt><dd>{new Date(dec.decided_at).toLocaleString()}</dd></div>
                </dl>
                {dec.follow_up && <div className="text-xs text-muted-foreground mt-1.5">Follow-up: {dec.follow_up}</div>}
                {snap.blockers?.length > 0 && (
                  <details className="mt-2 text-sm" data-testid="decision-snapshot-blockers">
                    <summary className="cursor-pointer text-xs font-semibold text-[var(--navy)]">Blocker snapshot at decision time ({snap.blocker_count}) · pass rate {snap.pass_rate}% · {snap.evaluated} evaluated · avg {snap.avg_score}</summary>
                    <ul className="mt-1.5 space-y-1">
                      {snap.blockers.map((b, i) => <li key={i} className="text-xs"><span className="font-bold uppercase text-red-700">[{b.type}]</span> {b.label} <span className="text-muted-foreground">— {b.detail}</span></li>)}
                    </ul>
                  </details>
                )}
                {isOverride && snap.blockers?.length > 0 && <div className="text-xs text-amber-900 mt-1.5 font-semibold">Risk explicitly accepted against the {snap.blocker_count} blocker(s) captured in the decision-time snapshot above.</div>}
              </div>
            );
          })()}
          <div className="rounded-xl border-2 p-6 mb-6 flex items-center gap-5" style={{ background: style.bg, borderColor: style.border }} data-testid="readiness-banner">
            <style.icon size={44} style={{ color: style.border }} />
            <div className="flex-1">
              <div className="text-[10px] font-bold uppercase tracking-wide" style={{ color: style.color }}>System Recommendation — final decision belongs to an authorized reviewer</div>
              <div className="font-display font-extrabold text-3xl" style={{ color: style.color }} data-testid="readiness-recommendation">{style.label}</div>
              <div className="text-sm mt-1" style={{ color: style.color }}>{r.reason}</div>
              <div className="text-xs mt-1 opacity-70" style={{ color: style.color }}>{r.version} · {r.evaluated} evaluated Bassett tests (latest evaluation per test case for this version; Pass includes "Pass with Minor Issues")</div>
            </div>
            <DecisionPanel version={version} recommendation={r.recommendation} blockers={r.blockers} openSignal={reevalSignal} onSaved={() => qcRef.invalidateQueries({ queryKey: ["readiness", version] })} />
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
              {(r.stale_gold_tests || []).length > 0 && (
                <div className="mt-4 border-t pt-3" data-testid="readiness-stale-gold-panel">
                  <div className="text-xs font-bold uppercase text-amber-700 mb-1.5">⚠ Gold Standards requiring reverification ({r.stale_gold_tests.length})</div>
                  <div className="space-y-1">
                    {r.stale_gold_tests.map((t) => (
                      <Link key={t.testcase_id} to={`/testcases/${t.testcase_id}`} className="block text-sm text-[var(--navy)] hover:underline">
                        {t.name} <span className="text-xs text-muted-foreground">— stale evidence: {t.stale_evidence.join("; ")}</span>
                      </Link>
                    ))}
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-1.5">These tests were evaluated against a Gold Standard whose supporting evidence predates the latest ordinance amendment or was superseded.</p>
                </div>
              )}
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
