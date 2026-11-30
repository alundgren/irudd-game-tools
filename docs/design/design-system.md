# Irudd Workshop design system

This document describes how the workshop's interface looks and behaves, independent of any one screen. The [area documents](areas/index.md) describe each part of the window, and the [journeys](journeys.md) follow people through them.

**Rules** have no exceptions, and most have an automated check. **Guidelines** are the default. They say what to weigh, and a departure from one needs a stated reason.

## Principles

1. **The character is the brightest thing on screen.** Neutral surfaces and small, muted colour let its own colours read true.
2. **Emphasis matches rank.** The eye lands on the next step first and on settings last.
3. **Shape tells people what a thing does.** Raised can be pressed, inset holds a value and flat is information.
4. **Nothing important disappears on its own.** A situation that needs a decision stays on screen until it is resolved.
5. **People can always tell why.** When a command can't run, the screen says what would make it run.
6. **Each colour means one thing.** Every meaning also has a signal that doesn't depend on colour.

## Rules

| # | Rule | Check |
| --- | --- | --- |
| R1 | Styles MUST use the theme tokens. Raw colour values appear only in the theme tokens. A style MAY mix tokens with each other or with `transparent`. | Tokens only |
| R2 | Text MUST reach 4.5:1 against its surface. Control edges, focus outlines, the selection outline and other state cues MUST reach 3:1 against their neighbours. Character paint is exempt. | Contrast |
| R3 | Colour MUST NOT be the only signal. Each colour role appears with its paired signal from the [colour table](#colours-with-meaning). | Required states, review |
| R4 | Every focusable element MUST show a visible focus outline: 2 px `--accent` with a 3 px offset on `:focus-visible`. | Required states |
| R5 | Clickable things MUST look raised, or underlined for tertiary text actions. Things that aren't clickable MUST NOT look raised. A menu trigger MUST show a chevron or an ellipsis for item actions. | Shared controls only, review |
| R6 | Every control MUST have default, hover, pressed, `focus-visible` and disabled states, plus the extra states listed in [which control when](#which-control-when). | Required states |
| R7 | A disabled control MUST give its reason in a tooltip and an accessible description linked with `aria-describedby`. | Required states |
| R8 | A toast MUST NOT be the only route to an action or the only report of a problem. Anything the person must act on stays in a message bar until it is resolved. | Review |
| R9 | Shadows MUST be hard `--ink` offsets. Blurred glows are never used. | Tokens only |
| R10 | Body text MUST be at least 13 px, labels at least 11 px and hit targets at least 24 × 24 px. | Minimum sizes |
| R11 | An icon-only button MUST have an accessible name and a tooltip. | Accessible names |
| R12 | Panels, cards, bars, menus, dialogs and toasts MUST use neutral surfaces. Hue appears only in marks, edges, indicators and the primary face. | Neutral surfaces |
| R13 | When the subject changes, the previous subject MUST be cleared before the new one loads. The screen never shows stale content as if it were current. | Review |
| R14 | Animation MUST NOT delay a response to input or move layout during a drag, and MUST follow `prefers-reduced-motion`. | Reduced motion |
| R15 | A loading indicator, once shown, MUST stay at least 400 ms. | Required states |
| R16 | Copy MUST NOT show internal jargon such as commit hashes, file-system IDs or stack traces as the main message. | Review |

## Guidelines

- **Disabled with a reason, or hidden.** Prefer showing a command disabled. Show its reason as visible text where there is room, and weigh whether relying on its tooltip and accessible description would leave someone stuck. Hiding is acceptable when the command clearly belongs to another context, provided it stays findable in the command drawer, Everything.
- **One primary action per view.** A view SHOULD have at most one primary action. Before the person has made the choice that leads to a next step, the view has none.
- **Follow the ladder.** Give each element the rung its decision deserves on the [visual-strength ladder](#visual-strength-ladder). Rank follows the size of the decision, not how often it is used. Undo is used constantly but is a quiet control, and Export is used rarely but is a move.
- **Keep accent for interaction.** Use the accent for the primary action, checked and pressed states, small selection cues and focus. Keep saturated roles to small areas: the primary face, indicators, strokes up to about 5 px, identity marks and icons.
- **Pick first, then show options.** Ask one question, and reveal the options for the answer once it is chosen. A long form of every option at once hides the decision.
- **Navigation names its destination.** A control that takes the person somewhere shows where, with an arrow, such as **Go to Start →**. Actions use a verb.
- **Headers are nouns and actions are verbs.** The wording tells a label from a command.
- **One selection identity.** A selected thing looks the same wherever it appears, with the same name, mark, colour and count.
- **Undo instead of confirming.** Destructive edits use the danger tone and can be undone. Confirm only what can't be undone, such as removing a saved file.
- **Empty states offer the fix.** An empty state stands in the place of the thing that is missing, says what is missing and offers the one action that fills it.
- **Waits follow the [timing table](#loading-feedback).**

## Foundations

### Colour roles

Every token is named for its role. The theme tokens hold the values.

**Neutrals** have zero chroma and step up in lightness.

| Token | Value | Role |
| --- | --- | --- |
| `--surface-deep` | #050505 | Viewport background and recesses |
| `--surface-canvas` | #0b0b0b | App canvas and input wells |
| `--surface-panel` | #131313 | Panels and drawers |
| `--surface-control` | #1c1c1c | Resting controls, cards and secondary bars |
| `--surface-hover` | #262626 | Hover and emphasis |
| `--divider` | #333333 | Decorative divider between surfaces |
| `--control-edge` | #777777 | Outline that marks a control as interactive |
| `--ink` | #020202 | Outlines, stamp text and hard shadows |
| `--text` | #e3e3e3 | Titles and labels |
| `--text-secondary` | #bebebe | Supporting copy |
| `--text-hint` | #a1a1a1 | Hints and disabled reasons |
| `--paint-light`, `--paint-shade` | #e4e4e4, #020202 | Tints for painted highlights and shade only |

#### Colours with meaning

| Token | Value | Meaning | Paired signal |
| --- | --- | --- | --- |
| `--accent`, `--accent-fill`, `--accent-text` | #7daad1, #749abb, #95bcdf | Interaction: the primary action, checked and pressed states, the current-location marker and focus | Raised primary shape, check mark, indicator position or focus outline |
| `--person` | #8bcfad | The person and the shared selection | Circle mark and "You"; for the selection, corner brackets and a count |
| `--agent` | #cb9fd1 | The agent and its presence | Diamond mark and the agent's name |
| `--draft` | #dec98a | Pending drafts and caution | Hatching, a "Draft" label or a "!" icon |
| `--danger` | #e3928b | Errors and destructive actions | "×" icon or a destructive verb |

`--on-accent` (#081018) is text on accent fills and identity stamps. The diamond belongs to the agent, and corner brackets belong to the selection. No other element uses either shape as a mark. A new role needs a written meaning, a paired signal and a place in the contrast check.

### Type

| Token | Family | Use |
| --- | --- | --- |
| `--font-display` | Bungee | Primary and move labels, section names, toast titles and screen headings. Never body copy, and never below 12 px except in the wordmark |
| `--font-ui` | Barlow | Body text, control labels, messages and chat |
| `--font-label` | Barlow Condensed 600–700, uppercase, 0.06–0.09em tracking | Tabs, static tags and small labels such as MODE and UNAVAILABLE |
| `--font-mono` | JetBrains Mono | Values, counts, shortcuts, captions and navigation destinations |

The fonts ship with the app. [Font sources and notices](../licenses/workshop-fonts.md).

### Spacing, radii and sizes

| Kind | Tokens and values |
| --- | --- |
| Spacing | A 4 px grid: `--space-1` 4, `--space-2` 8, `--space-3` 12, `--space-4` 16, `--space-6` 24 and `--space-8` 32 px. Gaps inside a control may use 2 px steps |
| Radii | `--radius-control` 5, `--radius-panel` 7, `--radius-drawer` 9 and `--radius-pill` 999 px. Painted parts use the uneven `--radius-ink` and `--radius-ink-large` |
| Heights | `--size-toolbar` 30 px for toolbar controls, `--size-tab` 38 px for top-level navigation tabs and `--size-primary` at least 46 px for the primary action |

### Elevation and the painted treatment

Depth tells people what a thing is.

| Depth | Means | Look |
| --- | --- | --- |
| Raised | Clickable | `--control-edge` outline, a hard `--ink` offset shadow and a light bevel. Hover brightens the face and deepens the shadow while the control stays in place. Press pushes the face into its shadow |
| Inset | Holds a value | A `--surface-canvas` well with an inner ink shadow. Inputs, slider tracks, switch troughs, segmented controls and checkboxes |
| Flat | Static | Text and tags with no container. Underlined text is the one flat thing that is clickable |

**Painted faces** are reserved for the top two rungs of the ladder. They have diagonal bands of highlight, base and shade, uneven ink outlines and the largest shadows. Panel frames have thick inked edges and hard shadows, and large frames add a painted rim. Section headers use neutral painted bands.

### Motion

| Token | Duration | Use |
| --- | --- | --- |
| `--motion-fast` | 120 ms, ease-out | Hover, press and toggle |
| `--motion-base` | 200 ms | Popovers, tabs and chips appearing |
| `--motion-camera` | 450 ms, ease-in-out | Camera moves, interrupted by the next input |

Nothing decorative loops, except the presence pulse while an agent is working. Switching views never shows a blank or flashing frame. Under `prefers-reduced-motion: reduce`, durations drop to zero, camera moves become short crossfades and the pulse becomes a static ring.

### Loading feedback

| Wait | Feedback |
| --- | --- |
| At once | The control shows its pressed or pending state and ignores a second press |
| Under 1 s | No loading indicator |
| 1–3 s | A busy state in place, with a spinner and a verb such as "Exporting" |
| 3–10 s | Determinate progress with the current step |
| Over 10 s | A background operation with progress, elapsed time and Cancel, while the app stays usable |

Reserve space for the spinner and busy verb so the control doesn't move. A placeholder takes the shape of its result. Fixed chrome, such as navigation tabs, never gets a placeholder.

## Layout and control anatomy

| Role | Token | Use |
| --- | --- | --- |
| Panel padding | `--panel-padding` | `--space-3` (12 px) inside a panel, card, menu or popover |
| Group gap | `--group-gap` | `--space-4` (16 px) between groups with different purposes |
| Item gap | `--item-gap` | `--space-2` (8 px) between related controls or a label and its field |
| Control padding | `--control-padding` | `--space-2` (8 px) on each inline edge of a compact control |

**Rules**

- Content MUST clear each edge of its panel, card or popover by at least the panel padding. Each nested surface has its own inset. Leave room for borders, focus outlines and hard shadows.
- Command buttons MUST centre their visible content group horizontally and vertically within 1 px. This includes full-width buttons and busy states.
- List rows, menu items, disclosures, tab panel contents, form labels and body text MUST align to the inline start. Put a menu shortcut at the inline end of its row.
- A persistent control MUST use at most a label, one leading icon and one trailing affordance. Show key badges in menus and give shortcuts in tooltips.
- An icon MUST communicate the control it belongs to. A switch track and thumb belong to a switch. A pressed button communicates its state through the button face.
- Use the shared chevron for dropdowns and menus. An expandable row uses one disclosure chevron, rotated to show whether the row is open. Item actions have their own button.
- A large action MUST have one uninterrupted face. Put its options in a separate control alongside it, below it or in the nearby inspector.

**Guidelines**

- **Keep options near the action.** Use a compact menu whose label names the current choice. Use inline controls when people need to see and adjust several settings together.
- **Keep related actions aligned.** Group text actions on a common inset with a fixed gap. Wrap the whole group when space runs out.
- **Keep the work in view.** Size popovers to the available workspace. Keep the title visible and scroll the body when content exceeds the available height. Leave room for floating viewport controls.

## Visual-strength ladder

Emphasis follows rank, from strongest to quietest.

| Rung | Elements | Treatment |
| --- | --- | --- |
| 1. Primary action | The one next step, such as Create or Accept draft | Painted accent face, 3–6 px ink outline, 8 × 10 px shadow, display type and the largest size |
| 2. Current location | The selected top-level navigation tab | Painted `--surface-hover` face, strong ink outline, 5 × 6 px shadow and an accent underline |
| 3. Navigation and secondary actions | Other navigation tabs, secondary buttons, cards and other moves | `--control-edge` outline, `--surface-control` face and a 1 × 2 to 4 × 5 px shadow |
| 4. Toolbar controls | Camera and display options, the command drawer, Undo and Redo | 1 px edge, `--surface-panel` face, 1 px shadow, 13 px text and toolbar height |
| 5. Tertiary text actions | Reset seed, Restore view and Discard draft | Underlined text with no face. Hover and focus add an outline |
| 6. Static text and tags | Labels, tags and the subject name | Plain or condensed text with no container |

## Which control when

Build every control from the shared components in the renderer's UI module. The component storybook shows each component in every state.

| Control | Use for | Use instead | Required extra states |
| --- | --- | --- | --- |
| Button | Anything that does something. Moves, edits and tertiary text actions are its three tiers, with primary and danger tones | A tab or navigation card to go somewhere; a toggle or dropdown for a setting | Pending, with a spinner and busy verb in reserved space |
| Action options | Scope, strength or preset for a nearby action | Inline fields for settings edited together | Menu open and current choice |
| Dropdown | One choice from more than four options, or from options that change | A segmented control for two to four fixed options | Open, highlighted item and selected item |
| Toggle button | A toolbar setting that applies at once | Switch for a setting in a form | Pressed face with an inset edge and accessible pressed state |
| Checkbox | Options applied together, and several choices from a list | A toggle for a setting that applies at once | Checked with a check mark and indeterminate with a dash |
| Segmented control | Two to four fixed, exclusive options that stay visible | Tabs to switch panels | Checked segment, raised in its trough |
| Choice card group | An exclusive choice that needs a title and short description on each card | A segmented control for brief labels | Pressed card and visible focus outline |
| Tabs | Views of one subject inside a panel | A segmented control for options | Selected, joined to its panel |
| Slider | A value within a range, always with its label and value | A text input for exact entry without a range | Dragging |
| Text input | Typed values, with the label above and a hint or error in its own slot | A dropdown when the values are known | Placeholder and invalid, with a danger edge and error text |
| Chip | A pressable item that stands for a thing, such as a selection | A static tag for read-only facts | Pressed |
| Static tag | Read-only facts, such as Whole character | A chip when pressing it does something | None. It never looks raised |
| Disclosure | A collapsible group with a noun header, a summary and a chevron | A button for an action | Open, with an accent start edge on the panel |
| Message bar | A situation to act on or keep in mind, persistent until resolved. An icon, a noun title, one sentence and an optional action | A toast only to confirm what just happened | Tones: neutral update and info, told apart by icon and action; warning with `--draft`; error with `--danger` and `role="alert"` |
| Toast | Confirming what just happened, such as View restored. It dismisses itself and has a close button | A message bar for anything to act on | Success and other types |

A disabled control has a dashed, hatched face, `--text-hint` text, `[data-disabled]` and native or ARIA disabled semantics. Its reason names the step that enables it, such as "Create a character first."

## Checks

Each check asserts what the system requires. An opt-out needs a stated reason. Rules that only review can judge are marked in the [rules table](#rules).

| Check | What it catches |
| --- | --- |
| Contrast | A text, edge or state pair in the theme tokens below its ratio (R2) |
| Tokens only | A raw colour outside the theme tokens or a blurred shadow (R1, R9) |
| Shared controls only | Renderer actions need shared controls, interactive roles for pointer targets, and a shared menu trigger (R5). Hidden file inputs have documented picker buttons. |
| Disabled reasons by type | A shared control that can be disabled requires a reason (R7) |
| Required states | A storybook entry missing a required state, a missing focus outline, a disabled control without a reason in its tooltip and accessible description, or an indicator that leaves before 400 ms (R3, R4, R6, R7, R15) |
| Minimum sizes | Body text, labels or hit targets below their minimum in the storybook (R10) |
| Accessible names | An icon-only button without a name or tooltip (R11) |
| Neutral surfaces | Coloured backgrounds on panels, cards, bars, menus, dialogs and toasts (R12) |
| Primary actions | The window-shell gate warns when a view shows more than one primary action |
| Reduced motion | An animation that runs under `prefers-reduced-motion: reduce` (R14) |
| Fixed-scene screenshots | A visual change in the storybook, captured with a fixed scene and hardware rendering and compared with a small pixel tolerance |
