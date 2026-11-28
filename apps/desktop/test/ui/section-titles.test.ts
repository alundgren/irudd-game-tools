import { existsSync, globSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "vite-plus/test";

test("section titles start with nouns", () => {
  const root = resolve(existsSync("apps/desktop") ? "apps/desktop/src/renderer" : "src/renderer");
  const actionVerb =
    /^(add|adjust|apply|build|change|choose|clear|connect|cut|draw|duplicate|edit|export|fit|generate|join|keep|load|mirror|move|nudge|open|pair|remove|rename|replay|request|reset|save|select|set|show|shuffle|trace|try|update)\b/i;
  const titles = [
    /<(?:CollapsibleTrigger|summary)\b[^>]*>\s*([^<{\r\n]+)/g,
    /<CoreSection\s+title="([^"]+)"/g,
  ];
  const offenders = [];
  let checked = 0;
  const files = globSync("**/*.tsx", { cwd: root });
  expect(files).toContain("workshop-window.tsx");
  for (const file of files) {
    const source = readFileSync(join(root, file), "utf8");
    const patterns = file.endsWith("-registration.tsx")
      ? [...titles, /\btitle:\s*"([^"]+)"/g]
      : titles;
    const expressionTitles = [...source.matchAll(/<CoreSection\s+title=\{([^{}]+)\}/g)].flatMap(
      ([, expression = ""]) => [...expression.matchAll(/["'`]([^"'`]+)["'`]/g)],
    );
    for (const pattern of patterns) {
      const matches = [...source.matchAll(pattern)];
      if (pattern === titles[1]) matches.push(...expressionTitles);
      for (const [, title = ""] of matches) {
        checked++;
        if (actionVerb.test(title.trim())) offenders.push(`${file}: ${title.trim()}`);
      }
    }
  }
  expect(checked).toBeGreaterThanOrEqual(40);
  expect(offenders).toEqual([]);
});
