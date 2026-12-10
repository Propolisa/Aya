// Aya's own idle (aya/idle in src/clips/built-in.json), keyed by hand on Default's model: a person standing at ease,
// upright as the corpus stands, knees soft, feet under the hips and turned out a little, arms hanging. Over a loop of
// LOOP s they breathe twice, shift their weight from foot to foot once and let their gaze drift. Every key is solved
// afresh: the spine set, the feet and hands placed by two-bone IK. Usage: node --import ./scripts/node-vite.mjs scripts/idle-clip.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { nodeModelFile } from '../src/motion/runtimes/node.mjs';
import { loadModel } from '../src/motion/model.js';
import { Pose, twoBoneIk, fromCharacter, rotate, axisAngle, qmul, qconj } from '../src/motion/kinematics.js';
import { rotationOf, ROOT } from '../src/motion/body.js';
import { CANONICAL_RIGHT } from '../src/motion/handedness.js';
import { qexp } from '../src/corpus/analysis.js';
import { keysBody, keyPose } from '../src/clips/formats.js';
import { ClipBody } from '../src/clips/clip.js';
import { pipelineOf } from '../src/motion/runtimes/pipeline.js';
import { libraries } from '../src/core/library.js';
import { presets } from '../src/motion/skeleton.js';
import '../src/motion/preset-library.js';

const pipeline = pipelineOf({ pipelines: { default: libraries.get('presets').block('pipelines', 'default') } }, 'default');
const { skeleton } = loadModel(await nodeModelFile(pipeline)), bone = (n) => skeleton.names.indexOf(n);
const DEG = Math.PI / 180, SIDES = { Left: -1, Right: 1 }, LOOP = 8, STEP = 0.5;
// (a direction in the character's frame, right, up, ahead, in the world)
const world = (v) => Array.from(fromCharacter(new Float64Array(3), v, 0, CANONICAL_RIGHT));
const RIGHT = world([1, 0, 0]), UP = world([0, 1, 0]), AHEAD = world([0, 0, 1]);
const times = (...qs) => qs.reduce((a, b) => qmul(new Float64Array(4), a, b));
const about = (axis, deg) => axisAngle(new Float64Array(4), ...axis, deg * DEG);
// (a turn about `axis` whose positive way takes `from` toward `to`)
const toward = (axis, from, to) => { const v = rotate([0, 0, 0], about(axis, 1), from); return Math.sign(v.reduce((s, e, k) => s + (e - from[k]) * to[k], 0)); };
const FORWARD = toward(RIGHT, UP, AHEAD), OUTWARD = toward(UP, AHEAD, RIGHT);
const { neutral } = presets.get('aya'), AXIAL = Object.keys(neutral);

// The stance: ankles ANKLE m over the floor and toes TOE, STANCE of the hips' width out from under them and TOE_OUT degrees turned
// out; knees KNEE degrees bent. The hands hang ARM of the way down from the shoulder, ABDUCT degrees out and FLEX ahead.
const ANKLE = 0.136, TOE = 0.02, STANCE = 1.15, TOE_OUT = 8, KNEE = 4, ELBOW = 12, ABDUCT = 6, FLEX = 4;
const distance = (a, b) => Math.hypot(...a.map((v, k) => v - b[k]));

