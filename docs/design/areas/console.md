# Console

The console is a 60 px row at the bottom of the window. Its zones stay fixed: the timeline at the start, the [presence chip](agent.md#presence) and the agent prompt in the middle, and the status line at the end.

## Timeline

The timeline shows the last twelve items in two lanes.

| Lane | Marks |
| --- | --- |
| Edits | Revisions: circles in the person colour for the person's, diamonds in the agent colour for agent revisions the person accepted, and a hatched block in the draft colour for the pending draft |
| Agent | The agent's actions that don't change the character, such as camera moves, selections and refusals, as hollow diamonds in the agent colour |

Hovering a mark shows its sentence. Selecting an activity or revision opens [revision history](#revision-history). Activities with a saved camera offer **Replay view**.

## Revision history

Revision history is a drawer opened from the brand menu or a timeline mark. It lists every revision with its author, filters by Everyone, You or Agents, and offers restore and undo. Restoring is the person's only.

## Agent prompt

The prompt is a button that reads **Ask ‹agent›…** with a paired agent, or **Open agent chat** without one. Clicking it or pressing `/` opens the [chat drawer](agent.md#chat), and Escape returns focus to where it was.

## Status line

The status line reports what just happened, why a command can't run and the revision state, in one sentence each. Selecting a report opens its entry in revision history. A character saved in an older file format opens read-only, and the console offers **Upgrade to edit**, which is the person's only.
