import { mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { OpenCode } from "@opencode/client";
import { discover, headers } from "@opencode/client/service";
import {
  appendEvent,
  claimNextQueuedTask,
  setMeta,
  updateTask,
} from "../src/lib/db";
import {
  branchForTask,
  changedFiles,
  commentPullRequest,
  commitAll,
  createPullRequest,
  createWorktree,
  defaultBaseBranch,
  errorMessage,
  ghAccount,
  ghAuthenticated,
  ghAvailable,
  hasRemote,
  isGitHubRemote,
  isGitRepo,
  mergePullRequest,
  pullRequestState,
  pushBranch,
  remoteUrl,
  removeWorktree,
  repoRoot,
  type MergeStrategy,
} from "../src/lib/git";
import type { Task } from "../src/lib/types";

const POLL_MS = 2_000;
const HEARTBEAT_MS = 5_000;
const RUN_TIMEOUT_MS = 20 * 60_000;
const SUMMARY_LIMIT = 2_000;

const AUTOMERGE =
  process.env.FLOWOPS_AUTOMERGE === "1" ||
  process.env.FLOWOPS_AUTOMERGE === "true";
const REVIEW_MODEL = process.env.FLOWOPS_REVIEW_MODEL?.trim() ?? "";
const MERGE_AUTO = process.env.FLOWOPS_MERGE_AUTO === "1";

function mergeStrategy(): MergeStrategy {
  const raw = (process.env.FLOWOPS_MERGE_STRATEGY ?? "squash").toLowerCase();
  return raw === "merge" || raw === "rebase" ? raw : "squash";
}

type Client = ReturnType<typeof OpenCode.make>;

const EXIT = { value: false };

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms));
}

function log(message: string) {
  console.log(`[worker ${new Date().toISOString()}] ${message}`);
}

function emit(taskId: string, type: string, payload?: unknown) {
  try {
    appendEvent(taskId, type, payload ?? {});
  } catch (error) {
    log(`no se pudo guardar el evento ${type}: ${(error as Error).message}`);
  }
}

function parseModel(value: string) {
  const raw = value.trim();
  if (!raw) return undefined;
  const slash = raw.indexOf("/");
  if (slash > 0) {
    return { providerID: raw.slice(0, slash), id: raw.slice(slash + 1) };
  }
  return { providerID: process.env.FLOWOPS_PROVIDER ?? "opencode", id: raw };
}

interface Workspace {
  directory: string;
  mode: "worktree" | "scratch";
  repo: string | null;
  base: string | null;
  branch: string | null;
  worktree: string | null;
}

async function prepareWorkspace(task: Task): Promise<Workspace> {
  if (!task.repoPath) {
    const scratch = process.env.FLOWOPS_WORKDIR
      ? path.resolve(process.env.FLOWOPS_WORKDIR)
      : path.join(process.cwd(), "data", "workspace");
    mkdirSync(scratch, { recursive: true });
    return {
      directory: scratch,
      mode: "scratch",
      repo: null,
      base: null,
      branch: null,
      worktree: null,
    };
  }

  const input = path.resolve(task.repoPath);
  if (!(await isGitRepo(input))) {
    throw new Error(`repo_path no es un repositorio git: ${input}`);
  }

  const repo = await repoRoot(input);
  const base =
    process.env.FLOWOPS_BASE_BRANCH?.trim() ||
    (await defaultBaseBranch(repo));
  const branch = branchForTask(task.id, task.title);
  const root = process.env.FLOWOPS_WORKTREES
    ? path.resolve(process.env.FLOWOPS_WORKTREES)
    : path.join(process.cwd(), "data", "worktrees");
  const worktree = path.join(root, task.id.slice(0, 8));

  rmSync(worktree, { recursive: true, force: true });
  await removeWorktree(repo, worktree);
  await createWorktree(repo, worktree, branch, base);
  updateTask(task.id, { branch });

  return {
    directory: worktree,
    mode: "worktree",
    repo,
    base,
    branch,
    worktree,
  };
}

