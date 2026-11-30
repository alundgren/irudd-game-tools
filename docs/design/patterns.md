# Patterns

Patterns describe how [components](components.md) combine into the recurring parts of the window. Items follow the [design system's](design-system.md#how-to-read-an-item) rule and guideline split, and each says how to check it.

## Overlays

An overlay is anything that floats: menus, dropdown lists, popovers, tooltips, toasts, drawers, dialogs and the floating viewport controls. Persistent floating controls, such as the view controls, the selection chip, the action deck and the draft bar, count as obstacles for transient overlays such as menus and popovers.

**Choosing the surface**

| Need | Surface |
| --- | --- |
| Commands or exclusive choices | [Menu](components.md#menu-button-and-menu) |
| A short task with fields | [Popover](components.md#popover) |
| Secondary content beside the work, such as chat | [Drawer](components.md#drawer) |
| A decision that blocks the work | [Dialog](components.md#dialog) |
| A name, a shortcut or a reason | [Tooltip](components.md#tooltip) |

**Placement.** Try the preferred side. If the overlay doesn't fit, flip to the opposite side, then shift along the edge, then cap the height and scroll the body with the title kept in view.

- **OV1 · Rule.** An overlay stays inside the workspace: the window minus the header row and the console, inset by at least 8 px. It follows the placement order and never crosses the window edge. *Check:* open every overlay at 1024 × 700 and 1440 × 900, and confirm its rectangle lies inside the workspace.
- **OV2 · Rule.** One transient overlay is open at a time. Opening a menu or popover closes the others and any tooltip. Only an alert or a dialog may cover a popover. *Check:* open two triggers in turn. One transient overlay remains.
- **OV3 · Rule.** A transient overlay never overlaps a persistent floating control or another overlay. It places itself clear of them, or yields them, and never half-covers them. *Check:* with each overlay open, its rectangle intersects no other visible overlay or floating control.
- **OV4 · Rule.** An overlay never covers its own trigger, the field being edited, or the item it acts on where another placement exists. It opens 4–8 px from its trigger. *Check:* the overlay rectangle doesn't intersect its trigger, and the gap measures 4–8 px.
- **OV5 · Rule.** The primary action stays reachable while any non-modal overlay is open. *Check:* with each overlay open, hit-test the centre of the primary action. It returns the primary.
- **OV6 · Rule.** An overlay re-anchors when the window resizes or its trigger moves, and closes when its trigger scrolls out of view. *Check:* open each overlay and resize the window from 1440 to 1024 px wide.
- **OV7 · Rule.** Escape closes only the topmost transient layer, such as a tooltip, menu, popover, drawer or dialog, and never discards work or navigates. *Check:* open nested layers and press Escape once for each.
- **OV8 · Guideline.** Overlays over the viewport avoid the character's screen bounds and the selected part where they can, and prefer the empty corners. *Check:* compare the selected part's projected bounds with each overlay rectangle.
- **OV9 · Guideline.** Modal dialogs and the command drawer dim the window behind them with a scrim. Non-modal overlays don't. *Check:* review each overlay for a scrim.

## Feedback

**Choosing the surface**

| Situation | Surface |
| --- | --- |
| A field's value is invalid | An inline message under the field |
| Something needs a decision or stays relevant until resolved | A [message bar](components.md#message-bar) in its region |
| Something just happened | The [status line](components.md#status-line), or a [toast](components.md#toast) when the person may want to undo it |
| A decision blocks the work | A [dialog](components.md#dialog) |
| Work is running | A [busy state or progress](components.md#busy-and-progress) where the result will appear |

### Loading feedback

| Wait | Feedback |
| --- | --- |
| At once | The control shows its pressed or pending state and ignores a second press |
| Under 1 s | No loading indicator |
| 1–3 s | A busy state in place, with a spinner and a verb such as "Exporting" |
| 3–10 s | Determinate progress with the current step |
| Over 10 s | A background operation with progress, elapsed time and Cancel, while the app stays usable |

Reserve space for the spinner and busy verb so the control doesn't move. A placeholder takes the shape of its result. Fixed chrome, such as navigation tabs, never gets a placeholder.

- **FB1 · Rule.** Anything the person must act on stays in a message bar until it is resolved. A toast never carries it alone. *Check:* review every message that asks for action.
- **FB2 · Rule.** Waits follow the loading feedback table. *Check:* time each operation and compare its feedback with the table.
- **FB3 · Rule.** When the subject changes, the previous subject clears before the new one loads. The screen never shows stale content as if it were current. *Check:* switch subjects with a slowed load and capture the frames in between.
- **FB4 · Rule.** A failed load shows an error with its cause and a retry. It never shows an empty state. *Check:* force each loader to fail and confirm an error with an action and no empty-state text.
- **FB5 · Rule.** Two surfaces that show the same state agree at every moment, because they read one source. *Check:* for each state shown in two places, confirm both render from the same value.
- **FB6 · Rule.** Counts and totals come from the complete set, and a partial count says so. A status that comes from polling or a cache shows when it was checked. *Check:* test each count, and read each polled status for its time.
- **FB7 · Rule.** A claim about safety or permission in the interface matches what the code does. *Check:* a test per claim that exercises the behaviour it promises.
- **FB8 · Rule.** Prefer undo to confirmation. A destructive edit runs at once and can be undone. Only an action that can't be undone, or that affects files or access, asks first, with buttons that name the outcome. *Check:* review each destructive command's path to undo or its confirmation.
- **FB9 · Rule.** Long background work shows progress and Cancel in a fixed slot, and the rest of the app stays usable. *Check:* start a long operation and use another control.
- **FB10 · Guideline.** Show a result in place rather than announcing it. A brief mark on the changed item and the new timeline step is enough. *Check:* review each confirmation.

## Empty states

An empty state stands in the place of the thing that is missing.

- **EM1 · Rule.** An empty state says what is missing and offers the one action that fills it, as a button. *Check:* each empty story has a heading, one line and a button.
- **EM2 · Rule.** An empty state never flashes before content loads. While loading, the loading state shows. *Check:* slow the load and confirm no empty state appears before the data arrives.
- **EM3 · Rule.** Every view that shows data designs its loading, empty, error and offline states. Offline includes the agent or host being unreachable. *Check:* the storybook has each state for each data view.

## Selection

- **SE1 · Rule.** A selected thing has one identity wherever it appears: the same name, the corner-bracket mark, the person colour and a count. *Check:* compare the selection's name, mark and count in the viewport, the outliner and the inspector.
- **SE2 · Rule.** The selection stays in sync across every view, and changing it in one view reveals it in the others. *Check:* select in the viewport. The outliner row is visible and selected, and the inspector shows the part.
- **SE3 · Rule.** A selection the agent made carries the agent's diamond and name beside the selection identity. *Check:* make an agent selection and read the chip and inspector header.
- **SE4 · Guideline.** Hover and keyboard focus preview a target with a dashed outline beside the selection, without changing it. *Check:* hover a part and confirm the selection is unchanged.

## Agent presence

The agent works in the same window as the person. Its colour and diamond show what it is doing, and its edits arrive as drafts.

- **AG1 · Rule.** The agent's actions show in the agent colour with the diamond, and its pending edits in the draft colour with hatching and a "Draft" label. *Check:* Required states for the agent and draft cues.
- **AG2 · Rule.** The person's input always wins. A pointer down, wheel or key in the viewport stops an agent camera move on the same frame, and the person's selection replaces the agent's. *Check:* start an agent camera move and press a key. The move stops on that frame.
- **AG3 · Rule.** An agent surface, such as chat or a brief, never covers the selected part or the primary action where there is room beside them, and can always be closed. *Check:* the overlay measurements with each agent surface open.
- **AG4 · Guideline.** In panels, a value changed by the pending draft or by the agent carries a mark in a fixed state column at the row's end. The column keeps its width when empty. *Check:* edit a value through a draft and read its row's state column.
- **AG5 · Rule.** Anything reserved for the person says so, such as "Only you" in its tooltip. *Check:* review the tooltips of person-only controls.

## Inspector

The inspector is a docked panel of sections for the current subject. Its body is a property grid.

**Property grid.** Each section has two columns shared by every row: a label column and a value column, with a fixed state column at the end. Labels are right-aligned in the label column, sit close to their values and have no colon. Values start at the value column. Numbers align to the end of their field with the unit inside it. Fields apply when committed. Top labels are kept for free text and long forms.

- **IN1 · Rule.** Compact properties use the property grid. Every value in a section starts at the same x. *Check:* in each section, the value controls' start edges agree within 1 px.
- **IN2 · Rule.** Side labels align to the end of the label column, one item gap from their values, without a colon. *Check:* each label's end edge equals the column edge minus the item gap, and no label ends in ":".
- **IN3 · Guideline.** The label column has one width per section, about 35–45% of the panel. A long label truncates with an ellipsis and a tooltip. *Check:* the section's grid template and the labels' overflow style.
- **IN4 · Rule.** A field applies its value when committed: on Enter, Tab, blur or the end of a drag. A separate Apply is only for an expensive or batch operation, and sits at the trailing end of its group. *Check:* review each Apply button and the fields it serves.
- **IN5 · Rule.** The inspector keeps one width across stages and tabs. Its splitter sets the width, and the width is remembered. *Check:* measure the inspector in every stage, then resize and restart.
- **IN6 · Rule.** The selection header and tab strip stay pinned while the sections scroll. *Check:* LY3 on the inspector.
- **IN7 · Rule.** High-traffic properties are never behind a collapsed section, and a tab's only section is always open. *Check:* DS5.
- **IN8 · Guideline.** The most-used properties come first. About eight fields show before rarer detail moves into a drill-in page with a back control. *Check:* count the visible fields per section.
- **IN9 · Guideline.** A vector value, such as X, Y and Z, shares one row with short axis labels inside each field. *Check:* review vector values.
- **IN10 · Guideline.** People can find a property by name inside the inspector, and the matching sections open. *Check:* search for a property and confirm its section opens.

## Viewport HUD

The viewport shows the character with its overlays at the edges.

| Zone | Holds |
| --- | --- |
| Top start | Static view information, such as the caption |
| Top end | View controls and orientation |
| Bottom start | Feedback for the current operation |
| Bottom centre | The action deck, transport bar or draft bar |
| Beside the selection | The selection chip and pins |
| Centre | Nothing but the character |

- **VH1 · Rule.** Each overlay keeps to its zone, and the centre of the viewport stays clear. *Check:* except the selection chip and pins, no overlay intersects the central 50% × 60% of the viewport.
- **VH2 · Rule.** The selection chip sits beside the selection's screen bounds, never on the character. Where it can't fit, it docks to the nearest viewport edge. *Check:* the chip covers less than 10% of the character's projected bounds.
- **VH3 · Rule.** Static view information, such as the caption and hints, is flat text with an ink outline or plate and no control edge. *Check:* GR5 and TY14 on each caption and hint.
- **VH4 · Rule.** The viewport shows one hint at a time, on one line at an edge, never over the action deck. *Check:* count visible hints and test their rectangles against the deck.
- **VH5 · Guideline.** One control hides every viewport overlay at once, and another hides every panel so only the viewport shows. Each restores the exact previous state. *Check:* toggle each twice and compare before and after.
- **VH6 · Guideline.** When overlay toggles grow beyond two, one Overlays control opens a popover of checkboxes instead of a row of buttons. *Check:* count overlay toggles in the context bar.
- **VH7 · Guideline.** The camera control names the current view, and reads "Custom" after a free orbit. A small orientation indicator shows the view's axes. *Check:* orbit freely and read the camera control.
- **VH8 · Guideline.** After an operation, its adjustable settings appear in the bottom-start zone until the next operation. *Check:* run an operation and look for its settings there.

## Tools

The active tool decides what a drag in the viewport does.

- **TP1 · Rule.** Tools live in the tool rail as tool buttons, one click each. Panel and view toggles never sit among the tools. *Check:* every control in the tool rail selects a tool.
- **TP2 · Rule.** A tool's options appear in one fixed place that changes with the active tool, never floating over the character. *Check:* activate each tool. Its options appear in the inspector's Tool section.
- **TP3 · Rule.** Single-key tool shortcuts work only while the viewport has focus or the pointer is over it, so typing in a field never changes the tool. *Check:* type a tool's letter in a text field. The tool is unchanged.
- **TP4 · Rule.** Every drag has a non-drag alternative: a field, a menu or keys. A drag shows its grab affordance, lifts the dragged thing, marks valid and invalid targets, and can be undone. *Check:* for each drag, name its alternative and undo it.
- **TP5 · Guideline.** During a modal operation, such as placing, dragging or caging, the status line lists the keys that apply now, such as "Click to attach · Esc to cancel". *Check:* start each modal operation and read the status line.
- **TP6 · Guideline.** Holding a tool's key switches to that tool, and releasing it returns to the previous tool. *Check:* hold a tool key, drag and release.

## Action areas

The action deck holds each stage's moves: the large actions that start or finish a piece of work.

- **AA1 · Rule.** Each stage's moves live in one fixed place that doesn't move when content changes. *Check:* LY12 on the action deck.
- **AA2 · Rule.** A move's options are attached to it, as a separate control beside or below it, never inside its face. *Check:* each options trigger is its own element with its own name.
- **AA3 · Rule.** A generative action shows progress in place, can be cancelled, and lands as a reviewable draft. *Check:* run a generative action longer than 3 s and read its progress, Cancel and draft.
- **AA4 · Rule.** The action deck shows at most three moves, with one primary. *Check:* count the moves and primary faces in each stage.
- **AA5 · Guideline.** Media transport uses toolbar controls, such as play, pause and step, not a move. *Check:* review the transport bar's rungs.
- **AA6 · Guideline.** Ask one question and reveal the options for the answer once it is chosen. A long form of every option at once hides the decision. *Check:* review views that show options before a choice.

## Interaction

- **IA1 · Rule.** Pointer targets are at least 24 × 24 px, and frequent or important targets aim for 32 px. *Check:* Minimum sizes.
- **IA2 · Guideline.** Neighbouring targets have a gap of at least 4 px, and 8 px between unrelated groups. *Check:* measure the smallest gap between interactive rectangles.
- **IA3 · Guideline.** Frequent and primary targets are large and close to where the eye and pointer already are. Destructive targets are smaller and further away. *Check:* review target sizes and distances in each view.
- **IA4 · Rule.** A control that looks enabled responds at once, and acts on the item it shows. *Check:* each storybook control fires within one frame, or shows its pending state.
- **IA5 · Rule.** Changing a setting or moving focus never changes the stage, subject or open panel, unless the control says it will. *Check:* review dropdowns and fields that could navigate.
- **IA6 · Rule.** Navigation names its destination with a trailing arrow, such as **Go to Start →**, and lands there. *Check:* follow each navigation control to its named destination.
- **IA7 · Guideline.** State the person would want back, such as the stage, tab, filters, open sections, panel widths and expanded rows, survives closing and reopening. *Check:* change each, reopen the project and compare.
