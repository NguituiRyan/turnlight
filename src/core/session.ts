// One live recognition call to Sign-Speak over WebRTC, following
// https://docs.sign-speak.com/guides/realtime step by step. Only the signer's camera is sent: no microphone, and
// nobody else's video or sound.

import { CREDIT_GONE, type ServerEvent, type SessionGrant } from "./types.ts";

export type SessionStatus = "connecting" | "waiting" | "live" | "ended";

export interface SessionHandlers {
  onEvent(event: ServerEvent): void;
  onStatus(status: SessionStatus, detail?: string): void;
}

/** What Turnlight needs from a call, live or saved. */
export interface Session {
  readonly callId: string | null;
  startSigning(): void;
  stopSigning(): void;
  close(): void;
}

export class SignSession implements Session {
  status: SessionStatus = "connecting";
  private readonly pc: RTCPeerConnection;
  private readonly channel: RTCDataChannel;
  private readonly secret: string;
  private readonly handlers: SessionHandlers;
  private readonly pending: (RTCIceCandidate | null)[] = [];
  private callUrl: URL | null = null;

  private constructor(grant: SessionGrant, handlers: SessionHandlers) {
    this.secret = grant.secret.client_secret.value;
    this.handlers = handlers;
    this.pc = new RTCPeerConnection({ iceServers: grant.secret.ice_servers });
    this.channel = this.pc.createDataChannel("sign-speak-events");
    this.channel.onmessage = (message) => this.receive(String(message.data));
    const lost = () => this.close("The connection to Sign-Speak was lost.");
    this.channel.onclose = lost; // without it nothing would tell us that words had changed
    this.pc.onconnectionstatechange = () => this.pc.connectionState === "failed" && lost();
  }

  static async open(grant: SessionGrant, camera: MediaStreamTrack, handlers: SessionHandlers): Promise<SignSession> {
    const session = new SignSession(grant, handlers);
    try {
      await session.connect(grant.apiBase, camera);
    } catch (error) {
      session.hangUp(); // Sign-Speak may have taken the call before it failed here
      session.pc.close();
      throw error;
    }
    return session;
  }

  /** The call's id, from its address: /v1/realtime/calls/{call_id}. */
  get callId(): string | null {
    return this.callUrl?.pathname.split("/").pop() ?? null;
  }

  /** Manual mode: the signer says when an utterance starts and ends. */
  startSigning(): void {
    this.send({ type: "slr.start" });
  }

  stopSigning(): void {
    this.send({ type: "slr.stop" });
  }

  /** Pictures sent so far and when that was counted, to notice a camera or computer that can't keep up. */
  async picturesSent(): Promise<{ count: number; at: number } | null> {
    if (this.status !== "live") return null;
    for (const s of (await this.pc.getStats()).values()) {
      if (s.type === "outbound-rtp" && s.kind === "video") return { count: s.framesEncoded ?? 0, at: s.timestamp };
    }
    return null;
  }

  close(reason?: string): void {
    if (this.status === "ended") return;
    this.hangUp();
    this.finish(reason);
  }

  private hangUp(): void {
    if (!this.callUrl) return;
    // keepalive: the hang-up still goes out when the page is closing, so the call stops billing.
    void fetch(this.callUrl, { method: "DELETE", headers: { Authorization: `Bearer ${this.secret}` }, keepalive: true }).catch(() => {});
  }

  private async connect(apiBase: string, camera: MediaStreamTrack): Promise<void> {
    // Audio section first, then video: the server reads them in that order. No microphone is attached.
    this.pc.addTransceiver("audio");
    this.pc.addTrack(camera, new MediaStream([camera]));
    this.pc.onicecandidate = ({ candidate }) => {
      this.pending.push(candidate);
      if (this.callUrl) this.trickle();
    };
    await this.pc.setLocalDescription(await this.pc.createOffer());

    const call = () =>
      fetch(`${apiBase}/realtime/calls`, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.secret}`, "Content-Type": "application/sdp" },
        body: this.pc.localDescription?.sdp ?? "",
      });
    let response = await call();
    // 503: every worker is busy. The docs say to try again shortly, and that the secret still works.
    for (let tries = 1; response.status === 503 && tries < 4; tries++) {
      const seconds = Number(response.headers.get("Retry-After")) || tries;
      await new Promise((resolve) => setTimeout(resolve, Math.min(seconds, 5) * 1000));
      response = await call();
    }
    if (response.status !== 201) throw new Error(await errorMessage(response));
    const location = response.headers.get("Location");
    if (!location) throw new Error("Sign-Speak didn't return the call's address.");
    this.callUrl = new URL(location, apiBase);
    await this.pc.setRemoteDescription({ type: "answer", sdp: await response.text() }).catch(() => {
      throw new Error("Sign-Speak's answer couldn't be used. Start again.");
    });
    this.trickle();
  }

  /** Send the ICE candidates gathered so far as an SDP fragment (RFC 8840). */
  private trickle(): void {
    if (!this.pending.length || !this.callUrl) return;
    const byMid = new Map<string, string[]>();
    let done = false;
    for (const c of this.pending.splice(0)) {
      if (!c?.candidate) {
        done = true;
        continue;
      }
      const mid = c.sdpMid ?? "0";
      byMid.set(mid, [...(byMid.get(mid) ?? []), `a=${c.candidate}`]);
    }
    const lines: string[] = [];
    for (const [mid, candidates] of byMid) {
      const kind = this.pc.getTransceivers().find((t) => t.mid === mid)?.receiver.track.kind ?? "audio";
      lines.push(`m=${kind} 9 UDP/TLS/RTP/SAVPF 0`, `a=mid:${mid}`, ...candidates);
    }
    if (done) lines.push("a=end-of-candidates");
    void fetch(this.callUrl, {
      method: "PATCH",
      headers: { Authorization: `Bearer ${this.secret}`, "Content-Type": "application/trickle-ice-sdpfrag" },
      body: `${lines.join("\r\n")}\r\n`,
    }).catch(() => {});
  }

  private send(event: { type: string }): void {
    if (this.channel.readyState === "open") this.channel.send(JSON.stringify({ event_id: crypto.randomUUID(), ...event }));
  }

  private receive(raw: string): void {
    let event: ServerEvent;
    try {
      event = JSON.parse(raw) as ServerEvent;
    } catch {
      return;
    }
    if (event.type === "session.waiting") {
      this.setStatus("waiting", event.queue_position ? `Number ${event.queue_position} in line` : undefined);
    } else if (event.type === "session.admitted") {
      this.setStatus("live");
    }
    this.handlers.onEvent(event);
    if (event.type === "error" && event.fatal) {
      this.finish(["quota_exceeded", "insufficient_credits"].includes(event.error.code) ? CREDIT_GONE : event.error.message);
    }
    if (event.type === "session.ended") this.finish(event.reason === "quota_exceeded" ? CREDIT_GONE : undefined);
  }

  private setStatus(status: SessionStatus, detail?: string): void {
    this.status = status;
    this.handlers.onStatus(status, detail);
  }

  private finish(reason?: string): void {
    if (this.status === "ended") return;
    this.pc.close();
    this.setStatus("ended", reason);
  }
}

async function errorMessage(response: Response): Promise<string> {
  const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
  return body?.error?.message ?? `Sign-Speak answered ${response.status}.`;
}
