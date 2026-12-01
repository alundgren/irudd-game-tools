# Console

The console is a 60 px row at the bottom of the window. Its zones stay fixed: the timeline at the start, the prompt row in the middle, and the status line at the end.

## Timeline

The timeline shows the last twelve items in two lanes.

| Lane | Marks |
| --- | --- |
| Edits | Revisions on the character, in order |
| Agent | The agent's actions that don't change the character, such as camera moves, selections and refusals, as hollow diamonds in the agent colour |

Hovering a mark shows its sentence. Selecting an activity or revision opens [revision history](#revision-history). Activities with a saved camera offer **Replay view**. A new edit's mark pulses briefly.

## Revision history

Revision history is a drawer opened from the brand menu or a timeline mark. It lists every revision by what changed, and offers restore and undo. Undo reverts the latest edit regardless of who made it.

## Prompt row

The prompt row holds, from start to end:

- **Agent access**, which opens the [Workshop access](agent.md#workshop-access) popover, where the person sets up clients and pairs agents.
- While an agent is connected, its [entry](agent.md#presence): **›** and the agent's diamond, name and state. Its tooltip names the `/` shortcut. It opens the [chat drawer](agent.md#chat). With no agent connected, it isn't shown.
- **[Hands off](agent.md#hands-off)**, a switch the person owns. It shows while an agent is connected, or while it is on.

Pressing `/`, or **Open agent chat** in Everything, also opens the chat drawer, and Escape returns focus to where it was.

## Status line

The status line reports what just happened, why a command can't run and the revision state, in one sentence each. Selecting a report opens its entry in revision history. A character saved in an older file format opens read-only, and the console offers **Upgrade to edit**, which the agent can also run.
