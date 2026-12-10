// Several cameras around the person, each joint placed from every camera that sees it. A camera is { R, t, f, aspect,
// distortion, principal, offset }: R (rows) and t take a point in the rig's frame to the camera's (x right, y down, z
// ahead, as MediaPipe's world landmarks), f is its focal length in picture heights, distortion its lens's radial [k1, k2],
// principal its picture's centre from the middle (picture heights), offset how much later its frames are stamped than
// the main camera's (s). The rig's frame is its main camera's, so a fused sample reads as that camera's own; with a floor
// it is turned level and placed on it.
import { sub, add, scale, dot, cross, mid, unit } from './solve.js';

export const mulv = (R, v) => R.map((r) => dot(r, v));
export const tmulv = (R, v) => add(add(scale(R[0], v[0]), scale(R[1], v[1])), scale(R[2], v[2]));
export const mulm = (A, B) => A.map((r) => tmulv(B, r));
export const transpose = (R) => [0, 1, 2].map((c) => R.map((r) => r[c]));
// a symmetric 3x3 system solved, null when it has no single answer
export function solve3(M, b) {
  const inv = [cross(M[1], M[2]), cross(M[2], M[0]), cross(M[0], M[1])], det = dot(M[0], inv[0]);
  return Math.abs(det) > 1e-12 ? mulv(inv, b).map((v) => v / det) : null;
}
// the turn by a rotation vector (its axis, its length the angle) as a matrix
export function rotation(w) {
  const a = Math.hypot(...w); if (a < 1e-12) return [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const [x, y, z] = scale(w, 1 / a), c = Math.cos(a), s = Math.sin(a), k = 1 - c;
  return [[c + x * x * k, x * y * k - z * s, x * z * k + y * s], [y * x * k + z * s, c + y * y * k, y * z * k - x * s], [z * x * k - y * s, z * y * k + x * s, c + z * z * k]];
}

// a picture point (0 to 1 across and down) from the picture's middle, in picture heights
export const fromCentre = (cam, [x, y]) => [(x - 0.5) * cam.aspect, y - 0.5];
const NONE = [0, 0];
// a ray's way [x / z, y / z] as the lens bends it into the picture, in picture heights from the middle
function lensed(cam, [x, y]) {
  const [k1, k2] = cam.distortion ?? NONE, [px, py] = cam.principal ?? NONE, r2 = x * x + y * y, d = cam.f * (1 + k1 * r2 + k2 * r2 * r2);
  return [d * x + px, d * y + py];
}
// the ray's way [x / z, y / z] a picture point is lensed from (fixed-point iteration)
export function straightened(cam, at) {
  const [k1, k2] = cam.distortion ?? NONE, [px, py] = cam.principal ?? NONE, [u, w] = fromCentre(cam, at), xd = (u - px) / cam.f, yd = (w - py) / cam.f;
  let x = xd, y = yd;
  for (let k = 0; k < 6; k++) { const r2 = x * x + y * y, d = 1 + k1 * r2 + k2 * r2 * r2; x = xd / d; y = yd / d; }
  return [x, y];
}
// where a point in the rig lies in the camera's picture, in picture heights from its middle; null behind it
export function projected(cam, X) {
  const c = add(mulv(cam.R, X), cam.t);
  return c[2] > 1e-6 ? lensed(cam, [c[0] / c[2], c[1] / c[2]]) : null;
}
export const picturePoint = (cam, X) => { const p = projected(cam, X); return p && [p[0] / cam.aspect + 0.5, p[1] + 0.5]; };
export const centreOf = (cam) => scale(tmulv(cam.R, cam.t), -1);
// how far a view's point is from where X falls in its picture, in picture heights
export const missOf = ({ cam, at }, X) => { const p = projected(cam, X), o = fromCentre(cam, at); return p ? Math.hypot(p[0] - o[0], p[1] - o[1]) : Infinity; };

// a view's ray: from its camera's centre C the way d its point lies
export const rayOf = ({ cam, at }) => ({ C: centreOf(cam), d: unit(tmulv(cam.R, [...straightened(cam, at), 1])) });
const onRay = (view, X) => { const { C, d } = rayOf(view); return add(C, scale(d, dot(sub(X, C), d))); };
// the point nearest every view's ray, each weighted by how sure its view is
function nearestToRays(views) {
  const A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
  for (const v of views) {
    const { C, d } = rayOf(v);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) { const m = v.w * ((r === c) - d[r] * d[c]); A[r][c] += m; b[r] += m * C[c]; }
  }
  return solve3(A, b);
}
// the point moved to where it best fits every view's picture (Gauss-Newton on the weighted misses), kept before every camera
export function refined(X, views, steps = 3) {
  const ways = views.map((v) => straightened(v.cam, v.at));
  for (let k = 0; k < steps; k++) {
    const H = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], g = [0, 0, 0];
    for (const [n, v] of views.entries()) {
      const c = add(mulv(v.cam.R, X), v.cam.t); if (c[2] <= 1e-6) continue;
      const f = v.cam.f / c[2], r = [f * c[0] - v.cam.f * ways[n][0], f * c[1] - v.cam.f * ways[n][1]];
      const J = [tmulv(v.cam.R, [f, 0, -f * c[0] / c[2]]), tmulv(v.cam.R, [0, f, -f * c[1] / c[2]])];
      for (let a = 0; a < 2; a++) for (let i = 0; i < 3; i++) { g[i] += v.w * J[a][i] * r[a]; for (let j = 0; j < 3; j++) H[i][j] += v.w * J[a][i] * J[a][j]; }
    }
    const step = solve3(H, g), next = step && sub(X, step);
    if (!next || views.some((v) => dot(v.cam.R[2], next) + v.cam.t[2] <= 0.1)) break;
    X = next;
  }
  return X;
}
// how far views may miss a joint (picture heights) before the worst is left out, or two that disagree give it up
export const OUTLIER = 0.04;
// a joint from its views ({ cam, at: picture point, w: how sure }): { X, error, views: those that agree } or null where
// fewer than two agree
export function triangulate(views, outlier = OUTLIER) {
  if (views.length < 2) return null;
  const near = nearestToRays(views); if (!near) return null;
  const X = refined(near, views), misses = views.map((v) => missOf(v, X)), worst = misses.indexOf(Math.max(...misses));
  if (misses[worst] > outlier) return views.length > 2 ? triangulate(views.filter((_, k) => k !== worst), outlier) : null;
  return { X, views, error: Math.sqrt(misses.reduce((s, m) => s + m * m, 0) / misses.length) };
}

