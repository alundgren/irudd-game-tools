export const viewportViews = ["front", "side", "back", "threequarter", "portrait"] as const;
export const reviewViews = [
  ...viewportViews,
  "overhead",
  "portrait-side",
  "portrait-oblique",
  "portrait-angle",
] as const;

export const viewportArguments = {
  selectPart: "partId or null",
  setCameraPreset: `view: ${viewportViews.join(" | ")}`,
  setCameraPose: "{position: [x,y,z], target: [x,y,z]}",
  focus: "",
  setTool: "tool name",
  setDisplayMode: "studio | clay | silhouette",
  highlight: "partId or null",
  pin: "partId, point [x,y,z] in part-local metres, text, messageId?",
  showDraft: "proposalId or null, version?",
  capture: "",
} as const;

export type ViewportAction = keyof typeof viewportArguments;

export const viewportActions = Object.keys(viewportArguments).filter(
  (name): name is ViewportAction => Object.hasOwn(viewportArguments, name),
);
export const viewportSignatures = viewportActions.map(
  (action) => `${action}(${viewportArguments[action]})`,
);
