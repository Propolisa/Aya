// The body store's layout: every field of every table packed into three typed arrays (F: f32, I: i32, A: atomic i32),
// laid out the same on the CPU and the GPU. A kernel reads `W.name[k]`; on the CPU W.name is a view of F, I or A, in
// WGSL the generator rewrites it to F[P.name + k]. Sizes are counts of a table's rows times the field's width.
import { SLOTS, STRAND } from "./kernels.js";

/** [name, array, table, width]: tables are points, slots (SLOTS a point), springs, rods, adjacency, colours, instances,
 * colliders, their programs' texels and shapes, cells. */
export const FIELDS = [
  // (in the order the WebGL 2 backend packs them, gl-layout.js: each three-wide field with the next one-wide field
  // beside it, the fields a kernel reads together on the fewest texture pages)
  // points: position at the step's start (beside mass, for contacts found then), now and its inertial target; its
  // target (a kinematic point's pose; a tether's or backstop's anchor) and the backstop's normal; velocity now and a
  // step ago
  ["x0", "F", "points", 3],
  ["x", "F", "points", 3],
  ["xi", "F", "points", 3],
  ["target", "F", "points", 3],
  // (its target eased over a frame's steps, on the device: from last frame's, to this one's; predict)
  ["aimFrom", "F", "points", 3],
  // (velocity beside the contact's offset: what contacts read together)
  ["v", "F", "points", 3],
  ["aimTo", "F", "points", 3],
  ["normal", "F", "points", 3],
  ["vWas", "F", "points", 3],
  // (its collider contact found this step, as its slot takes it: the surface's nearest point now and a step ago, its
  // normal (0: none) and how far off it the point is kept)
  ["contactT", "F", "points", 3],
  // (its place and target as the last step ended, in this step's origin: what drawing goes between, keep)
  ["xWas", "F", "points", 3],
  ["targetWas", "F", "points", 3],
  ["contactTWas", "F", "points", 3],
  ["contactN", "F", "points", 3],
  // (what reduce() reads of a point, measured only when asked: the most its springs stretch, length over rest; how
  // deep it lies past its contact's surface, m; its speed)
  ["measured", "F", "points", 3],
  // mass (0: kinematic), its target row's finite stiffness (a zero-length spring row, N/m), the mass it moves with this
  // step (its own, the water it holds and, under water, the water it drags along), tether radius and backstop depth
  // (below 0: none)
  ["mass", "F", "points", 1],
  ["targetStiffness", "F", "points", 1],
  ["heft", "F", "points", 1],
  ["radius", "F", "points", 1],
  ["depth", "F", "points", 1],
  ["contactOffset", "F", "points", 1],
  // (how far its cloth is drawn out past it, m: what lies on it keeps that much further off)
  // (and before that its place in its cloth as cut, in the lengths two of its parts are at least apart that can lie on each other)
  ["cut", "F", "points", 4],
  // (how far it lies from its target as measured, m)
  ["away", "F", "points", 1],
  // how far from the point it is attached to it may go; the share of gravity it falls by (1 in air); how wet it is, 0 dry
  // to 1 soaked
  ["attachLength", "F", "points", 1],
  ["weighs", "F", "points", 1],
  ["wet", "F", "points", 1],
  // its instance, and the point it is attached to (below 0: none)
  ["instance", "I", "points", 1],
  ["attachTo", "I", "points", 1],
  // the rod segment that ends at it (-1: none), whose way its drag goes by, and how what it lies in goes there (m/s)
  ["rodAt", "I", "points", 1],
  ["flow", "F", "points", 3],
  // (what shelters it: the way out of the nearest shape and how far off it is, and how that shape goes there, m/s)
  ["shelter", "F", "points", 4],
  ["shelterGoes", "F", "points", 3],
  // slots: the one-point rows a point may hold (tether, backstop, collider contact, point contact, attachment), each
  // radial (the tether: C = offset - |x - T|), planar (C = N.(x - T) - offset) or a radial bound kept only at the
  // step's end (the attachment); C >= 0, with friction mu over T's motion (T a step ago: TWas). Each row's multiplier
  // and penalty (0: no row), and its friction's multiplier, a tangential force, and penalty
  ["slotT", "F", "slots", 3],
  ["slotTWas", "F", "slots", 3],
  ["slotN", "F", "slots", 3],
  ["slotOffset", "F", "slots", 1],
  ["slotMu", "F", "slots", 1],
  ["slotFriction", "F", "slots", 3],
  ["slotLambda", "F", "slots", 1],
  ["slotPenalty", "F", "slots", 1],
  ["slotPenaltyT", "F", "slots", 1],
  // springs: two points, rest length, stiffness (N/m); or a hinge (springC >= 0): its far corners A and B across the
  // edge C to D, rest angle, and stiffness (N m)
  ["springA", "I", "springs", 1],
  ["springB", "I", "springs", 1],
  ["springC", "I", "springs", 1],
  ["springD", "I", "springs", 1],
  ["springRest", "F", "springs", 1],
  ["springK", "F", "springs", 1],
  // rods' segments: each one's orientation as a quaternion (x, y, z, w; its own z runs along it), where it is held (a
  // stretch of 0) that orientation in its instance's frame, the turn from it to the next at rest, how hard that turn is
  // to change (4 bending / length, N m), its stretch stiffness (N/m) and rest length, its points, its neighbours along
  // the rod (-1: none) and its instance
  ["rodQ", "F", "rods", 4],
  ["rodPose", "F", "rods", 4],
  ["rodRest", "F", "rods", 4],
  ["rodBend", "F", "rods", 1],
  ["rodStretch", "F", "rods", 1],
  ["rodLength", "F", "rods", 1],
  // (how much more of its fibres stands open to what goes past than of its set's: drag)
  ["rodOpen", "F", "rods", 1],
  ["rodA", "I", "rods", 1],
  ["rodB", "I", "rods", 1],
  ["rodBefore", "I", "rods", 1],
  ["rodAfter", "I", "rods", 1],
  ["rodInstance", "I", "rods", 1],
  // each strand as solved whole: its first free segment, how many from there, and where its rows start, then its points' rows
  // between the solve's way out and back
  ["strandFirst", "I", "rods", 1],
  ["strandSize", "I", "rods", 1],
  ["strandAt", "I", "rods", 1],
  ["strandRows", "F", "rods", STRAND],
  // each point's springs: adjStart[p] to adjStart[p + 1] index adjRow
  ["adjStart", "I", "pointsPlusOne", 1],
  ["adjRow", "I", "adjacency", 1],
  // instances: gravity scale, damping (1/s), friction, thickness (m), wind (m/s) and air drag (1/s); the water about
  // it (its surface's height over the owner's origin, m, and slopes along x and z; far below: none), its dry weight
  // (kg/m²), the water it holds soaked (kg a kg of its own) and how fast that dries (1/s); its owner, group
  // and mask (the collider and point groups it keeps off), within its contact range (m) of another's points; its
  // owner's collider (-1: none); the moving frame it is carried by this step (a 3x4 column-major delta) and how much;
  // the move of its owner's origin its points take this step (points are kept relative to it, so f32 holds them as
  // finely anywhere in the world)
  ["instanceWind", "F", "instances", 3],
  ["instanceShift", "F", "instances", 3],
  ["instanceWater", "F", "instances", 3],
  ["instanceAir", "F", "instances", 1],
  ["instanceGravity", "F", "instances", 1],
  ["instanceDensity", "F", "instances", 1],
  ["instanceAbsorbs", "F", "instances", 1],
  ["instanceDries", "F", "instances", 1],
  // (a rod set's drag: how thick one of its fibres is (m), 0 for none, and past these what that weighs (kg/m) and how much
  // of it the others leave open to what goes by)
  ["instanceFibre", "F", "instances", 1],
  ["instanceCarry", "F", "instances", 1],
  ["instanceDamping", "F", "instances", 1],
  ["instanceFibreHeavy", "F", "instances", 1],
  ["instanceFibreOpen", "F", "instances", 1],
  // (how wide a body its wind goes round is, m, 0 where it blows as if there were none; and how much of its speed its gusts are)
  ["instanceRound", "F", "instances", 1],
  ["instanceGusts", "F", "instances", 1],
  // (how fast a contact of its points stiffens, N/m a metre it is off, each iteration)
  ["instanceRamp", "F", "instances", 1],
  ["instanceFriction", "F", "instances", 1],
  ["instanceThickness", "F", "instances", 1],
  ["instanceContactRange", "F", "instances", 1],
  // (how far off itself it keeps, m, 0 where it does not ask; and how far behind a part, on the skin, another is a wall of the
  // same tube across from it)
  ["instanceOwn", "F", "instances", 1],
  ["instanceAcross", "F", "instances", 1],
  // (these four on one page, for the kernels that read most)
  ["instanceMask", "I", "instances", 1],
  ["instanceCollider", "I", "instances", 1],
  // asleep: its points hold still, unsolved, until it wakes
  ["instanceAsleep", "I", "instances", 1],
  // (how many of the world's steps its own covers, this one the last of them; 0 while it rests before that)
  ["instanceCovers", "I", "instances", 1],
  ["instanceOwner", "I", "instances", 1],
  ["instanceGroup", "I", "instances", 1],
  // (the owner whose sets it lies on besides its own, -1 for none)
  ["instanceLies", "I", "instances", 1],
  ["instanceFrame", "F", "instances", 12],
  // (its targets' easing this step: the frame's move s of the way, the whole frame's move (3x4 each), then s, below 0
  // for none: the targets as given)
  ["instanceAim", "F", "instances", 25],
  // (how its frame lies now, a quaternion: held segments turn with it)
  ["instanceTurn", "F", "instances", 4],
  // colliders, one an owner: a program of its host's (an SDF core's), its first texel, its shapes' first motion and
  // the groups it is in; a sphere holding its surface; and the most any of its shapes moved this step within it
  ["colliderProgram", "I", "colliders", 3],
  ["colliderBound", "F", "colliders", 4],
  ["colliderSweep", "F", "colliders", 1],
  // (how far past a reach its program's blends may still reach: the query is exact within the two)
  ["colliderSlack", "F", "colliders", 1],
  // the programs' texels, all colliders' in turn, read only by the host's externals
  ["program", "F", "texels", 4],
  // each shape's rigid motion this step (3x4 column-major: where a point it carries goes), by the id its program gives
  ["motion", "F", "shapes", 12],
  // the point grid: each cell's points, cellStart[c] to cellEnd[c] of cellPoint (a list ends early at NONE); how many fell
  // in each cell, how many are listed so far, and how much of the list the cells have taken
  ["cellStart", "I", "cells", 1],
  ["cellEnd", "I", "cells", 1],
  ["cellPoint", "I", "cellPlaces", 1],
  // (a point's first of its collider's places whose shapes it is not kept off, past them all where it keeps off every one. The
  // last of its kind: among the points' own it moved all those after it, and a step cost an eighth more)
  ["passes", "I", "points", 1],
  ["cellCount", "A", "cells", 1],
  ["cellCursor", "A", "cells", 1],
  ["cellTaken", "A", "one", 1],
];

