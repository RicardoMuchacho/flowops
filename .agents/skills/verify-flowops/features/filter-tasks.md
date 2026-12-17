# Filter tasks

Filtering lets a user narrow the board by typing into the header filter, matching task title, description, acceptance criteria, or agent, and restoring the full board with the `clear` button.

## Sub-features

- `filter-match` shows only tasks whose title, description, acceptance, or agent contains the query (case-insensitive).
- `filter-empty` shows empty lanes with lane hints when no task matches.
- `filter-clear` clears the query and restores all lanes.
- `filter-persist` keeps the filter independent of stored task data; reloading resets it.

## How to get to it (user POV)

- Type in the header input with placeholder `Filtrar tareas…`.
- Choose the inline `clear` button that appears inside the filter while it has text.

## Driving it with verify-flowops

Preconditions:

- Isolated board is healthy (`doctor` prints `OK ... tasks=5`) and worker offline.
- Seeded tasks are intact (for example `Configurar CI para ejecutar lint y typecheck` in `Done` and `Documentar el endpoint de exportación de sesiones` in `Review`).

- **Filter by title.** Type `exportación`. Run `browser fill --run-id <id> --role textbox --placeholder "Filtrar tareas…" --value "exportación"` and `browser wait --run-id <id> --text "Documentar el endpoint de exportación de sesiones"`. Only the matching Review card remains visible; Backlog cards disappear and lane counts show `0` for empty lanes.
- **Filter by agent.** Replace with `build`. Run `browser fill --run-id <id> --role textbox --placeholder "Filtrar tareas…" --value "build"`. All seeded tasks have agent `build`, so all five cards are visible again.
- **Empty state.** Type `no-such-task-xyz`. Run `browser fill --run-id <id> --role textbox --placeholder "Filtrar tareas…" --value "no-such-task-xyz"` and `browser wait --run-id <id> --text "Ideas sin priorizar"`. No `article` cards are visible and lanes show their hint text.
- **Clear.** Choose `clear`. Run `browser click --run-id <id> --role button --name "clear"` and `browser wait --run-id <id> --text "Configurar CI para ejecutar lint y typecheck"`. The filter input is empty and seeded cards return.
- **Reload reset.** Type a filter, reload the page, and wait. Run `browser fill --run-id <id> --role textbox --placeholder "Filtrar tareas…" --value "exportación"`, `browser eval --run-id <id> --js "location.reload()"`, and `browser wait --run-id <id> --text "Configurar CI para ejecutar lint y typecheck"`. The filter input is empty after reload and all seeded cards are visible.
- **Proof.** Capture the empty-filter state before clearing. Run `browser snapshot --run-id <id> --path data/verify/<id>/artifacts/filter-tasks/empty.aria.txt` and `browser screenshot --run-id <id> --path data/verify/<id>/artifacts/filter-tasks/empty.png`. The artifacts show FLOWOPS, the filter value, and no task cards.

## Gotchas

- The filter input has no associated label; target it with `--placeholder "Filtrar tareas…"`, including the ellipsis character.
- The `clear` button only exists while the query is non-empty and its accessible name is lowercase `clear`.
- Filtering matches acceptance criteria and agent too, not only title; choose a query unique to the target task.
- Filter state is client-only and resets on reload; it is not stored in the database.
