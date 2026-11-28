import { useCoreEdit } from "./core-edit.js";
import { useActInput } from "../act-field.js";
import { useEffect, useRef, useState } from "react";
import { bundledAsset, bundledAssets, bundledEntry } from "@irudd/character";
import { traceFitOperations } from "@irudd/character/art-fit";
import {
  attachManualRegion,
  decodeManualTraceMap,
  manualRegion,
  traceRoot,
  type SheetPanels,
  type TraceBuildRegion,
} from "@irudd/character/trace-build";
import { fittedPaintOperations } from "@irudd/character/fitted-edit";
import { repaintOperations } from "@irudd/character/repaint";
import {
  decodeWith,
  digestBrand,
  DocumentId,
  figureHull,
  figurePaint,
  type AssetEntry,
  type CharacterDocument,
  type Digest,
  type PartId,
} from "@irudd/document";
import {
  Dialog,
  DialogBackdrop,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/react/dialog";
import { FileInput, FileInputTrigger } from "@ui-sdk/react/file-input";
import { readImageChunks, stagePicture } from "../art-files.js";
import { useWorkshopWindow } from "../workshop-context.js";
import { ActionButton, SwitchField, TextField } from "../ui/controls.js";
import { ChoiceField, NumberField } from "./core-fields.js";
import { importTurnaround, quadrants } from "./sheet-tools.js";
import { agentTraceMap } from "./trace-agent.js";
import { traceGuides } from "./trace-guides.js";

const techniques = [
  { value: "loft", label: "Rounded loft" },
  { value: "hull", label: "Solid hull" },
  { value: "membrane", label: "Thin membrane" },
  { value: "path", label: "Curved centreline" },
  { value: "biped", label: "Fit whole biped" },
  { value: "map", label: "Build from part map" },
  { value: "agent", label: "Fit with agent" },
  { value: "face", label: "Mark facial landmarks" },
  { value: "depth", label: "Match front and profile" },
] as const;
type Technique = (typeof techniques)[number]["value"];
type Recipe = { height: number; regions: readonly TraceBuildRegion[] };
type Workflow = "new" | "add" | "reuse";

export function TraceTools({ launch = false }: { launch?: boolean }) {
  const { state } = useWorkshopWindow();
  const [mode, setMode] = useState<Workflow | null>(null);
  const title = mode === "reuse" ? "Reuse turnaround" : "Trace workbench";
  return (
    <>
      <div className="core-fields">
        {launch ? (
          <ActionButton onClick={() => setMode("new")}>Trace from artwork</ActionButton>
        ) : (
          <>
            <ActionButton onClick={() => setMode("add")}>Trace another region</ActionButton>
            {state.document?.parts.some(({ paint }) => paint) && (
              <ActionButton onClick={() => setMode("reuse")}>Reuse turnaround</ActionButton>
            )}
          </>
        )}
      </div>
      <Dialog
        open={mode !== null}
        onOpenChange={(open) => {
          if (!open) setMode(null);
        }}
      >
        <DialogBackdrop className="shell-backdrop" />
        <DialogContent className="core-trace-dialog" keepMounted>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            Use a four-view turnaround with front and profile across the top.
          </DialogDescription>
          {mode && (
            <TraceForm
              key={`${mode}:${state.documentId}:${state.inspect?.revision}`}
              mode={mode}
              close={() => setMode(null)}
            />
          )}
          <ActionButton onClick={() => setMode(null)}>Close trace workbench</ActionButton>
        </DialogContent>
      </Dialog>
    </>
  );
}

function TraceForm({ mode, close }: { mode: Workflow; close: () => void }) {
  const { editor, state, session } = useWorkshopWindow();
  const { edit, report } = useCoreEdit();
  const ctx = editor?.traceContext();
  const doc = state.document;
  const part = doc?.parts.find(({ id }) => id === state.selection);
  const paint = part && figurePaint.read(part.features);
  const firstPainted = part?.paint ? part : doc?.parts.find((entry) => entry.paint);
  const [assetId, setAssetId] = useState<string>(
    mode === "reuse" ? "" : (part?.paint?.atlas ?? ""),
  );
  const [name, setName, nameDraft] = useActInput(
    session,
    mode === "add" ? "Traced region" : "Traced figure",
  );
  const [destination, setDestination, destinationDraft] = useActInput<"new" | "add">(
    session,
    mode === "add" ? "add" : "new",
  );
  const [technique, setTechnique] = useState<Technique>("loft");
  const [height, setHeight, heightDraft] = useActInput(
    session,
    paint?.height ?? (part && figureHull.read(part.features)?.height) ?? 1.75,
  );
  const [radius, setRadius, radiusDraft] = useActInput(session, 4);
  const [influence, setInfluence, influenceDraft] = useActInput(session, 15);
  const [edges, setEdges, edgesDraft] = useActInput<"same" | "opposite">(session, "same");
  const [agents, setAgents] = useState<{ value: string; label: string }[]>([]);
  const [agent, setAgent] = useState("");
  const [brief, setBrief, briefDraft] = useActInput(session, "");
  const [partMap, setPartMap] = useState<Recipe>();
  const [targets, setTargets] = useState<PartId[]>(firstPainted ? [firstPainted.id] : []);
  const [upload, setUpload] = useState<{ name: string; bytes: Uint8Array }>();
  const [loaded, setLoaded] = useState<{
    source: string;
    uploaded: typeof upload;
    views: ReturnType<typeof quadrants>;
  }>();
  const [status, setStatus] = useState("");
  const [building, setBuilding] = useState(false);
  const gui = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController>(null);
  const panels = useRef<SheetPanels | undefined>(undefined);
  const method = useRef<Technique>(technique);
  const guides = useRef<ReturnType<typeof traceGuides> | null>(null);
  const active = technique === "agent" || technique === "map" || technique === "biped";
  const sources = new Map<Digest, AssetEntry>(
    bundledAssets
      .filter(({ use }) => use === "turnaround")
      .map((asset) => [asset.digest, bundledEntry(asset)]),
  );
  for (const asset of doc?.assets ?? [])
    if (asset.role === "paint-atlas") sources.set(asset.digest, asset);
  const choices: { value: string; label: string }[] = [...sources].map(([value]) => ({
    value,
    label:
      bundledAsset(value)?.name ??
      doc?.parts.find(({ paint }) => paint?.atlas === value)?.label ??
      value,
  }));
  if (upload) choices.push({ value: "imported", label: upload.name });
  const selected =
    choices.find(({ value }) => value === assetId) ??
    (mode === "reuse"
      ? choices.find(({ value }) => value !== firstPainted?.paint?.atlas)
      : undefined) ??
    choices[0];
  const asset = selected && [...sources.values()].find(({ digest }) => digest === selected.value);
  const repaintable =
    doc?.parts.filter(({ paint }) => paint && paint.atlas !== asset?.digest) ?? [];
  const repaintTargets = repaintable.flatMap(({ id }) => (targets.includes(id) ? [id] : []));

  useEffect(() => {
    if (!gui.current) return;
    const marks = traceGuides(
      () => panels.current,
      () => method.current,
    );
    guides.current = marks;
    gui.current.append(marks.node);
    return () => {
      request.current?.abort();
      marks.node.remove();
      guides.current = null;
    };
  }, []);

  useEffect(() => {
    method.current = technique;
    guides.current?.clear();
  }, [technique]);

  useEffect(() => {
    if (!ctx || mode === "reuse") return;
    let current = true;
    void ctx.host
      .call("recipient.list", {})
      .then((recipients) => {
        if (!current) return;
        const available = recipients.filter(({ availability }) =>
          ["ready", "inbox-only"].includes(availability.state),
        );
        setAgents(available.map(({ agent, name }) => ({ value: agent, label: name ?? agent })));
      })
      .catch((error: unknown) => {
        if (current) setStatus(String(error));
      });
    return () => {
      current = false;
    };
  }, [ctx, mode]);

  const digest = asset?.digest;
  const uploaded = selected?.value === "imported" ? upload : undefined;
  const sheet =
    loaded && loaded.source === (digest ?? "imported") && loaded.uploaded === uploaded
      ? loaded.views
      : undefined;
  useEffect(() => {
    if (!ctx || mode === "reuse") return;
    let current = true;
    panels.current = undefined;
    guides.current?.clear();
    if (guides.current)
      guides.current.front.canvas.hidden = guides.current.side.canvas.hidden = true;
    async function load() {
      if (!ctx) return;
      const bundle = digest && bundledAsset(digest);
      const data = uploaded
        ? { bytes: uploaded.bytes, mediaType: "image/webp" }
        : bundle
          ? { bytes: await ctx.api.bundledImage(bundle.digest), mediaType: bundle.mediaType }
          : digest &&
            (await readImageChunks(digest, (offset) =>
              ctx.host.call("project.image", { digest, offset }),
            ));
      if (!data || !current) return;
      const image = await createImageBitmap(
        new Blob([new Uint8Array(data.bytes)], { type: data.mediaType }),
      );
      try {
        if (!current) return;
        const next = quadrants(image);
        panels.current = [next[0].panel, next[1].panel, next[2].panel, next[3].panel];
        guides.current?.front.set(next[0].canvas, next[0].canvas.width, next[0].canvas.height);
        guides.current?.side.set(next[1].canvas, next[1].canvas.width, next[1].canvas.height);
        setLoaded({ source: digest ?? "imported", uploaded, views: next });
        setStatus("");
      } finally {
        image.close();
      }
    }
    void load().catch((error: unknown) => {
      if (current) setStatus(String(error));
    });
    return () => {
      current = false;
    };
  }, [ctx, digest, uploaded, mode]);

  useEffect(() => () => request.current?.abort(), []);

  async function stagedAsset(): Promise<AssetEntry> {
    if (!ctx) throw new Error("Open a project first.");
    const bundle = asset && bundledAsset(asset.digest);
    const bytes = uploaded?.bytes ?? (bundle && (await ctx.api.bundledImage(bundle.digest)));
    if (bytes) {
      const result = await stagePicture(ctx.host, bytes);
      return {
        digest: digestBrand(result.digest),
        byteLength: result.byteLength,
        mediaType: result.mediaType,
        role: "paint-atlas",
      };
    }
    if (!asset) throw new Error("Choose a turnaround.");
    return asset;
  }

  function build(event: Event) {
    if (!editor || !ctx || building) return;
    const title = name.trim() || "Traced region";
    const summary = mode === "reuse" ? "Reuse turnaround" : `Trace ${title}`;
    void edit(event, async (commit, agentStep) => {
      if (agentStep && !doc) throw new Error("Create a character before drafting a trace.");
      setBuilding(true);
      try {
        if (mode === "reuse" && doc) {
          const ops = repaintOperations(doc, repaintTargets, await stagedAsset());
          if ((await commit({ type: "edit", summary, ops }, summary)) && !agentStep) close();
          return;
        }
        const marks = guides.current;
        const images = panels.current;
        if (!marks || !images) throw new Error("Choose a loaded turnaround sheet.");
        const outline = [[...marks.front.marks], [...marks.side.marks]] as const;
        if (doc && part && (technique === "face" || technique === "depth")) {
          const a = outline[0][0],
            b = outline[1][0];
          if (technique === "depth" && (!a || !b))
            throw new Error("Mark the feature in both views.");
          const region =
            technique === "depth" && a && b
              ? {
                  id: part.id,
                  method: "loft",
                  depthPairs: [[...a, ...b, influence / 100] as const],
                }
              : { id: part.id, method: "loft", faceLandmarks: outline[0] };
          const { operations } = traceFitOperations(doc, part.id, [region], images[0], images[1]);
          if ((await commit({ type: "edit", summary, ops: operations }, summary)) && !agentStep)
            close();
          return;
        }
        const id = decodeWith(DocumentId, "doc-trace");
        if (!id.ok) throw new Error("Could not prepare the traced document.");
        const atlas = await stagedAsset();
        const shape = techniques.slice(0, 4).some(({ value }) => value === technique)
          ? technique
          : "loft";
        const region = manualRegion(title, shape, ...outline, radius / 100, edges);
        let traced: CharacterDocument = traceRoot(
          doc?.id ?? id.value,
          title,
          atlas,
          images,
          outline,
          height,
          region,
        );
        if (active) {
          if (technique === "map" && !partMap) throw new Error("Import a part map first.");
          const result = fittedPaintOperations(
            doc ?? traced,
            "whole",
            undefined,
            atlas,
            images,
            partMap?.height ?? height,
            partMap?.regions ?? [],
            "open",
            [],
            undefined,
            technique === "agent" ? undefined : technique === "biped" ? "biped" : "map",
          );
          traced = result.source;
        }
        if (doc && destination === "add" && !active) {
          const root = traced.parts[0];
          if (!root) throw new Error("The trace has no region.");
          if (
            (await commit(
              { type: "edit", summary, ops: attachManualRegion(doc, part, root, atlas) },
              summary,
            )) &&
            !agentStep
          )
            close();
        } else if (agentStep) {
          if (!doc || doc.generation)
            throw new Error("Choose Add to current character to draft a trace on this character.");
          await commit(
            {
              type: "proposal.create",
              proposal: "prop-trace-" + crypto.randomUUID(),
              summary,
              content: { kind: "replace", document: { ...traced, id: doc.id } },
            },
            summary,
          );
        } else if (await editor.createTracedCharacter(traced, title)) close();
      } finally {
        setBuilding(false);
      }
    });
  }

  function fit(event: Event) {
    const recipient = agent || agents[0]?.value;
    if (!session.isTrusted(event) || !ctx || !sheet || !doc || !recipient || request.current)
      return;
    const controller = new AbortController();
    request.current = controller;
    setStatus("Waiting for the agent to trace the front and profile.");
    void stagedAsset()
      .then((atlas) =>
        agentTraceMap(
          ctx,
          recipient,
          brief,
          height,
          [sheet[0].canvas, sheet[1].canvas],
          atlas.digest,
          controller.signal,
        ),
      )
      .then((map) => {
        if (!map || controller.signal.aborted) return;
        setPartMap({ height: map.height ?? height, regions: map.regions });
        setStatus(`Draft received · ${map.regions.length} regions`);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          report(error);
          setStatus(String(error));
        }
      })
      .finally(() => {
        request.current = null;
      });
  }

  return (
    <div className="core-fields">
      <ChoiceField
        label="Registered turnaround"
        items={choices}
        value={selected?.value ?? ""}
        onChange={(value) => {
          request.current?.abort();
          setPartMap(undefined);
          setAssetId(value);
        }}
        disabled={!choices.length}
      />
      <FileInput
        accept="image/png,image/webp,image/jpeg"
        data-agent-hidden
        onValueChange={(files, details) => {
          const file = files[0];
          if (!file || details.source === "agent") return;
          void importTurnaround(file)
            .then((bytes) => {
              setUpload({ name: file.name, bytes });
              setPartMap(undefined);
              setAssetId("imported");
            })
            .catch((error: unknown) => setStatus(String(error)));
        }}
      >
        <FileInputTrigger>Import artwork</FileInputTrigger>
      </FileInput>
      {mode === "reuse" ? (
        <>
          {repaintable.map(({ id, label }) => (
            <SwitchField
              key={id}
              label={`Repaint ${label}`}
              aria-label={`Repaint ${label}`}
              checked={targets.includes(id)}
              onCheckedChange={(checked) =>
                setTargets((ids) => (checked ? [...ids, id] : ids.filter((value) => value !== id)))
              }
            />
          ))}
        </>
      ) : (
        <>
          <TextField
            label="Region name"
            value={name}
            data-state={nameDraft}
            maxLength={48}
            onValueChange={setName}
          />
          <NumberField
            label="Subject height (m)"
            draft={heightDraft}
            min={0.15}
            max={6}
            step={0.01}
            value={height}
            onValueChange={(value, source) => value !== null && setHeight(value, source)}
          />
          <ChoiceField
            label="Region shape"
            items={techniques.filter(({ value }) =>
              value === "agent"
                ? !!doc && agents.length > 0
                : value === "face" || value === "depth"
                  ? !!paint && digest === part?.paint?.atlas
                  : true,
            )}
            value={technique}
            onChange={setTechnique}
          />
          {!active && !["face", "depth"].includes(technique) && doc && (
            <ChoiceField
              label="Destination"
              draft={destinationDraft}
              items={[
                { value: "new", label: "New character" },
                { value: "add", label: "Add to current character" },
              ]}
              value={destination}
              onChange={setDestination}
            />
          )}
          {technique === "path" && (
            <NumberField
              label="Root radius as % of height"
              draft={radiusDraft}
              min={0.3}
              max={35}
              step={0.1}
              value={radius}
              onValueChange={(value, source) => value !== null && setRadius(value, source)}
            />
          )}
          {technique === "depth" && (
            <NumberField
              label="Depth influence as % of height"
              draft={influenceDraft}
              min={3.5}
              max={35}
              step={0.5}
              value={influence}
              onValueChange={(value, source) => value !== null && setInfluence(value, source)}
            />
          )}
          {technique === "membrane" && (
            <ChoiceField
              label="Matching edges"
              draft={edgesDraft}
              items={[
                { value: "same", label: "Same direction" },
                { value: "opposite", label: "Opposite direction" },
              ]}
              value={edges}
              onChange={setEdges}
            />
          )}
          {technique === "map" && (
            <FileInput
              accept=".json"
              data-agent-hidden
              onValueChange={(files, details) => {
                const file = files[0];
                if (!file || details.source === "agent") return;
                if (file.size > 500000) {
                  setStatus("Choose a part map under 500 KB.");
                  return;
                }
                void file
                  .text()
                  .then((text) => setPartMap(decodeManualTraceMap(JSON.parse(text))))
                  .catch((error: unknown) => setStatus(String(error)));
              }}
            >
              <FileInputTrigger>Import part map</FileInputTrigger>
            </FileInput>
          )}
          {technique === "agent" && (
            <>
              <ChoiceField
                label="Workshop agent"
                items={agents}
                value={agent || agents[0]?.value || ""}
                onChange={setAgent}
              />
              <TextField
                label="Agent steering"
                data-state={briefDraft}
                value={brief}
                maxLength={4000}
                onValueChange={setBrief}
              />
              <ActionButton
                yoursOnly
                disabled={!sheet || !doc}
                onClick={(event) => fit(event.nativeEvent)}
              >
                Ask agent to fit parts
              </ActionButton>
              {partMap && (
                <output data-state="draft">{partMap.regions.length} fitted regions</output>
              )}
            </>
          )}
          <p>
            {technique === "face"
              ? "Mark the two pupils, nose, lips and chin in front."
              : technique === "depth"
                ? "Mark the same feature in front and profile."
                : technique === "path"
                  ? "Mark matching centres from root to tip in each view."
                  : "Mark the same region in front and profile. An empty outline uses the full silhouette."}
          </p>
          <div ref={gui} />
          <div className="core-trace-buttons">
            <ActionButton onClick={() => guides.current?.undo()}>Undo point</ActionButton>
            <ActionButton onClick={() => guides.current?.clear()}>Clear outlines</ActionButton>
          </div>
        </>
      )}
      {partMap && (
        <ActionButton
          yoursOnly
          onClick={(event) => {
            if (!session.isTrusted(event.nativeEvent)) return;
            const blob = new Blob(
              [JSON.stringify({ format: "irudd.trace-map.v1", ...partMap }, null, 2)],
              { type: "application/json" },
            );
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.download = "trace-part-map.json";
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1_000);
          }}
        >
          Save part map
        </ActionButton>
      )}
      <output role="status">{status}</output>
      <ActionButton
        disabled={
          building ||
          (mode === "reuse"
            ? !repaintTargets.length || !selected
            : !sheet || ((technique === "agent" || technique === "map") && !partMap))
        }
        onClick={(event) => build(event.nativeEvent)}
      >
        {mode === "reuse" ? "Repaint selected regions" : "Build traced form"}
      </ActionButton>
    </div>
  );
}
