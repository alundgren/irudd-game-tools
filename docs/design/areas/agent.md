# Agent

The agent works in the same window as the person. Its colour and mark show what it is doing, and its edits change the open character directly. History and Undo are the review. It can use every control the person can, so nothing in the window is hidden from it.

## Identity

| | Colour | Mark | Label |
| --- | --- | --- | --- |
| The person | Person | Circle | "You", or "Your selection" on the selection |
| The agent | Agent | Diamond | The agent's name |

In chat, the person's messages align to the end with an end edge in the person colour, and the agent's align to the start with a start edge in the agent colour.

## Presence

While an agent is connected, its entry sits in the [console](console.md#prompt-row) prompt row. It shows the agent's diamond, name and state: ready, looking, pointing, editing or waiting. Its presence is the connection signal, so with no agent connected the entry isn't shown. The pulse shows only while the agent is working, and it becomes a static ring under reduced motion. Its accessible name is "Chat with ‹agent›", and it opens the [chat drawer](#chat), like `/` and **Open agent chat** in Everything.

## Workshop access

**Agent access** in the console prompt row opens the **Workshop access** popover. It uses the [agent connection terms](../writing.md#agent-connection) and reads its states from the same source as the [agent entry](#presence), so the two always agree. Its groups are:

- **Clients.** Each client's setup state, with **Set up ‹client›** or **Remove setup**, and **Restore installed launcher** when the workshop runs from a source checkout.
- **Paired agents.** For each agent: its state, its conversation, **Choose conversation…** and **Test delivery**, and **Disconnect ‹agent›** while it is connected. **Unpair** sits last, in the danger tone, and asks first because the agent must pair again. With no paired agent, the group reads **Connect an agent to share this workshop.**
- **Other agents**, a disclosure with **Pair an agent…** for another client.

After setting up a client, the person starts a fresh agent session and asks it to use Irudd Workshop. [Connect agents to the workshop](../../workshop-clients.md) has the details.

## Hands off

**Hands off** is a switch beside the agent entry. It shows while an agent is connected, and stays while it is on. Its tooltip reads "While on, agents can look but not change anything". Only the person can turn it on or off. Agents can't see or press it.

While Hands off is on, agents can still read the workshop, capture the view, send and receive steering and read artwork briefs. They can't change anything: acts, edits, new characters and artwork replies are refused. An act in progress is cancelled, and the edits it has already committed stay.

With Hands off off, the person's own input never interrupts an agent. Both can work at once.

## What the agent can do

| Level | The agent can | It shows as | The person |
| --- | --- | --- | --- |
| Look and point | Turn the camera, select, highlight, pin notes, read the selection, tool and camera, and capture the viewport | The agent colour: pointer, highlight, pins and Agent lane marks | Keeps working alongside it |
| Edit | Change geometry, surface, garments, pose or artwork through the same controls, and create characters | The edited parts flash, and a diamond appears in the timeline's Edits lane | Undoes any edit, or turns on Hands off |
| Decide | Undo, restore, pair agents, change stage, open characters and start file commands, when the person asks | The agent colour in History and the console | Answers native file choosers, and can undo any decision |

While connected, the agent always sees the live window. There is no sharing switch. A character edit the agent makes through a control commits directly and is recorded as the agent's, never the person's. When an agent creates a character, the window opens it. An agent pressing **Create** on Start creates a character exactly as the person's press does. When an agent action needs consent, a dialog asks the person to Decline or Confirm.

## Pointer and pins

- **The pointer** is an arrow in the agent colour with a tag such as "‹agent› · wing span". It follows the part, not the screen.
- **Pins** are numbered markers in the agent colour, anchored to a part and a local point, so they follow motion and camera changes. Each pin's card links to the chat message that made it and offers Reply, Mark location and Dismiss. Pins last for the session and aren't saved with the character.
- **Rail and outliner marks**: a diamond on the stage rail shows the stage of the agent's last action, and one in the outliner shows the part it is looking at.

## Chat

The chat drawer opens up from the console prompt over the end of the viewport and closes with Escape. It fits beside the inspector, clear of the floating viewport controls, and above the action deck. It holds the conversation, a steering field with an **About this character** switch that applies when the message is sent, **Send to ‹agent›** and, without an agent, **Pair an agent…**. Agent actions appear inline as mono log lines, such as "turned camera → Side". References to pins, locked parts and revisions are chips that highlight their target on hover.

Each message the person sends shows its status: delivered, acknowledged or applied. An applied message names its revision, such as **Applied in revision 12**.

## Reviewing edits

An agent's edit lands like the person's own. The edited parts flash, a diamond in the agent colour appears in the timeline's Edits lane, and [revision history](console.md#revision-history) lists the edit with the agent as its author. Undo reverts the latest edit, whoever made it.

Settings the agent changes in the window, such as the selected tailored layer, a form value or a workbench option, stay as it left them, just as the person's do. The next act, or the person, carries on from there.

After **Generate coat** or **Try new look** in Refine, hold B to see the character before the change.

## Artwork requests

**Request artwork…** opens the brief composer from the Refine deck. Its Artwork field picks the kind: repaint the region, redesign the part, fit an open or closed garment over it, revise the portrait or fit a clean scalp on a calibrated head, or design a whole character. The selection chip also offers a painted edit for the selected part.

It opens a brief composer in the chat drawer with the selected regions, pictures, measured views and draw. The chat hint says that replies apply to the character and that Undo reverts them. The agent's reply applies to the character as one edit, with its credit and licence recorded, and its status reads **applied**. A reply applies only while its character is open in the window and Hands off is off. Without a paired agent, the composer's ⋯ menu saves the brief to a file and later imports the finished artwork, which applies the same way. [Artwork](../../artwork.md) describes the brief and reply.
