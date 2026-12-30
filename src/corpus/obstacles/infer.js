// Obstacles a clip implies: its hand and foot contacts (momentary ones too), which of them bear load (the support the
// centre of mass needs passes through them, or the body pivots about them), and the simplest obstacles consistent with
// every contact and with the body's path (no body point inside a box): ground levels, boxes with a top, depth and front
// face, wall planes, edges hung from. Each obstacle names warp targets with their contact windows (front ledge, back
// ledge, top, landing, wall, hang), as motion warping takes them. A dataset's own terrain boxes, where it ships them,
// stand in for the inferred boxes. Pure: frames ({ root, q } at fps) on the retarget skeleton, no fetch, no Node.
import { worldJoints } from '../analysis.js';

// (m/s: a still foot point or hand; m: the least the hips stand above a bearing foot; the trunk's up axis's least height kicking off a wall; frames: the least contact; m: sole under the toe and ankle joints, the palm under
// the wrist; N/kg: the least upward support that is no free fall; m: a top above the lowest ground, a level's spread)
const STILL = { foot: 0.45, hand: 0.6 }, STOOD = 0.35, UPRIGHT = 0.5, LEAST = 2, SOLE = { toe: 0.013, ankle: 0.11 }, PALM = 0.03, FREE = 3, TOP = 0.2, LEVEL = 0.1;
// (m: how far a box grows past its contacts looking for its faces, along the way and across; its growth step; the
// least gap below a top that a body point marks as outside the box)
const GROW = { along: 2, across: 0.6, step: 0.05, below: 0.05 };
// (m: a box's least reach past its contacts: a hand or foot along the way, the body's half width across it)
const PAD = { along: 0.1, across: 0.25 };
// (a wall contact: the force more sideways than this share, the body this far beside the point, a step on it this high
// with the hips this high over the ground (a get-up or a crawl is no wall run); a flight: s)
const WALL = { side: 0.55, beside: 0.3, step: 0.4, hips: 0.7 }, FLIGHT = 0.2, G = 9.81, BALLISTIC = [5, 15];
const MASS = [['Hips', 'Chest2', 0.33], ['Chest3', 'Neck', 0.17], ['Head', 'Head', 0.08], ...['Right', 'Left'].flatMap((s) => [[`${s}Shoulder`, `${s}Elbow`, 0.028], [`${s}Elbow`, `${s}Wrist`, 0.022], [`${s}Hip`, `${s}Knee`, 0.1], [`${s}Knee`, `${s}Ankle`, 0.047], [`${s}Ankle`, `${s}Toe`, 0.015]])];

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (v) => Math.hypot(...v);
const mid = (a, b, t = 0.5) => a.map((x, k) => x + (b[k] - x) * t);
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const quantile = (xs, q) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * q))] : 0; };
const round = (v, d = 3) => (Array.isArray(v) ? v.map((x) => round(x, d)) : +v.toFixed(d));
const spansOf = (n, pred, least) => { const out = []; for (let i = 0; i < n; i++) { if (!pred(i)) continue; let j = i; while (j < n && pred(j)) j++; if (j - i >= least) out.push([i, j]); i = j; } return out; };
const smooth = (xs, r = 2) => xs.map((_, i) => { const a = Math.max(0, i - r), b = Math.min(xs.length - 1, i + r); const s = [0, 0, 0]; for (let k = a; k <= b; k++) for (let d = 0; d < 3; d++) s[d] += xs[k][d]; return s.map((x) => x / (b - a + 1)); });
const diff = (xs, fps) => xs.map((_, i) => { const a = xs[Math.max(0, i - 1)], b = xs[Math.min(xs.length - 1, i + 1)], dt = (Math.min(xs.length - 1, i + 1) - Math.max(0, i - 1)) / fps || 1; return sub(b, a).map((x) => x / dt); });

