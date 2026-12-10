# Clip authoring

Block out a move on a few bones, then shape its trajectory in 3D with onion skins and Motion Curves. Every kind of
Clip data edits the same way. This note is the shared design; the board "Aya architecture and clip authoring" draws
where it sits, and `docs/motion-graph.md` is the model it runs in: a Clip of any format is a source of channel
tracks, and a strip, a Clip layer and an influence are one compose node.

## The flow

1. **Block out.** Pose mode in the 3D Viewport (Ctrl Tab, as Blender's, or Pose Mode in its header) on the Clip
   editor's Clip: click a bone to select it, R rotates, G moves the root, I keys the selected bones at the playhead
   (Alt I removes), T sets their keys' interpolation. The pose shows at once as the preview's input and is kept only
   when keyed; moving the playhead drops it. A new Clip starts as keys over the Rest Pose. Keying a Clip kept as
   samples or components keeps it as keys first, within the Tolerance, in the same undoable step: a toast says so,
   the redo panel shows the keys and the error, and Unbake brings the original back. Keys show as diamonds on
   the Clip editor's ruler (click one to go there, drag it to move them) and in the Graph Editor.
2. **See it in time.** Onion skins and Motion Curves show the motion around the playhead. A curve's dashes are equal
   steps of time, so long dashes are fast and short ones slow; the tube is thinner where it moves faster.
3. **Shape the trajectory.** Drag a curve's control points or handles, use G S R on one, or brush it. The Clip changes
   in its own format, as one undoable step, and the Timeline replays it.
4. **Choose what it moves.** Paint each bone's influence from 0 to 1 and choose Add or Replace. A Clip moving only
   some bones adds by default.

## Formats: one contract (`src/clips/formats.js`)

A Clip's body is kept in one of three formats. Each exposes it as scalar **channels** over its frames:

| Format | Kept as | Channels | An edit is |
| --- | --- | --- | --- |
| `keys` | Blender-style F-curves: per part and index, Bezier keys | each F-curve | its keys moved, and keys added at the window's ends, the grip and halfway between |
| `components` | principal components, each a cosine series (`spectral.js`) | each component's weight | a Bezier difference added over the component (`spectral.edits`) |
| `samples` | a value per part per frame | each bone's turn from its mean as a rotation vector (3), the root's place (3) | a Bezier difference added over the channel (`edits`, as components keep them) |

```js
defineFormat({
  id, is(data), editsAt,
  frames(data, kind), channels(data, kind) -> [{ id, label, base, curve: number[] }],
  valuesAt(data, f, set, kind) -> body values at frame f, `set` overriding some channels' values there,
  keysOf(data, id, kind) -> its Bezier keys as shown (authored, or fitted), each marked if edited,
  edited(data, shift, { window, at }, ids, kind) -> data with each channel in `ids` changed by shift(t)[id] over the window
    as a warp beside its keys, folded into them by fcurve.js `settled` once the edit is let go,
  keyed(data, id, t, { v, slope }, kind), unkeyed(data, id, t, kind), withKeys(data, id, keys, kind) -> its keys replaced,
  played(data, kind) -> its frames as played, cached by the data object, folded(data, kind) -> edits folded in,
});
formatOf(data), bake(data, to, { fps }, kind)
```

`kind` is the channel kind, `body` by default (`src/clips/channels.js`: `body`, `face`, `shapes`, `hands`). `hands`
keeps each finger bone's way (thumb to pinky, three bones each, `RightIndex1` and so on) as a direction in its palm's
basis. The Clip layer plays it into the Frame's `hands`, which the Character's model poses its finger bones by; the
canonical skeleton ends at the wrists, so fingers are their own kind. Channel ids are a component's index, `Part[e]`
for samples and `Part[index]` (Blender's data path and array index) for keys.

Everything above the formats uses only this contract:

- **Solver** (`curve-edit.js`): a Field (a joint's move over a time window, `curve-tools.js`) becomes channel changes
  per frame by damped least squares on the joints' Jacobian over the leading channels (`leading`: those that move them
  most where the gesture starts). It iterates to the target, measured at the times the channels are keyed, and while a
  drag holds it refines one warm-started step a frame, so release keeps exactly what is shown.
- **Writer**: `format.edited` keeps the change in the Clip's own format, so what you see is what plays.
- **Cage**: a curve's control points are the keys of its leading channels in the span (`keysOf`): authored keys for
  `keys`, keys fitted to the broad shape for the others. Moving the cage solves the difference, and the cage is fitted
  again from the result.
- **Playback** (`program.js`, `spectral.js`): sampling a Clip goes through `formatOf(data).valuesAt`, edits included.

## Key reduction (`src/clips/reduce.js`)

Convert to Keys (Reduce Keys on a Clip already kept as keys, Key > Decimate in the Graph Editor, `clip.convert`) keeps a
Clip's data as few Bezier keys as keep it looking the same. Error is measured where it is seen, as AAA compressors do:
each joint's place in cm and turn in degrees, after the whole chain above it, half that at the head, hands and feet, and
0.1 cm on a planted foot. The defaults (0.5 cm, 0.5 degrees) leave no visible change.

- The fewest pose times are found exactly (a shortest path, as Salient Poses does): each segment's two slopes are fitted
  by least squares on its own (fcurve.js `fitSlopes`), so segments are independent. Then each part gives up the keys it
  does not need (Blender's Decimate), unless Poses keys every part at every pose, and handles are aligned wherever that
  still fits, so they break only at an impact.
- A Clip kept as keys never gains keys: its own are taken out, or it is fitted anew, whichever keeps fewer.
- Nothing is smoothed unless asked. Smooth First low passes the motion (Butterworth, zero phase) before keying. The redo
  panel's readout gives keys before and after, the worst error, and how many pose times hold motion above 6 Hz.
- Keep (on) keeps what it was for Unbake; off, it is folded.

On the CMU run 135_07 (368 frames) the defaults keep 113 pose times and 7653 keys, worst 0.26 cm and 0.34 degrees, planted
feet within 0.1 cm; the Archer's take goes from 880 keys to 368.

## Loops (`src/clips/loop.js`)

The Clip panel's Loop row shows how far the Clip's end is from its start, with its travel left out (where the root goes
over the ground and the way it turns to face): the worst joint's place in cm and turn in degrees, and how much its speed
jumps at the seam. Its lamp is green within the Tolerance, yellow within four times it, red beyond; a speed jump is
judged against the joint's own largest change from one frame to the next. Clip > Loop holds two operators. Find Loop
Points marks the trim pair that loops best, at least one cycle apart (on the same foot's footfalls when Label Motion
has marked them), as computed markers 'loop in' and 'loop out' that the Clip's ends snap to. Match Loop cuts the Clip
to those markers when it has them, then spreads its end-to-start difference across it as an edit: the pose's eased in
by a falloff (in the redo panel), the velocity's over the last quarter second, so the last frame flows on into the
first with no jump in pose or speed. Unbake takes it off. With no markers and a red seam it says how far it moved frames
and to Find Loop Points first.

## Auto Keying

As Blender's, the record button beside the Clip editor's transport (and Clip > Auto Keying) keys a pose change at the
playhead, in the same undoable step: R and G, and the Pose menu's changes. All Changed keys every bone changed, Only
Available only the bones the Clip keys already. A drag that edits the Clip's curves (Auto IK, Temporal Editing) writes
them as before. A Clip kept another way is kept as keys as it keys.

## Proportional and Temporal Editing (`src/clips/tool-settings.js`, `src/clips/proportional.js`)

What an edit moves is the selection: the bones selected in pose mode (click, Shift click, B box, C circle, Ctrl right
drag lasso, the Select menu's More, Less, Parent, Child, Upstream, Downstream, Mirror and Linked), or the joint gripped.
Two tool settings reach past it, each on its own toggle and falloff popover in the 3D Viewport's and Graph Editor's
headers, as Blender's Proportional Editing:

- **Proportional Editing** (O): joints within Proportional Size of the selection follow it by the falloff. Connected
  Only (Alt O) measures along the bones, Projected from View on the view's plane, else straight through space.
- **Temporal Editing** (Shift Alt O): frames within Time Size of the frame shown follow it by its own falloff, in
  seconds or, with Along Path, metres of each joint's path. The reach shows as a weight paint gradient on the curves,
  an ellipse along the stretch of curve it reaches, and the span on the rulers. Off, the frame shown is keyed alone and
  the curve passes through it to its neighbouring keys. While held, the change rides beside the keys as a warp, so a
  drag stays cheap; let go, it is smoothed through its leading cosine terms and folded in: the keys it reaches move with
  it, and a key is added only where a joint would stray past the Tolerance (in the popover, cm and degrees), so keys
  outside its reach never change. Keys are added as key reduction adds them, each slope fitted by least squares, then
  dropped where the curve holds without them. The Tolerance is one tool setting: Reduce Keys starts from it too, and a
  face shape or component keeps the reducer's shape tolerance.

A joint's weight is its weight in space times its weight in time. The joints just outside the reach on each chain hold
their place, so the edit fades into the body. With Proportional Editing off, a drag on a bone is Auto IK: the chain
from its parent to its limb's base follows (at least two bones, so the head bends the neck and chest), and the wheel lengthens or shortens it. With it on, the wheel sizes
Proportional Size, Alt wheel Time Size. The solver stacks every joint in one least-squares solve over the channels
that move them, drafted live (the Character, ghosts and curves follow while the drag runs) and kept as one undoable
change in the Clip's own format. Bones the Clip's influence leaves at 0 are not edited. On a Clip kept as keys, a bone
it does not key yet is keyed as shown when an edit turns it, as Blender adds its F-curves; one the edit leaves as it was
is not. The change is solved at frames and blended between them, so it is smooth in time whatever keys the Clip had.

## IK (`src/clips/clip-ik.js`)

IK holds a limb's hand or foot on a target, as Blender's IK constraint with a chain of 2. Shift I adds it to the
selected bones' limbs, Ctrl Alt I clears it, and the Pose tab's Inverse Kinematics panel switches each limb and sets
its Influence. A Clip kept another way is kept as keys as IK is added.

It is the Clip's own graph, not a mode of the editor: a Two Bone IK layer per limb reads a point input keyed in the
Clip's `points` data. G on a hand or foot with IK moves its target; moving the body leaves the target where it is. A
straight limb bends the natural way (knees ahead, elbows down and back), else the way it is bent. Arms let the hand
follow the forearm; legs keep the foot's turn.

After every change the limbs' keys are solved again to their targets (`ikSynced`, at each time either is keyed), so
the keys always hold the pose shown. Clearing IK keeps the pose, and a Clip with IK plays the same where nothing runs
the solve. A pose applied or pasted keys the targets of the limbs it poses (`targetsFollow`).

Auto IK is different: a drag with Proportional Editing off solves a chain for that drag only and keeps no target.

The tutorial is `docs/manual/clips/posing-with-ik.md`; the Boxing example (`projects/boxing`) holds its Clips.

## Components (`src/clips/motion-components.js`)

A Clip's core motion splits into components: the principal components of its channels' curves, each channel scaled by
its own range. A component is the channels loading on it most and their bones. Select > Component in pose mode, or a
numbered chip over the Graph Editor's channels, selects its bones and channels and keeps edits to those channels, so a
drag reshapes that motion alone. Any Channel lets an edit use every channel again.

## Graph Editor (`src/clips/graph-keys.js`, `src/clips/ClipGraph.vue`)

The Graph Editor's Clip mode is Blender's: channels by bone on the left (Only Show Selected follows pose mode), the
curves overlaid on one value axis (Normalize scales each to -1..1), keys and the selected keys' handles. Click, Shift
click, Alt click (column), Ctrl Alt click (curve), drag a box (B, C, Ctrl right drag lasso), A, Alt A, Ctrl I, Ctrl
numpad +/-, L, K, [ and ]. G and S move and scale keys or handles (X time, Y value, typed numbers, Ctrl snaps to
frames), Shift D duplicates, X deletes, I inserts, Ctrl right click inserts under the pointer, Ctrl C and Ctrl V copy
and paste at the playhead, T sets interpolation, V handle type, H, Shift H and Alt H hide and show channels, Home and
numpad period frame, N shows the active key. Proportional and Temporal Editing reach keys as they reach joints, and
every change drafts live and is kept through `withKeys`.

## In-betweens (`src/clips/inbetween.js`)

One family of Blender's blends serves two places. In pose mode, Pose > In-Betweens acts on the selected bones at the
playhead and keys them there: Push (Ctrl E), Relax (Alt E), Breakdowner (Shift E) and Blend to Neighbor (Shift Alt E).
In the Graph Editor, Key > Blend (Breakdown, Blend to Neighbor, Blend to Default, Ease, Push Pull) and Key > Smooth
(Gaussian, Butterworth) act on the selected keys, between the keys either side of each run. Each is a drag that sets
its amount, drafted live; click or Enter keeps it, Esc puts it back, and the redo panel retunes it. Turns blend as
quaternions on one hemisphere and stay unit. With Temporal Editing on, Relax smooths the selected bones over Time Size
and folds the change in as a Temporal edit's release does.

## Poses (`src/clips/poses.js`)

A pose is a Clip at one point in time. Being a pose is a property, never a type: a Clip whose span is a single frame
(or a Clip of nodes alone) is a pose, with a Clip's graph, formats and tools. Its data holds one frame of any kinds, the
body and the hands among them, keying only the parts it poses. Its nodes stay live (an IK, a grip target), so a pose is
static in time but parametric through its inputs. It plays in a graph as any Clip layer does.

- **Pose Library** (the 3D Viewport's sidebar, Pose tab, in Pose mode): the poses drawn small. A click applies one at
  the playhead; a drag sideways or Ctrl wheel blends it in by an amount (`pose.apply`), as Blender's Apply Pose and
  Blend Pose. The blend shows while the Clip plays, until a click keys it or Esc cancels.
- **Paste** (Ctrl V, `pose.paste`, and Apply Pose): the pose is evaluated and keyed at the playhead on the parts it
  keys, the selected bones of them when any. Its data is what is keyed; its nodes act only where it plays.
- **Paste Flipped** (Shift Ctrl V, `pose.paste` with `flipped`): the body pasted mirrored, as Blender's: each bone
  takes its partner's turn reflected left to right, the root keeps its place. For a whole Clip or layer stack, the
  `mirror` node does the same as it plays (its `travel` mirrors sideways steps and turns too). Mirroring is a pose
  operation; handedness stays in `src/motion/handedness.js`.
- **Copy** (Ctrl C, `pose.copy`): the pose shown at the playhead, the selected bones or all the Clip keys.
- **Drop** (drag onto the Clip editor, or Shift A > Pose): a strip of the pose held for a second (`clip.strip_add`'s
  `length`), linked, its nodes live and its inputs bound as a Clip's.
- **New Clip from Pose** (`pose.to_clip`): the pose copied with a longer span, its keys and nodes kept.
- **Pose from Frame** (`pose.from_frame`): the Clip shown sampled at the playhead into a new pose, its nodes copied
  live, or baked into it as the Character shows them.

The Archer's hands are three poses (`pose-bow-grip`, `pose-draw-hook`, `pose-release`), and the `bow-hands` Clip
blends them by the string hand's hold.

## Influence

A Clip carries `influence` (`src/clips/influence.js`): a weight from 0 to 1 per bone (1 where none is set) and a blend,
`add` or `replace`; left `auto`, a Clip adds when a weight is below 1 or it has no channels for some bone. Strips and the
Clip layer multiply their own weight by it, through the one blend (`src/clips/blend.js`); a strip adds when it says so
or its Clip does. Painting is a 3D Viewport mode on the Clip editor's Clip, as Blender's Weight Paint (Alt W or the
header's toggle): a brush with Weight, Strength (Shift F) and Radius (F) falloff over the bones on screen (Draw, Add,
Subtract, Blur; Ctrl subtracts, Shift blurs), drawn on the body in Blender's blue to red. A stroke plays as it paints
and is one undoable `clip.influence_set`.

## Conventions

- Blender's keys and words: Ctrl Tab pose mode, I insert key, Alt I delete key, G S R, Shift D duplicate key, K keying
  menu. Header buttons and tooltips name the key (unified input prompts).
- Every change is a command (`defineCommand`), so it undoes, shows in the redo panel and runs from scripts.
- Panels use `LayoutPanel` sub-panels with header checkboxes, as the Onion Skins panel does.
- Nothing jumps: a change animates or eases, motion targets stay continuous.
