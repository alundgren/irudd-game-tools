import { useEffect, useRef, useState } from "react";
import { Toolbar, ToolbarButton } from "@ui-sdk/react/toolbar";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { isJsonObject, type Proposal } from "@irudd/document";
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

const activityKey = (item: Activity) =>
  JSON.stringify([
    item.at,
    item.actor.id,
    item.kind,
    item.label,
    item.targetPartId,
    item.proposalId,
  ]);

function activityEntries(activity: readonly Activity[] = []) {
  const unique = new Map<string, Activity>();
  for (const item of activity.filter(({ actor }) => actor.kind === "agent")) {
    const distinct = JSON.stringify([
      item.actor.id,
      item.kind,
      item.label,
      item.proposalId,
      item.targetPartId,
      item.camera,
    ]);
    unique.delete(distinct);
    unique.set(distinct, item);
  }
  return [...unique.values()];
}

export function activitySentence(item: Activity, proposals: readonly Proposal[] = []) {
  const name = item.actor.name ?? item.actor.id;
  const proposal = proposals.find(({ id }) => id === item.proposalId);
  const rename = proposal?.changes.find(
    ({ path, after }) => path.length === 1 && path[0] === "label" && typeof after === "string",
  );
  const label =
    typeof rename?.after === "string"
      ? `Rename → ${rename.after}`
      : (proposal?.summary ?? item.label);
  if (proposal?.status === "discarded") return `${name}’s draft was discarded: ${label}`;
  if (proposal?.status === "accepted") return `${name}’s draft was accepted: ${label}`;
  if (item.kind === "draft") return `${name} drafted: ${label}`;
  if (item.kind === "edit") return `${name} edited: ${label}`;
  return `${name} ${label.charAt(0).toLowerCase() + label.slice(1)}`;
}

function cameraOf(camera: Activity["camera"]): CameraPose | undefined {
  const vector = (v: unknown): v is [number, number, number] =>
    Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
  if (!isJsonObject(camera)) return undefined;
  const { position, target } = camera;
  if (vector(position) && vector(target)) return { position, target };
  return undefined;
}

export function Timeline() {
  const { state, store, session } = useWorkshopWindow();
  const history = state.inspect?.history.slice(-12) ?? [];
  const activity = activityEntries(state.session?.activity).slice(-12);
  const draft = state.inspect?.proposals.find(({ status }) => status === "draft");
  return (
    <Toolbar className="shell-timeline" aria-label="Workshop timeline" data-panel-interior>
      <div className="shell-lane">
        <span className="shell-lane-name">Edits</span>
        {history.map((item) =>
          item.kind === "create" ? (
            <span
              className="timeline-mark"
              key={item.revision}
              data-author={item.author.kind === "agent" ? "agent" : "person"}
              title={`Revision ${item.revision} · ${labelFor(item)}`}
            />
          ) : (
            <ActionButton
              render={<ToolbarButton />}
              tier={3}
              className="timeline-mark"
              key={item.revision}
              data-author={item.author.kind === "agent" ? "agent" : "person"}
              data-workshop-edit-pulse={item.revision === state.lastEdit?.revision ? "" : undefined}
              aria-label={`Show edit ${item.revision} for ${labelFor(item)}`}
              onClick={(event) =>
                void session.runEdit(
                  () => store.set({ historyFocus: { revision: item.revision } }),
                  { event: event.nativeEvent },
                  false,
                )
              }
            />
          ),
        )}
        {draft && <span data-state="draft" title={draft.summary} />}
      </div>
      <div className="shell-lane">
        <span className="shell-lane-name">Agent</span>
        {activity.map((item) => (
          <ActionButton
            render={<ToolbarButton />}
            tier={3}
            className="timeline-mark"
            key={activityKey(item)}
            data-author="agent"
            data-session-activity-actor={item.actor.id}
            aria-label={activitySentence(item, state.inspect?.proposals)}
            data-label={activitySentence(item, state.inspect?.proposals)}
            onClick={(event) =>
              void session.runEdit(
                () => store.set({ historyFocus: { activity: activityKey(item) } }),
                { event: event.nativeEvent },
                false,
              )
            }
          />
        ))}
      </div>
    </Toolbar>
  );
}

export function RevisionHistory() {
  const [author, setAuthor] = useState<Author>("all");
  const { state, editor, session } = useWorkshopWindow();
  const [selected, setSelected] = useState(state.historyFocus?.revision);
  const focused = useRef<HTMLLIElement>(null);
  const history = state.inspect?.history ?? [];
  const activity = activityEntries(state.session?.activity);
  useEffect(() => {
    focused.current?.scrollIntoView?.({ block: "nearest" });
    focused.current?.focus({ preventScroll: true });
  }, []);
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
            <li
              key={item.revision}
              className={item.undone ? "undone" : ""}
              data-workshop-edit-pulse={item.revision === state.lastEdit?.revision ? "" : undefined}
              tabIndex={-1}
              ref={item.revision === state.historyFocus?.revision ? focused : undefined}
            >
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
            {[...activity].reverse().map((item) => {
              const camera =
                item.kind === "look" &&
                /camera|view|focused|shading/i.test(item.label) &&
                item.label !== "Looked at your view"
                  ? cameraOf(item.camera)
                  : undefined;
              const recordedShading = isJsonObject(item.camera)
                ? item.camera["shading"]
                : undefined;
              const shading = displayModes.find((mode) => mode === recordedShading);
              return (
                <li
                  key={activityKey(item)}
                  tabIndex={-1}
                  ref={activityKey(item) === state.historyFocus?.activity ? focused : undefined}
                >
                  <span>{activitySentence(item, state.inspect?.proposals)}</span>
                  {camera && (
                    <ActionButton
                      tier={3}
                      className="timeline-replay"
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
                      ↺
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
