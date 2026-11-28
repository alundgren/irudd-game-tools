import { defineConfig } from "vite-plus";

export default defineConfig({
  run: {
    tasks: {
      "test:ui": {
        command: "vp test --root ../.. --project desktop-ui",
        cache: false,
      },
      "gate:fitting-ui": {
        command: "vp test --root ../.. --project desktop-fitting-ui",
        cache: false,
      },
    },
  },
});
