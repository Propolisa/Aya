// Layer kinds, as Blender's modifiers (stages.js defineLayer). A coefficient layer works on the coefficients at the
// latent point before they make channels; a pose layer on the channels after. Each gets its frame: what it may read and
// change, and its weight (0 to 1) from the character's stack. The runtime keeps each layer to the bones its mask names.
import { z } from 'zod';
import { defineLayer } from './stages.js';
import { rotationOf, ROOT } from './body.js';
import { socketAt } from './interact/items.js';
import { springTo } from './spring.js';
import { fromTo, qmul, rotate, scaled } from './kinematics.js';
import { seeAim } from './layers/sees.js';
import { closeFingers, fingersInto, handScale, palmBasisOf } from './grips.js';

// the coefficient slots of some bones' rotations: their means and their terms (every slot when no bone is named)
export function slotsOf(model, bones) {
  const C = model.channels, all = Array.from({ length: model.cycles.stride }, (_, s) => s);
  if (!bones.length) return all;
  const channels = new Set(bones.flatMap((name) => { const r = rotationOf(model.skeleton.names.indexOf(name)); return [r, r + 1, r + 2]; }));
  return [...[...channels].map((c) => 1 + c), ...model.terms.flatMap(([, c], t) => (channels.has(c) ? [1 + C + 2 * t, 2 + C + 2 * t] : []))];
}
// the channels of some bones' rotations, the hips' with the root's
export const channelsOf = (model, bones) => bones.flatMap((name) => {
  const b = model.skeleton.names.indexOf(name), r = rotationOf(b);
  return b < 0 ? [] : [...(b === 0 ? Object.values(ROOT) : []), r, r + 1, r + 2];
});

// (NEAR: m from its target a joint touches it; HAND: m a hand reaches past its wrist)
const Vec3 = z.tuple([z.number(), z.number(), z.number()]), NEAR = 0.02, HAND = 0.15;
const LIMB_ENDS = ['RightWrist', 'LeftWrist', 'RightAnkle', 'LeftAnkle', 'RightToe', 'LeftToe', 'Head'];
// steps of the body's prior-weighted solve toward some constraints, the covariance at the latent point choosing which
// joints give
export function solveTo(f, constraints, steps, shadow) {
  const prior = f.prior(); f.body.prior = prior;
  for (let i = 0; i < steps; i++) { const dx = f.body.solve(f.x, constraints, shadow); prior.channels.forEach((c, k) => (f.x[c] += dx[k])); }
}

// the coefficient slots of a pose: the tempo and the hips' height with the whole body, and some bones' mean rotations
function poseSlotsOf(model, bones) {
  const whole = bones.length === model.skeleton.names.length, kept = new Set(bones.map((name) => model.skeleton.names.indexOf(name)));
  const rotations = model.skeleton.names.flatMap((_, b) => (kept.has(b) ? [0, 1, 2].map((k) => 1 + rotationOf(b) + k) : []));
  return [...(whole ? [0, 1 + ROOT.height] : []), ...rotations];
}

defineLayer({
  kind: 'style', category: 'animation', stage: 'coefficients', describe: 'A style played over the motion: the pose and tempo its clips differ by, or the latent point moved along its direction',
  settings: z.object({
    style: z.string().default('').meta({ ref: 'styles', description: 'The style it plays' }),
    play: z.enum(['pose', 'latent', 'steer']).default('pose').meta({ description: 'How it plays the style',
      descriptions: { pose: "Adds the mean pose and tempo the style's clips differ by; the motion keeps its own travel", latent: "Moves the latent point along the style's direction and blends the motion there",
        steer: "Steers the latent point itself along the style's direction, as a style the intent asks for: the gait travels to the style's own clips and plays them" } }),
  }),
  make: ({ style, play }) => {
    let slots = null;
    return (f) => {
      const own = f.styles?.get(style), direction = own?.direction ?? f.model.styles.get(style);
      if (!direction || !f.weight) return;
      if (play === 'steer') { f.steer(direction, f.weight); return; }
      const bones = own?.bones ?? f.model.skeleton.names;
      if (play === 'pose' && own) {
        slots ??= poseSlotsOf(f.model, bones);
        for (const s of slots) f.coeffs[s] += own.pose[s] * f.weight;
        return;
      }
      slots ??= slotsOf(f.model, bones.length < f.model.skeleton.names.length ? bones : []);
      const styled = f.synthesize(f.latent.map((v, i) => v + direction[i] * f.weight));
      for (const s of slots) f.coeffs[s] = styled[s];
    };
  },
});

