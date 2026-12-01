# Working on irudd-game-tools

## Working with a person in the desktop workshop

Use the workshop tools and generated instructions supplied by the Irudd Workshop MCP server. The installer registers it with Claude Code and Codex. It connects to the project open in the desktop app on the first call. If the app is closed, ask the person to open it. They can keep sculpting while you work.

For a shell-based agent, run `irudd guide` for the generated workshop instructions. In this checkout, use `apps\cli\bin\irudd.cmd guide` on Windows or `apps/cli/bin/irudd guide` on macOS and Linux. Use `irudd <command> --help` for flags. Pairing and examples are in [the client guide](docs/workshop-clients.md).

Use `session_read` first to see the live stage, selection, camera and controls. Work only on the character open in the person's window. Creating a character opens it there. Ask the person to open any other character you need. Request a viewport capture when you need to check the shape. Use the revision stamp and control refs from that read with `session_act`, then wait with `session_wait` and the latest cursor. Edits commit directly to the open character. The person reviews them in the history and can undo them. Read again after the person changes the document. While the person has Hands off turned on, keep reading and talking but do not act or edit until they turn it off. The agent can use every control the person can, including undo and pairing. Native file choosers are answered by the person. Codex receives a message while it is waiting in a tool call. Claude Code can also listen between turns through the CLI. See [steering](docs/workshop-steering.md).

## Developing the software

Keep character recipes, generated assets and export formats distinct. Keep character assets and examples suitable for a public MIT project and record the origin and license of any contributed art. Use local validation. Before pushing documentation changes run `git diff --check HEAD`, check local links, and open the HTML at desktop and phone widths.

Keep explanations in documentation. Code must pass the repository-wide no-comments rule (`vp run check:comments`). Preserve interpreter directives and required legal notices.
See [Check a change](docs/desktop-install.md#check-a-change) for the local checks.

Read the [design system](docs/design/design-system.md) before any UI work, and follow [reviewing UI](docs/design/reviewing.md) when you review it. The [area documents](docs/design/areas/index.md) describe each part of the window, and the [journeys](docs/design/journeys.md) follow people through them.

## Tests, documentation and distribution

- Budget a test against the regression it catches and the wall time it adds to developers' usual edit loop. Reuse existing coverage. For a costly check, record its cold and warm times, the failure it detects and when to run it. Keep focused checks fast. Run GPU comparisons, full-corpus checks, real-host exercises and installer rehearsals locally at their relevant gates.
- Write the README for a person deciding whether to install the app. Aim for one page with its purpose, installation instructions and one highlight image showing the workshop in use. A compact architecture diagram can extend it slightly. Put feature documentation in docs and agent instructions here.
- Provide a single install command for Windows and macOS that works from an empty directory. Keep program files separate from projects.
- Use zero GitHub Actions workflows and zero GitHub Releases. Developers run checks locally and installations update directly from Git.
- Pin workspace dependencies in the catalog and commit the frozen lockfile.

## Rendering

Use hardware GPU acceleration whenever a usable GPU is available. This applies to the live editor and player, headless and offline rendering during builds, and visual tests, screenshots and benchmarks. Use the platform’s hardware renderer without hard-coding a GPU vendor or model. Use software rendering only when hardware rendering is unavailable, and identify that fallback in the results.

For repeatable comparisons, fix the scene, seed, camera, lighting, resolution and animation time, and wait for assets to load. Allow small pixel differences across machines.

## Reference material

Keep practice rigs, source models, reference images and comparison sheets containing third-party material local, including intermediate copies in Git history. Document sources with links and record measurements in text. Use the ignored `.reference-cache/` directory for new practice material.

Give public characters and presets original names. Keep commercial game titles, franchise character names and fan-recreation links out of example labels, prompts and galleries. For assets licensed for redistribution, retain the upstream attribution and license, identify modifications where required, and ship the notices with the files.
