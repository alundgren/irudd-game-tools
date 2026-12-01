import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { WorkshopError, type WorkshopClient } from "@irudd/workshop/client";
import { sessionStepsBytes, viewportLabel, type SessionView } from "@irudd/workshop/wire";
import { readZipDirectory, readZipEntry } from "../src/service/zip.js";
import { docId, generate, rename, requestId } from "./support/fixtures.js";
import {
  attachedWindow,
  completed,
  edit,
  makeView,
  marker,
  reply,
  sculptor,
  sessionRig,
  sessionPngBytes,
  stamp,
  tagged,
} from "./support/session.js";
import { openWindow } from "./support/window.js";

const chat = "Try the side view before editing.";
const steps = [{ ref: viewportLabel, action: "point", args: ["p-trunk"] }];

test("a document refusal returns a failed act and publishes the reason to the window", async (t) => {
  const { host, agent } = await sessionRig(t);
  let refusal: string | undefined;
  const local = host.registerWindow({
    request(job) {
      return (
        job.kind !== "act" ||
        local.respond(
          reply(job, {
            ...completed([edit("p-missing", "Missing part")]),
            result: { ok: true },
            activity: "Rename part",
          }),
        )
      );
    },
    event({ change }) {
      if (change.kind === "state" && change.state.activity.at(-1)?.kind === "refused")
        refusal = change.state.activity.at(-1)?.label;
    },
  });
  local.publish({ windowId: local.windowId, view: makeView("refusal") });
  const result = await agent.call("session.act", { stamp, steps, intent: "edit" });
  assert.equal(result.status, "failed");
  assert.equal(result.reason?._tag, "SessionEditRefused");
  assert.match(result.reason?.message ?? "", /missing/i);
  assert.equal(Reflect.get(Object(result.result), "ok"), false);
  assert.match(refusal ?? "", /^Rename part was refused: /);
});

test("edit receipts and live reads report affected parts and active operations", async (t) => {
  const { host, agent, parts } = await sessionRig(t);
  const part = parts.at(-1);
  assert.ok(part);
  const operations = [{ label: "Building GLB", cancellable: true }];
  let view: SessionView = { ...makeView("affected"), operations };
  const local = host.registerWindow({
    request(job) {
      if (job.kind === "read")
        return local.respond(reply(job, { kind: "read", view, snapshot: 1 }));
      if (job.kind !== "act") return true;
      return local.respond(
        reply(
          job,
          completed([
            {
              requestId: requestId("affected"),
              command: {
                type: "edit",
                ops: [{ op: "part.set", part, set: { color: "#7236bf" } }],
              },
            },
          ]),
        ),
      );
    },
    event({ change }) {
      if (change.kind === "state" && change.state.stamp?.documentId === docId)
        view = { ...view, stamp: change.state.stamp };
    },
  });
  local.publish({ windowId: local.windowId, view });
  const result = await agent.call("session.act", { stamp, steps, intent: "edit" });
  const receipt = result.applied[0];
  assert.ok(receipt?.kind === "committed");
  assert.deepEqual(receipt.receipt.affectedParts, [part]);
  const read = await agent.call("session.read", {});
  assert.deepEqual(read.state.stamp, result.stamp);
  assert.deepEqual(read.state.affectedParts, [part]);
  assert.deepEqual(read.state.operations, operations);
  const repeated = await agent.call("session.act", { stamp: result.stamp, steps, intent: "edit" });
  assert.equal(repeated.status, "completed");
  assert.equal(repeated.submitted, false);
  assert.equal(Reflect.get(Object(repeated.result), "unchanged"), true);
});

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

function rawFiles(directory: string): ReadonlyArray<string> {
  return fs
    .readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
}

async function removePresence(
  t: TestContext,
  agent: WorkshopClient,
  observer: WorkshopClient,
  mode: string,
) {
  const { state } = await observer.call("session.read", {});
  assert.ok(state.participants.some(({ actor }) => actor.id === sculptor.id));
  const removal = observer.call("session.wait", {
    after: state.cursor,
    for: ["state"],
    timeoutMs: 1_000,
  });
  const started = performance.now();
  agent.close();
  const { event } = await removal;
  const elapsed = performance.now() - started;
  assert.ok(event?.change.kind === "state");
  assert.ok(!event.change.state.participants.some(({ actor }) => actor.id === sculptor.id));
  assert.ok(elapsed < 1_000);
  t.diagnostic(`${mode} presence cleared in ${elapsed.toFixed(1)} ms`);
}

