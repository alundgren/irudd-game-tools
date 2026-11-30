import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, test } from "vite-plus/test";
import * as ts from "typescript/unstable/ast";
import { API } from "typescript/unstable/sync";

const renderer = join(import.meta.dirname, "../../src/renderer");
const design = readFileSync(
  join(import.meta.dirname, "../../../../docs/design/design-system.md"),
  "utf8",
);
const foundations = design.slice(
  design.indexOf("## Foundations"),
  design.indexOf("## Visual-strength ladder"),
);
const themeFile = join(renderer, "ui/workshop.css");
const themeCss = readFileSync(themeFile, "utf8");
const themeBlock = themeCss.match(/\[data-workshop-theme\]\s*\{([^{}]+)\}/);
if (!themeBlock?.[1]) throw new Error("Missing workshop theme declarations.");
const themeSource = themeBlock[0];
const theme = new Map(
  [...themeBlock[1].matchAll(/(--[\w-]+):\s*([^;]+);/g)].map(([, name = "", value = ""]) => [
    name,
    value.trim(),
  ]),
);

const filePickers = new Map([
  ["panels/artwork-card.tsx:input", "Choose a picture or artwork map to import."],
  ["panels/artwork-card.tsx:mapInput", "Choose the optional trace map for imported artwork."],
  ["panels/artwork.tsx:fileInput", "Attach imported artwork to a proposal."],
  ["panels/draft-controls.tsx:file", "Import a saved refinement reply."],
  ["panels/fitting-room.tsx:file", "Choose a local 3D mesh for the fitting room."],
  ["panels/marking-picture.tsx:file", "Choose a reference picture to mark up."],
  ["panels/reference-tools.tsx:file:Reference pictures", "Choose one or more reference pictures."],
  ["panels/reference-tools.tsx:file:3D reference file", "Choose an OBJ or GLB reference mesh."],
]);

const pointerRoles = new Set([
  "button",
  "checkbox",
  "combobox",
  "link",
  "menuitem",
  "option",
  "radio",
  "separator",
  "slider",
  "switch",
  "tab",
  "treeitem",
]);

test("renderer actions use the shared controls", () => {
  const failures: string[] = [];
  const api = new API();
  const config = join(renderer, "../../tsconfig.renderer.json");
  try {
    using snapshot = api.updateSnapshot({ openProjects: [config] });
    const project = snapshot.getProject(config);
    if (!project) throw new Error("Cannot load the renderer TypeScript project.");
    for (const entry of readdirSync(renderer, { recursive: true, encoding: "utf8" })) {
      const path = entry.replaceAll("\\", "/");
      if (!path.endsWith(".tsx") || /^(ui|storybook)\//.test(path)) continue;
      const file = project.program.getSourceFile(join(renderer, path));
      if (!file) throw new Error(`${path} is missing from the renderer TypeScript project.`);
      const source = file;
      const triggers = new Set(["MenuTrigger", "PopoverTrigger"]);
      for (const statement of source.statements) {
        if (!ts.isImportDeclaration(statement)) continue;
        const bindings = statement.importClause?.namedBindings;
        if (!bindings || !ts.isNamedImports(bindings)) continue;
        for (const specifier of bindings.elements) {
          if (triggers.has((specifier.propertyName ?? specifier.name).text))
            triggers.add(specifier.name.text);
        }
      }

      function visit(node: ts.Node) {
        if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
          const tag = node.tagName.getText(source);
          const attributes = new Map(
            node.attributes.properties.flatMap((prop) =>
              ts.isJsxAttribute(prop)
                ? ([[prop.name.getText(source), prop.initializer]] as const)
                : [],
            ),
          );
          const literal = (name: string) => {
            const value = attributes.get(name);
            return value && ts.isStringLiteral(value) ? value.text : undefined;
          };
          const ref = attributes.get("ref");
          const picker =
            literal("type") === "file" &&
            attributes.has("hidden") &&
            ref &&
            ts.isJsxExpression(ref) &&
            ref.expression &&
            ts.isIdentifier(ref.expression) &&
            (filePickers.has(`${path}:${ref.expression.text}`) ||
              filePickers.has(`${path}:${ref.expression.text}:${literal("aria-label")}`));
          const pointer = [...attributes.keys()].some((name) =>
            /^on(?:Click|DoubleClick|Pointer[A-Z])/.test(name),
          );
          const accessible =
            tag === "summary" ||
            (tag === "a" && attributes.has("href")) ||
            (tag === "canvas" && literal("role") === "application") ||
            pointerRoles.has(literal("role") ?? "");
          const line = source.text.slice(0, node.getStart(source)).split("\n").length;
          if (["button", "select", "textarea"].includes(tag) || (tag === "input" && !picker))
            failures.push(`${path}:${line} <${tag}> needs a shared control.`);
          if (pointer && /^[a-z]/.test(tag) && !accessible)
            failures.push(`${path}:${line} <${tag}> needs an interactive role.`);
          if (triggers.has(tag) || /\.(MenuTrigger|PopoverTrigger)$/.test(tag))
            failures.push(`${path}:${line} <${tag}> needs MenuButton or ActionOptions.`);
        }
        node.forEachChild(visit);
      }
      visit(source);
    }
  } finally {
    api.close();
  }
  expect(failures).toEqual([]);
});

