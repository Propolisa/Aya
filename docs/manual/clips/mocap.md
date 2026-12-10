---
id: clips-mocap
title: Capturing with a Camera
summary: Your own movement as motion, from a webcam, phones or videos, live on a Character or recorded as takes.
order: 3
ui:
  - MOCAP_PT*
operators:
  - mocap.layer
  - clip.record
---

# Capturing with a Camera

No suit, no markers: point a webcam at yourself and wave, and the Character waves back while it walks. Record, and
the wave is a Clip. Aya reads your body, hands and face from the camera picture in the browser; no video goes to an
online service. The Mocap workspace runs on the dev server, which also relays phone cameras on your network.

![Live in the Mocap workspace: the camera with what it reads, the Character copying it](../../media/mocap-live.png)

There are three ways in, all ending in the same kind of Clip:

- **Live**: the camera drives the Character as you play. Good for gestures over walking.
- **Recorded takes**: Record keeps the video and what was read, as a Clip on a strip.
- **Videos**: footage you already have, read frame by frame with the most careful settings.

One camera gets you far. Two or three cameras, or phones propped around you, see what one cannot (a hand behind
your back, how far forward you leaned) and place you in real metres.
