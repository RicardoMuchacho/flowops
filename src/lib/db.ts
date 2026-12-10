import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type {
  Priority,
  Task,
  TaskDraft,
  TaskEvent,
  TaskStatus,
} from "./types";

const DB_PATH =
  process.env.APP_DB_PATH ?? path.join(process.cwd(), "data", "app.db");

interface Row {
  id: string;
  title: string;
  description: string;
  acceptance: string;
  status: string;
  priority: number;
  agent: string;
  model: string;
  repo_path: string;
  branch: string | null;
  pr_url: string | null;
  summary: string | null;
  session_id: string | null;
  created_at: string;
  updated_at: string;
}

const globalStore = globalThis as unknown as { __flowopsDb?: DatabaseSync };

function toTask(row: Row): Task {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    acceptance: row.acceptance,
    status: row.status as TaskStatus,
    priority: (row.priority as Priority) ?? 2,
    agent: row.agent,
    model: row.model,
    repoPath: row.repo_path,
    branch: row.branch,
    prUrl: row.pr_url,
    summary: row.summary,
    sessionId: row.session_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function migrate(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS tasks (
      id          TEXT PRIMARY KEY,
      title       TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      acceptance  TEXT NOT NULL DEFAULT '',
      status      TEXT NOT NULL DEFAULT 'backlog',
      priority    INTEGER NOT NULL DEFAULT 2,
      agent       TEXT NOT NULL DEFAULT 'build',
      model       TEXT NOT NULL DEFAULT '',
      repo_path   TEXT NOT NULL DEFAULT '',
      branch      TEXT,
      pr_url      TEXT,
      summary     TEXT,
      session_id  TEXT,
      created_at  TEXT NOT NULL,
      updated_at  TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS task_events (
      id         TEXT PRIMARY KEY,
      task_id    TEXT NOT NULL,
      type       TEXT NOT NULL,
      payload    TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL,
      FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS meta (
      key   TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
    CREATE INDEX IF NOT EXISTS idx_events_task ON task_events(task_id);
  `);
}

function seed(db: DatabaseSync) {
  const seeded = db
    .prepare("SELECT value FROM meta WHERE key = ?")
    .get("seeded") as { value?: string } | undefined;
  if (seeded) return;

  const sample: Array<Pick<TaskDraft, "title" | "description" | "acceptance" | "priority"> & { status: TaskStatus; ageMin: number }> = [
    {
      title: "Añadir autenticación al panel de administración",
      description:
        "Proteger las rutas /admin con sesión y roles. Usar el proveedor ya configurado y añadir tests de acceso.",
      acceptance: "Rutas protegidas, redirección a login y tests en verde.",
      priority: 1,
      status: "backlog",
      ageMin: 210,
    },
    {
      title: "Corregir fuga de memoria en el importador",
      description:
        "El proceso de importación no libera los buffers tras parsear ficheros grandes. Reproducir con un CSV de 50MB.",
      acceptance: "Memoria estable bajo carga y test de regresión.",
      priority: 1,
      status: "backlog",
      ageMin: 95,
    },
    {
      title: "Migrar el formulario de alta a validación con Zod",
      description:
        "Sustituir la validación manual por un esquema Zod compartido entre cliente y servidor.",
      acceptance: "Un solo esquema, mensajes de error consistentes.",
      priority: 2,
      status: "backlog",
      ageMin: 60,
    },
    {
      title: "Documentar el endpoint de exportación de sesiones",
      description:
        "Añadir ejemplos de request/response y casos límite en la guía de la API.",
      acceptance: "README actualizado con ejemplos ejecutables.",
      priority: 3,
      status: "review",
      ageMin: 25,
    },
    {
      title: "Configurar CI para ejecutar lint y typecheck",
      description: "Pipeline en GitHub Actions con caché de dependencias.",
      acceptance: "CI en verde en PRs nuevos.",
      priority: 2,
      status: "done",
      ageMin: 300,
    },
  ];

  const insert = db.prepare(`
    INSERT INTO tasks
      (id, title, description, acceptance, status, priority, agent, model,
       repo_path, branch, pr_url, summary, session_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const now = Date.now();
  for (const item of sample) {
    const stamp = new Date(now - item.ageMin * 60_000).toISOString();
    insert.run(
      randomUUID(),
      item.title,
      item.description,
      item.acceptance,
      item.status,
      item.priority,
      "build",
      "",
      "",
      null,
      null,
      null,
      null,
      stamp,
      stamp,
    );
  }

  db.prepare("INSERT INTO meta (key, value) VALUES (?, ?)").run("seeded", "1");
}

function getDb(): DatabaseSync {
  if (globalStore.__flowopsDb) return globalStore.__flowopsDb;
  mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA foreign_keys = ON;");
  db.exec("PRAGMA busy_timeout = 5000;");
  migrate(db);
  seed(db);
  globalStore.__flowopsDb = db;
  return db;
}

export function listTasks(): Task[] {
  const rows = getDb()
    .prepare(
      `SELECT * FROM tasks
       ORDER BY priority ASC, updated_at DESC`,
    )
    .all() as unknown as Row[];
  return rows.map(toTask);
}

export function getTask(id: string): Task | null {
  const row = getDb()
    .prepare("SELECT * FROM tasks WHERE id = ?")
    .get(id) as unknown as Row | undefined;
  return row ? toTask(row) : null;
}

export function createTask(
  input: TaskDraft & { status?: TaskStatus },
): Task {
  const now = new Date().toISOString();
  const task: Task = {
    id: randomUUID(),
    title: input.title.trim(),
    description: input.description?.trim() ?? "",
    acceptance: input.acceptance?.trim() ?? "",
    status: input.status ?? "backlog",
    priority: input.priority ?? 2,
    agent: input.agent?.trim() || "build",
    model: input.model?.trim() ?? "",
    repoPath: input.repoPath?.trim() ?? "",
    branch: null,
    prUrl: null,
    summary: null,
    sessionId: null,
    createdAt: now,
    updatedAt: now,
  };

  getDb()
    .prepare(
      `INSERT INTO tasks
        (id, title, description, acceptance, status, priority, agent, model,
         repo_path, branch, pr_url, summary, session_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      task.id,
      task.title,
      task.description,
      task.acceptance,
      task.status,
      task.priority,
      task.agent,
      task.model,
      task.repoPath,
      task.branch,
      task.prUrl,
      task.summary,
      task.sessionId,
      task.createdAt,
      task.updatedAt,
    );

  return task;
}

export function updateTask(
  id: string,
  patch: Partial<
    Pick<
      Task,
      | "title"
      | "description"
      | "acceptance"
      | "status"
      | "priority"
      | "agent"
      | "model"
      | "repoPath"
      | "branch"
      | "prUrl"
      | "summary"
      | "sessionId"
    >
  >,
): Task | null {
  const current = getTask(id);
  if (!current) return null;

  const next: Task = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
  };

  getDb()
    .prepare(
      `UPDATE tasks SET
         title = ?, description = ?, acceptance = ?, status = ?, priority = ?,
         agent = ?, model = ?, repo_path = ?, branch = ?, pr_url = ?,
         summary = ?, session_id = ?, updated_at = ?
       WHERE id = ?`,
    )
    .run(
      next.title,
      next.description,
      next.acceptance,
      next.status,
      next.priority,
      next.agent,
      next.model,
      next.repoPath,
      next.branch,
      next.prUrl,
      next.summary,
      next.sessionId,
      next.updatedAt,
      id,
    );

  return next;
}

export function deleteTask(id: string): boolean {
  const result = getDb().prepare("DELETE FROM tasks WHERE id = ?").run(id);
  return Number(result.changes) > 0;
}

/**
 * Atomically claims the next queued task for the worker. Returns null when the
 * queue is empty or another worker won the race.
 */
export function claimNextQueuedTask(): Task | null {
  const db = getDb();
  const candidate = db
    .prepare(
      `SELECT id FROM tasks
       WHERE status = 'queued'
       ORDER BY priority ASC, created_at ASC
       LIMIT 1`,
    )
    .get() as { id?: string } | undefined;

  if (!candidate?.id) return null;

  const now = new Date().toISOString();
  const result = db
    .prepare(
      `UPDATE tasks SET status = 'running', updated_at = ?
       WHERE id = ? AND status = 'queued'`,
    )
    .run(now, candidate.id);

  if (Number(result.changes) !== 1) return null;
  return getTask(candidate.id);
}

function parsePayload(value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
}

interface EventRow {
  seq: number;
  id: string;
  task_id: string;
  type: string;
  payload: string;
  created_at: string;
}

export function appendEvent(
  taskId: string,
  type: string,
  payload: unknown = {},
): TaskEvent {
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  const result = getDb()
    .prepare(
      `INSERT INTO task_events (id, task_id, type, payload, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(id, taskId, type, JSON.stringify(payload ?? {}), createdAt);

  return {
    seq: Number(result.lastInsertRowid),
    id,
    taskId,
    type,
    payload: payload ?? {},
    createdAt,
  };
}

export function listEvents(
  taskId: string,
  afterSeq = 0,
  limit = 300,
): TaskEvent[] {
  const rows = getDb()
    .prepare(
      `SELECT rowid AS seq, id, task_id, type, payload, created_at
       FROM task_events
       WHERE task_id = ? AND rowid > ?
       ORDER BY rowid ASC
       LIMIT ?`,
    )
    .all(taskId, afterSeq, limit) as unknown as EventRow[];

  return rows.map((row) => ({
    seq: Number(row.seq),
    id: row.id,
    taskId: row.task_id,
    type: row.type,
    payload: parsePayload(row.payload),
    createdAt: row.created_at,
  }));
}

export function setMeta(key: string, value: string): void {
  getDb()
    .prepare(
      `INSERT INTO meta (key, value) VALUES (?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    )
    .run(key, value);
}

export function getMeta(key: string): string | null {
  const row = getDb()
    .prepare("SELECT value FROM meta WHERE key = ?")
    .get(key) as { value?: string } | undefined;
  return row?.value ?? null;
}
