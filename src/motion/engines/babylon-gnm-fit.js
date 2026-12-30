// A Character's GNM cage: its face pictured in rest pose from several angles, GNM's identity fitted to them by the GNM
// engine (as a driver's is, the driver's kept), and GNM's head in that shape set where GNM saw it before each picture's
// camera, then hugging its skin. Its whole head comes out: under the chin and down the neck too.
import { cageFrame, hugSkin, qrot, normalsOf } from '../../clips/face-cage.js';
import { turnBetween } from '../../clips/turn.js';
import { INSIDE } from '../../clips/gnm-head.js';
import { TEETH, fitToSkin, gnmShape } from '../../mocap/gnm/gnm-shape.js';
import { fromWorld, placedOnHead, restHead, restMeshes, toRest, toWorld } from './babylon-face.js';

const B = () => globalThis.BABYLON, SIZE = 448;
// (the GNM engine's guess at a picture's camera: 60 degrees across its diagonal, so this many up and down)
const FOV = 2 * Math.atan(Math.tan(Math.PI / 6) / Math.SQRT2);
// (the angles pictured: yaw and pitch, radians)
const ANGLES = [-0.25, 0, 0.25].flatMap((pitch) => [-0.9, -0.6, -0.3, 0, 0.3, 0.6, 0.9].map((yaw) => [yaw, pitch]));

// pictures of a model's face at each angle, as frames, with their cameras (world: where, and its right, up and ahead)
export async function picturesOf(bound, scene) {
  const f = cageFrame(placedOnHead(restHead(bound))), world = (p) => toWorld(bound, p), centre = world(f.centre);
  const eye = Math.hypot(...world(qrot(f.q, [f.size, 0, 0]).map((v, k) => f.centre[k] + v)).map((v, k) => v - centre[k]));
  const ahead = world(qrot(f.q, [0, 0, f.size]).map((v, k) => f.centre[k] + v)).map((v, k) => (v - centre[k]) / eye);
  const up = world(qrot(f.q, [0, f.size, 0]).map((v, k) => f.centre[k] + v)).map((v, k) => (v - centre[k]) / eye);
  const across = [ahead[1] * up[2] - ahead[2] * up[1], ahead[2] * up[0] - ahead[0] * up[2], ahead[0] * up[1] - ahead[1] * up[0]];
  const far = (1.6 * eye) / Math.tan(FOV / 2);
  toRest(bound);
  const frames = [], cameras = [];
  for (const [yaw, pitch] of ANGLES) {
    const d = [0, 1, 2].map((k) => Math.cos(pitch) * (Math.cos(yaw) * ahead[k] + Math.sin(yaw) * across[k]) + Math.sin(pitch) * up[k]);
    const cam = new (B().FreeCamera)('gnm fit', B().Vector3.FromArray(centre.map((v, k) => v + d[k] * far)), scene);
    Object.assign(cam, { fov: FOV, minZ: far * 0.05, maxZ: far * 4, layerMask: 0x0fffffff, upVector: B().Vector3.FromArray(up) });
    cam.setTarget(B().Vector3.FromArray(centre));
    try {
      const url = await B().Tools.CreateScreenshotUsingRenderTargetAsync(scene.getEngine(), cam, { width: SIZE, height: SIZE });
      frames.push(new VideoFrame(await createImageBitmap(await (await fetch(url)).blob()), { timestamp: 0 }));
      const look = d.map((v) => -v), lift = dot(up, look), upright = unit(up.map((v, k) => v - lift * look[k]));
      cameras.push({ at: centre.map((v, k) => v + d[k] * far), right: cross(upright, look), up: upright, ahead: look });
    } finally { cam.dispose(); }
  }
  return { bound, frames, cameras };
}

