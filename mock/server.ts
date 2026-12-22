// A stand-in for api.sign-speak.com, for building and testing without a key.
//
// It copies the documented request checks, responses, errors and real-time events, and answers real WebRTC offers,
// so Turnlight's own code is the same against this and the real API. It does NOT recognise signing: it plays scripted
// phrases when asked to at POST /__mock/play. tests/contract.test.ts checks its output against Sign-Speak's published
// OpenAPI and AsyncAPI documents.

import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { RTCPeerConnection, type RTCDataChannel } from "werift";
import { sampleLines } from "../src/core/script.ts";
import type { Segment, SegmentStatus } from "../src/core/types.ts";

/** Median seconds from a word being signed to it locking, and from stop to final text, from Sign-Speak's docs. */
const LOCK_AFTER: Record<string, number> = { "iris.5.glance": 3.3, "iris.5.view": 5.4, "iris.5.gaze": 6.4 };
const FINAL_AFTER: Record<string, number> = { "iris.5.glimpse": 0.86, "iris.5.glance": 1.91, "iris.5.view": 2.09, "iris.5.gaze": 3.37 };

const id = (prefix: string) => `${prefix}_${randomBytes(9).toString("hex")}`;
const seconds = () => Math.floor(Date.now() / 1000);

interface SlrConfig {
  model?: string;
  continuous?: boolean;
  interim?: { model?: string; rate_hz?: number };
  sign_activity_detection?: { enabled?: boolean; autotrigger?: boolean };
}
interface SessionConfig {
  modalities?: string[];
  slr?: SlrConfig;
}

class HttpError extends Error {
  readonly status: number;
  readonly body: { type: string; code: string; message: string; param?: string };
  constructor(status: number, code: string, message: string, param?: string) {
    super(message);
    this.status = status;
    const type =
      status === 401 ? "authentication_error" : status === 403 ? "permission_error" : status === 404 ? "not_found_error" : status === 429 ? "rate_limit_error" : "invalid_request_error";
    this.body = { type, code, message, ...(param ? { param } : {}) };
  }
}

class Call {
  readonly id = id("call");
  readonly createdAt = seconds();
  readonly secret: string;
  readonly config: SessionConfig;
  readonly pc: RTCPeerConnection;
  videoPackets = 0;
  audioPackets = 0;
  billed = 0;
  live = false;
  sent: Record<string, unknown>[] = [];
  segments = new Set<string>();
  private channel: RTCDataChannel | null = null;
  private timers: NodeJS.Timeout[] = [];
  private manual: { line: number; started: number; itemId: string } | null = null;

  constructor(secret: string, config: SessionConfig) {
    this.secret = secret;
    this.config = config;
    this.pc = new RTCPeerConnection({});
    this.pc.onTrack.subscribe((track) => {
      track.onReceiveRtp.subscribe(() => {
        if (track.kind === "video") this.videoPackets += 1;
        else this.audioPackets += 1;
      });
    });
    this.pc.onDataChannel.subscribe((channel) => {
      if (channel.label !== "sign-speak-events") return;
      this.channel = channel;
      channel.onMessage.subscribe((data) => this.receive(String(data)));
      const begin = () => {
        this.emit({ type: "session.created", session: this.session("waiting") });
        this.emit({ type: "session.waiting", queue_position: 1 });
        this.later(0.6, () => {
          this.live = true;
          this.emit({ type: "session.admitted", session: this.session("active") });
        });
      };
      if (channel.readyState === "open") begin();
      else channel.stateChanged.subscribe((state) => state === "open" && begin());
    });
  }

  async answer(sdp: string): Promise<string> {
    await this.pc.setRemoteDescription({ type: "offer", sdp });
    await this.pc.setLocalDescription(await this.pc.createAnswer());
    return this.pc.localDescription?.sdp ?? "";
  }

  end(reason: string): void {
    this.emit({ type: "session.ended", reason });
    for (const t of this.timers) clearTimeout(t);
    this.live = false;
    setTimeout(() => void this.pc.close(), 100);
  }

  /** The key's credit budget ran out during the call (docs: Realtime errors). */
  runOut(): void {
    this.error("quota_exceeded", "The key's credit budget is used up.", null, true);
    this.end("quota_exceeded");
  }

  /** How many of the next signed lines come back with the wrong meaning. */
  misread = 0;

