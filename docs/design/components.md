# Components

Each shared control has one contract: when to use it, what to use instead, its anatomy, its states and its keyboard behaviour. Build every control from the shared components in the renderer's UI module. The component storybook shows each one in every state. Items follow the [design system's](design-system.md#how-to-read-an-item) rule and guideline split, and each says how to check it.

## Which control when

| Control | Use for | Use instead |
| --- | --- | --- |
| [Button](#button) | Anything that does something | A tab or navigation control to go somewhere; a toggle, switch or dropdown for a setting |
| [Icon button](#icon-button) | A tool or universal toolbar action where space is short | A button with a label wherever the meaning isn't universal |
| [Toggle button](#toggle-button) | A toolbar setting that applies at once | A switch for a setting in a panel or form |
| [Split button](#split-button) | A toolbar command with a frequent default and a few variants | Action options for a move; a menu button when there is no default |
| [Action options](#action-options) | Scope, strength or preset for a nearby move | Fields in the inspector for settings edited together |
| [Checkbox](#checkbox) | Options applied together by a later action, and several choices from a list | A switch for a setting that applies at once |
| [Switch](#switch) | An on or off setting that applies at once | A checkbox when a later action applies it |
| [Segmented control](#segmented-control) | Two to four short, fixed, exclusive options that stay visible | Tabs to switch views; a dropdown for more options |
| [Choice card group](#choice-card-group) | An exclusive choice that needs a title and a short description per option | A segmented control for brief labels |
| [Dropdown](#dropdown) | One choice from more than four options, or from options that change | A segmented control for two to four fixed options; a combobox for long or open lists |
| [Combobox](#combobox) | One choice from a long list, found by typing | A dropdown for a short list |
| [Menu button](#menu-button-and-menu) | A list of commands or exclusive choices | A popover for anything that needs input |
| [Context menu](#context-menu) | The actions for one item, from its ⋯ button or a context click | A visible control for the item's most frequent action |
| [Text field](#text-field) | Typed text, such as a name | A number field for numbers; a dropdown when the values are known |
| [Text area](#text-area) | Multi-line text, such as a brief or a chat message | A text field for one line |
| [Number field](#number-field) | Any numeric value | A slider alone, never |
| [Slider](#slider) | A value in a fixed, ordered range where relative position matters, always with a number field | A switch for two states; a number field alone for unbounded or very large ranges |
| [Tabs](#tabs) | Views of one subject inside a panel | A segmented control for options; filters for narrowing a list |
| [Navigation tabs](#navigation-tabs) | The top-level destinations of the window | Panel tabs inside a panel |
| [Disclosure](#disclosure) | A collapsible section of a panel | A button for an action; an always-open section for high-traffic content |
| [Tree](#tree-and-list-rows) | Items with parents and children, such as parts | A flat list when there is no hierarchy |
| [Splitter](#splitter) | Resizing a docked panel | A fixed width only when the panel can't usefully resize |
| [Toolbar](#toolbar) | A group of compact controls that act on one subject | A panel section for settings with labels |
| [Tool button](#tool-button) | Choosing the active tool | A button for a one-off command |
| [Tooltip](#tooltip) | A name, a short description, a shortcut or a disabled reason | Visible text for anything needed to finish the task |
| [Popover](#popover) | A short task with fields, attached to its trigger | A menu for commands only; a dialog for blocking or multi-step work |
| [Dialog](#dialog) | A decision that blocks the work, or a multi-step task too large for a panel | A popover or inline edit for anything else |
| [Drawer](#drawer) | A secondary surface that slides over the end of the viewport, such as chat or history | A dialog for a blocking decision |
| [Command drawer](#command-drawer) | Finding and running any command, part, character or help topic | A menu for a few commands in context |
| [Message bar](#message-bar) | A situation to act on or keep in mind, persistent until resolved | A toast only to confirm what just happened |
| [Toast](#toast) | Confirming what just happened, optionally with Undo | A message bar for anything to act on |
| [Status line](#status-line) | One sentence on what just happened or why a command can't run | A message bar for anything the person must see |
| [Busy and progress](#busy-and-progress) | Showing that work is running | Nothing, for work under a second |
| [Chip](#chip) | A pressable or removable item that stands for a thing, such as a selection | A static tag for read-only facts |
| [Static tag](#static-tag) | A read-only fact, such as Whole character | A chip when pressing it does something |

## Every control

- **CM1 · Rule.** Every control is a shared component from the renderer's UI module, with a storybook entry in every state. *Check:* Shared controls only.
- **CM2 · Rule.** Every control has rest, hover, pressed, focus-visible and disabled states, plus the extra states in its contract. No two states look the same. *Check:* Required states, plus an image comparison of each pair of state captures in the storybook.
- **CM3 · Rule.** Pressed feedback appears within 100 ms of input. *Check:* trace input to the first visual change.
- **CM4 · Rule.** A control activates when the pointer is released over it, so moving off before release cancels. Dragging is the exception. *Check:* a pointer down followed by a move away and release fires no action.
- **CM5 · Rule.** A disabled control keeps its place and stays focusable. It sets `aria-disabled="true"` and `data-disabled`, never the native `disabled` attribute, and ignores activation. Its face is dashed and hatched with `--text-hint` text. *Check:* every control with `data-disabled` is reachable with Tab, has `aria-disabled`, and has no `disabled` attribute.
- **CM6 · Rule.** A disabled control gives its reason in a tooltip and in an accessible description linked with `aria-describedby`. The reason names the step that enables it, such as "Create a character first." *Check:* Disabled reasons by type, and Required states.
- **CM7 · Guideline.** Prefer showing a command disabled over hiding it. Show its reason as visible text where there is room. Hide a command only when it clearly belongs to another subject or stage, and keep it findable in the command drawer. *Check:* for each hidden command, name the subject it belongs to and find it in Everything.
- **CM8 · Rule.** Selection and focus look different and can show at once. *Check:* a storybook entry shows a selected item with focus, and both cues are visible.
- **CM9 · Rule.** Hover adds a cue but never reveals the only route to content or an action. Anything shown on hover also shows on focus. *Check:* review rules that change `display`, `visibility` or `opacity` on `:hover`, and confirm a matching `:focus-visible` or `:focus-within` rule.
- **CM10 · Guideline.** A read-only value looks different from a disabled control. It stays focusable and selectable and has no dashed face. *Check:* review read-only values in the storybook.
- **CM11 · Guideline.** A value or control changed by a pending draft looks different from both busy and error, with the draft colour, hatching and a "Draft" label. *Check:* the storybook shows the draft state beside the busy and error states.
- **CM12 · Rule.** A persistent control shows at most a label, one leading icon and one trailing affordance. Shortcuts appear in its tooltip and in menus, never as text on the control. *Check:* count the visible parts of each persistent control, and confirm no visible control text holds a key name.
- **CM13 · Rule.** A control looks like what it is. A thing that isn't a switch never shows a track and thumb, and a thing that isn't a checkbox never shows a box. *Check:* review the storybook for controls whose icon imitates another control.
- **CM14 · Rule.** A group of controls holds one kind of thing. A tool group holds tools, a menu holds commands, a tab strip holds views of one subject and a segmented control holds choices. Anything of another kind, such as showing or hiding a panel, lives with its own kind and has its own icon. *Check:* list each group's items and name each one's kind. Every item matches the group.

## Buttons

### Button

**Use for** anything that does something: moves, edits and tertiary text actions. **Use instead** a tab or navigation control to go somewhere, or a toggle, switch or dropdown for a setting.

**Anatomy.** An optional leading icon, a label and at most one trailing affordance, on one uninterrupted face. Tiers follow the [ladder](design-system.md#visual-strength-ladder): primary, secondary move, toolbar and tertiary text. Tones are neutral, primary and danger.

**States.** Rest, hover, pressed, focus-visible, disabled, pending (a spinner and a busy verb in reserved space) and done (a brief success cue in place).

**Keyboard.** Enter and Space activate.

- **BT1 · Rule.** A button's label starts with a verb that names what happens. *Check:* the [Writing](writing.md) label lint.
- **BT2 · Rule.** A large action has one uninterrupted face. Its options sit in a separate control beside or below it. *Check:* review. Every options trigger is its own element with its own accessible name.
- **BT3 · Rule.** While pending, a button shows a spinner and a busy verb in reserved space, keeps its width, ignores repeat presses and stays focusable with `aria-disabled` and `aria-busy`. *Check:* in the pending story, the width equals the rest width within 1 px, both attributes are set and a spinner is present.
- **BT4 · Guideline.** After a busy state, success shows in place for about 1.5 s before the button returns to rest. *Check:* the done story shows the cue and returns to rest.
- **BT5 · Guideline.** A destructive button sits apart from frequent actions, in its own group or at the far end, and uses the danger tone. *Check:* measure the gap between a danger-tone button and its nearest frequent action. It is at least the group gap.

### Icon button

**Use for** tools and universal toolbar actions. **Use instead** a labelled button wherever the meaning isn't universal.

**Anatomy.** One icon from the shared set, 16–20 px, centred in a square hit area at the toolbar height or larger.

**States.** As for a button.

**Keyboard.** As for a button.

- **IB1 · Rule.** An icon-only button has an accessible name that states its function, and a tooltip that starts with the same name and adds the shortcut when there is one. *Check:* Accessible names.

### Toggle button

**Use for** a toolbar setting that applies at once, such as showing joints. **Use instead** a switch for a setting in a panel or form.

**Anatomy.** A label or icon that names the thing it controls. The pressed state shows as an inset face with an accent edge.

**States.** Off and on, each with hover, pressed, focus-visible and disabled.

**Keyboard.** Enter and Space toggle. `aria-pressed` reports the state.

- **TG1 · Rule.** A toggle button keeps the same label in both states. Its state shows in the face and in `aria-pressed`, never in the words. *Check:* render each toggle in both states. The text content is identical.
- **TG2 · Rule.** The on face keeps its label at 4.5:1. *Check:* Contrast on the on-state pair.

### Split button

**Use for** a toolbar command with a frequent default and a few variants. **Use instead** action options for a move, or a menu button when no variant is the default.

**Anatomy.** Two visibly separate targets: the action face and a chevron segment, divided by a line. Each has its own hit area, name and focus stop.

**States.** As for a button, for each segment, plus the menu open.

**Keyboard.** Tab reaches each segment. The chevron segment follows the [menu](#menu-button-and-menu) keyboard model.

- **SB1 · Rule.** The two segments are separate controls with separate names and focus stops. *Check:* Tab stops on both, and each has its own accessible name.
- **SB2 · Guideline.** Use a split button only at the toolbar rung, with fewer than about ten variants and no submenus. *Check:* review each split button's rung and variant count.

### Action options

**Use for** the scope, strength or preset of a nearby move. **Use instead** inspector fields when people adjust several settings together.

**Anatomy.** A compact menu button beside or below its move. Its label names the current choice.

**States.** As for a menu button, with the current choice marked in the menu.

**Keyboard.** As for a [menu button](#menu-button-and-menu).

- **AO1 · Guideline.** The options label names the current choice, so the move's effect reads without opening anything. *Check:* the trigger's text equals the current value.
- **AO2 · Guideline.** Keep options next to their move: beside it, below it or in the nearby inspector. *Check:* measure the gap between the move and its options. It is no more than the item gap.

## Choices

### Checkbox

**Use for** options that a later action applies together, and several choices from a list. **Use instead** a switch for a setting that applies at once.

**Anatomy.** An inset box and a label at its inline end. In a property grid, related checkboxes share one heading in the label column with their boxes on the value edge.

**States.** Unchecked, checked with a check mark and mixed with a dash, each with hover, focus-visible and disabled.

**Keyboard.** Space toggles.

- **CB1 · Rule.** Checked, unchecked and mixed have distinct glyphs, never colour alone. Mixed appears only on a parent whose children are partly checked. *Check:* the storybook shows a glyph per state, and `aria-checked` matches.

### Switch

**Use for** an on or off setting that applies at once. **Use instead** a checkbox when something else, such as Send, Save or Create, applies the setting.

**Anatomy.** A track and thumb in an inset trough, with a label that names the setting.

**States.** Off and on, each with hover, focus-visible and disabled, plus pending.

**Keyboard.** Space toggles. The switch has `role="switch"`.

- **SW1 · Rule.** A switch applies its setting immediately. *Check:* every switch commits its change with no pending submit.
- **SW2 · Rule.** A switch's label is a noun phrase that describes the setting when on. It is never a question, never "Turn on…" and never changes with state. *Check:* review labels, and render both states to compare text.
- **SW3 · Guideline.** A switch waiting on a slow change shows a busy state and flips only when the change commits. *Check:* the pending story.
- **SW4 · Guideline.** A switch that enables a whole section sits in that section's header. *Check:* review sections whose first field is an on or off switch.

### Segmented control

**Use for** two to four short, fixed, exclusive options that stay visible. **Use instead** tabs to switch views, or a dropdown for more options.

**Anatomy.** An inset trough holding short text or icon segments of one kind. The checked segment is raised in its trough.

**States.** Each segment has rest, hover, checked and focus-visible. The group can be disabled.

**Keyboard.** One tab stop. Arrow keys move the choice and wrap.

- **SG1 · Rule.** A segmented control selects and never runs an action. *Check:* each segment has `aria-checked` or `aria-pressed` and no other click handler.
- **SG2 · Rule.** A segmented control is one tab stop, and arrow keys move the choice. *Check:* count Tab stops through the control, then press the arrows and read `aria-checked`.
- **SG3 · Guideline.** An exclusive group always has a sensible choice selected. *Check:* the storybook and each view show one segment checked by default.

### Choice card group

**Use for** an exclusive choice where each option needs a title and a short description. **Use instead** a segmented control for brief labels.

**Anatomy.** Cards of one size, each with an optional icon, a title and a description on separate lines.

**States.** Rest, hover, pressed (chosen), focus-visible and disabled.

**Keyboard.** One tab stop. Arrow keys move between cards, and Enter or Space picks the focused card.

- **CC1 · Rule.** A choice card group is one tab stop, and arrow keys move between cards. *Check:* count Tab stops and test the arrows.

### Dropdown

**Use for** one choice from more than four options, or from options that change. **Use instead** a segmented control for two to four fixed options, or a combobox for long or open lists.

**Anatomy.** An inset face showing the current value, with a trailing down chevron. The list shows short, single-line options in sentence case and marks the current one.

**States.** Rest, hover, open, highlighted option, selected option, focus-visible and disabled.

**Keyboard.** Enter, Space or Down opens the list. Arrows move, typing jumps to a matching option, Enter chooses and Escape closes without changing the value.

- **DD1 · Rule.** A dropdown shows its current value, and its label stays visible while it is open. *Check:* review the open story.
- **DD2 · Rule.** Options are human words. A raw identifier or internal value never appears as an option. *Check:* each option's visible text comes from a label map, not from its value.
- **DD3 · Guideline.** Don't use a dropdown for two options or for a value people type faster. Every list supports typeahead. *Check:* review option counts, and type a letter in each open list.

### Combobox

**Use for** one choice from a long list, found by typing. **Use instead** a dropdown for a short list.

**Anatomy.** An inset text field with a trailing chevron and a list below it.

**States.** As for a dropdown, plus filtering and no matches.

**Keyboard.** Down opens and enters the list, and Alt+Down opens without moving. Enter accepts and Escape closes without changing the value.

- **CX1 · Rule.** The combobox follows its keyboard model, and its value comes from the allowed set or is validated. *Check:* a keyboard test for each key, and an invalid typed value shows an error.

## Menus

### Menu button and menu

**Use for** a list of commands, or a list of exclusive choices such as the camera view or the current tool. **Use instead** a popover for anything that needs input.

**Anatomy.** The trigger is a button with a trailing down chevron, or an ⋯ button for item actions, with `aria-haspopup="menu"` and `aria-expanded`. Each menu row has a check or icon column, a start-aligned label, and a shortcut, submenu arrow or state at the inline end. Rows are grouped with separators.

**States.** Trigger: as for a button, plus open. Row: rest, highlighted, checked and disabled with its reason.

**Keyboard.**
- Enter, Space or Down opens the menu on the first item, and Up opens it on the last.
- Arrows move and wrap. Home and End jump to the ends, and typing jumps to a matching item.
- Enter activates and closes. Space toggles a check item without closing.
- Right opens a submenu and Left closes it.
- Escape closes and returns focus to the trigger. Tab closes every menu.

- **MN1 · Rule.** A menu holds only commands, choices and separators. Hints, status text, fields, sliders and buttons belong in a tooltip, a popover or a dialog. *Check:* every child of `role="menu"` is a menu item, group or separator.
- **MN2 · Rule.** An item that toggles a setting is a check item with a visible check column. An item that chooses one of several is a radio item, and the current choice is checked. *Check:* each choice menu has exactly one item with `aria-checked="true"`.
- **MN3 · Rule.** Items are grouped by purpose with separators. A destructive item sits in the last group, in the danger tone. *Check:* every danger-tone item is in the last group, and any menu of more than seven items has a separator.
- **MN4 · Rule.** An unavailable item stays visible and focusable with `aria-disabled`, and shows its reason as text inside the row. *Check:* each disabled item has `aria-disabled` and an `aria-describedby` reason inside the row.
- **MN5 · Rule.** The trigger shows a trailing down chevron, or is an ⋯ button for item actions. *Check:* Shared controls only.
- **MN6 · Rule.** The menu follows its keyboard model. *Check:* a keyboard test per shared menu.
- **MN7 · Guideline.** A menu holds about 3–12 items, and submenus nest one level at most. *Check:* count items per menu.
- **MN8 · Guideline.** One menu's items never depend on another menu that is open. *Check:* review menus opened from within menus.
- **MN9 · Rule.** Shortcuts in menus use one format and the platform's modifier names, in a trailing column. *Check:* every shortcut renders from the shared keymap and aligns to one end edge.

### Context menu

**Use for** the actions for one item, from its ⋯ button, a context click or Shift+F10. **Use instead** a visible control for the item's most frequent action.

Anatomy, states and keyboard are as for a [menu](#menu-button-and-menu).

- **CT1 · Rule.** A context menu is never the only route to a command. Each command also appears in a visible control or in the command drawer. *Check:* every item ID in a context menu has a matching command in Everything.

## Values

### Text field

**Use for** typed text, such as a name or a search. **Use instead** a number field for numbers, or a dropdown when the values are known.

**Anatomy.** A visible label, an inset field and one slot below it for a hint or an error. In a property grid, the label sits in the label column. In a long form or for free text, the label sits above the field.

**States.** Rest, hover, focus, filled, placeholder, invalid (a danger edge, an error icon and error text), read-only and disabled.

**Keyboard.** Standard text editing. Enter submits where the form has one action.

- **TX1 · Rule.** A field has a persistent visible label. A placeholder only gives an example and never replaces the label. *Check:* every input's accessible name comes from a visible label, not its placeholder.
- **TX2 · Rule.** An inline error sits directly under its field with an error icon and text. It marks the field `aria-invalid` and is tied to it with `aria-describedby`. *Check:* the invalid story has the icon, `aria-invalid="true"` and the description.
- **TX3 · Guideline.** Validate when the person leaves the field or submits, never during a first attempt. Once a field shows an error, re-validate as they type until it is fixed. *Check:* type an invalid value. No error shows until blur.
- **TX4 · Rule.** A failed action keeps the person's input. *Check:* force a failure and confirm the values remain.
- **TX5 · Guideline.** After a failed submit, focus moves to the first invalid field. With three or more errors, a summary links to each. *Check:* a keyboard test of a failed submit.

### Text area

**Use for** multi-line text, such as a brief or a chat message. **Use instead** a text field for one line.

**Anatomy.** As for a text field, with any length limit shown.

**States.** As for a text field.

**Keyboard.** Enter inserts a new line, unless the field is a chat composer that says Enter sends.

- **TA1 · Guideline.** A text area grows with its content to a maximum height, then scrolls. *Check:* type past the maximum and confirm the field stops growing.

### Inline edit

**Use for** renaming an item in place. **Use instead** a dialog when the edit needs several fields.

**Anatomy.** The item's text becomes a text field with visible Save and Cancel.

**Keyboard.** Enter or blur saves, and Escape cancels.

- **IE1 · Guideline.** An inline edit saves on Enter or blur, cancels on Escape and keeps Save and Cancel visible. *Check:* a keyboard test of each path.

### Number field

**Use for** any numeric value. Sliders pair with one. **Use instead** nothing: every editable number uses this component.

**Anatomy.** An inset field with the value aligned to the inline end and the unit inside the field after the value. A reset control appears at the row's end when the value differs from its default. Optional steppers sit inside the field's end.

**States.** Rest, hover, scrubbing, editing, invalid, mixed, changed from default, draft, read-only and disabled.

**Keyboard.**
- Up and Down step by one step. Shift steps ten times further and Alt a tenth as far.
- Page Up and Page Down take large steps, and Home and End go to the limits where the value has a range.
- Enter commits, and Escape restores the value from before the edit.

- **NF1 · Rule.** Dragging horizontally on the field or its label scrubs the value, with a horizontal resize cursor. Shift makes the drag coarser and Alt finer. The drag previews live and commits as one undo step. *Check:* drag 100 px and confirm a change of 100 steps, one undo entry and the cursor.
- **NF2 · Rule.** A click without a drag enters text editing with the value selected. Enter, Tab or blur commits, and Escape restores the value from before the edit or the drag. *Check:* click, type 2 and press Escape. The old value remains with no undo entry. Escape during a drag restores the start value.
- **NF3 · Rule.** The keyboard steps follow the model above, and the new value is announced. *Check:* a keyboard test for each key.
- **NF4 · Rule.** The unit shows inside the field after the value, and a typed value in another unit converts. The unit never goes in the label. *Check:* type "180 cm" into a height in metres. It commits as 1.800 m.
- **NF5 · Rule.** The field accepts simple arithmetic (+, −, × and ÷) and evaluates it on commit. *Check:* type `1.2*2` and press Enter. The field shows 2.4.
- **NF6 · Rule.** Every editable value can be reset to its default. The reset control appears only when the value differs, its tooltip gives the default, and the reset is one undo step. *Check:* change a value, then reset it, and undo once.
- **NF7 · Rule.** Each quantity has one display precision everywhere and uses tabular figures. *Check:* the same quantity shows the same number of decimals in every place it appears.
- **NF8 · Rule.** A value outside the hard limits shows an error. It never clamps silently. *Check:* type a value past the limit and read `aria-invalid` and the error.
- **NF9 · Rule.** Across a multi-selection with different values, the field shows a dash with the accessible value "Mixed", and an edit sets every selected item. *Check:* select two parts with different values, read the field, type a value and confirm both change.
- **NF10 · Guideline.** Dragging stays within a soft range, and typing may go past it up to the hard limits. *Check:* a drag stops at the soft maximum, and a typed value inside the hard limit is accepted.
- **NF11 · Guideline.** While a drag is under way, the status line lists the modifier keys that apply. *Check:* start a drag and read the status line.
- **NF12 · Guideline.** Steppers appear only where large discrete steps are common, and always with a typed value. *Check:* review each stepper.

### Slider

**Use for** a value in a fixed, ordered range where relative position matters. **Use instead** a switch for two states, or a number field alone for very small, very large or unbounded ranges.

**Anatomy.** A label, an inset track with a thumb, and a [number field](#number-field) showing the value. In a property grid, the label sits in the label column and the slider and its field share the value column.

**States.** Rest, hover, dragging, focus-visible, draft and disabled.

**Keyboard.** Arrows step. Shift with an arrow, or Page Up and Page Down, take large steps. Home and End go to the ends.

- **SL1 · Rule.** A slider always pairs with a number field that shows its value, and typing in the field moves the thumb. *Check:* each slider has a number field, and typing moves the thumb.
- **SL2 · Rule.** A slider follows its keyboard model, a click on the track moves the thumb there, and `aria-valuetext` includes the unit. *Check:* a keyboard and pointer test, and read `aria-valuetext`.
- **SL3 · Guideline.** A slider previews live while dragging, and the whole drag commits as one undo step. *Check:* drag, then undo once. The start value returns.
- **SL4 · Guideline.** Don't use a slider for two states, for a range of only a few steps, for a very large range or for progress. *Check:* review each slider's range and step.

## Navigation and structure

### Tabs

**Use for** views of one subject inside a panel. **Use instead** a segmented control for options, filters for narrowing a list, or navigation tabs for top-level destinations.

**Anatomy.** A tab strip of one- or two-word labels in the Label style. The selected tab joins its panel.

**States.** Rest, hover, selected, focus-visible and disabled with its reason.

**Keyboard.**
- The tab list is one tab stop and lands on the selected tab.
- Left and Right move between tabs and wrap. Home and End jump to the ends.
- A panel that loads at once activates on focus. A slow panel activates with Enter or Space.

- **TB1 · Rule.** Tabs switch views in place. They never run actions, navigate the window or filter. *Check:* review each tab strip.
- **TB2 · Rule.** The selected tab differs from the others by at least two cues besides hue, such as a joined face and an underline. *Check:* compare selected and unselected styles in the storybook.
- **TB3 · Rule.** Tabs follow their keyboard model. *Check:* a keyboard test.
- **TB4 · Guideline.** Show a tab strip only with two or more tabs. An unavailable tab shows disabled with its reason, or is left out when it belongs to another kind of subject. *Check:* count tabs in each tab strip.
- **TB5 · Guideline.** Keep tabs few, and put the most-used content in the first tab. A tab that holds one section joins a neighbour. *Check:* count the sections in each tab.

### Navigation tabs

**Use for** the top-level destinations of the window, such as the stages. **Use instead** panel tabs inside a panel.

**Anatomy.** Tabs at the navigation height in fixed slots. The current destination is rung 2 of the ladder and the others rung 3.

**States.** As for tabs, plus a mark for where the agent last worked.

**Keyboard.** As for tabs, plus a global shortcut per destination.

- **NT1 · Rule.** Top-level destinations are always visible as tabs at every supported size, never behind a menu. *Check:* the tabs are visible at the minimum window size.

### Disclosure

**Use for** a collapsible section of a panel. **Use instead** a button for an action, or an always-open section for content people use on most visits.

**Anatomy.** A full-width header button at the section header height: a leading chevron, a noun title, an optional one-line summary of its values and optional header actions at the inline end. The body sits directly under the header with no box of its own.

**States.** Closed, open, hover, focus-visible and disabled.

**Keyboard.** Enter or Space toggles. Ctrl with Enter, Space or a click opens this section and closes the others in the panel.

- **DS1 · Rule.** Clicking anywhere on the header toggles the section, and the header button has `aria-expanded`. *Check:* the header button spans the header's width, and `aria-expanded` changes.
- **DS2 · Rule.** The chevron sits at the start of the header in every disclosure, from the shared chevron, never a native marker. *Check:* every disclosure's chevron is at the same side, and no `summary` shows its default marker.
- **DS3 · Rule.** Several sections can be open at once. Ctrl-click opens one section and closes the rest. *Check:* open two sections and both stay open, then Ctrl-click a third and only it is open.
- **DS4 · Rule.** The open state of each section is remembered per subject across tabs, stages and sessions. *Check:* open a section, switch stage and reopen the project. It is still open.
- **DS5 · Rule.** High-traffic content and a tab's only section are never behind a collapsed header. A section that is a tab's only content is always open and has no chevron. *Check:* a tab with one section renders it open and not collapsible.
- **DS6 · Guideline.** Section actions sit at the inline end of the header, and the title at the start. *Check:* the header actions' end edge sits at the panel padding.

### Tree and list rows

**Use for** items with parents and children, such as the parts of a character, and flat lists of similar items. **Use instead** cards for items that differ in kind.

**Anatomy.** Rows of one height. Each row has a chevron column (an empty column of the same width for a leaf), an optional icon, the name, fixed state columns and an ⋯ button for row actions at the inline end. Each level indents by one step.

**States.** Rest, hover, selected, active, focus-visible, expanded and collapsed, disabled and draft.

**Keyboard.**
- The tree is one tab stop and lands on the selected row.
- Up and Down move. Right opens a row, then moves to its first child. Left closes a row, then moves to its parent.
- Home and End jump to the ends. Typing jumps to a matching name, and `*` expands the row's siblings.
- Enter selects. Shift+F10 opens the row's actions.

- **TR1 · Rule.** The chevron only expands and collapses. Clicking the row selects it. Row actions are a separate button and the context menu. *Check:* click a chevron. The selection doesn't change.
- **TR2 · Rule.** The tree follows its keyboard model, with `aria-level`, `aria-expanded` and roving focus. *Check:* a keyboard test.
- **TR3 · Rule.** Long names truncate with an ellipsis and a tooltip, and rows keep their height. *Check:* give an item a 60-character name. The row height is unchanged, and the tooltip holds the full name.
- **TR4 · Rule.** Row state columns, such as a lock, sit at fixed positions at the row's end, and an on state shows on every row without hover. *Check:* a locked item shows its lock without hover at the same x as other rows.
- **TR5 · Guideline.** When a selected item sits in a collapsed branch, the branch shows that it holds the selection. Selecting from elsewhere expands its ancestors and scrolls the row into view. *Check:* select an item in the viewport. Its row is visible with `aria-selected="true"`.
- **TR6 · Guideline.** Active and selected rows look different, as two strengths of one highlight. *Check:* review the active and selected stories.
- **TR7 · Guideline.** Shift-click or Alt-click on a chevron expands or collapses the whole branch. *Check:* Shift-click a collapsed parent. Every descendant expands.
- **TR8 · Guideline.** The tree remembers which rows are expanded, per subject. *Check:* expand a branch, switch stage and return.
- **TR9 · Guideline.** Where the tree supports several selected items, Ctrl-click adds an item and Shift-click adds a range. *Check:* Ctrl-click two rows. Both are selected and the count reads 2.
- **TR10 · Guideline.** A tree of more than about 15 rows has a filter field that keeps matches and their ancestors. *Check:* type part of a name and confirm the rows that remain.

### Splitter

**Use for** resizing a docked panel. **Use instead** a fixed width only when the panel can't usefully resize.

**Anatomy.** A visible divider between regions with a wider hit area, a horizontal resize cursor and a tooltip.

**States.** Rest, hover, dragging and focus-visible.

**Keyboard.** Left and Right resize in steps, with Shift for larger steps. Home and End go to the minimum and maximum. Enter or a double-click resets the default width.

- **SPL1 · Rule.** A splitter is focusable with `role="separator"`, `aria-orientation` and `aria-valuenow`, `aria-valuemin` and `aria-valuemax`, and follows its keyboard model. *Check:* a keyboard test that reads the values.
- **SPL2 · Rule.** A splitter keeps the panel between its minimum and maximum widths, and the chosen width is remembered across stages and sessions. *Check:* resize, switch stage and restart. The width is unchanged.

### Toolbar

**Use for** a group of compact controls acting on one subject, such as the view controls or the tool rail. **Use instead** a panel section for settings with labels.

**Anatomy.** Toolbar controls on rung 4, at the toolbar height, grouped by kind of interaction with a gap between groups.

**Keyboard.** One tab stop. Arrow keys move between controls along the toolbar's orientation.

- **TL1 · Rule.** A toolbar has `role="toolbar"` and its orientation, is one tab stop, and arrow keys move inside it. *Check:* a keyboard test.
- **TL2 · Guideline.** A toolbar groups its controls by kind of interaction, with at most about three groups and a gap between groups at least twice the gap within them. *Check:* measure the gaps.

### Tool button

**Use for** choosing the active tool. **Use instead** a button for a one-off command.

**Anatomy.** A square icon button with a 20 px tool icon. A tool with close variants has a small corner mark that opens them. The active tool has a pressed face with an accent edge.

**States.** Rest, hover, active (pressed), focus-visible and disabled, plus the variant flyout open.

**Keyboard.** Within the tool rail's toolbar, Enter or Space selects the tool. Each tool also has a single-key shortcut while the viewport has focus.

- **TO1 · Rule.** One click on a tool button selects that tool. Close variants open from the corner mark, a long press or a context click, never from a click on the face. *Check:* from any tool, select any other visible tool with one click.
- **TO2 · Rule.** Exactly one tool shows as active, with a pressed face and `aria-pressed="true"`, and its name is visible elsewhere on screen. *Check:* with a tool active, one tool button is pressed and the tool's name is visible.
- **TO3 · Rule.** A tool's tooltip gives its name, a short description and its shortcut, generated from the shared keymap. *Check:* every tool tooltip starts with its accessible name and ends with the keymap's shortcut.
- **TO4 · Guideline.** Group tools under a corner mark only when they are close variants of one tool. *Check:* name the shared purpose of each group's tools.

## Overlays

### Tooltip

**Use for** a control's name, a short description, its shortcut or its disabled reason. **Use instead** visible text for anything needed to finish the task.

**Anatomy.** Plain text on a small surface, about 75 characters at most, in sentence case.

**Keyboard.** Opens on keyboard focus as well as hover. Escape dismisses it without moving focus.

- **TT1 · Rule.** A tooltip opens on hover and on focus. The pointer can move onto it without closing it, Escape dismisses it, and it stays until hover or focus leaves. *Check:* a pointer and keyboard test on the shared tooltip.
- **TT2 · Rule.** A tooltip is plain text with nothing focusable in it. *Check:* no tooltip contains a focusable element.
- **TT3 · Guideline.** Tooltips open after one shared delay of about half a second, and open at once when the pointer moves between neighbouring controls. *Check:* one delay value in the shared tooltip, and a test of moving between neighbours.

### Popover

**Use for** a short task with fields, attached to its trigger, such as renaming or setting a direction before generating. **Use instead** a menu for commands only, or a dialog for blocking or multi-step work.

**Anatomy.** A title, a body and an action group at the bottom, on a floating surface with the popover layer's outline and shadow. The trigger has `aria-haspopup="dialog"`.

**States.** Opening, open and closing. The title stays visible while the body scrolls.

**Keyboard.** Focus moves into the popover when it opens. Escape closes it and returns focus to the trigger.

- **PO1 · Rule.** A control that opens fields, sliders or buttons opens a popover, never a menu. *Check:* the trigger's `aria-haspopup` is `dialog` whenever the surface holds anything but menu items.
- **PO2 · Rule.** A popover closes on Escape and on an outside click, and returns focus to its trigger. An outside click never commits or discards work: a popover with unsaved input asks or stays open. *Check:* a keyboard and pointer test of both paths, with and without input.
- **PO3 · Guideline.** A popover holds one short task and covers at most about a third of the window. *Check:* measure its area at 1024 × 700.
- **PO4 · Rule.** A popover follows the [overlay placement](patterns.md#overlays) rules. *Check:* the overlay measurements.

### Dialog

**Use for** a decision that blocks the work, such as losing unsaved changes, an action that can't be undone, or a multi-step workbench too large for a panel. **Use instead** a popover, an inline edit or a panel for anything else.

**Anatomy.** A visible title, a body and an action group at the bottom. The primary sits at the trailing end with Cancel before it, and any destructive alternative at the leading end. A scrim covers the window.

**States.** Open, with the primary disabled until the dialog can be committed.

**Keyboard.** Focus starts on the first field, or on the least destructive action when the action can't be undone. Tab stays inside the dialog. Escape closes it, and focus returns to the control that opened it.

- **DG1 · Rule.** A dialog has a visible title referenced by `aria-labelledby`, keeps Tab inside, closes on Escape, has a visible Cancel or close control and returns focus to its opener. Dialogs never nest. *Check:* a keyboard test per dialog.
- **DG2 · Rule.** Every dialog and action group uses one order: the primary at the trailing end with Cancel before it. *Check:* snapshot every dialog and action group. The primary is the last action in each.
- **DG3 · Rule.** The commit button repeats the verb of the dialog's title and its trigger. It never says OK, Yes, Done or Submit. *Check:* lint dialog button labels.
- **DG4 · Guideline.** Use a dialog only for decisions that block the work. Prefer undo to confirmation, and confirm only what can't be undone. *Check:* list every dialog and the reason it blocks.

### Drawer

**Use for** a secondary surface over the end of the viewport, such as chat or revision history. **Use instead** a dialog for a blocking decision.

**Anatomy.** A title row with a close control, and a body that scrolls under it.

**Keyboard.** Escape closes the drawer and returns focus to where it was.

- **DR1 · Rule.** A drawer closes with Escape and a visible close control, and returns focus to where it was. *Check:* a keyboard test.
- **DR2 · Rule.** A drawer never covers the selected part or the primary action where there is room beside them. *Check:* the overlay measurements with the drawer open.

### Command drawer

**Use for** finding and running any command, part, character or help topic. **Use instead** a menu for a few commands in context.

**Anatomy.** A search field at the top, an exclusive filter group, and a single-column list of result rows. Each row has an icon from the shared set, a name, a description, and its shortcut at the trailing end. A scrim covers the window.

**States.** Empty search, results, no results, a highlighted row, an unavailable row with its reason, and a command running in place.

**Keyboard.** Focus stays in the search field while Up and Down move the highlight. Enter runs the highlighted row, and Escape closes the drawer.

- **CD1 · Rule.** Results are a single-column list of rows with the name at the start and the shortcut at the trailing end. *Check:* every result row spans the list's width, and Down moves to the row below.
- **CD2 · Rule.** A row's description wraps, or shows in full when the row is highlighted. *Check:* no description is cut off on the highlighted row.
- **CD3 · Rule.** The command drawer reaches every command, including those unavailable here, and says why a command can't run or where it lives. *Check:* the command registry's count equals the searchable count.
- **CD4 · Rule.** The highlighted row is marked across its full width. *Check:* the highlight rectangle equals the row rectangle.

## Feedback

### Message bar

**Use for** a situation to act on or keep in mind, persistent until it is resolved. **Use instead** a toast only to confirm what just happened.

**Anatomy.** An icon, a noun title, one sentence and an optional action. Tones: neutral for updates and information, told apart by icon and action; warning with `--draft`; error with `--danger` and a "×" icon.

- **MB1 · Rule.** An error or warning message bar includes the action that resolves it. *Check:* every error and warning bar has an action.
- **MB2 · Rule.** A message bar stays until the situation is resolved. *Check:* the bar persists across stage changes for at least 30 s.

### Toast

**Use for** confirming what just happened, such as "View restored", optionally with Undo. **Use instead** a message bar for anything to act on or any error.

**Anatomy.** An optional short title in the Display small style, a sentence-case body, an optional action and a close button. Toasts appear one at a time in one reserved region.

- **TS1 · Rule.** A toast is never the only route to an action or the only report of a problem, and never carries an error or a loading state. *Check:* review every toast against its other routes, and confirm no toast uses the error tone.
- **TS2 · Rule.** One toast shows at a time, in a reserved region that never overlaps the console, the action deck, the draft bar or panel content. *Check:* show two toasts in a row. They queue, and the toast rectangle intersects none of those regions.
- **TS3 · Rule.** A toast with an action stays at least 5 s and pauses while hovered or focused. Its close button is at least 24 × 24 px. *Check:* read the timeout and test the pause, and measure the close button.

### Status line

**Use for** one sentence on what just happened, why a command can't run, or the revision state. **Use instead** a message bar for anything the person must see.

- **ST1 · Rule.** Nothing a person must see lives only in the status line. A reason also appears beside its control, and a problem also appears in a message bar. *Check:* review every status message for its other route.
- **ST2 · Guideline.** Status text is one short clause, uncoloured, and changes at most once a second. *Check:* status updates are throttled, and the line has no tinted background.
- **ST3 · Guideline.** Selecting a status report opens its entry in the history. *Check:* click a status report.

### Busy and progress

**Use for** showing that work is running. See [loading feedback](patterns.md#loading-feedback) for which indicator a wait gets.

**Anatomy.** A spinner and a busy verb in reserved space, a placeholder in the shape of the result, or a progress strip with the current step, a count, the elapsed time and Cancel.

- **PR1 · Rule.** A loading indicator, once shown, stays at least 400 ms. *Check:* Required states.
- **PR2 · Rule.** Progress shows where the result will appear, one indicator per region. *Check:* review each busy state's position.
- **PR3 · Guideline.** Progress is determinate whenever the work can be counted. It states the current step and count, such as "3 of 8 parts", and offers Cancel when cancelling is safe. *Check:* review each long operation.

### Chip

**Use for** a pressable or removable item that stands for a thing, such as the selection or a reference in chat. **Use instead** a static tag for read-only facts.

**Anatomy.** A raised pill with a label, an optional leading mark and an optional remove button.

**States.** Rest, hover, pressed, focus-visible and disabled.

- **CH1 · Rule.** A removable chip's × is a separate button with its own name that includes the chip's text, such as "Remove body". *Check:* each remove button has an accessible name that includes the chip text.
- **CH2 · Rule.** Buttons inside a chip follow the chip's radius rule. *Check:* the nested radii measurement.

### Static tag

**Use for** a read-only fact, such as Whole character. **Use instead** a chip when pressing it does something.

**Anatomy.** Condensed or plain text with no container, edge or shadow.

- **TAG1 · Rule.** A static tag never looks raised or bordered and has no pointer cursor. *Check:* computed styles of each tag show no control edge, shadow or pointer cursor.
