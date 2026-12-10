// A fixed level as plain data and the World (contracts.js) answered from it exactly, in the game API's axes (left-handed view axes):
// flat ground tagged ground and boxes standing on it ({ name, x, z, width, depth, height, yaw, tags }). Its behaviours are
// decisions the app's World made (a sweep is five rays, a box stands on the ground with no bottom; README.md), so it is the
// reference every engine's World is compared with; it runs in any JS host.
import { least, WIDTH } from '../../src/motion/least.js';
const CLEAR = 0.3, SAMPLE = 0.1, RESTING = 0.05, SIZE = 200, TIE = 1e-5, HIGH = 1000;
const held = (v) => Math.round(v * 1e5) / 1e5, heldUp = ([x, y, z]) => [x, held(y), z], heldAll = (a) => a.map(held);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const along = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// a box turned `yaw` about y: centre, unit axes (rows), half sizes
const yawBox = (centre, yaw, size) => ({ centre, axes: [[Math.cos(yaw), 0, -Math.sin(yaw)], [0, 1, 0], [Math.sin(yaw), 0, Math.cos(yaw)]], half: size.map((s) => s / 2) });
const boxOf = ({ x, z, width, depth, height, yaw = 0 }) => yawBox([x, height / 2, z], yaw, [width, height, depth]);
const local = (b, p) => { const d = [p[0] - b.centre[0], p[1] - b.centre[1], p[2] - b.centre[2]]; return b.axes.map((a) => dot(a, d)); };
const world = (b, l) => [0, 1, 2].map((i) => l[0] * b.axes[0][i] + l[1] * b.axes[1][i] + l[2] * b.axes[2][i]);
const nearestOn = (b, p) => { const c = local(b, p).map((v, k) => Math.max(-b.half[k], Math.min(b.half[k], v))); return world(b, c).map((v, i) => v + b.centre[i]); };
// a box standing on the ground: open below
function standingDistance(b, p) {
  const [u, v, w] = local(b, p), o = [Math.abs(u) - b.half[0], v - b.half[1], Math.abs(w) - b.half[2]];
  return Math.hypot(...o.map((x) => Math.max(x, 0))) + Math.min(Math.max(...o), 0);
}
function standingNormal(b, p) {
  const [u, v, w] = local(b, p), out = [Math.abs(u) - b.half[0], v - b.half[1], Math.abs(w) - b.half[2]];
  const most = Math.max(...out), g = most < 0 ? out.map((o) => +(o > most - WIDTH)) : out.map((o) => Math.max(o, 0)), l = [g[0] * Math.sign(u), g[1], g[2] * Math.sign(w)], n = Math.hypot(...l) || 1;
  return world(b, l).map((x) => x / n);
}
// a ray's first meeting with a box's faces, two-sided: entering it, else leaving it from inside
function boxHit(b, from, dir, far) {
  const o = local(b, from), d = b.axes.map((a) => dot(a, dir));
  let t0 = -Infinity, t1 = Infinity, enter = -1, leave = -1;
  for (let k = 0; k < 3; k++) {
    if (Math.abs(d[k]) < 1e-12) { if (Math.abs(o[k]) > b.half[k]) return null; continue; }
    const a = (-b.half[k] - o[k]) / d[k], c = (b.half[k] - o[k]) / d[k];
    if (Math.min(a, c) > t0) { t0 = Math.min(a, c); enter = k; }
    if (Math.max(a, c) < t1) { t1 = Math.max(a, c); leave = k; }
  }
  if (t0 > t1 || t1 < 0) return null;
  const [t, k, sign] = t0 >= 0 ? [t0, enter, -Math.sign(d[enter])] : [t1, leave, Math.sign(d[leave])];
  if (t > far) return null;
  const n = [0, 0, 0]; n[k] = sign;
  return { distance: t, normal: world(b, n) };
}