const rootOf = (parents, bone, chain) => { let b = bone; for (let i = 0; i < chain && parents[b] >= 0; i++) b = parents[b]; return b; };
// a point in the character's frame (out to a side, up from the ground, ahead; m) in the world: `side` is the sign of the
// skeleton's x on the side it is out to
const inWorld = ({ position, heading, base }, [out, up, ahead], side) => [
  position[0] + Math.cos(heading) * out * side + Math.sin(heading) * ahead, base + up, position[2] - Math.sin(heading) * out * side + Math.cos(heading) * ahead];

// where a reach aims, by its space: the character's frame, the world, what its rule's situation found (only for the
// part its move reaches with), or a socket of the item found or held; null when there is nothing to aim at
const socketOf = (f, { space, socket }) => (space === 'socket' && f.found?.thing && socketAt(f.found.thing, socket)) || null;
function aimFor(f, settings, side) {
  const { part, space, target } = settings;
  if (space === 'world') return target;
  if (space === 'character') return inWorld(f.body, target, side);
  if (space === 'found') return f.found?.target && (!f.found.part || f.found.part === part) ? f.found.target : null;
  return socketOf(f, settings)?.target ?? null;
}
// a target faced from the limb's root as a socket is: met head on, its grip up
const facing = (aim, from) => { const d = [aim[0] - from[0], 0, aim[2] - from[2]], l = Math.hypot(...d) || 1; return { normal: d.map((v) => -v / l), grip: [0, 1, 0] }; };
// a hand turned `weight` of the way to lie on a socket: its palm into the item, then its fingers along the grip, closed
// round the item's shape as it takes it (grips.js). `hand` is the hand's own palm and fingers in its bone's frame
const Q1 = new Float64Array(4), Q2 = new Float64Array(4), V1 = new Float64Array(3), V2 = new Float64Array(3);
const across = (v, n) => { const d = v[0] * n[0] + v[1] * n[1] + v[2] * n[2]; return [v[0] - d * n[0], v[1] - d * n[1], v[2] - d * n[2]]; };
function layHand(pose, x, { bone, hand, socket: { normal, grip }, weight }) {
  const into = normal.map((v) => -v), turned = pose.turned[bone];
  fromTo(Q1, rotate(V1, turned, hand.palm), into);
  fromTo(Q2, across(rotate(V2, Q1, rotate(V2, turned, hand.fingers)), into), across(grip, into));
  pose.turn(x, bone, scaled(Q1, qmul(Q1, Q2, Q1), weight));
}
function closeHand(f, pose, { bone, hand, socket: { shape, take }, weight }) {
  const closed = shape && closeFingers(shape, take ?? 'hold', { wrist: Array.from(pose.joint[bone]), basis: palmBasisOf(pose.turned[bone], hand), side: hand.side, size: hand.size });
  if (closed) fingersInto(f, hand.side, closed.fingers, weight);
}
// the hands the reaches laid on sockets this frame (f.laid), turned once every solve has bent the arms (runtime.js), so
// none turns them off again
export function layHands(f) {
  if (!f.laid?.length) return;
  const pose = f.pose.update(f.x, f.body);
  for (const laid of f.laid) { layHand(pose, f.x, laid); closeHand(f, pose, laid); }
  f.laid.length = 0;
}
// how far in a reach is at the move's time: by the layer's blend alone, or as the move does: in from take-off to its
// reach's peak and out by landing, in as its hands go down to the grab and kept, or kept to the release and out by landing
const smooth = (v) => { const t = Math.max(0, Math.min(1, v)); return t * t * (3 - 2 * t); };
const TIMINGS = {
  blend: () => 1,
  peak: ({ t, lead, flight }, { peak }) => (t < peak ? smooth((t - lead) / (peak - lead)) : smooth((lead + flight - t) / (lead + flight - peak))),
  grab: ({ lowered }) => smooth(lowered),
  release: ({ t, lead, flight }, { grab }) => smooth((lead + flight - t) / (lead + flight - grab)),
  strike: ({ t, lead }, { peak }) => (t < peak ? Math.max(0, Math.min(1, (t - lead) / (peak - lead))) ** 2 : smooth(1 - (t - peak - STRIKE.hold) / STRIKE.recoil)),
};
// (s a reach eases off over once its target is gone)
const LOSE = 0.3;
// (a strike's contact held, then its recoil, s)
const STRIKE = { hold: 0.18, recoil: 0.22 };
const timed = (timing, f) => (timing === 'blend' || !f.move ? 1 : TIMINGS[timing](f.move, f.found ?? {}));

