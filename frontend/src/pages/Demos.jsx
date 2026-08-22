import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { PageHeader } from "../components/shared";
import { Star } from "lucide-react";

export default function Demos() {
  const nav = useNavigate();
  const { data: demos = [] } = useQuery({ queryKey: ["demos"], queryFn: async () => (await api.get("/demos")).data });
  const { data: tcs = [] } = useQuery({ queryKey: ["tc-enriched"], queryFn: async () => (await api.get("/list/testcases-enriched")).data });
  const tcMap = Object.fromEntries(tcs.map((t) => [t.id, t]));

  return (
    <div>
      <PageHeader title="Demo Library" subtitle="Human-approved examples of Bassett at its strongest — curated for customer demos." />
      {demos.length === 0 && <p className="text-muted-foreground">No demo-approved tests yet.</p>}
      <div className="grid md:grid-cols-2 gap-4">
        {demos.map((d) => { const tc = tcMap[d.testcase_id]; return (
          <div key={d.id} className="bg-card border rounded-xl p-5 card-hover cursor-pointer" onClick={() => nav(`/testcases/${d.testcase_id}`)} data-testid="demo-card">
            <div className="flex items-center gap-2 mb-2 flex-wrap"><span className="accent-gradient text-white text-xs font-bold px-2 py-0.5 rounded-full flex items-center gap-1"><Star size={11} /> {d.status}</span><span className="text-xs text-muted-foreground">{d.bassett_version}</span>
              {tc?.gold_stale && <span className="text-[10px] font-bold bg-amber-100 border border-amber-400 text-amber-800 rounded-full px-2 py-0.5" data-testid="demo-stale-gold-flag" title="This demo's Gold Standard relies on stale evidence — re-verify before using with customers">⚠ GOLD REVERIFICATION REQUIRED</span>}
            </div>
            <h3 className="font-semibold font-display text-[var(--navy)]">{tc?.name || "Test"}</h3>
            <p className="text-sm text-muted-foreground mt-1">{tc?.municipality_name}</p>
            <div className="mt-3 bg-[var(--paper)] rounded-lg p-3"><span className="text-xs font-bold uppercase text-[var(--orange)]">Why this is a strong demo</span><p className="text-sm mt-1">{d.why_good}</p></div>
            <div className="text-xs text-muted-foreground mt-2">Approved by {d.approved_by}</div>
          </div>
        ); })}
      </div>
    </div>
  );
}
