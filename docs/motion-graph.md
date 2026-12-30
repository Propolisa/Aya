# The motion graph

Everything that moves a Character in Aya runs as one motion graph: a deterministic function of its data, its state
and its inputs. Played twice from the same state with the same inputs, it gives the same frames (up to float rounding).
The Timeline relies on this to scrub, branch and replay.

```
frame(settings, links, state, inputs) -> (outputs, next state)
```

## The pipeline everyone can hold in mind

```
sources -> adapters -> tracks -> compose -> pose -> outputs
```

| Stage | What it does | Examples |
| --- | --- | --- |
| sources | make motion over time | a Clip in any format (keys, components, samples), the synthesis model, a spring, mocap, a learned policy |
| adapters | make a source fit the Character | retarget to its skeleton, handedness (one boundary), units, frame rate |
| tracks | the interim form: named channels on the skeleton, each a value at a time | a bone's turn, the root's place, a face shape's weight |
| compose | combine tracks over time | time map (start, speed, repeat, ease), blend (replace or add), weight per part (influence, masks) |
| pose | act on a whole pose | forward kinematics, IK and contacts, balance, foot placement |
| outputs | what leaves the graph | the skinned pose, root motion, contacts, and readouts the Timeline keeps (Clip times, spaces) |

A stage that has nothing to do passes through: a Clip already on the Character's skeleton needs no adapter, a
procedural node may write pose directly. The pipeline is the order to think in, not a set of required nodes.

## One composition model

In its simplest form a Clip is a graph of one node: a source over a buffer of keys or samples, giving tracks.
A composite Clip is a smaller graph: each strip a time map, its Clip's source and a blend. The Character's layer stack
is the same blend over the same tracks. So a strip on the Clip editor's timeline, a Clip layer on the Character and an
on-the-fly blend are one node kind with one meaning of weight, mask, influence, add and replace. A Clip played inside
a Character is its subgraph inlined.

A Clip's graph is not limited to tracks: it may hold any node kind, pose ops such as IK, look-at or a foot lock
included. They are the same node definitions, settings and code as in the Character's graph, so a hand held to a prop
in a Clip behaves exactly as it would as a Character's layer, and inlining the Clip changes nothing.

A pose is a Clip at one point in time: the same type, graph and tools, one frame long (`docs/clip-authoring.md`, Poses).

## Clip inputs

A Clip's graph may have inputs, as any graph does: sockets its own nodes read, such as an aim target, a draw amount or
a speed. A time map can take its time from one (a bow drawn as far as it is pulled), an IK node its target from
another (the elbows solved to hold the bow on the aim). Whatever plays the Clip wires them: a Character from its
inputs, drivers or other nodes, the Clip editor from values set in its Preview. Inputs keep a default, so a Clip with
inputs still plays alone, and a Clip with none is the simple case.

A point input may also be keyed in the Clip's own `points` data. Where its player leaves it unwired, the input plays
those keys. IK in a Clip is built this way: a Two Bone IK node per limb reads a keyed target (`docs/clip-authoring.md`,
IK).

## Graphs as functions

