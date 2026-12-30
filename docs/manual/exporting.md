---
id: exporting
title: Exporting to a Game
summary: File > Export puts your Characters, the runtime and Aya's code into a Godot, Unity or Babylon.js game's project, once or kept up to date.
order: 11
ui:
  - TOPBAR_MT_file_export*
operators:
  - clip.game_clip
  - export.engine
  - export.target_new
  - export.target_run
  - export.target_all
  - export.target_live
  - export.target_allow
  - export.target_remove
  - export.status
---

# Exporting to a Game

**File > Export** writes the project into a game's project folder. It works in a browser alone, as on GitHub Pages: for
Godot and Unity the runtime is generated as C# in your browser, with your project's scripts.

## What an export writes

| Engine | Code | Packages | Set up |
| --- | --- | --- | --- |
| Godot | `addons/aya` | `aya/<character>` | Unsafe code allowed in `Directory.Build.props`, made or added to; then build the C# project |
| Unity | `Assets/Aya` | `Assets/StreamingAssets/Aya/<character>` | Opening the project adds glTFast and the Input System |
| Babylon.js | `src/aya` (`aya-runtime.js` and its types) | `public/aya/<character>` | Install `babylonjs` and `babylonjs-loaders`, or export Ready to play |

The code is the runtime and Aya's code for the engine: the Character component (`AyaCharacter3D` in Godot,
`AyaCharacter` in Unity and Babylon.js), the scene queries, input and pose. Each package holds a Character's data, its
model, its face data where a face plays, the controls overlay's pictures and the credits for the motion data it was trained on. Its Clips go as
they play in the project at Default Motion Quality, with your edits and bakes; a take's captured channels stay in the
project, and the Motion Quality picked on this device changes nothing in an export. `AYA-EXPORT.md`, beside
the code, lists each Character and how a game plays it.

A Godot export carries the native scene queries (`addons/aya/bin`) for each platform they were built for: Windows and
Linux. macOS needs Apple's SDK to build them, so a macOS game, like any platform without them, runs the same queries in
C#, which is slower.

A Character added during play waits hidden while its move data, its Body's cloth and the cloth store it joins are made,
a few ms a frame, then appears. The other Characters' cloth steps on meanwhile. A model read
once serves every Character on it, so later ones appear at once. To have the first appear at once too, preload its
package while the level loads: `AyaCharacter3D.Preload("res://aya/sophie/")` in Godot, `AyaCharacter.Preload("Aya/sophie")`
in Unity.

Either folder can be changed in the export's settings. Turn **Runtime** off to write only the packages, for a game that
is already set up.

## Finding a fault in a game

In a Babylon.js game under development, a black box keeps the last 30 seconds that went into a Character: what it was
asked, the time of each step and every answer the scene gave.

```js
import { blackBox } from './src/aya/aya-runtime.js';

const box = blackBox(character);
// after each picture, with any point you want to compare
box.note('drawn', { hips: [x, y, z], camera: [x, y, z] });
box.drawn();
// at a key of your own
save(JSON.stringify(box.tape()));
```

`node scripts/black-box.mjs <tape.json> <package folder>` plays it again exactly and tells how evenly the Character and
each point moved. Nothing is sent anywhere. A tape holds the Character's data and where it went, so leave the black box
out of a game you ship.

## Ready to play

An export is **Ready to import** by default: the code and packages, for a game that exists. **Ready to play** also writes
a small game around them that plays the first Character with the keyboard and mouse or a pad, framed by the project's
Play camera, such as the Archer's Over the Shoulder view. These files are the export's own and are kept up to date like
the rest.

Play it:

| Engine | Steps |
| --- | --- |
| Godot | Open the folder in Godot 4.7 (.NET), Build, then Play |
| Unity | Open the folder in Unity 6000.7.0f1, then press Play |
| Babylon.js | In the folder, run `npm install`, then `npm run dev`, and open the address it prints |

`AYA-EXPORT.md` repeats the steps. In the Babylon.js game, click the view to turn it with the mouse. Esc lets the mouse
go.

A Babylon.js game made Ready to play draws with its Backend: WebGL 2, WebGPU, or Auto (WebGPU where the browser has
it). To try another, open the page with `?backend=webgl2`, `webgpu` or `auto`.

In a Babylon.js game the Character reads your live meshes. A pickable mesh is solid: it is stood on, climbed and bumped
into. Tag the ground `mesh.metadata = { tags: ['ground'] }`. Water is a mesh at its surface, tagged `['water']` with
`isPickable = false`, over a floor of its own; a swimmer swims wherever one lies over it.

A Character's props play in every engine as they do in Aya, through the component that draws the Character: its bow,
arrows and targets, their places and events as its nodes give them, and the model pieces its nodes show or hide. A package
carries each model file (.glb) its data names for a prop, under `props/`.

## Playing Clips by name

A game plays a Clip over whatever the Character is doing. It moves only the parts the Clip holds, so a face plays over a
run and a wave leaves the legs walking. A Clip's Influence narrows it further.

1. Show the Clip in the Clip editor and turn on **Clip > Play in Games**, or add it under **Game Clips** in the
   Character's properties. The Clips its layers play can be played by name too.
2. Export.
3. Play it by its name, the last part of its key (`mine/smile` is `smile`):

| Engine | Play | Stop |
| --- | --- | --- |
| Babylon.js | `character.playClip('smile')` | `character.stopClip('smile')` |
| Godot, Unity | `aya.PlayClip("smile")` on the AyaCharacter component | `aya.StopClip("smile")` |

A Clip plays once and eases out into its end, unless you ask it to loop: `playClip('smile', true)`. Several play at once.
A pose holds until stopped. `character.clips` lists each Clip's name, length and what it moves, and `clipend`
(`ClipEnded` in C#) says when one ends. A Ready to play Babylon.js game shows a button for each.

Babylon.js draws face Clips, with the Body's Procedural Eyes, Mouth and Lashes. Run Fit to Face before you export, as the
game plays the face as fitted. Godot and Unity play every other part of a Clip but do not draw faces yet, and the
export says so.

An export leaves antialiasing to your game's settings. Without it, alpha-masked hair, such as Sophie's, looks speckled.

## Once

Pick the engine under **File > Export**. **To Folder** asks for the game's project folder (Chrome and Edge) and writes
only what changed. **To Zip** downloads every file, to unpack into the game's folder.

## Export Targets

An Export Target is a game's folder Aya keeps up to date with the project. **File > Export > Export Targets** makes one
for an engine, lists them, and exports to one or all.

- **Folder**: a folder you pick, written by this browser.
- **Dev server**: a folder on the dev server's machine, written there by `node scripts/export.mjs`, which runs the same
  export as the browser. Only an Aya you run yourself has it.
- **Live**: exported again a moment after each edit to what the Characters play, so a game running in its editor picks
  the change up.

The status bar shows an export as it runs, and its result. A folder the browser asks about again in a new session shows
as **Allow** there: click it to export again.

An export never touches the rest of the game. It keeps a list of what it wrote in `.aya-export.json`, and removes only
files on that list that it no longer writes.
