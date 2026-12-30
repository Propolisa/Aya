// The motion runtime's contracts: the model file a game loads, what a character is asked each frame and what it answers,
// and the world an engine adapter answers. Plain data and no engine types, so a port re-implements only these.
import { z } from 'zod';
import { wantSchema } from './asks.js';

const Vec2 = z.tuple([z.number(), z.number()]), Vec3 = z.tuple([z.number(), z.number(), z.number()]), Vec4 = z.tuple([z.number(), z.number(), z.number(), z.number()]);
const Choice = z.object({ method: z.string(), settings: z.record(z.string(), z.unknown()) });
// a learned network's layers, each y = activation(W x + b), its buffers named: weights row-major (outputs x inputs), f32 or
// int8 with a scale per row (learned/mlp.js)
const Layer = z.object({ inputs: z.number().int(), outputs: z.number().int(), activation: z.enum(['linear', 'elu']), weights: z.string(), bias: z.string(), scales: z.string().optional() });

// the model file: this JSON header, then its binary buffers, named here as glTF names its buffer views. Atoms and terms
// are stored most significant first, so a quality tier is a prefix of the buffer. No keyframes.
export const ModelHeader = z.object({
  version: z.literal(1),
  built: z.string().meta({ description: 'Hash of the project, sources and code that built it' }),
  pipeline: z.record(z.string(), Choice).meta({ description: 'The method and settings each stage was built with' }),
  skeleton: z.object({ names: z.array(z.string()), parents: z.array(z.number().int()), rest: z.array(Vec3),
    orient: z.array(Vec4).optional().meta({ description: "Each bone's rotation its channels turn from, xyzw" }) }),
  channels: z.array(z.string()).meta({ description: 'The drive parameters, in order' }),
  buffers: z.record(z.string(), z.object({ offset: z.number().int(), length: z.number().int(), type: z.enum(['f32', 'i16', 'u8', 'i8']), scale: z.number().default(1) })),
  basis: z.object({ terms: z.number().int(), buffer: z.string() }),
  atoms: z.object({ cycles: z.number().int(), moves: z.number().int(), buffer: z.string(), tiers: z.record(z.string(), z.number().int()),
    index: z.string().optional().meta({ description: 'Per atom: its kind (0 cycle, 1 move), offset and length in the atoms buffer' }) }),
  latent: z.object({ dims: z.number().int(), buffer: z.string() }),
  sources: z.object({ clips: z.array(z.string()), keys: z.array(z.string().nullable()).optional(), sets: z.array(z.string()).optional(), buffer: z.string() }).optional()
    .meta({ description: "Where each atom comes from, for authoring tools: per atom its clip (an index into clips, the export's clip names, keys, their library keys where known, and sets, their clip sets) and its span in that clip, s, as 3 floats" }),
  actions: z.array(z.object({ id: z.string(), atoms: z.array(z.number().int()), axes: z.record(z.string(), z.string()) })),
  covariance: z.looseObject({ buffer: z.string() }),
  contacts: z.object({ buffer: z.string() }),
  styles: z.array(z.object({ id: z.string(), direction: z.array(z.number()) })).default([]).meta({ description: 'Each style as a direction in the latent space' }),
  reach: z.array(z.tuple([z.number(), z.number(), z.number(), z.number()]).nullable()).optional().meta({ description: 'What each cycle can do in water, by its atom, as its strokes push the body there: the way it goes in the frame it was recorded in (x, y, z) and its speed (m/s)' }),
  rank: z.object({ buffer: z.string(), scales: z.array(z.number()) }).optional().meta({ description: "Where the stroke ranking puts each moment of each cycle, by atom (rank.js placesOf), beside its network 'situation'" }),
  networks: z.record(z.string(), z.object({ layers: z.array(Layer) })).optional().meta({ description: 'Learned networks a method runs, by name (decompressor: the latent point into its coefficients), an optional section' }),
  slope: z.object({ channels: z.array(z.number().int()), buffer: z.string(), range: Vec2.optional().meta({ description: 'The grades the fit saw, least and most' }) }).optional().meta({ description: "How each channel's mean changes with the ground's grade" }),
  weights: z.record(z.string(), z.array(z.number())).optional().meta({ description: 'How much each joint of a cycle or a move tells, 0 to 1, by its atom, where its clip measured less than all' }),
  labels: z.record(z.string(), z.object({ quality: z.number(), confidence: z.number(), eligible: z.boolean(), kind: z.string().optional(), states: z.tuple([z.string(), z.string()]),
    contacts: z.array(z.object({ limb: z.string(), from: z.number(), to: z.number(), surface: z.string() })),
    fit: z.object({ height: z.number(), depth: z.number(), fall: z.number(), gap: z.number() }).partial().optional() })).optional().meta({ description: 'The obstacle labels of each labelled move by its id, as move selection reads them (selection/labels.js), an optional section' }),
});

