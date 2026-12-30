// The Archer example project's Character and bow Clip (projects/archer; its input, its Script and their files are kept
// there by hand). The Clip is keyed by hand as pose mode keys one: each key a pose set on Default's model (the chest
// opened, the hands placed by two-bone IK in the character's frame) and keyed on the upper body's bones with keyPose.
// Its nodes aim the bow on the `aim` input and draw the string hand to the face with `draw`. The Character is Default
// linked, its archery a Skillset of built-in nodes and the Clip filling its Upper Body Slot, played with the shoulder camera. Usage: node --import ./scripts/node-vite.mjs scripts/archer-project.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { nodeModelFile } from '../src/motion/runtimes/node.mjs';
import { loadModel } from '../src/motion/model.js';
import { Pose, twoBoneIk, fromCharacter, fromTo, rotate, axisAngle, scaled, qconj } from '../src/motion/kinematics.js';
import { rotationOf } from '../src/motion/body.js';
import { CANONICAL_RIGHT, fromEngine } from '../src/motion/handedness.js';
import { qexp, qlog, qmul } from '../src/corpus/analysis.js';
import { keysBody, keyPose } from '../src/clips/formats.js';
import { defineGraph, number, point, pose, event } from '../src/motion/interface.js';
import { layerOf, Layer } from '../src/motion/stack.js';
import { ClipBody } from '../src/clips/clip.js';
import { handPart } from '../src/clips/channels.js';
import { pipelineOf } from '../src/motion/runtimes/pipeline.js';
import { libraries } from '../src/core/library.js';
import { placeOn } from '../src/motion/grips.js';
import '../src/motion/preset-library.js';
import '../src/motion/layers.js';
import { createDoc } from '../src/core/doc.js';
import { call } from '../src/core/commands.js';
import '../src/core/builtins.js';
import '../src/motion/traversal/presets.commands.js';
import { presetLink } from '../src/motion/preset-library.js';
import { Camera } from '../src/motion/camera.js';
import { cross } from '../src/scripts/api.js';
import { segmentGap } from '../src/checks/self.js';

const pipeline = pipelineOf({ pipelines: { default: libraries.get('presets').block('pipelines', 'default') } }, 'default');
const model = loadModel(await nodeModelFile(pipeline)), { skeleton } = model, bone = (n) => skeleton.names.indexOf(n);
const CHEST = ['Chest2', 'Chest3', 'Chest4'], HEAD = ['Neck', 'Head'], ARMS = ['Collar', 'Shoulder', 'Elbow', 'Wrist'].flatMap((b) => [`Right${b}`, `Left${b}`]);
const PARTS = [...CHEST, ...HEAD, ...ARMS], DEG = Math.PI / 180, BODY = { heading: 0, position: [0, 0, 0], base: 0 };
// (a point in the character's frame: right, up, ahead)
const world = (v) => Array.from(fromCharacter(new Float64Array(3), v, 0, CANONICAL_RIGHT));
const plus = (a, v) => a.map((x, k) => x + world(v)[k]);

// The pose is side on, as archers stand: the Character faces SIDE degrees to the right of the aim (Face Toward's offset),
// the chest opened OPEN more so the bow shoulder points at it, the head turned to look along it. The arrow lies on one
// LINE from the head toward the aim: its nock under the jaw at full draw, the bow hand's wrist at GRIP along it, the arm
// nearly straight. The string hand's wrist sits HOOK outside the line, its fingers round the string, so the hand rests
// against the jaw and the elbow comes back out past the string shoulder. Targets are right, up and ahead of the Head
// along the aim, as the Clip's IK measures them.
const SIDE = 70, OPEN = 20, AHEAD = [-Math.sin(SIDE * DEG), 0, Math.cos(SIDE * DEG)], RIGHT = [Math.cos(SIDE * DEG), 0, Math.sin(SIDE * DEG)];
// (the bow wrist UNDER the arrow's line, so the arrow rides above the fist and the bow arm slopes down beneath it to the shoulder)
// (PINCH_POLE: the way the elbow points reaching back to the quiver, up and forward, leading the hand over the shoulder; SHRUG rad the collar turns at most to reach further)
const PINCH_POLE = [0.3, 0.6, 0.6], SHRUG = 30 * DEG;
const UNDER = 0.075, LINE = [0.04, -0.02, -0.01], HOOK = 0.06, ANCHOR = [LINE[0] + HOOK, LINE[1], LINE[2]], BOW_POLE = [-1, -0.6, 0], REACH = 1.03, SOFT = 0.04;
// (the string elbow bent straight back along the aim, toward the arrow's line behind the hand, as archers draw; a throw's
// out and back)
const STRING_POLE = [0, 0, -1], THROW_POLE = [0.6, 0.2, -1];
const along = ([r, u, a]) => [0, 1, 2].map((k) => r * RIGHT[k] + (k === 1 ? u : 0) + a * AHEAD[k]);
const distance = (a, b) => Math.hypot(...a.map((v, k) => v - b[k]));

