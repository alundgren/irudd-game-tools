import type { SheetPanels } from "@irudd/character/trace-build";
import { el } from "../dom.js";
import type { Mark } from "@irudd/character";

export function traceGuides(getPanels: () => SheetPanels | undefined, method: () => string) {
  const front = tracePicture("Front outline"),
    side = tracePicture("Profile outline");
  const views = [front, side] as const;
  let hover: number | undefined;
  let active = front;
  function draw() {
    for (const view of views) if (view.loaded) view.redraw();
  }
  function clear() {
    for (const view of views) view.marks.length = 0;
    hover = undefined;
    draw();
  }
  for (const [index, view] of views.entries()) {
    const { canvas, marks } = view;
    canvas.addEventListener(
      "click",
      (event) => {
        const kind = method();
        const a = front.marks.length;
        const b = side.marks.length;
        if (
          !event.isTrusted ||
          (kind === "face" && (index !== 0 || a >= 5)) ||
          (kind === "depth" && (index === 0 ? a > 0 : a !== 1 || b > 0))
        )
          event.stopImmediatePropagation();
      },
      true,
    );
    canvas.addEventListener("click", () => {
      active = view;
    });
    canvas.onpointermove = (e) => {
      const panel = getPanels()?.[index];
      if (!panel) return;
      const rect = canvas.getBoundingClientRect();
      hover = (panel.feet - ((e.clientY - rect.top) / rect.height) * panel.size) / panel.span;
      draw();
    };
    canvas.onpointerleave = () => {
      hover = undefined;
      draw();
    };
    view.drawOverlay((ctx) => {
      const size = canvas.width,
        kind = method();
      ctx.save();
      ctx.strokeStyle = "#fffbd8";
      ctx.lineWidth = size / 200;
      if (!["face", "depth"].includes(kind)) {
        ctx.beginPath();
        for (const [u, v] of marks) ctx.lineTo(u * size, v * size);
        if (marks.length > 2 && kind !== "path") {
          ctx.closePath();
          ctx.fillStyle = "#153b4780";
          ctx.fill();
        }
        ctx.stroke();
      } else if (kind === "face") {
        ctx.fillStyle = "#fffbd8";
        ctx.font = "bold 18px system-ui";
        marks.forEach(([u, v], i) => ctx.fillText(String(i + 1), u * size + 9, v * size - 4));
      }
      const panel = getPanels()?.[index];
      if (panel) {
        const y = ((panel.feet - (hover ?? 1) * panel.span) / panel.size) * size;
        ctx.setLineDash([8, 6]);
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(size, y);
        ctx.stroke();
      }
      ctx.restore();
    });
  }
  const node = el("div", { className: "trace-guides" }, front.node, side.node);
  function undo() {
    const view =
      method() === "depth"
        ? side.marks.length
          ? side
          : front
        : method() === "face"
          ? front
          : active;
    view.marks.pop();
    draw();
  }
  return { front, side, node, undo, clear, draw };
}

function tracePicture(label: string) {
  const node = el("div"),
    canvas = el("canvas"),
    source = el("canvas");
  canvas.className = "mark-picture";
  canvas.hidden = true;
  const marks: Mark[] = [];
  const context = canvas.getContext("2d");
  const status = el("span");
  let overlay: ((ctx: CanvasRenderingContext2D) => void) | undefined;
  function redraw() {
    if (!context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(source, 0, 0);
    overlay?.(context);
    context.fillStyle = "#ffdc44";
    context.strokeStyle = "#171410";
    context.lineWidth = Math.max(1, canvas.width / 320);
    for (const [u, v] of marks) {
      context.beginPath();
      context.arc(u * canvas.width, v * canvas.height, canvas.width * 0.009, 0, 2 * Math.PI);
      context.fill();
      context.stroke();
    }
    status.textContent = marks.length + " marks";
  }
  function set(image: CanvasImageSource, w: number, h: number) {
    const ratio = Math.min(1, 1024 / Math.max(w, h));
    source.width = canvas.width = Math.max(1, Math.round(w * ratio));
    source.height = canvas.height = Math.max(1, Math.round(h * ratio));
    source.getContext("2d")?.drawImage(image, 0, 0, source.width, source.height);
    marks.length = 0;
    canvas.hidden = false;
    redraw();
  }
  node.append(el("p", { text: label }));
  canvas.setAttribute("aria-label", label + " marks");
  canvas.onclick = (e) => {
    if (marks.length >= 96) return;
    const box = canvas.getBoundingClientRect();
    marks.push([(e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height]);
    redraw();
  };
  node.append(canvas, status);
  return {
    node,
    marks,
    canvas,
    redraw,
    drawOverlay(draw: (ctx: CanvasRenderingContext2D) => void) {
      overlay = draw;
    },
    source,
    set,
    pixels() {
      const ctx = source.getContext("2d");
      if (!ctx) throw new Error("Cannot read this picture.");
      return ctx.getImageData(0, 0, source.width, source.height);
    },
    get loaded() {
      return !canvas.hidden;
    },
    get aspect() {
      return source.width / source.height;
    },
  };
}
