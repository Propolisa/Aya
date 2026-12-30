# Debug bridge

A design, not built. A running game and Aya joined, so a moment in the game can be opened, understood and changed in Aya.
One contract for Babylon.js, Godot and Unity. Facts marked (measured) or (read) were checked; (inferred) were not.

## The decision

**The game sends what goes into the runtime. Aya works out the rest by running the same runtime.** Debug values are not
streamed. Three reasons:

- It is exact. Sophie from the water game, played 40 s in Node with her World's answers taped, replayed from the first step
  with a difference of 0 in place and pose (measured, same runtime on both sides).
- It shows everything. The graph's values, layers, plan, joint trace and stroke choice are all there, at any past step,
  including what nobody thought to log.
- It is cheaper where it matters. A step's inputs and World answers are about 2 KB of JSON, 220 bytes compressed. One
  `inspect()` as JSON takes 4 to 6 ms in the game (measured), a third of a 60 Hz frame.

The game also sends each step's result (place, heading, pose). Aya always draws that, so the view shows what happened even
where the replay is wrong, and it is what the replay is checked against.

Debug values are the fallback: when Aya cannot run the game's runtime, it asks the game for `inspect()` while paused.

## What goes in

The tape is taken in `GameCharacter.update`, the one place all engines pass through (it is transpiled). Per step:

| Kept | Why |
| --- | --- |
| `dt` as stepped, the frame's real time, the frame's number | `update` cuts `dt` to 1/20 s, so the real time is lost today. Several steps may share a frame |
| the Intent as the runtime was asked it, camera ray included | already kept by `startRecording` |
| every World answer: query, arguments, answer | the scene is the game's. Any function on the World is taped, not a list: the water game adds one of its own, `room` |
| which World object answered | the runtime keeps a ground cache per World, and the water game makes a new one as she is carried |
| calls between steps: `teleport`, `launch`, `goTo`, `playClip`, `stopClip`, `swap`, `dress` | not in a recording today. The water game launches her when she is set down in water or comes out of a dive |

At the start, and every 5 s: a snapshot. Once per session: the package data **as played** (the water game edits its cameras
after loading), the model's hash and the runtime's hash.

### Aya gives the same World answers

Aya replays with a tape World: a query is answered with the newest answer the tape has for those arguments, up to that
step. It copies no scene. `exports/equivalence/recorded.js` does this for the C# tests, strictly in order. It becomes one
shared module, `src/motion/game/tape.js`.

### One fix needed first

`runtime.save()` is not the whole state. The ground the body has sensed (`sensedGround`, kept 0.5 s) and its clock are left
out. So a replay from the middle of play asks for ground the game had cached and never asked again.

- Replays from steps 300 and 600 went wrong, some within a few steps (measured).
- With the game loading its own snapshot at that step too, replay was exact, except where rounding put the 0.5 s limit on a
  step boundary (measured by changing `dt`).

The fix: the live samples and their clock become part of the saved state. `GameCharacter` also needs `save()` and `load()`
of its own, for what it holds beside the runtime: a goal, its route, playing Clips, an easing pose. This helps every
Recording that starts mid-play on ground that moves or depends on the body.

## When the runtimes differ

| Case | What Aya does |
| --- | --- |
| Another package version | Nothing special. The data comes from the game, and the model is found by hash or fetched from the game |
| Another runtime, JavaScript | Runs the game's own `aya-runtime.js`, in a sandboxed frame. The water game patches its copy, so this is a normal case |
| Another runtime, C# | Runs its own and says the versions differ. Where the replay leaves the game, values come from the game by `read` |

**Divergence** is found by comparing each replayed step with the game's result, within the tolerances of
`exports/equivalence/compare.js` (0.1 mm, 1e-4 rad, 1e-3 of a turn). JavaScript against JavaScript should be 0. C# differs
in the last bits, so it needs the tolerance.

- The Timeline marks the first step that is off, and the stretch after it is hatched. Graph values there are labelled "replay".
- It names the likely cause: runtime hash differs, or the first World query the tape has no answer for.
- The replay starts again at the next snapshot, so one fault does not spoil the session.

## The contract

`src/motion/game/debug-contracts.js`, in zod as `contracts.js`, carried to C# by the same generators.

