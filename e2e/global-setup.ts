import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer as createViteServer } from "vite";
import { startWebServer } from "../dist/web-server.js";

const apiPort = 18931;
const webPort = 15180;

export default async function globalSetup(): Promise<() => Promise<void>> {
  const e2eDir = path.dirname(fileURLToPath(import.meta.url));
  const repoRoot = path.resolve(e2eDir, "..");
  const previous = new Map(
    ["DXPWISE_KB_PATH", "DXPWISE_API_ORIGIN", "VITE_CLERK_PUBLISHABLE_KEY"].map((name) => [
      name,
      process.env[name],
    ]),
  );

  process.env.DXPWISE_KB_PATH = path.join(repoRoot, "test/fixtures");
  process.env.DXPWISE_API_ORIGIN = `http://127.0.0.1:${apiPort}`;
  process.env.VITE_CLERK_PUBLISHABLE_KEY = "";

  const api = await startWebServer({
    port: apiPort,
    host: "127.0.0.1",
    authenticator: null,
    store: null,
  });
  const vite = await createViteServer({
    root: path.join(repoRoot, "web"),
    configFile: path.join(repoRoot, "web/vite.config.ts"),
    server: {
      host: "127.0.0.1",
      port: webPort,
      strictPort: true,
    },
  });
  await vite.listen();

  return async () => {
    await vite.close();
    api.close();
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  };
}
