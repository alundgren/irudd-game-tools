# Steering a connected agent

Open your character in the workshop. Ask Claude Code or Codex to read the
workshop from its session. Open **Agent chat** from the console, choose the
recipient and send a message. The presence chip shows whether the agent is
ready, looking, drafting or waiting. Its camera moves, pins and draft activity
appear alongside your character. [Connect an agent](workshop-clients.md#connect-an-agent)

Ask the agent to wait for your next message when it finishes. Codex can
receive it while it is waiting in a tool call. Claude Code can also listen
between turns. Click, type or move the camera to take control. Hold **B** to
compare a draft with your current character. Use the draft bar to accept it,
ask for an adjustment or discard it. [Agent setup and waiting](workshop-clients.md#work-in-the-live-workshop)

## Use the inbox for a separately paired recipient

Use the inbox when sending an artwork brief or routing a request to a
manually paired agent. Have the agent connect first, then bind its inbox from
the workshop presence menu. For a named route you can reuse from a shell,
run these commands from the project.

```sh
irudd route artist --inbox agent
irudd send artist "Widen the shoulders" --doc doc-character
```

An inbox request remains available until the agent reads and acknowledges it.
Review any resulting draft before accepting it. If the Claude session uses
the workshop MCP channel, run `irudd recipients` to find its live instance,
then use `irudd route artist --claude-channel <instance>` for notifications
on that connection.
