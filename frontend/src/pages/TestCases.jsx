import { useState, useEffect, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useConfig, useSave, useCollection } from "../lib/hooks";
import { PageHeader } from "../components/shared";
import { CritBadge, ResultBadge } from "../components/shared";
import { FormModal, Field, SelectOrAdd, ListSelect, DimSelect } from "../components/forms";
import { ImportCsvModal } from "../components/ImportCsvModal";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "../components/ui/popover";
import { Checkbox } from "../components/ui/checkbox";
import { Plus, Trash2, X, Upload, SlidersHorizontal, Columns3 } from "lucide-react";
import { toast } from "sonner";

const MUNI_ADD = [{ key: "name", label: "Municipality" }, { key: "state", label: "State" }];
const ALL = "__all";
const COLS = [["project", "Project"], ["municipality", "Municipality"], ["category", "Category"], ["crit", "Crit"], ["status", "Status"], ["result", "Bassett Result"]];
const DEFAULT_VIEW = { filters: { status: ALL, category: ALL, criticality: ALL, project_id: ALL }, cols: { project: true, municipality: true, category: true, crit: true, status: true, result: true } };

export default function TestCases() {
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const q = (sp.get("q") || "").toLowerCase();
  const { data: config } = useConfig();
  const { data = [] } = useQuery({ queryKey: ["tc-enriched"], queryFn: async () => (await api.get("/list/testcases-enriched")).data });
  const { data: projects = [] } = useCollection("projects");
  const save = useSave("testcases");
  const [open, setOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [f, setF] = useState(null);

  // Saved view: filters + visible columns, persisted per user across sessions
  const [view, setView] = useState(DEFAULT_VIEW);
  const loaded = useRef(false);
  useEffect(() => {
    api.get("/views/testcases").then((r) => {
      if (r.data?.state) {
        const s = r.data.state;
        // Normalize unknown/legacy sentinel values so a bad saved view can't blank the list
        const filters = {};
        for (const k of Object.keys(DEFAULT_VIEW.filters)) {
          const v = s.filters?.[k];
          filters[k] = typeof v === "string" && v && v !== "*" ? v : ALL;
        }
        setView({ filters, cols: { ...DEFAULT_VIEW.cols, ...(s.cols || {}) } });
      }
    }).finally(() => { loaded.current = true; });
  }, []);
  const updateView = (v) => { setView(v); if (loaded.current) api.put("/views/testcases", { state: v }).catch(() => {}); };
  const setFilter = (k, val) => updateView({ ...view, filters: { ...view.filters, [k]: val } });
  const toggleCol = (k) => updateView({ ...view, cols: { ...view.cols, [k]: !view.cols[k] } });
  const activeFilters = Object.values(view.filters).filter((v) => v !== ALL).length;

  const openNew = () => { setF({ status: "Draft", criticality: 3, difficulty: 2, test_type: "Single Prompt", prompts: [{ turn: 1, text: "" }], expected_behaviors: [] }); setOpen(true); };
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const setPrompt = (i, v) => setF((s) => { const p = [...s.prompts]; p[i] = { ...p[i], text: v }; return { ...s, prompts: p }; });
  const addPrompt = () => setF((s) => ({ ...s, prompts: [...s.prompts, { turn: s.prompts.length + 1, text: "" }] }));
  const rmPrompt = (i) => setF((s) => ({ ...s, prompts: s.prompts.filter((_, x) => x !== i).map((p, x) => ({ ...p, turn: x + 1 })) }));
  const addEB = () => setF((s) => ({ ...s, expected_behaviors: [...s.expected_behaviors, { text: "", status: "Not Met" }] }));
  const setEB = (i, v) => setF((s) => { const e = [...s.expected_behaviors]; e[i] = { ...e[i], text: v }; return { ...s, expected_behaviors: e }; });

  const submit = () => save.mutate(f, { onSuccess: (r) => { setOpen(false); toast.success("Test case created"); nav(`/testcases/${r.id}`); } });

  const rows = data.filter((t) => {
    if (q && !((t.name || "").toLowerCase().includes(q) || (t.municipality_name || "").toLowerCase().includes(q))) return false;
    const fl = view.filters;
    if (fl.status !== ALL && t.status !== fl.status) return false;
    if (fl.category !== ALL && t.category !== fl.category) return false;
    if (fl.criticality !== ALL && String(t.criticality) !== fl.criticality) return false;
    if (fl.project_id !== ALL && t.project_id !== fl.project_id) return false;
    return true;
  });

  const visibleCols = COLS.filter(([k]) => view.cols[k]);

  return (
    <div>
      <PageHeader title="Test Cases" subtitle="The central QA object — Bassett vs. benchmarks, evaluated against Gold Standards.">
        <Button data-testid="import-csv-btn" variant="outline" onClick={() => setImportOpen(true)}><Upload size={15} className="mr-1" /> Import CSV</Button>
        <Button data-testid="add-testcase-btn" onClick={openNew} className="bg-[var(--orange)] hover:bg-[var(--orange-600)]"><Plus size={16} className="mr-1" /> New Test Case</Button>
      </PageHeader>
      <ImportCsvModal open={importOpen} onOpenChange={setImportOpen} />

      <div className="flex items-center gap-2 mb-3 flex-wrap" data-testid="tc-filter-bar">
        <SlidersHorizontal size={15} className="text-muted-foreground" />
        <Select value={view.filters.status} onValueChange={(v) => setFilter("status", v)}>
          <SelectTrigger className="h-8 w-40 text-xs" data-testid="filter-status"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={ALL}>All statuses</SelectItem>{(config?.test_statuses || []).map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={view.filters.category} onValueChange={(v) => setFilter("category", v)}>
          <SelectTrigger className="h-8 w-48 text-xs" data-testid="filter-category"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={ALL}>All categories</SelectItem>{(config?.categories || []).map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={view.filters.criticality} onValueChange={(v) => setFilter("criticality", v)}>
          <SelectTrigger className="h-8 w-36 text-xs" data-testid="filter-criticality"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={ALL}>All criticality</SelectItem>{["1", "2", "3", "4", "5"].map((c) => <SelectItem key={c} value={c}>Criticality {c}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={view.filters.project_id} onValueChange={(v) => setFilter("project_id", v)}>
          <SelectTrigger className="h-8 w-44 text-xs" data-testid="filter-project"><SelectValue /></SelectTrigger>
          <SelectContent><SelectItem value={ALL}>All projects</SelectItem>{projects.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}</SelectContent>
        </Select>
        {activeFilters > 0 && (
          <button className="text-xs text-[var(--orange)] font-semibold hover:underline flex items-center gap-1" onClick={() => updateView({ ...view, filters: DEFAULT_VIEW.filters })} data-testid="clear-filters-btn">
            <X size={12} /> Clear ({activeFilters})
          </button>
        )}
        <span className="text-xs text-muted-foreground ml-auto">{rows.length} of {data.length} tests · view saved to your account</span>
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="outline" size="sm" className="h-8 text-xs" data-testid="columns-btn"><Columns3 size={13} className="mr-1" /> Columns</Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-52">
            <div className="text-xs font-semibold text-muted-foreground uppercase mb-2">Visible columns</div>
            <div className="space-y-2">
              {COLS.map(([k, label]) => (
                <label key={k} className="flex items-center gap-2 text-sm cursor-pointer" data-testid={`col-toggle-${k}`}>
                  <Checkbox checked={!!view.cols[k]} onCheckedChange={() => toggleCol(k)} /> {label}
                </label>
              ))}
            </div>
          </PopoverContent>
        </Popover>
      </div>

      <div className="bg-card rounded-xl border overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-[var(--paper)] text-left">
            <tr>{["Test Name", ...visibleCols.map(([, l]) => l)].map((h) => <th key={h} className="px-4 py-3 font-semibold text-xs uppercase tracking-wide text-muted-foreground">{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id} data-testid="testcase-row" className="border-t hover:bg-[var(--paper)] cursor-pointer" onClick={() => nav(`/testcases/${t.id}`)}>
                <td className="px-4 py-3 font-semibold text-[var(--navy)]">{t.name}</td>
                {view.cols.project && <td className="px-4 py-3 text-muted-foreground">{t.project_name || "—"}</td>}
                {view.cols.municipality && <td className="px-4 py-3">{t.municipality_name || "—"}</td>}
                {view.cols.category && <td className="px-4 py-3 text-xs">{t.category || "—"}</td>}
                {view.cols.crit && <td className="px-4 py-3"><CritBadge value={t.criticality} /></td>}
                {view.cols.status && <td className="px-4 py-3 text-xs">{t.status}</td>}
                {view.cols.result && <td className="px-4 py-3"><ResultBadge value={t.bassett_result} /></td>}
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={visibleCols.length + 1} className="px-4 py-8 text-center text-sm text-muted-foreground">No test cases match the current filters.</td></tr>}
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
            <div className="col-span-2"><Field label="Test Purpose"><Textarea value={f.purpose || ""} onChange={(e) => set("purpose", e.target.value)} rows={2} placeholder="Why this test exists — what capability it probes" /></Field></div>

            <div className="col-span-2">
              <div className="flex items-center justify-between mb-2"><span className="text-xs font-semibold text-muted-foreground">EXPECTED BEHAVIORS (separate, reorderable)</span><Button type="button" size="sm" variant="outline" onClick={addEB} data-testid="add-behavior-btn"><Plus size={14} /></Button></div>
              {(f.expected_behaviors || []).map((eb, i) => (
                <div key={i} className="flex gap-1.5 mb-2 items-center">
                  <div className="flex flex-col gap-0.5">
                    <button type="button" disabled={i === 0} className="text-muted-foreground hover:text-[var(--navy)] disabled:opacity-20 text-[10px] leading-none" onClick={() => setF((s) => { const e = [...s.expected_behaviors]; [e[i - 1], e[i]] = [e[i], e[i - 1]]; return { ...s, expected_behaviors: e }; })} data-testid={`eb-up-${i}`}>▲</button>
                    <button type="button" disabled={i === (f.expected_behaviors.length - 1)} className="text-muted-foreground hover:text-[var(--navy)] disabled:opacity-20 text-[10px] leading-none" onClick={() => setF((s) => { const e = [...s.expected_behaviors]; [e[i + 1], e[i]] = [e[i], e[i + 1]]; return { ...s, expected_behaviors: e }; })} data-testid={`eb-down-${i}`}>▼</button>
                  </div>
                  <Input value={eb.text} placeholder="e.g. Cite NYC ZR §32-00" onChange={(e) => setEB(i, e.target.value)} data-testid={`eb-text-${i}`} />
                  <Button type="button" size="icon" variant="ghost" onClick={() => setF((s) => ({ ...s, expected_behaviors: s.expected_behaviors.filter((_, x) => x !== i) }))}><X size={14} /></Button>
                </div>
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
