import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { mountPanel } from "../core/panel.ts";
import type { Recording } from "../core/recording.ts";
import type { Turnlight } from "../core/turnlight.ts";
import type { Person, PracticeMeeting } from "./meeting.ts";
import { usePractice, type Camera, type Outcome, type Told } from "./usePractice.ts";

const REPO = "https://github.com/NguituiRyan/turnlight";

export function App() {
  return (
    <div className="mx-auto max-w-[1240px] px-4 sm:px-6">
      <header className="flex items-center justify-between gap-4 py-4">
        <span className="flex items-center gap-2.5 text-xl font-bold">
          <img src="/icon.svg" alt="" className="size-8" /> Turnlight
        </span>
        <nav className="flex gap-5 text-base">
          <a href="#real">Use it in a real meeting</a>
          <a href={REPO} className="hidden sm:inline">Source code</a>
        </nav>
      </header>
      <main>
        <section className="grid gap-x-12 gap-y-4 pt-6 pb-8 lg:grid-cols-[1.15fr_1fr] lg:items-end lg:pt-10">
          <h1 className="text-[clamp(2.3rem,5.6vw,4.1rem)] leading-[1.02] font-extrabold tracking-[-0.025em] text-balance">
            When you sign, the meeting turns to you.
          </h1>
          <p className="max-w-[34em] text-[1.15rem] text-pretty">
            Meeting apps give the floor to whoever makes sound. If you sign, your tile stays dark and people talk over you. Turnlight reads your
            American Sign Language and speaks through your meeting microphone, so your tile lights up and people hear that it is your turn.
          </p>
        </section>
        <Practice />
        <Order />
        <RealMeeting />
        <Limits />
      </main>
      <footer className="mt-14 flex flex-wrap justify-between gap-x-8 gap-y-2 border-t border-line py-6 text-base text-soft">
        <p>
          Reading and speech by the <a href="https://www.sign-speak.com/">Sign-Speak</a> API with IRIS 5. Turnlight is an independent project.
        </p>
        <p>
          <a href="https://rytrix.co.ke" target="_blank" rel="noopener">
            Built by Rytrix
          </a>
        </p>
      </footer>
    </div>
  );
}

