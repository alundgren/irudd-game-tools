import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire, syncBuiltinESMExports } from "node:module";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import {
  artDigest,
  connect,
  readArtFile,
  uploadArt,
  WorkshopError,
  type WorkshopClient,
} from "@irudd/workshop/client";
import {
  startHost,
  workshopRegistry,
  type ArtCut,
  type ArtTranslator,
  type HostOptions,
  type RunningHost,
} from "@irudd/workshop/host";
import { Effect } from "effect";
import {
  assetCredits,
  assetCreditsNamespace,
  decodeWith,
  storedAssetCredits,
} from "@irudd/document";
import { createProject, openProject, restoreProject } from "@irudd/workshop";
import { ArtBrief as ArtBriefSchema, ArtReply, type artParams } from "@irudd/workshop/wire";
import type { ArtBrief, ArtEvent, MethodResults, RecipientRoute } from "@irudd/workshop/wire";
import { docId, generate, rename, request, requestId, tempDir } from "./support/fixtures.js";
import { png } from "./support/png.js";
import { openWindow, type TestWindow } from "./support/window.js";

const require = createRequire(import.meta.url);
const childProcess: unknown = require("node:child_process");
assert.ok(typeof childProcess === "object" && childProcess !== null);
const launched: string[] = [];
for (const name of ["spawn", "spawnSync", "exec", "execSync", "execFile", "execFileSync", "fork"]) {
  const original: unknown = Reflect.get(childProcess, name);
  if (typeof original !== "function") continue;
  Reflect.set(childProcess, name, function (this: unknown, ...args: unknown[]): unknown {
    launched.push(`${name} ${String(args[0])}`);
    const result: unknown = Reflect.apply(original, this, args);
    return result;
  });
}
syncBuiltinESMExports();

type ArtBriefInput = (typeof artParams)["art.request"]["Encoded"]["brief"];
type ArtReplyInput = (typeof artParams)["art.submit"]["Encoded"]["reply"];

const person = { kind: "human", id: "tester", name: "Tester" } as const;
const route = {
  transport: "claude-channel",
  host: "claude-code",
  environment: "local",
  server: "irudd",
  instance: "chn-000000000000000000000001",
} as const satisfies RecipientRoute;

interface ChannelLog {
  readonly sent: { prompt: string }[];
}

interface Rig {
  readonly root: string;
  readonly project: string;
  readonly stateDir: string;
  readonly fake: ChannelLog;
  readonly host: RunningHost;
  readonly human: WorkshopClient;
  readonly agent: WorkshopClient;
  readonly credentialFile: string;
  readonly pairingId: string;
  readonly window: TestWindow;
  close(): Promise<void>;
}

interface RigOptions {
  readonly translators?: ReadonlyArray<ArtTranslator>;
  readonly cut?: HostOptions["artCut"];
  readonly shipped?: ReadonlyArray<string>;
}

async function openRig(root: string, o: RigOptions = {}, earlier?: Rig): Promise<Rig> {
  const project = path.join(root, "project");
  const stateDir = path.join(root, "state");
  const fake: ChannelLog = { sent: [] };
  const options: HostOptions = {
    path: project,
    stateDir,
    create: { label: "Art test" },
    human: person,
    durability: "normal",
    artTranslators: o.translators ?? [],
    ...(o.cut ? { artCut: o.cut } : {}),
    ...(o.shipped ? { shippedArtwork: o.shipped } : {}),
    steeringTiming: { retryBaseMs: 20, deliverTimeoutMs: 2000 },
  };
  const host = await startHost(options);
  const human = await connect({ credential: { role: "human", project }, stateDir });
  let credentialFile = earlier?.credentialFile ?? "";
  let pairingId = earlier?.pairingId ?? "";
  if (!earlier) {
    await human.call("apply", { request: generate() });
    const pair = await human.call("pair.agent", { agent: "claude", name: "Claude" });
    credentialFile = pair.credentialFile;
    pairingId = pair.pairingId;
  }
  const agent = await connect({ credential: { role: "agent", file: credentialFile }, stateDir });
  await agent.call("inbox.watch", {
    push: "claude-channel",
    instance: route.instance,
    server: route.server,
  });
  agent.onEvent((event) => {
    if (event.event === "inbox") {
      fake.sent.push({ prompt: event.prompt });
      void agent.call("inbox.pushed", { messageId: event.messageId }).catch(() => undefined);
    }
  });
  if (!earlier) await human.call("recipient.bind", { agent: "claude", route });
  const window = await openWindow(human, docId);
  return {
    root,
    project,
    stateDir,
    fake,
    host,
    human,
    agent,
    credentialFile,
    pairingId,
    window,
    close: async () => {
      agent.close();
      human.close();
      await host.close();
    },
  };
}

async function withRig(
  name: string,
  body: (rig: Rig) => Promise<void>,
  translators: ReadonlyArray<ArtTranslator> = [],
): Promise<void> {
  const root = tempDir(`art-${name}`);
  const rig = await openRig(root, { translators });
  try {
    await body(rig);
  } finally {
    await rig.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
}

async function failsWith(promise: Promise<unknown>, tag: string): Promise<WorkshopError> {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof WorkshopError, String(error));
    assert.equal(error._tag, tag, error.message);
    return error;
  }
  assert.fail(`expected ${tag}`);
}

async function until<T>(read: () => Promise<T>, done: (v: T) => boolean, what: string): Promise<T> {
  const deadline = Date.now() + 3000;
  for (;;) {
    const value = await read();
    if (done(value)) return value;
    if (Date.now() > deadline)
      assert.fail(`timed out waiting for ${what}: ${JSON.stringify(value)}`);
    await new Promise((r) => setTimeout(r, 10));
  }
}

const committed = (result: MethodResults["apply"]): number => {
  assert.equal(result.kind, "committed", JSON.stringify(result));
  return result.kind === "committed" ? result.receipt.revision : -1;
};

async function views(rig: Rig) {
  const front = await uploadArt(
    rig.human,
    png(640, 640, [200, 120, 90], { at: 100, size: 50, rgb: [10, 10, 10] }),
  );
  const side = await uploadArt(rig.human, png(640, 640, [90, 120, 200]));
  return { front, side };
}

function brief(
  kind: ArtBrief["kind"],
  revision: number,
  attachments: ReadonlyArray<{
    readonly role: ArtBrief["attachments"][number]["role"];
    readonly digest: string;
    readonly label?: string;
  }>,
  extra: { readonly parts?: ReadonlyArray<string>; readonly height?: number } = {},
): ArtBriefInput {
  return {
    format: "irudd.art-brief",
    version: 1,
    kind,
    documentId: docId,
    revision,
    direction: "Make the head read as a heron's: long beak, narrow skull.",
    attachments,
    ...extra,
  };
}

type VariationReply = Extract<ArtReplyInput, { readonly kind: "variation" }>;
const variation = (part: string, label: string, summary = "Heron head"): VariationReply => ({
  format: "irudd.art-reply",
  version: 1,
  kind: "variation",
  summary,
  operations: [{ op: "part.rename", part, label }],
});

async function headPart(rig: Rig): Promise<string> {
  const part = (await rig.human.call("current", { documentId: docId })).document?.parts[1]?.id;
  assert.ok(part);
  return part;
}

test("an offline brief preserves its images for a human import without sending a message", async () => {
  await withRig("offline-file", async (rig) => {
    const inProcess: ArtEvent[] = [];
    const attached: ArtEvent[] = [];
    const stopHost = rig.host.onArt((event) => inProcess.push(event));
    const stopClient = rig.human.onEvent((event) => {
      if (event.event === "art.changed") attached.push(event);
    });
    await rig.human.call("subscribe", {});
    const { front } = await views(rig);
    const request = {
      agent: "offline",
      offline: true,
      requestId: requestId("file"),
      brief: brief("variation", 1, [{ role: "front", digest: front.digest }]),
    };
    const saved = await rig.human.call("art.request", request);
    assert.equal(saved.steering, null);
    assert.equal(rig.fake.sent.length, 0);
    assert.equal((await rig.human.call("art.request", request)).artId, saved.artId);
    assert.deepEqual(
      (await readArtFile(rig.human, saved.artId, front.digest)).bytes.length,
      front.byteLength,
    );
    const reply = await rig.human.call("art.submit", {
      artId: saved.artId,
      submissionId: requestId("import"),
      reply: variation(await headPart(rig), "Heron"),
    });
    assert.equal(reply.submission.state, "applied");
    assert.equal(reply.submission.via, "person-import");
    await rig.human.call("art.cancel", { artId: saved.artId });
    const notice = { t: "event", event: "art.changed", artId: saved.artId, documentId: docId };
    assert.deepEqual(inProcess, [notice, notice, notice, notice]);
    assert.deepEqual(attached, inProcess);
    stopClient();
    stopHost();
  });
});

