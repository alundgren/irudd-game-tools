# Connect agents to the workshop

## Connect an agent

1. Open a character in the desktop workshop.
2. Beside **Open agent chat**, open the presence menu and choose **Connect Claude
   Code / Codex**. The menu shows which installed clients are set up. You can
   also reach the connection menu from the empty chat.
3. Start a new agent session and ask it to use Irudd Workshop. Open **Agent
   chat** to talk to the agent. Its edits appear on the open character and in
   its history, where you can undo them.

The installer sets up Claude Code and Codex when it finds them. Use the presence
menu to repeat or remove setup, or open **Other agents (advanced)** to pair
another client. An installed app registers a stable launcher through updates.
From a source run, the menu shows the checkout path and offers **Restore
installed launcher** when one is available.

If you cannot use the desktop menu, run these through the installed launcher.

```text
irudd agents connect
irudd agents status
irudd agents disconnect
```

Run `irudd guide` for the agent instructions, tool arguments and command usage.

One process owns a workshop project at a time. That owner is either the desktop app or
`irudd host`. The `irudd` command line and MCP agents connect to that owner, so a person
and an agent always work on the same open project. Neither ever opens the project file
itself. The interface is specified in the [workshop
contract](../packages/workshop/CONTRACT.md#hosting-and-clients).

In a source checkout, run `apps\cli\bin\irudd.cmd` on Windows or `apps/cli/bin/irudd`
elsewhere. Put that `bin` directory on `PATH` to type `irudd`.

## Serve a project

```
irudd host "D:\Characters\Marsh" --create --label "Marsh"
```

The host runs until Ctrl+C. The installed host offers the same seeded adult, frame
creature and prepared forms as the desktop window. Use `--forms <dir>` to choose your
own directory of `irudd.character` starters, including when running from source. If the
desktop app already has the project open, it owns the project.

## Work as a person

Name the project once with `--project <dir>` or `IRUDD_PROJECT`. Then:

```
irudd status
irudd starters
irudd new doc-marsh01 --preset grazer
irudd new doc-walker7 --seed 7
irudd show doc-marsh01
irudd rename doc-marsh01 p-head Skull --base 1
irudd steer doc-marsh01 --base head --set tail.length=1.2
irudd history doc-marsh01
irudd undo doc-marsh01 3 --base head
irudd watch
```

- **Starters.** `frame-creature` is the protocol's reference generator, not a character family. Character families start from prepared forms or from `irudd new <id> --from form.json`.
- **Writes.** Every write takes `--base`: the revision you prepared it against, or `head`. If someone else changed the document first, the write is rejected and nothing is written. `irudd changes <doc> --since <rev>` shows what changed.
- **Retries.** Every write prints its request ID. Re-running with `--request-id <id>` is safe, and `irudd receipt <doc> <id>` checks a request without resending it.
- **Exit codes.** 0 ok, 2 usage, 3 no host or credential, 4 rejected, 5 host error.
- **Reference.** `irudd help` lists every command, and `irudd <command> --help` explains its options.

## Save and open characters

A character file (`.irudd-character`) holds an editable character: its
document, its whole history with undo, and every picture it uses. In the
desktop, choose **Save character…** next to the character list, and in
another project choose **Open character…**. From a shell:

```powershell
irudd save doc-marsh01 D:\characters --project D:\studio
irudd open "D:\characters\Marsh walker.irudd-character" --project D:\fresh
```

Opening works offline and checks the whole file before it writes anything.
Missing or altered pictures, a pose or paint layer that names something
absent, a feature this build lacks or a catalog that is not installed is
refused, and every problem is listed. The CLI exits with 4. The file is a
ZIP with `manifest.json`, `document.json`, `history.jsonl` and `assets/`;
the [service contract](../packages/workshop/CONTRACT.md#portable-characters)
describes it. JSON document archives from earlier builds open the same way.

## Pairing and credentials

The registered server is `irudd mcp`, without a credential. It starts with the session
and stays quiet. On each tool call it looks for the running workshop. When the app is
closed, the call answers that Irudd Workshop isn't running; the first call after it
opens works. The first call against a project pairs the agent as `claude` or `codex`,
taken from the MCP client's name, and binds its inbox, so it appears in the presence
menu, chat and Artwork. Further sessions of the same agent reuse that pairing.
`--project <dir>` pins a project, and `--agent <id>` picks another agent ID.

**Disconnect** in the desktop, or `irudd unpair claude`, revokes the pairing. Its next
connection is refused, and the agent no longer pairs itself with this project until a
person pairs it again in the desktop or with `irudd pair`.

To pair an agent that is not registered, for example a shell-based one:

```
irudd pair claude --name Claude
```

This prints a private credential path and the MCP server command, a stdio server:

```
irudd mcp --credential "<path printed by pair>"
```

What an agent can do:

- **Identity.** The host stamps the paired identity on everything the agent does.
- **The open character.** The agent works on the character open in the workshop window. It reads that character and its changes, including a person's manual edits (`read_changes` with `by: "human"`). Creating a character opens it in the window. For any other character, the agent asks you to open it.
- **Editing.** Its edits commit directly as revisions under its name. The history is the review: undo any revision you do not want.
- **Hands off.** Turn on **Hands off** beside the agent's name to stop agents from acting or editing. They can still read, capture the view and talk to you. Turn it off to let them continue.
- **Rights.** It has the person's rights, including `undo_revision`, `pair_agent`, `list_pairs` and `unpair_agent`, and the same controls in the live window. An unconfigured `irudd mcp` pairs its own agent with the person's local key, which any program running as you can read (see [Limits](#limits)).

`irudd pairs` lists paired agents.

## Work in the live workshop

The live session exposes the open character, selection, camera and controls
as soon as the agent connects. Open chat from the console to talk to the
agent. Open the presence menu to view its status or change its access. You
can keep working while the agent acts. Run `irudd guide` for the available
Viewport actions and edit operations.

| MCP tool | What it does |
| --- | --- |
| `session_read` | Read the live state and controls. Use `state.parts` for part IDs. Pass `capture: true` for the viewport PNG with visible overlays. Minimized windows return the rendered scene. Use `capture: "scene"` to request that view explicitly. |
| `session_query` | Find controls by label or context. |
| `session_act` | Run viewport and live form steps with `state.stamp`. Use `intent: "edit"` for steps that change the character. Look for labels in the step results to see what happened. The Viewport entry lists positional arguments. A pin takes a part ID, a part-local point `[x,y,z]` in metres, and a note. |
| `session_wait` | Wait for a steering message or another session event after the cursor from your latest result. |

While the person checks a file, the session reports `state.stage: "export"`
and `state.tab: "check-file"`. Use the available player controls to inspect the
GLB. The character viewport capture is unavailable while the player is open.

Read the session first. After a step, wait with the latest cursor. A delivered
steering event contains the message, so use its message ID to acknowledge it.
Read again after an event and use the returned cursor on timeout. When
`state.handsOff` is true, the person has turned on Hands off: acts and edits
are refused with `HandsOff` until they turn it off, and turning it on or off
wakes a wait. When an act returns `waiting-for-person`, wait for the
confirmation event. The host checks the revision when submitting edits.

Use `read_document` for the revision, generator parameters and part
summaries. For complete data on one part, pass
`{"documentId":"doc-marsh01","partId":"p-tail"}`. The result includes that
`part` and its document revision. Whole-document `detail: "full"`
may exceed the client's output limit. Use `partId` for detailed reads in chat.

Use `edit_document` to commit operations to the open character. It
advertises operation names and keys. Use `ops_reference` with
`{"op":"part.rename"}` for a single operation's schema, or
`{"schema":"document"}` for the document schema. Capture the viewport to
check the result. `inspect_character` renders committed revisions. An agent's
reads, edits, exports and inspections of a character the window does not show
are refused with `NotVisible`, and with `WindowUnavailable` while the workshop
is closed. Both messages name the character to open.

Each MCP wait lasts up to 50 seconds. Codex wakes only while waiting inside a
tool call. After a host restart, read the session again to get a fresh cursor.
When the workshop window is closed, the read result includes an opening hint.
A wait can wake when the window opens.

A shell-based agent uses these commands with its `--credential <file>`.

```text
irudd session read --capture
irudd session read --capture-scene
irudd session query '{"text":"Wing span"}'
irudd session act '[{"ref":"Viewport","action":"setCameraPreset","args":["threequarter"]}]' --document doc-marsh01 --revision 1 --intent look
irudd session wait <cursor>
irudd session image <capture-id> --capture-file viewport.png
```

Use the actual document stamp and control references from your read. Read and
act captures are saved to a temporary PNG unless you give `--capture-file`
with a new path. The JSON result gives the path, dimensions, byte length and
caption. MCP puts the caption before the image.
Open that path with Claude Code's Read tool to see the image.
Captures are available to connected agents whenever the character viewport is
open. The image reference reports `overlays: "included"` or `"scene-only"`.
A minimized or hidden window, an unavailable compositor, or a dialog, menu
or backdrop over the viewport yields the rendered scene with its outlines.
The image reference gives the reason. Pins and their notes
remain in session state. When no viewport can be captured, the read includes
an `imageError`.
When MCP omits a PNG above 3.75 MB, fetch the capture ID with `irudd session
image` using the same pairing.

Run `irudd session wait <cursor> --credential <file>` as a background shell
command in Claude Code to listen between turns. It stays running across
50-second host waits and exits 0 with the event. Set `--timeout <seconds>`
to cap the total wait. On timeout the command prints the current cursor
and exits 2.

Development gates and timing samples are in [the parity guide](parity.md#run-the-gates-locally).


Character edit receipts expose `affectedParts`, an array of stable part IDs.
The list includes added and removed parts and parts whose geometry, placement,
colour or surface changed. A metadata-only edit can return an empty list.
Inspect `session_act.applied[].receipt.affectedParts` for the edit you just
submitted. In an open workshop, `session_read.state.affectedParts`
describes the last committed edit at the current revision when available.
Older saved receipts can omit the field. Receipts are checked against the journal
entry digest on load. Affected IDs describe the recorded edit for presentation
and are outside replay decisions.

A live read can include `state.operations`. Each entry carries the current
`label` and whether it is `cancellable`. A no-op step can report
`result.unchanged: true` without advancing the revision.

## Inspect an exported character

With the desktop open on your project, this example creates an editable reef
cartographer and inspects its first revision. For an existing character, use its
document ID and revision in the inspection command.

```
irudd review
irudd new doc-reef01 --starter reef-cartographer
irudd inspect doc-reef01 --revision 1 --preset game --sheet body --sheet motion --size 600x450 --pixel-ratio 2 --out review-reef
```

The output directory contains the GLB, 1200 × 900 PNGs, and a manifest with camera
settings, the renderer, document revision, file hashes, triangle count, texture
inventory, joints and clips. Each image comes from the exported model. You can orbit or
edit the character in the desktop window while the inspection runs.

In a paired MCP session, use `inspect_character` for the manifest and the first images.
Use `review_image` with a remaining image's SHA-256 to see it in the same conversation.

## Steer an agent

Send an instruction to a connected agent. A waiting agent receives it through the live
session.

```
irudd send claude "Build on my jaw edit" --doc doc-marsh01
```

For an agent paired by hand, bind its inbox first with `irudd route claude --inbox
agent`. The agent acknowledges each message with its own credential and links the edit
it made, which marks the message applied. Routes, delivery states and per-host limits
are in [workshop-steering.md](workshop-steering.md).

## Ask for artwork

The person sends a typed brief to the paired agent's conversation. The workshop never
generates artwork or starts a model: the agent makes the picture, trace or operations
with its own tools and answers in the same conversation.

```
irudd art request doc-marsh01 --agent claude --kind turnaround --part p-body --attach whole=view.png --attach source-sheet=sheet.png --direction "Weathered oilskin, same cut"
irudd art list
irudd art show <art-id> --out brief-dir
irudd art submit <art-id> --image sheet.png --summary "Oilskin repaint" --credential "<path printed by pair>"
irudd art cancel <art-id>
```

- **Kinds.** `variation` (document operations), `turnaround` (a square 2x2 sheet that repaints the named painted regions), `trace` (an `irudd.trace-map.v1`) and `depth` (a front depth picture). `irudd art capabilities` says which kinds this host applies. Both the desktop and the packaged headless host apply a returned sheet as a repaint.
- **Trace and depth fits.** A trace or depth brief names one painted part (`--part`) and attaches that part's sheet as its front and left-facing profile panels; the desktop's art panel adds them with **Add sheet views**. When the desktop owns the project, a depth picture becomes the portrait's fitted depth field, and a trace map's region for the part (named by its ID) calibrates its face from `faceLandmarks` and adds `depthPairs` as depth pins, at most 24. Depth needs a traced face with calibrated landmarks; trace needs a painted head made of cross sections. Other parts are refused when the brief is sent. The edit's summary names the regions and outlines a fit did not build. The packaged headless host has no canvas to draw the pictures with, so it checks and stores trace and depth replies without applying them.
- **Build parts from a trace.** Choose **Build new parts from the map** under Trace in the art panel, or `irudd art request … --kind trace --intent build --part <painted part>`, to have the agent's trace map add parts instead of fitting one. The regions trace the chosen part's sheet: a `loft` becomes a painted swept part, a `volume` a painted solid, a `membrane` a thin painted sheet and a `path` a swept part along its spine. Each new part attaches to its parent region and lines up with the chosen part as they lie on the sheet. Name a region like an existing part to attach children to that part; it stays as it is. The edit only adds parts. Its summary names what was built, what was kept and what could not be built and why; a map with nothing to build is refused. `irudd art capabilities` lists both trace intents. As with fits, only the desktop builds; the headless host records the map.
- **Replies.** Over MCP the agent uses `art_requests`, `art_brief` (the attached views arrive as images) and `art_submit`. A valid reply edits the character as one revision under the agent's name. The character must be open in the workshop window with Hands off turned off; otherwise the submission is refused and can be sent again later. Review the edit in the history and reverse it with `undo`. A reply that arrives after you edited the character applies on top of your edit.
- **Fitted turnarounds.** Read `brief.paintAction` in `art show`. For a whole character, replacement part, portrait or scalp, submit the four-view image with `--trace-map <map.json>`. For an isolated wearable, also supply `--coverage open` or `--coverage closed`. The MCP equivalents are `traceMap` and `coverage`. If the desktop asks for an outline repair, reuse the image and return a corrected map with a fresh submission ID.
- **No image tool.** When the agent cannot make a picture, save the brief with `art show --out`, make the file elsewhere and import it with `irudd art submit <art-id> --image <file> --summary "…"` as yourself.
- **Source sheet.** A turnaround's `source-sheet` attachment must be the sheet the chosen regions paint from at the brief's revision; any other picture is refused before the brief is sent.
- **Credits.** Say who made a picture and its rights with `--author`, `--credit`, `--license` and `--source` on `art submit`, or `attribution` on MCP `art_submit`. Submitting a file is not authorship, so name the maker when you know it. When the reply is applied, the character records how each new picture arrived, who submitted it and what was stated. Backups, restored projects and document archives keep that record, and exports add it to the GLB, with any stated credit or licence in its copyright. A picture already in the character, or one the build ships, keeps its original credit. Removing a picture removes its credit, and undoing the removal brings it back; adding the same bytes later records them as new. Edits that add different pictures keep both credits. Pairings, messages, routes, credential paths and your art direction are never part of it.
- **Interrupted replies.** If the host stops while a reply is being applied, its next start finishes or drops that reply using the project journal. Retrying the same reply, even with a new submission ID, never applies it twice. Retrying `art request` with the same request ID sends a brief whose message was never written, unless the agent already answered it; nothing is sent when the host starts. The desktop shows such a brief as saved but not sent, with a button that sends it as the same request. After restoring an older backup, retrying a reply whose edit the backup lost applies it again; an edit that still exists is not applied twice.

## Limits

- **Same-account access.** Credentials are private to your OS account, but any program running as you can read them.
- **Restarts.** Between runs the host keeps pairings and the steering outbox (routes, messages, cursors). After it restarts, a connected MCP server reconnects on its next tool call, and a channel server re-watches its inbox.
