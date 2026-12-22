// Shapes from the Sign-Speak docs (openapi.json and asyncapi.json, read 22 Dec 2026).
// Only the fields Turnlight reads are typed; unknown fields and events are ignored, as the versioning guide asks.

export type SegmentStatus = "tentative" | "finalizing" | "final";

export interface Segment {
  id: string;
  start: number;
  end: number;
  text: string;
  /** Continuous mode only. */
  status?: SegmentStatus;
}

export interface ApiError {
  type: string;
  code: string;
  message: string;
  param?: string | null;
}

interface ServerEventBase {
  event_id: string;
  client_event_id?: string | null;
}

export type ServerEvent = ServerEventBase &
  (
    | { type: "session.created" | "session.admitted"; session: { id: string; status: "waiting" | "active"; expires_at: number | null } }
    | { type: "session.waiting"; queue_position?: number | null }
    | { type: "session.ended"; reason: string }
    | { type: "slr.started" | "slr.stopped" }
    | { type: "slr.transcript.delta"; item_id: string; model?: string; text: string; segments: Segment[] }
    | { type: "slr.transcript.done"; item_id: string; model?: string; text: string; segments: Segment[]; confidence?: number | null }
    | { type: "sign_activity_detection.activity"; state: "signing" | "idle" }
    | { type: "usage.update"; usage: { input_seconds: number } }
    | { type: "error"; error: ApiError; fatal?: boolean }
  );

export interface RealtimeClientSecret {
  id: string;
  object: "realtime.client_secret";
  client_secret: { value: string; expires_at: number };
  session: Record<string, unknown>;
  ice_servers: { urls: string | string[]; username?: string; credential?: string }[];
}

/** What our own server returns from POST /api/session. */
export interface SessionGrant {
  secret: RealtimeClientSecret;
  apiBase: string;
  /** True whenever the server is not talking to api.sign-speak.com. */
  mock: boolean;
  /** Short-lived pass for /api/speech and /api/feedback. */
  pass: string;
  maxMinutes: number;
}

export const CREDIT_GONE = "Turnlight has used up its Sign-Speak credit for now.";

export type Voice = "default-female" | "default-male";
/** hands-free: Sign Activity Detection starts and stops recognition. manual: a button does. */
export type Trigger = "hands-free" | "manual";
export type Pace = "faster" | "careful";
