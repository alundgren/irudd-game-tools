import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Collapsible, CollapsiblePanel } from "@ui-sdk/react/collapsible";
import { Textarea } from "@ui-sdk/react/textarea";
import { figureHairCap, type CharacterDocument, type Part } from "@irudd/document";
import { ArtFitError, depthRefusal, traceTarget } from "@irudd/character/art-fit";
import { buildAnchorRefusal } from "@irudd/character/trace-build";
import { paintNudgeAxes } from "@irudd/character/paint-nudge";
import { paintedBranch } from "@irudd/character/repaint";
import type { ArtKind, ArtRequestView, AttachmentRole, TraceIntent } from "@irudd/workshop/wire";
import { artKindsShown, briefNeeds, rolesShown, type BriefDraft } from "../art-files.js";
import type { ArtworkController, CaptureView } from "../art.js";
import { sheetViews } from "../art-views.js";
import {
  ActionButton,
  DisclosureTrigger,
  SwitchField,
  ValueSlider,
  ChoiceField,
  useDisabledReason,
} from "../ui/controls.js";
import { useWorkshopWindow } from "../workshop-context.js";
import type { WindowState } from "../window-state.js";
import { failure } from "./context.js";
import { ArtCard } from "./artwork-card.js";

type Seed = { kind: ArtKind; request?: ArtRequestView; paint?: PaintMode | undefined };
type Pending = BriefDraft["attachments"][number] & {
  url: string;
  size: string;
  id: number;
  revision: number;
};

const captureViews: Partial<Record<AttachmentRole, CaptureView>> = {
  front: "front",
  side: "side",
  back: "back",
};
const paintModes = [
  { value: "repaint", label: "Repaint existing geometry" },
  { value: "whole", label: "Design a whole character" },
  { value: "replace", label: "Redesign this part" },
  { value: "wear", label: "Fit an isolated garment to this part" },
  { value: "revise", label: "Revise this portrait from its source art" },
  { value: "scalp", label: "Fit a clean scalp under this hair" },
] as const;
type PaintMode = (typeof paintModes)[number]["value"];
const fitIntents = [
  { value: "fit", label: "Fit the selected head" },
  { value: "build", label: "Build new parts from the map" },
] as const;

function canFit(kind: "trace" | "depth", doc: CharacterDocument, part: Part, intent: TraceIntent) {
  if (kind === "depth") return !depthRefusal(part);
  if (intent === "build") return !buildAnchorRefusal(part);
  try {
    traceTarget(doc, [part.id]);
    return true;
  } catch (error) {
    if (error instanceof ArtFitError) return false;
    throw error;
  }
}

export function Artwork() {
  const { editor, state } = useWorkshopWindow();
  return editor && <ArtPanel controller={editor.artwork} key={state.documentId} />;
}

