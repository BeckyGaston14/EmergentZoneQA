import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { PageHeader } from "../components/shared";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { FormModal, Field, ListSelect } from "../components/forms";
import { ChevronLeft, ChevronRight, Plus, X } from "lucide-react";
import { toast } from "sonner";

const TYPE_STYLE = {
  release: { bg: "#f47b20", label: "Release" },
  regression: { bg: "#0ea5e9", label: "Regression Run" },
  deadline: { bg: "#dc2626", label: "Deadline" },
  project_start: { bg: "#2f3f96", label: "Project Kickoff" },
  milestone: { bg: "#16a34a", label: "Milestone" },
};
const ADD_TYPES = [["regression", "Regression Run"], ["deadline", "Deadline"], ["release", "Release"], ["milestone", "Milestone"]];

const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export default function CalendarPage() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const canWrite = user && user.role !== "viewer";
  const { data: events = [] } = useQuery({ queryKey: ["calendar"], queryFn: async () => (await api.get("/calendar/all-events")).data });
  const [month, setMonth] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [addModal, setAddModal] = useState(null);

  const byDate = {};
  events.forEach((e) => { byDate[e.date] = byDate[e.date] || []; byDate[e.date].push(e); });

  // build 6-week grid
  const first = new Date(month);
  const start = new Date(first);
  start.setDate(1 - first.getDay());
  const cells = Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
  const todayStr = fmt(new Date());
  const monthLabel = month.toLocaleDateString(undefined, { month: "long", year: "numeric" });

  const del = async (e) => { await api.delete(`/calendar_events/${e.id}`); toast.success("Event removed"); qc.invalidateQueries({ queryKey: ["calendar"] }); };
  const upcoming = events.filter((e) => e.date >= todayStr).slice(0, 8);

  return (
    <div>
      <PageHeader title="Testing Calendar" subtitle="Project deadlines, Bassett releases and scheduled regression runs.">
        {canWrite && <Button className="bg-[var(--orange)] hover:bg-[var(--orange-600)]" onClick={() => setAddModal({ date: fmt(new Date()), event_type: "regression", title: "", notes: "" })} data-testid="add-event-btn"><Plus size={15} className="mr-1" /> Schedule Event</Button>}
      </PageHeader>

      <div className="grid lg:grid-cols-4 gap-4">
        <div className="lg:col-span-3 bg-card border rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b">
            <button className="p-1.5 rounded-lg hover:bg-[var(--paper)]" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() - 1, 1))} data-testid="cal-prev"><ChevronLeft size={17} /></button>
            <div className="font-display font-bold text-[var(--navy)]" data-testid="cal-month-label">{monthLabel}</div>
            <button className="p-1.5 rounded-lg hover:bg-[var(--paper)]" onClick={() => setMonth(new Date(month.getFullYear(), month.getMonth() + 1, 1))} data-testid="cal-next"><ChevronRight size={17} /></button>
          </div>
          <div className="grid grid-cols-7 border-b bg-[var(--paper)]">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <div key={d} className="px-2 py-1.5 text-[10px] font-bold uppercase text-muted-foreground text-center">{d}</div>)}
          </div>
          <div className="grid grid-cols-7" data-testid="calendar-grid">
            {cells.map((d, i) => {
              const ds = fmt(d);
              const inMonth = d.getMonth() === month.getMonth();
              const evs = byDate[ds] || [];
              return (
                <div key={i} className={`min-h-[92px] border-b border-r p-1.5 ${inMonth ? "" : "bg-[var(--paper)]/60"} ${ds === todayStr ? "bg-orange-50" : ""} ${canWrite ? "cursor-pointer hover:bg-[var(--paper)]" : ""}`}
                  onClick={() => canWrite && setAddModal({ date: ds, event_type: "regression", title: "", notes: "" })}>
                  <div className={`text-[11px] font-semibold mb-1 ${inMonth ? "text-[var(--navy)]" : "text-muted-foreground/50"} ${ds === todayStr ? "text-[var(--orange)]" : ""}`}>{d.getDate()}</div>
                  <div className="space-y-1">
                    {evs.slice(0, 3).map((e) => (
                      <div key={e.id} className="group flex items-center gap-1 text-[10px] font-medium text-white rounded px-1 py-0.5 leading-tight"
                        style={{ background: (TYPE_STYLE[e.type] || TYPE_STYLE.milestone).bg }} title={`${e.label}${e.detail ? " · " + e.detail : ""}`}
                        onClick={(ev) => ev.stopPropagation()} data-testid="cal-event">
                        <span className="truncate flex-1">{e.label}</span>
                        {!e.readonly && canWrite && <button className="opacity-0 group-hover:opacity-100 shrink-0" onClick={() => del(e)} data-testid={`del-event-${e.id}`}><X size={10} /></button>}
                      </div>
                    ))}
                    {evs.length > 3 && <div className="text-[9px] text-muted-foreground">+{evs.length - 3} more</div>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="space-y-4">
          <div className="bg-card border rounded-xl p-4">
            <h3 className="font-semibold font-display text-[var(--navy)] text-sm mb-2">Legend</h3>
            <div className="space-y-1.5">
              {Object.entries(TYPE_STYLE).map(([k, v]) => (
                <div key={k} className="flex items-center gap-2 text-xs"><span className="h-3 w-3 rounded" style={{ background: v.bg }} />{v.label}</div>
              ))}
            </div>
          </div>
          <div className="bg-card border rounded-xl p-4" data-testid="upcoming-events">
            <h3 className="font-semibold font-display text-[var(--navy)] text-sm mb-2">Upcoming</h3>
            {upcoming.length === 0 && <p className="text-xs text-muted-foreground">Nothing scheduled ahead — click a day to schedule a regression run or deadline.</p>}
            <div className="space-y-2">
              {upcoming.map((e) => (
                <div key={e.id} className="flex gap-2 text-xs">
                  <span className="h-2 w-2 rounded-full mt-1 shrink-0" style={{ background: (TYPE_STYLE[e.type] || TYPE_STYLE.milestone).bg }} />
                  <div><div className="font-medium text-[var(--navy)]">{e.label}</div><div className="text-muted-foreground">{e.date}{e.detail ? ` · ${e.detail}` : ""}</div></div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {addModal && <AddEventModal data={addModal} setData={setAddModal} onDone={() => qc.invalidateQueries({ queryKey: ["calendar"] })} />}
    </div>
  );
}

function AddEventModal({ data, setData, onDone }) {
  const set = (k, v) => setData({ ...data, [k]: v });
  const save = async () => {
    if (!data.title.trim()) return toast.error("Title required");
    await api.post("/calendar_events", { title: data.title, date: data.date, event_type: data.event_type, notes: data.notes });
    toast.success("Event scheduled"); setData(null); onDone();
  };
  return (
    <FormModal open onOpenChange={() => setData(null)} title="Schedule Event" onSubmit={save} submitLabel="Schedule">
      <Field label="Title"><Input value={data.title} onChange={(e) => set("title", e.target.value)} placeholder="e.g. v2.0 regression run" data-testid="event-title" /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date"><Input type="date" value={data.date} onChange={(e) => set("date", e.target.value)} data-testid="event-date" /></Field>
        <Field label="Type"><ListSelect options={ADD_TYPES.map(([k]) => k)} value={data.event_type} onChange={(v) => set("event_type", v)} testid="event-type" /></Field>
      </div>
      <Field label="Notes"><Textarea rows={2} value={data.notes} onChange={(e) => set("notes", e.target.value)} /></Field>
    </FormModal>
  );
}