// what the game asks of a character each frame
export const Intent = z.object({
  velocity: Vec2.meta({ description: 'Wanted ground velocity, m/s, world x and z' }),
  rise: z.number().optional().meta({ description: 'Of a body free to go up and down, as in water, how fast up is asked, m/s (down below 0); left out, the stick steers up and down in the camera\'s frame' }),
  wants: z.array(wantSchema()).optional().meta({ description: 'What is wanted at moments, the soonest first (0: now), each any of the terms a body may be asked (asks.js) or a kind of motion adds, as a planner sees them coming: between two, each term goes over from the one to the next. The velocity asked is what is wanted now' }),
  rates: z.record(z.string(), z.number().min(-1).max(1)).optional().meta({ description: 'How hard terms are asked to go on changing for as long as they are held, by id, as a share of their fastest: a roll, to the right above 0' }),
  facing: z.number().optional().meta({ description: "Wanted heading in radians; the velocity's when left out" }),
  action: z.string().optional().meta({ description: 'An action asked for now, by id (a jump, a mantle)' }),
  offer: z.string().optional().meta({ description: "The offer (offers()) the action takes, by its rule's id, as a prompt showed it; the nearest rule of its button when left out" }),
  goal: Vec2.optional().meta({ description: 'A place asked for once, world x and z: a router finds the way there and asks the velocities' }),
  reach: z.number().optional().meta({ description: 'How far the asked velocity holds, m (the distance a router has left to where it stops): what lies further is not traversed' }),
  style: z.record(z.string(), z.number().min(0).max(1)).default({}).meta({ description: 'Style amounts by id' }),
  inputs: z.record(z.string(), z.union([z.number(), Vec3])).optional().meta({ description: "Values the player asks that its layers read by name, wired to a Clip's or Group's inputs: a number, or a point in the world" }),
  actions: z.record(z.string(), z.number()).optional().meta({ description: "The player's actions held now by id, each its value (a button 1, a trigger as far as it is pulled); those at rest left out. Nodes read them (NodeContext actions)" }),
  camera: z.object({ from: Vec3, dir: Vec3, own: Vec3.optional(), look: Vec3.optional() }).optional().meta({ description: "The player's view as a ray: where the camera is and the way it looks (NodeContext view); look: the way the player turned it to, though something holds the eye from there, which a swimmer steers by; own: the way the player turns it to, before what the nodes ask of it (a chase steered by it)" }),
  view: z.object({
    isolate: z.array(z.string()).default([]).meta({ description: "Isolate: the nodes that act on the motion, by the runtime's keys (synthesis, a layer's /<name>, a Group's or a rule's layers by its key or id); every other layer is left out and, unless Latent Synthesis or a coefficient layer is named, the pose starts from rest. None: all act" }),
    viewer: z.string().nullable().default(null).meta({ description: "Viewer: the node whose pose the output shows (a stage by name, a layer by its key), the runtime running on as ever; null or output for its own" }),
    see: z.array(z.string()).default([]).meta({ description: "The nodes looked at, by the runtime's keys as isolate takes them: their layers give what they see as overlay shapes (inspect().overlays), output only" }),
    reset: z.array(z.string()).optional().meta({ description: "Reset State: the nodes whose state starts afresh this step, by the runtime's keys as isolate takes them (inspect().resets counts each layer's resets)" }),
  }).optional().meta({ description: "View state from the editors, never the Character's: kept with each frame so a replay shows what played. Each eases in and out over 0.3 s" }),
});

