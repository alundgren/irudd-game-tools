import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";

export default defineConfig(({ command }) => ({
  root: fileURLToPath(new URL("../style-lab/", import.meta.url)),
  base: "./",
  plugins: [
    react(),
    {
      name: "style-lab-csp",
      apply: "build",
      transformIndexHtml: {
        order: "pre",
        handler: () => [
          {
            tag: "meta",
            attrs: {
              "http-equiv": "Content-Security-Policy",
              content:
                "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:",
            },
            injectTo: "head-prepend",
          },
        ],
      },
    },
  ],
  server: {
    fs: { allow: [fileURLToPath(new URL("../../../", import.meta.url))] },
  },
  ...(command === "build" ? { build: { target: "es2024", modulePreload: false } } : {}),
}));