// the body each frame: joints by name, the centre of mass, its velocity and acceleration, the support it needs (per kg)
export function bodyOf(frames, skel, fps = 30) {
  const at = (n) => skel.names.indexOf(n), joints = frames.map((f) => worldJoints(f, skel));
  const com = smooth(joints.map((w) => { const c = [0, 0, 0]; let m = 0; for (const [a, b, k] of MASS) { const p = mid(w[at(a)], w[at(b)]); for (let d = 0; d < 3; d++) c[d] += p[d] * k; m += k; } return c.map((x) => x / m); }), 1);
  const velocity = smooth(diff(com, fps)), accel = smooth(diff(velocity, fps));
  const point = (name) => joints.map((w) => w[at(name)]);
  return { fps, n: frames.length, joints, at, com, velocity, accel, support: accel.map((a) => [a[0], a[1] + G, a[2]]),
    feet: ['Right', 'Left'].map((s) => ({ limb: `${s.toLowerCase()} foot`, ankle: point(`${s}Ankle`), toe: point(`${s}Toe`) })),
    hands: ['Right', 'Left'].map((s) => ({ limb: `${s.toLowerCase()} hand`, wrist: point(`${s}Wrist`), shoulder: point(`${s}Shoulder`) })) };
}

// every contact: a foot (its heel or its ball still) or a hand still for LEAST frames or more, where it rests (the sole
// or palm under the joint), whether it bears load and on what (top, wall, edge hung from), and how surely
export function contactsOf(body) {
  const { n, fps } = body, speeds = (p) => diff(p, fps).map(len), out = [];
  for (const f of body.feet) {
    const sa = speeds(f.ankle), st = speeds(f.toe);
    for (const [a, b] of spansOf(n, (i) => sa[i] < STILL.foot || st[i] < STILL.foot, LEAST)) {
      const soles = []; for (let i = a; i < b; i++) soles.push(Math.min(f.toe[i][1] - SOLE.toe, f.ankle[i][1] - SOLE.ankle));
      const k = a + soles.indexOf(Math.min(...soles)), p = st[k] <= sa[k] ? f.toe[k] : f.ankle[k];
      out.push(judged(body, { limb: f.limb, foot: true, from: a, to: b, at: [p[0], Math.min(...soles), p[2]], path: f.toe.slice(a, b) }));
    }
  }
  for (const h of body.hands) {
    const s = speeds(h.wrist);
    for (const [a, b] of spansOf(n, (i) => s[i] < STILL.hand, LEAST)) {
      const k = a + Math.floor((b - a) / 2), p = h.wrist[k], above = p[1] > h.shoulder[k][1] + 0.05;
      out.push(judged(body, { limb: h.limb, foot: false, from: a, to: b, at: [p[0], p[1] + (above ? PALM : -PALM), p[2]], hangs: above, path: h.wrist.slice(a, b) }));
    }
  }
  return out.sort((x, y) => x.from - y.from);
}