function ArtPanel({ controller }: { controller: ArtworkController }) {
  const { state, store, session } = useWorkshopWindow();
  const [composer, setComposer] = useState<{
    index: number;
    seed: Seed;
    openedKind: WindowState["artworkKind"];
  }>();
  const openedKind = state.artworkKind;
  const paintedPart = openedKind === "painted-part";
  const selected = state.document?.parts.find(({ id }) => id === state.selection);
  const seed: Seed | null = paintedPart
    ? { kind: "turnaround", paint: selected?.paint ? "repaint" : "replace" }
    : composer?.openedKind === openedKind
      ? composer.seed
      : openedKind && { kind: openedKind };
  function setSeed(value: Seed) {
    setComposer((current) => ({ index: (current?.index ?? 0) + 1, seed: value, openedKind }));
  }
  const snapshot = useSyncExternalStore(controller.subscribe, controller.read);
  const requests = snapshot.requests.filter(
    (item) =>
      (!item.brief.fromSteer || item.brief.refinement) &&
      (!state.documentId || item.brief.documentId === state.documentId),
  );

  return (
    <section id="art" className="steering art" aria-label="Artwork">
      <Collapsible
        open={state.artworkOpen}
        onOpenChange={(open, details) => {
          if (details.source === "agent" || session.isTrusted(details.event))
            store.set({ artworkOpen: open });
          else details.cancel();
        }}
      >
        <DisclosureTrigger chevron="end">
          Artwork briefs {requests.length ? `· ${requests.length}` : ""}
        </DisclosureTrigger>
        <CollapsiblePanel>
          {snapshot.error && <p role="status">{snapshot.error}</p>}
          {!openedKind && (
            <ActionButton
              onClick={(event) => {
                void session.runEdit(
                  () => setSeed({ kind: "variation" }),
                  { event: event.nativeEvent },
                  false,
                );
              }}
            >
              Compose artwork brief
            </ActionButton>
          )}
          {seed && (
            <ArtComposer
              key={`${state.documentId}:${openedKind}:${paintedPart ? state.selection : composer?.index}`}
              seed={seed}
              controller={controller}
              focus={!!openedKind && state.chatOpen}
            />
          )}
          {requests.map((request) => (
            <ArtCard
              key={request.artId}
              request={request}
              controller={controller}
              onAgain={(event) => {
                void session.runEdit(
                  () => setSeed({ kind: request.brief.kind, request }),
                  { event },
                  false,
                );
              }}
            />
          ))}
        </CollapsiblePanel>
      </Collapsible>
    </section>
  );
}

