# Viewport

The viewport shows the live character and keeps its overlays to the edges, so the character stays clear. Tool options live in the [inspector](inspector.md#tool-section), never over the character.

## View controls

The top of the viewport holds a caption at the start and the view controls at the end:

- **Caption**: the character name and the stage, such as **Slatewing › Draft**, as static text.
- **Camera** is a menu button that names the current view, or Custom after a free orbit. Its menu lists Front, Side, Back, Three-quarter and Portrait as choices on keys 1–5, with a check on the current view. Help for orbit, pan and zoom is in its tooltip. Portrait is a head-and-shoulders view.
- **Focus** (F) frames the selection, or the whole character with nothing selected. While a draft is pending, Focus moves into the Camera menu to leave room for the draft bar.

Shading, Handles and Joints are in the [context bar](header.md#context-bar).

The untouched default camera refits the character whenever the visible viewport area changes in width or height, including when the action deck expands.

## Selection

The selection has one identity everywhere: the name and kind, such as **body · Part**, a count such as "1 selected", the corner-bracket selection mark and the person colour. The viewport outline, the selection chip and the inspector's [selection header](inspector.md#selection-header) all use it.

- **The outline** is a dashed stroke in the person colour with a hard ink shadow. The two colours give the outline at least 3:1 contrast against the character and background. An agent highlight uses a solid stroke in the agent colour.
- **The selection chip** sits beside the part's screen bounds and moves away from the agent's pins. It shows the name, kind and count with the corner-bracket mark. When the agent picked the part, its diamond and "‹agent› selected" appear beside that identity. In Refine the chip has a **Nudge** button and a **Keep shape** toggle button (L).
- **The part menu** opens from the chip's ⋯ button or Shift+F10. Its groups are: Add a part…, Graft… and Pin selection; Seat or Release, and Shuffle selected region; and last, Remove branch (Delete). Add a part… opens a popover for the shape and its options. The [outliner](tool-rail.md#outliner) opens the same actions with Shift+F10 or a context click.

Hovering over a part in Refine or focusing its outliner row with the keyboard shows a dashed preview alongside the selection. Whole-body operations show a tooltip instead of outlining every part. A successful edit briefly marks the affected parts and the new timeline step.

## Bottom of the viewport

One of three bars sits at the bottom centre, never more than one:

| Bar | When |
| --- | --- |
| [Draft bar](agent.md#draft-bar) | While a draft is pending. It replaces the deck and can't be collapsed by accident |
| Transport bar | In Test: Play or pause (Space), clip, scrub, loop, speed and step a frame (`,` and `.`) |
| Action deck | Otherwise: the stage's moves, at most three with one primary |

The action deck gives the next available move primary emphasis and shows an enabling step under a blocked move. The options control beneath Shuffle body names its scope and strength, and the one beneath Export GLB names its preset. Generate look… opens a popover with the look direction and **Generate look**. The transport bar's controls are toolbar controls. The stage moves are listed in [stages](window.md#stages).

## Handles

Generated creatures have handles on the spine frame and limb sockets. With Select active, hovering the body or opening Body plan in Draft shows them. Use Handles in the context bar in Draft and Refine, or press H with viewport focus in any editing stage.

- Girth handles and limb-socket handles have distinct shapes, so they differ without colour. Dragging previews live, and Escape cancels a drag.
- Tab enters the handle set, Alt+Left and Alt+Right move between handles, and arrow keys nudge the focused handle, with Shift for larger steps.
- When handles face the camera edge-on, a hint says "Turn the view to see the body from its side".

## Joints

In Test, the Joints control starts off. Turned on, it follows the rig.

- Moving across the character or the joint menu previews a joint. A hover preview leaves the selected surface tint in place.
- Picking a joint shows its name, pivot, affected surface and rotation rings sized to the bone, with a hint such as "Drag a ring to rotate".
- The joint menu groups joints by body area. The Parent and Child buttons, or `[` and `]`, step to the parent or child. Shift with a bracket steps to a sibling.
- W guides the wrist and T guides a limb tip, with a target handle in the viewport.
- Playback hides the posing overlays, and pausing restores the selection.

## Placing parts

In Refine, Add part previews the chosen shape on the selected surface. A contact ring and tick show its origin and direction. Off the part, the preview snaps to the nearest surface facing the camera. The status line reads "Click to attach · Esc to cancel". Click to attach or press Escape to cancel. From the keyboard or the agent, Add part uses the selected surface point nearest the view centre. With nothing selected, it uses the character's main part.

## Hints

The viewport shows one short hint at a time, at its edge:

- In Refine with nothing selected: choose a part in the viewport or outliner.
- In Refine after an edit: "Hold B to see before".
- While the agent holds the camera: "Move or press any key to take it back".

## Camera and the agent

The agent can turn the camera, select, highlight and point. The person's input always wins. A pointer down, wheel or key in the viewport stops an agent camera move on the same frame, and the person's selection replaces the agent's. A toast says "You have the camera", and the agent waits until the person has been idle for at least 1.5 seconds before it points again. Camera moves use the camera timing, and reduced motion turns them into a short crossfade.

## Capture

A viewport capture shows what the person sees: the scene, any draft ghost and the overlays such as the selection chip, agent pointer and pins. A dialog, menu or backdrop over the viewport gives a labelled scene-only capture. Captures keep the viewport's aspect ratio and cap the long edge at 1568 pixels.
