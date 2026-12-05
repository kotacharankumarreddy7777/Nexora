
# NEXORA

A runnable starter implementation based on the supplied Stitch design and the confirmed product specification.

## Included
- React + TypeScript + Vite workspace UI
- Light glassmorphism / leaf-green design system from the Stitch export
- Dashboard, Projects, Tasks, Code Workspace, Repository, Pull Requests, Issues, Documentation, Discussions, Activity, Analytics and Settings views
- Monaco code editor with local demo files, tabs, explorer, search, terminal panel and preview panel
- Installable PWA shell (HTTPS or localhost required)
- FastAPI backend with SQLite persistence for projects and tasks
- Windows Local Development Agent (Node.js) with pairing token, folder selection, safe file APIs and allow-listed commands
- Original Stitch HTML exports and design system preserved in `design-reference/`

## Requirements
- Windows 10/11
- Node.js 20+
- Python 3.11+
- Git (optional)
- For native language support, install the relevant SDK/compiler separately (Python, .NET, JDK, Node, C/C++, etc.).

## Run the frontend
```powershell
cd frontend
npm install
npm run dev
```
Open the localhost URL printed by Vite.

## Run the backend
Open another PowerShell:
```powershell
cd backend
py -3.11 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```
API docs: http://127.0.0.1:8000/docs

## Run the Windows Local Development Agent
Open another PowerShell:
```powershell
cd local-agent
npm install
Copy-Item .env.example .env
npm run dev
```
The agent listens on 127.0.0.1:4317 by default. Set `AGENT_TOKEN` in `.env` and enter the same token in the Code Workspace connection panel. The agent only accesses a folder explicitly selected through its API. Command execution is restricted to a small allow-list and requires an explicit request from the UI.

## PWA installation
Run the frontend on localhost or deploy it over HTTPS. In Chrome/Edge, use the install icon in the address bar or browser menu.

## Important implementation boundaries
This is a working foundation, not a finished replacement for Microsoft VS Code or Visual Studio. Monaco supplies the editor surface; language intelligence, debugging and native designers require compatible language servers, adapters and installed Windows tools. The current local agent implements a restricted foundation; do not expose it to the public internet. Before production use, add hardened pairing, per-command approval, audit logging, OS-level sandboxing, secure token storage, automated tests, database migrations, backups and deployment secrets management.