test("a brief with attachments reaches the bound conversation and the reply is the agent's edit", async () => {
  await withRig("flow", async (rig) => {
    const { human, agent, fake } = rig;
    const { front, side } = await views(rig);
    assert.equal(front.width, 640);
    assert.equal(front.mediaType, "image/png");
    const part = await headPart(rig);
    const requested = await human.call("art.request", {
      agent: "claude",
      requestId: requestId("art"),
      brief: brief(
        "variation",
        1,
        [
          { role: "front", digest: front.digest, label: "editor front" },
          { role: "side", digest: side.digest },
        ],
        { parts: [part] },
      ),
    });
    assert.match(requested.artId, /^art-[0-9a-f]{24}$/);
    assert.equal(requested.state, "open");
    assert.deepEqual(
      requested.attachments.map((a) => [a.role, a.width, a.height, a.mediaType]),
      [
        ["front", 640, 640, "image/png"],
        ["side", 640, 640, "image/png"],
      ],
    );

    await until(
      () => human.call("steer.get", { messageId: requested.messageId }),
      (m) => m.status === "host-accepted",
      "delivery",
    );
    assert.equal(fake.sent.length, 1);
    const prompt = fake.sent[0]?.prompt ?? "";
    assert.match(prompt, /session_read \{\}/);
    assert.match(prompt, /session_wait \{"after":"<cursor>"\}/);
    assert.ok(prompt.includes(`art_brief ${JSON.stringify({ artId: requested.artId })}`));
    assert.ok(
      prompt.includes(
        `art_submit ${JSON.stringify({ artId: requested.artId, summary: "<what you made>", operations: "<document operations array>" })}`,
      ),
    );
    assert.match(prompt, new RegExp(front.digest));
    assert.doesNotMatch(prompt, /--credential|irudd art|propose_change/);

    const listed = await agent.call("art.list", {});
    assert.deepEqual(
      listed.requests.map((r) => r.artId),
      [requested.artId],
    );
    const bytes = await readArtFile(agent, requested.artId, front.digest);
    assert.equal(bytes.bytes.length, front.byteLength);
    const submitted = await agent.call("art.submit", {
      artId: requested.artId,
      submissionId: requestId("sub"),
      reply: variation(part, "Heron head"),
    });
    assert.equal(submitted.outcome, "new");
    const s = submitted.submission;
    assert.equal(s.state, "applied", JSON.stringify(s.diagnostics));
    assert.equal(s.via, "agent");
    assert.deepEqual(s.by, { kind: "agent", id: "claude", name: "Claude" });
    assert.equal(s.translator, "operations");
    assert.deepEqual(s.edit && { status: s.edit.status, revision: s.edit.revision }, {
      status: "applied",
      revision: 2,
    });
    assert.deepEqual(s.source, { baseRevision: 1, headAtSubmit: 1, stale: false });
    assert.equal(submitted.request.state, "answered");

    const inspected = await human.call("inspect", { documentId: docId });
    assert.equal(inspected.revision, 2);
    const revision = inspected.history.find((h) => h.revision === 2);
    assert.equal(revision?.author.id, "claude");
    assert.equal(revision?.requestId, s.edit?.requestId);
    assert.equal(inspected.document?.parts.find((p) => p.id === part)?.label, "Heron head");
    const linked = await human.call("steer.get", { messageId: requested.messageId });
    assert.equal(linked.status, "applied");
    assert.equal(linked.acknowledged?.agent, "claude");
    assert.equal(linked.applied?.revision, 2);
    committed(await human.call("apply", { request: request(2, { type: "undo", target: 2 }) }));
    const undone = await human.call("current", { documentId: docId });
    assert.notEqual(undone.document?.parts.find((p) => p.id === part)?.label, "Heron head");
  });
});

test("a retried reply replays, a changed one conflicts and a repeated one is a duplicate", async () => {
  await withRig("dedupe", async (rig) => {
    const { human, agent } = rig;
    const { front } = await views(rig);
    const part = await headPart(rig);
    const r = await human.call("art.request", {
      agent: "claude",
      requestId: requestId("art"),
      brief: brief("variation", 1, [{ role: "front", digest: front.digest }]),
    });
    const id = requestId("sub");
    const first = await agent.call("art.submit", {
      artId: r.artId,
      submissionId: id,
      reply: variation(part, "Heron"),
    });
    const again = await agent.call("art.submit", {
      artId: r.artId,
      submissionId: id,
      reply: variation(part, "Heron"),
    });
    assert.equal(again.outcome, "replayed");
    assert.deepEqual(again.submission.edit, first.submission.edit);
    await failsWith(
      agent.call("art.submit", {
        artId: r.artId,
        submissionId: id,
        reply: variation(part, "Egret"),
      }),
      "RequestConflict",
    );
    const duplicate = await agent.call("art.submit", {
      artId: r.artId,
      submissionId: requestId("sub"),
      reply: variation(part, "Heron"),
    });
    assert.equal(duplicate.submission.duplicateOf, id);
    assert.deepEqual(duplicate.submission.edit, first.submission.edit);
    const inspected = await human.call("inspect", { documentId: docId });
    assert.equal(inspected.revision, 2, "a duplicate applies nothing new");
    const same = await human.call("art.request", {
      agent: "claude",
      requestId: r.requestId,
      brief: r.brief,
    });
    assert.equal(same.artId, r.artId);
    await failsWith(
      human.call("art.request", {
        agent: "claude",
        requestId: r.requestId,
        brief: { ...r.brief, direction: "other" },
      }),
      "RequestConflict",
    );
  });
});

test("a reply after a manual edit applies on the current head and the person can undo it", async () => {
  await withRig("stale", async (rig) => {
    const { human, agent } = rig;
    const { front } = await views(rig);
    const part = await headPart(rig);
    const r = await human.call("art.request", {
      agent: "claude",
      requestId: requestId("art"),
      brief: brief("variation", 1, [{ role: "front", digest: front.digest }]),
    });
    committed(await human.call("apply", { request: rename(1, part, "Person's skull") }));
    const s = (
      await agent.call("art.submit", {
        artId: r.artId,
        submissionId: requestId("sub"),
        reply: variation(part, "Heron head"),
      })
    ).submission;
    assert.equal(s.state, "applied", JSON.stringify(s.diagnostics));
    assert.deepEqual(s.source, { baseRevision: 1, headAtSubmit: 2, stale: true });
    assert.equal(s.edit?.revision, 3);
    const current = await human.call("current", { documentId: docId });
    assert.equal(current.document?.parts.find((p) => p.id === part)?.label, "Heron head");
    committed(await human.call("apply", { request: request(3, { type: "undo", target: 3 }) }));
    const undone = await human.call("current", { documentId: docId });
    assert.equal(undone.document?.parts.find((p) => p.id === part)?.label, "Person's skull");
    const view = await human.call("art.get", { artId: r.artId });
    assert.equal(view.submissions[0]?.edit?.status, "applied");
    assert.equal(view.stale, true);
  });
});

test("an agent's reply waits for its character to be open in the window", async () => {
  await withRig("visible", async (rig) => {
    const { human, agent, window } = rig;
    const { front } = await views(rig);
    const part = await headPart(rig);
    const r = await human.call("art.request", {
      agent: "claude",
      requestId: requestId("art"),
      brief: brief("variation", 1, [{ role: "front", digest: front.digest }]),
    });
    const submissionId = requestId("sub");
    const submit = () =>
      agent.call("art.submit", { artId: r.artId, submissionId, reply: variation(part, "Heron") });
    await window.show(null);
    await failsWith(submit(), "NotVisible");
    await window.close();
    await failsWith(submit(), "WindowUnavailable");
    const none = await human.call("art.get", { artId: r.artId });
    assert.equal(none.submissions.length, 0, "a refused reply records nothing");
    assert.equal((await human.call("current", { documentId: docId })).revision, 1);
    await openWindow(human, docId);
    const applied = await submit();
    assert.equal(applied.outcome, "new");
    assert.equal(applied.submission.state, "applied");
    assert.equal((await human.call("current", { documentId: docId })).revision, 2);
  });
});

