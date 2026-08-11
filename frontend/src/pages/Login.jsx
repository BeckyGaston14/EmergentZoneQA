import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { Label } from "../components/ui/label";
import { formatApiErrorDetail } from "../lib/api";
import { toast } from "sonner";

export default function Login() {
  const { login } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState("admin@zoneomics.com");
  const [password, setPassword] = useState("Bassett2026!");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault(); setBusy(true); setErr("");
    try { await login(email, password); toast.success("Welcome back"); nav("/"); }
    catch (e2) { setErr(formatApiErrorDetail(e2.response?.data?.detail) || e2.message); }
    finally { setBusy(false); }
  };

  return (
    <div className="min-h-screen flex">
      <div className="hidden lg:flex flex-col justify-between w-[46%] brand-gradient text-white p-12">
        <div className="flex items-center gap-3">
          <div className="accent-gradient h-11 w-11 rounded-xl flex items-center justify-center font-bold font-display text-lg">Z</div>
          <div className="font-display font-bold text-xl">ZoneQA <span className="text-white/60 font-normal">· Bassett Testing</span></div>
        </div>
        <div>
          <h1 className="font-display font-extrabold text-4xl leading-tight">The system of record for<br /><span className="text-[var(--orange)]">Bassett</span> zoning-AI quality.</h1>
          <p className="mt-4 text-white/70 max-w-md">Systematically test how Bassett answers real-world zoning, land-use and due-diligence questions — benchmarked against ChatGPT and Claude, evaluated against authoritative Gold Standards.</p>
        </div>
        <div className="text-white/40 text-xs">Internal Zoneomics application · Authorized access only</div>
      </div>
      <div className="flex-1 flex items-center justify-center p-8 bg-[var(--paper)]">
        <form onSubmit={submit} className="w-full max-w-sm space-y-5">
          <div>
            <h2 className="font-display font-bold text-2xl text-[var(--navy)]">Sign in</h2>
            <p className="text-sm text-muted-foreground mt-1">Access the Bassett QA platform</p>
          </div>
          <div className="space-y-1.5">
            <Label>Email</Label>
            <Input data-testid="login-email" value={email} onChange={(e) => setEmail(e.target.value)} type="email" required />
          </div>
          <div className="space-y-1.5">
            <Label>Password</Label>
            <Input data-testid="login-password" value={password} onChange={(e) => setPassword(e.target.value)} type="password" required />
          </div>
          {err && <div data-testid="login-error" className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">{err}</div>}
          <Button data-testid="login-submit" disabled={busy} className="w-full bg-[var(--orange)] hover:bg-[var(--orange-600)] h-11">
            {busy ? "Signing in…" : "Sign in"}
          </Button>
          <p className="text-xs text-muted-foreground text-center">Seeded admin: admin@zoneomics.com · Bassett2026!</p>
        </form>
      </div>
    </div>
  );
}
