// The Vercel function: every /api/* request lands here (see scripts/build-vercel.ts).
import type { IncomingMessage, ServerResponse } from "node:http";
import { serveApi } from "./node.ts";

export default (req: IncomingMessage, res: ServerResponse) => serveApi(req, res, process.env);
