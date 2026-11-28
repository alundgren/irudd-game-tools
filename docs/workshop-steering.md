# Steering a connected agent

Ask Claude Code or Codex to read the workshop from its own session to connect it. Open **Agent chat** from the console, select the recipient, and send a message. When the agent is waiting, the message arrives through the shared session. Its presence, camera moves, pins and draft activity appear in the window. [Connect an agent](workshop-clients.md#connect-an-agent)

After reading the shared window, the agent waits with its latest cursor. Codex receives messages while `session_wait` is active. Claude Code can also run `irudd session wait <cursor> --credential <file>` in a background shell between turns. A person can click, type or move the camera to take over. Hold **B** to compare a draft against the current character, then accept, adjust or discard it from the draft bar.

For a manually paired agent, call `workshop_status` from its session and bind its inbox in the workshop presence menu. The same commands in the CLI are:

```sh
irudd route artist --inbox agent
irudd send artist "Widen the shoulders" --doc doc-character
```

The host requires the paired agent to be connected when you send a message or an artwork brief. The agent reads its inbox, acknowledges the request and links its edit or proposal. A proposal takes effect when you accept it.

The agent can use `session_read` to find the selection and part IDs in
`state.parts`. It reads the current edit policy and revision with
`read_document`, adding `partId` if it needs the sculpt or mesh details for
one part. When review is required it uses `propose_change` and shows the
proposal with `Viewport.showDraft`. Live form actions return labelled steps
and a `draftId` when they make a draft. After it reports the request with
`report_applied`, it can wait again with the latest cursor.

For a Claude session already running with the workshop MCP channel, `irudd recipients` lists its live channel instance. Bind it with `irudd route artist --claude-channel <instance>` to receive notifications on that connection.
