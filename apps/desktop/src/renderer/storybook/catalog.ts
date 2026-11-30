export const stories = {
  button: "Button",
  "action-options": "Action options",
  dropdown: "Dropdown",
  "choice-card": "Choice card",
  "menu-button": "Menu button",
  toggle: "Toggle",
  switch: "Switch",
  checkbox: "Checkbox",
  segmented: "Segmented control",
  tabs: "Panel tabs",
  slider: "Slider",
  "text-field": "Text field",
  chip: "Chip",
  "static-tag": "Static tag",
  disclosure: "Disclosure",
  "message-bar": "Message bar",
  toast: "Toast",
  "reason-slot": "Reason slot",
  presence: "Presence chip",
  "draft-bar": "Draft bar",
  pin: "Pin",
  "selection-identity": "Selection identity",
  "selection-mark": "Selection mark",
  "operation-strip": "Operation strip",
  chevron: "Chevron",
  banner: "Workshop banner",
  status: "Workshop status",
} as const;

export type StoryId = keyof typeof stories;

export const storyIds = Object.keys(stories).filter(isStoryId);

export function isStoryId(value: unknown): value is StoryId {
  return typeof value === "string" && Object.hasOwn(stories, value);
}
