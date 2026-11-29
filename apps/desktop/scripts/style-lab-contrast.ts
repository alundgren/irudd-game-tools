import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { lockedLook } from "../style-lab/registry.js";

const id = lockedLook["data-palette"];
const paletteFile = new URL(`../style-lab/palettes/${id}.css`, import.meta.url);
const surfaces = ["void", "bg", "s1", "s2", "s3"];
const text = ["text", "text-2", "text-3", "accent-text", "you", "agent", "draft", "danger"];
const controls = ["edge", "accent", "accent-fill", "you", "agent", "draft", "danger"];
const roleNames = [
  ...new Set([
    ...surfaces,
    ...text,
    ...controls,
    "line",
    "on-accent",
    "ink",
    "paint-light",
    "paint-shade",
  ]),
];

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

export function checkPalette() {
  const failures: string[] = [];
  const css = readFileSync(paletteFile, "utf8");
  const block = /^\s*\[data-palette="([a-z0-9-]+)"\]\s*\{([^{}]+)\}\s*$/.exec(css);
  if (!block || block[1] !== id || block[2] === undefined)
    throw new Error(`${id} must contain a [data-palette="${id}"] block.`);
  const colors = new Map<string, number[]>();
  for (const declaration of block[2]
    .split(";")
    .map((line) => line.trim())
    .filter(Boolean)) {
    const token = /^--([a-z0-9-]+):\s*(#(?:[\da-f]{3}|[\da-f]{6}))$/i.exec(declaration);
    const [, name, hex] = token ?? [];
    if (!name || !hex || !roleNames.includes(name) || colors.has(name)) {
      failures.push(`${id} has an invalid or duplicate role declaration: ${declaration}.`);
    } else {
      colors.set(name, rgb(hex));
    }
  }
  for (const role of roleNames) if (!colors.has(role)) failures.push(`${id} is missing --${role}.`);

  function check(
    foreground: string,
    background: string,
    minimum: number,
    tint?: { role: string; amount: number },
  ) {
    const fg = colors.get(foreground);
    let bg = colors.get(background);
    if (!fg || !bg) return;
    const tintColor = tint && colors.get(tint.role);
    if (tint && tintColor)
      bg = bg.map(
        (value, index) => value * (1 - tint.amount) + (tintColor[index] ?? 0) * tint.amount,
      );
    const contrast = ratio(fg, bg);
    if (contrast < minimum)
      failures.push(
        `${id}: --${foreground} on --${background}${tint ? ` with --${tint.role} ${tint.amount * 100}%` : ""} is ${contrast.toFixed(2)}:1, needs ${minimum}:1.`,
      );
  }

  for (const surface of surfaces) {
    for (const foreground of text) check(foreground, surface, 4.5);
    for (const foreground of controls) check(foreground, surface, 3);
  }
  for (const fill of ["accent-fill", "you", "agent", "draft", "danger"])
    check("on-accent", fill, 4.5);
  for (const fill of ["edge", "accent", "draft", "danger"]) check("ink", fill, 4.5);
  for (const thumb of ["text", "text-3"]) check(thumb, "s2", 3);
  const paintedTints = [
    { role: "paint-light", amount: 0.08 },
    { role: "paint-shade", amount: 0.11 },
  ];
  for (const tint of paintedTints) {
    for (const surface of ["s1", "s2", "s3"]) {
      check("text", surface, 4.5, tint);
      check("text-2", surface, 4.5, tint);
    }
    check("text-3", "s2", 4.5, tint);
    check("on-accent", "accent-fill", 4.5, tint);
    check("edge", "s1", 3, tint);
    check("accent", "s3", 3, tint);
  }
  check("on-accent", "accent-fill", 4.5, { role: "paint-light", amount: 0.1536 });
  check("on-accent", "accent-fill", 4.5, { role: "paint-light", amount: 0.3292 });
  check("text", "s1", 4.5, { role: "paint-light", amount: 0.22 });
  check("you", "s3", 3, { role: "paint-light", amount: 0.2 });
  check("on-accent", "accent-fill", 4.5, { role: "paint-light", amount: 0.24 });
  check("on-accent", "accent-fill", 4.5, { role: "paint-light", amount: 0.3312 });
  check("on-accent", "accent-fill", 4.5, { role: "paint-shade", amount: 0.16 });
  check("text", "s3", 4.5, { role: "paint-light", amount: 0.24 });
  check("accent", "s3", 3, { role: "paint-light", amount: 0.24 });
  check("text-3", "s2", 4.5, { role: "paint-light", amount: 0.13 });
  check("you", "s2", 4.5, { role: "paint-light", amount: 0.13 });
  check("text-2", "s3", 4.5, { role: "paint-light", amount: 0.13 });
  check("on-accent", "accent-fill", 4.5, { role: "paint-light", amount: 0.604 });
  check("on-accent", "accent-fill", 4.5, { role: "paint-shade", amount: 0.18 });
  check("text", "s3", 4.5, { role: "paint-light", amount: 0.32 });
  check("text", "s3", 4.5, { role: "paint-shade", amount: 0.53 });
  check("text-2", "s3", 4.5, { role: "paint-light", amount: 0.2 });
  check("text-2", "s2", 4.5, { role: "paint-shade", amount: 0.62 });
  check("you", "s2", 4.5, { role: "paint-light", amount: 0.2 });
  check("text", "s3", 4.5, { role: "paint-light", amount: 0.1 });
  check("text", "s2", 4.5, { role: "paint-shade", amount: 0.42 });
  check("text", "s1", 4.5, { role: "paint-shade", amount: 0.34 });
  if (failures.length) throw new Error(failures.join("\n"));
  console.log(`WCAG AA role pairs passed for ${id}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) checkPalette();