  /** Hands-free: pretend the camera saw this line being signed. */
  play(line: number): void {
    const phrases = this.misread-- > 0 ? [{ text: "We need to change the date.", start: 0.3, end: 3 }] : (sampleLines[line]?.mock ?? []);
    const itemId = id("item");
    const length = phrases.at(-1)?.end ?? 0;
    this.emit({ type: "sign_activity_detection.activity", state: "signing" });
    this.stream(phrases, itemId, 0);
    this.later(length + 0.3, () => this.emit({ type: "sign_activity_detection.activity", state: "idle" }));
    this.finishUtterance(phrases, itemId, length, length + 0.3);
  }

  private receive(raw: string): void {
    let event: { type?: string; event_id?: string };
    try {
      event = JSON.parse(raw) as typeof event;
    } catch {
      this.error("invalid_event", "The event isn't a JSON object.", null);
      return;
    }
    const reply = event.event_id ?? null;
    if (!this.live) return this.error("session_waiting", "The session is still in the waiting room.", reply);
    if (event.type === "slr.start") {
      this.emit({ type: "slr.started" }, reply);
      this.manual = { line: (this.manual?.line ?? -1) + 1, started: Date.now(), itemId: id("item") };
      this.stream(sampleLines[this.manual.line % sampleLines.length]?.mock ?? [], this.manual.itemId, 0);
    } else if (event.type === "slr.stop") {
      this.emit({ type: "slr.stopped" }, reply);
      if (!this.manual) return;
      const signed = (Date.now() - this.manual.started) / 1000;
      const phrases = (sampleLines[this.manual.line % sampleLines.length]?.mock ?? []).filter((p) => p.start < signed);
      for (const t of this.timers.splice(0)) clearTimeout(t);
      this.finishUtterance(phrases, this.manual.itemId, signed, 0);
    } else {
      this.error("invalid_event", `Unknown event type ${String(event.type)}.`, reply);
    }
  }

  private readonly segmentIds = new Map<string, string>();

  /** A phrase keeps its id while its text and times stay the same (docs: Continuous recognition). */
  private segment(itemId: string, text: string, start: number, end: number, status: SegmentStatus): Segment {
    const key = `${itemId}|${text}|${start}|${end}`;
    const known = this.segmentIds.get(key) ?? id("seg");
    this.segmentIds.set(key, known);
    this.segments.add(known);
    return { id: known, start, end, status, text };
  }

  private stream(phrases: { text: string; start: number; end: number }[], itemId: string, from: number): void {
    const model = this.config.slr?.model ?? "iris.5.glance";
    const lock = LOCK_AFTER[model] ?? 3.3;
    const interval = 1 / (this.config.slr?.interim?.rate_hz ?? 2);
    const length = phrases.at(-1)?.end ?? 0;
    // Results start 1 to 2 seconds in, and lag about a second behind the hands (docs: FAQ).
    for (let at = 1.5; at < length + (FINAL_AFTER[model] ?? 1.9); at += interval) {
      this.later(from + at, () => {
        const seen = at - 0.9;
        const segments = phrases
          .filter((p) => p.start < seen)
          .map((p) => {
            const words = p.text.split(" ");
            const part = Math.min(1, (seen - p.start) / (p.end - p.start));
            const text = words.slice(0, Math.max(1, Math.ceil(words.length * part))).join(" ");
            const status: SegmentStatus = at >= p.end + lock ? "final" : at >= p.end + lock - 0.8 ? "finalizing" : "tentative";
            return this.segment(itemId, text, p.start, part < 1 ? Number(seen.toFixed(3)) : p.end, status);
          });
        if (segments.length === 0) return;
        this.emit({ type: "slr.transcript.delta", item_id: itemId, model, text: segments.map((s) => s.text).join(" "), segments });
      });
    }
  }

  private finishUtterance(phrases: { text: string; start: number; end: number }[], itemId: string, length: number, stopAt: number): void {
    const model = this.config.slr?.model ?? "iris.5.glance";
    this.later(stopAt + (FINAL_AFTER[model] ?? 1.9), () => {
      const segments = phrases.map((p) => this.segment(itemId, p.text, p.start, p.end, "final"));
      this.emit({ type: "slr.transcript.done", item_id: itemId, model, text: segments.map((s) => s.text).join(" "), segments, confidence: 0.5 });
      this.billed += length;
      this.emit({ type: "usage.update", usage: { input_seconds: Number(this.billed.toFixed(3)) } });
    });
  }