/** Scalars every kernel may read (W.name; P.name in WGSL): counts are i32, the rest f32. */
export const SCALARS = [
  ["dt", "f32"],
  ["gravityX", "f32"],
  ["gravityY", "f32"],
  ["gravityZ", "f32"],
  ["alpha", "f32"],
  ["gamma", "f32"],
  ["pointCount", "i32"],
  ["slotCount", "i32"],
  ["springCount", "i32"],
  ["rodCount", "i32"],
  ["strandCount", "i32"],
  ["instanceCount", "i32"],
  ["cells", "i32"],
  // (1 when some instance's mask meets another's group: the point grid and point contacts run)
  ["touching", "i32"],
  // (1 while any instance has water about it, or may still be wet: water runs)
  ["watering", "i32"],
  // (s, over and over from 0 to LOOP: what its gusts go by)
  ["time", "f32"],
  // (1 on a frame's first step: keep holds the last step's places for drawing)
  ["keeping", "i32"],
  // (1 on a step reduce() asked of: measure runs)
  ["measuring", "i32"],
];

/** Functions the host defines for each backend ([name, returns, params]): from one walk of a collider program at
 * points p and q, p's distance, gradient and nearest shape's id and q's distance by lane
 * (0, 1 to 3, 4, 5), the program given by its first texel; they read its texels by TEXEL's function (texel r of the
 * field as a vec4). */