// the pose at one instant, as channels on a Pose: `breath` (-1 out to 1 in), `sway` (-1 on the left foot to 1 on the
// right), `gaze` [yaw, pitch] degrees
function standing({ breath, sway, gaze }, height) {
  const x = new Float64Array(rotationOf(skeleton.names.length)), body = { heading: 0, position: [0, 0, 0], base: 0 };
  x[ROOT.height] = height;
  const p = new Pose(skeleton).update(x, body), set = (b, q) => p.turn(x, b, times(q, qconj(new Float64Array(4), p.turned[b])));
  // the spine as the corpus stands, its chest lifting with each breath; the hips rolled onto the loaded leg and the chest
  // rolled back over them, so the shoulders stay level; the head drifting with the gaze
  const lift = { Chest2: -0.5, Chest3: -0.5, Chest4: -0.4 }, roll = { Hips: 1.2, Chest: -0.7, Chest2: -0.3, Neck: -0.2 };
  let pitch = 0;
  for (const n of AXIAL) {
    pitch += neutral[n] + (lift[n] ?? 0) * breath;
    const turns = { Neck: 0.4, Head: 0.6 }[n] ?? 0;
    set(bone(n), times(about(UP, -OUTWARD * turns * gaze[0]), about(AHEAD, (roll[n] ?? 0) * sway), about(RIGHT, FORWARD * (pitch + (n === 'Head' ? gaze[1] : 0)))));
  }
  p.update(x, body);
  for (const [side, s] of Object.entries(SIDES)) {
    // the collar raised a little with each breath
    set(bone(`${side}Collar`), about(AHEAD, -s * 1.2 * breath));
    p.update(x, body);
    // the leg: its foot under the hip, its knee over its toes
    const [hip, knee, ankle] = ['Hip', 'Knee', 'Ankle'].map((n) => bone(`${side}${n}`)), out = s * STANCE * Math.abs(p.joint[hip].reduce((a, v, k) => a + v * RIGHT[k], 0));
    const foot = world([out, ANKLE, 0.0]), outward = about(UP, OUTWARD * s * TOE_OUT);
    twoBoneIk(p, x, hip, knee, ankle, foot, rotate([0, 0, 0], outward, AHEAD), 0); p.update(x, body);
    set(ankle, outward); set(bone(`${side}Toe`), outward); p.update(x, body);
    // (the foot pitched so its toe rests TOE over the floor, as the ground reads a planted foot: methods/ground.js)
    const sole = p.joint[bone(`${side}Toe`)].map((v, k) => v - p.joint[ankle][k]), length = Math.hypot(...sole);
    p.turn(x, ankle, about(rotate([0, 0, 0], outward, RIGHT), FORWARD * (Math.asin(sole[1] / length) - Math.asin((TOE - ANKLE) / length)) / DEG)); p.update(x, body);
    // the arm: the hand down by the thigh, the elbow a little behind
    const [shoulder, elbow, wrist] = ['Shoulder', 'Elbow', 'Wrist'].map((n) => bone(`${side}${n}`));
    const upper = distance(p.joint[shoulder], p.joint[elbow]), fore = distance(p.joint[elbow], p.joint[wrist]), reach = Math.sqrt(upper ** 2 + fore ** 2 + 2 * upper * fore * Math.cos(ELBOW * DEG));
    const down = [s * Math.sin(ABDUCT * DEG), -Math.cos(ABDUCT * DEG), Math.sin(FLEX * DEG)], hand = world(down).map((v, k) => p.joint[shoulder][k] + reach * v);
    twoBoneIk(p, x, shoulder, elbow, wrist, hand, world([s * 0.3, 0, -1]), 0); p.update(x, body);
  }
  return { x, p };
}
// (each bone's local rotation, as a Clip keys it)
const partsOf = ({ x }) => Object.fromEntries(skeleton.names.map((n, b) => { const r = rotationOf(b); return [n, Array.from(times(skeleton.meanQ[b], qexp([x[r], x[r + 1], x[r + 2]])))]; }));
// (how far the left knee bends with the hips at `height`, degrees)
const kneeAt = (height) => {
  const { p } = standing({ breath: 0, sway: 0, gaze: [0, 0] }, height), [a, b, c] = ['LeftHip', 'LeftKnee', 'LeftAnkle'].map((n) => p.joint[bone(n)]);
  const u = a.map((v, k) => v - b[k]), w = c.map((v, k) => v - b[k]);
  return 180 - Math.acos(u.reduce((s, v, k) => s + v * w[k], 0) / Math.hypot(...u) / Math.hypot(...w)) / DEG;
};
let low = 0.8, high = 1.1;
for (let i = 0; i < 30; i++) { const mid = (low + high) / 2; if (kneeAt(mid) > KNEE) low = mid; else high = mid; }
const HEIGHT = +((low + high) / 2).toFixed(4);

// (the loop's motions, each a whole number of times round it)
const wave = (t, times, phase = 0) => Math.sin(2 * Math.PI * times * t / LOOP + phase);
let body = keysBody(['root', ...skeleton.names]);
body.frames = LOOP * body.fps;
for (let t = 0; t <= LOOP; t += STEP) {
  const breath = wave(t, 2), sway = wave(t, 1), gaze = [4 * wave(t, 1, 1) + 1.5 * wave(t, 3, 0.4), 1.2 * wave(t, 2, 2)];
  body = keyPose(body, t, { root: [0, HEIGHT - 0.003 * Math.abs(sway), 0], ...partsOf(standing({ breath, sway, gaze }, HEIGHT)) });
}
const idle = ClipBody.parse({ data: { body }, tags: ['idle', 'standing'] });
const FILE = 'src/clips/built-in.json', built = JSON.parse(readFileSync(FILE, 'utf8'));
writeFileSync(FILE, `${JSON.stringify({ ...built, 'aya/idle': idle })}\n`);
console.log(`aya/idle: ${LOOP} s, hips at ${HEIGHT} m, knees ${kneeAt(HEIGHT).toFixed(1)} degrees bent`);
