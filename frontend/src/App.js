import "@/App.css";
import "@/index.css";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "@/lib/auth";
import { Toaster } from "@/components/ui/sonner";
import Layout from "@/components/Layout";
import Login from "@/pages/Login";
import AuthCallback from "@/pages/AuthCallback";
import Dashboard from "@/pages/Dashboard";
import Performance from "@/pages/Performance";
import TestCases from "@/pages/TestCases";
import TestCaseDetail from "@/pages/TestCaseDetail";
import VariantComparison from "@/pages/VariantComparison";
import Comparison from "@/pages/Comparison";
import Findings from "@/pages/Findings";
import Regression from "@/pages/Regression";
import ReleaseReadiness from "@/pages/ReleaseReadiness";
import Executive from "@/pages/Executive";
import Coverage from "@/pages/Coverage";
import Insights from "@/pages/Insights";
import CalendarPage from "@/pages/CalendarPage";
import Demos from "@/pages/Demos";
import Reports from "@/pages/Reports";
import Admin from "@/pages/Admin";
import DataIntegrity from "@/pages/DataIntegrity";
import { Projects, Municipalities, Properties, Evidence } from "@/pages/Resources";

function Protected({ children }) {
  const { user, loading } = useAuth();
  if (loading) return <div className="min-h-screen flex items-center justify-center text-muted-foreground">Loading…</div>;
  if (!user) return <Navigate to="/login" replace />;
  return <Layout>{children}</Layout>;
}

function AppRouter() {
  const location = useLocation();
  // Emergent Google Auth: session_id arrives in the URL fragment — process it before any route runs.
  // REMINDER: DO NOT HARDCODE THE URL, OR ADD ANY FALLBACKS OR REDIRECT URLS, THIS BREAKS THE AUTH
  if (location.hash?.includes("session_id=")) return <AuthCallback />;
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/" element={<Protected><Dashboard /></Protected>} />
      <Route path="/performance" element={<Protected><Performance /></Protected>} />
      <Route path="/projects" element={<Protected><Projects /></Protected>} />
      <Route path="/testcases" element={<Protected><TestCases /></Protected>} />
      <Route path="/testcases/:id" element={<Protected><TestCaseDetail /></Protected>} />
      <Route path="/testcases/:id/variants" element={<Protected><VariantComparison /></Protected>} />
      <Route path="/municipalities" element={<Protected><Municipalities /></Protected>} />
      <Route path="/properties" element={<Protected><Properties /></Protected>} />
      <Route path="/comparison" element={<Protected><Comparison /></Protected>} />
      <Route path="/findings" element={<Protected><Findings /></Protected>} />
      <Route path="/regression" element={<Protected><Regression /></Protected>} />
      <Route path="/release" element={<Protected><ReleaseReadiness /></Protected>} />
      <Route path="/executive" element={<Protected><Executive /></Protected>} />
      <Route path="/coverage" element={<Protected><Coverage /></Protected>} />
      <Route path="/insights" element={<Protected><Insights /></Protected>} />
      <Route path="/calendar" element={<Protected><CalendarPage /></Protected>} />
      <Route path="/evidence" element={<Protected><Evidence /></Protected>} />
      <Route path="/demos" element={<Protected><Demos /></Protected>} />
      <Route path="/reports" element={<Protected><Reports /></Protected>} />
      <Route path="/admin" element={<Protected><Admin /></Protected>} />
      <Route path="/integrity" element={<Protected><DataIntegrity /></Protected>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Toaster position="top-right" richColors />
        <AppRouter />
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
