import type { ReactNode } from "react";
import { useWorkshopWindow } from "../workshop-context.js";
import { ActionButton } from "../ui/controls.js";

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
      aria-label="Character and project files"
    >
      <div className="row-actions" data-agent-hidden>
        <ActionButton
          disabled={!state.project}
          onClick={(event) => {
            if (session.isTrusted(event.nativeEvent)) void editor?.openCharacter();
          }}
        >
          Open character…
        </ActionButton>
        <ActionButton
          onClick={(event) => {
            if (session.isTrusted(event.nativeEvent)) void editor?.changeProject("open");
          }}
        >
          Open project…
        </ActionButton>
        <ActionButton
          onClick={(event) => {
            if (session.isTrusted(event.nativeEvent)) void editor?.changeProject("untitled");
          }}
        >
          New untitled project
        </ActionButton>
      </div>
      {state.characters.length > 0 && (
        <>
          <h2>Recent characters</h2>
          <ul className="shell-recent-files" data-agent-hidden>
            {[...state.characters].reverse().map(({ documentId, label, revision }) => (
              <li key={documentId} data-recent-character={documentId}>
                <ActionButton
                  title={String(revision) + " edits saved"}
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
      {children}
    </section>
  );
}
