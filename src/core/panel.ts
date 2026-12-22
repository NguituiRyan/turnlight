// The signer's panel. Plain DOM in a shadow root, because the same panel runs in our page (inside React) and in the
// add-on (inside someone else's meeting page, where frameworks and custom elements are awkward).
// Everything the voice does is visible here: a Deaf signer must never have to guess what was said in their name.

import type { Phrase } from "./turn.ts";
import type { Turnlight } from "./turnlight.ts";
import css from "./panel.css?inline";

type Child = Node | string | null | undefined | false;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith("on")) node.addEventListener(key.slice(2).toLowerCase(), value as EventListener);
    else if (value === true) node.setAttribute(key, "");
    else if (value !== false && value !== null && value !== undefined) node.setAttribute(key, String(value));
  }
  node.append(...children.filter((c): c is Node | string => Boolean(c)));
  return node;
}

export interface PanelOptions {
  onStart?: () => void;
  onStop?: () => void;
  /** Extra line under the status, such as "your meeting microphone is muted". */
  warning?: () => string;
}

const tooFew = (rate: number | null) =>
  `Only ${rate ?? 0} pictures a second reach Sign-Speak, instead of 30. The reading may be worse. Close other apps, or add light if you use your camera.`;
const STALLED = "Nothing new was signed for a while, so your turn has ended. Lower your hands, then sign again.";

