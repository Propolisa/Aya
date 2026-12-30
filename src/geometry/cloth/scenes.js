// The Cloth Lab's scenes, the named test scenes of cloth: a fabric's standard tests, then the edge cases cloth meets on a
// Character. Each builds from its parameters into plain arrays (meshes, pin maps, capsules and a skin over time), runs
// on the solver as a Character's cloth does, and measures itself against its targets. The tests and the Lab build from
// these alone.
import { clothAsset, bodyColliders } from './asset.js';
import { clothNormals, createBody, createCloth, dropBody, poolOf, prepareCloth, solveBody, restartCloth, deviation, capsulesOf } from './solver.js';
import { physical, solverFabric, FABRICS, FABRIC_NAMES, KES_FABRICS } from './fabrics.js';
import { chaseAssets, curtainsOf, chaseOf, fabricsOf } from './chase.js';
import { authoredPart, bodyCollider, placedProgram, slotSkins } from '../collider.js';
import { distanceOf } from '@propolisa/sdf';
import { FIT_METHODS } from '../collider-fit.js';
import { MODELS } from '../../models/index.js';

const DT = 1 / 60, G = 9.81, RHO = 0.25, SETTLED = 0.005;
const NO_CAPSULES = { joints: [], ends: [], radii: [] };
// what a scene's cloth runs with but for its Fabric and what the scene sets: free to fall, no Shape, no inertia taken
const BASE = { distance: 50, backstop: null, shape: 0, inertia: 0, collision: true, wind: [0, 0, 0] };

// ---- parameters: { value, min, max, unit, label, step?, scale?, options? } (options: an enum's values and names)
const param = (label, value, min, max, unit = '', more = {}) => ({ label, value, min, max, unit, ...more });
const simulation = (quality) => ({ quality: param('Quality', quality, 1, 40, '', { step: 1 }), iterations: param('Iterations', 3, 1, 12, '', { step: 1 }) });
export const SIMULATION = ['quality', 'iterations'];
const TRIANGLES = { staggered: 'Equilateral', right: 'Right' };
export const paramsOf = (scene, values = {}) => ({ ...Object.fromEntries(Object.entries(scene.params).map(([k, p]) => [k, p.value])), ...values });

// ---- skins: each joint's bind-to-world matrix, 16 column-major a joint
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const skinOf = (...joints) => Float64Array.from(joints.flat());
// turned by yaw about y, then placed at (x, y, z)
const placed = ([x, y, z], yaw = 0) => { const c = Math.cos(yaw), s = Math.sin(yaw); return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, x, y, z, 1]; };
// turned by angle about z through (x, 0, 0)
const tilted = (angle, x = 0) => { const c = Math.cos(angle), s = Math.sin(angle); return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, x - c * x, -s * x, 0, 1]; };
const still = (joints = 1) => { const skin = skinOf(...Array(joints).fill(IDENTITY)); return () => skin; };

// ---- meshes
// A sheet of cols x rows vertices `gap` apart, rows staggered (near equilateral, every other row a vertex longer so its
// sides run straight, as a cut strip's do) or square with one diagonal (right triangles): vertex (r, c) at at(u, v), u
// across and v down the sheet, pinned by pin(r, c, u, v), skinned to joint(r, c); keep(u, v) the vertices whose
// triangles it keeps
export function sheet(cols, rows, { gap, staggered = true, at, pin = () => 1, joint = () => 0, keep = null }) {
  const dy = staggered ? (gap * Math.sqrt(3)) / 2 : gap, width = (cols - 1) * gap;
  const across = (r) => (staggered && r % 2 ? [0, ...Array.from({ length: cols - 1 }, (_, c) => (c + 0.5) * gap), width] : Array.from({ length: cols }, (_, c) => c * gap));
  const positions = [], pins = [], joints = [], uv = [], ids = [];
  for (let r = 0; r < rows; r++) ids.push(across(r).map((u, c) => {
    const v = r * dy;
    positions.push(...at(u, v)); pins.push(pin(r, c, u, v)); joints.push(joint(r, c)); uv.push(u, v);
    return uv.length / 2 - 1;
  }));
  const indices = [], kept = (...vs) => !keep || vs.every((k) => keep(uv[2 * k], uv[2 * k + 1])), add = (...t) => kept(...t) && indices.push(...t);
  // (each pair of rows zipped from the left, a triangle a step along whichever row's next vertex comes first; square
  // rows a step along each in turn)
  for (let r = 0; r + 1 < rows; r++) {
    const a = ids[r], b = ids[r + 1], u = (k) => uv[2 * k];
    for (let i = 0, j = 0, turn = 0; i + 1 < a.length || j + 1 < b.length; turn++) {
      const alongA = j + 1 >= b.length || (i + 1 < a.length && (staggered ? u(a[i + 1]) < u(b[j + 1]) : turn % 2 === 0));
      if (alongA) { add(a[i], b[j], a[i + 1]); i++; } else { add(a[i], b[j], b[j + 1]); j++; }
    }
  }
  const n = positions.length / 3, weights = new Float32Array(4 * n), joint4 = new Float32Array(4 * n);
  for (let k = 0; k < n; k++) { joint4[4 * k] = joints[k]; weights[4 * k] = 1; }
  return { mesh: { positions: Float32Array.from(positions), indices, joints: joint4, weights }, pins: Float32Array.from(pins), dy };
}

// The Banner: COLS x ROWS vertices 5 cm apart at z = AHEAD (joint 0), pinned along its top, with a UV seam down its
// middle (the seam column doubled, as glTF splits vertices there, `offset` m apart); and a torso of rings (joint 1)
// (its own Fabric, as the Banner was first tuned)
const BANNER_FABRIC = { ...physical({ stretch: 0.9, bend: 0.4, damping: 0.2, drag: 0.15 }), friction: 0, thickness: 0.012 };
export const BANNER = { COLS: 7, ROWS: 6, GAP: 0.05, SEAM: 3, AHEAD: 0.12, TORSO: { r: 0.08, from: 0.6, to: 1.0 } };
export function banner({ offset = 0, seamPinned = false, joint = 0 } = {}) {
  const { COLS, ROWS, GAP, SEAM, AHEAD } = BANNER, positions = [], pins = [], index = [];
  const vertex = (c, r, dx = 0) => { positions.push((c - SEAM) * GAP + dx, 1.0 - r * GAP, AHEAD); pins.push(seamPinned && c === SEAM ? 0 : r / (ROWS - 1)); return positions.length / 3 - 1; };
  for (let r = 0; r < ROWS; r++) { index.push([]); for (let c = 0; c < COLS; c++) index[r].push(vertex(c, r)); }
  const seam = Array.from({ length: ROWS }, (_, r) => vertex(SEAM, r, offset));
  const at = (c, r, right) => (c === SEAM && right ? seam[r] : index[r][c]), indices = [];
  for (let r = 0; r + 1 < ROWS; r++) for (let c = 0; c + 1 < COLS; c++) {
    const right = c >= SEAM, a = at(c, r, right), b = at(c + 1, r, right), d = at(c, r + 1, right), e = at(c + 1, r + 1, right);
    indices.push(a, d, b, b, d, e);
  }
  const n = positions.length / 3, joints = new Float32Array(4 * n).fill(joint), weights = new Float32Array(4 * n);
  for (let v = 0; v < n; v++) { weights[4 * v] = 1; joints[4 * v + 1] = joints[4 * v + 2] = joints[4 * v + 3] = 0; }
  return { positions: Float32Array.from(positions), indices, joints, weights, pins: Float32Array.from(pins), seam: seam.map((v, r) => [index[r][SEAM], v]) };
}
export function torso() {
  const { r, from, to } = BANNER.TORSO, positions = [];
  for (let y = from; y <= to + 1e-9; y += 0.04) for (let k = 0; k < 12; k++) positions.push(r * Math.cos((k * Math.PI) / 6), y, r * Math.sin((k * Math.PI) / 6));
  const n = positions.length / 3, joints = new Float32Array(4 * n), weights = new Float32Array(4 * n);
  for (let v = 0; v < n; v++) { joints[4 * v] = 1; weights[4 * v] = 1; }
  return { positions: Float32Array.from(positions), joints, weights };
}
// capsules [{ joint, a, b, ra, rb }] as a Body's colliders
const capsules = (list) => ({ joints: Int32Array.from(list.map((c) => c.joint)), ends: Float64Array.from(list.flatMap((c) => [...c.a, ...c.b])), radii: Float64Array.from(list.flatMap((c) => [c.ra, c.rb])) });

