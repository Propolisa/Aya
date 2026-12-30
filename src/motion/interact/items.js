// Items: things a character picks up, carries and puts down (markup tagged item and the Item's id, laid in a level).
// An Item datablock says how big and heavy it is, where the hands go on it (its sockets) and where it is held while
// carried. A pick or put that squats is chosen over one that stoops. A pick walks up to the item and lines up so the recording's hands go to it; on the way down reach layers
// aimed at its sockets draw the hands on, from the lowest point it rides between them, then it is carried, its mass
// shifting the balance; a put sets it down where the recording's hands went lowest.
import { z } from 'zod';
import { defineType } from '../../core/doc.js';
import { defineSituation, within } from '../situations.js';
import { liftOf, stoopOf } from './measure.js';
import { springTo } from '../spring.js';
import { GRIPS } from '../grips.js';
import { partNamed } from '../bones.js';

const Vec3 = z.tuple([z.number(), z.number(), z.number()]);
export const Socket = z.object({
  name: z.string().meta({ description: 'Its name, as a reach layer aims at it' }),
  part: z.enum(['RightWrist', 'LeftWrist', 'RightAnkle', 'LeftAnkle']).default('RightWrist').meta({ description: 'The joint that holds it' }),
  at: Vec3.meta({ description: 'Where it is from the item\'s centre, m: to its right, up, ahead' }),
  normal: Vec3.default([0, 0, 0]).meta({ description: 'The way out of the item\'s surface there, to its right, up, ahead: a hand turned to it lays its palm against it; none: out from the centre' }),
  grip: Vec3.default([0, 0, 0]).meta({ description: 'The way the fingers lie along the surface; none: along the item\'s longest side across the normal' }),
});
// a hand on one side, its fingers along the longer of the side's two edges
const gripOn = (size, side) => {
  const s = side === 'right' ? 1 : -1;
  return { name: side, part: side === 'right' ? 'RightWrist' : 'LeftWrist', at: [s * (size[0] / 2 + 0.07), 0, 0], normal: [s, 0, 0], grip: size[2] >= size[1] ? [0, 0, 1] : [0, -1, 0] };
};
export const socketsFor = (size) => [gripOn(size, 'right'), gripOn(size, 'left')];

export const Item = defineType({
  name: 'Item', collection: 'items',
  describe: 'A thing a character picks up and carries: its size, mass, the sockets its hands go to and where it is held',
  doc: 'A level lays one as markup tagged item and the Item\'s id. Reach layers aim at its sockets (space socket); a balance layer counts its mass while it is carried.',
  schema: z.object({
    size: Vec3.default([0.7, 0.4, 0.45]).meta({ description: 'Width, height and depth, m' }),
    shape: z.enum(['box', 'ball', 'rod']).default('box').meta({ description: 'Its shape as hands close round it', descriptions: { box: 'A box of its size', ball: 'A ball as wide as its width', rod: 'A rod along its longest side, as thick as its width' } }),
    grip: z.enum(GRIPS).default('hold').meta({ description: 'How a hand on one of its sockets takes it (grips.js): hold wraps it, pinch takes it in the fingertips, hook curls round it, flat lays the hand on it' }),
    mass: z.number().min(0).max(200).default(8).meta({ description: 'kg; carried, it shifts the balance' }),
    sockets: z.array(Socket).default(socketsFor([0.7, 0.4, 0.45])).meta({ description: 'Where the hands go on it' }),
    hold: z.object({
      ahead: z.number().default(0.2).meta({ description: 'm in front of the shoulders its near face is carried' }),
      below: z.number().default(0.3).meta({ description: 'm below the shoulders it is carried' }),
      ease: z.number().min(0).max(1).default(0).meta({ description: 'Seconds it takes to move and turn half way to where it is carried, on a critically damped spring that keeps the speed the hands took it up with, riding with the body as it walks and turns; 0: eased there at once, as a first-order lag' }),
    }).default({ ahead: 0.2, below: 0.3, ease: 0 }).meta({ description: 'Where it is carried' }),
  }),
});