// a contact judged: load bearing when the body is not in free fall and the support it needs runs along the line from
// the contact to the centre of mass (pushed or pulled), or the body pivots about it; a hand beside a foot under the body
// only when it does both, and surely: idle hands line up by chance too, but with no foot down something holds the body up. Its surface: a top under a push from below, a wall
// under a sideways push with the body beside it, an edge under a hand pulled on from below
function judged(body, c) {
  const frames = Array.from({ length: c.to - c.from }, (_, k) => c.from + k);
  const lift = median(frames.map((i) => body.support[i][1])), F = frames.reduce((s, i) => s.map((x, d) => x + body.support[i][d] / frames.length), [0, 0, 0]);
  const r = sub(frames.reduce((s, i) => s.map((x, d) => x + body.com[i][d] / frames.length), [0, 0, 0]), c.at), along = (F[0] * r[0] + F[1] * r[1] + F[2] * r[2]) / (len(F) * len(r) || 1);
  const moved = len(sub(body.com[c.to - 1], body.com[c.from])), reach = frames.map((i) => len(sub(body.com[i], c.at))), pivots = moved > 0.15 && Math.max(...reach) - Math.min(...reach) < 0.5 * moved;
  const sideways = Math.hypot(F[0], F[2]) / (len(F) || 1), beside = Math.hypot(r[0], r[2]);
  let surface = c.hangs ? 'edge' : sideways > WALL.side && beside > WALL.beside && r[1] < 0.6 ? 'wall' : 'top';
  let bears = lift > FREE && (Math.abs(along) > 0.5 || pivots);
  if (!c.foot && bears) bears = footUnder(body, c) ? pivots && Math.abs(along) > 0.6 : Math.abs(along) > 0.5;
  if (c.foot && surface === 'top' && r[1] < 0.3) surface = 'wall';
  // (a foot bears on a top under the hips, on a wall with the trunk upright: one still in the air of a roll bears nothing)
  if (c.foot && bears) bears = surface === 'wall' ? upOf(body, c.from + Math.floor((c.to - c.from) / 2))[1] > UPRIGHT : hipsAbove(body, c) > STOOD;
  const confidence = bears ? Math.min(1, 0.4 + 0.3 * Math.abs(along) + (pivots ? 0.2 : 0) + 0.05 * (c.to - c.from)) : Math.min(1, 0.5 + Math.max(0, FREE - lift) / G);
  return { limb: c.limb, from: c.from, to: c.to, at: round(c.at), surface, bears, ...(bears && { pull: along < 0 }), confidence: round(confidence, 2) };
}
// how far the hips stand above a contact, at its middle
const hipsAbove = (body, c) => body.joints[c.from + Math.floor((c.to - c.from) / 2)][body.at('Hips')][1] - c.at[1];

// whether the feet are down under the centre of mass while a hand is still, one or the ground between two however wide they stand
// (standing with a hand resting is no hand support)
function footUnder(body, c) {
  const i = c.from + Math.floor((c.to - c.from) / 2), g = body.com[i];
  const down = body.feet.filter((f) => f.toe[i][1] - SOLE.toe < g[1] - 0.5 && Math.abs(f.toe[i][1] - f.toe[Math.max(0, i - 1)][1]) * body.fps < STILL.foot).map((f) => [f.toe[i][0] - g[0], f.toe[i][2] - g[2]]);
  if (!down.length) return false;
  const [a, b = a] = down, d = [b[0] - a[0], b[1] - a[1]], t = Math.max(0, Math.min(1, -(a[0] * d[0] + a[1] * d[1]) / (d[0] ** 2 + d[1] ** 2 || 1)));
  return Math.hypot(a[0] + t * d[0], a[1] + t * d[1]) < 0.35;
}

// spans no contact bears load for FLIGHT s or more, each with its take-off and landing contacts, its rise and fall,
// and the gravity its arc fits (a true flight is near 9.81)
export function flightsOf(body, contacts) {
  const bearing = contacts.filter((c) => c.bears), held = (i) => bearing.some((c) => i >= c.from && i < c.to);
  return spansOf(body.n, (i) => !held(i), Math.round(FLIGHT * body.fps)).filter(([a, b]) => a > 0 && b < body.n).map(([a, b]) => {
    const off = bearing.filter((c) => c.to <= a).at(-1), on = bearing.find((c) => c.from >= b), ys = body.com.slice(a, b).map((p) => p[1]);
    const t = ys.map((_, k) => k / body.fps), gravity = -2 * fitQuadratic(t, ys);
    return { from: a, to: b, seconds: round((b - a) / body.fps, 2), gravity: round(gravity, 1), peak: round(Math.max(...ys)), speed: round(Math.hypot(body.velocity[a][0], body.velocity[a][2]), 2),
      takeoff: off ? { limb: off.limb, height: off.at[1] } : null, landing: on ? { limb: on.limb, height: on.at[1], surface: on.surface, at: on.at } : null,
      ballistic: gravity >= BALLISTIC[0] && gravity <= BALLISTIC[1], fall: on ? round(Math.max(...ys) - body.com[on.from][1] + (body.com[on.from][1] - on.at[1]) - (ys[0] - (off?.at[1] ?? ys[0])), 2) : null };
  });
}
// the leading coefficient of the least-squares quadratic through (t, y)
function fitQuadratic(t, y) {
  const n = t.length; if (n < 3) return 0;
  const S = (f) => t.reduce((s, x, i) => s + f(x, y[i]), 0), s0 = n, s1 = S((x) => x), s2 = S((x) => x * x), s3 = S((x) => x ** 3), s4 = S((x) => x ** 4), y0 = S((x, v) => v), y1 = S((x, v) => x * v), y2 = S((x, v) => x * x * v);
  const det = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const A = [[s4, s3, s2], [s3, s2, s1], [s2, s1, s0]], d = det(A);
  return d ? det([[y2, s3, s2], [y1, s2, s1], [y0, s1, s0]]) / d : 0;
}

