import { themeColor } from "../ui/theme.js";
import { useEffect, useRef, useState } from "react";
import { definePrimitive } from "@ui-sdk/core";
import { createParts } from "@ui-sdk/react/primitive";
import type { Mark } from "@irudd/character";
import { ActionButton } from "../ui/controls.js";
import { useActInput } from "../act-field.js";
import { useWorkshopWindow } from "../workshop-context.js";
import { useCoreEdit } from "./core-edit.js";

const markPrimitive = definePrimitive({
  name: "picture-marks",
  options: { mark: "action", available: "boolean" },
  state: ({ available }: { available: boolean; mark: (x: number, y: number) => void }) => ({
    available,
  }),
  sync: ({ available }) => ({ available }),
  api(context) {
    return {
      mark: (x: unknown, y: unknown) => {
        if (
          typeof x !== "number" ||
          typeof y !== "number" ||
          !(x >= 0 && x <= 1 && y >= 0 && y <= 1)
        )
          throw new Error("Give the horizontal and vertical picture coordinates from 0 to 1.");
        const { available, mark } = context.options();
        if (!available) throw new Error("Open a picture and make room for another mark.");
        mark(x, y);
      },
    };
  },
  slots: (slot) => ({ root: slot({ role: "group" }) }),
  agent: { actions: ["mark"], shown: ({ available }) => available },
});
const { Root: MarkArea } = createParts(markPrimitive, { root: "div" });

export function useMarkingPicture(maximum: number, blank = false, initial?: HTMLCanvasElement) {
  const { session } = useWorkshopWindow();
  const { report } = useCoreEdit();
  const [source, setSource] = useState<HTMLCanvasElement | undefined>(initial);
  const [marks, setMarks, draft] = useActInput<readonly Mark[]>(session, []);
  const pending = useRef(0);
  const width = source?.width ?? 360;
  const height = source?.height ?? 420;
  function set(image: CanvasImageSource, w: number, h: number) {
    const scale = Math.min(1, 1024 / Math.max(w, h));
    const next = document.createElement("canvas");
    next.width = Math.max(1, Math.round(w * scale));
    next.height = Math.max(1, Math.round(h * scale));
    next.getContext("2d")?.drawImage(image, 0, 0, next.width, next.height);
    setMarks([]);
    setSource(next);
  }
  async function load(file: File) {
    const version = ++pending.current;
    try {
      const bitmap = await createImageBitmap(file);
      try {
        if (version === pending.current) set(bitmap, bitmap.width, bitmap.height);
      } finally {
        bitmap.close();
      }
    } catch (error) {
      if (version === pending.current) report(error);
    }
  }
  useEffect(
    () => () => {
      pending.current++;
    },
    [],
  );
  return {
    source,
    width,
    height,
    marks,
    draft,
    set,
    load,
    maximum,
    available: (blank || !!source) && marks.length < maximum,
    pixels() {
      const canvas = source;
      const context = canvas?.getContext("2d");
      if (!canvas || !context) throw new Error("Choose a picture first.");
      return context.getImageData(0, 0, canvas.width, canvas.height);
    },
    mark: (x: number, y: number) => {
      if (marks.length < maximum) setMarks([...marks, [x, y]]);
    },
    undo: () => setMarks(marks.slice(0, -1)),
  };
}

export function MarkingPicture({
  picture,
  label,
  importable = true,
  blank = false,
}: {
  picture: ReturnType<typeof useMarkingPicture>;
  label: string;
  importable?: boolean;
  blank?: boolean;
}) {
  const { session } = useWorkshopWindow();
  const canvas = useRef<HTMLCanvasElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const { source, width, height, marks } = picture;
  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, width, height);
    if (source) context.drawImage(source, 0, 0);
    context.fillStyle = themeColor("--draft");
    context.strokeStyle = themeColor("--ink");
    context.lineWidth = Math.max(1, width / 320);
    for (const [u, v] of marks) {
      context.beginPath();
      context.arc(u * width, v * height, width * 0.009, 0, 2 * Math.PI);
      context.fill();
      context.stroke();
    }
  }, [source, width, height, marks]);
  return (
    <div className="core-fields family-picture">
      {importable ? (
        <>
          <ActionButton
            yoursOnly
            onClick={(event) => {
              if (session.isTrusted(event.nativeEvent)) file.current?.click();
            }}
          >
            Choose {label.toLowerCase()}…
          </ActionButton>
          <input
            ref={file}
            type="file"
            hidden
            data-agent-hidden
            aria-label={label}
            accept="image/png,image/jpeg,image/webp"
            onChange={(event) => {
              const selected = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (selected && session.isTrusted(event.nativeEvent)) void picture.load(selected);
            }}
          />
        </>
      ) : (
        <strong>{label}</strong>
      )}
      {(source || blank) && (
        <MarkArea
          aria-label={label + " marks"}
          mark={picture.mark}
          available={picture.available}
          data-state={picture.draft}
        >
          <canvas
            ref={canvas}
            className="mark-picture"
            role="application"
            aria-label={label + " image"}
            width={width}
            height={height}
            onClick={(event) => {
              if (!session.isTrusted(event.nativeEvent) || !picture.available) return;
              const box = event.currentTarget.getBoundingClientRect();
              picture.mark(
                (event.clientX - box.left) / box.width,
                (event.clientY - box.top) / box.height,
              );
            }}
          />
        </MarkArea>
      )}
      {picture.maximum > 0 && (source || blank) && (
        <div className="row-actions">
          <ActionButton
            disabled={!marks.length}
            reason="Place a mark first."
            onClick={picture.undo}
          >
            Undo {label.toLowerCase()} mark
          </ActionButton>
          <output>{marks.length} marks</output>
        </div>
      )}
    </div>
  );
}