// the GNM engine's identity and rest shape for frames (status: told of its progress; hold: identity.js)
export function calibrated(frames, status, hold = 0) {
  const mine = turn.then(() => asked(frames, status, hold)); turn = mine.catch(() => {}); return mine;
}
// (its models are over a gigabyte to load, so they stay up a while for the next, one asked after another)
const KEPT = 180e3; let kept = null, resting = 0, turn = Promise.resolve();
/** the face in each of a film's `frames`, in order, followed from one to the next, its shape not asked: as the capture's contract has a face, or null */
let films = 0; export function facesIn(frames, status) { const cam = `film ${films++}`; const mine = turn.then(async () => { const out = []; for (const [time, frame] of frames.entries()) out.push((await answered({ kind: 'frame', cam, time, frame }, [frame], 'found', status)).found?.face ?? null); return out; }); turn = mine.catch(() => {}); return mine; }
const asked = (frames, status, hold) => answered({ kind: 'calibrate', frames, shape: true, hold }, frames, 'calibrated', status);
function answered(message, sent, answer, status) {
  clearTimeout(resting); const ready = !!kept, worker = (kept ??= new Worker(new URL('../../mocap/gnm/gnm.worker.js', import.meta.url), { type: 'module' })), ask = () => { status?.('GNM looks at the face'); worker.postMessage(message, sent); }, drop = () => { worker.terminate(); if (kept === worker) kept = null; };
  return new Promise((done, fail) => {
    worker.onmessage = ({ data }) => {
      if (data.kind === 'progress') status?.(`Loading GNM: ${data.model} ${Math.round((100 * data.got) / (data.total || 1))}%`);
      else if (data.kind === 'ready') ask();
      else if (data.kind === answer) done(data);
      else if (data.kind === 'error') fail(new Error(data.message));
    };
    worker.onerror = (e) => fail(new Error(e.message || 'GNM stopped'));
    if (ready) ask(); else worker.postMessage({ kind: 'load', task: 'face', model: 'vit_large' });
  }).then((got) => { resting = setTimeout(drop, KEPT); return got; }, (e) => { drop(); throw e; });
}

