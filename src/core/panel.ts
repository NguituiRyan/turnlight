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
/** A second press this soon after the first is a slip. */
const SLIP_MS = 700;
const ENDING = "Turnlight pauses in less than a minute, to save credit. You can start it again.";
const STALLED = "IRIS 5 read nothing new for a while, so your turn has ended. That can be its fault, not yours. Lower your hands, then sign again.";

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
  const typed = h("input", { type: "text", "aria-label": "Type words for the voice to say", placeholder: "Or type what to say", maxlength: 600, autocomplete: "off" });
  const typing = h(
    "form",
    {
      class: "typing",
      onSubmit: (event: Event) => {
        event.preventDefault();
        if (turnlight.sayTyped(typed.value)) typed.value = ""; // while muted, the words stay
      },
    },
    typed,
    h("button", { type: "submit" }, "Say it"),
  );
  // Meeting apps have shortcuts on plain letters. What is typed here must stay here.
  for (const type of ["keydown", "keypress", "keyup"]) root.addEventListener(type, (e) => (e.target as HTMLElement).matches("input") && e.stopPropagation());
  const section = h(
    "section",
    { class: "panel", "aria-label": "Turnlight" },
    h("header", { class: "light" }, status, hint),
    warning,
    h("div", { class: "voice" }, h("span", { class: "label" }, "The meeting hears"), meter, hears),
    list,
    typing,
    controls,
  );
  root.replaceChildren(style, section);

  let editing: string | null = null;
  let editRow: HTMLElement | null = null; // kept while the signer types, so new phrases can appear around it
  let shown = "";
  let controlsShown = "";
  let inView: string | null = null;
  const pressedAt = new Map<string, number>();
  /** Hold and "Ask me first" keep the voice quieter. A double click, or a key held down, must not undo that. */
  const toggle = (id: string, on: boolean, set: (on: boolean) => void) => {
    const slip = on && performance.now() - (pressedAt.get(id) ?? -Infinity) < SLIP_MS;
    pressedAt.set(id, performance.now());
    if (!slip) set(!on);
  };

  const phraseRow = (phrase: Phrase, past: boolean): HTMLElement => {
    const act = (label: string, run: () => void, kind = "") => h("button", { type: "button", class: kind, onClick: run }, label);
    const row = h("li", { class: `phrase ${phrase.voice}${past ? " past" : ""}` });
    if (editing === phrase.key) {
      if (editRow) return editRow;
      editRow = row;
      // A saved run can only say sentences it has the sound for, so the box starts with what was really signed.
      const meant = phrase.doubt ? turnlight.saved?.signed?.[0]?.text : null;
      const input = h("input", { type: "text", value: meant ?? phrase.text, "aria-label": "What you meant", maxlength: 600, readonly: meant ? true : null });
      const share = h("input", { type: "checkbox" });
      const onHold = h("span", { class: "doubt", role: "status" }, "Your voice is on hold or muted. Let it speak first, then press this again.");
      onHold.hidden = true;
      const close = () => {
        editing = editRow = null;
        shown = "";
        turnlight.edit(null);
        render();
      };
      row.append(
        h(
          "form",
          {
            onSubmit: (event: Event) => {
              event.preventDefault();
              if (!input.value.trim()) return; // nothing to say instead, so the question stays open
              if (!turnlight.correct(phrase, input.value, share.checked)) {
                onHold.hidden = false; // what was typed stays
                return;
              }
              close();
            },
          },
          input,
          onHold,
          !turnlight.saved && h("label", { class: "share" }, share, "Also send this fix to Sign-Speak, to improve their model"),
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
    row.append(h("span", { class: "words" }, phrase.text), h("span", { class: "state" }, stateLabel(phrase, turnlight)));
    if (phrase.original && phrase.original !== phrase.text) row.append(h("span", { class: "was" }, `First read as: ${phrase.original}`));
    if (phrase.doubt !== null && phrase.voice === "waiting") {
      const why = phrase.doubt ? ["IRIS 5 read this two ways. A late draft was: ", h("q", {}, phrase.doubt)] : ["This was never finished, or it may belong to something you dropped. Should the meeting hear it?"];
      row.append(h("span", { class: "doubt" }, ...why));
    }
    const edit = () => {
      editing = phrase.key;
      editRow = null;
      shown = "";
      turnlight.edit(phrase.key); // the voice waits from this moment
      render();
    };
    // The meeting heard words that aren't taken back yet.
    const owed = phrase.voice === "pulled" && phrase.heard && (phrase.correction === null || phrase.correction === "failed");
    const free = turnlight.status === "live" && !turnlight.engine.quiet;
    if (owed) {
      if (turnlight.status === "live") row.append(h("span", { class: "actions" }, act("Take back", () => turnlight.pull(phrase.key), "main")));
    } else if (past) {
      const again = () => void turnlight.correct(phrase, phrase.text, false);
      if (phrase.voice === "spoken" && !turnlight.engine.quiet) row.append(h("span", { class: "actions" }, act("Change", edit)));
      if (phrase.voice === "failed" && free) row.append(h("span", { class: "actions" }, act("Try again", again)));
    } else if (phrase.voice === "waiting" || phrase.voice === "failed") {
      const yes = phrase.voice === "failed" ? "Try again" : phrase.speakAt === null && !turnlight.engine.quiet ? "Say it" : "";
      row.append(
        h(
          "span",
          { class: "actions" },
          yes && act(yes, () => turnlight.approve(phrase.key), "main"),
          act(phrase.heard ? "Take back" : "Don't say it", () => turnlight.pull(phrase.key)),
          act("Fix", edit),
        ),
      );
    } else if ((phrase.voice === "speaking" || phrase.voice === "spoken") && !turnlight.engine.quiet) {
      row.append(h("span", { class: "actions" }, act(phrase.heard ? "Take back" : "Don't say it", () => turnlight.pull(phrase.key)), act("Fix", edit)));
    }
    return row;
  };

  const render = (): void => {
    const { engine, voice } = turnlight;
    section.dataset.look = turnlight.look;
    const [title, line] = headline(turnlight);
    if (status.textContent !== title) status.textContent = title;
    if (hint.textContent !== line) hint.textContent = line;
    const warn = turnlight.status === "live" ? turnlight.voiceProblem || (turnlight.engine.stalled ? STALLED : options.warning?.() || (turnlight.tooFewPictures ? tooFew(turnlight.pictureRate) : turnlight.secondsLeft < 60 ? ENDING : "")) : "";
    if (warning.textContent !== warn) warning.textContent = warn;

    const lit = Math.min(bars.length, Math.round(voice.level * 60));
    bars.forEach((bar, i) => bar.classList.toggle("on", i < lit));
    const heard = voice.current ?? "Nothing right now";
    if (hears.textContent !== heard) hears.textContent = heard;
    hears.classList.toggle("quiet", !voice.current);

    // Rebuild the list only when it changed, so a button never moves under a finger or loses focus.
    // The last two turns, and the phrase being changed for as long as that takes.
    const past = engine.history.flatMap((t, i, all) => t.phrases.filter((p) => i >= all.length - 2 || p.key === editing));
    const now = engine.turn?.phrases ?? [];
    const state = JSON.stringify([past, now, engine.held, engine.muted, turnlight.settings.mode, editing]);
    if (state !== shown) {
      shown = state;
      const input = root.activeElement instanceof HTMLInputElement && editRow?.contains(root.activeElement) ? root.activeElement : null;
      const cursor = input?.type === "text" ? ([input.selectionStart, input.selectionEnd] as const) : null;
      const stick = list.scrollHeight - list.scrollTop - list.clientHeight < 60;
      const rows = now.map((p) => phraseRow(p, false));
      list.replaceChildren(...past.map((p) => phraseRow(p, true)), ...rows);
      // The phrase to decide on now must be in view, not the newest one.
      const turn = now.findIndex((p) => p.key === editing || p === engine.asking || p.voice === "waiting" || p.voice === "speaking");
      const spot = turn < 0 ? null : `${now[turn]?.key} ${editing}`;
      if (spot ? spot !== inView : stick) list.scrollTop = spot ? (rows[turn]?.offsetTop ?? 0) : list.scrollHeight;
      inView = spot;
      if (input) {
        input.focus({ preventScroll: true }); // moving the row in the page takes the focus away
        if (cursor) input.setSelectionRange(...cursor);
      }
    }

    const live = turnlight.status === "live";
    // One box for words at a time. A saved run has no voice for new ones.
    typing.hidden = !live || Boolean(turnlight.saved) || editing !== null;
    const turn = live && engine.phase !== "idle";
    const key = JSON.stringify([turnlight.status, engine.held, turn, turnlight.settings.mode, turnlight.settings.trigger, turnlight.signingByHand]);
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
          live && button("hold", engine.held ? "Let it speak" : "Hold the voice (Esc)", () => toggle("hold", engine.held, (on) => turnlight.hold(on))),
          turn && engine.held && button("drop", "Not for the meeting", () => turnlight.drop()),
          turn && !engine.held && button("wait", "Ask them to wait", () => turnlight.askToWait()),
          live && button("ask", "Ask me first", () => toggle("ask", asking, (on) => turnlight.setMode(on ? "ask" : "flow")), "", asking),
          turnlight.status === "off"
            ? options.onStart && button("start", "Start Turnlight", options.onStart, "main wide")
            : options.onStop && button("stop", "Stop", options.onStop),
        ].filter((c): c is HTMLButtonElement => Boolean(c)),
      );
      if (focused) controls.querySelector<HTMLElement>(`[data-id="${focused}"]`)?.focus();
    }
  };

  // One big key, for when both hands are signing. It only ever makes the voice silent.
  const silence = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || turnlight.status !== "live") return;
    pressedAt.set("hold", performance.now());
    turnlight.hold(true);
  };
  document.addEventListener("keydown", silence, { capture: true });

  render();
  const unsubscribe = turnlight.subscribe(render);
  return () => {
    unsubscribe();
    document.removeEventListener("keydown", silence, { capture: true });
    root.replaceChildren();
  };
}