defineLayer({
  kind: 'reach', category: 'constraint', stage: 'pose', solves: true, describe: 'A hand or foot to a target, its limb bending as the covariance allows',
  settings: z.object({
    part: z.enum(LIMB_ENDS).default('RightWrist').meta({ description: 'The joint that reaches' }),
    space: z.enum(['character', 'world', 'found', 'socket']).default('character').meta({ description: 'What the target is measured from',
      descriptions: { character: "The character: out to the part's own side, up from the ground, ahead", world: "The world's x, y and z",
        found: "What its rule's situation found (a thing to touch), when the part is the one its move reaches with", socket: 'A socket of the item its rule found or holds' } }),
    target: Vec3.default([0.25, 1.3, 0.45]).meta({ description: 'Where it reaches to (m), in the character\'s frame or the world' }),
    socket: z.string().default('right').meta({ description: 'The item\'s socket it reaches to, for the socket space' }),
    timing: z.enum(Object.keys(TIMINGS)).default('blend').meta({ description: 'How far in it is as its rule\'s move plays',
      descriptions: { blend: 'By its blend alone', peak: "In from take-off to the reach's peak, out by landing", grab: 'In as its hands go down to the grab, then kept', release: 'Kept to the release, out by landing',
        strike: "In quickly, speeding up to the reach's peak, held a moment there, then sprung back: a high five" } }),
    chain: z.number().int().min(1).max(6).default(3).meta({ description: 'How many joints up from it give way' }),
    steps: z.number().int().min(1).max(12).default(6).meta({ description: 'Solver steps a frame' }),
    short: z.number().min(0).max(0.2).default(0).meta({ description: "How far short of a target against a wall the joint stops, m, back toward its limb's root: a wrist stopped short leaves the hand the rest, so fingers touch a button on a wall and the palm stays out of it" }),
    lay: z.boolean().default(true).meta({ description: "A hand is turned too, as far in as it reaches, as its palm says; off, the joint's position alone" }),
    palm: z.enum(['socket', 'ahead']).default('socket').meta({ description: 'Which way Lay turns the palm',
      descriptions: { socket: "Against the item, its fingers along the socket's grip, for the socket space", ahead: 'Ahead to the target, its fingers up: a high five, a push' } }),
  }),
  make: (settings, { skeleton: { names, parents, rest } }) => {
    const { part, timing, chain, steps, short } = settings, bone = names.indexOf(part), root = rootOf(parents, bone, chain), side = Math.sign(rest[root][0]) || 1;
    // (a hand's palm and fingers as the retarget pose has them: palm down, fingers along the forearm)
    const ahead = settings.palm === 'ahead', length = Math.hypot(...rest[bone]);
    const hand = settings.lay && (ahead || settings.space === 'socket') && /Wrist$/.test(part) && length > 0 && { palm: [0, -1, 0], fingers: rest[bone].map((v) => v / length), side: part.startsWith('Right') ? 'Right' : 'Left', size: handScale(length) };
    // (the target `short` m back toward the limb's root, when what stands past it lies within a HAND of it)
    const shortOf = (f, aim, from) => {
      const d = aim.map((v, k) => v - from[k]), l = Math.hypot(...d) || 1, past = aim.map((v, k) => v + d[k] / l * HAND);
      return (f.ground?.(past[0], past[2]) ?? -Infinity) > past[1] ? aim.map((v, k) => v - d[k] / l * Math.min(short, l)) : aim;
    };
    // (a target gone as it reaches, an item another node took from the hand: eased off over LOSE s from where it was)
    let touching = false, lost = null;
    return (f) => {
      const share = f.weight * timed(timing, f), aimed = share > 0 && aimFor(f, settings, side);
      if (aimed) lost = { at: aimed, socket: hand && !ahead ? socketOf(f, settings) : null, k: 1 };
      else if (lost && share > 0) lost.k = Math.max(0, lost.k - f.dt / LOSE); else lost = null;
      const found = aimed || (lost?.k > 0 && lost.at), weight = share * (aimed ? 1 : smooth(lost?.k ?? 0));
      if (!found) { touching = false; return; }
      const joints = f.body.fk(f.x, f.body.position).at, start = joints[bone], aim = short ? shortOf(f, found, joints[root]) : found, goal = start.map((v, k) => v + (aim[k] - v) * weight);
      solveTo(f, [{ bone, target: goal, weight: 1, reach: chain }], steps, 0.5);
      const socket = ahead ? facing(aim, joints[root]) : lost.socket;
      if (hand && socket) (f.laid ??= []).push({ bone, hand, socket, weight });
      f.held.push({ bone, target: goal, weight: 1, reach: chain }); f.marks.push({ at: aim, kind: 'target' });
      if (f.seeing) seeAim(f, f.body.fk(f.x, f.body.position).at[bone], aim);
      const at = f.body.fk(f.x, f.body.position).at[bone], near = Math.hypot(...at.map((v, k) => v - aim[k])) < NEAR;
      if (near && !touching) f.events.push({ kind: 'contact', at: [...aim], part });
      touching = near;
    };
  },
});

