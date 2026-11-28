# Install and update Irudd Workshop

Run the [install command for your operating system](../README.md). The installer fetches the source, sets up the build tools and opens the app. You can start a character in memory or choose a folder for a project.

## Windows

Open **Irudd Workshop** or **Irudd Player** from the Start menu. The installer adds the `irudd` command to your user PATH. Open a new terminal to use it.

The app checks for updates at startup. Choose **Restart to update** when a build is ready. **Previous version** reopens the preceding build on the same project. A failed update leaves the current build available.

Program files live in `%LOCALAPPDATA%\irudd-game-tools`, settings in `%APPDATA%\Irudd Workshop`, and agent credentials in `%LOCALAPPDATA%\irudd\workshop`.

## Mac

If Git asks for developer tools, run `xcode-select --install`, finish the installation, then run the Mac install command. Find **Irudd Workshop** in `~/Applications`. The CLI is at `~/.local/bin/irudd`.

To update, rerun the install command, quit the app and reopen it. Builds live in `~/Library/Application Support/Irudd Workshop Installer`. Projects and credentials are stored separately.

## Run from source

Install [Vite+](https://viteplus.dev/) 1.8.0 or later. From the checkout root, run:

```sh
vp install
vp -C apps/desktop exec install-electron
vp dev
```

Run the Electron download once after installing dependencies and again when the Electron version changes. The development server opens the workshop and applies renderer edits through Vite. Changes to main, preload or their shared files rebuild the Electron bundles and restart the window. Save your character before editing those files. Press Ctrl+C to stop the server and close the development window.

For a regular desktop build and launch, use `vp run start`. Use `vp run start:web` for the [web character viewer](web-workshop.md).

To point Claude Code and Codex at the checkout, run `apps\cli\bin\irudd.cmd agents connect` in PowerShell or `./apps/cli/bin/irudd agents connect` on macOS. The command replaces the existing `irudd` registration. Open a new agent session after connecting. [Workshop clients](workshop-clients.md)

See the [desktop feature checklist](parity.md) for editing tools and planned additions.
