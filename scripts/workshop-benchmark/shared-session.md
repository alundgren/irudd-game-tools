# Shared-session agent cost comparison

Run this local benchmark when changing the workshop agent tools, live viewport actions, or steering. It measures the cost and completion of three fixed tasks through Claude Code, the desktop window and the real MCP server. Run it at the integration gate, outside the usual edit loop. The results are informational.

Use the installation and build steps in the [benchmark guide](README.md). From the repository root, verify the registered window and fixture setup before starting the nine paid sessions.

```powershell
$sessionAdapter = 'scripts/workshop-benchmark/shared-session.mjs'
node scripts/workshop-benchmark/run.mjs --setup-only --adapter $sessionAdapter
node scripts/workshop-benchmark/run.mjs --run --adapter $sessionAdapter
node scripts/workshop-benchmark/run.mjs --revalidate 'PATH-TO-CAPTURE' --adapter $sessionAdapter
```

The runner prints the OS temporary directory containing the transcripts and `results.json`. Revalidation reads those files offline and writes `revalidated-results.json` beside them. The setup check and revalidation consume zero model tokens.

The adapter opens the fixture in Draft and selects Neck in the outliner for the selected-part trial. Before Claude Code starts, it verifies the window stamp, selection and steering message through the session tools and checks that the live viewport uses the same renderer as the review worker. Claude Code gets the branch's full workshop MCP toolset. It can choose either a live capture or a review render for the tail. The shared scorer requires delivery at the edited revision and at least 1,024 pixels in both dimensions. A pin is verified from the returned live state or a completed viewport pin step. The selected-part task requires an agent edit and a steering acknowledgement marked applied by the host.

## Results

Both configurations ran on the same Windows PC with hardware WebGL 2 on an RTX 5070 Ti. The baseline measured main at `5666d31`. The comparison measured the built desktop and MCP source at `b6d8477`. Both used hidden Electron windows, Claude Code `2.1.332`, `claude-sonnet-4-6` at low effort, the same prompts and fixed fixtures, and a 12-turn budget. Review renders used the same prompt settings. Live captures used the workshop's viewport and its built-in capture size, with scene-only capture in the hidden window.

| Task | Baseline calls | Session calls | Baseline input | Session input | Baseline output | Session output | Baseline completed | Session completed |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Tail | 6 | 8 | 72,471 | 226,634 | 1,305 | 1,306 | 3/3 | 1/3 |
| Shoulder | 6 | 10 | 122,334 | 390,323 | 1,105 | 2,690 | 0/3 | 0/3 |
| Selected part | 4 | 8 | 41,783 | 184,021 | 1,665 | 1,196 | 0/3 | 0/3 |

Calls and tokens are medians across three trials per task. Input includes cache reads and writes. Per-trial results and transcript hashes are in the [baseline results](baseline-results.json) and [shared-session results](shared-session-results.json).

| Three-task round | Baseline setup / model / total | Session setup / model / total |
| --- | ---: | ---: |
| Cold | 15.8 / 108.3 / 125.9 s | 48.5 / 121.3 / 170.4 s |
| Warm 1 | 31.6 / 123.3 / 165.6 s | 45.2 / 109.9 / 155.7 s |
| Warm 2 | 29.5 / 114.8 / 159.9 s | 45.3 / 111.2 / 157.8 s |

Cold starts use a fresh Electron profile per task. Warm starts reuse each task's profile with a fresh project, pairing and Claude Code session. Total includes shutdown and excludes installation and build. The two setup-only rounds took 49.0 and 52.5 seconds. The nine measured sessions used 2,481,885 task input tokens and 15,237 task output tokens. Claude Code reported $1.85 at list prices including auxiliary usage, compared with $1.08 for the recorded baseline. No paid smoke runs or baseline reruns were needed.

## What happened

- **Tail.** All three trials turned the live camera to the side. One trial committed the 20% increase and delivered a 1,024 × 1,024 review image at that revision. Two trials showed draft ghosts, and one of those also returned a review image of the unchanged head.
- **Shoulder.** Two trials correctly described the 0.22-unit displacement and highlighted the left upper arm. The unchanged scorer credited one diagnosis because it requires the part and outward displacement in the same clause. All three pin attempts supplied coordinates where the viewport action expects a part ID. A separate zero-token probe created the pin through MCP and read it back in both cold and warm profiles. All three full-document reads hit Claude Code's tool-output limit. One trial exhausted its turn budget. The recorded baseline scored three diagnoses and zero pins.
- **Selected part.** All three trials read the Neck selection, acknowledged the request and showed a rename draft. Each initially tried to show the draft before creating it and got a missing-draft error. The host recorded all three messages as proposed. The baseline acknowledged one message, and neither configuration committed a rename or marked the request applied.
