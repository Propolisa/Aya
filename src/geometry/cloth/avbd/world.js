// A world of point bodies in the shared store: instances (each a cloth, rope or soft set with its rows) packed into
// pooled tables, coloured once, stepped together by the same kernels on the CPU (here) or WebGPU (gpu.js), and moved
// between them with its state. An instance is added from plain arrays and addressed by the id returned; its tuning is
// table data. On the GPU, positions() lags a step, and adding or removing an instance wants sync() first. Each owner
// has an origin its points, targets and collider are kept relative to, so f32 holds them as finely anywhere; the API
// takes and gives world positions. An owner's collider is a program its host runs (an SDF core's): the store holds its
// texels and its shapes' motions, and the host gives what evaluates it on each backend (colliders).
import { FIELDS, layoutOf, storeOf } from "./layout.js";
import { plan } from "./stages.js";
import { GpuStore } from "./gpu.js";
import { GlStore } from "./gl.js";
import * as kernels from "./kernels.js";
import { LOOP } from "./kernels.js";
import { drawTables, drawRunner, ringsOf } from "./draw-layout.js";
import { drawEase } from "./draw.js";

const { SLOTS } = kernels;

const CELLS = 4096;
// (past every place of a collider)
const ALL = 1 << 30;
// (a collider with no bound: a sphere holding everything f32 squares)
const UNBOUNDED = [0, 0, 0, 1e18];
const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
// (reduce's fields: the measured lane each reads, nan counting points whose lanes are not all finite)
const REDUCED = ["stretch", "depth", "speed", "nan", "deviation"];
const LANE = { stretch: 0, depth: 1, speed: 2 };
function reduced({ values, away }, at, field) {
  if (field === "deviation") {
    let sum = 0;
    for (const p of at) sum += away[p];
    return at.length ? sum / at.length : 0;
  }
  let most = 0;
  for (const p of at) {
    const o = 3 * p;
    if (field === "nan") most += Number.isFinite(values[o] + values[o + 1] + values[o + 2]) ? 0 : 1;
    else most = Math.max(most, values[o + LANE[field]]);
  }
  return most;
}
// (a point's float fields and its slots': all it keeps from step to step, which renumbering leaves as it is)
// (a water surface far below everything: none; and how many times its drying time soaked cloth takes to dry through)
// (the motion of two rigid moves, 3x4 column-major, the first and then the second)
const both = (a, b) => Array.from({ length: 12 }, (_, k) => { const c = 3 * Math.floor(k / 3), e = k % 3; return b[e] * a[c] + b[3 + e] * a[c + 1] + b[6 + e] * a[c + 2] + (k > 8 ? b[9 + e] : 0); });
const NO_WATER = [-1e9, 0, 0],
  DRY = Math.log(200);
const KEPT = FIELDS.filter(([, array, table]) => array === "F" && (table === "points" || table === "slots"));

/** Point runs kept from one store in another (from, to, count each) as spans of F, [src, dst, n] floats each: every
 * float field of the points and of their slots. */
export function keptSpans(runs, was, now) {
  const spans = [];
  for (const [name, , table, width] of KEPT) {
    const per = width * (table === "slots" ? SLOTS : 1);
    for (let k = 0; k < runs.length; k += 3)
      spans.push(was.offsets[name] + per * runs[k], now.offsets[name] + per * runs[k + 1], per * runs[k + 2]);
  }
  return spans;
}

/**
 * @typedef {object} PointSet
 * @property {Float32Array|number[]} positions xyz per point
 * @property {Float32Array|number[]} masses per point; 0 makes it kinematic (moved to its target each step)
 * @property {number[]} [springs] a, b, rest length, stiffness (N/m) per spring
 * @property {number[]} [hinges] far corners a and b across the edge c to d, rest angle, stiffness (N m) per hinge
 * @property {{ points: number[], after: number[], lengths: number[], stretch: number[], bend: number[], rests: number[], poses: number[], open?: number[] }} [rods] segments
 *   of rods: each one's two points, the next segment along (-1: none), its rest length and stretch stiffness (N/m; 0: held,
 *   turning with its instance's frame, setTurn), how hard the turn to the next is to change (4 bending / length, N m), that
 *   turn at rest and its orientation as laid out (quaternions x, y, z, w, its z along it), and how much more open its fibres
 *   stand than its set's do (1)
 * @property {Float32Array|number[]} [radius] per point: how far it may move from its target (below 0: free)
 * @property {Float32Array|number[]} [depth] per point: how far behind its target along the normal it may go (below 0: no backstop)
 * @property {Float32Array|number[]} [stands] per point: how far its cloth is drawn out past it, m, which other sets keep off beside their thickness (0)
 * @property {Float32Array|number[]} [cut] per point: its place in its cloth as cut, xyz, m, asked where the set keeps off itself
 * @property {number} [own] how far off itself the set keeps, m (0: not at all): its parts far from each other as cut keep their outer sides apart where those face each other, as a garment's do about a body
 * @property {number} [fold] how far apart as cut two of its parts are at least that it keeps off each other, m (1): nearer ones are of one fold, which its threads hold open
 * @property {number} [across] half the width of its narrowest tube, m: a part further behind another than that, where its targets are, is the
 * wall across from it, not one it lies on
 * @property {Int32Array|number[]} [attachTo] per point: the point of the set it stays within attachLength of (below 0: none)
 * @property {Float32Array|number[]} [attachLength] per point, m
 * @property {number} [gravity] gravity scale
 * @property {number} [damping] velocity damping, 1/s, against the moving frame setFrame gives it
 * @property {Float32Array|number[]} [targetStiffness] per point: its target row's finite stiffness, N/m (0: none)
 * @property {number} [friction] Coulomb friction against colliders and other sets
 * @property {number} [thickness] how far it keeps off colliders and other sets, m
 * @property {number} [stride] how many of the world's steps each of its own covers (1; WebGL 2 knows no other): it rests in the others, and while every set of rods rests none of their passes runs
 * @property {number} [ramp] how fast a contact of its stiffens, N/m a metre it is off, each iteration (its world's betaLin)
 * @property {number[]} [wind] wind velocity, m/s
 * @property {number} [air] air drag along the normal, 1/s
 * @property {number[]} [fibre] what drags on a set of rods: how thick one fibre is (m), its weight (kg/m), and how much of it the others leave open (0 to 1)
 * @property {number} [density] dry weight, kg/m² (what water's push and weight are measured against)
 * @property {number} [absorbs] the water it holds soaked, kg a kg of its own
 * @property {number} [round] how wide a body its rods' wind goes round, m (0: it blows as if there were none): slow at its skin and behind it, faster beside it
 * @property {number} [gusts] how much of that wind's speed its gusts are, 0 to 1
 * @property {number} [dries] how fast that dries, 1/s
 * @property {number} [owner] the body it belongs to: it meets that owner's collider and other sets only
 * @property {number} [group] collision group bits
 * @property {Int32Array|number[]} [passes] per point: the first of its owner's collider's places whose shapes let it by, those after it too
 *   (none do), as the arms in its own sleeves do a garment's body
 * @property {number} [mask] the groups of its owner's collider and other sets it keeps off
 * @property {number} [lies] another owner, whose sets of the groups in its mask it lies on too: the two share that owner's origin
 * @property {number} [contactRange] how near another set's point must be to push it off, m
 */

const isGl = (device) =>
  typeof WebGL2RenderingContext !== "undefined" &&
  device instanceof WebGL2RenderingContext;

/**
 * @typedef {object} ColliderHost what runs a collider's program on each backend (sdf.js makes one from the SDF core)
 * @property {(program: { texels: Float32Array, length: number, structure: string }) => { distance: (x: number, y: number, z: number) => number, shape: (x: number, y: number, z: number) => number }} cpu
 *   an evaluator of a program (as compiled, its texels read from the store's table)
 * @property {(ops: Set<string>) => string} [wgsl] the externals (layout.js EXTERNALS) in WGSL for programs of these ops
 * @property {(ops: Set<string>) => string} [glsl] the same in GLSL
 */