// a pose: the chest opened and the head turned along the aim, the bow hand at `bow` and the string hand at `string` on the aim's line
// (`string` left out: the string hand hangs by her side, HANG from its shoulder in her own right, up and ahead)
// (`pinch` instead: the string hand's fingers pinching at that point in the Chest4 bone's frame, pointing `way`; its
// `miss`, m the fingers fall short of it; `clear`, m the string arm keeps from the neck's line; `bend`, the way the
// string elbow points off the line from shoulder to wrist; `local`, the wrist in the
// chest's frame, as pinch takes it; `drawing`: the string hand on a bow's string, the elbow drawn behind it; `wrist`, where the string hand's wrist is)
function posed({ bow, string, pinch, pole, way, from, hang = HANG, turnHand = true, open = OPEN, drawing = true }) {
  const x = new Float64Array(rotationOf(skeleton.names.length)), p = new Pose(skeleton).update(x, BODY);
  const yaw = (b, deg) => p.turn(x, bone(b), qexp([0, deg * DEG * CANONICAL_RIGHT, 0]));
  CHEST.forEach((b) => yaw(b, open / CHEST.length)); HEAD.forEach((b) => yaw(b, -(SIDE + open) / HEAD.length));
  // (solved from the key `from`'s string arm, so it turns the least from there: overhead, a solve from the arm hanging
  // would roll it either way)
  if (from) for (const b of RIGHT_ARM) { const r = rotationOf(bone(b)); x.set(from.x.subarray(r, r + 3), r); }
  p.update(x, BODY);
  // (and its string hand keeps the roll it had there, so a hand pointing near straight up or down never rolls over)
  const knuckles = from ? rotate([0, 0, 0], p.turned[bone('RightWrist')], [0, 0, 1]) : undefined;
  const head = [...p.joint[bone('Head')]], limb = (side, to, pole) => { twoBoneIk(p, x, ...['Shoulder', 'Elbow', 'Wrist'].map((b) => bone(`${side}${b}`)), to, world(pole), SOFT); p.update(x, BODY); };
  limb('Left', plus(head, along(bow)), along(BOW_POLE));
  const chest = bone('Chest4'), inChest = (v) => rotate([0, 0, 0], p.turned[chest], v), fingers = way && inChest(way).map((v) => v / Math.hypot(...way));
  const wrist = pinch && inChest(pinch).map((v, k) => v + p.joint[chest][k] - PINCH * fingers[k]);
  if (pinch) reachBack(p, x, wrist, pole && (() => pole));
  else if (string && drawing) limb('Right', plus(head, along(string)), along(STRING_POLE));
  else if (string) limb('Right', plus(head, along(string)), along(THROW_POLE));
  else if (!from) limb('Right', plus([...p.joint[bone('RightShoulder')]], hang), [0.2, 0, -1]);
  upright(p, x, 'Left'); if (turnHand) upright(p, x, 'Right', fingers, knuckles);
  const values = Object.fromEntries(PARTS.map((n) => { const b = bone(n), r = rotationOf(b); return [n, qmul(skeleton.meanQ[b], qexp([x[r], x[r + 1], x[r + 2]]))]; }));
  const miss = pinch ? distance(wrist, p.joint[bone('RightWrist')]) : 0;
  return Object.defineProperties(values, { miss: { value: miss }, clear: { value: neckClear(p) }, x: { value: x }, bend: { value: bendOf(p) }, local: { value: inChestFrame(p, p.joint[bone('RightWrist')]) }, wrist: { value: [...p.joint[bone('RightWrist')]] }, at: { value: (name) => [...p.joint[bone(name)]] } });
}
// the string hand reached back to `wrist`, its elbow bent toward `pole()`; out of the arm's reach, the collar turned
// toward it first, as a shoulder shrugs up to reach, at most SHRUG rad
function reachBack(p, x, wrist, pole = () => world(PINCH_POLE)) {
  const arm = () => { twoBoneIk(p, x, ...RIGHT_ARM.map(bone), wrist, pole(), SOFT); p.update(x, BODY); };
  arm();
  if (distance(wrist, p.joint[bone('RightWrist')]) <= SOFT / 4) return;
  const collar = p.joint[bone('RightCollar')], from = p.joint[bone('RightShoulder')].map((v, k) => v - collar[k]), to = wrist.map((v, k) => v - collar[k]);
  p.turn(x, bone('RightCollar'), scaled([0, 0, 0, 0], fromTo([0, 0, 0, 0], from, to), 1, SHRUG)); p.update(x, BODY);
  arm();
}
const RIGHT_ARM = ['RightShoulder', 'RightElbow', 'RightWrist'];
// a hand straight on its forearm, its knuckles upright: the bow hand's fist round the grip, the string hand's fingers on
// the string (the wrist's x along the forearm, outward on the left and inward on the right; its z the thumb's side)
// (`fingers`: the way the fingers point instead of along the forearm)
function upright(p, x, side, fingers, toward = [0, 1, 0]) {
  const w = bone(`${side}Wrist`), turned = () => Array.from(p.turned[w]), axis = (v) => rotate([0, 0, 0], turned(), v);
  const forearm = (fingers ?? p.joint[w].map((v, k) => v - p.joint[bone(`${side}Elbow`)][k])).map((v) => v * (side === 'Left' ? 1 : -1));
  p.turn(x, w, fromTo([0, 0, 0, 0], axis([1, 0, 0]), forearm));
  const along = forearm.map((v) => v / Math.hypot(...forearm)), lift = toward.reduce((s, v, k) => s + v * along[k], 0), up = toward.map((v, k) => v - lift * along[k]);
  p.turn(x, w, fromTo([0, 0, 0, 0], axis([0, 0, 1]), up));
  p.update(x, BODY);
  forearmRoll(p, x, side);
}
// a hand's roll about its forearm moved into the forearm, as a wrist cannot roll, up to the forearm's PRONATION each way
// from its mean; past that the hand cants with it
const PRONATION = 85 * DEG;
const conj = (q) => [q[0], -q[1], -q[2], -q[3]];
// (a bone's twist from its mean about the line from `from` to `to`, radians)
function twistOf(p, x, b, from, to) {
  const r = rotationOf(b), d = qexp([x[r], x[r + 1], x[r + 2]]), a = rotate([0, 0, 0], conj(p.turned[b]), p.joint[to].map((v, k) => v - p.joint[from][k]));
  return 2 * Math.atan2((d[1] * a[0] + d[2] * a[1] + d[3] * a[2]) / Math.hypot(...a), d[0]);
}
function forearmRoll(p, x, side) {
  const w = bone(`${side}Wrist`), e = bone(`${side}Elbow`), roll = twistOf(p, x, w, e, w), forearm = twistOf(p, x, e, e, w);
  const kept = Math.max(-PRONATION, Math.min(PRONATION, forearm + roll)) - forearm, u = p.joint[w].map((v, k) => v - p.joint[e][k]);
  const about = (angle) => axisAngle([0, 0, 0, 0], ...u.map((v) => v / Math.hypot(...u)), angle);
  p.turn(x, e, about(kept)); p.turn(x, w, about(-roll)); p.update(x, BODY);
}
// (how far ahead of the head the bow hand is with the bow arm REACH of its length, by halving: a little past it, the
// arm eased short of straight)
const GRIP = (() => {
  const x = new Float64Array(rotationOf(skeleton.names.length)), p = new Pose(skeleton).update(x, BODY);
  CHEST.forEach((b) => p.turn(x, bone(b), qexp([0, OPEN / CHEST.length * DEG * CANONICAL_RIGHT, 0]))); p.update(x, BODY);
  const arm = distance(p.joint[bone('LeftShoulder')], p.joint[bone('LeftElbow')]) + distance(p.joint[bone('LeftElbow')], p.joint[bone('LeftWrist')]);
  let [lo, hi] = [0, 1.5];
  for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2; if (distance(plus(p.joint[bone('Head')], along([LINE[0], LINE[1] - UNDER, mid])), p.joint[bone('LeftShoulder')]) < REACH * arm) lo = mid; else hi = mid; }
  return [LINE[0], LINE[1] - UNDER, +lo.toFixed(3)];
})();
// (the string hand at rest on the string, a brace height behind the bow hand; at full draw, at the anchor; let go, past
// it, back along the jaw; then hanging by her side, outside the body, as the bow is lowered)
const NOCKED = [ANCHOR[0], ANCHOR[1], +(GRIP[2] - 0.25).toFixed(3)], LOOSED = [ANCHOR[0] + 0.10, ANCHOR[1] + 0.02, ANCHOR[2] - 0.12];
const HANG = [0.12, -0.5, 0.04];

