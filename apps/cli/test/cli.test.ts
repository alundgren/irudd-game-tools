import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { actions } from "@irudd/workshop/actions";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../..");
const register = pathToFileURL(path.join(root, "packages/document/test/support/register.ts")).href;
const main = path.join(root, "apps/cli/src/main.ts");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "irudd-cli-"));
const env = { ...process.env, IRUDD_STATE_DIR: path.join(scratch, "state"), IRUDD_PROJECT: "" };

function irudd(...args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      ["--import", register, main, ...args],
      { env, cwd: scratch, windowsHide: true },
      (error, stdout, stderr) =>
        resolve({ code: error && typeof error.code === "number" ? error.code : 0, stdout, stderr }),
    );
  });
}

test("help, usage errors and a missing host give an operator the next step", async () => {
  const [help, verb, sharedHelp, artHelp, undoHelp, guide, unknown, noProject, badOption, noHost] =
    await Promise.all([
      irudd("help"),
      irudd("edit", "--help"),
      irudd(actions.document.cli, "--help"),
      irudd("art", "show", "--help"),
      irudd("undo", "--help"),
      irudd("guide"),
      irudd("frobnicate"),
      irudd("list"),
      irudd("show", "doc-x1234", "--project", scratch, "--nope"),
      irudd("status", "--project", path.join(scratch, "absent")),
    ]);
  assert.equal(help.code, 0, help.stderr);
  for (const name of [
    "status",
    "new",
    "show",
    "changes",
    "edit",
    "undo",
    "pair",
    "receipt",
    "guide",
    "save",
    "open",
  ])
    assert.match(help.stdout, new RegExp(`^  ${name}(?: |$)`, "m"));
  assert.match(help.stdout, /--base/);
  assert.equal(verb.code, 0);
  assert.match(verb.stdout, /--request-id <id>/);
  const showDescription = actions.document.cliDescription ?? actions.document.description;
  assert.equal(sharedHelp.code, 0, sharedHelp.stderr);
  assert.ok(sharedHelp.stdout.replace(/\s+/g, " ").includes(showDescription));
  assert.equal(artHelp.code, 0, artHelp.stderr);
  assert.ok(artHelp.stdout.replace(/\s+/g, " ").includes(actions.artBrief.description));
  assert.match(artHelp.stdout, /^Usage: irudd art show <art-id>/);
  assert.equal(undoHelp.code, 0, undoHelp.stderr);
  assert.match(undoHelp.stdout, /reverses an earlier one, keeping later edits/);
  assert.equal(guide.code, 0, guide.stderr);
  assert.ok(guide.stdout.replace(/\s+/g, " ").includes(showDescription));
  assert.match(guide.stdout, /irudd show <doc-id>/);
  assert.match(guide.stdout, /irudd art submit <art-id>/);
  assert.match(guide.stdout, /--by human/);
  assert.match(guide.stdout, /--submission-id/);
  assert.match(guide.stdout, /--intent edit/);
  assert.match(guide.stdout.replace(/\s+/g, " "), /turned on Hands off/);
  assert.match(help.stdout, /^You$/m);
  assert.match(help.stdout, /^Paired agents \(--credential\)$/m);
  for (const output of [help, sharedHelp, artHelp, undoHelp, guide]) {
    assert.ok(output.stdout.split(/\r?\n/).every((line) => line.length <= 80));
  }
  assert.equal(unknown.code, 2);
  assert.match(unknown.stderr, /irudd help/);
  assert.equal(noProject.code, 2);
  assert.match(noProject.stderr, /--project <dir>/);
  assert.equal(badOption.code, 2);
  assert.equal(noHost.code, 3);
  assert.match(noHost.stderr, /No workshop host is running for .*irudd host/);
  fs.rmSync(scratch, { recursive: true, force: true });
});
