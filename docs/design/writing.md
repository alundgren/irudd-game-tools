# Writing

Words are part of the interface. They say what a control does, what state things are in and what to do next, in the person's words. Items follow the [design system's](design-system.md#how-to-read-an-item) rule and guideline split, and each says how to check it.

## Casing and punctuation

- **WR1 · Rule.** Every label, button, menu item, tab, tooltip, heading and message is written in sentence case. Rendered capitals come only from the display type styles, applied by style, never typed into the string. *Check:* lint source strings for title case and all caps.
- **WR2 · Rule.** Labels, buttons, tabs and menu items have no ending period. Tooltips, errors and descriptions that are full sentences end with one. *Check:* a string lint by component type.
- **WR3 · Guideline.** A label ends with an ellipsis (…) when the control opens something that needs more input before it acts, such as a picker, popover or dialog. A control that acts at once has no ellipsis. *Check:* for each label ending in "…", confirm a picker, popover or dialog opens.
- **WR4 · Guideline.** No exclamation marks for personality, no greetings, and no hype words. *Check:* search the interface strings for "!", "Welcome" and promotional words.

## Labels

- **WR5 · Rule.** A button or menu command starts with a verb that names what happens, usually with its object, such as **Export GLB**. Headers, tabs, sections and fields are nouns. *Check:* lint command labels against the verb families below, with a reviewed allowlist.
- **WR6 · Rule.** One verb per action family, from the [verb families](#verb-families). The trigger, the title of what it opens and its commit button use the same verb. *Check:* compare each trigger with its popover or dialog title and commit label.
- **WR7 · Rule.** One term per concept, everywhere, from the [glossary](#glossary). *Check:* search the interface strings for the terms the glossary replaces.
- **WR8 · Rule.** A toggle, switch or checkbox label is a noun phrase that describes the setting when on, and stays the same in both states. *Check:* render both states and compare the text.
- **WR9 · Guideline.** Command labels are one to four words and never offer alternatives behind a slash. *Check:* labels are at most 26 characters and contain no "/".
- **WR10 · Rule.** Field labels are one to three words with no colon. Hints are full sentences in body text. *Check:* a string lint on labels and hints.
- **WR11 · Rule.** A control that goes somewhere names its destination and ends with an arrow, such as **Go to Start →**. *Check:* lint navigation controls for the arrow and destination.
- **WR12 · Guideline.** Undo and Redo say what they will undo or redo, such as "Undo rename part", in their tooltips. *Check:* make an edit and read the Undo tooltip.

## The person's words

- **WR13 · Rule.** The interface never shows raw internal values: identifiers, enum keys, file-system IDs, commit hashes, graphics strings or stack traces. Every value the person sees is mapped to human words. *Check:* each option and status reads from a label map, and a search of rendered text finds no identifier patterns.
- **WR14 · Rule.** Status and system text uses the person's words, not implementation terms such as route, bind or inbox. *Check:* search the interface strings for the terms the glossary replaces.
- **WR15 · Rule.** An error says what happened, why if known, and what to do next, without codes, jargon or blame. *Check:* review each error message against the three parts.
- **WR16 · Rule.** A disabled control's reason names the step that enables it, such as "Create a character first." *Check:* review each reason for an actionable step.
- **WR17 · Rule.** A tooltip on a labelled control adds the effect or the shortcut and never repeats the label. *Check:* the tooltip text differs from the control's accessible name.
- **WR18 · Guideline.** Secondary text adds a fact. A description never restates its title, an eyebrow never repeats the heading below it, and no caption repeats what its view already asks. *Check:* compare each description with its title and each eyebrow with its heading.
- **WR24 · Rule.** Names that appear together are distinct. Sibling headings, sections, tabs and options in one view never use near-synonyms, or one name inside another, such as "Colours" beside "Body colours". *Check:* list the headings and option names in each view, and flag pairs that share a head noun or could swap meanings.
- **WR19 · Guideline.** An empty state states what will appear and offers a verb-led action. It never just says "No data". *Check:* review empty-state copy.
- **WR20 · Guideline.** A confirmation is short and skips "successfully". *Check:* search confirmations for "successfully".
- **WR21 · Rule.** Words are true. A label goes where it says, "recent" is recent, a count counts everything, and a safety claim matches what happens. *Check:* FB5, FB6 and FB7 in [patterns](patterns.md#feedback).
- **WR25 · Rule.** Text that depends on state is true in the state shown. A status, hint, disabled reason or navigation prompt never sends the person where they already are, never contradicts another surface, and changes when the state changes. *Check:* for each screenshot, read every status, hint and reason against the stage, selection and connection it shows.
- **WR26 · Rule.** A count reads correctly at zero, one and many, such as "No changes", "1 change" and "3 changes". Plurals come from a shared formatter. *Check:* render each counted string at 0, 1 and 2.

## Numbers and keys

- **WR22 · Rule.** Each quantity has one unit and one precision everywhere, and the unit follows the value with a no-break space. *Check:* the shared formatters produce every displayed value.
- **WR23 · Rule.** Shortcuts use one format with the platform's modifier names, such as Ctrl+K on Windows and ⌘K on macOS, generated from the shared keymap. *Check:* every shortcut shown in a tooltip, menu or the keyboard reference comes from the keymap.

## Verb families

Each family has one verb. Use it on the trigger, in titles and on the commit button.

| Verb | Use for | Not |
| --- | --- | --- |
| Create | A new character or project from nothing | New, Make, Build |
| Add | A new part, picture, group or item in what is open | Insert, Attach, Create |
| Generate | New content built from chosen options or a direction, such as a coat, a look or a variation | Try, Draw, Make |
| Shuffle | A fresh random result from the same options, such as a body, a region or a seed | Reroll, Randomise |
| Request | A structured brief sent to the agent, whose result returns as a draft, such as artwork | Order, Ask for |
| Ask | A message or question sent to the agent | Prompt, Tell, Message |
| Accept, Adjust, Discard | Deciding on a pending draft | Approve, Apply, Reject, Cancel |
| Apply | Committing staged changes in a workbench or a batch form | Set, Save, OK |
| Remove | Taking one thing out of the character or a list | Delete, Drop |
| Clear | Emptying a field, or removing every item of one kind at once | Reset, Remove all |
| Reset | Returning a value to its default | Revert, Clear |
| Restore | Bringing back an earlier revision, view or proposal | Revert, Roll back |
| Save, Open | Writing or reading an editable character or project file | Store, Load |
| Export | Writing a game file | Save as, Download |
| Go to | Moving to a stage, tab or section | Open, Show |
| Show, Hide | Changing what is visible without changing the character | Toggle, Turn on |

## Glossary

### Agent connection

| Term | Means | Actions | Not |
| --- | --- | --- | --- |
| Set up | Adding the workshop to an agent client, such as Claude Code or Codex, so its new sessions can find the workshop | **Set up ‹client›**, **Remove setup** | Connect ‹client›, Register, Install |
| Paired | An agent holds a lasting key to this project. A set-up client pairs on first use, and other clients pair from Other agents | **Pair an agent…**, **Unpair** | Revoke, Authorise |
| Connected | A paired agent's session is live in the workshop now | **Disconnect ‹agent›** ends the session. The agent can connect again while it is paired | Online, Bound |
| Offline | A paired agent has no live session | | Disconnected |
| Waiting for ‹agent› | The workshop has asked the agent to connect, or is waiting for its reply | | Pending, Idle |
| Conversation | The agent session that receives your chat messages straight away. Without one, the agent reads your messages when it next checks | **Choose conversation…**, **Test delivery** | Route, Bind, Unbind, Inbox, Recipient |
| Agent edits need your approval | The setting that turns every agent edit into a draft for you to accept | | Policy, Permission mode |

### Work

| Term | Means | Not |
| --- | --- | --- |
| Character | The editable thing being shaped, saved as a character file | Document, Model, Asset |
| Project | A folder that holds characters | Workspace, Library |
| Part | One piece of a character, such as a limb or the head | Node, Mesh |
| Branch | A part with everything attached below it | Subtree, Chain |
| Draft | An edit waiting for the person to accept, adjust or discard it. Each refinement of a draft is a new version | Suggestion, Patch |
| Revision | One step in a character’s history | Commit, Snapshot |
| Stage | One of Start, Draft, Refine, Test and Export | Mode, Step, Phase |
| Move | A large action that starts or finishes a piece of work | Primary, Big button |