  private session(status: "waiting" | "active"): Record<string, unknown> {
    return { id: this.id, object: "realtime.session", status, created_at: this.createdAt, expires_at: null, config: this.config };
  }

  private error(code: string, message: string, reply: string | null, fatal = false): void {
    this.emit({ type: "error", error: { type: "invalid_request_error", code, message }, fatal }, reply);
  }

  private emit(event: Record<string, unknown>, reply: string | null = null): void {
    const full = { event_id: id("evt"), client_event_id: reply, ...event };
    this.sent.push(full);
    if (this.channel?.readyState === "open") this.channel.send(JSON.stringify(full));
  }

  private later(after: number, run: () => void): void {
    this.timers.push(setTimeout(run, after * 1000));
  }
}

export interface MockServer {
  server: Server;
  baseUrl: string;
  key: string;
  calls: Map<string, Call>;
  /** Set to true to answer as Sign-Speak does when the key's credit budget is used up. */
  creditGone: boolean;
  close(): Promise<void>;
}

export async function startMock(port = 8787): Promise<MockServer> {
  const key = "s8k_sk_mock_not_a_real_key";
  const secrets = new Map<string, { config: SessionConfig; expiresAt: number; used: boolean }>();
  const calls = new Map<string, Call>();
  const mock = { creditGone: false } as MockServer;
  const generations = new Map<string, { created: number; text: string; avatar: string }>();
  const audio = async (name: string) => readFile(new URL(`./audio/${name}.mp3`, import.meta.url));

  const server = createServer((req, res) => {
    void route(req, res).catch((error: unknown) => {
      const requestId = id("req");
      if (error instanceof HttpError) {
        send(res, error.status, { error: error.body, request_id: requestId }, { "request-id": requestId });
      } else {
        console.error(error);
        send(res, 500, { error: { type: "api_error", code: "internal_error", message: "Mock failure." }, request_id: requestId });
      }
    });
  });

  async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const { pathname, searchParams } = new URL(req.url ?? "/", "http://mock");
    if (req.method === "OPTIONS") return send(res, 204, null);

    if (pathname === "/__mock/play") {
      const { call_id, line } = (await readJson(req)) as { call_id: string; line: number };
      const call = calls.get(call_id);
      if (!call?.live) throw new HttpError(404, "not_found", "No such live call.");
      call.play(line);
      return send(res, 200, { ok: true });
    }
    if (pathname === "/__mock/placeholder.mp4") {
      res.writeHead(200, { ...cors, "Content-Type": "video/mp4" }).end(await readFile(new URL("./placeholder.mp4", import.meta.url)));
      return;
    }

    const token = (req.headers.authorization ?? "").replace(/^Bearer /, "") || String(req.headers["x-api-key"] ?? "");
    if (!token) throw new HttpError(401, "missing_api_key", "No key was sent.");

    const callPath = /^\/v1\/realtime\/calls\/(call_\w+)$/.exec(pathname);
    if (callPath) {
      const call = calls.get(callPath[1] ?? "");
      if (!call || (token !== key && token !== call.secret)) throw new HttpError(401, "invalid_api_key", "The client secret isn't for this call.");
      if (req.method === "PATCH") {
        if (!String(req.headers["content-type"]).startsWith("application/trickle-ice-sdpfrag")) {
          throw new HttpError(400, "invalid_content_type", "Send application/trickle-ice-sdpfrag.");
        }
        await addCandidates(call, await readText(req));
        return send(res, 204, null);
      }
      if (req.method === "DELETE") {
        call.end("hung_up");
        calls.delete(call.id);
        return send(res, 200, { id: call.id, object: "realtime.session", deleted: true });
      }
    }

    if (pathname === "/v1/realtime/calls" && req.method === "POST") {
      const secret = secrets.get(token);
      if (token === key) throw new HttpError(403, "wrong_key_type", "Calls are opened with a client secret, not a secret key.");
      if (!secret || secret.used || secret.expiresAt < Date.now() / 1000) {
        throw new HttpError(401, "invalid_api_key", "The client secret is unknown, expired or already used.");
      }
      if (req.headers["content-type"] !== "application/sdp") throw new HttpError(400, "invalid_content_type", "Send the SDP offer as application/sdp.");
      const sdp = await readText(req);
      const media = [...sdp.matchAll(/^m=(audio|video)/gm)].map((m) => m[1]);
      if (media[0] !== "audio" || media[1] !== "video") {
        throw new HttpError(400, "invalid_sdp", "The offer needs an audio section, then a video section.");
      }
      secret.used = true;
      const call = new Call(token, secret.config);
      const answer = await call.answer(sdp);
      calls.set(call.id, call);
      res.writeHead(201, { ...cors, "Content-Type": "application/sdp", Location: `/v1/realtime/calls/${call.id}`, "request-id": id("req") });
      res.end(answer);
      return;
    }

    if (token !== key) throw new HttpError(401, "invalid_api_key", "The key is malformed, unknown or revoked.");

    if (pathname === "/v1/usage" && req.method === "GET") {
      if (!searchParams.get("start_time")) throw new HttpError(400, "invalid_parameter", "`start_time` is missing.", "start_time");
      const row = { start_time: Number(searchParams.get("start_time")), end_time: seconds(), model: null, api_key: null, modality: null, line: null };
      return send(res, 200, { object: "usage_report", data: [{ ...row, input_seconds: 0, reviewed_seconds: 0, requests: 0, credits: 0 }] });
    }
    if (mock.creditGone) throw new HttpError(429, "quota_exceeded", "This key's credit budget is used up.", "key_credits");

    if (pathname === "/v1/realtime/client_secrets" && req.method === "POST") {
      const body = (await readJson(req)) as { expires_after_seconds?: number; session?: SessionConfig };
      const beta = String(req.headers["sign-speak-beta"] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
      const config = body.session ?? {};
      const ttl = body.expires_after_seconds ?? 60;
      checkSession(config, beta, ttl);
      const value = id("s8k_cs");
      const expiresAt = seconds() + ttl;
      secrets.set(value, { config, expiresAt, used: false });
      return send(res, 201, {
        id: id("cs"),
        object: "realtime.client_secret",
        client_secret: { value, expires_at: expiresAt },
        session: config,
        ice_servers: [],
      });
    }

    if (pathname === "/v1/audio/speech" && req.method === "POST") {
      const { input, voice = "default-female", language = "en" } = (await readJson(req)) as Record<string, string>;
      if (!input) throw new HttpError(400, "invalid_parameter", "`input` is missing.", "input");
      if (input.length > 4096) throw new HttpError(413, "payload_too_large", "`input` can be at most 4,096 characters.");
      if (!["default-female", "default-male"].includes(voice)) throw new HttpError(400, "invalid_parameter", "Unknown voice.", "voice");
      if (language !== "en") throw new HttpError(400, "unsupported_language", "The voice doesn't support this language.", "language");
      const spoken = await audio(slug(input)).catch(() => audio(`hum-${Math.min(4, Math.max(1, Math.round(input.length / 14)))}`));
      res.writeHead(200, { ...cors, "Content-Type": "audio/mpeg", "request-id": id("req"), "x-mock": "true" }).end(spoken);
      return;
    }

    if (pathname === "/v1/feedback" && req.method === "POST") {
      const { segment_id, rating } = (await readJson(req)) as Record<string, string>;
      if (!["good", "bad"].includes(rating ?? "")) throw new HttpError(400, "invalid_parameter", "`rating` must be good or bad.", "rating");
      const known = [...calls.values()].some((c) => c.segments.has(segment_id ?? ""));
      if (!known) throw new HttpError(404, "not_found", "No such segment.");
      return send(res, 201, { id: id("fb"), object: "feedback", segment_id, created_at: seconds() });
    }

    if (pathname === "/v1/sign/generations" && req.method === "POST") {
      const body = (await readJson(req)) as { model?: string; input?: { text?: string }; avatar?: string };
      if (!body.model?.startsWith("slg.")) throw new HttpError(400, "invalid_model", "Use a sign generation model.", "model");
      if (!body.input?.text) throw new HttpError(400, "invalid_parameter", "`input` is missing.", "input");
      const generationId = id("slggen");
      generations.set(generationId, { created: Date.now(), text: body.input.text, avatar: body.avatar ?? "default-female" });
      return send(res, 202, generation(generationId), { Location: `/v1/sign/generations/${generationId}` });
    }
    const generationPath = /^\/v1\/sign\/generations\/(slggen_\w+)$/.exec(pathname);
    if (generationPath?.[1] && generations.has(generationPath[1]) && req.method === "GET") return send(res, 200, generation(generationPath[1]));

    throw new HttpError(404, "not_found", "No such resource.");
  }

  function generation(generationId: string): Record<string, unknown> {
    const g = generations.get(generationId)!;
    const age = Date.now() - g.created;
    const done = age > 400;
    const created_at = Math.floor(g.created / 1000);
    return {
      id: generationId,
      object: "sign.generation",
      model: "slg.3.md",
      avatar: g.avatar,
      size: "720p",
      background: "original",
      background_color: null,
      status: done ? "completed" : age > 100 ? "in_progress" : "queued",
      created_at,
      started_at: age > 100 ? created_at : null,
      completed_at: done ? seconds() : null,
      error: null,
      metadata: null,
      output: done
        ? { file_id: id("file"), url: `${origin()}/__mock/placeholder.mp4`, expires_at: seconds() + 900, mime_type: "video/mp4", duration_sec: 2 }
        : null,
      segments: done ? [{ id: id("seg"), start: 0, end: 2, text: g.text }] : [],
      usage: done ? { input_seconds: 2 } : null,
    };
  }

  const origin = () => {
    const address = server.address();
    return `http://localhost:${typeof address === "object" && address ? address.port : port}`;
  };

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, resolve);
  });
  Object.assign(mock, {
    server,
    baseUrl: `${origin()}/v1`,
    key,
    calls,
    close: async () => {
      for (const call of calls.values()) call.end("worker_error");
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  });
  return mock;
}

