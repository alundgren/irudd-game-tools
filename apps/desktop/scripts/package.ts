import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { builtinModules } from "node:module";
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { Data, NtExecutable, NtExecutableResource, Resource } from "resedit";
import { build } from "vite-plus";
import { humanPackFiles, humanPaintFile } from "@irudd/character/human";
import { bundleReport, repository } from "../../../tools/build/bundle-report.js";
import { appDir, electronExecutable } from "./electron.js";

const { values } = parseArgs({
  options: { out: { type: "string" }, "skip-build": { type: "boolean" } },
  args: process.argv.slice(2).filter((arg) => arg !== "--"),
});
if (!values.out) throw new Error("Give the output directory with --out <dir>.");
const mac = process.platform === "darwin";
if (!mac && (process.platform !== "win32" || process.arch !== "x64"))
  throw new Error("Package on Windows x64 or macOS.");
const out = resolve(values.out);
const started = performance.now();
const timings: Record<string, number> = {};
const time = <T>(name: string, run: () => T): T => {
  const at = performance.now();
  const value = run();
  timings[name] = Math.round(performance.now() - at);
  return value;
};

const appName = "Irudd Workshop";
const register = pathToFileURL(
  join(repository, "packages", "document", "test", "support", "register.ts"),
).href;
const git = (...args: string[]): string =>
  execFileSync("git", args, { cwd: repository, encoding: "utf8" }).trim();

const env = process.env;
const managed =
  !mac && env["IRUDD_INSTALL_ROOT"]
    ? {
        activationVersion: 1,
        root: resolve(env["IRUDD_INSTALL_ROOT"]),
        commit: git("rev-parse", "HEAD"),
        branch: env["IRUDD_BRANCH"] ?? "main",
        origin: env["IRUDD_REPOSITORY"] ?? git("remote", "get-url", "origin"),
        vp: resolve(env["IRUDD_VP"] ?? ""),
      }
    : undefined;
if (managed) {
  if (git("status", "--porcelain")) throw new Error("Install builds come from a clean checkout.");
  if (!env["IRUDD_VP"]) throw new Error("IRUDD_VP must name the Vite+ executable.");
}

const node = (script: string, cwd: string): void => {
  execFileSync(process.execPath, ["--import", register, script], { cwd, stdio: "inherit" });
};
if (!values["skip-build"]) {
  time("player build", () =>
    node(join(repository, "apps/player/scripts/build.ts"), join(repository, "apps/player")),
  );
  time("desktop build", () => node(join(appDir, "scripts/build.ts"), appDir));
}
const dist = join(appDir, "dist");
const playerPage = join(repository, "apps", "player", "dist", "player.html");
for (const file of [join(dist, "main", "main.js"), join(dist, "build.json"), playerPage])
  if (!existsSync(file)) throw new Error(`Missing ${file}. Build the desktop and player first.`);

const builtins = new Set(builtinModules.flatMap((name) => [name, `node:${name}`]));
const nodeExternal = (id: string): boolean =>
  builtins.has(id) || builtins.has(id.replace(/\/.*$/, ""));

async function bundleNode(name: string, entry: string, outDir: string): Promise<void> {
  await build({
    configFile: false,
    root: repository,
    logLevel: "warn",
    ssr: { noExternal: true },
    build: {
      ssr: entry,
      outDir,
      emptyOutDir: false,
      target: "node26",
      rolldownOptions: {
        external: nodeExternal,
        output: { format: "esm", entryFileNames: `${name}.mjs`, codeSplitting: false },
      },
    },
    plugins: [bundleReport(name, outDir)],
  });
}

const clientsAt = performance.now();
const clients = join(dist, "clients");
rmSync(clients, { recursive: true, force: true });
await bundleNode("irudd", join(repository, "apps/cli/src/main.ts"), clients);
await bundleNode("irudd-mcp", join(repository, "apps/mcp/src/main.ts"), clients);
await bundleNode("irudd-host", join(appDir, "src/main/headless.ts"), clients);
rmSync(join(dist, "update"), { recursive: true, force: true });
await bundleNode("activate", join(appDir, "src/main/update/activate.ts"), join(dist, "update"));
timings["clients bundle"] = Math.round(performance.now() - clientsAt);

const stamp: unknown = JSON.parse(readFileSync(join(dist, "build.json"), "utf8"));
const buildId =
  typeof stamp === "object" && stamp !== null && "build" in stamp && typeof stamp.build === "string"
    ? stamp.build
    : "unknown";
if (managed && buildId !== managed.commit)
  throw new Error(`The desktop build is ${buildId}, not the checked-out ${managed.commit}.`);