function ArtComposer({
  seed,
  controller,
  focus,
}: {
  seed: Seed;
  controller: ArtworkController;
  focus: boolean;
}) {
  const { session, state } = useWorkshopWindow();
  const source = seed.request?.brief;
  const revision = state.inspect?.revision ?? 0;
  const [kind, setKind] = useState<ArtKind>(seed.kind);
  const [mode, setMode] = useState<PaintMode>(source?.paintAction ?? seed.paint ?? "repaint");
  const [intent, setIntent] = useState<TraceIntent>(source?.intent ?? "fit");
  const [direction, setDirection] = useState(source?.direction ?? "");
  const directionField = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (focus) directionField.current?.focus();
  }, [focus]);
  const [role, setRole] = useState<AttachmentRole>(
    seed.kind === "trace" || seed.kind === "depth" ? "front" : "whole",
  );
  const [parts, setParts] = useState<readonly string[] | undefined>(source?.parts);
  const [pictures, setPending] = useState<readonly Pending[]>([]);
  const [nudge, setNudge] = useState<Record<string, number>>({ ...source?.nudge?.amounts });
  const [measurement, setMeasurement] = useState(() => ({ revision, height: source?.height }));
  const [agent, setAgent] = useState(seed.request?.agent ?? controller.selectedAgent());
  const [working, setWorking] = useState<"preparing" | "sending">();
  const sending = working === "sending";
  const sendReason = "Wait for the brief to finish.";
  const sendAvailability = useDisabledReason(sending, { reason: sendReason });
  const [note, setNote] = useState(
    source ? `Preparing a brief for revision ${revision}. Add fresh pictures before sending.` : "",
  );
  const fileInput = useRef<HTMLInputElement>(null);
  const pending = pictures.filter(
    (picture) => picture.role === "reference" || picture.revision === revision,
  );
  const height = measurement?.revision === revision ? measurement.height : undefined;
  const epoch = useRef({ value: 0 });
  const serial = useRef(0);
  const urls = useRef(new Map<number, { url: string; reference: boolean }>());
  const snapshot = useSyncExternalStore(controller.subscribe, controller.read);

  function clearPictures(keepReferences = false) {
    epoch.current.value++;
    for (const [id, { url, reference }] of urls.current) {
      if (keepReferences && reference) continue;
      URL.revokeObjectURL(url);
      urls.current.delete(id);
    }
    setPending((existing) =>
      keepReferences ? existing.filter(({ role: name }) => name === "reference") : [],
    );
  }

  function changeKind(value: ArtKind) {
    clearPictures(true);
    setKind(value);
    setRole(value === "trace" || value === "depth" ? "front" : "whole");
    setIntent("fit");
    setMode("repaint");
    setParts(undefined);
    setNudge({});
    setMeasurement({ revision, height: undefined });
  }

  useEffect(() => {
    const stamp = epoch.current;
    const cache = urls.current;
    return () => {
      stamp.value++;
      for (const [id, { url, reference }] of cache) {
        if (reference) continue;
        URL.revokeObjectURL(url);
        cache.delete(id);
      }
    };
  }, [revision]);

  useEffect(() => {
    const cache = urls.current;
    return () => {
      for (const { url } of cache.values()) URL.revokeObjectURL(url);
      cache.clear();
    };
  }, []);

  const now = controller.options.current();
  if (!now) return <p>Open a character to ask for artwork.</p>;
  const { doc } = now;
  const selected = doc.parts.find((part) => part.id === state.selection);
  const cap = selected && figureHairCap.read(selected.features);
  const modes = paintModes.filter(({ value }) => {
    if (seed.paint) return value === "repaint" || value === "replace" || value === "wear";
    if (value === "repaint" || value === "whole") return true;
    if (!selected) return false;
    if (value === "revise") return !depthRefusal(selected);
    if (value === "scalp") return cap && !cap.sourceOnly;
    return true;
  });
  const paintChoices = modes.map((item) => {
    const available = item.value !== "repaint" || !seed.paint || !!selected?.paint;
    return {
      ...item,
      disabled: !available,
      reason: "Select a painted part first.",
    };
  });
  const paint =
    kind === "turnaround" && mode !== "repaint" && modes.some(({ value }) => value === mode)
      ? mode
      : undefined;
  const fit = kind === "trace" || kind === "depth" ? kind : undefined;
  const choices = fit
    ? doc.parts.filter((part) => canFit(fit, doc, part, intent))
    : kind === "turnaround"
      ? doc.parts.filter((part) => part.paint)
      : doc.parts;
  const chosen = paint
    ? paint !== "whole" && selected
      ? [selected.id]
      : []
    : parts
      ? parts.filter((id) => choices.some((part) => part.id === id))
      : selected && choices.includes(selected)
        ? [selected.id]
        : [];
  const sheet = choices.find((part) => chosen.includes(part.id))?.paint?.atlas;
  const lockset = controller.options.locks();
  const target =
    paint === "whole" ? undefined : (selected ?? doc.parts.find((part) => chosen[0] === part.id));
  const axes = paintNudgeAxes(doc, target);
  const amounts = Object.fromEntries(
    Object.entries(nudge).filter(([axis, amount]) => amount && axes.includes(axis)),
  );
  const recipient = snapshot.paired.find((person) => person.agent === agent) ?? snapshot.paired[0];
  const connected =
    recipient?.availability.state === "ready" || recipient?.availability.state === "inbox-only";
  const offered = snapshot.capabilities?.kinds.find((item) => item.kind === kind);
  const apply =
    kind === "trace"
      ? (offered?.intents?.find((item) => item.intent === intent)?.apply ?? offered?.apply)
      : offered?.apply;
  const needs = briefNeeds(
    kind,
    pending.map((item) => item.role),
    chosen,
    intent === "build",
    paint === "whole",
  );
  const input = now;

  async function attach(name: AttachmentRole, bytes: Uint8Array, ticket: number, label?: string) {
    if (epoch.current.value !== ticket) return;
    const stored = await controller.stagePicture(bytes);
    if (epoch.current.value !== ticket) return;
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: stored.mediaType }));
    const id = serial.current++;
    urls.current.set(id, { url, reference: name === "reference" });
    setPending((items) => [
      ...items.filter((item) => item.role === "reference" || item.revision === revision),
      {
        id,
        revision,
        role: name,
        digest: stored.digest,
        url,
        size: `${stored.width}×${stored.height}`,
        ...(label ? { label } : {}),
      },
    ]);
  }

  async function perform(
    action: () => Promise<void | boolean>,
    label = "Preparing artwork\u2026",
    phase: "preparing" | "sending" = "preparing",
  ) {
    if (working) return;
    setWorking(phase);
    setNote("");
    try {
      return await session.perform(label, action);
    } catch (error) {
      setNote(failure(error));
      return false;
    } finally {
      setWorking(undefined);
    }
  }

  async function send(offline: boolean) {
    const ticket = epoch.current.value;
    const attachments = pending.map(({ role: use, digest, label }) => ({
      role: use,
      digest,
      ...(label ? { label } : {}),
    }));
    if (
      kind === "turnaround" &&
      sheet &&
      !attachments.some((a) => a.role === "source-sheet" && a.digest === sheet)
    )
      attachments.push({ role: "source-sheet", digest: sheet, label: "current sheet" });
    if (recipient) controller.selectAgent(recipient.agent);
    const brief = controller.options.enrich({
      format: "irudd.art-brief",
      version: 1,
      kind,
      documentId: input.documentId,
      revision: input.revision,
      direction: direction.trim(),
      attachments,
      ...(height === undefined ? {} : { height }),
      ...(seed.request?.brief.protected ? { protected: seed.request.brief.protected } : {}),
      ...(chosen.length ? { parts: chosen } : {}),
      ...(Object.keys(amounts).length && (kind === "turnaround" || kind === "depth")
        ? { nudge: { target: target?.id ?? null, amounts } }
        : {}),
      ...(paint ? { paintAction: paint } : {}),
      ...(kind === "trace" && intent === "build" ? { intent } : {}),
    });
    const sent = await controller.send(brief, offline);
    if (ticket !== epoch.current.value) return false;
    clearPictures();
    setParts(undefined);
    setDirection("");
    setNudge({});
    setIntent("fit");
    setMeasurement({ revision, height: undefined });
    setNote(
      offline
        ? "Offline brief ready. Save it from the request below."
        : `Sent ${sent.artId} to ${sent.agent}.`,
    );
    return true;
  }
  return (
    <fieldset
      className="art-compose collab-fields"
      aria-busy={!!working || undefined}
      disabled={sending}
      {...sendAvailability.props}
      aria-describedby={sendAvailability.describe()}
    >
      <legend>{seed.paint ? "Painted edit brief" : "Artwork brief"}</legend>
      {sendAvailability.slot}
      <ChoiceField
        compact
        label="Paired agent"
        yoursOnly
        value={recipient?.agent ?? null}
        items={snapshot.paired.map((item) => ({
          value: item.agent,
          label: item.name ?? item.agent,
        }))}
        onChange={(id) => {
          setAgent(id);
          controller.selectAgent(id);
        }}
      />
      {!seed.paint && (
        <ChoiceField
          compact
          label="Kind of artwork"
          value={kind}
          items={artKindsShown.map(({ kind: value, label }) => ({ value, label }))}
          onChange={changeKind}
        />
      )}
      {apply && (
        <p className="muted">
          {apply.available
            ? "Replies become drafts you can review."
            : "Replies are saved with this request."}
        </p>
      )}
      <Textarea
        ref={directionField}
        aria-label="Direction"
        rows={3}
        maxLength={4000}
        value={direction}
        placeholder="What should change, and what must stay as it is?"
        onValueChange={setDirection}
      />
      {kind === "turnaround" && (
        <ChoiceField
          compact
          label="Painted edit"
          value={paint ?? "repaint"}
          items={paintChoices}
          onChange={(value) => {
            clearPictures(true);
            setMode(value);
            setParts(undefined);
          }}
        />
      )}
      {paint && <p>{paint === "whole" ? "Whole character" : selected?.label}</p>}
      {kind === "trace" && (
        <ChoiceField
          compact
          label="Trace intent"
          value={intent}
          items={fitIntents}
          onChange={(value) => {
            setIntent(value);
            setParts(undefined);
          }}
        />
      )}
      {!paint && (
        <section className="art-parts" aria-label="Target parts">
          {fit ? (
            <ChoiceField
              compact
              label="Part to fit"
              value={chosen[0] ?? null}
              items={choices.map(({ id, label }) => ({ value: id, label }))}
              onChange={(id) => {
                clearPictures(true);
                setParts([id]);
              }}
            />
          ) : (
            <Collapsible>
              <DisclosureTrigger>Parts ({chosen.length})</DisclosureTrigger>
              <CollapsiblePanel className="collab-fields">
                {choices.map(({ id, label, paint: texture }) => (
                  <SwitchField
                    key={id}
                    label={label}
                    checked={chosen.includes(id)}
                    disabled={
                      kind === "turnaround" &&
                      (lockset.has(id) || (sheet !== undefined && sheet !== texture?.atlas))
                    }
                    reason={
                      lockset.has(id)
                        ? "Unlock that part first."
                        : "Choose a part on the attached sheet."
                    }
                    onCheckedChange={(on) =>
                      setParts(on ? [...chosen, id] : chosen.filter((part) => part !== id))
                    }
                  />
                ))}
              </CollapsiblePanel>
            </Collapsible>
          )}
          {!choices.length && (
            <p className="muted">
              {fit === "depth"
                ? "No painted portrait has calibrated landmarks."
                : fit === "trace" && intent === "build"
                  ? "No painted part has a sheet to build on."
                  : fit === "trace"
                    ? "No traced head is available to fit."
                    : "No painted regions are available."}
            </p>
          )}
          {kind === "turnaround" && selected?.paint && (
            <ActionButton onClick={() => setParts(paintedBranch(doc, selected.id, lockset))}>
              Select painted branch
            </ActionButton>
          )}
        </section>
      )}
      {fit && (
        <ActionButton
          yoursOnly
          disabled={!sheet}
          reason="Attach a sheet first."
          onClick={(event) => {
            if (!sheet || !session.isTrusted(event.nativeEvent)) return;
            const ticket = epoch.current.value;
            return perform(async () => {
              const { front, side } = await sheetViews(
                await controller.options.picture(sheet),
                fit,
              );
              await attach("front", front, ticket, "sheet front");
              await attach("side", side, ticket, "sheet profile, facing left");
            });
          }}
        >
          Add sheet views
        </ActionButton>
      )}
      {(kind === "turnaround" || kind === "depth") && (
        <Collapsible>
          <DisclosureTrigger>Fitting adjustments</DisclosureTrigger>
          <CollapsiblePanel className="collab-fields">
            <p>Size and facial features use percent, moves use centimetres, turns use degrees.</p>
            {axes.map((axis) => (
              <ValueSlider
                key={axis}
                label={axis}
                disabled={sending}
                reason={sendReason}
                reasonTarget={sendAvailability.describe()}
                min={-40}
                max={40}
                step={1}
                value={nudge[axis] ?? 0}
                onValueChange={(value) => setNudge({ ...nudge, [axis]: value })}
              />
            ))}
          </CollapsiblePanel>
        </Collapsible>
      )}
      {kind === "turnaround" && (
        <ActionButton
          yoursOnly
          onClick={(event) => {
            if (!session.isTrusted(event.nativeEvent)) return;
            const ticket = epoch.current.value;
            const targetId = target?.id ?? null;
            return perform(async () => {
              const adjustment = Object.keys(amounts).length
                ? { target: targetId, amounts }
                : undefined;
              const whole = await controller.options.measured(null, false, adjustment);
              const detail = await controller.options.measured(targetId, !targetId, adjustment);
              await attach(
                "whole",
                whole.bytes,
                ticket,
                `Whole character, ${whole.height.toFixed(3)} m`,
              );
              await attach(
                targetId ? "close-up" : "back",
                detail.bytes,
                ticket,
                `${targetId ? "Selected part alone" : "Rear quarter"}, ${detail.height.toFixed(3)} m`,
              );
              if (epoch.current.value === ticket)
                setMeasurement({ revision, height: Math.max(0.15, Math.min(6, detail.height)) });
            });
          }}
        >
          Capture measured views
        </ActionButton>
      )}
      <ChoiceField
        compact
        label="Attachment role"
        value={role}
        items={rolesShown.map((value) => ({ value, label: value }))}
        onChange={setRole}
      />
      <div className="row-actions">
        <ActionButton
          yoursOnly
          onClick={(event) => {
            if (!session.isTrusted(event.nativeEvent)) return;
            const ticket = epoch.current.value;
            return perform(async () => {
              const view = captureViews[role] ?? "current";
              const bytes = await controller.options.capture(
                view,
                fit === "depth" && (role === "front" || role === "side"),
              );
              await attach(role, bytes, ticket);
            });
          }}
        >
          Add editor view
        </ActionButton>
        <ActionButton
          yoursOnly
          onClick={(event) => {
            if (session.isTrusted(event.nativeEvent)) fileInput.current?.click();
          }}
        >
          Add picture…
        </ActionButton>
      </div>
      <input
        ref={fileInput}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        data-agent-hidden
        onChange={(event) => {
          const picked = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (!picked || !session.isTrusted(event.nativeEvent)) return;
          const ticket = epoch.current.value;
          void perform(async () =>
            attach(
              role,
              new Uint8Array(await picked.arrayBuffer()),
              ticket,
              picked.name.slice(0, 120),
            ),
          );
        }}
      />
      <div className="art-figures">
        {pending.map((item) => (
          <figure key={item.id} className="art-figure">
            <img className="art-thumb" src={item.url} alt={item.role} />
            <figcaption>
              {item.label ?? item.role.charAt(0).toUpperCase() + item.role.slice(1)} · {item.size}
            </figcaption>
            <ActionButton
              tier={3}
              aria-label={`Remove ${item.label ?? item.role} view`}
              onClick={() => {
                URL.revokeObjectURL(item.url);
                urls.current.delete(item.id);
                setPending((items) => items.filter(({ id }) => item.id !== id));
              }}
            >
              Remove
            </ActionButton>
          </figure>
        ))}
      </div>
      <p className="muted">
        {needs.length
          ? `Still needed: ${needs.join(", ")}.`
          : !recipient
            ? "Ask Claude Code or Codex to open the workshop to send a brief."
            : !connected
              ? "Open the agent’s conversation to send a brief."
              : `Source revision ${input.revision}.`}
      </p>
      <div className="row-actions">
        <ActionButton
          yoursOnly
          busyLabel={"Sending brief\u2026"}
          disabled={!connected || !direction.trim() || !!needs.length}
          reason={
            !connected
              ? "Connect a paired agent first."
              : !direction.trim()
                ? "Describe the direction first."
                : "Fill in the remaining brief details."
          }
          onClick={(event) => {
            return session.isTrusted(event.nativeEvent)
              ? perform(() => send(false), "Sending brief\u2026", "sending")
              : undefined;
          }}
        >
          Send brief
        </ActionButton>
        <ActionButton
          yoursOnly
          busyLabel={"Preparing brief\u2026"}
          disabled={!direction.trim() || !!needs.length}
          reason={
            !direction.trim()
              ? "Describe the direction first."
              : "Fill in the remaining brief details."
          }
          onClick={(event) => {
            return session.isTrusted(event.nativeEvent)
              ? perform(() => send(true), "Preparing brief\u2026", "sending")
              : undefined;
          }}
        >
          Prepare offline brief
        </ActionButton>
      </div>
      {note && <p role="status">{note}</p>}
    </fieldset>
  );
}
