// The Curtain Chase: Characters chasing each other through a row of curtains hung from their top edges, each the one
// ahead, along a loop out through every curtain, round, and back through each. Everything is seeded: the curtains' size,
// place and turn, where the loop crosses each, the leader's pace and each runner's drift. Each Character plays X Bot's Mixamo walk and
// run retargeted onto its own bones (clipsOfGlb), blended by speed and played at the stride its speed asks, and wears its
// collider fitted by a Fit Collider method. Its assets load once a model and method, through the app's model loader.
import { modelMeshes, fitModelOf } from '../../wearables/input.js';
import { clipsOfGlb } from '../../clips/gltf-clips.js';
import { detectSkeleton, rigFromGltf, motionSkeleton } from '../../motion/skeleton.js';
import { qmul, qconj, qrot } from '../../corpus/analysis.js';
import { slerp } from '../../checks/rotations.js';
import { fileOf } from '../../models/index.js';
import { FIT_METHODS } from '../collider-fit.js';

const DT = 1 / 60, CLIPS = { walk: 'walk', run: 'run' }, DRAWN = /body|cloth|sneaker|sock|hair/i;
// (TURN: m, the radius of the half turns at the row's ends; EASE: s a pace eases over; GRIP: m/s² of turn a
// runner takes at most; SLOWEST, FASTEST: m/s; GAP: m a runner keeps behind the one ahead at least)
const TURN = 1.2, EASE = 0.6, GRIP = 6, SLOWEST = 1.1, FASTEST = 4.2, GAP = 1.2;

// ---- a seeded random stream (mulberry32): next() in [0, 1)
const seeded = (seed) => { let a = seed >>> 0; return { next: () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; } }; };
const between = (r, lo, hi) => lo + (hi - lo) * r.next();

// ---- assets: the model's meshes, skeleton and collider, and its clips as poses, loaded once a model and method
const loads = new Map();
export function chaseAssets(model, method, read) {
  const key = `${model}:${method}`;
  if (!loads.has(key)) loads.set(key, (async () => {
    const fit = await modelMeshes(model, read, (plain) => fitModelOf(plain.map((p) => p.mesh)));
    const block = detectSkeleton(rigFromGltf(await read(fileOf(model))), model), skeleton = motionSkeleton(block);
    const clips = clipsOfGlb(await read(fileOf('xbot')), { onto: block });
    const names = fit.skeleton.names;
    return {
      names, collider: FIT_METHODS[method].fit(fit.meshes, fit.skeleton),
      meshes: fit.meshes.filter((m) => DRAWN.test(m.name)).map(({ name, positions, normals, indices, joints, weights }) => ({ name, positions, normals, indices, joints, weights })),
      motion: motionOf(skeleton, block, names, clips),
    };
  })());
  return loads.get(key);
}