test("the theme defines the design system foundation tokens", () => {
  const documented = new Map<string, string | undefined>();
  for (const line of foundations.split("\n")) {
    const cells = line
      .split("|")
      .slice(1, -1)
      .map((cell) => cell.trim());
    const first = cells[0] ?? "";
    const tokenCell = /^(?:Spacing|Radii|Heights)$/.test(first)
      ? cells[1]
      : first.startsWith("`--")
        ? first
        : undefined;
    if (!tokenCell) continue;
    const names = [...tokenCell.matchAll(/\x60(--[\w-]+)\x60/g)];
    const value = cells[1] ?? "";
    for (const [mention, name = ""] of names) {
      let expected: string | undefined;
      if (name.startsWith("--font-")) {
        expected = value.split(/\s+\d/)[0];
      } else if (name.startsWith("--motion-")) {
        expected = value.replace(/^(\d+) ms.*$/, "$1ms");
      } else if (tokenCell === value) {
        const amount = value
          .slice(value.indexOf(mention) + mention.length)
          .match(/^\s+(?:at least )?(\d+)/)?.[1];
        expected = amount && amount + "px";
      } else {
        const index = names.findIndex((entry) => entry[0] === mention);
        expected = value.split(", ")[index];
      }
      documented.set(name, expected);
    }
  }
  for (const [, name = "", value] of foundations.matchAll(/\x60(--[\w-]+)\x60 \((#[\da-f]+)\)/g)) {
    documented.set(name, value);
  }

  for (const [, name = "", reference = ""] of design.matchAll(
    /\x60(--[\w-]+)\x60 \| \x60(--space-[\d]+)\x60/g,
  )) {
    documented.set(name, `var(${reference})`);
  }
  expect([...theme.keys()].filter((name) => !name.startsWith("--ui-")).sort()).toEqual(
    [...documented.keys()].sort(),
  );
  for (const [name, value] of documented) {
    const actual = theme.get(name);
    if (name.startsWith("--font-")) {
      expect(actual?.split(",")[0]?.replaceAll('"', ""), name).toBe(value);
    } else if (value !== undefined) {
      expect(actual, name).toBe(value);
    } else {
      expect(actual, name).toMatch(/^\d+px(?: \d+px){3} \/ \d+px(?: \d+px){3}$/);
    }
  }
});

const surfaces = [
  "surface-deep",
  "surface-canvas",
  "surface-panel",
  "surface-control",
  "surface-hover",
];
const text = [
  "text",
  "text-secondary",
  "text-hint",
  "accent-text",
  "person",
  "agent",
  "draft",
  "danger",
];
const controls = ["control-edge", "accent", "accent-fill", "person", "agent", "draft", "danger"];
function rgb(value: string) {
  const digits = value.slice(1);
  const hex =
    digits.length === 3
      ? digits
          .split("")
          .map((digit) => digit + digit)
          .join("")
      : digits;
  return [0, 2, 4].map((index) => Number.parseInt(hex.slice(index, index + 2), 16) / 255);
}

function luminance(rgb: number[]) {
  return rgb.reduce((sum, value, index) => {
    const linear = value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    return sum + linear * ([0.2126, 0.7152, 0.0722][index] ?? 0);
  }, 0);
}

function ratio(foreground: number[], background: number[]) {
  const a = luminance(foreground);
  const b = luminance(background);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

test("text, control and state roles meet contrast on neutral and painted surfaces", () => {
  const failures: string[] = [];
  const color = (name: string) => {
    const value = theme.get("--" + name);
    if (!value || !/^#[\da-f]{6}$/i.test(value)) throw new Error("Missing color role " + name);
    return rgb(value);
  };
  function check(
    foreground: string,
    background: string,
    minimum: number,
    tint?: { role: string; amount: number },
  ) {
    const fg = color(foreground);
    let bg = color(background);
    const tintColor = tint && color(tint.role);
    if (tint && tintColor)
      bg = bg.map(
        (value, index) => value * (1 - tint.amount) + (tintColor[index] ?? 0) * tint.amount,
      );
    const contrast = ratio(fg, bg);
    if (contrast < minimum)
      failures.push(
        `--${foreground} on --${background}${tint ? ` with --${tint.role} ${tint.amount * 100}%` : ""} is ${contrast.toFixed(2)}:1, needs ${minimum}:1.`,
      );
  }

  for (const surface of surfaces) {
    for (const foreground of text) check(foreground, surface, 4.5);
    for (const foreground of controls) check(foreground, surface, 3);
  }
  for (const fill of ["accent-fill", "person", "agent", "draft", "danger"])
    check("on-accent", fill, 4.5);
  for (const fill of ["control-edge", "accent", "draft", "danger"]) check("ink", fill, 4.5);
  for (const thumb of ["text", "text-hint"]) check(thumb, "surface-control", 3);
  const paintedTints = [
    { role: "paint-light", amount: 0.08 },
    { role: "paint-shade", amount: 0.11 },
  ];
  for (const tint of paintedTints) {
    for (const surface of ["surface-panel", "surface-control", "surface-hover"]) {
      check("text", surface, 4.5, tint);
      check("text-secondary", surface, 4.5, tint);
    }
    check("text-hint", "surface-control", 4.5, tint);
    check("on-accent", "accent-fill", 4.5, tint);
    check("control-edge", "surface-panel", 3, tint);
    check("accent", "surface-hover", 3, tint);
  }
  check("on-accent", "accent-fill", 4.5, { role: "paint-light", amount: 0.1536 });
  check("on-accent", "accent-fill", 4.5, { role: "paint-light", amount: 0.3292 });
  check("text", "surface-panel", 4.5, { role: "paint-light", amount: 0.22 });
  check("person", "surface-hover", 3, { role: "paint-light", amount: 0.2 });
  check("on-accent", "accent-fill", 4.5, { role: "paint-light", amount: 0.4456 });
  check("on-accent", "accent-fill", 4.5, { role: "paint-shade", amount: 0.165 });
  check("text", "surface-hover", 4.5, { role: "paint-light", amount: 0.27 });
  check("text", "surface-hover", 4.5, { role: "paint-shade", amount: 0.45 });
  for (const surface of ["surface-control", "surface-hover"]) {
    for (const foreground of ["text", "text-secondary"]) {
      check(foreground, surface, 4.5, { role: "paint-light", amount: 0.18 });
      check(foreground, surface, 4.5, { role: "paint-shade", amount: 0.52 });
    }
  }
  check("accent", "surface-hover", 3, { role: "paint-light", amount: 0.18 });
  check("person", "surface-control", 4.5, { role: "paint-light", amount: 0.18 });
  expect(failures).toEqual([]);
});

function splitCss(value: string, separator: RegExp) {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < value.length; index++) {
    const char = value.charAt(index);
    if (char === "(") depth++;
    if (char === ")") depth--;
    if (depth === 0 && separator.test(char)) {
      parts.push(value.slice(start, index).trim());
      start = index + 1;
    }
  }
  return [...parts, value.slice(start).trim()].filter(Boolean);
}

function blurred(value: string, declarations: ReadonlyMap<string, string>): boolean {
  return splitCss(value, /,/).some((part) => {
    const lengths = splitCss(part, /\s/).flatMap((term) => {
      const variable = term.match(/^var\((--[\w-]+)\)$/)?.[1];
      const source = variable && declarations.get(variable);
      if (source && /\s/.test(source))
        return blurred(source, declarations) ? ["0", "0", "1px"] : [];
      const resolved = source || term;
      return /^[-+.]?\d/.test(resolved) || /^(?:calc|min|max|clamp)\(/.test(resolved)
        ? [resolved]
        : [];
    });
    const blur = lengths[2];
    return blur !== undefined && !/^[-+]?0(?:\.0+)?(?:[a-z]+|%)?$/i.test(blur);
  });
}

test("renderer styles use color tokens and hard shadows", () => {
  const cssFiles = readdirSync(renderer, { recursive: true, encoding: "utf8" }).filter((path) =>
    path.endsWith(".css"),
  );
  const probe = document.createElement("span").style;
  const colors = new Map<string, boolean>();
  const failures: string[] = [];
  const values = /([\w-]+)\s*:\s*([^{};]+)(?=[;}])/g;
  for (const file of cssFiles) {
    const path = join(renderer, file);
    let css = path === themeFile ? themeCss.replace(themeSource, "") : readFileSync(path, "utf8");
    css = css.replace(/(["'])(?:\\.|(?!\1)[^\\])*\1|url\([^)]*\)/gi, '""');
    const declarations = [...css.matchAll(values)];
    const variables = new Map(theme);
    for (const [, property = "", value = ""] of declarations) {
      if (property.startsWith("--")) variables.set(property, value.trim());
    }
    for (const [, property = "", value = ""] of declarations) {
      const words = value.match(/(?<![\w-])[a-z][\w-]*/gi) ?? [];
      const named = words.some((word) => {
        if (/^(?:transparent|currentcolor|inherit|initial|unset|revert(?:-layer)?)$/i.test(word))
          return false;
        if (!colors.has(word)) {
          probe.color = "";
          probe.color = word;
          colors.set(word, Boolean(probe.color));
        }
        return colors.get(word);
      });
      const literal =
        /#[\da-f]{3,8}\b|(?<![\w-])(?:rgba?|hsla?|hwb|lch|lab|oklch|oklab|color|device-cmyk)\(/i.test(
          value,
        );
      if (named || literal)
        failures.push(relative(renderer, path) + ": " + property + ": " + value);

      if (/^(?:box|text)-shadow$/.test(property) && blurred(value, variables))
        failures.push(relative(renderer, path) + ": blurred " + property + ": " + value);
      for (const effect of splitCss(value, /\s/)) {
        if (effect.startsWith("drop-shadow(") && blurred(effect.slice(12, -1), variables))
          failures.push(relative(renderer, path) + ": blurred " + effect);
      }
    }
  }
  expect(failures).toEqual([]);
});