// A camera's samples ({ time: s, body, face }, by time) around a moment: the two either side, `k` of the way from the
// first to the second where they are within GAP s, and the one before and after them
const GAP = 0.25, NEAR = 0.03;
export const FACE = 1000;
export function around(list, t) {
  let lo = 0, hi = list.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (list[m].time <= t) lo = m + 1; else hi = m; }
  const a = list[lo - 1], b = list[lo];
  return { before: list[lo - 2], a, b, after: list[lo + 1], t, k: a && b && b.time - a.time < GAP ? (t - a.time) / (b.time - a.time) : null };
}
// a sample's point ([at, seen]: a body joint by its index, a face mesh point by FACE + its index), null where it has none
export const pointIn = (s, key) => (key < FACE ? s?.body && seesJoint(s.body, key) && [s.body.image[key], s.body.seen[key]] : s?.face?.image[key - FACE] && [s.face.image[key - FACE], 1]) || null;
const lerp = (x, y, k) => x + (y - x) * k;
// a point between p1 and p2, k of the way, on the centripetal Catmull-Rom curve through p0 to p3 (knots spaced by the
// square root of each step, so a fast swing is neither cut short nor overshot)
function curved(p0, p1, p2, p3, k) {
  const step = (x, y) => Math.max(1e-6, Math.sqrt(Math.hypot(...x.map((v, c) => v - y[c])))), t1 = step(p0, p1), t2 = t1 + step(p1, p2), t3 = t2 + step(p2, p3), u = t1 + k * (t2 - t1);
  const at = (x, y, ta, tb) => x.map((v, c) => ((tb - u) * v + (u - ta) * y[c]) / (tb - ta));
  const a1 = at(p0, p1, 0, t1), a2 = at(p1, p2, t1, t2), a3 = at(p2, p3, t2, t3), b1 = at(a1, a2, 0, t2), b2 = at(a2, a3, t1, t3);
  return at(b1, b2, t1, t2);
}
// the sample at a moment, its body read between the samples either side on the curve through them and the two around
// them (unless `linear`); one of those not yet come, or too far off, stands mirrored through its neighbour, as the
// newest sample is mostly the one after the moment. A moment past the newest sample is carried to along that curve,
// up to REACH s, its body's trust falling from 1 to 0 by then. Null where none is near
const REACH = 0.15;
export function sampleAround({ before, a, b, after, t, k }, linear = false) {
  if (!b && a?.body && before?.body && t > a.time && t - a.time < REACH && a.time - before.time < GAP) {
    const carried = sampleAround({ before: undefined, a: before, b: a, after: undefined, t, k: (t - before.time) / (a.time - before.time) }, linear);
    return { ...carried, body: { ...carried.body, seen: carried.body.seen.map((v) => Math.min(1, Math.max(0, v))), trust: 1 - (t - a.time) / REACH } };
  }
  if (k === null || !a.body || !b.body) return [a, b].filter((s) => s && Math.abs(s.time - t) < NEAR).sort((x, y) => Math.abs(x.time - t) - Math.abs(y.time - t))[0] ?? null;
  const near = (x, y, key) => x?.body?.[key] && Math.abs(x.time - y.time) < GAP;
  const mirrored = (p, q) => p.map((v, c) => 2 * v - q[c]);
  const mix = (key) => a.body[key].map((p, j) => {
    const q = b.body[key][j];
    if (linear) return p.map((v, c) => lerp(v, q[c], k));
    return curved(near(before, a, key) ? before.body[key][j] : mirrored(p, q), p, q, near(after, b, key) ? after.body[key][j] : mirrored(q, p), k);
  });
  return { ...a, time: t, body: { ...(a.body.world && b.body.world && { world: mix('world') }), image: mix('image'), seen: a.body.seen.map((v, j) => lerp(v, b.body.seen[j], k)) } };
}