// (raised, the string hand still by her side: it comes to the string by way of the quiver, as Take and the String Hand
// bring it, never across her body)
const KEYS = [
  [0, posed({ bow: GRIP })],
  [0.8, posed({ bow: GRIP, string: ANCHOR })],
  [0.95, posed({ bow: GRIP, string: LOOSED })],
  [1.35, posed({ bow: GRIP, string: LOOSED.map((v, k) => v + [0.01, -0.03, -0.01][k]) })],
  [1.6, posed({ bow: GRIP })],
  [1.85, posed({ bow: GRIP })],
];
let body = keysBody(PARTS);
for (const [t, values] of KEYS) body = keyPose(body, t, values);

// The aim's pitch bends the body at the waist, as archers aim, the only pitch the body takes (Aim Spine only turns it): a Clip of the lowest spine bone bent along the aim, its
// time following the pitch from TILT below to TILT above level, the bow arm and the arrow kept square to the shoulders
const TILT = 60, WAIST = 1;
function bent(deg) {
  const x = new Float64Array(rotationOf(skeleton.names.length)), p = new Pose(skeleton).update(x, BODY), b = bone('Chest');
  p.turn(x, b, qexp(world(RIGHT).map((v) => v * deg * WAIST * DEG)));
  const r = rotationOf(b); return { Chest: qmul(skeleton.meanQ[b], qexp([x[r], x[r + 1], x[r + 2]])) };
}
let bending = keysBody(['Chest']);
for (const [t, deg] of [[0, -TILT], [1, 0], [2, TILT]]) bending = keyPose(bending, t, bent(deg));
const bend = ClipBody.parse({
  data: { body: bending },
  tags: ['archer', 'bow'],
  influence: { blend: 'replace', weights: { Chest: 1 } },
  ...defineGraph({ inputs: { pitch: number({ min: 0, max: 1, default: 0.5, description: `The aim's pitch, from ${TILT} degrees down to ${TILT} up` }) }, outputs: { pose: pose({ description: 'The waist bent along the aim' }) } }),
  time: { input: 'pitch', span: [0, 2], mode: 'follow' },
});

// The hands: three poses (Clips of one frame) and a Clip that blends them by the string hand's hold. The bow hand wraps
// the grip throughout; the string hand hooks the string in a three-finger draw (index above the nock, middle and ring
// below, bent at the first joint, thumb and little finger tucked) and opens relaxed as it lets go.
// (a finger's three ways from its joints' bends in rad, spread toward the thumb by `toward`; a thumb's as given, x toward
// the index; both on the side's palm basis, where the thumb lies at -x on the right hand and +x on the left)
const curled = ([a, b, c], toward = 0) => [a, a + b, a + b + c].map((bent) => [toward, Math.cos(bent), Math.sin(bent)]);
const handOf = (side, { thumb, ...fingers }) => {
  const s = side === 'Right' ? -1 : 1, unitOf = ([x, y, z]) => { const n = Math.hypot(x, y, z); return [s * x / n, y / n, z / n]; };
  return Object.fromEntries(Object.entries({ thumb, ...Object.fromEntries(Object.entries(fingers).map(([f, [bends, toward]]) => [f, curled(bends, toward)])) })
    .flatMap(([finger, ways]) => ways.map((way, k) => [handPart(side, finger, k), unitOf(way)])));
};
const BOW_GRIP = handOf('Left', { thumb: [[0.7, 0.6, 0.4], [0.2, 0.6, 0.8], [-0.3, 0.4, 0.9]], index: [[1, 1.1, 0.5], 0.1], middle: [[1.3, 1.4, 0.7]], ring: [[1.35, 1.4, 0.7], -0.1], pinky: [[1.4, 1.4, 0.7], -0.2] });
const HOOKED = handOf('Right', { thumb: [[0.5, 0.6, 0.6], [-0.2, 0.5, 0.85], [-0.6, 0.2, 0.75]], index: [[0.25, 1.2, 0.5], 0.1], middle: [[0.25, 1.25, 0.5]], ring: [[0.3, 1.2, 0.5], -0.1], pinky: [[1.5, 1.6, 1], -0.15] });
const OPENED = handOf('Right', { thumb: [[0.7, 0.6, 0.35], [0.4, 0.85, 0.35], [0.3, 0.9, 0.3]], index: [[0.15, 0.3, 0.2], 0.1], middle: [[0.15, 0.35, 0.2]], ring: [[0.2, 0.4, 0.25], -0.1], pinky: [[0.5, 0.7, 0.4], -0.2] });
const poseOf = (values, describe) => ClipBody.parse({ data: { hands: keyPose({ ...keysBody([]), frames: 1 }, 0, values) }, tags: ['archer', 'bow', 'hands', 'pose'], ...defineGraph({ outputs: { pose: pose({ description: describe }) } }) });
const POSES = { 'pose-bow-grip': poseOf(BOW_GRIP, 'The bow hand wrapped round the grip'), 'pose-draw-hook': poseOf(HOOKED, 'The string hand in a three-finger draw'), 'pose-release': poseOf(OPENED, 'The string hand opened as it lets go') };
const hands = ClipBody.parse({
  tags: ['archer', 'bow', 'hands'],
  ...defineGraph({ inputs: { held: number({ min: 0, max: 1, default: 0, description: 'How firmly the string hand holds the string: 1 hooked, 0 let go' }) }, outputs: { pose: pose({ description: 'The fingers gripping and drawing' }) } }),
  layers: [
    layerOf('clip', { clip: 'pose-bow-grip', loop: false }, 'Bow Grip'),
    layerOf('clip', { clip: 'pose-release', loop: false }, 'Release'),
    { ...layerOf('clip', { clip: 'pose-draw-hook', loop: false }, 'Hook'), input: 'held' },
  ],
});