export class PointWorld {
  /** @param {{ gravity?: number[], iterations?: number, alpha?: number, gamma?: number, rodIterations?: number, betaLin?: number, cellCapacity?: number, colliders?: ColliderHost }} [options] */
  constructor({
    gravity = [0, -9.81, 0],
    iterations = 10,
    // (how many of those, the last, solve its strands: all)
    rodIterations = Infinity,
    alpha = 0.99,
    gamma = 0.999,
    betaLin = 10000,
    cellCapacity = 4,
    colliders = null,
  } = {}) {
    this.host = colliders;
    // (the host told of its points as they play: on WebGPU their positions read back, on WebGL 2 its watch answered and
    // its positions following their targets; off, a GPU store runs no readback, reduction or host pass, and the host
    // learns of its points only by sync())
    this.readBack = false;
    this.iterations = iterations;
    this.rodIterations = rodIterations;
    this.ramp = betaLin;
    this.cellCapacity = cellCapacity;
    this.scalars = {
      dt: 1 / 60,
      gravityX: gravity[0],
      gravityY: gravity[1],
      gravityZ: gravity[2],
      alpha,
      gamma,
      keeping: 0,
      roding: 0,
      watering: 0,
      time: 0,
      measuring: 0,
    };
    this.sets = new Map();
    this.next = 0;
    this.colliders = new Map();
    this.origins = new Map();
    this.shares = new Map();
    this.drawings = new Map();
    this.generation = 0;
    this.stale = true;
    this.making = null;
    this.carry = null;
  }

  // (the store as built from the sets, rebuilt once on the first read after an add, a remove or a new collider, so
  // a frame's joins cost one build; while prepare makes the next beside it, the one in use)
  current() {
    if (this.stale && !(this.making && this.built)) this.build();
    return this.built;
  }

  get W() {
    return this.current().W;
  }

  get arrays() {
    return this.current().arrays;
  }

  get layout() {
    return this.current().layout;
  }

  get steps() {
    return this.current().steps;
  }

  get colourStart() {
    return this.current().colourStart;
  }

  get rodStart() {
    return this.current().rodStart;
  }

  get colliderStart() {
    return this.current().colliderStart;
  }

  /** Each collider's program as laid in the store, [first texel, program]: what the host's code for a backend runs. */
  get colliderPrograms() {
    return this.programsFrom(this.colliderStart);
  }

  programsFrom(start) {
    return [...this.colliders].filter(([owner]) => start.has(owner)).map(([owner, c]) => [start.get(owner).texel, c.program]);
  }

  get drawing() {
    return this.current().drawing;
  }

  // a set as built: its index and points in the store current
  setOf(id) {
    if (!this.sets.get(id)?.inStore) this.build();
    this.current();
    return this.sets.get(id);
  }


  /** Solver iterations a step from now on, and how many of them, the last, solve its strands. */
  setIterations(iterations, rodIterations = this.rodIterations) {
    if (iterations === this.iterations && rodIterations === this.rodIterations) return;
    this.iterations = iterations;
    this.rodIterations = rodIterations;
    this.making = null;
    this.current().steps = plan(this.W, this.colourStart, iterations, this.rodStart, rodIterations);
    this.gpu?.replan(this);
  }

  /** Add a point set; returns its id. */
  add(set) {
    const id = this.next++;
    const count = set.positions.length / 3;
    this.sets.set(id, {
      ...set,
      count,
      springs: set.springs ?? [],
      hinges: set.hinges ?? [],
      rods: set.rods ?? null,
      shift: new Float64Array(3),
      writes: [],
      // (what its next step covers so far: how many of the world's, and how its frame went meanwhile)
      covers: 0,
      gone: null,
    });
    this.changed();
    return id;
  }

  remove(id) {
    this.sets.delete(id);
    this.drawings.delete(id);
    this.changed();
  }

  // (the store wants building again, any made so far begun afresh)
  changed() {
    this.stale = true;
    this.making = null;
  }

  /**
   * Draw a set as a part: { vertices (the set's point a vertex), pins (0 to 1 a vertex), triangles (vertex indices, in
   * winding), sign (-1 where its mesh is mirrored), aim (1 drawn solved, 0 skinned) }, and to draw it as a solid its
   * thick (m) with each vertex's lifts, outs, faces and rings (draw-layout.js drawTables). Its share eases toward its aim as
   * draw(dt, into) runs, which makes each vertex's position and normal relative to its owner's origin, as vec4s: on the
   * CPU (and from read-back positions on an engine's store with no draw) into drawnVertices, on a device into the
   * renderer's buffer `into` (drawFormat). drawBase(id) is the part's first vertex.
   */
  setDrawing(id, part) {
    this.drawings.set(id, { aim: 1, ...part, share: this.shareOf(id) ?? part.share ?? 0 });
    // (a build to come draws it)
    if (this.stale) return this.changed();
    this.drawTables();
    this.gpu?.loadDraw?.(this);
  }

  /** The part's aim from now on (1 drawn solved, 0 skinned), and its share now when a host eases it itself. */
  setDrawAim(id, aim, share) {
    const d = this.drawings.get(id);
    d.aim = aim;
    if (share !== undefined) d.share = share;
    if (!this.drawing) return;
    const { tables, ids } = this.drawing, { offsets } = tables.layout, k = ids.indexOf(id);
    if (k < 0) return;
    tables.arrays.DF[offsets.partAim + k] = aim;
    if (share !== undefined) tables.arrays.DF[offsets.partShare + k] = share;
  }

  /** The part's thickness from now on, m (0 a sheet). */
  setDrawThick(id, thick) {
    const d = this.drawings.get(id);
    if (d.thick === thick) return;
    d.thick = thick;
    if (!this.drawing) return;
    const { tables, ids } = this.drawing, k = ids.indexOf(id);
    if (k >= 0) tables.arrays.DF[tables.layout.offsets.partThick + k] = thick;
  }

  /** The part's share now (0 skinned, 1 solved). */
  // (from the drawing as last built, so asking builds nothing)
  shareOf(id) {
    const drawing = this.built?.drawing, k = drawing?.ids.indexOf(id) ?? -1;
    if (k < 0) return undefined;
    const { tables } = drawing;
    return tables.arrays.DF[tables.layout.offsets.partShare + k];
  }

  drawBase(id) {
    return this.drawing.bases[this.drawing.ids.indexOf(id)];
  }

  get drawnVertices() {
    return this.drawing?.tables.arrays.DO;
  }

  /**
   * The drawn vertices' place in a buffer: { bytes, stride, position, normal }, vertex v's position at position +
   * v stride and its normal at normal + v stride (bytes). A device's buffer `into` (a WebGLBuffer, or a GPUBuffer with
   * storage use) holds bytes; the CPU's is drawnVertices.
   */
  drawFormat() {
    const vertices = this.drawing?.tables.layout.counts.vertices ?? 0;
    return this.gpu?.drawFormat?.(vertices) ?? { bytes: 32 * vertices, stride: 32, position: 0, normal: 16 };
  }

  /** Every part's shares eased over dt (on the host, where they are read), then its vertices made where the store is. */
  // (alpha: how far from the step before to the last)
  draw(dt, into, alpha = 1) {
    if (!this.drawing) return;
    const { runner, tables } = this.drawing;
    runner.W.drawDt = dt;
    runner.W.drawAlpha = alpha;
    for (let n = 0; n < tables.layout.counts.parts; n++) drawEase(n, runner.W);
    if (this.gpu?.draw) this.gpu.draw(this, into);
    else runner.run(dt, false);
  }