// the turn taking the main camera's axes to level ones (y down along the floor's up, z its way ahead flattened)
export function levelOf(up) {
  const y = scale(up, -1), z = unit(sub([0, 0, 1], scale(y, y[2])));
  return [cross(y, z), y, z];
}

// the least visibility a view's landmark counts at
const SEEN = 0.5;
export const inPicture = ([x, y]) => x > -0.05 && x < 1.05 && y > -0.05 && y < 1.05;
export const seesJoint = (body, j) => body.seen[j] >= SEEN && inPicture(body.image[j]);
// each Pose Landmarker point's anchor, placed first: a joint one view sees hangs from it as that view has it (-1 the hips' middle)
const PARENT = [11, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -1, -1, 11, 12, 13, 14, 15, 16, 15, 16, 15, 16, -1, -1, 23, 24, 25, 26, 27, 28, 27, 28];
const ORDER = [23, 24, 11, 12, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 25, 26, 27, 28, 29, 30, 31, 32];
// (m: how far two views may place a joint from where one view's own 3D body has it, as two views can agree on a
// wrong point along the line between them)
const FAR = 0.25;
const HIPS = [23, 24], TORSO = [23, 24, 11, 12];
const distance = (a, b) => Math.hypot(...sub(a, b));
const closest = (list, X) => list.reduce((a, Y) => (a && distance(a, X) <= distance(Y, X) ? a : Y), null);

// The main camera's sample with its body placed from every camera's: each joint two or more views see is triangulated;
// one that only one view sees (or two that disagree) lies on that view's ray, at the depth its own 3D body gives from
// the joint's anchor. `samples` are the rig's cameras' at one moment (the main camera's first, null where a camera has
// none); a sample alone, or one with no hip or shoulder two views see, is the main camera's as it was. A view's body may
// have no 3D (an engine that finds points in the picture only): its points help place the joints, the depth comes from
// the views that have it. Hands are placed from every view that found them (fusedHands). The body keeps
// MediaPipe's world form (hips' middle at 0, the main camera's axes, m), its picture points where the joints fall in the
// main camera's picture. With the rig's floor the body and hands are turned level, and `ground` is the hips' place in
// those axes, y the height above the floor (up negative, as y is down).
export function fuse(samples, rig) {
  const [main] = samples;
  const views = samples.map((s, k) => s?.body && { cam: rig.cameras[k], body: s.body }).filter(Boolean);
  if (!main?.body || views.length < 2) return main;
  const viewsOf = (j) => views.filter((v) => seesJoint(v.body, j)).map((v) => ({ cam: v.cam, at: v.body.image[j], w: v.body.seen[j] * (v.body.trust ?? 1) }));
  const found = Object.fromEntries(ORDER.map((j) => [j, triangulate(viewsOf(j))?.X]).filter(([, X]) => X)), torso = TORSO.filter((j) => found[j]);
  if (!torso.length) return main;
  // (joint j from its anchor k as the view surest of j has it, in the rig's axes; a joint no two views agree on, or one
  // they place FAR from there, on the ray nearest where that puts it)
  const deep = views.filter((v) => v.body.world), best = (j) => deep.reduce((a, v) => (v.body.seen[j] > a.body.seen[j] ? v : a));
  const offset = (j, k) => { const { cam, body } = best(j); return tmulv(cam.R, sub(body.world[j], k < 0 ? mid(body.world[23], body.world[24]) : body.world[k])); };
  const placedAt = (j, guess) => (found[j] && distance(found[j], guess) < FAR ? found[j] : closest(viewsOf(j).map((v) => onRay(v, guess)), guess) ?? guess);
  const near = scale(torso.map((j) => sub(found[j], offset(j, -1))).reduce(add), 1 / torso.length), hips = mid(...HIPS.map((j) => placedAt(j, add(near, offset(j, -1)))));
  const world = [], seen = [], image = [];
  for (const j of ORDER) {
    const p = PARENT[j], X = placedAt(j, add(add(hips, p < 0 ? [0, 0, 0] : world[p]), offset(j, p))), shown = picturePoint(rig.cameras[0], X);
    world[j] = sub(X, hips); seen[j] = best(j).body.seen[j];
    image[j] = shown ? [...shown, main.body.image[j][2]] : main.body.image[j];
  }
  // (`room`: the joints where they lie among the cameras, in the rig's axes, as the Room view draws them)
  const hands = fusedHands(samples, rig) ?? main.hands, fused = { ...main, body: { ...main.body, world, image, seen }, ...(hands && { hands }), views: views.length, room: world.map((p) => p && add(p, hips)) };
  if (!rig.floor) return fused;
  const L = levelOf(rig.floor.up), level = (list) => list.map((p) => [...mulv(L, p), ...p.slice(3)]), ground = mulv(L, hips);
  ground[1] = -dot(rig.floor.up, hips) - rig.floor.height;
  return { ...fused, body: { ...fused.body, world: level(world) }, ...(hands && { hands: hands.map((h) => (h.world ? { ...h, world: level(h.world) } : h)) }), ground };
}

