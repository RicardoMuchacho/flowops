import { connection } from "next/server";
import { getMeta } from "@/lib/db";

const STALE_MS = 12_000;

export async function GET() {
  await connection();

  const lastSeen = getMeta("worker.heartbeat");
  const lastMs = lastSeen ? Date.parse(lastSeen) : Number.NaN;
  const online = Number.isFinite(lastMs) && Date.now() - lastMs < STALE_MS;

  return Response.json({
    worker: {
      online,
      lastSeen: Number.isFinite(lastMs) ? new Date(lastMs).toISOString() : null,
    },
  });
}