// what a character answers: local joint rotations (xyzw quaternions, 4 floats per joint), the root's move this frame,
// and events for sound, effects and gameplay
export const Event = z.object({ kind: z.enum(['footfall', 'liftoff', 'contact', 'commit', 'land', 'output']), at: Vec3, part: z.string().optional(),
  name: z.string().optional().meta({ description: "An output's name, as its graph's interface has it (a Clip's released)" }),
  value: z.number().optional().meta({ description: "An output's value (how far a charge had drawn)" }),
  action: z.string().optional().meta({ description: 'The action a commit or land belongs to (mantle, stop)' }),
  rule: z.string().optional().meta({ description: 'The Rule that played it (vault, onto), when one did' }) });
export const Prop = z.object({ asset: z.string().meta({ description: "A model file, or a shape: box, sphere, cylinder, torus, tube, line, text (its text facing the view) or piece (pieces of the Character's own model)" }), pieces: z.array(z.string()).optional().meta({ description: "A piece prop's model pieces by id (NodeContext pieces), laid in the frame of the bone they move with: held by that bone and at its origin, they are drawn where the model draws them" }), along: z.array(Vec3).length(2).optional().meta({ description: "A piece prop's line, two points in its pieces' frame (as their ends give them): with two `points`, the first is laid on the first point and the line toward the second, turned the least from how its bone holds the pieces" }), stretch: z.number().optional().meta({ description: "A piece prop drawn longer along `along` from its first point by this share" }), text: z.string().optional().meta({ description: "A text prop's words" }), tail: z.boolean().optional().meta({ description: 'A text drawn as a speech bubble, its tail pointing down at `at`' }), name: z.string().optional().meta({ description: 'Its name in the scene: a tagged one laid as an item is found, picked up and taken by it' }), at: Vec3.default([0, 0, 0]), rotation: Vec4.optional().meta({ description: 'w, x, y, z' }),
  id: z.string().optional().meta({ description: "Its own among the Character's props, kept while it is given, so it stays one thing in the scene that a hit names; its node's name and its place among the node's props when none" }),
  on: z.union([z.string(), z.number()]).optional().meta({ description: "Held by a thing in the scene, by the id a ray's hit named it by: at, rotation and points in its frame as it is drawn, as an arrow stuck in it" }),
  scale: Vec3.optional(), bone: z.string().optional().meta({ description: "Held by this bone: at, rotation and points in its frame as it is drawn. A finger by its hands part name (RightIndex1 to LeftPinky3) is the model's finger bone, in its own frame, else its wrist" }),
  points: z.array(z.union([Vec3, z.object({ bone: z.string(), at: Vec3 })])).optional().meta({ description: "A tube's or line's points, each in the prop's frame or held by a bone of its own" }),
  radius: z.number().optional(), colour: z.string().optional(), bones: z.record(z.string(), Vec4).optional().meta({ description: "A model's own bones turned, by name" }),
  tags: z.array(z.string()).optional().meta({ description: "Laid in the scene as markup (World answers it): the World's rays and the Character's collisions meet it, a ray's hit carrying its tags and data. For a prop that stands still" }),
  data: z.record(z.string(), z.unknown()).optional().meta({ description: "What a ray's hit on it carries besides its tags: a target ring's points, a label" }) })
  .meta({ description: 'A prop a node puts in the scene: drawn by the host, moved in place each frame' });
