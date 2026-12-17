# Create a task

Creating a task lets a user add a card to Backlog from the header modal, choose priority, agent, model, and repo path, cancel an unfinished draft, and see the saved task after reload and from the API.

## Sub-features

- `create-open` opens an empty task modal from the header `Nueva tarea` button.
- `create-save` persists title, description, acceptance, priority, agent, model, and repo path in Backlog.
- `create-validation` keeps `Crear tarea` disabled until a non-blank title is entered.
- `create-cancel` closes the modal without saving.
- `create-prefill` pre-fills `Repo / ruta` with the saved default repo path.

## How to get to it (user POV)

- Choose `Nueva tarea` in the board header.

## Driving it with verify-flowops

Preconditions:

- Isolated board is healthy (`doctor` prints `OK ... tasks=5`) and worker offline.
- No task is titled `Verify release checklist`.
- `defaultRepoPath` is empty unless this recipe tests pre-fill.

- **Open modal.** Choose `Nueva tarea`. Run `verify-flowops.mjs browser click --run-id <id> --role button --name "Nueva tarea"`. A dialog named `Añadir al backlog` appears with focus in `Título`; `Crear tarea` is disabled.
- **Enter fields.** Fill title and description. Run `browser fill --run-id <id> --role textbox --name "Título" --value "Verify release checklist"` and `browser fill --run-id <id> --role textbox --name "Descripción" --value "Created by the verification skill"`. The typed values are visible in the inputs.
- **Set metadata.** Choose priority P1 and agent `verify-agent`. Run `browser select --run-id <id> --role combobox --name "Prioridad" --value "1"` and `browser fill --run-id <id> --role textbox --name "Agente" --value "verify-agent"`. `Prioridad` shows `P1 — Alta` and the agent input shows `verify-agent`.
- **Save.** Choose `Crear tarea`. Run `browser click --run-id <id> --role button --name "Crear tarea"` and `browser wait --run-id <id> --text "Verify release checklist"`. The dialog closes and an `article` card titled `Verify release checklist` appears in `Backlog` with `P1` and `verify-agent`.
- **Confirm persistence.** Read back through the API. Run `browser eval --run-id <id> --js "fetch('/api/tasks').then(r => r.json()).then(d => JSON.stringify(d.tasks.filter(t => t.title === 'Verify release checklist').map(t => ({title: t.title, status: t.status, priority: t.priority, agent: t.agent, description: t.description}))))"`. The result contains one task with `status: "backlog"`, `priority: 1`, `agent: "verify-agent"`, and the saved description.
- **Reload proof.** Reload the page and wait. Run `browser eval --run-id <id> --js "location.reload()"`, then `browser wait --run-id <id> --text "Verify release checklist"`. The card is still visible in `Backlog`.
- **Cancel draft.** Reopen the modal, type `Discard me`, and choose `Cancelar`. Run `browser click --run-id <id> --role button --name "Nueva tarea"`, `browser fill --run-id <id> --role textbox --name "Título" --value "Discard me"`, and `browser click --run-id <id> --role button --name "Cancelar"`. The dialog closes and no card titled `Discard me` exists.
- **Proof.** Capture the board with the saved card. Run `browser snapshot --run-id <id> --path data/verify/<id>/artifacts/create-task/board.aria.txt` and `browser screenshot --run-id <id> --path data/verify/<id>/artifacts/create-task/board.png`. Both show FLOWOPS, `Backlog`, and `Verify release checklist`.

## Gotchas

- `Crear tarea` stays disabled until `Título` has non-whitespace text; fill the title before clicking it.
- Titles are trimmed on save; assert the rendered card, not the draft input.
- Backlog also holds the three seeded tasks; do not assert that the new card is the only card in `Backlog`.
- Delete the created task during fixture cleanup, or use a fresh run id; keep evidence artifacts.
