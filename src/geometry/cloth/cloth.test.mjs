// Cloth's engine-neutral core on the Banner (scenes.js): a cloth hanging in front of a torso, pinned along its top, with
// a UV seam down its middle (as glTF splits vertices). Welding and counts, stability through a walk, run, turn, jump and stop,
// collision with the torso, teleport reset, Max Distance, a braid's strand, carrying a state on, reproducibility, and
// scrubbing from snapshots.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { weld, clothAsset, strandAsset, rodAsset, bodyColliders } from './asset.js';
import { bodyCollider, conesPart, placedProgram } from '../collider.js';
import { hungRods } from './rods.js';
import { SDF_HOST } from './sdf-host.js';
import { poolOf, createBody, rodPoolOf, createCloth, prepareCloth, solveBody, stepCloth, clothPositions, carryCloth } from './solver.js';
import { rewound } from '../sim-history.js';
import { braidMesh, braidPositions, ringsOf } from './braid.js';
import { mapOf, weightsOf, mapIssue, paintedCount } from './map.js';
import { physical } from './fabrics.js';
import { BANNER, LANDED, MOVES_END, banner, torso, moves, sceneNamed, startScene, readoutsOf, stretchOf, insideOf } from './scenes.js';

// ---- the Banner and its torso, and the walk, run, turn, jump and stop (scenes.js)
const { COLS, ROWS, SEAM, AHEAD, TORSO } = BANNER, b = banner();
const skinAt = (at, yaw) => { const c = Math.cos(yaw), s = Math.sin(yaw), m = [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, ...at, 1]; return Float64Array.from([...m, ...m]); };
const frames = () => [...moves()].map((m) => ({ dt: 1 / 60, skin: skinAt(m.at, m.yaw) }));
const SETTINGS = { distance: 0.2, ...physical({ stretch: 0.9, bend: 0.4, damping: 0.2, drag: 0.15 }), shape: 0, gravity: 1, inertia: 0.5, collision: true, thickness: 0.012, quality: 4, wind: [0, 0, 0] };
const run = (asset, colliders, settings = SETTINGS, each = () => {}) => {
  const cloth = createCloth(asset, colliders);
  for (const frame of frames()) each(cloth, stepCloth(cloth, asset, frame, settings), frame);
  return cloth;
};

const body = bodyColliders([torso()]), asset = clothAsset(b, b.pins);

// welding: the seam's doubles share their twins' places, so the Banner has as many welds as grid points
{
  const { of, count } = weld(b.positions);
  assert.equal(count, COLS * ROWS, 'one weld a grid point');
  for (let r = 0; r < ROWS; r++) assert.equal(of[COLS * ROWS + r], of[r * COLS + SEAM], `the seam's row ${r} welded to its twin`);
}
// counts: every grid point is a particle (the top row the pinned ring), the seam stitched (one edge between rows there)
{
  assert.equal(asset.count, COLS * ROWS, 'a particle a weld');
  assert.equal([...asset.inverseMass].filter((w) => w === 0).length, COLS, 'the top row pinned');
  const quads = (COLS - 1) * (ROWS - 1), edges = quads * 3 + (COLS - 1) + (ROWS - 1);
  assert.equal(asset.edges.length / 2, edges - (COLS - 1), 'edges between free particles or a free and a pinned one (the pinned row has none of its own)');
  assert.equal(asset.drawing.vertices.length, COLS * ROWS + ROWS, 'every render vertex drawn, the seam\'s doubles too');
  assert.equal(asset.drawing.triangles.length, 2 * quads, 'every triangle taken');
  for (let i = 0; i < asset.count; i++) if (asset.inverseMass[i] > 0) assert.ok(asset.tetherTo[i] >= 0 && asset.tetherLengths[i] >= asset.rest[3 * asset.tetherTo[i] + 1] - asset.rest[3 * i + 1] - 1e-9, 'tethered no shorter than the drop');
  assert.equal(body.joints.length, 1, 'the torso one capsule');
  assert.ok(Math.abs(body.radii[0] - TORSO.r) < 0.01, 'its radius the torso\'s');
}

