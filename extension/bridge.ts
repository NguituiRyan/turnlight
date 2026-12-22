// A page's own scripts and an add-on's scripts can't share variables, but both can see the same element.
// Turnlight's voice crosses over as the `srcObject` of one hidden <audio> element; everything else is attributes on it.

export const BRIDGE_ID = "turnlight-bridge";
/** In the tab's own storage while the signer's microphone is not to be live, so that a reload doesn't bring it back. */
const KEPT = "turnlight-silent";

function kept(): boolean {
  try {
    return sessionStorage.getItem(KEPT) !== null;
  } catch {
    return false; // storage is switched off
  }
}

function keep(silent: boolean): void {
  try {
    if (silent) sessionStorage.setItem(KEPT, "1");
    else sessionStorage.removeItem(KEPT);
  } catch {}
}

export interface Bridge {
  element: HTMLAudioElement;
  /**
   * Set by the add-on. "on": Turnlight's voice replaces the real microphone. "off": the real microphone passes through.
   * "silent": neither. Turnlight has stopped, or the page was reloaded, and a signer must never be live without having chosen it.
   */
  power: "on" | "silent" | "off";
  /** Set by the add-on: keep the signer's own microphone in the mix. */
  ownMic: boolean;
  /** Set by the page side: the meeting has asked for a microphone and got ours. */
  ready: boolean;
  /** Set by the page side: the meeting has muted the microphone. */
  muted: boolean;
  /** Set by the page side: someone else is talking. */
  others: boolean;
}

export function bridge(): Bridge {
  let element = document.getElementById(BRIDGE_ID) as HTMLAudioElement | null;
  if (!element) {
    element = document.createElement("audio");
    element.id = BRIDGE_ID;
    element.hidden = true;
    element.dataset.power = kept() ? "silent" : "off";
    document.documentElement.append(element);
  }
  const el = element;
  const flag = (name: string) => ({
    get: () => el.dataset[name] === "1",
    set: (value: boolean) => {
      const next = value ? "1" : "0";
      if (el.dataset[name] !== next) el.dataset[name] = next;
    },
  });
  return Object.defineProperties({ element: el } as Bridge, {
    power: {
      get: () => el.dataset.power,
      set: (v: Bridge["power"]) => {
        keep(v !== "off");
        el.dataset.power = v;
      },
    },
    ownMic: flag("ownMic"),
    ready: flag("ready"),
    muted: flag("muted"),
    others: flag("others"),
  });
}
