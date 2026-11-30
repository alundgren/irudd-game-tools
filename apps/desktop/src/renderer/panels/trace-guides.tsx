import { themeColor } from "../ui/theme.js";
import { useLayoutEffect, useRef, useState } from "react";
import type { Mark } from "@irudd/character";
import type { quadrants } from "./sheet-tools.js";

export type TraceOutlines = readonly [readonly Mark[], readonly Mark[]];

export function TraceGuides({
  sheet,
  technique,
  outlines,
  onMark,
}: {
  sheet: ReturnType<typeof quadrants> | undefined;
  technique: string;
  outlines: TraceOutlines;
  onMark: (view: 0 | 1, mark: Mark) => void;
}) {
  const front = useRef<HTMLCanvasElement>(null);
  const side = useRef<HTMLCanvasElement>(null);
  const [hover, setHover] = useState<number>();
  useLayoutEffect(() => {
    if (!sheet) return;
    for (const view of [0, 1] as const) {
      const target = (view === 0 ? front : side).current;
      const ctx = target?.getContext("2d");
      if (!target || !ctx) continue;
      const { canvas, panel } = sheet[view];
      const size = target.width;
      const marks = outlines[view];
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(canvas, 0, 0, size, size);
      ctx.strokeStyle = themeColor("--text");
      ctx.lineWidth = size / 200;
      if (technique === "face") {
        ctx.fillStyle = themeColor("--text");
        ctx.font = "bold 18px system-ui";
        marks.forEach(([u, v], i) => ctx.fillText(String(i + 1), u * size + 9, v * size - 4));
      } else if (technique !== "depth") {
        ctx.beginPath();
        for (const [u, v] of marks) ctx.lineTo(u * size, v * size);
        if (marks.length > 2 && technique !== "path") {
          ctx.closePath();
          ctx.fillStyle = themeColor("--surface-panel");
          ctx.fill();
        }
        ctx.stroke();
      }
      const y = ((panel.feet - (hover ?? 1) * panel.span) / panel.size) * size;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = themeColor("--draft");
      ctx.strokeStyle = themeColor("--ink");
      ctx.lineWidth = Math.max(1, size / 320);
      for (const [u, v] of marks) {
        ctx.beginPath();
        ctx.arc(u * size, v * size, size * 0.009, 0, 2 * Math.PI);
        ctx.fill();
        ctx.stroke();
      }
    }
  }, [sheet, technique, outlines, hover]);

  return (
    <div className="trace-guides">
      {([0, 1] as const).map((view) => {
        const label = view === 0 ? "Front outline" : "Profile outline";
        const source = sheet?.[view];
        const size = Math.min(1024, source?.canvas.width ?? 1);
        return (
          <div key={view}>
            <p>{label}</p>
            <canvas
              ref={view === 0 ? front : side}
              className="mark-picture"
              hidden={!source}
              width={size}
              height={size}
              role="application"
              aria-label={label + " marks"}
              onClick={(event) => {
                if (!event.nativeEvent.isTrusted || !source) return;
                const rect = event.currentTarget.getBoundingClientRect();
                onMark(view, [
                  (event.clientX - rect.left) / rect.width,
                  (event.clientY - rect.top) / rect.height,
                ]);
              }}
              onPointerMove={(event) => {
                if (!source) return;
                const rect = event.currentTarget.getBoundingClientRect();
                const { feet, size, span } = source.panel;
                setHover((feet - ((event.clientY - rect.top) / rect.height) * size) / span);
              }}
              onPointerLeave={() => setHover(undefined)}
            />
            {source && <span>{outlines[view].length} marks</span>}
          </div>
        );
      })}
    </div>
  );
}