  // the parts' tables from the drawings, each part's share carried on
  drawTables() {
    this.carryShares();
    this.current().drawing = this.drawingOf(this.W, (s) => s.inStore);
  }

  // (each part's share as drawn now kept on its drawing)
  carryShares() {
    for (const [id, d] of this.drawings) d.share = this.shareOf(id) ?? d.share;
  }

  // the parts' tables over a store W, at(set) where a set's points are in it
  drawingOf(W, at) {
    const ids = [...this.drawings.keys()].filter((id) => this.sets.has(id));
    if (!ids.length) return null;
    const tables = drawTables(
      ids.map((id) => {
        const d = this.drawings.get(id), points = at(this.sets.get(id));
        // (its rings by its set's points, as any store's are: kept with it)
        d.rings ??= ringsOf({ points: d.vertices, triangles: d.triangles });
        return { ...d, points: Array.from(d.vertices, (v) => points[v]) };
      }),
    );
    return { ids, tables, bases: tables.bases, runner: drawRunner(W, tables) };
  }

  /** The set's points in the store: point i of the set is store point at[i]. */
  pointsOf(id) {
    return this.setOf(id).inStore;
  }

  /** An owner's origin (world, f64) from now on: set it near its points before the step's other calls, and its collider after. */
  setOrigin(owner, origin) {
    this.rebased(this.frameOf(owner), () => this.origins.set(this.frameOf(owner), Float64Array.from(origin)));
  }

  /** An owner kept about another's origin from now on (null: its own again), as points that meet must be. */
  shareOrigin(owner, other) {
    if ((this.shares.get(owner) ?? null) === other) return;
    const at = this.originOf(owner);
    this.rebased(owner, () => {
      if (other === null) this.shares.delete(owner), this.origins.set(owner, Float64Array.from(at));
      else this.shares.set(owner, other);
    });
  }

  // (the owner whose origin this one is kept about)
  frameOf(owner) {
    return this.shares.get(owner) ?? owner;
  }

  // (an origin changed, and the points kept about it moved by as much)
  rebased(frame, change) {
    const held = [...this.sets.values()].filter((s) => this.frameOf(s.owner ?? 0) === frame || (s.owner ?? 0) === frame),
      was = this.originOf(frame),
      W = this.W;
    change();
    const now = this.originOf(frame),
      d = [0, 1, 2].map((e) => was[e] - now[e]);
    for (const s of held) {
      for (let e = 0; e < 3; e++) s.shift[e] += d[e];
      if (!s.inStore) continue;
      W.instanceShift.set(s.shift, 3 * s.index);
      this.touched(W.instanceShift, 3 * s.index, 3 * s.index + 3);
      for (const view of [W.aimFrom, W.aimTo]) {
        for (const p of s.inStore) for (let e = 0; e < 3; e++) view[3 * p + e] += d[e];
        this.touchedPoints(view, s.inStore, 3);
      }
    }
    // (its collider wants setting again in the new frame)
  }

  /** An owner's origin (world). */
  originOf(owner) {
    return this.origins.get(this.frameOf(owner)) ?? [0, 0, 0];
  }

  /** Its targets this frame (kinematic poses, tether and backstop anchors), as the aim stage reaches them, and backstop normals. */
  setTargets(id, positions, normals) {
    if (this.later(id, () => this.setTargets(id, positions.slice(), normals?.slice()))) return;
    const at = this.pointsOf(id),
      origin = this.originOf(this.sets.get(id).owner ?? 0),
      W = this.W;
    for (let i = 0; i < at.length; i++)
      for (let e = 0, p = 3 * at[i]; e < 3; e++) {
        W.aimTo[p + e] = positions[3 * i + e] - origin[e];
        if (normals) W.normal[p + e] = normals[3 * i + e];
      }
    for (const view of [W.aimTo, W.normal]) this.touchedPoints(view, at, 3);
  }

  /** Its targets eased over this frame's steps from `from` (world), set once a frame before the first: see setAim. */
  setAimFrom(id, from) {
    if (this.later(id, () => this.setAimFrom(id, from.slice()))) return;
    const at = this.pointsOf(id),
      origin = this.originOf(this.sets.get(id).owner ?? 0),
      W = this.W;
    for (let i = 0; i < at.length; i++)
      for (let e = 0, p = 3 * at[i]; e < 3; e++) W.aimFrom[p + e] = from[3 * i + e] - origin[e];
    this.touchedPoints(W.aimFrom, at, 3);
  }

  /** Its targets this step s of the way from setAimFrom's to setTargets', carried by `share` of the frame's move
   * `frame` (3x4 column-major, world), and the change beyond that move eased: target = share from + s (to - frame
   * from). No share: the targets as set. */
  setAim(id, share, frame, s) {
    const n = this.setOf(id).index,
      o = this.originOf(this.setOf(id).owner ?? 0),
      a = 25 * n;
    if (!share) this.W.instanceAim[a + 24] = -1;
    else {
      this.W.instanceAim.set(this.local(share, o), a);
      this.W.instanceAim.set(this.local(frame, o), a + 12);
      this.W.instanceAim[a + 24] = s;
    }
    this.touched(this.W.instanceAim, a, a + 25);
  }

  // (a rigid move about an owner's origin: its translation plus R o - o)
  local(frame, o) {
    return this.localInto(Array.from(frame), o);
  }
  localInto(frame, o) {
    const t0 = frame[0] * o[0] + frame[3] * o[1] + frame[6] * o[2] - o[0],
      t1 = frame[1] * o[0] + frame[4] * o[1] + frame[7] * o[2] - o[1],
      t2 = frame[2] * o[0] + frame[5] * o[1] + frame[8] * o[2] - o[2];
    frame[9] += t0;
    frame[10] += t1;
    frame[11] += t2;
    return frame;
  }

  /** The moving frame it is carried by this step (3x4 column-major delta, world) and how much of it (0 to 1). */
  setFrame(id, frame, carry) {
    const s = this.setOf(id);
    s.frame = s.gone ? both(s.gone, frame) : s.stride > 1 ? Array.from(frame) : frame;
    const local = this.local(s.frame, this.originOf(s.owner ?? 0));
    this.W.instanceFrame.set(local, 12 * s.index);
    this.W.instanceCarry[s.index] = carry;
    this.touched(this.W.instanceFrame, 12 * s.index, 12 * s.index + 12);
    this.touched(this.W.instanceCarry, s.index, s.index + 1);
  }

  /** How hard each of a set's points is held where its target is from now on, N/m (0: not at all): what is held in a shape is let go of so. */
  setTargetStiffness(id, stiffness) {
    if (this.later(id, () => this.setTargetStiffness(id, stiffness.slice()))) return;
    const s = this.sets.get(id);
    s.targetStiffness = stiffness;
    if (!s.inStore) return;
    for (let i = 0; i < s.inStore.length; i++) this.W.targetStiffness[s.inStore[i]] = stiffness[i];
    this.touchedPoints(this.W.targetStiffness, s.inStore, 1);
  }

  /** What a set's rod segments are from now on, each told as add() was, those left out as they are: how hard the turn to the next is to change (`bend`), that turn at rest (`rests`), how open its fibres stand (`open`). What is wound up is stiffer, bent and shut, and comes undone so. */
  setRods(id, told) {
    if (this.later(id, () => this.setRods(id, Object.fromEntries(Object.entries(told).map(([k, v]) => [k, v.slice()]))))) return;
    const s = this.sets.get(id), into = { bend: this.W.rodBend, rests: this.W.rodRest, open: this.W.rodOpen };
    s.rods = { ...s.rods, ...told };
    if (!s.inStore) return;
    for (const [name, values] of Object.entries(told)) {
      const wide = values.length / s.inRods.length;
      s.inRods.forEach((q, k) => { for (let e = 0; e < wide; e++) into[name][wide * q + e] = values[wide * k + e]; });
      this.touchedPoints(into[name], s.inRods, wide);
    }
  }

