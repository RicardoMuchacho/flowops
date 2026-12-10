import { connection } from "next/server";
import { createTask, listTasks } from "@/lib/db";
import {
  isPriority,
  isTaskStatus,
  type Priority,
  type TaskDraft,
} from "@/lib/types";

interface CreateBody extends Partial<TaskDraft> {
  status?: unknown;
}

export async function GET() {
  await connection();
  return Response.json({ tasks: listTasks() });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as CreateBody | null;

  if (!body || typeof body.title !== "string" || !body.title.trim()) {
    return Response.json(
      { error: "El título es obligatorio." },
      { status: 400 },
    );
  }

  const priority: Priority = isPriority(body.priority) ? body.priority : 2;
  const status = isTaskStatus(body.status) ? body.status : "backlog";
  const text = (value: unknown, fallback = "") =>
    typeof value === "string" ? value : fallback;

  const task = createTask({
    title: body.title,
    description: text(body.description),
    acceptance: text(body.acceptance),
    priority,
    agent: text(body.agent, "build") || "build",
    model: text(body.model),
    repoPath: text(body.repoPath),
    status,
  });

  return Response.json({ task }, { status: 201 });
}
