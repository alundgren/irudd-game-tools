import { stagePicture, type BriefDraft } from "../art-files.js";
import { deckText, parseDecks } from "../choice-decks.js";
import {
  redrawDirection,
  replayDirection,
  directionCode,
  type Direction,
  type Strength,
} from "../direction.js";
import { failure, type PanelContext } from "./context.js";

interface Settings {
  text: string;
  code: string;
  strength: Strength;
  direction?: Direction;
  references: BriefDraft["attachments"][number][];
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
        ...s.references.filter(
          (a) => !brief.attachments.some((b) => b.role === a.role && b.digest === a.digest),
        ),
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
    setStrength: (strength: Strength) =>
      update((s) => {
        s.strength = strength;
      }),
    setChoices: (text: string) =>
      update((s) => {
        s.text = text;
      }),
    setCode: (code: string) =>
      update((s) => {
        s.code = code;
      }),
    drawDirection: () =>
      update((s) =>
        setDirection(s, redrawDirection(s.direction, s.strength, undefined, parseDecks(s.text))),
      ),
    clear: () =>
      update((s) => {
        delete s.direction;
        s.code = "";
      }),
    replay: () =>
      update((s) => {
        const direction = replayDirection(s.code);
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
    remove: (ref: BriefDraft["attachments"][number]) =>
      update((s) => {
        s.references = s.references.filter((item) => item !== ref);
      }),
    async attach(files: readonly File[], role: string) {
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
          const label = (role + ": " + file.name).slice(0, 120);
          if (
            !s.references.some(
              ({ digest, label: title }) => digest === image.digest && title === label,
            )
          )
            s.references.push({ role: "reference", digest: image.digest, label });
        }
        s.note = "";
      } catch (error) {
        s.note = failure(error);
      }
      publish();
    },
    reset() {
      drafts.clear();
      publish();
    },
  };
}