Any graph with inputs and outputs can be used as one node, as a function is called: a Group (`src/motion/groups.js`,
as Blender's node groups) and a Clip are the same thing in this respect, a Clip being a group whose source is data. One
interface serves both: named, typed inputs with defaults, and outputs (tracks, a pose, values such as a contact or an
event). So a graph built once (an aim, a bow draw, a reach for a ledge) is used in many Characters, nested in other
graphs, given different inputs each time, and edited in one place. Calls are inlined when compiled, so a function
costs nothing at runtime, and determinism holds because a call has no state but what its nodes declare.

### The interface, in code or in the Node Editor

A graph's interface is plain data, its IR: each socket a name, a type, a default and a description. Code and the
Node Editor are two ways to write the same IR, and each reads what the other wrote.

```js
defineGraph({
  inputs: { glb_links: list(asset('model')), draw: number({ min: 0, max: 1, default: 0 }), aim: point() },
  outputs: { pose: pose(), released: event() },
  ...
});
```

- **Types** are a small registry over the zod schemas Aya already uses: values (number, bool, enum, vector, point,
  rotation), motion (tracks, pose, curve), events, and links (`asset(kind)` for a file such as a glb, `block(type)` for a
  datablock such as a Clip or a Character), each `list(...)`-able. The JSON Schema and the editors' fields derive from
  them, and parsing is kind: defaults filled, the repairable repaired with a warning.
- **In the Node Editor**, a group's Group Input and Group Output nodes list its sockets; adding, typing or renaming one
  edits the IR, as Blender's group interface does. A custom node written in code shows its sockets the same way.
- **Using a graph**: anyone instances it in their own graph and binds each input either statically (a value, or links
  to their own assets, such as their glb files for `glb_links`) or by wiring a node's output to it. A connection checks
  its types; where an adapter fits (retarget a pose, a point to a target) it is offered, never silently applied.
- **Sharing**: a graph saved to a library is linked, not copied, so its author's improvements reach every user, and
  each instance's bindings are its own overrides.
- **Revisions**: every save is a revision; a link follows the latest or locks one, a process keeps a lockfile, and a
  graph forks from any revision (`docs/revisions.md`).

## Modes

A Character can go on as another while something holds: a swimmer in deep water, a glider in the air, a rider when the game says so.
Each of its `modes` names a Character, with its own pipeline, layers and rules, on the same Body; what must hold to go over
(`when`) and to come back (`until`), in the conditions a State Machine reads (speed, seconds in the air, clearance, water,
an action, an input a game gives); a Camera of its own; and how long the pose before takes to be gone each way. The first
mode that holds is taken.

One runtime moves the body at a time (`motion/modes.js`). The one that takes it over starts from the body's place, the way it lies
and its velocity, and what is left of the pose decays on a spring, so nothing jumps. The view eases over to the mode's Camera and
back. It plays the same in the app, in a replay and in every export: the package carries each mode's model
(`modes/<character>.bin`), a Frame says the mode it is in (`root.mode`), and `GameCharacter.launch` lets a body go at any place and
speed, for the mode the place calls for to take over.

## State, named by how it lives

| Kind | Lives | Examples |
| --- | --- | --- |
| settings | in the datablock, edited by commands, undoable | a Clip's keys, a layer's weight, a strip's start |
| linked | by reference to another datablock or file | a strip's Clip key, a Character's model |
| computed | derived from settings and links, cached, never stored | a compiled program, fitted cage keys, a format's channel curves |
| state | per instance, carried frame to frame, snapshotted for replay | a Clip layer's time, an eased facing, where a Clip played alone started |
| ephemeral | within one frame, never kept | scratch poses, a layer frame |
| buffers | large typed data, by reference | samples, component bases, model weights |

## Editing, saving and baking

Authoring and editing are one thing: any Clip, recorded, imported or keyed, opens in the same editors, and every change
is a command on its settings, saved with its datablock (its project, or Global for a shared Clip).

Baking turns part of the graph into a cheaper equivalent, in two ways:

- **Kept**, as a command, undoable and reversible while its source is kept: a composite Clip to data, keys or samples to
  components, edits folded into their base, any format to samples at a rate.
- **By the runtime**, as computed state: a subgraph with nothing dynamic in it (no inputs, no edit in progress) is
  evaluated once into a buffer and played from it, as a compiler folds constants. An edit, a seek of an editor or a
  dynamic input makes it live again. Nothing is stored, so it never goes stale.

## Inputs and outputs

Inputs are time and its step, the players' intent, seeks, and what the world answers when asked (ground, ledges).
Outputs are the pose, root motion, contacts and readouts. Nothing else enters or leaves a frame, so a recorded frame's
inputs and a snapshot replay it exactly.

## Mute, Isolate and Viewer

Three ways to look at one node's part in the motion, as Blender's node editor has, all view state: never saved into the
Character, entering the runtime as one documented preview input that Timeline frames keep, so a scrub shows what played.

- **Mute (M)**: the node is skipped; the motion passes through it.
- **Isolate (I)**: the opposite. Every node that changes the motion is skipped but the isolated ones (Shift I adds
  one): the pose starts from the rest pose and only they act on it. Nodes that only carry or remap motion keep running
  (inputs, travel of the root, adapters such as retargeting and handedness, the output to the model), so the 3D View
  still draws it on the Character. A muted node stays muted. Playing a Clip alone over the Rest Pose is this: the
  Clip's layer isolated.
- **Viewer (Ctrl Shift click)**: one node's output is what the 3D View shows, the rest of the graph running as ever
  after it. It is drawn natively for what the node gives: a pose on the Character's own body, a coefficient node's pose
  as synthesis would give it, an aim's target and line, a Clip source's tracks; a node with no pose shows its value at
  the node. The node and the 3D View's header say which node is viewed; Ctrl Shift click on the output, or Esc in the
  header, returns to it.

Isolate and Viewer change and ease over the layers' blend times, as mute does, so turning them on or off never jumps.
As built: `node.isolate_toggle` (I, Shift I) and `node.viewer_set` (Ctrl Shift click, or Node > Link to Viewer) keep
them in `src/nodes/view.js`; each frame's Intent carries them as `view: { isolate, viewer }` (`src/motion/contracts.js`),
which the runtime reads (`src/motion/runtime.js`): isolated layers by their keys, the rest blended out by the stack, the
joints eased to rest unless Latent Synthesis or a coefficient layer is isolated, and the viewed node's pose shown as the
output's. The Clip editor's Rest Pose isolates its preview's layer (`src/clips/preview.js` previewIsolated). The 3D
Viewport's header names what is viewed and isolated; Esc over it returns to the output (`node.viewer_clear`).

## What a node sees

Any node may emit overlay geometry each frame: what it sees and decides in the scene, such as a ray cast and its hit, a
foot's ground probe, a ledge found, an aim's target and line, a reach's limit, a contact. It is an output like any
other, plain data in world or a bone's frame (points, lines, rays, circles, spheres, capsules, arrows, labels, each
with a role colour from the theme), never read back by the motion, so it changes nothing that plays.