// ---- motion: each clip's frames ({ root, turns }) on the motion skeleton, its stride speed and the share of its cycle
// the left foot is furthest ahead at; and the skin (16 column-major a joint) of a pose placed in the world
function motionOf(skeleton, block, names, clips) {
  const { parents, rest } = skeleton, rested = skeleton.block.bones.map((b) => ({ at: b.at, r: [b.rotation[3], ...b.rotation.slice(0, 3)] }));
  const joint = skeleton.names.map((n) => names.indexOf(n)), feet = ['left_leg', 'right_leg'].map((c) => skeleton.names.indexOf(block.chains[c].goal));
  const posed = (root, turns) => {
    const out = [];
    for (let b = 0; b < parents.length; b++) {
      const p = out[parents[b]];
      out.push(p ? { r: qmul(p.r, turns[b]), at: qrot(p.r, rest[b]).map((v, k) => v + p.at[k]) } : { r: turns[b], at: [root[0], root[1] + block.floor, root[2]] });
    }
    return out;
  };
  const cycle = (name) => {
    const { fps, values, parts } = clips[name].data.body, width = 3 + 4 * (parts.length - 1), n = values.length / width;
    const frames = Array.from({ length: n }, (_, f) => ({ root: Array.from(values.slice(f * width, f * width + 3)), turns: Array.from({ length: parts.length - 1 }, (_, b) => Array.from(values.slice(f * width + 3 + 4 * b, f * width + 7 + 4 * b))) }));
    // (in place: the root's sway kept, its mean over the ground taken out)
    const mean = [0, 2].map((k) => frames.reduce((s, f) => s + f.root[k], 0) / n);
    for (const f of frames) { f.root[0] -= mean[0]; f.root[2] -= mean[1]; }
    // (its speed: the planted foot's, the lower one's, slipping back under the body; its phase: the left foot furthest ahead)
    const world = frames.map((f) => posed(f.root, f.turns)), slips = [];
    for (let f = 1; f < n; f++) { const low = feet.reduce((a, b) => (world[f][a].at[1] < world[f][b].at[1] ? a : b)); slips.push(Math.hypot(world[f][low].at[0] - world[f - 1][low].at[0], world[f][low].at[2] - world[f - 1][low].at[2]) * fps); }
    slips.sort((a, b) => a - b);
    const ahead = world.map((w) => w[feet[0]].at[2] - w[feet[1]].at[2]);
    return { frames, speed: slips[Math.floor(slips.length / 2)], seconds: (n - 1) / fps, phase: ahead.indexOf(Math.max(...ahead)) / (n - 1) };
  };
  const walk = cycle(CLIPS.walk), run = cycle(CLIPS.run);
  // a clip's pose at a share of its cycle, its frames slerped
  const sample = (c, phase) => {
    const at = (((phase + c.phase) % 1) + 1) % 1 * (c.frames.length - 1), f = Math.floor(at), u = at - f, a = c.frames[f], b = c.frames[Math.min(f + 1, c.frames.length - 1)];
    return { root: a.root.map((v, k) => v + (b.root[k] - v) * u), turns: a.turns.map((q, i) => slerp(q, b.turns[i], u)) };
  };
  return {
    walk, run,
    // the walk and run blended by `w` (0 walk, 1 run) at a share of the cycle, placed at `at` facing `yaw`, into skin
    skin(phase, w, at, yaw, skin, o) {
      const a = sample(walk, phase), b = sample(run, phase), root = a.root.map((v, k) => v + (b.root[k] - v) * w);
      const bones = posed(root, a.turns.map((q, i) => slerp(q, b.turns[i], w))), turn = [Math.cos(yaw / 2), 0, Math.sin(yaw / 2), 0];
      bones.forEach((bone, k) => {
        const q = qmul(turn, qmul(bone.r, qconj(rested[k].r))), t = qrot(turn, bone.at).map((v, e) => v + at[e]), moved = qrot(q, rested[k].at);
        matrixInto(skin, o + 16 * joint[k], q, t.map((v, e) => v - moved[e]));
      });
    },
  };
}
// a rotation (w, x, y, z) and translation as a column-major 4x4 at o
function matrixInto(m, o, [w, x, y, z], t) {
  m.set([1 - 2 * (y * y + z * z), 2 * (x * y + w * z), 2 * (x * z - w * y), 0, 2 * (x * y - w * z), 1 - 2 * (x * x + z * z), 2 * (y * z + w * x), 0,
    2 * (x * z + w * y), 2 * (y * z - w * x), 1 - 2 * (x * x + y * y), 0, t[0], t[1], t[2], 1], o);
}

// ---- the row: curtains along x from 0, each { at: [x, z] of its top's middle, width, height, top (y), yaw }
export function curtainsOf(p) {
  const r = seeded(p.seed), out = [];
  let x = 0;
  for (let k = 0; k < p.curtains; k++) {
    const height = between(r, 1.6, 2.3);
    out.push({ at: [x, between(r, -0.35, 0.35)], width: between(r, 0.9, 1.6), height, top: between(r, 2.35, 2.55), yaw: between(r, -0.6, 0.6) });
    x += between(r, 1.1, 2.2);
  }
  return out;
}

// each curtain's fabric, of those given, as many of each as the row allows, in a seeded order of their own
export function fabricsOf(p, kinds) {
  const r = seeded(p.seed + 2), out = Array.from({ length: p.curtains }, (_, k) => kinds[k % kinds.length]);
  for (let k = out.length - 1; k > 0; k--) { const j = Math.floor(r.next() * (k + 1)); [out[k], out[j]] = [out[j], out[k]]; }
  return out;
}

