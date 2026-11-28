import { defineConfig } from "vite-plus";
import { desktopDevelopment } from "./scripts/dev.js";

export default defineConfig(({ command, mode }) =>
  command === "serve" && mode !== "test" ? desktopDevelopment() : {},
);