// the heading of travel around a frame (rad, as the analysis measures yaw: atan2(x, z))
const headingAt = (body, a, b) => { const p = body.com[Math.max(0, a - 8)], q = body.com[Math.min(body.n - 1, b + 8)]; return Math.atan2(q[0] - p[0], q[2] - p[2]); };
// the body points that must stay outside every box: soles, knees, hips, shoulders and head, each frame
const bodyPoints = (body) => body.joints.flatMap((w, i) => ['RightToe', 'LeftToe', 'RightAnkle', 'LeftAnkle', 'RightKnee', 'LeftKnee', 'Hips', 'Head'].map((n) => [i, w[body.at(n)]]));

// ground levels: the heights the bearing top contacts stand at, clustered within LEVEL
function levelsOf(contacts) {
  const ys = contacts.filter((c) => c.bears && c.surface === 'top').map((c) => c.at[1]).sort((a, b) => a - b), out = [];
  for (const y of ys) { const l = out.at(-1); if (l && y - l.ys.at(-1) <= LEVEL) l.ys.push(y); else out.push({ ys: [y] }); }
  return out.map((l) => ({ height: round(median(l.ys)), spread: round(l.ys.at(-1) - l.ys[0]), contacts: l.ys.length }));
}

// a box over top contacts at one level: its footprint in the way's frame (u along, v across) grown from the contacts
// until a body point below its top marks a face, its faces found or left at the most it grows (not seen)
function boxOver(body, group, ground, points) {
  const top = median(group.map((c) => c.at[1])), h = headingAt(body, group[0].from, group.at(-1).to), u = [Math.sin(h), Math.cos(h)], v = [u[1], -u[0]];
  const o = group[0].at, local = (p) => [(p[0] - o[0]) * u[0] + (p[2] - o[2]) * u[1], (p[0] - o[0]) * v[0] + (p[2] - o[2]) * v[1]];
  const cs = group.map((c) => local(c.at)), lo = [Math.min(...cs.map((c) => c[0])) - PAD.along, Math.min(...cs.map((c) => c[1])) - PAD.across], hi = [Math.max(...cs.map((c) => c[0])) + PAD.along, Math.max(...cs.map((c) => c[1])) + PAD.across];
  const below = points.filter(([, p]) => p[1] < top - GROW.below).map(([, p]) => local(p)), inside = (a, b) => below.some(([x, y]) => x >= a[0] && x <= b[0] && y >= a[1] && y <= b[1]);
  const seen = {};
  for (const [face, axis, sign, most] of [['front', 0, -1, GROW.along], ['back', 0, 1, GROW.along], ['right', 1, -1, GROW.across], ['left', 1, 1, GROW.across]]) {
    const edge = sign < 0 ? lo : hi, start = edge[axis];
    seen[face] = false;
    while (Math.abs(edge[axis] - start) < most) { edge[axis] += sign * GROW.step; if (inside(lo, hi)) { edge[axis] -= sign * GROW.step; seen[face] = true; break; } }
  }
  const centre = mid(lo, hi), world = (p) => [o[0] + p[0] * u[0] + p[1] * v[0], o[2] + p[0] * u[1] + p[1] * v[1]], [cx, cz] = world(centre);
  const sides = Object.values(seen).filter(Boolean).length, spread = Math.max(...group.map((c) => c.at[1])) - Math.min(...group.map((c) => c.at[1]));
  return { type: 'box', centre: round([cx, (top + ground) / 2, cz]), size: round([hi[1] - lo[1], top - ground, hi[0] - lo[0]]), yaw: round(h), top: round(top), depth: round(hi[0] - lo[0]),
    faces: seen, contacts: group.map((c) => c.index), confidence: round(Math.min(1, (0.35 + 0.1 * group.length) * (0.5 + 0.125 * sides) * Math.max(0.3, 1 - spread / 0.3)), 2),
    front: { at: round([...world([lo[0], centre[1]]).slice(0, 1), top, world([lo[0], centre[1]])[1]]), normal: round([-u[0], 0, -u[1]]) }, back: { at: round([world([hi[0], centre[1]])[0], top, world([hi[0], centre[1]])[1]]), normal: round([u[0], 0, u[1]]) } };
}