  /** How its frame lies from now on (a quaternion x, y, z, w): its held rod segments turn with it. */
  setTurn(id, turn) {
    const s = this.sets.get(id);
    s.turn = Array.from(turn);
    if (!s.inStore) return;
    this.W.instanceTurn.set(s.turn, 4 * s.index);
    this.touched(this.W.instanceTurn, 4 * s.index, 4 * s.index + 4);
  }

  /**
   * An owner's collider this step: program, its host's (compile()'s of the SDF core: { texels, length, bound, ops,
   * structure }), in the owner's frame (relative to originOf(owner)); places, each shape's place now (3x4 column-major,
   * 12 numbers an id the program gives its shapes: where a point of it in its own space lies in the world), so its
   * motion this step is this place after the last; and the groups it is in (instances whose mask meets them keep off
   * it). A program of another structure, or none (null), rebuilds the store. Given each step its shapes move.
   */
  setColliders(owner, program, places, group = 1) {
    const was = this.colliders.get(owner);
    if (!program) {
      if (was) this.colliders.delete(owner), this.changed();
      return;
    }
    const same = was?.program.structure === program.structure && was.program.length === program.length && was.places.length === places.length;
    // (the last step's place buffers taken again, so a step allocates none)
    const reuse = same && was.spare?.length === places.length;
    const had = {
      program,
      places: reuse ? was.spare.set(places) ?? was.spare : Float64Array.from(places),
      spare: same ? was.places : null,
      motion: reuse ? was.motion.fill(0) : new Float32Array(places.length).fill(0),
      group,
      bound: program.bound ?? UNBOUNDED,
      sweep: 0,
      held: false,
      // (over how many steps it stands: the one it is given for, and those after it in which all its sets rest)
      over: 0,
    };
    this.motions(had, same && !was.held && !was.teleported ? was.places : null, this.originOf(owner), was?.over);
    this.colliders.set(owner, had);
    if (!same) return this.changed();
    if (this.stale && !(this.making && this.built?.colliderStart.has(owner))) return;
    this.writeCollider(this.W, this.colliderStart.get(owner), had);
  }

  /** Room for an owner's collider ahead of its first setColliders (its program's structure, at any place), whose
   * shapes then start still. */
  holdColliders(owner, program, shapes) {
    if (this.colliders.has(owner)) return;
    this.setColliders(owner, program, new Float64Array(12 * shapes));
    this.colliders.get(owner).held = true;
  }

  // each shape's motion this step in the owner's frame, from its place a step ago (none: still), and the most any moved
  // within the collider's bound: at its centre, and by its turn and stretch (A - I) times its radius at most
  // (of one step each, where they are given over several)
  motions(had, was, origin, over = 1) {
    const { places, motion, bound } = had, step = (this.stepScratch ??= new Array(12));
    had.sweep = 0;
    for (let k = 0; k < places.length; k += 12) {
      const local = was ? this.localInto(after(places, was, k, step), origin) : IDENTITY;
      if (was && over > 1) for (let e = 0; e < 12; e++) local[e] = IDENTITY[e] + (local[e] - IDENTITY[e]) / over;
      motion.set(local, k);
      let c2 = 0, turn = 0;
      for (let e = 0; e < 3; e++) c2 += (local[e] * bound[0] + local[3 + e] * bound[1] + local[6 + e] * bound[2] + local[9 + e] - bound[e]) ** 2;
      for (let e = 0; e < 9; e++) turn += (local[e] - (e % 4 === 0 ? 1 : 0)) ** 2;
      had.sweep = Math.max(had.sweep, Math.sqrt(c2) + Math.sqrt(turn) * bound[3]);
    }
  }

  // an owner's collider into a store W at its start { row, texel, shape }, its evaluator made anew on the CPU
  writeCollider(W, { row, texel, shape }, { program, motion, group, bound, sweep }) {
    W.program.set(program.texels, 4 * texel);
    W.motion.set(motion, 12 * shape);
    W.colliderProgram.set([texel, shape, group], 3 * row);
    W.colliderBound.set(bound, 4 * row);
    W.colliderSweep[row] = sweep;
    W.colliderSlack[row] = program.slack ?? 0;
    W.programs[texel] = undefined;
    if (W !== this.built?.W) return;
    this.touched(W.program, 4 * texel, 4 * texel + program.texels.length);
    this.touched(W.motion, 12 * shape, 12 * shape + motion.length);
    for (const [view, width] of [[W.colliderProgram, 3], [W.colliderBound, 4], [W.colliderSweep, 1], [W.colliderSlack, 1]])
      this.touched(view, width * row, width * (row + 1));
  }

  /** Put its points at positions with velocities (at rest without), its rows' multipliers cleared (a teleport). */
  reset(id, positions, velocities) {
    if (this.later(id, () => this.reset(id, positions.slice(), velocities?.slice()))) return;
    const set = this.setOf(id),
      at = set.inStore,
      origin = this.originOf(set.owner ?? 0),
      W = this.W;
    set.shift.fill(0);
    // (its owner's colliders start still at their next place: a teleport is no motion)
    const had = this.colliders.get(set.owner ?? 0);
    if (had) had.teleported = true;
    W.instanceShift.fill(0, 3 * set.index, 3 * set.index + 3);
    this.touched(W.instanceShift, 3 * set.index, 3 * set.index + 3);
    for (let i = 0; i < at.length; i++) {
      for (let e = 0, p = 3 * at[i]; e < 3; e++) {
        W.x[p + e] = W.x0[p + e] = W.xi[p + e] = W.xWas[p + e] = positions[3 * i + e] - origin[e];
        W.targetWas[p + e] = W.target[p + e];
        W.v[p + e] = W.vWas[p + e] = velocities ? velocities[3 * i + e] : 0;
      }
      for (let k = SLOTS * at[i]; k < SLOTS * (at[i] + 1); k++) {
        W.slotLambda[k] = 0;
        W.slotPenalty[k] = 0;
        W.slotPenaltyT[k] = 0;
        W.slotFriction.fill(0, 3 * k, 3 * k + 3);
      }
    }
    if (set.rods) {
      for (let k = 0; k < set.inRods.length; k++) W.rodQ.set(turned(set.turn, set.rods.poses, 4 * k), 4 * set.inRods[k]);
      this.touchedPoints(W.rodQ, set.inRods, 4);
    }
    for (const field of ["x", "x0", "xi", "v", "vWas", "xWas", "targetWas"])
      this.touchedPoints(W[field], at, 3);
    for (const field of ["slotLambda", "slotPenalty", "slotPenaltyT"])
      this.touchedPoints(W[field], at, SLOTS);
    this.touchedPoints(W.slotFriction, at, 3 * SLOTS);
  }

  /** Its positions now (world), in its own order (a view kept for it, filled on each call). */
  positions(id) {
    const s = this.setOf(id),
      origin = this.originOf(s.owner ?? 0),
      out = (s.positionsView ??= new Float64Array(3 * s.count)),
      at = s.inStore,
      x = this.W.x;
    const ox = origin[0] + s.shift[0], oy = origin[1] + s.shift[1], oz = origin[2] + s.shift[2];
    for (let i = 0; i < at.length; i++) {
      const p = 3 * at[i];
      out[3 * i] = x[p] + ox;
      out[3 * i + 1] = x[p + 1] + oy;
      out[3 * i + 2] = x[p + 2] + oz;
    }
    return out;
  }

  /** Its velocities now, in its own order (on the GPU, current only after sync()). */
  velocities(id) {
    const s = this.setOf(id);
    return this.gather(this.W.v, s.inStore, (s.velocitiesView ??= new Float32Array(3 * s.count)));
  }

