# Irudd Workshop design system

This document is the single source of truth for how the desktop workshop looks and behaves. Read it before any UI work. **MUST** marks a requirement. **SHOULD** marks the default, and any departure from it needs a stated reason.

The look combines three layers: the [Inkwell palette](../../apps/desktop/style-lab/palettes/inkwell.css), the painted [Dusk Foundry style](../../apps/desktop/style-lab/styles/dusk-foundry.css) and the [Workshop type](../../apps/desktop/style-lab/type/workshop.css). The [style lab contract](../../apps/desktop/style-lab/CONTRACT.md) lists every styling hook and state.

## Migration status

The app does not use this system yet. The renderer still uses the earlier tokens in `apps/desktop/src/renderer/ui/workshop.css`. The style lab in [`apps/desktop/style-lab/`](../../apps/desktop/style-lab/) is the reference implementation, and its [screens](../../apps/desktop/style-lab/screens.tsx) are the worked examples. The migration moves the lab helpers in [`controls.tsx`](../../apps/desktop/style-lab/controls.tsx) into `src/renderer/ui/`. Until then, new UI follows this document, and existing screens keep their current look unless the task is the migration.

## Reference screens

Run `vp run @irudd/desktop#style-lab`, open the printed URL and add `#screen=A` through `#screen=H`. `vp run @irudd/desktop#style-lab:shots --scale 2` writes fixed captures to `apps/desktop/dist/style-lab/baseline/`.

| Screen | Shows |
| --- | --- |
| A · Control gallery | Every control type and its states, a split button and an unavailable action |
| B · Header | The header row, stage rail and context bar |
| C · Inspector | Selection header, panel tabs, sections and an unavailable sculpt tool |
| D · Viewport overlay | Selection outline, selection chip and action deck |
| E · Persistent messages | Message bars in four tones and a confirmation toast |
| F · Start | Pick-first start cards and the option panel |
| G · Everything drawer | Run, navigation and unavailable command cards |
| H · Agent presence | Person and agent identity, presence chip and draft bar |

## Principles

