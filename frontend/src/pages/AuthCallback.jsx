import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { toast } from "sonner";

// REMINDER: DO NOT HARDCODE THE URL, OR ADD ANY FALLBACKS OR REDIRECT URLS, THIS BREAKS THE AUTH
export default function AuthCallback() {
  const nav = useNavigate();
  const { setSession } = useAuth();
  const processed = useRef(false);

  useEffect(() => {
    if (processed.current) return;
    processed.current = true;
    const sid = new URLSearchParams(window.location.hash.slice(1)).get("session_id");
    (async () => {
      try {
        const { data } = await api.post("/auth/google/session", { session_id: sid });
        localStorage.setItem("zq_token", data.token);
        setSession(data.user);
        window.history.replaceState(null, "", "/");
        toast.success(`Welcome, ${data.user.name}`);
        nav("/", { replace: true });
      } catch (e) {
        toast.error("Google sign-in failed. Please try again.");
        window.history.replaceState(null, "", "/login");
        nav("/login", { replace: true });
      }
    })();
  }, [nav, setSession]);

  return (
    <div className="min-h-screen flex items-center justify-center bg-[var(--paper)]" data-testid="auth-callback">
      <div className="text-center">
        <div className="accent-gradient h-12 w-12 rounded-xl flex items-center justify-center font-bold font-display text-lg text-white mx-auto mb-4">Z</div>
        <div className="text-sm text-muted-foreground">Signing you in with Google…</div>
      </div>
    </div>
  );
}