// a wall plane through wall contacts: a point on it, its normal (toward the body), how high it was touched
function wallOver(body, group, ground) {
  const n = group.reduce((s, c) => { const r = sub(body.com[c.from + Math.floor((c.to - c.from) / 2)], c.at); const l = Math.hypot(r[0], r[2]) || 1; return [s[0] + r[0] / l, 0, s[2] + r[2] / l]; }, [0, 0, 0]), l = len(n) || 1;
  const at = group.reduce((s, c) => s.map((x, d) => x + c.at[d] / group.length), [0, 0, 0]), high = Math.max(...group.map((c) => c.at[1]));
  return { type: 'wall', at: round(at), normal: round(n.map((x) => x / l)), bottom: round(ground), touched: round(high), contacts: group.map((c) => c.index), confidence: round(Math.min(1, 0.4 + 0.15 * group.length), 2) };
}

// single-linkage groups of contacts within `near` m horizontally (and LEVEL in height when `level`)
function grouped(list, near, level = false) {
  const groups = [];
  for (const c of list) {
    const g = groups.find((x) => x.some((d) => Math.hypot(d.at[0] - c.at[0], d.at[2] - c.at[2]) < near && (!level || Math.abs(d.at[1] - c.at[1]) <= LEVEL)));
    if (g) g.push(c); else groups.push([c]);
  }
  return groups;
}

// the dataset's terrain boxes the body uses: those a bearing contact rests on or against (within NEAR of a face or
// the top) or the body path passes over, as obstacles with their tops
const NEAR = 0.12;
function annotatedOf(body, contacts, props, ground) {
  const local = (b, p) => { const c = Math.cos(b.yaw), s = Math.sin(b.yaw), dx = p[0] - b.centre[0], dz = p[2] - b.centre[2]; return [dx * c - dz * s, p[1] - b.centre[1], dx * s + dz * c]; };
  const gap = (b, p) => { const q = local(b, p); return Math.max(...q.map((x, k) => Math.abs(x) - b.size[k] / 2)); };
  return props.map((b, i) => {
    const touched = contacts.filter((c) => c.bears && gap(b, c.at) < NEAR), top = b.centre[1] + b.size[1] / 2;
    const over = body.com.some((p) => { const q = local(b, p); return Math.abs(q[0]) <= b.size[0] / 2 && Math.abs(q[2]) <= b.size[2] / 2; });
    if (!touched.length && !over) return null;
    const h = b.yaw, u = [Math.sin(h), Math.cos(h)];
    return { type: 'box', source: 'dataset', index: i, centre: round(b.centre), size: round(b.size), yaw: round(b.yaw), top: round(top), depth: round(b.size[2]), height: round(top - ground), contacts: touched.map((c) => c.index), confidence: 1,
      front: { at: round([b.centre[0] - u[0] * b.size[2] / 2, top, b.centre[2] - u[1] * b.size[2] / 2]), normal: round([-u[0], 0, -u[1]]) }, back: { at: round([b.centre[0] + u[0] * b.size[2] / 2, top, b.centre[2] + u[1] * b.size[2] / 2]), normal: round([u[0], 0, u[1]]) } };
  }).filter(Boolean);
}

