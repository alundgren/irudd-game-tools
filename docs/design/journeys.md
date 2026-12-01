# Journeys

*Draft: these personas and journeys are a first pass for review.*

These journeys follow three kinds of people through the workshop, from opening the app to a finished result. Each step names what the person does, what they know at that point, where they might get stuck and which [area document](areas/index.md) covers it. Use them to check that a change still serves the whole path, not just one screen.

## Personas

| Persona | Knows | Doesn't know | Wants |
| --- | --- | --- | --- |
| **The newcomer** | Games, and what a good-looking character is | 3D terms such as rig, mesh, GLB or UV, and the app's stages | A character for a small game, without learning a 3D package |
| **The game developer** | Rigging, skeletons, export formats and engine budgets | The app's stages, families and where each tool lives | A rigged GLB that drops into their engine, with control over proportions and clips |
| **The director** | What they want the character to look like, and how to talk to an AI agent | Most of the controls, and doesn't plan to learn them | To describe a character, let the agent build it and choose between results |

## The newcomer

### Make a scary enemy for my game and export it

| Step | What they do | What they know | Where they might get stuck | Area |
| --- | --- | --- | --- | --- |
| 1 | Open the app and see **What are you making?** | Nothing about the app yet | Nothing is primary yet. The three create cards have to read as the obvious first step | [Start](areas/start.md#create) |
| 2 | Choose **Creature**, pick a family and biome, and press **Create** | That a creature is the right card for an enemy | Family and biome are unfamiliar words. The descriptions and the seed explain that a seed always gives the same creature | [Start](areas/start.md#create) |
| 3 | See the new creature in Draft and press **Shuffle body** until the shape looks menacing | That Draft is for the big shape, from the context bar | A longer build shows **Creating** where the creature will appear. The scope menu beside Shuffle body can keep the head and shuffle only the limbs | [Start](areas/start.md#create), [Viewport](areas/viewport.md#bottom-of-the-viewport) |
| 4 | Drag the body-plan handles to make it hunched and long-limbed | That handles appear when hovering the body | Handles hidden after pressing H by accident. The "H · handles" hint names the key | [Viewport](areas/viewport.md#handles) |
| 5 | Add a second pair of arms with **Limbs** | That limbs come in kinds | None expected | [Viewport](areas/viewport.md#bottom-of-the-viewport) |
| 6 | Switch to Refine and press **Generate coat** | That Refine is for surface and parts | Looking for horns in the Part tab. Horns are drawn with the Draw tool in the tool rail, which Everything finds by name | [Tool rail](areas/tool-rail.md), [Everything](areas/everything.md) |
| 7 | Switch to Test and press Play | That Test is for motion | That clips are listed in the Motion tab | [Inspector](areas/inspector.md#tabs-by-stage) |
| 8 | Switch to Export and press **Export GLB** with the Game preset | That their game wants "a 3D file" | What the presets mean. The preset names and descriptions need to say which suits a game | [Export](areas/export.md#export-settings) |
| 9 | Press **Check file** to see the saved file play | That the file was written, from the result card | That the player shows the file, not the live character | [Export](areas/export.md#check-file) |

### Open an existing character and tweak proportions

| Step | What they do | What they know | Where they might get stuck | Area |
| --- | --- | --- | --- | --- |
| 1 | Open the app and pick the character under **Recent characters** | The character's name | A character saved elsewhere needs **Open character…** | [Start](areas/start.md#open-existing-work) |
| 2 | The character opens in Refine, where it was exported from | That they want longer legs | Proportions live in Draft, not Refine. The stage rail and Everything get them there | [Window and stages](areas/window.md#moving-between-stages) |
| 3 | In Draft › Body plan, lengthen the legs with the limb group's sliders | What a slider does | Which limb group is the legs. The scope line and outline show the group an edit affects | [Inspector](areas/inspector.md#tabs-by-stage) |
| 4 | Undo one step that went too far | Ctrl+Z, from other apps | None expected | [Header](areas/header.md#header-row) |
| 5 | Save with Ctrl+S | That saving is in the File menu | Leaving an untitled project prompts to save, discard or keep editing | [Start](areas/start.md#file-menu) |

## The game developer

### Fit a human to a reference mesh and export it with its skeleton

| Step | What they do | What they know | Where they might get stuck | Area |
| --- | --- | --- | --- | --- |
| 1 | Create a **Human** on Start | Their target height and proportions | None expected | [Start](areas/start.md#create) |
| 2 | In Refine › Refs, choose **Fit to reference** and open the Fitting room | Their reference mesh's units and orientation | Units and orientation have to be set before the comparison is meaningful | [Workbenches](areas/workbenches.md#fitting-room) |
| 3 | Fit measurements, compare with a deviation map and **Apply to character** | How to read a deviation map | That the fit stays staged until Apply, and Apply records one History edit | [Workbenches](areas/workbenches.md#fitting-room) |
| 4 | In Test › Pose, guide a wrist and set an elbow, then play a clip | Posing and IK | That posture sits in Test › Pose, not Draft | [Inspector](areas/inspector.md#tabs-by-stage), [Viewport](areas/viewport.md#joints) |
| 5 | In Export, turn on the skeleton and motion and choose the Game preset | What their engine expects | None expected | [Export](areas/export.md#export-settings) |
| 6 | Press **Export GLB** and wait for the build | Builds take time | The progress shows the step and elapsed time, and Cancel works before saving | [Export](areas/export.md#export-progress-and-result) |
| 7 | **Check file** and step through the clips in the player | What a clean export looks like | None expected | [Export](areas/export.md#check-file) |

### Inspect a GLB from elsewhere

| Step | What they do | What they know | Where they might get stuck | Area |
| --- | --- | --- | --- | --- |
| 1 | Press Ctrl+L or go to Export and press **Check file** | The file's location | Check file lives in Export, which a developer might not guess. Everything finds it by name | [Everything](areas/everything.md) |
| 2 | Press **Open GLB…** and pick the file | — | None expected | [Export](areas/export.md#check-file) |
| 3 | Change the camera, surface and clip, and save an inspection sheet | What to look for | Leaving Export closes the player | [Export](areas/export.md#check-file) |

### Work from the keyboard

| Step | What they do | What they know | Where they might get stuck | Area |
| --- | --- | --- | --- | --- |
| 1 | Press Ctrl+K and type **@tail** to select the tail | Command palettes from code editors | The prefixes are listed in the search placeholder | [Everything](areas/everything.md#search-and-filters) |
| 2 | Press P and pull the tail longer | Tool letters from other 3D apps | Letters work only while the viewport has focus | [Keyboard](areas/keyboard.md) |
| 3 | Press Alt+5 and Ctrl+E | — | None expected | [Keyboard](areas/keyboard.md) |

## The director

### Have the agent make variants and pick one

| Step | What they do | What they know | Where they might get stuck | Area |
| --- | --- | --- | --- | --- |
| 1 | Open **Agent access** in the console and choose **Connect Claude Code / Codex** | Which agent they use | They must start a fresh agent session afterwards and ask it to use Irudd Workshop | [Agent](areas/agent.md#workshop-access) |
| 2 | Create a creature on Start, or ask the agent to | A rough idea of the character | When the agent creates it, the window opens it | [Start](areas/start.md#create) |
| 3 | Press `/` and ask for "a lean desert scavenger, three variants, each kept as a variation" | How to describe what they want | The agent edits the open character, so it saves each variant with **Keep current variation** before making the next | [Agent](areas/agent.md#chat), [Inspector](areas/inspector.md#tabs-by-stage) |
| 4 | Watch the edits land while they keep working | That the agent's name in the console means it is connected | Telling their edits from the agent's. Agent edits are diamonds in the timeline, and **Hands off** stops further changes while they look | [Agent](areas/agent.md#reviewing-edits), [Agent](areas/agent.md#hands-off) |
| 5 | On Start, open **Variations and alternates** and open each variant | Which they like best | Each variant opens as its own character, so the one they were on is still there | [Start](areas/start.md#variations-and-alternates) |
| 6 | Keep working on the chosen variant | — | None expected | [Console](areas/console.md#revision-history) |

### Steer the agent with pins

| Step | What they do | What they know | Where they might get stuck | Area |
| --- | --- | --- | --- | --- |
| 1 | Ask the agent what it would change. It pins the parts it means | That pins follow the part | Pins last only for the session | [Agent](areas/agent.md#pointer-and-pins) |
| 2 | Reply on a pin with a short instruction | How to say what to change | None expected | [Agent](areas/agent.md#chat) |
| 3 | Watch the edit land, and read **Applied in revision ‹n›** under their message | — | Finding the agent's edits among their own. Revision history filters by Agents | [Console](areas/console.md#revision-history) |
| 4 | Undo the edit if it went too far, and ask again | Ctrl+Z, from other apps | Undo reverts the latest edit, whoever made it | [Header](areas/header.md#header-row) |
| 5 | Export the result | — | Exporting is theirs alone. The agent can inspect but not choose where a file is written | [Export](areas/export.md) |

### Request artwork without a paired agent

| Step | What they do | What they know | Where they might get stuck | Area |
| --- | --- | --- | --- | --- |
| 1 | In Refine, choose **Request artwork** › Redesign the part with a part selected | Which part they want redrawn | The kind menu sits behind the split button's chevron | [Agent](areas/agent.md#artwork-requests) |
| 2 | Fill the brief in the chat drawer and save it to a file from its ⋯ menu | That an outside tool will make the art | That the brief file carries the measured views | [Agent](areas/agent.md#artwork-requests) |
| 3 | Import the finished artwork later from the same menu | Where the artwork file is | It applies to the character as one edit, which Undo reverts | [Agent](areas/agent.md#artwork-requests) |
