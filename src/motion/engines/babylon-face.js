// A bound model's face played by its face cage (clips/face-cage.js): its meshes read in rest pose in the model's own space
// (the cage's), each bound to the cage, and moved each frame by the face's offsets before skinning. A cage is fitted by
// MediaPipe's Face Landmarker on a picture of the face in rest pose, taken square on with an orthographic camera, each
// point found on the skin under it; or placed from the head's bones where no face is found. A cage is kept in the model's
// own space (under the loader's root, glTF's axes: x to the model's left, y up, z ahead), the canonical face's axes.
import { CANONICAL, FACE_POINTS, MEDIAPIPE, bindCage, cageFrame, deformCage, linearBetween, normalsFollowing, placed, smoothCorners } from '../../clips/face-cage.js';
import { gnmExpressions, jawSides, movesOf } from '../../clips/gnm-face.js';
import { GNM } from '../../clips/gnm-head.js';
import { lidsOf, turnLids } from '../../clips/lids.js';

const B = () => globalThis.BABYLON;
const skeletonsOf = (meshes) => [...new Set(meshes.map((m) => m.skeleton).filter(Boolean))];

// the model set in its rest pose, its bones' matrices made again (the next frame poses it as it plays)
export function toRest(bound) {
  const { meshes } = bound.model;
  meshes[0].computeWorldMatrix(true);
  for (const s of skeletonsOf(meshes)) {
    s.returnToRest();
    for (const b of s.bones) b.getTransformNode()?.computeWorldMatrix(true);
    s.prepare(true);
  }
}
// a world point in the model's space, and back
const rootInverse = (bound) => bound.model.meshes[0].computeWorldMatrix(true).clone().invert();
// a cage point in the world, and a world point as a cage point
export const toWorld = (bound, p) => B().Vector3.TransformCoordinates(B().Vector3.FromArray(p), bound.model.meshes[0].getWorldMatrix()).asArray();
export const fromWorld = (bound, p) => B().Vector3.TransformCoordinates(B().Vector3.FromArray(p), rootInverse(bound)).asArray();

// each mesh with geometry: its geometry's positions and where they lie in rest pose in the model's space
export function restMeshes(bound) {
  toRest(bound);
  const into = rootInverse(bound), v = new (B().Vector3)();
  return bound.model.meshes.filter((m) => m.getTotalVertices?.() > 0 && m.isVerticesDataPresent('position')).map((mesh) => {
    const geom = Float32Array.from(mesh.getVerticesData('position')), skinned = mesh.getPositionData(true, false) ?? geom, M = mesh.computeWorldMatrix(true).multiply(into), rest = new Float32Array(geom.length);
    for (let i = 0; i < geom.length; i += 3) { B().Vector3.TransformCoordinatesFromFloatsToRef(skinned[i], skinned[i + 1], skinned[i + 2], M, v); rest[i] = v.x; rest[i + 1] = v.y; rest[i + 2] = v.z; }
    return { mesh, geom, rest };
  });
}

// The rest pose's head in the model's space: the Head bone's place, the way the face looks (square to the
// hips) and the model's height, for a first cage and the fitting camera
export function restHead(bound) {
  toRest(bound);
  const at = (name) => { const n = bound.nodeOf(name); return n && fromWorld(bound, n.getAbsolutePosition().asArray()); };
  // (x to the left, so ahead is left × up)
  const head = at('Head'), l = at('LeftHip'), r = at('RightHip'), across = l && r ? [l[0] - r[0], l[2] - r[2]] : [1, 0], n = Math.hypot(...across) || 1;
  return head && { head, forward: [-across[1] / n, 0, across[0] / n], height: head[1] };
}
// the canonical face set on the rest head: its eyes a little ahead of the head bone, sized to an adult's for the height
export function placedOnHead({ head, forward, height }) {
  const size = 0.09 * height / 1.6, yaw = Math.atan2(forward[0], forward[2]);
  return placed({ q: [Math.cos(yaw / 2), 0, Math.sin(yaw / 2), 0], size, centre: [head[0] + forward[0] * size * 0.9, head[1] + size * 0.6, head[2] + forward[2] * size * 0.9] });
}

