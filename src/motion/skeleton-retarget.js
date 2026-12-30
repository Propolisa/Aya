// Unreal's IK Retargeter for Aya: the canonical skeleton's motion played on a character's Skeleton. Both stand in their
// retarget pose; each mapped bone takes its canonical bone's turn from that pose, in the world (per-chain rotation
// transfer); the hips' height over the feet scales with the legs' length; each chain with IK has its goal placed where
// the motion's is (feet always, pivoting on the heel or the ball as the motion's foot does; hands while they touch),
// the two bones above it bending in the plane they bend in. Positions are in the engine's world as worldPose gives
// them, quaternions [w, x, y, z]; the canonical rest is taken there as worldPose takes poses (handedness.js), and a rig's
// model space by `toWorld` (an engine adapter gives its bound root's; a glTF read as it is is canonical-handed), so each
// bone follows the canonical bone of its name.
import { qmul, qconj, qrot, qlog, qexp } from '../corpus/analysis.js';
import { proportioned, reproportioned, reproportionedBones, sideOf, limbOf, FINGER_CHAINS, canonicalSkeleton, mapOf, presets } from './skeleton.js';
import { springTo } from './spring.js';
import { TO_ENGINE } from './handedness.js';
import { FINGERS, palmBasis, fromBasis, basis, torsoOf, hipsOf, mid } from '../mocap/solve.js';
import { characterTargets, heldOn, wristOf, HEAD_HEIGHT } from '../mocap/contacts.js';