- One overlay renderer in the 3D View draws every node's geometry from fixed buffers updated in place.
- A node's overlay shows when the node is selected in a Node Editor shown, viewed or isolated, or its eye in the Node
  Editor is on; the Overlays popover turns node overlays on as a group. Plain Play draws none.
- Timeline frames keep them with the frame, so a scrub shows what each node saw then.
- Emitting is cheap and optional: a node with no one looking skips it.

As built: a layer gives shapes by `f.see(shape)` while `f.seeing` (`src/motion/layers/sees.js` for an aim); the
runtime asks only the layers and rules the Intent's `view.see` names and places bone-space shapes as the frame ends
(`inspect().overlays`, by runtime key). Host code outside the graph may give its own by `nodeOverlays.emit(key,
shapes)`, asking `nodeOverlays.seeing(key)` first. `src/viewport/node-overlays.js` holds the shape kinds and the
renderer: thick strokes over a dark outline, drawn over the scene from buffers of fixed size, and a few labels. The
readout kept with each frame holds them, so a scrub shows what was seen. Foot Placement draws its ground probes and
planted feet, the aims their target and line, push-out its surface points, balance its support and centre, a rule what
its situation found.

## Custom nodes

A behaviour is built from nodes, never by changing the engine. Built-in nodes and users' own share one definition: an
interface as data and an implementation per language.

