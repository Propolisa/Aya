---
id: mocap-faces
title: Faces and Hands
summary: Capture expressions and fingers, and play a face on any Character, with or without blend shapes.
order: 4
ui:
  - FACE_PT*
  - FACE_MT*
operators:
  - face.edit
  - face.fit
---

# Faces and Hands

## Capture your face

1. Open the Mocap workspace and pick **Face** under Capture yourself. The 3D Viewport turns to the Character's face.
2. Press **Start Camera**. Sit close, lit from in front, and hold a relaxed face for the first second: expressions are
   measured from it.
3. The Face editor, under the 3D Viewport, shows the result in **As Played**. The first time a model plays a face, Aya
   fits it, which takes a while on a slow graphics card. The editor says so while it runs.
4. Press **Record** (Shift R) to keep the performance as a Clip, or **Open Video** to read one you have.
5. Press F2 in the Clip editor to give the Clip a name.

## The Face editor

Open it from any 3D Viewport with View > Edit Face.

- **Fit to Face** fits the face again. Your pins are kept.
- **Settings** (N) holds the rest:
  - **Intensity**: how strongly expressions play. 1 is as performed.
  - **Reach**: how far from the face the skin follows, so a hood or hair stays put.
  - **Eyes**, **Mouth** and **Lashes**: added where the model lacks them. A model with no teeth needs Mouth before it
    can open its lips.
  - **Identity**: sliders for the shape GNM found, such as the teeth.

## When a part of the face moves wrong

Expressions move the skin through the **face cage**, the mesh of points drawn over the face. Where it misses, move it:

| To | Do |
|---|---|
| Move points | Click or box select them, then G, or drag |
| Scale them | S |
| Move their neighbours too | O, the wheel sets how far |
| Change both sides at once | Mirror (Shift X), on by default |
| Hold a point to a place, as a lip corner | Turn on Pin, click the point, then the place |

The Cage menu lists them all with their keys.

## What a take records

| Engine | Records | Best for |
|---|---|---|
| GNM, fast | expression, eyelids, gaze, head and neck | live, the default |
| GNM, most exact | the same, in more detail | reading a take again |
| MediaPipe Face Mesh | 478 points and the 52 ARKit blend shapes | models with their own blend shapes |

Pick one in the Mocap sidebar (N) under Engines. Each eye opens and shuts by itself, so winks play. Any face plays on any
fitted Character. ARKit blend shapes also play a model's own by name (`eyeBlink_L` and `EyeBlinkLeft` both work).

GNM plays what it can fit. It holds the shape of an expression and its soft folds, not fine frown lines.

## In a game

Clip > **Play in Games** adds the Clip shown to the Character's Game Clips, and a game plays it by name:
`character.playClip('smile')`. See [Exporting to a Game](../../exporting.md).

## Fingers

Each finger bends at its three joints as yours does, within a hand's range, so a fist closes and an open hand
spreads. A finger the camera loses rests as a relaxed hand has it.

## See it without a Character

The Clip editor's **Blueprint** panel draws the Clip at the playhead on no Character: the face mesh, the body's bones
and the strongest shapes, to check what was captured before anything plays it.