// stable, bounded and within its constraints through all of it; swinging, then settling at rest; never through the torso.
// Over a band of Bendings, half to twice the Banner's; BANNER_BAND=dense node cloth.test.mjs sweeps it finely.
const band = process.env.BANNER_BAND === 'dense' ? Array.from({ length: 13 }, (_, i) => 2 ** (i / 6 - 1)) : [0.5, 1, 2];
const scene = sceneNamed('banner');
for (const times of band) {
  const r = startScene(scene, { bending: times }), at = `at ${times.toFixed(2)} times the Bending`, [{ cloth: c, asset: a }] = r.cloths, walk = readoutsOf(scene).find((o) => o.key === 'stretch');
  let landing = 0, worstReach = 0, worstSpeed = 0, worstInside = 0, walking = 0;
  for (let frame = 1; frame <= Math.round(MOVES_END * 60) + 1200; frame++) {
    r.step();
    for (let i = 0; i < 3 * a.count; i++) assert.ok(Number.isFinite(c.x[i]), `finite at frame ${frame}`);
    if (frame <= MOVES_END * 60) walking = walk.value(r);
    if (frame >= LANDED - 36 && frame < LANDED + 10) landing = Math.max(landing, stretchOf(c, a));
    for (let i = 0; i < a.count; i++) {
      const o = 3 * i;
      worstReach = Math.max(worstReach, Math.hypot(c.x[o] - c.anchors[o], c.x[o + 1] - c.anchors[o + 1], c.x[o + 2] - c.anchors[o + 2]) - a.pin[i] * r.settings.distance);
      worstSpeed = Math.max(worstSpeed, Math.hypot(c.v[o], c.v[o + 1], c.v[o + 2]));
    }
    worstInside = Math.max(worstInside, insideOf(r.bodies[0], r.setup.skinAt(r.t, 0), c.x));
    if (frame === Math.round(MOVES_END * 60) + 1140) r.memo.set('settled', Float64Array.from(c.x));
  }
  assert.ok(walking < 10, `stretches under 10% as it walks, runs, turns and stops ${at} (${walking.toFixed(1)}%)`);
  assert.ok(landing < 1.3, `under 30% through a jump and the frames its hard landing stops it ${at} (${landing.toFixed(3)})`);
  assert.ok(worstReach < 1e-4, `within Max Distance, to a tenth of a millimetre ${at} (${worstReach})`);
  assert.ok(worstSpeed < 15, `bounded energy ${at} (${worstSpeed.toFixed(2)} m/s at most)`);
  assert.ok(worstInside < 0.002, `never into the torso ${at} (${(worstInside * 1000).toFixed(1)} mm at worst)`);
  const stop = LANDED + 6, seen = r.track.at.map(([, v]) => v);
  assert.ok(Math.max(...seen.slice(60, 120)) > 0.01 && Math.max(...seen.slice(stop, stop + 30)) > 0.01, `it swings as the body starts and stops ${at}`);
  // (held where it stopped for 20 s: at Damping 0.2 /s a swing takes some 20 s to die under a millimetre or two)
  const settled = r.memo.get('settled');
  let still = 0; for (let i = 0; i < settled.length; i++) still = Math.max(still, Math.abs(c.x[i] - settled[i]));
  assert.ok(still < 1e-3, `settled at rest ${at}: still over its last second (${still})`);
  assert.ok(seen.at(-1) < 0.002, `and hanging within 2 mm of its skinned pose ${at} (${seen.at(-1)})`);
}
// far from the world's origin it hangs as it does at the origin: a Body solves about a place of its own
{
  const hang = (at) => { const c = createCloth(asset, body), skin = skinAt(at, 0.5); for (let f = 0; f < 360; f++) stepCloth(c, asset, { dt: 1 / 60, skin }, SETTINGS); return c; };
  const near = hang([0, 0, 0]), far = hang([1000, 0, -1000]);
  let apart = 0; for (let i = 0; i < near.x.length; i++) apart = Math.max(apart, Math.abs(far.x[i] - near.x[i] - (i % 3 === 0 ? 1000 : i % 3 === 2 ? -1000 : 0)));
  assert.ok(apart < 1e-4, `the same hang 1.4 km out, within 0.1 mm (${apart})`);
}
// at Inertia 0 it rides along rigidly: through the walk, run, turn and jump it hangs in the body's frame as it does on a
// still body, at 1, 2 and 4 steps a frame
{
  const s = { ...SETTINGS, inertia: 0 }, rest = [0, 0, 0];
  for (const quality of [2, 4, 8]) {
    const still = createCloth(asset, body), moving = createCloth(asset, body), q = { ...s, quality }, local = new Float64Array(3);
    let apart = 0;
    for (const frame of frames()) {
      stepCloth(still, asset, { dt: frame.dt, skin: skinAt(rest, 0) }, q); stepCloth(moving, asset, frame, q);
      const m = frame.skin;
      for (let i = 0; i < asset.count; i++) {
        const d = [0, 1, 2].map((e) => moving.x[3 * i + e] - m[12 + e]);
        for (let r = 0; r < 3; r++) local[r] = m[4 * r] * d[0] + m[4 * r + 1] * d[1] + m[4 * r + 2] * d[2];
        for (let e = 0; e < 3; e++) apart = Math.max(apart, Math.abs(local[e] - still.x[3 * i + e]));
      }
    }
    assert.ok(apart < 1e-4, `at Quality ${quality}, within a tenth of a millimetre of the still body's hang (${(apart * 1000).toFixed(3)} mm)`);
  }
}
// a frame's steps split as a shape sweeps past the cloth, not as the body carries it along: the same on a GPU that tells
// the host nothing of its points, however far the body has gone
{
  const stepsAt = (swing, told) => {
    const cloth = createCloth(asset, body), { pool } = cloth.body;
    let most = 0;
    for (let f = 0; f < 60; f++) {
      const skin = skinAt([f / 10, 0, 0], 0);
      skin[16 + 14] += 0.1 * Math.sin((swing * f) / 60 / 0.1);
      stepCloth(cloth, asset, { dt: 1 / 60, skin }, SETTINGS);
      if (!told) Object.assign(pool, { device: {} }).points.readBack = false;
      if (f > 1) most = Math.max(most, pool.substeps);
    }
    return most;
  };
  assert.equal(stepsAt(0, true), 2, 'no more steps than Quality asks while it is only carried along, at 6 m/s');
  assert.ok(stepsAt(4, true) > 2, 'more as the torso swings into it at 4 m/s');
  assert.equal(stepsAt(4, false), stepsAt(4, true), 'and as many when the host hears nothing of its points');
}
// reproducible: the same frames give the same cloth, within what can be seen (a tenth of a millimetre)
{
  const once = run(asset, body), again = run(asset, body);
  assert.ok(once.x.every((v, i) => Math.abs(v - again.x[i]) < 1e-4), 'the same within 0.1 mm');
}
// scrubbing (sim-history.js): shown at another time while paused, it starts afresh from its skinned pose there
{
  const cloth = createCloth(asset, body), g = { applied: [{ name: 'Banner', state: { cloth } }] };
  let time = 0;
  for (const frame of frames()) {
    time += frame.dt;
    assert.equal(rewound(g, { time, branch: 0 }, frame.dt), 0, 'playing settles nothing');
    stepCloth(cloth, asset, frame, SETTINGS);
  }
  assert.ok(rewound(g, { time: 5.5, branch: 0 }, 0) > 0 && !cloth.started, 'a scrub back restarts it and settles');
  assert.equal(rewound(g, { time: 5.5, branch: 0 }, 0), 0, 'resting on the frame, nothing more');
  cloth.started = true;
  assert.ok(rewound(g, { time: 5.525, branch: 0 }, 0) === 0 && Math.abs(g.played - 0.025) < 1e-9, 'a Recording played on simulates its step');
  assert.ok(cloth.started, 'and goes on from where it was');
  cloth.started = false;
  assert.equal(stepCloth(cloth, asset, { dt: 1 / 60, skin: skinAt([3, 0, -2], 1.1) }, SETTINGS), 0, 'from its skinned pose');
}
// teleport: a jump of metres resets it to its skinned pose that frame, at rest
{
  const cloth = run(asset, body), skin = skinAt([50, 0, 50], 0);
  assert.equal(stepCloth(cloth, asset, { dt: 1 / 60, skin }, SETTINGS), 0, 'no deviation after the jump');
  assert.deepEqual(cloth.x, cloth.anchors, 'every particle on its anchor');
  assert.ok(cloth.v.every((v) => v === 0), 'at rest');
  const big = run(asset, body);
  assert.equal(stepCloth(big, asset, { dt: 1, skin: skinAt([0, 0, 0], 0) }, SETTINGS), 0, 'a long pause resets too');
}
// a limb of its Body, a bone of its own, that goes as far past it in one frame does the same, or an arm would stand beside its sleeve for good; one that goes as far as a runner's does not,
// and takes as many more steps as the frame lasts longer, or its sleeve is left behind
for (const [far, laid, dt, steps] of [[0.5, false, 1 / 60, 4], [0.5, false, 1 / 30, 8], [0.8, true, 1 / 60]]) {
  const at = [0, 1, 2].map((e) => asset.rest.reduce((s, v, i) => (i % 3 === e ? s + (3 * v) / asset.rest.length : s), 0)), end = [at[0], at[1], at[2] + 0.4], limb = bodyCollider([conesPart({ joints: [1], ends: [...end, end[0], end[1] + 0.2, end[2]], radii: [0.04, 0.04] })]);
  const both = (x) => { const one = skinAt([0, 0, 0], 0), out = Float64Array.from([...one, ...one]); out[16 + 14] += x; return out; }, cloth = createCloth(asset, limb); for (let f = 0; f < 20; f++) stepCloth(cloth, asset, { dt: 1 / 60, skin: both(0) }, SETTINGS); stepCloth(cloth, asset, { dt, skin: both(-far) }, SETTINGS);
  assert.ok(Math.abs(cloth.swept - far) < 1e-6 && !cloth.stepped === laid, `${far} m: ${cloth.swept} ${cloth.stepped}`); if (steps) assert.equal(cloth.body.pool.substeps, steps, `steps in ${dt.toFixed(3)} s`); if (laid) assert.deepEqual(cloth.x, cloth.anchors, 'on its skin');
}
// a frame that lasts longer than its Damping lets it remember lays it on its skin, one it remembers through goes on
for (const [damping, laid] of [[24, true], [0.5, false]]) {
  const heavy = { ...SETTINGS, damping }, cloth = run(asset, body, heavy), at = (x, dt) => stepCloth(cloth, asset, { dt, skin: skinAt([x, 0, 0], 0) }, heavy); at(0, 1 / 60); at(0, 1 / 60); at(0.1, 0.5);
  assert.equal(!cloth.stepped, laid, `Damping ${damping}/s through half a second`);
}
// let down 30 cm in one frame of 0.3 s, of which a thirtieth is lived through, it stays behind as from the ninth it falls in that time
{
  const behind = (down, dt) => { const free = { ...SETTINGS, inertia: 1 }, cloth = run(asset, body, free); stepCloth(cloth, asset, { dt: 1 / 60, skin: skinAt([0, 0, 0], 0) }, free); stepCloth(cloth, asset, { dt, skin: skinAt([0, -down, 0], 0) }, free); return cloth.x.reduce((m, v, i) => (i % 3 === 1 ? Math.max(m, v - cloth.anchors[i]) : m), 0); };
  const slow = behind(0.3, 0.3), lived = behind(0.3 / 9, 1 / 30); assert.ok(slow < 1.5 * lived && slow < 0.05, `${slow} m behind, ${lived} m from the lived share alone`);
}
// Max Distance 0: it follows the skin exactly
{
  run(asset, body, { ...SETTINGS, distance: 0 }, (c) => { for (let i = 0; i < c.x.length; i++) assert.ok(Math.abs(c.x[i] - c.anchors[i]) < 1e-9, 'on the skin'); });
}
// drawn: share 0 the skinned pose, 1 the solved one
{
  const cloth = run(asset, body), out = new Float64Array(3 * asset.count);
  clothPositions(cloth, 0, out); assert.deepEqual(out, cloth.anchors, 'share 0 the skin');
  clothPositions(cloth, 1, out); assert.deepEqual(out, cloth.x, 'share 1 the solution');
}
// carried: a state carried onto the same asset goes on as it was
{
  const was = run(asset, body), next = createCloth(asset, body);
  carryCloth(next, asset, was, asset);
  assert.deepEqual(next.x, was.x, 'positions carried'); assert.deepEqual(next.v, was.v, 'velocities carried');
}