// (a skin's eyeballs lit as their lids let them be, 1 as modelled)
function shadeEyes(m, shade) {
  const colours = (m.colours ??= new Float32Array((m.geom.length / 3) * 4).fill(1));
  for (let v = 0; v < colours.length / 4; v++) colours.fill(shade?.[v] ?? 1, 4 * v, 4 * v + 3);
  if (m.mesh.isVerticesDataPresent('color')) m.mesh.updateVerticesData('color', colours); else m.mesh.setVerticesData('color', colours, true);
}
// The face cage played on a bound model: bind(cage, reach) binds its meshes (again after an edit), play(offsets) moves
// them (null: back as modelled); cage points in the model's space, canonical axes
export function faceRig(bound) {
  let meshes = null, cage = null, frame = null, played = false, type = MEDIAPIPE, moves = null, carried = null, lids = [];
  // (a cage of a mesh type: MediaPipe's, else GNM's)
  function bind(next, reach = 0.3, mesh = MEDIAPIPE) {
    cage = next; type = mesh; frame = cageFrame(cage, mesh); meshes ??= restMeshes(bound);
    if (mesh !== MEDIAPIPE) jawSides(mesh);
    moves = new Float32Array(mesh.canonical.length * 3); carried = new Float32Array(moves.length);
    for (const m of meshes) {
      const indices = m.mesh.metadata?.ownIndices ?? m.mesh.getIndices();
      m.binding = bindCage(cage, m.rest, reach, m.binding, mesh, indices); m.into = m.binding.verts.length > 3 ? linearBetween(m.binding.verts, m.rest, m.geom) : null;
      if (m.binding.verts.length && !m.out) { m.out = Float32Array.from(m.geom); m.mesh.setVerticesData('position', m.out, true); }
      const normals = (m.normals ??= m.mesh.getVerticesData('normal')?.slice());
      if (m.binding.verts.length && normals) { m.facing = Float32Array.from(normals); m.turnNormals = normalsFollowing(m.geom, indices, normals, m.binding.verts); m.mesh.setVerticesData('normal', m.facing, true); }
    }
    lids = lidsOf(cage, mesh, meshes.filter((m) => m.out && m.into));
  }
  // A face played: MediaPipe's points (offsets) or GNM's ({ expression }), with its GNM components (gnm-face.js): GNM's cage
  // moved whole by them, MediaPipe's by its own points, else by GNM's moves under them; and how shut each eye is (lids.js)
  function play(offsets, components = null, shut = null, gaze = null) {
    if (!cage || (!offsets && !played)) return;
    const x = gnmExpressions(), under = type === MEDIAPIPE ? GNM && Int32Array.from({ length: FACE_POINTS }, (_, i) => GNM.vertices[GNM.from[i]]) : type.vertices;
    const face = !offsets ? null : type === MEDIAPIPE && !offsets.expression ? offsets : components && x && under ? movesOf(x, components, under, carried) : undefined;
    if (face === undefined) return;
    for (const m of meshes) {
      if (!m.out || !m.into) continue;
      if (face) { deformCage(m.binding, frame, face, m.geom, m.out, m.into, moves, type); rig.touch?.(m, face); smoothCorners(m.binding, m.geom, m.out); const l = lids.find((x) => x.mesh === m); if (l) turnLids(l, shut, m.out, face, gaze); if (l?.shade) shadeEyes(m, l.shade); } else { m.out.set(m.geom); if (m.colours) shadeEyes(m, null); }
      m.mesh.updateVerticesData('position', m.out);
      if (m.turnNormals) m.mesh.updateVerticesData('normal', face ? m.turnNormals(m.out, m.facing) : m.normals);
    }
    for (const follow of rig.after) follow();
    played = !!offsets;
  }
  // (kept on the model, for the geometry that follows its skin; `touch` (mesh, moves) keeps its skin off what it sets;
  // `after` follow the skin as played)
  const rig = { bind, play, touch: null, after: new Set(), get meshes() { return meshes; }, get lids() { return lids; }, get cage() { return cage; }, get frame() { return frame; }, get mesh() { return type; }, get playing() { return played; }, bound: () => meshes?.reduce((a, m) => a + m.binding.verts.length, 0) ?? 0 };
  return (bound.faceRig = rig);
}