test("invalid replies are recorded with diagnostics and apply nothing", async () => {
  await withRig("invalid", async (rig) => {
    const { human, agent } = rig;
    const { front } = await views(rig);
    const part = await headPart(rig);
    const r = await human.call("art.request", {
      agent: "claude",
      requestId: requestId("art"),
      brief: brief("variation", 1, [{ role: "front", digest: front.digest }]),
    });
    const wrongKind = await agent.call("art.submit", {
      artId: r.artId,
      submissionId: requestId("sub"),
      reply: {
        format: "irudd.art-reply",
        version: 1,
        kind: "depth",
        summary: "depth",
        image: front.digest,
      },
    });
    assert.equal(wrongKind.submission.state, "rejected");
    assert.deepEqual(wrongKind.submission.diagnostics[0]?.path, ["reply", "kind"]);
    const badOp = await agent.call("art.submit", {
      artId: r.artId,
      submissionId: requestId("sub"),
      reply: {
        ...variation(part, "x"),
        operations: [{ op: "part.rename", part: "p-nothing-here", label: "x" }],
      },
    });
    assert.equal(badOp.submission.state, "rejected");
    assert.ok(badOp.submission.diagnostics.length > 0);
    assert.equal(decodeWith(ArtReply, { kind: "variation" }).ok, false);
    assert.equal((await human.call("current", { documentId: docId })).revision, 1);
    assert.equal((await human.call("art.get", { artId: r.artId })).state, "open");
    const good = await agent.call("art.submit", {
      artId: r.artId,
      submissionId: requestId("sub"),
      reply: variation(part, "Heron"),
    });
    assert.equal(good.submission.state, "applied");
    await failsWith(
      human.call("art.request", {
        agent: "claude",
        requestId: requestId("art"),
        brief: brief("trace", 1, [{ role: "front", digest: "sha256:" + "0".repeat(64) }]),
      }),
      "ArtRejected",
    );
    await failsWith(
      human.call("art.request", {
        agent: "claude",
        requestId: requestId("art"),
        brief: brief("variation", 9, []),
      }),
      "ArtRejected",
    );
  });
});

test("a cancelled request refuses later replies", async () => {
  await withRig("cancel", async (rig) => {
    const { human, agent } = rig;
    const { front } = await views(rig);
    const part = await headPart(rig);
    const r = await human.call("art.request", {
      agent: "claude",
      requestId: requestId("art"),
      brief: brief("variation", 1, [{ role: "front", digest: front.digest }]),
    });
    await agent.call("inbox.ack", { messageId: r.messageId });
    const cancelled = await agent.call("art.cancel", { artId: r.artId });
    assert.equal(cancelled.state, "cancelled");
    assert.match(cancelled.closed?.detail ?? "", /after the agent read the brief/);
    await failsWith(
      agent.call("art.submit", {
        artId: r.artId,
        submissionId: requestId("sub"),
        reply: variation(part, "Heron"),
      }),
      "ArtClosed",
    );
    assert.equal((await agent.call("art.list", {})).requests.length, 0);
    assert.equal((await agent.call("art.list", { all: true })).requests.length, 1);
  });
});

test("only the brief's pairing sees and answers it", async () => {
  await withRig("pairing", async (rig) => {
    const { human, agent } = rig;
    const { front } = await views(rig);
    const part = await headPart(rig);
    const r = await human.call("art.request", {
      agent: "claude",
      requestId: requestId("art"),
      brief: brief("variation", 1, [{ role: "front", digest: front.digest }]),
    });
    const other = await human.call("pair.agent", { agent: "codex" });
    const codex = await connect({
      credential: { role: "agent", file: other.credentialFile },
      stateDir: rig.stateDir,
    });
    try {
      assert.equal((await codex.call("art.list", {})).requests.length, 0);
      await failsWith(codex.call("art.get", { artId: r.artId }), "ArtMissing");
      await failsWith(
        codex.call("art.read", { artId: r.artId, digest: front.digest }),
        "ArtMissing",
      );
      await failsWith(
        codex.call("art.submit", {
          artId: r.artId,
          submissionId: requestId("sub"),
          reply: variation(part, "Heron"),
        }),
        "ArtMissing",
      );
    } finally {
      codex.close();
    }
    await human.call("pair.agent", { agent: "claude" });
    await failsWith(
      agent.call("art.submit", {
        artId: r.artId,
        submissionId: requestId("sub"),
        reply: variation(part, "Heron"),
      }),
      "CredentialRejected",
    );
  });
});

test("turnaround, trace and depth replies are checked; without a translator they are recorded", async () => {
  await withRig("kinds", async (rig) => {
    const { human, agent } = rig;
    const { front, side } = await views(rig);
    const caps = await agent.call("art.capabilities", {});
    assert.equal(caps.producer, "paired-agent");
    const apply = Object.fromEntries(caps.kinds.map((k) => [k.kind, k.apply.available]));
    assert.deepEqual(apply, { variation: true, turnaround: false, trace: false, depth: false });
    assert.match(
      caps.kinds.find((k) => k.kind === "depth")?.apply.reason ?? "",
      /has no depth translator/,
    );

    const depth = await human.call("art.request", {
      agent: "claude",
      requestId: requestId("art"),
      brief: brief("depth", 1, [
        { role: "front", digest: front.digest },
        { role: "side", digest: side.digest },
      ]),
    });
    const wide = await uploadArt(agent, png(800, 400, [128, 128, 128]));
    const misframed = await agent.call("art.submit", {
      artId: depth.artId,
      submissionId: requestId("sub"),
      reply: {
        format: "irudd.art-reply",
        version: 1,
        kind: "depth",
        summary: "depth",
        image: wide.digest,
      },
    });
    assert.equal(misframed.submission.state, "rejected");
    assert.match(misframed.submission.diagnostics[0]?.message ?? "", /frame it like/);
    const gray = await uploadArt(
      agent,
      png(640, 640, [120, 120, 120], { at: 300, size: 40, rgb: [245, 245, 245] }),
    );
    const recorded = await agent.call("art.submit", {
      artId: depth.artId,
      submissionId: requestId("sub"),
      reply: {
        format: "irudd.art-reply",
        version: 1,
        kind: "depth",
        summary: "depth",
        image: gray.digest,
      },
    });
    assert.equal(recorded.submission.state, "recorded");
    assert.deepEqual(
      recorded.submission.files.map((f) => [f.width, f.height]),
      [[640, 640]],
    );
    assert.equal(recorded.request.apply.available, false);
    assert.equal(
      (await readArtFile(human, depth.artId, gray.digest)).bytes.length,
      gray.byteLength,
    );

    const trace = await human.call("art.request", {
      agent: "claude",
      requestId: requestId("art"),
      brief: brief(
        "trace",
        1,
        [
          { role: "front", digest: front.digest },
          { role: "side", digest: side.digest },
        ],
        { height: 1.2 },
      ),
    });
    const outline = [
      [0.4, 0.1],
      [0.6, 0.1],
      [0.6, 0.9],
      [0.4, 0.9],
    ] as const;
    const map = {
      format: "irudd.trace-map.v1" as const,
      height: 1.2,
      regions: [
        { id: "body", method: "loft" as const, front: outline, side: outline },
        { id: "head", parent: "body", method: "loft" as const, front: outline, side: outline },
      ],
    };
    const traced = await agent.call("art.submit", {
      artId: trace.artId,
      submissionId: requestId("sub"),
      reply: {
        format: "irudd.art-reply",
        version: 1,
        kind: "trace",
        summary: "two regions",
        traceMap: map,
      },
    });
    assert.equal(traced.submission.state, "recorded");
    const cycle = decodeWith(ArtReply, {
      format: "irudd.art-reply",
      version: 1,
      kind: "trace",
      summary: "cycle",
      traceMap: { ...map, regions: [{ ...map.regions[0], parent: "head" }, map.regions[1]] },
    });
    assert.equal(cycle.ok, false);
    assert.match(cycle.ok ? "" : (cycle.diagnostics[0]?.message ?? ""), /cycle/);

    const sheet = await uploadArt(
      human,
      png(1024, 1024, [255, 0, 255], { at: 200, size: 300, rgb: [40, 90, 60] }),
    );
    const depthImport = await human.call("art.submit", {
      artId: depth.artId,
      submissionId: requestId("imp"),
      reply: {
        format: "irudd.art-reply",
        version: 1,
        kind: "depth",
        summary: "imported",
        image: sheet.digest,
      },
    });
    assert.equal(depthImport.submission.via, "person-import");
    assert.equal(depthImport.submission.pairingId, null);
  });
});