/** The documented checks on a session config. */
function checkSession(config: SessionConfig, beta: string[], ttl: number): void {
  const unknown = beta.find((b) => !["slr-continuous", "sign-activity-detection", "hotsign"].includes(b));
  if (unknown) throw new HttpError(400, "unknown_beta", `Unknown preview feature ${unknown}.`);
  if (ttl < 10 || ttl > 600) throw new HttpError(400, "invalid_parameter", "`expires_after_seconds` must be 10 to 600.", "expires_after_seconds");
  const slr = config.slr ?? {};
  for (const [model, param] of [
    [slr.model, "session.slr.model"],
    [slr.interim?.model, "session.slr.interim.model"],
  ] as const) {
    if (model && !(model in FINAL_AFTER)) throw new HttpError(400, "invalid_model", `Unknown model ${model}.`, param);
  }
  if (slr.continuous && !beta.includes("slr-continuous")) throw new HttpError(403, "beta_required", "`slr.continuous` needs Sign-Speak-Beta: slr-continuous.");
  if (slr.sign_activity_detection && !beta.includes("sign-activity-detection")) {
    throw new HttpError(403, "beta_required", "`slr.sign_activity_detection` needs Sign-Speak-Beta: sign-activity-detection.");
  }
  if ((slr.continuous || slr.sign_activity_detection?.enabled) && slr.model === "iris.5.glimpse") {
    throw new HttpError(400, "invalid_parameter", "The final model must be iris.5.glance or higher.", "session.slr.model");
  }
}

