# Code Workspace IDE — Prompt 6 notes

## What was built
A VS Code-inspired Code Workspace on Monaco Editor, connected to the Windows
Local Development Agent, editing real files on disk. The Stitch light
glassmorphism design is preserved throughout.

Editor: multiple tabs, pinned tabs (unpin to close), split editors
(side-by-side panes), syntax highlighting for TS/JS/JSON/CSS/HTML/Python/C#
and more, bundled Monaco workers (offline-safe, no CDN), TS/JS IntelliSense
(diagnostics, completion, hover), F12 definition, Shift+F12 references,
F2 rename, Shift+Alt+F format, Ctrl+G go-to-line, Ctrl+F/H find & replace,
code folding, minimap, breadcrumbs, multi-cursor (Alt+click by default),
command palette (Ctrl+P, files + commands + snippets), 4 themes
(md1106-light default), persistent editor settings, snippets (10 built-ins
via palette), and a diff editor (disk vs yours, and vs git HEAD).

Explorer: real recursive tree, create file/folder, rename, delete,
drag-and-drop move, file watching (clean tabs auto-reload, dirty tabs raise
a conflict banner with diff + Keep mine / Load disk), project-wide search
and replace-all, multiple project roots (switcher), recent projects.

Panels: Explorer, Search, Source Control (status, changes -> diff,
commits), Run and Debug (dev server + process manager + tool detection),
Extensions (built-in status), Problems (Monaco markers), Output (outline +
tools + watch log), Terminal (allow-listed agent commands), Debug Console
(placeholder note — DAP arrives in a later phase).

Safe saving: every save sends the mtime the file was opened with; the agent
rejects stale writes with HTTP 409 and the IDE opens the diff resolver.

## New agent APIs (Prompt 6)
GET /api/file-meta, PUT /api/file-safe (optimistic concurrency),
POST /api/search-replace, GET /api/git/show, GET /api/git/diff-file.
All previous Prompt 5 APIs unchanged.

## Dependencies changed (Prompt 6)
Added monaco-editor@0.52.2 (bundled; the CDN loader version could not resolve
worker imports under Vite). Vite worker.format=es set. No other upgrades.

## Verified (temp project, real files via agent on :4318)
- select-folder, watch start, file-meta, read: OK
- stale safe-save -> 409 conflict; fresh safe-save -> 200 with new mtime
- external edit -> watch event "modified: src/hello.ts"
- search "ide probe" -> 1 hit line 9; replace-all -> 1 replacement verified
- git show HEAD:README.md -> correct content; list -> correct entries
- frontend tsc: PASS; production build: PASS (Monaco bundled, ~953 kB gzip
  main chunk — consider manualChunks code-splitting later)
- dev server serves the new CodeWorkspace module (HTTP 200)

## Limits (honest)
- LSP is Monaco's built-in TS/JS/JSON/CSS/HTML workers (single-file aware),
  not full cross-file language servers; Python/C# get syntax only. Go-to-
  definition/rename/references work fully for TS/JS (and basic word-based
  find in other languages via Monaco).
- Debug Console / DAP, Open VSX extensions, and collaboration presence are
  later phases (placeholders say so in the UI).
- Browser click-through could not be automated in this environment; every
  agent call the IDE makes was exercised directly against real files.
# Prompt 7 — Visual Studio-inspired .NET tooling

## Agent (.NET)
New module `local-agent/src/dotnet.ts` + endpoints in `index.ts`:
- GET  /api/dotnet/solution       (.sln and .slnx parsing, recursive .csproj)
- GET  /api/dotnet/project         (.csproj: SDK, TFM, packages, references)
- GET  /api/dotnet/sdks            (SDK list, workloads, debugger probe)
- GET  /api/dotnet/launch-profiles (Properties/launchSettings.json, BOM-safe)
- GET  /api/dotnet/packages        (NuGet PackageReference list)
- POST /api/dotnet/build           (build/rebuild/clean/restore; rebuild -> build; diagnostics parsed)
- POST /api/dotnet/test            (test cases parsed to Test Explorer)
- POST /api/dotnet/run             (dotnet run via process manager, launch profiles)
- POST /api/dotnet/package         (dotnet add package, id validated)
- POST /api/dotnet/debug           (debugger detection: netcoredbg or VS devenv)
All audited (dotnet.*). Fixes landed during testing: BOM stripping for
launchSettings/csproj, recursive csproj discovery, slnx support, rebuild
action mapping, npm/npx .cmd shims in tool probes.

