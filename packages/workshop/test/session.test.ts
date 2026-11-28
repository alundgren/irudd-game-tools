import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { connect, WorkshopError, type WorkshopClient } from "@irudd/workshop/client";
import { startHost } from "@irudd/workshop/host";
import {
  sessionStepsBytes,
  viewportLabel,
  type SessionJob,
  type SessionRequest,
  type SessionResponse,
  type SessionView,
  type SessionWindowResult,
  type SteerEvent,
} from "@irudd/workshop/wire";
import { readZipDirectory, readZipEntry } from "../src/service/zip.js";
import {
  docId,
  generate,
  human,
  pngBytes,
  request,
  requestId,
  tempDir,
} from "./support/fixtures.js";

const marker = "session-only-lantern-";
const chat = "Try the side view before drafting.";
const tag = (name: string) => (error: unknown) =>
  error instanceof WorkshopError && error._tag === name;

function makeView(mode: string): SessionView {
  return {
    stamp: { documentId: docId, revision: 1 },
    stage: "refine",
    selection: { partId: "p-trunk", hint: marker + mode + "-selection" },
    camera: { azimuth: 45, label: marker + mode + "-camera" },
    tool: marker + mode + "-tool",
    tab: marker + mode + "-tab",
    control: "agent",
    preview: { owner: { kind: "agent", id: "sculptor" }, proposalId: null, waiting: false },
    pins: [
      {
        id: marker + mode + "-pin",
        partId: "p-trunk",
        point: [1, 2, 3],
        text: marker + mode + "-note",
      },
    ],
  };
}

function sqliteDump(file: string): string {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    const schema = db.prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'table'").all();
    const tables = schema.map(({ name }) => {
      assert.equal(typeof name, "string");
      const identifier = '"' + String(name).replaceAll('"', '""') + '"';
      return db
        .prepare(`SELECT * FROM ${identifier}`)
        .all()
        .map((row) =>
          Object.fromEntries(
            Object.entries(row).map(([key, value]) => [
              key,
              value instanceof Uint8Array ? Buffer.from(value).toString("utf8") : value,
            ]),
          ),
        );
    });
    return JSON.stringify({ schema, tables });
  } finally {
    db.close();
  }
}