  gather(field, at, out) {
    for (let i = 0; i < at.length; i++)
      for (let e = 0; e < 3; e++) out[3 * i + e] = field[3 * at[i] + e];
    return out;
  }

  /** Its wind (m/s) from now on. */
  setWind(id, wind) {
    const n = this.setOf(id).index;
    this.W.instanceWind.set(wind, 3 * n);
    this.touched(this.W.instanceWind, 3 * n, 3 * n + 3);
  }

  /** How what it lies in goes at each of its points from now on (m/s, x y z a point), over its wind: a current, a wake, a gust; null for still. */
  setFlow(id, flows) {
    if (this.later(id, () => this.setFlow(id, flows?.slice() ?? null))) return;
    const at = this.pointsOf(id), { flow } = this.W;
    for (let i = 0; i < at.length; i++) for (let e = 0; e < 3; e++) flow[3 * at[i] + e] = flows ? flows[3 * i + e] : 0;
    this.touchedPoints(flow, at, 3);
  }

  /** The water about it from now on: its surface's height at the world's x = z = 0 and its slopes along x and z, or null for none. */
  setWater(id, surface) {
    const { index: n, owner } = this.setOf(id), o = this.originOf(owner ?? 0);
    const [h, sx, sz] = surface ?? NO_WATER;
    const set = this.setOf(id);
    if (!surface && !set.watered) return;
    set.watered = !!surface;
    if (surface) set.damp = set.dries > 0 ? DRY / set.dries : Infinity;
    this.W.instanceWater.set(surface ? [h + sx * o[0] + sz * o[2] - o[1], sx, sz] : NO_WATER, 3 * n);
    this.touched(this.W.instanceWater, 3 * n, 3 * n + 3);
  }

  /** How wet a set is at each of its points (0 to 1), as one that comes from another world was there. */
  setWet(id, wet) {
    if (this.later(id, () => this.setWet(id, wet.slice()))) return;
    const at = this.pointsOf(id), set = this.setOf(id);
    for (let i = 0; i < at.length; i++) this.W.wet[at[i]] = wet[i];
    set.damp = set.dries > 0 ? DRY / set.dries : Infinity;
    this.touchedPoints(this.W.wet, at, 1);
  }

  // whether water runs this step: some set is about water, or has not been out of it long enough to be dry
  watering(dt) {
    let any = 0;
    for (const s of this.sets.values()) {
      if (s.damp > 0) any = 1;
      if (!s.watered && s.damp > 0 && !this.W.instanceAsleep[s.index]) s.damp -= dt;
    }
    return any;
  }

  /** Asleep, its points hold still and go unsolved until it wakes. */
  setAsleep(id, asleep) {
    const n = this.setOf(id).index;
    this.W.instanceAsleep[n] = asleep ? 1 : 0;
    this.touched(this.W.instanceAsleep, n, n + 1);
  }

  /** The next step keeps the places the last one ended at, for drawing between them: once a frame, before its first step. A set of a stride ends a step of its own with the last of the frame's `steps`, where they are told. */
  keepDrawn(steps = 0) {
    this.W.keeping = 1;
    this.left = steps;
  }

  /** run's steps together: on WebGPU, one submit for them all. */
  together(run) {
    if (this.gpu?.batched) this.gpu.batched(run);
    else run();
  }

  /**
   * The most of each field over each set's points, one row per id in ids and one value per field, measured on the
   * device: 'stretch', a spring's length over its rest; 'depth', how far past its contact's surface a point lies (m, 0
   * with none); 'speed', m/s; 'nan', how many points have no place; 'deviation', the mean distance from the targets
   * (m, the one field not a most). Optional: measured only when asked, as the next
   * step ends on a GPU (read back a step or so late, never waited on), at once on the CPU.
   */
  reduce(ids, fields = REDUCED) {
    const asked = new Promise((resolve) => (this.asked ??= []).push({ ids, fields, resolve }));
    if (!this.gpu) {
      for (let i = 0; i < this.W.pointCount; i++) kernels.measure(i, this.W);
      this.answer({ values: this.W.measured, away: this.W.away });
    } else this.W.measuring = 1;
    return asked;
  }

  // (on a GPU: measure ran this step, its values read back as they land)
  measured() {
    this.W.measuring = 0;
    const asked = this.asked;
    this.asked = null;
    this.gpu.measured(this).then((values) => this.answer(values, asked));
  }

  answer(values, asked = this.asked) {
    if (asked === this.asked) this.asked = null;
    for (const { ids, fields, resolve } of asked ?? []) {
      const rows = new Float32Array(ids.length * fields.length);
      ids.forEach((id, r) => {
        const at = this.sets.get(id)?.inStore ?? [];
        fields.forEach((f, c) => (rows[r * fields.length + c] = reduced(values, at, f)));
      });
      resolve(rows);
    }
  }

  /** One step of dt seconds, on the device in use. */
  step(dt) {
    const W = this.W;
    W.dt = dt;
    W.watering = this.watering(dt);
    W.time = (W.time + dt) % LOOP;
    this.strode();
    if (this.gpu) this.gpu.step(this);
    else
      for (const s of this.steps) {
        if (s.when && !W[s.when]) continue;
        const kernel = kernels[s.kernel];
        W.colourOffset = s.colourOffset;
        W.count = s.count;
        for (let k = 0; k < s.count; k++) kernel(k, W);
        this.recording?.(s, W);
      }
    W.keeping = 0;
    if (W.measuring) this.measured();
    // (the origins' moves taken once, by the sets in the store)
    for (const s of this.sets.values()) if (s.inStore) s.shift.fill(0);
    if (W.instanceShift.some((v) => v !== 0)) {
      W.instanceShift.fill(0);
      this.touched(W.instanceShift, 0, W.instanceShift.length);
    }
  }

  // (each set steps once its stride of the world's steps has gone, over all of them, and rests until then; where a frame's
  // steps are told, so that its last is always the frame's last, and what is drawn is never behind)
  strode() {
    const { W } = this;
    W.roding = 0;
    for (const [owner, c] of this.colliders) if (!c.over || this.rests(owner)) c.over++;
    const left = this.left > 0 ? this.left - 1 : null;
    for (const s of this.sets.values()) {
      if (!s.inStore) continue;
      const n = s.index, steps = this.goes(s, left);
      s.covers++;
      const covers = steps ? s.covers : 0;
      if (W.instanceCovers[n] !== covers) {
        W.instanceCovers[n] = covers;
        this.touched(W.instanceCovers, n, n + 1);
      }
      if (steps && s.rods && !W.instanceAsleep[n]) W.roding = 1;
      s.gone = steps ? null : (s.frame ?? null);
      if (steps) s.covers = 0;
    }
    this.left = left ?? 0;
  }

  // whether a set takes a step of its own at the world's next, `left` of its frame's after that
  goes(s, left) {
    const stride = this.gpu?.strideless ? 1 : (s.stride ?? 1);
    return s.covers + 1 >= stride || (left !== null && left % stride === 0);
  }

  /** Whether all of an owner's sets rest at the world's next step: its colliders need no placing for it, and the next they are given have moved over both. */
  rests(owner) {
    const left = this.left > 0 ? this.left - 1 : null;
    let any = false;
    for (const s of this.sets.values()) {
      if ((s.owner ?? 0) !== owner) continue;
      if (!s.inStore || this.goes(s, left)) return false;
      any = true;
    }
    return any;
  }

  /** How many of the world's steps each of a set's own covers from now on (1: it steps with them). */
  setStride(id, stride) {
    this.sets.get(id).stride = stride;
  }