// where a point inside a surface goes to be out of it by `margin`: above the ground, else back to where the segment from
// `from` (the limb's root) to it first meets a surface the world answers; null when it is clear
function outOf(world, from, p, margin) {
  const ground = world?.ground?.(p[0], p[2]);
  if (ground !== null && ground !== undefined && p[1] < ground + margin) return [p[0], ground + margin, p[2]];
  const d = p.map((v, k) => v - from[k]), far = Math.hypot(...d), hit = far > 1e-6 && world?.ray?.(from, d, far + margin);
  return hit ? hit.at.map((v, k) => v + (hit.normal[k] ?? 0) * margin) : null;
}
defineLayer({
  kind: 'push-out', category: 'contact', stage: 'pose', solves: true, describe: 'Hands and feet kept out of what they would enter: the ground, or a wall the world answers a ray with',
  settings: z.object({
    parts: z.array(z.enum(LIMB_ENDS)).default(['RightWrist', 'LeftWrist']).meta({ description: 'The joints kept out' }),
    margin: z.number().min(0).max(0.2).default(0.03).meta({ description: 'm kept between a joint and the surface' }),
    chain: z.number().int().min(1).max(6).default(3).meta({ description: 'How many joints up from each give way' }),
    steps: z.number().int().min(1).max(12).default(4).meta({ description: 'Solver steps a frame' }),
  }),
  make: ({ parts, margin, chain, steps }, { skeleton: { names, parents } }) => {
    const bones = parts.map((part) => names.indexOf(part)).filter((b) => b >= 0).map((bone) => [bone, rootOf(parents, bone, chain)]);
    return (f) => {
      if (!f.weight) return;
      const at = f.body.fk(f.x, f.body.position).at;
      const pushes = bones.flatMap(([bone, root]) => {
        const out = outOf(f.world, at[root], at[bone], margin);
        return out ? [{ bone, target: at[bone].map((v, k) => v + (out[k] - v) * f.weight), weight: 1, reach: chain }] : [];
      });
      if (!pushes.length) return;
      solveTo(f, [...pushes, ...f.held], steps, 0.5);
      f.held.push(...pushes); f.marks.push(...pushes.map((p) => ({ at: p.target, kind: 'surface' })));
      for (const p of pushes) seeAim(f, at[p.bone], p.target, 'surface');
    };
  },
});

