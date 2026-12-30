# Swimming

Swimming in Aya comes from the swim set: the clean strokes of swimmers that GEM-X read from Underwater Torpedo League
games. The games stay outside Aya. Only the motion comes in (`data/mocap/swim`, NVIDIA Open Model License, commercial),
on SOMA's neutral body, with no faces, body shape or pixels.

## How it plays

Nothing moves or turns a swimmer but its own strokes on the water. The `swum` travel method (`motion/water.js`) takes the
pose of each moment as 222 patches of skin on the bones, each pushing still water as it sweeps: pressure drag along its
normal, friction along itself, and some water carried with it. The body's place and turn follow from the momentum of body
and water together. It surges on a pull or a kick, glides between, and slows as the water has it: 26 N holds a straight
glide back at 1 m/s.

A swimmer steers with the same strokes. Each limb can feather, edge on or flat, and pitch its palm or sole to send its push
aside, as a scull does. Every step the four limbs' grips and pitches are chosen, within reach, to push the body toward the
way asked and turn it there. A limb that is not sweeping cannot steer.

A limb pushes only while it sweeps back faster than the body already goes, so strong and quick strokes carry a swimmer
fast. The method's `power` (2.5 for the Swimmer) exaggerates them as fins do: each limb pushes as if it swept that much
faster, so the body still moves when, and only when, the limbs drive it. The tempo answers the speed asked (±35%).

The model keeps what each stroke can do in water: the way it carries the body and how fast, worked out as the model is
built by swimming it from rest (`reachOf`). A full push asks the speed the strokes reliably reach (`gaitScale`), a sprint
1.7 times it, which asks for all they have.

The `tracks` synthesis (`motion/tracks.js`) plays one stroke at a time, once through as it was recorded, then warps into
the next, entering it where its pose lies nearest. What comes next is chosen by what would happen: the 12 likeliest strokes
are each swum on for a second from the body as it is, its momentum and all, and of those that go best as asked the one
played longest ago is taken, so every stroke that serves comes round. `motion/swimming.js` holds what is water's own in this.

Which strokes are likeliest is ranked by hand (the asked speed, the turn left to make, the attitude they were recorded in,
head first the more so the faster) or by a learned ranking, where the synthesis's `weights` names one (`motion/rank.js`). Two
small networks put a situation and a moment of a stroke in one space, where nearness is how well that moment does what is
asked from there. A situation is the pose and where it is heading, how the body moves and turns, and the ask, all in the
body's own frame. Its labels come from the water: `src/training/rank/label.mjs` drives swimmers at random and swims 32
strokes on for 2 s from each situation, and `tools/learn/rank.py` trains on the outcomes.

A body in water plants no foot: a foot that pauses is neither held in place nor stood on.

## What is asked

An ask is a curve through moments, each holding any of a set of terms (`motion/asks.js`), for any kind of motion. The velocity
is what is asked now. An Intent's `wants` are moments ahead, `{ at: seconds, ...terms }`, as a planner sees them coming; between
two, each term goes over from the one to the next. Its `rates` ask a term to go on changing while held. Without a plan, the
way goes on bending as the stick has been bending it.

The terms all motion shares are `way`, `speed`, `facing` and `pose`. A pose is a hint: where any of nine joints would be from
the hips, weighed with the rest and never forced. A kind of motion adds its own with `defineTerm`, saying how it goes from one
moment to the next, how far a body is off it and how the ranking is told it. Swimming adds `roll`, how far the back is turned
about the way the body goes.

The velocity's `rise` (m/s) asks up or down. Asked no rise, the stick steers in the camera's frame: pushed ahead it goes the
way the player looks, up or down too, and jump or up held rises, sneak or down sinks. At the surface a look less than 24° down keeps it there. Asked no roll, the body rights itself; Q and E, or
the shoulder buttons, held roll it left and right, and let go it comes upright again. Left idle, it drifts a moment, then
slowly comes to rest: upright, facing the way the camera looks, its arms low before it. At rest its strokes shrink, their fine
motion first, to a slow sway, and grow only as far as it has yet to turn itself. A State Machine state of no Clip with `floats` puts the body under the surface as
it goes in (3.5 m for the Swimmer, whose hips lie 2 m over the swim set's floor), and it then swims at any depth, stopped by
walls and shores.
Nearly upright, it plays only the strokes named in the tracks' `resting` setting (each its clip @ its start), picked by eye
for loose, low, even hands and a level head; without any, the calmest by their numbers.

A Character that also walks swims by a mode (docs/motion-graph.md): it goes on as the Swimmer where the `water` it reads is over 1.25 m
deep, and comes back under 1.05 m. Going in on its feet it pushes off the bottom while that is in reach, about 250 N for 0.6 s along
the way asked, so it lies flat within 0.7 s; its first stroke is tried ahead like any other. Near the surface the camera stays over
the water, and goes under once the body is deep enough for the eye to stand over it there too.

The Swim Camera preset stands `over` 30 degrees above the way she goes, looking down along her back. The eye alone is raised:
she still swims the way aimed, and the tilt aimed stays the player's. Under the surface the eye comes closer, down to
`closest` of the distance, before it sinks.
The Swim Camera preset glides at the body's average pace (`patience`), so a stroke surges ahead of the view and the view
eases after. A second after the player last turned it, it swings back behind the body's travel, up and down too, banking into
turns; it may look up at the body from 75° under level, stays under
the surface while the body is, and opens 30% wider at full speed.

`node scripts/swim-course.mjs` is the benchmark to improve against: the Swimmer driven through the Pool's seven rings in
order, each at its own depth and angle, speed and roll. It sprints between them. It reports the time, each ring's split with
the body's roll and pitch as it crossed, rings missed and touched, the clips played and how far the spine lies off the way
at speed, keeps the Recording `try-swim/course` and writes `data/exams/swim-course.json` and captions in
`data/exams/swim-course.srt`. One run is a throw of the dice, as strokes follow on
from one another: `--starts 9` swims it from nine places by the start and gives the middle run and the range, to compare
versions by. An elite player would take about 80 to 100 s.
`node scripts/render-recording.mjs course out.mp4 --projects try-swim --angles none --follow` renders it as the Swim Camera
sees it.

`node scripts/swim-exam.mjs` drives the Swimmer as a player would: every stick direction, sudden 90° and 180° changes
of way, a circle, a figure eight, stops, a slow swim and a burst. It measures travel against the ask, the time to
speed, turn rates, roll and pitch speed and attitude changes, beside the same measures on the swim set's swimmers, and
keeps the Recording `try-swim/exam`. It swims in the Pool's open water. Per part it counts the strokes played, and a free drive (`REACH_MINUTES`, 10 by
default) counts the share of all strokes it encounters: motion no ask reaches is dead storage. In 10 minutes it meets
45% of them, in 40 about 70%.

