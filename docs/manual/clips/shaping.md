---
id: clips-shaping
title: Shaping Motion in 3D
summary: See motion as onion skins and Motion Curves, then drag the curves, brush them, and reach across joints and time.
order: 6
ui:
  - VIEW3D_PT_onion_skins
operators:
  - view3d.onion_skins
  - clip.curves_set
---

# Shaping Motion in 3D

The arc a hand makes is what the eye reads, so Aya lets you edit the arc itself. Pull the Archer's throwing hand
higher and the elbow and shoulder follow; the keys underneath are rewritten for you, in whatever form the Clip keeps.

![Onion skins and Motion Curves on the Archer's take](../../media/motion-curves.png)

## See it

- **Onion Skins** (the Overlays) show the Character a moment before and after the playhead, the past and future each in its own
  colour (set in the sidebar's View tab).
- **Motion Curves** (in the Onion Skins panel) draw where the joints go over that span. **Curves Of** picks the
  joints that move most, the Clip's most active channels, or the joint selected. Dashes are equal steps of time, so
  long dashes are fast and short ones slow, and a tube is thinner where it moves faster.

## Drag it

The **Curve Tool** says what a drag does:

- **Point**: drag a control point to move its joint at that moment, or a handle to change its speed through it.
  Click the curve to add a point. The ring at a point turns the joint about its own axis.
- **Grab** pulls the curve from wherever you grip it; **Move** pulls with the grip sliding along.
- **Smear** slides the motion along its own path, so the joint arrives earlier or later.

G, S and R move, scale and turn about the chosen point, with axes and typed numbers as everywhere. G twice slides the
point in time.

A drag on the body itself, with Proportional Editing off, is **Auto IK**: the chain from the bone up bends to follow,
and the wheel lengthens or shortens the chain.

## Reach in space and time

Two toggles in the 3D Viewport's header decide how far an edit spreads, as Blender's Proportional Editing:

- **Proportional Editing** (O): joints near the one you move follow, by a falloff. The wheel sizes it; Connected
  Only (Alt O) measures along the bones.
- **Temporal Editing** (Shift Alt O): frames near the one you edit follow, so lifting a hand at one moment lifts the
  moments around it too. Alt wheel sizes it.

The reach shows as a heat gradient on the curves and a span on the rulers. When you let go, the change is folded into
the Clip, adding a key only where the motion would otherwise stray past the Tolerance (0.5 cm and 0.5° by default).

## Edit one movement alone

A Clip's motion splits into **components**: the few movements it is made of, like "the throwing arm swings" or "the
hips turn". Select > Component (or the numbered chips over the Graph Editor's channels) limits edits to one, so you
reshape that movement and leave the rest alone.
