# Implementation status (updated after Prompt 13)

## Working now
- Complete frontend: Dashboard, Projects (create/edit/duplicate/archive +
  templates), Project Overview (health, modules, milestones), Tasks
  (list/kanban/calendar/timeline + subtasks, comments, attachments,
  dependencies), Repository/branches, Pull Requests, Issues,
  Documentation, Discussions, Activity, Notifications, Analytics,
  Settings, Teams (real accounts), global search.
- Full Monaco Code Workspace (Prompt 6): tabbed/pinned/split editors, bundled
  offline workers, TS/JS IntelliSense + diagnostics, F12/F2/references,
  formatting, folding, minimap, breadcrumbs, multi-cursor, command palette
  (Ctrl+P), themes + persistent settings, snippets, diff editor, recursive
  real explorer with drag-drop, project search/replace-all, multi-root +
  recents, watcher with external-edit reload and conflict-safe saving.
- Visual Studio-inspired .NET tooling (Prompt 7): Solution Explorer sidebar
  with .sln/.slnx + .csproj inspection, SDK/workload/debugger detection,
  Build/Rebuild/Clean/Restore with output + Error List, launch profiles,
  Run configurations, Test Explorer, NuGet add/list, SQL Server panel.
  Real .NET builds/runs/tests through the agent (verified on a net9.0
  Web API + xUnit sample: build OK, tests passed, run -> HTTP 200).
  WinForms/WPF (WindowsDesktop) and MAUI (maui-windows workload) ready.
- Multi-language support (Prompt 8): Toolchain Manager detects 34 tools with
  versions/install hints (21 installed here: Python+ruff+pytest, Node/npm,
  .NET, GCC/G++/Clang, Dart/Flutter, sqlcmd, sqlite3...), Python env/venv,
  ruff/prettier format, ruff/eslint lint, pytest/npm/go/cargo/mvn/dotnet/dart
  test runners, language-server + debug-adapter status. Missing tools are
  reported honestly with install commands. Samples verified for Python,
  JavaScript, C++, Dart; Java/Go/Rust/PHP/Ruby/Kotlin/Swift correctly
  reported missing on this PC.
- Git + GitHub (Prompt 9): full local Git via agent (init/clone/branch/
  stage/unstage/commit/fetch/pull/push/log/diff/compare/conflict-resolve,
  dirty-tree guards, sync-state card) and GitHub REST via agent
  (repos, PRs + reviews, issues, labels, commits, branches, Actions).
  Token stays in agent env only. This PC has no GitHub token yet, so the
  panel reports disconnected honestly; local Git fully verified against a
  bare remote including a real merge-conflict resolution.
- AI assistant (Prompt 10): configurable Gemini / OpenAI / Anthropic /
  OpenAI-compatible providers (keys only in agent .env), coding chat with
  permitted-file context, quick actions (explain/fix/tests/docs/refactor/
  review/security/SQL+API/terminal/architecture), requirements->tasks into
  the real backend, and Agent Mode (plan -> review -> approve -> apply ->
  approved test -> rollback with snapshots). No AI keys exist on this PC,
  so live generation is honestly reported as not configured; all agent-mode
  mechanics were verified end-to-end.
- Database, API and Docker centre (Prompt 11): SQLite browser/schema/ER/
  query with destructive-op confirmation, PostgreSQL probe+query (psql
  missing here — reported honestly; server listens on 5432), migrations,
  REST client (methods/headers/auth/collections/history/environments/
  OpenAPI) proxied by the agent, Docker status/containers/images/logs/
  compose (CLI present, daemon down — reported honestly). Verified against
  the real backend workspace.db and health endpoint.
- Testing and DevOps centre (Prompt 12): unit/integration/e2e/lint/
  typecheck/build/audit runners across 7 languages with history, coverage
  where tools exist, GitHub Actions status+dispatch, Vercel/Render status,
  dev/staging/production environments with approval-gated production
  records, deployment history + rollback guidance, .env* management (keys
  listed, values hidden). All provider tokens stay in agent env; this PC
  has none configured, so providers honestly report disconnected.
- Project management & collaboration (Prompt 13): multiple projects with
  duplicate/archive/templates/health/modules/milestones; tasks with
  kanban/list/calendar/timeline, dependencies, comments, attachments;
  real user accounts (PBKDF2 + bearer tokens), admin/developer/reviewer/
  viewer roles, project memberships, invitations, announcements,
  contribution history, shared docs — all persisted via FastAPI/SQLite.
  Single-developer flow preserved; multi-user data model ready.
- Backend (FastAPI + SQLite): full CRUD (projects, tasks, subtasks, branches,
  PRs, issues, docs, discussions, notifications, activity, users, members,
  invitations, modules, milestones, comments, attachments, dependencies,
  announcements), overview, seed, auth.
- PWA (Prompt 4): manifest + icons, hardened service worker, offline shell +
  fallback, metadata cache, offline write queue with ordered sync, status
  bar, update prompt, install banner, route restoration. See PWA_GUIDE.md.
- Windows Local Development Agent v2 (Prompts 5-12): secure pairing, hashed
  device tokens + revocation, localhost-only, symlink-aware path validation,
  file CRUD with confirm-delete, search + replace-all, watching (poll/SSE),
  allow-listed terminal/process/dev-server management, port detection, Git
  CLI + GitHub API, SDK/toolchain detection, audit log, conflict-safe
  writes, native .NET, multi-language toolchains, SQL via sqlcmd/sqlite3/
  psql, Docker control, REST proxy, AI proxy + agent mode, test runners and
  deployment provider proxies.

## Production readiness (Prompt 14)
- Audit passed: docs endpoints disabled, auth rate-limited (slowapi),
  CORS allow-lists, structured logging, 6-test pytest suite green,
  idempotent migrations, bundle manualChunks, backup/restore (safety
  copy), reduced-motion/focus styles, Dockerfiles + nginx + compose,
  .env.production.example, DEPLOYMENT.md, USER_MANUAL.md,
  DEVELOPER_DOCS.md, TROUBLESHOOTING.md, PRODUCTION_AUDIT.md.
- Remaining gaps are environmental: provider tokens (GitHub/Vercel/
  Render/AI), psql, Docker daemon, coverage tools; full LSP/DAP and
  Open VSX remain later-phase items. Nothing unimplemented is claimed.

## Still to do (later phases)
- Cross-file LSP servers + full DAP debugger (breakpoints/variables/call
  stack); Open VSX extensions; automated CI for this repo; Monaco bundle
  code-splitting. Add keys to local-agent/.env (GITHUB_TOKEN, VERCEL_TOKEN,
  RENDER_API_KEY, GEMINI_API_KEY/OPENAI_API_KEY), install psql, and start
  Docker Desktop to light up those panels live.
## Governance (Prompt 15)
- PROJECT_RULES.md (20 binding rules) + AGENTS.md mirror at repo root.
- FEATURE_CHECKLIST.md: complete feature matrix with honest [~] flags for
  environment-gated items (tokens, psql, Docker daemon, coverage tools,
  cross-file LSP, full DAP) — nothing unimplemented is claimed complete.
- Rule 7/8 audit: the only browser placeholder is the explicitly labelled
  read-only DEMO_FILES shown before pairing; Save there now explains it is
  never written to disk. Terminal welcome states real-process execution.
- Final verification (this phase): pytest 6/6, agent+frontend tsc clean,
  production build PASS, live backend+agent smoke (login, 4 projects,
  10 tasks, 21/34 toolchains detected).