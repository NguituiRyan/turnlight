// Runs the practice meeting: who talks when, what the sample signer signs, and when Turnlight is on.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Recording } from "../core/recording.ts";
import { sampleLines } from "../core/script.ts";
import { defaultSettings, Turnlight, webApi, type Settings } from "../core/turnlight.ts";
import { PracticeMeeting, wait } from "./meeting.ts";
import { SampleCamera } from "./sample.ts";

export type Camera = "sample" | "mine";
export type Outcome = "missed" | "heard" | "nobody" | null;

export interface Room {
  turnlight: Turnlight;
  meeting: PracticeMeeting;
  sample: SampleCamera;
}

const SAVED = "turnlight-settings";

function savedSettings(): Settings {
  try {
    return { ...defaultSettings, ...(JSON.parse(localStorage.getItem(SAVED) ?? "{}") as Partial<Settings>) };
  } catch {
    return defaultSettings;
  }
}

export function usePractice() {
  const [settings, setSettings] = useState<Settings>(() => ({ ...savedSettings(), ...codeFromLink() }));
  const [room, setRoom] = useState<Room | null>(null);
  const [running, setRunning] = useState<"with" | "without" | null>(null);
  const [outcome, setOutcome] = useState<Outcome>(null);
  const [error, setError] = useState("");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [recording, setRecording] = useState<Recording | null>(null);
  const [, repaint] = useState(0);
  const run = useRef(0);
  const camera = useRef<MediaStream | null>(null);

  // A saved run may exist for when there is no credit. Without one the page works as before.
  useEffect(() => {
    fetch("/recording/run.json")
      .then((r) => (r.ok ? r.json() : null))
      .then(setRecording)
      .catch(() => {});
  }, []);

  const change = useCallback((patch: Partial<Settings>) => {
    setSettings((old) => {
      const next = { ...old, ...patch };
      const { code: _code, ...keep } = next;
      localStorage.setItem(SAVED, JSON.stringify(keep));
      return next;
    });
  }, []);

  /** Built on the first press of Start, because browsers only allow sound after a press. */
  const build = useCallback(async (): Promise<Room> => {
    const context = new AudioContext();
    const turnlight = new Turnlight(webApi(), context, settings);
    const meeting = new PracticeMeeting(context, turnlight.voice.output);
    const sample = new SampleCamera();
    turnlight.voice.onSay = (text) => meeting.hear({ who: "You", text });
    turnlight.subscribe(() => turnlight.setOthersTalking(meeting.othersTalking));
    meeting.onChange = () => repaint((n) => n + 1);
    await Promise.all([meeting.load(), sample.load()]);
    const built = { turnlight, meeting, sample };
    setRoom(built);
    return built;
  }, [settings]);

  const stop = useCallback(() => {
    run.current += 1;
    room?.turnlight.stop();
    room?.meeting.stop();
    for (const track of camera.current?.getTracks() ?? []) track.stop();
    camera.current = null;
    setRunning(null);
  }, [room]);

  const start = useCallback(
    async (mode: "with" | "without", source: Camera, saved: Recording | null = null) => {
      const mine = ++run.current;
      const still = () => mine === run.current;
      setError("");
      setOutcome(null);
      setRunning(mode);
      let at: Room | null = null;
      try {
        at = room ?? (await build());
        const { turnlight, meeting, sample } = at;
        await turnlight.voice.context.resume();
        meeting.reset();
        turnlight.configure(saved ? { ...settings, name: saved.name, trigger: "hands-free" } : settings);
        turnlight.timings = [];
        turnlight.engine.history = [];

        let video = sample.stream;
        if (source === "mine") {
          video = camera.current = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
          });
        }
        if (!still()) return;
        setStream(video);
        const [track] = video.getVideoTracks();
        if (!track) throw new Error("No camera picture.");

        if (mode === "with") {
          await turnlight.start(track, saved);
          while (still() && turnlight.status !== "live") {
            if (turnlight.status === "off") throw new Error(turnlight.detail || "Sign-Speak closed the session.");
            await wait(100);
          }
        }
        if (!still()) return;

        /** The call can drop in the middle, for example when the credit runs out. Then say so, and claim nothing. */
        const stillLive = () => {
          if (mode === "with" && turnlight.status === "off") throw new Error(turnlight.detail || "Sign-Speak closed the session.");
        };
        const byButton = mode === "with" && !saved && settings.trigger === "manual";
        const sign = async (index: number) => {
          const line = sampleLines[index];
          if (!line || !still()) return;
          performance.mark(`signing-${index}`); // read by tests/e2e/live.ts
          if (byButton) turnlight.toggleSigning();
          else if (mode === "with" && saved) turnlight.replay(index);
          else if (mode === "with" && turnlight.mockOrigin) {
            await fetch(`${turnlight.mockOrigin}/__mock/play`, { method: "POST", body: JSON.stringify({ call_id: turnlight.callId, line: index }) });
          }
          await sample.play(line.id);
          if (still() && byButton) turnlight.toggleSigning();
        };
        const turnOver = async (before: number) => {
          while (still() && turnlight.status === "live" && (turnlight.engine.phase !== "idle" || turnlight.engine.history.length <= before || turnlight.voice.current)) {
            await wait(100);
          }
          if (still()) stillLive();
          await wait(500);
        };

        const result = await meeting.discuss((line) => {
          if (source === "sample" && line.id === "ben-2") void sign(0);
        });
        if (!still()) return;
        stillLive();
        if (result === "finished") {
          setOutcome(mode === "without" ? "missed" : "nobody");
          if (mode === "without" || source === "sample") stop();
          return;
        }
        await turnOver(0);
        if (!still()) return;
        if (source === "mine") {
          await meeting.reply(2);
          return;
        }
        await meeting.reply(0);
        await wait(900);
        await sign(1);
        await turnOver(1);
        if (!still()) return;
        await meeting.reply(1);
        if (!still()) return;
        setOutcome("heard");
        turnlight.stop("The practice meeting is over.");
        setRunning(null);
      } catch (problem) {
        if (!still()) return;
        at?.meeting.stop();
        at?.turnlight.stop();
        for (const t of camera.current?.getTracks() ?? []) t.stop();
        camera.current = null;
        setRunning(null);
        setError(friendly(problem));
      }
    },
    [build, room, settings, stop],
  );

  // Hang up when the page closes, so a forgotten tab stops billing.
  useEffect(() => {
    const leave = () => room?.turnlight.stop();
    window.addEventListener("pagehide", leave);
    return () => window.removeEventListener("pagehide", leave);
  }, [room]);

  return useMemo(
    () => ({ settings, change, room, running, outcome, error, stream, recording, start, stop }),
    [settings, change, room, running, outcome, error, stream, recording, start, stop],
  );
}

/** Judges get a link that already carries the access code: /#code=... (a hash never reaches a server log). */
function codeFromLink(): Partial<Settings> {
  const code = new URLSearchParams(location.hash.slice(1)).get("code");
  return code ? { code } : {};
}

function friendly(problem: unknown): string {
  if (problem instanceof DOMException && problem.name === "NotAllowedError") return "The browser blocked the camera. Allow it in the address bar, then start again.";
  if (problem instanceof DOMException && problem.name === "NotFoundError") return "No camera was found. You can use the sample signer instead.";
  return problem instanceof Error ? problem.message : String(problem);
}
