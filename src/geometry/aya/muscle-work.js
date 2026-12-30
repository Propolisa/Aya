// SPDX-License-Identifier: CC0-1.0
// How hard each muscle of a body works to hold a pose: the moment each joint bears, from the body's own weight and what presses on it (motion/forces.js), shared among the muscles that can make it at the least sum of
// squared efforts. How strong each is, N m about its joint at full effort, is read from public/models/muscle-strength.json, which says where each number is from. Less than a millisecond a pose, for the Body workspace: a
// game tells a body its efforts, or has them learned.
import { BODY_MASS } from '../../motion/masses.js';
import { momentsOf, segmentsOf } from '../../motion/forces.js';
import { add, clamp, cross, dot, len, norm, scale, sub } from './vec.js';

let loading = null;
export const loadMuscleStrength = (url = '/models/muscle-strength.json') => (loading ??= fetch(url).then((r) => r.json()).catch((e) => { loading = null; throw e; }));
// (the way each of a shoulder's draws an upper arm, as shares of out, up and ahead in the trunk: by hand, from where they lie)
const PULLS = { 'Deltoid Front': [0.1, 0.75, 0.65], 'Deltoid Middle': [0.45, 0.9, 0], 'Deltoid Back': [0.1, 0.55, -0.8], Pectoral: [-0.85, -0.25, 0.45], Latissimus: [-0.5, -0.75, -0.45], 'Blade Edge': [-0.6, -0.45, -0.65] };
// (by hand too: how much of a shoulder's effort the muscle on the blade steadies it with, what a trapezius bears of an arm, N m, how high a foot is off the lower one when it bears nothing and how far under it its weight can shift, m)
const STEADIES = 0.4, BORNE = 90, LIFTED = 0.05, FOOT = 0.09;

const turned = (M, p) => (M ? [0, 1, 2].map((r) => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2]) : p), moved = (M, p) => (M ? add(turned(M, p), [M[12], M[13], M[14]]) : p);
// (efforts whose pulls come nearest a wanted one, at little effort: the least sum of squares, none under 0 or over 1)
function nearest(pulls, wanted, slack = 25) { const e = pulls.map(() => 0); for (let turn = 0; turn < 60; turn++) pulls.forEach((p, i) => { const rest = pulls.reduce((r, q, j) => (j === i ? r : sub(r, scale(q, e[j]))), wanted); e[i] = clamp(dot(rest, p) / (dot(p, p) + slack), 0, 1); }); return e; }
const among = (moment, muscles) => { const all = Object.entries(muscles), most = all.reduce((s, [, n]) => s + n * n, 0); return Object.fromEntries(all.map(([m, n]) => [m, most ? clamp((moment * n) / most, 0, 1) : 0])); };

/** the feet { bone, sole (where it can be pressed), height (how high it is), flat (0 on its toes or heel alone) } pressed by what they bear of a body of `mass` kg standing: by how near its middle each is, none where it is lifted, and as far under the middle as a foot reaches: [{ bone, at, force }] */
export function standingOn(segments, at, feet, mass) {
  const all = segments.reduce((s, q) => s + q.m, 0), middle = segments.reduce((s, { m, along, ends }) => { const [a, b] = ends(at); return add(s, scale(add(a, scale(sub(b, a), along)), m / all)); }, [0, 0, 0]), low = Math.min(...feet.map((f) => f.height)), stands = feet.map((f) => clamp(1 - (f.height - low) / LIFTED, 0, 1));
  const [a, b] = feet.map(({ sole }) => sole), across = [b[0] - a[0], 0, b[2] - a[2]], t = clamp(dot(sub(middle, a), across) / (dot(across, across) || 1), 0, 1), share = [stands[0] * (1 - t), stands[1] * t], sum = share[0] + share[1]; const by = sum > 1e-6 ? share.map((v) => v / sum) : stands.map((v) => v / (stands[0] + stands[1]));
  const under = add(scale(a, by[0]), scale(b, by[1])), off = [middle[0] - under[0], 0, middle[2] - under[2]], far = len(off), reach = (most) => (far > most ? scale(off, most / far) : off); return feet.map(({ bone, sole, flat }, i) => ({ bone, at: add(sole, reach(FOOT * flat)), force: [0, 9.81 * mass * by[i], 0] })).filter((f) => f.force[1] > 1e-6);
}
/** how hard each muscle works, { Left, Right } 0 to 1 by its name (muscle-relief.js MUSCLES), in a pose: `skeleton` { names (as motion/bones.js has them), parents, at (its joints at rest) }, `moves` how each joint has gone from
 * there (4 by 4, column-major, or null), `frame` { up, forward } the body's own, `strong` as muscle-strength.json has it; `presses` what presses it but the ground { bone, at, force } (N, in the world), and `swung` how it is flung about (forces.js), or at rest */
