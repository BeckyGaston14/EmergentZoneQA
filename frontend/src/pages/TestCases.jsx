import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useConfig, useSave } from "../lib/hooks";
import { PageHeader } from "../components/shared";
import { CritBadge, ResultBadge } from "../components/shared";
import { FormModal, Field, SelectOrAdd, ListSelect, DimSelect } from "../components/forms";
import { ImportCsvModal } from "../components/ImportCsvModal";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { Plus, Trash2, X, Upload } from "lucide-react";
import { toast } from "sonner";

const MUNI_ADD = [{ key: "name", label: "Municipality" }, { key: "state", label: "State" }];

export default function TestCases() {
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const q = (sp.get("q") || "").toLowerCase();
  const { data: config } = useConfig();
  const { data = [] } = useQuery({ queryKey: ["tc-enriched"], queryFn: async () => (await api.get("/list/testcases-enriched")).data });
  const save = useSave("testcases");
  const [open, setOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [f, setF] = useState(null);

  const openNew = () => { setF({ status: "Draft", criticality: 3, difficulty: 2, test_type: "Single Prompt", prompts: [{ turn: 1, text: "" }], expected_behaviors: [] }); setOpen(true); };
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const setPrompt = (i, v) => setF((s) => { const p = [...s.prompts]; p[i] = { ...p[i], text: v }; return { ...s, prompts: p }; });
  const addPrompt = () => setF((s) => ({ ...s, prompts: [...s.prompts, { turn: s.prompts.length + 1, text: "" }] }));
  const rmPrompt = (i) => setF((s) => ({ ...s, prompts: s.prompts.filter((_, x) => x !== i).map((p, x) => ({ ...p, turn: x + 1 })) }));
  const addEB = () => setF((s) => ({ ...s, expected_behaviors: [...s.expected_behaviors, { text: "", status: "Not Met" }] }));
  const setEB = (i, v) => setF((s) => { const e = [...s.expected_behaviors]; e[i] = { ...e[i], text: v }; return { ...s, expected_behaviors: e }; });

  const submit = () => save.mutate(f, { onSuccess: (r) => { setOpen(false); toast.success("Test case created"); nav(`/testcases/${r.id}`); } });

  const rows = data.filter((t) => !q || (t.name || "").toLowerCase().includes(q) || (t.municipality_name || "").toLowerCase().includes(q));

  return (
    <div>
      <PageHeader title="Test Cases" subtitle="The central QA object — Bassett vs. benchmarks, evaluated against Gold Standards.">
        <Button data-testid="import-csv-btn" variant="outline" onClick={() => setImportOpen(true)}><Upload size={15} className="mr-1" /> Import CSV</Button>
        <Button data-testid="add-testcase-btn" onClick={openNew} className="bg-[var(--orange)] hover:bg-[var(--orange-600)]"><Plus size={16} className="mr-1" /> New Test Case</Button>
      </PageHeader>
      <ImportCsvModal open={importOpen} onOpenChange={setImportOpen} />
      <div className="bg-card rounded-xl border overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-[var(--paper)] text-left">
            <tr>{["Test Name", "Project", "Municipality", "Category", "Crit", "Status", "Bassett Result"].map((h) => <th key={h} className="px-4 py-3 font-semibold text-xs uppercase tracking-wide text-muted-foreground">{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id} data-testid="testcase-row" className="border-t hover:bg-[var(--paper)] cursor-pointer" onClick={() => nav(`/testcases/${t.id}`)}>
                <td className="px-4 py-3 font-semibold text-[var(--navy)]">{t.name}</td>
                <td className="px-4 py-3 text-muted-foreground">{t.project_name || "—"}</td>
                <td className="px-4 py-3">{t.municipality_name || "—"}</td>
                <td className="px-4 py-3 text-xs">{t.category || "—"}</td>
                <td className="px-4 py-3"><CritBadge value={t.criticality} /></td>
                <td className="px-4 py-3 text-xs">{t.status}</td>
                <td className="px-4 py-3"><ResultBadge value={t.bassett_result} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {f && (
        <FormModal open={open} onOpenChange={setOpen} title="New Test Case" onSubmit={submit} submitLabel="Create" wide>
          <div className="grid grid-cols-2 gap-4">
            <div className="col-span-2"><Field label="Test Name"><Input value={f.name || ""} onChange={(e) => set("name", e.target.value)} data-testid="tc-name" /></Field></div>
            <Field label="Testing Project"><SelectOrAdd collection="projects" labelFn={(p) => p.name} value={f.project_id} onChange={(v) => set("project_id", v)} placeholder="Select project" addFields={[{ key: "name", label: "Project Name" }]} testid="tc-project" /></Field>
            <Field label="Municipality"><SelectOrAdd collection="municipalities" labelFn={(m) => `${m.name}, ${m.state}`} value={f.municipality_id} onChange={(v) => set("municipality_id", v)} placeholder="Select municipality" addFields={MUNI_ADD} testid="tc-muni" /></Field>
            <Field label="Property (optional)"><SelectOrAdd collection="properties" labelFn={(p) => p.name} value={f.property_id} onChange={(v) => set("property_id", v)} placeholder="Select property" addFields={[{ key: "name", label: "Property Name" }, { key: "address", label: "Address" }]} testid="tc-prop" /></Field>
            <Field label="Category"><ListSelect options={config?.categories} value={f.category} onChange={(v) => set("category", v)} placeholder="Category" testid="tc-category" /></Field>
            <Field label="Subcategory"><Input value={f.subcategory || ""} onChange={(e) => set("subcategory", e.target.value)} /></Field>
            <Field label="Test Type"><ListSelect options={config?.test_types} value={f.test_type} onChange={(v) => set("test_type", v)} placeholder="Type" /></Field>
            <Field label="Criticality"><DimSelect config={config} keyName="criticality" value={f.criticality} onChange={(v) => set("criticality", v)} testid="tc-crit" /></Field>
            <Field label="Difficulty"><DimSelect config={config} keyName="difficulty" value={f.difficulty} onChange={(v) => set("difficulty", v)} /></Field>
            <div className="col-span-2"><Field label="Scenario"><Textarea value={f.scenario || ""} onChange={(e) => set("scenario", e.target.value)} rows={2} /></Field></div>
            <div className="col-span-2"><Field label="Test Purpose / Expected Behavior"><Textarea value={f.purpose || ""} onChange={(e) => set("purpose", e.target.value)} rows={2} /></Field></div>

            <div className="col-span-2">
              <div className="flex items-center justify-between mb-2"><span className="text-xs font-semibold text-muted-foreground">EXPECTED BEHAVIORS</span><Button type="button" size="sm" variant="outline" onClick={addEB}><Plus size={14} /></Button></div>
              {(f.expected_behaviors || []).map((eb, i) => (
                <div key={i} className="flex gap-2 mb-2"><Input value={eb.text} placeholder="e.g. Cite NYC ZR §32-00" onChange={(e) => setEB(i, e.target.value)} /><Button type="button" size="icon" variant="ghost" onClick={() => setF((s) => ({ ...s, expected_behaviors: s.expected_behaviors.filter((_, x) => x !== i) }))}><X size={14} /></Button></div>
              ))}
            </div>

            <div className="col-span-2">
              <div className="flex items-center justify-between mb-2"><span className="text-xs font-semibold text-muted-foreground">EXACT PROMPT SEQUENCE</span><Button type="button" size="sm" variant="outline" onClick={addPrompt} data-testid="add-prompt-btn"><Plus size={14} /> Turn</Button></div>
              {f.prompts.map((p, i) => (
                <div key={i} className="flex gap-2 mb-2 items-start">
                  <div className="mt-2 text-xs font-bold text-[var(--orange)] w-14">Turn {p.turn}</div>
                  <Textarea value={p.text} onChange={(e) => setPrompt(i, e.target.value)} rows={2} className="flex-1" data-testid={`prompt-${i}`} />
                  {f.prompts.length > 1 && <Button type="button" size="icon" variant="ghost" onClick={() => rmPrompt(i)}><Trash2 size={14} /></Button>}
                </div>
              ))}
            </div>
          </div>
        </FormModal>
      )}
    </div>
  );
}
