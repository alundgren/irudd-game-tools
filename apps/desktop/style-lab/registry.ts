declare global {
  interface ImportMeta {
    glob(pattern: string, options: { eager: true }): Record<string, unknown>;
  }
}

function ids(files: Record<string, unknown>, first: string) {
  return Object.keys(files)
    .map((path) => path.slice(path.lastIndexOf("/") + 1, -4))
    .sort((a, b) => (a === first ? -1 : b === first ? 1 : a.localeCompare(b)));
}

export const layers = {
  palette: ids(import.meta.glob("./palettes/*.css", { eager: true }), "current"),
  style: ids(import.meta.glob("./styles/*.css", { eager: true }), "flat-current"),
  type: ids(import.meta.glob("./type/*.css", { eager: true }), "workshop"),
};

export type Layer = keyof typeof layers;
export type Combination = Record<Layer, string>;

export const current: Combination = { palette: "current", style: "flat-current", type: "workshop" };
export const painted: Combination = {
  palette: "example-muted",
  style: "example-painted",
  type: "workshop",
};

export function layerValue(layer: Layer, value: string | null, fallback: Combination) {
  return value && layers[layer].includes(value) ? value : fallback[layer];
}
