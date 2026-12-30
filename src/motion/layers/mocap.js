// Mocap: the live camera's pose laid over the motion, its bones turned to the person's (src/mocap)
import { z } from 'zod';
import { defineLayer } from '../stages.js';
import { solveTo } from '../layers.js';
import { chainOf, partNamed } from '../bones.js';
import { CANONICAL_RIGHT, fromEngine } from '../handedness.js';
import { fromCharacter, fromTo, inBone, qmul, rotate, scaled, toCharacter, twoBoneIk } from '../kinematics.js';
import { feed, applied, touched } from '../../mocap/feed.js';
import { PARTS, MODES, MODE_LABELS, MODE_TIPS, PRESETS, GESTURE_TIP, ROOTS, bonesOf, drivenOf, weightsOf } from '../../mocap/match.js';
import { personFrames, personTargets, characterTargets, fieldOf, follow, heldOn, wristOf, endFrom, pointing, HEAD_HEIGHT } from '../../mocap/contacts.js';
import { sure, anatomical, rootOf, rootFilterOf, pointFilter, torsoOf, hipsOf, palmOf, handWay, headWay, inBasis, fromBasis, basis, add, sub, scale, unit, mid, smooth, touching, fingerWays, chestOf, landmarksOf, cross,
  LANDMARKS, PALMS_TOUCH, LIMBS, SIDES, FINGERS, HAND } from '../../mocap/solve.js';

// (HAND_EASE: s a joint's confidence takes to follow the camera's, so a joint lost or found never jumps)
const LEGS = /Hip|Knee|Ankle/, HAND_EASE = 0.15, SIZE_EASE = 60;
// (each limb's joints, root to end: those the camera sees hold the inferred ones in place)
const CHAINS = SIDES.flatMap((s) => [[`${s}Shoulder`, `${s}Elbow`, `${s}Wrist`], [`${s}Hip`, `${s}Knee`, `${s}Ankle`, `${s}Toe`]]);

