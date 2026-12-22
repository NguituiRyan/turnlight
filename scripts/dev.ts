// npm run dev: the page and its API, plus the mock Sign-Speak API when there is no key in .env.
import { existsSync } from "node:fs";
import { createServer } from "vite";
import { startMock } from "../mock/server.ts";

if (existsSync(".env")) process.loadEnvFile(".env");
if (!process.env.SIGN_SPEAK_API_KEY) {
  const mock = await startMock(Number(process.env.MOCK_PORT) || 8787);
  process.env.SIGN_SPEAK_API_KEY = mock.key;
  process.env.SIGN_SPEAK_BASE_URL = mock.baseUrl;
  console.log(`No SIGN_SPEAK_API_KEY: using the scripted mock at ${mock.baseUrl}`);
}
const vite = await createServer({ server: { port: Number(process.env.PORT) || 5180, strictPort: true } });
await vite.listen();
vite.printUrls();
