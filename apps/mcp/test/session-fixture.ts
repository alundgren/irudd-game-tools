import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { documentFormat, documentVersion, isJson, isJsonObject } from "@irudd/document";
import { connect, envelope, newRequestId, type WorkshopClient } from "@irudd/workshop/client";
import {
  sessionCaptureLongEdge,
  type ActRequest,
  type SessionView,
  type SessionWindowReply,
  type SessionWindowResult,
} from "@irudd/workshop/wire";
import { png } from "../../../packages/workshop/test/support/png.js";

export const root = fileURLToPath(new URL("../../..", import.meta.url));
export const register = pathToFileURL(
  path.join(root, "packages/document/test/support/register.ts"),
).href;
export const mcpMain = path.join(root, "apps/mcp/src/main.ts");
const hostMain = path.join(root, "packages/workshop/src/host/main.ts");
export const doc = "doc-session-gate";
export const stamp = { documentId: doc, revision: 1 };
export const view: SessionView = {
  stamp,
  stage: "refine",
  selection: { partId: "p-trunk", hint: "Wake fixture" },
  camera: { azimuth: 45 },
  tool: "orbit",
  tab: "shape",
  handsOff: false,
  pendingConfirm: null,
  pins: [],
  highlight: null,
};
export const fixturePng = Buffer.from(
  png(64, 64, [10, 50, 60], { at: 12, size: 40, rgb: [190, 60, 235] }),
);
const trunk = {
  id: "p-trunk",
  label: "Trunk",
  parent: null,
  shape: "ellipsoid",
  position: [0, 0, 0],
  rotation: [0, 0, 0, 1],
  size: [0.6, 0.8, 1],
  color: "#28696a",
  sculpt: [],
  features: {},
};
const wings = [-1, 1].map((side) => ({
  ...trunk,
  id: side < 0 ? "p-wing-left" : "p-wing-right",
  label: side < 0 ? "Left wing" : "Right wing",
  parent: trunk.id,
  position: [side * 0.55, 0.15, 0],
  size: [0.9, 0.12, 0.45],
}));

