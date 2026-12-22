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

/** Without a microphone in the meeting for this long, the signer has left it. */
const LEFT_MS = 15_000;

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
        <p class="mic" role="status" hidden><span></span> <button type="button">Use my own microphone</button></p>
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
        <p class="small">It stops when you leave the meeting, and after 10 minutes to save credit. Your own microphone is silent from the moment you press Start, and it stays silent whenever Turnlight stops, until you choose.</p>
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
  const mic = find(".mic");
  const startButton = find<HTMLButtonElement>('button[type="submit"]');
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
  let inMeetingAt = 0;
  /** The page's address when Turnlight was started. Another one is another meeting, with other people. */
  let meeting = "";
  const me = crypto.randomUUID();
  /** Counts the starts, so a camera that opens after its start was given up is closed again. */
  let attempt = 0;

  /** Says what the signer can't hear: whether their own microphone is live now. */
  const tellMic = (text: string, choice = false) => {
    mic.hidden = !text;
    find(".mic span").textContent = text;
    find(".mic button").hidden = !choice;
  };
  const ownMicBack = () => {
    link.power = "off";
    caption.textContent = "Turnlight";
    tellMic("Your own microphone is on in this meeting again. Mute yourself if you don't want to be heard.");
  };
  find(".mic button").addEventListener("click", ownMicBack);

  const close = () => {
    attempt += 1;
    startButton.disabled = false;
    turnlight?.stop();
    for (const track of camera?.getTracks() ?? []) track.stop();
    camera = null;
    live.hidden = true;
    setup.hidden = false;
  };
  /** The signer pressed Stop, the time was up, the credit or the connection went, or the meeting is over. */
  const stopped = (why = "") => {
    link.power = "silent";
    close();
    caption.textContent = "Mic silent";
    const reason = why.trim() || "Turnlight has stopped.";
    tellMic(`${/[.!?]$/.test(reason) ? reason : `${reason}.`} Your own microphone is silent, so nobody hears you.`, true);
    drawer.hidden = false;
    setup.scrollTop = 0; // the message is at the top, and Start was at the bottom
    open.setAttribute("aria-expanded", "true");
  };

  // The page was reloaded while the signer's microphone was silent, so it still is.
  if (link.power === "silent") stopped("This page was loaded again, so Turnlight is off.");
  // One voice for one signer: Hold and Stop in this tab can't reach a second one.
  chrome.storage.onChanged.addListener(({ running }) => {
    if (running && running.newValue !== me && link.power === "on") stopped("You started Turnlight in another tab, so it has stopped here.");
  });

  /** Keeps Turnlight in step with the meeting page. Runs ten times a second, and at once when the meeting takes or drops a microphone. */
  const follow = (made: Turnlight) => {
    if (open.dataset.look !== made.look) open.dataset.look = made.look;
    if (link.power !== "on") return; // the button says "Mic silent" then
    made.setOthersTalking(link.others);
    made.setMuted(link.muted || !link.ready); // without a microphone in the meeting, nothing may be on its way to the next one
    // The panel may be closed, so the button itself says when something needs the signer.
    const label = made.voiceProblem ? "Not heard" : { muted: "Muted", held: "On hold", ask: "Needs your yes" }[made.look as string] ?? "Turnlight";
    if (caption.textContent !== label) caption.textContent = label;
    if (made.settings.mode !== saved.mode) {
      saved.mode = made.settings.mode; // changed with the panel's own buttons
      save();
    }
    if (made.status === "off") return stopped(made.detail);
    if (location.pathname !== meeting) return stopped("You left the meeting that Turnlight was started in.");
    if (link.ready) inMeetingAt = performance.now();
    else if (performance.now() - inMeetingAt > LEFT_MS) stopped("The meeting has let go of your microphone, so your camera is off too.");
  };
  new MutationObserver(() => turnlight && follow(turnlight)).observe(link.element, { attributes: true, attributeFilter: ["data-ready"] });

  const build = (): Turnlight => {
    const context = new AudioContext();
    const made = new Turnlight(api, context, saved);
    const out = context.createMediaStreamDestination();
    made.voice.output.connect(out);
    link.element.srcObject = out.stream;
    made.subscribe(() => follow(made));
    mountPanel(live, made, {
      onStop: () => stopped(),
      warning: () =>
        !link.ready
          ? "The meeting isn't using your microphone now, so nobody can hear Turnlight."
          : link.muted
          ? `You are muted in Meet, so nobody can hear Turnlight. Your phrases wait until you unmute. ${link.ownMic ? "Your own microphone will be heard too." : "Your own microphone stays silent."}`
          : "",
    });
    return made;
  };

  setup.addEventListener("submit", (event) => {
    event.preventDefault();
    if (startButton.disabled) return;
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
    const mine = ++attempt;
    startButton.disabled = true;
    link.power = "silent"; // from this press on, and also if the camera doesn't open
    void (async () => {
      try {
        turnlight ??= build();
        turnlight.configure(saved);
        await turnlight.voice.context.resume();
        const picture = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30 } },
        });
        if (mine !== attempt) {
          for (const track of picture.getTracks()) track.stop();
          return;
        }
        camera = picture;
        startButton.disabled = false;
        setup.hidden = true;
        live.hidden = false;
        tellMic("");
        inMeetingAt = performance.now();
        meeting = location.pathname;
        link.ownMic = saved.ownMic;
        link.power = "on";
        void chrome.storage.local.set({ running: me });
        await turnlight.start(camera.getVideoTracks()[0]!);
      } catch (problem) {
        if (mine !== attempt) return; // already stopped, and the signer was told why
        stopped(problem instanceof Error ? problem.message : String(problem));
      }
    })();
  });
  window.addEventListener("pagehide", close);
}
