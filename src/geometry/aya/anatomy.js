// SPDX-License-Identifier: CC0-1.0
// Aya's anatomy: each shape a round cone named for what it is, on the bone that carries it, at the levels of detail it
// belongs to: Low its masses and what makes an outline, Medium what light finds on them, Full every bone and muscle that
// shows. A mass is measured from the skin; a feature lies on the masses, standing out as far as the skin does there and no
// further than one ever would, so under clothes it sinks away. Sizes are shares of the body's height.
import { add, clamp, dot, len, norm, quantile, scale, sub } from './vec.js';
import { FINGERS, FOOT, HAND, SOLE, WALL } from './proportions.js';
import { at, frameOf, inFrame, placing, section } from './measure.js';

export const DETAILS = { low: 'Low', medium: 'Medium', full: 'Full' };
// how softly shapes meet: across the trunk, its features, a limb, a hand, and a foot
const BLEND = { trunk: 0.022, limb: 0.012, hand: 0.0035, foot: 0.014, sole: 0.003 };
// how far a mass may move and grow past where it was measured, shares of its radius
const GIVE = { move: 0.4, size: 0.28 }, SMALL = { move: 0.3, size: 0.25 };
// (one of a limb's two that meet at its joint, there as wide as each other, so each covers the other's end however it bends)
const JOINED = { move: 0.08, size: 0.1 };

// (a foot's boxes: how round their edges are, of half their least height, and how high they stand at the heel, of its ankle, and at the ball, of the foot there: its instep and heel lie over them)
const ROUNDED = 0.95, HEEL = 0.52, TREAD = 0.95;
// (one of several that share a round mass, which only together lie as it does)
const FREE = { move: 0.8, size: 0.45 };

const SIDES = ['Left', 'Right'], among = (levels) => new Set(levels);
const FULL = among(['full']), FINE = among(['medium', 'full']), ALL = among(['low', 'medium', 'full']), LOW = among(['low']), COARSE = among(['low', 'medium']), MEDIUM = among(['medium']);

