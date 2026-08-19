import { useState } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, formatApiErrorDetail } from "../lib/api";
import { useConfig } from "../lib/hooks";
import { useAuth } from "../lib/auth";
import { CritBadge, ResultBadge, ScorePill } from "../components/shared";
import { AnnotatedResponse } from "../components/AnnotatedResponse";
import { ClaimsPanel } from "../components/ClaimsPanel";
import { Attachments } from "../components/Attachments";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "../components/ui/tabs";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { FormModal, Field, ListSelect } from "../components/forms";
import { ArrowLeft, Plus, Flag, Columns3, Star, Zap, Play, Loader2, Sparkles, CopyPlus, GitBranch, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { RESULT_COLORS } from "../lib/api";

const ANN_TO_FINDING = {
  "Citation Problem": "citation problem", "Hallucination": "hallucination",
  "Outdated Regulation": "outdated ordinance", "Misinterpretation": "incorrect interpretation",
  "Incorrect Calculation": "incorrect calculation", "Missing Context": "missing context",
};

const MODELS = ["Bassett", "ChatGPT", "Claude"];
const MODEL_COLORS = { Bassett: "#f47b20", ChatGPT: "#10a37f", Claude: "#a855f7" };
const DIMS = [["accuracy", "Accuracy"], ["current_code", "Current Code"], ["interpretation", "Interpretation"], ["calculation", "Calculation"], ["context", "Context"], ["missing_info", "Missing Info"], ["followup", "Follow-Up"], ["citation_accuracy", "Citation"], ["source_quality", "Source Quality"], ["guidance", "Guidance"], ["completeness", "Completeness"], ["usefulness", "Usefulness"]];

export default function TestCaseDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const { user } = useAuth();
  const { data: config } = useConfig();
  const { data, isLoading } = useQuery({ queryKey: ["tc-full", id], queryFn: async () => (await api.get(`/testcases/${id}/full`)).data });
  const [respModal, setRespModal] = useState(null);
  const [evalModal, setEvalModal] = useState(null);
  const [findModal, setFindModal] = useState(false);
  const [goldModal, setGoldModal] = useState(false);
  const [annotModal, setAnnotModal] = useState(null);
  const [variantModal, setVariantModal] = useState(false);
  const [running, setRunning] = useState(false);

  const canWrite = user && user.role !== "viewer";

  if (isLoading || !data) return <div className="text-muted-foreground">Loading test case…</div>;
  const { testcase: tc, responses, gold_standard, evaluations, findings, retests, activities, evidence, project, municipality, property, annotations = [], claims = [], variants = [], parent = null } = data;
  const evalFor = (m) => evaluations.filter((e) => e.model === m).slice(-1)[0];
  const respFor = (m) => responses.filter((r) => r.model === m).sort((a, b) => a.turn - b.turn);

  const refresh = () => qc.invalidateQueries({ queryKey: ["tc-full", id] });

  const runModels = async (models) => {
    setRunning(true);
    toast.info(`Running ${models.join(", ")} — this may take up to a minute…`);
    try {
      const { data: res } = await api.post(`/testcases/${id}/run`, { models });
      Object.entries(res.results).forEach(([m, r]) =>
        r.ok ? toast.success(`${m}: response captured`) : toast.error(`${m}: ${r.error}`, { duration: 9000 }));
      refresh();
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail) || "Run failed");
    } finally { setRunning(false); }
  };

  const deleteAnnotation = async (a) => { await api.delete(`/annotations/${a.id}`); toast.success("Annotation removed"); refresh(); };

  const promoteAnnotation = async (a) => {
    const { data: f } = await api.post("/findings", {
      title: `${a.annotation_type}: “${(a.quoted_text || "").slice(0, 60)}${(a.quoted_text || "").length > 60 ? "…" : ""}”`,
      finding_type: ANN_TO_FINDING[a.annotation_type] || "Bassett error",
      criticality: tc.criticality || 3, developer_status: "New",
      description: `Annotated excerpt from ${a.model} response:\n“${a.quoted_text}”\n\nNote: ${a.note || "—"}`,
      testcase_id: tc.id, project_id: tc.project_id, category: tc.category,
      annotation_id: a.id, model: a.model, retest_required: true, retest_status: "Pending", status_history: [],
    });
    await api.put(`/annotations/${a.id}`, { finding_id: f.id });
    toast.success("Finding created from annotation");
    refresh();
  };


  return (
    <div>
      <button onClick={() => nav("/testcases")} className="flex items-center gap-1 text-sm text-muted-foreground hover:text-[var(--navy)] mb-3"><ArrowLeft size={15} /> Test Cases</button>
      <div className="flex items-start justify-between mb-5 flex-wrap gap-3">
        <div>
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <CritBadge value={tc.criticality} /><span className="text-xs text-muted-foreground">{tc.test_type} · Difficulty {tc.difficulty}</span>
            {parent && (
              <>
                <Link to={`/testcases/${parent.id}`} className="text-xs font-semibold bg-indigo-50 border border-indigo-200 text-indigo-700 rounded-full px-2 py-0.5 flex items-center gap-1 hover:bg-indigo-100" data-testid="variant-parent-chip">
                  <GitBranch size={11} /> Variant of: {parent.name}
                </Link>
                <Link to={`/testcases/${id}/variants`} className="text-xs font-semibold text-[var(--orange)] hover:underline" data-testid="compare-family-link">Compare family →</Link>
              </>
            )}
            {variants.length > 0 && (
              <Link to={`/testcases/${id}/variants`} className="text-xs font-semibold bg-indigo-50 border border-indigo-200 text-indigo-700 rounded-full px-2 py-0.5 flex items-center gap-1 hover:bg-indigo-100" data-testid="variant-count-chip">
                <GitBranch size={11} /> Compare {variants.length} variant{variants.length > 1 ? "s" : ""} →
              </Link>
            )}
          </div>
          <h1 className="text-2xl font-bold font-display text-[var(--navy)]">{tc.name}</h1>
          <div className="text-sm text-muted-foreground mt-1">{project?.name} · {municipality ? `${municipality.name}, ${municipality.state}` : "No municipality"}{property ? ` · ${property.name}` : ""}</div>
        </div>
        <div className="flex gap-2">
          {canWrite && <Button variant="outline" onClick={() => setVariantModal(true)} data-testid="clone-variant-btn"><CopyPlus size={15} className="mr-1" /> Clone Variant</Button>}
          <Button variant="outline" onClick={() => nav(`/comparison?tc=${id}`)}><Columns3 size={15} className="mr-1" /> AI Comparison</Button>
          <Button className="bg-[var(--orange)] hover:bg-[var(--orange-600)]" onClick={() => setFindModal(true)} data-testid="create-finding-btn"><Flag size={15} className="mr-1" /> Create Finding</Button>
        </div>
      </div>

      <Tabs defaultValue="overview">
        <TabsList className="flex-wrap h-auto">
          {["overview", "responses", "claims", "gold", "evidence", "evaluation", "findings", "retests", "activity"].map((t) => (
            <TabsTrigger key={t} value={t} data-testid={`tab-${t}`} className="capitalize">{t === "gold" ? "Gold Standard" : t === "claims" ? "Claim QA" : t}</TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="overview" className="space-y-4">
          <div className="grid md:grid-cols-2 gap-4">
            <div className="bg-card border rounded-xl p-5"><h3 className="font-semibold font-display text-[var(--navy)] mb-2">Scenario</h3><p className="text-sm prose-response">{tc.scenario || "—"}</p></div>
            <div className="bg-card border rounded-xl p-5"><h3 className="font-semibold font-display text-[var(--navy)] mb-2">Test Purpose</h3><p className="text-sm prose-response">{tc.purpose || "—"}</p></div>
          </div>
          <div className="bg-card border rounded-xl p-5">
            <h3 className="font-semibold font-display text-[var(--navy)] mb-3">Prompt Sequence</h3>
            {(tc.prompts || []).map((p) => (
              <div key={p.turn} className="flex gap-3 mb-3"><div className="accent-gradient text-white text-xs font-bold rounded-md h-6 px-2 flex items-center shrink-0">Turn {p.turn}</div><p className="text-sm prose-response">{p.text}</p></div>
            ))}
          </div>
          <div className="bg-card border rounded-xl p-5">
            <h3 className="font-semibold font-display text-[var(--navy)] mb-3">Expected Behaviors</h3>
            {(tc.expected_behaviors || []).length === 0 && <p className="text-sm text-muted-foreground">None defined.</p>}
            {(tc.expected_behaviors || []).map((eb, i) => (
              <div key={i} className="flex items-center justify-between py-1.5 border-b last:border-0 text-sm">
                <span>{eb.text}</span>
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full" style={{ background: eb.status === "Met" ? "#dcfce7" : eb.status === "Not Met" ? "#fee2e2" : "#fef3c7", color: eb.status === "Met" ? "#166534" : eb.status === "Not Met" ? "#991b1b" : "#92400e" }}>{eb.status}</span>
              </div>
            ))}
          </div>
          {variants.length > 0 && (
            <div className="bg-card border rounded-xl p-5" data-testid="variants-card">
              <h3 className="font-semibold font-display text-[var(--navy)] mb-3 flex items-center gap-2"><GitBranch size={15} /> Variants of this test ({variants.length})
                <Link to={`/testcases/${id}/variants`} className="text-xs font-semibold text-[var(--orange)] hover:underline ml-auto">Compare side by side →</Link>
              </h3>
              <div className="space-y-1.5">
                {variants.map((v) => (
                  <Link key={v.id} to={`/testcases/${v.id}`} className="flex items-center justify-between py-1.5 px-2 rounded-lg hover:bg-[var(--paper)] text-sm">
                    <span className="font-medium text-[var(--navy)]">{v.name}</span>
                    <span className="text-xs text-muted-foreground">{v.status}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="responses">
          <div className="flex items-center justify-between mb-3 gap-3 flex-wrap">
            <p className="text-xs text-muted-foreground">Select text inside a response to annotate an error or citation issue at that exact spot.</p>
            <div className="flex gap-2">
              {canWrite && (
                <Button size="sm" className="bg-[var(--navy)] hover:bg-[#232f73]" disabled={running} onClick={() => runModels(MODELS)} data-testid="run-all-models-btn">
                  {running ? <Loader2 size={14} className="mr-1 animate-spin" /> : <Zap size={14} className="mr-1" />}
                  {running ? "Running…" : "Run All Models"}
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => setRespModal({ model: "Bassett", turn: 1, response: "", citations: "" })}><Plus size={14} className="mr-1" /> Add Response</Button>
            </div>
          </div>
          <div className="grid lg:grid-cols-3 gap-4">
            {MODELS.map((m) => (
              <div key={m} className="bg-card border rounded-xl overflow-hidden flex flex-col" data-testid={`resp-col-${m}`}>
                <div className="px-4 py-2.5 text-white font-semibold font-display flex items-center justify-between" style={{ background: MODEL_COLORS[m] }}>
                  <span className="flex items-center gap-2">{m}
                    {canWrite && (
                      <button title={`Run in ${m}`} disabled={running} onClick={() => runModels([m])} data-testid={`run-${m}-btn`}
                        className="rounded-full bg-white/20 hover:bg-white/35 p-1 transition-colors disabled:opacity-50">
                        {running ? <Loader2 size={12} className="animate-spin" /> : <Play size={12} />}
                      </button>
                    )}
                  </span>
                  {evalFor(m) && <ScorePill score={evalFor(m).overall_score} />}
                </div>
                <div className="p-4 space-y-3 flex-1">
                  {respFor(m).length === 0 && <p className="text-sm text-muted-foreground">No response captured.</p>}
                  {respFor(m).map((r) => (
                    <div key={r.id}>
                      <div className="flex items-center gap-2 mb-1">
                        {(tc.prompts || []).length > 1 && <span className="text-[10px] font-bold text-muted-foreground uppercase">Turn {r.turn}</span>}
                        {r.capture_method === "live_api" && <span className="text-[9px] font-bold uppercase tracking-wide bg-emerald-100 text-emerald-700 rounded-full px-1.5 py-0.5">Live API{r.model_version ? ` · ${r.model_version}` : ""}</span>}
                      </div>
                      <AnnotatedResponse response={r} annotations={annotations} canAnnotate={canWrite}
                        onAnnotate={(a) => setAnnotModal(a)} onDeleteAnnotation={deleteAnnotation} onPromote={promoteAnnotation} />
                      {r.citations && <div className="mt-1.5 text-xs bg-[var(--paper)] rounded px-2 py-1 text-[var(--navy)]"><b>Citations:</b> {r.citations}</div>}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="claims">
          <ClaimsPanel responses={responses} claims={claims} canWrite={canWrite} onRefresh={refresh} />
        </TabsContent>

        <TabsContent value="gold">
          <div className="bg-card border rounded-xl p-5">
            <div className="flex items-center justify-between mb-3"><h3 className="font-semibold font-display text-[var(--navy)]">Gold Standard</h3>
              <Button size="sm" variant="outline" onClick={() => setGoldModal(true)}>{gold_standard ? "Edit" : "Create"}</Button></div>
            {gold_standard ? (
              <div className="space-y-3 text-sm">
                <div><span className="text-xs font-semibold text-muted-foreground uppercase">Answer</span><p className="prose-response mt-1">{gold_standard.answer}</p></div>
                <div><span className="text-xs font-semibold text-muted-foreground uppercase">Explanation</span><p className="prose-response mt-1">{gold_standard.explanation}</p></div>
                <div className="flex gap-4 text-xs text-muted-foreground">Prepared: {gold_standard.prepared_by} · Reviewed: {gold_standard.reviewed_by} · <span className="text-green-700 font-semibold">{gold_standard.review_status}</span></div>
              </div>
            ) : <p className="text-sm text-muted-foreground">No Gold Standard yet. Establish the authoritative answer from evidence.</p>}
          </div>
        </TabsContent>

        <TabsContent value="evidence">
          <div className="space-y-3">
            {evidence.length === 0 && <p className="text-sm text-muted-foreground">No evidence linked. Link from Ordinance Evidence.</p>}
            {evidence.map((e) => (
              <div key={e.id} className="bg-card border rounded-xl p-4">
                <div className="flex items-center justify-between"><span className="font-semibold text-[var(--navy)]">{e.document_name}</span><span className="text-xs text-green-700 font-semibold">{e.verification_status}</span></div>
                <div className="text-xs text-muted-foreground mt-0.5">{e.citation} · Effective {e.effective_date}</div>
                <p className="text-sm mt-2 prose-response bg-[var(--paper)] rounded p-2">{e.relevant_text}</p>
                <div className="mt-3 border-t pt-3">
                  <Attachments entityType="evidence" entityId={e.id} canWrite={canWrite} compact />
                </div>
              </div>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="evaluation">
          <div className="bg-card border rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead className="bg-[var(--paper)]"><tr className="text-left"><th className="px-4 py-2 text-xs uppercase text-muted-foreground">Model</th><th className="px-4 py-2 text-xs uppercase text-muted-foreground">Overall</th><th className="px-4 py-2 text-xs uppercase text-muted-foreground">Result</th><th className="px-4 py-2"></th></tr></thead>
              <tbody>
                {MODELS.map((m) => { const ev = evalFor(m); return (
                  <tr key={m} className="border-t">
                    <td className="px-4 py-3 font-semibold" style={{ color: MODEL_COLORS[m] }}>{m}</td>
                    <td className="px-4 py-3">{ev ? <ScorePill score={ev.overall_score} /> : "—"}</td>
                    <td className="px-4 py-3">{ev ? <ResultBadge value={ev.final_result} /> : <span className="text-muted-foreground text-xs">Not Evaluated</span>}</td>
                    <td className="px-4 py-3 text-right"><Button size="sm" variant="outline" onClick={() => setEvalModal(ev ? { ...ev } : { model: m, testcase_id: id, scores: {}, final_result: "Pass" })} data-testid={`eval-${m}-btn`}>{ev ? "Edit" : "Evaluate"}</Button></td>
                  </tr>
                ); })}
              </tbody>
            </table>
          </div>
        </TabsContent>

        <TabsContent value="findings">
          {findings.length === 0 && <p className="text-sm text-muted-foreground">No findings for this test.</p>}
          <div className="space-y-2">
            {findings.map((f) => (
              <Link to={`/findings?id=${f.id}`} key={f.id} className="block bg-card border rounded-xl p-4 card-hover">
                <div className="flex items-center gap-2"><CritBadge value={f.criticality} /><span className="font-semibold text-[var(--navy)]">{f.title}</span></div>
                <div className="text-xs text-muted-foreground mt-1">{f.finding_type} · {f.developer_status} · Root cause: {f.root_cause || "—"}</div>
              </Link>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="retests">
          {retests.length === 0 && <p className="text-sm text-muted-foreground">No retests recorded.</p>}
          {retests.map((r) => (
            <div key={r.id} className="bg-card border rounded-xl p-4 mb-3">
              <div className="grid grid-cols-2 gap-4">
                <div><div className="text-xs font-semibold uppercase text-muted-foreground mb-1">Original · {r.original_version}</div><ResultBadge value={r.original_result} /><p className="text-sm mt-2 prose-response">{r.original_response}</p></div>
                <div><div className="text-xs font-semibold uppercase text-muted-foreground mb-1">Retest · {r.new_version}</div><ResultBadge value={r.new_result} />{r.improved && <span className="ml-2 text-xs text-green-700 font-bold">▲ Improved</span>}<p className="text-sm mt-2 prose-response">{r.new_response}</p></div>
              </div>
            </div>
          ))}
        </TabsContent>

        <TabsContent value="activity">
          <div className="bg-card border rounded-xl p-5 space-y-3">
            {activities.map((a) => (
              <div key={a.id} className="flex gap-3 text-sm"><div className="mt-1.5 h-1.5 w-1.5 rounded-full bg-[var(--orange)] shrink-0" /><div><div>{a.action} <span className="text-muted-foreground">{a.detail}</span></div><div className="text-[11px] text-muted-foreground">{a.user} · {new Date(a.created_at).toLocaleString()}</div></div></div>
            ))}
          </div>
        </TabsContent>
      </Tabs>

      {respModal && <ResponseModal data={respModal} setData={setRespModal} tcId={id} prompts={tc.prompts} onDone={refresh} />}
      {evalModal && <EvalModal data={evalModal} setData={setEvalModal} config={config} onDone={refresh} />}
      {findModal && <FindingModal open={findModal} setOpen={setFindModal} tc={tc} project={project} config={config} onDone={refresh} />}
      {goldModal && <GoldModal open={goldModal} setOpen={setGoldModal} existing={gold_standard} tcId={id} onDone={refresh} />}
      {annotModal && <AnnotationModal data={annotModal} setData={setAnnotModal} tcId={id} config={config} onDone={refresh} />}
      {variantModal && <VariantModal tc={tc} setOpen={setVariantModal} nav={nav} />}
    </div>
  );
}

function VariantModal({ tc, setOpen, nav }) {
  const [v, setV] = useState({
    name: `${tc.name} (Variant)`,
    scenario: tc.scenario || "",
    prompts: (tc.prompts || [{ turn: 1, text: "" }]).map((p) => ({ ...p })),
  });
  const [busy, setBusy] = useState(false);
  const setPrompt = (i, text) => setV((s) => { const p = [...s.prompts]; p[i] = { ...p[i], text }; return { ...s, prompts: p }; });
  const addPrompt = () => setV((s) => ({ ...s, prompts: [...s.prompts, { turn: s.prompts.length + 1, text: "" }] }));
  const rmPrompt = (i) => setV((s) => ({ ...s, prompts: s.prompts.filter((_, x) => x !== i).map((p, x) => ({ ...p, turn: x + 1 })) }));

  const save = async () => {
    if (!v.name.trim()) return toast.error("Variant name required");
    if (!v.prompts.some((p) => p.text.trim())) return toast.error("At least one prompt required");
    setBusy(true);
    try {
      const { data } = await api.post(`/testcases/${tc.id}/clone`, v);
      toast.success("Variant created — probe the scenario from a new angle");
      setOpen(false);
      nav(`/testcases/${data.id}`);
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail) || "Clone failed");
    } finally { setBusy(false); }
  };

  return (
    <FormModal open onOpenChange={() => setOpen(false)} title="Clone as Variant — tweak the prompts" onSubmit={save} submitLabel={busy ? "Creating…" : "Create Variant"} wide>
      <p className="text-xs text-muted-foreground -mt-1">Copies municipality, property, category, criticality, expected behaviors and the Gold Standard (as draft). Responses and evaluations start fresh.</p>
      <Field label="Variant Name"><Input value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} data-testid="variant-name" /></Field>
      <Field label="Scenario"><Textarea rows={2} value={v.scenario} onChange={(e) => setV({ ...v, scenario: e.target.value })} /></Field>
      <div>
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-muted-foreground">TWEAKED PROMPT SEQUENCE</span>
          <Button type="button" size="sm" variant="outline" onClick={addPrompt} data-testid="variant-add-prompt"><Plus size={14} /> Turn</Button>
        </div>
        {v.prompts.map((p, i) => (
          <div key={i} className="flex gap-2 mb-2 items-start">
            <div className="mt-2 text-xs font-bold text-[var(--orange)] w-14 shrink-0">Turn {p.turn}</div>
            <Textarea value={p.text} onChange={(e) => setPrompt(i, e.target.value)} rows={2} className="flex-1" data-testid={`variant-prompt-${i}`} />
            {v.prompts.length > 1 && <Button type="button" size="icon" variant="ghost" onClick={() => rmPrompt(i)}><Trash2 size={14} /></Button>}
          </div>
        ))}
      </div>
    </FormModal>
  );
}

function AnnotationModal({ data, setData, tcId, config, onDone }) {
  const [type, setType] = useState("Incorrect Fact");
  const [note, setNote] = useState("");
  const save = async () => {
    await api.post("/annotations", {
      testcase_id: tcId, response_id: data.response_id, model: data.model,
      start: data.start, end: data.end, quoted_text: data.quoted_text,
      annotation_type: type, note,
    });
    toast.success("Annotation added");
    setData(null); onDone();
  };
  return (
    <FormModal open onOpenChange={() => setData(null)} title="Annotate Response Excerpt" onSubmit={save} submitLabel="Add Annotation">
      <div className="text-sm bg-amber-50 border border-amber-200 rounded-lg p-3">
        <span className="text-[10px] font-bold uppercase text-amber-700 block mb-1">Selected excerpt · {data.model}</span>
        “{(data.quoted_text || "").slice(0, 300)}{(data.quoted_text || "").length > 300 ? "…" : ""}”
      </div>
      <Field label="Issue Type"><ListSelect options={config?.annotation_types} value={type} onChange={setType} testid="annotation-type-select" /></Field>
      <Field label="Note (what's wrong here?)"><Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} data-testid="annotation-note" /></Field>
    </FormModal>
  );
}

function ResponseModal({ data, setData, tcId, prompts, onDone }) {
  const save = async () => { await api.post("/responses", { ...data, testcase_id: tcId, capture_method: "paste" }); toast.success("Response saved"); setData(null); onDone(); };
  return (
    <FormModal open onOpenChange={() => setData(null)} title="Capture AI Response" onSubmit={save} wide>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Model"><ListSelect options={MODELS} value={data.model} onChange={(v) => setData({ ...data, model: v })} /></Field>
        <Field label="Turn"><ListSelect options={(prompts || [{ turn: 1 }]).map((p) => String(p.turn))} value={String(data.turn)} onChange={(v) => setData({ ...data, turn: Number(v) })} /></Field>
      </div>
      <Field label="Response (raw — never modified)"><Textarea rows={6} value={data.response} onChange={(e) => setData({ ...data, response: e.target.value })} data-testid="resp-text" /></Field>
      <Field label="Citations / Sources"><Input value={data.citations} onChange={(e) => setData({ ...data, citations: e.target.value })} /></Field>
    </FormModal>
  );
}

function EvalModal({ data, setData, config, onDone }) {
  const [drafting, setDrafting] = useState(false);
  const set = (k, v) => setData({ ...data, scores: { ...data.scores, [k]: v } });
  const prescore = async () => {
    setDrafting(true);
    try {
      const { data: d } = await api.post(`/testcases/${data.testcase_id}/prescore`, { model: data.model });
      setData({ ...data, scores: d.scores, final_result: d.final_result, notes: d.rationale, ai_prescored: true });
      toast.success("AI draft ready — review and adjust before saving");
    } catch (e) {
      toast.error(formatApiErrorDetail(e.response?.data?.detail) || "AI pre-score failed");
    } finally { setDrafting(false); }
  };
  const save = async () => {
    const vals = Object.values(data.scores).filter((v) => v != null);
    const overall = vals.length ? Math.round((vals.reduce((a, b) => a + Number(b), 0) / vals.length) * 10) / 10 : null;
    const body = { ...data, overall_score: overall, system_recommended: data.final_result };
    if (data.id) await api.put(`/evaluations/${data.id}`, body); else await api.post("/evaluations", body);
    toast.success("Evaluation saved"); setData(null); onDone();
  };
  return (
    <FormModal open onOpenChange={() => setData(null)} title={`Evaluate — ${data.model}`} onSubmit={save} wide>
      <div className="flex items-center justify-between gap-3 bg-[var(--paper)] border rounded-lg px-3 py-2">
        <div className="text-xs text-muted-foreground">
          {data.ai_prescored
            ? <span className="text-[var(--orange)] font-semibold">AI draft loaded — confirm or adjust each score before saving.</span>
            : "Let AI draft scores against the Gold Standard, then confirm or adjust."}
        </div>
        <Button type="button" size="sm" variant="outline" disabled={drafting} onClick={prescore} data-testid="ai-prescore-btn">
          {drafting ? <Loader2 size={14} className="mr-1 animate-spin" /> : <Sparkles size={14} className="mr-1" />}
          {drafting ? "Drafting…" : "AI Pre-Score"}
        </Button>
      </div>
      <div className="grid grid-cols-3 gap-3">
        {DIMS.map(([k, label]) => (
          <Field key={k} label={label}>
            <Input type="number" min="0" max="10" value={data.scores[k] ?? ""} onChange={(e) => set(k, e.target.value === "" ? null : Number(e.target.value))} data-testid={`score-${k}`} />
          </Field>
        ))}
      </div>
      <Field label="Final Result (reviewer decision)"><ListSelect options={config?.pass_results} value={data.final_result} onChange={(v) => setData({ ...data, final_result: v })} testid="eval-result" /></Field>
      <Field label="Notes"><Textarea rows={2} value={data.notes || ""} onChange={(e) => setData({ ...data, notes: e.target.value })} /></Field>
    </FormModal>
  );
}

function FindingModal({ open, setOpen, tc, project, config, onDone }) {
  const [f, setF] = useState({ title: "", finding_type: "Bassett error", criticality: tc.criticality || 3, developer_status: "New", description: "", testcase_id: tc.id, project_id: tc.project_id, category: tc.category, retest_required: true, retest_status: "Pending", status_history: [] });
  const set = (k, v) => setF({ ...f, [k]: v });
  const save = async () => { if (!f.title) return toast.error("Title required"); await api.post("/findings", f); toast.success("Finding created"); setOpen(false); onDone(); };
  return (
    <FormModal open={open} onOpenChange={setOpen} title="Create Finding (context preserved)" onSubmit={save} wide>
      <Field label="Title"><Input value={f.title} onChange={(e) => set("title", e.target.value)} data-testid="finding-title" /></Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Finding Type"><ListSelect options={config?.finding_types} value={f.finding_type} onChange={(v) => set("finding_type", v)} /></Field>
        <Field label="Criticality"><ListSelect options={["1", "2", "3", "4", "5"]} value={String(f.criticality)} onChange={(v) => set("criticality", Number(v))} /></Field>
        <Field label="Failure Mode"><ListSelect options={config?.failure_modes} value={(f.failure_modes || [])[0]} onChange={(v) => set("failure_modes", [v])} /></Field>
      </div>
      <Field label="Description"><Textarea rows={3} value={f.description} onChange={(e) => set("description", e.target.value)} /></Field>
      <Field label="Expected vs Actual Bassett Behavior"><Textarea rows={2} value={f.actual_behavior || ""} onChange={(e) => set("actual_behavior", e.target.value)} placeholder="What Bassett actually did" /></Field>
    </FormModal>
  );
}

function GoldModal({ open, setOpen, existing, tcId, onDone }) {
  const [g, setG] = useState(existing || { answer: "", explanation: "", prepared_by: "", reviewed_by: "", review_status: "Draft", testcase_id: tcId });
  const set = (k, v) => setG({ ...g, [k]: v });
  const save = async () => { if (g.id) await api.put(`/goldstandards/${g.id}`, g); else await api.post("/goldstandards", g); toast.success("Gold Standard saved"); setOpen(false); onDone(); };
  return (
    <FormModal open={open} onOpenChange={setOpen} title="Gold Standard" onSubmit={save} wide>
      <Field label="Gold Standard Answer"><Textarea rows={3} value={g.answer} onChange={(e) => set("answer", e.target.value)} data-testid="gold-answer" /></Field>
      <Field label="Explanation"><Textarea rows={3} value={g.explanation} onChange={(e) => set("explanation", e.target.value)} /></Field>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Prepared By"><Input value={g.prepared_by} onChange={(e) => set("prepared_by", e.target.value)} /></Field>
        <Field label="Reviewed By"><Input value={g.reviewed_by} onChange={(e) => set("reviewed_by", e.target.value)} /></Field>
        <Field label="Review Status"><ListSelect options={["Draft", "In Review", "Approved", "Insufficient Evidence"]} value={g.review_status} onChange={(v) => set("review_status", v)} /></Field>
      </div>
    </FormModal>
  );
}
