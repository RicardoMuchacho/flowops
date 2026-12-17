# FLOWOPS verification map

This directory is the maintained source for verifying the user-facing behavior of the FLOWOPS board. Read this index before driving the app, then use the matching feature file as the recipe.

## Baseline preconditions

- Launch an isolated board with `verify-flowops.mjs launch --port <port> --run-id <id>`; it uses `APP_DB_PATH=data/verify/<id>/state/app.db` and seeds 5 tasks (3 Backlog, 1 Review, 1 Done).
- Use `http://localhost:<port>`; `127.0.0.1` breaks the dev HMR WebSocket and leaves the board unhydrated.
- Run `verify-flowops.mjs doctor --port <port> --run-id <id>` and require `OK ... tasks=5`.
- Start the helper browser with `verify-flowops.mjs browser start --port <port> --run-id <id>`.
- Never drive the user's own board on port 3000 or their `data/app.db`. Never start the worker for board-only features.

## Driving conventions

- Start every recipe from the baseline state unless its preconditions say otherwise.
- Prefer ARIA roles and accessible names; use `--text` for task cards and `--placeholder` for the unlabeled filter box.
- Treat every command as literal, including Spanish accents and curly quotes.
- Capture ARIA snapshots and screenshots under `data/verify/<id>/artifacts/<feature>/`.
- Confirm mutations with a read-only second view (`/api/tasks` or a reload).
- Remove tasks created during a run before finishing; keep proof artifacts.

## Proof and skip reporting

- Capture the user action and the resulting state, not only the final screen.
- UI proof includes an ARIA snapshot and a screenshot showing the app identity.
- Mutation proof includes a read-only second view of the stored value.
- Record the feature ID and entry point used with every artifact.
- Report an unreachable path with the attempted command and the unmet precondition.
- Do not report a skipped entry point as verified through a different path.

## Feature entry contract

Each feature file starts with an H1 title and one paragraph describing the user-visible behavior. It then uses exactly four H2 sections in this order.

1. `Sub-features` lists short IDs with one line for each behavior.
2. `How to get to it (user POV)` lists every user entry point.
3. `Driving it with verify-flowops` starts with `Preconditions:` and uses labeled bullets that pair each user action with an exact command and observable result.
4. `Gotchas` lists traps that can waste or invalidate a verification run.

## Features

- [Create a task](./create-task.md) covers the header modal, validation, persistence in Backlog, and cancel.
- [Edit a backlog task](./edit-task.md) covers editing from the card pencil and from the drawer, and that non-backlog tasks are not editable.
- [Move a task and inspect detail](./move-task.md) covers opening the drawer, moving between lanes, timeline polling, and the persisted status.
- [Filter tasks](./filter-tasks.md) covers the board filter across title, description, acceptance, and agent, plus empty and cleared states.
- [Settings and theme](./settings-and-theme.md) covers the default repo path and the Original/Claro/Oscuro themes.
