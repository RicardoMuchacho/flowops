import { execFile } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);

const MAX_BUFFER = 10 * 1024 * 1024;

interface CommandResult {
  stdout: string;
  stderr: string;
}

async function run(
  command: string,
  args: string[],
  cwd: string,
): Promise<CommandResult> {
  const { stdout, stderr } = await exec(command, args, {
    cwd,
    maxBuffer: MAX_BUFFER,
    windowsHide: true,
  });
  return { stdout: stdout.trim(), stderr: stderr.trim() };
}

function git(args: string[], cwd: string): Promise<CommandResult> {
  return run("git", args, cwd);
}

export function errorMessage(error: unknown): string {
  if (error && typeof error === "object") {
    const candidate = error as { stderr?: string; message?: string };
    if (candidate.stderr?.trim()) return candidate.stderr.trim();
    if (candidate.message) return candidate.message;
  }
  return String(error);
}

export async function isGitRepo(directory: string): Promise<boolean> {
  try {
    const { stdout } = await git(["rev-parse", "--is-inside-work-tree"], directory);
    return stdout === "true";
  } catch {
    return false;
  }
}

export async function repoRoot(directory: string): Promise<string> {
  const { stdout } = await git(["rev-parse", "--show-toplevel"], directory);
  return stdout;
}

export async function currentBranch(directory: string): Promise<string> {
  const { stdout } = await git(["rev-parse", "--abbrev-ref", "HEAD"], directory);
  return stdout;
}