export function mountPanel(host: HTMLElement, turnlight: Turnlight, options: PanelOptions = {}): () => void {
  const root = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  const style = h("style");
  style.textContent = css;
  const status = h("p", { class: "status", role: "status" });
  const hint = h("p", { class: "hint" });
  const warning = h("p", { class: "warning", role: "alert" });
  const meter = h("div", { class: "meter", "aria-hidden": "true" });
  const bars = Array.from({ length: 12 }, () => h("i"));
  meter.append(...bars);
  const hears = h("p", { class: "hears" });
  const list = h("ol", { class: "phrases" });
  const controls = h("div", { class: "controls" });
  const section = h(
    "section",
    { class: "panel", "aria-label": "Turnlight" },
    h("header", { class: "light" }, status, hint),
    warning,
    h("div", { class: "voice" }, h("span", { class: "label" }, "The meeting hears"), meter, hears),
    list,
    controls,
  );
  root.replaceChildren(style, section);

  let editing: string | null = null;
  let shown = "";
  let controlsShown = "";
  let inView: string | null = null;

  const phraseRow = (phrase: Phrase, past: boolean): HTMLElement => {
    const act = (label: string, run: () => void, kind = "") => h("button", { type: "button", class: kind, onClick: run }, label);
    const row = h("li", { class: `phrase ${phrase.voice}${past ? " past" : ""}` });
    if (editing === phrase.key) {
      const input = h("input", { type: "text", value: phrase.text, "aria-label": "What you meant", maxlength: 600 });
      const share = h("input", { type: "checkbox" });
      const close = () => {
        editing = null;
        shown = "";
        render();
      };
      row.append(
        h(
          "form",
          {
            onSubmit: (event: Event) => {
              event.preventDefault();
              turnlight.correct(phrase, input.value, share.checked);
              close();
            },
          },
          input,
          h("label", { class: "share" }, share, "Also send this fix to Sign-Speak, to improve their model"),
          h(
            "span",
            { class: "actions" },
            h("button", { type: "submit", class: "main" }, "Say this instead"),
            past &&
              phrase.voice === "spoken" &&
              act("Take back", () => {
                turnlight.pull(phrase.key);
                close();
              }),
            act("Cancel", close),
          ),
        ),
      );
      queueMicrotask(() => input.focus());
      return row;
    }
    row.append(h("span", { class: "words" }, phrase.text), h("span", { class: "state" }, stateLabel(phrase, turnlight.engine.held)));
    if (phrase.original && phrase.original !== phrase.text) row.append(h("span", { class: "was" }, `First read as: ${phrase.original}`));
    const edit = () => {
      editing = phrase.key;
      shown = "";
      render();
    };
    if (past) {
      if (phrase.voice === "spoken") row.append(h("span", { class: "actions" }, act("Change", edit)));
    } else if (phrase.voice === "waiting") {
      const ask = turnlight.settings.mode === "ask" && !turnlight.engine.held;
      row.append(
        h(
          "span",
          { class: "actions" },
          ask && act("Say it", () => turnlight.approve(phrase.key), "main"),
          act("Don't say it", () => turnlight.pull(phrase.key)),
          act("Fix", edit),
        ),
      );
    } else if (phrase.voice === "failed") {
      row.append(h("span", { class: "actions" }, act("Try again", () => turnlight.approve(phrase.key), "main")));
    } else if (phrase.voice === "speaking" || phrase.voice === "spoken") {
      row.append(h("span", { class: "actions" }, act("Take back", () => turnlight.pull(phrase.key)), act("Fix", edit)));
    }
    return row;
  };

  const render = (): void => {
    const { engine, voice } = turnlight;
    const look = turnlight.status !== "live" ? "off" : engine.held ? "held" : engine.phase;
    section.dataset.look = look;
    const [title, line] = headline(turnlight);
    if (status.textContent !== title) status.textContent = title;
    if (hint.textContent !== line) hint.textContent = line;
    const warn = turnlight.status === "live" ? turnlight.voiceProblem || (turnlight.engine.stalled ? STALLED : options.warning?.() || (turnlight.tooFewPictures ? tooFew(turnlight.pictureRate) : "")) : "";
    if (warning.textContent !== warn) warning.textContent = warn;

    const lit = Math.min(bars.length, Math.round(voice.level * 60));
    bars.forEach((bar, i) => bar.classList.toggle("on", i < lit));
    const heard = voice.current ?? "Nothing right now";
    if (hears.textContent !== heard) hears.textContent = heard;
    hears.classList.toggle("quiet", !voice.current);

    // Rebuild the list only when it changed, so a button never moves under a finger or loses focus.
    const past = engine.history.slice(-2).flatMap((t) => t.phrases);
    const now = engine.turn?.phrases ?? [];
    const state = JSON.stringify([past, now, engine.held, turnlight.settings.mode, editing]);
    if (state !== shown && !(editing && shown && list.querySelector("form"))) {
      shown = state;
      const stick = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
      const rows = now.map((p) => phraseRow(p, false));
      list.replaceChildren(...past.map((p) => phraseRow(p, true)), ...rows);
      // The phrase to decide on now must be in view, not the newest one.
      const turn = now.findIndex((p) => p.key === editing || p.voice === "waiting" || p.voice === "speaking");
      const spot = turn < 0 ? null : `${now[turn]?.key} ${editing}`;
      if (spot ? spot !== inView : stick) list.scrollTop = spot ? (rows[turn]?.offsetTop ?? 0) : list.scrollHeight;
      inView = spot;
    }

    const live = turnlight.status === "live";
    const key = JSON.stringify([turnlight.status, engine.held, turnlight.settings.mode, turnlight.settings.trigger, turnlight.signingByHand]);
    if (key !== controlsShown) {
      controlsShown = key;
      const focused = (root.activeElement as HTMLElement | null)?.dataset.id;
      const button = (id: string, label: string, run: () => void, kind = "", pressed?: boolean) =>
        h("button", { type: "button", "data-id": id, class: kind, onClick: run, "aria-pressed": pressed === undefined ? null : String(pressed) }, label);
      const asking = turnlight.settings.mode === "ask";
      controls.replaceChildren(
        ...[
          live &&
            turnlight.settings.trigger === "manual" &&
            button("sign", turnlight.signingByHand ? "I'm done signing" : "Start signing", () => turnlight.toggleSigning(), "main wide", turnlight.signingByHand),
          live && button("hold", "Hold the voice", () => turnlight.hold(!engine.held), "", engine.held),
          live && button("ask", "Ask me first", () => turnlight.setMode(asking ? "flow" : "ask"), "", asking),
          turnlight.status === "off"
            ? options.onStart && button("start", "Start Turnlight", options.onStart, "main wide")
            : options.onStop && button("stop", "Stop", options.onStop),
        ].filter((c): c is HTMLButtonElement => Boolean(c)),
      );
      if (focused) controls.querySelector<HTMLElement>(`[data-id="${focused}"]`)?.focus();
    }
  };

  render();
  const unsubscribe = turnlight.subscribe(render);
  return () => {
    unsubscribe();
    root.replaceChildren();
  };
}

function headline(t: Turnlight): [string, string] {
  if (t.status === "off") return ["Turnlight is off", t.detail || "Your camera is not being sent anywhere."];
  if (t.status === "connecting") return ["Connecting", "This takes a few seconds."];
  if (t.status === "waiting") return ["Almost ready", t.detail || "Waiting for a free place at Sign-Speak."];
  if (t.engine.held) return ["Voice on hold", "Keep signing. Press Hold the voice again to let it speak."];
  switch (t.engine.phase) {
    case "signing":
      return ["You have the floor", "Keep signing. Your words are on their way."];
    case "finishing":
      return ["Still your turn", "The meeting is waiting for your last words."];
    default:
      return ["Ready", t.settings.trigger === "manual" ? "Press Start signing, then sign." : "Look at the camera and sign."];
  }
}

function stateLabel(phrase: Phrase, held: boolean): string {
  switch (phrase.voice) {
    case "forming":
      return "Still reading";
    case "waiting":
      return held ? "On hold" : phrase.speakAt === null ? "Waiting for you" : "About to be said";
    case "speaking":
      return "Being said now";
    case "spoken":
      return phrase.original ? "Said, corrected" : "Said";
    case "pulled":
      return phrase.heard ? "Taken back" : "Not said";
    case "failed":
      return "Couldn't be said";
  }
}