const lerp = (a, b, k) => add(a, scale(sub(b, a), k));
// what the person's pose asks of the bones, each a direction in the frame of their torso (arms, wrists, head), their
// hips (legs) or their palm (fingers), with how sure the camera is of each (`seen`, 0 to 1); null without a torso
function targetsOf({ body, seen, hands, inFrame, face, placed }) {
  const torso = body && torsoOf(body), hips = body && hipsOf(body); if (!torso || !hips) return null;
  const t = { spine: torso.map((v) => inBasis(v, hips)), limbs: {}, ways: {}, fingers: {}, pinch: {}, seen: {} };
  const least = (...names) => Math.min(...names.map((n) => sure(seen[n] ?? 0)));
  for (const [a, b] of LIMBS) { const d = unit(sub(body[b], body[a])); if (d) { t.limbs[a] = inBasis(d, LEGS.test(a) ? hips : torso); t.seen[a] = least(a, b); } }
  const inTorso = (w) => w && { along: inBasis(w.along, torso), palm: inBasis(w.palm, torso) };
  for (const side of SIDES) { t.ways[`${side}Wrist`] = inTorso(handWay(side, { body, hands })); t.seen[`${side}Wrist`] = hands[side] ? 1 : least(`${side}Wrist`, `${side}Index`, `${side}Pinky`); }
  t.ways.Head = inTorso(headWay({ body })); t.seen.Head = least('Nose', 'LeftEar', 'RightEar');
  // (each foot's place from the hips' middle, in the hips' frame, and its leg's length)
  const pelvis = mid(body.LeftHip, body.RightHip), span = (...n) => n.slice(1).reduce((l, b, k) => l + Math.hypot(...sub(body[b], body[n[k]])), 0);
  t.reach = Object.fromEntries(SIDES.map((side) => [`${side}Ankle`, { at: inBasis(sub(body[`${side}Ankle`], pelvis), hips), length: span(`${side}Hip`, `${side}Knee`, `${side}Ankle`) }]));
  // (each palm's offset from each landmark in shoulder widths, its share by nearness, how surely it touches the chest or
  // face, and the palms' offset from each other and how surely they touch)
  const width = Math.hypot(...sub(body.LeftShoulder, body.RightShoulder)), marks = landmarksOf(body), frames = { torso, hips };
  const palms = Object.fromEntries(SIDES.map((side) => [side, mid(body[`${side}Wrist`], mid(body[`${side}Index`], body[`${side}Pinky`]))]));
  const apart = scale(sub(palms.Right, palms.Left), 1 / width);
  t.palms = { apart: inBasis(apart, torso), touch: 1 - smooth((Math.hypot(...apart) - PALMS_TOUCH[0]) / (PALMS_TOUCH[1] - PALMS_TOUCH[0])) };
  for (const side of SIDES) {
    const offsets = Object.fromEntries(Object.entries(LANDMARKS).map(([name, frame]) => [name, inBasis(scale(sub(palms[side], marks[name]), 1 / width), frames[frame])]));
    const near = Object.fromEntries(Object.entries(offsets).map(([name, o]) => [name, Math.max(Math.hypot(...o), 0.05) ** -4])), all = Object.values(near).reduce((a, b) => a + b);
    const normal = t.ways[`${side}Wrist`]?.palm, touch = (name) => (normal ? touching(name, offsets[name], normal) : 0);
    t.palms[side] = { offsets, near: Object.fromEntries(Object.entries(near).map(([name, v]) => [name, v / all])), touch: { chest: touch('chest'), face: touch('face') } };
  }
  t.reaches = reachesFrom(body, hands, placed, face, palms, width);
  for (const [side, p] of Object.entries(hands)) {
    const palm = palmOf(p, side); if (!palm) continue;
    t.pinch[side] = Math.hypot(...sub(p[FINGERS.thumb[3]], p[FINGERS.index[3]])) / (Math.hypot(...sub(p[HAND.middle], p[HAND.wrist])) || 1);
    const ways = (at) => at.slice(0, -1).map((i, k) => inBasis(unit(sub(p[at[k + 1]], p[i])) ?? [0, 1, 0], palm));
    t.fingers[side] = Object.fromEntries(Object.entries(FINGERS).map(([finger, at]) => [finger, finger === 'thumb' ? ways(at) : fingerWays(at.map((i) => p[i]), p[HAND.wrist], palm)]));
    for (const [finger, at] of Object.entries(FINGERS)) t.seen[`${side}${finger}`] = Math.min(...at.map((i) => inFrame?.[side]?.[i] ?? 1));
  }
  return t;
}
// each target's place in the camera's picture, for the Mocap workspace to show
function pictured({ body, image, face }) {
  if (!body) return null;
  const palms = Object.fromEntries(SIDES.map((side) => [side, mid(image[`${side}Wrist`], mid(image[`${side}Index`], image[`${side}Pinky`]))]));
  return personTargets(image, face?.image, palms, personFrames(image), Math.hypot(...sub(image.LeftShoulder, image.RightShoulder)));
}
// how each hand lies to the person's body, as a field over it (contacts.js): its palm and index tip placed from the
// picture where the camera finds the hand, else its palm from the body's wrist and knuckles
function reachesFrom(body, hands, placed, face, palms, width) {
  const frames = personFrames(body), points = personTargets(body, face && { ...face.world, mesh: face.mesh }, palms, frames, width);
  return Object.fromEntries(SIDES.map((side) => {
    const p = hands[side], at = placed?.[side], wrist = body[`${side}Wrist`], knuckles = mid(body[`${side}Index`], body[`${side}Pinky`]);
    const length = p ? Math.hypot(...sub(p[HAND.middle], p[HAND.wrist])) : Math.hypot(...sub(knuckles, wrist));
    const ends = at ? [mid(at[HAND.wrist], at[HAND.middle]), at[FINGERS.index[3]]] : [palms[side]];
    return [side, frames.head && length > 0 ? fieldOf(side, ends, handWay(side, { body, hands }), points, frames, length, p && pointing(p, length), !!at) : null];
  }));
}
// each direction of `shown` eased toward `wanted` by share k (both shaped as targetsOf's)
const eased = (shown, wanted, k) => {
  if (typeof wanted !== 'object' && typeof wanted !== 'number') return wanted;
  if (typeof wanted === 'number') return shown === undefined ? wanted : shown + (wanted - shown) * k;
  if (Array.isArray(wanted)) return wanted.map((w, i) => eased(shown?.[i], w, k));
  return wanted && Object.fromEntries(Object.entries(wanted).map(([key, w]) => [key, eased(shown?.[key], w, k)]));
};

