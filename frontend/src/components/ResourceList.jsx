import { useState } from "react";
import { useCollection, useSave, useDelete, useConfig } from "../lib/hooks";
import { useAuth } from "../lib/auth";
import { PageHeader } from "./shared";
import { FormModal, Field, SelectOrAdd, ListSelect, DimSelect } from "./forms";
import { Attachments } from "./Attachments";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";

// schema field: {key,label,type,options,collection,labelFn,addFields,render,col}
export default function ResourceList({ title, subtitle, collection, columns, fields, initial = {}, rowLink, attachable, singular }) {
  const { data = [] } = useCollection(collection);
  const { data: config } = useConfig();
  const { user } = useAuth();
  const save = useSave(collection);
  const del = useDelete(collection);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(initial);

  const openNew = () => { setForm(initial); setOpen(true); };
  const openEdit = (row) => { setForm(row); setOpen(true); };
  const submit = () => {
    save.mutate(form, { onSuccess: () => { setOpen(false); toast.success("Saved"); } });
  };
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <div>
      <PageHeader title={title} subtitle={subtitle}>
        <Button data-testid={`add-${collection}-btn`} onClick={openNew} className="bg-[var(--orange)] hover:bg-[var(--orange-600)]"><Plus size={16} className="mr-1" /> New</Button>
      </PageHeader>
      <div className="bg-card rounded-xl border overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-[var(--paper)] text-left">
            <tr>{columns.map((c) => <th key={c.key} className="px-4 py-3 font-semibold text-xs uppercase tracking-wide text-muted-foreground">{c.label}</th>)}
              <th className="px-4 py-3 w-20"></th></tr>
          </thead>
          <tbody>
            {data.length === 0 && <tr><td colSpan={columns.length + 1} className="px-4 py-8 text-center text-muted-foreground">No records yet.</td></tr>}
            {data.map((row) => (
              <tr key={row.id} data-testid={`${collection}-row`} className="border-t hover:bg-[var(--paper)] cursor-pointer" onClick={() => rowLink ? rowLink(row) : openEdit(row)}>
                {columns.map((c) => <td key={c.key} className="px-4 py-3">{c.render ? c.render(row) : (row[c.key] ?? "—")}</td>)}
                <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                  <div className="flex gap-1">
                    <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => openEdit(row)}><Pencil size={13} /></Button>
                    <Button size="icon" variant="ghost" className="h-7 w-7 text-destructive" onClick={() => { if (confirm("Delete this record?")) del.mutate(row.id); }}><Trash2 size={13} /></Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <FormModal open={open} onOpenChange={setOpen} title={form.id ? `Edit ${singular || title}` : `New ${singular || title}`} onSubmit={submit} wide>
        <div className="grid grid-cols-2 gap-4">
          {fields.map((f) => (
            <div key={f.key} className={f.col === 2 ? "col-span-2" : ""}>
              <Field label={f.label}>
                {f.type === "textarea" ? (
                  <Textarea value={form[f.key] || ""} onChange={(e) => set(f.key, e.target.value)} rows={3} />
                ) : f.type === "select" ? (
                  <ListSelect options={f.options || config?.[f.configKey] || []} value={form[f.key]} onChange={(v) => set(f.key, v)} placeholder={f.label} testid={`field-${f.key}`} />
                ) : f.type === "dim" ? (
                  <DimSelect config={config} keyName={f.configKey} value={form[f.key]} onChange={(v) => set(f.key, v)} testid={`field-${f.key}`} />
                ) : f.type === "relation" ? (
                  <SelectOrAdd collection={f.collection} labelFn={f.labelFn} value={form[f.key]} onChange={(v) => set(f.key, v)} placeholder={`Select ${f.label}`} addFields={f.addFields} testid={`field-${f.key}`} />
                ) : (
                  <Input type={f.type || "text"} value={form[f.key] || ""} onChange={(e) => set(f.key, e.target.value)} data-testid={`field-${f.key}`} />
                )}
              </Field>
            </div>
          ))}
        </div>
        {attachable && form.id && (
          <div className="border-t pt-4 mt-2">
            <Attachments entityType={attachable} entityId={form.id} canWrite={user && user.role !== "viewer"} />
          </div>
        )}
      </FormModal>
    </div>
  );
}
