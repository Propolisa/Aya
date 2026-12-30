// GNM's engine in the browser (docs/mocap-engines.md), all on WebGPU: each frame's face as GLR's 729 landmarks on a crop
// of it, and GNM's head fitted to them on the person's identity (its expression, joints' turns, place and how shut each
// eye is). The crop follows the camera's last landmarks while sure, else the frame's `boxes.face` ([x, y, width, height],
// 0 to 1), else the face found in the whole frame. `calibrate` fits the identity to frames of the face at several angles
// and keeps it, as `load` does one given. Several cameras may share the worker, each tracked on its own; a frame still
// waiting when its camera's next comes is skipped.
import { DEV_SERVER } from '../../core/dev-server.js';
import { GNM_REPO, gnmFile } from '../engines.js';
import { loadVit } from './vit.js';
import { Glr, around, square } from './glr.js';
import { loadGnm, LandmarkModel, EXPRESSIONS, poseState } from './gnm.js';
import { GpuSolver, SIZE, intrinsics, landmarkWeights } from './solver.js';
import { GMR, bindPose, calibrated } from './identity.js';

// (Gauss-Newton steps a frame while tracked, and from rest; how far ahead of the camera the head starts, m)
const LIVE_ITERATIONS = 4, START_ITERATIONS = 15, START_DEPTH = 0.6;
// (at most how many rounds a track's start takes, and the expression's step that counts as settled)
const SETTLE_ROUNDS = 40, SETTLED = 1e-2;
const START = Float64Array.from({ length: SIZE }, (_, i) => (i === SIZE - 1 ? -START_DEPTH : 0));