/** the body's masses at a level: [{ name, k (its blend), shapes }], each shape { name, bone, a, b, r1, r2, give } */
export function massesOf(m, detail) {
  const t = m.tall, on = (levels) => levels.has(detail), shape = (name, bone, a, b, r1, r2, give = GIVE) => ({ name, bone, a, b, r1, r2, give });
  return [torso(), ...SIDES.flatMap((side) => [arm(side), hand(side), leg(side), footOf(m, side)])].filter((r) => r?.shapes.length).map((r) => ({ ...r, k: r.k * t }));

  // two columns side by side from the crotch to the neck, each as thick as the trunk is deep and out to its sides
  function torso() {
    const swell = 0.25 * BLEND.trunk * t, bands = [['Pelvis', 0.12, 0.3], ['Abdomen', 0.3, m.waist], ['Ribs', m.waist, 0.7], ['Chest', 0.7, 0.9]];
    // (a pelvis reaches out to the thighs' heads, however narrow the skin between them)
    const [hip, knee] = [m.bone('LeftHip'), m.bone('LeftKnee')], hips = hip == null || knee == null ? 0 : Math.abs(inFrame(m.frame, [m.place(hip)])[0][0]) + 0.7 * m.limb(hip, knee, 'thigh').radius(0.18);
    const end = (k, s) => { const { wide: skin, deep, mid } = m.bare(k), wide = k < 0.2 ? Math.max(skin, hips) : skin, r = Math.max(0.02 * t, Math.min(deep, 0.92 * wide) - swell); return [m.trunkAt((s * Math.max(wide - swell - r, 0.12 * wide)) / wide, k, mid), r]; };
    const columns = SIDES.flatMap((side) => bands.map(([name, k0, k1]) => { const [a, r1] = end(k0, m.sided(side)), [b, r2] = end(k1, m.sided(side)); return shape(`${side} ${name}`, m.carrier((k0 + k1) / 2), a, b, r1, r2); }));
    // (over the shoulders, from the neck out to the arm)
    const traps = SIDES.flatMap((side) => { const j = m.bone(`${side}Shoulder`), c = m.bone(`${side}Collar`) ?? m.upper; if (j == null) return []; const [u, y, w] = inFrame(m.frame, [m.place(j)])[0], put = (x, up, back) => at(m.frame, [u * x, y + up * t, w - m.ahead * back * t]); return [shape(`${side} Trapezius`, c, put(0.2, 0.016, 0.004), put(0.97, 0, 0), 0.025 * t, 0.024 * t)]; });
    // (the breastbone and the belly's middle between the columns, so no groove runs down it)
    const middle = (name, k0, k1) => { const [a, b] = [k0, k1].map((k) => { const { deep, mid } = m.bare(k), r = 0.62 * deep; return [m.trunkAt(0, k, mid + deep - r - 0.0035 * t), r]; }); return shape(name, m.carrier((k0 + k1) / 2), a[0], b[0], a[1], b[1], SMALL); };
    return { name: 'Torso', k: BLEND.trunk, shapes: [...columns, middle('Belly', 0.26, m.waist + 0.06), middle('Sternum', 0.6, 0.88), ...traps] };
  }

  function arm(side) {
    const [s, e, w] = ['Shoulder', 'Elbow', 'Wrist'].map((n) => m.bone(side + n)); if ([s, e, w].includes(null)) return null;
    const u = m.limb(s, e, 'upperArm'), f = m.limb(e, w, 'forearm'), r = u.radius(0.55), top = u.radius(0.15), elbow = f.radius(0.08), belly = f.radius(0.28), [fw, fd] = f.half(0.92), flat = Math.max(0.003 * t, fw - fd), n = (x) => `${side} ${x}`;
    return { name: n('Arm'), k: BLEND.limb, shapes: [
      shape(n('Deltoid'), s, u.at(0, 0.02), u.at(0, 0.36), 1.02 * top, 0.86 * r),
      ...(on(COARSE) ? [shape(n('Upper Arm'), s, u.at(0, 0.28), u.at(0, 1), 0.96 * r, elbow, JOINED)] : [shape(n('Biceps'), s, u.at(0.2 * r, 0.32), u.at(0.1 * r, 0.92), 0.8 * r, 0.74 * elbow), shape(n('Triceps'), s, u.at(-0.22 * r, 0.26), u.at(-0.14 * r, 0.96), 0.8 * r, 0.8 * elbow)]),
      ...(on(LOW) ? [shape(n('Forearm'), e, f.at(0, 0), f.at(0, 0.98), elbow, 0.54 * (fw + fd), JOINED)] : [shape(n('Radius'), e, f.at(0.24 * elbow, 0.05), f.at(flat, 0.97), 0.86 * elbow, 0.95 * fd), shape(n('Ulna'), e, f.at(-0.2 * elbow, 0.03), f.at(-flat, 0.97), 0.86 * elbow, 0.95 * fd)]),
      ...(on(FULL) ? [shape(n('Forearm'), e, f.at(0.1 * belly, 0.12), f.at(0, 0.5), 0.92 * belly, 0.72 * belly)] : []),
    ] };
  }

  // a palm of the bones to its knuckles, and its fingers: two cones each, one each, or all but the thumb together
  function hand(side) {
    const wrist = m.bone(`${side}Wrist`), elbow = m.bone(`${side}Elbow`); if (wrist == null || elbow == null) return null;
    const n = (x) => `${side} ${x}`, chain = (b) => { const c = [b]; while (m.children(c.at(-1))[0] != null) c.push(m.children(c.at(-1))[0]); return c; }, way = norm(sub(m.place(wrist), m.place(elbow)));
    let fingers = m.children(wrist).filter((c) => m.children(c).length).map((c) => { const j = chain(c); return { bones: j, points: j.map(m.place) }; });
    // (with none on its rig, Aya's own, along the forearm)
    if (!fingers.length) fingers = Object.entries(FINGERS).map(([, [o, z, l]]) => { const a = add(m.place(wrist), add(scale(way, o * t), scale(m.forward, z * t))), d = norm(add(way, scale(m.forward, 4 * z))); return { bones: [wrist, wrist, wrist], points: [a, add(a, scale(d, 0.45 * l * t)), add(a, scale(d, l * t))] }; });
    const toward = (f) => norm(sub(f.points[0], m.place(wrist))), mean = norm(fingers.map(toward).reduce(add, [0, 0, 0])), thumb = fingers.length > 2 ? fingers.reduce((a, b) => (dot(toward(a), mean) < dot(toward(b), mean) ? a : b)) : null, rest = fingers.filter((f) => f !== thumb);
    const order = [...rest].sort((a, b) => dot(sub(a.points[0], b.points[0]), thumb ? sub(rest[0].points[0], thumb.points[0]) : m.forward)), names = order.length === 4 ? ['Index', 'Middle', 'Ring', 'Pinky'] : order.map((_, i) => `Finger ${i + 1}`);
    if (thumb && len(sub(order[0].points[0], thumb.points[0])) > len(sub(order.at(-1).points[0], thumb.points[0]))) order.reverse();
    const end = scale(order.map((f) => f.points[0]).reduce(add, [0, 0, 0]), 1 / order.length), spread = order.length > 1 ? sub(order.at(-1).points[0], order[0].points[0]) : m.forward, g = frameOf(m.place(wrist), end, spread), local = inFrame(g, m.skin(wrist)), thick = (x) => m.fit(section(local, x * g.h, 0.008 * t)?.s[1], HAND.thick * t);
    const root = (k) => add(m.place(wrist), scale(add(sub(k, end), scale(g.y, 0.3 * g.h)), 0.5)), radius = (f, i, j) => { const a = f.points[i], b = f.points[j], h = frameOf(a, b, m.forward), s = section(inFrame(h, m.skin(f.bones[i])), 0.5 * h.h, 0.4 * h.h); return m.fit(s ? (s.s[0] + s.s[1]) / 2 : NaN, HAND.finger * t); };
    const tip = (f) => f.points.length - 1, segment = (f, i, j, name) => shape(name, f.bones[i], f.points[i], f.points[j], radius(f, i, j), 0.9 * radius(f, i, j), SMALL), whole = (f, name) => segment(f, 0, tip(f), name), halves = (f, name) => (tip(f) > 1 ? [segment(f, 0, 1, name), segment(f, 1, tip(f), `${name} Tip`)] : [whole(f, name)]);
    const palm = (f, name) => shape(n(`Palm ${name}`), wrist, root(f.points[0]), f.points[0], thick(0.25), thick(0.85), SMALL), edge = [order[0], order.at(-1)];
    const palms = on(FULL) ? order.map((f, i) => palm(f, names[i])) : [palm(edge[0], 'Inner'), ...(order.length > 1 ? [palm(edge[1], 'Outer')] : [])];
    // (all four as one: a cone at the middle of each pair, on the bone of the one that leads it)
    const mitten = [order.slice(0, Math.ceil(order.length / 2)), order.slice(Math.ceil(order.length / 2))].filter((p) => p.length).map((pair, i) => { const lead = pair[0], mid = (e) => scale(pair.map((f) => f.points[e < 0 ? tip(f) : e]).reduce(add, [0, 0, 0]), 1 / pair.length), r = 1.25 * radius(lead, 0, tip(lead)); return shape(n(i ? 'Outer Fingers' : 'Inner Fingers'), lead.bones[0], mid(0), mid(-1), r, 0.85 * r, SMALL); });
    return { name: n('Hand'), k: BLEND.hand, shapes: [...palms, ...(on(LOW) ? mitten : order.flatMap((f, i) => (on(FULL) ? halves(f, n(names[i])) : [whole(f, n(names[i]))]))), ...(thumb ? (on(FULL) ? halves(thumb, n('Thumb')) : [whole(thumb, n('Thumb'))]) : [])] };
  }

  function leg(side) {
    const [h, k, a] = ['Hip', 'Knee', 'Ankle'].map((n) => m.bone(side + n)); if ([h, k, a].includes(null)) return null;
    const u = m.limb(h, k, 'thigh'), s = m.limb(k, a, 'shin'), R = u.radius(0.35), top = u.radius(0.18), K = u.radius(0.97), C = s.radius(0.3), A = s.radius(0.92), n = (x) => `${side} ${x}`;
    return { name: n('Leg'), k: BLEND.limb, shapes: [
      ...(on(LOW) ? [shape(n('Thigh'), h, u.at(0, 0.12), u.at(0, 1), 0.98 * top, 0.94 * K, JOINED)] : [shape(n('Quadriceps'), h, u.at(0.22 * R, 0.1), u.at(0.1 * K, 0.96), 0.82 * R, 0.86 * K), shape(n('Hamstrings'), h, u.at(-0.26 * R, 0.12), u.at(-0.16 * K, 0.96), 0.78 * R, 0.78 * K)]),
      ...(on(FULL) ? [shape(n('Kneecap'), k, s.at(0.4 * K, -0.03), s.at(0.36 * K, 0.06), 0.62 * K, 0.56 * K, SMALL)] : []),
      // (a shin before a calf that is full above and runs out into the heel's tendon below; the masses alone, one behind the other)
      ...(on(LOW) ? [shape(n('Shin'), k, s.at(0, 0), s.at(0, 1.01), 0.94 * K, 0.96 * A, JOINED), shape(n('Calf'), k, s.at(-0.24 * C, 0.14), s.at(-0.16 * C, 0.58), 0.78 * C, 0.62 * C, FREE)]
        : [shape(n('Shin'), k, s.at(0.3 * C, 0.06), s.at(0.12 * C, 0.99), 0.55 * C, 0.85 * A, FREE), shape(n('Calf'), k, s.at(-0.14 * C, 0.04), s.at(-0.3 * C, 0.48), 0.84 * C, 0.8 * C, FREE), shape(n('Calf Lower'), k, s.at(-0.36 * C, 0.26), s.at(-0.16 * C, 0.9), 0.84 * C, 0.8 * A, FREE)]),
    ] };
  }
}

