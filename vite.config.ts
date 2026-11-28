import { defineConfig, type ViteUserConfig } from "vite-plus";

const legacy = ["character-view/**", "scripts/**", "examples/**", "docs/**", "dist/**"];

const generated = [
  "pnpm-lock.yaml",
  "**/node_modules/**",
  "apps/player/dist/**",
  "apps/desktop/dist/**",
  "apps/desktop/dist-dev/**",
  "apps/desktop/qa/dist/**",
];

const prose = ["README.md", "AGENTS.md", "LICENSE"];

const configuration = {
  run: {
    tasks: {
      start: {
        command:
          "node --import ./packages/document/test/support/register.ts apps/desktop/scripts/launch.ts",
        dependsOn: ["@irudd/desktop#build"],
        cache: false,
      },
    },
  },
  test: {
    projects: [
      {
        root: "apps/desktop",
        test: {
          name: "desktop-ui",
          testNamePattern: /^(?!agent alignment, views and staged fit|an agent can stage transfer)/,
          environment: "jsdom",
          include: ["test/ui/**/*.test.{ts,tsx}"],
          setupFiles: ["test/ui/setup.ts"],
          css: { include: [/workshop\.css$/] },
        },
      },
      {
        root: "apps/desktop",
        test: {
          name: "desktop-fitting-ui",
          testNamePattern: /^(agent alignment, views and staged fit|an agent can stage transfer)/,
          environment: "jsdom",
          include: ["test/ui/fitting-room.test.tsx"],
          setupFiles: ["test/ui/setup.ts"],
          css: { include: [/workshop\.css$/] },
        },
      },
    ],
  },
  fmt: {
    ignorePatterns: [...legacy, ...generated, ...prose],
  },
  lint: {
    ignorePatterns: [...legacy, ...generated],
    plugins: ["eslint", "typescript", "unicorn", "oxc", "import", "react"],
    categories: { correctness: "error" },
    options: { reportUnusedDisableDirectives: "error", typeAware: true },
    overrides: [
      {
        files: ["apps/desktop/src/renderer/**/*.{ts,tsx}", "apps/desktop/test/ui/**/*.{ts,tsx}"],
        rules: {
          "react/rules-of-hooks": "error",
          "react/exhaustive-deps": "error",
        },
      },
    ],
    rules: {
      "typescript/no-explicit-any": "error",
      "typescript/no-non-null-assertion": "error",
      "typescript/ban-ts-comment": [
        "error",
        {
          "ts-expect-error": "allow-with-description",
          "ts-ignore": true,
          "ts-nocheck": true,
          "ts-check": false,
          minimumDescriptionLength: 10,
        },
      ],
      "typescript/consistent-type-assertions": ["error", { assertionStyle: "never" }],
      "import/no-dynamic-require": ["error", { esmodule: true }],
      "typescript/no-unsafe-member-access": "error",
      "typescript/no-unsafe-call": "error",
      "typescript/no-unsafe-return": "error",
      "typescript/no-unsafe-assignment": "error",
      "typescript/no-unsafe-argument": "error",
      "typescript/triple-slash-reference": [
        "error",
        { lib: "never", path: "never", types: "never" },
      ],
      "no-restricted-properties": [
        "error",
        ...["getBuiltinModule", "binding", "_linkedBinding", "dlopen"].map((property) => ({
          property,
          message: "Import the module statically so the dependency graph sees the edge.",
        })),
      ],
      "typescript/no-floating-promises": [
        "error",
        {
          allowForKnownSafeCalls: [
            { from: "package", package: "node:test", name: ["test", "it", "describe", "suite"] },
          ],
        },
      ],
      "no-eval": "error",
      "no-new-func": "error",
      "no-implied-eval": "error",
    },
  },
} satisfies ViteUserConfig;

export default defineConfig(async ({ command, mode }) => ({
  ...configuration,
  ...(command === "serve" && mode !== "test"
    ? (await import("./apps/desktop/scripts/dev.ts")).desktopDevelopment()
    : {}),
}));
