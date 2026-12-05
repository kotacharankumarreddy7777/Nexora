# NEXORA â€” Project Rules (Prompt 15, binding for all future work)

These 20 rules govern every change to this workspace. They were set by the
project owner in Prompt 15 and override convenience shortcuts.

1. **Existing application.** NEXORA is a live product, not a disposable demo.
   Treat every file as production code.
2. **Preserve the Stitch design.** The light glassmorphism design in
   `design-reference/` (5 HTML screens + design system) is the visual
   source of truth. Never restyle away from it without approval.
3. **No deletions without approval.** Never delete working functionality,
   files, or data without explicit owner approval.
4. **Inspect before modifying.** Always read the current file/structure
   before editing it.
5. **Real APIs + persistence.** Every feature must persist through the
   FastAPI/SQLite backend or the local agent. Browser-only state is only
   acceptable for ephemeral UI (selection, panel tabs).
6. **No fake buttons.** Every button must perform a real action or be
   removed. Disabled-with-reason is acceptable; dead clicks are not.
7. **No simulated file operations.** Files are read/written on disk via the
   Windows Local Agent. The only exception is the clearly-labelled
   pre-connection demo placeholder (see Rule 8 note in FEATURE_CHECKLIST).
8. **No simulated terminal output.** Terminal output comes from real
   processes via the agent. Welcome text must say so.
9. **No fake GitHub sync.** Remote operations go through the GitHub REST
   API with a real token from `local-agent/.env`; without a token the UI
   honestly reports "not connected".
10. **Never expose secrets.** Keys/tokens live only in `local-agent/.env`
    or backend env. Never in frontend source, never in the PWA cache
    (sw.js excludes auth/token paths), never logged with values.
11. **Modular, reusable code.** Shared UI in `components/ui.tsx`, shared
    types in `types.ts`/`api/client.ts`, IDE features in `ide/` modules,
    agent features in `local-agent/src/*.ts`, backend in small modules.
12. **Validation + error handling.** Pydantic enums/ranges, client form
    validators, agent path/command validation, load/error/empty states
    on every screen.
13. **Test every major feature.** Backend: pytest suite. Agent/frontend:
    live API probes + tsc/build. Report actual results, never summaries
    without evidence.
14. **Fix errors before proceeding.** Diagnose root causes (logs, bytes,
    stacks); never bypass with placeholders or swallowed exceptions
    presented as success.
15. **Keep documentation updated.** IMPLEMENTATION_STATUS.md and
    FEATURE_CHECKLIST.md after every phase; guides in repo root.
16. **Runnable after every phase.** Backend/frontend/agent must start and
    pass their checks before the phase is declared done.
17. **Evidence before claims.** "Works" requires a test result in the
    phase report. Environment-gated features say so explicitly.
18. **No full rewrites without approval.** Extend modularly; back up to
    `%TEMP%\kilo\md1106-promptN-backup-*` before risky edits.
19. **Exact Windows commands.** Docs use full `cd "..."` paths and
    copy-pasteable PowerShell for this machine's layout.
20. **Beginner-friendly steps.** Manual steps are numbered, plain-language.

## Operating notes
- Python: always 3.12 (`py -3.12`, `backend\.venv`). Node 24.
- Ports: frontend 5173 (dev) / 4173 (preview), backend 8000, agent 4317.
- Destructive actions require confirmation (UI + server guards).
- Agent binds 127.0.0.1 only. Pairing code lives in `local-agent\.env`.
