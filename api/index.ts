import type { IncomingMessage, ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";

import { createAgentFromEnv } from "../src/agent/index.js";
import { createWebRequestHandler } from "../src/web-server.js";

const kbPath = fileURLToPath(new URL("../kb-data", import.meta.url));
process.env.DXPWISE_KB_PATH = kbPath;

const requestHandlerPromise = (async () => {
  const availability = await createAgentFromEnv();
  return createWebRequestHandler({
    kbPath,
    agent: availability.available ? availability.agent : undefined,
  });
})();

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const requestHandler = await requestHandlerPromise;
  await requestHandler(req, res);
}
