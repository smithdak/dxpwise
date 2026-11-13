// Dry run for scripts/seed-kb.mjs: builds the kb_records rows from kb-data/ and reports
// what the seed would write. Does not connect to a database.
// Prerequisites: `pnpm run build` and `node scripts/stage-kb.mjs`.
import path from "node:path";
import { fileURLToPath } from "node:url";

import { loadSeedRows } from "../dist/kb/db-seed.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "kb-data");

try {
  const { rows, stats } = await loadSeedRows(root);
  console.log(
    `rows: ${rows.length} (${stats.ops} ops, ${stats.work} work) from ${stats.files} files; ` +
      `${stats.rejected.length} rejected`,
  );
  for (const r of stats.rejected) console.log(`  rejected ${r.file}: ${r.reason}`);
} catch (err) {
  console.error(`seed would fail: ${err.message}`);
  process.exitCode = 1;
}
