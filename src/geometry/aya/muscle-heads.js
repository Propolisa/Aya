// SPDX-License-Identifier: CC0-1.0
// Where the muscles seen through a body's skin lie on it at rest, and how far each stands out at ease and at full work. Drawn by eye beside general anatomy and photographs, not measured on people.
// A head is a line on the skin; a sheet one plate between the curve it begins on and the one it runs together on; a cushion a pad. Lengths in metres, `ease` and `work` in millimetres.
import { add, dot, mix, norm, scale, sub } from './vec.js';

const head = (at, effort, wide, ease, work, top = 0.5, more = {}) => ({ kind: 'head', at, effort, wide, proud: [ease * 1e-3, work * 1e-3], top, sharp: [0.6, 0.9], deep: 0.008, round: 0.016, flex: [0, 0], slide: [0, 0], ...more });
const sheet = (begins, ends, mid, effort, ease, work, more = {}) => ({ kind: 'sheet', at: [...begins, ...ends, ...mid], begins, ends, mid, effort, wide: [0, 0.045, 0], proud: [ease * 1e-3, work * 1e-3], deep: 0.004, from: 0.03, low: [0.22, 1], high: [0.45, 1.2], start: [0.55, 1], end: [0.3, 1], ...more });
const cushion = (middle, across, up, size, effort, ease, work) => ({ kind: 'cushion', at: [middle], middle, across, up, size, effort, wide: [0, 1.25 * Math.max(...size), 0], proud: [ease * 1e-3, work * 1e-3], deep: 0.0015 });
const group = (blend, ...heads) => ({ blend, heads });

