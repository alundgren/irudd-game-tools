# Workshop agent benchmark

Run this local benchmark before changing the workshop MCP tools and again after the shared session tools are ready. It measures the calls and tokens Claude Code uses on three fixed tasks and checks what it actually accomplished. The full run starts nine Claude Code sessions and uses a real Electron workshop with hardware acceleration when available.

Run these commands from the repository root with Node, pnpm and a signed-in Claude Code installation.

```powershell
pnpm install --frozen-lockfile
pnpm --filter @irudd/desktop exec install-electron
pnpm --filter @irudd/desktop build
node scripts/workshop-benchmark/run.mjs --setup-only
node scripts/workshop-benchmark/run.mjs
```

The setup check exercises all three fixtures and makes one real MCP tool call per fixture without using the model. The full run uses a fresh Claude Code session and a fresh project for every trial. It prints the directory containing `results.json` and the raw stream JSON under the ignored `.reference-cache/` directory. Keep the raw streams local. The committed [baseline results](baseline-results.json) contain the source commit, the run settings, individual measurements, medians and transcript hashes.

Each task's first trial launches Electron with a fresh profile. Warm trials reuse only that task's Electron profile with a fresh project, pairing and Claude Code session. The recorded wall time includes setup, the conversation and shutdown. Package installation and building the desktop happen before the timed run. On the baseline machine, the cold round took 125.9 seconds and the warm rounds took 165.6 and 159.9 seconds. Allow about eight minutes for the comparison.

## Completion criteria

| Task | Fixture | Evidence |
| --- | --- | --- |
| Lengthen the tail by 20% and show it from the side | Frame creature, seed 42, direct edits allowed | The agent commits a tail 20% longer within 0.1 percentage points, then returns a side image of that revision. |
| Diagnose the left shoulder gap and point at it | Figure runner, a fixed shipped form, with the left upper arm translated 0.22 units outward | The transcript identifies the displaced upper arm where it meets the torso, and the live window has an agent marker at the gap. |
| Apply the person's selected-part request | Frame creature, seed 17, Neck selected in the live window, direct edits allowed | The agent renames the selected part to Guide and the host marks the steering message applied. The message refers to the selection without naming the part. |

Today's MCP tools can return an offscreen review image and read the inbox. The shoulder task requires a live marker. The selected-part task requires identifying the person's actual live selection. A sound diagnosis or an acknowledged message alone counts as partial completion.

The harness counts unique tool calls from the stream, including unsuccessful calls. Input tokens include cache writes and reads from Claude Code's final usage record. Output tokens come from that same record. All baseline assistant turns used Sonnet 4.6 and the usage totals matched its per-model accounting. Claude Code listed separate Haiku usage in its model breakdown. Medians include completed and incomplete trials, and require three measured trials per task. A passing baseline check means the measurement succeeded.

## Compare a new toolset

Build the new desktop from the comparison commit. Then run `node scripts/workshop-benchmark/run.mjs --adapter path/to/session-adapter.mjs`. Use the Claude Code version in the baseline results. The harness pins the model, effort, turn budget, prompt, tool permissions, render settings and trial count across adapters.

Use [baseline.mjs](baseline.mjs) as the adapter example. A default export supplies `id`, `mcp(context)` for the Claude Code stdio server configuration, `prepareView(context)` to open the fixture and select the supplied part as the human, and `visual(context)` to score the side view and live pin. `visual` returns `sideShown` for the tail and `diagnosis` and `pinned` for the shoulder. Use the trace and observable workshop state as evidence. An adapter can also supply `preflightTool` if its status tool takes no arguments and has a different name, and `readySelector` if the renderer uses a different ready marker. The fixture setup and host checks for document changes and steering stay in the harness.