```js
const Step = z.object({ n: int, frame: int, elapsed: number, dt: number, intent: Intent, world: int,
  asked: z.array(z.tuple([z.string(), z.array(z.unknown()), z.unknown()])), calls: z.array(Call),
  out: z.object({ at: Vec3, heading: number, pose: Numbers }), after: z.array(Change).optional() });
const Snapshot = z.object({ n: int, state: z.unknown(), at: Vec3, heading: number });
const Change = z.object({ by: z.string(), at: Vec3.optional(), pose: Numbers.optional() });
```

| From the game | Holds |
| --- | --- |
| `hello` | protocol number, game (random id for this run, name, engine), what it can do (`hold`, `load`, `try`), its Characters |
| `character` | key, package data, model hash, runtime hash; again after a swap |
| `steps`, `snapshot` | as above, for watched Characters; the others send only `out`, a few times a second |
| `moment` | "look here": a step, sent when the player presses the game's debug key |
| `value` | the answer to a `read` |

| From Aya | Does |
| --- | --- |
| `welcome`, `watch` | protocol agreed; which Characters to tape |
| `hold`, `step` | pause, go on, one step |
| `load` | puts a Character at a snapshot |
| `package` | edited data, the message `live.js` sends now |
| `try` | plays inputs from a snapshot under other data, beside the game (below) |
| `read` | `inspect()` now |

- **Versions**: one protocol number. Unknown messages and fields are ignored, so a new Aya works with an old game. A
  different number is refused, with both named.
- **Numbers** JSON cannot hold (infinity, a missing height) are written as text, so they come back as they were.
- **Handedness**: everything is in the axes `GameCharacter` takes and gives. Godot and Unity already convert at their edge
  (`World.Canonical`). The bridge converts nothing. A snapshot's `state` is opaque, handed back as it came.
- **Several at once**: every message names a game and a Character. Steps are numbered per Character. Another Character
  nearby is just a World answer (`characters`), so one can be replayed without the rest.
- **The game's own changes**: a game that alters the result says so with `debug.changed('fissure shift', { at })`, and
  Aya draws both, named. Changes to the Intent before `update` can be named the same way. The water game does both. An
  unnamed change to the drawn bones is not seen.

## Transport

The contract needs only an ordered channel of messages. There are two, and a file.

| Where the game is | Channel |
| --- | --- |
| Same browser, same address as Aya | BroadcastChannel, as `live.js` |
| Anywhere else: another port, a Godot or Unity game, a phone | WebSocket to a relay. The game and Aya both dial it |
| No connection at all | the file from phase 1, dropped on Aya |

The relay is part of the dev server. For Aya as a static site it is one small script, `aya-bridge.mjs`, run on the game
developer's machine. A page on another port cannot use BroadcastChannel, and a browser game cannot listen for connections,
so there is no way round a relay there. An https Aya reaching `ws://127.0.0.1` works in Chrome, may ask permission, and may
fail in Safari (inferred). WebRTC is left out: it needs a relay to connect anyway.

Godot and Unity use .NET's `ClientWebSocket` (inferred to work under IL2CPP; a Unity WebGL build would need its own).

## What the person can do

- **Watch**: the game is a source in the Timeline, like Play. The viewport shows the game's pose, on the taped ground where
  it has no level. The Node Editor lights from the replay.
- **Pause, step, scrub**: scrubbing is Aya's alone and the game plays on. Pause holds the game if it gave a `hold`, else
  only the Character.
- **Jump to Aya**: the debug key opens that step in Aya. **Jump to the game**: Put Here loads the step's snapshot into the
  Character. The scene does not go back, and Aya says so.
- **Change a setting**: sent as `live.js` sends it, taken by `swap`. The Timeline marks the step it took effect.
- **Branch under changed settings**: the body will go where the tape has no answers, so **the game plays the branch**. It
  makes a second, hidden Character from the snapshot, steps it in its own scene a few ms a frame, and sends the steps back
  as a branch. No scene is copied. The scene is as it is now, not as it was, and the branch says so. With no game
  connected, Aya replays on the tape and stops the branch at the first question it cannot answer.

A World may depend on whose it is: the water game's looks for ground from the player's own height. For `try` the game gives
`worldFor(character)`. Without it, branches are refused.

## Cost and safety

- **Off**: one test of a null field a step, as `recording` is today. No wrapped World, no copies, no socket.
- **On**: about 150 KB/s for one Character at 60 Hz. A snapshot is 50 KB and takes 1.1 ms (measured), hence only every 5 s.
  The tape's own cost a step is not measured. Its budget is 0.2 ms.
