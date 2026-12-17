# FLOWOPS — Agent Task Console

Tablero kanban donde un agente de IA recoge las tareas y las resuelve.

> Estado actual: **Fase 0 + 1 + 2 + 3** y auto-merge con review — board
> funcional, worker que ejecuta al agente con OpenCode y publicación automática
> en una rama (con PR si hay GitHub + `gh`).

## Arquitectura y flujo automático

FLOWOPS tiene dos procesos que comparten la misma base SQLite: el **board
Next.js** (interfaz de entrada y observabilidad) y el **worker** (agente en
segundo plano). Un ticket entra por el board, el worker lo reclama, el agente
trabaja en un worktree aislado y el resultado vuelve al board como una PR lista
para revisar o ya mergeada.

```mermaid
flowchart LR
    subgraph UX["Board y usuario"]
        USER["Usuario"]
        BOARD["Board Next.js<br/>Backlog · Queue · Running · Review · Done · Issues"]
        DRAWER["Drawer + timeline<br/>polling cada 2 s"]
    end

    API["API REST<br/>/api/tasks · /api/status · /api/settings"]

    subgraph DB["SQLite · data/app.db"]
        TASKS[("tasks")]
        EVENTS[("task_events")]
        META[("meta<br/>heartbeat y ajustes")]
    end

    subgraph WORKER["Worker · scripts/worker.mts"]
        LOOP["Sondeo cada 2 s<br/>claimNextQueuedTask()"]
        AGENT["Sesión OpenCode<br/>agente + auto-permisos"]
        REVIEW["Sesión OpenCode<br/>reviewer (opcional)"]
    end

    subgraph GIT["Git / GitHub"]
        WT["Worktree aislado<br/>rama flowops/id-slug"]
        PR["Commit · push · PR"]
        MERGE["gh pr merge"]
    end

    USER -->|"crea, edita o mueve"| BOARD
    BOARD <-->|"REST"| API
    API <--> TASKS
    API <--> META
    BOARD -.->|"abre"| DRAWER
    DRAWER -.->|"lee eventos"| EVENTS
    TASKS -->|"siguiente tarea en Queue"| LOOP
    LOOP -->|"queued → running"| AGENT
    AGENT --> WT
    WT -->|"diff"| PR
    PR -->|"FLOWOPS_AUTOMERGE=1"| REVIEW
    REVIEW -->|"APROBAR"| MERGE
    MERGE -->|"Done"| TASKS
    REVIEW -->|"RECHAZAR o duda"| TASKS
    AGENT -->|"eventos"| EVENTS
    REVIEW -->|"eventos"| EVENTS
    LOOP <-->|"heartbeat cada 5 s"| META
```

### Ciclo de vida de una tarea

```mermaid
flowchart LR
    A["Backlog<br/>ticket creado"] -->|"drag & drop o Mover a"| B["Queue<br/>en cola"]
    B -->|"worker: claim atómico"| C["Running<br/>agente OpenCode"]
    C -->|"commit + push + PR"| D["Review<br/>PR abierta"]
    C -->|"error o timeout de 20 min"| E["Issues<br/>bloqueada"]
    D -->|"FLOWOPS_AUTOMERGE=1<br/>reviewer APRUEBA"| F["Done<br/>PR mergeada"]
    D -.->|"rechazo, duda o sin AUTOMERGE"| H["Revisión humana<br/>desde el board"]
    H -->|"merge manual"| F
```

1. El usuario crea el ticket en **Backlog** y lo mueve a **Queue**.
2. El worker reclama la siguiente tarea `queued` (por prioridad y antigüedad),
   la pasa a **Running** y crea su worktree y rama `flowops/...`.
3. Una sesión de OpenCode resuelve la tarea con permisos auto-aprobados; sus
   pasos quedan en `task_events` y se ven en vivo en el drawer.
4. El worker hace commit, push y abre la PR con `gh`. Si no hay remoto o `gh`,
   la tarea igualmente pasa a **Review** con los eventos `pr.skipped`.
5. Con `FLOWOPS_AUTOMERGE=1`, una segunda sesión de OpenCode revisa el diff y
   emite `VEREDICTO: APROBAR` o `RECHAZAR`. Solo con aprobación (y sin rutas
   sensibles) se mergea la PR y la tarea pasa a **Done**; en cualquier otro
   caso queda en **Review** para una persona.