test("a trace brief's intent picks its translator; a brief without one fits as before", async () => {
  await withRig("intents-bare", async (rig) => {
    const trace = (await rig.agent.call("art.capabilities", {})).kinds.find(
      (k) => k.kind === "trace",
    );
    assert.deepEqual(
      trace?.intents?.map((i) => [i.intent, i.apply.available]),
      [
        ["fit", false],
        ["build", false],
        ["character", false],
      ],
    );
    assert.match(trace?.intents?.[1]?.apply.reason ?? "", /no trace build translator/);
    const { front, side } = await views(rig);
    const attached = [
      { role: "front" as const, digest: front.digest },
      { role: "side" as const, digest: side.digest },
    ];
    const depth = decodeWith(ArtBriefSchema, { ...brief("depth", 1, attached), intent: "build" });
    assert.equal(depth.ok, false);
    assert.match(depth.ok ? "" : (depth.diagnostics[0]?.message ?? ""), /Only a trace brief/);
    await assert.rejects(
      rig.human.call("art.request", {
        agent: "claude",
        requestId: requestId("art"),
        brief: { ...brief("depth", 1, attached), intent: "build" },
      }),
      /Only a trace brief/,
    );
  });

  const calls: string[] = [];
  const fit: ArtTranslator = {
    kind: "trace",
    id: "fixture-fit",
    guidance: ["Fit guidance."],
    check: () => {
      calls.push("fit check");
      return undefined;
    },
    translate: ({ brief: b }) => {
      calls.push("fit");
      return [{ op: "part.rename", part: b.parts?.[0] ?? "", label: "Fitted" }];
    },
  };
  const build: ArtTranslator = {
    kind: "trace",
    intent: "build",
    id: "fixture-build",
    guidance: ["Build guidance."],
    check: (b) => {
      calls.push("build check");
      return b.parts?.length === 1 ? undefined : "Select a painted part of the sheet to build on.";
    },
    translate: ({ brief: b }) => {
      calls.push("build");
      return {
        operations: [{ op: "part.rename", part: b.parts?.[0] ?? "", label: "Built" }],
        notes: ["Not built: fin (outside the sheet)."],
      };
    },
  };
  await withRig(
    "intents",
    async (rig) => {
      const { human, agent } = rig;
      const { front, side } = await views(rig);
      const attached = [
        { role: "front" as const, digest: front.digest },
        { role: "side" as const, digest: side.digest },
      ];
      const part = await headPart(rig);
      const trace = (await agent.call("art.capabilities", {})).kinds.find(
        (k) => k.kind === "trace",
      );
      assert.equal(trace?.apply.translator, "fixture-fit", "the kind's apply is the default fit");
      assert.deepEqual(
        trace?.intents?.map((i) => [i.intent, i.apply.translator]),
        [
          ["fit", "fixture-fit"],
          ["build", "fixture-build"],
          ["character", null],
        ],
      );
      await failsWith(
        human.call("art.request", {
          agent: "claude",
          requestId: requestId("art"),
          brief: { ...brief("trace", 1, attached), intent: "build" },
        }),
        "ArtRejected",
      );
      assert.deepEqual(calls, ["build check"]);
      const built = await human.call("art.request", {
        agent: "claude",
        requestId: requestId("art"),
        brief: { ...brief("trace", 1, attached, { parts: [part] }), intent: "build" },
      });
      assert.equal(built.brief.intent, "build");
      assert.equal(built.apply.translator, "fixture-build");
      await until(
        () => human.call("steer.get", { messageId: built.messageId }),
        (m) => m.status === "host-accepted",
        "build instructions",
      );
      const prompt = rig.fake.sent.at(-1)?.prompt ?? "";
      assert.match(prompt, /Intent: build/);
      assert.match(prompt, /Build guidance\./);
      assert.match(prompt, /becomes a new editable part/);
      assert.doesNotMatch(prompt, /Fit guidance\./);
      const fitted = await human.call("art.request", {
        agent: "claude",
        requestId: requestId("art"),
        brief: brief("trace", 1, attached, { parts: [part] }),
      });
      assert.equal("intent" in fitted.brief, false);
      assert.equal(fitted.apply.translator, "fixture-fit");
      await until(
        () => human.call("steer.get", { messageId: fitted.messageId }),
        (m) => m.status === "host-accepted",
        "fit instructions",
      );
      assert.match(rig.fake.sent.at(-1)?.prompt ?? "", /Fit guidance\./);
      assert.doesNotMatch(rig.fake.sent.at(-1)?.prompt ?? "", /Intent: build/);

      const map = {
        format: "irudd.trace-map.v1" as const,
        height: 1.2,
        regions: [
          {
            id: "fin",
            method: "volume" as const,
            front: [
              [0.4, 0.1],
              [0.6, 0.1],
              [0.6, 0.9],
              [0.4, 0.9],
            ] as const,
            side: [
              [0.4, 0.1],
              [0.6, 0.1],
              [0.6, 0.9],
              [0.4, 0.9],
            ] as const,
          },
        ],
      };
      const reply = {
        format: "irudd.art-reply" as const,
        version: 1 as const,
        kind: "trace" as const,
        summary: "A fin",
        traceMap: map,
      };
      calls.length = 0;
      const answer = await agent.call("art.submit", {
        artId: built.artId,
        submissionId: requestId("sub"),
        reply,
      });
      assert.equal(answer.submission.state, "applied");
      assert.equal(answer.submission.translator, "fixture-build");
      const fitAnswer = await agent.call("art.submit", {
        artId: fitted.artId,
        submissionId: requestId("sub"),
        reply,
      });
      assert.equal(fitAnswer.submission.translator, "fixture-fit");
      assert.deepEqual(calls, ["build", "fit"]);
      const history = (await human.call("inspect", { documentId: docId })).history;
      const summary = (id: string | undefined) => history.find((h) => h.requestId === id)?.summary;
      assert.equal(
        summary(answer.submission.edit?.requestId),
        `trace for ${built.artId}: A fin (Not built: fin (outside the sheet).)`,
      );
    },
    [fit, build],
  );
});

test("a registered turnaround translator applies the repaint; a small or non-square sheet is refused", async () => {
  const repaint: ArtTranslator = {
    kind: "turnaround",
    id: "fixture-repaint",
    translate: ({ files }) => [
      {
        op: "asset.add",
        asset: {
          digest: files[0]?.digest ?? "",
          mediaType: files[0]?.mediaType ?? "",
          byteLength: files[0]?.byteLength ?? 0,
          role: "paint-atlas",
        },
      },
    ],
  };
  await withRig(
    "turnaround",
    async (rig) => {
      const { human, agent } = rig;
      const { front } = await views(rig);
      await failsWith(
        human.call("art.request", {
          agent: "claude",
          requestId: requestId("art"),
          brief: brief("turnaround", 1, [{ role: "whole", digest: front.digest }], {
            parts: [await headPart(rig)],
          }),
        }),
        "ArtRejected",
      );
      assert.equal(
        (await agent.call("art.capabilities", {})).kinds.find((k) => k.kind === "turnaround")?.apply
          .translator,
        "fixture-repaint",
      );
      assert.equal(rig.fake.sent.length, 0);
    },
    [repaint],
  );
});

const fixtureRepaint: ArtTranslator = {
  kind: "turnaround",
  id: "fixture-repaint",
  translate: ({ brief, files }) => {
    const f = files[0];
    if (!f) throw new Error("no sheet");
    return [
      {
        op: "asset.add",
        asset: {
          digest: f.digest,
          mediaType: f.mediaType,
          byteLength: f.byteLength,
          role: "paint-atlas",
        },
      },
      ...(brief.parts ?? []).map((part) => ({
        op: "part.set",
        part,
        set: { paint: { atlas: f.digest } },
      })),
    ];
  },
};

