export const lockedLook = {
  "data-palette": "inkwell",
  "data-style": "dusk-foundry",
  "data-type": "workshop",
} as const;

export const variantIds = ["painted-1", "painted-2", "painted-3"] as const;

export function parseVariants(value: string) {
  const requested = value.split(",").map((id) => id.trim());
  return variantIds.filter((id) => requested.includes(id));
}