// ---- the support polygon: the planted points' convex hull on the ground (x, z)
const cross2 = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
function hull(points) {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]), half = (list) => list.reduce((h, q) => { while (h.length >= 2 && cross2(h.at(-2), h.at(-1), q) <= 0) h.pop(); h.push(q); return h; }, []);
  return p.length < 3 ? p : [...half(p).slice(0, -1), ...half(p.reverse()).slice(0, -1)];
}
const nearestOnSegment = (p, a, b) => { const d = [b[0] - a[0], b[1] - a[1]], l = d[0] ** 2 + d[1] ** 2, t = l ? Math.max(0, Math.min(1, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1]) / l)) : 0; return [a[0] + d[0] * t, a[1] + d[1] * t]; };
// where the centre of mass belongs: itself when `margin` or more inside the support, else the nearest point of the
// support's edge, moved in toward its middle by the margin
export function overSupport(points, p, margin) {
  const h = hull(points), mid = h.reduce((c, q) => [c[0] + q[0] / h.length, c[1] + q[1] / h.length], [0, 0]);
  const edges = h.length < 2 ? [[h[0], h[0]]] : h.map((a, i) => [a, h[(i + 1) % h.length]]);
  const near = edges.map(([a, b]) => nearestOnSegment(p, a, b)).reduce((best, q) => (Math.hypot(q[0] - p[0], q[1] - p[1]) < Math.hypot(best[0] - p[0], best[1] - p[1]) ? q : best));
  const inside = h.length >= 3 && h.every((a, i) => cross2(a, h[(i + 1) % h.length], p) >= 0), edge = Math.hypot(near[0] - p[0], near[1] - p[1]);
  if (inside && edge >= margin) return p;
  const toMid = [mid[0] - near[0], mid[1] - near[1]], l = Math.hypot(...toMid), step = Math.min(margin, l);
  return l ? [near[0] + toMid[0] / l * step, near[1] + toMid[1] / l * step] : near;
}

// how far a load carried (at, mass) shifts the body to keep their joint centre of mass where the body's was: back from
// the load by its share of the whole
const counter = (com, load, mass) => (load ? [0, 2].map((k) => (com[k] - load.at[k]) * load.mass / (mass + load.mass)) : [0, 0]);
// a shift kept in the layer's state, moved toward `to` on a spring of half-life `ease` s (at once without one)
function eased(f, key, to, ease) {
  if (!ease || !f.state) return to;
  const kept = (f.state[key] ??= to.map((v) => [v, 0]));
  kept.forEach((xv, k) => springTo(xv, to[k], ease, f.dt));
  return kept.map(([v]) => v);
}

defineLayer({
  kind: 'balance', category: 'secondary', stage: 'pose', solves: true, describe: 'The centre of mass kept over the support, the planted feet\'s polygon: moved inside it when the pose leaves it, by the covariance at the latent point; with a load carried, the body leans against it',
  settings: z.object({
    margin: z.number().min(0).max(0.2).default(0.03).meta({ description: 'm the centre of mass is kept inside the support\'s edge' }),
    steps: z.number().int().min(1).max(8).default(3).meta({ description: 'Solver steps a frame' }),
    mass: z.number().min(1).max(300).default(70).meta({ description: 'The body\'s mass, kg, against a load it carries' }),
    ease: z.number().min(0).max(1).default(0).meta({ description: 'Seconds a shift takes to move half way to a new one as the support or the load changes (a foot planted, a load taken up or set down), on a critically damped spring; 0: at once' }),
  }),
  make: ({ margin, steps, mass, ease }) => (f) => {
    if (!f.weight || !f.support.length) return;
    const com = f.body.centre(f.x), [x, z] = overSupport(f.support.map((p) => [p[0], p[2]]), [com[0], com[2]], margin);
    const [cx, cz] = eased(f, 'load', counter(com, f.load, mass), ease), [sx, sz] = eased(f, 'support', [x - com[0], z - com[2]], ease);
    // (the balance stage keeps the motion's centre, leaned against the load)
    if (f.load && f.centre?.at) f.centre.at = [f.centre.at[0] + cx * f.weight, f.centre.at[1], f.centre.at[2] + cz * f.weight];
    const want = [com[0] + sx + cx, com[2] + sz + cz];
    if (Math.hypot(want[0] - com[0], want[1] - com[2]) < 1e-3) return;
    solveTo(f, [{ com: true, target: [com[0] + (want[0] - com[0]) * f.weight, com[1], com[2] + (want[1] - com[2]) * f.weight], weight: 1 }, ...f.held], steps, 1);
    f.marks.push({ at: [x, f.body.base, z], kind: 'centre' });
    if (f.seeing) { f.see({ kind: 'line', points: [...f.support, f.support[0]], role: 'contact' }); seeAim(f, [com[0], f.body.base, com[2]], [x, f.body.base, z], 'centre'); }
  },
});

import './layers/index.js';
import './nodes/index.js';