export function workOf({ names, parents, at: rest }, moves, { up, forward }, { hinges, sideways, shoulder }, { mass = BODY_MASS, presses = [], swung = null, standing = true } = {}) {
  const at = rest.map((p, j) => moved(moves[j], p)), of = (n) => names.indexOf(n), segments = segmentsOf({ names, parents }, mass), SIDES = ['Left', 'Right'], feet = SIDES.map((s) => { const bone = of(`${s}Ankle`), toe = of(`${s}Toe`); if (toe < 0) return { bone, sole: at[bone], height: at[bone][1], flat: 1 }; const [heel, ball] = [bone, toe].map((j) => at[j][1] - rest[j][1]), tip = clamp((heel - ball) / LIFTED, -1, 1); return { bone, sole: add(at[bone], scale(sub(at[toe], at[bone]), 0.5 + 0.5 * tip)), height: Math.min(heel, ball), flat: 1 - Math.abs(tip) }; });
  const forces = [...presses, ...(standing && feet.every((f) => f.bone >= 0) ? standingOn(segments, at, feet, mass) : [])], asked = (names2) => names2.map(of), bears = (n) => (of(n) < 0 ? [0, 0, 0] : momentsOf({ parents }, segments, at, swung, forces, asked([n]))[0]);
  const out = Object.fromEntries(SIDES.map((s) => [s, {}])), most = (side, muscles) => Object.entries(muscles).forEach(([m, e]) => { out[side][m] = Math.max(out[side][m] ?? 0, e); });
  // (a hinge's moment about its own axis, which goes with the bone before it: over 0 it bends)
  const hinge = (side, kind, moment, axis) => { const m = dot(moment, axis), { bends, straightens } = hinges[kind]; most(side, among(Math.max(0, m), bends)); most(side, among(Math.max(0, -m), straightens)); };
  const right = norm(cross(up, forward)), trunk = moves[of('Chest')], spine = bears('Chest'); SIDES.forEach((side) => {
    const j = (n) => of(side + n), way = (a, b) => norm(sub(rest[b], rest[a])), after = (n, axis) => turned(moves[j(n)], axis);
    const long = way(j('Shoulder'), j('Elbow')), elbow = norm(cross(long, forward)); hinge(side, 'Elbow', bears(`${side}Elbow`), after('Shoulder', elbow)); hinge(side, 'Wrist', bears(`${side}Wrist`), after('Elbow', norm(cross(long, scale(up, -1)))));
    // (an arm's moment as the push it needs at its end, which each muscle gives as far as it lies across the arm)
    const arm = norm(sub(at[j('Elbow')], at[j('Shoulder')])), moment = bears(`${side}Shoulder`), out3 = scale(right, Math.sign(dot(sub(rest[j('Shoulder')], rest[of('Chest')]), right)) || 1), pulls = Object.entries(PULLS).map(([m, [o, u, a]]) => { const p = turned(trunk, norm(add(add(scale(out3, o), scale(up, u)), scale(forward, a)))); return scale(sub(p, scale(arm, dot(p, arm))), shoulder[m]); });
    const e = nearest(pulls, cross(moment, arm)); most(side, Object.fromEntries(Object.keys(PULLS).map((m, i) => [m, e[i]]))); most(side, { Blade: STEADIES * Math.max(...e.slice(0, 3)), Trapezius: clamp((len(moment) * Math.max(...e.slice(0, 3), 0.3)) / BORNE, 0, 1) });
    // (a leg's joints all bend about the body's side: a hip and an ankle forward, a knee back)
    const side0 = scale(right, -1), hip = bears(`${side}Hip`), hips = moves[of('Hips')]; hinge(side, 'Hip', hip, turned(hips, side0)); most(side, { Glute: clamp((dot(hip, turned(hips, forward)) * (Math.sign(dot(out3, right)) || 1)) / sideways, 0, 1) }); hinge(side, 'Knee', bears(`${side}Knee`), after('Hip', right)); hinge(side, 'Ankle', bears(`${side}Ankle`), after('Knee', side0)); hinge(side, 'Chest', scale(spine, 0.5), turned(moves[of('Hips')], right));
  }); return out;
}
/** efforts with an artist's own on top: `more` 0 to 1 of what each has left */
export const workedOn = (work, muscles, more) => Object.fromEntries(Object.entries(work).map(([side, of]) => [side, Object.fromEntries(muscles.map((m) => [m, 1 - (1 - (of[m] ?? 0)) * (1 - more)]))]));