// A walk, run, turn, jump and stop at 60 fps, speed and turning eased as a body's are: each frame's place and yaw
const EASE = 0.15, LEGS = [[60, 0, 0, 0], [180, 1.4, 0, 0], [180, 4, 0, 0], [90, 4, 2, 0], [36, 3, 0, 3], [6, 0, 0, 0], [240, 0, 0, 0]];
// (the frame the jump lands, stopping a fall of 3 m/s at once)
export const LANDED = 60 + 180 + 180 + 90 + 36;
export function* moves() {
  const at = [0, 0, 0]; let yaw = 0, speed = 0, turning = 0;
  for (const [frames, aim, turn, jump] of LEGS) for (let f = 0; f < frames; f++) {
    const k = 1 - Math.exp(-DT / EASE);
    speed += (aim - speed) * k; turning += (turn - turning) * k; yaw += turning * DT;
    at[0] += Math.sin(yaw) * speed * DT; at[2] += Math.cos(yaw) * speed * DT;
    at[1] = jump ? Math.max(0, jump * (f / 60) - 4.9 * (f / 60) ** 2) : 0;
    yield { at: [...at], yaw };
  }
}
const MOVES = [...moves()];
// both banner joints' skin `after` s into the moves (held where they end), `dx` m aside
const moving = (after, dx = 0) => { const m = MOVES[Math.max(0, Math.min(MOVES.length - 1, Math.round(after / DT) - 1))], s = placed([m.at[0] + dx, m.at[1], m.at[2]], m.yaw); return skinOf(s, s); };
export const MOVES_END = MOVES.length * DT;

// ---- measures of a cloth now
// its most stretched edge, as a length over its rest length
export function stretchOf(cloth, asset) {
  let most = 0;
  for (let k = 0; k < asset.edges.length; k += 2) {
    const p = 3 * asset.edges[k], q = 3 * asset.edges[k + 1], x = cloth.x;
    most = Math.max(most, Math.hypot(x[p] - x[q], x[p + 1] - x[q + 1], x[p + 2] - x[q + 2]) / asset.edgeLengths[k / 2]);
  }
  return most;
}
// how far the deepest of points (flat x, y, z arrays) is inside a Body's collider placed by skin (each joint's
// bind-to-world matrix), m (0 when none is): the collider's program as the store collides with it, each point's bounds
// skipping all that lies off it
export function insideOf(body, skin, ...points) {
  const d = distanceAt(body, skin);
  return d ? Math.max(0, ...points.map((x) => deepest(d, x))) : 0;
}
// (on a copy of the shapes: the solver takes a place it saw last for one that has not moved, so nobody else may set them)
const copies = new WeakMap(), copyOf = (c) => copies.get(c) ?? copies.set(c, { ...c, ...structuredClone({ scene: c.scene, places: c.places }), spares: undefined }).get(c);
const distanceAt = (body, skin) => body.colliders && distanceOf(placedProgram(copyOf(body.colliders), slotSkins(body.colliders, skin), [0, 0, 0]));
const deepest = (d, x) => { let most = 0; for (let o = 0; o < x.length; o += 3) most = Math.max(most, -d(x[o], x[o + 1], x[o + 2], 0)); return most; };
const fastestOf = (v) => { let most = 0; for (let o = 0; o < v.length; o += 3) most = Math.max(most, Math.hypot(v[o], v[o + 1], v[o + 2])); return most; };
// the particle nearest a rest place
const nearest = (asset, [px, py, pz]) => { let best = 0, d = Infinity; for (let i = 0; i < asset.count; i++) { const e = Math.hypot(asset.rest[3 * i] - px, asset.rest[3 * i + 1] - py, asset.rest[3 * i + 2] - pz); if (e < d) { d = e; best = i; } } return best; };
const meanOf = (cloth, axis) => { let s = 0; for (let i = axis; i < cloth.x.length; i += 3) s += cloth.x[i]; return s / (cloth.x.length / 3); };

// ---- the cantilever's reading: Peirce's heavy elastica (ASTM D1388) and a rod of a mesh's rows
// a cantilever's tip chord angle at overhang L, by shooting from its clamp
export function chordAngle(D, L, w = RHO * G, n = 2000) {
  const run = (k0) => { let th = 0, k = k0, x = 0, y = 0; const ds = L / n; for (let i = 0; i < n; i++) { x += Math.cos(th) * ds; y += Math.sin(th) * ds; th += k * ds; k -= ((w * (L - (i + 0.5) * ds) * Math.cos(th)) / D) * ds; } return { k, x, y }; };
  let lo = 0, hi = (w * L * L) / D;
  for (let it = 0; it < 52; it++) { const mid = (lo + hi) / 2; if (run(mid).k > 0) hi = mid; else lo = mid; }
  const { x, y } = run((lo + hi) / 2);
  return Math.atan2(y, x);
}
// the D an angle shows at overhang L, near the D it was set to (the shooting fails far below)
// (Illinois regula falsi on log D: the angle falls smoothly as D grows)
export function rigidityOf(angle, L, D) {
  const f = (x) => chordAngle(Math.exp(x), L) - angle;
  let a = Math.log(D / 5), b = Math.log(D * 5), fa = f(a), fb = f(b), side = 0;
  if (fa * fb > 0) return Math.exp(fa > 0 ? b : a);
  for (let it = 0; it < 60 && Math.abs(b - a) > 1e-7; it++) {
    const c = (a * fb - b * fa) / (fb - fa), fc = f(c);
    if (fc * fb > 0) { b = c; fb = fc; if (side === -1) fa /= 2; side = -1; } else { a = c; fa = fc; if (side === 1) fb /= 2; side = 1; }
  }
  return Math.exp((a + b) / 2);
}
// the same cantilever as a rod of n segments bending at their joints by D/ds, weights lumped at the joints: a mesh's
// rows sample the elastica as coarsely (0.83 of D at 12 rows, 0.98 at 96)
export function rodAngle(D, L, n, w = RHO * G) {
  const ds = L / n, th = new Float64Array(n);
  for (let it = 0; it < 5000; it++) {
    const x = [0];
    for (let s = 0; s < n; s++) x.push(x[s] + Math.cos(th[s]) * ds);
    let a = 0, most = 0;
    for (let s = 0; s < n; s++) { let M = 0; for (let j = s + 1; j <= n; j++) M += w * ds * (j === n ? 0.5 : 1) * (x[j] - x[s]); a += (M * ds) / D; most = Math.max(most, Math.abs(a - th[s])); th[s] = (th[s] + a) / 2; }
    if (most < 1e-12) break;
  }
  let x = 0, y = 0;
  for (let s = 0; s < n; s++) { x += Math.cos(th[s]) * ds; y += Math.sin(th[s]) * ds; }
  return Math.atan2(y, x);
}
// (worked out once a run for what does not change, and again only as its input does)
const kept = (run, key, input, f) => { const k = `${key}:${input}`; return run.memo.get(k) ?? run.memo.set(k, f()).get(k); };

