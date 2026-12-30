// SPDX-License-Identifier: CC0-1.0
// What a character's rig and skin say of its body: its joints by role, the way it stands and faces, and its trunk's and
// limbs' sections, each held within reach of Aya's proportions, so a cloak or a quiver never passes for flesh. With no skin
// they are Aya's own.
import { add, clamp, cross, dot, len, norm, quantile, scale, sub } from './vec.js';
import { along, CROTCH, JOINTS, LIMBS, TRUNK, WAIST } from './proportions.js';

// how far off Aya's proportions a section may measure and still be the body's, as shares: a stylised one's too
const LEAST = 0.5, MOST = 1.9;
// the levels of the trunk a bust stands between, and the one its seat stands under
const BUST = [0.56, 0.86], SEAT = 0.3;

// a frame from a toward b: y the axis, x the side given made square to it, z = x × y; h its length
export function frameOf(a, b, side) { const y = norm(sub(b, a)), x = norm(sub(side, scale(y, dot(side, y)))); return { a, y, x, z: cross(x, y), h: len(sub(b, a)) }; }
export const inFrame = (f, ps) => ps.map((p) => { const d = sub(p, f.a); return [dot(d, f.x), dot(d, f.y), dot(d, f.z)]; });
export const at = (f, [u, t, w]) => add(add(add(f.a, scale(f.x, u)), scale(f.y, t)), scale(f.z, w));
/** the placing (opTransform) of a shape whose own axes are a frame's, its origin at `o`: from the world into it */
export const placing = ({ x, y, z }, o) => [...[0, 1, 2].flatMap((e) => [x[e], y[e], z[e], 0]), -dot(x, o), -dot(y, o), -dot(z, o), 1];
const toSegment = (q, a, b) => { const ab = sub(b, a), t = clamp(dot(sub(q, a), ab) / dot(ab, ab), 0, 1); return len(sub(q, add(a, scale(ab, t)))); };

// the skin's section at height t ± band of points in a frame: its middle [u, w] and half sizes; its depth that of the
// middle of its width, so what bulges to one side (a chest, a seat) is left to a shape of its own
export function section(local, t, band) {
  let s = local.filter((p) => Math.abs(p[1] - t) < band);
  for (let wide = 1.5 * band; s.length < 24 && wide <= 8 * band; wide *= 1.5) s = local.filter((p) => Math.abs(p[1] - t) < wide);
  if (s.length < 6) return null;
  const [u0, u1] = [0.04, 0.96].map((q) => quantile(s.map((p) => p[0]), q)), cu = (u0 + u1) / 2, su = (u1 - u0) / 2, mid = s.filter((p) => Math.abs(p[0] - cu) < 0.7 * su), ws = (mid.length >= 4 ? mid : s).map((p) => p[2]), [w0, w1] = [0.04, 0.96].map((q) => quantile(ws, q));
  return { c: [cu, (w0 + w1) / 2], s: [su, (w1 - w0) / 2] };
}

/** a body measured: points its skin ([x, y, z] each) by the bone it follows most (byJoint: Map of bone to points), on rig
 * { names, parent, at, role(name) -> bone or null } */
