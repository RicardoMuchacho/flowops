---
name: verify-flowops
description: Drive FLOWOPS (the FLOWOPS kanban board + REST API) in an isolated local instance and prove user-facing behavior with screenshots, ARIA snapshots, and API read-backs. Use for /verify-flowops or whenever a change to the board, task drawer, settings, themes, or task API needs proof from a real user path.
---

# Verify FLOWOPS

FLOWOPS has two surfaces: the Next.js board at `http://localhost:3000` and the separate `pnpm worker` process. This skill covers the board UI and its REST API. Leave the user's `data/app.db` and port `3000` alone — every run uses its own disposable database and port.

The helper is `.agents/skills/verify-flowops/scripts/verify-flowops.mjs`. Run all commands from the repository root. It needs Node 22+ and a Chromium-based browser (Chrome or Edge; set `CHROME_PATH` if neither is in a standard location). It has no npm dependencies.

Before driving a feature, read `.agents/skills/verify-flowops/features/README.md` and the matching feature file.

## Launch

- `node .agents/skills/verify-flowops/scripts/verify-flowops.mjs launch --port 3417 --run-id <id>`
- Use a fresh `--run-id` per verification run (for example `create-task-20261217`) and a port no user process is using. The helper creates `data/verify/<run-id>/state/app.db`, sets `APP_DB_PATH` to it, and starts `pnpm exec next dev -p <port>` detached.
- Ready means `GET /api/tasks` returns the 5 seeded tasks; the command prints `READY <url> ... seeded tasks=5`. First start can take about 10 seconds.
- The URL is `http://localhost:<port>`, not `127.0.0.1`. Next dev's HMR WebSocket rejects the `127.0.0.1` origin in a fresh browser profile and the client components never hydrate.
- The helper drives system Chrome/Edge over Chrome DevTools Protocol in a disposable profile; no Playwright/Puppeteer install is needed. Add `--headful` to `browser start` (or set `VERIFY_HEADFUL=1`) to watch the browser window; set `CHROME_PATH` to choose a specific executable.
- Do not launch `pnpm worker` for UI verification unless the feature specifically needs it. A worker claims queued tasks, calls the OpenCode service, and can touch git/PRs/worktrees; board features are verified with the worker offline.

## Doctor

- `node .agents/skills/verify-flowops/scripts/verify-flowops.mjs doctor --port 3417 --run-id <id>`
- Run this first whenever anything looks off. It verifies the recorded server process is alive, the disposable database exists, `/api/tasks` has the seeded tasks, `/api/settings` and `/api/status` return their expected shapes, and `/` returns the FLOWOPS board.
- Expected output starts with `OK http://localhost:<port> ... tasks=5`.

## Drive

Start the isolated browser once per run; it stays attached to the disposable page so sequential clicks and typing keep their UI state:

```sh
node .agents/skills/verify-flowops/scripts/verify-flowops.mjs browser start --port 3417 --run-id <id>
```

Then use the helper subcommands. All of them accept `--run-id <id>`; `--port` is only needed by `launch` and `doctor`.

- `browser click --role button --name "Nueva tarea"` — click by ARIA role and accessible name (text, `aria-label`, or associated label). Supports `button`, `link`, `textbox`, `combobox`, `menuitemradio`, `dialog`.
- `browser click --text "Some task title"` — click the smallest visible `article`, `button`, `a`, menu item, or dialog containing that text (used for task cards).
- `browser click --selector "<css>"` — fallback when no stable role/name exists.
- `browser fill --role textbox --name "Título" --value "..."` — set an input/textarea value through React's native setter and input event. `--name` matches the label, `aria-label`, or placeholder. Use `--placeholder "Filtrar tareas…"` for the unlabeled filter box.
- `browser select --role combobox --name "Prioridad" --value "1"` — set a native `<select>`.
- `browser wait --text "..." --timeout 15000` — wait for visible text (also supports `--selector`).
- `browser snapshot --path data/verify/<id>/artifacts/<feature>/<name>.aria.txt` — write the page's accessibility tree.
- `browser screenshot --path data/verify/<id>/artifacts/<feature>/<name>.png` — write a PNG of the current viewport.
- `browser eval --js "<expression>"` — evaluate a read-only JS expression in the page (useful for `fetch("/api/tasks")` read-backs or counting visible cards).
- `browser click`/`fill`/`select` wait briefly; follow them with `browser wait` for a concrete visible string before capturing evidence.

Stable handles in this app: buttons `Nueva tarea`, `Crear tarea`, `Guardar cambios`, `Cancelar`, `Guardar`, `Cerrar`, `Configuraciones`, `Editar tarea`; dialog `Añadir al backlog` / `Editar tarea`; labels `Título`, `Descripción`, `Criterios de aceptación`, `Prioridad`, `Agente`, `Modelo`, `Repo / ruta`, `Repo / ruta por defecto`; filter placeholder `Filtrar tareas…`; lanes `Backlog`, `Queue`, `Running`, `Review`, `Done`, `Issues`; themes `Original`, `Claro`, `Oscuro`; API `/api/tasks`, `/api/tasks/:id`, `/api/tasks/:id/events?after=<seq>`, `/api/settings`, `/api/status`.

## Evidence

- Put artifacts under `data/verify/<run-id>/artifacts/<feature>/`. The helper writes `server.log` and `browser.log` in `data/verify/<run-id>/artifacts/` automatically.
- Prove the real user path: click/type in the board, then capture an ARIA snapshot and a screenshot that show the action's result. Do not mutate state through API calls and call it UI proof; API calls are for read-only cross-checks after the UI action.
- Confirm persistence with a second view: after a create/edit/move, read back through `browser eval --js "fetch('/api/tasks').then(r => r.json()).then(d => JSON.stringify(d.tasks.filter(t => t.title === '...')))"` or reload the page with `browser eval --js "location.reload()"` and wait for the change to reappear. The task must survive both the board refresh (6 s polling or reload) and a fresh read of `/api/tasks`.
- For settings, confirm both `/api/settings` and that the next task form pre-fills `Repo / ruta` with the saved value. For themes, confirm `document.documentElement.getAttribute("data-theme")` and `localStorage.getItem("flowops-theme")`.
- Capture the action and the resulting state, not only the final screen. If a precondition in a feature file is unmet, report the failure and reason; do not substitute a weaker path and call the feature verified.
- Proof artifacts are never removed by cleanup. Keep the snapshot, screenshot, and logs.

## Cleanup

- `node .agents/skills/verify-flowops/scripts/verify-flowops.mjs stop --run-id <id>`
- This kills only the browser and server PIDs recorded in that run's `state/` directory (never by process name), then removes `data/verify/<run-id>/state/`. It keeps `data/verify/<run-id>/artifacts/`.
- Run `stop` after every failed iteration too, so a broken attempt does not strand a dev server or browser profile. Confirm the evidence still exists after cleanup.
- The disposable `state/app.db` starts fresh from seed for a new run id; seeded tasks should be treated as read-only fixtures for features that do not test mutations, or restored by deleting the task created during the run.

## Helpers

- `verify-flowops.mjs launch|doctor|stop` — isolated Next dev server lifecycle and health check.
- `verify-flowops.mjs browser start|click|fill|select|wait|snapshot|screenshot|eval` — persistent headless Chromium driven over Chrome DevTools Protocol through the helper; no Playwright install needed.
- Feature recipes live in `features/`; update them with `@maintain-verification-skill` when board routes, selectors, labels, or API shapes change.
