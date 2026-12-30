# Training

`node src/training/pipeline/run.mjs --out <name>` trains the exports in Node (`<name>-low/medium/high.bin` in
`data/exports`). `TRAINFAST_CACHE` puts its cache in a folder of its own; `data/cache` is shared by every
checkout. `--twins roll` also trains each labelled landing roll from its clip's mirrored twin, the roll alone.

## Mantles with hands, a Neutral idle (2026-11-28)

A rise of 0.45 m or more is a mantle only when a hand bears on the top: a wrist nearly still (under 0.6 m/s), over
the top and within 0.15 m above it, for 0.1 s or more (`hands` on each rise, corpus/analysis.js `mantles`). One
without is a step, however high. Of the live model's 25 mantles 2 had hands on the top; the rest were PARC and
Parkour jumps onto a top and CMU step-ups. A mantle leans onto its hands as a vault swings, so gameplay allows it the
vault's tilt, and the exports spread mantles among themselves. A still stand (4 s without travel or a move) is held as
a cycle of the longest period, kept from idle takes only, so standing plays 100STYLE's Neutral_ID. The pin trains
mantles and steps and adds the still stands (`stands`).

Moves in the medium export:

| | live | candidate (`hands`) |
| --- | --- | --- |
| mantles | 25 (2 with hands) | 29, all with hands, 0.73 to 2.1 m |
| steps | 126 | 158 |
| standing cycles the idle plays | 5 (styled: BigSteps, Followed, Old, Rushed) | 6 (Neutral_ID) |

Played in Node on the Default (character:default) on one frozen tree; every scenario fails both on foot slide, so
the table counts problems:

| | live | candidate |
| --- | --- | --- |
| control: clean but for slide and float (of 93) | 48 | 46 |
| control: floats (s) | 140 (41.3) | 134 (36.0) |
| control: snaps, jerks | 127, 9 | 137, 13 |
| ledges: floats (s) | 86 (20.6) | 41 (12.1) |
| ledges: jerks, geometry, hesitations | 5, 10, 22 | 25, 40, 37 |
| ledges: snaps | 55 | 62 |
| interactions: snaps, floats | 55, 5 | 53, 6 |
| course gym: snaps, floats (s) | 95, 35 (17.7) | 22, 30 (15.9) |
| course gym: goal misses | 8 | 9 |
| feel idle | 36 snaps | passes |

Its mantles put the hands on the top where live leapt onto it. Still behind live: ledges of 0.5 to 0.8 m play the
0.73 m mantle stretched down (a jerk) where a high step fits, hands sink 6 to 8 cm into 0.8 to 1.2 m ledges, and a
start from the Neutral stand picks a sprint start that floats. So the live model stays.

## Drift from the live export

Today's training (2026-11-25) against the live export trained 2026-11-23, both played on today's runtime on the owner's
setup (the Default on Akai with the owner's pipeline; Node gyms, their foot-slide reading left out, which both share):

| | live | today | today, runners pinned | today, belt runs fixed | pinned, built from the Default, rolls |
| --- | --- | --- | --- | --- | --- |
| control gym passes | 51 of 93 | 45 of 93 | 50 of 93 | 46 of 93 | 51 of 93 |
| ledges goal misses (problems) | 3 (128) | 3 (138) | 3 (135) | 3 (145) | 3 (135) |
| climbs goal misses | 2 | 2 | 2 | | 2 |
| course gym passes | 8 of 38 | 6 of 38 | 7 of 38 | 6 of 38 | 7 of 38 |
| full course (course.mjs) | 64 of 64 | 64 of 64 | 64 of 64 | | |

What changed, and what is settled:

- The 2.1 m climb (PARC `climbing_up_down_terrain_002_opt`) begins as the run-up leaps for the wall, its hips 0.24 m
  over standing height. Lifting PARC onto its terrain (b984e72, 6.5 cm) pushed it past the standing-start test (0.2 m),
  and with it no move rose past 1.2 m. A climb may now begin within 0.25 m (`GAME.leap`, export version 5), which
  admits only that climb.
- The medium export spreads each kind's moves evenly, so a few more moves in the full list change which ones it
  keeps. Two goal walks failed on such picks, and the runtime now holds for any picks: a step is no leap (the select
  stage's `room` filter) and walking routes keep to a flight's treads.
- Run-ups gain speed no faster than a body can (11 m/s² over 0.1 s), whatever cycle plays.
- Training built its own model with an empty pipeline, so it lacked the preset's build settings (the covariance
  field, cleaned moves); the table's trained columns played such models. It now builds with the preset Default (model
  version 13). Built from the Default, today's pinned training scores control 51 of 93, as live.
