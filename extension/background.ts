// Carries requests from the meeting page to Turnlight's server. The meeting page itself never sees them.

declare const TURNLIGHT_ORIGIN: string;

export interface Ask {
  path: "/api/session" | "/api/speech" | "/api/feedback";
  body: unknown;
}
export type Answer = { json: unknown } | { audio: string } | { error: string };

chrome.runtime.onMessage.addListener((ask: Ask, _sender, reply: (answer: Answer) => void) => {
  void carry(ask).then(reply);
  return true; // the reply comes later
});

async function carry({ path, body }: Ask): Promise<Answer> {
  try {
    const response = await fetch(TURNLIGHT_ORIGIN + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as { error?: { message?: string } } | null;
      return { error: payload?.error?.message ?? `The server answered ${response.status}.` };
    }
    if (response.headers.get("content-type")?.startsWith("audio/")) {
      const bytes = new Uint8Array(await response.arrayBuffer());
      let text = "";
      for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
      return { audio: btoa(text) };
    }
    return { json: await response.json() };
  } catch {
    return { error: "Turnlight's server can't be reached." };
  }
}
