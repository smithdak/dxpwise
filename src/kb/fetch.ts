import { spawnSync } from "node:child_process";
import { createWriteStream } from "node:fs";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  DEFAULT_KB_REF,
  KB_OWNER,
  KB_REPO,
  currentPointerPath,
  githubToken,
  kbCacheDir,
  kbRefOverride,
} from "../config.js";

export interface FetchResult {
  ref: string;
  dir: string;
}

function apiTarballUrl(ref: string): string {
  return `https://api.github.com/repos/${KB_OWNER}/${KB_REPO}/tarball/${ref}`;
}

function codeloadUrl(ref: string): string {
  return `https://codeload.github.com/${KB_OWNER}/${KB_REPO}/tar.gz/${ref}`;
}

async function downloadTo(
  url: string,
  headers: Record<string, string>,
  dest: string,
): Promise<void> {
  const res = await fetch(url, { headers, redirect: "follow" });
  if (!res.ok || !res.body) {
    throw new Error(`HTTP ${res.status} from ${url}`);
  }
  await pipeline(
    Readable.fromWeb(res.body as import("node:stream/web").ReadableStream),
    createWriteStream(dest),
  );
}

export async function fetchKb(rawRef?: string): Promise<FetchResult> {
  const ref = rawRef ?? kbRefOverride() ?? DEFAULT_KB_REF;
  const destDir = kbCacheDir(ref);
  const token = githubToken();
  const headers: Record<string, string> = {
    "User-Agent": "dxpwise",
    Accept: "application/vnd.github+json",
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const workRoot = await mkdtemp(path.join(tmpdir(), "dxpwise-kb-"));
  const tgz = path.join(workRoot, "kb.tar.gz");
  try {
    await mkdir(path.dirname(destDir), { recursive: true });
    try {
      await downloadTo(apiTarballUrl(ref), headers, tgz);
    } catch (err) {
      if (token) throw err;
      await downloadTo(codeloadUrl(ref), headers, tgz);
    }
    const extractTarget = path.join(workRoot, "out");
    await mkdir(extractTarget, { recursive: true });
    const tar = spawnSync("tar", ["-xzf", tgz, "-C", extractTarget], { stdio: "pipe" });
    if (tar.error) {
      throw new Error(
        `failed to run tar (${tar.error.message}); tar is required to unpack the KB archive`,
      );
    }
    if (tar.status !== 0) {
      throw new Error(`tar exited ${tar.status}: ${String(tar.stderr)}`);
    }
    const entries = await readdir(extractTarget);
    if (entries.length !== 1) {
      throw new Error(`unexpected archive layout: ${entries.length} top-level entries`);
    }
    await rm(destDir, { recursive: true, force: true });
    try {
      await rename(path.join(extractTarget, entries[0]), destDir);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "EXDEV") {
        await cp(path.join(extractTarget, entries[0]), destDir, { recursive: true });
      } else {
        throw err;
      }
    }
    await writeFile(currentPointerPath(), `${ref}\n`, "utf8");
    return { ref, dir: destDir };
  } finally {
    await rm(workRoot, { recursive: true, force: true });
  }
}

export async function readCachedRef(): Promise<string | undefined> {
  try {
    await stat(currentPointerPath());
    const v = await readFile(currentPointerPath(), "utf8");
    return v.trim() || undefined;
  } catch {
    return undefined;
  }
}