async function addCandidates(call: Call, fragment: string): Promise<void> {
  let mid = "0";
  for (const line of fragment.split(/\r?\n/)) {
    if (line.startsWith("a=mid:")) mid = line.slice(6);
    else if (line.startsWith("a=candidate:") && !line.includes(".local")) {
      // Browsers hide local addresses behind .local names. The browser reaches us first, so those can be skipped.
      await call.pc.addIceCandidate({ candidate: line.slice(2), sdpMid: mid }).catch(() => {});
    }
  }
}

export function slug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
}

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, sign-speak-beta, idempotency-key, x-api-key",
  "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
  "Access-Control-Expose-Headers": "Location, request-id",
};

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { ...cors, ...(body === null ? {} : { "Content-Type": "application/json" }), ...headers });
  res.end(body === null ? undefined : JSON.stringify(body));
}

async function readText(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  try {
    const value: unknown = JSON.parse(await readText(req));
    if (value && typeof value === "object") return value;
  } catch {
    // fall through
  }
  throw new HttpError(400, "invalid_parameter", "The body isn't a JSON object.");
}

if (import.meta.main) {
  const mock = await startMock(Number(process.env.MOCK_PORT) || 8787);
  console.log(`Mock Sign-Speak API at ${mock.baseUrl} (scripted: it does not read signing)`);
}
