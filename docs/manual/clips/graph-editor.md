---
id: clips-graph-editor
title: The Graph Editor
summary: Edit a Clip's curves and keys directly, convert between keys, samples and components, reduce keys and smooth.
order: 7
ui:
  - GRAPH_MT*
operators:
  - graph.mode_set
  - clip.convert
  - clip.fold_edits
---

# The Graph Editor

The Graph Editor's **Clip** mode shows the Clip editor's Clip as curves, one lane per channel, as Blender's Graph
Editor does. Channels are grouped by bone on the left; **Only Show Selected** follows Pose Mode, **Normalize** scales
each curve to the same height.

## Keys

Click, Shift click, box (B), circle (C), lasso, column (Alt click) and whole-curve (Ctrl Alt click) select keys.
G and S move and scale them (X for time, Y for value), I inserts, X deletes, Shift D duplicates, Ctrl C and Ctrl V copy
and paste at the playhead. T sets interpolation, V the handle type. H hides channels, Home frames them all.

## A captured take, edited without losing it

A take has a value every frame, too many to drag one by one. The Graph Editor fits a few keys to each curve's broad
shape and shows the capture faint beneath. Drag a key and the difference is added over the capture, so the take's
small detail rides along and the original stays as it was. Reset clears a channel's edit.

## Converting

**Clip > Convert** keeps a Clip as keys, samples or components:

- **Keys** keeps as few Bezier keys as keep it looking the same, measured where you see it: each joint within half a
  centimetre and half a degree, a planted foot within a millimetre. The Archer's take goes from 880 keys to 368.
  Key > Decimate does the same to a Clip already kept as keys.
- **Components** keeps a capture small and editable as a few smooth movements.
- **Samples** keeps a value per frame.

**Unbake** gives back what a conversion replaced.

## Blending and smoothing keys

Key > Blend acts between the keys either side of a selection: **Breakdown**, **Blend to Neighbor**, **Blend to
Default**, **Ease** and **Push Pull**. Key > Smooth runs a **Gaussian** or **Butterworth** filter. Each is a drag that
sets how much, and the redo panel retunes it after.

The **Time Warp** lane at the top belongs to [Timing](timing.md).
