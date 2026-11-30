import { defineConfig } from "vite-plus";
import { buildWarnings } from "../../tools/build/warnings.js";
import { desktopDevelopment } from "./scripts/dev.js";

export default defineConfig(({ command, mode }) =>
  command === "serve" && mode !== "test" ? desktopDevelopment() : { plugins: [buildWarnings()] },
);