let sheets = 0;
const sheetPng = () => {
  sheets += 1;
  return png(1024, 1024, [255, 0, 255], { at: 100 + sheets * 7, size: 300, rgb: [30, 60, 90] });
};

async function paintHead(rig: Rig, revision: number) {
  const sheet = await uploadArt(rig.human, sheetPng());
  const part = await headPart(rig);
  const head = committed(
    await rig.human.call("apply", {
      request: request(revision, {
        type: "edit",
        ops: [
          {
            op: "asset.add",
            asset: {
              digest: sheet.digest,
              mediaType: "image/png",
              byteLength: sheet.byteLength,
              role: "paint-atlas",
            },
          },
          { op: "part.set", part, set: { paint: { atlas: sheet.digest } } },
        ],
      }),
    }),
  );
  return { part, sheet, head };
}

type TurnaroundReply = Extract<ArtReplyInput, { readonly kind: "turnaround" }>;
const turnaround = (
  image: string,
  summary: string,
  attribution?: TurnaroundReply["attribution"],
): TurnaroundReply => ({
  format: "irudd.art-reply",
  version: 1,
  kind: "turnaround",
  summary,
  image,
  ...(attribution ? { attribution } : {}),
});

const applied = (result: MethodResults["art.submit"]): number => {
  assert.equal(result.submission.state, "applied", JSON.stringify(result.submission));
  assert.equal(result.submission.edit?.status, "applied");
  return result.submission.edit?.revision ?? -1;
};

test("a turnaround brief's source sheet must be the sheet its regions paint from at that revision", async () => {
  await withRig(
    "source-sheet",
    async (rig) => {
      const { human } = rig;
      const { front } = await views(rig);
      const first = await paintHead(rig, 1);
      const turn = (revision: number, sheet: string) =>
        human.call("art.request", {
          agent: "claude",
          requestId: requestId("art"),
          brief: brief(
            "turnaround",
            revision,
            [
              { role: "whole", digest: front.digest },
              { role: "source-sheet", digest: sheet },
            ],
            { parts: [first.part] },
          ),
        });
      const wrong = await failsWith(turn(first.head, front.digest), "ArtRejected");
      assert.match(wrong.message, /Attachment 2 is not the source sheet/);
      assert.match(wrong.message, new RegExp(first.sheet.digest));
      assert.equal((await turn(first.head, first.sheet.digest)).state, "open");

      const second = await paintHead(rig, first.head);
      assert.equal((await turn(first.head, first.sheet.digest)).state, "open");
      await failsWith(turn(second.head, first.sheet.digest), "ArtRejected");
      assert.equal((await turn(second.head, second.sheet.digest)).state, "open");
      assert.equal(rig.fake.sent.length, 3, "refused briefs are never sent");
    },
    [fixtureRepaint],
  );
});

test("applied artwork carries its credits through backup, restore and a portable archive", async () => {
  const backupDir = tempDir("art-credits-backup");
  const backup = path.join(backupDir, "copy.irudd-backup");
  const root = tempDir("art-credits");
  const bundled = sheetPng();
  const rig = await openRig(root, { translators: [fixtureRepaint], shipped: [artDigest(bundled)] });
  let archive: Uint8Array = new Uint8Array();
  let credited: unknown;
  try {
    const { human, agent } = rig;
    const { front } = await views(rig);
    const painted = await paintHead(rig, 1);
    const ask = (
      revision: number,
      sheet: string,
      kind: "turnaround" | "variation" = "turnaround",
    ) =>
      human.call("art.request", {
        agent: "claude",
        requestId: requestId("art"),
        brief:
          kind === "turnaround"
            ? brief(
                "turnaround",
                revision,
                [
                  { role: "whole", digest: front.digest },
                  { role: "source-sheet", digest: sheet },
                ],
                { parts: [painted.part] },
              )
            : brief("variation", revision, [{ role: "whole", digest: front.digest }]),
      });
    const credits = async () => {
      const doc = (await human.call("current", { documentId: docId })).document;
      assert.ok(doc);
      return { doc, credits: assetCredits(doc), stored: storedAssetCredits(doc) };
    };

    const byAgent = await ask(painted.head, painted.sheet.digest);
    const made = await uploadArt(agent, sheetPng());
    const agentReply = await agent.call("art.submit", {
      artId: byAgent.artId,
      submissionId: requestId("sub"),
      reply: turnaround(made.digest, "Oilskin repaint", {
        author: "the conversation's image tool",
        credit: "Oilskin repaint generated for the marsh walker",
        license: "CC0-1.0",
        source: "image tool in the paired conversation",
      }),
    });
    let head = applied(agentReply);

    const byPerson = await ask(head, made.digest);
    const imported = await uploadArt(human, sheetPng());
    const personReply = await human.call("art.submit", {
      artId: byPerson.artId,
      submissionId: requestId("imp"),
      reply: turnaround(imported.digest, "Scanned linen", {
        author: "Ada Weaver",
        credit: "Linen scan by Ada Weaver",
        license: "CC-BY-4.0",
      }),
    });
    assert.equal(personReply.submission.via, "person-import");
    head = applied(personReply);
    const both = await credits();
    assert.deepEqual(both.credits.get(made.digest), {
      digest: made.digest,
      via: "paired-agent",
      submittedBy: { kind: "agent", id: "claude", name: "Claude" },
      art: { id: byAgent.artId, kind: "turnaround" },
      summary: "Oilskin repaint",
      author: "the conversation's image tool",
      credit: "Oilskin repaint generated for the marsh walker",
      license: "CC0-1.0",
      source: "image tool in the paired conversation",
    });
    const scan = both.credits.get(imported.digest);
    assert.deepEqual(scan?.submittedBy, person, "the person submitted the bytes");
    assert.equal(scan?.author, "Ada Weaver", "someone else made them");
    assert.equal(scan?.via, "person-import");

    const reuse = await ask(head, imported.digest);
    const reused = await human.call("art.submit", {
      artId: reuse.artId,
      submissionId: requestId("imp"),
      reply: turnaround(made.digest, "Back to oilskin", { author: "Somebody else" }),
    });
    head = applied(reused);
    const shippedAsk = await ask(head, made.digest);
    const shippedSheet = await uploadArt(agent, bundled);
    const shippedReply = await agent.call("art.submit", {
      artId: shippedAsk.artId,
      submissionId: requestId("sub"),
      reply: turnaround(shippedSheet.digest, "Bundled sheet", { author: "Claude" }),
    });
    head = applied(shippedReply);
    const kept = await credits();
    assert.equal(kept.credits.get(made.digest)?.author, "the conversation's image tool");
    assert.equal(kept.credits.get(made.digest)?.submittedBy.id, "claude");
    assert.equal(kept.credits.has(shippedSheet.digest), false, "shipped bytes keep their origin");
    assert.ok(kept.doc.assets.some((a) => a.digest === shippedSheet.digest));

    const removal = await ask(head, shippedSheet.digest, "variation");
    const removed = await agent.call("art.submit", {
      artId: removal.artId,
      submissionId: requestId("sub"),
      reply: {
        format: "irudd.art-reply",
        version: 1,
        kind: "variation",
        summary: "drop the unused linen scan",
        operations: [{ op: "asset.remove", digest: imported.digest }],
      },
    });
    head = applied(removed);
    const after = await credits();
    assert.deepEqual(
      after.stored.map((c) => c.digest),
      [made.digest],
      "the removed picture's credit is gone from the stored record",
    );

    const forged = await ask(head, shippedSheet.digest, "variation");
    const refused = await agent.call("art.submit", {
      artId: forged.artId,
      submissionId: requestId("sub"),
      reply: {
        format: "irudd.art-reply",
        version: 1,
        kind: "variation",
        summary: "forged credit",
        operations: [{ op: "extension.set", namespace: assetCreditsNamespace, value: null }],
      },
    });
    assert.equal(refused.submission.state, "rejected");
    assert.match(refused.submission.diagnostics[0]?.message ?? "", /host writes/);

    const text = JSON.stringify(after.doc);
    for (const secret of [
      rig.pairingId,
      byAgent.messageId,
      route.instance,
      rig.credentialFile,
      "heron",
    ])
      assert.ok(!text.includes(secret), `the document holds ${secret}`);

    credited = after.doc.extensions[assetCreditsNamespace];
    assert.ok(credited);
    await Effect.runPromise(rig.host.project.backup(backup));
    archive = await Effect.runPromise(rig.host.project.exportArchive(docId));
  } finally {
    await rig.close();
    fs.rmSync(root, { recursive: true, force: true });
  }

  const restored = path.join(tempDir("art-credits-restored"), "project");
  const other = tempDir("art-credits-archive");
  try {
    const fromBackup = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          yield* restoreProject({ backup, path: restored, registry: workshopRegistry() });
          const project = yield* openProject({ path: restored, registry: workshopRegistry() });
          return (yield* project.current(docId)).document?.extensions[assetCreditsNamespace];
        }),
      ),
    );
    assert.deepEqual(fromBackup, credited, "a restored backup keeps the credits");
    const fromArchive = await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const project = yield* createProject({
            path: other,
            label: "Receiver",
            registry: workshopRegistry(),
          });
          const session = yield* project.session({ actor: person });
          yield* session.importArchive(archive);
          return (yield* project.current(docId)).document?.extensions[assetCreditsNamespace];
        }),
      ),
    );
    assert.deepEqual(fromArchive, credited, "an imported archive keeps the credits");
  } finally {
    for (const dir of [backupDir, path.dirname(restored), other])
      fs.rmSync(dir, { recursive: true, force: true });
  }
});