export const Frame = z.object({ pose: z.instanceof(Float32Array), root: z.object({ delta: Vec3, heading: z.number(), ride: Vec3.optional().meta({ description: 'How far the hips ride off their steady line now, m, for a view to leave out' }), mode: z.string().optional().meta({ description: "The Character's mode by name (Swim), '' as itself" }) }), events: z.array(Event),
  props: z.array(Prop).optional().meta({ description: "What the Character's nodes put in the scene this frame" }),
  prompts: z.record(z.string(), z.string()).optional().meta({ description: 'What each action offered does now, by its id, as its prompt shows it' }),
  hidden: z.array(z.string()).optional().meta({ description: "The model's mesh pieces its nodes hide now, by id (NodeContext pieces)" }),
  worn: z.record(z.string(), z.number()).optional().meta({ description: 'How many items each Wearable its Body wears shows now, by its id (NodeContext wear)' }),
  hud: z.record(z.string(), z.string()).optional().meta({ description: "What the Character's nodes show on the player's screen now, by label: a score, arrows left" }),
  camera: z.object({ zoom: z.number(), shake: z.number(), sway: z.number(), toward: Vec3.nullable(), from: Vec3.nullable().default(null), pull: z.number(), about: Vec3.nullable().default(null) }).nullable().optional().meta({ description: "What the Character's nodes ask of the player's view this frame: its field of view scaled by zoom (below 1 closer), a fast tremor (shake) and a slow sway of that many degrees each, turned toward a point by pull (0 to 1), and its eye moved by pull of the way to `from` (a chase spot) on the same eased path; the shake and sway turn it about `about` when given (a chased thing kept steady in the frame, the scene shaking about it), else about the eye" }),
  contacts: z.record(z.string(), z.number()).optional().meta({ description: 'The limb ends touching now, by bone, and how firmly (0 to 1): feet down, a hand a layer holds to a target; a retargeted character lands them there too' }) });

/** The world as an engine adapter answers it, querying its live scene; the planner, traversal labels, constraints and
 * quality checks ask nothing else. surface: the highest surface over a point and what it is (an id the scene keeps for
 * it, its tags); overlap: how deep a capsule passes into the solids and the ground (the deepest point, what it is in and
 * the way out of it there), the runtime's items `things` ({ [name]: { at, yaw, size } }) standing where it has them. A ray's
 * hit names what it struck (id) and where that is (frame: { at, turn [w, x, y, z] }); frame(id) is where it is now, for
 * what sticks into it to move with it. sweep: a sphere's first contact along the segment, as five rays (its centre's, then
 * either side, then above and below, at its radius); of contacts at one distance (within 1e-5 m) the earlier ray's.
 * props: the props a Character lays this frame (shapes.js laidProps) in place of the last frame's, met as solids.
 * characters: the other Characters within `radius` m of a place ([x, z] or [x, y, z]): each where it stands, its ground
 * velocity, the circle it stands in and its parts as capsules [from, to, radius] (crowd.js); none where it plays alone.
 * room: the place nearest `at` with room for a swimmer's hips, `at` itself where there is; for water with rock over it or
 * beside it (a cave, a wreck). None: a swimmer meets the ground's columns and the water's edge alone.
 * @typedef {{
 *   still?: number, (its ground does not move: each place is asked for once and kept. Another number once it has changed; 0 or none, it may move)
 *   ground: (x: number, z: number) => number | null,
 *   ray: (from: number[], dir: number[], far: number) => ({ at: number[], normal: number[], tags: string[], data: object | null, id?: number, frame?: Frame } | null),
 *   frame: (id: number) => (Frame | null),
 *   sweep: (radius: number, from: number[], to: number[]) => ({ at: number[], normal: number[] } | null),
 *   markup: (at: number[], radius: number) => Array<{ at: number[], tags: string[], name?: string, centre?: number[], size?: number[], yaw?: number }>,
 *   surface: (x: number, z: number) => ({ height: number, id: number, tags: string[] } | null),
 *   overlap: (from: number[], to: number[], radius: number, things?: object) => ({ depth: number, into: string, at: number[], normal: number[] } | null),
 *   room?: (at: number[]) => number[],
 *   props?: (laid: object[]) => void,
 *   characters?: (at: number[], radius?: number) => Array<{ id: string, at: number[], velocity: number[], radius: number, capsules: Array<[number[], number[], number]> }>,
 * }} World */