test(
  "both registration modes keep live state out of the project, host files and archive",
  { timeout: 15_000 },
  async (t) => {
    const rig = await sessionRig(t);
    const { host, person, observer, parts } = rig;
    const attached = await rig.open();
    const agent = rig.agent;
    let view = makeView("local");
    let reads = 0;
    const png = sessionPngBytes(1_048_600);
    const local = host.registerWindow({
      request(job) {
        if (job.kind === "read")
          return local.respond(
            reply(job, {
              kind: "read",
              view,
              snapshot: ++reads,
              ...(job.capture ? { imagePng: png.toString("base64") } : {}),
            }),
          );
        if (job.kind === "query")
          return local.respond(reply(job, { kind: "query", result: job.query.query }));
        if (job.kind === "act")
          return local.respond(reply(job, completed([edit(parts[0], "Local edit")])));
        return true;
      },
      event() {},
    });
    local.publish({ windowId: local.windowId, view, activity: marker + "local-input" });
    await assert.rejects(attached.call("session.serve", {}), tagged("WindowAlreadyRegistered"));
    await assert.rejects(
      person.call("session.publish", { windowId: local.windowId, view }),
      tagged("Forbidden"),
    );
    await assert.rejects(
      agent.call("session.publish", { windowId: local.windowId, view }),
      tagged("Forbidden"),
    );
    await assert.rejects(agent.call("session.serve", {}), tagged("Forbidden"));
    await assert.rejects(
      agent.call("session.act", { stamp, steps: ["\u00e5".repeat(sessionStepsBytes / 2)] }),
      tagged("InvalidArgument"),
    );
    assert.equal((await agent.call("session.read", {})).snapshot, 1);
    view = { ...view, tool: marker + "live-unpublished-tool" };
    const live = await agent.call("session.read", { capture: true });
    assert.equal(live.snapshot, 2);
    assert.equal(live.state.tool, view.tool);
    assert.ok(live.image);
    await assert.rejects(
      observer.call("session.image", { id: live.image.id, offset: 0 }),
      tagged("SessionImageMissing"),
    );
    const first = await agent.call("session.image", { id: live.image.id, offset: 0 });
    const second = await agent.call("session.image", { id: live.image.id, offset: 1024 * 1024 });
    assert.equal(first.done, false);
    assert.equal(second.done, true);
    assert.deepEqual(
      Buffer.concat([Buffer.from(first.base64, "base64"), Buffer.from(second.base64, "base64")]),
      png,
    );
    const query = { ref: viewportLabel };
    assert.deepEqual(await agent.call("session.query", { query }), { result: query });
    const edited = await agent.call("session.act", { stamp, steps, intent: "edit" });
    assert.ok(edited.submitted);
    assert.deepEqual(edited.stamp, { documentId: docId, revision: 2 });
    await removePresence(t, agent, observer, "in-process");

    local.close();
    const obsolete = await attached.call("session.serve", {});
    const replacement = await rig.open();
    view = makeView("attached");
    const responses: Promise<unknown>[] = [];
    const served = await attachedWindow(replacement, (job) => {
      if (job.kind === "cancel") return;
      const result =
        job.kind === "read"
          ? ({ kind: "read", view, snapshot: ++reads } as const)
          : job.kind === "query"
            ? ({ kind: "query", result: { received: job.query.query } } as const)
            : completed([edit(parts[1], "Attached edit")]);
      responses.push(replacement.call("session.respond", reply(job, result)));
    });
    assert.notEqual(served.windowId, obsolete.windowId);
    await assert.rejects(
      attached.call("session.publish", { windowId: obsolete.windowId, view }),
      tagged("Forbidden"),
    );
    await replacement.call("session.publish", {
      windowId: served.windowId,
      view,
      activity: marker + "remote-input",
    });
    const nextAgent = await rig.openAgent();
    const remoteRead = await nextAgent.call("session.read", {});
    assert.equal(remoteRead.state.windowId, served.windowId);
    assert.deepEqual(remoteRead.state.pins, view.pins);
    assert.deepEqual(await nextAgent.call("session.query", { query }), {
      result: { received: query },
    });
    const sent = await person.call("steer.send", {
      agent: sculptor.id,
      requestId: requestId("chat"),
      text: chat,
      documentId: docId,
    });
    assert.deepEqual((await nextAgent.call("session.read", {})).steering, {
      messageId: sent.messageId,
      text: chat,
    });
    const afterSteering = (await nextAgent.call("session.read", {})).state.cursor;
    await nextAgent.call("inbox.ack", { messageId: sent.messageId });
    assert.equal((await nextAgent.call("session.read", {})).steering, undefined);
    assert.equal(
      (
        await nextAgent.call("session.wait", {
          after: afterSteering,
          for: ["steer"],
          timeoutMs: 20,
        })
      ).event,
      null,
    );
    assert.deepEqual(
      (await nextAgent.call("session.act", { stamp: edited.stamp, steps, intent: "edit" })).stamp,
      { documentId: docId, revision: 3 },
    );
    await removePresence(t, nextAgent, observer, "attached");
    const archive = path.join(rig.root, "fixture.irudd-character");
    await person.call("document.save", { documentId: docId, path: archive });
    const oldCursor = (await person.call("session.read", {})).state.cursor;
    assert.ok(
      (await Promise.all(responses)).every(
        (response) => JSON.stringify(response) === '{"accepted":true}',
      ),
    );

    const savedFiles = [...rawFiles(rig.project), ...rawFiles(rig.stateDir)];
    for (const file of savedFiles) {
      const raw = fs.readFileSync(file);
      assert.ok(!raw.includes(marker), `session state persisted to ${path.basename(file)}`);
      assert.ok(!raw.includes(served.windowId), `window ID persisted to ${path.basename(file)}`);
    }
    await rig.close();
    const dumps = [
      sqliteDump(path.join(rig.project, "workshop.sqlite")),
      sqliteDump(path.join(host.files.dir, "steering.sqlite")),
      sqliteDump(path.join(host.files.dir, "art.sqlite")),
    ];
    const bytes = fs.readFileSync(archive);
    const contents = readZipDirectory(bytes).map((entry) =>
      Buffer.from(readZipEntry(bytes, entry)).toString("utf8"),
    );
    assert.ok(dumps[1]?.includes(chat));
    for (const saved of [...dumps, ...contents]) {
      assert.ok(!saved.includes(marker));
      assert.doesNotMatch(
        saved,
        /"(?:windowId|participants|pins|activity|camera|selection|handsOff|pendingConfirm)":/u,
      );
    }
    t.diagnostic(
      `Scanned ${savedFiles.length} live project/state files, all tables in 3 SQLite stores, and ${contents.length} archive entries`,
    );
    const restarted = await rig.restart();
    const after = await restarted.call("session.read", {});
    assert.equal(after.snapshot, null);
    assert.equal(after.state.windowId, null);
    assert.equal(after.state.stage, null);
    assert.deepEqual(after.state.participants, []);
    assert.deepEqual(after.state.activity, []);
    assert.deepEqual(after.state.pins, []);
    assert.equal(after.state.pendingConfirm, null);
    const restored = await restarted.call("inspect", { documentId: docId });
    assert.equal(restored.revision, 3);
    assert.ok(restored.history.slice(1).every(({ author }) => author.id === sculptor.id));
    await assert.rejects(
      restarted.call("session.wait", { after: oldCursor, timeoutMs: 0 }),
      tagged("SessionCursorExpired"),
    );
  },
);

