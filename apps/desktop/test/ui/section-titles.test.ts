import { existsSync, globSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "vite-plus/test";

test("section titles start with nouns", () => {
  const root = resolve(existsSync("apps/desktop") ? "apps/desktop/src/renderer" : "src/renderer");
  const actionVerb =
    /^(add|adjust|apply|build|change|choose|clear|connect|cut|edit|export|fit|generate|keep|load|move|nudge|open|pair|remove|rename|replay|reset|save|select|set|show|shuffle|trace|update)\b/i;
  const titles = [
    /<(?:CollapsibleTrigger|summary)\b[^>]*>\s*([^<{\r\n]+)/g,
    /<CoreSection\s+title="([^"]+)"/g,
  ];
  const offenders = [];
  const files = globSync("**/*.tsx", { cwd: root });
  expect(files).toContain("workshop-window.tsx");
  for (const file of files) {
    const source = readFileSync(join(root, file), "utf8");
    const patterns = file.endsWith("-registration.tsx")
      ? [...titles, /\btitle:\s*"([^"]+)"/g]
      : titles;
    for (const pattern of patterns) {
      for (const [, title = ""] of source.matchAll(pattern)) {
        if (actionVerb.test(title.trim())) offenders.push(`${file}: ${title.trim()}`);
      }
    }
  }
  expect(offenders).toEqual([]);
});
