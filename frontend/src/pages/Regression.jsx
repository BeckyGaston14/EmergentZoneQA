import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { PageHeader, StatCard, ResultBadge } from "../components/shared";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { FormModal, Field, ListSelect } from "../components/forms";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "../components/ui/select";
import { CheckCircle2, XCircle, TrendingUp, TrendingDown, Play, Plus, Pencil, Lock, ChevronDown, ChevronRight } from "lucide-react";
import { toast } from "sonner";

const DELTA_STYLES = {
  improved: { label: "Improved", cls: "bg-green-100 text-green-800 border-green-300" },
  regressed: { label: "REGRESSED", cls: "bg-red-100 text-red-800 border-red-300" },
  still_pass: { label: "Still Passing", cls: "bg-emerald-50 text-emerald-700 border-emerald-200" },
  still_fail: { label: "Still Failing", cls: "bg-rose-50 text-rose-700 border-rose-200" },
  new: { label: "New (no baseline)", cls: "bg-sky-50 text-sky-700 border-sky-200" },
  not_evaluated: { label: "Not Evaluated", cls: "bg-slate-100 text-slate-500 border-slate-200" },
  unchanged: { label: "Unchanged", cls: "bg-slate-50 text-slate-600 border-slate-200" },
};

function DeltaChip({ delta }) {
  const s = DELTA_STYLES[delta] || DELTA_STYLES.unchanged;
  return <span className={`text-[11px] font-bold border rounded-full px-2 py-0.5 ${s.cls}`} data-testid={`delta-${delta}`}>{s.label}</span>;
}