// ---- readouts: { label, unit, value(run) (null till it reads), each(run)?: what it keeps every frame, target(p, run)?: { near, within } (a share of it) |
// { below } | { above }, after(p): s before it holds a verdict, digits }; every scene's after its own
// (quiet this long, s, before it reads as settled)
const SETTLED_FOR = 1;
const COMMON = [
  { key: 'stretch', label: 'Stretch', unit: '%', digits: 1, value: (r) => 100 * (r.now.stretch - 1), target: () => ({ below: 10 }) },
  { key: 'worst', label: 'Most Stretch', unit: '%', digits: 1, value: (r) => 100 * (r.worst.stretch - 1) },
  { key: 'inside', label: 'Penetration', unit: 'mm', digits: 1, value: (r) => 1000 * r.worst.inside, target: () => ({ below: 2 }) },
  { key: 'settle', label: 'Settled At', unit: 's', digits: 1, value: (r) => (r.t - r.moved >= SETTLED_FOR ? r.moved : null) },
  { key: 'ms', label: 'Step', unit: 'ms', digits: 2, value: (r) => r.ms },
  { key: 'substeps', label: 'Substeps', unit: '', digits: 0, value: (r) => r.pool.substeps ?? null },
];
export function verdict(readout, p, run) {
  const v = readout.value(run), t = readout.target?.(p, run);
  if (v == null || !t || run.t < (readout.after?.(p) ?? 0) - 1e-6) return null;
  if ('near' in t) return Math.abs(v - t.near) <= t.within * Math.abs(t.near);
  return 'below' in t ? v < t.below : v > t.above;
}
export const readoutsOf = (scene) => [...scene.readouts, ...COMMON.filter((c) => !scene.readouts.some((r) => r.key === c.key))];

// ---- the scenes
// A strip held by its top row, hanging under `load` times its weight: strain between its quarter rows is ρg·load·s/Y
function hanging(p, f) {
  const s = sheet(16, p.rows, { gap: p.mesh, staggered: p.triangles === 'staggered', at: (u, v) => [u, -v, 0], pin: (r) => (r === 0 ? 0 : 1) });
  return { cloths: [s], bodies: [NO_CAPSULES], skinAt: still(), seconds: 15, settings: { collision: false, stretchModulus: p.stretch, gravity: p.load * f.gravity }, dy: s.dy };
}
const strainY = {
  key: 'Y', label: 'Stretch Measured', unit: 'of set', digits: 3, after: () => 10, target: () => ({ near: 1, within: 0.08 }),
  value(run) {
    const [{ asset, cloth }] = run.cloths, { dy } = run.setup, p = run.p, r1 = Math.round((p.rows - 1) / 4), r2 = Math.round((3 * (p.rows - 1)) / 4);
    const rowY = (r) => { let y = 0, k = 0; for (let i = 0; i < asset.count; i++) if (Math.abs(asset.rest[3 * i + 1] + r * dy) < 1e-6) { y += cloth.x[3 * i + 1]; k++; } return y / k; };
    const strain = (rowY(r1) - rowY(r2)) / ((r2 - r1) * dy) - 1, s = (p.rows - 1 - (r1 + r2) / 2) * dy;
    return (run.settings.density * G * run.settings.gravity * s) / strain / run.settings.stretchModulus;
  },
};

// A cantilever clamped level by its first two rows, its overhang L bending under its weight (ASTM D1388)
const SPANS = 33;
function cantilever(p, f) {
  const dy = p.triangles === 'staggered' ? (p.mesh * Math.sqrt(3)) / 2 : p.mesh, rows = Math.round((p.overhang * Math.cbrt(f.bendRigidity / (f.density * G))) / dy) + 2;
  const s = sheet(SPANS + 1, rows, { gap: p.mesh, staggered: p.triangles === 'staggered', at: (u, v) => [v, 0, u], pin: (r) => (r < 2 ? 1e-6 : 1) });
  return { cloths: [s], bodies: [NO_CAPSULES], skinAt: still(), seconds: 20, settings: { collision: false, stretchModulus: p.stretch }, rows, dy, L: (rows - 2) * dy, view: -Math.PI / 2 };
}
const tipAngle = (run) => {
  const [{ asset, cloth }] = run.cloths, { rows, dy } = run.setup, mid = (SPANS * run.p.mesh) / 2, x = cloth.x;
  const base = kept(run, 'base', 0, () => nearest(asset, [dy, 0, mid])), tip = kept(run, 'tip', 0, () => nearest(asset, [(rows - 1) * dy, 0, mid]));
  return Math.atan2(x[3 * base + 1] - x[3 * tip + 1], x[3 * tip] - x[3 * base]);
};
// (the D its tip shows, to the nearest 1e-5 rad)
const shownD = (run) => { const a = Math.round(tipAngle(run) * 1e5) / 1e5, D = run.settings.bendRigidity; return kept(run, 'D', a, () => rigidityOf(a, run.setup.L, D)); };
const rodD = (run) => kept(run, 'rod', 0, () => { const D = run.settings.bendRigidity; return rigidityOf(rodAngle(D, run.setup.L, run.setup.rows - 2), run.setup.L, D); });

// A Cusick drape: a round sample held between discs at its middle, its skirt falling into folds
function drape(p) {
  const n = Math.ceil((2 * p.sample) / p.mesh) + 1, R = p.sample, inside = (u, v) => Math.hypot(u - R, v - R) <= R + 1e-9;
  const s = sheet(n, Math.ceil((2 * R) / ((p.mesh * Math.sqrt(3)) / 2)) + 1, { gap: p.mesh, at: (u, v) => [u - R, 0, v - R], pin: (r, c, u, v) => (Math.hypot(u - R, v - R) <= p.disc ? 0 : 1), keep: inside });
  return { cloths: [s], bodies: [NO_CAPSULES], skinAt: still(), seconds: 12, settings: { collision: false } };
}
// (the drape coefficient: its shadow's area beyond the disc's over the sample's beyond it, the shadow by the farthest
// particle in each of 180 directions)
const BINS = 180;
function shadowOf(run) {
  const [{ cloth }] = run.cloths, far = new Float64Array(BINS);
  for (let o = 0; o < cloth.x.length; o += 3) { const b = Math.floor(((Math.atan2(cloth.x[o + 2], cloth.x[o]) / (2 * Math.PI)) + 0.5) * BINS) % BINS; far[b] = Math.max(far[b], Math.hypot(cloth.x[o], cloth.x[o + 2])); }
  // (a direction no particle lies in takes its neighbours' between them)
  const had = [...far.keys()].filter((b) => far[b] > 0);
  had.forEach((b, k) => { const next = had[(k + 1) % had.length], gap = (next - b + BINS) % BINS || BINS; for (let s = 1; s < gap; s++) far[(b + s) % BINS] = far[b] + ((far[next] - far[b]) * s) / gap; });
  return far;
}
const areaOf = (far) => far.reduce((a, r) => a + (Math.PI * r * r) / BINS, 0);
// (its folds: the directions out farther than both neighbours, over a running mean of 9)
const nodesOf = (far) => { const m = Array.from(far, (_, b) => { let s = 0; for (let k = -4; k <= 4; k++) s += far[(b + k + BINS) % BINS]; return s / 9; }); return m.filter((r, b) => r > m[(b + BINS - 1) % BINS] && r >= m[(b + 1) % BINS]).length; };

