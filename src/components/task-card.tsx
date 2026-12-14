"use client";

import { PRIORITY } from "@/lib/tokens";
import { relativeTime, shortId } from "@/lib/format";
import type { Task } from "@/lib/types";
import { PencilIcon } from "./icons";

interface Props {
  task: Task;
  index: number;
  dragging: boolean;
  onOpen: (id: string) => void;
  onEdit?: (id: string) => void;
  onDragStart: (id: string) => void;
  onDragEnd: () => void;
}

export function TaskCard({
  task,
  index,
  dragging,
  onOpen,
  onEdit,
  onDragStart,
  onDragEnd,
}: Props) {
  const priority = PRIORITY[task.priority];

  return (
    <article
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData("text/task", task.id);
        event.dataTransfer.effectAllowed = "move";
        onDragStart(task.id);
      }}
      onDragEnd={onDragEnd}
      onClick={() => onOpen(task.id)}
      style={{ animationDelay: `${Math.min(index, 9) * 45}ms` }}
      className={[
        "rise group relative cursor-grab overflow-hidden rounded-lg border border-line/80 bg-surface p-3.5",
        "text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.03)] transition duration-150",
        "hover:-translate-y-0.5 hover:border-lime/40 hover:bg-raised hover:shadow-[0_10px_30px_-12px_rgba(0,0,0,0.8)]",
        "active:cursor-grabbing",
        dragging ? "opacity-30" : "opacity-100",
      ].join(" ")}
    >
      <span className={`absolute inset-y-0 left-0 w-[3px] ${priority.bar}`} />

      <div className="flex items-center justify-between gap-2 pl-1">
        <span className={`font-mono text-[9px] uppercase tracking-[0.18em] ${priority.text}`}>
          {priority.label}
        </span>
        <span className="font-mono text-[9px] tracking-widest text-muted/60">
          {shortId(task.id)}
        </span>
      </div>

      <h4 className="mt-2 pl-1 font-display text-[15px] font-semibold leading-snug tracking-tight text-fg line-clamp-2">
        {task.title}
      </h4>

      {task.description ? (
        <p className="mt-1 pl-1 text-[12.5px] leading-relaxed text-muted line-clamp-2">
          {task.description}
        </p>
      ) : null}

      <div className="mt-3 flex items-center gap-1.5 pl-1 font-mono text-[9px] uppercase tracking-[0.14em] text-muted/80">
        <span className="rounded bg-fg/[0.06] px-1.5 py-0.5 text-muted">
          {task.agent || "build"}
        </span>
        {task.model ? <span className="truncate text-muted/60">{task.model}</span> : null}
        <span className="ml-auto tabular-nums text-muted/60">
          {relativeTime(task.updatedAt)}
        </span>
        {onEdit ? (
          <button
            type="button"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              onEdit(task.id);
            }}
            aria-label="Editar tarea"
            title="Editar tarea"
            className="-mr-1 grid h-6 w-6 shrink-0 place-items-center rounded-md border border-line/70 text-muted transition hover:border-lime/50 hover:bg-lime/10 hover:text-lime"
          >
            <PencilIcon className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
    </article>
  );
}
