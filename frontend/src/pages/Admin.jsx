import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useConfig } from "../lib/hooks";
import { useAuth } from "../lib/auth";
import { PageHeader } from "../components/shared";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "../components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { toast } from "sonner";
import { Plus, X, Plug } from "lucide-react";

const ROLES = ["admin", "qa_manager", "tester", "developer", "viewer"];

const LOOKUPS = [
  ["categories", "Test Categories"], ["test_types", "Test Types"], ["failure_modes", "Failure Modes"],
  ["root_causes", "Root Causes"], ["test_statuses", "Test Statuses"], ["finding_statuses", "Finding Statuses"],
  ["pass_results", "Pass / Fail Results"], ["environments", "Environments"], ["demo_statuses", "Demo Statuses"],
  ["finding_types", "Finding Types"],
];

export default function Admin() {
  const { data: config, refetch } = useConfig();
  const { user: me } = useAuth();
  const { data: users = [], refetch: refetchUsers } = useQuery({ queryKey: ["users"], queryFn: async () => (await api.get("/users")).data });
  const { data: models = [] } = useQuery({ queryKey: ["models"], queryFn: async () => (await api.get("/models")).data });
  const { data: versions = [] } = useQuery({ queryKey: ["versions"], queryFn: async () => (await api.get("/versions")).data });
  const [newItem, setNewItem] = useState({});
  const [integ, setInteg] = useState(null);

  const saveList = async (key, list) => { await api.put("/config", { [key]: list }); toast.success("Saved"); refetch(); };
  const addItem = (key) => { const v = (newItem[key] || "").trim(); if (!v) return; saveList(key, [...(config[key] || []), v]); setNewItem({ ...newItem, [key]: "" }); };
  const rmItem = (key, v) => saveList(key, config[key].filter((x) => x !== v));

  const changeRole = async (id, role) => {
    try { await api.put(`/users/${id}/role`, { role }); toast.success("Role updated"); refetchUsers(); }
    catch (e) { toast.error(e.response?.data?.detail || "Failed to update role"); }
  };

  const saveIntegrations = async () => {
    await api.put("/config", { integrations: integ });
    toast.success("Integration settings saved");
    setInteg(null); refetch();
  };

  if (!config) return <div className="text-muted-foreground">Loading…</div>;
  const cfgInteg = integ || config.integrations || {};

  return (
    <div>
      <PageHeader title="Administration" subtitle="Configurable lookups, scoring, users, models & Bassett versions." />
      <Tabs defaultValue="lookups">
        <TabsList><TabsTrigger value="lookups">Lookups</TabsTrigger><TabsTrigger value="dimensions">Scoring Dimensions</TabsTrigger><TabsTrigger value="models">Models</TabsTrigger><TabsTrigger value="versions">Bassett Versions</TabsTrigger><TabsTrigger value="users">Users & Roles</TabsTrigger><TabsTrigger value="integrations" data-testid="tab-integrations">Integrations</TabsTrigger></TabsList>

        <TabsContent value="lookups">
          <div className="grid md:grid-cols-2 gap-4">
            {LOOKUPS.map(([key, label]) => (
              <div key={key} className="bg-card border rounded-xl p-4">
                <h3 className="font-semibold font-display text-[var(--navy)] mb-2 text-sm">{label}</h3>
                <div className="flex flex-wrap gap-1.5 mb-2">
                  {(config[key] || []).map((v) => (
                    <span key={v} className="text-xs bg-[var(--paper)] border rounded-full pl-2.5 pr-1 py-0.5 flex items-center gap-1">{v}<button onClick={() => rmItem(key, v)} className="hover:text-destructive"><X size={12} /></button></span>
                  ))}
                </div>
                <div className="flex gap-2"><Input className="h-8 text-sm" placeholder="Add…" value={newItem[key] || ""} onChange={(e) => setNewItem({ ...newItem, [key]: e.target.value })} onKeyDown={(e) => e.key === "Enter" && addItem(key)} /><Button size="sm" onClick={() => addItem(key)}><Plus size={14} /></Button></div>
              </div>
            ))}
          </div>
        </TabsContent>

        <TabsContent value="dimensions">
          <div className="bg-card border rounded-xl p-5">
            <h3 className="font-semibold font-display text-[var(--navy)] mb-3">Evaluation Dimensions & Weights</h3>
            <table className="w-full text-sm">
              <thead className="text-left text-xs uppercase text-muted-foreground"><tr><th className="py-2">Dimension</th><th>Key</th><th>Weight</th></tr></thead>
              <tbody>{(config.eval_dimensions || []).map((d, i) => (
                <tr key={d.key} className="border-t"><td className="py-2">{d.label}</td><td className="text-muted-foreground">{d.key}</td>
                  <td><Input type="number" className="h-8 w-20" value={d.weight} onChange={(e) => { const dims = [...config.eval_dimensions]; dims[i] = { ...d, weight: Number(e.target.value) }; api.put("/config", { eval_dimensions: dims }).then(() => refetch()); }} /></td></tr>
              ))}</tbody>
            </table>
            <p className="text-xs text-muted-foreground mt-3">Weights feed the Weighted Reward Score; raw component scores are always preserved.</p>
          </div>
        </TabsContent>

        <TabsContent value="models">
          <div className="bg-card border rounded-xl overflow-hidden"><table className="w-full text-sm">
            <thead className="bg-[var(--paper)] text-left"><tr>{["Model", "Provider", "Type", "Active"].map((h) => <th key={h} className="px-4 py-2 text-xs uppercase text-muted-foreground">{h}</th>)}</tr></thead>
            <tbody>{models.map((m) => <tr key={m.id} className="border-t"><td className="px-4 py-2 font-semibold text-[var(--navy)]">{m.name}</td><td className="px-4 py-2">{m.provider}</td><td className="px-4 py-2">{m.role_type}</td><td className="px-4 py-2">{m.active ? "Yes" : "No"}</td></tr>)}</tbody>
          </table></div>
        </TabsContent>

        <TabsContent value="versions">
          <div className="bg-card border rounded-xl overflow-hidden"><table className="w-full text-sm">
            <thead className="bg-[var(--paper)] text-left"><tr>{["Version", "Release #", "Date", "Environment", "Active"].map((h) => <th key={h} className="px-4 py-2 text-xs uppercase text-muted-foreground">{h}</th>)}</tr></thead>
            <tbody>{versions.map((v) => <tr key={v.id} className="border-t"><td className="px-4 py-2 font-semibold text-[var(--navy)]">{v.name}</td><td className="px-4 py-2">{v.release_number}</td><td className="px-4 py-2">{v.release_date}</td><td className="px-4 py-2">{v.environment}</td><td className="px-4 py-2">{v.active ? "Yes" : "No"}</td></tr>)}</tbody>
          </table></div>
        </TabsContent>

        <TabsContent value="users">
          <div className="bg-card border rounded-xl overflow-hidden"><table className="w-full text-sm">
            <thead className="bg-[var(--paper)] text-left"><tr>{["Name", "Email", "Sign-in", "Role"].map((h) => <th key={h} className="px-4 py-2 text-xs uppercase text-muted-foreground">{h}</th>)}</tr></thead>
            <tbody>{users.map((u) => (
              <tr key={u.id} className="border-t">
                <td className="px-4 py-2 font-semibold text-[var(--navy)]">{u.name}</td>
                <td className="px-4 py-2">{u.email}</td>
                <td className="px-4 py-2 text-xs text-muted-foreground">{u.auth_provider === "google" ? "Google" : "Email"}</td>
                <td className="px-4 py-2">
                  {me?.role === "admin" ? (
                    <Select value={u.role} onValueChange={(v) => changeRole(u.id, v)}>
                      <SelectTrigger className="h-8 w-40 text-xs capitalize" data-testid={`role-select-${u.email}`}><SelectValue /></SelectTrigger>
                      <SelectContent>{ROLES.map((r) => <SelectItem key={r} value={r} className="capitalize">{r.replace("_", " ")}</SelectItem>)}</SelectContent>
                    </Select>
                  ) : <span className="capitalize">{u.role.replace("_", " ")}</span>}
                </td>
              </tr>
            ))}</tbody>
          </table></div>
          <p className="text-xs text-muted-foreground mt-2">New Google sign-ins start as <b>Viewer</b> (read-only) until an admin upgrades them here.</p>
        </TabsContent>

        <TabsContent value="integrations">
          <div className="grid md:grid-cols-2 gap-4">
            <div className="bg-card border rounded-xl p-5 space-y-4">
              <h3 className="font-semibold font-display text-[var(--navy)] flex items-center gap-2"><Plug size={16} /> Bassett API (live runs)</h3>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-muted-foreground">API Endpoint URL</Label>
                <Input data-testid="bassett-url-input" value={cfgInteg.bassett_api_url || ""} onChange={(e) => setInteg({ ...cfgInteg, bassett_api_url: e.target.value })} placeholder="https://api.zoneomics.com/v2/ask" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-muted-foreground">API Key {config.integrations?.bassett_api_key_set && <span className="text-green-700">· configured</span>}</Label>
                <Input data-testid="bassett-key-input" type="password" value={cfgInteg.bassett_api_key || ""} onChange={(e) => setInteg({ ...cfgInteg, bassett_api_key: e.target.value })} placeholder={config.integrations?.bassett_api_key_set ? "•••••••• (leave blank to keep)" : "Paste Bassett API key"} />
              </div>
            </div>
            <div className="bg-card border rounded-xl p-5 space-y-4">
              <h3 className="font-semibold font-display text-[var(--navy)]">Benchmark Models (Emergent Universal Key)</h3>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-muted-foreground">ChatGPT model</Label>
                <Input data-testid="chatgpt-model-input" value={cfgInteg.chatgpt_model || ""} onChange={(e) => setInteg({ ...cfgInteg, chatgpt_model: e.target.value })} placeholder="gpt-5.4" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-muted-foreground">Claude model</Label>
                <Input data-testid="claude-model-input" value={cfgInteg.claude_model || ""} onChange={(e) => setInteg({ ...cfgInteg, claude_model: e.target.value })} placeholder="claude-sonnet-4-6" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold text-muted-foreground">AI assist model (pre-scoring & claim extraction)</Label>
                <Input data-testid="ai-assist-model-input" value={cfgInteg.ai_assist_model || ""} onChange={(e) => setInteg({ ...cfgInteg, ai_assist_model: e.target.value })} placeholder="gpt-5.4" />
              </div>
              <p className="text-xs text-muted-foreground">ChatGPT & Claude live runs and AI assist are billed to your Emergent Universal Key balance.</p>
            </div>
          </div>
          <div className="mt-4">
            <Button data-testid="save-integrations-btn" disabled={!integ} onClick={saveIntegrations} className="bg-[var(--orange)] hover:bg-[var(--orange-600)]">Save Integration Settings</Button>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
