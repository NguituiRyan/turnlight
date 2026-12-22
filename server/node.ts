// Turns Node's (req, res) into the Request/Response the handlers use. Used by the dev server and by the Vercel function.

import type { IncomingMessage, ServerResponse } from "node:http";
import { handle, type Env } from "./handlers.ts";

const MAX_BODY = 20_000;

export async function serveApi(req: IncomingMessage, res: ServerResponse, env: Env): Promise<void> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) {
      res.writeHead(413).end();
      return;
    }
    chunks.push(chunk as Buffer);
  }
  const request = new Request(new URL(req.url ?? "/", "http://turnlight.local"), {
    method: req.method,
    headers: { "Content-Type": req.headers["content-type"] ?? "" },
    body: chunks.length ? Buffer.concat(chunks) : undefined,
  });
  const forwarded = String(req.headers["x-forwarded-for"] ?? "").split(",")[0]?.trim();
  const response = await handle(request, env, forwarded || req.socket.remoteAddress || "unknown");
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}