## Frontend (Solution Explorer + SQL)
Sidebar additions (Layers icon = Solution, Database icon = SQL):
- Solution Explorer: solution/project tree, .csproj inspector (SDK/TFM/
  output/packages/refs), Build/Rebuild/Clean/Restore with output panel,
  Error List (parsed MSBuild diagnostics, click to open file), launch
  profiles with Run, Test Explorer, NuGet add/list, SDK/workload/debugger info.
- SQL Server panel: connection-string field (browser-local only), saved
  connections, query templates, results table. Execution requires a future
  agent sqlcmd bridge (UI is ready; bridge not yet installed — noted honestly).
- Debugger integration: agent detects VS 18 devenv (found) / netcoredbg.
  Full DAP breakpoints/variables/call-stack session needs the netcoredbg DAP
  host — not simulated; the Debug probe reports the real debugger path.

## Native preparation (no simulated designers)
- ASP.NET Core Web API: fully supported (sample built + run, HTTP 200).
- ASP.NET Core MVC / Razor Pages / Blazor: same Web SDK pipeline (build/run/test).
- WinForms/WPF: WindowsDesktop runtime 8/9/10/11 installed — build/run via dotnet.
- .NET MAUI: maui-windows + android/ios/maccatalyst workloads installed
  (VS 18.12 manifests) — build via dotnet; designers remain in Visual Studio.
- SDKs on this PC: 8.0.423, 9.0.119, 9.0.316, 11.0.100. Runtimes incl.
  WindowsDesktop.App 8/9/10/11.

## Verified (real sample: Md1106Sample.slnx — Web API net9.0 + xUnit tests)
- dotnet build (direct + via agent): succeeded (0 warnings/errors)
- dotnet test (direct): Passed 1/1 — Test Explorer parser verified via agent
- rebuild / clean / restore via agent: all OK after rebuild-mapping fix
- launch profiles via agent: http profile (localhost:5115) discovered
- dotnet run via agent: process running, GET /weatherforecast -> 200, stopped cleanly
- solution/project/packages/sdks/debugger endpoints: all correct data
- frontend tsc + production build: PASS

Sample location: %TEMP%\kilo\md1106-dotnet-sample (Md1106.Api + Md1106.Api.Tests).
Point the PWA at it (pair -> open folder) to use Solution Explorer live.
# Prompt 8 — Multi-language toolchain (honest detection)

## Agent
New `local-agent/src/languages.ts` + endpoints: GET /api/toolchain
(34-tool catalog with versions + install hints, language servers, debug
adapters), GET /api/languages/python-env, POST /api/languages/format
(ruff format / prettier), POST /api/languages/lint (ruff check / eslint),
POST /api/languages/test (pytest, npm test, go test, cargo test, mvn test,
dotnet test, dart test), POST /api/languages/venv, POST /api/sql/run
(sqlcmd bridge). Command allow-list extended (gcc/g++/clang/dart/flutter/
go/cargo/java/mvn...). Windows .cmd/.bat shims resolve via where.exe +
comspec (root-caused EINVAL bug: regex /\\.cmd$/ instead of /\.(cmd|bat)$/).

## Frontend
Toolchain Manager sidebar panel (Wrench icon): detected/missing tools with
versions and install hints, category filters, Python env card (+ Create
.venv), Format/Lint/Test buttons for the active file, language servers +
debug adapters status.

## Detected on THIS PC (verified live, never claimed otherwise)
FOUND (21/34): python 3.12.10, py, pip, ruff 0.16.6, pytest 9.1.1, node
v24.18.0, npm 11.16.0, tsc 5.9.3 (via npx), eslint 10.16.0 (via npx),
prettier 3.10.2 (via npx), dotnet 11.0.100, gcc/g++ (LLVM-MinGW 20260616),
clang 22.1.8, dart 3.13.0, flutter 3.47.0, sqlcmd (ODBC 170), sqlite3 3.50.6, git.
MISSING (13): debugpy (pip install debugpy), pnpm, yarn, java/javac, mvn,
gradle, MSVC cl.exe (needs VsDevCmd), go, rustc/cargo, php, ruby, kotlin,
swift. Install hints are shown in the panel for each.
Language servers: Monaco TS + HTML/CSS/JSON built-in (active); pyright/pylsp,
OmniSharp/csharp-ls, gopls, rust-analyzer, jdtls not installed (hints shown).
Debug adapters: Python debugpy missing; Node inspect + .NET (VS) available.

