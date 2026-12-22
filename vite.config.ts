import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { serveApi } from "./server/node.ts";

const env = Object.assign(process.env, { TURNLIGHT_LOCAL: "1" });

const api: Plugin = {
  name: "turnlight-api",
  configureServer: (server) => void server.middlewares.use("/api", (req, res) => void serveApi(Object.assign(req, { url: req.originalUrl }), res, env)),
  configurePreviewServer: (server) =>
    void server.middlewares.use("/api", (req, res) => void serveApi(Object.assign(req, { url: req.originalUrl }), res, env)),
};

export default defineConfig({
  plugins: [react(), tailwindcss(), api],
  build: { target: "es2023" },
});