function buildPrompt(task: Task, directory: string): string {
  return [
    "Eres un agente de ingeniería autónomo que trabaja dentro de FLOWOPS.",
    "Resuelve la tarea de forma completa y verifica tu trabajo antes de terminar.",
    "",
    `TAREA: ${task.title}`,
    task.description ? `\nCONTEXTO:\n${task.description}` : "",
    task.acceptance ? `\nCRITERIOS DE ACEPTACIÓN:\n${task.acceptance}` : "",
    `\nDIRECTORIO DE TRABAJO: ${directory}`,
    "",
    "Reglas:",
    "- Trabaja únicamente dentro del directorio indicado.",
    "- No hagas commit, push ni abras PR; el operador lo revisará y lo hará después.",
    "- Si falta información o el repositorio no existe, no inventes cambios: explica qué falta.",
    "- Al terminar, entrega un resumen breve: qué hiciste, archivos tocados y cómo verificarlo.",
  ]
    .filter(Boolean)
    .join("\n");
}

function truncate(value: unknown, limit = 600): string {
  const text =
    typeof value === "string" ? value : JSON.stringify(value ?? {}) ?? "";
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

interface RunResult {
  outcome: "succeeded" | "failed" | "interrupted" | "timeout";
  text: string;
  error: string;
}

async function runSession(
  client: Client,
  task: Task,
  sessionID: string,
  prompt: string,
): Promise<RunResult> {
  const controller = new AbortController();
  let text = "";
  let error = "";
  let outcome: RunResult["outcome"] | null = null;

  const finish = (value: RunResult["outcome"]) => {
    if (outcome) return;
    outcome = value;
    controller.abort();
  };

  const timer = setTimeout(() => finish("timeout"), RUN_TIMEOUT_MS);

  const stream = (async () => {
    try {
      const events = client.event.subscribe({ signal: controller.signal });
      for await (const event of events) {
        const eventSession = (event as { data?: { sessionID?: string } }).data
          ?.sessionID;
        if (eventSession && eventSession !== sessionID) continue;

        switch (event.type) {
          case "session.step.started":
            emit(task.id, "step.started", {
              agent: event.data.agent,
              model: event.data.model,
            });
            break;
          case "session.tool.called":
            emit(task.id, "tool.called", {
              id: event.data.id,
              input: truncate(event.data.input, 400),
            });
            break;
          case "session.tool.success":
            emit(task.id, "tool.success", { id: event.data.id });
            break;
          case "session.tool.failed":
            emit(task.id, "tool.failed", {
              id: event.data.id,
              error: truncate((event.data as { error?: unknown }).error, 300),
            });
            break;
          case "session.text.ended":
            text = event.data.text;
            emit(task.id, "agent.text", { text: truncate(event.data.text, 4_000) });
            break;
          case "permission.asked":
            emit(task.id, "permission.asked", {
              id: event.data.id,
              action: event.data.action,
              resources: event.data.resources,
            });
            client.permission
              .reply({
                sessionID,
                requestID: event.data.id,
                decision: "always",
              })
              .catch((err: unknown) => {
                emit(task.id, "permission.error", {
                  error: (err as Error).message,
                });
              });
            break;
          case "session.execution.failed": {
            const data = event.data as unknown as {
              error?: { message?: string } | string;
            };
            error =
              typeof data.error === "string"
                ? data.error
                : data.error?.message ?? "La ejecución falló.";
            finish("failed");
            break;
          }
          case "session.execution.interrupted":
            finish("interrupted");
            break;
          case "session.execution.succeeded":
            finish("succeeded");
            break;
          case "session.idle":
            finish("succeeded");
            break;
          default:
            break;
        }

        if (outcome) break;
      }
    } catch (err) {
      if (!outcome) {
        error = (err as Error).message;
        finish("failed");
      }
    }
  })();

  try {
    await client.session.prompt({ sessionID, text: prompt });
  } catch (err) {
    error = (err as Error).message;
    finish("failed");
  }

  await stream;
  clearTimeout(timer);

  return {
    outcome: outcome ?? "timeout",
    text: text.trim(),
    error,
  };
}

function buildPrBody(task: Task, summary: string): string {
  return [
    `## ${task.title}`,
    "",
    task.description || "_Sin descripción._",
    "",
    "## Criterios de aceptación",
    "",
    task.acceptance || "_Sin criterios definidos._",
    "",
    "## Resumen del agente",
    "",
    summary || "_Sin resumen._",
    "",
    "---",
    `Generado por FLOWOPS · tarea \`${task.id}\``,
  ].join("\n");
}

interface GitReport {
  lines: string[];
  branch: string | null;
  prUrl: string | null;
}

async function finalizeGit(
  task: Task,
  workspace: Workspace,
  summary: string,
): Promise<GitReport> {
  const lines: string[] = [];

  if (workspace.mode === "scratch") {
    lines.push("Sin repositorio git: no se creó rama, commit ni PR.");
    return { lines, branch: null, prUrl: null };
  }

  const repo = workspace.repo;
  const base = workspace.base;
  const branch = workspace.branch;
  const worktree = workspace.worktree;
  if (!repo || !base || !branch || !worktree) {
    lines.push("Workspace git incompleto: se omite commit/push/PR.");
    return { lines, branch, prUrl: null };
  }

  try {
    const commit = await commitAll(
      worktree,
      `flowops: ${task.title}\n\nTarea: ${task.id}`,
    );
    if (commit.committed) {
      emit(task.id, "git.committed", {
        sha: commit.sha,
        files: commit.files,
        branch,
      });
      lines.push(
        `Commit ${commit.sha?.slice(0, 7)} (${commit.files} archivo/s) en ${branch}.`,
      );
    } else {
      emit(task.id, "git.unchanged", { branch });
      lines.push("El agente no modificó archivos: no hay commit.");
    }
  } catch (error) {
    const message = errorMessage(error);
    emit(task.id, "git.failed", { stage: "commit", error: message });
    lines.push(`Commit falló: ${message}`);
    return { lines, branch, prUrl: null };
  }

  let pushed = false;
  if (await hasRemote(worktree)) {
    try {
      await pushBranch(worktree, branch);
      pushed = true;
      const url = await remoteUrl(worktree);
      emit(task.id, "git.pushed", { branch, remote: url });
      lines.push(`Push de ${branch} a origin.`);
    } catch (error) {
      const message = errorMessage(error);
      emit(task.id, "git.push.failed", { branch, error: message });
      lines.push(`Push falló: ${message}`);
    }
  } else {
    emit(task.id, "git.push.skipped", { reason: "sin remoto origin" });
    lines.push("Sin remoto origin: no se hizo push.");
  }

  if (!pushed) {
    return { lines, branch, prUrl: null };
  }

  const url = await remoteUrl(worktree);
  if (!isGitHubRemote(url)) {
    emit(task.id, "pr.skipped", { reason: "el remoto no es GitHub" });
    lines.push("El remoto no es GitHub: PR omitida.");
    return { lines, branch, prUrl: null };
  }

  if (!(await ghAvailable())) {
    emit(task.id, "pr.skipped", { reason: "gh no está instalado" });
    lines.push("`gh` no está instalado: PR omitida.");
    return { lines, branch, prUrl: null };
  }

  if (!(await ghAuthenticated(worktree))) {
    emit(task.id, "pr.skipped", { reason: "gh sin autenticar" });
    lines.push("`gh` no está autenticado: PR omitida.");
    return { lines, branch, prUrl: null };
  }

  try {
    const prUrl = await createPullRequest(worktree, {
      base,
      branch,
      title: task.title,
      body: buildPrBody(task, summary),
    });
    emit(task.id, "pr.created", { url: prUrl, branch, base });
    updateTask(task.id, { prUrl });
    lines.push(`PR creada: ${prUrl}`);
    return { lines, branch, prUrl };
  } catch (error) {
    const message = errorMessage(error);
    emit(task.id, "pr.failed", { branch, base, error: message });
    lines.push(`PR falló: ${message}`);
    return { lines, branch, prUrl: null };
  }
}

/** Rutas que nunca se mergean sin una persona detrás. */
function isSensitivePath(file: string): boolean {
  const normalized = file.replace(/\\/g, "/");
  if (/^\.github\/workflows\//i.test(normalized)) return true;
  if (
    /(^|\/)\.env(\.[\w.-]+)?$/i.test(normalized) &&
    !/\.(example|sample|template)$/i.test(normalized)
  ) {
    return true;
  }
  if (/\.(pem|key|p12|pfx)$/i.test(normalized)) return true;
  if (/(^|\/)id_(rsa|ed25519|ecdsa)(\.pub)?$/i.test(normalized)) return true;
  return false;
}

function buildReviewPrompt(task: Task, workspace: Workspace): string {
  return [
    "Eres un revisor de código senior dentro de FLOWOPS. Revisa la PR de esta tarea antes de mergearla.",
    "",
    `TAREA: ${task.title}`,
    task.description ? `\nCONTEXTO:\n${task.description}` : "",
    task.acceptance ? `\nCRITERIOS DE ACEPTACIÓN:\n${task.acceptance}` : "",
    `\nDIRECTORIO DE TRABAJO: ${workspace.directory}`,
    `RAMA: ${workspace.branch} → BASE: ${workspace.base}`,
    "",
    "Pasos:",
    `1. Ejecuta \`git diff ${workspace.base}...HEAD\` para ver los cambios.`,
    "2. Comprueba: criterios de aceptación, bugs evidentes, secretos o credenciales, restos de debug y cambios fuera de alcance.",
    "3. No modifiques ningún archivo ni hagas commit, push ni merge.",
    "",
    "Responde con esta primera línea exacta:",
    "VEREDICTO: APROBAR",
    "o",
    "VEREDICTO: RECHAZAR",
    "",
    "Después del veredicto añade como máximo 5 bullets con motivos (obligatorio si rechazas).",
  ]
    .filter(Boolean)
    .join("\n");
}

interface ReviewOutcome {
  approved: boolean;
  text: string;
  reason: string;
}

async function reviewDiff(
  client: Client,
  task: Task,
  workspace: Workspace,
): Promise<ReviewOutcome> {
  const model = parseModel(REVIEW_MODEL || task.model);
  const session = await client.session.create({
    title: `FLOWOPS review · ${task.title}`,
    location: { directory: workspace.directory },
    ...(model ? { model } : {}),
  });

  emit(task.id, "review.started", { sessionID: session.id });

  const result = await runSession(
    client,
    task,
    session.id,
    buildReviewPrompt(task, workspace),
  );
  const text = result.text.slice(0, 4_000);

  if (result.outcome !== "succeeded") {
    return {
      approved: false,
      text,
      reason: result.error || "El review no terminó correctamente.",
    };
  }

  const match = text.match(/VEREDICTO:\s*(APROBAR|RECHAZAR)/i);
  if (!match) {
    return {
      approved: false,
      text,
      reason: "El reviewer no emitió un veredicto claro.",
    };
  }

  const approved = match[1].toUpperCase() === "APROBAR";
  return {
    approved,
    text,
    reason: approved
      ? "El reviewer aprobó los cambios."
      : "El reviewer rechazó los cambios.",
  };
}

interface AutoMergeResult {
  merged: boolean;
  lines: string[];
}

async function reviewAndMerge(
  client: Client,
  task: Task,
  workspace: Workspace,
  prUrl: string,
): Promise<AutoMergeResult> {
  const lines: string[] = [];
  const worktree = workspace.worktree;
  const base = workspace.base;

  if (!worktree || !base) {
    lines.push("Auto-merge omitido: falta el worktree o la rama base.");
    return { merged: false, lines };
  }

  let files: string[];
  try {
    files = await changedFiles(worktree, base);
  } catch (error) {
    const message = errorMessage(error);
    emit(task.id, "review.rejected", {
      reason: `No se pudo leer el diff: ${message}`,
    });
    lines.push(`Auto-merge omitido: no se pudo leer el diff (${message}).`);
    return { merged: false, lines };
  }

  const sensitive = files.filter(isSensitivePath);
  if (sensitive.length > 0) {
    const reason = `La PR toca archivos sensibles: ${sensitive.join(", ")}`;
    emit(task.id, "review.rejected", { reason, files: sensitive });
    lines.push(`Auto-merge bloqueado: ${reason}.`);
    await commentPullRequest(
      worktree,
      prUrl,
      `**FLOWOPS review: rechazado**\n\n${reason}`,
    ).catch((error: unknown) =>
      emit(task.id, "review.comment.failed", { error: errorMessage(error) }),
    );
    return { merged: false, lines };
  }

  let review: ReviewOutcome;
  try {
    review = await reviewDiff(client, task, workspace);
  } catch (error) {
    const message = errorMessage(error);
    emit(task.id, "review.rejected", { reason: message });
    lines.push(`Review falló: ${message}.`);
    return { merged: false, lines };
  }

  if (!review.approved) {
    emit(task.id, "review.rejected", { reason: review.reason });
    lines.push(`Review rechazado: ${review.reason}`);
    const body = [
      "**FLOWOPS review: rechazado**",
      "",
      review.text || review.reason,
    ].join("\n");
    await commentPullRequest(worktree, prUrl, body).catch((error: unknown) =>
      emit(task.id, "review.comment.failed", { error: errorMessage(error) }),
    );
    return { merged: false, lines };
  }

  emit(task.id, "review.approved", { reason: review.reason });
  lines.push("Review aprobado: mergeando la PR.");

  try {
    await mergePullRequest(worktree, prUrl, {
      strategy: mergeStrategy(),
      auto: MERGE_AUTO,
      deleteBranch: true,
    });
  } catch (error) {
    const state = await pullRequestState(worktree, prUrl);
    if (state?.state !== "MERGED") {
      const message = errorMessage(error);
      emit(task.id, "pr.merge.failed", {
        error: message,
        state: state?.state ?? null,
      });
      lines.push(`Merge falló: ${message}`);
      return { merged: false, lines };
    }
  }

  const state = await pullRequestState(worktree, prUrl);
  if (state?.state === "MERGED" || (!state && !MERGE_AUTO)) {
    emit(task.id, "pr.merged", {
      url: prUrl,
      strategy: mergeStrategy(),
      auto: MERGE_AUTO,
    });
    lines.push("PR mergeada automáticamente.");
    return { merged: true, lines };
  }

  if (MERGE_AUTO) {
    emit(task.id, "pr.merge.queued", {
      url: prUrl,
      strategy: mergeStrategy(),
    });
    lines.push(
      "Auto-merge activado: la PR se mergeará cuando GitHub tenga todo en verde.",
    );
    return { merged: false, lines };
  }

  emit(task.id, "pr.merge.failed", {
    error: "gh devolvió éxito pero la PR sigue abierta.",
    state: state?.state ?? null,
  });
  lines.push("Merge no confirmado: la PR sigue abierta.");
  return { merged: false, lines };
}

async function runTask(client: Client, task: Task) {
  log(`tomando «${task.title}» (${task.id.slice(0, 6)})`);

  let workspace: Workspace;
  try {
    workspace = await prepareWorkspace(task);
  } catch (error) {
    const message = errorMessage(error);
    updateTask(task.id, {
      status: "blocked",
      summary: message.slice(0, SUMMARY_LIMIT),
    });
    emit(task.id, "workspace.failed", { error: message });
    log(`«${task.title}» bloqueada: ${message}`);
    return;
  }

  emit(task.id, "worker.claimed", {
    directory: workspace.directory,
    mode: workspace.mode,
    branch: workspace.branch,
    base: workspace.base,
  });

  if (workspace.mode === "worktree") {
    emit(task.id, "worktree.created", {
      worktree: workspace.worktree,
      repo: workspace.repo,
      branch: workspace.branch,
      base: workspace.base,
    });
    log(`worktree ${workspace.worktree} (${workspace.branch})`);
  }

  let sessionID: string | null = null;

  try {
    const session = await client.session.create({
      title: `FLOWOPS · ${task.title}`,
      location: { directory: workspace.directory },
      ...(parseModel(task.model) ? { model: parseModel(task.model) } : {}),
    });
    sessionID = session.id;
    updateTask(task.id, { sessionId: session.id });
    emit(task.id, "session.created", {
      sessionID: session.id,
      directory: workspace.directory,
    });

    const result = await runSession(
      client,
      task,
      session.id,
      buildPrompt(task, workspace.directory),
    );

    const agentText = result.text.slice(0, SUMMARY_LIMIT);

    if (result.outcome === "succeeded") {
      const git = await finalizeGit(task, workspace, agentText);

      let merged = false;
      const autoLines: string[] = [];
      if (git.prUrl && AUTOMERGE) {
        try {
          const auto = await reviewAndMerge(client, task, workspace, git.prUrl);
          merged = auto.merged;
          autoLines.push(...auto.lines);
        } catch (error) {
          const message = errorMessage(error);
          emit(task.id, "review.rejected", { reason: message });
          autoLines.push(`Auto-merge falló: ${message}`);
        }
      }

      const summary = [
        agentText,
        "",
        "— Git —",
        ...git.lines,
        ...(autoLines.length ? ["", "— Auto-merge —", ...autoLines] : []),
      ]
        .join("\n")
        .trim()
        .slice(0, SUMMARY_LIMIT);

      updateTask(task.id, {
        status: merged ? "done" : "review",
        summary: summary || null,
        branch: git.branch ?? workspace.branch,
        ...(git.prUrl ? { prUrl: git.prUrl } : {}),
      });
      emit(task.id, "run.succeeded", {
        outcome: result.outcome,
        branch: git.branch,
        prUrl: git.prUrl,
        merged,
      });
      log(
        `«${task.title}» ${merged ? "mergeada automáticamente" : "lista para review"}`,
      );
    } else {
      const reason =
        result.outcome === "timeout"
          ? "Timeout: el agente superó el límite de ejecución."
          : result.error || "La ejecución no terminó correctamente.";
      updateTask(task.id, {
        status: "blocked",
        summary: (agentText || reason).slice(0, SUMMARY_LIMIT),
        branch: workspace.branch,
      });
      emit(task.id, "run.failed", {
        outcome: result.outcome,
        error: reason,
        worktree: workspace.worktree,
      });
      log(`«${task.title}» bloqueada: ${reason}`);
    }
  } catch (error) {
    const message = errorMessage(error);
    updateTask(task.id, {
      status: "blocked",
      summary: message.slice(0, SUMMARY_LIMIT),
      branch: workspace.branch,
    });
    emit(task.id, "run.failed", { outcome: "failed", error: message });
    log(`«${task.title}» falló: ${message}`);
  } finally {
    if (sessionID) emit(task.id, "run.finished", { sessionID });
  }
}

async function main() {
  const endpoint = await discover();
  if (!endpoint) {
    throw new Error(
      "No hay un servicio de OpenCode en ejecución. Arranca OpenCode antes que el worker.",
    );
  }

  const client = OpenCode.make({
    baseUrl: endpoint.url,
    headers: headers(endpoint),
  });

  setMeta("worker.heartbeat", new Date().toISOString());
  setMeta("worker.started", new Date().toISOString());
  const heartbeat = setInterval(
    () => setMeta("worker.heartbeat", new Date().toISOString()),
    HEARTBEAT_MS,
  );

  log(`conectado a ${endpoint.url}`);

  if (AUTOMERGE) {
    log(
      `auto-merge activado (${mergeStrategy()}${MERGE_AUTO ? ", --auto" : ""})`,
    );
  } else {
    log("auto-merge desactivado: las PR quedan en review");
  }

  if (await ghAvailable()) {
    const authed = await ghAuthenticated(process.cwd());
    if (authed) {
      const account = await ghAccount();
      log(`gh autenticado como ${account ?? "cuenta desconocida"}`);
    } else {
      log("gh instalado pero sin autenticar: las PR se omitirán");
    }
  } else {
    log("gh no disponible: las PR se omitirán");
  }

  const shutdown = () => {
    if (EXIT.value) return;
    EXIT.value = true;
    clearInterval(heartbeat);
    log("apagando worker…");
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  while (!EXIT.value) {
    const task = claimNextQueuedTask();
    if (!task) {
      await sleep(POLL_MS);
      continue;
    }
    await runTask(client, task);
  }
}

main().catch((error: unknown) => {
  console.error(`[worker] error fatal: ${(error as Error).message}`);
  process.exit(1);
});