## Sample tests (real execution, %TEMP%\kilo\md1106-lang-samples)
- Python: main.py prints 5; pytest 1 passed; ruff check/format clean;
  agent lint/format/test endpoints all green; venv creation OK.
- JavaScript: node --test direct green; agent npm test green (✔ add works);
  prettier format via agent OK; eslint via agent ran and correctly reported
  missing eslint.config (honest failure, tool executed).
- C++: g++ and clang++ both compile+run ("hello cpp"). Note: invoking the
  `gcc` driver name on this LLVM-MinGW install mis-links C++ (needs g++).
- Dart: dart run prints "hello dart" (after fixing sample quoting).
- .NET: verified in Prompt 7 (build/test/run HTTP 200).
- Java/Go/Rust/PHP/Ruby/Kotlin/Swift: NOT installed — reported missing with
  install hints; no sample claims made.
# Prompt 9 — Git + GitHub integration

## Local Git (agent `git.ts` rewritten, real CLI)
init, clone (https-only), branch create/switch, stage/unstage, commit,
fetch, pull (--ff-only), push, log, status, diff, diff-file, show,
compare-branches, conflicts list, resolve (ours/theirs + auto-stage),
remotes, sync-state (branch/upstream/ahead/behind/dirty/conflicts/merge
in progress). Safety: switch and pull REFUSE with a dirty tree (uncommitted
work protected), invalid branch/path inputs rejected, all ops audited
(git.*), network ops have 120s timeouts with capped output.

## GitHub (agent `github.ts`, REST v2022-11-28)
Token from agent env only (GITHUB_TOKEN/GH_TOKEN in local-agent/.env) —
never sent to the browser or PWA cache. Endpoints: status, repos list +
create, PRs list/create/review (approve/request-changes/comment), issues
list/create, labels list/create, commits, branches, Actions runs.
This PC currently has NO GitHub token configured, so the panel honestly
shows "Not connected" with setup instructions and /api/github/status
returns configured:false. No test repository was created against the real
GitHub (no credentials existed to do so) — everything else was verified
against a local bare remote instead. To enable: create a fine-grained
token (repo + PRs + issues), put it in local-agent/.env, restart agent.

## Synchronization safety
- Dirty-tree guards on switch/pull; confirm dialogs in the UI for pull.
- Merge-in-progress detection (MERGE_HEAD etc.) shown in sync card.
- Ahead/behind vs upstream, remotes, last commit in one sync card.
- Interrupted op recovery: re-running fetch/pull/push is idempotent;
  conflicts persist until resolved (listed + one-click ours/theirs).

## Verified (temp repos, agent :4320)
- status/sync-state/conflicts/branches/log/diff/compare: correct data,
  including UU conflict + combined diff output
- Real merge conflict resolved via API (ours) -> conflicts cleared,
  merge committed cleanly
- Dirty switch refused (400 with protection message); stage -> commit ->
  branch create -> clean switch all OK; fetch/pull/push against local
  bare remote OK; remotes + upstream tracked correctly
- GitHub without token: status configured:false, repos -> 500 with clear
  error (no fake success)
- Frontend tsc + production build: PASS

Test repos: %TEMP%\kilo\md1106-git-test\repo (+ remote.git bare origin).
# Prompt 10 — AI development assistant

## Providers (agent-side only, keys never in frontend source)
`local-agent/src/ai.ts`: Gemini (generativelanguage generateContent),
OpenAI + any OpenAI-compatible endpoint (Groq etc. via AI_BASE_URL),
Anthropic (Messages API). Config via agent .env: AI_PROVIDER, AI_MODEL,
AI_BASE_URL, GEMINI_API_KEY / GOOGLE_API_KEY, OPENAI_API_KEY,
ANTHROPIC_API_KEY, AI_COMPATIBLE_API_KEY. Optional per-request override
from the panel is forwarded to the agent only and never persisted by the
frontend. GET /api/ai/status + POST /api/ai/ping report real config and a
live ping result.

