// Hand grips: a hand placed on a simple shape and its fingers closed round it, as games grip props procedurally. A shape
// is a ball, a rod, a box or a surface (a plane, as a ray finds one), in the world. A grip type says where the shape sits
// in the hand and how each finger closes: hold wraps every finger and the thumb round it, pinch takes it between the
// thumb and the index and middle tips, hook curls three fingers' last joints round a line (a bow string), flat lays the
// hand open on it. Each finger wraps as a hand does: its base joint closes until its first bone meets the shape, then
// the next, then the tip, never bending back, so one grip fits any size. Fingers
// come back as each bone's way in the palm's basis (x across the knuckles, y along the fingers, z out of the palm), as the
// Frame's hands carry them (skeleton-retarget.js poseFingers).

import { rotate } from './kinematics.js';
import { boneNamed, skeletonChain } from './bones.js';

export const GRIPS = ['hold', 'pinch', 'hook', 'flat'];
export const SHAPES = ['ball', 'rod', 'box', 'surface'];

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a); return l > 1e-9 ? scale(a, 1 / l) : null; };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const across = (v, n) => sub(v, scale(n, dot(v, n)));

// An adult's right hand in its palm's basis, m: each finger's knuckle from the wrist and its three bones' lengths; the
// thumb's base and its lengths; it curls toward GRASP, the palm's middle a little out of it. A left hand is its mirror in x. FINGER: a finger's half thickness; SKIN: the palm's, from the bones' line to its surface.
const HAND = {
  index: { at: [-0.025, 0.085, 0], lengths: [0.042, 0.025, 0.02], spread: -0.08 },
  middle: { at: [-0.004, 0.088, 0], lengths: [0.046, 0.029, 0.022], spread: 0 },
  ring: { at: [0.016, 0.083, 0], lengths: [0.043, 0.027, 0.021], spread: 0.06 },
  pinky: { at: [0.033, 0.074, 0], lengths: [0.034, 0.021, 0.019], spread: 0.12 },
  thumb: { at: [-0.022, 0.025, 0.012], lengths: [0.04, 0.032, 0.027] },
};
// (THUMB_OPEN: how far the thumb's base swings back from its grip's way round a big shape, rad)
const FINGER = 0.009, SKIN = 0.014, THUMB_OPEN = -0.6, STEPS = 12, GRASP = [0.005, 0.07, 0.03], FINGERS = ['index', 'middle', 'ring', 'pinky'];

// Each grip: where the shape's centre (a rod's line) sits in the hand (palm basis, m, the shape's radius `r` out of the
// palm too), and each finger's closing: its joints' bends at full close (rad), its least bend, and how far one that rests
// rather than closing onto the shape closes. The thumb leaves its base the grip's way (`from`, right hand) and curls its
// bones toward GRASP by their bends, as far as the shape lets it, or to `rest` of its bend.
const GRIP = {
  hold: { seat: (r) => [0.004, 0.065, SKIN + r], fingers: { bend: [1.5, 1.65, 1.15], least: [0, 0, 0] }, thumb: { from: [-0.5, 0.45, 0.74], bend: [0.35, 0.7, 0.7] } },
  pinch: { seat: null, fingers: { bend: [1.2, 1.1, 0.7], least: [0.15, 0.2, 0.1], rest: { ring: 0.55, pinky: 0.65 } }, thumb: { from: [-0.4, 0.75, 0.52], bend: [0.3, 0.6, 0.5] } },
  hook: { seat: null, fingers: { bend: [0.15, 1.7, 1.2], least: [0.15, 0, 0], rest: { pinky: 0.85 } }, thumb: { from: [-0.3, 0.8, 0.5], bend: [0.4, 0.7, 0.6], rest: 0.8 } },
  flat: { seat: (r) => [0, 0.08, SKIN + r], fingers: { bend: [0.35, 0.35, 0.25], least: [0.05, 0.05, 0.03] }, thumb: { from: [-0.8, 0.58, 0.12], bend: [0.1, 0.15, 0.1] } },
};