6. El board refresca tareas cada 6 s y el timeline cada 2 s; el heartbeat del
   worker se muestra como **online / offline**.

## Stack

- **Next.js 16** (App Router) + React 19 + TypeScript
- **Tailwind CSS v4**
- **SQLite** vía el módulo integrado `node:sqlite` (sin dependencias nativas)
- **OpenCode** headless vía `@opencode/client`
- Drag & drop nativo HTML5 (sin librerías)

## Arrancar

Necesitas el servicio de OpenCode en marcha (`opencode` / `opencode serve`).

```bash
pnpm install

# terminal 1 — interfaz
pnpm dev                 # http://localhost:3000

# terminal 2 — worker de agentes
pnpm worker              # o pnpm worker:watch en desarrollo
```

Para probar el build de producción:

```bash
pnpm build
pnpm start
pnpm worker
```

La base de datos se crea sola en `data/app.db` (ignorada por git) y se
siembra con 5 tareas de ejemplo la primera vez.

## Flujo de ramas

| Rama | Uso |
| ---- | --- |
| `prod` | Producción. Solo recibe merges desde `develop` mediante PR (releases). |
| `develop` | Integración y rama por defecto. Todo el trabajo va aquí. |

- El worker crea el worktree y la rama de cada tarea **desde la rama por
  defecto** (`develop`) y abre la PR contra ella.
- Puedes forzar otra base con `FLOWOPS_BASE_BRANCH=develop`.
- Recomendado en `prod`: PR obligatoria, 1 aprobación, conversaciones resueltas,
  sin force-push ni borrado. En `develop`: PR obligatoria, sin aprobación
  (permite integrar rápido), sin force-push ni borrado.
- En repos **privados**, GitHub exige plan Pro para branch protection/rulesets.
  Alternativas: hacer el repo público o aplicar las reglas manualmente.

## Qué incluye (Fase 1)

- Board con 6 carriles: `Backlog`, `Queue`, `Running`, `Review`, `Done`, `Issues`.
- Crear tareas (título, descripción, criterios, prioridad, agente, modelo, repo).
- Drag & drop entre carriles con actualización optimista.
- Panel de detalle con metadatos, cambio de estado, borrado y timeline del agente.
- Buscador/filtro y refresco automático cada 6 s.
- API REST: `GET/POST /api/tasks`, `GET/PATCH/DELETE /api/tasks/:id`.

## Qué incluye (Fase 2)

- Worker en `scripts/worker.mts` que sondea la cola cada 2 s y reclama la
  siguiente tarea de forma atómica (`queued → running`).
- Crea una sesión de OpenCode por tarea en el directorio de `repo_path`
  (si está vacío usa `data/workspace`, o `FLOWOPS_WORKDIR`).
- Envía un prompt con título, contexto y criterios de aceptación.
- Se suscribe al stream de eventos y guarda en `task_events`: pasos, uso de
  herramientas, permisos, mensajes finales y resultado.
- Auto-aprueba las peticiones de permiso (modo autónomo).
- Al terminar con éxito mueve la tarea a `Review` y guarda el resumen del
  agente; si falla o expira (20 min) la mueve a `Issues`.
- Heartbeat del worker visible en el board (`worker online / offline`).
- Timeline en vivo en el panel de detalle (polling cada 2 s).
- Endpoints nuevos: `GET /api/tasks/:id/events?after=<seq>` y `GET /api/status`.

> El worker procesa una tarea cada vez. Sin `FLOWOPS_AUTOMERGE`, la revisión
> humana sigue siendo obligatoria antes de mergear.

## Qué incluye (Fase 3)

- **Worktree por tarea**: si `repo_path` apunta a un repo git, el agente trabaja
  en un worktree aislado en `data/worktrees/<id>` sobre una rama
  `flowops/<id>-<slug>`. La rama base es la rama por defecto del repo
  (`origin/HEAD`, normalmente `develop`) o `FLOWOPS_BASE_BRANCH`.
- **Commit automático** de los cambios del agente con mensaje
  `flowops: <título>`.
- **Push** de la rama a `origin` si existe remoto.
- **PR automática** con `gh pr create` cuando el remoto es GitHub, `gh` está
  instalado y autenticado. El enlace se guarda en la tarea y se muestra en el
  drawer.
- Si falta `gh`, no hay remoto o el remoto no es GitHub, la tarea pasa igualmente
  a **Review** con una nota en el resumen y eventos `git.*` / `pr.skipped`.
