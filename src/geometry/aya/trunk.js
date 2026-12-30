// SPDX-License-Identifier: CC0-1.0
// A trunk as people have it. A Body fitted to a clothed model takes the folds of its clothes for its own: a groove under the
// ribs, a ball for a chest. Its trunk is held to the average man's or woman's line, front, back and sides, at the size it has
// itself at the chest and at the waist: what is its own (broad, slim, heavy) stays, what no trunk has goes.
import { compile, distanceOf } from '@propolisa/sdf';
import { PEOPLE } from './trunk-people.js';

// (shares of the height: across from the middle, and down from the shoulder joints)
export const ACROSS = [0.003, 0.02, 0.04, 0.057, 0.071, 0.083], DOWN = [0.006, 0.023, 0.04, 0.057, 0.074, 0.091, 0.109, 0.126, 0.143, 0.16, 0.177, 0.194, 0.211, 0.229];
// (SIDES: the first height the arms' roots are clear of its sides)
const CHEST = [2, 5], WAIST = [10, 13], SIDES = 3, BUST = { across: [1, 4], down: [2, 9] };
const LIMB = /Arm|Biceps|Triceps|Forearm|Radius|Ulna|Deltoid|Palm|Thumb|Finger|Index|Middle|Ring|Pinky|Hand|Leg|Thigh|Quadriceps|Hamstrings|Shin|Calf|Knee|Foot|Heel|Toe|Head|Skull|Jaw|Face|Ear|Neck|mastoid|Splenius|Scalene|Larynx/;
const PARTS = /^(Left (Ribs|Abdomen|Chest|Breast|Pectoral|Latissimus|Upper Back|Lower Back)|Belly|Sternum)$/;

const trunkOf = (n) => (n.children ? { ...n, children: n.children.filter((c) => !LIMB.test(c.name ?? '')).map(trunkOf) } : n);
const each = (n, act) => { if (n.children?.length) n.children.forEach((c) => each(c, act)); else act(n); };
// where a ray from `from` toward `to` meets the shape, or null
function meets(f, at, from, to) {
  const way = Math.sign(to - from); let v = from;
  for (let k = 0; k < 48 && (to - v) * way > 0; k++) { const d = f(...at(v)); if (d < 2e-4) return v; v += way * Math.max(3e-4, 0.8 * d); }
  return null;
}
/** a trunk's front and back at each of ACROSS and its half breadth, by DOWN, in shares of its `height`, from its shoulder `joint` */
export function profileOf(scene, { joint, height: H }) {
  const f = distanceOf(compile(trunkOf(scene))), rows = (from, to) => ACROSS.map((x) => DOWN.map((d) => { const z = meets(f, (v) => [x * H, joint[1] - d * H, v], joint[2] + from * H, joint[2] + to * H); return z === null ? null : (z - joint[2]) / H; }));
  // (out at its corners the arms' roots are in the way of the top ones)
  const clear = (r) => r.map((row, i) => row.map((v, j) => (i > 3 && j < SIDES ? null : v))), front = clear(rows(0.2, -0.05)), back = clear(rows(-0.2, 0.05)), half = DOWN.map((d, j) => { const z = joint[2] + (((front[0][j] ?? 0) + (back[0][j] ?? 0)) / 2) * H, x = meets(f, (v) => [v, joint[1] - d * H, z], 0.22 * H, 0); return x === null ? null : x / H; });
  return { front, back, half };
}
const mean = (a) => a.reduce((s, v) => s + v, 0) / (a.length || 1), smooth = (u) => { const t = Math.min(1, Math.max(0, u)); return t * t * (3 - 2 * t); };
// (from what it is at the chest to what it is at the waist)
const between = (j, chest, waist) => chest + (waist - chest) * smooth((j - CHEST[1]) / (WAIST[0] - CHEST[1]));
const zone = (own, ref, [from, to], by) => mean(own.flatMap((row, i) => row.slice(from, to + 1).flatMap((v, k) => { const r = ref[i][from + k]; return v === null || r === null ? [] : [by(v, r)]; })));
/** the line a trunk is held to: people's, at its own size */
export function soundLine(own, like) {
  const ref = PEOPLE[like], held = (key, by, put) => { const [o, r] = key === 'half' ? [[own.half], [ref.half]] : [own[key].slice(0, 4), ref[key].slice(0, 4)], chest = zone(o, r, key === 'half' ? [SIDES, CHEST[1]] : CHEST, by), waist = zone(o, r, WAIST, by); return (row) => row.map((v, j) => (v === null ? null : put(v, between(j, chest, waist)))); };
  const front = held('front', (v, r) => v - r, (v, d) => v + d), back = held('back', (v, r) => v - r, (v, d) => v + d), half = held('half', (v, r) => v / r, (v, d) => v * d);
  return { front: ref.front.map(front), back: ref.back.map(back), half: half(ref.half).map((v, j) => (j < SIDES ? null : v)) };
}
const busty = (like, i, j) => like === 'woman' && i >= BUST.across[0] && i <= BUST.across[1] && j >= BUST.down[0] && j <= BUST.down[1];
/** how far a trunk lies off that line, mm: { all: root mean square, most } (a woman's bust is her own) */
export function offLine(own, line, like, height) {
  const off = []; for (const key of ['front', 'back']) own[key].forEach((row, i) => row.forEach((v, j) => { const w = line[key][i][j]; if (v !== null && w !== null && !(key === 'front' && busty(like, i, j))) off.push(1000 * height * (v - w)); }));
  own.half.forEach((v, j) => { if (v !== null && line.half[j] !== null) off.push(1000 * height * (v - line.half[j])); });
  return { all: Math.sqrt(mean(off.map((v) => v * v))), most: Math.max(...off.map(Math.abs)) };
}

