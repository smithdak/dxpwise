import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SKIP_DIRS = new Set(["unmapped", "gold", "prompts", ".git", ".github"]);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "kb-data");

async function walkJsonFiles(dir) {
  let out = [];
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (SKIP_DIRS.has(e.name)) continue;
      out = out.concat(await walkJsonFiles(full));
    } else if (e.isFile() && e.name.endsWith(".json")) {
      out.push(full);
    }
  }
  return out;
}

let opCount = 0;
let workCount = 0;
let rejectCount = 0;
const rejections = [];
const platformDir = path.join(root, "platforms");
for (const file of await walkJsonFiles(platformDir)) {
  let raw;
  try { raw = JSON.parse(await readFile(file, "utf8")); } catch (e) { rejectCount++; rejections.push({file, reason: e.message}); continue; }
  if (typeof raw.op_id !== "string") { rejectCount++; rejections.push({file, reason: "no op_id"}); continue; }
  opCount++;
}
const agencyDir = path.join(root, "agency");
for (const file of await walkJsonFiles(agencyDir)) {
  let raw;
  try { raw = JSON.parse(await readFile(file, "utf8")); } catch (e) { rejectCount++; rejections.push({file, reason: e.message}); continue; }
  if (typeof raw.title !== "string" && typeof raw.playbook_for !== "string") { rejectCount++; rejections.push({file, reason: "no title"}); continue; }
  workCount++;
}
console.log(`ops: ${opCount}, work: ${workCount}, rejected: ${rejectCount}`);
if (rejections.length > 0) {
  console.log("Rejections:");
  rejections.slice(0, 5).forEach(r => console.log(`  ${r.file}: ${r.reason}`));
}
