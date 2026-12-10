import { deleteTask, getTask, updateTask } from "@/lib/db";
import { isPriority, isTaskStatus, type Task } from "@/lib/types";

type PatchBody = Record<string, unknown>;

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const task = getTask(id);
  if (!task) return Response.json({ error: "No existe." }, { status: 404 });
  return Response.json({ task });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const body = (await request.json().catch(() => null)) as PatchBody | null;

  if (!body || typeof body !== "object") {
    return Response.json({ error: "Cuerpo inválido." }, { status: 400 });
  }

  const patch: Partial<Task> = {};

  if ("status" in body) {
    if (!isTaskStatus(body.status)) {
      return Response.json({ error: "Estado inválido." }, { status: 400 });
    }
    patch.status = body.status;
  }

  if ("priority" in body) {
    if (!isPriority(body.priority)) {
      return Response.json({ error: "Prioridad inválida." }, { status: 400 });
    }
    patch.priority = body.priority;
  }

  for (const key of ["title", "description", "acceptance", "agent", "model", "repoPath"] as const) {
    if (key in body && typeof body[key] === "string") {
      if (key === "title" && !(body[key] as string).trim()) {
        return Response.json({ error: "El título no puede estar vacío." }, { status: 400 });
      }
      patch[key] = (body[key] as string).trim();
    }
  }

  const task = updateTask(id, patch);
  if (!task) return Response.json({ error: "No existe." }, { status: 404 });

  return Response.json({ task });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const { id } = await context.params;
  const removed = deleteTask(id);
  if (!removed) return Response.json({ error: "No existe." }, { status: 404 });
  return Response.json({ ok: true });
}
