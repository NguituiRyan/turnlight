// The add-on's side of the meeting page: the button, the settings and the panel. Reads the signer's camera, runs the
// same Turnlight as the practice page, and hands its voice to microphone.ts.

import { mountPanel } from "../src/core/panel.ts";
import { defaultSettings, Turnlight, type Api, type Settings } from "../src/core/turnlight.ts";
import type { Answer, Ask } from "./background.ts";
import { bridge } from "./bridge.ts";
import css from "./content.css?inline";

interface Saved extends Settings {
  ownMic: boolean;
  agreed: boolean;
}

const ask = async (path: Ask["path"], body: unknown): Promise<Answer> => {
  const answer = (await chrome.runtime.sendMessage({ path, body } satisfies Ask)) as Answer;
  if ("error" in answer) throw new Error(answer.error);
  return answer;
};
const api: Api = {
  json: async <T>(path: string, body: unknown) => ((await ask(path as Ask["path"], body)) as { json: T }).json,
  audio: async (path, body) => {
    const { audio } = (await ask(path as Ask["path"], body)) as { audio: string };
    return Uint8Array.from(atob(audio), (c) => c.charCodeAt(0)).buffer;
  },
};

void main();

async function main(): Promise<void> {
  const stored = (await chrome.storage.local.get("settings")) as { settings?: Partial<Saved> };
  const saved: Saved = { ...defaultSettings, name: "", ownMic: false, agreed: false, ...stored.settings };
  const save = () => void chrome.storage.local.set({ settings: saved });
  const link = bridge();

  const host = document.createElement("div");
  host.id = "turnlight";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
    <button type="button" class="open" aria-expanded="false"><i></i><span>Turnlight</span></button>
    <div class="drawer" hidden>
      <form class="setup">
        <h2>Turnlight</h2>
        <label>Name the meeting hears<input name="name" maxlength="40" required autocomplete="off"></label>
        <div class="pair">
        <label>Voice<select name="voice"><option value="default-female">Female</option><option value="default-male">Male</option></select></label>
        <label>Start and stop<select name="trigger"><option value="hands-free">When I sign</option><option value="manual">With a button</option></select></label>
        </div>
        <label>Time to stop a phrase before it is said<select name="pause"><option value="1200">Long enough to read it</option><option value="4000">About 3 seconds more</option></select></label>
        <label>Access code, if you have one<input name="code" autocomplete="off"></label>
        <label class="tick"><input type="checkbox" name="ownMic">Also send my own microphone</label>
        <label class="tick"><input type="checkbox" name="agreed" required><span>I agree that my camera video goes to Sign-Speak to be read.
          <a href="https://www.sign-speak.com/legal/customer" target="_blank" rel="noopener">Their terms</a> let them keep it for good and use it to improve their models. I am 13 or over.</span></label>
        <button type="submit">Start Turnlight</button>
        <p class="error" role="alert"></p>
        <p class="small">Reads American Sign Language only. It makes mistakes and does not replace an interpreter.</p>
        <p class="small"><a href="https://rytrix.co.ke" target="_blank" rel="noopener">Built by Rytrix</a></p>
      </form>
      <div class="live" hidden></div>
    </div>`;
  const style = document.createElement("style");
  style.textContent = css;
  root.prepend(style);
  document.documentElement.append(host);

  const find = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const open = find<HTMLButtonElement>(".open");
  const caption = find(".open span");
  const drawer = find(".drawer");
  const setup = find<HTMLFormElement>(".setup");
  const live = find(".live");
  const error = find(".error");
  for (const field of setup.elements) {
    const value = saved[(field as HTMLInputElement).name as keyof Saved];
    if (field instanceof HTMLInputElement && field.type === "checkbox") field.checked = Boolean(value);
    else if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement) field.value = String(value ?? "");
  }
  open.addEventListener("click", () => {
    drawer.hidden = !drawer.hidden;
    open.setAttribute("aria-expanded", String(!drawer.hidden));
  });

  let turnlight: Turnlight | null = null;
  let camera: MediaStream | null = null;

  const stop = () => {
    turnlight?.stop();
    for (const track of camera?.getTracks() ?? []) track.stop();
    camera = null;
    link.power = "off";
    live.hidden = true;
    setup.hidden = false;
  };

  const build = (): Turnlight => {
    const context = new AudioContext();
    const made = new Turnlight(api, context, saved);
    const out = context.createMediaStreamDestination();
    made.voice.output.connect(out);
    link.element.srcObject = out.stream;
    made.subscribe(() => {
      made.setOthersTalking(link.others);
      made.setMuted(link.muted);
      // The panel may be closed, so the button itself says when something needs the signer.
      const label = made.voiceProblem ? "Not heard" : { muted: "Muted", held: "On hold", ask: "Needs your yes" }[made.look as string] ?? "Turnlight";
      if (open.dataset.look !== made.look) open.dataset.look = made.look;
      if (caption.textContent !== label) caption.textContent = label;
      if (made.settings.mode !== saved.mode) {
        saved.mode = made.settings.mode; // changed with the panel's own buttons
        save();
      }
      if (made.status === "off" && link.power === "on") {
        error.textContent = made.detail;
        stop();
      }
    });
    mountPanel(live, made, {
      onStop: stop,
      warning: () => (link.muted ? "You are muted in Meet, so nobody can hear Turnlight. Your phrases wait. Unmute yourself: your own microphone stays silent." : ""),
    });
    return made;
  };

  setup.addEventListener("submit", (event) => {
    event.preventDefault();
    const data = new FormData(setup);
    saved.name = String(data.get("name")).trim();
    saved.voice = data.get("voice") === "default-male" ? "default-male" : "default-female";
    saved.pause = Number(data.get("pause")) || defaultSettings.pause;
    saved.trigger = data.get("trigger") === "manual" ? "manual" : "hands-free";
    saved.code = String(data.get("code")).trim();
    saved.ownMic = data.has("ownMic");
    saved.agreed = data.has("agreed");
    save();
    error.textContent = "";
    if (!link.ready) {
      error.textContent = "Join the meeting with your microphone on first. If you just installed Turnlight, reload this page.";
      return;
    }
    void (async () => {
      try {
        turnlight ??= build();
        turnlight.configure(saved);
        await turnlight.voice.context.resume();
        camera = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
        });
        setup.hidden = true;
        live.hidden = false;
        link.ownMic = saved.ownMic;
        link.power = "on";
        await turnlight.start(camera.getVideoTracks()[0]!);
      } catch (problem) {
        error.textContent = problem instanceof Error ? problem.message : String(problem);
        stop();
      }
    })();
  });
  window.addEventListener("pagehide", stop);
}