test("agent edits through a live act commit directly as the agent", async (t) => {
  const { host, person, agent, parts } = await sessionRig(t);
  const [first, second] = parts;
  const view = makeView("direct");
  const local = host.registerWindow({
    request(job) {
      if (job.kind === "read")
        return local.respond(reply(job, { kind: "read", view, snapshot: null }));
      return (
        job.kind !== "act" ||
        local.respond(
          reply(job, completed([edit(first, "First edit"), edit(second, "Second edit")])),
        )
      );
    },
    event() {},
  });
  local.publish({ windowId: local.windowId, view });
  await assert.rejects(
    agent.call("session.act", { stamp, steps, intent: "look" }),
    (error: unknown) =>
      error instanceof WorkshopError &&
      error._tag === "Forbidden" &&
      error.message.includes('intent "edit"'),
  );
  const result = await agent.call("session.act", { stamp, steps, intent: "edit" });
  assert.equal(result.status, "completed");
  assert.equal(result.submitted, true);
  assert.deepEqual(
    result.applied.map(({ kind }) => kind),
    ["committed", "committed"],
  );
  assert.deepEqual(result.stamp, { documentId: docId, revision: 3 });
  assert.ok(!("draftId" in result));
  const current = await person.call("inspect", { documentId: docId });
  assert.deepEqual(
    current.document?.parts.slice(0, 2).map(({ label }) => label),
    ["First edit", "Second edit"],
  );
  assert.deepEqual(
    current.history.slice(1).map(({ kind, author }) => [kind, author.id]),
    [
      ["edit", sculptor.id],
      ["edit", sculptor.id],
    ],
  );
  const { state } = await person.call("session.read", {});
  assert.equal(state.activity.at(-1)?.kind, "edit");
});

