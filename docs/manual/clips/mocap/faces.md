---
id: mocap-faces
title: Faces and Hands
summary: Capture expressions and fingers, and play a face on any Character, with or without blend shapes.
order: 4
ui: []
operators:
  - face.edit
---

# Faces and Hands

Every take records the face as the camera sees it: 478 points measured from your neutral face, the 52 standard
ARKit blend shapes, and the head's turn. A Character with matching morph targets plays the shapes by name
(`eyeBlink_L` and `EyeBlinkLeft` both work).

## A face on any Character

A Character without blend shapes still plays the face through its **face cage**: a mesh fitted to its face from a
picture taken straight on, with the skin near it bound to follow. Adjust it in the **Face Cage** editor (View > Edit
Face Cage): select points, G to move, S to scale, Shift X to mirror the change across the face, and watch **Result**
beside it play the face live. **Reach** sets how far from the cage the skin follows, so a hood or hair stays put.

**Procedural Eyes** (in the [Characters](../../characters.md) manual) follow your tracked irises too.

## Fingers

Each finger bends at its three joints as yours does, within a hand's range, so a fist closes and an open hand
spreads. A finger the camera loses rests as a relaxed hand has it.

## See it without a Character

The Clip editor's **Blueprint** panel draws the Clip at the playhead on no Character: the face mesh, the body's bones
and the strongest shapes, to check what was captured before anything plays it.