  /**
   * Record the CPU solve: after every dispatch, `fields` (store field names) are copied into a frame for `see`, called
   * with each step's frames ({ kernel, iteration, values }) when it ends. Pass nothing to stop.
   */
  record(fields, see) {
    if (!fields) return void (this.recording = null);
    let frames = [];
    this.recording = (s, W) => {
      frames.push({ kernel: s.kernel, values: Object.fromEntries(fields.map((f) => [f, W[f].slice()])) });
      if (s === this.steps.at(-1)) see(frames), (frames = []);
    };
  }

  /** Run on a WebGPU device, a WebGL 2 context, a store an engine gives (one with load), or the CPU (null), carrying on from the current state; handBack: called after each draw it makes as it readies (gl.js warm). */
  async useDevice(device, handBack) {
    if (this.gpu) {
      await this.gpu.sync(this);
      this.gpu.destroy();
      this.gpu = null;
    }
    if (device) {
      if (isGl(device) && this.W.rodCount) throw new Error("rods are not solved on WebGL 2: step their world on the CPU");
      const gpu = typeof device.load === "function" ? device : isGl(device) ? new GlStore(device) : new GpuStore(device);
      // (the world steps on the CPU while it builds)
      await gpu.prepare?.(this);
      this.gpu = gpu;
      gpu.load(this);
      await gpu.warm?.(this, handBack);
    }
  }

  /** The whole state back from the GPU (no-op on the CPU). */
  async sync() {
    await this.gpu?.sync(this);
  }

  touched(view, from, to) {
    this.gpu?.touched(view, from, to);
  }

  // (a set's points, width values each, written: their span uploaded)
  touchedPoints(view, at, width) {
    if (!this.gpu) return;
    let low = Infinity,
      high = -1;
    for (const p of at) {
      low = Math.min(low, p);
      high = Math.max(high, p);
    }
    if (high >= 0) this.touched(view, width * low, width * (high + 1));
  }

  // ---- the store rebuilt from the sets (on add or remove, never per step), made beside the one in use (maker) and
  // taken over with each set's state carried on (swap)
  build() {
    this.making ??= this.maker();
    while (this.making.slice());
    this.swap();
  }

  /** The next store made beside the one in use, slice by slice until until() says time is up, as a game spreads a join
   * over frames while the store in use steps on; it takes over once made and, on a device that builds its programs beside
   * the frames, once those are there. Whether any is left. With no until it is made at one go. */
  prepare(until = null) {
    if (!this.stale) return false;
    this.making ??= this.maker();
    while (this.making.slice()) if (until?.()) return true;
    const { steps, drawing, colliderStart } = this.making.made;
    if (until && this.gpu?.ahead && !this.gpu.ahead(this.programsFrom(colliderStart), steps, this.host, !!drawing)) return true;
    this.swap();
    return false;
  }

  // a store for the sets as they are, made a slice at a time: each set's colours, the layout, each set's rows, the
  // adjacency and the drawing. slice() makes the next; whether any is left
  maker() {
    const made = { sets: [...this.sets.values()], placed: new Map() },
      slices = [
        ...made.sets.map((s) => () => (s.colours ??= colours(s))),
        () => this.lay(made),
        ...made.sets.flatMap((s) => [
          () => this.writeInstance(s, made),
          ...chunks(s.count, (from, to) => this.writePoints(s, made, from, to)),
          ...chunks(s.springs.length / 4, (from, to) => this.writeSprings(s, made, from, to)),
          ...chunks(s.hinges.length / 6, (from, to) => this.writeHinges(s, made, from, to)),
          ...chunks(rodsOf(s), (from, to) => this.writeRods(s, made, from, to)),
        ]),
        ...chunks(springsOf(made.sets), (from, to) => adjacentCount(made, from, to)),
        ...chunks(made.sets.reduce((n, s) => n + s.count, 0), (from, to) => adjacentStart(made, from, to)),
        ...chunks(springsOf(made.sets), (from, to) => adjacentFill(made, from, to)),
        () => (made.drawing = this.drawingOf(made.W, (s) => made.placed.get(s).inStore)),
        ...(this.built ? [
          ...made.sets.map((s) => () => s.inStore && keptFrom(made, s)),
          ...chunks(made.sets.reduce((n, s) => n + s.count, 0), (from, to) => keptRuns(made, from, to)),
          () => keptSpansOf(made, this.built.layout),
        ] : []),
      ];
    let k = 0;
    return { made, slice: () => (k < slices.length && slices[k++](), k < slices.length) };
  }

  // each set's place in the store (its index, first spring and points, numbered by colour) and the store laid out
  lay(made) {
    const { sets, placed } = made;
    let springs = 0,
      adjacency = 0;
    for (const s of sets) {
      placed.set(s, { index: placed.size, springStart: springs, inStore: new Int32Array(s.count) });
      springs += rowsOf(s);
      adjacency += s.springs.length / 2 + (2 * s.hinges.length) / 3;
    }
    const { points, colourStart } = number(sets, placed);
    const { rods, rodStart } = numberRods(sets, placed);
    // (each owner's collider: its row, first texel and first shape)
    const colliderStart = new Map(), compiled = new Map();
    let texels = 0,
      shapes = 0;
    for (const [owner, { program, places }] of this.colliders) {
      colliderStart.set(owner, { row: colliderStart.size, texel: texels, shape: shapes });
      compiled.set(texels, program);
      texels += program.texels.length / 4;
      shapes += places.length / 12;
    }
    const layout = layoutOf({
      points,
      springs,
      rods,
      adjacency,
      instances: sets.length,
      colliders: colliderStart.size,
      texels,
      shapes,
      cells: CELLS,
      cellCapacity: this.cellCapacity,
    });
    // (the host's evaluators of the programs on the CPU, by first texel: colliders.js)
    const programs = [];
    const { arrays, W } = storeOf(layout, {
      ...this.scalars,
      programs,
      pointCount: points,
      slotCount: SLOTS * points,
      springCount: springs,
      rodCount: rods,
      strandCount: sets.reduce((n, s) => n + strandsOf(s).length, 0),
      instanceCount: sets.length,
      cells: CELLS,
      touching: +sets.some((s) =>
        s.own > 0 ||
        sets.some(
          (t) =>
            t !== s &&
            ((t.owner ?? 0) === (s.owner ?? 0) || (s.lies !== undefined && t.owner === s.lies)) &&
            (t.group ?? 1) & (s.mask ?? 0),
        ),
      ),
    });
    programs.load = (first) => {
      if (!this.host) throw new Error("a collider wants a host to evaluate its program (PointWorld's colliders)");
      const { length, structure, bound } = compiled.get(first);
      return (programs[first] = this.host.cpu({ texels: W.program.subarray(4 * first), length, structure, bound }));
    };
    const steps = plan(W, colourStart, this.iterations, rodStart, this.rodIterations);
    Object.assign(made, { W, arrays, layout, colliderStart, colourStart, rodStart, steps, from: new Int32Array(points).fill(-1), run: [-1, -1, 0], runs: [], spans: [], strands: 0, strandRows: 0 });
  }

