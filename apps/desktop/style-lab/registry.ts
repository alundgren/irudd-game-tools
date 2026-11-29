export const lockedLook = {
  "data-palette": "inkwell",
  "data-style": "dusk-foundry",
  "data-type": "workshop",
} as const;

export const variantIds = ["bold-stages", "painted-top"] as const;

export function parseVariants(value: string) {
  const requested = value.split(",").map((id) => id.trim());
  return variantIds.filter((id) => requested.includes(id));
}