- Eventos nuevos en el timeline: `worktree.created`, `git.committed`,
  `git.pushed`, `pr.created`, `pr.skipped`, etc.

## Auto-merge con review (Fase 4, parcial)

Con `FLOWOPS_AUTOMERGE=1` el worker añade un paso después de crear la PR:

1. Rechaza sin consultar al modelo si el diff toca `.github/workflows/`, `.env*`
   (salvo ficheros de ejemplo), claves (`*.pem`, `*.key`, …) o claves SSH.
2. Abre una segunda sesión de OpenCode como reviewer sobre
   `git diff <base>...HEAD`. El reviewer debe responder `VEREDICTO: APROBAR` o
   `VEREDICTO: RECHAZAR`.
3. Si aprueba, ejecuta `gh pr merge <url> --squash` (configurable) y mueve la
   tarea a `Done`. Si rechaza, comenta los motivos en la PR y la deja en
   `Review`. Cualquier duda (sin veredicto, timeout, conflicto, checks rojos)
   también la deja en `Review`: nunca se mergea a ciegas.

| Variable | Default | Uso |
| --- | --- | --- |
| `FLOWOPS_AUTOMERGE` | `0` | activa el paso (`1` o `true`) |
| `FLOWOPS_REVIEW_MODEL` | modelo de la tarea | modelo del reviewer |
| `FLOWOPS_MERGE_STRATEGY` | `squash` | `squash`, `merge` o `rebase` |
| `FLOWOPS_MERGE_AUTO` | `0` | usa `gh pr merge --auto` y deja la tarea en `Review` hasta que GitHub mergee |

Requisitos en GitHub: el usuario de `gh` debe poder mergear; con "PR
obligatoria + 0 aprobaciones" en `develop` funciona. Si se exige 1 aprobación,
el bot no puede aprobar su propia PR (haría falta una segunda cuenta o token).
`--auto` requiere activar "Allow auto-merge" en el repo.

### Requisitos para PR en GitHub

No hace falta ningún MCP: el worker usa los CLIs directamente.

```bash
# instala GitHub CLI (Windows)
winget install --id GitHub.cli
# autentícate una vez
gh auth login
# permite que git use el token de gh en los push (sin prompts)
gh auth setup-git
```

El worker detecta `gh` automáticamente aunque el proceso tenga un PATH antiguo:
prueba `gh` en el PATH, las rutas habituales de Windows y la variable
`FLOWOPS_GH` (ruta explícita al ejecutable). El repo de `repo_path` debe tener
`origin` apuntando a GitHub y la rama base ya publicada. Sin `gh`, todo funciona
igual menos la creación del PR.

## Estructura

```
scripts/
  worker.mts                 # worker de agentes (OpenCode headless)
src/
  app/
    page.tsx                 # render del board
    api/tasks/route.ts       # listar + crear
    api/tasks/[id]/route.ts  # leer + actualizar + borrar
    api/tasks/[id]/events/   # timeline del agente
    api/status/route.ts      # heartbeat del worker
  components/
    board.tsx                # estado, drag & drop, carriles
    task-card.tsx
    task-modal.tsx
    task-drawer.tsx          # detalle + timeline
    icons.tsx
  lib/
    db.ts                    # SQLite: esquema, seed, queries, eventos
    git.ts                   # worktree, commit, push y PR (git/gh)
    types.ts                 # Task, TaskEvent, estados, columnas
    tokens.ts                # mapeos de color
    format.ts                # fechas / ids
```

## Modelo de datos

`tasks`: id, title, description, acceptance, status, priority, agent, model,
repo_path, branch, pr_url, summary, session_id, timestamps.

`task_events`: id, task_id, type, payload, created_at (timeline de ejecución).

`meta`: clave/valor para seed, heartbeat y estado del worker.

## Roadmap

| Fase | Entregable |
| ---- | ---------- |
| 0 | Base Next.js + SQLite ✅ |
| 1 | Board CRUD + drag & drop ✅ |
| 2 | Worker + OpenCode, sesión por tarea y logs en vivo ✅ |
| 3 | Worktree por tarea, commit, push y PR (`gh`) ✅ |
| 4 | Auto-merge con review ✅; sendback con feedback, cancelar, permisos |
| 5 | Reintentos, timeouts, concurrencia, auth y Docker |
