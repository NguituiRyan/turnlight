// Turnlight's own API, with Sign-Speak replaced by canned answers.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { checkPass, handle, isMock, makePass, type Env } from "../server/handlers.ts";
import type { SessionGrant } from "../src/core/types.ts";

const KEY = "s8k_sk_test_only";
const live: Env = { SIGN_SPEAK_API_KEY: KEY, TURNLIGHT_LOCAL: "1" };
const minted = {
  id: "cs_1",
  object: "realtime.client_secret",
  client_secret: { value: "s8k_cs_1", expires_at: 1 },
  session: {},
  ice_servers: [],
};
const refusal = (status: number, code: string, headers: Record<string, string> = {}) =>
  Response.json({ error: { type: "api_error", code, message: `upstream says ${code}` }, request_id: "req_1" }, { status, headers });

let upstream = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
let client = 0;
beforeEach(() => {
  client += 1; // each test is its own visitor, so the session limit of one never touches another
  upstream = vi.fn(async (url) => (url.endsWith("/audio/speech") ? new Response("mp3") : url.endsWith("/feedback") ? Response.json({ id: "fb_1" }, { status: 201 }) : Response.json(minted, { status: 201 })));
  vi.stubGlobal("fetch", upstream);
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const post = (path: string, body: unknown, env: Env = live) =>
  handle(new Request(`http://turnlight.test${path}`, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }), env, `visitor-${client}`);
const code = async (response: Response) => [response.status, ((await response.json()) as { error: { code: string } }).error.code];
const sent = (call = 0) => ({ url: upstream.mock.calls[call]![0], init: upstream.mock.calls[call]![1], body: JSON.parse(String(upstream.mock.calls[call]![1].body)) as Record<string, any> });

describe("what the page is told", () => {
  const status = async (env: Env) => (await handle(new Request("http://turnlight.test/api/status"), env)).json();
  it("says whether readings are real, scripted or not available", async () => {
    expect(await status({})).toEqual({ mode: "off", codeNeeded: false });
    expect(await status(live)).toEqual({ mode: "live", codeNeeded: false });
    expect(await status({ ...live, SIGN_SPEAK_BASE_URL: "http://localhost:8787/v1", ACCESS_CODE: "x" })).toEqual({ mode: "mock", codeNeeded: true });
  });
  it("counts only Sign-Speak's own host as real", () => {
    for (const baseUrl of ["https://api.sign-speak.com.example.test/v1", "http://api.sign-speak.com/v1", "https://example.test/api.sign-speak.com/v1"]) {
      expect(isMock({ apiKey: KEY, baseUrl })).toBe(true);
    }
    expect(isMock({ apiKey: KEY, baseUrl: "https://api.sign-speak.com/v1" })).toBe(false);
  });
});

describe("starting a session", () => {
  it("asks for phrases that lock while signing goes on, started hands-free", async () => {
    const grant = (await (await post("/api/session", {})).json()) as SessionGrant;
    expect(grant).toMatchObject({ secret: minted, mock: false, maxMinutes: 10 });
    const { url, init, body } = sent();
    expect(url).toBe("https://api.sign-speak.com/v1/realtime/client_secrets");
    expect(new Headers(init.headers).get("Sign-Speak-Beta")).toBe("slr-continuous, sign-activity-detection");
    expect(body.session.slr).toMatchObject({ model: "iris.5.view", continuous: true, sign_activity_detection: { enabled: true, autotrigger: true } });
  });
  it("uses the careful model unless the signer asks for the faster one", async () => {
    const asked = [undefined, "careful", "faster"];
    for (const pace of asked) await post("/api/session", { trigger: "hands-free", pace });
    expect(asked.map((_, i) => sent(i).body.session.slr.model)).toEqual(["iris.5.view", "iris.5.view", "iris.5.glance"]);
  });
  it("leaves activity detection out when the signer uses a button", async () => {
    await post("/api/session", { trigger: "manual", pace: "careful" });
    expect(new Headers(sent().init.headers).get("Sign-Speak-Beta")).toBe("slr-continuous");
    expect(sent().body.session.slr.model).toBe("iris.5.view");
    expect(sent().body.session.slr).not.toHaveProperty("sign_activity_detection");
  });
  it("needs the access code when there is one", async () => {
    const env = { ...live, ACCESS_CODE: "open-day" };
    expect(await code(await post("/api/session", {}, env))).toEqual([403, "code_needed"]);
    expect(await code(await post("/api/session", { code: "open-da" }, env))).toEqual([403, "code_needed"]);
    for (let i = 0; i < 20; i++) await post("/api/session", { code: `guess-${i}` }, env);
    expect(await code(await post("/api/session", { code: "guess" }, env))).toEqual([429, "too_many_tries"]);
    expect(upstream).not.toHaveBeenCalled();
    expect((await post("/api/session", { code: "open-day" }, env)).status).toBe(200);
  });
  it("stops one visitor from opening session after session", async () => {
    for (let i = 0; i < 12; i++) expect((await post("/api/session", {})).status).toBe(200);
    expect(await code(await post("/api/session", {}))).toEqual([429, "too_many_sessions"]);
  });
});

describe("speech and feedback", () => {
  const pass = () => makePass(KEY, Date.now() + 60_000);
  it("work only with a pass from a started session", async () => {
    for (const bad of [undefined, "", "junk", makePass(KEY, Date.now() - 1), makePass("another key", Date.now() + 60_000), pass().replace(/^\d/, "9")]) {
      expect(await code(await post("/api/speech", { text: "Hello.", pass: bad }))).toEqual([403, "pass_expired"]);
      expect(await code(await post("/api/feedback", { segment_id: "seg_1", pass: bad }))).toEqual([403, "pass_expired"]);
    }
    expect(upstream).not.toHaveBeenCalled();
    expect(checkPass(KEY, pass(), Date.now())).toBe(true);
  });
  it("return sound that is not cached", async () => {
    const response = await post("/api/speech", { text: " Hello. ", voice: "default-male", pass: pass() });
    expect([response.headers.get("content-type"), response.headers.get("cache-control"), await response.text()]).toEqual(["audio/mpeg", "no-store", "mp3"]);
    expect(sent().body).toEqual({ input: "Hello.", voice: "default-male", language: "en" });
  });
  it("refuse empty and very long text", async () => {
    for (const text of ["", "   ", 7, "a".repeat(601)]) expect(await code(await post("/api/speech", { text, pass: pass() }))).toEqual([400, "invalid_text"]);
  });
  it("send the signer's correction with the segment it belongs to", async () => {
    expect((await post("/api/feedback", { segment_id: "seg_1", rating: "bad", correction: " The posters are here. ", pass: pass() })).status).toBe(200);
    expect(sent().body).toEqual({ segment_id: "seg_1", rating: "bad", correction: "The posters are here." });
  });
});

describe("spending", () => {
  const spent = (...rows: object[]) => Response.json({ object: "usage_report", data: rows });
  it("starts nothing real on a public host without an access code", async () => {
    const online = { ...live, TURNLIGHT_LOCAL: undefined }; // on any host, not only on Vercel
    expect(await code(await post("/api/session", {}, online))).toEqual([503, "not_configured"]);
    expect(upstream).not.toHaveBeenCalled();
    expect((await post("/api/session", { code: "open-day" }, { ...online, ACCESS_CODE: "open-day" })).status).toBe(200);
  });
  it("stops for the day at the daily limit, counting only the page's own key", async () => {
    const env = { ...live, DAILY_CREDITS: "10", SIGN_SPEAK_KEY_ID: "key_site" };
    upstream.mockResolvedValueOnce(spent({ api_key: "key_site", credits: 6 }, { api_key: "key_test", credits: 50 }, { api_key: "key_site", credits: 3.9 }));
    expect((await post("/api/session", {}, env)).status).toBe(200);
    const query = new URL(upstream.mock.calls[0]![0]).searchParams;
    expect([Number(query.get("start_time")) % 86400, query.get("group_by")]).toEqual([0, "api_key"]);
    upstream.mockResolvedValueOnce(spent({ api_key: "key_site", credits: 10 }));
    expect(await code(await post("/api/session", {}, env))).toEqual([429, "daily_limit"]);
    upstream.mockResolvedValueOnce(spent({ credits: 7 }, { credits: 4 }));
    expect(await code(await post("/api/session", {}, { ...live, DAILY_CREDITS: "10" }))).toEqual([429, "daily_limit"]);
  });
  it("lets people in when the count can't be read, because the key has its own limit", async () => {
    upstream.mockResolvedValueOnce(refusal(500, "internal_error"));
    expect((await post("/api/session", {}, { ...live, DAILY_CREDITS: "10" })).status).toBe(200);
  });
  it("stops one session from speaking without end", async () => {
    const pass = makePass(KEY, Date.now() + 61_000);
    for (let i = 0; i < 300; i++) await post("/api/speech", { text: "Hello.", pass });
    expect(await code(await post("/api/speech", { text: "Hello.", pass }))).toEqual([429, "too_many_lines"]);
  });
  it("says plainly that the credit is gone", async () => {
    upstream.mockResolvedValueOnce(refusal(429, "quota_exceeded"));
    expect(((await (await post("/api/session", {})).json()) as { error: { message: string } }).error.message).toBe("Turnlight has used up its Sign-Speak credit for now.");
    expect(upstream).toHaveBeenCalledTimes(1);
  });
});

describe("when something is wrong", () => {
  it("tries again only when that is safe", async () => {
    upstream.mockResolvedValueOnce(refusal(503, "overloaded")).mockResolvedValueOnce(refusal(429, "rate_limited"));
    expect((await post("/api/session", {})).status).toBe(200);
    expect(upstream).toHaveBeenCalledTimes(3);
    upstream.mockClear();
    upstream.mockResolvedValueOnce(refusal(402, "insufficient_credits"));
    expect(await code(await post("/api/session", {}))).toEqual([402, "insufficient_credits"]);
    expect(upstream).toHaveBeenCalledTimes(1);
  });
  it("gives up when asked to wait long", async () => {
    upstream.mockResolvedValueOnce(refusal(503, "overloaded", { "retry-after": "60" }));
    expect(await code(await post("/api/session", {}))).toEqual([502, "overloaded"]);
    expect(upstream).toHaveBeenCalledTimes(1);
  });
  it("never shows the key", async () => {
    upstream.mockResolvedValueOnce(refusal(401, "invalid_api_key"));
    const texts = [await (await post("/api/session", {})).text(), await (await post("/api/session", {})).text()];
    upstream.mockRejectedValueOnce(new Error(`connect failed ${KEY}`));
    texts.push(await (await post("/api/session", {})).text());
    expect(texts.join("")).not.toContain(KEY);
  });
  it("answers bad requests plainly", async () => {
    expect(await code(await post("/api/session", "not json"))).toEqual([400, "invalid_json"]);
    expect(await code(await post("/api/other", {}))).toEqual([404, "not_found"]);
    expect(await code(await handle(new Request("http://turnlight.test/api/session"), live))).toEqual([405, "method_not_allowed"]);
    expect(await code(await post("/api/session", {}, {}))).toEqual([503, "not_configured"]);
  });
});