// ---- fitting: the face pictured square on in rest pose, MediaPipe's points found on it, then on the skin
const SIZE = 512;
// the Face Landmarker on one picture, in a worker of its own: { image: [x, y, z] a point } or null
async function landmarks(canvas) {
  const worker = new Worker(new URL('../../mocap/landmarker.worker.js', import.meta.url), { type: 'module' });
  try {
    const heard = (kind) => new Promise((done, fail) => { worker.onmessage = ({ data }) => (data.kind === 'error' ? fail(new Error(data.message)) : data.kind === kind || data.kind === 'skipped' ? done(data) : null); });
    const ready = heard('ready'); worker.postMessage({ kind: 'load', task: 'face' }); await ready;
    const found = heard('found'), frame = new VideoFrame(canvas, { timestamp: 0 }); worker.postMessage({ kind: 'frame', frame, time: 0 }, [frame]);
    return (await found).found?.face ?? null;
  } finally { worker.terminate(); }
}
// the nearest hit along a ray (origin o, unit direction d) on the rest skin within `box`, or null (Möller–Trumbore)
function hitOn(meshes, o, d) {
  let best = Infinity, on = null;
  for (const m of meshes) for (let t = 0, { rest, tris } = m; t < tris.length; t += 3) {
    const a = 3 * tris[t], b = 3 * tris[t + 1], c = 3 * tris[t + 2];
    const e1 = [rest[b] - rest[a], rest[b + 1] - rest[a + 1], rest[b + 2] - rest[a + 2]], e2 = [rest[c] - rest[a], rest[c + 1] - rest[a + 1], rest[c + 2] - rest[a + 2]];
    const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]], det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
    if (Math.abs(det) < 1e-12) continue;
    const s = [o[0] - rest[a], o[1] - rest[a + 1], o[2] - rest[a + 2]], u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) / det; if (u < 0 || u > 1) continue;
    const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]], v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det; if (v < 0 || u + v > 1) continue;
    const k = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det; if (k > 0 && k < best) { best = k; on = m; }
  }
  return on && { depth: best, on };
}
// the rest skin's triangles within `r` of a point, per mesh
function trianglesNear(meshes, c, r) {
  return meshes.map(({ mesh, rest }) => {
    const idx = mesh.getIndices() ?? [], tris = [], near = (i) => Math.abs(rest[3 * i] - c[0]) < r && Math.abs(rest[3 * i + 1] - c[1]) < r && Math.abs(rest[3 * i + 2] - c[2]) < r;
    for (let t = 0; t < idx.length; t += 3) if (near(idx[t]) || near(idx[t + 1]) || near(idx[t + 2])) tris.push(idx[t], idx[t + 1], idx[t + 2]);
    return { rest, tris };
  });
}

// the nearest point to `p` on a mesh's triangles ({ rest, tris }), or `p` with none
function onSkin(mesh, p) {
  if (!mesh) return p;
  const { rest, tris } = mesh, at = (i) => [rest[3 * i], rest[3 * i + 1], rest[3 * i + 2]];
  let best = p, far = Infinity;
  for (let t = 0; t < tris.length; t += 3) {
    const q = nearestOnTriangle(p, at(tris[t]), at(tris[t + 1]), at(tris[t + 2])), d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2;
    if (d < far) { far = d; best = q; }
  }
  return best;
}
// the nearest point to p on triangle abc (Ericson, Real-Time Collision Detection 5.1.5)
function nearestOnTriangle(p, a, b, c) {
  const sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]], dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2], along = (o, u, k) => o.map((v, i) => v + u[i] * k);
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return along(a, ab, d1 / (d1 - d3));
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return along(a, ac, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return along(b, sub(c, b), (d4 - d3) / (d4 - d3 + d5 - d6));
  const den = 1 / (va + vb + vc);
  return along(along(a, ab, vb * den), ac, vc * den);
}

