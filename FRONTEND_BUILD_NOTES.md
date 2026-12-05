# NEXORA — Frontend Build Notes (Prompt 3)

## What was built
Complete frontend for the NEXORA Team Development Workspace, preserving the
supplied Google Stitch light-glassmorphism design (leaf-green accents, Geist,
hairline borders) and connected to real FastAPI + SQLite APIs.

Screens (all routes live, all buttons wired to real actions):
Dashboard, Projects (create/edit/delete), Project Overview, Tasks (list +
Kanban board, create/edit/delete, task details with subtasks), Repository
(branches CRUD), Pull Requests (create/merge/close/reopen/delete), Issues &
Bugs (CRUD + filters), Documentation (master/detail CRUD), Discussions
(create/reply/pin/delete), Activity timeline, Notifications (bell panel,
mark-all-read, dismiss), Analytics, Settings (backend check + demo-data
loader), Teams (local preview), Code Workspace (Monaco + agent terminal),
and global Search (Ctrl+K).

Every list screen has loading, error (with Retry) and empty states. Forms
validate required/min-length and duplicate codes on the client, and enum
values are re-validated by the backend (invalid -> 422).

## Structure
- frontend/src/App.tsx — shell: sidebar, topbar, search, notifications, routes
- frontend/src/pages/ — Dashboard, Projects, Tasks, Repository, Issues,
  Docs (+ Discussions), Workspace (Teams/Activity/Analytics/Settings/Search),
  CodeWorkspace
- frontend/src/components/ui.tsx — PageHead, Card, Stat, StatusPill,
  ProgressBar, Spinner, ErrorBox, EmptyState, Field, Modal, validators
- frontend/src/api/client.ts — typed API client (all entities + ApiError)
- frontend/src/types.ts — shared types re-exported from the client
- frontend/src/styles.css — original design CSS + appended Prompt 3 additions
- backend/app/models.py — Project, Task, Subtask, Branch, PullRequest, Issue,
  Doc, Discussion, Notification, Activity
- backend/app/main.py — full CRUD REST API + /api/overview + /api/seed
- backend/app/seed.py — shared demo-data seeder (3 projects, 6 tasks, ...)
- backend/app/migrate.py — one-time column/table migration for older DBs

Old monolithic App.tsx and the old placeholder pages were replaced by the
module structure above; a backup of the Prompt 2 state is kept at
%TEMP%\kilo\md1106-prompt3-backup-20261205-150123.

## Run locally
Backend (PowerShell 1):
  cd "...\NEXORA_Development_Workspace\backend"
  .\.venv\Scripts\Activate.ps1
  python -m uvicorn app.main:app --port 8000 --reload
Frontend (PowerShell 2):
  cd "...\NEXORA_Development_Workspace\frontend"
  npm run dev
Open http://localhost:5173/  (Vite proxies /api/* to port 8000)
First run on an existing DB:  python -m app.migrate   (adds new columns/tables)
Demo data: Settings -> "Load demo data", or POST http://127.0.0.1:8000/api/seed

## Verified
- npm run build (tsc + vite): PASS — JS 277 kB (gzip 83 kB), CSS 23.6 kB
- All 15 frontend routes return HTTP 200; all /api/* collections via proxy return 200
- Backend: seed, overview counts, subtasks, enum 422, duplicate 409, missing 404,
  create/patch/delete round-trips all verified

## Known limits (by design, later phases)
- Teams is a local preview (accounts/invites need auth — later phase).
- Code Workspace edits demo files in the browser; disk editing needs the
  local agent (already wired for health/tree/commands) — later phase.
- PWA manifest still has no icons; GitHub/AI/LSP/debugger are later phases.