function arm({ limb }) {
  const L = limb('Arm', 'ForeArm'), H = (effort, wide, ease, work, top, at, more) => head(at.map((q) => L(...q)), effort, wide, ease, work, top, more), BI = { flex: [0.0016, 0.005], slide: [-0.03, -0.03], sharp: [0.5, 0.8], round: 0.017, deep: 0.007 }, tip = (i) => 62 + 7 * i;
  return [
    group(0.022, H('Biceps', [0.01, 0.024, 0.006], 0.6, 10, 0.56, [[0.08, 26], [0.33, 23], [0.57, 17], [0.9, 6]], BI), H('Biceps', [0.01, 0.023, 0.006], 0.4, 8.8, 0.58, [[0.1, -12], [0.35, -11], [0.6, -9], [0.9, -2]], BI)),
    group(0.008, H('Brachialis', [0.008, 0.017, 0.008], -1, 1, 0.55, [[0.44, 84], [0.72, 68], [0.97, 54]])), group(0.008, H('Brachialis', [0.008, 0.014, 0.008], -1.4, -0.2, 0.55, [[0.52, -66], [0.77, -58], [0.96, -46]])),
    group(0.01, H('Triceps', [0.012, 0.024, 0.008], 1.2, 7.2, 0.45, [[0.12, 106], [0.4, 122], [0.76, 152]]), H('Triceps', [0.008, 0.016, 0.008], -1.2, 1, 0.5, [[0.58, 132], [0.8, 139], [0.97, 150]])),
    group(0.01, H('Triceps', [0.012, 0.026, 0.008], 1.2, 7.2, 0.5, [[0.07, -106], [0.44, -136], [0.78, -166]]), H('Triceps', [0.008, 0.016, 0.008], -1.2, 1, 0.5, [[0.62, -134], [0.82, -142], [0.97, -152]])),
    group(0.024, ...[[-4, 'Front'], [26, 'Front'], [56, 'Middle'], [88, 'Middle'], [120, 'Back'], [150, 'Back']].map(([from, part], i) => H(`Deltoid ${part}`, [0.012, 0.021, 0.01], 0.6, 6.2, 0.42, [[-0.06, from], [0.2, from + 0.3 * (tip(i) - from)], [0.52, tip(i)]], { sharp: [0.7, 0.9] }))),
  ];
}
function forearm({ limb }) {
  const L = limb('ForeArm', 'Hand'), H = (effort, wide, ease, work, top, at) => head(at, effort, [0.009, wide, 0.005], ease, work, top, { deep: 0.004, round: 0.01 }), on = (...q) => q.map((p) => L(...p));
  return [
    group(0.012, H('Brachioradialis', 0.017, 0.8, 5.5, 0.38, [limb('Arm', 'ForeArm')(0.84, 72), ...on([0.1, 46], [0.36, 22], [0.78, 8])])),
    group(0.012, H('Forearm Extensors', 0.016, 0.6, 3.6, 0.34, on([0.05, 64], [0.28, 54], [0.82, 40])), H('Forearm Extensors', 0.016, 0.6, 3.8, 0.34, on([0.05, 92], [0.28, 92], [0.86, 88])), H('Forearm Extensors', 0.016, 0.4, 3, 0.36, on([0.04, 130], [0.3, 134], [0.86, 128]))),
    group(0.012, H('Forearm Flexors', 0.018, 0.8, 4.6, 0.33, on([0.03, -66], [0.27, -56], [0.8, -40])), H('Forearm Flexors', 0.019, 0.8, 4.6, 0.33, on([0.03, -104], [0.27, -100], [0.84, -86]))),
  ];
}
// (its lower half lies under a breast, where there is one)
function chest({ front, limb }) {
  const L = limb('Arm', 'ForeArm'), on = (...q) => q.map((p) => front(...p)), [a, b] = [L(0.13, 34), L(0.17, 16)], face = [0, 0, 1];
  return [group(0.02, sheet(on([0.62, 0.93], [0.36, 0.91], [0.13, 0.845]), [a, mix(a, b, 0.4), b], on([0.8, 0.9], [0.7, 0.86], [0.6, 0.8]), 'Pectoral', 0.6, 4.5, { face, low: [0.5, 1], high: [0.4, 1] }),
    sheet(on([0.1, 0.885], [0.07, 0.75], [0.1, 0.625], [0.26, 0.555]), [L(0.17, 14), L(0.2, 3), L(0.22, -10), L(0.21, -26)], on([0.6, 0.84], [0.62, 0.745], [0.64, 0.655], [0.7, 0.625]), 'Pectoral', 1.6, 8.5, { face, under: true, low: [0.17, 1], high: [0.3, 1], start: [0.42, 1] }))];
}
function belly({ front, side, tall, wide }) {
  const EDGE = [0.545, 0.425, 0.305, 0.175, -0.03], pads = [0, 1, 2, 3].map((i) => { const y = (EDGE[i] + EDGE[i + 1]) / 2, up = norm(sub(front(0.155, EDGE[i] - 0.02), front(0.155, EDGE[i + 1] + 0.02))), a = sub(front(0.27, y), front(0.06, y)); return cushion(front(0.155, y), norm(sub(a, scale(up, dot(a, up)))), up, [0.137 * wide, (EDGE[i] - EDGE[i + 1]) * tall * 0.49], 'Abdomen', [0.3, 0.3, 0.3, 0.2][i], [4.2, 4.2, 3.8, 2][i]); }), on = (...q) => q.map((p) => front(...p));
  return [group(0.004, ...pads), group(0.012, sheet(on([0.52, 0.47], [0.44, 0.3], [0.36, 0.1]), on([0.76, 0.4], [0.76, 0.24], [0.7, 0.06]), [], 'Abdomen', 0.3, 2.6, { face: [0.6 * side, 0, 0.8], wide: [0, 0.03, 0], start: [0.4, 1], end: [0.5, 1], low: [0.4, 1], high: [0.4, 1], deep: 0.002 }))];
}
function back({ behind, limb }) {
  const L = limb('Arm', 'ForeArm'), on = (...q) => q.map((p) => behind(...p)), arms = (...q) => q.map((p) => L(...p)), face = [0, 0, -1];
  return [
    group(0.018, sheet(on([0.05, 1.02], [0.04, 0.87], [0.04, 0.7], [0.05, 0.5]), on([0.84, 0.935], [0.78, 0.895], [0.62, 0.855], [0.42, 0.8]), on([0.4, 0.945], [0.38, 0.86], [0.29, 0.77], [0.17, 0.65]), 'Trapezius', 0.8, 5.5, { face, from: 0.16, low: [0.3, 1], high: [0.4, 1], start: [0.45, 1] }),
      sheet(on([0.36, 0.84], [0.35, 0.74], [0.4, 0.64]), arms([0.05, 140], [0.09, 160], [0.12, 178]), on([0.66, 0.86], [0.66, 0.8], [0.68, 0.72]), 'Blade', 0.5, 3.6, { face, low: [0.4, 1], high: [0.4, 1], start: [0.45, 1] })),
    group(0.012, sheet(on([0.1, 0.54], [0.1, 0.34], [0.14, 0.14], [0.34, 0.02]), arms([0.06, 178], [0.09, -172], [0.13, -160], [0.17, -146]), on([0.52, 0.66], [0.52, 0.52], [0.6, 0.36], [0.74, 0.28]), 'Latissimus', 1, 7, { face, low: [0.3, 1], high: [0.35, 1], start: [0.75, 1], end: [0.25, 1] })),
    group(0.012, head([behind(0.42, 0.6), behind(0.68, 0.69), L(0.12, -176)], 'Blade Edge', [0.01, 0.016, 0.008], 0.4, 4.2, 0.42, { deep: 0.004, round: 0.012, sharp: [0.5, 0.7] })),
    group(0.014, head(on([0.14, -0.03], [0.155, 0.2], [0.15, 0.5]), 'Lower Back', [0.012, 0.017, 0.01], 0.9, 5, 0.4, { deep: 0.004, round: 0.012, sharp: [0.5, 0.7] })),
  ];
}
function seat({ hip, limb }) {
  const L = limb('UpLeg', 'Leg'), H = (ease, work, wide, ...at) => head(at, 'Glute', [0.018, wide, 0.012], ease, work, 0.5, { deep: 0.004, round: 0.011, sharp: [0.5, 0.6] });
  return [group(0.026, H(0.8, 6, 0.032, hip(0.42, 0.075), hip(1, 0.035), L(0.06, 118)), H(1, 7.5, 0.032, hip(0.36, 0.035), hip(0.94, -0.005), L(0.13, 122)), H(1, 6.5, 0.032, hip(0.36, -0.005), hip(0.9, -0.04), L(0.19, 132))), group(0.016, H(0.4, 4, 0.024, hip(0.92, 0.125), hip(1.32, 0.085), L(0.03, 95)))];
}
function thigh({ limb }) {
  const L = limb('UpLeg', 'Leg'), H = (effort, wide, ease, work, top, ...at) => head(at.map((q) => L(...q)), effort, [0.014, wide, 0.008], ease, work, top, { deep: 0.005, round: 0.013, sharp: [0.55, 0.8] });
  return [
    group(0.012, H('Quadriceps', 0.021, 0.9, 9, 0.45, [0.06, 16], [0.42, 6], [0.86, 2])), group(0.012, H('Quadriceps', 0.026, 1.1, 9.5, 0.55, [0.14, 66], [0.52, 50], [0.9, 30])), group(0.012, H('Quadriceps', 0.022, 1.1, 11, 0.68, [0.4, -34], [0.76, -38], [0.965, -24])),
    group(0.018, H('Hamstrings', 0.025, 0.6, 6, 0.5, [0.1, 168], [0.5, 152], [0.96, 128]), H('Hamstrings', 0.025, 0.6, 5.5, 0.5, [0.1, -170], [0.5, -164], [0.96, -134])), group(0.014, H('Hamstrings', 0.026, 0.3, 1.5, 0.4, [0.1, -70], [0.34, -92], [0.8, -104])),
  ];
}
function calf({ limb }) {
  const L = limb('Leg', 'Foot'), H = (effort, wide, ease, work, top, at, more) => head(at.map((q) => L(...q)), effort, [0.014, wide, 0.005], ease, work, top, { deep: 0.0035, round: 0.01, ...more }), SHARP = { sharp: [0.55, 0.6] };
  return [
    group(0.018, H('Calf', 0.024, 1.2, 8, 0.42, [[0.03, -162], [0.25, -146], [0.5, -156]], SHARP), H('Calf', 0.021, 1, 6.5, 0.4, [[0.03, 162], [0.22, 152], [0.45, 162]], SHARP)),
    group(0.018, H('Calf Lower', 0.016, 0.5, 3.5, 0.4, [[0.3, 112], [0.52, 118], [0.86, 158]]), H('Calf Lower', 0.016, 0.5, 3.5, 0.4, [[0.32, -108], [0.54, -114], [0.86, -158]])), group(0.018, H('Quadriceps', 0.014, 0.6, 1.2, 0.35, [[0.06, 30], [0.3, 26], [0.86, -6]])),
  ];
}
/** each region: its heads, the joint whose bend it answers, and what an artist's Muscle by Area and Fat by Area call it */
export const REGIONS = { arm: { heads: arm, joint: 'ForeArm', area: 'Arms' }, forearm: { heads: forearm, joint: 'ForeArm', area: 'Arms' }, chest: { heads: chest, joint: 'ForeArm', area: 'Chest' }, back: { heads: back, joint: 'ForeArm', area: 'Back', fat: 'Chest' }, belly: { heads: belly, joint: 'ForeArm', area: 'Belly' }, seat: { heads: seat, joint: 'UpLeg', area: 'Thighs', fat: 'Hips' }, thigh: { heads: thigh, joint: 'Leg', area: 'Thighs' }, calf: { heads: calf, joint: 'Leg', area: 'Calves' } };