// The GNM cage of a pictured Character (points, its model's space), for the GNM mesh type `head`, and its inside: GNM's teeth,
// gums and tongue as it fitted them (points, INSIDE's parts one after another), GNM's identity for it and its axes in the
// model's space, and the expression its face rests with (GNM's expression components)
export async function fitGnmCage({ bound, frames, cameras }, head, status) {
  const { rest, placed, landmarks, identity, neutral } = await calibrated(frames, status), mirror = (v) => [-rest[3 * v], rest[3 * v + 1], rest[3 * v + 2]];
  // (GNM's rest head laid by the similarity taking its landmarks onto where each picture's fit set them)
  const pairs = placed.flatMap(({ at, points }) => { const c = cameras[at]; return landmarks.map((v, l) => [mirror(v), seenFrom(c, points.slice(3 * l, 3 * l + 3))]); });
  const lay = similarity(pairs);
  const laid = Array.from(head.vertices, (v) => fromWorld(bound, lay(mirror(v))));
  // (then hugging the skin: the mesh with the most points by the face's)
  const face = Array.from(head.from, (g) => laid[g]), skins = restMeshes(bound).map(({ mesh, rest }) => ({ rest, indices: mesh.getIndices(), by: face.reduce((n, p) => n + hasNear(rest, p, 0.006), 0) })).filter((m) => m.indices?.length);
  const skin = skins.reduce((a, b) => (b.by > a.by ? b : a));
  // (then GNM fitted to the skin itself, its head's identity, turn, size and place, from where the pictures laid it)
  const o = fromWorld(bound, lay([0, 0, 0])), axes = [[-1, 0, 0], [0, 1, 0], [0, 0, 1]].flatMap((d) => fromWorld(bound, lay(d)).map((v, k) => v - o[k]));
  status?.("GNM fits the face's own shape");
  // (its teeth GNM's mean, as no picture shows them)
  for (const k of TEETH) identity[k] = 0;
  const fit = fitToSkin(await gnmShape(), { identity, neutral, axes, origin: o }, Array.from(head.vertices), head.triangles, skin.rest, skin.indices);
  const points = (flat) => Array.from({ length: flat.length / 3 }, (_, i) => [flat[3 * i], flat[3 * i + 1], flat[3 * i + 2]]), fitted = points(fit.ours(Array.from(head.vertices)));
  Object.assign(gnmFitSeen, { laid: fitted, seen: placed.length, pictured: frames.length, misfit: [fit.before, fit.after] });
  // (each jaw's teeth touching the inside of its lip at rest, the tongue going with the lower)
  const cage = hugSkin(fitted, head, skin.rest, skin.indices), [upper, lower, tongue] = INSIDE.map((n) => points(fit.ours(Array.from(head.parts[n].gnm))));
  const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); }, ahead = unit(fit.axes.slice(6, 9)), across = unit(fit.axes.slice(0, 3));
  const facing = normalsOf(skin.rest, skin.indices, meanOf(cage)), by = [upper, lower].map((part) => toLip(part, skin.rest, skin.indices, facing, ahead, across));
  const moved = (part, t) => part.map((q) => q.map((v, k) => v + t * ahead[k])), inside = [...moved(upper, by[0]), ...moved(lower, by[1]), ...moved(tongue, by[1])];
  Object.assign(gnmFitSeen, { seated: by });
  return { cage, inside, identity: fit.identity, axes: fit.axes, neutral };
}
// how far along `ahead` a jaw's teeth go to touch the inside of its lip: the skin facing back at the front of its middle
// tooth, nearest it either way (0 where none is within reach)
function toLip(part, skin, indices, facing, ahead, across, reach = 0.015) {
  const mid = meanOf(part), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], middle = part.filter((q) => Math.abs(dot(q.map((v, k) => v - mid[k]), across)) < 0.004);
  const tip = middle.reduce((a, q) => (dot(q, ahead) > dot(a, ahead) ? q : a), middle[0]); if (!tip) return 0;
  let best = 0, bt = reach;
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [indices[t], indices[t + 1], indices[t + 2]], n = [0, 1, 2].map((k) => facing[3 * a + k] + facing[3 * b + k] + facing[3 * c + k]);
    if (dot(n, ahead) >= 0) continue;
    const hit = along(tip, ahead, [a, b, c].map((v) => [skin[3 * v], skin[3 * v + 1], skin[3 * v + 2]]));
    if (hit !== null && Math.abs(hit) < bt) { bt = Math.abs(hit); best = hit; }
  }
  return best;
}
// where a line from p along d crosses a triangle (its distance along d, either way), or null (Moller-Trumbore)
function along(p, d, [a, b, c]) {
  const e1 = b.map((v, k) => v - a[k]), e2 = c.map((v, k) => v - a[k]), h = cross(d, e2), det = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2];
  if (Math.abs(det) < 1e-14) return null;
  const s = p.map((v, k) => v - a[k]), u = (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]) / det; if (u < 0 || u > 1) return null;
  const q = cross(s, e1), w = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det; if (w < 0 || u + w > 1) return null;
  return (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det;
}
const meanOf = (ps) => [0, 1, 2].map((k) => ps.reduce((a, q) => a + q[k], 0) / ps.length);
// (the last fit's GNM head as fitted, before hugging the skin, how many of its pictures GNM saw a face in, and its misfit
// to the skin before and after fitting the skin, rms m)
export const gnmFitSeen = { laid: null, seen: 0, pictured: 0, misfit: null, seated: null };
// a point in a picture's GNM fit (right-handed: x to its right, y down, z ahead) in the (left-handed) world
const seenFrom = (c, [x, y, z]) => c.at.map((v, k) => v + x * c.right[k] - y * c.up[k] + z * c.ahead[k]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a) => a.map((v) => v / Math.hypot(...a));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
// the similarity taking each pair's first point onto its second
export function similarity(pairs) {
  const mean = (ps) => [0, 1, 2].map((k) => ps.reduce((s, p) => s + p[k], 0) / ps.length), ca = mean(pairs.map((p) => p[0])), cb = mean(pairs.map((p) => p[1]));
  const A = pairs.map(([a]) => a.map((v, k) => v - ca[k])), Bc = pairs.map(([, b]) => b.map((v, k) => v - cb[k])), q = turnBetween(A, Bc);
  const s = A.reduce((t, p, i) => t + qrot(q, p).reduce((u, v, k) => u + v * Bc[i][k], 0), 0) / A.reduce((t, p) => t + p[0] ** 2 + p[1] ** 2 + p[2] ** 2, 0);
  return (p) => qrot(q, p.map((v, k) => v - ca[k])).map((v, k) => s * v + cb[k]);
}
const hasNear = (rest, p, r) => { for (let v = 0; v < rest.length; v += 3) if (Math.abs(rest[v] - p[0]) < r && Math.abs(rest[v + 1] - p[1]) < r && Math.abs(rest[v + 2] - p[2]) < r) return 1; return 0; };
