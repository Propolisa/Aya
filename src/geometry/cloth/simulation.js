// The engine-neutral half of the simulated geometry kinds (Cloth, Braid): their settings, the asset each builds from
// plain mesh arrays (a job a worker can run), and a frame of each from the skin, as plain arrays an engine only draws.
// The entry keeps what is about its mesh and names the Fabric it is made of, whose values each frame is given.
import { z } from 'zod';
import { clothAsset, strandAsset } from './asset.js';
import { createCloth, dropCloth, createBody, dropBody, poolOf, prepareCloth, joinCloth, solveBody, deviation, restCloth, clothPositions, clothNormals, carryCloth } from './solver.js';
import { braidMesh, braidPositions } from './braid.js';
import { WeightMap, EMPTY_MAP, weightsOf } from './map.js';
import { FABRICS, solverFabric } from './fabrics.js';

const EASE = 0.15, GONE = 0.002;

const Fabric = (id) => z.string().default(id).catch(id).meta({ ref: 'fabrics', title: 'Fabric', description: 'What it is made of: how it stretches, bends, settles, weighs and grips' });
const Motion = (d) => ({
  distance: z.number().min(0).max(1).default(d.distance).meta({ title: 'Max Distance', description: 'How far a fully painted vertex may move from where the skin puts it, m', step: 0.01, precision: 2, unit: 'm' }),
  backstop: z.number().min(0).max(1).default(d.backstop ?? 0.02).meta({ title: 'Backstop', description: 'How far it may move inward from where the skin puts it, m: it never sinks into the body further', step: 0.005, precision: 3, unit: 'm' }),
  shape: z.number().min(0).max(1).default(d.shape ?? 0).meta({ title: 'Shape', description: 'How strongly it springs back to its skinned shape: above 0 a soft volume that jiggles and settles (a bun, a pouch)', step: 0.01, precision: 2 }),
  inertia: z.number().min(0).max(1).default(d.inertia).meta({ title: 'Inertia', description: "How much of the body's own moving and turning it feels: 0 rides along rigidly, 1 lags fully behind", step: 0.01, precision: 2 }),
  collision: z.boolean().default(true).meta({ title: 'Collision', description: "Keep off the body's capsules and off the entries it lies on" }),
  quality: z.number().int().min(1).max(10).default(4).meta({ title: 'Quality', description: 'Steps a sixtieth of a second: more is stiffer and steadier, and costs more' }),
  wind: z.array(z.number()).length(3).default([0, 0, 0]).meta({ title: 'Wind', description: "The air's velocity in the world, m/s (a driver can blow it)" }),
  on: z.array(z.string()).default([]).meta({ title: 'Lies On', description: 'The entries of the stack under it (by name), whose solved cloth it keeps on the outside of' }),
});

