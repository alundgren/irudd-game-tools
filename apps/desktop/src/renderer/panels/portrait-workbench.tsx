import { useState } from "react";
import { Dialog, DialogBackdrop, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import {
  adultWardrobeParams,
  appendLandmarks,
  landmarkPass,
  nativePortraitLayer,
  profileFromMarks,
} from "@irudd/character";
import { depthFromPixels, depthOperations, depthRefusal } from "@irudd/character/art-fit";
import { humanWornCast } from "@irudd/character/human";
import {
  figureAnatomy,
  figureFrontFit,
  figureNativePortrait,
  figurePiece,
  figureProfileFit,
  figurePortraitDepth,
  type Json,
  type CharacterDocument,
} from "@irudd/document";
import { useActInput } from "../act-field.js";
import { stagePicture } from "../art-files.js";
import { ActionButton, ChoiceField } from "../ui/controls.js";
import type { EditorViewport } from "../viewport.js";
import { useWorkshopWindow } from "../workshop-context.js";
import { useCoreEdit } from "./core-edit.js";
import { NumberField } from "./core-fields.js";
import { MarkingPicture, useMarkingPicture } from "./marking-picture.js";

const modes = [
  { value: "paint", label: "Paint portrait" },
  { value: "landmarks", label: "Landmarks" },
  { value: "profile", label: "Profile trace" },
  { value: "depth", label: "Depth map" },
] as const;
type Mode = (typeof modes)[number]["value"];
type Guide = ReturnType<EditorViewport["portraitGuide"]>;

export function PortraitTools() {
  const { state, editor } = useWorkshopWindow();
  const [open, setOpen] = useState<{ stamp: string; guide: Guide | undefined }>();
  const { report } = useCoreEdit();
  const stamp = state.documentId + ":" + state.inspect?.revision + ":" + state.selection;
  const part = state.document?.parts.find(({ id }) => id === state.selection);
  const params = state.document && adultWardrobeParams(state.document);
  const head = state.document?.parts.find(({ slot }) => slot === "head");
  const painted = !!head && !!figureNativePortrait.read(head.features);
  const canPaint = !!(
    head &&
    params &&
    editor?.humanBody() &&
    !humanWornCast(params) &&
    params.style.faceFamily !== "Studio Rain"
  );
  const fitted = !!(
    part &&
    (figurePiece.read(part.features)?.piece === "head" ||
      figureAnatomy.read(part.features)?.region === "face")
  );
  const canDepth = !!part && !depthRefusal(part);
  const reasons: Partial<Record<Mode, string>> = {
    ...(!canPaint
      ? { paint: "Open a native adult with individual styling to paint a portrait." }
      : {}),
    ...(!fitted
      ? {
          landmarks: "Select a fitted head to match landmarks.",
          profile: "Select a fitted head to trace its profile.",
        }
      : {}),
    ...(!canDepth ? { depth: "Select a head or painted part that supports a depth map." } : {}),
  };
  return (
    <>
      <ActionButton
        onClick={() => {
          let guide: Guide | undefined;
          if (fitted && part && editor) {
            try {
              guide = editor.viewport.portraitGuide(part.id);
            } catch (error) {
              report(error);
            }
          }
          setOpen({ stamp, guide });
        }}
      >
        Open Portrait workbench
      </ActionButton>
      {open?.stamp === stamp && (
        <PortraitWorkbench
          key={stamp}
          guide={open.guide}
          reasons={reasons}
          painted={painted}
          close={() => setOpen(undefined)}
        />
      )}
    </>
  );
}

function PortraitWorkbench({
  reasons,
  painted,
  guide,
  close,
}: {
  reasons: Partial<Record<Mode, string>>;
  painted: boolean;
  guide: Guide | undefined;
  close: () => void;
}) {
  const { editor, state, session } = useWorkshopWindow();
  const doc = state.document;
  const part = doc?.parts.find(({ id }) => id === state.selection);
  const [mode, setMode] = useState<Mode | undefined>(
    modes.find(({ value }) => !reasons[value])?.value,
  );
  const [busy, setBusy] = useState(false);
  const [facing, setFacing, facingDraft] = useActInput<"right" | "left">(session, "right");
  const prior = part && figurePortraitDepth.read(part.features)?.field;
  const [mix, setMix, mixDraft] = useActInput(session, prior?.mix ?? 0.88);
  const front = useMarkingPicture(3);
  const optional = useMarkingPicture(3);
  const model = useMarkingPicture(32, false, guide?.image);
  const portrait = useMarkingPicture(32);
  const profile = useMarkingPicture(96);
  const depth = useMarkingPicture(0);
  const { edit } = useCoreEdit();
  if (!doc || !editor) return null;
  const { host, documentRegistry } = editor;
  const head = doc.parts.find(({ slot }) => slot === "head");
  const feature = (id: string, value: Json) => ({
    op: "feature.set",
    feature: id,
    part: part?.id,
    value,
  });

  function releasePortraitPlate(document: CharacterDocument, next?: string) {
    const digest = head && figureNativePortrait.read(head.features)?.layer;
    if (!digest || digest === next) return [];
    const { features: registry } = documentRegistry();
    const used = (features: CharacterDocument["features"], skipNative = false) =>
      Object.entries(features).some(
        ([key, payload]) =>
          (!skipNative || key !== figureNativePortrait.id) &&
          registry
            .get(key)
            ?.references(payload)
            .some((ref) => ref.kind === "asset" && ref.id === digest),
      );
    if (
      used(document.features) ||
      document.parts.some((part) => used(part.features, part.id === head?.id))
    )
      return [];
    return [{ op: "asset.remove", digest }];
  }

  async function operations() {
    if (mode === "paint") {
      const body = editor?.humanBody();
      const lip = front.marks[2];
      if (!head || !body || !lip) throw new Error("Mark both eyes and the lip seam.");
      const pixels = nativePortraitLayer(
        body,
        front.pixels(),
        front.marks,
        lip,
        optional.source ? { image: optional.pixels(), marks: optional.marks } : undefined,
      );
      const plate = document.createElement("canvas");
      plate.width = pixels.width;
      plate.height = pixels.height;
      plate.getContext("2d")?.putImageData(pixels, 0, 0);
      const blob = await new Promise<Blob>((resolve, reject) =>
        plate.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error("Could not save the portrait."))),
          "image/png",
        ),
      );
      const { digest, mediaType, byteLength } = await stagePicture(
        host,
        new Uint8Array(await blob.arrayBuffer()),
      );
      return [
        ...(doc?.assets.some((asset) => asset.digest === digest)
          ? []
          : [
              { op: "asset.add", asset: { digest, mediaType, byteLength, role: "portrait-plate" } },
            ]),
        {
          op: "feature.set",
          part: head.id,
          feature: figureNativePortrait.id,
          value: { layer: digest },
        },
        ...(doc ? releasePortraitPlate(doc, digest) : []),
      ];
    }
    if (!part || !doc) throw new Error("Select a head or painted region.");
    if (mode === "landmarks") {
      if (!guide) throw new Error("The model face is not ready.");
      const pass = landmarkPass(
        model.marks.map(([u, v]) => guide.pick(u, v)),
        portrait.marks,
        portrait.width / portrait.height,
      );
      return [
        feature(
          figureFrontFit.id,
          appendLandmarks(figureFrontFit.read(part.features)?.passes ?? [], pass),
        ),
      ];
    }
    if (mode === "profile") {
      const traced = profileFromMarks(profile.marks, facing, profile.width / profile.height);
      const fit = figureProfileFit.read({ [figureProfileFit.id]: traced });
      if (!fit) throw new Error("The trace did not make a usable profile.");
      const previous = figureProfileFit.read(part.features);
      return [
        feature(
          figureProfileFit.id,
          figureProfileFit.json({
            ...fit,
            ...(previous?.side ? { side: previous.side } : {}),
            ...(previous?.relief === undefined ? {} : { relief: previous.relief }),
          }),
        ),
      ];
    }
    const next = depth.source
      ? depthFromPixels(depth.pixels().data, depth.width, depth.height)
      : prior;
    if (!next) throw new Error("Choose a depth map first.");
    return depthOperations(doc, part.id, { ...next, mix });
  }

  const labels = {
    paint: "Paint native portrait",
    landmarks: "Match facial landmarks",
    profile: "Trace side portrait",
    depth: "Adjust portrait depth",
  };
  const ready =
    mode === "paint"
      ? front.marks.length === 3
      : mode === "landmarks"
        ? !!guide && model.marks.length >= 3 && model.marks.length === portrait.marks.length
        : mode === "profile"
          ? profile.marks.length >= 4
          : !!(depth.source || prior);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogBackdrop className="shell-backdrop" />
      <DialogContent className="family-dialog portrait-workbench">
        <header className="family-dialog-bar">
          <DialogTitle>Portrait workbench</DialogTitle>
          <ActionButton onClick={close}>Close portrait workbench</ActionButton>
        </header>
        <SegmentedControl
          aria-label="Portrait tool"
          value={mode ?? null}
          onValueChange={(next) => {
            if (next) setMode(next);
          }}
        >
          {modes.map(({ value, label }) => (
            <SegmentedControlItem
              value={value}
              key={value}
              disabled={!!reasons[value]}
              title={reasons[value]}
            >
              {label}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
        {Object.values(reasons).map((reason) => (
          <p className="micro" key={reason}>
            {reason}
          </p>
        ))}
        {mode === "paint" && (
          <>
            <p>
              Mark both eyes and the lip seam. For profile paint, mark the eye, nose tip and lips on
              a right-facing photo.
            </p>
            <div className="portrait-photos">
              <MarkingPicture label="Front portrait" picture={front} />
              <MarkingPicture label="Right-facing profile (optional)" picture={optional} />
            </div>
          </>
        )}
        {mode === "landmarks" && (
          <>
            <p>
              Mark corresponding points on both faces in the same order. Start with two widely
              spaced alignment points.
            </p>
            <div className="portrait-photos">
              <MarkingPicture label="Model face" picture={model} importable={false} />
              <MarkingPicture label="Portrait" picture={portrait} />
            </div>
          </>
        )}
        {mode === "profile" && (
          <>
            <p>Trace the outline from the brow down over the nose, lips and chin.</p>
            <ChoiceField
              label="Facing"
              items={["right", "left"] as const}
              value={facing}
              draft={facingDraft}
              onChange={setFacing}
            />
            <MarkingPicture label="Side portrait" picture={profile} />
          </>
        )}
        {mode === "depth" && (
          <>
            <MarkingPicture label="Grayscale depth map" picture={depth} />
            <NumberField
              label="Depth strength"
              min={0}
              max={1}
              step={0.01}
              value={mix}
              draft={mixDraft}
              onValueChange={(value, source) => {
                if (value !== null) setMix(value, source);
              }}
            />
          </>
        )}
        <div className="family-dialog-bar">
          {mode && (
            <ActionButton
              disabled={!ready || busy}
              title={
                ready
                  ? undefined
                  : mode === "paint"
                    ? "Load a front photo and mark both eyes and the lip seam."
                    : "Add the required image and marks first."
              }
              onClick={(event) => {
                setBusy(true);
                void edit(event.nativeEvent, async (commit, agent) => {
                  const label = labels[mode];
                  if (
                    (await commit(
                      { type: "edit", ops: await operations(), summary: label },
                      label,
                    )) &&
                    !agent
                  )
                    close();
                }).finally(() => setBusy(false));
              }}
            >
              {labels[mode]}
            </ActionButton>
          )}
          {mode === "paint" && head && painted && (
            <ActionButton
              tone="danger"
              onClick={(event) =>
                void edit(event.nativeEvent, async (commit, agent) => {
                  if (
                    (await commit(
                      {
                        type: "edit",
                        ops: [
                          {
                            op: "feature.set",
                            part: head.id,
                            feature: figureNativePortrait.id,
                            value: null,
                          },
                          ...releasePortraitPlate(doc),
                        ],
                      },
                      "Remove portrait paint",
                    )) &&
                    !agent
                  )
                    close();
                })
              }
            >
              Remove portrait paint
            </ActionButton>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
