import { stagePicture, type BriefDraft } from "../art-files.js";
import { deckText, parseDecks } from "../choice-decks.js";
import {
  redrawDirection,
  replayDirection,
  directionCode,
  type Direction,
  type Strength,
} from "../direction.js";
import type { ActionSource, WindowSession } from "../window-session.js";
import { failure, type PanelContext } from "./context.js";

export const referenceRoles = ["Face", "Body silhouette", "Garment", "Color and surface"] as const;
type Role = (typeof referenceRoles)[number];
interface Picture {
  id: string;
  name: string;
  pictureRole: Role;
  digest: string;
  url: string;
}
const pictureLabel = (picture: Picture) =>
  (picture.pictureRole + ": " + picture.name).slice(0, 120);

interface Settings {
  text: string;
  code: string;
  strength: Strength;
  direction?: Direction;
  references: Picture[];
  draft?: Partial<Pick<Settings, "text" | "code" | "strength">>;
  protected: Set<string>;
  note: string;
}

export function createVariation(ctx: PanelContext, onProtection: () => void) {
  const drafts = new Map<string, Settings>();
  const listeners = new Set<() => void>();
  let revision = 0;
  function publish() {
    revision++;
    listeners.forEach((listener) => listener());
  }

  function current() {
    const id = ctx.documentId;
    if (!id || ctx.view?.documentId !== id) return undefined;
    let settings = drafts.get(id);
    if (!settings) {
      settings = {
        text: "",
        code: "",
        strength: "exploratory",
        references: [],
        protected: new Set(),
        note: "",
      };
      drafts.set(id, settings);
    }
    return settings;
  }
  function update(fn: (s: Settings) => void) {
    const s = current();
    if (!s) return;
    s.note = "";
    try {
      fn(s);
    } catch (error) {
      s.note = failure(error);
    }
    publish();
  }
  function setDirection(s: Settings, d: Direction) {
    s.direction = d;
    s.strength = d.strength;
    s.code = directionCode(d);
  }
  function enrich(brief: BriefDraft): BriefDraft {
    const s = current();
    if (
      !s ||
      (brief.kind !== "variation" && brief.kind !== "turnaround") ||
      ctx.documentId !== brief.documentId
    )
      return brief;
    const d = s.direction;
    const protectedParts = [...new Set([...(brief.protected ?? []), ...s.protected])];
    return {
      ...brief,
      ...(d
        ? {
            variation: {
              strength: d.strength,
              seed: d.seed,
              magnitude: d.magnitude,
              cues: d.cues,
              choices: d.decks.map(({ label, value }) => ({ label, value })),
            },
          }
        : {}),
      ...(protectedParts.length ? { protected: protectedParts } : {}),
      attachments: [
        ...brief.attachments,
        ...s.references
          .filter(
            (a) =>
              !brief.attachments.some(
                (b) =>
                  b.role === "reference" && b.digest === a.digest && b.label === pictureLabel(a),
              ),
          )
          .map((picture) => ({
            role: "reference" as const,
            digest: picture.digest,
            label: pictureLabel(picture),
          })),
      ],
    };
  }
  return {
    revision: () => revision,
    subscribe(this: void, listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    enrich,
    current,
    input<K extends "text" | "code" | "strength">(
      key: K,
      value: Settings[K],
      source: ActionSource,
      session: WindowSession,
    ) {
      const settings = current();
      if (!settings) return;
      if (source.source === "agent") {
        if (!session.isAgentExecuting()) return;
        if (!settings.draft) {
          settings.draft = {};
          session.resetFieldAfterAct(() => {
            delete settings.draft;
            publish();
          });
        }
        settings.draft[key] = value;
      } else if (session.isTrusted(source.event)) settings[key] = value;
      publish();
    },
    drawDirection() {
      let direction: Direction | undefined;
      update((s) => {
        direction = redrawDirection(
          s.direction,
          s.draft?.strength ?? s.strength,
          undefined,
          parseDecks(s.draft?.text ?? s.text),
        );
        const strength = s.strength;
        setDirection(s, direction);
        if (s.draft?.strength !== undefined) s.strength = strength;
      });
      return direction;
    },
    clear: () =>
      update((s) => {
        delete s.direction;
        s.code = "";
      }),
    replay: (code?: string) =>
      update((s) => {
        const direction = replayDirection(code ?? s.code);
        setDirection(s, direction);
        s.text = deckText(direction.decks);
      }),
    async copy() {
      const direction = current()?.direction;
      if (!direction) return;
      try {
        await ctx.api.copyDirection(directionCode(direction));
        update((s) => {
          s.note = "Direction code copied.";
        });
      } catch (error) {
        update((s) => {
          s.note = failure(error);
        });
      }
    },
    pinCue: (index: number, on: boolean) =>
      update((s) => {
        const direction = s.direction;
        if (!direction) return;
        direction.pins[index] = on ? direction.seed : null;
        setDirection(s, redrawDirection(direction, direction.strength, direction.seed));
      }),
    pinChoice: (name: string, on: boolean) =>
      update((s) => {
        const direction = s.direction;
        const deck = direction?.decks.find(({ label }) => label === name);
        if (!direction || !deck) return;
        deck.pin = on ? direction.seed : null;
        setDirection(s, redrawDirection(direction, direction.strength, direction.seed));
      }),
    protect: (part: string, on: boolean) =>
      update((s) => {
        if (!on) s.protected.delete(part);
        else if (s.protected.size >= 32) throw new Error("Choose up to 32 protected parts.");
        else s.protected.add(part);
        onProtection();
      }),
    role: (id: string, role: Role) =>
      update((s) => {
        const picture = s.references.find((item) => item.id === id);
        if (picture) picture.pictureRole = role;
      }),
    remove: (id: string) =>
      update((s) => {
        const picture = s.references.find((item) => item.id === id);
        if (picture) URL.revokeObjectURL(picture.url);
        s.references = s.references.filter((item) => item.id !== id);
      }),
    async attach(files: readonly File[], role: Role) {
      const s = current();
      if (!s) return;
      try {
        const { limits } = await ctx.host.call("art.capabilities", {});
        for (const file of files) {
          if (s.references.length >= limits.attachments)
            throw new Error("Attach up to eight references.");
          if (file.size > limits.attachmentBytes) throw new Error("Choose an image under 16 MiB.");
          const bytes = new Uint8Array(await file.arrayBuffer());
          if (current() !== s) return;
          const image = await stagePicture(ctx.host, bytes);
          if (current() !== s) return;
          if (s.references.length >= limits.attachments)
            throw new Error("Attach up to eight references.");
          if (
            !s.references.some(
              ({ digest, name, pictureRole }) =>
                digest === image.digest && name === file.name && pictureRole === role,
            )
          )
            s.references.push({
              id: crypto.randomUUID(),
              name: file.name,
              pictureRole: role,
              digest: image.digest,
              url: URL.createObjectURL(file),
            });
        }
        s.note = "";
      } catch (error) {
        s.note = failure(error);
      }
      publish();
    },
    reset() {
      for (const { references } of drafts.values())
        for (const picture of references) URL.revokeObjectURL(picture.url);
      drafts.clear();
      publish();
    },
  };
}
