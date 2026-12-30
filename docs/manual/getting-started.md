---
id: getting-started
title: Getting Started
summary: Open Aya, play a Character in a scene, and find your way around the workspaces.
order: 1
ui:
  - TOPBAR_MT*
  - SCREEN_MT*
operators:
  - screen.workspace_set
  - character.play
  - wm.search_menu
  - wm.doc_view_manual
  - wm.read_homefile
  - wm.open_mainfile
  - wm.save_as_mainfile
---

# Getting Started

Aya makes characters move like people do. Its motion comes from motion capture of real people, and it is shaped by
pipelines, layers and rules you can see and change. Open it, and a Character is already standing in a scene, ready
to walk.

Aya is laid out as Blender is: a top bar with menus and workspace tabs, areas that each hold an editor, and a status
bar. Each workspace arranges the editors for one job.

| Workspace | What it is for |
| --- | --- |
| Library | Browse every Clip, play it on the Character, and rate or comment on it |
| Play | Play a Character in a scene and keep what happens on the Timeline |
| Character | Edit a Character's layers, rules and looks beside it |
| Motion | See the whole motion graph that moves a Character, and edit it |
| Clips | Make and edit Clips: poses, keys, IK and tracks of other Clips |
| Training | Train the model Characters move with from clip sets |
| Colliders | Fit and edit the shape a Body's cloth keeps off, over the model as it plays |
| Scripting | Write Scripts and custom nodes, in Aya or in your own editor |
| Atlas, Gym, Data, Mocap | On the dev server: the map of every move, test scenarios, clip checks, and the camera as mocap |

## Play a Character

Press W and watch the Character set off. Hold Shift to run at a wall and it vaults; run at a ledge and it climbs.
The picker at the right of the top bar chooses another Character, and File > New makes one from a preset.

Move with the keyboard, a gamepad or the touch stick. F1 in the viewport shows the controls; the Input tab in
Properties lists what each key and button does and lets you change it.

Not sure where to start? Open [the Archer](examples.md) and loose a few arrows.

## Find anything

F3 searches every command, menu, datablock and clip by name. F1 over a panel opens this manual at its page; over a
button it explains the command the button runs.

## Projects

Your work is a project, as a .blend is in Blender: its name is in the top bar, with a dot while it has unsaved changes.
Hover the name to see where it is kept; click it to rename the project. Properties > Project keeps what it is: its
author, version, licence, copyright, website and description.

- File > New starts a project from a template: General, or a Character preset such as Runner.
- File > Open opens one of your projects or an example. Folder opens a project kept in a folder on disk.
- File > Save (Ctrl S) writes your changes. File > Save As saves them as a new project and opens it.
- Unsaved changes are kept as recovery snapshots while you work; File > Recover brings them back.

Reviews are kept apart from projects, in Global, so every project shares them. [Where your work lives](storage.md)
explains the Aya folder that holds them both.