function Practice() {
  const p = usePractice();
  const [camera, setCamera] = useState<Camera>("sample");
  const [mode, setMode] = useState<"idle" | "mock" | "live" | "off">("idle");
  const [codeNeeded, setCodeNeeded] = useState(false);
  const { settings, change, room, running, outcome, error, recording, mistake } = p;
  const saved = running === "with" || outcome === "heard" ? (room?.turnlight.saved ?? null) : null;
  // Someone who came without a code can still see a real run at once.
  const savedFirst = Boolean(recording) && camera === "sample" && (mode === "off" || (mode === "live" && codeNeeded && !settings.code));
  const watch = (run: Recording | null) => {
    setCamera("sample");
    void p.start("with", "sample", run);
  };
  const stage = useRef<HTMLDivElement>(null);
  const alert = useRef<HTMLDivElement>(null);

  // On a phone the meeting starts below the fold: bring the tiles into view so the light can be seen moving.
  useEffect(() => {
    if (running) stage.current?.scrollIntoView({ block: "start" });
  }, [running]);

  // By then the page has scrolled past the place where a problem is explained.
  useEffect(() => {
    if (error) alert.current?.scrollIntoView({ block: "center" });
  }, [error]);

  useEffect(() => {
    fetch("/api/status")
      .then((r) => r.json())
      .then((s: { mode: "mock" | "live" | "off"; codeNeeded: boolean }) => {
        setMode(s.mode);
        setCodeNeeded(s.codeNeeded);
      })
      .catch(() => setMode("off"));
  }, []);

  return (
    <section aria-labelledby="practice" className="rounded-2xl border border-line bg-paper p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-x-10 gap-y-4">
        <div className="max-w-[38em]">
          <h2 id="practice" className="text-2xl font-bold">Try it: a practice meeting</h2>
          <p className="mt-1">
            Ben and Chloe (recorded voices) are about to move the open day, because they think the posters are late. You know the posters came this morning.
            Run it both ways.
          </p>
        </div>
        <div className="flex w-full flex-wrap gap-3 sm:w-auto">
          {running ? (
            <Press onClick={p.stop}>Stop the meeting</Press>
          ) : (
            <>
              <Press onClick={() => void p.start("without", camera)}>Without Turnlight</Press>
              <Press main={!savedFirst} onClick={() => void p.start("with", camera)}>
                {camera === "mine" ? "Agree and start with Turnlight" : "With Turnlight"}
              </Press>
            </>
          )}
        </div>
      </div>
      {recording && !running && <SavedRun recording={recording} onWatch={() => watch(recording)} main={savedFirst} />}
      {mistake && !running && (
        <Watch title="Watch it catch a mistake" onWatch={() => watch(mistake)}>
          Another run from that day. IRIS 5 lost a "not", and you decide what the meeting hears.
        </Watch>
      )}

      {mode === "mock" && (
        <Note>
          <strong>Test mode.</strong> This copy has no Sign-Speak key, so nothing is read from the camera. The signed phrases below are scripted by a stand-in
          for the API.
        </Note>
      )}
      {mode === "off" && (
        <Note>
          <strong>Not connected.</strong> This copy can't reach Sign-Speak, so signing can't be read live. You can still run the meeting without Turnlight.
          {recording && !running && " Or watch the saved run."}
        </Note>
      )}
      <div ref={alert}>
        {error && (
          <Note alert>
            {error} {recording && "You can still watch the saved run, with the button above."}
          </Note>
        )}
      </div>
      {running === "with" && room?.turnlight.status === "waiting" && recording && (
        <Note>
          <strong>Turnlight is full at the moment.</strong> Two people can use it at once. While you wait, you can watch a run that was saved.
          <SavedRun recording={recording} onWatch={() => watch(recording)} />
        </Note>
      )}
      {saved && (
        <Note>
          <strong>{saved.source === "mock" ? "Scripted test recording." : `Saved run from ${day(saved.when)}.`}</strong>{" "}
          {saved.source === "mock"
            ? "Nothing here was read by the real API."
            : saved.signed
              ? `IRIS 5 read the signing that day, not now. Sam signs: "${saved.signed[0]?.text}" In the real run the wrong sentence was spoken. Turnlight now compares IRIS 5's late drafts with its final words, and asks you.`
              : "IRIS 5 read the signing that day, not now. The phrases came as you see them. The buttons work; only new words can't be spoken."}
        </Note>
      )}

      <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_390px] lg:grid-rows-[auto_1fr] lg:gap-x-5">
        <div ref={stage} className="min-w-0 scroll-mt-3 lg:col-start-1">
          <Tiles meeting={room?.meeting ?? null} stream={p.stream} name={settings.name} camera={camera} />
          <Result outcome={outcome} camera={camera} turnlight={room?.turnlight ?? null} mock={mode === "mock"} told={p.told} />
        </div>
        {/* On a phone the captions come right under the tiles, so both are in view with the top of the panel. */}
        <Captions meeting={room?.meeting ?? null} name={settings.name} running={running} />
        <div className="flex min-w-0 flex-col gap-4 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          {running === "with" && room ? <Panel turnlight={room.turnlight} /> : null}
          {!running && (
            <Setup camera={camera} setCamera={setCamera} settings={settings} change={change} codeNeeded={codeNeeded} />
          )}
          {running === "without" && (
            <p className="rounded-xl bg-ground p-5">
              Turnlight is off. Your microphone is silent while you sign, so the meeting has no reason to look at you. Watch where the light goes.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function Setup({
  camera,
  setCamera,
  settings,
  change,
  codeNeeded,
}: {
  camera: Camera;
  setCamera: (c: Camera) => void;
  settings: ReturnType<typeof usePractice>["settings"];
  change: ReturnType<typeof usePractice>["change"];
  codeNeeded: boolean;
}) {
  return (
    <div className="grid gap-5 rounded-xl bg-ground p-5">
      <Choice
        label="Who signs?"
        value={camera}
        onChange={setCamera}
        options={[
          ["sample", "Sample signer", "Sign-Speak's signing avatar plays your part"],
          ["mine", "Me", "Uses your camera"],
        ]}
      />
      {camera === "mine" && (
        <p className="text-base">
          Your camera video goes to Sign-Speak to be read. <a href="https://www.sign-speak.com/legal/customer">Their terms</a> let them keep it for good and
          use it to improve their models. Your microphone is not used. You must be 13 or over.
        </p>
      )}
      <label className="grid gap-1.5 font-semibold">
        Name the meeting hears
        <input
          className="min-h-11 rounded-lg border-[1.5px] border-[#8495a3] bg-paper px-3 font-normal"
          value={settings.name}
          maxLength={40}
          onChange={(e) => change({ name: e.target.value })}
        />
      </label>
      <Choice
        label="When should it speak?"
        value={settings.mode}
        onChange={(mode) => change({ mode })}
        options={[
          ["flow", "As I sign", "You get a moment to stop each phrase"],
          ["ask", "Ask me first", "Each phrase waits until you press Say it"],
        ]}
      />
      <details>
        <summary className="cursor-pointer py-1 font-semibold">More settings</summary>
        <div className="mt-3 grid gap-5">
          <Choice
            label="Voice (Sign-Speak offers these two)"
            value={settings.voice}
            onChange={(voice) => change({ voice })}
            options={[
              ["default-female", "Female", ""],
              ["default-male", "Male", ""],
            ]}
          />
          <Choice
            label="Time to stop a phrase"
            value={String(settings.pause)}
            onChange={(pause) => change({ pause: Number(pause) })}
            options={[
              ["1200", "Time to read it", "A longer phrase waits longer"],
              ["4000", "3 seconds more", "Time to put your hands down first"],
            ]}
          />
          <Choice
            label="Starting and stopping"
            value={settings.trigger}
            onChange={(trigger) => change({ trigger })}
            options={[
              ["hands-free", "Hands-free", "It notices when you sign"],
              ["manual", "With a button", "You say when you start and stop"],
            ]}
          />
          <Choice
            label="Reading"
            value={settings.pace}
            onChange={(pace) => change({ pace })}
            options={[
              ["careful", "More careful", "Reads more before it speaks (IRIS 5 View)"],
              ["faster", "Faster", "Speaks sooner, a little less accurate (IRIS 5 Glance)"],
            ]}
          />
        </div>
      </details>
      {codeNeeded && (
        <label className="grid gap-1.5 font-semibold">
          Access code
          <input
            className="min-h-11 rounded-lg border-[1.5px] border-[#8495a3] bg-paper px-3 font-normal"
            value={settings.code}
            autoComplete="off"
            onChange={(e) => change({ code: e.target.value })}
          />
        </label>
      )}
    </div>
  );
}

function Choice<T extends string>({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: [T, string, string][];
}) {
  return (
    <fieldset>
      <legend className="mb-1.5 font-semibold">{label}</legend>
      <div className="grid grid-cols-2 gap-2">
        {options.map(([option, title, note]) => (
          <label
            key={option}
            className="flex min-h-11 cursor-pointer flex-col justify-center rounded-lg border-[1.5px] border-[#8495a3] bg-paper px-3 py-2 leading-snug has-checked:border-ink has-checked:bg-ink has-checked:text-white has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-[#1b6fd1]"
          >
            <input type="radio" className="sr-only" name={label} checked={value === option} onChange={() => onChange(option)} />
            <span className="font-semibold">{title}</span>
            {note && <span className="text-[0.95rem] opacity-85">{note}</span>}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Tiles({ meeting, stream, name, camera }: { meeting: PracticeMeeting | null; stream: MediaStream | null; name: string; camera: Camera }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (video.current) video.current.srcObject = stream;
  }, [stream]);
  const active = meeting?.active ?? null;
  const you = name.trim() || "You";
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-[1fr_30%] sm:grid-rows-2">
      <Tile person="You" active={active} label={camera === "sample" ? `${you} (avatar)` : `${you} (you)`} wide>
        <video ref={video} autoPlay muted playsInline className={`size-full object-cover ${stream ? "" : "invisible"} ${camera === "mine" ? "-scale-x-100" : ""}`} />
        {!stream && camera === "sample" && <img src="/samples/rest.jpg" alt="" className="absolute inset-0 size-full object-cover" />}
        {!stream && camera === "mine" && <p className="absolute inset-0 grid place-items-center p-6 text-center text-white">Your camera is off until you start.</p>}
      </Tile>
      <Tile person="Ben" active={active} label="Ben">
        <Initial letter="B" className="bg-[#6b4f8a]" />
      </Tile>
      <Tile person="Chloe" active={active} label="Chloe">
        <Initial letter="C" className="bg-[#2f6d8f]" />
      </Tile>
    </div>
  );
}

function Tile({ person, active, label, wide, children }: { person: Person; active: Person | null; label: string; wide?: boolean; children: ReactNode }) {
  const lit = active === person;
  return (
    <figure
      data-active={lit}
      data-person={person}
      className={`tile relative overflow-hidden rounded-xl bg-[#253242] ${
        // 4:3 like the camera picture, so no hand is cut off
        wide ? "col-span-2 aspect-[4/3] sm:col-span-1 sm:row-span-2" : "aspect-[2/1] sm:aspect-auto"
      }`}
    >
      {children}
      <figcaption className="absolute inset-x-0 bottom-0 flex flex-wrap items-center gap-x-3 gap-y-1 p-2.5 text-[0.95rem] leading-tight text-white">
        <span className="rounded bg-black/70 px-2 py-1">{label}</span>
        {lit && <span className="rounded bg-light px-2 py-1 font-bold text-ink">Has the floor</span>}
      </figcaption>
    </figure>
  );
}

function Initial({ letter, className }: { letter: string; className: string }) {
  return (
    <div className="grid size-full place-items-center max-sm:place-items-start max-sm:justify-items-end max-sm:p-2.5 sm:pb-4" aria-hidden="true">
      <span className={`grid size-10 place-items-center rounded-full text-xl font-bold text-white sm:size-20 sm:text-3xl ${className}`}>{letter}</span>
    </div>
  );
}

function Captions({ meeting, name, running }: { meeting: PracticeMeeting | null; name: string; running: "with" | "without" | null }) {
  const box = useRef<HTMLOListElement>(null);
  const captions = meeting?.captions ?? [];
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [captions.length]);
  const you = name.trim() || "You";
  return (
    <div className={`min-w-0 self-start rounded-xl bg-ground p-4 lg:col-start-1 ${captions.length || running ? "" : "max-lg:hidden"}`}>
      <h3 className="text-base font-semibold text-soft">Captions</h3>
      <ol ref={box} className="mt-1 h-26 overflow-y-auto lg:h-32">
        {captions.length === 0 && <li className="text-soft">Captions appear here, so you can follow without sound.</li>}
        {captions.map((c, i) =>
          c.signed ? (
            <li key={i} className="py-0.5 text-soft italic">
              {you} signs, without a sound: {c.text}
            </li>
          ) : (
            <li key={i} className="py-0.5">
              <strong>{c.who === "You" ? `${you}, by Turnlight` : c.who}:</strong> {c.text}
            </li>
          ),
        )}
      </ol>
    </div>
  );
}

function Result({ outcome, camera, turnlight, mock, told }: { outcome: Outcome; camera: Camera; turnlight: Turnlight | null; mock: boolean; told: Told[] }) {
  if (!outcome) return null;
  const seconds = (ms: number | null) => (ms === null ? null : `${(ms / 1000).toFixed(1)} s`);
  const first = turnlight?.timings[0];
  return (
    <div role="status" className="mt-3 rounded-xl border-2 border-ink p-4">
      {outcome === "missed" && (
        <p>
          <strong className="text-lg">The open day moved to March.</strong>{" "}
          {camera === "sample" ? "The answer was signed during the meeting, and the light never went there." : "Your tile never lit up."} Now run it with Turnlight.
        </p>
      )}
      {outcome === "nobody" && (
        <p>
          <strong className="text-lg">No signing was noticed.</strong>{" "}
          {camera === "mine" ? "Try again with your hands and face in view, or choose" : "Try again, or choose"} "With a button" under More settings.
        </p>
      )}
      {outcome === "held" && (
        <p>
          <strong className="text-lg">The voice was on hold.</strong> So the meeting heard nothing, and it went on without {turnlight?.settings.name.trim() || "you"}.
          Start again, and press "Hold the voice" once more when you want to be heard.
        </p>
      )}
      {outcome === "unclear" && (
        <p>
          <strong className="text-lg">The light moved, but the words came out wrong.</strong> The meeting stopped and listened, and still didn't get the answer. In a
          real meeting you would see the wrong words first: press Fix, or choose "Ask me first".
        </p>
      )}
      {outcome === "mine" && (
        <p>
          <strong className="text-lg">The light moved to you. Did the meeting hear what you signed?</strong> If not, press Take back or Fix beside the phrase. A fix can
          also go to Sign-Speak, if you tick the box. You can keep signing, or stop the meeting.
        </p>
      )}
      {outcome === "heard" && (
        <>
          <p>
            <strong className="text-lg">The open day stays in February.</strong> The light moved, and the answer was heard. Ben and Chloe are recordings. Chloe is
            scripted to go on talking once, and they stop when the light has been on {turnlight?.settings.name.trim() || "you"} for a moment.
          </p>
          {first && !turnlight?.saved && (
            <p className="mt-2">
              In this run, the meeting heard the announcement {seconds(first.floorMs)} after signing was noticed
              {first.firstPhraseMs !== null && <>, and the first translated phrase after {seconds(first.firstPhraseMs)}</>}.
              {mock && " Test mode: the signing events were scripted, so these times say nothing about the real API."}
            </p>
          )}
        </>
      )}
      {told.length > 0 && (
        <dl className="mt-3 grid gap-x-3 gap-y-1 border-t border-line pt-3 text-base sm:grid-cols-[auto_1fr]" data-testid="told">
          {told.map(({ signed, heard }, i) => (
            <Fragment key={i}>
              <dt className={`font-semibold ${i ? "mt-2" : ""}`}>The avatar was given</dt>
              <dd className={i ? "sm:mt-2" : ""}>{signed}</dd>
              <dt className="font-semibold">The meeting heard</dt>
              <dd>{heard || "(nothing)"}</dd>
            </Fragment>
          ))}
        </dl>
      )}
    </div>
  );
}

const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });

function SavedRun({ recording, onWatch, main }: { recording: Recording; onWatch: () => void; main?: boolean }) {
  return (
    <Watch title="Watch a saved run" onWatch={onWatch} main={main}>
      The same meeting, as {recording.source === "mock" ? "scripted for tests" : `IRIS 5 read it on ${day(recording.when)}`}. No code, camera or sound needed.
    </Watch>
  );
}

function Watch({ title, onWatch, main, children }: { title: string; onWatch: () => void; main?: boolean; children: ReactNode }) {
  return (
    <span className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
      <button type="button" onClick={onWatch} className={`min-h-12 cursor-pointer rounded-lg border-[1.5px] px-5 py-2.5 font-bold ${main ? "border-deep bg-deep text-white hover:bg-[#0b474d]" : "border-[#8495a3] bg-paper text-ink hover:bg-ground"}`}>
        {title}
      </button>
      <span>{children}</span>
    </span>
  );
}

function Panel({ turnlight }: { turnlight: Turnlight }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => mountPanel(host.current!, turnlight), [turnlight]);
  return <div ref={host} className="h-[580px]" data-testid="panel" />;
}

function Order() {
  const steps: [string, string, string][] = [
    ["In the first seconds", "The meeting hears your name", "Turnlight says \u201cSam is signing\u201d into your microphone before any words are read. That sound is what moves the light."],
    ["As the words are ready", "Your phrases are spoken one by one", "IRIS 5 writes drafts, then locks the words: sometimes while you are still signing, often just after. Turnlight only speaks locked words. If a late draft said something else about a \u201cnot\u201d, a day or a number, it shows you both and asks first."],
    ["When your hands stop", "Your turn is held", "Reading takes longer than signing. In our saved run the first words were ready 6.5 seconds after the signing was noticed, and then you get time to read them. If someone talks into that gap, Turnlight asks them to wait, up to twice in a turn. With \u201cAsk me first\u201d you press a button for it."],
    ["When you are done", "Two soft notes", "The meeting knows the floor is open again."],
  ];
  return (
    <section aria-labelledby="order" className="pt-16">
      <h2 id="order" className="text-3xl font-bold tracking-tight">What happens when you sign</h2>
      <dl className="mt-6 divide-y divide-line border-y border-line">
        {steps.map(([when, title, text]) => (
          <div key={when} className="grid gap-x-10 gap-y-1 py-5 md:grid-cols-[13rem_1fr]">
            <dt className="text-soft">{when}</dt>
            <dd>
              <strong className="text-[1.2rem]">{title}</strong>
              <p className="mt-1 max-w-[44em]">{text}</p>
            </dd>
          </div>
        ))}
      </dl>
      <p className="mt-6 max-w-[44em]">
        <strong>You decide what is said in your name.</strong> Each phrase waits a moment, and you can stop it. If the meeting already heard a wrong one, press
        Take back or Fix, and Turnlight corrects it out loud. Or choose "Ask me first": then none of your words are said without your yes, and the meeting is only
        told that you are signing.
      </p>
      <p className="mt-4 max-w-[44em]">
        <strong>Talking to someone in the room?</strong> Press Escape or "Hold the voice" first. Then nothing is said, not even that you are signing. If it wasn't for
        the meeting, press "Not for the meeting" and it is dropped.
      </p>
    </section>
  );
}

function RealMeeting() {
  return (
    <section id="real" aria-labelledby="real-title" className="scroll-mt-4 pt-16">
      <h2 id="real-title" className="text-3xl font-bold tracking-tight">Use it in a real meeting</h2>
      <p className="mt-2 max-w-[44em]">
        The Turnlight add-on for Chrome puts the same panel inside Google Meet. It works at your microphone, so the other people install nothing and Meet needs no
        change. So far it has been tested on a stand-in for Meet, with a real call between two ends. It needs an access code, because every minute of reading costs
        money. The contest's judges have one. Anyone else can <a href={`${REPO}#run-it`}>run their own copy</a> with their own Sign-Speak key.
      </p>
      <ol className="mt-5 max-w-[44em] list-decimal space-y-2 pl-6">
        <li>
          <a href="/turnlight-addon.zip" download>Download the add-on</a> and unzip it.
        </li>
        <li>In Chrome, open chrome://extensions, turn on Developer mode, press Load unpacked and choose the unzipped folder.</li>
        <li>Join a meeting at meet.google.com. Press the Turnlight button at the edge of the page.</li>
        <li>Unmute yourself in Meet. Your own microphone stays silent; only Turnlight's voice goes through it. If Turnlight stops by itself, say after its 10 minutes, it stays silent until you choose.</li>
      </ol>
    </section>
  );
}

function Limits() {
  return (
    <section aria-labelledby="limits" className="pt-16">
      <h2 id="limits" className="text-3xl font-bold tracking-tight">Before you rely on it</h2>
      <ul className="mt-5 grid max-w-[72em] gap-x-12 gap-y-4 md:grid-cols-2">
        <li><strong>It reads American Sign Language only.</strong> Other sign languages, such as Kenyan Sign Language, are different languages and are not supported.</li>
        <li><strong>It is not an interpreter.</strong> The translation is made by a machine and can be wrong. When a meeting matters, ask for a human interpreter.</li>
        <li><strong>Don't use it</strong> for medical emergencies or diagnosis, with the police, or for loan decisions. Sign-Speak's terms rule these out.</li>
        <li>
          <strong>Only your side is sent.</strong> Your camera picture goes to Sign-Speak to be read. Your name, your phrases and what you type go there to be
          spoken. Nobody else's video or sound does. Turnlight's own server keeps none of it.
        </li>
        <li>
          <strong>No Deaf person has tested it yet.</strong> We know no ASL signer, so Sign-Speak's avatar did all the signing in our tests. Expect worse reading
          with real people until that is tried.
        </li>
      </ul>
    </section>
  );
}

function Press({ main, onClick, children }: { main?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`min-h-12 flex-1 cursor-pointer rounded-lg border-[1.5px] px-5 py-2.5 font-bold whitespace-nowrap sm:flex-none ${
        main ? "border-deep bg-deep text-white hover:bg-[#0b474d]" : "border-[#8495a3] bg-paper hover:bg-ground"
      }`}
    >
      {children}
    </button>
  );
}

function Note({ alert, children }: { alert?: boolean; children: ReactNode }) {
  return (
    <p role={alert ? "alert" : undefined} className={`mt-4 rounded-lg p-3.5 ${alert ? "bg-[#8c1d18] text-white" : "bg-[#fff1cc]"}`}>
      {children}
    </p>
  );
}
