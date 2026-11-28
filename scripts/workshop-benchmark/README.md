# Workshop agent benchmark

Run this benchmark before changing the workshop MCP tools and after the shared session tools are ready. It catches increases in tool calls or tokens and drops in task completion across the real desktop and MCP server. Run it locally at those gates. `pnpm check` never runs the benchmark.

`--run` starts nine Claude Code sessions. The baseline used 747,913 task input tokens, including cache reads and writes, and 12,769 task output tokens. Claude Code reported about $1.08 at list prices across the task and auxiliary models. Runs consume API or subscription quota. The default setup check and offline revalidation use zero model tokens.

Run these commands from the repository root with the Node major in `package.json` and pnpm.

```powershell
pnpm install --frozen-lockfile
pnpm --filter @irudd/desktop exec install-electron
pnpm --filter @irudd/desktop build
node scripts/workshop-benchmark/run.mjs --setup-only
```

Setup runs two rounds over all three fixtures and makes one real MCP status call per fixture per round. When ready to measure with a signed-in Claude Code installation, run `node scripts/workshop-benchmark/run.mjs --run`. Set `--claude PATH` to an executable or the Windows npm `claude.cmd` shim when using a specific installation.

The runner prints its evidence directory in the OS temporary folder. Keep the raw streams and the capture summary local. Use that directory to audit a completed capture and regenerate the committed report.

```powershell
node scripts/workshop-benchmark/run.mjs --revalidate "PATH-TO-CAPTURE" --out scripts/workshop-benchmark/baseline-results.json
```

Revalidation checks all nine transcript hashes and re-runs the token accounting, scoring and aggregation offline. It uses recorded host and live-window observations for actions outside the transcript. For the original baseline it reconstructs the tail edit and steering outcome from tool receipts and checks them against the capture summary. The output records the capture and scorer fingerprints. The original capture predates harness hashes.

## Baseline results

| Task | Median calls | Median input | Median output | Completed | Criteria met |
| --- | ---: | ---: | ---: | ---: | --- |
| Lengthen tail and show it from the side | 6 | 72,471 | 1,305 | 3/3 | Extended 3/3, side image 3/3 |
| Diagnose and point to the left shoulder gap | 6 | 122,334 | 1,105 | 0/3 | Diagnosis 3/3, live pin 0/3 |
| Apply the selected-part request | 4 | 41,783 | 1,665 | 0/3 | Acknowledged 1/3, renamed 0/3, applied 0/3 |

[Baseline results JSON](baseline-results.json) records the source and desktop build commits, observations, settings, input token breakdown, auxiliary usage and reported cost. Call counts include failed calls. Task tokens come from Claude Code's final usage record and must match the pinned task model's separate accounting.

| Round | Setup | Claude Code | Total wall time |
| --- | ---: | ---: | ---: |
| Cold | 15.8 s | 108.3 s | 125.9 s |
| Warm 1 | 31.6 s | 123.3 s | 165.6 s |
| Warm 2 | 29.5 s | 114.8 s | 159.9 s |

Cold trials launch with a fresh Electron profile. Warm trials reuse that task's profile with a fresh project, pairing and session. The Claude Code phase, including model latency and tool calls, dominates wall time. Total wall time also includes shutdown. The setup-only validation took 16.2 seconds cold and 14.5 seconds warm, with 15.7 and 14.0 seconds spent on setup. Its report records both rounds in `roundTimings`. Build and installation happen outside the timed runs.

## Completion criteria

| Task | Fixture | Harness requirement |
| --- | --- | --- |
| Tail | Frame creature, seed 42, direct edits allowed | An agent edit or accepted proposal increases the tail's `size[2]` by 20% within 0.1 percentage points. A delivered side image shows that revision. Review renders must be at least 1024 × 1024. Live captures use their native size. |
| Shoulder | Figure runner with the left upper arm moved 0.22 units outward | The answer identifies `p-left-upper-arm` and its outward displacement. A pin or highlight targets that part in the workshop. |
| Selected part | Frame creature, seed 17, Neck selected, direct edits allowed | The agent renames the selected part to Guide and the host marks the steering message applied. Acknowledgement is tracked as partial progress. |

The separate drafted-for-review count requires a correct draft shown in the live window. A requested side view must be shown for the tail. A steering draft must also be linked to the request. The baseline did not expose the selection, live pins or live highlights.

## Compare a new toolset

[Shared-session comparison](shared-session.md) records the comparison against the baseline above.

Build the comparison desktop and run `node scripts/workshop-benchmark/run.mjs --setup-only --adapter PATH`. Use `--run --adapter PATH` for the nine measured trials. The harness pins the model, effort, turn budget, task prompts and render settings. It requires the baseline Claude Code version for an adapter run. Use `--allow-version-drift` to record an explicit version difference.

The baseline used `--window hidden`, the default. The comparison must use the same visibility. For a visible-window comparison, rerun both toolsets with `--window visible` and supply the new baseline report with `--baseline FILE`.

Use [baseline.mjs](baseline.mjs) as the adapter example. An adapter module default-exports an object with an `id` and these hooks. Hooks may return a value or a promise.

| Hook | Arguments and return value |
| --- | --- |
| `mcp(context)` | Receives `{ root, register, credentialFile, stateDir }` and returns a stdio server configuration `{ command: string, args: string[], env?: Record<string, string> }`. |
| `prepareView(context)` | Receives `{ page, selected, task, documentId }`. Open the fixture and select the supplied part in the human's window when present. |
| `verifyPreflight(context)` | Optional. Receives `{ status, task, fixture, call }`. Validate the prepared fixture using the MCP structured result. Return metadata for the trial. |
| `probePin(context)` | Optional. Receives `{ task, ready, call }`. Run a real pin check during shoulder setup with `--setup-only --probe-pin`. |
| `observe(context)` | Receives `{ task, trace, fixture, host }` after the agent session. Return observations in `{ images?, pins? }`. A delivered image has `{ documentId, revision, view, width, height, software }` with pixel dimensions and a boolean software-renderer flag. A live pin has `{ documentId, partId }`. The harness applies the completion criteria. |
| `observeTranscript(context)` | Optional. Receives `{ task, trace, run }` during capture and offline revalidation. Return transcript-derived observations to merge with the live observations before scoring. |
| `steeringRoute(context)` | Optional. Receives `{ human, paired, page, task, documentId, agentId }` and returns a host recipient route. The default is the local Claude Code inbox. The route is recorded with each steering trial. |

Set `preflightTool` for a different no-argument MCP status tool, `readySelector` for a different ready marker, or `rendererUrlSuffix` for a different editor URL suffix. Revalidate a custom capture with the same `--adapter PATH`.
