// HOLD (RAI Institute and Boston Dynamics, CC BY 4.0) and CMU (the CMU Graphics Lab Motion Capture Database, in B. Hahne's
// BVH conversion; free to use in products, not to resell) on 100STYLE's skeleton, in the form localRotations gives
// ({ root: [x, y, z] metres y up, q: [w, x, y, z] per 100STYLE bone, local to its parent }), so the analysis is unchanged.
// Position based: each 100STYLE bone aims along its HOLD segment (between HOLD joint positions; the spine's by arc
// length along HOLD's Hips..Neck chain, whatever its joints) and takes its twist from a second direction (a HOLD
// joint's left-right or forward axis), parents first. Both rest poses are T-poses, HOLD's facing either way along its
// y axis (the blade takes left +x, the rest left -x), turned to face as 100STYLE's (y up, left +x, forward +z).
// Each bone's direction comes from HOLD's positions; what a bone's rest means is set per kind:
//   pelvis, collars, legs: as HOLD's rest (their rest shapes agree, so these match HOLD's segments to 0.1 degree)
//   spine, neck, head: placed along HOLD's (their rest shapes differ: HOLD's lumbar leans back)
//   feet and toes: HOLD's as planted (its median pitch while the ball is planted) is 100STYLE's rest, which stands
//     flat; HOLD's T-pose feet do not (most files' are 20 degrees off)
//   arms below the collar: swung, no twist of their own (the datasets' solvers twist arms their own ways)
// The root's translation is scaled by the legs' length ratio, so speeds count in leg lengths. Props come per frame as
// boxes (propBoxes).
import { readBvh, skeletonOf, qmul, qconj, qexp, qrot, worldJoints } from './analysis.js';
import { WEIGHT, boneWeights } from './weights.js';
import { standingOf } from '../motion/skeleton.js';

