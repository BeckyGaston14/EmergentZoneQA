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
          <div className="flex items-center gap-3">
            <div className="h-px bg-border flex-1" /><span className="text-[11px] text-muted-foreground uppercase tracking-wide">or</span><div className="h-px bg-border flex-1" />
          </div>
          <Button type="button" variant="outline" data-testid="google-login-btn" className="w-full h-11"
            onClick={() => {
              // REMINDER: DO NOT HARDCODE THE URL, OR ADD ANY FALLBACKS OR REDIRECT URLS, THIS BREAKS THE AUTH
              const redirectUrl = window.location.origin + "/";
              window.location.href = `https://auth.emergentagent.com/?redirect=${encodeURIComponent(redirectUrl)}`;
            }}>
            <svg width="17" height="17" viewBox="0 0 48 48" className="mr-2"><path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3c-1.6 4.7-6.1 8-11.3 8-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.9 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 13 4 4 13 4 24s9 20 20 20 20-9 20-20c0-1.3-.1-2.6-.4-3.9z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.9 1.2 8 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C41 35.4 44 30.2 44 24c0-1.3-.1-2.6-.4-3.9z"/></svg>
            Continue with Google
          </Button>
          <p className="text-xs text-muted-foreground text-center">Seeded admin: admin@zoneomics.com · Bassett2026!</p>
        </form>
      </div>
    </div>
  );
}