// (the last picture a fit looked at, to see what the Landmarker saw)
export const fitPicture = { url: '' };
// A cage fitted to a bound model's face: { cage, found } (found false: placed from the head, the Landmarker saw no face)
export async function fitCage(bound, scene) {
  const head = restHead(bound); if (!head) throw new Error('its model has no Head bone to find its face by');
  const guess = placedOnHead(head), g = cageFrame(guess), half = g.size * 1.6, f = head.forward;
  // (the face's left is up × ahead, its picture's right as a camera facing it sees it)
  const centre = g.centre, left = [f[2], 0, -f[0]], up = [0, 1, 0], world = (p) => toWorld(bound, p);
  // (an orthographic camera square on to the face, `half` m each way, the skin in rest pose)
  const BB = B(), eye = world(centre.map((v, k) => v + f[k] * 1)), cam = new BB.FreeCamera('face fit', BB.Vector3.FromArray(eye), scene);
  Object.assign(cam, { mode: BB.Camera.ORTHOGRAPHIC_CAMERA, orthoLeft: -half, orthoRight: half, orthoTop: half, orthoBottom: -half, minZ: 0.01, maxZ: 3, layerMask: 0x0fffffff });
  cam.setTarget(BB.Vector3.FromArray(world(centre)));
  toRest(bound);
  let url;
  try { url = await BB.Tools.CreateScreenshotUsingRenderTargetAsync(scene.getEngine(), cam, { width: SIZE, height: SIZE }); } finally { cam.dispose(); }
  fitPicture.url = url;
  const img = await createImageBitmap(await (await fetch(url)).blob()), canvas = new OffscreenCanvas(SIZE, SIZE); canvas.getContext('2d').drawImage(img, 0, 0);
  const seen = await landmarks(canvas);
  fitPicture.points = seen?.image ?? null;
  if (!seen) return { cage: guess, found: false };
  // (the picture's right is the face's left; z in the picture's width, toward the camera negative)
  const facing = (x, y) => centre.map((c, k) => c + left[k] * (x - 0.5) * 2 * half + up[k] * (0.5 - y) * 2 * half);
  const meshes = trianglesNear(restMeshes(bound), centre, half * 1.5), back = f.map((v) => -v), points = seen.image.slice(0, FACE_POINTS);
  const ray = ([x, y], on) => hitOn(on, facing(x, y).map((v, k) => v + f[k]), back);
  // (the skin is the mesh most points land on; rays then pass through hair or anything else before it)
  const counts = new Map(); for (const h of points.map((p) => ray(p, meshes))) if (h) counts.set(h.on, (counts.get(h.on) ?? 0) + 1);
  const skin = [...counts].sort((a, b) => b[1] - a[1]).map(([m]) => m).slice(0, 1);
  const depth = points.map((p) => { const h = ray(p, skin); return h ? 1 - h.depth : null; });
  // (the Landmarker's own depths, smooth, carried onto the skin: each point takes its skin depth where its ray lands near
  // where the Landmarker thought, else its thought depth corrected by its nearest landed points' corrections)
  const thought = points.map(([, , z]) => -z * 2 * half), miss = thought.map((t, i) => (depth[i] == null ? null : depth[i] - t));
  const shift = miss.filter((v) => v != null).sort((a, b) => a - b)[miss.filter((v) => v != null).length >> 1] ?? 0;
  const landed = points.map((_, i) => i).filter((i) => miss[i] != null && Math.abs(miss[i] - shift) < g.size * 0.15);
  const correction = (i) => {
    if (landed.includes(i)) return miss[i];
    const near = landed.map((j) => [j, Math.hypot(points[j][0] - points[i][0], points[j][1] - points[i][1])]).sort((a, b) => a[1] - b[1]).slice(0, 6);
    const w = near.map(([, d]) => 1 / (d * d + 1e-6)), sum = w.reduce((a, v) => a + v, 0);
    return sum ? near.reduce((a, [j], k) => a + w[k] * miss[j], 0) / sum : shift;
  };
  // (and each then set on the skin's nearest point, as the face's edge seen square on may lie beside it)
  const cage = points.map(([x, y], i) => onSkin(skin[0], facing(x, y).map((v, k) => v + f[k] * (thought[i] + correction(i)))));
  return { cage, found: true };
}
export { CANONICAL };
