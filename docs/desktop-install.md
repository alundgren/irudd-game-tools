# Install and update Irudd Workshop

Run the [install command for your operating system](../README.md). The installer fetches the source, sets up the build tools and opens the app. You can start a character in memory or choose a folder for a project.

## Windows

Open **Irudd Workshop** or **Irudd Player** from the Start menu. The installer adds the `irudd` command to your user PATH. Open a new terminal to use it.

The app checks for updates at startup. Choose **Restart to update** when a build is ready. **Previous version** reopens the preceding build on the same project. A failed update leaves the current build available.

Program files live in `%LOCALAPPDATA%\irudd-game-tools`, settings in `%APPDATA%\Irudd Workshop`, and agent credentials in `%LOCALAPPDATA%\irudd\workshop`.

## Mac

If Git asks for developer tools, run `xcode-select --install`, finish the installation, then run the Mac install command. Open **Irudd Workshop** from Spotlight, Launchpad or `~/Applications`. The CLI is at `~/.local/bin/irudd`.

To update, quit the app and rerun the install command. The installer stops if the app is still open. It builds into `~/Library/Application Support/Irudd Workshop Installer` and copies the app to `~/Applications`. On APFS the copy shares disk space with the build. Projects and credentials are stored separately.

Earlier installers put a symbolic link in `~/Applications`. Spotlight and Launchpad ignore it, and those builds could not open their window. Rerun the install command to replace the link with the app.

## Run from source

Install Git and [Vite+](https://viteplus.dev/) 1.8.0 or later. Vite+ provides Node 26.13.1, the version pinned in [`.node-version`](../.node-version).

From an empty directory, run the following commands.

```sh
git clone https://github.com/alundgren/irudd-game-tools.git
cd irudd-game-tools
vp install --frozen-lockfile
vp dev
```

The first launch downloads the pinned Electron runtime. Later launches reuse the development build when its inputs are unchanged. The development server opens the workshop and applies renderer edits through Vite. Changes to main, preload or the workspace packages rebuild the Electron bundles and restart the window. Save your character before editing those files. Press Ctrl+C to stop the server and close the development window.

For a regular desktop build and launch, use `vp run start`. Use `vp run start:web` for the [web character viewer](web-workshop.md).

To point Claude Code and Codex at the checkout, run `apps\cli\bin\irudd.cmd agents connect` in PowerShell or `./apps/cli/bin/irudd agents connect` on macOS. The command replaces the existing `irudd` registration. Open a new agent session after connecting. [Workshop clients](workshop-clients.md)

## Check a change

Run these checks from the repository root.

```sh
vp check
vp run check
vp run check:comments
vp test run --project desktop-ui
```

Builds must be warning-free. All Vite+/Rolldown builds use the shared policy in `tools/build/warnings.ts`: any bundler or Vite warning fails the command and includes the diagnostic. The sole exception is the `"use client"` module directive inside `@ui-sdk/` packages. The Electron renderer, review page and player are client-only bundles with no server rendering, so this directive is redundant. Other directives and the same directive outside ui-sdk still fail.

`vp run check` also builds the renderer and review page, main, preload, CLI, MCP, host, activation helper and offline player. This bundle-only check does not launch Electron or prepare study data. It uses temporary desktop output and rebuilds `apps/player/dist`. The warning regression test builds small fixtures to verify the exception and failures from other packages, application source, plugin warnings and Vite warnings. Run the normal package command at the installation gate; it uses the same policy.

When upgrading Vite+, update the `vite` override to the core version reported by `vp toolchain vite-plus-core`. React Fast Refresh uses that same Vite core. [Workspace dependency pins](../pnpm-workspace.yaml)

See the [desktop feature checklist](parity.md) for editing tools and planned additions.
