import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";
import { buildWarnings } from "../../../tools/build/warnings.js";

const renderer = new URL("../src/renderer/", import.meta.url);

export default defineConfig({
  root: fileURLToPath(new URL("storybook/", renderer)),
  base: "./",
  plugins: [
    buildWarnings(),
    react(),
    {
      name: "storybook-csp",
      apply: "build",
      transformIndexHtml: {
        order: "pre",
        handler: () => {
          const html = readFileSync(new URL("index.html", renderer), "utf8");
          const policy = /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(
            html,
          )?.[1];
          if (!policy) throw new Error("Missing the production renderer CSP");
          return [
            {
              tag: "meta",
              attrs: { "http-equiv": "Content-Security-Policy", content: policy },
              injectTo: "head-prepend",
            },
          ];
        },
      },
    },
  ],
  resolve: { dedupe: ["react", "react-dom"] },
  server: { fs: { allow: [fileURLToPath(new URL("../../../../", renderer))] } },
  build: { target: "es2024", modulePreload: false },
});
