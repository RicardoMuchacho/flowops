import { connection } from "next/server";
import { getSettings, saveSettings } from "@/lib/settings";

export async function GET() {
  await connection();
  return Response.json({ settings: getSettings() });
}

export async function PATCH(request: Request) {
  await connection();

  const body = (await request.json().catch(() => null)) as {
    defaultRepoPath?: unknown;
  } | null;

  if (!body || typeof body.defaultRepoPath !== "string") {
    return Response.json(
      { error: "defaultRepoPath debe ser un texto." },
      { status: 400 },
    );
  }

  const settings = saveSettings({ defaultRepoPath: body.defaultRepoPath });
  return Response.json({ settings });
}