export async function defaultBaseBranch(directory: string): Promise<string> {
  try {
    const { stdout } = await git(
      ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"],
      directory,
    );
    if (stdout) return stdout.replace(/^origin\//, "");
  } catch {
    // Sin origin/HEAD; se prueba con las ramas habituales.
  }

  for (const candidate of ["main", "master"]) {
    try {
      await git(["rev-parse", "--verify", candidate], directory);
      return candidate;
    } catch {
      // Sigue con la siguiente candidata.
    }
  }

  return currentBranch(directory);
}

export async function hasRemote(directory: string): Promise<boolean> {
  try {
    const { stdout } = await git(["remote"], directory);
    return stdout.split(/\r?\n/).includes("origin");
  } catch {
    return false;
  }
}

export async function remoteUrl(directory: string): Promise<string | null> {
  try {
    const { stdout } = await git(["remote", "get-url", "origin"], directory);
    return stdout || null;
  } catch {
    return null;
  }
}

export function isGitHubRemote(url: string | null): boolean {
  if (!url) return false;
  return /github\.com[:/]/i.test(url);
}

export async function createWorktree(
  repo: string,
  worktreePath: string,
  branch: string,
  base: string,
): Promise<void> {
  if (existsSync(worktreePath)) {
    rmSync(worktreePath, { recursive: true, force: true });
  }
  try {
    await git(["worktree", "prune"], repo);
  } catch {
    // prune es best-effort.
  }
  mkdirSync(worktreePath, { recursive: true });
  try {
    await git(["worktree", "add", "-b", branch, worktreePath, base], repo);
  } catch {
    // La rama ya puede existir: se reutiliza.
    await git(["worktree", "add", worktreePath, branch], repo);
  }
}

export async function removeWorktree(
  repo: string,
  worktreePath: string,
): Promise<void> {
  try {
    await git(["worktree", "remove", "--force", worktreePath], repo);
  } catch {
    // Si ya no existe, no hay nada que limpiar.
  }
}

export interface CommitResult {
  committed: boolean;
  sha: string | null;
  files: number;
}

export async function commitAll(
  worktree: string,
  message: string,
): Promise<CommitResult> {
  const { stdout: status } = await git(["status", "--porcelain"], worktree);
  if (!status) {
    return { committed: false, sha: null, files: 0 };
  }

  const files = status.split(/\r?\n/).filter(Boolean).length;

  const identity: string[] = [];
  try {
    const { stdout } = await git(["config", "user.email"], worktree);
    if (!stdout) throw new Error("sin email");
  } catch {
    identity.push(
      "-c",
      "user.name=FLOWOPS Agent",
      "-c",
      "user.email=flowops@localhost",
    );
  }

  await git(["add", "-A"], worktree);
  await git([...identity, "commit", "-m", message], worktree);
  const { stdout: sha } = await git(["rev-parse", "HEAD"], worktree);

  return { committed: true, sha, files };
}

export async function pushBranch(
  worktree: string,
  branch: string,
): Promise<void> {
  await git(["push", "-u", "origin", branch], worktree);
}

let ghPath: string | null | undefined;

/**
 * Resuelve el ejecutable de `gh`. Un worker arrancado antes de instalar GitHub
 * CLI conserva un PATH antiguo, así que además de "gh" probamos las rutas
 * habituales de Windows y la variable FLOWOPS_GH.
 */
export async function resolveGh(): Promise<string | null> {
  if (ghPath !== undefined) return ghPath;

  const candidates: string[] = [];
  if (process.env.FLOWOPS_GH) candidates.push(process.env.FLOWOPS_GH);
  candidates.push("gh");

  if (process.platform === "win32") {
    if (process.env.ProgramFiles) {
      candidates.push(path.join(process.env.ProgramFiles, "GitHub CLI", "gh.exe"));
    }
    if (process.env["ProgramFiles(x86)"]) {
      candidates.push(
        path.join(process.env["ProgramFiles(x86)"], "GitHub CLI", "gh.exe"),
      );
    }
    if (process.env.LOCALAPPDATA) {
      candidates.push(
        path.join(
          process.env.LOCALAPPDATA,
          "Microsoft",
          "WinGet",
          "Links",
          "gh.exe",
        ),
        path.join(
          process.env.LOCALAPPDATA,
          "Programs",
          "GitHub CLI",
          "gh.exe",
        ),
      );
    }
  }

  for (const candidate of candidates) {
    try {
      await run(candidate, ["--version"], process.cwd());
      ghPath = candidate;
      return candidate;
    } catch {
      // Prueba con la siguiente ruta.
    }
  }

  ghPath = null;
  return null;
}

export async function ghAvailable(): Promise<boolean> {
  return (await resolveGh()) !== null;
}

export async function ghAuthenticated(worktree: string): Promise<boolean> {
  const gh = await resolveGh();
  if (!gh) return false;
  try {
    await run(gh, ["auth", "status"], worktree);
    return true;
  } catch {
    return false;
  }
}

export async function createPullRequest(
  worktree: string,
  input: { base: string; branch: string; title: string; body: string },
): Promise<string> {
  const gh = await resolveGh();
  if (!gh) throw new Error("GitHub CLI (gh) no está disponible.");
  const { stdout } = await run(
    gh,
    [
      "pr",
      "create",
      "--base",
      input.base,
      "--head",
      input.branch,
      "--title",
      input.title,
      "--body",
      input.body,
    ],
    worktree,
  );
  return stdout.split(/\r?\n/).filter(Boolean).pop() ?? "";
}

export type MergeStrategy = "squash" | "merge" | "rebase";

export interface MergeOptions {
  strategy: MergeStrategy;
  auto: boolean;
  deleteBranch: boolean;
}

export async function mergePullRequest(
  worktree: string,
  url: string,
  options: MergeOptions,
): Promise<void> {
  const gh = await resolveGh();
  if (!gh) throw new Error("GitHub CLI (gh) no está disponible.");
  const args = ["pr", "merge", url, `--${options.strategy}`];
  if (options.auto) args.push("--auto");
  if (options.deleteBranch) args.push("--delete-branch");
  await run(gh, args, worktree);
}

export async function commentPullRequest(
  worktree: string,
  url: string,
  body: string,
): Promise<void> {
  const gh = await resolveGh();
  if (!gh) throw new Error("GitHub CLI (gh) no está disponible.");
  await run(gh, ["pr", "comment", url, "--body", body], worktree);
}

export interface PullRequestState {
  state: string;
  mergedAt: string | null;
}

export async function pullRequestState(
  worktree: string,
  url: string,
): Promise<PullRequestState | null> {
  const gh = await resolveGh();
  if (!gh) return null;
  try {
    const { stdout } = await run(
      gh,
      ["pr", "view", url, "--json", "state,mergedAt"],
      worktree,
    );
    return JSON.parse(stdout) as PullRequestState;
  } catch {
    return null;
  }
}

export async function changedFiles(
  worktree: string,
  base: string,
): Promise<string[]> {
  const { stdout } = await git(
    ["diff", "--name-only", `${base}...HEAD`],
    worktree,
  );
  return stdout.split(/\r?\n/).filter(Boolean);
}

export async function ghAccount(): Promise<string | null> {
  const gh = await resolveGh();
  if (!gh) return null;
  try {
    const { stdout } = await run(
      gh,
      ["api", "user", "--jq", ".login"],
      process.cwd(),
    );
    return stdout || null;
  } catch {
    return null;
  }
}

export function slugify(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "task";
}

export function branchForTask(id: string, title: string): string {
  return `flowops/${id.slice(0, 8)}-${slugify(title)}`;
}