/** What a node reads each frame, its ctx (nodes.js, docs/motion-graph.md "Custom nodes"): nothing else, so a node runs
 * anywhere and replays exactly. world: the World above, read only. time: this step and the Character's clock, s, and
 * scale(k): a share (0 to 1) of the Time's scale motion plays at from the next frame, the shares asked in a step
 * multiplied (slow motion: steps keep their length, fewer pass a real second). pose:
 * the pose as it is at the node (bone world places and turns [w, x, y, z] by name, a point into and out of a bone's
 * frame), each joint where the Character's model draws it, in its own proportions. character: where it stands, its heading, its ground velocity and speed, whether it is seated (held by a move, so it cannot turn), whether a foot holds it up (grounded), how long it has been in the air (airborne, s), how high its lower foot is over the ground (clearance, m), its vertical speed while it flies (rising, below 0 falling), how far the player's view looks up from level (pitch, radians) and how deep the water it is in lies over the ground (water, m). actions: the Intent's actions, each its value,
 * whether held, pressed or released this step and for how long held. view: the player's view as a ray, or null. emit: a
 * frame event (an output, by name and value). faceTo: the heading the Character turns to from the next step. prompt: what
 * an action does now, shown as its prompt. hud: a value shown on the player's screen by its label. camera: what it asks of the player's view this frame ({ zoom, shake, sway, toward, from, pull }), asked again each frame it wants it. pieces: the model's
 * mesh pieces as the host found them ({ id, vertices, centre, bone, ends }: ends, once drawn, its two farthest points
 * along its longest side in that bone's frame), none where it draws no mesh; hide: pieces left
 * undrawn this step, by id. wear(wearable).show(n): a Wearable its Body wears (by id) shows its first n items from this step on. name: the node's own. things: the items the Character moved or took, by name ({ item, at,
 * held, taken }); held: the item in its hands, { name, item }, or null; take: an item out of the world and the hands, by
 * name (a picked arrow into a quiver), false if it was gone. playing: the rule whose move plays now (a pick), or null. see and seeing: overlay shapes while the node is looked at.
 * @typedef {{
 *   world: World, time: { dt: number, t: number, scale: (k: number) => void },
 *   pose: { names: string[], at: (bone: string) => number[] | null, rotation: (bone: string) => number[] | null,
 *     toBone: (bone: string, point: number[]) => number[] | null, fromBone: (bone: string, point: number[]) => number[] | null },
 *   character: { at: number[], heading: number, velocity: number[], speed: number, seated: boolean, grounded: boolean, airborne: number, clearance: number, rising: number, pitch: number, water: number },
 *   actions: { value: (id: string) => number, held: (id: string) => boolean, pressed: (id: string) => boolean, released: (id: string) => boolean, heldFor: (id: string) => number },
 *   view: { from: number[], dir: number[], own?: number[] } | null,
 *   emit: (event: string, value?: number) => void, faceTo: (heading: number) => void, prompt: (action: string, text: string) => void,
 *   hud: (label: string, value: string | number) => void,
 *   pieces: { id: string, vertices: number, centre: number[], bone: string | null, ends?: number[][] }[], hide: (ids: string[]) => void, wear: (wearable: string) => { show: (n: number) => void }, see: (shape: object) => void, seeing: boolean,
 *   name: string, things: Record<string, { item?: string, at: number[], held?: boolean, taken?: boolean }>, held: { name: string, item: string } | null, take: (name: string) => boolean, playing: string | null,
 * }} NodeContext */

/** The clock an engine adapter answers for the frames it draws, read once a frame; time.js steps motion by it, as a Time
 * says. elapsed: real seconds since the frame before was drawn, the time this frame's motion covers however the engine
 * paces or adapts its frame rate (not one display refresh). refresh: the display's refresh rate, Hz, when the engine knows
 * it. pacing: how it paces frames now, a frame every `every` refreshes at `rate` frames a second, when it paces them.
 * @typedef {{
 *   elapsed: () => number,
 *   refresh?: () => number | null,
 *   pacing?: () => ({ every: number, rate: number } | null),
 * }} Clock */

