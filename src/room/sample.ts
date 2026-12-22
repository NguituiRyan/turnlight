// The sample signer: a camera made from Sign-Speak's own signing avatar, so anyone can try Turnlight without signing.
// `npm run samples` makes the clips. Until then a plain card stands in, and it says so.

import { sampleLines } from "../core/script.ts";

export interface SampleManifest {
  /** "sign-speak" only when the clips came from the real API. */
  source: "sign-speak" | "none";
  avatar?: string;
  /** The avatar with its hands low, shown between clips. Clips can start and end with the hands up, which counts as signing. */
  rest?: string;
  clips: { id: string; file: string }[];
}

const FADE_MS = 250;

export class SampleCamera {
  readonly canvas = document.createElement("canvas");
  readonly stream: MediaStream;
  manifest: SampleManifest = { source: "none", clips: [] };
  signing: string | null = null;

  private readonly draw: CanvasRenderingContext2D;
  private readonly videos = new Map<string, HTMLVideoElement>();
  private rest: HTMLImageElement | null = null;
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly last = Object.assign(document.createElement("canvas"), { width: 640, height: 480 });
  private fadeFrom = -Infinity;
  private frame = 0;

  constructor() {
    this.canvas.width = 640;
    this.canvas.height = 480;
    this.draw = this.canvas.getContext("2d")!;
    this.paint();
    this.stream = this.canvas.captureStream(30);
    this.timer = setInterval(() => this.paint(), 33);
  }

  async load(): Promise<void> {
    const manifest = (await fetch("/samples/manifest.json")
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)) as SampleManifest | null;
    if (manifest?.source !== "sign-speak") return;
    await Promise.all(manifest.clips.map(({ id, file }) => this.add(id, `/samples/${file}`)));
    if (manifest.rest) {
      const rest = Object.assign(new Image(), { src: `/samples/${manifest.rest}` });
      await rest.decode();
      this.rest = rest;
    }
    this.manifest = manifest;
  }

  async add(id: string, src: string): Promise<void> {
    if (this.videos.has(id)) return;
    const video = Object.assign(document.createElement("video"), { src, muted: true, playsInline: true, preload: "auto" });
    await new Promise((resolve, reject) => {
      video.onloadeddata = resolve;
      video.onerror = reject;
    });
    this.videos.set(id, video);
  }

  /** Sign one sample line. Resolves when the hands stop. */
  async play(id: string): Promise<void> {
    const video = this.videos.get(id);
    if (video) {
      video.currentTime = 0;
      await video.play();
      this.signing = id;
      this.fade();
      await new Promise<void>((resolve) => {
        video.onended = () => resolve();
      });
      this.signing = null;
      this.fade();
    } else {
      this.signing = id;
      const seconds = sampleLines.find((l) => l.id === id)?.mock.at(-1)?.end ?? 4;
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    }
    this.signing = null;
  }

  /** Blend from the picture shown now into the next one. */
  private fade(): void {
    this.last.getContext("2d")!.drawImage(this.canvas, 0, 0);
    this.fadeFrom = performance.now();
  }

  close(): void {
    clearInterval(this.timer);
    for (const track of this.stream.getTracks()) track.stop();
  }

  private paint(): void {
    const { draw: g, canvas } = this;
    this.frame += 1;
    const video = this.videos.get(this.signing ?? "");
    const picture = video ?? this.rest;
    if (picture) {
      const [pw, ph] = picture instanceof HTMLVideoElement ? [picture.videoWidth, picture.videoHeight] : [picture.naturalWidth, picture.naturalHeight];
      const scale = Math.max(canvas.width / pw, canvas.height / ph);
      const w = pw * scale;
      const h = ph * scale;
      g.drawImage(picture, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
      const left = 1 - (performance.now() - this.fadeFrom) / FADE_MS;
      if (left > 0) {
        g.globalAlpha = left;
        g.drawImage(this.last, 0, 0);
        g.globalAlpha = 1;
      }
      return;
    }
    g.fillStyle = "#2b3a4a";
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = "#ffffff";
    g.textAlign = "center";
    g.font = "700 34px sans-serif";
    g.fillText(this.signing ? "Placeholder: signing" : "Placeholder signer", canvas.width / 2, 210);
    g.font = "400 22px sans-serif";
    g.fillText("The avatar clip isn't made yet.", canvas.width / 2, 252);
    g.fillText("No real signing is shown or read here.", canvas.width / 2, 284);
    // A moving bar, so the video track always carries changing frames.
    g.fillStyle = this.signing ? "#ffb81c" : "#51606f";
    g.fillRect(((this.frame * 5) % (canvas.width + 160)) - 160, 400, 160, 8);
  }
}
