import { cp, rm, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { DEFAULT_KB_REF, kbCacheDir, kbPathOverride, kbRefOverride } from "../dist/config.js";
import { fetchKb } from "../dist/kb/fetch.js";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const destination = path.join(root, "kb-data");

async function isDirectory(candidate) {
  try {
    return (await stat(candidate)).isDirectory();
  } catch {
    return false;
  }
}

const requestedRef = kbRefOverride() ?? DEFAULT_KB_REF;
const override = kbPathOverride();
const cached = kbCacheDir(requestedRef);

let source;
if (override) {
  if (!(await isDirectory(override))) {
    throw new Error(`DXPWISE_KB_PATH is not a directory: ${override}`);
  }
  source = path.resolve(override);
} else if (await isDirectory(cached)) {
  source = cached;
} else {
  source = (await fetchKb(requestedRef)).dir;
}

if (path.resolve(source) !== path.resolve(destination)) {
  await rm(destination, { recursive: true, force: true });
  await cp(source, destination, { recursive: true });
}

console.log(`staged KB@${requestedRef} -> kb-data`);
