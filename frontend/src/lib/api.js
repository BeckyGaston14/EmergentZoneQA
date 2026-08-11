import axios from "axios";

const API = `${process.env.REACT_APP_BACKEND_URL}/api`;

export const api = axios.create({ baseURL: API });

api.interceptors.request.use((config) => {
  const t = localStorage.getItem("zq_token");
  if (t) config.headers.Authorization = `Bearer ${t}`;
  return config;
});

export const CRIT_COLORS = {
  1: "#64748b", 2: "#0ea5e9", 3: "#f59e0b", 4: "#f97316", 5: "#dc2626",
};

export const RESULT_COLORS = {
  "Pass": "#16a34a",
  "Pass with Minor Issues": "#65a30d",
  "Needs Improvement": "#f59e0b",
  "Fail": "#ea580c",
  "Critical Fail": "#dc2626",
  "Not Enough Evidence": "#64748b",
  "Not Evaluated": "#94a3b8",
};

export function formatApiErrorDetail(detail) {
  if (detail == null) return "Something went wrong.";
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return detail.map((e) => e?.msg || JSON.stringify(e)).join(" ");
  if (detail?.msg) return detail.msg;
  return String(detail);
}