function headline(t: Turnlight): [string, string] {
  if (t.status === "off") return ["Turnlight is off", t.detail || "Your camera is not being sent anywhere."];
  if (t.status === "connecting") return ["Connecting", "This takes a few seconds."];
  if (t.status === "waiting") return ["Almost ready", t.detail || "Waiting for a free place at Sign-Speak."];
  if (t.engine.muted) return ["Muted in your meeting", "Nobody can hear Turnlight. Your phrases wait until you unmute."];
  if (t.engine.held) return ["Voice on hold", "Your signing isn't said, not even that you are signing. Press \"Let it speak\" when you want to be heard again."];
  if (t.engine.dropped) return ["Not for the meeting", `Nothing of this turn is said.${t.engine.phase === "signing" ? " Lower your hands, then sign again for the meeting." : ""}`];
  if (t.engine.editing) return ["Fixing a phrase", "Nothing else is said until you send it or cancel."];
  const next = t.engine.asking;
  if (next?.voice === "failed") return ["Waiting for you", "A part couldn't be said, so the rest waits. Try it again, or don't say it."];
  if (next) return ["Waiting for your yes", next.doubt !== null ? "This may have been read wrong. Is it what you signed?" : "Nothing more is said until you choose."];
  switch (t.engine.phase) {
    case "signing":
      return ["You have the floor", "Keep signing. Your words are on their way."];
    case "finishing":
      return ["Still your turn", "The meeting is waiting for your last words."];
    default:
      return ["Ready", t.settings.trigger === "manual" ? "Press Start signing, then sign." : "Look at the camera and sign."];
  }
}

function stateLabel(phrase: Phrase, { engine }: Turnlight): string {
  switch (phrase.voice) {
    case "forming":
      return "Still reading";
    case "waiting":
      if (engine.held || engine.muted) return "On hold";
      if (phrase.speakAt === null) return "Waiting for you";
      // Phrases are said in order, so an approved one can still be behind one that isn't.
      return engine.asking ? "After the one above" : "About to be said";
    case "speaking":
      return phrase.heard ? "Being said now" : "About to be said";
    case "spoken":
      return phrase.original ? "Said, corrected" : "Said";
    case "pulled":
      if (!phrase.heard) return "Not said";
      if (phrase.correction === null) return "Cut off: part was heard";
      return { waiting: "Taken back after the hold", saying: "Taking it back", said: "Taken back", failed: "The correction wasn't heard" }[phrase.correction];
    case "failed":
      return phrase.heard ? "Cut off: part was heard" : "Couldn't be said";
  }
}