// a braid's strand: two held, the rest within Max Distance, stable; its mesh as long as its rings
{
  const points = []; for (let i = 0; i < 9; i++) points.push(0.09, 1.0 - i * 0.02, AHEAD);
  const strand = strandAsset(points, 0), s = { ...SETTINGS, distance: 0.4, ...physical({ stretch: 1, bend: 0.55, damping: 0.35 }), inertia: 0.6 };
  assert.equal(strand.count, 9); assert.equal([...strand.inverseMass].filter((w) => w === 0).length, 2, 'two held');
  const c = run(strand, body, s, (cl) => { for (let i = 0; i < cl.x.length; i++) assert.ok(Number.isFinite(cl.x[i]), 'finite'); });
  for (let i = 0; i < strand.count; i++) assert.ok(Math.hypot(c.x[3 * i] - c.anchors[3 * i], c.x[3 * i + 1] - c.anchors[3 * i + 1], c.x[3 * i + 2] - c.anchors[3 * i + 2]) <= 0.4 + 1e-4);
  const mesh = braidMesh(strand.count), positions = new Float32Array(3 * mesh.vertices), normals = new Float32Array(3 * mesh.vertices);
  braidPositions(c.x, [1, 0, 0], 0.012, 45, positions, normals);
  assert.ok(positions.every(Number.isFinite) && normals.every(Number.isFinite), 'a finite braid');
  assert.ok(mesh.indices.every((i) => i < mesh.vertices) && ringsOf(strand.count) > strand.count, 'its triangles in range');
}