export async function sessionFixture() {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "irudd-session-gate-"));
  const project = path.join(scratch, "project");
  const stateDir = path.join(scratch, "state");
  const env: Record<string, string> = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
  delete env["IRUDD_AGENT_CREDENTIAL"];
  env["IRUDD_STATE_DIR"] = stateDir;
  const mcpArgs = ["--import", register, mcpMain, "--project", project];
  const settings = { confirm: false, capture: fixturePng };
  const actRequests: ActRequest[] = [];
  const outcomes = {
    captures: 0,
    queries: 0,
    edited: false,
    canceledConfirmations: 0,
    actions: actRequests,
  };
  let wingSpan = 1;
  const errors: unknown[] = [];
  let host: ChildProcess | undefined;
  let person: WorkshopClient;
  let windowId: string;

  const launch = async (create: boolean) => {
    const child = spawn(
      process.execPath,
      [
        "--import",
        register,
        hostMain,
        project,
        ...(create ? ["--create"] : []),
        "--json",
        "--durability",
        "normal",
      ],
      { env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
    );
    host = child;
    let stderr = "";
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr += chunk;
    });
    await Promise.race([
      once(child.stdout, "data"),
      once(child, "exit").then(([code]) => assert.fail(`Fixture host exited ${code}: ${stderr}`)),
    ]);
    const connection = await connect({ credential: { role: "human", project }, stateDir });
    person = connection;
    if (create) {
      const result = await person.call("apply", {
        request: envelope(
          doc,
          0,
          {
            type: "document.create",
            document: {
              format: documentFormat,
              version: documentVersion,
              id: doc,
              label: "Lantern glider",
              requires: [{ feature: "core.parts", version: 1 }],
              catalog: [],
              assets: [],
              parts: [trunk, ...wings],
              poses: [],
              features: {},
              extensions: {},
            },
          },
          "session-gate-create",
        ),
      });
      assert.equal(result.kind, "committed", JSON.stringify(result));
    }
    person.onEvent((event) => {
      if (event.event !== "session-request") return;
      const { job } = event;
      if (job.kind === "cancel") {
        outcomes.canceledConfirmations += 1;
        return;
      }
      if (job.kind === "query") outcomes.queries += 1;
      else if (job.kind !== "open" && job.captureLongEdge !== sessionCaptureLongEdge) {
        errors.push(new Error("The window capture request must specify a 1568 px long edge."));
        return;
      }
      const imagePng = settings.capture.toString("base64");
      const respond = (outcome: SessionWindowReply["outcome"]) => {
        void connection
          .call("session.respond", {
            requestId: job.requestId,
            windowId: job.windowId,
            outcome,
          })
          .catch((error: unknown) => errors.push(error));
      };
      const wing = {
        ref: "wing-scale",
        type: "Slider",
        label: "Wing span",
        value: wingSpan,
        actions: ["set"],
        stepExample: { ref: "wing-scale", action: "set", args: [1.1] },
        setDescription:
          "Pass one numeric span multiplier in args. Use intent edit to commit the mirrored adjustment.",
      };
      let value: SessionWindowResult;
      switch (job.kind) {
        case "read":
          if (job.capture) outcomes.captures += 1;
          value = {
            kind: "read",
            view,
            snapshot: {
              controls: ["Viewport"],
              components: [
                wing,
                {
                  ref: "mirror",
                  type: "Switch",
                  label: "Mirror",
                  value: true,
                  actions: ["toggle"],
                },
              ],
            },
            ...(job.capture ? { imagePng } : {}),
          };
          break;
        case "query":
          value = { kind: "query", result: { query: job.query.query, components: [wing] } };
          break;
        case "open":
          value = { kind: "open", view };
          break;
        case "act": {
          outcomes.actions.push(job.act);
          const step = job.act.steps.find(
            (step) =>
              isJsonObject(step) && step["ref"] === "wing-scale" && step["action"] === "set",
          );
          const args = isJsonObject(step) ? step["args"] : undefined;
          const argument: unknown = Array.isArray(args) ? args[0] : undefined;
          const parsed = isJson(argument) && isJsonObject(argument) ? argument["value"] : argument;
          const span = typeof parsed === "number" ? parsed : undefined;
          const edit = job.act.intent === "edit" && span !== undefined && span > 0;
          if (job.act.steps.length > 0 && !edit) {
            respond({
              ok: false,
              message:
                'To adjust Wing span, pass intent "edit" and a step with ref "wing-scale", action "set", and args containing the numeric span multiplier.',
            });
            return;
          }
          if (edit) {
            wingSpan = span;
            outcomes.edited = true;
          }
          value = {
            kind: "act",
            status: settings.confirm ? "waiting-for-person" : "completed",
            result: edit ? { wingSpan, mirrored: true } : job.act.steps,
            requests: edit
              ? [
                  {
                    requestId: newRequestId("fixture-wing"),
                    command: {
                      type: "edit",
                      summary: "Set the mirrored wing span",
                      ops: wings.map((part) => ({
                        op: "part.transform",
                        part: part.id,
                        scale: [span, 1, 1],
                      })),
                    },
                  },
                ]
              : [],
            imagePng,
            ...(settings.confirm ? { confirmLabel: "Review the wing adjustment" } : {}),
          };
          break;
        }
      }
      respond({ ok: true, value });
    });
    await serve();
  };

  const serve = async () => {
    windowId = (await person.call("session.serve", {})).windowId;
    await person.call("session.publish", { windowId, view });
    return windowId;
  };
  const stop = async () => {
    person?.close();
    if (!host || host.exitCode !== null || host.signalCode !== null) return;
    const exited = once(host, "exit");
    host.kill();
    await exited;
  };
  const close = async () => {
    await stop();
    fs.rmSync(scratch, { recursive: true, force: true });
  };
  try {
    await launch(true);
  } catch (error) {
    await close();
    throw error;
  }
  return {
    scratch,
    project,
    stateDir,
    env,
    mcpArgs,
    settings,
    outcomes,
    errors,
    serve,
    close,
    get person() {
      return person;
    },
    get windowId() {
      return windowId;
    },
    async restart() {
      await stop();
      await launch(false);
    },
    send(agent: string, text: string, requestId: string) {
      return person.call("steer.send", { agent, requestId, text, documentId: doc });
    },
  };
}