/** the skin about a side's foot, up to a little over its ankle */
export function footSkin(m, side) {
  const [ankle, toes] = ['Ankle', 'Toe'].map((n) => m.bone(side + n)); if (ankle == null || toes == null) return []; const tips = m.children(toes)[0], over = dot(m.place(ankle), m.up) + 0.006 * m.tall;
  return [...m.around(ankle, toes), ...(tips != null ? m.around(toes, tips) : m.skin(toes))].filter((p) => dot(p, m.up) < over);
}
/** a foot of two boxes on the ground, from the heel to the ball and on to the toes, and its heel and instep down to them from the ankle; one a shoe hides (`m.shod`) stands where that does, in a foot's own proportions */
export function footOf(m, side) {
  const t = m.tall, shape = (name, bone, a, b, r1, r2, give) => ({ name, bone, a, b, r1, r2, give });
  const ankle = m.bone(`${side}Ankle`), toes = m.bone(`${side}Toe`); if (ankle == null || toes == null) return null;
  const up = m.face.up, n = (x) => `${side} ${x}`, flatWay = sub(m.place(toes), m.place(ankle)), flat = norm(sub(flatWay, scale(up, dot(flatWay, up)))), joint = m.place(ankle);
  const about = footSkin(m, side), ps = m.shod ? [] : about, along = ps.map((p) => dot(sub(p, joint), flat));
  const sole = (about.length ? quantile(about.map((p) => dot(sub(p, joint), up)), 0.02) : -0.045 * t) + (m.shod ? SOLE * t : 0), heel = ps.length ? clamp(quantile(along, 0.01), -0.07 * t, -0.015 * t) : -0.035 * t, toe = ps.length ? clamp(quantile(along, 0.99), 0.07 * t, 0.2 * t) : FOOT.length * t - 0.035 * t;
  const g = frameOf(add(joint, add(scale(flat, heel), scale(up, sole))), add(joint, add(scale(flat, toe), scale(up, sole))), m.right), down = dot(g.z, up) > 0 ? 1 : -1, local = inFrame(g, ps).map(([x, y, z]) => [x, y, down * z]);
  // (in a shoe: about its middle, between its sides where they stand as high as it does, for a shoe closes in upward, its toes turned up as its sole is)
  const shoe = m.shod ? inFrame(g, about).map(([x, y, z]) => [x, y, down * z]) : [], within = (x, s) => { const near = shoe.filter((p) => Math.abs(p[1] - x) < 0.012 * t), all = near.filter((p) => p[2] > 0.6 * s.high && p[2] < 1.3 * s.high); if (all.length < 6) return s; const [a, b] = [0.03, 0.97].map((q) => quantile(all.map((p) => p[0]), q)); return { ...s, mid: (a + b) / 2, wide: Math.min(s.wide, (b - a) / 2 - WALL * t) }; };
  const under = (x) => quantile(shoe.filter((p) => Math.abs(p[1] - x) < 0.009 * t).map((p) => p[2]), 0.03);
  // (each section from the sole up to its top)
  const cut = (x, wide, high) => { const s = section(local, x, 0.009 * t), top = s ? s.c[1] + s.s[1] : NaN; return within(x, { mid: s?.c[0] ?? 0, wide: m.fit(s?.s[0], wide * t), high: m.fit(top, high * t) }); }, put = (x, y, z) => at(g, [x, y, down * z]);
  const hinge = clamp(dot(sub(m.place(toes), joint), flat) - heel, 0.5 * g.h, 0.8 * g.h), back = cut(0.12 * g.h, 0.019, 0.034), ball = cut(hinge, 0.027, 0.024), front = cut(0.9 * g.h, 0.022, 0.014);
  const low = TREAD * ball.high, tip = { ...front, high: clamp(front.high, 0.8 * low, low) }, tread = { ...ball, high: low }, r = ROUNDED * Math.min(tip.high / 2, tip.wide, back.wide), rise = Math.max(low, -HEEL * sole), rear = within(0.2 * g.h, { ...back, wide: 0.86 * back.wide, high: rise }), heelBall = 0.96 * back.wide, turn = shoe.length ? clamp(Math.atan2(under(0.95 * g.h) - under(hinge), 0.95 * g.h - hinge), 0, 0.35) : 0, top = Math.min(0.5 * ball.wide, 0.45 * ball.high);
  // (each box from one section to the next, `held` the one they share at the ball: both end round its joint alike, so it bends there without a step)
  const box = (name, bone, y0, s0, y1, s1, held, way = g) => ({ name: n(name), bone, firm: BLEND.sole * t, shape: 'sdTaperedBox', give: { ...SMALL, up: down, held }, args: { b1: [s0.wide - r, s0.high / 2 - r], b2: [s1.wide - r, s1.high / 2 - r], o: [s1.mid - s0.mid, (down * (s1.high - s0.high)) / 2], h: y1 - y0 - 2 * r, r }, placed: placing(way, put(s0.mid, y0 + r, s0.high / 2)) }), turned = { x: g.x, y: add(scale(g.y, Math.cos(turn)), scale(g.z, down * Math.sin(turn))), z: add(scale(g.z, Math.cos(turn)), scale(g.y, -down * Math.sin(turn))) };
  return { name: n('Foot'), k: BLEND.foot, shapes: [box('Foot Sole', ankle, 0.3 * heelBall, rear, hinge + r, tread, 2), box('Foot Toes', toes, hinge - r, tread, g.h, tip, 1, turned), shape(n('Heel'), ankle, joint, put(back.mid, heelBall, heelBall + 0.25 * BLEND.foot * t), 0.86 * back.wide, heelBall, SMALL), shape(n('Instep'), ankle, add(joint, scale(up, -0.3 * back.wide)), put(ball.mid, 0.95 * hinge, ball.high - 0.9 * top), 0.9 * back.wide, top, SMALL)] };
}

