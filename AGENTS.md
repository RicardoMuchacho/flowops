<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

# FLOWOPS — instrucciones para agentes

## Objetivo del proyecto

FLOWOPS es un **flujo automático de resolución de tickets de principio a fin**: un ticket entra, se encola, un agente OpenCode lo resuelve en un worktree aislado y el sistema hace commit, push y abre la PR sin intervención manual. El tablero kanban (Next.js 16 App Router + React 19 + Tailwind v4) es la interfaz de entrada y observabilidad del flujo, no el producto en sí. Al priorizar cambios, favorece automatizar el proceso completo (entrada, ejecución, git/PR, estados) frente a pasos manuales en el board. Todo el texto de UI/errores está en español.

## Comandos

- Paquetes con `pnpm` (pnpm 11). No hay script de tests ni de typecheck: `pnpm lint` (eslint) y `pnpm exec tsc --noEmit`.
- Dos procesos separados que comparten la misma SQLite: `pnpm dev` (board) y `pnpm worker` / `pnpm worker:watch` (agente). El worker necesita un servicio OpenCode activo (`opencode serve`); falla al arrancar si `discover()` no lo encuentra.
- No hay que tocar `data/` ni `next-env.d.ts`; están ignorados. `data/app.db` se crea y siembra solo al primer acceso.

## Arquitectura

- `src/lib/db.ts` es la única capa de datos: `node:sqlite` (`DatabaseSync`), WAL, sin ORM ni migraciones versionadas. `migrate()` solo hace `CREATE TABLE IF NOT EXISTS`; si cambias columnas en una DB existente, añade migración manual (borrar `data/app.db` solo vale en local). Singleton en `globalThis.__flowopsDb` por proceso; ambos procesos deben ejecutarse con el mismo `cwd` (o mismo `APP_DB_PATH`).
- `scripts/worker.mts`: bucle secuencial (una tarea a la vez cada 2 s), heartbeat en `meta` cada 5 s, timeout de 20 min. `claimNextQueuedTask()` es el claim atómico `queued → running` ordenado por `priority ASC, created_at ASC`. Auto-aprueba todos los permisos (`decision: "always"`). Al terminar mueve a `review` o `blocked` (la columna `blocked` se muestra como "Issues"); con `FLOWOPS_AUTOMERGE=1` una segunda sesión OpenCode revisa el diff y, si responde `VEREDICTO: APROBAR` (y no toca rutas sensibles), el worker mergea la PR y mueve la tarea a `done`; en cualquier otro caso queda en `review` y `done` lo pone el usuario. Emite eventos a `task_events` que el drawer hace polling vía `?after=<seq>`.
- `src/lib/git.ts`: si `repoPath` es un repo git crea worktree en `data/worktrees/<id8>` con rama `flowops/<id8>-<slug>` desde la rama base (`origin/HEAD`, fallback `main`/`master`, o `FLOWOPS_BASE_BRANCH`); commit `flowops: <título>`, push si hay `origin` y `gh pr create` si el remoto es GitHub y `gh` está autenticado. Sin repo, trabaja en `data/workspace` y no hace git. Si falta `gh`/remoto, la tarea igualmente pasa a `review` con eventos `pr.skipped`.
- `src/lib/types.ts` define estados reales (`backlog|queued|running|review|done|blocked`), prioridades (1 alta, 2, 3) y `COLUMNS` (label "Queue"/"Issues"). `src/lib/settings.ts` guarda ajustes (`defaultRepoPath`) en la tabla `meta`.
- API en `src/app/api/`: `tasks`, `tasks/[id]`, `tasks/[id]/events`, `status` (heartbeat online si <12 s), `settings`. En Next 16 los `params` son `Promise` y los GET que leen SQLite deben llamar `await connection()` para no quedar cacheados (`cacheComponents: true` en `next.config.ts`). Alias `@/*` → `src/*`.
- Componentes cliente en `src/components/` (estado y polling en `board.tsx`, timeline en `task-drawer.tsx`). Sin librerías de DnD/estado/UI propias; estilos Tailwind v4 vía loader de turbopack.

## Variables de entorno

`APP_DB_PATH`; en worker: `FLOWOPS_WORKDIR` (scratch), `FLOWOPS_WORKTREES`, `FLOWOPS_BASE_BRANCH`, `FLOWOPS_PROVIDER` (por defecto `opencode` si el modelo no es `provider/id`), `FLOWOPS_GH` (ruta a `gh`), `FLOWOPS_AUTOMERGE` (`1` activa reviewer + merge), `FLOWOPS_REVIEW_MODEL`, `FLOWOPS_MERGE_STRATEGY` (`squash` por defecto) y `FLOWOPS_MERGE_AUTO` (`1` usa `gh pr merge --auto`).

## Convenciones de repo

- `develop` es la rama por defecto: todo el trabajo va ahí vía PR; `prod` solo recibe merges desde `develop`. Las ramas `flowops/...` las crea el worker.
- El README describe Fases 0–3 y puede quedarse atrás (p. ej. omite `settings`/`theme-menu` y llama "Issues" al estado `blocked`); contrasta con el código antes de fiarte.