// the up axis's sweep (deg) between frames: a roll or a flip turns the trunk over
const upOf = (body, i) => { const d = sub(body.joints[i][body.at('Neck')], body.joints[i][body.at('Hips')]); const l = len(d) || 1; return d.map((x) => x / l); };
function sweep(body, a, b) {
  let s = 0; for (let i = a + 1; i < b; i++) { const p = upOf(body, i - 1), q = upOf(body, i); s += Math.acos(Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2]))); }
  return s * 180 / Math.PI;
}

// the warp targets the obstacles give, each with its contact window (s): where a move's recorded obstacle is matched
// to the one in the world
function targetsOf(body, contacts, obstacles, flights) {
  const s = (f) => round(f / body.fps, 2), out = [];
  for (const o of obstacles) {
    const on = o.contacts.map((k) => contacts[k]);
    if (o.type === 'box' && on.length) {
      out.push({ name: 'front-ledge', at: o.front.at, normal: o.front.normal, from: s(on[0].from), to: s(on[0].to), obstacle: obstacles.indexOf(o) });
      const last = on.at(-1), leaves = flights.find((f) => f.from >= last.to - 1);
      if (leaves && (!leaves.landing || leaves.landing.height < o.top - TOP)) out.push({ name: 'back-ledge', at: o.back.at, normal: o.back.normal, from: s(last.from), to: s(last.to), obstacle: obstacles.indexOf(o) });
      const feet = on.filter((c) => c.limb.endsWith('foot') && c.surface === 'top');
      if (feet.length) out.push({ name: 'top', at: round(feet.reduce((a, c) => a.map((x, d) => x + c.at[d] / feet.length), [0, 0, 0])), from: s(feet[0].from), to: s(feet.at(-1).to), obstacle: obstacles.indexOf(o) });
      const hang = on.filter((c) => c.surface === 'edge');
      if (hang.length) out.push({ name: 'hang', at: round(hang.reduce((a, c) => a.map((x, d) => x + c.at[d] / hang.length), [0, 0, 0])), from: s(hang[0].from), to: s(hang.at(-1).to), obstacle: obstacles.indexOf(o) });
    }
    if (o.type === 'wall') out.push({ name: 'wall', at: o.at, normal: o.normal, from: s(on[0].from), to: s(on.at(-1).to), obstacle: obstacles.indexOf(o) });
  }
  for (const f of flights.filter((x) => x.landing?.surface === 'top')) out.push({ name: 'landing', at: f.landing.at, from: s(f.to), to: s(f.to + 3), fall: f.fall, speed: f.speed });
  return out;
}