// what lies on the trunk: its name, the bone it rides, its ends as [out, level, radius], the way it faces, how far it stands
// out at least and at most, and with no skin to tell; `seek`, how far off that place its fullest may be, out and in level,
// as people differ; `proud`, how much further than the skin a full one stands, as blending softens it; `past`, the relief
// under which it is not one but muscle, and from which it is all of one; `root`, how much of what it stands out
// its near end does, so it rises out of the body there; `soft`, melting into the trunk as its masses do; `fade`, how far under the surface its far end sinks, so a muscle ends without an edge; its levels
const on = (...names) => (m, side) => names.map((n) => m.bone(n === 'Collar' ? `${side}Collar` : n)).find((b) => b != null) ?? m.upper;
export const FEATURES = [
  { name: 'Pectoral', bone: (m) => m.upper, ends: [[0.26, 0.79, 0.042], [0.74, 0.87, 0.031]], way: 1, stand: [-0.003, 0.007, 0.002], levels: FINE },
  { name: 'Breast', bone: (m) => m.upper, ends: [[0.4, 0.84, 0.032], [0.5, 0.705, 0.038]], way: 1, stand: [-0.006, 0.05, 0.011], seek: [0.07, 0.05], proud: 1.15, past: [0.008, 0.015], root: 0.35, soft: true, levels: ALL },
  { name: 'Latissimus', bone: (m) => m.upper, ends: [[0.8, 0.86, 0.028], [0.62, 0.58, 0.024]], way: -1, stand: [-0.002, 0.01, 0.002], fade: 0.005, levels: FINE },
  { name: 'Glute', bone: (m) => m.hips, ends: [[0.46, 0.18, 0.05], [0.4, 0.09, 0.052]], way: -1, stand: [0, 0.022, 0.018], seek: [0.06, 0.025], levels: ALL },
  { name: 'Blade', bone: on('Collar'), ends: [[0.42, 0.92, 0.023], [0.52, 0.73, 0.022]], way: -1, stand: [-0.001, 0.007, 0.003], levels: FINE },
  { name: 'Blade Edge', bone: on('Collar'), ends: [[0.86, 0.89, 0.022], [0.56, 0.745, 0.021]], way: -1, stand: [-0.002, 0.006, 0.002], levels: FULL },
  { name: 'Blade Ridge', bone: on('Collar'), ends: [[0.42, 0.93, 0.016], [0.95, 0.945, 0.015]], way: -1, stand: [-0.001, 0.006, 0.002], levels: FULL },
  { name: 'Upper Back', bone: (m) => m.carrier(0.8), ends: [[0.18, 0.92, 0.02], [0.19, 0.66, 0.022]], way: -1, stand: [-0.001, 0.005, 0.002], levels: FULL },
  { name: 'Lower Back', bone: (m) => m.carrier(0.45), ends: [[0.19, 0.62, 0.023], [0.24, 0.32, 0.026]], way: -1, stand: [-0.001, 0.005, 0.003], fade: 0.004, levels: FINE },
  { name: 'Collarbone', bone: on('Collar'), ends: [[0.16, 0.95, 0.011], [0.86, 0.955, 0.011]], way: 1, stand: [-0.002, 0.004, 0.002], levels: FULL },
];
/** the features at a level, on the masses given as a distance: shapes as massesOf's, each with how much of one it is (`full`);
 * `known`, that of each by name where it is known already */
