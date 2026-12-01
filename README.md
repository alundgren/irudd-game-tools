<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/workshop-logo-dark.png">
    <img src="docs/media/workshop-logo-light.png" width="231" height="76" alt="Irudd Workshop">
  </picture>
</h1>

Irudd Workshop is a desktop app for shaping 3D game characters and exporting rigged, animated GLBs. You can edit a character by hand, pair an agent to edit it alongside you in the same project, and open the result in the built-in player.

## Windows

On Windows 11 x64 with [Git for Windows](https://git-scm.com/download/win), run this in PowerShell.

```powershell
irm https://raw.githubusercontent.com/alundgren/irudd-game-tools/main/install.ps1 | iex
```

Open **Irudd Workshop** from the Start menu.

## Mac

With the Xcode Command Line Tools installed, run this in Terminal.

```sh
curl -fsSL https://raw.githubusercontent.com/alundgren/irudd-game-tools/main/install.sh | bash
```

Open **Irudd Workshop** from Spotlight or your home Applications folder. [Updates, installation paths and running from source](docs/desktop-install.md)

## Make a character

![Gorse Wold in Draft with Quill’s wing extension and the request in workshop chat.](docs/media/desktop-workshop.webp)

Start with **Creature**, **Human** or **Figure**, or open **Starters and studies** for an example. Draft shapes the form, Refine edits parts and surfaces, and Test plays its motion. Choose **Export GLB** in Export to inspect the result in the Library. To keep the editable character and its history, choose **Save character**.

Ask Claude Code or Codex to read the workshop, then open chat from the console. You can watch the agent point, turn the camera and edit the character while you work. Its edits appear in the history, where you can undo any of them, and Hands off stops agents from acting until you turn it off. [Connect an agent](docs/workshop-clients.md)

The app code is MIT-licensed. Character assets carry their own credits. [License](LICENSE) · [Artwork and references](docs/artwork.md)
