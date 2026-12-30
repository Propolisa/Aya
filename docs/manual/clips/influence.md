---
id: clips-influence
title: Influence and Weight Paint
summary: Choose which bones a Clip moves and how much, by painting on the body, and whether it adds to or replaces the motion under it.
order: 9
ui:
  - CLIP_PT_influence
operators:
  - clip.influence_set
  - clip.influence_paint
  - clip.influence_clear
---

# Influence and Weight Paint

A wave should move the arm, a little of the shoulder, and none of the legs. A Clip's **Influence** is a weight from
0 to 1 for every bone, and a **Blend**:

- **Replace** puts the Clip's pose in place of what is under it, by the weight.
- **Add** adds the Clip's change from its first frame, so a nod plays over whatever the head was doing.
- **Auto** (the default) adds when the Clip moves only part of the body, and replaces otherwise.

## Paint it

**Weight Paint** (Alt W, or the 3D Viewport's header) paints the weights on the body, in Blender's blue to red.
Draw, Add, Subtract or Blur, with a Weight, a Strength (Shift F) and a Radius (F). Ctrl subtracts, Shift blurs. The
Clip plays as you paint, so you see the shoulder ease in as you brush it, and each stroke is one undo. The Influence
panel's sliders set exact values.

Strips and a Character's Clip layer multiply their own weights by the Clip's influence, so a soft edge painted once
stays soft wherever the Clip plays.

A Clip with a face also has a weight per region of the face (Brows, Eyes, Nose, Cheeks, Mouth, Jaw), in the Influence
panel's Face section: a region at 0 leaves its points and blend shapes to what plays under it. Paint Capture keeps
what it left out of a take this way.