const desktop: unknown = JSON.parse(readFileSync(join(appDir, "package.json"), "utf8"));
const version =
  typeof desktop === "object" && desktop !== null && "version" in desktop
    ? String(desktop.version)
    : "0.0.0";

function brandWindowsExecutable(file: string): void {
  const program = NtExecutable.from(readFileSync(file));
  const resources = NtExecutableResource.from(program);
  const [icons, ...extraIcons] = Resource.IconGroupEntry.fromEntries(resources.entries);
  if (!icons || extraIcons.length > 0)
    throw new Error("The Electron runtime does not have exactly one icon group.");
  const artwork = Data.IconFile.from(readFileSync(join(appDir, "installer", "icon.ico")));
  Resource.IconGroupEntry.replaceIconsForResource(
    resources.entries,
    icons.id,
    icons.lang,
    artwork.icons.map((icon) => icon.data),
  );
  const [details, ...extraDetails] = Resource.VersionInfo.fromEntries(resources.entries);
  const [language, ...extraLanguages] = details?.getAllLanguagesForStringValues() ?? [];
  if (!details || !language || extraDetails.length > 0 || extraLanguages.length > 0)
    throw new Error("The Electron runtime does not have exactly one version record.");
  const [major = 0, minor = 0, patch = 0] = version.split(/[.-]/).slice(0, 3).map(Number);
  const copyright = readFileSync(join(repository, "LICENSE"), "utf8")
    .split(/\r?\n/)
    .find((line) => line.startsWith("Copyright"));
  if (!copyright) throw new Error("The LICENSE file has no copyright line.");
  details.setFileVersion(major, minor, patch, 0);
  details.setProductVersion(major, minor, patch, 0);
  details.setStringValues(language, {
    CompanyName: copyright.replace(/^Copyright \(c\) \d{4} /, ""),
    FileDescription: appName,
    FileVersion: version,
    InternalName: appName,
    LegalCopyright: copyright,
    OriginalFilename: `${appName}.exe`,
    ProductName: appName,
    ProductVersion: version,
  });
  details.outputToResourceEntries(resources.entries);
  resources.outputResource(program);
  writeFileSync(file, Buffer.from(program.generate()));
}

const bundle = join(out, mac ? appName + ".app" : appName);
const executable = mac
  ? join(bundle, "Contents", "MacOS", appName)
  : join(bundle, `${appName}.exe`);
