// Runs the practice meeting: who talks when, what the sample signer signs, and when Turnlight is on.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Recording } from "../core/recording.ts";
import { sampleLines } from "../core/script.ts";
import { defaultSettings, Turnlight, webApi, type Settings } from "../core/turnlight.ts";
import { PracticeMeeting, wait } from "./meeting.ts";
import { SampleCamera } from "./sample.ts";

export type Camera = "sample" | "mine";
export type Outcome = "missed" | "heard" | "unclear" | "nobody" | "held" | "mine" | null;

/** One turn of the sample signer: the English the avatar signed, and the words the meeting heard. */
export interface Told {
  signed: string;
  heard: string;
}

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
  const [mistake, setMistake] = useState<Recording | null>(null);
  const [told, setTold] = useState<Told[]>([]);
  const [, repaint] = useState(0);
  const run = useRef(0);
  /** One room for the whole visit, also when Start is pressed again while it is being built. */
  const building = useRef<Promise<Room> | null>(null);
  const camera = useRef<MediaStream | null>(null);
  /** The visitor's own camera is only on while a live meeting uses it. */
  const cameraOff = useCallback(() => {
    for (const track of camera.current?.getTracks() ?? []) track.stop();
    camera.current = null;
  }, []);

  // A saved run may exist for when there is no credit. Without one the page works as before.
  useEffect(() => {
    for (const [file, set] of [["/recording/run.json", setRecording], ["/mistake/run.json", setMistake]] as const) {
      fetch(file)
        .then((r) => (r.ok ? r.json() : null))
        .then(set)
        .catch(() => {});
    }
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
    turnlight.voice.onSay = (text) => meeting.hear({ who: turnlight.isOwn(text) ? "Turnlight" : "You", text });
    turnlight.voice.onCut = (text, said) => meeting.cutOff(text, said);
    let status = turnlight.status;
    turnlight.subscribe(() => {
      turnlight.setOthersTalking(meeting.othersTalking);
      if (status === turnlight.status) return;
      status = turnlight.status;
      if (status === "off") cameraOff(); // however it ended: stopped, timed out or cut off
      repaint((n) => n + 1);
    });
    meeting.onChange = () => repaint((n) => n + 1);
    await Promise.all([meeting.load(), sample.load()]);
    const built = { turnlight, meeting, sample };
    setRoom(built);
    return built;
  }, [settings, cameraOff]);

  const stop = useCallback(() => {
    run.current += 1;
    room?.turnlight.stop();
    room?.meeting.stop();
    cameraOff();
    setRunning(null);
  }, [room, cameraOff]);

  const start = useCallback(
    async (mode: "with" | "without", source: Camera, saved: Recording | null = null) => {
      const mine = ++run.current;
      const still = () => mine === run.current;
      room?.turnlight.stop(); // before anything new is opened
      cameraOff();
      setError("");
      setOutcome(null);
      setTold([]);
      setRunning(mode);
      let at: Room | null = null;
      try {
        building.current ??= build();
        building.current.catch(() => (building.current = null));
        at = room ?? (await building.current);
        const { turnlight, meeting, sample } = at;
        const script = sampleLines.map((line, i) => ({ ...line, ...saved?.signed?.[i] }));
        for (const line of saved?.signed ?? []) await sample.add(line.id, line.clip);
        await turnlight.voice.context.resume();
        if (!still()) return; // stopped while things were loading, and perhaps started again
        meeting.reset();
        turnlight.configure(saved ? { ...settings, name: saved.name, trigger: "hands-free" } : settings);
        turnlight.timings = [];
        turnlight.engine.history = [];

        let video = sample.stream;
        if (source === "mine") {
          video = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
          });
          if (still()) camera.current = video;
          else for (const t of video.getTracks()) t.stop(); // stopped while the browser was asking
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
        let typedBefore = 0;
        const byButton = mode === "with" && !saved && settings.trigger === "manual";
        const sign = async (index: number, again = false) => {
          const line = script[index];
          if (!line || !still()) return;
          performance.mark(`signing-${index}`); // read by tests/e2e/live.ts
          meeting.hear({ who: "You", text: line.text, signed: true });
          typedBefore = turnlight.typedLines.length;
          if (byButton) turnlight.toggleSigning();
          else if (mode === "with" && saved) turnlight.replay(index, again);
          else if (mode === "with" && turnlight.mockOrigin) {
            await fetch(`${turnlight.mockOrigin}/__mock/play`, { method: "POST", body: JSON.stringify({ call_id: turnlight.callId, line: index }) });
          }
          await sample.play(line.id);
          if (still() && byButton) {
            await wait(400); // as a person would: hands down first, then the button
            turnlight.toggleSigning();
          }
        };
        /** Resolves when the signer's turn is over: everything read, said, and the floor given back. False if no turn began. */
        const turnOver = async (before: number): Promise<boolean> => {
          let busyAt = performance.now();
          while (still() && turnlight.status === "live" && (turnlight.engine.phase !== "idle" || turnlight.engine.history.length <= before || turnlight.voice.talking)) {
            if (turnlight.engine.phase !== "idle") busyAt = performance.now();
            if (source === "sample" && performance.now() - busyAt > 8000) return false;
            await wait(100);
          }
          if (still()) stillLive();
          await wait(500);
          return true;
        };

        /** What the meeting made of the last turn. It asks once more if the point didn't come through. */
        const gotAcross = async (index: number): Promise<boolean> => {
          const line = script[index]!;
          for (let again = 0; ; again++) {
            const spoken = (turnlight.engine.history.at(-1)?.phrases ?? []).filter((p) => p.voice === "spoken").map((p) => p.text);
            const heard = [...spoken, ...turnlight.typedLines.slice(typedBefore)];
            setTold((all) => [...all, { signed: line.text, heard: heard.join(" ") }]);
            if (line.gotAcross(heard.join(" "))) return true;
            if (again > 0) return false;
            await meeting.reply(3);
            await wait(900);
            const before = turnlight.engine.history.length;
            await sign(index, true);
            if (!(await turnOver(before)) || !still()) return false;
          }
        };
        /** Once in a run, in the silence between the announcement and the first words, Chloe goes on. It shows how the turn is kept. */
        const cutIn = async () => {
          let quietSince = Infinity; // until the announcement was heard
          while (still() && turnlight.status === "live" && turnlight.engine.phase !== "idle") {
            if (turnlight.engine.turn?.phrases.some((p) => p.voice === "speaking" || p.voice === "spoken")) return;
            if (turnlight.voice.current) quietSince = performance.now();
            if (performance.now() - quietSince > 700) return meeting.cutIn();
            await wait(50);
          }
        };
        const finish = (how: Outcome) => {
          if (!still()) return;
          setOutcome(how);
          turnlight.stop("The practice meeting is over.");
          setRunning(null);
        };

        const result = await meeting.discuss((line) => {
          if (source === "sample" && line.id === "ben-2") void sign(0);
        });
        if (!still()) return;
        stillLive();
        if (result === "finished") {
          setOutcome(mode === "without" ? "missed" : turnlight.engine.held ? "held" : "nobody");
          if (mode === "without" || source === "sample") stop();
          return;
        }
        const interruption = source === "sample" ? cutIn() : null;
        await turnOver(0);
        await interruption;
        if (!still()) return;
        if (source === "mine") {
          await meeting.reply(2);
          if (still()) setOutcome("mine"); // the call stays open, so the signer can go on
          return;
        }
        if (!(await gotAcross(0))) return finish("unclear");
        await meeting.reply(0);
        await wait(900);
        const before = turnlight.engine.history.length;
        await sign(1);
        if (!(await turnOver(before))) return finish("nobody");
        if (!still()) return;
        if (!(await gotAcross(1))) return finish("unclear");
        await meeting.reply(1);
        finish("heard");
      } catch (problem) {
        if (!still()) return;
        at?.meeting.stop();
        at?.turnlight.stop();
        cameraOff();
        setRunning(null);
        setError(friendly(problem));
      }
    },
    [build, room, settings, stop, cameraOff],
  );

  // Hang up when the page closes, so a forgotten tab stops billing.
  useEffect(() => {
    const leave = () => room?.turnlight.stop();
    window.addEventListener("pagehide", leave);
    return () => window.removeEventListener("pagehide", leave);
  }, [room]);

  return useMemo(
    () => ({ settings, change, room, running, outcome, error, stream, recording, mistake, told, start, stop }),
    [settings, change, room, running, outcome, error, stream, recording, mistake, told, start, stop],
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