// A napkin dropped across a bar
function napkin(p) {
  const n = Math.round(p.size / p.mesh) + 1, rows = Math.round(p.size / ((p.mesh * Math.sqrt(3)) / 2)) + 1, half = p.size / 2, bar = p.bar / 2;
  const s = sheet(n, rows, { gap: p.mesh, at: (u, v) => [u - half, bar + 0.02, v - half] });
  return { cloths: [s], bodies: [capsules([{ joint: 0, a: [0, 0, -0.6], b: [0, 0, 0.6], ra: bar, rb: bar }])], skinAt: still(), seconds: 10, settings: {} };
}

// A patch on a plane tilted slowly about z through a pivot `pivot` m from it: it slips once the slope passes atan(friction)
const PLANE = 2;
function incline(p, f) {
  const s = sheet(Math.round(p.patch / 0.01) + 1, Math.round(p.patch / 0.00866) + 1, { gap: 0.01, at: (u, v) => [u - p.patch / 2, f.thickness + 0.001, v - p.patch / 2], joint: () => 1 });
  const angle = (t) => -Math.min(p.most, Math.max(0, t - 1) * p.rate) * (Math.PI / 180);
  return { cloths: [s], bodies: [capsules([{ joint: 1, a: [-1, -PLANE, 0], b: [1, -PLANE, 0], ra: PLANE, rb: PLANE }])], skinAt: (t) => skinOf(IDENTITY, tilted(angle(t), -p.pivot)), seconds: 3 + p.most / p.rate, settings: { inertia: 1 }, angle };
}
// (the patch's middle along the plane from where it lay when tilting began, m, and the angle then)
function slipOf(run) {
  const [{ cloth }] = run.cloths, a = run.setup.angle(run.t), along = Math.cos(a) * (meanOf(cloth, 0) + run.p.pivot) + Math.sin(a) * meanOf(cloth, 1);
  if (run.t <= 1) run.memo.set('from', along);
  return { along: along - (run.memo.get('from') ?? along), angle: (-a * 180) / Math.PI };
}

const INCLINE = [
      { key: 'slip', label: 'Slips At', unit: '°', digits: 1, target: (p, r) => ({ near: (Math.atan(r.settings.friction) * 180) / Math.PI, within: 0.1 }), value: (r) => r.memo.get('slipped') ?? null,
        each(r) { const s = slipOf(r); if (Math.abs(s.along) > 0.005 && !r.memo.has('slipped')) r.memo.set('slipped', s.angle); } },
      { key: 'along', label: 'Slid', unit: 'mm', digits: 1, value: (r) => 1000 * Math.abs(slipOf(r).along) },
];

// A square held along its top, its bottom row carried aside to a shear angle
function shear(p) {
  const rows = Math.round(p.size / ((0.02 * Math.sqrt(3)) / 2)) + 1, last = rows - 1, h = last * ((0.02 * Math.sqrt(3)) / 2);
  const s = sheet(Math.round(p.size / 0.02) + 1, rows, { gap: 0.02, at: (u, v) => [u - p.size / 2, 1 - v, 0], pin: (r) => (r === 0 || r === last ? 0 : 1), joint: (r) => (r === last ? 1 : 0) });
  const aside = (t) => h * Math.tan((Math.min(1, t / 2) * p.angle * Math.PI) / 180);
  return { cloths: [s], bodies: [NO_CAPSULES], skinAt: (t) => skinOf(IDENTITY, placed([aside(t), 0, 0])), seconds: 6, settings: { collision: false }, rows, dy: s.dy };
}
function shearAngle(run) {
  const [{ asset, cloth }] = run.cloths, { rows, dy } = run.setup, a = 2 * Math.round(rows / 8), b = rows - 1 - a - ((rows - 1) % 2), x = cloth.x;
  const at = (r) => kept(run, 'row', r, () => nearest(asset, [0, 1 - r * dy, 0]));
  return (Math.atan2(x[3 * at(b)] - x[3 * at(a)], x[3 * at(a) + 1] - x[3 * at(b) + 1]) * 180) / Math.PI;
}

// The Banner on its torso through the walk, run, turn, jump and stop, its Bending `bending` times the Fabric's
function walked(p, f, { offset = 0, seamPinned = false } = {}) {
  const b = banner({ offset, seamPinned });
  return { cloths: [{ mesh: b, pins: b.pins }], bodies: [bodyColliders([torso()])], skinAt: (t) => moving(t), seconds: MOVES_END + p.hold, settings: { distance: 0.2, inertia: 0.5, bendRigidity: f.bendRigidity * p.bending }, seam: b.seam };
}
// (stretch but for the frames a hard landing stops it, when it may reach 30%)
const walking = { key: 'stretch', label: 'Stretch Walking', unit: '%', digits: 1, target: () => ({ below: 10 }), value: (r) => r.memo.get('walking') ?? 0,
  each(r) { const t = Math.round(r.t / DT); if (t < LANDED - 36 || t >= LANDED + 10) r.memo.set('walking', Math.max(r.memo.get('walking') ?? 0, 100 * (r.now.stretch - 1))); } };
const swings = { key: 'swing', label: 'Swings at Start and Stop', unit: 'mm', digits: 1, after: () => (LANDED + 36) * DT, target: () => ({ above: 10 }),
  value: (r) => 1000 * Math.min(r.track.max(1, 2), r.track.max((LANDED + 6) * DT, (LANDED + 36) * DT)) };

// A curtain held along its top in front of a bar, both carried 30 cm forward at `speed` from 0.5 s: the curtain lags
// fully behind (Inertia 1), so the bar pushes it on. (A capsule never pushes a particle further out than its skinned
// place lies, so the curtain's skin keeps ahead of the bar.)
function swept(p) {
  const s = sheet(21, 24, { gap: 0.02, at: (u, v) => [u - 0.2, 1 - v, p.radius + 0.04], pin: (r) => (r === 0 ? 0 : 1) });
  const z = (t) => (p.speed ? Math.min(0.3, Math.max(0, t - 0.5) * p.speed) : 0), skin = (t) => { const m = placed([0, 0, z(t)]); return skinOf(m, m); };
  return { cloths: [s], bodies: [capsules([{ joint: 1, a: [-0.4, 0.75, 0], b: [0.4, 0.75, 0], ra: p.radius, rb: p.radius * (1 - p.taper) }])], skinAt: skin, seconds: 4, settings: { inertia: 1 } };
}
// (particles that crossed from in front of the bar to behind it within its radius there in a frame: passed through, not
// around; the bar along x, tapering from its first end's radius to its second's)
const radiusAt = (c, x) => c[6] + (c[7] - c[6]) * Math.min(1, Math.max(0, (x - c[0]) / (c[3] - c[0])));
const through = { key: 'through', label: 'Points Through', unit: '', digits: 0, target: () => ({ below: 0.5 }), value: (r) => r.memo.get('through') ?? 0,
  each(run) {
    const [{ cloth, capsules: c }] = run.cloths, was = run.memo.get('front'), front = new Int8Array(cloth.x.length / 3);
    let n = run.memo.get('through') ?? 0;
    for (let i = 0; i < front.length; i++) {
      front[i] = cloth.x[3 * i + 2] > c[2] ? 1 : -1;
      if (was && front[i] < was[i] && Math.abs(cloth.x[3 * i + 1] - c[1]) < radiusAt(c, cloth.x[3 * i])) n++;
    }
    run.memo.set('front', front).set('through', n);
  } };

