---
id: viewport
title: 3D Viewport
summary: The scene a Character plays in, its cameras, overlays and onion skins.
order: 5
ui:
  - VIEW3D_MT*
  - VIEW3D_PT*
operators:
  - view3d.camera_set
  - view3d.camera_cycle
  - scene.world_set
  - view3d.overlay_toggle
---

# 3D Viewport

The 3D Viewport plays the active Character in a scene. Scene > World chooses the scene: the park, the studio or the
town.

## Cameras

The camera follows the Character. V cycles the views: follow, first person and top. The Free view stops following and
navigates as Blender's: the middle mouse button orbits, Shift pans, the wheel zooms and Numpad . frames the Character.
View > Cameras > Lock to Character keeps the Free view moving with the Character, as Blender's View Lock to Object:
the angle and distance you set hold while it moves, so a Recording plays back seen from any side.

## Overlays

The Overlays menu shows what the Character is doing: its feet's contacts, the move it picked and why, and the bones
each part of its pipeline changed (Pose Composition). Node Overlays draws what a node sees, such as an aim's target or
a foot's ground probe, for the nodes you select, view, isolate or turn the eye on in a Node Editor.

## Onion skins

While the scene is paused, onion skins show the Character a few moments before and after the playhead, and along every
branch of the Timeline. Their look, spacing and colours are in the sidebar's View tab.
