import { cpSync, existsSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const src = path.join(root, "web", "dist");
const dest = path.join(root, "web-dist");

if (!existsSync(src)) {
  console.error("web/dist not found — run `npm run build -w web` first");
  process.exit(1);
}
rmSync(dest, { recursive: true, force: true });
cpSync(src, dest, { recursive: true });
console.log("staged web/dist -> web-dist");