const yUp = (v) => [v[0], v[2], -v[1]]; // HOLD z up to y up: a turn about x, so left stays +x and forward (-y) becomes +z
const LEFT = 'left', FORWARD = 'forward'; // (the twist axes, in each file's own rest)
// each source: whether z is up, its unit in metres, whether its first frame is its T-pose (its rest; CMU's bind pose is
// not one), its Hips..Neck chain, and whether its floor is found from its feet (CMU has no floor of its own: each clip
// is raised or lowered so its planted toes stand where 100STYLE's do, PLANTED_TOE m up; HOLD's floor is measured with
// its props and kept)
const PLANTED_TOE = 0.013;
// (stands: how the set's people stand, as its joints have them: the pitch of the spine's bones above the hips, the neck and the
// head, degrees forward of upright. Sets mark a neck or a skull at different spots, so the same posture comes with other
// angles, the head up to 26 degrees back; each set's standing is taken for Aya's own (skeleton.js neutral), as a character's
// rig stands. The median of its quiet upright frames, or its rest where it has none)
// (shoulders: how high its people's shoulder joints lie over their collars as they walk plainly, degrees over the trunk's level: CMU's markers put them level, ACCAD's 24 degrees down, so the one
// walked shrugging and the other hung; taken for Aya's own, SHOULDERS, as 100STYLE's walk has it)
const SHOULDERS = -9;
const STRAIGHT = [0, 0, 0, 0, 0, 0]; // (a trunk of one line with the head made up along it)
export const SOURCES = {
  hold: { zUp: true, scale: 1, restFrame: false, spine: ['Hips', 'Spine', 'Spine1', 'Spine2', 'Spine3', 'Neck'], stands: [-10, -3, 5, 16, 14, 10] },
  cmu: { zUp: false, scale: 0.0564, restFrame: true, spine: ['Hips', 'LowerBack', 'Spine', 'Spine1', 'Neck'], floor: true, stands: [2, 3, 4, 4, 1, 12], shoulders: 0 },
  // (generated motions, tools/datasets/generated_bvh.py: kimodo.cpp's SOMA skeleton, Mixamo-like names, metres, a T-pose rest)
  // (its floor where its feet stand most: a clip walks on an imagined beam or step with no prop to place it, so its
  // lowest moment, before stepping up, is not where it stands)
  generated: { zUp: false, scale: 1, restFrame: false, spine: ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck'], floor: 'stance', stands: [-6, -1, -1, -1, 16, 0] },
  // (swimmers read from video by GEM-X, written as Kimodo writes SOMA (gemx soma_bvh.py): underwater, so no floor, and
  // never planted, so feet 'rest': SOMA's T-pose stands flat-footed as 100STYLE's does, and is its feet's reference)
  // (their travel worked out from their strokes, gemx-test probe/hydro.py; SHORTCUT until each game's camera is solved: the
  // hips' turn rides the unsolved camera, so it weighs as flagged; cycles found stroke by stroke)
  swim: { zUp: false, scale: 1, restFrame: false, spine: ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck'], stands: [-5, -2, -1, -1, 16, -8], feet: 'rest', inferred: { Hips: WEIGHT.flagged }, strokes: 4 },
  // (the runners: the Dijon and Bath treadmill runs and the Dorn sprints overground, tools/datasets/dijon_bvh.py, bath_bvh.py and
  // dorn_bvh.py: Mixamo-like names from a gait model's joint centres, metres, standing rest; a belt stands above the
  // lab's floor, so the floor is where the feet are; no toe-tip marker, so the toe end is made up, sideways along the
  // twist axis, and turns over: toes 'foot' keeps the toes on the foot; the shoulder joints' twist axis runs along
  // them, so the collars take their twist from the neck)
  // (inferred: bones the retarget makes up, weighed as such: corpus/weights.js)
  // (Dijon kept no standing: its neck and head as its comfortable runs hold them, a runner's gaze being level)
  ...Object.fromEntries(['dijon', 'bath', 'dorn'].map((set) => [set, { zUp: false, scale: 1, restFrame: false, spine: ['Hips', 'Spine', 'Neck'], floor: true, stands: set === 'dijon' ? [0, 0, 0, 0, 5, 13] : STRAIGHT, belt: set !== 'dorn', toes: 'foot', twistFrom: { RightCollar: 'Neck', LeftCollar: 'Neck' }, inferred: { RightToe: WEIGHT.inferred, LeftToe: WEIGHT.inferred } }])),
  accad: { zUp: false, scale: 0.01, restFrame: false, spine: ['Hips', 'LowerBack', 'Spine', 'Spine1', 'Neck'], floor: true, stands: [2, 5, 11, 11, 16, 11], shoulders: -24 }, // (ACCAD Open Motion Project, CC BY 3.0, renamed by tools/datasets/accad_bvh.py; centimetres)
  // (unmeasured: target bones only fixed joints drive, added where the source rig has none: toes, collars, the head)
  // (Parkour's leg frames are not measured: its thighs' and shins' own axes turn up to 90 degrees, either way, take to
  // take, so its legs take their twist from the knee's bend: legTwist 'hinge'; its feet are fixed to the shins, so they
  // turned with them, sideways: feet 'hinge' poses them from the knee's bend too, level while the foot stands still,
  // inferred; PARC's feet are its own, measured)
  parkour: { zUp: true, scale: 1, restFrame: false, legTwist: 'hinge', feet: 'hinge', spine: ['Hips', 'Spine', 'Neck'], stands: [-5, 1, 8, 8, 7, 8], unmeasured: ['RightToe', 'LeftToe', 'RightCollar', 'LeftCollar', 'Head'], inferred: { RightAnkle: WEIGHT.inferred, LeftAnkle: WEIGHT.inferred } }, // (hhtools Parkour Mocap, Apache-2.0, converted by tools/datasets/parc_bvh.py)
};
// the sets in PARC's format (tools/datasets/parc_bvh.py): its humanoid, each clip with its terrain as boxes (PARC: MIT, SIGGRAPH 2025)
export const PARC_FORMAT = new Set(['parkour', 'parc']);
// (PARC measured its feet; its humanoid's ankles sit lower over the sole than 100STYLE's, so its planted toes sank
// 5 cm into its terrain: lift, m on the game skeleton)
SOURCES.parc = { ...SOURCES.parkour, feet: null, inferred: null, lift: 0.065 };
// AddBiomechanics (CC BY 4.0, converted by tools/datasets/abm_bvh.py): OpenSim's Rajagopal model, y up, ground at 0; abmlegs from
// its models without arms, their fixed arms unmeasured, as are both sets' head and neck (the model has none)
SOURCES.abm = { zUp: false, scale: 1, restFrame: false, spine: ['Hips', 'Spine', 'Neck'], stands: STRAIGHT, unmeasured: ['RightCollar', 'LeftCollar', 'Neck', 'Head'] };
SOURCES.abmlegs = { ...SOURCES.abm, unmeasured: [...SOURCES.abm.unmeasured, 'RightShoulder', 'LeftShoulder', 'RightElbow', 'LeftElbow', 'RightWrist', 'LeftWrist'] };
// the sets read through the retarget (100STYLE is the target's own)
export const RETARGETED = new Set(Object.keys(SOURCES));
const TARGET_SPINE = ['Hips', 'Chest', 'Chest2', 'Chest3', 'Chest4', 'Neck'];
// 100STYLE bone: [HOLD segment from, to, the HOLD joint whose axis gives the twist, that axis]; no twist joint: swung
// (the arm below the collar: the two datasets' solvers twist arms their own ways, so neither's twist is carried)
const HINGE = 0.35, STILL = [1, 3]; // (STILL: m/s a fixed foot is level below, square to its shin above)
const STANDS = ['Chest', 'Chest2', 'Chest3', 'Chest4', 'Neck', 'Head'], PLACED = new Set(STANDS); // (the spine goes where the set's is off how it stands, whatever their rest shapes)
// the pitch each of a set's spine bones, neck and head gains to stand as Aya stands, radians
export function uprightOf(source) { const standing = standingOf('aya'); return Object.fromEntries(STANDS.map((name, i) => [name, (standing[name] - SOURCES[source].stands[i]) * Math.PI / 180])); }
const LIMBS = { Neck: ['Neck', 'Head', 'Neck', LEFT], Head: ['Head', 'Head_end', 'Head', LEFT] };
for (const s of ['Right', 'Left']) Object.assign(LIMBS, {
  [`${s}Collar`]: [`${s}Shoulder`, `${s}Arm`, `${s}Shoulder`, FORWARD], [`${s}Shoulder`]: [`${s}Arm`, `${s}ForeArm`],
  [`${s}Elbow`]: [`${s}ForeArm`, `${s}Hand`], [`${s}Wrist`]: [`${s}Hand`, [`${s}HandEnd`, `${s}Hand_end`, `${s}FingerBase`, `${s}HandMiddle1`]],
  [`${s}Hip`]: [`${s}UpLeg`, `${s}Leg`, `${s}UpLeg`, LEFT], [`${s}Knee`]: [`${s}Leg`, `${s}Foot`, `${s}Leg`, LEFT],
  [`${s}Ankle`]: [`${s}Foot`, `${s}ToeBase`, `${s}Foot`, LEFT], [`${s}Toe`]: [`${s}ToeBase`, `${s}ToeBase_end`, `${s}ToeBase`, LEFT],
});

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
const lerp = (a, b, t) => a.map((x, k) => x + (b[k] - x) * t), smooth = (x) => { const s = Math.min(1, Math.max(0, x)); return s * s * (3 - 2 * s); };
// the rotation (as a quaternion) whose frame has its first axis along aim and its second towards twist
function frameOf(aim, twist) {
  const e1 = unit(aim), e2 = unit(sub(twist, e1.map((x) => x * dot(twist, e1)))), e3 = cross(e1, e2);
  return quatOf([[e1[0], e2[0], e3[0]], [e1[1], e2[1], e3[1]], [e1[2], e2[2], e3[2]]]);
}
function quatOf(m) {
  const t = m[0][0] + m[1][1] + m[2][2];
  if (t > 0) { const s = 2 * Math.sqrt(1 + t); return [s / 4, (m[2][1] - m[1][2]) / s, (m[0][2] - m[2][0]) / s, (m[1][0] - m[0][1]) / s]; }
  if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) { const s = 2 * Math.sqrt(1 + m[0][0] - m[1][1] - m[2][2]); return [(m[2][1] - m[1][2]) / s, s / 4, (m[0][1] + m[1][0]) / s, (m[0][2] + m[2][0]) / s]; }
  if (m[1][1] > m[2][2]) { const s = 2 * Math.sqrt(1 + m[1][1] - m[0][0] - m[2][2]); return [(m[0][2] - m[2][0]) / s, (m[0][1] + m[1][0]) / s, s / 4, (m[1][2] + m[2][1]) / s]; }
  const s = 2 * Math.sqrt(1 + m[2][2] - m[0][0] - m[1][1]); return [(m[1][0] - m[0][1]) / s, (m[0][2] + m[2][0]) / s, (m[1][2] + m[2][1]) / s, s / 4];
}
const arc = (a, b) => { const u = unit(a), v = unit(b), c = cross(u, v), w = 1 + dot(u, v); const l = Math.hypot(w, ...c) || 1; return [w / l, c[0] / l, c[1] / l, c[2] / l]; }; // the shortest turn taking a to b
const qaxis = (axis, deg) => { const h = deg * Math.PI / 360, q = [Math.cos(h), 0, 0, 0]; q[1 + 'XYZ'.indexOf(axis)] = Math.sin(h); return q; };

// 100STYLE's skeleton, from the header of its first file (read as a stream and cancelled at MOTION)
let target = null;
export async function targetSkeleton() {
  if (target) return target;
  const first = (await (await fetch('/data/100style/')).json()).find((f) => f.endsWith('.bvh'));
  const reader = (await fetch(`/data/100style/${first}`)).body.getReader(), decoder = new TextDecoder(); let head = '';
  while (!head.includes('MOTION')) { const { value, done } = await reader.read(); if (done) break; head += decoder.decode(value, { stream: true }); }
  reader.cancel();
  return (target = skeletonOf(readBvh(`${head.split('MOTION')[0]}MOTION\nFrames: 0\nFrame Time: 0.0333333\n`).joints));
}

// a source's joints in a frame: world positions and rotations in a z-up frame (a y-up source turned to it by `base`),
// positions in metres
function forward(joints, row, base = [1, 0, 0, 0], scale = 1) {
  const at = [], rot = [];
  joints.forEach((j, i) => {
    let q = [1, 0, 0, 0], t = j.offset;
    if (row) { const p = [...j.offset]; j.channels.forEach((ch, c) => { const v = row[j.start + c]; if (ch.endsWith('rotation')) q = qmul(q, qaxis(ch[0], v)); else p['XYZ'.indexOf(ch[0])] = v * scale; }); if (j.channels.some((ch) => ch.endsWith('position'))) t = p; }
    const pr = j.parent < 0 ? base : rot[j.parent], pa = j.parent < 0 ? [0, 0, 0] : at[j.parent], o = qrot(pr, t);
    rot[i] = qmul(pr, q); at[i] = [pa[0] + o[0], pa[1] + o[1], pa[2] + o[2]];
  });
  return { at, rot };
}

// the feet, calibrated where planted: each foot bone and the HOLD point whose planting counts (the ball, for both)
const FEET = { RightAnkle: 'RightToeBase', LeftAnkle: 'LeftToeBase', RightToe: 'RightToeBase', LeftToe: 'LeftToeBase' };
// a segment's median pitch down (z up) over the frames its point is planted: within 3 cm of its floor, slower than 0.2 m/s
const pitchOf = (aim, w) => { const d = sub(aim.to(w), aim.from(w)); return Math.atan2(-d[2], Math.hypot(d[0], d[1])); };
function plantedPitch(poses, aim, point, dt) {
  const heights = poses.map((w) => w.at[point][2]).sort((a, b) => a - b), floor = heights[Math.floor(heights.length * 0.05)];
  const pitches = poses.filter((w, i) => {
    const p = w.at[point], a = poses[Math.max(0, i - 1)].at[point], b = poses[Math.min(poses.length - 1, i + 1)].at[point];
    return p[2] - floor < 0.03 && Math.hypot(b[0] - a[0], b[1] - a[1]) / (2 * dt) < 0.2;
  }).map((w) => pitchOf(aim, w)).sort((a, b) => a - b);
  return pitches.length >= 10 ? pitches[pitches.length >> 1] : pitchOf(aim, poses[0]); // (never planted: as it starts)
}

// a point at arc length s (0 to 1) along a chain of points
function along(points, s) {
  const len = points.slice(1).map((p, i) => Math.hypot(...sub(p, points[i]))), total = len.reduce((a, b) => a + b, 0);
  let d = s * total;
  for (let i = 0; i < len.length; i++) { if (d <= len[i] || i === len.length - 1) return { point: lerp(points[i], points[i + 1], Math.min(1, d / (len[i] || 1))), segment: i }; d -= len[i]; }
}

// (boxes: a clip's own terrain, in its z-up frame, each { centre, size: [x, up, depth] }, carried on every frame as props)
export function retarget(text, skel, fps, source, boxes = null) {
  const { zUp, scale, restFrame, spine: SPINE_NAMES } = SOURCES[source], base = zUp ? [1, 0, 0, 0] : qaxis('X', 90); // (y up to z up: y to z, z to -y)
  const [head, motion] = text.split('MOTION'), { joints } = readBvh(`${head}MOTION\nFrames: 0\nFrame Time: 0.0333333\n`, 1);
  joints.forEach((j) => (j.offset = j.offset.map((x) => x * scale)));
  const lines = motion.trim().split(/\r?\n/), frameTime = +lines[1].split(':')[1], every = Math.max(1, Math.round(1 / frameTime / fps)), row = (f) => lines[f].trim().split(/\s+/).map(Number);
  const index = Object.fromEntries(joints.map((j, i) => [j.name, i])), at = (names) => [names].flat().map((n) => index[n]).find((i) => i !== undefined);
  const SPINE = SPINE_NAMES.filter((n) => n in index); // (the spine joints this file has: some takes of a set leave one out)
  const rest = forward(joints, restFrame ? row(2) : null, base, scale);
  // this file's rest facing (z up): left from the hips' legs, forward from left and up; turned to 100STYLE's (yUp of left +x, forward -y)
  const left = unit([...sub(rest.at[index.LeftUpLeg], rest.at[index.RightUpLeg]).slice(0, 2), 0]), ahead = cross(left, [0, 0, 1]);
  const pelvisEnd = index[SPINE.find((n) => Math.hypot(...sub(rest.at[index[n]], rest.at[index.Hips])) > 0.05)]; // (the first spine joint above the hips: CMU's LowerBack sits on them)
  // (the twist axes from where the file stands: its rest, or, where its rest lies crumpled (ACCAD's Male rigs), the
  // clip's most upright frame; a world axis there, in joint j's own frame. A crumpled rest is no bone's reference: its
  // bones are placed by their axes, as the spine always is)
  const poses = []; for (let f = restFrame ? 2 + every : 2; f < lines.length; f += every) if (lines[f].trim()) poses.push(forward(joints, row(f), base, scale));
  const upright = (w) => unit(sub(w.at[index[SPINE.at(-1)]], w.at[index.Hips]))[2], stood = upright(rest) > 0.9 || !poses.length ? rest : poses.reduce((a, b) => (upright(b) > upright(a) ? b : a));
  const stoodLeft = unit([...sub(stood.at[index.LeftUpLeg], stood.at[index.RightUpLeg]).slice(0, 2), 0]), stoodAxes = { left: stoodLeft, forward: cross(stoodLeft, [0, 0, 1]) };
  const axisOf = (j, axis) => qrot(qconj(stood.rot[j]), stoodAxes[axis]), crumpled = stood !== rest;
  const facing = (v) => [dot(v, left), -dot(v, ahead), v[2]];
  // the target's spine joints as arc-length shares of its Hips..Neck chain
  const restWorld = []; skel.names.forEach((_, b) => { const p = skel.parents[b]; restWorld[b] = p < 0 ? [0, 0, 0] : skel.offsets[b].map((x, k) => x + restWorld[p][k]); });
  const tspine = TARGET_SPINE.map((n) => restWorld[skel.names.indexOf(n)]), tlen = tspine.slice(1).map((p, i) => Math.hypot(...sub(p, tspine[i])));
  const share = tlen.reduce((a, l) => [...a, a.at(-1) + l], [0]).map((x, _, all) => x / all.at(-1));
  const leg = (offset, knee, ankle) => Math.hypot(...offset(knee)) + Math.hypot(...offset(ankle));
  const ratio = leg((n) => skel.offsets[skel.names.indexOf(n)], 'RightKnee', 'RightAnkle') / leg((n) => joints[index[n]].offset, 'RightLeg', 'RightFoot');
  // a leg's twist from positions alone: the knee's hinge (the normal of hip, knee and ankle, on the pelvis' left side)
  // as the knee bends, the pelvis' left while the leg is straight and the hinge is not defined (HINGE: bend, rad)
  const pelvisLeft = (w) => qrot(w.rot[index.Hips], axisOf(index.Hips, LEFT));
  const hinge = (w, side) => {
    const hip = w.at[index[`${side}UpLeg`]], knee = w.at[index[`${side}Leg`]], ankle = w.at[index[`${side}Foot`]], up = sub(knee, hip), down = sub(ankle, knee);
    const n = cross(up, down), bend = Math.asin(Math.min(1, Math.hypot(...n) / (Math.hypot(...up) * Math.hypot(...down) || 1))), pl = pelvisLeft(w);
    const axis = unit(n).map((x) => x * Math.sign(dot(n, pl) || 1)), k = smooth(bend / HINGE);
    return pl.map((x, i) => x + (axis[i] - x) * k);
  };
  const spineAt = (w) => SPINE.map((n) => w.at[index[n]]);
  // per target bone: its aim and twist from HOLD joints (positions, the twist axis turned by a HOLD joint)
  const aims = skel.names.map((name) => {
    if (name === 'Hips') return { from: (w) => w.at[index.Hips], to: (w) => (crumpled ? w.at[index[SPINE.at(-1)]] : w.at[pelvisEnd]), twist: (w) => qrot(w.rot[index.Hips], axisOf(index.Hips, LEFT)) };
    const k = TARGET_SPINE.indexOf(name);
    if (k > 0 && k < TARGET_SPINE.length - 1) {
      const chain = spineAt, owner = (w) => SPINE[along(chain(w), (share[k] + share[k + 1]) / 2).segment];
      return { from: (w) => along(chain(w), share[k]).point, to: (w) => along(chain(w), share[k + 1]).point, twist: (w) => qrot(w.rot[index[owner(w)]], axisOf(index[owner(w)], LEFT)) };
    }
    // (toes 'foot': posed as the foot)
    const [a, b, t, axis] = LIMBS[SOURCES[source].toes === 'foot' ? name.replace(/Toe$/, 'Ankle') : name], side = /^(Right|Left)(Hip|Knee)$/.exec(name);
    if (side && SOURCES[source].legTwist === 'hinge') return { from: (w) => w.at[at(a)], to: (w) => w.at[at(b)], twist: (w) => hinge(w, side[1]) };
    const by = SOURCES[source].twistFrom?.[name] ?? t;
    return { from: (w) => w.at[at(a)], to: (w) => w.at[at(b)], twist: by && ((w) => qrot(w.rot[at(by)], axisOf(at(by), axis))) };
  });
  // a foot fixed to its shin, posed from the knee's hinge: square to the shin, turned level the stiller it is
  const footOnHinge = (w, side, still) => {
    const foot = index[`${side}Foot`], left = hinge(w, side), square = cross(unit(sub(w.at[foot], w.at[index[`${side}Leg`]])), left);
    const level = Math.hypot(square[0], square[1]), k = still * Math.min(1, level / 0.5);
    w.rot[foot] = frameOf(level ? lerp(square, [square[0] / level, square[1] / level, 0], k) : square, left);
    for (const j of [`${side}ToeBase`, `${side}ToeBase_end`].map((n) => index[n])) { const p = joints[j].parent, o = qrot(w.rot[p], joints[j].offset); w.rot[j] = w.rot[p]; w.at[j] = w.at[p].map((x, i) => x + o[i]); }
  };
  const direction = (w, aim) => yUp(sub(aim.to(w), aim.from(w))), frameIn = (w, aim) => frameOf(direction(w, aim), yUp(aim.twist(w)));
  if (SOURCES[source].feet === 'hinge') for (const side of ['Right', 'Left']) {
    const foot = index[`${side}Foot`], ankle = (i) => poses[Math.max(0, Math.min(poses.length - 1, i))].at[foot];
    poses.forEach((w, i) => footOnHinge(w, side, 1 - smooth((Math.hypot(...sub(ankle(i + 1), ankle(i - 1))) / (2 * every * frameTime) - STILL[0]) / (STILL[1] - STILL[0]))));
  }
  // each bone's reference: the frame that means 100STYLE's rest (inverted): its own rest frame where the spine is placed,
  // where HOLD stands planted for the feet, else HOLD's rest frame turned to face as 100STYLE's
  const restAim = (b) => {
    const k = TARGET_SPINE.indexOf(skel.names[b]), child = skel.parents.indexOf(b, b + 1);
    return k >= 0 && k < TARGET_SPINE.length - 1 ? sub(restWorld[skel.names.indexOf(TARGET_SPINE[k + 1])], restWorld[b]) : child >= 0 ? skel.offsets[child] : skel.tips.find((t) => t.bone === b).offset;
  };
  // (a crumpled rig's hips aim at its neck, as its lumbar joints sit behind them: the torso's lean)
  const placed = (axis, b) => frameOf(crumpled && skel.names[b] === 'Hips' ? sub(restWorld[skel.names.indexOf('Neck')], restWorld[b]) : restAim(b), yUp(axis === LEFT ? [1, 0, 0] : [0, -1, 0]));
  // (a collar raised or lowered to carry the shoulder as Aya does, about the way the body faces)
  const { shoulders } = SOURCES[source], carried = (name, q) => (shoulders === undefined || !/Collar$/.test(name) ? q : qmul(q, qexp([0, 0, ((name === 'LeftCollar' ? 1 : -1) * (SHOULDERS - shoulders) * Math.PI) / 180])));
  const gains = uprightOf(source), reference = aims.map((aim, b) => {
    const name = skel.names[b]; if (!aim.twist) return null;
    if (PLACED.has(name)) return qmul(qconj(placed(LEFT, b)), qexp([gains[name], 0, 0]));
    let d = facing(sub(aim.to(rest), aim.from(rest)));
    if (crumpled) return carried(name, qconj(placed(LIMBS[name]?.[3] ?? LEFT, b)));
    if (FEET[name] && SOURCES[source].feet !== 'rest') { const level = Math.hypot(d[0], d[1]) || 1, pitch = plantedPitch(poses, aim, index[FEET[name]], every / fps); d = [d[0] / level * Math.cos(pitch), d[1] / level * Math.cos(pitch), -Math.sin(pitch)]; }
    return carried(name, qconj(frameOf(yUp(d), yUp(facing(aim.twist(rest))))));
  });
  const corners = joints.map((j, i) => [j.name.match(/^(.+?)_(neg)?x_(neg)?y_(neg)?z_corner_end$/), i]).filter(([m]) => m);
  const terrain = (boxes ?? []).map((b, i) => ({ name: `obstacle${i}`, centre: yUp(b.centre).map((x) => x * ratio), size: b.size.map((x) => x * ratio), yaw: 0 })), frames = [];
  for (const w of poses) {
    const global = [];
    aims.forEach((aim, b) => { // (a swung bone: the shortest turn from its rest in its parent's frame, no twist of its own)
      const p = global[skel.parents[b]];
      global[b] = reference[b] ? qmul(frameIn(w, aim), reference[b]) : qmul(p, arc(restAim(b), qrot(qconj(p), direction(w, aim))));
    });
    const q = global.map((g, b) => (skel.parents[b] < 0 ? g : qmul(qconj(global[skel.parents[b]]), g)));
    const frame = { root: yUp(w.at[index.Hips]).map((x) => x * ratio), q }; frame.root[1] += SOURCES[source].lift ?? 0;
    if (terrain.length) frame.props = terrain;
    if (corners.length) frame.props = propBoxes(corners.map(([m, i]) => ({ prop: m[1], sign: [m[2] ? -1 : 1, m[3] ? -1 : 1, m[4] ? -1 : 1], at: yUp(w.at[i]).map((x) => x * ratio) })));
    frames.push(frame);
  }
  // (planted: the toes' 5th-percentile height over the clip; or, floor 'stance', the median of each frame's lower toe:
  // where it stands most of the time)
  if (SOURCES[source].floor) {
    const toes = ['RightToe', 'LeftToe'].map((n) => skel.names.indexOf(n)), low = (f) => { const w = worldJoints(f, skel); return toes.map((t) => w[t][1]); };
    const h = SOURCES[source].floor === 'stance' ? frames.map((f) => Math.min(...low(f))).sort((a, b) => a - b) : frames.flatMap(low).sort((a, b) => a - b);
    const shift = PLANTED_TOE - h[Math.floor(h.length * (SOURCES[source].floor === 'stance' ? 0.5 : 0.05))]; for (const f of frames) f.root[1] += shift;
  }
  if (SOURCES[source].belt) offBelt(frames, skel, every * frameTime);
  if (frames.length > 1 && Math.hypot(frames[0].root[0] - frames[1].root[0], frames[0].root[2] - frames[1].root[2]) > 0.5) frames.shift(); // (a bake frame at the origin, as the parkour clips start with)
  frames.unmeasured = (SOURCES[source].unmeasured ?? []).map((n) => skel.names.indexOf(n)); // (a source contributes only the bones it measured)
  if (SOURCES[source].inferred) frames.weights = boneWeights(frames, skel.names, SOURCES[source].inferred);
  // (cycles found stroke by stroke, fitted under the motion's bandwidth, Hz, as the source's cleaning low-passed it: corpus/clip.js)
  if (SOURCES[source].strokes) frames.strokes = SOURCES[source].strokes;
  return { frames, ratio, every, frameTime };
}

// A belt run put back over ground at the belt's set speed keeps the error of that speed, the planted foot sliding
// along the travel; the root's travel loses the planted toe's median drift, as tools/datasets/joint_bvh.py belt_speed measures it
// (the lower toe within BELT_FLOOR of its 20th-percentile height, frames where it stays the lower)
const BELT_FLOOR = 0.02;
function offBelt(frames, skel, dt) {
  const toes = ['RightToe', 'LeftToe'].map((n) => skel.names.indexOf(n)), n = frames.length, first = frames[0].root, last = frames.at(-1).root;
  const way = [last[0] - first[0], last[2] - first[2]], length = Math.hypot(...way); if (n < 3 || !length) return;
  const along = (a, b) => ((b[0] - a[0]) * way[0] + (b[2] - a[2]) * way[1]) / length;
  const at = frames.map((f) => worldJoints(f, skel)), low = at.map((w) => (w[toes[0]][1] < w[toes[1]][1] ? toes[0] : toes[1]));
  const floor = at.map((w, i) => w[low[i]][1]).sort((a, b) => a - b)[Math.floor(n * 0.2)], drift = [];
  for (let i = 1; i < n; i++) if (low[i] === low[i - 1] && at[i][low[i]][1] < floor + BELT_FLOOR) drift.push(along(at[i - 1][low[i]], at[i][low[i]]) / dt);
  const v = drift.sort((a, b) => a - b)[drift.length >> 1] ?? 0;
  frames.forEach((f, i) => { f.root[0] -= v * i * dt * way[0] / length; f.root[2] -= v * i * dt * way[1] / length; });
}

// a frame's props as boxes: each one's centre, size along its own axes ([x, up, depth], metres in the scaled frame)
// and yaw (about y, as the analysis measures headings), from its 8 named corners
export function propBoxes(corners) {
  const byProp = new Map(); for (const c of corners) (byProp.get(c.prop) ?? byProp.set(c.prop, []).get(c.prop)).push(c);
  return [...byProp].map(([name, cs]) => {
    const centre = [0, 1, 2].map((k) => cs.reduce((a, c) => a + c.at[k], 0) / cs.length);
    const axis = (a) => [0, 1, 2].map((k) => cs.reduce((s, c) => s + c.at[k] * c.sign[a], 0) / (cs.length / 2)); // (its +a face's centre minus its -a face's)
    const [ax, ay, az] = [0, 1, 2].map(axis);
    return { name, centre, size: [Math.hypot(...ax), Math.hypot(...az), Math.hypot(...ay)], yaw: Math.atan2(-ax[2], ax[0]) };
  });
}