The `try-swim` project holds the Swimmer. `node scripts/swim-check.mjs` plays it in Town's lake (ahead, a curve, a
stop, back) and keeps the Recording `try-swim/swim`.

## From the games to the model

1. `gemx-test/probe/swim_clean.py` keeps each person's clean spans of each game's GEM-X output:
   - active: a limb turns over at least 1 rad/s over a second (the camera person at the wall is refused);
   - its own track is good: the trunk and at least two limbs are read with confidence. Another swimmer in front costs nothing
     by itself;
   - no one holds it: no other swimmer's hips within 0.6 m;
   - steady: no limb joint strays 6° from its smoothed path;
   - gaps under 0.3 s are bridged, spans under 1 s dropped.
   A limb hidden for a while is completed from the rest of the body, as swimmers seen whole move (`limbs.py`): within 2 to 8°
   of the truth on a game it never saw. Each span notes how much of it was completed.
   A handheld camera turns every swimmer in view alike: its turn, rebuilt from the turn all players share each frame
   (low-passed at 2 Hz, its drift over 10 s left), is taken out of every body's orientation. The kept joints are low-passed at 4 Hz and the body's turn at 2 Hz (zero-phase Butterworth, as swim kinematics
   labs filter at 4 to 6 Hz), which takes out GEM-X's frame noise. The root path comes from the strokes themselves
   (`hydro.py`, below).
2. `tools/datasets/swim_bvh.py <swim dir>` copies the spans and their measurements into `data/mocap/swim`.
3. `node src/training/pipeline/run.mjs --out swim --sets swim --clean` trains the swim export. Swim clips are cut into
   strokes by the phase of their leading limb motion (`strokes` in `corpus/analysis.js`), not by fixed windows, since
   every swimmer strokes at a tempo of their own. Swimming that repeats no stroke (turns, lunges, reaches) is cut in pieces
   played as recorded, the last half second eased round into the frames before (`corpus/clip.js`), so every clean stretch
   can play. Each stroke is fitted with no harmonic above the source's 4 Hz
   bandwidth (`strokes: 4` in `retarget.js`), so no harmonic carries noise.
4. `node src/motion/build.mjs --pipeline <the Swimmer's Pipeline>` builds its model.

## Heading and rotations

A body lying down faces along its spine, the way its front faces (head first prone, feet first supine), not by the hips'
axis, which rolls with every stroke (`facingYaw` in `corpus/analysis.js`). Rotation tracks unwrap through half turns so
a stroke's fit never rings across a wrap.

## The clips' own root paths

The games' cameras are not yet solved, so the observed paths ride the camera. Each clip's path is simulated instead, as in
play but whole and once, before it comes into Aya:
the posed SOMA mesh, cut to a 911 vertex low-poly mesh, pushes on still water. Each face facing into its motion feels
pressure drag ½ρ·Cd·A·(v·n)² (Cd 1.0) and skin friction (Cf 0.004), and carries added mass along its normal. The body is
75 kg, neutrally buoyant, with no fins. A face's push along the body's travel is doubled (`TRACTION` 2, its grip on the
water) while drag resisting travel is left as it is: so calibrated (`probe/calibrate.py`), simulated speeds meet the
observed on the rehearsal game's camera-solved swimmers (median ratio 1.06, from 0.81 without).

## Shortcuts to remove

Each is marked `SHORTCUT` in the code.

| Shortcut | Why | Remove when |
| --- | --- | --- |
| Root paths simulated from the strokes | The cameras are unsolved | The camera-solved pass runs: the observed paths replace them, and check the simulation |
| The hips' turn rides the unsolved camera (`retarget.js`) | Same | Same |
| A stroke's rise goes on across, the bob kept around 1 m (`swim_clean.py`) | The BVH's root only places the clip: in play the water moves the body | The root path is needed again |
| A recorded stroke's own turn is taken as made by it (`water.js`) | The hips' turn is read from video, not simulated | The body's whole turn balances in the simulation |
| A feathered or pitched sole is not shown (a palm is, by the Hands layer) | It steers in the water only | The pose turns the foot as it steers |
