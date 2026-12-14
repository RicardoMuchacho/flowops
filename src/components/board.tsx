"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  COLUMNS,
  type Task,
  type TaskDraft,
  type TaskStatus,
} from "@/lib/types";
import { TONE } from "@/lib/tokens";
import { TaskCard } from "./task-card";
import { TaskDrawer } from "./task-drawer";
import { TaskModal } from "./task-modal";
import { ThemeMenu } from "./theme-menu";
import { BoltIcon, PlusIcon, SearchIcon } from "./icons";

const REFRESH_MS = 6000;

export function Board() {
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const [query, setQuery] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overCol, setOverCol] = useState<TaskStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [workerOnline, setWorkerOnline] = useState<boolean | null>(null);
  const [defaultRepoPath, setDefaultRepoPath] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/tasks", { cache: "no-store" });
    if (!res.ok) throw new Error("No se pudo cargar el tablero.");
    const data = (await res.json()) as { tasks: Task[] };
    setTasks(data.tasks);
  }, []);

  useEffect(() => {
    let alive = true;
    const tick = () => {
      load().catch((err: unknown) => {
        if (alive) setError((err as Error).message);
      });
    };
    tick();
    const id = window.setInterval(tick, REFRESH_MS);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [load]);

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      try {
        const res = await fetch("/api/status", { cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as { worker: { online: boolean } };
        if (alive) setWorkerOnline(data.worker.online);
      } catch {
        if (alive) setWorkerOnline(false);
      }
    };
    void tick();
    const id = window.setInterval(tick, 8_000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    fetch("/api/settings", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { settings?: { defaultRepoPath?: string } } | null) => {
        if (alive && typeof data?.settings?.defaultRepoPath === "string") {
          setDefaultRepoPath(data.settings.defaultRepoPath);
        }
      })
      .catch(() => {
        // Sin configuración cargada el formulario usa el repo vacío.
      });
    return () => {
      alive = false;
    };
  }, []);

  const filtered = useMemo(() => {
    if (!tasks) return null;
    const q = query.trim().toLowerCase();
    if (!q) return tasks;
    return tasks.filter((task) =>
      `${task.title} ${task.description} ${task.acceptance} ${task.agent}`
        .toLowerCase()
        .includes(q),
    );
  }, [tasks, query]);

  const selected = tasks?.find((task) => task.id === selectedId) ?? null;
  const editing = tasks?.find((task) => task.id === editingId) ?? null;

  const stats = useMemo(() => {
    const all = tasks ?? [];
    return {
      queued: all.filter((task) => task.status === "queued").length,
      running: all.filter((task) => task.status === "running").length,
      review: all.filter((task) => task.status === "review").length,
    };
  }, [tasks]);

  async function moveTask(id: string, status: TaskStatus) {
    const before = tasks;
    setTasks((prev) =>
      prev
        ? prev.map((task) =>
            task.id === id
              ? { ...task, status, updatedAt: new Date().toISOString() }
              : task,
          )
        : prev,
    );

    try {
      const res = await fetch(`/api/tasks/${id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) throw new Error("No se pudo mover la tarea.");
      const data = (await res.json()) as { task: Task };
      setTasks((prev) =>
        prev ? prev.map((task) => (task.id === id ? data.task : task)) : prev,
      );
    } catch (err) {
      setTasks(before);
      setError((err as Error).message);
    }
  }

  async function handleCreate(draft: TaskDraft): Promise<boolean> {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/tasks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(draft),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error((data as { error?: string })?.error ?? "No se pudo crear la tarea.");
      }
      const task = (data as { task: Task }).task;
      setTasks((prev) => (prev ? [task, ...prev] : [task]));
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdate(draft: TaskDraft): Promise<boolean> {
    if (!editingId) return false;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(`/api/tasks/${editingId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(draft),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error((data as { error?: string })?.error ?? "No se pudo guardar la tarea.");
      }
      const task = (data as { task: Task }).task;
      setTasks((prev) =>
        prev ? prev.map((item) => (item.id === task.id ? task : item)) : prev,
      );
      return true;
    } catch (err) {
      setError((err as Error).message);
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    const before = tasks;
    setTasks((prev) => (prev ? prev.filter((task) => task.id !== id) : prev));
    setSelectedId(null);
    try {
      const res = await fetch(`/api/tasks/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("No se pudo borrar la tarea.");
    } catch (err) {
      setTasks(before);
      setError((err as Error).message);
    }
  }

  return (
    <div className="relative z-10 flex min-h-dvh flex-col">
      <header className="sticky top-0 z-30 border-b border-line/70 bg-ink/75 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-[1680px] items-center gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="grid h-9 w-9 place-items-center rounded-lg border border-lime/30 bg-lime/10 text-lime">
              <BoltIcon className="h-4 w-4" />
            </div>
            <div className="leading-tight">
              <h1 className="font-display text-[17px] font-semibold tracking-tight">
                FLOWOPS
              </h1>
              <p className="font-mono text-[8.5px] uppercase tracking-[0.3em] text-muted">
                agent task console
              </p>
            </div>
          </div>

          <div className="ml-2 hidden items-center gap-2 rounded-full border border-line/70 bg-surface/60 px-3 py-1.5 md:flex">
            <span className="pulse-dot h-1.5 w-1.5 rounded-full bg-lime" />
            <span className="font-mono text-[9.5px] uppercase tracking-[0.2em] text-muted">
              board online
            </span>
            <span className="mx-1 h-3 w-px bg-line" />
            <span
              className={[
                "h-1.5 w-1.5 rounded-full",
                workerOnline ? "pulse-dot bg-lime" : "bg-rose",
              ].join(" ")}
            />
            <span
              className={[
                "font-mono text-[9.5px] uppercase tracking-[0.2em]",
                workerOnline ? "text-lime" : "text-rose",
              ].join(" ")}
            >
              worker {workerOnline ? "online" : "offline"}
            </span>
          </div>

          <div className="ml-auto flex items-center gap-3 sm:gap-4">
            <Readout label="Cola" value={stats.queued} tone="text-lime" />
            <Readout label="Activas" value={stats.running} tone="text-amber" />
            <Readout label="Review" value={stats.review} tone="text-sky" />
            <button
              type="button"
              onClick={() => {
                setEditingId(null);
                setModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-lime px-3 py-2 text-sm font-semibold text-ink transition hover:bg-lime/90 active:translate-y-px"
            >
              <PlusIcon className="h-4 w-4" />
              <span className="hidden sm:inline">Nueva tarea</span>
            </button>
            <ThemeMenu
              defaultRepoPath={defaultRepoPath}
              onDefaultRepoPathChange={setDefaultRepoPath}
            />
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[1680px] flex-1 flex-col px-4 pt-7 sm:px-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.34em] text-lime">
              mission board
            </p>
            <h2 className="mt-1.5 font-display text-[28px] font-semibold leading-none tracking-tight sm:text-[34px]">
              Task pipeline
            </h2>
            <p className="mt-2 max-w-md text-sm text-muted">
              Arrastra una tarjeta a{" "}
              <span className="text-lime">Queue</span> y el agente la tomará. Tú
              apruebas en <span className="text-sky">Review</span>.
            </p>
          </div>

          <label className="flex items-center gap-2 rounded-lg border border-line/80 bg-surface/70 px-3 py-2 transition focus-within:border-lime/40 focus-within:ring-2 focus-within:ring-lime/10 sm:w-72">
            <SearchIcon className="h-4 w-4 shrink-0 text-muted" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filtrar tareas…"
              className="w-full bg-transparent text-sm outline-none placeholder:text-muted/50"
            />
            {query ? (
              <button
                type="button"
                onClick={() => setQuery("")}
                className="font-mono text-[10px] uppercase tracking-wider text-muted transition hover:text-fg"
              >
                clear
              </button>
            ) : null}
          </label>
        </div>

        {error ? (
          <div className="mt-4 flex items-center justify-between gap-3 rounded-lg border border-rose/40 bg-rose/10 px-3 py-2 text-sm text-rose">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              className="font-mono text-[10px] uppercase tracking-wider text-rose/80 transition hover:text-rose"
            >
              cerrar
            </button>
          </div>
        ) : null}

        <div className="board-scroll mt-6 flex flex-1 gap-3.5 overflow-x-auto pb-8">
          {COLUMNS.map((col) => {
            const items =
              filtered?.filter((task) => task.status === col.id) ?? [];
            const tone = TONE[col.tone];
            const isOver = overCol === col.id;

            return (
              <section
                key={col.id}
                onDragEnter={(event) => {
                  event.preventDefault();
                  setOverCol(col.id);
                }}
                onDragOver={(event) => {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  if (overCol !== col.id) setOverCol(col.id);
                }}
                onDragLeave={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                    setOverCol((current) => (current === col.id ? null : current));
                  }
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  const id = event.dataTransfer.getData("text/task");
                  if (id) void moveTask(id, col.id);
                  setDragId(null);
                  setOverCol(null);
                }}
                className={[
                  "flex w-[288px] shrink-0 flex-col rounded-xl border bg-panel/50 transition-colors duration-150",
                  isOver ? "border-lime/60 bg-lime/[0.04]" : "border-line/60",
                ].join(" ")}
              >
                <header className="flex items-center gap-2 border-b border-line/60 px-3.5 py-3">
                  <span className="font-mono text-[9.5px] text-muted/60">
                    {col.index}
                  </span>
                  <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} />
                  <h3 className="font-mono text-[10.5px] font-medium uppercase tracking-[0.18em] text-fg/90">
                    {col.label}
                  </h3>
                  <span
                    className={`ml-auto rounded px-1.5 py-0.5 font-mono text-[9.5px] tabular-nums ${tone.soft} ${tone.text}`}
                  >
                    {items.length}
                  </span>
                </header>

                <div className="flex min-h-[124px] flex-1 flex-col gap-2.5 p-2.5">
                  {filtered === null ? (
                    <CardSkeleton />
                  ) : items.length === 0 ? (
                    <EmptyLane hint={col.hint} />
                  ) : (
                    items.map((task, index) => (
                      <TaskCard
                        key={task.id}
                        task={task}
                        index={index}
                        dragging={dragId === task.id}
                        onOpen={setSelectedId}
                        onEdit={col.id === "backlog" ? setEditingId : undefined}
                        onDragStart={setDragId}
                        onDragEnd={() => {
                          setDragId(null);
                          setOverCol(null);
                        }}
                      />
                    ))
                  )}
                </div>
              </section>
            );
          })}
        </div>
      </main>

      <TaskModal
        open={modalOpen || editing !== null}
        busy={saving}
        mode={editing ? "edit" : "create"}
        task={editing}
        defaultRepoPath={defaultRepoPath}
        onClose={() => {
          setModalOpen(false);
          setEditingId(null);
        }}
        onCreate={handleCreate}
        onUpdate={handleUpdate}
      />

      <TaskDrawer
        key={selected?.id ?? "empty"}
        task={selected}
        onClose={() => setSelectedId(null)}
        onMove={(status) => {
          if (selected) void moveTask(selected.id, status);
        }}
        onEdit={
          selected?.status === "backlog"
            ? () => setEditingId(selected.id)
            : undefined
        }
        onDelete={() => {
          if (selected) void handleDelete(selected.id);
        }}
      />
    </div>
  );
}

function Readout({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: string;
}) {
  return (
    <div className="hidden flex-col items-end leading-none sm:flex">
      <span className={`font-mono text-[15px] font-semibold tabular-nums ${tone}`}>
        {String(value).padStart(2, "0")}
      </span>
      <span className="mt-1 font-mono text-[8px] uppercase tracking-[0.22em] text-muted">
        {label}
      </span>
    </div>
  );
}

function EmptyLane({ hint }: { hint: string }) {
  return (
    <div className="grid flex-1 place-items-center rounded-lg border border-dashed border-line/50 px-3 py-6 text-center">
      <p className="font-mono text-[9px] uppercase leading-relaxed tracking-[0.18em] text-muted/50">
        {hint}
      </p>
    </div>
  );
}

function CardSkeleton() {
  return (
    <div className="rounded-lg border border-line/60 bg-surface/40 p-3.5">
      <div className="h-2 w-16 animate-pulse rounded bg-line/80" />
      <div className="mt-3 h-3 w-4/5 animate-pulse rounded bg-line/70" />
      <div className="mt-2 h-3 w-3/5 animate-pulse rounded bg-line/50" />
      <div className="mt-4 h-2 w-2/5 animate-pulse rounded bg-line/40" />
    </div>
  );
}
