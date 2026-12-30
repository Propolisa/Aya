---
id: timeline
title: Timeline and Reviews
summary: Everything a Character plays is kept on the Timeline: scrub back, play it again, try a setting in the past, and send a moment for review.
order: 4
ui:
  - TIMELINE_MT*
  - GRAPH_MT*
operators:
  - screen.animation_play
  - timeline.record
  - timeline.save_recording
  - timeline.submit_review
  - timeline.report_moment
---

# Timeline and Reviews

The Timeline keeps every frame a Character plays. Drag its playhead to go back; the scene shows that moment as it was.

## Play back and play on

The play button plays back what the Timeline keeps, from the playhead. Moving the Character again plays on live from
the moment shown, as a new branch of the timeline.

## Trying a setting in the past

Change a setting while the playhead is in the past and the Timeline works out what would have happened from there,
beside what did. Settings that only change how you look at the scene, such as the camera, do not do this.

Changing the scene's world clears the Timeline, after asking first.

## Recordings and reviews

Choose a range by dragging on the Timeline, then Save as Recording keeps it. Submit for Review opens a report on the
range: a picture of the moment, camera angles, tags and what you noticed, typed or spoken.

From a gamepad, hold View (F8 on the keyboard) to report the last few seconds without a mouse.

A Recording renders a frame at a time, as Blender renders an animation: `timeline.render_frame` steps it on and reads
the frame as it is drawn, however long that takes, so the same Recording gives the same pictures every run. With the
view locked to the Character at an angle (`view3d.view_lock`), `node scripts/render-recording.mjs` renders one in
several projects side by side, to compare a setting's look.

The Time's Playback Sync chooses how much motion a frame drawn plays. Real Time keeps up with the clock; Every Frame
plays a 1/Fixed Rate step each frame, however long it takes to draw, as Blender's Play Every Frame, so a take is the
same steps on every run. Record can film the take too: each frame as drawn, as an MP4 in media (Ayascript's
`record video=true`, then `stop`).
