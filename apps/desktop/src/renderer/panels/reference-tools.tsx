import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { adultWardrobeParams, referenceGlb } from "@irudd/character";
import { fitReference, referenceVertices } from "@irudd/character/human";
import { ActionButton } from "../ui/controls.js";
import { useActInput } from "../act-field.js";
import type { WindowSession } from "../window-session.js";
import { useWorkshopWindow } from "../workshop-context.js";
import { ChoiceField } from "./core-fields.js";
import { useCoreEdit } from "./core-edit.js";
import { FittingRoom } from "./fitting-room.js";
import type { FittingOpening, FittingReferences } from "./fitting-session.js";
import { referenceRoles } from "./variation.js";

export function ReferencePictures() {
  const { editor, state } = useWorkshopWindow();
  return editor && <Pictures key={state.documentId} variation={editor.variation} />;
}

function Pictures({
  variation,
}: {
  variation: NonNullable<ReturnType<typeof useWorkshopWindow>["editor"]>["variation"];
}) {
  const { session } = useWorkshopWindow();
  useSyncExternalStore(variation.subscribe, variation.revision);
  const [role, setRole, draft] = useActInput<(typeof referenceRoles)[number]>(
    session,
    referenceRoles[0],
  );
  const [over, setOver] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const settings = variation.current();
  if (!settings) return null;
  return (
    <div className="core-fields" id="reference-pictures">
      <ChoiceField
        label="Reference role"
        items={referenceRoles}
        value={role}
        draft={draft}
        onChange={setRole}
      />
      <div
        className="reference-drop"
        data-drag-over={over || undefined}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          if (session.isTrusted(event.nativeEvent))
            void variation.attach(Array.from(event.dataTransfer.files), role);
        }}
      >
        <ActionButton
          yoursOnly
          onClick={(event) => {
            if (session.isTrusted(event.nativeEvent)) file.current?.click();
          }}
        >
          Add visual references…
        </ActionButton>
        <p>Drop pictures here.</p>
        <input
          ref={file}
          aria-label="Reference pictures"
          type="file"
          hidden
          data-agent-hidden
          multiple
          accept="image/png,image/jpeg,image/webp"
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = "";
            if (session.isTrusted(event.nativeEvent)) void variation.attach(files, role);
          }}
        />
      </div>
      {settings.references.map((reference) => (
        <div className="reference-picture" key={reference.id}>
          <img src={reference.url} alt="" />
          <div className="core-fields">
            <strong>{reference.name}</strong>
            <ChoiceField
              label={"Role for " + reference.name}
              items={referenceRoles}
              value={reference.pictureRole}
              onChange={(next) => variation.role(reference.id, next)}
            />
            <ActionButton tier={3} onClick={() => variation.remove(reference.id)}>
              Remove {reference.name}
            </ActionButton>
          </div>
        </div>
      ))}
      {settings.note && <p role="status">{settings.note}</p>}
    </div>
  );
}

const retainedReferences = new WeakMap<
  WindowSession,
  { documentId: string; references: FittingReferences }
>();

function referencesFor(session: WindowSession, documentId: string) {
  const known = retainedReferences.get(session);
  if (known?.documentId === documentId) return known.references;
  const references: FittingReferences = {};
  retainedReferences.set(session, { documentId, references });
  return references;
}

export function FitReferenceTools({ family = false }: { family?: boolean }) {
  const { state, store, editor, session } = useWorkshopWindow();
  const [opening, setOpening] = useState<FittingOpening & { references: FittingReferences }>();
  const [openedStudy, setOpenedStudy] = useState<string>();
  const file = useRef<HTMLInputElement>(null);
  const { ops } = useCoreEdit();
  const doc = state.document;
  const params = doc && adultWardrobeParams(doc);
  const body = editor?.humanBody();
  const revision = state.inspect?.revision;
  const directory = state.project?.directory ?? "";
  if (
    !family &&
    doc &&
    params &&
    body &&
    revision !== undefined &&
    state.studyComparison === doc.id &&
    openedStudy !== doc.id
  ) {
    setOpenedStudy(doc.id);
    setOpening({
      doc,
      params,
      body,
      base: { documentId: doc.id, revision },
      references: referencesFor(session, directory + "|" + doc.id),
    });
  }
  useEffect(() => {
    if (openedStudy && state.studyComparison === openedStudy) store.set({ studyComparison: null });
  }, [openedStudy, state.studyComparison, store]);
  if (!doc || !params || !body || revision === undefined) return null;
  return (
    <div className="core-fields">
      <ActionButton
        onClick={() =>
          setOpening({
            doc,
            params,
            body,
            base: { documentId: doc.id, revision },
            references: referencesFor(session, directory + "|" + doc.id),
          })
        }
      >
        {family ? "Open Fitting room for head transfer" : "Open Fitting room"}
      </ActionButton>
      {!family && (
        <>
          <ActionButton
            yoursOnly
            onClick={(event) => {
              if (session.isTrusted(event.nativeEvent)) file.current?.click();
            }}
          >
            Quick fit upright mesh…
          </ActionButton>
          <input
            ref={file}
            aria-label="3D reference file"
            type="file"
            hidden
            data-agent-hidden
            accept=".obj,.glb"
            onChange={(event) => {
              const selected = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (!selected || !session.isTrusted(event.nativeEvent)) return;
              void ops(event.nativeEvent, "Fit adult to " + selected.name, async () => {
                const vertices = selected.name.toLowerCase().endsWith(".glb")
                  ? await referenceGlb(await selected.arrayBuffer())
                  : referenceVertices(await selected.text());
                return [{ op: "generation.steer", params: fitReference(body, params, vertices) }];
              });
            }}
          />
        </>
      )}
      {opening?.base.documentId === doc.id && (
        <FittingRoom
          opening={opening}
          currentOpening={{ doc, params, body, base: { documentId: doc.id, revision } }}
          references={opening.references}
          family={family}
          close={() => setOpening(undefined)}
        />
      )}
    </div>
  );
}

export function HeadFamilyTools() {
  return <FitReferenceTools family />;
}
