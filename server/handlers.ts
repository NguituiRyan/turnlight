// Turnlight's own small API, as plain Request -> Response functions. The same code runs in development and on Vercel.

import { createHmac, timingSafeEqual } from "node:crypto";
import { CREDIT_GONE, type SessionGrant } from "../src/core/types.ts";
import { creditsSince, feedback, mintClientSecret, OFFICIAL_BASE, SignSpeakError, speech, type SignSpeakConfig } from "./signspeak.ts";

export interface Env {
  SIGN_SPEAK_API_KEY?: string;
  SIGN_SPEAK_BASE_URL?: string;
  /** When set, a session needs this code. Judges get it with the link. On Vercel nothing real starts without one. */
  ACCESS_CODE?: string;
  /** No new sessions once this many credits are used in a day (UTC). The hard cap is the key's own credit limit. */
  DAILY_CREDITS?: string;
  /** Count only this key's use towards DAILY_CREDITS, not the whole account's. */
  SIGN_SPEAK_KEY_ID?: string;
  /** Set by `npm run dev` and the scripts, which only this computer can reach. A real key then works without a code. */
  TURNLIGHT_LOCAL?: string;
  MAX_SESSION_MINUTES?: string;
}

const MAX_SPOKEN = 600; // characters in one spoken phrase
const PASS_MINUTES = 60;
const SESSIONS_PER_WINDOW = 12;
const WRONG_CODES = 20;
const LINES_PER_PASS = 300;
const WINDOW_MS = 10 * 60_000;
const recent = new Map<string, number[]>();

export async function handle(request: Request, env: Env, clientAddress = "local"): Promise<Response> {
  const { pathname } = new URL(request.url);
  const config = configFrom(env);
  try {
    if (pathname === "/api/status" && request.method === "GET") {
      return json({ mode: config ? (isMock(config) ? "mock" : "live") : "off", codeNeeded: Boolean(env.ACCESS_CODE) });
    }
    if (request.method !== "POST") return fail(405, "method_not_allowed", "Use POST.");
    if (!config) return fail(503, "not_configured", "Turnlight has no Sign-Speak key yet, so signing can't be read.");
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") return fail(400, "invalid_json", "Send a JSON object.");

    switch (pathname) {
      case "/api/session":
        return await startSession(body, config, env, clientAddress);
      case "/api/speech":
        return await say(body, config);
      case "/api/feedback":
        return await report(body, config);
      default:
        return fail(404, "not_found", "No such endpoint.");
    }
  } catch (error) {
    if (error instanceof SignSpeakError) {
      console.error(`sign-speak ${error.status} ${error.code} ${error.requestId ?? ""}`);
      return fail(error.status === 429 || error.status === 402 ? error.status : 502, error.code, explain(error));
    }
    console.error(error);
    return fail(502, "upstream_unreachable", "Turnlight couldn't reach Sign-Speak. Try again in a moment.");
  }
}

async function startSession(body: Record<string, unknown>, config: SignSpeakConfig, env: Env, client: string): Promise<Response> {
  if (env.ACCESS_CODE && !same(String(body.code ?? ""), env.ACCESS_CODE)) {
    if (!allow(`code:${client}`, WRONG_CODES, WINDOW_MS)) return fail(429, "too_many_tries", "Too many tries from here. Wait ten minutes and try again.");
    return fail(403, "code_needed", "That access code isn't right. The contest's judges have it in the submission form. Everyone else can watch the saved runs.");
  }
  if (!allow(`session:${client}`, SESSIONS_PER_WINDOW, WINDOW_MS)) return fail(429, "too_many_sessions", "Too many sessions from here. Wait ten minutes and try again.");
  if (await dayIsSpent(config, env)) return fail(429, "daily_limit", "Turnlight has used up its Sign-Speak credit for today. It starts again at midnight UTC.");
  const secret = await mintClientSecret(config, body.trigger === "manual" ? "manual" : "hands-free", body.pace === "faster" ? "faster" : "careful");
  const grant: SessionGrant = {
    secret,
    apiBase: config.baseUrl,
    mock: isMock(config),
    pass: makePass(config.apiKey, Date.now() + PASS_MINUTES * 60_000),
    maxMinutes: Math.min(Number(env.MAX_SESSION_MINUTES) || 10, PASS_MINUTES - 5),
  };
  return json(grant);
}

