---
id: mocap-takes
title: Recording and Reading Takes
summary: Record a take with its video, read videos you already have, and read any take again more carefully later.
order: 2
ui: []
operators:
  - clip.record
  - mocap.import_videos
  - mocap.take_reread
---

# Recording and Reading Takes

## Record

In the Mocap workspace the Clip editor sits under the video. Press **Record** (Shift R) and perform. Stop, and the
take is a Clip in Global's `recorded` clips, on a strip at the playhead, body, fingers and face together.
**Perform At** records at a slower pace, steadier and sharper on a webcam, and plays back at full speed.

**Keep Video** (on by default) keeps the video beside the take, so it can be read again later with better settings.

## Read videos you have

Drop videos on the Mocap view, or **Open Video**. Each is read frame by frame with the heaviest model, so a video
reads better than live. Videos of one moment from several cameras become one take when their names say so:

- `rooftop.mp4` is the main camera, `rooftop-1.mp4` and `rooftop-2.mp4` the cameras beside it;
- `rooftop_left.mp4` names a camera by its label in your rig.

Other videos open **Import Videos**, grouped by when they were filmed and how long they run. Drag a video to the
take it belongs to, then read them all in one go.

## Read again

**Re-read from Footage...** (the Clip menu) reads a take again from its video in place, so every strip and link to it
stays: at Live (as recorded), Balanced, Best, or your own settings. Best reads every frame of every camera with the
heaviest models and smooths forward and backward over the whole take, so the feet slide less and nothing lags.
The redo panel shows the quality before and after; Ctrl Z takes it back.

## Judge it

A take shows in the Data workspace (set `mocap`) with its checks: foot slide, jitter and floating, so you see where a
take needs work before you shape it.

![A take in the Data workspace](../../../media/mocap-take.png)