// SOFT: share of a limb its reach eases over near full extension (Nicholas' soft IK); POLE: m off straight under which
// a limb's bend leans to its pole, all of POLE when straight; HAND: m a wrist over the surface under it still touches it, fading out by HAND_FADE
const SOFT = 0.02, POLE = 0.05, HAND_FADE = 0.25;
export const HAND = 0.12;
// NEAR: m over its standing height a foot is still near the ground, then lifted: it pivots and holds the hips down only near
const NEAR = [0.03, 0.08];
// PIVOT: m/s faster the heel moves than the ball for the ball to be the pivot; LET_GO: s a hold takes to let go halfway;
// JUMP: m a foot moves in a frame that is a cut, not a step; HOLD: m a hold may keep a foot from the motion's
const PIVOT = 0.1, LET_GO = 0.12, JUMP = 0.5, HOLD = 0.08;
// STILL: m/s the stiller point moves under which the foot is held, fading out by the second
const STILL = [0.5, 1];
// RISE: s the hips take to come halfway back up once the feet let them; SHRUG: rad a collar may turn to help a hand reach
const RISE = 0.08, SHRUG = 0.45;
// GRIP: s a hand takes to go halfway to holding a surface it touches, or letting go (a layer's hold blends its own way)
const GRIP = 0.05;
// TREAD: s a foot takes to go halfway to bearing the hips down as it touches down, or to letting them go
const TREAD = 0.03;
// STRAIGHT: sine of a limb's bend under which its bend plane is kept from the frame before; BEND_EASE: s it still follows in
const STRAIGHT = 0.2, BEND_EASE = 0.05;
// PINCH: the gap between thumb and index tips, over the palm's length, under which they are held together fully, and
// over which not at all
const PINCH = [0.25, 0.45];

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], scale = (a, s) => a.map((v) => v * s);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(...a), unit = (a) => { const l = len(a); return l > 1e-9 ? scale(a, 1 / l) : null; };
const lerp = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t), clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const angle = (a, b) => Math.acos(clamp(dot(unit(a) ?? [0, 0, 0], unit(b) ?? [0, 0, 0]), -1, 1));
const smooth = (t) => { const s = clamp(t, 0, 1); return s * s * (3 - 2 * s); };
export const about = (axis, rad) => { const s = Math.sin(rad / 2); return [Math.cos(rad / 2), axis[0] * s, axis[1] * s, axis[2] * s]; };
// the shortest turn taking direction a to b
export const arc = (a, b) => { const u = unit(a), v = unit(b), c = cross(u, v), w = 1 + dot(u, v); return w < 1e-9 ? about(unit(cross(u, Math.abs(u[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), Math.PI) : norm([w, ...c]); };
const norm = (q) => { const l = Math.hypot(...q); return q.map((v) => v / l); };
const toWxyz = ([x, y, z, w]) => [w, x, y, z], toXyzw = ([w, x, y, z]) => [x, y, z, w];

// a rotation under a change of space (rows of an orthonormal matrix, a mirror allowed): M R M^T
const matOf = ([w, x, y, z]) => [[1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y)], [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)], [2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)]];
const mul = (A, B) => A.map((r) => [0, 1, 2].map((j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
const transpose = (A) => [0, 1, 2].map((i) => A.map((r) => r[i]));
const apply = (A, v) => A.map((r) => dot(r, v));
function quatOf(m) {
  const t = m[0][0] + m[1][1] + m[2][2];
  if (t > 0) { const s = 2 * Math.sqrt(1 + t); return [s / 4, (m[2][1] - m[1][2]) / s, (m[0][2] - m[2][0]) / s, (m[1][0] - m[0][1]) / s]; }
  if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) { const s = 2 * Math.sqrt(1 + m[0][0] - m[1][1] - m[2][2]); return [(m[2][1] - m[1][2]) / s, s / 4, (m[0][1] + m[1][0]) / s, (m[0][2] + m[2][0]) / s]; }
  if (m[1][1] > m[2][2]) { const s = 2 * Math.sqrt(1 + m[1][1] - m[0][0] - m[2][2]); return [(m[0][2] - m[2][0]) / s, (m[0][1] + m[1][0]) / s, s / 4, (m[1][2] + m[2][1]) / s]; }
  const s = 2 * Math.sqrt(1 + m[2][2] - m[0][0] - m[1][1]); return [(m[1][0] - m[0][1]) / s, (m[0][2] + m[2][0]) / s, (m[1][2] + m[2][1]) / s, s / 4];
}
const changeSpace = (M, q) => quatOf(mul(mul(M, matOf(q)), transpose(M)));

// a Skeleton's rest in the world: each bone's position and rotation, its offset from its parent in the parent's frame
// and its rotation in the parent's, and the bones below each
function restOf(skeleton, toWorld) {
  const { bones } = skeleton, P = bones.map((b) => apply(toWorld, b.at)), Q = bones.map((b) => changeSpace(toWorld, toWxyz(b.rotation)));
  const offset = bones.map((b, i) => (b.parent < 0 ? [0, 0, 0] : qrot(qconj(Q[b.parent]), sub(P[i], P[b.parent]))));
  const local = bones.map((b, i) => (b.parent < 0 ? Q[i] : qmul(qconj(Q[b.parent]), Q[i])));
  const below = bones.map((_, i) => bones.reduce((out, b, j) => (out.includes(b.parent) ? [...out, j] : out), [i]));
  return { names: bones.map((b) => b.name), parents: bones.map((b) => b.parent), P, Q, offset, local, below, floor: toWorld[1][1] * skeleton.floor };
}
const indexer = (rest) => (name) => rest.names.indexOf(name);

// the body's axes at rest: up, ahead as the feet point, and across
function axesOf(rest, chains) {
  const at = (n) => rest.P[rest.names.indexOf(n)], up = [0, 1, 0];
  const feet = ['left_leg', 'right_leg'].map((id) => chains[id].bones).map((b) => sub(at(b.at(-1)), at(b.at(-2))));
  const ahead = unit(sub(add(...feet), scale(up, dot(add(...feet), up))));
  return { up, ahead, across: cross(up, ahead) };
}

// a pose ({ P, Q }) with bone i turned by r about its joint, the bones below it with it
function turn(rest, pose, i, r) {
  for (const j of rest.below[i]) { pose.Q[j] = qmul(r, pose.Q[j]); if (j !== i) pose.P[j] = add(pose.P[i], qrot(r, sub(pose.P[j], pose.P[i]))); }
}
// a limb's upper, middle and goal bones, and the bone past its goal (the toe), by index
function limbBones(rest, chain) {
  const ix = indexer(rest), bones = chain.bones.map(ix), g = bones.indexOf(ix(chain.goal));
  return g < 2 ? null : { root: g > 2 ? bones[0] : -1, upper: bones[g - 2], mid: bones[g - 1], goal: bones[g], past: bones[g + 1] ?? -1 };
}

// the retarget pose: the rest, its pelvis, spine and neck as modelled, or as its preset says its rigs stand (the
// canonical as the corpus stands: each bone pointing at the next at the preset's lean, the head kept facing as
// modelled), so each skeleton stands as its own idles do; each limb turned to the pose's directions (the upper and
// middle bones along the limb, the foot turned to point ahead), then each chain's offset
const DEG = Math.PI / 180;
function retargetPoseOf(rest, skeleton, axes) {
  const pose = { P: rest.P.map((p) => [...p]), Q: rest.Q.map((q) => [...q]) }, { up, ahead, across } = axes, ix = indexer(rest);
  const neutral = presets.get(skeleton.preset)?.neutral;
  if (neutral) stand(rest, pose, skeleton, neutral, axes);
  for (const [id, chain] of Object.entries(skeleton.chains)) {
    const limb = limbBones(rest, chain); if (!limb) continue;
    const out = scale(across, Math.sign(dot(sub(pose.P[limb.upper], pose.P[ix(chain.bones[0])]), across)) || 1);
    const along = limbOf(id) === 'leg' ? scale(up, -1) : skeleton.retarget.pose === 'A' ? unit(sub(out, up)) : out;
    for (const [a, b] of [[limb.upper, limb.mid], [limb.mid, limb.goal]]) turn(rest, pose, a, arc(sub(pose.P[b], pose.P[a]), along));
    if (limb.past >= 0 && limbOf(id) === 'leg') {
      const toe = sub(pose.P[limb.past], pose.P[limb.goal]), level = sub(toe, scale(up, dot(toe, up)));
      turn(rest, pose, limb.goal, arc(level, ahead));
    }
  }
  for (const [id, [x, y, z]] of Object.entries(skeleton.retarget.offsets)) {
    const chain = skeleton.chains[id]; if (!chain?.bones.length) continue;
    const limb = limbBones(rest, chain), bone = limb ? limb.upper : ix(chain.bones[0]), side = sideOf(id) || 1;
    turn(rest, pose, bone, qmul(qmul(about(across, x * DEG), about(up, y * DEG * side)), about(ahead, z * DEG * side)));
  }
  return pose;
}

// a pose's pelvis, spine and neck stood at a preset's leans (each bone's bend forward from the one before, degrees),
// the head kept facing as modelled
function stand(rest, pose, skeleton, neutral, { up, ahead }) {
  const preset = presets.get(skeleton.preset), ix = indexer(rest);
  const axial = ['pelvis', 'spine', 'head'].flatMap((id) => (skeleton.chains[id]?.bones ?? []).map((name, k) => ({ i: ix(name), bend: neutral[preset.chains[id]?.[k]] ?? 0 }))).filter(({ i }) => i >= 0);
  let lean = 0;
  for (const [k, { i, bend }] of axial.slice(0, -1).entries()) {
    lean += bend * DEG;
    turn(rest, pose, i, arc(sub(pose.P[axial[k + 1].i], pose.P[i]), add(scale(up, Math.cos(lean)), scale(ahead, Math.sin(lean)))));
  }
  const head = axial.at(-1)?.i;
  if (head !== undefined) turn(rest, pose, head, qmul(rest.Q[head], qconj(pose.Q[head])));
}

// the neutral hand: each finger joint bent toward the palm (down, in the retarget pose) by the hand's curl
function neutralHand(rest, pose, skeleton, axes) {
  const local = rest.local.map((q) => [...q]), ix = indexer(rest);
  for (const id of FINGER_CHAINS) {
    const chain = skeleton.chains[id]; if (!chain) continue;
    const by = (id.endsWith('thumb') ? skeleton.hand.thumb : skeleton.hand.curl) * DEG;
    for (const name of chain.bones) {
      const i = ix(name), child = rest.parents.indexOf(i), along = child >= 0 ? sub(pose.P[child], pose.P[i]) : null; if (!along) continue;
      const axis = unit(cross(along, scale(axes.up, -1))); if (!axis) continue;
      local[i] = qmul(local[i], about(qrot(qconj(pose.Q[i]), axis), by));
    }
  }
  return local;
}

const slerp = (a, b, t) => qmul(a, qexp(qlog(qmul(qconj(a), b)).map((v) => v * t)));
// each bone of a chain whose bone count differs from the canonical chain's: the canonical bones either side of its share
// of its chain's length (joint to joint, in the retarget poses) and how far it lies from the first toward the second
function spreadOf(source, from, fromPose, skeleton, to, toPose, pair) {
  const shares = (rest, pose, bones) => { const ix = bones.map((n) => rest.names.indexOf(n)), along = ix.map((b, j) => (j ? len(sub(pose.P[b], pose.P[ix[j - 1]])) : 0)).map(((sum) => (d) => (sum += d))(0)); return ix.map((b, j) => ({ b, at: along[j] / (along.at(-1) || 1) })); };
  const out = new Map();
  for (const [id, chain] of Object.entries(skeleton.chains)) {
    const canon = source.chains[id]; if (!canon || canon.bones.length === chain.bones.length || chain.bones.length < 2 || !chain.bones.every((n) => pair[to.names.indexOf(n)] >= 0)) continue;
    const there = shares(from, fromPose, canon.bones);
    for (const { b, at } of shares(to, toPose, chain.bones)) {
      const next = Math.max(1, there.findIndex((c) => c.at >= at - 1e-9)), [a, z] = [there[next - 1], there[next]];
      out.set(b, { a: a.b, b: z.b, t: clamp((at - a.at) / Math.max(1e-9, z.at - a.at), 0, 1) });
    }
  }
  return out;
}

// a character's Skeleton bound to the canonical skeleton ({ names, parents, rest }, as a model file has it): pose(world)
// retargets one canonical pose. toWorld: the rows turning the character's model space into the motion's world.
export function bindRetarget(skeleton, canonical, { toWorld = TO_ENGINE } = {}) {
  // (the skeleton the motion is on: a character's own, as a node pipeline plays it, else Aya's canonical one; the map
  // onto a character's own found by its chains)
  const source = canonical.block ?? canonicalSkeleton(canonical), from = restOf(source, TO_ENGINE), shaped = proportioned(skeleton), to = restOf(shaped, toWorld);
  if (canonical.block) skeleton = { ...skeleton, map: mapOf(skeleton.chains, source) };
  const fromAxes = axesOf(from, source.chains), toAxes = axesOf(to, skeleton.chains);
  const fromPose = retargetPoseOf(from, source, fromAxes), toPose = retargetPoseOf(to, skeleton, toAxes);
  const pair = to.names.map((name) => (skeleton.map[name] ? from.names.indexOf(skeleton.map[name]) : -1));
  const local = neutralHand(to, toPose, skeleton, toAxes), spread = skeleton.retarget.spread === 'mapped' ? new Map() : spreadOf(source, from, fromPose, skeleton, to, toPose, pair);
  const height = (rest, i, floor) => rest.P[i][1] - floor;

  // the legs: the height of their roots' midpoint over the feet scales with their length, hip joint to ankle
  const hips = to.names.indexOf(skeleton.chains.pelvis.bones[0]), legSpan = (rest, leg) => len(rest.offset[leg.mid]) + len(rest.offset[leg.goal]);
  const legs = (rest, chains) => ['left_leg', 'right_leg'].map((id) => limbBones(rest, chains[id]));
  const fromLegs = legs(from, source.chains), toLegs = legs(to, skeleton.chains), ratio = legSpan(to, toLegs[0]) / legSpan(from, fromLegs[0]);
  const ankle = { from: height(from, fromLegs[0].goal, from.floor), to: height(to, toLegs[0].goal, to.floor) };
  const middle = (P, [l, r]) => scale(add(P[l.upper], P[r.upper]), 0.5), roots = qrot(qconj(toPose.Q[hips]), sub(middle(toPose.P, toLegs), toPose.P[hips]));

  // each chain with IK: its bones, the canonical goal and past bone it follows, their heights at rest and its pole
  const limbs = Object.entries(skeleton.chains).flatMap(([id, chain]) => {
    const limb = chain.ik !== 'off' && limbBones(to, chain); if (!limb || pair[limb.goal] < 0) return [];
    const goal = pair[limb.goal], past = limb.past >= 0 ? pair[limb.past] : -1, leg = limbOf(id) === 'leg';
    const pole = qrot(qconj(toPose.Q[limb.mid]), scale(toAxes.ahead, leg ? 1 : -1));
    return [{ id, ...limb, ik: chain.ik, leg, source: { goal, past, name: from.names[goal] }, pole, reach: len(to.offset[limb.mid]) + len(to.offset[limb.goal]),
      rise: { goal: height(to, limb.goal, to.floor) - height(from, goal, from.floor), past: past >= 0 ? height(to, limb.past, to.floor) - height(from, past, from.floor) : 0 },
      rest: { goal: height(from, goal, from.floor), past: past >= 0 ? height(from, past, from.floor) : 0 } }];
  });
  const feet = limbs.filter((l) => l.leg), arms = limbs.filter((l) => !l.leg), eased = skeleton.retarget.release !== 'cut';
  const bends = new Map();
  let held = feet.map(() => null), sink = [0, 0], raise = null, grips = arms.map(() => [0, 0]), treads = feet.map(() => [0, 0]);

  // the canonical pose's world rotations ([x, y, z, w], as worldPose gives them) and joints, retargeted: the character's
  // world pose and its bones' local rotations in its model space. ground: a height or (x, z) => height; contacts: how
  // firmly the motion holds each canonical limb end to a target (0 to 1), by name; dt: s since the pose before
  function pose({ joints, rotations }, { ground = 0, contacts = {}, hands = null, dt = 1 / 60 } = {}) {
    const groundAt = typeof ground === 'function' ? (p) => ground(p[0], p[2]) ?? 0 : () => ground, G = [], P = [];
    const turns = rotations.map(toWxyz), delta = (k) => qmul(turns[k], qconj(fromPose.Q[k]));
    to.names.forEach((_, i) => {
      const p = to.parents[i], k = pair[i], between = spread.get(i);
      G[i] = between ? qmul(slerp(delta(between.a), delta(between.b), between.t), toPose.Q[i]) : k >= 0 ? qmul(delta(k), toPose.Q[i]) : p < 0 ? to.Q[i] : qmul(G[p], local[i]);
    });
    // (the hips: the legs' roots where the canonical ones are, their height over the lower foot's floor scaled with the
    // legs while a foot is near the ground, raised as much in the air, so a flight keeps its arc; lowered as far as a
    // held foot's goal needs to be within its leg's reach, as stretched as the motion's leg. A foot is held while down in the motion's contacts, or near the
    // ground when it has none.)
    const near = feet.map((l) => nearGround(l, joints, groundAt)), grounded = Math.max(...near), m = middle(joints, fromLegs);
    const floor = Math.min(...feet.flatMap((l) => [joints[l.source.goal][1] - l.rest.goal, ...(l.source.past >= 0 ? [joints[l.source.past][1] - l.rest.past] : [])]));
    const scaled = floor + ankle.to + (m[1] - floor - ankle.from) * ratio - m[1];
    raise = raise === null ? scaled : raise + (scaled - raise) * grounded;
    const hipsAt = sub([m[0], m[1] + raise, m[2]], qrot(G[hips], roots));
    const place = () => to.names.forEach((_, i) => { const p = to.parents[i]; P[i] = i === hips ? hipsAt : p < 0 ? to.P[i] : add(P[p], qrot(G[p], to.offset[i])); });
    place();
    const down = (l) => Math.max(contacts[l.source.name] ?? -1, contacts[from.names[l.source.past]] ?? -1), planted = feet.map((l, f) => (down(l) < 0 ? near[f] : down(l)));
    const firm = feet.map((_, f) => { springTo(treads[f], planted[f], TREAD, dt); return clamp(treads[f][0], 0, 1); });
    const goals = feet.map((l, f) => hold(f, l, joints, G, add(joints[l.source.goal], [0, l.rise.goal, 0]), eased ? Math.max(planted[f], firm[f]) : planted[f], dt));
    hipsAt[1] -= lower(Math.max(0, ...feet.map((l, f) => held[f].still * firm[f] * drop(sub(goals[f], P[l.upper]), l.reach * Math.max(1 - 2 * SOFT, Math.min(1, stretchOf(l, joints)))))), dt, grounded);
    place();
    feet.forEach((l, f) => { twoBone(G, P, l, goals[f], qrot(G[l.mid], l.pole), dt); place(); });
    const touches = [];
    arms.forEach((l, a) => {
      const wrist = joints[l.source.goal], touching = 1 - smooth((wrist[1] - groundAt(wrist) - HAND) / (HAND_FADE - HAND));
      springTo(grips[a], touching, GRIP, dt);
      const weight = l.ik === 'always' ? 1 : Math.max(contacts[l.source.name] ?? 0, clamp(grips[a][0], 0, 1)), side = sideOf(l.id) > 0 ? 'Left' : 'Right';
      const held = hands?.[side]?.contact && heldHand(G, P, side, hands[side].contact);
      if (!(weight > 1e-3) && !held) return;
      let target = lerp(P[l.goal], wrist, weight);
      if (held) { G[l.goal] = slerp(G[l.goal], held.turn, held.weight); target = lerp(target, held.wrist(G), held.weight); touches.push({ ...held, l }); }
      if (l.root >= 0) { shrug(G, P, l, target); place(); }
      twoBone(G, P, l, target, qrot(G[l.mid], l.pole), dt); place();
    });
    if (hands) { poseFingers(G, hands); place(); pinch(G, P, hands, place); }
    // (each held hand's end brought onto its place as the fingers ended up)
    for (const t of touches) { twoBone(G, P, t.l, add(P[t.l.goal], scale(sub(t.end, t.endOf(P)), t.weight)), qrot(G[t.l.mid], t.l.pole), dt); place(); }
    return { joints: P, rotations: G, local: localsOf(G), hips: P[hips], goals, touches: touches.map(({ side, id, at, weight }) => ({ side, id, at, weight })) };
  }

  // the fingers a pose asks for (`hands`: by side, each finger's bones as directions in the palm's basis, a weight and
  // each finger's `seen` share of it), each finger bone swung from the retarget pose, as the hand has turned, to point
  // that way; eased from the neutral hand by the weight. Bases are found in the engine's axes, the character's right along +x at rest, as the Mocap layer finds them in the person's right, up, ahead.
  const fingered = Object.fromEntries(['Right', 'Left'].flatMap((side) => {
    const id = (part) => `${side.toLowerCase()}_${part}`, hand = to.names.indexOf(skeleton.chains[id('arm')]?.goal);
    const bonesOf = (finger) => (skeleton.chains[id(finger)]?.bones ?? []).map((n) => to.names.indexOf(n)).filter((i) => i >= 0);
    const [index, middle, pinky] = ['index', 'middle', 'pinky'].map((f) => bonesOf(f)[0]), at = toPose.P;
    const palm = hand >= 0 && [index, middle, pinky].every((i) => i !== undefined) && palmBasis(side, { wrist: at[hand], index: at[index], middle: at[middle], pinky: at[pinky] });
    if (!palm) return [];
    const bones = Object.keys(FINGERS).flatMap((finger) => bonesOf(finger).slice(0, 3).flatMap((i, k) => {
      const child = to.parents.indexOf(i); return child < 0 ? [] : [{ i, finger, k, along: sub(at[child], at[i]) }];
    }));
    const driven = new Set(bones.map((b) => b.i)), tipOf = (finger) => { const last = bonesOf(finger).slice(0, 3).at(-1); return last === undefined ? -1 : to.parents.indexOf(last); };
    return [[side, { hand, palm, bones, rest: to.below[hand].filter((j) => j !== hand && !driven.has(j)), chains: { thumb: bonesOf('thumb').slice(0, 3), index: bonesOf('index').slice(0, 3) }, tips: { thumb: tipOf('thumb'), index: tipOf('index') } }]];
  }));
  function poseFingers(G, hands) {
    for (const [side, asked] of Object.entries(hands)) {
      const h = fingered[side]; if (!h || !(asked.weight > 0)) continue;
      const turned = qmul(G[h.hand], qconj(toPose.Q[h.hand]));
      for (const { i, finger, k, along } of h.bones) {
        const d = asked.fingers[finger]?.[k], neutral = qmul(G[to.parents[i]], local[i]); if (!d) { G[i] = neutral; continue; }
        const wanted = qmul(turned, qmul(arc(along, fromBasis(d, h.palm)), toPose.Q[i]));
        G[i] = slerp(neutral, wanted, Math.min(1, asked.weight * (asked.seen?.[finger] ?? 1)));
      }
      for (const j of h.rest) G[j] = qmul(G[to.parents[j]], local[j]);
    }
  }
  // a thumb and index the pose has touching (`pinch`: the tips' gap over the palm's length, under PINCH) bent onto each
  // other (CCD, the thumb onto the index's tip, then the index onto the thumb's), as firmly as the gap is small: an OK sign
  // or a pinch keeps its contact on any hand's proportions
  function pinch(G, P, hands, place) {
    for (const [side, asked] of Object.entries(hands)) {
      const h = fingered[side], firm = h && asked.weight * smooth((PINCH[1] - (asked.pinch ?? 1)) / (PINCH[1] - PINCH[0]));
      if (!(firm > 0) || !h.chains.thumb.length || !h.chains.index.length || h.tips.index < 0 || h.tips.thumb < 0) continue;
      for (const [moved, onto] of [['thumb', 'index'], ['index', 'thumb'], ['thumb', 'index']]) for (const b of [...h.chains[moved]].reverse()) {
        const r = slerp([1, 0, 0, 0], arc(sub(P[h.tips[moved]], P[b]), sub(P[h.tips[onto]], P[b])), firm);
        for (const j of to.below[b]) G[j] = qmul(r, G[j]);
        place();
      }
    }
  }
  // the model's own targets for a hand's contact (contacts.js): its head's frame from its head bone, its head's height to
  // the bone at its top (else HEAD_HEIGHT of its shoulders), its hands' length from wrist to middle knuckle
  const canon = (name) => to.names.findIndex((_, i) => pair[i] === from.names.indexOf(name));
  const body = Object.fromEntries(['LeftShoulder', 'RightShoulder', 'LeftHip', 'RightHip', 'Head'].map((n) => [n, canon(n)])), head = body.Head;
  const top = to.names.map((_, i) => i).filter((i) => to.parents[i] === head && pair[i] < 0).sort((i, k) => toPose.P[k][1] - toPose.P[i][1])[0];
  const shoulders = len(sub(toPose.P[body.LeftShoulder], toPose.P[body.RightShoulder])), headHeight = top !== undefined ? len(sub(toPose.P[top], toPose.P[head])) : HEAD_HEIGHT * shoulders;
  const leftAtRest = unit(sub(toPose.P[body.LeftShoulder], toPose.P[body.RightShoulder]));
  const handOf = (side) => { const h = fingered[side], middle = h?.bones.find((b) => b.finger === 'middle' && b.k === 0)?.i; return h && middle !== undefined ? { ...h, middle, length: len(sub(toPose.P[middle], toPose.P[h.hand])) } : null; };
  const handsOf = { Right: handOf('Right'), Left: handOf('Left') };
  // where a hand held on a target goes on the model: its turn (the hand's fingers and palm the person's way there), its
  // wrist's place for a turn (G) and its end's place; null on a model without a head and hands bound
  function heldHand(G, P, side, contact) {
    const h = handsOf[side]; if (head < 0 || !h || Object.values(body).some((b) => b < 0)) return null;
    const j = Object.fromEntries(Object.entries(body).map(([n, b]) => [n, P[b]])), turned = qmul(G[head], qconj(toPose.Q[head]));
    const up = qrot(turned, toAxes.up), frames = { head: basis(qrot(turned, leftAtRest), up), torso: torsoOf(j), hips: hipsOf(j) };
    const palmAt = (s) => (handsOf[s] ? mid(P[handsOf[s].hand], P[handsOf[s].middle]) : P[fingered[s]?.hand] ?? j.Head);
    const points = characterTargets(j, { Right: palmAt('Right'), Left: palmAt('Left') }, frames, { width: len(sub(j.LeftShoulder, j.RightShoulder)), head: headHeight * len(sub(j.LeftShoulder, j.RightShoulder)) / shoulders });
    const on = heldOn(contact.field, points, frames, h.length, contact.both); if (!on.along || !on.palm) return null;
    const along = arc(h.palm[1], on.along), twist = arc(flat(qrot(along, h.palm[2]), on.along), flat(on.palm, on.along)), turn = qmul(qmul(twist, along), toPose.Q[h.hand]);
    // (each end's place: the index tip's, else the palm's middle; the ends' wrists and places weighted as they are near)
    const endOf = (Pn, tip) => (tip && h.tips.index >= 0 ? Pn[h.tips.index] : mid(Pn[h.hand], Pn[h.middle]));
    const wrist = (Gn) => wristOf(on, (end, tip) => sub(end, qrot(qmul(Gn[h.hand], qconj(toPose.Q[h.hand])), sub(endOf(toPose.P, tip), toPose.P[h.hand]))));
    const share = (f) => wristOf(on, (end, tip) => f(end, tip));
    return { side, id: contact.id, at: points[contact.id], weight: contact.weight, turn, wrist, end: share((end) => end), endOf: (Pn) => share((_, tip) => endOf(Pn, tip)) };
  }
  const flat = (v, n) => sub(v, scale(n, dot(v, n)));
  // how near the ground a canonical foot is, 1 planted to 0 lifted NEAR[1] or more over its height standing
  const nearGround = (l, joints, groundAt) => {
    const lift = (i, rest) => joints[i][1] - groundAt(joints[i]) - rest;
    return 1 - smooth((Math.min(lift(l.source.goal, l.rest.goal), l.source.past >= 0 ? lift(l.source.past, l.rest.past) : Infinity) - NEAR[0]) / (NEAR[1] - NEAR[0]));
  };
  // a foot's goal: the canonical ankle, raised by the difference in ankle heights, and held: while the canonical foot is
  // planted and its stiller point (heel or ball) slower than STILL, the character's foot moves its same point as
  // the canonical foot moves its own, so it rolls and pivots as that does, whatever the feet's lengths; once it lifts,
  // the hold lets go on a spring, never more than HOLD from where the canonical foot goes
  function hold(f, l, joints, G, goal, planted, dt) {
    const was = held[f], heel = joints[l.source.goal], ball = l.source.past >= 0 ? joints[l.source.past] : heel, own = add(goal, l.source.past >= 0 ? qrot(G[l.goal], to.offset[l.past]) : [0, 0, 0]);
    const now = held[f] = { goal, own, heel, ball, offset: was?.offset ?? [[0, 0], [0, 0]], still: 0 };
    if (!was || len(sub(heel, was.heel)) > JUMP) { now.offset = [[0, 0], [0, 0]]; return goal; }
    const level = (v) => [v[0], v[2]], speed = (a, b) => Math.hypot(...level(sub(a, b))) / dt;
    const onBall = smooth((speed(heel, was.heel) - speed(ball, was.ball)) / PIVOT), still = now.still = planted * (1 - smooth((Math.min(speed(heel, was.heel), speed(ball, was.ball)) - STILL[0]) / (STILL[1] - STILL[0])));
    const extra = lerp(level(sub(sub(goal, was.goal), sub(heel, was.heel))), level(sub(sub(own, was.own), sub(ball, was.ball))), onBall);
    now.offset = [0, 1].map((k) => {
      const xv = [...was.offset[k]];
      if (eased) { const kept = clamp(xv[0] - extra[k], -HOLD, HOLD); springTo(xv, 0, LET_GO, dt); const x = xv[0] + (kept - xv[0]) * still; return [x, (x - was.offset[k][0]) / dt]; }
      if (still > 0.5) { const x = clamp(xv[0] - extra[k] * still, -HOLD, HOLD); return [x, (x - xv[0]) / dt]; }
      springTo(xv, 0, LET_GO, dt); return xv;
    });
    return add(goal, [now.offset[0][0], 0, now.offset[1][0]]);
  }
  // the hips lowered at least as far as the feet need, coming back up on a spring once they need less, only while a foot
  // is near the ground (in the air the hips keep the motion's arc); its speed over the real step, as a step shortened by
  // `grounded` would make it fling the hips
  function lower(need, dt, grounded) {
    if (need >= sink[0]) { sink = [need, dt > 0 ? Math.max(0, (need - sink[0]) / dt) : sink[1]]; return need; }
    springTo(sink, need, RISE, dt * grounded); return Math.max(need, sink[0]);
  }
  // how far the motion stretches a limb: its root to its end as a share of its length, as the canonical skeleton has it
  const stretchOf = (l, joints) => len(sub(joints[l.source.goal], joints[pair[l.upper]])) / (len(from.offset[pair[l.mid]]) + len(from.offset[l.source.goal]));
  // how far a limb's root must come down for a goal `d` from it to be within `reach` (0 when it is)
  const drop = ([dx, dy, dz], reach) => { const level = reach * reach - dx * dx - dz * dz; return level > 0 ? Math.max(0, -dy - Math.sqrt(level)) : Math.max(0, -dy); };

  // a limb's root (a collar) turned toward a target its two bones would reach near straight, as far as brings it within
  // easy reach, by SHRUG at most
  function shrug(G, P, { root, upper, mid, goal }, target) {
    const K = P[root], A = P[upper], ease = (len(to.offset[mid]) + len(to.offset[goal])) * (1 - 3 * SOFT), toT = sub(target, K), c = len(sub(A, K)), t = len(toT);
    if (len(sub(target, A)) <= ease || !c || !t) return;
    const axis = unit(cross(sub(A, K), toT)); if (!axis) return;
    const turn = clamp(angle(sub(A, K), toT) - Math.acos(clamp((t * t + c * c - ease * ease) / (2 * c * t), -1, 1)), 0, SHRUG), keep = G[goal], r = about(axis, turn);
    for (const j of to.below[root]) G[j] = qmul(r, G[j]);
    G[goal] = keep;
  }
  // the upper and middle bones each swung from where the motion has it (never rolled about itself) so the goal reaches
  // `target` (eased near full reach, never short of the reach the motion gives it), bending in the plane they bend in, never against the hinge `pole` makes with the middle bone and toward it as the limb straightens; the goal
  // keeps its turn in the world
  function twoBone(G, P, { upper, mid, goal }, target, pole, dt) {
    const A = P[upper], B = P[mid], C = P[goal], a = len(sub(B, A)), b = len(sub(C, B)), soft = SOFT * (a + b), ease = a + b - soft;
    const far = Math.max(Math.abs(a - b) + 1e-4, len(sub(target, A))), reach = Math.max(Math.min(far, len(sub(C, A))), far > ease ? a + b - soft * Math.exp(-(far - ease) / soft) : far);
    const bent = cross(sub(C, A), sub(B, A)), side = unit(cross(sub(C, B), pole)), lean = POLE * Math.max(0, 1 - len(bent) / (len(sub(C, A)) * POLE));
    const found = unit(side ? add(bent, scale(side, Math.max(0, -dot(bent, side)) + lean * len(sub(C, A)))) : bent), aim = unit(sub(target, A)); if (!found || !aim) return;
    const bend = skeleton.retarget.bend === 'kept' ? kept(upper, found, len(bent) / (len(sub(C, A)) * a), dt) : found;
    const across = unit(cross(sub(bend, scale(aim, dot(bend, aim))), aim)); if (!across) return;
    const open = Math.acos(clamp((a * a + reach * reach - b * b) / (2 * a * reach), -1, 1));
    const knee = add(A, scale(add(scale(aim, Math.cos(open)), scale(across, Math.sin(open))), a)), end = add(A, scale(aim, reach));
    G[upper] = qmul(arc(sub(B, A), sub(knee, A)), G[upper]); G[mid] = qmul(arc(sub(C, B), sub(end, knee)), G[mid]);
    for (const j of to.below[upper]) if (pair[j] < 0 && !to.below[goal].includes(j)) G[j] = qmul(G[to.parents[j]], local[j]);
  }

  // a limb's bend plane eased from the one it bent in the frame before as it nears straight (`sine`: of the angle between
  // its upper bone and its reach), where the plane its bones make is ill defined, so a straight knee or elbow never flips
  function kept(upper, found, sine, dt) {
    const was = bends.get(upper), share = Math.max(smooth(sine / STRAIGHT), 1 - Math.exp(-dt / BEND_EASE));
    const bend = was ? unit(lerp(was, found, share)) ?? was : found;
    bends.set(upper, bend);
    return bend;
  }

  // world rotations back in the model's space, each local to its parent (the root bone's parent: the armature)
  const back = transpose(toWorld), armature = toWxyz(skeleton.armature.rotation);
  function localsOf(G) {
    const model = G.map((q) => changeSpace(back, q)), out = new Float32Array(4 * model.length);
    model.forEach((q, i) => out.set(toXyzw(norm(qmul(qconj(to.parents[i] < 0 ? armature : model[to.parents[i]]), q))), 4 * i));
    return out;
  }
  // the hips' position in their parent's space: the armature, or a bone above them at rest (as Rigify's root)
  const above = skeleton.bones[skeleton.bones.findIndex((b) => b.name === to.names[hips])]?.parent ?? -1;
  const holder = above < 0 ? { at: skeleton.armature.at, turn: armature } : { at: skeleton.bones[above].at, turn: toWxyz(skeleton.bones[above].rotation) };
  const hipsLocal = (p) => qrot(qconj(holder.turn), sub(apply(back, p), holder.at)).map((v) => v / skeleton.armature.scale);

  // the bones that sit elsewhere than the model's file has them, and where in their parent's space, for an engine to place once
  const { bones: sits } = shaped, placed = !reproportioned(skeleton) ? [] : reproportionedBones(shaped).map((i) => ({
    name: sits[i].name, at: qrot(qconj(toWxyz(sits[sits[i].parent].rotation)), sub(sits[i].at, sits[sits[i].parent].at)).map((v) => v / skeleton.armature.scale) }));

  const reset = () => { bends.clear(); held = feet.map(() => null); sink = [0, 0]; raise = null; grips = arms.map(() => [0, 0]); treads = feet.map(() => [0, 0]); };
  // a pose as pose() would retarget it now, the binding left as it was (a ghost drawn beside the pose it holds)
  // (fresh: posed as a first pose, as a ghost of another moment is, none of the poses before it carried over)
  function preview(world, options, fresh = false) {
    // (all of it copied deep: a pose updates its springs in place)
    const was = structuredClone({ bends, held, sink, raise, grips, treads });
    try { if (fresh) reset(); return pose(world, options); } finally { ({ held, sink, raise, grips, treads } = was); bends.clear(); was.bends.forEach((v, k) => bends.set(k, v)); }
  }
  // each canonical bone's model bone (-1 where none), and where the model draws each canonical joint for a world pose,
  // posed fresh as a ghost is (the motion's joint where it has no bone)
  const mapped = from.names.map((_, b) => pair.indexOf(b));
  const drawn = (world, options) => { const out = preview(world, options, true); return mapped.map((i, b) => (i >= 0 ? out.joints[i] : world.joints[b])); };
  return { names: to.names, parents: to.parents, hips, ratio, pair, mapped, drawn, limbs, pose, preview, reset, hipsLocal, placed, rest: to, retargetPose: toPose, source: { rest: from, retargetPose: fromPose } };
}

// four numbers of a and b at ao, slerped t of the way, sign matched, into out
function slerpInto(a, b, o, t, out) {
  let d = a[o] * b[o] + a[o + 1] * b[o + 1] + a[o + 2] * b[o + 2] + a[o + 3] * b[o + 3];
  const s = d < 0 ? -1 : 1; d *= s;
  const angle = Math.acos(Math.min(1, d)), sin = Math.sin(angle), wa = sin > 1e-6 ? Math.sin((1 - t) * angle) / sin : 1 - t, wb = s * (sin > 1e-6 ? Math.sin(t * angle) / sin : t);
  for (let k = 0; k < 4; k++) out[o + k] = wa * a[o + k] + wb * b[o + k];
}
// a model's pose drawn t of the way between two retargeted ones (pose()'s out): local turns and world rotations
// slerped, joints and hips carried straight; b's touches
export function posedBetween(a, b, t) {
  if (t >= 1 || !a || a.local.length !== b.local.length) return b;
  const local = new Float32Array(b.local.length), lerp = (p, q) => p.map((v, k) => v + (q[k] - v) * t);
  for (let o = 0; o < local.length; o += 4) slerpInto(a.local, b.local, o, t, local);
  const rotations = b.rotations.map((q, i) => { const out = [0, 0, 0, 0]; slerpInto(a.rotations[i], q, 0, t, out); return out; });
  return { ...b, local, rotations, joints: b.joints.map((p, i) => lerp(a.joints[i], p)), hips: lerp(a.hips, b.hips) };
}
