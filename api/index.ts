import type { IncomingMessage, ServerResponse } from "node:http";

import { createAgentFromEnv } from "../src/agent/index.js";
import { createWebRequestHandler } from "../src/web-server.js";

const requestHandlerPromise = (async () => {
  const availability = await createAgentFromEnv();
  return createWebRequestHandler({
    agent: availability.available ? availability.agent : undefined,
  });
})();

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const requestHandler = await requestHandlerPromise;
  await requestHandler(req, res);
}