IMPORTANT — live testing on THIS PC: no AI keys exist in the environment
(GEMINI/GOOGLE/OPENAI/ANTHROPIC all unset, verified), so no provider could
be pinged successfully. The panel and agent honestly report
"Not working — No API key configured". Add a key to local-agent/.env and
restart the agent, then use Test connection. Nothing about AI generation
is claimed as working without that.

## Features (panel: Bot icon in Code Workspace)
Chat with project context (permitted files only, capped), quick actions:
Explain selection, Fix errors, Generate tests, Generate documentation,
Refactor, Review code, Security analysis, Generate SQL/API, Explain
terminal output, Architecture advice. Requirements -> Tasks converts AI
JSON into real backend tasks (verified create/delete round-trip).
Conversation history kept in panel session.

## Agent mode (approve-before-edit)
plan (LLM proposes summary/steps/full-file changes as fenced JSON) ->
review diffs in panel -> Approve applies via /api/ai/apply (audited) ->
optional approved test command (/api/ai/run-approved, allow-listed) ->
Rollback restores the pre-apply snapshot exactly. Verified end-to-end
with a probe change: snapshot -> apply -> file contents verified ->
rollback restored original bytes and deleted the created file.

## Verified (agent :4321 + backend :8000)
- ai/status, ai/ping (gemini/openai): configured:false with clear detail
- ai/chat without key: 502 with setup instructions (no fake answer)
- ai/plan without key: 502
- snapshot/apply/rollback/run-approved/blocked-command(403): all correct
- Requirements->Tasks backend path: create 200 -> delete 200, count restored
- Frontend tsc + production build: PASS
# Prompt 11 — Database, API and Docker management centre

## Agent (`local-agent/src/dbdocker.ts` + endpoints)
Database: SQLite browser/schema/ER/query via the real sqlite3 CLI
(readonly for reads), PostgreSQL probe+query via psql when present,
migrations folder listing + apply-marking (.applied.json sidecar,
DROP TABLE migrations refused). Destructive SQL (DROP/TRUNCATE/DELETE-all)
is blocked server-side unless confirmDestructive arrives, and the UI asks
twice (checkbox + confirm dialog). All DB ops audited (db.*).
API: agent-proxied REST client (GET/POST/PUT/PATCH/DELETE, headers,
Bearer/Basic auth, http/https only, 200KB body cap), audited (db.http.request).
Docker: status (CLI + daemon + compose versions), containers, images,
logs (tail-capped), start/stop/restart, compose up/down/ps — all validated
(container ids) and audited. Process allow-list extended (docker, sqlite3,
psql, sqlcmd).

## Frontend (Container icon -> Management Centre)
Database tab: SQLite path opener, table explorer, schema view, SQL editor
with results table, ER diagram (tables/columns/FK relations), query history
(localStorage), PostgreSQL section (probe result + query runner; connection
string field is password-type and panel-local), migrations list/apply.
API tab: method+URL, headers editor, Bearer/Basic auth, body, response
viewer (status/pretty JSON/headers/duration), request history, saved
collections, environments (base-URL switcher), OpenAPI loader (paths list)
with link to the interactive Swagger UI.
Docker tab: status card, containers with start/stop/logs, images,
compose up/ps/down (down confirms).

## Verified on THIS PC (agent :4322)
- SQLite (real backend workspace.db): 10 tables listed; projects schema
  (6 columns incl. PK) correct; ER relations found (subtasks.task_id ->
  tasks.id); SELECT query returned the 3 real projects; DROP TABLE blocked
  with the destructive-guard message.
- PostgreSQL: server process IS listening on 5432, but psql is NOT on PATH,
  so /api/db/pg/probe honestly reports unavailable with install guidance.
  pgQuery path is implemented and will work once psql exists.
- Docker: CLI 29.9.2 + Compose v5.6.0 detected; daemon NOT running, so
  status reports that honestly (containers/images endpoints need the daemon).
- REST client: GET http://127.0.0.1:8000/health via agent -> 200 with body.
- Migrations: empty folder -> empty list (no fake entries).
- Frontend tsc + production build: PASS.

Credential safety: DB connection strings and API tokens live only in the
panel/browser storage or agent env — never in frontend source, never in
the PWA cache (auth/token paths excluded since Prompt 4).
# Prompt 12 — Testing and DevOps centre