export function featuresOf(m, detail, distance, known = {}) {
  const t = m.tall, stands = (x, k, way) => { let z = 0.3 * t; for (let i = 0; i < 60; i++) { const d = distance(...m.trunkAt(x, k, way * z)); if (d < 2e-4 * t || z < 0) break; z -= d; } return z; };
  return FEATURES.filter(({ levels }) => levels.has(detail)).flatMap(({ name, bone: boneOf, ends, way, stand: [least, most, own], seek = null, fade = 0, proud = 1, past = null, root = 1, soft = false }) => SIDES.flatMap((side) => {
    const bone = boneOf(m, side); if (bone == null) return []; const s = m.sided(side);
    const relief = (x, k) => { const skin = m.standing(s * x, k, way); return skin == null ? null : skin - stands(s * x, k, way); };
    // (its fullest: where the skin stands out furthest near its place, both ends moved there together)
    let [dx, dk] = [0, 0]; if (seek) { const [x, k] = ends[1]; let best = -Infinity; for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const out = relief(x + (i * seek[0]) / 2, k + (j * seek[1]) / 2), worth = (out ?? 0) - 0.0012 * t * Math.hypot(i, j); if (out != null && worth > best) [best, dx, dk] = [worth, (i * seek[0]) / 2, (j * seek[1]) / 2]; } }
    // (each end set in along the way the masses face there, so on a flank it lies on it rather than out of it)
    const full = known[name] != null ? known[name] : past ? clamp(((relief(ends[1][0] + dx, ends[1][1] + dk) ?? own * t) / t - past[0]) / (past[1] - past[0]), 0, 1) : 1, h = 1e-3 * t, [a, b] = ends.map(([x, k, r], e) => {
      const base = m.trunkAt(s * (x + dx), k + dk, way * stands(s * (x + dx), k + dk, way)), faces = norm([0, 1, 2].map((q) => { const [u, v] = [[...base], [...base]]; u[q] += h; v[q] -= h; return distance(...u) - distance(...v); })), square = Math.max(0.35, way * dot(faces, m.forward)), found = relief(x + dx, k + dk);
      return add(base, scale(faces, (e && fade ? -fade * t : least * t * (1 - full) + full * clamp((found ?? own * t) * square * (1 + (proud - 1) * clamp((found ?? 0) / (0.012 * t) - 0.6, 0, 1)) * (e ? 1 : root), least * t, most * t)) - r * t));
    });
    return [{ name: `${side} ${name}`, bone, soft, full, kind: name, a, b, r1: ends[0][2] * t, r2: ends[1][2] * t }];
  }));
}