const resourcesDir = mac ? join(bundle, "Contents", "Resources") : join(bundle, "resources");
const resources = join(resourcesDir, "app");
time("assemble", () => {
  rmSync(bundle, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const runtime = resolve(electronExecutable(), "..");
  if (mac) {
    execFileSync("/usr/bin/ditto", [resolve(runtime, "../.."), bundle]);
    renameSync(join(bundle, "Contents", "MacOS", "Electron"), executable);
    copyFileSync(join(appDir, "installer", "icon.icns"), join(resourcesDir, "Workshop.icns"));
    const plist = join(bundle, "Contents", "Info.plist");
    for (const [key, value] of Object.entries({
      CFBundleName: appName,
      CFBundleDisplayName: appName,
      CFBundleExecutable: appName,
      CFBundleIdentifier: "com.irudd.workshop",
      CFBundleIconFile: "Workshop.icns",
    }))
      execFileSync("/usr/bin/plutil", ["-replace", key, "-string", value, plist]);
  } else {
    cpSync(runtime, bundle, { recursive: true });
    renameSync(join(bundle, "electron.exe"), executable);
    brandWindowsExecutable(executable);
  }
  rmSync(join(resourcesDir, "default_app.asar"), { force: true });
  mkdirSync(resources, { recursive: true });
  cpSync(dist, join(resources, "dist"), {
    recursive: true,
    filter: (source) => source !== join(dist, "storybook") && !source.endsWith(".inputs.json"),
  });
  mkdirSync(join(resources, "player"));
  copyFileSync(playerPage, join(resources, "player", "player.html"));
  if (!mac) copyFileSync(join(repository, "install.ps1"), join(resources, "install.ps1"));
  copyFileSync(join(repository, "LICENSE"), join(resources, "LICENSE"));
  copyFileSync(join(appDir, "installer", "icon.ico"), join(resources, "icon.ico"));
  writeFileSync(
    join(resources, "package.json"),
    JSON.stringify(
      {
        name: "irudd-workshop",
        productName: appName,
        version,
        private: true,
        type: "module",
        main: "dist/main/main.js",
        ...(managed ? { iruddInstallation: managed } : {}),
      },
      null,
      2,
    ) + "\n",
  );
});

time("bundle check", () =>
  execFileSync(
    process.execPath,
    [join(repository, "tools/static/bundles.ts"), "--packaged", bundle],
    {
      cwd: repository,
      stdio: "inherit",
    },
  ),
);

time("launchers", () => {
  if (mac) {
    const launcher = join(bundle, "Contents", "MacOS", "irudd");
    copyFileSync(join(appDir, "installer", "irudd.sh"), launcher);
    chmodSync(launcher, 0o755);
    execFileSync("/usr/bin/codesign", ["--force", "--sign", "-", bundle]);
    execFileSync("/usr/bin/codesign", ["--verify", "--deep", "--strict", bundle]);
    return;
  }
  const bin = join(resources, "bin");
  mkdirSync(bin);
  const compiler = join(
    env["SystemRoot"] ?? "C:\\Windows",
    "Microsoft.NET",
    "Framework64",
    "v4.0.30319",
    "csc.exe",
  );
  for (const cli of [false, true])
    execFileSync(
      compiler,
      [
        "/nologo",
        "/optimize+",
        "/platform:x64",
        cli ? "/target:exe" : "/target:winexe",
        ...(cli ? ["/define:IRUDD_CLI"] : []),
        `/win32icon:${join(appDir, "installer", "icon.ico")}`,
        `/out:${join(bin, cli ? "irudd.exe" : `${appName}.exe`)}`,
        join(appDir, "installer", "launcher.cs"),
      ],
      { stdio: ["ignore", "pipe", "inherit"], windowsHide: true, timeout: 60_000 },
    );
  copyFileSync(join(appDir, "installer", "integration.ps1"), join(bin, "integration.ps1"));
});

const allowed = /\.(?:m?js|cjs|json|html|css|webp|png|ico|txt|exe|ps1)$|^LICENSE$/;
const rendererFont = /^dist\/renderer\/assets\/[^/]+\.woff2$/;
const forbidden =
  /(?:^|[\\/])(?:node_modules|\.git|\.reference-cache|src|scripts|test|verification|examples)(?:[\\/]|$)|\.(?:ts|map|py|glb|sqlite)$/i;
const files: { path: string; bytes: number }[] = [];
const walk = (directory: string): void => {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) walk(file);
    else
      files.push({
        path: relative(resources, file).split(sep).join("/"),
        bytes: statSync(file).size,
      });
  }
};
walk(resources);
const humanPacks = new Set<string>();
for (const pack of [...humanPackFiles, humanPaintFile]) {
  const path = `dist/assets/human/${pack.file}`;
  const bytes = readFileSync(join(resources, path));
  const digest = `sha256:${createHash("sha256").update(bytes).digest("hex")}`;
  if (bytes.length !== pack.byteLength || digest !== pack.digest)
    throw new Error(`The packaged ${path} differs from the declared adult data pack.`);
  humanPacks.add(path);
}
const problems = files.filter(
  (file) =>
    forbidden.test(file.path) ||
    (!humanPacks.has(file.path) &&
      !rendererFont.test(file.path) &&
      !allowed.test(file.path.replace(/^.*\//, ""))),
);
if (problems.length > 0)
  throw new Error(`Unexpected files in the package: ${problems.map((p) => p.path).join(", ")}`);

const asNode = (args: string[]): string =>
  execFileSync(executable, ["--no-warnings=ExperimentalWarning", ...args], {
    cwd: resources,
    env: { ...env, ELECTRON_RUN_AS_NODE: "1" },
    encoding: "utf8",
    windowsHide: true,
    timeout: 60_000,
  }).trim();
const smoke = time("smoke", () => {
  const cli: unknown = JSON.parse(
    asNode([join(resources, "dist/clients/irudd.mjs"), "version", "--json"]),
  );
  const cliBuild =
    typeof cli === "object" && cli !== null && "build" in cli ? cli.build : undefined;
  if (cliBuild !== buildId)
    throw new Error(`The packaged CLI reports ${String(cliBuild)}, not ${buildId}.`);
  asNode([join(resources, "dist/clients/irudd-mcp.mjs"), "--help"]);
  asNode([join(resources, "dist/clients/irudd-host.mjs"), "--help"]);
  const runtime: unknown = JSON.parse(
    asNode([
      "-e",
      'const { DatabaseSync } = require("node:sqlite"); const db = new DatabaseSync(":memory:"); const row = db.prepare("SELECT sqlite_version() AS v").get(); db.close(); console.log(JSON.stringify({ electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node, sqlite: row.v }))',
    ]),
  );
  return runtime;
});

const bytes = files.reduce((sum, file) => sum + file.bytes, 0);
const report = {
  build: buildId,
  managed: managed !== undefined,
  runtime: smoke,
  app: { files: files.length, bytes },
  timings: { ...timings, total: Math.round(performance.now() - started) },
};
console.log(JSON.stringify(report, null, 2));
console.log(`Packaged ${appName} at ${bundle}`);