// (m an adult's forearm, as HAND is sized: a hand's size against it)
const FOREARM = 0.25;
export const handScale = (forearm) => forearm / FOREARM;
// a hand's palm basis in the world, its bone turned `turned`: `hand` its palm and fingers in the bone's frame, as the
// retarget pose has them (palm down, fingers along the forearm)
export function palmBasisOf(turned, { palm, fingers }) {
  const y = Array.from(rotate(new Float64Array(3), turned, fingers)), z = Array.from(rotate(new Float64Array(3), turned, palm));
  return [cross(y, z), y, z];
}
// finger ways into a Frame's hands for a side, mixed over any it has by `weight`
// (and how far it moved them, for the Node Editor to light a grip that only closes the fingers)
export function fingersInto(f, side, fingers, weight) {
  const hand = ((f.hands ??= {})[side] ??= { weight: 0, fingers: {}, seen: {} });
  for (const [finger, ways] of Object.entries(fingers)) {
    const was = hand.fingers[finger];
    hand.fingers[finger] = ways.map((w, k) => (was?.[k] ? unit(add(was[k], scale(sub(w, was[k]), weight))) ?? w : w));
    f.fingersMoved = (f.fingersMoved ?? 0) + ways.reduce((d, w, k) => d + (was?.[k] ? Math.hypot(...sub(hand.fingers[finger][k], was[k])) : weight), 0);
  }
  hand.weight = Math.max(hand.weight, weight);
}

// a shape's distance function in the world: negative inside. `ball` { centre, radius }, `rod` { from, to, radius },
// `box` { centre, axes, half } (axes: three unit vectors), `surface` { at, normal } (a plane)
export function distanceOf(shape) {
  if (shape.kind === 'ball') return (p) => Math.hypot(...sub(p, shape.centre)) - shape.radius;
  if (shape.kind === 'rod') {
    const d = sub(shape.to, shape.from), dd = dot(d, d) || 1;
    return (p) => { const t = clamp(dot(sub(p, shape.from), d) / dd, 0, 1); return Math.hypot(...sub(p, add(shape.from, scale(d, t)))) - shape.radius; };
  }
  if (shape.kind === 'box') return (p) => {
    const q = shape.axes.map((a, k) => Math.abs(dot(sub(p, shape.centre), a)) - shape.half[k]);
    return Math.hypot(...q.map((v) => Math.max(v, 0))) + Math.min(Math.max(...q), 0);
  };
  return (p) => dot(sub(p, shape.at), shape.normal);
}
// the nearest a segment from a to b comes to a shape: exact for a ball, a rod and a surface, sampled along it for a box
const nearestOnSegment = (a, b, p) => { const d = sub(b, a), t = clamp(dot(sub(p, a), d) / (dot(d, d) || 1), 0, 1); return add(a, scale(d, t)); };
function segmentGap(a, b, c, d) {
  const u = sub(b, a), v = sub(d, c), w = sub(a, c), uu = dot(u, u), uv = dot(u, v), vv = dot(v, v), uw = dot(u, w), vw = dot(v, w), det = uu * vv - uv * uv;
  let s = det > 1e-12 ? clamp((uv * vw - vv * uw) / det, 0, 1) : 0;
  const t = vv > 1e-12 ? clamp((uv * s + vw) / vv, 0, 1) : 0;
  s = uu > 1e-12 ? clamp((uv * t - uw) / uu, 0, 1) : 0;
  return Math.hypot(...sub(add(a, scale(u, s)), add(c, scale(v, t))));
}
export function segmentDistanceOf(shape) {
  const distance = distanceOf(shape);
  if (shape.kind === 'ball') return (a, b) => distance(nearestOnSegment(a, b, shape.centre));
  if (shape.kind === 'rod') return (a, b) => segmentGap(a, b, shape.from, shape.to) - shape.radius;
  if (shape.kind === 'surface') return (a, b) => Math.min(distance(a), distance(b));
  return (a, b) => Math.min(...[0, 0.25, 0.5, 0.75, 1].map((u) => distance(add(a, scale(sub(b, a), u)))));
}
// a shape's radius about its centre or line, as a grip seats it (a box's: half its depth along the palm's normal)
const radiusOf = (shape, z) => (shape.kind === 'ball' || shape.kind === 'rod' ? shape.radius : shape.kind === 'box' ? shape.half.reduce((m, h, k) => m + h * Math.abs(dot(shape.axes[k], z)), 0) : 0);