const Q1 = new Float64Array(4), Q2 = new Float64Array(4), V1 = new Float64Array(3), V3 = new Float64Array(3);
const across = (v, n) => { const d = v[0] * n[0] + v[1] * n[1] + v[2] * n[2]; return [v[0] - d * n[0], v[1] - d * n[1], v[2] - d * n[2]]; };
// the world turn taking a bone's way (a direction and a second one across it) to a wanted way
function orient(out, nowA, nowB, wantA, wantB) {
  fromTo(out, nowA, wantA);
  fromTo(Q2, across(rotate(V3, out, nowB), wantA), across(wantB, wantA));
  return qmul(out, Q2, out);
}

defineLayer({
  kind: 'mocap', category: 'animation', stage: 'pose', solves: true,
  describe: "Motion capture from the live camera (the Mocap workspace's source), laid over the motion: each part of the body its Match takes in follows the person's, by angles (arms and head in the torso's frame, legs in the hips') or by positions (hands and feet placed on the body, the joints between from the covariance), so a hand waves and makes an OK sign while the character walks; what a hand touches (eyes, lips, the other hand) holds on the Character as far as its part puts the gesture first",
  settings: z.object({
    match: z.object({ ...Object.fromEntries(Object.keys(PARTS).map((part) => [part, z.enum(MODES).default(PRESETS.wave.match[part])])),
      gesture: z.object(Object.fromEntries(Object.keys(PARTS).map((part) => [part, z.number().min(0).max(1).default(PRESETS.wave.match.gesture[part])]))).prefault({}),
      follow: z.object(Object.fromEntries(Object.keys(PARTS).map((part) => [part, z.number().min(0).max(1).default(1)]))).prefault({}),
      root: z.enum(Object.keys(ROOTS)).default('place') }).prefault({})
      .meta({ widget: 'mocap-match', description: `How each part of the body follows the person's, as the figure shows it: ${MODES.map((m) => `${MODE_LABELS[m]}: ${MODE_TIPS[m]}`).join('; ')}. ${GESTURE_TIP}` }),
    weights: z.record(z.string(), z.number().min(0).max(1)).default({}).meta({ title: 'Paint Capture', description: 'How much each bone and region of the face follows the camera, painted on the Character or set a part at a time by Body Match; its part\'s Body Match share where none is set' }),
    smoothing: z.number().min(0.05).max(10).default(1.5).meta({ description: "The One Euro filter's cutoff at rest, Hz: lower steadies a still pose more" }),
    response: z.number().min(0).max(100).default(10).meta({ description: "The One Euro filter's speed coefficient: higher follows quick moves with less lag" }),
    ease: z.number().min(0).max(0.5).default(0.05).meta({ description: 'Seconds the pose takes to follow a new camera frame most of the way, so 30 frames a second play smoothly at any rate' }),
    unseen: z.enum(['infer', 'runtime', 'hold']).default('infer').meta({ description: 'What a joint the camera loses (out of the picture, hidden) does, blended by how sure the camera is of it',
      descriptions: { infer: "Takes the most likely place given the joints seen: the motion's covariance at its latent point, conditioned on them (the prior-weighted solve the layers use); a lost finger rests as the neutral hand has it",
        runtime: "Eases back to the motion's own pose", hold: 'Keeps where it was last seen' } }),
    balance: z.enum(['yours', 'character']).default('yours').meta({ title: 'Balance', description: "Whose balance holds the body's centre of mass",
      descriptions: { yours: 'Yours: the body stays as your pose holds it, your knees and feet free to lift', character: "The Character's: its balance keeps its centre of mass over the feet its motion planted, holding them there" } }),
  }),
  make: (s, { skeleton }, { bones } = {}) => {
    const right = CANONICAL_RIGHT, ix = (n) => partNamed(skeleton, n), spine = chainOf(skeleton, 'spine');
    const limbs = LIMBS.map(([a, b]) => [a, ix(a), ix(b)]).filter(([, a, b]) => a >= 0 && b >= 0);
    const length = (b) => Math.hypot(...skeleton.rest[b]);
    // (a wrist's fingers and palm in its own frame as the retarget pose has them: along the forearm, palm down; the head's
    // ahead and up as the mean pose has them)
    const ways = [...SIDES.map((side) => { const b = ix(`${side}Wrist`); return b >= 0 && length(b) > 0 && { name: `${side}Wrist`, b, along: skeleton.rest[b].map((v) => v / length(b)), palm: [0, -1, 0] }; }),
      (() => { const b = ix('Head'); return b >= 0 && { name: 'Head', b, along: inBone(skeleton, b, [0, 0, 1]), palm: inBone(skeleton, b, [0, 1, 0]) }; })()].filter(Boolean);
    // (each canonical bone's mode, from the part of the person it follows: a part painted out is off, one painted in on)
    const driven = drivenOf(s.match, s.weights);
    const modeOf = Object.fromEntries(Object.keys(PARTS).flatMap((part) => bonesOf(part).map((b) => [b, driven[part]])));
    const on = (bone) => (modeOf[bone] ?? 'off') !== 'off' && (!bones || bones.includes(bone));
    const fingered = SIDES.filter((side) => on(`${side}Wrist`));
    // how far each part follows the camera (0 its animation, 1 the person's): scales how sure of its joints the layer is,
    // so every blend the layer makes by that eases the part in; a finger is its hand's
    const partOf = Object.fromEntries(Object.keys(PARTS).flatMap((part) => bonesOf(part).map((b) => [b, part])));
    const handOf = (name) => `${name.startsWith('Left') ? 'Left' : 'Right'}Wrist`;
    // (each bone's weight, a finger its wrist's)
    const painted = weightsOf(s.match, s.weights);
    const followOf = (name) => painted[partOf[name] ? name : handOf(name)] ?? 1;
    const followed = (t) => { if (t) for (const name of Object.keys(t.seen)) t.seen[name] *= followOf(name); return t; };
    const placed = SIDES.flatMap((side) => [[`${side}Shoulder`, `${side}Elbow`, `${side}Wrist`], [`${side}Hip`, `${side}Knee`, `${side}Ankle`]])
      .filter((chain) => modeOf[chain[0]] === 'positions' && on(chain[0])).map((chain) => chain.map(ix)).filter((c) => c.every((b) => b >= 0));
    const positioned = new Set(placed.flatMap((c) => c.slice(0, -1)));
    const named = ['LeftShoulder', 'RightShoulder', 'LeftHip', 'RightHip', 'Head', 'LeftWrist', 'RightWrist'].map((n) => [n, ix(n)]).filter(([, b]) => b >= 0);
    const q = new Float64Array(4), want = new Float64Array(3), now = new Float64Array(3), nowB = new Float64Array(3);
    const world = (out, v, heading) => fromCharacter(out, v, heading, right);
    const framesOf = (pose, heading) => { const j = Object.fromEntries(named.map(([n, b]) => [n, [...toCharacter(new Float64Array(3), pose.joint[b], heading, right)]])); return { j, torso: torsoOf(j), hips: hipsOf(j) }; };
    const chains = CHAINS.filter((names) => modeOf[names[0]] === 'angles' && on(names[0])).map((names) => names.map(ix)).filter((c) => c.every((b) => b >= 0));
    // the unseen joints inferred: each limb's joints the camera sees held where its directions put them (as sure as it is),
    // the prior-weighted solve then placing the rest where the covariance at the latent point finds them most likely
    function infer(f, pose, t, torso, hips, heading, w) {
      const held = chains.flatMap((chain) => {
        let at = [...pose.joint[chain[0]]];
        return chain.slice(1).flatMap((b, k) => {
          const name = skeleton.names[chain[k]], d = t.limbs[name], seen = t.seen[name] ?? 0; if (!d) return [];
          const way = world(new Float64Array(3), fromBasis(d, LEGS.test(name) ? hips : torso), heading), l = Math.hypot(...skeleton.rest[b]);
          at = at.map((v, c) => v + way[c] * l);
          return seen > 0.05 ? [{ bone: b, target: pose.joint[b].map((v, c) => v + (at[c] - v) * w * seen), weight: seen, reach: k + 2, k: w * seen }] : [];
        });
      });
      if (held.length) easedSolve(f, held, Math.max(...held.map((g) => g.k)), 4);
    }
    // the Character's landmarks as the person's, its face the head's middle from its head joint (in shoulder widths, the
    // torso's frame, whose third axis points behind); a palm on the chest lies CHEST ahead of it, on the face on an
    // ellipsoid of HEAD radii round the face, palms together GAP apart; a palm's middle PALM from the wrist
    const FACE = [0, 0.3, -0.15], HEAD = [0.35, 0.4, 0.45], CHEST = 0.33, GAP = 0.09, PALM = 0.12;
    const onHead = (d) => scale(d, 1 / Math.hypot(...d.map((v, k) => v / HEAD[k])));
    // each wrist's goal in the Character's frame: its palm placed from each landmark as the person's is from theirs, scaled
    // by the shoulders' width, the nearest counting most; onto the chest or face as surely as the person's touches it,
    // and onto the other palm as surely as theirs touch
    function wristGoals(t, j, torso, hips) {
      const width = Math.hypot(...sub(j.LeftShoulder, j.RightShoulder)), frames = { torso, hips }, sized = (v) => scale(v, width);
      const marks = { chest: chestOf(j), pelvis: mid(j.LeftHip, j.RightHip), face: add(j.Head, fromBasis(sized(FACE), torso)) };
      const on = { chest: (o) => add(marks.chest, fromBasis(sized([o[0], o[1], -CHEST]), torso)), face: (o) => add(marks.face, fromBasis(sized(onHead(unit(o) ?? [0, 0, -1])), torso)) };
      const palms = Object.fromEntries(SIDES.map((side) => {
        const { offsets, near, touch } = t.palms[side], sure = touch.chest + touch.face;
        const free = Object.keys(LANDMARKS).reduce((p, name) => add(p, scale(add(marks[name], fromBasis(sized(offsets[name]), frames[LANDMARKS[name]])), near[name])), [0, 0, 0]);
        // (on the chest and the face each as surely as it touches, never one then the other)
        if (!(sure > 0)) return [side, free];
        const onBoth = add(scale(on.chest(offsets.chest), touch.chest / sure), scale(on.face(offsets.face), touch.face / sure));
        return [side, lerp(free, onBoth, Math.min(1, sure))];
      }));
      const middle = mid(palms.Right, palms.Left), half = scale(unit(fromBasis(t.palms.apart, torso)) ?? [0, 0, 0], GAP * width / 2);
      palms.Right = lerp(palms.Right, add(middle, half), t.palms.touch); palms.Left = lerp(palms.Left, sub(middle, half), t.palms.touch);
      return Object.fromEntries(SIDES.map((side) => [`${side}Wrist`, sub(palms[side], scale(fromBasis(t.ways[`${side}Wrist`]?.along ?? [0, -1, 0], torso), PALM * width))]));
    }
    // the hands and feet matched by position: hands from the landmarks (wristGoals), feet from the hips' middle as the
    // person's are from theirs, scaled by the legs' lengths; the prior-weighted solve bends the joints between, then each
    // limb reaches its goal exactly, a hand held there so the balance and a retargeted Character keep it
    const lengthOf = (chain) => chain.slice(1).reduce((l, b) => l + Math.hypot(...skeleton.rest[b]), 0);
    function place(f, pose, t, heading, w) {
      const { j, torso, hips } = framesOf(pose, heading), wrists = t.palms && j.Head ? wristGoals(t, j, torso, hips) : {};
      const pelvis = pose.joint[ix('LeftHip')].map((v, c) => (v + pose.joint[ix('RightHip')][c]) / 2);
      const footAt = (chain, r) => r?.length && pelvis.map((v, c) => v + world(new Float64Array(3), fromBasis(r.at, hips), heading)[c] * lengthOf(chain) / r.length);
      const goals = placed.flatMap((chain) => {
        const end = chain.at(-1), name = skeleton.names[end], seen = t.seen[skeleton.names[chain[1]]] ?? 0;
        const to = LEGS.test(name) ? footAt(chain, t.reach[name]) : wrists[name] && world(new Float64Array(3), wrists[name], heading);
        return to ? [{ chain, to, k: w * seen, goal: { bone: end, target: pose.joint[end].map((v, c) => v + (to[c] - v) * w * seen), weight: 1, reach: 3 } }] : [];
      });
      if (!goals.length) return;
      easedSolve(f, goals.map((g) => g.goal), Math.max(...goals.map((g) => g.k)));
      for (const { chain: [a, b, c], to, k, goal } of goals) {
        twoBoneIk(pose, f.x, a, b, c, to, LEGS.test(skeleton.names[c]) ? null : poleOf(pose, a, b), 0, k);
        if (!LEGS.test(skeleton.names[c])) f.held?.push({ ...goal, target: [...pose.joint[c]] });
      }
    }
    // the Character's targets now (contacts.js), in its frame: its head's frame from the Head bone, its hands HAND_LENGTH
    // shoulder widths long (the canonical skeleton has no fingers)
    const HAND_LENGTH = 0.25, way = Object.fromEntries(ways.map((w) => [w.name, w]));
    const turnedWay = (pose, heading, name, v) => [...toCharacter(new Float64Array(3), rotate(now, pose.turned[way[name].b], way[name][v]), heading, right)];
    function onCharacter(pose, heading) {
      const { j, torso, hips } = framesOf(pose, heading), width = Math.hypot(...sub(j.LeftShoulder, j.RightShoulder)), length = HAND_LENGTH * width;
      const up = way.Head && turnedWay(pose, heading, 'Head', 'palm'), head = up && basis(cross(turnedWay(pose, heading, 'Head', 'along'), up), up);
      const palms = Object.fromEntries(SIDES.map((side) => [side, way[`${side}Wrist`] ? add(j[`${side}Wrist`], endFrom(0, turnedWay(pose, heading, `${side}Wrist`, 'along'), length)) : j[`${side}Wrist`]]));
      const frames = { head, torso, hips };
      return { frames, length, points: head && characterTargets(j, palms, frames, { width, head: HEAD_HEIGHT * width }) };
    }
    // the hands held on what they touch, each as firmly as its part puts the gesture first: the arms, spine and neck
    // give way under the prior as far as their own parts put the gesture first, then each arm reaches its hand's place
    // exactly and the hand turns to the person's way there; held, so the balance and a retargeted Character keep it
    const KEEP = { head: 'Head', torso: 'Chest4', right_arm: 'RightElbow', left_arm: 'LeftElbow' };
    // the prior's solve toward the goals taken `k` of the way, so a goal coming in moves the body from where it was
    function easedSolve(f, goals, k, iterations = 8) {
      const was = Float64Array.from(f.x);
      solveTo(f, goals, iterations, 0.5);
      for (let i = 0; i < was.length; i++) f.x[i] = was[i] + (f.x[i] - was[i]) * k;
      f.pose.update(f.x, f.body);
    }
    // an arm bends as it bends now, leaning down, so its elbow never flips sides as the arm straightens
    const poleOf = (pose, a, b) => { const A = pose.joint[a], B = pose.joint[b], down = 0.5 * Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]); return [B[0] - A[0], B[1] - A[1] - down, B[2] - A[2]]; };
    const arms = Object.fromEntries(SIDES.map((side) => [side, [`${side}Shoulder`, `${side}Elbow`, `${side}Wrist`].map(ix)]));
    function hold(f, pose, held, heading) {
      const goalsOf = () => {
        const c = onCharacter(pose, heading); if (!c.points) return [];
        return held.map((h) => {
          const on = heldOn(h.field, c.points, c.frames, c.length, h.both); if (!on.along || !on.palm) return null;
          const wrist = world(new Float64Array(3), wristOf(on, (end, tip) => sub(end, endFrom(tip, on.along, c.length))), heading);
          const b = arms[h.side][2];
          return { ...h, ...on, wrist, at: world(new Float64Array(3), c.points[h.id], heading), length: c.length, target: pose.joint[b].map((v, k) => v + (wrist[k] - v) * h.k) };
        }).filter(Boolean);
      };
      let goals = goalsOf();
      if (f.prior && goals.length) {
        const keep = Object.entries(KEEP).flatMap(([part, name]) => { const b = ix(name), weight = 1 - (s.match.gesture[part] ?? 1); return b >= 0 && weight > 0 ? [{ bone: b, target: [...pose.joint[b]], weight, reach: 2 }] : []; });
        easedSolve(f, [...goals.map((g) => ({ bone: arms[g.side][2], target: g.target, weight: 1, reach: 3 })), ...keep], Math.max(...goals.map((g) => g.k)));
        goals = goalsOf();
      }
      for (const g of goals) {
        const [a, b, c] = arms[g.side], w = way[`${g.side}Wrist`];
        twoBoneIk(pose, f.x, a, b, c, g.wrist, poleOf(pose, a, b), 0, g.k);
        if (w && g.along && g.palm) {
          orient(q, rotate(now, pose.turned[c], w.along), rotate(nowB, pose.turned[c], w.palm), world(want, g.along, heading), world(V1, g.palm, heading));
          pose.turn(f.x, c, scaled(Q1, q, g.k));
        }
        f.held?.push({ bone: c, target: [...pose.joint[c]], weight: 1, reach: 3 });
      }
      f.state.touch = goals.map(({ side, id, at, length }) => ({ side, id, at: [...at], length }));
    }
    // (where the person stands, as the Character would: their hips' place in the picture scaled by its legs over theirs,
    // the scale eased over SIZE_EASE samples as the camera's read of their size settles)
    const legs = -['RightKnee', 'RightAnkle', 'RightToe'].map(ix).filter((b) => b >= 0).reduce((h, b) => h + skeleton.rest[b][1], 0);
    function standsAt(m, raw, time) {
      if (!raw || !(raw[1] > 0.3)) return;
      const size = legs / raw[1]; m.size = m.size ? m.size + (size - m.size) / SIZE_EASE : size;
      m.rooted ??= rootFilterOf();
      m.root = m.rooted(raw.map((v) => v * m.size), time);
    }
    return (f) => {
      const m = f.state, sample = feed.sample;
      if (!sample) return;
      if (m.serial !== feed.serial) {
        m.serial = feed.serial; m.filter ??= pointFilter(s.smoothing, s.response);
        const points = m.filter(anatomical(sample), sample.time);
        m.wanted = followed(targetsOf(points)) ?? m.wanted; m.pictured = pictured(points) ?? m.pictured;
        if (s.match.root === 'recorded' && sample.body) standsAt(m, rootOf(sample, points), sample.time);
        if (f.weight) applied(sample);
      }
      if (!m.wanted) return;
      if (s.match.root === 'recorded' && m.root && f.place) { const r = fromEngine(m.root); f.place([r[0], r[2]], r[1], 'travel'); }
      m.shown = eased(m.shown, m.wanted, s.ease > 0 ? 1 - Math.exp(-f.dt / s.ease) : 1);
      if (!f.weight) return;
      const t = m.shown, w = f.weight, heading = f.body.heading, pose = f.pose.update(f.x, f.body);
      // (the spine bent so the torso turns from the hips as the person's does, its share each)
      let { torso, hips } = framesOf(pose, heading);
      const wanted = hips && basis(fromBasis(t.spine[0], hips), fromBasis(t.spine[1], hips));
      if (torso && wanted && spine.length && on(skeleton.names[spine[0]])) {
        orient(q, world(now, torso[1], heading), world(nowB, torso[0], heading), world(want, wanted[1], heading), world(V1, wanted[0], heading));
        for (const b of spine) pose.turn(f.x, b, scaled(Q1, q, w * (painted[skeleton.names[b]] ?? 1) / spine.length));
        ({ torso, hips } = framesOf(pose, heading));
      }
      if (!torso || !hips) return;
      // (how sure of each joint, eased; held: each joint's way when last seen)
      const kc = 1 - Math.exp(-f.dt / HAND_EASE), held = (m.held ??= {}), sureOf = (m.sure ??= {});
      const weightOf = (name, seen = t.seen[name] ?? 0) => {
        const c = sureOf[name] = (sureOf[name] ?? seen) + (seen - (sureOf[name] ?? seen)) * kc;
        return s.unseen === 'hold' ? w : w * c;
      };
      const wayOf = (name, now) => { if ((t.seen[name] ?? 0) > 0.5 || !held[name]) held[name] = now; return s.unseen === 'hold' ? held[name] : now; };
      if (s.unseen === 'infer' && f.prior) infer(f, pose, t, torso, hips, heading, w);
      if (placed.length && f.prior) place(f, pose, t, heading, w);
      for (const [name, a, b] of limbs) {
        const d = t.limbs[name]; if (!d || !on(name) || (positioned.has(a) && f.prior)) continue;
        world(want, fromBasis(wayOf(name, d), LEGS.test(name) ? hips : torso), heading);
        pose.turn(f.x, a, scaled(Q1, fromTo(q, sub(pose.joint[b], pose.joint[a]), want), weightOf(name)));
      }
      for (const { name, b, along, palm } of ways) {
        const way = on(name) && t.ways[name] && wayOf(name, t.ways[name]); if (!way) continue;
        orient(q, rotate(now, pose.turned[b], along), rotate(nowB, pose.turned[b], palm), world(want, fromBasis(way.along, torso), heading), world(V1, fromBasis(way.palm, torso), heading));
        pose.turn(f.x, b, scaled(Q1, q, weightOf(name)));
      }
      // (each hand's contact a frame on, as firmly as its part puts the gesture first; told to the retarget and the
      // Mocap workspace)
      const contacts = (m.contacts ??= {}), touching = [];
      for (const side of fingered) {
        const c = contacts[side] = follow(contacts[side], t.reaches?.[side] ?? null, f.dt), k = c.weight * (s.match.gesture[`${side.toLowerCase()}_hand`] ?? 1) * followOf(`${side}Wrist`) * w;
        if (c.field && k > 1e-3) touching.push({ side, id: c.id, field: c.field, k, weight: c.weight });
      }
      // (palms on each other meet in their middle)
      const both = touching.length > 1 && touching.every((h) => h.id.endsWith('hand'));
      touching.forEach((h) => { h.both = both; });
      if (touching.length) hold(f, pose, touching, heading);
      touched(touching.map(({ side, id, weight }) => ({ side, id, weight, image: m.pictured?.[id] })));
      // (fingers have no covariance: a finger lost rests as the neutral hand has it, unless held)
      for (const side of fingered) {
        const last = (m.hands ??= {})[side] ??= {};
        if (t.fingers[side]) Object.assign(last, { fingers: t.fingers[side], pinch: t.pinch[side] });
        if (!last.fingers) continue;
        const seen = Object.fromEntries(Object.keys(FINGERS).map((finger) => [finger, weightOf(`${side}${finger}`, t.fingers[side] ? t.seen[`${side}${finger}`] : 0) / (w || 1)]));
        (f.hands ??= {})[side] = { weight: w, fingers: last.fingers, pinch: t.fingers[side] && modeOf[`${side}Wrist`] === 'positions' ? last.pinch : 1, seen };
      }
      for (const { side, id, field, k, both } of touching) ((f.hands ??= {})[side] ??= { weight: 0, fingers: {}, seen: {} }).contact = { id, field, weight: k, both };
      // (your balance: the centre of mass kept where your pose has it, as firmly as the layer is on)
      if (s.balance === 'yours' && f.centre?.at) { const now = f.body.centre(f.x); f.centre.at = f.centre.at.map((v, k) => v + (now[k] - v) * w); }
    };
  },
});