// ---- the loop: out through every curtain and back through each again, each time at a seeded place across it, round a
// half turn at each end; a closed Catmull-Rom curve through those places as a polyline, with its length along it
function loopOf(p, row) {
  const r = seeded(p.seed + 1), cross = (c) => { const x = between(r, -1, 1) * (c.width / 2 - 0.3); return [c.at[0] + Math.cos(c.yaw) * x, c.at[1] - Math.sin(c.yaw) * x]; };
  const turn = (x, side) => [-90, -30, 30, 90].map((d) => [x + side * TURN * Math.cos((d * Math.PI) / 180), side * TURN * Math.sin((d * Math.PI) / 180)]);
  const first = row[0].at[0] - 1.5 - GAP * 1.5 * (p.characters - 1), last = row.at(-1).at[0] + 1.5;
  const out = row.map(cross), back = row.map(cross).reverse(), start = turn(first, -1).reverse();
  const ways = [start.at(-1), ...out, ...turn(last, 1), ...back, ...start.slice(0, -1)], points = [];
  ways.forEach((_, i) => {
    const [p0, p1, p2, p3] = [-1, 0, 1, 2].map((d) => ways[(i + d + ways.length) % ways.length]);
    for (let k = 0; k < 20; k++) { const t = k / 20, t2 = t * t, t3 = t2 * t; points.push([0, 1].map((e) => 0.5 * (2 * p1[e] + (p2[e] - p0[e]) * t + (2 * p0[e] - 5 * p1[e] + 4 * p2[e] - p3[e]) * t2 + (3 * p1[e] - p0[e] - 3 * p2[e] + p3[e]) * t3))); }
  });
  const along = [0];
  for (let i = 1; i <= points.length; i++) along.push(along[i - 1] + Math.hypot(points[i % points.length][0] - points[i - 1][0], points[i % points.length][1] - points[i - 1][1]));
  const length = along.at(-1);
  // (its place and direction s along it, and how sharply it turns there, 1/m)
  const at = (s) => {
    s = ((s % length) + length) % length;
    let lo = 0, hi = points.length; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (along[mid] <= s) lo = mid; else hi = mid; }
    const a = points[lo], b = points[(lo + 1) % points.length], u = (s - along[lo]) / (along[lo + 1] - along[lo]);
    return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  };
  const heading = (s) => { const a = at(s - 0.3), b = at(s + 0.3); return Math.atan2(b[0] - a[0], b[1] - a[1]); };
  const bend = (s) => { const d = heading(s + 0.5) - heading(s - 0.5); return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); };
  return { at, heading, bend, length };
}

// ---- the chase: each runner's place, heading, speed and stride every frame. The last leads at a seeded pace, walking
// and running in turn; each other chases the one ahead, closing the gap as a pursuer does, never nearer than GAP; all
// slow where the loop turns sharply. Each drifts a little off the loop's line, on a lane of its own
export function chaseOf(p, row, motion) {
  const r = seeded(p.seed + 2), loop = loopOf(p, row), n = p.characters, frames = Math.round(p.duration / DT) + 1;
  const paces = []; for (let t = 0; t < p.duration + 4; t += between(r, 1.5, 3.5)) paces.push([t, between(r, 2, FASTEST - 0.2)]);
  const lanes = Array.from({ length: n }, () => ({ a: between(r, 0.05, 0.15), l: between(r, 2, 5), f: between(r, 0, 2 * Math.PI) }));
  const keep = Array.from({ length: n }, () => between(r, 1.6, 2.6)), s = Array.from({ length: n }, (_, k) => GAP * 1.5 * k);
  const v = Array(n).fill(SLOWEST), phase = Array.from({ length: n }, () => r.next()), yaw = Array(n).fill(null), track = [];
  const paceAt = (t) => paces.findLast(([from]) => from <= t)[1], ease = 1 - Math.exp(-DT / EASE);
  for (let f = 0; f < frames; f++) {
    const now = [];
    for (let k = n - 1; k >= 0; k--) {
      const ahead = k < n - 1 ? s[k + 1] - s[k] : Infinity, turning = Math.sqrt(GRIP / Math.max(loop.bend(s[k] + 1.5), 1e-3));
      const want = k === n - 1 ? paceAt(f * DT) : v[k + 1] + 0.9 * (ahead - keep[k]);
      v[k] += (Math.min(Math.max(want, SLOWEST), FASTEST, turning) - v[k]) * ease;
      if (k < n - 1) v[k] = Math.max(0, Math.min(v[k], (ahead - GAP) / DT));
      s[k] += v[k] * DT;
      const { a, l, f: f0 } = lanes[k], off = a * Math.sin((2 * Math.PI * s[k]) / l + f0), base = loop.at(s[k]), hd = loop.heading(s[k]);
      const at = [base[0] + Math.cos(hd) * off, 0, base[1] - Math.sin(hd) * off];
      const w = Math.min(1, Math.max(0, (v[k] - motion.walk.speed) / (motion.run.speed - motion.walk.speed)));
      phase[k] += (v[k] / (motion.walk.speed + (motion.run.speed - motion.walk.speed) * w)) * DT / (motion.walk.seconds + (motion.run.seconds - motion.walk.seconds) * w);
      const was = track[f - 1]?.[k];
      const moved = was ? Math.atan2(at[0] - was.at[0], at[2] - was.at[2]) : hd;
      yaw[k] = yaw[k] == null ? moved : yaw[k] + Math.atan2(Math.sin(moved - yaw[k]), Math.cos(moved - yaw[k])) * (1 - Math.exp(-DT / 0.12));
      now[k] = { at, yaw: yaw[k], speed: v[k], w, phase: phase[k] };
    }
    track.push(now);
  }
  return track;
}
