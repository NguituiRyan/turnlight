// Checks both sides against Sign-Speak's published contracts (run `npm run contract` once to download them):
// what Turnlight sends, and what the mock answers. If the mock drifted from the real API, this is where it shows.

import { existsSync, readFileSync } from "node:fs";
import Ajv2020, { type ValidateFunction } from "ajv/dist/2020.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RTCPeerConnection } from "werift";
import { startMock, type MockServer } from "../mock/server.ts";
import { handle, type Env } from "../server/handlers.ts";
import type { SessionGrant } from "../src/core/types.ts";

const ready = existsSync(".contract/openapi.json") && existsSync(".contract/asyncapi.json");
if (!ready) console.warn("\nCONTRACT TESTS SKIPPED: run `npm run contract` first.\n");

type Json = Record<string, unknown>;
interface Exchange {
  method: string;
  path: string;
  headers: Headers;
  body: unknown;
  status: number;
  reply: unknown;
}

describe.skipIf(!ready)("against Sign-Speak's published contracts", () => {
  const ajv = new Ajv2020({ strict: false, validateFormats: false, allErrors: true });
  let openapi: { paths: Record<string, Record<string, Json>> };
  let mock: MockServer;
  let env: Env;
  const exchanges: Exchange[] = [];
  const realFetch = globalThis.fetch;

  beforeAll(async () => {
    openapi = JSON.parse(readFileSync(".contract/openapi.json", "utf8"));
    ajv.addSchema(openapi, "openapi", undefined, false);
    ajv.addSchema(JSON.parse(readFileSync(".contract/asyncapi.json", "utf8")), "asyncapi", undefined, false);
    mock = await startMock(8790);
    env = { SIGN_SPEAK_API_KEY: mock.key, SIGN_SPEAK_BASE_URL: mock.baseUrl };
    globalThis.fetch = async (input, init) => {
      const response = await realFetch(input, init);
      const text = response.headers.get("content-type")?.includes("json") ? await response.clone().text() : null;
      exchanges.push({
        method: (init?.method ?? "GET").toLowerCase(),
        path: new URL(String(input)).pathname.replace("/v1", ""),
        headers: new Headers(init?.headers),
        body: typeof init?.body === "string" && init.body.startsWith("{") ? JSON.parse(init.body) : init?.body,
        status: response.status,
        reply: text ? JSON.parse(text) : null,
      });
      return response;
    };
  });
  afterAll(async () => {
    globalThis.fetch = realFetch;
    await mock?.close();
  });

  const pointer = (path: string) => path.replaceAll("~", "~0").replaceAll("/", "~1").replaceAll("{", "%7B").replaceAll("}", "%7D");
  const expectValid = (validate: ValidateFunction, value: unknown, what: string) => {
    validate(value);
    expect(validate.errors ?? [], `${what}: ${JSON.stringify(value)}`).toEqual([]);
  };
  const schema = (ref: string) => ajv.getSchema(ref) ?? ajv.compile({ $ref: ref });

  /** Checks one recorded exchange: the request we sent and the answer we got, with its status. */
  const checkExchange = (e: Exchange, template = e.path) => {
    const operation = openapi.paths[template]?.[e.method] as { requestBody?: { content: Json }; responses: Record<string, { content?: Json; $ref?: string }> };
    expect(operation, `${e.method} ${template} is documented`).toBeDefined();
    const at = `openapi#/paths/${pointer(template)}/${e.method}`;
    if (operation.requestBody?.content["application/json"]) {
      expectValid(schema(`${at}/requestBody/content/application~1json/schema`), e.body, "request");
    }
    const documented = operation.responses[String(e.status)];
    expect(documented, `status ${e.status} is documented`).toBeDefined();
    if (documented?.$ref) expectValid(schema(`openapi${documented.$ref}/content/application~1json/schema`), e.reply, "error");
    else if (documented?.content?.["application/json"]) {
      expectValid(schema(`${at}/responses/${e.status}/content/application~1json/schema`), e.reply, "response");
    }
  };
  const ours = (path: string, body: unknown) =>
    handle(new Request(`http://turnlight.test${path}`, { method: "POST", body: JSON.stringify(body) }), env, `contract-${Math.random()}`);

  it("mints client secrets for every trigger and pace", async () => {
    for (const trigger of ["hands-free", "manual"]) {
      for (const pace of ["faster", "careful"]) {
        exchanges.length = 0;
        const response = await ours("/api/session", { trigger, pace });
        expect(response.status).toBe(200);
        checkExchange(exchanges[0]!);
      }
    }
  });

  it("speaks and sends feedback", async () => {
    const grant = (await (await ours("/api/session", {})).json()) as SessionGrant;
    exchanges.length = 0;
    expect((await ours("/api/speech", { text: "Sam is signing.", voice: "default-male", pass: grant.pass })).status).toBe(200);
    checkExchange(exchanges[0]!);
    // An unknown segment is refused the documented way.
    expect((await ours("/api/feedback", { segment_id: "seg_unknown", rating: "bad", correction: "Hello.", pass: grant.pass })).status).toBe(502);
    checkExchange(exchanges[1]!);
    expect(exchanges[1]?.status).toBe(404);
  });

  it("reads the day's use, and answers as documented when the key's credit is gone", async () => {
    exchanges.length = 0;
    expect((await handle(new Request("http://turnlight.test/api/session", { method: "POST", body: "{}" }), { ...env, DAILY_CREDITS: "10" }, "usage")).status).toBe(200);
    expect(exchanges[0]?.path).toBe("/usage");
    checkExchange(exchanges[0]!);
    mock.creditGone = true;
    exchanges.length = 0;
    expect((await ours("/api/session", {})).status).toBe(429);
    checkExchange(exchanges[0]!);
    mock.creditGone = false;
  });

  it("makes avatar clips as a background job", async () => {
    exchanges.length = 0;
    const headers = { Authorization: `Bearer ${mock.key}`, "Content-Type": "application/json" };
    const body = JSON.stringify({ model: "slg.3.md", input: { text: "They arrived this morning." }, avatar: "default-female" });
    const { id } = (await (await fetch(`${mock.baseUrl}/sign/generations`, { method: "POST", headers, body })).json()) as { id: string };
    checkExchange(exchanges[0]!);
    for (const pause of [0, 200, 400]) {
      await new Promise((resolve) => setTimeout(resolve, pause));
      await fetch(`${mock.baseUrl}/sign/generations/${id}`, { headers });
      checkExchange(exchanges.at(-1)!, "/sign/generations/{generation_id}");
    }
    expect((exchanges.at(-1)?.reply as { status: string }).status).toBe("completed");
  });

  it("refuses what the docs say is refused", async () => {
    const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
      fetch(mock.baseUrl + path, { method: "POST", headers: { Authorization: `Bearer ${mock.key}`, "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
    const slr = { model: "iris.5.glance", continuous: true };
    for (const [send, status, code] of [
      [() => post("/realtime/client_secrets", { session: { modalities: ["slr"], slr } }), 403, "beta_required"],
      [() => post("/realtime/client_secrets", {}, { Authorization: "Bearer s8k_sk_wrong" }), 401, "invalid_api_key"],
      [() => post("/realtime/client_secrets", { session: { modalities: ["slr"], slr: { ...slr, model: "iris.9" } } }, { "Sign-Speak-Beta": "slr-continuous" }), 400, "invalid_model"],
      [() => post("/audio/speech", { input: "Hello", voice: "nobody" }), 400, "invalid_parameter"],
    ] as const) {
      exchanges.length = 0;
      await send();
      const [e] = exchanges;
      expect([e?.status, (e?.reply as { error: { code: string } }).error.code]).toEqual([status, code]);
      const operation = openapi.paths[e!.path]!.post as { responses: Record<string, { $ref?: string }> };
      const ref = operation.responses[String(status)]?.$ref;
      expectValid(schema(ref ? `openapi${ref}/content/application~1json/schema` : "openapi#/components/schemas/ErrorResponse"), e!.reply, "error");
    }
  });

  /** Opens a call the way the page does, and collects every event. */
  async function openCall(trigger: string) {
    const grant = (await (await ours("/api/session", { trigger })).json()) as SessionGrant;
    const pc = new RTCPeerConnection({});
    pc.addTransceiver("audio", { direction: "sendrecv" });
    pc.addTransceiver("video", { direction: "sendonly" });
    const channel = pc.createDataChannel("sign-speak-events");
    const events: Json[] = [];
    channel.onMessage.subscribe((data) => events.push(JSON.parse(String(data)) as Json));
    await pc.setLocalDescription(await pc.createOffer());
    const response = await fetch(`${mock.baseUrl}/realtime/calls`, {
      method: "POST",
      headers: { Authorization: `Bearer ${grant.secret.client_secret.value}`, "Content-Type": "application/sdp" },
      body: pc.localDescription!.sdp,
    });
    expect(response.status).toBe(201);
    const location = response.headers.get("Location")!;
    await pc.setRemoteDescription({ type: "answer", sdp: await response.text() });
    const until = async (type: string) => {
      for (let i = 0; i < 300 && !events.some((e) => e.type === type); i++) await new Promise((resolve) => setTimeout(resolve, 50));
      expect(events.map((e) => e.type)).toContain(type);
    };
    await until("session.admitted");
    return { pc, channel, events, until, call: mock.calls.get(location.split("/").pop()!)!, location, secret: grant.secret.client_secret.value };
  }

  const eventSchemas = () => {
    const doc = JSON.parse(readFileSync(".contract/asyncapi.json", "utf8")) as { components: { messages: Record<string, { name?: string; payload: unknown }> } };
    const byType = new Map<string, ValidateFunction>();
    for (const [name, message] of Object.entries(doc.components.messages)) {
      const text = JSON.stringify(message.payload);
      const type = /"type":\{(?:[^{}]*)"const":"([^"]+)"/.exec(text)?.[1];
      if (type) byType.set(type, schema(`asyncapi#/components/messages/${name}/payload`));
    }
    return byType;
  };
  const checkEvents = (events: Json[]) => {
    const schemas = eventSchemas();
    for (const event of events) {
      const validate = schemas.get(String(event.type));
      expect(validate, `${String(event.type)} is a documented event`).toBeDefined();
      expectValid(validate!, event, String(event.type));
    }
  };

  it("sends documented events in hands-free mode, and never changes a final phrase", { timeout: 20_000 }, async () => {
    const { events, until, call, pc, location, secret } = await openCall("hands-free");
    call.play(1);
    await until("usage.update");
    checkEvents(events);
    expect(new Set(events.map((e) => e.type))).toEqual(
      new Set(["session.created", "session.waiting", "session.admitted", "sign_activity_detection.activity", "slr.transcript.delta", "slr.transcript.done", "usage.update"]),
    );
    // The check itself must be able to fail.
    expect(eventSchemas().get("slr.transcript.delta")!({ ...events.find((e) => e.type === "slr.transcript.delta"), segments: [{ text: 1 }] })).toBe(false);

    const final = new Map<string, string>();
    for (const e of events) {
      for (const s of (e.segments as { id: string; text: string; status: string }[] | undefined) ?? []) {
        if (final.has(s.id)) expect(s.text).toBe(final.get(s.id));
        if (s.status === "final") final.set(s.id, s.text);
      }
    }
    expect([...final.values()]).toEqual(["I can bring them tomorrow.", "Who is free to help me put them up?"]);

    exchanges.length = 0;
    await fetch(new URL(location, mock.baseUrl), { method: "DELETE", headers: { Authorization: `Bearer ${secret}` } });
    checkExchange(exchanges[0]!, "/realtime/calls/{call_id}");
    await pc.close();
  });

  it("takes documented start and stop events in button mode", { timeout: 20_000 }, async () => {
    const { events, until, channel, pc } = await openCall("manual");
    const send = (type: string) => {
      const event = { type, event_id: `client_${type}` };
      checkEvents([event]);
      channel.send(Buffer.from(JSON.stringify(event)));
    };
    send("slr.start");
    await until("slr.started");
    await new Promise((resolve) => setTimeout(resolve, 1500));
    send("slr.stop");
    await until("usage.update");
    send("slr.stop");
    checkEvents(events);
    expect(events.find((e) => e.type === "slr.started")?.client_event_id).toBe("client_slr.start");
    await pc.close();
  });
});
