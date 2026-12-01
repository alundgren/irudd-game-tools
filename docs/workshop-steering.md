# Steering a connected agent

Open your character in the workshop. Ask Claude Code or Codex to read the
workshop from its session. Once it connects, its name and state appear in the
console: ready, looking, pointing, editing or waiting. Choose its name or press
`/` to open agent chat, choose the recipient and send a message. Its camera
moves, pins and edits appear alongside your character.
[Connect an agent](workshop-clients.md#connect-an-agent)

Ask the agent to wait for your next message when it finishes. Codex can
receive it while it is waiting in a tool call. Claude Code can also listen
between turns. You and the agent can work at the same time. Its edits change
the character directly: the edited parts flash and a mark appears in the
console timeline. Press Undo to revert an edit. Turn on **Hands off** beside
the agent's name to stop it changing anything. It can still read the
workshop and answer you. [Agent setup and waiting](workshop-clients.md#work-in-the-live-workshop)

Each message you send shows whether it was delivered, acknowledged or
applied. An applied message names the revision, such as **Applied in
revision 12**.

## Use the inbox for a separately paired recipient

Use the inbox when sending an artwork brief or routing a request to a
manually paired agent. Have the agent connect first, then bind its inbox from
**Agent access** in the console. For a named route you can reuse from a shell,
run these commands from the project.

```sh
irudd route artist --inbox agent
irudd send artist "Widen the shoulders" --doc doc-character
```

An inbox request remains available until the agent reads and acknowledges it.
The agent's edits appear in revision history, where you can undo them. If the
Claude session uses the workshop MCP channel, run `irudd recipients` to find
its live instance, then use `irudd route artist --claude-channel <instance>`
for notifications on that connection.
