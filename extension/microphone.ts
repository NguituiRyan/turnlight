// Runs inside the meeting page, before the meeting's own code. When the meeting asks for a microphone, it gets one that
// Turnlight can speak through. While Turnlight is off, the real microphone passes straight through.

import { rms } from "../src/core/voice.ts";
import { bridge } from "./bridge.ts";

const link = bridge();
const context = new AudioContext();
const microphone = context.createGain();
const voice = context.createGain();
microphone.gain.value = link.power === "off" ? 1 : 0;
voice.gain.value = 0;
let voiceSource: MediaStreamAudioSourceNode | null = null;
let tracks: MediaStreamTrack[] = [];

const realGetUserMedia = MediaDevices.prototype.getUserMedia;
MediaDevices.prototype.getUserMedia = async function (constraints) {
  const stream = await realGetUserMedia.call(this, constraints);
  const [mic] = stream.getAudioTracks();
  return mic ? new MediaStream([...stream.getVideoTracks(), mixed(mic)]) : stream;
};

// Chrome may keep sound paused until the first click or key press. The meeting can ask for a microphone before that.
for (const type of ["pointerdown", "keydown"]) {
  addEventListener(type, () => context.state === "suspended" && void context.resume(), { capture: true });
}

/** A track carrying the real microphone and Turnlight's voice, that otherwise looks like the real one to the meeting. */
function mixed(mic: MediaStreamTrack): MediaStreamTrack {
  void context.resume();
  const output = context.createMediaStreamDestination();
  const source = context.createMediaStreamSource(new MediaStream([mic]));
  source.connect(microphone);
  microphone.connect(output);
  voice.connect(output);
  const track = output.stream.getAudioTracks()[0]!;
  /** Stopped by the meeting, or the microphone was unplugged. */
  const gone = () => {
    if (!tracks.includes(track)) return;
    tracks = tracks.filter((t) => t !== track);
    source.disconnect();
    voice.disconnect(output);
    follow(); // at once, so that what is being said can't reach the next meeting
  };
  Object.defineProperties(track, {
    label: { get: () => mic.label },
    getSettings: { value: () => mic.getSettings() },
    getCapabilities: { value: () => mic.getCapabilities() },
    getConstraints: { value: () => mic.getConstraints() },
    applyConstraints: { value: (c?: MediaTrackConstraints) => mic.applyConstraints(c) },
    stop: {
      value: () => {
        mic.stop();
        MediaStreamTrack.prototype.stop.call(track);
        gone();
      },
    },
    readyState: { get: () => mic.readyState },
    // The meeting may copy the track; a copy must carry the voice too, and stay muted if this one is.
    clone: {
      value: () => {
        const copy = mixed(mic.clone());
        copy.enabled = track.enabled;
        return copy;
      },
    },
  });
  mic.addEventListener("ended", () => {
    gone();
    track.dispatchEvent(new Event("ended"));
  });
  tracks.push(track);
  follow();
  return track;
}

// Listen to the others, so Turnlight knows when someone talks over the signer. Only the loudness is used, and only here.
const ears = context.createAnalyser();
ears.fftSize = 512;
const heard = new Float32Array(ears.fftSize);
let lastLoud = -Infinity;
const watched = new WeakSet<RTCPeerConnection>();
const realSetRemote = RTCPeerConnection.prototype.setRemoteDescription;
RTCPeerConnection.prototype.setRemoteDescription = function (this: RTCPeerConnection, ...args: [RTCSessionDescriptionInit]) {
  if (!watched.has(this)) {
    watched.add(this);
    this.addEventListener("track", ({ track }) => {
      if (track.kind === "audio") context.createMediaStreamSource(new MediaStream([track])).connect(ears);
    });
  }
  return (realSetRemote as (...a: [RTCSessionDescriptionInit]) => Promise<void>).apply(this, args);
} as typeof realSetRemote;

function followSwitch(): void {
  const on = link.power === "on";
  const at = context.currentTime;
  // "Silent" is silent, whatever the settings say.
  microphone.gain.setTargetAtTime(link.power === "off" || (on && link.ownMic) ? 1 : 0, at, 0.02);
  voice.gain.setTargetAtTime(on ? 1 : 0, at, 0.02);
  const stream = link.element.srcObject;
  if (on && stream instanceof MediaStream && voiceSource?.mediaStream.id !== stream.id) {
    voiceSource?.disconnect();
    voiceSource = context.createMediaStreamSource(stream);
    voiceSource.connect(voice);
  }
  if (on) void context.resume();
}
new MutationObserver(followSwitch).observe(link.element, { attributes: true, attributeFilter: ["data-power", "data-own-mic"] });

function follow(): void {
  const live = tracks.filter((t) => t.readyState === "live");
  link.ready = live.length > 0;
  link.muted = live.length > 0 && live.every((t) => !t.enabled);
}

setInterval(() => {
  follow();
  ears.getFloatTimeDomainData(heard);
  if (rms(heard) > 0.012) lastLoud = performance.now();
  link.others = performance.now() - lastLoud < 300;
}, 100);
