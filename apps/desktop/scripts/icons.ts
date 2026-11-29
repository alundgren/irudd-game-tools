import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _electron, type ElectronApplication } from "@playwright/test";
import { appDir, appEnvironment, ensureElectron } from "./electron.js";

const source = (file: string) => readFileSync(join(appDir, "brand", file), "utf8");
const master = source("pivot.svg");
const small = source("pivot-small.svg");
const lettering = source("lettering.svg");

function image(svg: string, x: number, y: number, width: number, height = width): string {
  const href = "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64");
  return `<image href="${href}" x="${x}" y="${y}" width="${width}" height="${height}"/>`;
}

function ico(images: readonly { size: number; png: Buffer }[]): Buffer {
  const directory = Buffer.alloc(6 + images.length * 16);
  directory.writeUInt16LE(1, 2);
  directory.writeUInt16LE(images.length, 4);
  let offset = directory.length;
  images.forEach(({ size, png }, index) => {
    const entry = 6 + index * 16;
    directory[entry] = directory[entry + 1] = size === 256 ? 0 : size;
    directory.writeUInt16LE(1, entry + 4);
    directory.writeUInt16LE(32, entry + 6);
    directory.writeUInt32LE(png.length, entry + 8);
    directory.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([directory, ...images.map(({ png }) => png)]);
}

function chunk(type: string, data: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.write(type, "ascii");
  header.writeUInt32BE(data.length + 8, 4);
  return Buffer.concat([header, data]);
}

const scratch = mkdtempSync(join(tmpdir(), "irudd-icon-render-"));
let electron: ElectronApplication | undefined;
try {
  const entry = join(scratch, "render.cjs");
  writeFileSync(
    entry,
    `const { app, BrowserWindow } = require("electron");
    app.whenReady().then(() => new BrowserWindow({
      width: 1024, height: 1024, useContentSize: true, show: false,
      webPreferences: { backgroundThrottling: false }
    }).loadURL("about:blank"));`,
  );
  electron = await _electron.launch({
    executablePath: ensureElectron(),
    args: [entry, "--force-device-scale-factor=1", "--user-data-dir=" + join(scratch, "profile")],
    env: appEnvironment(),
  });
  const page = await electron.firstWindow();
  const compositing = await electron.evaluate(async ({ app }) => {
    await app.getGPUInfo("complete");
    return app.getGPUFeatureStatus().gpu_compositing;
  });
  console.log(
    "Icon compositor:",
    compositing === "enabled" ? "hardware" : `software fallback (${compositing})`,
  );
  async function render(width: number, height: number, viewBox: string, content: string) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${viewBox}">${content}</svg>`;
    const png = await page.evaluate(
      async ({ svg, width, height }) => {
        const artwork = new Image();
        artwork.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
        await artwork.decode();
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("The icon renderer needs a canvas.");
        context.drawImage(artwork, 0, 0);
        return canvas.toDataURL("image/png").split(",")[1] ?? "";
      },
      { svg, width, height },
    );
    return Buffer.from(png, "base64");
  }

  const windows = [];
  for (const size of [16, 20, 24, 32, 40, 48, 64, 128, 256]) {
    const png = await render(
      size,
      size,
      "0 0 1024 1024",
      image(size <= 32 ? small : master, 0, 0, 1024),
    );
    windows.push({ size, png });
  }
  writeFileSync(join(appDir, "installer/icon.ico"), ico(windows));

  const slots = [
    ["icp4", 16, 1],
    ["ic11", 16, 2],
    ["icp5", 32, 1],
    ["ic12", 32, 2],
    ["icp6", 64, 1],
    ["ic07", 128, 1],
    ["ic13", 128, 2],
    ["ic08", 256, 1],
    ["ic14", 256, 2],
    ["ic09", 512, 1],
    ["ic10", 512, 2],
  ] as const;
  const plate =
    '<rect x="100" y="116" width="824" height="824" rx="184" fill="#050505" opacity=".28"/><rect x="100" y="100" width="824" height="824" rx="184" fill="#131313"/><rect x="104" y="104" width="816" height="816" rx="180" fill="none" stroke="#34453d" stroke-width="8"/>';
  const mac = [];
  for (const [type, points, scale] of slots) {
    const size = points * scale;
    const png = await render(
      size,
      size,
      "0 0 1024 1024",
      plate + image(points <= 32 ? small : master, 142, 126, 740),
    );
    mac.push(chunk(type, png));
  }
  writeFileSync(join(appDir, "installer/icon.icns"), chunk("icns", Buffer.concat(mac)));

  for (const [theme, ink] of [
    ["light", "#17241c"],
    ["dark", "#e3e3e3"],
  ] as const) {
    const words = lettering.replaceAll("currentColor", ink);
    const lockup = image(master, 0, 0, 76) + image(words, 83, 10, 148, 58);
    const png = await render(462, 152, "0 0 231 76", lockup);
    writeFileSync(join(appDir, `../../docs/media/workshop-logo-${theme}.png`), png);
  }
} finally {
  try {
    await electron?.close();
  } finally {
    rmSync(scratch, { recursive: true, force: true, maxRetries: 3 });
  }
}