// (of the places in a list the one least far)
const nearest = (list, far) => { let best = list[0], least = Infinity; for (const i of list) { const d = far(i); if (d < least) { least = d; best = i; } } return best; };
/** how one side of a body is addressed: `skin` { places, ways } three a point, `joints` a place by its short name, `side` 1 its left or -1; round a limb (share along it, degrees from its front over its top), or seen from the front or behind */
export function addressed({ places: P, ways: N }, joints, side) {
  const name = side > 0 ? 'Left' : 'Right', n = P.length / 3, at = (i) => [P[3 * i], P[3 * i + 1], P[3 * i + 2]], those = (is) => { const out = []; for (let i = 0; i < n; i++) if (is(i)) out.push(i); return out; }, [bottom, top] = [joints('Hips')[1], joints('Neck')[1]], wide = Math.abs(joints('LeftArm')[0]), tall = top - bottom, upLeg = joints('LeftUpLeg');
  const facing = new Map(), seen = (x, y, face) => { if (!facing.has(face)) facing.set(face, those((i) => face * N[3 * i + 2] > 0.05 && P[3 * i] * side > -0.05)); return at(nearest(facing.get(face), (i) => (P[3 * i] - x) ** 2 + (P[3 * i + 1] - y) ** 2)); };
  const limb = (from, to) => {
    const A = joints(name + from), B = joints(name + to), whole = sub(B, A), long = dot(whole, whole), way = norm(whole), clear = (v) => norm(sub(v, scale(way, dot(v, way)))), up = Math.abs(way[1]) < 0.6 ? [0, 1, 0] : [side, 0, 0], front = clear([0, 0, 1]), over = clear(sub(up, scale(front, dot(up, front))));
    const about = those((i) => { const x = P[3 * i] - A[0], y = P[3 * i + 1] - A[1], z = P[3 * i + 2] - A[2], t = (x * whole[0] + y * whole[1] + z * whole[2]) / long; return t > -0.4 && t < 1.4 && x * x + y * y + z * z - t * t * long < 0.03; });
    return (t, turn) => { const a = (turn * Math.PI) / 180, d = add(scale(front, Math.cos(a)), scale(over, Math.sin(a))), c = add(A, scale(whole, t)); return at(nearest(about, (i) => { const x = P[3 * i] - c[0], y = P[3 * i + 1] - c[1], z = P[3 * i + 2] - c[2], l = x * d[0] + y * d[1] + z * d[2]; return l > 0 && l < 0.16 && N[3 * i] * d[0] + N[3 * i + 1] * d[1] + N[3 * i + 2] * d[2] > 0.2 ? x * x + y * y + z * z - l * l : 9; })); };
  };
  return { side, wide, tall, limb, front: (x, y) => seen(side * x * wide, bottom + y * tall, 1), behind: (x, y) => seen(side * x * wide, bottom + y * tall, -1), hip: (x, y) => seen(side * x * upLeg[0], upLeg[1] + y, -1) };
}