const NUMBERS = 8, KEEP = 0.35, LEAST = 0.03, LATEST = 11;
/** the scene with its trunk's shapes moved onto that line, left and right alike; the shapes are the same ones, by their names. `like` 'man' or 'woman' */
export function soundTrunk(given, about, like, { rounds = 7 } = {}) {
  const scene = structuredClone(given), found = new Map(); each(scene, (n) => { if (n.name && n.args?.a && n.args.r1 !== undefined) found.set(n.name, n); });
  const parts = [...found].filter(([name]) => PARTS.test(name) && !(like === 'woman' && /Breast/.test(name))).map(([name, n]) => [n, name.startsWith('Left ') ? found.get(name.replace('Left', 'Right')) : null]);
  const get = () => parts.flatMap(([l]) => [...l.args.a, ...l.args.b, l.args.r1, l.args.r2]), put = (p) => parts.forEach(([l, r], i) => { const q = p.slice(NUMBERS * i, NUMBERS * (i + 1)), radii = { r1: Math.max(LEAST, q[6]), r2: Math.max(LEAST, q[7]) }; if (!r) { q[0] = l.args.a[0]; q[3] = l.args.b[0]; } Object.assign(l.args, { a: q.slice(0, 3), b: q.slice(3, 6), ...radii }); if (r) Object.assign(r.args, { a: [-q[0], q[1], q[2]], b: [-q[3], q[4], q[5]], ...radii }); });
  const from = get(), line = soundLine(profileOf(scene, about), like), H = about.height;
  // (at the waistband it is its own, so what it wears there still meets it)
  const own = profileOf(scene, about), want = { front: line.front.map((r, i) => r.map((v, j) => (j > LATEST ? own.front[i][j] : v))), back: line.back.map((r, i) => r.map((v, j) => (j > LATEST ? own.back[i][j] : v))), half: line.half.map((v, j) => (j > LATEST ? own.half[j] : v)) };
  const errors = (p) => {
    put(p); const now = profileOf(scene, about), e = [];
    for (const key of ['front', 'back']) now[key].forEach((row, i) => row.forEach((v, j) => { const w = want[key][i][j]; e.push(w === null || (key === 'front' && busty(like, i, j)) ? 0 : 100 * H * ((v ?? w - 0.02) - w)); }));
    now.half.forEach((v, j) => e.push(want.half[j] === null ? 0 : 2 * 100 * H * ((v ?? 0) - want.half[j])));
    p.forEach((v, k) => e.push(KEEP * 100 * (v - from[k]) * 0.1)); return e;
  };
  const sum = (e) => e.reduce((s, v) => s + v * v, 0); let p = from, e = errors(p), cost = sum(e), damp = 0.05;
  for (let round = 0; round < rounds; round++) {
    const J = p.map((_, k) => { const q = [...p]; q[k] += 0.003; return errors(q).map((v, i) => (v - e[i]) / 0.003); }), A = J.map((a) => J.map((b) => a.reduce((s, v, i) => s + v * b[i], 0))), g = J.map((a) => -a.reduce((s, v, i) => s + v * e[i], 0)); let better = false;
    for (let tries = 0; tries < 5 && !better; tries++) { const M = A.map((r, i) => r.map((v, j) => (i === j ? v * (1 + damp) + 1 : v))), step = solved(M, g), q = p.map((v, k) => v + Math.max(-0.03, Math.min(0.03, step[k]))), next = errors(q), c = sum(next); if (c < cost) { better = cost - c > 0.002 * cost; p = q; e = next; cost = c; damp *= 0.4; if (!better) round = rounds; break; } damp *= 5; }
    if (!better && damp > 1e4) break;
  }
  put(p); return { scene, before: offLine(own, line, like, H), after: offLine(profileOf(scene, about), line, like, H) };
}
/** a fitted Body's settings with its trunk as people have it, the man's or the woman's line, whichever it lies nearer; `skeleton` { names, at } the one it was fitted to */
export function asPeople(settings, skeleton, { like = null, ...how } = {}) {
  const at = (end) => skeleton.at[skeleton.names.findIndex((n) => n.endsWith(end))], arms = [at('LeftArm'), at('RightArm')], top = at('HeadTop_End') ?? at('Head'); if (!arms[0] || !arms[1] || !top) return settings;
  const about = { joint: arms[0].map((v, k) => (k ? (v + arms[1][k]) / 2 : v)), height: at('HeadTop_End') ? top[1] : top[1] / 0.9 }, own = profileOf(settings.scene, about), off = (who) => offLine(own, soundLine(own, who), who, about.height).all;
  return { ...settings, scene: soundTrunk(settings.scene, about, like ?? (off('man') <= off('woman') ? 'man' : 'woman'), how).scene };
}
// (a symmetric system solved by elimination)
function solved(M, g) {
  const n = g.length, x = [...g];
  for (let i = 0; i < n; i++) for (let r = i + 1; r < n; r++) { const f = M[r][i] / M[i][i]; if (!f) continue; for (let c = i; c < n; c++) M[r][c] -= f * M[i][c]; x[r] -= f * x[i]; }
  for (let i = n - 1; i >= 0; i--) { for (let c = i + 1; c < n; c++) x[i] -= M[i][c] * x[c]; x[i] /= M[i][i]; }
  return x;
}