1. **Surfaces are neutral, and colour stays muted.** Surfaces are black or grey with no tint. Saturated colour appears only in small accents, and neon is never used. *Why:* a neutral canvas lets the character's colours read true, and neon on near-black is a generic look.
2. **Emphasis matches rank.** Follow the [visual-strength ladder](#visual-strength-ladder), with one primary action per view. *Why:* the eye should land on the next step, not on a toolbar toggle.
3. **Clickable things look clickable, and raised means clickable.** Nothing clickable hides in a logo, label or plain text, and a menu trigger shows a chevron. *Why:* nobody found the menu behind the logo.
4. **Each control type has one look, used everywhere.** *Why:* when a dropdown, a button and a toggle look alike, people can't predict a click.
5. **Unavailable commands are shown disabled, with a visible reason,** never hidden. *Why:* hidden commands frustrate people who are still learning the app.
6. **Persistence matches importance.** Toasts only confirm. Anything to act on stays in a persistent bar with its action until it's resolved. *Why:* the update-ready toast vanished before anyone acted on it.
7. **Each colour has one written meaning and is never the only signal.** *Why:* an unexplained tint can't be decoded, and some people can't tell the hues apart.
8. **Navigation differs from actions by shape, icon or verb,** not by tint. *Why:* the drawer's blue "opens" cards were unreadable.
9. **One selection identity everywhere.** *Why:* the outline, chip and inspector showed the same selection with nothing tying them together.
10. **Pick first, then show options.** *Why:* showing every option at once made the start screen a jumble.
11. **Transitions never show stale content, and waits come with feedback.** *Why:* Create showed the previous character while the new one loaded.
12. **Section headers are nouns, and actions are verbs.** *Why:* the wording tells a label from a command.
13. **Tests assert conformance to the system,** never that an old value stays away. *Why:* a bad new value is as likely as an old one returning.
14. **Guidance lives in the repository.** [AGENTS.md](../../AGENTS.md) points here, and no MCP tool serves it. *Why:* it is on every machine without setup.

## Foundations

### Colour roles

[`inkwell.css`](../../apps/desktop/style-lab/palettes/inkwell.css) is the source of truth for values, and [`inkwell.md`](../../apps/desktop/style-lab/palettes/inkwell.md) describes each role. The values below are for reading only.

**Neutrals.** `--void` #050505, `--bg` #0b0b0b, `--s1` #131313, `--s2` #1c1c1c and `--s3` #262626 step up in lightness with zero chroma. `--line` #333333 is a decorative divider, `--edge` #777777 outlines interactive controls and `--ink` #020202 draws outlines and hard shadows. Text uses `--text` #e3e3e3, `--text-2` #bebebe and `--text-3` #a1a1a1, the colour of hints and unavailable reasons.

**Colours with meaning.** Each MUST appear with its paired signal.

| Role | Value | Meaning | Paired signal |
| --- | --- | --- | --- |
| `--accent`, `--accent-fill`, `--accent-text` | #7daad1, #749abb, #95bcdf | Interaction: the primary action, checked and pressed states, the current-stage marker and keyboard focus | Raised primary shape, check mark, indicator position or focus outline |
| `--you` | #8bcfad | The person and the shared selection | Circle mark, "You" or "Your selection", count |
| `--agent` | #cb9fd1 | The agent and its presence | Diamond mark and the agent's name |
| `--draft` | #dec98a | Pending drafts and caution | Hatching, a "Draft" label or a "!" icon |
| `--danger` | #e3928b | Errors and destructive actions | "×" icon or a destructive verb |

`--on-accent` #081018 is text on accent fills and identity stamps. `--paint-light` and `--paint-shade` only tint painted highlights and shade.

- Component CSS MUST use palette roles. It MAY mix roles with each other or with `transparent`. Raw colours belong only in palette files.
- Panels, cards and bars MUST use neutral surfaces, never a hue.
- Saturated roles SHOULD cover small areas: the primary face, indicators, strokes up to about 5 px, identity marks and icons.
- Text MUST reach 4.5:1 against its surface. Control edges, focus outlines and state cues MUST reach 3:1. Character paint is exempt, but the selection outline is not.
- A new role needs a written meaning and a place in the contrast check.

### Type

| Family | Token | Use |
| --- | --- | --- |
| Bungee | `--f-display` | Primary and tier 1 button labels, inspector section names, toast titles and screen headings. Never body copy, and never below 12 px except in the wordmark |
| Barlow | `--f-ui` | Body text, control labels, messages and chat |
| Barlow Condensed 600–700, uppercase, 0.06–0.09em tracking | `--f-cond` | Stage and panel tabs, static tags, small labels such as MODE, and the Unavailable label |
| JetBrains Mono | `--f-mono` | Values, counts, shortcuts, the viewport caption and navigation verbs |

Body text is at least 13 px and labels at least 11 px. [Font sources and notices](../licenses/workshop-fonts.md).

### Spacing and radii

- Spacing SHOULD follow a 4 px grid: 4, 8, 12, 16, 24 and 32. Gaps inside a control may use 2 px steps.
- Radii are `--r-control` 5 px, `--r-panel` 7 px, `--r-drawer` 9 px and 999 px for chips and switches. Painted parts use the uneven `--ink-radius` and `--ink-radius-lg`.
- Context controls are 30 px tall, stage tabs 38 px and primary actions at least 46 px. Hit targets MUST be at least 24 × 24 px.

### Elevation and the painted treatment

Depth tells people what a thing is.

- **Inset wells hold values.** Inputs, slider tracks, switch troughs, segmented controls and checkboxes sit on `--bg` with an inner ink shadow.
- **Flat text is static,** unless it is an underlined tertiary action.
- **Raised faces are clickable.** They have an `--edge` outline, a hard `--ink` offset shadow and a light bevel. Hover lifts the face about 1 px, and press pushes it into its shadow.
- **Painted faces** are reserved for ladder rungs 1 and 2. They have diagonal bands of highlight, base and shade, uneven ink outlines and the largest shadows.
- **Panel frames** have thick inked edges and hard shadows. Gallery panels and the viewport add a painted rim.

Shadows MUST be hard `--ink` offsets. Never use blurred glows.

### Motion

| Token | Duration | Use |
| --- | --- | --- |
| `--t-fast` | 120 ms, ease-out | Hover, press and toggle |
| `--t-base` | 200 ms | Popovers, tabs and chips appearing |
| `--t-camera` | 450 ms, ease-in-out | Agent camera moves, interrupted by the next input |

- Animation MUST NOT delay a response to input or move layout during a drag.
- Nothing decorative loops, except the presence pulse while an agent is working.
- Switching stages MUST NOT show a blank or flashing frame.
- Under `prefers-reduced-motion: reduce`, durations drop to zero, camera moves become short crossfades and the pulse becomes a static ring.

### Loading feedback

| Wait | Feedback |
| --- | --- |
| At once | The control shows its pressed or pending state and ignores a second press |
| Under 1 s | No loading indicator |
| 1–3 s | An indeterminate busy state in place, with the spinner and a verb such as "Exporting" |
| 3–10 s | Determinate progress with the current step |
| Over 10 s | A background operation with progress, elapsed time and Cancel, while the app stays usable |

An indicator SHOULD stay at least 400 ms once shown. Reserve space for the spinner and busy verb so the control doesn't move. Placeholders MUST take the shape of the result, and fixed chrome such as tabs never gets one.

## Visual-strength ladder

Emphasis follows rank, from strongest to quietest. A view MUST NOT have more than one primary action.

| Rung | Elements | Treatment | Screen |
| --- | --- | --- | --- |
| 1. Primary action | The one next step, such as Create, Accept draft or Restart | Accent fill, 3–6 px ink outline, 8 × 10 px shadow, display type and the largest size | A, D, E, H |
| 2. Current stage | The selected stage tab | Painted `--s3` face, strong ink outline, 5 × 6 px shadow and accent underline | B |
| 3. Navigation and secondary actions | Other stage tabs, secondary buttons, cards and other tier 1 moves | `--edge` outline, `--s2` face and a 1 × 2 to 4 × 5 px shadow | A, B, D, G |
| 4. Context toolbar controls | Mode, view and display options, Everything, Undo and Redo | 1 px edge, `--s1` face, 1 px shadow, 12 px text and 30 px height | B |
| 5. Tertiary text actions | Reset seed, Restore view and Discard draft | Underlined text with no face. Hover and focus add an outline | A, E, H |
| 6. Static text and tags | Labels, tags and the subject | Plain or condensed text with no container | A, B |

Keep the order with neutral surface steps and depth. Reserve the accent for rung 1, small selection cues and keyboard focus.

## Components

Build each control from the listed component. Every control MUST have default, hover, pressed, `focus-visible` and disabled states. Focus is a 2 px `--accent` outline with a 3 px offset.

**Disabled with a reason** applies to every control. The face is dashed and hatched, with `--text-3` text, `[data-disabled]` and native or ARIA disabled semantics. A visible reason sits beside it, linked with `aria-describedby` and readable without hover. Write the reason as the step that enables the command, such as "Create a character first." [Lab A, C, G](#reference-screens)

### Button

- **Use** `ActionButton` for anything that does something: `tier={1}` for moves, the default tier 2 for edits and `tier={3}` for tertiary text actions. Add `tone="primary"` for the one primary action and `tone="danger"` for destructive ones.
- **Instead:** to go somewhere, use a tab or navigation card. For a setting, use a toggle or dropdown.
- **Extra state:** pending shows a spinner and busy verb in reserved slots and ignores a second press.
- A **split button** adds a chevron menu for variants of one action. A **menu trigger**, such as the brand menu, is a raised button with a visible chevron. [Lab A, B](#reference-screens)

### Dropdown

- **Use** for one choice from more than four options, or from options that change.
- **Instead:** for two to four fixed options, use a segmented control. For actions, use a split button.
- **Look:** a raised face with a chevron in its own end cap, and an accent edge while open. The highlighted item has an accent start bar, and the selected item uses accent text. [Lab A, B](#reference-screens)

### Toggle

- **Use** `SwitchField` for a setting that applies at once. A context-bar toggle button, such as Guides, carries a small switch glyph.
- **Instead:** for a command with a result, such as Playback, use a button.
- **Look:** a recessed track and a knob. When on, the track takes the accent fill and the knob moves to the end, so the state never depends on colour alone. [Lab A, B](#reference-screens)

### Checkbox

- **Use** for form options applied together, and for several choices from a list.
- **Instead:** for a setting that applies at once, use a toggle.
- **States:** unchecked, checked with a check mark and indeterminate with a dash. [Lab A](#reference-screens)

### Segmented control

- **Use** for two to four fixed, exclusive options that stay visible, such as view direction or edit mode.
- **Instead:** to switch panels, use tabs.
- **Look:** a recessed trough with a raised checked segment, an accent top edge and bold text. [Lab A, B](#reference-screens)

### Tabs

- **Use** `PanelTabs` to switch views of one subject inside a panel. The stage rail is described under [header and navigation](#header-and-navigation).
- **Instead:** for options or actions, use a segmented control or a button.
- **Look:** the selected tab joins its panel, shares its surface and has an accent top edge. [Lab A, C](#reference-screens)

### Slider

- **Use** `ValueSlider` for a value within a range. It always shows its label and value.
- **Instead:** for exact entry without a range, use a text input.
- **Look:** a recessed track with an accent fill up to a diamond thumb, which turns accent while dragged. [Lab A, C](#reference-screens)

### Text input

- **Use** `TextField` for typed values, with the label above the well and a hint or error in its own slot.
- **Extra states:** placeholder, and invalid with a danger edge and error text. The drawer search uses the same well. [Lab A, F, G](#reference-screens)

### Chip

- **Use** for a pressable item that stands for a thing, such as the selection chip.
- **Instead:** for read-only information, use a static tag.
- **Look:** a raised pill. The selection chip uses the [selection identity](#selection-identity). [Lab A, D](#reference-screens)

### Static tag

- **Use** for read-only facts, such as Whole character.
- **Look:** condensed uppercase `--text-2` with no container, border or shadow. It MUST NOT look raised. [Lab A](#reference-screens)

### Disclosure section

- **Use** for a collapsible inspector group, with a noun header, a summary and a chevron that shows its state. The open panel has an accent start edge.
- **Instead:** for an action, use a button. [Lab C](#reference-screens)

## Patterns

### Header and navigation

The header has two tiers in fixed slots. [Lab B](#reference-screens)

1. **The header row** holds the brand menu with its chevron, the character title as static text and the stage rail, followed by Everything (Ctrl+K), Undo and Redo at the end. The stage rail is the only navigation in this row.
2. **The context bar** sits below on `--bg`, with the mode at the start, the subject in the middle and display options at the end. Its rung 4 controls MUST stay quieter than the stage rail.

Icon-only buttons MUST have an accessible name and a tooltip. Keep the header actions visibly apart from the native window controls.

### Message bar and toast

- **The message bar** persists until its situation is resolved. It has an icon, a noun title, one sentence and an optional action. The start edge and icon show the tone: update and info are neutral, warning uses `--draft` and error uses `--danger`. Errors use `role="alert"` and the rest `role="status"`. "Version ready" with a primary **Restart** is the model. [Lab E](#reference-screens)
- **The toast** only confirms what just happened, such as View restored. It dismisses itself and has a close button. It MUST NOT be the only route to an action or the only report of a problem.
- Copy MUST NOT use internal jargon such as commit hashes.

### Selection identity

The selection looks the same everywhere: the name and kind (**body · Part**), a count ("1 selected"), the same selection mark and `--you` on the dashed viewport outline, the chip edge and the start edge of the inspector's **Your selection** header. [Lab C, D](#reference-screens)

The inspector shows the tools that apply to the selection. A tool that applies to this kind of subject but is blocked by state stays visible and disabled with the enabling step, such as "Select a figure head or traced face". Tools for other stages or families aren't unavailable; reach them through Everything.

### Start screen

Ask one question: **What are you making?** Create cards (New Creature, Human, Figure) come first. Below a divider, quieter cards open existing work (Open character, Open project). Each card is a toggle with an icon, and its title and description sit on separate lines. Choosing a card reveals its options and its one primary action. Before a choice, the screen has no primary action. [Lab F](#reference-screens)

### Everything drawer cards

Every card has an icon, a title, a description and a verb at the end, on the same neutral face. Card kinds MUST NOT differ by tint. [Lab G](#reference-screens)

- An action shows **Run** and acts in place.
- A navigation card names its destination in mono with an arrow, such as **Go to Start →**.
- An unavailable card is dashed and hatched, shows its reason in place of the description and carries an UNAVAILABLE label.
- The keyboard highlight is an accent start bar, while focus stays in the search field.

### Person and agent

- **The person** is `--you` with a circle mark and "You". Their messages align to the end, with a mint end edge.
- **The agent** is `--agent` with a diamond mark and its name. Its messages align to the start, with an orchid start edge. The presence chip shows a state word (ready, looking, pointing, drafting, waiting or offline) and pulses only while the agent works.
- **A draft** uses `--draft` and hatching. The draft bar names the author and summary, with Accept draft as the primary action, Adjust draft as secondary and Discard draft as a tertiary danger action. It replaces the action deck and can't be collapsed by accident. [Lab H](#reference-screens)

### Empty and loading states

An empty state replaces the element it stands in for. It says what is missing and offers the one action that fills it. When the subject changes, clear the previous subject first, then show [loading feedback](#loading-feedback) until the new one is ready.

## Checks

These conformance checks are **planned, not yet implemented,** except where marked. Each asserts what the system requires. An opt-out needs a stated reason. Record each check's cold and warm times when you add it.

1. **Palette contrast.** Every text, edge and state pair meets its ratio. *Implemented for the lab* as `vp run @irudd/desktop#style-lab:contrast`. It moves to the app palette in the migration.
2. **Tokens only.** Component CSS uses palette roles and mixes of them. Only palette files contain raw colours.
3. **Our controls only.** Renderer code builds controls from `src/renderer/ui/`, with no raw `<button>`, `<select>` or `<input>` and no click handlers on non-interactive elements.
4. **Required states.** Each control component has a fixture for every state in its entry, and every `[data-unavailable]` control references a visible reason.
5. **One primary action.** Each view fixture has at most one `[data-tone="primary"]`.
6. **Fixed-scene screenshots.** Screens A–H are captured with `style-lab:shots` (*implemented*) and compared with a small pixel tolerance, using hardware rendering when available.

Wording rules, such as noun headers and verb actions, stay in review because a lint can't judge them reliably.
