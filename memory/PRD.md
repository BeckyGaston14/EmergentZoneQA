# ZoneQA Bassett Testing — PRD

## Original Problem Statement
Production-ready internal web app for Zoneomics: an AI QA, benchmarking, regression-testing and evaluation platform for **Bassett** (Zoneomics' zoning & land-use AI). Bassett is the product under test; ChatGPT and Claude are benchmark models; authoritative zoning evidence + expert Gold Standards define correctness. NOT a zoning-report QA tool, NOT a bug tracker.

## User Choices
- Auth: JWT email/password + role-based access (Google login deferred).
- Response capture: MANUAL paste/upload (architecture ready for future live LLM APIs).
- Strategy: full end-to-end core workflow + seed data (10 sample tests).
- Branding: Bassett.ai — deep navy/indigo + warm orange, rounded (Poppins) headings, warm-white.

## Architecture
- Backend: FastAPI + MongoDB (Motor). JWT auth (Bearer in localStorage `zq_token`), bcrypt. UUID string ids (JSON-safe). Generic normalized CRUD collections + relational fetch endpoints (`/api/testcases/{id}/full`, `/api/list/testcases-enriched`, `/api/dashboard/stats`, `/api/analytics/performance`, `/api/comparison/{id}`, `/api/findings/{id}/status`, `/api/config`). RBAC: viewers read-only; register is admin-only.
- Frontend: React + React Router + React Query + Tailwind + shadcn/ui + Recharts. Sidebar layout, 13 sections.
- Collections: users, config, projects, municipalities, properties, testcases, responses, goldstandards, evidence, evaluations, findings, retests, regression_suites, regression_runs, demos, models, versions, comments, activities.

## Personas / Roles
Administrator, QA Manager, Tester, Developer/Product, Viewer (read-only).

## Implemented (2026-06)
- Auth + seeded users (admin + 4 role users). RBAC on writes.
- Dashboard (12 live stat cards, model comparison chart, activity feed).
- Bassett Performance/Reward (wins/losses/shared failures, dimension radar, category bars).
- Testing Projects, Municipalities, Properties, Ordinance Evidence (CRUD + Select-or-Add).
- Test Cases (list + guided create with prompt sequence & expected behaviors).
- Test Case detail workspace: Overview, Responses (3 models), Gold Standard, Evidence, Evaluation (12 configurable dimensions), Findings, Retests, Activity.
- AI Comparison: side-by-side 3-model panels, Gold Standard banner, win/comparable/underperform verdict, dimension score bars.
- Findings: list/detail, developer status workflow with status history, bidirectional link to AI Comparison.
- Regression Testing: suite + historical runs (v1.8 vs v1.9).
- Demo Library, Reports (CSV + JSON export), Administration (configurable lookups, scoring weights, models, versions, users).
- Seed data: 10 sample tests (pass, citation fail, benchmark win, Bassett win, missing info, hallucination, calculation, multi-turn, retest, regression).
- Tested: backend 25/25 pytest; frontend core flows verified end-to-end.

## Backlog / Remaining (P1/P2)
- P1: Emergent Google login (second auth method), attachments/file upload, response text annotation & source-by-source citation QA, claim-level QA.
- P1: CSV bulk import + import from existing Lovable app, duplicate detection, saved views & persistent filters.
- P2: Calendar, in-app notifications (+ future Slack/email), test variants, peer-review/double-review & disagreement tracking, Release Readiness & Executive Summary views, live Bassett/OpenAI/Anthropic API connectors + AI-assisted preliminary scoring.

## Next Tasks
See Next Action Items in finish summary.