// a direction of an item's own frame (right, up, ahead) in the world, the item turned to `yaw` (its right (-cos, sin))
// and tipped `pitch` about its right (its up toward its ahead: an arrow stuck at a slant), and a point of it
const alongItem = (yaw, [right, up, ahead], pitch = 0) => {
  const c = Math.cos(pitch), s = Math.sin(pitch), u = up * c - ahead * s, a = up * s + ahead * c;
  return [-Math.cos(yaw) * right + Math.sin(yaw) * a, u, Math.sin(yaw) * right + Math.cos(yaw) * a];
};
export const onItem = ({ at, yaw, pitch }, v) => alongItem(yaw, v, pitch).map((d, k) => at[k] + d);
// an item where it is as a shape hands close round (grips.js): a box, a ball, or a rod along its longest side
export function shapeOf(thing) {
  const { size, shape } = thing.type, axes = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((v) => alongItem(thing.yaw ?? 0, v, thing.pitch));
  if (shape === 'ball') return { kind: 'ball', centre: thing.at, radius: size[0] / 2 };
  if (shape === 'rod') { const k = [0, 1, 2].reduce((m, j) => (size[j] > size[m] ? j : m), 0), h = size[k] / 2; return { kind: 'rod', from: onItem(thing, axes.map((_, j) => (j === k ? -h : 0))), to: onItem(thing, axes.map((_, j) => (j === k ? h : 0))), radius: size[0 === k ? 1 : 0] / 2 }; }
  return { kind: 'box', centre: thing.at, axes, half: size.map((v) => v / 2) };
}
const unit = (v) => { if (!v) return null; const l = Math.hypot(...v); return l > 1e-9 ? v.map((c) => c / l) : null; };
// a socket's frame, where none is given: out from the centre, and along the item's longest side across that
function frameOf({ at, normal = [0, 0, 0], grip = [0, 0, 0] }, size) {
  const out = unit(normal) ?? unit(at) ?? [0, 0, 1], across = [0, 1, 2].filter((k) => Math.abs(out[k]) < 0.5).sort((a, b) => size[b] - size[a])[0] ?? 2;
  return { normal: out, grip: unit(grip) ?? [0, 1, 2].map((k) => +(k === across)) };
}
// a socket of an item in the world: the joint that holds it, where (target), the way out of the surface there and the
// fingers' way along it
export function socketAt(thing, name) {
  const k = thing.type?.sockets.find((s) => s.name === name); if (!k) return null;
  const { normal, grip } = frameOf(k, thing.type.size), yaw = thing.yaw ?? 0;
  return { part: k.part, target: onItem(thing, k.at), normal: alongItem(yaw, normal, thing.pitch), grip: alongItem(yaw, grip, thing.pitch), shape: shapeOf(thing), take: thing.type.grip };
}

// the hands an item has sockets for and the point between those sockets, which the recording's same hands line up with
// (an arrow's right hand on its shaft; a crate's two hands about its middle), and its centre's way from there; both
// hands and its centre where it has none
const WRISTS = ['RightWrist', 'LeftWrist'];
function handsOn(thing, type = thing.type) {
  const sockets = type.sockets.filter((k) => WRISTS.includes(k.part)), offset = [0, 1, 2].map((j) => sockets.reduce((sum, k) => sum + k.at[j], 0) / (sockets.length || 1));
  return { parts: sockets.length ? [...new Set(sockets.map((k) => k.part))] : WRISTS, at: onItem(thing, offset), back: alongItem(thing.yaw ?? 0, offset, thing.pitch).map((v) => -v) };
}

// the items near the body: those it moved where it left them, the rest where the level laid them
function itemsNear(s, world, far) {
  const laid = (world?.markup?.(s.at, far) ?? []).filter((m) => m.tags.includes('item') && m.centre && !s.things?.[m.name])
    .map((m) => ({ name: m.name, item: m.tags.find((t) => s.catalog?.[t]), at: m.centre, yaw: m.yaw ?? 0, pitch: m.pitch ?? 0 }));
  return [...laid, ...Object.entries(s.things ?? {}).map(([name, t]) => ({ name, ...t }))].filter((t) => t.item && !t.held && !t.taken)
    .map((t) => ({ ...t, type: s.catalog[t.item], distance: Math.hypot(t.at[0] - s.at[0], t.at[2] - s.at[2]) })).filter((t) => t.distance <= far);
}

defineSituation({
  kind: 'item', label: 'Item', describe: 'An item on the ground within the distance, the hands free',
  find(s, rule, world) {
    if (!world || s.seated || s.carrying) return null;
    const near = itemsNear(s, world, rule.distance).filter((t) => within(t.at[1] - s.base, rule.height)).sort((a, b) => a.distance - b.distance)[0];
    return near ? { thing: near, distance: near.distance } : null;
  },
  target: ({ thing }) => ({ name: thing.name, at: thing.at }),
  cost: (m, s, { thing }) => { const hands = handsOn(thing); return Math.abs(liftOf(s.model, m, hands.parts).at[1] - (hands.at[1] - s.base)) + 2 * stoopOf(s.model, m); },
  spot({ thing }, m, s) {
    const hands = handsOn(thing), { at: [ahead, , left], t } = liftOf(s.model, m, hands.parts), to = hands.at;
    const reach = Math.hypot(ahead, left), away = [s.at[0] - to[0], s.at[2] - to[2]], l = Math.hypot(...away) || 1;
    const at = [to[0] + away[0] / l * reach, to[2] + away[1] / l * reach];
    return { at, from: at, heading: Math.atan2(to[0] - at[0], to[2] - at[1]) - Math.atan2(left, ahead), grab: t };
  },
});

