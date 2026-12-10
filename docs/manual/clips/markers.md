---
id: clips-markers
title: Markers and Events
summary: Name moments and spans in a Clip, find footfalls and moves automatically, and fire events the game can react to.
order: 11
ui:
  - CLIP_MT_marker
  - CLIP_MT_marker_context
  - CLIP_PT_markers
operators:
  - clip.marker_add
  - clip.markers_label
---

# Markers and Events

A marker is a named moment in a Clip, a range is a named span. They show along the bottom of the Clip editor and the
Graph Editor, and on the Timeline wherever the Clip played.

- **M** adds a marker at the playhead, **Shift M** a range. Drag or G to move, X to delete, F2 to rename.
- **Ctrl** while dragging anything in time snaps to marker ends.
- **Label Motion** finds them for you: every footfall (L and R), and ranges of gait, posture, jumps, steps and climbs,
  with the reason in each note. Found markers are hollow; edit one and it becomes yours.

## Events

A marker can fire an **event** as the Clip's time passes it: a footfall that plays a step sound, a `released` that
looses an arrow, a range whose value is 1 while it lasts and 0 after. Events fire wherever the Clip plays, inside a
strip or on a Character, and never on a seek, so scrubbing doesn't fire a hundred footsteps.

Ranges also drive the Clip's own nodes. An IK pin applies during its range, eased in and out: see
[Procedural Clips](procedural.md).