export const EXTERNALS = [
  ["colliderNear", "f32", ["i32", "f32", "f32", "f32", "f32", "f32", "f32", "f32", "i32"]],
];
export const TEXEL = ["colliderTexel", "program"];

/** Per dispatch (D.name in WGSL): the colour's range of points. */
export const DISPATCH = [
  ["colourOffset", "i32"],
  ["count", "i32"],
];

const rowsOf = (table, n) =>
  ({
    points: n.points,
    pointsPlusOne: n.points + 1,
    slots: SLOTS * n.points,
    springs: n.springs,
    rods: n.rods ?? 0,
    adjacency: n.adjacency,
    instances: n.instances,
    colliders: n.colliders,
    texels: n.texels,
    shapes: n.shapes,
    cells: n.cells,
    // (every point, or a backend's fixed places a cell: WebGL 2's)
    cellPlaces: Math.max(n.points, n.cells * (n.cellCapacity ?? 0)),
    one: 1,
  })[table];

/** Offsets and sizes for capacities n ({ points, springs, rods, adjacency, instances, colliders, texels, shapes, cells }). */
export function layoutOf(n) {
  const size = { F: 0, I: 0, A: 0 },
    offsets = {};
  for (const [name, array, table, width] of FIELDS) {
    offsets[name] = size[array];
    size[array] += Math.max(1, rowsOf(table, n) * width);
  }
  return { offsets, size };
}

/** The packed arrays for a layout, and W: a view of each field by name plus the scalars. */
export function storeOf(layout, scalars = {}) {
  const arrays = {
    F: new Float32Array(layout.size.F),
    I: new Int32Array(layout.size.I),
    A: new Int32Array(layout.size.A),
  };
  const views = FIELDS.map(([name, array], k) => {
    const next = FIELDS.slice(k + 1).find((f) => f[1] === array);
    return [
      name,
      arrays[array].subarray(
        layout.offsets[name],
        next ? layout.offsets[next[0]] : layout.size[array],
      ),
    ];
  });
  const W = Object.seal(
    Object.fromEntries([
      ...Object.entries(scalars),
      ["colourOffset", 0],
      ["count", 0],
      ["layer", 0],
      ...views,
    ]),
  );
  return { arrays, W };
}
