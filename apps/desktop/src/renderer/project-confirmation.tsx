import { useEffect, useRef, useState } from "react";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@ui-sdk/react/alert-dialog";
import type { DesktopApi } from "../shared/api.js";
import type { Editor } from "./editor.js";
import type { WindowStore } from "./window-state.js";
import { failure } from "./panels/context.js";

type FileBridge = Pick<
  DesktopApi,
  | "onUnsavedCharacters"
  | "fileActionsReady"
  | "respondToLeave"
  | "onLeaveProject"
  | "onFileAction"
  | "onFileProblem"
>;
type FileEditor = Pick<Editor, "openCharacter" | "saveCharacter" | "changeProject">;

export function hasOpenModal(): boolean {
  return Boolean(
    document.querySelector(
      'dialog[open], [aria-modal="true"][data-open], [data-workshop-modal][data-open]',
    ),
  );
}

export function ProjectConfirmation({
  api,
  editor,
  store,
}: {
  api: FileBridge;
  editor: FileEditor | null;
  store: WindowStore;
}) {
  const [request, setRequest] = useState<string | null>(null);
  const [name, setName] = useState<string>();
  const save = useRef<HTMLButtonElement>(null);
  const currentEditor = useRef(editor);
  useEffect(() => {
    currentEditor.current = editor;
  }, [editor]);

  useEffect(() => {
    const offLeave = api.onLeaveProject((id) => {
      const { document, documentId, unsavedCharacters } = store.read();
      setName(documentId && unsavedCharacters.includes(documentId) ? document?.label : undefined);
      setRequest(id);
    });
    const offUnsaved = api.onUnsavedCharacters((ids) => store.set({ unsavedCharacters: ids }));
    const offProblem = api.onFileProblem((message) =>
      store.set({ banner: { kind: "error", message, details: [] } }),
    );
    const offFile = api.onFileAction((action) => {
      if (hasOpenModal()) return;
      const current = currentEditor.current;
      if (action === "new-character") store.switchStage("start");
      else if (action === "save-character") void current?.saveCharacter();
      else if (action === "open-character") void current?.openCharacter();
      else void current?.changeProject(action === "open-project" ? "open" : action);
    });
    const report = (error: unknown) => store.set({ status: failure(error) });
    void api.fileActionsReady(true).catch(report);
    return () => {
      offFile();
      offProblem();
      offLeave();
      offUnsaved();
      void api.fileActionsReady(false).catch(report);
    };
  }, [api, store]);

  return (
    <AlertDialog
      open={request !== null}
      onOpenChange={(open, details) => {
        if (open || !request || details.source === "agent") return;
        const answer = details.returnValue;
        setRequest(null);
        void api
          .respondToLeave(request, answer === "save" || answer === "discard" ? answer : "keep")
          .catch((error: unknown) => store.set({ status: failure(error) }));
      }}
    >
      <AlertDialogBackdrop className="shell-backdrop" data-agent-hidden />
      <AlertDialogContent
        className="shell-confirm"
        data-project-confirm
        data-workshop-modal
        data-agent-hidden
        initialFocus={() => save.current}
      >
        <AlertDialogTitle>Save changes before leaving?</AlertDialogTitle>
        <AlertDialogDescription>
          {name
            ? `Save changes to ${name}${store.read().unsavedCharacters.length > 1 ? " and other characters" : ""} before leaving this untitled project.`
            : "Save your work to character files before leaving this untitled project."}
        </AlertDialogDescription>
        <div className="row-actions">
          <AlertDialogClose ref={save} value="save" data-variant="solid">
            Save character…
          </AlertDialogClose>
          <AlertDialogClose value="discard">Discard</AlertDialogClose>
          <AlertDialogClose value="keep">Keep editing</AlertDialogClose>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
