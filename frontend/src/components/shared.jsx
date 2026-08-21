import { CRIT_COLORS, RESULT_COLORS } from "../lib/api";
import { cn } from "../lib/utils";

export function CritBadge({ value }) {
  if (!value) return <span className="text-muted-foreground text-xs">—</span>;
  return (
    <span data-testid={`crit-badge-${value}`} className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold text-white"
      style={{ background: CRIT_COLORS[value] }} title={`Criticality ${value}`}>
      C{value}
    </span>
  );
}

export function ResultBadge({ value }) {
  if (!value) return <span className="text-muted-foreground text-xs">Not Evaluated</span>;
  return (
    <span className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold text-white whitespace-nowrap"
      style={{ background: RESULT_COLORS[value] || "#64748b" }}>
      {value}
    </span>
  );
}

export function ScorePill({ score }) {
  const s = Number(score) || 0;
  const c = s >= 7.5 ? "#16a34a" : s >= 5 ? "#f59e0b" : "#dc2626";
  return <span className="inline-flex items-center justify-center rounded-md px-2 py-0.5 text-sm font-bold text-white min-w-[42px]" style={{ background: c }}>{s.toFixed(1)}</span>;
}

export function StatCard({ label, value, accent, icon: Icon, sub, testid, onClick, title }) {
  return (
    <div data-testid={testid} onClick={onClick} title={title}
      className={cn("bg-card rounded-xl border p-4 card-hover", onClick && "cursor-pointer")}>
      <div className="flex items-start justify-between">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</div>
          <div className="mt-2 text-3xl font-bold font-display" style={{ color: accent || "var(--navy)" }}>{value}</div>
          {sub && <div className="mt-1 text-xs text-muted-foreground">{sub}</div>}
        </div>
        {Icon && <div className="rounded-lg p-2" style={{ background: (accent || "#16215a") + "18" }}><Icon size={18} style={{ color: accent || "#16215a" }} /></div>}
      </div>
    </div>
  );
}

export function Section({ title, children, action }) {
  return (
    <div className="bg-card rounded-xl border p-5">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-base font-semibold font-display text-[var(--navy)]">{title}</h3>
        {action}
      </div>
      {children}
    </div>
  );
}

export function PageHeader({ title, subtitle, children }) {
  return (
    <div className="flex items-end justify-between mb-6 flex-wrap gap-3">
      <div>
        <h1 className="text-2xl font-bold font-display text-[var(--navy)]">{title}</h1>
        {subtitle && <p className="text-sm text-muted-foreground mt-1">{subtitle}</p>}
      </div>
      <div className="flex items-center gap-2">{children}</div>
    </div>
  );
}
