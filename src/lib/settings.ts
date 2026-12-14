import { getMeta, setMeta } from "./db";

export interface Settings {
  defaultRepoPath: string;
}

const DEFAULT_REPO_PATH_KEY = "settings.defaultRepoPath";

export function getSettings(): Settings {
  return {
    defaultRepoPath: getMeta(DEFAULT_REPO_PATH_KEY) ?? "",
  };
}

export function saveSettings(input: Partial<Settings>): Settings {
  if (typeof input.defaultRepoPath === "string") {
    setMeta(DEFAULT_REPO_PATH_KEY, input.defaultRepoPath.trim());
  }
  return getSettings();
}
