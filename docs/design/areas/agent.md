# Agent

The agent works in the same window as the person. Its colour and mark show what it is doing, and its edits arrive as drafts the person accepts or discards. Anything reserved for the person is invisible to it.

## Identity

| | Colour | Mark | Label |
| --- | --- | --- | --- |
| The person | Person | Circle | "You", or "Your selection" on the selection |
| The agent | Agent | Diamond | The agent's name |
| A draft | Draft | Hatching | "Draft" |

In chat, the person's messages align to the end with an end edge in the person colour, and the agent's align to the start with a start edge in the agent colour.

## Presence

The presence chip sits in the [console](console.md). It shows **No agent connected**, or the agent's diamond, name and state: ready, looking, pointing, drafting, waiting for you or offline. The pulse shows only while the agent is working, and it becomes a static ring under reduced motion.

The chip opens the **Workshop access** popover, which is the person's only. It uses the [agent connection terms](../writing.md#agent-connection) and reads its states from the same source as the chip, so the two always agree. Its groups are:

- **Clients.** Each client's setup state, with **Set up ‹client›** or **Remove setup**, and **Restore installed launcher** when the workshop runs from a source checkout.
- **Agent edits need your approval**, a switch.
- **Paired agents.** For each agent: its state, its conversation, **Choose conversation…** and **Test delivery**, and **Disconnect ‹agent›** while it is connected. **Unpair** sits last, in the danger tone, and asks first because the agent must pair again.
- **Other agents**, a disclosure with **Pair an agent…** for another client.

After setting up a client, the person starts a fresh agent session and asks it to use Irudd Workshop. [Connect agents to the workshop](../../workshop-clients.md) has the details.

## What the agent can do

| Level | The agent can | It shows as | The person |
| --- | --- | --- | --- |
| Look and point | Turn the camera, select, highlight, pin notes, read the selection, tool, camera and preview, and capture the viewport | The agent colour: pointer, highlight, pins, Agent lane marks and the camera notice | Takes over with any input |
| Draft | Propose geometry, surface, garment, pose or artwork changes | The draft colour with hatching: ghost, draft bar, changed values in the inspector and a timeline block | Accepts, adjusts or discards |
| Person only | Nothing. Accept, agent policy, pairing, files, file pickers, refinement files, offline briefs, removing a saved alternate, and Undo and Redo aren't in the agent's view | Tooltips say "Only you" | Uses them as if no agent were paired |

While connected, the agent always sees the live window. There is no sharing switch. A character edit the agent makes through a control becomes its draft, never the person's edit. When an agent action needs consent, a dialog asks the person to Decline or Confirm.

## Pointer and pins

- **The pointer** is an arrow in the agent colour with a tag such as "‹agent› · proposed span". It follows the part, not the screen.
- **Pins** are numbered markers in the agent colour, anchored to a part and a local point, so they follow motion and camera changes. Each pin's card links to the chat message that made it and offers Reply, Mark location and Dismiss. Pins last for the session and aren't saved with the character.
- **Rail and outliner marks**: a diamond on the stage rail shows the stage of the agent's last action, and one in the outliner shows the part it is looking at.

## Chat

The chat drawer opens from the console prompt over the end of the viewport and closes with Escape. It fits beside the inspector, clear of the floating viewport controls, and above the action deck or draft bar. It holds the conversation, a steering field with an **About this character** checkbox that applies when the message is sent, **Send to ‹agent›** and, without an agent, **Pair an agent…**. Agent actions appear inline as mono log lines, such as "turned camera → Side". References to pins, drafts, locked parts and revisions are chips that highlight their target on hover.

## Drafts

A draft arrives as a hatched ghost over the current shape. The draft bar replaces the action deck, and the inspector lists the changes. There is only one pending draft and one ghost at a time, and a new draft replaces the pending one.

### Draft bar

The draft bar names the author and version, such as **Draft · version 2 from ‹agent›**, with a one-line summary. Its action group reads, from the start: Draft options, Discard draft, Adjust draft and Accept draft at the trailing end.

| Action | Rung | Does |
| --- | --- | --- |
| **Accept draft** | Primary | Records one History revision, attributed to the agent and accepted by the person. Person only |
| **Adjust draft** | Secondary | Opens chat with the draft attached. A refined reply replaces the draft |
| **Discard draft** | Tertiary, danger | Removes the draft, checking the displayed version |
| **Draft options ⋯** | Menu | Preview, Compare side by side, Inspect game export, Show previous or latest proposal, Restore this proposal, Keep as alternate, Export refinement and Import refinement |

The bar can't be collapsed by accident. Hold B anywhere outside a text field to compare with the current shape. If a draft changes a part locked with Keep shape, or touches hidden parts, the bar says so in the danger tone with a "×" icon, and Accept asks for a second confirmation.

- **Keep as alternate** saves the draft to [Variations and alternates](start.md#variations-and-alternates) and returns to the original character.
- **Replaced proposals** in the same refinement chain stay read-only in the ⋯ menu. Show previous proposal previews one in place of the pending ghost, and Restore this proposal makes it pending again.
- **Inspect game export** opens [proposal export review](export.md#proposal-export-review).
- **Refinement requests** carry the draft's measured differences and paired views when **Include export differences** is on, so the agent sees what changed in the game mesh.

### Previewing and waiting

**Preview** holds a version in view. While the person previews or compares, an incoming agent draft waits, and a notice offers **Show ‹agent›'s draft**. Releasing B or choosing the notice shows it. Until then, the inspector lists the changes of the version on screen.

## Artwork requests

**Request artwork…** opens the brief composer from the Refine deck. Its Artwork field picks the kind: repaint the region, redesign the part, fit an open or closed garment over it, revise the portrait or fit a clean scalp on a calibrated head, or design a whole character. The selection chip also offers a painted edit for the selected part.

It opens a brief composer in the chat drawer with the selected regions, pictures, measured views and draw. The reply arrives as a draft with its credit and licence fields. Without a paired agent, the composer's ⋯ menu saves the brief to a file and later imports the finished artwork as a draft. [Artwork](../../artwork.md) describes the brief and reply.
