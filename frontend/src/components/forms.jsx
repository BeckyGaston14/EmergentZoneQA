import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "./ui/dialog";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Textarea } from "./ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";
import { Plus } from "lucide-react";
import { api } from "../lib/api";
import { useQueryClient } from "@tanstack/react-query";

export function Field({ label, children }) {
  return <div className="space-y-1.5"><Label className="text-xs font-semibold text-muted-foreground">{label}</Label>{children}</div>;
}

// Searchable select with inline "Add new" for relational records
export function SelectOrAdd({ collection, valueField = "id", labelFn, value, onChange, placeholder, addFields, testid }) {
  const qc = useQueryClient();
  const [items, setItems] = useState([]);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({});

  const load = () => api.get(`/${collection}`).then((r) => setItems(r.data));
  useEffect(() => { load(); }, [collection]);

  const create = async () => {
    const { data } = await api.post(`/${collection}`, form);
    await load(); qc.invalidateQueries();
    onChange(data[valueField]);
    setAdding(false); setForm({});
  };

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <Select value={value || ""} onValueChange={onChange}>
          <SelectTrigger data-testid={testid} className="flex-1"><SelectValue placeholder={placeholder} /></SelectTrigger>
          <SelectContent>
            {items.map((it) => <SelectItem key={it[valueField]} value={it[valueField]}>{labelFn(it)}</SelectItem>)}
          </SelectContent>
        </Select>
        {addFields && (
          <Button type="button" variant="outline" size="icon" onClick={() => setAdding(!adding)} title="Add new">
            <Plus size={16} />
          </Button>
        )}
      </div>
      {adding && (
        <div className="rounded-lg border bg-[var(--paper)] p-3 space-y-2">
          {addFields.map((f) => (
            <Input key={f.key} placeholder={f.label} value={form[f.key] || ""}
              onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} className="h-8 text-sm" />
          ))}
          <div className="flex gap-2">
            <Button type="button" size="sm" onClick={create}>Add</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function FormModal({ open, onOpenChange, title, children, onSubmit, submitLabel = "Save", wide }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={wide ? "max-w-2xl max-h-[90vh] overflow-y-auto" : "max-h-[90vh] overflow-y-auto"}>
        <DialogHeader><DialogTitle className="font-display text-[var(--navy)]">{title}</DialogTitle></DialogHeader>
        <div className="space-y-4 py-2">{children}</div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button data-testid="modal-submit-btn" onClick={onSubmit} className="bg-[var(--orange)] hover:bg-[var(--orange-600)]">{submitLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function DimSelect({ config, keyName, value, onChange, testid }) {
  const map = config?.[keyName] || {};
  return (
    <Select value={String(value || "")} onValueChange={(v) => onChange(Number(v))}>
      <SelectTrigger data-testid={testid}><SelectValue placeholder="Select" /></SelectTrigger>
      <SelectContent>
        {Object.entries(map).map(([k, v]) => <SelectItem key={k} value={k}>{k} — {v}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

export function ListSelect({ options, value, onChange, placeholder, testid }) {
  return (
    <Select value={value || ""} onValueChange={onChange}>
      <SelectTrigger data-testid={testid}><SelectValue placeholder={placeholder} /></SelectTrigger>
      <SelectContent>{(options || []).map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
    </Select>
  );
}
