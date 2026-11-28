# Shared-session agent cost comparison

Run this local benchmark when changing the workshop agent tools, live viewport actions, or steering. It measures the cost and completion of three fixed tasks through Claude Code, the desktop window and the real MCP server. Run it at the integration gate, outside the usual edit loop. The results are informational.

Use the installation and build steps in the [benchmark guide](README.md). From the repository root, verify the registered window and fixture setup before starting the nine paid sessions.

```powershell
$sessionAdapter = 'scripts/workshop-benchmark/shared-session.mjs'
vp node scripts/workshop-benchmark/run.mjs --setup-only --probe-pin --adapter $sessionAdapter
vp node scripts/workshop-benchmark/run.mjs --run --adapter $sessionAdapter
vp node scripts/workshop-benchmark/run.mjs --revalidate 'PATH-TO-CAPTURE' --adapter $sessionAdapter
```

The runner prints the OS temporary directory containing the transcripts and `results.json`. Revalidation reads those files offline and writes `revalidated-results.json` beside them. The setup check and revalidation consume zero model tokens.

The adapter opens the fixture in Draft and selects Neck in the outliner for the selected-part trial. Before Claude Code starts, it waits for idle control and the end of the quiet period. It records those conditions, the window stamp and the tool catalog size per trial. It verifies the selection and steering message through MCP and confirms that the viewport and review worker use the same renderer. The optional pin probe places a pin in the shoulder fixture, checks the returned step text and reads the pin back through MCP. The first setup attempt in the original comparison timed out because the adapter expected the outliner to be open by default. The recorded original timings use the successful setup after that fix.

## Results

Claude Code reported **$1.08 baseline, $1.85 first session, and $0.77 fixed session** at list prices across nine trials each, including auxiliary usage. The fixed run used 64 fresh input tokens, 74,954 cache-write input tokens, 574,599 cache-read input tokens and 9,790 output tokens on the task model. One free setup check ran before the fixed comparison. The two previous captures were re-scored offline with the same scorer as the fixed run.

All three configurations used the same Windows PC with hardware WebGL 2 on an RTX 5070 Ti, hidden Electron windows, Claude Code `2.1.332`, `claude-sonnet-4-6` at low effort, and the same fixed prompts, starters, seeds and 12-turn budget. The measured commits were `5666d31` for the baseline, `b6d8477` for the first session and `630e86b` for the fixed session.

| Task | Configuration | Completed | Drafted | Calls | Fresh input | Cache write | Cache read | Output | USD |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Tail | Baseline | 3/3 | 0/3 | 6 | 8 | 10,716 | 61,728 | 1,305 | $0.106 |
| Tail | First session | 1/3 | 2/3 | 8 | 10 | 12,202 | 214,700 | 1,306 | $0.160 |
| Tail | Fixed session | 1/3 | 0/3 | 5 | 7 | 6,988 | 60,309 | 723 | $0.077 |
| Shoulder | Baseline | 0/3 | 0/3 | 6 | 8 | 19,448 | 102,878 | 1,105 | $0.163 |
| Shoulder | First session | 2/3 | 0/3 | 10 | 12 | 23,789 | 366,557 | 2,690 | $0.289 |
| Shoulder | Fixed session | 0/3 | 0/3 | 6 | 7 | 11,967 | 71,182 | 1,578 | $0.117 |
| Selected part | Baseline | 0/3 | 0/3 | 4 | 6 | 4,958 | 36,569 | 1,665 | $0.066 |
| Selected part | First session | 0/3 | 3/3 | 8 | 9 | 5,618 | 177,166 | 1,196 | $0.113 |
| Selected part | Fixed session | 2/3 | 1/3 | 5 | 7 | 4,903 | 59,202 | 588 | $0.059 |

Calls, tokens and dollars are per-trial medians. Completion and draft columns are counts out of three. The benchmark accepts a pin or highlight on the left upper arm and checks the diagnosis for the part ID and numeric displacement. It verifies a correct draft shown in the requested view and links steering drafts to their messages. The 1024 × 1024 minimum applies to review renders. Live captures count at native size.

Trial details and capture hashes are in the [baseline results](baseline-results.json), [first session results](shared-session-results.json) and [fixed session results](shared-session-fixed-results.json). Raw captures used for offline revalidation are in the OS temporary directory under `workshop-benchmark-baseline-5666d31-4cf36638`, `workshop-benchmark-si3msv` and `workshop-benchmark-RY4vqk` respectively. The fixed setup with pin results is in `workshop-benchmark-dgapAy`.

| Three-task round | Baseline setup / model / total | First session setup / model / total | Fixed session setup / model / total |
| --- | ---: | ---: | ---: |
| Cold | 15.8 / 108.3 / 125.9 s | 48.5 / 121.3 / 170.4 s | 52.1 / 93.4 / 146.1 s |
| Warm 1 | 31.6 / 123.3 / 165.6 s | 45.2 / 109.9 / 155.7 s | 53.4 / 83.1 / 141.9 s |
| Warm 2 | 29.5 / 114.8 / 159.9 s | 45.3 / 111.2 / 157.8 s | 59.5 / 67.7 / 128.0 s |

Cold starts use a fresh Electron profile per task. Warm starts reuse that profile with a fresh project, pairing and Claude Code session. Total includes shutdown and excludes installation and build. The first setup-only rounds took 49.0 and 52.5 seconds. The fixed setup-only rounds, including the pin probe, took 53.5 and 64.0 seconds.

## What happened

- **Tail.** The baseline committed and returned a side render in all three trials. The first session committed and rendered once and showed two correct drafts from the side. The fixed session committed the 20% edit and turned the live camera to the side in all three trials. One also returned a 1568 × 678 live PNG. That trial met the image criterion.
- **Shoulder.** The baseline diagnosed the displacement three times and offered no live pointing control. The first session diagnosed and highlighted it twice, missed every pin, and hit Claude Code's full-document output limit in all three trials. The fixed session used the part index and valid pin arguments in all three trials. Two pinned the upper arm. The third pinned the shirt and also highlighted the correct upper arm. All three explicitly requested `detail: "full"` and hit the output limit again. All attributed the gap to shirt or armhole geometry without reading the document history that showed the 0.22-unit shift.
- **Selected part.** The baseline exposed no selection and acknowledged one message. The first session saw Neck and linked a correct draft in all three trials. The fixed session saw Neck and acknowledged every request, directly committed and reported two renames, and showed and linked one draft.

The serialized MCP catalog went from 64,032 to 30,851 UTF-8 bytes across 28 and 29 tools. The clients gate allows 34,000 bytes, about 10% above the compact catalog. Full operation and replacement document schemas are available through `ops_reference`. The reduction in discovery size comes from publishing the schema once on demand while keeping strict validation at call time.

Native Claude Code and Codex both loaded the compact catalog and committed an edit with `part.rename`. Packaged viewport and draft QA passed with hardware rendering. Draft QA verified all 52 IDs in the adult human's live part index.