defineSituation({
  kind: 'carrying', label: 'Carrying', describe: 'An item held in the hands',
  find: (s) => (s.carrying ? { thing: s.carrying } : null),
  target: ({ thing }) => ({ name: thing.name, at: thing.at, using: true }),
  cost: (m, s, { thing }) => Math.abs(liftOf(s.model, m).at[1] - thing.type.size[1] / 2) + 2 * stoopOf(s.model, m),
  spot({ thing }, m, s) {
    const { at: [ahead, , left], t } = liftOf(s.model, m), h = s.heading, x = s.at[0] + Math.sin(h) * ahead + Math.cos(h) * left, z = s.at[2] + Math.cos(h) * ahead - Math.sin(h) * left;
    return { set: [x, s.world.ground(x, z) + thing.type.size[1] / 2, z], grab: t };
  },
});

const smooth = (v) => { const t = Math.max(0, Math.min(1, v)); return t * t * (3 - 2 * t); };
// (the points' midpoint)
const mid = (...p) => p[0].map((_, k) => p.reduce((sum, q) => sum + q[k], 0) / p.length);
// where a carried item's centre belongs: its near face in front of the shoulders, below them, turned with the torso
function carryPoint(joints, model, { hold, size }) {
  const [r, l] = ['RightShoulder', 'LeftShoulder'].map((n) => joints[partNamed(model.skeleton, n)]), right = [r[0] - l[0], r[2] - l[2]], n = Math.hypot(...right) || 1;
  const ahead = [right[1] / n, -right[0] / n], c = mid(r, l);
  const out = hold.ahead + size[2] / 2;
  return { at: [c[0] + ahead[0] * out, c[1] - hold.below, c[2] + ahead[1] * out], yaw: Math.atan2(ahead[0], ahead[1]) };
}

// the items moved a frame (`s.things` by name, `s.carrying` the one held): a pick's item rides between the hands from
// its grab on and is then held; a held one eases to where it is carried before the chest, in the chest's frame; a put's
// item eases from the hands to where it is set and is let go there, as far down as the recording's hands have gone.
// `move` is the move playing ({ action, t, lowered, found, spot }, or null), `ease` s a carried item takes to follow
export function moveItems(s, catalog, move, joints, model, dt, ease = 0.05) {
  const k = 1 - Math.exp(-dt / ease);
  // (a thing a node took is gone from the world: its pick goes on with empty hands; else it rides its hands)
  if (move?.action === 'pick' && move.t >= move.spot.grab && !s.things[move.found.thing.name]?.taken) {
    const { name, item, yaw, pitch } = move.found.thing, { parts, back } = handsOn({ ...move.found.thing, at: [0, 0, 0] }, catalog[item]);
    const at = mid(...parts.map((n) => joints[partNamed(model.skeleton, n)])).map((v, j) => v + back[j]), was = s.things[name]?.held && s.things[name].at;
    s.things[name] = { item, at, yaw, pitch, held: true, speed: was ? at.map((v, i) => (v - was[i]) / dt) : [0, 0, 0], turning: 0 }; s.carrying = name;
  }
  const held = s.carrying && s.things[s.carrying];
  if (move?.action === 'put' && held) {
    held.from ??= [...held.at];
    held.at = held.from.map((v, i) => v + (move.spot.set[i] - v) * smooth(move.lowered));
    if (move.t >= move.spot.grab) { s.things[s.carrying] = { item: held.item, at: [...move.spot.set], yaw: held.yaw }; s.carrying = null; }
    return;
  }
  if (held && move?.action !== 'pick') {
    const { hold } = catalog[held.item], to = carryPoint(joints, model, catalog[held.item]);
    // (how far it is from there, in the chest's frame, eased out: it rides with the body as it walks and turns)
    held.off ??= inChest(held.at.map((v, i) => v - to.at[i]), to.yaw);
    held.drift ??= inChest(held.speed ?? [0, 0, 0], to.yaw);
    held.turn ??= Math.atan2(Math.sin(held.yaw - to.yaw), Math.cos(held.yaw - to.yaw));
    if (!hold.ease) { held.off = held.off.map((v) => v * (1 - k)); held.turn = 0; }
    else {
      const spring = (x, speed) => { const xv = [x, speed]; springTo(xv, 0, hold.ease, dt); return xv; };
      held.off = held.off.map((v, i) => { const [x, v1] = spring(v, held.drift[i]); held.drift[i] = v1; return x; });
      [held.turn, held.turning] = spring(held.turn, held.turning ?? 0);
    }
    const off = fromChest(held.off, to.yaw);
    held.at = to.at.map((v, i) => v + off[i]); held.yaw = to.yaw + held.turn;
  }
}
// a world offset in the chest's frame turned to `yaw` (across, up, ahead), and back
const inChest = (v, yaw) => [v[0] * Math.cos(yaw) - v[2] * Math.sin(yaw), v[1], v[0] * Math.sin(yaw) + v[2] * Math.cos(yaw)];
const fromChest = (v, yaw) => [v[0] * Math.cos(yaw) + v[2] * Math.sin(yaw), v[1], -v[0] * Math.sin(yaw) + v[2] * Math.cos(yaw)];
