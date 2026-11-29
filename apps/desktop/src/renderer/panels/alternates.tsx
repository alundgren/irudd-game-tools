import { useEffect, useState } from "react";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/react/alert-dialog";
import { readDocument } from "@irudd/document";
import { ActionButton, TextField } from "../ui/controls.js";
import { useWorkshopWindow } from "../workshop-context.js";
import { failure } from "./context.js";
import {
  listAlternates,
  onAlternatesChange,
  removeAlternate,
  type AlternateCover,
} from "./alternate-shelf.js";

export function Alternates() {
  const { state } = useWorkshopWindow();
  return (
    state.project && (
      <AlternateShelf key={state.project.directory} project={state.project.directory} />
    )
  );
}

function AlternateShelf({ project }: { project: string }) {
  const { state, editor, session, store } = useWorkshopWindow();
  const [covers, setCovers] = useState<readonly AlternateCover[]>([]);
  const [label, setLabel] = useState("");
  const [remove, setRemove] = useState<AlternateCover>();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => {
    let active = true;
    let generation = 0;
    function refresh() {
      const ticket = ++generation;
      void listAlternates(project)
        .then((next) => {
          if (active && ticket === generation)
            setCovers(next.sort((a, b) => b.savedAt - a.savedAt));
        })
        .catch((error: unknown) => {
          if (active && ticket === generation) setNote(failure(error));
        });
    }
    refresh();
    const unsubscribe = onAlternatesChange((changed) => {
      if (changed === project) refresh();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [project]);

  function compare(cover: AlternateCover, event: Event) {
    if (!state.document || !editor) return;
    const result = readDocument(cover.document, { registry: editor.documentRegistry() });
    if (!result.ok) return setNote("This variation could not be opened.");
    const id = "prop-" + crypto.randomUUID();
    const { id: documentId, label } = state.document;
    void session
      .runEdit(
        async (commit, agent) => {
          if (
            (await commit(
              {
                type: "proposal.create",
                proposal: id,
                summary: cover.title,
                content: { kind: "replace", document: { ...result.value, id: documentId, label } },
              },
              "Compare saved variation",
            )) &&
            !agent
          ) {
            if (store.read().stage === "start") store.switchStage("refine");
            await editor.showDraftGhost(id);
          }
        },
        { event },
      )
      .catch((error: unknown) => setNote(failure(error)));
  }

  async function save() {
    if (!editor || busy) return;
    setBusy(true);
    try {
      await editor.proposals.saveCurrent(label);
      setLabel("");
    } catch (error) {
      setNote(failure(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Collapsible id="alternate-shelf" className="core-section">
      <CollapsibleTrigger>Variations and alternates</CollapsibleTrigger>
      <CollapsiblePanel className="collab-fields">
        <div data-agent-hidden>
          <TextField
            label="Variation name"
            maxLength={120}
            value={label}
            onValueChange={setLabel}
          />
          <ActionButton
            yoursOnly
            disabled={!state.document || busy || !!state.draftGhost}
            reason={
              !state.document
                ? "Open or create a character first."
                : state.draftGhost
                  ? "Close the draft preview first."
                  : "Wait for the variation to save."
            }
            onClick={(event) => {
              if (session.isTrusted(event.nativeEvent)) void save();
            }}
          >
            Keep current variation
          </ActionButton>
        </div>
        {covers.map((cover) => (
          <div key={cover.id} className="row-actions">
            <img src={cover.thumbnail} alt="" height={56} />
            <ActionButton
              aria-label={`Compare ${cover.title}`}
              disabled={!state.document}
              reason="Open or create a character first."
              onClick={(event) => compare(cover, event.nativeEvent)}
            >
              Compare {cover.title}
            </ActionButton>
            <ActionButton
              yoursOnly
              aria-label={`Remove ${cover.title}`}
              onClick={(event) => {
                if (session.isTrusted(event.nativeEvent)) setRemove(cover);
              }}
            >
              Remove
            </ActionButton>
          </div>
        ))}
        {note && <p role="status">{note}</p>}
      </CollapsiblePanel>
      <AlertDialog
        open={!!remove}
        onOpenChange={(open) => {
          if (!open) setRemove(undefined);
        }}
      >
        <AlertDialogBackdrop data-agent-hidden />
        <AlertDialogContent className="shell-confirm" data-agent-hidden>
          <AlertDialogTitle>Remove {remove?.title} from alternates?</AlertDialogTitle>
          <AlertDialogDescription>
            The saved character stays in this project.
          </AlertDialogDescription>
          <div className="row-actions">
            <ActionButton onClick={() => setRemove(undefined)}>Cancel</ActionButton>
            <ActionButton
              yoursOnly
              tone="danger"
              onClick={(event) => {
                if (!remove || !session.isTrusted(event.nativeEvent)) return;
                void removeAlternate(remove).catch((error: unknown) => setNote(failure(error)));
                setRemove(undefined);
              }}
            >
              Remove alternate
            </ActionButton>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </Collapsible>
  );
}
