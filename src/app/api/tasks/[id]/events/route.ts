import { connection } from "next/server";
import { getTask, listEvents } from "@/lib/db";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  await connection();
  const { id } = await context.params;

  if (!getTask(id)) {
    return Response.json({ error: "No existe." }, { status: 404 });
  }

  const afterParam = new URL(request.url).searchParams.get("after");
  const after = Number(afterParam ?? 0);
  const events = listEvents(id, Number.isFinite(after) && after > 0 ? after : 0);

  return Response.json({ events });
}
