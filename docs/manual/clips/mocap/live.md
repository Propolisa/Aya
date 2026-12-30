---
id: mocap-live
title: Live on a Character
summary: The camera drives part or all of the Character while you play, with gestures held where your hands touch.
order: 1
ui:
  - MOCAP_PT_layer
operators:
  - mocap.layer
---

# Live on a Character

1. Open the Mocap workspace. With no camera on, the Mocap editor walks you through it: choose what to capture, then
   **Start Camera**. With no Character playing, the project's default plays. The header picks the camera; the
   sidebar (N) holds how it is read (resolution, Mirror, Engines) and Several Cameras; the footer shows how fast it
   runs and what it holds.
2. Press **Add Mocap Layer** (the sidebar's Layer tab). The playing Character gets a Mocap layer from the Wave and Gestures preset: your arms
   and fingers drive its arms and fingers.
3. Walk the Character as usual, and wave.

## Choosing what the camera drives

**Body Match** (in the header, or Custom in the Mocap editor's first step) shows the body from the front, a slider
per part from **Animation** through **Your pose** to **Your touches**:

- **Animation** leaves the part to the Character's own motion.
- **Your pose** copies each bone's direction and keeps the Character's own proportions.
- **Your touches** also keeps what your hands touch: a hand is placed where yours is relative to your chest, face or
  hips, scaled to the Character, the joints between bending naturally.

The presets are Wave and Gestures, Full Body, Hands Only and Face. **Root** says whether the Character walks where you walk
(Recorded) or stays where the game puts it (In Place).

## Seeing only the capture

Set a 3D Viewport to **Mocap** (beside Play and Clip in its header) to see only what the capture streams, on a copy of
the Character with the playing Character's Body Match and Paint Capture. A badge says **Live** while the camera runs,
**Reading** with its progress while a video or take is read, or that nothing streams. Choose how it plays:
**Standing**, the capture alone; **On Clip**, over the Clip at the playhead; or **Over Play**, which turns the view to
Play, where the capture plays over the game.

## Painting what the camera takes in

**Paint Capture** in the Mocap header paints on the playing Character what the camera drives, as Weight Paint does,
blue none to red all: each bone (a wrist carries its fingers) and each region of the face, a dot on it (brows, eyes,
nose, cheeks, mouth, jaw). The live Character shows it at once, and Record keeps it as the take's Clip's Influence,
bones and face regions alike, every channel still captured.

Paint Capture and Body Match set the same thing. Body Match shows each part at its bones' painted mean, "painted" in
its tip where they differ, and moving its slider brings them to it, darker bones staying darker. Painting starts from
Body Match's parts. A preset, or **Even Out Capture Paint**, gives every bone its part's share again. How a part
follows (your pose or your touches) and the root are Body Match's alone.

## Gestures read by what they touch

Cover your eyes, put a finger to your lips, salute, put your hands on your hips. A hand near your face or body is
drawn onto the same spot on the Character, the nearer the more, so the gesture reads the same on any proportions: a
tall Character's hand still lands on its own mouth. The footer lists the contacts as it sees them ("right hand:
mouth").

![A hand over the mouth, held on the Character](../../../media/mocap-gesture.png)

**Your touches** holds what the hand touches; **Your pose** follows the camera exactly. Thumb and index touching stay touching: an OK sign or a pinch reads as one.

## When the camera loses a joint

**Unseen Joints** says what a hidden joint does: **Infer** puts it where it most likely is given the rest of you,
**Runtime** gives it back to the Character's own motion, **Hold** keeps it where it was last seen.

**Mirror** only flips how the camera picture is shown. Your right hand always drives the Character's right hand.
