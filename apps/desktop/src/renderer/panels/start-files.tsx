import type { ReactNode } from "react";
import { useWorkshopWindow } from "../workshop-context.js";
import { ActionButton } from "../ui/controls.js";
import { StartExamples } from "./core-start.js";

export function StartFiles({ children }: { children: ReactNode }) {
  const { editor, state, session } = useWorkshopWindow();
  const recentProjects = state.recentProjects.filter(
    (directory) => directory !== state.project?.directory,
  );

  return (
    <section
      id="start-files"
      className="shell-start-files"
      tabIndex={-1}
      aria-labelledby="start-files-title"
    >
      <h2 id="start-files-title">Open existing work</h2>
      <div className="core-launch-files" data-agent-hidden>
        <div>
          <ActionButton
            className="core-launch-card"
            aria-label="Open character…"
            disabled={!state.project}
            reason="Open or create a project first."
            onClick={(event) => {
              if (session.isTrusted(event.nativeEvent)) void editor?.openCharacter();
            }}
          >
            <span aria-hidden="true" className="core-launch-art">
              ↗
            </span>
            <span className="core-launch-card-copy">
              <strong>Open character…</strong>
              <small>Open a character file.</small>
            </span>
          </ActionButton>
        </div>
        <ActionButton
          className="core-launch-card"
          aria-label="Open project…"
          onClick={(event) => {
            if (session.isTrusted(event.nativeEvent)) void editor?.changeProject("open");
          }}
        >
          <span aria-hidden="true" className="core-launch-art">
            ↗
          </span>
          <span className="core-launch-card-copy">
            <strong>Open project…</strong>
            <small>Open a project folder that holds characters.</small>
          </span>
        </ActionButton>
      </div>
      {state.characters.length > 0 && (
        <>
          <h2>Recent characters</h2>
          <ul className="shell-recent-files" data-agent-hidden>
            {[...state.characters].reverse().map(({ documentId, label, revision }) => (
              <li key={documentId} data-recent-character={documentId}>
                <ActionButton
                  title={
                    state.unsavedCharacters.includes(documentId)
                      ? "Not saved to a file"
                      : String(revision) + " edits saved"
                  }
                  onClick={(event) => {
                    if (session.isTrusted(event.nativeEvent))
                      void editor?.chooseCharacter(documentId);
                  }}
                >
                  {label ?? documentId}
                </ActionButton>
              </li>
            ))}
          </ul>
        </>
      )}
      {recentProjects.length > 0 && (
        <>
          <h2>Recent projects</h2>
          <ul className="shell-recent-files" data-agent-hidden>
            {recentProjects.map((directory) => (
              <li key={directory}>
                <ActionButton
                  title={directory}
                  onClick={(event) => {
                    if (session.isTrusted(event.nativeEvent))
                      void editor?.changeProject("open", directory);
                  }}
                >
                  {directory.split(/[\\/]/).at(-1) ?? directory}
                </ActionButton>
              </li>
            ))}
          </ul>
        </>
      )}
      <StartExamples />
      {children}
    </section>
  );
}
