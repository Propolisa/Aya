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

1. Open the Mocap workspace and press **Camera**. Pick the camera and its resolution.
2. Press **Mocap Layer**. The playing Character gets a Mocap layer from the Wave and Gestures preset: your right arm
   and fingers drive its right arm and fingers.
3. Walk the Character as usual, and wave.

## Choosing what the camera drives

**Match** shows the body from the front. Click a part to cycle it through Off, Angles and Positions:

- **Angles** copies each bone's direction and keeps the Character's own proportions.
- **Positions** places a hand where yours is relative to your chest, face or hips, scaled to the Character, and
  bends the joints between naturally.

The presets are Wave and Gestures, Full Body and Hands Only. **Root** says whether the Character walks where you walk
(Recorded) or stays where the game puts it (In Place).

## Gestures read by what they touch

Cover your eyes, put a finger to your lips, salute, put your hands on your hips. A hand near your face or body is
drawn onto the same spot on the Character, the nearer the more, so the gesture reads the same on any proportions: a
tall Character's hand still lands on its own mouth. The header lists the contacts as it sees them ("right hand:
mouth").

![A hand over the mouth, held on the Character](../../../media/mocap-gesture.png)

A slider under Match sets each part from **Pose first** (follow the camera exactly) to **Gesture first** (hold what
the hand touches). Thumb and index touching stay touching: an OK sign or a pinch reads as one.

## When the camera loses a joint

**Unseen Joints** says what a hidden joint does: **Infer** puts it where it most likely is given the rest of you,
**Runtime** gives it back to the Character's own motion, **Hold** keeps it where it was last seen.

**Mirror** only flips how the camera picture is shown. Your right hand always drives the Character's right hand.