// a box's turn as an item's: its yaw, and its pitch where its up is tipped
function turnOf({ axes: [x, up] }) {
  const flat = Math.hypot(up[0], up[2]);
  return flat > 0.02 ? { yaw: Math.atan2(up[0], up[2]), pitch: Math.atan2(flat, up[1]) } : { yaw: Math.atan2(-x[2], x[0]), pitch: 0 };
}
// a turn [w, x, y, z] applied to a point
const turned = ([w, x, y, z], v) => { const q = [x, y, z], t = cross(q, v).map((c) => 2 * c), u = cross(q, t); return [0, 1, 2].map((k) => v[k] + w * t[k] + u[k]); };
// a ray's first meeting with triangles, either side, and the face's normal as Babylon's front faces have it
function trianglesHit(corners, from, dir, far) {
  let best = null;
  for (const [a, b, c] of corners) {
    const e1 = [0, 1, 2].map((k) => b[k] - a[k]), e2 = [0, 1, 2].map((k) => c[k] - a[k]), p = cross(dir, e2), det = dot(e1, p);
    if (Math.abs(det) < 1e-12) continue;
    const o = [0, 1, 2].map((k) => from[k] - a[k]), u = dot(o, p) / det, q = cross(o, e1), v = dot(dir, q) / det, t = dot(e2, q) / det;
    if (u < 0 || v < 0 || u + v > 1 || t < 0 || t > far || (best && t >= best.distance)) continue;
    best = { distance: t, normal: unit(cross(e2, e1)) };
  }
  return best;
}
// a prop's triangles met by a ray that meets its bounds
const propHit = (s, from, dir, far) => (boxHit(s.box, from, dir, far) ? trianglesHit(s.corners, from, dir, far) : null);
// a laid prop (shapes.js laidProps): its triangles placed and its bounds a box, as its engine's bounding box is
function propOf(p, id) {
  const { points, triangles } = p.shape, n = points.length / 3, local = (i) => [0, 1, 2].map((k) => points[3 * i + k] * p.scale[k]);
  const place = (v) => turned(p.rotation, v).map((x, k) => x + p.at[k]), placed = Array.from({ length: n }, (_, i) => place(local(i)));
  const lo = [0, 1, 2].map((k) => Math.min(...Array.from({ length: n }, (_, i) => points[3 * i + k])));
  const hi = [0, 1, 2].map((k) => Math.max(...Array.from({ length: n }, (_, i) => points[3 * i + k])));
  const box = { centre: place(lo.map((v, k) => ((v + hi[k]) / 2) * p.scale[k])), axes: [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((a) => turned(p.rotation, a)), half: lo.map((v, k) => ((hi[k] - v) / 2) * Math.abs(p.scale[k])) };
  const corners = Array.from({ length: triangles.length / 3 }, (_, t) => [0, 1, 2].map((j) => placed[triangles[3 * t + j]]));
  return { id, name: p.name, tags: p.tags, data: p.data, box, corners, ...turnOf(box), frame: { at: heldUp(p.at), turn: [...p.rotation] } };
}

/** level: { boxes: [] }. Ids: 1 the ground, 2 + i the box i, then each prop laid. */
export function levelWorld({ boxes = [] } = {}) {
  const half = SIZE / 2, ground = { id: 1, name: 'ground', tags: ['ground'], box: yawBox([0, 0, 0], 0, [SIZE, 0, SIZE]), yaw: 0 };
  const solids = boxes.map((b, i) => ({ ...b, id: 2 + i, tags: b.tags ?? [], box: boxOf(b) }));
  const onGround = (x, z) => x >= -half && x < half && z > -half && z <= half;
  // the props laid, by their own id, each with an id of the World's
  let props = new Map(), next = 2 + boxes.length;
  const lay = (laid) => {
    const was = props;
    props = new Map(laid.map((p) => { const had = was.get(p.id), key = JSON.stringify([p.at, p.rotation, p.scale, p.tags, p.shape.points.length]); return [p.id, had?.laid === key ? Object.assign(had, { data: p.data }) : { ...propOf(p, next++), laid: key }]; }));
  };
  // the nearest hit of a ray, as { distance, at, normal, solid }
  const pick = (from, dir, far) => {
    let best = null;
    for (const s of solids) { const h = boxHit(s.box, from, dir, far); if (h && (!best || h.distance < best.distance)) best = { ...h, solid: s }; }
    for (const s of props.values()) { const h = propHit(s, from, dir, far); if (h && (!best || h.distance < best.distance)) best = { ...h, solid: s }; }
    // (the ground loses a tie to a box)
    if (Math.abs(dir[1]) > 1e-12) {
      const t = -from[1] / dir[1], at = from.map((v, k) => v + dir[k] * t);
      if (t >= 0 && t <= far && onGround(at[0], at[2]) && (!best || t < best.distance)) best = { distance: t, normal: [0, 1, 0], solid: ground };
    }
    return best && { ...best, at: from.map((v, k) => v + dir[k] * best.distance) };
  };
  const frameOf = (s) => s.frame ?? { at: heldUp(s.box.centre), turn: [Math.cos((s.yaw ?? 0) / 2), 0, Math.sin((s.yaw ?? 0) / 2), 0] };
  const top = (x, z) => {
    let best = onGround(x, z) ? { height: 0, solid: ground } : null;
    for (const s of solids) { const l = local(s.box, [x, 0, z]); if (Math.abs(l[0]) <= s.box.half[0] && Math.abs(l[2]) <= s.box.half[2] && (!best || s.height > best.height)) best = { height: held(s.height), solid: s }; }
    // (a prop by a ray down onto its triangles)
    for (const s of props.values()) { const h = propHit(s, [x, HIGH, z], [0, -1, 0], 2 * HIGH); if (h && (!best || HIGH - h.distance > best.height)) best = { height: held(HIGH - h.distance), solid: s }; }
    return best;
  };
  // (the terrain is the flat ground)
  const terrain = () => 0;
  return {
    ground: (x, z) => top(x, z)?.height ?? null,
    surface: (x, z) => { const t = top(x, z); return t && { height: t.height, id: t.solid.id, tags: t.solid.tags }; },
    ray(from, dir, far) {
      const p = pick(from, unit(dir), far);
      return p && { at: heldUp(p.at), normal: heldAll(p.normal), tags: p.solid.tags, data: p.solid.data ?? null, id: p.solid.id, frame: frameOf(p.solid) };
    },
    frame: (id) => { const s = id === 1 ? ground : solids.find((b) => b.id === id) ?? [...props.values()].find((p) => p.id === id); return s ? frameOf(s) : null; },
    props: lay,
    // five rays: the centre's and four around it at the radius
    sweep(radius, from, to) {
      const d = to.map((v, k) => v - from[k]), far = Math.hypot(...d); if (!far) return null;
      const dir = unit(d), side = unit(cross(dir, Math.abs(dir[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), up = cross(side, dir);
      const offsets = [[0, 0, 0], ...[side, side.map((v) => -v), up, up.map((v) => -v)].map((o) => o.map((v) => v * radius))];
      // (of hits at one distance, within TIE, the earlier ray's)
      const nearest = offsets.map((o) => pick(from.map((v, k) => v + o[k]), dir, far + radius)).reduce((best, h) => (h && (!best || h.distance < best.distance - TIE) ? h : best), null);
      return nearest ? { at: heldUp(nearest.at), normal: heldAll(nearest.normal) } : null;
    },
    markup: (at, radius) => [ground, ...solids, ...props.values()].filter((s) => s.tags.length).flatMap((s) => {
      const near = heldUp(nearestOn(s.box, at));
      return Math.hypot(near[0] - at[0], near[1] - at[1], near[2] - at[2]) <= radius ? [{ at: near, tags: s.tags, name: s.name, centre: heldUp(s.box.centre), size: s.box.half.map((h) => held(2 * h)), yaw: s.yaw ?? 0, pitch: s.pitch ?? 0 }] : [];
    }),
    overlap(a, b, r, things = {}) {
      let worst = { depth: -Infinity };
      if (Math.min(a[1] - terrain(), b[1] - terrain()) - r <= CLEAR) {
        const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / SAMPLE));
        let lowest = null, gap = Infinity;
        for (let k = 0; k <= n; k++) { const p = along(a, b, k / n), h = p[1] - terrain(); if (h < gap) { gap = h; lowest = p; } }
        worst = { depth: r - gap, into: 'the ground', at: lowest, normal: [0, 1, 0] };
      }
      const deeper = (box, into) => { const [distance, t] = least((s) => standingDistance(box, along(a, b, s)), Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])); if (r - distance > worst.depth) { const at = along(a, b, t); worst = { depth: r - distance, into, at, normal: standingNormal(box, at) }; } };
      // (a solid counts when its bounds come within r of the capsule's in x and z, and its top over the capsule's lowest)
      const lo = a.map((v, k) => Math.min(v, b[k])), hi = a.map((v, k) => Math.max(v, b[k]));
      const close = ({ box }) => {
        const e = [0, 1, 2].map((k) => Math.abs(box.axes[0][k]) * box.half[0] + Math.abs(box.axes[1][k]) * box.half[1] + Math.abs(box.axes[2][k]) * box.half[2]);
        return [0, 2].every((k) => box.centre[k] - e[k] - r <= hi[k] && box.centre[k] + e[k] + r >= lo[k]) && lo[1] - r <= box.centre[1] + e[1];
      };
      for (const s of [...solids, ...props.values()]) if (close(s)) deeper(s.box, s.name);
      for (const [name, { at, yaw = 0, size }] of Object.entries(things)) if (size && at[1] - size[1] / 2 - terrain() < RESTING) deeper(yawBox(at, yaw, size), name);
      return worst.depth > -Infinity ? worst : null;
    },
  };
}