// strands as rods: two locks, one falling from level and one coiled, hang as they were laid, go along with a head moved and turned
// and come back to it whatever the frame rate
for (const fps of [30, 120]) {
  const each = 16, points = [0, 1].flatMap((k) => Array.from({ length: each }, (_, i) => (k ? [0.03 + 0.01 * Math.cos(0.7 * i), 1.6 - 0.011 * i, 0.01 * Math.sin(0.7 * i)] : [-0.05 * Math.sin(0.2 * i), 1.6 - 0.05 * (1 - Math.cos(0.2 * i)) - 0.0004 * i * i, 0])).flat());
  const locks = rodAsset(points, 0, each, hungRods(points, each, () => ({ weight: 2e-4, bends: 3e-7, stretch: 0.06 }))), s = { ...SETTINGS, distance: 5, backstop: null, damping: 4, inertia: 1 }, c = createCloth(locks, null, createBody(null, rodPoolOf({})));
  const off = () => Math.max(...c.x.map((v, i) => Math.abs(v - c.anchors[i]))), turned = (t) => 1.2 * Math.min(1, Math.max(0, (t - 2) / 0.4)); let most = 0;
  for (let f = 0; f <= 7 * fps; f++) { stepCloth(c, locks, { dt: f ? 1 / fps : 0, skin: skinAt([turned(f / fps) / 4, 0, 0], turned(f / fps)) }, s); if (f === 2 * fps) assert.ok(off() < 2e-5, `at ${fps} fps a lock hangs ${off()} m from how it was laid`); most = Math.max(most, off()); }
  assert.ok(most > 0.02, 'the turn swings them'); assert.ok(off() < 1e-3, `at ${fps} fps they end ${off()} m from where the turned head has them`);
}