const repaintBrief = (
  rig: Rig,
  front: string,
  revision: number,
  sheet: string,
  parts: ReadonlyArray<string>,
) =>
  rig.human.call("art.request", {
    agent: "claude",
    requestId: requestId("art"),
    brief: brief(
      "turnaround",
      revision,
      [
        { role: "whole", digest: front },
        { role: "source-sheet", digest: sheet },
      ],
      { parts },
    ),
  });

const currentDoc = async (rig: Rig) => {
  const doc = (await rig.human.call("current", { documentId: docId })).document;
  assert.ok(doc);
  return doc;
};

test("repaints from briefs on the same revision merge their credits; the latest repaint of a region wins", async () => {
  await withRig(
    "concurrent-credits",
    async (rig) => {
      const { human, agent } = rig;
      const { front } = await views(rig);
      const doc = await currentDoc(rig);
      const [a, b] = [doc.parts[1]?.id, doc.parts[2]?.id];
      assert.ok(a && b);
      const s1 = await uploadArt(human, sheetPng());
      const s2 = await uploadArt(human, sheetPng());
      const add = (s: { digest: string; byteLength: number }) =>
        ({
          op: "asset.add",
          asset: {
            digest: s.digest,
            mediaType: "image/png",
            byteLength: s.byteLength,
            role: "paint-atlas",
          },
        }) as const;
      const painted = committed(
        await human.call("apply", {
          request: request(1, {
            type: "edit",
            ops: [
              add(s1),
              add(s2),
              { op: "part.set", part: a, set: { paint: { atlas: s1.digest } } },
              { op: "part.set", part: b, set: { paint: { atlas: s2.digest } } },
            ],
          }),
        }),
      );
      const reply = async (artId: string, maker: string) => {
        const made = await uploadArt(agent, sheetPng());
        const s = await agent.call("art.submit", {
          artId,
          submissionId: requestId("sub"),
          reply: turnaround(made.digest, `repaint by ${maker}`, { author: maker }),
        });
        applied(s);
        return { digest: made.digest };
      };
      const first = await reply(
        (await repaintBrief(rig, front.digest, painted, s1.digest, [a])).artId,
        "Ada",
      );
      const second = await reply(
        (await repaintBrief(rig, front.digest, painted, s2.digest, [b])).artId,
        "Bo",
      );
      const third = await reply(
        (await repaintBrief(rig, front.digest, painted, s1.digest, [a])).artId,
        "Cy",
      );
      const repainted = await currentDoc(rig);
      const merged = assetCredits(repainted);
      assert.equal(merged.get(first.digest)?.author, "Ada");
      assert.equal(merged.get(second.digest)?.author, "Bo");
      assert.equal(merged.get(third.digest)?.author, "Cy");
      assert.ok(JSON.stringify(repainted.parts.find((p) => p.id === a)).includes(third.digest));
      assert.ok(JSON.stringify(repainted.parts.find((p) => p.id === b)).includes(second.digest));
    },
    [fixtureRepaint],
  );
});

test("a manual removal retires a picture's credit, undo restores it, and the same bytes later carry their new maker", async () => {
  await withRig(
    "removed-credit",
    async (rig) => {
      const { human, agent } = rig;
      const { front } = await views(rig);
      const painted = await paintHead(rig, 1);
      const made = await uploadArt(agent, sheetPng());
      const byAgent = await agent.call("art.submit", {
        artId: (
          await repaintBrief(rig, front.digest, painted.head, painted.sheet.digest, [painted.part])
        ).artId,
        submissionId: requestId("sub"),
        reply: turnaround(made.digest, "first", { author: "Original Maker", license: "CC-BY-4.0" }),
      });
      let head = applied(byAgent);
      const scan = await uploadArt(human, sheetPng());
      const imported = await human.call("art.submit", {
        artId: (await repaintBrief(rig, front.digest, head, made.digest, [painted.part])).artId,
        submissionId: requestId("imp"),
        reply: turnaround(scan.digest, "scan", { author: "Ada Weaver" }),
      });
      head = applied(imported);

      const remove = () =>
        human.call("apply", {
          request: request(head, {
            type: "edit",
            ops: [{ op: "asset.remove", digest: made.digest }],
          }),
        });
      const removedAt = committed(await remove());
      head = removedAt;
      let doc = await currentDoc(rig);
      assert.deepEqual(
        storedAssetCredits(doc).map((c) => c.author),
        ["Ada Weaver"],
        "the removed picture's credit left with it",
      );
      head = committed(
        await human.call("apply", { request: request(head, { type: "undo", target: removedAt }) }),
      );
      doc = await currentDoc(rig);
      assert.equal(
        assetCredits(doc).get(made.digest)?.author,
        "Original Maker",
        "undo restores it",
      );
      assert.equal(assetCredits(doc).get(scan.digest)?.author, "Ada Weaver");

      head = committed(await remove());
      const again = await human.call("art.submit", {
        artId: (await repaintBrief(rig, front.digest, head, scan.digest, [painted.part])).artId,
        submissionId: requestId("imp"),
        reply: turnaround(made.digest, "reimport", { author: "Someone New", license: "CC0-1.0" }),
      });
      head = applied(again);
      const credit = assetCredits(await currentDoc(rig)).get(made.digest);
      assert.equal(credit?.author, "Someone New", "no credit is inherited from before the removal");
      assert.equal(credit?.via, "person-import");
      assert.equal(credit?.license, "CC0-1.0");
    },
    [fixtureRepaint],
  );
});

