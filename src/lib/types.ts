export type TaskStatus =
  | "backlog"
  | "queued"
  | "running"
  | "review"
  | "done"
  | "blocked";

export type Priority = 1 | 2 | 3;

export interface Task {
  id: string;
  title: string;
  description: string;
  acceptance: string;
  status: TaskStatus;
  priority: Priority;
  agent: string;
  model: string;
  repoPath: string;
  branch: string | null;
  prUrl: string | null;
  summary: string | null;
  sessionId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TaskEvent {
  seq: number;
  id: string;
  taskId: string;
  type: string;
  payload: unknown;
  createdAt: string;
}

export interface TaskDraft {
  title: string;
  description: string;
  acceptance: string;
  priority: Priority;
  agent: string;
  model: string;
  repoPath: string;
}

export type Tone = "neutral" | "lime" | "amber" | "sky" | "mint" | "rose";

export interface ColumnDef {
  id: TaskStatus;
  label: string;
  index: string;
  tone: Tone;
  hint: string;
}

export const STATUSES: TaskStatus[] = [
  "backlog",
  "queued",
  "running",
  "review",
  "done",
  "blocked",
];

export const COLUMNS: ColumnDef[] = [
  { id: "backlog", label: "Backlog", index: "01", tone: "neutral", hint: "Ideas sin priorizar" },
  { id: "queued", label: "Queue", index: "02", tone: "lime", hint: "Listas para el agente" },
  { id: "running", label: "Running", index: "03", tone: "amber", hint: "El agente está trabajando" },
  { id: "review", label: "Review", index: "04", tone: "sky", hint: "Esperando revisión humana" },
  { id: "done", label: "Done", index: "05", tone: "mint", hint: "Completadas y aprobadas" },
  { id: "blocked", label: "Issues", index: "06", tone: "rose", hint: "Bloqueadas o fallidas" },
];

export function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === "string" && (STATUSES as string[]).includes(value);
}

export function isPriority(value: unknown): value is Priority {
  return value === 1 || value === 2 || value === 3;
}