const weights = { Chest2: 0.8, Chest3: 0.8, Chest4: 0.8, Neck: 1, Head: 1 };
const aimed = { space: 'aim', socket: 'Head', input: 'aim', mix: 'pose', soft: SOFT };
// (the aim as archers take it, shared by the bow and the throw: the waist bent to its pitch and the spine turned toward it)
const aiming = [
  layerOf('clip', { clip: 'bow-bend', loop: false, inputs: { pitch: { input: 'pitch' } } }, 'Aim Bend'),
  layerOf('look-at', { chains: ['spine', 'head'], space: 'input', input: 'aim', target: [0, 0, 0], spread: 1, yaw: SIDE + 40, pitch: 0, halflife: 0.1 }, 'Aim Spine'),
];
const clip = ClipBody.parse({
  data: { body },
  tags: ['archer', 'bow'],
  influence: { blend: 'replace', weights },
  ...defineGraph({
    inputs: { aim: point({ default: [0, 1.45, 12], description: 'Where the arrow is aimed: 12 m ahead at chest height alone' }), draw: number({ min: 0, max: 1, default: 0, description: 'How far the string is drawn' }), raised: number({ min: 0, max: 1, default: 0, description: 'How far the bow arm is raised toward the aim' }),
      held: number({ min: 0, max: 1, default: 0, description: 'How firmly the string hand holds the arrow: 1 while drawn, easing out as it lets go' }),
      power: number({ min: 0, max: 1, default: 0, description: 'How far the string was drawn: the draw, or as it was let go' }),
      pitch: number({ min: 0, max: 1, default: 0.5, description: "The aim's pitch, as the bend Clip takes it" }),
      loosed: number({ min: 0, max: 1, default: 0, description: 'How far into the follow-through after a loose: the string hand past the anchor, back along the jaw' }),
      shoot: event({ description: 'Looses the draw, drawn full; without it a falling draw lets down' }) },
    outputs: { pose: pose({ description: 'The upper body drawing and loosing' }), released: event({ description: 'The string let go' }) },
  }),
  layers: [
    ...aiming,
    { ...layerOf('two-bone-ik', { chain: 'left_arm', ...aimed, target: GRIP, pole: BOW_POLE }, 'Bow Hand'), input: 'raised' },
    { ...layerOf('two-bone-ik', { chain: 'right_arm', ...aimed, target: NOCKED, to: ANCHOR, by: 'power', pole: STRING_POLE }, 'String Hand'), input: 'held' },
    // (let go, the hand flies on from the anchor along the same line from the head, so a head turned further than the
    // chest, as seated, never meets it)
    { ...layerOf('two-bone-ik', { chain: 'right_arm', ...aimed, target: ANCHOR, to: LOOSED, by: 'loosed', pole: STRING_POLE }, 'Follow Through'), input: 'loosed' },
    layerOf('clip', { clip: 'bow-hands', loop: false, inputs: { held: { input: 'held' } } }, 'Hands'),
  ],
  time: { input: 'draw', span: [0, 0.8], mode: 'charge', looses: 'released', release: 'shoot' },
});
const write = (path, block) => { const file = new URL(`../projects/archer/${path}.json`, import.meta.url); mkdirSync(new URL('.', file), { recursive: true }); writeFileSync(file, `${JSON.stringify(block, null, 2)}
`); };
write('clips/bow', clip); write('clips/bow-bend', bend); write('clips/bow-hands', hands); for (const [id, p] of Object.entries(POSES)) write(`clips/${id}`, p);
console.log(`clips/bow: ${KEYS.length} keys on ${PARTS.length} bones, the bow hand ${GRIP[2]} m along the aim from the head`);