// a model's file through the dev server's model cache (saying how far it is while the server fetches it), else from its source
async function open(path) {
  const name = gnmFile(path), told = DEV_SERVER && setInterval(() => fetch(`/api/mocap/fetching/${name}`).then((r) => r.json()).then((p) => postMessage({ kind: 'progress', model: name, ...p }), () => {}), 250);
  try {
    const r = await fetch(DEV_SERVER ? `/api/mocap/models/${name}` : `${GNM_REPO}/resolve/main/${path}`);
    if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`);
    return r;
  } finally { clearInterval(told); }
}
const vit = (device, dir, options) => loadVit(device, (file) => open(`${dir}/${file}`), (got, total) => postMessage({ kind: 'progress', model: gnmFile(`${dir}/weights.bin`), got, total }), options);

async function gpu() {
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('GNM needs WebGPU, which this browser could not give it');
  const { maxBufferSize, maxStorageBufferBindingSize, maxComputeWorkgroupStorageSize } = adapter.limits;
  const device = await adapter.requestDevice({ requiredFeatures: [...adapter.features].filter((f) => ['shader-f16', 'subgroups'].includes(f)), requiredLimits: { maxBufferSize, maxStorageBufferBindingSize, maxComputeWorkgroupStorageSize } });
  const info = adapter.info;
  return { device, renderer: [info.vendor, info.architecture, info.description].filter(Boolean).join(' ') };
}

// (the GPU, GNM's head and its solver, each GLR model loaded so far, GMR once a calibration asks for it and the GLR
// running; each camera's track: { roi, x }, its next crop and its last fit)
let job = null;
const tracks = new Map();
async function load({ model = 'vit_large', identity }) {
  job ??= await (async () => {
    const { device, renderer } = await gpu(), gnm = await loadGnm(open);
    return { device, renderer, gnm, solver: new GpuSolver(device, new LandmarkModel(gnm), intrinsics(1, 1)), glrs: {}, gmr: null, glr: null };
  })();
  job.glr = new Glr(job.device, await (job.glrs[model] ??= vit(job.device, `glr/${model}`)));
  if (identity) identify(identity);
  postMessage({ kind: 'ready', delegate: 'GPU', renderer: job.renderer });
}
function identify(identity) {
  const { rest, joints } = bindPose(job.gnm, identity);
  job.solver.setIdentity(rest, joints); tracks.clear();
}

// GNM's parameters fitted to landmarks in a frame of `size`, from the camera's last fit (`x`), else from rest until they
// settle (a track starts converged: the frames after only follow it)
async function fitted(result, [w, h], x) {
  job.solver.camera = intrinsics(w, h);
  const weights = landmarkWeights(result.points, result.sigmas, result.inside);
  if (x) return job.solver.fit(x, result.points, weights, LIVE_ITERATIONS, 1);
  let at = START;
  for (let round = 0; round < SETTLE_ROUNDS; round++) {
    const next = await job.solver.fit(at, result.points, weights, START_ITERATIONS, 0), step = Math.hypot(...next.subarray(0, EXPRESSIONS).map((v, i) => v - at[i]));
    at = next; if (step < SETTLED) break;
  }
  return at;
}
// a face as the contract answers it: GLR's landmarks as shares of the picture (placed by `box` where the picture is a
// crop of another) and GNM's fit
const faceOf = ({ points }, x, [w, h], box = [0, 0, 1, 1]) => ({
  image: Array.from({ length: points.length / 2 }, (_, i) => [box[0] + (points[2 * i] / w) * box[2], box[1] + (points[2 * i + 1] / h) * box[3]]),
  gnm: {
    expression: Array.from(x.subarray(0, EXPRESSIONS)),
    rotations: [0, 1, 2, 3].map((j) => Array.from(x.subarray(EXPRESSIONS + 3 * j, EXPRESSIONS + 3 * j + 3))),
    translation: Array.from(x.subarray(EXPRESSIONS + 12)),
    turns: turnsOf(x),
    gaze: gazeOf(x),
  },
});
// The neck's and the head's turns (w, x, y, z) on the fit's axes, from facing the camera (its camera looks along -z)
const quatOf = ([x, y, z]) => { const a = Math.hypot(x, y, z), s = a ? Math.sin(a / 2) / a : 0.5; return [Math.cos(a / 2), x * s, y * s, z * s]; };
function turnsOf(x) {
  const orient = job.gnm.arrays.joint_orientations, axis = (j) => [0, 1, 2].map((m) => [0, 1, 2].reduce((sum, n) => sum + orient[j * 9 + m * 3 + n] * x[EXPRESSIONS + 3 * j + n], 0));
  return { neck: quatOf(axis(0)), head: quatOf(axis(1)) };
}
// Where the eyes look in the head, both as one (they turn together): their turns' mean, an axis times its angle on the
// fit's axes
function gazeOf(x) {
  const orient = job.gnm.arrays.joint_orientations, axis = (j) => [0, 1, 2].map((m) => [0, 1, 2].reduce((sum, n) => sum + orient[j * 9 + m * 3 + n] * x[EXPRESSIONS + 3 * j + n], 0));
  const [r, l] = [axis(2), axis(3)];
  return r.map((v, k) => (v + l[k]) / 2);
}
const boxed = (box, [w, h]) => box && square({ x: box[0] * w, y: box[1] * h, w: box[2] * w, h: box[3] * h });

async function framed({ cam, time, frame, boxes = {} }) {
  const started = performance.now(), size = [frame.displayWidth, frame.displayHeight], was = tracks.get(cam) ?? {};
  try {
    const result = await job.glr.find(frame, was.roi ?? boxed(boxes.face, size)), found = performance.now(), x = result && await fitted(result, size, was.x);
    tracks.set(cam, result ? { roi: around(result), x } : {});
    postMessage({ kind: 'found', cam, time, found: { face: result && faceOf(result, x, size), size }, inference: performance.now() - started, fit: performance.now() - found });
  } catch (e) { postMessage({ kind: 'error', cam, message: e.message }); } finally { frame.close(); }
}
// (a kept crop is read on its own: what was tracked before is no guide to it)
async function read({ bitmap, box, ...rest }) {
  const frame = new VideoFrame(bitmap, { timestamp: 0 }), size = [bitmap.width, bitmap.height];
  try {
    const result = await job.glr.find(frame);
    postMessage({ kind: 'read', found: { face: result && faceOf(result, await fitted(result, size), size, box) }, ...rest });
  } catch { postMessage({ kind: 'read', found: null, ...rest }); } finally { frame.close(); bitmap.close(); }
}
// (how much each vertex goes with an eye's lids: all of it about them, none by the brow and the cheek)
const LIDS = [0.018, 0.027];
function aboutLids(gnm, rest) {
  const eyes = gnm.contact.slice(0, 2).map(({ upper, lower }) => { const l = [...upper, ...lower]; return [0, 1, 2].map((e) => l.reduce((t, v) => t + rest[3 * v + e], 0) / l.length); });
  return Float32Array.from({ length: rest.length / 3 }, (_, v) => { const far = Math.min(...eyes.map((c) => Math.hypot(rest[3 * v] - c[0], rest[3 * v + 1] - c[1], rest[3 * v + 2] - c[2]))), u = Math.max(0, Math.min(1, (far - LIDS[0]) / (LIDS[1] - LIDS[0]))); return 1 - u * u * (3 - 2 * u); });
}
// (`shape`: a Character's face fitted, its identity, rest shape (GNM's vertices, m) and how far its landmarks lie `off` the picture's, as a share of the face's width, answered, the driver's kept)
async function calibrate({ frames, shape = false, hold = 0 }) {
  try {
    const seen = [];
    for (const [at, frame] of frames.entries()) { const result = await job.glr.find(frame); if (result) seen.push({ at, frame, result }); }
    if (!seen.length) throw new Error('No face in the calibration frames');
    job.gmr ??= await vit(job.device, 'gmr/vit_large', GMR);
    job.solver.camera = intrinsics(seen[0].frame.displayWidth, seen[0].frame.displayHeight);
    const identity = await calibrated(job.gnm, job.gmr, job.solver, seen, START, hold);
    if (shape) {
      // (each frame's landmark vertices as GNM sets them before its camera, from a last fit to the final identity)
      const { rest, joints } = bindPose(job.gnm, identity), m = job.solver.model; job.solver.setIdentity(rest, joints);
      let off = 0; const cam = job.solver.camera, placed = [], neutral = new Float64Array(EXPRESSIONS);
      for (const f of seen) {
        const { points, sigmas, inside } = f.result, x = await job.solver.fit(f.x, points, landmarkWeights(points, sigmas, inside), START_ITERATIONS, 0);
        for (let e = 0; e < EXPRESSIONS; e++) neutral[e] += x[e] / seen.length;
        const on = landmarksOf(m, x), wide = Math.max(...points.filter((_, i) => i % 2 === 0)) - Math.min(...points.filter((_, i) => i % 2 === 0)); placed.push({ at: f.at, points: on, mood: Math.hypot(...x.subarray(0, EXPRESSIONS)), turned: Math.hypot(...x.subarray(EXPRESSIONS, EXPRESSIONS + 6)), box: [Math.min, Math.max].flatMap((m) => [0, 1].map((e) => m(...points.filter((_, i) => i % 2 === e)))) }); for (let l = 0; l < m.landmarks; l++) off += Math.hypot(cam.cx + (cam.focal * on[3 * l]) / on[3 * l + 2] - points[2 * l], cam.cy + (cam.focal * on[3 * l + 1]) / on[3 * l + 2] - points[2 * l + 1]) / wide / m.landmarks / seen.length; }
      // (the face at rest as GNM saw it, its expression kept on the rest: a model's mouth may rest a little open; a person in a picture is only passing through theirs, but for how wide they hold their eyes)
      const B = job.gnm.arrays.expression_basis;
      const share = hold ? aboutLids(job.gnm, rest) : null; neutral.forEach((w, e) => { if (w) for (let i = 0, o = e * rest.length; i < rest.length; i++) if (!share || share[(i / 3) | 0]) rest[i] += w * (share ? share[(i / 3) | 0] : 1) * B[o + i]; });
      postMessage({ kind: 'calibrated', identity, rest, neutral: Array.from(neutral), seen: seen.length, off, placed, found: Array.from(seen[0].result.points), landmarks: m.indices.slice(0, m.landmarks) }, [rest.buffer]);
      return;
    }
    identify(identity);
    postMessage({ kind: 'calibrated', identity });
  } catch (e) { postMessage({ kind: 'error', message: e.message }); } finally { frames.forEach((f) => f.close()); }
}

// a fit's landmark vertices (m, its camera's frame: x right, y down, z ahead)
function landmarksOf(m, x) {
  const out = new Float64Array(m.count * 3);
  m.world(m.expressionBind(x.subarray(0, EXPRESSIONS)), poseState(job.gnm, x.subarray(EXPRESSIONS, EXPRESSIONS + 12), x.subarray(EXPRESSIONS + 12), m.joints), out);
  return Array.from(out.subarray(0, 3 * m.landmarks));
}
// (one thing at a time: each camera's newest frame first, then reads and calibrations in turn)
const waiting = new Map(), queued = [];
let busy = false;
async function next() {
  if (busy || !job?.glr || (!waiting.size && !queued.length)) return;
  busy = true;
  const [cam] = waiting.keys(), frame = waiting.size && waiting.get(cam);
  waiting.delete(cam);
  try { await (frame ? framed(frame) : queued.shift()()); } finally { busy = false; next(); }
}
onmessage = ({ data }) => {
  if (data.kind === 'load') { load(data).then(next, (e) => postMessage({ kind: 'error', message: e.message })); return; }
  if (data.kind === 'read') { queued.push(() => read(data)); next(); return; }
  if (data.kind === 'calibrate') { queued.push(() => calibrate(data)); next(); return; }
  const older = waiting.get(data.cam);
  if (older) { older.frame.close(); postMessage({ kind: 'skipped', cam: data.cam }); }
  waiting.set(data.cam, data); next();
};