test("a record holding stale credits is compacted without losing the new one; an unreadable record is refused", async () => {
  await withRig(
    "stale-credits",
    async (rig) => {
      const { human, agent } = rig;
      const { front } = await views(rig);
      const painted = await paintHead(rig, 1);
      const made = await uploadArt(agent, sheetPng());
      const stale = (digest: string, author: string) => ({
        digest,
        via: "person-import",
        submittedBy: person,
        art: { id: "art-old", kind: "turnaround" },
        summary: "old",
        author,
      });
      const old = [
        stale(made.digest, "Stale Maker"),
        ...Array.from({ length: 63 }, (_, i) =>
          stale("sha256:" + i.toString(16).padStart(64, "0"), `Old ${i}`),
        ),
      ].sort((x, y) => (x.digest < y.digest ? -1 : 1));
      const setRecord = (revision: number, value: unknown) =>
        human.call("apply", {
          request: request(revision, {
            type: "edit",
            ops: [{ op: "extension.set", namespace: assetCreditsNamespace, value }],
          }),
        });
      let head = committed(
        await setRecord(painted.head, { format: "irudd.asset-credits", version: 1, assets: old }),
      );
      const s = await agent.call("art.submit", {
        artId: (await repaintBrief(rig, front.digest, head, painted.sheet.digest, [painted.part]))
          .artId,
        submissionId: requestId("sub"),
        reply: turnaround(made.digest, "65th", { author: "New Maker" }),
      });
      head = applied(s);
      const doc = await currentDoc(rig);
      assert.deepEqual(
        storedAssetCredits(doc).map((c) => [c.digest, c.author]),
        [[made.digest, "New Maker"]],
        "stale entries are compacted and the new credit replaces the stale one for its bytes",
      );

      const broken = { format: "irudd.asset-credits", version: 1, assets: "unreadable" };
      head = committed(await setRecord(head, broken));
      const other = await uploadArt(agent, sheetPng());
      const refused = await agent.call("art.submit", {
        artId: (await repaintBrief(rig, front.digest, head, made.digest, [painted.part])).artId,
        submissionId: requestId("sub"),
        reply: turnaround(other.digest, "over a broken record", { author: "New Maker" }),
      });
      assert.equal(refused.submission.state, "rejected");
      assert.match(refused.submission.diagnostics[0]?.message ?? "", /cannot be read/);
      assert.deepEqual((await currentDoc(rig)).extensions[assetCreditsNamespace], broken);
      const rename = await agent.call("art.submit", {
        artId: (
          await human.call("art.request", {
            agent: "claude",
            requestId: requestId("art"),
            brief: brief("variation", head, [{ role: "whole", digest: front.digest }]),
          })
        ).artId,
        submissionId: requestId("sub"),
        reply: variation(painted.part, "Heron"),
      });
      applied(rename);
    },
    [fixtureRepaint],
  );
});