// Where a hand goes to grip a shape: the palm's basis (x, y, z in the world) and the wrist's place. `from` is the way the
// hand comes to it (from the shoulder, or the palm's own way now), `fingers` the way the fingers point now, kept as near
// as the shape lets them; `near` where on the shape the hand is (a rod is held there along its line, a box on the face
// that way). Null for a shape it cannot hold.
export function placeOn(shape, grip, { from, fingers, near, side = 'Right' }) {
  const g = GRIP[grip]; if (!g) return null;
  let centre, z, y;
  if (shape.kind === 'ball') { centre = shape.centre; z = unit(sub(centre, near)) ?? from; }
  else if (shape.kind === 'rod') {
    const d = sub(shape.to, shape.from), along = unit(d); if (!along) return null;
    centre = add(shape.from, scale(d, clamp(dot(sub(near, shape.from), d) / dot(d, d), 0, 1)));
    z = unit(across(from, along)) ?? unit(across([0, -1, 0], along));
    y = unit(across(fingers, along)) && unit(cross(z, along));
    if (y && dot(y, fingers) < 0) y = scale(y, -1);
  } else if (shape.kind === 'box') {
    // (the face the hand comes to: its normal most against the way it comes)
    const faces = shape.axes.flatMap((a, k) => [[a, k], [scale(a, -1), k]]), [n, k] = faces.reduce((best, f) => (dot(f[0], from) < dot(best[0], from) ? f : best));
    const off = sub(near, shape.centre), onFace = shape.axes.map((a, j) => (j === k ? 0 : clamp(dot(off, a), -shape.half[j] + 0.02, shape.half[j] - 0.02)));
    centre = add(shape.centre, shape.axes.reduce((p, a, j) => add(p, scale(a, onFace[j])), [0, 0, 0]));
    z = scale(n, -1);
  } else { centre = shape.at; z = scale(shape.normal, -1); }
  z = unit(z) ?? [0, -1, 0];
  y ??= unit(across(fingers, z)) ?? unit(across([0, 0, 1], z));
  const x = cross(y, z), seat = g.seat(radiusOf(shape, z));
  // (the seat is mirrored on a left hand, as the hand is)
  const s = side === 'Right' ? 1 : -1, wrist = sub(sub(sub(centre, scale(x, s * seat[0])), scale(y, seat[1])), scale(z, seat[2]));
  return { basis: [x, y, z], wrist, centre };
}

