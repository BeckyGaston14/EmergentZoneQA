import { NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import {
  LayoutDashboard, FolderKanban, FlaskConical, Building2, MapPin, Columns3,
  Flag, RefreshCw, FileText, Star, BarChart3, Settings, LogOut, ShieldCheck, Search, Trophy, Rocket, Briefcase,
  Swords, Grid3X3,
} from "lucide-react";
import { Input } from "./ui/input";
import { useState } from "react";

const SECTIONS = [
  {
    label: "Work",
    items: [
      { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
      { to: "/projects", label: "Testing Projects", icon: FolderKanban, count: "active_projects" },
      { to: "/testcases", label: "Test Cases", icon: FlaskConical, count: "total_tests" },
      { to: "/findings", label: "Findings", icon: Flag, count: "open_findings" },
    ],
  },
  {
    label: "Releases",
    items: [
      { to: "/regression", label: "Regression Testing", icon: RefreshCw },
      { to: "/release", label: "Release Readiness", icon: Rocket },
    ],
  },
  {
    label: "Analytics",
    items: [
      { to: "/performance", label: "Bassett Performance", icon: Trophy },
      { to: "/comparison", label: "AI Comparison", icon: Columns3 },
      { to: "/insights", label: "Competitive Insights", icon: Swords },
      { to: "/coverage", label: "Test Coverage", icon: Grid3X3 },
      { to: "/executive", label: "Executive Summary", icon: Briefcase },
      { to: "/reports", label: "Reports", icon: BarChart3 },
    ],
  },
  {
    label: "Reference Data",
    items: [
      { to: "/municipalities", label: "Municipalities", icon: Building2 },
      { to: "/properties", label: "Properties", icon: MapPin },
      { to: "/evidence", label: "Ordinance Evidence", icon: FileText },
      { to: "/demos", label: "Demo Library", icon: Star, count: "demo_approved" },
    ],
  },
  {
    label: "System",
    items: [
      { to: "/admin", label: "Administration", icon: Settings },
      { to: "/integrity", label: "Data Integrity", icon: ShieldCheck, adminOnly: true },
    ],
  },
];

const ROLE_LABEL = { admin: "Administrator", qa_manager: "QA Manager", tester: "Tester", developer: "Developer", viewer: "Viewer" };

export default function Layout({ children }) {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const [q, setQ] = useState("");
  const { data: stats } = useQuery({ queryKey: ["stats"], queryFn: async () => (await api.get("/dashboard/stats")).data, staleTime: 30000 });

  return (
    <div className="min-h-screen flex bg-[var(--paper)]">
      <aside className="w-64 shrink-0 brand-gradient text-white flex flex-col fixed h-screen">
        <div className="px-5 py-5 flex items-center gap-2 border-b border-white/10">
          <div className="accent-gradient h-9 w-9 rounded-lg flex items-center justify-center font-bold font-display shrink-0">Z</div>
          <div>
            <div className="font-display font-bold text-[15px] leading-none">ZoneQA</div>
            <div className="text-[10px] text-white/60 tracking-wide mt-0.5">BASSETT TESTING</div>
          </div>
        </div>
        <nav className="flex-1 overflow-y-auto py-3 px-2">
          {SECTIONS.map((sec) => (
            <div key={sec.label} className="mb-3">
              <div className="px-3 pb-1.5 text-[10px] font-bold tracking-[0.12em] uppercase text-white/40">{sec.label}</div>
              <div className="space-y-0.5">
                {sec.items.map((n) => {
                  if (n.adminOnly && !["admin", "qa_manager"].includes(user?.role)) return null;
                  const count = n.count && stats ? stats[n.count] : null;
                  return (
                    <NavLink key={n.to} to={n.to} end={n.end} data-testid={`nav-${n.label.toLowerCase().replace(/[^a-z]+/g, "-")}`}
                      className={({ isActive }) =>
                        `flex items-center gap-3 px-3 py-2 rounded-lg text-[13px] font-medium transition-colors ${
                          isActive ? "bg-white/15 text-white" : "text-white/70 hover:bg-white/10 hover:text-white"
                        }`}>
                      <n.icon size={17} className="shrink-0" />
                      <span className="flex-1 truncate">{n.label}</span>
                      {count != null && count > 0 && (
                        <span className="text-[10px] font-bold bg-[var(--orange)] text-white rounded-full min-w-[18px] h-[18px] px-1 flex items-center justify-center">{count}</span>
                      )}
                    </NavLink>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
        <div className="p-3 border-t border-white/10">
          <div className="flex items-center gap-2 mb-2">
            <div className="h-8 w-8 rounded-full accent-gradient flex items-center justify-center text-xs font-bold">
              {user?.name?.[0] || "U"}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold truncate">{user?.name}</div>
              <div className="text-[10px] text-white/60 flex items-center gap-1"><ShieldCheck size={10} />{ROLE_LABEL[user?.role] || user?.role}</div>
            </div>
          </div>
          <button data-testid="logout-btn" onClick={() => { logout(); nav("/login"); }}
            className="w-full flex items-center justify-center gap-2 text-xs bg-white/10 hover:bg-white/20 rounded-lg py-2 transition-colors">
            <LogOut size={14} /> Sign out
          </button>
        </div>
      </aside>

      <div className="flex-1 ml-64 flex flex-col min-h-screen">
        <header className="h-14 bg-card/80 backdrop-blur border-b flex items-center px-6 gap-4 sticky top-0 z-20">
          <form onSubmit={(e) => { e.preventDefault(); if (q.trim()) nav(`/testcases?q=${encodeURIComponent(q)}`); }} className="relative w-96 max-w-full">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input data-testid="global-search" value={q} onChange={(e) => setQ(e.target.value)}
              placeholder="Search test cases, municipalities, findings…" className="pl-9 h-9 bg-[var(--paper)]" />
          </form>
          <div className="ml-auto text-xs text-muted-foreground">Internal QA Platform · Zoneomics</div>
        </header>
        <main className="flex-1 p-6 max-w-[1500px] w-full">{children}</main>
      </div>
    </div>
  );
}
