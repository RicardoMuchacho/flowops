# Move a task and inspect detail

The task detail drawer shows a task's metadata, description, acceptance criteria, PR link, and agent timeline, and lets a user move the task to any lane without dragging; the lane change persists and updates the board counters.

## Sub-features

- `drawer-open` opens the detail drawer from a task card and closes it from the header button.
- `drawer-move` moves a task to another lane from the `Mover a` buttons.
- `drawer-timeline` polls the task event timeline and shows an empty state when no events exist.
- `drawer-delete` deletes a task after the browser confirmation.
- `board-stats` updates the header Cola/Activas/Review counters after a move.

## How to get to it (user POV)

- Click any task card to open its detail drawer.
- In the drawer, choose one of the `Mover a` lane buttons (`Backlog`, `Queue`, `Running`, `Review`, `Done`, `Issues`).
- Choose `Borrar` to delete the task after confirming.

## Driving it with verify-flowops

Preconditions:

- Isolated board is healthy (`doctor` prints `OK ... tasks=5`) and worker offline.
- Choose a seeded Backlog task, for example `Migrar el formulario de alta a validación con Zod`.

- **Open drawer.** Click the task card. Run `browser click --run-id <id> --text "Migrar el formulario de alta a validación con Zod"`. A dialog opens with the task title as heading, the `Mover a` grid, metadata, and `Timeline del agente` showing `en espera` for a task without events.
- **Move to Queue.** Choose `Queue`. Run `browser click --run-id <id> --role button --name "Queue"` and `browser wait --run-id <id> --text "Queue"`. The drawer marks `Queue` as active and the header `Cola` readout shows `01` until polling refreshes.
- **Confirm persistence.** Read back through the API. Run `browser eval --run-id <id> --js "fetch('/api/tasks').then(r => r.json()).then(d => JSON.stringify(d.tasks.filter(t => t.title === 'Migrar el formulario de alta a validación con Zod').map(t => ({title: t.title, status: t.status}))))"`. The result shows `status: "queued"`.
- **Reload proof.** Close the drawer, reload, and check the card lane. Run `browser click --run-id <id> --role button --name "Cerrar"`, `browser eval --run-id <id> --js "location.reload()"`, and `browser wait --run-id <id> --text "Migrar el formulario de alta a validación con Zod"`. The card remains rendered under `Queue` (the Queue lane count still includes it) after reload.
- **Timeline read-back.** Query the events endpoint for a task. Run `browser eval --run-id <id> --js "fetch('/api/tasks/' + document.querySelector('article').dataset.id + '/events?after=0').catch(() => null)"` only when you have a known task id from `/api/tasks`; for a seeded task without events the response is `{"events":[]}`.
- **Delete proof.** For a task created by the run, reopen it, choose `Borrar`, and confirm. The helper's click does not dismiss native confirm dialogs; if the dialog is pending, use a task created for cleanup rather than a seeded task, or delete the created task through the board after handling the dialog manually in the browser. Seeded tasks must be left intact for repeat runs.
- **Proof.** Capture the drawer before closing. Run `browser snapshot --run-id <id> --path data/verify/<id>/artifacts/move-task/drawer.aria.txt` and `browser screenshot --run-id <id> --path data/verify/<id>/artifacts/move-task/drawer.png`. The artifacts show FLOWOPS, the task title, `Mover a`, and the metadata/timeline sections.

## Gotchas

- Moving a task to `Queue` makes it claimable if a worker is running; keep the worker offline for board verification.
- The header readouts refresh from the 6 s task polling; assert the card's lane via the drawer or `/api/tasks` rather than relying only on the readout immediately after a move.
- Drag-and-drop is native HTML5 and not needed for the drawer move path; do not simulate drag coordinates.
- The `Borrar` button opens `window.confirm`; a CDP click can block on the native dialog. Prefer deleting run-created tasks in cleanup via a fresh run or handle the dialog explicitly.
- Restore seeded task statuses by using a fresh run id, or move the task back to `Backlog` after the proof; keep artifacts.
