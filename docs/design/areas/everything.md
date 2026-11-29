# Everything

Everything is the command drawer. Every command, part, character and help topic is reachable from it, including commands that aren't shown in the current stage.

## Opening

Choose **Everything** in the header or the brand menu, or press Ctrl+K or Ctrl+Shift+P, or `?` over the viewport. Escape closes it.

## Search and filters

- The default order follows the active stage. With nothing typed, the drawer shows the stage's commands first. Search or choose a category to find commands outside the default list.
- The filters are All, Character, Shape, Surface, Motion, Files and Agent. They work with a search or on their own.
- Search matches words in any order, so **glb export** finds **Export GLB**. Commands whose labels begin with a matching word come first.
- Prefixes narrow the search: **@** for parts, **#** for characters, **?** for help and **>** for commands only.
- Unprefixed search text offers **Ask ‹agent›** after matching commands when a paired agent is online. Choose it to send the text to that agent.
- Focus stays in the search field while the arrow keys move the highlight. Enter runs the highlighted card.

## Cards

Every card has an icon, a title, a description and a verb or destination at the end, on the same neutral face. Card kinds differ by their verb, never by tint. The keyboard highlight is an accent start bar.

- **Run** performs an action such as focusing the view or toggling the outliner. Its shortcut appears beside the verb when available. Commands that need a decision, such as opening a project, close Everything before presenting their prompt.
- **Go to Start →** and other destinations appear in mono and open the named stage, tab or section.
- **Select** selects a part. **Open** opens a character.
- **UNAVAILABLE** marks a dashed, hatched card. The reason replaces the description and is available to screen readers. Choosing the card repeats the reason in the status line and keeps the drawer open.

After one second, a command still running in place shows a spinner and announces its busy verb. The default is **Working…**. Character results say **Opening…**. Once shown, the indicator stays for at least 400 ms. At three seconds, or as soon as progress offers **Cancel**, the status strip takes over. You can keep searching or run another command while the work continues. If you continue using Everything, the drawer stays open. Otherwise it closes when the command finishes or hands off to the status strip.
