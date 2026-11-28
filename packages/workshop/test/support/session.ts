import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import type { TestContext } from "node:test";
import { connect, WorkshopError, type WorkshopClient } from "@irudd/workshop/client";
import { startHost } from "@irudd/workshop/host";
import type {
  SessionDocumentRequest,
  SessionJob,
  SessionRequest,
  SessionView,
  SessionWindowReply,
  SessionWindowResult,
} from "@irudd/workshop/wire";
import { docId, generate, human, requestId, tempDir } from "./fixtures.js";
import { png } from "./png.js";

export function sessionPngBytes(minimum = 0): Buffer {
  const bytes = Buffer.from(png(64, 64, [50, 60, 70]));
  return minimum <= bytes.length
    ? bytes
    : Buffer.concat([bytes, Buffer.alloc(minimum - bytes.length)]);
}

export const marker = "session-only-lantern-";
export const sculptor = { kind: "agent", id: "sculptor", name: "Sculptor" } as const;
export const stamp = { documentId: docId, revision: 1 } as const;
export const tagged = (name: string) => (error: unknown) =>
  error instanceof WorkshopError && error._tag === name;

export function makeView(mode: string): SessionView {
  return {
    stamp,
    stage: "refine",
    selection: { partId: "p-trunk", hint: marker + mode + "-selection" },
    camera: { azimuth: 45, label: marker + mode + "-camera" },
    tool: marker + mode + "-tool",
    tab: marker + mode + "-tab",
    control: "idle",
    pendingConfirm: null,
    preview: { owner: sculptor, proposalId: null, awaiting: null },
    highlight: null,
    pins: [
      {
        id: marker + mode + "-pin",
        partId: "p-trunk",
        point: [1, 2, 3],
        text: marker + mode + "-note",
        author: sculptor,
        createdAt: 10,
      },
    ],
  };
}

export function reply(job: SessionJob, value: SessionWindowResult): SessionWindowReply {
  return { requestId: job.requestId, windowId: job.windowId, outcome: { ok: true, value } };
}

export function edit(part: string, label: string): SessionDocumentRequest {
  return {
    requestId: requestId("session"),
    command: { type: "edit", ops: [{ op: "part.rename", part, label }] },
  };
}

export function completed(
  requests: ReadonlyArray<SessionDocumentRequest> = [],
): Extract<SessionWindowResult, { kind: "act" }> {
  return { kind: "act", status: "completed", result: null, requests, activity: marker + "action" };
}

export async function sessionRig(t: TestContext, requestMs?: number) {
  const root = tempDir("live-session");
  const project = path.join(root, "project");
  const stateDir = path.join(root, "state");
  let now = Date.now();
  const options = {
    path: project,
    stateDir,
    human,
    kind: "headless",
    durability: "normal",
    sessionTiming: { now: () => now, ...(requestMs === undefined ? {} : { requestMs }) },
  } as const;
  let host = await startHost({ ...options, create: { label: "Live session" } });
  t.after(async () => {
    await host.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const open = async (file?: string) => {
    const client = await connect({
      credential: file === undefined ? { role: "human", project } : { role: "agent", file },
      stateDir,
    });
    t.after(() => client.close());
    return client;
  };
  const person = await open();
  const paired = await person.call("pair.agent", { agent: sculptor.id, name: sculptor.name });
  const peer = await person.call("pair.agent", { agent: "observer" });
  assert.equal((await person.call("apply", { request: { ...generate() } })).kind, "committed");
  const current = await person.call("current", { documentId: docId });
  assert.ok(current.document);
  const [first, second, third] = current.document.parts;
  assert.ok(first && second && third);
  const parts = [first.id, second.id, third.id] as const;
  await person.call("recipient.bind", {
    agent: sculptor.id,
    route: { transport: "inbox", host: "codex", environment: "local" },
  });
  const agent = await open(paired.credentialFile);
  const observer = await open(peer.credentialFile);
  return {
    host,
    root,
    project,
    stateDir,
    person,
    agent,
    observer,
    parts,
    document: current.document,
    open,
    close: () => host.close(),
    openAgent: () => open(paired.credentialFile),
    advanceTime: (ms: number) => {
      now += ms;
    },
    async restart() {
      await host.close();
      host = await startHost(options);
      return open();
    },
  };
}

export function attachedWindow(client: WorkshopClient, receive: (job: SessionRequest) => void) {
  client.onEvent((event) => {
    if (event.event === "session-request") receive(event.job);
  });
  return client.call("session.serve", {});
}
