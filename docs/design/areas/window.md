# Window and stages

The viewport is the centre of the window, and everything else is arranged by how big a decision it is. A few large moves, such as Shuffle body or Export GLB, sit in one place. Edits follow the selection, and fine detail waits behind a disclosure or the [Everything](everything.md) drawer. Five stages change the emphasis without hiding tools.

## Regions

| Region | Size | Contents | Area |
| --- | --- | --- | --- |
| Header row | 56 px tall | Brand menu, character title, stage rail, Everything, Undo and Redo | [Header](header.md) |
| Context bar | 30 px tall | Subject, display options and panel toggles for the current stage | [Header](header.md) |
| Tool rail | 56 px wide, left | Transform tools and sculpt tools | [Tool rail](tool-rail.md) |
| Viewport | The rest | The character, view controls, selection chip and the action deck, transport bar or draft bar | [Viewport](viewport.md) |
| Inspector | One width in every stage, 320–480 px, right | Selection header, tabs and sections | [Inspector](inspector.md) |
| Console | 60 px tall, bottom | Timeline, presence chip, agent prompt and status line | [Console](console.md) |

On Start, the [launchpad](start.md) replaces the viewport, and the tool rail and inspector are hidden. F6 and Shift+F6 move focus between regions in the order header, tool rail, viewport, inspector and console.

## Stages

| # | Stage | Question it answers | Default view | Bottom of the viewport |
| --- | --- | --- | --- | --- |
| 1 | Start | What am I making? | The launchpad | None |
| 2 | Draft | Is the big shape right? | Clay, body-plan handles | Action deck: Shuffle body (primary, with its options), Generate variation, Add limbs |
| 3 | Refine | Are the parts, surface and clothes right? | Colour, selection chip, outliner when nothing is selected | Action deck: Generate coat (creature) or Generate look… (human), Request artwork… |
| 4 | Test | Does it move and read? | Colour, joints on request | Transport bar: play, clip, scrub, loop and speed, as toolbar controls |
| 5 | Export | Is it ready to ship? | The character with export settings | Action deck: Export GLB (primary) with its preset options, Check file |

### Stages set emphasis, not modes

A stage decides which moves the action deck shows, which inspector tabs open first, which viewport overlays are on by default and when the outliner opens. Every tool still exists in every stage, so:

- **Character work loops.** People jump from a surface pass back to a body shuffle and then to a walk test. Each jump stays cheap.
- **Selection is the stronger signal.** Selecting a part opens the Part tab in any editing stage.
- **The agent has one vocabulary.** It addresses parts, tools and commands that always exist, and never has to change the person's stage.
- **Disclosure, not hiding, controls clutter.** Detail sits in collapsed sections and Everything.

Two stages change the screen itself. Start replaces the viewport with the launchpad. With a character open, Escape or any other stage returns to the character. Export keeps the live character in view, and [Check file](export.md#check-file) opens a player over the viewport area.

### Moving between stages

- Click the stage rail or press Alt+1 to Alt+5.
- Creating a character moves from Start to Draft. Opening a character restores its saved stage, or Refine for a character that has been exported. No other action changes the stage on its own.
- A move run from Everything that belongs to another stage, such as Export GLB from Refine, runs in place.
- The current stage is saved per character.
- The agent marks the stage its last action relates to on the rail, and can suggest a stage in chat. Only the person changes stage.

## Tiers

| Tier | Purpose | Where | Ladder rung | Limit |
| --- | --- | --- | --- | --- |
| 1 · Moves | Start or finish a piece of work: create, shuffle, generate a variation, add limbs, generate a coat or look, request artwork, export, accept a draft | Action deck, launchpad, draft bar | 1 for the one primary, 3 for the others | At most three per stage, with one primary |
| 2 · Edits | Change the selection or the stage's subject | Inspector sections, selection chip, transport bar, view controls | 3 and 4 | About eight visible fields before a disclosure |
| 3 · Detail | Rare or deep parameters | Collapsed sections, menus, workbench dialogs, Everything | 4 and 5 | None, but each has an entry in Everything |

A control's tier follows the decision it represents. Removing a saved outfit or variation asks for confirmation, because it can't be undone. Other destructive edits, such as removing a branch, discarding a draft or clearing markings, use the danger tone and can be undone.

## What is visible when

| Always visible | With its trigger | On request |
| --- | --- | --- |
| Header row and context bar | Selection chip, with any selection | Everything (Ctrl+K) |
| Tool rail, outside Start | Body-plan handles for generated creatures with Select active. Hover in Draft, use Handles in Draft and Refine, or press H with viewport focus in any editing stage. | Outliner, outside Refine (O) |
| Viewport Camera and Focus | Joint overlays and their menu, when Joints (J) is on in Test | Chat drawer (/) |
| Action deck or transport bar | Draft bar and draft ghost, while a draft is pending | Workbench dialogs |
| Inspector header and tabs | Tool section, while a sculpt tool is active | Revision history, from the brand menu or a timeline mark |
| Console | Pins and the agent pointer, while the agent points | Proposal export review, from the draft bar |
| | Camera handoff notice, while the agent holds the camera | Check file (Ctrl+L) |
| | Update message bar, while an update is ready or has failed | Rig comparison window |

## Messages

| Situation | Where it appears |
| --- | --- |
| An update is ready, or failed | A [message bar](header.md#update-message) until it is resolved |
| A long operation runs | A progress strip above the viewport, with its current step |
| An action finished, or a command can't run | The status line in the console |
| The person takes the camera back from the agent | A toast, "You have the camera" |
| The agent's action was refused | A toast naming the agent. The refusal also stays as a mark on the timeline's Agent lane |
| The agent asks to run an action that needs consent | A dialog with Decline and Confirm |
| Unsaved changes when leaving an untitled project | A dialog with Discard at the leading end, then Keep editing and Save |

## Widths

The window's minimum size is 1024 × 700, and the layout is measured at 1024 × 700, 1440 × 900 and 1920 × 1080. The inspector stays docked at every size. As the window narrows, it follows the [collapse order](../design-system.md#responsive-layout): below 1280 px the stage rail drops its stage numbers, long names in the header truncate and the presence chip narrows. The inspector gives way to its minimum width before the viewport shrinks, and at wide sizes the extra space goes to the viewport.