// the rig seen from its camera k: that camera at the rig's origin, the others placed from it
export function rebase(rig, k) {
  const { R: Rk, t: tk, offset = 0 } = rig.cameras[k], back = transpose(Rk), floor = rig.floor;
  const cameras = rig.cameras.map((c) => { const R = mulm(c.R, back); return { ...c, R, t: sub(c.t, mulv(R, tk)), offset: (c.offset ?? 0) - offset }; });
  return { ...rig, cameras, ...(floor && { floor: { up: mulv(Rk, floor.up), height: floor.height + dot(floor.up, centreOf(rig.cameras[k])) } }) };
}

// how far a view may miss a hand's point, as a share of the hand's size in its picture (a fixed tolerance would let a
// small hand's wrong points through)
const HAND_MISS = 0.25, WRIST = { Left: 15, Right: 16 };
const extent = (points) => Math.max(...[0, 1].map((c) => Math.max(...points.map((p) => p[c])) - Math.min(...points.map((p) => p[c]))));
// which of the person's hands a view's hand is: the body's wrist nearest it in the picture, else its label
function sideOf(hand, body) {
  const far = (s) => (body && body.seen[WRIST[s]] >= SEEN ? Math.hypot(...[0, 1].map((c) => body.image[WRIST[s]][c] - hand.image[0][c])) : Infinity);
  return far('Left') === far('Right') ? hand.label : far('Left') < far('Right') ? 'Left' : 'Right';
}
// the hands every view found, each point triangulated (with what each view is sure of it, where its engine says), as
// MediaPipe's: `world` about the hand's middle in the main camera's axes (m), `image` where it falls in the main
// camera's picture; a point too few views agree on lies on the surest view's ray, at the hand's
// depth. Null where no hand is seen by two views
export function fusedHands(samples, rig) {
  const hands = [];
  for (const side of ['Left', 'Right']) {
    const views = samples.map((s, k) => ({ cam: rig.cameras[k], hand: s?.hands?.find((h) => sideOf(h, s.body) === side) })).filter((v) => v.cam && v.hand);
    if (views.length < 2) continue;
    const viewsOf = (j) => views.filter((v) => (v.hand.seen?.[j] ?? 1) >= 0.3 && inPicture(v.hand.image[j])).map((v) => ({ cam: v.cam, at: v.hand.image[j], w: v.hand.seen?.[j] ?? 1, size: extent(v.hand.image) }));
    const X = views[0].hand.image.map((_, j) => { const list = viewsOf(j); return list.length > 1 ? triangulate(list, HAND_MISS * Math.min(...list.map((v) => v.size)))?.X : null; });
    const placed = X.filter(Boolean);
    if (placed.length < X.length / 2) continue;
    const middle = scale(placed.reduce(add), 1 / placed.length), surest = views.reduce((a, v) => (sure(v) > sure(a) ? v : a));
    const points = X.map((p, j) => p ?? onRay({ cam: surest.cam, at: surest.hand.image[j] }, middle));
    hands.push({ label: side, score: Math.max(...views.map((v) => v.hand.score ?? 1)), world: points.map((p) => sub(p, middle)), image: points.map((p) => [...(picturePoint(rig.cameras[0], p) ?? [0.5, 0.5]), 0]), views: views.length });
  }
  return hands.length ? hands : null;
}
const sure = (v) => (v.hand.seen ? v.hand.seen.reduce((a, b) => a + b, 0) / v.hand.seen.length : v.hand.score ?? 1);