test(
  "wire sessions are live and disappear from the project after either window registration mode",
  { timeout: 15_000 },
  async (t) => {
    const root = tempDir("live-session");
    const project = path.join(root, "project");
    const stateDir = path.join(root, "state");
    const options = {
      path: project,
      stateDir,
      human,
      kind: "headless",
      durability: "normal",
    } as const;
    let host = await startHost({ ...options, create: { label: "Live session" } });
    t.after(async () => {
      await host.close();
      fs.rmSync(root, { recursive: true, force: true });
    });
    const open = async (file?: string): Promise<WorkshopClient> => {
      const client = await connect({
        credential: file ? { role: "agent", file } : { role: "human", project },
        stateDir,
      });
      t.after(() => client.close());
      return client;
    };
    const person = await open();
    const paired = await person.call("pair.agent", { agent: "sculptor", name: "Sculptor" });
    const peer = await person.call("pair.agent", { agent: "observer" });
    const observer = await open(peer.credentialFile);
    const { kind } = await person.call("apply", { request: { ...generate() } });
    assert.equal(kind, "committed");
    const current = await person.call("current", { documentId: docId });
    const parts = current.document?.parts.slice(0, 2);
    assert.ok(parts?.length === 2 && parts[0] && parts[1]);
    const edits = parts.map((part, index) => ({
      requestId: requestId("session"),
      command: {
        type: "edit",
        ops: [{ op: "part.rename", part: part.id, label: `Shaped part ${index}` }],
      },
    }));
    await person.call("recipient.bind", {
      agent: "sculptor",
      route: { transport: "inbox", host: "codex", environment: "local" },
    });

    let view = makeView("local");
    let snapshotReads = 0;
    const answer = (job: SessionJob, result: SessionWindowResult): SessionResponse => ({
      requestId: job.requestId,
      windowId: job.windowId,
      outcome: { ok: true, value: result },
    });
    const png = Buffer.from(pngBytes(1024 * 1024 + 24));
    const local = host.registerWindow({
      request(job) {
        if (job.kind === "read")
          return local.respond(
            answer(job, { kind: "read", view, snapshot: { reads: ++snapshotReads } }),
          );
        if (job.kind === "query")
          return local.respond(answer(job, { kind: "query", result: job.query.query }));
        if (job.kind === "act")
          return local.respond(
            answer(job, {
              kind: "act",
              status: "completed",
              result: job.act.steps,
              requests: edits,
              activity: marker + "local-action",
              imagePng: png.toString("base64"),
            }),
          );
        return true;
      },
      event() {},
    });
    const localState = local.publish({
      windowId: local.windowId,
      view,
      activity: marker + "local-input",
    });
    await assert.rejects(
      person.call("session.publish", { windowId: local.windowId, view }),
      tag("Forbidden"),
    );
    let agent = await open(paired.credentialFile);
    const read = await agent.call("session.read", {});
    assert.deepEqual(read.state.selection, localState.selection);
    assert.deepEqual(read.snapshot, { reads: 1 });
    view = { ...view, tool: marker + "live-unpublished-tool" };
    const live = await agent.call("session.read", {});
    assert.deepEqual(live.snapshot, { reads: 2 });
    assert.equal(live.state.tool, view.tool);
    const query = { ref: viewportLabel };
    assert.deepEqual(await agent.call("session.query", { query }), { result: query });
    await assert.rejects(agent.call("session.serve", {}), tag("Forbidden"));
    await assert.rejects(
      agent.call("session.act", { stamp: view.stamp, steps: ["å".repeat(sessionStepsBytes / 2)] }),
      tag("InvalidArgument"),
    );

    const steps = [{ ref: viewportLabel, action: "point", args: ["p-trunk"] }];
    const draft = await agent.call("session.act", { stamp: view.stamp, steps });
    assert.deepEqual(draft.result, steps);
    assert.equal(draft.applied.length, 2);
    const initial = draft.applied[0];
    const refined = draft.applied[1];
    assert.ok(initial?.kind === "committed" && refined?.kind === "committed");
    assert.equal(initial.receipt.proposal?.id, refined.receipt.proposal?.id);
    assert.equal(refined.receipt.proposal?.version, 2);
    const outlined = await person.call("inspect", { documentId: docId });
    assert.equal(outlined.revision, 1);
    assert.equal(outlined.proposals[0]?.author.id, "sculptor");
    assert.equal(outlined.proposals[0]?.changes.length, 2);
    assert.deepEqual(outlined.document, current.document);
    assert.ok(draft.image);
    await assert.rejects(
      observer.call("session.image", { id: draft.image.id, offset: 0 }),
      tag("SessionImageMissing"),
    );
    const first = await agent.call("session.image", { id: draft.image.id, offset: 0 });
    const second = await agent.call("session.image", { id: draft.image.id, offset: 1024 * 1024 });
    assert.equal(first.done, false);
    assert.equal(second.done, true);
    assert.deepEqual(
      Buffer.concat([Buffer.from(first.base64, "base64"), Buffer.from(second.base64, "base64")]),
      png,
    );

    const removeAgent = async (client: WorkshopClient, mode: string) => {
      const { state } = await observer.call("session.read", {});
      assert.ok(state.participants.some(({ id }) => id === "sculptor"));
      const notice = observer.call("session.wait", { after: state.cursor, timeoutMs: 1000 });
      const started = performance.now();
      client.close();
      const { event } = await notice;
      const elapsed = performance.now() - started;
      assert.ok(event?.change.kind === "state");
      assert.ok(!event.change.state.participants.some(({ id }) => id === "sculptor"));
      assert.ok(elapsed < 1000);
      t.diagnostic(`${mode} presence cleared in ${elapsed.toFixed(1)} ms`);
    };
    await removeAgent(agent, "in-process");

    const attached = await open();
    const held = Promise.withResolvers<SessionJob>();
    const canceled = Promise.withResolvers<SessionRequest>();
    const responses: Promise<unknown>[] = [];
    view = makeView("attached");
    const receive = (job: SessionRequest): void => {
      if (job.kind === "cancel") {
        canceled.resolve(job);
        return;
      }
      let result: SessionWindowResult;
      if (job.kind === "read")
        result = { kind: "read", view, snapshot: { reads: ++snapshotReads } };
      else if (job.kind === "query")
        result = { kind: "query", result: { arrived: job.query.query } };
      else if (JSON.stringify(job.act.steps).includes("hold")) {
        held.resolve(job);
        return;
      } else {
        const waiting = JSON.stringify(job.act.steps).includes("confirm");
        result = {
          kind: "act",
          status: waiting ? "waiting-for-person" : "completed",
          result: job.act.steps,
          requests: edits.map((edit, index) => ({
            ...edit,
            requestId: requestId("direct"),
            command: {
              type: "edit",
              ops: [
                { op: "part.rename", part: parts[index]?.id ?? "", label: `Direct part ${index}` },
              ],
            },
          })),
          activity: marker + "attached-action",
        };
      }
      responses.push(attached.call("session.respond", answer(job, result)));
    };
    attached.onEvent((event) => {
      if (event.event === "session-request") receive(event.job);
    });
    const served = await attached.call("session.serve", {});
    assert.notEqual(served.windowId, local.windowId);
    assert.equal(served.state.stage, null);
    local.close();
    assert.throws(() => local.publish({ windowId: local.windowId, view }), { _tag: "Forbidden" });
    await attached.call("session.publish", {
      windowId: served.windowId,
      view,
      activity: marker + "attached-input",
    });
    agent = await open(paired.credentialFile);
    const attachedRead = await agent.call("session.read", {});
    assert.equal(attachedRead.state.windowId, served.windowId);
    assert.deepEqual(attachedRead.state.pins, view.pins);
    assert.deepEqual(await agent.call("session.query", { query }), { result: { arrived: query } });

    const pushedSteer = Promise.withResolvers<SteerEvent>();
    agent.onEvent((event) => {
      if (event.event === "steer") pushedSteer.resolve(event);
    });
    await agent.call("subscribe", {});
    const steerWait = agent.call("session.wait", {
      after: attachedRead.state.cursor,
      timeoutMs: 1000,
    });
    const sent = await person.call("steer.send", {
      agent: "sculptor",
      requestId: requestId("chat"),
      text: chat,
      documentId: docId,
    });
    const steered = await steerWait;
    assert.ok(steered.event?.change.kind === "steer");
    assert.equal(steered.event.change.steer.messageId, sent.messageId);
    assert.equal((await pushedSteer.promise).messageId, sent.messageId);
    const waiting = await agent.call("session.act", { stamp: view.stamp, steps: ["confirm"] });
    assert.equal(waiting.status, "waiting-for-person");
    assert.deepEqual(waiting.applied, []);
    assert.deepEqual(waiting.requests, []);
    const pending = agent.call("session.act", { stamp: view.stamp, steps: ["hold"] });
    const rejected = assert.rejects(pending, tag("PersonTookControl"));
    const heldJob = await held.promise;
    const forged = answer(heldJob, {
      kind: "act",
      status: "completed",
      result: null,
      requests: [],
    });
    assert.deepEqual(await person.call("session.respond", forged), { accepted: false });
    await attached.call("session.publish", {
      windowId: served.windowId,
      view: { ...view, control: "person" },
      takeover: true,
    });
    await rejected;
    assert.equal((await canceled.promise).requestId, heldJob.requestId);
    assert.deepEqual(await attached.call("session.respond", forged), { accepted: false });

    await person.call("apply", {
      request: { ...request(1, { type: "policy.set", agentDirectEdit: true }) },
    });
    const direct = await agent.call("session.act", { stamp: view.stamp, steps });
    assert.equal(direct.applied.length, 2);
    for (const applied of direct.applied) {
      assert.equal(applied.kind, "committed");
      if (applied.kind === "committed") assert.equal(applied.receipt.command, "edit");
    }
    const after = await person.call("inspect", { documentId: docId });
    assert.equal(after.revision, 3);
    assert.deepEqual(
      after.history.slice(-2).map(({ actor }) => actor.id),
      ["sculptor", "sculptor"],
    );
    await assert.rejects(
      agent.call("session.act", { stamp: view.stamp, steps }),
      tag("SessionStale"),
    );
    await removeAgent(agent, "attached");
    const idle = (await observer.call("session.read", {})).state;
    assert.deepEqual(await observer.call("session.wait", { after: idle.cursor, timeoutMs: 10 }), {
      event: null,
      cursor: idle.cursor,
    });
    assert.ok(
      (await Promise.all(responses)).every(
        (reply) => JSON.stringify(reply) === '{"accepted":true}',
      ),
    );
    const archive = path.join(root, "fixture.irudd-character");
    await person.call("document.save", { documentId: docId, path: archive });
    const beforeRestart = (await person.call("session.read", {})).state.cursor;
    await host.close();

    const dumps = [
      sqliteDump(path.join(project, "workshop.sqlite")),
      sqliteDump(path.join(host.files.dir, "steering.sqlite")),
      sqliteDump(path.join(host.files.dir, "art.sqlite")),
    ];
    const bytes = fs.readFileSync(archive);
    const contents = readZipDirectory(bytes).map((entry) =>
      Buffer.from(readZipEntry(bytes, entry)).toString("utf8"),
    );
    assert.ok(dumps[1]?.includes(chat), "the existing steering outbox retains the chat itself");
    for (const saved of [...dumps, ...contents]) {
      assert.ok(!saved.includes(marker), "ephemeral view, pin and activity values are absent");
      assert.doesNotMatch(
        saved,
        /"(?:windowId|participants|preview|pins|activity|camera|selection|control)":/u,
      );
    }
    t.diagnostic(`Inspected all tables in 3 SQLite stores and ${contents.length} archive entries`);
    host = await startHost(options);
    const reopened = await open();
    const restarted = await reopened.call("session.read", {});
    assert.deepEqual(restarted, {
      state: { ...served.state, windowId: null, participants: [], cursor: restarted.state.cursor },
      snapshot: null,
    });
    await assert.rejects(
      reopened.call("session.wait", { after: beforeRestart, timeoutMs: 0 }),
      tag("SessionCursorExpired"),
    );
  },
);