// Sheets laid one on another across a bar, each lying on those under it
function layered(p) {
  const cloths = Array.from({ length: p.layers }, (_, k) => ({ ...sheet(16, 18, { gap: 0.02, at: (u, v) => [u - 0.15, 0.04 + k * p.gap, v - 0.15] }), on: Array.from({ length: k }, (_, j) => j) }));
  return { cloths, bodies: [capsules([{ joint: 0, a: [0, 0, -0.4], b: [0, 0, 0.4], ra: 0.03, rb: 0.03 }])], skinAt: still(), seconds: 8, settings: {} };
}
// (particles of a sheet behind the sheet under it: on the far side of its nearest particle there, along that sheet's
// normal turned the way the sheet above lay at rest, wherever the two have gone)
const layersThrough = { key: 'through', label: 'Points Through', unit: '', digits: 0, target: () => ({ below: 0.5 }),
  value(run) {
    let n = 0;
    for (let k = 1; k < run.cloths.length; k++) {
      const up = run.cloths[k].cloth.x, { cloth, asset } = run.cloths[k - 1], low = cloth.x, normal = clothNormals(asset, low, new Float64Array(low.length));
      const side = kept(run, 'side', k, () => Math.sign(clothNormals(asset, asset.rest, new Float64Array(low.length))[1]) || 1);
      for (let i = 0; i < up.length; i += 3) {
        let best = 0, d = Infinity;
        for (let j = 0; j < low.length; j += 3) { const e = (up[i] - low[j]) ** 2 + (up[i + 1] - low[j + 1]) ** 2 + (up[i + 2] - low[j + 2]) ** 2; if (e < d) { d = e; best = j; } }
        const toward = [0, 1, 2].reduce((sum, e) => sum + (up[i + e] - low[best + e]) * normal[best + e], 0) / (Math.hypot(normal[best], normal[best + 1], normal[best + 2]) || 1);
        if (side * toward < -0.002) n++;
      }
    }
    return n;
  } };

// Banners on torsos in one pool, each `apart` m aside and starting its moves 0.3 s after the one before
function crowded(p, f) {
  const one = walked({ ...p, bending: 1 }, f), bodies = Array.from({ length: p.count }, () => one.bodies[0]);
  return { ...one, cloths: bodies.map((_, k) => ({ ...one.cloths[0], body: k })), bodies, skinAt: (t, k) => moving(t - 0.3 * k, k * p.apart), seconds: MOVES_END + 0.3 * p.count + 4 };
}

// Curtains in a row hung from their tops, Characters chasing each other through them (chase.js): every curtain meets
// one collider, the Characters' fitted colliders joined, each shape placed by its own Character's bone each step
// the curtains' fabrics when mixed: the built-in presets, silk as measured (light, as silk is)
const CURTAIN_FABRICS = { vinyl: FABRICS.vinyl, silk: KES_FABRICS.silk, cotton: FABRICS.cotton, denim: FABRICS.denim, wool: FABRICS.wool };
function chased(p, f, { names, collider, meshes, motion }) {
  const row = curtainsOf(p), track = chaseOf(p, row, motion), J = names.length, rowGap = (p.mesh * Math.sqrt(3)) / 2;
  const kinds = p.fabrics === 'mixed' ? fabricsOf(p, Object.keys(CURTAIN_FABRICS)) : [];
  const cloths = row.map((c, k) => ({ ...sheet(Math.round(c.width / p.mesh) + 1, Math.round(c.height / rowGap) + 1, { gap: p.mesh, pin: (r) => (r === 0 ? 0 : 1),
    at: (u, v) => { const x = u - c.width / 2; return [c.at[0] + Math.cos(c.yaw) * x, c.top - v, c.at[1] - Math.sin(c.yaw) * x]; } }),
    ...(kinds[k] && { fabric: CURTAIN_FABRICS[kinds[k]], look: kinds[k], label: { text: FABRIC_NAMES[kinds[k]], at: [c.at[0], c.top + 0.25, c.at[1]] } }) }));
  const parts = Array.from({ length: p.characters }, (_, k) => authoredPart(collider, (bone) => { const j = names.indexOf(bone); return j < 0 ? -1 : 1 + k * J + j; }));
  // (each frame's matrices made once and never written again: every cloth, the readout and the figures ask for them)
  const blank = skinOf(IDENTITY, ...Array(J * p.characters).fill(IDENTITY)), made = new Map();
  const skinAt = (t) => {
    const at = Math.min(track.length - 1, Math.max(0, Math.round(t / DT)));
    if (made.has(at)) return made.get(at);
    const skin = blank.slice();
    track[at].forEach((c, k) => motion.skin(c.phase, c.w, c.at, c.yaw, skin, 16 * (1 + k * J)));
    if (made.size > 8) made.delete(made.keys().next().value);
    return made.set(at, skin).get(at);
  };
  const figures = Array.from({ length: p.characters }, (_, k) => ({ meshes, from: 1 + k * J, joints: J }));
  // (the lead runner, head to foot, and the three curtains nearest it)
  const framing = (t) => {
    const [x, , z] = track[Math.min(track.length - 1, Math.round(t / DT))].at(-1).at;
    const near = [...row].sort((a, b) => Math.hypot(a.at[0] - x, a.at[1] - z) - Math.hypot(b.at[0] - x, b.at[1] - z)).slice(0, 3);
    return [x, 0, z, x, 1.8, z, ...near.flatMap((c) => [c.at[0], c.top, c.at[1], c.at[0], c.top - c.height, c.at[1]])];
  };
  return { cloths, bodies: [bodyCollider(parts)], skinAt, seconds: p.duration, settings: { inertia: 0 }, figures, track, framing };
}
// (the curtains a Character has swept: any of its points once faster than SWEPT m/s)
const SWEPT = 1;
const curtainsSwept = { key: 'swept', label: 'Curtains Swept', unit: '', digits: 0, value: (r) => r.memo.get('swept')?.size ?? 0,
  each(r) {
    const seen = r.memo.get('swept') ?? r.memo.set('swept', new Set()).get('swept');
    r.speeds?.forEach((v, k) => v > SWEPT && seen.add(k));
  } };
const MIXAMO = Object.fromEntries(Object.entries(MODELS).filter(([, m]) => m.credit.startsWith('Mixamo')).map(([k, m]) => [k, m.name]));

