---
id: clips-composing
title: Composing with Strips
summary: Build a Clip from other Clips on tracks, as a video editor builds a film: layer, mask, trim, loop, blend, nest and bake.
order: 8
ui:
  - CLIP_MT_strip
  - CLIP_MT_add
  - CLIP_MT_add_pose
  - CLIP_PT_strip
operators:
  - clip.strip_add
  - clip.strip_move
  - clip.strip_resize
  - clip.bake
  - clip.unbake
  - clip.make_local
---

# Composing with Strips

A nervous guard on patrol: a walk from one clip set, the arms of a cautious take laid over it, and a quick look over
the shoulder added on top. None of these was captured together, and they don't need to be. The Clip editor composes
Clips the way a video editor cuts a film.

## Strips and tracks

Drag a clip from the Library onto the Clip editor and it becomes a **strip** on a track. Strips on higher tracks play
over lower ones. Each strip in its sidebar panel has:

- **Trim** (from, to), **Speed** and **Repeat**. Drag a strip's end to trim or extend it; Alt drag to stretch it.
- **Mask**: the bone groups and bones it moves. The cautious arms mask to the arms, so the walk's legs show through.
- **Add**: a strip that adds its change from its first frame instead of replacing. A breath or a look over an idle.
- **Ease** in and out, so overlapping strips blend from one move into the next.

Mute a strip or a track, or solo tracks, to audition. Every change is one undo.

## Reuse and nesting

A strip follows its Clip by key: fix the greeting once and every scene that plays it gets the fix. **Make Local**
copies it into one strip to change only that use. A strip can play a Clip that has strips of its own, to any depth:
unfold it to see its tracks in place, **Tab** to step inside, and the trail in the header leads back out.

Strips draw by what they hold: data, composite, linked (dashed rim), baked (stripe), additive (+), and red when they
play nothing, with the reason in the tooltip.

## Record onto a track

With the camera on (see [Capturing with a Camera](mocap.md)), **Record** starts a strip growing from the playhead
while the Clip plays on, so you act a face pass over a body you already have.

## Bake

**Bake** turns a strip or a whole composed Clip into plain data that plays the same, ready to ship. **Unbake** brings
the strips back. Composites are cheap to play: a frame of a 1,500 strip film takes about 20 microseconds.
