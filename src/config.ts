import os from "node:os";
import path from "node:path";

export const KB_OWNER = "smithdak";
export const KB_REPO = "dxp-kb";
export const KB_DEFAULT_BRANCH = "main";
export const DEFAULT_KB_REF = "3452acb091f0100a120cd15a30c3dc078080322c";

export function cacheRoot(): string {
  const xdg = process.env.XDG_CACHE_HOME;
  const base = xdg && path.isAbsolute(xdg) ? xdg : path.join(os.homedir(), ".cache");
  return path.join(base, "open-dxp");
}

export function sanitizeRef(ref: string): string {
  return ref.replace(/[^A-Za-z0-9._-]/g, "-");
}

export function kbCacheDir(ref: string): string {
  return path.join(cacheRoot(), "kb", sanitizeRef(ref));
}

export function currentPointerPath(): string {
  return path.join(cacheRoot(), "kb", "current");
}

export function githubToken(): string | undefined {
  return process.env.OPEN_DXP_GITHUB_TOKEN ?? process.env.GITHUB_TOKEN ?? process.env.GH_TOKEN;
}

export function webPassword(): string | undefined {
  const pw = process.env.OPEN_DXP_WEB_PASSWORD;
  return pw && pw.length > 0 ? pw : undefined;
}
