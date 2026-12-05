# NEXORA — Feature Checklist (Prompt 15 governance)

Status key: [x] complete + verified · [~] implemented, environment-gated ·
[ ] not implemented (never claimed complete).

## Projects & tasks (backend-persisted)
- [x] Multiple projects: create / edit / duplicate / archive / restore
- [x] Project templates (Blank/Web App/API/Mobile/Research)
- [x] Project health score + modules + milestones
- [x] Tasks: list / Kanban / Calendar / Timeline views
- [x] Subtasks, priorities, deadlines, dependencies, comments, attachments
- [x] Project settings via edit form (owner/template/status)

## Team & collaboration (real accounts, no fake collaboration)
- [x] User accounts (PBKDF2), bearer-token login/logout
- [x] Roles admin/developer/reviewer/viewer + admin-only user management
- [x] Project-level memberships + per-project roles
- [x] Invitations (create/accept/revoke), announcements
- [x] Activity tracking + per-user contribution history
- [x] Shared documentation (backend docs, author + project linked)
- [x] Discussions, notifications (backend-backed)

## Code Workspace (agent-connected, real files)
- [x] Monaco: tabs/pinned/split, folding, minimap, breadcrumbs, multi-cursor
- [x] IntelliSense/diagnostics (bundled TS/JS/JSON/CSS/HTML workers), F12/F2/references, format, snippets, themes+settings
- [x] Command palette (Ctrl+P), diff editor, outline
- [x] Real explorer: create/edit/rename/move/delete (drag-drop), watch + external-edit conflict-safe save (409 + resolver)
- [x] Project search + replace-all, multi-root + recents
- [x] Panels: Explorer/Search/Source Control/Run&Debug/Extensions(built-in list)/Problems/Output/Terminal/Debug Console(honest note)
- [~] Cross-file LSP servers (pyright/gopls/rust-analyzer/jdtls) — detected, install hints shown; Monaco built-ins active
- [~] Full DAP debugger (breakpoints/variables/call stack) — debugger binaries detected; session needs DAP host (later phase)

## Languages & toolchains (honest detection, 34 tools)
- [x] Python: detect, venv, pip, ruff format/lint, pytest, env card
- [x] JavaScript/TypeScript: node/npm/npx, tsc, eslint, prettier, npm test
- [x] C#/.NET: SDK detection, build/rebuild/clean/restore, Error List, launch profiles, tests, NuGet
- [x] C/C++: gcc/g++/clang compile+run samples verified
- [x] Dart/Flutter: detected + dart run sample verified
- [~] Java (JDK/Maven/Gradle), Go,-create Rust, PHP, Ruby, Kotlin, Swift: NOT installed on this PC — reported missing with install hints
- [x] SQL (sqlcmd/sqlite3), HTML/CSS/shell via Monaco workers

## Git & GitHub
- [x] Local Git: init/clone/branch/stage/unstage/commit/fetch/pull/push/log/diff/compare/conflict-resolve + dirty guards
- [x] GitHub REST via agent: repos/PRs(+review)/issues/labels/commits/branches/Actions
- [~] Live GitHub ops — code complete; needs GITHUB_TOKEN in agent .env (none on this PC, panel reports disconnected)

## Database / API / Docker
- [x] SQLite browser/schema/ER/SQL editor + destructive guards; migrations
- [~] PostgreSQL — implemented; psql not installed here (server on 5432), probe reports honestly
- [x] SQL Server via sqlcmd
- [x] REST client: methods/headers/auth/collections/history/environments/OpenAPI list
- [x] Docker: status/containers/images/logs/start/stop/compose via CLI
- [~] Docker daemon — CLI 29.9.2 present, daemon down on this PC (reported honestly)

## DevOps centre
- [x] Testing: unit/integration/e2e/lint/typecheck/build/audit + history; coverage where tools exist
- [x] GitHub Actions status + dispatch (token-gated)
- [~] Vercel / Render status — needs VERCEL_TOKEN / RENDER_API_KEY in agent env
- [x] Environments dev/staging/production, approval-gated production records, deploy history, .env* manager (values hidden)

## AI assistant
- [x] Providers Gemini/OpenAI/Anthropic/OpenAI-compatible (agent-env keys only)
- [x] Chat + quick actions (explain/fix/tests/docs/refactor/review/security/SQL+API/terminal/architecture)
- [x] Requirements -> real backend tasks
- [x] Agent Mode: plan -> review -> approve/apply -> approved test -> rollback snapshots
- [~] Live generation — needs a provider key in agent .env (none on this PC; ping honestly fails)

## Platform
- [x] PWA: manifest + 192/512 icons, hardened SW, offline shell/fallback, metadata cache, offline queue+sync, status bar, update prompt, install banner, route restore
- [x] Backup/restore (agent, safety copy), audit logs, rate limiting, reduced docs exposure
- [x] Docker deployment (Dockerfiles/nginx/compose), production guides
- [x] Backend pytest suite (6 tests) + agent/frontend live probes per phase

## Rule 7/8 notes (Prompt 15)
- DEMO_FILES in CodeWorkspace is a clearly-labelled, READ-ONLY placeholder
  shown only before an agent folder is connected; Save there now explains
  it is never written to disk. No other simulated file/terminal/GitHub ops.
- Terminal welcome text states output comes from real agent processes.
