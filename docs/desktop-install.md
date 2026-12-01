# Install and update Irudd Workshop

Run the [install command for your operating system](../README.md). The installer fetches the source, sets up the build tools and opens the app. You can start a character in memory or choose a folder for a project.

## Windows

Open **Irudd Workshop** or **Irudd Player** from the Start menu. The installer adds the `irudd` command to your user PATH. Open a new terminal to use it.

The app checks for updates at startup. When a version is ready, close Workshop to install it for the next launch or choose **Restart** to install it and reopen Workshop right away. If an update fails while closing, the next launch opens the current build and checks for updates again. **Previous version** reopens the preceding build on the same project.

Program files live in `%LOCALAPPDATA%\irudd-game-tools`, settings in `%APPDATA%\Irudd Workshop`, and agent credentials in `%LOCALAPPDATA%\irudd\workshop`.

## Mac

If Git asks for developer tools, run `xcode-select --install`, finish the installation, then run the Mac install command. Find **Irudd Workshop** in `~/Applications`. The CLI is at `~/.local/bin/irudd`.

To update, rerun the install command, quit the app and reopen it. Builds live in `~/Library/Application Support/Irudd Workshop Installer`. Projects and credentials are stored separately.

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

The desktop build fails on any bundler warning. The one exemption is the `"use client"` directive at the top of `@ui-sdk/react` modules: it only matters to React Server Components, and the workshop renders entirely in the window.

When upgrading Vite+, update the `vite` override to the core version reported by `vp toolchain vite-plus-core`. React Fast Refresh uses that same Vite core. [Workspace dependency pins](../pnpm-workspace.yaml)

Run `vp run @irudd/desktop#test` for focused desktop tests, including activation on quit, closing during a build and preserving a prepared update after an activation failure. For Windows installer or update changes, run `vp run @irudd/desktop#rehearse` from a committed checkout. The rehearsal uses a temporary installation and verifies that restarting and closing Workshop both select the prepared build on the next launch. It reports cold install, warm update and individual step times.

See the [desktop feature checklist](parity.md) for editing tools and planned additions.