function RunDetail({ run }) {
  if (!run.results) {
    return <div className="px-4 py-3 text-sm text-muted-foreground bg-[var(--paper)]">Legacy run — per-test snapshot was not recorded for runs created before suite execution was operationalized.</div>;
  }
  return (
    <div className="bg-[var(--paper)] px-4 py-3" data-testid="run-detail">
      <div className="text-xs text-muted-foreground mb-2">
        Baseline: {run.baseline_version ? <b className="text-[var(--navy)]">{run.baseline_version}</b> : "none (first snapshot run)"}
        {run.notes && <span> · Notes: {run.notes}</span>}
        {run.environment && <span> · {run.environment}</span>}
        <span> · Executed by {run.created_by}</span>
      </div>
      <table className="w-full text-sm bg-card border rounded-lg overflow-hidden">
        <thead className="text-left"><tr className="border-b">
          {["Test Case", "Baseline", "Current", "Score", "Change"].map((h) => <th key={h} className="px-3 py-2 text-[11px] uppercase text-muted-foreground">{h}</th>)}
        </tr></thead>
        <tbody>
          {run.results.map((r) => (
            <tr key={r.testcase_id} className={`border-b last:border-0 ${r.delta === "regressed" ? "bg-red-50/60" : ""}`} data-testid="run-result-row">
              <td className="px-3 py-2 font-medium text-[var(--navy)]">
                <a href={`/testcases/${r.testcase_id}`} className="hover:underline" onClick={(e) => e.stopPropagation()}>{r.testcase_name}</a>
              </td>
              <td className="px-3 py-2">{r.baseline_result ? <span className="text-xs">{r.baseline_result}{r.baseline_score != null ? ` · ${r.baseline_score}` : ""}</span> : <span className="text-xs text-muted-foreground">—</span>}</td>
              <td className="px-3 py-2">{r.result ? <ResultBadge value={r.result} /> : <span className="text-xs text-muted-foreground">Not evaluated</span>}</td>
              <td className="px-3 py-2 text-xs font-semibold">{r.score != null ? r.score : "—"}</td>
              <td className="px-3 py-2"><DeltaChip delta={r.delta} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Regression() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const canWrite = user && user.role !== "viewer";
  const { data: runs = [] } = useQuery({ queryKey: ["regression_runs"], queryFn: async () => (await api.get("/regression_runs")).data });
  const { data: suites = [] } = useQuery({ queryKey: ["regression_suites"], queryFn: async () => (await api.get("/regression_suites")).data });
  const { data: tcs = [] } = useQuery({ queryKey: ["testcases"], queryFn: async () => (await api.get("/testcases")).data });
  const { data: versions = [] } = useQuery({ queryKey: ["versions"], queryFn: async () => (await api.get("/versions")).data });

  const [suiteForm, setSuiteForm] = useState(null); // {id?, name, description, testcase_ids, search}
  const [runForm, setRunForm] = useState(null); // {suite, bassett_version, environment, notes, baseline_run_id}
  const [expanded, setExpanded] = useState(null);
  const [running, setRunning] = useState(false);

  const sorted = [...runs].sort((a, b) => (a.created_at || a.run_date || "").localeCompare(b.created_at || b.run_date || ""));
  const latest = sorted[sorted.length - 1];

  const saveSuite = async () => {
    if (!suiteForm.name.trim()) return toast.error("Suite name required");
    if (suiteForm.testcase_ids.length === 0) return toast.error("Select at least one test case");
    const payload = { name: suiteForm.name, description: suiteForm.description, testcase_ids: suiteForm.testcase_ids };
    if (suiteForm.id) await api.put(`/regression_suites/${suiteForm.id}`, payload);
    else await api.post("/regression_suites", payload);
    toast.success(suiteForm.id ? "Suite updated" : "Suite created");
    setSuiteForm(null);
    qc.invalidateQueries({ queryKey: ["regression_suites"] });
  };

  const executeRun = async () => {
    if (!runForm.bassett_version) return toast.error("Select a Bassett version");
    setRunning(true);
    try {
      const { data: run } = await api.post(`/regression/suites/${runForm.suite.id}/execute`, {
        bassett_version: runForm.bassett_version, environment: runForm.environment,
        notes: runForm.notes, baseline_run_id: runForm.baseline_run_id || null,
      });
      toast.success(`Suite executed on ${run.bassett_version}: ${run.passed} passed, ${run.failed} failed${run.worsened ? `, ${run.worsened} REGRESSED` : ""}`);
      setRunForm(null);
      setExpanded(run.id);
      qc.invalidateQueries({ queryKey: ["regression_runs"] });
    } catch (e) {
      toast.error(e.response?.data?.detail || "Execution failed");
    } finally { setRunning(false); }
  };

  const suiteRuns = (sid) => sorted.filter((r) => r.suite_id === sid && r.results);

  return (
    <div>
      <PageHeader title="Regression Testing" subtitle="Reusable suites rerun on each Bassett release — snapshots are locked historical records compared against a baseline." />
      {latest && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
          <StatCard label={`Passed (${latest.bassett_version})`} value={latest.passed} accent="#16a34a" icon={CheckCircle2} testid="stat-passed" />
          <StatCard label="Failed" value={latest.failed} accent="#dc2626" icon={XCircle} testid="stat-failed" />
          <StatCard label="Improved vs Baseline" value={latest.improved == null ? "N/A" : latest.improved} sub={latest.improved == null ? "no baseline selected" : undefined} accent="#2f3f96" icon={TrendingUp} testid="stat-improved" />
          <StatCard label="New Regressions" value={latest.newly_failing == null ? "N/A" : latest.newly_failing} sub={latest.newly_failing == null ? "no baseline selected" : undefined} accent="#f47b20" icon={TrendingDown} testid="stat-regressions" />
        </div>
      )}

      <div className="flex items-center justify-between mb-3">
        <h2 className="font-semibold font-display text-[var(--navy)]">Regression Suites</h2>
        {canWrite && (
          <Button size="sm" className="bg-[var(--orange)] hover:bg-[var(--orange-600)]" data-testid="new-suite-btn"
            onClick={() => setSuiteForm({ name: "", description: "", testcase_ids: [], search: "" })}>
            <Plus size={14} className="mr-1" /> New Suite
          </Button>
        )}
      </div>
      {suites.length === 0 && <div className="bg-card border rounded-xl p-6 text-center text-sm text-muted-foreground mb-6">No suites yet — create one to group tests for release regression.</div>}
      {suites.map((s) => (
        <div key={s.id} className="bg-card border rounded-xl p-5 mb-4" data-testid="suite-card">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="font-semibold font-display text-[var(--navy)]">{s.name}</h3>
              <p className="text-sm text-muted-foreground">{s.description} · {(s.testcase_ids || []).length} tests · {suiteRuns(s.id).length} snapshot run{suiteRuns(s.id).length === 1 ? "" : "s"}</p>
            </div>
            {canWrite && (
              <div className="flex gap-2 shrink-0">
                <Button size="sm" variant="outline" data-testid="edit-suite-btn"
                  onClick={() => setSuiteForm({ id: s.id, name: s.name, description: s.description || "", testcase_ids: s.testcase_ids || [], search: "" })}>
                  <Pencil size={13} className="mr-1" /> Edit
                </Button>
                <Button size="sm" className="bg-[var(--navy)] hover:bg-[#232f73]" data-testid="run-suite-btn"
                  onClick={() => setRunForm({ suite: s, bassett_version: "", environment: "Production", notes: "", baseline_run_id: "" })}>
                  <Play size={13} className="mr-1" /> Run Suite
                </Button>
              </div>
            )}
          </div>
        </div>
      ))}

      <h2 className="font-semibold font-display text-[var(--navy)] mb-3 mt-6">Run History <span className="text-xs font-normal text-muted-foreground">— click a row to see the per-test baseline comparison</span></h2>
      <div className="bg-card border rounded-xl overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-[var(--paper)] text-left"><tr>{["", "Bassett Version", "Suite", "Run Date", "Total", "Passed", "Failed", "Improved", "Regressed", "Baseline"].map((h, i) => <th key={i} className="px-4 py-3 text-xs uppercase text-muted-foreground">{h}</th>)}</tr></thead>
          <tbody>
            {[...sorted].reverse().map((r) => (
              <RunRow key={r.id} r={r} expanded={expanded === r.id} onToggle={() => setExpanded(expanded === r.id ? null : r.id)} />
            ))}
          </tbody>
        </table>
      </div>

      {suiteForm && (
        <FormModal open onOpenChange={() => setSuiteForm(null)} title={suiteForm.id ? "Edit Suite" : "New Regression Suite"} onSubmit={saveSuite} submitLabel={suiteForm.id ? "Save Suite" : "Create Suite"} wide>
          <Field label="Suite Name"><Input value={suiteForm.name} onChange={(e) => setSuiteForm({ ...suiteForm, name: e.target.value })} data-testid="suite-name-input" placeholder="Core Regression Suite" /></Field>
          <Field label="Description"><Textarea rows={2} value={suiteForm.description} onChange={(e) => setSuiteForm({ ...suiteForm, description: e.target.value })} /></Field>
          <Field label={`Test Cases (${suiteForm.testcase_ids.length} selected)`}>
            <Input value={suiteForm.search} onChange={(e) => setSuiteForm({ ...suiteForm, search: e.target.value })} placeholder="Search tests…" className="mb-2" data-testid="suite-tc-search" />
            <div className="max-h-56 overflow-y-auto border rounded-lg divide-y">
              {tcs.filter((t) => t.name.toLowerCase().includes(suiteForm.search.toLowerCase())).map((t) => (
                <label key={t.id} className="flex items-center gap-2 px-3 py-1.5 text-sm cursor-pointer hover:bg-[var(--paper)]" data-testid="suite-tc-option">
                  <input type="checkbox" checked={suiteForm.testcase_ids.includes(t.id)}
                    onChange={(e) => setSuiteForm({ ...suiteForm, testcase_ids: e.target.checked ? [...suiteForm.testcase_ids, t.id] : suiteForm.testcase_ids.filter((x) => x !== t.id) })} />
                  <span className="text-[var(--navy)]">{t.name}</span>
                  <span className="text-[10px] text-muted-foreground ml-auto">{t.category}</span>
                </label>
              ))}
            </div>
          </Field>
        </FormModal>
      )}

      {runForm && (
        <FormModal open onOpenChange={() => setRunForm(null)} title={`Run Suite: ${runForm.suite.name}`} onSubmit={executeRun} submitLabel={running ? "Executing…" : "Execute Suite"}>
          <p className="text-xs text-muted-foreground -mt-1">Snapshots the latest Bassett evaluation of each of the {(runForm.suite.testcase_ids || []).length} tests and compares against the baseline. The run is locked once recorded.</p>
          {suiteRuns(runForm.suite.id).length === 0 && (
            <div className="text-xs bg-amber-50 border border-amber-300 text-amber-800 rounded-lg p-2" data-testid="no-baseline-warning">
              No baseline run exists for this suite yet — Improved / Regressed / Newly Failing / Fixed will be recorded as <b>N/A</b> (not 0) for this first snapshot run.
            </div>
          )}
          <Field label="Bassett Version"><ListSelect options={versions.map((v) => v.name)} value={runForm.bassett_version} onChange={(v) => setRunForm({ ...runForm, bassett_version: v })} placeholder="Select version" testid="run-version-select" /></Field>
          <Field label="Environment"><ListSelect options={["Production", "Staging", "Development"]} value={runForm.environment} onChange={(v) => setRunForm({ ...runForm, environment: v })} /></Field>
          <Field label="Baseline Run (defaults to latest snapshot)">
            <Select value={runForm.baseline_run_id || "__auto"} onValueChange={(v) => setRunForm({ ...runForm, baseline_run_id: v === "__auto" ? "" : v })}>
              <SelectTrigger data-testid="run-baseline-select"><SelectValue placeholder="Auto — latest snapshot run" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__auto">Auto — latest snapshot run</SelectItem>
                {suiteRuns(runForm.suite.id).map((r) => <SelectItem key={r.id} value={r.id}>{r.bassett_version} · {r.run_date} ({r.passed}P/{r.failed}F)</SelectItem>)}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Notes"><Textarea rows={2} value={runForm.notes} onChange={(e) => setRunForm({ ...runForm, notes: e.target.value })} placeholder="e.g. v2.0 release candidate check" /></Field>
        </FormModal>
      )}
    </div>
  );
}

function RunRow({ r, expanded, onToggle }) {
  return (
    <>
      <tr className={`border-t cursor-pointer hover:bg-[var(--paper)]/60 ${expanded ? "bg-[var(--paper)]/60" : ""}`} onClick={onToggle} data-testid="run-row">
        <td className="pl-3 py-3 w-6 text-muted-foreground">{expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</td>
        <td className="px-4 py-3 font-semibold text-[var(--navy)]">
          <span className="flex items-center gap-1.5">{r.bassett_version}{r.locked && <Lock size={11} className="text-muted-foreground" title="Locked historical record" />}</span>
        </td>
        <td className="px-4 py-3 text-xs text-muted-foreground">{r.suite_name}</td>
        <td className="px-4 py-3">{r.run_date}</td>
        <td className="px-4 py-3">{r.total}</td>
        <td className="px-4 py-3 text-green-700 font-semibold">{r.passed}</td>
        <td className="px-4 py-3 text-red-600 font-semibold">{r.failed}</td>
        <td className="px-4 py-3">{r.results && r.improved == null ? <span className="text-xs text-muted-foreground" title="No baseline selected — comparison not computable">N/A</span> : r.improved}</td>
        <td className="px-4 py-3 text-orange-600 font-semibold">{r.results && r.worsened == null ? <span className="text-xs text-muted-foreground font-normal" title="No baseline selected — comparison not computable">N/A</span> : r.worsened}</td>
        <td className="px-4 py-3 text-xs text-muted-foreground">{r.baseline_version || (r.results ? "—" : "legacy")}</td>
      </tr>
      {expanded && <tr><td colSpan={10} className="p-0 border-t"><RunDetail run={r} /></td></tr>}
    </>
  );
}