test("shipped bytes never take over a stale credit left for them", async () => {
  const root = tempDir("art-shipped-stale");
  const bundled = sheetPng();
  const rig = await openRig(root, { translators: [fixtureRepaint], shipped: [artDigest(bundled)] });
  try {
    const { human, agent } = rig;
    const { front } = await views(rig);
    const painted = await paintHead(rig, 1);
    const sheet = await uploadArt(agent, bundled);
    let head = committed(
      await human.call("apply", {
        request: request(painted.head, {
          type: "edit",
          ops: [
            {
              op: "extension.set",
              namespace: assetCreditsNamespace,
              value: {
                format: "irudd.asset-credits",
                version: 1,
                assets: [
                  {
                    digest: sheet.digest,
                    via: "person-import",
                    submittedBy: person,
                    art: { id: "art-old", kind: "turnaround" },
                    summary: "old",
                    author: "Stale Maker",
                  },
                ],
              },
            },
          ],
        }),
      }),
    );
    const s = await agent.call("art.submit", {
      artId: (await repaintBrief(rig, front.digest, head, painted.sheet.digest, [painted.part]))
        .artId,
      submissionId: requestId("sub"),
      reply: turnaround(sheet.digest, "bundled sheet", { author: "Claude" }),
    });
    head = applied(s);
    const doc = await currentDoc(rig);
    assert.ok(doc.assets.some((a) => a.digest === sheet.digest));
    assert.equal(assetCredits(doc).has(sheet.digest), false, "shipped bytes keep their own origin");
    assert.deepEqual(storedAssetCredits(doc), []);
  } finally {
    await rig.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

class Cut extends Error {}

async function cutReply(name: string, point: ArtCut) {
  const root = tempDir(`art-cut-${name}`);
  let armed = false;
  const first = await openRig(root, {
    translators: [fixtureRepaint],
    cut: (at) => {
      if (armed && at === point) {
        armed = false;
        throw new Cut(at);
      }
    },
  });
  const { front } = await views(first);
  const painted = await paintHead(first, 1);
  const requested = await first.human.call("art.request", {
    agent: "claude",
    requestId: requestId("art"),
    brief: brief(
      "turnaround",
      painted.head,
      [
        { role: "whole", digest: front.digest },
        { role: "source-sheet", digest: painted.sheet.digest },
      ],
      { parts: [painted.part] },
    ),
  });
  const made = await uploadArt(first.agent, sheetPng());
  const reply = turnaround(made.digest, "Cut repaint");
  const submissionId = requestId("sub");
  armed = true;
  await assert.rejects(
    first.agent.call("art.submit", { artId: requested.artId, submissionId, reply }),
  );
  await first.close();
  const rig = await openRig(root, { translators: [fixtureRepaint] }, first);
  return { rig, root, requested, reply, submissionId };
}

const artEdits = async (rig: Rig, artId: string) =>
  (await rig.human.call("inspect", { documentId: docId })).history.filter((h) =>
    h.summary?.includes(` for ${artId}: `),
  );

test("a host stopped after the edit commit links it on restart, and a fresh submission ID is a duplicate", async () => {
  const { rig, root, requested, reply, submissionId } = await cutReply(
    "committed",
    "edit-committed",
  );
  try {
    const view = await rig.human.call("art.get", { artId: requested.artId });
    assert.equal(view.submissions.length, 1, "the pending reply was settled from the journal");
    const settled = view.submissions[0];
    assert.equal(settled?.submissionId, submissionId);
    assert.equal(settled?.state, "applied");
    assert.equal(settled?.edit?.status, "applied");
    const message = await rig.human.call("steer.get", { messageId: requested.messageId });
    assert.equal(message.status, "applied", "the steering message follows the edit");

    const fresh = await rig.agent.call("art.submit", {
      artId: requested.artId,
      submissionId: requestId("sub"),
      reply,
    });
    assert.equal(fresh.submission.duplicateOf, submissionId);
    assert.deepEqual(fresh.submission.edit, settled?.edit);
    const again = await rig.agent.call("art.submit", {
      artId: requested.artId,
      submissionId,
      reply,
    });
    assert.equal(again.outcome, "replayed");
    assert.equal((await artEdits(rig, requested.artId)).length, 1, "one edit, never two");
  } finally {
    await rig.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a host stopped before the edit commit drops the pending reply; the retry applies it once", async () => {
  const { rig, root, requested, reply } = await cutReply("pending", "submission-pending");
  try {
    const view = await rig.human.call("art.get", { artId: requested.artId });
    assert.equal(view.submissions.length, 0);
    assert.equal((await artEdits(rig, requested.artId)).length, 0);
    const retried = await rig.agent.call("art.submit", {
      artId: requested.artId,
      submissionId: requestId("sub"),
      reply,
    });
    assert.equal(retried.submission.state, "applied");
    assert.equal((await artEdits(rig, requested.artId)).length, 1);
  } finally {
    await rig.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a host stopped before the steering link makes it on restart", async () => {
  const { rig, root, requested, submissionId } = await cutReply("link", "submission-recorded");
  try {
    const view = await rig.human.call("art.get", { artId: requested.artId });
    assert.equal(view.submissions[0]?.submissionId, submissionId);
    const message = await rig.human.call("steer.get", { messageId: requested.messageId });
    assert.equal(message.status, "applied");
    assert.equal(message.report?.requestId, view.submissions[0]?.edit?.requestId);
  } finally {
    await rig.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a brief stored before its steering message is sent by the request's retry", async () => {
  const root = tempDir("art-cut-request");
  let armed = true;
  const rig = await openRig(root, {
    cut: (at) => {
      if (armed && at === "request-stored") {
        armed = false;
        throw new Cut(at);
      }
    },
  });
  try {
    const { front } = await views(rig);
    const part = await headPart(rig);
    const params = {
      agent: "claude",
      requestId: requestId("art"),
      brief: brief("variation", 1, [{ role: "whole", digest: front.digest }], { parts: [part] }),
    };
    await assert.rejects(rig.human.call("art.request", params));
    const stored = (await rig.human.call("art.list", {})).requests[0];
    assert.equal(stored?.steering, null, "the brief is stored without its message");
    const retried = await rig.human.call("art.request", params);
    assert.equal(retried.artId, stored?.artId);
    assert.ok(retried.steering, "the retry sent the steering message");
    await until(
      () => rig.human.call("steer.get", { messageId: retried.messageId }),
      (m) => m.status === "host-accepted",
      "delivery",
    );
    assert.equal(rig.fake.sent.length, 1);
    assert.equal((await rig.human.call("art.request", params)).messageId, retried.messageId);
    assert.equal(rig.fake.sent.length, 1, "a further retry sends nothing new");
  } finally {
    await rig.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("an art log written before pending replies existed opens and keeps its requests", async () => {
  const root = tempDir("art-log-v1");
  const first = await openRig(root);
  const { front } = await views(first);
  const part = await headPart(first);
  const requested = await first.human.call("art.request", {
    agent: "claude",
    requestId: requestId("art"),
    brief: brief("variation", 1, [{ role: "whole", digest: front.digest }], { parts: [part] }),
  });
  const log = path.join(first.host.files.dir, "art.sqlite");
  await first.close();
  const db = new DatabaseSync(log);
  db.exec("DROP TABLE pending");
  db.exec("UPDATE meta SET value = '1' WHERE key = 'version'");
  db.close();
  const rig = await openRig(root, {}, first);
  try {
    assert.equal(
      (await rig.human.call("art.get", { artId: requested.artId })).artId,
      requested.artId,
    );
    const submitted = await rig.agent.call("art.submit", {
      artId: requested.artId,
      submissionId: requestId("sub"),
      reply: variation(part, "Migrated head"),
    });
    assert.equal(submitted.submission.state, "applied");
  } finally {
    await rig.close();
  }
  const reopened = new DatabaseSync(log, { readOnly: true });
  try {
    assert.equal(
      reopened.prepare("SELECT value FROM meta WHERE key = 'version'").get()?.["value"],
      "2",
    );
  } finally {
    reopened.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("briefs and replies an art log recorded in their earlier shape still read", async () => {
  const root = tempDir("art-log-links");
  const first = await openRig(root);
  const { front } = await views(first);
  const part = await headPart(first);
  const requested = await first.human.call("art.request", {
    agent: "claude",
    requestId: requestId("art"),
    brief: brief("variation", 1, [{ role: "whole", digest: front.digest }], { parts: [part] }),
  });
  const kept = applied(
    await first.agent.call("art.submit", {
      artId: requested.artId,
      submissionId: requestId("sub"),
      reply: variation(part, "Heron"),
    }),
  );
  const log = path.join(first.host.files.dir, "art.sqlite");
  await first.close();
  const db = new DatabaseSync(log);
  db.exec(`UPDATE submissions SET
    proposal = json_object('id', 'prop-old-1', 'version', 1,
      'requestId', json_extract(proposal, '$.requestId'), 'baseRevision', 1),
    diagnostics = json_array(json_object('code', 'proposal-version', 'path', json_array(), 'message', 'old'))`);
  db.exec(
    `UPDATE requests SET brief = json_set(brief, '$.refinement', json_object('proposal', 'prop-old-1', 'version', 1))`,
  );
  db.close();
  const rig = await openRig(root, {}, first);
  try {
    const view = await rig.human.call("art.get", { artId: requested.artId });
    assert.equal(view.submissions[0]?.state, "applied");
    assert.equal(view.submissions[0]?.edit?.revision, kept);
    assert.equal(view.submissions[0]?.diagnostics[0]?.code, "conflict");
    assert.equal("refinement" in view.brief, false);
  } finally {
    await rig.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("an orphaned brief is listed for recovery, sent only on its own retry and never once answered", async () => {
  const root = tempDir("art-orphan-brief");
  let cuts = 2;
  const first = await openRig(root, {
    cut: (at) => {
      if (cuts > 0 && at === "request-stored") {
        cuts -= 1;
        throw new Cut(at);
      }
    },
  });
  const { front } = await views(first);
  const part = await headPart(first);
  const ask = (direction: string) => ({
    agent: "claude",
    requestId: requestId("art"),
    brief: {
      ...brief("variation", 1, [{ role: "whole", digest: front.digest }], { parts: [part] }),
      direction,
    },
  });
  try {
    await assert.rejects(first.human.call("art.request", ask("Make it a heron.")));
    await assert.rejects(first.human.call("art.request", ask("Make it an egret.")));
  } finally {
    await first.close();
  }
  const rig = await openRig(root, {}, first);
  try {
    const listed = (await rig.human.call("art.list", {})).requests;
    assert.equal(listed.length, 2);
    assert.ok(listed.every((r) => r.steering === null && r.state === "open"));
    assert.equal(rig.fake.sent.length, 0, "a restart sends no stored brief by itself");
    const [answered, waiting] = listed;
    assert.ok(answered && waiting);
    const reply = await rig.agent.call("art.submit", {
      artId: answered.artId,
      submissionId: requestId("sub"),
      reply: variation(part, "Answered without its message"),
    });
    assert.equal(reply.submission.state, "applied");
    const retry = (r: typeof answered) =>
      rig.human.call("art.request", { agent: r.agent, requestId: r.requestId, brief: r.brief });
    const noSend = await retry(answered);
    assert.equal(noSend.steering, null, "an answered brief is not sent again");
    assert.equal(noSend.state, "answered");
    assert.equal(rig.fake.sent.length, 0);
    const sent = await retry(waiting);
    assert.equal(sent.artId, waiting.artId, "the same request, not a new ask");
    assert.ok(sent.steering);
    await until(
      () => rig.human.call("steer.get", { messageId: sent.messageId }),
      (m) => m.status === "host-accepted",
      "delivery",
    );
    assert.equal(rig.fake.sent.length, 1);
    assert.match(rig.fake.sent[0]?.prompt ?? "", new RegExp(waiting.artId));
    assert.equal((await retry(waiting)).messageId, sent.messageId);
    assert.equal(rig.fake.sent.length, 1, "a further retry sends nothing new");
    assert.equal((await rig.human.call("art.list", { all: true })).requests.length, 2);
  } finally {
    await rig.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("after an older backup is restored, a reply whose edit it lost is applied once; a kept one is not", async () => {
  const root = tempDir("art-restore");
  const backupDir = tempDir("art-restore-backup");
  const backupFile = path.join(backupDir, "older.irudd-backup");
  const first = await openRig(root);
  const { front } = await views(first);
  const part = await headPart(first);
  const r = await first.human.call("art.request", {
    agent: "claude",
    requestId: requestId("art"),
    brief: brief("variation", 1, [{ role: "whole", digest: front.digest }], { parts: [part] }),
  });
  const submit = (rig: Rig, submissionId: string, label: string) =>
    rig.agent.call("art.submit", {
      artId: r.artId,
      submissionId,
      reply: variation(part, label, label),
    });
  const sub = { kept: requestId("sub"), heron: requestId("sub"), egret: requestId("sub") };
  let egret: MethodResults["art.submit"];
  try {
    applied(await submit(first, sub.kept, "Kept"));
    await Effect.runPromise(first.host.project.backup(backupFile));
    applied(await submit(first, sub.heron, "Heron"));
    egret = await submit(first, sub.egret, "Egret");
    applied(egret);
  } finally {
    await first.close();
  }
  fs.renameSync(first.project, first.project + ".newer");
  await Effect.runPromise(
    restoreProject({ backup: backupFile, path: first.project, registry: workshopRegistry() }),
  );
  const rig = await openRig(root, {}, first);
  try {
    const before = await rig.human.call("art.get", { artId: r.artId });
    assert.deepEqual(
      before.submissions.map((s) => s.edit?.status),
      ["applied", "missing", "missing"],
    );
    const same = await submit(rig, sub.heron, "Heron");
    assert.equal(same.outcome, "replayed");
    assert.equal(same.submission.edit?.status, "applied");
    const twin = await submit(rig, requestId("sub"), "Heron");
    assert.equal(twin.submission.duplicateOf, sub.heron);
    const fresh = await submit(rig, requestId("sub"), "Egret");
    assert.equal(fresh.submission.duplicateOf, null);
    assert.equal(fresh.submission.edit?.requestId, egret.submission.edit?.requestId);
    applied(fresh);
    const replayed = await submit(rig, sub.egret, "Egret");
    assert.equal(replayed.outcome, "replayed");
    const again = await submit(rig, requestId("sub"), "Kept");
    assert.equal(again.submission.duplicateOf, sub.kept);
    assert.equal(again.submission.edit?.status, "applied");
    assert.deepEqual(
      (await artEdits(rig, r.artId)).map((h) => h.summary),
      ["Kept", "Heron", "Egret"].map((label) => `variation for ${r.artId}: ${label}`),
      "each lost edit is applied once, not twice",
    );
  } finally {
    await rig.close();
    for (const dir of [root, backupDir]) fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("no art step launches a process", () => {
  assert.deepEqual(launched, []);
});
