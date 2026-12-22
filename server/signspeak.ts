// Server-side calls to the Sign-Speak API. The secret key never leaves this file's callers.

import type { ApiError, Pace, RealtimeClientSecret, Trigger, Voice } from "../src/core/types.ts";

export const OFFICIAL_BASE = "https://api.sign-speak.com/v1";

export interface SignSpeakConfig {
  apiKey: string;
  baseUrl: string;
}

export class SignSpeakError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId: string | null;
  constructor(status: number, error: Partial<ApiError>, requestId: string | null) {
    super(error.message ?? `Sign-Speak answered ${status}.`);
    this.status = status;
    this.code = error.code ?? "unknown";
    this.requestId = requestId;
  }
}

/** The session a meeting needs: phrases that lock while the person still signs, and hands-free start and stop. */
export function sessionConfig(trigger: Trigger, pace: Pace): { session: Record<string, unknown>; beta: string[] } {
  const handsFree = trigger === "hands-free";
  return {
    session: {
      modalities: ["slr"],
      slr: {
        // glance locks phrases sooner; view waits longer and corrects more (docs: Continuous recognition).
        model: pace === "faster" ? "iris.5.glance" : "iris.5.view",
        interim: { model: "iris.5.glimpse", rate_hz: 3 },
        fps: 30,
        continuous: true,
        eagerness: "balanced",
        ...(handsFree ? { sign_activity_detection: { enabled: true, autotrigger: true } } : {}),
      },
    },
    beta: handsFree ? ["slr-continuous", "sign-activity-detection"] : ["slr-continuous"],
  };
}

export function mintClientSecret(config: SignSpeakConfig, trigger: Trigger, pace: Pace): Promise<RealtimeClientSecret> {
  const { session, beta } = sessionConfig(trigger, pace);
  return call(config, "/realtime/client_secrets", { expires_after_seconds: 60, session }, { "Sign-Speak-Beta": beta.join(", ") }).then(
    (r) => r.json() as Promise<RealtimeClientSecret>,
  );
}

export async function speech(config: SignSpeakConfig, input: string, voice: Voice): Promise<ArrayBuffer> {
  return (await call(config, "/audio/speech", { input, voice, language: "en" })).arrayBuffer();
}

export async function feedback(
  config: SignSpeakConfig,
  body: { segment_id: string; rating: "good" | "bad"; correction?: string },
): Promise<{ id: string }> {
  return (await call(config, "/feedback", body)).json() as Promise<{ id: string }>;
}

/** Credits used since a moment, by one key or by the whole account. */
export async function creditsSince(config: SignSpeakConfig, since: number, keyId?: string): Promise<number> {
  const query = new URLSearchParams({ start_time: String(Math.floor(since / 1000)), ...(keyId ? { group_by: "api_key" } : {}) });
  const response = await fetch(`${config.baseUrl}/usage?${query}`, {
    headers: { Authorization: `Bearer ${config.apiKey}` },
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) throw new SignSpeakError(response.status, {}, response.headers.get("request-id"));
  const report = (await response.json()) as { data: { api_key?: string | null; credits?: number }[] };
  return report.data.filter((row) => !keyId || row.api_key === keyId).reduce((sum, row) => sum + (row.credits ?? 0), 0);
}

/** POST, retrying only what the docs say is safe: 429 rate_limited, 500 and 503. */
async function call(config: SignSpeakConfig, path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(config.baseUrl + path, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.apiKey}`, "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
    });
    if (response.ok) return response;
    const payload = (await response.json().catch(() => ({}))) as { error?: Partial<ApiError> };
    const error = new SignSpeakError(response.status, payload.error ?? {}, response.headers.get("request-id"));
    const retry = response.status === 500 || response.status === 503 || error.code === "rate_limited";
    if (!retry || attempt >= 2) throw error;
    const wait = Number(response.headers.get("retry-after")) * 1000 || 300 * 2 ** attempt;
    if (wait > 5000) throw error;
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
}
