# NEXORA Windows Local Development Agent — Beginner Guide (Prompt 5)

What it does: the agent runs on THIS Windows laptop and lets the installed
NEXORA PWA (browser app) open real project folders, edit real files, search,
run allow-listed commands, inspect Git, and manage dev servers — safely.

## One-time setup (5 minutes)
1. Open PowerShell and go to the agent folder:
     cd "C:\Users\ASUS\Desktop\NEXORA_Development_Workspace_Complete_Starter\NEXORA_Development_Workspace\local-agent"
2. Create your settings file and edit it:
     Copy-Item .env.example .env
     notepad .env
   Set a long random code (this is your pairing password — keep it secret):
     AGENT_PAIRING_CODE=pick-something-long-and-random-123
   Leave the other lines as they are. Save and close Notepad.
3. Install dependencies (first time only):
     npm install
4. Start the agent:
     npm run dev
   You should see:  NEXORA Local Agent v2 listening on http://127.0.0.1:4317
   Keep this window open while you work. Ctrl+C stops it.

## Pair the PWA (first time, 30 seconds)
1. Open the NEXORA app: http://localhost:5173/  (or the installed PWA).
2. Go to Code Workspace (left sidebar).
3. Click "Connect local agent".
4. Type the SAME pairing code from your .env file, click "Test connection",
   then "Pair device". The app stores your device token on this PC only.
5. Type your project folder path exactly, for example:
     C:\Users\ASUS\Desktop\my-project
   Click "Open folder". Real files now appear in the explorer.

## Everyday use
- Click a file to edit it; "Save to disk" writes it for real.
- New file / Rename / Delete act on real files (delete asks twice: browser
  confirm + the agent requires confirm=DELETE).
- Search box (explorer) searches file contents across the project.
- Terminal runs allow-listed tools only: git, npm, npx, node, python, py,
  dotnet, tsc, vite, tsx. Dangerous flags (-e, -c, shells) are blocked.
- "Start dev server" runs `npm run dev` in the folder; processes can be
  stopped from the terminal panel chips.
- Source Control panel shows branch/dirty state; Output shows watched file
  changes (external edits made in Notepad/VS Code appear within ~2 seconds).
- Revoke a device: Settings is not needed — ask the agent admin (you) to
  restart the agent and re-pair; revoked tokens stop working immediately.

## Security (please read)
- The agent listens ONLY on 127.0.0.1 (this PC). Never change AGENT_HOST to
  0.0.0.0 and never port-forward it.
- Every request needs a paired device token (stored hashed, timing-safe
  comparison). Wrong codes are rejected and logged.
- All paths are validated against the folder you opened (symlink-aware) —
  nothing outside that folder can be read, written or deleted.
- Deletes require confirm=DELETE. Terminal commands are allow-listed with
  argument limits, blocked dangerous flags, timeouts and output caps.
- Every action is written to local-agent\audit.log (and GET /api/audit).
- .env holds your pairing code — never share it, never commit it (it is in
  .gitignore). To rotate: change the code, restart, re-pair devices.

## Troubleshooting
- "Agent not reachable": the npm run dev window is closed, or wrong port.
- "Incorrect pairing code": .env code differs from what you typed (check
  spaces). Restart the agent after editing .env.
- "No project folder selected": open a folder first (step 5 above).
- Port in use: another agent is running — stop it with Ctrl+C, or change
  AGENT_PORT in .env (and the URL in the app) to e.g. 4318.

## Files
- src/index.ts — HTTP server + all API routes
- src/security.ts — device pairing/registration/revocation (hashed tokens)
- src/fsx.ts — safe filesystem (traversal-proof), search, tree
- src/process.ts — allow-listed commands, processes, port checks
- src/git.ts — git status/log/branches/diff-stat
- src/tools.ts — compiler/SDK detection (Node, npm, Git, Python, .NET)
- src/audit.ts — audit log (memory + audit.log file)