## Agent (`local-agent/src/testdeploy.ts` + endpoints)
Testing: detect (unit/integration/e2e/coverage/lint/typecheck/audit tools
per folder), run by kind (unit/integration/e2e/lint/typecheck/build/audit)
across python/javascript/typescript/dotnet/go/rust/java with real runners
(pytest, npm test, go/cargo/mvn/dotnet test, ruff, eslint, tsc, mypy when
installed, npm audit with pip-list fallback), coverage (coverage.py /
node --experimental-test-coverage / coverlet) with honest missing-tool
reports, in-memory run history (last 50, audited as test.*).
Deployment: GitHub Actions status + workflow dispatch (token in agent env),
Vercel deployments, Render services — all read via provider APIs with keys
only in agent .env (VERCEL_TOKEN / RENDER_API_KEY / GITHUB_TOKEN).
Environments dev/staging/production with domain/URL recording, deployment
history (session), production approval gate (record requires approved:true
after UI confirm; server returns 403 without it), provider rollback
guidance, .env* file listing (keys only, never values) and value-writing
with hidden-value audit.

## Frontend (FlaskConical icon -> Testing & DevOps)
Testing tab: language picker, detected tools, one-click Unit/Integration/
E2E/Lint/Typecheck/Build/Audit + Coverage, output viewer, history list.
Deployment tab: provider status cards, Actions runs + dispatch,
environment picker with production approval prompt, URL/domain recording,
deployment history with Rollback guidance, env-file manager (keys listed,
values masked).

## Verified (agent :4323, real samples)
- Python: detect (pytest/ruff) correct; unit 1 passed; lint 0 findings;
  typecheck honestly reports mypy missing; coverage honestly reports
  coverage.py missing with install hint.
- JavaScript: unit green; tsc typecheck 0 errors; build honestly FAILED
  (sample has no build script) with output captured.
- History: 7 runs recorded in session.
- Providers without tokens: Vercel/Render/Actions all configured:false
  with setup detail (no fake data).
- Production record without approval: 403 blocked; development record OK.
- Frontend tsc + production build: PASS (fixed a duplicate ghActions
  client property introduced during wiring).
# Prompt 13 — Project management and team collaboration

## Backend (models + main.py + auth.py + migrate.py)
Users (PBKDF2-hashed passwords, bearer tokens, roles admin/developer/
reviewer/viewer), project members (per-project roles), invitations
(token accept creates the account + membership), modules, milestones,
task comments, task attachments (text <=200KB + URL links), task
dependencies (blocked-by), announcements, contribution stats per user.
Projects gained archived/template/owner; tasks gained module/milestone/
start_date; docs gained author/project linkage; activity gained actor.
Health score endpoint (completion + due-today + status). Duplicate copies
tasks/modules/milestones with fresh codes; archive toggles. Admin-only
user patch/delete (require_admin). Migration adds all new tables/columns
to the existing workspace.db in place (19 tables now).

## Frontend
Projects: Duplicate, Archive/Restore, template + archived shown on cards.
Overview: health card (score bar), Modules (add/delete), Milestones
(add + click-to-advance status). Tasks: List, Kanban, **Calendar**
(grouped by due), **Timeline** (start->due sorted) views; details modal
now includes Comments, Attachments, Dependencies sections (all CRUD via
backend). Teams: real accounts (register form -> /auth/register, token in
localStorage), users table with roles + contribution counts, invitations
(create/share token/revoke), announcements (post/list). Docs page already
persists via backend (shared documentation), now with author/project fields.

## Verified (backend :8000, real DB)
- register/login/me/logout: 200s; wrong password rejected; token revoked
  after logout (401) ✓ (one bug found+fixed: UserOut needed
  from_attributes=True)
- duplicate project: NEXORA-CBA95 (template Web App) with copied tasks ✓
- archive toggle on/off ✓ · health: score 65 "At risk", modules=1 ✓
- module + milestone created ✓ · comment/attachment/dependency CRUD ✓
- announcement created + listed ✓ · invitation accept created bob13 and
  project membership (user_id 2) ✓ · contributions endpoint returns counts ✓
- Frontend tsc --force + production build: PASS

Single-developer flow unchanged: all existing screens keep working without
signing in; accounts/roles layer on top for multi-user use. No fake
collaboration — every Teams/Tasks/Projects action hits the FastAPI backend.