- **Replay**: 5 ms a step for Sophie swimming, in Node on a busy machine (measured). One swimmer can be followed live, in a
  worker. Several cannot, so only the watched one is replayed.
- **Shipped builds**: the socket code is a separate file, `aya-debug.js`, that a game imports only in development. In C# it
  compiles only in debug builds. An export marked for release leaves it out.
- **Local only**: the relay answers this machine alone, though the dev server itself is open to the network. Aya asks
  once before a new game may connect, naming its address. Another device needs the pairing code phone cameras use (`server/camera-relay.js`). Nothing goes to any other server.

## Phases

- **1. The black box.** The game keeps the last 30 s and saves them to a file when asked. No connection, all three engines.
  The 30 s ring is the right first step: it needs the tape, the snapshots and the fix above, which everything later stands on,
  and it finds faults by itself. `aya-game-recording` grows to hold it, and `scripts/game-recording.mjs --runtime=<file>`
  turns it into a Recording, now with readouts, which the Timeline already opens.
  *Check*: a 30 s ring taken mid-swim replays with a difference of 0 under the game's runtime. One from C# replays within
  tolerance. Off, the frame time is unchanged.
- **2. Open it in Aya.** Drop the file on the Timeline. Aya replays it in a worker, with divergence marks, the frame times as
  a series, and the stroke shortlist as a readout. Works on the static site.
  *Check*: a file from the patched water game opens with no divergence. With one World answer altered, the right step is named.
- **3. Live, one way.** `hello`, `steps`, `moment`, the relay. Babylon.js and Godot together, so the contract is not shaped by one.
  *Check*: both games at once, watched for 5 minutes, no divergence. Killing either end leaves the other running.
- **4. Control.** `hold`, `step`, `load`, `package`; Unity joins.
  *Check*: load a snapshot in the game, repeat the inputs, reach the same place.
- **5. Branches.** `try`, played by the game.
  *Check*: a branch with no change equals the original in a still scene.

## The swimmer who rolls

She swims straight ahead at full speed, rolls past 100 degrees and leaves her course. `scripts/swim-upright.mjs` reproduced it
in open water (worst 136 degrees), and the cause was in the water forces (`water.js`). It took a script written for it and
five rounds of runs. With the bridge it would have gone:

1. **Black box.** The player sees it and presses the key. The replay prints roll, tilt and stroke for each step, and gives
   the step the roll starts. The tape itself answers two questions there: was she pushed (a `room` answer that is not the
   place asked about), and was the ask really straight (`plane.bends` and the camera both reach the Intent).
2. **In Aya.** Scrub to that step. The shortlist shows whether a rolling stroke was chosen, and by how much it won. If it
   was, the fault is in the choice. If a level stroke played and she still rolled, it is in the water forces.
3. **Live.** Swim until it happens, watching roll against the turn asked. Useful if it is rare.
4. **Control.** Put her back 2 s before, again and again, in the real scene.
5. **Branches.** Change the cost of tilt in the trial, and see from the same moment whether she holds her course.

Phases 1 and 2 would have been enough to find it. The rest make a fix quicker to judge.

## The water game's wishes

| Wish | Answer |
| --- | --- |
| Last 30 s, saved by a key | Phase 1. The game picks the key |
| Bit for bit | Yes for JavaScript with the game's own runtime. C# within tolerance |
| Mode, chosen cycle | Free: already in the state and `inspect()` |
| Roll, tilt, turn asked against made | Free: worked out from the replay, shown as Timeline series |
| The shortlist with its costs | Replay works it out again, but the runtime drops it at the step it decides. It must keep the last one for `inspect()`: a small change that helps every swimmer |
| Real frame times | Taped. Cloth is not: it is replayed at those frame times, so a fault above 60 frames a second should come back, but not bit for bit |
| The game's own changes marked | `debug.changed`, if the game calls it |

## Reused and new

- **Reused**: `startRecording` and its format, `game-recording.mjs`, `recorded.js`, `compare.js`, the messages of `live.js`,
  `swap`, the Timeline's tree, branches and Recordings, camera pairing, the C# generators.
- **New**: `tape.js` and the ring, `debug-contracts.js`, `debug.js` (the session), the relay, a socket each for Godot and
  Unity, a game as a Timeline source, divergence marks, the Allow prompt.

## For the owner to choose

1. May Aya run a game's own runtime file, sandboxed, once that game is allowed? Without it, patched games replay only in Node.
2. Should the black box be on by default in development builds? It would catch faults nobody was waiting for, at the cost above.
