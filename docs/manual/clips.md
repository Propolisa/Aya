---
id: clips
title: Clips
summary: Everything about motion you make or bring in: finding it, importing it, capturing it with a camera, posing and shaping it by hand, composing it from other Clips, and making it respond to the game.
order: 5
ui:
  - CLIP_MT*
  - CLIP_PT*
operators:
  - clip.new
  - clip.open
  - clip.edit
---

# Clips

A Clip is motion. The Archer's bow draw is one, and so is a two-second mocap take of you waving at a webcam, a
punch posed with IK, and a whole fight scene built from other Clips. Whatever made a Clip, the same tools edit it,
and it plays the same way on any Character.

![The Archer's bow Clip on her, drawn to full](../media/clip-bow.png)

## What a Clip holds

- **Motion data**, kept in whichever form suits it, and converted at any time from the Clip menu:
  - **Keys**: Bezier keys per bone, as Blender animates. What you pose by hand starts here.
  - **Samples**: a value per bone per frame. What a capture or a clip set gives.
  - **Components**: the few directions the body moves in, each a smooth curve over time. A capture kept small,
    still edited curve by curve.
- **Tracks of strips**, each strip playing another Clip, trimmed, masked, blended and retimed. A Clip can be data,
  strips, or both, nested to any depth.
- **Its own graph**: inputs (where to aim, how far the string is drawn), layers such as IK and Look At, and outputs
  that fire events. This is what makes a Clip respond instead of only replaying.
- **Influence** (which bones it moves, and whether it adds or replaces), **markers**, a **Time Warp**, tags and
  credits.

A Clip moves more than the body: faces (`face` points and `shapes`), fingers (`hands`) and keyed points such as IK
targets (`points`).

## Where Clips live

Your project's own Clips are kept with the project. Clips kept in Global are shared by every project: takes you
record land in Global, so the wave you captured today is there in every project tomorrow. A clip set such as CMU is
read-only; editing one of its clips makes your own copy first.

## Ways to make one

| You have | Start with |
| --- | --- |
| A move in mind, and a minute | [Posing and Keying](clips/posing.md), then [Posing with IK](clips/posing-with-ik.md) |
| A webcam, a phone, or a video | [Capturing with a Camera](clips/mocap.md) |
| A .glb from an asset pack, or a clip set | [Importing Clips](clips/importing.md) |
| Clips that almost do it | [Composing with Strips](clips/composing.md) |
| A take that is nearly right | [Shaping Motion in 3D](clips/shaping.md) and [The Graph Editor](clips/graph-editor.md) |
| A move that must respond to the game | [Procedural Clips](clips/procedural.md) |

![The Clip editor and the Graph Editor on the Archer's take](../media/clip-editors.png)

The Clips workspace holds it all: the Library on the left, the 3D Viewport playing the Clip, the Clip editor under
it with its tracks and markers, and the Graph Editor beside it with the Clip's curves.
