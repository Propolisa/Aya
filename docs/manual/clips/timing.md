---
id: clips-timing
title: Timing, Time Warp and Loops
summary: Retime spans of a Clip, slow a moment down without touching its keys, and make a cycle loop seamlessly.
order: 10
ui:
  - CLIP_MT_time_warp
  - CLIP_MT_loop
operators:
  - clip.span_retime
  - clip.warp_set
  - clip.warp_apply
  - clip.loop_find
  - clip.loop_match
---

# Timing, Time Warp and Loops

Timing is most of what makes a move feel heavy or light. Aya gives three ways to change it.

## Retime a span

**Ctrl drag** on the Clip editor's or Graph Editor's ruler selects a span of time. Drag its ends to move it; **Alt**
drag an end to stretch or squeeze what lies inside, keys, markers and strips together. **R** ripples, so everything
after moves along. The same works on a strip's ends and on the Graph Editor's box of selected keys.

## Time Warp

A Clip's **Time Warp** is a curve of how slowly each moment plays: 1 is normal, 2 is half speed, 0.5 double. The
keys stay where they are, so you can slow the release of an arrow to a crawl and still edit the release itself.

In the Graph Editor's Time Warp lane, **I** keys the warp at the playhead and a drag sets how slow. Alt on a span of a
captured Clip writes the span into the warp, easing in and out so nothing jolts. **Warped Time** (Shift W) shows the
Clip as it plays; off, a badge says played time differs. **Apply Time Warp** bakes it in, as Blender applies a
modifier.

## Loops

The Clip panel's **Loop** row says how far the end is from the start, with travel left out: the worst joint in cm
and degrees and the jump in speed, green when it loops cleanly.

1. **Find Loop Points** marks the trim that loops best, a cycle apart, on the same foot's footfalls when they are
   marked.
2. **Match Loop** cuts the Clip there and spreads the remaining difference across it, so the last frame flows into
   the first with no pop in pose or speed.

Unbake takes it off again.
