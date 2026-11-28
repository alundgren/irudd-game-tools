export const shapeModes = [
  "Select",
  "Face",
  "Build",
  "Cloth",
  "Spine",
  "Cage",
  "Pull",
  "Sculpt skin",
  "Place branch",
  "Draw",
  "Mark",
] as const;
export type ShapeMode = (typeof shapeModes)[number];
