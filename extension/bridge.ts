// A page's own scripts and an add-on's scripts can't share variables, but both can see the same element.
// Turnlight's voice crosses over as the `srcObject` of one hidden <audio> element; everything else is attributes on it.

export const BRIDGE_ID = "turnlight-bridge";

export interface Bridge {
  element: HTMLAudioElement;
  /**
   * Set by the add-on. "on": Turnlight's voice replaces the real microphone. "off": the real microphone passes through.
   * "silent": neither. Turnlight stopped by itself, and a signer must never be live without knowing it.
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
    power: { get: () => el.dataset.power ?? "off", set: (v: string) => (el.dataset.power = v) },
    ownMic: flag("ownMic"),
    ready: flag("ready"),
    muted: flag("muted"),
    others: flag("others"),
  });
}