// The scene list, simple to complex. A scene's build(p, fabric, assets) gives { cloths, bodies, skinAt(t, body), seconds,
// settings?, view? (the Lab's camera heading about y, rad), framing?(t) (the points, flat, the Lab's camera frames and
// follows; else its cloths'), figures? (skinned meshes drawn on joints of the skin from `from`) } and what its readouts keep; its load(p, read), given, the assets it builds from, read(path) a public file;
// smallest, given, the values it is checked at.
export const SCENES = [
  { name: 'cantilever', label: 'Cantilever', tier: 1, describe: 'A strip clamped level bending under its weight (ASTM D1388): the Bending its droop shows against the Fabric\'s',
    params: { overhang: param('Overhang', 2, 0.5, 3.5, '× bending length', { step: 0.1 }), mesh: param('Mesh', 0.02, 0.005, 0.03, 'm', { step: 0.001 }), triangles: { label: 'Triangles', value: 'staggered', options: TRIANGLES },
      stretch: param('Stretch', 3000, 100, 1e5, 'N/m', { scale: 'log' }), ...simulation(10) },
    build: cantilever, fabric: { bendRigidity: 4.2e-3, damping: 20 },
    readouts: [
      { key: 'D', label: 'Bending of its Rod\'s', unit: '', digits: 3, after: () => 15, target: () => ({ near: 1, within: 0.1 }), value: (r) => shownD(r) / rodD(r) },
      { key: 'continuum', label: 'Bending of the Continuum\'s', unit: '', digits: 3, after: () => 15, value: (r) => shownD(r) / r.settings.bendRigidity },
      { key: 'angle', label: 'Tip Angle', unit: '°', digits: 1, value: (r) => (tipAngle(r) * 180) / Math.PI },
      { key: 'L', label: 'Overhang', unit: 'm', digits: 3, value: (r) => r.setup.L },
    ] },
  { name: 'strip', label: 'Hanging Strip', tier: 1, describe: 'A strip hanging from its top row: the Stretch its strain under its own weight shows against the one set',
    params: { rows: param('Rows', 41, 11, 81, '', { step: 2 }), mesh: param('Mesh', 0.02, 0.01, 0.03, 'm', { step: 0.001 }), triangles: { label: 'Triangles', value: 'staggered', options: TRIANGLES },
      stretch: param('Stretch', 400, 100, 1e5, 'N/m', { scale: 'log' }), load: param('Load', 1, 1, 100, '×g', { step: 1 }), ...simulation(10) },
    build: hanging, fabric: { bendRigidity: 1e-8, damping: 20 }, readouts: [strainY] },
  { name: 'drape', label: 'Drape', tier: 1, describe: 'A Cusick drape test: a round sample held on a disc, its skirt falling into folds',
    params: { disc: param('Disc Radius', 0.09, 0.03, 0.12, 'm', { step: 0.005 }), sample: param('Sample Radius', 0.15, 0.1, 0.25, 'm', { step: 0.005 }), mesh: param('Mesh', 0.0145, 0.008, 0.03, 'm', { step: 0.0005 }), ...simulation(10) },
    build: drape,
    readouts: [
      { key: 'coefficient', label: 'Drape Coefficient', unit: '', digits: 3, value: (r) => { const disc = Math.PI * r.p.disc ** 2; return (areaOf(shadowOf(r)) - disc) / (Math.PI * r.p.sample ** 2 - disc); } },
      { key: 'nodes', label: 'Folds', unit: '', digits: 0, value: (r) => nodesOf(shadowOf(r)) },
    ] },
  { name: 'napkin', label: 'Napkin on a Bar', tier: 1, describe: 'A napkin dropped across a bar: it folds over without stretching, sinking in or sliding off, and comes to rest',
    params: { size: param('Size', 0.5, 0.2, 0.8, 'm', { step: 0.01 }), bar: param('Bar', 0.04, 0.01, 0.1, 'm', { step: 0.005 }), mesh: param('Mesh', 0.0145, 0.008, 0.03, 'm', { step: 0.0005 }), ...simulation(10) },
    build: napkin,
    readouts: [{ key: 'held', label: 'Held by the Bar', unit: 'm', digits: 3, after: () => 6, target: () => ({ above: -0.3 }), value: (r) => meanOf(r.cloths[0].cloth, 1) }] },
  { name: 'incline', label: 'Incline', tier: 1, describe: 'A patch on a plane tilting slowly: it holds until the slope passes atan(Friction), then slips',
    params: { rate: param('Tilt Rate', 3, 0.5, 10, '°/s', { step: 0.5 }), most: param('Steepest', 45, 10, 80, '°', { step: 1 }), patch: param('Patch', 0.1, 0.04, 0.2, 'm', { step: 0.01 }), pivot: param('Pivot', 1, 0, 1.5, 'm', { step: 0.05 }), ...simulation(10) },
    build: incline,
    readouts: INCLINE },
  { name: 'shear', label: 'Shear', tier: 1, describe: 'A square held top and bottom, its bottom carried aside: its middle shears as much, and wrinkles once it buckles',
    params: { angle: param('Shear Angle', 15, 0, 45, '°', { step: 1 }), size: param('Size', 0.2, 0.1, 0.4, 'm', { step: 0.01 }), ...simulation(10) },
    build: shear,
    readouts: [
      { key: 'angle', label: 'Middle Shear', unit: '°', digits: 1, after: () => 3, target: (p) => (p.angle ? { near: p.angle, within: 0.1 } : null), value: shearAngle },
      { key: 'wrinkle', label: 'Wrinkles', unit: 'mm', digits: 1, value: (r) => { const x = r.cloths[0].cloth.x; let m = 0; for (let o = 2; o < x.length; o += 3) m = Math.max(m, Math.abs(x[o])); return 1000 * m; } },
    ] },
  { name: 'stretch', label: 'Stretch', tier: 1, describe: 'A short strip loaded many times its weight: the Stretch it shows as it strains further',
    params: { rows: param('Rows', 21, 11, 41, '', { step: 2 }), mesh: param('Mesh', 0.02, 0.01, 0.03, 'm', { step: 0.001 }), triangles: { label: 'Triangles', value: 'staggered', options: TRIANGLES },
      stretch: param('Stretch', 3000, 100, 1e5, 'N/m', { scale: 'log' }), load: param('Load', 20, 1, 200, '×g', { step: 1 }), ...simulation(10) },
    build: hanging, fabric: { bendRigidity: 1e-8, damping: 20 }, readouts: [{ ...strainY, label: 'Stretch Measured', key: 'Y' }, { key: 'strain', label: 'Strain at Top', unit: '%', digits: 2, value: (r) => (100 * r.settings.density * G * r.settings.gravity * (r.p.rows - 1) * r.setup.dy) / r.settings.stretchModulus }] },

  { name: 'banner', label: 'Banner', tier: 2, describe: 'A banner pinned along its top in front of a torso that walks, runs, turns, jumps and stops: it never goes into the torso and settles once still',
    params: { bending: param('Bending', 1, 0.5, 2, '×', { step: 0.05 }), hold: param('Hold', 20, 2, 40, 's', { step: 1 }), ...simulation(4) },
    build: walked, fabric: BANNER_FABRIC, readouts: [walking, swings, { ...COMMON[3], after: (p) => MOVES_END + p.hold, target: (p) => ({ below: MOVES_END + 20 }) }] },
  { name: 'corner-flip', label: 'Corner Flip', tier: 2, describe: 'The banner at 1.59 times its Bending: converged, a corner held up at the stop stays up, its last motion under a second after; a late flip is creep or a step that has not converged',
    params: { bending: param('Bending', 1.5874010519681996, 0.5, 2, '×', { step: 0.01 }), hold: param('Hold', 30, 10, 40, 's', { step: 1 }), ...simulation(4) },
    fabric: BANNER_FABRIC, build: walked, readouts: [{ key: 'release', label: 'Holds After the Stop', unit: 's', digits: 1, after: (p) => MOVES_END + p.hold, target: () => ({ below: 2 }), value: (r) => r.moved - MOVES_END }] },
  { name: 'fast-capsule', label: 'Fast Capsule', tier: 2, describe: 'A thick bar swept through a curtain: it pushes the cloth ahead of it without passing in',
    params: { speed: param('Speed', 4, 0, 10, 'm/s', { step: 0.1 }), radius: param('Radius', 0.06, 0.01, 0.15, 'm', { step: 0.005 }), taper: param('Taper', 0, 0, 0.9, '', { step: 0.05 }), ...simulation(4) },
    build: swept, readouts: [through] },
  { name: 'tapered-capsule', label: 'Tapered Capsule', tier: 2, describe: 'A bar thinning along its length swept through a curtain: the cloth keeps off its taper',
    params: { speed: param('Speed', 1, 0, 10, 'm/s', { step: 0.1 }), radius: param('Radius', 0.06, 0.01, 0.15, 'm', { step: 0.005 }), taper: param('Taper', 0.6, 0, 0.9, '', { step: 0.05 }), ...simulation(4) },
    build: swept, readouts: [through] },
  { name: 'tunnelling', label: 'Tunnelling', tier: 2, describe: 'A thin bar swept fast through a curtain: no point passes through it',
    params: { speed: param('Speed', 4, 0, 10, 'm/s', { step: 0.1 }), radius: param('Radius', 0.01, 0.005, 0.05, 'm', { step: 0.001 }), taper: param('Taper', 0, 0, 0.9, '', { step: 0.05 }), ...simulation(4) },
    build: swept, readouts: [through] },
  { name: 'layered', label: 'Layered', tier: 2, describe: 'Sheets dropped one on another across a bar, each lying on those under it: none passes through another',
    params: { layers: param('Layers', 2, 2, 4, '', { step: 1 }), gap: param('Gap', 0.02, 0.005, 0.05, 'm', { step: 0.005 }), ...simulation(4) },
    build: layered, readouts: [layersThrough] },
  { name: 'crowded', label: 'Crowded', tier: 2, describe: 'Banners on torsos together in one pool, each walking: what a frame of all of them costs',
    params: { count: param('Bodies', 8, 1, 32, '', { step: 1 }), apart: param('Apart', 0.6, 0.3, 2, 'm', { step: 0.1 }), hold: param('Hold', 4, 2, 40, 's', { step: 1 }), ...simulation(4) },
    fabric: BANNER_FABRIC, build: crowded, readouts: [{ ...walking, target: undefined }] },
  { name: 'multi-body-pins', label: 'Bodies Sharing a Pool', tier: 2, describe: 'Two banners walking apart in one pool: the Body solved first stretches no more than one alone (its pins and solved points of one frame)',
    params: { count: param('Bodies', 2, 1, 8, '', { step: 1 }), apart: param('Apart', 2, 0.3, 4, 'm', { step: 0.1 }), hold: param('Hold', 4, 2, 40, 's', { step: 1 }), ...simulation(4) },
    fabric: BANNER_FABRIC, build: crowded, readouts: [walking] },
  { name: 'wake-on-tilt', label: 'Wake on Tilt', tier: 2, describe: 'A patch at rest on a plane tilting about a pivot under it, its skin moving under 0.1 mm a frame: it wakes and slides once the slope passes atan(Friction)',
    params: { rate: param('Tilt Rate', 3, 0.5, 10, '°/s', { step: 0.5 }), most: param('Steepest', 45, 10, 80, '°', { step: 1 }), patch: param('Patch', 0.1, 0.04, 0.2, 'm', { step: 0.01 }), pivot: param('Pivot', 0, 0, 1.5, 'm', { step: 0.05 }), ...simulation(10) },
    build: incline, readouts: [{ ...INCLINE[1], after: (p) => 2 + p.most / p.rate, target: () => ({ above: 20 }) }, INCLINE[0]] },
  { name: 'pinned-seam', label: 'Pinned Seam', tier: 2, describe: 'The banner\'s UV seam with its twin vertices set apart: welded within 0.01 mm, and open as two edges beyond',
    params: { offset: param('Seam Offset', 0, 0, 0.002, 'm', { step: 0.0001 }), pinned: param('Seam Pinned', 0, 0, 1, '', { step: 1 }), bending: param('Bending', 1, 0.5, 2, '×', { step: 0.05 }), hold: param('Hold', 4, 2, 40, 's', { step: 1 }), ...simulation(4) },
    fabric: BANNER_FABRIC, build: (p, f) => walked(p, f, { offset: p.offset, seamPinned: p.pinned > 0 }),
    readouts: [{ key: 'gap', label: 'Gap at the Seam', unit: 'mm', digits: 2, target: (p) => ({ below: 1000 * p.offset + 0.01 }),
      value(r) { const [{ asset, cloth }] = r.cloths, of = asset.drawing.vertexParticle, x = cloth.x; let m = 0; for (const [a, b] of r.setup.seam) m = Math.max(m, Math.hypot(...[0, 1, 2].map((e) => x[3 * of[a] + e] - x[3 * of[b] + e]))); return 1000 * m; } }] },
  { name: 'curtain-chase', label: 'Curtain Chase', tier: 2, describe: 'Characters chasing each other through a row of curtains hung from their tops, walking, running and turning, each passing through every curtain and back: the curtains meet one collider, every Character\'s fitted collider joined and placed by its own bones. Mixed, the curtains are vinyl, silk, cotton, denim and wool in a seeded order, each named above it. A benchmark of SDF colliders on cloth: what a step costs, the deepest a curtain goes into the collider, and how far it stretches',
    params: { curtains: param('Curtains', 20, 1, 40, '', { step: 1 }), characters: param('Characters', 4, 1, 8, '', { step: 1 }), character: { label: 'Character', value: 'sophie', options: MIXAMO },
      fabrics: { label: 'Fabrics', value: 'mixed', options: { mixed: 'Mixed', one: 'The Lab\'s Fabric' } },
      fit: { label: 'Collider', value: 'aya', options: Object.fromEntries(Object.entries(FIT_METHODS).map(([k, m]) => [k, m.label])) }, seed: param('Seed', 1, 1, 999, '', { step: 1 }),
      duration: param('Duration', 18, 4, 60, 's', { step: 1 }), mesh: param('Mesh', 0.04, 0.02, 0.12, 'm', { step: 0.005 }), ...simulation(4) },
    load: (p, read) => chaseAssets(p.character, p.fit, read), smallest: { curtains: 2, characters: 1, mesh: 0.08, duration: 4 },
    build: chased, readouts: [curtainsSwept] },
];
export const sceneNamed = (name) => SCENES.find((s) => s.name === name) ?? null;
export const TIERS = { 1: 'Fabric Tests', 2: 'Edge Cases', 3: 'From Recordings' };