async function say(body: Record<string, unknown>, config: SignSpeakConfig): Promise<Response> {
  if (!checkPass(config.apiKey, body.pass, Date.now())) return fail(403, "pass_expired", "This session has ended. Start a new one.");
  if (!allow(`speech:${String(body.pass)}`, LINES_PER_PASS, PASS_MINUTES * 60_000)) return fail(429, "too_many_lines", "This session has said too much. Start a new one.");
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text || text.length > MAX_SPOKEN) return fail(400, "invalid_text", `Send 1 to ${MAX_SPOKEN} characters.`);
  const audio = await speech(config, text, body.voice === "default-male" ? "default-male" : "default-female");
  return new Response(audio, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
}

async function report(body: Record<string, unknown>, config: SignSpeakConfig): Promise<Response> {
  if (!checkPass(config.apiKey, body.pass, Date.now())) return fail(403, "pass_expired", "This session has ended. Start a new one.");
  if (typeof body.segment_id !== "string" || !body.segment_id) return fail(400, "invalid_segment", "segment_id is missing.");
  const correction = typeof body.correction === "string" ? body.correction.trim().slice(0, 1000) : "";
  const result = await feedback(config, {
    segment_id: body.segment_id,
    rating: body.rating === "good" ? "good" : "bad",
    ...(correction ? { correction } : {}),
  });
  return json({ id: result.id });
}

export function configFrom(env: Env): SignSpeakConfig | null {
  const apiKey = env.SIGN_SPEAK_API_KEY?.trim();
  if (!apiKey) return null;
  const config = { apiKey, baseUrl: (env.SIGN_SPEAK_BASE_URL?.trim() || OFFICIAL_BASE).replace(/\/+$/, "") };
  // A public page without a code would let anyone spend the credit, so it stays off. Only the tools on your own computer say `TURNLIGHT_LOCAL`.
  return !env.TURNLIGHT_LOCAL && !env.ACCESS_CODE && !isMock(config) ? null : config;
}

/** Anything that isn't Sign-Speak's own host is a mock, whatever it says about itself. */
export function isMock(config: SignSpeakConfig): boolean {
  return new URL(config.baseUrl).origin !== new URL(OFFICIAL_BASE).origin;
}

/** A signed expiry time: lets a started session use speech and feedback, and nobody else. */
export function makePass(key: string, expires: number): string {
  return `${expires}.${sign(key, String(expires))}`;
}

export function checkPass(key: string, pass: unknown, now: number): boolean {
  if (typeof pass !== "string") return false;
  const [expires = "", signature = ""] = pass.split(".");
  return Number(expires) > now && same(signature, sign(key, expires));
}

function sign(key: string, value: string): string {
  return createHmac("sha256", key).update(`turnlight-pass:${value}`).digest("base64url");
}

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Sign-Speak keeps the count, so this holds however many copies of the server run. */
async function dayIsSpent(config: SignSpeakConfig, env: Env): Promise<boolean> {
  const limit = Number(env.DAILY_CREDITS);
  if (!limit) return false;
  try {
    return (await creditsSince(config, new Date().setUTCHours(0, 0, 0, 0), env.SIGN_SPEAK_KEY_ID)) >= limit;
  } catch (error) {
    // Judges can still get in: the key's own credit limit stops real overspending.
    console.error("usage check failed", error instanceof SignSpeakError ? error.status : "no answer");
    return false;
  }
}

/** A light brake per server instance. The hard cap on spending is the key's own credit limit, set in the Sign-Speak portal. */
function allow(what: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const times = (recent.get(what) ?? []).filter((t) => now - t < windowMs);
  if (times.length >= limit) return false;
  times.push(now);
  recent.set(what, times);
  if (recent.size > 5000) recent.clear();
  return true;
}

function explain(error: SignSpeakError): string {
  switch (error.code) {
    case "insufficient_credits":
    case "quota_exceeded":
      return CREDIT_GONE;
    case "overloaded":
    case "rate_limited":
      return "Sign-Speak is busy. Try again in a moment.";
    case "invalid_api_key":
    case "missing_api_key":
      return "Turnlight's Sign-Speak key isn't working.";
    default:
      return `Sign-Speak couldn't do that: ${error.message}`;
  }
}

function json(value: unknown): Response {
  return Response.json(value, { headers: { "Cache-Control": "no-store" } });
}

function fail(status: number, code: string, message: string): Response {
  return Response.json({ error: { code, message } }, { status, headers: { "Cache-Control": "no-store" } });
}