// a lock blown over a head comes home: once the wind is gone nothing holds it there, and what friction grew to while it was pressed on does not
{
  const each = 16, r = 0.103, at = [0.02, r * Math.cos(0.61), r * Math.sin(0.61)], points = Array.from({ length: each }, (_, i) => { const d = 0.02 * (i - 1); return i ? [at[0], at[1] - 0.98 * d, at[2] + 0.02 * Math.min(1, d / 0.03) + 0.035 * Math.min(1, d / 0.08)] : [at[0], at[1] + 0.012, at[2] - 0.004]; }).flat();
  const lock = rodAsset(points, 0, each, hungRods(points, each, () => ({ weight: 2.3e-4, bends: 1.8e-7, stretch: 0.017 }))), s = { ...SETTINGS, distance: 5, backstop: null, damping: 0, drag: 0, inertia: 1, friction: 0.3, thickness: 0.002, reach: 0.004, stride: 2, fibre: [66e-6, 4.5e-6, 0.4] };
  const c = createCloth(lock, null, createBody(bodyCollider([conesPart({ joints: [0], ends: [0, 0, 0, 0, 0.001, 0], radii: [0.1, 0.1] })]), rodPoolOf({}))), blow = (secs, wind) => { for (let f = 0; f < 60 * secs; f++) stepCloth(c, lock, { dt: 1 / 60, skin: skinAt([0, 0, 0], 0) }, { ...s, wind }); return Math.max(...c.x.map((v, i) => Math.abs(v - points[i]))); };
  blow(0.5, [0, 0, 0]); assert.ok(blow(2.5, [0, 0, -5]) > 0.1, 'the wind lifts it over'); const left = blow(3, [0, 0, 0]); assert.ok(left < 0.01, `it stays ${left} m from home`);
  // in wind that comes in gusts and goes round what it blows on, it never stands still in the air
  Object.assign(s, { round: 0.1, gusts: 0.25 }); blow(1, [0, 0, 2]); let slowest = Infinity; for (let k = 0; k < 8; k++) { const was = c.x.slice(-3); blow(0.25, [0, 0, 2]); slowest = Math.min(slowest, Math.hypot(...c.x.slice(-3).map((v, e) => v - was[e]))); } assert.ok(slowest > 5e-4, `its tip goes ${slowest} m in a quarter of a second`);
}