  // the store made taking over: each set's points kept from the one in use (as its rows run in both: carry), on the
  // host and by its device alike, the colliders as they are, and the writes that waited for it
  swap() {
    const made = this.making.made,
      { W, sets, placed, arrays, layout, colliderStart, colourStart, rodStart, steps, drawing, runs, spans } = made,
      was = this.built;
    this.making = null;
    this.stale = false;
    this.carryShares();
    for (const s of sets) Object.assign(s, placed.get(s), { positionsView: null, velocitiesView: null });
    for (let k = 0; k < spans.length; k += 3) arrays.F.set(was.arrays.F.subarray(spans[k], spans[k] + spans[k + 2]), spans[k + 1]);
    for (const s of sets) W.instanceShift.set(s.shift, 3 * s.index);
    // (in its arrays before it is built: its device takes them whole)
    for (const [owner, had] of this.colliders) this.writeCollider(W, colliderStart.get(owner), had);
    this.built = { W, arrays, layout, colliderStart, colourStart, rodStart, steps, drawing };
    if (drawing)
      drawing.ids.forEach((id, k) => {
        const d = this.drawings.get(id), { DF } = drawing.tables.arrays, { offsets } = drawing.tables.layout;
        DF[offsets.partShare + k] = d.share;
        DF[offsets.partAim + k] = d.aim;
        DF[offsets.partThick + k] = d.thick ?? 0;
      });
    // (a device's store keeps the same runs from its own, the writes it holds put there first)
    this.carry = was ? { runs, spans } : null;
    this.gpu?.load(this);
    this.carry = null;
    for (const s of sets) for (const write of s.writes.splice(0)) write();
    this.generation++;
  }

  // whether a write to a set waits for the build to come (kept on the set, written once built), so a frame's joins cost
  // one build; while the next is made beside, only a set the store in use lacks waits
  later(id, write) {
    const s = this.sets.get(id);
    if (!this.stale || !s?.writes || (this.making && this.built && s.inStore)) return false;
    s.writes.push(write);
    return true;
  }

