# Aya

## Reviews

The owner leaves review threads on clips and Timeline Recordings. "Work the review queue" means the open threads,
newest batch first unless told otherwise.

- `node scripts/review.mjs list` lists open threads with their pictures. View each picture you are sent.
- A Recording keeps its start state, inputs and settings (`data/global/recordings/<project>/<id>.json`).
  `node scripts/replay.mjs <id>` replays it exactly in Node: `--from`/`--to` print every frame, `--layers` adds the
  gait's clip and the layers on, `--strip file.png` draws a side view to look at.
- `node scripts/render-recording.mjs <id> <out.mp4> --projects a,b [--angles ...]` renders a Recording frame by frame in
  each project, side by side, from views locked to the character, in the owner's Chrome. The same run gives the same
  frames: use it to compare looks (cloth, colliders) instead of real-time capture.
- Find the cause in a replay before changing code. Fix it by design: remove or generalise a rule rather than add a
  parameter or a special case. Replay again to confirm, and look at the strip.
- Run the full gate (`npm test`) before committing.
- Keep the fix beside the report: `node scripts/replay.mjs <id> --branch` adds the replay under the current code as a
  branch "after <commit>" on the Recording, from the same start. `node scripts/review.mjs link <thread>` prints the link
  that opens it in Aya with both tracks compared. A demonstration from its own start is a Recording of its own
  (`recordingOf` in `scripts/recordings.mjs`), attached with `reply ... --recording <id>`.
- For a fix that needs the owner's eye, make a trial: `node scripts/trial.mjs <recording> "<question>" [--set path=json]
  --open` keeps the Recording with the fix replayed beside it in a project of its own (try-<name>, holding exactly those
  settings), opens it in the owner's browser and asks on a thread. Resolved means signed off; a reply says what is
  still wrong. `node scripts/trial.mjs remove <name>` clears it.
- Reply as claude with the cause, the fix, what the replay now shows, the commit and the link:
  `node scripts/review.mjs reply <thread> "<text>"`. Resolve only what the replay confirms. Ask the owner when a
  fix changes how something feels or needs a design choice, such as a model promotion or new behaviour.