// the moves the contacts and obstacles show, each a span (s) with its kind: vault, mantle, climb (over CLIMB m), hang,
// climb-up (from a hang onto the top), drop (to a level DROP m or more below), roll (the trunk over within ROLL s of a landing), wall-run (two or more wall
// steps on one wall), wall-kick (a wall step to a flight), flip (the trunk over in flight)
const CLIMB = 1.2, HANG = 1.5, DROP = 0.45, ROLL = { within: 1, sweep: 240, low: 0.55, inverted: -0.3, pad: 15 };
function movesOf(body, contacts, obstacles, flights, ground) {
  const s = (f) => round(f / body.fps, 2), out = [], add = (kind, a, b, extra = {}) => out.push({ kind, from: s(a), to: s(b), ...extra });
  for (const o of obstacles.filter((x) => x.type === 'box')) {
    const on = o.contacts.map((k) => contacts[k]); if (!on.length) continue;
    const feet = on.some((c) => c.limb.endsWith('foot') && c.surface === 'top'), hands = on.some((c) => c.limb.endsWith('hand')), height = round(o.top - ground, 2);
    if (hands && !feet && height > 0.3 && vaulted(body, on, o, flights)) add('vault', on[0].from, on.at(-1).to, { height });
    else if (feet && hands) add(height > CLIMB ? 'climb' : 'mantle', on[0].from, on.at(-1).to, { height });
  }
  // (a hang from an edge HANG m up or more, and a climb up from it when a foot then stands on a top near the edge's height)
  for (const c of contacts.filter((x) => x.bears && x.surface === 'edge' && (x.to - x.from) / body.fps >= 0.3 && x.at[1] - ground >= HANG)) {
    add('hang', c.from, c.to, { height: round(c.at[1] - ground, 2) });
    const up = contacts.find((d) => d.bears && d.surface === 'top' && d.limb.endsWith('foot') && d.from > c.from && d.from - c.from < 3 * body.fps && d.at[1] > c.at[1] - 0.25);
    if (up) add('climb-up', c.from, up.to, { height: round(up.at[1] - ground, 2) });
  }
  for (const f of flights.filter((x) => x.ballistic)) {
    const drop = f.takeoff && f.landing ? f.takeoff.height - f.landing.height : 0;
    if (drop >= DROP) add('drop', f.from, f.to, { height: round(drop, 2), fall: f.fall });
    if (sweep(body, f.from, f.to) > ROLL.sweep) add('flip', f.from, f.to);
  }
  // (a roll: the hips low near the ground with the trunk upside down near them; a landing roll, from its take-off, when a
  // flight ends just before it)
  const hips = body.joints.map((w) => w[body.at('Hips')][1] - ground);
  for (const [a, b] of spansOf(body.n, (i) => hips[i] < ROLL.low, 3)) {
    const from = Math.max(0, a - ROLL.pad), to = Math.min(body.n, b + ROLL.pad); if (Math.min(...body.joints.slice(from, to).map((_, k) => upOf(body, from + k)[1])) > ROLL.inverted) continue;
    const before = flights.filter((f) => f.to <= a + 2 && a - f.to < ROLL.within * body.fps).at(-1), first = before ? before.from : from;
    add('roll', first, to, { ...(before && { fall: before.fall, landing: true, off: before.takeoff?.limb ?? null, height: round((before.takeoff?.height ?? ground) - ground, 2) }), speed: round(Math.hypot(body.velocity[first][0], body.velocity[first][2]), 2) });
  }
  for (const w of obstacles.filter((x) => x.type === 'wall')) {
    const steps = w.contacts.map((k) => contacts[k]).filter((c) => c.limb.endsWith('foot') && c.at[1] - ground > WALL.step && hipsAbove(body, c) + c.at[1] - ground > WALL.hips);
    if (steps.length >= 2) add('wall-run', steps[0].from, steps.at(-1).to, { steps: steps.length, height: round(w.touched - ground, 2) });
    const kick = steps.find((c) => flights.some((f) => f.from >= c.to - 1 && f.from <= c.to + 2));
    if (kick) add('wall-kick', kick.from, kick.to + 6, { height: round(kick.at[1] - ground, 2) });
  }
  return out.sort((a, b) => a.from - b.from);
}

// whether the body went over a box its hands pushed on: in flight just before or after them, the hips over its top
function vaulted(body, on, o, flights) {
  const near = 0.3 * body.fps, a = on[0].from - near, b = on.at(-1).to + near;
  if (!flights.some((f) => f.ballistic && f.to >= a && f.from <= b)) return false;
  return body.joints.slice(Math.max(0, a), Math.min(body.n, b)).some((w) => w[body.at('Hips')][1] > o.top);
}

// quality the moves are picked by: foot skate (median speed of a bearing foot, m/s), penetration (deepest sole below
// the surface it bears on, m) and jerk (95th percentile of the centre of mass's, m/s3); a score from 0 to 1
function qualityOf(body, contacts) {
  const feet = contacts.filter((c) => c.bears && c.limb.endsWith('foot')), skates = [];
  for (const c of feet) { const f = body.feet[c.limb.startsWith('right') ? 0 : 1]; for (let i = c.from + 1; i < c.to; i++) skates.push(Math.hypot(f.toe[i][0] - f.toe[i - 1][0], f.toe[i][2] - f.toe[i - 1][2]) * body.fps); }
  const penetration = Math.max(0, ...feet.map((c) => { const f = body.feet[c.limb.startsWith('right') ? 0 : 1]; let d = 0; for (let i = c.from; i < c.to; i++) d = Math.max(d, c.at[1] - (f.toe[i][1] - SOLE.toe)); return d; }));
  const jerk = quantile(diff(body.accel, body.fps).map(len), 0.95), skate = median(skates);
  return { skate: round(skate, 3), penetration: round(penetration, 3), jerk: round(jerk, 0), score: round(Math.max(0, 1 - skate / 0.3) * Math.max(0, 1 - penetration / 0.1) * Math.max(0.2, 1 - jerk / 2000), 2) };
}