test("agents write and inspect only the character open in the window", async (t) => {
  const { person, agent, parts } = await sessionRig(t);
  const other = "doc-other01";
  assert.equal(
    (await person.call("apply", { request: { ...generate(requestId("other"), other) } })).kind,
    "committed",
  );
  const renameIn = (documentId: string, label: string) => ({
    request: { ...rename(1, parts[0], label, requestId("visible"), documentId) },
  });
  await assert.rejects(agent.call("apply", renameIn(docId, "No window")), (error: unknown) =>
    tagged("WindowUnavailable")(error) && error instanceof WorkshopError
      ? /open the workshop/.test(error.message)
      : false,
  );
  await assert.rejects(agent.call("current", { documentId: docId }), tagged("WindowUnavailable"));
  assert.equal((await agent.call("documents", {})).length, 2);
  const window = await openWindow(person);
  await assert.rejects(agent.call("apply", renameIn(docId, "Nothing open")), (error: unknown) =>
    tagged("NotVisible")(error) && error instanceof WorkshopError
      ? error.message.includes("no character is open")
      : false,
  );
  await window.show(docId);
  await assert.rejects(agent.call("apply", renameIn(other, "Hidden edit")), (error: unknown) =>
    tagged("NotVisible")(error) && error instanceof WorkshopError
      ? error.message.includes(`which shows ${docId}`)
      : false,
  );
  for (const method of ["current", "inspect"] as const)
    await assert.rejects(agent.call(method, { documentId: other }), tagged("NotVisible"));
  await assert.rejects(
    agent.call("changes", { documentId: other, since: 0 }),
    tagged("NotVisible"),
  );
  await assert.rejects(
    agent.call("diff", { documentId: other, from: 0, to: 1 }),
    tagged("NotVisible"),
  );
  await assert.rejects(
    agent.call("review.inspect", { documentId: other, preset: "clay" }),
    tagged("NotVisible"),
  );
  assert.equal((await person.call("current", { documentId: other })).revision, 1);
  const visible = await agent.call("apply", renameIn(docId, "Visible edit"));
  assert.equal(visible.kind, "committed");
  assert.equal((await agent.call("current", { documentId: docId })).revision, 2);
  await window.show(other);
  const otherPart = (await agent.call("current", { documentId: other })).document?.parts[0]?.id;
  assert.ok(otherPart);
  const moved = await agent.call("apply", {
    request: { ...rename(1, otherPart, "Now visible", requestId("visible"), other) },
  });
  assert.equal(moved.kind, "committed");
  assert.equal((await person.call("current", { documentId: docId })).revision, 2);
});

test("creating a character opens it in the person's window", async (t) => {
  const { person, agent } = await sessionRig(t);
  const created = "doc-created01";
  const start = {
    documentId: created,
    requestId: requestId("start"),
    starter: "frame-creature",
  } as const;
  await assert.rejects(agent.call("start", start), tagged("WindowUnavailable"));
  assert.equal((await person.call("documents", {})).length, 1);
  const window = await openWindow(person, docId);
  const result = await agent.call("start", start);
  assert.equal(result.result.kind, "committed");
  assert.equal(result.opened, true);
  assert.deepEqual(window.opened, [created]);
  const { state } = await agent.call("session.read", {});
  assert.equal(state.stamp?.documentId, created);
  assert.equal(state.activity.length, 0);
  assert.equal(
    (await person.call("session.read", {})).state.activity.at(-1)?.label,
    `Opened ${created}`,
  );
  assert.equal((await agent.call("current", { documentId: created })).revision, 1);
  await assert.rejects(agent.call("current", { documentId: docId }), tagged("NotVisible"));
  const replay = await agent.call("start", start);
  assert.equal(replay.result.kind, "replayed");
  const generated = "doc-created02";
  await window.show(docId);
  const applied = await agent.call("apply", {
    request: { ...generate(requestId("generated"), generated) },
  });
  assert.equal(applied.kind, "committed");
  assert.deepEqual(window.opened, [created, created, generated]);
  assert.equal(window.view().stamp?.documentId, generated);
  const personal = await person.call("start", {
    documentId: "doc-personal01",
    requestId: requestId("personal"),
    starter: "frame-creature",
  });
  assert.equal(personal.opened, undefined);
  assert.equal(window.view().stamp?.documentId, generated);
});