// The ground as a Character senses it, as games keep a heightfield around the player: the World sampled on a CELL m
// lattice as nodes ask, each sample kept LIFE s (moving ground is seen again), so a step asks only for points it has not
// seen lately (`now()`: the Character's own time, s). Between four samples that agree within SMOOTH m, or that lie on one
// slope however steep (no twist among them, and their middle, a sample too, at their mean), the height is theirs,
// bilinear; across an edge it is the World's own, so a ledge stays exact to the millimetre. The samples sit in a fixed table of SLOTS, each lattice point in
// the one its hash picks, a newer point taking it over, as a GPU's cache: no allocation as the body moves.
// It lies `aside` of round numbers, where levels have their edges and engines differ on which side a point is.
const SENSE = { cell: 0.05, aside: 0.0173, life: 0.5, smooth: 0.03, twist: 0.01, level: 0.005, slots: 1 << 18 };
/** the lattice point nearest v along an axis, of every `n`th */
export const latticed = (v, n) => Math.round((v - SENSE.aside) / (n * SENSE.cell)) * n * SENSE.cell + SENSE.aside;
export function sensedGround(ground, now, still = () => 0) {
  const { cell, aside, life: lives, smooth, twist, level, slots } = SENSE, mask = slots - 1;
  const is = new Int32Array(slots), js = new Int32Array(slots), heights = new Float64Array(slots), seen = new Float64Array(slots).fill(-Infinity);
  // (points of half a cell, the corners even; a height none is kept as NaN)
  const sample = (i, j, t) => {
    const k = (Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) & mask;
    if (is[k] !== i || js[k] !== j || t - seen[k] >= life) { const h = ground(i * cell / 2 + aside, j * cell / 2 + aside); is[k] = i; js[k] = j; heights[k] = h ?? NaN; seen[k] = t; }
    return Number.isNaN(heights[k]) ? null : heights[k];
  };
  let life = lives, held = 0;
  const at = (x, z) => {
    // (ground that stands still is asked for once, till the World says another number of it)
    const stands = still(); if (stands !== held) { held = stands; life = stands ? Infinity : lives; seen.fill(-Infinity); }
    const t = now(), u = (x - aside) / cell, v = (z - aside) / cell, p = Math.round(u), q = Math.round(v);
    // (a point of the lattice is its own sample)
    if (Math.abs(u - p) < 1e-6 && Math.abs(v - q) < 1e-6) return sample(2 * p, 2 * q, t);
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
    const m = 2 * i, n = 2 * j, h00 = sample(m, n, t), h10 = sample(m + 2, n, t), h01 = sample(m, n + 2, t), h11 = sample(m + 2, n + 2, t);
    if (h00 === null || h10 === null || h01 === null || h11 === null) return ground(x, z);
    if (Math.max(h00, h10, h01, h11) - Math.min(h00, h10, h01, h11) > smooth) {
      const middle = Math.abs(h00 - h10 - h01 + h11) < twist ? sample(m + 1, n + 1, t) : null;
      if (middle === null || Math.abs(middle - (h00 + h10 + h01 + h11) / 4) > level) return ground(x, z);
    }
    return (h00 * (1 - a) + h10 * a) * (1 - b) + (h01 * (1 - a) + h11 * a) * b;
  };
  // (the samples still alive, each its lattice point, height and when it was taken; and those of another felt here)
  const kept = () => { const t = now(), out = []; for (let k = 0; k < slots; k++) if (t - seen[k] < lives) out.push([is[k], js[k], heights[k], seen[k]]); return out; };
  const feel = (samples) => { for (const [i, j, h, t] of samples) { const k = (Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) & mask; is[k] = i; js[k] = j; heights[k] = h; seen[k] = t; } };
  return { at, kept, feel };
}

// a World's answers kept for one frame: a runtime asks the same place many times a frame (a face scanned ahead, a beam's
// sides) and the scene holds still within one; nothing of the scene is kept past it. The ground is kept as sensedGround
// keeps it.
export function frameWorld(world) {
  const kept = new Map();
  const memo = (name) => (...args) => { const key = `${name} ${args.flat().join(' ')}`; return kept.has(key) ? kept.get(key) : kept.set(key, world[name](...args)).get(key); };
  return { ...world, ...Object.fromEntries(['surface', 'ray', 'sweep', 'markup'].filter((n) => world[n]).map((n) => [n, memo(n)])) };
}

/** A character, made by the runtime from a model, a pipeline and a layer stack. offers: what its button rules offer
 * where it stands, nearest first, for a prompt.
 * @typedef {{ update: (dt: number, input: { intent: object, world: World }) => object, save: () => object, load: (state: object) => void,
 *   offers: () => Array<{ rule: string, label: string, button: string, target: { name: string, at: number[] }, distance: number }> }} Character */

// which clips train the model: the owner's rating decides over the quality gate; unrated clips follow the gate
export const included = (verdict, rating = 0) => (rating !== 0 ? rating > 0 : verdict !== 'fail');