// frames longer than a cloths' pool lives through: a quick turn throws a lock no further than in short ones
{
  const each = 16, points = Array.from({ length: each }, (_, i) => [0.1, 1.6 - 0.018 * i, 0]).flat(), locks = rodAsset(points, 0, each, hungRods(points, each, () => ({ weight: 2e-4, bends: 3e-7, stretch: 0.06 }))), s = { ...SETTINGS, distance: 5, backstop: null, damping: 0, inertia: 1 };
  const thrown = (fps) => { const c = createCloth(locks, null, createBody(null, poolOf({}))); let most = 0; for (let f = 0; f <= 2 * fps; f++) { stepCloth(c, locks, { dt: f ? 1 / fps : 0, skin: skinAt([0, 0, 0], 0.8 * Math.min(1, f / fps / 0.15)) }, s); most = Math.max(most, c.x.at(-2) - points.at(-2)); } return most; }, [short, long] = [60, 13].map(thrown);
  assert.ok(short > 0.01 && long < 1.1 * short, `thrown up ${long} m in long frames, ${short} m in short ones`);
}

// shapes swept through a curtain push it and pass no point, a converged corner lets go: read as the Cloth Lab reads them, which places the shapes too
// (the corner converged, Quality 16 and 12 rounds: at the usual ones it lets go in time or not by chance, whatever the code)
for (const [name, keys, values] of [['tunnelling', ['through', 'inside']], ['fast-capsule', ['through', 'inside']], ['corner-flip', ['release'], { quality: 16, iterations: 12 }]]) {
  const s = sceneNamed(name), r = startScene(s, values), read = readoutsOf(s).filter((o) => keys.includes(o.key)); for (let f = 0; f < Math.round(60 * r.setup.seconds); f++) { r.step(); for (const o of read) o.each?.(r); }
  for (const o of read) { const v = o.value(r), { below = Infinity, above = -Infinity } = o.target(r.p, r); assert.ok(v !== null && v <= below && v >= above, `${name}: ${o.label} ${v}`); }
}

