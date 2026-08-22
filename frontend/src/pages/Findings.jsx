import { useState, useEffect } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useConfig } from "../lib/hooks";
import { useAuth } from "../lib/auth";
import { PageHeader, CritBadge } from "../components/shared";
import { Attachments } from "../components/Attachments";
import { CommentsThread } from "../components/CommentsThread";
import { AssigneePicker } from "../components/AssigneePicker";
import { Button } from "../components/ui/button";
import { Textarea } from "../components/ui/textarea";
import { FormModal, Field, ListSelect } from "../components/forms";
import { Input } from "../components/ui/input";
import { Columns3, RefreshCw } from "lucide-react";
import { toast } from "sonner";

const STATUS_COLORS = { New: "#64748b", Confirmed: "#0ea5e9", "In Development": "#2f3f96", "Ready for Retest": "#f59e0b", Fixed: "#16a34a", Closed: "#334155", "Won't Fix": "#94a3b8" };
const ALL = "__all";

export default function Findings() {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const { user } = useAuth();
  const { data: config } = useConfig();
  const { data: findings = [] } = useQuery({ queryKey: ["findings"], queryFn: async () => (await api.get("/findings")).data });
  const [sel, setSel] = useState(null);
  const [statusForm, setStatusForm] = useState(null);
  const [retestForm, setRetestForm] = useState(null);
  const [flt, setFlt] = useState({ status: ALL, criticality: ALL, type: ALL, retest: ALL, version: ALL });

  useEffect(() => { const id = sp.get("id"); if (id && findings.length) setSel(findings.find((f) => f.id === id)); }, [sp, findings]);

  const startRetest = async () => {
    const { data: rt } = await api.post(`/findings/${retestForm.id}/start-retest`, retestForm);
    toast.success("Retest started — complete it from the test case's Retests tab");
    setRetestForm(null); qc.invalidateQueries();
    nav(`/testcases/${rt.testcase_id}`);
  };

  const shown = findings.filter((f) =>
    (flt.status === ALL || f.developer_status === flt.status) &&
    (flt.criticality === ALL || String(f.criticality) === flt.criticality) &&
    (flt.type === ALL || f.finding_type === flt.type) &&
    (flt.retest === ALL || (f.retest_status || "Pending") === flt.retest) &&
    (flt.version === ALL || f.version_found === flt.version));

  const saveStatus = async () => {
    await api.post(`/findings/${statusForm.id}/status`, statusForm);
    toast.success("Status updated"); setStatusForm(null); qc.invalidateQueries();
    const fresh = (await api.get("/findings")).data; setSel(fresh.find((f) => f.id === statusForm.id));
  };

  return (
    <div>
      <PageHeader title="Findings" subtitle="Issues & opportunities discovered during testing — linked to their test case and comparison." />
      <div className="flex items-center gap-2 mb-3 flex-wrap" data-testid="findings-filter-bar">
        {[["status", config?.finding_statuses, "All statuses"], ["criticality", ["1", "2", "3", "4", "5"], "All criticality"], ["type", config?.finding_types, "All types"], ["retest", ["Pending", "In Progress", "Fixed", "Partially Fixed", "Not Fixed"], "All retest states"]].map(([key, opts, label]) => (
          <select key={key} value={flt[key]} onChange={(e) => setFlt({ ...flt, [key]: e.target.value })} data-testid={`filter-${key}`}
            className="h-8 text-xs border rounded-lg px-2 bg-card text-[var(--navy)]">
            <option value={ALL}>{label}</option>
            {(opts || []).map((o) => <option key={o} value={o}>{key === "criticality" ? `Criticality ${o}` : o}</option>)}
          </select>
        ))}
        <span className="text-xs text-muted-foreground ml-auto">{shown.length} of {findings.length} findings</span>
      </div>
      <div className="grid lg:grid-cols-2 gap-4">
        <div className="space-y-2">
          {shown.length === 0 && <div className="bg-card border rounded-xl p-6 text-center text-sm text-muted-foreground">No findings match the current filters.</div>}
          {shown.map((f) => (
            <div key={f.id} onClick={() => setSel(f)} data-testid="finding-row"
              className={`bg-card border rounded-xl p-4 cursor-pointer card-hover ${sel?.id === f.id ? "border-[var(--orange)] border-2" : ""}`}>
              <div className="flex items-center gap-2 mb-1"><CritBadge value={f.criticality} />
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full text-white" style={{ background: STATUS_COLORS[f.developer_status] || "#64748b" }}>{f.developer_status}</span>
                <span className="text-xs text-muted-foreground">{f.finding_type}</span>
              </div>
              <div className="font-semibold text-[var(--navy)]">{f.title}</div>
              <div className="text-xs text-muted-foreground mt-1">Root cause: {f.root_cause || "—"} · Found {f.version_found}{f.assignee_name ? <span> · <span className="font-semibold text-[var(--orange)]">@{f.assignee_name}</span></span> : ""}</div>
            </div>
          ))}
        </div>

        <div>
          {!sel ? <div className="bg-card border rounded-xl p-8 text-center text-muted-foreground">Select a finding to view details.</div> : (
            <div className="bg-card border rounded-xl p-5 sticky top-20">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2"><CritBadge value={sel.criticality} /><span className="text-xs text-muted-foreground">{sel.finding_type}</span></div>
                <Button size="sm" variant="outline" onClick={() => nav(`/comparison?tc=${sel.testcase_id}`)} data-testid="view-comparison-btn"><Columns3 size={14} className="mr-1" /> View in AI Comparison</Button>
              </div>
              <h2 className="text-lg font-bold font-display text-[var(--navy)]">{sel.title}</h2>
              <div className="mt-2">
                <AssigneePicker entityType="findings" entityId={sel.id} assigneeId={sel.assignee_id} assigneeName={sel.assignee_name} canWrite={user && user.role !== "viewer"} onChanged={(updated) => setSel(updated)} />
              </div>
              <div className="mt-3 space-y-2 text-sm">
                <div><span className="text-xs font-semibold uppercase text-muted-foreground">Description</span><p className="prose-response">{sel.description}</p></div>
                {sel.actual_behavior && <div><span className="text-xs font-semibold uppercase text-muted-foreground">Actual Bassett Behavior</span><p className="prose-response">{sel.actual_behavior}</p></div>}
                <div className="flex flex-wrap gap-1 mt-2">{(sel.failure_modes || []).map((m) => <span key={m} className="text-xs bg-red-50 text-red-700 px-2 py-0.5 rounded-full">{m}</span>)}</div>
              </div>

              <div className="mt-4 border-t pt-4">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold uppercase text-muted-foreground">Developer Workflow</span>
                  <Button size="sm" className="bg-[var(--orange)] hover:bg-[var(--orange-600)]" onClick={() => setStatusForm({ id: sel.id, status: sel.developer_status, root_cause: sel.root_cause, resolution: sel.resolution || "", note: "" })} data-testid="update-status-btn">Update Status</Button>
                </div>
                <div className="text-sm">Status: <b>{sel.developer_status}</b> · Retest: {sel.retest_status || "Pending"}</div>
                {sel.resolution && <p className="text-sm mt-1 prose-response bg-[var(--paper)] p-2 rounded">{sel.resolution}</p>}
                {user && user.role !== "viewer" && !["Fixed", "Closed", "Won't Fix", "Duplicate"].includes(sel.developer_status) && sel.retest_status !== "In Progress" && (
                  <Button size="sm" variant="outline" className="mt-2 border-[var(--orange)] text-[var(--orange)] hover:bg-orange-50"
                    onClick={() => setRetestForm({ id: sel.id, fix_description: sel.resolution || "", expected_corrected_behavior: sel.recommended_correction || "", new_bassett_version: "" })} data-testid="start-retest-btn">
                    <RefreshCw size={13} className="mr-1" /> Start Retest
                  </Button>
                )}
                {sel.retest_status === "In Progress" && <div className="text-xs text-sky-700 font-semibold mt-2">Retest in progress — complete it on the test case's Retests tab.</div>}
              </div>

              {(sel.status_history || []).length > 0 && (
                <div className="mt-4 border-t pt-3">
                  <span className="text-xs font-semibold uppercase text-muted-foreground">Status History</span>
                  <div className="mt-2 space-y-1.5">{sel.status_history.map((h, i) => (
                    <div key={i} className="text-xs text-muted-foreground">{h.from || "—"} → <b className="text-[var(--navy)]">{h.to}</b> · {h.by} · {new Date(h.at).toLocaleDateString()}{h.note && ` · ${h.note}`}</div>
                  ))}</div>
                </div>
              )}

              <div className="mt-4 border-t pt-4">
                <Attachments entityType="finding" entityId={sel.id} canWrite={user && user.role !== "viewer"} />
              </div>
              <div className="mt-4 border-t pt-4">
                <CommentsThread entityType="findings" entityId={sel.id} canWrite={user && user.role !== "viewer"} />
              </div>
              <Button variant="link" className="px-0 mt-2" onClick={() => nav(`/testcases/${sel.testcase_id}`)}>Open source test case →</Button>
            </div>
          )}
        </div>
      </div>

      {retestForm && (
        <FormModal open onOpenChange={() => setRetestForm(null)} title="Start Retest" onSubmit={startRetest} submitLabel="Start Retest">
          <p className="text-xs text-muted-foreground -mt-1">Captures the original failing context (version, response, evaluation, failure modes) and opens a retest on the source test case.</p>
          <Field label="Fix Description"><Textarea rows={2} value={retestForm.fix_description} onChange={(e) => setRetestForm({ ...retestForm, fix_description: e.target.value })} data-testid="retest-fix-desc" /></Field>
          <Field label="Expected Corrected Behavior"><Textarea rows={2} value={retestForm.expected_corrected_behavior} onChange={(e) => setRetestForm({ ...retestForm, expected_corrected_behavior: e.target.value })} /></Field>
          <Field label="New Bassett Version (if known)"><Input value={retestForm.new_bassett_version} onChange={(e) => setRetestForm({ ...retestForm, new_bassett_version: e.target.value })} placeholder="Bassett v2.0" /></Field>
        </FormModal>
      )}

      {statusForm && (
        <FormModal open onOpenChange={() => setStatusForm(null)} title="Update Developer Status" onSubmit={saveStatus}>
          <Field label="Status"><ListSelect options={config?.finding_statuses} value={statusForm.status} onChange={(v) => setStatusForm({ ...statusForm, status: v })} testid="status-select" /></Field>
          <Field label="Root Cause"><ListSelect options={config?.root_causes} value={statusForm.root_cause} onChange={(v) => setStatusForm({ ...statusForm, root_cause: v })} /></Field>
          <Field label="Resolution"><Textarea rows={3} value={statusForm.resolution} onChange={(e) => setStatusForm({ ...statusForm, resolution: e.target.value })} /></Field>
          <Field label="Note (added to history)"><Textarea rows={2} value={statusForm.note} onChange={(e) => setStatusForm({ ...statusForm, note: e.target.value })} /></Field>
        </FormModal>
      )}
    </div>
  );
}
