// The body as capsules, one a bone, sized from the skeleton: radii for an adult whose thigh is THIGH m long, scaled by
// this skeleton's thigh. A part past a leaf joint (the head, a hand, a toe's tip) reaches on along its bone.
const THIGH = 0.44;
// [the bone's child joint, kind, radius (m), what the part is called where not its kind, a part past it when it is a
// leaf: [kind, reach (m), radius (m)]]. A foot is its bone line, near enough: the toe joint stands on the sole.
const BONES = [
  [/^(Chest\d*|Spine\d*)$/, 'torso', 0.12],
  [/^Neck$/, 'torso', 0.1],
  [/Hip$/, 'torso', 0.09, 'hip'],
  [/(Collar|Shoulder)$/, 'torso', 0.06, 'shoulder'],
  [/^Head$/, 'neck', 0.05, null, ['head', 0.14, 0.1]],
  [/Elbow$/, 'arm', 0.045],
  [/Wrist$/, 'forearm', 0.038, null, ['hand', 0.12, 0.035]],
  [/Knee$/, 'thigh', 0.065],
  [/Ankle$/, 'shin', 0.045],
  [/Toe$/, 'foot', 0.01],
];
export const PARTS = ['head', 'neck', 'torso', 'arm', 'forearm', 'hand', 'thigh', 'shin', 'foot'];
const sideOf = (name) => (/^Left/.test(name) ? 'left' : /^Right/.test(name) ? 'right' : null);

// a skeleton's capsules: each from joint `from` (or, `start` 1, from joint `to`) to joint `to` and `past` m beyond it
export function capsulesOf({ names, parents }) {
  const leaf = (j) => !parents.includes(j);
  return names.flatMap((name, to) => {
    const bone = BONES.find(([joint]) => joint.test(name)), from = parents[to]; if (!bone || from < 0) return [];
    const [, kind, radius, called, tip] = bone, side = sideOf(name), part = (k) => (side ? `${side} ${k}` : k);
    const own = { part: part(called ?? kind), kind, side, from, to, start: 0, past: 0, radius };
    return tip && leaf(to) ? [own, { part: part(tip[0]), kind: tip[0], side, from, to, start: 1, past: tip[1], radius: tip[2] }] : [own];
  });
}

// how much bigger than an adult's this body is: its thigh (hip to knee) in a pose against THIGH
export function scaleOf({ names }, joints) {
  const hip = names.indexOf('RightHip'), knee = names.indexOf('RightKnee');
  return hip < 0 || knee < 0 ? 1 : Math.hypot(...joints[hip].map((v, k) => v - joints[knee][k])) / THIGH;
}

// the same of a skeleton by its own bones, whatever pose it is in
export const sizeOf = ({ names, rest }) => { const knee = names.indexOf('RightKnee'); return knee < 0 ? 1 : Math.hypot(...rest[knee]) / THIGH; };

// a capsule's ends in a pose, its reach past a leaf scaled with the body
export function endsOf({ from, to, start, past }, joints, scale = 1) {
  const a = joints[from], b = joints[to], d = b.map((v, k) => v - a[k]), length = Math.hypot(...d) || 1;
  return [a.map((v, k) => v + d[k] * start), b.map((v, k) => v + d[k] / length * past * scale)];
}
