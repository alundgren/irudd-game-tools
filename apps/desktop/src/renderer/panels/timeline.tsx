import { useState } from "react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { isJsonObject } from "@irudd/document";
import type { HistoryItem } from "@irudd/workshop/contract";
import type { SessionState } from "@irudd/workshop/wire";
import { ActionButton } from "../ui/controls.js";
import { useWorkshopWindow } from "../workshop-context.js";
import { displayModes, type CameraPose } from "../viewport.js";

const labelFor = (item: HistoryItem) =>
  item.summary ??
  (item.undoes
    ? `Undo revision ${item.undoes}`
    : item.restores
      ? `Restore revision ${item.restores}`
      : item.kind);

type Activity = SessionState["activity"][number];
type Author = "all" | "human" | "agent";

function cameraOf(camera: Activity["camera"]): CameraPose | undefined {
  const vector = (v: unknown): v is [number, number, number] =>
    Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
  if (!isJsonObject(camera)) return undefined;
  const { position, target } = camera;
  if (vector(position) && vector(target)) return { position, target };
  return undefined;
}

export function Timeline() {
  const { state } = useWorkshopWindow();
  const history = state.inspect?.history.slice(-12) ?? [];
  const activity =
    state.session?.activity.filter(({ actor }) => actor.kind === "agent").slice(-12) ?? [];
  const draft = state.inspect?.proposals.find(({ status }) => status === "draft");
  return (
    <div className="shell-timeline" aria-label="Workshop timeline">
      <div className="shell-lane">
        <span className="shell-lane-name">Edits</span>
        {history.map((item) => (
          <span
            key={item.revision}
            data-author={item.author.kind === "agent" ? "agent" : "person"}
            title={`Revision ${item.revision} · ${labelFor(item)} · ${item.author.name ?? item.author.id}`}
          />
        ))}
        {draft && <span data-state="draft" title={draft.summary} />}
      </div>
      <div className="shell-lane">
        <span className="shell-lane-name">Agent</span>
        {activity.map(({ at, label, actor }, index) => (
          <span
            key={`${at}-${index}`}
            data-author="agent"
            title={`${actor.name ?? actor.id} · ${label}`}
          />
        ))}
      </div>
    </div>
  );
}

export function RevisionHistory() {
  const [author, setAuthor] = useState<Author>("all");
  const [selected, setSelected] = useState<number>();
  const { state, editor, session } = useWorkshopWindow();
  const history = state.inspect?.history ?? [];
  const activity = state.session?.activity.filter(({ actor }) => actor.kind === "agent") ?? [];
  return (
    <div className="collab-history">
      <Select<Author>
        value={author}
        onValueChange={(value) => {
          if (value) setAuthor(value);
        }}
        items={[
          { value: "all", label: "Everyone" },
          { value: "human", label: "You" },
          { value: "agent", label: "Agents" },
        ]}
      >
        <SelectTrigger aria-label="Show revisions by">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">Everyone</SelectItem>
          <SelectItem value="human">You</SelectItem>
          <SelectItem value="agent">Agents</SelectItem>
        </SelectContent>
      </Select>
      <h3>Edits</h3>
      <ol id="history" className="history">
        {[...history]
          .reverse()
          .filter((item) => author === "all" || item.author.kind === author)
          .map((item) => (
            <li key={item.revision} className={item.undone ? "undone" : ""}>
              <ActionButton
                tier={3}
                aria-expanded={selected === item.revision}
                onClick={() => setSelected(selected === item.revision ? undefined : item.revision)}
              >
                Revision {item.revision} · {labelFor(item)}
              </ActionButton>
              <span data-author={item.author.kind === "agent" ? "agent" : "person"}>
                {item.author.name ?? item.author.id} · {item.changeCount} changes
                {item.undone ? " · undone" : ""}
                {item.author.id !== item.actor.id
                  ? ` · accepted by ${item.actor.name ?? item.actor.id}`
                  : ""}
              </span>
              {selected === item.revision && (
                <div className="row-actions">
                  {item.revision < (state.inspect?.revision ?? 0) && (
                    <ActionButton
                      yoursOnly
                      onClick={(event) => {
                        if (session.isTrusted(event.nativeEvent))
                          void editor?.restoreRevision(item.revision, event.nativeEvent);
                      }}
                    >
                      Restore revision {item.revision}
                    </ActionButton>
                  )}
                  {item.kind !== "create" && item.kind !== "upgrade" && !item.undone && (
                    <ActionButton
                      yoursOnly
                      onClick={(event) => {
                        if (session.isTrusted(event.nativeEvent))
                          void editor?.undoRevision(item.revision, event.nativeEvent);
                      }}
                    >
                      Undo revision {item.revision}
                    </ActionButton>
                  )}
                </div>
              )}
            </li>
          ))}
      </ol>
      {author !== "human" && (
        <section aria-label="Agent activity">
          <h3>Agent</h3>
          <ol className="history">
            {[...activity].reverse().map((item, index) => {
              const camera = cameraOf(item.camera);
              const recordedShading = isJsonObject(item.camera)
                ? item.camera["shading"]
                : undefined;
              const shading = displayModes.find((mode) => mode === recordedShading);
              return (
                <li key={`${item.at}-${index}`}>
                  <span>
                    {item.actor.name ?? item.actor.id} · {item.label}
                  </span>
                  {camera && (
                    <ActionButton
                      tier={3}
                      aria-label={`Replay camera: ${item.label}`}
                      onClick={(event) => {
                        void session.runEdit(
                          (_, agent) => {
                            if (shading) editor?.viewport.setDisplay(shading);
                            return editor?.viewport.setCameraPose(
                              camera,
                              agent
                                ? session.beginCameraCommand("replayed a camera view")
                                : undefined,
                            );
                          },
                          { event: event.nativeEvent },
                          false,
                        );
                      }}
                    >
                      Replay camera
                    </ActionButton>
                  )}
                </li>
              );
            })}
          </ol>
        </section>
      )}
    </div>
  );
}
