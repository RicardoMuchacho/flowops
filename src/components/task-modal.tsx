"use client";

import { useEffect, useState } from "react";
import type { Priority, TaskDraft } from "@/lib/types";
import { CloseIcon, PlusIcon } from "./icons";

const EMPTY: TaskDraft = {
  title: "",
  description: "",
  acceptance: "",
  priority: 2,
  agent: "build",
  model: "",
  repoPath: "",
};

const fieldClass =
  "w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-fg placeholder:text-muted/50 outline-none transition focus:border-lime/50 focus:ring-2 focus:ring-lime/15";

const labelClass =
  "font-mono text-[9.5px] uppercase tracking-[0.2em] text-muted";

interface Props {
  open: boolean;
  busy: boolean;
  defaultRepoPath: string;
  onClose: () => void;
  onCreate: (draft: TaskDraft) => Promise<boolean>;
}

export function TaskModal({
  open,
  busy,
  defaultRepoPath,
  onClose,
  onCreate,
}: Props) {
  const [draft, setDraft] = useState<TaskDraft>(EMPTY);
  const [wasOpen, setWasOpen] = useState(false);

  // Al abrir, precarga el repo por defecto configurado en el menú de ajustes.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setDraft({ ...EMPTY, repoPath: defaultRepoPath });
  }

  function close() {
    setDraft(EMPTY);
    onClose();
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDraft(EMPTY);
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  function update<K extends keyof TaskDraft>(key: K, value: TaskDraft[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!draft.title.trim()) return;
    const ok = await onCreate({ ...draft, title: draft.title.trim() });
    if (ok) {
      setDraft(EMPTY);
      onClose();
    }
  }

  return (
    <div
      className="fade-in fixed inset-0 z-50 grid place-items-center bg-scrim/75 p-4 backdrop-blur-sm"
      onClick={close}
    >
      <div
        className="rise w-full max-w-lg overflow-hidden rounded-2xl border border-line bg-panel shadow-[0_30px_80px_-20px_rgba(0,0,0,0.9)]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="new-task-title"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line/70 px-5 py-4">
          <div>
            <p className="font-mono text-[9px] uppercase tracking-[0.3em] text-lime">
              new task
            </p>
            <h2 id="new-task-title" className="mt-1 font-display text-xl font-semibold">
              Añadir al backlog
            </h2>
          </div>
          <button
            type="button"
            onClick={close}
            className="grid h-8 w-8 place-items-center rounded-md border border-line/70 text-muted transition hover:border-line hover:text-fg"
            aria-label="Cerrar"
          >
            <CloseIcon className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={submit} className="space-y-4 px-5 py-5">
          <div className="space-y-1.5">
            <label htmlFor="task-title" className={labelClass}>
              Título
            </label>
            <input
              id="task-title"
              autoFocus
              value={draft.title}
              onChange={(event) => update("title", event.target.value)}
              placeholder="¿Qué debe resolver el agente?"
              className={fieldClass}
              required
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="task-desc" className={labelClass}>
              Descripción
            </label>
            <textarea
              id="task-desc"
              value={draft.description}
              onChange={(event) => update("description", event.target.value)}
              rows={3}
              placeholder="Contexto, archivos relevantes, restricciones…"
              className={`${fieldClass} resize-none`}
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="task-acceptance" className={labelClass}>
              Criterios de aceptación
            </label>
            <textarea
              id="task-acceptance"
              value={draft.acceptance}
              onChange={(event) => update("acceptance", event.target.value)}
              rows={2}
              placeholder="Qué debe cumplirse para darla por terminada"
              className={`${fieldClass} resize-none`}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="task-priority" className={labelClass}>
                Prioridad
              </label>
              <select
                id="task-priority"
                value={draft.priority}
                onChange={(event) => update("priority", Number(event.target.value) as Priority)}
                className={fieldClass}
              >
                <option value={1}>P1 · Alta</option>
                <option value={2}>P2 · Normal</option>
                <option value={3}>P3 · Baja</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="task-agent" className={labelClass}>
                Agente
              </label>
              <input
                id="task-agent"
                value={draft.agent}
                onChange={(event) => update("agent", event.target.value)}
                placeholder="build"
                className={fieldClass}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="task-model" className={labelClass}>
                Modelo
              </label>
              <input
                id="task-model"
                value={draft.model}
                onChange={(event) => update("model", event.target.value)}
                placeholder="opcional"
                className={fieldClass}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="task-repo" className={labelClass}>
                Repo / ruta
              </label>
              <input
                id="task-repo"
                value={draft.repoPath}
                onChange={(event) => update("repoPath", event.target.value)}
                placeholder="ruta a un repo git (opcional)"
                className={fieldClass}
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={close}
              className="rounded-lg px-3 py-2 text-sm text-muted transition hover:text-fg"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy || !draft.title.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-lime px-4 py-2 text-sm font-semibold text-ink transition hover:bg-lime/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <PlusIcon className="h-4 w-4" />
              {busy ? "Creando…" : "Crear tarea"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
