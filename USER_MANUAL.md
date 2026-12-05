# NEXORA — User Manual

## What NEXORA is
A team development workspace: projects, tasks, a VS Code-inspired code
editor (Monaco) connected to your real PC via the Windows Local Agent,
Git/GitHub, databases, API testing, Docker, testing/DevOps, and an AI
assistant. Runs as an installable PWA.

## First run (5 minutes)
1. Backend: cd backend → .\.venv\Scripts\Activate.ps1 → python -m uvicorn app.main:app --port 8000 --reload
2. Frontend: cd frontend → npm run dev → open http://localhost:5173/
3. (Optional, for real files) Agent: cd local-agent → Copy-Item .env.example .env → notepad .env (set AGENT_PAIRING_CODE) → npm run dev
4. In the app: Code Workspace → Connect local agent → Test connection → Pair device → type a folder path → Open folder.

## Everyday screens
- Overview: health counts, projects, my tasks, activity.
- Projects: create/edit/duplicate/archive; open Overview for health score, modules, milestones.
- My Tasks: List / Board (Kanban) / Calendar / Timeline; open Details for subtasks, comments, attachments, dependencies.
- Teams: create user accounts (roles admin/developer/reviewer/viewer), invitations, announcements, contribution counts.
- Code Workspace: Monaco editor (tabs, split, Ctrl+P palette, F2/F12), explorer (drag-drop moves), Search & Replace, Source Control (Git + GitHub), Run (dev servers/processes), Extensions (built-in), Solution Explorer (.NET), SQL, Toolchain Manager, Database/API/Docker centre, Testing & DevOps, AI Assistant (needs a key in agent .env).
- Repository / Pull Requests / Issues: workspace-level Git mirrors (real Git CLI lives in Code Workspace Source Control).
- Docs / Discussions / Activity / Analytics / Settings: shared knowledge and insights; Settings can load demo data and test the backend link.

## Keyboard shortcuts (editor)
Ctrl+P commands+files · Ctrl+S save · Ctrl+F find · Ctrl+H replace ·
Ctrl+G go to line · Shift+Alt+F format · F12 definition · F2 rename ·
Shift+F12 references · Alt+click multiple cursors · Ctrl+K global search.

## Offline & sync
Installed PWAs cache the shell and read-only metadata. Task/project writes
made offline queue on the device and sync automatically on reconnect
(status bar shows queued count). The agent needs the PC awake and the
agent window running for file/Git features.

## Safety rules to remember
- Deletes ask twice; destructive SQL is blocked unless confirmed.
- Pull/branch-switch refuse with uncommitted work (commit first).
- Tokens live in local-agent/.env on this PC only — never share that file.