// maps: stored a byte a vertex, and say why they apply to nothing on another mesh
{
  const map = mapOf('Banner', b.pins);
  assert.ok(weightsOf(map).every((w, v) => Math.abs(w - b.pins[v]) <= 0.5 / 255), 'weights kept to a byte');
  assert.equal(paintedCount(map), b.pins.filter((w) => w > 0).length);
  assert.equal(mapIssue(map, [{ name: 'Banner', vertices: b.pins.length }]), null);
  assert.match(mapIssue(map, [{ name: 'Banner', vertices: 3 }]), /vertices/);
  assert.match(mapIssue(map, [{ name: 'Flag', vertices: b.pins.length }]), /does not have/);
}

// cost: the Banner a frame
const t = performance.now(), ms = (run(asset, body), (performance.now() - t) / 792);
assert.ok(ms < 2, `${ms.toFixed(3)} ms a frame`);
// ---- one Body's points on another's cloth: a patch named to lie on a held sheet rests on it as it is drawn, its twin beside, not named, falls through
{
  const THICK = 0.004, pool = poolOf({}), eye = Float64Array.from({ length: 16 }, (_, i) => +(i % 5 === 0)), settings = { ...SETTINGS, distance: 1, thickness: THICK, fabricThickness: 0.003, reach: 0.02, wind: [0, 0, 0] };
  // (`stand`: how far out its cloth is drawn, in thicknesses of its fabric)
  const flat = (n, x, y, pin, stand = 0) => {
    const at = Array.from({ length: n * n }, (_, i) => [x + ((i % n) - (n - 1) / 2) * 0.01, y, (Math.floor(i / n) - (n - 1) / 2) * 0.01]), indices = at.flatMap((_, i) => (i % n < n - 1 && i < n * (n - 1) ? [i, i + n, i + 1, i + 1, i + n, i + n + 1] : []));
    const asset = clothAsset({ positions: Float32Array.from(at.flat()), indices, joints: new Uint16Array(4 * n * n), weights: Float32Array.from({ length: 4 * n * n }, (_, i) => +(i % 4 === 0)) }, new Float32Array(n * n).fill(pin), { whole: true }), body = createBody(null, pool);
    if (stand) asset.drawing.solid = { lifts: asset.drawing.vertices.map(() => stand) };
    return { asset, body, cloth: createCloth(asset, null, body) };
  };
  const DRAWN = 2, FABRIC = 0.003, sheet = flat(25, 30, 1, 0, DRAWN), named = flat(4, 29.95, 1.02, 1), other = flat(4, 30.05, 1.02, 1), under = flat(4, 30, 0.995, 1), low = ({ cloth }) => Math.min(...cloth.x.filter((_, i) => i % 3 === 1));
  named.cloth.over = under.cloth.over = sheet.cloth; under.distance = 0.01;
  for (let f = 0; f < 40; f++) for (const { cloth, asset, body, distance = 1 } of [named, sheet, other, under]) { prepareCloth(cloth, asset, { dt: 1 / 60, skin: eye }, { ...settings, distance }); solveBody(body); }
  assert.ok(Math.abs(low(named) - 1 - THICK - DRAWN * FABRIC) < 5e-4, `a Body's cloth rests on the cloth it is named to lie on, as thick as that is drawn (${low(named)})`);
  assert.ok(Math.abs(low(under) - 1.005) < 5e-4, `one whose place is under it is held out as far as its leash reaches (${low(under)})`);
  assert.ok(low(other) < 0.98, `and passes through one it is not (${low(other)})`);
}
console.log(`cloth: ok (the Banner ${ms.toFixed(3)} ms a frame)`);

