# Edit a backlog task

Editing a backlog task lets a user change its title, description, acceptance, priority, agent, model, or repo path from the card pencil or the detail drawer, and only Backlog cards offer the edit action.

## Sub-features

- `edit-card-open` opens the edit modal from the pencil button on a Backlog card.
- `edit-drawer-open` opens the edit modal from the drawer `Editar tarea` button for a Backlog task.
- `edit-save` persists the changed fields and updates the card and drawer.
- `edit-scope` hides the edit action for tasks outside Backlog.

## How to get to it (user POV)

- On a Backlog card, choose the pencil button (`Editar tarea`).
- Open a Backlog card to show the drawer, then choose the pencil button (`Editar tarea`) in the drawer header.

## Driving it with verify-flowops

Preconditions:

- Isolated board is healthy (`doctor` prints `OK ... tasks=5`) and worker offline.
- A task titled `Verify editable task` exists in `Backlog` (create it first or use `create-task` with that title).

- **Open from card.** Choose the Backlog card's pencil button. Run `browser click --run-id <id> --role button --name "Editar tarea"`. The dialog named `Editar tarea` opens with `Título` pre-filled with the task title and the submit button reads `Guardar cambios`.
- **Change fields.** Rename the task and change priority. Run `browser fill --run-id <id> --role textbox --name "Título" --value "Verify edited task"` and `browser select --run-id <id> --role combobox --name "Prioridad" --value "3"`. The inputs show the new title and `P3 — Baja`.
- **Save.** Choose `Guardar cambios`. Run `browser click --run-id <id> --role button --name "Guardar cambios"` and `browser wait --run-id <id> --text "Verify edited task"`. The dialog closes and the Backlog card heading reads `Verify edited task` with `P3`.
- **Confirm persistence.** Read back through the API. Run `browser eval --run-id <id> --js "fetch('/api/tasks').then(r => r.json()).then(d => JSON.stringify(d.tasks.filter(t => t.title === 'Verify edited task').map(t => ({title: t.title, priority: t.priority, status: t.status}))))"`. The result contains one task with `title: "Verify edited task"`, `priority: 3`, and `status: "backlog"`.
- **Open from drawer.** Open the edited card and use the drawer pencil. Run `browser click --run-id <id> --text "Verify edited task"`, then `browser click --run-id <id> --role button --name "Editar tarea"`. The same edit dialog opens pre-filled with `Verify edited task`.
- **Edit scope.** Close the dialog, open a seeded Review task, and inspect the drawer actions. Run `browser click --run-id <id> --role button --name "Cancelar"`, `browser click --run-id <id> --text "Documentar el endpoint de exportación de sesiones"`. The drawer opens for that task and has no `Editar tarea` button in its header.
- **Proof.** Capture the saved board state. Run `browser snapshot --run-id <id> --path data/verify/<id>/artifacts/edit-task/board.aria.txt` and `browser screenshot --run-id <id> --path data/verify/<id>/artifacts/edit-task/board.png`. The artifacts identify FLOWOPS and `Verify edited task`.

## Gotchas

- The card pencil click must not bubble into opening the drawer; if the drawer opens instead, target the pencil with `--role button --name "Editar tarea"` while the card is in Backlog.
- Editing is only offered for `backlog` tasks; tasks in `Review`, `Done`, or `Issues` do not show the edit control.
- A paused edit modal closes with `Escape`; that discards the draft.
- Restore or delete `Verify edited task` during cleanup; keep proof artifacts.
