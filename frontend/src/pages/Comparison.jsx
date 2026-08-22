import { useState, useEffect } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { PageHeader, CritBadge, ResultBadge, ScorePill } from "../components/shared";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../components/ui/select";
import { Button } from "../components/ui/button";
import { Flag, Trophy, TrendingDown, AlertOctagon } from "lucide-react";

const MODELS = ["Bassett", "ChatGPT", "Claude"];
const MC = { Bassett: "#f47b20", ChatGPT: "#10a37f", Claude: "#a855f7" };
const DIMS = [["accuracy", "Accuracy"], ["citation_accuracy", "Citation Quality"], ["interpretation", "Interpretation"], ["completeness", "Completeness"], ["usefulness", "Usefulness"]];

export default function Comparison() {
  const [sp, setSp] = useSearchParams();
  const nav = useNavigate();
  const tcId = sp.get("tc");
  const { data: tcs = [] } = useQuery({ queryKey: ["tc-enriched"], queryFn: async () => (await api.get("/list/testcases-enriched")).data });
  const { data } = useQuery({ queryKey: ["cmp", tcId], enabled: !!tcId, queryFn: async () => (await api.get(`/comparison/${tcId}`)).data });

  useEffect(() => { if (!tcId && tcs.length) setSp({ tc: tcs[0].id }); }, [tcs, tcId]);

  const evalFor = (m) => data?.evaluations.filter((e) => e.model === m).slice(-1)[0];
  const respFor = (m) => (data?.responses || []).filter((r) => r.model === m && !r.superseded).sort((a, b) => a.turn - b.turn);
  const bScore = evalFor("Bassett")?.overall_score;
  const bestOther = Math.max(evalFor("ChatGPT")?.overall_score || 0, evalFor("Claude")?.overall_score || 0);
  let verdict = null;
  if (bScore != null && data) {
    if (bScore > bestOther + 0.5) verdict = { t: "Bassett Wins", c: "#16a34a", icon: Trophy };
    else if (bScore < bestOther - 0.5) verdict = { t: "Bassett Underperforms", c: "#dc2626", icon: TrendingDown };
    else verdict = { t: "Comparable", c: "#f59e0b", icon: AlertOctagon };
  }

  return (
    <div>
      <PageHeader title="AI Comparison" subtitle="Side-by-side Bassett vs. ChatGPT vs. Claude, anchored to the Gold Standard.">
        <div className="w-80">
          <Select value={tcId || ""} onValueChange={(v) => setSp({ tc: v })}>
            <SelectTrigger data-testid="cmp-select"><SelectValue placeholder="Select test case" /></SelectTrigger>
            <SelectContent>{tcs.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </PageHeader>
      {tcs.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-2">
          {tcs.map((t) => <button key={t.id} onClick={() => setSp({ tc: t.id })} className={`text-xs px-3 py-1.5 rounded-full border ${tcId === t.id ? "bg-[var(--navy)] text-white border-[var(--navy)]" : "bg-card hover:border-[var(--orange)]"}`}>{t.name}</button>)}
        </div>
      )}

      {data && (
        <>
          <div className="bg-card border rounded-xl p-4 mb-4 flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-3">
              <CritBadge value={data.testcase.criticality} />
              <div>
                <div className="font-semibold font-display text-[var(--navy)]">{data.testcase.name}</div>
                <div className="text-xs text-muted-foreground">{data.municipality ? `${data.municipality.name}, ${data.municipality.state}` : ""} · {(data.testcase.prompts || [])[0]?.text}</div>
              </div>
            </div>
            {verdict && <div className="flex items-center gap-2 px-4 py-2 rounded-lg text-white font-bold font-display" style={{ background: verdict.c }} data-testid="cmp-verdict"><verdict.icon size={18} /> {verdict.t}</div>}
            <Button className="bg-[var(--orange)] hover:bg-[var(--orange-600)]" onClick={() => nav(`/testcases/${tcId}`)}><Flag size={15} className="mr-1" /> Open Test / Create Finding</Button>
          </div>

          {data.gold_standard && (
            <div className={`rounded-xl p-4 mb-4 ${data.gold_stale ? "bg-[var(--navy)] text-white border-2 border-amber-400" : "bg-[var(--navy)] text-white"}`}>
              <div className="text-xs font-bold uppercase tracking-wide text-[var(--orange)] mb-1" data-testid="cmp-gold-label">
                {data.gold_stale ? "Gold Standard — Approved Historically, Reverification Required" : "Gold Standard (authoritative)"}
              </div>
              {data.gold_stale && (
                <div className="text-xs bg-amber-400/20 border border-amber-400/60 text-amber-200 rounded-lg px-2.5 py-1.5 mb-2" data-testid="cmp-gold-stale-warning">
                  ⚠ Supporting evidence is stale ({(data.gold_stale_evidence || []).join("; ")}) — this answer's authority is under review against the current ordinance.
                </div>
              )}
              <p className="text-sm prose-response">{data.gold_standard.answer}</p>
            </div>
          )}

          <div className="grid lg:grid-cols-3 gap-4">
            {MODELS.map((m) => { const ev = evalFor(m); const win = ev && ev.overall_score >= (bScore || 0) && ev.overall_score === Math.max(...MODELS.map((x) => evalFor(x)?.overall_score || 0)); return (
              <div key={m} className="bg-card border rounded-xl overflow-hidden flex flex-col" style={{ borderColor: win ? MC[m] : undefined, borderWidth: win ? 2 : 1 }}>
                <div className="px-4 py-2.5 text-white font-semibold font-display flex items-center justify-between" style={{ background: MC[m] }}>
                  <span>{m}{m === "Bassett" && " ★"}</span>{ev && <ScorePill score={ev.overall_score} />}
                </div>
                <div className="p-4 space-y-3 flex-1">
                  {respFor(m).length === 0 && <p className="text-sm text-muted-foreground">No response.</p>}
                  {respFor(m).map((r) => (
                    <div key={r.id}>
                      <div className="text-[10px] font-bold text-muted-foreground uppercase flex gap-2 flex-wrap items-center">
                        <span>Turn {r.turn} · Latest run</span>
                        {r.model_version && <span className="normal-case font-semibold text-[var(--navy)]">{r.model_version}</span>}
                        {r.capture_method && <span className="normal-case">{r.capture_method === "live_api" ? "Live API" : "Manual"}</span>}
                        {r.created_at && <span className="normal-case">{new Date(r.created_at).toLocaleDateString()}</span>}
                      </div>
                      <p className="text-sm prose-response">{r.response}</p>{r.citations && <div className="mt-1 text-xs bg-[var(--paper)] rounded px-2 py-1"><b>Cite:</b> {r.citations}</div>}</div>
                  ))}
                </div>
                {ev && (
                  <div className="border-t p-3 space-y-1.5">
                    <div className="flex justify-between items-center mb-1"><ResultBadge value={ev.final_result} /></div>
                    {DIMS.map(([k, l]) => (
                      <div key={k} className="flex items-center justify-between text-xs"><span className="text-muted-foreground">{l}</span>
                        <div className="flex items-center gap-2 w-32"><div className="h-1.5 flex-1 bg-[var(--paper)] rounded"><div className="h-1.5 rounded" style={{ width: `${(ev.scores[k] || 0) * 10}%`, background: MC[m] }} /></div><span className="w-6 text-right font-semibold">{ev.scores[k] ?? "—"}</span></div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ); })}
          </div>
        </>
      )}
    </div>
  );
}