// vendored store: every generated target (WGSL, GLSL, C#) was generated from the kernels and layout vendored beside it
{
  const at = (f) => readFileSync(new URL(`./avbd/${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  const hash = createHash('sha256').update(['kernels.js', 'layout.js', 'stages.js', 'gl-layout.js'].map(at).join('\0')).digest('hex').slice(0, 16);
  for (const target of ['kernels.wgsl.js', 'kernels.glsl.js', 'kernels.cs.js'])
    assert.equal(/Sources ([0-9a-f]{16})/.exec(at(target))?.[1], hash, `${target} is generated from the vendored kernels (node scripts/vendor-avbd.mjs)`);
  const { sdfHostCs, SDF_CS_FILE } = await import('../../../exports/store/sdf-host.mjs');
  assert.equal(readFileSync(SDF_CS_FILE, 'utf8').replace(/\r\n/g, '\n'), sdfHostCs(), 'the engines\' SDF interpreter is generated from the core (node exports/store/sdf-host.mjs)');
}

// the store made again beside the one stepping (prepare) as another owner's set joins: the first steps on as if alone,
// every point's state and its rows' multipliers carried across the swap
{
  const { PointWorld } = await import('./avbd/world.js');
  const N = 8, grid = (dx) => {
    const positions = [], masses = [], springs = [], radius = [];
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) { positions.push(dx + c * 0.05, 1 - r * 0.05, 0.02 * Math.sin(c)); masses.push(r ? 0.01 : 0); radius.push(r ? 0.3 : -1); }
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const i = r * N + c;
      if (c + 1 < N) springs.push(i, i + 1, 0.05, 2000);
      if (r + 1 < N) springs.push(i, i + N, 0.05, 2000);
    }
    return { positions: Float32Array.from(positions), masses: Float32Array.from(masses), springs, radius: Float32Array.from(radius), mask: 1 };
  };
  const collider = bodyCollider([conesPart({ joints: [0], ends: [0.1, 0.7, 0.05, 0.25, 0.7, 0.05], radii: [0.06, 0.06] })]);
  const setCollider = (w, z) => w.setColliders(0, placedProgram(collider, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, z, 1], w.originOf(0)), [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, z]);
  const world = () => { const w = new PointWorld({ colliders: SDF_HOST }); w.add({ ...grid(0), owner: 0 }); setCollider(w, 0); return w; };
  const alone = world(), sliced = world(), whole = world();
  let slices = 0;
  for (let f = 0; f < 120; f++) {
    for (const w of [alone, sliced, whole]) { setCollider(w, 0.1 * Math.sin(f / 10)); w.step(1 / 60); }
    if (f === 40) for (const w of [sliced, whole]) w.add({ ...grid(5), owner: 1 });
    if (f >= 40 && sliced.prepare(() => true)) slices++;
  }
  assert.ok(slices > 3, `made over ${slices} frames`);
  const gap = (a, b) => a.reduce((most, v, k) => Math.max(most, Math.abs(v - b[k])), 0);
  for (const [w, how] of [[sliced, 'made beside over frames'], [whole, 'built whole']])
    assert.ok(gap(alone.positions(0), w.positions(0)) < 1e-6, `a set steps on across a store ${how} as if alone (${gap(alone.positions(0), w.positions(0))})`);
  assert.equal(sliced.positions(1).length, 3 * N * N);
}