export const ClothSettings = z.object({
  map: WeightMap.default(EMPTY_MAP).meta({ title: 'Pin Map', description: 'How free each vertex is: 0 (blue) follows the skin, 1 (red) moves up to Max Distance. Paint it on the model', widget: 'weight-map' }),
  ...Motion({ distance: 0.2, inertia: 0.5 }),
  fabric: Fabric('cotton'),
});
export const BraidSettings = z.object({
  root: z.array(z.number()).length(3).default([0, 1.7, 0]).meta({ title: 'Root', description: "Where it grows from, in the model's space as bound, m" }),
  toward: z.array(z.number()).length(3).default([0, -1, 0]).meta({ title: 'Toward', description: 'The way it first hangs from its root, before it falls' }),
  curve: z.array(z.number()).length(3).default([0, 0, 0]).meta({ title: 'Curve', description: 'The way it bends along its length as it hangs, in the model\'s space: its end this far aside, m' }),
  length: z.number().min(0.02).max(1).default(0.16).meta({ title: 'Length', description: 'How long it is, m', step: 0.005, precision: 3, unit: 'm' }),
  width: z.number().min(0.002).max(0.08).default(0.012).meta({ title: 'Width', description: 'How wide it is at its root, m', step: 0.001, precision: 3, unit: 'm' }),
  segments: z.number().int().min(3).max(24).default(8).meta({ title: 'Segments', description: 'How many links its chain has: more bends more smoothly' }),
  weave: z.number().min(5).max(200).default(45).meta({ title: 'Weave', description: 'How many crossings a metre', step: 1, precision: 0 }),
  colour: z.string().regex(/^(#[0-9a-f]{6})?$/i).default('').meta({ title: 'Colour', description: "Its hair colour: none takes the model's own where it grows from", subtype: 'color' }),
  ...Motion({ distance: 0.4, inertia: 0.6 }),
  fabric: Fabric('hair'),
});
// what the solver reads: the entry's own values and its fabric's (a built-in's when none is given)
export const solverSettings = (s, f = FABRICS[s.fabric] ?? FABRICS.cotton) => ({ ...s, ...solverFabric(f) });

// ---- building: assets from a mesh's arrays ({ positions, indices (its own triangles), joints, weights }) or a braid's settings
export const buildCloth = (mesh, settings) => clothAsset(mesh, weightsOf(settings.map));
export function braidChain(s) {
  const l = Math.hypot(...s.toward) || 1, points = [];
  for (let i = 0; i <= s.segments; i++) {
    const t = i / s.segments, bow = t * t;
    for (let e = 0; e < 3; e++) points.push(s.root[e] + (s.toward[e] / l) * s.length * t + s.curve[e] * bow);
  }
  return points;
}
export const buildBraid = (s, joint) => ({ asset: strandAsset(braidChain(s), joint), mesh: null });
export const braidMeshOf = (asset) => braidMesh(asset.count);

// ---- a frame: { cloth, asset, share, drawn, normals, reach, fabric (its Fabric's values, set as they change) } stepped by
// the skin now, in its Body (bodyIn: a Body's entries and capsules from colliders, in the pool of a scene) with the
// group bit `bit`
export const bodyIn = (scene, colliders) => createBody(colliders, poolOf(scene));
// (its cloth out of the pool, and its Body with its last)
export function dropState(state) {
  const body = state.cloth.body;
  dropCloth(state.cloth);
  if (!body.cloths.length) dropBody(body);
}
export function startState(asset, body, bit, was) {
  const cloth = createCloth(asset, null, body, bit);
  if (was?.cloth) carryCloth(cloth, asset, was.cloth, was.asset);
  return { cloth, asset, share: was ? was.share : 0, drawn: new Float64Array(3 * asset.count), normals: new Float64Array(3 * asset.count), reach: reachOf(asset) };
}
// how near a lower cloth's particle must be to hold an upper one off: its mean edge
function reachOf(asset) {
  let sum = 0; for (let k = 0; k < asset.edgeLengths.length; k++) sum += asset.edgeLengths[k];
  return asset.edgeLengths.length ? (1.5 * sum) / asset.edgeLengths.length : 0.02;
}
// the group bits of the entries it lies on (the states prepared before it, by name)
const bitsOf = (on, layers) => on.reduce((bits, name) => bits | (layers.get(name)?.cloth?.bit ?? 0), 0);
// A frame in three parts (frame: { dt, skin (column-major, bind space to world, a joint each), aim (1 on, 0 off),
// layers (the states prepared before it, by name), idle (not simulated: eased onto the skin, then drawn skinned) }):
// each entry prepared, its Body solved (the pool stepped once every Body is ready), then each settled: the share eased
// toward aim and how far it is from the skin returned (its activity, m); a host drawing it here takes drawnPositions
export function stepState(state, frame, settings) {
  const s = solving(state, settings);
  state.thick = s.fabricThickness;
  state.resting = frame.idle && state.share === 0;
  if (state.resting) return restCloth(state.cloth, state.asset, frame.skin);
  prepareCloth(state.cloth, state.asset, frame, s, bitsOf(s.on, frame.layers));
}
const solving = (state, settings) => ({ ...solverSettings(settings, state.fabric ?? undefined), reach: state.reach });
// in its pool ahead of its first frame (joinCloth), layers the states before it by name
export function joinState(state, settings, layers) {
  const s = solving(state, settings);
  joinCloth(state.cloth, state.asset, s, bitsOf(s.on, layers));
}
export const solveBodies = (states) => new Set(states.map((s) => s.cloth.body)).forEach(solveBody);
export function drawnState(state, frame) {
  const aim = frame.idle ? 0 : frame.aim;
  if (state.resting) return 0;
  state.share += (aim - state.share) * (1 - Math.exp(-Math.max(0, frame.dt ?? 0) / EASE));
  if (Math.abs(aim - state.share) < GONE) state.share = aim;
  return deviation(state.cloth, state.asset);
}
// its particles as drawn now, share of the way from the skin to the solved (the skin's when resting) and alpha of the
// way through its last step, and their normals when asked: only for a host drawing it itself, not where its store draws it
export function drawnPositions(state, normals = true, alpha = 1) {
  if (state.resting) state.drawn.set(state.cloth.anchors);
  else clothPositions(state.cloth, state.share, state.drawn, alpha);
  if (normals) clothNormals(state.asset, state.drawn, state.normals);
}
// a braid's drawn tubes from its chain now, `side` its root joint's across
export function braidDrawn(state, settings, side, positions, normals, alpha = 1) {
  drawnPositions(state, false, alpha);
  braidPositions(state.drawn, side, settings.width, settings.weave, positions, normals);
}
