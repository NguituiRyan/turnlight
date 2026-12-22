// The Vercel function behind every /api address (see scripts/build-vercel.ts).
import type { IncomingMessage, ServerResponse } from "node:http";
import { serveApi } from "./node.ts";

export default (req: IncomingMessage, res: ServerResponse) => serveApi(req, res, process.env);