  // a set's instance in a store made (its state carried on as it takes over, swap)
  writeInstance(s, { W, placed, colliderStart }) {
    const { index: n } = placed.get(s);
    W.instanceGravity[n] = s.gravity ?? 1;
    W.instanceDamping[n] = s.damping ?? 0;
    W.instanceFriction[n] = s.friction ?? 0;
    W.instanceThickness[n] = s.thickness ?? 0.01;
    W.instanceWind.set(s.wind ?? [0, 0, 0], 3 * n);
    W.instanceAir[n] = s.air ?? 0;
    [W.instanceFibre[n], W.instanceFibreHeavy[n], W.instanceFibreOpen[n]] = s.fibre ?? [0, 1, 1];
    W.instanceRound[n] = s.round ?? 0;
    W.instanceGusts[n] = s.gusts ?? 0;
    W.instanceRamp[n] = s.ramp ?? this.ramp;
    W.instanceDensity[n] = s.density ?? 0.25;
    W.instanceAbsorbs[n] = s.absorbs ?? 0;
    W.instanceDries[n] = s.dries ?? 0;
    W.instanceWater.set(NO_WATER, 3 * n);
    W.instanceAsleep[n] = 0;
    W.instanceOwner[n] = s.owner ?? 0;
    W.instanceGroup[n] = s.group ?? 1;
    W.instanceLies[n] = s.lies ?? -1;
    W.instanceOwn[n] = s.own ?? 0;
    W.instanceAcross[n] = s.across ?? 1e3;
    W.instanceMask[n] = s.mask ?? 0;
    W.instanceContactRange[n] = s.contactRange ?? 0.03;
    W.instanceCollider[n] = colliderStart.get(s.owner ?? 0)?.row ?? -1;
    W.instanceFrame.set([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 12 * n);
    W.instanceAim[25 * n + 24] = -1;
    W.instanceTurn.set(s.turn ?? [0, 0, 0, 1], 4 * n);
  }

  // a set's points from..to in a store made
  writePoints(s, { W, placed }, from, to) {
    const { inStore: at, index: n } = placed.get(s),
      origin = this.originOf(s.owner ?? 0);
    for (let i = from; i < to; i++) {
      const p = at[i];
      for (let e = 0; e < 3; e++) {
        W.x[3 * p + e] = W.x0[3 * p + e] = W.xWas[3 * p + e] = s.positions[3 * i + e] - origin[e];
        W.target[3 * p + e] = W.targetWas[3 * p + e] = W.aimFrom[3 * p + e] = W.aimTo[3 * p + e] = s.positions[3 * i + e] - origin[e];
      }
      W.mass[p] = W.heft[p] = s.masses[i];
      W.weighs[p] = 1;
      W.radius[p] = s.radius?.[i] ?? -1;
      W.depth[p] = s.depth?.[i] ?? -1;
      for (let e = 0; e < 3; e++) W.cut[4 * p + e] = (s.cut?.[3 * i + e] ?? 0) / (s.fold || 1);
      W.cut[4 * p + 3] = s.stands?.[i] ?? 0;
      W.targetStiffness[p] = s.targetStiffness?.[i] ?? 0;
      W.attachTo[p] = s.attachTo?.[i] >= 0 ? at[s.attachTo[i]] : -1;
      W.attachLength[p] = s.attachLength?.[i] ?? 0;
      W.instance[p] = n;
      W.passes[p] = s.passes?.[i] ?? ALL;
      W.rodAt[p] = -1;
      W.normal[3 * p + 1] = 1;
    }
  }

  // a set's springs from..to in a store made
  writeSprings(s, { W, placed }, from, to) {
    const { inStore: at, springStart } = placed.get(s), springs = s.springs;
    for (let k = from; k < to; k++) {
      const r = springStart + k;
      W.springA[r] = at[springs[4 * k]];
      W.springB[r] = at[springs[4 * k + 1]];
      W.springC[r] = W.springD[r] = -1;
      W.springRest[r] = springs[4 * k + 2];
      W.springK[r] = springs[4 * k + 3];
    }
  }

  // a set's rods from..to in a store made, turned as its instance lies now
  writeRods(s, made, from, to) {
    const { W, placed } = made;
    const { index, inStore: at, inRods } = placed.get(s), { points, after, lengths, stretch, bend, rests, poses, open } = s.rods, before = beforeOf(s.rods);
    if (from === 0)
      for (const [first, count] of strandsOf(s)) {
        W.strandFirst[made.strands] = inRods[first];
        W.strandSize[made.strands] = count;
        W.strandAt[made.strands++] = made.strandRows;
        made.strandRows += count;
      }
    for (let k = from; k < to; k++) {
      const q = inRods[k];
      W.rodA[q] = at[points[2 * k]];
      W.rodB[q] = at[points[2 * k + 1]];
      if (stretch[k] > 0) W.rodAt[W.rodB[q]] = q;
      W.rodLength[q] = lengths[k];
      W.rodOpen[q] = open?.[k] ?? 1;
      W.rodStretch[q] = stretch[k];
      W.rodBend[q] = bend[k];
      W.rodAfter[q] = after[k] < 0 ? -1 : inRods[after[k]];
      W.rodInstance[q] = index;
      for (let e = 0; e < 4; e++) {
        W.rodRest[4 * q + e] = rests[4 * k + e];
        W.rodPose[4 * q + e] = poses[4 * k + e];
      }
      W.rodQ.set(turned(s.turn, poses, 4 * k), 4 * q);
      W.rodBefore[q] = before[k] < 0 ? -1 : inRods[before[k]];
    }
  }

  // a set's hinges from..to in a store made, as rows after its springs
  writeHinges(s, { W, placed }, from, to) {
    const { inStore: at, springStart } = placed.get(s), hinges = s.hinges;
    for (let k = from; k < to; k++) {
      const r = springStart + s.springs.length / 4 + k;
      W.springA[r] = at[hinges[6 * k]];
      W.springB[r] = at[hinges[6 * k + 1]];
      W.springC[r] = at[hinges[6 * k + 2]];
      W.springD[r] = at[hinges[6 * k + 3]];
      W.springRest[r] = hinges[6 * k + 4];
      W.springK[r] = hinges[6 * k + 5];
    }
  }
}

// each point's rows, as the adjacency (its springs and hinges in their order): rows from..to counted at their points
function adjacentCount({ W }, from, to) {
  const { springA, springB, springC, springD, adjStart } = W;
  for (let r = from; r < to; r++) {
    adjStart[springA[r] + 1]++;
    adjStart[springB[r] + 1]++;
    if (springC[r] < 0) continue;
    adjStart[springC[r] + 1]++;
    adjStart[springD[r] + 1]++;
  }
}
// (points from..to's first row, the counts summed; each point's next row starts there)
function adjacentStart(made, from, to) {
  const { adjStart } = made.W;
  for (let p = from; p < to; p++) adjStart[p + 1] += adjStart[p];
  if (to === made.W.pointCount) made.next = adjStart.slice(0, to);
}
// (rows from..to listed at their points)
function adjacentFill({ W, next }, from, to) {
  const { springA, springB, springC, springD, adjRow } = W;
  for (let r = from; r < to; r++) {
    adjRow[next[springA[r]]++] = r;
    adjRow[next[springB[r]]++] = r;
    if (springC[r] < 0) continue;
    adjRow[next[springC[r]]++] = r;
    adjRow[next[springD[r]]++] = r;
  }
}
const rodsOf = (s) => (s.rods ? s.rods.lengths.length : 0);
const rowsOf = (s) => s.springs.length / 4 + s.hinges.length / 6;
// (each segment's before it along its rod, -1 for none)
function beforeOf({ after }) {
  const before = new Int32Array(after.length).fill(-1);
  after.forEach((next, k) => next >= 0 && (before[next] = k));
  return before;
}
// (each strand of a set's rods: its first free segment and how many from there)
function strandsOf({ rods }) {
  if (!rods) return [];
  const before = beforeOf(rods), out = [];
  rods.stretch.forEach((k, i) => {
    if (k <= 0 || (before[i] >= 0 && rods.stretch[before[i]] > 0)) return;
    let count = 0;
    for (let q = i; q >= 0; q = rods.after[q]) count++;
    out.push([i, count]);
  });
  return out;
}
// (the quaternion at k of poses turned by turn)
function turned(turn, poses, k) {
  const [sx, sy, sz, sw] = [poses[k], poses[k + 1], poses[k + 2], poses[k + 3]];
  if (!turn) return [sx, sy, sz, sw];
  const [x, y, z, w] = turn;
  return [w * sx + x * sw + y * sz - z * sy, w * sy - x * sz + y * sw + z * sx, w * sz + x * sy - y * sx + z * sw, w * sw - x * sx - y * sy - z * sz];
}
// the rods' segments numbered so no two that meet are solved together: every other one along each rod first
function numberRods(sets, placed) {
  const odd = sets.map((s) => {
    const of = new Uint8Array(rodsOf(s));
    s.rods?.after.forEach((next, k) => next >= 0 && (of[next] = 1 - of[k]));
    return of;
  });
  let next = 0;
  const rodStart = [0];
  sets.forEach((s, n) => (placed.get(s).inRods = new Int32Array(odd[n].length)));
  for (const colour of [0, 1]) {
    sets.forEach((s, n) => odd[n].forEach((own, k) => own === colour && (placed.get(s).inRods[k] = next++)));
    rodStart.push(next);
  }
  return { rods: next, rodStart: next ? rodStart : [0] };
}
const springsOf = (sets) => sets.reduce((n, s) => n + rowsOf(s), 0);

// where each of a set's points was in the store in use (made.from: by the new store's point, -1 for none)
function keptFrom({ from, placed }, s) {
  const to = placed.get(s).inStore, was = s.inStore;
  for (let i = 0; i < s.count; i++) from[to[i]] = was[i];
}

// the runs of points both stores hold alike, over the new store's points from..to (from, to, count each: in the new
// store's order, so a set's colour is one run; made.run the one still growing)
function keptRuns({ from: was, run, runs }, from, to) {
  for (let p = from; p < to; p++) {
    const f = was[p];
    if (f < 0) continue;
    if (run[2] > 0 && run[0] + run[2] === f && run[1] + run[2] === p) run[2]++;
    else {
      if (run[2] > 0) runs.push(run[0], run[1], run[2]);
      run[0] = f;
      run[1] = p;
      run[2] = 1;
    }
  }
}
// (the last run, and the spans of every kept field the runs make)
function keptSpansOf(made, was) {
  const { run, runs } = made;
  if (run[2] > 0) runs.push(run[0], run[1], run[2]);
  made.spans = keptSpans(runs, was, made.layout);
}

// n items as slices of at most CHUNK each: do(from, to)
const CHUNK = 1024;
const chunks = (n, run) => Array.from({ length: Math.ceil(n / CHUNK) }, (_, k) => () => run(CHUNK * k, Math.min(n, CHUNK * (k + 1))));

// a set's free points coloured greedily so no two sharing a spring or a hinge solve together (-1 held, or a rod's)
function colours(s) {
  const rodded = new Set(s.rods?.points);
  const near = Array.from({ length: s.count }, () => []);
  for (let k = 0; k < s.springs.length; k += 4) {
    near[s.springs[k]].push(s.springs[k + 1]);
    near[s.springs[k + 1]].push(s.springs[k]);
  }
  for (let k = 0; k < s.hinges.length; k += 6)
    for (let p = 0; p < 4; p++) for (let q = 0; q < 4; q++) if (p !== q) near[s.hinges[k + p]].push(s.hinges[k + q]);
  const colourOf = new Int32Array(s.count).fill(-1);
  for (let i = 0; i < s.count; i++) {
    if (s.masses[i] <= 0 || rodded.has(i)) continue;
    const taken = new Set(near[i].map((j) => colourOf[j]));
    let c = 0;
    while (taken.has(c)) c++;
    colourOf[i] = c;
  }
  return colourOf;
}

// the points numbered by colour (placed: each set's inStore filled), colour c of every set one contiguous range (one
// dispatch, or one pass), the held points after
function number(sets, placed) {
  let most = -1;
  for (const s of sets) for (const own of s.colours) most = Math.max(most, own);
  const colourStart = [0];
  let next = 0;
  for (let c = 0; c <= most; c++) {
    for (const s of sets) s.colours.forEach((own, i) => own === c && (placed.get(s).inStore[i] = next++));
    colourStart.push(next);
  }
  for (const s of sets) s.colours.forEach((own, i) => own < 0 && (placed.get(s).inStore[i] = next++));
  return { points: next, colourStart };
}

// the motion taking a place a step ago (3x4 column-major at k of was) to its place now (at k of now): now was^-1
function after(now, was, k, out = new Array(12)) {
  const a = was[k], b = was[k + 1], c = was[k + 2], d = was[k + 3], e = was[k + 4], f = was[k + 5], g = was[k + 6], h = was[k + 7], i = was[k + 8],
    det = a * (e * i - f * h) - d * (b * i - c * h) + g * (b * f - c * e),
    i0 = (e * i - f * h) / det, i1 = (c * h - b * i) / det, i2 = (b * f - c * e) / det,
    i3 = (f * g - d * i) / det, i4 = (a * i - c * g) / det, i5 = (c * d - a * f) / det,
    i6 = (d * h - e * g) / det, i7 = (b * g - a * h) / det, i8 = (a * e - b * d) / det,
    tx = was[k + 9], ty = was[k + 10], tz = was[k + 11];
  const m = [i0, i1, i2, i3, i4, i5, i6, i7, i8];
  for (let col = 0; col < 3; col++)
    for (let r = 0; r < 3; r++) out[3 * col + r] = now[k + r] * m[3 * col] + now[k + 3 + r] * m[3 * col + 1] + now[k + 6 + r] * m[3 * col + 2];
  const t0 = -(i0 * tx + i3 * ty + i6 * tz), t1 = -(i1 * tx + i4 * ty + i7 * tz), t2 = -(i2 * tx + i5 * ty + i8 * tz);
  for (let r = 0; r < 3; r++) out[9 + r] = now[k + r] * t0 + now[k + 3 + r] * t1 + now[k + 6 + r] * t2 + now[k + 9 + r];
  return out;
}