// a finger's joints' bends in grip `g`, least and full (rad): the thumb's from its grip's way toward GRASP, its base
// alone able to swing back
function limitsOf(g, finger) {
  if (finger === 'thumb') return g.thumb.bend.map((b, k) => [k ? 0 : THUMB_OPEN, b]);
  return g.fingers.bend.map((b, k) => [g.fingers.least[k], b]);
}
// a finger's ways on a hand of side `s` (1 right, -1 left), its joints bent by `bends` toward the palm (the thumb toward GRASP)
function waysOf(g, s, finger, bends, fan = 1) {
  let bent = 0;
  if (finger === 'thumb') {
    const from = unit([s * g.thumb.from[0], g.thumb.from[1], g.thumb.from[2]]), base = [s * HAND.thumb.at[0], HAND.thumb.at[1], HAND.thumb.at[2]];
    const toward = unit(across(sub([s * GRASP[0], GRASP[1], GRASP[2]], base), from)) ?? [0, 0, 1];
    return bends.map((b) => { bent += b; return unit(add(scale(from, Math.cos(bent)), scale(toward, Math.sin(bent)))); });
  }
  const h = HAND[finger];
  return bends.map((b) => { bent += b; return unit([s * fan * h.spread * Math.cos(bent), Math.cos(bent), Math.sin(bent)]); });
}
// bends a share `t` of the way from least to full
const bendsAt = (limits, t) => limits.map(([lo, hi]) => lo + (hi - lo) * t);
// A hand holding nothing: `curl` from 0, open and flat, to 1, a soft fist, each finger closing more than the one before it;
// `fan` how far the fingers and thumb spread: 0 side by side, below it pressed together, a flipper. LOOSE: a finger's joints' bends in the fist (rad), and each finger's share of them; the
// thumb from beside the open hand to over the fist
const LOOSE = { bend: [1, 1.6, 0.9], share: { index: 0.9, middle: 0.98, ring: 1.04, pinky: 1.08 }, thumb: { open: [-0.45, 0.86, 0.2], beside: [-0.16, 0.97, 0.16], closed: [-0.3, 0.84, 0.46], bend: [0.1, 0.3, 0.4] } };
export function looseFingers(side, curl, fan = 1) {
  const s = side === 'Right' ? 1 : -1, { open, beside, closed, bend } = LOOSE.thumb, out = clamp(fan, 0, 1), from = closed.map((v, k) => { const flat = beside[k] + (open[k] - beside[k]) * out; return flat + (v - flat) * curl; });
  return Object.fromEntries([...FINGERS.map((f) => [f, waysOf(null, s, f, LOOSE.bend.map((b) => b * curl * LOOSE.share[f]), fan)]), ['thumb', waysOf({ thumb: { from } }, s, 'thumb', bend.map((b) => b * curl))]]);
}
// a finger's joints from its knuckle to its tip, in the palm's basis
function jointsOf(finger, ways, s) {
  const h = HAND[finger], out = [[s * h.at[0], h.at[1], h.at[2]]];
  ways.forEach((w, k) => out.push(add(out[k], scale(w, h.lengths[k]))));
  return out;
}
// (a hook's seat: in the crook of the middle finger's last joint, hooked, so the finger closes round the line there)
GRIP.hook.seat = (() => {
  const [, pip, crease, tip] = jointsOf('middle', waysOf(GRIP.hook, 1, 'middle', bendsAt(limitsOf(GRIP.hook, 'middle'), 1)), 1);
  const into = unit(sub(unit(sub(tip, crease)), unit(sub(crease, pip))));
  return (r) => add(crease, scale(into, FINGER + r));
})();
// (a pinch's seat: ahead of the index's tip half closed, along the way it closes, so the index meets it there and the
// thumb closes onto it)
GRIP.pinch.seat = (() => { const tip = (t) => jointsOf('index', waysOf(GRIP.pinch, 1, 'index', bendsAt(limitsOf(GRIP.pinch, 'index'), t)), 1)[3], at = tip(0.5), on = unit(sub(tip(0.55), at)); return (r) => add(at, scale(on, FINGER + r)); })();

// Each finger closed round a shape from a hand whose wrist is at `wrist` with palm basis `basis`: each bone's way in the
// palm's basis (as Frame hands carry them), and how far each finger closed (0 open to 1 its full bend)
export function closeFingers(shape, grip, { wrist, basis, side = 'Right', size = 1 }) {
  const g = GRIP[grip]; if (!g) return null;
  const gap = shape ? segmentDistanceOf(shape) : () => Infinity, s = side === 'Right' ? 1 : -1;
  const world = (v) => add(add(scale(basis[0], v[0]), scale(basis[1], v[1])), scale(basis[2], v[2]));
  const point = (local) => add(wrist, world(scale(local, size)));
  // (the bone of a finger bent so that passes into the shape, from its bone `from` on, else -1; the bone that closes
  // counts from its middle, its base lying on the bone that touched)
  const touching = (finger, bends, from) => {
    const joints = jointsOf(finger, waysOf(g, s, finger, bends), s).map(point);
    const start = (k) => (k === from && from > 0 ? scale(add(joints[k], joints[k + 1]), 0.5) : joints[k]);
    return joints.slice(1).findIndex((next, k) => k >= from && gap(start(k), next) < FINGER);
  };
  // (a finger wrapped as a hand closes: its joints bend together until a bone meets the shape, that bone and those before
  // it stay, and the joints past it close on round it; stepped so none passes through a thin shape, then halved)
  const wrap = (finger) => {
    const limits = limitsOf(g, finger);
    let bends = limits.map(([lo]) => lo);
    for (let from = 0; from < bends.length;) {
      const was = bends, at = (t) => was.map((v, k) => (k < from ? v : v + (limits[k][1] - v) * t));
      let hit = touching(finger, at(0), from), t = 0;
      for (let n = 1; n <= STEPS && hit < 0; n++) {
        if (touching(finger, at(n / STEPS), from) < 0) continue;
        let lo = (n - 1) / STEPS, hi = n / STEPS;
        for (let i = 0; i < 6; i++) { const mid = (lo + hi) / 2; if (touching(finger, at(mid), from) < 0) lo = mid; else hi = mid; }
        t = lo; hit = touching(finger, at(hi), from);
      }
      if (hit < 0) return at(1);
      bends = at(t); from = hit + 1;
    }
    return bends;
  };
  const fingers = {}, closes = {};
  for (const f of [...FINGERS, 'thumb']) {
    const limits = limitsOf(g, f), rest = f === 'thumb' ? g.thumb.rest : g.fingers.rest?.[f];
    const bends = rest !== undefined ? bendsAt(limits, rest) : shape ? wrap(f) : bendsAt(limits, 1);
    fingers[f] = waysOf(g, s, f, bends);
    closes[f] = limits.reduce((m, [lo, hi], k) => m + (bends[k] - lo) / (hi - lo || 1), 0) / limits.length;
  }
  return { fingers, closes };
}

