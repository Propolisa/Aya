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
take is a Clip, `mocap/<take>` in Global's clips, on a strip at the playhead, body, fingers and face together.
**Perform At** records at a slower pace, steadier and sharper on a webcam, and plays back at full speed.

**Keep Video** (on by default) keeps the video beside the take, so it can be read again later with better settings.

## What a take keeps

A take keeps every channel as captured: the video, every landmark read from it (the face's whole mesh among them), and
its Clip's body, face points and blend shapes on Aya's own skeleton and face, never on a Character's. Any Character
plays it, retargeted as it plays. What Paint Capture left out is kept as the Clip's Influence, so changing it brings
those parts back.

### Motion Quality

The captured channels are the source. Every quality a Clip plays at is made from them:

| Quality | Where it is kept | What it is |
|---|---|---|
| Full | the Clip, as its capture | every channel as captured |
| Default | the Clip, as its data | compressed once as the take is kept, indistinguishable from the capture |
| Draft | this device, made when first played | the fewest components, the lightest to play |

Pick one in Preferences > Interface > Motion. A quality not made yet plays the next finer one there is, and asking for
it makes it, so the next play has it. Each quality is keyed by the captured channels it was made from: read the take again and
every quality is made again from them, never played stale. Data you edited keeps your edit.

Editing a captured Clip (curves, keys, IK, poses) edits its data, which is then yours: it plays as edited at every
quality. Keep as Components with a quality bakes that quality into the data the same way. Either way the captured channels stay,
and Unbake makes the data again from them, dropping every edit and bake since. Undo also works.

## Read videos you have

Drop videos on the Mocap editor, or **Open Video**. Each is read frame by frame with the heaviest model, so a video
reads better than live. Videos of one moment from several cameras become one take when their names say so:

- `rooftop.mp4` is the main camera, `rooftop-1.mp4` and `rooftop-2.mp4` the cameras beside it;
- `rooftop_left.mp4` names a camera by its label in your rig.

Other videos open **Import Videos**, grouped by when they were filmed and how long they run. Drag a video to the
take it belongs to, then read them all in one go.

## Read again

**Re-read from Footage...** (the Clip menu) reads a take again from its video in place, so every strip and link to it
stays: at Live (as recorded), Balanced, Best, or your own settings. Best reads every frame of every camera with the
heaviest models and smooths forward and backward over the whole take, so the feet slide less and nothing lags.
The redo panel shows the checks (grade, foot slide, jitter) before and after; Ctrl Z takes it back.

## Judge it

A take shows in the Data workspace (set `mocap`) with its checks: foot slide, jitter and floating, so you see where a
take needs work before you shape it.

![A take in the Data workspace](../../../media/mocap-take.png)
