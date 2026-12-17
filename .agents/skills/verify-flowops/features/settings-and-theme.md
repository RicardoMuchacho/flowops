# Settings and theme

The `Configuraciones` menu lets a user save a default repo path used to pre-fill new tasks and switch between the Original, Claro, and Oscuro themes, with both choices persisting across reloads.

## Sub-features

- `settings-open` opens the settings menu from the header gear button.
- `settings-repo-save` saves `Repo / ruta por defecto` and pre-fills it in the new task modal.
- `theme-choose` switches between `Original`, `Claro`, and `Oscuro`, updating `data-theme` and `localStorage`.
- `theme-persist` restores the chosen theme after reload without a flash of the wrong theme.

## How to get to it (user POV)

- Choose the gear button `Configuraciones` in the board header.
- In the menu, edit `Repo / ruta por defecto` and choose `Guardar`.
- In the `Tema` section, choose `Original`, `Claro`, or `Oscuro`.

## Driving it with verify-flowops

Preconditions:

- Isolated board is healthy (`doctor` prints `OK ... tasks=5`) and worker offline.
- Fresh browser profile (or theme reset to `Original`) unless testing persistence.

- **Open menu.** Choose `Configuraciones`. Run `browser click --run-id <id> --role button --name "Configuraciones"`. A menu named `Configuraciones` appears with the repo input and the three theme options, with `Original` checked.
- **Save default repo.** Type `/verify/tmp/repo` and choose `Guardar`. Run `browser fill --run-id <id> --role textbox --name "Repo / ruta por defecto" --value "/verify/tmp/repo"` and `browser click --run-id <id> --role button --name "Guardar"` and `browser wait --run-id <id> --text "Guardado"`. The menu shows `Guardado`.
- **Confirm settings persistence.** Read back the API, then open `Nueva tarea` and inspect `Repo / ruta`. Run `browser eval --run-id <id> --js "fetch('/api/settings').then(r => r.json()).then(s => JSON.stringify(s.settings))"`. The result has `defaultRepoPath: "/verify/tmp/repo"`. Run `browser click --run-id <id> --role button --name "Configuraciones"` to close the menu, then `browser click --run-id <id> --role button --name "Nueva tarea"`. The `Repo / ruta` input is pre-filled with `/verify/tmp/repo`.
- **Choose a theme.** Close the modal, reopen the settings menu, and choose `Claro`. Run `browser click --run-id <id> --role button --name "Cancelar"`, `browser click --run-id <id> --role button --name "Configuraciones"`, and `browser click --run-id <id> --role menuitemradio --name "Claro"`. The menu closes; `document.documentElement.dataset.theme` is `light` and `localStorage.getItem('flowops-theme')` is `light`.
- **Reload persistence.** Reload the page and inspect the root attribute. Run `browser eval --run-id <id> --js "location.reload()"`, then `browser wait --run-id <id> --text "FLOWOPS"`. `document.documentElement.getAttribute('data-theme')` is still `light` and the settings menu shows `Claro` checked.
- **Restore theme.** Switch back to `Original`. Run `browser click --run-id <id> --role button --name "Configuraciones"` and `browser click --run-id <id> --role menuitemradio --name "Original"`. `document.documentElement.getAttribute('data-theme')` is `null` and the stored value is `original`.
- **Proof.** Capture the menu with `Claro` selected and the API read-back. Run `browser snapshot --run-id <id> --path data/verify/<id>/artifacts/settings-and-theme/menu.aria.txt` and `browser screenshot --run-id <id> --path data/verify/<id>/artifacts/settings-and-theme/menu.png` before closing the menu. The artifacts show FLOWOPS, `Configuraciones`, the saved repo value, and the theme options.

## Gotchas

- The menu closes on outside pointerdown or `Escape`; reopen it with `Configuraciones` after each `choose` action.
- `Guardar` is disabled until the repo input differs from the saved value; clear the space first if the saved value already matches.
- Theme is stored in `localStorage` under `flowops-theme`; a fresh run id gets a fresh browser profile, so theme state starts at `Original`.
- `defaultRepoPath` is stored in the SQLite `meta` table and persists for the disposable run; use a fresh run id to reset it.
