/** The add-on's manifest. `origin` is the Turnlight server it talks to, fixed when the add-on is built. */
export const manifest = (origin: string, pages = "https://meet.google.com/*") => ({
  manifest_version: 3,
  name: "Turnlight",
  version: "0.1.0",
  description: "When you sign ASL in Google Meet, Turnlight speaks for you, so the meeting turns to you.",
  minimum_chrome_version: "116",
  icons: { 128: "icon.png" },
  permissions: ["storage"],
  host_permissions: [`${origin}/*`],
  background: { service_worker: "background.js" },
  content_scripts: [
    { matches: [pages], js: ["microphone.js"], run_at: "document_start", world: "MAIN" },
    { matches: [pages], js: ["content.js"], run_at: "document_idle" },
  ],
});