// how sure a move is (its bearing contacts' confidence times the clip's), and whether that is sure enough for a rule to
// pick it (ELIGIBLE); one below shows in the Data workspace for review only
export const ELIGIBLE = 0.6;
function sureOf(m, contacts, clip, fps) {
  const on = contacts.filter((c) => c.bears && c.to / fps >= m.from && c.from / fps <= m.to), confidence = round((on.length ? on.reduce((a, c) => a + c.confidence, 0) / on.length : 0.5) * clip, 2);
  return { confidence, eligible: confidence >= ELIGIBLE };
}

// a clip's labels: { ground, levels, contacts, flights, obstacles, targets, moves, quality, source, confidence }
export function inferObstacles(frames, skel, { fps = 30, props = null } = {}) {
  const body = bodyOf(frames, skel, fps), contacts = contactsOf(body).map((c, index) => ({ ...c, index })), levels = levelsOf(contacts);
  const ground = levels[0]?.height ?? Math.min(...body.feet.flatMap((f) => f.toe.map((p) => p[1] - SOLE.toe)));
  const flights = flightsOf(body, contacts), points = bodyPoints(body);
  const tops = grouped(contacts.filter((c) => c.bears && (c.surface === 'top' || c.surface === 'edge') && c.at[1] > ground + TOP), 1.2, true);
  const walls = grouped(contacts.filter((c) => c.bears && c.surface === 'wall'), 1.5);
  const inferred = [...tops.map((g) => boxOver(body, g, ground, points)), ...walls.map((g) => wallOver(body, g, ground))];
  const annotated = props?.length ? annotatedOf(body, contacts, props, ground) : null, obstacles = annotated ? [...annotated, ...inferred.filter((o) => o.type === 'wall')] : inferred;
  const targets = targetsOf(body, contacts, obstacles, flights);
  const confidence = obstacles.length ? round(obstacles.reduce((s, o) => s + o.confidence, 0) / obstacles.length, 2) : round(Math.min(1, 0.5 + 0.05 * contacts.filter((c) => c.bears).length), 2);
  const moves = movesOf(body, contacts, obstacles, flights, ground).map((m) => ({ ...m, ...sureOf(m, contacts, confidence, body.fps) }));
  return { source: annotated ? 'dataset' : 'inferred', ground: round(ground), levels, contacts, flights, obstacles, targets, moves, quality: qualityOf(body, contacts), confidence,
    ...(annotated && { agreement: agreementOf(inferred, annotated) }) };
}

// how the inferred boxes meet the dataset's: each inferred top against the annotated tops it stands over (their footprint
// grown by 0.4 m, as the datasets' edges sit off where the feet stand)
function agreementOf(inferred, annotated) {
  const over = (a, p) => { const c = Math.cos(a.yaw), s = Math.sin(a.yaw), dx = p[0] - a.centre[0], dz = p[2] - a.centre[2]; return Math.abs(dx * c - dz * s) <= a.size[0] / 2 + 0.4 && Math.abs(dx * s + dz * c) <= a.size[2] / 2 + 0.4; };
  const errors = inferred.filter((o) => o.type === 'box').map((o) => Math.min(...annotated.filter((a) => over(a, o.centre)).map((a) => Math.abs(a.top - o.top)))).filter(Number.isFinite);
  return { boxes: inferred.filter((o) => o.type === 'box').length, matched: errors.length, top: errors.length ? round(median(errors), 3) : null };
}
