---
id: clips-posing
title: Posing and Keying
summary: Block out a move in Pose Mode as in Blender, key it, reuse poses from the Pose Library, and refine with in-betweens.
order: 4
ui:
  - VIEW3D_MT_pose
  - VIEW3D_MT_pose_transform
  - VIEW3D_MT_pose_clear
  - VIEW3D_MT_pose_animation
  - VIEW3D_MT_pose_inbetweens
  - VIEW3D_MT_pose_context
  - VIEW3D_PT_pose
  - VIEW3D_PT_pose_library
  - CLIP_MT_auto_keying
operators:
  - pose.mode_toggle
  - pose.select
  - pose.rotate
  - pose.translate
  - clip.key_insert
  - clip.key_delete
  - clip.key_interpolation_set
  - pose.apply
  - pose.copy
  - pose.paste
---

# Posing and Keying

A shrug takes a minute: three poses, keyed half a second apart. Aya poses the way Blender does, so the keys you know
work here.

## Block it out

1. **Clip > New** in the Clip editor makes an empty Clip, played alone over the rest pose.
2. **Ctrl Tab** over the 3D Viewport (or Pose Mode in its header) enters Pose Mode.
3. Click a bone to select it: Shift adds, A selects all, Alt A none. B, C and Ctrl right drag select by box,
   circle and lasso; the Select menu adds Parent, Child, Mirror and more.
4. **R** turns the selected bones, **G** moves the root. X, Y or Z keeps to an axis (again for the bone's own axis),
   a typed number is exact. Click or Enter keeps it, Esc puts it back. Alt R and Alt G clear them.
5. **I** keys the selection at the playhead. A pose you don't key is dropped when the playhead moves.

Move the playhead and pose again. **T** sets the keys' interpolation: Constant to block in steps while timing, then
Bezier to see it move. **Up** and **Down** jump between keys, and keys show as diamonds on the Clip editor's ruler,
where a drag moves them in time. Alt I deletes the keys at the playhead.

**Auto Keying** (the record button by the Clip editor's transport) keys each change as you make it.

## The Pose Library

The sidebar's Pose tab lists the poses in your project and Global, drawn small. A pose is just a Clip one frame long.

- **Click** one to apply it at the playhead; **drag sideways** to blend it in by an amount.
- **Ctrl C** copies the pose shown, **Ctrl V** pastes it, **Shift Ctrl V** pastes it mirrored left to right.
- **Pose from Frame** makes a new pose from the Clip at the playhead; **New Clip from Pose** makes a Clip from one.

The Archer's hands are three poses (grip, hook, release) that her bow Clip blends between as the string is drawn.

## In-betweens

Pose > In-Betweens works on the selected bones at the playhead, as a drag that sets how much:

- **Push** (Ctrl E) exaggerates the pose away from its neighbours, **Relax** (Alt E) eases it toward them.
- **Breakdowner** (Shift E) slides between the keys before and after.
- **Blend to Neighbor** (Shift Alt E) moves toward one of them.

For a limb that must hold its place, turn on IK: [Posing with IK](posing-with-ik.md).