// Taking an arrow, keyed as an archer takes one from a back quiver, the bow already raised: the string hand reaches back
// over the shoulder to the nocks, pinches one, draws it straight up along the quiver, swings it up and forward over the
// shoulder as its tip leaves the quiver's mouth. From there the draw begins: the String Hand brings it to the string and
// back to the anchor along the aim. Played backward it puts one back.
// (Akai's quiver as the model has it, in the Chest4 bone's frame, measured on the model as the engine draws it, its mouth
// over her right shoulder: NOCKS, the middle of its arrows' nocks; DOWN, the way they run to their tips; MOUTH m below the nocks along it, where they leave the quiver; ARROW m long. PINCH m from the
// wrist the fingers pinch, along the hand)
const NOCKS = fromEngine([0.186, 0.334, -0.23]), DOWN = fromEngine([-0.312, -0.941, 0.129]), MOUTH = 0.3, ARROW_LENGTH = 0.78, PINCH = 0.09;
// (a nock `d` m up out of the quiver, below it when less than 0; PULL m it is drawn straight up, as far as her arm reaches)
const nockAt = (d) => NOCKS.map((v, k) => v - d * DOWN[k]), MOUTH_AT = nockAt(-MOUTH), UP = DOWN.map((v) => -v), PULL = 0.15;
// (sheathed: the arrow `out` m out of the quiver's mouth, its tip in it, and the pose pinching its nock: tipped from the
// quiver's line as little as her arm needs to reach it, whichever way round it reaches best, so its tip goes into the
// mouth first and it then slides straight down the quiver, as an archer puts one back, and draws one out the same way;
// REACHED m short counts as reached, tried every STEP_TIP rad of tip up to TIPPED and AROUND ways round; out of her
// reach, as near as she gets)
const NECK_CLEAR = 0.15, REACHED = 0.01, STEP_TIP = 2 * DEG, AROUND = 24, TIPPED = 120 * DEG;
const [SIDE_A, SIDE_B] = (() => { const t = Math.abs(UP[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0], a = cross(UP, t), l = Math.hypot(...a), u = a.map((v) => v / l); return [u, cross(UP, u)]; })();
function sheathed(out, near, mouth = MOUTH_AT) {
  return leastTipped((u) => Object.assign(posed({ bow: GRIP, pinch: mouth.map((v, j) => v + out * u[j]), way: u.map((v) => -v), from: near }), { dir: u }), near);
}
// the key `make` gives the least tipped from the quiver's line, up it, that reaches with the arm NECK_CLEAR m from the
// neck's line (clear of her neck, her hood and collar about it), every way round; following a key `near`, of those clear
// the one the arm moves least to from it, its wrist and elbow travel and its joints' turn (TURNING m a radian), so the
// arm goes on from key to key; none clear, the clearest that reaches; none reaching, the nearest; these two also by the
// arm's move from `near`, SETTLING m short or clear a metre of it, so a key just out of reach never flips the arm
const TURNING = 0.3, SETTLING = 0.05;
function leastTipped(make, near) {
  let nearest = null, cramped = null, closest = null;
  const turn = (k) => Math.max(...RIGHT_ARM.map((n) => 2 * Math.acos(Math.min(1, Math.abs(k[n].reduce((s, v, e) => s + v * near[n][e], 0))))));
  const travel = (k) => distance(k.wrist, near.wrist) + distance(k.at('RightElbow'), near.at('RightElbow')) + TURNING * turn(k), moved = (k) => (near ? SETTLING * travel(k) : 0);
  for (let a = 0; a <= TIPPED; a += STEP_TIP) {
    const keys = Array.from({ length: a ? AROUND : 1 }, (_, k) => {
      const b = 2 * Math.PI * k / AROUND;
      return make(UP.map((u, j) => u * Math.cos(a) + Math.sin(a) * (SIDE_A[j] * Math.cos(b) + SIDE_B[j] * Math.sin(b))));
    }), reached = keys.filter((k) => k.miss < REACHED), clear = reached.filter((k) => k.clear >= NECK_CLEAR);
    if (clear.length && !near) return clear.reduce((m, k) => (k.miss < m.miss ? k : m));
    for (const k of clear) if (near && (!closest || travel(k) < travel(closest))) closest = k;
    for (const k of reached) if (!cramped || k.clear - moved(k) > cramped.clear - moved(cramped)) cramped = k;
    for (const k of keys) if (!nearest || k.miss + moved(k) < nearest.miss + moved(nearest)) nearest = k;
  }
  return closest ?? cramped ?? nearest;
}
// (the way the string elbow points off the line from shoulder to wrist)
function bendOf(p) {
  const [s, e, w] = RIGHT_ARM.map((b) => p.joint[bone(b)]);
  return e.map((v, k) => v - (s[k] + w[k]) / 2);
}
// (a point in the chest's frame, about the chest)
function inChestFrame(p, at) {
  const chest = bone('Chest4');
  return rotate([0, 0, 0], qconj([0, 0, 0, 0], p.turned[chest]), at.map((v, k) => v - p.joint[chest][k]));
}
// (the least m between the string arm's upper arm and forearm and the neck's line, Neck to Head)
function neckClear(p) {
  const [s, e, w] = RIGHT_ARM.map((b) => p.joint[bone(b)]), neck = [p.joint[bone('Neck')], p.joint[bone('Head')]];
  return Math.min(segmentGap(s, e, ...neck), segmentGap(e, w, ...neck));
}
// (each key's time; the hand up in front of her shoulder from hanging by UP, as the bow rises, at the quiver by REACH; the
// arrow pinched by GRIPPED and out of the quiver by CLEARED, its tip at the mouth; SLID, the shares of the way out from
// PULL to the tip at the mouth, keyed between them, timed by the hand's travel; RISE s the Take layer comes in over,
// quickly, over the arm as it hangs, so the blend never meets a pose half a turn away; FADE s it goes over)
const TAKE = { up: 0.2, reach: 0.5, gripped: 0.6, pulled: 0.9, cleared: 1.1 }, SLID = [0.25, 0.5, 0.75, 0.9], RISE = 0.15, FADE = 0.3;
// keys timed from `from` to `to` by how far the wrist travels between them
function byTravel(keys, from, to) {
  const travel = keys.map((k, i) => (i ? distance(k.wrist, keys[i - 1].wrist) : 0)), total = travel.reduce((s, d) => s + d, 0);
  let t = 0;
  return keys.map((k, i) => [from + (to - from) * (t += travel[i]) / total, k]);
}
// (arrows picked up, held across her palm as the runtime draws them: PALM, a point of their line in the right wrist's
// frame, GRIP_AT m of each behind it toward the nock)
const PALM = [-0.065, -0.022, 0], GRIP_AT = 0.37;
// (BESIDE: where the hand comes up on its way, in front of the right shoulder and outside it, the elbow leading, so it
// rises and falls clear of the body)
const BESIDE = fromEngine([0.3, 0.3, 0.15]), COME_UP = posed({ bow: GRIP, pinch: BESIDE, way: UP });
// (the string arm part way between two keys, each joint turned the short way round, as an arm swings)
// (as many keys between as keep each step's turn at any joint of the arm within STEP_TURN)
const STEP_TURN = 30 * DEG;
const turnOf = (a, b) => Math.max(...RIGHT_ARM.map((n) => 2 * Math.acos(Math.min(1, Math.abs(a[n].reduce((s, v, e) => s + v * b[n][e], 0))))));
const between = (a, b) => { const n = Math.max(2, Math.ceil(turnOf(a, b) / STEP_TURN)); return Array.from({ length: n - 1 }, (_, i) => [posed({ bow: GRIP, from: { x: armBetween(a, b, (i + 1) / n) }, turnHand: false })]); };
// (the string arm's turns part way from key `a`'s to key `b`'s, each the short way round)
function armBetween(a, b, f) {
  const x = new Float64Array(a.x);
  for (const name of RIGHT_ARM) {
    const r = rotationOf(bone(name)), qa = qexp([...a.x.subarray(r, r + 3)]), qb = qexp([...b.x.subarray(r, r + 3)]), side = qa.reduce((s, v, e) => s + v * qb[e], 0) < 0 ? -1 : 1;
    const q = qa.map((v, e) => v + f * (side * qb[e] - v)), l = Math.hypot(...q);
    x.set(qlog(q.map((v) => v / l)), r);
  }
  return x;
}
// (CLEAR_LEG m further out than HANG, clear of the thigh as the layer comes in and goes)
const CLEAR_LEG = 0.05;
const HUNG = posed({ bow: GRIP, hang: HANG.map((v, k) => v + [CLEAR_LEG, 0, 0][k]) });
// (from where the arm is: the Take layer's weight rises over the reach as its first key is reached for)
// (each key solved from the one before, so the arm turns the least between them)
const AT_NOCKS = posed({ bow: GRIP, pinch: NOCKS, way: DOWN, from: COME_UP });
const SLIDING = [MOUTH + PULL, ...SLID.map((f) => MOUTH + PULL + f * (ARROW_LENGTH - MOUTH - PULL)), ARROW_LENGTH].reduce((keys, out) => [...keys, sheathed(out, keys.at(-1) ?? AT_NOCKS)], []);
// Putting arrows back, played backward past CLEARED: the take the other way round. Brought up in front of her shoulder,
// the grip slid from across the palm to a pinch at the nock, the tip set in the quiver's mouth and slid down its line the
// way it came out, let go at the nocks, the hand away in front of her shoulder and down to hang as it was. It starts with
// the arm hanging, as it is, held while the Take layer comes in (a blend toward a pose half a turn away would flip). Each
// stretch takes the hand's travel at HAND_SPEED m/s or the arm's turn at TURN_SPEED rad/s, whichever is longer, its keys
// spaced evenly through it (by the hand's travel down the quiver), so the arm keeps one pace through a stretch
// (RAISED: the hand lifted on up in front of her shoulder, the elbow forward, the arrow pointing as it will go into the
// quiver, so the arm rises before it reaches back)
const HAND_SPEED = 2.5, TURN_SPEED = 5 * Math.PI, TOP = SLIDING.at(-1);
const RAISED = posed({ bow: GRIP, pinch: fromEngine([0.28, 0.62, 0.1]), way: TOP.dir.map((v) => -v), from: COME_UP });
const swing = (a, b) => ({ keys: [...between(a, b).map(([k]) => k), b], span: Math.max(distance(a.wrist, b.wrist) / HAND_SPEED, turnOf(a, b) / TURN_SPEED) });
const slide = (keys) => { const run = byTravel(keys, 0, 1), long = keys.slice(1).reduce((d, k, i) => d + distance(k.wrist, keys[i].wrist), 0); return { keys: keys.slice(1), share: run.slice(1).map(([f]) => f), span: long / HAND_SPEED }; };
const STRETCHES = [{ keys: [HUNG], span: RISE }, swing(HUNG, COME_UP), swing(COME_UP, RAISED), swing(RAISED, TOP), slide([...SLIDING.slice().reverse(), AT_NOCKS]), swing(AT_NOCKS, COME_UP), swing(COME_UP, HUNG)];
const PUTTING = STRETCHES.reduce((ts, { keys, span, share }) => { const t0 = ts.at(-1)[0]; return [...ts, ...keys.map((k, i) => [t0 + span * (share?.[i] ?? (i + 1) / keys.length), k])]; }, [[0, HUNG]]);
// (on the Clip's time, played backward from START to END, just past the take's keys: the tip at the mouth at ENTERS, let
// go at IN)
const STOW = (() => {
  const end = PUTTING.at(-1)[0], at = (t) => TAKE.cleared + 0.05 + end - t, of = (key) => at(PUTTING.find(([, k]) => k === key)[0]);
  return { keys: PUTTING.map(([t, k]) => [at(t), k]), start: at(0), enters: of(TOP), in: of(AT_NOCKS), end: at(end) };
})();
const TAKE_KEYS = [
  [0, HUNG],
  ...between(HUNG, COME_UP).map(([k], i, all) => [TAKE.up * (i + 1) / (all.length + 1), k]),
  [TAKE.up, COME_UP],
  ...between(COME_UP, AT_NOCKS).map(([k], i, all) => [TAKE.up + (TAKE.reach - TAKE.up) * (i + 1) / (all.length + 1), k]),
  [TAKE.reach, AT_NOCKS],
  [TAKE.gripped, AT_NOCKS],
  ...byTravel(SLIDING, TAKE.pulled, TAKE.cleared),
  ...STOW.keys.reverse(),
];
// (the string arm alone: the bow arm and chest play on as the bow's own layers hold them, raised or not)
const STRING_ARM = ['RightCollar', 'RightShoulder', 'RightElbow', 'RightWrist'], stringArm = (values) => Object.fromEntries(STRING_ARM.map((b) => [b, values[b]]));
let taking = keysBody(STRING_ARM);
for (const [t, values] of TAKE_KEYS) taking = keyPose(taking, t, stringArm(values));
write('clips/take', ClipBody.parse({
  data: { body: taking },
  tags: ['archer', 'bow'],
  influence: { blend: 'replace' },
  ...defineGraph({ inputs: { taken: number({ min: 0, max: 1, default: 0, description: 'How far through taking an arrow: 0 the hand by her side, 1 out of the quiver' }) }, outputs: { pose: pose({ description: 'The string arm taking an arrow' }) } }),
  // (played at the Quiver's time exactly: it eases its own playhead, and a spring on a jump to a pose-matched key would
  // sweep the keys between)
  time: { input: 'taken', span: [0, STOW.start], mode: 'follow', halflife: 0 },
}));

// The throw: a stone brought up by the shoulder, wound back behind the head as the action is held (the chest turned away,
// the other arm ahead toward the aim), then let go: the arm whips through ahead and follows through down across the body
// as the chest turns to the aim. Keyed as the bow is, on the aim's line from the head (right, up, ahead).
const THROW_KEYS = [
  [0, posed({ bow: [-0.05, -0.35, 0.35], string: [0.22, -0.12, 0.05], open: 0, drawing: false })],
  [0.6, posed({ bow: [0.02, -0.12, 0.5], string: [0.32, 0.08, -0.32], open: 35, drawing: false })],
  [0.75, posed({ bow: [-0.25, -0.4, 0.2], string: [0.02, -0.02, 0.5], open: -35, drawing: false })],
  [0.95, posed({ bow: [-0.35, -0.55, 0.0], string: [-0.25, -0.72, 0.32], open: -50, drawing: false })],
  [1.3, posed({ bow: [-0.35, -0.55, 0.0], string: [-0.25, -0.72, 0.32], open: -50, drawing: false })],
];
let throwing = keysBody(PARTS);
for (const [t, values] of THROW_KEYS) throwing = keyPose(throwing, t, values);
write('clips/throw', ClipBody.parse({
  data: { body: throwing },
  tags: ['archer', 'throw'],
  influence: { blend: 'replace', weights },
  ...defineGraph({ inputs: { wind: number({ min: 0, max: 1, default: 0, description: 'How far the throw is wound up' }), aim: point({ default: [0, 1.45, 12], description: 'Where the stone is aimed' }),
    pitch: number({ min: 0, max: 1, default: 0.5, description: "The aim's pitch, as the bend Clip takes it" }), fire: event({ description: 'Throws the wind-up, wound full; without it a falling wind-up lets down' }) }, outputs: { pose: pose({ description: 'The arm winding up and throwing' }), released: event({ description: 'The stone let go' }) } }),
  layers: aiming,
  time: { input: 'wind', span: [0, 0.6], mode: 'charge', looses: 'released', release: 'fire' },
}));

// Items picked up one handed: an arrow stuck where it hit, pinched near its nock, and a stone, held from above. Each
// socket's wrist is where the grip seats the shape (grips.js), worked out in the item's own frame (right, up, ahead), the
// palm coming against `normal` with the fingers along `grip`.
// (the item's frame in the world at no turn: its right is the world's -x, as items.js has it)
const mirror = ([x, y, z]) => [-x, y, z];
function socket(shape, grip, { at, normal, fingers }) {
  const placed = placeOn(shape, grip, { from: mirror(normal.map((v) => -v)), fingers: mirror(fingers), near: mirror(at) });
  return { name: 'right', part: 'RightWrist', at: mirror(placed.wrist).map((v) => +v.toFixed(3)), normal, grip: fingers };
}
const ARROW_SIZE = [0.012, 0.78, 0.012], ROCK_SIZE = [0.11, 0.09, 0.1];
const ITEMS = {
  // (its shaft along its up, the tip up; taken near the nock, the palm coming from where it was shot)
  arrow: { size: ARROW_SIZE, mass: 0.03, shape: 'rod', grip: 'pinch', hold: { ahead: 0.2, below: 0.3, ease: 0 },
    sockets: [socket({ kind: 'rod', from: [0, -0.39, 0], to: [0, 0.39, 0], radius: 0.006 }, 'pinch', { at: [0, -0.28, 0], normal: [0, 0, -1], fingers: [1, 0, 0] })] },
  rock: { size: ROCK_SIZE, mass: 0.6, shape: 'ball', grip: 'hold', hold: { ahead: 0.2, below: 0.3, ease: 0 },
    sockets: [socket({ kind: 'ball', centre: [0, 0, 0], radius: ROCK_SIZE[0] / 2 }, 'hold', { at: [0, 0, 0], normal: [0, 1, 0], fingers: [0, 0, 1] })] },
};
for (const [id, values] of Object.entries(ITEMS)) write(`items/${id}`, { id, ...values });

// ---- the Character: the fire action held draws the bow as far as it is held, aimed where the camera's ray meets the
// scene; the spine turns toward the aim within its limits and the feet turn for the rest; released, an arrow flies the arc
const wire = (input) => ({ input }), held = (socket) => ({ value: [0, 0, 0], space: 'socket', socket });
// (s: the halflife her look follows the aim by)
const WATCH = 0.15;
const node = (kind, name, inputs = {}) => layerOf(kind, { inputs }, name);
const nodes = [
  node('action', 'Aiming', { action: { value: 'aim' }, prompt: { value: 'Draw' }, promptHeld: { value: 'Let Down' } }),
  node('action', 'Fire', { action: { value: 'fire' } }),
  // (aimed from level with her, so the ground or a box beside her is never what she aims at)
  node('view-ray', 'View', { past: { value: true } }),
  node('raycast', 'Sight', { from: wire('View.from'), dir: wire('View.dir') }),
  // (at the pace her spine turns to it, Watch's halflife, so the arms aiming along it never get ahead of her chest)
  node('smooth', 'Aim', { value: wire('Sight.at'), halflife: { value: WATCH } }),
  // (stones lying about, picked up and thrown as the bow is shot: holding one, aim winds up a throw and fire throws it)
  { ...Layer.parse({ kind: 'rocks', name: 'Rocks' }), settings: { inputs: { pull: wire('Aiming.value'), fire: wire('Fire.pressed'), reaches: wire('Face.reaches'), wound: wire('Wind.amount'), thrown: wire('Throw.released'), arc: wire('Arc.points'), hit: wire('Arc.hit'), at: wire('Arc.at'), normal: wire('Arc.normal') } } },
  node('charge', 'Wind', { pull: wire('Rocks.wind'), time: { value: 0.5 }, fall: { value: 0.1 } }),
  // (an arrow taken from the quiver before the draw: the pull reaches Draw once it is in hand; arrows picked up are held,
  // then put back)
  { ...Layer.parse({ kind: 'quiver', name: 'Quiver' }), settings: { inputs: { pull: wire('Aiming.value'), down: wire('Rocks.down'), fire: wire('Fire.pressed'), released: wire('Bow.released'), raised: wire('Draw.raised'), reaches: wire('Face.reaches'), faced: wire('Face.faced'),
    keys: { value: { up: TAKE.up, gripped: TAKE.gripped, cleared: TAKE.cleared, let: STOW.in, stowed: STOW.end, stowing: STOW.start, enters: STOW.enters, mouth: MOUTH, pinch: PINCH, palm: PALM, nock: GRIP_AT } } } } },
  node('charge', 'Draw', { pull: wire('Quiver.pull') }),
  // (the bow arm raised from the press, lowered at once where she cannot aim, the arrow taken with it up, and lowered after the follow-through)
  node('charge', 'Raise', { pull: wire('Quiver.raised'), time: { value: 0.3 }, fall: { value: 0.4 } }),
  // (the string hand's hold on the arrow from when it is in hand, eased out as it lets go so the hand flies back from where it was)
  node('charge', 'Hold', { pull: wire('Quiver.ready'), time: { value: 0.35 }, fall: { value: 0.15 } }),
  // (the follow-through after a loose, as quick as the hold lets go, eased out as the hand comes down)
  node('charge', 'Follow', { pull: wire('Quiver.following'), time: { value: 0.05 }, fall: { value: 0.25 } }),
  // (seated, the aim held within her reach, so the bow and spine never follow it round behind her)
  // (the weapon in hand, the bow or a stone: what the shared Arc and Face read)
  { ...Layer.parse({ kind: 'weapon', name: 'Weapon' }), settings: { inputs: { stone: wire('Rocks.holds'), bowFrom: wire('Bow Drawn.tip'), bowAlong: wire('Bow Drawn.way'), bowPower: wire('Draw.power'), bowHeld: wire('Draw.held'), bowRaised: wire('Draw.raised'), bowSlowest: { value: 12 }, bowFastest: { value: 55 }, bowSlack: { value: 10 },
    stoneFrom: wire('Thrown.from'), stonePower: wire('Wind.power'), stoneHeld: wire('Wind.held'), stoneRaised: wire('Wind.raised'), stoneSlowest: { value: 5 }, stoneFastest: { value: 19 }, stoneSlack: { value: 30 } } } },
  node('face-toward', 'Face', { target: wire('Arc.aim'), on: wire('Weapon.raised'), slack: wire('Weapon.slack'), offset: { value: SIDE } }),
  node('angles', 'Aim Angles', { target: wire('Arc.aim') }),
  node('map-range', 'Aim Pitch', { value: wire('Aim Angles.pitch'), fromMin: { value: -TILT }, fromMax: { value: TILT } }),
  // (her eyes on where she aims, drawn or not, as the camera turns or the pointer moves, the spine following a little,
  // more toward the neck; drawing, Aim Spine turns the rest)
  layerOf('look-at', { chains: ['spine', 'head'], spread: 0.35, space: 'input', input: 'Aim.value', target: [0, 0, 0], yaw: 70, pitch: 45, halflife: WATCH }, 'Watch'),
  { ...Layer.parse({ kind: 'focus', name: 'Focus' }), settings: { inputs: { amount: wire('Draw.amount'), held: wire('Draw.held'), at: wire('Sight.at') } } },
  layerOf('clip', { clip: 'bow', loop: false, inputs: { shoot: wire('Quiver.shoot'), aim: wire('Face.within'), draw: wire('Draw.amount'), raised: wire('Raise.amount'), held: wire('Hold.amount'), power: wire('Draw.power'), pitch: wire('Aim Pitch.result'), loosed: wire('Follow.amount') } }, 'Bow'),
  { ...Layer.parse({ kind: 'tremor', name: 'Strain', input: 'Focus.strain' }), settings: { chains: ['left_arm', 'right_arm'], degrees: 0.35, hz: 9 } },
  // (each arc traced through the scene only while it is shown, drawing or winding up; its velocity, which the shot takes,
  // needs no trace)
  node('ballistic', 'Arc', { from: wire('Weapon.from'), along: wire('Weapon.along'), target: wire('Aim.value'), power: wire('Weapon.power'), trace: wire('Weapon.held'), slowest: wire('Weapon.slowest'), fastest: wire('Weapon.fastest') }),
  layerOf('clip', { clip: 'throw', loop: false, inputs: { wind: wire('Rocks.throw'), fire: wire('Rocks.fire'), aim: wire('Face.within'), pitch: wire('Aim Pitch.result') } }, 'Throw'),
  // (a stone an arrow strikes is pushed by it: the arrow glances off, as off any stone)
  node('projectiles', 'Thrown', { pushes: wire('Arrows.struck'), fire: wire('Throw.released'), from: held('RightWrist'), velocity: wire('Arc.velocity'), keep: { value: true }, roll: { value: true }, kickers: { value: ['LeftToe', 'RightToe', 'LeftAnkle', 'RightAnkle'] }, lying: wire('Rocks.lying'), mass: { value: 0.6 }, item: { value: 'rock' }, asset: { value: 'sphere' }, size: { value: ROCK_SIZE }, colour: { value: '#8a8580' } }),
  // (the fingers round what the string hand holds: a stone, or the arrows picked up)
  { ...layerOf('hand-grip', { hand: 'Right', grip: 'hold', place: 'fingers', geometry: 'Rocks.stone' }, 'Hold Stone'), input: 'Rocks.holding' },
  { ...layerOf('hand-grip', { hand: 'Right', grip: 'hold', place: 'fingers', geometry: 'Quiver.bundle' }, 'Hold Arrows'), input: 'Quiver.holding' },
  // (the string arm taking an arrow from the quiver and bringing it to the string, or putting one back, as Take keys it)
  node('charge', 'Taking', { pull: wire('Quiver.taking'), time: { value: RISE }, fall: { value: FADE } }),
  { ...layerOf('clip', { clip: 'take', loop: false, inputs: { taken: wire('Quiver.taken') } }, 'Take'), input: 'Taking.amount' },
  { ...layerOf('hand-grip', { hand: 'Right', grip: 'pinch', place: 'fingers', geometry: 'Quiver.pinched' }, 'Pinch Arrow'), input: 'Quiver.pinching' },
  node('projectiles', 'Arrows', { fire: wire('Quiver.loose'), look: wire('Quiver.look'), from: wire('Bow Drawn.tip'), velocity: wire('Arc.velocity'), keep: { value: true }, item: { value: 'arrow' }, bounce: { value: 0.1 } }),
  { ...Layer.parse({ kind: 'score', name: 'Score' }), settings: { inputs: { struck: wire('Arrows.struck'), smashed: wire('Thrown.struck') } } },
  { ...Layer.parse({ kind: 'targets', name: 'Target Dummies' }), settings: { inputs: { struck: wire('Arrows.struck'), smashed: wire('Thrown.struck') } } },
  // (the drawn arrow turned by the spine onto the way that lands the arc on the aim: her model's arms and the pose point it a little off)
  { ...layerOf('look-at', { chains: ['spine'], spread: 0.6, space: 'input', input: 'Face.within', target: [0, 0, 0], axis: 'between', from: { socket: 'RightWrist', input: 'Bow Drawn.nocked' }, to: { socket: 'LeftWrist', input: 'Bow Drawn.tipped' }, yaw: 90, pitch: 60, halflife: 0.03 }, 'Aim Arrow'), input: 'Hold.amount' },
  { ...Layer.parse({ kind: 'bow', name: 'Bow Drawn' }), settings: { inputs: { draw: wire('Draw.amount'), raised: wire('Raise.amount'), held: wire('Hold.amount'), drawing: wire('Draw.held'), arrow: wire('Quiver.arrow'), arc: wire('Arc.points'), hit: wire('Arc.hit'), at: wire('Arc.at'), normal: wire('Arc.normal') } } },
  // (the view riding each arrow loosed while on, time slowing through its flight; the follow action toggles `on`)
  { ...Layer.parse({ kind: 'follow', name: 'Follow Arrow' }), settings: { inputs: { on: { value: false }, flying: wire('Arrows.flying'), time: wire('Arc.time'), drawing: wire('Draw.held'), drawn: wire('Quiver.drawn'), holding: wire('Fire.held'), aiming: wire('Aiming.pressed') } } },
];
// (made through Aya's own commands as a user would: Default from its preset, the nodes added after its layers)
const doc = createDoc(), run = (name, input) => call({ doc }, name, input);
run('character.from_preset', { preset: 'default', id: 'linked' });
run('data.make_local_copy', { path: 'characters["linked"]', id: 'archer' });
doc.set(['characters', 'linked'], undefined);
doc.set(['characters', 'archer', 'name'], 'Archer');
// (her arms kept out of her own body as out of walls: a seated hand off her thigh as she turns to look, a lowered one past it)
const clear = (l) => (l.kind === 'limbs-clear' ? { ...l, settings: { ...l.settings, body: true } } : l);
const slot = Layer.parse({ kind: 'slot', name: 'Upper Body', settings: { part: 'pose', mode: 'one' } });
doc.set(['characters', 'archer', 'layers'], [...doc.get(['characters', 'archer', 'layers']).map(clear), slot]);
doc.set(['characters', 'archer', 'skillsets'], ['archery']);
// (its archery a Skillset any Character with the Slot can play, its aim and fire bound in maps of its own, kept by hand)
doc.set(['skillsets', 'archery'], { id: 'archery', name: 'Archery', for: 'archer', fills: [{ slot: 'Upper Body', layers: nodes, outputs: {} }], rules: [], inputmaps: ['archery-keyboard', 'archery-gamepad', 'archery-touch'] });
doc.set(['cameras', 'play'], presetLink(Camera, 'play', 'shoulder'));
// (arrows stuck in a dummy are picked up too: up to head height)
doc.set(['rules', 'pick', 'override', 'height'], [0, 1.8]);
for (const [collection, blocks] of Object.entries(doc.stored)) for (const [id, block] of Object.entries(blocks)) write(`${collection}/${id}`, block);
console.log(`skillsets/archery: ${nodes.length} nodes in the Upper Body Slot; ${Object.entries(doc.stored).map(([c, b]) => `${Object.keys(b).length} ${c}`).join(', ')}`);