- The last column trains with `--twins roll` (48 rolls in the model), its model built from the preset Default. Its
  rolls play: off the walls gym's 3 m and 4 m towers it drops, rolls and stands. The run that found no roll played a
  model gym-node had rebuilt from the live export, as it did whenever `SOURCE` was left unset; it now refuses a model
  not built from `SOURCE` and names the model and source it plays. Its losses against live are near their limits (a stop float, a stair float, more ledge scenarios
  with a snap but fewer snaps in all), so the live model stays.
- Training with hangs and climb-ups (export version 7): the obstacle labels' hangs are cut at the grab, a hang the jump
  to the edge and a climb-up from the hang onto the top, so they chain. Trained with `--twins roll,hang,climb-up`, the
  climbs gym's walls of 2.2 to 2.8 m all end on top through a hang (live: none), and two 2.2 m ledges reach theirs;
  control 56 and course 8 of 38, as the roll candidate.
- Its losses against live on the owner's setup were drift, not the new moves: a lost Parkour jump, a jumping jack
  picked on a near tie, mantles retrained. The gyms sit so near their thresholds that repacking the live export alone
  (values within 2e-7) flips 3 control scenarios. So training pins the live export whole (`pins.json` `exports`, export
  version 8) and adds only the moves of the kinds it trains (rolls, hangs, climb-ups).
- A climb-up starts once the hands are settled on the top, its face read from them as a hang's end is, and it stands on
  the top from its first footfall there: its float of 1.2 to 1.7 s after a hang falls to 0.2 to 0.3 s.
- A climb-up starts where its hang ends, 0.1 s after the grab (export version 9). Cut 0.15 s later, it began with the
  body already pulled 0.3 to 0.6 m up its arms, so the switch from the hang snapped the hips up (6.4 m/s) and set its
  hands 6 to 22 cm into the wall on six of the climbs gym's lanes. Now the pull-up plays whole (4.2 m/s at most) and
  the hands stay on the top at the lip: one lane's fingers reach 6 cm past the lip's edge. The ledges gym's 2.2 m run
  at 6 m/s then ends while its longer climb-up is still under way (on top with 1 s more).
- Still open: a hang's lead-in is PARC's slow approach played up to twice as fast to meet a run, so the arms snap on
  the way in (5 snaps on the climbs gym) and the jump floats (2 s in all); its take-off mark sits 0.7 s before the real
  take-off. A shorter run-in (`JUMP` 0.2 s) put the hands 26 to 29 cm into the wall at the grab.
- A pin whose file is missing from `data/exports/pins` is skipped with a warning: those sets train unpinned.
- Pinned files are from before compile version 7, so they are read through `restood.js`: each set's people put to stand as
  Aya stands (`stands` in `corpus/retarget.js`) by fixed turns, the rest left as pinned.
- The Bath, Dijon and Dorn fixes (compile versions 2 to 4) undid the runners' twisted collars, flipping toes and
  opposite-signed shoulders and elbows. No channel wraps. Their cycles now blend with the rest, so the runners' own
  faults show in run-ups: Bath P006's thigh into the ground, sprint pose snaps, floats at stops.

What the retrain still needs:

- The runners' faults fixed in their data. Until then the runners' gait cycles can be pinned to the live export's
  (`pins.json`: a per-set pin with its reason, read from the file it names in `data/exports/pins`, checked by
  its SHA-256). That scores 50 of 93, but remains behind live by near-threshold differences in moves both play (a walking mantle's knee snap
  at 0.9 to 1.6 m, a stop float, a stair float).
- The runners' faults, as found: their belt runs were put back over ground at each belt's set speed, so a planted
  foot slid 0.2 to 0.3 m/s and their strides read too few frames on the ground (Bath P006 11% a foot, HOLD at that
  speed 23%). The flight arc then sank a sprint 0.6 m at the wall (`wall-sprint`, Bath P006's cycle at 90 s: a thigh
  13 cm into the ground and 4 jerks). Compile version 6 takes the planted toe's drift out of their travel (jerks 22
  to 16 in the control gym) and the clip checks flag a planted foot that still drifts (Planted drift: Bath P012,
  P017, P024 move on the belt). The Default takes its arms from the
  other sets (`tucked` in the analysis stage), at a run mostly HOLD's, which is one performer; runners elsewhere (CMU's)
  bend their elbows about as the belt runners do. Still open: the stop and
  sprint floats and walk snaps lost play HOLD's cycles in both models, near their limits.
- Then the same comparison on the owner's setup, with no gym worse than live.