export function measured(rig, byJoint = new Map()) {
  const place = (b) => rig.at[b], bone = rig.role, skin = (...bs) => bs.filter((b) => b != null).flatMap((b) => byJoint.get(b) ?? []), all = [...byJoint.values()].flat();
  const children = (b) => rig.parent.flatMap((p, c) => (p === b ? [c] : []));
  const hips = bone('Hips'), neck = bone('Neck'), head = bone('Head'), up = norm(sub(place(head), place(hips))), wide = sub(place(bone('RightHip')), place(bone('LeftHip'))), right = norm(sub(wide, scale(up, dot(wide, up))));
  const toe = bone('RightToe') ?? bone('RightAnkle'); let forward = cross(up, right); if (dot(sub(place(toe), place(bone('RightKnee'))), forward) < 0) forward = scale(forward, -1);
  // (a head bound level looks level, however its spine leans to it)
  const level = [0, 1, 2].flatMap((e) => [1, -1].map((s) => [0, 1, 2].map((i) => (i === e ? s : 0)))).find((v) => dot(v, up) > 0.94) ?? up, faceRight = norm(sub(right, scale(level, dot(right, level)))), face = { up: level, right: faceRight, forward: scale(cross(level, faceRight), Math.sign(dot(cross(level, faceRight), forward)) || 1) };
  // (its height from its joints, as hats and hair stand over a head: from its hips to its ankles, and its hips to its head)
  const span = (a, b) => Math.abs(dot(sub(place(a), place(b)), up)), of = (n) => JOINTS[n][1], tall = 0.5 * (span(hips, bone('RightAnkle')) / (of('Hips') - of('Ankle')) + span(head, hips) / (of('Head') - of('Hips')));
  const spine = ['Chest', 'Chest2', 'Chest3', 'Chest4'].map(bone).filter((b) => b != null), upper = spine.at(-1) ?? hips;
  // the skin nearest the bones from a to b of all, by distance, as weights spread across a joint
  const segments = rig.parent.flatMap((p, c) => (p >= 0 && len(sub(place(c), place(p))) > 1e-4 ? [[p, c]] : []));
  let nearest = null; const nearestOf = () => (nearest ??= all.map((q) => segments.reduce((best, [p, c], i) => { const d = toSegment(q, place(p), place(c)); return d < best[1] ? [i, d] : best; }, [-1, Infinity])[0]));
  const pathOf = (a, b) => { const path = []; for (let c = b; c != null && c !== a && c >= 0; c = rig.parent[c]) path.push(c); return path; };
  const around = (a, b) => { const on = new Set(pathOf(a, b).map((c) => segments.findIndex(([, d]) => d === c))), near = nearestOf(); return all.filter((_, k) => on.has(near[k])); };
  const fit = (value, own) => clamp(Number.isFinite(value) ? value : own, LEAST * own, MOST * own);

  // the trunk: a frame from the hips to the neck, its levels from the crotch (0) to the base of the neck (1)
  const f = frameOf(place(hips), place(neck), right), ahead = dot(forward, f.z) > 0 ? 1 : -1, local = inFrame(f, skin(hips, ...spine, bone('LeftCollar'), bone('RightCollar'))).map(([x, y, z]) => [x, y, ahead * z]);
  const own = inFrame(f, [place(bone('RightHip'))])[0][1] - (of('Hip') - CROTCH) * tall, low = local.length ? clamp(quantile(local.filter((p) => Math.abs(p[0]) < 0.035 * tall).map((p) => p[1]), 0.03), own - 0.03 * tall, own + 0.03 * tall) : own;
  const rise = f.h - low, heightOf = (k) => low + k * rise, sections = new Map();
  const trunk = (k) => {
    if (!sections.has(k)) { const s = section(local, heightOf(k), 0.014 * tall), w = fit(s?.s[0], along(TRUNK, k, 1) * tall), d = fit(s?.s[1], along(TRUNK, k, 2) * tall); sections.set(k, { wide: w, deep: d, mid: clamp(s?.c[1] ?? along(TRUNK, k, 3) * tall, -0.6 * d, 0.6 * d) }); }
    return sections.get(k);
  };
  // (its waist where it is narrowest, near where a waist is)
  const near = Array.from({ length: 9 }, (_, i) => WAIST - 0.1 + 0.025 * i), waist = near.reduce((a, b) => (trunk(b).wide + 0.12 * tall * Math.abs(b - WAIST) < trunk(a).wide + 0.12 * tall * Math.abs(a - WAIST) ? b : a));
  // the trunk under what stands on it: before its bust and behind its seat no further out than the skin about them, so
  // those are left to shapes of their own; and whether a point of the skin is theirs
  const bare = (k) => {
    const { wide, deep, mid } = trunk(k), front = (q) => trunk(q).mid + trunk(q).deep, back = (q) => trunk(q).mid - trunk(q).deep; let [z1, z0] = [mid + deep, mid - deep];
    if (k > BUST[0] && k < BUST[1]) { const s = (k - BUST[0]) / (BUST[1] - BUST[0]); z1 = Math.min(z1, front(BUST[0]) + s * (front(BUST[1]) - front(BUST[0]))); }
    if (k < SEAT) z0 = Math.max(z0, back(SEAT) - 0.004 * tall);
    return { wide, deep: Math.max((z1 - z0) / 2, 0.6 * deep), mid: (z1 + z0) / 2 };
  };
  const behind = (k) => { const { deep, mid } = bare(k); return mid - deep; };
  const theirs = (p) => { const [x, y, z] = inFrame(f, [p])[0], k = (y - low) / rise, out = Math.abs(x), front = ahead * z > trunk(Math.round(100 * clamp(k, 0, 1)) / 100).mid; return front ? k > BUST[0] && k < BUST[1] && out > 0.02 * tall : k < SEAT && ahead * z < behind(Math.round(100 * clamp(k, 0, 1)) / 100); };
  // a place on the trunk: out by a share of its half width there, at a level, z ahead of its axis; and how far its skin
  // stands there, before it (way 1) or behind it (-1), null where there is too little to tell
  const trunkAt = (x, k, z) => at(f, [x * trunk(k).wide, heightOf(k), ahead * z]);
  const standing = (x, k, way) => { const { wide: w, mid } = trunk(k), y = heightOf(k), ps = local.filter((p) => Math.abs(p[0] - x * w) < 0.012 * tall && Math.abs(p[1] - y) < 0.012 * tall && way * (p[2] - mid) > 0); return ps.length > 2 ? quantile(ps.map((p) => way * p[2]), 0.75) : null; };

  // a limb from joint a to joint b: a place by its share of the way and m across it (side, and square to that), its radius
  // and its flatness there
  const limb = (a, b, table, side = forward) => {
    const g = frameOf(place(a), place(b), side), ps = inFrame(g, around(a, b)), off = ps.map((p) => Math.hypot(p[0], p[2])), kept = ps.filter((_, i) => off[i] < 2.2 * quantile(off, 0.5)), sec = (t) => section(kept, t * g.h, 0.008 * tall);
    return { frame: g, at: (x, t, z = 0) => at(g, [x, t * g.h, z]), radius: (t) => { const s = sec(t); return fit(s ? (s.s[0] + s.s[1]) / 2 : NaN, along(LIMBS[table], t) * tall); }, half: (t) => { const s = sec(t), own = along(LIMBS[table], t) * tall; return [fit(s?.s[0], own), fit(s?.s[1], own)]; } };
  };
  return { rig, bone, name: (b) => rig.names[b], place, children, skin, around, up, right, forward, face, tall, hips, neck, head, spine, upper, trunk, bare, theirs, trunkAt, standing, heightOf, waist, frame: f, ahead, limb, fit, sided: (side) => (side === 'Right' ? 1 : -1),
    // (the spine's bone that carries a level of the trunk)
    carrier: (k) => [hips, ...spine].reduce((best, b) => (inFrame(f, [place(b)])[0][1] <= heightOf(k) + 0.01 * tall ? b : best), hips) };
}

/** Aya's own rig, `height` m tall, standing on the ground with its arms out */
export function ownRig(height = 1.7) {
  const names = [], parent = [], where = [], add1 = (n, p, x) => { names.push(n); parent.push(names.indexOf(p)); where.push(x.map((v) => v * height)); };
  for (const n of ['Hips', 'Chest', 'Chest2', 'Chest3', 'Neck', 'Head']) add1(n, names.at(-1), JOINTS[n]);
  for (const side of ['Left', 'Right']) { const s = side === 'Right' ? -1 : 1, j = (n) => { const [x, y, z] = JOINTS[n]; return [s * x, y, z]; }; let last = 'Chest3'; for (const n of ['Collar', 'Shoulder', 'Elbow', 'Wrist']) { add1(side + n, last, j(n)); last = side + n; } last = 'Hips'; for (const n of ['Hip', 'Knee', 'Ankle', 'Toe', 'ToeEnd']) { add1(side + n, last, j(n)); last = side + n; } }
  return { names, parent, at: where, role: (n) => { const b = names.indexOf(n); return b < 0 ? null : b; } };
}
