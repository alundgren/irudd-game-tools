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

| Kind | End of the card | Does |
| --- | --- | --- |
| Command | **Run** and the shortcut if it has one | Runs in place, even when the command belongs to another stage |
| Navigation | The destination in mono with an arrow, such as **Go to Start →** | Opens the stage, tab or section |
| Part or character | **Select** or **Open** | Selects the part or opens the character |
| Unavailable | An **UNAVAILABLE** label | Nothing. The card is dashed and hatched, and its reason replaces the description. Choosing it repeats the reason in the status line and keeps the drawer open |

After one second, a running command shows a spinner and its busy verb in the card's action slot. The default verb is **Working…**. Once shown, the indicator stays for at least 400 ms. You can keep searching or run another command in the meantime. The drawer closes when the command finishes if you haven't continued using it.
