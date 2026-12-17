"use client";

import { useEffect, useRef, useState } from "react";
import { COLUMNS, type Task, type TaskEvent, type TaskStatus } from "@/lib/types";
import { TONE, PRIORITY } from "@/lib/tokens";
import { shortId } from "@/lib/format";
import { ArrowUpRightIcon, CheckIcon, CloseIcon, PencilIcon, TrashIcon } from "./icons";

interface Props {
  task: Task | null;
  onClose: () => void;
  onMove: (status: TaskStatus) => void;
  onEdit?: () => void;
  onDelete: () => void;
}

export function TaskDrawer({ task, onClose, onMove, onEdit, onDelete }: Props) {
  const [events, setEvents] = useState<TaskEvent[]>([]);
  const timelineRef = useRef<HTMLDivElement | null>(null);
  const taskId = task?.id ?? null;

  useEffect(() => {
    if (!task) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [task, onClose]);

  useEffect(() => {
    if (!taskId) return;
    let alive = true;
    let loading = false;
    let after = 0;

    const tick = async () => {
      if (loading) return;
      loading = true;
      try {
        const res = await fetch(`/api/tasks/${taskId}/events?after=${after}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as { events: TaskEvent[] };
        if (!alive || data.events.length === 0) return;
        after = data.events[data.events.length - 1].seq;
        setEvents((prev) => [...prev, ...data.events]);
      } catch {
        // Los fallos puntuales de red se reintentan en el siguiente tick.
      } finally {
        loading = false;
      }
    };

    void tick();
    const id = window.setInterval(tick, 2_000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [taskId]);

  useEffect(() => {
    const node = timelineRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [events]);

  if (!task) return null;

  const priority = PRIORITY[task.priority];

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        aria-label="Cerrar detalle"
        onClick={onClose}
        className="fade-in absolute inset-0 bg-scrim/70 backdrop-blur-sm"
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-labelledby="task-detail-title"
        className="slide-in relative flex h-full w-full max-w-md flex-col overflow-y-auto border-l border-line bg-panel shadow-[-30px_0_80px_-20px_rgba(0,0,0,0.9)]"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line/70 bg-panel/95 px-5 py-3 backdrop-blur">
          <span className="font-mono text-[9px] uppercase tracking-[0.28em] text-muted">
            task // {shortId(task.id)}
          </span>
          <div className="flex items-center gap-1.5">
            {onEdit ? (
              <button
                type="button"
                onClick={onEdit}
                className="grid h-8 w-8 place-items-center rounded-md border border-line/70 text-muted transition hover:border-lime/50 hover:text-lime"
                aria-label="Editar tarea"
                title="Editar tarea"
              >
                <PencilIcon className="h-4 w-4" />
              </button>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              className="grid h-8 w-8 place-items-center rounded-md border border-line/70 text-muted transition hover:border-line hover:text-fg"
              aria-label="Cerrar"
            >
              <CloseIcon className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="space-y-6 px-5 py-5">
          <div>
            <div className="flex items-center gap-2">
              <span className={`font-mono text-[9px] uppercase tracking-[0.2em] ${priority.text}`}>
                {priority.label}
              </span>
              <span className="font-mono text-[9px] uppercase tracking-[0.2em] text-muted/50">
                ·
              </span>
              <span className="font-mono text-[9px] uppercase tracking-[0.2em] text-muted">
                {COLUMNS.find((col) => col.id === task.status)?.label}
              </span>
            </div>
            <h2
              id="task-detail-title"
              className="mt-1.5 font-display text-2xl font-semibold leading-tight tracking-tight"
            >
              {task.title}
            </h2>
          </div>

          <section>
            <p className="mb-2 font-mono text-[9px] uppercase tracking-[0.24em] text-muted">
              Mover a
            </p>
            <div className="grid grid-cols-2 gap-2">
              {COLUMNS.map((col) => {
                const active = task.status === col.id;
                const tone = TONE[col.tone];
                return (
                  <button
                    key={col.id}
                    type="button"
                    onClick={() => onMove(col.id)}
                    className={[
                      "flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left transition",
                      active
                        ? `${tone.border} ${tone.soft} text-fg`
                        : "border-line/70 text-muted hover:border-line hover:text-fg",
                    ].join(" ")}
                  >
                    <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} />
                    <span className="font-mono text-[10px] uppercase tracking-[0.14em]">
                      {col.label}
                    </span>
                    {active ? <CheckIcon className="ml-auto h-3.5 w-3.5 text-lime" /> : null}
                  </button>
                );
              })}
            </div>
          </section>

          {task.description ? (
            <section>
              <p className="mb-1.5 font-mono text-[9px] uppercase tracking-[0.24em] text-muted">
                Descripción
              </p>
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-fg/90">
                {task.description}
              </p>
            </section>
          ) : null}

          {task.acceptance ? (
            <section>
              <p className="mb-1.5 font-mono text-[9px] uppercase tracking-[0.24em] text-lime">
                Criterios de aceptación
              </p>
              <div className="rounded-lg border border-lime/20 bg-lime/[0.04] px-3 py-2.5 text-sm leading-relaxed text-fg/90">
                {task.acceptance}
              </div>
            </section>
          ) : null}

          <section>
            <p className="mb-2 font-mono text-[9px] uppercase tracking-[0.24em] text-muted">
              Metadatos
            </p>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 rounded-lg border border-line/70 bg-surface/40 p-3 text-xs">
              <Meta label="Agente" value={task.agent || "build"} />
              <Meta label="Modelo" value={task.model || "—"} />
              <Meta label="Repo" value={task.repoPath || "—"} />
              <Meta label="Branch" value={task.branch || "—"} />
              <Meta label="Sesión" value={task.sessionId || "—"} />
              <Meta label="PR" value={task.prUrl || "—"} />
              <Meta label="Creada" value={new Date(task.createdAt).toLocaleString("es-ES")} />
              <Meta label="Actualizada" value={new Date(task.updatedAt).toLocaleString("es-ES")} />
            </dl>
          </section>

          <section>
            <p className="mb-2 font-mono text-[9px] uppercase tracking-[0.24em] text-muted">
              Timeline del agente
            </p>
            {events.length === 0 ? (
              <div className="rounded-lg border border-dashed border-line/70 px-3 py-5 text-center">
                <p className="font-mono text-[9.5px] uppercase tracking-[0.2em] text-muted/60">
                  en espera
                </p>
                <p className="mt-1.5 text-xs text-muted">
                  Arrastra la tarea a <span className="text-lime">Queue</span> y
                  aquí verás cada paso del agente.
                </p>
              </div>
            ) : (
              <div
                ref={timelineRef}
                className="max-h-72 space-y-2 overflow-y-auto rounded-lg border border-line/70 bg-surface/30 p-2.5"
              >
                {events.map((event) => (
                  <EventRow key={event.id} event={event} />
                ))}
              </div>
            )}
          </section>

          <div className="flex items-center justify-between gap-2 border-t border-line/70 pt-4">
            <button
              type="button"
              onClick={() => {
                if (window.confirm("¿Borrar esta tarea? No se puede deshacer.")) {
                  onDelete();
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose/30 px-3 py-2 text-xs font-medium text-rose transition hover:bg-rose/10"
            >
              <TrashIcon className="h-4 w-4" />
              Borrar
            </button>

            <a
              href={task.prUrl ?? "#"}
              target="_blank"
              rel="noreferrer"
              aria-disabled={!task.prUrl}
              onClick={(event) => {
                if (!task.prUrl) event.preventDefault();
              }}
              className={[
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition",
                task.prUrl
                  ? "bg-sky/15 text-sky hover:bg-sky/25"
                  : "cursor-not-allowed border border-line/70 text-muted/50",
              ].join(" ")}
            >
              Abrir PR
              <ArrowUpRightIcon className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </aside>
    </div>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="font-mono text-[8.5px] uppercase tracking-[0.18em] text-muted/60">
        {label}
      </dt>
      <dd className="mt-0.5 truncate text-[11.5px] text-fg/85" title={value}>
        {value}
      </dd>
    </div>
  );
}

const EVENT_STYLE: Record<string, { label: string; tint: string }> = {
  "worker.claimed": { label: "Worker tomó la tarea", tint: "text-lime" },
  "workspace.failed": { label: "Workspace inválido", tint: "text-rose" },
  "worktree.created": { label: "Worktree creado", tint: "text-sky" },
  "session.created": { label: "Sesión creada", tint: "text-sky" },
  "step.started": { label: "Paso del agente", tint: "text-amber" },
  "tool.called": { label: "Herramienta en uso", tint: "text-amber" },
  "tool.success": { label: "Herramienta OK", tint: "text-mint" },
  "tool.failed": { label: "Herramienta falló", tint: "text-rose" },
  "permission.asked": { label: "Permiso solicitado", tint: "text-sky" },
  "permission.error": { label: "Permiso rechazado", tint: "text-rose" },
  "agent.text": { label: "Mensaje del agente", tint: "text-fg" },
  "git.committed": { label: "Commit creado", tint: "text-mint" },
  "git.unchanged": { label: "Sin cambios", tint: "text-muted" },
  "git.failed": { label: "Commit falló", tint: "text-rose" },
  "git.pushed": { label: "Rama publicada", tint: "text-mint" },
  "git.push.failed": { label: "Push falló", tint: "text-rose" },
  "git.push.skipped": { label: "Push omitido", tint: "text-muted" },
  "pr.created": { label: "PR creada", tint: "text-sky" },
  "pr.failed": { label: "PR falló", tint: "text-rose" },
  "pr.skipped": { label: "PR omitida", tint: "text-muted" },
  "review.started": { label: "Review iniciado", tint: "text-sky" },
  "review.approved": { label: "Review aprobado", tint: "text-mint" },
  "review.rejected": { label: "Review rechazado", tint: "text-rose" },
  "review.comment.failed": { label: "Comentario en PR falló", tint: "text-rose" },
  "pr.merged": { label: "PR mergeada", tint: "text-mint" },
  "pr.merge.queued": { label: "Auto-merge en cola", tint: "text-sky" },
  "pr.merge.failed": { label: "Merge falló", tint: "text-rose" },
  "run.succeeded": { label: "Ejecución completada", tint: "text-mint" },
  "run.failed": { label: "Ejecución bloqueada", tint: "text-rose" },
  "run.finished": { label: "Sesión cerrada", tint: "text-muted" },
};

function payloadText(payload: unknown, key: string): string {
  if (!payload || typeof payload !== "object" || !(key in payload)) return "";
  const value = (payload as Record<string, unknown>)[key];
  if (typeof value === "string") return value;
  if (value == null) return "";
  return JSON.stringify(value);
}

function eventDetail(event: TaskEvent): string {
  switch (event.type) {
    case "worker.claimed":
      return payloadText(event.payload, "directory");
    case "workspace.failed":
      return payloadText(event.payload, "error");
    case "worktree.created":
      return payloadText(event.payload, "worktree");
    case "session.created":
      return payloadText(event.payload, "sessionID");
    case "step.started": {
      const agent = payloadText(event.payload, "agent");
      return agent ? `agente ${agent}` : "";
    }
    case "tool.called":
      return payloadText(event.payload, "input");
    case "tool.failed":
    case "run.failed":
    case "git.failed":
    case "git.push.failed":
    case "pr.failed":
      return payloadText(event.payload, "error");
    case "permission.asked":
      return payloadText(event.payload, "action");
    case "agent.text":
      return payloadText(event.payload, "text");
    case "git.committed":
      return payloadText(event.payload, "branch");
    case "git.pushed":
      return payloadText(event.payload, "branch");
    case "git.unchanged":
      return payloadText(event.payload, "branch");
    case "git.push.skipped":
    case "pr.skipped":
      return payloadText(event.payload, "reason");
    case "pr.created":
    case "pr.merged":
    case "pr.merge.queued":
      return payloadText(event.payload, "url");
    case "review.started":
      return payloadText(event.payload, "sessionID");
    case "review.approved":
    case "review.rejected":
    case "pr.merge.failed":
      return (
        payloadText(event.payload, "reason") ||
        payloadText(event.payload, "error")
      );
    case "review.comment.failed":
      return payloadText(event.payload, "error");
    case "run.succeeded": {
      const merged = (event.payload as { merged?: boolean } | null)?.merged;
      return merged ? "PR mergeada automáticamente" : "Listo para review";
    }
    default:
      return "";
  }
}

function EventRow({ event }: { event: TaskEvent }) {
  const style = EVENT_STYLE[event.type] ?? {
    label: event.type,
    tint: "text-muted",
  };
  const detail = eventDetail(event);
  const time = new Date(event.createdAt).toLocaleTimeString("es-ES", {
    hour12: false,
  });

  return (
    <div className="rounded-md border border-line/50 bg-panel/60 px-2.5 py-2">
      <div className="flex items-center gap-2">
        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${style.tint} bg-current`} />
        <span className={`font-mono text-[9px] uppercase tracking-[0.16em] ${style.tint}`}>
          {style.label}
        </span>
        <span className="ml-auto font-mono text-[9px] tabular-nums text-muted/60">
          {time}
        </span>
      </div>
      {detail ? (
        <p className="mt-1 whitespace-pre-wrap break-words font-mono text-[10.5px] leading-relaxed text-fg/75">
          {detail}
        </p>
      ) : null}
    </div>
  );
}