// the turn [w, x, y, z] whose axes are the unit columns x, y, z
function turnOfBasis([x, y, z]) {
  const t = x[0] + y[1] + z[2];
  if (t > 0) { const s = 2 * Math.sqrt(t + 1); return [s / 4, (y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s]; }
  if (x[0] > y[1] && x[0] > z[2]) { const s = 2 * Math.sqrt(1 + x[0] - y[1] - z[2]); return [(y[2] - z[1]) / s, s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s]; }
  if (y[1] > z[2]) { const s = 2 * Math.sqrt(1 + y[1] - x[0] - z[2]); return [(z[0] - x[2]) / s, (y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s]; }
  const s = 2 * Math.sqrt(1 + z[2] - x[0] - y[1]); return [(x[1] - y[0]) / s, (z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4];
}
// (where bone b rests in the frame of its ancestor a, from the Skeleton's rest offsets and turns)
function restIn(skeleton, b, a) {
  let at = [...skeleton.rest[b]];
  for (let c = skeleton.parents[b]; c !== a && c >= 0; c = skeleton.parents[c]) at = add(Array.from(rotate(new Float64Array(3), skeleton.meanQ[c], at)), skeleton.rest[c]);
  return at;
}
// A hand's grip socket, as a game's: where a held handle lies, in the hand bone's frame, found from its own knuckles on
// any rig. Its axes are the palm basis (x across the knuckles, the closed fist's tunnel, y along the fingers, z out of the
// palm, toward the thumb's side of it); its point is where `hold` seats a thin handle, inside the closed fingers. Null
// for a Skeleton whose hand has no index and pinky.
export function gripOf(skeleton, side) {
  const base = (finger) => skeleton.names.indexOf(skeletonChain(skeleton, `${side.toLowerCase()}_${finger}`).bones[0]);
  const [hand, index, pinky, thumb] = [boneNamed(skeleton, `${side}Wrist`), base('index'), base('pinky'), base('thumb')];
  if ([hand, index, pinky].some((b) => b < 0)) return null;
  const i = restIn(skeleton, index, hand), p = restIn(skeleton, pinky, hand), knuckles = scale(add(i, p), 0.5);
  const y = unit(knuckles), toward = cross(sub(p, i), y), z0 = unit(across(toward, y));
  const z = thumb >= 0 && dot(z0, sub(restIn(skeleton, thumb, hand), knuckles)) < 0 ? scale(z0, -1) : z0, x = cross(y, z);
  const size = Math.hypot(...knuckles) / HAND.middle.at[1], seat = GRIP.hold.seat(0.015).map((v) => v * size);
  return { bone: skeleton.names[hand], at: add(add(scale(x, seat[0]), scale(y, seat[1])), scale(z, seat[2])), rotation: turnOfBasis([x, y, z]) };
}