```js
defineNode({
  kind: 'ballistic', label: 'Ballistic', describe: '...',
  interface: { inputs: { from: point(), target: point(), power: number({ min: 0, max: 1 }) },
               outputs: { velocity: vector(), points: list(point()) }, state: {} },
  impl: { js: (ctx, inputs, state) => ({ velocity, points }) },
});
```

- **A node is a layer kind** (`src/motion/nodes.js`): it runs where it sits in the stack. Its settings bind each input
  as a Group's are bound: a value, or a wire `{ input: '<node name>.<output>' }`. Its outputs go into the scope by that
  name for the nodes after it, so a Clip's or Group's inputs take them as they take a player's. An output event (a
  Clip's `released`, a node's `event` output) is a value there for that frame and a frame event. Its state is the
  layer's, kept with the runtime's, so a recorded frame replays it.
- **The context**, `ctx` (`NodeContext` in `src/motion/contracts.js`), is all a node reads: `world` (the World:
  ray, sweep, ground, surface, markup, overlap), `time` { dt, t, scale(k) }, `pose` (bone places and turns at the node, points into
  and out of a bone's frame), `character` { at, heading, velocity }, `actions` (value, held, pressed, released,
  heldFor of any action, keys, pad and touch alike), `view` (the player's camera ray), `emit(event, value)`,
  `faceTo(heading)` (the Character's facing from the next step), `prompt(action, text)` (what the action does now,
  shown as its prompt), `camera({ zoom, shake, sway, toward, from, pull })` (the view this frame: turned by `pull` toward
  a point, its eye moved by `pull` to `from`) and `see(shape)` while `seeing`. No DOM, engine or network: a node runs in
  the page, a worker or Node alike. Actions and the camera ray come in the Intent, so a Recording replays them.
- **Slow motion**: `time.scale(k)` asks motion to pass at k (0 to 1) of the Time's scale from the next frame, the
  shares asked in a step multiplied. Steps keep their length; fewer pass a real second, so replays stay exact. The
  Timeline keeps the factor with each frame and plays back at it. A Time Warp value is slowness: `scale(1 / scaleAt(keys, t))`.
- **Props**: an output of type `props` puts things in the scene, `{ asset, at, rotation, scale, bone, points, colour }`
  each: a model file or a shape (box, sphere, cylinder, torus, tube, line), in the world or in a bone's frame as it is
  drawn. The host draws them and moves them in place each frame (`src/playground/props.js`).
- **Built-in nodes** (`src/motion/nodes/index.js`, the Node Editor's Add menu): Action, View Ray, Scene Raycast,
  Smooth, Charge, Face Toward (side on with an offset), Angles, Map Range, Ballistic (its arc traced a ray a step, drawn
  as what it sees), Projectiles, Attach Prop. The Node Editor draws each node's own sockets and the wires its bindings
  name.
- **Actions** a project adds are its Input Action datablocks, bound in its Input Maps as built-in ones are (a key, a
  trigger, the touch Extra Button). The Intent carries every action held, so an Action node reads them and a Recording
  replays them; the prompts it gives show by the action's control on the device in hand.
- **Templates**: a project whose settings say `template` is listed in File > New, and a new project starts as a copy
  of it, its graph, Clips, Scripts and Input Maps all plain data (the Archer).

### Scripts

A user's node is a Script (`src/scripts`): a datablock holding its contract and interface, and its sources as files
beside it, `scripts/<path>.js`, folders and all. The Text Editor lists them as a tree and edits a source in app; Open in
VS Code edits the same file outside, and the dev server's watch reloads it on save. A version that fails keeps the last
good one running, its error on its line.

```js
import { add } from 'aya';
import { arc } from '../shared/arc.js';
export const node = { inputs: { draw: 'number', at: 'point' }, outputs: { props: 'props' }, state: {} };
export function step(ctx, inputs, state) { return { props: [] }; }
```

- **The interface** is edited in the Text Editor's Interface panel and kept on the datablock. A source may declare its
  own (`export const node = {...}`, a plain literal read without running the file); then the source's is used, and a
  datablock's that differs is ignored with a warning and an action to copy it across. A source with no step and no
  literal is a module: helpers the others import.
- **Imports** between scripts are relative paths, and Aya's helpers are `'aya'`; they resolve in place on the same lines,
  so an error's line is the file's. A cycle is reported; an edit reloads what imports the file.
- **Languages**: sources are kept by extension (`sources: { js, cs, ... }`, files `bow.js`, `bow.cs`), each implementing
  the one interface. Aya runs `js`; an export for another engine takes the source of its language and lists the kinds
  that lack one.
- **Editors outside**: a project with scripts gets a `jsconfig.json` that types the context, `step` and `'aya'`
  (`src/scripts/aya.d.ts`): `/** @type {import('aya').Step<{ draw: number }>} */`.

### Example: the Archer

An example project (`projects/archer`, in File > New, made by `scripts/archer-project.mjs`), built only from these
parts. Default's walk and Foot Placement drive the legs. Built-in nodes read the project's fire action and the camera's
ray; Face Toward stands the Character side on to the aim, the feet taking what the spine cannot. A handmade bow Clip on
the upper body takes its time from the draw. Inside it, a bend Clip whose time follows the aim's pitch (Angles, Map
Range) bends the waist, a look-at finishes the aim, and two-bone IK puts both hands on the arrow's line from the head,
their elbows toward poles along it. A hands Clip blends the grip, hook and release poses by the hold. Ballistic traces
the arc, Projectiles flies the arrow on the Clip's `released`, and one small Script draws the bow, its string, the arc
and the reticle. Follow Arrow (a Script) rides an arrow with the view while the loose button stays held and its `on` is set
(the follow action runs `data.toggle` on it), time slowed by its Into and Out Time Warps about the release and the
impact. Its warps show as lanes of the Graph Editor while it is the active node. `scripts/pose-sheet.mjs` plays a Character over a grid of views and actions into measured contact
sheets (the Archer's grid: `projects/archer/.sheets/aim.json`).

## Where work runs

Nothing in a graph or a tool knows where it runs. Heavy work is a job: a pure function of plain-data inputs to
plain-data outputs (its interface, as a graph's), with progress as events. One runner contract runs a job in the page,
in a Web Worker, or as a server job, and a setting or the size of the work picks which, so fitting components to a
Clip (spectral.js), a bake, a model build or a retarget moves between client and server without a change to its code.
Storage is the same: everything goes through the store contract, whichever backend holds it.

## Where Aya stands

- The Character's graph: `src/motion/compile.js` flattens its stages and layer stack into ops each frame runs
  (`runtime.js`); the Node Editor (`src/nodes`) shows it.
- Clip formats are sources behind one contract (`src/clips/formats.js`) that yields channels.
- A composite Clip compiles to ops (`src/clips/program.js`); it and the Clip layer place partial poses by one blend
  (`src/clips/blend.js`), with influence as a weight per part.
- Retargeting happens when the corpus is read (`src/corpus`); handedness converts in one module
  (`src/motion/handedness.js`).
- The interface (`src/motion/interface.js`): socket types, the IR, `defineGraph` and bindings. A Group's and a Clip's
  `inputs` are the scope their layers read: a target in space `input` or `aim`, a layer's weight by `input`, a Clip's
  time by its `time` map (`follow` or `charge`). A Clip's own `layers` run after its tracks in the Clip layer, which
  binds its inputs; a Character's own inputs are the Intent's `inputs`, so a Recording replays them. Groups nest, each
  layer called within every group it is in; a Group or Clip that would use itself plays nothing there, reported with
  its path (`src/core/cycles.js`). A charge's time map fires its `looses` event output as a frame event (`output`,
  its name and value). `formOf(inputs)` gives the fields the Clip editor's Preview edits (view state, by Clip).
