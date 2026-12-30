---
id: ayascript
title: Ayascript
summary: Run any sequence of Aya's commands from a few short lines, in the Console or a .aya file, all undone at once if any line fails.
order: 11
operators:
  - ayascript.run
  - ayascript.check
  - character.reset
  - time.fps_set
  - time.sync_set
  - timeline.record
---

# Ayascript

Ayascript runs Aya's commands, the ones every button and menu runs, as short lines:

```
open rec-20261214-115654
fps 30
repeat 4 as $k {
  lock around={$k * 90}deg tilt=78deg distance=2.4m
  $shot = render 2 type=image/png
  log "side $k" $shot.length
}
```

Type one in the **Console** (Scripting workspace, below the Text Editor) and press Enter. Shift Enter adds a line, Tab
completes, Up brings back what you ran before.

## Command lines

A line is a command's name and its values. Values come in order, or by name, or both: `lock 90deg` and
`lock around=90deg` are the same. A command's full name works (`view3d.view_lock`), and so does the end of it
(`view_lock`) when only one command has that name.

| Write | Means |
| --- | --- |
| `90deg`, `2.4m`, `30cm`, `500ms`, `12f`, `50%` | A number with its unit, converted to what the command takes |
| `hello`, `"two words"` | Text; `"side $k"` puts a variable in |
| `[1, 2, 3]` | A list |
| `$name` | A variable; `$shot = render` keeps what a command gives back |
| `@sophie` | A datablock by its id |
| `{getCamera().radius}` | A value worked out in JavaScript |
| `view.around=90deg` | A field inside another |

A unit of the wrong kind is an error (`distance=90deg`), as is a name the command does not have, with the nearest
names offered. Nothing runs until every line reads.

## Shorthands

| Shorthand | Runs |
| --- | --- |
| `reset` | Every playing Character back at the world's start (`character.reset`) |
| `fps 30`, `fps 0`, `fps adaptive` | Frames a second at most, uncapped or adaptive (`time.fps_set`) |
| `open <recording>` | A Recording in the Timeline |
| `play`, `pause`, `step <frames>` | The playhead |
| `render [frames]` | Steps the Timeline and reads the frame drawn |
| `sync every_frame 60`, `sync realtime` | Each frame drawn plays a 60th of a second however long it takes, or real time (`time.sync_set`) |
| `record [video=true]`, `stop [keep=[recording, video]] [name=...]` | Starts a take, then keeps it as a Recording, a video or both (`timeline.record`) |
| `lock [around] [tilt] [distance]` | The view locked to the Character, placed around it |
| `set <path> <value>`, `get <path>` | A property by its data path |
| `workspace <name>`, `save` | |

Then `log`, `wait 2s` / `wait 3f` / `wait until={...}`, `exit` (end here, keeping what was done) and
`fail "why"` (stop and undo). A wait counts the time play covers, frame by frame, so with `sync every_frame` it is
the same frames on every run.

## JavaScript where it reads better

Any line that is not a command line is JavaScript, and commands are functions there, by their full names, taking
their input as an object:

```
const cam = getCamera()
for (const r of [2, 3]) view3d.view_lock({ view: { around: 45, distance: r } })
if (cam.radius > 4) fail("too far")
```

`getScene()`, `getCamera()` and `getCharacter()` give Babylon's live objects; `getTimeline()`, `getData()` and
`getSelection()` give read-only views of Aya's. `run(name, input)` runs a command by a name held in a variable. A command
line stands on a line of its own: inside an `if`, put it in `{ }` on the next line, or call it.

## All or nothing

A script is one step of Edit > Undo. If any line fails, by an error or by `fail`, everything it changed is put back:
the project's data, and Babylon properties it set. Commands that cannot be undone (Save, deletes) wait until the
script has succeeded. Changes to the view are not undone, as in Blender. A script stops after 60 s or a million
loop steps (`budget 120s` gives it longer), so a mistake cannot hang Aya.

## Test drives

A script that sets up, records and drives the Character is a test drive:

```
sync every_frame 60
reset
lock around=30deg tilt=75deg distance=3m
record video=true
character.ask velocity=[0, 4] seconds=2
wait 2.5s
return stop()
```

`stop` gives `{ recording, video }`: the Recording's id, which `open` opens, and the video's name in media. Every
frame of the video lasts a 60th of a second, however long it took to draw, and the next frame waits for the encoder.

Run it **ephemeral** to leave the project as it was: everything it changed is undone when it ends, however it ends, and
nothing of it is saved. Its Recordings are kept in Global and its videos in media, so two runs with a setting changed
make an A/B test. Save and deletes cannot be undone, so an ephemeral script refuses them; a take it leaves recording
is let go. From a terminal: `node scripts/ayascript.mjs run drive.aya --project <name> --ephemeral --out <folder>`
saves the videos it returns in the folder.

Nothing is saved while any script runs: it is kept or undone whole when it ends, and `save` in a script saves once
the rest has run.

## In VS Code

`.aya` files get highlighting, completion, hovers and errors as you type, from the same checker Aya runs, and Ctrl
Enter runs the file in Aya. Install it with `node tools/vscode-ayascript/install.mjs`, and read the commands from Aya
with `node scripts/ayascript.mjs vocabulary` (again when commands change). From a terminal:
`node scripts/ayascript.mjs run <file.aya> --project <name>` and `node scripts/ayascript.mjs check <file.aya>`.