// ---- a run: a scene built at its parameters (values over its defaults) with a Fabric (its values in any form, the
// scene's own where none is given), in a pool (a fresh one of its own where none is given), stepped a frame at a time;
// read(cloth), given, brings its points (and velocities) from where the pool steps before it is measured, and gives
// the capsules as they were then; pointsOf(cloth), given, the points read ({ x, v }), taken when measured; reduce, given, the store's measures instead (reduced); later(work), given, runs its measures in pieces when the host is idle, work(ms) given the ms it can spare; assets, what its load gave. The worst of each measure is kept since it started, and
// its activity over time in `track`.
// (the measures of a cloth on its skinned pose)
const STILL = { stretch: 1, inside: 0, fastest: 0, activity: 0 };
export function startScene(scene, values = {}, { fabric = {}, pool = poolOf({}), read = null, pointsOf = null, reduce = null, later = null, assets } = {}) {
  const p = paramsOf(scene, values), f = solverFabric({ ...scene.fabric, ...fabric }), setup = scene.build(p, f, assets);
  const settings = { ...BASE, ...f, ...setup.settings, quality: p.quality };
  pool.points.setIterations(p.iterations);
  const bodies = setup.bodies.map((c) => createBody(c, pool));
  // (a cloth of a fabric of its own settles by it, the scene's settings over it still)
  const settingsOf = (c) => (c.fabric ? { ...BASE, ...f, ...solverFabric(c.fabric), ...setup.settings, quality: p.quality } : settings);
  const cloths = setup.cloths.map((c, k) => { const asset = clothAsset(c.mesh, c.pins, { whole: true }); return { asset, body: c.body ?? 0, on: c.on ?? [], settings: settingsOf(c), cloth: createCloth(asset, null, bodies[c.body ?? 0], 2 << k) }; });
  const run = { scene, p, setup, settings, pool, bodies, cloths, read, pointsOf, reduce, later, started: 0, t: 0, ms: 0, moved: 0, memo: new Map(), now: { ...STILL }, worst: { ...STILL }, track: track(),
    step(dt = DT) {
      run.t += dt;
      const started = performance.now();
      for (const c of cloths) prepareCloth(c.cloth, c.asset, { dt, skin: setup.skinAt(run.t, c.body) }, c.settings, c.on.reduce((bits, j) => bits | cloths[j].cloth.bit, 0));
      bodies.forEach(solveBody);
      run.ms += (performance.now() - started - run.ms) * (run.ms ? 0.1 : 1);
      measure(run);
    },
    // started afresh at time t, from its skinned pose there
    restart(t = 0) {
      run.t = t; run.moved = t; run.measuredAt = run.measuringAt = null; run.started++; run.speeds = null; run.now = { ...STILL }; run.worst = { ...STILL }; run.track = track(); run.memo.clear();
      for (const c of cloths) restartCloth(c.cloth);
    },
    // (out of its pool for good)
    drop() { bodies.forEach(dropBody); },
  };
  return run;
}
// its activity at each frame (how far its free particles are from their skinned places on average, m), and the most
// of it over a span of time
function track() {
  const at = [];
  return { at, push: (t, v) => at.push([t, v]), max: (t0, t1) => at.reduce((m, [t, v]) => (t >= t0 && t < t1 ? Math.max(m, v) : m), 0) };
}
// the measures of the points of `at`, taken from copies of them in pieces: work(ms) does what it can in about ms, true
// once done; a restart drops it
const LATER_MS = 1;
function measuring(run, at) {
  // (the points read from a device, given pointsOf, taken from the read in their piece; else copies of the cloth's now)
  const points = run.cloths.map(({ cloth, asset, body }) => ({ ...(run.pointsOf && run.pool.device ? { read: () => run.pointsOf(cloth) } : { x: Float64Array.from(cloth.x), v: Float64Array.from(cloth.v) }), anchors: Float64Array.from(cloth.anchors), asset, body }));
  const d = new Map(), now = { stretch: 0, inside: 0, fastest: 0, activity: 0 }, speeds = points.map(() => 0);
  const jobs = [...run.bodies.map((b, k) => () => d.set(k, distanceAt(b, run.setup.skinAt(at, k)))), ...points.map((p, k) => () => {
    const { x, v } = p.read?.() ?? p;
    if (!x) return;
    const view = { x, anchors: p.anchors };
    speeds[k] = fastestOf(v);
    now.stretch = Math.max(now.stretch, stretchOf(view, p.asset)); now.fastest = Math.max(now.fastest, speeds[k]); now.activity = Math.max(now.activity, deviation(view, p.asset));
    if (d.get(p.body)) now.inside = Math.max(now.inside, deepest(d.get(p.body), x));
  })];
  run.measuringAt = at;
  return (ms) => {
    if (run.measuringAt !== at) return true;
    const until = performance.now() + ms;
    while (jobs.length && performance.now() < until) jobs.shift()();
    if (jobs.length) return false;
    run.measuringAt = null;
    measured(run, at, now, speeds);
    return true;
  };
}
// (the measures of the points of `at` taken: each cloth's fastest point as `speeds`)
function measured(run, at, now, speeds) {
  run.now = now; run.speeds = speeds;
  run.worst = { stretch: Math.max(run.worst.stretch ?? 0, now.stretch), inside: Math.max(run.worst.inside ?? 0, now.inside) };
  if (now.fastest > SETTLED) run.moved = at;
}
// the store's own reduction of its points, given reduce ({ ok(), ask(): a Promise of a row a cloth of stretch, depth,
// speed, NaNs and mean deviation over all its points }), asked every quarter second: no points read at all (depth is
// how far past its contact a point is; deviation taken over its free points, as deviation's is)
function reduced(run) {
  if (run.reducing || Math.round(run.t / DT) % 15) return;
  const at = run.t, start = run.started;
  run.reducing = run.reduce.ask().then((rows) => {
    run.reducing = null;
    if (run.started !== start) return;
    const now = { stretch: 0, inside: 0, fastest: 0, activity: 0 }, row = (k, e) => rows[5 * k + e], speeds = run.cloths.map((_, k) => row(k, 2));
    run.cloths.forEach(({ asset }, k) => {
      const free = asset.inverseMass.reduce((n, m) => n + (m > 0), 0);
      now.stretch = Math.max(now.stretch, row(k, 0)); now.inside = Math.max(now.inside, row(k, 1)); now.fastest = Math.max(now.fastest, speeds[k]); now.activity = Math.max(now.activity, free ? (row(k, 4) * asset.count) / free : 0);
    });
    run.pointsAt = at;
    measured(run, at, now, speeds);
  });
}
function measure(run) {
  if (run.reduce?.ok() && run.measuring !== false) { reduced(run); run.track.push(run.t, run.now.activity); for (const r of run.scene.readouts) r.each?.(run); return; }
  for (const c of run.cloths) c.capsules = run.read?.(c.cloth) ?? capsulesOf(c.cloth.body);
  // (measured once for each new set of points, at the time they are of: on a GPU they land a few frames late)
  const at = run.pool.device ? run.pointsAt ?? run.t : run.t;
  // (the newest points once the measuring before has landed)
  if (at !== run.measuredAt && run.measuringAt == null && run.measuring !== false) {
    run.measuredAt = at;
    const work = measuring(run, at);
    // (given a later, in pieces of at most LATER_MS each within the time it gives, none under 2 ms, so no frame pays)
    if (!run.later) work(Infinity);
    else run.later(function piece(spare) { if (spare < 2 || !work(Math.min(LATER_MS, spare))) run.later(piece); });
  }
  run.track.push(run.t, run.now.activity);
  for (const r of run.scene.readouts) r.each?.(run);
}
