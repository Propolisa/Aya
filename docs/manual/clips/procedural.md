---
id: clips-procedural
title: Procedural Clips
summary: Give a Clip inputs, IK, look-ats and events so it answers the game, as the Archer's bow draw aims wherever you point.
order: 12
ui:
  - VIEW3D_MT_pose_pin
  - VIEW3D_MT_pose_space
operators:
  - pose.pin
  - pose.unpin
  - pose.space_switch
  - clip.bake
---

# Procedural Clips

A recorded draw always aims at the same spot. The Archer's draws wherever you point, bends at the waist to shoot
uphill, and lets go exactly when you release the button. It is still a Clip, with a handmade pose at its heart, but
it has a small graph of its own that the game feeds.

![The Archer's bow Clip, drawn](../../media/clip-bow.png)

## How the bow Clip works

**Inputs** are what the Clip is told each frame. The bow has `aim` (where the arrow points), `draw` (how far the
string is pulled), `held`, `pitch` and `shoot`. Each has a default, so the Clip still plays alone in the Clip editor,
where the Preview panel sets them by hand.

**Time** comes from an input, not the clock: the Clip's time map follows `draw` in **charge** mode, so the Clip is as
far along as the string is pulled. Its `looses` setting fires the `released` event when the draw lets go.

**Layers** run over its pose, in order:

1. **Aim Bend**, a small Clip whose time follows the aim's pitch, bends the waist up or down.
2. **Aim Spine**, a Look At, turns the chest and head onto the aim.
3. **Bow Hand** and **String Hand**, two Two Bone IK layers, put both hands on the arrow's line, elbows toward poles
   along it.
4. **Follow Through** carries the string hand back along the jaw after the loose.
5. **Hands** blends three poses (grip, hook, release) by how firmly the string is held.

**Outputs** are the pose and the `released` event. On the Character, a Projectiles node flies an arrow on that event.

Open the bow in the Node Editor to see the graph, and change any layer as you would a Character's.

## Pins and space switching

Animators pin a hand to a rail or a foot to the floor for part of a move. In Pose Mode, **Pose > Pin** holds the
selected hands and feet over the time selection (or the selected range marker): a Two Bone IK of the Clip's own, its
target fixed where the limb was, eased in and out so nothing jolts. It is kept on a range marker, so retiming the
Clip carries it along.

**Switch Space** at the playhead hands the hold to a bone (the hips, chest, head or a wrist), the Clip or the world,
aimed where the limb is at that moment, so the switch never pops. **Unpin** lets go.

## Baking

**Bake** writes what the graph does into plain frames, and mutes the layers (or removes them, with Clear
Constraints), as Blender's Bake Action. Do this for a Clip that should play the same everywhere, and keep the live
graph for one that must answer the game.
